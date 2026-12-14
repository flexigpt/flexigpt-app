package workflowruntime

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"

	attachmentRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/attachment"
	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
	workflowAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/workflow"
	workflowv1 "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/workflow/contract/v1"
)

const (
	workflowLLMContextDefaults     = "defaults"
	workflowLLMContextInstructions = "instructions"
	workflowLLMContextMessages     = "messages"
	workflowLLMContextConversation = "conversation"
	workflowLLMContextTurnLimits   = "turnLimits"

	workflowLLMFieldAttachments = "attachments"
	workflowLLMFieldContent     = "content"
	workflowLLMFieldID          = "id"
	workflowLLMFieldLabel       = "label"
	workflowLLMFieldMessages    = "messages"
	workflowLLMFieldRole        = "role"
	workflowLLMFieldText        = "text"
)

// compileWorkflowLLMInvocation converts the supported explicit Workflow
// Model and Agent invocation form into typed runtime templates. It is called
// only after setup determines that a call can select a Model, Agent, or
// provider-managed Tool target.
func compileWorkflowLLMInvocationTemplate(
	call workflowv1.Call,
) (*workflowsessionRuntime.WorkflowLLMInvocationTemplate, error) {
	output := &workflowsessionRuntime.WorkflowLLMInvocationTemplate{}
	if value, found := call.Context[workflowLLMContextConversation]; found {
		conversation, err := compileWorkflowValue(value)
		if err != nil {
			return nil, err
		}
		output.Conversation = &conversation
		if raw := bytes.TrimSpace(call.Input); !bytes.Equal(raw, []byte("null")) {
			return nil, errors.New(
				"foreground conversation invocation uses null call input",
			)
		}
	} else {
		inputSegment, err := compileWorkflowLLMMessageSegment(
			call.Input,
			"workflow model or agent input messages",
		)
		if err != nil {
			return nil, err
		}
		output.MessageSegments = []workflowsessionRuntime.WorkflowLLMMessageSegment{inputSegment}
	}
	if value, found := call.Context[workflowLLMContextTurnLimits]; found {
		var limits basesession.TurnLimits
		if err := jsonutil.DecodeCanonicalInto(value, &limits); err != nil {
			return nil, errors.New("turnLimits must be a literal Base Turn limits object")
		}
		if err := basesession.ValidateTurnLimits(&limits); err != nil {
			return nil, err
		}
		output.TurnLimits = &limits
	}
	for name := range call.Context {
		switch name {
		case workflowLLMContextInstructions,
			workflowLLMContextMessages,
			workflowLLMContextDefaults,
			workflowLLMContextConversation,
			workflowLLMContextTurnLimits:
		default:
			return nil, fmt.Errorf(
				"workflow model or agent context form %q is unsupported",
				name,
			)
		}
	}

	if value, found := call.Context[workflowLLMContextInstructions]; found {
		segment, instructionErr := compileWorkflowLLMInstructionSegment(
			value,
		)
		if instructionErr != nil {
			return nil, instructionErr
		}
		output.InstructionSegments = append(
			output.InstructionSegments,
			segment,
		)
	}
	if value, found := call.Context[workflowLLMContextMessages]; found {
		segment, messageErr := compileWorkflowLLMMessageSegment(
			value,
			"workflow model or agent context messages",
		)
		if messageErr != nil {
			return nil, messageErr
		}
		output.MessageSegments = append(
			[]workflowsessionRuntime.WorkflowLLMMessageSegment{segment},
			output.MessageSegments...,
		)
	}
	if value, found := call.Context[workflowLLMContextDefaults]; found {
		defaults, defaultsErr := compileWorkflowLLMDefaults(value)
		if defaultsErr != nil {
			return nil, defaultsErr
		}
		output.DefaultsOverride = defaults
	}

	if value, found := call.Context[workflowLLMContextConversation]; found {
		conversation, err := compileWorkflowValue(value)
		if err != nil {
			return nil, err
		}
		output.Conversation = &conversation
	}

	if err := output.Validate(); err != nil {
		return nil, err
	}
	return output, nil
}

