import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { FiCode } from 'react-icons/fi';

import type { ReasoningContent } from '@/appsdk/models/spec/inference';
import type {
	OperationResolutionSummary,
	ResolutionItem,
	SessionModelOperationFacts,
} from '@/appsdk/sessions/spec/base';
import { MessageContentCard } from '@/appsdk/app/components/markdown/markdown_content_card';
import { ModalActions } from '@/appsdk/app/components/modal/modal_actions';
import { ModalBackdrop } from '@/appsdk/app/components/modal/modal_backdrop';
import { ModalDialog } from '@/appsdk/app/components/modal/modal_dialog';
import { ModalHeader } from '@/appsdk/app/components/modal/modal_header';
import { useModalDialogController } from '@/appsdk/app/components/modal/use_dialog_controller';

import type { MessageWorkflowActivity } from '@/chats/messages/message_workflow_activity';
import { MessageAttachmentsBar } from '@/chats/messages/message_attachments_bar';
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
	operationFacts?: SessionModelOperationFacts;
	loadOperationFacts?: () => Promise<SessionModelOperationFacts | undefined>;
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

function humanizeOperationValue(value: string): string {
	return value
		.replaceAll(/([a-z0-9])([A-Z])/g, '$1 $2')
		.replaceAll(/[-_]/g, ' ')
		.replaceAll(/\b\w/g, character => character.toUpperCase());
}

function operationModelLabel(facts: SessionModelOperationFacts): string | undefined {
	const model = facts.runtimeModel?.modelName?.trim();
	const provider = facts.runtimeModel?.providerName?.trim();

	if (model && provider) {
		return `${model} (${provider})`;
	}
	if (model || provider) {
		return model || provider;
	}

	return facts.resolution.model?.used?.displayName?.trim();
}

function operationDuration(facts: SessionModelOperationFacts): string | undefined {
	const startedAt = facts.startedAt ? Date.parse(facts.startedAt) : Number.NaN;
	const finishedAt = facts.finishedAt ? Date.parse(facts.finishedAt) : Number.NaN;

	if (!Number.isFinite(startedAt) || !Number.isFinite(finishedAt)) {
		return undefined;
	}

	const totalSeconds = Math.max(0, Math.floor((finishedAt - startedAt) / 1_000));
	const minutes = Math.floor(totalSeconds / 60);
	const seconds = totalSeconds % 60;
	return minutes > 0 ? `${minutes}m ${seconds}s` : `${seconds}s`;
}

function resolutionItemLabel(item: ResolutionItem): string {
	return item.used?.displayName?.trim() || item.selected?.artifactID?.trim() || item.reason?.trim() || item.key;
}

function RecordedResolutionDetails({ resolution }: { resolution: OperationResolutionSummary }) {
	const groups: Array<{ label: string; items: ResolutionItem[] }> = [
		{ label: 'Model', items: resolution.model ? [resolution.model] : [] },
		{ label: 'Agent', items: resolution.agent ? [resolution.agent] : [] },
		{ label: 'Workspace', items: resolution.workspace ? [resolution.workspace] : [] },
		{ label: 'Instructions', items: resolution.instructions ?? [] },
		{ label: 'Tools', items: resolution.tools ?? [] },
		{ label: 'Skills', items: resolution.skills ?? [] },
		{ label: 'MCP', items: resolution.mcp ?? [] },
		{ label: 'Attachments', items: resolution.attachments ?? [] },
	].filter(group => group.items.length > 0);

	if (groups.length === 0) {
		return null;
	}

	return (
		<details className="border-base-content/10 rounded-xl border p-3">
			<summary className="cursor-pointer text-xs font-medium">Recorded resolution</summary>
			<div className="mt-3 space-y-3">
				{groups.map(group => (
					<section key={group.label}>
						<h3 className="text-base-content/70 text-[11px] font-semibold uppercase">{group.label}</h3>
						<div className="mt-1 space-y-1">
							{group.items.map((item, index) => (
								<div
									key={`${group.label}:${item.key}:${index}`}
									className="bg-base-100 flex min-w-0 flex-wrap items-center gap-1 rounded-lg px-2 py-1 text-xs"
								>
									<span className="min-w-0 grow truncate">{resolutionItemLabel(item)}</span>
									<span className="badge badge-ghost badge-xs">{humanizeOperationValue(item.state)}</span>
									<span className="badge badge-ghost badge-xs">{humanizeOperationValue(item.owner)}</span>
									{item.skill?.enabled ? <span className="badge badge-info badge-xs">Enabled</span> : null}
									{item.skill?.active ? <span className="badge badge-success badge-xs">Active</span> : null}
									{item.workspaceContext ? (
										<span className="badge badge-ghost badge-xs">
											{humanizeOperationValue(item.workspaceContext.outcome)}
										</span>
									) : null}
									{item.reason ? (
										<p className="text-base-content/60 w-full text-[11px] wrap-break-word">{item.reason}</p>
									) : null}
								</div>
							))}
						</div>
					</section>
				))}
			</div>
		</details>
	);
}

interface OperationFactsLoadResult {
	messageID: string;
	loadFacts: () => Promise<SessionModelOperationFacts | undefined>;
	facts?: SessionModelOperationFacts;
	error?: string;
}

