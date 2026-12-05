package attachmentruntime

import (
	"context"
	"errors"
	"fmt"
	"strings"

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

func (m *ReferenceMaterializer) Materialize(
	ctx context.Context,
	references []attachmentRuntime.AttachmentReference,
) ([]attachmentRuntime.Attachment, error) {
	if len(references) == 0 {
		return nil, nil
	}

	output := make([]attachmentRuntime.Attachment, 0, len(references))
	for index := range references {
		if err := ctx.Err(); err != nil {
			return nil, err
		}

		value, err := attachmentRuntime.AttachmentFromReference(
			references[index],
		)
		if err != nil {
			return nil, fmt.Errorf(
				"materialize attachment %d: %w",
				index,
				err,
			)
		}
		output = append(output, *value)
	}
	return output, nil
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

	output := make([]attachmentRuntime.AttachmentReference, 0, len(references))
	for index := range references {
		if err := ctx.Err(); err != nil {
			return nil, err
		}

		inspection, err := m.runtime.Inspect(ctx, references[index])
		if err != nil {
			// If an attachment errors we should not error.
			continue
		}
		handle, err := m.runtime.Capture(
			ctx,
			owner,
			inspection.Reference,
			attachmentRuntime.CaptureOptions{
				CaptureAllAvailable: true,
			},
		)
		if err != nil {
			return nil, fmt.Errorf("capture attachment %d: %w", index, err)
		}
		reference := inspection.Reference
		reference.Handle = &handle
		output = append(output, reference)
	}
	return output, nil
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

// ContentBlocks materializes immutable snapshot handles. Durable BaseSession
// replay never reads mutable source references.
func (m *ReferenceMaterializer) ContentBlocks(
	ctx context.Context,
	references []attachmentRuntime.AttachmentReference,
) ([]attachmentRuntime.ContentBlock, error) {
	if len(references) == 0 {
		return nil, nil
	}
	if m == nil || m.runtime == nil {
		return nil, errors.New("attachment snapshot runtime is unavailable")
	}

	output := make([]attachmentRuntime.ContentBlock, 0, len(references))
	for index := range references {
		reference := references[index]
		if reference.Handle == nil {
			return nil, fmt.Errorf(
				"durable attachment %d has no snapshot handle",
				index,
			)
		}

		handle := *reference.Handle
		if strings.TrimSpace(reference.Mode) != "" {
			handle.Mode = attachmentRuntime.AttachmentContentBlockMode(
				reference.Mode,
			)
		}
		blocks, err := m.runtime.MaterializeBlocks(
			ctx,
			[]attachmentRuntime.AttachmentHandle{handle},
			attachmentRuntime.MaterializeOptions{},
		)
		if err != nil {
			return nil, fmt.Errorf(
				"materialize attachment snapshot %d: %w",
				index,
				err,
			)
		}
		output = append(output, blocks...)
	}
	return output, nil
}