// captureWorkflowInvocationDefaults resolves the Session and call defaults
// once during Workflow admission. The selected Workflow target is represented
// separately by PreparedContributionPlan, so inherited Model and Agent
// selectors must not replace that explicit target.
func captureWorkflowInvocationDefaults(
	base basesession.InvocationDefaults,
	override *basesession.InvocationDefaultsOverride,
) (basesession.InvocationDefaults, error) {
	defaults, err := basesession.ResolveInvocationDefaults(base, override)
	if err != nil {
		return basesession.InvocationDefaults{}, err
	}

	defaults.Agent = nil
	return defaults, nil
}

func compileWorkflowLLMMessageSegment(
	value workflowv1.Value,
	label string,
) (workflowsessionRuntime.WorkflowLLMMessageSegment, error) {
	template, err := compileWorkflowValue(value)
	if err != nil {
		return workflowsessionRuntime.WorkflowLLMMessageSegment{}, err
	}
	if template.Kind == workflowsessionRuntime.WorkflowValueExpression {
		return workflowsessionRuntime.WorkflowLLMMessageSegment{
			Collection: &template,
		}, nil
	}
	if template.Kind == workflowsessionRuntime.WorkflowValueLiteral {
		value = workflowv1.Value(template.Literal)
	}
	values, err := compileWorkflowLLMMessageList(value, label)
	if err != nil {
		return workflowsessionRuntime.WorkflowLLMMessageSegment{}, err
	}
	return workflowsessionRuntime.WorkflowLLMMessageSegment{Messages: values}, nil
}

func compileWorkflowLLMMessageList(
	value workflowv1.Value,
	label string,
) ([]workflowsessionRuntime.WorkflowLLMMessage, error) {
	var values []json.RawMessage
	if err := jsonutil.DecodeCanonicalInto(value, &values); err != nil {
		return nil, fmt.Errorf("%s must be an array: %w", label, err)
	}
	if len(values) == 0 {
		return nil, fmt.Errorf("%s must not be empty", label)
	}

	output := make([]workflowsessionRuntime.WorkflowLLMMessage, 0, len(values))
	for index := range values {
		message, err := compileWorkflowLLMMessage(values[index], label)
		if err != nil {
			return nil, fmt.Errorf("%s item %d: %w", label, index, err)
		}
		output = append(output, message)
	}
	return output, nil
}

func compileWorkflowLLMMessage(
	raw json.RawMessage,
	label string,
) (workflowsessionRuntime.WorkflowLLMMessage, error) {
	var object map[string]json.RawMessage
	if err := jsonutil.DecodeCanonicalInto(raw, &object); err != nil || object == nil {
		return workflowsessionRuntime.WorkflowLLMMessage{}, fmt.Errorf(
			"%s item must be an object",
			label,
		)
	}
	if messageRaw, found := object["message"]; found {
		if len(object) != 1 {
			return workflowsessionRuntime.WorkflowLLMMessage{}, errors.New(
				"shared Workflow message cannot contain template fields",
			)
		}
		var message basesession.ConversationMessage
		if err := jsonutil.DecodeCanonicalInto(messageRaw, &message); err != nil {
			return workflowsessionRuntime.WorkflowLLMMessage{}, err
		}
		if err := basesession.ValidateConversationMessage(message); err != nil {
			return workflowsessionRuntime.WorkflowLLMMessage{}, err
		}
		return workflowsessionRuntime.WorkflowLLMMessage{Message: &message}, nil
	}
	for name := range object {
		switch name {
		case workflowLLMFieldRole, workflowLLMFieldText, workflowLLMFieldAttachments:
		default:
			return workflowsessionRuntime.WorkflowLLMMessage{}, fmt.Errorf(
				"%s item has unsupported field %q",
				label,
				name,
			)
		}
	}

	roleRaw, found := object[workflowLLMFieldRole]
	if !found {
		return workflowsessionRuntime.WorkflowLLMMessage{}, fmt.Errorf(
			"%s item requires role",
			label,
		)
	}
	var role basesession.MessageRole
	if err := jsonutil.DecodeCanonicalInto(roleRaw, &role); err != nil {
		return workflowsessionRuntime.WorkflowLLMMessage{}, errors.New(
			"workflow model or agent message role must be a string",
		)
	}

	output := workflowsessionRuntime.WorkflowLLMMessage{Role: role}
	if textRaw, found := object[workflowLLMFieldText]; found {
		value, err := compileWorkflowValue(workflowv1.Value(textRaw))
		if err != nil {
			return workflowsessionRuntime.WorkflowLLMMessage{}, err
		}
		output.Text = &value
	}
	if attachmentsRaw, found := object[workflowLLMFieldAttachments]; found {
		var attachments []attachmentRuntime.AttachmentHandle
		if err := jsonutil.DecodeCanonicalInto(attachmentsRaw, &attachments); err != nil {
			return workflowsessionRuntime.WorkflowLLMMessage{}, errors.New(
				"workflow model or agent message attachments are invalid",
			)
		}
		output.Attachments = attachments
	}
	return output, nil
}

