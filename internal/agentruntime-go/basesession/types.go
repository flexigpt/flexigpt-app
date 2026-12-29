package basesession

import (
	"context"
	"time"

	attachmentRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/attachment"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
	inferenceSpec "github.com/flexigpt/inference-go/spec"
)

const SchemaVersion = "session-runtime/workflowsession"

type (
	SessionID        string
	TurnID           string
	MessageID        string
	CommandID        string
	ModelOperationID string
	ToolCallID       string
	ToolAttemptID    string
	ToolResultID     string
	WaitID           string
	AppInstanceID    string
	AppViewID        string
	Revision         uint64
)

type SessionAvailability string

const (
	SessionAvailabilityAvailable   SessionAvailability = "available"
	SessionAvailabilityDeleted     SessionAvailability = "deleted"
	SessionAvailabilityUnavailable SessionAvailability = "unavailable"
)

type TurnOwnerCategory string

const (
	TurnOwnerCategoryNormal   TurnOwnerCategory = "normal"
	TurnOwnerCategoryExternal TurnOwnerCategory = "external"
)

// TurnOwner identifies the durable owner of a coherent interaction. BaseSession
// accepts external owner categories without importing WorkflowSession types.
type TurnOwner struct {
	Category TurnOwnerCategory `json:"category,omitempty"`
	ID       string            `json:"id,omitempty"`
}

// InteractionScope selects the transcript boundary of a Turn. Normal Turns
// use the Session conversation. Isolated Turns retain their own transcript.
type InteractionScope struct {
	ID       string `json:"id,omitempty"`
	Isolated bool   `json:"isolated,omitempty"`
}

type TurnExecutionMode string

const (
	TurnExecutionModeAgent       TurnExecutionMode = "agent"
	TurnExecutionModeSingleModel TurnExecutionMode = "singleModel"
)

type TurnExecutionPolicy struct {
	Mode TurnExecutionMode `json:"mode,omitempty"`
}

func (id SessionID) String() string        { return string(id) }
func (id TurnID) String() string           { return string(id) }
func (id MessageID) String() string        { return string(id) }
func (id ModelOperationID) String() string { return string(id) }
func (id ToolCallID) String() string       { return string(id) }
func (id WaitID) String() string           { return string(id) }

type MessageRole string

const (
	MessageRoleSystem    MessageRole = "system"
	MessageRoleDeveloper MessageRole = "developer"
	MessageRoleUser      MessageRole = "user"
	MessageRoleAssistant MessageRole = "assistant"
	MessageRoleTool      MessageRole = "tool"
)

type MessageStatus string

const (
	MessageStatusAccepted     MessageStatus = "accepted"
	MessageStatusContinuation MessageStatus = "continuation"
	MessageStatusCompleted    MessageStatus = "completed"
	MessageStatusFailed       MessageStatus = "failed"
	MessageStatusCancelled    MessageStatus = "cancelled"
	MessageStatusUncertain    MessageStatus = "uncertain"
	MessageStatusInterrupted  MessageStatus = "interrupted"
)

type TurnState string

const (
	TurnStateQueued     TurnState = "queued"
	TurnStateRunning    TurnState = "running"
	TurnStateWaiting    TurnState = "waiting"
	TurnStatePaused     TurnState = "paused"
	TurnStateCancelling TurnState = "cancelling"
	TurnStateCompleted  TurnState = "completed"
	TurnStateFailed     TurnState = "failed"
	TurnStateCancelled  TurnState = "cancelled"
)

func (s TurnState) Terminal() bool {
	switch s {
	case TurnStateCompleted, TurnStateFailed, TurnStateCancelled:
		return true
	default:
		return false
	}
}

type ModelOperationState string

const (
	ModelOperationStateQueued      ModelOperationState = "queued"
	ModelOperationStatePreparing   ModelOperationState = "preparing"
	ModelOperationStateRunning     ModelOperationState = "running"
	ModelOperationStateCompleted   ModelOperationState = "completed"
	ModelOperationStateFailed      ModelOperationState = "failed"
	ModelOperationStateInterrupted ModelOperationState = "interrupted"
	ModelOperationStateCancelled   ModelOperationState = "cancelled"
)

func (s ModelOperationState) Terminal() bool {
	switch s {
	case ModelOperationStateCompleted,
		ModelOperationStateFailed,
		ModelOperationStateInterrupted,
		ModelOperationStateCancelled:
		return true
	default:
		return false
	}
}

type ToolCallState string

const (
	ToolCallStateProposed         ToolCallState = "proposed"
	ToolCallStatePending          ToolCallState = "pending"
	ToolCallStateEvaluationQueued ToolCallState = "evaluationQueued"
	ToolCallStateEvaluating       ToolCallState = "evaluating"
	ToolCallStateReady            ToolCallState = "ready"
	ToolCallStateExecutionQueued  ToolCallState = "executionQueued"
	ToolCallStateWaiting          ToolCallState = "waiting"
	ToolCallStateRunning          ToolCallState = "running"
	ToolCallStateResolved         ToolCallState = "resolved"
	ToolCallStateFailed           ToolCallState = "failed"
	ToolCallStateBlocked          ToolCallState = "blocked"
	ToolCallStateUncertain        ToolCallState = "uncertain"
	ToolCallStateCancelled        ToolCallState = "cancelled"
	ToolCallStateObserved         ToolCallState = "observed"
)

