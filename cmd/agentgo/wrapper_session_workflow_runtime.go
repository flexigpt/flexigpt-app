package main

import (
	"context"
	"errors"
	"sync"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	mcpServer "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/mcp/server"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/workflowruntime"
	"github.com/wailsapp/wails/v3/pkg/application"
)

const (
	unifiedSessionRuntimeEventName = "workflow-session:event"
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
	mu      sync.RWMutex
	runtime *workflowsessionRuntime.Runtime
	bridge  *baseWorkflowSessionBridge
	service *workflowruntime.SessionService
	desktop *application.App
	closed  bool
}

type WorkflowTriggerRegistrationCommand struct {
	Meta      workflowsessionRuntime.CommandMeta `json:"meta"`
	SessionID basesession.SessionID              `json:"sessionID"`
	Workflow  basesession.ArtifactSelection      `json:"workflow"`
}

func InitWorkflowSessionWrapper(
	wrapper *WorkflowSessionWrapper,
	runtimeValue *workflowsessionRuntime.Runtime,
	service *workflowruntime.SessionService,
) error {
	if wrapper == nil ||
		runtimeValue == nil ||
		service == nil {
		return errWorkflowSessionDependencies
	}

	wrapper.mu.Lock()
	defer wrapper.mu.Unlock()

	if wrapper.closed || wrapper.runtime != nil {
		return errWorkflowSessionAlreadyInit
	}
	wrapper.runtime = runtimeValue
	wrapper.service = service
	return nil
}

// ResolveApplicationDefaultModel is the public WorkflowSession read boundary
// for the configured application default. Normal composer readiness continues
// to use PrepareWorkflowSubmission, which reports destination-specific Model
// preparation facts.
func (w *WorkflowSessionWrapper) ResolveApplicationDefaultModel() (
	*basesession.ArtifactSelection,
	error,
) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (*basesession.ArtifactSelection, error) {
			return service.ResolveApplicationDefaultModel(context.Background())
		},
	)
}

type workflowSessionRuntimeEventPublisher struct {
	wrapper *WorkflowSessionWrapper
}

func newWorkflowSessionRuntimeEventPublisher(
	wrapper *WorkflowSessionWrapper,
) workflowsessionRuntime.EventPublisher {
	return workflowSessionRuntimeEventPublisher{wrapper: wrapper}
}

