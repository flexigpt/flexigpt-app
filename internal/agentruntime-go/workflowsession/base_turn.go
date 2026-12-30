package workflowsession

import (
	"context"
	"errors"
	"strconv"
	"time"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

const (
	baseTurnBindingVersion   = "base-turn/v1"
	baseTurnRetryDelay       = time.Second
	baseTurnSubscriberBuffer = 4096
	baseTurnCancelledMessage = "Base Turn admission was cancelled before it was accepted"
)

type baseTurnAdmissionKey struct {
	sessionID   basesession.SessionID
	executionID ExecutionID
	workItemID  WorkItemID
}

type baseTurnControlDeliveryKey struct {
	baseTurnAdmissionKey

	commandID basesession.CommandID
}

func baseTurnAdmissionKeyFor(
	sessionID basesession.SessionID,
	executionID ExecutionID,
	workItemID WorkItemID,
) baseTurnAdmissionKey {
	return baseTurnAdmissionKey{sessionID, executionID, workItemID}
}

// BaseTurnService is an internal Workflow-to-Base adapter. Its subscription
// is not a UI event source. Workflow Runtime translates relevant Base events
// into its own public RuntimeEvent contract.
type BaseTurnService interface {
	StartExternalTurn(
		ctx context.Context,
		command basesession.StartExternalTurnCommand,
	) (*basesession.CommandReceipt, error)
	AdmitConversationInput(
		ctx context.Context,
		command basesession.AdmitConversationInputCommand,
	) (*basesession.CommandReceipt, error)
	UpdateSessionConfiguration(
		ctx context.Context,
		command basesession.UpdateSessionConfigurationCommand,
	) (*basesession.CommandReceipt, error)
	PublishConversation(
		ctx context.Context,
		command basesession.PublishConversationCommand,
	) (*basesession.CommandReceipt, error)
	DeleteSession(
		ctx context.Context,
		command basesession.DeleteSessionCommand,
	) (*basesession.CommandReceipt, error)
	GetSession(
		ctx context.Context,
		id basesession.SessionID,
	) (basesession.Session, error)
	GetTurnSnapshot(
		ctx context.Context,
		id basesession.TurnID,
	) (basesession.TurnSnapshot, error)
	CancelTurn(
		ctx context.Context,
		command basesession.CancelTurnCommand,
	) (*basesession.CommandReceipt, error)
	Subscribe(buffer int) (<-chan basesession.RuntimeEvent, func())
}

func (r *Runtime) BindBaseTurns(service BaseTurnService) error {
	if r == nil || service == nil {
		return errors.New("workflow Base Turn service is unavailable")
	}

	events, unsubscribe := service.Subscribe(baseTurnSubscriberBuffer)
	done := make(chan struct{})

	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		unsubscribe()
		return ErrRuntimeClosed
	}
	previousUnsubscribe := r.baseTurnUnsubscribe
	previousDone := r.baseTurnEventsDone
	r.baseTurnGeneration++
	generation := r.baseTurnGeneration
	r.baseTurns = service
	r.baseTurnUnsubscribe = unsubscribe
	r.baseTurnEventsDone = done
	r.mu.Unlock()

	if previousUnsubscribe != nil {
		previousUnsubscribe()
	}
	if previousDone != nil {
		<-previousDone
	}

	r.launchAsync("WorkflowSession Base Turn notifications", func() {
		defer close(done)
		currentUnsubscribe := unsubscribe
		//nolint:gocritic // Need the defer reassign.
		defer func() { currentUnsubscribe() }()
		for {
			var event basesession.RuntimeEvent
			//nolint:staticcheck // Select is ok.
			select {
			case next, open := <-events:
				if !open {
					nextEvents, nextUnsubscribe := service.Subscribe(baseTurnSubscriberBuffer)
					r.mu.Lock()
					if r.closed || r.baseTurnGeneration != generation {
						r.mu.Unlock()
						nextUnsubscribe()
						return
					}
					currentUnsubscribe = nextUnsubscribe
					r.baseTurnUnsubscribe = nextUnsubscribe
					events = nextEvents
					for _, session := range r.sessions {
						r.publishRuntimeEventLocked(
							context.Background(),
							r.workflowEventLocked(session, "", RuntimeEventResyncRequired),
						)
					}
					r.mu.Unlock()
					// The old subscriber overflowed or was otherwise lost.
					// Reconcile asynchronously after reconnecting. Do not
					// perform a full Base snapshot scan in this reader loop.
					r.scheduleBaseTurnReconciliation(
						context.Background(),
						"",
					)
					continue
				}
				event = next
			}
			r.mu.RLock()
			current := r.baseTurnGeneration == generation && !r.closed
			r.mu.RUnlock()
			if !current {
				return
			}
			if event.SessionID == "" {
				r.reconcileReferencedBaseTurns(context.Background(), "")
			} else {
				r.handleBaseTurnEvent(context.Background(), event)
			}
		}
	}, nil)
	return nil
}

func (r *Runtime) scheduleBaseTurnReconciliation(
	ctx context.Context,
	sessionID basesession.SessionID,
) {
	if r == nil {
		return
	}
	if ctx == nil {
		ctx = context.Background()
	}

	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return
	}
	if r.baseTurnReconcileVersions == nil {
		r.baseTurnReconcileVersions = make(
			map[basesession.SessionID]uint64,
		)
	}
	if r.baseTurnReconcileRunning == nil {
		r.baseTurnReconcileRunning = make(
			map[basesession.SessionID]bool,
		)
	}

	r.baseTurnReconcileVersions[sessionID]++
	if r.baseTurnReconcileRunning[sessionID] {
		r.mu.Unlock()
		return
	}
	r.baseTurnReconcileRunning[sessionID] = true
	r.mu.Unlock()

	r.launchAsync("WorkflowSession Base Turn reconciliation", func() {
		r.runBaseTurnReconciliation(
			context.WithoutCancel(ctx),
			sessionID,
		)
	}, nil)
}

// runBaseTurnReconciliation processes the newest requested Base view and
// repeats only when a newer request arrived during the prior scan. This keeps
// the Base event reader independent from snapshot and persistence latency.
func (r *Runtime) runBaseTurnReconciliation(
	ctx context.Context,
	sessionID basesession.SessionID,
) {
	for {
		r.mu.RLock()
		if r.closed {
			r.mu.RUnlock()
			return
		}
		generation := r.baseTurnReconcileVersions[sessionID]
		r.mu.RUnlock()

		r.reconcileReferencedBaseTurns(ctx, sessionID)

		r.mu.Lock()
		if r.closed {
			delete(r.baseTurnReconcileRunning, sessionID)
			r.mu.Unlock()
			return
		}
		if r.baseTurnReconcileVersions[sessionID] == generation {
			delete(r.baseTurnReconcileVersions, sessionID)
			delete(r.baseTurnReconcileRunning, sessionID)
			r.mu.Unlock()
			return
		}
		r.mu.Unlock()
	}
}

func (r *Runtime) handleBaseTurnEvent(
	ctx context.Context,
	event basesession.RuntimeEvent,
) {
	r.observeBaseRuntimeEvent(event)

	switch event.Kind {
	case basesession.RuntimeEventConversationInputAdmitted,
		basesession.RuntimeEventConversationPublished,
		basesession.RuntimeEventConversationMessageAdded,
		basesession.RuntimeEventConversationReplaced:
		r.forwardBaseConversationMessage(ctx, event)

	case basesession.RuntimeEventModelOutputAppended:
		r.forwardBaseTurnOutput(ctx, event)
		return

	case basesession.RuntimeEventModelOperationFinished:
		r.forwardBaseTurnCompletion(ctx, event)
	default:
	}

	if event.TurnID == "" {
		switch event.Kind {
		case basesession.RuntimeEventSessionCreated,
			basesession.RuntimeEventSessionRenamed,
			basesession.RuntimeEventSessionConfigurationChanged,
			basesession.RuntimeEventSessionPendingInputChanged:
			r.forwardBaseSessionState(ctx, event)
		default:
		}
		return
	}

	if event.Kind != basesession.RuntimeEventModelOutputAppended {
		r.forwardBaseTurnState(ctx, event)
	}
	// Reconciliation can read snapshots, settle WorkItems, write Workflow
	// state, and schedule additional work. Coalesce it outside the Base
	// subscriber reader so model stream delivery cannot fill its buffer.
	r.scheduleBaseTurnReconciliation(ctx, event.SessionID)
}

func (r *Runtime) reconcileReferencedBaseTurns(
	ctx context.Context,
	sessionID basesession.SessionID,
	onlyTurnIDs ...basesession.TurnID,
) {
	r.mu.RLock()
	service := r.baseTurns
	locations := r.baseTurnLocationsLocked(sessionID, onlyTurnIDs...)
	r.mu.RUnlock()
	if service == nil {
		return
	}

	for _, location := range locations {
		snapshot, err := service.GetTurnSnapshot(ctx, location.turnID)
		r.settleBaseTurnSnapshot(ctx, location, snapshot, err)
	}
}

