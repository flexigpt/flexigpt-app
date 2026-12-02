package attachmentruntime

import (
	"strings"

	attachmentRuntime "github.com/flexigpt/flexigpt-app/internal/agentruntime-go/attachment"
	inferenceSpec "github.com/flexigpt/inference-go/spec"
)

const (
	defaultProviderImageMIME = "image/png"
	defaultProviderFileMIME  = "application/octet-stream"
)

// ProviderContentItem adapts a materialized provider-neutral ContentBlock.
// Session documents contain handles only. Attachment Runtime supplies blocks.
func ProviderContentItem(
	value attachmentRuntime.ContentBlock,
) (inferenceSpec.InputOutputContentItemUnion, bool) {
	switch value.Kind {
	case attachmentRuntime.ContentBlockText:
		if value.Text == nil || strings.TrimSpace(*value.Text) == "" {
			return inferenceSpec.InputOutputContentItemUnion{}, false
		}
		text, err := attachmentRuntime.FormatTextBlockForLLM(value)
		if err != nil {
			return inferenceSpec.InputOutputContentItemUnion{}, false
		}
		return inferenceSpec.InputOutputContentItemUnion{
			Kind: inferenceSpec.ContentItemKindText,
			TextItem: &inferenceSpec.ContentItemText{
				Text: text,
			},
		}, true
	case attachmentRuntime.ContentBlockImage:
		image := &inferenceSpec.ContentItemImage{ImageMIME: defaultProviderImageMIME}
		if value.FileName != nil {
			image.ImageName = *value.FileName
		}
		if value.MIMEType != nil && strings.TrimSpace(*value.MIMEType) != "" {
			image.ImageMIME = *value.MIMEType
		}
		if value.Base64Data != nil {
			image.ImageData = *value.Base64Data
		}
		if value.URL != nil {
			image.ImageURL = *value.URL
		}

		if image.ImageData == "" && image.ImageURL == "" {
			return inferenceSpec.InputOutputContentItemUnion{}, false
		}
		return inferenceSpec.InputOutputContentItemUnion{
			Kind: inferenceSpec.ContentItemKindImage, ImageItem: image,
		}, true
	case attachmentRuntime.ContentBlockFile:
		file := &inferenceSpec.ContentItemFile{FileMIME: defaultProviderFileMIME}
		if value.FileName != nil {
			file.FileName = *value.FileName
		}
		if value.MIMEType != nil && strings.TrimSpace(*value.MIMEType) != "" {
			file.FileMIME = *value.MIMEType
		}
		if value.Base64Data != nil {
			file.FileData = *value.Base64Data
		}
		if value.URL != nil {
			file.FileURL = *value.URL
		}
		if file.FileData == "" && file.FileURL == "" {
			if value.Text == nil || strings.TrimSpace(*value.Text) == "" {
				return inferenceSpec.InputOutputContentItemUnion{}, false
			}
			return inferenceSpec.InputOutputContentItemUnion{
				Kind:     inferenceSpec.ContentItemKindText,
				TextItem: &inferenceSpec.ContentItemText{Text: *value.Text},
			}, true
		}
		return inferenceSpec.InputOutputContentItemUnion{
			Kind: inferenceSpec.ContentItemKindFile, FileItem: file,
		}, true
	default:
		return inferenceSpec.InputOutputContentItemUnion{}, false
	}
}
