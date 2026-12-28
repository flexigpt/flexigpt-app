import type { SessionConfiguration } from '@/appsdk/sessions/spec/base';
import type { SessionID } from '@/appsdk/sessions/spec/base_core';
import type { UIConversation, UIConversationMessage } from '@/appsdk/sessions/spec/ui_conversation';
import type {
	WorkflowApplySessionPreferencesAndSubmitCommand,
	WorkflowExecutionID,
	WorkflowSessionPreparationFailure,
} from '@/appsdk/sessions/spec/workflow';
import { ensureMakeID, getUUIDv7 } from '@/appsdk/app/lib/uuid_utils';
import { RoleEnum } from '@/appsdk/models/spec/inference';
import { UIWorkflowSessionViewLifecycle } from '@/appsdk/sessions/spec/ui_workflow';

import type { SessionRuntimeStore } from '@/chats/workflowsession/session_event_store';
import { generateTitle } from '@/chats/lib/title_utils';
import { workflowSessionLabels } from '@/chats/workflowsession/conversation_labels';

export const MAX_TABS = 16;

export function initConversation(title = workflowSessionLabels.new): UIConversation {
	return {
		schemaVersion: 'v1',
		id: getUUIDv7(),
		title: generateTitle(title).title,
		createdAt: new Date().toISOString(),
		updatedAt: new Date().toISOString(),
		messages: [],
	};
}

interface PendingTabTitle {
	title: string;
	previousTitle: string;
}

type PendingChatSubmissionStage = 'sending' | 'preparing' | 'ambiguous';

export interface SubmissionRecoveryMetadata {
	sessionID: SessionID;
	commandID: string;
	createdAt: string;
}

export interface RetainedChatSubmissionAttempt extends SubmissionRecoveryMetadata {
	/** Content-bearing comparison key. Memory only. */
	draftIdentity: string;
	command: WorkflowApplySessionPreferencesAndSubmitCommand;
	acceptedConfiguration: SessionConfiguration;
	createdSession: boolean;
}

export interface PendingChatSubmission {
	id: string;
	text: string;
	createdAt: string;
	stage: PendingChatSubmissionStage;
	messageIDs?: string[];
	/**
	 * The user message replaced by an edit-and-resend submission. While this
	 * submission is pending, the stale branch must not remain visible.
	 */
	replacesMessageID?: string;
	/**
	 * Number of backend-authored messages that existed before the local
	 * presentation row was added. This is presentation-only correlation.
	 */
	authoritativeMessageCount: number;
	/**
	 * True when backend admission must publish a durable ConversationMessage.
	 * Workflow-data-only and workflow-attachment-only starts can legitimately
	 * omit this message while still creating a foreground execution.
	 */
	expectsDurableMessage?: boolean;
	/** Retained only for in-memory correlation and diagnostics. */
	commandID?: string;
	/** Accepted foreground execution expected to own this submission. */
	expectedExecutionID?: WorkflowExecutionID;
}

/**
 * Frontend-only presentation for the interval between Submit and the first
 * visible response material. This is intentionally omitted from tab
 * persistence and never enters a backend command.
 */
export interface PendingInitialResponse {
	/** Local optimistic user-row identity before backend admission. */
	localMessageID: string;
	/** Local presentation time, used only for the waiting indicator. */
	startedAt: string;
	phase: 'preparing' | 'waiting';
	commandID?: string;
	expectedExecutionID?: WorkflowExecutionID;
	messageIDs?: string[];
	modelName?: string;
	reasoningLabel?: string;
}

function normalizedPendingSubmissionText(value: string | undefined): string {
	return value?.trim() ?? '';
}

export function pendingChatSubmissionExpectsDurableMessage(submission: PendingChatSubmission | undefined): boolean {
	return submission?.expectsDurableMessage ?? Boolean(normalizedPendingSubmissionText(submission?.text));
}

/**
 * A local submission row is replaced only by a backend-authored user message.
 * The UI does not infer acceptance from a timer or from local execution state.
 */
function acknowledgedPendingChatSubmissionMessage(
	submission: PendingChatSubmission | undefined,
	messages: readonly UIConversationMessage[]
): UIConversationMessage | undefined {
	if (!submission) {
		return undefined;
	}

	if (submission.messageIDs?.length) {
		const messageIDs = new Set(submission.messageIDs);
		return messages.find(message => message.role === RoleEnum.User && messageIDs.has(message.id));
	}

	if (submission.stage !== 'preparing') {
		return undefined;
	}

	if (!pendingChatSubmissionExpectsDurableMessage(submission)) {
		return undefined;
	}

	const expectedText = normalizedPendingSubmissionText(submission.text);
	if (!expectedText) {
		return undefined;
	}

	const laterMessages = messages.slice(Math.max(0, submission.authoritativeMessageCount));

	return laterMessages.find(
		message => message.role === RoleEnum.User && normalizedPendingSubmissionText(message.uiContent) === expectedText
	);
}

export function pendingChatSubmissionIsAcknowledged(
	submission: PendingChatSubmission | undefined,
	messages: readonly UIConversationMessage[]
): boolean {
	return acknowledgedPendingChatSubmissionMessage(submission, messages) !== undefined;
}

export interface ChatTabState {
	tabId: string;
	conversation: UIConversation;

	sessionID?: SessionID;
	activeExecutionID?: WorkflowExecutionID;
	pendingExecutionID?: WorkflowExecutionID;
	/**
	 * Public event-reduced runtime state. This is presentation state only.
	 * It is never serialized into a backend command and is not a synthetic
	 * snapshot.
	 */
	runtimeStore?: SessionRuntimeStore;

