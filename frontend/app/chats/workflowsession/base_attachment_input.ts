import type { Attachment, AttachmentHandle, AttachmentReference } from '@/spec/attachment';
import type { Continuation, SessionConfiguration, UserInput } from '@/spec/session/base';
import type { MCPAppContextUpdate } from '@/spec/session/base_mcp';
import { AttachmentKind, AttachmentReferenceKind } from '@/spec/attachment';

function attachmentHandleKey(handle: AttachmentHandle): string {
	return `${handle.snapshotID}:${handle.attachmentID}`;
}

function cloneAttachmentHandles(handles: AttachmentHandle[] | undefined): AttachmentHandle[] {
	const seen = new Set<string>();
	const output: AttachmentHandle[] = [];

	for (const handle of handles ?? []) {
		const key = attachmentHandleKey(handle);

		if (seen.has(key)) {
			continue;
		}

		seen.add(key);
		output.push(structuredClone(handle));
	}

	return output;
}

function sessionAttachmentReferenceFromComposer(attachment: Attachment): AttachmentReference {
	const common = {
		label: attachment.label || undefined,
		mode: attachment.mode,
		availableModes: attachment.availableContentBlockModes,
	};

	switch (attachment.kind) {
		case AttachmentKind.file: {
			if (!attachment.fileRef) {
				throw new Error('File attachment has no file reference.');
			}
			return {
				...common,
				kind: AttachmentReferenceKind.File,
				file: {
					path: attachment.fileRef.path,
					originalPath: attachment.fileRef.origPath,
					name: attachment.fileRef.name,
					exists: attachment.fileRef.exists,
					isDirectory: attachment.fileRef.isDir,
					size: attachment.fileRef.size,
					originalSize: attachment.fileRef.origSize,
					modifiedAt: attachment.fileRef.modTime,
					originalModifiedAt: attachment.fileRef.origModTime,
				},
			};
		}

		case AttachmentKind.image: {
			if (!attachment.imageRef) {
				throw new Error('Image attachment has no image reference.');
			}
			return {
				...common,
				kind: AttachmentReferenceKind.Image,
				image: {
					path: attachment.imageRef.path,
					originalPath: attachment.imageRef.origPath,
					name: attachment.imageRef.name,
					exists: attachment.imageRef.exists,
					isDirectory: attachment.imageRef.isDir,
					size: attachment.imageRef.size,
					originalSize: attachment.imageRef.origSize,
					modifiedAt: attachment.imageRef.modTime,
					originalModifiedAt: attachment.imageRef.origModTime,
					mimeType: attachment.imageRef.mimeType,
					width: attachment.imageRef.width,
					height: attachment.imageRef.height,
					format: attachment.imageRef.format,
				},
			};
		}

		case AttachmentKind.url: {
			if (!attachment.urlRef) {
				throw new Error('URL attachment has no URL reference.');
			}
			return {
				...common,
				kind: AttachmentReferenceKind.URL,
				url: {
					url: attachment.urlRef.url,
					normalized: attachment.urlRef.normalized,
					original: attachment.urlRef.origNormalized,
				},
			};
		}

		case AttachmentKind.docIndex:
		case AttachmentKind.pr:
		case AttachmentKind.commit: {
			if (!attachment.genericRef) {
				throw new Error('Generic attachment has no generic reference.');
			}
			return {
				...common,
				kind: AttachmentReferenceKind.Generic,
				generic: {
					handle: attachment.genericRef.handle,
					originalHandle: attachment.genericRef.origHandle,
				},
			};
		}

		default:
			throw new Error(`Unsupported Session attachment kind: ${String(attachment.kind)}`);
	}
}

export function sessionAttachmentReferencesFromComposer(
	sourceAttachments: readonly Attachment[]
): AttachmentReference[] {
	return sourceAttachments.map(s => {
		return sessionAttachmentReferenceFromComposer(s);
	});
}

/**
 * Builds BaseSession command input from Composer-local source attachments and
 * immutable handles already owned by a durable message.
 *
 * Picker attachments are command-only source inputs. They are never placed in
 * `attachments`, which is reserved for immutable AttachmentHandle
 * values already captured by the backend.
 */
export function sessionUserInputFromComposer(args: {
	text?: string;
	sourceAttachments: Attachment[];
	existingAttachmentHandles?: AttachmentHandle[];
	appContext?: MCPAppContextUpdate[];
}): UserInput {
	const attachmentReferences = sessionAttachmentReferencesFromComposer(args.sourceAttachments);
	const attachments = cloneAttachmentHandles(args.existingAttachmentHandles);

	return {
		...(args.text === undefined ? {} : { text: args.text }),
		...(attachments.length > 0 ? { attachments } : {}),
		...(attachmentReferences.length > 0 ? { attachmentReferences } : {}),
		...(args.appContext?.length ? { appContext: structuredClone(args.appContext) } : {}),
	};
}

/**
 * Rebuilds a continuation command payload from durable continuation state and
 * newly selected Composer source attachments.
 *
 * Existing command-only attachment references are intentionally discarded.
 * Accepted continuation state contains only immutable attachment handles.
 */
export function continuationInputForTurn(args: {
	continuation: Continuation;
	text?: string;
	durableAttachments?: AttachmentHandle[];
	durableAppContext?: MCPAppContextUpdate[];
	sourceInput: UserInput;
	defaults: SessionConfiguration;
}): Continuation {
	const {
		attachmentReferences: _discardedAttachmentReferences,
		attachments: _discardedAttachments,
		appContext: _discardedAppContext,
		defaults: _discardedDefaults,
		text: _discardedText,
		...durableContinuation
	} = args.continuation;

	const attachments = cloneAttachmentHandles([
		...(args.durableAttachments ?? []),
		...(args.sourceInput.attachments ?? []),
	]);
	const appContext = [...(args.durableAppContext ?? []), ...(args.sourceInput.appContext ?? [])];

	return {
		...durableContinuation,
		...(args.text === undefined ? {} : { text: args.text }),
		...(attachments.length > 0 ? { attachments } : {}),
		...(args.sourceInput.attachmentReferences?.length
			? {
					attachmentReferences: structuredClone(args.sourceInput.attachmentReferences),
				}
			: {}),
		...(appContext.length > 0 ? { appContext: structuredClone(appContext) } : {}),
		defaults: structuredClone(args.defaults),
	};
}
