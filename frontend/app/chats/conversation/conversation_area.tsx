import type { ComponentProps, ReactNode } from 'react';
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
import { LuChevronDown, LuChevronUp, LuClock, LuSquarePen } from 'react-icons/lu';

import { workflowSessionAppAPI as api } from '@/appsdk/app/spec/appapi';
import { omitManyKeys } from '@/appsdk/app/lib/obj_utils';
import { EdgePanel } from '@/appsdk/app/components/edgepanel/edge_panel';
import { disposeDiffApplyControllerCaches } from '@/appsdk/app/components/markdown/features/diff/diff_apply_controller';
import { ButtonScrollToBottom, ButtonScrollToTop } from '@/appsdk/app/components/patterns/button_scroll_top_bottom';
import { DeleteConfirmationModal } from '@/appsdk/app/components/patterns/delete_confirmation_modal';
import { DownloadButton } from '@/appsdk/app/components/patterns/download_button';
import { HoverTip } from '@/appsdk/app/components/patterns/hover_tip';

import { useAttachmentsDropTarget } from '@/appsdk/contexts/hooks/use_attachment_drop_target';

import { RoleEnum, Status } from '@/appsdk/models/spec/inference';

import type { SessionConfiguration, SessionModelOperationFacts } from '@/appsdk/sessions/spec/base';
import type { SessionResponseStreamSource } from '@/appsdk/sessions/spec/response_stream';
import type { UIConversationMessage } from '@/appsdk/sessions/spec/ui_conversation';
import type {
	WorkflowEntryDescription,
	WorkflowExecutionReuseDraft,
	WorkflowResponseTarget,
	WorkflowSessionCommandReceipt,
	WorkflowTriggerRegistrationState,
} from '@/appsdk/sessions/spec/workflow';
import type { WorkflowDestinationOverride, WorkflowSelectionRequest } from '@/appsdk/sessions/spec/workflow_base';
import { SessionAutomationHoldScope, SessionTurnState } from '@/appsdk/sessions/spec/base';
import { UIWorkflowSessionViewLifecycle as Life } from '@/appsdk/sessions/spec/ui_workflow';
import {
	WorkflowResponseControlKind as Control,
	WorkflowExecutionState,
	workflowResponseOperationFactsKey,
} from '@/appsdk/sessions/spec/workflow';
import { WorkflowOptionAvailability, workflowSelectionKey } from '@/appsdk/sessions/spec/workflow_base';
import type { ComposerScopeTarget } from '@/appsdk/sessions/lib/runtime_presentation';
import type { SessionRuntimeStore } from '@/appsdk/sessions/lib/session_runtime_store';
import { useComposerCommandBusy, withComposerCommand } from '@/appsdk/sessions/lib/composer_command_lock';
import { scopedRuntimeActions } from '@/appsdk/sessions/lib/runtime_action_scope';
import { runRuntimeCommand } from '@/appsdk/sessions/lib/runtime_command_retry';
import { controlRuntimeResponse } from '@/appsdk/sessions/lib/runtime_commands';
import {
	foregroundOwnsInput,
	getRuntimeResponseComposerState,
	runtimeExecutionIsActive,
	runtimeResponseActions,
	runtimeResponseIsActive,
	runtimeResponseTarget,
	selectedRuntimeResponse,
} from '@/appsdk/sessions/lib/runtime_presentation';
import { useSessionRuntimeSnapshot } from '@/appsdk/sessions/lib/session_runtime_store';
import { workflowAttachmentHandleKey } from '@/appsdk/sessions/lib/workflow_attachment_routing';
import { SessionActionChanged } from '@/appsdk/sessions/lib/workflow_session_commands';
import { useSessionResponseStreamSnapshot } from '@/appsdk/sessions/hooks/use_response_stream_snapshot';
import type { ComposerModelStatusPresentation } from '@/appsdk/sessions/components/modelcomposer/model_status_presentation';
import {
	ConversationActionButton,
	conversationUtilityActionButtonClasses,
	WorkflowRuntimeControls,
} from '@/appsdk/sessions/components/runtime/workflow_runtime_controls';
import { workflowPrimaryTextFromData } from '@/appsdk/sessions/components/workflowcomposer/workflow_input';

import type { ComposerBoxHandle } from '@/chats/composer/composer_box';
import type { WorkflowTimelineItem } from '@/chats/conversation/conversation_timeline';
import type { ChatWorkflowStarter } from '@/chats/conversation/starter_intent';
import type { ShortcutConfig } from '@/chats/lib/keyboard_shortcuts';
import type { MCPAppUIMessageEventDetail } from '@/chats/mcpapps/mcp_app_events';
import type { ChatTabState, PendingInitialResponse } from '@/chats/tabs/tabs_model';
import { ComposerAggregateActions, ComposerRuntimeActions } from '@/chats/composer/editor/composer_runtime_actions';
import { useInputRegistry } from '@/chats/composer/use_composer_registry';
import { useComposerAttention } from '@/chats/conversation/composer_attention';
import { ConversationDetailsMenu } from '@/chats/conversation/conversation_details_menu';
import { disposeConversationDiffPathCaches } from '@/chats/conversation/conversation_diff_cache';
import { ConversationDiffSources, useConversationDiffSources } from '@/chats/conversation/conversation_diff_sources';
import { TabInputPane } from '@/chats/conversation/conversation_input_host';
import { projectRuntimeConversationTimeline } from '@/chats/conversation/conversation_timeline';
import { useScrollRestore } from '@/chats/conversation/use_conversation_scroll';
import { WorkflowExecutionDetailsModal } from '@/chats/conversation/workflow_execution_details';
import { WorkflowHistoricalSettingsComparisonModal } from '@/chats/conversation/workflow_historical_settings_comparison';
import { WorkflowActivityCard } from '@/chats/conversation/workflow_milestone';
import { WorkflowTriggersModal } from '@/chats/conversation/workflow_triggers_modal';
import { MCP_APP_UI_MESSAGE_EVENT } from '@/chats/mcpapps/mcp_app_events';
import { ChatMessage } from '@/chats/messages/message';
import { messageWorkflowActivityFromExecution } from '@/chats/messages/message_workflow_activity';
import { pendingChatSubmissionIsAcknowledged } from '@/chats/tabs/tabs_model';
import { manualPlan, pendingComposer } from '@/chats/workflowsession/manual_action_plan';
import {
	ComposerReviewNeeded,
	recoverComposerItem,
	resolveComposerReview,
	runManualPlan,
} from '@/chats/workflowsession/run_response_batch';
import { formatWorkflowCanonicalValue, workflowSessionLabels } from '@/chats/workflowsession/session_labels';
import { INSPECT_TOOL_ACTIONS, printToolActionInspection } from '@/chats/workflowsession/tool_action_inspection';
import { useSendMessage } from '@/chats/workflowsession/use_session_submission';
import { isChatActionTransition, reportChatFailure } from '@/chats/workflowsession/workflow_commands';

function closed(tab?: ChatTabState) {
	return Boolean(
		tab &&
		(tab.runtimeStore?.getSnapshot().closing ||
			[Life.Closing, Life.Deleted, Life.Unavailable].includes(tab.sessionLifecycle))
	);
}

function pendingInitialResponseOwnsUserMessage(
	pending: PendingInitialResponse | undefined,
	message: UIConversationMessage,
	store: SessionRuntimeStore | undefined
): boolean {
	if (!pending || message.role !== RoleEnum.User) {
		return false;
	}

	return (
		message.id === pending.localMessageID ||
		pending.messageIDs?.includes(message.id) === true ||
		(pending.expectedExecutionID !== undefined &&
			store?.getExecutionIDForMessage(message.id) === pending.expectedExecutionID)
	);
}

function pendingInitialResponseOwnsAssistantMessage(
	pending: PendingInitialResponse | undefined,
	message: UIConversationMessage,
	store: SessionRuntimeStore | undefined
): boolean {
	const executionID = pending?.expectedExecutionID;

	if (!executionID || message.role !== RoleEnum.Assistant) {
		return false;
	}

	return store?.getExecutionIDForMessage(message.id) === executionID;
}

function initialResponseStatusLabel(pending: PendingInitialResponse): ComposerTipStatus {
	return pending.phase === 'preparing' ? 'Preparing request' : 'Waiting for response';
}

