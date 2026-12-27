import type { Attachment, DirectoryAttachmentsResult, PathAttachmentsResult } from '@/appsdk/spec/contexts/attachment';
import {
	AttachmentContentBlockKind,
	AttachmentContentBlockMode,
	AttachmentKind,
	MIMEType,
} from '@/appsdk/spec/contexts/attachment';

import { enumFromWails } from '@/apis/apiutils/transport';

export function attachmentFromWails(value: unknown, operation: string): Attachment {
	const attachment = value as Record<string, unknown>;

	enumFromWails(attachment.kind, AttachmentKind, `${operation}.kind`);

	if (attachment.mode !== null && attachment.mode !== undefined) {
		enumFromWails(attachment.mode, AttachmentContentBlockMode, `${operation}.mode`);
	}

	if (Array.isArray(attachment.availableContentBlockModes)) {
		attachment.availableContentBlockModes.forEach((mode, index) => {
			enumFromWails(mode, AttachmentContentBlockMode, `${operation}.availableContentBlockModes[${index}]`);
		});
	}

	if (attachment.imageRef !== null && attachment.imageRef !== undefined) {
		const imageRef = attachment.imageRef as Record<string, unknown>;

		if (imageRef.mimeType !== null && imageRef.mimeType !== undefined) {
			enumFromWails(imageRef.mimeType, MIMEType, `${operation}.imageRef.mimeType`);
		}
	}

	if (attachment.contentBlock !== null && attachment.contentBlock !== undefined) {
		const contentBlock = attachment.contentBlock as Record<string, unknown>;
		enumFromWails(contentBlock.kind, AttachmentContentBlockKind, `${operation}.contentBlock.kind`);
	}

	return value as Attachment;
}

export function directoryAttachmentsResultFromWails(value: unknown, operation: string): DirectoryAttachmentsResult {
	const result = value as Record<string, unknown>;

	if (Array.isArray(result.attachments)) {
		result.attachments.forEach((attachment, index) => {
			attachmentFromWails(attachment, `${operation}.attachments[${index}]`);
		});
	}

	return value as DirectoryAttachmentsResult;
}

export function pathAttachmentsResultFromWails(value: unknown, operation: string): PathAttachmentsResult {
	const result = value as Record<string, unknown>;

	if (Array.isArray(result.fileAttachments)) {
		result.fileAttachments.forEach((attachment, index) => {
			attachmentFromWails(attachment, `${operation}.fileAttachments[${index}]`);
		});
	}

	if (Array.isArray(result.dirAttachments)) {
		result.dirAttachments.forEach((directory, index) => {
			directoryAttachmentsResultFromWails(directory, `${operation}.dirAttachments[${index}]`);
		});
	}

	return value as PathAttachmentsResult;
}
