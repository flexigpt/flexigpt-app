package workflowsession

import (
	"bytes"
	"encoding/json"
	"errors"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	"github.com/flexigpt/flexigpt-app/internal/jsonutil"
)

// State is the durable Workflow extension for one canonical BaseSession.
// It intentionally contains no Session title, normal-session defaults,
// normal conversation, attachment source references, or normal turn state.
type State struct {
	Revision              Revision                     `json:"revision"`
	Activities            []Activity                   `json:"activities,omitempty"`
	Executions            []Execution                  `json:"executions,omitempty"`
	ConversationOwnership []ConversationOwnershipState `json:"conversationOwnership,omitempty"`
	Triggers              []TriggerRegistration        `json:"triggers,omitempty"`
	EventSequence         uint64                       `json:"eventSequence"`
	Commands              []CommandRecord              `json:"commands,omitempty"`
}

func CloneState(value State) State {
	return jsonutil.CloneJSONInValue(value)
}

// StateFromSession extracts only Workflow-owned durable facts from the
// runtime composite. The composite Session is never written as a second
// normal-session document.
func StateFromSession(value Session) State {
	return CloneState(State{
		Revision:              value.Revision,
		Activities:            value.Timeline,
		Executions:            value.Executions,
		ConversationOwnership: value.ConversationOwnership,
		Triggers:              value.Triggers,
		EventSequence:         value.EventSequence,
		Commands:              value.Commands,
	})
}

// SessionFromBase composes a runtime-only Workflow view from one canonical
// BaseSession and an optional Workflow extension State.
func SessionFromBase(
	base basesession.Session,
	workflow State,
) (Session, error) {
	if err := base.Validate(); err != nil {
		return Session{}, err
	}

	state := CloneState(workflow)
	if state.Revision == 0 {
		state.Revision = base.Revision
	}
	revision := max(state.Revision, base.Revision)

	value := Session{
		ID:                    base.ID,
		Revision:              revision,
		Title:                 base.Title,
		CreatedAt:             base.CreatedAt,
		UpdatedAt:             base.UpdatedAt,
		Defaults:              SessionDefaultsFromBase(base.Defaults),
		Metadata:              canonicalBaseMetadata(base.Defaults.Metadata),
		Timeline:              state.Activities,
		Executions:            state.Executions,
		ConversationOwnership: state.ConversationOwnership,
		Triggers:              state.Triggers,
		EventSequence:         state.EventSequence,
		Commands:              state.Commands,
	}
	if value.EventSequence < base.EventSequence {
		value.EventSequence = base.EventSequence
	}
	if err := value.Validate(); err != nil {
		return Session{}, err
	}
	return value, nil
}

func (s State) Validate(base basesession.Session) error {
	_, err := SessionFromBase(base, s)
	return err
}

// SessionDefaultsFromBase projects canonical BaseSession defaults into the
// Workflow invocation-default surface. The projection has no persistence
// authority. Workflow state is rebuilt from Base at every Store read.
func SessionDefaultsFromBase(
	value basesession.SessionConfiguration,
) SessionDefaults {
	output := SessionDefaults{
		Model:          workflowSelectionFromBase(value.Model),
		Agent:          workflowSelectionFromBase(value.Agent),
		ModelOverrides: jsonutil.CloneJSONInValue(value.ModelOverrides),
		History:        value.History,
		Metadata:       canonicalBaseMetadata(value.Metadata),
	}

	if value.Workspace != nil {
		workspace := value.Workspace.Workspace
		output.Workspace = &workspace
		output.WorkspaceOverrides = WorkspaceSelectionOverrides{
			Context: jsonutil.CloneJSONInValue(value.Workspace.Context),
			Skills:  jsonutil.CloneJSONInValue(value.Workspace.Skills),
			MCP:     jsonutil.CloneJSONInValue(value.Workspace.MCP),
		}
	}

	output.SystemInstructions = baseInstructions(value.Instructions)
	output.ToolSelections = baseToolSelections(value.Tools)
	output.Skills = baseArtifactSelections(value.Skills)
	output.ActiveSkills = filterBaseActiveSkills(
		baseArtifactSkillSelections(value.ActiveSkills),
		output.Skills,
	)
	output.MCP = baseMCPSelections(value.MCP)
	return output
}

func workflowSelectionFromBase(
	value *basesession.ArtifactSelection,
) *ArtifactSelection {
	if value == nil {
		return nil
	}
	output := ArtifactSelection{
		RootID:           value.RootID,
		ArtifactID:       value.ArtifactID,
		ExpectedRevision: value.ExpectedRevision,
		ExpectedDigest:   value.ExpectedDigest,
	}
	return &output
}

