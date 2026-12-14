import { useEffect, useMemo, useState } from 'react';
import { FiCheck, FiRotateCcw, FiSliders } from 'react-icons/fi';

import type { SessionInvocationDefaultsOverride } from '@/spec/session/base';
import type { SessionID } from '@/spec/session/base_core';
import type {
	WorkflowDestinationOptionRequest,
	WorkflowDestinationOverride,
	WorkflowDestinationTargetChoice,
	WorkflowEntryDestination,
	WorkflowSelectionRequest,
} from '@/spec/session/workflow_base';
import {
	workflowDestinationKey,
	WorkflowDestinationOverrideState,
	WorkflowDestinationValueSource,
	WorkflowOptionAvailability,
	WorkflowParticipantKind,
	workflowSelectionKey,
} from '@/spec/session/workflow_base';

import { workflowSessionManagementAPI } from '@/apis/baseapi';
import { loadWorkflowTargetCandidates } from '@/apis/workflow_target_candidates';

import { ModalActions } from '@/components/modal/modal_actions';
import { ModalBackdrop } from '@/components/modal/modal_backdrop';
import { ModalDialog } from '@/components/modal/modal_dialog';
import { ModalHeader } from '@/components/modal/modal_header';

import type { WorkflowSessionDraft } from '@/chats/workflowsession/workflowsession_draft';

const EMPTY_DESTINATIONS: WorkflowEntryDestination[] = [];
const INHERIT_VALUE = '__inherit__';
const CLEAR_VALUE = '__clear__';
const EMPTY_LOADED_DESTINATION_CHOICES: Record<string, WorkflowDestinationTargetChoice[]> = {};

interface DestinationOptionsRequest {
	key: string;
	request: WorkflowDestinationOptionRequest;
}

interface LoadedDestinationChoices {
	key: string;
	values: Record<string, WorkflowDestinationTargetChoice[]>;
}

function directArgumentsText(value: unknown): string {
	if (value === undefined) {
		return '';
	}

	if (typeof value === 'string') {
		return value;
	}

	return JSON.stringify(value, null, 2) ?? '';
}

function directArgumentsFromText(value: string): unknown {
	if (value === '') {
		return undefined;
	}

	try {
		return JSON.parse(value);
	} catch {
		return value;
	}
}

function choiceKey(choice: WorkflowDestinationTargetChoice): string {
	return `${choice.selection.rootID}:${choice.selection.artifactID}`;
}

function participantKindLabel(kind: WorkflowParticipantKind): string {
	switch (kind) {
		case WorkflowParticipantKind.Agent:
			return 'Agent';
		case WorkflowParticipantKind.Model:
			return 'Model';
		case WorkflowParticipantKind.Tool:
			return 'Tool';
		case WorkflowParticipantKind.Workflow:
			return 'Workflow';
		default:
			return 'Step';
	}
}

function valueSourceLabel(source: WorkflowDestinationValueSource): string {
	return source === WorkflowDestinationValueSource.Preference ? 'Conversation default' : 'Workflow fallback';
}

function mergeChoices(
	declared: WorkflowDestinationTargetChoice[],
	loaded: WorkflowDestinationTargetChoice[] | undefined
): WorkflowDestinationTargetChoice[] {
	const byKey = new Map<string, WorkflowDestinationTargetChoice>();

	for (const choice of declared) {
		byKey.set(choiceKey(choice), choice);
	}
	for (const choice of loaded ?? []) {
		byKey.set(choiceKey(choice), choice);
	}

	return [...byKey.values()].toSorted((left, right) =>
		left.displayName.localeCompare(right.displayName, undefined, {
			numeric: true,
			sensitivity: 'base',
		})
	);
}

function findOverride(
	overrides: WorkflowDestinationOverride[],
	destination: WorkflowEntryDestination
): WorkflowDestinationOverride | undefined {
	const key = workflowDestinationKey(destination.destination);
	return overrides.find(override => workflowDestinationKey(override.destination) === key);
}

function selectionValue(
	override: WorkflowDestinationOverride | undefined,
	destination: WorkflowEntryDestination
): string {
	if (override?.state === WorkflowDestinationOverrideState.Clear) {
		return CLEAR_VALUE;
	}
	if (override?.target) {
		return `${override.target.rootID}:${override.target.artifactID}`;
	}
	if (destination.effective.target) {
		return INHERIT_VALUE;
	}
	return INHERIT_VALUE;
}

