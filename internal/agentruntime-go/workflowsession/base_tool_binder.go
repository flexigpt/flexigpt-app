package workflowsession

import (
	"context"
	"errors"
	"time"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

const directToolBindingVersion = "base-tool/v1"

// BaseToolBinder adapts graph-scheduled direct Tool work to the shared
// BaseSession ToolExecutor contract. It owns no Tool implementation, source
// resolution, client, credential, approval policy, or Tool-call transcript.
type BaseToolBinder struct {
	tools         basesession.ToolExecutor
	deterministic DeterministicExecutor
}

type boundDirectTool struct {
	call          basesession.ToolCall
	authorization jsonutil.CanonicalValue
}

type boundDirectToolWait struct {
	call              basesession.ToolCall
	executorReference string
}

func NewBaseToolBinder(
	tools basesession.ToolExecutor,
) (*BaseToolBinder, error) {
	if tools == nil {
		return nil, errors.New("shared BaseSession Tool executor is unavailable")
	}
	return &BaseToolBinder{tools: tools}, nil
}

func (b *BaseToolBinder) BindWork(
	ctx context.Context,
	request WorkDispatchRequest,
) (BindResult, error) {
	if result, handled, err := b.deterministic.Bind(ctx, request); handled || err != nil {
		return result, err
	}
	if request.WorkItem.Type != WorkItemTypeTool {
		return BindResult{}, errors.New("workflow work item has no bound executor")
	}
	return b.bindDirectTool(ctx, request)
}

func (b *BaseToolBinder) ExecuteWork(
	ctx context.Context,
	request WorkDispatchRequest,
	bound BoundWork,
) (WorkExecutionResult, error) {
	if result, handled, err := b.deterministic.Execute(ctx, request, bound); handled || err != nil {
		return result, err
	}
	if request.WorkItem.Type != WorkItemTypeTool {
		return WorkExecutionResult{}, errors.New("workflow work item has no bound executor")
	}
	return b.executeDirectTool(ctx, request, bound)
}

func (b *BaseToolBinder) ResolveWait(
	ctx context.Context,
	request WaitResolutionRequest,
) (WaitResolutionResult, error) {
	if result, handled, err := b.deterministic.ResolveWait(ctx, request); handled || err != nil {
		return result, err
	}
	return b.resolveDirectToolWait(ctx, request)
}

func (b *BaseToolBinder) ValidatePortPlans(
	_ context.Context,
	request WorkDispatchRequest,
) error {
	if len(request.WorkItem.Ports) == 0 {
		return nil
	}
	if request.WorkItem.Type != WorkItemTypeTool {
		return errors.New("port adaptation is unavailable for this work item")
	}
	return validateDirectToolPortTransport(request.WorkItem)
}

func (b *BaseToolBinder) bindDirectTool(
	ctx context.Context,
	request WorkDispatchRequest,
) (BindResult, error) {
	if b == nil || b.tools == nil || request.WorkItem.Input.Tool == nil {
		return BindResult{}, errors.New("workflow Tool binding is unavailable")
	}

	proposal := request.WorkItem.Input.Tool.Proposal
	if proposal.Binding.Kind == basesession.ToolBindingKindUnresolved {
		return BindResult{}, errors.New(
			"workflow Tool binding was not prepared during admission",
		)
	}
	if err := proposal.Validate(); err != nil {
		return BindResult{}, err
	}

	call := directToolCall(proposal)
	evaluation, err := b.tools.EvaluateTool(
		ctx,
		basesession.ToolExecutionRequest{
			SessionID: request.Session.ID,
			ToolCall:  call,
		},
	)
	if err != nil {
		return BindResult{}, err
	}

	semantic := directToolSemanticBinding(call)
	switch evaluation.Decision {
	case basesession.ToolEvaluationAllowed:
		return BindResult{
			SemanticBinding: semantic,
			BoundToolCall:   &proposal,
			Private: boundDirectTool{
				call:          call,
				authorization: evaluation.Authorization,
			},
		}, nil

	case basesession.ToolEvaluationDenied:
		result := basesession.ToolExecutionResult{
			HasResult: true,
			Kind:      basesession.ToolResultKindError,
			Text:      evaluation.Reason,
			Error:     evaluation.Reason,
		}
		if evaluation.Result != nil {
			result = *evaluation.Result
		}
		return BindResult{
			SemanticBinding: semantic,
			BoundToolCall:   &proposal,
			ImmediateOutput: directToolOutput(result),
		}, nil

	case basesession.ToolEvaluationWait:
		if evaluation.Wait == nil {
			return BindResult{}, errors.New(
				"tool evaluator returned a wait without details",
			)
		}
		return BindResult{
			SemanticBinding: semantic,
			BoundToolCall:   &proposal,
			Wait: &WaitRequest{
				Kind:               WaitKind(evaluation.Wait.Kind),
				Summary:            evaluation.Wait.Summary,
				InputSchema:        evaluation.Wait.InputSchema,
				AllowedResolutions: directToolWaitResolutions(evaluation.Wait.AllowedResolutions),
				Deadline:           evaluation.Wait.ExpiresAt,
				RuntimeBound:       true,
			},
			Private: boundDirectToolWait{
				call:              call,
				executorReference: evaluation.Wait.ExecutorReference,
			},
		}, nil

	default:
		return BindResult{}, errors.New(
			"tool evaluator returned an unsupported decision",
		)
	}
}

func (b *BaseToolBinder) executeDirectTool(
	ctx context.Context,
	request WorkDispatchRequest,
	bound BoundWork,
) (WorkExecutionResult, error) {
	private, found := bound.Private.(boundDirectTool)
	if !found {
		return WorkExecutionResult{}, errors.New(
			"workflow Tool has no BaseSession execution binding",
		)
	}

	result, err := b.tools.ExecuteTool(
		ctx,
		basesession.ToolExecutionRequest{
			SessionID:     request.Session.ID,
			ToolCall:      private.call,
			Authorization: private.authorization,
		},
	)
	if err != nil {
		return directToolFailure(request.WorkItem.Effect, err), nil
	}
	return directToolResult(result), nil
}

func (b *BaseToolBinder) resolveDirectToolWait(
	ctx context.Context,
	request WaitResolutionRequest,
) (WaitResolutionResult, error) {
	private, found := request.Private.(boundDirectToolWait)
	if !found {
		return WaitResolutionResult{}, errors.New(
			"workflow Tool wait has no BaseSession resolver binding",
		)
	}

	resolution, err := b.tools.ResolveToolWait(
		ctx,
		basesession.ToolWaitResolutionRequest{
			SessionID:         request.Session.ID,
			ToolCall:          private.call,
			Resolution:        basesession.WaitResolution(request.Resolution),
			Input:             request.Response,
			ExecutorReference: private.executorReference,
		},
	)
	if err != nil {
		return WaitResolutionResult{}, err
	}

	switch resolution.Status {
	case basesession.ToolWaitResolutionApproved:
		return WaitResolutionResult{
			Resume: true,
			Bound: &BoundWork{
				SemanticBinding: directToolSemanticBinding(private.call),
				Private: boundDirectTool{
					call:          private.call,
					authorization: resolution.Authorization,
				},
			},
		}, nil

	case basesession.ToolWaitResolutionDenied:
		result := basesession.ToolExecutionResult{
			HasResult: true,
			Kind:      basesession.ToolResultKindError,
			Text:      "Tool execution was denied",
			Error:     "Tool execution was denied",
		}
		if resolution.Result != nil {
			result = *resolution.Result
		}
		return WaitResolutionResult{
			Output:    directToolOutput(result),
			Confirmed: true,
		}, nil

	default:
		return WaitResolutionResult{}, errors.New(
			"tool wait resolver returned an unsupported status",
		)
	}
}

func directToolCall(
	proposal basesession.ToolCallProposal,
) basesession.ToolCall {
	return basesession.ToolCall{
		ID:              proposal.ID,
		ProviderCallID:  proposal.ProviderCallID,
		Name:            proposal.Name,
		ChoiceID:        proposal.ChoiceID,
		DisplayName:     proposal.DisplayName,
		Description:     proposal.Description,
		Type:            proposal.Type,
		Arguments:       proposal.Arguments,
		Binding:         proposal.Binding,
		Required:        proposal.Required,
		ProviderManaged: proposal.ProviderManaged,
		Automatic:       proposal.Automatic,
		Source:          proposal.Source,
	}
}

func directToolSemanticBinding(
	call basesession.ToolCall,
) SemanticBinding {
	target := string(call.ID)
	if target == "" {
		target = call.Name
	}
	return SemanticBinding{
		Version:           directToolBindingVersion,
		TargetFingerprint: string(call.Binding.Kind) + ":" + target,
		BoundAt:           time.Now().UTC(),
	}
}

func directToolWaitResolutions(
	values []basesession.WaitResolution,
) []WaitResolution {
	output := make([]WaitResolution, 0, len(values))
	for _, value := range values {
		output = append(output, WaitResolution(value))
	}
	return output
}

func directToolOutput(
	result basesession.ToolExecutionResult,
) *WorkItemOutput {
	if !result.Structured.Valid() {
		result.Structured = jsonutil.MustCanonicalValue(struct {
			Kind  basesession.ToolResultKind `json:"kind"`
			Text  string                     `json:"text,omitempty"`
			Error string                     `json:"error,omitempty"`
		}{
			Kind:  result.Kind,
			Text:  result.Text,
			Error: result.Error,
		})
	}
	return &WorkItemOutput{
		Value: result.Structured,
		Tool:  &result,
	}
}

func directToolResult(
	result basesession.ToolExecutionResult,
) WorkExecutionResult {
	output := directToolOutput(result)
	if result.Kind != basesession.ToolResultKindUncertain {
		return WorkExecutionResult{
			Output:    output,
			Confirmed: true,
		}
	}

	effect := EffectStateUncertain
	return WorkExecutionResult{
		Output: output,
		Error: ClassifyDomainError(
			errors.New(result.Error),
			"tool_outcome_uncertain",
			ErrorCategoryUncertainty,
		),
		Confirmed:   false,
		EffectState: &effect,
	}
}

func directToolFailure(
	effect EffectContract,
	cause error,
) WorkExecutionResult {
	result := basesession.ToolExecutionResult{
		HasResult: true,
		Kind:      basesession.ToolResultKindError,
		Text:      cause.Error(),
		Error:     cause.Error(),
	}
	if effect.Kind == EffectKindRead {
		state := EffectStateNotApplicable
		return WorkExecutionResult{
			Output:      directToolOutput(result),
			Confirmed:   true,
			EffectState: &state,
		}
	}

	state := EffectStateUncertain
	return WorkExecutionResult{
		Output: directToolOutput(result),
		Error: ClassifyDomainError(
			cause,
			"tool_execution_failed",
			ErrorCategoryUncertainty,
		),
		Confirmed:   false,
		EffectState: &state,
	}
}

func validateDirectToolPortTransport(
	item WorkItem,
) error {
	for _, plan := range item.Ports {
		if plan.Direction == WorkflowPortDirectionInput {
			return errors.New("tool workItems do not accept workflow input ports")
		}
		if plan.Direction == WorkflowPortDirectionOutput &&
			plan.Stream {
			return errors.New("tool workItems do not support streamed output ports")
		}
	}
	return nil
}
