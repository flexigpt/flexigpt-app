package workflowsession

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/backgroundutil"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
	"github.com/flexigpt/flexigpt-app/internal/uuidutil"
)

const (
	frameReceiptSystem   = "workflowsession-frame"
	errCommandIDRequired = "command id is required"
)

type RuntimeDependencies struct {
	Binder       WorkBinder
	Checkpoints  CheckpointSink
	Recovery     RecoverySource
	Events       EventPublisher
	BaseTurns    BaseTurnService
	Interpreters []ProgramInterpreter
	Now          func() time.Time
	NewID        func() string
}

type Runtime struct {
	mu                      sync.RWMutex
	deps                    RuntimeDependencies
	sessions                map[basesession.SessionID]*Session
	retired                 map[basesession.SessionID]struct{}
	interpreters            map[string]ProgramInterpreter
	privateBindings         map[WorkItemID]BoundWork
	privateWaits            map[basesession.WaitID]any
	cancels                 map[WorkItemID]context.CancelFunc
	waitResolutionCancels   map[basesession.WaitID]context.CancelFunc
	dueTimers               map[dueTimeKey]context.CancelFunc
	checkpointPending       map[basesession.SessionID]bool
	closedFrameBindings     map[string]struct{}
	closedExecutionBindings map[ExecutionID]struct{}
	resourceWaitSequence    uint64

	publicEventStreamID  string
	publicEventSequences map[basesession.SessionID]uint64
	publicEvents         []RuntimeEvent
	publicEventWake      chan struct{}
	publicEventHistory   map[basesession.SessionID][]RuntimeEvent
	eventResyncPending   map[basesession.SessionID]struct{}

	baseTurns                 BaseTurnService
	baseTurnUnsubscribe       func()
	baseTurnEventsDone        chan struct{}
	baseTurnGeneration        uint64
	baseTurnAdmissions        map[baseTurnAdmissionKey]struct{}
	baseTurnControlDeliveries map[baseTurnControlDeliveryKey]struct{}
	baseTurnReconcileVersions map[basesession.SessionID]uint64
	baseTurnReconcileRunning  map[basesession.SessionID]bool

	lifecycleCtx    context.Context
	lifecycleCancel context.CancelFunc

	asyncMu      sync.Mutex
	asyncWG      sync.WaitGroup
	asyncClosing bool

	restoring bool
	closed    bool
}

func NewRuntime(dependencies RuntimeDependencies) (*Runtime, error) {
	if dependencies.Binder == nil || dependencies.Checkpoints == nil || dependencies.Recovery == nil {
		return nil, errors.New("workflow session runtime dependencies are incomplete")
	}
	if dependencies.Now == nil {
		dependencies.Now = func() time.Time { return time.Now().UTC() }
	}
	if dependencies.NewID == nil {
		dependencies.NewID = uuidutil.NewUUIDv7
	}
	if len(dependencies.Interpreters) == 0 {
		dependencies.Interpreters = NewBuiltinInterpreters()
	}
	lifecycleCtx, lifecycleCancel := context.WithCancel(context.Background())

	r := &Runtime{
		deps:                      dependencies,
		sessions:                  map[basesession.SessionID]*Session{},
		retired:                   map[basesession.SessionID]struct{}{},
		interpreters:              map[string]ProgramInterpreter{},
		privateBindings:           map[WorkItemID]BoundWork{},
		privateWaits:              map[basesession.WaitID]any{},
		cancels:                   map[WorkItemID]context.CancelFunc{},
		waitResolutionCancels:     make(map[basesession.WaitID]context.CancelFunc),
		dueTimers:                 map[dueTimeKey]context.CancelFunc{},
		checkpointPending:         map[basesession.SessionID]bool{},
		closedFrameBindings:       map[string]struct{}{},
		closedExecutionBindings:   map[ExecutionID]struct{}{},
		baseTurnAdmissions:        map[baseTurnAdmissionKey]struct{}{},
		baseTurnControlDeliveries: map[baseTurnControlDeliveryKey]struct{}{},
		baseTurnReconcileVersions: map[basesession.SessionID]uint64{},
		baseTurnReconcileRunning:  map[basesession.SessionID]bool{},
		lifecycleCtx:              lifecycleCtx,
		lifecycleCancel:           lifecycleCancel,
		publicEventStreamID:       uuidutil.NewUUIDv7(),
		publicEventSequences:      make(map[basesession.SessionID]uint64),
		publicEventWake:           make(chan struct{}, 1),
		eventResyncPending:        make(map[basesession.SessionID]struct{}),
		publicEventHistory:        make(map[basesession.SessionID][]RuntimeEvent),
	}
	for _, interpreter := range dependencies.Interpreters {
		if interpreter == nil || interpreter.ID() == "" || interpreter.Version() == 0 {
			return nil, errors.New("invalid program frame interpreter")
		}
		key := ProgramInterpreterKey(interpreter.ID(), interpreter.Version())
		if _, found := r.interpreters[key]; found {
			return nil, fmt.Errorf("duplicate interpreter %q", key)
		}
		r.interpreters[key] = interpreter
	}
	if dependencies.Events != nil {
		r.launchAsync("WorkflowSession event delivery", r.runRuntimeEventPublisher, nil)
	}
	if dependencies.BaseTurns != nil {
		if err := r.BindBaseTurns(dependencies.BaseTurns); err != nil {
			r.Close()
			return nil, err
		}
	}
	return r, nil
}

func (r *Runtime) Restore(ctx context.Context) error {
	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return ErrRuntimeClosed
	}
	r.restoring = true
	r.mu.Unlock()
	if err := r.deps.Recovery.Restore(ctx, runtimeRestorer{runtime: r}); err != nil {
		r.mu.Lock()
		r.restoring = false
		r.mu.Unlock()
		return err
	}
	r.reconcileReferencedBaseTurns(ctx, "")
	r.resumePendingSessionInitializations(ctx)
	r.resumePendingSubmissions(ctx)
	r.resumePendingPublications(ctx)
	r.resumePendingSessionClosures(ctx)

	r.resumeRestoredWork(ctx)

	// Restore is the one explicit readiness wave that is outside
	// persistLocked. At this point every restored Session, trigger, wait,
	// reconciliation, and due-time fact is stable.
	r.mu.Lock()
	r.restoring = false
	ready := make(map[basesession.SessionID][]readyExecutionWork, len(r.sessions))
	for id, session := range r.sessions {
		if r.checkpointPending[id] {
			continue
		}
		ready[id] = r.readyWorkForSessionLocked(session)
	}
	r.mu.Unlock()

	for id, values := range ready {
		r.launchReadyWork(context.WithoutCancel(ctx), id, values)
	}

	return nil
}

func (r *Runtime) Close() {
	if r == nil {
		return
	}
	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return
	}
	r.closed = true

	lifecycleCancel := r.lifecycleCancel
	baseTurnUnsubscribe := r.baseTurnUnsubscribe
	baseTurnEventsDone := r.baseTurnEventsDone
	r.baseTurnUnsubscribe = nil
	r.baseTurnEventsDone = nil
	r.lifecycleCancel = nil

	for _, cancel := range r.cancels {
		cancel()
	}

	clear(r.cancels)
	resolutionCancels := make([]context.CancelFunc, 0, len(r.waitResolutionCancels))
	for _, cancel := range r.waitResolutionCancels {
		resolutionCancels = append(resolutionCancels, cancel)
	}
	clear(r.waitResolutionCancels)
	for _, cancel := range resolutionCancels {
		cancel()
	}

	dueCancels := r.takeAllDueTimesLocked()

	executionIDs := make([]ExecutionID, 0)
	for _, session := range r.sessions {
		for _, execution := range session.Executions {
			executionIDs = append(executionIDs, execution.ID)
		}
	}
	clear(r.privateBindings)
	clear(r.privateWaits)
	clear(r.closedFrameBindings)
	clear(r.closedExecutionBindings)
	clear(r.baseTurnAdmissions)
	clear(r.baseTurnControlDeliveries)
	clear(r.baseTurnReconcileVersions)
	clear(r.baseTurnReconcileRunning)
	r.mu.Unlock()

	r.asyncMu.Lock()
	r.asyncClosing = true
	r.asyncMu.Unlock()
	if lifecycleCancel != nil {
		lifecycleCancel()
	}
	if baseTurnUnsubscribe != nil {
		baseTurnUnsubscribe()
	}
	if baseTurnEventsDone != nil {
		<-baseTurnEventsDone
	}
	for _, cancel := range dueCancels {
		cancel()
	}
	r.asyncWG.Wait()

	closer, supported := r.deps.Binder.(ExecutionBindingCloser)
	if !supported {
		return
	}
	for _, executionID := range executionIDs {
		closeCtx, cancel := context.WithTimeout(
			context.Background(),
			5*time.Second,
		)
		_ = closer.CloseExecutionBinding(closeCtx, executionID)
		cancel()
	}
}

func (r *Runtime) StartWorkflow(ctx context.Context, command StartWorkflowCommand) (*CommandReceipt, error) {
	if command.Meta.ID == "" {
		return nil, errors.New("invalid workflow start command")
	}
	if command.Origin != nil {
		if err := command.Origin.Validate(); err != nil {
			return nil, err
		}
	}
	workflowProgram, err := validatePreparedWorkflowStartProgram(command.Program)
	if err != nil {
		return nil, err
	}
	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return nil, ErrRuntimeClosed
	}
	session := r.sessions[command.SessionID]
	if session == nil {
		r.mu.Unlock()
		return nil, ErrSessionNotFound
	}
	if receipt, found, err := r.commandReceiptLocked(session, command.Meta, command); err != nil || found {
		r.mu.Unlock()
		return receipt, err
	}
	if message := workflowSessionAdmissionMessage(session); message != "" {
		receipt := r.rejectLocked(session, command.Meta, command, message)
		r.mu.Unlock()
		return receipt, nil
	}
	if message := expectedSessionRevision(session, command.Meta); message != "" {
		receipt := r.rejectLocked(session, command.Meta, command, message)
		r.mu.Unlock()
		return receipt, nil
	}
	executionID := command.ExecutionID
	if executionID == "" {
		executionID = ExecutionID(r.newID())
	}
	if err := r.validateWorkflowStartOriginLocked(
		session,
		executionID,
		command.Origin,
	); err != nil {
		receipt := r.rejectLocked(
			session,
			command.Meta,
			command,
			err.Error(),
		)
		r.mu.Unlock()
		return receipt, nil
	}
	replacesConversation := command.Origin != nil &&
		command.Origin.Foreground &&
		command.Origin.ReplacesMessageID != ""
	replacementMessageID := basesession.MessageID("")
	if replacesConversation {
		replacementMessageID = command.Origin.ReplacesMessageID
	}
	if active := activeForegroundExecution(session); active != nil &&
		!replacesConversation {
		receipt := r.rejectLocked(
			session,
			command.Meta,
			command,
			fmt.Sprintf("foreground execution %q is still active", active.ID),
		)
		r.mu.Unlock()
		return receipt, nil
	}

	interpreter := r.interpreterLocked(command.Program)
	if interpreter == nil {
		receipt := r.rejectLocked(
			session,
			command.Meta,
			command,
			"workflow interpreter is unavailable",
		)
		r.mu.Unlock()
		return receipt, nil
	}

	budgetSource := workflowProgram.Limits
	if command.ExecutionLimits != nil {
		budgetSource, err = narrowExecutionBudget(
			budgetSource,
			*command.ExecutionLimits,
		)
		if err != nil {
			receipt := r.rejectLocked(session, command.Meta, command, err.Error())
			r.mu.Unlock()
			return receipt, nil
		}
	}
	budget, deadline, err := initialExecutionBudget(budgetSource, r.now())
	if err != nil {
		receipt := r.rejectLocked(session, command.Meta, command, err.Error())
		r.mu.Unlock()
		return receipt, nil
	}
	resources, err := initialExecutionResources(workflowProgram.Resources)
	if err != nil {
		receipt := r.rejectLocked(session, command.Meta, command, err.Error())
		r.mu.Unlock()
		return receipt, nil
	}
	for _, existing := range session.Executions {
		if existing.ID == executionID {
			receipt := r.rejectLocked(session, command.Meta, command, "execution id already exists")
			r.mu.Unlock()
			return receipt, nil
		}
	}
	previous := jsonutil.CloneJSONInValue(*session)
	now := r.now()

	state, err := interpreter.InitialState(command.Program, now)
	if err != nil {
		r.mu.Unlock()
		return nil, err
	}
	if replacesConversation {
		r.discardConversationBranchLocked(
			session,
			command.Origin.ReplacesMessageID,
		)
	}
	if active := activeForegroundExecution(session); active != nil {
		*session = previous
		receipt := r.rejectLocked(
			session,
			command.Meta,
			command,
			fmt.Sprintf("foreground execution %q is still active", active.ID),
		)
		r.mu.Unlock()
		return receipt, nil
	}

	executionOrigin := command.Origin
	if command.Origin != nil {
		value := jsonutil.CloneJSONInValue(*command.Origin)
		if replacesConversation {
			// Replacement identity is required only until the old branch has
			// been removed. The newly admitted execution retains no pointer
			// to discarded branch state.
			value.ReplacesMessageID = ""
		}
		executionOrigin = &value
	}
	execution := Execution{
		ID:                   executionID,
		Origin:               executionOrigin,
		SessionID:            session.ID,
		RootExecutionID:      executionID,
		Lifetime:             ExecutionChildLifetimeRoot,
		Revision:             1,
		ReplacementMessageID: replacementMessageID,
		State:                ExecutionStateRunning,
		CreatedAt:            now,
		UpdatedAt:            now,
		Deadline:             deadline,
		Budget:               budget,
		Usage:                ExecutionBudgetUsage{},
		Cleanup:              CleanupState{},
		ProgramFrames: []ProgramFrame{
			{
				ID:              ProgramFrameID(r.newID()),
				Depth:           1,
				Program:         command.Program,
				State:           state,
				Status:          ProgramFrameStateRunning,
				Path:            "workflow",
				DeclarationPath: workflowProgram.Root.DeclarationPath,
				CreatedAt:       now,
				UpdatedAt:       now,
				Deadline:        cloneTime(deadline),
				Evaluation: &EvaluationBoundary{
					DeclarationPath: workflowProgram.Root.DeclarationPath,
					LogicalTime:     now,
				},
			},
		},
		WorkItems:      []WorkItem{},
		Attempts:       []Attempt{},
		Waits:          []Wait{},
		Resources:      resources,
		ResourceLeases: []ResourceLease{},
		ResourceRates:  []ResourceRateWindow{},
	}
	if command.Origin != nil && command.Origin.Foreground {
		session.ForegroundExecutionID = executionID
	}
	session.Executions = append(session.Executions, execution)
	active := &session.Executions[len(session.Executions)-1]
	session.Timeline = append(
		session.Timeline,
		Activity{
			ID:          ActivityID(r.newID()),
			Kind:        ActivityKindWorkflow,
			Visibility:  ActivityVisibilityBoth,
			CreatedAt:   now,
			ExecutionID: active.ID,
			FrameID:     active.ProgramFrames[0].ID,
			Workflow: &WorkflowActivity{
				Phase:   WorkflowActivityPhaseStarted,
				Summary: "Workflow execution was admitted.",
				Output:  jsonutil.MustCanonicalValue(nil),
			},
		},
	)
	if err := r.reserveActivityBudgetLocked(active, session.Timeline[len(session.Timeline)-1]); err != nil {
		*session = previous
		r.mu.Unlock()
		return nil, err
	}
	if err := r.advanceFrameLocked(
		session,
		active,
		active.ProgramFrames[0].ID,
		ProgramEvent{Kind: ProgramEventStarted},
	); err != nil {
		*session = previous
		r.mu.Unlock()
		return nil, err
	}
	active = mutableSessionExecution(session, executionID)
	r.refreshExecutionStateLocked(active)
	r.touchSessionLocked(session)
	receipt := CommandReceipt{
		CommandID:         command.Meta.ID,
		Accepted:          true,
		SessionID:         session.ID,
		ExecutionID:       active.ID,
		SessionRevision:   workflowSessionRevision(session),
		ExecutionRevision: active.Revision,
	}
	r.rememberCommandLocked(session, command.Meta, command, receipt)
	if err := r.persistLocked(ctx, checkpointReasonWorkflowStarted, session); err != nil {
		*session = previous
		r.mu.Unlock()
		return nil, err
	}
	r.armExecutionDueTimesLocked(
		ctx,
		session.ID,
		active.ID,
		*active,
	)
	r.publishLocked(ctx, session, active.ID, RuntimeEventExecutionChanged)
	r.mu.Unlock()
	return &receipt, nil
}

