package session

import (
	"context"
	"strings"
	"time"

	attachmentRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/attachment"
	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
	inferenceSpec "github.com/flexigpt/inference-go/spec"
)

type UserInput struct {
	// MessageID and MessageCreatedAt are runtime-only admission facts. They
	// allocate attachment storage before source capture and are never exposed
	// through the V2 transport contract.
	MessageID        string                                  `json:"-"`
	MessageCreatedAt time.Time                               `json:"-"`
	Text             string                                  `json:"text,omitempty"`
	Attachments      []attachmentRuntime.AttachmentReference `json:"attachments,omitempty"`
	MCPAppContext    []basesession.AppContextUpdate          `json:"mcpAppContext,omitempty"`
	Metadata         jsonutil.CanonicalValue                 `json:"metadata,omitempty"`
}

type ContinuationInput struct {
	Revision         basesession.Revision                    `json:"revision"`
	ConsumedRevision basesession.Revision                    `json:"consumedRevision,omitempty"`
	MessageID        string                                  `json:"messageID,omitempty"`
	MessageCreatedAt time.Time                               `json:"messageCreatedAt,omitzero"`
	Text             string                                  `json:"text,omitempty"`
	Attachments      []attachmentRuntime.AttachmentReference `json:"attachments,omitempty"`
	MCPAppContext    []basesession.AppContextUpdate          `json:"mcpAppContext,omitempty"`
	Configuration    *SessionConfiguration                   `json:"configuration,omitempty"`
	Metadata         jsonutil.CanonicalValue                 `json:"metadata,omitempty"`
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
	ProtocolInputs      []jsonutil.CanonicalValue               `json:"protocolInputs,omitempty"`
	ProtocolOutputs     []jsonutil.CanonicalValue               `json:"protocolOutputs,omitempty"`
	ToolResults         []basesession.ToolResult                `json:"toolResults,omitempty"`
	MCPAppContext       []basesession.AppContextUpdate          `json:"mcpAppContext,omitempty"`

	// InjectedContext is backend-prepared textual context that was sent before
	// this user message, such as Workspace, selected MCP, or approved App
	// context. It is semantic text, not a raw provider input or attachment
	// payload, so durable replay can reconstruct the same conversation shape.
	InjectedContext []string `json:"injectedContext,omitempty"`

	OperationID     basesession.ModelOperationID `json:"operationID,omitempty"`
	Error           *basesession.OperationError  `json:"error,omitempty"`
	Metadata        jsonutil.CanonicalValue      `json:"metadata,omitempty"`
	RuntimeMetadata jsonutil.CanonicalValue      `json:"runtimeMetadata,omitempty"`
}

type ModelOperationInput struct {
	Configuration        SessionConfiguration `json:"configuration"`
	History              []TranscriptMessage  `json:"history"`
	Current              TranscriptMessage    `json:"current"`
	ContinuationRevision basesession.Revision `json:"continuationRevision,omitempty"`
}

type ModelOperation struct {
	ID               basesession.ModelOperationID     `json:"id"`
	State            basesession.ModelOperationState  `json:"state"`
	StartedAt        time.Time                        `json:"startedAt,omitzero"`
	FinishedAt       time.Time                        `json:"finishedAt,omitzero"`
	Automatic        bool                             `json:"automatic,omitempty"`
	Request          ModelOperationInput              `json:"request"`
	StreamedText     string                           `json:"streamedText,omitempty"`
	StreamedThinking string                           `json:"streamedThinking,omitempty"`
	ProtocolOutputs  []jsonutil.CanonicalValue        `json:"protocolOutputs,omitempty"`
	ToolCallIDs      []basesession.ToolCallID         `json:"toolCallIDs,omitempty"`
	Error            *basesession.OperationError      `json:"error,omitempty"`
	Preparation      basesession.OperationPreparation `json:"preparation"`
	Usable           bool                             `json:"usable"`

	// Usage is the provider-reported token usage for this one model
	// operation. It is intentionally separate from Run.Usage, which tracks
	// runtime operation/attempt counts.
	Usage *inferenceSpec.Usage `json:"usage,omitempty"`

	// DebugDetails is the debugger-produced HTTP/provider trace for this one
	// model operation. It is an opaque JSON value so Session does not depend on
	// inference-go/debugclient concrete Go types.
	DebugDetails jsonutil.CanonicalValue `json:"debugDetails,omitempty"`

	// DebugDetailsError reports that a supplied debugger value could not be
	// serialized for durable Session transport. It prevents silent loss.
	DebugDetailsError string                  `json:"debugDetailsError,omitempty"`
	Metadata          jsonutil.CanonicalValue `json:"metadata,omitempty"`
	RuntimeMetadata   jsonutil.CanonicalValue `json:"runtimeMetadata,omitempty"`
}

