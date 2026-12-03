package basesession

import (
	"context"
	"errors"
	"slices"
	"strings"

	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

type AppToolPreparationRequest struct {
	SessionID SessionID
	TurnID    TurnID
	App       AppInstance
	ToolName  string
	Arguments jsonutil.CanonicalValue
}

type AppToolPreparation struct {
	Proposal ToolCallProposal
}

type AppResourceReadRequest struct {
	SessionID   SessionID
	TurnID      TurnID
	App         AppInstance
	ViewID      AppViewID
	ResourceURI string
}

type AppResourceReadResult struct {
	Content jsonutil.CanonicalValue `json:"content"`
}

type AppContextStagingRequest struct {
	SessionID SessionID
	TurnID    TurnID
	App       AppInstance
	ViewID    AppViewID
	Update    AppContextUpdate
}

type AppExecutor interface {
	PrepareAppTool(
		ctx context.Context,
		request AppToolPreparationRequest,
	) (AppToolPreparation, error)

	ReadAppResource(
		ctx context.Context,
		request AppResourceReadRequest,
	) (AppResourceReadResult, error)

	ValidateAppContext(
		ctx context.Context,
		request AppContextStagingRequest,
	) (AppContextUpdate, error)
}

type OpenAppViewCommand struct {
	Meta          CommandMeta   `json:"meta"`
	SessionID     SessionID     `json:"sessionID"`
	TurnID        TurnID        `json:"turnID"`
	AppInstanceID AppInstanceID `json:"appInstanceID"`
	ViewID        AppViewID     `json:"viewID"`
}

type ExecuteAppToolCommand struct {
	Meta          CommandMeta             `json:"meta"`
	SessionID     SessionID               `json:"sessionID"`
	TurnID        TurnID                  `json:"turnID"`
	AppInstanceID AppInstanceID           `json:"appInstanceID"`
	ViewID        AppViewID               `json:"viewID"`
	ToolName      string                  `json:"toolName"`
	Arguments     jsonutil.CanonicalValue `json:"arguments,omitempty"`
}

type StageAppContextCommand struct {
	Meta          CommandMeta      `json:"meta"`
	SessionID     SessionID        `json:"sessionID"`
	TurnID        TurnID           `json:"turnID"`
	AppInstanceID AppInstanceID    `json:"appInstanceID"`
	ViewID        AppViewID        `json:"viewID"`
	Update        AppContextUpdate `json:"update"`
}

type ReadAppResourceRequest struct {
	SessionID     SessionID     `json:"sessionID"`
	TurnID        TurnID        `json:"turnID"`
	AppInstanceID AppInstanceID `json:"appInstanceID"`
	ViewID        AppViewID     `json:"viewID"`
	ResourceURI   string        `json:"resourceURI,omitempty"`
}

func (r *Runtime) OpenAppView(
	ctx context.Context,
	command OpenAppViewCommand,
) (*CommandReceipt, error) {
	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return nil, ErrRuntimeClosed
	}

	previous, duplicate, fingerprint, err := r.beginCommandLocked(command.Meta, command)
	if err != nil {
		r.mu.Unlock()
		return nil, err
	}
	if duplicate {
		r.mu.Unlock()
		previous.Duplicate = true
		return &previous, nil
	}

	sessionValue, turn, err := r.sessionAndTurnLocked(command.SessionID, command.TurnID)
	if err != nil {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID: command.Meta.ID,
			SessionID: command.SessionID,
			TurnID:    command.TurnID,
			Message:   err.Error(),
		})
		r.mu.Unlock()
		return commandReceiptResult(receipt)
	}
	if message := expectedRevisionsMessage(sessionValue, turn, command.Meta); message != "" {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         message,
		})
		r.mu.Unlock()
		return &receipt, nil
	}

	app := findAppInstance(turn, command.AppInstanceID)
	if app == nil || app.Route == nil {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         "app instance is unavailable",
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if strings.TrimSpace(string(command.ViewID)) == "" {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         "app view ID is required",
		})
		r.mu.Unlock()
		return &receipt, nil
	}

	if !slices.Contains(app.Views, command.ViewID) {
		app.Views = append(app.Views, command.ViewID)
		r.touchTurnLocked(sessionValue, turn)
	}

	effects := runtimeEffects{}
	r.recordTurnEventLocked(
		&effects,
		sessionValue,
		turn,
		command.Meta.ID,
		RuntimeEventAppViewOpened,
		app.OriginOperationID,
		app.OriginToolCallID,
		"",
		"",
		AppViewEventData{
			AppInstanceID: app.ID,
			ViewID:        command.ViewID,
		},
	)

	receipt := CommandReceipt{
		CommandID:       command.Meta.ID,
		Accepted:        true,
		SessionID:       command.SessionID,
		TurnID:          command.TurnID,
		SessionRevision: sessionValue.Revision,
		TurnRevision:    turn.Revision,
	}
	r.finishCommandLocked(command.Meta, fingerprint, receipt)
	r.checkpointLocked(&effects, RuntimeEventAppViewOpened, sessionValue, turn)
	r.mu.Unlock()
	r.flushEffects(ctx, effects)
	return &receipt, nil
}

