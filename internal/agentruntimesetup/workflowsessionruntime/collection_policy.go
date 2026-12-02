package workflowsessionruntime

import (
	"strings"

	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
)

func collectionMode(
	value workflowsessionRuntime.CollectionPolicy,
) workflowsessionRuntime.CollectionOverrideMode {
	switch value.Mode {
	case workflowsessionRuntime.CollectionOverrideReplace:
		return workflowsessionRuntime.CollectionOverrideReplace
	case workflowsessionRuntime.CollectionOverrideAdd:
		return workflowsessionRuntime.CollectionOverrideAdd
	default:
		// Existing documents predate policy metadata. Preserve their historical
		// additive behavior rather than treating an omitted policy as a clear.
		return workflowsessionRuntime.CollectionOverrideAdd
	}
}

func removedCollectionKeys(
	value workflowsessionRuntime.CollectionPolicy,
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
	inherited []workflowsessionRuntime.ToolSelection,
	specific []workflowsessionRuntime.ToolSelection,
	policy workflowsessionRuntime.CollectionPolicy,
) []workflowsessionRuntime.ToolSelection {
	removed := removedCollectionKeys(policy)
	output := make([]workflowsessionRuntime.ToolSelection, 0)
	if collectionMode(policy) != workflowsessionRuntime.CollectionOverrideReplace {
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
	inherited []workflowsessionRuntime.Instruction,
	specific []workflowsessionRuntime.Instruction,
	policy workflowsessionRuntime.CollectionPolicy,
) []workflowsessionRuntime.Instruction {
	removed := removedCollectionKeys(policy)
	output := make([]workflowsessionRuntime.Instruction, 0)
	if collectionMode(policy) != workflowsessionRuntime.CollectionOverrideReplace {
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

func selectionKey(value workflowsessionRuntime.ArtifactSelection) string {
	return value.RootID + "\x00" + value.ArtifactID
}

func instructionKey(value workflowsessionRuntime.Instruction) string {
	if strings.TrimSpace(value.ID) != "" {
		return "id:" + value.ID
	}
	return "content:" + value.Content
}

func replaceToolSelection(
	values []workflowsessionRuntime.ToolSelection,
	value workflowsessionRuntime.ToolSelection,
) []workflowsessionRuntime.ToolSelection {
	for index := range values {
		if selectionKey(values[index].Artifact) == selectionKey(value.Artifact) {
			values[index] = workflowsessionRuntime.CloneToolSelection(value)
			return values
		}
	}
	return append(values, workflowsessionRuntime.CloneToolSelection(value))
}
