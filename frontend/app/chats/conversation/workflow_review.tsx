import { useMemo, useRef, useState } from 'react';
import { LuTriangleAlert } from 'react-icons/lu';

import { ModalActions } from '@/appsdk/app/components/modal/modal_actions';
import { ModalBackdrop } from '@/appsdk/app/components/modal/modal_backdrop';
import { ModalDialog } from '@/appsdk/app/components/modal/modal_dialog';
import { ModalHeader } from '@/appsdk/app/components/modal/modal_header';

import { SessionWaitResolution, SessionWaitStatus } from '@/appsdk/sessions/spec/base_tool';
import { WorkflowActionKind, WorkflowWaitResolution, WorkflowWaitStatus } from '@/appsdk/sessions/spec/workflow';

import type {
	WorkflowSessionReviewAction,
	WorkflowSessionReviewItem,
} from '@/chats/conversation/workflow_review_types';
import { WorkflowReviewResponseFields } from '@/chats/conversation/workflow_review_response_fields';
import { WorkflowSessionReviewOwner } from '@/chats/conversation/workflow_review_types';
import { workflowReviewAllowedResolutions } from '@/chats/conversation/workflow_review_utils';
import { WorkflowValue } from '@/chats/conversation/workflow_value';
import { redactInternalPresentationFields } from '@/chats/lib/user_facing_presentation';
import { isChatActionTransition } from '@/chats/workflowsession/workflow_commands';

interface WorkflowSessionReviewModalProps {
	isOpen: boolean;
	items: WorkflowSessionReviewItem[];
	onClose: () => void;
	onResolve: (action: WorkflowSessionReviewAction) => Promise<void>;
	focusItemKey?: string;
}

const sessionWaitResolutionValues = new Set<string>(Object.values(SessionWaitResolution));
const workflowWaitResolutionValues = new Set<string>(Object.values(WorkflowWaitResolution));

function sessionWaitResolutionFromValue(value: string): SessionWaitResolution | undefined {
	return sessionWaitResolutionValues.has(value) ? (value as SessionWaitResolution) : undefined;
}

function workflowWaitResolutionFromValue(value: string): WorkflowWaitResolution | undefined {
	return workflowWaitResolutionValues.has(value) ? (value as WorkflowWaitResolution) : undefined;
}

function resolutionLabel(value: string): string {
	switch (value) {
		case 'approveOnce':
			return 'Approve once';
		case 'approveAlways':
			return 'Approve always';
		case 'denyOnce':
			return 'Deny once';
		case 'denyAlways':
			return 'Deny always';
		case 'continue':
			return 'Continue';
		case 'cancel':
			return 'Cancel request';
		case 'execute':
			return 'Execute step';
		case 'respond':
			return 'Submit response';
		case 'signal':
			return 'Send signal';
		default:
			return 'Resolve request';
	}
}

function responseInput(raw: string): unknown {
	if (!raw.trim()) {
		return undefined;
	}
	try {
		return JSON.parse(raw);
	} catch {
		return raw;
	}
}

export function WorkflowSessionReviewModal(props: WorkflowSessionReviewModalProps) {
	if (!props.isOpen) {
		return null;
	}

	// focusItemKey is a one-time navigation request. A new key intentionally
	// remounts local selection state. Ordinary user selection remains local.
	return <WorkflowSessionReviewModalContent key={props.focusItemKey ?? '__initial-review-item__'} {...props} />;
}

