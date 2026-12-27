import { useEffect, useRef, useState } from 'react';

import { countChatDebugEvent } from '@/lib/chat_debug_trace';
import { chatReportError, chatTrace } from '@/lib/chat_trace';

import type {
	WorkflowEntryDescription,
	WorkflowEntryTrigger,
	WorkflowTriggerRegistrationPresentation,
} from '@/appsdk/sessions/spec/workflow';
import { ModalActions } from '@/appsdk/app/components/modal/modal_actions';
import { ModalBackdrop } from '@/appsdk/app/components/modal/modal_backdrop';
import { ModalDialog } from '@/appsdk/app/components/modal/modal_dialog';
import { ModalHeader } from '@/appsdk/app/components/modal/modal_header';
import { workflowSessionAppAPI } from '@/appsdk/app/spec/appapi';
import { SessionRuntimeEventKind } from '@/appsdk/sessions/spec/base';
import { WorkflowTriggerRegistrationState } from '@/appsdk/sessions/spec/workflow';

import type { SessionRuntimeStore } from '@/chats/workflowsession/session_event_store';
import { WorkflowValue } from '@/chats/conversation/workflow_value';
import { humanizeWorkflowState } from '@/chats/workflowsession/conversation_labels';
import { useSessionRuntimeSnapshot } from '@/chats/workflowsession/session_event_store';

interface WorkflowTriggersModalProps {
	isOpen: boolean;
	sessionID: string;
	store: SessionRuntimeStore;
	onClose: () => void;
	onRegister: (triggerName: string, replaceTriggerIDs?: string[]) => Promise<void>;
	onSetState: (triggerID: string, state: WorkflowTriggerRegistrationState) => Promise<void>;
	onRemove: (triggerID: string) => Promise<void>;
}

function matches(
	registration: WorkflowTriggerRegistrationPresentation,
	trigger: WorkflowEntryTrigger,
	entry: WorkflowEntryDescription
): boolean {
	const captured = registration.invocation?.workflow;
	const current = entry.workflow.workflow;
	return (
		registration.triggerName === trigger.name &&
		captured?.rootID === current.rootID &&
		captured.artifactID === current.artifactID &&
		(captured.expectedRevision === undefined ||
			current.expectedRevision === undefined ||
			captured.expectedRevision === current.expectedRevision) &&
		(!captured.expectedDigest || !current.expectedDigest || captured.expectedDigest === current.expectedDigest)
	);
}

