package basesession

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/flexigpt/flexigpt-app/internal/backgroundutil"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
	inferenceSpec "github.com/flexigpt/inference-go/spec"
)

var errStaleDispatch = errors.New("runtime dispatch became stale")

const waitOwnerMissingStr = "wait_owner_missing"

func (r *Runtime) dispatchWork(ctx context.Context, work runtimeWork) {
	switch work.Kind {
	case workModel:
		r.dispatchModel(ctx, work)
	case workToolEvaluate:
		r.dispatchToolEvaluation(ctx, work)
	case workToolExecute:
		r.dispatchToolExecution(ctx, work)
	case workResolveWait:
		r.dispatchWaitResolution(ctx, work)
	case workExpireWait:
		r.dispatchWaitExpiry(ctx, work)
	case workCloseSkill:
		r.dispatchSkillClose(ctx, work)
	default:
		r.reportDiagnostic(ctx, RuntimeDiagnostic{
			SessionID: work.SessionID,
			TurnID:    work.TurnID,
			Operation: "dispatch runtime work",
			Message:   "runtime work has an unsupported kind",
			Cause:     string(work.Kind),
			At:        r.now(),
		})
	}
}

func (r *Runtime) dispatchModel(ctx context.Context, work runtimeWork) {
	operationCtx, cancel := context.WithCancel(ctx)
	defer cancel()

	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return
	}

	sessionValue, turn, err := r.sessionAndTurnLocked(work.SessionID, work.TurnID)
	if err != nil {
		r.mu.Unlock()
		return
	}

	operation := findModelOperation(turn, work.OperationID)
	if operation == nil ||
		operation.State != ModelOperationStateQueued ||
		turn.Controls.Paused ||
		turn.Controls.CancellationRequested ||
		turn.State.Terminal() {
		r.mu.Unlock()
		return
	}
	if operation.Automatic &&
		automationHoldApplies(turn.Controls.AutomaticContinuation, operation.ID) {
		effects := runtimeEffects{}
		if turn.State != TurnStateWaiting {
			turn.State = TurnStateWaiting
			r.touchTurnLocked(sessionValue, turn)
			r.recordTurnEventLocked(
				&effects,
				sessionValue,
				turn,
				"",
				RuntimeEventTurnStateChanged,
				operation.ID,
				"",
				"",
				"",
				TurnStateChangedEventData{State: TurnStateWaiting},
			)
			r.checkpointLocked(&effects, RuntimeEventTurnStateChanged, sessionValue, turn)
		}
		r.mu.Unlock()
		_ = r.flushEffects(operationCtx, effects)
		return
	}

	operation.State = ModelOperationStatePreparing
	r.cancels[modelCancelKey(turn.ID, operation.ID)] = cancel
	r.touchTurnLocked(sessionValue, turn)

	effects := runtimeEffects{}
	r.recordTurnEventLocked(
		&effects,
		sessionValue,
		turn,
		"",
		RuntimeEventModelOperationStarted,
		operation.ID,
		"",
		"",
		"",
		ModelOperationStateEventData{State: ModelOperationStatePreparing},
	)
	r.checkpointLocked(&effects, RuntimeEventModelOperationStarted, sessionValue, turn)
	r.mu.Unlock()
	_ = r.flushEffects(operationCtx, effects)

	prepared, preparationErr := r.prepareModelOperationForDispatch(operationCtx, work)
	if preparationErr != nil {
		if errors.Is(preparationErr, errStaleDispatch) {
			return
		}
		r.finishModelExecution(
			operationCtx,
			work,
			ModelExecutionResult{
				Error: &OperationError{
					Code:    "operation_preparation_failed",
					Message: preparationErr.Error(),
				},
			},
			preparationErr,
		)
		return
	}

	if err := r.ensureSkillSessionForModel(
		operationCtx,
		work.SessionID,
		work.TurnID,
		work.OperationID,
	); err != nil {
		if errors.Is(err, errStaleDispatch) {
			return
		}
		r.finishModelExecution(
			operationCtx,
			work,
			ModelExecutionResult{
				Error: &OperationError{
					Code:    "skill_session_unavailable",
					Message: err.Error(),
				},
			},
			err,
		)
		return
	}

	r.mu.Lock()
	sessionValue, turn, err = r.sessionAndTurnLocked(work.SessionID, work.TurnID)
	if err != nil {
		r.mu.Unlock()
		return
	}

	operation = findModelOperation(turn, work.OperationID)
	if operation != nil &&
		operation.State == ModelOperationStatePreparing &&
		turn.Controls.Paused &&
		!turn.Controls.CancellationRequested &&
		!turn.State.Terminal() {
		operation.State = ModelOperationStateQueued
		delete(r.cancels, modelCancelKey(turn.ID, operation.ID))
		r.touchTurnLocked(sessionValue, turn)
		effects = runtimeEffects{}
		r.checkpointLocked(&effects, RuntimeEventTurnStateChanged, sessionValue, turn)
		r.mu.Unlock()
		_ = r.flushEffects(operationCtx, effects)
		return
	}
	if operation == nil ||
		operation.State != ModelOperationStatePreparing ||
		turn.Controls.Paused ||
		turn.Controls.CancellationRequested ||
		turn.State.Terminal() {
		r.mu.Unlock()
		return
	}

	operation.State = ModelOperationStateRunning
	operation.StartedAt = r.now()

	request := ModelExecutionRequest{
		SessionID:      sessionValue.ID,
		TurnID:         turn.ID,
		OperationID:    operation.ID,
		Defaults:       jsonutil.CloneJSONInValue(operation.Defaults),
		History:        cloneConversationMessages(operation.History),
		Current:        cloneConversationMessage(operation.Current),
		SkillSessionID: turn.SkillState.ID,
		Preparation:    cloneOperationPreparation(prepared),
		Replay:         cloneOperationPreparation(operation.Preparation),
	}
	r.touchTurnLocked(sessionValue, turn)

	effects = runtimeEffects{}
	r.recordTurnEventLocked(
		&effects,
		sessionValue,
		turn,
		"",
		RuntimeEventModelOperationStarted,
		operation.ID,
		"",
		"",
		"",
		ModelOperationStateEventData{State: ModelOperationStateRunning},
	)
	r.checkpointLocked(&effects, RuntimeEventModelOperationStarted, sessionValue, turn)
	r.mu.Unlock()
	_ = r.flushEffects(operationCtx, effects)

	result, executeErr := r.deps.Model.ExecuteModel(
		operationCtx,
		request,
		ModelStream{
			OnText: func(text string) error {
				r.appendModelStream(operationCtx, work.SessionID, work.TurnID, work.OperationID, text, false)
				return operationCtx.Err()
			},
			OnThinking: func(thinking string) error {
				r.appendModelStream(operationCtx, work.SessionID, work.TurnID, work.OperationID, thinking, true)
				return operationCtx.Err()
			},
		},
	)

	r.finishModelExecution(operationCtx, work, result, executeErr)
}

