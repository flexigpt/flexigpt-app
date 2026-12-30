package workflowsession

import (
	"context"
	"errors"
	"time"

	attachmentRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/attachment"
	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
	inferenceSpec "github.com/flexigpt/inference-go/spec"
)

type (
	ExecutionID         string
	ActivityID          string
	ProgramFrameID      string
	WorkItemID          string
	AttemptID           string
	TriggerID           string
	TriggerOccurrenceID string
)

// Session is a process-local composite view. Store persists BaseSession once
// and Workflow State once. The embedded BaseSession is an immutable runtime
// view supplied by canonical-document synchronization. Workflow runtime must
// not mutate normal Session, conversation, Turn, or App facts through it.
type Session struct {
	basesession.Session `json:"base"`

	// WorkflowRevision, WorkflowUpdatedAt, WorkflowEventSequence, and
	// WorkflowCommands are extension-scoped facts. They do not replace or
	// duplicate BaseSession revision, events, or normal command records.
	WorkflowInitialized    bool                               `json:"workflowInitialized"`
	WorkflowRevision       basesession.Revision               `json:"workflowRevision"`
	WorkflowUpdatedAt      time.Time                          `json:"workflowUpdatedAt"`
	WorkflowSelection      *WorkflowSelection                 `json:"workflowSelection,omitempty"`
	WorkflowInitialization *SessionInitialization             `json:"workflowInitialization,omitempty"`
	Closing                *SessionClosing                    `json:"closing,omitempty"`
	ForegroundExecutionID  ExecutionID                        `json:"foregroundExecutionID,omitempty"`
	ForegroundSubmissionID basesession.CommandID              `json:"foregroundSubmissionID,omitempty"`
	DestinationPreferences []WorkflowDestinationPreferenceSet `json:"destinationPreferences,omitempty"`
	Submissions            []SessionSubmission                `json:"submissions,omitempty"`
	Publications           []ConversationPublication          `json:"publications,omitempty"`
	Timeline               []Activity                         `json:"timeline"`
	Executions             []Execution                        `json:"executions"`
	ConversationOwnership  []ConversationOwnershipState       `json:"conversationOwnership,omitempty"`
	Triggers               []TriggerRegistration              `json:"triggers,omitempty"`
	WorkflowEventSequence  uint64                             `json:"workflowEventSequence"`
	WorkflowCommands       []CommandRecord                    `json:"workflowCommands,omitempty"`
}

// WorkflowSelection identifies the process selected for future Session
// submissions. Executions retain their own captured origin and are not
// rewritten when this value changes.
type WorkflowSelection struct {
	Workflow   basesession.ArtifactSelection            `json:"workflow"`
	Bindings   map[string]basesession.ArtifactSelection `json:"bindings,omitempty"`
	Generation basesession.Revision                     `json:"generation"`
	UpdatedAt  time.Time                                `json:"updatedAt"`
}

// WorkflowDestinationKind identifies a stable user-addressable Workflow
// destination. A call destination owns one invocation configuration. A
// binding destination owns a callable binding selection.
type WorkflowDestinationKind string

const (
	WorkflowDestinationKindCall    WorkflowDestinationKind = "call"
	WorkflowDestinationKindBinding WorkflowDestinationKind = "binding"
)

type WorkflowDestinationRef struct {
	Kind       WorkflowDestinationKind `json:"kind"`
	CallPath   string                  `json:"callPath,omitempty"`
	BindingKey string                  `json:"bindingKey,omitempty"`
}

type WorkflowDestinationOverrideState string

const (
	WorkflowDestinationOverrideSet   WorkflowDestinationOverrideState = "set"
	WorkflowDestinationOverrideClear WorkflowDestinationOverrideState = "clear"
)

// WorkflowDirectOperationSettings is the currently supported explicit
// destination-scoped setting set for direct Workflow Tool operations.
type WorkflowDirectOperationSettings struct {
	Arguments jsonutil.CanonicalValue `json:"arguments,omitempty"`
	Automatic *bool                   `json:"automatic,omitempty"`
}

// WorkflowDestinationOverride preserves one sparse caller choice. Omission
// means inherit. Clear removes only the destination-specific caller choice.
type WorkflowDestinationOverride struct {
	Destination   WorkflowDestinationRef                  `json:"destination"`
	State         WorkflowDestinationOverrideState        `json:"state"`
	Target        *basesession.ArtifactSelection          `json:"target,omitempty"`
	Configuration *basesession.InvocationDefaultsOverride `json:"configuration,omitempty"`
	Direct        *WorkflowDirectOperationSettings        `json:"direct,omitempty"`
}

type WorkflowDestinationPreferenceSet struct {
	Workflow  basesession.ArtifactSelection `json:"workflow"`
	Overrides []WorkflowDestinationOverride `json:"overrides,omitempty"`
	UpdatedAt time.Time                     `json:"updatedAt"`
}

// WorkflowInvocation captures accepted public invocation facts. Base Turn
// operation preparation remains the immutable detailed execution evidence.
type WorkflowInvocation struct {
	Input                jsonutil.CanonicalValue          `json:"input"`
	Configuration        basesession.SessionConfiguration `json:"configuration"`
	DestinationOverrides []WorkflowDestinationOverride    `json:"destinationOverrides,omitempty"`
	TurnLimits           *basesession.TurnLimits          `json:"turnLimits,omitempty"`
	ExecutionLimits      *ExecutionBudget                 `json:"executionLimits,omitempty"`
	Attachments          []WorkflowAttachmentInput        `json:"attachments,omitempty"`
}

// WorkflowTriggerInvocation captures the selection and invocation facts used
// when a trigger registration was created or replaced.
type WorkflowTriggerInvocation struct {
	Workflow        basesession.ArtifactSelection            `json:"workflow"`
	Bindings        map[string]basesession.ArtifactSelection `json:"bindings,omitempty"`
	Configuration   basesession.SessionConfiguration         `json:"configuration"`
	TurnLimits      *basesession.TurnLimits                  `json:"turnLimits,omitempty"`
	ExecutionLimits *ExecutionBudget                         `json:"executionLimits,omitempty"`
}

const WorkflowInitializationIntentKind = "workflowSession/v1"

// WorkflowInitializationPayload is encoded into the BaseSession-neutral
// initialization marker committed with Base creation. WorkflowSession reads it
// only when its extension has not yet become durable.
type WorkflowInitializationPayload struct {
	Workflow            basesession.ArtifactSelection            `json:"workflow"`
	Bindings            map[string]basesession.ArtifactSelection `json:"bindings,omitempty"`
	CompletionCommandID basesession.CommandID                    `json:"completionCommandID"`
}

// SessionInitialization is the Workflow-owned recovery obligation. It is
// removed only after the selected Workflow becomes durable.
type SessionInitialization struct {
	CommandID           basesession.CommandID `json:"commandID"`
	CompletionCommandID basesession.CommandID `json:"completionCommandID"`
	Selection           WorkflowSelection     `json:"selection"`
	RequestedAt         time.Time             `json:"requestedAt"`
	UpdatedAt           time.Time             `json:"updatedAt"`
}

type SessionClosingPhase string

const (
	SessionClosingPhaseCancelling SessionClosingPhase = "cancelling"
	SessionClosingPhaseSettling   SessionClosingPhase = "settling"
	SessionClosingPhaseDeleting   SessionClosingPhase = "deleting"
	SessionClosingPhaseFailed     SessionClosingPhase = "failed"
)

type SessionCloseProgress struct {
	PendingSubmissions  int `json:"pendingSubmissions"`
	ActiveExecutions    int `json:"activeExecutions"`
	PendingPublications int `json:"pendingPublications"`
	ActiveTurns         int `json:"activeTurns"`
}

// WorkflowExecutionOrigin captures the selected Workflow generation used when
// an Execution was admitted. Bindings are captured values, not live selectors.
type WorkflowExecutionOrigin struct {
	Workflow          basesession.ArtifactPin                  `json:"workflow"`
	BindingGeneration basesession.Revision                     `json:"bindingGeneration"`
	Bindings          map[string]basesession.ArtifactSelection `json:"bindings,omitempty"`
	// BindingPins is the exact source identity selected during admission.
	// Bindings remains for compatibility with existing records and exposes
	// the equivalent caller-facing selection form.
	BindingPins       map[string]basesession.ArtifactPin `json:"bindingPins,omitempty"`
	BindingsCaptured  bool                               `json:"bindingsCaptured,omitempty"`
	Foreground        bool                               `json:"foreground,omitempty"`
	InputMessageID    basesession.MessageID              `json:"inputMessageID,omitempty"`
	ReplacesMessageID basesession.MessageID              `json:"replacesMessageID,omitempty"`
	Invocation        *WorkflowInvocation                `json:"invocation,omitempty"`
	Display           *WorkflowExecutionDisplay          `json:"display,omitempty"`
}

// SessionClosing is the durable application close barrier. It prevents new
// Workflow admission while Runtime cancels owned graph work and waits for
// Base Turn settlement before it invokes BaseSession deletion authority.
type SessionClosing struct {
	CommandID           basesession.CommandID `json:"commandID"`
	BaseDeleteCommandID basesession.CommandID `json:"baseDeleteCommandID"`
	UpdatedAt           time.Time             `json:"updatedAt"`
	Phase               SessionClosingPhase   `json:"phase"`
	Progress            SessionCloseProgress  `json:"progress"`
	Failure             *SanitizedError       `json:"failure,omitempty"`
	Retryable           bool                  `json:"retryable"`
	RetryCommandID      basesession.CommandID `json:"retryCommandID,omitempty"`
	RequestedAt         time.Time             `json:"requestedAt"`
	Reason              string                `json:"reason,omitempty"`
}

type ConversationPublicationState string

const (
	ConversationPublicationStatePending   ConversationPublicationState = "pending"
	ConversationPublicationStateDelivered ConversationPublicationState = "delivered"
	ConversationPublicationStateFailed    ConversationPublicationState = "failed"
)

// ConversationPublication is a durable Workflow-to-Base publication
// obligation. It retains semantic messages and source provenance only. Base
// remains the single conversation mutation authority.
type ConversationPublication struct {
	CommandID     basesession.CommandID             `json:"commandID"`
	BaseCommandID basesession.CommandID             `json:"baseCommandID"`
	ExecutionID   ExecutionID                       `json:"executionID,omitempty"`
	Boundary      basesession.ConversationBoundary  `json:"boundary"`
	Source        basesession.MessageProvenance     `json:"source"`
	Messages      []basesession.ConversationMessage `json:"messages"`
	MessageIDs    []basesession.MessageID           `json:"messageIDs,omitempty"`
	State         ConversationPublicationState      `json:"state"`
	Error         *SanitizedError                   `json:"error,omitempty"`
	CreatedAt     time.Time                         `json:"createdAt"`
	UpdatedAt     time.Time                         `json:"updatedAt"`
}

type ActivityKind string

const (
	ActivityKindAction   ActivityKind = "action"
	ActivityKindWorkflow ActivityKind = "workflow"
	ActivityKindWait     ActivityKind = "wait"
)

type ActivityVisibility string

const (
	ActivityVisibilityUser  ActivityVisibility = "user"
	ActivityVisibilityAudit ActivityVisibility = "audit"
	ActivityVisibilityBoth  ActivityVisibility = "both"
)