export function WorkflowTriggersModal({
	isOpen,
	sessionID,
	store,
	onClose,
	onRegister,
	onSetState,
	onRemove,
}: WorkflowTriggersModalProps) {
	const runtime = useSessionRuntimeSnapshot(store);
	const [entry, setEntry] = useState<WorkflowEntryDescription>();
	const [error, setError] = useState<string>();
	const [activation, setActivation] = useState<{ trigger: WorkflowEntryTrigger; replaceID?: string }>();
	const [mutating, setMutating] = useState(false);
	const mutationRunning = useRef(false);
	const refreshRef = useRef<(() => Promise<void>) | undefined>(undefined);
	const activeRef = useRef(false);

	useEffect(() => {
		if (!isOpen) {
			return;
		}
		let active = true;
		activeRef.current = true;
		let running = false;
		let requested = false;

		const read = async () => {
			if (!active || running) {
				requested = true;
				return;
			}
			running = true;
			requested = false;
			countChatDebugEvent('runtimeTriggerReads');
			chatTrace('runtime.triggers.narrow-read', { sessionID });
			try {
				const [description, registrations] = await Promise.all([
					workflowSessionAppAPI.getWorkflowEntryDescription({ sessionID }),
					workflowSessionAppAPI.listTriggerRegistrations(sessionID),
				]);
				if (active) {
					setEntry(description);
					store.replaceTriggerRegistrations(registrations);
					setError(undefined);
				}
			} catch (cause) {
				if (active) {
					setError(cause instanceof Error ? cause.message : 'Triggers could not be read.');
				}
			} finally {
				running = false;
				if (active && requested) {
					void read();
				}
			}
		};
		refreshRef.current = read;

		const unsubscribe = workflowSessionAppAPI.observeRuntimeSession(sessionID, event => {
			if (
				event.kind === SessionRuntimeEventKind.SessionChanged ||
				event.kind === SessionRuntimeEventKind.RecoveryApplied
			) {
				void read();
			}
		});
		void read();
		return () => {
			active = false;
			activeRef.current = false;
			if (refreshRef.current === read) {
				refreshRef.current = undefined;
			}
			unsubscribe();
		};
	}, [isOpen, sessionID, store]);

	const mutate = async (operation: string, command: () => Promise<void>, closeActivation = false) => {
		if (mutationRunning.current) {
			return;
		}
		mutationRunning.current = true;
		setMutating(true);
		setError(undefined);
		try {
			await command();
			if (activeRef.current) {
				if (closeActivation) {
					setActivation(undefined);
				}
				// This is a narrow feature read, not a Session refresh.
				await refreshRef.current?.();
			}
		} catch (cause) {
			chatReportError('runtime.trigger-command.failed', cause, { sessionID, operation });
			if (activeRef.current) {
				setError(cause instanceof Error ? cause.message : 'The trigger command failed.');
			}
		} finally {
			mutationRunning.current = false;
			if (activeRef.current) {
				setMutating(false);
			}
		}
	};

	if (!isOpen) {
		return null;
	}

	return (
		<ModalDialog isOpen onClose={onClose}>
			<div className="modal-box bg-base-200 flex max-h-[85vh] max-w-4xl flex-col overflow-hidden rounded-2xl p-0">
				<ModalHeader
					title="Workflow triggers"
					description="Triggers create future executions. Deactivation does not cancel existing work."
					onClose={onClose}
				/>
				<div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
					{error ? <p className="text-error text-sm">{error}</p> : null}
					{activation ? (
						<section className="border-info/30 bg-info/10 space-y-3 rounded-xl border p-3">
							<h2 className="text-sm font-medium">
								{activation.replaceID ? 'Review capture replacement' : 'Review trigger activation'}
							</h2>
							<p className="text-xs">
								This captures the saved conversation Workflow, bindings, and configuration shown below. Unsaved composer
								changes are not included.
							</p>
							<WorkflowValue value={runtime.selection} label="Workflow and bindings" />
							<WorkflowValue value={runtime.composerConfiguration} label="Saved conversation configuration" />
							<WorkflowValue value={activation.trigger.schedule ?? activation.trigger.event} label="Declared timing" />
							<div className="flex gap-2">
								<button
									type="button"
									className="btn btn-primary btn-sm rounded-xl"
									disabled={mutating}
									onClick={() => {
										void mutate(
											'register',
											() =>
												onRegister(activation.trigger.name, activation.replaceID ? [activation.replaceID] : undefined),
											true
										);
									}}
								>
									{activation.replaceID ? 'Replace capture' : 'Capture and activate'}
								</button>
								<button
									type="button"
									className="btn btn-ghost btn-sm"
									onClick={() => {
										setActivation(undefined);
									}}
								>
									Cancel
								</button>
							</div>
						</section>
					) : null}

					<section className="space-y-2">
						<h2 className="text-sm font-medium">Declared triggers</h2>
						{entry?.triggers.map(trigger => {
							const registration = runtime.triggers.find(candidate => matches(candidate, trigger, entry));
							const active = registration?.state === WorkflowTriggerRegistrationState.Active;
							return (
								<div key={trigger.name} className="border-base-content/10 bg-base-100 rounded-xl border p-3">
									<div className="flex items-start justify-between gap-3">
										<div>
											<p className="text-sm font-medium">{trigger.displayName || 'Workflow trigger'}</p>
											{trigger.description ? (
												<p className="text-base-content/60 mt-1 text-xs">{trigger.description}</p>
											) : null}
										</div>
										{active ? (
											<span className="badge badge-success badge-sm">Active</span>
										) : (
											<button
												type="button"
												className="btn btn-primary btn-sm"
												onClick={() => {
													setActivation({ trigger });
												}}
											>
												Activate trigger
											</button>
										)}
									</div>
								</div>
							);
						})}
						{entry && entry.triggers.length === 0 ? (
							<p className="text-base-content/60 text-sm">This Workflow has no declared triggers.</p>
						) : null}
					</section>

					<section className="space-y-2">
						<h2 className="text-sm font-medium">Registered triggers</h2>
						{runtime.triggers.map(registration => {
							const declared = entry?.triggers.find(trigger => matches(registration, trigger, entry));
							const active = registration.state === WorkflowTriggerRegistrationState.Active;
							const canToggle = active || registration.state === WorkflowTriggerRegistrationState.Disabled;
							return (
								<section
									key={registration.id}
									className="border-base-content/10 bg-base-100 space-y-3 rounded-xl border p-3"
								>
									<div className="flex flex-wrap items-start justify-between gap-3">
										<div>
											<p className="text-sm font-medium">
												{registration.displayName || declared?.displayName || 'Workflow trigger'}
											</p>
											<p className="text-base-content/60 text-xs">
												{humanizeWorkflowState(registration.kind)} · {humanizeWorkflowState(registration.state)}
											</p>
										</div>
										<div className="flex flex-wrap gap-2">
											{canToggle ? (
												<button
													type="button"
													className="btn btn-ghost btn-xs"
													disabled={mutating}
													onClick={() => {
														void mutate('set-state', () =>
															onSetState(
																registration.id,
																active
																	? WorkflowTriggerRegistrationState.Disabled
																	: WorkflowTriggerRegistrationState.Active
															)
														);
													}}
												>
													{active ? 'Deactivate' : 'Activate'}
												</button>
											) : null}
											<button
												type="button"
												className="btn btn-ghost btn-xs"
												disabled={!declared}
												onClick={() => {
													if (declared) {
														setActivation({ trigger: declared, replaceID: registration.id });
													}
												}}
											>
												Replace capture
											</button>
											<button
												type="button"
												className="btn btn-ghost btn-xs text-error"
												disabled={mutating}
												onClick={() => {
													void mutate('remove', () => onRemove(registration.id));
												}}
											>
												Remove
											</button>
										</div>
									</div>
									<WorkflowValue value={registration.schedule ?? registration.event} label="Timing" />
									<details>
										<summary className="cursor-pointer text-xs">Captured invocation</summary>
										<div className="mt-2">
											<WorkflowValue value={registration.invocation} label="Captured trigger settings" />
										</div>
									</details>
								</section>
							);
						})}
						{runtime.triggers.length === 0 ? (
							<p className="text-base-content/60 text-sm">No triggers are registered.</p>
						) : null}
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
