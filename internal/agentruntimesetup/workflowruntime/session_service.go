package workflowruntime

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"time"

	attachmentRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/attachment"
	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	"github.com/flexigpt/flexigpt-app/internal/chattrace"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
	inferenceSpec "github.com/flexigpt/inference-go/spec"
)

const (
	defaultWorkflowAgentBinding   = "primaryAgent"
	workflowResultSourceNamespace = "workflowSession"
	workflowResultSourceKind      = "executionResult"
)

type SessionServiceConfig struct {
	DefaultWorkflow basesession.ArtifactSelection
	// DefaultWorkflowResolver resolves a current explicit preference or the
	// built-in logical-name fallback for newly created Sessions.
	DefaultWorkflowResolver WorkflowDefaultResolver
	// OrdinaryMessageWorkflow is the backend-owned selection used by the
	// frontend Message action. It is separate from DefaultWorkflow because an
	// application default can be a deliberate process Workflow.
	OrdinaryMessageWorkflow basesession.ArtifactSelection
	DefaultAgentBinding     string
	Catalog                 WorkflowCatalog
}

type SessionCommandMeta struct {
	ID                        basesession.CommandID `json:"id"`
	ExpectedBaseRevision      *basesession.Revision `json:"expectedBaseRevision,omitempty"`
	ExpectedWorkflowRevision  *basesession.Revision `json:"expectedWorkflowRevision,omitempty"`
	ExpectedTurnRevision      *basesession.Revision `json:"expectedTurnRevision,omitempty"`
	ExpectedExecutionRevision *basesession.Revision `json:"expectedExecutionRevision,omitempty"`
	ExpectedBindingGeneration *basesession.Revision `json:"expectedBindingGeneration,omitempty"`
}

type WorkflowSelectionRequest struct {
	Workflow basesession.ArtifactSelection            `json:"workflow"`
	Bindings map[string]basesession.ArtifactSelection `json:"bindings,omitempty"`
}

type CreateSessionCommand struct {
	Meta      SessionCommandMeta               `json:"meta"`
	SessionID basesession.SessionID            `json:"sessionID,omitempty"`
	Title     string                           `json:"title,omitempty"`
	Owner     basesession.SessionOwner         `json:"owner,omitempty"`
	Defaults  basesession.SessionConfiguration `json:"defaults,omitzero"`
	Workflow  *WorkflowSelectionRequest        `json:"workflow,omitempty"`
}

type DeleteSessionCommand struct {
	Meta      SessionCommandMeta    `json:"meta"`
	SessionID basesession.SessionID `json:"sessionID"`
	Reason    string                `json:"reason,omitempty"`
}

type WorkflowAttachmentSubmissionInput struct {
	Destination          string                                  `json:"destination"`
	Attachments          []attachmentRuntime.AttachmentHandle    `json:"attachments,omitempty"`
	AttachmentReferences []attachmentRuntime.AttachmentReference `json:"attachmentReferences,omitempty"`

	// Destination "sharedMessage" is the implicit user-message destination.
	// Other destination values are explicit Workflow data destinations.
}

type SubmitInput struct {
	Message     *basesession.UserInput              `json:"message,omitempty"`
	Data        jsonutil.CanonicalValue             `json:"data,omitempty"`
	Attachments []WorkflowAttachmentSubmissionInput `json:"attachments,omitempty"`

	// UsePendingInput is explicit. When false, Submit uses only Message and
	// does not read, merge, consume, or clear a saved next-turn input.
	UsePendingInput bool `json:"usePendingInput,omitempty"`
}

// SubmitLimits has separate Base Turn and graph scopes. The graph scope can
// only narrow limits declared by the admitted Workflow Artifact.
type SubmitLimits struct {
	Turn      *basesession.TurnLimits                 `json:"turn,omitempty"`
	Execution *workflowsessionRuntime.ExecutionBudget `json:"execution,omitempty"`
}

func (v *SubmitLimits) Validate() error {
	if v == nil {
		return nil
	}
	if err := basesession.ValidateTurnLimits(v.Turn); err != nil {
		return err
	}
	if v.Execution == nil {
		return nil
	}
	return v.Execution.Validate()
}

type WorkflowResultSourceReference struct {
	ExecutionID               workflowsessionRuntime.ExecutionID `json:"executionID"`
	ExpectedExecutionRevision *basesession.Revision              `json:"expectedExecutionRevision,omitempty"`
}

// WorkflowMessageEditDraft is the complete safe input required to open an
// edit-and-resend UI. It contains no provider replay data, attachment source
// reference, Base turn identity, private Tool binding, or credential.
type WorkflowMessageEditDraft struct {
	SessionID         basesession.SessionID              `json:"sessionID"`
	MessageID         basesession.MessageID              `json:"messageID"`
	ExecutionID       workflowsessionRuntime.ExecutionID `json:"executionID"`
	ExecutionRevision basesession.Revision               `json:"executionRevision"`
	// InvocationCaptured reports whether this draft reuses invocation facts
	// captured by an execution or a pending or failed submission. False means
	// the message is durable but its original Workflow never reached a
	// durable invocation boundary, so the draft uses current Session choices.
	InvocationCaptured bool                    `json:"invocationCaptured"`
	Message            basesession.UserInput   `json:"message"`
	Data               jsonutil.CanonicalValue `json:"data"`
	// WorkflowAttachments contains immutable handles grouped by their
	// original Workflow attachment destination. Attachment content remains
	// immutable and is not editable through this draft.
	WorkflowAttachments  []workflowsessionRuntime.WorkflowAttachmentInput     `json:"workflowAttachments,omitempty"`
	Configuration        basesession.SessionConfiguration                     `json:"configuration"`
	Workflow             WorkflowSelectionRequest                             `json:"workflow"`
	Limits               *SubmitLimits                                        `json:"limits,omitempty"`
	DestinationOverrides []workflowsessionRuntime.WorkflowDestinationOverride `json:"destinationOverrides,omitempty"`
	// ResultSource preserves an execution-result provenance choice when the
	// edited message was originally created from a terminal Workflow result.
	ResultSource *WorkflowResultSourceReference `json:"resultSource,omitempty"`
}

// WorkflowExecutionReuseDraft contains only the immutable facts required to
// submit a new execution from a historical execution. It deliberately omits
// raw execution graph data, Base Turn IDs, provider replay values, private App
// routes, Tool authorization, and runtime bindings.
type WorkflowExecutionReuseDraft struct {
	SessionID               basesession.SessionID                                `json:"sessionID"`
	ExecutionID             workflowsessionRuntime.ExecutionID                   `json:"executionID"`
	SourceExecutionRevision basesession.Revision                                 `json:"sourceExecutionRevision"`
	Available               bool                                                 `json:"available"`
	UnavailableReason       string                                               `json:"unavailableReason,omitempty"`
	Workflow                WorkflowSelectionRequest                             `json:"workflow"`
	BindingGeneration       basesession.Revision                                 `json:"bindingGeneration"`
	SourceMessageID         basesession.MessageID                                `json:"sourceMessageID,omitempty"`
	SharedMessage           *basesession.UserInput                               `json:"sharedMessage,omitempty"`
	BusinessInput           jsonutil.CanonicalValue                              `json:"businessInput"`
	WorkflowAttachments     []workflowsessionRuntime.WorkflowAttachmentInput     `json:"workflowAttachments,omitempty"`
	Configuration           basesession.SessionConfiguration                     `json:"configuration"`
	TurnLimits              *basesession.TurnLimits                              `json:"turnLimits,omitempty"`
	ExecutionLimits         *workflowsessionRuntime.ExecutionBudget              `json:"executionLimits,omitempty"`
	DestinationOverrides    []workflowsessionRuntime.WorkflowDestinationOverride `json:"destinationOverrides,omitempty"`
}

type SubmitCommand struct {
	Meta                 SessionCommandMeta                                   `json:"meta"`
	SessionID            basesession.SessionID                                `json:"sessionID"`
	ExecutionID          workflowsessionRuntime.ExecutionID                   `json:"executionID,omitempty"`
	Input                SubmitInput                                          `json:"input"`
	Configuration        *basesession.SessionConfiguration                    `json:"configuration,omitempty"`
	Workflow             *WorkflowSelectionRequest                            `json:"workflowSelection,omitempty"`
	Bindings             map[string]basesession.ArtifactSelection             `json:"bindings,omitempty"`
	Limits               *SubmitLimits                                        `json:"limits,omitempty"`
	DestinationOverrides []workflowsessionRuntime.WorkflowDestinationOverride `json:"destinationOverrides,omitempty"`
	ReplaceMessageID     basesession.MessageID                                `json:"replaceMessageID,omitempty"`
	ResultSource         *WorkflowResultSourceReference                       `json:"resultSource,omitempty"`
}

// SessionSubmissionRequest is the submission portion of one atomic
// preference-and-submit command. SessionDefaults is intentionally owned by
// the enclosing command, so the admitted Execution captures the same
// effective configuration that becomes the Session default.
type SessionSubmissionRequest struct {
	ExecutionID workflowsessionRuntime.ExecutionID `json:"executionID,omitempty"`
	Input       SubmitInput                        `json:"input"`
	// Configuration is captured only by this Execution. Omission means use
	// effective Session defaults. Existing clear and collection override
	// fields express explicit clears; omission and JSON null do not clear a
	// persisted Session preference.
	Configuration        *basesession.SessionConfiguration                    `json:"configuration,omitempty"`
	Workflow             *WorkflowSelectionRequest                            `json:"workflowSelection,omitempty"`
	Bindings             map[string]basesession.ArtifactSelection             `json:"bindings,omitempty"`
	Limits               *SubmitLimits                                        `json:"limits,omitempty"`
	DestinationOverrides []workflowsessionRuntime.WorkflowDestinationOverride `json:"destinationOverrides,omitempty"`
	ReplaceMessageID     basesession.MessageID                                `json:"replaceMessageID,omitempty"`
	ResultSource         *WorkflowResultSourceReference                       `json:"resultSource,omitempty"`
}

func (v SessionSubmissionRequest) submitCommand(
	meta SessionCommandMeta,
	sessionID basesession.SessionID,
) SubmitCommand {
	return SubmitCommand{
		Meta:                 meta,
		SessionID:            sessionID,
		ExecutionID:          v.ExecutionID,
		Input:                v.Input,
		Configuration:        v.Configuration,
		Workflow:             v.Workflow,
		Bindings:             v.Bindings,
		Limits:               v.Limits,
		DestinationOverrides: v.DestinationOverrides,
		ReplaceMessageID:     v.ReplaceMessageID,
		ResultSource:         v.ResultSource,
	}
}

// ApplySessionPreferencesAndSubmitCommand is the public durable command for
// one user action that saves Session defaults, changes destination
// preferences, and starts new work. Internal Base commands use deterministic
// derived identities. The public Meta.ID remains the sole retry identity.
type ApplySessionPreferencesAndSubmitCommand struct {
	Meta                   SessionCommandMeta                                   `json:"meta"`
	SessionID              basesession.SessionID                                `json:"sessionID"`
	Title                  string                                               `json:"title,omitempty"`
	SessionDefaults        *basesession.SessionConfiguration                    `json:"sessionDefaults,omitempty"`
	DestinationPreferences []workflowsessionRuntime.WorkflowDestinationOverride `json:"destinationPreferences,omitempty"`
	Submission             SessionSubmissionRequest                             `json:"submission"`
}

// SessionSubmitCommandIdentity is the caller-owned durable identity for a
// unified submission. It deliberately excludes generated message, Base
// subcommand, and Execution identities.
type SessionSubmitCommandIdentity struct {
	Meta                 SessionCommandMeta                                   `json:"meta"`
	SessionID            basesession.SessionID                                `json:"sessionID"`
	ExecutionID          workflowsessionRuntime.ExecutionID                   `json:"executionID,omitempty"`
	Input                SubmitInput                                          `json:"input"`
	Configuration        *basesession.SessionConfiguration                    `json:"configuration,omitempty"`
	Workflow             *WorkflowSelectionRequest                            `json:"workflowSelection,omitempty"`
	Bindings             map[string]basesession.ArtifactSelection             `json:"bindings,omitempty"`
	Limits               *SubmitLimits                                        `json:"limits,omitempty"`
	DestinationOverrides []workflowsessionRuntime.WorkflowDestinationOverride `json:"destinationOverrides,omitempty"`
	ReplaceMessageID     basesession.MessageID                                `json:"replaceMessageID,omitempty"`
	ResultSource         *WorkflowResultSourceReference                       `json:"resultSource,omitempty"`
}

type PublishExecutionResultCommand struct {
	Meta        SessionCommandMeta                 `json:"meta"`
	SessionID   basesession.SessionID              `json:"sessionID"`
	ExecutionID workflowsessionRuntime.ExecutionID `json:"executionID"`
	Boundary    basesession.ConversationBoundary   `json:"boundary"`
}

type TriggerRegistrationCommand struct {
	Meta              SessionCommandMeta                       `json:"meta"`
	SessionID         basesession.SessionID                    `json:"sessionID"`
	Workflow          *WorkflowSelectionRequest                `json:"workflowSelection,omitempty"`
	Configuration     *basesession.SessionConfiguration        `json:"configuration,omitempty"`
	Bindings          map[string]basesession.ArtifactSelection `json:"bindings,omitempty"`
	Limits            *SubmitLimits                            `json:"limits,omitempty"`
	TriggerNames      []string                                 `json:"triggerNames,omitempty"`
	ReplaceTriggerIDs []workflowsessionRuntime.TriggerID       `json:"replaceTriggerIDs,omitempty"`
}

type RemoveTriggerRegistrationCommand struct {
	Meta      SessionCommandMeta               `json:"meta"`
	SessionID basesession.SessionID            `json:"sessionID"`
	TriggerID workflowsessionRuntime.TriggerID `json:"triggerID"`
}

