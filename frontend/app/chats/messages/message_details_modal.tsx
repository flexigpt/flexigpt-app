import type { ReactNode } from 'react';
import { FiCode } from 'react-icons/fi';

import { useModalDialogController } from '@/hooks/use_dialog_controller';

import { ModalActions } from '@/components/modal/modal_actions';
import { ModalBackdrop } from '@/components/modal/modal_backdrop';
import { ModalDialog } from '@/components/modal/modal_dialog';
import { ModalHeader } from '@/components/modal/modal_header';

import type { ReasoningContent } from '@/appsdk/models/inference';
import type { MessageWorkflowActivity } from '@/chats/messages/message_workflow_activity';
import { MessageContentCard } from '@/chats/messages/message_content_card';
import { messageWorkflowActivityLabel } from '@/chats/messages/message_workflow_activity';

interface MessageDetailsModalProps {
	isOpen: boolean;
	onClose: () => void;
	messageID: string;
	title: string;
	content: string;
	isBusy: boolean;
	reasoningContents?: ReasoningContent[];
	showReasoningAtTop?: boolean;
	workflowActivity?: MessageWorkflowActivity;
	detailsContent?: ReactNode;
	onInspectWorkflow?: () => void;
}

function joinReasoningParts(reasoning: ReasoningContent[] | undefined, key: 'summary' | 'thinking'): string {
	const items = reasoning ?? [];
	const parts: string[] = [];

	for (const rc of items) {
		const arr = rc?.[key];
		if (Array.isArray(arr) && arr.length > 0) {
			parts.push(arr.join('\n'));
		}
	}

	return parts.join('\n\n').trim();
}

function displayTime(value: string | undefined): string | undefined {
	if (!value) {
		return undefined;
	}

	const date = new Date(value);
	return Number.isNaN(date.getTime()) ? undefined : date.toLocaleString();
}

function MessageDetailsModalContent({
	messageID,
	title,
	content,
	isBusy,
	reasoningContents,
	showReasoningAtTop = false,
	workflowActivity,
	detailsContent,
	onInspectWorkflow,
}: MessageDetailsModalProps) {
	const { requestClose } = useModalDialogController();

	const summaryText = joinReasoningParts(reasoningContents, 'summary');
	const finalThinkingText = joinReasoningParts(reasoningContents, 'thinking');
	const thinkingText = finalThinkingText.trimEnd();

	const hasSummary = summaryText.trim().length > 0;
	const hasThinking = thinkingText.trim().length > 0;
	const hasReasoningSection = showReasoningAtTop && (hasSummary || hasThinking);
	const hasDebugContent = content.trim().length > 0;

	return (
		<>
			<div className="modal-box bg-base-200 flex max-h-[80vh] max-w-[80vw] flex-col overflow-hidden rounded-2xl p-0">
				<ModalHeader
					title={
						<span className="flex items-center gap-2">
							<FiCode size={16} />
							<span>{title}</span>
						</span>
					}
					onClose={() => {
						requestClose();
					}}
				/>
				<div className="bg-base-100 min-h-0 flex-1 overflow-y-auto p-6">
					<div className="mt-2">
						{detailsContent}
						{workflowActivity ? (
							<section className="border-base-300 mb-4 rounded-2xl border p-4">
								<div className="mb-3 text-sm font-semibold">Workflow activity</div>
								<dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-xs">
									<dt className="text-base-content/60">Workflow</dt>
									<dd>{messageWorkflowActivityLabel(workflowActivity)}</dd>

									<dt className="text-base-content/60">Execution</dt>
									<dd className="wrap-break-word">{workflowActivity.executionID}</dd>

									{displayTime(workflowActivity.startedAt) ? (
										<>
											<dt className="text-base-content/60">Started</dt>
											<dd>{displayTime(workflowActivity.startedAt)}</dd>
										</>
									) : null}

									{displayTime(workflowActivity.completedAt) ? (
										<>
											<dt className="text-base-content/60">Completed</dt>
											<dd>{displayTime(workflowActivity.completedAt)}</dd>
										</>
									) : null}

									<dt className="text-base-content/60">Work</dt>
									<dd>
										{workflowActivity.completedWorkItems} completed · {workflowActivity.waitingWorkItems} waiting ·{' '}
										{workflowActivity.failedWorkItems} failed
									</dd>
								</dl>

								{workflowActivity.errorMessage || workflowActivity.outcomeMessage ? (
									<p className="text-warning mt-3 text-xs wrap-break-word">
										{workflowActivity.errorMessage ?? workflowActivity.outcomeMessage}
									</p>
								) : null}
								{onInspectWorkflow ? (
									<button
										type="button"
										className="btn btn-ghost btn-sm mt-3 rounded-xl"
										onClick={() => {
											requestClose();
											onInspectWorkflow();
										}}
									>
										Open run details
									</button>
								) : null}
							</section>
						) : null}

						{hasReasoningSection && (
							<div className="border-base-300 mb-4 rounded-2xl border p-4">
								<div className="mb-3 text-sm font-semibold">Thinking content</div>

								{hasSummary && (
									<div className={hasThinking ? 'mb-4' : ''}>
										<MessageContentCard
											messageID={`${messageID}:details:reasoning-summary`}
											content={summaryText}
											isBusy={false}
											align="items-start text-left"
											renderAsMarkdown={false}
										/>
									</div>
								)}

								{hasThinking && (
									<div>
										<MessageContentCard
											messageID={`${messageID}:details:reasoning-thinking`}
											content={thinkingText}
											isBusy={false}
											align="items-start text-left"
											renderAsMarkdown={false}
										/>
									</div>
								)}
							</div>
						)}

						{hasDebugContent ? (
							<MessageContentCard
								messageID={messageID}
								content={content}
								isBusy={isBusy}
								align="items-start text-left"
								renderAsMarkdown={true}
								defaultCodeBlockExpanded={false}
							/>
						) : !hasReasoningSection && !workflowActivity && !detailsContent && !isBusy ? (
							<div className="text-base-content/70 text-sm">No additional debug details available.</div>
						) : null}
					</div>
				</div>
				<ModalActions>
					<button
						type="button"
						className="btn bg-base-300 rounded-xl"
						onClick={() => {
							requestClose();
						}}
					>
						Close
					</button>
				</ModalActions>
			</div>

			<ModalBackdrop enabled={true} />
		</>
	);
}

export function MessageDetailsModal(props: MessageDetailsModalProps) {
	if (!props.isOpen) {
		return null;
	}

	return (
		<ModalDialog isOpen={props.isOpen} onClose={props.onClose}>
			<MessageDetailsModalContent {...props} />
		</ModalDialog>
	);
}
