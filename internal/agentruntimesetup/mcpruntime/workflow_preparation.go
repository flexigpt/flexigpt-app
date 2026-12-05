package mcpruntime

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"sort"
	"strings"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	mcpConnection "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/mcp/connection"
	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/mcp/invocation"
	mcpServer "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/mcp/server"
	artifactModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/artifact/model"
	rootModel "github.com/flexigpt/flexigpt-app/internal/artifactory-go/store/root/model"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
	"github.com/flexigpt/flexigpt-app/internal/mcppolicy"
	inferenceSpec "github.com/flexigpt/inference-go/spec"
)

const (
	workflowMCPDefaultServerLabel      = "MCP server"
	workflowMCPDefaultToolDisplayName  = "MCP Tool"
	workflowMCPInstructionsHeading     = "### MCP server instructions"
	workflowMCPResourceHeading         = "### MCP resource"
	workflowMCPResourceTemplateHeading = "### MCP resource template"
	workflowMCPPromptHeading           = "### MCP prompt"
	workflowMCPPreparedChoicePrefix    = "prepared-choice:"
)

func workflowMCPServerID(
	pin basesession.ArtifactPin,
) (mcpServer.ServerID, error) {
	return ServerIDForArtifactPin(pin)
}

func collectWorkflowMCPServerContext(
	ctx context.Context,
	runtime *mcpConnection.MCPRuntimeManager,
	serverID mcpServer.ServerID,
	status *mcpServer.MCPServerRuntimeSnapshot,
	selection basesession.MCPServerSelection,
) (label string, contextValues []string, err error) {
	label = MCPServerDisplayLabel(status)

	output := make([]string, 0)
	if selection.IncludeServerInstructions &&
		status != nil &&
		strings.TrimSpace(status.Instructions) != "" {
		output = append(output, strings.Join([]string{
			workflowMCPInstructionsHeading,
			"server: " + label,
			status.Instructions,
		}, "\n\n"))
	}

	if err := appendWorkflowMCPResourceContext(
		ctx,
		runtime,
		&output,
		serverID,
		label,
		selection.Resources,
	); err != nil {
		return "", nil, err
	}
	if err := appendWorkflowMCPResourceTemplateContext(
		ctx,
		runtime,
		&output,
		serverID,
		label,
		selection.ResourceTemplates,
	); err != nil {
		return "", nil, err
	}
	if err := appendWorkflowMCPPromptContext(
		ctx,
		runtime,
		&output,
		serverID,
		label,
		selection.Prompts,
	); err != nil {
		return "", nil, err
	}
	return label, output, nil
}

func collectWorkflowMCPServerTools(
	ctx context.Context,
	runtime *mcpConnection.MCPRuntimeManager,
	serverID mcpServer.ServerID,
	selection basesession.MCPServerSelection,
) ([]basesession.PreparedToolChoice, error) {
	available, err := runtime.ListTools(ctx, serverID)
	if err != nil {
		return nil, err
	}
	selected, err := selectWorkflowMCPTools(available, selection)
	if err != nil {
		return nil, err
	}

	sort.Slice(selected, func(left, right int) bool {
		return selected[left].ProviderToolName <
			selected[right].ProviderToolName
	})

	output := make(
		[]basesession.PreparedToolChoice,
		0,
		len(selected),
	)
	for _, tool := range selected {
		schema := tool.InputSchema
		if len(schema) == 0 {
			schema = map[string]any{"type": "object"}
		}

		choice := inferenceSpec.ToolChoice{
			Type:        inferenceSpec.ToolTypeFunction,
			ID:          tool.ChoiceID,
			Name:        tool.ProviderToolName,
			Description: workflowMCPToolDescription(tool),
			Arguments:   schema,
		}
		mapping := invocation.MappedToolBinding{
			Server:           serverID,
			ProviderToolName: tool.ProviderToolName,
			ChoiceID:         tool.ChoiceID,
			ToolName:         tool.ToolName,
			ToolDigest:       tool.Digest,
			ApprovalRule:     tool.ApprovalRule,
			ExecutionMode:    tool.ExecutionMode,
			AppResourceURI:   appResourceURI(tool.App),
			Visibility:       appVisibility(tool.App),
		}
		bindingData, err := ToolBindingDataForMapping(mapping)
		if err != nil {
			return nil, err
		}

		rawChoice, err := jsonutil.EncodeToJSONRaw(choice)
		if err != nil {
			return nil, err
		}
		canonicalChoice, err := jsonutil.CanonicalValueFrom(rawChoice)
		if err != nil {
			return nil, err
		}

		output = append(output, basesession.PreparedToolChoice{
			Proposal: basesession.ToolCallProposal{
				ID: basesession.ToolCallID(
					workflowMCPPreparedChoicePrefix + choice.ID,
				),
				Name:     choice.Name,
				ChoiceID: choice.ID,
				Type:     choice.Type,
				DisplayName: firstNonBlank(
					tool.DisplayName,
					tool.ToolName,
					workflowMCPDefaultToolDisplayName,
				),
				Description: strings.TrimSpace(tool.Description),
				Arguments:   jsonutil.MustCanonicalValue(map[string]any{}),
				Required:    true,
				Automatic: tool.ExecutionMode ==
					mcppolicy.MCPExecutionModeAuto,
				Source: basesession.ToolCallSourceModel,
				Binding: basesession.ToolBinding{
					Kind: basesession.ToolBindingKindMCP,
					Data: bindingData,
				},
			},
			Choice: canonicalChoice,
		})
	}

	return output, nil
}

