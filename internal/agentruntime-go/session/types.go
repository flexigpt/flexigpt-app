package session

import (
	"encoding/json"
	"time"

	attachmentRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/attachment"
	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	inferenceSpec "github.com/flexigpt/inference-go/spec"
)

type RunID string

type UserInput struct {
	// MessageID and MessageCreatedAt are runtime-only admission facts. They
	// allocate attachment storage before source capture and are never exposed
	// through the V2 transport contract.
	MessageID        string                                  `json:"-"`
	MessageCreatedAt time.Time                               `json:"-"`
	Text             string                                  `json:"text,omitempty"`
	Attachments      []attachmentRuntime.AttachmentReference `json:"attachments,omitempty"`
	MCPAppContext    []AppContextUpdate                      `json:"mcpAppContext,omitempty"`
	Metadata         json.RawMessage                         `json:"metadata,omitempty"`
}

type ContinuationInput struct {
	Revision         basesession.Revision                    `json:"revision"`
	ConsumedRevision basesession.Revision                    `json:"consumedRevision,omitempty"`
	MessageID        string                                  `json:"messageID,omitempty"`
	MessageCreatedAt time.Time                               `json:"messageCreatedAt,omitzero"`
	Text             string                                  `json:"text,omitempty"`
	Attachments      []attachmentRuntime.AttachmentReference `json:"attachments,omitempty"`
	MCPAppContext    []AppContextUpdate                      `json:"mcpAppContext,omitempty"`
	Configuration    *SessionConfiguration                   `json:"configuration,omitempty"`
	Metadata         json.RawMessage                         `json:"metadata,omitempty"`
	UpdatedAt        time.Time                               `json:"updatedAt,omitzero"`
}

type TranscriptMessage struct {
	ID                  string                                  `json:"id"`
	CreatedAt           time.Time                               `json:"createdAt"`
	Role                basesession.MessageRole                 `json:"role"`
	Status              string                                  `json:"status,omitempty"`
	Text                string                                  `json:"text,omitempty"`
	Attachments         []attachmentRuntime.AttachmentReference `json:"attachments,omitempty"`
	AttachmentsHydrated bool                                    `json:"attachmentsHydrated,omitempty"`
	ProtocolInputs      []json.RawMessage                       `json:"protocolInputs,omitempty"`
	ProtocolOutputs     []json.RawMessage                       `json:"protocolOutputs,omitempty"`
	ToolResults         []ToolResult                            `json:"toolResults,omitempty"`
	MCPAppContext       []AppContextUpdate                      `json:"mcpAppContext,omitempty"`

	// InjectedContext is backend-prepared textual context that was sent before
	// this user message, such as Workspace, selected MCP, or approved App
	// context. It is semantic text, not a raw provider input or attachment
	// payload, so durable replay can reconstruct the same conversation shape.
	InjectedContext []string `json:"injectedContext,omitempty"`

	OperationID     basesession.ModelOperationID `json:"operationID,omitempty"`
	Error           *basesession.OperationError  `json:"error,omitempty"`
	Metadata        json.RawMessage              `json:"metadata,omitempty"`
	RuntimeMetadata json.RawMessage              `json:"runtimeMetadata,omitempty"`
}

type ToolBinding struct {
	Kind basesession.ToolBindingKind `json:"kind"`
	Data json.RawMessage             `json:"data,omitempty"`
}

type ToolResult struct {
	ID             basesession.ToolResultID            `json:"id"`
	AttemptID      basesession.ToolAttemptID           `json:"attemptID,omitempty"`
	CallID         basesession.ToolCallID              `json:"callID"`
	ProviderCallID string                              `json:"providerCallID,omitempty"`
	Name           string                              `json:"name"`
	ChoiceID       string                              `json:"choiceID,omitempty"`
	Type           inferenceSpec.ToolType              `json:"type,omitempty"`
	Kind           basesession.ToolResultKind          `json:"kind"`
	Text           string                              `json:"text,omitempty"`
	Contents       []inferenceSpec.ToolOutputItemUnion `json:"contents,omitempty"`
	Structured     json.RawMessage                     `json:"structured,omitempty"`
	App            json.RawMessage                     `json:"app,omitempty"`
	Error          string                              `json:"error,omitempty"`
	AppInstanceID  basesession.AppInstanceID           `json:"appInstanceID,omitempty"`
	CreatedAt      time.Time                           `json:"createdAt"`
}