type ToolAttemptState string

const (
	ToolAttemptStateQueued    ToolAttemptState = "queued"
	ToolAttemptStateRunning   ToolAttemptState = "running"
	ToolAttemptStateCompleted ToolAttemptState = "completed"
	ToolAttemptStateFailed    ToolAttemptState = "failed"
	ToolAttemptStateCancelled ToolAttemptState = "cancelled"
	ToolAttemptStateUncertain ToolAttemptState = "uncertain"
)

type ToolOutputKind string

const (
	ToolOutputKindSuccess ToolOutputKind = "success"
	ToolOutputKindError   ToolOutputKind = "error"
	ToolOutputKindSkipped ToolOutputKind = "skipped"
)

type ToolResultKind string

const (
	ToolResultKindSuccess   ToolResultKind = "success"
	ToolResultKindError     ToolResultKind = "error"
	ToolResultKindSkipped   ToolResultKind = "skipped"
	ToolResultKindUncertain ToolResultKind = "uncertain"
)

type ToolBindingKind string

const (
	ToolBindingKindGo         ToolBindingKind = "go"
	ToolBindingKindMCP        ToolBindingKind = "mcp"
	ToolBindingKindSkill      ToolBindingKind = "skill"
	ToolBindingKindProvider   ToolBindingKind = "provider"
	ToolBindingKindUnresolved ToolBindingKind = "unresolved"
)

type ToolCallSource string

const (
	ToolCallSourceModel      ToolCallSource = "model"
	ToolCallSourceUser       ToolCallSource = "user"
	ToolCallSourceApp        ToolCallSource = "app"
	ToolCallSourceAutomation ToolCallSource = "automation"
)

type WaitKind string

const (
	WaitKindApproval            WaitKind = "approval"
	WaitKindManualToolExecution WaitKind = "manualToolExecution"
	WaitKindUserInput           WaitKind = "userInput"
	WaitKindConfiguration       WaitKind = "configuration"
	WaitKindAuthentication      WaitKind = "authentication"
	WaitKindContinuationReview  WaitKind = "continuationReview"
	WaitKindRecovery            WaitKind = "recovery"
)

type WaitStatus string

const (
	WaitStatusPending   WaitStatus = "pending"
	WaitStatusResolving WaitStatus = "resolving"
	WaitStatusResolved  WaitStatus = "resolved"
	WaitStatusExpired   WaitStatus = "expired"
	WaitStatusCancelled WaitStatus = "cancelled"
	WaitStatusInvalid   WaitStatus = "invalid"
)

type WaitResolution string

const (
	WaitResolutionApproveOnce   WaitResolution = "approveOnce"
	WaitResolutionApproveAlways WaitResolution = "approveAlways"
	WaitResolutionDenyOnce      WaitResolution = "denyOnce"
	WaitResolutionDenyAlways    WaitResolution = "denyAlways"
	WaitResolutionContinue      WaitResolution = "continue"
	WaitResolutionCancel        WaitResolution = "cancel"
)

type AutomationHoldScope string

const (
	AutomationHoldOneBatch   AutomationHoldScope = "oneBatch"
	AutomationHoldIndefinite AutomationHoldScope = "indefinite"
)

type AttachmentAdmissionRequest struct {
	Owner      attachmentRuntime.AttachmentStorageOwner `json:"owner"`
	References []attachmentRuntime.AttachmentReference  `json:"references"`
}

type AttachmentAdmission interface {
	AdmitAttachments(
		ctx context.Context,
		request AttachmentAdmissionRequest,
	) ([]attachmentRuntime.AttachmentHandle, error)
}

// AttachmentContentReadRequest is an explicit content-bearing request.
// Normal Session snapshots and runtime events return AttachmentHandle values
// only. This request reads the immutable representation captured at admission.
type AttachmentContentReadRequest struct {
	Handle attachmentRuntime.AttachmentHandle `json:"handle"`
}

type AttachmentContentReadResult struct {
	Handle  attachmentRuntime.AttachmentHandle `json:"handle"`
	Content attachmentRuntime.ContentBlock     `json:"content"`
}

type HistorySelection struct {
	All                      bool `json:"all,omitempty"`
	IncludePreviousUserTurns int  `json:"includePreviousUserTurns,omitempty"`
}

type ArtifactReference struct {
	RootID     string `json:"rootID"`
	ArtifactID string `json:"artifactID"`
}

type ArtifactSelection struct {
	RootID           string `json:"rootID"`
	ArtifactID       string `json:"artifactID"`
	ExpectedRevision uint64 `json:"expectedRevision,omitempty"`
	ExpectedDigest   string `json:"expectedDigest,omitempty"`
}

func (s ArtifactSelection) CanonicalKey() string {
	return "artifact:" + s.RootID + ":" + s.ArtifactID
}