// RegisterWorkflowTriggers admits an input-unbound Workflow template and
// persists its trigger registrations without creating an initial Execution.
// Schedule timers remain Runtime-owned and are armed only after persistence.
func (r *Runtime) RegisterWorkflowTriggers(
	ctx context.Context,
	command RegisterWorkflowTriggersCommand,
) (*CommandReceipt, error) {
	if command.Meta.ID == "" {
		return nil, errors.New(errCommandIDRequired)
	}
	workflowProgram, err := validatePreparedWorkflowTriggersProgram(command.Program)
	if err != nil {
		return nil, err
	}
	if command.Invocation != nil {
		if err := command.Invocation.Validate(); err != nil {
			return nil, err
		}
	}
	for _, id := range command.ReplaceTriggerIDs {
		if err := validateID("replaced trigger registration id", string(id)); err != nil {
			return nil, err
		}
	}

	receipt, err := r.changeSession(
		ctx,
		command.Meta,
		command.SessionID,
		command,
		func(session *Session) (*CommandReceipt, error) {
			if message := workflowSessionAdmissionMessage(session); message != "" {
				return &CommandReceipt{
					CommandID: command.Meta.ID,
					SessionID: session.ID,
					Message:   message,
				}, nil
			}
			interpreter := r.interpreterLocked(command.Program)
			if interpreter == nil {
				return &CommandReceipt{
					CommandID: command.Meta.ID,
					SessionID: session.ID,
					Message:   "workflow trigger interpreter is unavailable",
				}, nil
			}
			triggerIDs, registerErr := r.registerWorkflowTriggersLocked(
				session,
				workflowProgram,
				command,
			)
			if registerErr != nil {
				return nil, registerErr
			}

			r.touchSessionLocked(session)
			return &CommandReceipt{
				CommandID:       command.Meta.ID,
				Accepted:        true,
				SessionID:       session.ID,
				SessionRevision: workflowSessionRevision(session),
				TriggerIDs:      triggerIDs,
			}, nil
		},
	)
	if err != nil || receipt == nil || !receipt.Accepted {
		return receipt, err
	}

	r.mu.Lock()
	if !r.closed {
		if session := r.sessions[command.SessionID]; session != nil {
			r.armSessionTriggersLocked(context.WithoutCancel(ctx), session)
		}
	}
	r.mu.Unlock()
	return receipt, nil
}

func (r *Runtime) SetTriggerRegistrationState(
	ctx context.Context,
	command SetTriggerRegistrationStateCommand,
) (*CommandReceipt, error) {
	receipt, err := r.changeSession(
		ctx,
		command.Meta,
		command.SessionID,
		command,
		func(session *Session) (*CommandReceipt, error) {
			switch command.State {
			case TriggerRegistrationStateActive, TriggerRegistrationStateDisabled:
			default:
				return &CommandReceipt{
					CommandID: command.Meta.ID,
					SessionID: session.ID,
					Message:   "trigger registration state is invalid",
				}, nil
			}

			registration := mutableTriggerRegistration(session, command.TriggerID)
			if registration == nil {
				return &CommandReceipt{
					CommandID: command.Meta.ID,
					SessionID: session.ID,
					Message:   "trigger registration is unavailable",
				}, nil
			}

			if command.State == TriggerRegistrationStateDisabled {
				r.cancelTriggerLocked(session.ID, registration.ID)
			}
			registration.State = command.State
			registration.UpdatedAt = r.now()

			if command.State == TriggerRegistrationStateActive {
				if _, err := r.recoverSessionTriggersLocked(
					ctx,
					session,
				); err != nil {
					return nil, err
				}
				_ = r.drainTriggerQueuesLocked(
					ctx,
					session,
					"",
				)
			}

			r.touchSessionLocked(session)
			return &CommandReceipt{
				CommandID:       command.Meta.ID,
				Accepted:        true,
				SessionID:       session.ID,
				SessionRevision: workflowSessionRevision(session),
			}, nil
		},
	)
	if err != nil || receipt == nil || !receipt.Accepted ||
		command.State != TriggerRegistrationStateActive {
		return receipt, err
	}

	r.mu.Lock()
	if !r.closed {
		if session := r.sessions[command.SessionID]; session != nil {
			r.armSessionTriggersLocked(context.WithoutCancel(ctx), session)
		}
	}
	r.mu.Unlock()
	return receipt, nil
}

func (r *Runtime) SignalExecution(ctx context.Context, command SignalExecutionCommand) (*CommandReceipt, error) {
	if command.Name == "" || !command.Data.Valid() || !command.Correlation.Valid() {
		return nil, errors.New("invalid workflow signal")
	}
	return r.changeExecution(
		ctx,
		command.Meta,
		command.SessionID,
		command.ExecutionID,
		command,
		func(session *Session, execution *Execution) (*CommandReceipt, error) {
			if len(execution.Signals) >= maximumCoordinationRecords {
				return nil, errors.New("execution signal retention limit exceeded")
			}
			ownerFrameID := ProgramFrameID("")
			if len(execution.ProgramFrames) != 0 {
				ownerFrameID = execution.ProgramFrames[0].ID
			}
			if err := r.reserveEventBudgetForOwnerLocked(
				execution,
				WorkItemID(""),
				ownerFrameID,
				len(command.Data)+len(command.Correlation),
			); err != nil {
				return &CommandReceipt{
					CommandID:   command.Meta.ID,
					SessionID:   session.ID,
					ExecutionID: execution.ID,
					Message:     err.Error(),
				}, nil
			}
			source := strings.TrimSpace(command.Source)
			if source == "" {
				source = "command"
			}
			signalID := strings.TrimSpace(command.SignalID)
			if signalID == "" {
				signalID = string(command.Meta.ID)
			}
			signal := ExecutionSignal{
				ID:           signalID,
				Name:         command.Name,
				Source:       source,
				Data:         command.Data.Clone(),
				Correlation:  command.Correlation.Clone(),
				CreatedAt:    r.now(),
				OwnerFrameID: ownerFrameID,
			}
			for _, existing := range execution.Signals {
				if existing.ID == signal.ID &&
					existing.Source == signal.Source {
					return nil, errors.New(
						"execution signal source and identity already exist",
					)
				}
			}
			execution.Signals = append(execution.Signals, signal)
			if err := r.acceptSignalForSubscriptionsLocked(
				execution,
				signal,
			); err != nil {
				return nil, err
			}
			if err := r.wakeEventWaitsLocked(
				session,
				execution,
				signal,
			); err != nil {
				return nil, err
			}
			executionID := execution.ID
			frameIDs := make([]ProgramFrameID, 0, len(execution.ProgramFrames))
			for _, frame := range execution.ProgramFrames {
				frameIDs = append(frameIDs, frame.ID)
			}
			for _, frameID := range frameIDs {
				execution = mutableSessionExecution(session, executionID)
				if execution == nil || execution.State.Terminal() {
					break
				}
				frame := mutableFrame(execution, frameID)
				if frame == nil {
					continue
				}
				if frame.Status.Terminal() {
					continue
				}
				activity := Activity{
					ID:          ActivityID(r.newID()),
					Kind:        ActivityKindWorkflow,
					Visibility:  ActivityVisibilityAudit,
					CreatedAt:   r.now(),
					ExecutionID: execution.ID,
					FrameID:     frame.ID,
					Workflow: &WorkflowActivity{
						Phase:   WorkflowActivityPhaseSignal,
						Summary: command.Name,
						Output: jsonutil.MustCanonicalValue(struct {
							Correlation jsonutil.CanonicalValue `json:"correlation,omitempty"`
							Data        jsonutil.CanonicalValue `json:"data"`
						}{
							Correlation: command.Correlation.Clone(),
							Data:        command.Data.Clone(),
						}),
					},
				}
				if err := r.appendBudgetedActivityLocked(session, execution, activity); err != nil {
					return nil, err
				}
				if err := r.advanceFrameLocked(
					session,
					execution,
					frame.ID,
					ProgramEvent{Kind: ProgramEventActivity, ActivityID: activity.ID},
				); err != nil {
					return nil, err
				}
			}
			execution = mutableSessionExecution(session, executionID)
			if execution == nil {
				return nil, ErrExecutionNotFound
			}
			r.touchExecutionLocked(session, execution)
			return &CommandReceipt{
				CommandID:         command.Meta.ID,
				Accepted:          true,
				SessionID:         session.ID,
				ExecutionID:       execution.ID,
				SessionRevision:   workflowSessionRevision(session),
				ExecutionRevision: execution.Revision,
			}, nil
		},
	)
}

// AcceptTriggerEvent records one external event occurrence and routes it to
// durable Workflow trigger registrations in this Session. The trigger
// registry, deduplication facts, selected Execution, and queue state remain
// inside the Session document.
func (r *Runtime) AcceptTriggerEvent(
	ctx context.Context,
	command AcceptTriggerEventCommand,
) (*CommandReceipt, error) {
	return r.acceptTriggerEvent(ctx, command)
}

func (r *Runtime) ExecuteWorkItems(ctx context.Context, command ExecuteWorkItemsCommand) (*CommandReceipt, error) {
	return r.changeExecution(
		ctx,
		command.Meta,
		command.SessionID,
		command.ExecutionID,
		command,
		func(session *Session, execution *Execution) (*CommandReceipt, error) {
			for _, id := range command.WorkItemIDs {
				item := mutableWorkItem(execution, id)
				if item == nil || item.State != WorkItemStateReady {
					return &CommandReceipt{
						CommandID:   command.Meta.ID,
						SessionID:   session.ID,
						ExecutionID: execution.ID,
						Message:     "requested work item is not ready",
					}, nil
				}
				item.Requested = true
				item.UpdatedAt = r.now()
			}
			r.touchExecutionLocked(session, execution)
			return &CommandReceipt{
				CommandID:         command.Meta.ID,
				Accepted:          true,
				SessionID:         session.ID,
				ExecutionID:       execution.ID,
				SessionRevision:   workflowSessionRevision(session),
				ExecutionRevision: execution.Revision,
				WorkItemIDs:       append([]WorkItemID(nil), command.WorkItemIDs...),
			}, nil
		},
	)
}

func (r *Runtime) PauseExecution(ctx context.Context, command PauseExecutionCommand) (*CommandReceipt, error) {
	return r.setPaused(ctx, command.Meta, command.SessionID, command.ExecutionID, command, true)
}

func (r *Runtime) ResumeExecution(ctx context.Context, command ResumeExecutionCommand) (*CommandReceipt, error) {
	return r.setPaused(ctx, command.Meta, command.SessionID, command.ExecutionID, command, false)
}

func (r *Runtime) CancelExecution(ctx context.Context, command CancelExecutionCommand) (*CommandReceipt, error) {
	return r.changeExecution(
		ctx,
		command.Meta,
		command.SessionID,
		command.ExecutionID,
		command,
		func(session *Session, execution *Execution) (*CommandReceipt, error) {
			execution.Controls.CancellationRequested = true
			execution.State = ExecutionStateCancelling
			r.beginStoppingCleanupLocked(
				execution,
				&SanitizedError{
					Code:     "execution_cancelled",
					Category: ErrorCategoryCancellation,
					Message:  firstText(command.Reason, "execution was cancelled"),
				},
			)
			r.cancelOwnedChildExecutionsLocked(
				ctx,
				session,
				execution.ID,
				firstText(command.Reason, "execution was cancelled"),
			)
			executionID := execution.ID
			workItemIDs := make([]WorkItemID, 0, len(execution.WorkItems))
			for _, item := range execution.WorkItems {
				if item.State.Terminal() {
					continue
				}
				workItemIDs = append(workItemIDs, item.ID)
			}
			for _, workItemID := range workItemIDs {
				current := mutableSessionExecution(session, executionID)
				if current == nil {
					return nil, ErrExecutionNotFound
				}
				item := mutableWorkItem(current, workItemID)
				if item == nil || item.State.Terminal() {
					continue
				}
				r.cancelFrameWorkItemLocked(session, current, item)
			}
			execution = mutableSessionExecution(session, executionID)
			if execution == nil {
				return nil, ErrExecutionNotFound
			}

			rootFrames := make([]ProgramFrameID, 0, len(execution.ProgramFrames))

			for _, frame := range execution.ProgramFrames {
				if frame.ParentFrameID == "" &&
					!frame.Status.Terminal() &&
					!workflowFrameRunsCleanup(frame) {
					rootFrames = append(rootFrames, frame.ID)
				}
			}
			for _, frameID := range rootFrames {
				if err := r.cancelFrameTreeLocked(
					session,
					execution,
					frameID,
				); err != nil {
					return nil, err
				}
			}
			execution, err := r.finalizeExecutionSettlementLocked(
				ctx,
				session,
				executionID,
				nil,
			)
			if err != nil {
				return nil, err
			}
			if !execution.State.Terminal() {
				r.touchExecutionLocked(session, execution)
			}
			return &CommandReceipt{
				CommandID:         command.Meta.ID,
				Accepted:          true,
				SessionID:         session.ID,
				ExecutionID:       execution.ID,
				SessionRevision:   workflowSessionRevision(session),
				ExecutionRevision: execution.Revision,
			}, nil
		},
	)
}

func (r *Runtime) ResolveWait(ctx context.Context, command ResolveWaitCommand) (*CommandReceipt, error) {
	return r.acceptWaitResolution(ctx, command)
}

func (r *Runtime) GetSession(_ context.Context, id basesession.SessionID) (Session, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	if r.closed {
		return Session{}, ErrRuntimeClosed
	}
	session := r.sessions[id]
	if session == nil {
		return Session{}, ErrSessionNotFound
	}
	value := jsonutil.CloneJSONInValue(*session)
	normalizeLegacyBaseTurnAdmissions(&value)
	return value, nil
}