type Activity struct {
	ID          ActivityID         `json:"id"`
	Kind        ActivityKind       `json:"kind"`
	Visibility  ActivityVisibility `json:"visibility"`
	CreatedAt   time.Time          `json:"createdAt"`
	ExecutionID ExecutionID        `json:"executionID,omitempty"`
	FrameID     ProgramFrameID     `json:"frameID,omitempty"`
	WorkItemID  WorkItemID         `json:"workItemID,omitempty"`
	AttemptID   AttemptID          `json:"attemptID,omitempty"`
	ParentID    ActivityID         `json:"parentID,omitempty"`
	Action      *ActionActivity    `json:"action,omitempty"`
	Workflow    *WorkflowActivity  `json:"workflow,omitempty"`
	Wait        *WaitActivity      `json:"wait,omitempty"`
}

type ActionKind string

const (
	ActionKindTool ActionKind = "tool"
)

type ActionActivity struct {
	Title      string                  `json:"title"`
	Summary    string                  `json:"summary,omitempty"`
	ActionKind ActionKind              `json:"actionKind,omitempty"`
	Outcome    string                  `json:"outcome,omitempty"`
	Output     jsonutil.CanonicalValue `json:"output,omitempty"`
	Error      *SanitizedError         `json:"error,omitempty"`
	Receipt    *ExternalReceipt        `json:"receipt,omitempty"`
}

type WorkflowActivityPhase string

const (
	WorkflowActivityPhaseStarted       WorkflowActivityPhase = "started"
	WorkflowActivityPhaseSignal        WorkflowActivityPhase = "signal"
	WorkflowActivityPhaseTriggered     WorkflowActivityPhase = "triggered"
	WorkflowActivityPhaseTriggerSignal WorkflowActivityPhase = "trigger-signal"
)

type WorkflowActivity struct {
	Phase   WorkflowActivityPhase   `json:"phase"`
	Summary string                  `json:"summary,omitempty"`
	Path    string                  `json:"path,omitempty"`
	Output  jsonutil.CanonicalValue `json:"output,omitempty"`
	Error   *SanitizedError         `json:"error,omitempty"`
}

type WaitActivity struct {
	WaitID     basesession.WaitID `json:"waitID"`
	Status     WaitStatus         `json:"status"`
	Summary    string             `json:"summary,omitempty"`
	Resolution WaitResolution     `json:"resolution,omitempty"`
	Error      *SanitizedError    `json:"error,omitempty"`
}

type ExecutionState string

const (
	ExecutionStateQueued     ExecutionState = "queued"
	ExecutionStateRunning    ExecutionState = "running"
	ExecutionStateWaiting    ExecutionState = "waiting"
	ExecutionStatePaused     ExecutionState = "paused"
	ExecutionStateCancelling ExecutionState = "cancelling"
	ExecutionStateCompleted  ExecutionState = "completed"
	ExecutionStateFailed     ExecutionState = "failed"
	ExecutionStateCancelled  ExecutionState = "cancelled"
)

func (s ExecutionState) Terminal() bool {
	switch s {
	case ExecutionStateCompleted, ExecutionStateFailed, ExecutionStateCancelled:
		return true
	default:
		return false
	}
}

// ExecutionChildLifetime describes an Execution that was created by another
// Execution. Attached child work remains in the parent Execution as a frame.
// Independent child work has its own durable Execution in the same Session.
type ExecutionChildLifetime string

const (
	ExecutionChildLifetimeRoot        ExecutionChildLifetime = "root"
	ExecutionChildLifetimeIndependent ExecutionChildLifetime = "independent"
)

// ExecutionBudget is the durable child budget inherited at independent child
// admission. It contains only typed declarative limits and no process-local
// scheduler or runtime handles.
type ExecutionBudget struct {
	Duration        WorkflowDuration     `json:"duration,omitempty"`
	StepExecutions  int                  `json:"stepExecutions,omitempty"`
	CallAttempts    int                  `json:"callAttempts,omitempty"`
	WorkflowDepth   int                  `json:"workflowDepth,omitempty"`
	Concurrency     int                  `json:"concurrency,omitempty"`
	ModelTokens     int                  `json:"modelTokens,omitempty"`
	MessageCount    int                  `json:"messageCount,omitempty"`
	MessageBytes    int                  `json:"messageBytes,omitempty"`
	EventCount      int                  `json:"eventCount,omitempty"`
	EventBytes      int                  `json:"eventBytes,omitempty"`
	CleanupDuration WorkflowDuration     `json:"cleanupDuration,omitempty"`
	Cost            *ExecutionBudgetCost `json:"cost,omitempty"`
}

type ExecutionBudgetCost struct {
	Amount   float64 `json:"amount"`
	Currency string  `json:"currency"`
}

// ExecutionBudgetScope is one controlling structured-operation aggregate.
// Child ProgramFrames retain their own narrowed budgets, but all work in this
// scope consumes this one aggregate counter in addition to Execution usage.
type ExecutionBudgetScope struct {
	ID           string               `json:"id"`
	OwnerFrameID ProgramFrameID       `json:"ownerFrameID"`
	ParentID     string               `json:"parentID,omitempty"`
	Budget       ExecutionBudget      `json:"budget"`
	Usage        ExecutionBudgetUsage `json:"usage"`
}

// ChildExecutionOwnership is the evaluated ownership contract captured before
// an independent child Execution starts.
type ChildExecutionOwnership struct {
	Owner            string          `json:"owner,omitempty"`
	CancelWithParent bool            `json:"cancelWithParent"`
	Budget           ExecutionBudget `json:"budget"`
}

// ConversationParticipant identifies the durable owner of a logical
// conversation. The owner is semantic state in the existing Session document.
type ConversationParticipant struct {
	Owner       string                   `json:"owner,omitempty"`
	ExecutionID ExecutionID              `json:"executionID,omitempty"`
	FrameID     ProgramFrameID           `json:"frameID,omitempty"`
	TurnID      basesession.TurnID       `json:"turnID,omitempty"`
	Agent       *basesession.ArtifactPin `json:"agent,omitempty"`
}

// ConversationOwnershipState is a typed handoff record. A handoff points to
// the owning Base Turn rather than to a Workflow-owned Agent loop.
type ConversationOwnershipState struct {
	ConversationID      string                   `json:"conversationID"`
	Owner               ConversationParticipant  `json:"owner"`
	PreviousOwner       *ConversationParticipant `json:"previousOwner,omitempty"`
	ActiveHandoffID     string                   `json:"activeHandoffID,omitempty"`
	RestoreOnCompletion bool                     `json:"restoreOnCompletion"`
	UpdatedAt           time.Time                `json:"updatedAt"`
	CompletedAt         *time.Time               `json:"completedAt,omitempty"`
}

// ConversationHandoffIntent is emitted only by the Workflow interpreter. The
// runtime persists the resulting ownership state before child dispatch.
type ConversationHandoffIntent struct {
	ID                  string                  `json:"id"`
	ConversationID      string                  `json:"conversationID"`
	Owner               string                  `json:"owner,omitempty"`
	TargetAgent         basesession.ArtifactPin `json:"targetAgent"`
	RestoreOnCompletion bool                    `json:"restoreOnCompletion"`
}

type Execution struct {
	ID                   ExecutionID                  `json:"id"`
	SessionID            basesession.SessionID        `json:"sessionID"`
	Origin               *WorkflowExecutionOrigin     `json:"origin,omitempty"`
	Revision             basesession.Revision         `json:"revision"`
	ReplacementMessageID basesession.MessageID        `json:"replacementMessageID,omitempty"`
	State                ExecutionState               `json:"state"`
	CreatedAt            time.Time                    `json:"createdAt"`
	UpdatedAt            time.Time                    `json:"updatedAt"`
	ParentExecutionID    ExecutionID                  `json:"parentExecutionID,omitempty"`
	RootExecutionID      ExecutionID                  `json:"rootExecutionID,omitempty"`
	ParentFrameID        ProgramFrameID               `json:"parentFrameID,omitempty"`
	Lifetime             ExecutionChildLifetime       `json:"lifetime,omitempty"`
	Owner                string                       `json:"owner,omitempty"`
	CancelWithParent     bool                         `json:"cancelWithParent,omitempty"`
	ChildBudget          ExecutionBudget              `json:"childBudget"`
	ChildExecutionIDs    []ExecutionID                `json:"childExecutionIDs,omitempty"`
	Deadline             *time.Time                   `json:"deadline,omitempty"`
	Budget               ExecutionBudget              `json:"budget"`
	Usage                ExecutionBudgetUsage         `json:"usage"`
	BudgetScopes         []ExecutionBudgetScope       `json:"budgetScopes,omitempty"`
	Cleanup              CleanupState                 `json:"cleanup"`
	ProgramFrames        []ProgramFrame               `json:"programFrames"`
	WorkItems            []WorkItem                   `json:"workItems"`
	Attempts             []Attempt                    `json:"attempts"`
	Effects              []EffectRecord               `json:"effects,omitempty"`
	Trigger              *TriggerExecution            `json:"trigger,omitempty"`
	Waits                []Wait                       `json:"waits"`
	Signals              []ExecutionSignal            `json:"signals,omitempty"`
	Channels             []ChannelLog                 `json:"channels,omitempty"`
	ChannelForwards      []ChannelForward             `json:"channelForwards,omitempty"`
	Resources            []WorkflowResourceDefinition `json:"resources,omitempty"`
	ResourceLeases       []ResourceLease              `json:"resourceLeases,omitempty"`
	ResourceRates        []ResourceRateWindow         `json:"resourceRates,omitempty"`
	EmitReceipts         []EmitReceipt                `json:"emitReceipts,omitempty"`
	Controls             ExecutionControls            `json:"controls"`
	Outcome              *ExecutionOutcome            `json:"outcome,omitempty"`
	EventSequence        uint64                       `json:"eventSequence"`

	// PersistenceCompacted is set only after a terminal Execution releases
	// runtime-only interaction and captured invocation snapshots.
	PersistenceCompacted bool `json:"persistenceCompacted,omitempty"`
}

type ExecutionControls struct {
	Paused                bool `json:"paused"`
	CancellationRequested bool `json:"cancellationRequested"`
}

type ExecutionOutcomeKind string

const (
	ExecutionOutcomeCompleted ExecutionOutcomeKind = "completed"
	ExecutionOutcomeFailed    ExecutionOutcomeKind = "failed"
	ExecutionOutcomeCancelled ExecutionOutcomeKind = "cancelled"
)

type ExecutionOutcome struct {
	Kind        ExecutionOutcomeKind `json:"kind"`
	Code        string               `json:"code,omitempty"`
	Message     string               `json:"message,omitempty"`
	Error       *SanitizedError      `json:"error,omitempty"`
	CompletedAt time.Time            `json:"completedAt"`
}

type ProgramFrameState string

const (
	ProgramFrameStateQueued    ProgramFrameState = "queued"
	ProgramFrameStateRunning   ProgramFrameState = "running"
	ProgramFrameStateWaiting   ProgramFrameState = "waiting"
	ProgramFrameStateCompleted ProgramFrameState = "completed"
	ProgramFrameStateFailed    ProgramFrameState = "failed"
	ProgramFrameStateCancelled ProgramFrameState = "cancelled"
)

func (s ProgramFrameState) Terminal() bool {
	switch s {
	case ProgramFrameStateCompleted, ProgramFrameStateFailed, ProgramFrameStateCancelled:
		return true
	default:
		return false
	}
}