type SetWorkflowDestinationPreferencesCommand struct {
	Meta      SessionCommandMeta                                   `json:"meta"`
	SessionID basesession.SessionID                                `json:"sessionID"`
	Workflow  *WorkflowSelectionRequest                            `json:"workflowSelection,omitempty"`
	Overrides []workflowsessionRuntime.WorkflowDestinationOverride `json:"overrides"`
}

type UnifiedSessionPresentation struct {
	AuthorityBoundary workflowsessionRuntime.WorkflowActionAuthority           `json:"authorityBoundary"`
	Timeline          []UnifiedTimelineItem                                    `json:"timeline"`
	Executions        []workflowsessionRuntime.WorkflowExecutionPresentation   `json:"executions"`
	Responses         []workflowsessionRuntime.WorkflowResponsePresentation    `json:"responses"`
	Apps              []workflowsessionRuntime.WorkflowResponseAppPresentation `json:"apps"`
	MessageOrigins    []workflowsessionRuntime.WorkflowMessageOrigin           `json:"messageOrigins"`
	MessageUsages     []UnifiedMessageUsage                                    `json:"messageUsages"`
	Actions           []workflowsessionRuntime.WorkflowActionDescriptor        `json:"actions"`
	WaitRelations     []UnifiedWaitRelation                                    `json:"waitRelations"`
}

// UnifiedMessageUsage is the safe provider usage projection for one visible
// assistant message. It is derived from the durable ModelOperation and does
// not expose provider protocol payloads or runtime configuration.
type UnifiedMessageUsage struct {
	MessageID   basesession.MessageID        `json:"messageID"`
	OperationID basesession.ModelOperationID `json:"operationID"`
	Usage       *inferenceSpec.Usage         `json:"usage,omitempty"`
}

type UnifiedWaitRelation struct {
	// Deprecated: callers should use WorkflowResponsePresentation.Waits.
	BaseTurnID     basesession.TurnID                 `json:"baseTurnID"`
	BaseWaitID     basesession.WaitID                 `json:"baseWaitID"`
	ExecutionID    workflowsessionRuntime.ExecutionID `json:"executionID"`
	WorkItemID     workflowsessionRuntime.WorkItemID  `json:"workItemID"`
	WorkflowWaitID basesession.WaitID                 `json:"workflowWaitID,omitempty"`
}

type UnifiedTimelineItem struct {
	Kind       string                           `json:"kind"`
	OccurredAt int64                            `json:"occurredAtUnixMilli"`
	TieBreaker string                           `json:"tieBreaker"`
	Message    *basesession.ConversationMessage `json:"message,omitempty"`
	Activity   *workflowsessionRuntime.Activity `json:"activity,omitempty"`
}

type SessionCommandRejectionOwner string

const (
	SessionCommandRejectionOwnerBase         SessionCommandRejectionOwner = "base"
	SessionCommandRejectionOwnerWorkflow     SessionCommandRejectionOwner = "workflow"
	SessionCommandRejectionOwnerTurn         SessionCommandRejectionOwner = "turn"
	SessionCommandRejectionOwnerExecution    SessionCommandRejectionOwner = "execution"
	SessionCommandRejectionOwnerBinding      SessionCommandRejectionOwner = "binding"
	SessionCommandRejectionOwnerConversation SessionCommandRejectionOwner = "conversation"
)

type SessionCommandRejectionCode string

const (
	SessionCommandRejectionCodeRejected SessionCommandRejectionCode = "rejected"
	SessionCommandRejectionCodeConflict SessionCommandRejectionCode = "conflict"
	SessionCommandRejectionCodeClosed   SessionCommandRejectionCode = "closed"
)

type SessionCommandRejection struct {
	Code      SessionCommandRejectionCode  `json:"code"`
	Owner     SessionCommandRejectionOwner `json:"owner"`
	Message   string                       `json:"message"`
	Retryable bool                         `json:"retryable,omitempty"`
	Details   jsonutil.CanonicalValue      `json:"details,omitempty"`
}

type SessionPreparationFailure struct {
	Code       string                                 `json:"code"`
	Message    string                                 `json:"message"`
	Resolution basesession.OperationResolutionSummary `json:"resolution"`
}

type SessionCommandReceipt struct {
	CommandID                basesession.CommandID               `json:"commandID"`
	Accepted                 bool                                `json:"accepted"`
	Committed                bool                                `json:"committed"`
	DerivedIndexPending      bool                                `json:"derivedIndexPending,omitempty"`
	Duplicate                bool                                `json:"duplicate,omitempty"`
	Pending                  bool                                `json:"pending,omitempty"`
	SessionID                basesession.SessionID               `json:"sessionID,omitempty"`
	BaseRevision             basesession.Revision                `json:"baseRevision,omitempty"`
	SessionRevision          basesession.Revision                `json:"sessionRevision,omitempty"`
	WorkflowRevision         basesession.Revision                `json:"workflowRevision,omitempty"`
	TurnID                   basesession.TurnID                  `json:"turnID,omitempty"`
	TurnRevision             basesession.Revision                `json:"turnRevision,omitempty"`
	ResponseRevision         basesession.Revision                `json:"responseRevision,omitempty"`
	ExecutionID              workflowsessionRuntime.ExecutionID  `json:"executionID,omitempty"`
	ExecutionRevision        basesession.Revision                `json:"executionRevision,omitempty"`
	WorkflowEventSequence    uint64                              `json:"workflowEventSequence,omitempty"`
	MessageIDs               []basesession.MessageID             `json:"messageIDs,omitempty"`
	OperationIDs             []basesession.ModelOperationID      `json:"operationIDs,omitempty"`
	ToolCallIDs              []basesession.ToolCallID            `json:"toolCallIDs,omitempty"`
	AlreadyActiveToolCallIDs []basesession.ToolCallID            `json:"alreadyActiveToolCallIDs,omitempty"`
	WaitIDs                  []basesession.WaitID                `json:"waitIDs,omitempty"`
	ActivityIDs              []workflowsessionRuntime.ActivityID `json:"activityIDs,omitempty"`
	WorkItemIDs              []workflowsessionRuntime.WorkItemID `json:"workItemIDs,omitempty"`
	TriggerIDs               []workflowsessionRuntime.TriggerID  `json:"triggerIDs,omitempty"`
	AppInstanceIDs           []basesession.AppInstanceID         `json:"appInstanceIDs,omitempty"`
	Rejection                *SessionCommandRejection            `json:"rejection,omitempty"`
	PreparationFailure       *SessionPreparationFailure          `json:"preparationFailure,omitempty"`
	Message                  string                              `json:"message,omitempty"`
}

type UnifiedSessionSnapshot struct {
	SchemaVersion          string                                                          `json:"schemaVersion"`
	SessionID              basesession.SessionID                                           `json:"sessionID"`
	SessionRevision        basesession.Revision                                            `json:"sessionRevision"`
	WorkflowRevision       basesession.Revision                                            `json:"workflowRevision"`
	Title                  string                                                          `json:"title,omitempty"`
	CreatedAt              time.Time                                                       `json:"createdAt"`
	UpdatedAt              time.Time                                                       `json:"updatedAt"`
	Owner                  basesession.SessionOwner                                        `json:"owner,omitempty"`
	Conversation           basesession.ConversationProjection                              `json:"conversation"`
	ConversationBoundary   basesession.ConversationBoundary                                `json:"conversationBoundary"`
	ComposerConfiguration  workflowsessionRuntime.SessionComposerConfigurationPresentation `json:"composerConfiguration"`
	Selection              *workflowsessionRuntime.WorkflowSelection                       `json:"selection,omitempty"`
	Closing                *workflowsessionRuntime.SessionClosing                          `json:"closing,omitempty"`
	SessionEventSequence   uint64                                                          `json:"sessionEventSequence"`
	Initialization         *workflowsessionRuntime.SessionInitialization                   `json:"initialization,omitempty"`
	Ready                  bool                                                            `json:"ready"`
	ForegroundExecutionID  workflowsessionRuntime.ExecutionID                              `json:"foregroundExecutionID,omitempty"`
	WorkflowEventSequence  uint64                                                          `json:"workflowEventSequence"`
	EventStreamID          string                                                          `json:"eventStreamID"`
	EventSequence          uint64                                                          `json:"eventSequence"`
	PendingInput           *basesession.PendingUserInput                                   `json:"pendingInput,omitempty"`
	DestinationPreferences []workflowsessionRuntime.WorkflowDestinationPreferenceSet       `json:"destinationPreferences,omitempty"`
	Triggers               []workflowsessionRuntime.TriggerRegistrationPresentation        `json:"triggers,omitempty"`
	StepOutcomes           []workflowsessionRuntime.WorkflowStepOutcomeProjection          `json:"stepOutcomes,omitempty"`
	Presentation           UnifiedSessionPresentation                                      `json:"presentation"`
}

type UnifiedSessionReadState string

const (
	UnifiedSessionReadStateAvailable    UnifiedSessionReadState = "available"
	UnifiedSessionReadStateInitializing UnifiedSessionReadState = "initializing"
	UnifiedSessionReadStateClosing      UnifiedSessionReadState = "closing"
	UnifiedSessionReadStateDeleted      UnifiedSessionReadState = "deleted"
	UnifiedSessionReadStateUnavailable  UnifiedSessionReadState = "unavailable"
)

type UnifiedSessionReadResult struct {
	State    UnifiedSessionReadState `json:"state"`
	Snapshot *UnifiedSessionSnapshot `json:"snapshot,omitempty"`
	Message  string                  `json:"message,omitempty"`
}

// SessionLifecycleReadResult is a narrow lifecycle recovery read. It is safe
// for deletion observers because it does not hydrate conversation or graph
// state.
type SessionLifecycleReadResult struct {
	SessionID     basesession.SessionID                  `json:"sessionID"`
	State         UnifiedSessionReadState                `json:"state"`
	Closing       *workflowsessionRuntime.SessionClosing `json:"closing,omitempty"`
	EventStreamID string                                 `json:"eventStreamID,omitempty"`
	EventSequence uint64                                 `json:"eventSequence"`
	Message       string                                 `json:"message,omitempty"`
}

type SessionCommandOutcomeReadResult struct {
	SessionID basesession.SessionID   `json:"sessionID"`
	CommandID basesession.CommandID   `json:"commandID"`
	State     UnifiedSessionReadState `json:"state"`
	Found     bool                    `json:"found"`
	Receipt   *SessionCommandReceipt  `json:"receipt,omitempty"`
	Message   string                  `json:"message,omitempty"`
}

// WorkflowTurnProvenance identifies every graph WorkItem and graph Attempt
// that owns or historically owned the returned Base Turn.
type WorkflowTurnProvenance struct {
	ExecutionID      workflowsessionRuntime.ExecutionID    `json:"executionID"`
	WorkItemID       workflowsessionRuntime.WorkItemID     `json:"workItemID"`
	FrameID          workflowsessionRuntime.ProgramFrameID `json:"frameID"`
	AttemptIDs       []workflowsessionRuntime.AttemptID    `json:"attemptIDs,omitempty"`
	CurrentReference bool                                  `json:"currentReference,omitempty"`
}

// UnifiedTurnSnapshot preserves the complete Base Turn read model and adds
// graph-owned provenance without duplicating Base Turn state.
type UnifiedTurnSnapshot struct {
	Base     basesession.TurnSnapshot                          `json:"base"`
	Workflow []WorkflowTurnProvenance                          `json:"workflow,omitempty"`
	Actions  []workflowsessionRuntime.WorkflowActionDescriptor `json:"actions"`
}

type SessionService struct {
	base      *basesession.Runtime
	workflow  *workflowsessionRuntime.Runtime
	admission *Admission
	config    SessionServiceConfig
}

func (v WorkflowSelectionRequest) Validate() error {
	if err := basesession.ValidateArtifactSelection(v.Workflow); err != nil {
		return err
	}
	for name, selection := range v.Bindings {
		if err := basesession.ValidateID("workflow binding name", name); err != nil {
			return err
		}
		if err := basesession.ValidateArtifactSelection(selection); err != nil {
			return err
		}
	}
	return nil
}

func NewSessionService(
	base *basesession.Runtime,
	workflow *workflowsessionRuntime.Runtime,
	admission *Admission,
	config SessionServiceConfig,
) (*SessionService, error) {
	if base == nil || workflow == nil || admission == nil {
		return nil, errors.New(
			"unified workflow session service dependencies are incomplete",
		)
	}
	if config.DefaultAgentBinding == "" {
		config.DefaultAgentBinding = defaultWorkflowAgentBinding
	}
	if config.OrdinaryMessageWorkflow.RootID == "" &&
		config.OrdinaryMessageWorkflow.ArtifactID == "" {
		config.OrdinaryMessageWorkflow = config.DefaultWorkflow
	}
	if config.OrdinaryMessageWorkflow.RootID != "" ||
		config.OrdinaryMessageWorkflow.ArtifactID != "" {
		if err := basesession.ValidateArtifactSelection(
			config.OrdinaryMessageWorkflow,
		); err != nil {
			return nil, err
		}
	}

	return &SessionService{
		base:      base,
		workflow:  workflow,
		admission: admission,
		config:    config,
	}, nil
}

// ResolveApplicationDefaultModel exposes the one application-default Model
// selection through the WorkflowSession application service. It does not
// persist a user override or prepare a Model operation.
func (s *SessionService) ResolveApplicationDefaultModel(
	ctx context.Context,
) (*basesession.ArtifactSelection, error) {
	if s == nil || s.admission == nil {
		return nil, errors.New("workflow session service is unavailable")
	}
	return s.admission.applicationDefaultModel(ctx)
}

func (m SessionCommandMeta) Validate() error {
	return basesession.ValidateID("session command id", string(m.ID))
}

