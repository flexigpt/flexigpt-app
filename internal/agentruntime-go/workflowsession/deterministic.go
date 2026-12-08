package workflowsession

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

const (
	deterministicBindingVersion           = "workflowsession-deterministic/v1"
	deterministicReceiptSystem            = "workflowsession-deterministic"
	deterministicForkReceiptSystem        = "workflowsession-fork"
	deterministicJoinReceiptSystem        = "workflowsession-join"
	deterministicReconcileReceiptSystem   = "workflowsession-reconciliation"
	deterministicResolverReceiptSystem    = "workflowsession-target-resolver"
	deterministicCompensationIntentSystem = "workflowsession-compensation-intent"
)

type deterministicCompensationIntentOutput struct {
	EffectID           EffectRecordID `json:"effectID"`
	OriginalWorkItemID WorkItemID     `json:"originalWorkItemID"`
}

// DeterministicExecutor handles only WorkItem kinds whose behavior is fully
// defined by durable Session state. It has no Artifact, provider, native-path,
// credential, callback, or transport dependency.
//
// Direct Tool work uses the composed direct Tool service. Base Turn and Emit
// work use their Runtime dispatch paths. Unsupported work returns
// handled=false rather than a synthetic successful result.
type DeterministicExecutor struct{}

type deterministicBinding struct{}

func (DeterministicExecutor) Bind(
	_ context.Context,
	request WorkDispatchRequest,
) (BindResult, bool, error) {
	item := request.WorkItem
	binding := SemanticBinding{
		Version:           deterministicBindingVersion,
		TargetFingerprint: string(item.Type) + ":" + item.ProgramPath,
		BoundAt:           time.Now().UTC(),
	}

	switch item.Type {
	case WorkItemTypeTransform,
		WorkItemTypeCondition,
		WorkItemTypeStateUpdate,
		WorkItemTypeFork,
		WorkItemTypeJoin,
		WorkItemTypeReconciliation,
		WorkItemTypeCompensation,
		WorkItemTypeTargetResolver:
		return BindResult{
			SemanticBinding: binding,
			Private:         deterministicBinding{},
		}, true, nil

	case WorkItemTypeChildCall:
		if item.Input.ChildCall == nil {
			return BindResult{}, true, errors.New(
				"child call work item has no payload",
			)
		}
		completion := item.Input.ChildCall.Completion
		if err := completion.Validate(); err != nil {
			return BindResult{}, true, err
		}
		return BindResult{
			SemanticBinding: binding,
			Wait: &WaitRequest{
				Kind:       WaitKindChild,
				Completion: &completion,
			},
			Private: deterministicBinding{},
		}, true, nil

	case WorkItemTypeWait:
		if item.Input.Wait == nil {
			return BindResult{}, true, errors.New(
				"deterministic wait work item has no wait payload",
			)
		}

		wait := item.Input.Wait.Request
		if err := wait.Validate(); err != nil {
			return BindResult{}, true, err
		}

		return BindResult{
			SemanticBinding: binding,
			Wait:            &wait,
			Private:         deterministicBinding{},
		}, true, nil

	default:
		return BindResult{}, false, nil
	}
}

