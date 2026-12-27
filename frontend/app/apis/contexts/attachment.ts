import { fromWails, toWails } from '@/apis/apiutils/transport';
import {
	attachmentFromWails,
	directoryAttachmentsResultFromWails,
	pathAttachmentsResultFromWails,
} from '@/apis/contexts/attachment_projection';
import {
	GetPathsAsAttachments,
	OpenDirectoryAsAttachments,
	OpenMultipleFilesAsAttachments,
	OpenURLAsAttachment,
	SaveFile,
} from '@/apis/wailsbinding/github.com/flexigpt/flexigpt-app/cmd/agentgo/attachmentapi';

import type {
	Attachment,
	DirectoryAttachmentsResult,
	FileFilter,
	PathAttachmentsResult,
} from '@/appsdk/spec/contexts/attachment';

export async function openURLAsAttachment(rawURL: string): Promise<Attachment | undefined> {
	const attachment = await OpenURLAsAttachment(rawURL);
	if (attachment === null || attachment === undefined) {
		return undefined;
	}

	return attachmentFromWails(attachment, 'OpenURLAsAttachment');
}

export async function saveFile(
	defaultFilename: string,
	contentBase64: string,
	additionalFilters?: Array<FileFilter>
): Promise<void> {
	await SaveFile(defaultFilename, contentBase64, toWails<Parameters<typeof SaveFile>[2]>(additionalFilters ?? null));
}

export async function openMultipleFilesAsAttachments(
	allowMultiple: boolean,
	additionalFilters?: Array<FileFilter>
): Promise<Attachment[]> {
	const attachments = await OpenMultipleFilesAsAttachments(
		allowMultiple,
		toWails<Parameters<typeof OpenMultipleFilesAsAttachments>[1]>(additionalFilters ?? null)
	);
	const result = fromWails<Attachment[]>(attachments ?? []);
	result.forEach((attachment, index) => attachmentFromWails(attachment, `OpenMultipleFilesAsAttachments[${index}]`));
	return result;
}

export async function openDirectoryAsAttachments(maxFiles: number): Promise<DirectoryAttachmentsResult> {
	return directoryAttachmentsResultFromWails(await OpenDirectoryAsAttachments(maxFiles), 'OpenDirectoryAsAttachments');
}

export async function getPathsAsAttachments(paths: string[], maxFilesPerDir: number): Promise<PathAttachmentsResult> {
	return pathAttachmentsResultFromWails(await GetPathsAsAttachments(paths, maxFilesPerDir), 'GetPathsAsAttachments');
}
