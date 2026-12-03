package workflowsessionruntime

import (
	"strings"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
)

func collectionMode(
	value basesession.CollectionPolicy,
) basesession.CollectionOverrideMode {
	switch value.Mode {
	case basesession.CollectionOverrideReplace:
		return basesession.CollectionOverrideReplace
	case basesession.CollectionOverrideAdd:
		return basesession.CollectionOverrideAdd
	default:
		// Existing documents predate policy metadata. Preserve their historical
		// additive behavior rather than treating an omitted policy as a clear.
		return basesession.CollectionOverrideAdd
	}
}

func removedCollectionKeys(
	value basesession.CollectionPolicy,
) map[string]struct{} {
	output := make(map[string]struct{}, len(value.Removed))
	for _, key := range value.Removed {
		if key = strings.TrimSpace(key); key != "" {
			output[key] = struct{}{}
		}
	}
	return output
}

func overlayToolSelections(
	inherited []basesession.ToolSelection,
	specific []basesession.ToolSelection,
	policy basesession.CollectionPolicy,
) []basesession.ToolSelection {
	removed := removedCollectionKeys(policy)
	output := make([]basesession.ToolSelection, 0)
	if collectionMode(policy) != basesession.CollectionOverrideReplace {
		for _, value := range inherited {
			if _, removedValue := removed[selectionKey(value.Artifact)]; !removedValue {
				output = append(output, workflowsessionRuntime.CloneToolSelection(value))
			}
		}
	}
	for _, value := range specific {
		if _, removedValue := removed[selectionKey(value.Artifact)]; removedValue {
			continue
		}
		output = replaceToolSelection(output, value)
	}
	return output
}

func overlayInstructions(
	inherited []basesession.Instruction,
	specific []basesession.Instruction,
	policy basesession.CollectionPolicy,
) []basesession.Instruction {
	removed := removedCollectionKeys(policy)
	output := make([]basesession.Instruction, 0)
	if collectionMode(policy) != basesession.CollectionOverrideReplace {
		for _, value := range inherited {
			if _, removedValue := removed[instructionKey(value)]; !removedValue {
				output = append(output, value)
			}
		}
	}
	for _, value := range specific {
		if _, removedValue := removed[instructionKey(value)]; removedValue {
			continue
		}
		replaced := false
		for index := range output {
			if instructionKey(output[index]) == instructionKey(value) {
				output[index] = value
				replaced = true
				break
			}
		}
		if !replaced {
			output = append(output, value)
		}
	}
	return output
}

func selectionKey(value basesession.ArtifactSelection) string {
	return value.RootID + "\x00" + value.ArtifactID
}

func instructionKey(value basesession.Instruction) string {
	if strings.TrimSpace(value.ID) != "" {
		return "id:" + value.ID
	}
	return "content:" + value.Content
}

func replaceToolSelection(
	values []basesession.ToolSelection,
	value basesession.ToolSelection,
) []basesession.ToolSelection {
	for index := range values {
		if selectionKey(values[index].Artifact) == selectionKey(value.Artifact) {
			values[index] = workflowsessionRuntime.CloneToolSelection(value)
			return values
		}
	}
	return append(values, workflowsessionRuntime.CloneToolSelection(value))
}
