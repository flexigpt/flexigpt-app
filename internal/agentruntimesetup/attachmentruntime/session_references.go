package attachmentruntime

import (
	"context"
	"errors"
	"fmt"

	attachmentRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/attachment"
)

// ReferenceMaterializer bridges durable Session attachment references to the
// attachment domain. Session owns durable references. Attachment owns file,
// image, URL, and generic-reference interpretation.
type ReferenceMaterializer struct {
	runtime *attachmentRuntime.Runtime
}

func NewReferenceMaterializer(
	runtime *attachmentRuntime.Runtime,
) *ReferenceMaterializer {
	return &ReferenceMaterializer{runtime: runtime}
}

// PrepareAttachments performs Session submission admission for attachment
// references. It returns transient references with snapshot handles. The
// BaseSession runtime extracts those handles and clears the source references
// before it writes durable Session state.
func (m *ReferenceMaterializer) PrepareAttachments(
	ctx context.Context,
	owner attachmentRuntime.AttachmentStorageOwner,
	references []attachmentRuntime.AttachmentReference,
) ([]attachmentRuntime.AttachmentReference, error) {
	if len(references) == 0 {
		return nil, nil
	}
	if m == nil || m.runtime == nil {
		return nil, errors.New("attachment snapshot runtime is unavailable")
	}

	for index := range references {
		if err := ctx.Err(); err != nil {
			return nil, err
		}

		if references[index].Handle != nil {
			handle, err := m.runtime.Override(
				ctx,
				owner,
				*references[index].Handle,
				attachmentRuntime.AttachmentOverrideRequest{
					Mode: attachmentRuntime.AttachmentContentBlockMode(
						references[index].Mode,
					),
					Policy: attachmentRuntime.AttachmentUseCapturedRepresentation,
				},
			)
			if err != nil {
				return nil, fmt.Errorf(
					"select captured attachment %d: %w",
					index,
					err,
				)
			}
			if references[index].Label != "" {
				handle.Label = references[index].Label
			}
			references[index].Handle = &handle
			continue
		}

		inspection, err := m.runtime.Inspect(ctx, references[index])
		if err != nil {
			return nil, fmt.Errorf(
				"inspect attachment %d: %w",
				index,
				err,
			)
		}
		handle, err := m.runtime.CaptureInspected(
			ctx,
			owner,
			inspection,
			attachmentRuntime.CaptureOptions{
				CaptureAllAvailable: true,
			},
		)
		if err != nil {
			return nil, fmt.Errorf("capture attachment %d: %w", index, err)
		}
		references[index] = inspection.Reference
		references[index].Handle = &handle
	}
	return references, nil
}

// ReadAttachmentContent returns the representation captured at admission.
//
// Attachment Runtime loads AttachmentSnapshot from SnapshotStore and returns
// the stored representation selected by the immutable handle. It does not
// inspect the current local path or refetch a URL.
func (m *ReferenceMaterializer) ReadAttachmentContent(
	ctx context.Context,
	handle attachmentRuntime.AttachmentHandle,
) (attachmentRuntime.ContentBlock, error) {
	if m == nil || m.runtime == nil {
		return attachmentRuntime.ContentBlock{}, errors.New(
			"attachment snapshot runtime is unavailable",
		)
	}

	block, err := m.runtime.Materialize(
		ctx,
		handle,
		attachmentRuntime.MaterializeOptions{},
	)
	if err != nil {
		return attachmentRuntime.ContentBlock{}, err
	}
	return *block, nil
}

// ContentBlocksForHandles materializes canonical BaseSession attachment
// handles. It does not inspect mutable attachment source references.
func (m *ReferenceMaterializer) ContentBlocksForHandles(
	ctx context.Context,
	handles []attachmentRuntime.AttachmentHandle,
) ([]attachmentRuntime.ContentBlock, error) {
	if len(handles) == 0 {
		return nil, nil
	}
	if m == nil || m.runtime == nil {
		return nil, errors.New("attachment snapshot runtime is unavailable")
	}

	return m.runtime.MaterializeBlocks(ctx, handles, attachmentRuntime.MaterializeOptions{})
}