func (DeterministicExecutor) Execute(
	_ context.Context,
	request WorkDispatchRequest,
	work BoundWork,
) (WorkExecutionResult, bool, error) {
	if _, found := work.Private.(deterministicBinding); !found {
		return WorkExecutionResult{}, false, nil
	}

	item := request.WorkItem
	var value jsonutil.CanonicalValue

	switch item.Type {
	case WorkItemTypeFork:
		return deterministicForkResult(item)

	case WorkItemTypeChildCall:
		return WorkExecutionResult{}, true, errors.New(
			"child call work item must settle from child completion",
		)

	case WorkItemTypeReconciliation:
		return deterministicReconciliationResult(item)

	case WorkItemTypeCompensation:
		if item.Input.Compensation == nil {
			return WorkExecutionResult{}, true, errors.New(
				"deterministic compensation work item has no payload",
			)
		}
		value := jsonutil.MustCanonicalValue(deterministicCompensationIntentOutput{
			EffectID:           item.Input.Compensation.EffectID,
			OriginalWorkItemID: item.Input.Compensation.OriginalWorkItemID,
		})
		return WorkExecutionResult{
			Output: &WorkItemOutput{
				Value: value,
				Receipt: &ExternalReceipt{
					System:      deterministicCompensationIntentSystem,
					Reference:   string(item.ID),
					ConfirmedAt: time.Now().UTC(),
				},
			},
			Confirmed: true,
		}, true, nil

	case WorkItemTypeJoin:
		return deterministicJoinResult(request.Execution, item)

	case WorkItemTypeTransform:
		if item.Input.Transform == nil {
			return WorkExecutionResult{}, true, errors.New(
				"deterministic transform work item has no transform payload",
			)
		}
		value = item.Input.Transform.Input.Clone()
		if err := validateWorkflowSchema(
			item.Input.Transform.OutputSchema,
			value,
		); err != nil {
			return WorkExecutionResult{}, true, fmt.Errorf(
				"validate transform output: %w",
				err,
			)
		}

	case WorkItemTypeCondition:
		if item.Input.Condition == nil {
			return WorkExecutionResult{}, true, errors.New(
				"deterministic condition work item has no condition payload",
			)
		}

		normalized, err := normalizeDeterministicCondition(
			item.Input.Condition.Input,
		)
		if err != nil {
			return WorkExecutionResult{}, true, err
		}
		value = normalized

	case WorkItemTypeStateUpdate:
		if item.Input.StateUpdate == nil {
			return WorkExecutionResult{}, true, errors.New(
				"deterministic state update work item has no payload",
			)
		}
		next, err := applyWorkflowStateUpdate(
			*item.Input.StateUpdate,
		)
		if err != nil {
			return WorkExecutionResult{}, true, err
		}
		if err := validateWorkflowSchema(
			item.Input.StateUpdate.Schema,
			next,
		); err != nil {
			return WorkExecutionResult{}, true, fmt.Errorf(
				"validate state update output: %w",
				err,
			)
		}
		value = next

	case WorkItemTypeTargetResolver:
		if item.Input.TargetResolver == nil {
			return WorkExecutionResult{}, true, errors.New(
				"deterministic target resolver work item has no payload",
			)
		}
		output := TargetResolverOutput{
			TargetSet: item.Input.TargetResolver.TargetSet,
			Members: append(
				[]string(nil),
				item.Input.TargetResolver.Members...,
			),
		}
		if err := output.Validate(); err != nil {
			return WorkExecutionResult{}, true, err
		}
		value = jsonutil.MustCanonicalValue(output)
		return WorkExecutionResult{
			Output: &WorkItemOutput{
				Value:          value,
				TargetResolver: &output,
				Receipt: &ExternalReceipt{
					System:      deterministicResolverReceiptSystem,
					Reference:   string(item.ID),
					ConfirmedAt: time.Now().UTC(),
				},
			},
			Confirmed: true,
		}, true, nil

	default:
		return WorkExecutionResult{}, false, nil
	}

	return WorkExecutionResult{
		Output: &WorkItemOutput{
			Value: value,
			Receipt: &ExternalReceipt{
				System:      deterministicReceiptSystem,
				Reference:   string(item.ID),
				ConfirmedAt: time.Now().UTC(),
			},
		},
		Confirmed: true,
	}, true, nil
}

type forkWorkOutput struct {
	ChildFrames []ProgramFrameID `json:"childFrames"`
}

type joinWorkFrame struct {
	ID     ProgramFrameID          `json:"id"`
	Status ProgramFrameState       `json:"status"`
	Output jsonutil.CanonicalValue `json:"output,omitempty"`
	Error  *SanitizedError         `json:"error,omitempty"`
}

type joinWorkOutput struct {
	Policy JoinWorkPolicy  `json:"policy"`
	Frames []joinWorkFrame `json:"frames"`
}

func deterministicForkResult(
	item WorkItem,
) (WorkExecutionResult, bool, error) {
	if item.Input.Fork == nil {
		return WorkExecutionResult{}, true, errors.New(
			"deterministic fork work item has no payload",
		)
	}
	if len(item.Input.Fork.ChildFrames) == 0 {
		return WorkExecutionResult{}, true, errors.New(
			"deterministic fork work item has no child frames",
		)
	}
	value := jsonutil.MustCanonicalValue(forkWorkOutput{
		ChildFrames: append(
			[]ProgramFrameID(nil),
			item.Input.Fork.ChildFrames...,
		),
	})
	return WorkExecutionResult{
		Output: &WorkItemOutput{
			Value: value,
			Receipt: &ExternalReceipt{
				System:      deterministicForkReceiptSystem,
				Reference:   string(item.ID),
				ConfirmedAt: time.Now().UTC(),
			},
		},
		Confirmed: true,
	}, true, nil
}