func compileWorkflowLLMInstructionSegment(
	value workflowv1.Value,
) (workflowsessionRuntime.WorkflowLLMInstructionSegment, error) {
	template, err := compileWorkflowValue(value)
	if err != nil {
		return workflowsessionRuntime.WorkflowLLMInstructionSegment{}, err
	}
	if template.Kind == workflowsessionRuntime.WorkflowValueExpression {
		return workflowsessionRuntime.WorkflowLLMInstructionSegment{
			Collection: &template,
		}, nil
	}
	if template.Kind == workflowsessionRuntime.WorkflowValueLiteral {
		value = workflowv1.Value(template.Literal)
	}

	var values []json.RawMessage
	if err := jsonutil.DecodeCanonicalInto(value, &values); err != nil {
		return workflowsessionRuntime.WorkflowLLMInstructionSegment{}, errors.New(
			"workflow model or agent instructions must be an array",
		)
	}

	output := make(
		[]workflowsessionRuntime.WorkflowLLMInstruction,
		0,
		len(values),
	)
	for index := range values {
		var object map[string]json.RawMessage
		if err := jsonutil.DecodeCanonicalInto(values[index], &object); err != nil || object == nil {
			return workflowsessionRuntime.WorkflowLLMInstructionSegment{}, fmt.Errorf(
				"workflow model or agent instruction %d must be an object",
				index,
			)
		}
		for name := range object {
			switch name {
			case workflowLLMFieldID,
				workflowLLMFieldLabel,
				workflowLLMFieldContent:
			default:
				return workflowsessionRuntime.WorkflowLLMInstructionSegment{}, fmt.Errorf(
					"workflow model or agent instruction %d has unsupported field %q",
					index,
					name,
				)
			}
		}

		contentRaw, found := object[workflowLLMFieldContent]
		if !found {
			return workflowsessionRuntime.WorkflowLLMInstructionSegment{}, fmt.Errorf(
				"workflow model or agent instruction %d requires content",
				index,
			)
		}
		content, err := compileWorkflowValue(
			workflowv1.Value(contentRaw),
		)
		if err != nil {
			return workflowsessionRuntime.WorkflowLLMInstructionSegment{}, err
		}

		instruction := workflowsessionRuntime.WorkflowLLMInstruction{
			Content: content,
		}
		if idRaw, found := object[workflowLLMFieldID]; found {
			if err := jsonutil.DecodeCanonicalInto(idRaw, &instruction.ID); err != nil {
				return workflowsessionRuntime.WorkflowLLMInstructionSegment{}, errors.New(
					"workflow model or agent instruction id must be a string",
				)
			}
		}
		if labelRaw, found := object[workflowLLMFieldLabel]; found {
			if err := jsonutil.DecodeCanonicalInto(labelRaw, &instruction.Label); err != nil {
				return workflowsessionRuntime.WorkflowLLMInstructionSegment{}, errors.New(
					"workflow model or agent instruction label must be a string",
				)
			}
		}
		output = append(output, instruction)
	}
	return workflowsessionRuntime.WorkflowLLMInstructionSegment{
		Instructions: output,
	}, nil
}

func compileWorkflowLLMDefaults(
	value workflowv1.Value,
) (*basesession.InvocationDefaultsOverride, error) {
	raw := bytes.TrimSpace(value)
	if len(raw) == 0 || bytes.Equal(raw, []byte("null")) {
		return nil, nil
	}

	var output basesession.InvocationDefaultsOverride
	if err := jsonutil.DecodeCanonicalInto(raw, &output); err != nil {
		return nil, errors.New(
			"workflow model or agent defaults must be a typed defaults object",
		)
	}
	if output.Agent != nil ||
		slicesContainTargetClear(output.Clear) {
		return nil, errors.New(
			"workflow model or agent defaults cannot replace the selected target",
		)
	}
	return &output, nil
}

