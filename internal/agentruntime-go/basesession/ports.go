package basesession

import (
	"context"
	"time"

	attachmentRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/attachment"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
	inferenceSpec "github.com/flexigpt/inference-go/spec"
)

type Clock interface {
	Now() time.Time
}

type IDGenerator interface {
	NewID() string
}

type ModelStream struct {
	OnText     func(string) error
	OnThinking func(string) error
}

type ModelOperationPreparationRequest struct {
	SessionID              SessionID
	TurnID                 TurnID
	OperationID            ModelOperationID
	Defaults               SessionConfiguration
	History                []ConversationMessage
	Current                ConversationMessage
	ContinuationRevision   Revision
	CapturedInvocation     *CapturedInvocation
	Replay                 *OperationPreparation
	ReusePreparedOperation bool
}

type ModelExecutionRequest struct {
	SessionID      SessionID             `json:"sessionID"`
	TurnID         TurnID                `json:"turnID"`
	OperationID    ModelOperationID      `json:"operationID"`
	Defaults       SessionConfiguration  `json:"defaults"`
	History        []ConversationMessage `json:"history"`
	Current        ConversationMessage   `json:"current"`
	SkillSessionID string                `json:"skillSessionID,omitempty"`
	Preparation    OperationPreparation  `json:"-"`
	Replay         OperationPreparation  `json:"-"`
}

type ModelExecutionResult struct {
	Usable                 bool                      `json:"usable"`
	Text                   string                    `json:"text,omitempty"`
	Thinking               string                    `json:"thinking,omitempty"`
	Usage                  *inferenceSpec.Usage      `json:"usage,omitempty"`
	DebugDetails           jsonutil.CanonicalValue   `json:"debugDetails,omitempty"`
	DebugDetailsError      string                    `json:"debugDetailsError,omitempty"`
	ProtocolOutputs        []jsonutil.CanonicalValue `json:"protocolOutputs,omitempty"`
	HydratedCurrentInputs  []jsonutil.CanonicalValue `json:"hydratedCurrentInputs,omitempty"`
	HydratedCurrentContext []string                  `json:"-"`
	AttachmentsHydrated    bool                      `json:"attachmentsHydrated,omitempty"`
	ToolCalls              []ToolCallProposal        `json:"toolCalls,omitempty"`
	Error                  *OperationError           `json:"error,omitempty"`
	Metadata               jsonutil.CanonicalValue   `json:"metadata,omitempty"`
	RuntimeMetadata        jsonutil.CanonicalValue   `json:"runtimeMetadata,omitempty"`
}

type ModelExecutor interface {
	ExecuteModel(
		ctx context.Context,
		req ModelExecutionRequest,
		s ModelStream,
	) (ModelExecutionResult, error)
}

type SubmissionPreparationRequest struct {
	SessionID            SessionID
	Defaults             SessionConfiguration
	Input                UserInput
	OperationID          ModelOperationID
	PersistConfiguration bool
}

type PreparedSubmission struct {
	Defaults             SessionConfiguration
	Input                UserInput
	PersistConfiguration bool
}

type SubmissionPreparer interface {
	PrepareSubmission(
		ctx context.Context,
		request SubmissionPreparationRequest,
	) (PreparedSubmission, error)
}

type WorkflowAttachmentPreparationRequest struct {
	SessionID            SessionID                               `json:"sessionID"`
	OwnerID              string                                  `json:"ownerID"`
	Attachments          []attachmentRuntime.AttachmentHandle    `json:"attachments,omitempty"`
	AttachmentReferences []attachmentRuntime.AttachmentReference `json:"attachmentReferences,omitempty"`
}

type UserMessageSkillTemplatePreparationRequest struct {
	SessionID SessionID         `json:"sessionID"`
	Skill     ArtifactSelection `json:"skill"`
	Arguments map[string]string `json:"arguments"`
}

type UserMessageSkillTemplateResult struct {
	Skill ArtifactReference `json:"skill"`
	Text  string            `json:"text"`
}

