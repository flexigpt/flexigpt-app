import type { Attachment, AttachmentHandle } from '@/appsdk/spec/contexts/attachment';
import { AttachmentKind } from '@/appsdk/spec/contexts/attachment';

function pathBasename(path: string | undefined): string {
	const trimmed = path?.trim() ?? '';

	if (!trimmed) {
		return '';
	}

	return trimmed.split(/[\\/]/).findLast(segment => segment.length > 0) ?? trimmed;
}

export function attachmentDisplayLabel(attachment: Partial<Attachment>): string {
	const explicit = attachment.label?.trim();

	if (explicit) {
		return explicit;
	}

	const fileName =
		attachment.fileRef?.name?.trim() || pathBasename(attachment.fileRef?.origPath || attachment.fileRef?.path);
	if (fileName) {
		return fileName;
	}

	const imageName =
		attachment.imageRef?.name?.trim() || pathBasename(attachment.imageRef?.origPath || attachment.imageRef?.path);
	if (imageName) {
		return imageName;
	}

	const url =
		attachment.urlRef?.url?.trim() ||
		attachment.urlRef?.normalized?.trim() ||
		attachment.urlRef?.origNormalized?.trim();
	if (url) {
		return url;
	}

	const handle = attachment.genericRef?.origHandle?.trim() || attachment.genericRef?.handle?.trim();
	return handle || 'Attachment';
}

export function attachmentIdentityKey(attachment: Attachment): string {
	let identity = attachmentDisplayLabel(attachment);

	if (attachment.kind === AttachmentKind.file && attachment.fileRef) {
		identity = attachment.fileRef.origPath || attachment.fileRef.path || attachment.fileRef.name || identity;
	} else if (attachment.kind === AttachmentKind.image && attachment.imageRef) {
		identity = attachment.imageRef.origPath || attachment.imageRef.path || attachment.imageRef.name || identity;
	} else if (attachment.kind === AttachmentKind.url && attachment.urlRef) {
		identity = attachment.urlRef.origNormalized || attachment.urlRef.normalized || attachment.urlRef.url || identity;
	}

	return `${attachment.kind}:${identity}`;
}

export function attachmentHandleKey(handle: Pick<AttachmentHandle, 'attachmentID' | 'snapshotID'>): string {
	return `${handle.snapshotID}:${handle.attachmentID}`;
}

export function attachmentSourcePath(attachment: Attachment): string {
	if (attachment.kind === AttachmentKind.file && attachment.fileRef) {
		return attachment.fileRef.origPath || attachment.fileRef.path || attachment.fileRef.name || '';
	}

	if (attachment.kind === AttachmentKind.image && attachment.imageRef) {
		return attachment.imageRef.origPath || attachment.imageRef.path || attachment.imageRef.name || '';
	}

	if (attachment.kind === AttachmentKind.url && attachment.urlRef) {
		return attachment.urlRef.origNormalized || attachment.urlRef.normalized || attachment.urlRef.url || '';
	}

	return '';
}
