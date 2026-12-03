package workflowsessionruntime

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"slices"
	"strings"
	"time"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	inferenceRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/inference"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/contributionruntime"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/modelruntime"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/skillruntime"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
	inferenceSpec "github.com/flexigpt/inference-go/spec"
)

const (
	v3LLMSemanticBindingVersion = "v3-llm/v1"
	inferenceReceiptSystem      = "inference"
	emptyCompletionCode         = "empty_completion"
	completionFailedCode        = "completion_failed"
	providerOutputInvalidCode   = "provider_output_invalid"
	providerDebugInvalidCode    = "provider_debug_output_invalid"
	providerCallIDFormat        = "provider-call-%d"
	promptJoinSeparator         = "\n\n"
)

type privateLLM struct {
	Configuration inferenceRuntime.RuntimeConfiguration
	Inputs        []inferenceSpec.InputUnion
	Choices       []inferenceSpec.ToolChoice
	Bindings      map[string]workflowsessionRuntime.ToolCall
	Fingerprint   string
}

func (b *Binder) bindLLM(
	ctx context.Context,
	req workflowsessionRuntime.WorkDispatchRequest,
) (workflowsessionRuntime.BindResult, error) {
	payload := req.WorkItem.Input.LLM
	if payload == nil {
		return workflowsessionRuntime.BindResult{}, errors.New("llm payload is missing")
	}
	if req.WorkItem.Binding != nil &&
		req.WorkItem.Binding.Plan != nil {
		return b.bindRecoveredLLM(
			ctx,
			req,
			*req.WorkItem.Binding,
		)
	}

	plan, err := b.prepareLLMPlan(ctx, req)
	if err != nil {
		return workflowsessionRuntime.BindResult{}, err
	}
	modelSel := plan.model

	ref := contributionruntime.ArtifactRefForSelection(*modelSel)
	if err := ref.Validate(); err != nil {
		return workflowsessionRuntime.BindResult{}, err
	}

	requestDefaults := workflowsessionRuntime.EffectiveModelDefaultsOverride(
		plan.defaults.ModelOverrides,
		payload.Temperature,
	)
	modelDefaults, explicitSystemPrompt, clearModelSystemPrompt := splitV3ModelSystemPromptOverride(requestDefaults)
	if plan.agentModelIncludeSystemPrompt != nil &&
		!*plan.agentModelIncludeSystemPrompt {
		clearModelSystemPrompt = true
	}
	if clearModelSystemPrompt {
		modelDefaults.Clear = appendV3ModelDefaultClear(
			modelDefaults.Clear,
			workflowsessionRuntime.ModelDefaultFieldSystemPrompt,
		)
	}

	requestPatch, patchErr := v3ModelRequestPatch(modelDefaults)
	if patchErr != nil {
		return workflowsessionRuntime.BindResult{}, patchErr
	}
	resolved, modelUse, err := b.deps.Models.ResolveRuntimeModelWithRequestPatch(
		ctx,
		ref,
		requestPatch,
	)
	if err != nil {
		return workflowsessionRuntime.BindResult{}, err
	}
	if modelUse == nil {
		return workflowsessionRuntime.BindResult{}, errors.New("runtime model resolution returned no artifact use")
	}
	if modelUse.RootID == "" ||
		modelUse.ArtifactID == "" ||
		modelUse.Revision == 0 ||
		strings.TrimSpace(modelUse.Digest) == "" {
		return workflowsessionRuntime.BindResult{}, errors.New(
			"runtime model resolution returned an incomplete artifact pin",
		)
	}
	if modelSel.ExpectedRevision != 0 &&
		modelSel.ExpectedRevision != modelUse.Revision {
		return workflowsessionRuntime.BindResult{}, errors.New("selected model revision changed")
	}
	if modelSel.ExpectedDigest != "" &&
		modelSel.ExpectedDigest != modelUse.Digest {
		return workflowsessionRuntime.BindResult{}, errors.New("selected model definition changed")
	}
	if modelUse.PreparedRuntimeConfiguration == nil {
		return workflowsessionRuntime.BindResult{}, errors.New(
			"runtime model resolution returned no durable prepared configuration",
		)
	}

	if prompt := plan.systemPrompt(); strings.TrimSpace(prompt) != "" {
		resolved.ModelParam.SystemPrompt = appendPrompt(resolved.ModelParam.SystemPrompt, prompt)
	}

	inputs, err := b.buildInputs(
		ctx,
		req,
		plan.defaults,
		plan.context,
		plan.activities,
	)
	if err != nil {
		return workflowsessionRuntime.BindResult{}, err
	}

	skillHydration := skillruntime.V3LLMSkillHydration{}
	if len(plan.defaults.Skills) != 0 {
		if b.skillTools == nil {
			return workflowsessionRuntime.BindResult{}, errors.New(
				"session v3 skill runtime is unavailable",
			)
		}
		key := skillruntime.V3SkillSessionKey{
			ExecutionID: req.Execution.ID,
			FrameID:     req.WorkItem.FrameID,
		}
		skillHydration, err = b.skillTools.HydrateLLM(
			ctx,
			key.ExecutionID,
			key.FrameID,
			plan.defaults.Skills,
			plan.defaults.ActiveSkills,
		)
		if err != nil {
			return workflowsessionRuntime.BindResult{}, err
		}
		if strings.TrimSpace(skillHydration.Prompt) != "" {
			resolved.ModelParam.SystemPrompt = appendPrompt(
				resolved.ModelParam.SystemPrompt,
				skillHydration.Prompt,
			)
		}
	}
	if explicitSystemPrompt != nil && strings.TrimSpace(*explicitSystemPrompt) != "" {
		resolved.ModelParam.SystemPrompt = appendPrompt(
			resolved.ModelParam.SystemPrompt,
			*explicitSystemPrompt,
		)
	}

	configuration, finalRuntimeConfiguration, err := b.deps.Models.
		FinalizePreparedRuntimeConfiguration(
			modelUse.PreparedRuntimeConfiguration,
			resolved,
		)
	if err != nil {
		return workflowsessionRuntime.BindResult{}, err
	}

	choices, bindings, preparedChoices, err := b.toolChoices(
		ctx,
		req,
		plan,
		skillHydration.Choices,
	)
	if err != nil {
		return workflowsessionRuntime.BindResult{}, err
	}

	artifacts := append(
		[]workflowsessionRuntime.ArtifactPin(nil),
		plan.artifacts...,
	)
	modelPin := workflowsessionRuntime.ArtifactPin{
		RootID:     modelUse.RootID,
		ArtifactID: modelUse.ArtifactID,
		Revision:   modelUse.Revision,
		Digest:     modelUse.Digest,
	}
	seen := make(map[string]workflowsessionRuntime.ArtifactPin, len(artifacts)+1)
	for _, artifact := range artifacts {
		key := selectionKey(artifact.Selection())
		seen[key] = artifact
	}
	if existing, found := seen[selectionKey(modelPin.Selection())]; found {
		if existing != modelPin {
			return workflowsessionRuntime.BindResult{}, errors.New(
				"model execution plan contains a conflicting model pin",
			)
		}
	} else {
		artifacts = append(artifacts, modelPin)
	}

	configuration.ProviderParam.DefaultHeaders = maps.Clone(
		configuration.ProviderParam.DefaultHeaders,
	)
	configuration.CapabilityOverrides = slices.Clone(configuration.CapabilityOverrides)
	semantic := workflowsessionRuntime.SemanticBinding{
		Version:           v3LLMSemanticBindingVersion,
		Artifacts:         artifacts,
		TargetFingerprint: resolved.Fingerprint,
		BoundAt:           time.Now().UTC(),
	}
	dispatchPlan, err := b.durableLLMDispatchPlan(
		req,
		plan,
		modelPin,
		preparedChoices,
		inputs,
		configuration.ModelParam.SystemPrompt,
		finalRuntimeConfiguration,
	)
	if err != nil {
		return workflowsessionRuntime.BindResult{}, err
	}
	semantic.Plan = &dispatchPlan
	return workflowsessionRuntime.BindResult{
		SemanticBinding: semantic,
		Private: privateLLM{
			Configuration: configuration,
			Inputs:        inputs,
			Choices:       choices,
			Bindings:      bindings,
			Fingerprint:   configuration.Fingerprint,
		},
	}, nil
}