func (s ArtifactSelection) Reference() ArtifactReference {
	return ArtifactReference{
		RootID:     s.RootID,
		ArtifactID: s.ArtifactID,
	}
}

type ArtifactPin struct {
	RootID     string `json:"rootID"`
	ArtifactID string `json:"artifactID"`
	Revision   uint64 `json:"revision"`
	Digest     string `json:"digest"`
}

func (p ArtifactPin) Selection() ArtifactSelection {
	return ArtifactSelection{
		RootID:           p.RootID,
		ArtifactID:       p.ArtifactID,
		ExpectedRevision: p.Revision,
		ExpectedDigest:   p.Digest,
	}
}

type ToolSelection struct {
	Artifact      ArtifactSelection       `json:"artifact"`
	UserArguments jsonutil.CanonicalValue `json:"userArguments,omitempty"`
	AutoExecute   *bool                   `json:"autoExecute,omitempty"`
}

// MessageSourceReference is a BaseSession-neutral provenance link for a
// user-authored message. WorkflowSession uses it for result-derived drafts
// without making BaseSession depend on Workflow types.
type MessageSourceReference struct {
	Namespace string `json:"namespace"`
	Kind      string `json:"kind"`
	Reference string `json:"reference"`
}

// SessionInitializationIntent is an opaque application coordination marker.
// BaseSession persists and restores it but does not interpret its payload.
type SessionInitializationIntent struct {
	CommandID CommandID               `json:"commandID"`
	Kind      string                  `json:"kind"`
	Payload   jsonutil.CanonicalValue `json:"payload"`
}

type SkillSelectionState struct {
	Enabled []ArtifactPin `json:"enabled,omitempty"`
	Active  []ArtifactPin `json:"active,omitempty"`
}

type UserInput struct {
	// AttachmentReferences are command-only source references. Runtime captures
	// them into Attachments and clears them before it checkpoints a Session.
	MessageID            MessageID                               `json:"-"`
	MessageCreatedAt     time.Time                               `json:"-"`
	Text                 string                                  `json:"text,omitempty"`
	Attachments          []attachmentRuntime.AttachmentHandle    `json:"attachments,omitempty"`
	AttachmentReferences []attachmentRuntime.AttachmentReference `json:"attachmentReferences,omitempty"`
	AppContext           []AppContextUpdate                      `json:"appContext,omitempty"`
	Source               *MessageSourceReference                 `json:"source,omitempty"`
	Metadata             jsonutil.CanonicalValue                 `json:"metadata,omitempty"`
}

type ExternalTurnInput struct {
	History []ConversationMessage `json:"history,omitempty"`
	Current ConversationMessage   `json:"current"`
}

type Continuation struct {
	Revision             Revision                                `json:"revision"`
	ConsumedRevision     Revision                                `json:"consumedRevision,omitempty"`
	MessageID            MessageID                               `json:"messageID,omitempty"`
	MessageCreatedAt     time.Time                               `json:"messageCreatedAt,omitzero"`
	Text                 string                                  `json:"text,omitempty"`
	Attachments          []attachmentRuntime.AttachmentHandle    `json:"attachments,omitempty"`
	AttachmentReferences []attachmentRuntime.AttachmentReference `json:"attachmentReferences,omitempty"`
	AppContext           []AppContextUpdate                      `json:"appContext,omitempty"`
	Defaults             *SessionConfiguration                   `json:"defaults,omitempty"`
	Metadata             jsonutil.CanonicalValue                 `json:"metadata,omitempty"`
	UpdatedAt            time.Time                               `json:"updatedAt,omitzero"`
}

type Conversation struct {
	Revision Revision              `json:"revision"`
	Epoch    Revision              `json:"epoch"`
	Messages []ConversationMessage `json:"messages"`
}

type ConversationMessage struct {
	InputOwner           *TurnOwner                              `json:"inputOwner,omitempty"`
	Provenance           *MessageProvenance                      `json:"provenance,omitempty"`
	ID                   MessageID                               `json:"id"`
	CreatedAt            time.Time                               `json:"createdAt"`
	Role                 MessageRole                             `json:"role"`
	Status               string                                  `json:"status,omitempty"`
	Text                 string                                  `json:"text,omitempty"`
	Attachments          []attachmentRuntime.AttachmentHandle    `json:"attachments,omitempty"`
	AttachmentReferences []attachmentRuntime.AttachmentReference `json:"-"`
	AttachmentsHydrated  bool                                    `json:"attachmentsHydrated,omitempty"`
	ProtocolInputs       []jsonutil.CanonicalValue               `json:"protocolInputs,omitempty"`
	ProtocolOutputs      []jsonutil.CanonicalValue               `json:"protocolOutputs,omitempty"`
	ToolResults          []ToolResult                            `json:"toolResults,omitempty"`
	AppContext           []AppContextUpdate                      `json:"appContext,omitempty"`
	InjectedContext      []string                                `json:"injectedContext,omitempty"`
	ModelOperationID     ModelOperationID                        `json:"modelOperationID,omitempty"`
	Source               *MessageSourceReference                 `json:"source,omitempty"`
	Error                *OperationError                         `json:"error,omitempty"`
	Metadata             jsonutil.CanonicalValue                 `json:"metadata,omitempty"`
	RuntimeMetadata      jsonutil.CanonicalValue                 `json:"runtimeMetadata,omitempty"`
}

