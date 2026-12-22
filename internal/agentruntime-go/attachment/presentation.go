package attachment

import (
	"strings"
)

// PopulateHandlePresentation copies non-authoritative source presentation
// facts from an immutable snapshot reference into a durable attachment handle.
// It performs no source read.
func PopulateHandlePresentation(
	handle *AttachmentHandle,
	reference AttachmentReference,
) {
	if handle == nil {
		return
	}

	if handle.Kind == "" {
		handle.Kind = attachmentKindForReference(reference)
	}
	if handle.Mode == "" && strings.TrimSpace(reference.Mode) != "" {
		handle.Mode = AttachmentContentBlockMode(reference.Mode)
	}

	switch reference.Kind {
	case AttachmentReferenceFile:
		if reference.File != nil {
			populateLocalHandlePresentation(handle, reference.File)
		}

	case AttachmentReferenceImage:
		if reference.Image != nil {
			populateLocalHandlePresentation(handle, reference.Image)
		}

	case AttachmentReferenceURL:
		if reference.URL != nil && strings.TrimSpace(handle.URL) == "" {
			handle.URL = firstNonEmptyAttachmentValue(
				reference.URL.URL,
				reference.URL.Normalized,
				reference.URL.Original,
			)
		}
	default:
	}

	if strings.TrimSpace(handle.Label) == "" {
		handle.Label = strings.TrimSpace(reference.Label)
		if handle.Label == "" {
			handle.Label = handle.Name
		}
	}
}

func populateLocalHandlePresentation(
	handle *AttachmentHandle,
	reference *LocalAttachmentReference,
) {
	if handle == nil || reference == nil {
		return
	}
	handle.Path = reference.Path
	handle.OrigPath = reference.OriginalPath
	handle.Name = reference.Name
}

func populateContentBlockReferenceSource(
	block *ContentBlock,
	reference AttachmentReference,
) {
	if block == nil {
		return
	}

	var source *LocalAttachmentReference
	switch reference.Kind {
	case AttachmentReferenceFile:
		source = reference.File
	case AttachmentReferenceImage:
		source = reference.Image
	default:
		return
	}
	if source == nil {
		return
	}
	block.FilePath = new(source.Path)
	block.FileName = new(source.Name)
}

func firstNonEmptyAttachmentValue(values ...string) string {
	for _, value := range values {
		if value = strings.TrimSpace(value); value != "" {
			return value
		}
	}
	return ""
}
