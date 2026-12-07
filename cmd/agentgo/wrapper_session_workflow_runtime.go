package main

import (
	"context"
	"errors"
	"sync"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/workflowruntime"
	"github.com/flexigpt/flexigpt-app/internal/backgroundutil"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
	"github.com/flexigpt/flexigpt-app/internal/sessionstorev3"
	"github.com/wailsapp/wails/v3/pkg/application"
)

const (
	workflowSessionRuntimeEventName = "workflow-session-runtime:event"
	unifiedSessionRuntimeEventName  = "workflow-session:event"
)

var (
	errWorkflowSessionDependencies = errors.New(
		"workflow session wrapper dependencies are incomplete",
	)
	errWorkflowSessionAlreadyInit = errors.New(
		"workflow session wrapper is already initialized",
	)
	errWorkflowSessionClosed = errors.New(
		"workflow session wrapper is closed",
	)
)

type WorkflowSessionWrapper struct {
	mu                   sync.RWMutex
	runtime              *workflowsessionRuntime.Runtime
	base                 *basesession.Runtime
	bridge               *baseWorkflowSessionBridge
	baseEventUnsubscribe func()
	baseEventDone        chan struct{}
	store                *sessionstorev3.Store
	commands             *workflowruntime.WorkflowCommandService
	service              *workflowruntime.SessionService
	desktop              *application.App
	closed               bool
}

type WorkflowStartCommand struct {
	Meta        workflowsessionRuntime.CommandMeta `json:"meta"`
	SessionID   basesession.SessionID              `json:"sessionID"`
	ExecutionID workflowsessionRuntime.ExecutionID `json:"executionID,omitempty"`
	Workflow    basesession.ArtifactSelection      `json:"workflow"`
	Input       jsonutil.CanonicalValue            `json:"input"`
}

type WorkflowTriggerRegistrationCommand struct {
	Meta      workflowsessionRuntime.CommandMeta `json:"meta"`
	SessionID basesession.SessionID              `json:"sessionID"`
	Workflow  basesession.ArtifactSelection      `json:"workflow"`
}

func InitWorkflowSessionWrapper(
	wrapper *WorkflowSessionWrapper,
	runtimeValue *workflowsessionRuntime.Runtime,
	store *sessionstorev3.Store,
	commands *workflowruntime.WorkflowCommandService,
	service *workflowruntime.SessionService,
) error {
	if wrapper == nil ||
		runtimeValue == nil ||
		store == nil ||
		commands == nil ||
		service == nil {
		return errWorkflowSessionDependencies
	}

	wrapper.mu.Lock()
	defer wrapper.mu.Unlock()

	if wrapper.closed || wrapper.runtime != nil {
		return errWorkflowSessionAlreadyInit
	}
	wrapper.runtime = runtimeValue
	wrapper.store = store
	wrapper.commands = commands
	wrapper.service = service
	return nil
}

func (w *WorkflowSessionWrapper) PublishRuntimeEvent(
	_ context.Context,
	event workflowsessionRuntime.RuntimeEvent,
) error {
	if w == nil {
		return nil
	}

	w.mu.RLock()
	desktop := w.desktop
	closed := w.closed
	w.mu.RUnlock()

	if closed || desktop == nil {
		return nil
	}

	desktop.Event.Emit(workflowSessionRuntimeEventName, event)
	desktop.Event.Emit(
		unifiedSessionRuntimeEventName,
		workflowruntime.UnifiedSessionEvent{
			Owner:     workflowruntime.UnifiedSessionEventOwnerWorkflow,
			SessionID: event.SessionID,
			Workflow:  &event,
		},
	)
	return nil
}

func (w *WorkflowSessionWrapper) CreateSession(
	command workflowruntime.CreateSessionCommand,
) (*workflowruntime.SessionCommandReceipt, error) {
	service, err := w.unifiedSessionService()
	if err != nil {
		return nil, err
	}
	return service.CreateSession(context.Background(), command)
}

func (w *WorkflowSessionWrapper) SelectWorkflow(
	meta workflowruntime.SessionCommandMeta,
	sessionID basesession.SessionID,
	selection workflowruntime.WorkflowSelectionRequest,
) (*workflowruntime.SessionCommandReceipt, error) {
	service, err := w.unifiedSessionService()
	if err != nil {
		return nil, err
	}
	return service.SelectWorkflow(
		context.Background(),
		meta,
		sessionID,
		selection,
	)
}

func (w *WorkflowSessionWrapper) Submit(
	command workflowruntime.SubmitCommand,
) (*workflowruntime.SessionCommandReceipt, error) {
	service, err := w.unifiedSessionService()
	if err != nil {
		return nil, err
	}
	return service.Submit(context.Background(), command)
}