type UserMessageSkillTemplatePreparer interface {
	PrepareUserMessageSkillTemplate(
		ctx context.Context,
		request UserMessageSkillTemplatePreparationRequest,
	) (UserMessageSkillTemplateResult, error)
}

type InstructionSkillPreviewRequest struct {
	Skill     ArtifactSelection `json:"skill"`
	Arguments map[string]string `json:"arguments,omitempty"`
}

type InstructionSkillPreviewResult struct {
	Skill ArtifactReference `json:"skill"`
	Text  string            `json:"text"`
}

type InstructionSkillPreviewer interface {
	PreviewInstructionSkill(
		ctx context.Context,
		request InstructionSkillPreviewRequest,
	) (InstructionSkillPreviewResult, error)
}

type ToolEvaluationDecision string

const (
	ToolEvaluationAllowed ToolEvaluationDecision = "allowed"
	ToolEvaluationDenied  ToolEvaluationDecision = "denied"
	ToolEvaluationWait    ToolEvaluationDecision = "wait"
)

type ToolWaitSpec struct {
	Kind               WaitKind                `json:"kind"`
	Summary            jsonutil.CanonicalValue `json:"summary,omitempty"`
	InputSchema        jsonutil.CanonicalValue `json:"inputSchema,omitempty"`
	AllowedResolutions []WaitResolution        `json:"allowedResolutions,omitempty"`
	ExpiresAt          *time.Time              `json:"expiresAt,omitempty"`
	ExecutorReference  string                  `json:"-"`
}

type ToolEvaluation struct {
	Decision      ToolEvaluationDecision  `json:"decision"`
	Reason        string                  `json:"reason,omitempty"`
	Wait          *ToolWaitSpec           `json:"wait,omitempty"`
	Result        *ToolExecutionResult    `json:"result,omitempty"`
	Authorization jsonutil.CanonicalValue `json:"-"`
}

type ToolExecutionRequest struct {
	SessionID      SessionID               `json:"sessionID"`
	TurnID         TurnID                  `json:"turnID"`
	ToolCall       ToolCall                `json:"toolCall"`
	Attempt        ToolAttempt             `json:"attempt"`
	SkillSessionID string                  `json:"skillSessionID,omitempty"`
	Authorization  jsonutil.CanonicalValue `json:"-"`
}

type ToolExecutionResult struct {
	HasResult               bool                                `json:"hasResult"`
	Kind                    ToolResultKind                      `json:"kind"`
	Text                    string                              `json:"text,omitempty"`
	Contents                []inferenceSpec.ToolOutputItemUnion `json:"contents,omitempty"`
	Structured              jsonutil.CanonicalValue             `json:"structured,omitempty"`
	App                     jsonutil.CanonicalValue             `json:"app,omitempty"`
	Error                   string                              `json:"error,omitempty"`
	AppRoute                *AppRoute                           `json:"-"`
	SkillSessionActive      []ArtifactReference                 `json:"skillSessionActive,omitempty"`
	SkillSessionActiveKnown bool                                `json:"skillSessionActiveKnown,omitempty"`
}

type ToolWaitResolutionStatus string

const (
	ToolWaitResolutionApproved ToolWaitResolutionStatus = "approved"
	ToolWaitResolutionDenied   ToolWaitResolutionStatus = "denied"
)

type ToolWaitResolutionRequest struct {
	SessionID         SessionID               `json:"sessionID"`
	TurnID            TurnID                  `json:"turnID"`
	Wait              Wait                    `json:"wait"`
	ToolCall          ToolCall                `json:"toolCall"`
	Resolution        WaitResolution          `json:"resolution"`
	Input             jsonutil.CanonicalValue `json:"input,omitempty"`
	ExecutorReference string                  `json:"-"`
}

type ToolWaitResolution struct {
	Status        ToolWaitResolutionStatus `json:"status"`
	Authorization jsonutil.CanonicalValue  `json:"-"`
	Result        *ToolExecutionResult     `json:"result,omitempty"`
}

type ToolExecutor interface {
	EvaluateTool(ctx context.Context, req ToolExecutionRequest) (ToolEvaluation, error)
	ExecuteTool(ctx context.Context, req ToolExecutionRequest) (ToolExecutionResult, error)
	ResolveToolWait(ctx context.Context, req ToolWaitResolutionRequest) (ToolWaitResolution, error)
}

