import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import type { ArtifactRef } from '@/spec/artifact';
import type { SessionID } from '@/spec/session/base_core';
import type { UIWorkflowAdditionalInputValidation } from '@/spec/session/ui_workflow';
import type { WorkflowSubmissionLimits } from '@/spec/session/workflow';
import type {
	WorkflowBindingDescriptor,
	WorkflowCatalogOption,
	WorkflowDestinationOverride,
	WorkflowDestinationRef,
	WorkflowEntryDescription,
	WorkflowSelectionRequest,
} from '@/spec/session/workflow_base';
import { UIWorkflowAdditionalInputState, UIWorkflowInputOrigin } from '@/spec/session/ui_workflow';
import { WorkflowBindingTargetFamily, WorkflowOptionAvailability } from '@/spec/session/workflow_base';

import { workflowSessionManagementAPI } from '@/apis/baseapi';

import {
	clearWorkflowDestinationOverride,
	removeWorkflowDestinationOverride,
	replaceWorkflowDestinationOverride,
} from '@/chats/workflowsession/workflow_destination_overrides';
import {
	deriveWorkflowAdditionalInputState,
	workflowHasAdditionalInput,
	workflowInputJSON,
	workflowInputWithPrimaryText,
	workflowSelectionKey,
} from '@/chats/workflowsession/workflow_input';

export interface WorkflowComposerInputControl {
	visible: boolean;
	state: UIWorkflowAdditionalInputState;
	accessibleLabel: string;
	blocksSubmission: boolean;
	hasSubmissionData: boolean;
	allowsEmptySubmission: boolean;
	submitLabel: string;
	open: () => void;
}

export interface WorkflowSessionDraftSnapshot {
	selection?: WorkflowSelectionRequest;
	data?: unknown;
	rawData: string;
	selectionChanged: boolean;
	origin: UIWorkflowInputOrigin;
	parseError?: string;
	destinationOverrides: WorkflowDestinationOverride[];
	limits?: WorkflowSubmissionLimits;
}

export interface WorkflowSessionDraft {
	options: WorkflowCatalogOption[];
	entry?: WorkflowEntryDescription;
	selection?: WorkflowSelectionRequest;
	selectedOption?: WorkflowCatalogOption;
	/**
	 * A local selection change that must be carried by the next admission.
	 */
	submissionSelection?: WorkflowSelectionRequest;
	loading: boolean;
	agentBinding?: WorkflowBindingDescriptor;
	agentSelectionLabel: string;
	requiresModel?: boolean;
	modelRequirementLoading: boolean;
	limits?: WorkflowSubmissionLimits;
	setLimits: (limits?: WorkflowSubmissionLimits) => void;
	destinationOverrides: WorkflowDestinationOverride[];
	agentSelectionHelp: string;
	error?: string;
	data?: unknown;
	rawData: string;
	inputState: UIWorkflowAdditionalInputState;
	inputError?: string;
	inputModalOpen: boolean;
	inputControl: WorkflowComposerInputControl;
	selectWorkflow: (selection?: WorkflowSelectionRequest) => void;
	selectWorkflowByArtifactID: (artifactID: string, agent?: ArtifactRef) => Promise<boolean>;
	reloadOptions: () => Promise<void>;
	setData: (value: unknown) => void;
	setRawData: (value: string) => void;
	restoreData: (value: unknown) => void;
	resetData: () => void;
	setDestinationOverride: (override: WorkflowDestinationOverride) => void;
	clearDestinationOverride: (destination: WorkflowDestinationRef) => void;
	removeDestinationOverride: (destination: WorkflowDestinationRef) => void;
	captureSnapshot: () => WorkflowSessionDraftSnapshot;
	restoreSnapshot: (snapshot: WorkflowSessionDraftSnapshot) => void;
	clearSubmissionDraft: () => void;
	restoreDestinationOverrides: (overrides: WorkflowDestinationOverride[]) => void;
	clearDestinationOverrides: () => void;
	openInputModal: () => void;
	closeInputModal: () => void;
	reset: () => void;
	validateInput: () => UIWorkflowAdditionalInputValidation;
	dataForSubmission: (messageText: string) => unknown;
}