function RecordedOperationFactsLoader({
	messageID,
	loadFacts,
}: {
	messageID: string;
	loadFacts: () => Promise<SessionModelOperationFacts | undefined>;
}) {
	const [result, setResult] = useState<OperationFactsLoadResult>();
	const current = result?.messageID === messageID && result.loadFacts === loadFacts ? result : undefined;

	useEffect(() => {
		let active = true;
		let facts: SessionModelOperationFacts | undefined = undefined;
		void (async () => {
			try {
				facts = await loadFacts();
				if (!active) {
					return;
				}
				setResult({
					messageID,
					loadFacts,
					facts,
					...(facts
						? {}
						: {
								error: 'Recorded operation details are unavailable. The response may have been replaced or deleted.',
							}),
				});
			} catch (cause) {
				if (!active) {
					return;
				}
				setResult({
					messageID,
					loadFacts,
					error: cause instanceof Error ? cause.message : 'Recorded operation details could not be loaded.',
				});
			}
		})();

		return () => {
			active = false;
		};
	}, [loadFacts, messageID]);

	if (current?.facts) {
		return <RecordedOperationFactsDetails facts={current.facts} />;
	}

	return (
		<section className="border-base-300 mb-4 rounded-2xl border p-4">
			<div className="mb-2 text-sm font-semibold">Recorded operation details</div>
			{current ? (
				<p className="text-warning text-xs">{current.error ?? 'Recorded operation details could not be loaded.'}</p>
			) : (
				<output className="text-base-content/70 text-xs" aria-live="polite">
					Loading recorded operation details...
				</output>
			)}
		</section>
	);
}

function RecordedOperationFactsSection({
	messageID,
	facts,
	loadFacts,
}: {
	messageID: string;
	facts?: SessionModelOperationFacts;
	loadFacts?: () => Promise<SessionModelOperationFacts | undefined>;
}) {
	if (facts) {
		return <RecordedOperationFactsDetails facts={facts} />;
	}
	if (!loadFacts) {
		return null;
	}

	return <RecordedOperationFactsLoader key={messageID} messageID={messageID} loadFacts={loadFacts} />;
}

function RecordedOperationFactsDetails({ facts: current }: { facts: SessionModelOperationFacts }) {
	const model = operationModelLabel(current);
	const duration = operationDuration(current);
	const usage = current.usage;

	return (
		<section className="border-base-300 mb-4 space-y-3 rounded-2xl border p-4">
			<div className="text-sm font-semibold">Recorded operation details</div>
			<dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-xs">
				<dt className="text-base-content/60">Operation</dt>
				<dd className="wrap-break-word">{current.operationID}</dd>
				<dt className="text-base-content/60">State</dt>
				<dd>{humanizeOperationValue(current.state)}</dd>
				<dt className="text-base-content/60">Preparation</dt>
				<dd>{humanizeOperationValue(current.preparationState)}</dd>
				<dt className="text-base-content/60">Usable response</dt>
				<dd>{current.usable ? 'Yes' : 'No'}</dd>
				{model ? (
					<>
						<dt className="text-base-content/60">Model</dt>
						<dd>{model}</dd>
					</>
				) : null}
				{displayTime(current.startedAt) ? (
					<>
						<dt className="text-base-content/60">Started</dt>
						<dd>{displayTime(current.startedAt)}</dd>
					</>
				) : null}
				{displayTime(current.finishedAt) ? (
					<>
						<dt className="text-base-content/60">Finished</dt>
						<dd>{displayTime(current.finishedAt)}</dd>
					</>
				) : null}
				{duration ? (
					<>
						<dt className="text-base-content/60">Duration</dt>
						<dd>{duration}</dd>
					</>
				) : null}
				{usage ? (
					<>
						<dt className="text-base-content/60">Token usage</dt>
						<dd>
							{usage.inputTokensTotal.toLocaleString()} input · {usage.outputTokens.toLocaleString()} output
							{usage.reasoningTokens > 0 ? ` · ${usage.reasoningTokens.toLocaleString()} reasoning` : ''}
						</dd>
					</>
				) : null}
				{current.effectiveSkills?.length ? (
					<>
						<dt className="text-base-content/60">Effective Skills</dt>
						<dd>{current.effectiveSkills.length}</dd>
					</>
				) : null}
				{current.activeSkills?.length ? (
					<>
						<dt className="text-base-content/60">Active Skills</dt>
						<dd>{current.activeSkills.length}</dd>
					</>
				) : null}
			</dl>

			{current.error ? <p className="text-error text-xs">{current.error.message}</p> : null}

			<MessageAttachmentsBar isUser operationResolution={current.resolution} />

			<RecordedResolutionDetails resolution={current.resolution} />

			{current.toolChoices?.length ? (
				<details className="border-base-content/10 rounded-xl border p-3">
					<summary className="cursor-pointer text-xs font-medium">
						Accepted Tool choices ({current.toolChoices.length})
					</summary>
					<div className="mt-3 space-y-2">
						{current.toolChoices.map((choice, index) => (
							<div
								key={`${choice.choiceID ?? choice.name}:${index}`}
								className="bg-base-100 flex flex-wrap items-center gap-2 rounded-xl px-2 py-1 text-xs"
							>
								<span className="min-w-0 grow truncate">{choice.displayName || choice.name}</span>
								{choice.providerManaged ? <span className="badge badge-ghost badge-xs">Provider</span> : null}
								{choice.automatic ? <span className="badge badge-info badge-xs">Automatic</span> : null}
								{choice.required ? <span className="badge badge-warning badge-xs">Required</span> : null}
							</div>
						))}
					</div>
				</details>
			) : null}
		</section>
	);
}

function MessageDetailsModalContent({
	messageID,
	title,
	content,
	isBusy,
	reasoningContents,
	showReasoningAtTop = false,
	workflowActivity,
	operationFacts,
	loadOperationFacts,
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
	const hasOperationDetails = operationFacts !== undefined || loadOperationFacts !== undefined;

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
						{hasOperationDetails ? (
							<RecordedOperationFactsSection
								messageID={messageID}
								facts={operationFacts}
								loadFacts={loadOperationFacts}
							/>
						) : null}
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
						) : !hasReasoningSection && !workflowActivity && !hasOperationDetails && !detailsContent && !isBusy ? (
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
