package workflowsession

import (
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
)

var (
	ErrRuntimeClosed          = errors.New("session runtime is closed")
	ErrSessionNotFound        = errors.New("session not found")
	ErrExecutionNotFound      = errors.New("execution not found")
	ErrCommandConflict        = errors.New("command id was reused with another payload")
	ErrCommandInProgress      = errors.New("command id is already being processed")
	ErrCommandReceiptNotFound = errors.New(
		"workflow command receipt is unavailable",
	)
)

const (
	mcpApprovalRuleAllow    = "allow"
	mcpApprovalRuleAsk      = "ask"
	mcpApprovalRuleDeny     = "deny"
	mcpExecutionModeAuto    = "auto"
	mcpExecutionModeManual  = "manual"
	artifactPinKeySeparator = "\x00"
)

func validateID(subject, value string) error {
	if strings.TrimSpace(value) == "" || strings.TrimSpace(value) != value ||
		!utf8.ValidString(value) || strings.ContainsRune(value, 0) {
		return fmt.Errorf("invalid %s", subject)
	}
	return nil
}

func (s WorkflowSelection) Validate() error {
	if err := basesession.ValidateArtifactSelection(s.Workflow); err != nil {
		return err
	}
	if s.Generation == 0 || s.UpdatedAt.IsZero() {
		return errors.New(
			"workflow selection generation or update time is invalid",
		)
	}
	return validateWorkflowBindingSelections(s.Bindings)
}

func (o WorkflowExecutionOrigin) Validate() error {
	if err := basesession.ValidateArtifactPin(o.Workflow); err != nil {
		return err
	}
	if o.BindingGeneration == 0 {
		return errors.New(
			"workflow execution origin binding generation is invalid",
		)
	}
	if err := validateWorkflowBindingSelections(o.Bindings); err != nil {
		return err
	}
	for name, pin := range o.BindingPins {
		if err := validateID("workflow binding pin name", name); err != nil {
			return err
		}
		if err := validatePin(pin); err != nil {
			return err
		}
	}
	if o.BindingsCaptured {
		if len(o.Bindings) != len(o.BindingPins) {
			return errors.New(
				"captured workflow bindings differ from their captured pins",
			)
		}
		for name, selection := range o.Bindings {
			pin, found := o.BindingPins[name]
			if !found || selection != pin.Selection() {
				return errors.New(
					"captured workflow binding differs from its captured pin",
				)
			}
		}
	}
	if o.Foreground && o.InputMessageID != "" {
		if err := basesession.ValidateID(
			"foreground execution input message ID",
			string(o.InputMessageID),
		); err != nil {
			return err
		}
	}
	if !o.Foreground && o.InputMessageID != "" {
		return errors.New(
			"non-foreground workflow execution has an input message identity",
		)
	}
	if o.ReplacesMessageID != "" {
		if err := basesession.ValidateID(
			"workflow execution replacement message ID",
			string(o.ReplacesMessageID),
		); err != nil {
			return err
		}
		if !o.Foreground {
			return errors.New(
				"non-foreground workflow execution replaces a conversation message",
			)
		}
	}

	if o.Invocation != nil {
		if err := o.Invocation.Validate(); err != nil {
			return err
		}
	}
	if o.Display != nil {
		if err := o.Display.Validate(); err != nil {
			return err
		}
	}
	return nil
}

func (v WorkflowDestinationPreferenceSet) Validate() error {
	if err := basesession.ValidateArtifactSelection(v.Workflow); err != nil {
		return err
	}
	if v.UpdatedAt.IsZero() {
		return errors.New("workflow destination preference update time is required")
	}
	seen := make(map[string]struct{}, len(v.Overrides))
	for _, override := range v.Overrides {
		if err := override.Validate(); err != nil {
			return err
		}
		key := string(override.Destination.Kind) + "\x00" +
			override.Destination.CallPath + "\x00" +
			override.Destination.BindingKey
		if _, duplicate := seen[key]; duplicate {
			return errors.New("workflow destination preference is duplicated")
		}
		seen[key] = struct{}{}
	}
	return nil
}

func (s Session) Validate() error {
	if err := s.Session.Validate(); err != nil {
		return err
	}
	if s.Revision == 0 ||
		s.CreatedAt.IsZero() ||
		s.UpdatedAt.IsZero() {
		return errors.New("base session revision and timestamps are required")
	}
	if s.WorkflowRevision != 0 && s.WorkflowUpdatedAt.IsZero() {
		return errors.New("workflow update timestamp is required")
	}
	if s.WorkflowInitialized && s.WorkflowSelection == nil {
		return errors.New("initialized session has no selected Workflow")
	}
	if s.WorkflowInitialized && s.WorkflowInitialization != nil {
		return errors.New(
			"initialized session retains a workflow initialization obligation",
		)
	}
	if s.WorkflowInitialization != nil {
		if err := s.WorkflowInitialization.Validate(); err != nil {
			return err
		}
	}
	if s.WorkflowSelection != nil {
		if err := s.WorkflowSelection.Validate(); err != nil {
			return err
		}
	}
	if s.Closing != nil {
		if err := s.Closing.Validate(); err != nil {
			return err
		}
	}

	preferences := make(map[string]struct{}, len(s.DestinationPreferences))
	for _, preference := range s.DestinationPreferences {
		if err := preference.Validate(); err != nil {
			return err
		}
		key := preference.Workflow.CanonicalKey()
		if _, duplicate := preferences[key]; duplicate {
			return errors.New("workflow destination preference set is duplicated")
		}
		preferences[key] = struct{}{}
	}

	activityIDs := make(map[ActivityID]struct{}, len(s.Timeline))
	for index, activity := range s.Timeline {
		if err := activity.Validate(); err != nil {
			return fmt.Errorf("timeline activity %d: %w", index, err)
		}
		if _, duplicate := activityIDs[activity.ID]; duplicate {
			return fmt.Errorf("duplicate activity %q", activity.ID)
		}
		activityIDs[activity.ID] = struct{}{}
	}

	executionIDs := make(map[ExecutionID]struct{}, len(s.Executions))
	for index, execution := range s.Executions {
		if err := execution.Validate(s.ID); err != nil {
			return fmt.Errorf("execution %d: %w", index, err)
		}
		if _, duplicate := executionIDs[execution.ID]; duplicate {
			return fmt.Errorf("duplicate execution %q", execution.ID)
		}
		executionIDs[execution.ID] = struct{}{}
	}

	submissionIDs := make(map[basesession.CommandID]struct{}, len(s.Submissions))
	var activeSubmission *SessionSubmission
	for index := range s.Submissions {
		submission := &s.Submissions[index]
		if err := submission.Validate(s.ID); err != nil {
			return fmt.Errorf("submission %d: %w", index, err)
		}
		if _, duplicate := submissionIDs[submission.CommandID]; duplicate {
			return fmt.Errorf(
				"duplicate session submission command %q",
				submission.CommandID,
			)
		}
		submissionIDs[submission.CommandID] = struct{}{}
		if submission.State.Terminal() || !submission.Origin.Foreground {
			continue
		}
		if activeSubmission != nil {
			return errors.New(
				"session has more than one active foreground submission",
			)
		}
		activeSubmission = submission
	}

	publications := make(map[basesession.CommandID]struct{}, len(s.Publications))
	for index, publication := range s.Publications {
		if err := publication.Validate(); err != nil {
			return fmt.Errorf("publication %d: %w", index, err)
		}
		if _, duplicate := publications[publication.CommandID]; duplicate {
			return errors.New("workflow publication command is duplicated")
		}
		publications[publication.CommandID] = struct{}{}
	}

	activeForeground := ExecutionID("")
	for _, execution := range s.Executions {
		if execution.State.Terminal() ||
			execution.Origin == nil ||
			!execution.Origin.Foreground {
			continue
		}
		if activeForeground != "" {
			return errors.New("session has more than one active foreground execution")
		}
		activeForeground = execution.ID
	}
	if s.ForegroundExecutionID != activeForeground {
		return errors.New(
			"session foreground execution differs from active execution state",
		)
	}
	if activeSubmission == nil {
		if s.ForegroundSubmissionID != "" {
			return errors.New(
				"session foreground submission differs from active submission state",
			)
		}
	} else if s.ForegroundSubmissionID != activeSubmission.CommandID {
		return errors.New(
			"session foreground submission differs from active submission state",
		)
	}
	if activeSubmission != nil &&
		activeForeground != "" &&
		!foregroundSubmissionMayOverlapExecution(
			*activeSubmission,
			activeForeground,
		) {
		return errors.New(
			"session has active foreground execution and unstarted foreground submission",
		)
	}

	baseTurns := make(map[basesession.TurnID]basesession.Turn, len(s.Turns))
	for _, turn := range s.Turns {
		baseTurns[turn.ID] = turn
	}
	for _, execution := range s.Executions {
		if err := validateBaseTurnReferences(execution, baseTurns); err != nil {
			return err
		}
	}
	for _, execution := range s.Executions {
		for _, forward := range execution.ChannelForwards {
			if _, found := executionIDs[forward.TargetExecutionID]; !found {
				return fmt.Errorf(
					"execution %q channel forward has an unavailable target execution",
					execution.ID,
				)
			}
		}
	}

	if err := validateTriggerRegistrations(s, executionIDs); err != nil {
		return err
	}

	for _, execution := range s.Executions {
		if execution.RootExecutionID != "" {
			if _, found := executionIDs[execution.RootExecutionID]; !found {
				return fmt.Errorf("execution %q has an unavailable root execution", execution.ID)
			}
		}
		if execution.ParentExecutionID != "" {
			if _, found := executionIDs[execution.ParentExecutionID]; !found {
				return fmt.Errorf("execution %q has an unavailable parent execution", execution.ID)
			}
		}
		for _, childID := range execution.ChildExecutionIDs {
			if _, found := executionIDs[childID]; !found {
				return fmt.Errorf("execution %q has an unavailable child execution", execution.ID)
			}
		}
	}

	for _, ownership := range s.ConversationOwnership {
		if err := validateID("conversation id", ownership.ConversationID); err != nil {
			return err
		}
		if ownership.Owner.ExecutionID != "" {
			if _, found := executionIDs[ownership.Owner.ExecutionID]; !found {
				return fmt.Errorf(
					"conversation %q has an unavailable owner execution",
					ownership.ConversationID,
				)
			}
		}
		if ownership.Owner.Agent != nil {
			if err := validatePin(*ownership.Owner.Agent); err != nil {
				return err
			}
		}
	}

	commands := make(map[basesession.CommandID]struct{}, len(s.WorkflowCommands))
	for _, command := range s.WorkflowCommands {
		if err := validateID("command id", string(command.ID)); err != nil {
			return err
		}
		if command.Fingerprint == "" || command.RecordedAt.IsZero() {
			return errors.New("invalid durable workflow command record")
		}
		if _, duplicate := commands[command.ID]; duplicate {
			return fmt.Errorf("duplicate workflow command record %q", command.ID)
		}
		commands[command.ID] = struct{}{}
	}
	return nil
}