// FindCommandReceipt returns an already accepted receipt before a caller
// performs setup-owned preparation. It does not reserve a command or mutate
// Runtime state.
//
// Workflow wrappers use this method before source resolution. Message command
// paths use the same check before attachment admission. This lets an accepted
// duplicate replay after source files, selected Artifacts, or setup resources
// are no longer available.
func (r *Runtime) FindCommandReceipt(
	_ context.Context,
	sessionID basesession.SessionID,
	meta CommandMeta,
	payload any,
) (*CommandReceipt, bool, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	if r.closed {
		return nil, false, ErrRuntimeClosed
	}
	if session := r.sessions[sessionID]; session != nil {
		return r.commandReceiptLocked(session, meta, payload)
	}

	return nil, false, ErrSessionNotFound
}

func (r *Runtime) GetCommandReceipt(
	_ context.Context,
	sessionID basesession.SessionID,
	commandID basesession.CommandID,
) (*CommandReceipt, error) {
	if r == nil {
		return nil, ErrRuntimeClosed
	}

	r.mu.RLock()
	defer r.mu.RUnlock()
	if r.closed {
		return nil, ErrRuntimeClosed
	}
	session := r.sessions[sessionID]
	if session == nil {
		return nil, ErrSessionNotFound
	}
	for _, record := range session.WorkflowCommands {
		if record.ID != commandID {
			continue
		}
		receipt := jsonutil.CloneJSONInValue(record.Receipt)
		return &receipt, nil
	}
	return nil, ErrCommandReceiptNotFound
}

func (r *Runtime) Workflow(ctx context.Context, id basesession.SessionID) (WorkflowProjection, error) {
	session, err := r.GetSession(ctx, id)
	if err != nil {
		return WorkflowProjection{}, err
	}
	return BuildWorkflowProjection(session), nil
}

func workflowPendingCommandIDs(
	records []CommandRecord,
) []basesession.CommandID {
	output := make([]basesession.CommandID, 0)
	for _, record := range records {
		if !record.Receipt.Committed {
			output = append(output, record.ID)
		}
	}
	return output
}

func markWorkflowCommandReceipts(
	session *Session,
	commandIDs []basesession.CommandID,
	derivedIndexPending bool,
) {
	if session == nil || len(commandIDs) == 0 {
		return
	}
	for index := range session.WorkflowCommands {
		for _, id := range commandIDs {
			if session.WorkflowCommands[index].ID != id {
				continue
			}
			session.WorkflowCommands[index].Receipt.Committed = true
			session.WorkflowCommands[index].Receipt.DerivedIndexPending = derivedIndexPending
			break
		}
	}
}

func (r *Runtime) launchAsync(
	operation string,
	work func(),
	onPanic func(backgroundutil.PanicFailureError),
) {
	if r == nil {
		return
	}
	r.asyncMu.Lock()
	defer r.asyncMu.Unlock()
	if r.asyncClosing {
		return
	}
	backgroundutil.Launch(&r.asyncWG, operation, work, onPanic)
}

func (r *Runtime) launchWork(
	_ context.Context,
	sessionID basesession.SessionID,
	executionID ExecutionID,
	items []WorkItemID,
) {
	for _, itemID := range items {
		id := itemID
		r.launchAsync(
			"workflowsession WorkItem dispatch",
			func() {
				r.dispatchOne(r.lifecycleCtx, sessionID, executionID, id)
			},
			func(failure backgroundutil.PanicFailureError) {
				r.finishPanickedWork(sessionID, executionID, id, failure)
			},
		)
	}
}

func (r *Runtime) setPaused(
	ctx context.Context,
	meta CommandMeta,
	sessionID basesession.SessionID,
	executionID ExecutionID,
	payload any,
	paused bool,
) (*CommandReceipt, error) {
	return r.changeExecution(
		ctx,
		meta,
		sessionID,
		executionID,
		payload,
		func(session *Session, execution *Execution) (*CommandReceipt, error) {
			if execution.State.Terminal() {
				return &CommandReceipt{
					CommandID:   meta.ID,
					SessionID:   session.ID,
					ExecutionID: execution.ID,
					Message:     "execution is terminal",
				}, nil
			}
			execution.Controls.Paused = paused
			r.refreshExecutionStateLocked(execution)
			r.touchExecutionLocked(session, execution)
			return &CommandReceipt{
				CommandID:         meta.ID,
				Accepted:          true,
				SessionID:         session.ID,
				ExecutionID:       execution.ID,
				SessionRevision:   workflowSessionRevision(session),
				ExecutionRevision: execution.Revision,
			}, nil
		},
	)
}

func (r *Runtime) changeSession(
	ctx context.Context,
	meta CommandMeta,
	id basesession.SessionID,
	payload any,
	mutate func(*Session) (*CommandReceipt, error),
) (*CommandReceipt, error) {
	if meta.ID == "" {
		return nil, errors.New(errCommandIDRequired)
	}
	r.mu.Lock()
	defer func() {
		r.mu.Unlock()
	}()
	if r.closed {
		return nil, ErrRuntimeClosed
	}
	session := r.sessions[id]
	if session == nil {
		return nil, ErrSessionNotFound
	}
	if receipt, found, err := r.commandReceiptLocked(session, meta, payload); err != nil || found {
		return receipt, err
	}
	if message := expectedSessionRevision(session, meta); message != "" {
		return r.rejectLocked(session, meta, payload, message), nil
	}
	previous := jsonutil.CloneJSONInValue(*session)
	receipt, err := mutate(session)
	if err != nil || !receipt.Accepted {
		*session = previous
		return receipt, err
	}
	r.rememberCommandLocked(session, meta, payload, *receipt)
	if err := r.persistLocked(ctx, checkpointReasonSessionChanged, session); err != nil {
		*session = previous
		return nil, err
	}
	r.armSessionExecutionTimersLocked(ctx, session)
	r.publishLocked(ctx, session, "", RuntimeEventSessionChanged)
	return receipt, nil
}

func (r *Runtime) changeExecution(
	ctx context.Context,
	meta CommandMeta,
	sessionID basesession.SessionID,
	executionID ExecutionID,
	payload any,
	mutate func(*Session, *Execution) (*CommandReceipt, error),
) (*CommandReceipt, error) {
	if meta.ID == "" {
		return nil, errors.New(errCommandIDRequired)
	}
	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return nil, ErrRuntimeClosed
	}
	session, execution, err := r.executionLocked(sessionID, executionID)
	if err != nil {
		r.mu.Unlock()
		return nil, err
	}
	if receipt, found, err := r.commandReceiptLocked(session, meta, payload); err != nil || found {
		r.mu.Unlock()
		return receipt, err
	}
	if message := expectedExecutionRevision(session, execution, meta); message != "" {
		receipt := r.rejectLocked(session, meta, payload, message)
		r.mu.Unlock()
		return receipt, nil
	}
	previous := jsonutil.CloneJSONInValue(*session)
	receipt, err := mutate(session, execution)
	if err != nil || !receipt.Accepted {
		*session = previous
		r.mu.Unlock()
		return receipt, err
	}
	execution, err = r.finalizeExecutionSettlementLocked(
		ctx,
		session,
		executionID,
		nil,
	)
	if err != nil || execution == nil {
		*session = previous
		r.mu.Unlock()
		return nil, errors.New("execution disappeared during command mutation")
	}
	receipt.SessionID = session.ID
	receipt.ExecutionID = execution.ID
	receipt.SessionRevision = workflowSessionRevision(session)
	receipt.ExecutionRevision = execution.Revision
	r.rememberCommandLocked(session, meta, payload, *receipt)
	if err := r.persistLocked(ctx, checkpointReasonExecutionChanged, session); err != nil {
		*session = previous
		r.mu.Unlock()
		return nil, err
	}
	r.armSessionExecutionTimersLocked(ctx, session)
	r.publishLocked(ctx, session, execution.ID, RuntimeEventExecutionChanged)
	r.mu.Unlock()
	return receipt, nil
}

func (r *Runtime) advanceFrameLocked(
	session *Session,
	execution *Execution,
	frameID ProgramFrameID,
	event ProgramEvent,
) (err error) {
	if session == nil || execution == nil {
		return errors.New("program frame execution is unavailable")
	}

	parentExecutionID := execution.ID
	previousExecution := jsonutil.CloneJSONInValue(*execution)
	previousExecutionCount := len(session.Executions)
	previousTimelineLength := len(session.Timeline)
	previousConversationOwnership := jsonutil.CloneJSONInValue(*session).ConversationOwnership
	defer func() {
		if err != nil {
			if current := mutableSessionExecution(session, parentExecutionID); current != nil {
				*current = previousExecution
			}
			if len(session.Executions) > previousExecutionCount {
				session.Executions = session.Executions[:previousExecutionCount]
			}
			session.Timeline = session.Timeline[:previousTimelineLength]
			session.ConversationOwnership = previousConversationOwnership
		}
	}()

	frame := mutableFrame(execution, frameID)
	if frame == nil || frame.Status.Terminal() {
		return nil
	}
	reacquire := func() error {
		execution = mutableSessionExecution(session, parentExecutionID)
		if execution == nil {
			return errors.New(
				"program frame execution disappeared during transition",
			)
		}
		frame = mutableFrame(execution, frameID)
		if frame == nil {
			return errors.New(
				"program frame disappeared during transition",
			)
		}
		return nil
	}

	if event.Kind == ProgramEventWorkSettled {
		if handled, forkErr := r.settleForkBoundaryLocked(
			session,
			execution,
			frame,
			event,
		); handled {
			return forkErr
		}
		if handled, joinErr := r.settleJoinBoundaryLocked(
			session,
			execution,
			frame,
			event,
		); handled {
			return joinErr
		}
	}
	interpreter := r.interpreterLocked(frame.Program)
	if interpreter == nil {
		return fmt.Errorf("interpreter %q is unavailable", frame.Program.InterpreterID)
	}
	if event.At.IsZero() {
		event.At = r.now()
	}
	transition, err := interpreter.Advance(
		jsonutil.CloneJSONInValue(*frame),
		jsonutil.CloneJSONInValue(*execution),
		event,
	)
	if err != nil {
		return err
	}
	if err := interpreter.ValidateState(transition.State); err != nil {
		return err
	}
	now := r.now()
	frame.State = transition.State
	frame.UpdatedAt = now
	if transition.Status != nil {
		frame.Status = *transition.Status
	}
	if frame.Program.InterpreterID == WorkflowInterpreterID {
		if _, workflowState, decodeErr := decodeWorkflowProgram(*frame); decodeErr == nil {
			if frame.Evaluation == nil {
				frame.Evaluation = &EvaluationBoundary{}
			}
			frame.Evaluation.DeclarationPath = firstText(
				workflowState.PendingDeclarationPath,
				frame.DeclarationPath,
			)
			frame.Evaluation.LogicalTime = workflowState.LogicalTime.UTC()
			frame.Evaluation.Messages = workflowState.Messages.Clone()
		}
	}
	frame.Output = transition.Output.Clone()
	if transition.Error != nil {
		frame.Error = transition.Error
	}
	if frame.Status == ProgramFrameStateCompleted &&
		transition.Error == nil &&
		frame.Receipt == nil {
		frame.Receipt = frameTerminalReceipt(
			*execution,
			event,
			frame.ID,
			now,
		)
	}
	reconciliationFailures, err := r.applyReconciliationSettlementsLocked(
		session,
		execution,
		transition.Reconciliations,
	)
	if err != nil {
		return err
	}
	if err := reacquire(); err != nil {
		return err
	}
	if err := r.applyCompensationSettlementsLocked(
		execution,
		transition.Compensations,
	); err != nil {
		return err
	}
	if err := reacquire(); err != nil {
		return err
	}
	for _, activity := range transition.Activities {
		if err := r.reserveActivityBudgetLocked(execution, activity); err != nil {
			return err
		}
		if activity.ID == "" {
			activity.ID = ActivityID(r.newID())
		}
		if activity.CreatedAt.IsZero() {
			activity.CreatedAt = r.now()
		}
		activity.ExecutionID = execution.ID
		activity.FrameID = frame.ID
		session.Timeline = append(session.Timeline, activity)
	}
	parentRunsCleanup := frame.Cleanup || workflowFrameRunsCleanup(*frame)
	if parentRunsCleanup {
		for index := range transition.Frames {
			transition.Frames[index].Cleanup = true
			transition.Frames[index].Deadline = r.cleanupOperationDeadlineLocked(
				*execution,
				transition.Frames[index].Deadline,
			)
		}
		for index := range transition.WorkItems {
			transition.WorkItems[index].Cleanup = true
			transition.WorkItems[index].Deadline = r.cleanupOperationDeadlineLocked(
				*execution,
				transition.WorkItems[index].Deadline,
			)
		}
	}
	if len(transition.Frames) != 0 {
		forkDependencies := childCallForkDependencies(
			transition.Frames,
			transition.WorkItems,
		)
		if err := r.deferFrameForkLocked(
			execution,
			frame,
			transition.Frames,
			transition.ContinueParent,
			transition.ForkClaims,
			forkDependencies,
		); err != nil {
			return err
		}
		transition.Frames = nil
		transition.ContinueParent = false
	}
	for _, intent := range transition.WorkItems {
		itemBudget, budgetErr := workItemBudgetForFrame(
			*execution,
			*frame,
			intent.Budget,
		)
		if budgetErr != nil {
			return budgetErr
		}
		now := r.now()
		item := WorkItem{
			ID:               intent.ID,
			FrameID:          frame.ID,
			Type:             intent.Type,
			OriginWorkItemID: intent.OriginWorkItemID,
			State:            WorkItemStateReady,
			Claims: append(
				[]ResourceClaim(nil),
				intent.Claims...,
			),
			ProgramPath:          intent.ProgramPath,
			DeclarationPath:      firstText(intent.DeclarationPath, frame.DeclarationPath),
			Deadline:             earlierDeadline(frame.Deadline, intent.Deadline),
			Effect:               intent.Effect,
			Retry:                cloneWorkflowRetryPolicy(intent.Retry),
			Automatic:            intent.Automatic,
			Dependencies:         append([]WorkItemID(nil), intent.Dependencies...),
			Budget:               itemBudget,
			BudgetScopeID:        firstText(intent.BudgetScopeID, frame.BudgetScopeID),
			Cleanup:              intent.Cleanup,
			Evaluation:           cloneEvaluationBoundary(intent.Evaluation),
			SagaID:               intent.SagaID,
			CompensationPolicy:   intent.CompensationPolicy,
			RetainClaimsForFrame: intent.RetainClaimsForFrame,
			Ports:                bindWorkPortPlans(intent.Ports, frame.ID),
			Input:                intent.Input,
			PortInputs:           clonePortInputs(intent.PortInputs),
			CreatedAt:            now,
			UpdatedAt:            now,
			Usage:                ExecutionBudgetUsage{},
		}
		if item.ID == "" {
			item.ID = WorkItemID(r.newID())
		}
		if item.Type == WorkItemTypeBaseTurn {
			if err := r.initializeBaseTurnWorkLocked(execution, &item); err != nil {
				return err
			}
		}

		item.Ports = bindWorkPortPlans(intent.Ports, frame.ID)
		item.EffectPlan = cloneEffectPlan(intent.EffectPlan)
		if mutableWorkItem(execution, item.ID) != nil {
			return fmt.Errorf(
				"work item %q already exists in execution",
				item.ID,
			)
		}
		if err := item.Validate(); err != nil {
			return err
		}
		execution.WorkItems = append(execution.WorkItems, item)
		stored := &execution.WorkItems[len(execution.WorkItems)-1]
		if err := r.markCompensationIntentLocked(execution, stored); err != nil {
			return err
		}
		frame = mutableFrame(execution, frameID)
		if frame == nil {
			return errors.New("parent program frame disappeared while adding work")
		}
		frame.WorkItemIDs = append(frame.WorkItemIDs, item.ID)
		if item.Type == WorkItemTypeBaseTurn &&
			item.Input.BaseTurn != nil &&
			item.Input.BaseTurn.Handoff != nil {
			if err := r.applyBaseTurnHandoffLocked(
				session,
				execution,
				frame,
				item,
				*item.Input.BaseTurn.Handoff,
			); err != nil {
				return err
			}
		}
	}
	if err := r.cancelChildFramesLocked(
		session,
		execution,
		frameID,
		transition.CancelChildPaths,
	); err != nil {
		return err
	}
	if err := reacquire(); err != nil {
		return err
	}
	if err := r.cancelChildFrameIDsLocked(
		session,
		execution,
		frameID,
		transition.CancelChildFrameIDs,
	); err != nil {
		return err
	}
	if err := reacquire(); err != nil {
		return err
	}
	if err := r.cancelWorkItemsLocked(
		session,
		execution,
		frameID,
		transition.CancelWorkItemIDs,
	); err != nil {
		return err
	}
	if err := reacquire(); err != nil {
		return err
	}
	if err := r.cancelChildExecutionIDsLocked(
		context.Background(),
		session,
		execution,
		frameID,
		transition.CancelChildExecutionIDs,
		workflowChildCancelled,
	); err != nil {
		return err
	}
	if err := reacquire(); err != nil {
		return err
	}
	if transition.ContinueParent {
		if transition.ReleaseFrameClaims {
			released := r.releaseFrameResourcesLocked(execution, frame.ID)
			r.wakeResourceWaitersLocked(execution, released)
		}

		frame = mutableFrame(execution, frameID)
		if frame == nil {
			return errors.New(
				"parent program frame disappeared during continuation",
			)
		}
		if !frame.Status.Terminal() {
			return r.advanceFrameLocked(
				session,
				execution,
				frameID,
				ProgramEvent{Kind: ProgramEventContinue},
			)
		}
	}
	for _, workItemID := range reconciliationFailures {
		r.advanceSettledWorkLocked(
			session,
			execution,
			frameID,
			workItemID,
		)
		if err := reacquire(); err != nil {
			return err
		}
	}
	if err := reacquire(); err != nil {
		return err
	}
	if frame.Status.Terminal() {
		released := r.releaseFrameResourcesLocked(execution, frame.ID)
		r.wakeResourceWaitersLocked(execution, released)
	}
	if transition.ReleaseFrameClaims && !frame.Status.Terminal() {
		released := r.releaseFrameResourcesLocked(execution, frame.ID)
		r.wakeResourceWaitersLocked(execution, released)
	}
	if frame.Status == ProgramFrameStateCompleted {
		deliveryErr := r.deliverFramePortsLocked(session, execution, frame)
		if err := reacquire(); err != nil {
			return err
		}
		if deliveryErr != nil {
			frame.Status = ProgramFrameStateFailed
			frame.Error = portPlanError(
				"port_delivery_failed",
				deliveryErr.Error(),
			)
			frame.UpdatedAt = r.now()
		}
	}
	if frame.Status.Terminal() && frame.ParentFrameID != "" {
		r.wakeCompletionFrameWaitsLocked(session, execution, *frame)
		return r.queueChildJoinLocked(
			session,
			execution,
			frame.ParentFrameID,
			frame.ID,
		)
	}
	r.beginFailureDrivenCleanupLocked(execution, frame.Error)
	execution = mutableSessionExecution(session, parentExecutionID)
	if execution == nil {
		return errors.New("program frame execution disappeared after cleanup classification")
	}
	if err := r.settlePendingFrameCancellationsLocked(session, execution); err != nil {
		return err
	}
	wasTerminal := execution.State.Terminal()
	r.refreshExecutionStateLocked(execution)
	if !wasTerminal && execution.State.Terminal() {
		r.settleTerminalExecutionLocked(session, execution)
	}
	return nil
}

