import type { Attachment, AttachmentDraftItem } from '@/appsdk/contexts/spec/attachment';
import {
	AttachmentContentBlockMode,
	AttachmentErrorReason,
	AttachmentKind,
	MAX_SINGLE_ATTACHMENT_BYTES,
} from '@/appsdk/contexts/spec/attachment';
import { attachmentDisplayLabel } from '@/appsdk/contexts/lib/attachment_identity';

function getSafeAvailableModes(att: Partial<Attachment>): AttachmentContentBlockMode[] {
	return att.availableContentBlockModes?.length
		? att.availableContentBlockModes
		: [att.mode ?? AttachmentContentBlockMode.notReadable];
}

export function isAttachmentMissing(att: Pick<Attachment, 'kind' | 'fileRef' | 'imageRef'>): boolean {
	if (att.kind === AttachmentKind.file) {
		return att.fileRef?.exists === false;
	}

	return att.kind === AttachmentKind.image && att.imageRef?.exists === false;
}

function buildErrorAttachmentForLocalPath(att: Attachment, reason: AttachmentErrorReason): AttachmentDraftItem {
	return {
		kind: att.kind,
		label: attachmentDisplayLabel(att),
		mode: AttachmentContentBlockMode.notReadable,
		availableContentBlockModes: [AttachmentContentBlockMode.notReadable],
		fileRef: att.fileRef,
		imageRef: att.imageRef,
		urlRef: att.urlRef,
		genericRef: att.genericRef,
		isError: true,
		errorReason: reason,
	};
}

/**
 * Converts a host-selected local file or image into application-neutral draft
 * presentation state. It does not materialize content and does not persist.
 */
export function buildAttachmentDraftItemForLocalPath(att: Attachment): AttachmentDraftItem | undefined {
	if (!att.fileRef && !att.imageRef) {
		return undefined;
	}

	if (isAttachmentMissing(att)) {
		return buildErrorAttachmentForLocalPath(att, AttachmentErrorReason.Missing);
	}

	let sizeBytes = 0;
	if (att.fileRef && att.fileRef.size !== undefined && att.fileRef.size > 0) {
		sizeBytes = att.fileRef.size;
	} else if (att.imageRef && att.imageRef.size !== undefined && att.imageRef.size > 0) {
		sizeBytes = att.imageRef.size;
	}

	if (sizeBytes > MAX_SINGLE_ATTACHMENT_BYTES) {
		return buildErrorAttachmentForLocalPath(att, AttachmentErrorReason.TooLargeSingle);
	}

	if (att.mode === AttachmentContentBlockMode.notReadable) {
		return buildErrorAttachmentForLocalPath(att, AttachmentErrorReason.Unreadable);
	}

	return {
		kind: att.kind,
		label: attachmentDisplayLabel(att),
		mode: att.mode ?? AttachmentContentBlockMode.notReadable,
		availableContentBlockModes: getSafeAvailableModes(att),
		fileRef: att.fileRef,
		imageRef: att.imageRef,
		urlRef: att.urlRef,
		genericRef: att.genericRef,
		isError: false,
	};
}

/**
 * Converts a host-approved URL attachment into draft presentation state.
 */
export function buildAttachmentDraftItemForURL(att: Attachment): AttachmentDraftItem {
	return {
		kind: att.kind,
		label: attachmentDisplayLabel(att),
		mode: att.mode ?? AttachmentContentBlockMode.notReadable,
		availableContentBlockModes: getSafeAvailableModes(att),
		fileRef: att.fileRef,
		imageRef: att.imageRef,
		urlRef: att.urlRef,
		genericRef: att.genericRef,
		isError: false,
	};
}

export function getAttachmentErrorMessage(att: AttachmentDraftItem): string | null {
	if (!att.isError || !att.errorReason) {
		return null;
	}

	const limit = formatBytes(MAX_SINGLE_ATTACHMENT_BYTES);
	let size = 0;

	if (att.fileRef?.size && att.fileRef.size > 0) {
		size = att.fileRef.size;
	} else if (att.imageRef?.size && att.imageRef.size > 0) {
		size = att.imageRef.size;
	}

	switch (att.errorReason) {
		case AttachmentErrorReason.TooLargeSingle:
			return size > 0
				? `Too large to attach (${formatBytes(size)}; limit is ${limit}).`
				: `Too large to attach (limit is ${limit}).`;

		case AttachmentErrorReason.TooLargeTotal:
			return 'Too many or too large files in this folder were skipped; only a subset was attached.';

		case AttachmentErrorReason.Missing:
			return 'This attachment is no longer available at its saved local path.';

		default:
			return 'This file type is not supported or could not be read.';
	}
}

function formatBytes(bytes: number): string {
	if (!Number.isFinite(bytes) || bytes < 0) {
		return `${bytes} B`;
	}

	const units = ['B', 'KB', 'MB', 'GB', 'TB'];
	let index = 0;
	let value = bytes;

	while (value >= 1024 && index < units.length - 1) {
		value /= 1024;
		index += 1;
	}

	return `${value.toFixed(value >= 10 || index === 0 ? 0 : 1)} ${units[index]}`;
}