func (b *Binder) executeLLM(
	ctx context.Context,
	req workflowsessionRuntime.WorkDispatchRequest,
	private privateLLM,
) (workflowsessionRuntime.WorkExecutionResult, error) {
	configuration := private.Configuration
	configuration.ProviderParam.DefaultHeaders = maps.Clone(
		private.Configuration.ProviderParam.DefaultHeaders,
	)
	configuration.CapabilityOverrides = slices.Clone(
		private.Configuration.CapabilityOverrides,
	)
	resp, err := b.deps.Providers.FetchCompletion(
		ctx,
		&inferenceRuntime.CompletionRequest{
			Configuration:    configuration,
			Inputs:           private.Inputs,
			ToolChoices:      private.Choices,
			OnStreamText:     req.Stream.OnText,
			OnStreamThinking: req.Stream.OnThinking,
		},
	)
	if resp == nil || resp.Body == nil ||
		resp.Body.InferenceResponse == nil {
		message := "empty provider response"
		if err != nil {
			message = strings.ToLower(err.Error())
		}
		var typed *workflowsessionRuntime.SanitizedError
		if errors.As(err, &typed) && typed != nil {
			value := *typed
			value.Details = typed.Details.Clone()
			value.Causes = append(
				[]workflowsessionRuntime.SanitizedError(nil),
				typed.Causes...,
			)
			return workflowsessionRuntime.WorkExecutionResult{
				Error: &value,
			}, nil
		}
		return workflowsessionRuntime.WorkExecutionResult{
			Error: &workflowsessionRuntime.SanitizedError{
				Code:    emptyCompletionCode,
				Message: message,
			},
		}, nil
	}
	out := resp.Body.InferenceResponse
	facts, factsErr := modelruntime.InterpretCompletion(out)
	if factsErr != nil {
		return workflowsessionRuntime.WorkExecutionResult{
			Error: &workflowsessionRuntime.SanitizedError{
				Code:    providerOutputInvalidCode,
				Message: strings.ToLower(factsErr.Error()),
			},
		}, nil
	}
	calls := b.decodeProviderToolCalls(out.Outputs, private.Bindings)
	llmOutput := &workflowsessionRuntime.LLMOutput{
		Text:            facts.Text,
		Thinking:        facts.Thinking,
		ToolCalls:       calls,
		Usage:           facts.Usage,
		ProtocolOutputs: facts.ProtocolOutputs,
		DebugDetails:    facts.DebugDetails,
	}
	value := jsonutil.MustCanonicalValue(llmOutput)
	output := &workflowsessionRuntime.WorkItemOutput{
		Value: value,
		LLM:   llmOutput,
		Receipt: &workflowsessionRuntime.ExternalReceipt{
			System:      inferenceReceiptSystem,
			Reference:   private.Fingerprint,
			ConfirmedAt: time.Now().UTC(),
		},
	}
	if out.Error != nil {
		return workflowsessionRuntime.WorkExecutionResult{
			Output: output,
			Error: &workflowsessionRuntime.SanitizedError{
				Code:    out.Error.Code,
				Message: strings.ToLower(out.Error.Message),
			},
			Confirmed: true,
		}, nil
	}
	confirmed := strings.TrimSpace(facts.Text) != "" ||
		len(calls) != 0 ||
		len(facts.ProtocolOutputs) != 0
	if err != nil {
		return workflowsessionRuntime.WorkExecutionResult{
			Output: output,
			Error: workflowsessionRuntime.ClassifyDomainError(
				err, completionFailedCode, workflowsessionRuntime.ErrorCategoryExecution,
			),
			Confirmed: confirmed,
		}, nil
	}
	if !confirmed {
		return workflowsessionRuntime.WorkExecutionResult{
			Output: output,
			Error: &workflowsessionRuntime.SanitizedError{
				Code:    emptyCompletionCode,
				Message: "provider returned no text or executable tool call",
			},
		}, nil
	}
	return workflowsessionRuntime.WorkExecutionResult{
		Output:    output,
		Confirmed: true,
	}, nil
}

