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
import { FiChevronDown, FiChevronUp, FiClock, FiEdit, FiMinimize2 } from 'react-icons/fi';

import type { ShortcutConfig } from '@/lib/keyboard_shortcuts';
import { countChatDebugEvent } from '@/lib/chat_debug_trace';
import { chatReportError, chatTrace } from '@/lib/chat_trace';
import { omitManyKeys } from '@/lib/obj_utils';

import { ButtonScrollToBottom, ButtonScrollToTop } from '@/components/button_scroll_top_bottom';
import { DeleteConfirmationModal } from '@/components/delete_confirmation_modal';
import { DownloadButton } from '@/components/download_button';
import { HoverTip } from '@/components/hover_tip';
import { disposeDiffApplyControllerCaches } from '@/components/markdown/diff/diff_apply_controller';
import {
	disposeConversationDiffPathCaches,
	EMPTY_DIFF_PATH_CACHE,
	getConversationDiffPathCache,
} from '@/components/markdown/diff/diff_path_cache';
import { ConversationDiffPathProvider } from '@/components/markdown/diff/diff_path_context';
import { ModalConfirmDialog } from '@/components/modal/modal_confirm_dialog';

import type { SessionConfiguration, SessionModelOperationFacts } from '@/appsdk/sessions/base';
import type { UIConversationMessage } from '@/appsdk/sessions/ui_conversation';
import type {
	WorkflowEntryDescription,
	WorkflowExecutionReuseDraft,
	WorkflowResponseTarget,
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
import type { ChatTabState } from '@/chats/tabs/tabs_model';
import type { ManualActionPlan } from '@/chats/workflowsession/manual_action_plan';
import type { SessionRuntimeStore } from '@/chats/workflowsession/session_event_store';
import type { WorkflowManualWorkItem } from '@/chats/workflowsession/workflow_lifecycle';
import { workflowSessionAppAPI } from '@/appsdk/app/appapi';
import { RoleEnum, Status } from '@/appsdk/models/inference';
import { SessionAutomationHoldScope, SessionTurnState } from '@/appsdk/sessions/base';
import { SessionWaitStatus } from '@/appsdk/sessions/base_tool';
import { uiSessionResponseKey, UIWorkflowSessionViewLifecycle } from '@/appsdk/sessions/ui_workflow';
import {
	WorkflowActionKind,
	WorkflowExecutionState,
	WorkflowResponseControlKind,
	workflowResponseOperationFactsKey,
	WorkflowWaitStatus,
	WorkflowWorkItemState,
} from '@/appsdk/sessions/workflow';
import { WorkflowOptionAvailability, workflowSelectionKey } from '@/appsdk/sessions/workflow_base';
import { useInputRegistry } from '@/chats/composer/use_composer_registry';
import { workflowAttachmentHandleKey } from '@/chats/composer/workflows/workflow_attachment_routing';
import { workflowPrimaryTextFromData } from '@/chats/composer/workflows/workflow_input';
import {
	composerAttentionKey,
	ComposerAttentionTracker,
	composerCallIsAwaitingAction,
	composerCallNeedsAttention,
} from '@/chats/conversation/composer_attention';
import { ConversationDetailsMenu } from '@/chats/conversation/conversation_details_menu';
import { TabInputPane } from '@/chats/conversation/conversation_input_host';
import { projectRuntimeConversationTimeline } from '@/chats/conversation/conversation_timeline';
import { useAttachmentsDropTarget } from '@/chats/conversation/use_attachments_drop_target';
import { useScrollRestore } from '@/chats/conversation/use_conversation_scroll';
import { WorkflowExecutionDetailsModal } from '@/chats/conversation/workflow_execution_details';
import { WorkflowHistoricalSettingsComparisonModal } from '@/chats/conversation/workflow_historical_settings_comparison';
import { WorkflowActivityCard } from '@/chats/conversation/workflow_milestone';
import { WorkflowSessionReviewModal } from '@/chats/conversation/workflow_review';
import { WorkflowSessionReviewOwner } from '@/chats/conversation/workflow_review_types';
import {
	collectWorkflowSessionReviewItems,
	workflowReviewAllowedResolutions,
} from '@/chats/conversation/workflow_review_utils';
import {
	ConversationActionButton,
	conversationActionButtonClasses,
	conversationUtilityActionButtonClasses,
	WorkflowRuntimeControls,
} from '@/chats/conversation/workflow_runtime_controls';
import { WorkflowTriggersModal } from '@/chats/conversation/workflow_triggers_modal';
import { MCP_APP_UI_MESSAGE_EVENT } from '@/chats/mcpapps/mcp_app_events';
import { ChatMessage } from '@/chats/messages/message';
import { messageWorkflowActivityFromExecution } from '@/chats/messages/message_workflow_activity';
import { pendingChatSubmissionIsAcknowledged } from '@/chats/tabs/tabs_model';
import { formatWorkflowCanonicalValue, workflowSessionLabels } from '@/chats/workflowsession/conversation_labels';
import {
	approveOnceReviewAction,
	createManualActionPlan,
	getManualApprovalItems,
	workflowToolApprovalKey,
} from '@/chats/workflowsession/manual_action_plan';
import { runResponseBatch } from '@/chats/workflowsession/run_response_batch';
import { scopedRuntimeActions } from '@/chats/workflowsession/runtime_action_scope';
import { runRuntimeCommand } from '@/chats/workflowsession/runtime_command_retry';
import { controlRuntimeResponse, waitForRuntimeValue } from '@/chats/workflowsession/runtime_commands';
import {
	getRuntimeResponseComposerState,
	manualRuntimeWorkItems,
	projectRuntimeResponseToolActivity,
	runtimeClosingMessage,
	runtimeExecutionIsActive,
	runtimeResponseActions,
	runtimeResponseConfiguration,
	runtimeResponseIsActive,
	runtimeResponseIsGenerating,
	runtimeResponseTarget,
	selectedRuntimeResponse,
} from '@/chats/workflowsession/runtime_presentation';
import { useSessionRuntimeSnapshot } from '@/chats/workflowsession/session_event_store';
import { useSendMessage } from '@/chats/workflowsession/use_session_submission';
import { workflowManualWorkItemKey, WorkflowManualWorkItemScope } from '@/chats/workflowsession/workflow_lifecycle';

const EMPTY_MESSAGES: UIConversationMessage[] = [];
const EMPTY_IDS: ReadonlySet<string> = new Set();

function isTransientToolActionFailure(error: unknown): boolean {
	const message = error instanceof Error ? error.message.toLocaleLowerCase() : '';
	return /(recover|resync|revision|stale|changed|unavailable|timed out)/u.test(message);
}

function userFacingToolActionFailure(error: unknown): string | undefined {
	return isTransientToolActionFailure(error) ? undefined : 'This Tool action could not be completed. Try again.';
}

function admissionClosed(tab: ChatTabState | undefined): boolean {
	return Boolean(
		tab &&
		(tab.runtimeStore?.getSnapshot().closing ||
			tab.sessionLifecycle === UIWorkflowSessionViewLifecycle.Closing ||
			tab.sessionLifecycle === UIWorkflowSessionViewLifecycle.Deleted ||
			tab.sessionLifecycle === UIWorkflowSessionViewLifecycle.Unavailable)
	);
}

function deferWork(work: () => void): () => void {
	if (typeof window.requestIdleCallback === 'function') {
		const id = window.requestIdleCallback(work, { timeout: 250 });
		return () => {
			window.cancelIdleCallback(id);
		};
	}
	const id = window.setTimeout(work, 16);
	return () => {
		window.clearTimeout(id);
	};
}

interface MessageRowProps extends Omit<
	ComponentProps<typeof ChatMessage>,
	'onEdit' | 'onInspectWorkflow' | 'onLoadOperationFacts'
> {
	tabId: string;
	executionID?: string;
	onEditMessage: (tabId: string, messageID: string) => void;
	operationFactsAvailable: boolean;
	onLoadOperationFactsForMessage: (tabId: string, messageID: string) => Promise<SessionModelOperationFacts | undefined>;
	onInspectExecution: (tabId: string, executionID: string) => void;
}

const MessageRow = memo(function MessageRow({
	tabId,
	executionID,
	onEditMessage,
	operationFactsAvailable,
	onInspectExecution,
	onLoadOperationFactsForMessage,
	...props
}: MessageRowProps) {
	const id = props.message.id;
	const edit = useCallback(() => {
		onEditMessage(tabId, id);
	}, [id, onEditMessage, tabId]);
	const loadOperationFacts = useCallback(
		() => onLoadOperationFactsForMessage(tabId, id),
		[id, onLoadOperationFactsForMessage, tabId]
	);
	const inspect = useCallback(() => {
		if (executionID) {
			onInspectExecution(tabId, executionID);
		}
	}, [executionID, onInspectExecution, tabId]);

	return (
		<ChatMessage
			{...props}
			onEdit={edit}
			onInspectWorkflow={executionID ? inspect : undefined}
			onLoadOperationFacts={operationFactsAvailable ? loadOperationFacts : undefined}
		/>
	);
});

const ConversationMessageList = memo(function ConversationMessageList({
	tabId,
	conversationID,
	items,
	messages,
	renderItem,
}: {
	tabId: string;
	conversationID: string;
	items: WorkflowTimelineItem[];
	messages: UIConversationMessage[];
	renderItem: (item: WorkflowTimelineItem, next: UIConversationMessage | undefined, deferred: boolean) => ReactNode;
}) {
	const cache = useMemo(() => getConversationDiffPathCache(tabId, conversationID), [conversationID, tabId]);
	const [ready, setReady] = useState(() =>
		messages.length >= 4 || messages.some(message => message.uiContent.length >= 4000) ? 0 : items.length
	);

	useEffect(() => {
		if (ready >= items.length) {
			return;
		}
		return deferWork(() => {
			startTransition(() => {
				setReady(current => Math.min(items.length, current + 1));
			});
		});
	}, [items.length, ready]);

	return (
		<ConversationDiffPathProvider cache={cache} messages={messages}>
			{items.map((item, index) => (
				<div
					key={item.id}
					data-chat-message-index={item.kind === 'message' ? index : undefined}
					data-workflow-message-id={item.kind === 'message' ? item.message.id : undefined}
					tabIndex={item.kind === 'message' ? -1 : undefined}
					style={
						item.kind === 'message' ? { contentVisibility: 'auto', containIntrinsicSize: 'auto 12rem' } : undefined
					}
				>
					{renderItem(item, item.kind === 'message' ? messages[item.messageIndex + 1] : undefined, index >= ready)}
				</div>
			))}
		</ConversationDiffPathProvider>
	);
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
	prepareSessionRuntimeForTab: (tabId: string, sessionID: string) => SessionRuntimeStore;
	discardPreparedSessionRuntimeForTab: (tabId: string, sessionID: string) => void;
	recoverRuntimeForTab: (tabId: string) => Promise<void>;
}

interface ExecutionTarget {
	tabId: string;
	executionID: string;
}

interface HistoricalReuse {
	tabId: string;
	sessionID: string;
	draft: WorkflowExecutionReuseDraft;
	entry: WorkflowEntryDescription;
}

interface BatchActionRequest {
	plan: ManualActionPlan;
	continueAfterRun: boolean;
}

function ConversationAreaInner(
	{
		tabs,
		selectedTabId,
		mountedInputTabIds,
		tabsRef,
		shortcutConfig,
		initialScrollTopByTab,
		updateTab,
		openSessionForMCPAppMessage,
		getConversationForExport,
		prepareSessionRuntimeForTab,
		discardPreparedSessionRuntimeForTab,
		recoverRuntimeForTab,
	}: ConversationAreaProps,
	ref: Ref<ConversationAreaHandle>
) {
	const selectedTabIdRef = useRef(selectedTabId);
	const activeTab = tabs.find(tab => tab.tabId === selectedTabId) ?? tabs[0];
	const tabId = activeTab?.tabId ?? '';
	const store = activeTab?.runtimeStore;
	const runtime = useSessionRuntimeSnapshot(store);
	const triggerSelectionKey = workflowSelectionKey(runtime.selection);
	const hasWorkflowSelection = Boolean(runtime.selection);
	const hydrating = activeTab?.isHydrating || !activeTab?.isLoaded;
	const closed = admissionClosed(activeTab);
	const [continuationTargets, setContinuationTargets] = useState<Record<string, WorkflowResponseTarget | undefined>>(
		{}
	);
	const continuationTarget = continuationTargets[tabId];
	const setContinuationTargetForTab = useCallback((id: string, target?: WorkflowResponseTarget) => {
		setContinuationTargets(previous => {
			if (previous[id] === target) {
				return previous;
			}
			let next = { ...previous };
			if (target) {
				next[id] = target;
			} else {
				next = omitManyKeys(next, [id]);
			}
			return next;
		});
	}, []);
	const activeResponse = selectedRuntimeResponse(
		runtime,
		continuationTarget?.sessionID === activeTab?.sessionID ? continuationTarget : undefined
	);
	const foregroundExecution = runtime.executions.find(
		execution => execution.executionID === runtime.foregroundExecutionID
	);
	const [actionError, setActionError] = useState<{ tabId: string; message: string }>();
	const [visibility, setVisibility] = useState<Record<string, boolean>>({});
	const [reviewTarget, setReviewTarget] = useState<{ tabId: string; sessionID: string; key?: string }>();
	const [batchAction, setBatchAction] = useState<BatchActionRequest>();
	const fastForwardRunning = useRef(false);
	const [executionDetails, setExecutionDetails] = useState<ExecutionTarget>();
	const operationFactsLoadsRef = useRef(
		new Map<string, { tabId: string; promise: Promise<SessionModelOperationFacts | undefined> }>()
	);
	const [cancelExecution, setCancelExecution] = useState<ExecutionTarget>();
	const [cancelResponse, setCancelResponse] = useState<{ tabId: string; target: WorkflowResponseTarget }>();
	const [historical, setHistorical] = useState<HistoricalReuse>();
	const [triggersSessionID, setTriggersSessionID] = useState<string>();
	const [triggerAvailability, setTriggerAvailability] = useState<{
		sessionID: string;
		selectionKey: string;
		hasDeclaredTriggers: boolean;
	}>();
	const [composerElement, setComposerElement] = useState<HTMLDivElement | null>(null);
	const [composerHeight, setComposerHeight] = useState(0);
	const toggleRef = useRef<HTMLButtonElement | null>(null);

	useLayoutEffect(() => {
		selectedTabIdRef.current = selectedTabId;
	}, [selectedTabId]);

	useLayoutEffect(() => {
		if (!composerElement || typeof ResizeObserver === 'undefined') {
			return;
		}
		const observer = new ResizeObserver(() => {
			const height = Math.ceil(composerElement.getBoundingClientRect().height);
			setComposerHeight(previous => (previous === height ? previous : height));
		});
		observer.observe(composerElement);
		return () => {
			observer.disconnect();
		};
	}, [composerElement]);

	useEffect(() => {
		const sessionID = activeTab?.sessionID;
		if (!sessionID || hydrating || !hasWorkflowSelection) {
			return;
		}

		let active = true;
		void workflowSessionAppAPI
			.getWorkflowEntryDescription({ sessionID })
			.then(entry => {
				if (!active) {
					return;
				}
				setTriggerAvailability({
					sessionID,
					selectionKey: triggerSelectionKey,
					hasDeclaredTriggers: entry.triggers.length > 0,
				});
			})
			.catch((error: unknown) => {
				if (!active) {
					return;
				}
				chatReportError('runtime.trigger-availability-read.failed', error, { sessionID });
				setTriggerAvailability({
					sessionID,
					selectionKey: triggerSelectionKey,
					hasDeclaredTriggers: false,
				});
			});

		return () => {
			active = false;
		};
	}, [activeTab?.sessionID, hasWorkflowSelection, hydrating, triggerSelectionKey]);

	const tabExists = useCallback((id: string) => tabsRef.current.some(tab => tab.tabId === id), [tabsRef]);
	const inputs = useInputRegistry({ tabExists });
	const { disposeInputRuntime, restoreSessionConfiguration } = inputs;

	const loadOperationFactsForMessage = useCallback(
		async (ownerTabId: string, messageID: string): Promise<SessionModelOperationFacts | undefined> => {
			const owner = tabsRef.current.find(tab => tab.tabId === ownerTabId);
			const ownerStore = owner?.runtimeStore;
			if (
				!owner?.sessionID ||
				!ownerStore ||
				!ownerStore.getSnapshot().hydrated ||
				ownerStore.getSnapshot().needsResync
			) {
				return undefined;
			}

			const request = ownerStore.getResponseOperationFactsRequestForMessage(messageID);
			if (!request || request.target.sessionID !== owner.sessionID) {
				return undefined;
			}

			const cached = ownerStore.getResponseOperationFacts(request);
			if (cached) {
				return cached.operation;
			}

			const key = workflowResponseOperationFactsKey(request.target, request.operationID);
			const pending = operationFactsLoadsRef.current.get(key);
			if (pending?.tabId === ownerTabId) {
				return pending.promise;
			}

			const promise = workflowSessionAppAPI
				.getWorkflowResponseOperationFacts(request)
				.then(facts => {
					const current = tabsRef.current.find(tab => tab.tabId === ownerTabId);
					const currentRequest =
						current?.runtimeStore === ownerStore
							? ownerStore.getResponseOperationFactsRequestForMessage(messageID)
							: undefined;

					if (
						!current ||
						current.sessionID !== request.target.sessionID ||
						!currentRequest ||
						workflowResponseOperationFactsKey(currentRequest.target, currentRequest.operationID) !== key
					) {
						return undefined;
					}

					ownerStore.applyResponseOperationFacts(facts);
					return facts.operation;
				})
				.catch((error: unknown) => {
					chatReportError('runtime.operation-facts.detail-read.failed', error, {
						tabID: ownerTabId,
						sessionID: request.target.sessionID,
						executionID: request.target.executionID,
						workItemID: request.target.workItemID,
						operationID: request.operationID,
					});
					throw error;
				})
				.finally(() => {
					if (operationFactsLoadsRef.current.get(key)?.promise === promise) {
						operationFactsLoadsRef.current.delete(key);
					}
				});

			operationFactsLoadsRef.current.set(key, { tabId: ownerTabId, promise });
			return promise;
		},
		[tabsRef]
	);

	const setVisible = useCallback((id: string, visible: boolean) => {
		setVisibility(previous => (previous[id] === visible ? previous : { ...previous, [id]: visible }));
	}, []);
	const reveal = useCallback(
		(id: string, action: (input: ComposerBoxHandle) => void) => {
			setVisible(id, true);
			const attempt = (remaining: number) => {
				if (selectedTabIdRef.current !== id) {
					return;
				}
				const input = inputs.inputRefs.current.get(id);
				if (input) {
					action(input);
				} else if (remaining > 0) {
					requestAnimationFrame(() => {
						attempt(remaining - 1);
					});
				}
			};
			requestAnimationFrame(() => {
				attempt(2);
			});
		},
		[inputs.inputRefs, setVisible]
	);
	const focus = useCallback(
		(id: string) => {
			reveal(id, input => {
				input.focus();
			});
		},
		[reveal]
	);

	const messages = useMemo(() => {
		const committed = store ? runtime.conversation.messages : (activeTab?.conversation.messages ?? EMPTY_MESSAGES);
		const pending = activeTab?.pendingSubmission;
		if (!pending || pendingChatSubmissionIsAcknowledged(pending, committed)) {
			return committed;
		}
		const row: UIConversationMessage = {
			id: pending.id,
			createdAt: pending.createdAt,
			role: RoleEnum.User,
			status: Status.InProgress,
			uiContent: pending.text,
		};
		if (pending.replacesMessageID) {
			const index = committed.findIndex(message => message.id === pending.replacesMessageID);
			return [...committed.slice(0, index >= 0 ? index : pending.authoritativeMessageCount), row];
		}
		return [...committed, row];
	}, [activeTab?.conversation.messages, activeTab?.pendingSubmission, runtime.conversation.messages, store]);

	const timeline = useMemo(
		() => projectRuntimeConversationTimeline(runtime, messages, id => store?.getExecutionIDForMessage(id)),
		[messages, runtime, store]
	);
	const scroll = useScrollRestore({
		selectedTabId,
		selectedTabIdRef,
		activeTabIsHydrating: hydrating && timeline.length === 0,
		messageCount: timeline.length,
		messageNavigationCount: timeline.filter(item => item.kind === 'message').length,
		initialScrollTopByTab,
	});
	const { disposeScrollRuntime, scrollActivePageBy } = scroll;
	const acknowledgeRetainedSubmission = useCallback(
		(tabID: string, configuration: SessionConfiguration, draftIdentity: string) =>
			inputs.inputRefs.current.get(tabID)?.acknowledgeRetainedSubmission(configuration, draftIdentity) ?? false,
		[inputs.inputRefs]
	);
	const submission = useSendMessage({
		tabsRef,
		updateTab,
		scrollTabToBottomSoon: scroll.scrollTabToBottomSoon,
		clearScrollForReplacement: scroll.clearScrollForReplacement,
		tabExists,
		loadExternalMessageForTab: inputs.loadExternalMessageForTab,
		prepareSessionRuntimeForTab,
		discardPreparedSessionRuntimeForTab,
		acknowledgeRetainedSubmissionForTab: acknowledgeRetainedSubmission,
	});
	const { beginEditMessageForTab } = submission;

	const run = useCallback(
		(action: () => Promise<unknown>, ownerTabId = tabId) => {
			setActionError(undefined);
			void Promise.resolve()
				.then(action)
				.catch((error: unknown) => {
					if (isTransientToolActionFailure(error)) {
						chatTrace('runtime.ui-action.deferred', { tabID: ownerTabId });
						return;
					}
					chatReportError('runtime.ui-action.failed', error, { tabID: ownerTabId });
					const message = userFacingToolActionFailure(error);
					if (message) {
						setActionError({ tabId: ownerTabId, message });
					}
				});
		},
		[setActionError, tabId]
	);
	const requireRuntime = useCallback(
		(id: string) => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === id);
			if (!tab?.sessionID || !tab.runtimeStore?.getSnapshot().hydrated) {
				throw new Error('The owning conversation runtime is unavailable.');
			}
			if (tab.runtimeStore.getSnapshot().needsResync) {
				throw new Error('The conversation runtime is recovering. The action was not sent.');
			}
			return { tab, store: tab.runtimeStore, sessionID: tab.sessionID };
		},
		[tabsRef]
	);
	const commandForExecution = useCallback(
		async (
			id: string,
			executionID: string,
			subject: string,
			execute: (command: {
				meta: { id: string; expectedExecutionRevision?: number };
				sessionID: string;
				executionID: string;
			}) => Promise<WorkflowSessionCommandReceipt>,
			label: string
		) => {
			const owner = requireRuntime(id);
			if (admissionClosed(owner.tab)) {
				throw new Error('The conversation is closed to Workflow actions.');
			}
			const execution = owner.store.getExecution(executionID);
			if (!execution) {
				throw new Error('The execution is unavailable.');
			}
			return runRuntimeCommand(
				owner.sessionID,
				`execution:${executionID}:${subject}`,
				commandID => ({
					meta: { id: commandID, expectedExecutionRevision: execution.revision },
					sessionID: owner.sessionID,
					executionID,
				}),
				execute,
				label
			);
		},
		[requireRuntime]
	);

	const reviewItems = useMemo(() => collectWorkflowSessionReviewItems(runtime), [runtime]);
	const actionableReviewItems = useMemo(
		() => reviewItems.filter(item => workflowReviewAllowedResolutions(item).length > 0),
		[reviewItems]
	);
	const approvals = useMemo(() => getManualApprovalItems(actionableReviewItems), [actionableReviewItems]);
	const activities = useMemo(
		() => runtime.responses.map(response => projectRuntimeResponseToolActivity(runtime, response)),
		[runtime]
	);
	const allCalls = useMemo(() => activities.flatMap(a => a.calls), [activities]);
	const allOutputs = useMemo(() => activities.flatMap(a => a.outputs), [activities]);
	const continuable = runtime.responses.filter(
		response =>
			response.state === SessionTurnState.Waiting &&
			getRuntimeResponseComposerState(runtime, response).canContinueWithoutDraft
	);
	const workflowItems = useMemo(() => {
		const byKey = new Map(manualRuntimeWorkItems(runtime).map(item => [workflowManualWorkItemKey(item), item]));
		for (const [key, review] of approvals.workflowByWorkItemKey) {
			if (review.owner !== WorkflowSessionReviewOwner.Workflow || byKey.has(key)) {
				continue;
			}
			const execution = runtime.executions.find(candidate => candidate.executionID === review.executionID);
			const step = execution?.workItems.find(candidate => candidate.id === review.workflowWait.workItemID);
			byKey.set(key, {
				sessionID: review.sessionID,
				executionID: review.executionID,
				workItemID: review.workflowWait.workItemID,
				scope:
					review.executionID === runtime.foregroundExecutionID
						? WorkflowManualWorkItemScope.Foreground
						: WorkflowManualWorkItemScope.Background,
				label: step?.displayName || 'Workflow step',
				canExecute: false,
				canRetry: false,
			});
		}
		return [...byKey.values()];
	}, [approvals.workflowByWorkItemKey, runtime]);
	const toolApprovalKeys = useMemo(() => new Set(approvals.toolByCallKey.keys()), [approvals]);
	const workflowApprovalKeys = useMemo(() => new Set(approvals.workflowByWorkItemKey.keys()), [approvals]);
	const fastForwardPlan = useMemo(
		() => createManualActionPlan({ tabID: tabId, calls: allCalls, workItems: workflowItems, approvalItems: approvals }),
		[allCalls, approvals, tabId, workflowItems]
	);
	const plannedFastForwardToolCallKeys = useMemo(
		() =>
			new Set(
				fastForwardPlan?.responseBatches.flatMap(batch =>
					batch.callIDs.map(callID => workflowToolApprovalKey(batch.target, callID))
				)
			),
		[fastForwardPlan]
	);

	const fastForwardWaitingCount = useMemo(
		() =>
			allCalls.filter(call => {
				if (
					!call.responseTarget ||
					(!composerCallNeedsAttention(call, toolApprovalKeys) && !composerCallIsAwaitingAction(call))
				) {
					return false;
				}
				return !plannedFastForwardToolCallKeys.has(workflowToolApprovalKey(call.responseTarget, call.id));
			}).length,
		[allCalls, plannedFastForwardToolCallKeys, toolApprovalKeys]
	);

	const executePlan = useCallback(
		async (plan: ManualActionPlan, waitForApproval = false, followUp = true) => {
			const owner = requireRuntime(plan.tabID);
			const checkOwner = (sessionID: string) => {
				const current = requireRuntime(plan.tabID);
				if (current.store !== owner.store || current.sessionID !== sessionID || admissionClosed(current.tab)) {
					throw new Error('The conversation owning these actions changed.');
				}
			};
			for (const batch of plan.responseBatches) {
				checkOwner(batch.target.sessionID);
				await runResponseBatch(owner.store, batch, waitForApproval, followUp);
			}

			for (const batch of plan.workflowBatches) {
				const selectItems = () => {
					checkOwner(batch.sessionID);
					const execution = owner.store.getExecution(batch.executionID);
					if (!execution) {
						throw new Error('The execution owning these steps is no longer available.');
					}
					const actions = scopedRuntimeActions(owner.store.getSnapshot(), batch.executionID);
					const failed = execution.workItems.find(
						item =>
							batch.workItemIDs.includes(item.id) &&
							[WorkflowWorkItemState.Failed, WorkflowWorkItemState.Uncertain, WorkflowWorkItemState.Blocked].includes(
								item.state
							)
					);
					if (failed) {
						throw new Error(failed.error?.message || 'An approved Workflow step did not become executable.');
					}
					const ids = batch.workItemIDs.filter(id =>
						actions.some(
							action =>
								action.kind === WorkflowActionKind.ExecuteWorkItem && action.workItemID === id && action.available
						)
					);
					const readyOrSettled = batch.workItemIDs.every(id => {
						const item = execution.workItems.find(candidate => candidate.id === id);
						if (!item) {
							throw new Error('A captured Workflow step disappeared.');
						}
						return (
							ids.includes(id) ||
							[
								WorkflowWorkItemState.Completed,
								WorkflowWorkItemState.Cancelled,
								WorkflowWorkItemState.Dispatched,
								WorkflowWorkItemState.Binding,
							].includes(item.state)
						);
					});
					if (!readyOrSettled && !waitForApproval) {
						throw new Error('The available Workflow steps changed.');
					}
					return readyOrSettled ? ids : undefined;
				};
				const ids = selectItems() ?? (await waitForRuntimeValue(owner.store, selectItems, 'approved Workflow actions'));
				if (ids.length > 0) {
					checkOwner(batch.sessionID);
					await commandForExecution(
						plan.tabID,
						batch.executionID,
						`execute:${ids.toSorted().join(',')}`,
						command => workflowSessionAppAPI.executeWorkItems({ ...command, workItemIDs: ids }),
						'Execute Workflow steps'
					);
				}
			}
		},
		[commandForExecution, requireRuntime]
	);
	const resolveReviewCommand = useCallback(
		async (action: WorkflowSessionReviewAction) => {
			const tab = tabsRef.current.find(candidate => candidate.sessionID === action.item.sessionID);
			if (!tab) {
				throw new Error('The owning conversation is unavailable.');
			}
			const owner = requireRuntime(tab.tabId);
			const latest = collectWorkflowSessionReviewItems(owner.store.getSnapshot()).find(
				item => item.key === action.item.key
			);
			const pending =
				latest?.owner === WorkflowSessionReviewOwner.Response
					? latest.baseWait.status === SessionWaitStatus.Pending
					: latest?.workflowWait.status === WorkflowWaitStatus.Pending;
			const resolver = latest?.actions?.find(
				descriptor => descriptor.kind === WorkflowActionKind.ResolveWait && descriptor.waitID === latest.waitID
			);
			if (
				admissionClosed(owner.tab) ||
				!latest ||
				!pending ||
				resolver?.available === false ||
				!workflowReviewAllowedResolutions(latest).includes(action.resolution)
			) {
				throw new Error('This request or its allowed choices changed. Review it again.');
			}
			if (action.owner === WorkflowSessionReviewOwner.Response) {
				await controlRuntimeResponse(
					owner.store,
					action.item.target,
					WorkflowResponseControlKind.ResolveWait,
					{ waitID: action.item.waitID, resolution: action.resolution, waitInput: action.input },
					'Resolve response request'
				);
			} else {
				await commandForExecution(
					tab.tabId,
					action.item.executionID,
					`wait:${action.item.waitID}:${action.resolution}:${JSON.stringify(action.input)}`,
					command =>
						workflowSessionAppAPI.resolveWorkflowWait({
							...command,
							waitID: action.item.waitID,
							resolution: action.resolution,
							response: action.input,
						}),
					'Resolve Workflow request'
				);
			}
		},
		[commandForExecution, requireRuntime, tabsRef]
	);
	const observeResolvedWait = useCallback(
		async (id: string, item: WorkflowSessionReviewItem) => {
			const owner = requireRuntime(id);
			if (owner.sessionID !== item.sessionID) {
				throw new Error('The request belongs to another conversation.');
			}
			await waitForRuntimeValue(
				owner.store,
				view => {
					const subject =
						item.owner === WorkflowSessionReviewOwner.Response
							? view.responses.find(
									r => r.executionID === item.target.executionID && r.workItemID === item.target.workItemID
								)
							: view.executions.find(e => e.executionID === item.executionID);
					if (!subject) {
						throw new Error('The request owner disappeared.');
					}
					const wait = subject.waits?.find(w => w.id === item.waitID);
					if (!wait) {
						return true;
					}
					const waitStr: string = wait.status;
					if (waitStr === 'resolved') {
						return true;
					}
					if (waitStr === 'pending' || waitStr === 'resolving') {
						return undefined;
					}
					throw new Error('The approval expired or was cancelled.');
				},
				'the approved request to settle'
			);
		},
		[requireRuntime]
	);

	const resolveReview = useCallback(
		async (action: WorkflowSessionReviewAction) => {
			try {
				const target = reviewTarget;
				if (!target || target.sessionID !== action.item.sessionID || (target.key && target.key !== action.item.key)) {
					throw new Error('The selected request changed.');
				}
				await resolveReviewCommand(action);
				setReviewTarget(current => (current === target ? undefined : current));
			} catch (error) {
				throw new Error(
					userFacingToolActionFailure(error) ?? 'This request is still updating. Try again in a moment.',
					{ cause: error }
				);
			}
		},
		[resolveReviewCommand, reviewTarget, setReviewTarget]
	);
	const canApproveOnceAndRun = useCallback((item: WorkflowSessionReviewItem): boolean => {
		const resolver = item.actions?.find(
			action => action.kind === WorkflowActionKind.ResolveWait && action.waitID === item.waitID
		);
		const approveOnce = approveOnceReviewAction(item).resolution;

		return (
			(item.inputSchema === undefined || item.inputSchema === false) &&
			resolver?.available !== false &&
			workflowReviewAllowedResolutions(item).includes(approveOnce)
		);
	}, []);
	const approveOnceAndExecute = useCallback(
		async (approval: WorkflowSessionReviewItem, plan: ManualActionPlan, continueAfterRun: boolean) => {
			await resolveReviewCommand(approveOnceReviewAction(approval));
			await observeResolvedWait(plan.tabID, approval);
			await executePlan(plan, true, continueAfterRun);
		},

		[executePlan, observeResolvedWait, resolveReviewCommand]
	);
	const requestToolRun = useCallback(
		(call: UIToolCall) => {
			if (!call.responseTarget) {
				return;
			}
			const plan: ManualActionPlan = {
				tabID: tabId,
				responseBatches: [{ target: call.responseTarget, callIDs: [call.id] }],
				workflowBatches: [],
				approvalItems: [],
				actionCount: 1,
			};
			const approval = call.responseTarget
				? approvals.toolByCallKey.get(workflowToolApprovalKey(call.responseTarget, call.id))
				: undefined;
			if (approval) {
				if (!canApproveOnceAndRun(approval)) {
					setReviewTarget({ tabId, sessionID: approval.sessionID, key: approval.key });
					return;
				}
				run(() => approveOnceAndExecute(approval, { ...plan, approvalItems: [approval] }, true));
			} else {
				run(() => executePlan(plan));
			}
		},
		[approvals.toolByCallKey, approveOnceAndExecute, canApproveOnceAndRun, executePlan, run, setReviewTarget, tabId]
	);
	const requestWorkflowRun = useCallback(
		(item: WorkflowManualWorkItem) => {
			const plan: ManualActionPlan = {
				tabID: tabId,
				responseBatches: [],
				workflowBatches: [{ sessionID: item.sessionID, executionID: item.executionID, workItemIDs: [item.workItemID] }],
				approvalItems: [],
				actionCount: 1,
			};
			const approval = approvals.workflowByWorkItemKey.get(workflowManualWorkItemKey(item));
			if (approval) {
				if (!canApproveOnceAndRun(approval)) {
					setReviewTarget({ tabId, sessionID: approval.sessionID, key: approval.key });
					return;
				}
				run(() => approveOnceAndExecute(approval, { ...plan, approvalItems: [approval] }, true));
			} else {
				run(() => executePlan(plan));
			}
		},
		[
			approvals.workflowByWorkItemKey,
			approveOnceAndExecute,
			canApproveOnceAndRun,
			executePlan,
			run,
			setReviewTarget,
			tabId,
		]
	);
	const retryWorkflowItem = useCallback(
		(item: WorkflowManualWorkItem) =>
			commandForExecution(
				tabId,
				item.executionID,
				`retry:${item.workItemID}`,
				command => workflowSessionAppAPI.retryWorkItem({ ...command, workItemID: item.workItemID }),
				'Retry Workflow step'
			),
		[commandForExecution, tabId]
	);
	const toolControl = useCallback(
		(call: UIToolCall, kind: WorkflowResponseControlKind) => {
			const owner = requireRuntime(tabId);
			if (!call.responseTarget) {
				throw new Error('The Tool call has no response target.');
			}
			return controlRuntimeResponse(
				owner.store,
				call.responseTarget,
				kind,
				{
					callID: call.id,
					...(kind === WorkflowResponseControlKind.CompleteCallAsError
						? { error: call.errorMessage?.trim() || 'The Tool call failed without a usable result.' }
						: {}),
				},
				'Update Tool call'
			);
		},
		[requireRuntime, tabId]
	);
	const toggleResponsePause = useCallback(
		async (target?: WorkflowResponseTarget) => {
			const owner = requireRuntime(tabId);
			const response = selectedRuntimeResponse(owner.store.getSnapshot(), target);
			if (!response) {
				throw new Error('The response is unavailable.');
			}
			await controlRuntimeResponse(
				owner.store,
				runtimeResponseTarget(owner.sessionID, response),
				response.state === SessionTurnState.Paused
					? WorkflowResponseControlKind.Resume
					: WorkflowResponseControlKind.Pause,
				{},
				'Change response pause state'
			);
		},
		[requireRuntime, tabId]
	);
	const toggleExecutionPause = useCallback(
		async (executionID?: string) => {
			const owner = requireRuntime(tabId);
			const execution = owner.store.getExecution(executionID ?? owner.store.getSnapshot().foregroundExecutionID ?? '');
			if (!execution) {
				throw new Error('The execution is unavailable.');
			}
			return commandForExecution(
				tabId,
				execution.executionID,
				execution.state === WorkflowExecutionState.Paused ? 'resume' : 'pause',
				command =>
					execution.state === WorkflowExecutionState.Paused
						? workflowSessionAppAPI.resumeExecution(command)
						: workflowSessionAppAPI.pauseExecution(command),
				'Change Workflow pause state'
			);
		},
		[commandForExecution, requireRuntime, tabId]
	);
	const requestStopForTab = useCallback(
		(id: string, target?: WorkflowResponseTarget) => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === id);
			const view = tab?.runtimeStore?.getSnapshot();
			if (!view) {
				return;
			}
			if (!target) {
				const execution = view.executions.find(candidate => candidate.executionID === view.foregroundExecutionID);
				if (execution && runtimeExecutionIsActive(execution)) {
					setCancelExecution({ tabId: id, executionID: execution.executionID });
					return;
				}
			}
			const response = selectedRuntimeResponse(view, target);
			if (response && runtimeResponseIsActive(response)) {
				setCancelResponse({ tabId: id, target: runtimeResponseTarget(view.sessionID, response) });
			}
		},
		[tabsRef, setCancelExecution, setCancelResponse]
	);
	const openContinuation = useCallback(
		(target: WorkflowResponseTarget) => {
			const owner = requireRuntime(tabId);
			const response = owner.store.getResponse(target.executionID, target.workItemID);
			if (target.sessionID !== owner.sessionID || !response) {
				throw new Error('The participant response is unavailable.');
			}
			setExecutionDetails(undefined);
			setContinuationTargetForTab(tabId, target);
			setVisible(tabId, true);
			void restoreSessionConfiguration(tabId, runtimeResponseConfiguration(owner.store.getSnapshot(), response))
				.then(() => {
					focus(tabId);
				})
				.catch((error: unknown) => {
					chatReportError('runtime.continuation.restore.failed', error);
				});
		},
		[
			focus,
			requireRuntime,
			restoreSessionConfiguration,
			setContinuationTargetForTab,
			setVisible,
			tabId,
			setExecutionDetails,
		]
	);
	const setAutomation = useCallback(
		async (enabled: boolean) => {
			const owner = requireRuntime(tabId);
			const response = selectedRuntimeResponse(owner.store.getSnapshot(), continuationTarget);
			if (!response) {
				throw new Error('The response is unavailable.');
			}

			const automation = response.automation;
			const available = enabled
				? automation?.canHoldAutomaticFollowUp === true
				: automation?.canResumeAutomaticFollowUp === true;

			if (!available) {
				throw new Error(
					enabled
						? 'Automatic follow-up cannot be held for this response.'
						: 'Automatic follow-up cannot be resumed for this response.'
				);
			}

			await controlRuntimeResponse(
				owner.store,
				runtimeResponseTarget(owner.sessionID, response),
				WorkflowResponseControlKind.SetAutomationHold,
				{
					continuationHold: true,
					enabled,
					...(enabled ? { holdScope: SessionAutomationHoldScope.OneBatch } : {}),
				},
				enabled ? 'Hold automatic follow-up' : 'Resume automatic follow-up'
			);
		},
		[continuationTarget, requireRuntime, tabId]
	);
	const discardAppContext = useCallback(async () => {
		const owner = requireRuntime(tabId);
		const response = selectedRuntimeResponse(owner.store.getSnapshot(), continuationTarget);
		if (!response) {
			throw new Error('The staged context is unavailable.');
		}
		await controlRuntimeResponse(
			owner.store,
			runtimeResponseTarget(owner.sessionID, response),
			WorkflowResponseControlKind.UpdateContinuation,
			{
				expectedInputRevision: response.continuation.revision,
				continuation: { ...response.continuation, appContext: [] },
			},
			'Discard staged App context'
		);
	}, [continuationTarget, requireRuntime, tabId]);

	const persistDestinations = useCallback(
		async (id: string, selection: WorkflowSelectionRequest, overrides: WorkflowDestinationOverride[]) => {
			try {
				const owner = requireRuntime(id);
				countChatDebugEvent('runtimeDestinationCommands');
				await runRuntimeCommand(
					owner.sessionID,
					`destinations:${workflowSelectionKey(selection)}:${JSON.stringify(overrides)}`,
					commandID => ({
						meta: {
							id: commandID,
							expectedBindingGeneration: owner.store.getCommandState().selection?.generation,
						},
						sessionID: owner.sessionID,
						workflowSelection: selection,
						overrides,
					}),
					command => workflowSessionAppAPI.setWorkflowDestinationPreferences(command),
					'Save destination preferences'
				);
				return true;
			} catch (error) {
				setActionError({
					tabId: id,
					message: error instanceof Error ? error.message : 'Destination preferences could not be saved.',
				});
				return false;
			}
		},
		[requireRuntime, setActionError]
	);

	const registerTrigger = useCallback(
		async (triggerName: string, replaceTriggerIDs?: string[]) => {
			const owner = requireRuntime(tabId);
			const view = owner.store.getSnapshot();
			await runRuntimeCommand(
				owner.sessionID,
				`trigger-register:${triggerName}:${replaceTriggerIDs?.join(',') ?? ''}`,
				id => ({
					meta: { id, expectedBindingGeneration: view.selection?.generation },
					sessionID: owner.sessionID,
					workflowSelection: view.selection,
					bindings: view.selection?.bindings,
					configuration: view.composerConfiguration,
					triggerNames: [triggerName],
					replaceTriggerIDs,
				}),
				command => workflowSessionAppAPI.registerWorkflowTriggers(command),
				'Register Workflow trigger'
			);
		},
		[requireRuntime, tabId]
	);
	const setTriggerState = useCallback(
		async (triggerID: string, state: WorkflowTriggerRegistrationState) => {
			const owner = requireRuntime(tabId);
			await runRuntimeCommand(
				owner.sessionID,
				`trigger-state:${triggerID}:${state}`,
				id => ({ meta: { id }, sessionID: owner.sessionID, triggerID, state }),
				command => workflowSessionAppAPI.setTriggerRegistrationState(command),
				'Update Workflow trigger'
			);
		},
		[requireRuntime, tabId]
	);
	const removeTrigger = useCallback(
		async (triggerID: string) => {
			const owner = requireRuntime(tabId);
			await runRuntimeCommand(
				owner.sessionID,
				`trigger-remove:${triggerID}`,
				id => ({ meta: { id }, sessionID: owner.sessionID, triggerID }),
				command => workflowSessionAppAPI.removeTriggerRegistration(command),
				'Remove Workflow trigger'
			);
		},
		[requireRuntime, tabId]
	);

	const loadExecutionResultIntoMessage = useCallback(
		async (executionID: string) => {
			const owner = requireRuntime(tabId);
			const execution = owner.store.getExecution(executionID);
			if (!execution?.result?.present || execution.result.value === undefined) {
				throw new Error('The execution has no reusable result.');
			}
			const entry = await workflowSessionAppAPI.getWorkflowEntryDescription({ sessionID: owner.sessionID });
			const messageWorkflow = entry.presentation.messageWorkflow;
			if (tabsRef.current.find(candidate => candidate.tabId === tabId)?.sessionID !== owner.sessionID) {
				return;
			}
			if (messageWorkflow.availability !== WorkflowOptionAvailability.Available) {
				throw new Error('The message Workflow is unavailable. The result draft was not opened.');
			}
			const loaded = await inputs.loadExternalMessageForTab(tabId, {
				text: formatWorkflowCanonicalValue(execution.result.value),
				sessionConfiguration: structuredClone(owner.store.getSnapshot().composerConfiguration),
				workflowResultSource: { executionID, expectedExecutionRevision: execution.revision },
				workflowSelection: { workflow: messageWorkflow.workflow },
			});
			if (!loaded) {
				throw new Error('The result draft could not be opened.');
			}
			setContinuationTargetForTab(tabId);
			setExecutionDetails(undefined);
			focus(tabId);
		},
		[focus, inputs, requireRuntime, tabId, tabsRef, setExecutionDetails, setContinuationTargetForTab]
	);
	const publishResult = useCallback(
		async (executionID: string) => {
			const owner = requireRuntime(tabId);
			const execution = owner.store.getExecution(executionID);
			if (!execution?.result?.present) {
				throw new Error('The execution has no publishable result.');
			}

			const boundary = owner.store.getCommandState().conversationBoundary;
			if (!boundary) {
				throw new Error(
					'The canonical conversation boundary is not available. Wait for runtime recovery before publishing.'
				);
			}

			const capturedBoundary = structuredClone(boundary);
			await runRuntimeCommand(
				owner.sessionID,
				`publish:${executionID}:${JSON.stringify(capturedBoundary)}`,
				id => ({
					meta: { id },
					sessionID: owner.sessionID,
					executionID,
					boundary: capturedBoundary,
				}),
				command => workflowSessionAppAPI.publishExecutionResult(command),
				'Publish execution result'
			);
		},
		[requireRuntime, tabId]
	);
	const prepareReuse = useCallback(
		async (executionID: string) => {
			const owner = requireRuntime(tabId);
			const [draft, entry] = await Promise.all([
				workflowSessionAppAPI.prepareExecutionReuseDraft(owner.sessionID, executionID),
				workflowSessionAppAPI.getWorkflowEntryDescription({ sessionID: owner.sessionID }),
			]);
			if (draft.sessionID !== owner.sessionID || draft.executionID !== executionID) {
				throw new Error('The execution reuse draft belongs to another conversation.');
			}
			if (tabsRef.current.find(candidate => candidate.tabId === tabId)?.sessionID !== owner.sessionID) {
				return;
			}
			setExecutionDetails(undefined);
			setHistorical({
				tabId,
				sessionID: owner.sessionID,
				draft,
				entry,
			});
		},
		[requireRuntime, tabId, tabsRef, setExecutionDetails, setHistorical]
	);
	const reuseSettings = useCallback(async () => {
		if (!historical) {
			return;
		}
		const owner = requireRuntime(historical.tabId);
		if (owner.sessionID !== historical.sessionID) {
			throw new Error('The owning conversation changed.');
		}
		const draft = historical.draft;
		if (!draft.available) {
			throw new Error(draft.unavailableReason || 'This historical execution cannot be reused safely.');
		}

		const routedHandles =
			draft.workflowAttachments?.flatMap(item =>
				(item.attachments ?? []).map(handle => ({
					handle,
					destination: item.destination,
				}))
			) ?? [];
		const attachmentHandles = [...(draft.sharedMessage?.attachments ?? []), ...routedHandles.map(item => item.handle)];
		const workflowAttachmentRoutes = Object.fromEntries(
			routedHandles.map(item => [workflowAttachmentHandleKey(item.handle), item.destination])
		);

		const capturedEntry = await workflowSessionAppAPI.getWorkflowEntryDescription({
			sessionID: historical.sessionID,
			selection: draft.workflow,
		});
		if (tabsRef.current.find(candidate => candidate.tabId === historical.tabId)?.sessionID !== historical.sessionID) {
			return;
		}
		const sharedText = draft.sharedMessage?.text ?? '';
		const text = sharedText.trim()
			? sharedText
			: (workflowPrimaryTextFromData(capturedEntry.input, draft.businessInput) ?? sharedText);

		const loaded = await inputs.loadExternalMessageForTab(historical.tabId, {
			text,
			sessionConfiguration: structuredClone(draft.configuration),
			attachmentHandles: structuredClone(attachmentHandles),
			appContext: structuredClone(draft.sharedMessage?.appContext ?? []),
			workflowSelection: structuredClone(draft.workflow),
			workflowData: structuredClone(draft.businessInput),
			workflowAttachmentRoutes,
			workflowDestinationOverrides: structuredClone(draft.destinationOverrides ?? []),
			workflowLimits: {
				...(draft.turnLimits ? { turn: structuredClone(draft.turnLimits) } : {}),
				...(draft.executionLimits ? { execution: structuredClone(draft.executionLimits) } : {}),
			},
		});
		if (!loaded) {
			throw new Error('The execution settings could not be opened.');
		}
		setHistorical(undefined);
		setContinuationTargetForTab(historical.tabId);
		focus(historical.tabId);
	}, [focus, historical, inputs, requireRuntime, setContinuationTargetForTab, setHistorical, tabsRef]);

	const retryDeletion = useCallback(async () => {
		const owner = requireRuntime(tabId);
		const closing = owner.store.getSnapshot().closing;
		if (!closing?.retryable) {
			throw new Error('Deletion cannot be retried yet.');
		}
		await runRuntimeCommand(
			owner.sessionID,
			`delete:${closing.retryCommandID ?? closing.commandID}`,
			id => ({
				meta: { id: closing.retryCommandID ?? closing.commandID ?? id },
				sessionID: owner.sessionID,
			}),
			command => workflowSessionAppAPI.deleteSession(command),
			'Retry deletion'
		);
	}, [requireRuntime, tabId]);

	const unresolvedToolActionKey = useMemo(() => {
		const unresolved = allCalls.flatMap(call => {
			if (
				!call.responseTarget ||
				!composerCallIsAwaitingAction(call) ||
				toolApprovalKeys.has(workflowToolApprovalKey(call.responseTarget, call.id)) ||
				call.sessionActions?.canExecute ||
				call.sessionActions?.canRetry ||
				call.sessionActions?.canSkip ||
				call.sessionActions?.canUseError
			) {
				return [];
			}

			return [
				JSON.stringify([
					call.responseTarget.sessionID,
					call.responseTarget.executionID,
					call.responseTarget.workItemID,
					call.id,
					call.sessionState,
					call.waitID,
				]),
			];
		});

		return unresolved.length > 0 ? JSON.stringify(unresolved.toSorted()) : '';
	}, [allCalls, toolApprovalKeys]);

	const attentionKey = composerAttentionKey(
		allCalls,
		toolApprovalKeys,
		actionableReviewItems,
		workflowItems,
		continuable.map(r =>
			JSON.stringify([
				uiSessionResponseKey(runtime.sessionID, r.executionID, r.workItemID),
				r.continuation.revision,
				(r.toolCalls ?? [])
					.flatMap(c => (!c.consumedByOperationID && c.selectedResultID ? [c.selectedResultID] : []))
					.toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
			])
		)
	);

	const seenAttention = useRef(new ComposerAttentionTracker());
	const automaticToolActionRecoveryRef = useRef(new Map<string, string>());
	const attentionReady = runtime.hydrated && !runtime.needsResync && !closed && !activeTab?.editingMessageId;
	const panelLocked = !attentionReady || activeTab?.pendingSubmission?.stage === 'sending';
	useEffect(() => {
		if (seenAttention.current.observe(tabId, attentionKey, attentionReady)) {
			// A changed attention key is a one-time imperative reveal. Composer visibility
			// remains user-controlled, so it cannot be derived from the current key.
			// oxlint-disable-next-line react-you-might-not-need-an-effect/no-derived-state
			setVisible(tabId, true);
		}
	}, [attentionKey, attentionReady, setVisible, tabId]);
	useEffect(() => {
		if (!attentionReady || !unresolvedToolActionKey) {
			automaticToolActionRecoveryRef.current.delete(tabId);
			return;
		}

		const recoveryKey = `${runtime.eventStreamID}:${runtime.eventSequence}:${unresolvedToolActionKey}`;
		if (automaticToolActionRecoveryRef.current.get(tabId) === recoveryKey) {
			return;
		}

		let cancelled = false;
		let delayedAttemptTimer: number | undefined;
		const delay = (milliseconds: number) =>
			new Promise<void>(resolve => {
				delayedAttemptTimer = window.setTimeout(resolve, milliseconds);
			});

		const timer = window.setTimeout(() => {
			automaticToolActionRecoveryRef.current.set(tabId, recoveryKey);
			void (async () => {
				let lastError: unknown;

				for (let attempt = 0; attempt < 3; attempt += 1) {
					if (cancelled) {
						return;
					}
					if (attempt > 0) {
						await delay(250);
						if (cancelled) {
							return;
						}
					}

					try {
						await recoverRuntimeForTab(tabId);
						lastError = undefined;
					} catch (error) {
						lastError = error;
					}
				}

				if (cancelled) {
					return;
				}
				if (lastError) {
					chatReportError('runtime.tool-actions.auto-recovery.failed', lastError, {
						tabID: tabId,
						sessionID: runtime.sessionID,
					});
				}

				// Normal Tool-call delivery did not produce an action after
				// three current-state reads. Reveal only the compact pending
				// Tool chip, not a runtime warning or manual reload button.
				setVisible(tabId, true);
			})();
		}, 250);

		return () => {
			cancelled = true;
			window.clearTimeout(timer);
			if (delayedAttemptTimer !== undefined) {
				window.clearTimeout(delayedAttemptTimer);
			}
		};
	}, [
		attentionReady,
		recoverRuntimeForTab,
		runtime.eventSequence,
		runtime.eventStreamID,
		runtime.sessionID,
		setVisible,
		tabId,
		unresolvedToolActionKey,
	]);

	const hasDeclaredWorkflowTriggers =
		hasWorkflowSelection &&
		triggerAvailability !== undefined &&
		triggerAvailability.sessionID === activeTab?.sessionID &&
		triggerAvailability.selectionKey === triggerSelectionKey &&
		triggerAvailability.hasDeclaredTriggers;
	const canManageWorkflowTriggers = runtime.triggers.length > 0 || hasDeclaredWorkflowTriggers;

	const visible =
		Boolean(activeTab) &&
		((visibility[tabId] ?? (!activeTab?.sessionID && messages.length === 0)) ||
			closed ||
			Boolean(runtime.needsResync) ||
			Boolean(activeTab?.submissionRecovery && !activeTab.retainedSubmission) ||
			Boolean(activeTab?.runtimeError || activeTab?.preparationFailure) ||
			actionError?.tabId === tabId);

	useAttachmentsDropTarget({
		selectedTabIdRef,
		tabExists,
		tryApplyDropToTab: (id, payload) => {
			const applied = inputs.tryApplyDropToTab(id, payload);
			if (applied) {
				setVisible(id, true);
			}
			return applied;
		},
		queuePendingDrop: (id, payload) => {
			inputs.queuePendingDrop(id, payload);
			setVisible(id, true);
		},
		flushPendingDrops: inputs.flushPendingDrops,
	});

	useEffect(() => {
		const listener = (event: Event) => {
			const detail = (event as CustomEvent<MCPAppUIMessageEventDetail>).detail;
			const text = detail?.message?.text?.trim();
			const sessionID = detail?.instance?.session?.sessionID;
			if (!text || !sessionID) {
				return;
			}
			const application = (async (): Promise<boolean> => {
				const id =
					tabsRef.current.find(tab => tab.sessionID === sessionID)?.tabId ??
					(await openSessionForMCPAppMessage(sessionID));
				if (id) {
					const done = await inputs.loadExternalMessageForTab(id, { text, appendToDraft: true });
					if (done) {
						setVisible(id, true);
						if (selectedTabIdRef.current === id) {
							focus(id);
						}
					}
					return done;
				}
				return false;
			})().catch((error: unknown) => {
				chatReportError('runtime.app-draft.failed', error);
				return false;
			});
			detail.accept?.(application);
		};
		window.addEventListener(MCP_APP_UI_MESSAGE_EVENT, listener);
		return () => {
			window.removeEventListener(MCP_APP_UI_MESSAGE_EVENT, listener);
		};
	}, [focus, inputs, openSessionForMCPAppMessage, setVisible, tabsRef]);

	useEffect(() => {
		const listener = (event: KeyboardEvent) => {
			const target = event.target;
			if (
				event.defaultPrevented ||
				event.altKey ||
				event.ctrlKey ||
				event.metaKey ||
				(event.key !== 'PageUp' && event.key !== 'PageDown') ||
				document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]') ||
				(target instanceof HTMLElement &&
					(target.isContentEditable || target.closest('input, textarea, select, [data-disable-chat-shortcuts="true"]')))
			) {
				return;
			}
			event.preventDefault();
			scrollActivePageBy(event.key === 'PageDown' ? 1 : -1);
		};
		window.addEventListener('keydown', listener);
		return () => {
			window.removeEventListener('keydown', listener);
		};
	}, [scrollActivePageBy]);

	const disposeTabRuntime = useCallback(
		(id: string) => {
			disposeInputRuntime(id);
			for (const [key, pending] of operationFactsLoadsRef.current) {
				if (pending.tabId === id) {
					operationFactsLoadsRef.current.delete(key);
				}
			}
			setContinuationTargetForTab(id);
			disposeScrollRuntime(id);
			disposeDiffApplyControllerCaches(id);
			disposeConversationDiffPathCaches(id);
			seenAttention.current.delete(id);
			automaticToolActionRecoveryRef.current.delete(id);
		},
		[disposeInputRuntime, disposeScrollRuntime, setContinuationTargetForTab]
	);
	useImperativeHandle(
		ref,
		() => ({
			disposeTabRuntime,
			resetComposerForNewConversation: inputs.resetComposerForNewConversation,
			hideComposer: id => {
				seenAttention.current.delete(id);
				setVisible(id, false);
			},
			restoreComposerFromSessionConfiguration: restoreSessionConfiguration,
			applyWorkflowStarter: inputs.applyWorkflowStarterToComposer,
			focusInput: focus,
			openTemplateMenu: id => {
				reveal(id, input => {
					input.openTemplateMenu();
				});
			},
			openToolMenu: id => {
				reveal(id, input => {
					input.openToolMenu();
				});
			},
			openAttachmentMenu: id => {
				reveal(id, input => {
					input.openAttachmentMenu();
				});
			},
			openSystemPromptMenu: id => {
				reveal(id, input => {
					input.openSystemPromptMenu();
				});
			},
			openSkillsMenu: id => {
				reveal(id, input => {
					input.openSkillsMenu();
				});
			},
			openMCPMenu: id => {
				reveal(id, input => {
					input.openMCPMenu();
				});
			},
			openWorkspaceMenu: id => {
				reveal(id, input => {
					input.openWorkspaceMenu();
				});
			},
			requestStopResponse: id => {
				requestStopForTab(id);
			},
			setScrollTopForTab: scroll.setScrollTopForTab,
			resetScrollToTop: scroll.resetScrollToTop,
			getScrollTopByTabSnapshot: scroll.getScrollTopByTabSnapshot,
		}),
		[
			disposeTabRuntime,
			focus,
			inputs.applyWorkflowStarterToComposer,
			inputs.resetComposerForNewConversation,
			restoreSessionConfiguration,
			requestStopForTab,
			reveal,
			scroll.getScrollTopByTabSnapshot,
			scroll.resetScrollToTop,
			scroll.setScrollTopForTab,
			setVisible,
		]
	);

	const inspect = useCallback(
		(id: string, executionID: string) => {
			setExecutionDetails({ tabId: id, executionID });
		},
		[setExecutionDetails]
	);
	const edit = useCallback(
		(id: string, messageID: string) => {
			run(async () => {
				if (await beginEditMessageForTab(id, messageID)) {
					setContinuationTargetForTab(id);
					focus(id);
				}
			}, id);
		},
		[beginEditMessageForTab, focus, run, setContinuationTargetForTab]
	);
	const renderItem = useCallback(
		(item: WorkflowTimelineItem, next: UIConversationMessage | undefined, deferred: boolean) => {
			if (item.kind === 'activity') {
				return (
					<WorkflowActivityCard
						activity={item.activity}
						onInspectExecution={
							item.activity.executionID
								? () => {
										inspect(tabId, item.activity.executionID ?? '');
									}
								: undefined
						}
					/>
				);
			}
			const message = item.message;
			const executionID = store?.getExecutionIDForMessage(message.id);
			const execution = runtime.executions.find(candidate => candidate.executionID === executionID);
			const pending = message.id === activeTab?.pendingSubmission?.id;
			const busy = pending || (store?.isResponseBusyForMessage(message.id) ?? false);
			return (
				<MessageRow
					tabId={tabId}
					message={message}
					isBusy={busy}
					isEditing={activeTab?.editingMessageId === message.id}
					deferRichRendering={deferred}
					diffPathCache={EMPTY_DIFF_PATH_CACHE}
					diffPathCacheReady
					operationFactsAvailable={
						message.operationFacts !== undefined ||
						store?.getResponseOperationFactsRequestForMessage(message.id) !== undefined
					}
					onLoadOperationFactsForMessage={loadOperationFactsForMessage}
					onEditMessage={edit}
					executionID={executionID}
					onInspectExecution={inspect}
					turnContextMessage={
						message.role !== RoleEnum.User ||
						!message.modelOperationID ||
						next?.modelOperationID === message.modelOperationID
							? next
							: undefined
					}
					streamSource={store?.getStreamSourceForMessage(message.id)}
					responseTiming={
						runtime.responseTimingByMessageID.get(message.id) ??
						(pending ? { startedAt: activeTab?.pendingSubmission?.createdAt } : undefined)
					}
					streamingContext={
						pending
							? {
									statusLabel:
										activeTab?.pendingSubmission?.stage === 'sending' ? 'Sending message' : 'Waiting for response',
								}
							: busy
								? {
										workflowName: execution?.workflow?.workflowName,
										modelName: message.operationResolution?.model?.used?.displayName,
									}
								: undefined
					}
					workflowActivity={execution ? messageWorkflowActivityFromExecution(execution) : undefined}
				/>
			);
		},
		[
			activeTab?.editingMessageId,
			activeTab?.pendingSubmission,
			edit,
			inspect,
			loadOperationFactsForMessage,
			runtime,
			store,
			tabId,
		]
	);
	const inspected =
		executionDetails?.tabId === tabId
			? runtime.executions.find(execution => execution.executionID === executionDetails.executionID)
			: undefined;
	const mountedTabs = tabs.filter(
		tab => tab.tabId === selectedTabId || tab.isBusy || mountedInputTabIds.has(tab.tabId)
	);
	const runBatch = (plan: ManualActionPlan, followUp: boolean) => {
		if (panelLocked || fastForwardRunning.current) {
			return;
		}
		fastForwardRunning.current = true;
		run(async () => {
			try {
				await executePlan(plan, false, followUp);
			} finally {
				fastForwardRunning.current = false;
			}
		});
	};
	const requestRunAll = (continueAfterRun = true) => {
		if (panelLocked || !fastForwardPlan || fastForwardWaitingCount > 0 || fastForwardRunning.current) {
			return;
		}

		if (fastForwardPlan.approvalItems.length > 0) {
			setBatchAction({
				plan: fastForwardPlan,
				continueAfterRun,
			});
			return;
		}

		runBatch(fastForwardPlan, continueAfterRun);
	};
	const runtimeControls = {
		execution: foregroundExecution,
		response: activeResponse,
		actions: activeResponse ? runtimeResponseActions(runtime, activeResponse) : runtime.actions,
		onToggleWorkflowPause: () => {
			run(() => toggleExecutionPause());
		},
		onCancelExecution: () => {
			requestStopForTab(tabId);
		},
		onToggleResponsePause: () => {
			run(() =>
				toggleResponsePause(activeResponse ? runtimeResponseTarget(runtime.sessionID, activeResponse) : undefined)
			);
		},
		onStopResponse: () => {
			if (activeResponse) {
				requestStopForTab(tabId, runtimeResponseTarget(runtime.sessionID, activeResponse));
			}
		},
		onHoldAutomation: () => {
			run(() => setAutomation(true));
		},
		onResumeAutomation: () => {
			run(() => setAutomation(false));
		},
	};

	return (
		<>
			<div className="relative row-start-2 row-end-3 mt-2 min-h-0">
				<div
					ref={scroll.setScrollContainerRef}
					onScroll={scroll.handleScroll}
					className="size-full overscroll-contain pt-4 pb-1"
					style={{ scrollbarGutter: 'stable both-edges', overflowAnchor: 'none', overflowY: 'auto' }}
				>
					<div className="mx-auto w-19/20 pb-4">
						<div ref={scroll.setScrollContentRef}>
							{hydrating && timeline.length === 0 ? (
								<div className="flex min-h-128 items-center justify-center">
									<span className="loading loading-dots loading-md" aria-label="Loading conversation" />
								</div>
							) : (
								<ConversationMessageList
									key={`${tabId}:${activeTab?.conversation.id ?? ''}`}
									tabId={tabId}
									conversationID={activeTab?.conversation.id ?? ''}
									items={timeline}
									messages={messages}
									renderItem={renderItem}
								/>
							)}
						</div>
						{visible && composerHeight > 0 ? <div aria-hidden="true" style={{ height: composerHeight + 24 }} /> : null}
						<div ref={scroll.setScrollFooterRef} className="h-px w-full" aria-hidden="true" />
					</div>
				</div>

				<div className="pointer-events-none absolute top-3 right-3 z-30">
					<div className="bg-base-200/95 pointer-events-auto flex flex-col items-center gap-1 rounded-2xl p-1">
						<HoverTip content="Export complete conversation as JSON" placement="left">
							<DownloadButton
								language="json"
								valueFetcher={getConversationForExport}
								fileprefix="conversation"
								size={18}
								className={conversationUtilityActionButtonClasses}
								disabled={!activeTab?.sessionID || hydrating}
								aria-label="Export complete conversation"
							/>
						</HoverTip>
						<ConversationDetailsMenu
							executions={[...runtime.executions]}
							onInspectExecution={id => {
								inspect(tabId, id);
							}}
						/>
					</div>
				</div>

				<div className="pointer-events-none absolute top-14 right-3 bottom-3 z-30 flex flex-col justify-end">
					<div className="app-scrollbar-thin bg-base-200/95 pointer-events-auto flex max-h-full flex-col items-center gap-2 overflow-y-auto rounded-2xl p-1">
						<nav className="flex flex-col gap-1" aria-label={workflowSessionLabels.navigation}>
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
								<FiChevronUp size={20} />
							</button>
							<button
								type="button"
								className={conversationUtilityActionButtonClasses}
								disabled={!scroll.canJumpToNextMessage}
								onClick={scroll.scrollActiveToNextMessage}
								aria-label="Next message"
							>
								<FiChevronDown size={20} />
							</button>
							<ButtonScrollToBottom
								show
								iconSize={20}
								onScrollToBottom={scroll.scrollActiveToBottom}
								disabled={scroll.isAtBottom}
								className={conversationUtilityActionButtonClasses}
							/>
						</nav>
						{activeTab?.sessionID && canManageWorkflowTriggers ? (
							<ConversationActionButton
								label="Manage Workflow triggers"
								disabled={hydrating || closed}
								onClick={() => {
									setTriggersSessionID(activeTab.sessionID);
								}}
							>
								<FiClock size={20} />
							</ConversationActionButton>
						) : null}
						<WorkflowRuntimeControls {...runtimeControls} group="workflow" disabled={hydrating || closed} />
						<WorkflowRuntimeControls
							{...runtimeControls}
							disabled={hydrating || closed || Boolean(activeTab?.editingMessageId)}
						/>
						<button
							ref={toggleRef}
							type="button"
							className={`${conversationActionButtonClasses} ${attentionKey ? 'border-warning text-warning' : ''}`}
							disabled={!tabId || hydrating || closed}
							aria-label={visible ? 'Hide composer' : 'Open composer'}
							aria-pressed={visible}
							onClick={() => {
								if (visible) {
									setVisible(tabId, false);
									requestAnimationFrame(() => toggleRef.current?.focus({ preventScroll: true }));
								} else {
									focus(tabId);
								}
							}}
						>
							{visible ? <FiMinimize2 size={24} /> : <FiEdit size={24} />}
						</button>
					</div>
				</div>

				<div className="pointer-events-none absolute inset-y-3 right-8 left-0 z-20 flex items-end justify-center">
					<div
						ref={setComposerElement}
						role={visible ? 'region' : undefined}
						aria-label={visible ? 'Message composer' : undefined}
						aria-hidden={visible ? undefined : true}
						className={`pointer-events-auto max-h-full w-11/12 min-w-0 xl:w-5/6 ${
							visible
								? 'app-scrollbar-thin border-base-content/20 bg-base-100 overflow-y-auto rounded-2xl border'
								: 'overflow-hidden'
						}`}
					>
						{closed ? (
							<div className="alert alert-warning mx-4 mt-3 flex flex-wrap rounded-xl text-sm">
								<span>
									{runtimeClosingMessage(runtime.closing) ??
										activeTab?.runtimeNotice ??
										'This conversation is unavailable for new messages.'}
								</span>
								{runtime.closing?.retryable ? (
									<button
										type="button"
										className="btn btn-warning btn-xs"
										onClick={() => {
											run(retryDeletion);
										}}
									>
										Retry deletion
									</button>
								) : null}
							</div>
						) : null}
						{activeTab?.retainedSubmission || activeTab?.submissionRecovery ? (
							<div className="alert alert-warning mx-4 mt-3 flex flex-wrap items-center gap-2 text-sm">
								<span className="min-w-0 grow">
									{activeTab.retainedSubmission
										? 'The previous submission has an unknown transport outcome. Retrying sends the original command only.'
										: 'The previous submission outcome must be checked. Authored input is not stored in browser storage.'}
								</span>
								<button
									type="button"
									className="btn btn-warning btn-xs rounded-lg"
									onClick={() => {
										run(() => submission.retryOriginalSubmissionForTab(activeTab.tabId), activeTab.tabId);
									}}
								>
									{activeTab.retainedSubmission ? 'Retry original submission' : 'Check previous submission'}
								</button>
							</div>
						) : null}
						{mountedTabs.map(tab => {
							const view = tab.tabId === tabId ? runtime : tab.runtimeStore?.getSnapshot();
							const requestedTarget = continuationTargets[tab.tabId];
							const preferred = requestedTarget?.sessionID === tab.sessionID ? requestedTarget : undefined;
							const continuationPinned = preferred !== undefined;
							const response = view ? selectedRuntimeResponse(view, preferred) : undefined;
							const state = view ? getRuntimeResponseComposerState(view, response) : undefined;
							const suppressed = Boolean(tab.editingMessageId || tab.isHydrating || !tab.isLoaded);
							const continuationTargetStale =
								continuationPinned && (!response || state?.canStageContinuationInput !== true);
							const activity =
								view && !suppressed ? projectRuntimeResponseToolActivity(view, response) : { calls: [], outputs: [] };
							const target = response && tab.sessionID ? runtimeResponseTarget(tab.sessionID, response) : undefined;
							const isActive = tab.tabId === tabId;

							return (
								<TabInputPane
									key={tab.tabId}
									tabId={tab.tabId}
									tabID={tab.tabId}
									sessionID={tab.isPersisted ? tab.sessionID : undefined}
									active={tab.tabId === selectedTabId}
									visible={tab.tabId === selectedTabId && visible}
									inputMode={continuationPinned && !tab.editingMessageId ? 'continuation' : 'message'}
									isGenerating={runtimeResponseIsGenerating(response)}
									isHydrating={tab.isHydrating || !tab.isLoaded}
									runtimeActionsLocked={
										!isActive ||
										!view?.hydrated ||
										Boolean(view.needsResync || tab.editingMessageId) ||
										admissionClosed(tab)
									}
									isAdmissionClosed={admissionClosed(tab)}
									conversationError={actionError?.tabId === tab.tabId ? actionError.message : tab.runtimeError}
									conversationNotice={tab.runtimeNotice}
									preparationFailure={tab.preparationFailure}
									onDismissConversationError={() => {
										setActionError(current => (current?.tabId === tab.tabId ? undefined : current));
										updateTab(tab.tabId, current => ({
											...current,
											runtimeError: undefined,
											preparationFailure: undefined,
										}));
									}}
									allowContinuationInput={
										!suppressed && continuationPinned && state?.canStageContinuationInput === true
									}
									continuationCanContinue={!suppressed && state?.canComposeContinuationInput === true}
									continuationTargetStale={!tab.editingMessageId && continuationTargetStale}
									onStartNewWorkflowMessage={() => {
										setContinuationTargetForTab(tab.tabId);
									}}
									continuationTarget={target}
									continuationTargetLabel={preferred ? 'participant response' : undefined}
									acceptedContinuation={
										!suppressed && state?.hasStagedContinuation ? response?.continuation : undefined
									}
									canContinueWithoutDraft={!suppressed && state?.canContinueWithoutDraft === true}
									editingMessageId={tab.editingMessageId}
									setInputRef={inputs.setInputRef}
									shortcutConfig={shortcutConfig}
									sendMessage={submission.sendMessageForTab}
									sendContinuation={submission.stageContinuationForTab}
									cancelEditing={submission.cancelEditingForTab}
									onSubmissionStarted={id => {
										if (id !== tabId || !attentionReady || !attentionKey) {
											setVisible(id, false);
										}
									}}
									onSubmissionFailed={id => {
										setVisible(id, true);
									}}
									onContinueAcceptedContinuation={() => {
										if (isActive) {
											run(() => submission.continueAcceptedContinuationForTab(tab.tabId, target));
										}
									}}
									sessionToolCalls={isActive ? allCalls : activity.calls}
									sessionToolOutputs={suppressed ? [] : isActive ? allOutputs : activity.outputs}
									approvalToolCallKeys={isActive ? toolApprovalKeys : EMPTY_IDS}
									approvalWorkflowWorkItemKeys={isActive ? workflowApprovalKeys : EMPTY_IDS}
									onRequestToolApproval={call => {
										if (!call.responseTarget) {
											return;
										}
										const item = approvals.toolByCallKey.get(workflowToolApprovalKey(call.responseTarget, call.id));
										if (item) {
											setReviewTarget({
												tabId: tab.tabId,
												sessionID: item.sessionID,
												key: item.key,
											});
										}
									}}
									onRequestWorkflowApproval={requestWorkflowRun}
									onRunSessionToolCall={requestToolRun}
									onRetrySessionToolCall={call => {
										run(() => toolControl(call, WorkflowResponseControlKind.RetryCall));
									}}
									onSkipSessionToolCall={call => {
										run(() => toolControl(call, WorkflowResponseControlKind.SkipCall));
									}}
									onCompleteSessionToolCallAsError={call => {
										run(() => toolControl(call, WorkflowResponseControlKind.CompleteCallAsError));
									}}
									fastForwardActionCount={isActive ? (fastForwardPlan?.actionCount ?? 0) : 0}
									fastForwardApprovalCount={isActive ? (fastForwardPlan?.approvalItems.length ?? 0) : 0}
									fastForwardWaitingCount={isActive ? fastForwardWaitingCount : 0}
									onFastForward={requestRunAll}
									stagedAppContextUpdateCount={
										state?.hasStagedContinuation ? (response?.continuation.appContext?.length ?? 0) : 0
									}
									onDiscardStagedAppContext={() => {
										run(discardAppContext);
									}}
									reviewItemCount={isActive ? actionableReviewItems.length : 0}
									onOpenReview={() => {
										setReviewTarget({ tabId: tab.tabId, sessionID: runtime.sessionID });
									}}
									workflowManualItems={isActive ? workflowItems : []}
									onExecuteWorkflowWorkItem={requestWorkflowRun}
									onRetryWorkflowWorkItem={item => {
										run(() => retryWorkflowItem(item));
									}}
									workflowSelection={view?.selection}
									onPersistWorkflowDestinationPreferences={(selection, overrides) =>
										persistDestinations(tab.tabId, selection, overrides)
									}
								/>
							);
						})}
					</div>
				</div>
			</div>

			<DeleteConfirmationModal
				isOpen={Boolean(cancelResponse)}
				title="Stop response?"
				message="Partial output remains available. Stop this response?"
				confirmButtonText="Stop response"
				onClose={() => {
					setCancelResponse(undefined);
				}}
				onConfirm={() => {
					const target = cancelResponse;
					setCancelResponse(undefined);
					if (target) {
						run(async () => {
							const owner = requireRuntime(target.tabId);
							await controlRuntimeResponse(
								owner.store,
								target.target,
								WorkflowResponseControlKind.Cancel,
								{},
								'Stop response'
							);
						}, target.tabId);
					}
				}}
			/>
			<DeleteConfirmationModal
				isOpen={Boolean(cancelExecution)}
				title="Cancel execution?"
				message="This cancels owned Workflow work and starts required cleanup. Partial output remains available. The backend applies child-execution ownership rules."
				confirmButtonText="Cancel execution"
				onClose={() => {
					setCancelExecution(undefined);
				}}
				onConfirm={() => {
					const target = cancelExecution;
					setCancelExecution(undefined);
					if (target) {
						run(
							() =>
								commandForExecution(
									target.tabId,
									target.executionID,
									'cancel',
									command => workflowSessionAppAPI.cancelExecution(command),
									'Cancel execution'
								),
							target.tabId
						);
					}
				}}
			/>

			{inspected && store ? (
				<WorkflowExecutionDetailsModal
					isOpen
					execution={inspected}
					runtime={runtime}
					store={store}
					onClose={() => {
						setExecutionDetails(undefined);
					}}
					onTogglePause={() => {
						run(() => toggleExecutionPause(inspected.executionID));
					}}
					onCancel={() => {
						setExecutionDetails(undefined);
						setCancelExecution({ tabId, executionID: inspected.executionID });
					}}
					onOpenReview={() => {
						setExecutionDetails(undefined);
						setReviewTarget({ tabId, sessionID: runtime.sessionID });
					}}
					onToggleResponsePause={target => {
						run(() => toggleResponsePause(target));
					}}
					onStopResponse={target => {
						requestStopForTab(tabId, target);
					}}
					onContinueResponse={openContinuation}
					onExecute={requestWorkflowRun}
					onRetry={item => {
						run(() => retryWorkflowItem(item));
					}}
					onUseResultInMessage={() => {
						run(() => loadExecutionResultIntoMessage(inspected.executionID));
					}}
					onPublishResult={() => {
						run(() => publishResult(inspected.executionID));
					}}
					onReuseExecution={() => {
						run(() => prepareReuse(inspected.executionID));
					}}
				/>
			) : null}

			{historical?.tabId === tabId ? (
				<WorkflowHistoricalSettingsComparisonModal
					isOpen
					draft={historical.draft}
					entry={historical.entry}
					onClose={() => {
						setHistorical(undefined);
					}}
					onPrepareDraft={() => {
						run(reuseSettings);
					}}
				/>
			) : null}

			<WorkflowSessionReviewModal
				key={`review:${tabId}:${runtime.sessionID}`}
				isOpen={!panelLocked && reviewTarget?.tabId === tabId && reviewTarget.sessionID === runtime.sessionID}
				items={
					reviewTarget?.key
						? actionableReviewItems.filter(item => item.key === reviewTarget.key)
						: actionableReviewItems
				}
				focusItemKey={reviewTarget?.key}
				onClose={() => {
					setReviewTarget(undefined);
				}}
				onResolve={resolveReview}
			/>

			{(() => {
				const activeBatchAction =
					batchAction &&
					batchAction.plan.tabID === tabId &&
					batchAction.plan.approvalItems.every(item => item.sessionID === runtime.sessionID)
						? batchAction
						: undefined;

				return (
					<ModalConfirmDialog
						isOpen={!panelLocked && activeBatchAction !== undefined}
						onClose={() => {
							setBatchAction(undefined);
						}}
						title={activeBatchAction?.continueAfterRun ? 'Approve, run, and submit all?' : 'Approve and run all?'}
						description="Only currently actionable Tool and Workflow requests are included."
						message={
							activeBatchAction ? (
								<p>
									Approve {activeBatchAction.plan.approvalItems.length} requests and run{' '}
									{activeBatchAction.plan.actionCount} actions.
								</p>
							) : undefined
						}
						confirmLabel={activeBatchAction?.continueAfterRun ? 'Approve, run & submit' : 'Approve & run'}
						confirmTone="warning"
						onConfirm={async () => {
							const request = activeBatchAction;
							setBatchAction(undefined);
							if (!request || panelLocked || request.plan.tabID !== tabId || fastForwardRunning.current) {
								return;
							}
							fastForwardRunning.current = true;
							try {
								for (const item of request.plan.approvalItems) {
									await resolveReviewCommand(approveOnceReviewAction(item));
									await observeResolvedWait(request.plan.tabID, item);
								}
								await executePlan(request.plan, true, request.continueAfterRun);
							} catch (error) {
								const message = userFacingToolActionFailure(error);
								if (message) {
									setActionError({
										tabId: request.plan.tabID,
										message,
									});
								}
							} finally {
								fastForwardRunning.current = false;
							}
						}}
					/>
				);
			})()}

			{store && activeTab?.sessionID ? (
				<WorkflowTriggersModal
					key={`triggers:${activeTab.sessionID}:${triggerSelectionKey}`}
					isOpen={triggersSessionID === activeTab.sessionID}
					sessionID={activeTab.sessionID}
					store={store}
					onClose={() => {
						setTriggersSessionID(undefined);
					}}
					onRegister={registerTrigger}
					onSetState={setTriggerState}
					onRemove={removeTrigger}
				/>
			) : null}
		</>
	);
}

