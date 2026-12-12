package workflowsession

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

const (
	maxExecutionSettlementPasses = 64
	executionCancelledMessage    = "execution was cancelled"
	frameBindingCleanupOp        = "workflowsession committed program frame binding cleanup"
	executionBindingCleanupOp    = "workflowsession committed execution binding cleanup"
	workflowClosing              = "workflow session is closing"
	lifecycleKeySeparator        = "\x00"
)

type CheckpointReason string

const (
	checkpointReasonSessionCreated           CheckpointReason = "sessionCreated"
	checkpointReasonSessionChanged           CheckpointReason = "sessionChanged"
	checkpointReasonMessageSubmitted         CheckpointReason = "messageSubmitted"
	checkpointReasonMessageEditedAndResent   CheckpointReason = "messageEditedAndResent"
	checkpointReasonWorkflowStarted          CheckpointReason = "workflowStarted"
	checkpointReasonWorkBinding              CheckpointReason = "workBinding"
	checkpointReasonWorkBindingReverted      CheckpointReason = "workBindingReverted"
	checkpointReasonBaseTurnAdmission        CheckpointReason = "baseTurnAdmission"
	checkpointReasonBaseTurnAdmissionRetry   CheckpointReason = "baseTurnAdmissionRetry"
	checkpointReasonBaseTurnAdmitted         CheckpointReason = "baseTurnAdmitted"
	checkpointReasonBaseTurnReattached       CheckpointReason = "baseTurnReattached"
	checkpointReasonBaseTurnSettled          CheckpointReason = "baseTurnSettled"
	checkpointReasonBaseTurnUsageExceeded    CheckpointReason = "baseTurnUsageExceeded"
	checkpointReasonBaseTurnDeadlineElapsed  CheckpointReason = "baseTurnDeadlineElapsed"
	checkpointReasonBaseTurnControlChanged   CheckpointReason = "baseTurnControlChanged"
	checkpointReasonBaseTurnIntegrityFailed  CheckpointReason = "baseTurnIntegrityFailed"
	checkpointReasonBaseTurnRejected         CheckpointReason = "baseTurnRejected"
	checkpointReasonBaseTurnStream           CheckpointReason = "baseTurnStream"
	checkpointReasonWorkDispatchReverted     CheckpointReason = "workDispatchReverted"
	checkpointReasonWorkDispatched           CheckpointReason = "workDispatched"
	checkpointReasonWorkFinished             CheckpointReason = "workFinished"
	checkpointReasonWorkBindingInvalid       CheckpointReason = "workBindingInvalid"
	checkpointReasonWorkNotInvoked           CheckpointReason = "workNotInvoked"
	checkpointReasonWorkPanicked             CheckpointReason = "workPanicked"
	checkpointReasonWorkBudgetBlocked        CheckpointReason = "workBudgetBlocked"
	checkpointReasonWorkStepBudgetBlocked    CheckpointReason = "workStepBudgetBlocked"
	checkpointReasonWorkConcurrencyWaiting   CheckpointReason = "workConcurrencyWaiting"
	checkpointReasonChildCallBudgetBlocked   CheckpointReason = "childCallBudgetBlocked"
	checkpointReasonPortInputBlocked         CheckpointReason = "portInputBlocked"
	checkpointReasonPortStream               CheckpointReason = "portStream"
	checkpointReasonResourceClaimInvalid     CheckpointReason = "resourceClaimInvalid"
	checkpointReasonResourceWait             CheckpointReason = "resourceWait"
	checkpointReasonResourceReady            CheckpointReason = "resourceReady"
	checkpointReasonPortBindingUnavailable   CheckpointReason = "portBindingUnavailable"
	checkpointReasonWorkBlocked              CheckpointReason = "workBlocked"
	checkpointReasonWorkDeadlineElapsed      CheckpointReason = "workDeadlineElapsed"
	checkpointReasonWaitRequested            CheckpointReason = "waitRequested"
	checkpointReasonWaitResolutionRequested  CheckpointReason = "waitResolutionRequested"
	checkpointReasonWaitResolutionFailed     CheckpointReason = "waitResolutionFailed"
	checkpointReasonWaitResolved             CheckpointReason = "waitResolved"
	checkpointReasonWaitExpired              CheckpointReason = "waitExpired"
	checkpointReasonRecoveryWaitResolved     CheckpointReason = "recoveryWaitResolved"
	checkpointReasonTimerFired               CheckpointReason = "timerFired"
	checkpointReasonEmitBlocked              CheckpointReason = "emitBlocked"
	checkpointReasonEmitFinished             CheckpointReason = "emitFinished"
	checkpointReasonRetryCancelled           CheckpointReason = "retryCancelled"
	checkpointReasonRetryDeadlineElapsed     CheckpointReason = "retryDeadlineElapsed"
	checkpointReasonRetryReady               CheckpointReason = "retryReady"
	checkpointReasonResourceWaitCancelled    CheckpointReason = "resourceWaitCancelled"
	checkpointReasonResourceDeadlineElapsed  CheckpointReason = "resourceDeadlineElapsed"
	checkpointReasonExecutionDeadlineElapsed CheckpointReason = "executionDeadlineElapsed"
	checkpointReasonCleanupDeadlineElapsed   CheckpointReason = "cleanupDeadlineElapsed"
	checkpointReasonExecutionChanged         CheckpointReason = "executionChanged"
	checkpointReasonLLMStream                CheckpointReason = "llmStream"
	checkpointReasonSubmissionInputAdmitted  CheckpointReason = "submissionInputAdmitted"
	checkpointReasonSubmissionStarted        CheckpointReason = "submissionStarted"
	checkpointReasonSubmissionFailed         CheckpointReason = "submissionFailed"
	checkpointReasonAppToolQueued            CheckpointReason = "appToolQueued"
	checkpointReasonAppContextStaged         CheckpointReason = "appContextStaged"
	checkpointReasonRecoveryApplied          CheckpointReason = "recoveryApplied"
	checkpointReasonTriggerRecovery          CheckpointReason = "triggerRecovery"
	checkpointReasonTriggerFired             CheckpointReason = "triggerFired"
	checkpointReasonReconciliationRecovery   CheckpointReason = "reconciliationRecovery"
	checkpointReasonDurableWaitRecovery      CheckpointReason = "durableWaitRecovery"
)

