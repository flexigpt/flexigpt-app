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
// direct Tool service. It owns no Tool implementation, source resolution,
// client, credential, approval policy, or Tool-call transcript.
type BaseToolBinder struct {
	tools         basesession.DirectToolService
	deterministic DeterministicExecutor
}

type boundDirectTool struct {
	invocation    basesession.DirectToolInvocation
	authorization jsonutil.CanonicalValue
}

type boundDirectToolWait struct {
	invocation        basesession.DirectToolInvocation
	executorReference string
}

func NewBaseToolBinder(
	tools basesession.DirectToolService,
) (*BaseToolBinder, error) {
	if tools == nil {
		return nil, errors.New("shared direct Tool service is unavailable")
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

	invocation := request.WorkItem.Input.Tool.Invocation
	if err := invocation.Validate(); err != nil {
		return BindResult{}, err
	}

	evaluation, err := b.tools.EvaluateDirectTool(
		ctx,
		basesession.DirectToolExecutionRequest{
			Invocation: invocation,
		},
	)
	if err != nil {
		return BindResult{}, err
	}

	semantic := directToolSemanticBinding(invocation)
	switch evaluation.Decision {
	case basesession.ToolEvaluationAllowed:
		return BindResult{
			SemanticBinding: semantic,
			Private: boundDirectTool{
				invocation:    invocation,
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
			Wait: &WaitRequest{
				Kind:               WaitKind(evaluation.Wait.Kind),
				Summary:            evaluation.Wait.Summary,
				InputSchema:        evaluation.Wait.InputSchema,
				AllowedResolutions: directToolWaitResolutions(evaluation.Wait.AllowedResolutions),
				Deadline:           evaluation.Wait.ExpiresAt,
				RuntimeBound:       true,
			},
			Private: boundDirectToolWait{
				invocation:        invocation,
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

	result, err := b.tools.ExecuteDirectTool(
		ctx,
		basesession.DirectToolExecutionRequest{
			Invocation:    private.invocation,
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

	resolution, err := b.tools.ResolveDirectToolWait(
		ctx,
		basesession.DirectToolWaitResolutionRequest{
			Invocation:        private.invocation,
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
				SemanticBinding: directToolSemanticBinding(private.invocation),
				Private: boundDirectTool{
					invocation:    private.invocation,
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

func directToolSemanticBinding(
	invocation basesession.DirectToolInvocation,
) SemanticBinding {
	target := string(invocation.ID)
	if target == "" {
		target = invocation.Tool.Name
	}
	return SemanticBinding{
		Version:           directToolBindingVersion,
		TargetFingerprint: string(invocation.Tool.Binding.Kind) + ":" + target,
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
