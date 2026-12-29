package workflowsession

import (
	"context"
	"errors"
	"reflect"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
)

// SynchronizeBaseSession updates the runtime-only Workflow view from the
// canonical BaseSession aggregate. It never writes a checkpoint. BaseSession
// owns normal-session persistence and WorkflowSession owns only its extension.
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
	if r.closed {
		r.mu.Unlock()
		return ErrRuntimeClosed
	}
	if _, retired := r.retired[base.ID]; retired {
		r.mu.Unlock()
		return ErrSessionNotFound
	}

	current := r.sessions[base.ID]
	composerConfigurationChanged := current == nil ||
		!reflect.DeepEqual(current.Defaults, base.Defaults)
	pendingInputChanged := current != nil &&
		!reflect.DeepEqual(current.PendingInput, base.PendingInput)
	if current != nil {
		switch {
		case current.Revision > base.Revision:
			r.mu.Unlock()
			return nil
		case current.Revision == base.Revision &&
			current.EventSequence > base.EventSequence:
			r.mu.Unlock()
			return nil
		}
	}

	state := State{}
	if current != nil {
		state = StateFromSession(*current)
		if messageID := basesession.ConversationReplacementMessageID(
			current.Session,
			base,
		); messageID != "" {
			if r.discardConversationBranchLocked(
				current,
				messageID,
			) {
				current.WorkflowRevision++
				current.WorkflowUpdatedAt = base.UpdatedAt
			}
			state = StateFromSession(*current)
		}
	}

	if !state.WorkflowInitialized &&
		state.WorkflowInitialization == nil {
		initialization, found, initializationErr := sessionInitializationFromBase(
			base,
		)
		if initializationErr != nil {
			r.mu.Unlock()
			return initializationErr
		}
		if found {
			state.WorkflowInitialization = initialization
		}
	}
	next, err := SessionFromBase(base, state)
	if err != nil {
		r.mu.Unlock()
		return err
	}
	if r.sessions == nil {
		r.sessions = make(map[basesession.SessionID]*Session)
	}
	r.sessions[base.ID] = &next

	eventKind := RuntimeEventSessionChanged
	if pendingInputChanged {
		eventKind = RuntimeEventPendingInputChanged
	}
	event := r.workflowEventLocked(&next, "", eventKind)
	if composerConfigurationChanged {
		event = r.workflowEventWithComposerConfigurationLocked(
			&next,
			"",
			eventKind,
		)
	}
	event.SessionSequence = base.EventSequence
	r.publishRuntimeEventLocked(ctx, event)
	r.mu.Unlock()

	// Base events are notifications only. Reconciliation reads authoritative
	// Base snapshots and therefore also repairs a dropped subscription event.
	r.scheduleBaseTurnReconciliation(ctx, base.ID)
	return nil
}

// ForgetBaseSession removes a Workflow runtime view after canonical Base
// deletion. It cancels only process-local Workflow work and never writes a
// second tombstone.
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
			r.retired = make(map[basesession.SessionID]struct{})
		}
		r.retired[id] = struct{}{}
		r.mu.Unlock()
		return nil
	}

	deletedEvent := r.workflowEventLocked(session, "", RuntimeEventSessionDeleted)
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
	for _, trigger := range session.Triggers {
		r.cancelTriggerLocked(id, trigger.ID)
	}

	r.forgetBaseTurnDispatchesLocked(id)
	delete(r.sessions, id)
	delete(r.checkpointPending, id)
	if r.retired == nil {
		r.retired = make(map[basesession.SessionID]struct{})
	}
	r.retired[id] = struct{}{}
	closer, canClose := r.deps.Binder.(ExecutionBindingCloser)
	r.publishRuntimeEventLocked(ctx, deletedEvent)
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