type executionSettlementSignature struct {
	state             ExecutionState
	cleanupActive     bool
	frames            int
	terminalFrames    int
	workItems         int
	terminalWorkItems int
	waits             int
	effects           int
}

func executionCancellationMessage(execution Execution) string {
	if execution.Cleanup.Primary != nil &&
		strings.TrimSpace(execution.Cleanup.Primary.Message) != "" {
		return execution.Cleanup.Primary.Message
	}
	return executionCancelledMessage
}

// settlePendingFrameCancellationsLocked keeps a cancelled frame alive until
// every owned WorkItem, child frame, retained claim, and cancellation-delivery
// obligation has settled. A dispatched target therefore remains attached to
// its original semantic owner until its late evidence is durable.
func (r *Runtime) settlePendingFrameCancellationsLocked(
	session *Session,
	execution *Execution,
) error {
	if session == nil || execution == nil {
		return errors.New("frame cancellation owner is unavailable")
	}

	for {
		executionID := execution.ID
		ready := make([]ProgramFrameID, 0)
		for _, frame := range execution.ProgramFrames {
			if !frame.CancellationRequested ||
				frame.Status.Terminal() ||
				r.frameHasLiveOwnedWorkLocked(session, *execution, frame.ID) {
				continue
			}
			ready = append(ready, frame.ID)
		}
		if len(ready) == 0 {
			return nil
		}

		progressed := false
		for _, frameID := range ready {
			current := mutableSessionExecution(session, executionID)
			if current == nil {
				return ErrExecutionNotFound
			}
			frame := mutableFrame(current, frameID)
			if frame == nil ||
				frame.Status.Terminal() ||
				!frame.CancellationRequested ||
				r.frameHasLiveOwnedWorkLocked(session, *current, frameID) {
				continue
			}
			if err := r.advanceFrameLocked(
				session,
				current,
				frameID,
				ProgramEvent{Kind: ProgramEventCancelled},
			); err != nil {
				return err
			}
			progressed = true
		}
		if !progressed {
			return nil
		}
		execution = mutableSessionExecution(session, executionID)
		if execution == nil {
			return ErrExecutionNotFound
		}
	}
}

