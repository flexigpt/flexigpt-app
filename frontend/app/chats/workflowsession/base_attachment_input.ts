import type { Attachment } from '@/spec/attachment';
import type {
	SessionAttachmentHandle,
	SessionConfiguration,
	SessionContinuation,
	SessionUserInput,
} from '@/spec/session';
import type { MCPAppContextUpdate } from '@/spec/session_mcp';
import { sessionAttachmentReferenceFromAttachment } from '@/spec/session';

function attachmentHandleKey(handle: SessionAttachmentHandle): string {
	return `${handle.snapshotID}:${handle.attachmentID}`;
}

function cloneAttachmentHandles(handles: SessionAttachmentHandle[] | undefined): SessionAttachmentHandle[] {
	const seen = new Set<string>();
	const output: SessionAttachmentHandle[] = [];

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

/**
 * Builds BaseSession command input from Composer-local source attachments and
 * immutable handles already owned by a durable message.
 *
 * Picker attachments are command-only source inputs. They are never placed in
 * `attachments`, which is reserved for immutable SessionAttachmentHandle
 * values already captured by the backend.
 */
export function sessionUserInputFromComposer(args: {
	text?: string;
	sourceAttachments: Attachment[];
	existingAttachmentHandles?: SessionAttachmentHandle[];
	appContext?: MCPAppContextUpdate[];
}): SessionUserInput {
	const attachmentReferences = args.sourceAttachments.map(sessionAttachmentReferenceFromAttachment);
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
	continuation: SessionContinuation;
	text?: string;
	durableAttachments?: SessionAttachmentHandle[];
	durableAppContext?: MCPAppContextUpdate[];
	sourceInput: SessionUserInput;
	defaults: SessionConfiguration;
}): SessionContinuation {
	const {
		attachmentReferences: _discardedAttachmentReferences,
		attachments: _discardedAttachments,
		appContext: _discardedAppContext,
		defaults: _discardedDefaults,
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
