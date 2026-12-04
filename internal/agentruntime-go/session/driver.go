package session

import (
	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
)

type DriverEventKind string

const (
	DriverEventRunStarted          DriverEventKind = "runStarted"
	DriverEventModelFinished       DriverEventKind = "modelFinished"
	DriverEventToolSettled         DriverEventKind = "toolSettled"
	DriverEventToolWaitResolved    DriverEventKind = "toolWaitResolved"
	DriverEventExplicitExecution   DriverEventKind = "explicitExecution"
	DriverEventContinuationRequest DriverEventKind = "continuationRequest"
	DriverEventControlsChanged     DriverEventKind = "controlsChanged"
	DriverEventResumed             DriverEventKind = "resumed"
)

type DriverToolCallView struct {
	ID                basesession.ToolCallID       `json:"id"`
	OriginOperationID basesession.ModelOperationID `json:"originOperationID"`
	Required          bool                         `json:"required"`
	ProviderManaged   bool                         `json:"providerManaged"`
	Automatic         bool                         `json:"automatic"`
	State             basesession.ToolCallState    `json:"state"`
	SelectedResult    *basesession.ToolResultKind  `json:"selectedResult,omitempty"`
}

type DriverView struct {
	RunState               basesession.TurnState          `json:"runState"`
	ActiveModelOperationID basesession.ModelOperationID   `json:"activeModelOperationID,omitempty"`
	Controls               basesession.AutomationControls `json:"controls"`
	RequestedCallIDs       []basesession.ToolCallID       `json:"requestedCallIDs,omitempty"`
	ContinuationRequested  bool                           `json:"continuationRequested"`
	ToolCalls              []DriverToolCallView           `json:"toolCalls,omitempty"`
}

type DriverEvent struct {
	Kind              DriverEventKind              `json:"kind"`
	OperationID       basesession.ModelOperationID `json:"operationID,omitempty"`
	ToolCallID        basesession.ToolCallID       `json:"toolCallID,omitempty"`
	ModelUsable       bool                         `json:"modelUsable"`
	ModelHasToolCalls bool                         `json:"modelHasToolCalls"`
	View              DriverView                   `json:"view"`
}

type OperationIntentKind string

const (
	OperationIntentStartModel  OperationIntentKind = "startModel"
	OperationIntentExecuteTool OperationIntentKind = "executeTool"
	OperationIntentCompleteRun OperationIntentKind = "completeRun"
)

type OperationIntent struct {
	Kind       OperationIntentKind    `json:"kind"`
	ToolCallID basesession.ToolCallID `json:"toolCallID,omitempty"`
	Automatic  bool                   `json:"automatic,omitempty"`
}

type DriverTransition struct {
	NextState    basesession.DriverState  `json:"nextState"`
	Operations   []OperationIntent        `json:"operations,omitempty"`
	SetLifecycle *basesession.TurnState   `json:"setLifecycle,omitempty"`
	Outcome      *basesession.TurnOutcome `json:"outcome,omitempty"`
}

type ExecutionDriver interface {
	Kind() string
	Version() uint32
	InitialState() basesession.DriverState
	Advance(s basesession.DriverState, e DriverEvent) (DriverTransition, error)
}