interface WorkflowSelectionDraft {
	baseKey: string;
	selection?: WorkflowSelectionRequest;
}

interface WorkflowDescriptionState {
	key: string;
	entry?: WorkflowEntryDescription;
	error?: string;
}

interface WorkflowAgentSelectionPresentation {
	binding?: WorkflowBindingDescriptor;
	label: string;
	help: string;
}

interface WorkflowInputDraft {
	key: string;
	value?: unknown;
	raw: string;
	origin: UIWorkflowInputOrigin;
	parseError?: string;
}

interface WorkflowModelRequirement {
	key: string;
	loading: boolean;
	requiresModel?: boolean;
}

function optionMatches(option: WorkflowCatalogOption, selection: WorkflowSelectionRequest | undefined): boolean {
	return (
		selection !== undefined &&
		option.workflow.rootID === selection.workflow.rootID &&
		option.workflow.artifactID === selection.workflow.artifactID
	);
}

function inputLabel(validation: UIWorkflowAdditionalInputValidation): string {
	switch (validation.state) {
		case UIWorkflowAdditionalInputState.Incomplete:
		case UIWorkflowAdditionalInputState.Invalid:
			return `Additional input: ${validation.error ?? 'correction is required.'}`;
		case UIWorkflowAdditionalInputState.Defaulted:
			return 'Additional input: using defaults.';
		case UIWorkflowAdditionalInputState.Edited:
			return 'Additional input: edited.';
		case UIWorkflowAdditionalInputState.Optional:
			return 'Additional input: optional values are available.';
		case UIWorkflowAdditionalInputState.Loading:
			return 'Workflow input requirements are loading.';
		case UIWorkflowAdditionalInputState.Unavailable:
			return 'Workflow input requirements are unavailable. Open to retry.';
		default:
			return 'Additional input is not required.';
	}
}

function workflowAgentSelectionPresentation(
	entry: WorkflowEntryDescription | undefined,
	loading: boolean,
	error: string | undefined
): WorkflowAgentSelectionPresentation {
	if (loading) {
		return {
			label: 'Agent role loading',
			help: 'The selected Workflow is loading its Agent-role declaration.',
		};
	}

	if (error || !entry) {
		return {
			label: 'Agent role unavailable',
			help: error ?? 'The selected Workflow could not describe its Agent-role declaration.',
		};
	}

	const agentParticipants = entry.bindings.filter(
		binding => binding.targetFamily === WorkflowBindingTargetFamily.Agent
	);
	const replaceableParticipants = agentParticipants.filter(binding => binding.allowReplacement);

	if (replaceableParticipants.length === 1) {
		const binding = replaceableParticipants[0];
		return {
			binding,
			label: binding.effective?.displayName || binding.displayName || 'Agent',
			help: `Agent selection applies to ${binding.displayName || 'the declared Agent role'} for the next execution.`,
		};
	}

	if (replaceableParticipants.length > 1) {
		return {
			label: 'Multiple Agent roles',
			help: 'Open Workflow bindings to inspect and select each declared Agent role.',
		};
	}

	return {
		label: agentParticipants.length > 0 ? 'Agent fixed by Workflow' : 'No Agent role',
		help:
			agentParticipants.length > 0
				? 'This Workflow fixes its Agent target and does not expose an Agent replacement in this composer.'
				: 'This Workflow has no Agent role for this submission.',
	};
}

function emptyInputDraft(key: string): WorkflowInputDraft {
	return {
		key,
		raw: '',
		origin: UIWorkflowInputOrigin.Omitted,
	};
}