func (r *Runtime) frameHasLiveOwnedWorkLocked(
	session *Session,
	execution Execution,
	frameID ProgramFrameID,
) bool {
	if mutableFrame(&execution, frameID) == nil {
		return false
	}
	for _, item := range execution.WorkItems {
		if item.FrameID != frameID &&
			!isDescendantFrame(execution, frameID, item.FrameID) {
			continue
		}
		if !item.State.Terminal() {
			return true
		}
	}
	for _, frame := range execution.ProgramFrames {
		if frame.ID == frameID ||
			!isDescendantFrame(execution, frameID, frame.ID) {
			continue
		}
		if !frame.Status.Terminal() {
			return true
		}
	}
	frame := mutableFrame(&execution, frameID)
	if frame != nil {
		for _, childID := range frame.ChildExecutionIDs {
			child := mutableSessionExecution(session, childID)
			if child != nil && child.CancelWithParent && !child.State.Terminal() {
				return true
			}
		}
	}
	for _, lease := range execution.ResourceLeases {
		if lease.FrameID == frameID {
			return true
		}
	}
	return false
}

func executionLocalTerminalReady(execution Execution) bool {
	for _, item := range execution.WorkItems {
		if !item.State.Terminal() {
			return false
		}
	}
	for _, wait := range execution.Waits {
		if wait.Status == WaitStatusPending ||
			wait.Status == WaitStatusResolving {
			return false
		}
	}
	if len(execution.ResourceLeases) != 0 ||
		hasOutstandingCleanup(execution) {
		return false
	}
	for _, effect := range execution.Effects {
		switch effect.State {
		case CompensationStatePending, CompensationStateDispatching:
			return false
		default:
		}
	}
	return true
}

func executionTerminalReadyLocked(
	session *Session,
	execution Execution,
) bool {
	if !executionLocalTerminalReady(execution) {
		return false
	}
	for _, childID := range execution.ChildExecutionIDs {
		child := mutableSessionExecution(session, childID)
		if child != nil && child.CancelWithParent && !child.State.Terminal() {
			return false
		}
	}
	return true
}

func (r *Runtime) beginFailureDrivenCleanupLocked(
	execution *Execution,
	primary *SanitizedError,
) {
	if execution == nil || execution.Cleanup.Active {
		return
	}
	for _, frame := range execution.ProgramFrames {
		if frame.Status.Terminal() {
			continue
		}
		if workflowFrameRunsCleanup(frame) || frame.Cleanup {
			r.beginCleanupLocked(execution, primary)
			return
		}
	}
	for _, item := range execution.WorkItems {
		if !item.State.Terminal() && item.Cleanup {
			r.beginCleanupLocked(execution, primary)
			return
		}
	}
}

