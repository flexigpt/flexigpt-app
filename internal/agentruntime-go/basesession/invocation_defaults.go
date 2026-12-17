package basesession

import (
	"errors"
	"strings"

	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

// InvocationDefaults is the effective normal-session invocation configuration.
// BaseSession owns this value. WorkflowSession can consume it as an immutable
// invocation input but does not own a second configuration model.
type InvocationDefaults struct {
	Model              *ArtifactSelection          `json:"model,omitempty"`
	ModelOverrides     ModelDefaultsOverride       `json:"modelOverrides,omitzero"`
	Agent              *ArtifactSelection          `json:"agent,omitempty"`
	Workspace          *ArtifactSelection          `json:"workspace,omitempty"`
	WorkspaceOverrides WorkspaceSelectionOverrides `json:"workspaceOverrides,omitzero"`

	SystemInstructions   []Instruction           `json:"systemInstructions,omitempty"`
	InstructionArtifacts []ArtifactSelection     `json:"instructionArtifacts,omitempty"`
	Metadata             jsonutil.CanonicalValue `json:"metadata,omitempty"`
	History              HistorySelection        `json:"history,omitzero"`
	ToolSelections       []ToolSelection         `json:"toolSelections,omitempty"`
	Skills               []ArtifactSelection     `json:"skills,omitempty"`
	ActiveSkills         []ArtifactSelection     `json:"activeSkills,omitempty"`
	MCP                  []MCPServerSelection    `json:"mcp,omitempty"`

	CollectionPolicies SessionCollectionPolicies `json:"collectionPolicies,omitzero"`
}

// InvocationDefaultsOverride changes one invocation without creating another
// Session configuration contract. Set values apply first. Clear values apply
// last.
type InvocationDefaultsOverride struct {
	Model                *ArtifactSelection           `json:"model,omitempty"`
	ModelOverrides       *ModelDefaultsOverride       `json:"modelOverrides,omitempty"`
	Agent                *ArtifactSelection           `json:"agent,omitempty"`
	Workspace            *ArtifactSelection           `json:"workspace,omitempty"`
	WorkspaceOverrides   *WorkspaceSelectionOverrides `json:"workspaceOverrides,omitempty"`
	SystemInstructions   *[]Instruction               `json:"systemInstructions,omitempty"`
	InstructionArtifacts *[]ArtifactSelection         `json:"instructionArtifacts,omitempty"`
	Metadata             *jsonutil.CanonicalValue     `json:"metadata,omitempty"`
	History              *HistorySelection            `json:"history,omitempty"`
	ToolSelections       *[]ToolSelection             `json:"toolSelections,omitempty"`
	Skills               *[]ArtifactSelection         `json:"skills,omitempty"`
	ActiveSkills         *[]ArtifactSelection         `json:"activeSkills,omitempty"`
	MCP                  *[]MCPServerSelection        `json:"mcp,omitempty"`
	CollectionPolicies   *SessionCollectionPolicies   `json:"collectionPolicies,omitempty"`
	Clear                []InvocationDefaultField     `json:"clear,omitempty"`
}

type InvocationDefaultField string

const (
	InvocationDefaultFieldModel                InvocationDefaultField = "model"
	InvocationDefaultFieldModelOverrides       InvocationDefaultField = "modelOverrides"
	InvocationDefaultFieldAgent                InvocationDefaultField = "agent"
	InvocationDefaultFieldWorkspace            InvocationDefaultField = "workspace"
	InvocationDefaultFieldWorkspaceOverrides   InvocationDefaultField = "workspaceOverrides"
	InvocationDefaultFieldSystemInstructions   InvocationDefaultField = "systemInstructions"
	InvocationDefaultFieldInstructionArtifacts InvocationDefaultField = "instructionArtifacts"
	InvocationDefaultFieldMetadata             InvocationDefaultField = "metadata"
	InvocationDefaultFieldHistory              InvocationDefaultField = "history"
	InvocationDefaultFieldToolSelections       InvocationDefaultField = "toolSelections"
	InvocationDefaultFieldSkills               InvocationDefaultField = "skills"
	InvocationDefaultFieldActiveSkills         InvocationDefaultField = "activeSkills"
	InvocationDefaultFieldMCP                  InvocationDefaultField = "mcp"
)

func CloneInvocationDefaults(value InvocationDefaults) InvocationDefaults {
	return jsonutil.CloneJSONInValue(value)
}

func CloneInvocationToolSelection(value ToolSelection) ToolSelection {
	return jsonutil.CloneJSONInValue(value)
}

func EffectiveInvocationToolSelections(
	value InvocationDefaults,
) []ToolSelection {
	return jsonutil.CloneJSONInValue(value.ToolSelections)
}

// ResolveInvocationDefaults combines BaseSession invocation defaults with a
// one-operation override. Workflow code uses this BaseSession function rather
// than maintaining a second defaults merger.
func ResolveInvocationDefaults(
	base InvocationDefaults,
	override *InvocationDefaultsOverride,
) (InvocationDefaults, error) {
	output := CloneInvocationDefaults(base)
	if override == nil {
		return output, ValidateInvocationDefaults(output)
	}

	policiesSupplied := override.CollectionPolicies != nil
	if override.CollectionPolicies != nil {
		output.CollectionPolicies = jsonutil.CloneJSONInValue(
			*override.CollectionPolicies,
		)
	}
	if override.Model != nil {
		output.Model = jsonutil.CloneJSONInValue(override.Model)
	}
	if override.ModelOverrides != nil {
		output.ModelOverrides = MergeModelDefaultsOverride(
			output.ModelOverrides,
			*override.ModelOverrides,
		)
	}
	if override.Agent != nil {
		output.Agent = jsonutil.CloneJSONInValue(override.Agent)
	}
	if override.Workspace != nil {
		output.Workspace = jsonutil.CloneJSONInValue(override.Workspace)
	}
	if override.WorkspaceOverrides != nil {
		output.WorkspaceOverrides = jsonutil.CloneJSONInValue(
			*override.WorkspaceOverrides,
		)
	}
	if override.SystemInstructions != nil {
		output.SystemInstructions = jsonutil.CloneJSONInValue(
			*override.SystemInstructions,
		)
		preserveInvocationCollectionPolicy(
			&output.CollectionPolicies.SystemInstructions,
			policiesSupplied,
		)
	}
	if override.InstructionArtifacts != nil {
		output.InstructionArtifacts = jsonutil.CloneJSONInValue(
			*override.InstructionArtifacts,
		)
		preserveInvocationCollectionPolicy(
			&output.CollectionPolicies.InstructionArtifacts,
			policiesSupplied,
		)
	}
	if override.Metadata != nil {
		output.Metadata = override.Metadata.Clone()
	}
	if override.History != nil {
		output.History = *override.History
	}
	if override.ToolSelections != nil {
		output.ToolSelections = jsonutil.CloneJSONInValue(
			*override.ToolSelections,
		)
		preserveInvocationCollectionPolicy(
			&output.CollectionPolicies.ToolSelections,
			policiesSupplied,
		)
	}
	if override.Skills != nil {
		output.Skills = jsonutil.CloneJSONInValue(*override.Skills)
		preserveInvocationCollectionPolicy(
			&output.CollectionPolicies.Skills,
			policiesSupplied,
		)
	}
	if override.ActiveSkills != nil {
		output.ActiveSkills = jsonutil.CloneJSONInValue(*override.ActiveSkills)
		preserveInvocationCollectionPolicy(
			&output.CollectionPolicies.ActiveSkills,
			policiesSupplied,
		)
	}
	if override.MCP != nil {
		output.MCP = jsonutil.CloneJSONInValue(*override.MCP)
		preserveInvocationCollectionPolicy(
			&output.CollectionPolicies.MCP,
			policiesSupplied,
		)
	}

	for _, field := range override.Clear {
		switch field {
		case InvocationDefaultFieldModel:
			output.Model = nil
		case InvocationDefaultFieldModelOverrides:
			output.ModelOverrides = ModelDefaultsOverride{}
		case InvocationDefaultFieldAgent:
			output.Agent = nil
		case InvocationDefaultFieldWorkspace:
			output.Workspace = nil
		case InvocationDefaultFieldWorkspaceOverrides:
			output.WorkspaceOverrides = WorkspaceSelectionOverrides{}
		case InvocationDefaultFieldSystemInstructions:
			output.SystemInstructions = nil
			output.CollectionPolicies.SystemInstructions.Mode = CollectionOverrideReplace
		case InvocationDefaultFieldInstructionArtifacts:
			output.InstructionArtifacts = nil
			output.CollectionPolicies.InstructionArtifacts.Mode = CollectionOverrideReplace
		case InvocationDefaultFieldMetadata:
			output.Metadata = nil
		case InvocationDefaultFieldHistory:
			output.History = HistorySelection{}
		case InvocationDefaultFieldToolSelections:
			output.ToolSelections = nil
			output.CollectionPolicies.ToolSelections.Mode = CollectionOverrideReplace
		case InvocationDefaultFieldSkills:
			output.Skills = nil
			output.CollectionPolicies.Skills.Mode = CollectionOverrideReplace
		case InvocationDefaultFieldActiveSkills:
			output.ActiveSkills = nil
			output.CollectionPolicies.ActiveSkills.Mode = CollectionOverrideReplace
		case InvocationDefaultFieldMCP:
			output.MCP = nil
			output.CollectionPolicies.MCP.Mode = CollectionOverrideReplace
		default:
			return InvocationDefaults{}, errors.New(
				"invocation default clear field is invalid",
			)
		}
	}

	return output, ValidateInvocationDefaults(output)
}

func preserveInvocationCollectionPolicy(
	policy *CollectionPolicy,
	policiesSupplied bool,
) {
	if policy == nil {
		return
	}
	if !policiesSupplied ||
		(policy.Mode == "" && len(policy.Removed) == 0) {
		*policy = CollectionPolicy{
			Mode: CollectionOverrideReplace,
		}
	}
}

// InvocationDefaultsFromConfiguration projects canonical BaseSession
// configuration into the effective invocation surface used by normal and
// Workflow-scoped Model execution. The result has no persistence authority.
func InvocationDefaultsFromConfiguration(
	value SessionConfiguration,
) InvocationDefaults {
	output := InvocationDefaults{
		Model:          jsonutil.CloneJSONInValue(value.Model),
		ModelOverrides: jsonutil.CloneJSONInValue(value.ModelOverrides),
		Agent:          jsonutil.CloneJSONInValue(value.Agent),
		Metadata:       value.Metadata.Clone(),
		History:        value.History,
		CollectionPolicies: jsonutil.CloneJSONInValue(
			value.CollectionPolicies,
		),
	}
	if value.Workspace != nil {
		output.Workspace = jsonutil.CloneJSONInValue(
			&value.Workspace.Workspace,
		)
		output.WorkspaceOverrides = WorkspaceSelectionOverrides{
			Context: jsonutil.CloneJSONInValue(value.Workspace.Context),
			Skills:  jsonutil.CloneJSONInValue(value.Workspace.Skills),
			MCP:     jsonutil.CloneJSONInValue(value.Workspace.MCP),
		}
	}

	invocationInstructionsFromConfiguration(&output, value.Instructions)
	invocationToolsFromConfiguration(&output, value.Tools)
	invocationArtifactsFromConfiguration(
		&output.Skills,
		&output.CollectionPolicies.Skills,
		value.Skills,
	)
	invocationActiveSkillsFromConfiguration(
		&output.ActiveSkills,
		&output.CollectionPolicies.ActiveSkills,
		value.ActiveSkills,
	)
	invocationMCPFromConfiguration(&output, value.MCP)
	return output
}

// SessionConfigurationFromInvocationDefaults converts an already captured
// invocation selection into the one BaseSession configuration contract. It
// does not merge Session defaults and does not mutate the Session.
func SessionConfigurationFromInvocationDefaults(
	value InvocationDefaults,
) SessionConfiguration {
	output := SessionConfiguration{
		Model:          value.Model,
		ModelOverrides: value.ModelOverrides,
		Agent:          value.Agent,
		History:        value.History,
		Metadata:       value.Metadata,
		CollectionPolicies: jsonutil.CloneJSONInValue(
			value.CollectionPolicies,
		),
	}
	if value.Workspace != nil {
		output.Workspace = &WorkspaceSelectionIntent{
			Workspace: *value.Workspace,
			Context:   value.WorkspaceOverrides.Context,
			Skills:    value.WorkspaceOverrides.Skills,
			MCP:       value.WorkspaceOverrides.MCP,
		}
	}
	for _, instruction := range value.SystemInstructions {
		selection := InstructionSelection{
			Key:   instruction.ID,
			Label: instruction.Label,
			Text:  instruction.Content,
		}
		output.Instructions = append(output.Instructions, InstructionOverride{
			Key:   selection.CanonicalKey(),
			Mode:  CollectionOverrideAdd,
			Value: &selection,
		})
	}
	for _, selection := range value.InstructionArtifacts {
		selected := selection
		output.Instructions = append(output.Instructions, InstructionOverride{
			Key:  selected.CanonicalKey(),
			Mode: CollectionOverrideAdd,
			Value: &InstructionSelection{
				Key:      selected.CanonicalKey(),
				Artifact: &selected,
			},
		})
	}
	for _, selection := range value.ToolSelections {
		intent := ToolSelectionIntent{
			Key:           selection.Artifact.CanonicalKey(),
			Artifact:      selection.Artifact,
			UserArguments: selection.UserArguments,
			AutoExecute:   selection.AutoExecute,
		}
		output.Tools = append(output.Tools, ToolOverride{
			Key:   intent.CanonicalKey(),
			Mode:  CollectionOverrideAdd,
			Value: &intent,
		})
	}
	for _, selection := range value.Skills {
		selected := selection
		output.Skills = append(output.Skills, ArtifactOverride{
			Key: selected.CanonicalKey(), Mode: CollectionOverrideAdd, Value: &selected,
		})
	}
	for _, selection := range value.ActiveSkills {
		selected := selection
		output.ActiveSkills = append(output.ActiveSkills, ActiveSkillOverride{
			Key: selected.CanonicalKey(), Mode: ActivityOverrideActivate, Value: &selected,
		})
	}
	for _, selection := range value.MCP {
		selected := selection
		output.MCP = append(output.MCP, MCPServerOverride{
			Key: selected.CanonicalKey(), Mode: CollectionOverrideAdd, Value: &selected,
		})
	}
	return output
}

func invocationInstructionsFromConfiguration(
	output *InvocationDefaults,
	values []InstructionOverride,
) {
	replaced := false
	for _, override := range values {
		switch override.Mode {
		case CollectionOverrideRemove:
			output.CollectionPolicies.SystemInstructions.Removed = append(
				output.CollectionPolicies.SystemInstructions.Removed,
				override.Key,
			)
			output.CollectionPolicies.InstructionArtifacts.Removed = append(
				output.CollectionPolicies.InstructionArtifacts.Removed,
				override.Key,
			)
		case CollectionOverrideReplace:
			if !replaced {
				output.SystemInstructions = nil
				output.InstructionArtifacts = nil
				output.CollectionPolicies.SystemInstructions.Mode = CollectionOverrideReplace
				output.CollectionPolicies.InstructionArtifacts.Mode = CollectionOverrideReplace
				replaced = true
			}
			fallthrough
		case CollectionOverrideAdd, "":
			if override.Value == nil {
				continue
			}
			if override.Value.Artifact != nil {
				output.InstructionArtifacts = appendInvocationSelection(
					output.InstructionArtifacts,
					*override.Value.Artifact,
				)
				continue
			}
			if strings.TrimSpace(override.Value.Text) == "" {
				continue
			}
			output.SystemInstructions = append(
				output.SystemInstructions,
				Instruction{
					ID:      override.Value.CanonicalKey(),
					Label:   override.Value.Label,
					Content: override.Value.Text,
					Owner:   ConfigurationOwnerSession,
				},
			)
		default:
		}
	}
}

func invocationToolsFromConfiguration(
	output *InvocationDefaults,
	values []ToolOverride,
) {
	replaced := false
	for _, override := range values {
		switch override.Mode {
		case CollectionOverrideRemove:
			output.CollectionPolicies.ToolSelections.Removed = append(
				output.CollectionPolicies.ToolSelections.Removed,
				override.Key,
			)
		case CollectionOverrideReplace:
			if !replaced {
				output.ToolSelections = nil
				output.CollectionPolicies.ToolSelections.Mode = CollectionOverrideReplace
				replaced = true
			}
			fallthrough
		case CollectionOverrideAdd, "":
			if override.Value == nil {
				continue
			}
			output.ToolSelections = replaceInvocationToolSelection(
				output.ToolSelections,
				ToolSelection{
					Artifact:      override.Value.Artifact,
					UserArguments: override.Value.UserArguments.Clone(),
					AutoExecute:   jsonutil.CloneJSONInValue(override.Value.AutoExecute),
				},
			)
		default:
		}
	}
}

func invocationArtifactsFromConfiguration(
	output *[]ArtifactSelection,
	policy *CollectionPolicy,
	values []ArtifactOverride,
) {
	replaced := false
	for _, override := range values {
		switch override.Mode {
		case CollectionOverrideRemove:
			policy.Removed = append(policy.Removed, override.Key)
		case CollectionOverrideReplace:
			if !replaced {
				*output = nil
				policy.Mode = CollectionOverrideReplace
				replaced = true
			}
			fallthrough
		case CollectionOverrideAdd, "":
			if override.Value != nil {
				*output = appendInvocationSelection(*output, *override.Value)
			}
		default:
		}
	}
}

func invocationActiveSkillsFromConfiguration(
	output *[]ArtifactSelection,
	policy *CollectionPolicy,
	values []ActiveSkillOverride,
) {
	for _, override := range values {
		switch override.Mode {
		case ActivityOverrideDeactivate:
			policy.Removed = append(policy.Removed, override.Key)
		case ActivityOverrideActivate:
			if override.Value != nil {
				*output = appendInvocationSelection(*output, *override.Value)
			}
		default:
		}
	}
}

func invocationMCPFromConfiguration(
	output *InvocationDefaults,
	values []MCPServerOverride,
) {
	replaced := false
	for _, override := range values {
		switch override.Mode {
		case CollectionOverrideRemove:
			output.CollectionPolicies.MCP.Removed = append(
				output.CollectionPolicies.MCP.Removed,
				override.Key,
			)
		case CollectionOverrideReplace:
			if !replaced {
				output.MCP = nil
				output.CollectionPolicies.MCP.Mode = CollectionOverrideReplace
				replaced = true
			}
			fallthrough
		case CollectionOverrideAdd, "":
			if override.Value == nil {
				continue
			}
			output.MCP = replaceInvocationMCPSelection(
				output.MCP,
				*override.Value,
			)
		default:
		}
	}
}

func appendInvocationSelection(
	values []ArtifactSelection,
	value ArtifactSelection,
) []ArtifactSelection {
	for index := range values {
		if values[index].RootID == value.RootID &&
			values[index].ArtifactID == value.ArtifactID {
			values[index] = value
			return values
		}
	}
	return append(values, value)
}

func replaceInvocationToolSelection(
	values []ToolSelection,
	value ToolSelection,
) []ToolSelection {
	for index := range values {
		if values[index].Artifact.RootID == value.Artifact.RootID &&
			values[index].Artifact.ArtifactID == value.Artifact.ArtifactID {
			values[index] = CloneInvocationToolSelection(value)
			return values
		}
	}
	return append(values, CloneInvocationToolSelection(value))
}

func replaceInvocationMCPSelection(
	values []MCPServerSelection,
	value MCPServerSelection,
) []MCPServerSelection {
	for index := range values {
		if values[index].Server.RootID == value.Server.RootID &&
			values[index].Server.ArtifactID == value.Server.ArtifactID {
			values[index] = jsonutil.CloneJSONInValue(value)
			return values
		}
	}
	return append(values, jsonutil.CloneJSONInValue(value))
}

func ValidateInvocationDefaults(value InvocationDefaults) error {
	for _, selection := range []*ArtifactSelection{
		value.Model,
		value.Agent,
		value.Workspace,
	} {
		if selection != nil {
			if err := ValidateArtifactSelection(*selection); err != nil {
				return err
			}
		}
	}
	if value.History.IncludePreviousUserTurns < 0 {
		return errors.New("history previous-user-turn count cannot be negative")
	}
	if len(value.Metadata) != 0 && !value.Metadata.Valid() {
		return errors.New("invocation metadata is not canonical json")
	}
	for _, selection := range value.ToolSelections {
		if err := selection.Validate(); err != nil {
			return err
		}
	}
	for _, selection := range append(
		append([]ArtifactSelection(nil), value.Skills...),
		value.ActiveSkills...,
	) {
		if err := ValidateArtifactSelection(selection); err != nil {
			return err
		}
	}
	for _, selection := range value.MCP {
		if err := ValidateArtifactSelection(selection.Server); err != nil {
			return err
		}
		switch selection.ToolExposure {
		case "", MCPToolExposureNone, MCPToolExposureAll, MCPToolExposureSelected:
		default:
			return errors.New("invocation mcp tool exposure is invalid")
		}
	}
	return nil
}