func deterministicReconciliationResult(
	item WorkItem,
) (WorkExecutionResult, bool, error) {
	if item.Input.Reconciliation == nil {
		return WorkExecutionResult{}, true, errors.New(
			"deterministic reconciliation work item has no payload",
		)
	}
	if err := item.Input.Reconciliation.Validate(); err != nil {
		return WorkExecutionResult{}, true, err
	}

	value := jsonutil.MustCanonicalValue(struct {
		OriginalWorkItemID WorkItemID `json:"originalWorkItemID"`
	}{
		OriginalWorkItemID: item.Input.Reconciliation.OriginalWorkItemID,
	})
	return WorkExecutionResult{
		Output: &WorkItemOutput{
			Value: value,
			Receipt: &ExternalReceipt{
				System:      deterministicReconcileReceiptSystem,
				Reference:   string(item.ID),
				ConfirmedAt: time.Now().UTC(),
			},
		},
		Confirmed: true,
	}, true, nil
}

func deterministicJoinResult(
	execution Execution,
	item WorkItem,
) (WorkExecutionResult, bool, error) {
	if item.Input.Join == nil {
		return WorkExecutionResult{}, true, errors.New(
			"deterministic join work item has no payload",
		)
	}
	if len(item.Input.Join.ChildFrames) == 0 {
		return WorkExecutionResult{}, true, errors.New(
			"deterministic join work item has no child frames",
		)
	}

	frames := make([]joinWorkFrame, 0, len(item.Input.Join.ChildFrames))
	for _, id := range item.Input.Join.ChildFrames {
		frame := mutableFrame(&execution, id)
		if frame == nil {
			return WorkExecutionResult{}, true, fmt.Errorf(
				"join work item child program frame %q is unavailable",
				id,
			)
		}
		if !frame.Status.Terminal() {
			return WorkExecutionResult{}, true, fmt.Errorf(
				"join work item child program frame %q is not terminal",
				id,
			)
		}
		value := joinWorkFrame{
			ID:     frame.ID,
			Status: frame.Status,
			Output: frame.Output.Clone(),
		}
		if frame.Error != nil {
			copyValue := *frame.Error
			copyValue.Details = frame.Error.Details.Clone()
			copyValue.Causes = append(
				[]SanitizedError(nil),
				frame.Error.Causes...,
			)
			value.Error = &copyValue
		}
		frames = append(frames, value)
	}
	output := joinWorkOutput{
		Policy: item.Input.Join.Policy,
		Frames: frames,
	}
	value := jsonutil.MustCanonicalValue(output)
	return WorkExecutionResult{
		Output: &WorkItemOutput{
			Value: value,
			Receipt: &ExternalReceipt{
				System:      deterministicJoinReceiptSystem,
				Reference:   string(item.ID),
				ConfirmedAt: time.Now().UTC(),
			},
		},
		Confirmed: true,
	}, true, nil
}

func (DeterministicExecutor) ResolveWait(
	_ context.Context,
	request WaitResolutionRequest,
) (WaitResolutionResult, bool, error) {
	if request.WorkItem.Type != WorkItemTypeWait {
		return WaitResolutionResult{}, false, nil
	}
	switch request.Wait.Request.Kind {
	case WaitKindTimer:
		return WaitResolutionResult{}, true, errors.New(
			"timer waits cannot be resolved manually",
		)
	case WaitKindEvent:
		return WaitResolutionResult{}, true, errors.New(
			"event waits cannot be resolved manually",
		)
	case WaitKindChannel:
		return WaitResolutionResult{}, true, errors.New(
			"channel waits cannot be resolved manually",
		)
	case WaitKindChild:
		return WaitResolutionResult{}, true, errors.New(
			"completion waits cannot be resolved manually",
		)
	default:
	}

	value := request.Response.Clone()
	if len(value) == 0 {
		value = jsonutil.MustCanonicalValue(nil)
	}
	if err := validateWorkflowSchema(request.Wait.Request.InputSchema, value); err != nil {
		return WaitResolutionResult{}, true, fmt.Errorf(
			"validate wait response: %w",
			err,
		)
	}

	return WaitResolutionResult{
		Output: &WorkItemOutput{
			Value: value,
			Receipt: &ExternalReceipt{
				System:      deterministicReceiptSystem,
				Reference:   string(request.Wait.ID),
				ConfirmedAt: time.Now().UTC(),
			},
		},
		Confirmed: true,
	}, true, nil
}

func normalizeDeterministicCondition(
	value jsonutil.CanonicalValue,
) (jsonutil.CanonicalValue, error) {
	direct, err := jsonutil.DecodeCanonicalValue[bool](value)
	if err == nil {
		return jsonutil.MustCanonicalValue(direct), nil
	}

	type wrappedCondition struct {
		Value *bool `json:"value"`
	}
	wrapped, err := jsonutil.DecodeCanonicalValue[wrappedCondition](value)
	if err == nil &&
		wrapped.Value != nil {
		return jsonutil.MustCanonicalValue(*wrapped.Value), nil
	}

	return nil, errors.New(
		"deterministic condition work item must contain a boolean value",
	)
}