func (s *SessionService) CreateSession(
	ctx context.Context,
	command CreateSessionCommand,
) (*SessionCommandReceipt, error) {
	if err := command.Meta.Validate(); err != nil {
		return nil, err
	}
	command.Owner = basesession.NormalizeSessionOwner(command.Owner)
	selection, err := s.requestedSelection(ctx, command.Workflow)
	if err != nil {
		return nil, err
	}
	initializationCommandID := derivedCommandID(
		command.Meta.ID,
		"create-workflow-initialization",
	)
	completionCommandID := derivedCommandID(
		command.Meta.ID,
		"create-workflow-ready",
	)
	initialization := workflowsessionRuntime.WorkflowInitializationPayload{
		Workflow:            selection.Workflow,
		Bindings:            selection.Bindings,
		CompletionCommandID: completionCommandID,
	}
	baseCommand := basesession.CreateSessionCommand{
		Meta:      command.Meta.baseMeta(derivedCommandID(command.Meta.ID, "create-base")),
		SessionID: command.SessionID,
		Title:     command.Title,
		Defaults:  command.Defaults,
		Owner:     command.Owner,
		Initialization: &basesession.SessionInitializationIntent{
			CommandID: initializationCommandID,
			Kind:      workflowsessionRuntime.WorkflowInitializationIntentKind,
			Payload:   jsonutil.MustCanonicalValue(initialization),
		},
	}
	_, baseDuplicate, duplicateErr := s.base.FindCommandReceipt(
		ctx,
		baseCommand.Meta,
		baseCommand,
	)
	if duplicateErr != nil {
		return nil, duplicateErr
	}
	if !baseDuplicate {
		defaults := basesession.InvocationDefaultsFromConfiguration(
			command.Defaults,
		)
		if _, err := s.admission.PrepareWorkflowTemplate(
			ctx,
			selection.Workflow,
			selection.Bindings,
			&defaults,
		); err != nil {
			return preparationRejectedReceipt(
				command.Meta,
				command.SessionID,
				SessionCommandRejectionOwnerWorkflow,
				err,
			), nil
		}
	}

	baseReceipt, err := s.base.CreateSession(
		ctx,
		baseCommand,
	)
	baseReceipt, err = s.baseCommandResult(ctx, baseReceipt, err)
	if err != nil {
		return nil, err
	}
	if baseReceipt == nil || !baseReceipt.Accepted {
		return receiptFromBase(baseReceipt), nil
	}

	baseSession, err := s.base.GetSession(ctx, baseReceipt.SessionID)
	if err != nil {
		return nil, err
	}
	if err := s.workflow.SynchronizeBaseSession(ctx, baseSession); err != nil {
		return nil, err
	}
	initializationReceipt, err := s.workflow.BeginSessionInitialization(
		ctx,
		workflowsessionRuntime.BeginSessionInitializationCommand{
			Meta: workflowsessionRuntime.CommandMeta{
				ID: initializationCommandID,
			},
			SessionID:           baseReceipt.SessionID,
			Workflow:            selection.Workflow,
			Bindings:            selection.Bindings,
			CompletionCommandID: completionCommandID,
		},
	)
	if err != nil {
		return nil, err
	}
	if initializationReceipt == nil || !initializationReceipt.Accepted {
		output := s.receipt(
			ctx,
			baseReceipt.SessionID,
			baseReceipt,
			initializationReceipt,
		)
		output.CommandID = command.Meta.ID
		return output, nil
	}

	workflowReceipt, completionErr := s.workflow.CompleteSessionInitialization(
		ctx,
		workflowsessionRuntime.CompleteSessionInitializationCommand{
			Meta: workflowsessionRuntime.CommandMeta{
				ID: completionCommandID,
			},
			SessionID:               baseReceipt.SessionID,
			InitializationCommandID: initializationCommandID,
		},
	)
	if completionErr != nil {
		output := s.receipt(
			ctx,
			baseReceipt.SessionID,
			baseReceipt,
			initializationReceipt,
		)
		output.CommandID = command.Meta.ID
		output.Pending = true
		return output, nil
	}
	if workflowReceipt == nil || !workflowReceipt.Accepted {
		output := s.receipt(ctx, baseReceipt.SessionID, baseReceipt, workflowReceipt)
		output.CommandID = command.Meta.ID
		return output, nil
	}

	output := s.receipt(
		ctx,
		baseReceipt.SessionID,
		baseReceipt,
		workflowReceipt,
	)
	output.CommandID = command.Meta.ID
	return output, nil
}

func (s *SessionService) SelectWorkflow(
	ctx context.Context,
	meta SessionCommandMeta,
	sessionID basesession.SessionID,
	selection WorkflowSelectionRequest,
) (*SessionCommandReceipt, error) {
	if err := meta.Validate(); err != nil {
		return nil, err
	}
	if err := selection.Validate(); err != nil {
		return nil, err
	}

	workflowCommand := workflowsessionRuntime.SelectWorkflowCommand{
		Meta: workflowsessionRuntime.CommandMeta{
			ID: meta.ID,
		},
		SessionID: sessionID,
		Workflow:  selection.Workflow,
		Bindings:  selection.Bindings,
	}
	if existing, found, err := s.workflow.FindCommandReceipt(
		ctx,
		sessionID,
		workflowCommand.Meta,
		workflowCommand,
	); err != nil || found {
		if err != nil {
			return nil, err
		}
		return s.receipt(ctx, sessionID, nil, existing), nil
	}

	baseSession, err := s.base.GetSession(ctx, sessionID)
	if err != nil {
		return nil, err
	}
	if meta.ExpectedBaseRevision != nil &&
		*meta.ExpectedBaseRevision != baseSession.Revision {
		return nil, fmt.Errorf(
			"base session revision mismatch: expected %d, current %d",
			*meta.ExpectedBaseRevision,
			baseSession.Revision,
		)
	}
	if meta.ExpectedBindingGeneration != nil {
		current, currentErr := s.workflow.GetWorkflowSelection(ctx, sessionID)
		if currentErr != nil {
			return nil, currentErr
		}
		if current.Generation != *meta.ExpectedBindingGeneration {
			return nil, fmt.Errorf(
				"workflow binding generation mismatch: expected %d, current %d",
				*meta.ExpectedBindingGeneration,
				current.Generation,
			)
		}
	}

	defaults := basesession.InvocationDefaultsFromConfiguration(baseSession.Defaults)
	if _, err := s.admission.PrepareWorkflowTemplate(
		ctx,
		selection.Workflow,
		selection.Bindings,
		&defaults,
	); err != nil {
		return preparationRejectedReceipt(
			meta,
			sessionID,
			SessionCommandRejectionOwnerWorkflow,
			err,
		), nil
	}

	receipt, err := s.workflow.SelectWorkflow(ctx, workflowCommand)
	if err != nil {
		return nil, err
	}
	return s.receipt(ctx, sessionID, nil, receipt), nil
}

func (s *SessionService) SetTriggerRegistrationState(
	ctx context.Context,
	command workflowsessionRuntime.SetTriggerRegistrationStateCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	receipt, err := s.workflow.SetTriggerRegistrationState(ctx, command)
	return s.workflowCommandResult(ctx, command.SessionID, receipt, err)
}

func (s *SessionService) AcceptTriggerEvent(
	ctx context.Context,
	command workflowsessionRuntime.AcceptTriggerEventCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	receipt, err := s.workflow.AcceptTriggerEvent(ctx, command)
	return s.workflowCommandResult(ctx, command.SessionID, receipt, err)
}

func (s *SessionService) ApplySessionPreferencesAndSubmit(
	ctx context.Context,
	command ApplySessionPreferencesAndSubmitCommand,
) (*SessionCommandReceipt, error) {
	if err := command.Meta.Validate(); err != nil {
		return nil, err
	}
	if err := basesession.ValidateID(
		"workflow session id",
		string(command.SessionID),
	); err != nil {
		return nil, err
	}
	for _, preference := range command.DestinationPreferences {
		if err := preference.Validate(); err != nil {
			return nil, err
		}
	}

	created := false
	if _, err := s.base.GetSession(ctx, command.SessionID); err != nil {
		if !errors.Is(err, basesession.ErrSessionNotFound) {
			return nil, err
		}

		defaults := basesession.SessionConfiguration{}
		if command.SessionDefaults != nil {
			defaults = jsonutil.CloneJSONInValue(*command.SessionDefaults)
		}
		receipt, createErr := s.CreateSession(
			ctx,
			CreateSessionCommand{
				Meta: SessionCommandMeta{
					ID: derivedCommandID(
						command.Meta.ID,
						"apply-preferences-create",
					),
				},
				SessionID: command.SessionID,
				Title:     command.Title,
				Defaults:  defaults,
				Workflow:  command.Submission.Workflow,
			},
		)
		if createErr != nil {
			return nil, createErr
		}
		if receipt == nil || !receipt.Accepted {
			if receipt != nil {
				receipt.CommandID = command.Meta.ID
			}
			return receipt, nil
		}
		if receipt.Pending {
			receipt.CommandID = command.Meta.ID
			return receipt, nil
		}
		created = true
	}

	submission := command.Submission.submitCommand(
		command.Meta,
		command.SessionID,
	)
	if created {
		// CreateSession already persisted and initialized the selected
		// Workflow from Submission.Workflow. Do not issue a second SelectWorkflow
		// command during the same user submission.
		//
		// The selected value remains in the Session and submit() reads it from
		// the authoritative Workflow selection.
		submission.Workflow = nil
	}
	options := sessionSubmitOptions{
		identity:                     command,
		destinationPreferenceChanges: command.DestinationPreferences,
		sessionDefaults:              command.SessionDefaults,
		persistSessionDefaults:       command.SessionDefaults != nil && !created,
	}
	if created {
		// CreateSession already prepared and persisted these defaults.
		options.sessionDefaults = nil
	}
	return s.submit(
		ctx,
		submission,
		options,
	)
}

func (s *SessionService) Submit(
	ctx context.Context,
	command SubmitCommand,
) (*SessionCommandReceipt, error) {
	return s.submit(ctx, command, sessionSubmitOptions{
		identity: SessionSubmitCommandIdentity(command),
	})
}

func (s *SessionService) EditAndResend(
	ctx context.Context,
	command SubmitCommand,
) (*SessionCommandReceipt, error) {
	if command.ReplaceMessageID == "" {
		return nil, errors.New("replacement message id is required")
	}
	return s.Submit(ctx, command)
}

func (s *SessionService) DeleteSession(
	ctx context.Context,
	command DeleteSessionCommand,
) (*SessionCommandReceipt, error) {
	if err := command.Meta.Validate(); err != nil {
		return nil, err
	}
	baseDeleteID := derivedCommandID(command.Meta.ID, "delete-base")
	baseSession, err := s.base.GetSession(ctx, command.SessionID)
	if errors.Is(err, basesession.ErrSessionNotFound) {
		receipt, deleteErr := s.base.DeleteSession(
			ctx,
			basesession.DeleteSessionCommand{
				Meta:      command.Meta.baseMeta(baseDeleteID),
				SessionID: command.SessionID,
			},
		)
		receipt, deleteErr = s.baseCommandResult(ctx, receipt, deleteErr)
		return receiptFromBase(receipt), deleteErr
	}
	if err != nil {
		return nil, err
	}
	if command.Meta.ExpectedBaseRevision != nil &&
		*command.Meta.ExpectedBaseRevision != baseSession.Revision {
		return nil, fmt.Errorf(
			"base session revision mismatch: expected %d, current %d",
			*command.Meta.ExpectedBaseRevision,
			baseSession.Revision,
		)
	}
	if err := s.workflow.SynchronizeBaseSession(ctx, baseSession); err != nil {
		return nil, err
	}
	receipt, err := s.workflow.BeginSessionClose(
		ctx,
		workflowsessionRuntime.BeginSessionCloseCommand{
			Meta: command.Meta.workflowMeta(
				derivedCommandID(command.Meta.ID, "close"),
			),
			SessionID:           command.SessionID,
			BaseDeleteCommandID: baseDeleteID,
			Reason:              command.Reason,
		},
	)
	if err != nil {
		return nil, err
	}
	output := s.receipt(ctx, command.SessionID, nil, receipt)
	output.CommandID = command.Meta.ID
	return output, nil
}

