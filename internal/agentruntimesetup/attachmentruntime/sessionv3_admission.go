package attachmentruntime

import (
	"context"
	"errors"
	"fmt"

	attachmentRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/attachment"
	workflowsessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/workflowsession"
)

// SessionV3Admitter is the Attachment-domain V3 admission boundary. It reads
// command-only paths and URLs once, then returns immutable Session facts.
type SessionV3Admitter struct {
	runtime *attachmentRuntime.Runtime
}

func NewSessionV3Admitter(
	runtime *attachmentRuntime.Runtime,
) *SessionV3Admitter {
	return &SessionV3Admitter{runtime: runtime}
}

func (a *SessionV3Admitter) AdmitAttachments(
	ctx context.Context,
	request workflowsessionRuntime.AttachmentAdmissionRequest,
) ([]workflowsessionRuntime.Attachment, error) {
	if a == nil || a.runtime == nil {
		return nil, errors.New("v3 attachment admitter is unavailable")
	}
	if err := request.Owner.Validate(); err != nil {
		return nil, err
	}

	output := make(
		[]workflowsessionRuntime.Attachment,
		0,
		len(request.References),
	)
	for index := range request.References {
		handle, err := a.runtime.Capture(
			ctx,
			request.Owner,
			request.References[index],
			attachmentRuntime.CaptureOptions{
				CaptureAllAvailable: true,
			},
		)
		if err != nil {
			return nil, fmt.Errorf(
				"capture attachment reference %d: %w",
				index,
				err,
			)
		}
		output = append(output, handle)
	}
	return output, nil
}
