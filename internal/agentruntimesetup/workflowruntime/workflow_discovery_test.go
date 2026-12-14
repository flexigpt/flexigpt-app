package workflowruntime

import (
	"testing"

	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
)

func TestWorkflowEntryDescriptionUsesSharedMessageKindWithoutInteraction(
	t *testing.T,
) {
	description := workflowEntryDescriptionFromProgram(
		WorkflowCatalogOption{},
		workflowsessionRuntime.WorkflowProgram{},
		nil,
		nil,
	)
	if got, want := len(description.AttachmentDestinations), 1; got != want {
		t.Fatalf("attachment destination count = %d, want %d", got, want)
	}

	destination := description.AttachmentDestinations[0]
	if got, want := destination.Kind, WorkflowAttachmentDestinationSharedMessage; got != want {
		t.Fatalf("attachment destination kind = %q, want %q", got, want)
	}
	if !destination.Default {
		t.Fatal("shared-message destination is not the default")
	}
	if destination.Interaction != "" {
		t.Fatalf(
			"shared-message interaction = %q, want an omitted interaction",
			destination.Interaction,
		)
	}

	unavailable := unavailableWorkflowEntryDescription(WorkflowCatalogOption{})
	if got, want := len(unavailable.AttachmentDestinations), 1; got != want {
		t.Fatalf(
			"unavailable attachment destination count = %d, want %d",
			got,
			want,
		)
	}
}