type ToolCall struct {
	ID                    basesession.ToolCallID       `json:"id"`
	OriginOperationID     basesession.ModelOperationID `json:"originOperationID"`
	ProviderCallID        string                       `json:"providerCallID,omitempty"`
	Name                  string                       `json:"name"`
	ChoiceID              string                       `json:"choiceID,omitempty"`
	DisplayName           string                       `json:"displayName,omitempty"`
	Description           string                       `json:"description,omitempty"`
	Type                  inferenceSpec.ToolType       `json:"type,omitempty"`
	Arguments             json.RawMessage              `json:"arguments,omitempty"`
	Binding               ToolBinding                  `json:"binding"`
	Required              bool                         `json:"required"`
	ProviderManaged       bool                         `json:"providerManaged,omitempty"`
	Automatic             bool                         `json:"automatic,omitempty"`
	Source                basesession.ToolCallSource   `json:"source,omitempty"`
	AppInstanceID         basesession.AppInstanceID    `json:"appInstanceID,omitempty"`
	State                 basesession.ToolCallState    `json:"state"`
	Attempts              []basesession.ToolAttempt    `json:"attempts,omitempty"`
	Results               []ToolResult                 `json:"results,omitempty"`
	SelectedResultID      basesession.ToolResultID     `json:"selectedResultID,omitempty"`
	WaitID                basesession.WaitID           `json:"waitID,omitempty"`
	LastFailure           string                       `json:"lastFailure,omitempty"`
	ConsumedByOperationID basesession.ModelOperationID `json:"consumedByOperationID,omitempty"`

	// Authorization is executor-private. It is deliberately excluded from
	// public snapshots and semantic checkpoint serialization.
	Authorization json.RawMessage `json:"-"`
}

type ToolCallProposal struct {
	ID              basesession.ToolCallID     `json:"id,omitempty"`
	ProviderCallID  string                     `json:"providerCallID,omitempty"`
	Name            string                     `json:"name"`
	ChoiceID        string                     `json:"choiceID,omitempty"`
	DisplayName     string                     `json:"displayName,omitempty"`
	Description     string                     `json:"description,omitempty"`
	Type            inferenceSpec.ToolType     `json:"type,omitempty"`
	Arguments       json.RawMessage            `json:"arguments,omitempty"`
	Binding         ToolBinding                `json:"binding"`
	Required        bool                       `json:"required"`
	ProviderManaged bool                       `json:"providerManaged,omitempty"`
	Automatic       bool                       `json:"automatic,omitempty"`
	Source          basesession.ToolCallSource `json:"source,omitempty"`
	Error           string                     `json:"error,omitempty"`
}

type WaitingRequest struct {
	ID                 basesession.WaitID           `json:"id"`
	Kind               basesession.WaitKind         `json:"kind"`
	Status             basesession.WaitStatus       `json:"status"`
	OperationID        basesession.ModelOperationID `json:"operationID,omitempty"`
	ToolCallID         basesession.ToolCallID       `json:"toolCallID,omitempty"`
	Summary            json.RawMessage              `json:"summary,omitempty"`
	InputSchema        json.RawMessage              `json:"inputSchema,omitempty"`
	AllowedResolutions []basesession.WaitResolution `json:"allowedResolutions,omitempty"`
	CreatedAt          time.Time                    `json:"createdAt"`
	UpdatedAt          time.Time                    `json:"updatedAt"`
	ExpiresAt          *time.Time                   `json:"expiresAt,omitempty"`
	Error              string                       `json:"error,omitempty"`
}

type AutomationHold struct {
	Enabled           bool                            `json:"enabled"`
	Scope             basesession.AutomationHoldScope `json:"scope,omitempty"`
	TargetOperationID basesession.ModelOperationID    `json:"targetOperationID,omitempty"`
	SetByCommandID    basesession.CommandID           `json:"setByCommandID,omitempty"`
}