	runtimeError?: string;
	runtimeNotice?: string;
	pendingSubmission?: PendingChatSubmission;
	/**
	 * Presentation-only request progress. It survives durable user-message
	 * acknowledgement until the first response output is visible.
	 */
	pendingInitialResponse?: PendingInitialResponse;
	/**
	 * Exact in-memory command retained after an ambiguous transport result.
	 * This is deliberately not persisted because it can contain text and
	 * attachment information.
	 */
	retainedSubmission?: RetainedChatSubmissionAttempt;
	/**
	 * Persisted command metadata only. It supports a narrow backend outcome
	 * query after reload without storing authored input in browser storage.
	 */
	submissionRecovery?: SubmissionRecoveryMetadata;
	/** Local timing anchors keyed by authoritative input-message ID. */
	responseStartedAtByMessageID?: Readonly<Record<string, string>>;
	preparationFailure?: WorkflowSessionPreparationFailure;
	sessionLifecycle: UIWorkflowSessionViewLifecycle;

	isLoaded: boolean;
	isBusy: boolean;
	isHydrating: boolean;
	composerConfigurationRestored: boolean;
	composerConfigurationVersion?: number;

	isPersisted: boolean;
	manualTitleLocked: boolean;
	pendingTitle?: PendingTabTitle;

	editingMessageId: string | null;
}

interface NormalizedTabsResult {
	tabs: ChatTabState[];
	removedTabIds: string[];
	addedScratchTabId: string | null;
}

// Titles are user content. Preserve Unicode and punctuation.
export const sanitizeConversationTitle = (raw: string): string =>
	raw
		.replaceAll(/[\u0000-\u001F\u007F]/g, ' ')
		.trim()
		.slice(0, 64);

export function isScratchTab(tab: ChatTabState): boolean {
	return (
		!tab.sessionID &&
		!tab.isPersisted &&
		!tab.isBusy &&
		!tab.isHydrating &&
		!tab.pendingSubmission &&
		tab.conversation.messages.length === 0
	);
}

export function createEmptyTab(tabId: string = ensureMakeID()): ChatTabState {
	return {
		tabId,
		conversation: initConversation(),
		isLoaded: true,
		sessionLifecycle: UIWorkflowSessionViewLifecycle.Draft,
		isBusy: false,
		isHydrating: false,
		composerConfigurationRestored: true,
		isPersisted: false,
		manualTitleLocked: false,
		editingMessageId: null,
	};
}

export function toTimestampMap(source?: Record<string, number>): Map<string, number> {
	const map = new Map<string, number>();
	if (!source) {
		return map;
	}

	for (const [tabId, ts] of Object.entries(source)) {
		if (typeof ts === 'number') {
			map.set(tabId, ts);
		}
	}

	return map;
}

function pickLRUEvictionCandidateFromMap(
	current: ChatTabState[],
	activeId: string,
	lastActivatedAt: Map<string, number>
): ChatTabState | null {
	if (current.length < MAX_TABS) {
		return null;
	}

	const base = current.filter(tab => tab.tabId !== activeId && !isScratchTab(tab));
	const nonBusy = base.filter(tab => !tab.isBusy);
	const candidates = nonBusy.length > 0 ? nonBusy : base;

	if (candidates.length === 0) {
		return null;
	}

	const ts = (id: string) => lastActivatedAt.get(id) ?? 0;
	return candidates.reduce((lru, tab) => (ts(tab.tabId) < ts(lru.tabId) ? tab : lru), candidates[0]);
}

export function normalizeTabsForInvariants(
	current: ChatTabState[],
	activeId: string,
	lastActivatedAt: Map<string, number>
): NormalizedTabsResult {
	let next = [...current];
	const removedTabIds = new Set<string>();
	let addedScratchTabId: string | null = null;

	const scratchTabs = next.filter(t => isScratchTab(t));
	const selected = next.find(tab => tab.tabId === activeId) ?? null;
	const keepScratch =
		scratchTabs.length === 0 ? null : selected && isScratchTab(selected) ? selected : scratchTabs.at(-1);

	if (keepScratch) {
		for (const tab of scratchTabs) {
			if (tab.tabId !== keepScratch.tabId) {
				removedTabIds.add(tab.tabId);
			}
		}

		if (removedTabIds.size > 0) {
			next = next.filter(tab => !removedTabIds.has(tab.tabId));
		}

		const keepIdx = next.findIndex(tab => tab.tabId === keepScratch.tabId);
		if (keepIdx !== -1 && keepIdx !== next.length - 1) {
			next = [...next.slice(0, keepIdx), ...next.slice(keepIdx + 1), keepScratch];
		}
	} else {
		while (next.length >= MAX_TABS) {
			const victim = pickLRUEvictionCandidateFromMap(next, activeId, lastActivatedAt);
			if (!victim) {
				break;
			}

			removedTabIds.add(victim.tabId);
			next = next.filter(tab => tab.tabId !== victim.tabId);
		}

		const scratch = createEmptyTab();
		addedScratchTabId = scratch.tabId;
		next = [...next, scratch];
	}

	while (next.length > MAX_TABS) {
		const victim = pickLRUEvictionCandidateFromMap(next, activeId, lastActivatedAt);
		if (!victim) {
			break;
		}

		removedTabIds.add(victim.tabId);
		next = next.filter(tab => tab.tabId !== victim.tabId);
	}

	if (next.length === 0) {
		const scratch = createEmptyTab();
		addedScratchTabId = scratch.tabId;
		next = [scratch];
	}

	return {
		tabs: next,
		removedTabIds: [...removedTabIds],
		addedScratchTabId,
	};
}
