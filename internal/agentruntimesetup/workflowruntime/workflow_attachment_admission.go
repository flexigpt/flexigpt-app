package workflowruntime

import (
	"context"
	"errors"

	"github.com/flexigpt/flexigpt-app/internal/agentruntime-go/basesession"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
)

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

	output := make(
		[]workflowsessionRuntime.WorkflowAttachmentInput,
		0,
		len(values),
	)
	seen := make(map[string]struct{}, len(values))
	for _, value := range values {
		if len(value.AttachmentReferences) != 0 {
			return nil, errors.New(
				"workflow attachment source references require durable submission",
			)
		}
		if _, duplicate := seen[value.Destination]; duplicate {
			return nil, errors.New("workflow attachment destination is duplicated")
		}
		seen[value.Destination] = struct{}{}

		input := workflowsessionRuntime.WorkflowAttachmentInput{
			Destination: value.Destination,
			Attachments: value.Attachments,
		}
		if err := input.Validate(); err != nil {
			return nil, err
		}
		output = append(output, input)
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
	return program.Validate()
}
