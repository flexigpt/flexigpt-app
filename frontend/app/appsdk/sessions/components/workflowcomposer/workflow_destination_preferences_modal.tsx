import { useEffect, useMemo, useState } from 'react';
import { LuCheck, LuRotateCcw, LuSlidersHorizontal } from 'react-icons/lu';

import { workflowSessionAppAPI } from '@/appsdk/app/spec/appapi';
import { ModalActions } from '@/appsdk/app/components/modal/modal_actions';
import { ModalBackdrop } from '@/appsdk/app/components/modal/modal_backdrop';
import { ModalDialog } from '@/appsdk/app/components/modal/modal_dialog';
import { ModalHeader } from '@/appsdk/app/components/modal/modal_header';
import { Dropdown } from '@/appsdk/app/components/patterns/dropdown';

import type { SessionInvocationDefaultsOverride } from '@/appsdk/sessions/spec/base';
import type { SessionID } from '@/appsdk/sessions/spec/base_core';
import type {
	WorkflowDestinationOptionRequest,
	WorkflowDestinationOverride,
	WorkflowDestinationTargetChoice,
	WorkflowEntryDestination,
	WorkflowSelectionRequest,
} from '@/appsdk/sessions/spec/workflow_base';
import {
	workflowDestinationKey,
	WorkflowDestinationOverrideState,
	WorkflowDestinationValueSource,
	WorkflowOptionAvailability,
	WorkflowParticipantKind,
	workflowSelectionKey,
} from '@/appsdk/sessions/spec/workflow_base';
import type { WorkflowSessionDraft } from '@/appsdk/sessions/components/workflowcomposer/hooks/use_workflow_draft';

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

function targetKey(selection: WorkflowDestinationTargetChoice['selection']): string {
	return `${selection.rootID}:${selection.artifactID}`;
}