func (r *Runtime) ensureSkillSessionForModel(
	ctx context.Context,
	sessionID SessionID,
	turnID TurnID,
	operationID ModelOperationID,
) error {
	r.mu.RLock()
	_, turn, err := r.sessionAndTurnLocked(sessionID, turnID)
	if err != nil {
		r.mu.RUnlock()
		return err
	}

	operation := findModelOperation(turn, operationID)
	if operation == nil || operation.State != ModelOperationStatePreparing {
		r.mu.RUnlock()
		return errStaleDispatch
	}

	preparation := cloneOperationPreparation(operation.Preparation)
	generation := turn.SkillState.Generation
	r.mu.RUnlock()

	if err := RequirePreparedOperation(preparation); err != nil {
		return err
	}
	enabled := uniqueArtifactReferences(jsonutil.CloneJSONInValue(preparation.EffectiveSkills))

	r.mu.Lock()
	var sessionValue *Session
	sessionValue, turn, err = r.sessionAndTurnLocked(sessionID, turnID)
	if err != nil {
		r.mu.Unlock()
		return err
	}

	operation = findModelOperation(turn, operationID)
	if operation == nil ||
		operation.State != ModelOperationStatePreparing ||
		turn.SkillState.Generation != generation ||
		turn.Controls.CancellationRequested {
		r.mu.Unlock()
		return errStaleDispatch
	}

	effects := runtimeEffects{}
	previousID := turn.SkillState.ID
	currentEnabled := uniqueArtifactReferences(turn.SkillState.Enabled)
	changed := false

	if !artifactReferencesEqual(currentEnabled, enabled) {
		turn.SkillState.Enabled = jsonutil.CloneJSONInValue(enabled)
		turn.SkillState.Active = filterReferences(jsonutil.CloneJSONInValue(preparation.ActiveSkills), enabled)
		turn.SkillState.Generation++
		turn.SkillState.EstablishedGeneration = 0
		generation = turn.SkillState.Generation
		changed = true
	} else {
		active := filterReferences(jsonutil.CloneJSONInValue(turn.SkillState.Active), enabled)
		if !artifactReferencesEqual(turn.SkillState.Active, active) {
			turn.SkillState.Active = jsonutil.CloneJSONInValue(active)
			changed = true
		}
	}

	if len(enabled) == 0 {
		if turn.SkillState.ID != "" || turn.SkillState.EstablishedGeneration != 0 {
			turn.SkillState.ID = ""
			turn.SkillState.EstablishedGeneration = 0
			changed = true
		}
		if changed {
			r.touchTurnLocked(sessionValue, turn)
			r.recordTurnEventLocked(
				&effects,
				sessionValue,
				turn,
				"",
				RuntimeEventSkillSessionChanged,
				operationID,
				"",
				"",
				"",
				SkillSessionChangedEventData{SkillSessionID: "", ActiveSkills: nil},
			)
			r.checkpointLocked(&effects, RuntimeEventSkillSessionChanged, sessionValue, turn)
		}
		if previousID != "" {
			effects.work = append(effects.work, runtimeWork{
				Kind:      workCloseSkill,
				SessionID: sessionID,
				TurnID:    turnID,
				SkillID:   previousID,
			})
		}
		r.mu.Unlock()
		_ = r.flushEffects(ctx, effects)
		return nil
	}

	if previousID != "" && turn.SkillState.EstablishedGeneration == generation {
		r.mu.Unlock()
		_ = r.flushEffects(ctx, effects)
		return nil
	}

	active := jsonutil.CloneJSONInValue(turn.SkillState.Active)
	if changed {
		r.touchTurnLocked(sessionValue, turn)
		r.recordTurnEventLocked(
			&effects,
			sessionValue,
			turn,
			"",
			RuntimeEventSkillSessionChanged,
			operationID,
			"",
			"",
			"",
			SkillSessionChangedEventData{
				SkillSessionID: previousID,
				ActiveSkills:   jsonutil.CloneJSONInValue(active),
			},
		)
		r.checkpointLocked(&effects, RuntimeEventSkillSessionChanged, sessionValue, turn)
	}
	r.mu.Unlock()
	_ = r.flushEffects(ctx, effects)

	result, ensureErr := r.deps.Skills.EnsureSkillSession(
		ctx,
		SkillSessionRequest{
			SessionID:   previousID,
			Enabled:     jsonutil.CloneJSONInValue(enabled),
			Active:      active,
			Preparation: cloneOperationPreparation(preparation),
		},
	)
	if ensureErr != nil {
		return ensureErr
	}
	if result.SessionID == "" {
		return errors.New("skill-session controller returned an empty session ID")
	}

	r.mu.Lock()
	sessionValue, turn, err = r.sessionAndTurnLocked(sessionID, turnID)
	if err != nil {
		r.mu.Unlock()
		if result.SessionID != previousID {
			r.closeSkillSession(context.WithoutCancel(ctx), result.SessionID, sessionID, turnID)
		}
		return err
	}

	operation = findModelOperation(turn, operationID)
	if operation == nil ||
		operation.State != ModelOperationStatePreparing ||
		turn.SkillState.Generation != generation ||
		turn.Controls.CancellationRequested {
		r.mu.Unlock()
		if result.SessionID != previousID {
			r.closeSkillSession(context.WithoutCancel(ctx), result.SessionID, sessionID, turnID)
		}
		return errStaleDispatch
	}

	turn.SkillState.ID = result.SessionID
	turn.SkillState.Active = filterReferences(result.Active, turn.SkillState.Enabled)
	turn.SkillState.EstablishedGeneration = generation
	r.touchTurnLocked(sessionValue, turn)

	effects = runtimeEffects{}
	r.recordTurnEventLocked(
		&effects,
		sessionValue,
		turn,
		"",
		RuntimeEventSkillSessionChanged,
		operationID,
		"",
		"",
		"",
		SkillSessionChangedEventData{
			SkillSessionID: result.SessionID,
			ActiveSkills:   jsonutil.CloneJSONInValue(turn.SkillState.Active),
		},
	)
	r.checkpointLocked(&effects, RuntimeEventSkillSessionChanged, sessionValue, turn)
	r.mu.Unlock()
	_ = r.flushEffects(ctx, effects)
	return nil
}