func selectWorkflowMCPTools(
	available []mcpServer.MCPToolCapability,
	selection basesession.MCPServerSelection,
) ([]mcpServer.MCPToolCapability, error) {
	switch selection.ToolExposure {
	case basesession.MCPToolExposureNone:
		return nil, nil

	case basesession.MCPToolExposureAll:
		output := make([]mcpServer.MCPToolCapability, 0, len(available))
		for _, tool := range available {
			if ToolAvailableForModel(tool) {
				output = append(output, tool)
			}
		}
		return output, nil

	case basesession.MCPToolExposureSelected:
		byName := make(
			map[string]mcpServer.MCPToolCapability,
			len(available),
		)
		for _, tool := range available {
			byName[tool.ToolName] = tool
		}

		output := make(
			[]mcpServer.MCPToolCapability,
			0,
			len(selection.SelectedTools),
		)
		for _, requested := range selection.SelectedTools {
			tool, found := byName[requested.ToolName]
			if !found || !ToolAvailableForModel(tool) {
				return nil, fmt.Errorf(
					"selected mcp tool %q is unavailable",
					requested.ToolName,
				)
			}
			if requested.ExpectedDigest != "" &&
				requested.ExpectedDigest != tool.Digest {
				return nil, fmt.Errorf(
					"selected mcp tool %q changed since selection",
					requested.ToolName,
				)
			}

			constrained, err := ConstrainToolSelection(tool, requested)
			if err != nil {
				return nil, err
			}
			output = append(output, constrained)
		}
		return output, nil

	default:
		return nil, fmt.Errorf(
			"unsupported mcp tool exposure %q",
			selection.ToolExposure,
		)
	}
}

func appendWorkflowMCPResourceContext(
	ctx context.Context,
	runtime *mcpConnection.MCPRuntimeManager,
	output *[]string,
	serverID mcpServer.ServerID,
	label string,
	selections []basesession.MCPResourceSelection,
) error {
	if len(selections) == 0 {
		return nil
	}

	available, err := runtime.ListResources(ctx, serverID)
	if err != nil {
		return err
	}
	byURI := make(map[string]mcpServer.MCPResourceRef, len(available))
	for _, resource := range available {
		byURI[resource.URI] = resource
	}

	for _, selection := range selections {
		resource, found := byURI[selection.URI]
		if !found {
			return fmt.Errorf(
				"selected mcp resource %q is unavailable",
				selection.URI,
			)
		}
		if selection.ExpectedDigest != "" &&
			selection.ExpectedDigest != resource.Digest {
			return fmt.Errorf(
				"selected mcp resource %q changed since selection",
				selection.URI,
			)
		}

		response, err := runtime.ReadResource(ctx, serverID, selection.URI)
		if err != nil {
			return err
		}
		if response == nil {
			return errors.New("mcp resource read returned no response")
		}
		text := MCPContentsText(response.Contents)
		if strings.TrimSpace(text) == "" {
			return fmt.Errorf(
				"selected mcp resource %q returned no textual context",
				selection.URI,
			)
		}
		*output = append(*output, strings.Join([]string{
			workflowMCPResourceHeading,
			"server: " + label,
			"uri: " + selection.URI,
			text,
		}, "\n\n"))
	}
	return nil
}