type SkillSessionRequest struct {
	SessionID   string               `json:"sessionID,omitempty"`
	Enabled     []ArtifactReference  `json:"enabled,omitempty"`
	Active      []ArtifactReference  `json:"active,omitempty"`
	Preparation OperationPreparation `json:"-"`
}

type SkillSessionResult struct {
	SessionID string              `json:"sessionID"`
	Active    []ArtifactReference `json:"active,omitempty"`
}

type SkillSessionController interface {
	EnsureSkillSession(ctx context.Context, req SkillSessionRequest) (SkillSessionResult, error)
	CloseSkillSession(ctx context.Context, s string) error
}

type AttachmentPreparer interface {
	PrepareAttachments(
		ctx context.Context,
		owner attachmentRuntime.AttachmentStorageOwner,
		refs []attachmentRuntime.AttachmentReference,
	) ([]attachmentRuntime.AttachmentReference, error)

	// ReadAttachmentContent returns only the immutable representation stored
	// for handle. It must not read the current file, URL, or other source.
	ReadAttachmentContent(
		ctx context.Context,
		handle attachmentRuntime.AttachmentHandle,
	) (attachmentRuntime.ContentBlock, error)
}

type RuntimeEventKind string

const (
	RuntimeEventConversationInputAdmitted   RuntimeEventKind = "conversationInputAdmitted"
	RuntimeEventConversationPublished       RuntimeEventKind = "conversationPublished"
	RuntimeEventConversationMessageAdded    RuntimeEventKind = "conversationMessageAdded"
	RuntimeEventConversationReplaced        RuntimeEventKind = "conversationReplaced"
	RuntimeEventSessionCreated              RuntimeEventKind = "sessionCreated"
	RuntimeEventSessionRenamed              RuntimeEventKind = "sessionRenamed"
	RuntimeEventSessionDeleted              RuntimeEventKind = "sessionDeleted"
	RuntimeEventSessionConfigurationChanged RuntimeEventKind = "sessionConfigurationChanged"
	RuntimeEventSessionPendingInputChanged  RuntimeEventKind = "sessionPendingInputChanged"
	RuntimeEventTurnAccepted                RuntimeEventKind = "turnAccepted"
	RuntimeEventTurnStateChanged            RuntimeEventKind = "turnStateChanged"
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
	RuntimeEventTurnCompleted               RuntimeEventKind = "turnCompleted"
	RuntimeEventTurnFailed                  RuntimeEventKind = "turnFailed"
	RuntimeEventTurnCancelled               RuntimeEventKind = "turnCancelled"
	RuntimeEventRecoveryApplied             RuntimeEventKind = "recoveryApplied"
	RuntimeEventModelOperationPrepared      RuntimeEventKind = "modelOperationPrepared"
	RuntimeEventAppInstanceCreated          RuntimeEventKind = "appInstanceCreated"
	RuntimeEventAppViewOpened               RuntimeEventKind = "appViewOpened"
	RuntimeEventAppContextStaged            RuntimeEventKind = "appContextStaged"
)

// RuntimeEvent is the internal BaseSession event contract.
//
// It is consumed by BaseSession integrations such as WorkflowSession. Wails
// and UI consumers receive only workflowsession.RuntimeEvent values.
type RuntimeEvent struct {
	SessionID            SessionID               `json:"sessionID"`
	TurnID               TurnID                  `json:"turnID,omitempty"`
	ConversationBoundary ConversationBoundary    `json:"conversationBoundary"`
	SessionRevision      Revision                `json:"sessionRevision"`
	Sequence             uint64                  `json:"sequence"`
	TurnSequence         uint64                  `json:"turnSequence,omitempty"`
	CommandID            CommandID               `json:"commandID,omitempty"`
	OperationID          ModelOperationID        `json:"operationID,omitempty"`
	ToolCallID           ToolCallID              `json:"toolCallID,omitempty"`
	ToolAttemptID        ToolAttemptID           `json:"toolAttemptID,omitempty"`
	WaitID               WaitID                  `json:"waitID,omitempty"`
	Kind                 RuntimeEventKind        `json:"kind"`
	At                   time.Time               `json:"at"`
	Data                 jsonutil.CanonicalValue `json:"data,omitempty"`
}