type ComposerTipStatus =
	| 'Sending request'
	| 'Preparing request'
	| 'Waiting for response'
	| 'Thinking'
	| 'Responding'
	| 'Response active'
	| 'Workflow active'
	| 'Workflow paused'
	| 'Response paused';

function recordedTipModel(message?: UIConversationMessage): string | undefined {
	return (
		message?.operationFacts?.runtimeModel?.modelName?.trim() ||
		message?.operationFacts?.resolution.model?.used?.displayName?.trim() ||
		message?.operationResolution?.model?.used?.displayName?.trim() ||
		undefined
	);
}

function hasResponseReasoning(message?: UIConversationMessage): boolean {
	return (
		message?.uiReasoningContents?.some(reasoning => {
			return (
				(reasoning?.summary ?? []).some(value => /\S/.test(value ?? '')) ||
				(reasoning?.thinking ?? []).some(value => /\S/.test(value ?? ''))
			);
		}) ?? false
	);
}

function latestBusyAssistantMessage(
	messages: UIConversationMessage[],
	store: SessionRuntimeStore | undefined,
	executionID: string | undefined
): UIConversationMessage | undefined {
	for (let index = messages.length - 1; index >= 0; index -= 1) {
		const message = messages[index];
		if (
			message?.role === RoleEnum.Assistant &&
			store?.isResponseBusyForMessage(message.id) &&
			(!executionID || store.getExecutionIDForMessage(message.id) === executionID)
		) {
			return message;
		}
	}
	return undefined;
}

function ComposerStatusTip({
	modelName,
	reasoningLabel,
	status: activity,
	responseMessage,
	streamSource,
	text,
	thinking,
}: {
	modelName: string;
	reasoningLabel?: string;
	status?: ComposerTipStatus;
	responseMessage?: UIConversationMessage;
	streamSource?: SessionResponseStreamSource;
	text?: string;
	thinking?: string;
}) {
	const readingResponse = activity === 'Waiting for response' || activity === 'Response active';
	const streamSnapshot = useSessionResponseStreamSnapshot(streamSource, readingResponse);
	let status = activity;

	if (readingResponse) {
		const hasText =
			/\S/.test(streamSnapshot.text) || /\S/.test(text ?? '') || /\S/.test(responseMessage?.uiContent ?? '');
		const hasThinking =
			/\S/.test(streamSnapshot.thinking) || /\S/.test(thinking ?? '') || hasResponseReasoning(responseMessage);

		if (hasText) {
			status = 'Responding';
		} else if (hasThinking) {
			status = 'Thinking';
		}
	}

	const details = [modelName, reasoningLabel, status].filter(Boolean);
	const paused = status === 'Workflow paused' || status === 'Response paused';

	return (
		<output
			className="flex max-w-full min-w-0 items-center gap-1.5 overflow-hidden text-xs whitespace-nowrap"
			aria-live={status ? 'polite' : 'off'}
			aria-label={details.join(', ')}
		>
			<span className="min-w-0 truncate font-medium">{modelName}</span>
			{reasoningLabel ? <span className="text-base-content/60 min-w-0 truncate">{reasoningLabel}</span> : null}
			{status ? (
				<>
					<span className="text-base-content/70 shrink-0">{status}</span>
					{!paused && <span className="loading loading-dots loading-sm shrink-0" aria-hidden="true" />}
				</>
			) : null}
		</output>
	);
}

function projectMessagesWithPendingSubmission(
	committedMessages: UIConversationMessage[],
	pendingSubmission: ChatTabState['pendingSubmission']
): UIConversationMessage[] {
	if (!pendingSubmission) {
		return committedMessages;
	}

	const pendingMessage: UIConversationMessage = {
		id: pendingSubmission.id,
		createdAt: pendingSubmission.createdAt,
		role: RoleEnum.User,
		status: Status.InProgress,
		uiContent: pendingSubmission.text,
	};

	if (pendingSubmission.replacesMessageID) {
		const index = committedMessages.findIndex(message => message.id === pendingSubmission.replacesMessageID);
		return [
			...committedMessages.slice(0, index < 0 ? pendingSubmission.authoritativeMessageCount : index),
			pendingMessage,
		];
	}

	return [...committedMessages, pendingMessage];
}

export interface ConversationAreaHandle {
	disposeTabRuntime(id: string): void;
	resetComposerForNewConversation(id: string): Promise<void>;
	hideComposer(id: string): void;
	restoreComposerFromSessionConfiguration(id: string, configuration: SessionConfiguration): Promise<void>;
	focusInput(id: string): void;
	openTemplateMenu(id: string): void;
	openToolMenu(id: string): void;
	openAttachmentMenu(id: string): void;
	openSystemPromptMenu(id: string): void;
	openSkillsMenu(id: string): void;
	openMCPMenu(id: string): void;
	openWorkspaceMenu(id: string): void;
	requestStopResponse(id: string): void;
	setScrollTopForTab(id: string, top: number): void;
	resetScrollToTop(id: string): void;
	getScrollTopByTabSnapshot(): Record<string, number>;
	applyWorkflowStarter(id: string, starter: ChatWorkflowStarter): Promise<boolean>;
}

interface Props {
	tabs: ChatTabState[];
	selectedTabId: string;
	mountedInputTabIds: ReadonlySet<string>;
	tabsRef: { current: ChatTabState[] };
	shortcutConfig: ShortcutConfig;
	initialScrollTopByTab?: Record<string, number>;
	updateTab: (id: string, update: (tab: ChatTabState) => ChatTabState) => void;
	openSessionForMCPAppMessage: (sessionID: string) => Promise<string | null>;
	getConversationForExport: () => Promise<string>;
	prepareSessionRuntimeForTab: (id: string, sessionID: string) => SessionRuntimeStore;
	discardPreparedSessionRuntimeForTab: (id: string, sessionID: string) => void;
}

interface HistoryDraft {
	store: SessionRuntimeStore;
	draft: WorkflowExecutionReuseDraft;
	entry: WorkflowEntryDescription;
}

const MessageList = memo(function MessageList({
	id,
	conversationID,
	messages,
	items,
	render,
}: {
	id: string;
	conversationID: string;
	messages: UIConversationMessage[];
	items: WorkflowTimelineItem[];
	render: (item: WorkflowTimelineItem, deferred: boolean) => ReactNode;
}) {
	const diffSources = useConversationDiffSources(id, conversationID, messages);
	const [ready, setReady] = useState(() =>
		messages.length >= 4 || messages.some(m => m.uiContent.length >= 4000) ? 0 : items.length
	);
	useEffect(() => {
		if (ready >= items.length) {
			return;
		}
		const advance = () => {
			startTransition(() => {
				setReady(n => Math.min(n + 1, items.length));
			});
		};
		if (typeof window.requestIdleCallback === 'function') {
			const job = window.requestIdleCallback(advance, { timeout: 250 });
			return () => {
				window.cancelIdleCallback(job);
			};
		}
		const job = setTimeout(advance, 16);
		return () => {
			clearTimeout(job);
		};
	}, [items.length, ready]);
	return (
		<ConversationDiffSources.Provider value={diffSources}>
			{items.map((item, index) => (
				<div
					key={item.id}
					data-chat-message-index={item.kind === 'message' ? index : undefined}
					data-workflow-message-id={item.kind === 'message' ? item.message.id : undefined}
					style={
						item.kind === 'message' ? { contentVisibility: 'auto', containIntrinsicSize: 'auto 12rem' } : undefined
					}
				>
					{render(item, index >= ready)}
				</div>
			))}
		</ConversationDiffSources.Provider>
	);
});

const MessageRow = memo(function MessageRow({
	message,
	edit,
	inspect,
	facts,
	...rest
}: {
	edit: (id: string) => void;
	inspect?: () => void;
	facts?: (id: string) => Promise<SessionModelOperationFacts | undefined>;
} & Omit<ComponentProps<typeof ChatMessage>, 'onEdit' | 'onLoadOperationFacts' | 'onInspectWorkflow'>) {
	const onEdit = useCallback(() => {
		edit(message.id);
	}, [edit, message.id]);
	const load = useCallback(async () => facts?.(message.id), [facts, message.id]);
	return (
		<ChatMessage
			{...rest}
			message={message}
			onEdit={onEdit}
			onInspectWorkflow={inspect}
			onLoadOperationFacts={facts ? load : undefined}
		/>
	);
});