func appendWorkflowMCPResourceTemplateContext(
	ctx context.Context,
	runtime *mcpConnection.MCPRuntimeManager,
	output *[]string,
	serverID mcpServer.ServerID,
	label string,
	selections []basesession.MCPResourceTemplateSelection,
) error {
	if len(selections) == 0 {
		return nil
	}

	available, err := runtime.ListResourceTemplates(ctx, serverID)
	if err != nil {
		return err
	}
	byTemplate := make(
		map[string]mcpServer.MCPResourceTemplateRef,
		len(available),
	)
	for _, resource := range available {
		byTemplate[resource.URITemplate] = resource
	}

	for _, selection := range selections {
		template, found := byTemplate[selection.URITemplate]
		if !found {
			return fmt.Errorf(
				"selected mcp resource template %q is unavailable",
				selection.URITemplate,
			)
		}
		if selection.ExpectedDigest != "" &&
			selection.ExpectedDigest != template.Digest {
			return fmt.Errorf(
				"selected mcp resource template %q changed since selection",
				selection.URITemplate,
			)
		}

		uri, err := ResolveResourceTemplateURI(
			selection.URITemplate,
			selection.Arguments,
		)
		if err != nil {
			return err
		}
		response, err := runtime.ReadResource(ctx, serverID, uri)
		if err != nil {
			return err
		}
		if response == nil {
			return errors.New("mcp resource template read returned no response")
		}
		text := MCPContentsText(response.Contents)
		if strings.TrimSpace(text) == "" {
			return fmt.Errorf(
				"selected mcp resource template %q returned no textual context",
				selection.URITemplate,
			)
		}
		*output = append(*output, strings.Join([]string{
			workflowMCPResourceTemplateHeading,
			"server: " + label,
			"uri: " + uri,
			text,
		}, "\n\n"))
	}
	return nil
}

func appendWorkflowMCPPromptContext(
	ctx context.Context,
	runtime *mcpConnection.MCPRuntimeManager,
	output *[]string,
	serverID mcpServer.ServerID,
	label string,
	selections []basesession.MCPPromptSelection,
) error {
	if len(selections) == 0 {
		return nil
	}

	available, err := runtime.ListPrompts(ctx, serverID)
	if err != nil {
		return err
	}
	byName := make(map[string]mcpServer.MCPPromptRef, len(available))
	for _, prompt := range available {
		byName[prompt.PromptName] = prompt
	}

	for _, selection := range selections {
		prompt, found := byName[selection.PromptName]
		if !found {
			return fmt.Errorf(
				"selected mcp prompt %q is unavailable",
				selection.PromptName,
			)
		}
		if selection.ExpectedDigest != "" &&
			selection.ExpectedDigest != prompt.Digest {
			return fmt.Errorf(
				"selected mcp prompt %q changed since selection",
				selection.PromptName,
			)
		}

		response, err := runtime.GetPrompt(
			ctx,
			serverID,
			selection.PromptName,
			selection.Arguments,
		)
		if err != nil {
			return err
		}
		if response == nil {
			return errors.New("mcp prompt read returned no response")
		}

		parts := make([]string, 0, len(response.Messages))
		for _, message := range response.Messages {
			text := MCPContentText(message.Content)
			if strings.TrimSpace(text) != "" {
				parts = append(parts, message.Role+":\n"+text)
			}
		}
		if len(parts) == 0 {
			return fmt.Errorf(
				"selected mcp prompt %q returned no textual context",
				selection.PromptName,
			)
		}

		*output = append(*output, strings.Join([]string{
			workflowMCPPromptHeading,
			"server: " + label,
			"name: " + selection.PromptName,
			strings.Join(parts, "\n\n"),
		}, "\n\n"))
	}
	return nil
}