function propsEqual(previous: ConversationAreaProps, next: ConversationAreaProps): boolean {
	if (
		previous.selectedTabId !== next.selectedTabId ||
		previous.tabsRef !== next.tabsRef ||
		previous.mountedInputTabIds !== next.mountedInputTabIds ||
		previous.shortcutConfig !== next.shortcutConfig ||
		previous.initialScrollTopByTab !== next.initialScrollTopByTab ||
		previous.updateTab !== next.updateTab ||
		previous.openSessionForMCPAppMessage !== next.openSessionForMCPAppMessage ||
		previous.getConversationForExport !== next.getConversationForExport ||
		previous.prepareSessionRuntimeForTab !== next.prepareSessionRuntimeForTab ||
		previous.recoverRuntimeForTab !== next.recoverRuntimeForTab ||
		previous.discardPreparedSessionRuntimeForTab !== next.discardPreparedSessionRuntimeForTab
	) {
		return false;
	}
	const rendered = new Set([
		previous.selectedTabId,
		next.selectedTabId,
		...previous.mountedInputTabIds,
		...next.mountedInputTabIds,
		...previous.tabs.filter(tab => tab.isBusy).map(tab => tab.tabId),
		...next.tabs.filter(tab => tab.isBusy).map(tab => tab.tabId),
	]);
	return [...rendered].every(
		id => previous.tabs.find(tab => tab.tabId === id) === next.tabs.find(tab => tab.tabId === id)
	);
}

export const ConversationArea = memo(
	forwardRef<ConversationAreaHandle, ConversationAreaProps>(ConversationAreaInner),
	propsEqual
);