// ProgramSnapshot contains only durable orchestration meaning. Payload is
// bounded canonical JSON owned and validated by the named interpreter.
type ProgramSnapshot struct {
	InterpreterID      string                   `json:"interpreterID"`
	InterpreterVersion uint32                   `json:"interpreterVersion"`
	Artifact           *basesession.ArtifactPin `json:"artifact,omitempty"`
	DefinitionDigest   string                   `json:"definitionDigest,omitempty"`
	Payload            jsonutil.CanonicalValue  `json:"payload,omitempty"`
}

type ProgramState struct {
	Type    string                  `json:"type"`
	Version uint32                  `json:"version"`
	Data    jsonutil.CanonicalValue `json:"data,omitempty"`
}

// EvaluationBoundary records the declaration identity and Runtime logical
// time at which a Workflow intent was evaluated. It contains no compiled CEL
// program, source document, callback, or setup-private value.
type EvaluationBoundary struct {
	DeclarationPath string    `json:"declarationPath"`
	LogicalTime     time.Time `json:"logicalTime"`

	// Messages is the authorized declaration-visible channel snapshot used at
	// this exact logical evaluation boundary. It contains no channel handles,
	// cursors, callbacks, or compiled CEL state.
	Messages jsonutil.CanonicalValue `json:"messages,omitempty"`
}

type ChildFrameLifetime string

const (
	ChildFrameLifetimeAttached    ChildFrameLifetime = "attached"
	ChildFrameLifetimeIndependent ChildFrameLifetime = "independent"
)

// FramePortDeliveryMode controls final-output port delivery by one child
// frame. Forward-only frames retain port ownership for descendants but do not
// duplicate a descendant's final-output delivery.
type FramePortDeliveryMode string

const (
	FramePortDeliveryModeDeliver     FramePortDeliveryMode = "deliver"
	FramePortDeliveryModeForwardOnly FramePortDeliveryMode = "forwardOnly"
)

type ProgramFramePortBoundary string

const (
	ProgramFramePortBoundaryNone              ProgramFramePortBoundary = ""
	ProgramFramePortBoundaryPublishedWorkflow ProgramFramePortBoundary = "publishedWorkflow"
)

type ProgramFrame struct {
	ID                    ProgramFrameID          `json:"id"`
	ParentFrameID         ProgramFrameID          `json:"parentFrameID,omitempty"`
	Lifetime              ChildFrameLifetime      `json:"lifetime,omitempty"`
	Cleanup               bool                    `json:"cleanup,omitempty"`
	Depth                 int                     `json:"depth,omitempty"`
	Program               ProgramSnapshot         `json:"program"`
	State                 ProgramState            `json:"state"`
	Status                ProgramFrameState       `json:"status"`
	Path                  string                  `json:"path,omitempty"`
	CancellationRequested bool                    `json:"cancellationRequested,omitempty"`
	DeclarationPath       string                  `json:"declarationPath,omitempty"`
	CreatedAt             time.Time               `json:"createdAt"`
	UpdatedAt             time.Time               `json:"updatedAt"`
	Deadline              *time.Time              `json:"deadline,omitempty"`
	Budget                *ExecutionBudget        `json:"budget,omitempty"`
	Usage                 ExecutionBudgetUsage    `json:"usage"`
	ChildFrameIDs         []ProgramFrameID        `json:"childFrameIDs,omitempty"`
	BudgetScopeID         string                  `json:"budgetScopeID,omitempty"`
	ChildExecutionIDs     []ExecutionID           `json:"childExecutionIDs,omitempty"`
	WorkItemIDs           []WorkItemID            `json:"workItemIDs,omitempty"`
	Ports                 []PortPlan              `json:"ports,omitempty"`
	PortInputs            []PortInput             `json:"portInputs,omitempty"`
	PortDelivery          FramePortDeliveryMode   `json:"portDelivery,omitempty"`
	Output                jsonutil.CanonicalValue `json:"output,omitempty"`
	Receipt               *ExternalReceipt        `json:"receipt,omitempty"`
	Error                 *SanitizedError         `json:"error,omitempty"`
	Fork                  *ForkBoundary           `json:"fork,omitempty"`
	Joins                 []JoinBoundary          `json:"joins,omitempty"`
	Evaluation            *EvaluationBoundary     `json:"evaluation,omitempty"`
}

// ForkBoundary is a durable child-scheduling boundary. The parent frame
// persists every child ProgramFrame intent before its Fork WorkItem dispatches.
// No child starts before that WorkItem has a confirmed result.
type ForkBoundary struct {
	WorkItemID     WorkItemID           `json:"workItemID"`
	Frames         []ProgramFrameIntent `json:"frames"`
	ContinueParent bool                 `json:"continueParent,omitempty"`
}

// JoinBoundary persists a pending child completion aggregation. A parent
// interpreter receives ProgramEventChildSettled only after the typed Join
// WorkItem confirms that the named child is terminal.
type JoinBoundary struct {
	WorkItemID   WorkItemID     `json:"workItemID"`
	ChildFrameID ProgramFrameID `json:"childFrameID"`
}

type WorkItemType string

const (
	WorkItemTypeBaseTurn       WorkItemType = "baseTurn"
	WorkItemTypeTool           WorkItemType = "tool"
	WorkItemTypeChildCall      WorkItemType = "childCall"
	WorkItemTypeTransform      WorkItemType = "transform"
	WorkItemTypeCondition      WorkItemType = "condition"
	WorkItemTypeStateUpdate    WorkItemType = "stateUpdate"
	WorkItemTypeFork           WorkItemType = "fork"
	WorkItemTypeJoin           WorkItemType = "join"
	WorkItemTypeTargetResolver WorkItemType = "targetResolver"
	WorkItemTypeWait           WorkItemType = "wait"
	WorkItemTypeEmit           WorkItemType = "emit"
	WorkItemTypeCompensation   WorkItemType = "compensation"
	WorkItemTypeReconciliation WorkItemType = "reconciliation"
)

type WorkItemState string

const (
	WorkItemStateReady           WorkItemState = "ready"
	WorkItemStateBinding         WorkItemState = "binding"
	WorkItemStateDispatched      WorkItemState = "dispatched"
	WorkItemStateRetryWaiting    WorkItemState = "retryWaiting"
	WorkItemStateResourceWaiting WorkItemState = "resourceWaiting"
	WorkItemStateWaiting         WorkItemState = "waiting"
	WorkItemStateReconciling     WorkItemState = "reconciling"
	WorkItemStateCompleted       WorkItemState = "completed"
	WorkItemStateFailed          WorkItemState = "failed"
	WorkItemStateUncertain       WorkItemState = "uncertain"
	WorkItemStateCancelled       WorkItemState = "cancelled"
	WorkItemStateBlocked         WorkItemState = "blocked"
)

func (s WorkItemState) Terminal() bool {
	switch s {
	case WorkItemStateCompleted,
		WorkItemStateFailed,
		WorkItemStateUncertain,
		WorkItemStateCancelled,
		WorkItemStateBlocked:
		return true
	default:
		return false
	}
}

// EffectState records the strongest durable fact known about a business
// effect. It is distinct from WorkItem state. A WorkItem can fail while an
// external effect is confirmed, uncertain, or compensated.
type EffectState string

const (
	EffectStateNotApplicable       EffectState = "notApplicable"
	EffectStateNotStarted          EffectState = "notStarted"
	EffectStateDispatched          EffectState = "dispatched"
	EffectStateConfirmedApplied    EffectState = "confirmedApplied"
	EffectStateConfirmedNotApplied EffectState = "confirmedNotApplied"
	EffectStateUncertain           EffectState = "uncertain"
	EffectStateCompensating        EffectState = "compensating"
	EffectStateCompensated         EffectState = "compensated"
	EffectStateCompensationFailed  EffectState = "compensationFailed"
)

type EffectKind string

const (
	EffectKindRead          EffectKind = "read"
	EffectKindIdempotent    EffectKind = "idempotent"
	EffectKindKeyed         EffectKind = "keyed"
	EffectKindNonIdempotent EffectKind = "nonIdempotent"
)

type EffectContract struct {
	Kind           EffectKind `json:"kind"`
	IdempotencyKey string     `json:"idempotencyKey,omitempty"`
	KeyedNative    bool       `json:"keyedNative,omitempty"`
	Reconcile      bool       `json:"reconcile,omitempty"`
	Compensate     bool       `json:"compensate,omitempty"`
}

type ReconciliationDecision string

const (
	ReconciliationDecisionApplied    ReconciliationDecision = "applied"
	ReconciliationDecisionNotApplied ReconciliationDecision = "notApplied"
	ReconciliationDecisionUnknown    ReconciliationDecision = "unknown"
)

// WorkflowOperationTargetFacts preserve the semantic target evidence visible
// to a reconciliation block. Private clients and setup-domain handles remain
// outside this durable value.
type WorkflowOperationTargetFacts struct {
	Name         string           `json:"name"`
	WorkItemType WorkItemType     `json:"workItemType"`
	Binding      *SemanticBinding `json:"binding,omitempty"`
}

// WorkflowOperationFacts are the stable facts provided to a reconciliation
// block through the Workflow `operation` CEL variable.
type WorkflowOperationFacts struct {
	WorkItemID     WorkItemID                   `json:"workItemID"`
	AttemptID      AttemptID                    `json:"attemptID,omitempty"`
	Input          jsonutil.CanonicalValue      `json:"input"`
	Target         WorkflowOperationTargetFacts `json:"target"`
	IdempotencyKey string                       `json:"idempotencyKey,omitempty"`
	Receipt        *ExternalReceipt             `json:"receipt,omitempty"`
	Uncertainty    *SanitizedError              `json:"uncertainty"`
}

// ReconciliationWork is a durable intent boundary. It records the original
// operation facts before a reconciliation child ProgramFrame starts.
type ReconciliationWork struct {
	OriginalWorkItemID WorkItemID             `json:"originalWorkItemID"`
	Operation          WorkflowOperationFacts `json:"operation"`
}

// ReconciliationSettlement is emitted by the Workflow interpreter only after
// a reconciliation child block returns a validated typed decision. Runtime
// applies it atomically to the original WorkItem.
type ReconciliationSettlement struct {
	OriginalWorkItemID WorkItemID              `json:"originalWorkItemID"`
	Decision           ReconciliationDecision  `json:"decision"`
	Output             jsonutil.CanonicalValue `json:"output,omitempty"`
	Receipt            *ExternalReceipt        `json:"receipt,omitempty"`
	Error              *SanitizedError         `json:"error,omitempty"`
}

// WorkflowStepEffect is the evaluated declaration-level effect constraint for
// one Workflow call. Its Key is a typed value template. The interpreter
// evaluates it once when the logical WorkItem is prepared and persists the
// concrete key in EffectContract.IdempotencyKey.
type WorkflowStepEffect struct {
	Kind       EffectKind     `json:"kind"`
	Key        *WorkflowValue `json:"key,omitempty"`
	Reconcile  *WorkflowBlock `json:"reconcile,omitempty"`
	Compensate *WorkflowBlock `json:"compensate,omitempty"`
}

// WorkflowEffectPlan is persisted in an effect-bearing WorkItem. It contains
// only the reconciliation block required to recover an uncertain original
// operation. Compensation remains a separate later durable boundary.
type WorkflowEffectPlan struct {
	Reconcile  *WorkflowBlock `json:"reconcile,omitempty"`
	Compensate *WorkflowBlock `json:"compensate,omitempty"`
}