func (r *Runtime) ExecuteAppTool(
	ctx context.Context,
	command ExecuteAppToolCommand,
) (*CommandReceipt, error) {
	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return nil, ErrRuntimeClosed
	}

	previous, duplicate, fingerprint, err := r.beginCommandLocked(command.Meta, command)
	if err != nil {
		r.mu.Unlock()
		return nil, err
	}
	if duplicate {
		r.mu.Unlock()
		previous.Duplicate = true
		return &previous, nil
	}

	sessionValue, turn, err := r.sessionAndTurnLocked(command.SessionID, command.TurnID)
	if err != nil {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID: command.Meta.ID,
			SessionID: command.SessionID,
			TurnID:    command.TurnID,
			Message:   err.Error(),
		})
		r.mu.Unlock()
		return commandReceiptResult(receipt)
	}
	if message := expectedRevisionsMessage(sessionValue, turn, command.Meta); message != "" {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         message,
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if turn.State.Terminal() ||
		turn.Controls.CancellationRequested ||
		turn.Controls.Paused ||
		hasPendingRecoveryReview(turn) {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         "turn is not dispatchable for app tool execution",
		})
		r.mu.Unlock()
		return &receipt, nil
	}

	app := findAppInstance(turn, command.AppInstanceID)
	if app == nil || app.Route == nil || !slices.Contains(app.Views, command.ViewID) {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         "app instance is not attached to this view",
		})
		r.mu.Unlock()
		return &receipt, nil
	}

	appSnapshot := cloneAppInstanceForRuntime(*app)
	sessionRevision := sessionValue.Revision
	turnRevision := turn.Revision
	r.mu.Unlock()

	prepared, prepareErr := r.deps.Apps.PrepareAppTool(
		ctx,
		AppToolPreparationRequest{
			SessionID: command.SessionID,
			TurnID:    command.TurnID,
			App:       appSnapshot,
			ToolName:  strings.TrimSpace(command.ToolName),
			Arguments: command.Arguments.Clone(),
		},
	)

	r.mu.Lock()
	if r.closed {
		delete(r.commandReservations, command.Meta.ID)
		r.mu.Unlock()
		return nil, ErrRuntimeClosed
	}

	sessionValue, turn, err = r.sessionAndTurnLocked(command.SessionID, command.TurnID)
	if err != nil {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID: command.Meta.ID,
			SessionID: command.SessionID,
			TurnID:    command.TurnID,
			Message:   err.Error(),
		})
		r.mu.Unlock()
		return commandReceiptResult(receipt)
	}
	if sessionValue.Revision != sessionRevision ||
		turn.Revision != turnRevision ||
		turn.Controls.Paused ||
		turn.State.Terminal() ||
		turn.Controls.CancellationRequested ||
		hasPendingRecoveryReview(turn) {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         "turn changed while app tool execution was prepared; retry",
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if prepareErr != nil {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         prepareErr.Error(),
		})
		r.mu.Unlock()
		return &receipt, nil
	}

	app = findAppInstance(turn, command.AppInstanceID)
	if app == nil || app.Route == nil || !slices.Contains(app.Views, command.ViewID) {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         "app instance changed while tool execution was prepared",
		})
		r.mu.Unlock()
		return &receipt, nil
	}

	origin := findModelOperation(turn, app.OriginOperationID)
	if origin == nil {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         "app origin operation is unavailable",
		})
		r.mu.Unlock()
		return &receipt, nil
	}

	proposal := prepared.Proposal
	callID := proposal.ID
	if callID == "" || findToolCall(turn, callID) != nil {
		callID = ToolCallID(r.newID())
	}
	call := ToolCall{
		ID:                callID,
		OriginOperationID: origin.ID,
		ProviderCallID:    proposal.ProviderCallID,
		Name:              proposal.Name,
		ChoiceID:          proposal.ChoiceID,
		Type:              proposal.Type,
		Arguments:         proposal.Arguments.Clone(),
		Binding:           jsonutil.CloneJSONInValue(proposal.Binding),
		Required:          false,
		ProviderManaged:   false,
		Automatic:         false,
		Source:            ToolCallSourceApp,
		AppInstanceID:     app.ID,
		State:             ToolCallStateEvaluationQueued,
	}
	turn.ToolCalls = append(turn.ToolCalls, call)
	r.touchTurnLocked(sessionValue, turn)

	effects := runtimeEffects{}
	r.recordTurnEventLocked(
		&effects,
		sessionValue,
		turn,
		command.Meta.ID,
		RuntimeEventToolCallProposed,
		call.OriginOperationID,
		call.ID,
		"",
		"",
		call,
	)
	effects.work = append(effects.work, runtimeWork{
		Kind:       workToolEvaluate,
		SessionID:  sessionValue.ID,
		TurnID:     turn.ID,
		ToolCallID: call.ID,
	})

	receipt := CommandReceipt{
		CommandID:       command.Meta.ID,
		Accepted:        true,
		SessionID:       command.SessionID,
		TurnID:          command.TurnID,
		SessionRevision: sessionValue.Revision,
		TurnRevision:    turn.Revision,
		ToolCallIDs:     []ToolCallID{call.ID},
	}
	r.finishCommandLocked(command.Meta, fingerprint, receipt)
	r.checkpointLocked(&effects, RuntimeEventToolCallProposed, sessionValue, turn)
	r.mu.Unlock()
	r.flushEffects(ctx, effects)
	return &receipt, nil
}

