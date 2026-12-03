package workflowsession

import (
	"context"
	"errors"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
)

// SynchronizeBaseSession updates the runtime-only Workflow view from the one
// canonical BaseSession aggregate. It never checkpoints because BaseSession
// already owns the persisted base mutation.
func (r *Runtime) SynchronizeBaseSession(
	ctx context.Context,
	base basesession.Session,
) error {
	if r == nil {
		return ErrRuntimeClosed
	}
	if ctx == nil {
		ctx = context.Background()
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	if err := base.Validate(); err != nil {
		return err
	}

	r.mu.Lock()
	defer r.mu.Unlock()

	if r.closed {
		return ErrRuntimeClosed
	}
	if _, retired := r.retired[base.ID]; retired {
		return ErrSessionNotFound
	}

	state := State{}
	if current := r.sessions[base.ID]; current != nil {
		state = StateFromSession(*current)
	}

	next, err := SessionFromBase(
		basesession.CloneSession(base),
		state,
	)
	if err != nil {
		return err
	}
	if r.sessions == nil {
		r.sessions = make(map[basesession.SessionID]*Session)
	}
	r.sessions[base.ID] = &next
	return nil
}

// ForgetBaseSession removes a Workflow runtime view after a canonical Base
// deletion. It cancels only process-local work and does not write a second
// tombstone because BaseSession already committed the deletion.
func (r *Runtime) ForgetBaseSession(
	ctx context.Context,
	id basesession.SessionID,
) error {
	if r == nil {
		return ErrRuntimeClosed
	}
	if id == "" {
		return errors.New("workflow base session id is required")
	}
	if ctx == nil {
		ctx = context.Background()
	}

	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return ErrRuntimeClosed
	}

	session := r.sessions[id]
	if session == nil {
		if r.retired == nil {
			r.retired = make(map[basesession.SessionID]SessionTombstone)
		}
		r.retired[id] = SessionTombstone{
			SessionID: id,
			DeletedAt: r.now(),
		}
		r.mu.Unlock()
		return nil
	}

	executionIDs := make([]ExecutionID, 0, len(session.Executions))
	for _, execution := range session.Executions {
		executionIDs = append(executionIDs, execution.ID)
		r.cancelExecutionDueTimesLocked(execution)
		for _, item := range execution.WorkItems {
			if cancel := r.cancels[item.ID]; cancel != nil {
				cancel()
				delete(r.cancels, item.ID)
			}
			delete(r.privateBindings, item.ID)
		}
		for _, wait := range execution.Waits {
			r.cancelWaitResolutionLocked(wait.ID)
			delete(r.privateWaits, wait.ID)
		}
		delete(r.closedExecutionBindings, execution.ID)
	}

	delete(r.sessions, id)
	delete(r.checkpointPending, id)
	if r.retired == nil {
		r.retired = make(map[basesession.SessionID]SessionTombstone)
	}
	r.retired[id] = SessionTombstone{
		SessionID: id,
		DeletedAt: r.now(),
	}
	closer, canClose := r.deps.Binder.(ExecutionBindingCloser)
	r.mu.Unlock()

	if !canClose || closer == nil {
		return nil
	}
	for _, executionID := range executionIDs {
		id := executionID
		r.launchAsync(
			"workflow base session deletion binding cleanup",
			func() {
				_ = closer.CloseExecutionBinding(
					context.WithoutCancel(ctx),
					id,
				)
			},
			nil,
		)
	}
	return nil
}
