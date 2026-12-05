package sessionruntime

import (
	"context"
	"errors"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/contributionruntime"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/mcpruntime"
	"github.com/flexigpt/flexigpt-app/internal/agentruntimesetup/toolruntime"
)

type directToolService struct {
	artifacts contributionruntime.ArtifactReader
	goTools   *toolruntime.WorkflowToolPreparer
	mcpTools  *mcpruntime.WorkflowTargetPreparer
	executor  basesession.ToolExecutor
}

func newDirectToolService(
	dependencies Dependencies,
	executor basesession.ToolExecutor,
) (*directToolService, error) {
	if dependencies.ArtifactSnapshots == nil ||
		dependencies.Tools == nil ||
		dependencies.MCPRuntime == nil ||
		executor == nil {
		return nil, errors.New(
			"direct tool service dependencies are incomplete",
		)
	}

	goTools, err := toolruntime.NewWorkflowToolPreparer(dependencies.Tools)
	if err != nil {
		return nil, err
	}
	mcpTools, err := mcpruntime.NewWorkflowTargetPreparer(
		dependencies.MCPRuntime,
	)
	if err != nil {
		return nil, err
	}

	return &directToolService{
		artifacts: dependencies.ArtifactSnapshots,
		goTools:   goTools,
		mcpTools:  mcpTools,
		executor:  executor,
	}, nil
}

func (s *directToolService) PrepareDirectTool(
	ctx context.Context,
	request basesession.DirectToolPreparationRequest,
) (basesession.PreparedDirectTool, error) {
	if s == nil {
		return basesession.PreparedDirectTool{}, basesession.ErrDirectToolUnavailable
	}
	if err := request.Target.Validate(); err != nil {
		return basesession.PreparedDirectTool{}, err
	}

	switch request.Target.Kind {
	case basesession.DirectToolTargetArtifact:
		pin, err := contributionruntime.PinArtifactSelection(
			ctx,
			s.artifacts,
			*request.Target.Artifact,
		)
		if err != nil {
			return basesession.PreparedDirectTool{}, err
		}
		return s.goTools.PrepareDirectTool(ctx, pin)

	case basesession.DirectToolTargetMCP:
		pin, err := contributionruntime.PinArtifactSelection(
			ctx,
			s.artifacts,
			*request.Target.MCPServer,
		)
		if err != nil {
			return basesession.PreparedDirectTool{}, err
		}
		return s.mcpTools.PrepareDirectMCPTool(
			ctx,
			pin,
			request.Target.MCPToolName,
		)

	default:
		return basesession.PreparedDirectTool{}, errors.New(
			"direct tool target kind is invalid",
		)
	}
}

func (s *directToolService) EvaluateDirectTool(
	ctx context.Context,
	request basesession.DirectToolExecutionRequest,
) (basesession.ToolEvaluation, error) {
	if err := request.Invocation.Validate(); err != nil {
		return basesession.ToolEvaluation{}, err
	}
	return s.executor.EvaluateTool(
		ctx,
		basesession.ToolExecutionRequest{
			ToolCall:      directToolCall(request.Invocation),
			Authorization: request.Authorization.Clone(),
		},
	)
}

func (s *directToolService) ExecuteDirectTool(
	ctx context.Context,
	request basesession.DirectToolExecutionRequest,
) (basesession.ToolExecutionResult, error) {
	if err := request.Invocation.Validate(); err != nil {
		return basesession.ToolExecutionResult{}, err
	}
	return s.executor.ExecuteTool(
		ctx,
		basesession.ToolExecutionRequest{
			ToolCall:      directToolCall(request.Invocation),
			Authorization: request.Authorization.Clone(),
		},
	)
}

func (s *directToolService) ResolveDirectToolWait(
	ctx context.Context,
	request basesession.DirectToolWaitResolutionRequest,
) (basesession.ToolWaitResolution, error) {
	if err := request.Invocation.Validate(); err != nil {
		return basesession.ToolWaitResolution{}, err
	}
	return s.executor.ResolveToolWait(
		ctx,
		basesession.ToolWaitResolutionRequest{
			ToolCall:          directToolCall(request.Invocation),
			Resolution:        request.Resolution,
			Input:             request.Input.Clone(),
			ExecutorReference: request.ExecutorReference,
		},
	)
}

func directToolCall(
	invocation basesession.DirectToolInvocation,
) basesession.ToolCall {
	return basesession.ToolCall{
		ID:          basesession.ToolCallID(invocation.ID),
		Name:        invocation.Tool.Name,
		DisplayName: invocation.Tool.DisplayName,
		Description: invocation.Tool.Description,
		Type:        invocation.Tool.Type,
		Arguments:   invocation.Arguments.Clone(),
		Binding:     invocation.Tool.Binding,
		Required:    false,
		Source:      directToolCallSource(invocation.Origin),
	}
}

func directToolCallSource(
	origin basesession.DirectToolOrigin,
) basesession.ToolCallSource {
	switch origin {
	case basesession.DirectToolOriginUser:
		return basesession.ToolCallSourceUser
	case basesession.DirectToolOriginApp:
		return basesession.ToolCallSourceApp
	case basesession.DirectToolOriginAutomation:
		return basesession.ToolCallSourceAutomation
	default:
		return basesession.ToolCallSourceModel
	}
}
