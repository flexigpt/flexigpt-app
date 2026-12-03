package main

import (
	"context"
	"sync"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/workflowruntime"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
	"github.com/flexigpt/flexigpt-app/internal/sessionstorev3"
	"github.com/wailsapp/wails/v3/pkg/application"
)

const sessionV3RuntimeEventName = "session-v3-runtime:event"

type SessionV3Wrapper struct {
	mu       sync.RWMutex
	runtime  *workflowsessionRuntime.Runtime
	base     *basesession.Runtime
	bridge   *baseWorkflowSessionBridge
	store    *sessionstorev3.Store
	commands *workflowruntime.WorkflowCommandService
	desktop  *application.App
	closed   bool
}

// WorkflowStartCommand is the transport command accepted by the setup-owned
// Workflow command service. Runtime v3 receives only a prepared ProgramSnapshot.
type WorkflowStartCommand struct {
	Meta        workflowsessionRuntime.CommandMeta       `json:"meta"`
	SessionID   workflowsessionRuntime.SessionID         `json:"sessionID"`
	ExecutionID workflowsessionRuntime.ExecutionID       `json:"executionID,omitempty"`
	Workflow    workflowsessionRuntime.ArtifactSelection `json:"workflow"`
	Input       jsonutil.CanonicalValue                  `json:"input"`
}

type WorkflowTriggerRegistrationCommand struct {
	Meta      workflowsessionRuntime.CommandMeta       `json:"meta"`
	SessionID workflowsessionRuntime.SessionID         `json:"sessionID"`
	Workflow  workflowsessionRuntime.ArtifactSelection `json:"workflow"`
}

func InitSessionV3Wrapper(
	wrapper *SessionV3Wrapper,
	runtime *workflowsessionRuntime.Runtime,
	store *sessionstorev3.Store,
	commands *workflowruntime.WorkflowCommandService,
) error {
	if wrapper == nil || runtime == nil || store == nil || commands == nil {
		return errSessionV3Deps
	}
	wrapper.mu.Lock()
	defer wrapper.mu.Unlock()
	if wrapper.closed || wrapper.runtime != nil {
		return errSessionV3AlreadyInit
	}
	wrapper.runtime = runtime
	wrapper.store = store
	wrapper.commands = commands
	return nil
}

func (w *SessionV3Wrapper) PublishRuntimeEvent(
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

	desktop.Event.Emit(sessionV3RuntimeEventName, event)
	return nil
}

func (w *SessionV3Wrapper) CreateSession(
	command workflowsessionRuntime.CreateSessionCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	return withSessionV3(w, func(r *workflowsessionRuntime.Runtime) (*workflowsessionRuntime.CommandReceipt, error) {
		return r.CreateSession(context.Background(), command)
	})
}

func (w *SessionV3Wrapper) SubmitMessage(
	command workflowsessionRuntime.SubmitMessageCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	return withSessionV3(w, func(r *workflowsessionRuntime.Runtime) (*workflowsessionRuntime.CommandReceipt, error) {
		return r.SubmitMessage(context.Background(), command)
	})
}

func (w *SessionV3Wrapper) StartWorkflow(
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
			Input:       command.Input.Clone(),
		},
	)
}

