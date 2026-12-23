package basesession

import (
	"context"
	"errors"
	"slices"

	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

// HasResponseApp reports whether an App belongs to a specific Base turn.
// WorkflowSession uses this to resolve a public Workflow response target.
func (r *Runtime) HasResponseApp(
	_ context.Context,
	sessionID SessionID,
	turnID TurnID,
	appID AppInstanceID,
) (bool, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	if r.closed {
		return false, ErrRuntimeClosed
	}
	_, turn, err := r.sessionAndTurnLocked(sessionID, turnID)
	if err != nil {
		return false, err
	}
	return findAppInstance(turn, appID) != nil, nil
}

// ReadAppToolResult reads a stored result for an App's originating Tool call
// or an App-initiated Tool call. It does not invoke the Tool or read an
// attachment source. The App must already be attached to viewID.
func (r *Runtime) ReadAppToolResult(
	_ context.Context,
	sessionID SessionID,
	turnID TurnID,
	appID AppInstanceID,
	viewID AppViewID,
	callID ToolCallID,
) (ToolResult, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	if r.closed {
		return ToolResult{}, ErrRuntimeClosed
	}
	_, turn, err := r.sessionAndTurnLocked(sessionID, turnID)
	if err != nil {
		return ToolResult{}, err
	}

	app := findAppInstance(turn, appID)
	if app == nil || !slices.Contains(app.Views, viewID) {
		return ToolResult{}, errors.New("app instance is not attached to this view")
	}
	call := findToolCall(turn, callID)
	if call == nil {
		return ToolResult{}, errors.New("app tool call is unavailable")
	}
	if app.OriginToolCallID != call.ID &&
		(call.Source != ToolCallSourceApp || call.AppInstanceID != app.ID) {
		return ToolResult{}, errors.New("tool call does not belong to this app")
	}

	if result := selectedToolResult(*call); result != nil {
		return jsonutil.CloneJSONInValue(*result), nil
	}

	switch call.State {
	case ToolCallStateFailed, ToolCallStateBlocked, ToolCallStateCancelled:
		message := call.LastFailure
		if message == "" {
			message = "App Tool call did not produce a result."
		}
		return ToolResult{
			CallID: call.ID,
			Name:   call.Name,
			Kind:   ToolResultKindError,
			Text:   message,
			Error:  message,
		}, nil
	default:
		return ToolResult{}, errors.New("app tool result is not available yet")
	}
}