export function useWorkflowSessionDraft(
	persistedSelection: WorkflowSelectionRequest | undefined,
	messageText: string,
	sessionID?: SessionID
): WorkflowSessionDraft {
	const [options, setOptions] = useState<WorkflowCatalogOption[]>([]);
	const [catalogError, setCatalogError] = useState<string>();
	const [optionsLoading, setOptionsLoading] = useState(false);
	const [localSelection, setLocalSelection] = useState<WorkflowSelectionDraft>();
	const [description, setDescription] = useState<WorkflowDescriptionState>({ key: '' });
	const [inputDraft, setInputDraft] = useState<WorkflowInputDraft>(() => emptyInputDraft(''));
	const [modelRequirement, setModelRequirement] = useState<WorkflowModelRequirement>({
		key: '',
		loading: false,
	});
	const [inputModalOpen, setInputModalOpen] = useState(false);
	const [destinationOverrides, setDestinationOverrides] = useState<WorkflowDestinationOverride[]>([]);
	const [limits, setLimits] = useState<WorkflowSubmissionLimits>();
	const [entryRefresh, setEntryRefresh] = useState(0);
	const [resetGeneration, setResetGeneration] = useState(0);
	const [snapshotRestoreVersion, setSnapshotRestoreVersion] = useState(0);
	const inputDraftRef = useRef(inputDraft);
	const entryRequestRef = useRef(0);
	const catalogRequestRef = useRef(0);
	const pendingSnapshotRestoreRef = useRef<{ key: string; snapshot: WorkflowSessionDraftSnapshot } | undefined>(
		undefined
	);

	const persistedKey = workflowSelectionKey(persistedSelection);
	const localSelectionApplies = localSelection?.baseKey === persistedKey;
	const requestedSelection = localSelectionApplies ? localSelection?.selection : persistedSelection;
	const requestedKey = workflowSelectionKey(requestedSelection);
	const submissionSelection = localSelectionApplies ? localSelection?.selection : undefined;
	const inputSelectionKey = workflowSelectionKey(
		requestedSelection ? { workflow: requestedSelection.workflow } : undefined
	);
	const draftKey = JSON.stringify([sessionID ?? '', inputSelectionKey, resetGeneration]);
	const descriptionKey = JSON.stringify([draftKey, requestedKey, entryRefresh]);
	const entry = description.key === descriptionKey ? description.entry : undefined;
	const entryError = description.key === descriptionKey ? description.error : undefined;
	const entryLoading = description.key !== descriptionKey;
	const agentSelection = workflowAgentSelectionPresentation(entry, entryLoading, entryError);
	const currentDraft = inputDraft.key === draftKey ? inputDraft : emptyInputDraft(draftKey);
	const modelRequirementKey = JSON.stringify([
		sessionID ?? '',
		requestedKey,
		workflowInputJSON(currentDraft.value),
		JSON.stringify(destinationOverrides),
		JSON.stringify(limits),
		entryRefresh,
	]);
	const modelRequirementLoading =
		entryLoading || modelRequirement.key !== modelRequirementKey || modelRequirement.loading;
	const requiresModel = modelRequirement.key === modelRequirementKey ? modelRequirement.requiresModel : undefined;

	const commitInput = useCallback((next: WorkflowInputDraft) => {
		inputDraftRef.current = next;
		setInputDraft(next);
	}, []);

	const loadOptions = useCallback(async (): Promise<void> => {
		const request = ++catalogRequestRef.current;
		setOptionsLoading(true);
		try {
			const next = await workflowSessionManagementAPI.listWorkflowOptions();
			if (catalogRequestRef.current !== request) {
				return;
			}
			setOptions(next);
			setCatalogError(undefined);
		} catch (error) {
			if (catalogRequestRef.current === request) {
				setCatalogError(error instanceof Error ? error.message : 'Workflow discovery is unavailable.');
			}
		} finally {
			if (catalogRequestRef.current === request) {
				setOptionsLoading(false);
			}
		}
	}, []);

	useEffect(() => {
		// oxlint-disable-next-line react/set-state-in-effect
		void loadOptions();
		return () => {
			catalogRequestRef.current += 1;
		};
	}, [loadOptions]);

	useEffect(() => {
		const request = ++entryRequestRef.current;
		void workflowSessionManagementAPI
			.getWorkflowEntryDescription({
				sessionID,
				selection: requestedSelection,
			})
			.then(next => {
				if (entryRequestRef.current !== request) {
					return;
				}
				setDescription({ key: descriptionKey, entry: next });
				if (inputDraftRef.current.key !== draftKey) {
					const value = next.input?.defaultValue;
					commitInput({
						key: draftKey,
						value: value === undefined ? undefined : structuredClone(value),
						raw: workflowInputJSON(value),
						origin: value === undefined ? UIWorkflowInputOrigin.Omitted : UIWorkflowInputOrigin.Default,
					});
				}
			})
			.catch((error: unknown) => {
				if (entryRequestRef.current === request) {
					setDescription({
						key: descriptionKey,
						error: error instanceof Error ? error.message : 'The selected Workflow is unavailable.',
					});
				}
			});

		return () => {
			entryRequestRef.current += 1;
		};
		// The key contains the complete selection, pins, bindings, Session, and reset generation.
		// oxlint-disable-next-line react/exhaustive-deps
	}, [descriptionKey, commitInput]);

	useEffect(() => {
		if (entryLoading || entryError || !entry || entry.workflow.availability !== WorkflowOptionAvailability.Available) {
			// oxlint-disable-next-line react/set-state-in-effect
			setModelRequirement({
				key: modelRequirementKey,
				loading: false,
			});
			return;
		}

		let active = true;

		setModelRequirement({
			key: modelRequirementKey,
			loading: true,
		});

		/*
		 * The backend owns target classification. This preview consumes only
		 * the backend-projected model-required capability. Submit still performs
		 * the authoritative preparation with its complete invocation configuration.
		 */
		void workflowSessionManagementAPI
			.prepareWorkflowSubmission({
				...(sessionID ? { sessionID } : {}),
				input: currentDraft.value === undefined ? {} : { data: currentDraft.value },
				...(requestedSelection ? { workflowSelection: requestedSelection } : {}),
				...(limits ? { limits } : {}),
				...(destinationOverrides.length > 0 ? { destinationOverrides } : {}),
			})
			.then(summary => {
				if (active) {
					setModelRequirement({
						key: modelRequirementKey,
						loading: false,
						requiresModel: summary.destinations.some(destination => destination.capabilities.modelRequired),
					});
				}
			})
			.catch(() => {
				if (active) {
					setModelRequirement({
						key: modelRequirementKey,
						loading: false,
					});
				}
			});

		return () => {
			active = false;
		};
	}, [
		currentDraft.value,
		destinationOverrides,
		entry,
		entryError,
		entryLoading,
		limits,
		modelRequirementKey,
		requestedSelection,
		sessionID,
	]);

	useLayoutEffect(() => {
		const pending = pendingSnapshotRestoreRef.current;

		if (!pending || pending.key !== requestedKey) {
			return;
		}

		commitInput({
			key: draftKey,
			value: pending.snapshot.data === undefined ? undefined : structuredClone(pending.snapshot.data),
			raw: pending.snapshot.rawData,
			origin: pending.snapshot.origin,
			...(pending.snapshot.parseError ? { parseError: pending.snapshot.parseError } : {}),
		});
		pendingSnapshotRestoreRef.current = undefined;
	}, [commitInput, draftKey, requestedKey, snapshotRestoreVersion]);

	const selectedOption = entry?.workflow ?? options.find(option => optionMatches(option, requestedSelection));
	const selection = useMemo(
		() => requestedSelection ?? (entry ? { workflow: structuredClone(entry.workflow.workflow) } : undefined),
		[entry, requestedSelection]
	);

	const validateValue = useCallback(
		(text: string): UIWorkflowAdditionalInputValidation => {
			if (entryLoading) {
				return { state: UIWorkflowAdditionalInputState.Loading };
			}
			if (entryError || entry?.workflow.availability !== WorkflowOptionAvailability.Available) {
				return {
					state: UIWorkflowAdditionalInputState.Unavailable,
					error: entryError ?? entry?.workflow.availabilityReason ?? 'The Workflow is unavailable.',
				};
			}
			const draft = inputDraftRef.current.key === draftKey ? inputDraftRef.current : emptyInputDraft(draftKey);
			try {
				const mapped = workflowInputWithPrimaryText(entry.input, draft.value, text);
				return deriveWorkflowAdditionalInputState(entry.input, mapped, draft.origin, draft.parseError);
			} catch (error) {
				return {
					state: UIWorkflowAdditionalInputState.Invalid,
					error: error instanceof Error ? error.message : 'The primary-text mapping is invalid.',
				};
			}
		},
		[draftKey, entry, entryError, entryLoading]
	);

	// oxlint-disable-next-line react/refs
	const validation = validateValue(messageText);
	let submissionData: unknown;
	try {
		submissionData = workflowInputWithPrimaryText(entry?.input, currentDraft.value, messageText);
	} catch {
		submissionData = undefined;
	}

	const selectWorkflow = useCallback(
		(next?: WorkflowSelectionRequest) => {
			if (workflowSelectionKey(next) === persistedKey) {
				setLocalSelection(undefined);
			} else {
				setLocalSelection({
					baseKey: persistedKey,
					selection: next ? structuredClone(next) : undefined,
				});
			}
			setInputModalOpen(false);
		},
		[persistedKey]
	);

	const reloadOptions = useCallback(async () => {
		setEntryRefresh(value => value + 1);
		await loadOptions();
	}, [loadOptions]);

	const selectWorkflowByArtifactID = useCallback(
		async (artifactID: string, agent?: ArtifactRef): Promise<boolean> => {
			const available = options.length > 0 ? options : await workflowSessionManagementAPI.listWorkflowOptions();
			const matches = artifactID.trim()
				? available.filter(option => option.workflow.artifactID === artifactID.trim())
				: [];
			if (
				artifactID.trim() &&
				(matches.length !== 1 || matches[0].availability !== WorkflowOptionAvailability.Available)
			) {
				setCatalogError(
					matches.length > 1 ? 'The starter Workflow selection is ambiguous.' : 'The requested Workflow is unavailable.'
				);
				return false;
			}
			setOptions(available);
			const nextSelection = matches[0] ? { workflow: matches[0].workflow } : undefined;
			if (agent) {
				const nextEntry = await workflowSessionManagementAPI.getWorkflowEntryDescription({
					selection: nextSelection,
				});
				const agentBindings = nextEntry.bindings.filter(
					binding => binding.targetFamily === WorkflowBindingTargetFamily.Agent && binding.allowReplacement
				);
				if (agentBindings.length !== 1) {
					setCatalogError('Choose the intended Agent role under Workflow bindings.');
					return false;
				}
				selectWorkflow({
					workflow: nextEntry.workflow.workflow,
					bindings: { [agentBindings[0].key]: agent },
				});
				return true;
			}
			selectWorkflow(nextSelection);
			return true;
		},
		[options, selectWorkflow]
	);

	const setData = useCallback(
		(value: unknown) => {
			commitInput({
				key: draftKey,
				value,
				raw: workflowInputJSON(value),
				origin: value === undefined ? UIWorkflowInputOrigin.Omitted : UIWorkflowInputOrigin.Edited,
			});
		},
		[commitInput, draftKey]
	);

	const restoreData = useCallback(
		(value: unknown) => {
			commitInput({
				key: draftKey,
				value,
				raw: workflowInputJSON(value),
				origin: value === undefined ? UIWorkflowInputOrigin.Omitted : UIWorkflowInputOrigin.Edited,
			});
		},
		[commitInput, draftKey]
	);

	const setDestinationOverride = useCallback((override: WorkflowDestinationOverride) => {
		setDestinationOverrides(previous => replaceWorkflowDestinationOverride(previous, override));
	}, []);

	const clearDestinationOverride = useCallback((destination: WorkflowDestinationRef) => {
		setDestinationOverrides(previous =>
			replaceWorkflowDestinationOverride(previous, clearWorkflowDestinationOverride(destination))
		);
	}, []);

	const removeDestinationOverride = useCallback((destination: WorkflowDestinationRef) => {
		setDestinationOverrides(previous => removeWorkflowDestinationOverride(previous, destination));
	}, []);

	const captureSnapshot = useCallback((): WorkflowSessionDraftSnapshot => {
		const draft = inputDraftRef.current.key === draftKey ? inputDraftRef.current : emptyInputDraft(draftKey);

		return {
			...(selection ? { selection: structuredClone(selection) } : {}),
			selectionChanged: localSelectionApplies && localSelection !== undefined,
			...(draft.value === undefined ? {} : { data: structuredClone(draft.value) }),
			rawData: draft.raw,
			origin: draft.origin,
			...(draft.parseError ? { parseError: draft.parseError } : {}),
			destinationOverrides: structuredClone(destinationOverrides),
			...(limits ? { limits: structuredClone(limits) } : {}),
		};
	}, [destinationOverrides, draftKey, limits, localSelection, localSelectionApplies, selection]);

	const restoreSnapshot = useCallback(
		(snapshot: WorkflowSessionDraftSnapshot) => {
			const nextSelection = snapshot.selection ? structuredClone(snapshot.selection) : undefined;
			const nextKey = workflowSelectionKey(nextSelection);

			pendingSnapshotRestoreRef.current = {
				key: nextKey,
				snapshot: structuredClone(snapshot),
			};
			setSnapshotRestoreVersion(version => version + 1);
			setLocalSelection(
				nextKey === persistedKey
					? undefined
					: {
							baseKey: persistedKey,
							selection: nextSelection,
						}
			);
			setDestinationOverrides(structuredClone(snapshot.destinationOverrides));
			setLimits(snapshot.limits === undefined ? undefined : structuredClone(snapshot.limits));
			setInputModalOpen(false);
		},
		[persistedKey]
	);

	const restoreDestinationOverrides = useCallback((overrides: WorkflowDestinationOverride[]) => {
		setDestinationOverrides(overrides);
	}, []);

	const clearDestinationOverrides = useCallback(() => {
		setDestinationOverrides([]);
	}, []);

	const setRawData = useCallback(
		(raw: string) => {
			if (!raw.trim()) {
				commitInput({ ...emptyInputDraft(draftKey), raw });
				return;
			}
			try {
				const value: unknown = JSON.parse(raw);
				commitInput({
					key: draftKey,
					value,
					raw,
					origin: UIWorkflowInputOrigin.Edited,
				});
			} catch {
				const previous = inputDraftRef.current;
				commitInput({
					key: draftKey,
					value: previous.key === draftKey ? previous.value : undefined,
					raw,
					origin: UIWorkflowInputOrigin.Edited,
					parseError: 'Additional input must contain valid JSON.',
				});
			}
		},
		[commitInput, draftKey]
	);

	const resetData = useCallback(() => {
		const value = entry?.input?.defaultValue;
		commitInput({
			key: draftKey,
			value: value === undefined ? undefined : structuredClone(value),
			raw: workflowInputJSON(value),
			origin: value === undefined ? UIWorkflowInputOrigin.Omitted : UIWorkflowInputOrigin.Default,
		});
	}, [commitInput, draftKey, entry?.input?.defaultValue]);

	const clearSubmissionDraft = useCallback(() => {
		resetData();
		setDestinationOverrides([]);
		setLimits(undefined);
		setInputModalOpen(false);
	}, [resetData]);

	const reset = useCallback(() => {
		setLocalSelection({ baseKey: persistedKey });
		setInputModalOpen(false);
		commitInput(emptyInputDraft(''));
		setDestinationOverrides([]);
		setLimits(undefined);
		setResetGeneration(value => value + 1);
		pendingSnapshotRestoreRef.current = undefined;
	}, [commitInput, persistedKey]);

	const dataForSubmission = useCallback(
		(text: string): unknown => {
			const result = validateValue(text);

			if (result.state === UIWorkflowAdditionalInputState.Loading) {
				return undefined;
			}
			if (
				result.state === UIWorkflowAdditionalInputState.Unavailable ||
				result.state === UIWorkflowAdditionalInputState.Incomplete ||
				result.state === UIWorkflowAdditionalInputState.Invalid
			) {
				throw new Error(result.error ?? inputLabel(result));
			}
			const draft = inputDraftRef.current.key === draftKey ? inputDraftRef.current : emptyInputDraft(draftKey);
			return workflowInputWithPrimaryText(entry?.input, draft.value, text);
		},
		[draftKey, entry?.input, validateValue]
	);

	const inputControl = useMemo<WorkflowComposerInputControl>(() => {
		const entryInput = entry?.input;
		const hasUnavailableEntryInput = entryInput?.available === false;
		const hasAdditionalBusinessInput = workflowHasAdditionalInput(entry?.input);
		const blocksSubmission =
			validation.state === UIWorkflowAdditionalInputState.Unavailable ||
			validation.state === UIWorkflowAdditionalInputState.Loading ||
			validation.state === UIWorkflowAdditionalInputState.Invalid;

		// `required` is an entry-description fact used for presentation. The
		// backend prepares the complete input, attachments, bindings, and
		// invocation before it decides whether admission is valid.
		return {
			visible: entryLoading || Boolean(entryError) || hasUnavailableEntryInput || hasAdditionalBusinessInput,
			state: validation.state,
			accessibleLabel: inputLabel(validation),
			blocksSubmission,
			hasSubmissionData: hasAdditionalBusinessInput && submissionData !== undefined,
			allowsEmptySubmission:
				!blocksSubmission && (entryInput === undefined || (entryInput.available && entryInput.schema !== true)),
			submitLabel: hasAdditionalBusinessInput || entry?.input?.available === false ? 'Start execution' : 'Send message',
			open: () => {
				setInputModalOpen(true);
			},
		};
	}, [entry, entryError, submissionData, validation, entryLoading]);

	return {
		options,
		entry,
		selection,
		selectedOption,
		submissionSelection,
		loading: optionsLoading || entryLoading,
		agentBinding: agentSelection.binding,
		agentSelectionLabel: agentSelection.label,
		requiresModel,
		modelRequirementLoading,
		limits,
		setLimits,
		destinationOverrides,
		agentSelectionHelp: agentSelection.help,
		error: entryError ?? catalogError,
		data: currentDraft.value,
		rawData: currentDraft.raw,
		inputState: validation.state,
		inputError: validation.error,
		inputModalOpen,
		inputControl,
		selectWorkflow,
		selectWorkflowByArtifactID,
		reloadOptions,
		setData,
		setRawData,
		restoreData,
		resetData,
		setDestinationOverride,
		clearDestinationOverride,
		removeDestinationOverride,
		captureSnapshot,
		restoreSnapshot,
		clearSubmissionDraft,
		restoreDestinationOverrides,
		clearDestinationOverrides,
		openInputModal: () => {
			setInputModalOpen(true);
		},
		closeInputModal: () => {
			setInputModalOpen(false);
		},
		reset,
		validateInput: () => validateValue(messageText),
		dataForSubmission,
	};
}
