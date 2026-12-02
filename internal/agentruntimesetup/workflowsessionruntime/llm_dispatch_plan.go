package workflowsessionruntime

import (
	"errors"
	"fmt"

	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
	inferenceSpec "github.com/flexigpt/inference-go/spec"
)

const dispatchContextNameFormat = "context-%d"

func (b *Binder) durableLLMDispatchPlan(
	request workflowsessionRuntime.WorkDispatchRequest,
	plan llmExecutionPlan,
	model workflowsessionRuntime.ArtifactPin,
	choices []preparedChoice,
	inputs []inferenceSpec.InputUnion,
	finalSystemPrompt string,
	runtimeConfiguration jsonutil.CanonicalValue,
) (workflowsessionRuntime.ModelDispatchPlan, error) {
	output := workflowsessionRuntime.ModelDispatchPlan{
		Model: workflowsessionRuntime.ModelDispatchTarget{
			Artifact: model,
		},
		RuntimeConfiguration: runtimeConfiguration.Clone(),
		Ports:                clonePlanPortValues(request.WorkItem.Ports),
		PortInputs:           clonePlanPortInputs(request.WorkItem.PortInputs),
		History:              plan.defaults.History,
		FinalSystemPrompt:    finalSystemPrompt,
		PreparationOwner:     string(workflowsessionRuntime.ConfigurationOwnerModel),
	}
	output.ProviderInputs = canonicalProviderInputs(inputs)

	if payload := request.WorkItem.Input.LLM; payload != nil {
		overrides := workflowsessionRuntime.EffectiveModelDefaultsOverride(
			plan.defaults.ModelOverrides,
			payload.Temperature,
		)
		if workflowsessionRuntime.HasModelDefaultsOverride(overrides) {
			output.ModelOverrides = &overrides
		}
	}

	if plan.defaults.Agent != nil {
		agent, found := pinForSelection(plan.artifacts, *plan.defaults.Agent)
		if !found {
			return workflowsessionRuntime.ModelDispatchPlan{}, errors.New(
				"agent plan has no durable artifact pin",
			)
		}
		output.Agent = &workflowsessionRuntime.AgentDispatchPlan{
			Artifact:                 agent,
			IncludeModelSystemPrompt: cloneBool(plan.agentModelIncludeSystemPrompt),
		}
	}
	if plan.defaults.Workspace != nil {
		workspace, found := pinForSelection(
			plan.artifacts,
			*plan.defaults.Workspace,
		)
		if !found {
			return workflowsessionRuntime.ModelDispatchPlan{}, errors.New(
				"workspace plan has no durable artifact pin",
			)
		}
		output.Workspace = &workflowsessionRuntime.WorkspaceDispatchPlan{
			Artifact: workspace,
		}
	}

	for index, instruction := range plan.systemInstructions {
		output.Instructions = append(
			output.Instructions,
			workflowsessionRuntime.InstructionDispatchPlan{
				ID:      instruction.ID,
				Label:   instruction.Label,
				Content: instruction.Content,
				Owner:   instruction.Owner,
				Order:   uint64(index),
			},
		)
	}
	for _, selection := range plan.defaults.Skills {
		pin, found := pinForSelection(plan.artifacts, selection)
		if !found {
			return workflowsessionRuntime.ModelDispatchPlan{}, fmt.Errorf(
				"skill plan %q has no durable artifact pin",
				selection.ArtifactID,
			)
		}
		output.Skills = append(
			output.Skills,
			workflowsessionRuntime.SkillDispatchPlan{
				Artifact: pin,
				Active: containsSelection(
					plan.defaults.ActiveSkills,
					selection,
				),
			},
		)
	}
	for _, selection := range plan.defaults.MCP {
		pin, found := pinForSelection(plan.artifacts, selection.Server)
		if !found {
			return workflowsessionRuntime.ModelDispatchPlan{}, fmt.Errorf(
				"mcp plan %q has no durable artifact pin",
				selection.Server.ArtifactID,
			)
		}
		output.MCP = append(
			output.MCP,
			workflowsessionRuntime.MCPDispatchPlan{
				Server:                    pin,
				IncludeServerInstructions: selection.IncludeServerInstructions,
				ToolExposure:              selection.ToolExposure,
			},
		)
	}
	for _, choice := range choices {
		raw, err := jsonutil.EncodeToJSONRaw(choice.Choice)
		if err != nil {
			return workflowsessionRuntime.ModelDispatchPlan{}, err
		}
		canonicalChoice, err := jsonutil.CanonicalValueFrom(raw)
		if err != nil {
			return workflowsessionRuntime.ModelDispatchPlan{}, err
		}
		output.Tools = append(
			output.Tools,
			workflowsessionRuntime.ToolDispatchPlan{
				Call:                  choice.Call,
				ProviderManaged:       choice.Call.Binding.Kind == workflowsessionRuntime.ToolBindingKindProvider,
				ProviderConfiguration: choice.ProviderConfiguration.Clone(),
				Choice:                canonicalChoice,
			},
		)
	}
	for index, value := range plan.context {
		output.Context = append(
			output.Context,
			workflowsessionRuntime.ContextDispatchPlan{
				Name:  fmt.Sprintf(dispatchContextNameFormat, index),
				Value: jsonutil.MustCanonicalValue(value),
			},
		)
	}

	for _, port := range request.WorkItem.Ports {
		appendLLMDispatchChannel(
			&output,
			port.Channel,
			port.Access,
			0,
		)
	}
	for _, input := range request.WorkItem.PortInputs {
		appendLLMDispatchChannel(
			&output,
			input.Channel,
			workflowsessionRuntime.WorkflowPortAccessRead,
			input.Cursor,
		)
	}

	if err := enrichDurableLLMDispatchPlan(
		&output,
		plan,
		model,
	); err != nil {
		return workflowsessionRuntime.ModelDispatchPlan{}, err
	}
	if err := output.Validate(); err != nil {
		return workflowsessionRuntime.ModelDispatchPlan{}, err
	}
	return output, nil
}