type baseTurnLocation struct {
	sessionID   basesession.SessionID
	executionID ExecutionID
	workItemID  WorkItemID
	turnID      basesession.TurnID
}

func (r *Runtime) baseTurnLocationsLocked(
	sessionID basesession.SessionID,
	onlyTurnIDs ...basesession.TurnID,
) []baseTurnLocation {
	wanted := make(map[basesession.TurnID]struct{}, len(onlyTurnIDs))
	for _, id := range onlyTurnIDs {
		wanted[id] = struct{}{}
	}
	output := make([]baseTurnLocation, 0)
	for currentID, session := range r.sessions {
		if sessionID != "" && currentID != sessionID {
			continue
		}
		for _, execution := range session.Executions {
			for _, item := range execution.WorkItems {
				if item.Input.BaseTurn == nil ||
					item.Input.BaseTurn.Reference == nil ||
					item.State.Terminal() {
					continue
				}
				reference := item.Input.BaseTurn.Reference
				if len(wanted) != 0 {
					if _, found := wanted[reference.TurnID]; !found {
						continue
					}
				}
				output = append(output, baseTurnLocation{
					sessionID:   currentID,
					executionID: execution.ID,
					workItemID:  item.ID,
					turnID:      reference.TurnID,
				})
			}
		}
	}
	return output
}

func (r *Runtime) settleBaseTurnSnapshot(
	ctx context.Context,
	location baseTurnLocation,
	snapshot basesession.TurnSnapshot,
	snapshotErr error,
) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.closed {
		return
	}

	session, execution, err := r.executionLocked(
		location.sessionID,
		location.executionID,
	)
	if err != nil {
		return
	}
	item := mutableWorkItem(execution, location.workItemID)
	if item == nil || item.Input.BaseTurn == nil ||
		item.Input.BaseTurn.Reference == nil ||
		item.State.Terminal() {
		return
	}
	work := item.Input.BaseTurn
	reference := work.Reference
	if reference.TurnID != location.turnID {
		return
	}

	if snapshotErr != nil {
		if !reference.Admitted {
			key := baseTurnAdmissionKeyFor(
				location.sessionID,
				location.executionID,
				location.workItemID,
			)
			_, admissionInFlight := r.baseTurnAdmissions[key]
			if (execution.Controls.CancellationRequested ||
				reference.ConstraintError != nil) &&
				!admissionInFlight &&
				errors.Is(snapshotErr, basesession.ErrTurnNotFound) {
				state := WorkItemStateCancelled
				failure := &SanitizedError{
					Code:     workflowCancelledBeforeInvocation,
					Category: ErrorCategoryCancellation,
					Message:  baseTurnCancelledMessage,
				}
				if reference.ConstraintError != nil {
					state = WorkItemStateFailed
					failure = cloneWorkflowSanitizedError(reference.ConstraintError)
				}
				execution = r.settleUndispatchedWorkLocked(
					session,
					execution,
					item,
					state,
					failure,
					true,
				)
				if execution != nil {
					_ = r.commitTerminalMutationLocked(
						ctx,
						session,
						location.executionID,
						checkpointReasonBaseTurnSettled,
						RuntimeEventWorkChanged,
					)
				}
				return
			}
			if !execution.Controls.CancellationRequested {
				r.resumeBaseTurnAdmissionsLocked(ctx, session)
			}
			return
		}
		r.settleUndispatchedWorkLocked(
			session,
			execution,
			item,
			WorkItemStateFailed,
			&SanitizedError{
				Code:     "base_turn_reference_missing",
				Category: ErrorCategoryExecution,
				Message:  snapshotErr.Error(),
			},
			true,
		)
		_ = r.commitTerminalMutationLocked(
			ctx,
			session,
			location.executionID,
			checkpointReasonBaseTurnIntegrityFailed,
			RuntimeEventWorkChanged,
		)
		return
	}
	if snapshot.SessionID != location.sessionID ||
		snapshot.Turn.ID != reference.TurnID {
		r.settleUndispatchedWorkLocked(
			session,
			execution,
			item,
			WorkItemStateFailed,
			&SanitizedError{
				Code:     "base_turn_reference_conflict",
				Category: ErrorCategoryExecution,
				Message:  "Base Turn reference differs from the Workflow node owner",
			},
			true,
		)
		_ = r.commitTerminalMutationLocked(
			ctx,
			session,
			location.executionID,
			checkpointReasonBaseTurnIntegrityFailed,
			RuntimeEventWorkChanged,
		)
		return
	}

	if work.Admission != nil &&
		!baseTurnAdmissionMatches(snapshot.Turn, *work.Admission) {
		r.settleUndispatchedWorkLocked(
			session,
			execution,
			item,
			WorkItemStateFailed,
			&SanitizedError{
				Code:     "base_turn_reference_conflict",
				Category: ErrorCategoryExecution,
				Message:  "Base Turn owner, scope, or policy differs from the Workflow admission intent",
			},
			true,
		)
		_ = r.commitTerminalMutationLocked(
			ctx,
			session,
			location.executionID,
			checkpointReasonBaseTurnIntegrityFailed,
			RuntimeEventWorkChanged,
		)
		return
	}

	changed := false
	if !reference.Admitted {
		reference.Admitted = true
		changed = true
	}
	if work.Admission != nil {
		work.Admission = nil
		changed = true
	}
	if work.RetrySourceTurnID != "" {
		work.RetrySourceTurnID = ""
		changed = true
	}
	if retryChanged, retryErr := r.transferRetryBaseTurnSourceLocked(
		execution,
		item,
		reference.TurnID,
	); retryErr != nil {
		if reference.ConstraintError == nil {
			setBaseTurnConstraintError(
				reference,
				ClassifyDomainError(
					retryErr,
					"base_turn_retry_transfer_failed",
					ErrorCategoryExecution,
				),
			)
			changed = true
		}
		controlCount := len(reference.Controls)
		r.queueBaseTurnCancellationLocked(execution, item)
		if len(reference.Controls) != controlCount {
			changed = true
		}
	} else if retryChanged {
		changed = true
	}
	if execution.Controls.CancellationRequested ||
		reference.ConstraintError != nil {
		controlCount := len(reference.Controls)
		r.queueBaseTurnCancellationLocked(execution, item)
		if len(reference.Controls) != controlCount {
			changed = true
		}
	}

	usageChanged, usageErr := r.accountBaseTurnUsageLocked(
		execution,
		item,
		snapshot.Turn,
	)
	if usageChanged {
		changed = true
	}
	if usageErr != nil {
		setBaseTurnConstraintError(
			reference,
			baseTurnConstraintError(usageErr),
		)
		r.queueBaseTurnCancellationLocked(execution, item)
		changed = true
	}
	if !snapshot.Turn.State.Terminal() {
		if item.State == WorkItemStateBinding ||
			item.State == WorkItemStateReady {
			item.State = WorkItemStateWaiting
			item.UpdatedAt = r.now()
			changed = true
		}
		if attempt := baseTurnAttempt(execution, reference); attempt != nil &&
			attempt.State == AttemptStateIntent {
			attempt.State = AttemptStateDispatched
			changed = true
		}
		if attempt := activeAttempt(execution, item.ID); attempt != nil {
			if attempt.State != AttemptStateDispatched {
				attempt.State = AttemptStateDispatched
				changed = true
			}
		}
		if changed {
			r.touchExecutionLocked(session, execution)
			reason := checkpointReasonBaseTurnReattached
			if reference.ConstraintError != nil {
				reason = checkpointReasonBaseTurnUsageExceeded
			}
			if r.persistLocked(ctx, reason, session) == nil {
				r.armSessionExecutionTimersLocked(ctx, session)
				r.publishLocked(ctx, session, execution.ID, RuntimeEventWorkChanged)
			}
		}
		return
	}

	if reference.ConstraintError != nil {
		r.finishWorkLocked(
			session,
			execution,
			item,
			baseTurnAttempt(execution, reference),
			WorkExecutionResult{
				Error:     cloneWorkflowSanitizedError(reference.ConstraintError),
				Confirmed: true,
			},
		)
	} else {
		output := baseTurnWorkOutput(session.Session, snapshot.Turn)
		result := WorkExecutionResult{
			Output: &WorkItemOutput{
				Value:    jsonutil.MustCanonicalValue(output),
				BaseTurn: &output,
				Receipt: &ExternalReceipt{
					System:      "base-turn",
					Reference:   string(output.TurnID),
					ConfirmedAt: r.now(),
					EffectState: EffectStateNotApplicable,
				},
			},
			Confirmed: true,
		}
		if snapshot.Turn.Outcome == nil ||
			snapshot.Turn.Outcome.Kind != basesession.TurnOutcomeCompleted {
			result.Error = baseTurnOutcomeError(snapshot.Turn)
		}
		r.finishWorkLocked(
			session,
			execution,
			item,
			baseTurnAttempt(execution, reference),
			result,
		)
	}
	_ = r.commitTerminalMutationLocked(
		ctx,
		session,
		location.executionID,
		checkpointReasonBaseTurnSettled,
		RuntimeEventWorkChanged,
	)
}