type AutomationControls struct {
	AutomaticTools        AutomationHold `json:"automaticTools"`
	AutomaticContinuation AutomationHold `json:"automaticContinuation"`
	Paused                bool           `json:"paused"`
	CancellationRequested bool           `json:"cancellationRequested"`
}

type ModelOperationInput struct {
	Configuration        SessionConfiguration `json:"configuration"`
	History              []TranscriptMessage  `json:"history"`
	Current              TranscriptMessage    `json:"current"`
	ContinuationRevision basesession.Revision `json:"continuationRevision,omitempty"`
}

type ModelOperation struct {
	ID               basesession.ModelOperationID    `json:"id"`
	State            basesession.ModelOperationState `json:"state"`
	StartedAt        time.Time                       `json:"startedAt,omitzero"`
	FinishedAt       time.Time                       `json:"finishedAt,omitzero"`
	Automatic        bool                            `json:"automatic,omitempty"`
	Request          ModelOperationInput             `json:"request"`
	StreamedText     string                          `json:"streamedText,omitempty"`
	StreamedThinking string                          `json:"streamedThinking,omitempty"`
	ProtocolOutputs  []json.RawMessage               `json:"protocolOutputs,omitempty"`
	ToolCallIDs      []basesession.ToolCallID        `json:"toolCallIDs,omitempty"`
	Error            *basesession.OperationError     `json:"error,omitempty"`
	Preparation      OperationPreparation            `json:"preparation"`
	Usable           bool                            `json:"usable"`

	// Usage is the provider-reported token usage for this one model
	// operation. It is intentionally separate from Run.Usage, which tracks
	// runtime operation/attempt counts.
	Usage *inferenceSpec.Usage `json:"usage,omitempty"`

	// DebugDetails is the debugger-produced HTTP/provider trace for this one
	// model operation. It is an opaque JSON value so Session does not depend on
	// inference-go/debugclient concrete Go types.
	DebugDetails json.RawMessage `json:"debugDetails,omitempty"`

	// DebugDetailsError reports that a supplied debugger value could not be
	// serialized for durable Session transport. It prevents silent loss.
	DebugDetailsError string          `json:"debugDetailsError,omitempty"`
	Metadata          json.RawMessage `json:"metadata,omitempty"`
	RuntimeMetadata   json.RawMessage `json:"runtimeMetadata,omitempty"`
}

type Run struct {
	ID                     RunID                         `json:"id"`
	SessionID              basesession.SessionID         `json:"sessionID"`
	ParentRunID            RunID                         `json:"parentRunID,omitempty"`
	RootRunID              RunID                         `json:"rootRunID,omitempty"`
	Revision               basesession.Revision          `json:"revision"`
	State                  basesession.TurnState         `json:"state"`
	CreatedAt              time.Time                     `json:"createdAt"`
	UpdatedAt              time.Time                     `json:"updatedAt"`
	Driver                 basesession.DriverState       `json:"driver"`
	Configuration          SessionConfiguration          `json:"configuration"`
	SkillSession           basesession.SkillSessionState `json:"skillSession"`
	Controls               AutomationControls            `json:"controls"`
	Limits                 basesession.TurnLimits        `json:"limits"`
	Usage                  basesession.TurnUsage         `json:"usage"`
	Continuation           ContinuationInput             `json:"continuation"`
	ModelOperations        []ModelOperation              `json:"modelOperations,omitempty"`
	ToolCalls              []ToolCall                    `json:"toolCalls,omitempty"`
	WaitingRequests        []WaitingRequest              `json:"waitingRequests,omitempty"`
	Apps                   []AppInstance                 `json:"apps,omitempty"`
	RequestedCallIDs       []basesession.ToolCallID      `json:"requestedCallIDs,omitempty"`
	ContinuationRequested  bool                          `json:"continuationRequested,omitempty"`
	ActiveModelOperationID basesession.ModelOperationID  `json:"activeModelOperationID,omitempty"`
	Outcome                *basesession.TurnOutcome      `json:"outcome,omitempty"`
	EventSequence          uint64                        `json:"eventSequence"`
}