func (r *Runtime) StageAppContext(
	ctx context.Context,
	command StageAppContextCommand,
) (*CommandReceipt, error) {
	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return nil, ErrRuntimeClosed
	}

	previous, duplicate, fingerprint, err := r.beginCommandLocked(command.Meta, command)
	if err != nil {
		r.mu.Unlock()
		return nil, err
	}
	if duplicate {
		r.mu.Unlock()
		previous.Duplicate = true
		return &previous, nil
	}

	sessionValue, turn, err := r.sessionAndTurnLocked(command.SessionID, command.TurnID)
	if err != nil {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID: command.Meta.ID,
			SessionID: command.SessionID,
			TurnID:    command.TurnID,
			Message:   err.Error(),
		})
		r.mu.Unlock()
		return commandReceiptResult(receipt)
	}
	if message := expectedRevisionsMessage(sessionValue, turn, command.Meta); message != "" {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         message,
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if turn.State.Terminal() || turn.Controls.CancellationRequested {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         "terminal or cancelling turns cannot stage App context",
		})
		r.mu.Unlock()
		return &receipt, nil
	}

	app := findAppInstance(turn, command.AppInstanceID)
	if app == nil || app.Route == nil || !slices.Contains(app.Views, command.ViewID) {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         "app instance is not attached to this view",
		})
		r.mu.Unlock()
		return &receipt, nil
	}

	appSnapshot := cloneAppInstanceForRuntime(*app)
	sessionRevision := sessionValue.Revision
	turnRevision := turn.Revision
	r.mu.Unlock()

	update, validateErr := r.deps.Apps.ValidateAppContext(
		ctx,
		AppContextStagingRequest{
			SessionID: command.SessionID,
			TurnID:    command.TurnID,
			App:       appSnapshot,
			ViewID:    command.ViewID,
			Update:    jsonutil.CloneJSONInValue(command.Update),
		},
	)

	r.mu.Lock()
	if r.closed {
		delete(r.commandReservations, command.Meta.ID)
		r.mu.Unlock()
		return nil, ErrRuntimeClosed
	}

	sessionValue, turn, err = r.sessionAndTurnLocked(command.SessionID, command.TurnID)
	if err != nil {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID: command.Meta.ID,
			SessionID: command.SessionID,
			TurnID:    command.TurnID,
			Message:   err.Error(),
		})
		r.mu.Unlock()
		return commandReceiptResult(receipt)
	}
	if sessionValue.Revision != sessionRevision || turn.Revision != turnRevision {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         "turn changed while app context was validated; retry",
		})
		r.mu.Unlock()
		return &receipt, nil
	}
	if validateErr != nil {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         validateErr.Error(),
		})
		r.mu.Unlock()
		return &receipt, nil
	}

	app = findAppInstance(turn, command.AppInstanceID)
	if app == nil || app.Route == nil || !slices.Contains(app.Views, command.ViewID) {
		receipt := r.rejectReceiptLocked(command.Meta, fingerprint, CommandReceipt{
			CommandID:       command.Meta.ID,
			SessionID:       command.SessionID,
			TurnID:          command.TurnID,
			SessionRevision: sessionValue.Revision,
			TurnRevision:    turn.Revision,
			Message:         "app instance changed while context was validated",
		})
		r.mu.Unlock()
		return &receipt, nil
	}

	update.AppInstanceID = app.ID
	update.ViewID = command.ViewID
	update.ServerID = app.ServerID
	if update.UpdatedAt.IsZero() {
		update.UpdatedAt = r.now()
	}

	turn.Continuation.AppContext = append(turn.Continuation.AppContext, jsonutil.CloneJSONInValue(update))
	turn.Continuation.Revision++
	turn.Continuation.UpdatedAt = r.now()
	r.touchTurnLocked(sessionValue, turn)

	effects := runtimeEffects{}
	r.recordTurnEventLocked(
		&effects,
		sessionValue,
		turn,
		command.Meta.ID,
		RuntimeEventAppContextStaged,
		app.OriginOperationID,
		app.OriginToolCallID,
		"",
		"",
		AppContextEventData{
			AppInstanceID: app.ID,
			ViewID:        command.ViewID,
			Revision:      turn.Continuation.Revision,
		},
	)

	receipt := CommandReceipt{
		CommandID:       command.Meta.ID,
		Accepted:        true,
		SessionID:       command.SessionID,
		TurnID:          command.TurnID,
		SessionRevision: sessionValue.Revision,
		TurnRevision:    turn.Revision,
	}
	r.finishCommandLocked(command.Meta, fingerprint, receipt)
	r.checkpointLocked(&effects, RuntimeEventAppContextStaged, sessionValue, turn)
	r.mu.Unlock()
	r.flushEffects(ctx, effects)
	return &receipt, nil
}

