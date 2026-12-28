import type { ChatTabState, SubmissionRecoveryMetadata } from '@/chats/tabs/tabs_model';

export interface PersistedChatTabData {
	sessionID?: string;
	submissionRecovery?: SubmissionRecoveryMetadata;
}

function decodeRecovery(sessionID: string, value: unknown): SubmissionRecoveryMetadata | undefined {
	if (
		!value ||
		typeof value !== 'object' ||
		Array.isArray(value) ||
		!('sessionID' in value) ||
		value.sessionID !== sessionID ||
		!('commandID' in value) ||
		typeof value.commandID !== 'string' ||
		!value.commandID.trim() ||
		!('createdAt' in value) ||
		typeof value.createdAt !== 'string' ||
		!value.createdAt.trim()
	) {
		return undefined;
	}

	// Reconstruct the allowlisted fields. Never spread the original object.
	return {
		sessionID,
		commandID: value.commandID,
		createdAt: value.createdAt,
	};
}

/**
 * Deliberately excludes conversation contents, retained commands,
 * draft identities, presentation state and runtime stores.
 */
export function encodeChatTabData(tab: ChatTabState): PersistedChatTabData {
	const sessionID = tab.isPersisted || tab.submissionRecovery ? tab.sessionID : undefined;

	if (!sessionID?.trim()) {
		return {};
	}

	const recovery = decodeRecovery(sessionID, tab.submissionRecovery);

	return {
		sessionID,
		...(recovery ? { submissionRecovery: recovery } : {}),
	};
}

/**
 * Stored data is untrusted, including data written by older UI versions.
 */
export function decodeChatTabData(data: Readonly<Record<string, unknown>>): PersistedChatTabData | null {
	if (data.sessionID === undefined) {
		return {};
	}

	if (typeof data.sessionID !== 'string' || !data.sessionID.trim()) {
		return null;
	}

	const sessionID = data.sessionID;
	const recovery = decodeRecovery(sessionID, data.submissionRecovery);

	return {
		sessionID,
		...(recovery ? { submissionRecovery: recovery } : {}),
	};
}