func (p WorkflowEffectPlan) Validate() error {
	if p.Reconcile == nil && p.Compensate == nil {
		return errors.New("workflow effect plan has no recovery block")
	}
	if p.Reconcile != nil {
		if err := p.Reconcile.Validate(); err != nil {
			return err
		}
	}
	if p.Compensate != nil {
		if err := p.Compensate.Validate(); err != nil {
			return err
		}
	}
	return nil
}

type RetryMatcher struct {
	Categories   []ErrorCategory         `json:"categories,omitempty"`
	Codes        []string                `json:"codes,omitempty"`
	Retryable    *bool                   `json:"retryable,omitempty"`
	EffectStates []EffectState           `json:"effectStates,omitempty"`
	Schema       jsonutil.CanonicalValue `json:"schema,omitempty"`
}

// RetryBackoff is durable retry timing policy. Durations remain typed values
// rather than generic JSON. Jitter is deterministic per WorkItem attempt.
type RetryBackoff struct {
	Initial    WorkflowDuration `json:"initial"`
	Maximum    WorkflowDuration `json:"maximum,omitempty"`
	Multiplier float64          `json:"multiplier,omitempty"`
	Jitter     float64          `json:"jitter,omitempty"`
}

// RetryPolicy includes the first dispatch attempt in MaxAttempts.
type RetryPolicy struct {
	MaxAttempts       int              `json:"maxAttempts"`
	Match             RetryMatcher     `json:"match"`
	Backoff           RetryBackoff     `json:"backoff"`
	PerAttemptTimeout WorkflowDuration `json:"perAttemptTimeout"`
}

// RetryState is durable scheduler state. It never contains a timer or
// cancellation callback.
type RetryState struct {
	ScheduledAt   time.Time       `json:"scheduledAt"`
	NextAttemptAt time.Time       `json:"nextAttemptAt"`
	LastError     *SanitizedError `json:"lastError,omitempty"`
}

// WorkflowResourceRate is the durable declaration-level rate capacity. Units
// are consumed in fixed windows of Per. Burst is additional capacity available
// within one window.
type WorkflowResourceRate struct {
	Units int              `json:"units"`
	Per   WorkflowDuration `json:"per"`
	Burst int              `json:"burst,omitempty"`
}

// WorkflowResourceDefinition is a named resource available to all attached
// ProgramFrames inside one Execution. It contains no process-local lock,
// ticker, channel, callback, or client.
type WorkflowResourceDefinition struct {
	Name        string                `json:"name"`
	Concurrency int                   `json:"concurrency,omitempty"`
	Rate        *WorkflowResourceRate `json:"rate,omitempty"`
	Keyed       bool                  `json:"keyed,omitempty"`
}

// ResourceClaim is an evaluated WorkItem claim. Key is a concrete durable
// value evaluated once before the WorkItem intent is persisted.
type ResourceClaim struct {
	Resource string `json:"resource"`
	Units    int    `json:"units"`
	Key      string `json:"key,omitempty"`
}

// ResourceLease records a held claim. It is part of the existing Execution
// document and never contains a mutex, cancellation function, or timer.
type ResourceLease struct {
	WorkItemID WorkItemID     `json:"workItemID,omitempty"`
	FrameID    ProgramFrameID `json:"frameID,omitempty"`
	Resource   string         `json:"resource"`
	Units      int            `json:"units"`
	Key        string         `json:"key,omitempty"`
	AcquiredAt time.Time      `json:"acquiredAt"`
}

// ResourceRateWindow is durable rate-accounting state for one declared
// resource. The Runtime reconstructs timing behavior from these facts after
// restore.
type ResourceRateWindow struct {
	Resource      string    `json:"resource"`
	WindowStarted time.Time `json:"windowStarted"`
	UnitsConsumed int       `json:"unitsConsumed"`
}

type ResourceWaitReason string

const (
	ResourceWaitReasonConcurrency ResourceWaitReason = "concurrency"
	ResourceWaitReasonKeyed       ResourceWaitReason = "keyed"
	ResourceWaitReasonRate        ResourceWaitReason = "rate"
)

// ResourceWaitState is durable scheduler state. WakeAt is absent for keyed
// and concurrency waits because the owning Runtime wakes them after lease
// release. A rate wait always has a WakeAt.
type ResourceWaitState struct {
	Reason     ResourceWaitReason `json:"reason"`
	WakeAt     *time.Time         `json:"wakeAt,omitempty"`
	Generation uint64             `json:"generation"`
}

type WorkItem struct {
	ID                     WorkItemID              `json:"id"`
	FrameID                ProgramFrameID          `json:"frameID"`
	Type                   WorkItemType            `json:"type"`
	OriginWorkItemID       WorkItemID              `json:"originWorkItemID,omitempty"`
	State                  WorkItemState           `json:"state"`
	ProgramPath            string                  `json:"programPath,omitempty"`
	DeclarationPath        string                  `json:"declarationPath,omitempty"`
	Dependencies           []WorkItemID            `json:"dependencies,omitempty"`
	AttemptIDs             []AttemptID             `json:"attemptIDs,omitempty"`
	Deadline               *time.Time              `json:"deadline,omitempty"`
	Effect                 EffectContract          `json:"effect"`
	EffectState            EffectState             `json:"effectState,omitempty"`
	EffectPlan             *WorkflowEffectPlan     `json:"effectPlan,omitempty"`
	Automatic              bool                    `json:"automatic"`
	Retry                  *RetryPolicy            `json:"retry,omitempty"`
	RetryState             *RetryState             `json:"retryState,omitempty"`
	Budget                 *ExecutionBudget        `json:"budget,omitempty"`
	BudgetScopeID          string                  `json:"budgetScopeID,omitempty"`
	Usage                  ExecutionBudgetUsage    `json:"usage"`
	Cleanup                bool                    `json:"cleanup,omitempty"`
	SagaID                 string                  `json:"sagaID,omitempty"`
	CompensationPolicy     CompensationErrorPolicy `json:"compensationPolicy,omitempty"`
	Requested              bool                    `json:"requested"`
	RetainClaimsForFrame   bool                    `json:"retainClaimsForFrame,omitempty"`
	RetainClaimsForFrameID ProgramFrameID          `json:"retainClaimsForFrameID,omitempty"`
	StepExecutionReserved  bool                    `json:"stepExecutionReserved,omitempty"`
	Claims                 []ResourceClaim         `json:"claims,omitempty"`
	ResourceWait           *ResourceWaitState      `json:"resourceWait,omitempty"`
	BudgetConcurrencyWait  bool                    `json:"budgetConcurrencyWait,omitempty"`
	Ports                  []PortPlan              `json:"ports,omitempty"`
	PortInputs             []PortInput             `json:"portInputs,omitempty"`
	PortStreams            []PortStream            `json:"portStreams,omitempty"`
	Input                  WorkItemPayload         `json:"input"`
	Binding                *SemanticBinding        `json:"binding,omitempty"`
	ConsumedByWorkItemID   WorkItemID              `json:"consumedByWorkItemID,omitempty"`
	Output                 *WorkItemOutput         `json:"output,omitempty"`
	Error                  *SanitizedError         `json:"error,omitempty"`
	CreatedAt              time.Time               `json:"createdAt"`
	UpdatedAt              time.Time               `json:"updatedAt"`
	DispatchedAt           *time.Time              `json:"dispatchedAt,omitempty"`
	CompletedAt            *time.Time              `json:"completedAt,omitempty"`
	WaitID                 basesession.WaitID      `json:"waitID,omitempty"`
	Evaluation             *EvaluationBoundary     `json:"evaluation,omitempty"`
}

// BaseTurnAdmission is the only temporary duplicate of Base interaction
// facts. Workflow retains it while a graph node has durable admission intent
// but Base has not accepted the Turn. Runtime removes it after acceptance or
// authoritative Base snapshot reconciliation.
type BaseTurnAdmission struct {
	Foreground             bool                              `json:"foreground,omitempty"`
	Conversation           *basesession.ConversationBoundary `json:"conversation,omitempty"`
	CurrentMessageID       basesession.MessageID             `json:"currentMessageID,omitempty"`
	ReuseConversationInput bool                              `json:"reuseConversationInput,omitempty"`
	CurrentContext         []string                          `json:"currentContext,omitempty"`
	Limits                 *basesession.TurnLimits           `json:"limits,omitempty"`
	Owner                  basesession.TurnOwner             `json:"owner"`
	Scope                  basesession.InteractionScope      `json:"scope"`
	Policy                 basesession.TurnExecutionPolicy   `json:"policy"`
	Defaults               basesession.SessionConfiguration  `json:"defaults"`
	CapturedInvocation     *basesession.CapturedInvocation   `json:"capturedInvocation,omitempty"`
	History                []basesession.ConversationMessage `json:"history,omitempty"`

	// Current exists only for an explicit isolated interaction. Foreground
	// admissions consume the already-admitted conversation message identified
	// by Conversation and CurrentMessageID.
	Current *basesession.ConversationMessage `json:"current,omitempty"`
}

// BaseTurnWork is one graph node's durable relation to a BaseSession Turn.
// After admission it retains graph-owned references and routing policy only.
// A graph retry reconstructs a new temporary admission from the previous
// authoritative Base Turn rather than retaining another executable transcript.
type BaseTurnWork struct {
	Admission *BaseTurnAdmission         `json:"admission,omitempty"`
	Reference *BaseTurnReference         `json:"reference,omitempty"`
	Handoff   *ConversationHandoffIntent `json:"handoff,omitempty"`

	// RetrySourceTurnID exists only between retry scheduling and persistence
	// of the next Base admission. BaseSession reconstructs the source Turn
	// semantics from this identity. WorkflowSession does not retain a copied
	// transcript, invocation, configuration, or provider preparation.
	//
	// Retry-boundary Model and Agent children use the same source-only
	// transfer. Historical relations belong to Attempt.
	RetrySourceTurnID basesession.TurnID `json:"retrySourceTurnID,omitempty"`
}

type BaseTurnControlKind string

const (
	BaseTurnControlKindCancel BaseTurnControlKind = "cancel"
)

type BaseTurnControlState string

const (
	BaseTurnControlStatePending   BaseTurnControlState = "pending"
	BaseTurnControlStateDelivered BaseTurnControlState = "delivered"
	BaseTurnControlStateFailed    BaseTurnControlState = "failed"
)

// BaseTurnControl is one durable Workflow-to-Base command obligation. Pending
// controls are retried after recovery only after the referenced Base Turn is
// known to be admitted.
type BaseTurnControl struct {
	Kind      BaseTurnControlKind   `json:"kind"`
	CommandID basesession.CommandID `json:"commandID"`
	State     BaseTurnControlState  `json:"state"`
	Error     string                `json:"error,omitempty"`
}

type BaseTurnOperationUsage struct {
	OperationID      basesession.ModelOperationID `json:"operationID"`
	Tokens           int                          `json:"tokens"`
	Settled          bool                         `json:"settled"`
	UsageUnavailable bool                         `json:"usageUnavailable,omitempty"`
}

type BaseTurnReference struct {
	TurnID                basesession.TurnID          `json:"turnID"`
	CommandID             basesession.CommandID       `json:"commandID"`
	Admitted              bool                        `json:"admitted"`
	Controls              []BaseTurnControl           `json:"controls,omitempty"`
	ConstraintError       *SanitizedError             `json:"constraintError,omitempty"`
	AccountedOperations   []BaseTurnOperationUsage    `json:"accountedOperations,omitempty"`
	AccountedToolAttempts []basesession.ToolAttemptID `json:"accountedToolAttempts,omitempty"`
}