func (r *Runtime) ReadAppResource(
	ctx context.Context,
	request ReadAppResourceRequest,
) (AppResourceReadResult, error) {
	r.mu.RLock()
	if r.closed {
		r.mu.RUnlock()
		return AppResourceReadResult{}, ErrRuntimeClosed
	}

	_, turn, err := r.sessionAndTurnLocked(request.SessionID, request.TurnID)
	if err != nil {
		r.mu.RUnlock()
		return AppResourceReadResult{}, err
	}

	app := findAppInstance(turn, request.AppInstanceID)
	if app == nil || app.Route == nil || !slices.Contains(app.Views, request.ViewID) {
		r.mu.RUnlock()
		return AppResourceReadResult{}, errors.New("app instance is not attached to this view")
	}
	appSnapshot := cloneAppInstanceForRuntime(*app)
	r.mu.RUnlock()

	return r.deps.Apps.ReadAppResource(
		ctx,
		AppResourceReadRequest{
			SessionID:   request.SessionID,
			TurnID:      request.TurnID,
			App:         appSnapshot,
			ViewID:      request.ViewID,
			ResourceURI: strings.TrimSpace(request.ResourceURI),
		},
	)
}

func findAppInstance(turn *Turn, id AppInstanceID) *AppInstance {
	for index := range turn.Apps {
		if turn.Apps[index].ID == id {
			return &turn.Apps[index]
		}
	}
	return nil
}

func (r *Runtime) recordAppInstanceLocked(
	sessionValue *Session,
	turn *Turn,
	call *ToolCall,
	result *ToolResult,
	route *AppRoute,
	effects *runtimeEffects,
) {
	if route == nil || strings.TrimSpace(route.ServerID) == "" {
		return
	}

	instance := AppInstance{
		ID:                AppInstanceID(r.newID()),
		SessionID:         sessionValue.ID,
		TurnID:            turn.ID,
		OriginOperationID: call.OriginOperationID,
		OriginToolCallID:  call.ID,
		ServerID:          route.ServerID,
		ResourceURI:       route.ResourceURI,
		CreatedAt:         r.now(),
		Route:             cloneAppRoute(route),
	}
	turn.Apps = append(turn.Apps, instance)
	result.AppInstanceID = instance.ID

	r.recordTurnEventLocked(
		effects,
		sessionValue,
		turn,
		"",
		RuntimeEventAppInstanceCreated,
		call.OriginOperationID,
		call.ID,
		"",
		"",
		AppInstanceEventData{
			AppInstance: instance,
		},
	)
}

func (r *Runtime) queueAppToolExecutionLocked(
	sessionValue *Session,
	turn *Turn,
	call *ToolCall,
	effects *runtimeEffects,
) {
	if call.Required || call.State != ToolCallStateReady {
		return
	}
	call.State = ToolCallStateExecutionQueued
	r.touchTurnLocked(sessionValue, turn)
	effects.work = append(effects.work, runtimeWork{
		Kind:       workToolExecute,
		SessionID:  sessionValue.ID,
		TurnID:     turn.ID,
		ToolCallID: call.ID,
	})
}

func cloneAppInstanceForRuntime(value AppInstance) AppInstance {
	output := value
	output.Views = append([]AppViewID(nil), value.Views...)
	output.Route = cloneAppRoute(value.Route)
	return output
}

func cloneAppRoute(value *AppRoute) *AppRoute {
	if value == nil {
		return nil
	}
	output := *value
	output.Binding = jsonutil.CloneJSONInValue(value.Binding)
	return &output
}