func (r *Runtime) finishModelExecution(
	ctx context.Context,
	work runtimeWork,
	result ModelExecutionResult,
	executeErr error,
) {
	r.mu.Lock()

	sessionValue, turn, err := r.sessionAndTurnLocked(work.SessionID, work.TurnID)
	if err != nil {
		r.mu.Unlock()
		return
	}

	operation := findModelOperation(turn, work.OperationID)
	if operation == nil || operation.State.Terminal() {
		r.mu.Unlock()
		return
	}

	delete(r.streamCheckpointAt, operation.ID)
	delete(r.cancels, modelCancelKey(turn.ID, operation.ID))
	operation.FinishedAt = r.now()
	turn.ActiveModelOperationID = ""

	if executeErr != nil && result.Error == nil {
		result.Error = &OperationError{
			Code:    "model_execution_failed",
			Message: executeErr.Error(),
		}
	}

	if turn.Controls.CancellationRequested && isContextCancellationError(result.Error) {
		result.Error = &OperationError{
			Code:    string(TurnStateCancelled),
			Message: "Generation was stopped by the user.",
		}
	}

	preferStreamedOutput := result.Error != nil ||
		turn.Controls.CancellationRequested ||
		errors.Is(executeErr, context.Canceled)
	result.Text = canonicalModelOutput(result.Text, operation.StreamedText, preferStreamedOutput)
	result.Thinking = canonicalModelOutput(result.Thinking, operation.StreamedThinking, preferStreamedOutput)

	if turn.Controls.CancellationRequested || errors.Is(executeErr, context.Canceled) {
		operation.State = ModelOperationStateCancelled
		if result.Error == nil {
			operation.Error = &OperationError{
				Code:    string(TurnStateCancelled),
				Message: "model operation was cancelled",
			}
		} else {
			operation.Error = cloneOperationError(result.Error)
		}
	} else if result.Error != nil && !result.Usable && len(result.ToolCalls) == 0 {
		operation.State = ModelOperationStateFailed
		operation.Error = cloneOperationError(result.Error)
	} else {
		operation.State = ModelOperationStateCompleted
		operation.Error = cloneOperationError(result.Error)
	}

	operation.Usable = result.Usable
	operation.ProtocolOutputs = jsonutil.CloneJSONInValue(result.ProtocolOutputs)
	operation.Usage = cloneInferenceUsage(result.Usage)
	operation.DebugDetails = result.DebugDetails.Clone()
	operation.DebugDetailsError = result.DebugDetailsError
	operation.Metadata = result.Metadata.Clone()
	operation.RuntimeMetadata = result.RuntimeMetadata.Clone()
	operation.Preparation.Private = nil
	operation.StreamedText = result.Text
	operation.StreamedThinking = result.Thinking

	if len(result.HydratedCurrentContext) != 0 {
		operation.Current.InjectedContext = result.HydratedCurrentContext
	}
	if len(result.HydratedCurrentInputs) != 0 {
		operation.Current.ProtocolInputs = result.HydratedCurrentInputs
		operation.Current.AttachmentsHydrated =
			operation.Current.AttachmentsHydrated || result.AttachmentsHydrated
	}
	if len(result.RuntimeMetadata) != 0 {
		operation.Current.RuntimeMetadata = result.RuntimeMetadata
	}
	if len(result.Metadata) != 0 {
		operation.Current.Metadata = result.Metadata
	}

	// A retry can reuse an existing foreground user message while preserving
	// the historical ModelOperationID and hydrated provider facts attached to
	// that earlier operation. The retry owns its private operation current.
	if !operation.ReusesConversationInput {
		if current := mutableTurnConversationMessage(
			sessionValue,
			turn,
			operation.Current.ID,
		); current != nil {
			if len(result.HydratedCurrentContext) != 0 {
				current.InjectedContext = result.HydratedCurrentContext
			}
			if len(result.HydratedCurrentInputs) != 0 {
				current.ProtocolInputs = result.HydratedCurrentInputs
				current.AttachmentsHydrated =
					current.AttachmentsHydrated || result.AttachmentsHydrated
			}
			if len(result.RuntimeMetadata) != 0 {
				current.RuntimeMetadata = result.RuntimeMetadata
			}
			if len(result.Metadata) != 0 {
				current.Metadata = result.Metadata
			}
			if !turnUsesIsolatedTranscript(turn) {
				sessionValue.Conversation.Revision++
			}
		}
	}

	effects := runtimeEffects{}
	assistantMessageID := MessageID("")
	assistantMessageStatus := ""
	if len(result.ProtocolOutputs) != 0 ||
		strings.TrimSpace(result.Text) != "" ||
		result.Error != nil ||
		len(result.ToolCalls) != 0 {
		status := string(MessageStatusCompleted)
		switch operation.State {
		case ModelOperationStateCancelled:
			status = string(MessageStatusCancelled)
		case ModelOperationStateInterrupted:
			status = string(MessageStatusInterrupted)
		case ModelOperationStateFailed:
			status = string(MessageStatusFailed)
		default:
			if result.Error != nil {
				status = string(MessageStatusFailed)
			}
		}

		message := ConversationMessage{
			ID:               MessageID(r.newID()),
			CreatedAt:        r.now(),
			Role:             MessageRoleAssistant,
			Status:           status,
			Text:             result.Text,
			ProtocolOutputs:  jsonutil.CloneJSONInValue(result.ProtocolOutputs),
			ModelOperationID: operation.ID,
			Error:            cloneOperationError(result.Error),
			Metadata:         jsonutil.CloneRaw(result.Metadata),
			RuntimeMetadata:  jsonutil.CloneRaw(result.RuntimeMetadata),
		}
		assistantMessageID = message.ID
		assistantMessageStatus = message.Status
		appendTurnConversationMessage(sessionValue, turn, message)
		operation.AssistantMessageID = message.ID
		operation.AssistantMessageStatus = message.Status
		r.touchTurnLocked(sessionValue, turn)
		r.recordTurnEventLocked(
			&effects,
			sessionValue,
			turn,
			"",
			RuntimeEventConversationMessageAdded,
			operation.ID,
			"",
			"",
			"",
			message,
		)
	}

	toolCallIDs := make([]ToolCallID, 0, len(result.ToolCalls))
	for _, proposal := range result.ToolCalls {
		call := r.registerToolCallLocked(sessionValue, turn, operation, proposal, &effects)
		operation.ToolCallIDs = append(operation.ToolCallIDs, call.ID)
		toolCallIDs = append(toolCallIDs, call.ID)
	}

	r.touchTurnLocked(sessionValue, turn)
	r.recordTurnEventLocked(
		&effects,
		sessionValue,
		turn,
		"",
		RuntimeEventModelOperationFinished,
		operation.ID,
		"",
		"",
		"",
		ModelOperationFinishedEventData{
			State:                  operation.State,
			Usable:                 result.Usable,
			Error:                  cloneOperationError(result.Error),
			ResponseText:           result.Text,
			ResponseThinking:       result.Thinking,
			AssistantMessageID:     assistantMessageID,
			AssistantMessageStatus: assistantMessageStatus,
			ToolCallIDs:            toolCallIDs,
		},
	)

	if turn.Controls.CancellationRequested {
		r.markTurnTerminalLocked(
			sessionValue,
			turn,
			"",
			TurnOutcome{
				Kind:    TurnOutcomeCancelled,
				Code:    string(TurnStateCancelled),
				Message: "turn cancellation was requested",
			},
			&effects,
		)
	} else {
		r.advanceDriverLocked(
			sessionValue,
			turn,
			"",
			DriverEvent{
				Kind:              DriverEventModelFinished,
				OperationID:       operation.ID,
				ModelUsable:       result.Usable,
				ModelHasToolCalls: len(result.ToolCalls) != 0,
			},
			&effects,
		)
	}

	r.checkpointLocked(&effects, RuntimeEventModelOperationFinished, sessionValue, turn)
	r.mu.Unlock()
	_ = r.flushEffects(ctx, effects)
}