// A foreground submission becomes Starting after its input is durably
// admitted. Its matching execution is then created before the submission is
// marked Started. This is one durable handoff, not competing foreground work.
func foregroundSubmissionMayOverlapExecution(
	submission SessionSubmission,
	executionID ExecutionID,
) bool {
	return submission.State == SessionSubmissionStateStarting &&
		submission.ExecutionID != "" &&
		submission.ExecutionID == executionID
}

func validatePin(value basesession.ArtifactPin) error {
	if err := validateID("artifact root id", value.RootID); err != nil {
		return err
	}
	if err := validateID("artifact id", value.ArtifactID); err != nil {
		return err
	}
	if value.Revision == 0 || strings.TrimSpace(value.Digest) == "" {
		return errors.New("artifact pin revision and digest are required")
	}
	return nil
}

func (a Activity) Validate() error {
	if err := validateID("activity id", string(a.ID)); err != nil {
		return err
	}
	if a.CreatedAt.IsZero() {
		return errors.New("activity timestamp is required")
	}
	switch a.Visibility {
	case ActivityVisibilityUser, ActivityVisibilityAudit, ActivityVisibilityBoth:
	default:
		return fmt.Errorf("unsupported activity visibility %q", a.Visibility)
	}

	present := 0
	if a.Action != nil {
		present++
	}
	if a.Workflow != nil {
		present++
	}
	if a.Wait != nil {
		present++
	}
	if present != 1 {
		return errors.New("activity must have exactly one typed payload")
	}

	switch a.Kind {
	case ActivityKindAction:
		if a.Action == nil || !a.Action.Output.Valid() {
			return errors.New("invalid action activity")
		}
	case ActivityKindWorkflow:
		if a.Workflow == nil || !a.Workflow.Output.Valid() {
			return errors.New("invalid workflow activity")
		}
		switch a.Workflow.Phase {
		case WorkflowActivityPhaseStarted,
			WorkflowActivityPhaseSignal,
			WorkflowActivityPhaseTriggered,
			WorkflowActivityPhaseTriggerSignal:
		default:
			return fmt.Errorf("unsupported workflow activity phase %q", a.Workflow.Phase)
		}
	case ActivityKindWait:
		if a.Wait == nil || a.Wait.WaitID == "" {
			return errors.New("invalid wait activity")
		}
	default:
		return fmt.Errorf("unsupported activity kind %q", a.Kind)
	}
	return nil
}

