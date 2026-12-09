import { useMemo, useState } from 'react';
import { FiAlertTriangle, FiCheck, FiClock, FiMessageSquare } from 'react-icons/fi';

import type { SessionOpaqueJSON } from '@/spec/session_base_core';
import type { SessionWait, SessionWaitResolution } from '@/spec/session_base_tool';
import type { WorkflowWait, WorkflowWaitResolution } from '@/spec/session_workflow';

import { ModalActions } from '@/components/modal/modal_actions';
import { ModalBackdrop } from '@/components/modal/modal_backdrop';
import { ModalDialog } from '@/components/modal/modal_dialog';
import { ModalHeader } from '@/components/modal/modal_header';

import { WorkflowSessionReviewOwner } from '@/chats/workflowsession/workflow_review_utils';

export interface WorkflowSessionReviewItem {
	key: string;
	owner: WorkflowSessionReviewOwner;
	title: string;
	summary?: SessionOpaqueJSON;
	inputSchema?: SessionOpaqueJSON;
	createdAt: string;
	executionID?: string;
	turnID?: string;
	waitID: string;
	baseWait?: SessionWait;
	workflowWait?: WorkflowWait;
}

function toDisplayText(value: unknown): string | undefined {
	if (value === undefined || value === null) {
		return undefined;
	}
	if (typeof value === 'string') {
		return value;
	}
	try {
		return JSON.stringify(value, null, 2);
	} catch {
		return 'Details are unavailable.';
	}
}

interface WorkflowSessionReviewModalProps {
	isOpen: boolean;
	items: WorkflowSessionReviewItem[];
	onClose: () => void;
	onResolve: (
		item: WorkflowSessionReviewItem,
		resolution: WorkflowWaitResolution | SessionWaitResolution,
		input?: SessionOpaqueJSON
	) => Promise<void>;
}

export function WorkflowSessionReviewModal({ isOpen, items, onClose, onResolve }: WorkflowSessionReviewModalProps) {
	const [selectedKey, setSelectedKey] = useState<string>();
	const [drafts, setDrafts] = useState<Record<string, string>>({});
	const [error, setError] = useState<string>();
	const [resolving, setResolving] = useState(false);

	const selected = useMemo(() => items.find(item => item.key === selectedKey) ?? items[0], [items, selectedKey]);

	if (!isOpen || !selected) {
		return null;
	}

	const resolutions =
		selected.owner === WorkflowSessionReviewOwner.Turn
			? (selected.baseWait?.allowedResolutions ?? [])
			: (selected.workflowWait?.request.allowedResolutions ?? []);

	const rawInput = drafts[selected.key] ?? '';
	const submit = (resolution: WorkflowWaitResolution | SessionWaitResolution) => {
		let input: SessionOpaqueJSON;
		if (rawInput.trim()) {
			try {
				input = JSON.parse(rawInput) as SessionOpaqueJSON;
			} catch {
				setError('Response input must contain valid JSON.');
				return;
			}
		}

		setResolving(true);
		setError(undefined);
		void onResolve(selected, resolution, input)
			.then(() => {
				setDrafts(current => ({
					...current,
					[selected.key]: rawInput,
				}));
			})
			.catch((cause: unknown) => {
				setError(cause instanceof Error ? cause.message : 'The request could not be resolved.');
			})
			.finally(() => {
				setResolving(false);
			});
	};

	return (
		<ModalDialog isOpen={true} onClose={onClose}>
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
					<nav className="border-base-300 max-h-48 overflow-y-auto border-b p-2 md:max-h-none md:border-r md:border-b-0">
						{items.map(item => (
							<button
								key={item.key}
								type="button"
								className={`flex w-full items-start gap-2 rounded-xl p-2 text-left text-xs ${
									item.key === selected.key ? 'bg-base-300' : 'hover:bg-base-100'
								}`}
								onClick={() => {
									setSelectedKey(item.key);
									setError(undefined);
								}}
							>
								<FiClock className="mt-0.5 shrink-0" size={13} />
								<span className="min-w-0">
									<span className="block truncate font-medium">{item.title}</span>
									<span className="text-base-content/60 block">
										{item.owner === WorkflowSessionReviewOwner.Turn ? 'Current response' : 'Workflow execution'}
									</span>
								</span>
							</button>
						))}
					</nav>

					<div className="min-h-0 space-y-4 overflow-y-auto p-4">
						<div className="flex flex-wrap items-center gap-2">
							<span className="badge badge-ghost">
								{selected.owner === WorkflowSessionReviewOwner.Turn ? 'Current response' : 'Workflow execution'}
							</span>
							<span className="text-sm font-semibold">{selected.title}</span>
						</div>

						{toDisplayText(selected.summary) ? (
							<pre className="bg-base-100 max-h-48 overflow-auto rounded-xl p-3 text-xs whitespace-pre-wrap">
								{toDisplayText(selected.summary)}
							</pre>
						) : null}

						{selected.inputSchema !== undefined ? (
							<label className="block">
								<span className="mb-2 block text-sm font-medium">Response input</span>
								<textarea
									className="textarea min-h-32 w-full rounded-xl font-mono text-xs"
									value={rawInput}
									onChange={event => {
										setDrafts(current => ({
											...current,
											[selected.key]: event.currentTarget.value,
										}));
										setError(undefined);
									}}
									placeholder={'{\n  "response": "value"\n}'}
									spellCheck={false}
									disabled={resolving}
								/>
							</label>
						) : null}

						{error ? (
							<div className="alert alert-error rounded-xl text-sm" role="alert">
								<FiAlertTriangle size={14} />
								<span>{error}</span>
							</div>
						) : null}
					</div>
				</div>

				<ModalActions>
					<button type="button" className="btn bg-base-300 rounded-xl" onClick={onClose} disabled={resolving}>
						Close
					</button>
					{resolutions.map(resolution => (
						<button
							key={resolution}
							type="button"
							className="btn btn-primary rounded-xl"
							disabled={resolving}
							onClick={() => {
								submit(resolution);
							}}
						>
							<FiCheck size={14} />
							{resolution}
						</button>
					))}
				</ModalActions>
			</div>
			<ModalBackdrop enabled={true} />
		</ModalDialog>
	);
}
