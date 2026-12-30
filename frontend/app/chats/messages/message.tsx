import type { ComponentProps } from 'react';
import { memo, useCallback, useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { LuCpu, LuTriangleAlert, LuUser, LuWrench } from 'react-icons/lu';

import { MessageDiffScope } from '@/appsdk/app/components/markdown/features/diff/diff_scope';
import { MarkdownContent } from '@/appsdk/app/components/markdown/presets/full';

import { RoleEnum, Status } from '@/appsdk/models/spec/inference';

import type { SessionModelOperationFacts } from '@/appsdk/sessions/spec/base';
import type { SessionResponseStreamSource } from '@/appsdk/sessions/spec/response_stream';
import type { UIConversationMessage } from '@/appsdk/sessions/spec/ui_conversation';
import { useSessionResponseStreamSnapshot } from '@/appsdk/sessions/hooks/use_response_stream_snapshot';

import type { UIToolCall, UIToolOutput, UIToolSelectionIssue, UIToolStoreChoice } from '@/appsdk/tools/spec/ui_tool';

import type { ToolDetailsState } from '@/chats/composer/editor/composer_tool_details_modal';
import type { AssistantResponseTiming } from '@/chats/messages/message_footer';
import type { MessageStreamingContext } from '@/chats/messages/message_streaming_status';
import type { MessageWorkflowActivity } from '@/chats/messages/message_workflow_activity';
import { ToolDetailsModal } from '@/chats/composer/editor/composer_tool_details_modal';
import { useMessageDiffSource } from '@/chats/conversation/conversation_diff_sources';
import { buildAppInstanceFromToolOutput } from '@/chats/mcpapps/mcp_app_types';
import { MCPAppView } from '@/chats/mcpapps/workflow_mcp_app_view';
import {
	getMCPAppToolResultContent,
	getMCPAppToolResultStructuredContent,
} from '@/chats/messages/mcp_message_context_utils';
import { MessageAttachmentsBar } from '@/chats/messages/message_attachments_bar';
import { MessageCitationsBar } from '@/chats/messages/message_citations_bar';
import { MessageFooterArea } from '@/chats/messages/message_footer';
import { MessageMediaContent } from '@/chats/messages/message_media_content';
import { mediaItemsFromOutputUnions, mediaItemsFromToolOutputItems } from '@/chats/messages/message_media_utils';
import { MessageThinkingSection } from '@/chats/messages/message_thinking_section';

interface ChatMessageProps {
	message: UIConversationMessage;
	isBusy: boolean;
	isEditing: boolean;
	deferRichRendering: boolean;
	onEdit?: () => void;
	streamSource?: SessionResponseStreamSource;
	showStreamingState?: boolean;
	hideStreamingFooterUntilActivity?: boolean;
	onStreamingActivity?: () => void;
	responseTiming?: AssistantResponseTiming;
	streamingContext?: MessageStreamingContext;
	workflowActivity?: MessageWorkflowActivity;
	onLoadOperationFacts?: () => Promise<SessionModelOperationFacts | undefined>;
	onInspectWorkflow?: () => void;
	/**
	 * The following message in this turn, when available. For a user message,
	 * its assistant response can supply recorded selections. Tool results
	 * remain on their own input-side presentation row.
	 */
	turnContextMessage?: UIConversationMessage;
}

function stringArraysEqual(left?: string[], right?: string[]): boolean {
	if (left === right) {
		return true;
	}
	if (!left || !right || left.length !== right.length) {
		return false;
	}

	return left.every((value, index) => value === right[index]);
}

function workflowActivitiesEqual(left?: MessageWorkflowActivity, right?: MessageWorkflowActivity): boolean {
	return (
		left?.executionID === right?.executionID &&
		left?.workflowName === right?.workflowName &&
		left?.state === right?.state &&
		left?.outcomeKind === right?.outcomeKind &&
		left?.outcomeMessage === right?.outcomeMessage &&
		left?.errorMessage === right?.errorMessage &&
		left?.completedWorkItems === right?.completedWorkItems &&
		left?.failedWorkItems === right?.failedWorkItems &&
		left?.waitingWorkItems === right?.waitingWorkItems
	);
}

function propsAreEqual(prev: ChatMessageProps, next: ChatMessageProps) {
	if (prev.onEdit !== next.onEdit) {
		return false;
	}
	if (prev.onInspectWorkflow !== next.onInspectWorkflow) {
		return false;
	}
	if (prev.onLoadOperationFacts !== next.onLoadOperationFacts) {
		return false;
	}
	if (prev.isBusy !== next.isBusy) {
		return false;
	}
	if (prev.isEditing !== next.isEditing) {
		return false;
	}
	if (prev.deferRichRendering !== next.deferRichRendering) {
		return false;
	}
	if (prev.streamSource !== next.streamSource) {
		return false;
	}
	if (prev.showStreamingState !== next.showStreamingState) {
		return false;
	}
	if (prev.hideStreamingFooterUntilActivity !== next.hideStreamingFooterUntilActivity) {
		return false;
	}
	if (prev.onStreamingActivity !== next.onStreamingActivity) {
		return false;
	}
	if (
		prev.streamingContext?.statusLabel !== next.streamingContext?.statusLabel ||
		prev.streamingContext?.workflowName !== next.streamingContext?.workflowName ||
		prev.streamingContext?.modelName !== next.streamingContext?.modelName ||
		!stringArraysEqual(prev.streamingContext?.settings, next.streamingContext?.settings)
	) {
		return false;
	}
	if (prev.turnContextMessage !== next.turnContextMessage) {
		return false;
	}
	if (!workflowActivitiesEqual(prev.workflowActivity, next.workflowActivity)) {
		return false;
	}
	if (
		prev.responseTiming?.startedAt !== next.responseTiming?.startedAt ||
		prev.responseTiming?.finishedAt !== next.responseTiming?.finishedAt
	) {
		return false;
	}

	if (prev.message.debugDetails !== next.message.debugDetails) {
		return false;
	}
	if (prev.message.debugDetailsError !== next.message.debugDetailsError) {
		return false;
	}
	if (prev.message.error !== next.message.error) {
		return false;
	}
	if (prev.message.usage !== next.message.usage) {
		return false;
	}

	if (prev.message.uiReasoningContents !== next.message.uiReasoningContents) {
		return false;
	}

	// Markdown and Mermaid are driven by uiContent.
	if (prev.message.uiContent !== next.message.uiContent) {
		return false;
	}

	// Optional but recommended: these can affect effective rendered markdown too.
	if (prev.message.status !== next.message.status) {
		return false;
	}
	if (prev.message.outputs !== next.message.outputs) {
		return false;
	}
	if (prev.message.uiCitations !== next.message.uiCitations) {
		return false;
	}
	if (prev.message.uiToolCalls !== next.message.uiToolCalls) {
		return false;
	}
	if (prev.message.uiToolOutputs !== next.message.uiToolOutputs) {
		return false;
	}
	if (prev.message.workspaceSelection !== next.message.workspaceSelection) {
		return false;
	}
	if (prev.message.workspaceUsage !== next.message.workspaceUsage) {
		return false;
	}
	if (prev.message.operationResolution !== next.message.operationResolution) {
		return false;
	}
	if (prev.message.appContextUpdates !== next.message.appContextUpdates) {
		return false;
	}

	// If the *object reference* for the UIConversationMessage changes
	// react must re-render (content edited, message appended).
	if (prev.message !== next.message) {
		return false;
	}

	// Everything else is the same: skip.
	return true;
}

function terminalStateMessage(message: UIConversationMessage): string | null {
	switch (message.status) {
		case Status.Cancelled:
			return 'The reply was stopped.';

		case Status.Incomplete:
			return 'The reply ended before completion.';

		case Status.Failed:
			return 'The reply could not be completed.';

		default:
			return null;
	}
}

const MCP_APP_VIEW_PRELOAD_MARGIN = '768px 0px';
function createViewportEntryStore() {
	let host: HTMLDivElement | null = null;
	let observer: IntersectionObserver | undefined;
	let hasEnteredViewport = false;
	const listeners = new Set<() => void>();

	const stopObserving = () => {
		observer?.disconnect();
		observer = undefined;
	};

	const notify = () => {
		for (const listener of listeners) {
			listener();
		}
	};

	const observe = () => {
		const observedHost = host;
		if (
			hasEnteredViewport ||
			!observedHost ||
			observer ||
			listeners.size === 0 ||
			typeof IntersectionObserver === 'undefined'
		) {
			return;
		}

		const nextObserver = new IntersectionObserver(
			entries => {
				if (observer !== nextObserver || !entries.some(entry => entry.isIntersecting)) {
					return;
				}
				hasEnteredViewport = true;
				stopObserving();
				notify();
			},
			{ rootMargin: MCP_APP_VIEW_PRELOAD_MARGIN }
		);

		observer = nextObserver;
		nextObserver.observe(observedHost);
	};

	const setHost = (nextHost: HTMLDivElement | null) => {
		if (host === nextHost) {
			return;
		}

		const wasEnteredViewport = hasEnteredViewport;
		stopObserving();
		host = nextHost;
		if (!host) {
			return;
		}

		hasEnteredViewport = typeof IntersectionObserver === 'undefined';
		if (hasEnteredViewport !== wasEnteredViewport) {
			notify();
		}
		observe();
	};

	const subscribe = (onStoreChange: () => void) => {
		listeners.add(onStoreChange);
		observe();

		return () => {
			listeners.delete(onStoreChange);
			if (listeners.size === 0) {
				stopObserving();
			}
		};
	};

	return { getSnapshot: () => hasEnteredViewport, setHost, subscribe };
}

const getServerViewportEntrySnapshot = () => false;

const DeferredMCPAppView = memo(function DeferredMCPAppView(props: ComponentProps<typeof MCPAppView>) {
	const [viewportEntryStore] = useState(() => createViewportEntryStore());
	const hasEnteredViewport = useSyncExternalStore(
		viewportEntryStore.subscribe,
		viewportEntryStore.getSnapshot,
		getServerViewportEntrySnapshot
	);

	return (
		<div ref={viewportEntryStore.setHost} className="min-h-10">
			{hasEnteredViewport ? (
				<MCPAppView {...props} />
			) : (
				<output className="text-base-content/60 text-xs">MCP App loads when this result is near the viewport.</output>
			)}
		</div>
	);
});

function recordedModelName(operationFacts: SessionModelOperationFacts | undefined): string | undefined {
	const model = operationFacts?.runtimeModel?.modelName?.trim();
	const provider = operationFacts?.runtimeModel?.providerName?.trim();

	if (model && provider) {
		return `${model} (${provider})`;
	}
	if (model || provider) {
		return model || provider;
	}

	return operationFacts?.resolution.model?.used?.displayName?.trim();
}

export const ChatMessage = memo(function ChatMessage({
	message,
	isBusy,
	isEditing,
	deferRichRendering,
	onEdit,
	streamSource,
	showStreamingState = true,
	hideStreamingFooterUntilActivity = false,
	onStreamingActivity,
	responseTiming,
	streamingContext,
	workflowActivity,
	onInspectWorkflow,
	onLoadOperationFacts,
	turnContextMessage,
}: ChatMessageProps) {
	const isToolResult = message.role === RoleEnum.Tool;
	const isUser = message.role === RoleEnum.User || isToolResult;
	const InputIcon = isToolResult ? LuWrench : LuUser;
	const streamSnapshot = useSessionResponseStreamSnapshot(streamSource, isBusy);
	const diffSource = useMessageDiffSource(message.id, !isUser);
	const align = 'items-start text-left';
	const sideColSpan = 'col-span-1';

	const [renderMarkdown, setRenderMarkdown] = useState(!isUser);
	const [toolDetailsState, setToolDetailsState] = useState<ToolDetailsState>(null);

	const handleDisableMarkdownChange = useCallback((checked: boolean) => {
		setRenderMarkdown(!checked);
	}, []);
	const handleToolChoiceDetails = useCallback((choice: UIToolStoreChoice) => {
		setToolDetailsState({ kind: 'choice', choice });
	}, []);
	const handleToolSelectionIssueDetails = useCallback((issue: UIToolSelectionIssue) => {
		setToolDetailsState({ kind: 'selection', selection: issue.selection, message: issue.message });
	}, []);
	const handleToolCallDetails = useCallback((call: UIToolCall) => {
		setToolDetailsState({ kind: 'call', call });
	}, []);
	const handleToolOutputDetails = useCallback((output: UIToolOutput) => {
		setToolDetailsState({ kind: 'output', output });
	}, []);

	const bubbleExtra = ['border border-base-content/10', isEditing ? 'ring-2 ring-primary/70' : '']
		.filter(Boolean)
		.join(' ');

	const baseContent = message.uiContent ?? '';
	const hasStreamTextBytes = streamSnapshot.text.length > 0;
	const hasStreamThinkingBytes = streamSnapshot.thinking.length > 0;
	const hasReasoningBytes =
		message.uiReasoningContents?.some(reasoning => {
			return (
				(reasoning?.summary ?? []).some(value => (value ?? '').length > 0) ||
				(reasoning?.thinking ?? []).some(value => (value ?? '').length > 0)
			);
		}) ?? false;
	const hasStreamingActivity =
		hasStreamTextBytes || hasStreamThinkingBytes || baseContent.length > 0 || hasReasoningBytes;
	const hideStreamingFooter = isBusy && hideStreamingFooterUntilActivity && !hasStreamingActivity;

	/*
	 * The parent uses this signal to move the waiting indicator from the
	 * pending user message to the assistant message before the browser paints
	 * the first streamed text or reasoning chunk.
	 */
	useLayoutEffect(() => {
		if (hasStreamingActivity) {
			onStreamingActivity?.();
		}
	}, [hasStreamingActivity, onStreamingActivity]);

	const displayedContent = isBusy && streamSnapshot.text ? streamSnapshot.text : baseContent;
	const markdownMode = deferRichRendering ? 'deferred' : renderMarkdown ? 'markdown' : 'plain';
	const hasAnyContent = /\S/.test(baseContent);
	const responseAttribution = message.operationResolution?.agent?.used?.displayName?.trim();
	const hasTerminalFailure =
		message.status === Status.Failed || message.status === Status.Cancelled || message.status === Status.Incomplete;
	const hasError = hasTerminalFailure || !!message.error;
	const hasStreamedText = /\S/.test(streamSnapshot.text);
	const hasStreamedThinking = /\S/.test(streamSnapshot.thinking);
	const terminalState = !isBusy ? terminalStateMessage(message) : null;

	const hasAnyReasoning =
		message.uiReasoningContents?.some(rc => {
			const sum = (rc?.summary ?? []).some(s => /\S/.test(s ?? ''));
			const th = (rc?.thinking ?? []).some(s => /\S/.test(s ?? ''));
			return sum || th;
		}) ?? false;

	const hasCitations = !isUser && !isBusy && (message.uiCitations?.length ?? 0) > 0;

	// Some recorded send-time selections are stored on the response. Display
	// them with the user's request, never with the assistant's activity.
	const selectionSource =
		message.role === RoleEnum.User && turnContextMessage?.role === RoleEnum.Assistant ? turnContextMessage : undefined;
	const toolChoices = isUser
		? message.uiToolChoices?.length
			? message.uiToolChoices
			: selectionSource?.uiToolChoices
		: undefined;
	const toolSelectionIssues = isUser
		? message.uiToolSelectionIssues?.length
			? message.uiToolSelectionIssues
			: selectionSource?.uiToolSelectionIssues
		: undefined;
	const operationResolution = isUser
		? (message.operationResolution ?? selectionSource?.operationResolution)
		: undefined;
	const appContextUpdates = isUser
		? message.appContextUpdates?.length
			? message.appContextUpdates
			: selectionSource?.appContextUpdates
		: undefined;

	const toolOutputs = message.uiToolOutputs;
	// A result-only continuation is a durable user message with empty text.
	// Keep it in the compact footer bar. A body panel is useful only when
	// ordinary user text is present beside the Tool results.
	const showToolOutputPanel = isUser && hasAnyContent && (toolOutputs?.length ?? 0) > 0;
	const showInlineToolOutputMedia = !isUser || hasAnyContent;

	const hasMCPContext = (operationResolution?.mcp?.length ?? 0) > 0;
	const hasWorkspaceContext = Boolean(operationResolution?.workspace);
	const hasSkillContext = (operationResolution?.skills?.length ?? 0) > 0;
	const hasAppContext = (appContextUpdates?.length ?? 0) > 0;
	const hasRecordedContext =
		(toolChoices?.length ?? 0) > 0 ||
		(toolSelectionIssues?.length ?? 0) > 0 ||
		hasAppContext ||
		(!isUser && !isBusy && (message.uiToolCalls?.length ?? 0) > 0) ||
		hasMCPContext ||
		hasWorkspaceContext ||
		hasSkillContext;
	const hasFooterContext =
		(message.attachmentHandles?.length ?? 0) > 0 ||
		hasRecordedContext ||
		(!showToolOutputPanel && Boolean(toolOutputs?.length));

	const outputMedia = useMemo(
		() => [
			...(isUser ? [] : mediaItemsFromOutputUnions(message.outputs)),
			...(showInlineToolOutputMedia
				? (toolOutputs ?? []).flatMap(output =>
						mediaItemsFromToolOutputItems(output.toolOutputs, `message-tool:${output.id}`)
					)
				: []),
		],
		[isUser, message.outputs, showInlineToolOutputMedia, toolOutputs]
	);

	// Detect MCP Apps in this message's tool outputs.
	const mcpAppViews = useMemo(() => {
		if (isBusy || deferRichRendering) {
			return [];
		}

		const outputs = toolOutputs ?? [];
		const callsById = new Map<string, UIToolCall>();
		for (const call of message.uiToolCalls ?? []) {
			if (call.id) {
				callsById.set(call.id, call);
			}
			if (call.callID) {
				callsById.set(call.callID, call);
			}
		}
		return outputs
			.map(out => {
				const instance = buildAppInstanceFromToolOutput(out);
				if (!instance) {
					return null;
				}
				const call = callsById.get(out.callID);
				return { instance, call, output: out } as const;
			})
			.filter((v): v is NonNullable<typeof v> => v !== null);
	}, [deferRichRendering, isBusy, message.uiToolCalls, toolOutputs]);

	const hasMCPAppsView = mcpAppViews.length > 0;
	const hasToolActivity = !isUser && (message.uiToolCalls?.length ?? 0) > 0;
	const noAnswer =
		!isUser &&
		!isBusy &&
		message.status === Status.Completed &&
		!hasAnyContent &&
		!hasAnyReasoning &&
		!hasStreamedThinking &&
		(message.uiToolOutputs?.length ?? 0) === 0 &&
		outputMedia.length === 0 &&
		!hasMCPAppsView &&
		!hasToolActivity;
	const recordedContext =
		hasRecordedContext || toolOutputs?.length ? (
			<section className="mb-4 space-y-2" aria-label="Recorded context and tools">
				<h2 className="text-sm font-medium">Recorded context and tools</h2>
				<MessageAttachmentsBar
					isUser={isUser}
					toolChoices={toolChoices}
					toolSelectionIssues={toolSelectionIssues}
					onToolSelectionIssueDetails={handleToolSelectionIssueDetails}
					operationResolution={operationResolution}
					appContextUpdates={appContextUpdates}
					toolCalls={message.uiToolCalls}
					toolOutputs={toolOutputs}
					onToolChoiceDetails={handleToolChoiceDetails}
					onToolCallDetails={handleToolCallDetails}
					onToolOutputDetails={handleToolOutputDetails}
				/>
			</section>
		) : undefined;
	const modelName =
		recordedModelName(message.operationFacts) ?? message.operationResolution?.model?.used?.displayName?.trim();
	const detailsContent =
		recordedContext || modelName ? (
			<>
				{modelName ? <p className="text-base-content/70 mb-3 text-xs">Model: {modelName}</p> : null}
				{recordedContext}
			</>
		) : undefined;

	// A busy placeholder is intentionally not enough to render a bubble. Until
	// the provider sends meaningful content, only the compact footer is shown.
	// Tool calls also live in that footer, which avoids an empty assistant card.
	const footerContextChips = useMemo(() => {
		if (!hasFooterContext) {
			return undefined;
		}

		return (
			<MessageAttachmentsBar
				layout="inline"
				isUser={isUser}
				attachmentHandles={message.attachmentHandles}
				toolChoices={toolChoices}
				toolSelectionIssues={toolSelectionIssues}
				onToolSelectionIssueDetails={handleToolSelectionIssueDetails}
				operationResolution={operationResolution}
				appContextUpdates={appContextUpdates}
				toolCalls={isBusy ? undefined : message.uiToolCalls}
				toolOutputs={showToolOutputPanel ? undefined : toolOutputs}
				onToolChoiceDetails={handleToolChoiceDetails}
				onToolCallDetails={handleToolCallDetails}
				onToolOutputDetails={handleToolOutputDetails}
			/>
		);
	}, [
		appContextUpdates,
		handleToolCallDetails,
		handleToolChoiceDetails,
		handleToolOutputDetails,
		handleToolSelectionIssueDetails,
		hasFooterContext,
		isBusy,
		isUser,
		message.attachmentHandles,
		message.uiToolCalls,
		operationResolution,
		showToolOutputPanel,
		toolChoices,
		toolOutputs,
		toolSelectionIssues,
	]);

	const showBody =
		noAnswer ||
		hasAnyContent ||
		hasError ||
		hasMCPAppsView ||
		hasAnyReasoning ||
		showToolOutputPanel ||
		(isBusy && (hasStreamedText || hasStreamedThinking));
	const showBodyWithMedia = showBody || outputMedia.length > 0;
	const hasContentPanel =
		hasAnyContent ||
		(isBusy && hasStreamedText) ||
		outputMedia.length > 0 ||
		noAnswer ||
		hasError ||
		showToolOutputPanel;
	const showThinking = !isUser && (hasAnyReasoning || (isBusy && hasStreamedThinking));

	return (
		<MessageDiffScope messageID={message.id} source={baseContent} isBusy={isBusy} pathSource={diffSource}>
			<div className="grid grid-cols-12 overflow-x-hidden p-1" style={{ fontSize: 14 }}>
				{/* Row 1 ── icon + message bubble (only when showCardRow) */}
				{showBodyWithMedia && (
					<>
						<div className={`${sideColSpan} flex justify-end`}>
							{isUser && (
								<div className="my-0 mr-2 ml-0 flex size-8 items-center justify-center self-end">
									<InputIcon size={24} />
								</div>
							)}
						</div>

						<div className={`bg-base-100 col-span-10 mt-1 min-w-0 overflow-x-hidden rounded-2xl p-0 ${bubbleExtra}`}>
							{!isUser && responseAttribution ? (
								<div className="text-base-content/60 px-4 pt-2 text-xs wrap-break-word">{responseAttribution}</div>
							) : null}
							{showThinking && (
								<div className="px-4 py-2">
									<MessageThinkingSection
										isBusy={isBusy}
										reasoningContents={message.uiReasoningContents}
										streamedThinking={streamSnapshot.thinking}
										openWhenComplete={hasTerminalFailure}
									/>
								</div>
							)}
							{hasContentPanel ? (
								<div className="px-4 py-2">
									<MarkdownContent
										documentID={message.id}
										text={displayedContent}
										isBusy={isBusy}
										align={align}
										mode={markdownMode}
										collectDiffs={!isUser}
									/>
									{showToolOutputPanel ? (
										<section className="border-base-content/10 mt-2 rounded-xl border p-2">
											<p className="text-base-content/70 mb-1 text-xs font-medium">Tool result</p>
											<MessageAttachmentsBar
												layout="standalone"
												isUser={true}
												toolOutputs={toolOutputs}
												onToolChoiceDetails={handleToolChoiceDetails}
												onToolCallDetails={handleToolCallDetails}
												onToolOutputDetails={handleToolOutputDetails}
												onToolSelectionIssueDetails={handleToolSelectionIssueDetails}
											/>
										</section>
									) : null}
									<MessageMediaContent items={outputMedia} />
									{noAnswer ? <output className="text-base-content/70 text-sm">No answer was returned.</output> : null}
									{!hasAnyContent && hasError && !terminalState && !isBusy ? (
										<div className="text-error text-sm opacity-80">The request could not be completed.</div>
									) : null}
									{!isUser && terminalState ? (
										<div
											className={`mt-2 flex items-start gap-2 rounded-xl px-2 py-1 text-xs ${
												message.status === Status.Incomplete
													? 'bg-warning/10 text-warning-content'
													: 'bg-error/10 text-error'
											}`}
											role={message.status === Status.Incomplete ? 'status' : 'alert'}
										>
											<LuTriangleAlert className="mt-0.5 shrink-0" size={13} aria-hidden="true" />
											<span className="italic">{terminalState}</span>
										</div>
									) : null}
								</div>
							) : null}
							{/* MCP Apps row. One sandboxed iframe per app-capable MCP tool output. */}
							{mcpAppViews.length > 0 && (
								<div className="border-base-300 border-t px-4 py-3">
									<div className="space-y-2">
										{mcpAppViews.map(({ instance, call, output }) => {
											const content = getMCPAppToolResultContent(output);
											const structuredContent = getMCPAppToolResultStructuredContent(output);

											return (
												<DeferredMCPAppView
													key={instance.instanceID}
													instance={instance}
													toolInput={call?.arguments ?? output.arguments}
													toolResult={{
														content,
														structuredContent,
														isError: output.mcpApp?.isError ?? output.isError,
													}}
												/>
											);
										})}
									</div>
								</div>
							)}
							{hasCitations && (
								<div className="border-base-300 border-t p-1">
									<MessageCitationsBar citations={message.uiCitations} />{' '}
								</div>
							)}
						</div>

						<div className={`${sideColSpan} flex justify-start`}>
							{!isUser && (
								<div className="my-0 mr-0 ml-2 flex size-8 items-center justify-center self-end">
									<LuCpu size={24} />
								</div>
							)}
						</div>
					</>
				)}

				{!hideStreamingFooter ? (
					<>
						{/* Row 2 ── footer bar */}
						<div className={`${sideColSpan} flex justify-end`}>
							{/* If the card row is hidden, keep the avatar aligned with the footer row */}
							{!showBodyWithMedia && isUser && (
								<div className="my-0 mr-2 ml-0 flex size-8 items-center justify-center">
									<InputIcon size={24} />
								</div>
							)}
						</div>
						<div className="col-span-10 min-w-0">
							<div className="flex min-w-0 items-center overflow-x-hidden px-1 py-0">
								<MessageFooterArea
									messageID={message.id}
									isUser={isUser}
									cardCopyContent={message.uiContent}
									contextChips={footerContextChips}
									onEdit={
										message.role === RoleEnum.User && (hasAnyContent || (message.attachmentHandles?.length ?? 0) > 0)
											? onEdit
											: undefined
									}
									reasoningContents={message.uiReasoningContents}
									isBusy={isBusy}
									bodyPresent={showBodyWithMedia}
									streamText={hasStreamTextBytes || hasAnyContent ? ' ' : ''}
									streamThinking={hasStreamThinkingBytes || hasAnyReasoning ? ' ' : ''}
									streamingContext={streamingContext}
									showStreamingState={showStreamingState}
									disableMarkdown={!renderMarkdown}
									onDisableMarkdownChange={handleDisableMarkdownChange}
									usage={message.usage}
									debugDetails={message.debugDetails}
									debugDetailsError={message.debugDetailsError}
									errorDetails={message.error}
									responseTiming={responseTiming}
									operationFacts={message.operationFacts}
									onLoadOperationFacts={onLoadOperationFacts}
									workflowActivity={workflowActivity}
									detailsContent={detailsContent}
									onInspectWorkflow={onInspectWorkflow}
								/>
							</div>
						</div>
						<div className={`${sideColSpan} flex justify-start`}>
							{/* If the card row is hidden, keep the assistant icon aligned with the footer row */}
							{!showBodyWithMedia && !isUser && (
								<div className="my-0 mr-0 ml-2 flex size-8 items-center justify-center">
									<LuCpu size={24} />
								</div>
							)}
						</div>
					</>
				) : null}
				{/* Tool choice/call/output details (JSON) */}
				{toolDetailsState ? (
					<ToolDetailsModal
						state={toolDetailsState}
						onClose={() => {
							setToolDetailsState(null);
						}}
					/>
				) : null}
			</div>
		</MessageDiffScope>
	);
}, propsAreEqual);
