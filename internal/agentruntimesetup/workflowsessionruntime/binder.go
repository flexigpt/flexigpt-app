package workflowsessionruntime

import (
	"context"
	"errors"
	"fmt"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	mcpConnection "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/mcp/connection"
	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/mcp/invocation"
	skillRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/skill"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/contributionruntime"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/mcpruntime"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/skillruntime"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/toolruntime"
	"github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/artifact"
	toolAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/tool"
)

type Dependencies struct {
	Artifacts     artifact.API
	Tools         *toolAPI.Service
	ToolCaller    toolruntime.GoToolCaller
	SkillResolver *skillruntime.Resolver
	SkillRuntime  *skillRuntime.Service
	MCPRuntime    *mcpConnection.MCPRuntimeManager
	MCPBridge     *invocation.ToolBridge
}

type Binder struct {
	deps Dependencies

	goTools    *toolruntime.V3Executor
	mcpTools   *mcpruntime.V3Executor
	skillTools *skillruntime.V3Executor

	deterministic workflowsessionRuntime.DeterministicExecutor
}

type binderArtifactPinVerifier struct {
	binder *Binder
}

func (v binderArtifactPinVerifier) VerifyArtifactPin(
	ctx context.Context,
	pin basesession.ArtifactPin,
) error {
	if v.binder == nil {
		return errors.New("session v3 binder is unavailable")
	}
	return contributionruntime.VerifyArtifactPin(ctx, v.binder.deps.Artifacts, pin)
}

func New(deps Dependencies) (*Binder, error) {
	if deps.Artifacts == nil {
		return nil, errors.New("workflow binder requires artifact access")
	}
	if deps.Tools == nil || deps.ToolCaller == nil {
		return nil, errors.New("workflow binder requires tool service and runtime")
	}
	if deps.SkillResolver == nil || deps.SkillRuntime == nil {
		return nil, errors.New("workflow binder requires skill resolver and runtime")
	}
	if deps.MCPRuntime == nil || deps.MCPBridge == nil {
		return nil, errors.New("workflow binder requires mcp runtime and bridge")
	}

	output := &Binder{
		deps: deps,
	}
	goTools, err := toolruntime.NewV3Executor(
		deps.Tools,
		deps.ToolCaller,
	)
	if err != nil {
		return nil, err
	}
	mcpTools, err := mcpruntime.NewV3Executor(
		deps.MCPRuntime,
		deps.MCPBridge,
		binderArtifactPinVerifier{binder: output},
	)
	if err != nil {
		return nil, err
	}
	skillTools, err := skillruntime.NewV3Executor(
		deps.SkillResolver,
		deps.SkillRuntime,
	)
	if err != nil {
		return nil, err
	}

	output.goTools = goTools
	output.mcpTools = mcpTools
	output.skillTools = skillTools
	return output, nil
}

func (b *Binder) BindWork(
	ctx context.Context,
	req workflowsessionRuntime.WorkDispatchRequest,
) (workflowsessionRuntime.BindResult, error) {
	if result, handled, err := b.deterministic.Bind(ctx, req); handled || err != nil {
		return result, err
	}

	switch req.WorkItem.Type {
	case workflowsessionRuntime.WorkItemTypeTool:
		return b.bindTool(ctx, req)
	default:
		return workflowsessionRuntime.BindResult{}, fmt.Errorf(
			"unsupported sessionv3 work item type %q",
			req.WorkItem.Type,
		)
	}
}

func (b *Binder) ExecuteWork(
	ctx context.Context,
	req workflowsessionRuntime.WorkDispatchRequest,
	bound workflowsessionRuntime.BoundWork,
) (workflowsessionRuntime.WorkExecutionResult, error) {
	if result, handled, err := b.deterministic.Execute(ctx, req, bound); handled || err != nil {
		return result, err
	}

	if req.WorkItem.Type == workflowsessionRuntime.WorkItemTypeTool {
		return b.executeTool(ctx, req, bound)
	}
	return workflowsessionRuntime.WorkExecutionResult{}, fmt.Errorf(
		"unknown bound work type %T",
		bound.Private,
	)
}

func (b *Binder) ResolveWait(
	ctx context.Context,
	req workflowsessionRuntime.WaitResolutionRequest,
) (workflowsessionRuntime.WaitResolutionResult, error) {
	if result, handled, err := b.deterministic.ResolveWait(ctx, req); handled || err != nil {
		return result, err
	}

	return b.resolveToolWait(ctx, req)
}

func (b *Binder) CloseExecutionBinding(
	ctx context.Context,
	executionID workflowsessionRuntime.ExecutionID,
) error {
	if b == nil || b.skillTools == nil {
		return nil
	}
	return b.skillTools.CloseExecution(ctx, executionID)
}

func (b *Binder) CloseProgramFrameBinding(
	ctx context.Context,
	executionID workflowsessionRuntime.ExecutionID,
	frameID workflowsessionRuntime.ProgramFrameID,
) error {
	if b == nil || b.skillTools == nil {
		return nil
	}
	return b.skillTools.CloseProgramFrame(
		ctx,
		executionID,
		frameID,
	)
}

func (b *Binder) ValidatePortPlans(
	_ context.Context,
	request workflowsessionRuntime.WorkDispatchRequest,
) error {
	if len(request.WorkItem.Ports) == 0 {
		return nil
	}

	switch request.WorkItem.Type {
	case workflowsessionRuntime.WorkItemTypeTool:
		return validateToolPortTransport(request.WorkItem)

	case workflowsessionRuntime.WorkItemTypeService,
		workflowsessionRuntime.WorkItemTypeActivity:
		return errors.New(
			"service and activity transport must be validated by the workflow binding layer",
		)

	default:
		return errors.New(
			"port adaptation is unavailable for this work item",
		)
	}
}