type Session struct {
	ID            basesession.SessionID `json:"id"`
	Revision      basesession.Revision  `json:"revision"`
	Title         string                `json:"title,omitempty"`
	CreatedAt     time.Time             `json:"createdAt"`
	UpdatedAt     time.Time             `json:"updatedAt"`
	Configuration SessionConfiguration  `json:"configuration"`
	Transcript    []TranscriptMessage   `json:"transcript,omitempty"`
	RunIDs        []RunID               `json:"runIDs,omitempty"`
	EventSequence uint64                `json:"eventSequence"`
}

type SessionSnapshot struct {
	Session  Session `json:"session"`
	Runs     []Run   `json:"runs"`
	Sequence uint64  `json:"sequence"`
}

type RunSnapshot struct {
	SessionID       basesession.SessionID `json:"sessionID"`
	SessionRevision basesession.Revision  `json:"sessionRevision"`
	Run             Run                   `json:"run"`
}

type SessionListItem struct {
	ID         basesession.SessionID `json:"id"`
	Revision   basesession.Revision  `json:"revision"`
	Title      string                `json:"title,omitempty"`
	UpdatedAt  time.Time             `json:"updatedAt"`
	ActiveRuns []RunID               `json:"activeRuns,omitempty"`
}

type CommandMeta struct {
	ID                      basesession.CommandID `json:"id"`
	ExpectedSessionRevision *basesession.Revision `json:"expectedSessionRevision,omitempty"`
	ExpectedRunRevision     *basesession.Revision `json:"expectedRunRevision,omitempty"`
}

type OperationPreparationFailureDetails struct {
	Code       string                     `json:"code"`
	Message    string                     `json:"message"`
	Resolution OperationResolutionSummary `json:"resolution"`
}

type CommandReceipt struct {
	CommandID                basesession.CommandID               `json:"commandID"`
	Accepted                 bool                                `json:"accepted"`
	Duplicate                bool                                `json:"duplicate,omitempty"`
	SessionID                basesession.SessionID               `json:"sessionID,omitempty"`
	RunID                    RunID                               `json:"runID,omitempty"`
	SessionRevision          basesession.Revision                `json:"sessionRevision,omitempty"`
	RunRevision              basesession.Revision                `json:"runRevision,omitempty"`
	OperationIDs             []basesession.ModelOperationID      `json:"operationIDs,omitempty"`
	ToolCallIDs              []basesession.ToolCallID            `json:"toolCallIDs,omitempty"`
	WaitIDs                  []basesession.WaitID                `json:"waitIDs,omitempty"`
	AlreadyActiveToolCallIDs []basesession.ToolCallID            `json:"alreadyActiveToolCallIDs,omitempty"`
	StarterText              string                              `json:"starterText,omitempty"`
	Message                  string                              `json:"message,omitempty"`
	PreparationFailure       *OperationPreparationFailureDetails `json:"preparationFailure,omitempty"`
}

type CreateSessionCommand struct {
	Meta          CommandMeta           `json:"meta"`
	SessionID     basesession.SessionID `json:"sessionID,omitempty"`
	Title         string                `json:"title,omitempty"`
	Configuration SessionConfiguration  `json:"configuration,omitzero"`
}

type UpdateSessionConfigurationCommand struct {
	Meta          CommandMeta           `json:"meta"`
	SessionID     basesession.SessionID `json:"sessionID"`
	Configuration SessionConfiguration  `json:"configuration"`
}

type RenameSessionCommand struct {
	Meta      CommandMeta           `json:"meta"`
	SessionID basesession.SessionID `json:"sessionID"`
	Title     string                `json:"title"`
}

type DeleteSessionCommand struct {
	Meta      CommandMeta           `json:"meta"`
	SessionID basesession.SessionID `json:"sessionID"`
}