type OperationError struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}

type ToolBinding struct {
	Kind ToolBindingKind         `json:"kind"`
	Data jsonutil.CanonicalValue `json:"data,omitempty"`
}

type ToolResult struct {
	ID             ToolResultID                        `json:"id"`
	AttemptID      ToolAttemptID                       `json:"attemptID,omitempty"`
	CallID         ToolCallID                          `json:"callID"`
	ProviderCallID string                              `json:"providerCallID,omitempty"`
	Name           string                              `json:"name"`
	ChoiceID       string                              `json:"choiceID,omitempty"`
	Type           inferenceSpec.ToolType              `json:"type,omitempty"`
	Kind           ToolResultKind                      `json:"kind"`
	Text           string                              `json:"text,omitempty"`
	Contents       []inferenceSpec.ToolOutputItemUnion `json:"contents,omitempty"`
	Structured     jsonutil.CanonicalValue             `json:"structured,omitempty"`
	App            jsonutil.CanonicalValue             `json:"app,omitempty"`
	Error          string                              `json:"error,omitempty"`
	AppInstanceID  AppInstanceID                       `json:"appInstanceID,omitempty"`
	CreatedAt      time.Time                           `json:"createdAt"`
}

type ToolAttempt struct {
	ID         ToolAttemptID    `json:"id"`
	CallID     ToolCallID       `json:"callID"`
	State      ToolAttemptState `json:"state"`
	Automatic  bool             `json:"automatic"`
	StartedAt  time.Time        `json:"startedAt,omitzero"`
	FinishedAt time.Time        `json:"finishedAt,omitzero"`
	Error      string           `json:"error,omitempty"`
	Uncertain  bool             `json:"uncertain,omitempty"`
}

type ToolCall struct {
	// ID is unique only within its owning Base Turn. Public response callers
	// must combine it with the owning response identity.
	ID                    ToolCallID              `json:"id"`
	OriginOperationID     ModelOperationID        `json:"originOperationID"`
	ProviderCallID        string                  `json:"providerCallID,omitempty"`
	Name                  string                  `json:"name"`
	ChoiceID              string                  `json:"choiceID,omitempty"`
	DisplayName           string                  `json:"displayName,omitempty"`
	Description           string                  `json:"description,omitempty"`
	Type                  inferenceSpec.ToolType  `json:"type,omitempty"`
	Arguments             jsonutil.CanonicalValue `json:"arguments,omitempty"`
	Binding               ToolBinding             `json:"binding"`
	Required              bool                    `json:"required"`
	ProviderManaged       bool                    `json:"providerManaged,omitempty"`
	Automatic             bool                    `json:"automatic,omitempty"`
	Source                ToolCallSource          `json:"source,omitempty"`
	AppInstanceID         AppInstanceID           `json:"appInstanceID,omitempty"`
	State                 ToolCallState           `json:"state"`
	Attempts              []ToolAttempt           `json:"attempts,omitempty"`
	Results               []ToolResult            `json:"results,omitempty"`
	SelectedResultID      ToolResultID            `json:"selectedResultID,omitempty"`
	WaitID                WaitID                  `json:"waitID,omitempty"`
	LastFailure           string                  `json:"lastFailure,omitempty"`
	ConsumedByOperationID ModelOperationID        `json:"consumedByOperationID,omitempty"`
	Authorization         jsonutil.CanonicalValue `json:"-"`
}

type ToolCallProposal struct {
	ID              ToolCallID              `json:"id,omitempty"`
	ProviderCallID  string                  `json:"providerCallID,omitempty"`
	Name            string                  `json:"name"`
	ChoiceID        string                  `json:"choiceID,omitempty"`
	DisplayName     string                  `json:"displayName,omitempty"`
	Description     string                  `json:"description,omitempty"`
	Type            inferenceSpec.ToolType  `json:"type,omitempty"`
	Arguments       jsonutil.CanonicalValue `json:"arguments,omitempty"`
	Binding         ToolBinding             `json:"binding"`
	Required        bool                    `json:"required"`
	ProviderManaged bool                    `json:"providerManaged,omitempty"`
	Automatic       bool                    `json:"automatic,omitempty"`
	Source          ToolCallSource          `json:"source,omitempty"`
	Error           string                  `json:"error,omitempty"`
}

// PreparedToolChoice is an immutable provider Tool choice and its Base-owned
// binding. Source planning can capture this value before an externally owned
// Turn is admitted. BaseSession remains the only owner of provider execution
// and model-originated Tool lifecycle.
type PreparedToolChoice struct {
	Choice   jsonutil.CanonicalValue `json:"choice"`
	Proposal ToolCallProposal        `json:"proposal"`
}