// BaseTurnOutput is a deliberate graph projection. The Base Turn and its
// ModelOperations remain authoritative for protocol output, usage, streams,
// debugger facts, Tool calls, waits, and results.
type BaseTurnOutput struct {
	TurnID      basesession.TurnID           `json:"turnID"`
	OperationID basesession.ModelOperationID `json:"operationID,omitempty"`
	Text        string                       `json:"text,omitempty"`
}

// WorkItemPayload is a closed tagged union. It must contain exactly one
// non-nil member that matches WorkItem.Type.
type WorkItemPayload struct {
	BaseTurn       *BaseTurnWork       `json:"baseTurn,omitempty"`
	Tool           *ToolWork           `json:"tool,omitempty"`
	ChildCall      *ChildCallWork      `json:"childCall,omitempty"`
	Transform      *TransformWork      `json:"transform,omitempty"`
	Condition      *ConditionWork      `json:"condition,omitempty"`
	StateUpdate    *StateUpdateWork    `json:"stateUpdate,omitempty"`
	Fork           *ForkWork           `json:"fork,omitempty"`
	Join           *JoinWork           `json:"join,omitempty"`
	TargetResolver *TargetResolverWork `json:"targetResolver,omitempty"`
	Wait           *WaitWork           `json:"wait,omitempty"`
	Emit           *EmitWork           `json:"emit,omitempty"`
	Compensation   *CompensationWork   `json:"compensation,omitempty"`
	Reconciliation *ReconciliationWork `json:"reconciliation,omitempty"`
}

type ToolWork struct {
	Invocation basesession.DirectToolInvocation `json:"invocation"`
}

// ChildCallWork is the durable outer Workflow call boundary for a child
// ProgramFrame. It records orchestration facts only. The nested Workflow owns
// its graph work and references Base Turns for model interactions.
type ChildCallWork struct {
	Target     string                  `json:"target"`
	Input      jsonutil.CanonicalValue `json:"input"`
	Context    jsonutil.CanonicalValue `json:"context,omitempty"`
	Completion CompletionHandle        `json:"completion"`
}

type TransformWork struct {
	Input        jsonutil.CanonicalValue `json:"input"`
	OutputSchema jsonutil.CanonicalValue `json:"outputSchema,omitempty"`
}

type ConditionWork struct {
	Input jsonutil.CanonicalValue `json:"input"`
}

type StateAssignment struct {
	Path  string                  `json:"path"`
	Value jsonutil.CanonicalValue `json:"value"`
}

type StateUpdateWork struct {
	// StateOwnerID identifies the nearest state-owning scope that supplied
	// Base and Schema. It prevents a child frame from applying its result to
	// a different state boundary after restore or structured control flow.
	StateOwnerID string `json:"stateOwnerID"`

	// Base is the immutable state snapshot observed when the Workflow step was
	// prepared. All assignments apply atomically to this value.
	Base jsonutil.CanonicalValue `json:"base"`

	// Schema is the state-owning block boundary. It is generic JSON Schema
	// data, not a compiled schema.
	Schema jsonutil.CanonicalValue `json:"schema,omitempty"`

	Assignments []StateAssignment `json:"assignments,omitempty"`
	RemovePaths []string          `json:"removePaths,omitempty"`
}

type ForkWork struct {
	ChildFrames []ProgramFrameID `json:"childFrames"`
}

type JoinWorkPolicy string

const (
	JoinWorkPolicyChildSettled JoinWorkPolicy = "child-settled"
)

type JoinWork struct {
	ChildFrames []ProgramFrameID `json:"childFrames"`
	Policy      JoinWorkPolicy   `json:"policy"`
	Quorum      int              `json:"quorum,omitempty"`
}

// TargetResolverWork is a durable resolver result boundary. The interpreter
// evaluates declaration templates once, stores normalized candidate members in
// this intent, then persists a resolver WorkItem before accepting membership.
// This prevents selection from changing during retries or recovery.
type TargetResolverWork struct {
	TargetSet string   `json:"targetSet"`
	Members   []string `json:"members"`
}

type TargetResolverOutput struct {
	TargetSet string   `json:"targetSet"`
	Members   []string `json:"members"`
}

type WaitWork struct {
	Request WaitRequest `json:"request"`
}

type EmitDestination struct {
	Channel string `json:"channel,omitempty"`
	Event   string `json:"event,omitempty"`
}

// CompletionHandle identifies one durable WorkItem or ProgramFrame. A caller
// can wait for only one target per wait.
type CompletionHandle struct {
	WorkItemID  WorkItemID     `json:"workItemID,omitempty"`
	FrameID     ProgramFrameID `json:"frameID,omitempty"`
	ExecutionID ExecutionID    `json:"executionID,omitempty"`
}

// ExecutionSignal is the durable event envelope accepted by SignalExecution.
// ConsumedBy is scoped to one durable wait, not globally destructive.
type ExecutionSignal struct {
	ID                       string                    `json:"id"`
	Name                     string                    `json:"name"`
	Source                   string                    `json:"source,omitempty"`
	Data                     jsonutil.CanonicalValue   `json:"data"`
	Correlation              jsonutil.CanonicalValue   `json:"correlation,omitempty"`
	CreatedAt                time.Time                 `json:"createdAt"`
	ConsumedBy               []basesession.WaitID      `json:"consumedBy,omitempty"`
	OwnerWorkItemID          WorkItemID                `json:"ownerWorkItemID,omitempty"`
	OwnerFrameID             ProgramFrameID            `json:"ownerFrameID,omitempty"`
	ConsumedSubscriptions    []string                  `json:"consumedSubscriptions,omitempty"`
	SubscriptionConsumptions []SubscriptionConsumption `json:"subscriptionConsumptions,omitempty"`
}

// SubscriptionConsumption identifies one subscription-scoped event
// consumption fact. FrameID is required because inherited subscriptions can
// have the same declaration name in more than one active ProgramFrame.
type SubscriptionConsumption struct {
	FrameID      ProgramFrameID `json:"frameID"`
	Subscription string         `json:"subscription"`
}

// ChannelMessage is one retained local channel record.
type ChannelMessage struct {
	ID               string                  `json:"id"`
	Sequence         uint64                  `json:"sequence"`
	Channel          string                  `json:"channel"`
	Kind             string                  `json:"kind,omitempty"`
	Data             jsonutil.CanonicalValue `json:"data"`
	Correlation      jsonutil.CanonicalValue `json:"correlation,omitempty"`
	DeduplicationKey string                  `json:"deduplicationKey,omitempty"`
	CreatedAt        time.Time               `json:"createdAt"`
	ConsumedBy       []basesession.WaitID    `json:"consumedBy,omitempty"`
	OwnerWorkItemID  WorkItemID              `json:"ownerWorkItemID,omitempty"`
	OwnerFrameID     ProgramFrameID          `json:"ownerFrameID,omitempty"`
	AttemptID        AttemptID               `json:"attemptID,omitempty"`
}

// ChannelLog is an invocation-local append-only channel log.
type ChannelLog struct {
	Name         string           `json:"name"`
	NextSequence uint64           `json:"nextSequence"`
	MaxMessages  int              `json:"maxMessages,omitempty"`
	MaxBytes     int              `json:"maxBytes,omitempty"`
	Bytes        int              `json:"bytes,omitempty"`
	Messages     []ChannelMessage `json:"messages"`
}

// EmitReceipt confirms durable local channel or execution-event acceptance.
type EmitReceipt struct {
	ID               string          `json:"id"`
	Destination      EmitDestination `json:"destination"`
	Sequence         uint64          `json:"sequence,omitempty"`
	DeduplicationKey string          `json:"deduplicationKey,omitempty"`
	AcceptedAt       time.Time       `json:"acceptedAt"`
}

type EmitWork struct {
	Destination       EmitDestination         `json:"destination"`
	Kind              string                  `json:"kind,omitempty"`
	Data              jsonutil.CanonicalValue `json:"data"`
	Correlation       jsonutil.CanonicalValue `json:"correlation,omitempty"`
	DeduplicationKey  string                  `json:"deduplicationKey,omitempty"`
	EventSource       string                  `json:"eventSource,omitempty"`
	DataSchema        jsonutil.CanonicalValue `json:"dataSchema,omitempty"`
	CorrelationSchema jsonutil.CanonicalValue `json:"correlationSchema,omitempty"`
	MaxMessages       int                     `json:"maxMessages,omitempty"`
	MaxBytes          int                     `json:"maxBytes,omitempty"`
}

type CompensationWork struct {
	OriginalWorkItemID  WorkItemID              `json:"originalWorkItemID"`
	EffectID            EffectRecordID          `json:"effectID"`
	Input               jsonutil.CanonicalValue `json:"input,omitempty"`
	CompensationFrameID ProgramFrameID          `json:"compensationFrameID"`
	Completed           jsonutil.CanonicalValue `json:"completed"`
}

type SemanticBinding struct {
	Version           string                    `json:"version"`
	Artifacts         []basesession.ArtifactPin `json:"artifacts,omitempty"`
	TargetFingerprint string                    `json:"targetFingerprint"`
	BoundAt           time.Time                 `json:"boundAt"`
}

type WorkItemOutput struct {
	BaseTurn       *BaseTurnOutput                  `json:"baseTurn,omitempty"`
	Tool           *basesession.ToolExecutionResult `json:"tool,omitempty"`
	Value          jsonutil.CanonicalValue          `json:"value,omitempty"`
	Emit           *EmitReceipt                     `json:"emit,omitempty"`
	TargetResolver *TargetResolverOutput            `json:"targetResolver,omitempty"`
	Receipt        *ExternalReceipt                 `json:"receipt,omitempty"`
}

type ExternalReceipt struct {
	System      string      `json:"system"`
	Reference   string      `json:"reference"`
	ConfirmedAt time.Time   `json:"confirmedAt"`
	EffectState EffectState `json:"effectState,omitempty"`
}

type AttemptState string

const (
	AttemptStateIntent     AttemptState = "intent"
	AttemptStateDispatched AttemptState = "dispatched"
	AttemptStateConfirmed  AttemptState = "confirmed"
	AttemptStateFailed     AttemptState = "failed"
	AttemptStateUncertain  AttemptState = "uncertain"
	AttemptStateCancelled  AttemptState = "cancelled"
)

type Attempt struct {
	ID         AttemptID    `json:"id"`
	WorkItemID WorkItemID   `json:"workItemID"`
	State      AttemptState `json:"state"`

	// BaseTurnID is set only for Base Turn work. Attempt owns the durable
	// historical graph-attempt to Base-Turn relationship.
	BaseTurnID     basesession.TurnID `json:"baseTurnID,omitempty"`
	Number         int                `json:"number"`
	IdempotencyKey string             `json:"idempotencyKey,omitempty"`
	EffectState    EffectState        `json:"effectState,omitempty"`
	StartedAt      time.Time          `json:"startedAt"`
	Deadline       *time.Time         `json:"deadline,omitempty"`
	FinishedAt     *time.Time         `json:"finishedAt,omitempty"`
	Receipt        *ExternalReceipt   `json:"receipt,omitempty"`
	Output         *WorkItemOutput    `json:"output,omitempty"`
	Error          *SanitizedError    `json:"error,omitempty"`
}