func (r *Runtime) scheduleCommittedFrameClosuresLocked(session *Session) {
	if r == nil || session == nil {
		return
	}
	frameCloser, frameCloseSupported := r.deps.Binder.(ProgramFrameBindingCloser)
	executionCloser, executionCloseSupported := r.deps.Binder.(ExecutionBindingCloser)
	if (!frameCloseSupported || frameCloser == nil) &&
		(!executionCloseSupported || executionCloser == nil) {
		return
	}
	if r.closedFrameBindings == nil {
		r.closedFrameBindings = make(map[string]struct{})
	}
	if r.closedExecutionBindings == nil {
		r.closedExecutionBindings = make(map[ExecutionID]struct{})
	}
	for index := range session.Executions {
		execution := &session.Executions[index]
		if frameCloseSupported && frameCloser != nil {
			for _, frame := range execution.ProgramFrames {
				if !frame.Status.Terminal() ||
					r.frameHasLiveOwnedWorkLocked(session, *execution, frame.ID) {
					continue
				}
				key := string(execution.ID) + lifecycleKeySeparator + string(frame.ID)
				if _, alreadyClosed := r.closedFrameBindings[key]; alreadyClosed {
					continue
				}
				r.closedFrameBindings[key] = struct{}{}
				executionID := execution.ID
				frameID := frame.ID
				r.launchAsync(
					frameBindingCleanupOp,
					func() {
						_ = frameCloser.CloseProgramFrameBinding(
							context.WithoutCancel(r.lifecycleCtx),
							executionID,
							frameID,
						)
					},
					nil,
				)
			}
		}
		if executionCloseSupported && executionCloser != nil && execution.State.Terminal() {
			if _, alreadyClosed := r.closedExecutionBindings[execution.ID]; alreadyClosed {
				continue
			}
			r.closedExecutionBindings[execution.ID] = struct{}{}
			executionID := execution.ID
			r.launchAsync(
				executionBindingCleanupOp,
				func() {
					_ = executionCloser.CloseExecutionBinding(
						context.WithoutCancel(r.lifecycleCtx),
						executionID,
					)
				},
				nil,
			)
		}
	}
}

func computeExecutionSettlementSignature(
	execution Execution,
) executionSettlementSignature {
	signature := executionSettlementSignature{
		state:         execution.State,
		cleanupActive: execution.Cleanup.Active,
		frames:        len(execution.ProgramFrames),
		workItems:     len(execution.WorkItems),
		waits:         len(execution.Waits),
		effects:       len(execution.Effects),
	}
	for _, frame := range execution.ProgramFrames {
		if frame.Status.Terminal() {
			signature.terminalFrames++
		}
	}
	for _, item := range execution.WorkItems {
		if item.State.Terminal() {
			signature.terminalWorkItems++
		}
	}
	return signature
}

// finalizeExecutionSettlementLocked converges all pre-checkpoint Saga,
// cleanup, frame-cancellation, child, wait, and Execution terminal mutations
// before the authoritative checkpoint commits.
func (r *Runtime) finalizeExecutionSettlementLocked(
	ctx context.Context,
	session *Session,
	executionID ExecutionID,
	primaryError *SanitizedError,
) (*Execution, error) {
	if session == nil || executionID == "" {
		return nil, ErrExecutionNotFound
	}

	for range maxExecutionSettlementPasses {
		execution := mutableSessionExecution(session, executionID)
		if execution == nil {
			return nil, ErrExecutionNotFound
		}
		before := computeExecutionSettlementSignature(*execution)

		r.resumeSagaCompensationFramesLocked(session, execution)
		execution = mutableSessionExecution(session, executionID)
		if execution == nil {
			return nil, ErrExecutionNotFound
		}

		r.beginFailureDrivenCleanupLocked(execution, primaryError)
		execution = mutableSessionExecution(session, executionID)
		if execution == nil {
			return nil, ErrExecutionNotFound
		}

		r.retireInactiveSagaCompensationsLocked(execution)
		execution = mutableSessionExecution(session, executionID)
		if execution == nil {
			return nil, ErrExecutionNotFound
		}
		if r.finishResumableCleanupLocked(execution) {
			execution.UpdatedAt = r.now()
		}

		if err := r.settlePendingFrameCancellationsLocked(session, execution); err != nil {
			return nil, err
		}
		execution = mutableSessionExecution(session, executionID)
		if execution == nil {
			return nil, ErrExecutionNotFound
		}

		if !execution.State.Terminal() &&
			execution.Controls.CancellationRequested &&
			executionTerminalReadyLocked(session, *execution) {
			r.completeExecutionLocked(
				context.WithoutCancel(ctx),
				session,
				execution,
				ExecutionOutcome{
					Kind:        ExecutionOutcomeCancelled,
					Code:        string(ExecutionOutcomeCancelled),
					Message:     executionCancellationMessage(*execution),
					CompletedAt: r.now(),
				},
			)
			execution = mutableSessionExecution(session, executionID)
			if execution == nil {
				return nil, ErrExecutionNotFound
			}
		}

		wasTerminal := execution.State.Terminal()
		r.refreshExecutionStateLocked(execution)
		if !wasTerminal && execution.State.Terminal() {
			r.settleTerminalExecutionLocked(session, execution)
			execution = mutableSessionExecution(session, executionID)
			if execution == nil {
				return nil, ErrExecutionNotFound
			}
		}

		if computeExecutionSettlementSignature(*execution) == before {
			return execution, nil
		}
	}

	execution := mutableSessionExecution(session, executionID)
	if execution == nil {
		return nil, ErrExecutionNotFound
	}
	return execution, nil
}

