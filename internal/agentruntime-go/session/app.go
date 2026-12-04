package session

import (
	"context"
	"encoding/json"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

type AppToolPreparationRequest struct {
	SessionID basesession.SessionID
	RunID     basesession.TurnID
	App       AppInstance
	ToolName  string
	Arguments json.RawMessage
}

type AppToolPreparation struct {
	Proposal ToolCallProposal
}

type AppResourceReadRequest struct {
	SessionID   basesession.SessionID
	RunID       basesession.TurnID
	App         AppInstance
	ViewID      basesession.AppViewID
	ResourceURI string
}

type AppResourceReadResult struct {
	Content json.RawMessage `json:"content"`
}

type AppContextStagingRequest struct {
	SessionID basesession.SessionID
	RunID     basesession.TurnID
	App       AppInstance
	ViewID    basesession.AppViewID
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
	Meta          CommandMeta               `json:"meta"`
	SessionID     basesession.SessionID     `json:"sessionID"`
	RunID         basesession.TurnID        `json:"runID"`
	AppInstanceID basesession.AppInstanceID `json:"appInstanceID"`
	ViewID        basesession.AppViewID     `json:"viewID"`
}

type ExecuteAppToolCommand struct {
	Meta          CommandMeta               `json:"meta"`
	SessionID     basesession.SessionID     `json:"sessionID"`
	RunID         basesession.TurnID        `json:"runID"`
	AppInstanceID basesession.AppInstanceID `json:"appInstanceID"`
	ViewID        basesession.AppViewID     `json:"viewID"`
	ToolName      string                    `json:"toolName"`
	Arguments     jsonutil.CanonicalValue   `json:"arguments,omitempty"`
}

type StageAppContextCommand struct {
	Meta          CommandMeta               `json:"meta"`
	SessionID     basesession.SessionID     `json:"sessionID"`
	RunID         basesession.TurnID        `json:"runID"`
	AppInstanceID basesession.AppInstanceID `json:"appInstanceID"`
	ViewID        basesession.AppViewID     `json:"viewID"`
	Update        AppContextUpdate          `json:"update"`
}

type ReadAppResourceRequest struct {
	SessionID     basesession.SessionID     `json:"sessionID"`
	RunID         basesession.TurnID        `json:"runID"`
	AppInstanceID basesession.AppInstanceID `json:"appInstanceID"`
	ViewID        basesession.AppViewID     `json:"viewID"`
	ResourceURI   string                    `json:"resourceURI,omitempty"`
}