func workflowMCPToolDescription(
	tool mcpServer.MCPToolCapability,
) string {
	return firstNonBlank(
		strings.TrimSpace(tool.Description),
		tool.DisplayName,
		tool.ToolName,
	)
}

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

// PrepareWorkflowMCPTool captures the same durable Base Tool proposal used by
// direct graph Tool execution. It does not return a Workflow-owned Tool model.
func (p *WorkflowTargetPreparer) PrepareWorkflowMCPTool(
	ctx context.Context,
	server basesession.ArtifactPin,
	toolName string,
) (basesession.ToolCallProposal, error) {
	if p == nil || p.runtime == nil {
		return basesession.ToolCallProposal{}, errors.New(
			"workflow mcp target preparer is unavailable",
		)
	}
	return prepareWorkflowMCPTool(ctx, p.runtime, server, toolName)
}

// PrepareMCPContribution captures immutable MCP discovery, policy,
// prompt context, and provider Tool choices for Workflow Model and Agent plans.
func (p *WorkflowTargetPreparer) PrepareMCPContribution(
	ctx context.Context,
	server basesession.ArtifactPin,
	selection basesession.MCPServerSelection,
	owner basesession.ConfigurationOwner,
) (basesession.PreparedMCPContribution, error) {
	if p == nil || p.runtime == nil {
		return basesession.PreparedMCPContribution{}, errors.New(
			"workflow mcp target preparer is unavailable",
		)
	}
	return prepareMCPContribution(ctx, p.runtime, server, selection, owner)
}

func prepareWorkflowMCPTool(
	ctx context.Context,
	runtime *mcpConnection.MCPRuntimeManager,
	server basesession.ArtifactPin,
	toolName string,
) (basesession.ToolCallProposal, error) {
	if runtime == nil {
		return basesession.ToolCallProposal{}, errors.New(
			"workflow mcp runtime is unavailable",
		)
	}
	if server.RootID == "" ||
		server.ArtifactID == "" ||
		server.Revision == 0 ||
		server.Digest == "" {
		return basesession.ToolCallProposal{}, errors.New(
			"workflow mcp server artifact pin is incomplete",
		)
	}

	ref := artifactModel.ArtifactRef{
		RootID:     rootModel.RootID(server.RootID),
		ArtifactID: artifactModel.ArtifactID(server.ArtifactID),
	}
	if err := ref.Validate(); err != nil {
		return basesession.ToolCallProposal{}, err
	}

	serverID, err := ServerIDForArtifact(ref)
	if err != nil {
		return basesession.ToolCallProposal{}, err
	}
	status, err := runtime.Status(ctx, serverID)
	if err != nil {
		return basesession.ToolCallProposal{}, err
	}
	if status == nil || status.Status != mcpServer.MCPServerStatusReady {
		return basesession.ToolCallProposal{}, fmt.Errorf(
			"workflow mcp server %q is not connected",
			serverID,
		)
	}
	if status.SnapshotDigest == "" {
		return basesession.ToolCallProposal{}, errors.New(
			"workflow mcp server has no discovery snapshot digest",
		)
	}

	tools, err := runtime.ListTools(ctx, serverID)
	if err != nil {
		return basesession.ToolCallProposal{}, err
	}
	for _, tool := range tools {
		if tool.ToolName != toolName {
			continue
		}
		if !ToolAvailableForModel(tool) {
			return basesession.ToolCallProposal{}, fmt.Errorf(
				"workflow mcp tool %q is unavailable",
				toolName,
			)
		}
		binding, bindErr := ToolBindingDataForMapping(
			invocation.MappedToolBinding{
				Server:           serverID,
				ProviderToolName: tool.ProviderToolName,
				ChoiceID:         tool.ChoiceID,
				ToolName:         tool.ToolName,
				ToolDigest:       tool.Digest,
				ApprovalRule:     tool.ApprovalRule,
				ExecutionMode:    tool.ExecutionMode,
				AppResourceURI:   appResourceURI(tool.App),
				Visibility:       appVisibility(tool.App),
			},
		)
		if bindErr != nil {
			return basesession.ToolCallProposal{}, bindErr
		}
		return basesession.ToolCallProposal{
			Name:     tool.ProviderToolName,
			ChoiceID: tool.ChoiceID,
			DisplayName: firstNonBlank(
				tool.DisplayName,
				tool.ToolName,
				workflowMCPDefaultToolDisplayName,
			),
			Description: strings.TrimSpace(tool.Description),
			Type:        inferenceSpec.ToolTypeFunction,
			Arguments:   jsonutil.MustCanonicalValue(map[string]any{}),
			Required:    true,
			Automatic:   tool.ExecutionMode == mcppolicy.MCPExecutionModeAuto,
			Source:      basesession.ToolCallSourceModel,
			Binding: basesession.ToolBinding{
				Kind: basesession.ToolBindingKindMCP,
				Data: binding,
			},
		}, nil
	}
	return basesession.ToolCallProposal{}, fmt.Errorf(
		"workflow mcp tool %q is unavailable",
		toolName,
	)
}