type Run struct {
	ID                     basesession.TurnID             `json:"id"`
	SessionID              basesession.SessionID          `json:"sessionID"`
	ParentTurnID           basesession.TurnID             `json:"parentTurnID,omitempty"`
	RootTurnID             basesession.TurnID             `json:"rootTurnID,omitempty"`
	Revision               basesession.Revision           `json:"revision"`
	State                  basesession.TurnState          `json:"state"`
	CreatedAt              time.Time                      `json:"createdAt"`
	UpdatedAt              time.Time                      `json:"updatedAt"`
	Driver                 basesession.DriverState        `json:"driver"`
	Configuration          SessionConfiguration           `json:"configuration"`
	SkillSession           basesession.SkillSessionState  `json:"skillSession"`
	Controls               basesession.AutomationControls `json:"controls"`
	Limits                 basesession.TurnLimits         `json:"limits"`
	Usage                  basesession.TurnUsage          `json:"usage"`
	Continuation           ContinuationInput              `json:"continuation"`
	ModelOperations        []ModelOperation               `json:"modelOperations,omitempty"`
	ToolCalls              []basesession.ToolCall         `json:"toolCalls,omitempty"`
	WaitingRequests        []basesession.Wait             `json:"waitingRequests,omitempty"`
	Apps                   []basesession.AppInstance      `json:"apps,omitempty"`
	RequestedCallIDs       []basesession.ToolCallID       `json:"requestedCallIDs,omitempty"`
	ContinuationRequested  bool                           `json:"continuationRequested,omitempty"`
	ActiveModelOperationID basesession.ModelOperationID   `json:"activeModelOperationID,omitempty"`
	Outcome                *basesession.TurnOutcome       `json:"outcome,omitempty"`
	EventSequence          uint64                         `json:"eventSequence"`
}

type Session struct {
	ID            basesession.SessionID `json:"id"`
	Revision      basesession.Revision  `json:"revision"`
	Title         string                `json:"title,omitempty"`
	CreatedAt     time.Time             `json:"createdAt"`
	UpdatedAt     time.Time             `json:"updatedAt"`
	Configuration SessionConfiguration  `json:"configuration"`
	Transcript    []TranscriptMessage   `json:"transcript,omitempty"`
	TurnIDs       []basesession.TurnID  `json:"turnIDs,omitempty"`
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
	ActiveRuns []basesession.TurnID  `json:"activeRuns,omitempty"`
}

type CommandMeta struct {
	ID                      basesession.CommandID `json:"id"`
	ExpectedSessionRevision *basesession.Revision `json:"expectedSessionRevision,omitempty"`
	ExpectedRunRevision     *basesession.Revision `json:"expectedRunRevision,omitempty"`
}