func (e Execution) Validate(sessionID basesession.SessionID) error {
	if err := validateID("execution id", string(e.ID)); err != nil {
		return err
	}
	if e.SessionID != sessionID || e.Revision == 0 || e.CreatedAt.IsZero() || e.UpdatedAt.IsZero() {
		return errors.New("invalid execution identity, revision, or timestamps")
	}
	if e.Origin != nil {
		if err := e.Origin.Validate(); err != nil {
			return err
		}
	}
	if e.ReplacementMessageID != "" {
		if err := basesession.ValidateID(
			"execution replacement message ID",
			string(e.ReplacementMessageID),
		); err != nil {
			return err
		}
	}
	switch e.State {
	case ExecutionStateQueued, ExecutionStateRunning, ExecutionStateWaiting, ExecutionStatePaused,
		ExecutionStateCancelling, ExecutionStateCompleted, ExecutionStateFailed, ExecutionStateCancelled:
	default:
		return fmt.Errorf("unsupported execution state %q", e.State)
	}

	switch e.Lifetime {
	case "", ExecutionChildLifetimeRoot, ExecutionChildLifetimeIndependent:
	default:
		return fmt.Errorf("unsupported execution lifetime %q", e.Lifetime)
	}
	if e.RootExecutionID != "" {
		if err := validateID("execution root id", string(e.RootExecutionID)); err != nil {
			return err
		}
	}
	if e.ParentExecutionID != "" {
		if err := validateID("execution parent id", string(e.ParentExecutionID)); err != nil {
			return err
		}
	}
	if e.ParentFrameID != "" {
		if err := validateID("execution parent frame id", string(e.ParentFrameID)); err != nil {
			return err
		}
	}
	if err := e.ChildBudget.Validate(); err != nil {
		return err
	}
	if e.Deadline != nil && e.Deadline.IsZero() {
		return errors.New("execution deadline is invalid")
	}
	if err := e.Budget.Validate(); err != nil {
		return err
	}
	if err := e.Usage.Validate(); err != nil {
		return err
	}
	if err := e.Cleanup.Validate(); err != nil {
		return err
	}
	if e.Trigger != nil {
		if err := e.Trigger.Validate(); err != nil {
			return err
		}
	}

	frames := make(map[ProgramFrameID]struct{}, len(e.ProgramFrames))
	for _, frame := range e.ProgramFrames {
		if err := frame.Validate(); err != nil {
			return err
		}
		if _, duplicate := frames[frame.ID]; duplicate {
			return fmt.Errorf("duplicate frame %q", frame.ID)
		}
		frames[frame.ID] = struct{}{}
	}
	items := make(map[WorkItemID]struct{}, len(e.WorkItems))
	for _, item := range e.WorkItems {
		if _, found := frames[item.FrameID]; !found {
			return fmt.Errorf("work item %q has no frame", item.ID)
		}
		if err := item.Validate(); err != nil {
			return err
		}
		if _, duplicate := items[item.ID]; duplicate {
			return fmt.Errorf("duplicate work item %q", item.ID)
		}
		items[item.ID] = struct{}{}
	}
	attempts := make(map[AttemptID]struct{}, len(e.Attempts))
	for _, attempt := range e.Attempts {
		if _, found := items[attempt.WorkItemID]; !found {
			return fmt.Errorf("attempt %q has no work item", attempt.ID)
		}
		if err := attempt.Validate(); err != nil {
			return err
		}
		if _, duplicate := attempts[attempt.ID]; duplicate {
			return fmt.Errorf("duplicate attempt %q", attempt.ID)
		}
		attempts[attempt.ID] = struct{}{}
	}
	waits := make(map[basesession.WaitID]struct{}, len(e.Waits))
	for _, wait := range e.Waits {
		if _, found := items[wait.WorkItemID]; !found &&
			wait.WorkItemID != recoveryReviewWorkItemID {
			return fmt.Errorf("wait %q has no work item", wait.ID)
		}
		if err := wait.Validate(); err != nil {
			return err
		}
		if _, duplicate := waits[wait.ID]; duplicate {
			return fmt.Errorf("duplicate wait %q", wait.ID)
		}
		waits[wait.ID] = struct{}{}
	}

	effects := make(map[EffectRecordID]struct{}, len(e.Effects))
	for _, effect := range e.Effects {
		if err := effect.Validate(); err != nil {
			return err
		}
		if _, duplicate := effects[effect.ID]; duplicate {
			return errors.New("effect record is duplicated")
		}
		effects[effect.ID] = struct{}{}
		if _, found := items[effect.OriginalWorkItemID]; !found {
			return errors.New("effect record original work item is unavailable")
		}
	}

	signals := make(map[string]struct{}, len(e.Signals))
	for _, signal := range e.Signals {
		if err := signal.Validate(); err != nil {
			return err
		}
		identity := signal.Source + artifactPinKeySeparator + signal.ID
		if _, duplicate := signals[identity]; duplicate {
			return fmt.Errorf(
				"duplicate execution signal source and identity %q",
				identity,
			)
		}
		signals[identity] = struct{}{}
	}

	forwards := make(map[string]struct{}, len(e.ChannelForwards))
	for _, forward := range e.ChannelForwards {
		if err := forward.Validate(); err != nil {
			return err
		}
		key := string(forward.TargetExecutionID) + artifactPinKeySeparator +
			forward.SourceChannel + artifactPinKeySeparator +
			forward.TargetChannel + artifactPinKeySeparator +
			forward.PortName
		if _, duplicate := forwards[key]; duplicate {
			return errors.New("channel forward is duplicated")
		}
		forwards[key] = struct{}{}
	}

	channels := make(map[string]struct{}, len(e.Channels))
	for _, channel := range e.Channels {
		if err := channel.Validate(); err != nil {
			return err
		}
		if _, duplicate := channels[channel.Name]; duplicate {
			return fmt.Errorf("duplicate channel %q", channel.Name)
		}
		channels[channel.Name] = struct{}{}
	}
	for _, receipt := range e.EmitReceipts {
		if err := receipt.Validate(); err != nil {
			return err
		}
	}
	return nil
}

func (p ProgramFrame) Validate() error {
	if err := validateID("program frame id", string(p.ID)); err != nil {
		return err
	}
	if p.Program.InterpreterID == "" || p.Program.InterpreterVersion == 0 {
		return errors.New("program frame interpreter is required")
	}
	if !p.Program.Payload.Valid() || !p.State.Data.Valid() || p.State.Type == "" || p.State.Version == 0 {
		return errors.New("program frame payload or state is invalid")
	}
	if p.Program.Artifact != nil {
		if err := validatePin(*p.Program.Artifact); err != nil {
			return err
		}
	}
	if p.CreatedAt.IsZero() || p.UpdatedAt.IsZero() {
		return errors.New("program frame timestamps are required")
	}
	if p.Depth < 0 {
		return errors.New("program frame depth is invalid")
	}
	if p.Budget != nil {
		if err := p.Budget.Validate(); err != nil {
			return err
		}
	}
	if err := p.Usage.Validate(); err != nil {
		return err
	}
	if p.Evaluation != nil {
		if err := p.Evaluation.Validate(); err != nil {
			return err
		}
	}
	if err := p.PortDelivery.Validate(); err != nil {
		return err
	}
	if err := validateUniquePortPlans(p.Ports); err != nil {
		return err
	}
	if err := validateUniquePortInputs(p.PortInputs); err != nil {
		return err
	}
	if p.Receipt != nil {
		if err := p.Receipt.Validate(); err != nil {
			return err
		}
	}
	for _, executionID := range p.ChildExecutionIDs {
		if err := validateID("program frame child execution id", string(executionID)); err != nil {
			return err
		}
	}
	if p.Fork != nil {
		if err := p.Fork.Validate(); err != nil {
			return err
		}
	}
	seenJoins := make(map[WorkItemID]struct{}, len(p.Joins))
	for _, join := range p.Joins {
		if err := join.Validate(); err != nil {
			return err
		}
		if _, duplicate := seenJoins[join.WorkItemID]; duplicate {
			return errors.New("program frame join work item is duplicated")
		}
		seenJoins[join.WorkItemID] = struct{}{}
	}
	return nil
}

func (b ForkBoundary) Validate() error {
	if err := validateID("fork work item id", string(b.WorkItemID)); err != nil {
		return err
	}
	if len(b.Frames) == 0 {
		return errors.New("fork boundary has no child frames")
	}
	seenFrames := make(map[ProgramFrameID]struct{}, len(b.Frames))
	for _, frame := range b.Frames {
		if err := validateDeferredFrameIntent(frame); err != nil {
			return err
		}
		if _, duplicate := seenFrames[frame.ID]; duplicate {
			return errors.New("fork boundary child frame is duplicated")
		}
		seenFrames[frame.ID] = struct{}{}
	}
	return nil
}

func (b JoinBoundary) Validate() error {
	if err := validateID("join work item id", string(b.WorkItemID)); err != nil {
		return err
	}
	return validateID("join child program frame id", string(b.ChildFrameID))
}

