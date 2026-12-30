package basesession

import (
	"context"
	"errors"
	"fmt"
	"reflect"
	"slices"

	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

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
	TurnID                  TurnID
	OperationID             ModelOperationID
	Defaults                SessionConfiguration
	History                 []ConversationMessage
	ExplicitHistory         bool
	Current                 ConversationMessage
	CapturedInvocation      *CapturedInvocation
	Prepared                OperationPreparation
	ReusesConversationInput bool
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
	input.MessageID = currentMessageID
	input.MessageCreatedAt = messageCreatedAt
	current := conversationMessageForUserInput(input, toolResults)

	prospective := append(cloneConversationMessages(messages), current)
	history := selectHistory(prospective, current.ID, defaults.History)

	prepared, err := r.deps.Operations.PrepareModelOperation(
		ctx,
		ModelOperationPreparationRequest{
			SessionID:   sessionID,
			TurnID:      turnID,
			OperationID: operationID,
			Defaults:    jsonutil.CloneJSONInValue(defaults),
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
		Defaults:    defaults,
		Current:     current,
		Prepared:    prepared,
	}, nil
}

func (r *Runtime) prepareExplicitInitialModelOperation(
	ctx context.Context,
	sessionID SessionID,
	turnID TurnID,
	operationID ModelOperationID,
	defaults SessionConfiguration,
	captured *CapturedInvocation,
	input ExternalTurnInput,
) (initialModelOperation, error) {
	current := input.Current
	if current.ID == "" {
		return initialModelOperation{}, errors.New(
			"external turn current interaction input has no message identity",
		)
	}

	prepared, err := r.deps.Operations.PrepareModelOperation(
		ctx,
		ModelOperationPreparationRequest{
			SessionID:          sessionID,
			TurnID:             turnID,
			OperationID:        operationID,
			Defaults:           defaults,
			History:            input.History,
			Current:            current,
			CapturedInvocation: captured,
		},
	)
	if err != nil {
		return initialModelOperation{}, err
	}
	if prepared.State != PreparationStatePrepared || prepared.Private == nil {
		return initialModelOperation{}, errors.New(
			"operation preparer returned an unusable external operation",
		)
	}

	return initialModelOperation{
		TurnID:             turnID,
		OperationID:        operationID,
		Defaults:           defaults,
		History:            input.History,
		ExplicitHistory:    true,
		Current:            current,
		CapturedInvocation: captured,
		Prepared:           prepared,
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
	var (
		replay                 *OperationPreparation
		reusePreparedOperation bool
	)
	if operation.Preparation.State == PreparationStatePrepared {
		prepared := cloneOperationPreparation(operation.Preparation)
		if prepared.Private != nil {
			r.mu.RUnlock()
			return prepared, nil
		}
		replay = &prepared
	} else if cached, found := r.preparedOperationReuses[work.OperationID]; found {
		value := cloneOperationPreparation(cached)
		replay = &value
		reusePreparedOperation = true
	}
	if replay == nil && operation.Preparation.State == PreparationStatePrepared {
		value := cloneOperationPreparation(operation.Preparation)
		replay = &value
	}

	request := ModelOperationPreparationRequest{
		SessionID:              sessionValue.ID,
		TurnID:                 turn.ID,
		OperationID:            operation.ID,
		Defaults:               jsonutil.CloneJSONInValue(operation.Defaults),
		History:                cloneConversationMessages(operation.History),
		Current:                cloneConversationMessage(operation.Current),
		ContinuationRevision:   operation.ContinuationRevision,
		CapturedInvocation:     operation.CapturedInvocation,
		Replay:                 replay,
		ReusePreparedOperation: reusePreparedOperation,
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
	if reusePreparedOperation {
		delete(r.preparedOperationReuses, work.OperationID)
	}

	operation.Preparation = prepared

	effectiveSkills := uniqueArtifactReferences(jsonutil.CloneJSONInValue(prepared.EffectiveSkills))
	activeSkills := filterReferences(jsonutil.CloneJSONInValue(prepared.ActiveSkills), effectiveSkills)

	allowListChanged := !artifactReferencesEqual(turn.SkillState.Enabled, effectiveSkills)
	activeSelectionChanged := false
	if count := len(turn.ModelOperations); count > 1 {
		previous := turn.ModelOperations[count-2].Defaults
		activeSelectionChanged =
			!reflect.DeepEqual(
				previous.ActiveSkills,
				operation.Defaults.ActiveSkills,
			) ||
				!reflect.DeepEqual(
					previous.CollectionPolicies.ActiveSkills,
					operation.Defaults.CollectionPolicies.ActiveSkills,
				)
	}
	if !allowListChanged && !activeSelectionChanged {
		activeSkills = filterReferences(jsonutil.CloneJSONInValue(turn.SkillState.Active), effectiveSkills)
	}
	if allowListChanged || activeSelectionChanged {
		turn.SkillState.Generation++
		turn.SkillState.EstablishedGeneration = 0
	}
	if allowListChanged {
		turn.SkillState.Enabled = jsonutil.CloneJSONInValue(effectiveSkills)
	}
	turn.SkillState.Active = jsonutil.CloneJSONInValue(activeSkills)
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
			Resolution:  jsonutil.CloneJSONInValue(prepared.Resolution),
		},
	)
	r.checkpointLocked(&effects, RuntimeEventModelOperationPrepared, sessionValue, turn)
	r.mu.Unlock()
	_ = r.flushEffects(ctx, effects)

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
	delete(r.preparedOperationReuses, work.OperationID)

	if failure, ok := errors.AsType[*OperationPreparationFailureError](cause); ok {
		operation.Preparation = OperationPreparation{
			State:      PreparationStateFailed,
			Resolution: jsonutil.CloneJSONInValue(failure.Summary),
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
		State:                value.State,
		Fingerprint:          value.Fingerprint,
		PreparedAt:           value.PreparedAt,
		Resolution:           jsonutil.CloneJSONInValue(value.Resolution),
		ModelIdentity:        cloneModelRuntimeIdentity(value.ModelIdentity),
		EffectiveSkills:      jsonutil.CloneJSONInValue(value.EffectiveSkills),
		ActiveSkills:         jsonutil.CloneJSONInValue(value.ActiveSkills),
		RuntimeConfiguration: value.RuntimeConfiguration.Clone(),
		ProviderInputs: jsonutil.CloneJSONInValue(
			value.ProviderInputs,
		),
		CurrentProviderInputs: jsonutil.CloneJSONInValue(
			value.CurrentProviderInputs,
		),
		ProviderToolChoices: jsonutil.CloneJSONInValue(
			value.ProviderToolChoices,
		),
		ProviderToolProposals: jsonutil.CloneJSONInValue(
			value.ProviderToolProposals,
		),
		Private: value.Private,
	}
}

// rememberContinuationPreparationLocked keeps one process-local prepared
// execution template for an active Turn. It is never checkpointed. The next
// continuation rebuilds only message inputs and attachment blocks instead of
// resolving Model, Agent, Workspace, Tool, and MCP source graphs again.
func (r *Runtime) rememberContinuationPreparationLocked(
	turnID TurnID,
	value OperationPreparation,
) {
	if r == nil ||
		turnID == "" ||
		value.State != PreparationStatePrepared ||
		value.Private == nil {
		return
	}
	if r.continuationPreparationTemplates == nil {
		r.continuationPreparationTemplates = make(
			map[TurnID]OperationPreparation,
		)
	}
	r.continuationPreparationTemplates[turnID] = continuationPreparationTemplate(value)
}

func (r *Runtime) continuationPreparationForTurnLocked(
	turn *Turn,
) *OperationPreparation {
	if r == nil || turn == nil {
		return nil
	}
	if cached, found := r.continuationPreparationTemplates[turn.ID]; found &&
		cached.Private != nil {
		value := cloneOperationPreparation(cached)
		return &value
	}
	for _, v := range slices.Backward(turn.ModelOperations) {
		preparation := v.Preparation
		if preparation.State != PreparationStatePrepared ||
			preparation.Private == nil {
			continue
		}
		value := continuationPreparationTemplate(preparation)
		return &value
	}
	return nil
}

func continuationPreparationTemplate(
	value OperationPreparation,
) OperationPreparation {
	return OperationPreparation{
		State:           PreparationStatePrepared,
		Resolution:      jsonutil.CloneJSONInValue(value.Resolution),
		ModelIdentity:   cloneModelRuntimeIdentity(value.ModelIdentity),
		EffectiveSkills: jsonutil.CloneJSONInValue(value.EffectiveSkills),
		ActiveSkills:    jsonutil.CloneJSONInValue(value.ActiveSkills),
		Private:         value.Private,
	}
}

func cloneModelRuntimeIdentity(
	value *ModelRuntimeIdentity,
) *ModelRuntimeIdentity {
	if value == nil {
		return nil
	}
	output := *value
	return &output
}
