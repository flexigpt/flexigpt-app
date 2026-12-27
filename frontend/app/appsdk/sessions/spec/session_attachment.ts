import type { AttachmentHandle, ContentBlock } from '@/appsdk/contexts/spec/attachment';

/**
 * AttachmentContentReadRequest is an explicit content-bearing request.
 * Normal Session snapshots and runtime events return AttachmentHandle values
 * only. This request reads the immutable representation captured at admission.
 */
export interface SessionAttachmentContentReadRequest {
	handle: AttachmentHandle;
}

export interface SessionAttachmentContentReadResult {
	handle: AttachmentHandle;
	content: ContentBlock;
}