func (r *Runtime) appendModelStream(
	ctx context.Context,
	sessionID SessionID,
	turnID TurnID,
	operationID ModelOperationID,
	value string,
	thinking bool,
) {
	if value == "" {
		return
	}

	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return
	}

	sessionValue, turn, err := r.sessionAndTurnLocked(sessionID, turnID)
	if err != nil {
		r.mu.Unlock()
		return
	}

	operation := findModelOperation(turn, operationID)
	if operation == nil ||
		(operation.State != ModelOperationStatePreparing &&
			operation.State != ModelOperationStateRunning) ||
		turn.Controls.CancellationRequested {
		r.mu.Unlock()
		return
	}

	var offset uint64
	if thinking {
		offset = uint64(len(operation.StreamedThinking))
		operation.StreamedThinking += value
	} else {
		offset = uint64(len(operation.StreamedText))
		operation.StreamedText += value
	}
	r.touchTurnLocked(sessionValue, turn)

	effects := runtimeEffects{}
	r.recordTurnEventLocked(
		&effects,
		sessionValue,
		turn,
		"",
		RuntimeEventModelOutputAppended,
		operationID,
		"",
		"",
		"",
		ModelOutputAppendedEventData{
			Thinking:   thinking,
			Text:       value,
			ByteOffset: offset,
		},
	)
	if r.shouldCheckpointStreamLocked(operationID) {
		r.checkpointLocked(&effects, RuntimeEventModelOutputAppended, sessionValue, turn)
	}
	r.mu.Unlock()
	_ = r.flushEffects(ctx, effects)
}

func (r *Runtime) registerToolCallLocked(
	sessionValue *Session,
	turn *Turn,
	operation *ModelOperation,
	proposal ToolCallProposal,
	effects *runtimeEffects,
) ToolCall {
	callID := proposal.ID
	if callID == "" || findToolCall(turn, callID) != nil {
		callID = ToolCallID(r.newID())
	}

	call := ToolCall{
		ID:                callID,
		OriginOperationID: operation.ID,
		Source:            ToolCallSourceModel,
		ProviderCallID:    proposal.ProviderCallID,
		Name:              proposal.Name,
		ChoiceID:          proposal.ChoiceID,
		DisplayName:       proposal.DisplayName,
		Description:       proposal.Description,
		Type:              proposal.Type,
		Arguments:         proposal.Arguments.Clone(),
		Binding:           jsonutil.CloneJSONInValue(proposal.Binding),
		Required:          proposal.Required,
		ProviderManaged:   proposal.ProviderManaged,
		Automatic:         proposal.Automatic,
		State:             ToolCallStatePending,
	}

	if call.ProviderManaged || !call.Required {
		call.State = ToolCallStateObserved
	}
	if call.Binding.Kind == ToolBindingKindUnresolved && call.Required {
		call.State = ToolCallStateFailed
		call.LastFailure = proposal.Error
		if call.LastFailure == "" {
			call.LastFailure = "model tool call could not be resolved to an execution binding"
		}
	}

	turn.ToolCalls = append(turn.ToolCalls, call)
	r.recordTurnEventLocked(
		effects,
		sessionValue,
		turn,
		"",
		RuntimeEventToolCallProposed,
		operation.ID,
		call.ID,
		"",
		"",
		call,
	)
	return call
}

func (r *Runtime) dispatchToolEvaluation(ctx context.Context, work runtimeWork) {
	evaluationCtx, cancel := context.WithCancel(ctx)
	defer cancel()

	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return
	}

	sessionValue, turn, err := r.sessionAndTurnLocked(work.SessionID, work.TurnID)
	if err != nil {
		r.mu.Unlock()
		return
	}

	call := findToolCall(turn, work.ToolCallID)
	if call == nil ||
		call.State != ToolCallStateEvaluationQueued ||
		turn.Controls.CancellationRequested ||
		turn.State.Terminal() {
		r.mu.Unlock()
		return
	}

	if turn.Controls.Paused ||
		hasPendingRecoveryReview(turn) ||
		(work.Automatic &&
			automationHoldApplies(turn.Controls.AutomaticTools, call.OriginOperationID)) {
		changed := r.releaseQueuedToolWorkLocked(sessionValue, turn, call)
		effects := runtimeEffects{}
		if changed {
			if !turn.Controls.Paused && !hasPendingRecoveryReview(turn) {
				r.advanceDriverLocked(
					sessionValue,
					turn,
					"",
					DriverEvent{Kind: DriverEventControlsChanged},
					&effects,
				)
			}
			r.checkpointLocked(&effects, RuntimeEventTurnStateChanged, sessionValue, turn)
		}
		r.mu.Unlock()
		_ = r.flushEffects(evaluationCtx, effects)
		return
	}

	call.State = ToolCallStateEvaluating
	r.cancels[toolEvaluationCancelKey(turn.ID, call.ID)] = cancel
	r.touchTurnLocked(sessionValue, turn)

	request := ToolExecutionRequest{
		SessionID:      sessionValue.ID,
		TurnID:         turn.ID,
		ToolCall:       jsonutil.CloneJSONInValue(*call),
		SkillSessionID: turn.SkillState.ID,
		Authorization:  call.Authorization.Clone(),
	}

	effects := runtimeEffects{}
	r.recordTurnEventLocked(
		&effects,
		sessionValue,
		turn,
		"",
		RuntimeEventToolEvaluationStarted,
		call.OriginOperationID,
		call.ID,
		"",
		"",
		ToolEvaluationStartedEventData{Automatic: work.Automatic},
	)
	r.checkpointLocked(&effects, RuntimeEventToolEvaluationStarted, sessionValue, turn)
	r.mu.Unlock()
	_ = r.flushEffects(evaluationCtx, effects)

	evaluation, evaluationErr := r.deps.Tools.EvaluateTool(evaluationCtx, request)

	r.mu.Lock()
	sessionValue, turn, err = r.sessionAndTurnLocked(work.SessionID, work.TurnID)
	if err != nil {
		r.mu.Unlock()
		return
	}

	call = findToolCall(turn, work.ToolCallID)
	if call == nil {
		r.mu.Unlock()
		return
	}

	delete(r.cancels, toolEvaluationCancelKey(turn.ID, call.ID))
	if call.State != ToolCallStateEvaluating {
		r.mu.Unlock()
		return
	}

	effects = runtimeEffects{}
	if evaluationErr != nil {
		call.State = ToolCallStateFailed
		call.LastFailure = evaluationErr.Error()
		removeRequestedCall(turn, call.ID)
		r.touchTurnLocked(sessionValue, turn)

		r.recordTurnEventLocked(
			&effects,
			sessionValue,
			turn,
			"",
			RuntimeEventToolCallFailed,
			call.OriginOperationID,
			call.ID,
			"",
			"",
			ToolCallFailedEventData{Error: evaluationErr.Error()},
		)
		if call.Required {
			r.advanceDriverLocked(
				sessionValue,
				turn,
				"",
				DriverEvent{
					Kind:        DriverEventToolSettled,
					OperationID: call.OriginOperationID,
					ToolCallID:  call.ID,
				},
				&effects,
			)
		}
		r.checkpointLocked(&effects, RuntimeEventToolCallFailed, sessionValue, turn)
		r.mu.Unlock()
		_ = r.flushEffects(evaluationCtx, effects)
		return
	}

	advance := false
	switch evaluation.Decision {
	case ToolEvaluationWait:
		if evaluation.Wait == nil {
			call.State = ToolCallStateFailed
			call.LastFailure = "tool evaluator required a wait without wait details"
			r.touchTurnLocked(sessionValue, turn)
			r.recordTurnEventLocked(
				&effects,
				sessionValue,
				turn,
				"",
				RuntimeEventToolCallFailed,
				call.OriginOperationID,
				call.ID,
				"",
				"",
				ToolCallFailedEventData{Error: call.LastFailure},
			)
			advance = true
			break
		}

		wait := Wait{
			ID:                 WaitID(r.newID()),
			Kind:               evaluation.Wait.Kind,
			Status:             WaitStatusPending,
			OperationID:        call.OriginOperationID,
			ToolCallID:         call.ID,
			Summary:            evaluation.Wait.Summary.Clone(),
			InputSchema:        evaluation.Wait.InputSchema.Clone(),
			AllowedResolutions: append([]WaitResolution(nil), evaluation.Wait.AllowedResolutions...),
			CreatedAt:          r.now(),
			UpdatedAt:          r.now(),
			ExpiresAt:          cloneTime(evaluation.Wait.ExpiresAt),
		}
		call.State = ToolCallStateWaiting
		call.WaitID = wait.ID
		turn.Waits = append(turn.Waits, wait)
		if !turn.Controls.Paused {
			turn.State = TurnStateWaiting
		}
		r.waitReferences[wait.ID] = waitReference{ExecutorReference: evaluation.Wait.ExecutorReference}
		r.touchTurnLocked(sessionValue, turn)

		r.recordTurnEventLocked(
			&effects,
			sessionValue,
			turn,
			"",
			RuntimeEventWaitRequested,
			wait.OperationID,
			call.ID,
			"",
			wait.ID,
			wait,
		)
		r.scheduleWaitExpiryLocked(&effects, sessionValue.ID, turn.ID, wait)

	case ToolEvaluationDenied:
		result := ToolExecutionResult{
			HasResult: true,
			Kind:      ToolResultKindError,
			Text:      evaluation.Reason,
			Error:     evaluation.Reason,
		}
		if evaluation.Result != nil {
			result = *evaluation.Result
		}
		r.recordExecutionResultLocked(sessionValue, turn, call, ToolAttemptID(""), result, &effects)
		r.advanceDriverLocked(
			sessionValue,
			turn,
			"",
			DriverEvent{
				Kind:        DriverEventToolSettled,
				OperationID: call.OriginOperationID,
				ToolCallID:  call.ID,
			},
			&effects,
		)

	case ToolEvaluationAllowed:
		call.Authorization = jsonutil.CloneRaw(evaluation.Authorization)
		call.State = ToolCallStateReady
		r.touchTurnLocked(sessionValue, turn)
		if call.Required {
			advance = true
		} else {
			r.queueAppToolExecutionLocked(sessionValue, turn, call, &effects)
		}

	default:
		call.State = ToolCallStateFailed
		call.LastFailure = "tool evaluator returned an unsupported decision"
		r.touchTurnLocked(sessionValue, turn)
		r.recordTurnEventLocked(
			&effects,
			sessionValue,
			turn,
			"",
			RuntimeEventToolCallFailed,
			call.OriginOperationID,
			call.ID,
			"",
			"",
			ToolCallFailedEventData{Error: call.LastFailure},
		)
		advance = true
	}

	if advance && call.Required {
		r.advanceDriverLocked(
			sessionValue,
			turn,
			"",
			DriverEvent{
				Kind:        DriverEventToolSettled,
				OperationID: call.OriginOperationID,
				ToolCallID:  call.ID,
			},
			&effects,
		)
	}

	r.checkpointLocked(&effects, RuntimeEventToolEvaluationStarted, sessionValue, turn)
	r.mu.Unlock()
	_ = r.flushEffects(evaluationCtx, effects)
}