type runtimeEventData interface {
	runtimeEventData()
}

type SessionRenamedEventData struct {
	Title string `json:"title"`
}

type ConversationReplacementEventData struct {
	Message              ConversationMessage `json:"message"`
	ReplacementMessageID MessageID           `json:"replacementMessageID"`
}

type TurnStateChangedEventData struct {
	State TurnState `json:"state"`
}

type ToolCallsExecutionRequestedEventData struct {
	CallIDs  []ToolCallID `json:"callIDs"`
	Continue bool         `json:"continue"`
}

type WaitResolutionRequestedEventData struct {
	Resolution WaitResolution `json:"resolution"`
}

type ModelOperationStateEventData struct {
	State ModelOperationState `json:"state"`
}

type ModelOutputAppendedEventData struct {
	// Text is exactly one provider callback delta. It is not accumulated text.
	Thinking   bool   `json:"thinking"`
	Text       string `json:"text"`
	ByteOffset uint64 `json:"byteOffset"`
}

type ModelOperationFinishedEventData struct {
	// State and Usable describe the terminal provider operation state.
	State  ModelOperationState `json:"state"`
	Usable bool                `json:"usable"`
	Error  *OperationError     `json:"error,omitempty"`

	// Usage is provider-reported usage for this completed operation.
	Usage *inferenceSpec.Usage `json:"usage,omitempty"`

	// ResponseText and ResponseThinking are the authoritative complete values.
	// A consumer must replace any locally accumulated stream buffers with these
	// values when it receives the completion event.
	ResponseText     string `json:"responseText"`
	ResponseThinking string `json:"responseThinking,omitempty"`

	// AssistantMessageID identifies the semantic assistant message created for
	// this response. No provider protocol payload is included in this event.
	AssistantMessageID     MessageID    `json:"assistantMessageID,omitempty"`
	AssistantMessageStatus string       `json:"assistantMessageStatus,omitempty"`
	ToolCallIDs            []ToolCallID `json:"toolCallIDs,omitempty"`
}

type ToolEvaluationStartedEventData struct {
	Automatic bool `json:"automatic"`
}

type ToolCallFailedEventData struct {
	Error string `json:"error"`
}

type ContinuationRevisionEventData struct {
	Revision Revision `json:"revision"`
}

type SkillSessionChangedEventData struct {
	SkillSessionID string              `json:"skillSessionID"`
	ActiveSkills   []ArtifactReference `json:"activeSkills,omitempty"`
}

type ModelOperationPreparedEventData struct {
	Fingerprint string                     `json:"fingerprint"`
	Resolution  OperationResolutionSummary `json:"resolution"`
}

type AppInstanceEventData struct {
	AppInstance AppInstance `json:"appInstance"`
}

type AppViewEventData struct {
	AppInstanceID AppInstanceID `json:"appInstanceID"`
	ViewID        AppViewID     `json:"viewID"`
}

type AppContextEventData struct {
	AppInstanceID AppInstanceID `json:"appInstanceID"`
	ViewID        AppViewID     `json:"viewID"`
	Revision      Revision      `json:"revision"`
}

type PendingInputChangedEventData struct {
	Present   bool      `json:"present"`
	CommandID CommandID `json:"commandID,omitempty"`
	UpdatedAt time.Time `json:"updatedAt,omitzero"`
}

type RecoveryWaitSummary struct {
	Message string `json:"message"`
}

