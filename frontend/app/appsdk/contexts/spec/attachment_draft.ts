import type { AttachmentDraftItem, DirectoryOverflowInfo } from '@/appsdk/contexts/spec/attachment';

/**
 * Application-local presentation state for a selected attachment set.
 *
 * This state is never sent as a Session command. Durable submission input is
 * created by `session_attachment_input.ts`.
 */
export interface AttachmentDraft {
	attachments: AttachmentDraftItem[];
	removedStandaloneAttachments: AttachmentDraftItem[];
	directoryGroups: DirectoryAttachmentGroup[];
}

/**
 * Frontend-only provenance for a directory selection.
 *
 * The directory grouping is not durable Session state. A restored Session
 * attachment has no reliable directory-group provenance.
 */
export interface DirectoryAttachmentGroup {
	id: string;
	dirPath: string;
	label: string;
	scannedFileCount: number;
	hasMore: boolean;

	/**
	 * Active attachment identity keys currently associated with this folder.
	 */
	attachmentKeys: string[];

	/**
	 * Keys owned by this folder selection. Ownership determines whether a
	 * globally removed item must also be removed from the attachment draft.
	 */
	ownedAttachmentKeys: string[];

	/**
	 * Candidates retained locally after removal or directory-file limits.
	 */
	removedAttachments: AttachmentDraftItem[];

	/**
	 * Backend-reported subdirectories that were not completely scanned.
	 */
	overflowDirs: DirectoryOverflowInfo[];
}