type CommandReceipt struct {
	CommandID                basesession.CommandID                           `json:"commandID"`
	Accepted                 bool                                            `json:"accepted"`
	Duplicate                bool                                            `json:"duplicate,omitempty"`
	SessionID                basesession.SessionID                           `json:"sessionID,omitempty"`
	TurnID                   basesession.TurnID                              `json:"turnID,omitempty"`
	SessionRevision          basesession.Revision                            `json:"sessionRevision,omitempty"`
	RunRevision              basesession.Revision                            `json:"runRevision,omitempty"`
	OperationIDs             []basesession.ModelOperationID                  `json:"operationIDs,omitempty"`
	ToolCallIDs              []basesession.ToolCallID                        `json:"toolCallIDs,omitempty"`
	WaitIDs                  []basesession.WaitID                            `json:"waitIDs,omitempty"`
	AlreadyActiveToolCallIDs []basesession.ToolCallID                        `json:"alreadyActiveToolCallIDs,omitempty"`
	StarterText              string                                          `json:"starterText,omitempty"`
	Message                  string                                          `json:"message,omitempty"`
	PreparationFailure       *basesession.OperationPreparationFailureDetails `json:"preparationFailure,omitempty"`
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
	TurnID        basesession.TurnID      `json:"turnID,omitempty"`
	Input         UserInput               `json:"input"`
	Configuration *SessionConfiguration   `json:"configuration,omitempty"`
	Limits        *basesession.TurnLimits `json:"limits,omitempty"`
}

type UpdateContinuationInputCommand struct {
	Meta                  CommandMeta           `json:"meta"`
	SessionID             basesession.SessionID `json:"sessionID"`
	TurnID                basesession.TurnID    `json:"turnID"`
	ExpectedInputRevision *basesession.Revision `json:"expectedInputRevision,omitempty"`
	Input                 ContinuationInput     `json:"input"`
}

type ContinueRunCommand struct {
	Meta      CommandMeta           `json:"meta"`
	SessionID basesession.SessionID `json:"sessionID"`
	TurnID    basesession.TurnID    `json:"turnID"`
}

type ExecuteCallsCommand struct {
	Meta      CommandMeta              `json:"meta"`
	SessionID basesession.SessionID    `json:"sessionID"`
	TurnID    basesession.TurnID       `json:"turnID"`
	CallIDs   []basesession.ToolCallID `json:"callIDs,omitempty"`
	Continue  bool                     `json:"continue"`
}

type RetryCallCommand struct {
	Meta      CommandMeta            `json:"meta"`
	SessionID basesession.SessionID  `json:"sessionID"`
	TurnID    basesession.TurnID     `json:"turnID"`
	CallID    basesession.ToolCallID `json:"callID"`
}

type SkipCallCommand struct {
	Meta      CommandMeta            `json:"meta"`
	SessionID basesession.SessionID  `json:"sessionID"`
	TurnID    basesession.TurnID     `json:"turnID"`
	CallID    basesession.ToolCallID `json:"callID"`
}

type CompleteCallAsErrorCommand struct {
	Meta      CommandMeta            `json:"meta"`
	SessionID basesession.SessionID  `json:"sessionID"`
	TurnID    basesession.TurnID     `json:"turnID"`
	CallID    basesession.ToolCallID `json:"callID"`
	Error     string                 `json:"error"`
}

type ResolveWaitCommand struct {
	Meta       CommandMeta                `json:"meta"`
	SessionID  basesession.SessionID      `json:"sessionID"`
	TurnID     basesession.TurnID         `json:"turnID"`
	WaitID     basesession.WaitID         `json:"waitID"`
	Resolution basesession.WaitResolution `json:"resolution"`
	Input      jsonutil.CanonicalValue    `json:"input,omitempty"`
}

type SetAutomationHoldCommand struct {
	Meta         CommandMeta                     `json:"meta"`
	SessionID    basesession.SessionID           `json:"sessionID"`
	TurnID       basesession.TurnID              `json:"turnID"`
	Tools        bool                            `json:"tools"`
	Continuation bool                            `json:"continuation"`
	Enabled      bool                            `json:"enabled"`
	Scope        basesession.AutomationHoldScope `json:"scope,omitempty"`
}

type PauseRunCommand struct {
	Meta      CommandMeta           `json:"meta"`
	SessionID basesession.SessionID `json:"sessionID"`
	TurnID    basesession.TurnID    `json:"turnID"`
}

type ResumeRunCommand struct {
	Meta      CommandMeta           `json:"meta"`
	SessionID basesession.SessionID `json:"sessionID"`
	TurnID    basesession.TurnID    `json:"turnID"`
}