func baseTurnWorkOutput(
	base basesession.Session,
	turn basesession.Turn,
) BaseTurnOutput {
	output := BaseTurnOutput{TurnID: turn.ID}
	if len(turn.ModelOperations) == 0 {
		return output
	}
	operation := turn.ModelOperations[len(turn.ModelOperations)-1]
	output.OperationID = operation.ID
	output.Text = operation.StreamedText
	if output.Text != "" {
		return output
	}

	messages := base.Conversation.Messages
	if turn.Scope.Isolated {
		messages = turn.Transcript
	}
	for _, message := range messages {
		if message.Role != basesession.MessageRoleAssistant ||
			message.ModelOperationID != operation.ID {
			continue
		}
		output.Text = message.Text
		break
	}
	return output
}

func baseTurnAdmissionMatches(
	turn basesession.Turn,
	admission BaseTurnAdmission,
) bool {
	return turn.Owner == admission.Owner &&
		turn.Scope == admission.Scope &&
		turn.Policy == admission.Policy
}

func baseTurnOutcomeError(turn basesession.Turn) *SanitizedError {
	if turn.Outcome == nil {
		return &SanitizedError{
			Code:     "base_turn_not_completed",
			Category: ErrorCategoryExecution,
			Message:  "Base Turn reached a terminal state without an outcome",
		}
	}
	category := ErrorCategoryExecution
	if turn.Outcome.Kind == basesession.TurnOutcomeCancelled {
		category = ErrorCategoryCancellation
	}
	return &SanitizedError{
		Code:     firstText(turn.Outcome.Code, string(turn.Outcome.Kind)),
		Category: category,
		Message:  firstText(turn.Outcome.Message, "Base Turn did not complete"),
	}
}

func (r *Runtime) accountBaseTurnUsageLocked(
	execution *Execution,
	item *WorkItem,
	turn basesession.Turn,
) (bool, error) {
	if item == nil || item.Input.BaseTurn == nil ||
		item.Input.BaseTurn.Reference == nil {
		return false, errors.New("base turn usage owner is unavailable")
	}
	reference := item.Input.BaseTurn.Reference
	operations := make(map[basesession.ModelOperationID]int, len(reference.AccountedOperations))
	for index, usage := range reference.AccountedOperations {
		operations[usage.OperationID] = index
	}
	changed := false
	var accountingErr error
	for _, operation := range turn.ModelOperations {
		if !operation.State.Terminal() && operation.Usage == nil {
			continue
		}
		index, found := operations[operation.ID]
		if found && reference.AccountedOperations[index].Settled {
			continue
		}

		tokens, err := basesession.ModelUsageTokenCount(operation.Usage)
		if err != nil {
			// Usage is observability data unless an accepted execution limit
			// depends on it. A provider adding a forward-compatible usage
			// field must not turn a completed assistant response into a failed
			// Workflow execution.
			if modelTokenAccountingRequired(execution, item) {
				return changed, err
			}

			if operation.State.Terminal() {
				next := BaseTurnOperationUsage{
					OperationID:      operation.ID,
					Settled:          true,
					UsageUnavailable: true,
				}
				if found {
					reference.AccountedOperations[index] = next
				} else {
					operations[operation.ID] = len(reference.AccountedOperations)
					reference.AccountedOperations = append(reference.AccountedOperations, next)
				}
				changed = true
			}
			continue
		}

		previousTokens := 0
		if found {
			previousTokens = reference.AccountedOperations[index].Tokens
		}
		if tokens < previousTokens {
			return changed, errors.New("base operation usage decreased")
		}
		if increment := tokens - previousTokens; increment != 0 {
			if err := r.recordObservedScopedBudgetLocked(
				execution,
				item,
				item.FrameID,
				budgetMetricRequest{
					Metric:    budgetMetricModelTokens,
					Increment: increment,
					Label:     budgetLabelModelTokens,
				},
			); err != nil {
				accountingErr = errors.Join(accountingErr, err)
			}
		}
		next := BaseTurnOperationUsage{
			OperationID: operation.ID,
			Tokens:      tokens,
			Settled:     operation.State.Terminal(),
		}
		if !found {
			operations[operation.ID] = len(reference.AccountedOperations)
			reference.AccountedOperations = append(reference.AccountedOperations, next)
			changed = true
		} else if reference.AccountedOperations[index] != next {
			reference.AccountedOperations[index] = next
			changed = true
		}
	}

	attempts := make(map[basesession.ToolAttemptID]struct{}, len(reference.AccountedToolAttempts))
	for _, id := range reference.AccountedToolAttempts {
		attempts[id] = struct{}{}
	}
	for _, call := range turn.ToolCalls {
		for _, attempt := range call.Attempts {
			if _, found := attempts[attempt.ID]; found {
				continue
			}
			if err := r.recordObservedScopedBudgetLocked(
				execution,
				item,
				item.FrameID,
				budgetMetricRequest{
					Metric:    budgetMetricCallAttempts,
					Increment: 1,
					Label:     budgetLabelCallAttempts,
				},
			); err != nil {
				accountingErr = errors.Join(accountingErr, err)
			}
			reference.AccountedToolAttempts = append(
				reference.AccountedToolAttempts,
				attempt.ID,
			)
			changed = true
		}
	}
	return changed, accountingErr
}

func modelTokenAccountingRequired(execution *Execution, item *WorkItem) bool {
	if execution == nil {
		return true
	}
	if execution.Budget.ModelTokens > 0 {
		return true
	}
	if item == nil {
		return false
	}
	if item.Budget != nil && item.Budget.ModelTokens > 0 {
		return true
	}

	for _, frame := range budgetFrameChain(execution, item.FrameID) {
		if frame.Budget != nil && frame.Budget.ModelTokens > 0 {
			return true
		}
	}

	if item.BudgetScopeID == "" {
		return false
	}

	scopes, err := budgetScopeChain(execution, item.BudgetScopeID)
	if err != nil {
		// A malformed scope must remain fail-closed.
		return true
	}
	for _, scope := range scopes {
		if scope.Budget.ModelTokens > 0 {
			return true
		}
	}
	return false
}

func baseTurnConstraintError(cause error) *SanitizedError {
	if budget, found := budgetFailure(cause); found {
		return budget
	}
	return ClassifyDomainError(
		cause,
		"base_turn_usage_invalid",
		ErrorCategoryLimit,
	)
}

func baseTurnAttempt(
	execution *Execution,
	reference *BaseTurnReference,
) *Attempt {
	if execution == nil || reference == nil || reference.TurnID == "" {
		return nil
	}
	for index := range execution.Attempts {
		if execution.Attempts[index].BaseTurnID == reference.TurnID {
			return &execution.Attempts[index]
		}
	}
	return nil
}

func setBaseTurnConstraintError(
	reference *BaseTurnReference,
	value *SanitizedError,
) {
	if reference == nil || value == nil {
		return
	}
	if reference.ConstraintError == nil {
		reference.ConstraintError = cloneWorkflowSanitizedError(value)
		return
	}
	reference.ConstraintError = appendWorkflowErrorCause(
		reference.ConstraintError,
		*value,
	)
}

func (r *Runtime) initializeBaseTurnWorkLocked(
	execution *Execution,
	item *WorkItem,
) error {
	if execution == nil || item == nil || item.Input.BaseTurn == nil {
		return errors.New("base turn work item is unavailable")
	}
	work := item.Input.BaseTurn
	if work.Admission == nil && work.RetrySourceTurnID == "" {
		return errors.New("base turn work item has no admission or retry source")
	}
	if work.Reference == nil {
		number := len(item.AttemptIDs) + 1
		identity := string(execution.ID) + ":" + string(item.ID) + ":" + strconv.Itoa(number)
		work.Reference = &BaseTurnReference{
			TurnID:    basesession.TurnID("workflow-turn:" + identity),
			CommandID: basesession.CommandID("workflow-turn-start:" + identity),
		}
	}
	if work.Admission == nil {
		return nil
	}

	admission := work.Admission
	if admission.Owner.Category == "" {
		ownerID := "workflow:" +
			string(execution.ID) + ":" +
			string(item.ID)
		if admission.Foreground {
			ownerID = "workflow-execution:" + string(execution.ID)
		}
		admission.Owner = basesession.TurnOwner{
			Category: basesession.TurnOwnerCategoryExternal,
			ID:       ownerID,
		}
	}
	if admission.Foreground {
		admission.Scope = basesession.InteractionScope{}
	} else if !admission.Scope.Isolated {
		admission.Scope = basesession.InteractionScope{
			ID:       "workflow:" + string(execution.ID) + ":" + string(item.ID),
			Isolated: true,
		}
	}
	if admission.Policy.Mode == "" {
		admission.Policy.Mode = basesession.TurnExecutionModeAgent
	}
	return nil
}