function choiceKey(choice: WorkflowDestinationTargetChoice): string {
	return targetKey(choice.selection);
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
	return source === WorkflowDestinationValueSource.Preference ? 'Saved conversation choice' : 'Workflow choice';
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

function selectionValue(override: WorkflowDestinationOverride | undefined): string {
	if (override?.state === WorkflowDestinationOverrideState.Clear) {
		return CLEAR_VALUE;
	}
	if (override?.target) {
		return targetKey(override.target);
	}
	return INHERIT_VALUE;
}

function destinationTargetItems(
	destination: WorkflowEntryDestination,
	choices: WorkflowDestinationTargetChoice[],
	override: WorkflowDestinationOverride | undefined
): Record<string, { isEnabled: boolean; displayName: string }> {
	const inheritedName = destination.effective.target?.displayName;
	const items: Record<string, { isEnabled: boolean; displayName: string }> = {
		[INHERIT_VALUE]: {
			isEnabled: true,
			displayName: inheritedName ? `Use current choice: ${inheritedName}` : 'Use workflow choice',
		},
	};

	if (destination.capabilities.clear) {
		items[CLEAR_VALUE] = {
			isEnabled: true,
			displayName: 'Clear saved conversation choice',
		};
	}

	for (const choice of choices) {
		items[choiceKey(choice)] = {
			isEnabled: choice.availability === WorkflowOptionAvailability.Available,
			displayName: choice.displayName,
		};
	}

	if (override?.target && !items[targetKey(override.target)]) {
		items[targetKey(override.target)] = {
			isEnabled: false,
			displayName: 'Saved choice unavailable',
		};
	}

	return items;
}

export interface WorkflowDestinationPreferencesModalProps {
	isOpen: boolean;
	sessionID?: SessionID;
	draft: WorkflowSessionDraft;
	onPersist?: (selection: WorkflowSelectionRequest, overrides: WorkflowDestinationOverride[]) => Promise<void>;
	onCaptureConfiguration?: () => Promise<SessionInvocationDefaultsOverride | undefined>;
	onEditConfiguration?: (destination: WorkflowEntryDestination) => Promise<void>;
	embedded?: boolean;
	onClose: () => void;
}

export function WorkflowDestinationPreferencesModal({
	isOpen,
	sessionID,
	draft,
	onPersist,
	onCaptureConfiguration,
	onEditConfiguration,
	embedded = false,
	onClose,
}: WorkflowDestinationPreferencesModalProps) {
	const [loadedChoiceState, setLoadedChoiceState] = useState<LoadedDestinationChoices>({
		key: '',
		values: {},
	});
	const [isSaving, setIsSaving] = useState(false);
	const [capturingDestinationKey, setCapturingDestinationKey] = useState<string>();
	const [actionError, setActionError] = useState<string>();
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

		void workflowSessionAppAPI
			.listWorkflowTargetCandidates()
			.then(candidates =>
				Promise.allSettled(
					optionRequests.map(async request => ({
						key: request.key,
						choices: await workflowSessionAppAPI.listWorkflowDestinationOptions({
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

	const applySharedConfiguration = async (destination: WorkflowEntryDestination) => {
		const key = workflowDestinationKey(destination.destination);
		if (!onCaptureConfiguration || capturingDestinationKey !== undefined) {
			return;
		}

		setCapturingDestinationKey(key);
		try {
			setActionError(undefined);
			const configuration = await onCaptureConfiguration();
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
		} catch (error) {
			setActionError(error instanceof Error ? error.message : 'Response settings could not be captured.');
		} finally {
			setCapturingDestinationKey(current => (current === key ? undefined : current));
		}
	};

	const saveAsConversationDefaults = async () => {
		if (!sessionID || !onPersist || isSaving || draft.destinationOverrides.length === 0) {
			return;
		}

		const savedSelectionKey = workflowSelectionKey(selection);
		const savedOverrides = structuredClone(draft.destinationOverrides);
		setIsSaving(true);
		setActionError(undefined);
		try {
			await onPersist(selection, savedOverrides);
			await draft.refreshEntryDescription();
			draft.clearSavedDestinationOverrides(savedOverrides, savedSelectionKey);
		} catch (error) {
			setActionError(error instanceof Error ? error.message : 'Destination preferences could not be saved.');
		} finally {
			setIsSaving(false);
		}
	};

	const settingsActions = (
		<>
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
					<LuCheck size={14} />
					{isSaving ? 'Saving…' : 'Remember for this conversation'}
				</button>
			) : null}
		</>
	);
	const content = (
		<section
			className={
				embedded
					? 'border-base-content/10 bg-base-100 space-y-4 rounded-xl border p-3'
					: 'modal-box bg-base-200 flex max-h-[85vh] max-w-3xl flex-col overflow-hidden rounded-2xl p-0'
			}
		>
			{embedded ? (
				<div>
					<h2 className="text-sm font-medium">Step choices</h2>
					<p className="text-base-content/60 mt-1 text-xs">Choose who handles each step in the next run.</p>
				</div>
			) : (
				<ModalHeader
					title="Step choices"
					description="Choose who handles each step the next time you run this workflow."
					onClose={onClose}
				/>
			)}

			<div className={embedded ? 'space-y-4' : 'min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-6'}>
				{actionError ? <div className="alert alert-error rounded-xl text-sm">{actionError}</div> : null}
				<p className="text-base-content/70 text-xs">
					Use Reset to return to the current workflow choice. Clear removes a saved conversation choice.
				</p>

				{unavailableOverrides.length > 0 ? (
					<section className="border-warning/30 bg-warning/10 space-y-2 rounded-xl border p-3">
						<div className="flex flex-wrap items-start justify-between gap-2">
							<div>
								<h2 className="text-sm font-medium">Choices that need attention</h2>
								<p className="text-base-content/70 mt-1 text-xs">
									Some saved choices are no longer available. Reset them before starting another run.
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
											<div className="text-xs font-medium">Unavailable choice {index + 1}</div>
											<div className="text-base-content/60 mt-1 text-xs">
												This saved choice cannot be used by the selected workflow.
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
											<LuRotateCcw size={13} />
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
					const selectedValue = selectionValue(override);
					const directAutomatic =
						(override?.state === WorkflowDestinationOverrideState.Set ? override.direct?.automatic : undefined) ??
						destination.effective.direct?.automatic;
					const targetItems = destinationTargetItems(destination, choices, override);
					const canChooseTarget =
						destination.capabilities.setTarget && (choices.length > 0 || destination.capabilities.clear);

					return (
						<section key={key} className="border-base-content/10 bg-base-100 space-y-3 rounded-xl border p-3">
							<div className="flex flex-wrap items-start justify-between gap-2">
								<div className="min-w-0">
									<h2 className="text-sm font-medium">{destination.displayName}</h2>
									<p className="text-base-content/60 mt-1 text-xs">
										Currently using: {destination.effective.target?.displayName || 'No available choice'}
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
								<div className="block">
									<span className="text-xs font-medium">Use for the next run</span>
									<div className="mt-2">
										<Dropdown<string>
											dropdownItems={targetItems}
											orderedKeys={[
												INHERIT_VALUE,
												...(destination.capabilities.clear ? [CLEAR_VALUE] : []),
												...choices.map(c => {
													return choiceKey(c);
												}),
											]}
											selectedKey={selectedValue}
											disabled={!canChooseTarget}
											filterDisabled={false}
											inlineMenu
											maxMenuHeight={240}
											title={`Choose ${destination.displayName}`}
											getDisplayName={k => targetItems[k]?.displayName ?? 'Choose an option'}
											onChange={value => {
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
										/>
									</div>
								</div>
							) : (
								<p className="text-base-content/60 text-xs">This step is fixed by the workflow.</p>
							)}

							{destination.capabilities.setConfiguration ? (
								<div className="border-base-content/10 bg-base-200/50 space-y-2 rounded-xl border p-2">
									<div>
										<div className="text-xs font-medium">Custom response settings</div>
										<p className="text-base-content/60 mt-1 text-xs">
											Use the current response settings for this step only.
										</p>
									</div>
									<div className="flex flex-wrap gap-2">
										<button
											type="button"
											className="btn btn-ghost btn-xs rounded-lg"
											disabled={onEditConfiguration === undefined || capturingDestinationKey !== undefined}
											onClick={() => {
												void onEditConfiguration?.(destination).catch((error: unknown) => {
													setActionError(
														error instanceof Error ? error.message : 'Custom settings could not be opened.'
													);
												});
											}}
										>
											<LuSlidersHorizontal size={13} />
											Customize settings
										</button>
										<button
											type="button"
											className="btn btn-ghost btn-xs rounded-lg"
											disabled={onCaptureConfiguration === undefined || capturingDestinationKey !== undefined}
											onClick={() => {
												void applySharedConfiguration(destination);
											}}
										>
											<LuSlidersHorizontal size={13} />
											{capturingDestinationKey === key
												? 'Saving settings…'
												: override?.configuration
													? 'Refresh settings'
													: 'Use current settings'}
										</button>
										{override?.configuration ? (
											<button
												type="button"
												className="btn btn-ghost btn-xs rounded-lg"
												onClick={() => {
													clearDestinationConfiguration(destination);
												}}
											>
												<LuRotateCcw size={13} />
												Remove custom settings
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
										Run this step automatically when the workflow allows it
									</label>
									<label className="block">
										<span className="text-xs font-medium">Step options</span>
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
											Use this only when this step needs custom input.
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
										<LuRotateCcw size={13} />
										Reset this choice
									</button>
								</div>
							) : null}
						</section>
					);
				})}

				{destinations.length === 0 ? (
					<p className="text-base-content/60 text-sm">This workflow has no step choices to change.</p>
				) : null}
			</div>
			{embedded ? (
				<div className="flex flex-wrap justify-end gap-2 border-t pt-3">{settingsActions}</div>
			) : (
				<ModalActions>
					{settingsActions}
					<button type="button" className="btn btn-primary rounded-xl" onClick={onClose}>
						<LuSlidersHorizontal size={14} />
						Done
					</button>
				</ModalActions>
			)}
		</section>
	);

	if (embedded) {
		return content;
	}

	return (
		<ModalDialog isOpen onClose={onClose}>
			{content}
			<ModalBackdrop enabled />
		</ModalDialog>
	);
}
