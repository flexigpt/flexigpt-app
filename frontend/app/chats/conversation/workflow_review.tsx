import { useEffect, useMemo, useRef, useState } from 'react';
import { FiAlertTriangle, FiClock, FiMessageSquare } from 'react-icons/fi';

import { getJSONObject } from '@/lib/jsonschema_utils';
import { redactInternalPresentationFields } from '@/lib/user_facing_presentation';

import { ModalActions } from '@/components/modal/modal_actions';
import { ModalBackdrop } from '@/components/modal/modal_backdrop';
import { ModalDialog } from '@/components/modal/modal_dialog';
import { ModalHeader } from '@/components/modal/modal_header';

import type { SessionOpaqueJSON } from '@/appsdk/sessions/base_core';
import type {
	WorkflowSessionReviewAction,
	WorkflowSessionReviewItem,
} from '@/chats/conversation/workflow_review_types';
import { SessionWaitKind, SessionWaitResolution, SessionWaitStatus } from '@/appsdk/sessions/base_tool';
import {
	WorkflowActionKind,
	WorkflowWaitKind,
	WorkflowWaitResolution,
	WorkflowWaitStatus,
} from '@/appsdk/sessions/workflow';
import { WorkflowReviewResponseFields } from '@/chats/conversation/workflow_review_response_fields';
import { WorkflowSessionReviewOwner } from '@/chats/conversation/workflow_review_types';
import { WorkflowValue } from '@/chats/conversation/workflow_value';
import {
	findWorkflowSessionCommandRetry,
	WorkflowSessionCommandRetryKind,
} from '@/chats/workflowsession/command_dispatch';
import { decodeWorkflowSessionOpaqueJSON } from '@/chats/workflowsession/opaque_json';

interface WorkflowSessionReviewModalProps {
	isOpen: boolean;
	items: WorkflowSessionReviewItem[];
	onClose: () => void;
	onResolve: (action: WorkflowSessionReviewAction) => Promise<void>;
	onRetryRetained?: (item: WorkflowSessionReviewItem) => Promise<void>;
	focusItemKey?: string;
}

function displayText(value: unknown): string | undefined {
	if (value === undefined) {
		return undefined;
	}
	const safe = redactInternalPresentationFields(value);
	if (typeof safe === 'string') {
		return safe;
	}
	try {
		return JSON.stringify(safe, null, 2);
	} catch {
		return 'Details are unavailable.';
	}
}

function resolutionLabel(value: SessionWaitResolution | WorkflowWaitResolution): string {
	switch (value) {
		case SessionWaitResolution.ApproveOnce:
			return 'Approve once';
		case SessionWaitResolution.ApproveAlways:
			return 'Approve always';
		case SessionWaitResolution.DenyOnce:
			return 'Deny once';
		case SessionWaitResolution.DenyAlways:
			return 'Deny always';
		case SessionWaitResolution.Continue:
			return 'Continue';
		case SessionWaitResolution.Cancel:
			return 'Cancel request';
		case WorkflowWaitResolution.Execute:
			return 'Execute step';
		case WorkflowWaitResolution.Respond:
			return 'Submit response';
		case WorkflowWaitResolution.Signal:
			return 'Send signal';
		default:
			return 'Resolve request';
	}
}

function deadlineLabel(value: string | undefined): string | undefined {
	if (!value) {
		return undefined;
	}
	const date = new Date(value);
	return Number.isNaN(date.getTime()) ? undefined : date.toLocaleString();
}

function requestKindLabel(value: SessionWaitKind | WorkflowWaitKind): string {
	switch (value) {
		case SessionWaitKind.Approval:
		case WorkflowWaitKind.Approval:
			return 'Permission approval';
		case SessionWaitKind.Authentication:
			return 'Authentication';
		case SessionWaitKind.Configuration:
			return 'Configuration repair';
		case SessionWaitKind.Recovery:
		case WorkflowWaitKind.Recovery:
			return 'Recovery';
		case SessionWaitKind.ManualToolExecution:
		case WorkflowWaitKind.Manual:
			return 'Manual action';
		case SessionWaitKind.ContinuationReview:
			return 'Continuation review';
		case SessionWaitKind.UserInput:
		case WorkflowWaitKind.Human:
			return 'Your response';
		case WorkflowWaitKind.Timer:
		case WorkflowWaitKind.Event:
		case WorkflowWaitKind.Channel:
		case WorkflowWaitKind.Child:
			return 'Informational dependency';
		default:
			return 'Response request';
	}
}

