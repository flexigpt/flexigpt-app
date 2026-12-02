package main

import (
	"context"
	"errors"

	attachmentRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/attachment"
	inferenceRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/inference"
	mcpConnection "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/mcp/connection"
	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/mcp/invocation"
	skillRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/skill"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/attachmentruntime"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/mcpruntime"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/modelruntime"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/skillruntime"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/textruntime"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/toolruntime"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/workflowruntime"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/workflowsessionruntime"
	"github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/artifact"
	agentAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/agent"
	"github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/core/composition"
	textAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/text"
	toolAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/tool"
	workflowAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/workflow"
	workspaceAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/workspace"
	"github.com/flexigpt/flexigpt-app/internal/sessionstorev3"
)

func registerApplicationWorkflowBindings(
	registry *workflowruntime.BindingRegistry,
) error {
	if registry == nil {
		return errors.New("application workflow binding registry is unavailable")
	}
	if err := registry.RegisterService(
		attachmentruntime.NormalizeURLServiceBinding(),
	); err != nil {
		return err
	}
	return registry.RegisterActivity(
		textruntime.ApplyUnifiedDiffActivityBinding(),
	)
}

type SessionV3Params struct {
	Artifacts        artifact.API
	Providers        *inferenceRuntime.ProviderSetAPI
	Models           *modelruntime.SourceResolver
	Agents           *agentAPI.Service
	Workspaces       *workspaceAPI.Service
	Texts            *textAPI.Service
	Tools            *toolAPI.Service
	ToolCaller       toolruntime.GoToolCaller
	SkillResolver    *skillruntime.Resolver
	SkillRuntime     *skillRuntime.Service
	MCPRuntime       *mcpConnection.MCPRuntimeManager
	MCPBridge        *invocation.ToolBridge
	Events           workflowsessionRuntime.EventPublisher
	WorkflowBindings *workflowruntime.BindingRegistry
	Workflow         *workflowruntime.Admission
}

var (
	errSessionV3Deps        = errors.New("session v3 wrapper dependencies are incomplete")
	errSessionV3AlreadyInit = errors.New("session v3 wrapper is already initialized")
	errSessionV3Closed      = errors.New("session v3 wrapper is closed")
)

func withSessionV3[T any](wrapper *SessionV3Wrapper, fn func(*workflowsessionRuntime.Runtime) (T, error)) (T, error) {
	var zero T
	if wrapper == nil {
		return zero, errSessionV3Closed
	}
	wrapper.mu.RLock()
	runtime := wrapper.runtime
	wrapper.mu.RUnlock()
	if runtime == nil {
		return zero, errSessionV3Closed
	}
	return fn(runtime)
}

func newSessionV3WorkflowAdmission(
	artifacts artifact.API,
	resolver *composition.Resolver,
	tools *toolAPI.Service,
	toolCaller toolruntime.GoToolCaller,
	models *modelruntime.SourceResolver,
	agents *agentAPI.Service,
	mcpRuntime *mcpConnection.MCPRuntimeManager,
	workspaces *workspaceAPI.Service,
	texts *textAPI.Service,
	skillResolver *skillruntime.Resolver,
	skillService *skillRuntime.Service,
) (
	*workflowruntime.Admission,
	*workflowruntime.BindingRegistry,
	error,
) {
	if artifacts == nil ||
		resolver == nil ||
		tools == nil ||
		toolCaller == nil ||
		models == nil ||
		agents == nil ||
		mcpRuntime == nil ||
		workspaces == nil ||
		texts == nil ||
		skillResolver == nil ||
		skillService == nil {
		return nil, nil, errSessionV3Deps
	}
	workflows, err := workflowAPI.NewService(resolver)
	if err != nil {
		return nil, nil, err
	}
	toolInspector, err := toolruntime.NewV3Executor(tools, toolCaller)
	if err != nil {
		return nil, nil, err
	}
	skillExecutor, err := skillruntime.NewV3Executor(
		skillResolver,
		skillService,
	)
	if err != nil {
		return nil, nil, err
	}
	mcpPreparer, err := mcpruntime.NewWorkflowTargetPreparer(
		mcpRuntime,
	)
	if err != nil {
		return nil, nil, err
	}
	invocations, err := workflowruntime.NewModelAgentInvocationAdapter(
		models,
		agents,
		artifacts,
		workspaces,
		texts,
		workflowruntime.WithInstructionSkillRenderer(skillExecutor),
		workflowruntime.WithMCPContributionPreparer(mcpPreparer),
	)
	if err != nil {
		return nil, nil, err
	}

	bindings := workflowruntime.NewBindingRegistry()
	admission, err := workflowruntime.NewAdmission(
		workflows,
		artifacts,
		bindings,
		toolInspector,
		mcpPreparer,
		invocations,
	)
	if err != nil {
		return nil, nil, err
	}
	return admission, bindings, nil
}

func InitComposedSessionV3Runtime(
	ctx context.Context,
	wrapper *SessionV3Wrapper,
	store *sessionstorev3.Store,
	params SessionV3Params,
) error {
	if wrapper == nil || store == nil ||
		params.Workflow == nil ||
		params.WorkflowBindings == nil {
		return errSessionV3Deps
	}
	base, err := workflowsessionruntime.New(
		workflowsessionruntime.Dependencies{
			Artifacts:       params.Artifacts,
			Providers:       params.Providers,
			AttachmentStore: attachmentRuntime.SnapshotStore(store),
			Models:          params.Models,
			Agents:          params.Agents,
			Workspaces:      params.Workspaces,
			Texts:           params.Texts,
			Tools:           params.Tools,
			ToolCaller:      params.ToolCaller,
			SkillResolver:   params.SkillResolver,
			SkillRuntime:    params.SkillRuntime,
			MCPRuntime:      params.MCPRuntime,
			MCPBridge:       params.MCPBridge,
		},
	)
	if err != nil {
		return err
	}
	composed, err := workflowruntime.NewBinder(
		base,
		params.WorkflowBindings,
	)
	if err != nil {
		return err
	}

	events := params.Events
	if events == nil {
		events = wrapper
	}
	dependencies, err := workflowruntime.ConfigureWorkflowSessionRuntime(
		workflowsessionRuntime.RuntimeDependencies{
			Binder:      composed,
			Checkpoints: store,
			Recovery:    store,
			Events:      events,
			Attachments: base,
		},
		composed,
	)
	if err != nil {
		return err
	}

	runtime, err := workflowsessionRuntime.NewRuntime(dependencies)
	if err != nil {
		return err
	}
	if err := runtime.Restore(ctx); err != nil {
		runtime.Close()
		return err
	}
	workflowCommands, err := workflowruntime.NewWorkflowCommandService(
		runtime,
		params.Workflow,
	)
	if err != nil {
		runtime.Close()
		return err
	}
	if err := InitSessionV3Wrapper(
		wrapper,
		runtime,
		store,
		workflowCommands,
	); err != nil {
		runtime.Close()
		return err
	}
	return nil
}