func (s *SessionService) RegisterWorkflowTriggers(
	ctx context.Context,
	command TriggerRegistrationCommand,
) (*SessionCommandReceipt, error) {
	if err := command.Meta.Validate(); err != nil {
		return nil, err
	}
	if err := command.Limits.Validate(); err != nil {
		return nil, err
	}
	for _, name := range command.TriggerNames {
		if err := basesession.ValidateID("trigger name", name); err != nil {
			return nil, err
		}
	}

	identity := command
	if existing, found, err := s.workflow.FindCommandReceipt(
		ctx,
		command.SessionID,
		command.Meta.workflowMeta(command.Meta.ID),
		identity,
	); err != nil || found {
		if err != nil {
			return nil, err
		}
		return s.receipt(ctx, command.SessionID, nil, existing), nil
	}

	selection, err := s.workflowSelectionForRequest(
		ctx,
		command.SessionID,
		command.Workflow,
	)
	if err != nil {
		return nil, err
	}
	baseSession, err := s.base.GetSession(ctx, command.SessionID)
	if err != nil {
		return nil, err
	}

	if command.Meta.ExpectedBaseRevision != nil &&
		*command.Meta.ExpectedBaseRevision != baseSession.Revision {
		return nil, fmt.Errorf(
			"base session revision mismatch: expected %d, current %d",
			*command.Meta.ExpectedBaseRevision,
			baseSession.Revision,
		)
	}
	if command.Meta.ExpectedBindingGeneration != nil {
		current, currentErr := s.workflow.GetWorkflowSelection(ctx, command.SessionID)
		if currentErr != nil {
			return nil, currentErr
		}
		if current.Generation != *command.Meta.ExpectedBindingGeneration {
			return nil, fmt.Errorf(
				"workflow binding generation mismatch: expected %d, current %d",
				*command.Meta.ExpectedBindingGeneration,
				current.Generation,
			)
		}
	}

	effectiveConfiguration := baseSession.Defaults
	if command.Configuration != nil {
		effectiveConfiguration, err = s.base.PrepareInvocationConfiguration(
			ctx,
			command.SessionID,
			*command.Configuration,
		)
		if err != nil {
			return nil, err
		}
	}
	bindings := s.effectiveWorkflowBindings(
		selection.Bindings,
		effectiveConfiguration,
		command.Bindings,
	)

	var turnLimits *basesession.TurnLimits
	var executionLimits *workflowsessionRuntime.ExecutionBudget
	if command.Limits != nil {
		turnLimits = command.Limits.Turn
		executionLimits = command.Limits.Execution
	}
	defaults := basesession.InvocationDefaultsFromConfiguration(
		effectiveConfiguration,
	)
	program, err := s.admission.PrepareWorkflowTriggers(
		ctx,
		TriggerPreparationRequest{
			Workflow:           selection.Workflow,
			Bindings:           bindings,
			InvocationDefaults: &defaults,
			TurnLimits:         turnLimits,
		},
	)
	if err != nil {
		return preparationRejectedReceipt(
			command.Meta,
			command.SessionID,
			SessionCommandRejectionOwnerWorkflow,
			err,
		), nil
	}

	receipt, err := s.workflow.RegisterWorkflowTriggers(
		ctx,
		workflowsessionRuntime.RegisterWorkflowTriggersCommand{
			Meta:            command.Meta.workflowMeta(command.Meta.ID),
			SessionID:       command.SessionID,
			Program:         program,
			RegistrationKey: string(command.Meta.ID),
			TriggerNames:    append([]string(nil), command.TriggerNames...),
			ReplaceTriggerIDs: append(
				[]workflowsessionRuntime.TriggerID(nil),
				command.ReplaceTriggerIDs...,
			),
			Invocation: &workflowsessionRuntime.WorkflowTriggerInvocation{
				Workflow:        selection.Workflow,
				Bindings:        bindings,
				Configuration:   effectiveConfiguration,
				TurnLimits:      turnLimits,
				ExecutionLimits: executionLimits,
			},
			CommandIdentity: identity,
		},
	)
	if err != nil {
		return nil, err
	}
	return s.receipt(ctx, command.SessionID, nil, receipt), nil
}

func (s *SessionService) RemoveTriggerRegistration(
	ctx context.Context,
	command RemoveTriggerRegistrationCommand,
) (*SessionCommandReceipt, error) {
	if err := command.Meta.Validate(); err != nil {
		return nil, err
	}
	receipt, err := s.workflow.RemoveTriggerRegistration(
		ctx,
		workflowsessionRuntime.RemoveTriggerRegistrationCommand{
			Meta:      command.Meta.workflowMeta(command.Meta.ID),
			SessionID: command.SessionID,
			TriggerID: command.TriggerID,
		},
	)
	if err != nil {
		return nil, err
	}
	return s.receipt(ctx, command.SessionID, nil, receipt), nil
}

func (s *SessionService) SetWorkflowDestinationPreferences(
	ctx context.Context,
	command SetWorkflowDestinationPreferencesCommand,
) (*SessionCommandReceipt, error) {
	if err := command.Meta.Validate(); err != nil {
		return nil, err
	}
	for _, override := range command.Overrides {
		if err := override.Validate(); err != nil {
			return nil, err
		}
	}
	selection, err := s.workflowSelectionForRequest(
		ctx,
		command.SessionID,
		command.Workflow,
	)
	if err != nil {
		return nil, err
	}
	receipt, err := s.workflow.SetWorkflowDestinationPreferences(
		ctx,
		workflowsessionRuntime.SetWorkflowDestinationPreferencesCommand{
			Meta:      command.Meta.workflowMeta(command.Meta.ID),
			SessionID: command.SessionID,
			Workflow:  selection.Workflow,
			Overrides: command.Overrides,
		},
	)
	if err != nil {
		return nil, err
	}
	return s.receipt(ctx, command.SessionID, nil, receipt), nil
}

func (s *SessionService) GetWorkflowDestinationPreferences(
	ctx context.Context,
	sessionID basesession.SessionID,
	selection *WorkflowSelectionRequest,
) (workflowsessionRuntime.WorkflowDestinationPreferenceSet, bool, error) {
	effective, err := s.workflowSelectionForRequest(
		ctx,
		sessionID,
		selection,
	)
	if err != nil {
		return workflowsessionRuntime.WorkflowDestinationPreferenceSet{}, false, err
	}
	return s.workflow.GetWorkflowDestinationPreferences(
		ctx,
		sessionID,
		effective.Workflow,
	)
}

func (s *SessionService) ListTriggerRegistrations(
	ctx context.Context,
	sessionID basesession.SessionID,
) ([]workflowsessionRuntime.TriggerRegistrationPresentation, error) {
	session, err := s.workflow.GetSession(ctx, sessionID)
	if err != nil {
		return nil, err
	}
	projection := workflowsessionRuntime.BuildWorkflowProjection(session)
	return projection.Triggers, nil
}

func (s *SessionService) GetTriggerRegistration(
	ctx context.Context,
	sessionID basesession.SessionID,
	triggerID workflowsessionRuntime.TriggerID,
) (workflowsessionRuntime.TriggerRegistrationPresentation, error) {
	values, err := s.ListTriggerRegistrations(ctx, sessionID)
	if err != nil {
		return workflowsessionRuntime.TriggerRegistrationPresentation{}, err
	}
	for _, value := range values {
		if value.ID == triggerID {
			return value, nil
		}
	}
	return workflowsessionRuntime.TriggerRegistrationPresentation{},
		errors.New("trigger registration is unavailable")
}

func (s *SessionService) PublishConversation(
	ctx context.Context,
	command workflowsessionRuntime.PublishConversationCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	receipt, err := s.workflow.PublishConversation(ctx, command)
	return s.workflowCommandResult(ctx, command.SessionID, receipt, err)
}

func (s *SessionService) PublishExecutionResult(
	ctx context.Context,
	command PublishExecutionResultCommand,
) (*SessionCommandReceipt, error) {
	if err := command.Meta.Validate(); err != nil {
		return nil, err
	}
	if err := basesession.ValidateID(
		"execution result publication execution id",
		string(command.ExecutionID),
	); err != nil {
		return nil, err
	}

	receipt, err := s.workflow.PublishExecutionResult(
		ctx,
		workflowsessionRuntime.PublishExecutionResultCommand{
			Meta:        command.Meta.workflowMeta(command.Meta.ID),
			SessionID:   command.SessionID,
			ExecutionID: command.ExecutionID,
			Boundary:    command.Boundary,
		},
	)
	if err != nil {
		return nil, err
	}
	return s.receipt(ctx, command.SessionID, nil, receipt), nil
}

func (s *SessionService) GetSessionSnapshot(
	ctx context.Context,
	sessionID basesession.SessionID,
) (UnifiedSessionSnapshot, error) {
	workflowSession, baseSnapshot, streamID, eventSequence, err := s.workflow.GetSessionAndBaseSnapshotWithEventCursor(
		ctx,
		sessionID,
		func() (basesession.SessionSnapshot, error) {
			return s.base.GetSessionSnapshot(ctx, sessionID)
		},
	)
	if err != nil {
		return UnifiedSessionSnapshot{}, err
	}

	state := workflowsessionRuntime.StateFromSession(workflowSession)
	if adjusted, adjustErr := workflowsessionRuntime.StateAfterConversationReplacement(
		workflowSession.Session,
		baseSnapshot.Session,
		state,
	); adjustErr != nil {
		return UnifiedSessionSnapshot{}, err
	} else {
		state = adjusted
	}
	composed, err := workflowsessionRuntime.SessionFromBase(
		baseSnapshot.Session,
		state,
	)
	if err != nil {
		return UnifiedSessionSnapshot{}, err
	}
	workflowProjection := workflowsessionRuntime.BuildWorkflowProjection(composed)
	conversation := basesession.BuildConversationProjection(baseSnapshot.Session)
	presentation := buildUnifiedSessionPresentation(composed)
	presentation.Apps = workflowsessionRuntime.BuildWorkflowResponseApps(composed)

	return UnifiedSessionSnapshot{
		SchemaVersion:        basesession.SchemaVersion,
		SessionID:            baseSnapshot.Session.ID,
		SessionRevision:      baseSnapshot.Session.Revision,
		WorkflowRevision:     composed.WorkflowRevision,
		Title:                baseSnapshot.Session.Title,
		CreatedAt:            baseSnapshot.Session.CreatedAt,
		UpdatedAt:            baseSnapshot.Session.UpdatedAt,
		Owner:                baseSnapshot.Session.Owner,
		PendingInput:         basesession.ClonePendingUserInput(baseSnapshot.Session.PendingInput),
		Conversation:         conversation,
		ConversationBoundary: basesession.ConversationBoundaryForSession(baseSnapshot.Session),
		ComposerConfiguration: workflowsessionRuntime.
			BuildSessionComposerConfigurationPresentation(
				baseSnapshot.Session.Defaults,
			),
		SessionEventSequence: baseSnapshot.Sequence,
		Selection:            composed.WorkflowSelection,
		Closing:              composed.Closing,
		Initialization:       composed.WorkflowInitialization,
		Ready: composed.WorkflowInitialized && composed.WorkflowSelection != nil &&
			composed.WorkflowInitialization == nil &&
			composed.Closing == nil,
		ForegroundExecutionID:  composed.ForegroundExecutionID,
		WorkflowEventSequence:  composed.WorkflowEventSequence,
		EventStreamID:          streamID,
		EventSequence:          eventSequence,
		DestinationPreferences: workflowProjection.DestinationPreferences,
		Triggers:               workflowProjection.Triggers,
		StepOutcomes:           workflowProjection.StepOutcomes,
		Presentation:           presentation,
	}, nil
}

func (s *SessionService) GetSessionReadResult(
	ctx context.Context,
	sessionID basesession.SessionID,
) (UnifiedSessionReadResult, error) {
	availability, err := s.base.GetSessionAvailability(ctx, sessionID)
	if err != nil {
		return UnifiedSessionReadResult{
			State:   UnifiedSessionReadStateUnavailable,
			Message: err.Error(),
		}, nil
	}
	switch availability {
	case basesession.SessionAvailabilityDeleted:
		return UnifiedSessionReadResult{
			State: UnifiedSessionReadStateDeleted,
		}, nil
	case basesession.SessionAvailabilityUnavailable:
		return UnifiedSessionReadResult{
			State:   UnifiedSessionReadStateUnavailable,
			Message: "session is unavailable",
		}, nil
	default:
	}

	snapshot, err := s.GetSessionSnapshot(ctx, sessionID)
	if err != nil {
		return UnifiedSessionReadResult{
			State:   UnifiedSessionReadStateUnavailable,
			Message: err.Error(),
		}, nil
	}
	state := UnifiedSessionReadStateAvailable
	if snapshot.Closing != nil {
		state = UnifiedSessionReadStateClosing
	} else if snapshot.Initialization != nil {
		state = UnifiedSessionReadStateInitializing
	}
	return UnifiedSessionReadResult{State: state, Snapshot: &snapshot}, nil
}

func (s *SessionService) GetRuntimeEventsSince(
	ctx context.Context,
	sessionID basesession.SessionID,
	eventStreamID string,
	afterEventSequence uint64,
) (workflowsessionRuntime.RuntimeEventReplayResult, error) {
	return s.workflow.GetRuntimeEventsSince(
		ctx,
		sessionID,
		eventStreamID,
		afterEventSequence,
	)
}

func (s *SessionService) GetSessionLifecycleReadResult(
	ctx context.Context,
	sessionID basesession.SessionID,
) (SessionLifecycleReadResult, error) {
	if s == nil {
		return SessionLifecycleReadResult{}, errors.New(
			"workflow session service is unavailable",
		)
	}
	if err := basesession.ValidateID("session id", string(sessionID)); err != nil {
		return SessionLifecycleReadResult{}, err
	}

	result := SessionLifecycleReadResult{SessionID: sessionID}
	lifecycle, streamID, eventSequence, found, workflowErr := s.workflow.GetSessionLifecycleWithEventCursor(
		ctx,
		sessionID,
	)
	if workflowErr != nil {
		result.State = UnifiedSessionReadStateUnavailable
		result.Message = workflowErr.Error()
		return result, nil
	}
	result.EventStreamID = streamID
	result.EventSequence = eventSequence

	availability, availabilityErr := s.base.GetSessionAvailability(ctx, sessionID)
	if availabilityErr != nil {
		result.State = UnifiedSessionReadStateUnavailable
		result.Message = availabilityErr.Error()
		return result, nil
	}
	switch availability {
	case basesession.SessionAvailabilityDeleted:
		result.State = UnifiedSessionReadStateDeleted
		return result, nil
	case basesession.SessionAvailabilityUnavailable:
		result.State = UnifiedSessionReadStateUnavailable
		result.Message = "session is unavailable"
		return result, nil
	default:
	}

	if !found {
		result.State = UnifiedSessionReadStateInitializing
		result.Message = "workflow session projection is initializing"
		return result, nil
	}
	result.Closing = jsonutil.CloneJSONInValue(lifecycle.Closing)
	switch {
	case lifecycle.Closing != nil:
		result.State = UnifiedSessionReadStateClosing
	case !lifecycle.Ready:
		result.State = UnifiedSessionReadStateInitializing
	default:
		result.State = UnifiedSessionReadStateAvailable
	}
	return result, nil
}