// initializePendingBaseTurnLocked creates the next stable Base Turn identity
// for a retry. It reuses BaseSession retry reconstruction instead of retaining
// the prior executable transcript in Workflow state.
func (r *Runtime) initializePendingBaseTurnLocked(
	session *Session,
	execution *Execution,
	item *WorkItem,
) error {
	if session == nil || execution == nil || item == nil ||
		item.Input.BaseTurn == nil {
		return errors.New("base turn retry owner is unavailable")
	}
	if item.Input.BaseTurn.Reference != nil {
		return nil
	}
	if err := r.initializeBaseTurnWorkLocked(execution, item); err != nil {
		return err
	}
	if item.Input.BaseTurn.Reference == nil {
		return errors.New("base turn retry has no new admission reference")
	}
	if item.Input.BaseTurn.Handoff == nil {
		return nil
	}
	frame := mutableFrame(execution, item.FrameID)
	if frame == nil {
		return errors.New("base turn handoff frame is unavailable")
	}
	return r.applyBaseTurnHandoffLocked(
		session,
		execution,
		frame,
		*item,
		*item.Input.BaseTurn.Handoff,
	)
}

func (r *Runtime) baseTurnAdmissionAllowedLocked(
	execution Execution,
	item WorkItem,
) bool {
	if item.Type != WorkItemTypeBaseTurn ||
		item.Input.BaseTurn == nil ||
		item.Input.BaseTurn.Reference == nil ||
		item.Input.BaseTurn.Reference.ConstraintError != nil ||
		item.Input.BaseTurn.Reference.Admitted ||
		!r.executionDispatchAvailableLocked(execution) {
		return false
	}
	return !execution.Controls.CancellationRequested
}

func (r *Runtime) dispatchBaseTurn(
	ctx context.Context,
	sessionID basesession.SessionID,
	executionID ExecutionID,
	itemID WorkItemID,
) {
	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return
	}
	session, execution, err := r.executionLocked(sessionID, executionID)
	if err != nil {
		r.mu.Unlock()
		return
	}
	item := mutableWorkItem(execution, itemID)
	if item == nil || item.Type != WorkItemTypeBaseTurn || item.State.Terminal() {
		r.mu.Unlock()
		return
	}
	if r.baseTurns == nil {
		r.settleUndispatchedWorkLocked(
			session,
			execution,
			item,
			WorkItemStateBlocked,
			&SanitizedError{
				Code:     "base_turn_service_unavailable",
				Category: ErrorCategoryExecution,
				Message:  "base turn service is unavailable",
			},
			true,
		)
		_ = r.commitTerminalMutationLocked(
			ctx, session, execution.ID, checkpointReasonBaseTurnIntegrityFailed, RuntimeEventWorkChanged,
		)
		r.mu.Unlock()
		return
	}

	if item.Input.BaseTurn == nil {
		r.mu.Unlock()
		return
	}

	work := item.Input.BaseTurn
	reference := work.Reference
	var retrySnapshot *Session
	if reference == nil {
		before := jsonutil.CloneJSONInValue(*session)
		retrySnapshot = &before
		if initializeErr := r.initializePendingBaseTurnLocked(
			session,
			execution,
			item,
		); initializeErr != nil {
			execution = r.settleUndispatchedWorkLocked(
				session,
				execution,
				item,
				WorkItemStateFailed,
				&SanitizedError{
					Code:     "base_turn_admission_initialization_failed",
					Category: ErrorCategoryExecution,
					Message:  initializeErr.Error(),
				},
				true,
			)
			if execution != nil {
				_ = r.commitTerminalMutationLocked(
					ctx,
					session,
					execution.ID,
					checkpointReasonBaseTurnIntegrityFailed,
					RuntimeEventWorkChanged,
				)
			}
			r.mu.Unlock()
			return
		}
		reference = work.Reference
	}
	if reference == nil {
		r.mu.Unlock()
		return
	}

	key := baseTurnAdmissionKeyFor(sessionID, executionID, item.ID)
	if _, inFlight := r.baseTurnAdmissions[key]; inFlight {
		r.mu.Unlock()
		return
	}

	if item.State == WorkItemStateReady {
		if !r.baseTurnAdmissionAllowedLocked(*execution, *item) ||
			(!item.Automatic && !item.Requested) ||
			unresolvedDependencies(*execution, *item) {
			r.mu.Unlock()
			return
		}
		previous, dispatchReady := r.preflightWorkDispatchLocked(
			ctx,
			session,
			execution,
			item,
			func() error {
				if err := validateBaseTurnPorts(*item); err != nil {
					return err
				}
				return r.stageWorkPortInputsLocked(session, execution, item)
			},
		)
		if !dispatchReady {
			r.mu.Unlock()
			return
		}

		now := r.now()
		attempt := baseTurnAttempt(execution, reference)
		if attempt == nil {
			deadline, err := r.effectiveAttemptDeadlineLocked(
				*execution,
				*item,
				now,
			)
			if err != nil {
				execution = r.settleUndispatchedWorkLocked(
					session,
					execution,
					item,
					WorkItemStateFailed,
					ClassifyDomainError(
						err,
						"base_turn_attempt_deadline_invalid",
						ErrorCategoryValidation,
					),
					true,
				)
				if execution != nil {
					_ = r.commitTerminalMutationLocked(
						ctx,
						session,
						execution.ID,
						checkpointReasonBaseTurnIntegrityFailed,
						RuntimeEventWorkChanged,
					)
				}
				r.mu.Unlock()
				return
			}
			if deadline != nil && !now.Before(deadline.UTC()) {
				execution = r.settleUndispatchedWorkLocked(
					session,
					execution,
					item,
					WorkItemStateFailed,
					deadlineError(),
					true,
				)
				if execution != nil {
					_ = r.commitTerminalMutationLocked(
						ctx,
						session,
						execution.ID,
						checkpointReasonWorkDeadlineElapsed,
						RuntimeEventWorkChanged,
					)
				}
				r.mu.Unlock()
				return
			}
			if err := r.reserveCallAttemptLocked(execution, item); err != nil {
				failure, found := budgetFailure(err)
				if !found {
					failure = ClassifyDomainError(
						err,
						budgetErrorCode,
						ErrorCategoryLimit,
					)
				}
				r.blockWorkForBudgetLocked(
					ctx,
					session,
					execution,
					item,
					failure,
					checkpointReasonWorkBudgetBlocked,
				)
				r.mu.Unlock()
				return
			}
			execution.Attempts = append(execution.Attempts, Attempt{
				ID:             AttemptID(r.newID()),
				WorkItemID:     item.ID,
				BaseTurnID:     reference.TurnID,
				State:          AttemptStateIntent,
				Number:         nextAttempt(*execution, item.ID),
				EffectState:    EffectStateNotApplicable,
				StartedAt:      now,
				Deadline:       deadline,
				IdempotencyKey: item.Effect.IdempotencyKey,
			})
			attempt = &execution.Attempts[len(execution.Attempts)-1]
			item.AttemptIDs = append(item.AttemptIDs, attempt.ID)
		} else if attempt.State != AttemptStateIntent {
			r.mu.Unlock()
			return
		}

		item.State = WorkItemStateBinding
		item.Binding = &SemanticBinding{
			Version:           baseTurnBindingVersion,
			TargetFingerprint: string(reference.TurnID),
			BoundAt:           now,
		}
		item.UpdatedAt = now
		if r.baseTurnAdmissions == nil {
			r.baseTurnAdmissions = make(map[baseTurnAdmissionKey]struct{})
		}
		r.baseTurnAdmissions[key] = struct{}{}
		r.touchExecutionLocked(session, execution)
		if err := r.persistLocked(ctx, checkpointReasonBaseTurnAdmission, session); err != nil {
			delete(r.baseTurnAdmissions, key)
			if retrySnapshot != nil {
				*session = *retrySnapshot
			} else {
				*session = previous
			}
			r.mu.Unlock()
			return
		}
	} else if item.State != WorkItemStateBinding ||
		reference.Admitted ||
		!r.baseTurnAdmissionAllowedLocked(*execution, *item) {
		r.mu.Unlock()
		return
	}

	attempt := baseTurnAttempt(execution, reference)
	if attempt == nil {
		r.mu.Unlock()
		return
	}
	if attempt.Deadline != nil && !r.now().Before(attempt.Deadline.UTC()) {
		execution = r.settleUndispatchedWorkLocked(
			session,
			execution,
			item,
			WorkItemStateFailed,
			deadlineError(),
			true,
		)
		if execution != nil {
			_ = r.commitTerminalMutationLocked(
				ctx,
				session,
				execution.ID,
				checkpointReasonWorkDeadlineElapsed,
				RuntimeEventWorkChanged,
			)
		}
		r.mu.Unlock()
		return
	}
	if r.baseTurnAdmissions == nil {
		r.baseTurnAdmissions = make(map[baseTurnAdmissionKey]struct{})
	}
	r.baseTurnAdmissions[key] = struct{}{}

	admission := work.Admission
	retrySource := work.RetrySourceTurnID
	if admission == nil && retrySource == "" {
		delete(r.baseTurnAdmissions, key)
		r.mu.Unlock()
		return
	}
	service := r.baseTurns
	admissionCtx, cancel := r.workContext(attempt.Deadline)
	r.cancels[item.ID] = cancel
	request := basesession.StartExternalTurnCommand{
		Meta:      basesession.CommandMeta{ID: reference.CommandID},
		SessionID: session.ID,
		TurnID:    reference.TurnID,
	}
	if retrySource != "" {
		request.RetrySourceTurnID = retrySource
	} else {
		request.Conversation = admission.Conversation
		request.CurrentMessageID = admission.CurrentMessageID
		request.ReuseConversationInput = admission.ReuseConversationInput
		request.CurrentContext = admission.CurrentContext
		request.Owner = admission.Owner
		request.Scope = admission.Scope
		request.Policy = admission.Policy
		input := basesession.ExternalTurnInput{
			History: jsonutil.CloneJSONInValue(admission.History),
		}
		if admission.Current != nil {
			input.Current = jsonutil.CloneJSONInValue(*admission.Current)
		}
		request.Input = input
		request.Defaults = admission.Defaults
		request.CapturedInvocation = admission.CapturedInvocation
		request.Limits = admission.Limits
	}
	r.mu.Unlock()

	receipt, dispatchErr := service.StartExternalTurn(admissionCtx, request)
	cancel()

	r.mu.Lock()
	if r.closed {
		delete(r.baseTurnAdmissions, key)
		r.mu.Unlock()
		return
	}
	session, execution, err = r.executionLocked(sessionID, executionID)
	if err != nil {
		delete(r.baseTurnAdmissions, key)
		r.mu.Unlock()
		return
	}
	item = mutableWorkItem(execution, itemID)
	delete(r.baseTurnAdmissions, key)
	delete(r.cancels, itemID)
	if item == nil || item.State.Terminal() ||
		item.Input.BaseTurn == nil ||
		item.Input.BaseTurn.Reference == nil ||
		item.Input.BaseTurn.Reference.TurnID != reference.TurnID {
		r.mu.Unlock()
		return
	}
	reference = item.Input.BaseTurn.Reference

	if dispatchErr != nil {
		if execution.Controls.CancellationRequested {
			execution = r.settleUndispatchedWorkLocked(
				session,
				execution,
				item,
				WorkItemStateCancelled,
				&SanitizedError{
					Code:     workflowCancelledBeforeInvocation,
					Category: ErrorCategoryCancellation,
					Message:  baseTurnCancelledMessage,
				},
				true,
			)
			if execution != nil {
				_ = r.commitTerminalMutationLocked(
					ctx,
					session,
					execution.ID,
					checkpointReasonBaseTurnSettled,
					RuntimeEventWorkChanged,
				)
			}
			r.mu.Unlock()
			return
		}
		r.mu.Unlock()
		r.scheduleBaseTurnAdmissionRetry(ctx, sessionID, executionID, itemID)
		return
	}
	if receipt == nil || !receipt.Accepted {
		message := "Base Turn admission was rejected"
		if receipt != nil && receipt.Message != "" {
			message = receipt.Message
		}

		state := WorkItemStateFailed
		failure := &SanitizedError{
			Code:     "base_turn_admission_rejected",
			Category: ErrorCategoryExecution,
			Message:  message,
		}
		if execution.Controls.CancellationRequested {
			state = WorkItemStateCancelled
			message = baseTurnCancelledMessage
			failure = &SanitizedError{
				Code:     workflowCancelledBeforeInvocation,
				Category: ErrorCategoryCancellation,
				Message:  message,
			}
		}

		r.settleUndispatchedWorkLocked(
			session,
			execution,
			item,
			state,
			failure,
			true,
		)
		_ = r.commitTerminalMutationLocked(
			ctx,
			session,
			execution.ID,
			checkpointReasonBaseTurnRejected,
			RuntimeEventWorkChanged,
		)
		r.mu.Unlock()
		return
	}

	reference.Admitted = true
	item.Input.BaseTurn.Admission = nil
	item.Input.BaseTurn.RetrySourceTurnID = ""
	if execution.Controls.CancellationRequested ||
		reference.ConstraintError != nil {
		r.queueBaseTurnCancellationLocked(execution, item)
	}
	if _, retryErr := r.transferRetryBaseTurnSourceLocked(
		execution,
		item,
		reference.TurnID,
	); retryErr != nil {
		if reference.ConstraintError == nil {
			setBaseTurnConstraintError(
				reference,
				ClassifyDomainError(
					retryErr,
					"base_turn_retry_transfer_failed",
					ErrorCategoryExecution,
				),
			)
		}
		r.queueBaseTurnCancellationLocked(execution, item)
	}
	if attempt := baseTurnAttempt(execution, reference); attempt != nil {
		attempt.State = AttemptStateDispatched
	}
	item.State = WorkItemStateWaiting
	item.UpdatedAt = r.now()
	r.touchExecutionLocked(session, execution)
	if r.persistLocked(ctx, checkpointReasonBaseTurnAdmitted, session) == nil {
		r.armSessionExecutionTimersLocked(ctx, session)
		r.publishLocked(ctx, session, execution.ID, RuntimeEventWorkChanged)
	}
	r.mu.Unlock()
	r.scheduleBaseTurnReconciliation(ctx, session.ID)
}