func slicesContainTargetClear(
	values []basesession.InvocationDefaultField,
) bool {
	return slices.Contains(values, basesession.InvocationDefaultFieldAgent)
}

func workflowCallAtDeclarationPath(
	block *workflowsessionRuntime.WorkflowBlock,
	path string,
) *workflowsessionRuntime.WorkflowCall {
	if block == nil || strings.TrimSpace(path) == "" {
		return nil
	}
	var found *workflowsessionRuntime.WorkflowCall
	_ = workflowsessionRuntime.WalkWorkflowBlock(block, workflowsessionRuntime.WorkflowTreeVisitor{
		OnStep: func(node workflowsessionRuntime.WorkflowStepNode) error {
			if node.Step.Call != nil && node.Step.Call.DeclarationPath == path {
				found = node.Step.Call
				return workflowsessionRuntime.ErrStopWorkflowWalk
			}
			return nil
		},
	})
	return found
}

func (a *Admission) prepareWorkflowLLMInvocations(
	ctx context.Context,
	invocationDefaults *basesession.InvocationDefaults,
	inventory workflowAPI.Inventory,
	program *workflowsessionRuntime.WorkflowProgram,
	destinationOverrides map[string]workflowsessionRuntime.WorkflowDestinationOverride,
) error {
	if program == nil {
		return errors.New("workflow program is unavailable")
	}
	baseDefaults := basesession.InvocationDefaults{}
	if invocationDefaults != nil {
		baseDefaults = *invocationDefaults
	}

	for _, callSite := range inventory.Calls {
		call := workflowCallAtDeclarationPath(&program.Root, callSite.Path)
		if call == nil {
			return fmt.Errorf(
				"workflow call %q has no lowered runtime call",
				callSite.Path,
			)
		}
		targetNames := workflowCallTargetNames(*call, callSite.TargetUses)
		requiresTypedInvocation := false
		for _, targetName := range targetNames {
			target, found := program.Targets[targetName]
			if !found {
				return fmt.Errorf(
					"workflow call %q target %q is unavailable",
					callSite.Path,
					targetName,
				)
			}
			switch target.Kind {
			case workflowsessionRuntime.WorkflowTargetModel,
				workflowsessionRuntime.WorkflowTargetAgent,
				workflowsessionRuntime.WorkflowTargetProviderTool:
				requiresTypedInvocation = true
			default:
			}
		}
		if !requiresTypedInvocation {
			continue
		}

		// Direct-only Workflow programs do not require a Model or Agent
		// adapter. Require it only at an actual typed Base Turn boundary.
		callPreparer, hasCallPreparer := a.invocations.(WorkflowCallInvocationTargetAdapter)
		if a.invocations == nil || !hasCallPreparer {
			return errors.New(
				"workflow model and agent invocation preparation is unavailable",
			)
		}

		callDefaults := baseDefaults
		if override, found := destinationOverrides[callSite.Path]; found &&
			override.State == workflowsessionRuntime.WorkflowDestinationOverrideSet &&
			override.Configuration != nil {
			resolvedDefaults, defaultsErr := captureWorkflowInvocationDefaults(
				baseDefaults,
				override.Configuration,
			)
			if defaultsErr != nil {
				return fmt.Errorf(
					"workflow call %q destination configuration: %w",
					callSite.Path,
					defaultsErr,
				)
			}
			callDefaults = resolvedDefaults
		}
		invocation, err := compileWorkflowLLMInvocationTemplate(callSite.Call)
		if err != nil {
			return fmt.Errorf(
				"workflow call %q typed model or agent invocation: %w",
				callSite.Path,
				err,
			)
		}
		capturedDefaults, err := captureWorkflowInvocationDefaults(
			callDefaults,
			invocation.DefaultsOverride,
		)
		if err != nil {
			return fmt.Errorf(
				"workflow call %q invocation defaults: %w",
				callSite.Path,
				err,
			)
		}
		invocation.Defaults = &capturedDefaults
		invocation.DefaultsOverride = nil
		invocation.PreparedTargets = make(
			map[string]basesession.PreparedContributionPlan,
		)
		for _, targetName := range targetNames {
			target, found := program.Targets[targetName]
			if !found {
				continue
			}
			var (
				prepared basesession.PreparedContributionPlan
				err      error
				handled  bool
			)
			switch target.Kind {
			case workflowsessionRuntime.WorkflowTargetModel:
				if target.Artifact != nil {
					prepared, err = callPreparer.PrepareWorkflowModelCallInvocation(
						ctx, *target.Artifact, capturedDefaults,
					)
					handled = true
				}
			case workflowsessionRuntime.WorkflowTargetAgent:
				if target.Artifact != nil {
					prepared, err = a.prepareWorkflowAgentCallInvocation(
						ctx,
						callPreparer,
						*target.Artifact,
						capturedDefaults,
					)
					handled = true
				}
			case workflowsessionRuntime.WorkflowTargetProviderTool:
				if target.ProviderTool != nil {
					prepared, err = callPreparer.PrepareWorkflowModelCallInvocation(
						ctx, target.ProviderTool.OwnerModel, capturedDefaults,
					)
					handled = true
				}
			default:
			}
			if !handled {
				continue
			}
			if err != nil {
				return fmt.Errorf(
					"workflow call %q target %q contribution preparation: %w",
					callSite.Path, targetName, err,
				)
			}
			if target.Kind == workflowsessionRuntime.WorkflowTargetAgent &&
				prepared.Model == nil {
				return fmt.Errorf(
					"model_selection_missing: workflow call %q Agent target %q has no effective Model selection",
					callSite.Path,
					targetName,
				)
			}
			invocation.PreparedTargets[targetName] = prepared
		}
		if len(invocation.PreparedTargets) == 0 {
			invocation.PreparedTargets = nil
		}
		call.LLMTemplate = invocation
	}
	return nil
}