func (s *SessionService) GetSessionCommandOutcome(
	ctx context.Context,
	sessionID basesession.SessionID,
	commandID basesession.CommandID,
) (SessionCommandOutcomeReadResult, error) {
	if err := basesession.ValidateID("command id", string(commandID)); err != nil {
		return SessionCommandOutcomeReadResult{}, err
	}
	lifecycle, err := s.GetSessionLifecycleReadResult(ctx, sessionID)
	if err != nil {
		return SessionCommandOutcomeReadResult{}, err
	}
	result := SessionCommandOutcomeReadResult{
		SessionID: sessionID,
		CommandID: commandID,
		State:     lifecycle.State,
		Message:   lifecycle.Message,
	}
	if lifecycle.State == UnifiedSessionReadStateDeleted ||
		lifecycle.State == UnifiedSessionReadStateUnavailable {
		return result, nil
	}

	receipt, receiptErr := s.workflow.GetCommandReceipt(
		ctx,
		sessionID,
		commandID,
	)
	switch {
	case receiptErr == nil:
		result.Found = true
		result.Receipt = sessionReceiptFromWorkflowCommand(receipt)
		return result, nil
	case errors.Is(receiptErr, workflowsessionRuntime.ErrCommandReceiptNotFound),
		errors.Is(receiptErr, workflowsessionRuntime.ErrSessionNotFound):
		return result, nil
	default:
		result.State = UnifiedSessionReadStateUnavailable
		result.Message = receiptErr.Error()
		return result, nil
	}
}

// GetTurnSnapshot is the broad trusted diagnostic read. Chat message detail
// UI should prefer GetWorkflowResponseOperationFacts so it does not depend on
// Base Turn identity or the wider Turn snapshot schema.
func (s *SessionService) GetTurnSnapshot(
	ctx context.Context,
	turnID basesession.TurnID,
) (UnifiedTurnSnapshot, error) {
	baseSnapshot, err := s.base.GetTurnSnapshot(ctx, turnID)
	if err != nil {
		return UnifiedTurnSnapshot{}, err
	}
	output := UnifiedTurnSnapshot{
		Base: baseSnapshot,
		Actions: workflowsessionRuntime.BuildBaseTurnActionDescriptors(
			baseSnapshot.SessionID,
			baseSnapshot.SessionRevision,
			baseSnapshot.Turn,
		),
	}

	workflowSession, err := s.workflow.GetSession(ctx, baseSnapshot.SessionID)
	if errors.Is(err, workflowsessionRuntime.ErrSessionNotFound) {
		return output, nil
	}
	if err != nil {
		return UnifiedTurnSnapshot{}, err
	}
	output.Workflow = workflowTurnProvenance(workflowSession, turnID)
	return output, nil
}

// GetWorkflowResponseOperationFacts resolves a public Workflow response
// target to its current or historical Base Turn internally, then returns the
// exact requested operation's safe inspection projection.
func (s *SessionService) GetWorkflowResponseOperationFacts(
	ctx context.Context,
	request WorkflowResponseOperationFactsRequest,
) (WorkflowResponseOperationFacts, error) {
	if s == nil || s.base == nil || s.workflow == nil {
		return WorkflowResponseOperationFacts{}, errors.New(
			"workflow session service is unavailable",
		)
	}
	if err := request.Validate(); err != nil {
		return WorkflowResponseOperationFacts{}, err
	}

	turnIDs, err := s.workflow.ResponseTurnIDs(
		ctx,
		request.Target.SessionID,
		request.Target.ExecutionID,
		request.Target.WorkItemID,
	)
	if err != nil {
		return WorkflowResponseOperationFacts{}, err
	}

	for _, turnID := range turnIDs {
		facts, factsErr := s.base.GetRecordedModelOperationFacts(
			ctx,
			turnID,
			request.OperationID,
		)
		switch {
		case factsErr == nil:
			return WorkflowResponseOperationFacts{
				SessionID:   request.Target.SessionID,
				ExecutionID: request.Target.ExecutionID,
				WorkItemID:  request.Target.WorkItemID,
				Operation:   facts,
			}, nil
		case errors.Is(factsErr, basesession.ErrModelOperationNotFound),
			errors.Is(factsErr, basesession.ErrTurnNotFound):
			// A WorkItem can retain historical retry references. Continue
			// until the requested operation is found on its owning attempt.
			continue
		default:
			return WorkflowResponseOperationFacts{}, factsErr
		}
	}

	return WorkflowResponseOperationFacts{}, errors.New(
		"workflow response operation is unavailable",
	)
}

func (s *SessionService) GetConversation(
	ctx context.Context,
	sessionID basesession.SessionID,
) (basesession.ConversationProjection, error) {
	session, err := s.base.GetSession(ctx, sessionID)
	if err != nil {
		return basesession.ConversationProjection{}, err
	}
	return basesession.BuildConversationProjection(session), nil
}

// PrepareMessageEditDraft returns caller-editable facts for a durable user
// message. It prefers the exact captured invocation, then a pending or failed
// submission invocation. A user message can be durable even when Workflow
// admission failed before an Execution was created, so a final fallback uses
// current Session workflow choices instead of rejecting the edit.
func (s *SessionService) PrepareMessageEditDraft(
	ctx context.Context,
	sessionID basesession.SessionID,
	messageID basesession.MessageID,
) (WorkflowMessageEditDraft, error) {
	if err := basesession.ValidateID("message id", string(messageID)); err != nil {
		return WorkflowMessageEditDraft{}, err
	}

	workflowSession, err := s.workflow.GetSession(ctx, sessionID)
	if err != nil {
		return WorkflowMessageEditDraft{}, err
	}
	baseSession, err := s.base.GetSession(ctx, sessionID)
	if err != nil {
		return WorkflowMessageEditDraft{}, err
	}

	message := workflowEditableUserMessage(
		baseSession.Conversation.Messages,
		messageID,
	)
	if message == nil || message.Role != basesession.MessageRoleUser {
		return WorkflowMessageEditDraft{}, errors.New(
			"editable user message is unavailable",
		)
	}

	input := workflowUserInputForEdit(*message)
	resultSource := workflowMessageResultSource(workflowSession, *message)

	for _, execution := range slices.Backward(workflowSession.Executions) {

		if execution.Origin == nil ||
			execution.Origin.InputMessageID != messageID ||
			execution.Origin.Invocation == nil {
			continue
		}
		return workflowMessageEditDraftFromInvocation(
			sessionID,
			messageID,
			execution.ID,
			execution.Revision,
			*execution.Origin,
			*execution.Origin.Invocation,
			input,
			resultSource,
		), nil
	}

	for _, submission := range slices.Backward(workflowSession.Submissions) {

		if submission.Origin.InputMessageID != messageID ||
			submission.Origin.Invocation == nil {
			continue
		}
		// A submission that did not start has no durable Execution to reuse.
		// Its invocation remains a valid exact edit source.
		return workflowMessageEditDraftFromInvocation(
			sessionID,
			messageID,
			"",
			0,
			submission.Origin,
			*submission.Origin.Invocation,
			input,
			resultSource,
		), nil
	}

	if workflowSession.WorkflowSelection == nil {
		return WorkflowMessageEditDraft{}, errors.New(
			"workflow selection is unavailable for editable message",
		)
	}

	return WorkflowMessageEditDraft{
		SessionID:          sessionID,
		MessageID:          messageID,
		InvocationCaptured: false,
		Message:            input,
		Data:               jsonutil.MustCanonicalValue(map[string]any{}),
		Configuration:      jsonutil.CloneJSONInValue(baseSession.Defaults),
		Workflow: WorkflowSelectionRequest{
			Workflow: workflowSession.WorkflowSelection.Workflow,
			Bindings: jsonutil.CloneJSONInValue(
				workflowSession.WorkflowSelection.Bindings,
			),
		},
		ResultSource: resultSource,
	}, nil
}

func workflowEditableUserMessage(
	messages []basesession.ConversationMessage,
	messageID basesession.MessageID,
) *basesession.ConversationMessage {
	for index := range messages {
		if messages[index].ID != messageID {
			continue
		}
		value := messages[index]
		return &value
	}
	return nil
}

func workflowUserInputForEdit(
	message basesession.ConversationMessage,
) basesession.UserInput {
	output := basesession.UserInput{
		Text:        message.Text,
		Attachments: append([]attachmentRuntime.AttachmentHandle(nil), message.Attachments...),
		AppContext:  jsonutil.CloneJSONInValue(message.AppContext),
		Metadata:    message.Metadata.Clone(),
	}
	if message.Source != nil {
		value := *message.Source
		output.Source = &value
	}
	return output
}

func workflowMessageEditDraftFromInvocation(
	sessionID basesession.SessionID,
	messageID basesession.MessageID,
	executionID workflowsessionRuntime.ExecutionID,
	executionRevision basesession.Revision,
	origin workflowsessionRuntime.WorkflowExecutionOrigin,
	invocation workflowsessionRuntime.WorkflowInvocation,
	message basesession.UserInput,
	resultSource *WorkflowResultSourceReference,
) WorkflowMessageEditDraft {
	var limits *SubmitLimits
	if invocation.TurnLimits != nil || invocation.ExecutionLimits != nil {
		limits = &SubmitLimits{
			Turn:      jsonutil.CloneJSONInValue(invocation.TurnLimits),
			Execution: jsonutil.CloneJSONInValue(invocation.ExecutionLimits),
		}
	}

	return WorkflowMessageEditDraft{
		SessionID:          sessionID,
		MessageID:          messageID,
		ExecutionID:        executionID,
		ExecutionRevision:  executionRevision,
		InvocationCaptured: true,
		Message:            message,
		Data:               invocation.Input.Clone(),
		WorkflowAttachments: jsonutil.CloneJSONInValue(
			invocation.Attachments,
		),
		Configuration: jsonutil.CloneJSONInValue(invocation.Configuration),
		Workflow:      workflowSelectionRequestFromOrigin(origin),
		Limits:        limits,
		DestinationOverrides: jsonutil.CloneJSONInValue(
			invocation.DestinationOverrides,
		),
		ResultSource: resultSource,
	}
}

func workflowSelectionRequestFromOrigin(
	origin workflowsessionRuntime.WorkflowExecutionOrigin,
) WorkflowSelectionRequest {
	bindings := jsonutil.CloneJSONInValue(origin.Bindings)
	if origin.BindingsCaptured {
		bindings = workflowBindingSelectionsFromPins(origin.BindingPins)
	}
	return WorkflowSelectionRequest{
		Workflow: origin.Workflow.Selection(),
		Bindings: bindings,
	}
}

func (s *SessionService) PrepareExecutionReuseDraft(
	ctx context.Context,
	sessionID basesession.SessionID,
	executionID workflowsessionRuntime.ExecutionID,
) (WorkflowExecutionReuseDraft, error) {
	if err := basesession.ValidateID(
		"workflow execution id",
		string(executionID),
	); err != nil {
		return WorkflowExecutionReuseDraft{}, err
	}
	session, err := s.workflow.GetSession(ctx, sessionID)
	if err != nil {
		return WorkflowExecutionReuseDraft{}, err
	}

	draft := WorkflowExecutionReuseDraft{
		SessionID:   sessionID,
		ExecutionID: executionID,
		Available:   false,
	}
	var execution *workflowsessionRuntime.Execution
	for index := range session.Executions {
		if session.Executions[index].ID != executionID {
			continue
		}
		execution = &session.Executions[index]
		break
	}
	if execution == nil {
		draft.UnavailableReason = "execution is unavailable"
		return draft, nil
	}
	draft.SourceExecutionRevision = execution.Revision
	if !execution.State.Terminal() {
		draft.UnavailableReason = "execution is still active"
		return draft, nil
	}
	if execution.Origin == nil || execution.Origin.Invocation == nil {
		draft.UnavailableReason = "execution has no reusable workflow invocation"
		return draft, nil
	}
	if !execution.Origin.BindingsCaptured {
		draft.UnavailableReason = "execution predates captured workflow binding pins"
		return draft, nil
	}

	origin := execution.Origin
	invocation := origin.Invocation
	attachments := jsonutil.CloneJSONInValue(invocation.Attachments)
	draft.Workflow = WorkflowSelectionRequest{
		Workflow: origin.Workflow.Selection(),
		Bindings: workflowBindingSelectionsFromPins(origin.BindingPins),
	}
	draft.BindingGeneration = origin.BindingGeneration
	draft.SourceMessageID = origin.InputMessageID
	draft.BusinessInput = invocation.Input.Clone()
	draft.WorkflowAttachments = attachments
	draft.Configuration = jsonutil.CloneJSONInValue(invocation.Configuration)
	draft.TurnLimits = jsonutil.CloneJSONInValue(invocation.TurnLimits)
	draft.ExecutionLimits = jsonutil.CloneJSONInValue(invocation.ExecutionLimits)
	draft.DestinationOverrides = jsonutil.CloneJSONInValue(
		invocation.DestinationOverrides,
	)

	if origin.Foreground {
		var message *basesession.ConversationMessage
		for index := range session.Conversation.Messages {
			if session.Conversation.Messages[index].ID != origin.InputMessageID {
				continue
			}
			value := session.Conversation.Messages[index]
			message = &value
			break
		}
		if message == nil || message.Role != basesession.MessageRoleUser {
			draft.UnavailableReason = "execution source user message is unavailable"
			return draft, nil
		}
		shared := &basesession.UserInput{
			Text:        message.Text,
			Attachments: append([]attachmentRuntime.AttachmentHandle(nil), message.Attachments...),
			AppContext:  jsonutil.CloneJSONInValue(message.AppContext),
			Metadata:    message.Metadata.Clone(),
		}
		if message.Source != nil {
			source := *message.Source
			shared.Source = &source
		}
		draft.SharedMessage = shared
	}

	draft.Available = true
	return draft, nil
}

func workflowBindingSelectionsFromPins(
	values map[string]basesession.ArtifactPin,
) map[string]basesession.ArtifactSelection {
	if len(values) == 0 {
		return nil
	}
	output := make(
		map[string]basesession.ArtifactSelection,
		len(values),
	)
	for key, pin := range values {
		output[key] = pin.Selection()
	}
	return output
}

func workflowMessageResultSource(
	session workflowsessionRuntime.Session,
	message basesession.ConversationMessage,
) *WorkflowResultSourceReference {
	if message.Source == nil ||
		message.Source.Namespace != workflowResultSourceNamespace ||
		message.Source.Kind != workflowResultSourceKind {
		return nil
	}
	if err := basesession.ValidateID(
		"workflow result source execution id",
		message.Source.Reference,
	); err != nil {
		return nil
	}

	for _, execution := range session.Executions {
		if string(execution.ID) != message.Source.Reference ||
			!execution.State.Terminal() {
			continue
		}
		revision := execution.Revision
		return &WorkflowResultSourceReference{
			ExecutionID:               execution.ID,
			ExpectedExecutionRevision: &revision,
		}
	}
	return nil
}