func (r *Runtime) commitTerminalMutationLocked(
	ctx context.Context,
	session *Session,
	executionID ExecutionID,
	reason CheckpointReason,
	event RuntimeEventKind,
) bool {
	execution, err := r.finalizeExecutionSettlementLocked(
		ctx,
		session,
		executionID,
		nil,
	)
	if err != nil || execution == nil {
		return false
	}
	r.touchExecutionLocked(session, execution)
	if err := r.persistLocked(ctx, reason, session); err != nil {
		return false
	}
	r.armSessionExecutionTimersLocked(ctx, session)
	r.publishLocked(ctx, session, execution.ID, event)
	return true
}

func (v SessionCloseProgress) Validate() error {
	for _, value := range []int{
		v.PendingSubmissions,
		v.ActiveExecutions,
		v.PendingPublications,
		v.ActiveTurns,
	} {
		if value < 0 {
			return errors.New("workflow session close progress is invalid")
		}
	}
	return nil
}

func (v SessionClosing) Validate() error {
	if err := validateID(
		"workflow session close command id",
		string(v.CommandID),
	); err != nil {
		return err
	}
	switch v.Phase {
	case SessionClosingPhaseCancelling,
		SessionClosingPhaseSettling,
		SessionClosingPhaseDeleting,
		SessionClosingPhaseFailed:
	default:
		return errors.New("workflow session close phase is invalid")
	}
	if err := basesession.ValidateID(
		"workflow session base delete command id",
		string(v.BaseDeleteCommandID),
	); err != nil {
		return err
	}
	if v.RequestedAt.IsZero() || v.UpdatedAt.IsZero() {
		return errors.New("workflow session close has no request or update time")
	}
	if err := v.Progress.Validate(); err != nil {
		return err
	}
	if v.Failure != nil {
		if err := validateReconciliationError(v.Failure); err != nil {
			return err
		}
	}
	if v.Retryable && v.Failure == nil {
		return errors.New("retryable workflow session close has no failure")
	}
	if v.RetryCommandID != "" {
		if err := basesession.ValidateID(
			"workflow session close retry command id",
			string(v.RetryCommandID),
		); err != nil {
			return err
		}
	}
	return nil
}

func sessionCloseProgress(session *Session) SessionCloseProgress {
	if session == nil {
		return SessionCloseProgress{}
	}

	progress := SessionCloseProgress{}
	for _, submission := range session.Submissions {
		if !submission.State.Terminal() {
			progress.PendingSubmissions++
		}
	}
	for _, execution := range session.Executions {
		if !execution.State.Terminal() {
			progress.ActiveExecutions++
		}
	}
	for _, publication := range session.Publications {
		if publication.State == ConversationPublicationStatePending {
			progress.PendingPublications++
		}
	}
	for _, turn := range session.Turns {
		if !turn.State.Terminal() {
			progress.ActiveTurns++
		}
	}
	return progress
}

