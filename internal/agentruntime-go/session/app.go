package session

import (
	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

type OpenAppViewCommand struct {
	Meta          CommandMeta               `json:"meta"`
	SessionID     basesession.SessionID     `json:"sessionID"`
	TurnID        basesession.TurnID        `json:"turnID"`
	AppInstanceID basesession.AppInstanceID `json:"appInstanceID"`
	ViewID        basesession.AppViewID     `json:"viewID"`
}

type ExecuteAppToolCommand struct {
	Meta          CommandMeta               `json:"meta"`
	SessionID     basesession.SessionID     `json:"sessionID"`
	TurnID        basesession.TurnID        `json:"turnID"`
	AppInstanceID basesession.AppInstanceID `json:"appInstanceID"`
	ViewID        basesession.AppViewID     `json:"viewID"`
	ToolName      string                    `json:"toolName"`
	Arguments     jsonutil.CanonicalValue   `json:"arguments,omitempty"`
}

type StageAppContextCommand struct {
	Meta          CommandMeta                  `json:"meta"`
	SessionID     basesession.SessionID        `json:"sessionID"`
	TurnID        basesession.TurnID           `json:"turnID"`
	AppInstanceID basesession.AppInstanceID    `json:"appInstanceID"`
	ViewID        basesession.AppViewID        `json:"viewID"`
	Update        basesession.AppContextUpdate `json:"update"`
}

type ReadAppResourceRequest struct {
	SessionID     basesession.SessionID     `json:"sessionID"`
	TurnID        basesession.TurnID        `json:"turnID"`
	AppInstanceID basesession.AppInstanceID `json:"appInstanceID"`
	ViewID        basesession.AppViewID     `json:"viewID"`
	ResourceURI   string                    `json:"resourceURI,omitempty"`
}