func frameTerminalReceipt(
	execution Execution,
	event ProgramEvent,
	frameID ProgramFrameID,
	now time.Time,
) *ExternalReceipt {
	if event.Kind == ProgramEventWorkSettled {
		item := executionWorkItem(execution, event.WorkItemID)
		if item != nil &&
			item.FrameID == frameID &&
			item.Output != nil &&
			item.Output.Receipt != nil {
			value := *item.Output.Receipt
			return &value
		}
	}

	return &ExternalReceipt{
		System:      frameReceiptSystem,
		Reference:   string(frameID),
		ConfirmedAt: now,
		EffectState: EffectStateNotApplicable,
	}
}

func (r *Runtime) dispatchOne(
	ctx context.Context,
	sessionID basesession.SessionID,
	executionID ExecutionID,
	itemID WorkItemID,
) {
	r.mu.RLock()
	session, execution, err := r.executionLocked(sessionID, executionID)
	baseTurn := err == nil &&
		execution != nil &&
		mutableWorkItem(execution, itemID) != nil &&
		mutableWorkItem(execution, itemID).Type == WorkItemTypeBaseTurn
	r.mu.RUnlock()
	if session != nil && baseTurn {
		r.dispatchBaseTurn(ctx, sessionID, executionID, itemID)
		return
	}
	r.dispatchBoundWork(ctx, sessionID, executionID, itemID)
}

func (r *Runtime) dispatchBoundWork(
	ctx context.Context,
	sessionID basesession.SessionID,
	executionID ExecutionID,
	itemID WorkItemID,
) {
	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return
	}
	session, execution, err := r.executionLocked(sessionID, executionID)
	if err != nil {
		r.mu.Unlock()
		return
	}
	item := mutableWorkItem(execution, itemID)
	if item == nil || item.State != WorkItemStateReady ||
		!r.dispatchAllowedForWorkLocked(*execution, *item) ||
		(!item.Automatic && !item.Requested) ||
		unresolvedDependencies(*execution, *item) {
		r.mu.Unlock()
		return
	}
	previous, dispatchReady := r.preflightWorkDispatchLocked(
		ctx,
		session,
		execution,
		item,
		func() error {
			return r.stageWorkPortInputsLocked(session, execution, item)
		},
	)
	if !dispatchReady {
		r.mu.Unlock()
		return
	}
	if item.Type == WorkItemTypeEmit {
		r.mu.Unlock()
		r.dispatchEmit(ctx, sessionID, executionID, itemID)
		return
	}
	prebound, hasPrebound := r.privateBindings[item.ID]
	item.State = WorkItemStateBinding
	item.UpdatedAt = r.now()
	r.touchExecutionLocked(session, execution)
	if err := r.persistLocked(ctx, checkpointReasonWorkBinding, session); err != nil {
		*session = previous
		r.mu.Unlock()
		return
	}
	bindCtx, cancelBinding := r.workContext(
		r.effectiveWorkDeadlineLocked(*execution, *item),
	)
	r.cancels[item.ID] = cancelBinding
	defer cancelBinding()
	request := WorkDispatchRequest{
		Session:   jsonutil.CloneJSONInValue(*session),
		Execution: jsonutil.CloneJSONInValue(*execution),
		WorkItem:  *item,
	}
	portErr := r.validatePortPlansForDispatch(bindCtx, request)
	r.mu.Unlock()
	if portErr != nil {
		r.mu.Lock()
		session, execution, lookupErr := r.executionLocked(sessionID, executionID)
		if lookupErr == nil {
			current := mutableWorkItem(execution, itemID)
			if current != nil && current.State == WorkItemStateBinding {
				execution = r.settleUndispatchedWorkLocked(
					session,
					execution,
					current,
					WorkItemStateBlocked,
					portPlanError(
						"port_adapter_unavailable",
						portErr.Error(),
					),
					true,
				)
				if execution != nil {
					_ = r.commitTerminalMutationLocked(
						ctx,
						session,
						execution.ID,
						checkpointReasonPortBindingUnavailable,
						RuntimeEventWorkChanged,
					)
				}
			}
		}
		r.mu.Unlock()
		return
	}
	var (
		bound   BindResult
		bindErr error
	)
	if hasPrebound {
		bound = BindResult{SemanticBinding: prebound.SemanticBinding, Private: prebound.Private}
	} else {
		bound, bindErr = r.deps.Binder.BindWork(bindCtx, request)
	}

	r.mu.Lock()
	defer r.mu.Unlock()
	if r.closed {
		return
	}
	session, execution, err = r.executionLocked(sessionID, executionID)
	if err != nil {
		return
	}
	delete(r.cancels, itemID)
	item = mutableWorkItem(execution, itemID)
	if item == nil || item.State != WorkItemStateBinding {
		return
	}
	if !r.dispatchAllowedForWorkLocked(*execution, *item) {
		revertSnapshot := jsonutil.CloneJSONInValue(*session)
		item.State = WorkItemStateReady
		item.UpdatedAt = r.now()
		released := r.releaseWorkResourcesLocked(execution, item.ID)
		r.wakeResourceWaitersLocked(execution, released)
		r.touchExecutionLocked(session, execution)
		if err := r.persistLocked(ctx, checkpointReasonWorkBindingReverted, session); err != nil {
			*session = revertSnapshot
			return
		}
		r.publishLocked(ctx, session, execution.ID, RuntimeEventWorkChanged)
		return
	}
	if deadline := r.effectiveWorkDeadlineLocked(*execution, *item); deadline != nil &&
		!r.now().Before(deadline.UTC()) {
		r.finishWorkLocked(session, execution, item, nil, WorkExecutionResult{
			Error: deadlineError(), Confirmed: true,
		})
		execution = mutableSessionExecution(session, executionID)
		if execution != nil {
			_ = r.commitTerminalMutationLocked(
				ctx, session, execution.ID, checkpointReasonWorkDeadlineElapsed, RuntimeEventWorkChanged,
			)
		}
		return
	}
	if bindErr != nil {
		delete(r.privateBindings, item.ID)
		failure := ClassifyDomainError(
			bindErr, "runtime_binding_failed", ErrorCategoryExecution,
		)
		execution = r.settleUndispatchedWorkLocked(
			session,
			execution,
			item,
			WorkItemStateBlocked,
			failure,
			true,
		)
		if execution != nil {
			_ = r.commitTerminalMutationLocked(
				ctx, session, execution.ID, checkpointReasonWorkBlocked, RuntimeEventWorkChanged,
			)
		}
		return
	}
	if bound.ImmediateOutput != nil {
		delete(r.privateBindings, item.ID)
		item.Binding = &bound.SemanticBinding
		r.finishWorkLocked(
			session,
			execution,
			item,
			activeAttempt(execution, item.ID),
			WorkExecutionResult{
				Output:      bound.ImmediateOutput,
				Confirmed:   true,
				EffectState: bound.ImmediateEffectState,
			},
		)
		_ = r.commitTerminalMutationLocked(
			ctx,
			session,
			executionID,
			checkpointReasonWorkFinished,
			RuntimeEventWorkChanged,
		)
		return
	}
	if err := bound.SemanticBinding.Validate(); err != nil {
		r.finishWorkLocked(session, execution, item, nil, WorkExecutionResult{
			Error: &SanitizedError{
				Code: "invalid_semantic_binding", Category: ErrorCategoryValidation,
				Message: err.Error(),
			},
			Confirmed: true,
		})
		_ = r.commitTerminalMutationLocked(
			ctx,
			session,
			executionID,
			checkpointReasonWorkBindingInvalid,
			RuntimeEventWorkChanged,
		)
		return
	}
	if bound.Wait != nil {
		if item.Type == WorkItemTypeChildCall {
			if err := r.beginChildCallAttemptLocked(execution, item); err != nil {
				failure, found := budgetFailure(err)
				if !found {
					failure = &SanitizedError{
						Code:     budgetErrorCode,
						Category: ErrorCategoryLimit,
						Message:  err.Error(),
					}
				}
				r.blockWorkForBudgetLocked(
					ctx,
					session,
					execution,
					item,
					failure,
					checkpointReasonChildCallBudgetBlocked,
				)
				return
			}
		}
		effectiveDeadline := r.effectiveWorkDeadlineLocked(*execution, *item)
		bound.Wait.Deadline = earlierDeadline(
			bound.Wait.Deadline,
			effectiveDeadline,
		)
		now := r.now()
		wait := mutableWait(execution, item.WaitID)
		resumeAcceptedIntent := wait != nil &&
			wait.Status == WaitStatusPending &&
			wait.ResolutionIntent != nil
		if resumeAcceptedIntent {
			wait.Status = WaitStatusResolving
			wait.Request = *bound.Wait
			wait.UpdatedAt = now
		} else {
			value := Wait{
				ID:         basesession.WaitID(r.newID()),
				WorkItemID: item.ID,
				Status:     WaitStatusPending,
				Request:    *bound.Wait,
				CreatedAt:  now,
				UpdatedAt:  now,
			}
			execution.Waits = append(execution.Waits, value)
			wait = &execution.Waits[len(execution.Waits)-1]
		}
		item.State = WorkItemStateWaiting
		item.WaitID = wait.ID
		item.Binding = &bound.SemanticBinding
		item.UpdatedAt = now
		r.wakeResourceWaitersLocked(execution, nil)
		r.privateWaits[wait.ID] = bound.Private
		r.touchExecutionLocked(session, execution)
		if !resumeAcceptedIntent {
			r.appendWaitActivityLocked(session, execution, *wait)

			if err := r.resolveReadyWaitLocked(session, execution, wait.ID); err != nil {
				storedWait := mutableWait(execution, wait.ID)
				if storedWait != nil {
					storedWait.Status = WaitStatusInvalid
					storedWait.Error = &SanitizedError{
						Code:     "wait_replay_failed",
						Category: ErrorCategoryExecution,
						Message:  err.Error(),
					}
					storedWait.UpdatedAt = r.now()
				}
				item.WaitID = ""
				delete(r.privateWaits, wait.ID)
				r.finishWorkLocked(
					session,
					execution,
					item,
					nil,
					WorkExecutionResult{
						Error: &SanitizedError{
							Code:     "wait_replay_failed",
							Category: ErrorCategoryExecution,
							Message:  err.Error(),
						},
						Confirmed: true,
					},
				)
			}
		}

		if finalized, finalizeErr := r.finalizeExecutionSettlementLocked(
			ctx,
			session,
			executionID,
			nil,
		); finalizeErr == nil && finalized != nil {
			r.touchExecutionLocked(session, finalized)
		}
		if err := r.persistLocked(ctx, checkpointReasonWaitRequested, session); err != nil {
			return
		}
		r.armSessionExecutionTimersLocked(ctx, session)
		r.publishLocked(ctx, session, execution.ID, RuntimeEventWaitChanged)
		if resumeAcceptedIntent {
			r.launchAcceptedWaitResolution(ctx, session.ID, execution.ID, wait.ID)
		}
		return
	}
	previous = jsonutil.CloneJSONInValue(*session)
	if err := r.startDispatchedLocked(
		ctx,
		session,
		execution,
		item,
		BoundWork{SemanticBinding: bound.SemanticBinding, Private: bound.Private},
	); err != nil {
		*session = previous
		currentSession, currentExecution, lookupErr := r.executionLocked(
			sessionID,
			executionID,
		)
		if lookupErr != nil {
			return
		}
		currentItem := mutableWorkItem(currentExecution, itemID)
		if currentItem == nil || currentItem.State != WorkItemStateBinding {
			return
		}
		if failure, found := budgetFailure(err); found {
			r.blockWorkForBudgetLocked(
				ctx,
				currentSession,
				currentExecution,
				currentItem,
				failure,
				checkpointReasonWorkBudgetBlocked,
			)
			return
		}
		reverted := jsonutil.CloneJSONInValue(*currentSession)
		currentItem.State = WorkItemStateReady
		currentItem.UpdatedAt = r.now()
		r.touchExecutionLocked(currentSession, currentExecution)
		if persistErr := r.persistLocked(
			ctx,
			checkpointReasonWorkDispatchReverted,
			currentSession,
		); persistErr != nil {
			*currentSession = reverted
			return
		}
		r.publishLocked(ctx, currentSession, currentExecution.ID, RuntimeEventWorkChanged)
		return
	}
	r.publishLocked(ctx, session, execution.ID, RuntimeEventWorkChanged)
	r.launchAsync(
		"workflowsession WorkItem execution",
		func() {
			r.executeOne(
				r.lifecycleCtx,
				sessionID,
				executionID,
				item.ID,
				request,
				BoundWork{SemanticBinding: bound.SemanticBinding, Private: bound.Private},
			)
		},
		func(failure backgroundutil.PanicFailureError) {
			r.finishPanickedWork(sessionID, executionID, item.ID, failure)
		},
	)
}