func (r *Runtime) dispatchToolExecution(ctx context.Context, work runtimeWork) {
	executionCtx, cancel := context.WithCancel(ctx)
	defer cancel()

	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return
	}

	sessionValue, turn, err := r.sessionAndTurnLocked(work.SessionID, work.TurnID)
	if err != nil {
		r.mu.Unlock()
		return
	}

	call := findToolCall(turn, work.ToolCallID)
	if call == nil || call.State != ToolCallStateExecutionQueued {
		r.mu.Unlock()
		return
	}
	if turn.Controls.CancellationRequested || turn.State.Terminal() {
		r.mu.Unlock()
		return
	}
	if turn.Controls.Paused ||
		hasPendingRecoveryReview(turn) ||
		(work.Automatic &&
			automationHoldApplies(turn.Controls.AutomaticTools, call.OriginOperationID)) {
		changed := r.releaseQueuedToolWorkLocked(sessionValue, turn, call)
		effects := runtimeEffects{}
		if changed {
			if !turn.Controls.Paused && !hasPendingRecoveryReview(turn) {
				r.advanceDriverLocked(
					sessionValue,
					turn,
					"",
					DriverEvent{Kind: DriverEventControlsChanged},
					&effects,
				)
			}
			r.checkpointLocked(&effects, RuntimeEventTurnStateChanged, sessionValue, turn)
		}
		r.mu.Unlock()
		_ = r.flushEffects(executionCtx, effects)
		return
	}

	if turn.Limits.MaxToolAttempts > 0 && turn.Usage.ToolAttempts >= turn.Limits.MaxToolAttempts {
		r.mu.Unlock()
		r.failToolWithoutResult(ctx, work, "turn tool-attempt limit reached")
		return
	}

	attempt := ToolAttempt{
		ID:        ToolAttemptID(r.newID()),
		CallID:    call.ID,
		State:     ToolAttemptStateRunning,
		Automatic: work.Automatic,
		StartedAt: r.now(),
	}
	call.Attempts = append(call.Attempts, attempt)
	call.State = ToolCallStateRunning
	removeRequestedCall(turn, call.ID)
	turn.Usage.ToolAttempts++
	r.cancels[toolExecutionCancelKey(turn.ID, attempt.ID)] = cancel
	r.touchTurnLocked(sessionValue, turn)

	request := ToolExecutionRequest{
		SessionID:      sessionValue.ID,
		TurnID:         turn.ID,
		ToolCall:       jsonutil.CloneJSONInValue(*call),
		Attempt:        jsonutil.CloneJSONInValue(attempt),
		SkillSessionID: turn.SkillState.ID,
		Authorization:  jsonutil.CloneRaw(call.Authorization),
	}

	effects := runtimeEffects{}
	r.recordTurnEventLocked(
		&effects,
		sessionValue,
		turn,
		"",
		RuntimeEventToolAttemptStarted,
		call.OriginOperationID,
		call.ID,
		attempt.ID,
		"",
		attempt,
	)
	r.checkpointLocked(&effects, RuntimeEventToolAttemptStarted, sessionValue, turn)
	r.mu.Unlock()
	_ = r.flushEffects(executionCtx, effects)

	result, executionErr := r.deps.Tools.ExecuteTool(executionCtx, request)

	r.mu.Lock()
	sessionValue, turn, err = r.sessionAndTurnLocked(work.SessionID, work.TurnID)
	if err != nil {
		r.mu.Unlock()
		return
	}

	call = findToolCall(turn, work.ToolCallID)
	if call == nil {
		r.mu.Unlock()
		return
	}

	attemptRecord := findToolAttempt(call, attempt.ID)
	delete(r.cancels, toolExecutionCancelKey(turn.ID, attempt.ID))
	if attemptRecord == nil || attemptRecord.State != ToolAttemptStateRunning {
		r.mu.Unlock()
		return
	}

	effects = runtimeEffects{}
	switch {
	case executionErr != nil && !result.HasResult:
		if turn.Controls.CancellationRequested ||
			errors.Is(executionErr, context.Canceled) ||
			errors.Is(executionErr, context.DeadlineExceeded) {
			attemptRecord.State = ToolAttemptStateUncertain
			attemptRecord.Uncertain = true
		} else {
			attemptRecord.State = ToolAttemptStateFailed
		}
		attemptRecord.Error = executionErr.Error()
		attemptRecord.FinishedAt = r.now()
		call.State = ToolCallStateFailed
		call.LastFailure = executionErr.Error()
		call.Authorization = nil
		removeRequestedCall(turn, call.ID)
		r.touchTurnLocked(sessionValue, turn)

		r.recordTurnEventLocked(
			&effects,
			sessionValue,
			turn,
			"",
			RuntimeEventToolCallFailed,
			call.OriginOperationID,
			call.ID,
			attempt.ID,
			"",
			ToolCallFailedEventData{Error: executionErr.Error()},
		)

	default:
		if executionErr != nil && result.Error == "" {
			result.Error = executionErr.Error()
		}
		attemptRecord.State = ToolAttemptStateCompleted
		attemptRecord.FinishedAt = r.now()
		r.recordExecutionResultLocked(sessionValue, turn, call, attempt.ID, result, &effects)
	}

	if turn.Controls.CancellationRequested {
		r.markTurnTerminalLocked(
			sessionValue,
			turn,
			"",
			TurnOutcome{
				Kind:    TurnOutcomeCancelled,
				Code:    string(TurnStateCancelled),
				Message: "turn cancellation was requested",
			},
			&effects,
		)
	} else if call.Required {
		r.advanceDriverLocked(
			sessionValue,
			turn,
			"",
			DriverEvent{
				Kind:        DriverEventToolSettled,
				OperationID: call.OriginOperationID,
				ToolCallID:  call.ID,
			},
			&effects,
		)
	}

	r.checkpointLocked(&effects, RuntimeEventToolResultRecorded, sessionValue, turn)
	r.mu.Unlock()
	_ = r.flushEffects(executionCtx, effects)
}