type WaitKind string

const (
	WaitKindApproval WaitKind = "approval"
	WaitKindManual   WaitKind = "manual"
	WaitKindHuman    WaitKind = "human"
	WaitKindTimer    WaitKind = "timer"
	WaitKindEvent    WaitKind = "event"
	WaitKindChannel  WaitKind = "channel"
	WaitKindChild    WaitKind = "child"
	WaitKindRecovery WaitKind = "recovery"
)

const recoveryReviewWorkItemID WorkItemID = WorkItemID(
	WaitKindRecovery,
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
	WaitResolutionExecute       WaitResolution = "execute"
	WaitResolutionRespond       WaitResolution = "respond"
	WaitResolutionSignal        WaitResolution = "signal"
)

// WaitResolutionIntent is the accepted durable command meaning. It remains
// attached to its Wait until the owner settles the requested resolution.
type WaitResolutionIntent struct {
	Meta        CommandMeta             `json:"meta"`
	SessionID   basesession.SessionID   `json:"sessionID"`
	ExecutionID ExecutionID             `json:"executionID"`
	WaitID      basesession.WaitID      `json:"waitID"`
	Resolution  WaitResolution          `json:"resolution"`
	Response    jsonutil.CanonicalValue `json:"response,omitempty"`
	Actor       *HumanActor             `json:"actor,omitempty"`
	Receipt     CommandReceipt          `json:"receipt"`
	RequestedAt time.Time               `json:"requestedAt"`
}

type WaitRequest struct {
	Kind               WaitKind                `json:"kind"`
	Summary            jsonutil.CanonicalValue `json:"summary,omitempty"`
	InputSchema        jsonutil.CanonicalValue `json:"inputSchema,omitempty"`
	AllowedResolutions []WaitResolution        `json:"allowedResolutions"`
	Deadline           *time.Time              `json:"deadline,omitempty"`
	RuntimeBound       bool                    `json:"runtimeBound"`

	Correlation       jsonutil.CanonicalValue `json:"correlation,omitempty"`
	CorrelationSchema jsonutil.CanonicalValue `json:"correlationSchema,omitempty"`
	DataSchema        jsonutil.CanonicalValue `json:"dataSchema,omitempty"`
	EventSource       string                  `json:"eventSource,omitempty"`
	Filter            *WorkflowWaitFilter     `json:"filter,omitempty"`

	Subscription        string            `json:"subscription,omitempty"`
	SubscriptionFrameID ProgramFrameID    `json:"subscriptionFrameID,omitempty"`
	Signal              string            `json:"signal,omitempty"`
	Channel             string            `json:"channel,omitempty"`
	Cursor              uint64            `json:"cursor,omitempty"`
	Consume             bool              `json:"consume,omitempty"`
	Completion          *CompletionHandle `json:"completion,omitempty"`
	Timer               *TimerWait        `json:"timer,omitempty"`

	Assignees *WaitAssignees          `json:"assignees,omitempty"`
	Request   jsonutil.CanonicalValue `json:"request,omitempty"`
}

type WaitAssignees struct {
	Users []string `json:"users,omitempty"`
	Roles []string `json:"roles,omitempty"`
}

type Wait struct {
	ID               basesession.WaitID      `json:"id"`
	WorkItemID       WorkItemID              `json:"workItemID"`
	Status           WaitStatus              `json:"status"`
	Request          WaitRequest             `json:"request"`
	Resolution       WaitResolution          `json:"resolution,omitempty"`
	Response         jsonutil.CanonicalValue `json:"response,omitempty"`
	CreatedAt        time.Time               `json:"createdAt"`
	UpdatedAt        time.Time               `json:"updatedAt"`
	ResolvedBy       *HumanActor             `json:"resolvedBy,omitempty"`
	Error            *SanitizedError         `json:"error,omitempty"`
	ResolutionIntent *WaitResolutionIntent   `json:"resolutionIntent,omitempty"`
}

type SanitizedError struct {
	Code      string                  `json:"code"`
	Category  ErrorCategory           `json:"category,omitempty"`
	Message   string                  `json:"message"`
	Retryable bool                    `json:"retryable,omitempty"`
	StepPath  string                  `json:"stepPath,omitempty"`
	Effect    EffectState             `json:"effectState,omitempty"`
	Details   jsonutil.CanonicalValue `json:"details,omitempty"`
	Causes    []SanitizedError        `json:"causes,omitempty"`
}

type ProgramEventKind string

const (
	ProgramEventStarted      ProgramEventKind = "started"
	ProgramEventActivity     ProgramEventKind = "activity"
	ProgramEventWorkSettled  ProgramEventKind = "workSettled"
	ProgramEventChildSettled ProgramEventKind = "childSettled"
	ProgramEventContinue     ProgramEventKind = "continue"
	ProgramEventCancelled    ProgramEventKind = "cancelled"
)

type ProgramEvent struct {
	Kind         ProgramEventKind `json:"kind"`
	At           time.Time        `json:"at"`
	ActivityID   ActivityID       `json:"activityID,omitempty"`
	WorkItemID   WorkItemID       `json:"workItemID,omitempty"`
	ChildFrameID ProgramFrameID   `json:"childFrameID,omitempty"`
}

type ProgramFrameIntent struct {
	ID              ProgramFrameID           `json:"id,omitempty"`
	ExecutionID     ExecutionID              `json:"executionID,omitempty"`
	Path            string                   `json:"path,omitempty"`
	DeclarationPath string                   `json:"declarationPath,omitempty"`
	Program         ProgramSnapshot          `json:"program"`
	Deadline        *time.Time               `json:"deadline,omitempty"`
	Budget          *ExecutionBudget         `json:"budget,omitempty"`
	Lifetime        ChildFrameLifetime       `json:"lifetime,omitempty"`
	WorkflowNesting bool                     `json:"workflowNesting,omitempty"`
	Cleanup         bool                     `json:"cleanup,omitempty"`
	Ownership       *ChildExecutionOwnership `json:"ownership,omitempty"`
	Claims          []ResourceClaim          `json:"claims,omitempty"`
	Ports           []PortPlan               `json:"ports,omitempty"`
	PortDelivery    FramePortDeliveryMode    `json:"portDelivery,omitempty"`
	PortBoundary    ProgramFramePortBoundary `json:"portBoundary,omitempty"`
	PortInputs      []PortInput              `json:"portInputs,omitempty"`
	BudgetScopeID   string                   `json:"budgetScopeID,omitempty"`
	Evaluation      *EvaluationBoundary      `json:"evaluation,omitempty"`
}

type WorkItemIntent struct {
	ID                   WorkItemID              `json:"id,omitempty"`
	ProgramPath          string                  `json:"programPath,omitempty"`
	DeclarationPath      string                  `json:"declarationPath,omitempty"`
	BudgetScopeID        string                  `json:"budgetScopeID,omitempty"`
	Type                 WorkItemType            `json:"type"`
	OriginWorkItemID     WorkItemID              `json:"originWorkItemID,omitempty"`
	Automatic            bool                    `json:"automatic"`
	Deadline             *time.Time              `json:"deadline,omitempty"`
	Effect               EffectContract          `json:"effect"`
	Retry                *RetryPolicy            `json:"retry,omitempty"`
	EffectPlan           *WorkflowEffectPlan     `json:"effectPlan,omitempty"`
	Budget               *ExecutionBudget        `json:"budget,omitempty"`
	Cleanup              bool                    `json:"cleanup,omitempty"`
	SagaID               string                  `json:"sagaID,omitempty"`
	CompensationPolicy   CompensationErrorPolicy `json:"compensationPolicy,omitempty"`
	Claims               []ResourceClaim         `json:"claims,omitempty"`
	Dependencies         []WorkItemID            `json:"dependencies,omitempty"`
	RetainClaimsForFrame bool                    `json:"retainClaimsForFrame,omitempty"`
	Ports                []PortPlan              `json:"ports,omitempty"`
	Input                WorkItemPayload         `json:"input"`
	PortInputs           []PortInput             `json:"portInputs,omitempty"`
	Evaluation           *EvaluationBoundary     `json:"evaluation,omitempty"`
}

type ProgramTransition struct {
	State                   ProgramState               `json:"state"`
	Status                  *ProgramFrameState         `json:"status,omitempty"`
	Output                  jsonutil.CanonicalValue    `json:"output,omitempty"`
	Error                   *SanitizedError            `json:"error,omitempty"`
	Activities              []Activity                 `json:"activities,omitempty"`
	Frames                  []ProgramFrameIntent       `json:"frames,omitempty"`
	WorkItems               []WorkItemIntent           `json:"workItems,omitempty"`
	ForkClaims              []ResourceClaim            `json:"forkClaims,omitempty"`
	ReleaseFrameClaims      bool                       `json:"releaseFrameClaims,omitempty"`
	CancelChildPaths        []string                   `json:"cancelChildPaths,omitempty"`
	CancelChildFrameIDs     []ProgramFrameID           `json:"cancelChildFrameIDs,omitempty"`
	CancelChildExecutionIDs []ExecutionID              `json:"cancelChildExecutionIDs,omitempty"`
	CancelWorkItemIDs       []WorkItemID               `json:"cancelWorkItemIDs,omitempty"`
	Reconciliations         []ReconciliationSettlement `json:"reconciliations,omitempty"`
	Compensations           []CompensationSettlement   `json:"compensations,omitempty"`
	ContinueParent          bool                       `json:"continueParent,omitempty"`
}

type ProgramInterpreter interface {
	ID() string
	Version() uint32
	ValidateSnapshot(snapshot ProgramSnapshot) error
	ValidateState(state ProgramState) error
	InitialState(snapshot ProgramSnapshot, logicalTime time.Time) (ProgramState, error)
	Advance(frame ProgramFrame, execution Execution, event ProgramEvent) (ProgramTransition, error)
}

// WorkPortStream is the narrow runtime-owned callback used by a bound
// external domain to append a value to one declared streamed output port.
// The callback is process-private and is never serialized.
type WorkPortStream struct {
	Emit func(name string, value jsonutil.CanonicalValue) error `json:"-"`
}

type WorkDispatchRequest struct {
	Session    Session
	Execution  Execution
	WorkItem   WorkItem
	PortStream WorkPortStream `json:"-"`
}

type BindResult struct {
	SemanticBinding      SemanticBinding
	Wait                 *WaitRequest
	ImmediateOutput      *WorkItemOutput
	ImmediateEffectState *EffectState `json:"-"`
	Private              any          `json:"-"`
}

type BoundWork struct {
	SemanticBinding SemanticBinding
	Private         any `json:"-"`
}

type WorkExecutionResult struct {
	Output      *WorkItemOutput
	Error       *SanitizedError
	Confirmed   bool
	EffectState *EffectState
}

type WaitResolutionRequest struct {
	Session    Session
	Execution  Execution
	WorkItem   WorkItem
	Wait       Wait
	Resolution WaitResolution
	Response   jsonutil.CanonicalValue
	Private    any `json:"-"`
}

type WaitResolutionResult struct {
	Resume      bool
	Bound       *BoundWork
	Output      *WorkItemOutput
	Error       *SanitizedError
	Confirmed   bool
	EffectState *EffectState
}

