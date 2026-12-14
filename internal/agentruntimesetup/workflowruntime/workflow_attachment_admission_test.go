package workflowruntime

import (
	"testing"

	attachmentRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/attachment"
)

func TestSplitWorkflowAttachmentSubmissionInputsRoutesSharedMessage(
	t *testing.T,
) {
	var handle attachmentRuntime.AttachmentHandle

	message, workflowInputs, err := splitWorkflowAttachmentSubmissionInputs(
		nil,
		[]WorkflowAttachmentSubmissionInput{
			{
				Destination: string(
					WorkflowAttachmentDestinationSharedMessage,
				),
				Attachments: []attachmentRuntime.AttachmentHandle{handle},
			},
			{
				Destination: string(
					WorkflowAttachmentDestinationSharedMessage,
				),
				Attachments: []attachmentRuntime.AttachmentHandle{handle},
			},
			{
				Destination: "workflowData",
				Attachments: []attachmentRuntime.AttachmentHandle{handle},
			},
		},
	)
	if err != nil {
		t.Fatalf("split attachment inputs: %v", err)
	}
	if message == nil {
		t.Fatal("shared-message input was not created")
	}
	if got, want := len(message.Attachments), 2; got != want {
		t.Fatalf("shared-message attachment count = %d, want %d", got, want)
	}
	if got, want := len(workflowInputs), 1; got != want {
		t.Fatalf("workflow-data input count = %d, want %d", got, want)
	}
	if got, want := workflowInputs[0].Destination, "workflowData"; got != want {
		t.Fatalf("workflow-data destination = %q, want %q", got, want)
	}
}

func TestWorkflowAttachmentPreviewInputsExcludesSharedMessage(
	t *testing.T,
) {
	var handle attachmentRuntime.AttachmentHandle

	values, err := workflowAttachmentPreviewInputs(
		[]WorkflowAttachmentSubmissionInput{
			{
				Destination: string(
					WorkflowAttachmentDestinationSharedMessage,
				),
				Attachments: []attachmentRuntime.AttachmentHandle{handle},
			},
			{
				Destination: "workflowData",
				Attachments: []attachmentRuntime.AttachmentHandle{handle},
			},
		},
	)
	if err != nil {
		t.Fatalf("prepare preview attachment inputs: %v", err)
	}
	if got, want := len(values), 1; got != want {
		t.Fatalf("preview attachment input count = %d, want %d", got, want)
	}
	if got, want := values[0].Destination, "workflowData"; got != want {
		t.Fatalf("preview destination = %q, want %q", got, want)
	}
}

func TestSplitWorkflowAttachmentSubmissionInputsRejectsBlankDestination(
	t *testing.T,
) {
	_, _, err := splitWorkflowAttachmentSubmissionInputs(
		nil,
		[]WorkflowAttachmentSubmissionInput{{}},
	)
	if err == nil {
		t.Fatal("split attachment inputs accepted a blank destination")
	}
}