func (r *Runtime) dispatchWaitResolution(ctx context.Context, work runtimeWork) {
	resolutionCtx, cancel := context.WithCancel(ctx)
	defer cancel()

	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return
	}

	sessionValue, turn, err := r.sessionAndTurnLocked(work.SessionID, work.TurnID)
	if err != nil {
		r.mu.Unlock()
		return
	}

	wait := findWait(turn, work.WaitID)
	if wait == nil || wait.Status != WaitStatusResolving {
		r.mu.Unlock()
		return
	}

	call := findToolCall(turn, wait.ToolCallID)
	reference, found := r.waitReferences[wait.ID]
	if call == nil || !found {
		r.mu.Unlock()
		r.markWaitInvalid(ctx, work)
		return
	}
	if turn.Controls.CancellationRequested || turn.State.Terminal() {
		r.mu.Unlock()
		return
	}

	request := ToolWaitResolutionRequest{
		SessionID:         sessionValue.ID,
		TurnID:            turn.ID,
		Wait:              jsonutil.CloneJSONInValue(*wait),
		ToolCall:          jsonutil.CloneJSONInValue(*call),
		Resolution:        work.Resolution,
		Input:             work.Input.Clone(),
		ExecutorReference: reference.ExecutorReference,
	}
	r.cancels[waitResolutionCancelKey(turn.ID, wait.ID)] = cancel
	r.mu.Unlock()

	resolution, resolutionErr := r.deps.Tools.ResolveToolWait(resolutionCtx, request)

	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return
	}
	sessionValue, turn, err = r.sessionAndTurnLocked(work.SessionID, work.TurnID)
	if err != nil {
		r.mu.Unlock()
		return
	}

	delete(r.cancels, waitResolutionCancelKey(turn.ID, work.WaitID))
	wait = findWait(turn, work.WaitID)
	if wait == nil || wait.Status != WaitStatusResolving {
		r.mu.Unlock()
		return
	}

	call = findToolCall(turn, wait.ToolCallID)
	if call == nil {
		wait.Status = WaitStatusInvalid
		wait.Error = "waiting request no longer has an owning tool call"
		wait.UpdatedAt = r.now()
		r.clearWaitReferenceLocked(wait.ID)

		effects := runtimeEffects{}
		r.recordTurnEventLocked(
			&effects,
			sessionValue,
			turn,
			"",
			RuntimeEventWaitResolved,
			wait.OperationID,
			wait.ToolCallID,
			"",
			wait.ID,
			wait,
		)
		r.markTurnTerminalLocked(
			sessionValue,
			turn,
			"",
			TurnOutcome{
				Kind:    TurnOutcomeFailed,
				Code:    waitOwnerMissingStr,
				Message: "waiting request no longer has an owning tool call",
			},
			&effects,
		)
		r.checkpointLocked(&effects, RuntimeEventTurnFailed, sessionValue, turn)
		r.mu.Unlock()
		_ = r.flushEffects(resolutionCtx, effects)
		return
	}

	effects := runtimeEffects{}
	if resolutionErr != nil {
		wait.Status = WaitStatusPending
		wait.Error = resolutionErr.Error()
		wait.UpdatedAt = r.now()
		r.touchTurnLocked(sessionValue, turn)

		r.recordTurnEventLocked(
			&effects,
			sessionValue,
			turn,
			"",
			RuntimeEventWaitRequested,
			wait.OperationID,
			wait.ToolCallID,
			"",
			wait.ID,
			wait,
		)
		r.checkpointLocked(&effects, RuntimeEventWaitRequested, sessionValue, turn)
		r.mu.Unlock()
		_ = r.flushEffects(resolutionCtx, effects)
		return
	}

	wait.Status = WaitStatusResolved
	wait.Error = ""
	wait.UpdatedAt = r.now()
	r.clearWaitReferenceLocked(wait.ID)
	call.WaitID = ""

	switch resolution.Status {
	case ToolWaitResolutionApproved:
		call.Authorization = jsonutil.CloneRaw(resolution.Authorization)
		call.State = ToolCallStateReady
		if !call.Required {
			r.queueAppToolExecutionLocked(sessionValue, turn, call, &effects)
		}

	case ToolWaitResolutionDenied:
		result := ToolExecutionResult{
			HasResult: true,
			Kind:      ToolResultKindError,
			Text:      "tool execution was denied",
			Error:     "tool execution was denied",
		}
		if resolution.Result != nil {
			result = *resolution.Result
		}
		r.recordExecutionResultLocked(sessionValue, turn, call, "", result, &effects)

	default:
		call.State = ToolCallStateFailed
		call.LastFailure = "wait resolver returned an unsupported resolution state"
	}

	r.touchTurnLocked(sessionValue, turn)
	r.recordTurnEventLocked(
		&effects,
		sessionValue,
		turn,
		"",
		RuntimeEventWaitResolved,
		wait.OperationID,
		call.ID,
		"",
		wait.ID,
		wait,
	)

	if call.Required {
		r.advanceDriverLocked(
			sessionValue,
			turn,
			"",
			DriverEvent{
				Kind:        DriverEventToolWaitResolved,
				OperationID: call.OriginOperationID,
				ToolCallID:  call.ID,
			},
			&effects,
		)
	}
	r.checkpointLocked(&effects, RuntimeEventWaitResolved, sessionValue, turn)
	r.mu.Unlock()
	_ = r.flushEffects(resolutionCtx, effects)
}

