package session

import (
	"context"
	"encoding/json"
	"time"

	attachmentRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/attachment"
	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	inferenceSpec "github.com/flexigpt/inference-go/spec"
)

type ModelExecutionRequest struct {
	SessionID      basesession.SessionID        `json:"sessionID"`
	RunID          basesession.TurnID           `json:"runID"`
	OperationID    basesession.ModelOperationID `json:"operationID"`
	Configuration  SessionConfiguration         `json:"configuration"`
	History        []TranscriptMessage          `json:"history"`
	Current        TranscriptMessage            `json:"current"`
	SkillSessionID string                       `json:"skillSessionID,omitempty"`
	Preparation    OperationPreparation         `json:"-"`
}

type ModelExecutionResult struct {
	Usable   bool   `json:"usable"`
	Text     string `json:"text,omitempty"`
	Thinking string `json:"thinking,omitempty"`

	// Usage is provider-reported usage for this exact model call. It is not
	// an aggregate of Run usage counters.
	Usage *inferenceSpec.Usage `json:"usage,omitempty"`

	// DebugDetails is the JSON-safe snapshot returned by inference-go's
	// FetchCompletionResponse.DebugDetails for this exact model call.
	//
	// It is intentionally opaque at the Session boundary. Runtime setup must
	// copy the debugger-produced value rather than reconstructing a request or
	// response from transcript/provider-neutral inputs.
	DebugDetails json.RawMessage `json:"debugDetails,omitempty"`

	// DebugDetailsError is populated only when inference-go supplied debug
	// details but they could not be encoded safely for Session transport.
	// This prevents a debug payload from being silently discarded.
	DebugDetailsError      string                      `json:"debugDetailsError,omitempty"`
	ProtocolOutputs        []json.RawMessage           `json:"protocolOutputs,omitempty"`
	HydratedCurrentInputs  []json.RawMessage           `json:"hydratedCurrentInputs,omitempty"`
	HydratedCurrentContext []string                    `json:"-"`
	AttachmentsHydrated    bool                        `json:"attachmentsHydrated,omitempty"`
	ToolCalls              []ToolCallProposal          `json:"toolCalls,omitempty"`
	Error                  *basesession.OperationError `json:"error,omitempty"`
	Metadata               json.RawMessage             `json:"metadata,omitempty"`
	RuntimeMetadata        json.RawMessage             `json:"runtimeMetadata,omitempty"`
}

type ModelExecutor interface {
	ExecuteModel(
		ctx context.Context,
		req ModelExecutionRequest,
		s basesession.ModelStream,
	) (ModelExecutionResult, error)
}

type SubmissionPreparationRequest struct {
	SessionID            basesession.SessionID
	Configuration        SessionConfiguration
	Input                UserInput
	OperationID          basesession.ModelOperationID
	PersistConfiguration bool
}

type PreparedSubmission struct {
	Configuration        SessionConfiguration
	Input                UserInput
	PersistConfiguration bool
}

type SubmissionPreparer interface {
	PrepareSubmission(
		ctx context.Context,
		request SubmissionPreparationRequest,
	) (PreparedSubmission, error)
}

// UserMessageSkillTemplatePreparationRequest is a Session-owned request to
// render a user-message Skill template before the user submits a Run. The
// SessionID is optional so a draft in a new, not-yet-persisted tab can use the
// same authoritative runtime path.
type UserMessageSkillTemplatePreparationRequest struct {
	SessionID basesession.SessionID `json:"sessionID"`
	Skill     ArtifactSelection     `json:"skill"`
	Arguments map[string]string     `json:"arguments"`
}

type UserMessageSkillTemplateResult struct {
	Skill basesession.ArtifactReference `json:"skill"`
	Text  string                        `json:"text"`
}

// UserMessageSkillTemplatePreparer is intentionally separate from the Skill
// session controller. Rendering a user-message template must not create,
// mutate, or expose a Run-owned Skill Runtime session.
type UserMessageSkillTemplatePreparer interface {
	PrepareUserMessageSkillTemplate(
		ctx context.Context,
		request UserMessageSkillTemplatePreparationRequest,
	) (UserMessageSkillTemplateResult, error)
}

// InstructionSkillPreviewRequest is read-only and does not create a Run or Skill session.
type InstructionSkillPreviewRequest struct {
	Skill     ArtifactSelection `json:"skill"`
	Arguments map[string]string `json:"arguments,omitempty"`
}

type InstructionSkillPreviewResult struct {
	Skill basesession.ArtifactReference `json:"skill"`
	Text  string                        `json:"text"`
}

type InstructionSkillPreviewer interface {
	PreviewInstructionSkill(
		ctx context.Context,
		request InstructionSkillPreviewRequest,
	) (InstructionSkillPreviewResult, error)
}