func validateDeferredFrameIntent(value ProgramFrameIntent) error {
	if err := validateID("deferred program frame id", string(value.ID)); err != nil {
		return err
	}
	if value.ExecutionID != "" {
		if err := validateID("deferred execution id", string(value.ExecutionID)); err != nil {
			return err
		}
	}
	if value.Program.InterpreterID == "" ||
		value.Program.InterpreterVersion == 0 ||
		!value.Program.Payload.Valid() {
		return errors.New("deferred program frame program is invalid")
	}
	if value.Budget != nil {
		if err := value.Budget.Validate(); err != nil {
			return err
		}
	}
	if err := value.PortDelivery.Validate(); err != nil {
		return err
	}
	if err := value.PortBoundary.Validate(); err != nil {
		return err
	}
	if value.Evaluation != nil {
		if err := value.Evaluation.Validate(); err != nil {
			return err
		}
	}
	if value.PortBoundary == ProgramFramePortBoundaryPublishedWorkflow &&
		value.Program.InterpreterID != WorkflowInterpreterID {
		return errors.New("published workflow port boundary requires a workflow program")
	}
	for _, claim := range value.Claims {
		if err := claim.Validate(); err != nil {
			return err
		}
	}
	return nil
}

func (w WorkItem) Validate() error {
	if err := validateID("work item id", string(w.ID)); err != nil {
		return err
	}
	if err := validateID("work item frame id", string(w.FrameID)); err != nil {
		return err
	}
	if w.CreatedAt.IsZero() || w.UpdatedAt.IsZero() {
		return errors.New("work item timestamps are required")
	}
	if w.Deadline != nil && w.Deadline.IsZero() {
		return errors.New("invalid work item deadline")
	}
	if err := w.Effect.Validate(); err != nil {
		return err
	}
	if w.EffectPlan != nil {
		if err := w.EffectPlan.Validate(); err != nil {
			return err
		}
	}
	if w.Budget != nil {
		if err := w.Budget.Validate(); err != nil {
			return err
		}
	}
	if err := w.Usage.Validate(); err != nil {
		return err
	}
	if w.Evaluation != nil {
		if err := w.Evaluation.Validate(); err != nil {
			return err
		}
	}
	if w.SagaID != "" {
		if err := validateID("work item saga id", w.SagaID); err != nil {
			return err
		}
		if err := w.CompensationPolicy.Validate(); err != nil {
			return err
		}
	}
	if w.RetainClaimsForFrameID != "" {
		if !w.RetainClaimsForFrame {
			return errors.New(
				"work item claim owner frame exists without retained claims",
			)
		}
		if err := validateID(
			"work item retained claim owner frame id",
			string(w.RetainClaimsForFrameID),
		); err != nil {
			return err
		}
	}
	if w.Effect.Kind == EffectKindKeyed &&
		strings.TrimSpace(w.Effect.IdempotencyKey) == "" {
		return errors.New("keyed work item has no idempotency key")
	}
	if err := validateEffectStateForWork(w); err != nil {
		return err
	}
	if w.ResourceWait != nil &&
		w.State != WorkItemStateResourceWaiting {
		return errors.New("non-resource-waiting work item has resource wait state")
	}
	if w.State == WorkItemStateResourceWaiting &&
		w.ResourceWait == nil {
		return errors.New("resource-waiting work item has no resource wait state")
	}
	if w.ResourceWait != nil {
		if err := w.ResourceWait.Validate(); err != nil {
			return err
		}
	}
	switch w.State {
	case WorkItemStateReady,
		WorkItemStateBinding,
		WorkItemStateDispatched,
		WorkItemStateRetryWaiting,
		WorkItemStateReconciling,
		WorkItemStateResourceWaiting,
		WorkItemStateWaiting,
		WorkItemStateCompleted,
		WorkItemStateFailed,
		WorkItemStateUncertain,
		WorkItemStateCancelled,
		WorkItemStateBlocked:
	default:
		return fmt.Errorf("unsupported work item state %q", w.State)
	}
	if w.Retry != nil {
		if err := w.Retry.Validate(); err != nil {
			return err
		}
	}
	if w.RetryState != nil && w.State != WorkItemStateRetryWaiting {
		return errors.New("non-retrying work item has retry state")
	}
	if err := validateUniquePortPlans(w.Ports); err != nil {
		return err
	}
	if err := validateUniquePortInputs(w.PortInputs); err != nil {
		return err
	}
	for _, stream := range w.PortStreams {
		if err := stream.Validate(); err != nil {
			return err
		}
	}
	if err := w.Input.Validate(w.Type); err != nil {
		return err
	}
	if w.Binding != nil {
		if err := w.Binding.Validate(); err != nil {
			return err
		}
	}
	if w.Output != nil {
		if err := w.Output.Validate(w.Type); err != nil {
			return err
		}
	}
	return nil
}

func (e EffectContract) Validate() error {
	switch e.Kind {
	case EffectKindRead,
		EffectKindIdempotent,
		EffectKindKeyed,
		EffectKindNonIdempotent:
	default:
		return fmt.Errorf("unsupported effect kind %q", e.Kind)
	}
	switch e.Kind {
	case EffectKindKeyed:
		if strings.TrimSpace(e.IdempotencyKey) == "" {
			return errors.New("keyed work item has no idempotency key")
		}
		if !e.KeyedNative {
			return errors.New("keyed work item has no target-native keying capability")
		}
	default:
		if e.IdempotencyKey != "" || e.KeyedNative {
			return errors.New("non-keyed work item has keying facts")
		}
	}
	return nil
}

func (e EvaluationBoundary) Validate() error {
	if err := validateID(
		"workflow evaluation declaration path",
		e.DeclarationPath,
	); err != nil {
		return err
	}
	if e.LogicalTime.IsZero() {
		return errors.New("workflow evaluation has no logical time")
	}
	if len(e.Messages) != 0 && !e.Messages.Valid() {
		return errors.New("workflow evaluation messages are invalid")
	}
	return nil
}

func (o WorkflowOperationTargetFacts) Validate() error {
	if err := validateID("reconciliation target name", o.Name); err != nil {
		return err
	}
	switch o.WorkItemType {
	case WorkItemTypeTool:
	case WorkItemTypeChildCall:
	default:
		return errors.New("reconciliation target work item type is invalid")
	}
	if o.Binding != nil {
		return o.Binding.Validate()
	}
	return nil
}

func (o WorkflowOperationFacts) Validate() error {
	if err := validateID(
		"reconciliation original work item ID",
		string(o.WorkItemID),
	); err != nil {
		return err
	}
	if o.AttemptID != "" {
		if err := validateID(
			"reconciliation original attempt ID",
			string(o.AttemptID),
		); err != nil {
			return err
		}
	}
	if !o.Input.Valid() {
		return errors.New("reconciliation operation input is invalid")
	}
	if err := o.Target.Validate(); err != nil {
		return err
	}
	if o.Receipt != nil {
		if err := o.Receipt.Validate(); err != nil {
			return err
		}
	}
	if o.Uncertainty == nil {
		return errors.New("reconciliation operation has no uncertainty")
	}
	return validateReconciliationError(o.Uncertainty)
}

func (w ReconciliationWork) Validate() error {
	if w.OriginalWorkItemID == "" {
		return errors.New("reconciliation work item has no original work item")
	}
	if w.Operation.WorkItemID != w.OriginalWorkItemID {
		return errors.New("reconciliation work item identity differs from operation facts")
	}
	return w.Operation.Validate()
}

func (s ReconciliationSettlement) Validate() error {
	if s.OriginalWorkItemID == "" {
		return errors.New("reconciliation settlement has no original work item")
	}
	if !s.Output.Valid() {
		return errors.New("reconciliation settlement output is invalid")
	}
	if s.Receipt != nil {
		if err := s.Receipt.Validate(); err != nil {
			return err
		}
	}
	if err := validateReconciliationError(s.Error); err != nil {
		return err
	}

	switch s.Decision {
	case ReconciliationDecisionApplied:
		if len(s.Output) == 0 || s.Receipt == nil || s.Error != nil {
			return errors.New("applied reconciliation settlement is incomplete")
		}
	case ReconciliationDecisionNotApplied:
		if len(s.Output) != 0 || s.Receipt != nil {
			return errors.New("not-applied reconciliation settlement has output facts")
		}
	case ReconciliationDecisionUnknown:
		if s.Error == nil {
			return errors.New("unknown reconciliation settlement has no error")
		}
	default:
		return errors.New("reconciliation settlement decision is invalid")
	}
	return nil
}

