package main

import (
	"context"
	"errors"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	mcpConnection "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/mcp/connection"
	skillRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/skill"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/mcpruntime"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/modelruntime"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/skillruntime"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/toolruntime"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/workflowruntime"
	"github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/artifact"
	agentAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/agent"
	"github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/core/composition"
	textAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/text"
	toolAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/tool"
	workflowAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/workflow"
	workspaceAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/workspace"
	"github.com/flexigpt/flexigpt-app/internal/sessionstorev3"
)

type WorkflowSessionParams struct {
	Events      workflowsessionRuntime.EventPublisher
	Workflow    *workflowruntime.Admission
	BaseTurns   *basesession.Runtime
	DirectTools basesession.DirectToolService
}

func newWorkflowSessionAdmission(
	artifacts artifact.API,
	resolver *composition.Resolver,
	tools *toolAPI.Service,
	models *modelruntime.SourceResolver,
	agents *agentAPI.Service,
	mcpRuntime *mcpConnection.MCPRuntimeManager,
	workspaces *workspaceAPI.Service,
	texts *textAPI.Service,
	skillResolver *skillruntime.Resolver,
	skillService *skillRuntime.Service,
) (*workflowruntime.Admission, error) {
	if resolver == nil {
		return nil, errors.New("workflow composition resolver is unavailable")
	}
	if artifacts == nil ||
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

	workflows, err := workflowAPI.NewService(resolver)
	if err != nil {
		return nil, err
	}
	toolInspector, err := toolruntime.NewWorkflowToolPreparer(tools)
	if err != nil {
		return nil, err
	}
	instructionRenderer, err := skillruntime.NewInstructionRenderer(skillResolver, skillService)
	if err != nil {
		return nil, err
	}
	mcpPreparer, err := mcpruntime.NewWorkflowTargetPreparer(mcpRuntime)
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
	store *sessionstorev3.Store,
	params WorkflowSessionParams,
) error {
	if wrapper == nil ||
		store == nil ||
		params.Workflow == nil {
		return errWorkflowSessionDependencies
	}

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
		events = wrapper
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

	commands, err := workflowruntime.NewWorkflowCommandService(
		runtimeValue,
		params.Workflow,
	)
	if err != nil {
		runtimeValue.Close()
		return err
	}
	if err := InitWorkflowSessionWrapper(
		wrapper,
		runtimeValue,
		store,
		commands,
	); err != nil {
		runtimeValue.Close()
		return err
	}
	return nil
}