const (
	ToolEvaluationAllowed = basesession.ToolEvaluationAllowed
	ToolEvaluationDenied  = basesession.ToolEvaluationDenied
	ToolEvaluationWait    = basesession.ToolEvaluationWait
)

type ToolWaitSpec struct {
	Kind               basesession.WaitKind         `json:"kind"`
	Summary            json.RawMessage              `json:"summary,omitempty"`
	InputSchema        json.RawMessage              `json:"inputSchema,omitempty"`
	AllowedResolutions []basesession.WaitResolution `json:"allowedResolutions,omitempty"`
	ExpiresAt          *time.Time                   `json:"expiresAt,omitempty"`

	// ExecutorReference is intentionally runtime-private. The Session core
	// stores it in memory only and does not include it in snapshots/checkpoints.
	ExecutorReference string `json:"-"`
}

type ToolEvaluation struct {
	Decision      basesession.ToolEvaluationDecision `json:"decision"`
	Reason        string                             `json:"reason,omitempty"`
	Wait          *ToolWaitSpec                      `json:"wait,omitempty"`
	Result        *ToolExecutionResult               `json:"result,omitempty"`
	Authorization json.RawMessage                    `json:"-"`
}

type ToolExecutionRequest struct {
	SessionID      basesession.SessionID   `json:"sessionID"`
	RunID          basesession.TurnID      `json:"runID"`
	ToolCall       ToolCall                `json:"toolCall"`
	Attempt        basesession.ToolAttempt `json:"attempt"`
	SkillSessionID string                  `json:"skillSessionID,omitempty"`

	// Authorization is opaque executor state. The core does not interpret it.
	Authorization json.RawMessage `json:"-"`
}

type ToolExecutionResult struct {
	HasResult  bool                                `json:"hasResult"`
	Kind       basesession.ToolResultKind          `json:"kind"`
	Text       string                              `json:"text,omitempty"`
	Contents   []inferenceSpec.ToolOutputItemUnion `json:"contents,omitempty"`
	Structured json.RawMessage                     `json:"structured,omitempty"`
	App        json.RawMessage                     `json:"app,omitempty"`
	Error      string                              `json:"error,omitempty"`

	AppRoute                *AppRoute                       `json:"-"`
	SkillSessionActive      []basesession.ArtifactReference `json:"skillSessionActive,omitempty"`
	SkillSessionActiveKnown bool                            `json:"skillSessionActiveKnown,omitempty"`
}

const (
	ToolWaitResolutionApproved = basesession.ToolWaitResolutionApproved
	ToolWaitResolutionDenied   = basesession.ToolWaitResolutionDenied
)

type ToolWaitResolutionRequest struct {
	SessionID  basesession.SessionID      `json:"sessionID"`
	RunID      basesession.TurnID         `json:"runID"`
	Wait       WaitingRequest             `json:"wait"`
	ToolCall   ToolCall                   `json:"toolCall"`
	Resolution basesession.WaitResolution `json:"resolution"`
	Input      json.RawMessage            `json:"input,omitempty"`

	// ExecutorReference is the in-memory reference captured while creating the
	// wait. It is not persisted and is not visible to clients.
	ExecutorReference string `json:"-"`
}

type ToolWaitResolution struct {
	Status        basesession.ToolWaitResolutionStatus `json:"status"`
	Authorization json.RawMessage                      `json:"-"`
	Result        *ToolExecutionResult                 `json:"result,omitempty"`
}

type ToolExecutor interface {
	EvaluateTool(ctx context.Context, req ToolExecutionRequest) (ToolEvaluation, error)
	ExecuteTool(ctx context.Context, req ToolExecutionRequest) (ToolExecutionResult, error)
	ResolveToolWait(ctx context.Context, req ToolWaitResolutionRequest) (ToolWaitResolution, error)
}

type SkillSessionRequest struct {
	SessionID   string                          `json:"sessionID,omitempty"`
	Enabled     []basesession.ArtifactReference `json:"enabled,omitempty"`
	Active      []basesession.ArtifactReference `json:"active,omitempty"`
	Preparation OperationPreparation            `json:"-"`
}

type SkillSessionResult struct {
	SessionID string                          `json:"sessionID"`
	Active    []basesession.ArtifactReference `json:"active,omitempty"`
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
}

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