func validateReconciliationError(value *SanitizedError) error {
	if value == nil {
		return nil
	}
	if strings.TrimSpace(value.Code) == "" ||
		strings.TrimSpace(value.Message) == "" ||
		!value.Details.Valid() {
		return errors.New("reconciliation error is invalid")
	}
	if err := value.Effect.Validate(); err != nil {
		return err
	}
	for index := range value.Causes {
		cause := value.Causes[index]
		if err := validateReconciliationError(&cause); err != nil {
			return err
		}
	}
	return nil
}

func (r ExternalReceipt) Validate() error {
	if strings.TrimSpace(r.System) == "" ||
		strings.TrimSpace(r.Reference) == "" ||
		r.ConfirmedAt.IsZero() {
		return errors.New("external receipt is incomplete")
	}
	return r.EffectState.Validate()
}

func (e WorkflowStepEffect) Validate() error {
	switch e.Kind {
	case EffectKindRead, EffectKindIdempotent, EffectKindNonIdempotent:
		if e.Key != nil {
			return errors.New("non-keyed workflow effect contains a key")
		}
	case EffectKindKeyed:
		if e.Key == nil {
			return errors.New("keyed workflow effect has no key")
		}
		if err := e.Key.Validate(); err != nil {
			return err
		}
	default:
		return fmt.Errorf("unsupported workflow effect kind %q", e.Kind)
	}
	if e.Reconcile != nil {
		if err := e.Reconcile.Validate(); err != nil {
			return err
		}
	}
	if e.Compensate != nil {
		if err := e.Compensate.Validate(); err != nil {
			return err
		}
	}
	return nil
}

func (b ExecutionBudget) Validate() error {
	if b.Duration != "" {
		if err := validateWorkflowTimeout(b.Duration); err != nil {
			return fmt.Errorf("execution budget duration: %w", err)
		}
	}
	if b.CleanupDuration != "" {
		if err := validateWorkflowTimeout(b.CleanupDuration); err != nil {
			return fmt.Errorf("execution cleanup duration: %w", err)
		}
	}
	for _, value := range []int{
		b.StepExecutions,
		b.CallAttempts,
		b.WorkflowDepth,
		b.Concurrency,
		b.ModelTokens,
		b.MessageCount,
		b.MessageBytes,
		b.EventCount,
		b.EventBytes,
	} {
		if value < 0 {
			return errors.New("execution budget cannot be negative")
		}
	}
	if b.Cost != nil && (b.Cost.Amount < 0 || strings.TrimSpace(b.Cost.Currency) == "") {
		return errors.New("execution budget cost is invalid")
	}
	return nil
}

func (p WorkItemPayload) Validate(kind WorkItemType) error {
	values := []struct {
		kind    WorkItemType
		present bool
	}{
		{WorkItemTypeBaseTurn, p.BaseTurn != nil},
		{WorkItemTypeTool, p.Tool != nil},
		{WorkItemTypeChildCall, p.ChildCall != nil},
		{WorkItemTypeTransform, p.Transform != nil},
		{WorkItemTypeCondition, p.Condition != nil},
		{WorkItemTypeStateUpdate, p.StateUpdate != nil},
		{WorkItemTypeFork, p.Fork != nil},
		{WorkItemTypeJoin, p.Join != nil},
		{WorkItemTypeTargetResolver, p.TargetResolver != nil},
		{WorkItemTypeWait, p.Wait != nil},
		{WorkItemTypeEmit, p.Emit != nil},
		{WorkItemTypeCompensation, p.Compensation != nil},
		{WorkItemTypeReconciliation, p.Reconciliation != nil},
	}
	count := 0
	for _, value := range values {
		if value.present {
			count++
			if value.kind != "" && value.kind != kind {
				return fmt.Errorf("work item type %q has payload %q", kind, value.kind)
			}
		}
	}
	if count != 1 {
		return errors.New("work item must have exactly one typed payload")
	}
	switch kind {
	case WorkItemTypeBaseTurn:
		if p.BaseTurn == nil {
			return errors.New("base turn work item has no payload")
		}
		return p.BaseTurn.Validate()

	case WorkItemTypeTool:
		if p.Tool == nil {
			return errors.New("tool work item has no payload")
		}
		return p.Tool.Invocation.Validate()
	case WorkItemTypeChildCall:
		if err := p.ChildCall.Validate(); err != nil {
			return err
		}
	case WorkItemTypeTransform:
		if !p.Transform.Input.Valid() ||
			!p.Transform.OutputSchema.Valid() {
			return errors.New("invalid transform work item")
		}
	case WorkItemTypeCondition:
		if !p.Condition.Input.Valid() {
			return errors.New("invalid condition work item")
		}
	case WorkItemTypeStateUpdate:
		return p.StateUpdate.Validate()
	case WorkItemTypeFork:
		if len(p.Fork.ChildFrames) == 0 {
			return errors.New("fork work item has no child frames")
		}
	case WorkItemTypeJoin:
		if len(p.Join.ChildFrames) == 0 || p.Join.Policy == "" {
			return errors.New("invalid join work item")
		}
		switch p.Join.Policy {
		case JoinWorkPolicyChildSettled:
		default:
			return errors.New("invalid join work item policy")
		}
		for _, childID := range p.Join.ChildFrames {
			if err := validateID(
				"join work item child program frame id",
				string(childID),
			); err != nil {
				return err
			}
		}
	case WorkItemTypeTargetResolver:
		if err := p.TargetResolver.Validate(); err != nil {
			return err
		}
	case WorkItemTypeWait:
		return p.Wait.Request.Validate()
	case WorkItemTypeEmit:
		if !p.Emit.Data.Valid() ||
			!p.Emit.Correlation.Valid() ||
			!p.Emit.DataSchema.Valid() ||
			!p.Emit.CorrelationSchema.Valid() {
			return errors.New("invalid emit work item")
		}
		if p.Emit.MaxMessages < 0 || p.Emit.MaxBytes < 0 {
			return errors.New("emit work item limits cannot be negative")
		}
		switch {
		case p.Emit.Destination.Channel == "" &&
			p.Emit.Destination.Event == "":
			return errors.New("emit work item has no destination")
		case p.Emit.Destination.Channel != "" &&
			p.Emit.Destination.Event != "":
			return errors.New("emit work item has more than one destination")
		}
	case WorkItemTypeCompensation:
		if p.Compensation.OriginalWorkItemID == "" ||
			p.Compensation.EffectID == "" ||
			p.Compensation.CompensationFrameID == "" ||
			!p.Compensation.Input.Valid() ||
			!p.Compensation.Completed.Valid() {
			return errors.New("invalid compensation work item")
		}
	case WorkItemTypeReconciliation:
		if err := p.Reconciliation.Validate(); err != nil {
			return err
		}
	default:
		return errors.New("unsupported work item payload type")
	}
	return nil
}