func (w *WorkflowSessionWrapper) EditAndResend(
	command workflowruntime.SubmitCommand,
) (*workflowruntime.SessionCommandReceipt, error) {
	service, err := w.unifiedSessionService()
	if err != nil {
		return nil, err
	}
	return service.EditAndResend(context.Background(), command)
}

func (w *WorkflowSessionWrapper) DeleteSession(
	command workflowruntime.DeleteSessionCommand,
) (*workflowruntime.SessionCommandReceipt, error) {
	service, err := w.unifiedSessionService()
	if err != nil {
		return nil, err
	}
	return service.DeleteSession(context.Background(), command)
}

func (w *WorkflowSessionWrapper) PublishConversation(
	command workflowsessionRuntime.PublishConversationCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	service, err := w.unifiedSessionService()
	if err != nil {
		return nil, err
	}
	return service.PublishConversation(context.Background(), command)
}

func (w *WorkflowSessionWrapper) ListSessions(
	request sessionstorev3.ListSessionsRequest,
) (sessionstorev3.SessionPage, error) {
	service, err := w.unifiedSessionService()
	if err != nil {
		return sessionstorev3.SessionPage{}, err
	}
	return service.ListSessions(context.Background(), request)
}

func (w *WorkflowSessionWrapper) SearchSessions(
	request sessionstorev3.SearchSessionsRequest,
) (sessionstorev3.SessionPage, error) {
	service, err := w.unifiedSessionService()
	if err != nil {
		return sessionstorev3.SessionPage{}, err
	}
	return service.SearchSessions(context.Background(), request)
}

func (w *WorkflowSessionWrapper) ExportSession(
	sessionID basesession.SessionID,
) (sessionstorev3.SemanticSessionExport, error) {
	service, err := w.unifiedSessionService()
	if err != nil {
		return sessionstorev3.SemanticSessionExport{}, err
	}
	return service.ExportSession(context.Background(), sessionID)
}

func (w *WorkflowSessionWrapper) GetSessionSnapshot(
	sessionID basesession.SessionID,
) (workflowruntime.UnifiedSessionSnapshot, error) {
	service, err := w.unifiedSessionService()
	if err != nil {
		return workflowruntime.UnifiedSessionSnapshot{}, err
	}
	return service.GetSessionSnapshot(context.Background(), sessionID)
}

func (w *WorkflowSessionWrapper) GetConversation(
	sessionID basesession.SessionID,
) (basesession.ConversationProjection, error) {
	service, err := w.unifiedSessionService()
	if err != nil {
		return basesession.ConversationProjection{}, err
	}
	return service.GetConversation(context.Background(), sessionID)
}

func (w *WorkflowSessionWrapper) StartWorkflow(
	command WorkflowStartCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	if err := w.ensureBaseSession(context.Background(), command.SessionID); err != nil {
		return nil, err
	}
	commands, err := w.workflowCommands()
	if err != nil {
		return nil, err
	}
	return commands.StartWorkflow(
		context.Background(),
		workflowruntime.WorkflowStartRequest{
			Meta:        command.Meta,
			SessionID:   command.SessionID,
			ExecutionID: command.ExecutionID,
			Workflow:    command.Workflow,
			Input:       command.Input,
		},
	)
}

func (w *WorkflowSessionWrapper) RegisterWorkflowTriggers(
	command WorkflowTriggerRegistrationCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	if err := w.ensureBaseSession(context.Background(), command.SessionID); err != nil {
		return nil, err
	}
	commands, err := w.workflowCommands()
	if err != nil {
		return nil, err
	}
	return commands.RegisterWorkflowTriggers(
		context.Background(),
		workflowruntime.WorkflowTriggerRegistrationRequest{
			Meta:      command.Meta,
			SessionID: command.SessionID,
			Workflow:  command.Workflow,
		},
	)
}

func (w *WorkflowSessionWrapper) SetTriggerRegistrationState(
	command workflowsessionRuntime.SetTriggerRegistrationStateCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	return withWorkflowSessionRuntime(
		w,
		func(runtimeValue *workflowsessionRuntime.Runtime) (
			*workflowsessionRuntime.CommandReceipt,
			error,
		) {
			return runtimeValue.SetTriggerRegistrationState(
				context.Background(),
				command,
			)
		},
	)
}

func (w *WorkflowSessionWrapper) AcceptTriggerEvent(
	command workflowsessionRuntime.AcceptTriggerEventCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	return withWorkflowSessionRuntime(
		w,
		func(runtimeValue *workflowsessionRuntime.Runtime) (
			*workflowsessionRuntime.CommandReceipt,
			error,
		) {
			return runtimeValue.AcceptTriggerEvent(context.Background(), command)
		},
	)
}