func (r *Runtime) preflightWorkDispatchLocked(
	ctx context.Context,
	session *Session,
	execution *Execution,
	item *WorkItem,
	prepare func() error,
) (Session, bool) {
	if !r.reserveWorkStepLocked(ctx, session, execution, item) {
		return Session{}, false
	}
	if !item.Cleanup && !r.workConcurrencyAvailableLocked(*execution, *item) {
		previous := jsonutil.CloneJSONInValue(*session)
		r.setBudgetConcurrencyWaitingLocked(item)
		r.touchExecutionLocked(session, execution)
		if err := r.persistLocked(
			ctx,
			checkpointReasonWorkConcurrencyWaiting,
			session,
		); err != nil {
			*session = previous
			return Session{}, false
		}
		r.publishLocked(ctx, session, execution.ID, RuntimeEventWorkChanged)
		return Session{}, false
	}
	if budgetErr := r.checkDispatchBudgetLocked(*execution, *item); budgetErr != nil {
		failure, found := budgetFailure(budgetErr)
		if !found {
			failure = &SanitizedError{
				Code:     budgetErrorCode,
				Category: ErrorCategoryLimit,
				Message:  budgetErr.Error(),
			}
		}
		r.blockWorkForBudgetLocked(
			ctx,
			session,
			execution,
			item,
			failure,
			checkpointReasonWorkBudgetBlocked,
		)
		return Session{}, false
	}
	if prepare != nil {
		if err := prepare(); err != nil {
			execution = r.settleUndispatchedWorkLocked(
				session,
				execution,
				item,
				WorkItemStateBlocked,
				portPlanError("port_input_invalid", err.Error()),
				true,
			)
			if execution != nil {
				_ = r.commitTerminalMutationLocked(
					ctx,
					session,
					execution.ID,
					checkpointReasonPortInputBlocked,
					RuntimeEventWorkChanged,
				)
			}
			return Session{}, false
		}
	}

	previous := jsonutil.CloneJSONInValue(*session)
	acquired, reason, wakeAt, resourceErr := r.acquireWorkResourcesLocked(
		execution,
		item,
	)
	if resourceErr != nil {
		failure := &SanitizedError{
			Code:     "resource_claim_invalid",
			Category: ErrorCategoryValidation,
			Message:  resourceErr.Error(),
		}
		execution = r.settleUndispatchedWorkLocked(
			session,
			execution,
			item,
			WorkItemStateBlocked,
			failure,
			true,
		)
		if execution == nil ||
			!r.commitTerminalMutationLocked(
				ctx,
				session,
				execution.ID,
				checkpointReasonResourceClaimInvalid,
				RuntimeEventWorkChanged,
			) {
			*session = previous
		}
		return Session{}, false
	}
	if !acquired {
		r.setResourceWaitingLocked(item, reason, wakeAt)
		r.touchExecutionLocked(session, execution)
		if err := r.persistLocked(ctx, checkpointReasonResourceWait, session); err != nil {
			*session = previous
			return Session{}, false
		}
		r.armResourceWaitLocked(ctx, session.ID, execution.ID, *item)
		r.publishLocked(ctx, session, execution.ID, RuntimeEventWorkChanged)
		return Session{}, false
	}
	return previous, true
}

func (r *Runtime) reserveWorkStepLocked(
	ctx context.Context,
	session *Session,
	execution *Execution,
	item *WorkItem,
) bool {
	if item == nil || item.StepExecutionReserved {
		return item != nil
	}
	if err := r.reserveStepExecutionLocked(execution, item); err != nil {
		failure, found := budgetFailure(err)
		if !found {
			failure = &SanitizedError{
				Code:     budgetErrorCode,
				Category: ErrorCategoryLimit,
				Message:  err.Error(),
			}
		}
		r.blockWorkForBudgetLocked(
			ctx,
			session,
			execution,
			item,
			failure,
			checkpointReasonWorkStepBudgetBlocked,
		)
		return false
	}
	item.StepExecutionReserved = true
	return true
}

func (r *Runtime) blockWorkForBudgetLocked(
	ctx context.Context,
	session *Session,
	execution *Execution,
	item *WorkItem,
	failure *SanitizedError,
	reason CheckpointReason,
) {
	if session == nil || execution == nil || item == nil || failure == nil {
		return
	}

	execution = r.settleUndispatchedWorkLocked(
		session,
		execution,
		item,
		WorkItemStateBlocked,
		failure,
		true,
	)
	if execution == nil {
		return
	}
	_ = r.commitTerminalMutationLocked(
		ctx,
		session,
		execution.ID,
		reason,
		RuntimeEventWorkChanged,
	)
}

func (r *Runtime) startDispatchedLocked(
	ctx context.Context,
	session *Session,
	execution *Execution,
	item *WorkItem,
	bound BoundWork,
) error {
	now := r.now()

	attemptDeadlineValue, err := r.effectiveAttemptDeadlineLocked(
		*execution,
		*item,
		now,
	)
	if err != nil {
		return err
	}
	if deadline := r.effectiveWorkDeadlineLocked(*execution, *item); deadline != nil &&
		!now.Before(deadline.UTC()) {
		return errors.New("work deadline elapsed before dispatch")
	}
	if err := r.reserveCallAttemptLocked(execution, item); err != nil {
		//nolint:errorlint // We are taking error val.
		if failure, ok := err.(*SanitizedError); ok {
			return failure
		}
		return err
	}

	attempt := Attempt{
		ID:             AttemptID(r.newID()),
		WorkItemID:     item.ID,
		State:          AttemptStateDispatched,
		Number:         nextAttempt(*execution, item.ID),
		IdempotencyKey: item.Effect.IdempotencyKey,
		EffectState:    effectStateForDispatch(item.Effect),
		StartedAt:      now,
		Deadline:       attemptDeadlineValue,
	}
	item.State = WorkItemStateDispatched
	item.EffectState = effectStateForDispatch(item.Effect)
	item.RetryState = nil
	item.Binding = &bound.SemanticBinding
	item.AttemptIDs = append(item.AttemptIDs, attempt.ID)
	item.DispatchedAt = &now
	item.UpdatedAt = now
	execution.Attempts = append(execution.Attempts, attempt)
	r.privateBindings[item.ID] = bound
	r.touchExecutionLocked(session, execution)
	return r.persistLocked(ctx, checkpointReasonWorkDispatched, session)
}

// beginChildCallAttemptLocked creates the durable outer call attempt before
// the WorkItem waits for its child frame. The child frame owns native domain
// execution. This boundary records orchestration effect facts only.
func (r *Runtime) beginChildCallAttemptLocked(
	execution *Execution,
	item *WorkItem,
) error {
	if execution == nil ||
		item == nil ||
		item.Type != WorkItemTypeChildCall ||
		activeAttempt(execution, item.ID) != nil {
		return nil
	}
	if err := r.reserveCallAttemptLocked(execution, item); err != nil {
		return err
	}

	now := r.now()
	attempt := Attempt{
		ID:             AttemptID(r.newID()),
		WorkItemID:     item.ID,
		State:          AttemptStateDispatched,
		Number:         nextAttempt(*execution, item.ID),
		IdempotencyKey: item.Effect.IdempotencyKey,
		EffectState:    effectStateForDispatch(item.Effect),
		StartedAt:      now,
		Deadline:       cloneTime(item.Deadline),
	}
	item.AttemptIDs = append(item.AttemptIDs, attempt.ID)
	item.EffectState = effectStateForDispatch(item.Effect)
	item.DispatchedAt = &now
	item.UpdatedAt = now
	execution.Attempts = append(execution.Attempts, attempt)
	return nil
}

func (r *Runtime) executeOne(
	ctx context.Context,
	sessionID basesession.SessionID,
	executionID ExecutionID,
	itemID WorkItemID,
	_req WorkDispatchRequest,
	bound BoundWork,
) {
	executionCtx, cancel := context.WithCancel(r.lifecycleCtx)
	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		cancel()
		return
	}
	session, execution, err := r.executionLocked(sessionID, executionID)
	if err != nil {
		r.mu.Unlock()
		cancel()
		return
	}
	item := mutableWorkItem(execution, itemID)
	cleanupDispatch := item != nil &&
		item.Cleanup &&
		r.cleanupDispatchAllowedLocked(*execution, *item)
	if item != nil &&
		item.State == WorkItemStateDispatched &&
		((execution.Controls.CancellationRequested && !cleanupDispatch) ||
			execution.State.Terminal() ||
			(!item.Cleanup &&
				item.Deadline != nil &&
				!r.now().Before(*item.Deadline))) {
		r.settleUnstartedAttemptLocked(ctx, session, execution, item)
		r.mu.Unlock()
		cancel()
		return
	}
	if item == nil || item.State != WorkItemStateDispatched ||
		(execution.Controls.CancellationRequested && !cleanupDispatch) ||
		execution.State.Terminal() {
		r.mu.Unlock()
		cancel()
		return
	}
	attempt := activeAttempt(execution, itemID)
	dispatchDeadline := r.effectiveWorkDeadlineLocked(*execution, *item)
	if attempt != nil {
		dispatchDeadline = earlierDeadline(
			dispatchDeadline,
			attempt.Deadline,
		)
	}
	if dispatchDeadline != nil {
		cancel()
		executionCtx, cancel = context.WithDeadline(
			r.lifecycleCtx,
			dispatchDeadline.UTC(),
		)
	}
	r.cancels[itemID] = cancel
	request := WorkDispatchRequest{
		Session:   jsonutil.CloneJSONInValue(*session),
		Execution: jsonutil.CloneJSONInValue(*execution),
		WorkItem:  *item,
	}
	request.PortStream = WorkPortStream{
		Emit: func(name string, value jsonutil.CanonicalValue) error {
			return r.appendWorkPortStream(
				ctx,
				sessionID,
				executionID,
				itemID,
				name,
				value,
			)
		},
	}

	r.mu.Unlock()
	result, err := r.deps.Binder.ExecuteWork(executionCtx, request, bound)
	cancel()
	if err != nil && result.Error == nil {
		result.Error = ClassifyDomainError(
			err,
			"external_execution_failed",
			ErrorCategoryExecution,
		)
	}

	r.mu.Lock()
	defer r.mu.Unlock()
	if r.closed {
		return
	}

	session, execution, err = r.executionLocked(sessionID, executionID)
	if err != nil {
		return
	}
	item = mutableWorkItem(execution, itemID)
	if item == nil || item.State != WorkItemStateDispatched {
		return
	}

	delete(r.cancels, itemID)
	delete(r.privateBindings, itemID)
	r.finishWorkLocked(session, execution, item, activeAttempt(execution, itemID), result)
	_ = r.commitTerminalMutationLocked(
		ctx,
		session,
		executionID,
		checkpointReasonWorkFinished,
		RuntimeEventWorkChanged,
	)
}