func (a BaseTurnAdmission) Validate() error {
	if err := basesession.ValidateTurnLimits(a.Limits); err != nil {
		return err
	}
	if a.Conversation != nil {
		if !a.Foreground || a.Scope.Isolated ||
			a.Conversation.MessageID == "" ||
			a.CurrentMessageID == "" ||
			a.CurrentMessageID != a.Conversation.MessageID ||
			len(a.History) != 0 ||
			a.Current != nil {
			return errors.New("foreground Base input reference is invalid")
		}
	} else {
		if a.Foreground ||
			a.CurrentMessageID != "" ||
			a.ReuseConversationInput ||
			a.Current == nil {
			return errors.New(
				"explicit Base input cannot reuse a conversation message",
			)
		}
		if err := basesession.ValidateID(
			"base turn current message ID",
			string(a.Current.ID),
		); err != nil {
			return err
		}
		if a.Current.Role != basesession.MessageRoleUser {
			return errors.New("explicit Base input current message must have the user role")
		}
		if err := basesession.ValidateConversationMessage(*a.Current); err != nil {
			return err
		}
	}
	for index := range a.History {
		if err := basesession.ValidateConversationMessage(a.History[index]); err != nil {
			return fmt.Errorf("base turn history message %d: %w", index, err)
		}
	}
	if err := a.Policy.Validate(); err != nil {
		return err
	}
	if a.CapturedInvocation != nil {
		if err := a.CapturedInvocation.Validate(); err != nil {
			return err
		}
	}
	return nil
}

func (w BaseTurnWork) Validate() error {
	switch {
	case w.Reference == nil:
		if w.Admission == nil && w.RetrySourceTurnID == "" {
			return errors.New(
				"base turn work has no admission or retry source",
			)
		}
	case w.Reference.Admitted:
		if w.Admission != nil {
			return errors.New(
				"admitted base turn work retains an admission payload",
			)
		}
	case w.Admission == nil && w.RetrySourceTurnID == "":
		return errors.New(
			"unadmitted base turn work has no admission payload",
		)
	}

	if w.Admission != nil {
		if err := w.Admission.Validate(); err != nil {
			return err
		}
	}
	if w.Reference != nil {
		if err := w.Reference.Validate(); err != nil {
			return err
		}
	}
	return nil
}

func (c BaseTurnControl) Validate() error {
	switch c.Kind {
	case BaseTurnControlKindCancel:
	default:
		return errors.New("base turn control kind is invalid")
	}
	if err := basesession.ValidateID(
		"base turn control command ID",
		string(c.CommandID),
	); err != nil {
		return err
	}
	switch c.State {
	case BaseTurnControlStatePending,
		BaseTurnControlStateDelivered,
		BaseTurnControlStateFailed:
		return nil
	default:
		return errors.New("base turn control state is invalid")
	}
}

func (r BaseTurnReference) Validate() error {
	if err := basesession.ValidateID("base turn ID", string(r.TurnID)); err != nil {
		return err
	}
	if err := basesession.ValidateID("base turn command ID", string(r.CommandID)); err != nil {
		return err
	}
	if err := validateReconciliationError(r.ConstraintError); err != nil {
		return err
	}

	seen := make(map[basesession.CommandID]struct{}, len(r.Controls))
	for _, control := range r.Controls {
		if err := control.Validate(); err != nil {
			return err
		}
		if _, duplicate := seen[control.CommandID]; duplicate {
			return errors.New("base turn control command is duplicated")
		}
		seen[control.CommandID] = struct{}{}
	}
	return nil
}

func (v WorkflowTriggerInvocation) Validate() error {
	if err := basesession.ValidateArtifactSelection(v.Workflow); err != nil {
		return err
	}
	if err := validateWorkflowBindingSelections(v.Bindings); err != nil {
		return err
	}
	if err := basesession.ValidateTurnLimits(v.TurnLimits); err != nil {
		return err
	}
	if v.ExecutionLimits != nil {
		return v.ExecutionLimits.Validate()
	}
	return nil
}

func (o BaseTurnOutput) Validate() error {
	if err := basesession.ValidateID("base turn output turn ID", string(o.TurnID)); err != nil {
		return err
	}
	if o.OperationID != "" {
		return basesession.ValidateID(
			"base turn output operation ID",
			string(o.OperationID),
		)
	}
	return nil
}

func validateBaseTurnReferences(
	execution Execution,
	turns map[basesession.TurnID]basesession.Turn,
) error {
	for _, item := range execution.WorkItems {
		if item.Input.BaseTurn == nil || item.Input.BaseTurn.Reference == nil {
			continue
		}
		reference := item.Input.BaseTurn.Reference
		if !reference.Admitted {
			continue
		}
		if _, found := turns[reference.TurnID]; !found {
			return errors.New("workflow Base Turn reference is unavailable")
		}
	}
	return nil
}

func (w StateUpdateWork) Validate() error {
	if err := validateID("state update owner ID", w.StateOwnerID); err != nil {
		return err
	}
	if len(w.Base) == 0 || len(w.Schema) == 0 ||
		!w.Base.Valid() || !w.Schema.Valid() {
		return errors.New("invalid state update work item state boundary")
	}

	seen := make(map[string]struct{}, len(w.Assignments)+len(w.RemovePaths))
	for _, assignment := range w.Assignments {
		if strings.TrimSpace(assignment.Path) == "" ||
			!assignment.Value.Valid() {
			return errors.New("invalid state assignment")
		}
		if _, duplicate := seen[assignment.Path]; duplicate {
			return errors.New("state assignment is duplicated")
		}
		seen[assignment.Path] = struct{}{}
	}
	for _, path := range w.RemovePaths {
		if strings.TrimSpace(path) == "" {
			return errors.New("invalid state removal")
		}
		if _, duplicate := seen[path]; duplicate {
			return errors.New("state assignment and removal overlap")
		}
		seen[path] = struct{}{}
	}
	return nil
}

func (w ChildCallWork) Validate() error {
	if err := validateID("child call target", w.Target); err != nil {
		return err
	}
	if !w.Input.Valid() || !w.Context.Valid() {
		return errors.New("child call input or context is invalid")
	}
	return w.Completion.Validate()
}

func (b SemanticBinding) Validate() error {
	if b.Version == "" || b.TargetFingerprint == "" || b.BoundAt.IsZero() {
		return errors.New("semantic binding is incomplete")
	}
	for _, artifact := range b.Artifacts {
		if err := validatePin(artifact); err != nil {
			return err
		}
	}
	return nil
}

func (o WorkItemOutput) Validate(kind WorkItemType) error {
	if !o.Value.Valid() {
		return errors.New("work item output value is not canonical")
	}
	if kind == WorkItemTypeBaseTurn && o.BaseTurn == nil {
		return errors.New("base turn work item output is missing")
	}
	if kind == WorkItemTypeTool && o.Tool == nil {
		return errors.New("tool work item output is missing")
	}
	if o.Tool != nil {
		if !o.Tool.HasResult {
			return errors.New("tool work item output has no result")
		}
		if !o.Tool.Structured.Valid() {
			return errors.New(
				"tool work item structured result is invalid",
			)
		}
	}
	if kind == WorkItemTypeEmit && o.Emit == nil {
		return errors.New("emit work item output is missing")
	}

	if kind == WorkItemTypeTargetResolver && o.TargetResolver == nil {
		return errors.New("target resolver work item output is missing")
	}
	if o.TargetResolver != nil {
		if err := o.TargetResolver.Validate(); err != nil {
			return err
		}
	}
	if o.Emit != nil {
		if o.Emit.ID == "" || o.Emit.AcceptedAt.IsZero() {
			return errors.New("emit receipt is incomplete")
		}
		if o.Emit.Destination.Channel == "" &&
			o.Emit.Destination.Event == "" {
			return errors.New("emit receipt has no destination")
		}
	}
	if o.Receipt != nil {
		if err := o.Receipt.EffectState.Validate(); err != nil {
			return err
		}
		if err := o.Receipt.Validate(); err != nil {
			return err
		}
	}
	if o.BaseTurn != nil {
		return o.BaseTurn.Validate()
	}
	return nil
}

func (a Attempt) Validate() error {
	if a.ID == "" || a.WorkItemID == "" || a.Number < 1 || a.StartedAt.IsZero() {
		return errors.New("invalid attempt")
	}
	if err := a.EffectState.Validate(); err != nil {
		return err
	}
	return nil
}