func (p workflowSessionRuntimeEventPublisher) PublishRuntimeEvent(
	ctx context.Context,
	event workflowsessionRuntime.RuntimeEvent,
) error {
	if p.wrapper == nil {
		return nil
	}
	return p.wrapper.publishRuntimeEvent(ctx, event)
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

func (w *WorkflowSessionWrapper) ApplySessionPreferencesAndSubmit(
	command workflowruntime.ApplySessionPreferencesAndSubmitCommand,
) (*workflowruntime.SessionCommandReceipt, error) {
	service, err := w.unifiedSessionService()
	if err != nil {
		return nil, err
	}
	return service.ApplySessionPreferencesAndSubmit(
		context.Background(),
		command,
	)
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

func (w *WorkflowSessionWrapper) PublishExecutionResult(
	command workflowruntime.PublishExecutionResultCommand,
) (*workflowruntime.SessionCommandReceipt, error) {
	service, err := w.unifiedSessionService()
	if err != nil {
		return nil, err
	}
	return service.PublishExecutionResult(
		context.Background(),
		command,
	)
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

func (w *WorkflowSessionWrapper) GetSessionReadResult(
	sessionID basesession.SessionID,
) (workflowruntime.UnifiedSessionReadResult, error) {
	return withUnifiedSessionService(
		w,
		func(
			service *workflowruntime.SessionService,
		) (workflowruntime.UnifiedSessionReadResult, error) {
			return service.GetSessionReadResult(
				context.Background(),
				sessionID,
			)
		},
	)
}

// GetRuntimeEventsSince returns a contiguous replay when the public event
// cursor remains retained. A caller must read a new snapshot when Available
// is false.
func (w *WorkflowSessionWrapper) GetRuntimeEventsSince(
	sessionID basesession.SessionID,
	eventStreamID string,
	afterEventSequence uint64,
) (workflowsessionRuntime.RuntimeEventReplayResult, error) {
	return withUnifiedSessionService(
		w,
		func(
			service *workflowruntime.SessionService,
		) (workflowsessionRuntime.RuntimeEventReplayResult, error) {
			return service.GetRuntimeEventsSince(
				context.Background(),
				sessionID,
				eventStreamID,
				afterEventSequence,
			)
		},
	)
}

// GetSessionLifecycleReadResult is the narrow lifecycle recovery read used by
// deletion observers. It does not hydrate a full Session snapshot.
func (w *WorkflowSessionWrapper) GetSessionLifecycleReadResult(
	sessionID basesession.SessionID,
) (workflowruntime.SessionLifecycleReadResult, error) {
	return withUnifiedSessionService(
		w,
		func(
			service *workflowruntime.SessionService,
		) (workflowruntime.SessionLifecycleReadResult, error) {
			return service.GetSessionLifecycleReadResult(
				context.Background(),
				sessionID,
			)
		},
	)
}

// GetSessionCommandOutcome returns one persisted Workflow command receipt
// without hydrating conversation or execution data.
func (w *WorkflowSessionWrapper) GetSessionCommandOutcome(
	sessionID basesession.SessionID,
	commandID basesession.CommandID,
) (workflowruntime.SessionCommandOutcomeReadResult, error) {
	return withUnifiedSessionService(
		w,
		func(
			service *workflowruntime.SessionService,
		) (workflowruntime.SessionCommandOutcomeReadResult, error) {
			return service.GetSessionCommandOutcome(
				context.Background(),
				sessionID,
				commandID,
			)
		},
	)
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

// GetWorkflowResponseOperationFacts is the narrow message-detail read
// boundary. It accepts public Workflow response identities and never requires
// the frontend to discover or send a Base Turn ID.
func (w *WorkflowSessionWrapper) GetWorkflowResponseOperationFacts(
	request workflowruntime.WorkflowResponseOperationFactsRequest,
) (workflowruntime.WorkflowResponseOperationFacts, error) {
	return withUnifiedSessionService(
		w,
		func(
			service *workflowruntime.SessionService,
		) (workflowruntime.WorkflowResponseOperationFacts, error) {
			return service.GetWorkflowResponseOperationFacts(
				context.Background(),
				request,
			)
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

func (w *WorkflowSessionWrapper) PrepareMessageEditDraft(
	sessionID basesession.SessionID,
	messageID basesession.MessageID,
) (workflowruntime.WorkflowMessageEditDraft, error) {
	return withUnifiedSessionService(
		w,
		func(
			service *workflowruntime.SessionService,
		) (workflowruntime.WorkflowMessageEditDraft, error) {
			return service.PrepareMessageEditDraft(
				context.Background(),
				sessionID,
				messageID,
			)
		},
	)
}

// PrepareExecutionReuseDraft returns the narrow, safe historical reuse
// contract. It intentionally does not expose a raw Workflow execution.
func (w *WorkflowSessionWrapper) PrepareExecutionReuseDraft(
	sessionID basesession.SessionID,
	executionID workflowsessionRuntime.ExecutionID,
) (workflowruntime.WorkflowExecutionReuseDraft, error) {
	return withUnifiedSessionService(
		w,
		func(
			service *workflowruntime.SessionService,
		) (workflowruntime.WorkflowExecutionReuseDraft, error) {
			return service.PrepareExecutionReuseDraft(
				context.Background(),
				sessionID,
				executionID,
			)
		},
	)
}

func (w *WorkflowSessionWrapper) ListWorkflowOptions() (
	[]workflowruntime.WorkflowCatalogOption,
	error,
) {
	return withUnifiedSessionService(
		w,
		func(
			service *workflowruntime.SessionService,
		) ([]workflowruntime.WorkflowCatalogOption, error) {
			return service.ListWorkflowOptions(context.Background())
		},
	)
}

func (w *WorkflowSessionWrapper) GetWorkflowEntryDescription(
	request workflowruntime.WorkflowEntryDescriptionRequest,
) (workflowruntime.WorkflowEntryDescription, error) {
	return withUnifiedSessionService(
		w,
		func(
			service *workflowruntime.SessionService,
		) (workflowruntime.WorkflowEntryDescription, error) {
			return service.GetWorkflowEntryDescription(
				context.Background(),
				request,
			)
		},
	)
}

func (w *WorkflowSessionWrapper) ListWorkflowBindingOptions(
	request workflowruntime.WorkflowBindingOptionRequest,
) ([]workflowruntime.WorkflowBindingOption, error) {
	return withUnifiedSessionService(
		w,
		func(
			service *workflowruntime.SessionService,
		) ([]workflowruntime.WorkflowBindingOption, error) {
			return service.ListWorkflowBindingOptions(
				context.Background(),
				request,
			)
		},
	)
}

func (w *WorkflowSessionWrapper) ListWorkflowDestinationOptions(
	request workflowruntime.WorkflowDestinationOptionRequest,
) ([]workflowruntime.WorkflowDestinationTargetChoice, error) {
	return withUnifiedSessionService(
		w,
		func(
			service *workflowruntime.SessionService,
		) ([]workflowruntime.WorkflowDestinationTargetChoice, error) {
			return service.ListWorkflowDestinationOptions(
				context.Background(),
				request,
			)
		},
	)
}

func (w *WorkflowSessionWrapper) PrepareWorkflowSubmission(
	request workflowruntime.WorkflowPreparationRequest,
) (workflowruntime.WorkflowPreparationSummary, error) {
	return withUnifiedSessionService(
		w,
		func(
			service *workflowruntime.SessionService,
		) (workflowruntime.WorkflowPreparationSummary, error) {
			return service.PrepareWorkflowSubmission(
				context.Background(),
				request,
			)
		},
	)
}

func (w *WorkflowSessionWrapper) RenameSession(
	command basesession.RenameSessionCommand,
) (*workflowruntime.SessionCommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (*workflowruntime.SessionCommandReceipt, error) {
			receipt, err := service.RenameSession(context.Background(), command)
			return workflowSessionReceiptFromBase(receipt), err
		},
	)
}

func (w *WorkflowSessionWrapper) UpdateSessionConfiguration(
	command basesession.UpdateSessionConfigurationCommand,
) (*workflowruntime.SessionCommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (*workflowruntime.SessionCommandReceipt, error) {
			receipt, err := service.UpdateSessionConfiguration(context.Background(), command)
			return workflowSessionReceiptFromBase(receipt), err
		},
	)
}

func (w *WorkflowSessionWrapper) UpdateContinuationInput(
	command basesession.UpdateContinuationInputCommand,
) (*workflowruntime.SessionCommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (*workflowruntime.SessionCommandReceipt, error) {
			receipt, err := service.UpdateContinuationInput(context.Background(), command)
			return workflowSessionReceiptFromBase(receipt), err
		},
	)
}

func (w *WorkflowSessionWrapper) ContinueTurn(
	command basesession.ContinueTurnCommand,
) (*workflowruntime.SessionCommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (*workflowruntime.SessionCommandReceipt, error) {
			receipt, err := service.ContinueTurn(context.Background(), command)
			return workflowSessionReceiptFromBase(receipt), err
		},
	)
}

func (w *WorkflowSessionWrapper) ExecuteCalls(
	command basesession.ExecuteCallsCommand,
) (*workflowruntime.SessionCommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (*workflowruntime.SessionCommandReceipt, error) {
			receipt, err := service.ExecuteCalls(context.Background(), command)
			return workflowSessionReceiptFromBase(receipt), err
		},
	)
}

func (w *WorkflowSessionWrapper) RetryCall(
	command basesession.RetryCallCommand,
) (*workflowruntime.SessionCommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (*workflowruntime.SessionCommandReceipt, error) {
			receipt, err := service.RetryCall(context.Background(), command)
			return workflowSessionReceiptFromBase(receipt), err
		},
	)
}

func (w *WorkflowSessionWrapper) SkipCall(
	command basesession.SkipCallCommand,
) (*workflowruntime.SessionCommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (*workflowruntime.SessionCommandReceipt, error) {
			receipt, err := service.SkipCall(context.Background(), command)
			return workflowSessionReceiptFromBase(receipt), err
		},
	)
}