// BeginSessionClose persists the close barrier before it disables triggers,
// cancels owned graph work, and schedules BaseSession canonical deletion.
func (r *Runtime) BeginSessionClose(
	ctx context.Context,
	command BeginSessionCloseCommand,
) (*CommandReceipt, error) {
	receipt, err := r.changeSession(
		ctx,
		command.Meta,
		command.SessionID,
		command,
		func(session *Session) (*CommandReceipt, error) {
			if session.Closing != nil {
				return &CommandReceipt{
					CommandID: command.Meta.ID,
					SessionID: session.ID,
					Message:   "workflow session is already closing",
				}, nil
			}
			if err := basesession.ValidateID(
				"workflow session base delete command id",
				string(command.BaseDeleteCommandID),
			); err != nil {
				return nil, err
			}

			now := r.now()
			failure := &SanitizedError{
				Code:     "session_closing",
				Category: ErrorCategoryCancellation,
				Message:  workflowClosing,
			}
			for index := range session.Triggers {
				trigger := &session.Triggers[index]
				r.cancelTriggerLocked(session.ID, trigger.ID)
				trigger.State = TriggerRegistrationStateDisabled
				trigger.UpdatedAt = now
			}
			for index := range session.Submissions {
				submission := &session.Submissions[index]
				if submission.State.Terminal() {
					continue
				}
				submission.State = SessionSubmissionStateFailed
				submission.Program = ProgramSnapshot{}
				submission.PreparedInput = nil
				submission.ExecutionLimits = nil
				submission.SessionDefaults = nil
				submission.SessionDefaultsCommandID = ""
				submission.SessionDefaultsExpectedBaseRevision = nil
				submission.DestinationPreferenceChanges = nil
				submission.Error = failure
				submission.UpdatedAt = now
				updateSubmissionReceiptLocked(
					session,
					submission.CommandID,
					func(receipt *CommandReceipt) {
						receipt.Pending = false
						receipt.Message = failure.Message
					},
				)
			}
			session.ForegroundSubmissionID = ""
			for index := range session.Publications {
				publication := &session.Publications[index]
				if publication.State != ConversationPublicationStatePending {
					continue
				}
				publication.State = ConversationPublicationStateFailed
				publication.Error = failure
				publication.UpdatedAt = now
				updatePublicationReceiptLocked(
					session,
					publication.CommandID,
					publication,
				)
			}

			roots := make([]ExecutionID, 0, len(session.Executions))
			for _, execution := range session.Executions {
				if execution.ParentExecutionID == "" && !execution.State.Terminal() {
					roots = append(roots, execution.ID)
				}
			}
			for _, executionID := range roots {
				execution := mutableSessionExecution(session, executionID)
				if execution != nil {
					r.cancelIndependentExecutionLocked(
						ctx,
						session,
						execution,
						firstText(command.Reason, failure.Message),
					)
				}
			}

			session.Closing = &SessionClosing{
				CommandID:           command.Meta.ID,
				BaseDeleteCommandID: command.BaseDeleteCommandID,
				RequestedAt:         now,
				UpdatedAt:           now,
				Phase:               SessionClosingPhaseCancelling,
				Progress:            sessionCloseProgress(session),
				RetryCommandID:      command.BaseDeleteCommandID,
				Reason:              command.Reason,
			}
			r.touchSessionLocked(session)
			return &CommandReceipt{
				CommandID:       command.Meta.ID,
				Accepted:        true,
				Pending:         true,
				SessionID:       session.ID,
				SessionRevision: workflowSessionRevision(session),
			}, nil
		},
	)
	if err != nil || receipt == nil || !receipt.Accepted {
		return receipt, err
	}
	r.scheduleSessionClose(ctx, command.SessionID)
	return receipt, nil
}