func validateBaseTurnPorts(item WorkItem) error {
	for _, plan := range item.Ports {
		if plan.Direction == WorkflowPortDirectionInput {
			return errors.New("base turn nodes do not accept workflow input ports")
		}
	}
	return nil
}

func (r *Runtime) armBaseTurnAttemptDeadlineLocked(
	ctx context.Context,
	sessionID basesession.SessionID,
	executionID ExecutionID,
	execution Execution,
	workItemID WorkItemID,
) {
	item := executionWorkItem(execution, workItemID)
	if item == nil || item.Type != WorkItemTypeBaseTurn ||
		item.Input.BaseTurn == nil || item.Input.BaseTurn.Reference == nil ||
		!item.Input.BaseTurn.Reference.Admitted ||
		item.Input.BaseTurn.Reference.ConstraintError != nil {
		return
	}
	attempt := baseTurnAttempt(&execution, item.Input.BaseTurn.Reference)
	if attempt == nil || attempt.State != AttemptStateDispatched ||
		attempt.Deadline == nil {
		return
	}
	timerCtx, armed := r.armDueTimeLocked(
		baseTurnAttemptDueTimeKey(sessionID, executionID, workItemID),
	)
	if !armed {
		return
	}
	deadline := attempt.Deadline.UTC()
	r.launchAsync("WorkflowSession Base Turn attempt deadline", func() {
		r.expireBaseTurnAttempt(
			timerCtx,
			context.WithoutCancel(ctx),
			sessionID,
			executionID,
			workItemID,
			attempt.ID,
			deadline,
		)
	}, nil)
}

func (r *Runtime) cancelBaseTurnAttemptDeadlineLocked(
	sessionID basesession.SessionID,
	executionID ExecutionID,
	workItemID WorkItemID,
) {
	r.cancelDueTimeLocked(
		baseTurnAttemptDueTimeKey(sessionID, executionID, workItemID),
	)
}