func (w *WorkflowSessionWrapper) CompleteCallAsError(
	command basesession.CompleteCallAsErrorCommand,
) (*workflowruntime.SessionCommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (*workflowruntime.SessionCommandReceipt, error) {
			receipt, err := service.CompleteCallAsError(context.Background(), command)
			return workflowSessionReceiptFromBase(receipt), err
		},
	)
}

func (w *WorkflowSessionWrapper) ResolveTurnWait(
	command basesession.ResolveWaitCommand,
) (*workflowruntime.SessionCommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (*workflowruntime.SessionCommandReceipt, error) {
			receipt, err := service.ResolveTurnWait(context.Background(), command)
			return workflowSessionReceiptFromBase(receipt), err
		},
	)
}

func (w *WorkflowSessionWrapper) SetAutomationHold(
	command basesession.SetAutomationHoldCommand,
) (*workflowruntime.SessionCommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (*workflowruntime.SessionCommandReceipt, error) {
			receipt, err := service.SetAutomationHold(context.Background(), command)
			return workflowSessionReceiptFromBase(receipt), err
		},
	)
}

func (w *WorkflowSessionWrapper) PauseTurn(
	command basesession.PauseTurnCommand,
) (*workflowruntime.SessionCommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (*workflowruntime.SessionCommandReceipt, error) {
			receipt, err := service.PauseTurn(context.Background(), command)
			return workflowSessionReceiptFromBase(receipt), err
		},
	)
}

