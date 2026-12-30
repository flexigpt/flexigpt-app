import type { ArtifactRef } from '@/appsdk/artifacts/spec/artifact';

import type {
	Attachment,
	AttachmentsDroppedPayload,
	DirectoryAttachmentsResult,
	FileFilter,
	PathAttachmentsResult,
} from '@/appsdk/contexts/spec/attachment';
import type { TextMaterialization } from '@/appsdk/contexts/spec/text';

/**
 * Provides text materialization for application-visible Text Artifacts.
 */
export interface ITextAppAPI {
	materializeText(text: ArtifactRef): Promise<TextMaterialization>;
}

/**
 * Provides file, directory, URL, and path attachment operations for an
 * application Composer.
 */
export interface IAttachmentAppAPI {
	openURLAsAttachment(rawURL: string): Promise<Attachment | undefined>;

	saveFile(defaultFilename: string, contentBase64: string, additionalFilters?: FileFilter[]): Promise<void>;

	openMultipleFilesAsAttachments(allowMultiple: boolean, additionalFilters?: FileFilter[]): Promise<Attachment[]>;

	openDirectoryAsAttachments(maxFiles: number): Promise<DirectoryAttachmentsResult>;

	getPathsAsAttachments(paths: string[], maxFilesPerDir: number): Promise<PathAttachmentsResult>;
}

/**
 * Provides active attachment-drop target registration for an application
 * page.
 */
export interface IAttachmentsDropAppAPI {
	registerDropTarget(listener: (payload: AttachmentsDroppedPayload) => void): () => void;
}