func (w *WorkflowSessionWrapper) SignalExecution(
	command workflowsessionRuntime.SignalExecutionCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	return withWorkflowSessionRuntime(
		w,
		func(runtimeValue *workflowsessionRuntime.Runtime) (
			*workflowsessionRuntime.CommandReceipt,
			error,
		) {
			return runtimeValue.SignalExecution(context.Background(), command)
		},
	)
}

func (w *WorkflowSessionWrapper) ExecuteWorkItems(
	command workflowsessionRuntime.ExecuteWorkItemsCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	return withWorkflowSessionRuntime(
		w,
		func(runtimeValue *workflowsessionRuntime.Runtime) (
			*workflowsessionRuntime.CommandReceipt,
			error,
		) {
			return runtimeValue.ExecuteWorkItems(context.Background(), command)
		},
	)
}

func (w *WorkflowSessionWrapper) PauseExecution(
	command workflowsessionRuntime.PauseExecutionCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	return withWorkflowSessionRuntime(
		w,
		func(runtimeValue *workflowsessionRuntime.Runtime) (
			*workflowsessionRuntime.CommandReceipt,
			error,
		) {
			return runtimeValue.PauseExecution(context.Background(), command)
		},
	)
}

func (w *WorkflowSessionWrapper) ResumeExecution(
	command workflowsessionRuntime.ResumeExecutionCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	return withWorkflowSessionRuntime(
		w,
		func(runtimeValue *workflowsessionRuntime.Runtime) (
			*workflowsessionRuntime.CommandReceipt,
			error,
		) {
			return runtimeValue.ResumeExecution(context.Background(), command)
		},
	)
}

func (w *WorkflowSessionWrapper) CancelExecution(
	command workflowsessionRuntime.CancelExecutionCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	return withWorkflowSessionRuntime(
		w,
		func(runtimeValue *workflowsessionRuntime.Runtime) (
			*workflowsessionRuntime.CommandReceipt,
			error,
		) {
			return runtimeValue.CancelExecution(context.Background(), command)
		},
	)
}

func (w *WorkflowSessionWrapper) ResolveWait(
	command workflowsessionRuntime.ResolveWaitCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	return withWorkflowSessionRuntime(
		w,
		func(runtimeValue *workflowsessionRuntime.Runtime) (
			*workflowsessionRuntime.CommandReceipt,
			error,
		) {
			return runtimeValue.ResolveWait(context.Background(), command)
		},
	)
}

func (w *WorkflowSessionWrapper) Workflow(
	id basesession.SessionID,
) (workflowsessionRuntime.WorkflowProjection, error) {
	store, err := w.projectionStore()
	if err != nil {
		return workflowsessionRuntime.WorkflowProjection{}, err
	}
	return store.ReadWorkflow(id)
}

func (w *WorkflowSessionWrapper) Execution(
	sessionID basesession.SessionID,
	executionID workflowsessionRuntime.ExecutionID,
) (workflowsessionRuntime.Execution, error) {
	store, err := w.projectionStore()
	if err != nil {
		return workflowsessionRuntime.Execution{}, err
	}
	return store.ReadExecution(sessionID, executionID)
}

func (w *WorkflowSessionWrapper) ListExecutions(
	request sessionstorev3.ListExecutionsRequest,
) ([]sessionstorev3.ExecutionListItem, error) {
	store, err := w.projectionStore()
	if err != nil {
		return nil, err
	}
	return store.ListExecutions(request)
}

func (w *WorkflowSessionWrapper) ExportWorkflowState(
	id basesession.SessionID,
) (sessionstorev3.SemanticSessionExport, error) {
	store, err := w.projectionStore()
	if err != nil {
		return sessionstorev3.SemanticSessionExport{}, err
	}
	return store.ExportSemanticSession(id)
}

func (w *WorkflowSessionWrapper) workflowCommands() (
	*workflowruntime.WorkflowCommandService,
	error,
) {
	if w == nil {
		return nil, errWorkflowSessionClosed
	}
	w.mu.RLock()
	commands := w.commands
	closed := w.closed
	w.mu.RUnlock()
	if closed || commands == nil {
		return nil, errWorkflowSessionClosed
	}
	return commands, nil
}

func (w *WorkflowSessionWrapper) unifiedSessionService() (
	*workflowruntime.SessionService,
	error,
) {
	if w == nil {
		return nil, errWorkflowSessionClosed
	}
	w.mu.RLock()
	service := w.service
	closed := w.closed
	w.mu.RUnlock()
	if closed || service == nil {
		return nil, errWorkflowSessionClosed
	}
	return service, nil
}