func appendLLMDispatchChannel(
	output *workflowsessionRuntime.ModelDispatchPlan,
	name string,
	access workflowsessionRuntime.WorkflowPortAccess,
	cursor uint64,
) {
	if output == nil {
		return
	}
	for index := range output.Channels {
		channel := &output.Channels[index]
		if channel.Name != name {
			continue
		}
		if cursor > channel.Cursor {
			channel.Cursor = cursor
		}
		if channel.Access == access {
			return
		}
		channel.Access = workflowsessionRuntime.WorkflowPortAccessReadWrite
		return
	}
	output.Channels = append(
		output.Channels,
		workflowsessionRuntime.ChannelDispatchPlan{
			Name:   name,
			Cursor: cursor,
			Access: access,
		},
	)
}

func pinForSelection(
	pins []workflowsessionRuntime.ArtifactPin,
	selection workflowsessionRuntime.ArtifactSelection,
) (workflowsessionRuntime.ArtifactPin, bool) {
	for _, pin := range pins {
		if pin.RootID == selection.RootID &&
			pin.ArtifactID == selection.ArtifactID {
			return pin, true
		}
	}
	return workflowsessionRuntime.ArtifactPin{}, false
}

func canonicalProviderInputs(
	values []inferenceSpec.InputUnion,
) []jsonutil.CanonicalValue {
	output := make([]jsonutil.CanonicalValue, 0, len(values))
	for index := range values {
		raw, err := jsonutil.EncodeToJSONRaw(values[index])
		if err != nil {
			return nil
		}
		output = append(output, jsonutil.MustCanonicalValue(raw))
	}
	return output
}

func containsSelection(
	values []workflowsessionRuntime.ArtifactSelection,
	want workflowsessionRuntime.ArtifactSelection,
) bool {
	for _, value := range values {
		if value.RootID == want.RootID &&
			value.ArtifactID == want.ArtifactID {
			return true
		}
	}
	return false
}

func clonePlanPortValues(
	values []workflowsessionRuntime.PortPlan,
) []workflowsessionRuntime.PortPlan {
	if len(values) == 0 {
		return nil
	}
	output := make([]workflowsessionRuntime.PortPlan, len(values))
	for index := range values {
		output[index] = values[index]
		output[index].Schema = values[index].Schema.Clone()
		output[index].ChannelSchema = values[index].ChannelSchema.Clone()
	}
	return output
}
