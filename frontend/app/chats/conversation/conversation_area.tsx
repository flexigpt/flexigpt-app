import type { ComponentProps, ReactNode, Ref } from 'react';
import {
	forwardRef,
	memo,
	startTransition,
	useCallback,
	useEffect,
	useImperativeHandle,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from 'react';
import { FiChevronDown, FiChevronUp, FiEdit, FiMinimize2 } from 'react-icons/fi';

import type { Attachment } from '@/spec/attachment';
import type { SessionConfiguration, Turn } from '@/spec/session/base';
import type { SessionToolCall } from '@/spec/session/base_tool';
import type { UIConversation, UIConversationMessage } from '@/spec/session/ui_conversation';
import type { UIToolCall } from '@/spec/session/ui_tool';
import type { WorkflowExecution, WorkflowTriggerRegistrationState } from '@/spec/session/workflow';
import type { WorkflowSelectionRequest } from '@/spec/session/workflow_base';
import { RoleEnum } from '@/spec/inference';
import { MCPExecutionMode } from '@/spec/mcp';
import { SessionAutomationHoldScope, SessionOperationState } from '@/spec/session/base';
import { SessionWaitResolution } from '@/spec/session/base_tool';
import { UIToolCallStatus, UIToolOutputKind } from '@/spec/session/ui_tool';
import { UIWorkflowSessionViewLifecycle } from '@/spec/session/ui_workflow';
import {
	WorkflowActionKind,
	WorkflowActionOwner,
	WorkflowCompensationState,
	WorkflowConversationPublicationState,
	WorkflowExecutionChildLifetime,
	WorkflowWaitResolution,
} from '@/spec/session/workflow';

import type { ShortcutConfig } from '@/lib/keyboard_shortcuts';

import { workflowSessionManagementAPI } from '@/apis/baseapi';

import { ButtonScrollToBottom, ButtonScrollToTop } from '@/components/button_scroll_top_bottom';
import { DeleteConfirmationModal } from '@/components/delete_confirmation_modal';
import { HoverTip } from '@/components/hover_tip';

import type { ComposerBoxHandle } from '@/chats/composer/composer_box';
import type { ChatWorkflowStarter } from '@/chats/conversation/starter_intent';
import type { MCPAppModelContextUpdateEventDetail, MCPAppUIMessageEventDetail } from '@/chats/mcpapps/mcp_app_events';
import type { AssistantResponseTiming } from '@/chats/messages/message_footer';
import type { ChatTabState } from '@/chats/tabs/tabs_model';
import type { WorkflowTimelineItem } from '@/chats/workflowsession/timeline';
import type {
	WorkflowSessionReviewAction,
	WorkflowSessionReviewItem,
} from '@/chats/workflowsession/workflow_review_types';
import type { WorkflowManualWorkItem } from '@/chats/workflowsession/workflowsession_lifecycle';
import type { WorkflowSessionRetainedCommand } from '@/chats/workflowsession/workflowsession_retained_commands';
import { TabInputPane } from '@/chats/conversation/conversation_input_pane';
import { useAttachmentsDropTarget } from '@/chats/conversation/use_attachments_drop_target';
import { useInputRegistry } from '@/chats/conversation/use_input_registry';
import { useScrollRestore } from '@/chats/conversation/use_scroll_restore';
import { useSendMessage } from '@/chats/conversation/use_send_message';
import { MCP_APP_MODEL_CONTEXT_UPDATE_EVENT, MCP_APP_UI_MESSAGE_EVENT } from '@/chats/mcpapps/mcp_app_events';
import { ChatMessage } from '@/chats/messages/message';
import { selectedSessionTurn } from '@/chats/workflowsession/base_commands';
import { getSessionTurnComposerState } from '@/chats/workflowsession/base_composer_state';
import { projectSessionTurnToolActivity } from '@/chats/workflowsession/base_projection';
import {
	sessionToolActionAllowed,
	sessionToolCallActions,
	UISessionToolAction,
} from '@/chats/workflowsession/base_tool_actions';
import {
	projectBaseConversationTimeline,
	projectWorkflowSessionTimeline,
	WorkflowTimelineActivityOrigin,
} from '@/chats/workflowsession/timeline';
import { WorkflowActivityCard } from '@/chats/workflowsession/workflow_activity_card';
import { WorkflowExecutionDetailsModal } from '@/chats/workflowsession/workflow_execution_details';
import { workflowSelectionKey } from '@/chats/workflowsession/workflow_input';
import { WorkflowPreparationNotice } from '@/chats/workflowsession/workflow_preparation_notice';
import { WorkflowSessionReviewModal } from '@/chats/workflowsession/workflow_review';
import { WorkflowSessionReviewOwner } from '@/chats/workflowsession/workflow_review_types';
import { collectWorkflowSessionReviewItems } from '@/chats/workflowsession/workflow_review_utils';
import { WorkflowRuntimeControls } from '@/chats/workflowsession/workflow_runtime_controls';
import { WorkflowTriggersModal } from '@/chats/workflowsession/workflow_triggers_modal';
import { WorkflowTurnActivity } from '@/chats/workflowsession/workflow_turn_activity';
import {
	requireAcceptedWorkflowSessionCommand,
	workflowCommandMeta,
	workflowExecutionCommandMeta,
	workflowSessionBaseCommandMeta,
	WorkflowSessionCommandError,
	workflowSessionCommandMeta,
} from '@/chats/workflowsession/workflowsession_commands';
import {
	manualWorkflowWorkItems,
	workflowExecutionIsActive,
	WorkflowManualWorkItemScope,
	workflowSessionClosingMessage,
	workflowSessionIsClosing,
} from '@/chats/workflowsession/workflowsession_lifecycle';
import {
	formatWorkflowCanonicalValue,
	workflowSessionActionFailureMessage,
	workflowSessionLabels,
} from '@/chats/workflowsession/workflowsession_presentation';
import {
	executeRetainedWorkflowSessionCommand,
	findRetainedWorkflowSessionCommand,
	removeRetainedWorkflowSessionCommand,
	retainWorkflowSessionCommand,
	WorkflowSessionRetainedCommandKind,
} from '@/chats/workflowsession/workflowsession_retained_commands';

const EMPTY_MESSAGES: UIConversationMessage[] = [];
const EMPTY_DIFF_CANDIDATE_PATHS = new Map<string, string[]>();
const EMPTY_TOOL_CALLS: UIToolCall[] = [];
const MAX_DIFF_CANDIDATE_PATHS = 1024;
const RICH_RENDER_DEFER_MESSAGE_COUNT = 4;
const RICH_RENDER_DEFER_TEXT_LENGTH = 4_000;
const RICH_RENDER_BATCH_SIZE = 1;
const RICH_RENDER_IDLE_TIMEOUT_MS = 250;
const FLOATING_COMPOSER_SCROLL_CLEARANCE = 24;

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

function sessionResolutionFromWorkflowResolution(
	resolution: WorkflowWaitResolution
): SessionWaitResolution | undefined {
	switch (resolution) {
		case WorkflowWaitResolution.ApproveOnce:
			return SessionWaitResolution.ApproveOnce;
		case WorkflowWaitResolution.ApproveAlways:
			return SessionWaitResolution.ApproveAlways;
		case WorkflowWaitResolution.DenyOnce:
			return SessionWaitResolution.DenyOnce;
		case WorkflowWaitResolution.DenyAlways:
			return SessionWaitResolution.DenyAlways;
		case WorkflowWaitResolution.Continue:
			return SessionWaitResolution.Continue;
		case WorkflowWaitResolution.Cancel:
			return SessionWaitResolution.Cancel;
		default:
			return undefined;
	}
}

function getMountedInputPaneSignature(
	tabs: ChatTabState[],
	selectedTabId: string,
	mountedInputTabIds: ReadonlySet<string>
): string {
	const parts: string[] = [];

	for (const tab of tabs) {
		const shouldMount = tab.tabId === selectedTabId || tab.isBusy || mountedInputTabIds.has(tab.tabId);
		if (!shouldMount) {
			continue;
		}

		parts.push(
			[
				tab.tabId,
				tab.tabId === selectedTabId ? '1' : '0',
				tab.isBusy ? '1' : '0',
				tab.isHydrating ? '1' : '0',
				(tab.isLoaded ?? true) ? '1' : '0',
				tab.editingMessageId ?? '',
			].join('|')
		);
	}

	return parts.join('||');
}

function areConversationAreaPropsEqual(prev: ConversationAreaProps, next: ConversationAreaProps): boolean {
	if (prev.tabs !== next.tabs || prev.mountedInputTabIds !== next.mountedInputTabIds) {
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

	if (resolveActiveTab(prev.tabs, prev.selectedTabId) !== resolveActiveTab(next.tabs, next.selectedTabId)) {
		return false;
	}

	return (
		getMountedInputPaneSignature(prev.tabs, prev.selectedTabId, prev.mountedInputTabIds) ===
		getMountedInputPaneSignature(next.tabs, next.selectedTabId, next.mountedInputTabIds)
	);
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
	if (!cleaned || !isAbsoluteCandidatePath(cleaned)) {
		return cumulative;
	}

	let next = cumulative;
	const push = (path: string) => {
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
		if (cleaned && isAbsoluteCandidatePath(cleaned)) {
			out.push(cleaned);
		}
	}

	return out;
}

function valueLooksPathLike(value: string): boolean {
	const cleaned = cleanCandidatePathToken(value);
	if (!cleaned || textContainsDiffPayload(value)) {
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

interface CachedMessageCandidatePathSources {
	uiContent: UIConversationMessage['uiContent'];
	attachments: UIConversationMessage['attachments'];
	uiToolCalls: UIConversationMessage['uiToolCalls'];
	uiToolOutputs: UIConversationMessage['uiToolOutputs'];
	sources: CandidatePathSource[];
}

const MESSAGE_CANDIDATE_PATH_SOURCE_CACHE = new WeakMap<UIConversationMessage, CachedMessageCandidatePathSources>();

function getMessageCandidatePathSources(message: UIConversationMessage): CandidatePathSource[] {
	const cached = MESSAGE_CANDIDATE_PATH_SOURCE_CACHE.get(message);
	if (
		cached &&
		cached.uiContent === message.uiContent &&
		cached.attachments === message.attachments &&
		cached.uiToolCalls === message.uiToolCalls &&
		cached.uiToolOutputs === message.uiToolOutputs
	) {
		return cached.sources;
	}

	const out: CandidatePathSource[] = [];

	for (const attachment of message.attachments ?? []) {
		out.push(...getAttachmentCandidatePathSources(attachment));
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

	for (const turn of snapshot.turns) {
		for (const operation of turn.modelOperations ?? []) {
			if (
				operation.state !== SessionOperationState.Queued &&
				operation.state !== SessionOperationState.Preparing &&
				operation.state !== SessionOperationState.Running
			) {
				continue;
			}

			ids.add(`session-stream:${turn.id}:${operation.id}`);
			for (const message of snapshot.session.conversation.messages) {
				if (message.modelOperationID === operation.id) {
					ids.add(message.id);
				}
			}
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
	snapshot: ChatTabState['sessionSnapshot']
): Map<string, AssistantResponseTiming> {
	const byOperationID = new Map<string, AssistantResponseTiming>();
	const byMessageID = new Map<string, AssistantResponseTiming>();

	for (const turn of snapshot?.turns ?? []) {
		for (const operation of turn.modelOperations ?? []) {
			if (!operation.startedAt && !operation.finishedAt) {
				continue;
			}

			const timing: AssistantResponseTiming = {
				startedAt: operation.startedAt,
				finishedAt: operation.finishedAt,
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
	richReadyCount: number
): TimelineRenderItem[] {
	return items.map((item, index) => {
		if (item.kind === 'activity') {
			return {
				item,
				index,
				diffCandidatePathsReady: false,
				deferRichRendering: deferRichWork,
			};
		}

		const messageRenderIndex = items.slice(0, index).filter(candidate => candidate.kind === 'message').length;

		return {
			item,
			index,
			turnContextMessage: messages[item.messageIndex + 1],
			diffCandidatePaths: diffCandidatePathsByMessageID.get(item.message.id),
			diffCandidatePathsReady: diffCandidatePathsState?.has(item.message.id) ?? false,
			deferRichRendering: deferRichWork || messageRenderIndex >= richReadyCount,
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
	const messageItemCount = items.filter(item => item.kind === 'message').length;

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

	const [diffCandidatePathsState, setDiffCandidatePathsState] = useState<Map<string, string[]> | null>(null);
	const messagesRef = useRef(messages);
	const canBuildDiffCandidatePaths = !deferRichWork;
	const canBuildDiffCandidatePathsRef = useRef(canBuildDiffCandidatePaths);
	const diffCandidatePathBuildCancelRef = useRef<(() => void) | null>(null);
	const diffCandidatePathBuildMountedRef = useRef(true);

	useLayoutEffect(() => {
		messagesRef.current = messages;
		canBuildDiffCandidatePathsRef.current = canBuildDiffCandidatePaths;
	}, [canBuildDiffCandidatePaths, messages]);

	const scheduleDiffCandidatePathBuild = useCallback(() => {
		if (diffCandidatePathBuildCancelRef.current) {
			return;
		}

		diffCandidatePathBuildCancelRef.current = scheduleDeferredUIWork(() => {
			diffCandidatePathBuildCancelRef.current = null;

			if (!diffCandidatePathBuildMountedRef.current || !canBuildDiffCandidatePathsRef.current) {
				return;
			}

			// Do not capture a streamed snapshot in the scheduled callback.
			// The next idle slot must process the newest available messages.
			const latestMessages = messagesRef.current;
			const nextPaths = conversationMayContainApplicableDiff(latestMessages)
				? buildDiffCandidatePathsByMessageID(latestMessages)
				: null;

			startTransition(() => {
				if (diffCandidatePathBuildMountedRef.current && canBuildDiffCandidatePathsRef.current) {
					setDiffCandidatePathsState(nextPaths);
				}
			});
		});
	}, []);

	useEffect(() => {
		diffCandidatePathBuildMountedRef.current = true;

		return () => {
			diffCandidatePathBuildMountedRef.current = false;
			diffCandidatePathBuildCancelRef.current?.();
			diffCandidatePathBuildCancelRef.current = null;
		};
	}, []);

	useEffect(() => {
		if (!canBuildDiffCandidatePaths) {
			diffCandidatePathBuildCancelRef.current?.();
			diffCandidatePathBuildCancelRef.current = null;
			// oxlint-disable-next-line react/set-state-in-effect react-you-might-not-need-an-effect/no-adjust-state-on-prop-change
			setDiffCandidatePathsState(null);
			return;
		}

		if (!conversationMayContainApplicableDiff(messages)) {
			diffCandidatePathBuildCancelRef.current?.();
			diffCandidatePathBuildCancelRef.current = null;
			// oxlint-disable-next-line react-you-might-not-need-an-effect/no-adjust-state-on-prop-change
			setDiffCandidatePathsState(null);
			return;
		}

		// A stream can replace messages many times before an idle callback
		// executes. Keep one scheduled build alive and let it read messagesRef.
		// oxlint-disable-next-line react-you-might-not-need-an-effect/no-derived-state
		scheduleDiffCandidatePathBuild();
	}, [canBuildDiffCandidatePaths, messages, scheduleDiffCandidatePathBuild]);

	const diffCandidatePathsByMessageID = diffCandidatePathsState ?? EMPTY_DIFF_CANDIDATE_PATHS;

	return buildTimelineRenderItems(
		items,
		messages,
		diffCandidatePathsByMessageID,
		diffCandidatePathsState,
		deferRichWork,
		richReadyCount
	).map(timelineRenderItem => (
		<div
			key={timelineRenderItem.item.id}
			data-chat-message-index={timelineRenderItem.index}
			data-workflow-message-id={
				timelineRenderItem.item.kind === 'message' ? timelineRenderItem.item.message.id : undefined
			}
			tabIndex={timelineRenderItem.item.kind === 'message' ? -1 : undefined}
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
	syncComposerFromConversation: (tabId: string, conv: UIConversation) => void;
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
	shortcutConfig: ShortcutConfig;
	initialScrollTopByTab?: Record<string, number>;
	updateTab: (tabId: string, updater: (tab: ChatTabState) => ChatTabState) => void;
	openSessionForMCPAppMessage: (sessionID: string) => Promise<string | null>;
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
		mountedInputTabIds,
		shortcutConfig,
		initialScrollTopByTab,
		updateTab,
		openSessionForMCPAppMessage,
	}: ConversationAreaProps,
	ref: Ref<ConversationAreaHandle>
) {
	const tabsRef = useRef(tabs);
	const selectedTabIdRef = useRef(selectedTabId);
	const tabIDSetRef = useRef(new Set(tabs.map(tab => tab.tabId)));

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
	const pendingTurnAcknowledgement =
		activeTab?.pendingTurnID !== undefined &&
		!activeTab.sessionSnapshot?.turns.some(turn => turn.id === activeTab.pendingTurnID);
	const pendingExecutionAcknowledgement =
		activeTab?.pendingExecutionID !== undefined &&
		!activeWorkflowSnapshot?.workflow.executions.some(execution => execution.id === activeTab.pendingExecutionID);
	const activeTabIsGenerating = activeStreamingIDs.size > 0;
	const [sessionActionErrorState, setSessionActionErrorState] = useState<SessionActionErrorState | null>(null);
	const [reviewOpen, setReviewOpen] = useState(false);
	const [triggersOpen, setTriggersOpen] = useState(false);
	const sessionActionsInFlightRef = useRef(new Set<string>());
	const sessionActionError = sessionActionErrorState?.tabId === activeTabId ? sessionActionErrorState.message : null;
	const messages = activeTab?.conversation?.messages ?? EMPTY_MESSAGES;
	const timelineItems = useMemo(
		() =>
			activeWorkflowSnapshot
				? projectWorkflowSessionTimeline(activeWorkflowSnapshot, messages)
				: projectBaseConversationTimeline(messages),
		[activeWorkflowSnapshot, messages]
	);
	const messageCount = timelineItems.length;

	const responseTimingByMessageID = useMemo(
		() => assistantResponseTimingByMessageID(activeTab?.sessionSnapshot),
		[activeTab?.sessionSnapshot]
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
	const { pendingExecutableToolCallIDs, canRunPendingToolCalls } = activeTurnComposerState;
	const reviewItems = useMemo(
		() => collectWorkflowSessionReviewItems(activeTab?.sessionSnapshot, activeWorkflowSnapshot),
		[activeTab?.sessionSnapshot, activeWorkflowSnapshot]
	);
	const workflowManualItems = useMemo(() => {
		if (!activeWorkflowSnapshot) {
			return [];
		}

		return activeWorkflowSnapshot.workflow.executions.flatMap(execution => {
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
	}, [activeWorkflowSnapshot]);
	const hasAutomaticToolCalls = activeTurn?.toolCalls?.some(call => call.automatic === true) ?? false;
	const hasAutomaticToolConfiguration = turnHasAutomaticToolDefaults(activeTurn);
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
	const [dismissedManualComposerRequirementKeyByTab, setDismissedManualComposerRequirementKeyByTab] = useState<
		Record<string, string>
	>({});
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
		!activeTabIsHydrating &&
		!activeEditingMessageId &&
		!activeTabIsGenerating &&
		activeTurnComposerState.canContinueWithoutDraft;

	const manualToolActionCalls = useMemo(() => {
		if (activeTabIsHydrating || activeEditingMessageId || !activeTurnComposerState.isActive) {
			return EMPTY_TOOL_CALLS;
		}

		return activeSessionToolCalls.filter(call => {
			return Boolean(
				call.sessionActions?.canExecute ||
				call.sessionActions?.canRetry ||
				call.sessionActions?.canSkip ||
				call.sessionActions?.canUseError
			);
		});
	}, [activeEditingMessageId, activeTurnComposerState.isActive, activeSessionToolCalls, activeTabIsHydrating]);

	const activeManualComposerRequirementKey = useMemo(() => {
		const requirements = manualToolActionCalls.map(call => `tool:${call.id}:${call.status}`);
		for (const item of workflowManualItems) {
			requirements.push(`workflow:${item.executionID}:${item.workItemID}:${item.canExecute ? 'execute' : 'retry'}`);
		}

		if (hasContinuationAction) {
			requirements.push(`continue:${activeTurn?.continuation.revision ?? ''}`);
		}

		return requirements.length > 0 ? `${activeTurn?.id ?? ''}:${requirements.join('|')}` : undefined;
	}, [activeTurn, hasContinuationAction, manualToolActionCalls, workflowManualItems]);

	const dismissedManualComposerRequirementKey = activeTabId
		? dismissedManualComposerRequirementKeyByTab[activeTabId]
		: undefined;

	const shouldAutoRevealComposer =
		activeManualComposerRequirementKey !== undefined &&
		dismissedManualComposerRequirementKey !== activeManualComposerRequirementKey;

	const composerVisible =
		activeTab !== undefined &&
		!activeAdmissionClosed &&
		(composerVisibilityOverride === true ||
			(composerVisibilityOverride === undefined && defaultComposerVisible) ||
			shouldAutoRevealComposer);

	useLayoutEffect(() => {
		tabsRef.current = tabs;
		tabIDSetRef.current = new Set(tabs.map(tab => tab.tabId));
	}, [tabs]);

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

	const setComposerVisibleForTab = useCallback(
		(tabId: string, visible: boolean) => {
			if (!tabId) {
				return;
			}

			if (!visible && tabId === activeTabId && activeManualComposerRequirementKey) {
				setDismissedManualComposerRequirementKeyByTab(previous => {
					if (previous[tabId] === activeManualComposerRequirementKey) {
						return previous;
					}

					return {
						...previous,
						[tabId]: activeManualComposerRequirementKey,
					};
				});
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
		},
		[activeManualComposerRequirementKey, activeTabId]
	);

	const hideComposerAfterSubmission = useCallback(
		(tabId: string) => {
			setComposerVisibleForTab(tabId, false);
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
	const showAutomationRunControl =
		showStopRunControl && (hasAutomaticToolCalls || hasAutomaticToolConfiguration || automationHoldEnabled);
	const sideRunStatusIsRunning = !composerVisible && activeToolActivityCount > 0;
	const sideRunStatus =
		!composerVisible && activeManualComposerRequirementKey
			? manualToolActionCalls.length > 0
				? 'Tools need attention'
				: hasContinuationAction
					? 'Ready to continue'
					: undefined
			: sideRunStatusIsRunning
				? `Running ${activeToolActivityCount} tool${activeToolActivityCount === 1 ? '' : 's'}`
				: undefined;

	const tabExists = useCallback((tabId: string) => tabIDSetRef.current.has(tabId), []);

	const {
		inputRefs,
		setInputRef,
		tryApplyDropToTab,
		queuePendingDrop,
		flushPendingDrops,
		syncComposerFromConversation,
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

		const handleModelContextUpdate = (event: Event) => {
			const detail = (event as CustomEvent<MCPAppModelContextUpdateEventDetail>).detail;
			const sessionID = detail?.instance?.session?.sessionID;

			if (!detail?.update || !sessionID) {
				return;
			}

			void resolveMCPAppTargetTab(sessionID)
				.then(tabId => {
					if (!tabId || !tabExists(tabId)) {
						return;
					}

					inputRefs.current.get(tabId)?.appendMCPAppContextUpdate(detail.update);

					if (selectedTabIdRef.current === tabId) {
						focusComposerForTab(tabId);
					}
				})
				.catch((error: unknown) => {
					console.error('Failed to route MCP App context update:', error);
				});
		};

		window.addEventListener(MCP_APP_UI_MESSAGE_EVENT, handleUIMessage);
		window.addEventListener(MCP_APP_MODEL_CONTEXT_UPDATE_EVENT, handleModelContextUpdate);

		return () => {
			window.removeEventListener(MCP_APP_UI_MESSAGE_EVENT, handleUIMessage);
			window.removeEventListener(MCP_APP_MODEL_CONTEXT_UPDATE_EVENT, handleModelContextUpdate);
		};
	}, [
		focusComposerForTab,
		inputRefs,
		loadExternalMessageForTab,
		openSessionForMCPAppMessage,
		selectedTabIdRef,
		tabExists,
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
		setScrollTopForTab,
		resetScrollToTop,
		getScrollTopByTabSnapshot,
		disposeScrollRuntime,
	} = useScrollRestore({
		selectedTabId,
		selectedTabIdRef,
		activeTabIsHydrating: activeConversationContentIsHydrating,
		messageCount,
		initialScrollTopByTab,
	});

	const {
		sendMessageForTab,
		retryPendingSubmissionForTab,
		stageContinuationForTab,
		continueAcceptedContinuationForTab,
		beginEditMessageForTab,
		cancelEditingForTab,
	} = useSendMessage({
		tabsRef,
		updateTab,
		scrollTabToBottomSoon,
		tabExists,
		inputRefs,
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

	const openExecutionResultInMessage = useCallback(
		async (executionID: string) => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === activeTabId);
			if (!tab?.sessionID) {
				throw new Error('The owning conversation is unavailable.');
			}

			const snapshot = await workflowSessionManagementAPI.getSessionSnapshot(tab.sessionID);
			const presentation = snapshot.presentation.executions.find(candidate => candidate.executionID === executionID);
			const result = presentation?.result;

			if (!presentation || !result?.present || result.value === undefined) {
				throw new Error('The selected execution has no reusable result.');
			}

			const loaded = loadExternalMessageForTab(tab.tabId, {
				text: formatWorkflowCanonicalValue(result.value),
				workflowResultSource: {
					executionID,
					expectedExecutionRevision: presentation.revision,
				},
			});

			if (!loaded) {
				throw new Error('The result draft could not be opened.');
			}

			focusComposerForTab(tab.tabId);
		},
		[activeTabId, focusComposerForTab, loadExternalMessageForTab]
	);

	const executeRetainedCommand = useCallback(async (entry: WorkflowSessionRetainedCommand, label: string) => {
		const receipt = await executeRetainedWorkflowSessionCommand(workflowSessionManagementAPI, entry);

		try {
			const accepted = requireAcceptedWorkflowSessionCommand(receipt, label);
			removeRetainedWorkflowSessionCommand(entry.commandID);
			return accepted;
		} catch (error) {
			if (error instanceof WorkflowSessionCommandError && !error.receipt.accepted) {
				removeRetainedWorkflowSessionCommand(entry.commandID);
			}
			throw error;
		}
	}, []);

	const publishExecutionResult = useCallback(
		async (executionID: string) => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === activeTabId);
			if (!tab?.sessionID) {
				throw new Error('The owning conversation is unavailable.');
			}

			const subjectKey = `execution:${executionID}`;
			const retained = findRetainedWorkflowSessionCommand({
				kind: WorkflowSessionRetainedCommandKind.PublishExecutionResult,
				sessionID: tab.sessionID,
				subjectKey,
			});
			if (retained) {
				await executeRetainedCommand(retained, 'Publish execution result');
				await workflowSessionManagementAPI.refreshSession(tab.sessionID);
				return;
			}

			const snapshot = await workflowSessionManagementAPI.getSessionSnapshot(tab.sessionID);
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
			const retainedCommand = retainWorkflowSessionCommand({
				kind: WorkflowSessionRetainedCommandKind.PublishExecutionResult,
				sessionID: tab.sessionID,
				subjectKey,
				command,
			});
			await executeRetainedCommand(retainedCommand, 'Publish execution result');
			await workflowSessionManagementAPI.refreshSession(tab.sessionID);
		},
		[activeTabId, executeRetainedCommand]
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
			if (tab.editingMessageId) {
				throw new Error('Finish or cancel editing before changing the active Turn.');
			}
			if (!getSessionTurnComposerState(turn).isActive) {
				throw new Error('This Turn is no longer active.');
			}

			await action(tab.sessionID, snapshot.session.revision, turn.id, turn.revision);
		},
		[activeTabId]
	);

	const turnCommandForToolCall = useCallback(
		async (
			call: UIToolCall,
			actionKind: UISessionToolAction,
			action: (
				sessionID: string,
				sessionRevision: number,
				turnID: string,
				turnRevision: number,
				sessionCall: SessionToolCall
			) => Promise<void>
		) => {
			const owner = call.sessionOwner;
			if (!owner) {
				throw new Error('This historical Tool call has no active command target.');
			}

			const snapshot = await workflowSessionManagementAPI.getTurnSnapshot(owner.turnID);
			if (snapshot.base.sessionID !== owner.sessionID) {
				throw new Error('The Tool call does not belong to the owning conversation.');
			}

			const turn = snapshot.base.turn;
			const descriptor = snapshot.actions.find(
				act =>
					act.owner === WorkflowActionOwner.ToolCall &&
					act.toolCallID === call.id &&
					act.kind ===
						(actionKind === UISessionToolAction.Execute
							? WorkflowActionKind.ExecuteToolCall
							: actionKind === UISessionToolAction.Retry
								? WorkflowActionKind.RetryToolCall
								: actionKind === UISessionToolAction.Skip
									? WorkflowActionKind.SkipToolCall
									: WorkflowActionKind.CompleteToolAsError)
			);
			if (descriptor && !descriptor.available) {
				throw new Error(descriptor.disabledReason || 'This Tool action is no longer available.');
			}
			const sessionCall = turn.toolCalls?.find(candidate => candidate.id === call.id);
			if (!sessionCall) {
				throw new Error('The owning Tool call is unavailable.');
			}
			const eligibility = sessionToolCallActions(sessionCall, snapshot.actions);
			if (!sessionToolActionAllowed(eligibility, actionKind)) {
				throw new Error(eligibility.reason || 'This Tool action is no longer available.');
			}

			await action(owner.sessionID, snapshot.base.sessionRevision, turn.id, turn.revision, sessionCall);
		},
		[]
	);

	const executeSessionToolCall = useCallback(
		(call: UIToolCall, continueTurn = false) =>
			turnCommandForToolCall(
				call,
				UISessionToolAction.Execute,
				async (sessionID, sessionRevision, turnID, turnRevision, sessionCall) => {
					requireAcceptedWorkflowSessionCommand(
						await workflowSessionManagementAPI.executeCalls({
							meta: workflowSessionBaseCommandMeta(sessionRevision, turnRevision),
							sessionID,
							turnID,
							callIDs: [sessionCall.id],
							continue: continueTurn,
						}),
						'Execute Tool call'
					);
					await workflowSessionManagementAPI.refreshSession(sessionID);
				}
			),
		[turnCommandForToolCall]
	);

	const retrySessionToolCall = useCallback(
		(call: UIToolCall) =>
			turnCommandForToolCall(
				call,
				UISessionToolAction.Retry,
				async (sessionID, sessionRevision, turnID, turnRevision, sessionCall) => {
					requireAcceptedWorkflowSessionCommand(
						await workflowSessionManagementAPI.retryCall({
							meta: workflowSessionBaseCommandMeta(sessionRevision, turnRevision),
							sessionID,
							turnID,
							callID: sessionCall.id,
						}),
						'Retry Tool call'
					);
					await workflowSessionManagementAPI.refreshSession(sessionID);
				}
			),
		[turnCommandForToolCall]
	);

	const skipSessionToolCall = useCallback(
		(call: UIToolCall) =>
			turnCommandForToolCall(
				call,
				call.sessionActions?.canUseError ? UISessionToolAction.UseError : UISessionToolAction.Skip,
				async (sessionID, sessionRevision, turnID, turnRevision, sessionCall) => {
					const meta = workflowSessionBaseCommandMeta(sessionRevision, turnRevision);
					const receipt = call.sessionActions?.canUseError
						? await workflowSessionManagementAPI.completeCallAsError({
								meta,
								sessionID,
								turnID,
								callID: sessionCall.id,
								error: sessionCall.lastFailure?.trim() || 'The Tool call failed without a usable result.',
							})
						: await workflowSessionManagementAPI.skipCall({
								meta,
								sessionID,
								turnID,
								callID: sessionCall.id,
							});
					requireAcceptedWorkflowSessionCommand(receipt, 'Resolve Tool call');
					await workflowSessionManagementAPI.refreshSession(sessionID);
				}
			),
		[turnCommandForToolCall]
	);

	const stagedAppContextUpdateCount =
		!activeEditingMessageId && activeTurnComposerState.hasStagedContinuation
			? (activeTurn?.continuation.appContext?.length ?? 0)
			: 0;

	const executePendingSessionToolCalls = useCallback(
		(continueTurn: boolean) =>
			turnCommand(async (sessionID, sessionRevision, turnID, turnRevision) => {
				if (pendingExecutableToolCallIDs.length === 0) {
					throw new Error('There are no pending Tool calls ready to run.');
				}

				requireAcceptedWorkflowSessionCommand(
					await workflowSessionManagementAPI.executeCalls({
						meta: workflowSessionBaseCommandMeta(sessionRevision, turnRevision),
						sessionID,
						turnID,
						callIDs: pendingExecutableToolCallIDs,
						continue: continueTurn,
					}),
					continueTurn ? 'Execute Tools and continue' : 'Execute pending Tools'
				);
			}),
		[pendingExecutableToolCallIDs, turnCommand]
	);

	const clearStagedAppContext = useCallback(() => {
		const continuation = activeTurn?.continuation;
		if (!continuation) {
			return Promise.reject(new Error('The staged App context is unavailable.'));
		}

		return turnCommand(async (sessionID, sessionRevision, turnID, turnRevision) => {
			requireAcceptedWorkflowSessionCommand(
				await workflowSessionManagementAPI.updateContinuationInput({
					meta: workflowSessionBaseCommandMeta(sessionRevision, turnRevision),
					sessionID,
					turnID,
					expectedInputRevision: continuation.revision,
					input: {
						...continuation,
						appContext: [],
					},
				}),
				'Discard staged App context'
			);
		});
	}, [activeTurn?.continuation, turnCommand]);

	const toggleAutomationHold = useCallback(
		() =>
			turnCommand(async (sessionID, sessionRevision, turnID, turnRevision) => {
				const enabled = !automationHoldEnabled;

				requireAcceptedWorkflowSessionCommand(
					await workflowSessionManagementAPI.setAutomationHold({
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
					}),
					enabled ? 'Hold automatic Tools' : 'Resume automatic Tools'
				);
			}),
		[automationHoldEnabled, turnCommand]
	);

	const runSessionAction = useCallback(
		(action: () => Promise<void>) => {
			const tabId = activeTabId;
			// A double click, or two inline controls clicked before the next
			// snapshot, must not issue competing revision-sensitive commands.
			if (sessionActionsInFlightRef.current.has(tabId)) {
				return;
			}
			sessionActionsInFlightRef.current.add(tabId);
			setSessionActionErrorState(null);
			void Promise.resolve()
				.then(action)
				.catch((error: unknown) => {
					setSessionActionErrorState({
						tabId,
						message: sessionActionErrorMessage(error),
					});
				})
				.finally(() => {
					sessionActionsInFlightRef.current.delete(tabId);
				});
		},
		[activeTabId, setSessionActionErrorState]
	);

	const selectWorkflowForTab = useCallback(
		async (tabId: string, selection: WorkflowSelectionRequest): Promise<boolean> => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === tabId);
			if (!tab?.sessionID) {
				return true;
			}

			try {
				const snapshot = await workflowSessionManagementAPI.getSessionSnapshot(tab.sessionID);
				const currentSelection: WorkflowSelectionRequest | undefined = snapshot.selection
					? {
							workflow: snapshot.selection.workflow,
							...(snapshot.selection.bindings ? { bindings: snapshot.selection.bindings } : {}),
						}
					: undefined;

				if (workflowSelectionKey(currentSelection) === workflowSelectionKey(selection)) {
					return true;
				}

				requireAcceptedWorkflowSessionCommand(
					await workflowSessionManagementAPI.selectWorkflow(
						workflowSessionCommandMeta({
							expectedWorkflowRevision: snapshot.workflow.workflowRevision,
							expectedBindingGeneration: snapshot.selection?.generation,
						}),
						tab.sessionID,
						selection
					),
					'Select Workflow'
				);

				await workflowSessionManagementAPI.refreshSession(tab.sessionID).catch(() => undefined);
				return true;
			} catch (error) {
				setSessionActionErrorState({
					tabId,
					message: sessionActionErrorMessage(error),
				});
				return false;
			}
		},
		[setSessionActionErrorState]
	);

	const cancelTurnForTab = useCallback(async (tabId: string, expectedTurnID?: string) => {
		const tab = tabsRef.current.find(candidate => candidate.tabId === tabId);
		const snapshot = tab?.sessionSnapshot;
		const selected = snapshot
			? expectedTurnID === undefined
				? selectedSessionTurn(snapshot, tab?.activeTurnID)
				: snapshot.turns.find(candidate => candidate.id === expectedTurnID)
			: undefined;

		if (!tab?.sessionID || !snapshot || !selected || (expectedTurnID !== undefined && selected.id !== expectedTurnID)) {
			return;
		}

		const turnSnapshot = await workflowSessionManagementAPI.getTurnSnapshot(selected.id);
		if (turnSnapshot.base.sessionID !== tab.sessionID || turnSnapshot.base.turn.id !== selected.id) {
			return;
		}

		const turn = turnSnapshot.base.turn;
		const cancelAction = turnSnapshot.actions.find(
			action =>
				action.owner === WorkflowActionOwner.Turn &&
				action.turnID === turn.id &&
				action.kind === WorkflowActionKind.CancelTurn
		);

		if (!cancelAction?.available) {
			if (!getSessionTurnComposerState(turn, false, turnSnapshot.actions).isActive) {
				return;
			}
			throw new Error(cancelAction?.disabledReason || 'Stopping this response is no longer available.');
		}

		const receipt = await workflowSessionManagementAPI.cancelTurn({
			meta: workflowSessionBaseCommandMeta(
				cancelAction.expectedBaseRevision ?? turnSnapshot.base.sessionRevision,
				cancelAction.expectedTurnRevision ?? turn.revision
			),
			sessionID: tab.sessionID,
			turnID: turn.id,
		});

		if (!receipt.accepted) {
			const refreshed = await workflowSessionManagementAPI.getTurnSnapshot(turn.id).catch(() => undefined);
			const refreshedTurn = refreshed?.base.turn;

			if (refreshedTurn && !getSessionTurnComposerState(refreshedTurn, false, refreshed?.actions).isActive) {
				return;
			}
		}

		requireAcceptedWorkflowSessionCommand(receipt, 'Cancel response');
	}, []);

	const cancelExecutionForTab = useCallback(async (tabId: string, expectedExecutionID?: string) => {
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

		requireAcceptedWorkflowSessionCommand(
			await workflowSessionManagementAPI.cancelExecution({
				meta: workflowExecutionCommandMeta(snapshot, execution),
				sessionID: tab.sessionID,
				executionID: execution.id,
			}),
			'Cancel execution'
		);
	}, []);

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

			requireAcceptedWorkflowSessionCommand(
				execution.controls.paused
					? await workflowSessionManagementAPI.resumeExecution(command)
					: await workflowSessionManagementAPI.pauseExecution(command),
				execution.controls.paused ? 'Resume workflow scheduling' : 'Pause workflow scheduling'
			);
		},
		[activeTabId]
	);

	const toggleResponsePause = useCallback(
		async (targetTurnID?: string) => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === activeTabId);
			const requestedTurnID = targetTurnID ?? activeTurn?.id;
			if (!tab?.sessionID || !requestedTurnID) {
				throw new Error('The current response is unavailable.');
			}

			const snapshot = await workflowSessionManagementAPI.getTurnSnapshot(requestedTurnID);
			const turnID = snapshot.base.turn.id;
			if (snapshot.base.sessionID !== tab.sessionID || turnID !== requestedTurnID) {
				throw new Error('The response does not belong to this conversation.');
			}
			const turn = snapshot.base.turn;
			if (!getSessionTurnComposerState(turn, false, snapshot.actions).isActive) {
				throw new Error('The response has already settled.');
			}
			const descriptor = snapshot.actions.find(
				action =>
					action.owner === WorkflowActionOwner.Turn &&
					action.turnID === turn.id &&
					action.kind === (turn.controls.paused ? WorkflowActionKind.ResumeTurn : WorkflowActionKind.PauseTurn)
			);
			if (!descriptor?.available) {
				throw new Error(descriptor?.disabledReason || 'This response action is no longer available.');
			}

			const command = {
				meta: workflowSessionBaseCommandMeta(
					descriptor.expectedBaseRevision ?? snapshot.base.sessionRevision,
					descriptor.expectedTurnRevision ?? turn.revision
				),
				sessionID: tab.sessionID,
				turnID: turn.id,
			};
			requireAcceptedWorkflowSessionCommand(
				turn.controls.paused
					? await workflowSessionManagementAPI.resumeTurn(command)
					: await workflowSessionManagementAPI.pauseTurn(command),
				turn.controls.paused ? 'Resume response' : 'Pause response'
			);
			await workflowSessionManagementAPI.refreshSession(tab.sessionID);
		},
		[activeTabId, activeTurn?.id]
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
		[setTurnCancellationConfirmation]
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
		[requestStopTurnForTab, setExecutionCancellationConfirmation]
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

	const resolveReviewItem = useCallback(
		async (action: WorkflowSessionReviewAction) => {
			if (action.owner === WorkflowSessionReviewOwner.Turn) {
				const { item } = action;
				const snapshot = await workflowSessionManagementAPI.getTurnSnapshot(item.turnID);
				if (snapshot.base.sessionID !== item.sessionID) {
					throw new Error('The request does not belong to the owning conversation.');
				}
				const descriptor = snapshot.actions.find(
					candidate =>
						candidate.owner === WorkflowActionOwner.Wait &&
						candidate.waitID === item.waitID &&
						candidate.turnID === item.turnID &&
						candidate.kind === WorkflowActionKind.ResolveWait
				);
				const resolutionAvailable =
					descriptor?.allowedResolutions?.some(
						resolution => sessionResolutionFromWorkflowResolution(resolution) === action.resolution
					) ?? false;
				if (!descriptor?.available || !resolutionAvailable) {
					throw new Error('This response action is no longer available.');
				}

				const retained = retainWorkflowSessionCommand({
					kind: WorkflowSessionRetainedCommandKind.ResolveTurnWait,
					sessionID: item.sessionID,
					subjectKey: `turn:${item.turnID}:wait:${item.waitID}`,
					command: {
						meta: workflowSessionBaseCommandMeta(
							descriptor.expectedBaseRevision ?? snapshot.base.sessionRevision,
							descriptor.expectedTurnRevision ?? snapshot.base.turn.revision
						),
						sessionID: item.sessionID,
						turnID: item.turnID,
						waitID: item.waitID,
						resolution: action.resolution,
						...(action.input === undefined ? {} : { input: action.input }),
					},
				});

				await executeRetainedCommand(retained, 'Resolve response request');
				return;
			}

			const { item } = action;
			const snapshot = await workflowSessionManagementAPI.getSessionSnapshot(item.sessionID);
			const execution = snapshot.workflow.executions.find(candidate => candidate.id === item.executionID);
			const descriptor = snapshot.presentation.executions
				.find(candidate => candidate.executionID === item.executionID)
				?.actions.find(
					candidate =>
						candidate.owner === WorkflowActionOwner.Wait &&
						candidate.waitID === item.waitID &&
						candidate.executionID === item.executionID &&
						candidate.kind === WorkflowActionKind.ResolveWait
				);
			if (!execution || !descriptor?.available || !descriptor.allowedResolutions?.includes(action.resolution)) {
				throw new Error('This Workflow response action is no longer available.');
			}

			const retained = retainWorkflowSessionCommand({
				kind: WorkflowSessionRetainedCommandKind.ResolveWorkflowWait,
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

			await executeRetainedCommand(retained, 'Resolve Workflow request');
		},
		[executeRetainedCommand]
	);

	const retryReviewItem = useCallback(
		async (item: WorkflowSessionReviewItem) => {
			const retained =
				item.owner === WorkflowSessionReviewOwner.Turn
					? findRetainedWorkflowSessionCommand({
							kind: WorkflowSessionRetainedCommandKind.ResolveTurnWait,
							sessionID: item.sessionID,
							subjectKey: `turn:${item.turnID}:wait:${item.waitID}`,
						})
					: findRetainedWorkflowSessionCommand({
							kind: WorkflowSessionRetainedCommandKind.ResolveWorkflowWait,
							sessionID: item.sessionID,
							subjectKey: `execution:${item.executionID}:wait:${item.waitID}`,
						});

			if (!retained) {
				throw new Error('There is no retained response command to retry.');
			}

			await executeRetainedCommand(retained, 'Resolve response request');
			await workflowSessionManagementAPI.refreshSession(item.sessionID);
		},
		[executeRetainedCommand]
	);

	const retrySessionDeletion = useCallback(async () => {
		const tab = tabsRef.current.find(candidate => candidate.tabId === activeTabId);
		if (!tab?.sessionID) {
			throw new Error('The owning conversation is unavailable.');
		}

		const snapshot = await workflowSessionManagementAPI.getSessionSnapshot(tab.sessionID);
		const closing = snapshot.closing;
		if (!closing?.retryable) {
			throw new Error('Deletion cannot be retried yet.');
		}

		const retryCommandID = closing.retryCommandID ?? closing.commandID;
		const existing = findRetainedWorkflowSessionCommand({
			kind: WorkflowSessionRetainedCommandKind.DeleteSession,
			sessionID: tab.sessionID,
		});
		const retained = (() => {
			if (existing?.commandID === retryCommandID) {
				return existing;
			}

			if (existing) {
				removeRetainedWorkflowSessionCommand(existing.commandID);
			}

			return retainWorkflowSessionCommand({
				kind: WorkflowSessionRetainedCommandKind.DeleteSession,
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

		await executeRetainedCommand(retained, 'Retry deletion');
		await workflowSessionManagementAPI.refreshSession(tab.sessionID);
	}, [activeTabId, executeRetainedCommand]);

	const executeWorkflowWorkItem = useCallback(
		async (item: WorkflowManualWorkItem) => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === activeTabId);
			if (!tab?.sessionID) {
				throw new Error('The owning conversation is unavailable.');
			}

			const snapshot = await workflowSessionManagementAPI.getSessionSnapshot(tab.sessionID);
			const execution = snapshot.workflow.executions.find(candidate => candidate.id === item.executionID);
			const presentation = snapshot.presentation.executions.find(
				candidate => candidate.executionID === item.executionID
			);
			const eligible = manualWorkflowWorkItems(execution, item.scope, presentation).find(
				candidate => candidate.workItemID === item.workItemID
			);

			if (!execution || !eligible?.canExecute) {
				throw new Error(
					eligible?.executeDisabledReason || 'This Workflow step is no longer ready for manual execution.'
				);
			}

			requireAcceptedWorkflowSessionCommand(
				await workflowSessionManagementAPI.executeWorkItems({
					meta: workflowExecutionCommandMeta(snapshot, execution),
					sessionID: tab.sessionID,
					executionID: execution.id,
					workItemIDs: [eligible.workItemID],
				}),
				'Execute Workflow step'
			);
		},
		[activeTabId]
	);

	const retryWorkflowWorkItem = useCallback(
		async (item: WorkflowManualWorkItem) => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === activeTabId);
			if (!tab?.sessionID) {
				throw new Error('The owning conversation is unavailable.');
			}

			const snapshot = await workflowSessionManagementAPI.getSessionSnapshot(tab.sessionID);
			const execution = snapshot.workflow.executions.find(candidate => candidate.id === item.executionID);
			const presentation = snapshot.presentation.executions.find(
				candidate => candidate.executionID === item.executionID
			);
			const eligible = manualWorkflowWorkItems(execution, item.scope, presentation).find(
				candidate => candidate.workItemID === item.workItemID
			);

			if (!execution || !eligible?.canRetry) {
				throw new Error(
					eligible?.retryDisabledReason ||
						'This Workflow step is not eligible for retry. Review recovery requests when present.'
				);
			}

			requireAcceptedWorkflowSessionCommand(
				await workflowSessionManagementAPI.retryWorkItem({
					meta: workflowExecutionCommandMeta(snapshot, execution),
					sessionID: tab.sessionID,
					executionID: execution.id,
					workItemID: eligible.workItemID,
				}),
				'Retry Workflow step'
			);
		},
		[activeTabId]
	);

	const registerWorkflowTrigger = useCallback(
		async (triggerName: string, replaceTriggerIDs?: string[]) => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === activeTabId);
			if (!tab?.sessionID) {
				throw new Error('The owning conversation is unavailable.');
			}

			const snapshot = await workflowSessionManagementAPI.getSessionSnapshot(tab.sessionID);
			const selection = snapshot.selection
				? {
						workflow: snapshot.selection.workflow,
						...(snapshot.selection.bindings ? { bindings: snapshot.selection.bindings } : {}),
					}
				: undefined;

			const subjectKey = `register:${triggerName}:${replaceTriggerIDs?.join(',') ?? ''}`;
			const retained =
				findRetainedWorkflowSessionCommand({
					kind: WorkflowSessionRetainedCommandKind.RegisterTrigger,
					sessionID: tab.sessionID,
					subjectKey,
				}) ??
				retainWorkflowSessionCommand({
					kind: WorkflowSessionRetainedCommandKind.RegisterTrigger,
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

			await executeRetainedCommand(retained, 'Register workflow trigger');
			await workflowSessionManagementAPI.refreshSession(tab.sessionID);
		},
		[activeTabId, executeRetainedCommand]
	);

	const setWorkflowTriggerState = useCallback(
		async (triggerID: string, state: WorkflowTriggerRegistrationState) => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === activeTabId);
			if (!tab?.sessionID) {
				throw new Error('The owning conversation is unavailable.');
			}

			const snapshot = await workflowSessionManagementAPI.getSessionSnapshot(tab.sessionID);
			const subjectKey = `state:${triggerID}:${state}`;
			const retained =
				findRetainedWorkflowSessionCommand({
					kind: WorkflowSessionRetainedCommandKind.SetTriggerState,
					sessionID: tab.sessionID,
					subjectKey,
				}) ??
				retainWorkflowSessionCommand({
					kind: WorkflowSessionRetainedCommandKind.SetTriggerState,
					sessionID: tab.sessionID,
					subjectKey,
					command: {
						meta: workflowCommandMeta(snapshot.workflow.workflowRevision),
						sessionID: tab.sessionID,
						triggerID,
						state,
					},
				});

			await executeRetainedCommand(retained, 'Update workflow trigger');
			await workflowSessionManagementAPI.refreshSession(tab.sessionID);
		},
		[activeTabId, executeRetainedCommand]
	);

	const removeWorkflowTrigger = useCallback(
		async (triggerID: string) => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === activeTabId);
			if (!tab?.sessionID) {
				throw new Error('The owning conversation is unavailable.');
			}

			const snapshot = await workflowSessionManagementAPI.getSessionSnapshot(tab.sessionID);
			const subjectKey = `remove:${triggerID}`;
			const retained =
				findRetainedWorkflowSessionCommand({
					kind: WorkflowSessionRetainedCommandKind.RemoveTrigger,
					sessionID: tab.sessionID,
					subjectKey,
				}) ??
				retainWorkflowSessionCommand({
					kind: WorkflowSessionRetainedCommandKind.RemoveTrigger,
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

			await executeRetainedCommand(retained, 'Remove workflow trigger');
			await workflowSessionManagementAPI.refreshSession(tab.sessionID);
		},
		[activeTabId, executeRetainedCommand]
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
			syncComposerFromConversation,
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
			syncComposerFromConversation,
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

	const reuseExecutionSettings = useCallback(
		async (executionID: string) => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === activeTabId);
			if (!tab?.sessionID) {
				throw new Error('The owning conversation is unavailable.');
			}

			const snapshot = await workflowSessionManagementAPI.getSessionSnapshot(tab.sessionID);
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

			const loaded = loadExternalMessageForTab(tab.tabId, {
				text: sourceMessage?.text ?? '',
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

			focusComposerForTab(tab.tabId);
		},
		[activeTabId, focusComposerForTab, loadExternalMessageForTab]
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
					: activeWorkflowSnapshot?.workflow.executions.find(
							execution => execution.origin?.inputMessageID === item.message.id
						)?.id;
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
			const executionAccess = executionID ? (
				<div className="mx-2 mt-2 flex justify-end">
					<button
						type="button"
						className="btn btn-ghost btn-xs rounded-lg"
						onClick={() => {
							setExecutionDetails({ tabId: activeTabId, executionID });
						}}
					>
						Execution details
					</button>
				</div>
			) : null;
			if (item.kind === 'activity') {
				const turn = activeTab?.sessionSnapshot?.turns.find(
					candidate => candidate.id === item.activity.turnID && candidate.scope.isolated
				);
				return (
					<>
						{executionAccess}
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
								/>
							) : null}
						</WorkflowActivityCard>
					</>
				);
			}

			const { message } = item;
			const isAssistant = message.role === RoleEnum.Assistant;
			const rowIsBusy = isAssistant && activeStreamingIDs.has(message.id);
			const responseTiming = isAssistant ? responseTimingByMessageID.get(message.id) : undefined;

			return (
				<>
					{executionAccess}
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
					/>
				</>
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
					className="size-full overscroll-contain py-1"
					style={{ scrollbarGutter: 'stable both-edges', overflowAnchor: 'none', overflowY: 'auto' }}
				>
					<div className="mx-auto w-11/12 pb-4">
						<div ref={setScrollContentRef}>
							{activeAdmissionClosed ? (
								<div className="alert alert-warning mb-2 flex flex-wrap items-center gap-3 rounded-2xl text-sm">
									<span className="min-w-0 wrap-break-word">
										{workflowSessionClosingMessage(activeWorkflowSnapshot) ??
											(activeTab?.sessionLifecycle === UIWorkflowSessionViewLifecycle.Initializing
												? 'This conversation is still being initialized.'
												: undefined) ??
											'This conversation is unavailable for new messages.'}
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
							{activeTab?.runtimeNotice ? (
								<output className="alert alert-info mb-2 rounded-2xl text-sm">
									<span>{activeTab.runtimeNotice}</span>
								</output>
							) : null}
							{activeTab?.preparationSummary ? (
								<WorkflowPreparationNotice summary={activeTab.preparationSummary} />
							) : null}
							{activeTab?.runtimeError ? (
								<div className="alert alert-error mb-2 rounded-2xl text-sm" role="alert">
									<span className="min-w-0 wrap-break-word">{activeTab.runtimeError}</span>
								</div>
							) : null}
							{sessionActionError ? (
								<div className="alert alert-error mb-2 rounded-2xl text-sm" role="alert">
									<span className="min-w-0 wrap-break-word">{sessionActionError}</span>
								</div>
							) : null}
							{pendingTurnAcknowledgement || pendingExecutionAcknowledgement ? (
								<output className="border-info/30 bg-info/10 mb-2 flex items-center gap-2 rounded-2xl border px-3 py-2 text-sm">
									<span className="loading loading-dots loading-sm" aria-hidden="true" />
									<span className="min-w-0 wrap-break-word">
										Execution accepted. Preparing the authoritative workflow state…
									</span>
								</output>
							) : null}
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

				<div className="pointer-events-none absolute top-8 right-8 z-30 xl:right-24">
					<nav
						className="pointer-events-auto flex flex-col items-center gap-1"
						aria-label={workflowSessionLabels.navigation}
					>
						<HoverTip content="Scroll to top" placement="left">
							<ButtonScrollToTop
								onScrollToTop={scrollActiveToTop}
								iconSize={24}
								show
								disabled={isAtTop}
								className="btn btn-sm btn-circle btn-ghost border-none bg-transparent shadow-none disabled:opacity-40"
							/>
						</HoverTip>
						<HoverTip content="Previous message" placement="left">
							<button
								type="button"
								disabled={!canJumpToPreviousMessage}
								className="btn btn-sm btn-circle btn-ghost border-none bg-transparent shadow-none disabled:opacity-40"
								onClick={scrollActiveToPreviousMessage}
								aria-label="Jump to previous message"
							>
								<FiChevronUp size={24} />
							</button>
						</HoverTip>
						<HoverTip content="Next message" placement="left">
							<button
								type="button"
								disabled={!canJumpToNextMessage}
								className="btn btn-sm btn-circle btn-ghost border-none bg-transparent shadow-none disabled:opacity-40"
								onClick={scrollActiveToNextMessage}
								aria-label="Jump to next message"
							>
								<FiChevronDown size={24} />
							</button>
						</HoverTip>
						<HoverTip content="Scroll to bottom" placement="left">
							<ButtonScrollToBottom
								onScrollToBottom={scrollActiveToBottom}
								iconSize={24}
								show
								disabled={isAtBottom}
								className="btn btn-sm btn-circle btn-ghost border-none bg-transparent shadow-none disabled:opacity-40"
							/>
						</HoverTip>
					</nav>
				</div>

				<div
					className="pointer-events-none absolute right-8 bottom-16 z-30 xl:right-24"
					style={
						composerVisible ? { bottom: `${composerPanelHeight + FLOATING_COMPOSER_SCROLL_CLEARANCE}px` } : undefined
					}
				>
					<section
						className="pointer-events-auto flex flex-col items-center gap-2"
						aria-label={workflowSessionLabels.actions}
					>
						{activeTab?.pendingAdmission ? (
							<button
								type="button"
								className="btn btn-warning btn-sm rounded-xl"
								onClick={() => {
									runSessionAction(() => retryPendingSubmissionForTab(activeTabId));
								}}
								title={activeTab.pendingAdmission.message ?? 'Retry the original command without rebuilding its input.'}
							>
								Retry submission
							</button>
						) : null}
						{reviewItems.length > 0 ? (
							<button
								type="button"
								className="btn btn-info btn-sm rounded-xl"
								onClick={() => {
									setReviewOpen(true);
								}}
								aria-label={`Review ${reviewItems.length} pending requests`}
							>
								Review requests ({reviewItems.length})
							</button>
						) : null}
						{activeWorkflowSnapshot && activeTab?.sessionID ? (
							<button
								type="button"
								className="btn btn-neutral btn-sm rounded-xl"
								onClick={() => {
									setTriggersOpen(true);
								}}
							>
								Workflow triggers
							</button>
						) : null}
						{workflowManualItems.length > 0 && !composerVisible ? (
							<button
								type="button"
								className="btn btn-neutral btn-sm rounded-xl"
								onClick={() => {
									focusComposerForTab(activeTabId);
								}}
							>
								Manual Workflow steps ({workflowManualItems.length})
							</button>
						) : null}
						{showStopRunControl ? (
							<WorkflowRuntimeControls
								execution={hasActiveForegroundExecution ? activeForegroundExecution : undefined}
								turn={activeTurnComposerState.isActive ? activeTurn : undefined}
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
						) : null}

						<HoverTip
							content={sideRunStatus ?? (composerVisible ? 'Disable composer' : 'Enable composer')}
							placement="left"
						>
							<button
								ref={composerToggleButtonRef}
								type="button"
								disabled={activeAdmissionClosed}
								className="btn btn-md btn-circle btn-neutral p-2 disabled:cursor-not-allowed disabled:opacity-40"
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

									focusComposerForTab(activeTabId);
								}}
								aria-label={
									sideRunStatus
										? `${sideRunStatus}. ${composerVisible ? 'Disable composer' : 'Enable composer'}`
										: composerVisible
											? 'Disable composer'
											: 'Enable composer'
								}
								aria-pressed={composerVisible}
							>
								{sideRunStatusIsRunning ? (
									<span className="loading loading-spinner loading-sm" aria-hidden="true" />
								) : composerVisible ? (
									<FiMinimize2 size={24} />
								) : (
									<FiEdit size={24} />
								)}
							</button>
						</HoverTip>
					</section>
				</div>

				<div className="pointer-events-none absolute inset-x-0 inset-y-3 z-20 flex items-end justify-center">
					<div
						ref={setComposerPanelElement}
						role={composerVisible ? 'region' : undefined}
						aria-label={composerVisible ? 'Message composer' : undefined}
						aria-hidden={composerVisible ? undefined : true}
						className={[
							'pointer-events-auto max-h-full w-11/12 min-w-0 xl:w-5/6',
							composerVisible
								? 'app-scrollbar-thin border-base-content/20 bg-base-100/95 ring-base-100/30 overflow-y-auto rounded-2xl border shadow-none ring-1 backdrop-blur'
								: 'overflow-hidden',
						].join(' ')}
					>
						{mountedInputTabs.map(tab =>
							(() => {
								const tabTurn = tab.sessionSnapshot
									? selectedSessionTurn(tab.sessionSnapshot, tab.activeTurnID)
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
									: tab.tabId === activeTabId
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
								const showRuntimeControls =
									tab.tabId === activeTabId && !suppressRuntimeActivity && composerState.isActive;

								return (
									<TabInputPane
										key={tab.tabId}
										tabId={tab.tabId}
										tabID={tab.tabId}
										sessionID={tab.sessionID}
										active={tab.tabId === selectedTabId}
										visible={tab.tabId === selectedTabId && composerVisible}
										isBusy={tab.isBusy}
										isGenerating={turnHasGeneratingModelOperation(tabTurn)}
										isHydrating={tab.isHydrating || !(tab.isLoaded ?? true)}
										hasPendingAdmission={Boolean(tab.pendingAdmission)}
										allowContinuationInput={allowContinuationInput}
										isAdmissionClosed={admissionClosed}
										continuationCanContinue={continuationCanContinue}
										acceptedContinuation={acceptedContinuation}
										editingMessageId={tab.editingMessageId}
										setInputRef={setInputRef}
										shortcutConfig={shortcutConfig}
										onContinueAcceptedContinuation={() => {
											if (tab.tabId !== activeTabId) {
												return;
											}
											runSessionAction(() => continueAcceptedContinuationForTab(tab.tabId));
										}}
										sendMessage={sendMessageForTab}
										sendContinuation={stageContinuationForTab}
										cancelEditing={cancelEditingForTab}
										onSubmissionAccepted={hideComposerAfterSubmission}
										showPendingToolControls={showRuntimeControls && canRunPendingToolCalls}
										canContinueWithoutDraft={continuationCanContinue && composerState.canContinueWithoutDraft}
										onExecutePendingTurnTools={continueTurn => {
											runSessionAction(() => executePendingSessionToolCalls(continueTurn));
										}}
										sessionToolCalls={activity?.calls ?? []}
										sessionToolOutputs={activity?.outputs ?? []}
										onRunSessionToolCall={call => {
											if (tab.tabId !== activeTabId) {
												return;
											}
											runSessionAction(() => executeSessionToolCall(call));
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
											runSessionAction(() => executeWorkflowWorkItem(item));
										}}
										onRetryWorkflowWorkItem={item => {
											runSessionAction(() => retryWorkflowWorkItem(item));
										}}
										workflowSelection={tab.workflowSessionSnapshot?.selection}
										onSelectWorkflow={selection => selectWorkflowForTab(tab.tabId, selection)}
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
						setExecutionCancellationConfirmation({
							tabId: activeTabId,
							executionID: inspectedExecution.id,
						});
					}}
					onOpenReview={() => {
						setReviewOpen(true);
					}}
					onExecute={item => {
						runSessionAction(() => executeWorkflowWorkItem(item));
					}}
					onRetry={item => {
						runSessionAction(() => retryWorkflowWorkItem(item));
					}}
					onUseResultInMessage={() => {
						runSessionAction(() => openExecutionResultInMessage(inspectedExecution.id));
					}}
					onReuseExecution={() => {
						runSessionAction(() => reuseExecutionSettings(inspectedExecution.id));
					}}
					onPublishResult={() => {
						runSessionAction(() => publishExecutionResult(inspectedExecution.id));
					}}
				/>
			) : null}

			<WorkflowSessionReviewModal
				isOpen={reviewOpen}
				items={reviewItems}
				onClose={() => {
					setReviewOpen(false);
				}}
				onResolve={resolveReviewItem}
				onRetryRetained={item => {
					return retryReviewItem(item);
				}}
			/>

			{activeWorkflowSnapshot && activeTab?.sessionID ? (
				<WorkflowTriggersModal
					isOpen={triggersOpen}
					sessionID={activeTab.sessionID}
					snapshot={activeWorkflowSnapshot}
					onClose={() => {
						setTriggersOpen(false);
					}}
					onRegister={triggerName => {
						runSessionAction(() => registerWorkflowTrigger(triggerName));
					}}
					onReplace={(triggerName, triggerID) => {
						runSessionAction(() => registerWorkflowTrigger(triggerName, [triggerID]));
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