type WorkBinder interface {
	BindWork(ctx context.Context, req WorkDispatchRequest) (BindResult, error)
	ExecuteWork(ctx context.Context, req WorkDispatchRequest, work BoundWork) (WorkExecutionResult, error)
	ResolveWait(ctx context.Context, req WaitResolutionRequest) (WaitResolutionResult, error)
}

type WorkflowAdmissionRequest struct {
	SessionID   basesession.SessionID         `json:"sessionID"`
	ExecutionID ExecutionID                   `json:"executionID"`
	Workflow    basesession.ArtifactSelection `json:"workflow"`
	Input       jsonutil.CanonicalValue       `json:"input"`
	TurnLimits  *basesession.TurnLimits       `json:"turnLimits,omitempty"`
}

type WorkflowAdmissionResult struct {
	Program     ProgramSnapshot                    `json:"program"`
	BindingPins map[string]basesession.ArtifactPin `json:"-"`
}

type CheckpointView struct {
	Reason     CheckpointReason        `json:"reason"`
	Session    Session                 `json:"session"`
	CommandIDs []basesession.CommandID `json:"commandIDs,omitempty"`
	CreatedAt  time.Time               `json:"createdAt"`
}

type CheckpointSink interface {
	HandleCheckpoint(ctx context.Context, checkpoint CheckpointView) error
}

// CheckpointCommitStatus permits a Store to report that the semantic document
// was committed even though a derived read model could not be updated. Runtime
// advances its durable event sequence only when this method returns true.
type CheckpointCommitStatus interface {
	CheckpointCommitted() bool
}

type RuntimeRestorer interface {
	RestoreSession(ctx context.Context, session Session) error
}

type RecoverySource interface {
	Restore(ctx context.Context, restorer RuntimeRestorer) error
}

type RuntimeEventKind string

const (
	RuntimeEventSessionCreated           RuntimeEventKind = "sessionCreated"
	RuntimeEventSessionChanged           RuntimeEventKind = "sessionChanged"
	RuntimeEventSessionDeleted           RuntimeEventKind = "sessionDeleted"
	RuntimeEventPendingInputChanged      RuntimeEventKind = "pendingInputChanged"
	RuntimeEventConversationReplaced     RuntimeEventKind = "conversationReplaced"
	RuntimeEventConversationMessageAdded RuntimeEventKind = "conversationMessageAdded"
	RuntimeEventExecutionChanged         RuntimeEventKind = "executionChanged"
	RuntimeEventWorkChanged              RuntimeEventKind = "workChanged"
	RuntimeEventWaitChanged              RuntimeEventKind = "waitChanged"
	RuntimeEventRecoveryApplied          RuntimeEventKind = "recoveryApplied"
	RuntimeEventResponseTextDelta        RuntimeEventKind = "responseTextDelta"
	RuntimeEventResponseThinkingDelta    RuntimeEventKind = "responseThinkingDelta"
	RuntimeEventResponseCompleted        RuntimeEventKind = "responseCompleted"
	RuntimeEventResponseChanged          RuntimeEventKind = "responseChanged"
	RuntimeEventResponseAppsChanged      RuntimeEventKind = "responseAppsChanged"
	RuntimeEventResponseAppToolResult    RuntimeEventKind = "responseAppToolResult"
	RuntimeEventResyncRequired           RuntimeEventKind = "resyncRequired"
)

// SessionComposerConfigurationPresentation contains safe, durable Composer
// selection state. It intentionally excludes opaque Session metadata because
// Composer restoration does not require it and metadata can be application
// private.
type SessionComposerConfigurationPresentation struct {
	Configuration basesession.SessionConfiguration `json:"configuration"`
}

// BuildSessionComposerConfigurationPresentation creates the only public
// Composer configuration projection. It does not expose provider replay
// values, credentials, callbacks, attachment representations, or opaque
// metadata.
func BuildSessionComposerConfigurationPresentation(
	value basesession.SessionConfiguration,
) SessionComposerConfigurationPresentation {
	configuration := jsonutil.CloneJSONInValue(value)
	configuration.Metadata = nil
	return SessionComposerConfigurationPresentation{
		Configuration: configuration,
	}
}

// SessionLifecyclePresentation is a narrow Runtime-owned read model. It is
// intentionally limited to lifecycle and delivery facts and contains no
// conversation, execution, attachment, or provider state.
type SessionLifecyclePresentation struct {
	Ready          bool                   `json:"ready"`
	Initialization *SessionInitialization `json:"initialization,omitempty"`
	Closing        *SessionClosing        `json:"closing,omitempty"`
}

// WorkflowSessionEventState is lightweight Session state included with each
// Workflow event. It is not a Session snapshot and contains no attachment
// representation content.
type WorkflowSessionEventState struct {
	Revision              basesession.Revision                      `json:"revision"`
	WorkflowRevision      basesession.Revision                      `json:"workflowRevision"`
	ConversationRevision  basesession.Revision                      `json:"conversationRevision"`
	ConversationEpoch     basesession.Revision                      `json:"conversationEpoch"`
	ConversationBoundary  basesession.ConversationBoundary          `json:"conversationBoundary"`
	Title                 string                                    `json:"title,omitempty"`
	Owner                 basesession.SessionOwner                  `json:"owner,omitempty"`
	HasPendingInput       bool                                      `json:"hasPendingInput"`
	PendingInputCommandID basesession.CommandID                     `json:"pendingInputCommandID,omitempty"`
	PendingInputUpdatedAt time.Time                                 `json:"pendingInputUpdatedAt,omitzero"`
	Selection             *WorkflowSelection                        `json:"selection,omitempty"`
	Initialization        *SessionInitialization                    `json:"initialization,omitempty"`
	Closing               *SessionClosing                           `json:"closing,omitempty"`
	ForegroundExecutionID ExecutionID                               `json:"foregroundExecutionID,omitempty"`
	ComposerConfiguration *SessionComposerConfigurationPresentation `json:"composerConfiguration,omitempty"`
}

// WorkflowResponseDeltaEventData is one provider stream callback projected
// through the owning Workflow WorkItem. Event kind identifies text versus
// thinking.
type WorkflowResponseDeltaEventData struct {
	Text string `json:"text"`

	// ByteOffset is the UTF-8 byte offset within this response's text or
	// thinking stream. Each stream has its own offsets.
	ByteOffset uint64 `json:"byteOffset"`
}

// WorkflowResponseContinuationPresentation is the currently staged
// continuation input for one response. Attachment handles are preserved, but
// command-only attachment references and provider replay data are excluded.
type WorkflowResponseContinuationPresentation struct {
	Revision         basesession.Revision                 `json:"revision"`
	ConsumedRevision basesession.Revision                 `json:"consumedRevision,omitempty"`
	Text             string                               `json:"text,omitempty"`
	Attachments      []attachmentRuntime.AttachmentHandle `json:"attachments,omitempty"`
	AppContext       []basesession.AppContextUpdate       `json:"appContext,omitempty"`
	Defaults         *basesession.SessionConfiguration    `json:"defaults,omitempty"`
	UpdatedAt        *time.Time                           `json:"updatedAt,omitempty"`
}

// WorkflowResponseCompletedEventData is the complete user-visible response.
// Text and Thinking replace any locally accumulated delta buffers. Provider
// protocol output and attachment representation content are intentionally not
// included.
type WorkflowResponseCompletedEventData struct {
	MessageID     basesession.MessageID       `json:"messageID,omitempty"`
	MessageStatus string                      `json:"messageStatus,omitempty"`
	Text          string                      `json:"text"`
	Thinking      string                      `json:"thinking,omitempty"`
	Usable        bool                        `json:"usable"`
	Error         *basesession.OperationError `json:"error,omitempty"`
	Usage         *inferenceSpec.Usage        `json:"usage,omitempty"`
	ToolCallIDs   []basesession.ToolCallID    `json:"toolCallIDs,omitempty"`
}

type RuntimeEvent struct {
	// SessionID, ExecutionID, and WorkItemID identify Workflow-owned state.
	// Turn and BaseSession event identities are intentionally not exposed.
	SessionID   basesession.SessionID `json:"sessionID"`
	ExecutionID ExecutionID           `json:"executionID,omitempty"`
	WorkItemID  WorkItemID            `json:"workItemID,omitempty"`

	ReplacementMessageID basesession.MessageID `json:"replacementMessageID,omitempty"`

	// EventStreamID changes when Workflow Runtime restarts. EventSequence is
	// contiguous per Session for public delivery. A gap or resyncRequired
	// requires a new public Session snapshot.
	EventStreamID string `json:"eventStreamID"`
	EventSequence uint64 `json:"eventSequence"`

	// These are state cursors, not contiguous public delivery counters.
	Sequence         uint64 `json:"sequence"`
	SessionSequence  uint64 `json:"sessionEventSequence,omitempty"`
	ResponseSequence uint64 `json:"responseSequence,omitempty"`

	// ResponseID identifies one model operation within a response WorkItem.
	// A later model operation or retry has a different ResponseID.
	ResponseID string `json:"responseID,omitempty"`

	Kind RuntimeEventKind `json:"kind"`
	At   time.Time        `json:"at"`

	Session       WorkflowSessionEventState        `json:"session"`
	Execution     *WorkflowExecutionPresentation   `json:"execution,omitempty"`
	Message       *basesession.ConversationMessage `json:"message,omitempty"`
	Activity      *Activity                        `json:"activity,omitempty"`
	MessageOrigin *WorkflowMessageOrigin           `json:"messageOrigin,omitempty"`

	ResponseDelta     *WorkflowResponseDeltaEventData     `json:"responseDelta,omitempty"`
	ResponseCompleted *WorkflowResponseCompletedEventData `json:"responseCompleted,omitempty"`

	// Apps are upserts keyed by AppInstanceID. AppToolResult is present for
	// an originating or App-initiated MCP Tool result.
	Apps          []WorkflowResponseAppPresentation `json:"apps,omitempty"`
	AppToolResult *WorkflowResponseAppToolResult    `json:"appToolResult,omitempty"`

	// Response is the current public response state for one Workflow WorkItem.
	// It is set on responseChanged and can also be supplied with other
	// response events when a caller needs current response controls, Tool
	// calls, waits, and terminal state.
	Response *WorkflowResponsePresentation `json:"response,omitempty"`
}

// RuntimeEventReplayResult returns events after one public delivery cursor.
// Available is false when the cursor belongs to another stream, history has
// expired, or Runtime has already declared a resynchronization requirement.
type RuntimeEventReplayResult struct {
	SessionID           basesession.SessionID `json:"sessionID"`
	EventStreamID       string                `json:"eventStreamID"`
	AfterEventSequence  uint64                `json:"afterEventSequence"`
	LatestEventSequence uint64                `json:"latestEventSequence"`
	Available           bool                  `json:"available"`
	Events              []RuntimeEvent        `json:"events,omitempty"`
}

type EventPublisher interface {
	PublishRuntimeEvent(ctx context.Context, e RuntimeEvent) error
}

type CommandMeta struct {
	ID                        basesession.CommandID `json:"id"`
	ExpectedSessionRevision   *basesession.Revision `json:"expectedWorkflowRevision,omitempty"`
	ExpectedExecutionRevision *basesession.Revision `json:"expectedExecutionRevision,omitempty"`
	ExpectedBindingGeneration *basesession.Revision `json:"expectedBindingGeneration,omitempty"`
}

type CommandRecord struct {
	ID          basesession.CommandID `json:"id"`
	Fingerprint string                `json:"fingerprint"`
	Receipt     CommandReceipt        `json:"receipt"`
	RecordedAt  time.Time             `json:"recordedAt"`
}

