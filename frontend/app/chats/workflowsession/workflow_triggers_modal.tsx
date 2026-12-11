import { useEffect, useMemo, useState } from 'react';
import { FiClock, FiGitBranch, FiPlay, FiRefreshCw, FiTrash2 } from 'react-icons/fi';

import type { SessionID } from '@/spec/session/base_core';
import type {
	UnifiedSessionSnapshot,
	WorkflowTriggerID,
	WorkflowTriggerRegistrationPresentation,
} from '@/spec/session/workflow';
import type { WorkflowEntryDescription } from '@/spec/session/workflow_base';
import { WorkflowTriggerKind, WorkflowTriggerRegistrationState } from '@/spec/session/workflow';

import { workflowSessionManagementAPI } from '@/apis/baseapi';

import { ModalActions } from '@/components/modal/modal_actions';
import { ModalBackdrop } from '@/components/modal/modal_backdrop';
import { ModalDialog } from '@/components/modal/modal_dialog';
import { ModalHeader } from '@/components/modal/modal_header';

import { humanizeWorkflowState } from '@/chats/workflowsession/workflowsession_presentation';

interface WorkflowTriggersModalProps {
	isOpen: boolean;
	sessionID: SessionID;
	snapshot: UnifiedSessionSnapshot;
	onClose: () => void;
	onRegister: (triggerName: string) => void;
	onReplace: (triggerName: string, triggerID: WorkflowTriggerID) => void;
	onSetState: (triggerID: WorkflowTriggerID, state: WorkflowTriggerRegistrationState) => void;
	onRemove: (triggerID: WorkflowTriggerID) => void;
}

function triggerTimingSummary(registration: WorkflowTriggerRegistrationPresentation): string[] {
	if (registration.kind === WorkflowTriggerKind.Event) {
		return registration.event
			? [
					`Event: ${registration.event.event}`,
					...(registration.event.behavior ? [`Behavior: ${humanizeWorkflowState(registration.event.behavior)}`] : []),
				]
			: ['Event trigger'];
	}

	const schedule = registration.schedule;
	if (!schedule) {
		return ['Schedule details are unavailable.'];
	}

	return [
		...(schedule.calendar ? [`Calendar: ${schedule.calendar}`] : []),
		...(schedule.interval ? [`Interval: ${schedule.interval}`] : []),
		...(schedule.timeZone ? [`Time zone: ${schedule.timeZone}`] : []),
		...(schedule.overlap ? [`Overlap: ${humanizeWorkflowState(schedule.overlap)}`] : []),
		...(schedule.missed.mode ? [`Missed occurrences: ${humanizeWorkflowState(schedule.missed.mode)}`] : []),
		...(schedule.nextOccurrence ? [`Next: ${new Date(schedule.nextOccurrence).toLocaleString()}`] : []),
		...(schedule.lastOccurrence ? [`Last: ${new Date(schedule.lastOccurrence).toLocaleString()}`] : []),
	];
}

function capturedInvocationSummary(registration: WorkflowTriggerRegistrationPresentation): string {
	const invocation = registration.invocation;
	if (!invocation) {
		return 'The trigger uses its declared Workflow defaults.';
	}

	const facts = ['Captured Workflow selection'];
	if (Object.keys(invocation.bindings ?? {}).length > 0) {
		facts.push('binding selections');
	}
	if (invocation.configuration.model || invocation.configuration.agent || invocation.configuration.workspace) {
		facts.push('configuration');
	}
	if (invocation.turnLimits || invocation.executionLimits) {
		facts.push('limits');
	}

	return facts.join(' · ');
}

function registrationTitle(
	registration: WorkflowTriggerRegistrationPresentation,
	entry: WorkflowEntryDescription | undefined
): string {
	return (
		registration.displayName.trim() ||
		entry?.triggers.find(trigger => trigger.name === registration.triggerName)?.displayName.trim() ||
		'Workflow trigger'
	);
}