func (r *Runtime) expireBaseTurnAttempt(
	ctx context.Context,
	persistContext context.Context,
	sessionID basesession.SessionID,
	executionID ExecutionID,
	workItemID WorkItemID,
	attemptID AttemptID,
	deadline time.Time,
) {
	timer := time.NewTimer(max(deadline.Sub(r.now()), 0))
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return
	case <-timer.C:
	}

	r.mu.Lock()
	defer r.mu.Unlock()
	if r.closed {
		return
	}
	session, execution, err := r.executionLocked(sessionID, executionID)
	if err != nil {
		return
	}
	item := mutableWorkItem(execution, workItemID)
	if item == nil || item.State.Terminal() ||
		item.Input.BaseTurn == nil || item.Input.BaseTurn.Reference == nil {
		return
	}
	reference := item.Input.BaseTurn.Reference
	attempt := baseTurnAttempt(execution, reference)
	if attempt == nil || attempt.ID != attemptID ||
		attempt.Deadline == nil ||
		!attempt.Deadline.Equal(deadline) {
		return
	}
	r.consumeDueTimeLocked(
		baseTurnAttemptDueTimeKey(sessionID, executionID, workItemID),
	)

	setBaseTurnConstraintError(reference, deadlineError())
	r.queueBaseTurnCancellationLocked(execution, item)
	r.touchExecutionLocked(session, execution)
	if err := r.persistLocked(
		persistContext,
		checkpointReasonBaseTurnDeadlineElapsed,
		session,
	); err != nil {
		return
	}
	r.publishLocked(
		persistContext,
		session,
		execution.ID,
		RuntimeEventWorkChanged,
	)
}

func (r *Runtime) scheduleBaseTurnAdmissionRetry(
	ctx context.Context,
	sessionID basesession.SessionID,
	executionID ExecutionID,
	workItemID WorkItemID,
) {
	if ctx == nil {
		ctx = context.Background()
	}
	r.launchAsync("WorkflowSession Base Turn admission retry", func() {
		timer := time.NewTimer(baseTurnRetryDelay)
		defer timer.Stop()
		select {
		case <-r.lifecycleCtx.Done():
			return
		case <-timer.C:
		}
		r.dispatchBaseTurn(
			context.WithoutCancel(ctx),
			sessionID,
			executionID,
			workItemID,
		)
	}, nil)
}

func (r *Runtime) resumeBaseTurnAdmissionsLocked(
	ctx context.Context,
	session *Session,
) {
	if r == nil || session == nil || r.closed {
		return
	}
	for _, execution := range session.Executions {
		for _, item := range execution.WorkItems {
			if item.Type != WorkItemTypeBaseTurn ||
				item.State != WorkItemStateBinding ||
				item.Input.BaseTurn == nil ||
				item.Input.BaseTurn.Reference == nil ||
				item.Input.BaseTurn.Reference.Admitted {
				continue
			}
			key := baseTurnAdmissionKeyFor(
				session.ID,
				execution.ID,
				item.ID,
			)
			if _, inFlight := r.baseTurnAdmissions[key]; inFlight {
				continue
			}
			admissionSessionID := session.ID
			admissionExecutionID := execution.ID
			admissionWorkItemID := item.ID
			r.launchAsync("WorkflowSession Base Turn admission recovery", func() {
				r.dispatchBaseTurn(
					context.WithoutCancel(ctx),
					admissionSessionID,
					admissionExecutionID,
					admissionWorkItemID,
				)
			}, nil)
		}
	}
}

func (r *Runtime) queueBaseTurnCancellationLocked(
	execution *Execution,
	item *WorkItem,
) {
	if execution == nil || item == nil || item.Input.BaseTurn == nil ||
		item.Input.BaseTurn.Reference == nil {
		return
	}
	reference := item.Input.BaseTurn.Reference
	for _, control := range reference.Controls {
		if control.Kind == BaseTurnControlKindCancel {
			return
		}
	}
	reference.Controls = append(reference.Controls, BaseTurnControl{
		Kind: BaseTurnControlKindCancel,
		CommandID: basesession.CommandID(
			"workflow-turn-cancel:" + string(reference.TurnID),
		),
		State: BaseTurnControlStatePending,
	})
}

func (r *Runtime) scheduleBaseTurnControlsLocked(
	ctx context.Context,
	session *Session,
) {
	if r == nil || r.closed || session == nil || r.baseTurns == nil {
		return
	}
	if ctx == nil {
		ctx = context.Background()
	}
	if r.baseTurnControlDeliveries == nil {
		r.baseTurnControlDeliveries = make(
			map[baseTurnControlDeliveryKey]struct{},
		)
	}
	for executionIndex := range session.Executions {
		execution := &session.Executions[executionIndex]
		for itemIndex := range execution.WorkItems {
			item := &execution.WorkItems[itemIndex]
			if item.State.Terminal() || item.Input.BaseTurn == nil ||
				item.Input.BaseTurn.Reference == nil ||
				!item.Input.BaseTurn.Reference.Admitted {
				continue
			}
			reference := item.Input.BaseTurn.Reference
			for controlIndex := range reference.Controls {
				control := reference.Controls[controlIndex]
				if control.State != BaseTurnControlStatePending {
					continue
				}
				key := baseTurnControlDeliveryKey{
					baseTurnAdmissionKey: baseTurnAdmissionKeyFor(
						session.ID,
						execution.ID,
						item.ID,
					),
					commandID: control.CommandID,
				}
				if _, inFlight := r.baseTurnControlDeliveries[key]; inFlight {
					continue
				}
				r.baseTurnControlDeliveries[key] = struct{}{}
				kind := control.Kind
				turnID := reference.TurnID
				r.launchAsync("WorkflowSession Base Turn control delivery", func() {
					r.deliverBaseTurnControl(
						context.WithoutCancel(ctx),
						key,
						turnID,
						kind,
					)
				}, nil)
			}
		}
	}
}

func (r *Runtime) deliverBaseTurnControl(
	ctx context.Context,
	key baseTurnControlDeliveryKey,
	turnID basesession.TurnID,
	kind BaseTurnControlKind,
) {
	r.mu.RLock()
	if r.closed || r.baseTurns == nil {
		r.mu.RUnlock()
		r.finishBaseTurnControlDelivery(
			ctx,
			key,
			turnID,
			nil,
			errors.New("base turn service is unavailable"),
		)
		return
	}
	service := r.baseTurns
	r.mu.RUnlock()

	var (
		receipt *basesession.CommandReceipt
		err     error
	)
	switch kind {
	case BaseTurnControlKindCancel:
		receipt, err = service.CancelTurn(ctx, basesession.CancelTurnCommand{
			Meta:      basesession.CommandMeta{ID: key.commandID},
			SessionID: key.sessionID,
			TurnID:    turnID,
			Reason:    "owning Workflow execution was cancelled",
		})
	default:
		err = errors.New("base turn control kind is invalid")
	}
	r.finishBaseTurnControlDelivery(ctx, key, turnID, receipt, err)
}

func (r *Runtime) finishBaseTurnControlDelivery(
	ctx context.Context,
	key baseTurnControlDeliveryKey,
	turnID basesession.TurnID,
	receipt *basesession.CommandReceipt,
	deliveryErr error,
) {
	retry := false
	reconcile := false

	r.mu.Lock()
	delete(r.baseTurnControlDeliveries, key)
	if r.closed {
		r.mu.Unlock()
		return
	}
	session, execution, err := r.executionLocked(
		key.sessionID,
		key.executionID,
	)
	if err != nil {
		r.mu.Unlock()
		return
	}
	item := mutableWorkItem(execution, key.workItemID)
	if item == nil || item.State.Terminal() || item.Input.BaseTurn == nil ||
		item.Input.BaseTurn.Reference == nil ||
		item.Input.BaseTurn.Reference.TurnID != turnID {
		r.mu.Unlock()
		return
	}
	reference := item.Input.BaseTurn.Reference
	var control *BaseTurnControl
	for index := range reference.Controls {
		if reference.Controls[index].CommandID == key.commandID {
			control = &reference.Controls[index]
			break
		}
	}
	if control == nil || control.State != BaseTurnControlStatePending {
		r.mu.Unlock()
		return
	}
	if deliveryErr != nil {
		r.mu.Unlock()
		r.scheduleBaseTurnControlRetry(ctx, key)
		return
	}

	previous := jsonutil.CloneJSONInValue(*session)
	if receipt == nil || !receipt.Accepted {
		control.State = BaseTurnControlStateFailed
		control.Error = "Base Turn control was rejected"
		if receipt != nil && receipt.Message != "" {
			control.Error = receipt.Message
		}
		reconcile = true
	} else {
		control.State = BaseTurnControlStateDelivered
		control.Error = ""
	}
	r.touchExecutionLocked(session, execution)
	if err := r.persistLocked(
		ctx,
		checkpointReasonBaseTurnControlChanged,
		session,
	); err != nil {
		*session = previous
		retry = receipt != nil && receipt.Accepted
	} else {
		r.publishLocked(ctx, session, execution.ID, RuntimeEventWorkChanged)
	}
	r.mu.Unlock()

	if reconcile {
		r.scheduleBaseTurnReconciliation(ctx, key.sessionID)
	}
	if retry {
		r.scheduleBaseTurnControlRetry(ctx, key)
	}
}