// CapturedInvocation contains source facts that must be consumed by Base
// preparation without rebuilding a Workflow-selected request from live
// Agent, Workspace, or MCP graphs.
type CapturedInvocation struct {
	ToolChoices       []PreparedToolChoice        `json:"toolChoices,omitempty"`
	ContributionOrder []PreparedContributionOrder `json:"contributionOrder,omitempty"`
	SourceDiagnostics []ResolutionDiagnostic      `json:"sourceDiagnostics,omitempty"`
}

type Wait struct {
	ID                 WaitID                  `json:"id"`
	Kind               WaitKind                `json:"kind"`
	Status             WaitStatus              `json:"status"`
	OperationID        ModelOperationID        `json:"operationID,omitempty"`
	ToolCallID         ToolCallID              `json:"toolCallID,omitempty"`
	Summary            jsonutil.CanonicalValue `json:"summary,omitempty"`
	InputSchema        jsonutil.CanonicalValue `json:"inputSchema,omitempty"`
	AllowedResolutions []WaitResolution        `json:"allowedResolutions,omitempty"`
	CreatedAt          time.Time               `json:"createdAt"`
	UpdatedAt          time.Time               `json:"updatedAt"`
	ExpiresAt          *time.Time              `json:"expiresAt,omitempty"`
	Error              string                  `json:"error,omitempty"`
}

type AutomationHold struct {
	Enabled           bool                `json:"enabled"`
	Scope             AutomationHoldScope `json:"scope,omitempty"`
	TargetOperationID ModelOperationID    `json:"targetOperationID,omitempty"`
	SetByCommandID    CommandID           `json:"setByCommandID,omitempty"`
}

type AutomationControls struct {
	AutomaticTools        AutomationHold `json:"automaticTools"`
	AutomaticContinuation AutomationHold `json:"automaticContinuation"`
	Paused                bool           `json:"paused"`
	CancellationRequested bool           `json:"cancellationRequested"`
}

type SkillSessionState struct {
	ID                    string              `json:"id,omitempty"`
	Generation            Revision            `json:"generation"`
	EstablishedGeneration Revision            `json:"establishedGeneration,omitempty"`
	Enabled               []ArtifactReference `json:"enabled,omitempty"`
	Active                []ArtifactReference `json:"active,omitempty"`
}

type TurnLimits struct {
	MaxModelOperations int `json:"maxModelOperations,omitempty"`
	MaxToolAttempts    int `json:"maxToolAttempts,omitempty"`
}

type TurnUsage struct {
	ModelOperations int `json:"modelOperations"`
	ToolAttempts    int `json:"toolAttempts"`
}

type TurnOutcomeKind string

const (
	TurnOutcomeCompleted TurnOutcomeKind = "completed"
	TurnOutcomeFailed    TurnOutcomeKind = "failed"
	TurnOutcomeCancelled TurnOutcomeKind = "cancelled"
)

type TurnOutcome struct {
	Kind    TurnOutcomeKind `json:"kind"`
	Code    string          `json:"code,omitempty"`
	Message string          `json:"message,omitempty"`
}

type DriverState struct {
	Kind    string                  `json:"kind"`
	Version uint32                  `json:"version"`
	Data    jsonutil.CanonicalValue `json:"data,omitempty"`
}

type ModelOperation struct {
	ID                      ModelOperationID          `json:"id"`
	State                   ModelOperationState       `json:"state"`
	StartedAt               time.Time                 `json:"startedAt,omitzero"`
	FinishedAt              time.Time                 `json:"finishedAt,omitzero"`
	Automatic               bool                      `json:"automatic,omitempty"`
	Defaults                SessionConfiguration      `json:"defaults"`
	History                 []ConversationMessage     `json:"history,omitempty"`
	Current                 ConversationMessage       `json:"current"`
	CapturedInvocation      *CapturedInvocation       `json:"capturedInvocation,omitempty"`
	ContinuationRevision    Revision                  `json:"continuationRevision,omitempty"`
	ReusesConversationInput bool                      `json:"reusesConversationInput,omitempty"`
	StreamedText            string                    `json:"streamedText,omitempty"`
	StreamedThinking        string                    `json:"streamedThinking,omitempty"`
	AssistantMessageID      MessageID                 `json:"assistantMessageID,omitempty"`
	AssistantMessageStatus  string                    `json:"assistantMessageStatus,omitempty"`
	ProtocolOutputs         []jsonutil.CanonicalValue `json:"protocolOutputs,omitempty"`
	ToolCallIDs             []ToolCallID              `json:"toolCallIDs,omitempty"`
	Error                   *OperationError           `json:"error,omitempty"`
	Preparation             OperationPreparation      `json:"preparation"`
	Usable                  bool                      `json:"usable"`
	Usage                   *inferenceSpec.Usage      `json:"usage,omitempty"`
	DebugDetails            jsonutil.CanonicalValue   `json:"debugDetails,omitempty"`
	DebugDetailsError       string                    `json:"debugDetailsError,omitempty"`
	Metadata                jsonutil.CanonicalValue   `json:"metadata,omitempty"`
	RuntimeMetadata         jsonutil.CanonicalValue   `json:"runtimeMetadata,omitempty"`
}