func (w *WorkflowSessionWrapper) ResumeTurn(
	command basesession.ResumeTurnCommand,
) (*workflowruntime.SessionCommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (*workflowruntime.SessionCommandReceipt, error) {
			receipt, err := service.ResumeTurn(context.Background(), command)
			return workflowSessionReceiptFromBase(receipt), err
		},
	)
}

func (w *WorkflowSessionWrapper) CancelTurn(
	command basesession.CancelTurnCommand,
) (*workflowruntime.SessionCommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (*workflowruntime.SessionCommandReceipt, error) {
			receipt, err := service.CancelTurn(context.Background(), command)
			return workflowSessionReceiptFromBase(receipt), err
		},
	)
}

func (w *WorkflowSessionWrapper) OpenAppView(
	command basesession.OpenAppViewCommand,
) (*workflowruntime.SessionCommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (*workflowruntime.SessionCommandReceipt, error) {
			receipt, err := service.OpenAppView(context.Background(), command)
			return workflowSessionReceiptFromBase(receipt), err
		},
	)
}

func (w *WorkflowSessionWrapper) ExecuteAppTool(
	command basesession.ExecuteAppToolCommand,
) (*workflowruntime.SessionCommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (*workflowruntime.SessionCommandReceipt, error) {
			receipt, err := service.ExecuteAppTool(context.Background(), command)
			return workflowSessionReceiptFromBase(receipt), err
		},
	)
}

func (w *WorkflowSessionWrapper) StageAppContext(
	command basesession.StageAppContextCommand,
) (*workflowruntime.SessionCommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (*workflowruntime.SessionCommandReceipt, error) {
			receipt, err := service.StageAppContext(context.Background(), command)
			return workflowSessionReceiptFromBase(receipt), err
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

func (w *WorkflowSessionWrapper) ControlResponse(
	command workflowruntime.WorkflowResponseControlCommand,
) (*workflowruntime.SessionCommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (*workflowruntime.SessionCommandReceipt, error) {
			return service.ControlResponse(context.Background(), command)
		},
	)
}

func (w *WorkflowSessionWrapper) OpenWorkflowResponseAppView(
	command workflowruntime.OpenWorkflowResponseAppViewCommand,
) (*workflowruntime.SessionCommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (*workflowruntime.SessionCommandReceipt, error) {
			return service.OpenWorkflowResponseAppView(context.Background(), command)
		},
	)
}

func (w *WorkflowSessionWrapper) ExecuteWorkflowResponseAppTool(
	command workflowruntime.ExecuteWorkflowResponseAppToolCommand,
) (*workflowruntime.SessionCommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (*workflowruntime.SessionCommandReceipt, error) {
			return service.ExecuteWorkflowResponseAppTool(context.Background(), command)
		},
	)
}