export const ConversationArea = memo(
	forwardRef<ConversationAreaHandle, Props>(function ConversationArea(
		{
			tabs,
			tabsRef,
			selectedTabId,
			mountedInputTabIds,
			shortcutConfig,
			initialScrollTopByTab,
			updateTab,
			openSessionForMCPAppMessage,
			getConversationForExport,
			prepareSessionRuntimeForTab,
			discardPreparedSessionRuntimeForTab,
		},
		ref
	) {
		const tab = tabs.find(t => t.tabId === selectedTabId);
		const store = tab?.runtimeStore;
		const view = useSessionRuntimeSnapshot(store);
		const selected = useRef(selectedTabId);
		const [visibility, setVisibility] = useState<Record<string, boolean>>({});
		const composerPanelRef = useRef<HTMLDivElement | null>(null);
		const [composerOverlaySheetTail, setComposerOverlaySheetTail] = useState(0);
		const [composerModelStatusByTab, setComposerModelStatusByTab] = useState<
			Partial<Record<string, ComposerModelStatusPresentation>>
		>({});
		const [pins, setPins] = useState<Record<string, ComposerScopeTarget | undefined>>({});
		const requestedPin = pins[selectedTabId];
		const pin =
			requestedPin?.sessionID === tab?.sessionID &&
			view.executions.some(execution => execution.executionID === requestedPin?.executionID)
				? requestedPin
				: undefined;
		const pinRef = useRef(pin);
		useLayoutEffect(() => {
			selected.current = selectedTabId;
			pinRef.current = pin;
		}, [pin, selectedTabId]);

		const setVisible = useCallback(
			(id: string, visible: boolean) => {
				setVisibility(old => (old[id] === visible ? old : { ...old, [id]: visible }));
			},
			[setVisibility]
		);
		const setComposerModelStatus = useCallback((id: string, status: ComposerModelStatusPresentation) => {
			setComposerModelStatusByTab(previous => {
				const current = previous[id];

				if (current?.modelName === status.modelName && current?.reasoningLabel === status.reasoningLabel) {
					return previous;
				}

				return { ...previous, [id]: status };
			});
		}, []);

		const tabExists = useCallback((id: string) => tabsRef.current.some(t => t.tabId === id), [tabsRef]);
		const inputs = useInputRegistry({ tabExists });
		const reveal = useCallback(
			(id: string, fn: (input: ComposerBoxHandle) => void) => {
				setVisible(id, true);
				const apply = (n: number) => {
					if (selected.current !== id) {
						return;
					}
					const input = inputs.inputRefs.current.get(id);
					if (input) {
						fn(input);
					} else if (n) {
						requestAnimationFrame(() => {
							apply(n - 1);
						});
					}
				};
				requestAnimationFrame(() => {
					apply(2);
				});
			},
			[inputs.inputRefs, setVisible]
		);
		const focus = useCallback(
			(id: string) => {
				reveal(id, i => {
					i.focus();
				});
			},
			[reveal]
		);

		const scope = useMemo(() => pendingComposer(view, pin), [view, pin]);
		const busy = useComposerCommandBusy(store);
		const ready = Boolean(
			store &&
			tab?.sessionID === view.sessionID &&
			view.hydrated &&
			!view.needsResync &&
			!closed(tab) &&
			!tab?.editingMessageId &&
			tab?.pendingSubmission?.stage !== 'sending'
		);
		const locked = !ready || busy;
		const { forget } = useComposerAttention(selectedTabId, scope, !locked, setVisible);
		const [issue, setIssue] = useState<{ id: string; store?: SessionRuntimeStore; message: string }>();
		const [review, setReview] = useState<{ store: SessionRuntimeStore; episode: string; keys: string[] }>();
		const [details, setDetails] = useState<{ store: SessionRuntimeStore; id: string }>();
		const [history, setHistory] = useState<HistoryDraft>();
		const [triggerSession, setTriggerSession] = useState<string>();
		const [stop, setStop] = useState<{ store: SessionRuntimeStore; target: ComposerScopeTarget }>();
		const [triggerInfo, setTriggerInfo] = useState<{ key: string; declared: boolean }>();
		const key = JSON.stringify([view.sessionID, workflowSelectionKey(view.selection)]);

		useEffect(() => {
			if (!view.sessionID || !view.hydrated) {
				return;
			}
			let live = true;
			void api
				.getWorkflowEntryDescription({ sessionID: view.sessionID })
				.then(entry => {
					if (live) {
						setTriggerInfo({ key, declared: entry.triggers.length > 0 });
					}
				})
				.catch((error: unknown) => {
					if (live) {
						reportChatFailure('chat.trigger-options.failed', error);
					}
				});
			return () => {
				live = false;
			};
		}, [view.hydrated, view.sessionID, key]);
		const triggers =
			view.triggers.some(t => String(t.state) !== 'removed') || (triggerInfo?.key === key && triggerInfo.declared);
		const inspected = details?.store === store ? view.executions.find(e => e.executionID === details?.id) : undefined;

		const owner = useCallback(() => {
			const t = tabsRef.current.find(v => v.tabId === selectedTabId);
			const currentStore = t?.runtimeStore;

			if (
				!t ||
				!currentStore ||
				selected.current !== selectedTabId ||
				t.sessionID !== currentStore.sessionID ||
				!currentStore.getSnapshot().hydrated ||
				currentStore.getSnapshot().needsResync ||
				closed(t)
			) {
				throw new SessionActionChanged();
			}
			return currentStore;
		}, [selectedTabId, tabsRef]);

		const current = () => {
			const s = owner();
			const ownerTab = tabsRef.current.find(t => t.tabId === selectedTabId);
			if (pin !== pinRef.current || ownerTab?.editingMessageId || ownerTab?.pendingSubmission?.stage === 'sending') {
				throw new SessionActionChanged();
			}
			const latest = pendingComposer(s.getSnapshot(), pin);
			if (!latest.executionID || latest.executionID !== scope.executionID) {
				throw new SessionActionChanged();
			}
			return latest;
		};
		const run = useCallback(
			(perform: () => Promise<unknown>, message = 'The action could not be completed.') => {
				setIssue(undefined);
				void Promise.resolve()
					.then(perform)
					.catch((error: unknown) => {
						reportChatFailure('chat.action.failed', error, { tabID: selectedTabId });
						const currentStore = tabsRef.current.find(t => t.tabId === selectedTabId)?.runtimeStore;

						if (!isChatActionTransition(error) && selected.current === selectedTabId && currentStore) {
							setIssue({ id: selectedTabId, store: currentStore, message });
							setVisible(selectedTabId, true);
						}
					});
			},
			[selectedTabId, setVisible, tabsRef, setIssue]
		);

		const committedMessages = store ? view.conversation.messages : (tab?.conversation.messages ?? []);
		const pendingSubmission = tab?.pendingSubmission;
		const pendingSubmissionForProjection =
			pendingSubmission && !pendingChatSubmissionIsAcknowledged(pendingSubmission, committedMessages)
				? pendingSubmission
				: undefined;
		const messages = projectMessagesWithPendingSubmission(committedMessages, pendingSubmissionForProjection);
		const executionIDForMessage = (messageID: string) => store?.getExecutionIDForMessage(messageID);
		const timeline = projectRuntimeConversationTimeline(view, messages, executionIDForMessage);
		const scroll = useScrollRestore({
			selectedTabId,
			selectedTabIdRef: selected,
			initialScrollTopByTab,
			activeTabIsHydrating: !view.hydrated && Boolean(tab?.sessionID) && timeline.length === 0,
			messageCount: timeline.length,
			messageNavigationCount: timeline.filter(i => i.kind === 'message').length,
		});
		const acknowledge = useCallback(
			(id: string, config: SessionConfiguration, identity: string) =>
				inputs.inputRefs.current.get(id)?.acknowledgeRetainedSubmission(config, identity) ?? false,
			[inputs.inputRefs]
		);
		const submission = useSendMessage({
			tabsRef,
			tabExists,
			updateTab,
			prepareSessionRuntimeForTab,
			discardPreparedSessionRuntimeForTab,
			scrollTabToBottomSoon: scroll.scrollTabToBottomSoon,
			clearScrollForReplacement: scroll.clearScrollForReplacement,
			loadExternalMessageForTab: inputs.loadExternalMessageForTab,
			acknowledgeRetainedSubmissionForTab: acknowledge,
		});
		const checkDelivery = submission.retryOriginalSubmissionForTab;
		const unknown =
			tab?.submissionRecovery && tab.pendingSubmission?.stage !== 'sending' ? tab.submissionRecovery : undefined;
		const checked = useRef(new Map<string, string>());
		useEffect(() => {
			if (!unknown || checked.current.get(selectedTabId) === unknown.commandID) {
				return;
			}
			checked.current.set(selectedTabId, unknown.commandID);
			void checkDelivery(selectedTabId).catch((error: unknown) => {
				reportChatFailure('chat.delivery-check.failed', error, { tabID: selectedTabId });
			});
		}, [checkDelivery, selectedTabId, unknown]);

		const forceVisible = Boolean(tab?.runtimeError || tab?.preparationFailure || closed(tab) || unknown);
		const visible =
			forceVisible || Boolean(tab && (visibility[selectedTabId] ?? (!tab.sessionID && messages.length === 0)));

		/*
		 * In desktop overlay-chrome mode, the sleeve rail overlaps the
		 * conversation sheet. Give that sheet a real trailing padding area
		 * equal to the visible sleeve body, so a message behind an opaque
		 * puller can be scrolled fully above it.
		 *
		 * The chrome height is the lower bound while the sleeve is closed.
		 * When the sleeve is open, the body surface normally supplies the
		 * larger paper-like trailing area.
		 */
		useLayoutEffect(() => {
			const panel = composerPanelRef.current;
			const chrome = panel?.querySelector<HTMLElement>('[data-edge-panel-chrome]');
			const surface = panel?.querySelector<HTMLElement>('[data-edge-panel-body]');

			if (typeof window === 'undefined' || !chrome || !surface) {
				setComposerOverlaySheetTail(cur => (cur === 0 ? cur : 0));
				return;
			}

			let active = true;
			const update = () => {
				if (!active) {
					return;
				}

				const chromeIsOverlay = window.getComputedStyle(chrome).position === 'absolute';
				const chromeHeight = Math.ceil(chrome.getBoundingClientRect().height);
				const surfaceHeight = Math.ceil(surface.getBoundingClientRect().height);
				const next = chromeIsOverlay ? Math.max(surfaceHeight, chromeHeight) : 0;

				setComposerOverlaySheetTail(cur => (cur === next ? cur : next));
			};

			const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(update);

			observer?.observe(chrome);
			observer?.observe(surface);
			window.addEventListener('resize', update);
			update();

			return () => {
				active = false;
				observer?.disconnect();
				window.removeEventListener('resize', update);
			};
		}, [selectedTabId, visible]);

		const pendingInitialResponse = tab?.pendingInitialResponse;
		const initialResponseID = pendingInitialResponse?.localMessageID ?? pendingInitialResponse?.expectedExecutionID;
		const [startedInitialResponseID, setStartedInitialResponseID] = useState<string>();
		const initialResponseHasStarted = initialResponseID !== undefined && startedInitialResponseID === initialResponseID;

		// The runtime owns the activity lifecycle. A mounted message row is
		// not required for the composer to display workflow progress.
		const active = selectedRuntimeResponse(view, pin);
		const tipExecutionID =
			pin?.executionID ??
			tab?.pendingExecutionID ??
			pendingInitialResponse?.expectedExecutionID ??
			active?.executionID ??
			scope.executionID ??
			view.foregroundExecutionID;
		const tipExecution = view.executions.find(candidate => candidate.executionID === tipExecutionID);
		const response =
			active &&
			active.executionID === tipExecutionID &&
			(runtimeResponseIsActive(active) || active.state === SessionTurnState.Paused)
				? active
				: view.responses.find(
						candidate =>
							candidate.executionID === tipExecutionID &&
							(runtimeResponseIsActive(candidate) || candidate.state === SessionTurnState.Paused)
					);
		const streamMessage = response
			? store?.getMessageForResponse(response.executionID, response.workItemID)
			: latestBusyAssistantMessage(committedMessages, store, tipExecutionID);
		const generating = Boolean(
			(response && getRuntimeResponseComposerState(view, response).generating) ||
			(streamMessage && store?.isResponseBusyForMessage(streamMessage.id))
		);

		function tipActivity(): ComposerTipStatus | undefined {
			if (!tab || closed(tab)) {
				return undefined;
			}
			if (pendingSubmission?.stage === 'sending') {
				return 'Sending request';
			}
			if (tab.pendingExecutionID && !tipExecution) {
				return 'Waiting for response';
			}
			if (tipExecution?.outcome) {
				return undefined;
			}
			if (tipExecution?.state === WorkflowExecutionState.Paused) {
				return 'Workflow paused';
			}
			if (response?.state === SessionTurnState.Paused) {
				return 'Response paused';
			}
			if (generating) {
				return 'Waiting for response';
			}
			if (response) {
				return 'Response active';
			}
			if (pendingInitialResponse) {
				return initialResponseStatusLabel(pendingInitialResponse);
			}
			if (pendingSubmission?.stage === 'preparing') {
				return 'Preparing request';
			}
			if (tipExecution && runtimeExecutionIsActive(tipExecution)) {
				return 'Workflow active';
			}
			return !pin && !tipExecution && view.hasLiveWork ? 'Workflow active' : undefined;
		}

		const tipStatus = tipActivity();

		const savedModel = submission.submittedModels[selectedTabId];
		const submittedModel =
			savedModel &&
			savedModel.sessionID === tab?.sessionID &&
			(!tipExecutionID || !savedModel.executionID || savedModel.executionID === tipExecutionID)
				? savedModel
				: undefined;
		const tipSelection = pendingInitialResponse ?? submittedModel;
		const composerModelStatus = composerModelStatusByTab[selectedTabId];
		const tipModelName =
			composerModelStatus?.modelName ||
			tipSelection?.modelName?.trim() ||
			recordedTipModel(streamMessage) ||
			recordedTipModel(
				committedMessages.findLast(
					message =>
						(!tipExecutionID || store?.getExecutionIDForMessage(message.id) === tipExecutionID) &&
						Boolean(recordedTipModel(message))
				)
			) ||
			'Loading models…';
		const tipReasoningLabel = composerModelStatus
			? composerModelStatus.reasoningLabel
			: tipSelection?.reasoningLabel?.trim() || undefined;
		const streamSource = streamMessage ? store?.getStreamSourceForMessage(streamMessage.id) : undefined;

		const { loadExternalMessageForTab } = inputs;
		useEffect(() => {
			const listener = (event: Event) => {
				const detail = (event as CustomEvent<MCPAppUIMessageEventDetail>).detail;
				const text = detail?.message?.text?.trim();
				const sessionID = detail?.instance?.session?.sessionID;
				if (!text || !sessionID) {
					return;
				}
				const apply = async () => {
					const id =
						tabsRef.current.find(t => t.sessionID === sessionID)?.tabId ??
						(await openSessionForMCPAppMessage(sessionID));
					if (!id || !(await loadExternalMessageForTab(id, { text, appendToDraft: true }))) {
						return false;
					}
					setVisible(id, true);
					if (selected.current === id) {
						focus(id);
					}
					return true;
				};
				detail.accept?.(
					apply().catch((error: unknown) => {
						reportChatFailure('chat.app-draft.failed', error);
						return false;
					})
				);
			};
			window.addEventListener(MCP_APP_UI_MESSAGE_EVENT, listener);
			return () => {
				window.removeEventListener(MCP_APP_UI_MESSAGE_EVENT, listener);
			};
		}, [focus, loadExternalMessageForTab, openSessionForMCPAppMessage, setVisible, tabsRef]);

		useAttachmentsDropTarget({
			selectedTabIdRef: selected,
			tabExists,
			tryApplyDropToTab: (id, payload) => {
				const ok = inputs.tryApplyDropToTab(id, payload);
				if (ok) {
					setVisible(id, true);
				}
				return ok;
			},
			queuePendingDrop: (id, payload) => {
				inputs.queuePendingDrop(id, payload);
				setVisible(id, true);
			},
			flushPendingDrops: inputs.flushPendingDrops,
		});
		const { scrollActivePageBy } = scroll;
		useEffect(() => {
			const listener = (e: KeyboardEvent) => {
				if (
					e.defaultPrevented ||
					e.altKey ||
					e.ctrlKey ||
					e.metaKey ||
					!['PageDown', 'PageUp'].includes(e.key) ||
					document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]') ||
					(e.target instanceof HTMLElement &&
						(e.target.isContentEditable ||
							e.target.closest(
								'input, textarea, select, [data-disable-app-shortcuts="true"], [data-disable-chat-shortcuts="true"], [data-local-shortcuts="true"]'
							)))
				) {
					return;
				}
				e.preventDefault();
				scrollActivePageBy(e.key === 'PageDown' ? 1 : -1);
			};
			window.addEventListener('keydown', listener);
			return () => {
				window.removeEventListener('keydown', listener);
			};
		}, [scrollActivePageBy]);

		const askStop = (id: string, target?: WorkflowResponseTarget) => {
			const s = tabsRef.current.find(t => t.tabId === id)?.runtimeStore;
			if (!s) {
				return;
			}
			const v = s.getSnapshot();
			const execution = v.executions.find(e => e.executionID === v.foregroundExecutionID);
			if (!target && execution && runtimeExecutionIsActive(execution)) {
				setStop({ store: s, target: { sessionID: s.sessionID, executionID: execution.executionID } });
			} else {
				const r = selectedRuntimeResponse(v, target);
				if (r && runtimeResponseIsActive(r)) {
					setStop({ store: s, target: runtimeResponseTarget(s.sessionID, r) });
				}
			}
		};
		const resetScope = (id: string) => {
			setPins(p => ({ ...p, [id]: undefined }));
		};
		useImperativeHandle(ref, () => ({
			disposeTabRuntime: id => {
				inputs.disposeInputRuntime(id);
				scroll.disposeScrollRuntime(id);
				disposeDiffApplyControllerCaches(id);
				disposeConversationDiffPathCaches(id);
				checked.current.delete(id);
				forget(id);
				submission.forgetSubmittedModel(id);
				resetScope(id);
				setVisibility(old => {
					let next = { ...old };
					next = omitManyKeys(next, [id]);
					return next;
				});
				setComposerModelStatusByTab(previous => {
					if (previous[id] === undefined) {
						return previous;
					}

					return omitManyKeys(previous, [id]);
				});
			},
			resetComposerForNewConversation: inputs.resetComposerForNewConversation,
			hideComposer: id => {
				forget(id);
				resetScope(id);
				setVisible(id, false);
			},
			restoreComposerFromSessionConfiguration: inputs.restoreSessionConfiguration,
			applyWorkflowStarter: inputs.applyWorkflowStarterToComposer,
			focusInput: focus,
			requestStopResponse: askStop,
			openTemplateMenu: id => {
				reveal(id, i => {
					i.openTemplateMenu();
				});
			},
			openToolMenu: id => {
				reveal(id, i => {
					i.openToolMenu();
				});
			},
			openAttachmentMenu: id => {
				reveal(id, i => {
					i.openAttachmentMenu();
				});
			},
			openSystemPromptMenu: id => {
				reveal(id, i => {
					i.openSystemPromptMenu();
				});
			},
			openSkillsMenu: id => {
				reveal(id, i => {
					i.openSkillsMenu();
				});
			},
			openMCPMenu: id => {
				reveal(id, i => {
					i.openMCPMenu();
				});
			},
			openWorkspaceMenu: id => {
				reveal(id, i => {
					i.openWorkspaceMenu();
				});
			},
			setScrollTopForTab: scroll.setScrollTopForTab,
			resetScrollToTop: scroll.resetScrollToTop,
			getScrollTopByTabSnapshot: scroll.getScrollTopByTabSnapshot,
		}));

		const loads = useRef(
			new WeakMap<SessionRuntimeStore, Map<string, Promise<SessionModelOperationFacts | undefined>>>()
		);
		const loadFacts = useCallback(
			async (id: string) => {
				const factsStore = tabsRef.current.find(t => t.tabId === selectedTabId)?.runtimeStore;
				if (!factsStore || factsStore.getSnapshot().needsResync) {
					return undefined;
				}

				const request = factsStore.getResponseOperationFactsRequestForMessage(id);
				if (!request) {
					return undefined;
				}

				const cached = factsStore.getResponseOperationFacts(request);
				if (cached) {
					return cached.operation;
				}

				const opKey = workflowResponseOperationFactsKey(request.target, request.operationID);
				const pending =
					loads.current.get(factsStore) ?? new Map<string, Promise<SessionModelOperationFacts | undefined>>();
				loads.current.set(factsStore, pending);

				const existing = pending.get(opKey);
				if (existing) {
					return existing;
				}

				const job = api
					.getWorkflowResponseOperationFacts(request)
					.then(facts => {
						const latestStore = tabsRef.current.find(t => t.tabId === selectedTabId)?.runtimeStore;
						const latest = latestStore?.getResponseOperationFactsRequestForMessage(id);

						if (!latest || workflowResponseOperationFactsKey(latest.target, latest.operationID) !== opKey) {
							return undefined;
						}

						if (latestStore !== factsStore) {
							return undefined;
						}

						factsStore.applyResponseOperationFacts(facts);
						return facts.operation;
					})
					.catch((error: unknown) => {
						throw reportChatFailure('chat.message-details.failed', error);
					})
					.finally(() => pending.delete(opKey));

				pending.set(opKey, job);
				return job;
			},
			[selectedTabId, tabsRef]
		);

		const beginEdit = submission.beginEditMessageForTab;
		const edit = useCallback(
			(id: string) => {
				run(async () => {
					if (await beginEdit(selectedTabId, id)) {
						setPins(p => ({ ...p, [selectedTabId]: undefined }));
						focus(selectedTabId);
					}
				});
			},
			[beginEdit, focus, run, selectedTabId, setPins]
		);
		const render = (item: WorkflowTimelineItem, deferred: boolean) => {
			if (item.kind === 'activity') {
				const id = item.activity.executionID;
				return (
					<WorkflowActivityCard
						activity={item.activity}
						onInspectExecution={
							store && id
								? () => {
										setDetails({ store, id });
									}
								: undefined
						}
					/>
				);
			}
			const m = item.message;
			const next = messages[item.messageIndex + 1];
			const id = store?.getExecutionIDForMessage(m.id);
			const execution = view.executions.find(e => e.executionID === id);
			const pending = m.id === pendingSubmission?.id;
			const ownsInitialResponse = pendingInitialResponseOwnsUserMessage(pendingInitialResponse, m, store);
			const ownsInitialAssistantResponse = pendingInitialResponseOwnsAssistantMessage(pendingInitialResponse, m, store);
			const waitingForInitialResponse = ownsInitialResponse && !initialResponseHasStarted;
			const streaming = pending || waitingForInitialResponse || (store?.isResponseBusyForMessage(m.id) ?? false);

			/*
			 * Keep an initially empty assistant row mounted until the durable
			 * message projection receives its first content.
			 */
			const deferRichRendering = deferred && !streaming;

			return (
				<MessageRow
					message={m}
					isBusy={streaming}
					isEditing={m.id === tab?.editingMessageId}
					deferRichRendering={deferRichRendering}
					edit={edit}
					inspect={
						store && id
							? () => {
									setDetails({ store, id });
								}
							: undefined
					}
					facts={store?.getResponseOperationFactsRequestForMessage(m.id) ? loadFacts : undefined}
					turnContextMessage={
						m.role !== RoleEnum.User || !m.modelOperationID || next?.modelOperationID === m.modelOperationID
							? next
							: undefined
					}
					streamSource={store?.getStreamSourceForMessage(m.id)}
					onStreamingActivity={
						streaming && ownsInitialAssistantResponse && initialResponseID && !initialResponseHasStarted
							? () => {
									setStartedInitialResponseID(initialResponseID);
								}
							: undefined
					}
					responseTiming={
						view.responseTimingByMessageID.get(m.id) ??
						(pending
							? { startedAt: tab?.pendingSubmission?.createdAt }
							: waitingForInitialResponse && pendingInitialResponse
								? { startedAt: pendingInitialResponse.startedAt }
								: undefined)
					}
					workflowActivity={execution ? messageWorkflowActivityFromExecution(execution) : undefined}
				/>
			);
		};

		const execCommand = (
			id: string,
			subject: string,
			execute: (cmd: {
				meta: { id: string; expectedExecutionRevision: number };
				sessionID: string;
				executionID: string;
			}) => Promise<WorkflowSessionCommandReceipt>
		) => {
			const s = owner();
			const e = s.getExecution(id);
			if (!e) {
				throw new SessionActionChanged();
			}
			return runRuntimeCommand(
				s.sessionID,
				JSON.stringify([subject, id]),
				commandID => ({
					meta: { id: commandID, expectedExecutionRevision: e.revision },
					sessionID: s.sessionID,
					executionID: id,
				}),
				execute,
				subject
			);
		};
		const selectScope = (target: ComposerScopeTarget) => {
			if (owner().sessionID !== target.sessionID) {
				throw new SessionActionChanged();
			}
			setDetails(undefined);
			setPins(p => ({ ...p, [selectedTabId]: target }));
			focus(selectedTabId);
		};
		const execution = view.executions.find(e => e.executionID === scope.executionID);
		const controls = {
			execution,
			response: active,
			actions: active ? runtimeResponseActions(view, active) : [],
			executionActions: execution ? scopedRuntimeActions(view, execution.executionID) : [],
			onToggleWorkflowPause: () => {
				run(async () => {
					if (!execution || !triggers) {
						throw new SessionActionChanged();
					}
					await execCommand(
						execution.executionID,
						execution.state === WorkflowExecutionState.Paused ? 'Resume workflow' : 'Pause workflow',
						cmd =>
							execution.state === WorkflowExecutionState.Paused ? api.resumeExecution(cmd) : api.pauseExecution(cmd)
					);
				});
			},
			onCancelExecution: () => {
				if (store && execution) {
					setStop({ store, target: { sessionID: store.sessionID, executionID: execution.executionID } });
				}
			},
			onToggleResponsePause: () => {
				run(async () => {
					if (!active) {
						throw new SessionActionChanged();
					}
					await controlRuntimeResponse(
						owner(),
						runtimeResponseTarget(view.sessionID, active),
						active.state === SessionTurnState.Paused ? Control.Resume : Control.Pause
					);
				});
			},
			onStopResponse: () => {
				if (active) {
					askStop(selectedTabId, runtimeResponseTarget(view.sessionID, active));
				}
			},
			onHoldAutomation: () => {
				automation(true);
			},
			onResumeAutomation: () => {
				automation(false);
			},
		};
		function automation(enabled: boolean) {
			run(async () => {
				if (!active) {
					throw new SessionActionChanged();
				}
				const s = owner();
				const r = s.getResponse(active.executionID, active.workItemID);
				if (!(enabled ? r?.automation?.canHoldAutomaticFollowUp : r?.automation?.canResumeAutomaticFollowUp)) {
					throw new SessionActionChanged();
				}
				await controlRuntimeResponse(s, runtimeResponseTarget(s.sessionID, active), Control.SetAutomationHold, {
					continuationHold: true,
					enabled,
					...(enabled ? { holdScope: SessionAutomationHoldScope.OneBatch } : {}),
				});
			});
		}
		const persist = async (selection: WorkflowSelectionRequest, overrides: WorkflowDestinationOverride[]) => {
			const s = owner();
			await runRuntimeCommand(
				s.sessionID,
				`destinations:${workflowSelectionKey(selection)}:${JSON.stringify(overrides)}`,
				id => ({
					meta: { id, expectedBindingGeneration: s.getCommandState().selection?.generation },
					sessionID: s.sessionID,
					workflowSelection: selection,
					overrides,
				}),
				cmd => api.setWorkflowDestinationPreferences(cmd),
				'Save destination preferences'
			);
			return true;
		};
		const useResult = async () => {
			const s = owner();
			if (!inspected?.result?.present || inspected.result.value === undefined) {
				throw new SessionActionChanged();
			}
			const entry = await api.getWorkflowEntryDescription({ sessionID: s.sessionID });
			const w = entry.presentation.messageWorkflow;
			if (owner() !== s || w.availability !== WorkflowOptionAvailability.Available) {
				throw new SessionActionChanged();
			}
			if (
				await loadExternalMessageForTab(selectedTabId, {
					text: formatWorkflowCanonicalValue(inspected.result.value),
					sessionConfiguration: structuredClone(s.getSnapshot().composerConfiguration),
					workflowResultSource: { executionID: inspected.executionID, expectedExecutionRevision: inspected.revision },
					workflowSelection: { workflow: w.workflow },
				})
			) {
				resetScope(selectedTabId);
				setDetails(undefined);
				focus(selectedTabId);
			}
		};
		const publishResult = async () => {
			const s = owner();
			const boundary = s.getCommandState().conversationBoundary;
			if (!inspected?.result?.present || !boundary) {
				throw new SessionActionChanged();
			}
			await runRuntimeCommand(
				s.sessionID,
				JSON.stringify(['publish', inspected.executionID, boundary]),
				id => ({ meta: { id }, sessionID: s.sessionID, executionID: inspected.executionID, boundary }),
				cmd => api.publishExecutionResult(cmd),
				'Publish result'
			);
		};
		const prepareHistory = async () => {
			const s = owner();
			if (!inspected) {
				throw new SessionActionChanged();
			}
			const [draft, entry] = await Promise.all([
				api.prepareExecutionReuseDraft(s.sessionID, inspected.executionID),
				api.getWorkflowEntryDescription({ sessionID: s.sessionID }),
			]);
			if (owner() !== s || draft.sessionID !== s.sessionID || draft.executionID !== inspected.executionID) {
				throw new SessionActionChanged();
			}
			setDetails(undefined);
			setHistory({ store: s, draft, entry });
		};
		const useHistory = async () => {
			if (!history?.draft.available || owner() !== history.store) {
				throw new SessionActionChanged();
			}
			const { draft } = history;
			const entry = await api.getWorkflowEntryDescription({ sessionID: draft.sessionID, selection: draft.workflow });
			if (owner() !== history.store) {
				throw new SessionActionChanged();
			}
			const routed = (draft.workflowAttachments ?? []).flatMap(group =>
				group.attachments.map(handle => ({ handle, destination: group.destination }))
			);
			const text = draft.sharedMessage?.text ?? '';
			if (
				await loadExternalMessageForTab(selectedTabId, {
					text: text.trim() ? text : (workflowPrimaryTextFromData(entry.input, draft.businessInput) ?? text),
					sessionConfiguration: structuredClone(draft.configuration),
					attachmentHandles: structuredClone([
						...(draft.sharedMessage?.attachments ?? []),
						...routed.map(v => v.handle),
					]),
					workflowAttachmentRoutes: Object.fromEntries(
						routed.map(v => [workflowAttachmentHandleKey(v.handle), v.destination])
					),
					workflowSelection: structuredClone(draft.workflow),
					workflowData: structuredClone(draft.businessInput),
					appContext: structuredClone(draft.sharedMessage?.appContext ?? []),
					workflowDestinationOverrides: structuredClone(draft.destinationOverrides ?? []),
					workflowLimits: {
						turn: structuredClone(draft.turnLimits),
						execution: structuredClone(draft.executionLimits),
					},
				})
			) {
				resetScope(selectedTabId);
				setHistory(undefined);
				focus(selectedTabId);
			}
		};

		const command = (operation: (s: SessionRuntimeStore) => Promise<unknown>) => {
			run(async () => {
				const s = owner();
				await withComposerCommand(s, () => operation(s));
			});
		};
		const runPlan = (k: string | undefined, submit: boolean) => {
			const plan = manualPlan(scope, k, submit);
			if (plan && !locked) {
				command(async s => {
					try {
						await runManualPlan(s, current, plan, submit);
					} catch (error) {
						if (!(error instanceof ComposerReviewNeeded)) {
							throw error;
						}
						const latest = current();
						if (latest.episode !== scope.episode) {
							throw new SessionActionChanged();
						}
						setReview({ store: s, episode: latest.episode, keys: error.keys });
						setVisible(selectedTabId, true);
					}
				});
			}
		};
		const aggregateActions =
			store && !tab?.editingMessageId ? (
				<ComposerAggregateActions scope={scope} locked={locked} run={runPlan} />
			) : undefined;
		const actionStrip =
			store && !tab?.editingMessageId ? (
				<ComposerRuntimeActions
					key={scope.episode}
					scope={scope}
					review={review?.store === store && review?.episode === scope.episode ? review.keys : undefined}
					setReview={keys => {
						setReview(keys && store ? { store, episode: scope.episode, keys } : undefined);
					}}
					locked={locked}
					run={runPlan}
					resolve={async action => {
						const s = owner();
						try {
							await withComposerCommand(s, () => resolveComposerReview(s, current, action));
						} catch (error) {
							throw reportChatFailure('chat.review.failed', error);
						}
					}}
					recover={(row, choice) => {
						command(s => recoverComposerItem(s, current, row, choice));
					}}
					select={selectScope}
					leave={
						pin
							? () => {
									resetScope(selectedTabId);
								}
							: undefined
					}
					discard={target => {
						command(async s => {
							const rFound = current().visibleResponses.find(
								r => r.executionID === target.executionID && r.workItemID === target.workItemID
							);
							if (!rFound || !getRuntimeResponseComposerState(s.getSnapshot(), rFound).hasStagedContinuation) {
								throw new SessionActionChanged();
							}
							await controlRuntimeResponse(
								s,
								target,
								Control.UpdateContinuation,
								{
									expectedInputRevision: rFound.continuation.revision,
									continuation: { ...rFound.continuation, appContext: [] },
								},
								'Discard App context'
							);
						});
					}}
				/>
			) : undefined;
		const reply =
			scope.replies.length === 1 ? scope.replies[0] : scope.responses.length === 1 ? scope.responses[0] : undefined;
		const state = getRuntimeResponseComposerState(view, reply);
		const replyMode =
			!tab?.editingMessageId && Boolean(pin || (scope.responses.length > 0 && foregroundOwnsInput(view)));
		useEffect(() => {
			if (!store) {
				return;
			}
			const inspect = () => {
				printToolActionInspection(store, scope, {
					tabID: selectedTabId,
					ready,
					busy,
					locked,
					visible,
					replyMode,
					targetWorkItemID: reply?.workItemID,
					canContinue: state.canContinueWithoutDraft,
					preparingStage: tab?.pendingSubmission?.stage,
				});
			};
			window.addEventListener(INSPECT_TOOL_ACTIONS, inspect);
			return () => {
				window.removeEventListener(INSPECT_TOOL_ACTIONS, inspect);
			};
		}, [
			store,
			scope,
			selectedTabId,
			ready,
			busy,
			locked,
			visible,
			replyMode,
			reply?.workItemID,
			state.canContinueWithoutDraft,
			tab?.pendingSubmission?.stage,
		]);

		const activeStop =
			stop?.store === store &&
			(stop?.target.workItemID
				? view.responses.some(
						resp =>
							resp.executionID === stop.target.executionID &&
							resp.workItemID === stop.target.workItemID &&
							runtimeResponseIsActive(resp)
					)
				: view.executions.some(
						currentExecution =>
							currentExecution.executionID === stop?.target.executionID && runtimeExecutionIsActive(currentExecution)
					))
				? stop
				: undefined;
		const deliveryButton = unknown && (
			<div className="flex shrink-0 items-center gap-1 text-xs">
				<span>Delivery not confirmed.</span>
				<button
					type="button"
					className="btn btn-ghost btn-xs"
					onClick={() => {
						run(
							() => checkDelivery(selectedTabId, Boolean(tab?.retainedSubmission)),
							'Delivery could not be confirmed.'
						);
					}}
				>
					{tab?.retainedSubmission ? 'Retry send' : 'Check delivery'}
				</button>
			</div>
		);
		const composerNotice = (
			<>
				{deliveryButton}
				{closed(tab) && (
					<div className="px-2 py-1 text-xs">
						This conversation is closed to new messages.
						{view.closing?.retryable && (
							<button
								type="button"
								className="btn btn-ghost btn-xs"
								onClick={() => {
									run(async () => {
										const closing = store?.getSnapshot().closing;
										if (!store || !closing?.retryable) {
											throw new SessionActionChanged();
										}
										await runRuntimeCommand(
											store.sessionID,
											`delete:${closing.commandID}`,
											id => ({
												meta: { id: closing.retryCommandID ?? closing.commandID ?? id },
												sessionID: store.sessionID,
											}),
											cmd => api.deleteSession(cmd),
											'Delete conversation'
										);
									});
								}}
							>
								Retry deletion
							</button>
						)}
					</div>
				)}
			</>
		);
		return (
			<>
				<div
					className="relative col-start-1 row-start-1 mt-2 grid min-h-0 min-w-0 grid-cols-[minmax(0,1fr)] overflow-hidden"
					style={{ gridTemplateRows: 'minmax(0, 1fr) fit-content(75%)' }}
				>
					<div
						ref={scroll.setScrollContainerRef}
						onScroll={scroll.handleScroll}
						className="col-start-1 row-start-1 size-full min-h-0 min-w-0 overflow-y-auto overscroll-contain pt-4 pb-2"
						style={{ scrollbarGutter: 'stable both-edges', overflowAnchor: 'none' }}
					>
						<div className="mx-auto w-19/20 pb-4">
							<div
								ref={scroll.setScrollContentRef}
								style={composerOverlaySheetTail > 0 ? { paddingBottom: composerOverlaySheetTail } : undefined}
							>
								{tab?.isHydrating && timeline.length === 0 ? (
									<div className="flex min-h-128 items-center justify-center">
										<span className="loading loading-dots" aria-label="Loading conversation" />
									</div>
								) : (
									<MessageList
										key={`${selectedTabId}:${tab?.conversation.id}`}
										id={selectedTabId}
										conversationID={tab?.conversation.id ?? ''}
										items={timeline}
										messages={messages}
										render={render}
									/>
								)}
							</div>
							<div ref={scroll.setScrollFooterRef} className="h-px" aria-hidden="true" />
						</div>
					</div>
					<div className="bg-base-200 z-30 col-start-1 row-start-1 mt-3 mr-3 flex max-h-[calc(100%-1rem)] flex-col items-center gap-1 self-start justify-self-end overflow-y-auto rounded-2xl p-1">
						<fieldset className="flex flex-col gap-1" aria-label="Conversation actions">
							<ConversationDetailsMenu
								executions={[...view.executions]}
								onInspectExecution={id => {
									if (store) {
										setDetails({ store, id });
									}
								}}
							/>
							<HoverTip content="Export conversation" placement="left">
								<DownloadButton
									language="json"
									size={20}
									valueFetcher={getConversationForExport}
									fileprefix="conversation"
									className={conversationUtilityActionButtonClasses}
									disabled={!tab?.sessionID || !view.hydrated}
									aria-label="Export conversation"
								/>
							</HoverTip>
						</fieldset>
					</div>
					<div className="bg-base-200 z-30 col-start-1 row-start-1 mr-3 mb-3 flex max-h-[calc(100%-1rem)] flex-col items-center gap-1 place-self-end overflow-y-auto rounded-2xl p-1">
						<nav className="flex flex-col" aria-label={workflowSessionLabels.navigation}>
							<ButtonScrollToTop
								show
								iconSize={20}
								onScrollToTop={scroll.scrollActiveToTop}
								disabled={scroll.isAtTop}
								className={conversationUtilityActionButtonClasses}
							/>
							<button
								type="button"
								className={conversationUtilityActionButtonClasses}
								disabled={!scroll.canJumpToPreviousMessage}
								onClick={scroll.scrollActiveToPreviousMessage}
								aria-label="Previous message"
							>
								<LuChevronUp size={20} />
							</button>
							<button
								type="button"
								className={conversationUtilityActionButtonClasses}
								disabled={!scroll.canJumpToNextMessage}
								onClick={scroll.scrollActiveToNextMessage}
								aria-label="Next message"
							>
								<LuChevronDown size={20} />
							</button>
							<ButtonScrollToBottom
								show
								iconSize={20}
								onScrollToBottom={scroll.scrollActiveToBottom}
								disabled={scroll.isAtBottom}
								className={conversationUtilityActionButtonClasses}
							/>
						</nav>
					</div>
					<EdgePanel
						ref={composerPanelRef}
						edge="bottom"
						mode="docked"
						chromeMode="overlay"
						maxExtent="100%"
						className="col-start-1 row-start-2"
						bodyClassName="pt-1"
						label="Message composer"
						open={visible}
						openLabel="Open composer"
						closeLabel="Hide composer"
						openIcon={<LuSquarePen size={22} />}
						toggleDisabled={!tab || forceVisible}
						toggleTipOnRail
						toggleTip={
							tab ? (
								<ComposerStatusTip
									modelName={tipModelName}
									reasoningLabel={tipReasoningLabel}
									status={tipStatus}
									responseMessage={streamMessage}
									streamSource={streamSource}
									text={response?.text}
									thinking={response?.thinking}
								/>
							) : undefined
						}
						toggleTipOpen={!visible || tipStatus !== undefined}
						toggleTipClassName="bg-base-200 border-base-300 pointer-events-none select-none max-w-[min(30rem,calc(100vw-2rem))] overflow-hidden rounded-full border px-2 py-1 shadow-xs"
						onOpenChange={next => {
							if (next) {
								focus(selectedTabId);
							} else {
								setVisible(selectedTabId, false);
							}
						}}
						endActions={
							<>
								{triggers && tab?.sessionID && (
									<ConversationActionButton
										label="Manage Workflow triggers"
										disabled={locked}
										onClick={() => {
											setTriggerSession(tab.sessionID);
										}}
									>
										<LuClock size={20} />
									</ConversationActionButton>
								)}
								{triggers && <WorkflowRuntimeControls {...controls} group="workflow" disabled={locked} />}
								<WorkflowRuntimeControls {...controls} disabled={locked} />
							</>
						}
					>
						<div className="min-w-0">
							{tabs
								.filter(t => t.tabId === selectedTabId || t.isBusy || mountedInputTabIds.has(t.tabId))
								.map(t => {
									const activeTab = t.tabId === selectedTabId;
									const v = activeTab ? view : t.runtimeStore?.getSnapshot();
									const continuing = activeTab && replyMode;
									const target = continuing && reply ? runtimeResponseTarget(view.sessionID, reply) : undefined;
									return (
										<TabInputPane
											key={t.tabId}
											onModelStatusChange={setComposerModelStatus}
											tabId={t.tabId}
											tabID={t.tabId}
											sessionID={t.isPersisted ? t.sessionID : undefined}
											active={activeTab}
											visible={activeTab && visible}
											inputMode={continuing ? 'continuation' : 'message'}
											continuationTarget={target}
											continuationInputKey={target ? state.inputKey : undefined}
											acceptedContinuation={target && state.hasStagedContinuation ? reply?.continuation : undefined}
											canContinueWithoutDraft={Boolean(target && state.canContinueWithoutDraft)}
											isGenerating={activeTab && (target ? state.generating : scope.generating)}
											isHydrating={t.isHydrating || !t.isLoaded}
											messageAdmissionBlocked={
												!continuing &&
												Boolean(
													t.pendingExecutionID ||
													t.pendingSubmission ||
													t.submissionRecovery ||
													(t.sessionID && (!v?.hydrated || v.needsResync || foregroundOwnsInput(v)))
												)
											}
											runtimeActionsLocked={!activeTab || locked}
											isAdmissionClosed={closed(t)}
											conversationError={
												issue?.id === t.tabId && issue?.store === t.runtimeStore ? issue.message : t.runtimeError
											}
											preparationFailure={t.preparationFailure}
											onDismissConversationError={() => {
												setIssue(undefined);
												updateTab(t.tabId, old => ({
													...old,
													runtimeError: undefined,
													runtimeNotice: undefined,
													preparationFailure: undefined,
												}));
											}}
											composerNotice={activeTab && visible ? composerNotice : undefined}
											actionStrip={activeTab && visible ? actionStrip : undefined}
											aggregateActions={activeTab && visible ? aggregateActions : undefined}
											sessionToolOutputs={
												target
													? scope.outputs.filter(
															o =>
																o.responseTarget?.executionID === target.executionID &&
																o.responseTarget?.workItemID === target.workItemID
														)
													: []
											}
											editingMessageId={t.editingMessageId}
											setInputRef={inputs.setInputRef}
											shortcutConfig={shortcutConfig}
											sendMessage={submission.sendMessageForTab}
											sendContinuation={submission.stageContinuationForTab}
											cancelEditing={submission.cancelEditingForTab}
											onSubmissionStarted={id => {
												forget(id);
												setVisible(id, false);
											}}
											onSubmissionFailed={id => {
												setVisible(id, true);
											}}
											workflowSelection={v?.selection}
											onPersistWorkflowDestinationPreferences={persist}
										/>
									);
								})}
						</div>
					</EdgePanel>
				</div>
				<DeleteConfirmationModal
					isOpen={Boolean(activeStop)}
					title="Stop this reply?"
					message="Work already completed will be kept."
					confirmButtonText="Stop"
					onClose={() => {
						setStop(undefined);
					}}
					onConfirm={() => {
						const captured = activeStop;
						setStop(undefined);
						if (!captured || captured.store !== store) {
							return;
						}
						run(async () => {
							const { target } = captured;
							if (target.workItemID) {
								await controlRuntimeResponse(owner(), { ...target, workItemID: target.workItemID }, Control.Cancel);
							} else {
								await execCommand(target.executionID, 'Stop workflow', cmd => api.cancelExecution(cmd));
							}
						});
					}}
				/>
				{inspected && store && (
					<WorkflowExecutionDetailsModal
						isOpen
						execution={inspected}
						runtime={view}
						store={store}
						onClose={() => {
							setDetails(undefined);
						}}
						onOpenComposer={() => {
							selectScope({ sessionID: store.sessionID, executionID: inspected.executionID });
						}}
						onUseResultInMessage={() => {
							run(useResult);
						}}
						onPublishResult={() => {
							run(publishResult);
						}}
						onReuseExecution={() => {
							run(prepareHistory);
						}}
					/>
				)}
				{history &&
					history.store === store &&
					view.executions.some(ex => ex.executionID === history.draft.executionID) && (
						<WorkflowHistoricalSettingsComparisonModal
							isOpen
							draft={history.draft}
							entry={history.entry}
							onClose={() => {
								setHistory(undefined);
							}}
							onPrepareDraft={() => {
								run(useHistory);
							}}
						/>
					)}
				{store && triggerSession === store.sessionID && (
					<WorkflowTriggersModal
						isOpen
						store={store}
						sessionID={store.sessionID}
						onClose={() => {
							setTriggerSession(undefined);
						}}
						onRegister={async (name, replaceTriggerIDs) => {
							const s = owner();
							const v = s.getSnapshot();
							await runRuntimeCommand(
								s.sessionID,
								JSON.stringify(['trigger', name, replaceTriggerIDs]),
								id => ({
									meta: { id, expectedBindingGeneration: v.selection?.generation },
									sessionID: s.sessionID,
									workflowSelection: v.selection,
									bindings: v.selection?.bindings,
									configuration: v.composerConfiguration,
									triggerNames: [name],
									replaceTriggerIDs,
								}),
								cmd => api.registerWorkflowTriggers(cmd),
								'Register trigger'
							);
						}}
						onSetState={async (triggerID: string, st: WorkflowTriggerRegistrationState) => {
							const s = owner();
							await runRuntimeCommand(
								s.sessionID,
								JSON.stringify(['trigger-state', triggerID, st]),
								id => ({ meta: { id }, sessionID: s.sessionID, triggerID, state: st }),
								cmd => api.setTriggerRegistrationState(cmd),
								'Update trigger'
							);
						}}
						onRemove={async triggerID => {
							const s = owner();
							await runRuntimeCommand(
								s.sessionID,
								JSON.stringify(['remove-trigger', triggerID]),
								id => ({ meta: { id }, sessionID: s.sessionID, triggerID }),
								cmd => api.removeTriggerRegistration(cmd),
								'Remove trigger'
							);
						}}
					/>
				)}
			</>
		);
	})
);