func (r *Runtime) scheduleBaseTurnControlRetry(
	ctx context.Context,
	key baseTurnControlDeliveryKey,
) {
	if ctx == nil {
		ctx = context.Background()
	}
	r.launchAsync("WorkflowSession Base Turn control retry", func() {
		timer := time.NewTimer(baseTurnRetryDelay)
		defer timer.Stop()
		select {
		case <-r.lifecycleCtx.Done():
			return
		case <-timer.C:
		}
		r.mu.Lock()
		if !r.closed {
			if session := r.sessions[key.sessionID]; session != nil {
				r.scheduleBaseTurnControlsLocked(
					context.WithoutCancel(ctx),
					session,
				)
			}
		}
		r.mu.Unlock()
	}, nil)
}

func (r *Runtime) forgetBaseTurnDispatchesLocked(
	sessionID basesession.SessionID,
) {
	for key := range r.baseTurnAdmissions {
		if key.sessionID == sessionID {
			delete(r.baseTurnAdmissions, key)
		}
	}
	for key := range r.baseTurnControlDeliveries {
		if key.sessionID == sessionID {
			delete(r.baseTurnControlDeliveries, key)
		}
	}
}

func (r *Runtime) forwardBaseTurnOutput(
	ctx context.Context,
	event basesession.RuntimeEvent,
) {
	var data basesession.ModelOutputAppendedEventData
	if event.Data == nil ||
		jsonutil.DecodeCanonicalInto(event.Data, &data) != nil ||
		data.Text == "" {
		return
	}

	kind := RuntimeEventResponseTextDelta
	if data.Thinking {
		kind = RuntimeEventResponseThinkingDelta
	}

	r.mu.Lock()
	defer r.mu.Unlock()
	for _, location := range r.baseTurnLocationsLocked(event.SessionID, event.TurnID) {
		session, execution, err := r.executionLocked(location.sessionID, location.executionID)
		if err != nil {
			continue
		}
		item := mutableWorkItem(execution, location.workItemID)
		if item == nil || item.State.Terminal() {
			continue
		}

		r.publishBaseTurnResponseEventLocked(
			ctx,
			session,
			execution,
			item,
			event,
			kind,
			&WorkflowResponseDeltaEventData{
				Text:       data.Text,
				ByteOffset: data.ByteOffset,
			},
			nil,
		)
		if data.Thinking {
			continue
		}

		changed := false
		for _, plan := range item.Ports {
			if plan.Direction != WorkflowPortDirectionOutput || !plan.Stream {
				continue
			}
			messageID := "base-turn-stream:" + string(event.TurnID) + ":" +
				string(event.OperationID) + ":" + strconv.FormatUint(event.TurnSequence, 10)
			if err := r.appendPortMessageLocked(
				session,
				execution,
				plan,
				messageID,
				portStreamMessageKind,
				jsonutil.MustCanonicalValue(data.Text),
			); err == nil {
				changed = true
			}
		}
		if !changed {
			continue
		}
		r.touchExecutionLocked(session, execution)
		if r.persistLocked(ctx, checkpointReasonBaseTurnStream, session) == nil {
			r.publishLocked(ctx, session, execution.ID, RuntimeEventWorkChanged)
		}
	}
}

func (r *Runtime) forwardBaseTurnCompletion(
	ctx context.Context,
	event basesession.RuntimeEvent,
) {
	var data basesession.ModelOperationFinishedEventData
	if event.Data == nil ||
		jsonutil.DecodeCanonicalInto(event.Data, &data) != nil {
		return
	}

	r.mu.Lock()
	defer r.mu.Unlock()
	for _, location := range r.responseTurnLocationsLocked(event.SessionID, event.TurnID) {
		session, execution, err := r.executionLocked(
			location.sessionID,
			location.executionID,
		)
		if err != nil {
			continue
		}
		item := mutableWorkItem(execution, location.workItemID)
		if item == nil {
			continue
		}

		completed := &WorkflowResponseCompletedEventData{
			MessageID:     data.AssistantMessageID,
			MessageStatus: data.AssistantMessageStatus,
			Text:          data.ResponseText,
			Thinking:      data.ResponseThinking,
			Usable:        data.Usable,
			ToolCallIDs:   append([]basesession.ToolCallID(nil), data.ToolCallIDs...),
		}
		if data.Error != nil {
			value := *data.Error
			completed.Error = &value
		}
		if data.Usage != nil {
			value := *data.Usage
			completed.Usage = &value
		}

		r.publishBaseTurnResponseEventLocked(
			ctx,
			session,
			execution,
			item,
			event,
			RuntimeEventResponseCompleted,
			nil,
			completed,
		)
	}
}

func (r *Runtime) forwardBaseConversationMessage(
	ctx context.Context,
	event basesession.RuntimeEvent,
) {
	message, replacementMessageID, ok := baseConversationEventMessage(event)
	if !ok {
		return
	}

	message.AttachmentReferences = nil
	message.ProtocolInputs = nil
	message.ProtocolOutputs = nil
	message.RuntimeMetadata = nil

	r.mu.Lock()
	defer r.mu.Unlock()
	session := r.sessions[event.SessionID]
	if session == nil || r.closed {
		return
	}

	eventSession := sessionWithBaseRuntimeEvent(*session, event)
	kind := RuntimeEventConversationMessageAdded
	if replacementMessageID != "" {
		kind = RuntimeEventConversationReplaced
	}
	output := r.workflowEventLocked(
		&eventSession,
		"",
		kind,
	)
	output.At = event.At
	output.SessionSequence = event.Sequence
	output.Message = &message
	output.ReplacementMessageID = replacementMessageID
	if origin := r.workflowMessageOriginForBaseEventLocked(event, message); origin != nil {
		output.ExecutionID = origin.ExecutionID
		output.WorkItemID = origin.WorkItemID
		output.ResponseID = origin.ResponseID
		output.MessageOrigin = origin
	} else if origin := workflowMessageOriginForMessage(eventSession, message); origin != nil {
		output.ExecutionID = origin.ExecutionID
		output.WorkItemID = origin.WorkItemID
		output.ResponseID = origin.ResponseID
		output.MessageOrigin = origin
	}
	r.publishRuntimeEventLocked(ctx, output)
}

func (r *Runtime) publishBaseTurnResponseEventLocked(
	ctx context.Context,
	session *Session,
	execution *Execution,
	item *WorkItem,
	source basesession.RuntimeEvent,
	kind RuntimeEventKind,
	delta *WorkflowResponseDeltaEventData,
	completed *WorkflowResponseCompletedEventData,
) {
	if session == nil || execution == nil || item == nil {
		return
	}

	eventSession := sessionWithBaseRuntimeEvent(*session, source)
	event := r.workflowEventLocked(&eventSession, execution.ID, kind)
	event.WorkItemID = item.ID
	event.At = source.At
	event.SessionSequence = source.Sequence
	event.Session.ConversationBoundary = source.ConversationBoundary
	event.ResponseSequence = source.TurnSequence
	event.ResponseID = string(source.OperationID)
	event.ResponseDelta = delta
	event.ResponseCompleted = completed
	r.publishRuntimeEventLocked(ctx, event)
}

func (r *Runtime) forwardBaseSessionState(
	ctx context.Context,
	event basesession.RuntimeEvent,
) {
	r.mu.RLock()
	service := r.baseTurns
	r.mu.RUnlock()
	if service == nil {
		return
	}

	base, err := service.GetSession(ctx, event.SessionID)
	if err != nil {
		return
	}

	r.mu.Lock()
	defer r.mu.Unlock()
	if r.closed {
		return
	}
	session := r.sessions[event.SessionID]
	if session == nil {
		return
	}

	state := StateFromSession(*session)
	if adjusted, adjustErr := StateAfterConversationReplacement(
		session.Session,
		base,
		state,
	); adjustErr == nil {
		state = adjusted
	}
	composed, composeErr := SessionFromBase(base, state)
	if composeErr != nil {
		return
	}

	kind := RuntimeEventSessionChanged
	if event.Kind == basesession.RuntimeEventSessionPendingInputChanged {
		kind = RuntimeEventPendingInputChanged
	}
	output := r.workflowEventLocked(
		&composed,
		"",
		kind,
	)
	if event.Kind == basesession.RuntimeEventSessionConfigurationChanged {
		output = r.workflowEventWithComposerConfigurationLocked(
			&composed,
			"",
			kind,
		)
	}
	output.At = event.At
	output.SessionSequence = event.Sequence
	r.publishRuntimeEventLocked(ctx, output)
}

func (r *Runtime) observeBaseRuntimeEvent(event basesession.RuntimeEvent) {
	if r == nil || event.SessionID == "" {
		return
	}

	r.mu.Lock()
	defer r.mu.Unlock()
	if r.closed {
		return
	}
	if session := r.sessions[event.SessionID]; session != nil &&
		event.Sequence > session.EventSequence {
		session.EventSequence = event.Sequence
	}
}

