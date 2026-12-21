import type { ComponentProps, ReactNode, Ref } from 'react';
import {
	forwardRef,
	memo,
	startTransition,
	useCallback,
	useDeferredValue,
	useEffect,
	useImperativeHandle,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from 'react';
import { FiChevronDown, FiChevronUp, FiClock, FiEdit, FiMinimize2 } from 'react-icons/fi';

import type { ShortcutConfig } from '@/lib/keyboard_shortcuts';
import { jsonPointerValue } from '@/lib/jsonschema_utils';

import { ButtonScrollToBottom, ButtonScrollToTop } from '@/components/button_scroll_top_bottom';
import { DeleteConfirmationModal } from '@/components/delete_confirmation_modal';
import { DownloadButton } from '@/components/download_button';
import { HoverTip } from '@/components/hover_tip';
import { ModalConfirmDialog } from '@/components/modal/modal_confirm_dialog';

import type { Attachment } from '@/appsdk/contexts/attachment';
import type { ModelOperation, SessionConfiguration, Turn } from '@/appsdk/sessions/base';
import type { UIConversationMessage } from '@/appsdk/sessions/ui_conversation';
import type {
	UnifiedSessionSnapshot,
	WorkflowEntryDescription,
	WorkflowExecution,
	WorkflowSessionCommandReceipt,
	WorkflowTriggerRegistrationState,
} from '@/appsdk/sessions/workflow';
import type { WorkflowDestinationOverride, WorkflowSelectionRequest } from '@/appsdk/sessions/workflow_base';
import type { UIToolCall } from '@/appsdk/tools/ui_tool';
import type { ComposerBoxHandle } from '@/chats/composer/composer_box';
import type { WorkflowTimelineItem } from '@/chats/conversation/conversation_timeline';
import type { ChatWorkflowStarter } from '@/chats/conversation/starter_intent';
import type {
	WorkflowSessionReviewAction,
	WorkflowSessionReviewItem,
} from '@/chats/conversation/workflow_review_types';
import type { MCPAppUIMessageEventDetail } from '@/chats/mcpapps/mcp_app_events';
import type { AssistantResponseTiming } from '@/chats/messages/message_footer';
import type { MessageStreamingContext } from '@/chats/messages/message_streaming_status';
import type { ChatTabState, PendingChatSubmission } from '@/chats/tabs/tabs_model';
import type { WorkflowSessionCommandRetry } from '@/chats/workflowsession/command_dispatch';
import type { ManualActionPlan } from '@/chats/workflowsession/manual_action_plan';
import type { WorkflowManualWorkItem } from '@/chats/workflowsession/workflow_lifecycle';
import { workflowSessionAppAPI } from '@/appsdk/app/appapi';
import { MCPExecutionMode } from '@/appsdk/mcps/mcp';
import { RoleEnum, Status } from '@/appsdk/models/inference';
import { ModelDefaultField } from '@/appsdk/models/model';
import { SessionAutomationHoldScope, SessionOperationState } from '@/appsdk/sessions/base';
import { UIWorkflowSessionViewLifecycle } from '@/appsdk/sessions/ui_workflow';
import {
	WorkflowActionKind,
	WorkflowCompensationState,
	WorkflowConversationPublicationState,
	WorkflowExecutionChildLifetime,
} from '@/appsdk/sessions/workflow';
import { WorkflowOptionAvailability, workflowSelectionKey } from '@/appsdk/sessions/workflow_base';
import { UIToolCallStatus, UIToolOutputKind } from '@/appsdk/tools/ui_tool';
import { useInputRegistry } from '@/chats/composer/use_composer_registry';
import { ConversationDetailsMenu } from '@/chats/conversation/conversation_details_menu';
import { TabInputPane } from '@/chats/conversation/conversation_input_host';
import {
	projectBaseConversationTimeline,
	projectWorkflowSessionTimeline,
	workflowExecutionIDForMessage,
	WorkflowTimelineActivityOrigin,
} from '@/chats/conversation/conversation_timeline';
import { useAttachmentsDropTarget } from '@/chats/conversation/use_attachments_drop_target';
import { useScrollRestore } from '@/chats/conversation/use_conversation_scroll';
import { WorkflowExecutionDetailsModal } from '@/chats/conversation/workflow_execution_details';
import { WorkflowHistoricalSettingsComparisonModal } from '@/chats/conversation/workflow_historical_settings_comparison';
import { WorkflowActivityCard } from '@/chats/conversation/workflow_milestone';
import { WorkflowSessionReviewModal } from '@/chats/conversation/workflow_review';
import { WorkflowSessionReviewOwner } from '@/chats/conversation/workflow_review_types';
import { collectWorkflowSessionReviewItems } from '@/chats/conversation/workflow_review_utils';
import {
	ConversationActionButton,
	conversationActionButtonClasses,
	conversationUtilityActionButtonClasses,
	WorkflowRuntimeControls,
} from '@/chats/conversation/workflow_runtime_controls';
import { WorkflowTriggersModal } from '@/chats/conversation/workflow_triggers_modal';
import { WorkflowTurnActivity } from '@/chats/conversation/workflow_turn_activity';
import { MCP_APP_UI_MESSAGE_EVENT } from '@/chats/mcpapps/mcp_app_events';
import { ChatMessage } from '@/chats/messages/message';
import { messageWorkflowActivityFromExecution } from '@/chats/messages/message_workflow_activity';
import { pendingChatSubmissionIsAcknowledged } from '@/chats/tabs/tabs_model';
import {
	cacheRetainedWorkflowSessionOperation,
	cacheWorkflowSessionCommandRetry,
	executeWorkflowSessionCommandRetry,
	findWorkflowSessionCommandRetry,
	removeWorkflowSessionCommandRetry,
	WorkflowSessionCommandRetryKind,
} from '@/chats/workflowsession/command_dispatch';
import {
	formatWorkflowCanonicalValue,
	workflowSessionActionFailureMessage,
	workflowSessionLabels,
} from '@/chats/workflowsession/conversation_labels';
import { projectSessionTurnToolActivity, sessionTurnIsActive } from '@/chats/workflowsession/conversation_projection';
import {
	approvalResolutionWasAccepted,
	approveOnceReviewAction,
	createManualActionPlan,
	getManualApprovalItems,
} from '@/chats/workflowsession/manual_action_plan';
import { getSessionTurnComposerState } from '@/chats/workflowsession/response_composer_state';
import { selectedSessionTurn } from '@/chats/workflowsession/session_commands';
import { sessionToolCallActions } from '@/chats/workflowsession/tool_actions';
import { useSendMessage } from '@/chats/workflowsession/use_session_submission';
import {
	requireAcceptedWorkflowSessionCommand,
	workflowCommandMeta,
	workflowExecutionCommandMeta,
	workflowSessionBaseCommandMeta,
	WorkflowSessionCommandError,
	workflowSessionCommandMeta,
} from '@/chats/workflowsession/workflow_commands';
import {
	manualWorkflowWorkItems,
	workflowExecutionIsActive,
	workflowManualWorkItemKey,
	WorkflowManualWorkItemScope,
	workflowSessionClosingMessage,
	workflowSessionIsClosing,
	workItemLabel,
} from '@/chats/workflowsession/workflow_lifecycle';

const EMPTY_MESSAGES: UIConversationMessage[] = [];
const EMPTY_DIFF_CANDIDATE_PATHS = new Map<string, string[]>();
const EMPTY_TOOL_CALLS: UIToolCall[] = [];
const EMPTY_STRING_SET: ReadonlySet<string> = new Set();
const MAX_DIFF_CANDIDATE_PATHS = 1024;
const RICH_RENDER_DEFER_MESSAGE_COUNT = 4;
const RICH_RENDER_DEFER_TEXT_LENGTH = 4_000;
const RICH_RENDER_BATCH_SIZE = 1;
const RICH_RENDER_IDLE_TIMEOUT_MS = 250;
const FLOATING_COMPOSER_SCROLL_CLEARANCE = 24;
const MANUAL_ACTION_READY_RETRY_COUNT = 8;
const MANUAL_ACTION_READY_RETRY_DELAY_MS = 75;

function pendingSubmissionMessage(submission: PendingChatSubmission): UIConversationMessage {
	return {
		id: submission.id,
		createdAt: submission.createdAt,
		role: RoleEnum.User,
		status: Status.InProgress,
		uiContent: submission.text,
	};
}

function waitForManualActionReadiness(): Promise<void> {
	return new Promise(resolve => {
		window.setTimeout(resolve, MANUAL_ACTION_READY_RETRY_DELAY_MS);
	});
}

function pendingSubmissionStatusLabel(submission: PendingChatSubmission): string {
	return submission.stage === 'preparing' ? 'Waiting for response' : 'Sending message';
}

function workflowTriggerAvailabilityKey(
	snapshot: UnifiedSessionSnapshot | undefined,
	sessionID: string | undefined
): string {
	if (!snapshot || !sessionID) {
		return '';
	}

	return JSON.stringify([sessionID, snapshot.selection?.workflow]);
}

const DIFF_MARKDOWN_SIGNAL_PATTERN =
	/```(?:diff|patch|udiff)\b|^diff --git\s|^Index:\s+|^@@|^\*\*\*\s+(?:Begin Patch|(?:Add|Update|Delete)\s+File:)\s*$|^---\s+.+\n\+\+\+\s+/im;

function textContainsDiffPayload(text: string | undefined): boolean {
	return !!text && DIFF_MARKDOWN_SIGNAL_PATTERN.test(text);
}

const ABSOLUTE_PATH_PATTERN = /(?:[A-Za-z]:[\\/][^\s"'`<>|]+|\\\\[^\s"'`<>|]+|\/[^\s"'`<>|]+)/g;
const PATH_LIKE_KEY_PATTERN =
	/(?:^|[_-])(path|paths|file|files|dir|dirs|directory|directories|root|workspace)(?:$|[_-])/i;
const EMBEDDED_POSIX_PATH_PREFIX_PATTERN = /[A-Za-z0-9_%+.-]/;

interface CandidatePathSource {
	path: string;
	isDirectory?: boolean;
}

function cleanCandidatePathToken(value: string): string {
	return value
		.trim()
		.replace(/^[`"'<({[]+/, '')
		.replaceAll(/[`"'>)}\].,;:!?]+$/g, '');
}

function looksLikeRegexLiteral(value: string): boolean {
	const raw = value.trim();
	if (!raw.startsWith('/') || raw.length < 2) {
		return false;
	}

	const finalSlash = raw.lastIndexOf('/');
	if (finalSlash <= 0) {
		return false;
	}

	const pattern = raw.slice(1, finalSlash);
	const flags = raw.slice(finalSlash + 1);
	if (!/^[dgimsuvy]*$/.test(flags)) {
		return false;
	}
	if (flags.length > 0) {
		return true;
	}

	return (
		/\\(?:[AbBdDsSwWZz]|[0-9])/.test(pattern) ||
		/\(\?:|\(\?=|\(\?!|\[\^/.test(pattern) ||
		/[()[\]{}*+?|^$]/.test(pattern)
	);
}

function normalizeCandidatePathKey(path: string): string {
	return path.trim().replaceAll('\\', '/').replaceAll(/\/+/g, '/');
}

function isAbsoluteCandidatePath(path: string): boolean {
	const normalized = path.trim();
	return normalized.startsWith('/') || /^[A-Za-z]:[\\/]/.test(normalized) || normalized.startsWith('\\\\');
}

function looksLikeDirectoryPath(path: string): boolean {
	const trimmed = path.trim();
	return trimmed.endsWith('/') || trimmed.endsWith('\\');
}

function resolveActiveTab(tabs: ChatTabState[], selectedTabId: string): ChatTabState | undefined {
	return tabs.find(tab => tab.tabId === selectedTabId) ?? tabs[0];
}

function turnHasGeneratingModelOperation(turn: Turn | undefined): boolean {
	if (!turn?.activeModelOperationID) {
		return false;
	}

	const operation = turn.modelOperations?.find(candidate => candidate.id === turn.activeModelOperationID);

	return (
		operation?.state === SessionOperationState.Queued ||
		operation?.state === SessionOperationState.Preparing ||
		operation?.state === SessionOperationState.Running
	);
}

function turnHasAutomaticToolDefaults(turn: Turn | undefined): boolean {
	return (
		turn?.modelOperations?.some(operation => {
			const defaults = operation.defaults;
			const hasAutomaticTool = defaults.tools?.some(override => override.value?.autoExecute === true) ?? false;
			const hasAutomaticMCPTool =
				defaults.mcp?.some(override => {
					return override.value?.selectedTools?.some(tool => tool.executionMode === MCPExecutionMode.Auto) ?? false;
				}) ?? false;

			return hasAutomaticTool || hasAutomaticMCPTool;
		}) ?? false
	);
}

function sessionActionErrorMessage(error: unknown): string {
	if (error instanceof Error && error.message.trim()) {
		return error.message;
	}

	return workflowSessionActionFailureMessage();
}

function areConversationAreaPropsEqual(prev: ConversationAreaProps, next: ConversationAreaProps): boolean {
	if (prev.tabsRef !== next.tabsRef || prev.mountedInputTabIds !== next.mountedInputTabIds) {
		return false;
	}
	if (prev.selectedTabId !== next.selectedTabId) {
		return false;
	}
	if (prev.shortcutConfig !== next.shortcutConfig) {
		return false;
	}
	if (prev.initialScrollTopByTab !== next.initialScrollTopByTab) {
		return false;
	}
	if (prev.updateTab !== next.updateTab) {
		return false;
	}

	if (prev.openSessionForMCPAppMessage !== next.openSessionForMCPAppMessage) {
		return false;
	}

	if (prev.getConversationForExport !== next.getConversationForExport) {
		return false;
	}

	if (resolveActiveTab(prev.tabs, prev.selectedTabId) !== resolveActiveTab(next.tabs, next.selectedTabId)) {
		return false;
	}

	// Background streams update their own tab snapshots continuously. The
	// conversation area renders only the selected tab and mounted composers,
	// so unrelated tabs must not rerender the active timeline.
	const renderedTabIDs = new Set([
		prev.selectedTabId,
		next.selectedTabId,
		...prev.mountedInputTabIds,
		...next.mountedInputTabIds,
	]);

	for (const tabID of renderedTabIDs) {
		const previousTab = prev.tabs.find(tab => tab.tabId === tabID);
		const nextTab = next.tabs.find(tab => tab.tabId === tabID);

		if (previousTab !== nextTab) {
			return false;
		}
	}

	return true;
}

function stripTrailingCandidateSlashes(path: string): string {
	const normalized = path.trim().replaceAll('\\', '/').replaceAll(/\/+/g, '/');
	if (normalized === '/') {
		return normalized;
	}
	return normalized.replaceAll(/\/+$/g, '');
}

function dirnameCandidatePath(path: string): string {
	const normalized = stripTrailingCandidateSlashes(path);
	const index = normalized.lastIndexOf('/');

	if (index < 0) {
		return '';
	}
	if (index === 0) {
		return '/';
	}
	return normalized.slice(0, index);
}

function formatDirectoryCandidate(path: string): string {
	const normalized = stripTrailingCandidateSlashes(path);
	if (!normalized || normalized.endsWith('/')) {
		return normalized;
	}
	return `${normalized}/`;
}

function pushUniqueCandidatePath(out: string[], seen: Set<string>, path: string): boolean {
	if (out.length >= MAX_DIFF_CANDIDATE_PATHS) {
		return false;
	}

	const cleaned = cleanCandidatePathToken(path);
	if (!cleaned) {
		return false;
	}

	const key = normalizeCandidatePathKey(cleaned);
	if (!key || seen.has(key)) {
		return false;
	}

	seen.add(key);
	out.push(cleaned);
	return true;
}

function appendCandidatePathSource(cumulative: string[], seen: Set<string>, source: CandidatePathSource): string[] {
	const cleaned = cleanCandidatePathToken(source.path);
	if (!cleaned || !isAbsoluteCandidatePath(cleaned) || looksLikeRegexLiteral(cleaned)) {
		return cumulative;
	}

	let next = cumulative;
	const push = (path: string) => {
		const key = normalizeCandidatePathKey(cleanCandidatePathToken(path));
		if (!key || seen.has(key) || next.length >= MAX_DIFF_CANDIDATE_PATHS) {
			return false;
		}
		if (next === cumulative) {
			next = [...cumulative];
		}
		return pushUniqueCandidatePath(next, seen, path);
	};

	const isDirectory = source.isDirectory === true || looksLikeDirectoryPath(cleaned);
	if (isDirectory) {
		push(formatDirectoryCandidate(cleaned));
		return next;
	}

	push(cleaned);

	// The containing directory is grounded by the supplied file path. Do not
	// turn every ancestor, including the filesystem root, into a workspace hint.
	const parent = dirnameCandidatePath(cleaned);
	if (parent && isAbsoluteCandidatePath(parent)) {
		push(formatDirectoryCandidate(parent));
	}

	return next;
}

function getAttachmentCandidatePathSources(attachment: Attachment): CandidatePathSource[] {
	const out: CandidatePathSource[] = [];

	if (attachment.fileRef) {
		const path = attachment.fileRef.origPath || attachment.fileRef.path;
		if (path) {
			out.push({ path, isDirectory: attachment.fileRef.isDir });
		}
	}

	if (attachment.imageRef) {
		const path = attachment.imageRef.origPath || attachment.imageRef.path;
		if (path) {
			out.push({ path, isDirectory: attachment.imageRef.isDir });
		}
	}

	if (attachment.contentBlock?.filePath) {
		out.push({ path: attachment.contentBlock.filePath });
	}

	return out;
}

function extractPathMentionsFromText(text: string | undefined): string[] {
	if (!text || textContainsDiffPayload(text)) {
		return [];
	}

	// A patch's file headers are identifiers, not trusted local filesystem
	// evidence. In particular, do not let appendCandidatePathSource derive
	// parent directories from the patch body itself.
	const out: string[] = [];

	for (const match of text.matchAll(ABSOLUTE_PATH_PATTERN)) {
		const raw = match[0] ?? '';
		const index = match.index ?? 0;
		const previous = index > 0 ? text[index - 1] : '';

		// Avoid URLs and absolute-looking suffixes inside tokens such as
		// `10/foo`, `+10/foo`, and `%q/foo`.
		if (
			previous === ':' ||
			previous === '/' ||
			previous === '\\' ||
			(raw.startsWith('/') && EMBEDDED_POSIX_PATH_PREFIX_PATTERN.test(previous))
		) {
			continue;
		}

		const cleaned = cleanCandidatePathToken(raw);
		if (cleaned && isAbsoluteCandidatePath(cleaned) && !looksLikeRegexLiteral(cleaned)) {
			out.push(cleaned);
		}
	}

	return out;
}

function valueLooksPathLike(value: string): boolean {
	const cleaned = cleanCandidatePathToken(value);
	if (!cleaned || textContainsDiffPayload(value) || looksLikeRegexLiteral(cleaned)) {
		return false;
	}

	return isAbsoluteCandidatePath(cleaned);
}

function collectPathLikeStringsFromJSON(value: unknown, out: string[], keyHint = '', depth = 0) {
	if (depth > 8 || value === null || value === undefined) {
		return;
	}

	if (typeof value === 'string') {
		if (textContainsDiffPayload(value)) {
			return;
		}

		if (PATH_LIKE_KEY_PATTERN.test(keyHint) && valueLooksPathLike(value)) {
			out.push(value);
		}
		return;
	}

	if (Array.isArray(value)) {
		for (const item of value) {
			collectPathLikeStringsFromJSON(item, out, keyHint, depth + 1);
		}
		return;
	}

	if (typeof value === 'object') {
		for (const [key, item] of Object.entries(value)) {
			collectPathLikeStringsFromJSON(item, out, key, depth + 1);
		}
	}
}

function extractPathMentionsFromStructuredText(text: string | undefined): string[] {
	if (!text) {
		return [];
	}

	try {
		const parsed = JSON.parse(text) as unknown;
		const out: string[] = [];
		const jsonStrings: string[] = [];
		collectPathLikeStringsFromJSON(parsed, jsonStrings);

		for (const value of jsonStrings) {
			if (valueLooksPathLike(value)) {
				out.push(cleanCandidatePathToken(value));
			}
			out.push(...extractPathMentionsFromText(value));
		}

		return out;
	} catch {
		// Tool arguments are usually JSON, but may also be plain text.
		return extractPathMentionsFromText(text);
	}
}

function isPathEvidenceRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function attachmentReferencePathSources(value: unknown): CandidatePathSource[] {
	const records: Record<string, unknown>[] = [];
	const seen = new Set<object>();

	const appendRecord = (candidate: unknown) => {
		if (!isPathEvidenceRecord(candidate) || seen.has(candidate)) {
			return;
		}

		seen.add(candidate);
		records.push(candidate);
	};

	appendRecord(value);
	if (isPathEvidenceRecord(value)) {
		appendRecord(value.message);
		appendRecord(value.input);
		if (isPathEvidenceRecord(value.input)) {
			appendRecord(value.input.message);
		}
	}

	const sources: CandidatePathSource[] = [];

	for (const record of records) {
		const references = record.attachmentReferences;
		if (!Array.isArray(references)) {
			continue;
		}

		for (const reference of references) {
			if (!isPathEvidenceRecord(reference)) {
				continue;
			}

			const local =
				reference.kind === 'file' ? reference.file : reference.kind === 'image' ? reference.image : undefined;

			if (!isPathEvidenceRecord(local)) {
				continue;
			}

			const path =
				typeof local.originalPath === 'string' ? local.originalPath : typeof local.path === 'string' ? local.path : '';

			if (!path) {
				continue;
			}

			sources.push({
				path,
				isDirectory: local.isDirectory === true,
			});
		}
	}

	return sources;
}

interface CachedMessageCandidatePathSources {
	uiContent: UIConversationMessage['uiContent'];
	attachments: UIConversationMessage['attachments'];
	uiToolCalls: UIConversationMessage['uiToolCalls'];
	uiToolOutputs: UIConversationMessage['uiToolOutputs'];
	inputs: unknown;
	sources: CandidatePathSource[];
}

interface DiffCandidatePathBuild {
	messages: UIConversationMessage[];
	paths: Map<string, string[]>;
}

const MESSAGE_CANDIDATE_PATH_SOURCE_CACHE = new WeakMap<UIConversationMessage, CachedMessageCandidatePathSources>();

function getMessageCandidatePathSources(message: UIConversationMessage): CandidatePathSource[] {
	const cached = MESSAGE_CANDIDATE_PATH_SOURCE_CACHE.get(message);
	const inputs = (message as { inputs?: unknown }).inputs;
	if (
		cached &&
		cached.uiContent === message.uiContent &&
		cached.attachments === message.attachments &&
		cached.uiToolCalls === message.uiToolCalls &&
		cached.uiToolOutputs === message.uiToolOutputs &&
		cached.inputs === inputs
	) {
		return cached.sources;
	}

	const out: CandidatePathSource[] = [];

	for (const attachment of message.attachments ?? []) {
		out.push(...getAttachmentCandidatePathSources(attachment));
	}

	if (Array.isArray(inputs)) {
		for (const input of inputs) {
			out.push(...attachmentReferencePathSources(input));
		}
	}

	// User-authored absolute paths are explicit evidence. Assistant prose is
	// not filesystem evidence and must not seed later diff target inference.
	if (message.role === RoleEnum.User) {
		for (const path of extractPathMentionsFromText(message.uiContent)) {
			out.push({ path });
		}
	}

	for (const call of message.uiToolCalls ?? []) {
		for (const path of extractPathMentionsFromStructuredText(call.arguments)) {
			out.push({ path });
		}
	}

	for (const output of message.uiToolOutputs ?? []) {
		for (const path of extractPathMentionsFromStructuredText(output.arguments)) {
			out.push({ path });
		}

		for (const item of output.toolOutputs ?? []) {
			if (item.kind === UIToolOutputKind.File && item.fileItem?.fileName) {
				out.push({ path: item.fileItem.fileName });
			}
		}
	}

	MESSAGE_CANDIDATE_PATH_SOURCE_CACHE.set(message, {
		uiContent: message.uiContent,
		attachments: message.attachments,
		uiToolCalls: message.uiToolCalls,
		uiToolOutputs: message.uiToolOutputs,
		inputs,
		sources: out,
	});
	return out;
}

function buildDiffCandidatePathsByMessageID(messages: UIConversationMessage[]): Map<string, string[]> {
	const byID = new Map<string, string[]>();
	const seen = new Set<string>();
	let cumulative: string[] = [];

	for (let messageIndex = 0; messageIndex < messages.length; messageIndex += 1) {
		const message = messages[messageIndex];
		let next = cumulative;

		for (const source of getMessageCandidatePathSources(message)) {
			if (next.length >= MAX_DIFF_CANDIDATE_PATHS) {
				break;
			}

			next = appendCandidatePathSource(next, seen, source);
		}

		cumulative = next;
		// Keep an entry for every message, not only messages that already
		// contain a diff. A streamed assistant placeholder can gain a diff
		// fence after this work has completed, and it must receive the
		// cumulative path evidence that existed before that message.
		byID.set(message.id, cumulative);
	}

	return byID;
}

function shouldDeferInitialRichRendering(messages: UIConversationMessage[]): boolean {
	if (messages.length >= RICH_RENDER_DEFER_MESSAGE_COUNT) {
		return true;
	}

	let textLength = 0;
	for (const message of messages) {
		textLength += message.uiContent?.length ?? 0;
		if (textLength >= RICH_RENDER_DEFER_TEXT_LENGTH) {
			return true;
		}
	}

	return false;
}

function conversationMayContainApplicableDiff(messages: UIConversationMessage[]): boolean {
	return messages.some(message => DIFF_MARKDOWN_SIGNAL_PATTERN.test(message.uiContent ?? ''));
}

function scheduleDeferredUIWork(work: () => void): () => void {
	if (typeof window.requestIdleCallback === 'function') {
		const requestId = window.requestIdleCallback(
			() => {
				work();
			},
			{ timeout: RICH_RENDER_IDLE_TIMEOUT_MS }
		);

		return () => {
			window.cancelIdleCallback(requestId);
		};
	}

	const timer = window.setTimeout(work, 16);
	return () => {
		window.clearTimeout(timer);
	};
}

function activeStreamingMessageIDs(snapshot: ChatTabState['sessionSnapshot']): Set<string> {
	const ids = new Set<string>();

	if (!snapshot) {
		return ids;
	}
	const activeOperationIDs = new Set<string>();

	for (const turn of snapshot.turns ?? []) {
		for (const operation of turn.modelOperations ?? []) {
			if (
				operation.state !== SessionOperationState.Queued &&
				operation.state !== SessionOperationState.Preparing &&
				operation.state !== SessionOperationState.Running
			) {
				continue;
			}

			activeOperationIDs.add(operation.id);
			ids.add(`session-stream:${turn.id}:${operation.id}`);
		}
	}

	if (activeOperationIDs.size === 0) {
		return ids;
	}

	for (const message of snapshot.session.conversation.messages ?? []) {
		if (message.modelOperationID && activeOperationIDs.has(message.modelOperationID)) {
			ids.add(message.id);
		}
	}

	return ids;
}

type TimelineItemRenderer = (
	item: WorkflowTimelineItem,
	index: number,
	turnContextMessage: UIConversationMessage | undefined,
	diffCandidatePaths: string[] | undefined,
	diffCandidatePathsReady: boolean,
	deferRichRendering: boolean
) => ReactNode;

function assistantResponseTimingByMessageID(
	snapshot: ChatTabState['sessionSnapshot'],
	responseStartedAtByMessageID: ChatTabState['responseStartedAtByMessageID']
): Map<string, AssistantResponseTiming> {
	const byOperationID = new Map<string, AssistantResponseTiming>();
	const byMessageID = new Map<string, AssistantResponseTiming>();

	for (const turn of snapshot?.turns ?? []) {
		for (const operation of turn.modelOperations ?? []) {
			const live =
				operation.state === SessionOperationState.Queued ||
				operation.state === SessionOperationState.Preparing ||
				operation.state === SessionOperationState.Running;

			const timing: AssistantResponseTiming = {
				startedAt:
					responseStartedAtByMessageID?.[operation.current.id] ?? operation.current.createdAt ?? operation.startedAt,
				finishedAt: operation.finishedAt || (live ? undefined : turn.updatedAt),
			};
			byOperationID.set(operation.id, timing);
			byMessageID.set(`session-stream:${turn.id}:${operation.id}`, timing);
		}
	}

	for (const message of snapshot?.session.conversation.messages ?? []) {
		const timing = byOperationID.get(message.modelOperationID ?? '');
		if (timing) {
			byMessageID.set(message.id, timing);
		}
	}

	return byMessageID;
}

function modelOperationForMessage(
	snapshot: ChatTabState['sessionSnapshot'],
	operationID: string | undefined
): ModelOperation | undefined {
	if (!operationID) {
		return undefined;
	}

	for (const turn of snapshot?.turns ?? []) {
		const operation = turn.modelOperations?.find(candidate => candidate.id === operationID);
		if (operation) {
			return operation;
		}
	}

	return undefined;
}

function workflowNameForOperation(
	snapshot: UnifiedSessionSnapshot | undefined,
	operationID: string | undefined
): string | undefined {
	if (!snapshot || !operationID) {
		return undefined;
	}

	const owningExecution = snapshot.workflow.executions.find(execution =>
		execution.workItems.some(item => {
			const turnID = item.input.baseTurn?.reference?.turnID;
			const turn = snapshot.base.turns.find(candidate => candidate.id === turnID);
			return turn?.modelOperations?.some(operation => operation.id === operationID) ?? false;
		})
	);
	const executionID = owningExecution?.id ?? snapshot.foregroundExecutionID;

	return snapshot.presentation.executions.find(item => item.executionID === executionID)?.workflow?.workflowName;
}

function streamingModelSettings(operation: ModelOperation | undefined): string[] {
	const overrides = operation?.defaults.modelOverrides;
	if (!overrides) {
		return [];
	}

	const settings: string[] = [];
	if (overrides.clear?.includes(ModelDefaultField.Reasoning)) {
		settings.push('Reasoning: off');
	} else if (overrides.reasoning?.tokens !== undefined) {
		settings.push(`Reasoning: ${overrides.reasoning.tokens.toLocaleString()} tokens`);
	} else if (overrides.reasoning?.level) {
		settings.push(`Reasoning: ${overrides.reasoning.level}`);
	} else if (overrides.reasoning?.type) {
		settings.push('Reasoning: on');
	}
	if (overrides.temperature !== undefined) {
		settings.push(`Temperature: ${overrides.temperature.toFixed(2)}`);
	}

	return settings;
}

interface ConversationMessageRowProps extends Omit<ComponentProps<typeof ChatMessage>, 'onEdit'> {
	tabId: string;
	onEditMessage: (tabId: string, messageID: string) => void;
}

const ConversationMessageRow = memo(function ConversationMessageRow({
	tabId,
	onEditMessage,
	...messageProps
}: ConversationMessageRowProps) {
	const messageID = messageProps.message.id;
	const onEdit = useCallback(() => {
		onEditMessage(tabId, messageID);
	}, [messageID, onEditMessage, tabId]);
	return <ChatMessage {...messageProps} onEdit={onEdit} />;
});

interface TimelineRenderItem {
	item: WorkflowTimelineItem;
	index: number;
	turnContextMessage?: UIConversationMessage;
	diffCandidatePaths?: string[];
	diffCandidatePathsReady: boolean;
	deferRichRendering: boolean;
}

function buildTimelineRenderItems(
	items: WorkflowTimelineItem[],
	messages: UIConversationMessage[],
	diffCandidatePathsByMessageID: ReadonlyMap<string, string[]>,
	diffCandidatePathsState: Map<string, string[]> | null,
	deferRichWork: boolean,
	richReadyCount: number,
	candidateSourceMessages?: ReadonlyMap<string, UIConversationMessage>
): TimelineRenderItem[] {
	let messageRenderIndex = 0;

	return items.map((item, index) => {
		if (item.kind === 'activity') {
			return {
				item,
				index,
				diffCandidatePathsReady: false,
				deferRichRendering: deferRichWork,
			};
		}

		const currentMessageRenderIndex = messageRenderIndex;
		messageRenderIndex += 1;

		return {
			item,
			index,
			turnContextMessage: (() => {
				const next = messages[item.messageIndex + 1];
				return item.message.role !== RoleEnum.User ||
					!item.message.modelOperationID ||
					next?.modelOperationID === item.message.modelOperationID
					? next
					: undefined;
			})(),
			diffCandidatePaths: diffCandidatePathsByMessageID.get(item.message.id),
			diffCandidatePathsReady:
				(diffCandidatePathsState?.has(item.message.id) ?? false) &&
				(candidateSourceMessages === undefined || candidateSourceMessages.get(item.message.id) === item.message),
			deferRichRendering: deferRichWork || currentMessageRenderIndex >= richReadyCount,
		};
	});
}

const ConversationMessageList = memo(function ConversationMessageList(props: {
	items: WorkflowTimelineItem[];
	messages: UIConversationMessage[];
	renderItem: TimelineItemRenderer;
	deferRichWork: boolean;
}) {
	const { items, messages, renderItem, deferRichWork } = props;
	const messageItemCount = useMemo(
		() => items.reduce((count, item) => count + (item.kind === 'message' ? 1 : 0), 0),
		[items]
	);

	const [richReadyCount, setRichReadyCount] = useState(() => {
		if (deferRichWork || shouldDeferInitialRichRendering(messages)) {
			return 0;
		}
		return messageItemCount;
	});

	const richRenderTargetCount = deferRichWork ? 0 : messageItemCount;

	useEffect(() => {
		if (richReadyCount >= richRenderTargetCount) {
			return;
		}

		return scheduleDeferredUIWork(() => {
			startTransition(() => {
				setRichReadyCount(current => Math.min(richRenderTargetCount, current + RICH_RENDER_BATCH_SIZE));
			});
		});
	}, [richReadyCount, richRenderTargetCount]);

	const canBuildDiffCandidatePaths = !deferRichWork;
	const deferredDiffMessages = useDeferredValue(canBuildDiffCandidatePaths ? messages : EMPTY_MESSAGES);
	const deferredDiffCandidatePathBuild = useMemo<DiffCandidatePathBuild | undefined>(() => {
		if (!canBuildDiffCandidatePaths || !conversationMayContainApplicableDiff(deferredDiffMessages)) {
			return undefined;
		}

		return {
			messages: deferredDiffMessages,
			paths: buildDiffCandidatePathsByMessageID(deferredDiffMessages),
		};
	}, [canBuildDiffCandidatePaths, deferredDiffMessages]);
	const diffCandidatePathsByMessageID = deferredDiffCandidatePathBuild?.paths ?? EMPTY_DIFF_CANDIDATE_PATHS;
	const candidateSourceMessages = useMemo(
		() => new Map(deferredDiffCandidatePathBuild?.messages.map(message => [message.id, message] as const)),
		[deferredDiffCandidatePathBuild]
	);
	const timelineRenderItems = useMemo(
		() =>
			buildTimelineRenderItems(
				items,
				messages,
				diffCandidatePathsByMessageID,
				deferredDiffCandidatePathBuild?.paths ?? null,
				deferRichWork,
				richReadyCount,
				candidateSourceMessages
			),
		[
			candidateSourceMessages,
			deferRichWork,
			deferredDiffCandidatePathBuild?.paths,
			diffCandidatePathsByMessageID,
			items,
			messages,
			richReadyCount,
		]
	);

	return timelineRenderItems.map(timelineRenderItem => (
		<div
			key={timelineRenderItem.item.id}
			data-chat-message-index={timelineRenderItem.item.kind === 'message' ? timelineRenderItem.index : undefined}
			data-workflow-message-id={
				timelineRenderItem.item.kind === 'message' ? timelineRenderItem.item.message.id : undefined
			}
			tabIndex={timelineRenderItem.item.kind === 'message' ? -1 : undefined}
			style={
				timelineRenderItem.item.kind === 'message'
					? {
							contentVisibility: 'auto',
							containIntrinsicSize: 'auto 12rem',
						}
					: undefined
			}
		>
			{renderItem(
				timelineRenderItem.item,
				timelineRenderItem.index,
				timelineRenderItem.turnContextMessage,
				timelineRenderItem.diffCandidatePaths,
				timelineRenderItem.diffCandidatePathsReady,
				timelineRenderItem.deferRichRendering
			)}
		</div>
	));
});

export interface ConversationAreaHandle {
	disposeTabRuntime: (tabId: string) => void;
	resetComposerForNewConversation: (tabId: string) => Promise<void>;
	hideComposer: (tabId: string) => void;
	restoreComposerFromSessionConfiguration: (tabId: string, configuration: SessionConfiguration) => Promise<void>;

	focusInput: (tabId: string) => void;
	openTemplateMenu: (tabId: string) => void;
	openToolMenu: (tabId: string) => void;
	openAttachmentMenu: (tabId: string) => void;
	openSystemPromptMenu: (tabId: string) => void;
	openSkillsMenu: (tabId: string) => void;
	openMCPMenu: (tabId: string) => void;
	openWorkspaceMenu: (tabId: string) => void;

	requestStopResponse: (tabId: string) => void;

	setScrollTopForTab: (tabId: string, top: number) => void;
	resetScrollToTop: (tabId: string) => void;
	getScrollTopByTabSnapshot: () => Record<string, number>;
	applyWorkflowStarter: (tabId: string, starter: ChatWorkflowStarter) => Promise<boolean>;
}

interface ConversationAreaProps {
	tabs: ChatTabState[];
	selectedTabId: string;
	mountedInputTabIds: ReadonlySet<string>;
	tabsRef: { current: ChatTabState[] };
	shortcutConfig: ShortcutConfig;
	initialScrollTopByTab?: Record<string, number>;
	updateTab: (tabId: string, updater: (tab: ChatTabState) => ChatTabState) => void;
	openSessionForMCPAppMessage: (sessionID: string) => Promise<string | null>;
	getConversationForExport: () => Promise<string>;
}

interface SessionActionErrorState {
	tabId: string;
	message: string;
}

interface TurnCancellationConfirmation {
	tabId: string;
	turnID: string;
}

interface ExecutionCancellationConfirmation {
	tabId: string;
	executionID: string;
}

interface ParticipantContinuationTarget {
	tabId: string;
	turnID: string;
}

interface HistoricalReuseState {
	executionID: string;
	entry: WorkflowEntryDescription;
}

function isCurrentTurnCancellationConfirmation(
	confirmation: TurnCancellationConfirmation | null,
	tabs: ChatTabState[]
): boolean {
	if (!confirmation) {
		return false;
	}

	const tab = tabs.find(candidate => candidate.tabId === confirmation.tabId);
	const snapshot = tab?.sessionSnapshot;
	const turn = snapshot?.turns.find(candidate => candidate.id === confirmation.turnID);

	return turn?.id === confirmation.turnID && getSessionTurnComposerState(turn).isActive;
}

function isCurrentExecutionCancellationConfirmation(
	confirmation: ExecutionCancellationConfirmation | null,
	tabs: ChatTabState[]
): boolean {
	if (!confirmation) {
		return false;
	}

	const snapshot = tabs.find(tab => tab.tabId === confirmation.tabId)?.workflowSessionSnapshot;
	const execution = snapshot?.workflow.executions.find(candidate => candidate.id === confirmation.executionID);
	return workflowExecutionIsActive(execution);
}

function executionCancellationMessage(
	execution: WorkflowExecution | undefined,
	executions: WorkflowExecution[]
): string {
	if (!execution) {
		return 'This cancels owned workflow work and starts required cleanup. Partial output remains available.';
	}

	const childIDs = new Set(execution.childExecutionIDs);
	const childExecutions = executions.filter(candidate => childIDs.has(candidate.id));
	const attachedChildren = childExecutions.filter(
		child =>
			child.cancelWithParent === true ||
			(child.cancelWithParent === undefined && child.lifetime !== WorkflowExecutionChildLifetime.Independent)
	);
	const independentChildren = childExecutions.filter(child => !attachedChildren.includes(child));
	const activeAttachedChildren = attachedChildren.filter(a => {
		return workflowExecutionIsActive(a);
	}).length;
	const activeIndependentChildren = independentChildren.filter(a => {
		return workflowExecutionIsActive(a);
	}).length;
	const recordedExternalEffects = (execution.effects ?? []).filter(effect => effect.receipt !== undefined).length;
	const uncertainEffects = (execution.effects ?? []).filter(
		effect => effect.state === WorkflowCompensationState.Uncertain || effect.state === WorkflowCompensationState.Failed
	).length;

	const lines = ['This cancels work owned by this execution and starts required cleanup.'];

	if (activeAttachedChildren > 0) {
		lines.push(
			`${activeAttachedChildren} active attached child execution${
				activeAttachedChildren === 1 ? '' : 's'
			} will also be cancelled.`
		);
	} else if (attachedChildren.length > 0) {
		lines.push('Attached child executions are already settling or settled.');
	}

	if (activeIndependentChildren > 0) {
		lines.push(
			`${activeIndependentChildren} independent child execution${
				activeIndependentChildren === 1 ? '' : 's'
			} will remain active.`
		);
	}

	if (recordedExternalEffects > 0) {
		lines.push(
			`${recordedExternalEffects} recorded external operation${recordedExternalEffects === 1 ? '' : 's'} remain historical facts.`
		);
	}
	if (uncertainEffects > 0) {
		lines.push(`${uncertainEffects} external outcome${uncertainEffects === 1 ? '' : 's'} still need reconciliation.`);
	}

	lines.push('Partial output remains available.');
	return lines.join('\n\n');
}

function ConversationAreaInner(
	{
		tabs,
		selectedTabId,
		tabsRef,
		mountedInputTabIds,
		shortcutConfig,
		initialScrollTopByTab,
		updateTab,
		openSessionForMCPAppMessage,
		getConversationForExport,
	}: ConversationAreaProps,
	ref: Ref<ConversationAreaHandle>
) {
	const selectedTabIdRef = useRef(selectedTabId);
	const activeTab = useMemo(() => tabs.find(tab => tab.tabId === selectedTabId) ?? tabs[0], [tabs, selectedTabId]);
	const activeTabId = activeTab?.tabId ?? '';
	const activeTabIsHydrating = (activeTab?.isHydrating ?? false) || !(activeTab?.isLoaded ?? true);
	const activeEditingMessageId = activeTab?.editingMessageId ?? null;
	const activeTurn = activeTab?.sessionSnapshot
		? selectedSessionTurn(activeTab.sessionSnapshot, activeTab.activeTurnID)
		: undefined;
	const activeWorkflowSnapshot = activeTab?.workflowSessionSnapshot;
	const activeForegroundExecution = activeWorkflowSnapshot?.foregroundExecutionID
		? activeWorkflowSnapshot.workflow.executions.find(
				execution => execution.id === activeWorkflowSnapshot.foregroundExecutionID
			)
		: undefined;
	const activeAdmissionClosed =
		activeTab?.sessionLifecycle === UIWorkflowSessionViewLifecycle.Closing ||
		activeTab?.sessionLifecycle === UIWorkflowSessionViewLifecycle.Deleted ||
		activeTab?.sessionLifecycle === UIWorkflowSessionViewLifecycle.Initializing ||
		activeTab?.sessionLifecycle === UIWorkflowSessionViewLifecycle.Unavailable ||
		workflowSessionIsClosing(activeWorkflowSnapshot);
	const activeStreamingIDs = useMemo(
		() => activeStreamingMessageIDs(activeTab?.sessionSnapshot),
		[activeTab?.sessionSnapshot]
	);
	const activeTabIsGenerating = activeStreamingIDs.size > 0;
	const [sessionActionErrorState, setSessionActionErrorState] = useState<SessionActionErrorState | null>(null);
	const [reviewOpen, setReviewOpen] = useState(false);
	const [reviewFocusKey, setReviewFocusKey] = useState<string>();
	const [batchApprovalPlan, setBatchApprovalPlan] = useState<ManualActionPlan | null>(null);
	const [approvalRunPlansByReviewKey, setApprovalRunPlansByReviewKey] = useState<ReadonlyMap<string, ManualActionPlan>>(
		() => new Map<string, ManualActionPlan>()
	);
	const fastForwardInFlightRef = useRef(false);
	const [openTriggersKey, setOpenTriggersKey] = useState<string>();
	const activeWorkflowTriggerKey = workflowTriggerAvailabilityKey(activeWorkflowSnapshot, activeTab?.sessionID);
	const [workflowTriggerAvailability, setWorkflowTriggerAvailability] = useState<Record<string, boolean>>({});
	const declaredTriggerAvailability = workflowTriggerAvailability[activeWorkflowTriggerKey];
	const hasRegisteredWorkflowTriggers = (activeWorkflowSnapshot?.workflow.triggers.length ?? 0) > 0;
	const canManageWorkflowTriggers =
		Boolean(activeWorkflowTriggerKey) && (declaredTriggerAvailability || hasRegisteredWorkflowTriggers);
	const triggersOpen = canManageWorkflowTriggers && openTriggersKey === activeWorkflowTriggerKey;
	const sessionActionError = sessionActionErrorState?.tabId === activeTabId ? sessionActionErrorState.message : null;
	const messages = useMemo(() => {
		const committedMessages = activeTab?.conversation?.messages ?? EMPTY_MESSAGES;
		const pendingSubmission = activeTab?.pendingSubmission;

		if (!pendingSubmission || pendingChatSubmissionIsAcknowledged(pendingSubmission, committedMessages)) {
			return committedMessages;
		}

		// Edit-and-resend replaces a branch. Showing the old branch until the
		// observer receives the replacement snapshot creates a visible flash
		// and can make stale results look like they belong to the new draft.
		if (pendingSubmission.replacesMessageID) {
			return [pendingSubmissionMessage(pendingSubmission)];
		}

		return [...committedMessages, pendingSubmissionMessage(pendingSubmission)];
	}, [activeTab?.conversation?.messages, activeTab?.pendingSubmission]);
	useEffect(() => {
		const sessionID = activeTab?.sessionID;

		if (!activeWorkflowTriggerKey || !sessionID || declaredTriggerAvailability !== undefined) {
			return;
		}

		let current = true;

		void workflowSessionAppAPI
			.getWorkflowEntryDescription({ sessionID })
			.then(entry => {
				if (current) {
					setWorkflowTriggerAvailability(previous => ({
						...previous,
						[activeWorkflowTriggerKey]: entry.triggers.length > 0,
					}));
				}
			})
			.catch((error: unknown) => {
				// A failed read is not evidence that the workflow has no triggers.
				// Registered triggers remain accessible from the snapshot.
				console.error('Failed to read workflow trigger availability:', error);
			});

		return () => {
			current = false;
		};
	}, [activeTab?.sessionID, activeWorkflowTriggerKey, declaredTriggerAvailability]);

	const timelineItems = useMemo(
		() =>
			activeWorkflowSnapshot
				? projectWorkflowSessionTimeline(activeWorkflowSnapshot, messages)
				: projectBaseConversationTimeline(messages),
		[activeWorkflowSnapshot, messages]
	);
	const messageCount = timelineItems.length;
	const messageNavigationCount = useMemo(
		() => timelineItems.reduce((count, item) => count + (item.kind === 'message' ? 1 : 0), 0),
		[timelineItems]
	);

	const responseTimingByMessageID = useMemo(
		() => assistantResponseTimingByMessageID(activeTab?.sessionSnapshot, activeTab?.responseStartedAtByMessageID),
		[activeTab?.sessionSnapshot, activeTab?.responseStartedAtByMessageID]
	);
	const activeActions = useMemo(
		() => [
			...(activeWorkflowSnapshot?.presentation.actions ?? []),
			...(activeWorkflowSnapshot?.presentation.executions.flatMap(execution => execution.actions) ?? []),
		],
		[activeWorkflowSnapshot?.presentation]
	);

	const activeSessionToolActivity = useMemo(
		() =>
			activeTab?.sessionSnapshot
				? projectSessionTurnToolActivity(activeTab.sessionSnapshot, activeTurn, activeActions)
				: undefined,
		[activeActions, activeTurn, activeTab]
	);

	const activeTurnComposerState = getSessionTurnComposerState(
		activeTurn,
		(activeSessionToolActivity?.outputs.length ?? 0) > 0,
		activeActions
	);
	const { canContinueWithoutDraft } = activeTurnComposerState;
	const reviewItems = useMemo(
		() => collectWorkflowSessionReviewItems(activeTab?.sessionSnapshot, activeWorkflowSnapshot),
		[activeTab?.sessionSnapshot, activeWorkflowSnapshot]
	);
	const manualApprovalItems = useMemo(() => getManualApprovalItems(reviewItems), [reviewItems]);
	const retainedApprovalToolCallIDs = useMemo(() => {
		const ids = new Set<string>();

		for (const plan of approvalRunPlansByReviewKey.values()) {
			for (const batch of plan.toolBatches) {
				for (const callID of batch.callIDs) {
					ids.add(callID);
				}
			}
		}

		return ids;
	}, [approvalRunPlansByReviewKey]);
	const retainedApprovalWorkflowWorkItemKeys = useMemo(() => {
		const keys = new Set<string>();

		for (const plan of approvalRunPlansByReviewKey.values()) {
			for (const batch of plan.workflowBatches) {
				for (const workItemID of batch.workItemIDs) {
					keys.add(`${batch.executionID}:${workItemID}`);
				}
			}
		}

		return keys;
	}, [approvalRunPlansByReviewKey]);
	const workflowManualItems = useMemo(() => {
		if (!activeWorkflowSnapshot) {
			return [];
		}

		const items = activeWorkflowSnapshot.workflow.executions.flatMap(execution => {
			const presentation = activeWorkflowSnapshot.presentation.executions.find(
				candidate => candidate.executionID === execution.id
			);

			return manualWorkflowWorkItems(
				execution,
				execution.id === activeWorkflowSnapshot.foregroundExecutionID
					? WorkflowManualWorkItemScope.Foreground
					: WorkflowManualWorkItemScope.Background,
				presentation
			);
		});
		const byKey = new Map(items.map(item => [workflowManualWorkItemKey(item), item] as const));

		for (const [key, reviewItem] of manualApprovalItems.workflowByWorkItemKey) {
			if (reviewItem.owner !== WorkflowSessionReviewOwner.Workflow) {
				continue;
			}

			const execution = activeWorkflowSnapshot.workflow.executions.find(
				candidate => candidate.id === reviewItem.executionID
			);
			const workItem = execution?.workItems.find(candidate => candidate.id === reviewItem.workflowWait.workItemID);

			if (!execution || !workItem || byKey.has(key)) {
				continue;
			}

			const presentation = activeWorkflowSnapshot.presentation.executions.find(
				candidate => candidate.executionID === execution.id
			);
			const display = presentation?.workItems.find(candidate => candidate.id === workItem.id);

			byKey.set(key, {
				executionID: execution.id,
				workItemID: workItem.id,
				scope:
					execution.id === activeWorkflowSnapshot.foregroundExecutionID
						? WorkflowManualWorkItemScope.Foreground
						: WorkflowManualWorkItemScope.Background,
				label: display?.displayName || workItemLabel(workItem),
				canExecute: false,
				canRetry: false,
			});
		}

		return [...byKey.values()];
	}, [activeWorkflowSnapshot, manualApprovalItems.workflowByWorkItemKey]);
	const manualWorkflowActionItems = useMemo(
		() =>
			workflowManualItems.filter(
				item =>
					item.canExecute ||
					item.canRetry ||
					manualApprovalItems.workflowByWorkItemKey.has(workflowManualWorkItemKey(item)) ||
					retainedApprovalWorkflowWorkItemKeys.has(workflowManualWorkItemKey(item))
			),
		[manualApprovalItems.workflowByWorkItemKey, retainedApprovalWorkflowWorkItemKeys, workflowManualItems]
	);

	const hasSessionAutomationControls =
		activeTab?.sessionSnapshot?.turns.some(
			turn =>
				turnHasAutomaticToolDefaults(turn) ||
				turn.toolCalls?.some(call => call.automatic === true) ||
				turn.controls.automaticTools.enabled ||
				turn.controls.automaticContinuation.enabled
		) ?? false;
	const showWorkflowControlGroup = canManageWorkflowTriggers || workflowExecutionIsActive(activeForegroundExecution);

	const automationHoldEnabled =
		activeTurn?.controls.automaticTools.enabled === true || activeTurn?.controls.automaticContinuation.enabled === true;
	const activeConversationContentIsHydrating = activeTabIsHydrating && messageCount === 0;
	const activeSessionToolCalls = activeSessionToolActivity?.calls ?? EMPTY_TOOL_CALLS;
	const [composerVisibilityByTab, setComposerVisibilityByTab] = useState<Record<string, boolean>>({});
	const [composerPanelElement, setComposerPanelElement] = useState<HTMLDivElement | null>(null);
	const [composerPanelHeight, setComposerPanelHeight] = useState(0);
	const [turnCancellationConfirmation, setTurnCancellationConfirmation] = useState<TurnCancellationConfirmation | null>(
		null
	);
	const [executionCancellationConfirmation, setExecutionCancellationConfirmation] =
		useState<ExecutionCancellationConfirmation | null>(null);
	const [executionDetails, setExecutionDetails] = useState<ExecutionCancellationConfirmation | null>(null);
	const [reuseExecutionState, setReuseExecutionState] = useState<HistoricalReuseState | null>(null);
	const reuseExecution =
		reuseExecutionState && activeWorkflowSnapshot
			? activeWorkflowSnapshot.workflow.executions.find(execution => execution.id === reuseExecutionState.executionID)
			: undefined;
	const historicalReuse =
		reuseExecution && reuseExecutionState ? { execution: reuseExecution, entry: reuseExecutionState.entry } : undefined;
	const historicalReuseSourceMessageID = historicalReuse?.execution.origin?.inputMessageID;
	const historicalReuseSourceMessage = historicalReuseSourceMessageID
		? activeWorkflowSnapshot?.base.session.conversation.messages.find(
				message => message.id === historicalReuseSourceMessageID
			)
		: undefined;
	const [participantContinuationTarget, setParticipantContinuationTarget] =
		useState<ParticipantContinuationTarget | null>(null);
	const validParticipantContinuationTarget =
		participantContinuationTarget &&
		tabs.some(
			tab =>
				tab.tabId === participantContinuationTarget.tabId &&
				tab.sessionSnapshot?.turns.some(
					turn => turn.id === participantContinuationTarget.turnID && sessionTurnIsActive(turn)
				)
		)
			? participantContinuationTarget
			: null;
	const inspectedExecution =
		executionDetails?.tabId === activeTabId
			? activeWorkflowSnapshot?.workflow.executions.find(execution => execution.id === executionDetails.executionID)
			: undefined;
	const inspectedExecutionPresentation =
		inspectedExecution && activeWorkflowSnapshot
			? activeWorkflowSnapshot.presentation.executions.find(item => item.executionID === inspectedExecution.id)
			: undefined;
	const inspectedExecutionTriggerDisplayName =
		inspectedExecution?.trigger && activeWorkflowSnapshot
			? activeWorkflowSnapshot.workflow.triggers.find(
					trigger => trigger.id === inspectedExecution.trigger?.registrationID
				)?.displayName
			: undefined;
	const composerToggleButtonRef = useRef<HTMLButtonElement | null>(null);
	const turnCancellationConfirmationOpen = isCurrentTurnCancellationConfirmation(turnCancellationConfirmation, tabs);
	const executionCancellationConfirmationOpen = isCurrentExecutionCancellationConfirmation(
		executionCancellationConfirmation,
		tabs
	);
	const executionCancellationSnapshot = executionCancellationConfirmation
		? tabs.find(tab => tab.tabId === executionCancellationConfirmation.tabId)?.workflowSessionSnapshot
		: undefined;
	const executionBeingCancelled =
		executionCancellationConfirmation && executionCancellationSnapshot
			? executionCancellationSnapshot.workflow.executions.find(
					execution => execution.id === executionCancellationConfirmation.executionID
				)
			: undefined;

	const activeTabStartsInWritingMode =
		activeTab !== undefined && !activeTab.sessionID && !activeTab.isHydrating && messageCount === 0;
	const composerVisibilityOverride = activeTabId ? composerVisibilityByTab[activeTabId] : undefined;
	const defaultComposerVisible = activeTabStartsInWritingMode;

	const hasContinuationAction =
		!activeTabIsHydrating && !activeEditingMessageId && !activeTabIsGenerating && canContinueWithoutDraft;

	const manualToolActionCalls = useMemo(() => {
		if (activeTabIsHydrating || activeEditingMessageId || !activeTurnComposerState.isActive) {
			return EMPTY_TOOL_CALLS;
		}

		return activeSessionToolCalls.filter(call => {
			return Boolean(
				manualApprovalItems.toolByCallID.has(call.id) ||
				retainedApprovalToolCallIDs.has(call.id) ||
				call.sessionActions?.canExecute ||
				call.sessionActions?.canRetry ||
				call.sessionActions?.canSkip ||
				call.sessionActions?.canUseError
			);
		});
	}, [
		activeEditingMessageId,
		activeTurnComposerState.isActive,
		activeSessionToolCalls,
		activeTabIsHydrating,
		manualApprovalItems.toolByCallID,
		retainedApprovalToolCallIDs,
	]);
	const toolApprovalCallIDs = useMemo(
		() => new Set([...manualApprovalItems.toolByCallID.keys(), ...retainedApprovalToolCallIDs]),
		[manualApprovalItems.toolByCallID, retainedApprovalToolCallIDs]
	);
	const workflowApprovalWorkItemKeys = useMemo(
		() => new Set([...manualApprovalItems.workflowByWorkItemKey.keys(), ...retainedApprovalWorkflowWorkItemKeys]),
		[manualApprovalItems.workflowByWorkItemKey, retainedApprovalWorkflowWorkItemKeys]
	);
	const fastForwardPlan = useMemo(
		() =>
			createManualActionPlan({
				tabID: activeTabId,
				calls: activeSessionToolCalls,
				workItems: workflowManualItems,
				approvalItems: manualApprovalItems,
			}),
		[activeSessionToolCalls, activeTabId, manualApprovalItems, workflowManualItems]
	);

	const manualAttentionKeys = useMemo(
		() =>
			[
				...manualToolActionCalls.map(call => `tool:${call.sessionOwner?.turnID ?? ''}:${call.id}`),
				...reviewItems.map(item => `review:${item.key}`),
				...manualWorkflowActionItems.map(item => `workflow:${item.executionID}:${item.workItemID}`),
			].toSorted(),
		[manualToolActionCalls, manualWorkflowActionItems, reviewItems]
	);
	const composerNeedsAttention = manualAttentionKeys.length > 0;
	const seenAttentionByTabRef = useRef(new Map<string, Set<string>>());
	const composerAttentionLabel = composerNeedsAttention
		? `${manualToolActionCalls.length} tool actions, ${reviewItems.length} requests, and ${manualWorkflowActionItems.length} workflow steps need attention.`
		: undefined;

	const composerVisible =
		activeTab !== undefined &&
		(composerVisibilityOverride === true ||
			(composerVisibilityOverride === undefined && defaultComposerVisible) ||
			activeAdmissionClosed ||
			Boolean(activeTab.runtimeError) ||
			Boolean(activeTab.preparationFailure) ||
			Boolean(sessionActionError));

	useLayoutEffect(() => {
		selectedTabIdRef.current = selectedTabId;
	}, [selectedTabId]);

	useLayoutEffect(() => {
		if (!composerPanelElement || typeof ResizeObserver === 'undefined') {
			return;
		}

		const observer = new ResizeObserver(() => {
			const nextHeight = Math.ceil(composerPanelElement.getBoundingClientRect().height);
			setComposerPanelHeight(current => (current === nextHeight ? current : nextHeight));
		});

		observer.observe(composerPanelElement);

		return () => {
			observer.disconnect();
		};
	}, [composerPanelElement]);

	const setComposerVisibleForTab = useCallback((tabId: string, visible: boolean) => {
		if (!tabId) {
			return;
		}

		setComposerVisibilityByTab(previous => {
			if (previous[tabId] === visible) {
				return previous;
			}

			return {
				...previous,
				[tabId]: visible,
			};
		});
	}, []);

	useEffect(() => {
		if (!activeTabId || activeTabIsHydrating || activeAdmissionClosed || activeEditingMessageId) {
			return;
		}
		const previous = seenAttentionByTabRef.current.get(activeTabId) ?? new Set<string>();
		const next = new Set(manualAttentionKeys);
		seenAttentionByTabRef.current.set(activeTabId, next);
		// oxlint-disable-next-line react-you-might-not-need-an-effect/no-pass-live-state-to-parent
		if (manualAttentionKeys.some(key => !previous.has(key))) {
			// oxlint-disable-next-line react-you-might-not-need-an-effect/no-derived-state
			setComposerVisibilityByTab(previousVisibility => {
				if (previousVisibility[activeTabId]) {
					return previousVisibility;
				}

				return {
					...previousVisibility,
					[activeTabId]: true,
				};
			});
		}
	}, [activeAdmissionClosed, activeEditingMessageId, activeTabId, activeTabIsHydrating, manualAttentionKeys]);

	const hideComposerAfterSubmission = useCallback(
		(tabId: string) => {
			setComposerVisibleForTab(tabId, false);
		},
		[setComposerVisibleForTab]
	);
	const showComposerAfterSubmissionFailure = useCallback(
		(tabId: string) => {
			setComposerVisibleForTab(tabId, true);
		},
		[setComposerVisibleForTab]
	);

	const activeToolActivityCount = useMemo(
		() =>
			activeSessionToolCalls.filter(
				call =>
					call.status === UIToolCallStatus.Running ||
					(call.status === UIToolCallStatus.Pending && call.automatic === true)
			).length,
		[activeSessionToolCalls]
	);

	const hasActiveForegroundExecution = workflowExecutionIsActive(activeForegroundExecution);
	const showStopRunControl =
		!activeTabIsHydrating &&
		!activeEditingMessageId &&
		(hasActiveForegroundExecution || activeTurnComposerState.isActive);
	const showAutomationRunControl = hasSessionAutomationControls || automationHoldEnabled;
	const sideRunStatusIsRunning = !composerVisible && activeToolActivityCount > 0;
	const sideRunStatus =
		!composerVisible && (manualToolActionCalls.length > 0 || hasContinuationAction)
			? manualToolActionCalls.length > 0
				? 'Tools need attention'
				: hasContinuationAction
					? 'Ready to continue'
					: undefined
			: sideRunStatusIsRunning
				? `Running ${activeToolActivityCount} tool${activeToolActivityCount === 1 ? '' : 's'}`
				: undefined;

	const tabExists = useCallback((tabId: string) => tabsRef.current.some(tab => tab.tabId === tabId), [tabsRef]);

	const {
		inputRefs,
		setInputRef,
		tryApplyDropToTab,
		queuePendingDrop,
		flushPendingDrops,
		loadExternalMessageForTab,
		resetComposerForNewConversation,
		restoreSessionConfiguration,
		disposeInputRuntime,
		applyWorkflowStarterToComposer,
	} = useInputRegistry({ tabExists });

	const revealComposerAndInvoke = useCallback(
		(tabId: string, action: (input: ComposerBoxHandle) => void) => {
			if (!tabId) {
				return;
			}

			setComposerVisibleForTab(tabId, true);
			const invokeWhenMounted = (remainingFrames: number): void => {
				if (selectedTabIdRef.current !== tabId) {
					return;
				}

				const input = inputRefs.current.get(tabId);
				if (input) {
					action(input);
					return;
				}

				if (remainingFrames > 0) {
					window.requestAnimationFrame(() => {
						invokeWhenMounted(remainingFrames - 1);
					});
				}
			};

			window.requestAnimationFrame(() => {
				invokeWhenMounted(1);
			});
		},
		[inputRefs, selectedTabIdRef, setComposerVisibleForTab]
	);

	const focusComposerForTab = useCallback(
		(tabId: string) => {
			revealComposerAndInvoke(tabId, input => {
				input.focus();
			});
		},
		[revealComposerAndInvoke]
	);

	const openParticipantContinuation = useCallback(
		(turnID: string) => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === activeTabId);
			if (!tab?.sessionID || !tab.sessionSnapshot?.turns.some(turn => turn.id === turnID)) {
				return;
			}

			setParticipantContinuationTarget({
				tabId: activeTabId,
				turnID,
			});
			revealComposerAndInvoke(activeTabId, input => {
				void workflowSessionAppAPI.getTurnSnapshot(turnID).then(snapshot => {
					if (snapshot.base.sessionID !== tab.sessionID || snapshot.base.turn.id !== turnID) {
						return;
					}

					const configuration = snapshot.base.turn.continuation.defaults ?? snapshot.base.turn.defaults;
					void input.restoreSessionConfiguration(configuration);
				});
			});
		},
		[activeTabId, revealComposerAndInvoke, tabsRef]
	);

	const tryApplyDropAndRevealComposer = useCallback(
		(tabId: string, payload: Parameters<typeof tryApplyDropToTab>[1]) => {
			const applied = tryApplyDropToTab(tabId, payload);
			if (applied) {
				setComposerVisibleForTab(tabId, true);
			}
			return applied;
		},
		[setComposerVisibleForTab, tryApplyDropToTab]
	);

	useAttachmentsDropTarget({
		selectedTabIdRef,
		tabExists,
		tryApplyDropToTab: tryApplyDropAndRevealComposer,
		queuePendingDrop,
		flushPendingDrops,
	});

	useEffect(() => {
		const resolveMCPAppTargetTab = async (sessionID: string): Promise<string | null> => {
			const existing = tabsRef.current.find(tab => tab.sessionID === sessionID);
			if (existing) {
				return existing.tabId;
			}

			return openSessionForMCPAppMessage(sessionID);
		};

		const handleUIMessage = (event: Event) => {
			const detail = (event as CustomEvent<MCPAppUIMessageEventDetail>).detail;
			const text = detail?.message?.text?.trim();
			const sessionID = detail?.instance?.session?.sessionID;

			if (!text || !sessionID) {
				return;
			}

			void resolveMCPAppTargetTab(sessionID)
				.then(tabId => {
					if (!tabId || !tabExists(tabId)) {
						return;
					}

					loadExternalMessageForTab(tabId, { text });

					if (selectedTabIdRef.current === tabId) {
						focusComposerForTab(tabId);
					}
				})
				.catch((error: unknown) => {
					console.error('Failed to route MCP App draft message:', error);
				});
		};

		window.addEventListener(MCP_APP_UI_MESSAGE_EVENT, handleUIMessage);

		return () => {
			window.removeEventListener(MCP_APP_UI_MESSAGE_EVENT, handleUIMessage);
		};
	}, [
		focusComposerForTab,
		loadExternalMessageForTab,
		openSessionForMCPAppMessage,
		selectedTabIdRef,
		tabExists,
		tabsRef,
	]);

	const {
		setScrollContainerRef,
		setScrollContentRef,
		setScrollFooterRef,
		handleScroll,
		isAtBottom,
		isAtTop,
		canJumpToPreviousMessage,
		canJumpToNextMessage,
		scrollActiveToTop,
		scrollActiveToBottom,
		scrollActiveToPreviousMessage,
		scrollActiveToNextMessage,
		scrollActivePageBy,
		scrollTabToBottomSoon,
		clearScrollForReplacement,
		setScrollTopForTab,
		resetScrollToTop,
		getScrollTopByTabSnapshot,
		disposeScrollRuntime,
	} = useScrollRestore({
		selectedTabId,
		selectedTabIdRef,
		activeTabIsHydrating: activeConversationContentIsHydrating,
		messageCount,
		messageNavigationCount,
		initialScrollTopByTab,
	});

	const {
		sendMessageForTab,
		stageContinuationForTab,
		continueAcceptedContinuationForTab,
		beginEditMessageForTab,
		cancelEditingForTab,
	} = useSendMessage({
		tabsRef,
		updateTab,
		scrollTabToBottomSoon,
		clearScrollForReplacement,
		tabExists,
		loadExternalMessageForTab,
	});

	const beginEditMessageAndShowComposer = useCallback(
		(tabId: string, messageID: string) => {
			if (!beginEditMessageForTab(tabId, messageID)) {
				return;
			}

			focusComposerForTab(tabId);
		},
		[beginEditMessageForTab, focusComposerForTab]
	);

	const openComposerForNewRequest = useCallback(
		(tabId: string) => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === tabId);
			if (tab?.editingMessageId) {
				cancelEditingForTab(tabId);
				revealComposerAndInvoke(tabId, input => {
					input.startNewRequestDraft();
					input.focus();
				});
				return;
			}

			focusComposerForTab(tabId);
		},
		[cancelEditingForTab, focusComposerForTab, revealComposerAndInvoke, tabsRef]
	);

	const openExecutionResultInMessage = useCallback(
		async (executionID: string) => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === activeTabId);
			if (!tab?.sessionID) {
				throw new Error('The owning conversation is unavailable.');
			}

			const [snapshot, entry] = await Promise.all([
				workflowSessionAppAPI.getSessionSnapshot(tab.sessionID),
				workflowSessionAppAPI.getWorkflowEntryDescription({ sessionID: tab.sessionID }),
			]);
			const presentation = snapshot.presentation.executions.find(candidate => candidate.executionID === executionID);
			const result = presentation?.result;

			if (!presentation || !result?.present || result.value === undefined) {
				throw new Error('The selected execution has no reusable result.');
			}

			const messageWorkflow =
				entry.presentation.messageWorkflow.availability === WorkflowOptionAvailability.Available
					? {
							workflow: entry.presentation.messageWorkflow.workflow,
						}
					: undefined;
			const loaded = loadExternalMessageForTab(tab.tabId, {
				text: formatWorkflowCanonicalValue(result.value),
				workflowResultSource: {
					executionID,
					expectedExecutionRevision: presentation.revision,
				},
				...(messageWorkflow ? { workflowSelection: messageWorkflow } : {}),
			});

			if (!loaded) {
				throw new Error('The result draft could not be opened.');
			}

			focusComposerForTab(tab.tabId);
		},
		[activeTabId, focusComposerForTab, loadExternalMessageForTab, tabsRef]
	);

	const retainWorkflowSessionOperation = useCallback(
		(
			kind: Parameters<typeof cacheRetainedWorkflowSessionOperation>[0]['kind'],
			sessionID: string,
			subjectKey: string,
			commandID: string,
			operation: () => Promise<WorkflowSessionCommandReceipt>
		) =>
			findWorkflowSessionCommandRetry({ kind, sessionID, subjectKey }) ??
			cacheRetainedWorkflowSessionOperation({
				kind,
				sessionID,
				subjectKey,
				commandID,
				operation,
			}),
		[]
	);

	const executeCommandRetry = useCallback(async (entry: WorkflowSessionCommandRetry, label: string) => {
		const receipt = await executeWorkflowSessionCommandRetry(workflowSessionAppAPI, entry);

		try {
			const accepted = requireAcceptedWorkflowSessionCommand(receipt, label);
			removeWorkflowSessionCommandRetry(entry.commandID);
			return accepted;
		} catch (error) {
			if (error instanceof WorkflowSessionCommandError && !error.receipt.accepted && !error.receipt.pending) {
				removeWorkflowSessionCommandRetry(entry.commandID);
			}
			throw error;
		}
	}, []);

	const executeTurnToolCallsForTab = useCallback(
		async (
			tabID: string,
			turnID: string,
			requestedCallIDs: string[],
			continueTurn: boolean,
			waitForApprovalTransition = false
		) => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === tabID);
			if (!tab?.sessionID) {
				throw new Error('The owning conversation is unavailable.');
			}

			const requested = new Set(requestedCallIDs);
			let executable:
				| {
						snapshot: Awaited<ReturnType<typeof workflowSessionAppAPI.getTurnSnapshot>>;
						callIDs: string[];
				  }
				| undefined;

			const attempts = waitForApprovalTransition ? MANUAL_ACTION_READY_RETRY_COUNT : 1;
			for (let attempt = 0; attempt < attempts; attempt += 1) {
				const snapshot = await workflowSessionAppAPI.getTurnSnapshot(turnID);
				if (snapshot.base.sessionID !== tab.sessionID || snapshot.base.turn.id !== turnID) {
					throw new Error('The Tool calls do not belong to the owning conversation.');
				}

				const callIDs = (snapshot.base.turn.toolCalls ?? [])
					.filter(call => requested.has(call.id) && sessionToolCallActions(call, snapshot.actions).canExecute)
					.map(call => call.id);

				if (callIDs.length > 0) {
					executable = { snapshot, callIDs };
					break;
				}

				if (attempt + 1 < attempts) {
					await waitForManualActionReadiness();
				}
			}

			if (!executable) {
				return;
			}

			const { snapshot, callIDs: executableCallIDs } = executable;
			const command = {
				meta: workflowSessionBaseCommandMeta(snapshot.base.sessionRevision, snapshot.base.turn.revision),
				sessionID: tab.sessionID,
				turnID,
				callIDs: executableCallIDs,
				continue: continueTurn,
			};
			const retained = retainWorkflowSessionOperation(
				WorkflowSessionCommandRetryKind.ExecuteToolCalls,
				tab.sessionID,
				`turn:${turnID}:calls:${executableCallIDs.toSorted().join(',')}:continue:${continueTurn}`,
				command.meta.id,
				() => workflowSessionAppAPI.executeCalls(command)
			);

			await executeCommandRetry(retained, continueTurn ? 'Execute Tool calls and continue' : 'Execute Tool calls');
			await workflowSessionAppAPI.refreshSession(tab.sessionID);
		},
		[executeCommandRetry, retainWorkflowSessionOperation, tabsRef]
	);

	const executeWorkflowWorkItemsForTab = useCallback(
		async (tabID: string, executionID: string, requestedWorkItemIDs: string[], waitForApprovalTransition = false) => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === tabID);
			if (!tab?.sessionID) {
				throw new Error('The owning conversation is unavailable.');
			}

			const requested = new Set(requestedWorkItemIDs);
			let executable:
				| {
						snapshot: Awaited<ReturnType<typeof workflowSessionAppAPI.getSessionSnapshot>>;
						execution: WorkflowExecution;
						workItemIDs: string[];
				  }
				| undefined;

			const attempts = waitForApprovalTransition ? MANUAL_ACTION_READY_RETRY_COUNT : 1;
			for (let attempt = 0; attempt < attempts; attempt += 1) {
				const snapshot = await workflowSessionAppAPI.getSessionSnapshot(tab.sessionID);
				const execution = snapshot.workflow.executions.find(candidate => candidate.id === executionID);
				const presentation = snapshot.presentation.executions.find(candidate => candidate.executionID === executionID);

				if (!execution || !presentation) {
					throw new Error('The Workflow execution is unavailable.');
				}

				const workItemIDs = requestedWorkItemIDs.filter(workItemID =>
					presentation.actions.some(
						action =>
							action.kind === WorkflowActionKind.ExecuteWorkItem &&
							action.workItemID === workItemID &&
							action.available &&
							requested.has(workItemID)
					)
				);

				if (workItemIDs.length > 0) {
					executable = { snapshot, execution, workItemIDs };
					break;
				}

				if (attempt + 1 < attempts) {
					await waitForManualActionReadiness();
				}
			}

			if (!executable) {
				return;
			}

			const { snapshot, execution, workItemIDs: executableWorkItemIDs } = executable;
			const command = {
				meta: workflowExecutionCommandMeta(snapshot, execution),
				sessionID: tab.sessionID,
				executionID: execution.id,
				workItemIDs: executableWorkItemIDs,
			};
			const retained = retainWorkflowSessionOperation(
				WorkflowSessionCommandRetryKind.ExecuteWorkItems,
				tab.sessionID,
				`execution:${execution.id}:work-items:${executableWorkItemIDs.toSorted().join(',')}:execute`,
				command.meta.id,
				() => workflowSessionAppAPI.executeWorkItems(command)
			);

			await executeCommandRetry(retained, 'Execute Workflow steps');
			await workflowSessionAppAPI.refreshSession(tab.sessionID);
		},
		[executeCommandRetry, retainWorkflowSessionOperation, tabsRef]
	);

	const publishExecutionResult = useCallback(
		async (executionID: string) => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === activeTabId);
			if (!tab?.sessionID) {
				throw new Error('The owning conversation is unavailable.');
			}

			const subjectKey = `execution:${executionID}`;
			const retry = findWorkflowSessionCommandRetry({
				kind: WorkflowSessionCommandRetryKind.PublishExecutionResult,
				sessionID: tab.sessionID,
				subjectKey,
			});
			if (retry) {
				await executeCommandRetry(retry, 'Publish execution result');
				await workflowSessionAppAPI.refreshSession(tab.sessionID);
				return;
			}

			const snapshot = await workflowSessionAppAPI.getSessionSnapshot(tab.sessionID);
			const presentation = snapshot.presentation.executions.find(candidate => candidate.executionID === executionID);
			const execution = snapshot.workflow.executions.find(candidate => candidate.id === executionID);

			if (!presentation?.result?.present || !execution) {
				throw new Error('The selected execution has no publishable result.');
			}

			const conversation = snapshot.base.session.conversation;
			const currentMessage = conversation.messages.at(-1);
			const command = {
				meta: workflowSessionCommandMeta({
					expectedBaseRevision: snapshot.base.session.revision,
					expectedWorkflowRevision: snapshot.workflow.workflowRevision,
					expectedExecutionRevision: execution.revision,
				}),
				sessionID: tab.sessionID,
				executionID,
				boundary: {
					revision: conversation.revision,
					epoch: conversation.epoch,
					...(currentMessage ? { messageID: currentMessage.id } : {}),
				},
			};
			const retryCommand = cacheWorkflowSessionCommandRetry({
				kind: WorkflowSessionCommandRetryKind.PublishExecutionResult,
				sessionID: tab.sessionID,
				subjectKey,
				command,
			});
			await executeCommandRetry(retryCommand, 'Publish execution result');
			await workflowSessionAppAPI.refreshSession(tab.sessionID);
		},
		[activeTabId, executeCommandRetry, tabsRef]
	);

	const turnCommand = useCallback(
		async (
			action: (sessionID: string, sessionRevision: number, turnID: string, turnRevision: number) => Promise<void>
		) => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === activeTabId);
			const snapshot = tab?.sessionSnapshot;
			const turn = snapshot ? selectedSessionTurn(snapshot, tab?.activeTurnID) : undefined;

			if (!snapshot || !turn || !tab?.sessionID) {
				throw new Error('The active Turn snapshot is unavailable.');
			}

			await action(tab.sessionID, snapshot.session.revision, turn.id, turn.revision);
		},
		[activeTabId, tabsRef]
	);

	const turnCommandForToolCall = useCallback(
		async (
			call: UIToolCall,
			action: (
				sessionID: string,
				sessionRevision: number,
				turnID: string,
				turnRevision: number,
				callID: string
			) => Promise<void>
		) => {
			const owner = call.sessionOwner;
			if (!owner) {
				throw new Error('This historical Tool call has no active command target.');
			}

			const snapshot = await workflowSessionAppAPI.getTurnSnapshot(owner.turnID);
			if (snapshot.base.sessionID !== owner.sessionID) {
				throw new Error('The Tool call does not belong to the owning conversation.');
			}

			const turn = snapshot.base.turn;
			await action(owner.sessionID, snapshot.base.sessionRevision, turn.id, turn.revision, call.id);
		},
		[]
	);

	const retrySessionToolCall = useCallback(
		(call: UIToolCall) =>
			turnCommandForToolCall(call, async (sessionID, sessionRevision, turnID, turnRevision, callID) => {
				const command = {
					meta: workflowSessionBaseCommandMeta(sessionRevision, turnRevision),
					sessionID,
					turnID,
					callID,
				};
				const retained = retainWorkflowSessionOperation(
					WorkflowSessionCommandRetryKind.RetryToolCall,
					sessionID,
					`turn:${turnID}:tool:${callID}:retry`,
					command.meta.id,
					() => workflowSessionAppAPI.retryCall(command)
				);
				await executeCommandRetry(retained, 'Retry Tool call');
				await workflowSessionAppAPI.refreshSession(sessionID);
			}),
		[executeCommandRetry, retainWorkflowSessionOperation, turnCommandForToolCall]
	);

	const skipSessionToolCall = useCallback(
		(call: UIToolCall) =>
			turnCommandForToolCall(call, async (sessionID, sessionRevision, turnID, turnRevision, callID) => {
				const command = {
					meta: workflowSessionBaseCommandMeta(sessionRevision, turnRevision),
					sessionID,
					turnID,
					callID,
				};
				const retained = retainWorkflowSessionOperation(
					WorkflowSessionCommandRetryKind.ResolveToolCall,
					sessionID,
					`turn:${turnID}:tool:${callID}:skip`,
					command.meta.id,
					() => workflowSessionAppAPI.skipCall(command)
				);
				await executeCommandRetry(retained, 'Resolve Tool call');
				await workflowSessionAppAPI.refreshSession(sessionID);
			}),
		[executeCommandRetry, retainWorkflowSessionOperation, turnCommandForToolCall]
	);

	const completeSessionToolCallAsError = useCallback(
		(call: UIToolCall) =>
			turnCommandForToolCall(call, async (sessionID, sessionRevision, turnID, turnRevision, callID) => {
				const command = {
					meta: workflowSessionBaseCommandMeta(sessionRevision, turnRevision),
					sessionID,
					turnID,
					callID,
					error: call.errorMessage?.trim() || 'The Tool call failed without a usable result.',
				};
				const retained = retainWorkflowSessionOperation(
					WorkflowSessionCommandRetryKind.ResolveToolCall,
					sessionID,
					`turn:${turnID}:tool:${callID}:error`,
					command.meta.id,
					() => workflowSessionAppAPI.completeCallAsError(command)
				);
				await executeCommandRetry(retained, 'Use Tool failure as error');
				await workflowSessionAppAPI.refreshSession(sessionID);
			}),
		[executeCommandRetry, retainWorkflowSessionOperation, turnCommandForToolCall]
	);

	const stagedAppContextUpdateCount =
		!activeEditingMessageId && activeTurnComposerState.hasStagedContinuation
			? (activeTurn?.continuation.appContext?.length ?? 0)
			: 0;

	const clearStagedAppContext = useCallback(() => {
		const continuation = activeTurn?.continuation;
		if (!continuation) {
			return Promise.reject(new Error('The staged App context is unavailable.'));
		}

		return turnCommand(async (sessionID, sessionRevision, turnID, turnRevision) => {
			const command = {
				meta: workflowSessionBaseCommandMeta(sessionRevision, turnRevision),
				sessionID,
				turnID,
				expectedInputRevision: continuation.revision,
				input: {
					...continuation,
					appContext: [],
				},
			};
			const retained = retainWorkflowSessionOperation(
				WorkflowSessionCommandRetryKind.UpdateContinuationInput,
				sessionID,
				`turn:${turnID}:continuation:discard-app-context`,
				command.meta.id,
				() => workflowSessionAppAPI.updateContinuationInput(command)
			);
			await executeCommandRetry(retained, 'Discard staged App context');
		});
	}, [activeTurn?.continuation, executeCommandRetry, retainWorkflowSessionOperation, turnCommand]);

	const toggleAutomationHold = useCallback(
		() =>
			turnCommand(async (sessionID, sessionRevision, turnID, turnRevision) => {
				const enabled = !automationHoldEnabled;

				const command = {
					meta: workflowSessionBaseCommandMeta(sessionRevision, turnRevision),
					sessionID,
					turnID,
					tools: true,
					continuation: true,
					enabled,
					...(enabled
						? {
								scope: SessionAutomationHoldScope.OneBatch,
							}
						: {}),
				};
				const retained = retainWorkflowSessionOperation(
					WorkflowSessionCommandRetryKind.SetAutomationHold,
					sessionID,
					`turn:${turnID}:automation`,
					command.meta.id,
					() => workflowSessionAppAPI.setAutomationHold(command)
				);
				await executeCommandRetry(retained, enabled ? 'Hold automatic Tools' : 'Resume automatic Tools');
			}),
		[automationHoldEnabled, executeCommandRetry, retainWorkflowSessionOperation, turnCommand]
	);

	const runSessionAction = useCallback(
		(action: () => Promise<void>) => {
			const tabId = activeTabId;
			setSessionActionErrorState(null);
			void Promise.resolve()
				.then(action)
				.catch((error: unknown) => {
					setSessionActionErrorState({
						tabId,
						message: sessionActionErrorMessage(error),
					});
				});
		},
		[activeTabId, setSessionActionErrorState]
	);

	const persistWorkflowDestinationPreferencesForTab = useCallback(
		async (
			tabId: string,
			selection: WorkflowSelectionRequest,
			overrides: WorkflowDestinationOverride[]
		): Promise<boolean> => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === tabId);
			if (!tab?.sessionID) {
				return false;
			}

			try {
				const snapshot = await workflowSessionAppAPI.getSessionSnapshot(tab.sessionID);
				const subjectKey = `destinations:${workflowSelectionKey(selection)}`;
				const retained =
					findWorkflowSessionCommandRetry({
						kind: WorkflowSessionCommandRetryKind.SetWorkflowDestinationPreferences,
						sessionID: tab.sessionID,
						subjectKey,
					}) ??
					cacheWorkflowSessionCommandRetry({
						kind: WorkflowSessionCommandRetryKind.SetWorkflowDestinationPreferences,
						sessionID: tab.sessionID,
						subjectKey,
						command: {
							meta: workflowSessionCommandMeta({
								expectedBaseRevision: snapshot.base.session.revision,
								expectedWorkflowRevision: snapshot.workflow.workflowRevision,
								expectedBindingGeneration: snapshot.selection?.generation,
							}),
							sessionID: tab.sessionID,
							workflowSelection: selection,
							overrides,
						},
					});

				await executeCommandRetry(retained, 'Save execution destinations');
				await workflowSessionAppAPI.refreshSession(tab.sessionID);
				return true;
			} catch (error) {
				setSessionActionErrorState({
					tabId,
					message: sessionActionErrorMessage(error),
				});
				return false;
			}
		},
		[executeCommandRetry, setSessionActionErrorState, tabsRef]
	);

	const cancelTurnForTab = useCallback(
		async (tabId: string, expectedTurnID?: string) => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === tabId);
			const snapshot = tab?.sessionSnapshot;
			const selected = snapshot
				? expectedTurnID === undefined
					? selectedSessionTurn(snapshot, tab?.activeTurnID)
					: snapshot.turns.find(candidate => candidate.id === expectedTurnID)
				: undefined;

			if (
				!tab?.sessionID ||
				!snapshot ||
				!selected ||
				(expectedTurnID !== undefined && selected.id !== expectedTurnID)
			) {
				return;
			}

			const turnSnapshot = await workflowSessionAppAPI.getTurnSnapshot(selected.id);
			if (turnSnapshot.base.sessionID !== tab.sessionID || turnSnapshot.base.turn.id !== selected.id) {
				return;
			}

			const turn = turnSnapshot.base.turn;
			const command = {
				meta: workflowSessionBaseCommandMeta(turnSnapshot.base.sessionRevision, turn.revision),
				sessionID: tab.sessionID,
				turnID: turn.id,
			};
			const retained = retainWorkflowSessionOperation(
				WorkflowSessionCommandRetryKind.CancelTurn,
				tab.sessionID,
				`turn:${turn.id}:cancel`,
				command.meta.id,
				() => workflowSessionAppAPI.cancelTurn(command)
			);
			await executeCommandRetry(retained, 'Cancel response');
		},
		[executeCommandRetry, retainWorkflowSessionOperation, tabsRef]
	);

	const cancelExecutionForTab = useCallback(
		async (tabId: string, expectedExecutionID?: string) => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === tabId);
			const snapshot = tab?.workflowSessionSnapshot;
			const executionID = expectedExecutionID ?? snapshot?.foregroundExecutionID;
			const execution = snapshot?.workflow.executions.find(candidate => candidate.id === executionID);

			if (
				!tab?.sessionID ||
				!snapshot ||
				!execution ||
				!workflowExecutionIsActive(execution) ||
				(expectedExecutionID !== undefined && execution.id !== expectedExecutionID)
			) {
				return;
			}

			const command = {
				meta: workflowExecutionCommandMeta(snapshot, execution),
				sessionID: tab.sessionID,
				executionID: execution.id,
			};
			const retained = retainWorkflowSessionOperation(
				WorkflowSessionCommandRetryKind.CancelExecution,
				tab.sessionID,
				`execution:${execution.id}:cancel`,
				command.meta.id,
				() => workflowSessionAppAPI.cancelExecution(command)
			);
			await executeCommandRetry(retained, 'Cancel execution');
		},
		[executeCommandRetry, retainWorkflowSessionOperation, tabsRef]
	);

	const toggleExecutionPause = useCallback(
		async (executionID?: string) => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === activeTabId);
			const snapshot = tab?.workflowSessionSnapshot;
			const targetID = executionID ?? snapshot?.foregroundExecutionID;
			const execution = targetID
				? snapshot?.workflow.executions.find(candidate => candidate.id === targetID)
				: undefined;

			if (!tab?.sessionID || !snapshot || !execution || !workflowExecutionIsActive(execution)) {
				throw new Error('The active execution is unavailable.');
			}

			const command = {
				meta: workflowExecutionCommandMeta(snapshot, execution),
				sessionID: tab.sessionID,
				executionID: execution.id,
			};

			const kind = execution.controls.paused
				? WorkflowSessionCommandRetryKind.ResumeExecution
				: WorkflowSessionCommandRetryKind.PauseExecution;
			const retained = retainWorkflowSessionOperation(
				kind,
				tab.sessionID,
				`execution:${execution.id}:pause`,
				command.meta.id,
				() =>
					execution.controls.paused
						? workflowSessionAppAPI.resumeExecution(command)
						: workflowSessionAppAPI.pauseExecution(command)
			);
			await executeCommandRetry(
				retained,
				execution.controls.paused ? 'Resume workflow scheduling' : 'Pause workflow scheduling'
			);
		},
		[activeTabId, executeCommandRetry, retainWorkflowSessionOperation, tabsRef]
	);

	const toggleResponsePause = useCallback(
		async (targetTurnID?: string) => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === activeTabId);
			const requestedTurnID = targetTurnID ?? activeTurn?.id;
			if (!tab?.sessionID || !requestedTurnID) {
				throw new Error('The current response is unavailable.');
			}

			const snapshot = await workflowSessionAppAPI.getTurnSnapshot(requestedTurnID);
			const turnID = snapshot.base.turn.id;
			if (snapshot.base.sessionID !== tab.sessionID || turnID !== requestedTurnID) {
				throw new Error('The response does not belong to this conversation.');
			}
			const turn = snapshot.base.turn;

			const command = {
				meta: workflowSessionBaseCommandMeta(snapshot.base.sessionRevision, turn.revision),
				sessionID: tab.sessionID,
				turnID: turn.id,
			};
			const kind = turn.controls.paused
				? WorkflowSessionCommandRetryKind.ResumeTurn
				: WorkflowSessionCommandRetryKind.PauseTurn;
			const retained = retainWorkflowSessionOperation(
				kind,
				tab.sessionID,
				`turn:${turn.id}:pause`,
				command.meta.id,
				() =>
					turn.controls.paused ? workflowSessionAppAPI.resumeTurn(command) : workflowSessionAppAPI.pauseTurn(command)
			);
			await executeCommandRetry(retained, turn.controls.paused ? 'Resume response' : 'Pause response');
			await workflowSessionAppAPI.refreshSession(tab.sessionID);
		},
		[activeTabId, activeTurn?.id, executeCommandRetry, retainWorkflowSessionOperation, tabsRef]
	);

	const requestStopTurnForTab = useCallback(
		(tabId: string, expectedTurnID?: string) => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === tabId);
			const snapshot = tab?.sessionSnapshot;
			const turn = snapshot ? selectedSessionTurn(snapshot, tab?.activeTurnID) : undefined;

			const target = expectedTurnID ? snapshot?.turns.find(candidate => candidate.id === expectedTurnID) : turn;

			if (!target || !getSessionTurnComposerState(target).isActive) {
				return;
			}

			setTurnCancellationConfirmation({
				tabId,
				turnID: target.id,
			});
		},
		[setTurnCancellationConfirmation, tabsRef]
	);

	const requestStopResponseForTab = useCallback(
		(tabId: string) => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === tabId);
			const snapshot = tab?.workflowSessionSnapshot;
			const execution = snapshot?.foregroundExecutionID
				? snapshot.workflow.executions.find(candidate => candidate.id === snapshot.foregroundExecutionID)
				: undefined;

			if (execution && workflowExecutionIsActive(execution)) {
				setExecutionCancellationConfirmation({
					tabId,
					executionID: execution.id,
				});
				return;
			}

			requestStopTurnForTab(tabId);
		},
		[requestStopTurnForTab, setExecutionCancellationConfirmation, tabsRef]
	);

	const confirmCancelTurn = useCallback(() => {
		const confirmation = turnCancellationConfirmation;
		setTurnCancellationConfirmation(null);

		if (!confirmation) {
			return;
		}

		void cancelTurnForTab(confirmation.tabId, confirmation.turnID).catch((error: unknown) => {
			setSessionActionErrorState({
				tabId: confirmation.tabId,
				message: sessionActionErrorMessage(error),
			});
		});
	}, [cancelTurnForTab, setSessionActionErrorState, setTurnCancellationConfirmation, turnCancellationConfirmation]);

	const confirmCancelExecution = useCallback(() => {
		const confirmation = executionCancellationConfirmation;
		setExecutionCancellationConfirmation(null);

		if (!confirmation) {
			return;
		}

		void cancelExecutionForTab(confirmation.tabId, confirmation.executionID).catch((error: unknown) => {
			setSessionActionErrorState({
				tabId: confirmation.tabId,
				message: sessionActionErrorMessage(error),
			});
		});
	}, [
		cancelExecutionForTab,
		executionCancellationConfirmation,
		setExecutionCancellationConfirmation,
		setSessionActionErrorState,
	]);

	const resolveReviewItemCommand = useCallback(
		async (action: WorkflowSessionReviewAction) => {
			if (action.owner === WorkflowSessionReviewOwner.Turn) {
				const { item } = action;
				const snapshot = await workflowSessionAppAPI.getTurnSnapshot(item.turnID);
				if (snapshot.base.sessionID !== item.sessionID) {
					throw new Error('The request does not belong to the owning conversation.');
				}

				const retained = cacheWorkflowSessionCommandRetry({
					kind: WorkflowSessionCommandRetryKind.ResolveTurnWait,
					sessionID: item.sessionID,
					subjectKey: `turn:${item.turnID}:wait:${item.waitID}`,
					command: {
						meta: workflowSessionBaseCommandMeta(snapshot.base.sessionRevision, snapshot.base.turn.revision),
						sessionID: item.sessionID,
						turnID: item.turnID,
						waitID: item.waitID,
						resolution: action.resolution,
						...(action.input === undefined ? {} : { input: action.input }),
					},
				});

				return executeCommandRetry(retained, 'Resolve response request');
			}

			const { item } = action;
			const snapshot = await workflowSessionAppAPI.getSessionSnapshot(item.sessionID);
			const execution = snapshot.workflow.executions.find(candidate => candidate.id === item.executionID);
			if (!execution) {
				throw new Error('The Workflow execution is unavailable.');
			}

			const retained = cacheWorkflowSessionCommandRetry({
				kind: WorkflowSessionCommandRetryKind.ResolveWorkflowWait,
				sessionID: item.sessionID,
				subjectKey: `execution:${item.executionID}:wait:${item.waitID}`,
				command: {
					meta: workflowExecutionCommandMeta(snapshot, execution),
					sessionID: item.sessionID,
					executionID: item.executionID,
					waitID: item.waitID,
					resolution: action.resolution,
					...(action.input === undefined ? {} : { response: action.input }),
				},
			});

			return executeCommandRetry(retained, 'Resolve Workflow request');
		},
		[executeCommandRetry]
	);

	const executeManualActionPlan = useCallback(
		async (plan: ManualActionPlan, waitForApprovalTransition = false) => {
			for (const batch of plan.toolBatches) {
				await executeTurnToolCallsForTab(plan.tabID, batch.turnID, batch.callIDs, true, waitForApprovalTransition);
			}

			for (const batch of plan.workflowBatches) {
				await executeWorkflowWorkItemsForTab(
					plan.tabID,
					batch.executionID,
					batch.workItemIDs,
					waitForApprovalTransition
				);
			}
		},
		[executeTurnToolCallsForTab, executeWorkflowWorkItemsForTab]
	);

	const discardApprovalRunPlans = useCallback(() => {
		setApprovalRunPlansByReviewKey(previous => (previous.size === 0 ? previous : new Map<string, ManualActionPlan>()));
	}, []);

	const removeApprovalRunPlan = useCallback((reviewKey: string) => {
		setApprovalRunPlansByReviewKey(previous => {
			if (!previous.has(reviewKey)) {
				return previous;
			}

			const next = new Map(previous);
			next.delete(reviewKey);
			return next;
		});
	}, []);

	const resolveReviewItem = useCallback(
		async (action: WorkflowSessionReviewAction) => {
			await resolveReviewItemCommand(action);

			const plan = approvalRunPlansByReviewKey.get(action.item.key);
			if (!plan) {
				return;
			}

			if (!approvalResolutionWasAccepted(action)) {
				removeApprovalRunPlan(action.item.key);
				return;
			}

			// The approval command is complete. Close the modal immediately,
			// retain the plan-backed chips, and wait for the backend action to
			// become executable without asking the user again.
			setReviewFocusKey(undefined);
			setReviewOpen(false);
			void executeManualActionPlan(plan, true)
				.catch((error: unknown) => {
					setSessionActionErrorState({
						tabId: plan.tabID,
						message: sessionActionErrorMessage(error),
					});
				})
				.finally(() => {
					removeApprovalRunPlan(action.item.key);
				});
		},
		[
			approvalRunPlansByReviewKey,
			executeManualActionPlan,
			removeApprovalRunPlan,
			resolveReviewItemCommand,
			setSessionActionErrorState,
			setReviewOpen,
		]
	);

	const openApprovalForPlan = useCallback(
		(item: WorkflowSessionReviewItem, plan: ManualActionPlan) => {
			setApprovalRunPlansByReviewKey(previous => {
				if (previous.get(item.key) === plan) {
					return previous;
				}

				const next = new Map(previous);
				// oxlint-disable-next-line unicorn/no-immediate-mutation
				next.set(item.key, plan);
				return next;
			});
			setComposerVisibleForTab(plan.tabID, true);
			setReviewFocusKey(item.key);
			setReviewOpen(true);
		},
		[setComposerVisibleForTab, setReviewFocusKey, setReviewOpen]
	);

	const requestToolRun = useCallback(
		(call: UIToolCall) => {
			if (!call.sessionOwner) {
				return;
			}

			const plan: ManualActionPlan = {
				tabID: activeTabId,
				toolBatches: [{ turnID: call.sessionOwner.turnID, callIDs: [call.id] }],
				workflowBatches: [],
				approvalItems: [],
				actionCount: 1,
			};
			const approval = manualApprovalItems.toolByCallID.get(call.id);

			if (approval) {
				openApprovalForPlan(approval, {
					...plan,
					approvalItems: [approval],
				});
				return;
			}

			runSessionAction(() => executeManualActionPlan(plan));
		},
		[activeTabId, executeManualActionPlan, manualApprovalItems.toolByCallID, openApprovalForPlan, runSessionAction]
	);

	const requestWorkflowWorkItemRun = useCallback(
		(item: WorkflowManualWorkItem) => {
			const plan: ManualActionPlan = {
				tabID: activeTabId,
				toolBatches: [],
				workflowBatches: [{ executionID: item.executionID, workItemIDs: [item.workItemID] }],
				approvalItems: [],
				actionCount: 1,
			};
			const approval = manualApprovalItems.workflowByWorkItemKey.get(workflowManualWorkItemKey(item));

			if (approval) {
				openApprovalForPlan(approval, {
					...plan,
					approvalItems: [approval],
				});
				return;
			}

			runSessionAction(() => executeManualActionPlan(plan));
		},
		[
			activeTabId,
			executeManualActionPlan,
			manualApprovalItems.workflowByWorkItemKey,
			openApprovalForPlan,
			runSessionAction,
		]
	);

	const runFastForward = useCallback(() => {
		if (!fastForwardPlan || fastForwardInFlightRef.current) {
			return;
		}

		if (fastForwardPlan.approvalItems.length > 0) {
			setBatchApprovalPlan(fastForwardPlan);
			return;
		}

		fastForwardInFlightRef.current = true;
		runSessionAction(async () => {
			try {
				await executeManualActionPlan(fastForwardPlan);
			} finally {
				fastForwardInFlightRef.current = false;
			}
		});
	}, [executeManualActionPlan, fastForwardPlan, runSessionAction, setBatchApprovalPlan]);

	const closeReview = useCallback(() => {
		discardApprovalRunPlans();
		setReviewFocusKey(undefined);
		setReviewOpen(false);
	}, [discardApprovalRunPlans, setReviewFocusKey, setReviewOpen]);

	const retryReviewItem = useCallback(
		async (item: WorkflowSessionReviewItem) => {
			const retained =
				item.owner === WorkflowSessionReviewOwner.Turn
					? findWorkflowSessionCommandRetry({
							kind: WorkflowSessionCommandRetryKind.ResolveTurnWait,
							sessionID: item.sessionID,
							subjectKey: `turn:${item.turnID}:wait:${item.waitID}`,
						})
					: findWorkflowSessionCommandRetry({
							kind: WorkflowSessionCommandRetryKind.ResolveWorkflowWait,
							sessionID: item.sessionID,
							subjectKey: `execution:${item.executionID}:wait:${item.waitID}`,
						});

			if (!retained) {
				throw new Error('There is no retained response command to retry.');
			}

			await executeCommandRetry(retained, 'Resolve response request');
			await workflowSessionAppAPI.refreshSession(item.sessionID);
		},
		[executeCommandRetry]
	);

	const retrySessionDeletion = useCallback(async () => {
		const tab = tabsRef.current.find(candidate => candidate.tabId === activeTabId);
		if (!tab?.sessionID) {
			throw new Error('The owning conversation is unavailable.');
		}

		const snapshot = await workflowSessionAppAPI.getSessionSnapshot(tab.sessionID);
		const closing = snapshot.closing;
		if (!closing?.retryable) {
			throw new Error('Deletion cannot be retried yet.');
		}

		const retryCommandID = closing.retryCommandID ?? closing.commandID;
		const existing = findWorkflowSessionCommandRetry({
			kind: WorkflowSessionCommandRetryKind.DeleteSession,
			sessionID: tab.sessionID,
		});
		const retained = (() => {
			if (existing?.commandID === retryCommandID) {
				return existing;
			}

			if (existing) {
				removeWorkflowSessionCommandRetry(existing.commandID);
			}

			return cacheWorkflowSessionCommandRetry({
				kind: WorkflowSessionCommandRetryKind.DeleteSession,
				sessionID: tab.sessionID,
				command: {
					meta: workflowSessionCommandMeta({
						id: retryCommandID,
						expectedBaseRevision: snapshot.base.session.revision,
						expectedWorkflowRevision: snapshot.workflow.workflowRevision,
					}),
					sessionID: tab.sessionID,
				},
			});
		})();

		await executeCommandRetry(retained, 'Retry deletion');
		await workflowSessionAppAPI.refreshSession(tab.sessionID);
	}, [activeTabId, executeCommandRetry, tabsRef]);

	const retryWorkflowWorkItem = useCallback(
		async (item: WorkflowManualWorkItem) => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === activeTabId);
			if (!tab?.sessionID) {
				throw new Error('The owning conversation is unavailable.');
			}

			const snapshot = await workflowSessionAppAPI.getSessionSnapshot(tab.sessionID);
			const execution = snapshot.workflow.executions.find(candidate => candidate.id === item.executionID);

			if (!execution) {
				throw new Error('The Workflow execution is unavailable.');
			}

			const command = {
				meta: workflowExecutionCommandMeta(snapshot, execution),
				sessionID: tab.sessionID,
				executionID: execution.id,
				workItemID: item.workItemID,
			};
			const retained = retainWorkflowSessionOperation(
				WorkflowSessionCommandRetryKind.RetryWorkItem,
				tab.sessionID,
				`execution:${execution.id}:work-item:${item.workItemID}:retry`,
				command.meta.id,
				() => workflowSessionAppAPI.retryWorkItem(command)
			);
			await executeCommandRetry(retained, 'Retry Workflow step');
		},
		[activeTabId, executeCommandRetry, retainWorkflowSessionOperation, tabsRef]
	);

	const registerWorkflowTrigger = useCallback(
		async (triggerName: string, replaceTriggerIDs?: string[]) => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === activeTabId);
			if (!tab?.sessionID) {
				throw new Error('The owning conversation is unavailable.');
			}

			const snapshot = await workflowSessionAppAPI.getSessionSnapshot(tab.sessionID);
			const selection = snapshot.selection
				? {
						workflow: snapshot.selection.workflow,
						...(snapshot.selection.bindings ? { bindings: snapshot.selection.bindings } : {}),
					}
				: undefined;

			const subjectKey = `register:${triggerName}:${replaceTriggerIDs?.join(',') ?? ''}`;
			const retained =
				findWorkflowSessionCommandRetry({
					kind: WorkflowSessionCommandRetryKind.RegisterTrigger,
					sessionID: tab.sessionID,
					subjectKey,
				}) ??
				cacheWorkflowSessionCommandRetry({
					kind: WorkflowSessionCommandRetryKind.RegisterTrigger,
					sessionID: tab.sessionID,
					subjectKey,
					command: {
						meta: workflowSessionCommandMeta({
							expectedBaseRevision: snapshot.base.session.revision,
							expectedWorkflowRevision: snapshot.workflow.workflowRevision,
							expectedBindingGeneration: snapshot.selection?.generation,
						}),
						sessionID: tab.sessionID,
						...(selection ? { workflowSelection: selection } : {}),
						configuration: snapshot.base.session.defaults,
						...(selection?.bindings ? { bindings: selection.bindings } : {}),
						triggerNames: [triggerName],
						...(replaceTriggerIDs?.length ? { replaceTriggerIDs } : {}),
					},
				});

			await executeCommandRetry(retained, 'Register workflow trigger');
			await workflowSessionAppAPI.refreshSession(tab.sessionID);
		},
		[activeTabId, executeCommandRetry, tabsRef]
	);

	const setWorkflowTriggerState = useCallback(
		async (triggerID: string, state: WorkflowTriggerRegistrationState) => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === activeTabId);
			if (!tab?.sessionID) {
				throw new Error('The owning conversation is unavailable.');
			}

			const snapshot = await workflowSessionAppAPI.getSessionSnapshot(tab.sessionID);
			const subjectKey = `state:${triggerID}:${state}`;
			const retained =
				findWorkflowSessionCommandRetry({
					kind: WorkflowSessionCommandRetryKind.SetTriggerState,
					sessionID: tab.sessionID,
					subjectKey,
				}) ??
				cacheWorkflowSessionCommandRetry({
					kind: WorkflowSessionCommandRetryKind.SetTriggerState,
					sessionID: tab.sessionID,
					subjectKey,
					command: {
						meta: workflowCommandMeta(snapshot.workflow.workflowRevision),
						sessionID: tab.sessionID,
						triggerID,
						state,
					},
				});

			await executeCommandRetry(retained, 'Update workflow trigger');
			await workflowSessionAppAPI.refreshSession(tab.sessionID);
		},
		[activeTabId, executeCommandRetry, tabsRef]
	);

	const removeWorkflowTrigger = useCallback(
		async (triggerID: string) => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === activeTabId);
			if (!tab?.sessionID) {
				throw new Error('The owning conversation is unavailable.');
			}

			const snapshot = await workflowSessionAppAPI.getSessionSnapshot(tab.sessionID);
			const subjectKey = `remove:${triggerID}`;
			const retained =
				findWorkflowSessionCommandRetry({
					kind: WorkflowSessionCommandRetryKind.RemoveTrigger,
					sessionID: tab.sessionID,
					subjectKey,
				}) ??
				cacheWorkflowSessionCommandRetry({
					kind: WorkflowSessionCommandRetryKind.RemoveTrigger,
					sessionID: tab.sessionID,
					subjectKey,
					command: {
						meta: workflowSessionCommandMeta({
							expectedBaseRevision: snapshot.base.session.revision,
							expectedWorkflowRevision: snapshot.workflow.workflowRevision,
						}),
						sessionID: tab.sessionID,
						triggerID,
					},
				});

			await executeCommandRetry(retained, 'Remove workflow trigger');
			await workflowSessionAppAPI.refreshSession(tab.sessionID);
		},
		[activeTabId, executeCommandRetry, tabsRef]
	);

	const disposeTabRuntime = useCallback(
		(tabId: string) => {
			disposeInputRuntime(tabId);
			disposeScrollRuntime(tabId);
		},
		[disposeInputRuntime, disposeScrollRuntime]
	);

	const openTemplateMenuForTab = useCallback(
		(tabId: string) => {
			revealComposerAndInvoke(tabId, input => {
				input.openTemplateMenu();
			});
		},
		[revealComposerAndInvoke]
	);
	const openToolMenuForTab = useCallback(
		(tabId: string) => {
			revealComposerAndInvoke(tabId, input => {
				input.openToolMenu();
			});
		},
		[revealComposerAndInvoke]
	);
	const openAttachmentMenuForTab = useCallback(
		(tabId: string) => {
			revealComposerAndInvoke(tabId, input => {
				input.openAttachmentMenu();
			});
		},
		[revealComposerAndInvoke]
	);
	const openSystemPromptMenuForTab = useCallback(
		(tabId: string) => {
			revealComposerAndInvoke(tabId, input => {
				input.openSystemPromptMenu();
			});
		},
		[revealComposerAndInvoke]
	);
	const openSkillsMenuForTab = useCallback(
		(tabId: string) => {
			revealComposerAndInvoke(tabId, input => {
				input.openSkillsMenu();
			});
		},
		[revealComposerAndInvoke]
	);
	const openMCPMenuForTab = useCallback(
		(tabId: string) => {
			revealComposerAndInvoke(tabId, input => {
				input.openMCPMenu();
			});
		},
		[revealComposerAndInvoke]
	);
	const openWorkspaceMenuForTab = useCallback(
		(tabId: string) => {
			revealComposerAndInvoke(tabId, input => {
				input.openWorkspaceMenu();
			});
		},
		[revealComposerAndInvoke]
	);

	useImperativeHandle(
		ref,
		() => ({
			disposeTabRuntime,
			resetComposerForNewConversation,
			hideComposer: tabId => {
				setComposerVisibleForTab(tabId, false);
			},
			restoreComposerFromSessionConfiguration: restoreSessionConfiguration,
			applyWorkflowStarter: applyWorkflowStarterToComposer,
			focusInput: focusComposerForTab,
			openTemplateMenu: openTemplateMenuForTab,
			openToolMenu: openToolMenuForTab,
			openAttachmentMenu: openAttachmentMenuForTab,
			openSystemPromptMenu: openSystemPromptMenuForTab,
			openSkillsMenu: openSkillsMenuForTab,
			openMCPMenu: openMCPMenuForTab,
			openWorkspaceMenu: openWorkspaceMenuForTab,
			requestStopResponse: requestStopResponseForTab,
			setScrollTopForTab,
			resetScrollToTop,
			getScrollTopByTabSnapshot,
		}),
		[
			applyWorkflowStarterToComposer,
			disposeTabRuntime,
			focusComposerForTab,
			getScrollTopByTabSnapshot,
			openAttachmentMenuForTab,
			openSystemPromptMenuForTab,
			openSkillsMenuForTab,
			openMCPMenuForTab,
			openWorkspaceMenuForTab,
			openTemplateMenuForTab,
			openToolMenuForTab,
			requestStopResponseForTab,
			restoreSessionConfiguration,
			resetComposerForNewConversation,
			resetScrollToTop,
			setComposerVisibleForTab,
			setScrollTopForTab,
		]
	);

	const revealPublishedMessage = useCallback((messageIDs: readonly string[]) => {
		for (const messageID of messageIDs) {
			const element = document.querySelector<HTMLElement>(`[data-workflow-message-id="${CSS.escape(messageID)}"]`);
			if (element) {
				element.scrollIntoView({ block: 'center', behavior: 'auto' });
				element.focus({ preventScroll: true });
				return;
			}
		}
	}, []);

	const prepareHistoricalExecutionReuse = useCallback(
		async (executionID: string) => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === activeTabId);
			if (!tab?.sessionID) {
				throw new Error('The owning conversation is unavailable.');
			}

			const snapshot = await workflowSessionAppAPI.getSessionSnapshot(tab.sessionID);
			const execution = snapshot.workflow.executions.find(candidate => candidate.id === executionID);
			if (!execution?.origin) {
				throw new Error('The accepted execution settings are unavailable.');
			}

			const entry = await workflowSessionAppAPI.getWorkflowEntryDescription({
				sessionID: tab.sessionID,
			});

			setExecutionDetails(current =>
				current?.tabId === activeTabId && current.executionID === executionID ? null : current
			);
			setReuseExecutionState({ executionID, entry });
		},
		[activeTabId, tabsRef, setReuseExecutionState, setExecutionDetails]
	);

	const reuseExecutionSettings = useCallback(
		async (executionID: string) => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === activeTabId);
			if (!tab?.sessionID) {
				throw new Error('The owning conversation is unavailable.');
			}

			const snapshot = await workflowSessionAppAPI.getSessionSnapshot(tab.sessionID);
			const execution = snapshot.workflow.executions.find(candidate => candidate.id === executionID);
			const presentation = snapshot.presentation.executions.find(candidate => candidate.executionID === executionID);
			if (!execution?.origin || !presentation?.invocation) {
				throw new Error('The accepted execution settings are unavailable.');
			}

			const sourceMessage = execution.origin.inputMessageID
				? snapshot.base.session.conversation.messages.find(message => message.id === execution.origin?.inputMessageID)
				: undefined;
			const workflowSelection: WorkflowSelectionRequest = {
				workflow: {
					rootID: execution.origin.workflow.rootID,
					artifactID: execution.origin.workflow.artifactID,
					expectedRevision: execution.origin.workflow.revision,
					expectedDigest: execution.origin.workflow.digest,
				},
				...(execution.origin.bindings ? { bindings: execution.origin.bindings } : {}),
			};
			const entry = await workflowSessionAppAPI.getWorkflowEntryDescription({
				sessionID: tab.sessionID,
				selection: workflowSelection,
			});
			const primaryDestination = entry.input?.primaryTextDestination;
			const primaryText =
				primaryDestination === undefined || primaryDestination === null
					? undefined
					: jsonPointerValue(presentation.invocation.input, primaryDestination);

			const loaded = loadExternalMessageForTab(tab.tabId, {
				text: sourceMessage?.text ?? (typeof primaryText === 'string' ? primaryText : ''),
				sessionConfiguration: presentation.invocation.configuration,
				attachmentHandles: sourceMessage?.attachments,
				workflowSelection,
				workflowData: presentation.invocation.input,
				workflowDestinationOverrides: presentation.invocation.destinationOverrides,
				workflowLimits: {
					turn: presentation.invocation.turnLimits,
					execution: presentation.invocation.executionLimits,
				},
			});

			if (!loaded) {
				throw new Error('The execution settings could not be restored into the composer.');
			}

			setReuseExecutionState(null);
			focusComposerForTab(tab.tabId);
		},
		[activeTabId, focusComposerForTab, loadExternalMessageForTab, tabsRef, setReuseExecutionState]
	);

	const itemContent = useCallback(
		(
			item: WorkflowTimelineItem,
			index: number,
			turnContextMessage: UIConversationMessage | undefined,
			diffCandidatePaths: string[] | undefined,
			diffCandidatePathsReady: boolean,
			deferRichRendering: boolean
		) => {
			const executionID =
				item.kind === 'activity'
					? item.activity.executionID
					: activeWorkflowSnapshot
						? workflowExecutionIDForMessage(activeWorkflowSnapshot, item.message)
						: undefined;
			const executionPresentation = executionID
				? activeWorkflowSnapshot?.presentation.executions.find(presentation => presentation.executionID === executionID)
				: undefined;
			const resultPublished =
				executionPresentation?.publications?.some(
					publication => publication.state === WorkflowConversationPublicationState.Delivered
				) ?? false;
			const publishedMessageIDs =
				executionPresentation?.publications?.flatMap(publication =>
					publication.state === WorkflowConversationPublicationState.Delivered ? (publication.messageIDs ?? []) : []
				) ?? [];
			const messageWorkflowActivity =
				item.kind === 'message' && executionPresentation
					? messageWorkflowActivityFromExecution(executionPresentation)
					: undefined;
			if (item.kind === 'activity') {
				const turn = activeTab?.sessionSnapshot?.turns.find(
					candidate => candidate.id === item.activity.turnID && candidate.scope.isolated
				);
				return (
					<WorkflowActivityCard
						activity={item.activity}
						resultPublished={resultPublished}
						onViewPublishedContent={
							publishedMessageIDs.length > 0
								? () => {
										revealPublishedMessage(publishedMessageIDs);
									}
								: undefined
						}
						onUseResultInMessage={
							item.activity.origin === WorkflowTimelineActivityOrigin.Result &&
							executionPresentation?.result?.present &&
							executionPresentation.result.value !== undefined &&
							executionID
								? () => {
										runSessionAction(() => openExecutionResultInMessage(executionID));
									}
								: undefined
						}
						onPublishResult={
							item.activity.origin === WorkflowTimelineActivityOrigin.Result && executionID
								? () => {
										runSessionAction(() => publishExecutionResult(executionID));
									}
								: undefined
						}
						execution={
							item.activity.origin === WorkflowTimelineActivityOrigin.Execution ? executionPresentation : undefined
						}
						onInspectExecution={
							executionID
								? () => {
										setExecutionDetails({ tabId: activeTabId, executionID });
									}
								: undefined
						}
						onToggleExecutionPause={
							executionID
								? () => {
										runSessionAction(() => toggleExecutionPause(executionID));
									}
								: undefined
						}
						onCancelExecution={
							executionID
								? () => {
										setExecutionCancellationConfirmation({ tabId: activeTabId, executionID });
									}
								: undefined
						}
						onOpenReview={() => {
							setReviewOpen(true);
						}}
					>
						{turn && activeTab?.sessionSnapshot ? (
							<WorkflowTurnActivity
								snapshot={activeTab.sessionSnapshot}
								turn={turn}
								actions={activeActions}
								onTogglePause={() => {
									runSessionAction(() => toggleResponsePause(turn.id));
								}}
								onStop={() => {
									requestStopTurnForTab(activeTabId, turn.id);
								}}
								onContinue={() => {
									openParticipantContinuation(turn.id);
								}}
							/>
						) : null}
					</WorkflowActivityCard>
				);
			}

			const { message } = item;
			const isAssistant = message.role === RoleEnum.Assistant;
			const pendingSubmission = activeTab?.pendingSubmission;
			const isPendingSubmissionMessage = message.id === pendingSubmission?.id;
			const submittedAt = activeTab?.responseStartedAtByMessageID?.[message.id];
			const waitingForOperation =
				message.role === RoleEnum.User &&
				submittedAt !== undefined &&
				activeTab?.isBusy &&
				!activeTab.sessionSnapshot?.turns.some(turn =>
					turn.modelOperations?.some(candidate => candidate.current.id === message.id)
				);
			const rowIsBusy =
				isPendingSubmissionMessage || waitingForOperation || (isAssistant && activeStreamingIDs.has(message.id));
			const responseTiming = isAssistant
				? responseTimingByMessageID.get(message.id)
				: isPendingSubmissionMessage && pendingSubmission
					? { startedAt: pendingSubmission.createdAt }
					: waitingForOperation
						? { startedAt: submittedAt }
						: undefined;
			const operation = modelOperationForMessage(activeTab?.sessionSnapshot, message.modelOperationID);
			const modelSettings = streamingModelSettings(operation);
			const streamingContext: MessageStreamingContext | undefined =
				isPendingSubmissionMessage && pendingSubmission
					? {
							statusLabel: pendingSubmissionStatusLabel(pendingSubmission),
						}
					: waitingForOperation
						? { statusLabel: 'Waiting for response' }
						: rowIsBusy && !composerVisible
							? {
									workflowName: workflowNameForOperation(activeWorkflowSnapshot, message.modelOperationID),
									modelName:
										message.operationResolution?.model?.used?.displayName ??
										operation?.preparation.resolution.model?.used?.displayName,
									...(modelSettings.length > 0 ? { settings: modelSettings } : {}),
								}
							: undefined;

			return (
				<ConversationMessageRow
					message={message}
					isBusy={rowIsBusy}
					isEditing={activeEditingMessageId === message.id}
					turnContextMessage={turnContextMessage}
					deferRichRendering={deferRichRendering}
					tabId={activeTabId}
					onEditMessage={beginEditMessageAndShowComposer}
					diffCandidatePaths={diffCandidatePaths}
					diffCandidatePathsReady={diffCandidatePathsReady}
					responseTiming={responseTiming}
					streamingContext={streamingContext}
					workflowActivity={messageWorkflowActivity}
					onInspectWorkflow={
						executionID
							? () => {
									setExecutionDetails({ tabId: activeTabId, executionID });
								}
							: undefined
					}
				/>
			);
		},
		[
			activeTabId,
			activeStreamingIDs,
			responseTimingByMessageID,
			activeWorkflowSnapshot,
			activeEditingMessageId,
			beginEditMessageAndShowComposer,
			activeTab,
			activeActions,
			revealPublishedMessage,
			publishExecutionResult,
			openExecutionResultInMessage,
			requestStopTurnForTab,
			toggleResponsePause,
			setExecutionDetails,
			runSessionAction,
			openParticipantContinuation,
			toggleExecutionPause,
			setExecutionCancellationConfirmation,
			setReviewOpen,
			composerVisible,
		]
	);

	const mountedInputTabs = useMemo(
		() => tabs.filter(tab => tab.tabId === selectedTabId || tab.isBusy || mountedInputTabIds.has(tab.tabId)),
		[mountedInputTabIds, selectedTabId, tabs]
	);

	useEffect(() => {
		const isEditableTarget = (target: EventTarget | null): boolean => {
			if (!(target instanceof HTMLElement)) {
				return false;
			}
			if (target.closest('[data-disable-chat-shortcuts="true"]')) {
				return true;
			}
			if (target.isContentEditable) {
				return true;
			}
			const tag = target.tagName.toLowerCase();
			return tag === 'input' || tag === 'textarea' || tag === 'select';
		};

		const hasOpenModal = () => Boolean(document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]'));

		const onKeyDown = (event: KeyboardEvent) => {
			if (event.defaultPrevented) {
				return;
			}
			if (event.altKey || event.ctrlKey || event.metaKey) {
				return;
			}
			if (event.key !== 'PageUp' && event.key !== 'PageDown') {
				return;
			}
			if (hasOpenModal()) {
				return;
			}
			if (isEditableTarget(event.target)) {
				return;
			}

			event.preventDefault();
			scrollActivePageBy(event.key === 'PageDown' ? 1 : -1);
		};

		window.addEventListener('keydown', onKeyDown);
		return () => {
			window.removeEventListener('keydown', onKeyDown);
		};
	}, [scrollActivePageBy]);

	return (
		<>
			<div className="relative row-start-2 row-end-3 mt-2 min-h-0">
				<div
					ref={setScrollContainerRef}
					onScroll={handleScroll}
					className="size-full overscroll-contain pt-4 pb-1"
					style={{ scrollbarGutter: 'stable both-edges', overflowAnchor: 'none', overflowY: 'auto' }}
				>
					<div className="mx-auto w-19/20 pb-4">
						<div ref={setScrollContentRef}>
							{activeTabIsHydrating && messageCount === 0 ? (
								<div className="flex min-h-128 items-center justify-center py-8">
									<span className="loading loading-dots loading-md" aria-label="Loading conversation" />
								</div>
							) : (
								<ConversationMessageList
									key={`${activeTabId}:${activeTab?.conversation.id ?? ''}`}
									items={timelineItems}
									messages={messages}
									renderItem={itemContent}
									deferRichWork={activeTabIsHydrating}
								/>
							)}
						</div>
						{composerVisible && composerPanelHeight > 0 ? (
							<div aria-hidden="true" style={{ height: composerPanelHeight + FLOATING_COMPOSER_SCROLL_CLEARANCE }} />
						) : null}
						<div ref={setScrollFooterRef} className="h-px w-full" data-chat-scroll-footer aria-hidden="true" />
					</div>
				</div>

				<div className="pointer-events-none absolute top-3 right-3 z-30">
					<fieldset
						className="bg-base-200/95 pointer-events-auto flex flex-col items-center gap-1 rounded-2xl p-1"
						aria-label="Chat actions"
					>
						<HoverTip content={`${workflowSessionLabels.export} as JSON`} placement="left">
							<DownloadButton
								language="json"
								valueFetcher={getConversationForExport}
								size={18}
								fileprefix="conversation"
								className={conversationUtilityActionButtonClasses}
								aria-label={workflowSessionLabels.export}
								title={workflowSessionLabels.export}
								disabled={!activeTab?.sessionID || activeTabIsHydrating}
							/>
						</HoverTip>
						<ConversationDetailsMenu
							key={`details:${activeTabId}:${activeTab?.sessionID ?? ''}`}
							executions={activeWorkflowSnapshot?.presentation.executions ?? []}
							onInspectExecution={executionID => {
								setExecutionDetails({ tabId: activeTabId, executionID });
							}}
						/>
					</fieldset>
				</div>

				<div className="pointer-events-none absolute top-14 right-3 bottom-3 z-30 flex flex-col justify-end">
					<div className="app-scrollbar-thin bg-base-200/95 pointer-events-auto flex max-h-full flex-col items-center gap-2 overflow-y-auto overscroll-contain rounded-2xl p-1">
						<nav
							className="border-base-content/15 flex shrink-0 flex-col items-center gap-1 border-b pb-2"
							aria-label={workflowSessionLabels.navigation}
						>
							<HoverTip content="Scroll to top" placement="left">
								<ButtonScrollToTop
									onScrollToTop={scrollActiveToTop}
									iconSize={20}
									show
									disabled={isAtTop}
									className={conversationUtilityActionButtonClasses}
								/>
							</HoverTip>
							<HoverTip content="Previous message" placement="left">
								<button
									type="button"
									disabled={!canJumpToPreviousMessage}
									className={conversationUtilityActionButtonClasses}
									onClick={scrollActiveToPreviousMessage}
									aria-label="Jump to previous message"
								>
									<FiChevronUp size={20} />
								</button>
							</HoverTip>
							<HoverTip content="Next message" placement="left">
								<button
									type="button"
									disabled={!canJumpToNextMessage}
									className={conversationUtilityActionButtonClasses}
									onClick={scrollActiveToNextMessage}
									aria-label="Jump to next message"
								>
									<FiChevronDown size={20} />
								</button>
							</HoverTip>
							<HoverTip content="Scroll to bottom" placement="left">
								<ButtonScrollToBottom
									onScrollToBottom={scrollActiveToBottom}
									iconSize={20}
									show
									disabled={isAtBottom}
									className={conversationUtilityActionButtonClasses}
								/>
							</HoverTip>
						</nav>

						{showWorkflowControlGroup ? (
							<section
								className="border-base-content/15 flex shrink-0 flex-col items-center gap-1 border-b pb-2"
								aria-label="Workflow controls"
							>
								{canManageWorkflowTriggers ? (
									<ConversationActionButton
										label="Manage workflow triggers"
										disabled={activeTabIsHydrating || activeAdmissionClosed}
										onClick={() => {
											setOpenTriggersKey(activeWorkflowTriggerKey);
										}}
									>
										<FiClock size={20} />
									</ConversationActionButton>
								) : null}

								<WorkflowRuntimeControls
									group="workflow"
									disabled={activeTabIsHydrating || activeAdmissionClosed || Boolean(activeEditingMessageId)}
									execution={activeForegroundExecution}
									turn={activeTurn}
									actions={activeActions}
									showAutomation={false}
									automationHeld={automationHoldEnabled}
									onToggleWorkflowPause={() => {
										runSessionAction(toggleExecutionPause);
									}}
									onCancelExecution={() => {
										requestStopResponseForTab(activeTabId);
									}}
									onToggleResponsePause={() => {
										runSessionAction(toggleResponsePause);
									}}
									onStopResponse={() => {
										requestStopTurnForTab(activeTabId);
									}}
									onToggleAutomation={() => {
										runSessionAction(toggleAutomationHold);
									}}
								/>
							</section>
						) : null}

						<section className="flex shrink-0 flex-col items-center gap-1" aria-label="Execution controls">
							<WorkflowRuntimeControls
								disabled={!showStopRunControl || activeAdmissionClosed}
								execution={activeForegroundExecution}
								turn={activeTurn}
								actions={activeActions}
								showAutomation={showAutomationRunControl}
								automationHeld={automationHoldEnabled}
								onToggleWorkflowPause={() => {
									runSessionAction(toggleExecutionPause);
								}}
								onCancelExecution={() => {
									requestStopResponseForTab(activeTabId);
								}}
								onToggleResponsePause={() => {
									runSessionAction(toggleResponsePause);
								}}
								onStopResponse={() => {
									requestStopTurnForTab(activeTabId);
								}}
								onToggleAutomation={() => {
									runSessionAction(toggleAutomationHold);
								}}
							/>

							<HoverTip
								content={
									composerAttentionLabel ?? sideRunStatus ?? (composerVisible ? 'Hide composer' : 'Open composer')
								}
								placement="left"
							>
								<button
									ref={composerToggleButtonRef}
									type="button"
									disabled={!activeTabId || activeAdmissionClosed || activeTabIsHydrating}
									className={`${conversationActionButtonClasses} ${composerNeedsAttention ? 'border-warning bg-warning/20 text-warning' : ''}`}
									onClick={() => {
										if (!activeTabId) {
											return;
										}

										if (composerVisible) {
											setComposerVisibleForTab(activeTabId, false);
											window.requestAnimationFrame(() => {
												composerToggleButtonRef.current?.focus({ preventScroll: true });
											});
											return;
										}

										openComposerForNewRequest(activeTabId);
									}}
									aria-label={
										composerAttentionLabel
											? `${composerAttentionLabel} ${composerVisible ? 'Hide composer' : 'Open composer'}`
											: composerVisible
												? 'Hide composer'
												: 'Open composer'
									}
									aria-pressed={composerVisible}
								>
									{composerVisible ? <FiMinimize2 size={24} /> : <FiEdit size={24} />}
								</button>
							</HoverTip>
						</section>
					</div>
				</div>

				<div className="pointer-events-none absolute inset-y-3 right-8 left-0 z-20 flex items-end justify-center">
					<div
						ref={setComposerPanelElement}
						role={composerVisible ? 'region' : undefined}
						aria-label={composerVisible ? 'Message composer' : undefined}
						aria-hidden={composerVisible ? undefined : true}
						className={[
							'pointer-events-auto max-h-full w-11/12 min-w-0 xl:w-5/6',
							composerVisible
								? 'app-scrollbar-thin border-base-content/20 bg-base-100 ring-base-100/30 overflow-y-auto rounded-2xl border shadow-none ring-1'
								: 'overflow-hidden',
						].join(' ')}
					>
						{activeAdmissionClosed ? (
							<div className="alert alert-warning mx-4 mt-3 flex flex-wrap items-center gap-3 rounded-xl text-sm">
								<span className="min-w-0 flex-1 wrap-break-word">
									{workflowSessionClosingMessage(activeWorkflowSnapshot) ??
										(activeTab?.sessionLifecycle === UIWorkflowSessionViewLifecycle.Initializing
											? 'This conversation is still being initialized.'
											: 'This conversation is unavailable for new messages.')}
								</span>
								{activeWorkflowSnapshot?.closing?.retryable ? (
									<button
										type="button"
										className="btn btn-warning btn-xs rounded-lg"
										onClick={() => {
											runSessionAction(retrySessionDeletion);
										}}
									>
										Retry deletion
									</button>
								) : null}
							</div>
						) : null}
						{mountedInputTabs.map(tab =>
							(() => {
								const continuationTargetTurnID =
									tab.tabId === activeTabId && validParticipantContinuationTarget?.tabId === tab.tabId
										? validParticipantContinuationTarget.turnID
										: undefined;
								const tabTurn = tab.sessionSnapshot
									? continuationTargetTurnID
										? tab.sessionSnapshot.turns.find(turn => turn.id === continuationTargetTurnID)
										: selectedSessionTurn(tab.sessionSnapshot, tab.activeTurnID)
									: undefined;
								const tabActions = [
									...(tab.workflowSessionSnapshot?.presentation.actions ?? []),
									...(tab.workflowSessionSnapshot?.presentation.executions.flatMap(execution => execution.actions) ??
										[]),
								];
								const suppressRuntimeActivity =
									Boolean(tab.editingMessageId) || tab.isHydrating || !(tab.isLoaded ?? true);
								const activity = suppressRuntimeActivity
									? undefined
									: tab.tabId === activeTabId && continuationTargetTurnID === undefined
										? activeSessionToolActivity
										: tab.sessionSnapshot
											? projectSessionTurnToolActivity(tab.sessionSnapshot, tabTurn, tabActions)
											: undefined;
								const composerState = getSessionTurnComposerState(
									tabTurn,
									(activity?.outputs.length ?? 0) > 0,
									tabActions
								);
								const allowContinuationInput = !suppressRuntimeActivity && composerState.canStageContinuationInput;
								const continuationCanContinue = !suppressRuntimeActivity && composerState.canComposeContinuationInput;
								const acceptedContinuation =
									!suppressRuntimeActivity && composerState.hasStagedContinuation ? tabTurn?.continuation : undefined;
								const admissionClosed =
									tab.sessionLifecycle === UIWorkflowSessionViewLifecycle.Closing ||
									tab.sessionLifecycle === UIWorkflowSessionViewLifecycle.Deleted ||
									tab.sessionLifecycle === UIWorkflowSessionViewLifecycle.Initializing ||
									tab.sessionLifecycle === UIWorkflowSessionViewLifecycle.Unavailable ||
									workflowSessionIsClosing(tab.workflowSessionSnapshot);

								return (
									<TabInputPane
										key={tab.tabId}
										tabId={tab.tabId}
										tabID={tab.tabId}
										sessionID={tab.isPersisted ? tab.sessionID : undefined}
										active={tab.tabId === selectedTabId}
										visible={tab.tabId === selectedTabId && composerVisible}
										isGenerating={turnHasGeneratingModelOperation(tabTurn)}
										isHydrating={tab.isHydrating || !(tab.isLoaded ?? true)}
										conversationError={
											sessionActionErrorState?.tabId === tab.tabId ? sessionActionErrorState.message : tab.runtimeError
										}
										conversationNotice={admissionClosed ? undefined : tab.runtimeNotice}
										preparationFailure={tab.preparationFailure}
										onDismissConversationError={() => {
											setSessionActionErrorState(current => (current?.tabId === tab.tabId ? null : current));
											updateTab(tab.tabId, current => ({
												...current,
												runtimeError: undefined,
												preparationFailure: undefined,
											}));
										}}
										allowContinuationInput={allowContinuationInput}
										isAdmissionClosed={admissionClosed}
										continuationTargetTurnID={continuationTargetTurnID}
										continuationTargetLabel={continuationTargetTurnID ? 'participant response' : undefined}
										continuationCanContinue={continuationCanContinue}
										acceptedContinuation={acceptedContinuation}
										editingMessageId={tab.editingMessageId}
										setInputRef={setInputRef}
										shortcutConfig={shortcutConfig}
										onContinueAcceptedContinuation={() => {
											if (tab.tabId !== activeTabId) {
												return;
											}
											runSessionAction(() => continueAcceptedContinuationForTab(tab.tabId, continuationTargetTurnID));
										}}
										sendMessage={sendMessageForTab}
										sendContinuation={stageContinuationForTab}
										cancelEditing={cancelEditingForTab}
										onSubmissionStarted={hideComposerAfterSubmission}
										onSubmissionFailed={showComposerAfterSubmissionFailure}
										canContinueWithoutDraft={continuationCanContinue && composerState.canContinueWithoutDraft}
										approvalToolCallIDs={tab.tabId === activeTabId ? toolApprovalCallIDs : EMPTY_STRING_SET}
										approvalWorkflowWorkItemKeys={
											tab.tabId === activeTabId ? workflowApprovalWorkItemKeys : EMPTY_STRING_SET
										}
										onRequestToolApproval={requestToolRun}
										onRequestWorkflowApproval={requestWorkflowWorkItemRun}
										fastForwardActionCount={tab.tabId === activeTabId ? (fastForwardPlan?.actionCount ?? 0) : 0}
										fastForwardApprovalCount={
											tab.tabId === activeTabId ? (fastForwardPlan?.approvalItems.length ?? 0) : 0
										}
										onFastForward={runFastForward}
										sessionToolCalls={activity?.calls ?? []}
										sessionToolOutputs={activity?.outputs ?? []}
										onRunSessionToolCall={call => {
											if (tab.tabId !== activeTabId) {
												return;
											}
											requestToolRun(call);
										}}
										onRetrySessionToolCall={call => {
											if (tab.tabId !== activeTabId) {
												return;
											}
											runSessionAction(() => retrySessionToolCall(call));
										}}
										onSkipSessionToolCall={call => {
											if (tab.tabId !== activeTabId) {
												return;
											}
											runSessionAction(() => skipSessionToolCall(call));
										}}
										onCompleteSessionToolCallAsError={call => {
											if (tab.tabId !== activeTabId) {
												return;
											}
											runSessionAction(() => completeSessionToolCallAsError(call));
										}}
										stagedAppContextUpdateCount={tab.tabId === activeTabId ? stagedAppContextUpdateCount : 0}
										onDiscardStagedAppContext={() => {
											runSessionAction(clearStagedAppContext);
										}}
										reviewItemCount={tab.tabId === activeTabId ? reviewItems.length : 0}
										onOpenReview={() => {
											setReviewOpen(true);
										}}
										workflowManualItems={tab.tabId === activeTabId ? workflowManualItems : []}
										onExecuteWorkflowWorkItem={item => {
											requestWorkflowWorkItemRun(item);
										}}
										onRetryWorkflowWorkItem={item => {
											runSessionAction(() => retryWorkflowWorkItem(item));
										}}
										workflowSelection={tab.workflowSessionSnapshot?.selection}
										onPersistWorkflowDestinationPreferences={(selection, overrides) =>
											persistWorkflowDestinationPreferencesForTab(tab.tabId, selection, overrides)
										}
									/>
								);
							})()
						)}
					</div>
				</div>
			</div>

			<DeleteConfirmationModal
				isOpen={turnCancellationConfirmationOpen}
				onClose={() => {
					setTurnCancellationConfirmation(null);
				}}
				onConfirm={confirmCancelTurn}
				title="Stop current response?"
				message="Partial output already received remains in the conversation. Stop this response?"
				confirmButtonText="Stop response"
			/>
			<DeleteConfirmationModal
				isOpen={executionCancellationConfirmationOpen}
				onClose={() => {
					setExecutionCancellationConfirmation(null);
				}}
				onConfirm={confirmCancelExecution}
				title="Cancel execution?"
				message={executionCancellationMessage(
					executionBeingCancelled,
					executionCancellationSnapshot?.workflow.executions ?? []
				)}
				confirmButtonText="Cancel execution"
			/>

			{activeTab?.sessionSnapshot && inspectedExecution ? (
				<WorkflowExecutionDetailsModal
					isOpen
					execution={inspectedExecution}
					executions={activeWorkflowSnapshot?.workflow.executions ?? []}
					activities={activeWorkflowSnapshot?.workflow.activities ?? []}
					base={activeTab.sessionSnapshot}
					presentation={inspectedExecutionPresentation}
					triggerDisplayName={inspectedExecutionTriggerDisplayName}
					isForeground={inspectedExecution.id === activeWorkflowSnapshot?.foregroundExecutionID}
					actions={activeActions}
					onToggleResponsePause={turnID => {
						runSessionAction(() => toggleResponsePause(turnID));
					}}
					onStopResponse={turnID => {
						requestStopTurnForTab(activeTabId, turnID);
					}}
					onContinueResponse={openParticipantContinuation}
					onClose={() => {
						setExecutionDetails(null);
					}}
					onInspectExecution={executionID => {
						setExecutionDetails({ tabId: activeTabId, executionID });
					}}
					onTogglePause={() => {
						runSessionAction(() => toggleExecutionPause(inspectedExecution.id));
					}}
					onCancel={() => {
						setExecutionDetails(null);
						setExecutionCancellationConfirmation({
							tabId: activeTabId,
							executionID: inspectedExecution.id,
						});
					}}
					onOpenReview={() => {
						setExecutionDetails(null);
						setReviewOpen(true);
					}}
					onExecute={item => {
						requestWorkflowWorkItemRun(item);
					}}
					onRetry={item => {
						runSessionAction((): Promise<void> => {
							return retryWorkflowWorkItem(item);
						});
					}}
					onUseResultInMessage={() => {
						runSessionAction(() => openExecutionResultInMessage(inspectedExecution.id));
					}}
					onReuseExecution={() => {
						runSessionAction(() => prepareHistoricalExecutionReuse(inspectedExecution.id));
					}}
					onPublishResult={() => {
						runSessionAction(() => publishExecutionResult(inspectedExecution.id));
					}}
				/>
			) : null}

			{historicalReuse ? (
				<WorkflowHistoricalSettingsComparisonModal
					isOpen
					execution={historicalReuse.execution}
					entry={historicalReuse.entry}
					sourceMessage={historicalReuseSourceMessage}
					onClose={() => {
						setReuseExecutionState(null);
					}}
					onPrepareDraft={() => {
						runSessionAction(() => reuseExecutionSettings(historicalReuse.execution.id));
					}}
				/>
			) : null}

			<WorkflowSessionReviewModal
				key={`review:${activeTabId}`}
				isOpen={reviewOpen}
				items={reviewItems}
				focusItemKey={reviewFocusKey}
				onClose={() => {
					closeReview();
				}}
				onResolve={resolveReviewItem}
				onRetryRetained={item => {
					return retryReviewItem(item);
				}}
			/>

			<ModalConfirmDialog
				isOpen={batchApprovalPlan !== null}
				onClose={() => {
					setBatchApprovalPlan(null);
				}}
				title="Approve once and run pending actions?"
				description="This approves only the currently captured Tool, MCP Tool, and manual Workflow requests."
				message={
					batchApprovalPlan ? (
						<p>
							Approve {batchApprovalPlan.approvalItems.length} request
							{batchApprovalPlan.approvalItems.length === 1 ? '' : 's'} once, then run {batchApprovalPlan.actionCount}{' '}
							pending action
							{batchApprovalPlan.actionCount === 1 ? '' : 's'} and continue each affected response.
						</p>
					) : undefined
				}
				confirmLabel="Approve once, run all"
				confirmTone="warning"
				onConfirm={async () => {
					const plan = batchApprovalPlan;
					// Remove the modal before network work starts. The action
					// rows remain visible until their authoritative state moves.
					setBatchApprovalPlan(null);
					if (!plan) {
						return;
					}

					if (fastForwardInFlightRef.current) {
						return;
					}

					fastForwardInFlightRef.current = true;
					setSessionActionErrorState(null);

					try {
						// These commands share revision preconditions. Keep
						// them ordered, then execute only the captured action
						// IDs after their approval state becomes available.
						for (const item of plan.approvalItems) {
							await resolveReviewItemCommand(approveOnceReviewAction(item));
						}
						await executeManualActionPlan(plan, plan.approvalItems.length > 0);
					} catch (error) {
						setSessionActionErrorState({
							tabId: plan.tabID,
							message: sessionActionErrorMessage(error),
						});
					} finally {
						fastForwardInFlightRef.current = false;
					}
				}}
			/>

			{canManageWorkflowTriggers && activeWorkflowSnapshot && activeTab?.sessionID ? (
				<WorkflowTriggersModal
					key={`triggers:${activeWorkflowTriggerKey}`}
					isOpen={triggersOpen}
					sessionID={activeTab.sessionID}
					snapshot={activeWorkflowSnapshot}
					onClose={() => {
						setOpenTriggersKey(undefined);
					}}
					onRegister={(triggerName, replaceTriggerIDs) => {
						runSessionAction(() => registerWorkflowTrigger(triggerName, replaceTriggerIDs));
					}}
					onSetState={(triggerID, state) => {
						runSessionAction(() => setWorkflowTriggerState(triggerID, state));
					}}
					onRemove={triggerID => {
						runSessionAction(() => removeWorkflowTrigger(triggerID));
					}}
				/>
			) : null}
		</>
	);
}

export const ConversationArea = memo(
	forwardRef<ConversationAreaHandle, ConversationAreaProps>(ConversationAreaInner),
	areConversationAreaPropsEqual
);