// RecordedModelOperationToolChoice is the safe presentation subset of an
// accepted provider Tool choice. It deliberately omits arguments and binding
// data because those values can contain internal execution details.
type RecordedModelOperationToolChoice struct {
	Name            string                 `json:"name"`
	ChoiceID        string                 `json:"choiceID,omitempty"`
	DisplayName     string                 `json:"displayName,omitempty"`
	Description     string                 `json:"description,omitempty"`
	Type            inferenceSpec.ToolType `json:"type,omitempty"`
	Required        bool                   `json:"required"`
	ProviderManaged bool                   `json:"providerManaged"`
	Automatic       bool                   `json:"automatic"`
}

// RecordedModelOperationFacts is the safe public inspection projection for a
// durable ModelOperation. It intentionally excludes provider protocol output,
// debug blobs, runtime configuration, Tool binding data, and opaque metadata.
type RecordedModelOperationFacts struct {
	OperationID      ModelOperationID                   `json:"operationID"`
	State            ModelOperationState                `json:"state"`
	StartedAt        time.Time                          `json:"startedAt,omitzero"`
	FinishedAt       time.Time                          `json:"finishedAt,omitzero"`
	Automatic        bool                               `json:"automatic"`
	Usable           bool                               `json:"usable"`
	Error            *OperationError                    `json:"error,omitempty"`
	RuntimeModel     *ModelRuntimeIdentity              `json:"runtimeModel,omitempty"`
	PreparationState PreparationState                   `json:"preparationState"`
	Resolution       OperationResolutionSummary         `json:"resolution"`
	EffectiveSkills  []ArtifactReference                `json:"effectiveSkills,omitempty"`
	ActiveSkills     []ArtifactReference                `json:"activeSkills,omitempty"`
	ToolChoices      []RecordedModelOperationToolChoice `json:"toolChoices,omitempty"`
	Usage            *inferenceSpec.Usage               `json:"usage,omitempty"`
}

type Turn struct {
	ID                     TurnID                `json:"id"`
	SessionID              SessionID             `json:"sessionID"`
	ParentTurnID           TurnID                `json:"parentTurnID"`
	RootTurnID             TurnID                `json:"rootTurnID"`
	Owner                  TurnOwner             `json:"owner"`
	Scope                  InteractionScope      `json:"scope"`
	Policy                 TurnExecutionPolicy   `json:"policy"`
	Transcript             []ConversationMessage `json:"transcript"`
	Revision               Revision              `json:"revision"`
	State                  TurnState             `json:"state"`
	CreatedAt              time.Time             `json:"createdAt"`
	UpdatedAt              time.Time             `json:"updatedAt"`
	Driver                 DriverState           `json:"driver"`
	Defaults               SessionConfiguration  `json:"defaults"`
	SkillState             SkillSessionState     `json:"skillState"`
	Controls               AutomationControls    `json:"controls"`
	Limits                 TurnLimits            `json:"limits"`
	Usage                  TurnUsage             `json:"usage"`
	Continuation           Continuation          `json:"continuation"`
	ModelOperations        []ModelOperation      `json:"modelOperations,omitempty"`
	ToolCalls              []ToolCall            `json:"toolCalls,omitempty"`
	Waits                  []Wait                `json:"waits,omitempty"`
	Apps                   []AppInstance         `json:"apps,omitempty"`
	RequestedToolCallIDs   []ToolCallID          `json:"requestedToolCallIDs,omitempty"`
	ContinuationRequested  bool                  `json:"continuationRequested,omitempty"`
	ActiveModelOperationID ModelOperationID      `json:"activeModelOperationID,omitempty"`
	Outcome                *TurnOutcome          `json:"outcome,omitempty"`
	EventSequence          uint64                `json:"eventSequence"`
}

// Session is the canonical durable normal-session aggregate.
type Session struct {
	ID             SessionID                    `json:"id"`
	Revision       Revision                     `json:"revision"`
	Title          string                       `json:"title,omitempty"`
	Owner          SessionOwner                 `json:"owner,omitempty"`
	CreatedAt      time.Time                    `json:"createdAt"`
	UpdatedAt      time.Time                    `json:"updatedAt"`
	Defaults       SessionConfiguration         `json:"defaults"`
	PendingInput   *PendingUserInput            `json:"pendingInput,omitempty"`
	Conversation   Conversation                 `json:"conversation"`
	Turns          []Turn                       `json:"turns"`
	EventSequence  uint64                       `json:"eventSequence"`
	Commands       []CommandRecord              `json:"commands,omitempty"`
	Initialization *SessionInitializationIntent `json:"initialization,omitempty"`
}

type SessionSnapshot struct {
	Session  Session `json:"session"`
	Turns    []Turn  `json:"turns"`
	Sequence uint64  `json:"sequence"`
}