func (s *SessionService) RenameSession(
	ctx context.Context,
	command basesession.RenameSessionCommand,
) (*basesession.CommandReceipt, error) {
	receipt, err := s.base.RenameSession(ctx, command)
	return s.baseCommandResult(ctx, receipt, err)
}

func (s *SessionService) UpdateSessionConfiguration(
	ctx context.Context,
	command basesession.UpdateSessionConfigurationCommand,
) (*basesession.CommandReceipt, error) {
	receipt, err := s.base.UpdateSessionConfiguration(ctx, command)
	return s.baseCommandResult(ctx, receipt, err)
}

func (s *SessionService) UpdateContinuationInput(
	ctx context.Context,
	command basesession.UpdateContinuationInputCommand,
) (*basesession.CommandReceipt, error) {
	receipt, err := s.base.UpdateContinuationInput(ctx, command)
	return s.baseCommandResult(ctx, receipt, err)
}

func (s *SessionService) ContinueTurn(
	ctx context.Context,
	command basesession.ContinueTurnCommand,
) (*basesession.CommandReceipt, error) {
	receipt, err := s.base.ContinueTurn(ctx, command)
	return s.baseCommandResult(ctx, receipt, err)
}

func (s *SessionService) ExecuteCalls(
	ctx context.Context,
	command basesession.ExecuteCallsCommand,
) (*basesession.CommandReceipt, error) {
	receipt, err := s.base.ExecuteCalls(ctx, command)
	return s.baseCommandResult(ctx, receipt, err)
}

func (s *SessionService) RetryCall(
	ctx context.Context,
	command basesession.RetryCallCommand,
) (*basesession.CommandReceipt, error) {
	receipt, err := s.base.RetryCall(ctx, command)
	return s.baseCommandResult(ctx, receipt, err)
}

func (s *SessionService) SkipCall(
	ctx context.Context,
	command basesession.SkipCallCommand,
) (*basesession.CommandReceipt, error) {
	receipt, err := s.base.SkipCall(ctx, command)
	return s.baseCommandResult(ctx, receipt, err)
}

func (s *SessionService) CompleteCallAsError(
	ctx context.Context,
	command basesession.CompleteCallAsErrorCommand,
) (*basesession.CommandReceipt, error) {
	receipt, err := s.base.CompleteCallAsError(ctx, command)
	return s.baseCommandResult(ctx, receipt, err)
}

func (s *SessionService) ResolveTurnWait(
	ctx context.Context,
	command basesession.ResolveWaitCommand,
) (*basesession.CommandReceipt, error) {
	receipt, err := s.base.ResolveWait(ctx, command)
	return s.baseCommandResult(ctx, receipt, err)
}

func (s *SessionService) SetAutomationHold(
	ctx context.Context,
	command basesession.SetAutomationHoldCommand,
) (*basesession.CommandReceipt, error) {
	receipt, err := s.base.SetAutomationHold(ctx, command)
	return s.baseCommandResult(ctx, receipt, err)
}

func (s *SessionService) PauseTurn(
	ctx context.Context,
	command basesession.PauseTurnCommand,
) (*basesession.CommandReceipt, error) {
	receipt, err := s.base.PauseTurn(ctx, command)
	return s.baseCommandResult(ctx, receipt, err)
}

func (s *SessionService) ResumeTurn(
	ctx context.Context,
	command basesession.ResumeTurnCommand,
) (*basesession.CommandReceipt, error) {
	receipt, err := s.base.ResumeTurn(ctx, command)
	return s.baseCommandResult(ctx, receipt, err)
}

func (s *SessionService) CancelTurn(
	ctx context.Context,
	command basesession.CancelTurnCommand,
) (*basesession.CommandReceipt, error) {
	receipt, err := s.base.CancelTurn(ctx, command)
	return s.baseCommandResult(ctx, receipt, err)
}

func (s *SessionService) OpenAppView(
	ctx context.Context,
	command basesession.OpenAppViewCommand,
) (*basesession.CommandReceipt, error) {
	receipt, err := s.base.OpenAppView(ctx, command)
	return s.baseCommandResult(ctx, receipt, err)
}

func (s *SessionService) ExecuteAppTool(
	ctx context.Context,
	command basesession.ExecuteAppToolCommand,
) (*basesession.CommandReceipt, error) {
	receipt, err := s.base.ExecuteAppTool(ctx, command)
	return s.baseCommandResult(ctx, receipt, err)
}

func (s *SessionService) StageAppContext(
	ctx context.Context,
	command basesession.StageAppContextCommand,
) (*basesession.CommandReceipt, error) {
	receipt, err := s.base.StageAppContext(ctx, command)
	return s.baseCommandResult(ctx, receipt, err)
}

func (s *SessionService) ReadAppResource(
	ctx context.Context,
	request basesession.ReadAppResourceRequest,
) (basesession.AppResourceReadResult, error) {
	return s.base.ReadAppResource(ctx, request)
}

func (s *SessionService) PrepareUserMessageSkillTemplate(
	ctx context.Context,
	request basesession.UserMessageSkillTemplatePreparationRequest,
) (basesession.UserMessageSkillTemplateResult, error) {
	return s.base.PrepareUserMessageSkillTemplate(ctx, request)
}

func (s *SessionService) PreviewInstructionSkill(
	ctx context.Context,
	request basesession.InstructionSkillPreviewRequest,
) (basesession.InstructionSkillPreviewResult, error) {
	return s.base.PreviewInstructionSkill(ctx, request)
}

func (s *SessionService) ExecuteDirectTool(
	ctx context.Context,
	command basesession.ExecuteDirectToolCommand,
) (basesession.DirectToolResponse, error) {
	return s.base.ExecuteDirectTool(ctx, command)
}

func (s *SessionService) ResolveDirectToolWait(
	ctx context.Context,
	command basesession.ResolveDirectToolWaitCommand,
) (basesession.DirectToolResponse, error) {
	return s.base.ResolveDirectToolWait(ctx, command)
}

// ReadAttachmentContent is intentionally explicit. It returns only a saved
// immutable attachment representation and never refreshes the source.
func (s *SessionService) ReadAttachmentContent(
	ctx context.Context,
	request basesession.AttachmentContentReadRequest,
) (basesession.AttachmentContentReadResult, error) {
	return s.base.ReadAttachmentContent(ctx, request)
}

func (s *SessionService) PauseExecution(
	ctx context.Context,
	command workflowsessionRuntime.PauseExecutionCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	receipt, err := s.workflow.PauseExecution(ctx, command)
	return s.workflowCommandResult(ctx, command.SessionID, receipt, err)
}

func (s *SessionService) ResumeExecution(
	ctx context.Context,
	command workflowsessionRuntime.ResumeExecutionCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	receipt, err := s.workflow.ResumeExecution(ctx, command)
	return s.workflowCommandResult(ctx, command.SessionID, receipt, err)
}

func (s *SessionService) CancelExecution(
	ctx context.Context,
	command workflowsessionRuntime.CancelExecutionCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	receipt, err := s.workflow.CancelExecution(ctx, command)
	return s.workflowCommandResult(ctx, command.SessionID, receipt, err)
}

func (s *SessionService) ResolveWorkflowWait(
	ctx context.Context,
	command workflowsessionRuntime.ResolveWaitCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	receipt, err := s.workflow.ResolveWait(ctx, command)
	return s.workflowCommandResult(ctx, command.SessionID, receipt, err)
}

func (s *SessionService) RetryWorkItem(
	ctx context.Context,
	command workflowsessionRuntime.RetryWorkItemCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	receipt, err := s.workflow.RetryWorkItem(ctx, command)
	return s.workflowCommandResult(ctx, command.SessionID, receipt, err)
}

func (s *SessionService) SignalExecution(
	ctx context.Context,
	command workflowsessionRuntime.SignalExecutionCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	receipt, err := s.workflow.SignalExecution(ctx, command)
	return s.workflowCommandResult(ctx, command.SessionID, receipt, err)
}

func (s *SessionService) ExecuteWorkItems(
	ctx context.Context,
	command workflowsessionRuntime.ExecuteWorkItemsCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	receipt, err := s.workflow.ExecuteWorkItems(ctx, command)
	return s.workflowCommandResult(ctx, command.SessionID, receipt, err)
}

func (s *SessionService) SaveNextTurnInput(
	ctx context.Context,
	command basesession.SaveNextTurnInputCommand,
) (*SessionCommandReceipt, error) {
	receipt, err := s.base.SaveNextTurnInput(ctx, command)
	receipt, err = s.baseCommandResult(ctx, receipt, err)
	return receiptFromBase(receipt), err
}

type sessionSubmitOptions struct {
	identity                     any
	destinationPreferenceChanges []workflowsessionRuntime.WorkflowDestinationOverride
	// "sessionDefaults" is persisted through a deterministic Base command. It
	// is deliberately separate from SubmitCommand.Configuration.
	sessionDefaults        *basesession.SessionConfiguration
	persistSessionDefaults bool
}