func (w TargetResolverWork) Validate() error {
	if err := validateID("target resolver target set", w.TargetSet); err != nil {
		return err
	}
	if len(w.Members) == 0 {
		return errors.New("target resolver WorkItem has no members")
	}
	seen := make(map[string]struct{}, len(w.Members))
	for _, member := range w.Members {
		if err := validateID("target resolver member", member); err != nil {
			return err
		}
		if _, duplicate := seen[member]; duplicate {
			return errors.New("target resolver member is duplicated")
		}
		seen[member] = struct{}{}
	}
	return nil
}

func (o TargetResolverOutput) Validate() error {
	if err := validateID("target resolver target set", o.TargetSet); err != nil {
		return err
	}
	if len(o.Members) == 0 {
		return errors.New("target resolver output has no members")
	}
	seen := make(map[string]struct{}, len(o.Members))
	for _, member := range o.Members {
		if err := validateID("target resolver output member", member); err != nil {
			return err
		}
		if _, duplicate := seen[member]; duplicate {
			return errors.New("target resolver output member is duplicated")
		}
		seen[member] = struct{}{}
	}
	return nil
}

func (w WaitRequest) Validate() error {
	if !w.Summary.Valid() ||
		!w.InputSchema.Valid() ||
		!w.Correlation.Valid() ||
		!w.CorrelationSchema.Valid() ||
		!w.DataSchema.Valid() ||
		!w.Request.Valid() {
		return errors.New("wait request json is not canonical")
	}
	if w.EventSource != "" {
		if err := validateID("wait event source", w.EventSource); err != nil {
			return err
		}
	}
	if w.Subscription != "" {
		if err := validateID("wait subscription", w.Subscription); err != nil {
			return err
		}
	}
	if w.SubscriptionFrameID != "" {
		if err := validateID(
			"wait subscription frame ID",
			string(w.SubscriptionFrameID),
		); err != nil {
			return err
		}
	}
	if w.Filter != nil {
		if err := w.Filter.Validate(); err != nil {
			return err
		}
	}
	if w.Assignees != nil {
		if err := w.Assignees.Validate(); err != nil {
			return err
		}
	}
	switch w.Kind {
	case WaitKindTimer:
		if w.Timer == nil ||
			len(w.AllowedResolutions) != 0 ||
			w.RuntimeBound ||
			w.Filter != nil ||
			w.Assignees != nil ||
			len(w.Request) != 0 {
			return errors.New("invalid timer wait request")
		}
		if err := w.Timer.Validate(); err != nil {
			return err
		}
	case WaitKindApproval, WaitKindManual, WaitKindHuman,
		WaitKindEvent, WaitKindChannel, WaitKindChild, WaitKindRecovery:
		if w.Timer != nil {
			return errors.New("non-timer wait contains timer state")
		}
	default:
		return errors.New("unsupported wait kind")
	}

	if w.Deadline != nil && w.Deadline.IsZero() {
		return errors.New("invalid wait deadline")
	}
	switch w.Kind {
	case WaitKindTimer:
		if w.Timer == nil {
			return errors.New("timer wait has no timer state")
		}
		if err := w.Timer.Validate(); err != nil {
			return err
		}
		if len(w.AllowedResolutions) != 0 ||
			w.Completion != nil ||
			w.Signal != "" ||
			w.Channel != "" {
			return errors.New("timer wait has incompatible fields")
		}

	case WaitKindEvent:
		if w.Timer != nil ||
			w.Completion != nil ||
			w.Signal == "" ||
			len(w.AllowedResolutions) != 0 {
			return errors.New("event wait is incomplete")
		}
		if w.Assignees != nil || len(w.Request) != 0 {
			return errors.New("event wait contains interactive fields")
		}
		if w.Subscription != "" &&
			w.SubscriptionFrameID == "" {
			return errors.New(
				"event wait subscription has no owning frame identity",
			)
		}
		if w.Subscription == "" && w.SubscriptionFrameID != "" {
			return errors.New("event wait has a frame identity without a subscription")
		}

	case WaitKindChannel:
		if w.Timer != nil ||
			w.Completion != nil ||
			w.Channel == "" ||
			len(w.AllowedResolutions) != 0 {
			return errors.New("channel wait is incomplete")
		}
		if w.Assignees != nil || len(w.Request) != 0 {
			return errors.New("channel wait contains interactive fields")
		}

	case WaitKindChild:
		if w.Timer != nil ||
			w.Completion == nil ||
			len(w.AllowedResolutions) != 0 {
			return errors.New("completion wait is incomplete")
		}
		if err := w.Completion.Validate(); err != nil {
			return err
		}
		if w.Filter != nil ||
			w.Assignees != nil ||
			len(w.Request) != 0 {
			return errors.New("completion wait contains incompatible fields")
		}
		if w.SubscriptionFrameID != "" {
			return errors.New("completion wait has a subscription frame identity")
		}

	case WaitKindApproval,
		WaitKindManual,
		WaitKindHuman,
		WaitKindRecovery:
		if w.Timer != nil ||
			w.Completion != nil ||
			len(w.AllowedResolutions) == 0 {
			return errors.New("interactive wait is incomplete")
		}
		if w.Kind == WaitKindHuman && w.Assignees == nil {
			return errors.New("human wait has no assignees")
		}
		if w.Kind != WaitKindHuman &&
			(w.Assignees != nil || len(w.Request) != 0) {
			return errors.New("non-human interactive wait contains human fields")
		}
		if w.SubscriptionFrameID != "" {
			return errors.New("interactive wait has a subscription frame identity")
		}

	default:
		return fmt.Errorf("unsupported wait kind %q", w.Kind)
	}

	return nil
}

func (h CompletionHandle) Validate() error {
	count := 0
	for _, present := range []bool{
		h.WorkItemID != "",
		h.FrameID != "",
		h.ExecutionID != "",
	} {
		if present {
			count++
		}
	}
	if count != 1 {
		if count == 0 {
			return errors.New("completion handle has no target")
		}
		return errors.New("completion handle has more than one target")
	}
	return nil
}

func (w Wait) Validate() error {
	if w.ID == "" || w.WorkItemID == "" || w.CreatedAt.IsZero() || w.UpdatedAt.IsZero() {
		return errors.New("invalid wait")
	}
	if w.ResolvedBy != nil {
		return w.ResolvedBy.Validate()
	}
	return w.Request.Validate()
}

func (p RetryPolicy) Validate() error {
	if p.MaxAttempts < 1 {
		return errors.New("retry maxAttempts must be positive")
	}
	if p.MaxAttempts == 1 {
		return nil
	}
	if err := validateWorkflowTimeout(p.Backoff.Initial); err != nil {
		return fmt.Errorf("retry initial backoff: %w", err)
	}
	if p.Backoff.Maximum != "" {
		if err := validateWorkflowTimeout(p.Backoff.Maximum); err != nil {
			return fmt.Errorf("retry maximum backoff: %w", err)
		}
	}
	if p.Backoff.Multiplier != 0 && p.Backoff.Multiplier < 1 {
		return errors.New("retry multiplier must be at least one")
	}
	if p.Backoff.Jitter < 0 || p.Backoff.Jitter > 1 {
		return errors.New("retry jitter must be between zero and one")
	}
	if p.PerAttemptTimeout != "" {
		if err := validateWorkflowTimeout(p.PerAttemptTimeout); err != nil {
			return fmt.Errorf("retry per-attempt timeout: %w", err)
		}
	}
	for _, category := range p.Match.Categories {
		switch category {
		case ErrorCategoryValidation,
			ErrorCategoryRouting,
			ErrorCategoryExecution,
			ErrorCategoryTransient,
			ErrorCategoryTimeout,
			ErrorCategoryAuthorization,
			ErrorCategoryLimit,
			ErrorCategoryCancellation,
			ErrorCategoryUncertainty:
		default:
			return fmt.Errorf("unsupported retry error category %q", category)
		}
	}
	for _, code := range p.Match.Codes {
		if err := validateID("retry error code", code); err != nil {
			return err
		}
	}
	for _, state := range p.Match.EffectStates {
		if state == "" {
			return errors.New("retry effect state is invalid")
		}
		if err := state.Validate(); err != nil {
			return err
		}
	}
	if !p.Match.Schema.Valid() {
		return errors.New("retry error schema is invalid")
	}
	return nil
}