func (b *Binder) decodeProviderToolCalls(
	outputs []inferenceSpec.OutputUnion,
	bindings map[string]workflowsessionRuntime.ToolCall,
) []workflowsessionRuntime.ToolCall {
	calls := make([]workflowsessionRuntime.ToolCall, 0)
	for _, o := range outputs {
		call := o.FunctionToolCall
		if call == nil {
			call = o.CustomToolCall
		}
		if call == nil {
			call = o.WebSearchToolCall
		}
		if call == nil {
			continue
		}

		callID := firstText(call.ID, call.CallID)
		if callID == "" {
			callID = fmt.Sprintf(providerCallIDFormat, len(calls)+1)
		}

		arguments := jsonutil.MustCanonicalValue(map[string]any{})
		if raw := strings.TrimSpace(call.Arguments); raw != "" {
			value, err := jsonutil.CanonicalValueFrom([]byte(raw))
			if err != nil {
				calls = append(calls, unresolvedProviderToolCall(
					call,
					callID,
					arguments,
					"provider tool call arguments are invalid json",
				))
				continue
			}
			arguments = value
		}

		bound, found := bindings[call.ChoiceID]
		if !found && call.ChoiceID == "" {
			bound, found = bindings[call.Name]
		}
		if !found || (call.Name != "" && call.Name != bound.Name) {
			calls = append(calls, unresolvedProviderToolCall(
				call,
				callID,
				arguments,
				"provider tool call does not match a prepared binding",
			))
			continue
		}

		next := bound
		next.ID = callID
		next.Type = call.Type
		next.Source = basesession.ToolCallSourceModel
		next.ProviderCallID = firstText(call.CallID, call.ID)
		next.Arguments = arguments
		calls = append(calls, next)
	}
	return calls
}

