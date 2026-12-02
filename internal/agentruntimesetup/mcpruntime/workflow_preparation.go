package mcpruntime

import (
	"context"
	"errors"
	"fmt"
	"maps"

	mcpConnection "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/mcp/connection"
	mcpServer "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/mcp/server"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	artifactModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/artifact/model"
	rootModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/root/model"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

type WorkflowTargetPreparer struct {
	runtime *mcpConnection.MCPRuntimeManager
}

func NewWorkflowTargetPreparer(
	runtime *mcpConnection.MCPRuntimeManager,
) (*WorkflowTargetPreparer, error) {
	if runtime == nil {
		return nil, errors.New("workflow mcp target preparer requires an mcp runtime")
	}
	return &WorkflowTargetPreparer{runtime: runtime}, nil
}

func (p *WorkflowTargetPreparer) PrepareWorkflowMCPTool(
	ctx context.Context,
	server workflowsessionRuntime.ArtifactPin,
	toolName string,
) (workflowsessionRuntime.WorkflowMCP, error) {
	if p == nil || p.runtime == nil {
		return workflowsessionRuntime.WorkflowMCP{}, errors.New(
			"workflow mcp target preparer is unavailable",
		)
	}
	return prepareWorkflowMCPTool(ctx, p.runtime, server, toolName)
}

// PrepareWorkflowMCPContribution captures immutable MCP discovery, policy,
// prompt context, and provider Tool choices for Workflow Model and Agent plans.
func (p *WorkflowTargetPreparer) PrepareWorkflowMCPContribution(
	ctx context.Context,
	server workflowsessionRuntime.ArtifactPin,
	selection workflowsessionRuntime.MCPServerSelection,
	owner workflowsessionRuntime.ConfigurationOwner,
) (workflowsessionRuntime.WorkflowPreparedMCP, error) {
	if p == nil || p.runtime == nil {
		return workflowsessionRuntime.WorkflowPreparedMCP{}, errors.New(
			"workflow mcp target preparer is unavailable",
		)
	}
	return prepareMCPContribution(ctx, p.runtime, server, selection, owner)
}

func prepareWorkflowMCPTool(
	ctx context.Context,
	runtime *mcpConnection.MCPRuntimeManager,
	server workflowsessionRuntime.ArtifactPin,
	toolName string,
) (workflowsessionRuntime.WorkflowMCP, error) {
	if runtime == nil {
		return workflowsessionRuntime.WorkflowMCP{}, errors.New(
			"workflow mcp runtime is unavailable",
		)
	}
	if server.RootID == "" ||
		server.ArtifactID == "" ||
		server.Revision == 0 ||
		server.Digest == "" {
		return workflowsessionRuntime.WorkflowMCP{}, errors.New(
			"workflow mcp server artifact pin is incomplete",
		)
	}

	ref := artifactModel.ArtifactRef{
		RootID:     rootModel.RootID(server.RootID),
		ArtifactID: artifactModel.ArtifactID(server.ArtifactID),
	}
	if err := ref.Validate(); err != nil {
		return workflowsessionRuntime.WorkflowMCP{}, err
	}

	serverID, err := ServerIDForArtifact(ref)
	if err != nil {
		return workflowsessionRuntime.WorkflowMCP{}, err
	}
	status, err := runtime.Status(ctx, serverID)
	if err != nil {
		return workflowsessionRuntime.WorkflowMCP{}, err
	}
	if status == nil || status.Status != mcpServer.MCPServerStatusReady {
		return workflowsessionRuntime.WorkflowMCP{}, fmt.Errorf(
			"workflow mcp server %q is not connected",
			serverID,
		)
	}
	if status.SnapshotDigest == "" {
		return workflowsessionRuntime.WorkflowMCP{}, errors.New(
			"workflow mcp server has no discovery snapshot digest",
		)
	}

	tools, err := runtime.ListTools(ctx, serverID)
	if err != nil {
		return workflowsessionRuntime.WorkflowMCP{}, err
	}
	for _, tool := range tools {
		if tool.ToolName != toolName {
			continue
		}
		if !v3MCPToolAvailable(tool) {
			return workflowsessionRuntime.WorkflowMCP{}, fmt.Errorf(
				"workflow mcp tool %q is unavailable",
				toolName,
			)
		}
		return workflowsessionRuntime.WorkflowMCP{
			Server:           server,
			ToolName:         tool.ToolName,
			ProviderToolName: tool.ProviderToolName,
			ChoiceID:         tool.ChoiceID,
			ToolDigest:       tool.Digest,
			ApprovalRule:     string(tool.ApprovalRule),
			ExecutionMode:    string(tool.ExecutionMode),
			DiscoveryDigest:  status.SnapshotDigest,
		}, nil
	}
	return workflowsessionRuntime.WorkflowMCP{}, fmt.Errorf(
		"workflow mcp tool %q is unavailable",
		toolName,
	)
}

func prepareMCPContribution(
	ctx context.Context,
	runtime *mcpConnection.MCPRuntimeManager,
	server workflowsessionRuntime.ArtifactPin,
	selection workflowsessionRuntime.MCPServerSelection,
	owner workflowsessionRuntime.ConfigurationOwner,
) (workflowsessionRuntime.WorkflowPreparedMCP, error) {
	if runtime == nil {
		return workflowsessionRuntime.WorkflowPreparedMCP{}, errors.New(
			"workflow mcp runtime is unavailable",
		)
	}
	if server.RootID == "" ||
		server.ArtifactID == "" ||
		server.Revision == 0 ||
		server.Digest == "" {
		return workflowsessionRuntime.WorkflowPreparedMCP{}, errors.New(
			"workflow mcp server artifact pin is incomplete",
		)
	}

	serverID, err := workflowMCPServerID(server)
	if err != nil {
		return workflowsessionRuntime.WorkflowPreparedMCP{}, err
	}
	status, err := runtime.Status(ctx, serverID)
	if err != nil {
		return workflowsessionRuntime.WorkflowPreparedMCP{}, err
	}
	if status == nil || status.Status != mcpServer.MCPServerStatusReady {
		return workflowsessionRuntime.WorkflowPreparedMCP{}, fmt.Errorf(
			"workflow mcp server %q is not connected",
			serverID,
		)
	}
	if status.SnapshotDigest == "" {
		return workflowsessionRuntime.WorkflowPreparedMCP{}, errors.New(
			"workflow mcp server has no discovery snapshot digest",
		)
	}

	exposure := selection.ToolExposure
	if exposure == "" {
		exposure = workflowsessionRuntime.MCPToolExposureAll
	}
	normalizedSelection := selection
	normalizedSelection.ToolExposure = exposure

	serverDisplay, contextValues, err := collectMCPServerContext(
		ctx,
		runtime,
		serverID,
		status,
		normalizedSelection,
	)
	if err != nil {
		return workflowsessionRuntime.WorkflowPreparedMCP{}, err
	}
	choices, err := collectMCPServerChoices(
		ctx,
		runtime,
		serverID,
		&server,
		normalizedSelection,
	)
	if err != nil {
		return workflowsessionRuntime.WorkflowPreparedMCP{}, err
	}

	preparedTools := make([]workflowsessionRuntime.ToolDispatchPlan, 0, len(choices))
	for _, item := range choices {
		rawChoice, encodeErr := jsonutil.EncodeToJSONRaw(item.Choice)
		if encodeErr != nil {
			return workflowsessionRuntime.WorkflowPreparedMCP{}, encodeErr
		}
		canonicalChoice, canonicalErr := jsonutil.CanonicalValueFrom(rawChoice)
		if canonicalErr != nil {
			return workflowsessionRuntime.WorkflowPreparedMCP{}, canonicalErr
		}
		preparedTools = append(preparedTools, workflowsessionRuntime.ToolDispatchPlan{
			Call:   item.Call,
			Choice: canonicalChoice,
		})
	}

	templates := make([]workflowsessionRuntime.MCPResourceTemplateSelection, len(selection.ResourceTemplates))
	for index := range selection.ResourceTemplates {
		templates[index] = selection.ResourceTemplates[index]
		templates[index].Arguments = maps.Clone(selection.ResourceTemplates[index].Arguments)
	}
	prompts := make([]workflowsessionRuntime.MCPPromptSelection, len(selection.Prompts))
	for index := range selection.Prompts {
		prompts[index] = selection.Prompts[index]
		prompts[index].Arguments = maps.Clone(selection.Prompts[index].Arguments)
	}

	output := workflowsessionRuntime.WorkflowPreparedMCP{
		Server:                    server,
		IncludeServerInstructions: selection.IncludeServerInstructions,
		ToolExposure:              exposure,
		Tools:                     append([]workflowsessionRuntime.MCPToolSelection(nil), selection.SelectedTools...),
		Resources:                 append([]workflowsessionRuntime.MCPResourceSelection(nil), selection.Resources...),
		ResourceTemplates:         templates,
		Prompts:                   prompts,
		Owner:                     owner,
		Prepared:                  true,
		DiscoveryDigest:           status.SnapshotDigest,
		ServerDisplay:             serverDisplay,
		Context:                   contextValues,
		PreparedTools:             preparedTools,
	}
	return output, output.Validate()
}