func (w *WorkflowSessionWrapper) StageWorkflowResponseAppContext(
	command workflowruntime.StageWorkflowResponseAppContextCommand,
) (*workflowruntime.SessionCommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (*workflowruntime.SessionCommandReceipt, error) {
			return service.StageWorkflowResponseAppContext(context.Background(), command)
		},
	)
}

func (w *WorkflowSessionWrapper) ReadWorkflowResponseAppResource(
	request workflowruntime.ReadWorkflowResponseAppResourceRequest,
) (mcpServer.MCPReadResourceResponseBody, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (mcpServer.MCPReadResourceResponseBody, error) {
			return service.ReadWorkflowResponseAppResource(context.Background(), request)
		},
	)
}

func (w *WorkflowSessionWrapper) ReadWorkflowResponseAppToolResult(
	request workflowruntime.ReadWorkflowResponseAppToolResultRequest,
) (workflowsessionRuntime.WorkflowResponseAppToolResult, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (workflowsessionRuntime.WorkflowResponseAppToolResult, error) {
			return service.ReadWorkflowResponseAppToolResult(context.Background(), request)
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

func (w *WorkflowSessionWrapper) ReadAttachmentContent(
	request basesession.AttachmentContentReadRequest,
) (basesession.AttachmentContentReadResult, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (basesession.AttachmentContentReadResult, error) {
			return service.ReadAttachmentContent(context.Background(), request)
		},
	)
}

func (w *WorkflowSessionWrapper) RegisterWorkflowTriggers(
	command workflowruntime.TriggerRegistrationCommand,
) (*workflowruntime.SessionCommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(
			service *workflowruntime.SessionService,
		) (*workflowruntime.SessionCommandReceipt, error) {
			return service.RegisterWorkflowTriggers(
				context.Background(),
				command,
			)
		},
	)
}

func (w *WorkflowSessionWrapper) RemoveTriggerRegistration(
	command workflowruntime.RemoveTriggerRegistrationCommand,
) (*workflowruntime.SessionCommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(
			service *workflowruntime.SessionService,
		) (*workflowruntime.SessionCommandReceipt, error) {
			return service.RemoveTriggerRegistration(
				context.Background(),
				command,
			)
		},
	)
}

func (w *WorkflowSessionWrapper) SetWorkflowDestinationPreferences(
	command workflowruntime.SetWorkflowDestinationPreferencesCommand,
) (*workflowruntime.SessionCommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(
			service *workflowruntime.SessionService,
		) (*workflowruntime.SessionCommandReceipt, error) {
			return service.SetWorkflowDestinationPreferences(
				context.Background(),
				command,
			)
		},
	)
}

func (w *WorkflowSessionWrapper) GetWorkflowDestinationPreferences(
	sessionID basesession.SessionID,
	selection *workflowruntime.WorkflowSelectionRequest,
) (workflowsessionRuntime.WorkflowDestinationPreferenceSet, bool, error) {
	service, err := w.unifiedSessionService()
	if err != nil {
		return workflowsessionRuntime.WorkflowDestinationPreferenceSet{},
			false,
			err
	}
	return service.GetWorkflowDestinationPreferences(
		context.Background(),
		sessionID,
		selection,
	)
}

func (w *WorkflowSessionWrapper) ListTriggerRegistrations(
	sessionID basesession.SessionID,
) ([]workflowsessionRuntime.TriggerRegistrationPresentation, error) {
	return withUnifiedSessionService(
		w,
		func(
			service *workflowruntime.SessionService,
		) ([]workflowsessionRuntime.TriggerRegistrationPresentation, error) {
			return service.ListTriggerRegistrations(
				context.Background(),
				sessionID,
			)
		},
	)
}

func (w *WorkflowSessionWrapper) GetTriggerRegistration(
	sessionID basesession.SessionID,
	triggerID workflowsessionRuntime.TriggerID,
) (workflowsessionRuntime.TriggerRegistrationPresentation, error) {
	return withUnifiedSessionService(
		w,
		func(
			service *workflowruntime.SessionService,
		) (workflowsessionRuntime.TriggerRegistrationPresentation, error) {
			return service.GetTriggerRegistration(
				context.Background(),
				sessionID,
				triggerID,
			)
		},
	)
}