func unresolvedProviderToolCall(
	call *inferenceSpec.ToolCall,
	callID string,
	arguments jsonutil.CanonicalValue,
	reason string,
) workflowsessionRuntime.ToolCall {
	return workflowsessionRuntime.ToolCall{
		ID:             callID,
		ProviderCallID: firstText(call.CallID, call.ID),
		Name:           call.Name,
		ChoiceID:       call.ChoiceID,
		Type:           call.Type,
		Arguments:      arguments,
		Binding: workflowsessionRuntime.ToolBinding{
			Kind:       workflowsessionRuntime.ToolBindingKindUnresolved,
			Unresolved: &workflowsessionRuntime.UnresolvedToolBinding{Reason: reason},
		},
		Source: basesession.ToolCallSourceModel,
	}
}

func firstText(values ...string) string {
	for _, v := range values {
		if strings.TrimSpace(v) != "" {
			return v
		}
	}
	return ""
}

func appendPrompt(base, extra string) string {
	if strings.TrimSpace(base) == "" {
		return extra
	}
	if strings.TrimSpace(extra) == "" {
		return base
	}
	return base + promptJoinSeparator + extra
}

func splitV3ModelSystemPromptOverride(
	input workflowsessionRuntime.ModelDefaultsOverride,
) (
	modelOverrides workflowsessionRuntime.ModelDefaultsOverride,
	explicitSystemPrompt *string,
	clearModelSystemPrompt bool,
) {
	modelOverrides = jsonutil.CloneJSONInValue(input)
	modelOverrides.SystemPrompt = nil
	modelOverrides.Clear = make(
		[]workflowsessionRuntime.ModelDefaultField,
		0,
		len(input.Clear),
	)
	for _, field := range input.Clear {
		if field == workflowsessionRuntime.ModelDefaultFieldSystemPrompt {
			clearModelSystemPrompt = true
			continue
		}
		modelOverrides.Clear = append(modelOverrides.Clear, field)
	}
	if len(modelOverrides.Clear) == 0 {
		modelOverrides.Clear = nil
	}
	if input.SystemPrompt != nil {
		value := *input.SystemPrompt
		explicitSystemPrompt = &value
	}
	return modelOverrides, explicitSystemPrompt, clearModelSystemPrompt
}

func appendV3ModelDefaultClear(
	values []workflowsessionRuntime.ModelDefaultField,
	field workflowsessionRuntime.ModelDefaultField,
) []workflowsessionRuntime.ModelDefaultField {
	if slices.Contains(values, field) {
		return values
	}
	return append(values, field)
}

func v3ModelRequestPatch(
	overrides workflowsessionRuntime.ModelDefaultsOverride,
) (*modelruntime.RuntimeRequestPatch, error) {
	raw, err := jsonutil.EncodeCanonical(overrides)
	if err != nil {
		return nil, err
	}
	return modelruntime.RuntimeRequestPatchFromJSON(raw)
}
