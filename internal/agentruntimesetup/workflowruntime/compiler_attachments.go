package workflowruntime

import (
	"sort"

	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
	workflowv1 "github.com/flexigpt/flexigpt-app/internal/llmartifactory-go/workflow/contract/v1"
)

func compileWorkflowAttachmentDestinations(
	document workflowv1.WorkflowDocument,
) []workflowsessionRuntime.WorkflowAttachmentDestination {
	if len(document.Attachments) == 0 {
		return nil
	}

	names := make([]string, 0, len(document.Attachments))
	for name := range document.Attachments {
		names = append(names, name)
	}
	sort.Strings(names)

	output := make(
		[]workflowsessionRuntime.WorkflowAttachmentDestination,
		0,
		len(names),
	)
	for _, name := range names {
		source := document.Attachments[name]
		interaction := workflowsessionRuntime.WorkflowAttachmentInteraction(
			source.Interaction,
		)
		if interaction == "" {
			interaction = workflowsessionRuntime.WorkflowAttachmentInteractionWorkflowData
		}
		displayName := source.DisplayName
		if displayName == "" {
			displayName = workflowParticipantDisplayName(
				name,
				WorkflowParticipantKindStep,
			)
		}
		output = append(output, workflowsessionRuntime.WorkflowAttachmentDestination{
			Key:         name,
			DisplayName: displayName,
			Description: source.Description,
			Cardinality: workflowsessionRuntime.WorkflowAttachmentCardinality(
				source.Cardinality,
			),
			Modes:       append([]string(nil), source.Modes...),
			Interaction: interaction,
		})
	}
	return output
}
