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
	commands *workflowruntime.WorkflowCommandService,
	service *workflowruntime.SessionService,
) error {
	if wrapper == nil ||
		runtimeValue == nil ||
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

func (w *WorkflowSessionWrapper) GetSessionSnapshot(
	sessionID basesession.SessionID,
) (workflowruntime.UnifiedSessionSnapshot, error) {
	service, err := w.unifiedSessionService()
	if err != nil {
		return workflowruntime.UnifiedSessionSnapshot{}, err
	}
	return service.GetSessionSnapshot(context.Background(), sessionID)
}

func (w *WorkflowSessionWrapper) GetTurnSnapshot(
	turnID basesession.TurnID,
) (workflowruntime.UnifiedTurnSnapshot, error) {
	return withUnifiedSessionService(
		w,
		func(
			service *workflowruntime.SessionService,
		) (workflowruntime.UnifiedTurnSnapshot, error) {
			return service.GetTurnSnapshot(context.Background(), turnID)
		},
	)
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

func (w *WorkflowSessionWrapper) RenameSession(
	command basesession.RenameSessionCommand,
) (*basesession.CommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (*basesession.CommandReceipt, error) {
			return service.RenameSession(context.Background(), command)
		},
	)
}

func (w *WorkflowSessionWrapper) UpdateSessionConfiguration(
	command basesession.UpdateSessionConfigurationCommand,
) (*basesession.CommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (*basesession.CommandReceipt, error) {
			return service.UpdateSessionConfiguration(context.Background(), command)
		},
	)
}

func (w *WorkflowSessionWrapper) UpdateContinuationInput(
	command basesession.UpdateContinuationInputCommand,
) (*basesession.CommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (*basesession.CommandReceipt, error) {
			return service.UpdateContinuationInput(context.Background(), command)
		},
	)
}

func (w *WorkflowSessionWrapper) ContinueTurn(
	command basesession.ContinueTurnCommand,
) (*basesession.CommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (*basesession.CommandReceipt, error) {
			return service.ContinueTurn(context.Background(), command)
		},
	)
}

func (w *WorkflowSessionWrapper) ExecuteCalls(
	command basesession.ExecuteCallsCommand,
) (*basesession.CommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (*basesession.CommandReceipt, error) {
			return service.ExecuteCalls(context.Background(), command)
		},
	)
}

func (w *WorkflowSessionWrapper) RetryCall(
	command basesession.RetryCallCommand,
) (*basesession.CommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (*basesession.CommandReceipt, error) {
			return service.RetryCall(context.Background(), command)
		},
	)
}

func (w *WorkflowSessionWrapper) SkipCall(
	command basesession.SkipCallCommand,
) (*basesession.CommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (*basesession.CommandReceipt, error) {
			return service.SkipCall(context.Background(), command)
		},
	)
}

func (w *WorkflowSessionWrapper) CompleteCallAsError(
	command basesession.CompleteCallAsErrorCommand,
) (*basesession.CommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (*basesession.CommandReceipt, error) {
			return service.CompleteCallAsError(context.Background(), command)
		},
	)
}

func (w *WorkflowSessionWrapper) ResolveTurnWait(
	command basesession.ResolveWaitCommand,
) (*basesession.CommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (*basesession.CommandReceipt, error) {
			return service.ResolveTurnWait(context.Background(), command)
		},
	)
}

func (w *WorkflowSessionWrapper) SetAutomationHold(
	command basesession.SetAutomationHoldCommand,
) (*basesession.CommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (*basesession.CommandReceipt, error) {
			return service.SetAutomationHold(context.Background(), command)
		},
	)
}

func (w *WorkflowSessionWrapper) PauseTurn(
	command basesession.PauseTurnCommand,
) (*basesession.CommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (*basesession.CommandReceipt, error) {
			return service.PauseTurn(context.Background(), command)
		},
	)
}

func (w *WorkflowSessionWrapper) ResumeTurn(
	command basesession.ResumeTurnCommand,
) (*basesession.CommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (*basesession.CommandReceipt, error) {
			return service.ResumeTurn(context.Background(), command)
		},
	)
}

func (w *WorkflowSessionWrapper) CancelTurn(
	command basesession.CancelTurnCommand,
) (*basesession.CommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (*basesession.CommandReceipt, error) {
			return service.CancelTurn(context.Background(), command)
		},
	)
}

func (w *WorkflowSessionWrapper) OpenAppView(
	command basesession.OpenAppViewCommand,
) (*basesession.CommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (*basesession.CommandReceipt, error) {
			return service.OpenAppView(context.Background(), command)
		},
	)
}

