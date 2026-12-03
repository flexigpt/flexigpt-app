package workflowsessionruntime

import (
	"errors"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

func enrichDurableLLMDispatchPlan(
	output *workflowsessionRuntime.ModelDispatchPlan,
	plan llmExecutionPlan,
	model basesession.ArtifactPin,
) error {
	if output == nil {
		return errors.New("model dispatch plan is unavailable")
	}

	output.Texts = cloneTextDispatchPlans(plan.texts)
	for index := range output.Tools {
		output.Tools[index].ProviderManaged =
			output.Tools[index].Call.Binding.Kind ==
				basesession.ToolBindingKindProvider
	}

	if len(output.MCP) != len(plan.defaults.MCP) {
		return errors.New("model dispatch plan mcp selections are incomplete")
	}
	for index := range plan.defaults.MCP {
		discoveryDigest := ""
		if prepared, found := plan.preparedMCP[selectionKey(plan.defaults.MCP[index].Server)]; found &&
			prepared.Prepared {
			discoveryDigest = prepared.DiscoveryDigest
		}
		output.MCP[index] = mcpDispatchPlan(
			output.MCP[index].Server,
			plan.defaults.MCP[index],
			discoveryDigest,
		)
	}

	for _, activity := range plan.activities {
		appendDurableActivityMessageDispatchPlan(output, activity)
	}

	return nil
}

func mcpDispatchPlan(
	pin basesession.ArtifactPin,
	selection basesession.MCPServerSelection,
	discoveryDigest string,
) workflowsessionRuntime.MCPDispatchPlan {
	output := workflowsessionRuntime.MCPDispatchPlan{
		Server:                    pin,
		IncludeServerInstructions: selection.IncludeServerInstructions,
		ToolExposure:              selection.ToolExposure,
		DiscoveryDigest:           discoveryDigest,
		Tools: make(
			[]workflowsessionRuntime.MCPToolDispatchPlan,
			0,
			len(selection.SelectedTools),
		),
		Resources: make(
			[]workflowsessionRuntime.MCPResourceDispatchPlan,
			0,
			len(selection.Resources),
		),
		ResourceTemplates: make(
			[]workflowsessionRuntime.MCPResourceTemplateDispatchPlan,
			0,
			len(selection.ResourceTemplates),
		),
		Prompts: make(
			[]workflowsessionRuntime.MCPPromptDispatchPlan,
			0,
			len(selection.Prompts),
		),
	}
	for _, value := range selection.SelectedTools {
		output.Tools = append(output.Tools, workflowsessionRuntime.MCPToolDispatchPlan{
			Name:           value.ToolName,
			ExpectedDigest: value.ExpectedDigest,
			ApprovalRule:   cloneString(value.ApprovalRule),
			ExecutionMode:  cloneString(value.ExecutionMode),
		})
	}
	for _, value := range selection.Resources {
		output.Resources = append(output.Resources, workflowsessionRuntime.MCPResourceDispatchPlan(value))
	}
	for _, value := range selection.ResourceTemplates {
		output.ResourceTemplates = append(
			output.ResourceTemplates,
			workflowsessionRuntime.MCPResourceTemplateDispatchPlan{
				URITemplate:    value.URITemplate,
				ExpectedDigest: value.ExpectedDigest,
				Arguments:      cloneStringMap(value.Arguments),
			},
		)
	}
	for _, value := range selection.Prompts {
		output.Prompts = append(output.Prompts, workflowsessionRuntime.MCPPromptDispatchPlan{
			PromptName:     value.PromptName,
			ExpectedDigest: value.ExpectedDigest,
			Arguments:      cloneStringMap(value.Arguments),
		})
	}
	return output
}

func appendDurableActivityMessageDispatchPlan(
	output *workflowsessionRuntime.ModelDispatchPlan,
	activity workflowsessionRuntime.Activity,
) {
	if output == nil || activity.Message == nil {
		return
	}
	appendDurableMessageDispatchPlan(
		output,
		workflowsessionRuntime.MessageDispatchPlan{
			ID:          string(activity.ID),
			Role:        activity.Message.Role,
			Text:        activity.Message.Text,
			Attachments: jsonutil.CloneJSONInValue(activity.Message.Attachments),
			ToolResults: jsonutil.CloneJSONInValue(activity.Message.ToolResults),
			AppContext:  jsonutil.CloneJSONInValue(activity.Message.AppContext),
			Metadata:    activity.Message.Metadata.Clone(),
		},
	)
}

func appendDurableMessageDispatchPlan(
	output *workflowsessionRuntime.ModelDispatchPlan,
	message workflowsessionRuntime.MessageDispatchPlan,
) {
	if output == nil {
		return
	}
	output.Messages = append(output.Messages, message)
}

func cloneTextDispatchPlans(
	values []workflowsessionRuntime.TextDispatchPlan,
) []workflowsessionRuntime.TextDispatchPlan {
	return jsonutil.CloneJSONInValue(values)
}

func cloneString(
	value *string,
) *string {
	if value == nil {
		return nil
	}
	output := *value
	return &output
}

func cloneBool(value *bool) *bool {
	if value == nil {
		return nil
	}
	output := *value
	return &output
}

func cloneStringMap(
	value map[string]string,
) map[string]string {
	if len(value) == 0 {
		return nil
	}
	return jsonutil.CloneJSONInValue(value)
}

func clonePlanPortInputs(
	values []workflowsessionRuntime.PortInput,
) []workflowsessionRuntime.PortInput {
	if len(values) == 0 {
		return nil
	}
	return jsonutil.CloneJSONInValue(values)
}