func (r *Runtime) dispatchWaitExpiry(ctx context.Context, work runtimeWork) {
	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return
	}

	_, turn, err := r.sessionAndTurnLocked(work.SessionID, work.TurnID)
	if err != nil {
		r.mu.Unlock()
		return
	}

	wait := findWait(turn, work.WaitID)
	if wait == nil ||
		(wait.Status != WaitStatusPending && wait.Status != WaitStatusResolving) ||
		wait.ExpiresAt == nil ||
		r.waitExpiryGenerations[wait.ID] != work.WaitExpiryGeneration {
		r.mu.Unlock()
		return
	}

	if r.waitExpirers == nil {
		r.waitExpirers = make(map[WaitID]context.CancelFunc)
	}
	if _, found := r.waitExpirers[wait.ID]; found {
		r.mu.Unlock()
		return
	}

	expiryCtx, cancel := context.WithCancel(r.lifecycleCtx)
	r.waitExpirers[wait.ID] = cancel
	deadline := wait.ExpiresAt.UTC()
	r.mu.Unlock()

	delay := deadline.Sub(r.now())
	if delay > 0 {
		timer := time.NewTimer(delay)
		defer timer.Stop()

		select {
		case <-expiryCtx.Done():
			return
		case <-timer.C:
		}
	}

	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return
	}

	var sessionValue *Session
	sessionValue, turn, err = r.sessionAndTurnLocked(work.SessionID, work.TurnID)
	if err != nil {
		r.mu.Unlock()
		return
	}

	wait = findWait(turn, work.WaitID)
	if wait == nil ||
		(wait.Status != WaitStatusPending && wait.Status != WaitStatusResolving) ||
		wait.ExpiresAt == nil ||
		r.waitExpiryGenerations[wait.ID] != work.WaitExpiryGeneration {
		r.mu.Unlock()
		return
	}

	expiryMessage := "waiting request expired before a resolution was received"
	wait.Status = WaitStatusExpired
	wait.Error = expiryMessage
	wait.UpdatedAt = r.now()

	effects := runtimeEffects{}
	releaseDispatchCancel(r.cancels, waitResolutionCancelKey(turn.ID, wait.ID), &effects)
	r.clearWaitReferenceLocked(wait.ID)

	r.recordTurnEventLocked(
		&effects,
		sessionValue,
		turn,
		"",
		RuntimeEventWaitExpired,
		wait.OperationID,
		wait.ToolCallID,
		"",
		wait.ID,
		wait,
	)

	call := findToolCall(turn, wait.ToolCallID)
	switch {
	case wait.Kind == WaitKindRecovery:
		r.markTurnTerminalLocked(
			sessionValue,
			turn,
			"",
			TurnOutcome{
				Kind:    TurnOutcomeFailed,
				Code:    "recovery_wait_expired",
				Message: expiryMessage,
			},
			&effects,
		)

	case call == nil:
		r.markTurnTerminalLocked(
			sessionValue,
			turn,
			"",
			TurnOutcome{
				Kind:    TurnOutcomeFailed,
				Code:    waitOwnerMissingStr,
				Message: "waiting request expired without an owning tool call",
			},
			&effects,
		)

	default:
		call.WaitID = ""
		r.recordExecutionResultLocked(
			sessionValue,
			turn,
			call,
			"",
			ToolExecutionResult{
				HasResult: true,
				Kind:      ToolResultKindError,
				Text:      expiryMessage,
				Error:     expiryMessage,
			},
			&effects,
		)
		if call.Required {
			r.advanceDriverLocked(
				sessionValue,
				turn,
				"",
				DriverEvent{
					Kind:        DriverEventToolSettled,
					OperationID: call.OriginOperationID,
					ToolCallID:  call.ID,
				},
				&effects,
			)
		}
	}

	r.checkpointLocked(&effects, RuntimeEventWaitExpired, sessionValue, turn)
	r.mu.Unlock()
	_ = r.flushEffects(ctx, effects)
}

func (r *Runtime) markWaitInvalid(ctx context.Context, work runtimeWork) {
	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return
	}

	sessionValue, turn, err := r.sessionAndTurnLocked(work.SessionID, work.TurnID)
	if err != nil {
		r.mu.Unlock()
		return
	}

	wait := findWait(turn, work.WaitID)
	if wait == nil {
		r.mu.Unlock()
		return
	}

	wait.Status = WaitStatusInvalid
	wait.Error = "wait cannot be resolved after recovery because executor state is unavailable"
	wait.UpdatedAt = r.now()
	r.clearWaitReferenceLocked(wait.ID)

	effects := runtimeEffects{}
	r.recordTurnEventLocked(
		&effects,
		sessionValue,
		turn,
		"",
		RuntimeEventWaitResolved,
		wait.OperationID,
		wait.ToolCallID,
		"",
		wait.ID,
		wait,
	)

	call := findToolCall(turn, wait.ToolCallID)
	if call == nil {
		r.markTurnTerminalLocked(
			sessionValue,
			turn,
			"",
			TurnOutcome{
				Kind:    TurnOutcomeFailed,
				Code:    waitOwnerMissingStr,
				Message: "wait executor state was lost and the owning tool call no longer exists",
			},
			&effects,
		)
		r.checkpointLocked(&effects, RuntimeEventTurnFailed, sessionValue, turn)
		r.mu.Unlock()
		_ = r.flushEffects(ctx, effects)
		return
	}

	call.WaitID = ""
	call.Authorization = nil
	call.State = ToolCallStateFailed
	call.LastFailure = "wait cannot be resolved because executor state is unavailable"
	removeRequestedCall(turn, call.ID)
	r.touchTurnLocked(sessionValue, turn)

	r.recordTurnEventLocked(
		&effects,
		sessionValue,
		turn,
		"",
		RuntimeEventToolCallFailed,
		call.OriginOperationID,
		call.ID,
		"",
		wait.ID,
		ToolCallFailedEventData{Error: call.LastFailure},
	)
	if call.Required {
		r.advanceDriverLocked(
			sessionValue,
			turn,
			"",
			DriverEvent{
				Kind:        DriverEventToolSettled,
				OperationID: call.OriginOperationID,
				ToolCallID:  call.ID,
			},
			&effects,
		)
	}
	r.checkpointLocked(&effects, RuntimeEventToolCallFailed, sessionValue, turn)
	r.mu.Unlock()
	_ = r.flushEffects(ctx, effects)
}