func (w *WorkflowSessionWrapper) SetTriggerRegistrationState(
	command workflowsessionRuntime.SetTriggerRegistrationStateCommand,
) (*workflowruntime.SessionCommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (
			*workflowruntime.SessionCommandReceipt,
			error,
		) {
			receipt, err := service.SetTriggerRegistrationState(
				context.Background(),
				command,
			)
			return workflowSessionReceiptFromRuntime(receipt), err
		},
	)
}

func (w *WorkflowSessionWrapper) AcceptTriggerEvent(
	command workflowsessionRuntime.AcceptTriggerEventCommand,
) (*workflowruntime.SessionCommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (
			*workflowruntime.SessionCommandReceipt,
			error,
		) {
			receipt, err := service.AcceptTriggerEvent(
				context.Background(),
				command,
			)
			return workflowSessionReceiptFromRuntime(receipt), err
		},
	)
}

func (w *WorkflowSessionWrapper) SignalExecution(
	command workflowsessionRuntime.SignalExecutionCommand,
) (*workflowruntime.SessionCommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (
			*workflowruntime.SessionCommandReceipt,
			error,
		) {
			receipt, err := service.SignalExecution(
				context.Background(),
				command,
			)
			return workflowSessionReceiptFromRuntime(receipt), err
		},
	)
}

func (w *WorkflowSessionWrapper) ExecuteWorkItems(
	command workflowsessionRuntime.ExecuteWorkItemsCommand,
) (*workflowruntime.SessionCommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (
			*workflowruntime.SessionCommandReceipt,
			error,
		) {
			receipt, err := service.ExecuteWorkItems(
				context.Background(),
				command,
			)
			return workflowSessionReceiptFromRuntime(receipt), err
		},
	)
}

func (w *WorkflowSessionWrapper) PauseExecution(
	command workflowsessionRuntime.PauseExecutionCommand,
) (*workflowruntime.SessionCommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (
			*workflowruntime.SessionCommandReceipt,
			error,
		) {
			receipt, err := service.PauseExecution(
				context.Background(),
				command,
			)
			return workflowSessionReceiptFromRuntime(receipt), err
		},
	)
}

func (w *WorkflowSessionWrapper) ResumeExecution(
	command workflowsessionRuntime.ResumeExecutionCommand,
) (*workflowruntime.SessionCommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (
			*workflowruntime.SessionCommandReceipt,
			error,
		) {
			receipt, err := service.ResumeExecution(
				context.Background(),
				command,
			)
			return workflowSessionReceiptFromRuntime(receipt), err
		},
	)
}

func (w *WorkflowSessionWrapper) CancelExecution(
	command workflowsessionRuntime.CancelExecutionCommand,
) (*workflowruntime.SessionCommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (
			*workflowruntime.SessionCommandReceipt,
			error,
		) {
			receipt, err := service.CancelExecution(
				context.Background(),
				command,
			)
			return workflowSessionReceiptFromRuntime(receipt), err
		},
	)
}

func (w *WorkflowSessionWrapper) ResolveWorkflowWait(
	command workflowsessionRuntime.ResolveWaitCommand,
) (*workflowruntime.SessionCommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (
			*workflowruntime.SessionCommandReceipt,
			error,
		) {
			receipt, err := service.ResolveWorkflowWait(context.Background(), command)
			return workflowSessionReceiptFromRuntime(receipt), err
		},
	)
}

func (w *WorkflowSessionWrapper) RetryWorkItem(
	command workflowsessionRuntime.RetryWorkItemCommand,
) (*workflowruntime.SessionCommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(service *workflowruntime.SessionService) (
			*workflowruntime.SessionCommandReceipt,
			error,
		) {
			receipt, err := service.RetryWorkItem(context.Background(), command)
			return workflowSessionReceiptFromRuntime(receipt), err
		},
	)
}

func (w *WorkflowSessionWrapper) SaveNextTurnInput(
	command basesession.SaveNextTurnInputCommand,
) (*workflowruntime.SessionCommandReceipt, error) {
	return withUnifiedSessionService(
		w,
		func(
			service *workflowruntime.SessionService,
		) (*workflowruntime.SessionCommandReceipt, error) {
			receipt, err := service.SaveNextTurnInput(
				context.Background(),
				command,
			)
			return receipt, err
		},
	)
}