func (r *Runtime) finishWorkLocked(
	session *Session,
	execution *Execution,
	item *WorkItem,
	att *Attempt,
	result WorkExecutionResult,
) {
	executionID := execution.ID
	workItemID := item.ID
	result = normalizeWorkResult(*item, result)

	if item.Type == WorkItemTypeBaseTurn {
		r.cancelBaseTurnAttemptDeadlineLocked(
			session.ID, execution.ID, item.ID,
		)
	}
	now := r.now()
	item.Output = result.Output
	item.Error = result.Error
	item.CompletedAt = &now
	item.UpdatedAt = now

	if result.Error == nil &&
		result.Confirmed &&
		item.Output != nil {
		if err := r.deliverWorkPortsLocked(session, execution, item); err != nil {
			result.Error = portPlanError("port_delivery_failed", err.Error())
			item.Error = result.Error
		}
	}
	execution = mutableSessionExecution(session, executionID)
	if execution == nil {
		return
	}
	item = mutableWorkItem(execution, workItemID)
	if item == nil {
		return
	}
	attempt := activeAttempt(execution, workItemID)

	if execution.Controls.CancellationRequested &&
		!item.Cleanup &&
		(result.Confirmed || item.Effect.Kind == EffectKindRead) {
		item.State = WorkItemStateCancelled
		if attempt != nil {
			attempt.State = AttemptStateCancelled
			attempt.FinishedAt = &now
			attempt.Error = result.Error
			if result.Output != nil {
				attempt.Receipt = result.Output.Receipt
			}
		}
		recordEffectSettlement(item, attempt, result)
		r.settleBaseTurnHandoffLocked(session, item.Input.BaseTurn)
		if item.EffectState == EffectStateConfirmedApplied {
			if err := r.recordConfirmedEffectLocked(execution, item); err != nil {
				execution.Cleanup.Primary = appendCleanupCause(
					execution.Cleanup.Primary,
					SanitizedError{
						Code:     "effect_record_failed",
						Category: ErrorCategoryExecution,
						Message:  err.Error(),
					},
				)
			}
		}
		released := r.releaseWorkResourcesLocked(execution, item.ID)
		r.wakeResourceWaitersLocked(execution, released)
		r.cancelResourceWaitLocked(item.ID)
		r.advanceSettledWorkLocked(
			session,
			execution,
			item.FrameID,
			item.ID,
		)
		execution = mutableSessionExecution(session, executionID)
		if execution == nil {
			return
		}
		item = mutableWorkItem(execution, workItemID)
		if item == nil {
			return
		}
		r.wakeCompletionWorkWaitsLocked(session, execution, *item)
		execution, err := r.finalizeExecutionSettlementLocked(
			context.Background(),
			session,
			executionID,
			item.Error,
		)
		if err != nil || execution == nil {
			return
		}
		r.touchExecutionLocked(session, execution)
		return
	}

	if attempt != nil {
		attempt.FinishedAt = &now
		attempt.Error = result.Error
		attempt.Deadline = cloneTime(attempt.Deadline)
		if result.Output != nil {
			attempt.Receipt = result.Output.Receipt
		}
	}
	switch {
	case result.Confirmed &&
		result.Error == nil:
		item.State = WorkItemStateCompleted
		if attempt != nil {
			attempt.State = AttemptStateConfirmed
		}
		if attempt != nil {
			attempt.FinishedAt = &now
		}
	case result.Confirmed:
		item.State = WorkItemStateFailed
		if attempt != nil {
			attempt.State = AttemptStateFailed
		}
	case item.Effect.Kind == EffectKindRead:
		item.State = WorkItemStateFailed
		if attempt != nil {
			attempt.State = AttemptStateFailed
		}
		if item.Error == nil {
			item.Error = &SanitizedError{
				Code:    "confirmed_work_failed",
				Message: "a read-only work item completed without a confirmed output",
			}
		}
	case result.Error != nil &&
		result.Error.Category == ErrorCategoryUncertainty:
		item.State = WorkItemStateUncertain
		if attempt != nil {
			attempt.State = AttemptStateUncertain
		}
	default:
		item.State = WorkItemStateUncertain
		if attempt != nil {
			attempt.State = AttemptStateUncertain
		}
		if item.Error == nil {
			item.Error = &SanitizedError{
				Code:    "external_outcome_uncertain",
				Message: "external outcome was not durably confirmed",
			}
		}
	}

	recordEffectSettlement(item, attempt, result)
	if err := r.recordConfirmedEffectLocked(execution, item); err != nil {
		item.State = WorkItemStateFailed
		item.Error = portPlanError("effect_record_failed", err.Error())
	}

	if item.State.Terminal() {
		if item.RetainClaimsForFrame &&
			item.State == WorkItemStateCompleted {
			owner := item.FrameID
			if item.RetainClaimsForFrameID != "" {
				owner = item.RetainClaimsForFrameID
			}
			r.transferWorkResourcesToFrameLocked(
				execution,
				item.ID,
				owner,
			)
		} else {
			released := r.releaseWorkResourcesLocked(execution, item.ID)
			r.wakeResourceWaitersLocked(execution, released)
		}
		r.cancelResourceWaitLocked(item.ID)
	}

	if r.prepareRetryLocked(execution, item, attempt, now) {
		r.refreshExecutionStateLocked(execution)
		r.touchExecutionLocked(session, execution)
		return
	}
	if item.Type == WorkItemTypeBaseTurn &&
		item.State != WorkItemStateUncertain {
		r.settleBaseTurnHandoffLocked(
			session,
			item.Input.BaseTurn,
		)
	}

	if item.State == WorkItemStateUncertain &&
		r.reconciliationRequiredLocked(execution, item) {
		item.State = WorkItemStateReconciling
		item.CompletedAt = nil
		item.UpdatedAt = now
		r.advanceSettledWorkLocked(
			session,
			execution,
			item.FrameID,
			item.ID,
		)
	}

	if item.Type == WorkItemTypeTool &&
		item.Output != nil &&
		item.Output.Tool != nil &&
		r.reserveActivityBudgetLocked(execution, Activity{
			ExecutionID: execution.ID, FrameID: item.FrameID, WorkItemID: item.ID,
		}) == nil {
		session.Timeline = append(
			session.Timeline,
			Activity{
				ID:          ActivityID(r.newID()),
				Kind:        ActivityKindAction,
				Visibility:  ActivityVisibilityBoth,
				CreatedAt:   now,
				ExecutionID: execution.ID,
				FrameID:     item.FrameID,
				WorkItemID:  item.ID,
				Action: &ActionActivity{
					Title: firstText(
						item.Input.Tool.Invocation.Tool.DisplayName,
						item.Input.Tool.Invocation.Tool.Name,
					),
					Summary:    item.Output.Tool.Text,
					ActionKind: ActionKindTool,
					Outcome:    string(item.Output.Tool.Kind),
					Output:     item.Output.Tool.Structured.Clone(),
					Error:      item.Error,
					Receipt:    item.Output.Receipt,
				},
			},
		)
	}
	if item.State == WorkItemStateUncertain {
		if !execution.Controls.CancellationRequested {
			if err := r.recordUncertainWorkflowStepOutcomeLocked(
				execution,
				item,
			); err != nil {
				item.State = WorkItemStateFailed
				item.Error = &SanitizedError{
					Code:     "workflow_outcome_record_failed",
					Category: ErrorCategoryExecution,
					Message:  err.Error(),
				}
				r.advanceSettledWorkLocked(
					session,
					execution,
					item.FrameID,
					item.ID,
				)
			} else {
				r.addRecoveryWaitLocked(session, execution, item)
			}
		}
	} else {
		r.advanceSettledWorkLocked(
			session,
			execution,
			item.FrameID,
			item.ID,
		)
	}
	execution = mutableSessionExecution(session, executionID)
	if execution == nil {
		return
	}
	item = mutableWorkItem(execution, workItemID)
	if item == nil {
		return
	}
	r.wakeCompletionWorkWaitsLocked(session, execution, *item)
	execution, err := r.finalizeExecutionSettlementLocked(
		context.Background(),
		session,
		executionID,
		item.Error,
	)
	if err != nil || execution == nil {
		return
	}
	r.touchExecutionLocked(session, execution)
}

// resumeSagaCompensationFramesLocked wakes a pending Saga after any relevant
// WorkItem settles. This includes late confirmations after cancellation and
// ordinary effects that finish after the Saga body has already reached its
// primary failure boundary.
func (r *Runtime) resumeSagaCompensationFramesLocked(
	session *Session,
	execution *Execution,
) {
	if session == nil || execution == nil {
		return
	}

	frameIDs := make([]ProgramFrameID, 0)
	for _, frame := range execution.ProgramFrames {
		if frame.Status.Terminal() ||
			frame.Program.InterpreterID != WorkflowInterpreterID {
			continue
		}
		_, state, err := decodeWorkflowProgram(frame)
		if err != nil ||
			state.Pending == nil ||
			state.Pending.Kind != WorkflowPendingSaga ||
			state.Pending.Saga == nil ||
			state.Pending.Saga.PrimaryStatus == "" {
			continue
		}
		frameIDs = append(frameIDs, frame.ID)
	}

	for _, frameID := range frameIDs {
		current := mutableSessionExecution(session, execution.ID)
		if current == nil {
			return
		}
		_ = r.advanceFrameLocked(
			session,
			current,
			frameID,
			ProgramEvent{Kind: ProgramEventContinue},
		)
	}
}

func (r *Runtime) appendWaitActivityLocked(session *Session, execution *Execution, wait Wait) {
	session.Timeline = append(
		session.Timeline,
		Activity{
			ID:          ActivityID(r.newID()),
			Kind:        ActivityKindWait,
			Visibility:  ActivityVisibilityBoth,
			CreatedAt:   r.now(),
			ExecutionID: execution.ID,
			WorkItemID:  wait.WorkItemID,
			Wait: &WaitActivity{
				WaitID:  wait.ID,
				Status:  wait.Status,
				Summary: string(wait.Request.Summary),
			},
		},
	)
	if r.reserveActivityBudgetLocked(execution, session.Timeline[len(session.Timeline)-1]) != nil {
		session.Timeline = session.Timeline[:len(session.Timeline)-1]
	}
}

func (r *Runtime) addRecoveryWaitLocked(session *Session, execution *Execution, item *WorkItem) {
	now := r.now()
	wait := Wait{
		ID:         basesession.WaitID(r.newID()),
		WorkItemID: item.ID,
		Status:     WaitStatusPending,
		Request: WaitRequest{
			Kind: WaitKindRecovery,
			Summary: jsonutil.MustCanonicalValue(
				map[string]string{"message": "external work item outcome requires recovery review"},
			),
			AllowedResolutions: []WaitResolution{WaitResolutionContinue, WaitResolutionCancel},
		},
		CreatedAt: now,
		UpdatedAt: now,
	}
	execution.Waits = append(execution.Waits, wait)
	item.WaitID = wait.ID
	r.appendWaitActivityLocked(session, execution, wait)
}

func (r *Runtime) scheduleWaitDeadlineLocked(
	ctx context.Context,
	sessionID basesession.SessionID,
	executionID ExecutionID,
	wait Wait,
) {
	wakeAt := waitWakeAt(wait)
	if wakeAt == nil || wait.ID == "" || wait.Status != WaitStatusPending {
		return
	}
	r.cancelWaitDeadlineLocked(wait.ID)
	waitCtx, armed := r.armDueTimeLocked(waitDueTimeKey(wait.ID))
	if !armed {
		return
	}
	deadline := wakeAt.UTC()
	r.launchAsync(
		"workflowsession wait deadline",
		func() {
			r.expireAt(waitCtx, sessionID, executionID, wait.ID, deadline)
		},
		nil,
	)
}

func (r *Runtime) cancelWaitDeadlineLocked(waitID basesession.WaitID) {
	r.cancelDueTimeLocked(waitDueTimeKey(waitID))
}

func (r *Runtime) expireAt(
	ctx context.Context,
	sessionID basesession.SessionID,
	executionID ExecutionID,
	waitID basesession.WaitID,
	deadline time.Time,
) {
	delay := deadline.Sub(r.now())
	timer := time.NewTimer(max(delay, 0))
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return
	case <-timer.C:
	}

	r.mu.Lock()
	defer r.mu.Unlock()
	session, execution, err := r.executionLocked(sessionID, executionID)
	if err != nil {
		return
	}
	if r.closed {
		return
	}
	r.consumeDueTimeLocked(waitDueTimeKey(waitID))
	wait := mutableWait(execution, waitID)
	if wait == nil || wait.Status != WaitStatusPending {
		return
	}
	now := r.now()
	if r.settleTimerLocked(ctx, session, execution, wait, now) {
		return
	}
	if wait.Request.Deadline == nil || now.Before(*wait.Request.Deadline) {
		return
	}
	wait.Status = WaitStatusExpired
	wait.Error = deadlineError()
	wait.UpdatedAt = now
	item := mutableWorkItem(execution, wait.WorkItemID)
	delete(r.privateWaits, wait.ID)
	if item != nil && !item.State.Terminal() {
		item.WaitID = ""
		r.finishWorkLocked(
			session,
			execution,
			item,
			activeAttempt(execution, item.ID),
			WorkExecutionResult{
				Error:     wait.Error,
				Confirmed: true,
			},
		)
	}
	_ = r.commitTerminalMutationLocked(
		context.WithoutCancel(ctx),
		session,
		executionID,
		checkpointReasonWaitExpired,
		RuntimeEventWaitChanged,
	)
}

func (r *Runtime) finishPanickedWork(
	sessionID basesession.SessionID,
	executionID ExecutionID,
	itemID WorkItemID,
	failure backgroundutil.PanicFailureError,
) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.closed {
		return
	}
	session, execution, err := r.executionLocked(sessionID, executionID)
	if err != nil {
		return
	}
	item := mutableWorkItem(execution, itemID)
	if item == nil || item.State.Terminal() {
		return
	}

	result := WorkExecutionResult{
		Error: &SanitizedError{
			Code:    backgroundutil.PanicFailureCode,
			Message: failure.Error(),
		},
	}
	switch item.State {
	case WorkItemStateBinding:
		execution = r.settleUndispatchedWorkLocked(
			session,
			execution,
			item,
			WorkItemStateBlocked,
			result.Error,
			true,
		)
		if execution == nil {
			return
		}
	case WorkItemStateDispatched:
		r.finishWorkLocked(
			session,
			execution,
			item,
			activeAttempt(execution, item.ID),
			result,
		)
	default:
		return
	}
	execution = mutableSessionExecution(session, executionID)
	if execution == nil {
		return
	}
	item = mutableWorkItem(execution, itemID)
	if item == nil {
		return
	}
	r.wakeCompletionWorkWaitsLocked(session, execution, *item)
	execution = mutableSessionExecution(session, executionID)
	if execution == nil {
		return
	}
	delete(r.privateBindings, item.ID)
	if cancel := r.cancels[item.ID]; cancel != nil {
		cancel()
		delete(r.cancels, item.ID)
	}
	if !r.commitTerminalMutationLocked(
		context.Background(),
		session,
		execution.ID,
		checkpointReasonWorkPanicked,
		RuntimeEventWorkChanged,
	) {
		return
	}
}

func (r *Runtime) readyWorkLocked(execution Execution) []WorkItemID {
	if !r.executionDispatchAvailableLocked(execution) {
		return nil
	}

	values := []WorkItemID{}
	for _, item := range execution.WorkItems {
		if item.State == WorkItemStateReady && (item.Automatic || item.Requested) &&
			!unresolvedDependencies(execution, item) &&
			(r.dispatchAllowedForWorkLocked(execution, item) ||
				r.baseTurnAdmissionAllowedLocked(execution, item)) {
			values = append(values, item.ID)
		}
	}
	return values
}

func (r *Runtime) dispatchAllowedForWorkLocked(
	execution Execution,
	item WorkItem,
) bool {
	if !r.executionDispatchAvailableLocked(execution) {
		return false
	}

	if !execution.Controls.CancellationRequested {
		return true
	}
	return r.cleanupDispatchAllowedLocked(execution, item)
}

func (r *Runtime) refreshExecutionStateLocked(execution *Execution) {
	if execution == nil || execution.State.Terminal() {
		return
	}

	if outcome := r.frameOutcomeLocked(execution); outcome != nil {
		session := r.sessions[execution.SessionID]
		if session != nil && executionTerminalReadyLocked(session, *execution) {
			execution.Outcome = outcome
			switch outcome.Kind {
			case ExecutionOutcomeCancelled:
				execution.State = ExecutionStateCancelled
			case ExecutionOutcomeFailed:
				execution.State = ExecutionStateFailed
			default:
				execution.State = ExecutionStateCompleted
			}
			return
		}
	}

	if execution.Controls.CancellationRequested {
		if hasOutstandingCleanup(*execution) {
			execution.State = ExecutionStateRunning
			return
		}
		execution.State = ExecutionStateCancelling
		return
	}
	if execution.Controls.Paused {
		execution.State = ExecutionStatePaused
		return
	}
	for _, wait := range execution.Waits {
		if wait.Status == WaitStatusPending || wait.Status == WaitStatusResolving {
			execution.State = ExecutionStateWaiting
			return
		}
	}

	runnable := false
	for _, item := range execution.WorkItems {
		switch item.State {
		case WorkItemStateBinding, WorkItemStateDispatched:
			execution.State = ExecutionStateRunning
			return
		case WorkItemStateRetryWaiting:
			execution.State = ExecutionStateRunning
			return
		case WorkItemStateReady:
			if item.Automatic || item.Requested {
				runnable = true
			}
		case WorkItemStateResourceWaiting:
			execution.State = ExecutionStateWaiting
			return
		default:
		}
	}
	if runnable {
		execution.State = ExecutionStateRunning
		return
	}
	execution.State = ExecutionStateWaiting
}

