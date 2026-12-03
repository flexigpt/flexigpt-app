package basesession

import (
	"context"
	"errors"
	"fmt"
)

type ModelOperationPreparationRequest struct {
	SessionID            SessionID
	TurnID               TurnID
	OperationID          ModelOperationID
	Defaults             SessionConfiguration
	History              []ConversationMessage
	Current              ConversationMessage
	ContinuationRevision Revision
}

func RequirePreparedOperation(value OperationPreparation) error {
	if value.State != PreparationStatePrepared || value.Private == nil {
		return fmt.Errorf("prepared operation %q is unavailable", value.Fingerprint)
	}
	return nil
}

type ModelOperationPreparer interface {
	PrepareModelOperation(
		ctx context.Context,
		request ModelOperationPreparationRequest,
	) (OperationPreparation, error)
}

type OperationPreparationFailureError struct {
	Code    string
	Message string
	Summary OperationResolutionSummary
	Cause   error
}

func (failure *OperationPreparationFailureError) Error() string {
	if failure == nil {
		return ""
	}
	if failure.Message != "" {
		return failure.Message
	}
	if failure.Cause != nil {
		return failure.Cause.Error()
	}
	return "model operation preparation failed"
}

func (failure *OperationPreparationFailureError) Unwrap() error {
	if failure == nil {
		return nil
	}
	return failure.Cause
}

type initialModelOperation struct {
	TurnID      TurnID
	OperationID ModelOperationID
	Current     ConversationMessage
	Prepared    OperationPreparation
}

func (r *Runtime) prepareInitialModelOperation(
	ctx context.Context,
	sessionID SessionID,
	turnID TurnID,
	operationID ModelOperationID,
	currentMessageID MessageID,
	defaults SessionConfiguration,
	messages []ConversationMessage,
	input UserInput,
	toolResults []ToolResult,
) (initialModelOperation, error) {
	messageCreatedAt := input.MessageCreatedAt
	if messageCreatedAt.IsZero() {
		messageCreatedAt = r.now()
	}
	current := ConversationMessage{
		ID:                   currentMessageID,
		CreatedAt:            messageCreatedAt,
		Role:                 MessageRoleUser,
		Status:               string(MessageStatusAccepted),
		Text:                 input.Text,
		Attachments:          cloneJSON(input.Attachments),
		AttachmentReferences: cloneJSON(input.AttachmentReferences),
		AppContext:           cloneJSON(input.AppContext),
		ToolResults:          cloneJSON(toolResults),
		Metadata:             cloneRaw(input.Metadata),
	}

	prospective := append(cloneConversationMessages(messages), current)
	history := selectHistory(prospective, current.ID, defaults.History)

	prepared, err := r.deps.Operations.PrepareModelOperation(
		ctx,
		ModelOperationPreparationRequest{
			SessionID:   sessionID,
			TurnID:      turnID,
			OperationID: operationID,
			Defaults:    cloneJSON(defaults),
			History:     cloneConversationMessages(history),
			Current:     cloneConversationMessage(current),
		},
	)
	if err != nil {
		return initialModelOperation{}, err
	}
	if prepared.State != PreparationStatePrepared || prepared.Private == nil {
		return initialModelOperation{}, errors.New(
			"operation preparer returned an unusable initial operation",
		)
	}

	return initialModelOperation{
		TurnID:      turnID,
		OperationID: operationID,
		Current:     current,
		Prepared:    prepared,
	}, nil
}