func baseConversationEventMessage(
	event basesession.RuntimeEvent,
) (basesession.ConversationMessage, basesession.MessageID, bool) {
	if event.Data == nil {
		return basesession.ConversationMessage{}, "", false
	}
	if event.Kind == basesession.RuntimeEventConversationReplaced {
		var data basesession.ConversationReplacementEventData
		if jsonutil.DecodeCanonicalInto(event.Data, &data) != nil {
			return basesession.ConversationMessage{}, "", false
		}
		return data.Message, data.ReplacementMessageID, true
	}

	var message basesession.ConversationMessage
	if jsonutil.DecodeCanonicalInto(event.Data, &message) != nil {
		return basesession.ConversationMessage{}, "", false
	}
	return message, "", true
}

func sessionWithBaseRuntimeEvent(
	value Session,
	event basesession.RuntimeEvent,
) Session {
	output := jsonutil.CloneJSONInValue(value)
	if event.SessionRevision != 0 {
		output.Revision = event.SessionRevision
	}
	if event.Sequence > output.EventSequence {
		output.EventSequence = event.Sequence
	}
	output.Conversation.Revision = event.ConversationBoundary.Revision
	output.Conversation.Epoch = event.ConversationBoundary.Epoch
	return output
}

func sessionWithBaseTurnSnapshot(
	value Session,
	snapshot basesession.TurnSnapshot,
) Session {
	output := jsonutil.CloneJSONInValue(value)
	output.Revision = snapshot.SessionRevision
	output.EventSequence = snapshot.SessionEventSequence
	output.Conversation.Revision = snapshot.ConversationBoundary.Revision
	output.Conversation.Epoch = snapshot.ConversationBoundary.Epoch

	for index := range output.Turns {
		if output.Turns[index].ID == snapshot.Turn.ID {
			output.Turns[index] = snapshot.Turn
			return output
		}
	}
	output.Turns = append(output.Turns, snapshot.Turn)
	return output
}

func (r *Runtime) workflowMessageOriginForBaseEventLocked(
	event basesession.RuntimeEvent,
	message basesession.ConversationMessage,
) *WorkflowMessageOrigin {
	if event.TurnID == "" {
		return nil
	}

	locations := r.responseTurnLocationsLocked(event.SessionID, event.TurnID)
	for _, location := range locations {
		session, execution, err := r.executionLocked(
			location.sessionID,
			location.executionID,
		)
		if err != nil || session == nil || execution == nil {
			continue
		}
		item := mutableWorkItem(execution, location.workItemID)
		if item == nil || item.Input.BaseTurn == nil ||
			item.Input.BaseTurn.Reference == nil ||
			item.Input.BaseTurn.Reference.TurnID != event.TurnID {
			continue
		}
		responseID := string(message.ModelOperationID)
		if responseID == "" {
			responseID = string(event.OperationID)
		}
		return &WorkflowMessageOrigin{
			MessageID:   message.ID,
			ExecutionID: execution.ID,
			WorkItemID:  item.ID,
			ResponseID:  responseID,
		}
	}
	return nil
}

// forwardBaseTurnState converts all non-stream Base lifecycle changes into
// one Workflow response projection. It intentionally does not expose the
// Base event kind or Base turn identity to public consumers.
func (r *Runtime) forwardBaseTurnState(
	ctx context.Context,
	event basesession.RuntimeEvent,
) {
	r.mu.RLock()
	service := r.baseTurns
	hasOwner := service != nil &&
		len(r.responseTurnLocationsLocked(event.SessionID, event.TurnID)) != 0
	r.mu.RUnlock()
	if !hasOwner {
		return
	}

	snapshot, err := service.GetTurnSnapshot(ctx, event.TurnID)
	if err != nil {
		return
	}

	r.mu.Lock()
	defer r.mu.Unlock()
	if r.closed {
		return
	}

	for _, location := range r.responseTurnLocationsLocked(
		event.SessionID,
		event.TurnID,
	) {
		session, execution, lookupErr := r.executionLocked(
			location.sessionID,
			location.executionID,
		)
		if lookupErr != nil || snapshot.SessionID != session.ID {
			continue
		}
		eventSession := sessionWithBaseTurnSnapshot(*session, snapshot)
		item := mutableWorkItem(execution, location.workItemID)
		if item == nil || item.Input.BaseTurn == nil {
			continue
		}

		current := item.Input.BaseTurn.Reference != nil &&
			item.Input.BaseTurn.Reference.TurnID == event.TurnID
		if !current &&
			event.Kind != basesession.RuntimeEventAppViewOpened &&
			event.Kind != basesession.RuntimeEventAppInstanceCreated &&
			event.Kind != basesession.RuntimeEventToolResultRecorded &&
			event.Kind != basesession.RuntimeEventToolCallFailed {
			continue
		}

		kind := RuntimeEventResponseAppsChanged
		if current {
			kind = RuntimeEventResponseChanged
		}
		output := r.workflowEventLocked(
			&eventSession,
			execution.ID,
			kind,
		)
		output.WorkItemID = item.ID
		output.ResponseSequence = snapshot.Turn.EventSequence
		output.SessionSequence = event.Sequence
		output.Session.ConversationBoundary = event.ConversationBoundary
		output.Apps = BuildWorkflowResponseAppsForTurn(
			execution.ID,
			item.ID,
			snapshot.Turn,
		)
		if current {
			response := BuildWorkflowResponsePresentation(
				eventSession,
				execution.ID,
				item.ID,
				snapshot.Turn,
			)
			output.Response = &response
		}
		if count := len(snapshot.Turn.ModelOperations); count != 0 {
			output.ResponseID = string(snapshot.Turn.ModelOperations[count-1].ID)
		}
		output.At = event.At
		if output.At.IsZero() {
			output.At = r.now()
		}
		r.publishRuntimeEventLocked(ctx, output)

		for _, result := range responseAppToolResults(snapshot.Turn, event) {
			resultEvent := r.workflowEventLocked(
				session,
				execution.ID,
				RuntimeEventResponseAppToolResult,
			)
			resultEvent.WorkItemID = item.ID
			resultEvent.ResponseID = string(event.OperationID)
			resultEvent.ResponseSequence = event.TurnSequence
			resultEvent.SessionSequence = event.Sequence
			resultEvent.At = event.At
			resultEvent.AppToolResult = &result
			r.publishRuntimeEventLocked(ctx, resultEvent)
		}
	}
}

func (r *Runtime) applyBaseTurnHandoffLocked(
	session *Session,
	execution *Execution,
	frame *ProgramFrame,
	item WorkItem,
	intent ConversationHandoffIntent,
) error {
	if session == nil || execution == nil || frame == nil ||
		item.Input.BaseTurn == nil ||
		item.Input.BaseTurn.Reference == nil {
		return errors.New("base turn handoff owner is unavailable")
	}
	now := r.now()
	targetAgent := intent.TargetAgent
	target := ConversationParticipant{
		Owner:       intent.Owner,
		ExecutionID: execution.ID,
		FrameID:     frame.ID,
		TurnID:      item.Input.BaseTurn.Reference.TurnID,
		Agent:       &targetAgent,
	}
	for index := range session.ConversationOwnership {
		current := &session.ConversationOwnership[index]
		if current.ConversationID != intent.ConversationID {
			continue
		}
		if current.ActiveHandoffID == intent.ID {
			return nil
		}
		previous := cloneConversationParticipant(current.Owner)
		current.PreviousOwner = &previous
		current.Owner = target
		current.ActiveHandoffID = intent.ID
		current.RestoreOnCompletion = intent.RestoreOnCompletion
		current.UpdatedAt = now
		current.CompletedAt = nil
		return nil
	}
	session.ConversationOwnership = append(session.ConversationOwnership, ConversationOwnershipState{
		ConversationID:      intent.ConversationID,
		Owner:               target,
		PreviousOwner:       &ConversationParticipant{ExecutionID: execution.ID, FrameID: frame.ID},
		ActiveHandoffID:     intent.ID,
		RestoreOnCompletion: intent.RestoreOnCompletion,
		UpdatedAt:           now,
	})
	return nil
}

func (r *Runtime) settleBaseTurnHandoffLocked(
	session *Session,
	work *BaseTurnWork,
) {
	if session == nil || work == nil || work.Handoff == nil ||
		work.Handoff.ID == "" {
		return
	}
	now := r.now()
	for index := range session.ConversationOwnership {
		ownership := &session.ConversationOwnership[index]
		if ownership.ActiveHandoffID != work.Handoff.ID {
			continue
		}
		if ownership.RestoreOnCompletion && ownership.PreviousOwner != nil {
			ownership.Owner = cloneConversationParticipant(*ownership.PreviousOwner)
		}
		ownership.ActiveHandoffID = ""
		ownership.CompletedAt = &now
		ownership.UpdatedAt = now
		return
	}
}