type CancelRunCommand struct {
	Meta      CommandMeta           `json:"meta"`
	SessionID basesession.SessionID `json:"sessionID"`
	TurnID    basesession.TurnID    `json:"turnID"`
	Reason    string                `json:"reason,omitempty"`
}

type EditAndResendCommand struct {
	Meta                      CommandMeta                `json:"meta"`
	SessionID                 basesession.SessionID      `json:"sessionID"`
	ReplaceMessageID          string                     `json:"replaceMessageID"`
	TurnID                    basesession.TurnID         `json:"turnID,omitempty"`
	Input                     UserInput                  `json:"input"`
	CarryForwardToolResultIDs []basesession.ToolResultID `json:"carryForwardToolResultIDs,omitempty"`
	Configuration             *SessionConfiguration      `json:"configuration,omitempty"`
	Limits                    *basesession.TurnLimits    `json:"limits,omitempty"`
}

// RuntimeEventKind is the V2 event language. It remains separate from
// BaseSession because V2 exposes Run terminology on this transport.
type RuntimeEventKind string

const (
	RuntimeEventSessionCreated              RuntimeEventKind = "sessionCreated"
	RuntimeEventSessionRenamed              RuntimeEventKind = "sessionRenamed"
	RuntimeEventSessionDeleted              RuntimeEventKind = "sessionDeleted"
	RuntimeEventSessionConfigurationChanged RuntimeEventKind = "sessionConfigurationChanged"
	RuntimeEventRunAccepted                 RuntimeEventKind = "runAccepted"
	RuntimeEventRunStateChanged             RuntimeEventKind = "runStateChanged"
	RuntimeEventModelOperationQueued        RuntimeEventKind = "modelOperationQueued"
	RuntimeEventModelOperationStarted       RuntimeEventKind = "modelOperationStarted"
	RuntimeEventModelOutputAppended         RuntimeEventKind = "modelOutputAppended"
	RuntimeEventModelOperationFinished      RuntimeEventKind = "modelOperationFinished"
	RuntimeEventToolCallProposed            RuntimeEventKind = "toolCallProposed"
	RuntimeEventToolEvaluationStarted       RuntimeEventKind = "toolEvaluationStarted"
	RuntimeEventToolCallsExecutionRequested RuntimeEventKind = "toolCallsExecutionRequested"
	RuntimeEventToolCallRetried             RuntimeEventKind = "toolCallRetried"
	RuntimeEventToolAttemptStarted          RuntimeEventKind = "toolAttemptStarted"
	RuntimeEventToolResultRecorded          RuntimeEventKind = "toolResultRecorded"
	RuntimeEventToolCallFailed              RuntimeEventKind = "toolCallFailed"
	RuntimeEventWaitRequested               RuntimeEventKind = "waitRequested"
	RuntimeEventWaitResolutionRequested     RuntimeEventKind = "waitResolutionRequested"
	RuntimeEventWaitResolved                RuntimeEventKind = "waitResolved"
	RuntimeEventWaitExpired                 RuntimeEventKind = "waitExpired"
	RuntimeEventContinuationUpdated         RuntimeEventKind = "continuationUpdated"
	RuntimeEventContinuationConsumed        RuntimeEventKind = "continuationConsumed"
	RuntimeEventAutomationChanged           RuntimeEventKind = "automationChanged"
	RuntimeEventSkillSessionChanged         RuntimeEventKind = "skillSessionChanged"
	RuntimeEventRunCompleted                RuntimeEventKind = "runCompleted"
	RuntimeEventRunFailed                   RuntimeEventKind = "runFailed"
	RuntimeEventRunCancelled                RuntimeEventKind = "runCancelled"
	RuntimeEventRecoveryApplied             RuntimeEventKind = "recoveryApplied"
	RuntimeEventModelOperationPrepared      RuntimeEventKind = "modelOperationPrepared"
	RuntimeEventAppInstanceCreated          RuntimeEventKind = "appInstanceCreated"
	RuntimeEventAppViewOpened               RuntimeEventKind = "appViewOpened"
	RuntimeEventAppContextStaged            RuntimeEventKind = "appContextStaged"
)