func (w *WorkflowSessionWrapper) setBaseSessionBridge(
	base *basesession.Runtime,
	bridge *baseWorkflowSessionBridge,
) error {
	if w == nil || base == nil || bridge == nil {
		return errWorkflowSessionDependencies
	}

	w.mu.RLock()
	runtimeValue := w.runtime
	closed := w.closed
	w.mu.RUnlock()
	if closed || runtimeValue == nil {
		return errWorkflowSessionClosed
	}
	if err := bridge.BindWorkflowRuntime(runtimeValue); err != nil {
		return err
	}

	w.mu.Lock()
	if w.closed || w.runtime != runtimeValue {
		w.mu.Unlock()
		bridge.UnbindWorkflowRuntime(runtimeValue)
		return errWorkflowSessionClosed
	}
	previousBridge := w.bridge
	previousRuntime := w.runtime
	w.base = base
	w.bridge = bridge
	w.mu.Unlock()

	if previousBridge != nil &&
		(previousBridge != bridge || previousRuntime != runtimeValue) {
		previousBridge.UnbindWorkflowRuntime(previousRuntime)
	}
	return nil
}

func (w *WorkflowSessionWrapper) ensureBaseSession(
	ctx context.Context,
	id basesession.SessionID,
) error {
	if ctx == nil {
		ctx = context.Background()
	}

	w.mu.RLock()
	base := w.base
	bridge := w.bridge
	runtimeValue := w.runtime
	closed := w.closed
	w.mu.RUnlock()
	if closed || runtimeValue == nil {
		return errWorkflowSessionClosed
	}
	if base == nil || bridge == nil {
		return errWorkflowSessionDependencies
	}

	sessionValue, err := base.GetSession(ctx, id)
	if err != nil {
		return err
	}
	return bridge.EnsureBaseSession(ctx, sessionValue)
}

func (w *WorkflowSessionWrapper) projectionStore() (*sessionstorev3.Store, error) {
	if w == nil {
		return nil, errWorkflowSessionClosed
	}
	w.mu.RLock()
	store := w.store
	closed := w.closed
	w.mu.RUnlock()
	if closed || store == nil {
		return nil, errWorkflowSessionClosed
	}
	return store, nil
}

func (w *WorkflowSessionWrapper) setApplication(desktop *application.App) {
	if w == nil {
		return
	}

	w.mu.Lock()
	previousUnsubscribe := w.baseEventUnsubscribe
	previousDone := w.baseEventDone
	w.baseEventUnsubscribe = nil
	w.baseEventDone = nil
	w.desktop = desktop
	base := w.base
	closed := w.closed
	w.mu.Unlock()

	if previousUnsubscribe != nil {
		previousUnsubscribe()
	}
	if previousDone != nil {
		<-previousDone
	}
	if closed || desktop == nil || base == nil {
		return
	}

	events, unsubscribe := base.Subscribe(256)
	done := make(chan struct{})

	w.mu.Lock()
	if w.closed || w.base != base || w.desktop != desktop {
		w.mu.Unlock()
		unsubscribe()
		return
	}
	w.baseEventUnsubscribe = unsubscribe
	w.baseEventDone = done
	w.mu.Unlock()

	backgroundutil.Launch(
		nil,
		"Wails unified BaseSession event forwarding",
		func() {
			defer close(done)
			defer unsubscribe()
			for event := range events {
				desktop.Event.Emit(
					unifiedSessionRuntimeEventName,
					workflowruntime.UnifiedSessionEvent{
						Owner:     workflowruntime.UnifiedSessionEventOwnerBase,
						SessionID: event.SessionID,
						Base:      &event,
					},
				)
			}
		},
		nil,
	)
}

func (w *WorkflowSessionWrapper) close() {
	if w == nil {
		return
	}

	w.mu.Lock()
	runtimeValue := w.runtime
	bridge := w.bridge
	unsubscribe := w.baseEventUnsubscribe
	done := w.baseEventDone
	w.runtime = nil
	w.base = nil
	w.bridge = nil
	w.baseEventUnsubscribe = nil
	w.baseEventDone = nil
	w.store = nil
	w.commands = nil
	w.service = nil
	w.desktop = nil
	w.closed = true
	w.mu.Unlock()

	if unsubscribe != nil {
		unsubscribe()
	}
	if done != nil {
		<-done
	}
	if bridge != nil {
		bridge.UnbindWorkflowRuntime(runtimeValue)
	}
	if runtimeValue != nil {
		runtimeValue.Close()
	}
}

func withWorkflowSessionRuntime[T any](
	wrapper *WorkflowSessionWrapper,
	callback func(*workflowsessionRuntime.Runtime) (T, error),
) (T, error) {
	var zero T
	if wrapper == nil {
		return zero, errWorkflowSessionClosed
	}
	wrapper.mu.RLock()
	runtimeValue := wrapper.runtime
	closed := wrapper.closed
	wrapper.mu.RUnlock()
	if closed || runtimeValue == nil {
		return zero, errWorkflowSessionClosed
	}
	return callback(runtimeValue)
}
