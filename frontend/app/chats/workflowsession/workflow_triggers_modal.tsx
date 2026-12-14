import { useEffect, useState } from 'react';
import { FiClock, FiGitBranch, FiPlay, FiRefreshCw, FiTrash2 } from 'react-icons/fi';

import type { SessionArtifactSelection, SessionID } from '@/spec/session/base_core';
import type {
	UnifiedSessionSnapshot,
	WorkflowEntryDescription,
	WorkflowEntryTrigger,
	WorkflowTriggerID,
	WorkflowTriggerRegistrationPresentation,
} from '@/spec/session/workflow';
import { WorkflowTriggerKind, WorkflowTriggerRegistrationState } from '@/spec/session/workflow';

import { workflowSessionManagementAPI } from '@/apis/baseapi';

import { ModalActions } from '@/components/modal/modal_actions';
import { ModalBackdrop } from '@/components/modal/modal_backdrop';
import { ModalDialog } from '@/components/modal/modal_dialog';
import { ModalHeader } from '@/components/modal/modal_header';

import { WorkflowValue } from '@/chats/workflowsession/workflow_value';
import { humanizeWorkflowState } from '@/chats/workflowsession/workflowsession_presentation';

interface WorkflowTriggersModalProps {
	isOpen: boolean;
	sessionID: SessionID;
	snapshot: UnifiedSessionSnapshot;
	onClose: () => void;
	onRegister: (triggerName: string, replaceTriggerIDs?: WorkflowTriggerID[]) => void;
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

function declaredTriggerTimingSummary(trigger: WorkflowEntryTrigger): string[] {
	if (trigger.kind === WorkflowTriggerKind.Event) {
		return trigger.event
			? [`Event: ${trigger.event.event}`, `Behavior: ${humanizeWorkflowState(trigger.event.behavior)}`]
			: ['Event trigger'];
	}

	const schedule = trigger.schedule;
	if (!schedule) {
		return ['Schedule details are unavailable.'];
	}

	return [
		...(schedule.calendar ? [`Calendar: ${schedule.calendar}`] : []),
		...(schedule.interval ? [`Interval: ${schedule.interval}`] : []),
		...(schedule.timeZone ? [`Time zone: ${schedule.timeZone}`] : []),
		`Overlap: ${humanizeWorkflowState(schedule.overlap)}`,
		`Missed occurrences: ${humanizeWorkflowState(schedule.missed.mode)}`,
	];
}

function sameCapturedWorkflow(
	left: SessionArtifactSelection | undefined,
	right: SessionArtifactSelection | undefined
): boolean {
	if (!left || !right || left.rootID !== right.rootID || left.artifactID !== right.artifactID) {
		return false;
	}

	if (
		left.expectedRevision !== undefined &&
		right.expectedRevision !== undefined &&
		left.expectedRevision !== right.expectedRevision
	) {
		return false;
	}

	return !(left.expectedDigest && right.expectedDigest && left.expectedDigest !== right.expectedDigest);
}

function registrationMatchesDeclaration(
	registration: WorkflowTriggerRegistrationPresentation,
	trigger: WorkflowEntryTrigger,
	entry: WorkflowEntryDescription | undefined
): boolean {
	return (
		registration.triggerName === trigger.name &&
		sameCapturedWorkflow(registration.invocation?.workflow, entry?.workflow.workflow)
	);
}

function activationBindingLabels(
	entry: WorkflowEntryDescription | undefined,
	snapshot: UnifiedSessionSnapshot
): string[] {
	const explicit = snapshot.selection?.bindings ?? {};
	const labels = (entry?.bindings ?? []).map(binding => {
		const selection = explicit[binding.key];
		const selected = selection
			? binding.options.find(
					option => option.selection.rootID === selection.rootID && option.selection.artifactID === selection.artifactID
				)
			: (binding.effective ?? binding.default);

		return `${binding.displayName || 'Workflow binding'}: ${selected?.displayName || 'Declared fallback'}`;
	});

	return labels.length > 0 ? labels : ['Declared binding defaults'];
}

function activationConfigurationFacts(snapshot: UnifiedSessionSnapshot): string[] {
	const configuration = snapshot.base.session.defaults;
	const facts = [
		configuration.model ? 'Model selection' : undefined,
		configuration.workspace ? 'Workspace selection' : undefined,
		(configuration.instructions?.length ?? 0) > 0 ? 'Instruction overrides' : undefined,
		(configuration.tools?.length ?? 0) > 0 ? 'Tool overrides' : undefined,
		(configuration.skills?.length ?? 0) > 0 ? 'Skill overrides' : undefined,
		(configuration.mcp?.length ?? 0) > 0 ? 'MCP overrides' : undefined,
	];

	return facts.filter((value): value is string => value !== undefined);
}

function TriggerActivationReview({
	entry,
	snapshot,
	trigger,
	replaceTriggerID,
	onConfirm,
	onCancel,
}: {
	entry?: WorkflowEntryDescription;
	snapshot: UnifiedSessionSnapshot;
	trigger: WorkflowEntryTrigger;
	replaceTriggerID?: WorkflowTriggerID;
	onConfirm: () => void;
	onCancel: () => void;
}) {
	const workflowName = entry?.workflow.displayName || 'Current Workflow';
	const configurationFacts = activationConfigurationFacts(snapshot);
	const timing = declaredTriggerTimingSummary(trigger);

	return (
		<section className="border-info/30 bg-info/10 rounded-xl border p-3">
			<h2 className="text-sm font-medium">
				{replaceTriggerID ? 'Review trigger capture replacement' : 'Review trigger activation'}
			</h2>
			<p className="mt-1 text-xs">
				This registration captures the values below. Later composer and Workflow-selection changes do not modify it.
			</p>
			<dl className="mt-3 grid gap-x-4 gap-y-2 text-xs sm:grid-cols-2">
				<dt className="text-base-content/60">Workflow</dt>
				<dd>{workflowName}</dd>
				<dt className="text-base-content/60">Binding selections</dt>
				<dd>{activationBindingLabels(entry, snapshot).join(', ')}</dd>
				<dt className="text-base-content/60">Configuration</dt>
				<dd>{configurationFacts.length > 0 ? configurationFacts.join(', ') : 'Conversation defaults'}</dd>
				<dt className="text-base-content/60">Limits</dt>
				<dd>No explicit trigger limit override is being supplied.</dd>
			</dl>
			<div className="mt-3 space-y-1 text-xs">
				<div className="font-medium">Declared timing</div>
				{timing.map(value => (
					<div key={value}>{value}</div>
				))}
			</div>
			<div className="mt-3 flex flex-wrap gap-2">
				<button type="button" className="btn btn-primary btn-sm rounded-xl" onClick={onConfirm}>
					{replaceTriggerID ? 'Replace capture' : 'Capture and activate'}
				</button>
				<button type="button" className="btn btn-ghost btn-sm rounded-xl" onClick={onCancel}>
					Cancel
				</button>
			</div>
		</section>
	);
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
	if (invocation.configuration.model || invocation.configuration.workspace) {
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

function capturedConfigurationFacts(registration: WorkflowTriggerRegistrationPresentation): string[] {
	const configuration = registration.invocation?.configuration;
	if (!configuration) {
		return ['Workflow defaults'];
	}

	const captured = [
		...[
			configuration.model ? 'Model selection' : undefined,
			configuration.workspace ? 'Workspace selection' : undefined,
			(configuration.instructions?.length ?? 0) > 0 ? 'Instruction overrides' : undefined,
			(configuration.tools?.length ?? 0) > 0 ? 'Tool overrides' : undefined,
			(configuration.skills?.length ?? 0) > 0 ? 'Skill overrides' : undefined,
			(configuration.mcp?.length ?? 0) > 0 ? 'MCP overrides' : undefined,
		].filter((value): value is string => value !== undefined),
		'Workflow defaults',
	];
	return captured.length > 0 ? captured : ['Workflow defaults'];
}

function CapturedInvocationReview({
	registration,
	entry,
}: {
	registration: WorkflowTriggerRegistrationPresentation;
	entry?: WorkflowEntryDescription;
}) {
	const invocation = registration.invocation;
	if (!invocation) {
		return <p className="text-base-content/60 mt-3 text-xs">The trigger uses declared Workflow defaults.</p>;
	}

	const bindings = Object.keys(invocation.bindings ?? {}).map(key => {
		return entry?.bindings.find(binding => binding.key === key)?.displayName || 'Workflow binding';
	});

	return (
		<details className="border-base-content/10 mt-3 rounded-xl border p-2">
			<summary className="cursor-pointer text-xs font-medium">Captured trigger invocation</summary>
			<div className="mt-3 space-y-2 text-xs">
				<p>Workflow, bindings, configuration, and limits below are fixed for future trigger occurrences.</p>
				<p>Configuration: {capturedConfigurationFacts(registration).join(' · ')}</p>
				{bindings.length > 0 ? <p>Binding selections: {bindings.join(', ')}</p> : null}
				{invocation.turnLimits ? (
					<WorkflowValue value={invocation.turnLimits} label="Captured response limits" />
				) : null}
				{invocation.executionLimits ? (
					<WorkflowValue value={invocation.executionLimits} label="Captured execution limits" />
				) : null}
			</div>
		</details>
	);
}

export function WorkflowTriggersModal({
	isOpen,
	sessionID,
	snapshot,
	onClose,
	onRegister,
	onSetState,
	onRemove,
}: WorkflowTriggersModalProps) {
	const [entry, setEntry] = useState<WorkflowEntryDescription>();
	const [activationTarget, setActivationTarget] = useState<
		{ trigger: WorkflowEntryTrigger; replaceTriggerID?: WorkflowTriggerID } | undefined
	>();
	const registrations = snapshot.workflow.triggers;

	useEffect(() => {
		if (!isOpen) {
			return;
		}

		let active = true;

		void workflowSessionManagementAPI
			.getWorkflowEntryDescription({
				sessionID,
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
	}, [isOpen, sessionID]);

	if (!isOpen || (entry !== undefined && entry.triggers.length === 0)) {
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
					{activationTarget ? (
						<TriggerActivationReview
							entry={entry}
							snapshot={snapshot}
							trigger={activationTarget.trigger}
							replaceTriggerID={activationTarget.replaceTriggerID}
							onConfirm={() => {
								onRegister(
									activationTarget.trigger.name,
									activationTarget.replaceTriggerID ? [activationTarget.replaceTriggerID] : undefined
								);
								setActivationTarget(undefined);
							}}
							onCancel={() => {
								setActivationTarget(undefined);
							}}
						/>
					) : null}

					<section className="space-y-2">
						<div className="flex items-center gap-2">
							<FiGitBranch size={15} aria-hidden="true" />
							<h2 className="text-sm font-medium">Declared triggers</h2>
						</div>

						{entry?.triggers.length ? (
							entry.triggers.map(trigger => {
								const registration = registrations.find(candidate =>
									registrationMatchesDeclaration(candidate, trigger, entry)
								);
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
														setActivationTarget({ trigger });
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
								const declaredTrigger = entry?.triggers.find(trigger =>
									registrationMatchesDeclaration(registration, trigger, entry)
								);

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
													disabled={!declaredTrigger}
													title={
														declaredTrigger
															? 'Review and replace captured trigger values.'
															: 'The current Workflow declaration is still loading.'
													}
													onClick={() => {
														if (declaredTrigger) {
															setActivationTarget({
																trigger: declaredTrigger,
																replaceTriggerID: registration.id,
															});
														}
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
										<CapturedInvocationReview registration={registration} entry={entry} />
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