type TurnSnapshot struct {
	SessionID            SessionID            `json:"sessionID"`
	SessionRevision      Revision             `json:"sessionRevision"`
	SessionEventSequence uint64               `json:"sessionEventSequence"`
	ConversationBoundary ConversationBoundary `json:"conversationBoundary"`
	Turn                 Turn                 `json:"turn"`
}

type SessionListItem struct {
	ID          SessionID    `json:"id"`
	Revision    Revision     `json:"revision"`
	Title       string       `json:"title,omitempty"`
	Owner       SessionOwner `json:"owner,omitempty"`
	CreatedAt   time.Time    `json:"createdAt"`
	UpdatedAt   time.Time    `json:"updatedAt"`
	TurnCount   int          `json:"turnCount"`
	ActiveTurns []TurnID     `json:"activeTurns,omitempty"`
}

type TurnListItem struct {
	ID               TurnID       `json:"id"`
	SessionID        SessionID    `json:"sessionID"`
	Revision         Revision     `json:"revision"`
	State            TurnState    `json:"state"`
	CreatedAt        time.Time    `json:"createdAt"`
	UpdatedAt        time.Time    `json:"updatedAt"`
	PendingWaitCount int          `json:"pendingWaitCount"`
	Outcome          *TurnOutcome `json:"outcome,omitempty"`
}

type ConversationProjection struct {
	SchemaVersion     string                `json:"schemaVersion"`
	SessionID         SessionID             `json:"sessionID"`
	SessionRevision   Revision              `json:"sessionRevision"`
	Title             string                `json:"title,omitempty"`
	CreatedAt         time.Time             `json:"createdAt"`
	UpdatedAt         time.Time             `json:"updatedAt"`
	Messages          []ConversationMessage `json:"messages"`
	AssociatedTurnIDs []TurnID              `json:"associatedTurnIDs,omitempty"`
}

type CommandRecord struct {
	ID          CommandID      `json:"id"`
	Fingerprint string         `json:"fingerprint"`
	Receipt     CommandReceipt `json:"receipt"`
	RecordedAt  time.Time      `json:"recordedAt"`
}

type CommandMeta struct {
	ID                      CommandID `json:"id"`
	ExpectedSessionRevision *Revision `json:"expectedSessionRevision,omitempty"`
	ExpectedTurnRevision    *Revision `json:"expectedTurnRevision,omitempty"`
}

type OperationPreparationFailureDetails struct {
	Code       string                     `json:"code"`
	Message    string                     `json:"message"`
	Resolution OperationResolutionSummary `json:"resolution"`
}

type CommandReceipt struct {
	MessageIDs               []MessageID                         `json:"messageIDs,omitempty"`
	ConversationRevision     Revision                            `json:"conversationRevision,omitempty"`
	ConversationEpoch        Revision                            `json:"conversationEpoch,omitempty"`
	CommandID                CommandID                           `json:"commandID"`
	Accepted                 bool                                `json:"accepted"`
	Duplicate                bool                                `json:"duplicate,omitempty"`
	Committed                bool                                `json:"committed"`
	DerivedIndexPending      bool                                `json:"derivedIndexPending,omitempty"`
	SessionID                SessionID                           `json:"sessionID,omitempty"`
	TurnID                   TurnID                              `json:"turnID,omitempty"`
	SessionRevision          Revision                            `json:"sessionRevision,omitempty"`
	TurnRevision             Revision                            `json:"turnRevision,omitempty"`
	OperationIDs             []ModelOperationID                  `json:"operationIDs,omitempty"`
	ToolCallIDs              []ToolCallID                        `json:"toolCallIDs,omitempty"`
	WaitIDs                  []WaitID                            `json:"waitIDs,omitempty"`
	AlreadyActiveToolCallIDs []ToolCallID                        `json:"alreadyActiveToolCallIDs,omitempty"`
	StarterText              string                              `json:"starterText,omitempty"`
	Message                  string                              `json:"message,omitempty"`
	PreparationFailure       *OperationPreparationFailureDetails `json:"preparationFailure,omitempty"`
}

type CreateSessionCommand struct {
	Meta           CommandMeta                  `json:"meta"`
	SessionID      SessionID                    `json:"sessionID,omitempty"`
	Title          string                       `json:"title,omitempty"`
	Owner          SessionOwner                 `json:"owner,omitempty"`
	Defaults       SessionConfiguration         `json:"defaults,omitzero"`
	Initialization *SessionInitializationIntent `json:"initialization,omitempty"`
}

type UpdateSessionConfigurationCommand struct {
	Meta      CommandMeta          `json:"meta"`
	SessionID SessionID            `json:"sessionID"`
	Defaults  SessionConfiguration `json:"defaults"`
}

type RenameSessionCommand struct {
	Meta      CommandMeta `json:"meta"`
	SessionID SessionID   `json:"sessionID"`
	Title     string      `json:"title"`
}

type DeleteSessionCommand struct {
	Meta      CommandMeta `json:"meta"`
	SessionID SessionID   `json:"sessionID"`
}