func (w *WorkflowSessionWrapper) GetOwnedSessionReadResult(
	request workflowruntime.SessionOwnerReadRequest,
) (workflowruntime.UnifiedSessionReadResult, error) {
	return withUnifiedSessionService(
		w,
		func(
			service *workflowruntime.SessionService,
		) (workflowruntime.UnifiedSessionReadResult, error) {
			return service.GetOwnedSessionReadResult(
				context.Background(),
				request,
			)
		},
	)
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

func (w *WorkflowSessionWrapper) publishRuntimeEvent(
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

	desktop.Event.Emit(
		unifiedSessionRuntimeEventName,
		event,
	)
	return nil
}

func workflowSessionReceiptFromBase(
	receipt *basesession.CommandReceipt,
) *workflowruntime.SessionCommandReceipt {
	if receipt == nil {
		return nil
	}

	output := &workflowruntime.SessionCommandReceipt{
		CommandID:                receipt.CommandID,
		Accepted:                 receipt.Accepted,
		Committed:                receipt.Committed,
		DerivedIndexPending:      receipt.DerivedIndexPending,
		Duplicate:                receipt.Duplicate,
		SessionID:                receipt.SessionID,
		BaseRevision:             receipt.SessionRevision,
		TurnID:                   receipt.TurnID,
		TurnRevision:             receipt.TurnRevision,
		MessageIDs:               receipt.MessageIDs,
		OperationIDs:             receipt.OperationIDs,
		ToolCallIDs:              receipt.ToolCallIDs,
		AlreadyActiveToolCallIDs: receipt.AlreadyActiveToolCallIDs,
		WaitIDs:                  receipt.WaitIDs,
		Message:                  receipt.Message,
	}
	if receipt.PreparationFailure != nil {
		output.PreparationFailure = &workflowruntime.SessionPreparationFailure{
			Code:       receipt.PreparationFailure.Code,
			Message:    receipt.PreparationFailure.Message,
			Resolution: receipt.PreparationFailure.Resolution,
		}
	}
	if !receipt.Accepted {
		output.Rejection = &workflowruntime.SessionCommandRejection{
			Code:    workflowruntime.SessionCommandRejectionCodeRejected,
			Owner:   workflowruntime.SessionCommandRejectionOwnerBase,
			Message: receipt.Message,
		}
	}
	return output
}

func workflowSessionReceiptFromRuntime(
	receipt *workflowsessionRuntime.CommandReceipt,
) *workflowruntime.SessionCommandReceipt {
	if receipt == nil {
		return nil
	}

	output := &workflowruntime.SessionCommandReceipt{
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
		ActivityIDs:         receipt.ActivityIDs,
		WorkItemIDs:         receipt.WorkItemIDs,
		WaitIDs:             receipt.WaitIDs,
		AppInstanceIDs:      receipt.AppInstanceIDs,
		MessageIDs:          receipt.MessageIDs,
		TriggerIDs:          receipt.TriggerIDs,
		Message:             receipt.Message,
	}
	if !receipt.Accepted {
		output.Rejection = &workflowruntime.SessionCommandRejection{
			Code:    workflowruntime.SessionCommandRejectionCodeRejected,
			Owner:   workflowruntime.SessionCommandRejectionOwnerWorkflow,
			Message: receipt.Message,
		}
	}
	return output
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
	w.bridge = bridge
	w.mu.Unlock()

	if previousBridge != nil &&
		(previousBridge != bridge || previousRuntime != runtimeValue) {
		previousBridge.UnbindWorkflowRuntime(previousRuntime)
	}
	return nil
}

func (w *WorkflowSessionWrapper) setApplication(desktop *application.App) {
	if w == nil {
		return
	}

	w.mu.Lock()
	w.desktop = desktop
	w.mu.Unlock()
}

func (w *WorkflowSessionWrapper) close() {
	if w == nil {
		return
	}

	w.mu.Lock()
	runtimeValue := w.runtime
	bridge := w.bridge
	w.runtime = nil
	w.bridge = nil
	w.service = nil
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