function sessionResolutionFromDescriptor(value: WorkflowWaitResolution): SessionWaitResolution | undefined {
	switch (value) {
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

function responseInputValue(raw: string): SessionOpaqueJSON {
	if (!raw.trim()) {
		return undefined;
	}

	try {
		return JSON.parse(raw);
	} catch {
		return raw;
	}
}

function groupedReviewItems(
	items: WorkflowSessionReviewItem[]
): Array<{ label: string; items: WorkflowSessionReviewItem[] }> {
	const groups = new Map<string, { label: string; items: WorkflowSessionReviewItem[] }>();

	for (const item of items) {
		const key =
			item.owner === WorkflowSessionReviewOwner.Turn ? `turn:${item.turnID}` : `execution:${item.executionID}`;
		const label =
			item.owner === WorkflowSessionReviewOwner.Turn
				? 'Current response'
				: item.workflowDisplayName
					? `Execution · ${item.workflowDisplayName}`
					: 'Workflow execution';
		const group = groups.get(key) ?? { label, items: [] };
		group.items.push(item);
		groups.set(key, group);
	}

	return [...groups.values()];
}

export function WorkflowSessionReviewModal({
	isOpen,
	items,
	onClose,
	onResolve,
	onRetryRetained,
	focusItemKey,
}: WorkflowSessionReviewModalProps) {
	const [selectedKey, setSelectedKey] = useState<string>();
	const [drafts, setDrafts] = useState<Record<string, string>>({});
	const [errors, setErrors] = useState<Record<string, string>>({});
	const [focusRequests, setFocusRequests] = useState<Record<string, number>>({});
	const [acceptedKeys, setAcceptedKeys] = useState<ReadonlySet<string>>(() => new Set());
	const [resolvingKey, setResolvingKey] = useState<string>();
	const inFlightRef = useRef(new Set<string>());
	const groups = useMemo(() => groupedReviewItems(items), [items]);

	useEffect(() => {
		if (!isOpen || !focusItemKey || !items.some(item => item.key === focusItemKey)) {
			return;
		}

		// oxlint-disable-next-line react/set-state-in-effect react-you-might-not-need-an-effect/no-derived-state
		setSelectedKey(current => (current === focusItemKey ? current : focusItemKey));
	}, [focusItemKey, isOpen, items]);

	const selected = useMemo(() => items.find(item => item.key === selectedKey) ?? items[0], [items, selectedKey]);

	if (!isOpen || !selected) {
		return null;
	}

	const rawInput = drafts[selected.key] ?? '';
	const isTurn = selected.owner === WorkflowSessionReviewOwner.Turn;
	const authoritativeResolving = isTurn
		? selected.baseWait.status === SessionWaitStatus.Resolving
		: selected.workflowWait.status === WorkflowWaitStatus.Resolving;
	const resolving = authoritativeResolving || acceptedKeys.has(selected.key) || resolvingKey === selected.key;
	const deadline = deadlineLabel(isTurn ? selected.baseWait.expiresAt : selected.workflowWait.request.deadline);
	const summary = displayText(selected.summary);
	const hasRetainedCommand =
		findWorkflowSessionCommandRetry({
			kind:
				selected.owner === WorkflowSessionReviewOwner.Turn
					? WorkflowSessionCommandRetryKind.ResolveTurnWait
					: WorkflowSessionCommandRetryKind.ResolveWorkflowWait,
			sessionID: selected.sessionID,
			subjectKey:
				selected.owner === WorkflowSessionReviewOwner.Turn
					? `turn:${selected.turnID}:wait:${selected.waitID}`
					: `execution:${selected.executionID}:wait:${selected.waitID}`,
		}) !== undefined;

	const retryRetained = () => {
		if (!onRetryRetained || resolving || inFlightRef.current.has(selected.key)) {
			return;
		}

		inFlightRef.current.add(selected.key);
		setResolvingKey(selected.key);

		void onRetryRetained(selected)
			.then(() => {
				setAcceptedKeys(current => new Set([...current, selected.key]));
			})
			.catch((error: unknown) => {
				setErrors(current => ({
					...current,
					[selected.key]: error instanceof Error ? error.message : 'The submitted response could not be retried.',
				}));
			})
			.finally(() => {
				inFlightRef.current.delete(selected.key);
				setResolvingKey(current => (current === selected.key ? undefined : current));
			});
	};

	const submit = (action: WorkflowSessionReviewAction) => {
		if (resolving || inFlightRef.current.has(action.item.key)) {
			return;
		}

		const input = responseInputValue(rawInput);

		const request: WorkflowSessionReviewAction =
			input === undefined
				? action
				: {
						...action,
						input,
					};
		inFlightRef.current.add(action.item.key);
		setResolvingKey(action.item.key);
		setErrors(current => ({ ...current, [action.item.key]: '' }));

		void onResolve(request)
			.then(() => {
				setAcceptedKeys(current => new Set([...current, action.item.key]));
			})
			.catch((error: unknown) => {
				setErrors(current => ({
					...current,
					[action.item.key]: error instanceof Error ? error.message : 'The request could not be resolved.',
				}));
				setFocusRequests(current => ({
					...current,
					[action.item.key]: (current[action.item.key] ?? 0) + 1,
				}));
			})
			.finally(() => {
				inFlightRef.current.delete(action.item.key);
				setResolvingKey(current => (current === action.item.key ? undefined : current));
			});
	};

	const actionDescriptor = selected.actions?.find(action => action.kind === WorkflowActionKind.ResolveWait);
	const turnResolutions =
		selected.owner === WorkflowSessionReviewOwner.Turn
			? actionDescriptor?.allowedResolutions?.length
				? actionDescriptor.allowedResolutions.flatMap(resolution => {
						const mapped = sessionResolutionFromDescriptor(resolution);
						return mapped ? [mapped] : [];
					})
				: (selected.baseWait.allowedResolutions ?? [])
			: [];
	const workflowResolutions =
		selected.owner === WorkflowSessionReviewOwner.Workflow ? (actionDescriptor?.allowedResolutions ?? []) : [];
	const actionButtons =
		selected.owner === WorkflowSessionReviewOwner.Turn
			? turnResolutions.map(resolution => {
					const item = selected;
					return (
						<button
							key={resolution}
							type="button"
							className={`btn rounded-xl ${resolution === SessionWaitResolution.Cancel ? 'btn-error' : 'btn-primary'}`}
							disabled={resolving || actionDescriptor?.available === false}
							onClick={() => {
								submit({
									owner: WorkflowSessionReviewOwner.Turn,
									item,
									resolution,
								});
							}}
						>
							{resolutionLabel(resolution)}
						</button>
					);
				})
			: workflowResolutions.map(resolution => {
					const item = selected;
					return (
						<button
							key={resolution}
							type="button"
							className={`btn rounded-xl ${resolution === WorkflowWaitResolution.Cancel ? 'btn-error' : 'btn-primary'}`}
							disabled={resolving || actionDescriptor?.available === false}
							onClick={() => {
								submit({
									owner: WorkflowSessionReviewOwner.Workflow,
									item,
									resolution,
								});
							}}
						>
							{resolutionLabel(resolution)}
						</button>
					);
				});

	return (
		<ModalDialog isOpen onClose={onClose}>
			<div className="modal-box bg-base-200 flex max-h-[85vh] max-w-4xl flex-col overflow-hidden rounded-2xl p-0">
				<ModalHeader
					title={
						<span className="flex items-center gap-2">
							<FiMessageSquare size={16} />
							<span>Review requests</span>
							<span className="badge badge-ghost">{items.length}</span>
						</span>
					}
					onClose={onClose}
				/>

				<div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden md:grid-cols-[14rem_1fr]">
					<nav
						className="border-base-300 max-h-48 overflow-y-auto border-b p-2 md:max-h-none md:border-r md:border-b-0"
						aria-label="Pending requests"
					>
						{groups.map(group => (
							<section key={group.label} className="mb-3 last:mb-0">
								<h3 className="text-base-content/60 px-2 pb-1 text-[11px] font-semibold">{group.label}</h3>
								{group.items.map(item => (
									<button
										key={item.key}
										type="button"
										aria-pressed={item.key === selected.key}
										className={`flex w-full items-start gap-2 rounded-xl p-2 text-left text-xs ${
											item.key === selected.key ? 'bg-base-300' : 'hover:bg-base-100'
										}`}
										onClick={() => {
											setSelectedKey(item.key);
										}}
									>
										<FiClock className="mt-0.5 shrink-0" size={13} />
										<span className="min-w-0">
											<span className="block truncate font-medium">{item.title}</span>
											<span className="text-base-content/60 block">{item.participantDisplayName || group.label}</span>
										</span>
									</button>
								))}
							</section>
						))}
					</nav>

					<div className="min-h-0 space-y-4 overflow-y-auto p-4">
						<div>
							<h2 className="text-sm font-semibold">{selected.title}</h2>
							<p className="text-base-content/60 mt-1 text-xs">{requestKindLabel(selected.requestKind)}</p>
						</div>

						<dl className="grid gap-x-4 gap-y-2 text-xs sm:grid-cols-2">
							<dt className="text-base-content/60">Workflow</dt>
							<dd>{selected.workflowDisplayName || 'Current Workflow'}</dd>
							<dt className="text-base-content/60">Participant or step</dt>
							<dd>{selected.participantDisplayName || 'Current response'}</dd>
							<dt className="text-base-content/60">Authority</dt>
							<dd>Local application action</dd>
							{selected.assigneeUsers?.length || selected.assigneeRoles?.length ? (
								<>
									<dt className="text-base-content/60">Assignment</dt>
									<dd>{[...(selected.assigneeUsers ?? []), ...(selected.assigneeRoles ?? [])].join(', ')}</dd>
								</>
							) : null}
						</dl>

						{deadline ? <p className="text-xs">Deadline: {deadline}</p> : null}

						{summary !== undefined ? (
							<pre className="bg-base-100 max-h-48 overflow-auto rounded-xl p-3 text-xs whitespace-pre-wrap">
								{summary}
							</pre>
						) : null}

						{selected.inputSchema !== undefined && selected.inputSchema !== false ? (
							<section className="space-y-3">
								<fieldset disabled={resolving} className="space-y-3 border-0 p-0">
									<WorkflowReviewResponseFields
										schema={selected.inputSchema}
										rawValue={rawInput}
										focusRequest={focusRequests[selected.key] ?? 0}
										onRawValueChange={value => {
											setDrafts(current => ({ ...current, [selected.key]: value }));
											setErrors(current => ({ ...current, [selected.key]: '' }));
										}}
									/>
									<details
										open={!getJSONObject(decodeWorkflowSessionOpaqueJSON(selected.inputSchema))}
										className="border-base-content/10 rounded-xl border p-3"
									>
										<summary className="cursor-pointer text-xs font-medium">Advanced input: JSON and schema</summary>
										<div className="mt-3 space-y-3">
											<WorkflowValue
												value={redactInternalPresentationFields(selected.inputSchema)}
												label="Response schema"
											/>
											<textarea
												className="textarea min-h-32 w-full rounded-xl font-mono text-xs"
												value={rawInput}
												onChange={event => {
													const value = event.currentTarget.value;
													setDrafts(current => ({ ...current, [selected.key]: value }));
													setErrors(current => ({ ...current, [selected.key]: '' }));
												}}
												spellCheck={false}
												disabled={resolving}
											/>
										</div>
									</details>
									<span className="text-base-content/60 mt-1 block text-xs">
										The response is checked when you submit it.
									</span>
								</fieldset>
							</section>
						) : null}

						{actionDescriptor?.consequence ? (
							<p className="text-base-content/70 text-xs">{actionDescriptor.consequence}</p>
						) : null}

						{actionDescriptor && !actionDescriptor.available ? (
							<p className="text-warning text-xs">
								{actionDescriptor.disabledReason || 'This request is not currently available.'}
							</p>
						) : null}

						{resolving ? (
							<output className="text-info block text-sm" aria-live="polite">
								Saving your response.
							</output>
						) : actionButtons.length === 0 ? (
							<p className="text-base-content/70 text-sm">
								This request is informational. Its dependency is managed by the runtime.
							</p>
						) : null}

						<p className="text-base-content/60 text-xs">
							Permission approval does not change automatic or manual execution settings. Closing this view preserves
							the response draft.
						</p>

						{errors[selected.key] ? (
							<div className="alert alert-error rounded-xl text-sm" role="alert">
								<FiAlertTriangle size={14} />
								<span>{errors[selected.key]}</span>
							</div>
						) : null}
					</div>
				</div>

				<ModalActions>
					{hasRetainedCommand && onRetryRetained ? (
						<button type="button" className="btn btn-neutral rounded-xl" disabled={resolving} onClick={retryRetained}>
							Retry submitted response
						</button>
					) : null}
					<button type="button" className="btn bg-base-300 rounded-xl" onClick={onClose}>
						Close
					</button>
					{actionButtons}
				</ModalActions>
			</div>
			<ModalBackdrop enabled />
		</ModalDialog>
	);
}