// RuntimeEvent is a V2 transport projection of a BaseSession event.
type RuntimeEvent struct {
	SessionID     basesession.SessionID        `json:"sessionID"`
	TurnID        basesession.TurnID           `json:"turnID,omitempty"`
	Sequence      uint64                       `json:"sequence"`
	RunSequence   uint64                       `json:"runSequence,omitempty"`
	CommandID     basesession.CommandID        `json:"commandID,omitempty"`
	OperationID   basesession.ModelOperationID `json:"operationID,omitempty"`
	ToolCallID    basesession.ToolCallID       `json:"toolCallID,omitempty"`
	ToolAttemptID basesession.ToolAttemptID    `json:"toolAttemptID,omitempty"`
	WaitID        basesession.WaitID           `json:"waitID,omitempty"`
	Kind          RuntimeEventKind             `json:"kind"`
	At            time.Time                    `json:"at"`
	Data          jsonutil.CanonicalValue      `json:"data,omitempty"`
}

// EventPublisher is V2-only because its event payload retains V2 wire names.
type EventPublisher interface {
	PublishRuntimeEvent(ctx context.Context, e RuntimeEvent) error
}

type eventPublisherAdapter struct {
	inner EventPublisher
}

// AdaptEventPublisher converts the V2 event transport port to BaseSession.
// It is required because V2 event names and JSON fields differ on the wire.
func AdaptEventPublisher(value EventPublisher) basesession.EventPublisher {
	if value == nil {
		return nil
	}
	return eventPublisherAdapter{inner: value}
}

func (a eventPublisherAdapter) PublishRuntimeEvent(
	ctx context.Context,
	event basesession.RuntimeEvent,
) error {
	return a.inner.PublishRuntimeEvent(ctx, v2RuntimeEventFromBase(event))
}

// CapabilitySelection is retained only for the V2 wire shape. Direct
// capabilities are not accepted. Tool selections must reference a durable
// Artifact-backed Tool.
type CapabilitySelection struct {
	Artifact *basesession.ArtifactSelection `json:"artifact,omitempty"`
}

func (s CapabilitySelection) CanonicalKey() string {
	if s.Artifact != nil {
		return s.Artifact.CanonicalKey()
	}
	return ""
}

type ToolSelectionIntent struct {
	Key           string                  `json:"key,omitempty"`
	Capability    CapabilitySelection     `json:"capability"`
	AutoExecute   *bool                   `json:"autoExecute,omitempty"`
	UserArguments jsonutil.CanonicalValue `json:"userArguments,omitempty"`
}

func (s ToolSelectionIntent) CanonicalKey() string {
	if strings.TrimSpace(s.Key) != "" {
		return s.Key
	}
	return s.Capability.CanonicalKey()
}

type ToolOverride struct {
	Key   string                             `json:"key"`
	Mode  basesession.CollectionOverrideMode `json:"mode"`
	Value *ToolSelectionIntent               `json:"value,omitempty"`
}

type SessionConfiguration struct {
	Agent          *basesession.ArtifactSelection        `json:"agent,omitempty"`
	Workspace      *basesession.WorkspaceSelectionIntent `json:"workspace,omitempty"`
	Model          *basesession.ArtifactSelection        `json:"model,omitempty"`
	ModelOverrides basesession.ModelDefaultsOverride     `json:"modelOverrides,omitzero"`

	Instructions []basesession.InstructionOverride `json:"instructions,omitempty"`
	Tools        []ToolOverride                    `json:"tools,omitempty"`
	Skills       []basesession.ArtifactOverride    `json:"skills,omitempty"`
	ActiveSkills []basesession.ActiveSkillOverride `json:"activeSkills,omitempty"`
	MCP          []basesession.MCPServerOverride   `json:"mcp,omitempty"`

	History  basesession.HistorySelection `json:"history,omitzero"`
	Metadata jsonutil.CanonicalValue      `json:"metadata,omitempty"`
}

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