type StartTurnCommand struct {
	Meta      CommandMeta           `json:"meta"`
	SessionID SessionID             `json:"sessionID"`
	TurnID    TurnID                `json:"turnID,omitempty"`
	Input     UserInput             `json:"input"`
	Defaults  *SessionConfiguration `json:"defaults,omitempty"`
	Limits    *TurnLimits           `json:"limits,omitempty"`
}

type StartExternalTurnCommand struct {
	Conversation           *ConversationBoundary `json:"conversation,omitempty"`
	CurrentMessageID       MessageID             `json:"currentMessageID,omitempty"`
	ReuseConversationInput bool                  `json:"reuseConversationInput,omitempty"`
	// RetrySourceTurnID asks BaseSession to reconstruct an external Turn
	// retry from its authoritative source Turn. Callers do not copy the
	// source transcript, defaults, invocation facts, or foreground boundary.
	RetrySourceTurnID  TurnID               `json:"retrySourceTurnID,omitempty"`
	CurrentContext     []string             `json:"currentContext,omitempty"`
	Meta               CommandMeta          `json:"meta"`
	SessionID          SessionID            `json:"sessionID"`
	TurnID             TurnID               `json:"turnID"`
	Owner              TurnOwner            `json:"owner"`
	Scope              InteractionScope     `json:"scope"`
	Policy             TurnExecutionPolicy  `json:"policy"`
	Input              ExternalTurnInput    `json:"input"`
	Defaults           SessionConfiguration `json:"defaults"`
	CapturedInvocation *CapturedInvocation  `json:"capturedInvocation,omitempty"`
	Limits             *TurnLimits          `json:"limits,omitempty"`
}

type UpdateContinuationInputCommand struct {
	Meta                  CommandMeta  `json:"meta"`
	SessionID             SessionID    `json:"sessionID"`
	TurnID                TurnID       `json:"turnID"`
	ExpectedInputRevision *Revision    `json:"expectedInputRevision,omitempty"`
	Input                 Continuation `json:"input"`
}

type ContinueTurnCommand struct {
	Meta      CommandMeta `json:"meta"`
	SessionID SessionID   `json:"sessionID"`
	TurnID    TurnID      `json:"turnID"`
}

type ExecuteCallsCommand struct {
	Meta      CommandMeta  `json:"meta"`
	SessionID SessionID    `json:"sessionID"`
	TurnID    TurnID       `json:"turnID"`
	CallIDs   []ToolCallID `json:"callIDs,omitempty"`
	Continue  bool         `json:"continue"`
}

type RetryCallCommand struct {
	Meta      CommandMeta `json:"meta"`
	SessionID SessionID   `json:"sessionID"`
	TurnID    TurnID      `json:"turnID"`
	CallID    ToolCallID  `json:"callID"`
}

type SkipCallCommand struct {
	Meta      CommandMeta `json:"meta"`
	SessionID SessionID   `json:"sessionID"`
	TurnID    TurnID      `json:"turnID"`
	CallID    ToolCallID  `json:"callID"`
}

type CompleteCallAsErrorCommand struct {
	Meta      CommandMeta `json:"meta"`
	SessionID SessionID   `json:"sessionID"`
	TurnID    TurnID      `json:"turnID"`
	CallID    ToolCallID  `json:"callID"`
	Error     string      `json:"error"`
}

type ResolveWaitCommand struct {
	Meta       CommandMeta             `json:"meta"`
	SessionID  SessionID               `json:"sessionID"`
	TurnID     TurnID                  `json:"turnID"`
	WaitID     WaitID                  `json:"waitID"`
	Resolution WaitResolution          `json:"resolution"`
	Input      jsonutil.CanonicalValue `json:"input,omitempty"`
}

type SetAutomationHoldCommand struct {
	Meta         CommandMeta         `json:"meta"`
	SessionID    SessionID           `json:"sessionID"`
	TurnID       TurnID              `json:"turnID"`
	Tools        bool                `json:"tools"`
	Continuation bool                `json:"continuation"`
	Enabled      bool                `json:"enabled"`
	Scope        AutomationHoldScope `json:"scope,omitempty"`
}

type PauseTurnCommand struct {
	Meta      CommandMeta `json:"meta"`
	SessionID SessionID   `json:"sessionID"`
	TurnID    TurnID      `json:"turnID"`
}

type ResumeTurnCommand struct {
	Meta      CommandMeta `json:"meta"`
	SessionID SessionID   `json:"sessionID"`
	TurnID    TurnID      `json:"turnID"`
}

type CancelTurnCommand struct {
	Meta      CommandMeta `json:"meta"`
	SessionID SessionID   `json:"sessionID"`
	TurnID    TurnID      `json:"turnID"`
	Reason    string      `json:"reason,omitempty"`
}

type EditAndResendCommand struct {
	Meta             CommandMeta           `json:"meta"`
	SessionID        SessionID             `json:"sessionID"`
	ReplaceMessageID MessageID             `json:"replaceMessageID"`
	TurnID           TurnID                `json:"turnID,omitempty"`
	Input            UserInput             `json:"input"`
	Defaults         *SessionConfiguration `json:"defaults,omitempty"`
	Limits           *TurnLimits           `json:"limits,omitempty"`
}
