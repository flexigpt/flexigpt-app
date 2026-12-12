import { useEffect, useMemo, useState } from 'react';
import { FiAlertTriangle, FiGitBranch } from 'react-icons/fi';

import type { SessionID } from '@/spec/session/base_core';
import type { WorkflowPreparationSummary } from '@/spec/session/workflow_base';
import { WorkflowDestinationOverrideState } from '@/spec/session/workflow_base';

import { workflowSessionManagementAPI } from '@/apis/baseapi';

import { ModalActions } from '@/components/modal/modal_actions';
import { ModalBackdrop } from '@/components/modal/modal_backdrop';
import { ModalDialog } from '@/components/modal/modal_dialog';
import { ModalHeader } from '@/components/modal/modal_header';

import type { WorkflowSessionDraft } from '@/chats/workflowsession/workflowsession_draft';
import {
	workflowDestinationKey,
	workflowDestinationOverrideFor,
} from '@/chats/workflowsession/workflow_destination_overrides';
import { humanizeWorkflowState } from '@/chats/workflowsession/workflowsession_presentation';

interface WorkflowDestinationSummaryModalProps {
	isOpen: boolean;
	sessionID?: SessionID;
	draft: WorkflowSessionDraft;
	onClose: () => void;
}

function destinationConfigurationSummary(
	override: ReturnType<typeof workflowDestinationOverrideFor>
): string | undefined {
	if (!override) {
		return undefined;
	}

	if (override.state === WorkflowDestinationOverrideState.Clear) {
		return 'An explicit clear is recorded for this destination.';
	}

	const parts = [
		override.target ? 'Target selection' : undefined,
		override.configuration ? 'Invocation settings' : undefined,
		override.direct ? 'Direct operation settings' : undefined,
	].filter((value): value is string => value !== undefined);

	return parts.length > 0 ? `Recorded override: ${parts.join(' · ')}.` : 'A destination override is recorded.';
}

export function WorkflowDestinationSummaryModal({
	isOpen,
	sessionID,
	draft,
	onClose,
}: WorkflowDestinationSummaryModalProps) {
	const [summary, setSummary] = useState<WorkflowPreparationSummary>();
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState('');

	const requestKey = useMemo(
		() =>
			JSON.stringify({
				sessionID,
				selection: draft.selection,
				input: draft.data,
				limits: draft.limits,
				overrides: draft.destinationOverrides,
			}),
		[sessionID, draft.data, draft.destinationOverrides, draft.limits, draft.selection]
	);

	useEffect(() => {
		if (!isOpen) {
			return;
		}

		let active = true;
		// oxlint-disable-next-line react/set-state-in-effect react-you-might-not-need-an-effect/no-adjust-state-on-prop-change
		setLoading(true);
		// oxlint-disable-next-line react-you-might-not-need-an-effect/no-adjust-state-on-prop-change
		setError('');

		void workflowSessionManagementAPI
			.prepareWorkflowSubmission({
				...(sessionID ? { sessionID } : {}),
				input: draft.data === undefined ? {} : { data: draft.data },
				...(draft.selection ? { workflowSelection: draft.selection } : {}),
				...(draft.limits ? { limits: draft.limits } : {}),
				...(draft.destinationOverrides.length > 0 ? { destinationOverrides: draft.destinationOverrides } : {}),
			})
			.then(value => {
				if (active) {
					setSummary(value);
				}
			})
			.catch(() => {
				if (active) {
					setError('Workflow destination details are unavailable.');
				}
			})
			.finally(() => {
				if (active) {
					setLoading(false);
				}
			});

		return () => {
			active = false;
		};
	}, [draft, isOpen, requestKey, sessionID]);

	if (!isOpen) {
		return null;
	}

	const knownDestinationKeys = new Set(
		summary?.destinations.map(destination => workflowDestinationKey(destination.destination))
	);
	const unavailableOverrides = draft.destinationOverrides.filter(
		override => !knownDestinationKeys.has(workflowDestinationKey(override.destination))
	);

	return (
		<ModalDialog isOpen onClose={onClose}>
			<div className="modal-box bg-base-200 flex max-h-[85vh] max-w-3xl flex-col overflow-hidden rounded-2xl p-0">
				<ModalHeader
					title="Workflow destinations"
					description="The backend prepares target selection, configuration precedence, and destination eligibility."
					onClose={onClose}
				/>

				<div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
					{loading && !summary ? (
						<output className="text-base-content/60 block text-sm">Loading Workflow destination details…</output>
					) : null}

					{error ? (
						<div className="alert alert-warning rounded-xl text-sm" role="alert">
							<FiAlertTriangle size={15} />
							<span>{error}</span>
						</div>
					) : null}

					{summary?.destinations.map(destination => {
						const override = workflowDestinationOverrideFor(draft.destinationOverrides, destination.destination);

						return (
							<section
								key={workflowDestinationKey(destination.destination)}
								className="border-base-content/10 bg-base-100 space-y-2 rounded-xl border p-3"
							>
								<div className="flex min-w-0 items-start gap-2">
									<FiGitBranch className="text-base-content/60 mt-0.5 shrink-0" size={15} />
									<div className="min-w-0">
										<h2 className="truncate text-sm font-medium">
											{destination.displayName || 'Workflow destination'}
										</h2>
										<p className="text-base-content/70 mt-1 text-xs">
											{destination.targetDisplayName}
											{destination.modelDisplayName ? ` · ${destination.modelDisplayName}` : ''}
										</p>
									</div>
								</div>

								<div className="text-base-content/70 flex flex-wrap gap-1 text-xs">
									<span className="badge badge-ghost badge-xs">{humanizeWorkflowState(destination.targetKind)}</span>
									{destination.capabilities.modelRequired ? (
										<span className="badge badge-ghost badge-xs">Model required</span>
									) : null}
									{destination.capabilities.supportsTurnLimits ? (
										<span className="badge badge-ghost badge-xs">Response limits supported</span>
									) : null}
								</div>

								{destination.contributions.length > 0 ? (
									<p className="text-base-content/60 text-xs">
										{destination.contributions
											.map(contribution => contribution.displayName)
											.filter(Boolean)
											.join(' · ')}
									</p>
								) : null}

								<p className="text-base-content/70 text-xs">
									{destinationConfigurationSummary(override) ??
										'Workflow, Agent, Session, and application fallback remain backend-owned.'}
								</p>
							</section>
						);
					})}

					{summary && summary.destinations.length === 0 ? (
						<p className="text-base-content/60 text-sm">This Workflow has no configurable destinations.</p>
					) : null}

					{unavailableOverrides.length > 0 ? (
						<section className="border-warning/30 bg-warning/10 rounded-xl border p-3">
							<h2 className="text-sm font-medium">Saved destination settings need attention</h2>
							<p className="text-base-content/70 mt-1 text-xs">
								These settings no longer match a destination in the selected Workflow.
							</p>
							<div className="mt-3 flex flex-wrap gap-2">
								{unavailableOverrides.map(override => (
									<button
										key={workflowDestinationKey(override.destination)}
										type="button"
										className="btn btn-ghost btn-xs rounded-lg"
										onClick={() => {
											draft.removeDestinationOverride(override.destination);
										}}
									>
										Remove unavailable setting
									</button>
								))}
							</div>
						</section>
					) : null}
				</div>

				<ModalActions>
					<button type="button" className="btn btn-primary rounded-xl" onClick={onClose}>
						Done
					</button>
				</ModalActions>
			</div>
			<ModalBackdrop enabled />
		</ModalDialog>
	);
}
