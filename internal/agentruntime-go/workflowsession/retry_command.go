package workflowsession

import (
	"context"
	"errors"
)

func (r *Runtime) RetryWorkItem(
	ctx context.Context,
	command RetryWorkItemCommand,
) (*CommandReceipt, error) {
	return r.changeExecution(
		ctx,
		command.Meta,
		command.SessionID,
		command.ExecutionID,
		command,
		func(session *Session, execution *Execution) (*CommandReceipt, error) {
			if execution.State.Terminal() {
				return &CommandReceipt{
					CommandID:   command.Meta.ID,
					SessionID:   session.ID,
					ExecutionID: execution.ID,
					Message:     "terminal execution work cannot be retried",
				}, nil
			}
			if execution.Controls.CancellationRequested {
				return &CommandReceipt{
					CommandID:   command.Meta.ID,
					SessionID:   session.ID,
					ExecutionID: execution.ID,
					Message:     "cancelling execution work cannot be retried",
				}, nil
			}

			item := mutableWorkItem(execution, command.WorkItemID)
			if item == nil {
				return &CommandReceipt{
					CommandID:   command.Meta.ID,
					SessionID:   session.ID,
					ExecutionID: execution.ID,
					Message:     "work item is unavailable",
				}, nil
			}
			if item.ConsumedByWorkItemID != "" {
				return &CommandReceipt{
					CommandID:   command.Meta.ID,
					SessionID:   session.ID,
					ExecutionID: execution.ID,
					Message:     "consumed work item cannot be retried",
				}, nil
			}
			if !item.State.Terminal() {
				return &CommandReceipt{
					CommandID:   command.Meta.ID,
					SessionID:   session.ID,
					ExecutionID: execution.ID,
					Message:     "work item is active",
				}, nil
			}

			switch item.Type {
			case WorkItemTypeTool:
				if err := workflowToolRetryEligibility(*item).Validate(); err != nil {
					return &CommandReceipt{
						CommandID:   command.Meta.ID,
						SessionID:   session.ID,
						ExecutionID: execution.ID,
						Message:     err.Error(),
					}, nil
				}
			case WorkItemTypeBaseTurn:
				if item.Input.BaseTurn == nil {
					return nil, errors.New("base turn work item has no payload")
				}
				if !workflowBaseTurnRetryEligible(*item) {
					return &CommandReceipt{
						CommandID:   command.Meta.ID,
						SessionID:   session.ID,
						ExecutionID: execution.ID,
						Message:     "completed response work is retried by editing and resending the message",
					}, nil
				}
			default:
				return &CommandReceipt{
					CommandID:   command.Meta.ID,
					SessionID:   session.ID,
					ExecutionID: execution.ID,
					Message:     "manual retry is unsupported for this work item",
				}, nil
			}

			if item.Type == WorkItemTypeBaseTurn {
				work := item.Input.BaseTurn
				switch {
				case work.Reference != nil && work.Reference.Admitted:
					work.RetrySourceTurnID = work.Reference.TurnID
					work.Reference = nil
					work.Admission = nil
				case work.Admission != nil:
					work.Reference = nil
					work.RetrySourceTurnID = ""
				default:
					return &CommandReceipt{
						CommandID:   command.Meta.ID,
						SessionID:   session.ID,
						ExecutionID: execution.ID,
						Message:     "base turn work has no retry admission source",
					}, nil
				}
			}

			delete(r.privateBindings, item.ID)
			r.cancelRetryLocked(item.ID)
			r.cancelResourceWaitLocked(item.ID)
			r.cancelBaseTurnAttemptDeadlineLocked(
				session.ID,
				execution.ID,
				item.ID,
			)

			item.State = WorkItemStateReady
			item.Binding = nil
			item.Output = nil
			item.Error = nil
			item.CompletedAt = nil
			item.DispatchedAt = nil
			item.WaitID = ""
			item.RetryState = nil
			item.ResourceWait = nil
			item.BudgetConcurrencyWait = false
			item.PortStreams = nil
			item.EffectState = undispatchedEffectState(item.Effect)
			item.Requested = true
			item.UpdatedAt = r.now()

			r.touchExecutionLocked(session, execution)
			return &CommandReceipt{
				CommandID:         command.Meta.ID,
				Accepted:          true,
				SessionID:         session.ID,
				ExecutionID:       execution.ID,
				SessionRevision:   workflowSessionRevision(session),
				ExecutionRevision: execution.Revision,
				WorkItemIDs:       []WorkItemID{item.ID},
			}, nil
		},
	)
}
