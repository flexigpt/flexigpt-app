package session

import (
	"context"
	"time"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

type ModelExecutionRequest struct {
	SessionID      basesession.SessionID            `json:"sessionID"`
	TurnID         basesession.TurnID               `json:"turnID"`
	OperationID    basesession.ModelOperationID     `json:"operationID"`
	Configuration  SessionConfiguration             `json:"configuration"`
	History        []TranscriptMessage              `json:"history"`
	Current        TranscriptMessage                `json:"current"`
	SkillSessionID string                           `json:"skillSessionID,omitempty"`
	Preparation    basesession.OperationPreparation `json:"-"`
}

type ModelExecutor interface {
	ExecuteModel(
		ctx context.Context,
		req ModelExecutionRequest,
		s basesession.ModelStream,
	) (basesession.ModelExecutionResult, error)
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
	Fingerprint string                                 `json:"fingerprint"`
	Resolution  basesession.OperationResolutionSummary `json:"resolution"`
}

type AppInstanceEventData struct {
	AppInstance basesession.AppInstance `json:"appInstance"`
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
	Templates         basesession.UserMessageSkillTemplatePreparer
	InstructionSkills basesession.InstructionSkillPreviewer
	Tools             basesession.ToolExecutor
	Skills            basesession.SkillSessionController
	Apps              basesession.AppExecutor
	Attachments       basesession.AttachmentPreparer
	Events            EventPublisher
	Checkpoints       CheckpointSink
	BaseCheckpoints   basesession.CheckpointSink
	Diagnostics       basesession.DiagnosticSink
	Clock             basesession.Clock
	IDs               basesession.IDGenerator
	Recovery          RecoverySource
	BaseRecovery      basesession.RecoverySource
}
