package workflowsessionruntime

import (
	"context"
	"errors"
	"fmt"

	attachmentRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/attachment"
	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	inferenceRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/inference"
	mcpConnection "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/mcp/connection"
	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/mcp/invocation"
	skillRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/skill"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/attachmentruntime"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/contributionruntime"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/mcpruntime"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/modelruntime"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/skillruntime"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/toolruntime"
	"github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/artifact"
	agentAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/agent"
	textAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/text"
	toolAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/tool"
	workspaceAPI "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/workspace"
)

type Dependencies struct {
	Artifacts       artifact.API
	Providers       *inferenceRuntime.ProviderSetAPI
	Models          *modelruntime.SourceResolver
	Agents          *agentAPI.Service
	Workspaces      *workspaceAPI.Service
	Texts           *textAPI.Service
	Tools           *toolAPI.Service
	ToolCaller      toolruntime.GoToolCaller
	SkillResolver   *skillruntime.Resolver
	SkillRuntime    *skillRuntime.Service
	MCPRuntime      *mcpConnection.MCPRuntimeManager
	MCPBridge       *invocation.ToolBridge
	AttachmentStore attachmentRuntime.SnapshotStore
}

type Binder struct {
	deps Dependencies

	goTools           *toolruntime.V3Executor
	mcpTools          *mcpruntime.V3Executor
	skillTools        *skillruntime.V3Executor
	attachmentService *attachmentRuntime.Runtime
	attachments       *attachmentruntime.SessionV3Admitter
	contributions     *contributionruntime.Preparer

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
	if deps.Providers == nil || deps.Models == nil {
		return nil, errors.New("sessionv3 binder requires providers and models")
	}
	if deps.Tools == nil || deps.ToolCaller == nil {
		return nil, errors.New("sessionv3 binder requires tool service and runtime")
	}
	if deps.SkillResolver == nil || deps.SkillRuntime == nil {
		return nil, errors.New("sessionv3 binder requires skill resolver and runtime")
	}
	if deps.MCPRuntime == nil || deps.MCPBridge == nil {
		return nil, errors.New("sessionv3 binder requires mcp runtime and bridge")
	}

	if deps.Artifacts == nil {
		return nil, errors.New("sessionv3 binder requires artifact runtime")
	}
	if deps.AttachmentStore == nil {
		return nil, errors.New("sessionv3 binder requires attachment snapshot storage")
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
	contributions, err := contributionruntime.New(
		deps.Artifacts,
		deps.Agents,
		deps.Workspaces,
		deps.Texts,
		contributionruntime.WithInstructionSkillRenderer(skillTools),
		contributionruntime.WithMCPContributionPreparer(mcpTools),
	)
	if err != nil {
		return nil, err
	}

	attachmentService, err := attachmentRuntime.NewRuntime(deps.AttachmentStore)
	if err != nil {
		return nil, err
	}
	attachments := attachmentruntime.NewSessionV3Admitter(attachmentService)

	output.goTools = goTools
	output.mcpTools = mcpTools
	output.skillTools = skillTools
	output.attachmentService = attachmentService
	output.attachments = attachments
	output.contributions = contributions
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
	case workflowsessionRuntime.WorkItemTypeLLM:
		return b.bindLLM(ctx, req)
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

	if v, ok := bound.Private.(privateLLM); ok {
		return b.executeLLM(ctx, req, v)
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

func (b *Binder) AdmitAttachments(
	ctx context.Context,
	request basesession.AttachmentAdmissionRequest,
) ([]attachmentRuntime.AttachmentHandle, error) {
	if b == nil || b.attachments == nil {
		return nil, errors.New("session v3 attachment runtime is unavailable")
	}
	return b.attachments.AdmitAttachments(ctx, request)
}

func (b *Binder) PrepareUserMessageSkillTemplate(
	ctx context.Context,
	request workflowsessionRuntime.UserMessageSkillTemplatePreparationRequest,
) (workflowsessionRuntime.UserMessageSkillTemplateResult, error) {
	if b == nil || b.skillTools == nil {
		return workflowsessionRuntime.UserMessageSkillTemplateResult{}, errors.New(
			"session v3 skill runtime is unavailable",
		)
	}
	return b.skillTools.PrepareUserMessageTemplate(
		ctx,
		request.Skill,
		request.Arguments,
	)
}

func (b *Binder) PreviewInstructionSkill(
	ctx context.Context,
	request workflowsessionRuntime.InstructionSkillPreviewRequest,
) (workflowsessionRuntime.InstructionSkillPreviewResult, error) {
	if b == nil || b.skillTools == nil {
		return workflowsessionRuntime.InstructionSkillPreviewResult{}, errors.New(
			"session v3 skill runtime is unavailable",
		)
	}
	return b.skillTools.PreviewInstruction(ctx, request.Skill, request.Arguments)
}

func (b *Binder) PrepareAppTool(
	ctx context.Context,
	request workflowsessionRuntime.AppToolPreparationRequest,
) (workflowsessionRuntime.ToolCall, error) {
	if b == nil || b.mcpTools == nil {
		return workflowsessionRuntime.ToolCall{}, errors.New(
			"session v3 mcp app runtime is unavailable",
		)
	}
	return b.mcpTools.PrepareAppTool(ctx, request)
}

func (b *Binder) ReadAppResource(
	ctx context.Context,
	request workflowsessionRuntime.AppResourceReadRequest,
) (workflowsessionRuntime.AppResourceReadResult, error) {
	if b == nil || b.mcpTools == nil {
		return workflowsessionRuntime.AppResourceReadResult{}, errors.New(
			"session v3 mcp app runtime is unavailable",
		)
	}
	return b.mcpTools.ReadAppResource(ctx, request)
}

func (b *Binder) ValidateAppContext(
	ctx context.Context,
	request workflowsessionRuntime.AppContextStagingRequest,
) (basesession.AppContextUpdate, error) {
	if b == nil || b.mcpTools == nil {
		return basesession.AppContextUpdate{}, errors.New(
			"session v3 mcp app runtime is unavailable",
		)
	}
	return b.mcpTools.ValidateAppContext(ctx, request)
}

func (b *Binder) ValidatePortPlans(
	_ context.Context,
	request workflowsessionRuntime.WorkDispatchRequest,
) error {
	if len(request.WorkItem.Ports) == 0 {
		return nil
	}

	switch request.WorkItem.Type {
	case workflowsessionRuntime.WorkItemTypeLLM:
		return validateLLMPortTransport(request.WorkItem)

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
