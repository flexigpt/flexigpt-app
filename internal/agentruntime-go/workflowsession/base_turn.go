package workflowsession

import (
	"context"
	"errors"
	"strconv"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

const baseTurnBindingVersion = "base-turn/v1"

type BaseTurnService interface {
	StartExternalTurn(
		ctx context.Context,
		command basesession.StartExternalTurnCommand,
	) (*basesession.CommandReceipt, error)
	GetTurnSnapshot(
		ctx context.Context,
		id basesession.TurnID,
	) (basesession.TurnSnapshot, error)
	ContinueTurn(
		ctx context.Context,
		command basesession.ContinueTurnCommand,
	) (*basesession.CommandReceipt, error)
	CancelTurn(
		ctx context.Context,
		command basesession.CancelTurnCommand,
	) (*basesession.CommandReceipt, error)
	Subscribe(buffer int) (<-chan basesession.RuntimeEvent, func())
}

type baseTurnControlKind string

const (
	baseTurnControlCancel   baseTurnControlKind = "cancel"
	baseTurnControlContinue baseTurnControlKind = "continue"
)

type baseTurnControl struct {
	Kind      baseTurnControlKind
	SessionID basesession.SessionID
	TurnID    basesession.TurnID
	CommandID basesession.CommandID
}

func (r *Runtime) BindBaseTurns(service BaseTurnService) error {
	if r == nil || service == nil {
		return errors.New("workflow Base Turn service is unavailable")
	}

	events, unsubscribe := service.Subscribe(256)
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
		defer unsubscribe()
		for event := range events {
			r.mu.RLock()
			current := r.baseTurnGeneration == generation && !r.closed
			r.mu.RUnlock()
			if !current {
				return
			}
			r.handleBaseTurnEvent(context.Background(), event)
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
	r.launchAsync("WorkflowSession Base Turn reconciliation", func() {
		r.reconcileReferencedBaseTurns(context.WithoutCancel(ctx), sessionID)
	}, nil)
}

func (r *Runtime) handleBaseTurnEvent(
	ctx context.Context,
	event basesession.RuntimeEvent,
) {
	if event.TurnID == "" {
		return
	}
	if event.Kind == basesession.RuntimeEventModelOutputAppended {
		r.forwardBaseTurnText(ctx, event)
	}
	r.reconcileReferencedBaseTurns(ctx, event.SessionID, event.TurnID)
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
	reference := item.Input.BaseTurn.Reference
	if reference.TurnID != location.turnID {
		return
	}

	if snapshotErr != nil {
		if !reference.Admitted {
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

	changed := false
	if !reference.Admitted {
		reference.Admitted = true
		changed = true
	}
	if !snapshot.Turn.State.Terminal() {
		if item.State == WorkItemStateBinding {
			item.State = WorkItemStateWaiting
			item.UpdatedAt = r.now()
			if attempt := activeAttempt(execution, item.ID); attempt != nil {
				attempt.State = AttemptStateDispatched
			}
			changed = true
		}
		if changed {
			r.touchExecutionLocked(session, execution)
			if r.persistLocked(ctx, checkpointReasonBaseTurnReattached, session) == nil {
				r.publishLocked(ctx, session, execution.ID, RuntimeEventWorkChanged)
			}
		}
		return
	}

	if usageErr := r.accountBaseTurnUsageLocked(execution, item, snapshot.Turn); usageErr != nil {
		r.finishWorkLocked(
			session,
			execution,
			item,
			activeAttempt(execution, item.ID),
			WorkExecutionResult{
				Error:     ClassifyDomainError(usageErr, "base_turn_usage_invalid", ErrorCategoryLimit),
				Confirmed: true,
			},
		)
	} else {
		output := baseTurnWorkOutput(snapshot.Turn)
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
			activeAttempt(execution, item.ID),
			result,
		)
	}
	r.settleBaseTurnHandoffLocked(session, reference.TurnID)
	_ = r.commitTerminalMutationLocked(
		ctx,
		session,
		location.executionID,
		checkpointReasonBaseTurnSettled,
		RuntimeEventWorkChanged,
	)
}

func baseTurnWorkOutput(turn basesession.Turn) BaseTurnOutput {
	output := BaseTurnOutput{TurnID: turn.ID}
	if len(turn.ModelOperations) == 0 {
		return output
	}
	operation := turn.ModelOperations[len(turn.ModelOperations)-1]
	output.OperationID = operation.ID
	output.Text = operation.StreamedText
	return output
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
) error {
	if item == nil || item.Input.BaseTurn == nil ||
		item.Input.BaseTurn.Reference == nil {
		return errors.New("base turn usage owner is unavailable")
	}
	reference := item.Input.BaseTurn.Reference
	operations := make(map[basesession.ModelOperationID]struct{}, len(reference.AccountedOperations))
	for _, id := range reference.AccountedOperations {
		operations[id] = struct{}{}
	}
	for _, operation := range turn.ModelOperations {
		if _, found := operations[operation.ID]; found {
			continue
		}
		tokens, err := baseTurnOperationTokens(operation.Usage)
		if err != nil {
			return err
		}
		if tokens != 0 {
			if err := r.reserveScopedBudgetLocked(
				execution,
				item,
				item.FrameID,
				budgetMetricRequest{
					Metric:    budgetMetricModelTokens,
					Increment: tokens,
					Label:     budgetLabelModelTokens,
				},
			); err != nil {
				return err
			}
		}
		reference.AccountedOperations = append(reference.AccountedOperations, operation.ID)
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
			if err := r.reserveScopedBudgetLocked(
				execution,
				item,
				item.FrameID,
				budgetMetricRequest{
					Metric:    budgetMetricCallAttempts,
					Increment: 1,
					Label:     budgetLabelCallAttempts,
				},
			); err != nil {
				return err
			}
			reference.AccountedToolAttempts = append(
				reference.AccountedToolAttempts,
				attempt.ID,
			)
		}
	}
	return nil
}

func baseTurnOperationTokens(value any) (int, error) {
	if value == nil {
		return 0, nil
	}
	raw, err := jsonutil.EncodeCanonical(value)
	if err != nil {
		return 0, err
	}
	var usage struct {
		InputTokens      int `json:"inputTokens"`
		OutputTokens     int `json:"outputTokens"`
		PromptTokens     int `json:"promptTokens"`
		CompletionTokens int `json:"completionTokens"`
		TotalTokens      int `json:"totalTokens"`
	}
	if err := jsonutil.DecodeCanonicalInto(raw, &usage); err != nil {
		return 0, err
	}
	if usage.TotalTokens != 0 {
		return usage.TotalTokens, nil
	}
	if usage.InputTokens+usage.OutputTokens != 0 {
		return usage.InputTokens + usage.OutputTokens, nil
	}
	return usage.PromptTokens + usage.CompletionTokens, nil
}

func (r *Runtime) initializeBaseTurnWorkLocked(
	execution *Execution,
	item *WorkItem,
) error {
	if execution == nil || item == nil || item.Input.BaseTurn == nil {
		return errors.New("base turn work item is unavailable")
	}
	work := item.Input.BaseTurn
	if work.Reference == nil {
		number := len(work.PreviousReferences) + 1
		identity := string(execution.ID) + ":" + string(item.ID) + ":" + strconv.Itoa(number)
		work.Reference = &BaseTurnReference{
			TurnID:    basesession.TurnID("workflow-turn:" + identity),
			CommandID: basesession.CommandID("workflow-turn-start:" + identity),
		}
	}
	if work.Owner.Category == "" {
		work.Owner = basesession.TurnOwner{
			Category: basesession.TurnOwnerCategoryExternal,
			ID:       "workflow:" + string(execution.ID) + ":" + string(item.ID),
		}
	}
	if !work.Scope.Isolated {
		work.Scope = basesession.InteractionScope{
			ID:       "workflow:" + string(execution.ID) + ":" + string(item.ID),
			Isolated: true,
		}
	}
	if work.Policy.Mode == "" {
		work.Policy.Mode = basesession.TurnExecutionModeAgent
	}
	return nil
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
	if item == nil || item.Type != WorkItemTypeBaseTurn ||
		item.State != WorkItemStateReady ||
		!r.dispatchAllowedForWorkLocked(*execution, *item) ||
		(!item.Automatic && !item.Requested) ||
		unresolvedDependencies(*execution, *item) {
		r.mu.Unlock()
		return
	}
	if !r.reserveWorkStepLocked(ctx, session, execution, item) {
		r.mu.Unlock()
		return
	}
	if err := r.checkDispatchBudgetLocked(*execution, *item); err != nil {
		failure, found := budgetFailure(err)
		if !found {
			failure = &SanitizedError{
				Code:     budgetErrorCode,
				Category: ErrorCategoryLimit,
				Message:  err.Error(),
			}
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
	if err := validateBaseTurnPorts(*item); err != nil {
		execution = r.settleUndispatchedWorkLocked(
			session,
			execution,
			item,
			WorkItemStateBlocked,
			portPlanError("base_turn_port_invalid", err.Error()),
			true,
		)
		if execution != nil {
			_ = r.commitTerminalMutationLocked(
				ctx,
				session,
				execution.ID,
				checkpointReasonPortInputBlocked,
				RuntimeEventWorkChanged,
			)
		}
		r.mu.Unlock()
		return
	}
	if err := r.initializeBaseTurnWorkLocked(execution, item); err != nil {
		r.mu.Unlock()
		return
	}
	work := item.Input.BaseTurn
	reference := work.Reference
	service := r.baseTurns
	if service == nil {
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
			ctx,
			session,
			execution.ID,
			checkpointReasonBaseTurnIntegrityFailed,
			RuntimeEventWorkChanged,
		)
		r.mu.Unlock()
		return
	}

	now := r.now()
	item.State = WorkItemStateBinding
	item.Binding = &SemanticBinding{
		Version:           baseTurnBindingVersion,
		TargetFingerprint: string(reference.TurnID),
		BoundAt:           now,
	}
	item.UpdatedAt = now
	if reference.GraphAttemptID == "" {
		attempt := Attempt{
			ID:          AttemptID(r.newID()),
			WorkItemID:  item.ID,
			State:       AttemptStateIntent,
			Number:      nextAttempt(*execution, item.ID),
			EffectState: EffectStateNotApplicable,
			StartedAt:   now,
		}
		execution.Attempts = append(execution.Attempts, attempt)
		item.AttemptIDs = append(item.AttemptIDs, attempt.ID)
		reference.GraphAttemptID = attempt.ID
	}
	r.touchExecutionLocked(session, execution)
	if err := r.persistLocked(ctx, checkpointReasonBaseTurnAdmission, session); err != nil {
		r.mu.Unlock()
		return
	}
	request := basesession.StartExternalTurnCommand{
		Meta:      basesession.CommandMeta{ID: reference.CommandID},
		SessionID: session.ID,
		TurnID:    reference.TurnID,
		Owner:     work.Owner,
		Scope:     work.Scope,
		Policy:    work.Policy,
		Input: basesession.ExternalTurnInput{
			History: work.History,
			Current: work.Current,
		},
		Defaults:           work.Defaults,
		CapturedInvocation: work.CapturedInvocation,
	}
	r.mu.Unlock()

	receipt, dispatchErr := service.StartExternalTurn(ctx, request)

	r.mu.Lock()
	defer r.mu.Unlock()
	if r.closed {
		return
	}
	session, execution, err = r.executionLocked(sessionID, executionID)
	if err != nil {
		return
	}
	item = mutableWorkItem(execution, itemID)
	if item == nil || item.Input.BaseTurn == nil ||
		item.Input.BaseTurn.Reference == nil ||
		item.Input.BaseTurn.Reference.TurnID != reference.TurnID {
		return
	}
	reference = item.Input.BaseTurn.Reference
	if dispatchErr != nil {
		item.State = WorkItemStateReady
		item.UpdatedAt = r.now()
		r.touchExecutionLocked(session, execution)
		if r.persistLocked(ctx, checkpointReasonBaseTurnAdmissionRetry, session) == nil {
			r.publishLocked(ctx, session, execution.ID, RuntimeEventWorkChanged)
		}
		return
	}
	if receipt == nil || !receipt.Accepted {
		message := "Base Turn admission was rejected"
		if receipt != nil && receipt.Message != "" {
			message = receipt.Message
		}
		r.settleUndispatchedWorkLocked(
			session,
			execution,
			item,
			WorkItemStateFailed,
			&SanitizedError{
				Code:     "base_turn_admission_rejected",
				Category: ErrorCategoryExecution,
				Message:  message,
			},
			true,
		)
		_ = r.commitTerminalMutationLocked(
			ctx,
			session,
			execution.ID,
			checkpointReasonBaseTurnRejected,
			RuntimeEventWorkChanged,
		)
		return
	}

	reference.Admitted = true
	item.State = WorkItemStateWaiting
	item.UpdatedAt = r.now()
	if attempt := activeAttempt(execution, item.ID); attempt != nil {
		attempt.State = AttemptStateDispatched
	}
	r.touchExecutionLocked(session, execution)
	if r.persistLocked(ctx, checkpointReasonBaseTurnAdmitted, session) == nil {
		r.publishLocked(ctx, session, execution.ID, RuntimeEventWorkChanged)
	}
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

func (r *Runtime) queueBaseTurnCancellationLocked(
	execution *Execution,
	item *WorkItem,
) {
	if execution == nil || item == nil || item.Input.BaseTurn == nil ||
		item.Input.BaseTurn.Reference == nil {
		return
	}
	reference := item.Input.BaseTurn.Reference
	if reference.CancellationRequested {
		return
	}
	reference.CancellationRequested = true
	reference.CancelCommandID = basesession.CommandID(
		"workflow-turn-cancel:" + string(reference.TurnID),
	)
	r.pendingBaseTurnControls = append(r.pendingBaseTurnControls, baseTurnControl{
		Kind:      baseTurnControlCancel,
		SessionID: execution.SessionID,
		TurnID:    reference.TurnID,
		CommandID: reference.CancelCommandID,
	})
}

func (r *Runtime) queueBaseTurnContinuationsLocked(
	execution *Execution,
	commandID basesession.CommandID,
) {
	if execution == nil {
		return
	}
	for index := range execution.WorkItems {
		item := &execution.WorkItems[index]
		if item.Input.BaseTurn == nil ||
			item.Input.BaseTurn.Reference == nil ||
			item.State.Terminal() {
			continue
		}
		reference := item.Input.BaseTurn.Reference
		next := basesession.CommandID(
			"workflow-turn-continue:" + string(commandID) + ":" + string(reference.TurnID),
		)
		reference.ContinueCommandIDs = append(reference.ContinueCommandIDs, next)
		r.pendingBaseTurnControls = append(r.pendingBaseTurnControls, baseTurnControl{
			Kind:      baseTurnControlContinue,
			SessionID: execution.SessionID,
			TurnID:    reference.TurnID,
			CommandID: next,
		})
	}
}

func (r *Runtime) flushBaseTurnControlsLocked(ctx context.Context) {
	if r.baseTurns == nil || len(r.pendingBaseTurnControls) == 0 {
		return
	}
	controls := r.pendingBaseTurnControls
	r.pendingBaseTurnControls = nil
	service := r.baseTurns
	for _, control := range controls {
		current := control
		r.launchAsync("WorkflowSession Base Turn control", func() {
			switch current.Kind {
			case baseTurnControlCancel:
				_, _ = service.CancelTurn(context.WithoutCancel(ctx), basesession.CancelTurnCommand{
					Meta:      basesession.CommandMeta{ID: current.CommandID},
					SessionID: current.SessionID,
					TurnID:    current.TurnID,
					Reason:    "owning Workflow execution was cancelled",
				})
			case baseTurnControlContinue:
				_, _ = service.ContinueTurn(context.WithoutCancel(ctx), basesession.ContinueTurnCommand{
					Meta:      basesession.CommandMeta{ID: current.CommandID},
					SessionID: current.SessionID,
					TurnID:    current.TurnID,
				})
			}
		}, nil)
	}
}

func (r *Runtime) forwardBaseTurnText(
	ctx context.Context,
	event basesession.RuntimeEvent,
) {
	var data basesession.ModelOutputAppendedEventData
	if event.Data == nil || jsonutil.DecodeCanonicalInto(event.Data, &data) != nil ||
		data.Thinking || data.Text == "" {
		return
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
		current.PreviousOwner = &current.Owner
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
	turnID basesession.TurnID,
) {
	if session == nil || turnID == "" {
		return
	}
	now := r.now()
	for index := range session.ConversationOwnership {
		ownership := &session.ConversationOwnership[index]
		if ownership.ActiveHandoffID == "" || ownership.Owner.TurnID != turnID {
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
