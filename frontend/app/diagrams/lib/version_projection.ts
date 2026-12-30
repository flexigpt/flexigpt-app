import { RoleEnum, Status } from '@/appsdk/models/spec/inference';

import { SessionMessageRole } from '@/appsdk/sessions/spec/base';
import type { SessionRuntimeStore } from '@/appsdk/sessions/lib/session_runtime_store';

import type { DiagramFormat, DiagramHistory, DiagramVersion, InvalidDiagramCandidate } from '@/diagrams/spec';
import { renderDiagram } from '@/diagrams/adapters/registry';
import { parseDiagramReply } from '@/diagrams/lib/protocol';
import { diagramRenderFailure } from '@/diagrams/lib/selection';
import { DIAGRAM_SESSION_OWNER, isDiagramFormat } from '@/diagrams/spec';

interface VersionCandidate {
	id: string;
	text: string;
	createdAt: string;
	executionID?: string;
	expectedFormat?: DiagramFormat;
}

interface CachedValidation {
	text: string;
	expectedFormat?: DiagramFormat;
	version?: DiagramVersion;
	invalid?: InvalidDiagramCandidate;
	protocolError?: string;
}

export type VersionValidationCache = Map<string, CachedValidation>;

const COMPLETED_WIRE_STATUS: string = Status.Completed;

function expectedOutputFormat(text: string): DiagramFormat | undefined {
	const value = /<output_format>([a-z0-9]+)<\/output_format>/.exec(text)?.[1];

	return isDiagramFormat(value) ? value : undefined;
}

function durableCandidates(store: SessionRuntimeStore): VersionCandidate[] {
	const view = store.getSnapshot();

	if (!view.hydrated || view.owner !== DIAGRAM_SESSION_OWNER) {
		return [];
	}

	const requestedFormats = new Map<string, DiagramFormat>();
	const candidates: VersionCandidate[] = [];

	for (const message of view.conversation.messages) {
		const raw = store.getRawConversationMessage(message.id);

		if (!raw) {
			continue;
		}

		const executionID = store.getExecutionIDForMessage(message.id);

		if (raw.role === SessionMessageRole.User) {
			const format = expectedOutputFormat(raw.text ?? '');

			if (executionID && format) {
				requestedFormats.set(executionID, format);
			}

			continue;
		}

		if (
			raw.role !== SessionMessageRole.Assistant ||
			message.role !== RoleEnum.Assistant ||
			message.status !== Status.Completed ||
			(raw.status !== undefined && raw.status !== COMPLETED_WIRE_STATUS) ||
			raw.error ||
			message.error ||
			store.isResponseBusyForMessage(message.id) ||
			!raw.text?.trim()
		) {
			continue;
		}

		candidates.push({
			id: raw.id,
			text: raw.text,
			createdAt: raw.createdAt,
			executionID,
			expectedFormat: executionID ? requestedFormats.get(executionID) : undefined,
		});
	}

	return candidates;
}

/**
 * Validate each completed assistant source once per tab lifecycle.
 *
 * The cache is not durable state. Reopening the Session reconstructs
 * versions from authoritative conversation messages.
 */
export async function projectDiagramHistory(
	store: SessionRuntimeStore,
	cache: VersionValidationCache,
	signal: AbortSignal
): Promise<DiagramHistory> {
	const candidates = durableCandidates(store);
	const live = new Set(candidates.map(candidate => candidate.id));

	for (const key of cache.keys()) {
		if (!live.has(key)) {
			cache.delete(key);
		}
	}

	const versions: DiagramVersion[] = [];

	let invalid: InvalidDiagramCandidate | undefined;
	let protocolError: string | undefined;

	for (const candidate of candidates) {
		signal.throwIfAborted();

		let cached = cache.get(candidate.id);

		if (!cached || cached.text !== candidate.text || cached.expectedFormat !== candidate.expectedFormat) {
			cached = {
				text: candidate.text,
				expectedFormat: candidate.expectedFormat,
			};

			try {
				const reply = parseDiagramReply(candidate.text, candidate.expectedFormat);

				try {
					await renderDiagram(reply, 'light');

					signal.throwIfAborted();

					cached.version = {
						id: candidate.id,
						createdAt: candidate.createdAt,
						executionID: candidate.executionID,
						...reply,
					};
				} catch (cause) {
					signal.throwIfAborted();

					cached.invalid = {
						id: candidate.id,
						...reply,
						error: diagramRenderFailure(cause),
					};
				}
			} catch (cause) {
				signal.throwIfAborted();

				cached.protocolError = diagramRenderFailure(cause).message;
			}

			cache.set(candidate.id, cached);
		}

		if (cached.version) {
			versions.push(cached.version);
			invalid = undefined;
			protocolError = undefined;
		} else {
			invalid = cached.invalid;
			protocolError = cached.protocolError;
		}
	}

	return {
		versions,
		invalid,
		protocolError,
		lastAssistantID: candidates.at(-1)?.id,
	};
}
