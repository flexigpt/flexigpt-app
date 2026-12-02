package attachmentruntime

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	attachmentRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/attachment"
	sessionRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/session"
)

// ReferenceMaterializer bridges durable Session attachment references to the
// attachment domain. Session owns durable references. Attachment owns file,
// directory, and URL interpretation.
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
	references []sessionRuntime.AttachmentReference,
) ([]attachmentRuntime.Attachment, error) {
	if len(references) == 0 {
		return nil, nil
	}

	output := make([]attachmentRuntime.Attachment, 0, len(references))
	for index := range references {
		if err := ctx.Err(); err != nil {
			return nil, err
		}

		values, err := m.materializeReference(references[index])
		if err != nil {
			return nil, fmt.Errorf(
				"materialize attachment %d: %w",
				index,
				err,
			)
		}
		output = append(output, values...)
	}
	return output, nil
}

// PrepareAttachments performs Session submission admission for attachment
// references. It retains V2 references for wire compatibility and stores a
// snapshot handle beside each reference.
func (m *ReferenceMaterializer) PrepareAttachments(
	ctx context.Context,
	owner attachmentRuntime.AttachmentStorageOwner,
	references []sessionRuntime.AttachmentReference,
) ([]sessionRuntime.AttachmentReference, error) {
	if len(references) == 0 {
		return nil, nil
	}

	output := make(
		[]sessionRuntime.AttachmentReference,
		0,
		len(references),
	)
	for index := range references {
		if err := ctx.Err(); err != nil {
			return nil, err
		}

		inspection, err := m.runtime.Inspect(ctx, references[index])
		if err != nil {
			return nil, fmt.Errorf(
				"prepare attachment %d: %w",
				index,
				err,
			)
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

// ContentBlocks materializes immutable snapshot handles during normal V2
// replay. References without handles use the old source-backed behavior only
// for transient compatibility with pre-snapshot V2 runtime state.
func (m *ReferenceMaterializer) ContentBlocks(
	ctx context.Context,
	references []sessionRuntime.AttachmentReference,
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
		if reference.Handle != nil {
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
			continue
		}

		values, err := m.materializeReference(reference)
		if err != nil {
			return nil, err
		}
		blocks, err := attachmentRuntime.BuildContentBlocks(ctx, values)
		if err != nil {
			return nil, err
		}
		output = append(output, blocks...)
	}
	return output, nil
}

func (m *ReferenceMaterializer) materializeReference(
	reference sessionRuntime.AttachmentReference,
) ([]attachmentRuntime.Attachment, error) {
	switch reference.Kind {
	case sessionRuntime.AttachmentReferenceDirectory:
		if reference.Directory == nil ||
			len(reference.Directory.Expanded) == 0 {
			return nil, errors.New(
				"directory attachment was not expanded at submission time",
			)
		}

		output := make(
			[]attachmentRuntime.Attachment,
			0,
			len(reference.Directory.Expanded),
		)
		for index := range reference.Directory.Expanded {
			children, err := m.materializeReference(
				reference.Directory.Expanded[index],
			)
			if err != nil {
				return nil, fmt.Errorf(
					"materialize directory child %d: %w",
					index,
					err,
				)
			}
			output = append(output, children...)
		}
		return output, nil

	case sessionRuntime.AttachmentReferenceFile:
		if reference.File == nil || reference.File.IsDirectory {
			return nil, errors.New("invalid file attachment reference")
		}

		modifiedAt, err := parseReferenceTime(reference.File.ModifiedAt)
		if err != nil {
			return nil, err
		}
		originalModTime, err := parseReferenceTime(reference.File.OriginalMod)
		if err != nil {
			return nil, err
		}

		originalMod := time.Time{}
		if originalModTime != nil {
			originalMod = *originalModTime
		}

		return []attachmentRuntime.Attachment{{
			Kind:  attachmentRuntime.AttachmentFile,
			Label: reference.Label,
			Mode: referenceMode(
				reference.Mode,
				attachmentRuntime.AttachmentContentBlockModeText,
			),
			AvailableContentBlockModes: referenceModes(
				reference.AvailableModes,
			),
			FileRef: &attachmentRuntime.FileRef{
				Path:        reference.File.Path,
				Name:        reference.File.Name,
				Exists:      reference.File.Exists,
				IsDir:       false,
				Size:        reference.File.Size,
				ModTime:     modifiedAt,
				OrigPath:    reference.File.OriginalPath,
				OrigSize:    reference.File.OriginalSize,
				OrigModTime: originalMod,
			},
		}}, nil

	case sessionRuntime.AttachmentReferenceImage:
		if reference.Image == nil || reference.Image.IsDirectory {
			return nil, errors.New("invalid image attachment reference")
		}

		modifiedAt, err := parseReferenceTime(reference.Image.ModifiedAt)
		if err != nil {
			return nil, err
		}
		originalModTime, err := parseReferenceTime(reference.Image.OriginalMod)
		if err != nil {
			return nil, err
		}

		originalMod := time.Time{}
		if originalModTime != nil {
			originalMod = *originalModTime
		}

		return []attachmentRuntime.Attachment{{
			Kind:  attachmentRuntime.AttachmentImage,
			Label: reference.Label,
			Mode: referenceMode(
				reference.Mode,
				attachmentRuntime.AttachmentContentBlockModeImage,
			),
			AvailableContentBlockModes: referenceModes(
				reference.AvailableModes,
			),
			ImageRef: &attachmentRuntime.ImageRef{
				Path:        reference.Image.Path,
				Name:        reference.Image.Name,
				Exists:      reference.Image.Exists,
				IsDir:       false,
				Size:        reference.Image.Size,
				ModTime:     modifiedAt,
				Width:       reference.Image.Width,
				Height:      reference.Image.Height,
				Format:      reference.Image.Format,
				MIMEType:    attachmentRuntime.MIMEType(reference.Image.MIMEType),
				OrigPath:    reference.Image.OriginalPath,
				OrigSize:    reference.Image.OriginalSize,
				OrigModTime: originalMod,
			},
		}}, nil

	case sessionRuntime.AttachmentReferenceURL:
		if reference.URL == nil {
			return nil, errors.New("invalid URL attachment reference")
		}

		return []attachmentRuntime.Attachment{{
			Kind:  attachmentRuntime.AttachmentURL,
			Label: reference.Label,
			Mode: referenceMode(
				reference.Mode,
				attachmentRuntime.AttachmentContentBlockModePageContent,
			),
			AvailableContentBlockModes: referenceModes(
				reference.AvailableModes,
			),
			URLRef: &attachmentRuntime.URLRef{
				URL:            reference.URL.URL,
				Normalized:     reference.URL.Normalized,
				OrigNormalized: reference.URL.Original,
			},
		}}, nil

	case sessionRuntime.AttachmentReferenceGeneric:
		if reference.Generic == nil {
			return nil, errors.New("invalid generic attachment reference")
		}

		return []attachmentRuntime.Attachment{{
			Kind:  attachmentRuntime.AttachmentDocIndex,
			Label: reference.Label,
			Mode:  attachmentRuntime.AttachmentContentBlockModeTextLink,
			GenericRef: &attachmentRuntime.GenericRef{
				Handle:     reference.Generic.Handle,
				OrigHandle: reference.Generic.OriginalHandle,
			},
		}}, nil

	default:
		return nil, fmt.Errorf(
			"unsupported attachment reference kind %q",
			reference.Kind,
		)
	}
}

func parseReferenceTime(value string) (*time.Time, error) {
	value = strings.TrimSpace(value)
	if value == "" {
		return nil, nil
	}

	parsed, err := time.Parse(time.RFC3339Nano, value)
	if err != nil {
		return nil, fmt.Errorf(
			"invalid attachment timestamp %q: %w",
			value,
			err,
		)
	}
	parsed = parsed.UTC()
	return &parsed, nil
}

func referenceMode(
	value string,
	fallback attachmentRuntime.AttachmentContentBlockMode,
) attachmentRuntime.AttachmentContentBlockMode {
	value = strings.TrimSpace(value)
	if value == "" {
		return fallback
	}
	return attachmentRuntime.AttachmentContentBlockMode(value)
}

func referenceModes(
	values []string,
) []attachmentRuntime.AttachmentContentBlockMode {
	if len(values) == 0 {
		return nil
	}

	output := make(
		[]attachmentRuntime.AttachmentContentBlockMode,
		0,
		len(values),
	)
	for _, value := range values {
		value = strings.TrimSpace(value)
		if value != "" {
			output = append(
				output,
				attachmentRuntime.AttachmentContentBlockMode(value),
			)
		}
	}
	return output
}