type StartRunCommand struct {
	Meta          CommandMeta             `json:"meta"`
	SessionID     basesession.SessionID   `json:"sessionID"`
	RunID         RunID                   `json:"runID,omitempty"`
	Input         UserInput               `json:"input"`
	Configuration *SessionConfiguration   `json:"configuration,omitempty"`
	Limits        *basesession.TurnLimits `json:"limits,omitempty"`
}

type UpdateContinuationInputCommand struct {
	Meta                  CommandMeta           `json:"meta"`
	SessionID             basesession.SessionID `json:"sessionID"`
	RunID                 RunID                 `json:"runID"`
	ExpectedInputRevision *basesession.Revision `json:"expectedInputRevision,omitempty"`
	Input                 ContinuationInput     `json:"input"`
}

type ContinueRunCommand struct {
	Meta      CommandMeta           `json:"meta"`
	SessionID basesession.SessionID `json:"sessionID"`
	RunID     RunID                 `json:"runID"`
}

type ExecuteCallsCommand struct {
	Meta      CommandMeta              `json:"meta"`
	SessionID basesession.SessionID    `json:"sessionID"`
	RunID     RunID                    `json:"runID"`
	CallIDs   []basesession.ToolCallID `json:"callIDs,omitempty"`
	Continue  bool                     `json:"continue"`
}

type RetryCallCommand struct {
	Meta      CommandMeta            `json:"meta"`
	SessionID basesession.SessionID  `json:"sessionID"`
	RunID     RunID                  `json:"runID"`
	CallID    basesession.ToolCallID `json:"callID"`
}

type SkipCallCommand struct {
	Meta      CommandMeta            `json:"meta"`
	SessionID basesession.SessionID  `json:"sessionID"`
	RunID     RunID                  `json:"runID"`
	CallID    basesession.ToolCallID `json:"callID"`
}

type CompleteCallAsErrorCommand struct {
	Meta      CommandMeta            `json:"meta"`
	SessionID basesession.SessionID  `json:"sessionID"`
	RunID     RunID                  `json:"runID"`
	CallID    basesession.ToolCallID `json:"callID"`
	Error     string                 `json:"error"`
}

type ResolveWaitCommand struct {
	Meta       CommandMeta                `json:"meta"`
	SessionID  basesession.SessionID      `json:"sessionID"`
	RunID      RunID                      `json:"runID"`
	WaitID     basesession.WaitID         `json:"waitID"`
	Resolution basesession.WaitResolution `json:"resolution"`
	Input      json.RawMessage            `json:"input,omitempty"`
}

type SetAutomationHoldCommand struct {
	Meta         CommandMeta                     `json:"meta"`
	SessionID    basesession.SessionID           `json:"sessionID"`
	RunID        RunID                           `json:"runID"`
	Tools        bool                            `json:"tools"`
	Continuation bool                            `json:"continuation"`
	Enabled      bool                            `json:"enabled"`
	Scope        basesession.AutomationHoldScope `json:"scope,omitempty"`
}

type PauseRunCommand struct {
	Meta      CommandMeta           `json:"meta"`
	SessionID basesession.SessionID `json:"sessionID"`
	RunID     RunID                 `json:"runID"`
}

type ResumeRunCommand struct {
	Meta      CommandMeta           `json:"meta"`
	SessionID basesession.SessionID `json:"sessionID"`
	RunID     RunID                 `json:"runID"`
}

type CancelRunCommand struct {
	Meta      CommandMeta           `json:"meta"`
	SessionID basesession.SessionID `json:"sessionID"`
	RunID     RunID                 `json:"runID"`
	Reason    string                `json:"reason,omitempty"`
}

type EditAndResendCommand struct {
	Meta                      CommandMeta                `json:"meta"`
	SessionID                 basesession.SessionID      `json:"sessionID"`
	ReplaceMessageID          string                     `json:"replaceMessageID"`
	RunID                     RunID                      `json:"runID,omitempty"`
	Input                     UserInput                  `json:"input"`
	CarryForwardToolResultIDs []basesession.ToolResultID `json:"carryForwardToolResultIDs,omitempty"`
	Configuration             *SessionConfiguration      `json:"configuration,omitempty"`
	Limits                    *basesession.TurnLimits    `json:"limits,omitempty"`
}