type RuntimeEvent struct {
	SessionID     basesession.SessionID        `json:"sessionID"`
	RunID         basesession.TurnID           `json:"runID,omitempty"`
	Sequence      uint64                       `json:"sequence"`
	RunSequence   uint64                       `json:"runSequence,omitempty"`
	CommandID     basesession.CommandID        `json:"commandID,omitempty"`
	OperationID   basesession.ModelOperationID `json:"operationID,omitempty"`
	ToolCallID    basesession.ToolCallID       `json:"toolCallID,omitempty"`
	ToolAttemptID basesession.ToolAttemptID    `json:"toolAttemptID,omitempty"`
	WaitID        basesession.WaitID           `json:"waitID,omitempty"`
	Kind          RuntimeEventKind             `json:"kind"`
	At            time.Time                    `json:"at"`
	Data          json.RawMessage              `json:"data,omitempty"`
}

type SessionRenamedEventData struct {
	Title string `json:"title"`
}

type RunStateChangedEventData struct {
	State basesession.TurnState `json:"state"`
}

type ToolCallsExecutionRequestedEventData struct {
	CallIDs  []basesession.ToolCallID `json:"callIDs"`
	Continue bool                     `json:"continue"`
}

type WaitResolutionRequestedEventData struct {
	Resolution basesession.WaitResolution `json:"resolution"`
}

type ModelOperationStateEventData struct {
	State basesession.ModelOperationState `json:"state"`
}

type ModelOutputAppendedEventData struct {
	Thinking bool   `json:"thinking"`
	Text     string `json:"text"`
}

type ModelOperationFinishedEventData struct {
	State  basesession.ModelOperationState `json:"state"`
	Usable bool                            `json:"usable"`
	Error  *basesession.OperationError     `json:"error,omitempty"`
}

type ToolEvaluationStartedEventData struct {
	Automatic bool `json:"automatic"`
}

type ToolCallFailedEventData struct {
	Error string `json:"error"`
}

type ContinuationRevisionEventData struct {
	Revision basesession.Revision `json:"revision"`
}

type SkillSessionChangedEventData struct {
	SkillSessionID string                          `json:"skillSessionID"`
	ActiveSkills   []basesession.ArtifactReference `json:"activeSkills,omitempty"`
}

type ModelOperationPreparedEventData struct {
	Fingerprint string                     `json:"fingerprint"`
	Resolution  OperationResolutionSummary `json:"resolution"`
}

type AppInstanceEventData struct {
	AppInstance AppInstance `json:"appInstance"`
}

type AppViewEventData struct {
	AppInstanceID basesession.AppInstanceID `json:"appInstanceID"`
	ViewID        basesession.AppViewID     `json:"viewID"`
}

type AppContextEventData struct {
	AppInstanceID basesession.AppInstanceID `json:"appInstanceID"`
	ViewID        basesession.AppViewID     `json:"viewID"`
	Revision      basesession.Revision      `json:"revision"`
}

type RecoveryWaitSummary struct {
	Message string `json:"message"`
}

type EventPublisher interface {
	PublishRuntimeEvent(ctx context.Context, e RuntimeEvent) error
}

type RuntimeCheckpointView struct {
	Reason    RuntimeEventKind `json:"reason"`
	Session   Session          `json:"session"`
	Run       *Run             `json:"run,omitempty"`
	CreatedAt time.Time        `json:"createdAt"`
}

type CheckpointSink interface {
	HandleCheckpoint(ctx context.Context, v RuntimeCheckpointView) error
}

type SessionDeletionSink interface {
	HandleSessionDeleted(ctx context.Context, sessionID basesession.SessionID) error
}

type RuntimeDiagnostic struct {
	SessionID basesession.SessionID `json:"sessionID,omitempty"`
	RunID     basesession.TurnID    `json:"runID,omitempty"`
	Operation string                `json:"operation"`
	Message   string                `json:"message"`
	Cause     string                `json:"cause,omitempty"`
	At        time.Time             `json:"at"`
}

type DiagnosticSink interface {
	ReportRuntimeDiagnostic(ctx context.Context, d RuntimeDiagnostic)
}

type RuntimeRestorer interface {
	RestoreSession(ctx context.Context, s Session) error
	RestoreRun(ctx context.Context, r Run) error
}

// RetiredSessionRestorer restores durable deletion barriers. It is separate
// from RuntimeRestorer so existing recovery sources need not manufacture a
// synthetic Session or Run for a tombstone.
type RetiredSessionRestorer interface {
	RestoreRetiredSession(ctx context.Context, id basesession.SessionID) error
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
	Skills            SkillSessionController
	Apps              AppExecutor
	Attachments       AttachmentPreparer
	Events            EventPublisher
	Checkpoints       CheckpointSink
	BaseCheckpoints   basesession.CheckpointSink
	Diagnostics       DiagnosticSink
	Clock             basesession.Clock
	IDs               basesession.IDGenerator
	Recovery          RecoverySource
	BaseRecovery      basesession.RecoverySource
}