func (r WorkflowResourceRate) Validate() error {
	if r.Units < 1 || r.Burst < 0 {
		return errors.New("workflow resource rate is invalid")
	}
	return validateWorkflowTimeout(r.Per)
}

func (r WorkflowResourceDefinition) Validate() error {
	if err := validateID("workflow resource name", r.Name); err != nil {
		return err
	}
	if r.Concurrency < 0 {
		return errors.New("workflow resource concurrency is invalid")
	}
	if r.Rate != nil {
		if err := r.Rate.Validate(); err != nil {
			return err
		}
	}
	return nil
}

func (c ResourceClaim) Validate() error {
	if err := validateID("resource claim resource", c.Resource); err != nil {
		return err
	}
	if c.Units < 1 {
		return errors.New("resource claim units are invalid")
	}
	if strings.TrimSpace(c.Key) != c.Key {
		return errors.New("resource claim key is not normalized")
	}
	return nil
}

func (l ResourceLease) Validate() error {
	owners := 0
	if l.WorkItemID != "" {
		if err := validateID(
			"resource lease work item ID",
			string(l.WorkItemID),
		); err != nil {
			return err
		}
		owners++
	}
	if l.FrameID != "" {
		if err := validateID(
			"resource lease frame ID",
			string(l.FrameID),
		); err != nil {
			return err
		}
		owners++
	}
	if owners != 1 {
		return errors.New("resource lease must have exactly one owner")
	}
	if err := validateID("resource lease resource", l.Resource); err != nil {
		return err
	}
	if l.Units < 1 || l.AcquiredAt.IsZero() {
		return errors.New("resource lease is invalid")
	}
	if strings.TrimSpace(l.Key) != l.Key {
		return errors.New("resource lease key is not normalized")
	}
	return nil
}

func (r ResourceRateWindow) Validate() error {
	if err := validateID("resource rate window resource", r.Resource); err != nil {
		return err
	}
	if r.WindowStarted.IsZero() || r.UnitsConsumed < 0 {
		return errors.New("resource rate window is invalid")
	}
	return nil
}

func (r ResourceWaitState) Validate() error {
	switch r.Reason {
	case ResourceWaitReasonConcurrency,
		ResourceWaitReasonKeyed,
		ResourceWaitReasonRate:
	default:
		return errors.New("resource wait reason is invalid")
	}
	if r.Generation == 0 {
		return errors.New("resource wait generation is invalid")
	}
	if r.Reason == ResourceWaitReasonRate && r.WakeAt == nil {
		return errors.New("rate resource wait has no wake time")
	}
	if r.WakeAt != nil && r.WakeAt.IsZero() {
		return errors.New("resource wait wake time is invalid")
	}
	return nil
}

func (s ExecutionSignal) Validate() error {
	if err := validateID("execution signal ID", s.ID); err != nil {
		return err
	}
	if err := validateID("execution signal name", s.Name); err != nil {
		return err
	}
	if err := validateID("execution signal source", s.Source); err != nil {
		return err
	}
	if !s.Data.Valid() || !s.Correlation.Valid() || s.CreatedAt.IsZero() {
		return errors.New("execution signal is invalid")
	}
	for _, waitID := range s.ConsumedBy {
		if err := validateID("signal consumed wait ID", string(waitID)); err != nil {
			return err
		}
	}
	for _, subscription := range s.ConsumedSubscriptions {
		if err := validateID(
			"signal consumed subscription",
			subscription,
		); err != nil {
			return err
		}
	}
	consumedSubscriptions := make(
		map[string]struct{},
		len(s.SubscriptionConsumptions),
	)
	for _, consumption := range s.SubscriptionConsumptions {
		if err := consumption.Validate(); err != nil {
			return err
		}
		identity := string(consumption.FrameID) + ":" +
			consumption.Subscription
		if _, duplicate := consumedSubscriptions[identity]; duplicate {
			return errors.New("signal subscription consumption is duplicated")
		}
		consumedSubscriptions[identity] = struct{}{}
	}
	return nil
}

func (s SubscriptionConsumption) Validate() error {
	if err := validateID(
		"signal consumed subscription frame ID",
		string(s.FrameID),
	); err != nil {
		return err
	}
	return validateID(
		"signal consumed subscription",
		s.Subscription,
	)
}

func (m ChannelMessage) Validate() error {
	if err := validateID("channel message ID", m.ID); err != nil {
		return err
	}
	if err := validateID("channel message channel", m.Channel); err != nil {
		return err
	}
	if m.Sequence == 0 || !m.Data.Valid() || !m.Correlation.Valid() || m.CreatedAt.IsZero() {
		return errors.New("channel message is invalid")
	}
	for _, waitID := range m.ConsumedBy {
		if err := validateID("channel consumed wait ID", string(waitID)); err != nil {
			return err
		}
	}
	return nil
}

func (l ChannelLog) Validate() error {
	if err := validateID("channel name", l.Name); err != nil {
		return err
	}
	if l.MaxMessages < 0 || l.MaxBytes < 0 || l.Bytes < 0 {
		return errors.New("channel retention facts cannot be negative")
	}
	if l.NextSequence < uint64(len(l.Messages)) {
		return errors.New("channel sequence is invalid")
	}
	if l.MaxMessages != 0 && len(l.Messages) > l.MaxMessages {
		return errors.New("channel message retention limit is exceeded")
	}
	seen := make(map[string]struct{}, len(l.Messages))
	var previous uint64
	for _, message := range l.Messages {
		if err := message.Validate(); err != nil {
			return err
		}
		if message.Channel != l.Name {
			return errors.New("channel message belongs to another channel")
		}
		if message.Sequence <= previous {
			return errors.New("channel messages are not ordered")
		}
		if _, duplicate := seen[message.ID]; duplicate {
			return errors.New("channel message identity is duplicated")
		}
		seen[message.ID] = struct{}{}
		previous = message.Sequence
	}
	actualBytes := channelBytes(l)
	if l.MaxBytes != 0 && actualBytes > l.MaxBytes {
		return errors.New("channel byte retention limit is exceeded")
	}
	// Zero is accepted for documents written before durable byte accounting
	// existed. The first subsequent emit initializes Bytes from all retained
	// messages before enforcing the configured retention fact.
	if l.Bytes != 0 && l.Bytes != actualBytes {
		return errors.New("channel byte accounting is invalid")
	}
	return nil
}

func (r EmitReceipt) Validate() error {
	if err := validateID("emit receipt ID", r.ID); err != nil {
		return err
	}
	if r.AcceptedAt.IsZero() {
		return errors.New("emit receipt timestamp is required")
	}
	switch {
	case r.Destination.Channel == "" && r.Destination.Event == "":
		return errors.New("emit receipt has no destination")
	case r.Destination.Channel != "" && r.Destination.Event != "":
		return errors.New("emit receipt has more than one destination")
	default:
		return nil
	}
}

func cloneTime(value *time.Time) *time.Time {
	if value == nil {
		return nil
	}
	copyValue := *value
	return &copyValue
}