export function WorkflowTriggersModal({
	isOpen,
	sessionID,
	snapshot,
	onClose,
	onRegister,
	onReplace,
	onSetState,
	onRemove,
}: WorkflowTriggersModalProps) {
	const [entry, setEntry] = useState<WorkflowEntryDescription>();
	const selectionGeneration = snapshot.selection?.generation;
	const registrations = snapshot.workflow.triggers;

	useEffect(() => {
		if (!isOpen) {
			return;
		}

		let active = true;

		void workflowSessionManagementAPI
			.getWorkflowEntryDescription({
				sessionID,
				...(snapshot.selection ? { selection: snapshot.selection } : {}),
			})
			.then(description => {
				if (active) {
					setEntry(description);
				}
			})
			.catch(() => {
				if (active) {
					setEntry(undefined);
				}
			});

		return () => {
			active = false;
		};
	}, [isOpen, selectionGeneration, sessionID, snapshot.selection]);

	const registrationsByName = useMemo(
		() => new Map(registrations.map(registration => [registration.triggerName, registration] as const)),
		[registrations]
	);

	if (!isOpen) {
		return null;
	}

	return (
		<ModalDialog isOpen onClose={onClose}>
			<div className="modal-box bg-base-200 flex max-h-[85vh] max-w-4xl flex-col overflow-hidden rounded-2xl p-0">
				<ModalHeader
					title="Workflow triggers"
					description="Triggers create future executions. Deactivation does not cancel executions that already started."
					onClose={onClose}
				/>

				<div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
					<section className="space-y-2">
						<div className="flex items-center gap-2">
							<FiGitBranch size={15} aria-hidden="true" />
							<h2 className="text-sm font-medium">Declared triggers</h2>
						</div>

						{entry?.triggers.length ? (
							entry.triggers.map(trigger => {
								const registration = registrationsByName.get(trigger.name);
								const active = registration?.state === WorkflowTriggerRegistrationState.Active;

								return (
									<div key={trigger.name} className="border-base-content/10 bg-base-100 rounded-xl border p-3">
										<div className="flex flex-wrap items-start justify-between gap-3">
											<div className="min-w-0">
												<div className="text-sm font-medium">{trigger.displayName || 'Workflow trigger'}</div>
												{trigger.description ? (
													<p className="text-base-content/70 mt-1 text-xs">{trigger.description}</p>
												) : null}
											</div>
											{active ? (
												<span className="badge badge-success badge-sm">Active</span>
											) : (
												<button
													type="button"
													className="btn btn-primary btn-sm rounded-xl"
													onClick={() => {
														onRegister(trigger.name);
													}}
												>
													<FiPlay size={13} />
													Activate trigger
												</button>
											)}
										</div>
									</div>
								);
							})
						) : (
							<p className="text-base-content/60 text-sm">This Workflow has no declared trigger entry points.</p>
						)}
					</section>

					<section className="space-y-2">
						<div className="flex items-center gap-2">
							<FiClock size={15} aria-hidden="true" />
							<h2 className="text-sm font-medium">Registered triggers</h2>
						</div>

						{registrations.length === 0 ? (
							<p className="text-base-content/60 text-sm">No triggers are registered for this conversation.</p>
						) : (
							registrations.map(registration => {
								const active = registration.state === WorkflowTriggerRegistrationState.Active;
								const disabled = registration.state === WorkflowTriggerRegistrationState.Disabled;

								return (
									<section key={registration.id} className="border-base-content/10 bg-base-100 rounded-xl border p-3">
										<div className="flex flex-wrap items-start justify-between gap-2">
											<div className="min-w-0">
												<div className="text-sm font-medium">{registrationTitle(registration, entry)}</div>
												<div className="text-base-content/60 mt-1 text-xs">
													{humanizeWorkflowState(registration.kind)} · {humanizeWorkflowState(registration.state)}
												</div>
											</div>
											<div className="flex flex-wrap gap-2">
												{active || disabled ? (
													<button
														type="button"
														className="btn btn-ghost btn-xs rounded-lg"
														onClick={() => {
															onSetState(
																registration.id,
																active
																	? WorkflowTriggerRegistrationState.Disabled
																	: WorkflowTriggerRegistrationState.Active
															);
														}}
													>
														{active ? 'Deactivate' : 'Activate'}
													</button>
												) : null}
												<button
													type="button"
													className="btn btn-ghost btn-xs rounded-lg"
													onClick={() => {
														onReplace(registration.triggerName, registration.id);
													}}
												>
													<FiRefreshCw size={12} />
													Replace capture
												</button>
												<button
													type="button"
													className="btn btn-ghost btn-xs text-error rounded-lg"
													onClick={() => {
														onRemove(registration.id);
													}}
												>
													<FiTrash2 size={12} />
													Remove
												</button>
											</div>
										</div>

										<div className="text-base-content/70 mt-3 space-y-1 text-xs">
											{triggerTimingSummary(registration).map(line => (
												<div key={line}>{line}</div>
											))}
											<div>{capturedInvocationSummary(registration)}</div>
										</div>
									</section>
								);
							})
						)}
					</section>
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