func (r *Runtime) prepareModelOperationForDispatch(
	ctx context.Context,
	work runtimeWork,
) (OperationPreparation, error) {
	r.mu.RLock()
	sessionValue, turn, err := r.sessionAndTurnLocked(work.SessionID, work.TurnID)
	if err != nil {
		r.mu.RUnlock()
		return OperationPreparation{}, err
	}

	operation := findModelOperation(turn, work.OperationID)
	if operation == nil || operation.State != ModelOperationStatePreparing {
		r.mu.RUnlock()
		return OperationPreparation{}, errStaleDispatch
	}
	if operation.Preparation.State == PreparationStatePrepared {
		prepared := cloneOperationPreparation(operation.Preparation)
		r.mu.RUnlock()
		if prepared.Private == nil {
			return OperationPreparation{}, &OperationPreparationFailureError{
				Code:    "prepared_operation_unavailable",
				Message: "the operation must be prepared again after recovery",
				Summary: prepared.Resolution,
			}
		}
		return prepared, nil
	}

	request := ModelOperationPreparationRequest{
		SessionID:            sessionValue.ID,
		TurnID:               turn.ID,
		OperationID:          operation.ID,
		Defaults:             cloneJSON(operation.Defaults),
		History:              cloneConversationMessages(operation.History),
		Current:              cloneConversationMessage(operation.Current),
		ContinuationRevision: operation.ContinuationRevision,
	}
	r.mu.RUnlock()

	prepared, prepareErr := r.deps.Operations.PrepareModelOperation(ctx, request)
	if prepareErr != nil {
		r.recordPreparationFailure(ctx, work, prepareErr)
		return OperationPreparation{}, prepareErr
	}
	if prepared.State != PreparationStatePrepared || prepared.Private == nil {
		invalid := errors.New("operation preparer returned an unusable prepared operation")
		r.recordPreparationFailure(ctx, work, invalid)
		return OperationPreparation{}, invalid
	}

	r.mu.Lock()
	sessionValue, turn, err = r.sessionAndTurnLocked(work.SessionID, work.TurnID)
	if err != nil {
		r.mu.Unlock()
		return OperationPreparation{}, err
	}

	operation = findModelOperation(turn, work.OperationID)
	if operation == nil ||
		operation.State != ModelOperationStatePreparing ||
		turn.Controls.CancellationRequested ||
		turn.State.Terminal() {
		r.mu.Unlock()
		return OperationPreparation{}, errStaleDispatch
	}

	operation.Preparation = prepared

	effectiveSkills := uniqueArtifactReferences(cloneJSON(prepared.EffectiveSkills))
	activeSkills := filterReferences(cloneJSON(prepared.ActiveSkills), effectiveSkills)

	allowListChanged := !artifactReferencesEqual(turn.SkillState.Enabled, effectiveSkills)
	if !allowListChanged {
		activeSkills = filterReferences(cloneJSON(turn.SkillState.Active), effectiveSkills)
	}
	if allowListChanged {
		turn.SkillState.Generation++
		turn.SkillState.EstablishedGeneration = 0
		turn.SkillState.Enabled = cloneJSON(effectiveSkills)
	}
	turn.SkillState.Active = cloneJSON(activeSkills)
	r.touchTurnLocked(sessionValue, turn)

	effects := runtimeEffects{}
	r.recordTurnEventLocked(
		&effects,
		sessionValue,
		turn,
		"",
		RuntimeEventModelOperationPrepared,
		operation.ID,
		"",
		"",
		"",
		ModelOperationPreparedEventData{
			Fingerprint: prepared.Fingerprint,
			Resolution:  cloneJSON(prepared.Resolution),
		},
	)
	r.checkpointLocked(&effects, RuntimeEventModelOperationPrepared, sessionValue, turn)
	r.mu.Unlock()
	r.flushEffects(ctx, effects)

	return cloneOperationPreparation(prepared), nil
}

func (r *Runtime) recordPreparationFailure(
	_ context.Context,
	work runtimeWork,
	cause error,
) {
	r.mu.Lock()
	defer r.mu.Unlock()

	sessionValue, turn, err := r.sessionAndTurnLocked(work.SessionID, work.TurnID)
	if err != nil {
		return
	}

	operation := findModelOperation(turn, work.OperationID)
	if operation == nil || operation.State != ModelOperationStatePreparing {
		return
	}

	if failure, ok := errors.AsType[*OperationPreparationFailureError](cause); ok {
		operation.Preparation = OperationPreparation{
			State:      PreparationStateFailed,
			Resolution: cloneJSON(failure.Summary),
		}
	} else {
		operation.Preparation = OperationPreparation{
			State: PreparationStateFailed,
			Resolution: OperationResolutionSummary{
				Version: 1,
				Diagnostics: []ResolutionDiagnostic{{
					Severity: DiagnosticSeverityError,
					Code:     "operation_preparation_failed",
					Message:  cause.Error(),
				}},
			},
		}
	}

	r.touchTurnLocked(sessionValue, turn)
}

func cloneOperationPreparation(value OperationPreparation) OperationPreparation {
	return OperationPreparation{
		State:           value.State,
		Fingerprint:     value.Fingerprint,
		PreparedAt:      value.PreparedAt,
		Resolution:      cloneJSON(value.Resolution),
		EffectiveSkills: cloneJSON(value.EffectiveSkills),
		ActiveSkills:    cloneJSON(value.ActiveSkills),
		Private:         value.Private,
	}
}