func (s *SessionService) submit(
	ctx context.Context,
	command SubmitCommand,
	options sessionSubmitOptions,
) (*SessionCommandReceipt, error) {
	if err := command.Meta.Validate(); err != nil {
		return nil, err
	}
	if command.SessionID == "" {
		return nil, errors.New("submission session id is required")
	}

	if command.Input.UsePendingInput && command.ResultSource != nil {
		return preparationRejectedReceipt(
			command.Meta,
			command.SessionID,
			SessionCommandRejectionOwnerConversation,
			errors.New("saved next-turn input cannot be combined with a result-derived source"),
		), nil
	}

	chattrace.Log(
		"session-service.submit.requested",
		"sessionID", command.SessionID,
		"commandID", command.Meta.ID,
		"hasMessage", command.Input.Message != nil,
		"hasWorkflowData", len(command.Input.Data) != 0,
		"hasWorkflowSelection", command.Workflow != nil,
	)
	if len(command.Input.Data) != 0 && !command.Input.Data.Valid() {
		return nil, errors.New("submission data is not canonical json")
	}
	if err := command.Limits.Validate(); err != nil {
		return nil, err
	}
	for _, override := range command.DestinationOverrides {
		if err := override.Validate(); err != nil {
			return nil, err
		}
	}
	for _, preference := range options.destinationPreferenceChanges {
		if err := preference.Validate(); err != nil {
			return nil, err
		}
	}
	identity := options.identity
	if identity == nil {
		identity = SessionSubmitCommandIdentity(command)
	}
	if existing, found, err := s.workflow.FindCommandReceipt(
		ctx,
		command.SessionID,
		command.Meta.workflowMeta(command.Meta.ID),
		identity,
	); err != nil || found {
		if err != nil {
			return nil, err
		}
		return s.receipt(ctx, command.SessionID, nil, existing), nil
	}

	if command.Workflow != nil {
		selectionReceipt, selectionErr := s.SelectWorkflow(
			ctx,
			SessionCommandMeta{
				ID:                        derivedCommandID(command.Meta.ID, "select-workflow"),
				ExpectedBaseRevision:      command.Meta.ExpectedBaseRevision,
				ExpectedWorkflowRevision:  command.Meta.ExpectedWorkflowRevision,
				ExpectedBindingGeneration: command.Meta.ExpectedBindingGeneration,
			},
			command.SessionID,
			*command.Workflow,
		)
		if selectionErr != nil {
			return preparationRejectedReceipt(
				command.Meta,
				command.SessionID,
				SessionCommandRejectionOwnerWorkflow,
				selectionErr,
			), nil
		}
		if selectionReceipt == nil {
			return nil, errors.New(
				"workflow selection returned no command receipt",
			)
		}
		if !selectionReceipt.Accepted {
			selectionReceipt.CommandID = command.Meta.ID
			return selectionReceipt, nil
		}
		command.Meta.ExpectedWorkflowRevision = nil
		command.Meta.ExpectedBindingGeneration = nil
	}

	baseSession, err := s.base.GetSession(ctx, command.SessionID)
	if err != nil {
		return nil, err
	}
	if command.Meta.ExpectedBaseRevision != nil &&
		*command.Meta.ExpectedBaseRevision != baseSession.Revision && command.ReplaceMessageID == "" {
		return nil, fmt.Errorf(
			"base session revision mismatch: expected %d, current %d",
			*command.Meta.ExpectedBaseRevision,
			baseSession.Revision,
		)
	}

	selection, err := s.workflow.GetWorkflowSelection(ctx, command.SessionID)
	if err != nil {
		return nil, err
	}
	if command.Meta.ExpectedBindingGeneration != nil &&
		*command.Meta.ExpectedBindingGeneration != selection.Generation {
		return nil, fmt.Errorf(
			"workflow binding generation mismatch: expected %d, current %d",
			*command.Meta.ExpectedBindingGeneration,
			selection.Generation,
		)
	}

	executionID := command.ExecutionID
	if executionID == "" {
		executionID = workflowsessionRuntime.ExecutionID(
			"workflow-submission:" + string(command.Meta.ID),
		)
	}
	if err := basesession.ValidateID(
		"workflow submission execution id",
		string(executionID),
	); err != nil {
		return nil, err
	}
	baseRevisionBeforePreparation := baseSession.Revision

	pendingInputCommandID, pendingInputErr := pendingInputCommandIDForSubmit(
		baseSession,
		command.Input,
	)
	if pendingInputErr != nil {
		return preparationRejectedReceipt(
			command.Meta,
			command.SessionID,
			SessionCommandRejectionOwnerConversation,
			pendingInputErr,
		), nil
	}

	invocationConfiguration := command.Configuration
	if invocationConfiguration == nil && options.sessionDefaults != nil {
		// Saving defaults without an execution override means this Execution
		// captures the defaults requested by this same public command.
		invocationConfiguration = options.sessionDefaults
	}

	messageForSplit := command.Input.Message
	if pendingInputCommandID != "" {
		messageForSplit = nil
	}
	messageInput, workflowAttachmentSubmissions, attachmentInputErr := splitWorkflowAttachmentSubmissionInputs(
		messageForSplit,
		command.Input.Attachments,
	)
	if attachmentInputErr != nil {
		return preparationRejectedReceipt(
			command.Meta,
			command.SessionID,
			SessionCommandRejectionOwnerWorkflow,
			attachmentInputErr,
		), nil
	}

	if pendingInputCommandID != "" {
		if messageInput != nil {
			return preparationRejectedReceipt(
				command.Meta,
				command.SessionID,
				SessionCommandRejectionOwnerConversation,
				errors.New(
					"saved next-turn input cannot be combined with shared-message attachments",
				),
			), nil
		}
		// BaseSession loads and verifies the durable saved input by command ID.
		messageInput = &basesession.UserInput{}
	}

	if command.ReplaceMessageID != "" && messageInput == nil {
		return preparationRejectedReceipt(
			command.Meta,
			command.SessionID,
			SessionCommandRejectionOwnerConversation,
			errors.New("editing a conversation message requires shared message input"),
		), nil
	}

	reuseConversationPreparationForSessionDefaults :=
		options.persistSessionDefaults &&
			options.sessionDefaults != nil &&
			command.Configuration == nil &&
			messageInput != nil

	var preparedSessionDefaults *basesession.SessionConfiguration
	if options.persistSessionDefaults &&
		options.sessionDefaults != nil &&
		!reuseConversationPreparationForSessionDefaults {
		preparedDefaults, prepareErr := s.base.PrepareInvocationConfiguration(
			ctx,
			command.SessionID,
			*options.sessionDefaults,
		)
		if prepareErr != nil {
			return preparationRejectedReceipt(
				command.Meta,
				command.SessionID,
				SessionCommandRejectionOwnerBase,
				prepareErr,
			), nil
		}
		preparedSessionDefaults = &preparedDefaults
	}

	if command.ResultSource != nil {
		if messageInput == nil {
			return nil, errors.New(
				"result-derived source requires shared message input",
			)
		}
		if err := s.validateResultSource(
			ctx,
			command.SessionID,
			*command.ResultSource,
		); err != nil {
			return preparationRejectedReceipt(
				command.Meta,
				command.SessionID,
				SessionCommandRejectionOwnerExecution,
				err,
			), nil
		}
		value := *messageInput
		value.Source = &basesession.MessageSourceReference{
			Namespace: workflowResultSourceNamespace,
			Kind:      workflowResultSourceKind,
			Reference: string(command.ResultSource.ExecutionID),
		}
		messageInput = &value
	}

	var (
		preparedInput *basesession.PreparedConversationInput
		interaction   *workflowsessionRuntime.WorkflowInteraction
	)
	effectiveConfiguration := baseSession.Defaults
	if messageInput != nil {
		boundary := basesession.ConversationBoundaryForSession(baseSession)
		owner := basesession.TurnOwner{
			Category: basesession.TurnOwnerCategoryExternal,
			ID:       "workflow-execution:" + string(executionID),
		}
		messageID := basesession.MessageID(
			"workflow-message:" + string(command.Meta.ID),
		)
		// An edit gets a new input identity. The old identity remains only
		// as the truncation target until Base admits this replacement.
		// This also distinguishes an old message from an admitted retry of
		// this submission.
		prepared, prepareErr := s.base.PrepareConversationInput(
			ctx,
			basesession.PrepareConversationInputRequest{
				SessionID:               command.SessionID,
				Owner:                   owner,
				MessageID:               messageID,
				Input:                   *messageInput,
				InvocationConfiguration: invocationConfiguration,
				Boundary:                &boundary,
				ReplaceMessageID:        command.ReplaceMessageID,
				ConsumePendingInputID:   pendingInputCommandID,
			},
		)
		if prepareErr != nil {
			return preparationRejectedReceipt(
				command.Meta,
				command.SessionID,
				SessionCommandRejectionOwnerBase,
				prepareErr,
			), nil
		}
		history, historyErr := basesession.HistoryForPreparedConversationInput(
			baseSession,
			prepared,
		)
		if historyErr != nil {
			return preparationRejectedReceipt(
				command.Meta,
				command.SessionID,
				SessionCommandRejectionOwnerConversation,
				historyErr,
			), nil
		}
		preparedInput = &prepared
		effectiveConfiguration = prepared.Defaults
		if reuseConversationPreparationForSessionDefaults {
			value := jsonutil.CloneJSONInValue(prepared.Defaults)
			preparedSessionDefaults = &value
		}
		interaction = &workflowsessionRuntime.WorkflowInteraction{
			Message:      &prepared.Current,
			Conversation: &prepared.ResultBoundary,
			History:      history,
		}
	} else if preparedSessionDefaults != nil &&
		command.Configuration == nil {
		effectiveConfiguration = jsonutil.CloneJSONInValue(*preparedSessionDefaults)
	} else if invocationConfiguration != nil {
		preparedConfiguration, prepareErr := s.base.PrepareInvocationConfiguration(
			ctx,
			command.SessionID,
			*invocationConfiguration,
		)
		if prepareErr != nil {
			return preparationRejectedReceipt(
				command.Meta,
				command.SessionID,
				SessionCommandRejectionOwnerBase,
				prepareErr,
			), nil
		}
		effectiveConfiguration = preparedConfiguration

	}
	preferences, _, preferenceErr := s.workflow.GetWorkflowDestinationPreferences(
		ctx,
		command.SessionID,
		selection.Workflow,
	)
	if preferenceErr != nil {
		return preparationRejectedReceipt(
			command.Meta,
			command.SessionID,
			SessionCommandRejectionOwnerWorkflow,
			preferenceErr,
		), nil
	}
	preferenceOverrides := preferences.Overrides
	if len(options.destinationPreferenceChanges) != 0 {
		preferenceOverrides = workflowsessionRuntime.ApplyWorkflowDestinationPreferenceChanges(
			preferenceOverrides,
			options.destinationPreferenceChanges,
		)
	}
	effectiveOverrides := mergeSubmissionDestinationOverrides(
		preferenceOverrides,
		command.DestinationOverrides,
	)

	bindings := s.effectiveWorkflowBindings(
		selection.Bindings,
		effectiveConfiguration,
		command.Bindings,
	)
	bindings, err = applyWorkflowBindingDestinationOverrides(
		bindings,
		effectiveOverrides,
	)
	if err != nil {
		return preparationRejectedReceipt(
			command.Meta,
			command.SessionID,
			SessionCommandRejectionOwnerBinding,
			err,
		), nil
	}

	var turnLimits *basesession.TurnLimits
	var executionLimits *workflowsessionRuntime.ExecutionBudget
	if command.Limits != nil {
		turnLimits = command.Limits.Turn
		executionLimits = command.Limits.Execution
	}

	input := command.Input.Data
	if len(input) == 0 {
		input = jsonutil.MustCanonicalValue(map[string]any{})
	}
	attachmentInputs, err := s.prepareWorkflowAttachmentInputs(
		ctx,
		command.SessionID,
		command.Meta.ID,
		workflowAttachmentSubmissions,
	)
	if err != nil {
		return preparationRejectedReceipt(
			command.Meta,
			command.SessionID,
			SessionCommandRejectionOwnerWorkflow,
			err,
		), nil
	}
	defaults := basesession.InvocationDefaultsFromConfiguration(
		effectiveConfiguration,
	)
	preparedWorkflow, err := s.admission.PrepareWorkflowWithCapture(
		ctx,
		PreparationRequest{
			Workflow:             selection.Workflow,
			Input:                input,
			Bindings:             bindings,
			Interaction:          interaction,
			InvocationDefaults:   &defaults,
			TurnLimits:           turnLimits,
			DestinationOverrides: effectiveOverrides,
			AttachmentInputs:     attachmentInputs,
		},
	)
	if err != nil {
		chattrace.Error(
			"session-service.submit.prepare-failed",
			err,
			"sessionID", command.SessionID,
			"commandID", command.Meta.ID,
		)
		return preparationRejectedReceipt(
			command.Meta,
			command.SessionID,
			SessionCommandRejectionOwnerWorkflow,
			err,
		), nil
	}
	program := preparedWorkflow.Program
	if program.Artifact == nil {
		return nil, errors.New("prepared Workflow has no artifact pin")
	}
	chattrace.Log(
		"session-service.submit.prepared",
		"sessionID", command.SessionID,
		"commandID", command.Meta.ID,
		"workflowArtifactID", program.Artifact.ArtifactID,
	)

	origin := &workflowsessionRuntime.WorkflowExecutionOrigin{
		Workflow:          *program.Artifact,
		BindingGeneration: selection.Generation,
		Bindings: workflowBindingSelectionsFromPins(
			preparedWorkflow.BindingPins,
		),
		BindingPins:       jsonutil.CloneJSONInValue(preparedWorkflow.BindingPins),
		BindingsCaptured:  true,
		Foreground:        true,
		ReplacesMessageID: command.ReplaceMessageID,
	}
	if preparedInput != nil {
		origin.InputMessageID = preparedInput.Current.ID
	}
	option, optionErr := s.workflowCatalogOptionFor(
		ctx,
		selection.Workflow,
	)
	if optionErr == nil {
		p, err := workflowsessionRuntime.WorkflowProgramFromSnapshot(program)
		if err != nil {
			origin.Display = &workflowsessionRuntime.WorkflowExecutionDisplay{
				WorkflowName:        option.DisplayName,
				WorkflowDescription: option.Description,
			}
		} else {
			origin.Display = workflowExecutionDisplayFromProgram(option, p)
		}

	}
	origin.Invocation = &workflowsessionRuntime.WorkflowInvocation{
		Input:                input,
		Configuration:        effectiveConfiguration,
		DestinationOverrides: effectiveOverrides,
		TurnLimits:           turnLimits,
		ExecutionLimits:      executionLimits,
		Attachments:          jsonutil.CloneJSONInValue(attachmentInputs),
	}

	var (
		sessionDefaultsCommandID            basesession.CommandID
		sessionDefaultsExpectedBaseRevision *basesession.Revision
	)
	if preparedSessionDefaults != nil {
		sessionDefaultsCommandID = derivedCommandID(
			command.Meta.ID,
			"submit-session-defaults",
		)
		expected := baseRevisionBeforePreparation
		sessionDefaultsExpectedBaseRevision = &expected
	}
	workflowMeta := command.Meta.workflowMeta(command.Meta.ID)
	if command.ReplaceMessageID != "" {
		// The edited branch deliberately supersedes foreground execution and
		// workflow scheduling updates. Binding-generation checks remain.
		workflowMeta.ExpectedSessionRevision = nil
		workflowMeta.ExpectedExecutionRevision = nil
	}
	workflowReceipt, err := s.workflow.SubmitSessionWork(
		ctx,
		workflowsessionRuntime.SubmitSessionWorkCommand{
			Meta:                                workflowMeta,
			SessionID:                           command.SessionID,
			ExecutionID:                         executionID,
			Program:                             program,
			Origin:                              *origin,
			PreparedInput:                       preparedInput,
			ExecutionLimits:                     executionLimits,
			SubmissionIdentity:                  identity,
			SessionDefaults:                     preparedSessionDefaults,
			SessionDefaultsCommandID:            sessionDefaultsCommandID,
			SessionDefaultsExpectedBaseRevision: sessionDefaultsExpectedBaseRevision,
			DestinationPreferenceChanges: jsonutil.CloneJSONInValue(
				options.destinationPreferenceChanges,
			),
		},
	)
	if err != nil {
		chattrace.Error(
			"session-service.submit.runtime-submit-failed",
			err,
			"sessionID", command.SessionID,
			"commandID", command.Meta.ID,
		)
		return nil, err
	}
	chattrace.Log(
		"session-service.submit.runtime-receipt",
		"sessionID", command.SessionID,
		"commandID", command.Meta.ID,
		"accepted", workflowReceipt != nil && workflowReceipt.Accepted,
		"pending", workflowReceipt != nil && workflowReceipt.Pending,
		"executionID", executionID,
	)
	return s.receipt(ctx, command.SessionID, nil, workflowReceipt), nil
}

func (s *SessionService) validateResultSource(
	ctx context.Context,
	sessionID basesession.SessionID,
	source WorkflowResultSourceReference,
) error {
	if err := basesession.ValidateID(
		"workflow result source execution id",
		string(source.ExecutionID),
	); err != nil {
		return err
	}
	session, err := s.workflow.GetSession(ctx, sessionID)
	if err != nil {
		return err
	}
	for _, execution := range session.Executions {
		if execution.ID != source.ExecutionID {
			continue
		}
		if source.ExpectedExecutionRevision != nil &&
			execution.Revision != *source.ExpectedExecutionRevision {
			return errors.New("result source execution revision mismatch")
		}
		if !execution.State.Terminal() {
			return errors.New("result source execution is not terminal")
		}
		return nil
	}
	return errors.New("result source execution is unavailable")
}

func workflowTurnProvenance(
	session workflowsessionRuntime.Session,
	turnID basesession.TurnID,
) []WorkflowTurnProvenance {
	output := make([]WorkflowTurnProvenance, 0)
	for _, execution := range session.Executions {
		for _, item := range execution.WorkItems {
			if item.Input.BaseTurn == nil {
				continue
			}

			current := item.Input.BaseTurn.Reference != nil &&
				item.Input.BaseTurn.Reference.TurnID == turnID
			attemptIDs := make([]workflowsessionRuntime.AttemptID, 0)
			for _, attempt := range execution.Attempts {
				if attempt.WorkItemID == item.ID &&
					attempt.BaseTurnID == turnID {
					attemptIDs = append(attemptIDs, attempt.ID)
				}
			}
			if !current && len(attemptIDs) == 0 {
				continue
			}

			output = append(output, WorkflowTurnProvenance{
				ExecutionID:      execution.ID,
				WorkItemID:       item.ID,
				FrameID:          item.FrameID,
				AttemptIDs:       attemptIDs,
				CurrentReference: current,
			})
		}
	}
	return output
}