func (Session) runtimeEventData()                              {}
func (ConversationReplacementEventData) runtimeEventData()     {}
func (ConversationMessage) runtimeEventData()                  {}
func (SessionConfiguration) runtimeEventData()                 {}
func (SessionRenamedEventData) runtimeEventData()              {}
func (TurnStateChangedEventData) runtimeEventData()            {}
func (ToolCallsExecutionRequestedEventData) runtimeEventData() {}
func (WaitResolutionRequestedEventData) runtimeEventData()     {}
func (ModelOperationStateEventData) runtimeEventData()         {}
func (ModelOutputAppendedEventData) runtimeEventData()         {}
func (ModelOperationFinishedEventData) runtimeEventData()      {}
func (ToolEvaluationStartedEventData) runtimeEventData()       {}
func (ToolCallFailedEventData) runtimeEventData()              {}
func (ContinuationRevisionEventData) runtimeEventData()        {}
func (SkillSessionChangedEventData) runtimeEventData()         {}
func (ModelOperationPreparedEventData) runtimeEventData()      {}
func (AppInstanceEventData) runtimeEventData()                 {}
func (AppViewEventData) runtimeEventData()                     {}
func (AppContextEventData) runtimeEventData()                  {}
func (PendingInputChangedEventData) runtimeEventData()         {}
func (ToolCall) runtimeEventData()                             {}
func (ToolAttempt) runtimeEventData()                          {}
func (ToolResult) runtimeEventData()                           {}
func (Wait) runtimeEventData()                                 {}
func (AutomationControls) runtimeEventData()                   {}
func (TurnOutcome) runtimeEventData()                          {}

type EventPublisher interface {
	PublishRuntimeEvent(ctx context.Context, e RuntimeEvent) error
}

type CheckpointView struct {
	Reason     RuntimeEventKind `json:"reason"`
	Session    Session          `json:"session"`
	Turn       *Turn            `json:"turn,omitempty"`
	CommandIDs []CommandID      `json:"commandIDs,omitempty"`
	CreatedAt  time.Time        `json:"createdAt"`
}

type CheckpointSink interface {
	HandleCheckpoint(ctx context.Context, v CheckpointView) error
}

type SessionDeletionSink interface {
	HandleSessionDeleted(ctx context.Context, sessionID SessionID) error
}

// SessionTombstone retains the deletion-command records needed to make an
// accepted BaseSession deletion idempotent after process restart.
type SessionTombstone struct {
	SessionID SessionID       `json:"sessionID"`
	DeletedAt time.Time       `json:"deletedAt"`
	Commands  []CommandRecord `json:"commands,omitempty"`
}

// SessionTombstoneSink is preferred over SessionDeletionSink when a Store can
// retain BaseSession deletion command records.
type SessionTombstoneSink interface {
	HandleBaseSessionTombstone(
		ctx context.Context,
		tombstone SessionTombstone,
	) error
}

type RuntimeDiagnostic struct {
	SessionID SessionID `json:"sessionID,omitempty"`
	TurnID    TurnID    `json:"turnID,omitempty"`
	Operation string    `json:"operation"`
	Message   string    `json:"message"`
	Cause     string    `json:"cause,omitempty"`
	At        time.Time `json:"at"`
}

type DiagnosticSink interface {
	ReportRuntimeDiagnostic(ctx context.Context, d RuntimeDiagnostic)
}

type RuntimeRestorer interface {
	RestoreSession(ctx context.Context, s Session) error
}

type RetiredSessionRestorer interface {
	RestoreRetiredSession(ctx context.Context, id SessionID) error
}

type SessionTombstoneRestorer interface {
	RestoreBaseSessionTombstone(
		ctx context.Context,
		tombstone SessionTombstone,
	) error
}

type RecoverySource interface {
	Restore(ctx context.Context, rr RuntimeRestorer) error
}

type RuntimeDependencies struct {
	Preparation       SubmissionPreparer
	Operations        ModelOperationPreparer
	Model             ModelExecutor
	Templates         UserMessageSkillTemplatePreparer
	InstructionSkills InstructionSkillPreviewer
	Tools             ToolExecutor
	DirectTools       DirectToolService
	Skills            SkillSessionController
	Apps              AppExecutor
	Attachments       AttachmentPreparer
	Events            EventPublisher
	Checkpoints       CheckpointSink
	Diagnostics       DiagnosticSink
	Clock             Clock
	IDs               IDGenerator
	Recovery          RecoverySource
}