function WorkflowSessionReviewModalContent({
	items,
	onClose,
	onResolve,
	focusItemKey,
}: WorkflowSessionReviewModalProps) {
	const [selectedKey, setSelectedKey] = useState<string | undefined>(focusItemKey);
	const [drafts, setDrafts] = useState<Record<string, string>>({});
	const [errors, setErrors] = useState<Record<string, string>>({});
	const [accepted, setAccepted] = useState<ReadonlySet<string>>(() => new Set());
	const [resolvingKey, setResolvingKey] = useState<string>();
	const inFlight = useRef(new Set<string>());

	const selected = useMemo(() => items.find(item => item.key === selectedKey) ?? items[0], [items, selectedKey]);

	if (!selected) {
		return null;
	}

	const descriptor = selected.actions?.find(action => action.kind === WorkflowActionKind.ResolveWait);
	const authoritativeResolving =
		selected.owner === WorkflowSessionReviewOwner.Response
			? selected.baseWait.status === SessionWaitStatus.Resolving
			: selected.workflowWait.status === WorkflowWaitStatus.Resolving;
	const resolving = authoritativeResolving || accepted.has(selected.key) || resolvingKey === selected.key;
	const raw = drafts[selected.key] ?? '';
	const declared = workflowReviewAllowedResolutions(selected);
	const resolutions = declared.filter(value =>
		selected.owner === WorkflowSessionReviewOwner.Response
			? sessionWaitResolutionValues.has(value)
			: workflowWaitResolutionValues.has(value)
	);
	const deadline =
		selected.owner === WorkflowSessionReviewOwner.Response
			? selected.baseWait.expiresAt
			: selected.workflowWait.deadline;

	const submit = async (value: string) => {
		if (resolving || inFlight.current.has(selected.key)) {
			return;
		}
		const input = responseInput(raw);
		let action: WorkflowSessionReviewAction;

		if (selected.owner === WorkflowSessionReviewOwner.Response) {
			const resolution = sessionWaitResolutionFromValue(value);
			if (!resolution) {
				return;
			}
			action = { owner: WorkflowSessionReviewOwner.Response, item: selected, resolution, input };
		} else {
			const resolution = workflowWaitResolutionFromValue(value);
			if (!resolution) {
				return;
			}
			action = { owner: WorkflowSessionReviewOwner.Workflow, item: selected, resolution, input };
		}

		inFlight.current.add(selected.key);
		setResolvingKey(selected.key);
		setErrors(previous => ({ ...previous, [selected.key]: '' }));
		try {
			await onResolve(action);
			setAccepted(previous => new Set([...previous, selected.key]));
		} catch (error) {
			if (isChatActionTransition(error)) {
				onClose();
				return;
			}
			setErrors(previous => ({
				...previous,
				[selected.key]: 'The choice could not be saved.',
			}));
		} finally {
			inFlight.current.delete(selected.key);
			setResolvingKey(current => (current === selected.key ? undefined : current));
		}
	};

	return (
		<ModalDialog isOpen onClose={onClose}>
			<div className="modal-box bg-base-200 flex max-h-[85vh] max-w-4xl flex-col overflow-hidden rounded-2xl p-0">
				<ModalHeader title={`Review requests (${items.length})`} onClose={onClose} />
				<div className="grid min-h-0 flex-1 overflow-hidden md:grid-cols-[14rem_1fr]">
					<nav
						className="border-base-300 max-h-48 overflow-y-auto border-b p-2 md:max-h-none md:border-r md:border-b-0"
						aria-label="Pending requests"
					>
						{items.map(item => (
							<button
								key={item.key}
								type="button"
								className={`mb-1 block w-full rounded-xl p-2 text-left text-xs ${
									item.key === selected.key ? 'bg-base-300' : 'hover:bg-base-100'
								}`}
								aria-pressed={item.key === selected.key}
								onClick={() => {
									setSelectedKey(item.key);
								}}
							>
								<span className="block font-medium">{item.title}</span>
								<span className="text-base-content/60">
									{item.participantDisplayName || item.workflowDisplayName || 'Response'}
								</span>
							</button>
						))}
					</nav>
					<div className="min-h-0 space-y-4 overflow-y-auto p-4">
						<h2 className="text-sm font-semibold">{selected.title}</h2>
						<dl className="grid grid-cols-2 gap-2 text-xs">
							<dt>Workflow</dt>
							<dd>{selected.workflowDisplayName || 'Current Workflow'}</dd>
							<dt>Participant or step</dt>
							<dd>{selected.participantDisplayName || 'Response'}</dd>
							{deadline ? (
								<>
									<dt>Deadline</dt>
									<dd>{new Date(deadline).toLocaleString()}</dd>
								</>
							) : null}
							{selected.assigneeUsers?.length || selected.assigneeRoles?.length ? (
								<>
									<dt>Assignment</dt>
									<dd>{[...(selected.assigneeUsers ?? []), ...(selected.assigneeRoles ?? [])].join(', ')}</dd>
								</>
							) : null}
						</dl>

						{selected.summary !== undefined ? (
							<WorkflowValue value={redactInternalPresentationFields(selected.summary)} label="Request" />
						) : null}

						{selected.inputSchema !== undefined && selected.inputSchema !== false ? (
							<fieldset disabled={resolving} className="space-y-3 border-0 p-0">
								<WorkflowReviewResponseFields
									key={selected.key}
									schema={selected.inputSchema}
									rawValue={raw}
									focusRequest={errors[selected.key] ? 1 : 0}
									onRawValueChange={value => {
										setDrafts(previous => ({ ...previous, [selected.key]: value }));
									}}
								/>
								<details className="border-base-content/10 rounded-xl border p-3">
									<summary className="cursor-pointer text-xs">Advanced JSON input and schema</summary>
									<div className="mt-3 space-y-3">
										<WorkflowValue
											value={redactInternalPresentationFields(selected.inputSchema)}
											label="Response schema"
										/>
										<textarea
											className="textarea min-h-32 w-full rounded-xl font-mono text-xs"
											value={raw}
											onChange={event => {
												setDrafts(previous => ({ ...previous, [selected.key]: event.currentTarget.value }));
											}}
											spellCheck={false}
										/>
									</div>
								</details>
							</fieldset>
						) : null}

						{resolving ? (
							<output className="text-info text-sm" aria-live="polite">
								Saving choice…
							</output>
						) : resolutions.length === 0 ? (
							<p className="text-base-content/60 text-sm">
								No resolution is currently offered. Check the Tool actions or connection status.
							</p>
						) : null}
						<p className="text-base-content/60 text-xs">
							Approval does not change automatic execution preferences. Closing this view preserves the draft.
						</p>
						{errors[selected.key] ? (
							<div className="alert alert-error rounded-xl text-sm" role="alert">
								<LuTriangleAlert size={14} />
								<span>{errors[selected.key]}</span>
							</div>
						) : null}
					</div>
				</div>
				<ModalActions>
					<button type="button" className="btn bg-base-300 rounded-xl" onClick={onClose}>
						Close
					</button>
					{resolutions.map(resolution => (
						<button
							key={resolution}
							type="button"
							className={`btn rounded-xl ${resolution === 'cancel' ? 'btn-error' : 'btn-primary'}`}
							disabled={resolving || descriptor?.available === false}
							onClick={() => {
								void submit(resolution);
							}}
						>
							{resolutionLabel(resolution)}
						</button>
					))}
				</ModalActions>
			</div>
			<ModalBackdrop enabled />
		</ModalDialog>
	);
}