// prepareWorkflowAgentCallInvocation uses the selected Agent first. It asks
// for the application default Model only when neither call defaults nor the
// Agent supplied one. This preserves explicit Model precedence.
func (a *Admission) prepareWorkflowAgentCallInvocation(
	ctx context.Context,
	preparer WorkflowCallInvocationTargetAdapter,
	agent basesession.ArtifactPin,
	defaults basesession.InvocationDefaults,
) (basesession.PreparedContributionPlan, error) {
	prepared, err := preparer.PrepareWorkflowAgentCallInvocation(
		ctx,
		agent,
		defaults,
	)
	if err != nil {
		return basesession.PreparedContributionPlan{}, err
	}
	if prepared.Model != nil {
		return prepared, nil
	}

	fallback, err := a.applicationDefaultModel(ctx)
	if err != nil {
		return basesession.PreparedContributionPlan{}, fmt.Errorf(
			"model_selection_missing: application default Model: %w",
			err,
		)
	}
	if fallback == nil {
		return basesession.PreparedContributionPlan{}, errors.New(
			"model_selection_missing: Agent target has no effective Model selection",
		)
	}

	fallbackPreparer, found := preparer.(WorkflowAgentFallbackCallInvocationTargetAdapter)
	if !found {
		return basesession.PreparedContributionPlan{}, errors.New(
			"workflow Agent invocation adapter cannot apply the application default Model",
		)
	}
	prepared, err = fallbackPreparer.
		PrepareWorkflowAgentCallInvocationWithFallback(
			ctx,
			agent,
			defaults,
			*fallback,
		)
	if err != nil {
		return basesession.PreparedContributionPlan{}, err
	}
	if prepared.Model == nil {
		return basesession.PreparedContributionPlan{}, errors.New(
			"workflow Agent fallback did not prepare a Model contribution",
		)
	}
	return prepared, nil
}

func workflowCallTargetNames(
	call workflowsessionRuntime.WorkflowCall,
	fallback []workflowAPI.TargetUse,
) []string {
	if call.Target.Kind == workflowsessionRuntime.WorkflowValueLiteral {
		if value, err := jsonutil.DecodeCanonicalValue[string](
			call.Target.Literal,
		); err == nil && value != "" {
			return []string{value}
		}
	}
	output := make([]string, 0, len(fallback))
	for _, target := range fallback {
		output = append(output, target.Name)
	}
	return output
}