func (r *Runtime) frameOutcomeLocked(execution *Execution) *ExecutionOutcome {
	if execution == nil {
		return nil
	}

	rootCount := 0
	allTerminal := true
	failed := false
	cancelled := false
	var terminalError *SanitizedError

	for _, frame := range execution.ProgramFrames {
		if frame.ParentFrameID != "" {
			continue
		}

		rootCount++
		if !frame.Status.Terminal() {
			allTerminal = false
			continue
		}
		switch frame.Status {
		case ProgramFrameStateFailed:
			failed = true
			if terminalError == nil {
				terminalError = cloneWorkflowSanitizedError(frame.Error)
			}
		case ProgramFrameStateCancelled:
			cancelled = true
			if terminalError == nil {
				terminalError = cloneWorkflowSanitizedError(frame.Error)
			}
		default:
		}
	}

	if rootCount == 0 || !allTerminal {
		return nil
	}
	if execution.Controls.CancellationRequested {
		cancelled = true
	}

	outcome := &ExecutionOutcome{
		Kind:        ExecutionOutcomeCompleted,
		CompletedAt: r.now(),
	}
	if cancelled {
		outcome.Kind = ExecutionOutcomeCancelled
		outcome.Code = workflowProgramFrameCancelledCode
		outcome.Message = workflowProgramFrameCancelMessage
		if execution.Cleanup.Primary != nil {
			outcome.Error = cloneWorkflowSanitizedError(execution.Cleanup.Primary)
			outcome.Code = firstText(outcome.Error.Code, outcome.Code)
			outcome.Message = firstText(outcome.Error.Message, outcome.Message)
		} else if terminalError != nil {
			outcome.Error = terminalError
		}
	} else if failed {
		outcome.Kind = ExecutionOutcomeFailed
		outcome.Code = workflowProgramFrameFailedCode
		outcome.Message = workflowProgramFrameFailedMessage
		if terminalError != nil {
			outcome.Error = terminalError
			outcome.Code = firstText(
				terminalError.Code,
				workflowProgramFrameFailedCode,
			)
			outcome.Message = firstText(
				terminalError.Message,
				workflowProgramFrameFailedMessage,
			)
		}
	}
	return outcome
}

func (r *Runtime) completeExecutionLocked(
	ctx context.Context,
	session *Session,
	execution *Execution,
	outcome ExecutionOutcome,
) {
	if !executionTerminalReadyLocked(session, *execution) {
		return
	}
	if outcome.Kind != ExecutionOutcomeCompleted && outcome.Error == nil &&
		execution.Cleanup.Primary != nil {
		outcome.Error = cloneWorkflowSanitizedError(execution.Cleanup.Primary)
		outcome.Code = firstText(outcome.Error.Code, outcome.Code)
		outcome.Message = firstText(outcome.Error.Message, outcome.Message)
	}
	if outcome.Error != nil {
		outcome.Error = cloneWorkflowSanitizedError(outcome.Error)
		if outcome.Code == "" {
			outcome.Code = outcome.Error.Code
		}
		if outcome.Message == "" {
			outcome.Message = outcome.Error.Message
		}
	}
	execution.Outcome = &outcome
	switch outcome.Kind {
	case ExecutionOutcomeCancelled:
		execution.State = ExecutionStateCancelled
	case ExecutionOutcomeFailed:
		execution.State = ExecutionStateFailed
	default:
		execution.State = ExecutionStateCompleted
	}
	r.settleTerminalExecutionLocked(session, execution)
	execution = mutableSessionExecution(session, execution.ID)
	if execution == nil {
		return
	}
	r.touchExecutionLocked(session, execution)
}

func (r *Runtime) executionLocked(
	sessionID basesession.SessionID,
	executionID ExecutionID,
) (*Session, *Execution, error) {
	session := r.sessions[sessionID]
	if session == nil {
		return nil, nil, ErrSessionNotFound
	}
	for index := range session.Executions {
		if session.Executions[index].ID == executionID {
			return session, &session.Executions[index], nil
		}
	}
	return nil, nil, ErrExecutionNotFound
}

func (r *Runtime) interpreterLocked(snapshot ProgramSnapshot) ProgramInterpreter {
	return r.interpreters[ProgramInterpreterKey(snapshot.InterpreterID, snapshot.InterpreterVersion)]
}

func (r *Runtime) persistLocked(ctx context.Context, reason CheckpointReason, session *Session) (err error) {
	if session == nil {
		return errors.New("cannot checkpoint a nil session")
	}

	// A prior terminal settlement can free a budget-concurrency slot without
	// releasing a named resource. Wake those durable waiters before building
	// the checkpoint candidate. The resulting Ready state is part of the same
	// authoritative committed Session mutation.
	for index := range session.Executions {
		execution := &session.Executions[index]
		if r.wakeResourceWaitersLocked(execution, nil) {
			r.touchExecutionLocked(session, execution)
		}
	}

	defer func() {
		if err != nil {
			r.checkpointPending[session.ID] = true
		} else {
			delete(r.checkpointPending, session.ID)
		}
	}()

	// Store owns durable aggregate validation. Runtime keeps only the
	// interpreter-specific state check below.
	snapshot := jsonutil.CloneJSONInValue(*session)
	commandIDs := workflowPendingCommandIDs(snapshot.WorkflowCommands)
	markWorkflowCommandReceipts(
		&snapshot,
		commandIDs,
		false,
	)
	snapshot.WorkflowEventSequence++

	for _, execution := range snapshot.Executions {
		for _, frame := range execution.ProgramFrames {
			interpreter := r.interpreterLocked(frame.Program)
			if interpreter == nil {
				return fmt.Errorf("interpreter %q unavailable", frame.Program.InterpreterID)
			}
			if frame.Status.Terminal() {
				continue
			}
			if err := interpreter.ValidateState(frame.State); err != nil {
				return err
			}
		}
	}
	checkpointErr := r.deps.Checkpoints.HandleCheckpoint(
		context.WithoutCancel(ctx),
		CheckpointView{
			Reason:     reason,
			Session:    snapshot,
			CommandIDs: commandIDs,
			CreatedAt:  r.now(),
		},
	)
	if checkpointErr != nil {
		var committed CheckpointCommitStatus
		if !errors.As(checkpointErr, &committed) ||
			committed == nil ||
			!committed.CheckpointCommitted() {
			return checkpointErr
		}
		markWorkflowCommandReceipts(
			session,
			commandIDs,
			workflowDerivedIndexPending(checkpointErr),
		)
		if errors.As(checkpointErr, &committed) &&
			committed != nil &&
			committed.CheckpointCommitted() {
			session.WorkflowEventSequence = snapshot.WorkflowEventSequence
		}
	} else {
		markWorkflowCommandReceipts(session, commandIDs, false)
		session.WorkflowEventSequence = snapshot.WorkflowEventSequence
	}

	// A prior failed checkpoint must not suppress ready-work selection after
	// this checkpoint has committed. Clear the barrier before the common
	// post-commit dispatcher computes readiness.
	delete(r.checkpointPending, session.ID)
	r.wakeRuntimeEventsLocked()

	// All normal command, settlement, retry, wait, resource, timer, trigger,
	// and port paths pass through persistLocked. This is the only normal
	// post-checkpoint ready-work launch boundary.
	r.scheduleCommittedFrameClosuresLocked(session)
	r.scheduleBaseTurnControlsLocked(ctx, session)
	if !r.closed && !r.restoring {
		r.launchReadyWork(
			context.WithoutCancel(ctx),
			session.ID,
			r.readyWorkForSessionLocked(session),
		)
	}
	return nil
}

func (r *Runtime) workflowEventLocked(
	session *Session,
	executionID ExecutionID,
	kind RuntimeEventKind,
) RuntimeEvent {
	hasPendingInput := session.PendingInput != nil
	pendingInputCommandID := basesession.CommandID("")
	pendingInputUpdatedAt := time.Time{}
	if session.PendingInput != nil {
		pendingInputCommandID = session.PendingInput.CommandID
		pendingInputUpdatedAt = session.PendingInput.UpdatedAt
	}

	event := RuntimeEvent{
		SessionID:   session.ID,
		ExecutionID: executionID,
		Sequence:    session.WorkflowEventSequence,
		Kind:        kind,
		At:          r.now(),
		Session: WorkflowSessionEventState{
			Revision:              session.Revision,
			WorkflowRevision:      session.WorkflowRevision,
			ConversationRevision:  session.Conversation.Revision,
			ConversationEpoch:     session.Conversation.Epoch,
			ConversationBoundary:  basesession.ConversationBoundaryForSession(session.Session),
			Title:                 session.Title,
			Owner:                 session.Owner,
			HasPendingInput:       hasPendingInput,
			PendingInputCommandID: pendingInputCommandID,
			PendingInputUpdatedAt: pendingInputUpdatedAt,
			Selection:             cloneWorkflowSelection(session.WorkflowSelection),
			Initialization:        cloneSessionInitialization(session.WorkflowInitialization),
			Closing:               jsonutil.CloneJSONInValue(session.Closing),
			ForegroundExecutionID: session.ForegroundExecutionID,
		},
	}
	if kind == RuntimeEventResponseTextDelta ||
		kind == RuntimeEventResponseThinkingDelta ||
		kind == RuntimeEventResponseCompleted ||
		kind == RuntimeEventResponseAppToolResult {
		return event
	}
	if executionID != "" {
		if execution := mutableSessionExecution(session, executionID); execution != nil {
			presentation := BuildExecutionPresentationForSession(
				*session,
				*execution,
				nil,
			)
			event.Execution = &presentation
		}
	}
	event.Activity = latestWorkflowEventActivity(*session, executionID)
	return event
}

// workflowEventWithComposerConfigurationLocked creates the sparse Composer
// configuration event form. Callers use it only for Session creation or a
// durable Session configuration change.
func (r *Runtime) workflowEventWithComposerConfigurationLocked(
	session *Session,
	executionID ExecutionID,
	kind RuntimeEventKind,
) RuntimeEvent {
	event := r.workflowEventLocked(session, executionID, kind)
	configuration := BuildSessionComposerConfigurationPresentation(
		session.Defaults,
	)
	event.Session.ComposerConfiguration = &configuration
	return event
}

func (r *Runtime) publishRuntimeEventLocked(
	_ context.Context,
	event RuntimeEvent,
) {
	r.queueRuntimeEventLocked(event)
}

func (r *Runtime) publishLocked(
	ctx context.Context,
	session *Session,
	executionID ExecutionID,
	kind RuntimeEventKind,
) {
	if session == nil {
		return
	}
	r.publishRuntimeEventLocked(
		ctx,
		r.workflowEventLocked(session, executionID, kind),
	)
}

func (r *Runtime) touchSessionLocked(session *Session) {
	session.WorkflowRevision = workflowSessionRevision(session) + 1
	session.WorkflowUpdatedAt = r.now()
}

func (r *Runtime) touchExecutionLocked(session *Session, execution *Execution) {
	r.touchSessionLocked(session)
	execution.Revision++
	execution.UpdatedAt = session.WorkflowUpdatedAt
}
func (r *Runtime) now() time.Time { return r.deps.Now().UTC() }
func (r *Runtime) newID() string  { return r.deps.NewID() }
func (r *Runtime) commandReceiptLocked(session *Session, meta CommandMeta, payload any) (*CommandReceipt, bool, error) {
	if meta.ID == "" {
		return nil, false, errors.New(errCommandIDRequired)
	}
	if session == nil {
		return nil, false, errors.New("session is unavailable")
	}
	return commandReceiptFromRecords(session.WorkflowCommands, meta, payload)
}

func commandReceiptFromRecords(
	records []CommandRecord,
	meta CommandMeta,
	payload any,
) (*CommandReceipt, bool, error) {
	if meta.ID == "" {
		return nil, false, errors.New(errCommandIDRequired)
	}
	fingerprint, err := basesession.CommandFingerprint(
		commandFingerprintPayload(payload),
	)
	if err != nil {
		return nil, false, err
	}
	for _, record := range records {
		if record.ID != meta.ID {
			continue
		}
		if record.Fingerprint != fingerprint {
			return nil, false, ErrCommandConflict
		}
		receipt := record.Receipt
		receipt.Duplicate = true
		return &receipt, true, nil
	}
	return nil, false, nil
}

func (r *Runtime) rememberCommandLocked(session *Session, meta CommandMeta, payload any, receipt CommandReceipt) {
	fingerprint, err := basesession.CommandFingerprint(
		commandFingerprintPayload(payload),
	)
	if err != nil {
		panic(err)
	}
	session.WorkflowCommands = append(
		session.WorkflowCommands,
		CommandRecord{ID: meta.ID, Fingerprint: fingerprint, Receipt: receipt, RecordedAt: r.now()},
	)
}

func (r *Runtime) rejectLocked(session *Session, meta CommandMeta, payload any, message string) *CommandReceipt {
	receipt := CommandReceipt{
		CommandID:       meta.ID,
		SessionID:       session.ID,
		SessionRevision: workflowSessionRevision(session),
		Message:         message,
	}
	r.rememberCommandLocked(session, meta, payload, receipt)
	return &receipt
}

func commandFingerprintPayload(value any) any {
	switch command := value.(type) {
	case StartWorkflowCommand:
		if command.SubmissionIdentity != nil {
			return command.SubmissionIdentity
		}
		if command.CommandIdentity != nil {
			return *command.CommandIdentity
		}
	case SubmitSessionWorkCommand:
		if command.SubmissionIdentity != nil {
			return command.SubmissionIdentity
		}
	case RegisterWorkflowTriggersCommand:
		// WorkflowCommandService supplies the historic typed pointer.
		// WorkflowSession service supplies its complete request value.
		// Both forms preserve the caller-owned identity used by the
		// duplicate lookup before preparation.
		if identity, typed := command.CommandIdentity.(*WorkflowTriggerRegistrationCommandIdentity); typed &&
			identity != nil {
			return *identity
		}
		return command.CommandIdentity
	}
	return value
}

type workflowDerivedIndexRepairStatus interface {
	DerivedIndexPending() bool
}

func workflowDerivedIndexPending(err error) bool {
	var status workflowDerivedIndexRepairStatus
	return errors.As(err, &status) &&
		status != nil &&
		status.DerivedIndexPending()
}

func expectedSessionRevision(session *Session, meta CommandMeta) string {
	current := workflowSessionRevision(session)
	if meta.ExpectedSessionRevision == nil ||
		*meta.ExpectedSessionRevision == current {
		return ""
	}
	return fmt.Sprintf(
		"session revision mismatch: expected %d, current %d",
		*meta.ExpectedSessionRevision,
		current,
	)
}

func workflowSessionRevision(session *Session) basesession.Revision {
	if session == nil {
		return 0
	}
	return session.WorkflowRevision
}

func expectedExecutionRevision(session *Session, execution *Execution, meta CommandMeta) string {
	if message := expectedSessionRevision(session, meta); message != "" {
		return message
	}
	if meta.ExpectedExecutionRevision == nil || *meta.ExpectedExecutionRevision == execution.Revision {
		return ""
	}
	return fmt.Sprintf(
		"execution revision mismatch: expected %d, current %d",
		*meta.ExpectedExecutionRevision,
		execution.Revision,
	)
}

func mutableFrame(execution *Execution, id ProgramFrameID) *ProgramFrame {
	for index := range execution.ProgramFrames {
		if execution.ProgramFrames[index].ID == id {
			return &execution.ProgramFrames[index]
		}
	}
	return nil
}

func mutableWorkItem(execution *Execution, id WorkItemID) *WorkItem {
	for index := range execution.WorkItems {
		if execution.WorkItems[index].ID == id {
			return &execution.WorkItems[index]
		}
	}
	return nil
}

