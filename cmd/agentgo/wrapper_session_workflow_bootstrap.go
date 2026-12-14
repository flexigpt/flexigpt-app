package main

import (
	"context"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	mcpConnection "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/mcp/connection"
	skillRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/skill"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/mcpruntime"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/modelruntime"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/skillruntime"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/toolruntime"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/workflowruntime"
	"github.com/flexigpt/flexigpt-app/internal/artifactbuiltin/workflowcatalog"
	"github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/artifact"
	installFlow "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/flow/install"
	installModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/flow/install/model"
	agentAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/agent"
	textAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/text"
	toolAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/tool"
	workflowAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/workflow"
	workspaceAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/workspace"
	"github.com/flexigpt/flexigpt-app/internal/sessionstore"
)

func NewWorkflowBuiltInInstaller(
	hydrator installModel.CompiledHydrationCoordinator,
) (installFlow.HydrationInstaller, error) {
	return workflowcatalog.NewInstaller(
		workflowcatalog.InstallerDependencies{
			Hydrator: hydrator,
		},
	)
}

type WorkflowSessionParams struct {
	Events          workflowsessionRuntime.EventPublisher
	Workflow        *workflowruntime.Admission
	BaseTurns       *basesession.Runtime
	DirectTools     basesession.DirectToolService
	DefaultWorkflow basesession.ArtifactSelection
	// DefaultModelResolver supplies the configured application-default Model
	// only when an admitted Model-bearing Workflow has no explicit, Workflow,
	// or selected-Agent Model.
	DefaultModelResolver workflowruntime.ApplicationDefaultModelResolver
	// OrdinaryMessageWorkflow must identify the built-in Base Workflow when
	// an application chooses another Workflow as its default launch process.
	// Empty retains the DefaultWorkflow fallback for existing composition.
	OrdinaryMessageWorkflow basesession.ArtifactSelection
	DefaultWorkflowResolver workflowruntime.WorkflowDefaultResolver
	Catalog                 workflowruntime.WorkflowCatalog
}

func newWorkflowSessionAdmission(
	artifacts artifact.API,
	workflows *workflowAPI.Service,
	tools *toolAPI.Service,
	models *modelruntime.SourceResolver,
	agents *agentAPI.Service,
	mcpRuntime *mcpConnection.MCPRuntimeManager,
	workspaces *workspaceAPI.Service,
	texts *textAPI.Service,
	skillResolver *skillruntime.Resolver,
	skillService *skillRuntime.Service,
) (*workflowruntime.Admission, error) {
	if artifacts == nil ||
		workflows == nil ||
		tools == nil ||
		models == nil ||
		agents == nil ||
		mcpRuntime == nil ||
		workspaces == nil ||
		texts == nil ||
		skillResolver == nil ||
		skillService == nil {
		return nil, errWorkflowSessionDependencies
	}

	toolInspector, err := toolruntime.NewDirectToolPreparer(tools)
	if err != nil {
		return nil, err
	}
	instructionRenderer, err := skillruntime.NewInstructionRenderer(skillResolver, skillService)
	if err != nil {
		return nil, err
	}
	mcpPreparer, err := mcpruntime.NewMCPPreparer(mcpRuntime)
	if err != nil {
		return nil, err
	}
	invocations, err := workflowruntime.NewModelAgentInvocationAdapter(
		models,
		agents,
		artifacts,
		workspaces,
		texts,
		workflowruntime.WithInstructionSkillRenderer(instructionRenderer),
		workflowruntime.WithMCPContributionPreparer(mcpPreparer),
	)
	if err != nil {
		return nil, err
	}

	return workflowruntime.NewAdmission(
		workflows,
		artifacts,
		toolInspector,
		mcpPreparer,
		invocations,
	)
}

func InitComposedWorkflowSessionRuntime(
	ctx context.Context,
	wrapper *WorkflowSessionWrapper,
	store *sessionstore.Store,
	params WorkflowSessionParams,
) error {
	if wrapper == nil ||
		store == nil ||
		params.Workflow == nil ||
		params.BaseTurns == nil ||
		params.DefaultModelResolver == nil {
		return errWorkflowSessionDependencies
	}

	params.Workflow.SetApplicationDefaultModelResolver(
		params.DefaultModelResolver,
	)
	baseBinder, err := workflowsessionRuntime.NewBaseToolBinder(
		params.DirectTools,
	)
	if err != nil {
		return err
	}
	interpreter, err := workflowsessionRuntime.NewWorkflowInterpreter()
	if err != nil {
		return err
	}

	events := params.Events
	if events == nil {
		events = newWorkflowSessionRuntimeEventPublisher(wrapper)
	}
	catalog := params.Catalog
	if catalog == nil {
		catalog = workflowruntime.NewStaticWorkflowCatalog(
			params.DefaultWorkflow,
		)
	}
	dependencies := workflowsessionRuntime.RuntimeDependencies{
		Binder:      baseBinder,
		Checkpoints: store,
		Recovery:    store,
		Events:      events,
		BaseTurns:   params.BaseTurns,
		Interpreters: append(
			workflowsessionRuntime.NewBuiltinInterpreters(),
			interpreter,
		),
	}

	runtimeValue, err := workflowsessionRuntime.NewRuntime(dependencies)
	if err != nil {
		return err
	}
	if err := runtimeValue.Restore(ctx); err != nil {
		runtimeValue.Close()
		return err
	}

	service, err := workflowruntime.NewSessionService(
		params.BaseTurns,
		runtimeValue,
		params.Workflow,
		workflowruntime.SessionServiceConfig{
			DefaultWorkflow:         params.DefaultWorkflow,
			OrdinaryMessageWorkflow: params.OrdinaryMessageWorkflow,
			DefaultWorkflowResolver: params.DefaultWorkflowResolver,
			Catalog:                 catalog,
		},
	)
	if err != nil {
		runtimeValue.Close()
		return err
	}
	if err := InitWorkflowSessionWrapper(
		wrapper,
		runtimeValue,
		service,
	); err != nil {
		runtimeValue.Close()
		return err
	}
	return nil
}