func (r *Runtime) failToolWithoutResult(ctx context.Context, work runtimeWork, message string) {
	r.mu.Lock()

	sessionValue, turn, err := r.sessionAndTurnLocked(work.SessionID, work.TurnID)
	if err != nil {
		r.mu.Unlock()
		return
	}

	call := findToolCall(turn, work.ToolCallID)
	if call == nil {
		r.mu.Unlock()
		return
	}

	call.State = ToolCallStateFailed
	call.LastFailure = message
	r.touchTurnLocked(sessionValue, turn)

	effects := runtimeEffects{}
	r.recordTurnEventLocked(
		&effects,
		sessionValue,
		turn,
		"",
		RuntimeEventToolCallFailed,
		call.OriginOperationID,
		call.ID,
		"",
		"",
		ToolCallFailedEventData{Error: message},
	)
	if call.Required {
		r.advanceDriverLocked(
			sessionValue,
			turn,
			"",
			DriverEvent{
				Kind:        DriverEventToolSettled,
				OperationID: call.OriginOperationID,
				ToolCallID:  call.ID,
			},
			&effects,
		)
	}
	r.checkpointLocked(&effects, RuntimeEventToolCallFailed, sessionValue, turn)
	r.mu.Unlock()
	_ = r.flushEffects(ctx, effects)
}

func (r *Runtime) recordExecutionResultLocked(
	sessionValue *Session,
	turn *Turn,
	call *ToolCall,
	attemptID ToolAttemptID,
	result ToolExecutionResult,
	effects *runtimeEffects,
) {
	if !result.HasResult {
		call.State = ToolCallStateFailed
		call.LastFailure = result.Error
		if call.LastFailure == "" {
			call.LastFailure = "tool execution ended without a usable result"
		}
		r.touchTurnLocked(sessionValue, turn)
		r.recordTurnEventLocked(
			effects,
			sessionValue,
			turn,
			"",
			RuntimeEventToolCallFailed,
			call.OriginOperationID,
			call.ID,
			attemptID,
			"",
			ToolCallFailedEventData{Error: call.LastFailure},
		)
		return
	}

	kind := result.Kind
	if kind == "" {
		if result.Error != "" {
			kind = ToolResultKindError
		} else {
			kind = ToolResultKindSuccess
		}
	}

	toolResult := ToolResult{
		ID:             ToolResultID(r.newID()),
		AttemptID:      attemptID,
		CallID:         call.ID,
		ProviderCallID: call.ProviderCallID,
		Name:           call.Name,
		ChoiceID:       call.ChoiceID,
		Type:           call.Type,
		Kind:           kind,
		Text:           result.Text,
		Contents:       jsonutil.CloneJSONInValue(result.Contents),
		Structured:     result.Structured.Clone(),
		App:            result.App.Clone(),
		Error:          result.Error,
		CreatedAt:      r.now(),
	}

	if result.AppRoute != nil {
		r.recordAppInstanceLocked(sessionValue, turn, call, &toolResult, result.AppRoute, effects)
	}

	if result.SkillSessionActiveKnown {
		turn.SkillState.Active = filterReferences(result.SkillSessionActive, turn.SkillState.Enabled)
	}

	selectToolResult(call, toolResult)
	call.State = ToolCallStateResolved
	call.LastFailure = ""
	call.Authorization = nil
	removeRequestedCall(turn, call.ID)
	r.touchTurnLocked(sessionValue, turn)

	r.recordTurnEventLocked(
		effects,
		sessionValue,
		turn,
		"",
		RuntimeEventToolResultRecorded,
		call.OriginOperationID,
		call.ID,
		attemptID,
		"",
		toolResult,
	)
}

func (r *Runtime) dispatchSkillClose(ctx context.Context, work runtimeWork) {
	if work.SkillID == "" {
		return
	}
	r.closeSkillSession(ctx, work.SkillID, work.SessionID, work.TurnID)
}

func (r *Runtime) closeSkillSession(
	ctx context.Context,
	skillID string,
	sessionID SessionID,
	turnID TurnID,
) {
	closeCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), skillSessionCloseTimeout)
	defer cancel()

	var closeErr error
	backgroundutil.RunSafely(
		"BaseSession Skill-session cleanup",
		func() {
			closeErr = r.deps.Skills.CloseSkillSession(closeCtx, skillID)
		},
		func(failure backgroundutil.PanicFailureError) {
			closeErr = failure
		},
	)
	if closeErr != nil {
		r.reportDiagnostic(ctx, RuntimeDiagnostic{
			SessionID: sessionID,
			TurnID:    turnID,
			Operation: "close skill session",
			Message:   "skill session close failed",
			Cause:     closeErr.Error(),
			At:        r.now(),
		})
	}
}

func findModelOperation(turn *Turn, id ModelOperationID) *ModelOperation {
	for index := range turn.ModelOperations {
		if turn.ModelOperations[index].ID == id {
			return &turn.ModelOperations[index]
		}
	}
	return nil
}

func findToolAttempt(call *ToolCall, id ToolAttemptID) *ToolAttempt {
	for index := range call.Attempts {
		if call.Attempts[index].ID == id {
			return &call.Attempts[index]
		}
	}
	return nil
}

func cloneOperationError(value *OperationError) *OperationError {
	if value == nil {
		return nil
	}
	copyValue := *value
	return &copyValue
}

func cloneInferenceUsage(value *inferenceSpec.Usage) *inferenceSpec.Usage {
	if value == nil {
		return nil
	}
	copyValue := *value
	return &copyValue
}

func cloneTime(value *time.Time) *time.Time {
	if value == nil {
		return nil
	}
	copyValue := *value
	return &copyValue
}

func canonicalModelOutput(finalValue, streamedValue string, preferStreamed bool) string {
	if streamedValue == "" {
		return finalValue
	}
	if finalValue == "" {
		return streamedValue
	}
	if strings.HasPrefix(finalValue, streamedValue) {
		return finalValue
	}
	if strings.HasPrefix(streamedValue, finalValue) {
		return streamedValue
	}
	if preferStreamed {
		return streamedValue
	}
	return finalValue
}

func isContextCancellationError(value *OperationError) bool {
	if value == nil {
		return true
	}
	text := strings.ToLower(value.Code + "\n" + value.Message)
	return strings.Contains(text, "context canceled") ||
		strings.Contains(text, "context cancelled") ||
		strings.Contains(text, "request canceled") ||
		strings.Contains(text, "request cancelled") ||
		strings.Contains(text, "operation cancelled") ||
		strings.Contains(text, "operation canceled")
}

func modelCancelKey(turnID TurnID, operationID ModelOperationID) string {
	return "model:" + string(turnID) + ":" + string(operationID)
}

func toolEvaluationCancelKey(turnID TurnID, callID ToolCallID) string {
	return "tool-evaluation:" + string(turnID) + ":" + string(callID)
}

func toolExecutionCancelKey(turnID TurnID, attemptID ToolAttemptID) string {
	return "tool-execution:" + string(turnID) + ":" + string(attemptID)
}

func waitResolutionCancelKey(turnID TurnID, waitID WaitID) string {
	return "wait-resolution:" + string(turnID) + ":" + string(waitID)
}
