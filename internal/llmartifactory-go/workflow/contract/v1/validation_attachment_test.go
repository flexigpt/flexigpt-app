package workflowv1

import "testing"

func TestAttachmentDestinationReservesSharedMessageKey(t *testing.T) {
	check := validator{}
	destination := AttachmentDestination{
		Cardinality: "many",
		Modes:       []string{"file"},
	}

	if err := check.attachmentDestination(
		"sharedMessage",
		destination,
	); err == nil {
		t.Fatal("sharedMessage was accepted as a Workflow data destination")
	}
	if err := check.attachmentDestination(
		"workflowData",
		destination,
	); err != nil {
		t.Fatalf("ordinary Workflow data destination was rejected: %v", err)
	}
}