type CommandReceipt struct {
	CommandID           basesession.CommandID       `json:"commandID"`
	Accepted            bool                        `json:"accepted"`
	Pending             bool                        `json:"pending,omitempty"`
	Duplicate           bool                        `json:"duplicate,omitempty"`
	Committed           bool                        `json:"committed"`
	DerivedIndexPending bool                        `json:"derivedIndexPending,omitempty"`
	SessionID           basesession.SessionID       `json:"sessionID,omitempty"`
	ExecutionID         ExecutionID                 `json:"executionID,omitempty"`
	SessionRevision     basesession.Revision        `json:"workflowRevision,omitempty"`
	ExecutionRevision   basesession.Revision        `json:"executionRevision,omitempty"`
	ActivityIDs         []ActivityID                `json:"activityIDs,omitempty"`
	WorkItemIDs         []WorkItemID                `json:"workItemIDs,omitempty"`
	MessageIDs          []basesession.MessageID     `json:"messageIDs,omitempty"`
	WaitIDs             []basesession.WaitID        `json:"waitIDs,omitempty"`
	AppInstanceIDs      []basesession.AppInstanceID `json:"appInstanceIDs,omitempty"`
	TriggerIDs          []TriggerID                 `json:"triggerIDs,omitempty"`
	Message             string                      `json:"message,omitempty"`
}

type ExecutionBindingCloser interface {
	CloseExecutionBinding(ctx context.Context, executionID ExecutionID) error
}

// ProgramFrameBindingCloser releases process-private resources whose owner is
// one ProgramFrame inside a still-live long-running Execution.
type ProgramFrameBindingCloser interface {
	CloseProgramFrameBinding(ctx context.Context, executionID ExecutionID, frameID ProgramFrameID) error
}

type SubmitSessionWorkCommand struct {
	Meta                                CommandMeta                            `json:"meta"`
	SessionID                           basesession.SessionID                  `json:"sessionID"`
	ExecutionID                         ExecutionID                            `json:"executionID"`
	Program                             ProgramSnapshot                        `json:"program"`
	Origin                              WorkflowExecutionOrigin                `json:"origin"`
	ExecutionLimits                     *ExecutionBudget                       `json:"executionLimits,omitempty"`
	PreparedInput                       *basesession.PreparedConversationInput `json:"preparedInput,omitempty"`
	SessionDefaults                     *basesession.SessionConfiguration      `json:"sessionDefaults,omitempty"`
	SessionDefaultsCommandID            basesession.CommandID                  `json:"sessionDefaultsCommandID,omitempty"`
	SessionDefaultsExpectedBaseRevision *basesession.Revision                  `json:"sessionDefaultsExpectedBaseRevision,omitempty"`
	DestinationPreferenceChanges        []WorkflowDestinationOverride          `json:"destinationPreferenceChanges,omitempty"`
	SubmissionIdentity                  any                                    `json:"-"`
}

// WorkflowStartCommandIdentity is the caller-owned command identity for a
// prepared Workflow start. Runtime stores its receipt against this value,
// rather than against the regenerated ProgramSnapshot.
//
// The Workflow wrapper checks this identity before it resolves source files,
// Artifacts, bindings, or Workflow preparation resources.
type WorkflowStartCommandIdentity struct {
	Meta        CommandMeta                   `json:"meta"`
	SessionID   basesession.SessionID         `json:"sessionID"`
	ExecutionID ExecutionID                   `json:"executionID,omitempty"`
	Workflow    basesession.ArtifactSelection `json:"workflow"`
	Input       jsonutil.CanonicalValue       `json:"input"`
}

type StartWorkflowCommand struct {
	Meta               CommandMeta                   `json:"meta"`
	SessionID          basesession.SessionID         `json:"sessionID"`
	Origin             *WorkflowExecutionOrigin      `json:"origin,omitempty"`
	SubmissionIdentity any                           `json:"-"`
	ExecutionID        ExecutionID                   `json:"executionID,omitempty"`
	Program            ProgramSnapshot               `json:"program"`
	ExecutionLimits    *ExecutionBudget              `json:"executionLimits,omitempty"`
	CommandIdentity    *WorkflowStartCommandIdentity `json:"-"`
}

// WorkflowTriggerRegistrationCommandIdentity is the stable caller-owned
// identity for trigger registration. Program preparation is intentionally
// outside this identity.
type WorkflowTriggerRegistrationCommandIdentity struct {
	Meta      CommandMeta                   `json:"meta"`
	SessionID basesession.SessionID         `json:"sessionID"`
	Workflow  basesession.ArtifactSelection `json:"workflow"`
}

type RegisterWorkflowTriggersCommand struct {
	Meta              CommandMeta                `json:"meta"`
	SessionID         basesession.SessionID      `json:"sessionID"`
	Program           ProgramSnapshot            `json:"program"`
	RegistrationKey   string                     `json:"registrationKey,omitempty"`
	TriggerNames      []string                   `json:"triggerNames,omitempty"`
	ReplaceTriggerIDs []TriggerID                `json:"replaceTriggerIDs,omitempty"`
	Invocation        *WorkflowTriggerInvocation `json:"invocation,omitempty"`
	CommandIdentity   any                        `json:"-"`
}

// RemoveTriggerRegistrationCommand retires a registration from future
// delivery while retaining historical Execution provenance.
type RemoveTriggerRegistrationCommand struct {
	Meta      CommandMeta           `json:"meta"`
	SessionID basesession.SessionID `json:"sessionID"`
	TriggerID TriggerID             `json:"triggerID"`
}

type SelectWorkflowCommand struct {
	Meta      CommandMeta                              `json:"meta"`
	SessionID basesession.SessionID                    `json:"sessionID"`
	Workflow  basesession.ArtifactSelection            `json:"workflow"`
	Bindings  map[string]basesession.ArtifactSelection `json:"bindings,omitempty"`
}

type SetWorkflowDestinationPreferencesCommand struct {
	Meta      CommandMeta                   `json:"meta"`
	SessionID basesession.SessionID         `json:"sessionID"`
	Workflow  basesession.ArtifactSelection `json:"workflow"`
	Overrides []WorkflowDestinationOverride `json:"overrides"`
}

type BeginSessionInitializationCommand struct {
	Meta                CommandMeta                              `json:"meta"`
	SessionID           basesession.SessionID                    `json:"sessionID"`
	Workflow            basesession.ArtifactSelection            `json:"workflow"`
	Bindings            map[string]basesession.ArtifactSelection `json:"bindings,omitempty"`
	CompletionCommandID basesession.CommandID                    `json:"completionCommandID"`
}

type CompleteSessionInitializationCommand struct {
	Meta                    CommandMeta           `json:"meta"`
	SessionID               basesession.SessionID `json:"sessionID"`
	InitializationCommandID basesession.CommandID `json:"initializationCommandID"`
}

type BeginSessionCloseCommand struct {
	Meta                CommandMeta           `json:"meta"`
	SessionID           basesession.SessionID `json:"sessionID"`
	BaseDeleteCommandID basesession.CommandID `json:"baseDeleteCommandID"`
	Reason              string                `json:"reason,omitempty"`
}

type PublishConversationCommand struct {
	Meta        CommandMeta                       `json:"meta"`
	SessionID   basesession.SessionID             `json:"sessionID"`
	ExecutionID ExecutionID                       `json:"executionID,omitempty"`
	Boundary    basesession.ConversationBoundary  `json:"boundary"`
	Source      basesession.MessageProvenance     `json:"source"`
	Messages    []basesession.ConversationMessage `json:"messages"`
}

type PublishExecutionResultCommand struct {
	Meta        CommandMeta                      `json:"meta"`
	SessionID   basesession.SessionID            `json:"sessionID"`
	ExecutionID ExecutionID                      `json:"executionID"`
	Boundary    basesession.ConversationBoundary `json:"boundary"`
}

type RetryWorkItemCommand struct {
	Meta        CommandMeta           `json:"meta"`
	SessionID   basesession.SessionID `json:"sessionID"`
	ExecutionID ExecutionID           `json:"executionID"`
	WorkItemID  WorkItemID            `json:"workItemID"`
}

type SetTriggerRegistrationStateCommand struct {
	Meta      CommandMeta              `json:"meta"`
	SessionID basesession.SessionID    `json:"sessionID"`
	TriggerID TriggerID                `json:"triggerID"`
	State     TriggerRegistrationState `json:"state"`
}

// AcceptTriggerEventCommand supplies one externally accepted event to the
// durable Workflow trigger registry inside an existing Session document.
//
// Source and EventID form the external deduplication identity. Command
// idempotency remains independent and is retained by Session.Commands.
type AcceptTriggerEventCommand struct {
	Meta        CommandMeta             `json:"meta"`
	SessionID   basesession.SessionID   `json:"sessionID"`
	Source      string                  `json:"source"`
	EventID     string                  `json:"eventID"`
	Name        string                  `json:"name"`
	Data        jsonutil.CanonicalValue `json:"data"`
	Correlation jsonutil.CanonicalValue `json:"correlation,omitempty"`
	OccurredAt  time.Time               `json:"occurredAt"`
}

type SignalExecutionCommand struct {
	Meta        CommandMeta             `json:"meta"`
	SessionID   basesession.SessionID   `json:"sessionID"`
	ExecutionID ExecutionID             `json:"executionID"`
	SignalID    string                  `json:"signalID,omitempty"`
	Source      string                  `json:"source,omitempty"`
	Name        string                  `json:"name"`
	Correlation jsonutil.CanonicalValue `json:"correlation,omitempty"`
	Data        jsonutil.CanonicalValue `json:"data"`
}

type ExecuteWorkItemsCommand struct {
	Meta        CommandMeta           `json:"meta"`
	SessionID   basesession.SessionID `json:"sessionID"`
	ExecutionID ExecutionID           `json:"executionID"`
	WorkItemIDs []WorkItemID          `json:"workItemIDs"`
}

type ResolveWaitCommand struct {
	Meta        CommandMeta             `json:"meta"`
	SessionID   basesession.SessionID   `json:"sessionID"`
	ExecutionID ExecutionID             `json:"executionID"`
	WaitID      basesession.WaitID      `json:"waitID"`
	Resolution  WaitResolution          `json:"resolution"`
	Response    jsonutil.CanonicalValue `json:"response,omitempty"`
	Actor       *HumanActor             `json:"actor,omitempty"`
}

type PauseExecutionCommand struct {
	Meta        CommandMeta           `json:"meta"`
	SessionID   basesession.SessionID `json:"sessionID"`
	ExecutionID ExecutionID           `json:"executionID"`
}

type ResumeExecutionCommand struct {
	Meta        CommandMeta           `json:"meta"`
	SessionID   basesession.SessionID `json:"sessionID"`
	ExecutionID ExecutionID           `json:"executionID"`
}

type CancelExecutionCommand struct {
	Meta        CommandMeta           `json:"meta"`
	SessionID   basesession.SessionID `json:"sessionID"`
	ExecutionID ExecutionID           `json:"executionID"`
	Reason      string                `json:"reason,omitempty"`
}

func (id WorkItemID) String() string     { return string(id) }
func (id ActivityID) String() string     { return string(id) }
func (id ProgramFrameID) String() string { return string(id) }
func (id ExecutionID) String() string    { return string(id) }