func canonicalBaseMetadata(
	value json.RawMessage,
) jsonutil.CanonicalValue {
	if len(bytes.TrimSpace(value)) == 0 {
		return nil
	}
	output, err := jsonutil.CanonicalValueFrom(value)
	if err != nil {
		return nil
	}
	return output
}

func baseInstructions(
	values []basesession.InstructionOverride,
) []Instruction {
	output := make([]Instruction, 0, len(values))
	replaced := false
	for _, override := range values {
		switch override.Mode {
		case basesession.CollectionOverrideReplace:
			if !replaced {
				output = nil
				replaced = true
			}
			fallthrough
		case basesession.CollectionOverrideAdd, "":
			if override.Value == nil ||
				len(bytes.TrimSpace([]byte(override.Value.Text))) == 0 {
				continue
			}
			output = append(output, Instruction{
				ID:      override.Value.CanonicalKey(),
				Label:   override.Value.Label,
				Content: override.Value.Text,
				Owner:   ConfigurationOwnerSession,
			})
		default:
		}
	}
	return output
}

func baseToolSelections(
	values []basesession.ToolOverride,
) []ToolSelection {
	output := make([]ToolSelection, 0, len(values))
	replaced := false
	for _, override := range values {
		switch override.Mode {
		case basesession.CollectionOverrideReplace:
			if !replaced {
				output = nil
				replaced = true
			}
			fallthrough
		case basesession.CollectionOverrideAdd, "":
			if override.Value == nil {
				continue
			}
			arguments := canonicalBaseMetadata(
				override.Value.UserArguments,
			)
			selection := ToolSelection{
				Artifact:      override.Value.Artifact,
				UserArguments: arguments,
			}
			if override.Value.AutoExecute != nil {
				auto := *override.Value.AutoExecute
				selection.AutoExecute = &auto
			}
			output = replaceBaseToolSelection(output, selection)
		default:
		}
	}
	return output
}

func replaceBaseToolSelection(
	values []ToolSelection,
	value ToolSelection,
) []ToolSelection {
	for index := range values {
		if values[index].Artifact.RootID == value.Artifact.RootID &&
			values[index].Artifact.ArtifactID == value.Artifact.ArtifactID {
			values[index] = jsonutil.CloneJSONInValue(value)
			return values
		}
	}
	return append(values, jsonutil.CloneJSONInValue(value))
}

func baseArtifactSelections(
	values []basesession.ArtifactOverride,
) []ArtifactSelection {
	output := make([]ArtifactSelection, 0, len(values))
	replaced := false
	for _, override := range values {
		switch override.Mode {
		case basesession.CollectionOverrideReplace:
			if !replaced {
				output = nil
				replaced = true
			}
			fallthrough
		case basesession.CollectionOverrideAdd, "":
			if override.Value == nil {
				continue
			}
			output = appendBaseArtifactSelection(output, *override.Value)
		default:
		}
	}
	return output
}

func baseArtifactSkillSelections(
	values []basesession.ActiveSkillOverride,
) []ArtifactSelection {
	output := make([]ArtifactSelection, 0, len(values))
	for _, override := range values {
		if override.Value == nil {
			continue
		}
		output = appendBaseArtifactSelection(output, *override.Value)
	}
	return output
}

func appendBaseArtifactSelection(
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

func filterBaseActiveSkills(
	active []ArtifactSelection,
	enabled []ArtifactSelection,
) []ArtifactSelection {
	output := make([]ArtifactSelection, 0, len(active))
	for _, candidate := range active {
		for _, allowed := range enabled {
			if candidate.RootID == allowed.RootID &&
				candidate.ArtifactID == allowed.ArtifactID {
				output = append(output, candidate)
				break
			}
		}
	}
	return output
}

func baseMCPSelections(
	values []basesession.MCPServerOverride,
) []MCPServerSelection {
	output := make([]MCPServerSelection, 0, len(values))
	replaced := false
	for _, override := range values {
		switch override.Mode {
		case basesession.CollectionOverrideReplace:
			if !replaced {
				output = nil
				replaced = true
			}
			fallthrough
		case basesession.CollectionOverrideAdd, "":
			if override.Value == nil {
				continue
			}
			next := jsonutil.CloneJSONInValue(*override.Value)
			seen := false
			for index := range output {
				if output[index].Server.RootID == next.Server.RootID &&
					output[index].Server.ArtifactID == next.Server.ArtifactID {
					output[index] = next
					seen = true
					break
				}
			}
			if !seen {
				output = append(output, next)
			}
		default:
		}
	}
	return output
}

func RequireBaseSessionState(value *basesession.Session) error {
	if value == nil {
		return errors.New("workflow session requires canonical base state")
	}
	return value.Validate()
}
