import type { ReactNode } from 'react';
import { memo, useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import { LuArrowDown, LuArrowUp, LuChevronRight, LuCode, LuPencil } from 'react-icons/lu';

import type { InferenceUsage, ReasoningContent } from '@/appsdk/models/spec/inference';
import type { SessionModelOperationFacts } from '@/appsdk/sessions/spec/base';
import { MessageDiffActions } from '@/appsdk/app/components/markdown/features/diff/message_diff_actions';
import { stripCustomMDFences } from '@/appsdk/app/components/markdown/features/thinking/custom_md_utils';
import { CopyButton } from '@/appsdk/app/components/patterns/copy_button';
import { HoverTip } from '@/appsdk/app/components/patterns/hover_tip';

import type { MessageStreamingContext } from '@/chats/messages/message_streaming_status';
import type { MessageWorkflowActivity } from '@/chats/messages/message_workflow_activity';
import { MessageDetailsModal } from '@/chats/messages/message_details_modal';
import { MessageStreamingStatus } from '@/chats/messages/message_streaming_status';
import { getDebugDetailsMarkdown } from '@/chats/workflowsession/completion_output_projection';

export interface AssistantResponseTiming {
	startedAt?: string;
	finishedAt?: string;
}

interface MessageFooterAreaProps {
	messageID: string;
	isUser: boolean;
	cardCopyContent: string;
	contextChips?: ReactNode;
	onEdit?: () => void;
	reasoningContents?: ReasoningContent[];
	isBusy: boolean;
	bodyPresent: boolean;
	streamText?: string;
	streamThinking?: string;
	streamingContext?: MessageStreamingContext;
	showStreamingState?: boolean;
	disableMarkdown: boolean;
	onDisableMarkdownChange: (checked: boolean) => void;
	usage?: InferenceUsage;
	debugDetails?: unknown;
	debugDetailsError?: string;
	errorDetails?: unknown;
	responseTiming?: AssistantResponseTiming;
	workflowActivity?: MessageWorkflowActivity;
	operationFacts?: SessionModelOperationFacts;
	onLoadOperationFacts?: () => Promise<SessionModelOperationFacts | undefined>;
	detailsContent?: ReactNode;
	onInspectWorkflow?: () => void;
}

function hasReasoningContent(reasoningContents?: ReasoningContent[]): boolean {
	return (
		reasoningContents?.some(rc => {
			const hasSummary = (rc?.summary ?? []).some(s => /\S/.test(s ?? ''));
			const hasThinking = (rc?.thinking ?? []).some(s => /\S/.test(s ?? ''));
			return hasSummary || hasThinking;
		}) ?? false
	);
}

function timestampMilliseconds(value: string | undefined): number | undefined {
	if (!value) {
		return undefined;
	}

	const parsed = Date.parse(value);
	return Number.isFinite(parsed) ? parsed : undefined;
}

function formatElapsedDuration(milliseconds: number): string {
	const totalSeconds = Math.max(0, Math.floor(milliseconds / 1_000));
	const minutes = Math.floor(totalSeconds / 60);
	const seconds = totalSeconds % 60;

	if (minutes > 0) {
		return `${minutes}m ${seconds}s`;
	}

	return `${seconds}s`;
}

const getInitialElapsedSeconds = () => 0;

function useElapsedSeconds(startedAt: number | undefined, isRunning: boolean): number {
	const subscribe = useCallback(
		(onStoreChange: () => void) => {
			if (!isRunning || startedAt === undefined) {
				return () => {};
			}

			let timer: number | undefined;

			const scheduleNextSecond = () => {
				const elapsed = Math.max(0, Date.now() - startedAt);
				const remainingToNextSecond = 1_000 - (elapsed % 1_000);

				timer = window.setTimeout(
					() => {
						onStoreChange();
						scheduleNextSecond();
					},
					Math.max(25, remainingToNextSecond)
				);
			};

			scheduleNextSecond();

			return () => {
				if (timer !== undefined) {
					window.clearTimeout(timer);
				}
			};
		},
		[isRunning, startedAt]
	);

	const getSnapshot = useCallback(() => {
		if (!isRunning || startedAt === undefined) {
			return 0;
		}

		return Math.floor(Math.max(0, Date.now() - startedAt) / 1_000);
	}, [isRunning, startedAt]);

	return useSyncExternalStore(subscribe, getSnapshot, getInitialElapsedSeconds);
}

function AssistantResponseTimingLabel({ timing, isBusy }: { timing?: AssistantResponseTiming; isBusy: boolean }) {
	const startedAt = timestampMilliseconds(timing?.startedAt);
	const finishedAt = timestampMilliseconds(timing?.finishedAt);
	const elapsedSeconds = useElapsedSeconds(startedAt, isBusy && finishedAt === undefined);

	if (startedAt === undefined) {
		return null;
	}

	const elapsed = Math.max(0, finishedAt === undefined ? elapsedSeconds * 1_000 : finishedAt - startedAt);
	const formatted = formatElapsedDuration(elapsed);

	return (
		<HoverTip content={`Assistant response time: ${formatted}`} placement="top">
			<output
				className="text-base-content/60 shrink-0 text-xs tabular-nums"
				aria-label={`Assistant response time ${formatted}`}
			>
				{formatted}
			</output>
		</HoverTip>
	);
}

export const MessageFooterArea = memo(function MessageFooterArea({
	messageID,
	isUser,
	cardCopyContent,
	contextChips,
	onEdit,
	reasoningContents,
	isBusy,
	streamText,
	streamThinking,
	streamingContext,
	showStreamingState = true,
	disableMarkdown,
	onDisableMarkdownChange,
	usage,
	debugDetails,
	debugDetailsError,
	errorDetails,
	responseTiming,
	workflowActivity,
	operationFacts,
	onLoadOperationFacts,
	detailsContent,
	onInspectWorkflow,
}: MessageFooterAreaProps) {
	const [isDetailsOpen, setIsDetailsOpen] = useState(false);
	const hasContextChips = contextChips !== undefined && contextChips !== null;

	const copyContent = useMemo(() => (isBusy ? '' : stripCustomMDFences(cardCopyContent)), [cardCopyContent, isBusy]);
	const hasDebugDetailsError = typeof debugDetailsError === 'string' && /\S/.test(debugDetailsError);
	const hasDebugDetails = debugDetails !== undefined || hasDebugDetailsError || errorDetails !== undefined;
	const hasDetails =
		hasDebugDetails ||
		hasReasoningContent(reasoningContents) ||
		workflowActivity !== undefined ||
		operationFacts !== undefined ||
		onLoadOperationFacts !== undefined ||
		Boolean(detailsContent);
	const hasContent = !!cardCopyContent;
	const hasCopyContent = /\S/.test(copyContent);
	const isIdleAssistant = !isUser && !isBusy;
	const hasUsage = Boolean(
		usage &&
		(usage.inputTokensTotal > 0 ||
			usage.inputTokensCached > 0 ||
			usage.inputTokensUncached > 0 ||
			usage.outputTokens > 0 ||
			usage.reasoningTokens > 0)
	);

	const renderedMessageDetails = useMemo(() => {
		return isDetailsOpen ? (getDebugDetailsMarkdown(debugDetails, errorDetails, debugDetailsError) ?? '') : '';
	}, [debugDetails, debugDetailsError, errorDetails, isDetailsOpen]);

	const toggleDetailsModal = useCallback(() => {
		if (!hasDetails || isBusy) {
			return;
		}
		setIsDetailsOpen(prev => !prev);
	}, [hasDetails, isBusy]);

	const usageTooltip =
		hasUsage && usage
			? (() => {
					const parts: string[] = [];

					if (usage.inputTokensTotal > 0) {
						parts.push(`Total input tokens: ${usage.inputTokensTotal}`);
					}
					if (usage.inputTokensCached > 0) {
						parts.push(`Input cached tokens: ${usage.inputTokensCached}`);
						if (usage.inputTokensUncached > 0) {
							parts.push(`Input uncached tokens: ${usage.inputTokensUncached}`);
						}
					}
					if (usage.outputTokens > 0) {
						parts.push(`Total output tokens: ${usage.outputTokens}`);
					}
					if (usage.reasoningTokens > 0) {
						parts.push(`Reasoning tokens: ${usage.reasoningTokens}`);
					}

					return parts.join('\n');
				})()
			: '';

	return (
		<div className="w-full max-w-full overflow-x-hidden">
			<div
				className={`w-full max-w-full min-w-0 items-center gap-2 ${isIdleAssistant ? 'grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]' : 'flex'}`}
			>
				<div className="relative min-w-0 flex-1">
					<div
						className={`app-scrollbar-thin flex min-w-0 items-center gap-3 overflow-x-auto overscroll-contain px-1 py-0 ${
							hasContextChips ? 'pr-5' : ''
						}`}
						style={{ scrollbarGutter: 'stable' }}
						aria-label={hasContextChips ? 'Message context and response status' : 'Response status'}
						title={hasContextChips ? 'Scroll horizontally to inspect message context.' : undefined}
					>
						{hasContextChips ? <div className="flex min-w-max shrink-0 items-center gap-1">{contextChips}</div> : null}

						<div className="flex min-w-max shrink-0 items-center gap-3">
							{isBusy && showStreamingState ? (
								<MessageStreamingStatus
									streamText={streamText}
									streamThinking={streamThinking}
									context={streamingContext}
								/>
							) : hasUsage && usage ? (
								<HoverTip content={usageTooltip} placement="top" wrapperElement="div">
									<div className="flex items-center bg-transparent p-0 text-xs">
										<div className="flex items-center">
											<LuArrowUp size={14} />
											<span className="shrink-0">{usage.inputTokensTotal}&nbsp;&nbsp;-&nbsp;&nbsp;</span>
											<LuArrowDown size={14} /> <span>{usage.outputTokens}</span>
										</div>
									</div>
								</HoverTip>
							) : null}

							{(!isUser || isBusy) && (!isBusy || showStreamingState) ? (
								<AssistantResponseTimingLabel timing={responseTiming} isBusy={isBusy} />
							) : null}
						</div>
					</div>

					{hasContextChips ? (
						<span
							aria-hidden="true"
							className="from-base-200/95 pointer-events-none absolute inset-y-0 right-0 flex w-5 items-center justify-end bg-linear-to-l to-transparent"
						>
							<LuChevronRight className="text-base-content/35" size={13} />
						</span>
					) : null}
				</div>

				{isIdleAssistant ? (
					<div className="shrink-0 px-1">
						<MessageDiffActions />
					</div>
				) : null}

				<div className="min-w-0 shrink-0 overflow-x-auto">
					<div className="flex w-max min-w-full items-center justify-end space-x-6 p-1">
						{hasContent && !isBusy && (
							<div className="mb-0.5 ml-1 items-center space-x-2 truncate" title="Disable Markdown">
								<input
									type="checkbox"
									checked={disableMarkdown}
									onChange={e => {
										onDisableMarkdownChange(e.target.checked);
									}}
									className="checkbox checkbox-xs ml-1 rounded-full"
									spellCheck="false"
								/>
								<span className="text-base-content text-xs text-nowrap">Disable Markdown</span>
							</div>
						)}

						{hasDetails && !isBusy && (
							<HoverTip content="Show message details" placement="top">
								<button
									type="button"
									className="btn btn-sm items-center border-none bg-transparent! p-0 shadow-none"
									onClick={toggleDetailsModal}
									aria-label="Show message details"
								>
									<LuCode size={16} />
								</button>
							</HoverTip>
						)}
						{isUser && !isBusy && onEdit && (
							<HoverTip content="Edit and resend from this message" placement="top">
								<button
									type="button"
									className="btn btn-sm items-center border-none bg-transparent! p-0 shadow-none"
									onClick={onEdit}
									aria-label="Edit and resend from this message"
								>
									<LuPencil size={16} />
								</button>
							</HoverTip>
						)}

						{hasCopyContent && !isBusy && (
							<HoverTip content="Copy message text" placement="top">
								<CopyButton
									value={copyContent}
									className="btn btn-sm items-center border-none bg-transparent! p-0 shadow-none"
									size={16}
								/>
							</HoverTip>
						)}
					</div>
				</div>
			</div>

			{/* Details modal (works for both user & assistant messages) */}
			{isDetailsOpen && hasDetails ? (
				<MessageDetailsModal
					isOpen={true}
					onClose={() => {
						setIsDetailsOpen(false);
					}}
					messageID={messageID}
					title={isUser ? 'User message details' : 'Assistant message details'}
					content={renderedMessageDetails}
					isBusy={isBusy}
					reasoningContents={reasoningContents}
					showReasoningAtTop
					operationFacts={operationFacts}
					loadOperationFacts={onLoadOperationFacts}
					detailsContent={detailsContent}
					onInspectWorkflow={onInspectWorkflow}
					workflowActivity={workflowActivity}
				/>
			) : null}
		</div>
	);
});