func (w *WorkflowSessionWrapper) ExecuteAppTool(
	command basesession.ExecuteAppToolCommand,
) (*basesession.CommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (*basesession.CommandReceipt, error) {
			return service.ExecuteAppTool(context.Background(), command)
		},
	)
}

func (w *WorkflowSessionWrapper) StageAppContext(
	command basesession.StageAppContextCommand,
) (*basesession.CommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (*basesession.CommandReceipt, error) {
			return service.StageAppContext(context.Background(), command)
		},
	)
}

func (w *WorkflowSessionWrapper) ReadAppResource(
	request basesession.ReadAppResourceRequest,
) (basesession.AppResourceReadResult, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (basesession.AppResourceReadResult, error) {
			return service.ReadAppResource(context.Background(), request)
		},
	)
}

func (w *WorkflowSessionWrapper) PrepareUserMessageSkillTemplate(
	request basesession.UserMessageSkillTemplatePreparationRequest,
) (basesession.UserMessageSkillTemplateResult, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (basesession.UserMessageSkillTemplateResult, error) {
			return service.PrepareUserMessageSkillTemplate(context.Background(), request)
		},
	)
}

func (w *WorkflowSessionWrapper) PreviewInstructionSkill(
	request basesession.InstructionSkillPreviewRequest,
) (basesession.InstructionSkillPreviewResult, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (basesession.InstructionSkillPreviewResult, error) {
			return service.PreviewInstructionSkill(context.Background(), request)
		},
	)
}

func (w *WorkflowSessionWrapper) ExecuteDirectTool(
	command basesession.ExecuteDirectToolCommand,
) (basesession.DirectToolResponse, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (basesession.DirectToolResponse, error) {
			return service.ExecuteDirectTool(context.Background(), command)
		},
	)
}

func (w *WorkflowSessionWrapper) ResolveDirectToolWait(
	command basesession.ResolveDirectToolWaitCommand,
) (basesession.DirectToolResponse, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (basesession.DirectToolResponse, error) {
			return service.ResolveDirectToolWait(context.Background(), command)
		},
	)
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
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (
			*workflowsessionRuntime.CommandReceipt,
			error,
		) {
			return service.SetTriggerRegistrationState(
				context.Background(),
				command,
			)
		},
	)
}

func (w *WorkflowSessionWrapper) AcceptTriggerEvent(
	command workflowsessionRuntime.AcceptTriggerEventCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (
			*workflowsessionRuntime.CommandReceipt,
			error,
		) {
			return service.AcceptTriggerEvent(context.Background(), command)
		},
	)
}

func (w *WorkflowSessionWrapper) SignalExecution(
	command workflowsessionRuntime.SignalExecutionCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (
			*workflowsessionRuntime.CommandReceipt,
			error,
		) {
			return service.SignalExecution(context.Background(), command)
		},
	)
}

func (w *WorkflowSessionWrapper) ExecuteWorkItems(
	command workflowsessionRuntime.ExecuteWorkItemsCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (
			*workflowsessionRuntime.CommandReceipt,
			error,
		) {
			return service.ExecuteWorkItems(context.Background(), command)
		},
	)
}

func (w *WorkflowSessionWrapper) PauseExecution(
	command workflowsessionRuntime.PauseExecutionCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (
			*workflowsessionRuntime.CommandReceipt,
			error,
		) {
			return service.PauseExecution(context.Background(), command)
		},
	)
}

func (w *WorkflowSessionWrapper) ResumeExecution(
	command workflowsessionRuntime.ResumeExecutionCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (
			*workflowsessionRuntime.CommandReceipt,
			error,
		) {
			return service.ResumeExecution(context.Background(), command)
		},
	)
}

func (w *WorkflowSessionWrapper) CancelExecution(
	command workflowsessionRuntime.CancelExecutionCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (
			*workflowsessionRuntime.CommandReceipt,
			error,
		) {
			return service.CancelExecution(context.Background(), command)
		},
	)
}

func (w *WorkflowSessionWrapper) ResolveWorkflowWait(
	command workflowsessionRuntime.ResolveWaitCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (
			*workflowsessionRuntime.CommandReceipt,
			error,
		) {
			return service.ResolveWorkflowWait(context.Background(), command)
		},
	)
}

func (w *WorkflowSessionWrapper) RetryWorkItem(
	command workflowsessionRuntime.RetryWorkItemCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (
			*workflowsessionRuntime.CommandReceipt,
			error,
		) {
			return service.RetryWorkItem(context.Background(), command)
		},
	)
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

func withUnifiedSessionService[T any](
	wrapper *WorkflowSessionWrapper,
	callback func(*workflowruntime.SessionService) (T, error),
) (T, error) {
	var zero T
	service, err := wrapper.unifiedSessionService()
	if err != nil {
		return zero, err
	}
	return callback(service)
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