func (w *SessionV3Wrapper) RegisterWorkflowTriggers(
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

func (w *SessionV3Wrapper) SetTriggerRegistrationState(
	command workflowsessionRuntime.SetTriggerRegistrationStateCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	return withSessionV3(w, func(r *workflowsessionRuntime.Runtime) (*workflowsessionRuntime.CommandReceipt, error) {
		return r.SetTriggerRegistrationState(context.Background(), command)
	})
}

func (w *SessionV3Wrapper) AcceptTriggerEvent(
	command workflowsessionRuntime.AcceptTriggerEventCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	return withSessionV3(
		w,
		func(r *workflowsessionRuntime.Runtime) (*workflowsessionRuntime.CommandReceipt, error) {
			return r.AcceptTriggerEvent(context.Background(), command)
		},
	)
}

func (w *SessionV3Wrapper) SignalExecution(
	command workflowsessionRuntime.SignalExecutionCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	return withSessionV3(w, func(r *workflowsessionRuntime.Runtime) (*workflowsessionRuntime.CommandReceipt, error) {
		return r.SignalExecution(context.Background(), command)
	})
}

func (w *SessionV3Wrapper) ExecuteWorkItems(
	command workflowsessionRuntime.ExecuteWorkItemsCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	return withSessionV3(w, func(r *workflowsessionRuntime.Runtime) (*workflowsessionRuntime.CommandReceipt, error) {
		return r.ExecuteWorkItems(context.Background(), command)
	})
}

func (w *SessionV3Wrapper) ContinueExecution(
	command workflowsessionRuntime.ContinueExecutionCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	return withSessionV3(w, func(r *workflowsessionRuntime.Runtime) (*workflowsessionRuntime.CommandReceipt, error) {
		return r.ContinueExecution(context.Background(), command)
	})
}

func (w *SessionV3Wrapper) CompleteConversationHandoff(
	command workflowsessionRuntime.CompleteConversationHandoffCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	return withSessionV3(w, func(r *workflowsessionRuntime.Runtime) (*workflowsessionRuntime.CommandReceipt, error) {
		return r.CompleteConversationHandoff(
			context.Background(),
			command,
		)
	})
}

func (w *SessionV3Wrapper) PauseExecution(
	command workflowsessionRuntime.PauseExecutionCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	return withSessionV3(w, func(r *workflowsessionRuntime.Runtime) (*workflowsessionRuntime.CommandReceipt, error) {
		return r.PauseExecution(context.Background(), command)
	})
}

func (w *SessionV3Wrapper) ResumeExecution(
	command workflowsessionRuntime.ResumeExecutionCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	return withSessionV3(w, func(r *workflowsessionRuntime.Runtime) (*workflowsessionRuntime.CommandReceipt, error) {
		return r.ResumeExecution(context.Background(), command)
	})
}

func (w *SessionV3Wrapper) CancelExecution(
	command workflowsessionRuntime.CancelExecutionCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	return withSessionV3(w, func(r *workflowsessionRuntime.Runtime) (*workflowsessionRuntime.CommandReceipt, error) {
		return r.CancelExecution(context.Background(), command)
	})
}

func (w *SessionV3Wrapper) ResolveWait(
	command workflowsessionRuntime.ResolveWaitCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	return withSessionV3(w, func(r *workflowsessionRuntime.Runtime) (*workflowsessionRuntime.CommandReceipt, error) {
		return r.ResolveWait(context.Background(), command)
	})
}

func (w *SessionV3Wrapper) RenameSession(
	command workflowsessionRuntime.RenameSessionCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	return withSessionV3(w, func(r *workflowsessionRuntime.Runtime) (*workflowsessionRuntime.CommandReceipt, error) {
		return r.RenameSession(context.Background(), command)
	})
}

func (w *SessionV3Wrapper) UpdateSessionDefaults(
	command workflowsessionRuntime.UpdateSessionDefaultsCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	return withSessionV3(w, func(r *workflowsessionRuntime.Runtime) (*workflowsessionRuntime.CommandReceipt, error) {
		return r.UpdateSessionDefaults(context.Background(), command)
	})
}

func (w *SessionV3Wrapper) PrepareUserMessageSkillTemplate(
	request workflowsessionRuntime.UserMessageSkillTemplatePreparationRequest,
) (workflowsessionRuntime.UserMessageSkillTemplateResult, error) {
	return withSessionV3(
		w,
		func(r *workflowsessionRuntime.Runtime) (
			workflowsessionRuntime.UserMessageSkillTemplateResult,
			error,
		) {
			return r.PrepareUserMessageSkillTemplate(context.Background(), request)
		},
	)
}

func (w *SessionV3Wrapper) PreviewInstructionSkill(
	request workflowsessionRuntime.InstructionSkillPreviewRequest,
) (workflowsessionRuntime.InstructionSkillPreviewResult, error) {
	return withSessionV3(
		w,
		func(r *workflowsessionRuntime.Runtime) (workflowsessionRuntime.InstructionSkillPreviewResult, error) {
			return r.PreviewInstructionSkill(context.Background(), request)
		},
	)
}

func (w *SessionV3Wrapper) UpdateContinuationInput(
	command workflowsessionRuntime.UpdateContinuationInputCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	return withSessionV3(w, func(r *workflowsessionRuntime.Runtime) (*workflowsessionRuntime.CommandReceipt, error) {
		return r.UpdateContinuationInput(context.Background(), command)
	})
}

func (w *SessionV3Wrapper) ExecuteToolCalls(
	command workflowsessionRuntime.ExecuteToolCallsCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	return withSessionV3(w, func(r *workflowsessionRuntime.Runtime) (*workflowsessionRuntime.CommandReceipt, error) {
		return r.ExecuteToolCalls(context.Background(), command)
	})
}

func (w *SessionV3Wrapper) RetryToolCall(
	command workflowsessionRuntime.RetryToolCallCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	return withSessionV3(w, func(r *workflowsessionRuntime.Runtime) (*workflowsessionRuntime.CommandReceipt, error) {
		return r.RetryToolCall(context.Background(), command)
	})
}

func (w *SessionV3Wrapper) SkipToolCall(
	command workflowsessionRuntime.SkipToolCallCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	return withSessionV3(w, func(r *workflowsessionRuntime.Runtime) (*workflowsessionRuntime.CommandReceipt, error) {
		return r.SkipToolCall(context.Background(), command)
	})
}

func (w *SessionV3Wrapper) CompleteToolCallAsError(
	command workflowsessionRuntime.CompleteToolCallAsErrorCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	return withSessionV3(w, func(r *workflowsessionRuntime.Runtime) (*workflowsessionRuntime.CommandReceipt, error) {
		return r.CompleteToolCallAsError(context.Background(), command)
	})
}

func (w *SessionV3Wrapper) SetAutomationHold(
	command workflowsessionRuntime.SetAutomationHoldCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	return withSessionV3(w, func(r *workflowsessionRuntime.Runtime) (*workflowsessionRuntime.CommandReceipt, error) {
		return r.SetAutomationHold(context.Background(), command)
	})
}

func (w *SessionV3Wrapper) OpenAppView(
	command workflowsessionRuntime.OpenAppViewCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	return withSessionV3(w, func(r *workflowsessionRuntime.Runtime) (*workflowsessionRuntime.CommandReceipt, error) {
		return r.OpenAppView(context.Background(), command)
	})
}

func (w *SessionV3Wrapper) ExecuteAppTool(
	command workflowsessionRuntime.ExecuteAppToolCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	return withSessionV3(w, func(r *workflowsessionRuntime.Runtime) (*workflowsessionRuntime.CommandReceipt, error) {
		return r.ExecuteAppTool(context.Background(), command)
	})
}

func (w *SessionV3Wrapper) StageAppContext(
	command workflowsessionRuntime.StageAppContextCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	return withSessionV3(w, func(r *workflowsessionRuntime.Runtime) (*workflowsessionRuntime.CommandReceipt, error) {
		return r.StageAppContext(context.Background(), command)
	})
}

func (w *SessionV3Wrapper) ReadAppResource(
	request workflowsessionRuntime.AppResourceReadRequest,
) (workflowsessionRuntime.AppResourceReadResult, error) {
	return withSessionV3(
		w,
		func(r *workflowsessionRuntime.Runtime) (workflowsessionRuntime.AppResourceReadResult, error) {
			return r.ReadAppResource(context.Background(), request)
		},
	)
}

func (w *SessionV3Wrapper) EditAndResend(
	command workflowsessionRuntime.EditAndResendCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	return withSessionV3(w, func(r *workflowsessionRuntime.Runtime) (*workflowsessionRuntime.CommandReceipt, error) {
		return r.EditAndResend(context.Background(), command)
	})
}

func (w *SessionV3Wrapper) DeleteSession(
	command workflowsessionRuntime.DeleteSessionCommand,
) (*workflowsessionRuntime.CommandReceipt, error) {
	receipt, err := withSessionV3(
		w,
		func(r *workflowsessionRuntime.Runtime) (*workflowsessionRuntime.CommandReceipt, error) {
			return r.DeleteSession(context.Background(), command)
		},
	)
	if err == nil && receipt != nil && receipt.Accepted {
		w.retireBaseSession(command.SessionID)
	}
	return receipt, err
}

func (w *SessionV3Wrapper) Conversation(
	id workflowsessionRuntime.SessionID,
) (workflowsessionRuntime.ConversationProjection, error) {
	store, err := w.projectionStore()
	if err != nil {
		return workflowsessionRuntime.ConversationProjection{}, err
	}
	return store.ReadConversation(id)
}

func (w *SessionV3Wrapper) Activities(
	id workflowsessionRuntime.SessionID,
) (workflowsessionRuntime.ActivityProjection, error) {
	store, err := w.projectionStore()
	if err != nil {
		return workflowsessionRuntime.ActivityProjection{}, err
	}
	return store.ReadActivities(id)
}

func (w *SessionV3Wrapper) SessionRuntimeProjection(
	id workflowsessionRuntime.SessionID,
) (workflowsessionRuntime.SessionRuntimeProjection, error) {
	store, err := w.projectionStore()
	if err != nil {
		return workflowsessionRuntime.SessionRuntimeProjection{}, err
	}
	return store.ReadSessionRuntimeProjection(id)
}

func (w *SessionV3Wrapper) Snapshot(
	id workflowsessionRuntime.SessionID,
) (workflowsessionRuntime.SessionSnapshotProjection, error) {
	store, err := w.projectionStore()
	if err != nil {
		return workflowsessionRuntime.SessionSnapshotProjection{}, err
	}
	return store.ReadSessionSnapshotProjection(id)
}

func (w *SessionV3Wrapper) ModelOperations(
	id workflowsessionRuntime.SessionID,
) ([]workflowsessionRuntime.ModelOperationProjection, error) {
	projection, err := w.SessionRuntimeProjection(id)
	if err != nil {
		return nil, err
	}
	return projection.ModelOperations, nil
}

func (w *SessionV3Wrapper) ToolCalls(
	id workflowsessionRuntime.SessionID,
) ([]workflowsessionRuntime.ToolCallProjection, error) {
	projection, err := w.SessionRuntimeProjection(id)
	if err != nil {
		return nil, err
	}
	return projection.ToolCalls, nil
}

func (w *SessionV3Wrapper) ToolAttempts(
	id workflowsessionRuntime.SessionID,
) ([]workflowsessionRuntime.ToolAttemptProjection, error) {
	projection, err := w.SessionRuntimeProjection(id)
	if err != nil {
		return nil, err
	}
	return projection.Attempts, nil
}

func (w *SessionV3Wrapper) Waits(
	id workflowsessionRuntime.SessionID,
) ([]workflowsessionRuntime.WaitProjection, error) {
	projection, err := w.SessionRuntimeProjection(id)
	if err != nil {
		return nil, err
	}
	return projection.Waits, nil
}

func (w *SessionV3Wrapper) Apps(
	id workflowsessionRuntime.SessionID,
) ([]workflowsessionRuntime.AppInstance, error) {
	projection, err := w.SessionRuntimeProjection(id)
	if err != nil {
		return nil, err
	}
	return projection.Apps, nil
}

func (w *SessionV3Wrapper) Usage(
	id workflowsessionRuntime.SessionID,
) ([]workflowsessionRuntime.ExecutionUsageProjection, error) {
	projection, err := w.SessionRuntimeProjection(id)
	if err != nil {
		return nil, err
	}
	return projection.Usage, nil
}

func (w *SessionV3Wrapper) Workflow(
	id workflowsessionRuntime.SessionID,
) (workflowsessionRuntime.WorkflowProjection, error) {
	store, err := w.projectionStore()
	if err != nil {
		return workflowsessionRuntime.WorkflowProjection{}, err
	}
	return store.ReadWorkflow(id)
}

func (w *SessionV3Wrapper) Execution(
	sessionID workflowsessionRuntime.SessionID,
	executionID workflowsessionRuntime.ExecutionID,
) (workflowsessionRuntime.Execution, error) {
	store, err := w.projectionStore()
	if err != nil {
		return workflowsessionRuntime.Execution{}, err
	}
	return store.ReadExecution(sessionID, executionID)
}

func (w *SessionV3Wrapper) ListSessions(
	request sessionstorev3.ListSessionsRequest,
) (sessionstorev3.SessionPage, error) {
	store, err := w.projectionStore()
	if err != nil {
		return sessionstorev3.SessionPage{}, err
	}
	return store.ListSessions(request)
}

func (w *SessionV3Wrapper) SearchSessions(
	request sessionstorev3.SearchSessionsRequest,
) (sessionstorev3.SessionPage, error) {
	store, err := w.projectionStore()
	if err != nil {
		return sessionstorev3.SessionPage{}, err
	}
	return store.SearchSessions(context.Background(), request)
}

func (w *SessionV3Wrapper) ListExecutions(
	request sessionstorev3.ListExecutionsRequest,
) ([]sessionstorev3.ExecutionListItem, error) {
	store, err := w.projectionStore()
	if err != nil {
		return nil, err
	}
	return store.ListExecutions(request)
}

func (w *SessionV3Wrapper) Session(
	id workflowsessionRuntime.SessionID,
) (workflowsessionRuntime.Session, error) {
	if err := w.ensureBaseSession(context.Background(), id); err != nil {
		return workflowsessionRuntime.Session{}, err
	}
	return withSessionV3(w, func(r *workflowsessionRuntime.Runtime) (workflowsessionRuntime.Session, error) {
		return r.GetSession(context.Background(), id)
	})
}

// ExportSession reads the durable semantic Session document from Store v3.
// It does not read Runtime-private execution bindings or frontend state.
func (w *SessionV3Wrapper) ExportSession(
	id workflowsessionRuntime.SessionID,
) (sessionstorev3.SemanticSessionExport, error) {
	store, err := w.projectionStore()
	if err != nil {
		return sessionstorev3.SemanticSessionExport{}, err
	}
	return store.ExportSemanticSession(id)
}

func (w *SessionV3Wrapper) workflowCommands() (
	*workflowruntime.WorkflowCommandService,
	error,
) {
	if w == nil {
		return nil, errSessionV3Closed
	}
	w.mu.RLock()
	commands := w.commands
	closed := w.closed
	w.mu.RUnlock()
	if closed || commands == nil {
		return nil, errSessionV3Closed
	}
	return commands, nil
}

func (w *SessionV3Wrapper) setBaseSessionBridge(
	base *basesession.Runtime,
	bridge *baseWorkflowSessionBridge,
) error {
	if w == nil || base == nil || bridge == nil {
		return errSessionV3Deps
	}

	w.mu.RLock()
	runtimeValue := w.runtime
	closed := w.closed
	w.mu.RUnlock()
	if closed || runtimeValue == nil {
		return errSessionV3Closed
	}
	if err := bridge.BindWorkflowRuntime(runtimeValue); err != nil {
		return err
	}

	w.mu.Lock()
	if w.closed || w.runtime != runtimeValue {
		w.mu.Unlock()
		bridge.UnbindWorkflowRuntime(runtimeValue)
		return errSessionV3Closed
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

func (w *SessionV3Wrapper) ensureBaseSession(
	ctx context.Context,
	id workflowsessionRuntime.SessionID,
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
		return errSessionV3Closed
	}
	if base == nil || bridge == nil {
		return errSessionV3Deps
	}

	sessionValue, err := base.GetSession(ctx, id)
	if err != nil {
		return err
	}
	return bridge.EnsureBaseSession(ctx, sessionValue)
}

func (w *SessionV3Wrapper) retireBaseSession(
	id workflowsessionRuntime.SessionID,
) {
	if w == nil {
		return
	}

	w.mu.RLock()
	base := w.base
	w.mu.RUnlock()
	if base == nil {
		return
	}
	_ = base.ForgetSession(
		context.Background(),
		id,
	)
}

func (w *SessionV3Wrapper) projectionStore() (*sessionstorev3.Store, error) {
	if w == nil {
		return nil, errSessionV3Closed
	}
	w.mu.RLock()
	store := w.store
	closed := w.closed
	w.mu.RUnlock()
	if closed || store == nil {
		return nil, errSessionV3Closed
	}
	return store, nil
}

func (w *SessionV3Wrapper) setApplication(desktop *application.App) {
	if w == nil {
		return
	}
	w.mu.Lock()
	w.desktop = desktop
	w.mu.Unlock()
}

func (w *SessionV3Wrapper) close() {
	if w == nil {
		return
	}
	w.mu.Lock()
	runtimeValue := w.runtime
	bridge := w.bridge
	w.runtime = nil
	w.base = nil
	w.bridge = nil
	w.store = nil
	w.commands = nil
	w.desktop = nil
	w.closed = true
	w.mu.Unlock()

	if bridge != nil {
		bridge.UnbindWorkflowRuntime(runtimeValue)
	}
	if runtimeValue != nil {
		runtimeValue.Close()
	}
}