func (m SessionCommandMeta) baseMeta(
	id basesession.CommandID,
) basesession.CommandMeta {
	return basesession.CommandMeta{
		ID:                      id,
		ExpectedSessionRevision: m.ExpectedBaseRevision,
		ExpectedTurnRevision:    m.ExpectedTurnRevision,
	}
}

func (m SessionCommandMeta) workflowMeta(
	id basesession.CommandID,
) workflowsessionRuntime.CommandMeta {
	return workflowsessionRuntime.CommandMeta{
		ID:                        id,
		ExpectedSessionRevision:   m.ExpectedWorkflowRevision,
		ExpectedExecutionRevision: m.ExpectedExecutionRevision,
		ExpectedBindingGeneration: m.ExpectedBindingGeneration,
	}
}

func (s *SessionService) requestedSelection(
	ctx context.Context,
	value *WorkflowSelectionRequest,
) (WorkflowSelectionRequest, error) {
	if value == nil {
		selection, err := s.resolveDefaultWorkflow(ctx)
		if err != nil {
			return WorkflowSelectionRequest{}, err
		}
		value = &WorkflowSelectionRequest{
			Workflow: selection,
		}
	}
	if err := value.Validate(); err != nil {
		return WorkflowSelectionRequest{}, err
	}

	return WorkflowSelectionRequest{
		Workflow: value.Workflow,
		Bindings: value.Bindings,
	}, nil
}

func (s *SessionService) resolveDefaultWorkflow(
	ctx context.Context,
) (basesession.ArtifactSelection, error) {
	if s.config.DefaultWorkflowResolver != nil {
		selection, err := s.config.DefaultWorkflowResolver.
			ResolveDefaultWorkflow(ctx)
		if err != nil {
			return basesession.ArtifactSelection{}, err
		}
		if selection == nil {
			return basesession.ArtifactSelection{}, errors.New(
				"workflow selection is required because no default Workflow is available",
			)
		}
		if err := basesession.ValidateArtifactSelection(*selection); err != nil {
			return basesession.ArtifactSelection{}, err
		}
		return *selection, nil
	}
	if s.config.DefaultWorkflow.RootID == "" ||
		s.config.DefaultWorkflow.ArtifactID == "" {
		return basesession.ArtifactSelection{}, errors.New(
			"workflow selection is required because no default Workflow is configured",
		)
	}
	return s.currentDefaultWorkflowSelection(
		ctx,
		s.config.DefaultWorkflow,
	), nil
}

func mergeSubmissionDestinationOverrides(
	preferences []workflowsessionRuntime.WorkflowDestinationOverride,
	request []workflowsessionRuntime.WorkflowDestinationOverride,
) []workflowsessionRuntime.WorkflowDestinationOverride {
	if len(preferences) == 0 {
		return request
	}
	if len(request) == 0 {
		return preferences
	}

	output := append(
		[]workflowsessionRuntime.WorkflowDestinationOverride(nil),
		preferences...,
	)
	index := make(map[string]int, len(output))
	for position, override := range output {
		index[submissionDestinationOverrideKey(override)] = position
	}
	for _, override := range request {
		key := submissionDestinationOverrideKey(override)
		if position, found := index[key]; found {
			output[position] = override
			continue
		}
		index[key] = len(output)
		output = append(output, override)
	}
	return output
}

func submissionDestinationOverrideKey(
	value workflowsessionRuntime.WorkflowDestinationOverride,
) string {
	return string(value.Destination.Kind) + "\x00" +
		value.Destination.CallPath + "\x00" +
		value.Destination.BindingKey
}

func preparationRejectedReceipt(
	meta SessionCommandMeta,
	sessionID basesession.SessionID,
	owner SessionCommandRejectionOwner,
	cause error,
) *SessionCommandReceipt {
	message := "WorkflowSession preparation was rejected."
	if cause != nil {
		message = cause.Error()
	}
	output := &SessionCommandReceipt{
		CommandID: meta.ID,
		SessionID: sessionID,
		Rejection: sessionCommandRejection(owner, message),
	}
	var failure *basesession.OperationPreparationFailureError
	if errors.As(cause, &failure) && failure != nil {
		output.PreparationFailure = &SessionPreparationFailure{
			Code:       failure.Code,
			Message:    failure.Error(),
			Resolution: failure.Summary,
		}
	}
	return output
}

func (s *SessionService) receipt(
	ctx context.Context,
	sessionID basesession.SessionID,
	base *basesession.CommandReceipt,
	workflow *workflowsessionRuntime.CommandReceipt,
) *SessionCommandReceipt {
	output := &SessionCommandReceipt{SessionID: sessionID}
	if base != nil {
		if current, err := s.base.GetCommandReceipt(ctx, base.CommandID); err == nil {
			base = current
		}
	}
	if workflow != nil {
		if current, err := s.workflow.GetCommandReceipt(
			ctx,
			sessionID,
			workflow.CommandID,
		); err == nil {
			workflow = current
		}
	}
	if base != nil {
		output.CommandID = base.CommandID
		output.Accepted = base.Accepted
		output.Committed = base.Committed
		output.DerivedIndexPending = base.DerivedIndexPending
		output.Duplicate = base.Duplicate
		output.BaseRevision = base.SessionRevision
		output.TurnID = base.TurnID
		output.TurnRevision = base.TurnRevision
		output.MessageIDs = base.MessageIDs
		output.OperationIDs = base.OperationIDs
		output.ToolCallIDs = base.ToolCallIDs
		output.AlreadyActiveToolCallIDs = base.AlreadyActiveToolCallIDs
		output.WaitIDs = base.WaitIDs
		output.Message = base.Message
		if base.PreparationFailure != nil {
			output.PreparationFailure = &SessionPreparationFailure{
				Code:       base.PreparationFailure.Code,
				Message:    base.PreparationFailure.Message,
				Resolution: base.PreparationFailure.Resolution,
			}
		}
		if !base.Accepted {
			output.Rejection = sessionCommandRejection(
				SessionCommandRejectionOwnerBase,
				base.Message,
			)
		}
	}
	if workflow != nil {
		output.CommandID = workflow.CommandID
		output.Accepted = workflow.Accepted
		if base == nil {
			output.Committed = workflow.Committed
		} else {
			output.Committed = base.Committed && workflow.Committed
		}
		output.DerivedIndexPending =
			output.DerivedIndexPending || workflow.DerivedIndexPending
		output.Duplicate = workflow.Duplicate
		output.Pending = workflow.Pending
		output.WorkflowRevision = workflow.SessionRevision
		output.ExecutionID = workflow.ExecutionID
		output.ExecutionRevision = workflow.ExecutionRevision
		output.ActivityIDs = workflow.ActivityIDs
		output.WorkItemIDs = workflow.WorkItemIDs
		output.WaitIDs = workflow.WaitIDs
		output.TriggerIDs = workflow.TriggerIDs
		output.AppInstanceIDs = workflow.AppInstanceIDs
		if len(output.MessageIDs) == 0 {
			output.MessageIDs = workflow.MessageIDs
		} else {
			output.MessageIDs = append(
				output.MessageIDs,
				workflow.MessageIDs...,
			)
		}
		if workflow.Message != "" {
			output.Message = workflow.Message
		}
		if !workflow.Accepted {
			output.Rejection = sessionCommandRejection(
				SessionCommandRejectionOwnerWorkflow,
				workflow.Message,
			)
		}
	}
	if session, err := s.base.GetSession(ctx, sessionID); err == nil {
		output.BaseRevision = session.Revision
	}
	if session, err := s.workflow.GetSession(ctx, sessionID); err == nil {
		output.WorkflowRevision = session.WorkflowRevision
		output.WorkflowEventSequence = session.WorkflowEventSequence
		if output.ExecutionID != "" {
			for _, execution := range session.Executions {
				if execution.ID == output.ExecutionID {
					output.ExecutionRevision = execution.Revision
					break
				}
			}
		}
	}
	return output
}

func sessionReceiptFromWorkflowCommand(
	receipt *workflowsessionRuntime.CommandReceipt,
) *SessionCommandReceipt {
	if receipt == nil {
		return nil
	}
	output := &SessionCommandReceipt{
		CommandID:           receipt.CommandID,
		Accepted:            receipt.Accepted,
		Committed:           receipt.Committed,
		DerivedIndexPending: receipt.DerivedIndexPending,
		Duplicate:           receipt.Duplicate,
		Pending:             receipt.Pending,
		SessionID:           receipt.SessionID,
		WorkflowRevision:    receipt.SessionRevision,
		ExecutionID:         receipt.ExecutionID,
		ExecutionRevision:   receipt.ExecutionRevision,
		ActivityIDs:         append([]workflowsessionRuntime.ActivityID(nil), receipt.ActivityIDs...),
		WorkItemIDs:         append([]workflowsessionRuntime.WorkItemID(nil), receipt.WorkItemIDs...),
		MessageIDs:          append([]basesession.MessageID(nil), receipt.MessageIDs...),
		WaitIDs:             append([]basesession.WaitID(nil), receipt.WaitIDs...),
		TriggerIDs:          append([]workflowsessionRuntime.TriggerID(nil), receipt.TriggerIDs...),
		AppInstanceIDs:      append([]basesession.AppInstanceID(nil), receipt.AppInstanceIDs...),
		Message:             receipt.Message,
	}
	if !receipt.Accepted {
		output.Rejection = sessionCommandRejection(
			SessionCommandRejectionOwnerWorkflow,
			receipt.Message,
		)
	}
	return output
}

func sessionCommandRejection(
	owner SessionCommandRejectionOwner,
	message string,
) *SessionCommandRejection {
	if message == "" {
		message = "WorkflowSession rejected the command."
	}
	return &SessionCommandRejection{
		Code:    SessionCommandRejectionCodeRejected,
		Owner:   owner,
		Message: message,
	}
}

type sessionCommandCommitStatus interface {
	CheckpointCommitted() bool
}

type sessionCommandDerivedIndexStatus interface {
	DerivedIndexPending() bool
}

func sessionCommandWasCommitted(err error) bool {
	if err == nil {
		return true
	}
	var status sessionCommandCommitStatus
	return errors.As(err, &status) && status.CheckpointCommitted()
}

func sessionCommandDerivedIndexPending(err error) bool {
	var status sessionCommandDerivedIndexStatus
	return errors.As(err, &status) && status.DerivedIndexPending()
}

func (s *SessionService) baseCommandResult(
	ctx context.Context,
	receipt *basesession.CommandReceipt,
	commandErr error,
) (*basesession.CommandReceipt, error) {
	if receipt == nil || !receipt.Accepted {
		return receipt, commandErr
	}
	if !sessionCommandWasCommitted(commandErr) {
		return receipt, commandErr
	}

	current, readErr := s.base.GetCommandReceipt(ctx, receipt.CommandID)
	if readErr == nil && current != nil {
		current.Duplicate = receipt.Duplicate
		return current, nil
	}
	if commandErr != nil {
		receipt.Committed = true
		receipt.DerivedIndexPending = sessionCommandDerivedIndexPending(
			commandErr,
		)
	}
	return receipt, nil
}

func (s *SessionService) workflowCommandResult(
	ctx context.Context,
	sessionID basesession.SessionID,
	receipt *workflowsessionRuntime.CommandReceipt,
	commandErr error,
) (*workflowsessionRuntime.CommandReceipt, error) {
	if receipt == nil || !receipt.Accepted {
		return receipt, commandErr
	}
	if !sessionCommandWasCommitted(commandErr) {
		return receipt, commandErr
	}

	current, readErr := s.workflow.GetCommandReceipt(
		ctx,
		sessionID,
		receipt.CommandID,
	)
	if readErr == nil && current != nil {
		current.Duplicate = receipt.Duplicate
		return current, nil
	}
	if commandErr != nil {
		receipt.Committed = true
		receipt.DerivedIndexPending = sessionCommandDerivedIndexPending(
			commandErr,
		)
	}
	return receipt, nil
}

func receiptFromBase(
	receipt *basesession.CommandReceipt,
) *SessionCommandReceipt {
	if receipt == nil {
		return nil
	}
	output := &SessionCommandReceipt{
		CommandID:                receipt.CommandID,
		Accepted:                 receipt.Accepted,
		Committed:                receipt.Committed,
		DerivedIndexPending:      receipt.DerivedIndexPending,
		Duplicate:                receipt.Duplicate,
		SessionID:                receipt.SessionID,
		Pending:                  false,
		BaseRevision:             receipt.SessionRevision,
		TurnID:                   receipt.TurnID,
		TurnRevision:             receipt.TurnRevision,
		MessageIDs:               receipt.MessageIDs,
		OperationIDs:             receipt.OperationIDs,
		ToolCallIDs:              receipt.ToolCallIDs,
		AlreadyActiveToolCallIDs: receipt.AlreadyActiveToolCallIDs,
		WaitIDs:                  receipt.WaitIDs,
		Message:                  receipt.Message,
		TriggerIDs:               nil,
	}
	if receipt.PreparationFailure != nil {
		output.PreparationFailure = &SessionPreparationFailure{
			Code:       receipt.PreparationFailure.Code,
			Message:    receipt.PreparationFailure.Message,
			Resolution: receipt.PreparationFailure.Resolution,
		}
	}
	if !receipt.Accepted {
		output.Rejection = sessionCommandRejection(
			SessionCommandRejectionOwnerBase,
			receipt.Message,
		)
	}
	return output
}

func derivedCommandID(
	parent basesession.CommandID,
	operation string,
) basesession.CommandID {
	return basesession.CommandID(
		"workflow-session:" + operation + ":" + string(parent),
	)
}