func prepareMCPContribution(
	ctx context.Context,
	runtime *mcpConnection.MCPRuntimeManager,
	server basesession.ArtifactPin,
	selection basesession.MCPServerSelection,
	owner basesession.ConfigurationOwner,
) (basesession.PreparedMCPContribution, error) {
	if runtime == nil {
		return basesession.PreparedMCPContribution{}, errors.New(
			"workflow mcp runtime is unavailable",
		)
	}
	if server.RootID == "" ||
		server.ArtifactID == "" ||
		server.Revision == 0 ||
		server.Digest == "" {
		return basesession.PreparedMCPContribution{}, errors.New(
			"workflow mcp server artifact pin is incomplete",
		)
	}

	serverID, err := workflowMCPServerID(server)
	if err != nil {
		return basesession.PreparedMCPContribution{}, err
	}
	status, err := runtime.Status(ctx, serverID)
	if err != nil {
		return basesession.PreparedMCPContribution{}, err
	}
	if status == nil || status.Status != mcpServer.MCPServerStatusReady {
		return basesession.PreparedMCPContribution{}, fmt.Errorf(
			"workflow mcp server %q is not connected",
			serverID,
		)
	}
	if status.SnapshotDigest == "" {
		return basesession.PreparedMCPContribution{}, errors.New(
			"workflow mcp server has no discovery snapshot digest",
		)
	}

	exposure := selection.ToolExposure
	if exposure == "" {
		exposure = basesession.MCPToolExposureAll
	}
	normalizedSelection := selection
	normalizedSelection.ToolExposure = exposure

	serverDisplay, contextValues, err := collectWorkflowMCPServerContext(
		ctx,
		runtime,
		serverID,
		status,
		normalizedSelection,
	)
	if err != nil {
		return basesession.PreparedMCPContribution{}, err
	}
	preparedTools, err := collectWorkflowMCPServerTools(
		ctx,
		runtime,
		serverID,
		normalizedSelection,
	)
	if err != nil {
		return basesession.PreparedMCPContribution{}, err
	}

	templates := make([]basesession.MCPResourceTemplateSelection, len(selection.ResourceTemplates))
	for index := range selection.ResourceTemplates {
		templates[index] = selection.ResourceTemplates[index]
		templates[index].Arguments = maps.Clone(selection.ResourceTemplates[index].Arguments)
	}
	prompts := make([]basesession.MCPPromptSelection, len(selection.Prompts))
	for index := range selection.Prompts {
		prompts[index] = selection.Prompts[index]
		prompts[index].Arguments = maps.Clone(selection.Prompts[index].Arguments)
	}

	output := basesession.PreparedMCPContribution{
		Server:                    server,
		IncludeServerInstructions: selection.IncludeServerInstructions,
		ToolExposure:              exposure,
		Tools:                     append([]basesession.MCPToolSelection(nil), selection.SelectedTools...),
		Resources:                 append([]basesession.MCPResourceSelection(nil), selection.Resources...),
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