export interface WorkflowDestinationPreferencesModalProps {
	isOpen: boolean;
	sessionID?: SessionID;
	draft: WorkflowSessionDraft;
	onPersist?: (selection: WorkflowSelectionRequest, overrides: WorkflowDestinationOverride[]) => Promise<boolean>;
	onCaptureConfiguration?: () => Promise<SessionInvocationDefaultsOverride | undefined>;
	onEditConfiguration?: (destination: WorkflowEntryDestination) => Promise<void>;
	onClose: () => void;
}

export function WorkflowDestinationPreferencesModal({
	isOpen,
	sessionID,
	draft,
	onPersist,
	onCaptureConfiguration,
	onEditConfiguration,
	onClose,
}: WorkflowDestinationPreferencesModalProps) {
	const [loadedChoiceState, setLoadedChoiceState] = useState<LoadedDestinationChoices>({
		key: '',
		values: {},
	});
	const [isSaving, setIsSaving] = useState(false);
	const [capturingDestinationKey, setCapturingDestinationKey] = useState<string>();
	const selection = draft.selection;
	const destinations = draft.entry?.destinations ?? EMPTY_DESTINATIONS;
	const selectionKey = workflowSelectionKey(selection);
	const requestKey = JSON.stringify([
		sessionID ?? '',
		selectionKey,
		destinations.map(destination => [
			workflowDestinationKey(destination.destination),
			destination.capabilities.setTarget,
		]),
	]);
	const unavailableOverrides = useMemo(
		() =>
			draft.destinationOverrides.filter(
				override =>
					!destinations.some(
						destination =>
							workflowDestinationKey(destination.destination) === workflowDestinationKey(override.destination)
					)
			),
		[destinations, draft.destinationOverrides]
	);
	const optionRequests = useMemo<DestinationOptionsRequest[]>(
		() =>
			selection === undefined
				? []
				: destinations
						.filter(destination => destination.capabilities.setTarget)
						.map(destination => ({
							key: workflowDestinationKey(destination.destination),
							request: {
								...(sessionID ? { sessionID } : {}),
								selection,
								destination: destination.destination,
							},
						})),
		[destinations, selection, sessionID]
	);

	useEffect(() => {
		if (!isOpen || optionRequests.length === 0) {
			return;
		}

		let active = true;

		void loadWorkflowTargetCandidates()
			.then(candidates =>
				Promise.allSettled(
					optionRequests.map(async request => ({
						key: request.key,
						choices: await workflowSessionManagementAPI.listWorkflowDestinationOptions({
							...request.request,
							candidates,
						}),
					}))
				)
			)
			.then(results => {
				if (!active) {
					return;
				}

				setLoadedChoiceState({
					key: requestKey,
					values: Object.fromEntries(
						results.flatMap(result =>
							result.status === 'fulfilled' ? [[result.value.key, result.value.choices] as const] : []
						)
					),
				});
			})
			.catch(() => {
				if (active) {
					setLoadedChoiceState({ key: requestKey, values: {} });
				}
			});

		return () => {
			active = false;
		};
	}, [isOpen, optionRequests, requestKey]);

	const loadedChoices =
		loadedChoiceState.key === requestKey ? loadedChoiceState.values : EMPTY_LOADED_DESTINATION_CHOICES;
	const choicesByDestination = useMemo(
		() =>
			new Map(
				destinations.map(destination => {
					const key = workflowDestinationKey(destination.destination);
					return [key, mergeChoices(destination.targetChoices, loadedChoices[key])] as const;
				})
			),
		[destinations, loadedChoices]
	);

	if (!isOpen || !selection) {
		return null;
	}

	const replaceOverride = (next: WorkflowDestinationOverride) => {
		const key = workflowDestinationKey(next.destination);
		draft.setDestinationOverrides([
			...draft.destinationOverrides.filter(override => workflowDestinationKey(override.destination) !== key),
			next,
		]);
	};

	const removeOverride = (destination: WorkflowEntryDestination) => {
		const key = workflowDestinationKey(destination.destination);
		draft.setDestinationOverrides(
			draft.destinationOverrides.filter(override => workflowDestinationKey(override.destination) !== key)
		);
	};

	const clearDestinationConfiguration = (destination: WorkflowEntryDestination) => {
		const existing = findOverride(draft.destinationOverrides, destination);
		if (!existing || existing.configuration === undefined) {
			return;
		}

		const { configuration: _configuration, ...withoutConfiguration } = existing;
		if (withoutConfiguration.target === undefined && withoutConfiguration.direct === undefined) {
			removeOverride(destination);
			return;
		}

		replaceOverride(withoutConfiguration);
	};

	const setDirectArguments = (destination: WorkflowEntryDestination, rawValue: string) => {
		const existing =
			findOverride(draft.destinationOverrides, destination)?.state === WorkflowDestinationOverrideState.Set
				? (findOverride(draft.destinationOverrides, destination) as WorkflowDestinationOverride)
				: {
						destination: destination.destination,
						state: WorkflowDestinationOverrideState.Set,
					};
		const direct = { ...existing.direct };
		const argumentsValue = directArgumentsFromText(rawValue);

		if (argumentsValue === undefined) {
			delete direct.arguments;
		} else {
			direct.arguments = argumentsValue;
		}

		const { direct: _discardedDirect, ...withoutDirect } = existing;
		if (Object.keys(direct).length === 0) {
			if (withoutDirect.target === undefined && withoutDirect.configuration === undefined) {
				removeOverride(destination);
				return;
			}

			replaceOverride(withoutDirect);
			return;
		}

		replaceOverride({ ...existing, direct });
	};

	const applySharedConfiguration = (destination: WorkflowEntryDestination) => {
		const key = workflowDestinationKey(destination.destination);
		if (!onCaptureConfiguration || capturingDestinationKey !== undefined) {
			return;
		}

		setCapturingDestinationKey(key);
		void onCaptureConfiguration()
			.then(configuration => {
				if (configuration === undefined) {
					return;
				}

				const existing = findOverride(draft.destinationOverrides, destination);
				replaceOverride({
					...(existing?.state === WorkflowDestinationOverrideState.Set ? existing : {}),
					destination: destination.destination,
					state: WorkflowDestinationOverrideState.Set,
					configuration,
				});
			})
			.catch(() => undefined)
			.finally(() => {
				setCapturingDestinationKey(current => (current === key ? undefined : current));
			});
	};

	const saveAsConversationDefaults = () => {
		if (!sessionID || !onPersist || isSaving || draft.destinationOverrides.length === 0) {
			return;
		}

		setIsSaving(true);
		void onPersist(selection, draft.destinationOverrides)
			.then(saved => {
				if (!saved) {
					return;
				}

				draft.clearDestinationOverrides();
				return draft.reloadOptions();
			})
			.finally(() => {
				setIsSaving(false);
			});
	};

	return (
		<ModalDialog isOpen onClose={onClose}>
			<div className="modal-box bg-base-200 flex max-h-[85vh] max-w-3xl flex-col overflow-hidden rounded-2xl p-0">
				<ModalHeader
					title="Execution destinations"
					description="Changes apply to the next execution. Existing executions retain their captured destinations."
					onClose={onClose}
				/>

				<div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
					<p className="text-base-content/70 text-xs">
						Use Reset to remove a local change. Use Clear to explicitly remove a saved destination preference and reveal
						the Workflow fallback.
					</p>

					{unavailableOverrides.length > 0 ? (
						<section className="border-warning/30 bg-warning/10 space-y-2 rounded-xl border p-3">
							<div className="flex flex-wrap items-start justify-between gap-2">
								<div>
									<h2 className="text-sm font-medium">Unavailable destination choices</h2>
									<p className="text-base-content/70 mt-1 text-xs">
										These saved choices no longer belong to the selected Workflow. Reset each choice before starting
										another execution.
									</p>
								</div>
								<span className="badge badge-warning badge-sm">{unavailableOverrides.length}</span>
							</div>

							<div className="space-y-2">
								{unavailableOverrides.map((override, index) => {
									const key = workflowDestinationKey(override.destination);

									return (
										<div
											key={`${key}:${index}`}
											className="bg-base-100 flex min-w-0 items-center justify-between gap-3 rounded-lg p-2"
										>
											<div className="min-w-0">
												<div className="text-xs font-medium">Unavailable Workflow destination {index + 1}</div>
												<div className="text-base-content/60 mt-1 text-xs">
													The saved target or destination setting cannot apply to this Workflow.
												</div>
											</div>
											<button
												type="button"
												className="btn btn-ghost btn-xs shrink-0 rounded-lg"
												disabled={isSaving}
												onClick={() => {
													draft.setDestinationOverrides(
														draft.destinationOverrides.filter(
															candidate => workflowDestinationKey(candidate.destination) !== key
														)
													);
												}}
											>
												<FiRotateCcw size={13} />
												Reset choice
											</button>
										</div>
									);
								})}
							</div>
						</section>
					) : null}

					{destinations.map(destination => {
						const key = workflowDestinationKey(destination.destination);
						const override = findOverride(draft.destinationOverrides, destination);
						const choices = choicesByDestination.get(key) ?? [];
						const selectedValue = selectionValue(override, destination);
						const directAutomatic =
							(override?.state === WorkflowDestinationOverrideState.Set ? override.direct?.automatic : undefined) ??
							destination.effective.direct?.automatic;
						const canChooseTarget =
							destination.capabilities.setTarget && (choices.length > 0 || destination.capabilities.clear);

						return (
							<section key={key} className="border-base-content/10 bg-base-100 space-y-3 rounded-xl border p-3">
								<div className="flex flex-wrap items-start justify-between gap-2">
									<div className="min-w-0">
										<h2 className="text-sm font-medium">{destination.displayName}</h2>
										<p className="text-base-content/60 mt-1 text-xs">
											Current value: {destination.effective.target?.displayName || 'No callable target'}
											{' · '}
											{valueSourceLabel(destination.effective.source)}
										</p>
									</div>
									<div className="flex flex-wrap gap-1">
										{destination.targetKinds.map(kind => (
											<span key={kind} className="badge badge-ghost badge-sm">
												{participantKindLabel(kind)}
											</span>
										))}
									</div>
								</div>

								{destination.capabilities.setTarget ? (
									<label className="block">
										<span className="text-xs font-medium">Target for the next execution</span>
										<select
											data-disable-chat-shortcuts="true"
											className="select mt-2 w-full rounded-xl"
											value={selectedValue}
											disabled={!canChooseTarget}
											onChange={event => {
												const value = event.currentTarget.value;

												if (value === INHERIT_VALUE) {
													removeOverride(destination);
													return;
												}
												if (value === CLEAR_VALUE) {
													replaceOverride({
														destination: destination.destination,
														state: WorkflowDestinationOverrideState.Clear,
													});
													return;
												}

												const choice = choices.find(candidate => choiceKey(candidate) === value);
												if (!choice) {
													return;
												}

												replaceOverride({
													...(override?.state === WorkflowDestinationOverrideState.Set ? override : {}),
													destination: destination.destination,
													state: WorkflowDestinationOverrideState.Set,
													target: choice.selection,
												});
											}}
										>
											<option value={INHERIT_VALUE}>
												Use {valueSourceLabel(destination.effective.source).toLocaleLowerCase()}
											</option>
											{destination.capabilities.clear ? (
												<option value={CLEAR_VALUE}>Clear saved preference</option>
											) : null}
											{override?.target && !choices.some(choice => choiceKey(choice) === selectedValue) ? (
												<option value={selectedValue}>Unavailable selected target</option>
											) : null}
											{choices.map(choice => (
												<option
													key={choiceKey(choice)}
													value={choiceKey(choice)}
													disabled={choice.availability !== WorkflowOptionAvailability.Available}
												>
													{choice.displayName}
													{choice.availability === WorkflowOptionAvailability.Available ? '' : ' (unavailable)'}
												</option>
											))}
										</select>
									</label>
								) : (
									<p className="text-base-content/60 text-xs">This target is fixed by the selected Workflow.</p>
								)}

								{destination.capabilities.setConfiguration ? (
									<div className="border-base-content/10 bg-base-200/50 space-y-2 rounded-xl border p-2">
										<div>
											<div className="text-xs font-medium">Destination configuration</div>
											<p className="text-base-content/60 mt-1 text-xs">
												Capture the current shared execution settings for this named destination. The backend determines
												which settings apply to the target when it admits work.
											</p>
										</div>
										<div className="flex flex-wrap gap-2">
											<button
												type="button"
												className="btn btn-ghost btn-xs rounded-lg"
												disabled={onEditConfiguration === undefined || capturingDestinationKey !== undefined}
												onClick={() => {
													void onEditConfiguration?.(destination).then(() => {
														onClose();
													});
												}}
											>
												<FiSliders size={13} />
												Edit named settings
											</button>
											<button
												type="button"
												className="btn btn-ghost btn-xs rounded-lg"
												disabled={onCaptureConfiguration === undefined || capturingDestinationKey !== undefined}
												onClick={() => {
													applySharedConfiguration(destination);
												}}
											>
												<FiSliders size={13} />
												{capturingDestinationKey === key
													? 'Capturing settings…'
													: override?.configuration
														? 'Refresh shared settings'
														: 'Apply shared settings'}
											</button>
											{override?.configuration ? (
												<button
													type="button"
													className="btn btn-ghost btn-xs rounded-lg"
													onClick={() => {
														clearDestinationConfiguration(destination);
													}}
												>
													<FiRotateCcw size={13} />
													Remove destination settings
												</button>
											) : null}
										</div>
									</div>
								) : null}

								{destination.capabilities.setDirectSettings ? (
									<div className="space-y-3">
										<label className="flex items-center gap-3 text-sm">
											<input
												type="checkbox"
												className="checkbox checkbox-sm"
												checked={directAutomatic === true}
												onChange={event => {
													const existing =
														override?.state === WorkflowDestinationOverrideState.Set
															? override
															: {
																	destination: destination.destination,
																	state: WorkflowDestinationOverrideState.Set,
																};

													replaceOverride({
														...existing,
														direct: {
															...existing.direct,
															automatic: event.currentTarget.checked,
														},
													});
												}}
											/>
											Run this direct operation automatically when the Workflow permits it
										</label>
										<label className="block">
											<span className="text-xs font-medium">Direct operation arguments</span>
											<textarea
												key={`direct-arguments:${selectionKey}:${key}`}
												data-disable-chat-shortcuts="true"
												className="textarea mt-2 min-h-24 w-full rounded-xl font-mono text-xs"
												defaultValue={directArgumentsText(
													override?.state === WorkflowDestinationOverrideState.Set
														? override.direct?.arguments
														: destination.effective.direct?.arguments
												)}
												onChange={event => {
													setDirectArguments(destination, event.currentTarget.value);
												}}
												placeholder="Optional JSON value or text"
												spellCheck={false}
											/>
											<span className="text-base-content/60 mt-1 block text-xs">
												The backend validates arguments when it admits the direct operation.
											</span>
										</label>
									</div>
								) : null}

								{override ? (
									<div className="flex justify-end">
										<button
											type="button"
											className="btn btn-ghost btn-xs rounded-lg"
											onClick={() => {
												removeOverride(destination);
											}}
										>
											<FiRotateCcw size={13} />
											Reset local change
										</button>
									</div>
								) : null}
							</section>
						);
					})}

					{destinations.length === 0 ? (
						<p className="text-base-content/60 text-sm">
							This Workflow has no named call destinations that can be changed from the composer.
						</p>
					) : null}
				</div>

				<ModalActions>
					<button
						type="button"
						className="btn btn-ghost rounded-xl"
						disabled={draft.destinationOverrides.length === 0}
						onClick={draft.clearDestinationOverrides}
					>
						Reset all local changes
					</button>
					{sessionID && onPersist ? (
						<button
							type="button"
							className="btn btn-neutral rounded-xl"
							disabled={isSaving || draft.destinationOverrides.length === 0}
							onClick={saveAsConversationDefaults}
						>
							<FiCheck size={14} />
							{isSaving ? 'Saving…' : 'Use as conversation defaults'}
						</button>
					) : null}
					<button type="button" className="btn btn-primary rounded-xl" onClick={onClose}>
						<FiSliders size={14} />
						Done
					</button>
				</ModalActions>
			</div>
			<ModalBackdrop enabled />
		</ModalDialog>
	);
}
