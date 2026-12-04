package workflowsession

import (
	"context"
	"errors"
	"slices"
	"strings"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

const (
	errWorkflowToolUnavailable       = "workflow tool work item is unavailable"
	errWorkflowToolActive            = "workflow tool work item is active"
	errWorkflowToolConsumed          = "workflow tool result was consumed by a later model operation"
	errWorkflowToolProviderManaged   = "provider-managed tool calls cannot be changed manually"
	errWorkflowToolOutsideBatch      = "tool work item does not belong to the current agent-loop batch"
	errWorkflowToolSuccessful        = "successful tool work item cannot be overwritten"
	errWorkflowExecutionTerminal     = "terminal or cancelling executions cannot mutate tool calls"
	errWorkflowRecoveryPending       = "recovery review must be resolved before mutating tool calls"
	errWorkflowModelActive           = "tool calls cannot change while a model operation is active"
	errWorkflowAgentFrameUnavailable = "active workflow agent frame is unavailable"
)

func (r *Runtime) RetryToolCall(
	ctx context.Context,
	command RetryToolCallCommand,
) (*CommandReceipt, error) {
	return r.changeExecution(
		ctx,
		command.Meta,
		command.SessionID,
		command.ExecutionID,
		command,
		func(session *Session, execution *Execution) (*CommandReceipt, error) {
			if message := workflowToolControlMessage(*execution); message != "" {
				return rejectedWorkflowToolReceipt(
					command.Meta,
					session.ID,
					execution.ID,
					message,
				), nil
			}

			item := mutableWorkItem(execution, command.WorkItemID)
			if item == nil || item.Type != WorkItemTypeTool {
				return rejectedWorkflowToolReceipt(
					command.Meta,
					session.ID,
					execution.ID,
					errWorkflowToolUnavailable,
				), nil
			}
			if message := workflowToolMutationMessage(*execution, *item); message != "" {
				return rejectedWorkflowToolReceipt(
					command.Meta,
					session.ID,
					execution.ID,
					message,
				), nil
			}
			if err := toolRetryEligibility(*item).Validate(); err != nil {
				return rejectedWorkflowToolReceipt(
					command.Meta,
					session.ID,
					execution.ID,
					err.Error(),
				), nil
			}

			now := r.now()
			recordWorkRetrySnapshot(item, now)
			r.retireToolRetryRecoveryWaitsLocked(execution, item.ID)
			r.cancelRetryLocked(item.ID)
			r.cancelResourceWaitLocked(item.ID)
			delete(r.privateBindings, item.ID)

			item.State = WorkItemStateReady
			item.Requested = true
			item.Binding = nil
			item.Output = nil
			item.Error = nil
			item.LLMStream = nil
			item.PortStreams = nil
			item.RetryState = nil
			item.ResourceWait = nil
			item.WaitID = ""
			item.DispatchedAt = nil
			item.CompletedAt = nil
			item.EffectState = undispatchedEffectState(item.Effect)
			item.UpdatedAt = now

			r.touchExecutionLocked(session, execution)
			return acceptedWorkflowToolReceipt(
				command.Meta,
				session,
				execution,
				item.ID,
			), nil
		},
	)
}

func (r *Runtime) SkipToolCall(
	ctx context.Context,
	command SkipToolCallCommand,
) (*CommandReceipt, error) {
	return r.completeWorkflowToolCall(
		ctx,
		command.Meta,
		command.SessionID,
		command.ExecutionID,
		command.WorkItemID,
		basesession.ToolOutputKindSkipped,
		"the tool call was intentionally skipped by the user.",
	)
}

func (r *Runtime) CompleteToolCallAsError(
	ctx context.Context,
	command CompleteToolCallAsErrorCommand,
) (*CommandReceipt, error) {
	message := strings.TrimSpace(command.Error)
	if message == "" {
		message = "the tool call failed without a usable result."
	}
	return r.completeWorkflowToolCall(
		ctx,
		command.Meta,
		command.SessionID,
		command.ExecutionID,
		command.WorkItemID,
		basesession.ToolOutputKindError,
		message,
	)
}

func (r *Runtime) completeWorkflowToolCall(
	ctx context.Context,
	meta CommandMeta,
	sessionID basesession.SessionID,
	executionID ExecutionID,
	workItemID WorkItemID,
	kind basesession.ToolOutputKind,
	message string,
) (*CommandReceipt, error) {
	return r.changeExecution(
		ctx,
		meta,
		sessionID,
		executionID,
		struct {
			Meta       CommandMeta
			SessionID  basesession.SessionID
			Execution  ExecutionID
			WorkItemID WorkItemID
			Kind       basesession.ToolOutputKind
			Message    string
		}{
			Meta:       meta,
			SessionID:  sessionID,
			Execution:  executionID,
			WorkItemID: workItemID,
			Kind:       kind,
			Message:    message,
		},
		func(session *Session, execution *Execution) (*CommandReceipt, error) {
			if control := workflowToolControlMessage(*execution); control != "" {
				return rejectedWorkflowToolReceipt(
					meta,
					session.ID,
					execution.ID,
					control,
				), nil
			}

			item := mutableWorkItem(execution, workItemID)
			if item == nil || item.Type != WorkItemTypeTool {
				return rejectedWorkflowToolReceipt(
					meta,
					session.ID,
					execution.ID,
					errWorkflowToolUnavailable,
				), nil
			}
			if control := workflowToolMutationMessage(*execution, *item); control != "" {
				return rejectedWorkflowToolReceipt(
					meta,
					session.ID,
					execution.ID,
					control,
				), nil
			}
			switch item.State {
			case WorkItemStateReady,
				WorkItemStateFailed,
				WorkItemStateBlocked,
				WorkItemStateCompleted:
			default:
				return rejectedWorkflowToolReceipt(
					meta,
					session.ID,
					execution.ID,
					errWorkflowToolActive,
				), nil
			}
			if item.State == WorkItemStateCompleted &&
				item.Output != nil &&
				item.Output.Tool != nil &&
				item.Output.Tool.Kind == basesession.ToolOutputKindSuccess {
				return rejectedWorkflowToolReceipt(
					meta,
					session.ID,
					execution.ID,
					errWorkflowToolSuccessful,
				), nil
			}

			now := r.now()
			effect := EffectStateConfirmedNotApplied
			if item.Effect.Kind == EffectKindRead {
				effect = EffectStateNotApplicable
			}
			value := jsonutil.MustCanonicalValue(struct {
				WorkItemID WorkItemID                 `json:"workItemID"`
				Kind       basesession.ToolOutputKind `json:"kind"`
				Message    string                     `json:"message"`
			}{
				WorkItemID: item.ID,
				Kind:       kind,
				Message:    message,
			})

			item.State = WorkItemStateCompleted
			item.EffectState = effect
			item.Output = &WorkItemOutput{
				Value: value,
				Tool: &ToolOutput{
					Kind:       kind,
					Text:       message,
					Structured: value.Clone(),
					Error: map[basesession.ToolOutputKind]string{
						basesession.ToolOutputKindError: message,
					}[kind],
				},
				Receipt: &ExternalReceipt{
					System:      "workflow-manual-tool-result",
					Reference:   string(item.ID),
					ConfirmedAt: now,
					EffectState: effect,
				},
			}
			item.Error = nil
			item.WaitID = ""
			item.CompletedAt = &now
			item.UpdatedAt = now

			delete(r.privateBindings, item.ID)
			r.cancelRetryLocked(item.ID)
			r.cancelResourceWaitLocked(item.ID)
			released := r.releaseWorkResourcesLocked(execution, item.ID)
			r.wakeResourceWaitersLocked(execution, released)

			r.advanceSettledWorkLocked(
				session,
				execution,
				item.FrameID,
				item.ID,
			)
			current := mutableSessionExecution(session, execution.ID)
			if current == nil {
				return nil, ErrExecutionNotFound
			}
			item = mutableWorkItem(current, workItemID)
			if item == nil {
				return nil, ErrExecutionNotFound
			}
			r.wakeCompletionWorkWaitsLocked(session, current, *item)
			current, err := r.finalizeExecutionSettlementLocked(
				ctx,
				session,
				current.ID,
				nil,
			)
			if err != nil || current == nil {
				return nil, ErrExecutionNotFound
			}
			r.touchExecutionLocked(session, current)

			return acceptedWorkflowToolReceipt(
				meta,
				session,
				current,
				item.ID,
			), nil
		},
	)
}

func requestWorkflowAgentContinuationLocked(
	session *Session,
	execution *Execution,
	runtime *Runtime,
) error {
	if session == nil || execution == nil || runtime == nil {
		return errors.New(errWorkflowAgentFrameUnavailable)
	}
	for index := range slices.Backward(execution.ProgramFrames) {
		frame := execution.ProgramFrames[index]
		if frame.Status.Terminal() ||
			frame.Program.InterpreterID != BuiltinAgentLoopInterpreterID {
			continue
		}
		return runtime.advanceFrameLocked(
			session,
			execution,
			frame.ID,
			ProgramEvent{Kind: ProgramEventContinue},
		)
	}
	return errors.New(errWorkflowAgentFrameUnavailable)
}

func workflowToolControlMessage(execution Execution) string {
	if execution.State.Terminal() ||
		execution.Controls.CancellationRequested {
		return errWorkflowExecutionTerminal
	}
	if hasPendingRecoveryReviewWait(execution) {
		return errWorkflowRecoveryPending
	}
	return ""
}

func hasPendingRecoveryReviewWait(execution Execution) bool {
	for _, wait := range execution.Waits {
		if wait.Request.Kind != WaitKindRecovery {
			continue
		}
		if wait.Status == WaitStatusPending ||
			wait.Status == WaitStatusResolving {
			return true
		}
	}
	return false
}

func frameHasActiveLLMWork(
	execution Execution,
	frameID ProgramFrameID,
) bool {
	for _, item := range execution.WorkItems {
		if item.FrameID != frameID || item.Type != WorkItemTypeLLM {
			continue
		}
		if item.State == WorkItemStateBinding ||
			item.State == WorkItemStateDispatched {
			return true
		}
	}
	return false
}

func workflowToolMutationMessage(
	execution Execution,
	item WorkItem,
) string {
	if item.Input.Tool == nil {
		return errWorkflowToolUnavailable
	}
	if item.Input.Tool.Call.Binding.Kind == basesession.ToolBindingKindProvider {
		return errWorkflowToolProviderManaged
	}
	if item.ConsumedByWorkItemID != "" {
		return errWorkflowToolConsumed
	}

	switch item.State {
	case WorkItemStateBinding,
		WorkItemStateDispatched,
		WorkItemStateRetryWaiting,
		WorkItemStateResourceWaiting,
		WorkItemStateWaiting,
		WorkItemStateReconciling:
		return errWorkflowToolActive
	default:
	}

	frame := mutableFrame(&execution, item.FrameID)
	if frame == nil ||
		frame.Program.InterpreterID != BuiltinAgentLoopInterpreterID {
		return ""
	}
	if frameHasActiveLLMWork(execution, frame.ID) {
		return errWorkflowModelActive
	}

	var state agentLoopProgramState
	if err := jsonutil.DecodeCanonicalInto(frame.State.Data, &state); err != nil {
		return errWorkflowToolOutsideBatch
	}
	if !slices.Contains(state.PendingToolIDs, item.ID) {
		return errWorkflowToolOutsideBatch
	}
	if state.LastLLMWorkItemID != "" &&
		item.OriginWorkItemID != state.LastLLMWorkItemID {
		return errWorkflowToolOutsideBatch
	}
	return ""
}

func workflowAgentToolDispatchAllowed(
	execution Execution,
	item WorkItem,
) bool {
	if item.Type != WorkItemTypeTool {
		return true
	}
	if item.Automatic &&
		!item.Requested &&
		automationHoldApplies(
			execution.Controls.AutomaticTools,
			item.OriginWorkItemID,
		) {
		return false
	}
	return workflowAgentToolBatchDispatchAllowed(execution, item)
}

func workflowAgentToolBatchDispatchAllowed(
	execution Execution,
	item WorkItem,
) bool {
	if item.Type != WorkItemTypeTool {
		return true
	}
	frame := mutableFrame(&execution, item.FrameID)
	if frame == nil ||
		frame.Program.InterpreterID != BuiltinAgentLoopInterpreterID {
		return true
	}

	var state agentLoopProgramState
	if jsonutil.DecodeCanonicalInto(frame.State.Data, &state) != nil ||
		len(state.PendingToolIDs) == 0 {
		return true
	}

	requested := false
	for _, id := range state.PendingToolIDs {
		candidate := executionWorkItem(execution, id)
		if candidate != nil &&
			candidate.Requested &&
			!candidate.State.Terminal() {
			requested = true
			break
		}
	}

	for _, id := range state.PendingToolIDs {
		candidate := executionWorkItem(execution, id)
		if candidate == nil || candidate.State.Terminal() {
			continue
		}
		if requested {
			if candidate.Requested {
				return candidate.ID == item.ID
			}
			continue
		}
		if !candidate.Automatic {
			return false
		}
		return candidate.ID == item.ID
	}
	return false
}

func workflowAgentLLMOutputUsable(
	_ *Session,
	execution Execution,
	item WorkItem,
	result WorkExecutionResult,
) bool {
	if item.Type != WorkItemTypeLLM ||
		result.Error == nil ||
		result.Output == nil ||
		result.Output.LLM == nil {
		return false
	}
	if strings.TrimSpace(result.Output.LLM.Text) == "" &&
		len(result.Output.LLM.ToolCalls) == 0 &&
		len(result.Output.LLM.ProtocolOutputs) == 0 {
		return false
	}
	frame := mutableFrame(&execution, item.FrameID)
	return frame != nil &&
		frame.Program.InterpreterID == BuiltinAgentLoopInterpreterID
}

func workflowAgentToolObservation(
	_ *Session,
	execution Execution,
	item WorkItem,
) bool {
	if item.Input.Tool == nil {
		return false
	}
	frame := mutableFrame(&execution, item.FrameID)
	return frame != nil &&
		frame.Program.InterpreterID == BuiltinAgentLoopInterpreterID
}

func automationHoldApplies(
	hold AutomationHold,
	origin WorkItemID,
) bool {
	if !hold.Enabled {
		return false
	}
	if hold.Scope == basesession.AutomationHoldIndefinite {
		return true
	}
	return hold.TargetWorkItemID == "" ||
		hold.TargetWorkItemID == origin
}

func acceptedWorkflowToolReceipt(
	meta CommandMeta,
	session *Session,
	execution *Execution,
	workItemID WorkItemID,
) *CommandReceipt {
	return &CommandReceipt{
		CommandID:         meta.ID,
		Accepted:          true,
		SessionID:         session.ID,
		ExecutionID:       execution.ID,
		SessionRevision:   workflowSessionRevision(session),
		ExecutionRevision: execution.Revision,
		WorkItemIDs:       []WorkItemID{workItemID},
	}
}

func rejectedWorkflowToolReceipt(
	meta CommandMeta,
	sessionID basesession.SessionID,
	executionID ExecutionID,
	message string,
) *CommandReceipt {
	return &CommandReceipt{
		CommandID:   meta.ID,
		SessionID:   sessionID,
		ExecutionID: executionID,
		Message:     message,
	}
}