func mutableWait(execution *Execution, id basesession.WaitID) *Wait {
	for index := range execution.Waits {
		if execution.Waits[index].ID == id {
			return &execution.Waits[index]
		}
	}
	return nil
}

func activeAttempt(execution *Execution, itemID WorkItemID) *Attempt {
	for index := range execution.Attempts {
		if execution.Attempts[index].WorkItemID == itemID && execution.Attempts[index].State == AttemptStateDispatched {
			return &execution.Attempts[index]
		}
	}
	return nil
}

func settlementAttempt(
	execution *Execution,
	itemID WorkItemID,
) *Attempt {
	if attempt := activeAttempt(execution, itemID); attempt != nil {
		return attempt
	}
	if execution == nil {
		return nil
	}
	for index := len(execution.Attempts) - 1; index >= 0; index-- {
		attempt := &execution.Attempts[index]
		if attempt.WorkItemID == itemID && attempt.State == AttemptStateIntent {
			return attempt
		}
	}
	return nil
}

func nextAttempt(execution Execution, itemID WorkItemID) int {
	count := 0
	for _, attempt := range execution.Attempts {
		if attempt.WorkItemID == itemID {
			count++
		}
	}
	return count + 1
}

func unresolvedDependencies(execution Execution, item WorkItem) bool {
	for _, id := range item.Dependencies {
		dependency := executionWorkItem(execution, id)
		if dependency == nil || !dependency.State.Terminal() {
			if item.Type == WorkItemTypeFork &&
				dependency != nil &&
				dependency.Type == WorkItemTypeChildCall &&
				childCallForkReservationReady(execution, *dependency) {
				continue
			}
			return true
		}
	}
	return false
}

// childCallForkReservationReady permits the Fork that materializes a child
// frame only after the owning ChildCall WorkItem has persisted its outer
// Attempt and durable completion wait. A child cannot start native work before
// its parent logical operation owns budget and effect accounting.
func childCallForkReservationReady(
	execution Execution,
	item WorkItem,
) bool {
	if item.Type != WorkItemTypeChildCall ||
		item.State != WorkItemStateWaiting {
		return false
	}
	for _, attempt := range execution.Attempts {
		if attempt.WorkItemID == item.ID &&
			attempt.State == AttemptStateDispatched {
			return true
		}
	}
	return false
}

func childCallForkDependencies(
	frames []ProgramFrameIntent,
	work []WorkItemIntent,
) []WorkItemID {
	frameIDs := make(map[ProgramFrameID]struct{}, len(frames))
	for _, frame := range frames {
		if frame.ID != "" {
			frameIDs[frame.ID] = struct{}{}
		}
	}

	output := make([]WorkItemID, 0)
	seen := make(map[WorkItemID]struct{})
	for _, intent := range work {
		if intent.ID == "" || intent.Type != WorkItemTypeChildCall ||
			intent.Input.ChildCall == nil {
			continue
		}
		if _, found := frameIDs[intent.Input.ChildCall.Completion.FrameID]; !found {
			continue
		}
		if _, duplicate := seen[intent.ID]; duplicate {
			continue
		}
		seen[intent.ID] = struct{}{}
		output = append(output, intent.ID)
	}
	return output
}

func containsResolution(values []WaitResolution, want WaitResolution) bool {
	return slices.Contains(values, want)
}

func cloneBudget(value *ExecutionBudget) *ExecutionBudget {
	if value == nil {
		return nil
	}
	output := cloneExecutionBudget(*value)
	return &output
}

func cloneEvaluationBoundary(
	value *EvaluationBoundary,
) *EvaluationBoundary {
	if value == nil {
		return nil
	}
	output := *value
	output.Messages = value.Messages.Clone()
	return &output
}

func cloneEffectPlan(value *WorkflowEffectPlan) *WorkflowEffectPlan {
	if value == nil {
		return nil
	}
	output := &WorkflowEffectPlan{
		Reconcile:  cloneWorkflowBlock(value.Reconcile),
		Compensate: cloneWorkflowBlock(value.Compensate),
	}
	return output
}

func firstText(values ...string) string {
	for _, value := range values {
		if value != "" {
			return value
		}
	}
	return ""
}

type runtimeRestorer struct{ runtime *Runtime }

func (r runtimeRestorer) RestoreSession(ctx context.Context, value Session) error {
	if r.runtime == nil {
		return ErrRuntimeClosed
	}
	if value.ID == "" {
		return errors.New("restored session has an empty session id")
	}
	r.runtime.mu.Lock()
	defer r.runtime.mu.Unlock()
	if r.runtime.closed {
		return ErrRuntimeClosed
	}
	if _, found := r.runtime.sessions[value.ID]; found {
		return fmt.Errorf("duplicate restored session %q", value.ID)
	}
	copyValue := jsonutil.CloneJSONInValue(value)
	for _, execution := range copyValue.Executions {
		for _, frame := range execution.ProgramFrames {
			interpreter := r.runtime.interpreterLocked(frame.Program)
			if interpreter == nil {
				return fmt.Errorf("interpreter %q unavailable", frame.Program.InterpreterID)
			}
		}
	}
	for _, trigger := range copyValue.Triggers {
		if err := validateTriggerRegistrationProgram(trigger); err != nil {
			return err
		}
	}
	changed, recoverErr := r.runtime.recoverLocked(&copyValue)
	if recoverErr != nil {
		return recoverErr
	}
	if _, retired := r.runtime.retired[copyValue.ID]; retired {
		return fmt.Errorf("restored session %q is tombstoned", copyValue.ID)
	}
	r.runtime.sessions[copyValue.ID] = &copyValue
	if changed {
		if err := r.runtime.persistLocked(ctx, checkpointReasonRecoveryApplied, &copyValue); err != nil {
			return err
		}
		r.runtime.publishLocked(ctx, &copyValue, "", RuntimeEventRecoveryApplied)
	}
	return nil
}

func (r *Runtime) recoverLocked(
	session *Session,
) (bool, error) {
	if session == nil {
		return false, nil
	}
	changed := normalizeLegacyBaseTurnAdmissions(session)
	now := r.now()
	if !session.WorkflowInitialized &&
		session.WorkflowInitialization == nil {
		initialization, found, initializationErr := sessionInitializationFromBase(
			session.Session,
		)
		if initializationErr != nil {
			return false, initializationErr
		}
		if found {
			session.WorkflowInitialization = initialization
			changed = true
		}
	}
	for executionIndex := range session.Executions {
		execution := &session.Executions[executionIndex]
		needsReview := false

		for itemIndex := range execution.WorkItems {
			item := &execution.WorkItems[itemIndex]
			switch item.State {
			case WorkItemStateBinding:
				if item.Type == WorkItemTypeBaseTurn &&
					item.Input.BaseTurn != nil &&
					item.Input.BaseTurn.Reference != nil {
					if item.Input.BaseTurn.Reference.Admitted {
						item.State = WorkItemStateWaiting
						item.UpdatedAt = now
						changed = true
					}
					// An unadmitted Base Turn binding is the durable,
					// idempotent Base admission intent. Reconciliation
					// observes it before retrying the same Base command.
					continue
				}
				item.State = WorkItemStateReady
				item.Requested = false
				if item.Cleanup {
					item.Requested = true
				}
				item.UpdatedAt = now

				changed = true
			case WorkItemStateDispatched:
				item.State = WorkItemStateUncertain
				item.Error = &SanitizedError{
					Code:     "recovered_external_outcome_uncertain",
					Category: ErrorCategoryUncertainty,
					Effect:   EffectStateUncertain,
					Message:  "external work was dispatched when the runtime stopped",
				}
				item.EffectState = EffectStateUncertain
				item.CompletedAt = &now
				item.UpdatedAt = now
				changed = true
				for attemptIndex := range execution.Attempts {
					attempt := &execution.Attempts[attemptIndex]
					if attempt.WorkItemID == item.ID && attempt.State == AttemptStateDispatched {
						attempt.State = AttemptStateUncertain
						attempt.EffectState = EffectStateUncertain
						attempt.Error = item.Error
						attempt.FinishedAt = &now
					}
				}

				if r.prepareRetryLocked(
					execution,
					item,
					mutableLatestAttemptForWorkItem(execution, item.ID),
					now,
				) {
				} else if r.reconciliationRequiredLocked(execution, item) {
					item.State = WorkItemStateReconciling
					item.CompletedAt = nil
					item.RetryState = nil
					item.Requested = false
				} else {
					if outcomeErr := r.recordUncertainWorkflowStepOutcomeLocked(
						execution,
						item,
					); outcomeErr != nil {
						return changed, outcomeErr
					}
					r.addRecoveryWaitLocked(session, execution, item)
				}
			default:
				// No recovery action.
			}
		}
		released := normalizeRecoveredResources(execution)
		if len(released) != 0 {
			changed = true
		}
		r.wakeResourceWaitersLocked(
			execution,
			released,
		)
		for waitIndex := range execution.Waits {
			wait := &execution.Waits[waitIndex]
			if !wait.Request.RuntimeBound && wait.Status == WaitStatusResolving {
				if wait.ResolutionIntent == nil {
					wait.Status = WaitStatusPending
				}
				wait.UpdatedAt = now
				changed = true
			}
			if !wait.Request.RuntimeBound ||
				(wait.Status != WaitStatusPending &&
					wait.Status != WaitStatusResolving) {
				continue
			}

			item := mutableWorkItem(execution, wait.WorkItemID)
			if item != nil && item.State == WorkItemStateWaiting {
				if wait.Status == WaitStatusResolving &&
					wait.ResolutionIntent != nil {
					wait.Status = WaitStatusPending
					wait.Error = &SanitizedError{
						Code:     "recovered_wait_resolution_rebind",
						Category: ErrorCategoryCancellation,
						Message:  "accepted wait resolution will resume through its rebound owner",
					}
					wait.UpdatedAt = now
					item.State = WorkItemStateReady
					item.Output = nil
					item.Error = nil
					item.RetryState = nil
					item.ResourceWait = nil
					item.BudgetConcurrencyWait = false
					item.Requested = true
					item.UpdatedAt = now
					changed = true
					continue
				}
				wait.Status = WaitStatusCancelled
				wait.Error = &SanitizedError{
					Code:     "recovered_runtime_wait_rebound",
					Category: ErrorCategoryCancellation,
					Message:  "runtime-bound wait will be recreated from the captured operation",
				}
				wait.UpdatedAt = now
				r.cancelWaitDeadlineLocked(wait.ID)
				delete(r.privateWaits, wait.ID)

				item.WaitID = ""
				item.State = WorkItemStateReady
				item.Output = nil
				item.Error = nil
				item.RetryState = nil
				item.ResourceWait = nil
				item.BudgetConcurrencyWait = false
				item.EffectState = undispatchedEffectState(item.Effect)
				item.Requested = true
				item.UpdatedAt = now
				changed = true
				continue
			}

			if wait.Request.RuntimeBound {
				wait.Status = WaitStatusInvalid
				wait.Error = &SanitizedError{
					Code:    "recovered_runtime_wait_unavailable",
					Message: "runtime authorization state was not persisted",
				}
				wait.UpdatedAt = now
				if item != nil {
					r.addRecoveryWaitLocked(session, execution, item)
				} else {
					needsReview = true
				}
				changed = true
			}
		}
		if needsReview && !execution.State.Terminal() {
			recovery := Wait{
				ID: basesession.WaitID(r.newID()), WorkItemID: recoveryReviewWorkItemID, Status: WaitStatusPending,
				Request: WaitRequest{Kind: WaitKindRecovery, Summary: jsonutil.MustCanonicalValue(
					map[string]string{"message": "legacy recovery review is required"},
				), AllowedResolutions: []WaitResolution{WaitResolutionContinue, WaitResolutionCancel}},
				CreatedAt: now, UpdatedAt: now,
			}
			execution.Waits = append(execution.Waits, recovery)
			execution.State = ExecutionStateWaiting
			execution.Revision++
			execution.UpdatedAt = now
			session.Timeline = append(
				session.Timeline,
				Activity{
					ID:          ActivityID(r.newID()),
					Kind:        ActivityKindWait,
					Visibility:  ActivityVisibilityBoth,
					CreatedAt:   now,
					ExecutionID: execution.ID,
					Wait: &WaitActivity{
						WaitID:  recovery.ID,
						Status:  recovery.Status,
						Summary: "Legacy recovery review is required.",
					},
				},
			)
			changed = true
		}
	}
	if session.WorkflowSelection != nil && !session.WorkflowInitialized {
		session.WorkflowInitialized = true
		changed = true
	}
	submissionChanged, submissionErr := r.normalizeSessionSubmissionsLocked(
		session,
	)
	if submissionErr != nil {
		return changed, submissionErr
	}
	foregroundChanged, foregroundErr := r.normalizeForegroundExecutionLocked(
		session,
	)
	if foregroundErr != nil {
		return changed, foregroundErr
	}
	if changed || submissionChanged || foregroundChanged {
		changed = true
		r.touchSessionLocked(session)
	}
	return changed, nil
}

func (r *Runtime) settleRecoveredReviewWorkLocked(
	session *Session,
	execution *Execution,
	workItemID WorkItemID,
) error {
	if session == nil || execution == nil {
		return errors.New("recovery review execution is unavailable")
	}

	executionID := execution.ID
	workItemIDs := make([]WorkItemID, 0)
	for _, item := range execution.WorkItems {
		if item.State != WorkItemStateUncertain {
			continue
		}
		if workItemID == recoveryReviewWorkItemID ||
			workItemID == "" || item.ID == workItemID {
			workItemIDs = append(workItemIDs, item.ID)
		}
	}

	for _, workItemID := range workItemIDs {
		current := mutableSessionExecution(session, executionID)
		if current == nil {
			return ErrExecutionNotFound
		}
		item := mutableWorkItem(current, workItemID)
		if item == nil || item.State != WorkItemStateUncertain {
			continue
		}
		if item.WaitID != "" {
			item.WaitID = ""
		}
		if item.Type == WorkItemTypeTool &&
			workflowToolRetryEligibility(*item).Validate() == nil {
			// Review acknowledges uncertainty. It does not consume a Tool
			// result or fail its owner before the user can request retry.
			item.UpdatedAt = r.now()
			if frame := mutableFrame(current, item.FrameID); frame != nil &&
				!frame.Status.Terminal() {
				frame.Status = ProgramFrameStateWaiting
				frame.UpdatedAt = r.now()
			}
			continue
		}

		now := r.now()
		if item.Error == nil {
			item.Error = &SanitizedError{
				Code:     "recovery_outcome_uncertain",
				Category: ErrorCategoryUncertainty,
				Effect:   EffectStateUncertain,
				Message:  "external work remained uncertain after recovery review",
			}
		}
		item.State = WorkItemStateFailed
		item.CompletedAt = &now
		item.UpdatedAt = now

		r.advanceSettledWorkLocked(
			session,
			current,
			item.FrameID,
			item.ID,
		)

		current = mutableSessionExecution(session, executionID)
		if current == nil {
			return ErrExecutionNotFound
		}
		item = mutableWorkItem(current, workItemID)
		if item == nil {
			continue
		}
		r.wakeCompletionWorkWaitsLocked(session, current, *item)

		current = mutableSessionExecution(session, executionID)
		if current == nil {
			return ErrExecutionNotFound
		}
		r.resumeSagaCompensationFramesLocked(session, current)
	}

	return nil
}