func (r *Runtime) resumePendingSessionClosures(ctx context.Context) {
	r.mu.RLock()
	ids := make([]basesession.SessionID, 0)
	for id, session := range r.sessions {
		if session.Closing != nil {
			ids = append(ids, id)
		}
	}
	r.mu.RUnlock()
	for _, id := range ids {
		r.scheduleSessionClose(context.WithoutCancel(ctx), id)
	}
}

func (r *Runtime) scheduleSessionClose(
	ctx context.Context,
	sessionID basesession.SessionID,
) {
	r.launchAsync("WorkflowSession close coordinator", func() {
		timer := time.NewTimer(baseTurnRetryDelay)
		defer timer.Stop()
		select {
		case <-r.lifecycleCtx.Done():
			return
		case <-timer.C:
		}
		r.dispatchSessionClose(context.WithoutCancel(ctx), sessionID)
	}, nil)
}

func (r *Runtime) updateSessionClosing(
	ctx context.Context,
	sessionID basesession.SessionID,
	phase SessionClosingPhase,
	failure *SanitizedError,
) bool {
	r.mu.Lock()
	defer r.mu.Unlock()

	if r.closed {
		return false
	}
	session := r.sessions[sessionID]
	if session == nil || session.Closing == nil {
		return false
	}

	previous := jsonutil.CloneJSONInValue(*session)
	closing := session.Closing
	closing.Phase = phase
	closing.Progress = sessionCloseProgress(session)
	closing.UpdatedAt = r.now()
	closing.Failure = cloneWorkflowSanitizedError(failure)
	closing.Retryable = failure != nil
	if closing.RetryCommandID == "" {
		closing.RetryCommandID = closing.BaseDeleteCommandID
	}
	r.touchSessionLocked(session)

	if err := r.persistLocked(
		ctx,
		checkpointReasonSessionChanged,
		session,
	); err != nil {
		*session = previous
		return false
	}
	r.publishLocked(ctx, session, "", RuntimeEventSessionChanged)
	return true
}

func (r *Runtime) dispatchSessionClose(
	ctx context.Context,
	sessionID basesession.SessionID,
) {
	r.mu.RLock()
	session := r.sessions[sessionID]
	var closing *SessionClosing
	if session != nil && session.Closing != nil {
		value := *session.Closing
		closing = &value
	}
	ready := session != nil && closing != nil
	if ready {
		progress := sessionCloseProgress(session)
		ready = progress.PendingSubmissions == 0 &&
			progress.ActiveExecutions == 0 &&
			progress.PendingPublications == 0 &&
			progress.ActiveTurns == 0
	}
	service := r.baseTurns
	closed := r.closed
	r.mu.RUnlock()

	if closed || closing == nil {
		return
	}
	if !ready || service == nil {
		_ = r.updateSessionClosing(
			ctx,
			sessionID,
			SessionClosingPhaseSettling,
			nil,
		)
		r.scheduleSessionClose(ctx, sessionID)
		return
	}
	if !r.updateSessionClosing(
		ctx,
		sessionID,
		SessionClosingPhaseDeleting,
		nil,
	) {
		r.scheduleSessionClose(ctx, sessionID)
		return
	}

	receipt, err := service.DeleteSession(
		ctx,
		basesession.DeleteSessionCommand{
			Meta:      basesession.CommandMeta{ID: closing.BaseDeleteCommandID},
			SessionID: sessionID,
		},
	)
	if err != nil || receipt == nil || !receipt.Accepted {
		cause := err
		if cause == nil {
			cause = errors.New("BaseSession deletion was rejected")
			if receipt != nil && receipt.Message != "" {
				cause = errors.New(receipt.Message)
			}
		}
		_ = r.updateSessionClosing(
			ctx,
			sessionID,
			SessionClosingPhaseFailed,
			ClassifyDomainError(
				cause,
				"session_delete_failed",
				ErrorCategoryExecution,
			),
		)
		r.scheduleSessionClose(ctx, sessionID)
		return
	}
	_ = r.ForgetBaseSession(ctx, sessionID)
}
