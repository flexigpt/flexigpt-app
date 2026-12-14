package workflowruntime

import (
	"context"
	"errors"

	attachmentRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/attachment"
	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
)

// splitWorkflowAttachmentSubmissionInputs routes the implicit shared-message
// destination into the BaseSession user-input boundary. Workflow data
// destinations remain available to the Workflow expression scope.
//
// Multiple shared-message values are intentionally merged in request order.
// The destination has cardinality many, and each retained handle becomes one
// user-message content block when the inference input is prepared.
func splitWorkflowAttachmentSubmissionInputs(
	message *basesession.UserInput,
	values []WorkflowAttachmentSubmissionInput,
) (
	*basesession.UserInput,
	[]WorkflowAttachmentSubmissionInput,
	error,
) {
	var sharedMessage *basesession.UserInput
	if message != nil {
		value := *message
		value.Attachments = append(
			[]attachmentRuntime.AttachmentHandle(nil),
			message.Attachments...,
		)
		value.AttachmentReferences = append(
			[]attachmentRuntime.AttachmentReference(nil),
			message.AttachmentReferences...,
		)
		sharedMessage = &value
	}

	workflowInputs := make(
		[]WorkflowAttachmentSubmissionInput,
		0,
		len(values),
	)
	for _, value := range values {
		if err := basesession.ValidateID(
			"workflow attachment destination",
			value.Destination,
		); err != nil {
			return nil, nil, err
		}
		if value.Destination == string(
			WorkflowAttachmentDestinationSharedMessage,
		) {
			if len(value.Attachments) == 0 &&
				len(value.AttachmentReferences) == 0 {
				continue
			}
			if sharedMessage == nil {
				sharedMessage = &basesession.UserInput{}
			}
			sharedMessage.Attachments = append(
				sharedMessage.Attachments,
				value.Attachments...,
			)
			sharedMessage.AttachmentReferences = append(
				sharedMessage.AttachmentReferences,
				value.AttachmentReferences...,
			)
			continue
		}

		workflowInputs = append(workflowInputs, WorkflowAttachmentSubmissionInput{
			Destination: value.Destination,
			Attachments: append(
				[]attachmentRuntime.AttachmentHandle(nil),
				value.Attachments...,
			),
			AttachmentReferences: append(
				[]attachmentRuntime.AttachmentReference(nil),
				value.AttachmentReferences...,
			),
		})
	}
	return sharedMessage, workflowInputs, nil
}

func (s *SessionService) prepareWorkflowAttachmentInputs(
	ctx context.Context,
	sessionID basesession.SessionID,
	commandID basesession.CommandID,
	values []WorkflowAttachmentSubmissionInput,
) ([]workflowsessionRuntime.WorkflowAttachmentInput, error) {
	if len(values) == 0 {
		return nil, nil
	}

	output := make(
		[]workflowsessionRuntime.WorkflowAttachmentInput,
		0,
		len(values),
	)
	seen := make(map[string]struct{}, len(values))
	for _, value := range values {
		if err := basesession.ValidateID(
			"workflow attachment destination",
			value.Destination,
		); err != nil {
			return nil, err
		}
		if value.Destination == string(
			WorkflowAttachmentDestinationSharedMessage,
		) {
			return nil, errors.New(
				"shared-message attachments must be routed through the user message",
			)
		}
		if _, duplicate := seen[value.Destination]; duplicate {
			return nil, errors.New("workflow attachment destination is duplicated")
		}
		seen[value.Destination] = struct{}{}

		handles, err := s.base.PrepareWorkflowAttachmentHandles(
			ctx,
			basesession.WorkflowAttachmentPreparationRequest{
				SessionID:            sessionID,
				OwnerID:              "workflow-attachment:" + string(commandID) + ":" + value.Destination,
				Attachments:          value.Attachments,
				AttachmentReferences: value.AttachmentReferences,
			},
		)
		if err != nil {
			return nil, err
		}
		output = append(output, workflowsessionRuntime.WorkflowAttachmentInput{
			Destination: value.Destination,
			Attachments: handles,
		})
	}
	return output, nil
}

func workflowAttachmentPreviewInputs(
	values []WorkflowAttachmentSubmissionInput,
) ([]workflowsessionRuntime.WorkflowAttachmentInput, error) {
	if len(values) == 0 {
		return nil, nil
	}

	_, workflowValues, err := splitWorkflowAttachmentSubmissionInputs(
		nil,
		values,
	)
	if err != nil {
		return nil, err
	}

	// Preview retains immutable handles only. Mutable references are captured
	// during durable Submit admission. Program validation remains the single
	// semantic handle-validation path for both preview and Submit.
	output := make(
		[]workflowsessionRuntime.WorkflowAttachmentInput,
		0,
		len(workflowValues),
	)
	for _, value := range workflowValues {
		output = append(output, workflowsessionRuntime.WorkflowAttachmentInput{
			Destination: value.Destination,
			Attachments: value.Attachments,
		})
	}
	return output, nil
}

func bindWorkflowAttachmentInputs(
	program *workflowsessionRuntime.WorkflowProgram,
	inputs []workflowsessionRuntime.WorkflowAttachmentInput,
) error {
	if program == nil {
		return errors.New("workflow program is unavailable")
	}
	if len(inputs) == 0 {
		return nil
	}
	program.Scope.Attachments = inputs
	// Targets, invocation templates, and interaction are bound after this
	// construction step. "admitPlanned" validates the complete program once
	// all of those fields are present.
	return nil
}
