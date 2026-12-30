import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { workflowAppAPI, workflowSessionAppAPI } from '@/appsdk/app/spec/appapi';

import type { ArtifactRef } from '@/appsdk/artifacts/spec/artifact';

import type { SessionID } from '@/appsdk/sessions/spec/base_core';
import type { UIWorkflowAdditionalInputValidation } from '@/appsdk/sessions/spec/ui_workflow';
import type { WorkflowEntryDescription, WorkflowSubmissionLimits } from '@/appsdk/sessions/spec/workflow';
import type {
	WorkflowCatalogOption,
	WorkflowDestinationOverride,
	WorkflowSelectionRequest,
} from '@/appsdk/sessions/spec/workflow_base';
import { SessionRuntimeEventKind } from '@/appsdk/sessions/spec/base';
import { UIWorkflowAdditionalInputState, UIWorkflowInputOrigin } from '@/appsdk/sessions/spec/ui_workflow';
import { WorkflowEntryPresentationMode } from '@/appsdk/sessions/spec/workflow';
import {
	WorkflowBindingTargetFamily,
	WorkflowOptionAvailability,
	workflowSelectionKey,
} from '@/appsdk/sessions/spec/workflow_base';
import {
	deriveWorkflowAdditionalInputState,
	workflowDataForSubmission,
	workflowHasAdditionalInput,
	workflowInputJSON,
} from '@/appsdk/sessions/components/workflowcomposer/workflow_input';
import { compactWorkflowSubmissionLimits } from '@/appsdk/sessions/components/workflowcomposer/workflow_limits';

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
	/**
	 * When true, `selection: undefined` explicitly restores no Workflow.
	 * Older snapshots retain the previous fallback behavior.
	 */
	selectionExplicit?: boolean;
	data?: unknown;
	rawData: string;
	selectionChanged: boolean;
	origin: UIWorkflowInputOrigin;
	destinationOverrides: WorkflowDestinationOverride[];
	limits?: WorkflowSubmissionLimits;
}

export interface WorkflowSessionDraft {
	options: WorkflowCatalogOption[];
	getDraftRevision: () => number;
	entry?: WorkflowEntryDescription;
	selection?: WorkflowSelectionRequest;
	selectedOption?: WorkflowCatalogOption;
	selectionIsPersisted: boolean;
	submissionSelection?: WorkflowSelectionRequest;
	loading: boolean;
	limits?: WorkflowSubmissionLimits;
	setLimits: (limits?: WorkflowSubmissionLimits) => void;
	destinationOverrides: WorkflowDestinationOverride[];
	setDestinationOverrides: (overrides: WorkflowDestinationOverride[]) => void;
	error?: string;
	data?: unknown;
	rawData: string;
	inputState: UIWorkflowAdditionalInputState;
	inputError?: string;
	inputModalOpen: boolean;
	inputControl: WorkflowComposerInputControl;
	selectWorkflow: (selection?: WorkflowSelectionRequest) => void;
	selectWorkflowByArtifact: (workflow?: ArtifactRef, agent?: ArtifactRef) => Promise<boolean>;
	reloadOptions: () => Promise<void>;
	refreshEntryDescription: () => Promise<void>;
	setData: (value: unknown) => void;
	setRawData: (value: string) => void;
	restoreData: (value: unknown) => void;
	resetData: () => void;
	captureSnapshot: () => WorkflowSessionDraftSnapshot;
	restoreSnapshot: (snapshot: WorkflowSessionDraftSnapshot) => void;
	clearSubmissionDraft: () => void;
	restoreDestinationOverrides: (overrides: WorkflowDestinationOverride[]) => void;
	clearDestinationOverrides: () => void;
	clearSavedDestinationOverrides: (saved: WorkflowDestinationOverride[], expectedSelectionKey: string) => void;
	openInputModal: () => void;
	closeInputModal: () => void;
	reset: () => void;
	dataForSubmission: (text?: string) => unknown;
}

interface WorkflowSelectionDraft {
	selection?: WorkflowSelectionRequest;
}

interface WorkflowDescriptionState {
	key: string;
	entry?: WorkflowEntryDescription;
	error?: string;
}

interface WorkflowInputDraft {
	key: string;
	value?: unknown;
	raw: string;
	origin: UIWorkflowInputOrigin;
}

function optionMatches(option: WorkflowCatalogOption, selection: WorkflowSelectionRequest | undefined): boolean {
	return (
		selection !== undefined &&
		option.workflow.rootID === selection.workflow.rootID &&
		option.workflow.artifactID === selection.workflow.artifactID
	);
}

function draftInputKey(selection: WorkflowSelectionRequest | undefined, resetGeneration: number): string {
	return JSON.stringify([
		workflowSelectionKey(selection ? { workflow: selection.workflow } : undefined),
		resetGeneration,
	]);
}

function emptyInputDraft(key: string): WorkflowInputDraft {
	return {
		key,
		raw: '',
		origin: UIWorkflowInputOrigin.Omitted,
	};
}

function inputLabel(state: UIWorkflowAdditionalInputState): string {
	switch (state) {
		case UIWorkflowAdditionalInputState.Defaulted:
			return 'Additional input uses workflow defaults.';
		case UIWorkflowAdditionalInputState.Edited:
			return 'Additional input is edited.';
		case UIWorkflowAdditionalInputState.Optional:
			return 'Additional input is optional.';
		case UIWorkflowAdditionalInputState.Unavailable:
			return 'Workflow input details are unavailable. Submission remains backend-validated.';
		default:
			return 'Additional input is not required.';
	}
}

export function useWorkflowSessionDraft(
	persistedSelection: WorkflowSelectionRequest | undefined,
	sessionID?: SessionID
): WorkflowSessionDraft {
	const [options, setOptions] = useState<WorkflowCatalogOption[]>([]);
	const [catalogError, setCatalogError] = useState<string>();
	const [optionsLoading, setOptionsLoading] = useState(false);
	const [localSelection, setLocalSelection] = useState<WorkflowSelectionDraft>();
	const [description, setDescription] = useState<WorkflowDescriptionState>({ key: '' });
	const [inputDraft, setInputDraft] = useState<WorkflowInputDraft>(() => emptyInputDraft(''));
	const [inputModalOpen, setInputModalOpen] = useState(false);
	const [destinationOverrides, setDestinationOverridesState] = useState<WorkflowDestinationOverride[]>([]);
	const [limits, setLimitsState] = useState<WorkflowSubmissionLimits>();
	const [resetGeneration, setResetGeneration] = useState(0);

	const inputDraftRef = useRef(inputDraft);
	const entryRequestRef = useRef(0);
	const catalogRequestRef = useRef(0);
	const requestedSelectionRef = useRef<WorkflowSelectionRequest | undefined>(undefined);
	const draftRevisionRef = useRef(0);
	const getDraftRevision = useCallback(() => draftRevisionRef.current, []);

	const persistedKey = workflowSelectionKey(persistedSelection);
	const localSelectionApplies = localSelection !== undefined;
	const requestedSelection = localSelectionApplies ? localSelection?.selection : persistedSelection;
	const requestedKey = workflowSelectionKey(requestedSelection);
	const inputKey = draftInputKey(requestedSelection, resetGeneration);
	const descriptionKey = JSON.stringify([sessionID ?? '', requestedKey]);

	const entry = description.key === descriptionKey ? description.entry : undefined;
	const entryError = description.key === descriptionKey ? description.error : undefined;
	const entryLoading = description.key !== descriptionKey;
	const currentDraft = inputDraft.key === inputKey ? inputDraft : emptyInputDraft(inputKey);

	useLayoutEffect(() => {
		requestedSelectionRef.current = requestedSelection;
	}, [requestedSelection]);

	const commitInput = useCallback((next: WorkflowInputDraft) => {
		inputDraftRef.current = next;
		setInputDraft(next);
	}, []);

	const loadOptions = useCallback(async (): Promise<void> => {
		const request = ++catalogRequestRef.current;
		setOptionsLoading(true);

		try {
			const next = await workflowAppAPI.listWorkflowOptions();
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

	const refreshEntryDescription = useCallback(async (): Promise<void> => {
		const request = ++entryRequestRef.current;
		const selection = requestedSelectionRef.current ? structuredClone(requestedSelectionRef.current) : undefined;

		try {
			const next = await workflowSessionAppAPI.getWorkflowEntryDescription({
				...(sessionID ? { sessionID } : {}),
				...(selection ? { selection } : {}),
			});
			if (entryRequestRef.current !== request) {
				return;
			}

			setDescription({ key: descriptionKey, entry: next });
			if (inputDraftRef.current.key !== inputKey) {
				const value = next.input?.defaultValue;
				commitInput({
					key: inputKey,
					...(value === undefined ? {} : { value: structuredClone(value) }),
					raw: workflowInputJSON(value),
					origin: value === undefined ? UIWorkflowInputOrigin.Omitted : UIWorkflowInputOrigin.Default,
				});
			}
		} catch (error) {
			if (entryRequestRef.current === request) {
				setDescription({
					key: descriptionKey,
					error: error instanceof Error ? error.message : 'The selected workflow is unavailable.',
				});
			}
			throw error;
		}
	}, [commitInput, descriptionKey, inputKey, sessionID]);

	useEffect(() => {
		const timer = window.setTimeout(() => {
			void loadOptions();
		}, 0);

		return () => {
			window.clearTimeout(timer);
			catalogRequestRef.current += 1;
		};
	}, [loadOptions]);

	useEffect(() => {
		if (!sessionID) {
			return;
		}
		let active = true;
		let queued = false;
		const unsubscribe = workflowSessionAppAPI.observeRuntimeSession(sessionID, event => {
			if (
				queued ||
				(event.kind !== SessionRuntimeEventKind.SessionChanged &&
					event.kind !== SessionRuntimeEventKind.RecoveryApplied)
			) {
				return;
			}
			queued = true;
			queueMicrotask(() => {
				queued = false;
				if (active) {
					void refreshEntryDescription().catch(() => undefined);
				}
			});
		});
		return () => {
			active = false;
			unsubscribe();
		};
	}, [refreshEntryDescription, sessionID]);

	useEffect(() => {
		void refreshEntryDescription().catch(() => undefined);
		return () => {
			entryRequestRef.current += 1;
		};
	}, [refreshEntryDescription]);

	const selection = useMemo(
		() =>
			requestedSelection ??
			(entry
				? {
						workflow: structuredClone(entry.workflow.workflow),
					}
				: undefined),
		[entry, requestedSelection]
	);

	const selectedOption = entry?.workflow ?? options.find(option => optionMatches(option, requestedSelection));
	const entryInput = entry?.input;
	const hasAdditionalInput = workflowHasAdditionalInput(entryInput);
	const baseValidation: UIWorkflowAdditionalInputValidation =
		entryError || entry?.workflow.availability === WorkflowOptionAvailability.Unavailable
			? {
					state: UIWorkflowAdditionalInputState.Unavailable,
					error: entryError ?? entry?.workflow.availabilityReason ?? 'The workflow is unavailable.',
				}
			: entryLoading
				? {
						state: UIWorkflowAdditionalInputState.NotRequired,
					}
				: deriveWorkflowAdditionalInputState(entryInput, currentDraft.origin);

	const setLimits = useCallback((next: WorkflowSubmissionLimits | undefined) => {
		draftRevisionRef.current += 1;
		setLimitsState(compactWorkflowSubmissionLimits(next));
	}, []);

	const selectWorkflow = useCallback(
		(next?: WorkflowSelectionRequest) => {
			draftRevisionRef.current += 1;
			if (workflowSelectionKey(next) === persistedKey) {
				setLocalSelection(undefined);
			} else {
				setLocalSelection(next ? { selection: structuredClone(next) } : {});
			}
			setInputModalOpen(false);
		},
		[persistedKey]
	);

	const selectWorkflowByArtifact = useCallback(
		async (workflow: ArtifactRef | undefined, agent?: ArtifactRef): Promise<boolean> => {
			const available = options.length > 0 ? options : await workflowAppAPI.listWorkflowOptions();
			const option = workflow
				? available.find(
						value => value.workflow.rootID === workflow.rootID && value.workflow.artifactID === workflow.artifactID
					)
				: undefined;

			if (workflow && (!option || option.availability !== WorkflowOptionAvailability.Available)) {
				setCatalogError('The requested workflow is unavailable.');
				return false;
			}

			setOptions(available);
			const nextSelection = option ? { workflow: option.workflow } : undefined;

			if (!agent) {
				selectWorkflow(nextSelection);
				return true;
			}

			const nextEntry = await workflowAppAPI.getWorkflowEntryDescription(
				nextSelection ? { selection: nextSelection } : {}
			);
			const agentBindings = nextEntry.bindings.filter(
				binding => binding.targetFamily === WorkflowBindingTargetFamily.Agent && binding.allowReplacement
			);

			if (agentBindings.length !== 1) {
				setCatalogError('Choose the intended Agent role in workflow settings.');
				return false;
			}

			selectWorkflow({
				workflow: nextEntry.workflow.workflow,
				bindings: {
					[agentBindings[0].key]: agent,
				},
			});
			return true;
		},
		[options, selectWorkflow]
	);

	const reloadOptions = useCallback(async () => {
		await Promise.all([loadOptions(), refreshEntryDescription()]);
	}, [loadOptions, refreshEntryDescription]);

	const setData = useCallback(
		(value: unknown) => {
			draftRevisionRef.current += 1;
			commitInput({
				key: inputKey,
				...(value === undefined ? {} : { value }),
				raw: workflowInputJSON(value),
				origin: value === undefined ? UIWorkflowInputOrigin.Omitted : UIWorkflowInputOrigin.Edited,
			});
		},
		[commitInput, inputKey]
	);

	const setRawData = useCallback(
		(raw: string) => {
			draftRevisionRef.current += 1;
			if (!raw.trim()) {
				commitInput({ ...emptyInputDraft(inputKey), raw });
				return;
			}

			let value: unknown = raw;
			try {
				value = JSON.parse(raw);
			} catch {
				// Preserve the authored input. Backend admission validates it.
			}

			commitInput({
				key: inputKey,
				value,
				raw,
				origin: UIWorkflowInputOrigin.Edited,
			});
		},
		[commitInput, inputKey]
	);

	const restoreData = useCallback(
		(value: unknown) => {
			setData(value);
		},
		[setData]
	);

	const resetData = useCallback(() => {
		draftRevisionRef.current += 1;
		const value = entry?.input?.defaultValue;
		commitInput({
			key: inputKey,
			...(value === undefined ? {} : { value: structuredClone(value) }),
			raw: workflowInputJSON(value),
			origin: value === undefined ? UIWorkflowInputOrigin.Omitted : UIWorkflowInputOrigin.Default,
		});
	}, [commitInput, entry?.input?.defaultValue, inputKey]);

	const captureSnapshot = useCallback((): WorkflowSessionDraftSnapshot => {
		const draft = inputDraftRef.current.key === inputKey ? inputDraftRef.current : emptyInputDraft(inputKey);

		return {
			...(selection ? { selection: structuredClone(selection) } : {}),
			selectionExplicit: true,
			selectionChanged: localSelectionApplies && requestedKey !== persistedKey,
			...(draft.value === undefined ? {} : { data: structuredClone(draft.value) }),
			rawData: draft.raw,
			origin: draft.origin,
			destinationOverrides: structuredClone(destinationOverrides),
			...(limits ? { limits: structuredClone(limits) } : {}),
		};
	}, [destinationOverrides, inputKey, limits, localSelectionApplies, persistedKey, requestedKey, selection]);

	const restoreSnapshot = useCallback(
		(snapshot: WorkflowSessionDraftSnapshot) => {
			draftRevisionRef.current += 1;
			const nextSelection =
				snapshot.selectionExplicit === true
					? snapshot.selection
						? structuredClone(snapshot.selection)
						: undefined
					: snapshot.selection
						? structuredClone(snapshot.selection)
						: persistedSelection;
			const nextKey = workflowSelectionKey(nextSelection);
			const nextInputKey = draftInputKey(nextSelection, resetGeneration);

			commitInput({
				key: nextInputKey,
				...(snapshot.data === undefined ? {} : { value: structuredClone(snapshot.data) }),
				raw: snapshot.rawData,
				origin: snapshot.origin,
			});
			setLocalSelection(nextKey === persistedKey ? undefined : nextSelection ? { selection: nextSelection } : {});
			setDestinationOverridesState(structuredClone(snapshot.destinationOverrides));
			setLimitsState(compactWorkflowSubmissionLimits(snapshot.limits));
			setInputModalOpen(false);
		},
		[commitInput, persistedKey, persistedSelection, resetGeneration]
	);

	const setDestinationOverrides = useCallback((overrides: WorkflowDestinationOverride[]) => {
		draftRevisionRef.current += 1;
		setDestinationOverridesState(structuredClone(overrides));
	}, []);

	const restoreDestinationOverrides = useCallback(
		(overrides: WorkflowDestinationOverride[]) => {
			setDestinationOverrides(overrides);
		},
		[setDestinationOverrides]
	);

	const clearDestinationOverrides = useCallback(() => {
		draftRevisionRef.current += 1;
		setDestinationOverridesState([]);
	}, []);

	const clearSavedDestinationOverrides = useCallback(
		(saved: WorkflowDestinationOverride[], expectedSelectionKey: string) => {
			if (workflowSelectionKey(requestedSelectionRef.current) !== expectedSelectionKey) {
				return;
			}

			draftRevisionRef.current += 1;
			const savedByKey = new Map(
				saved.map(override => [JSON.stringify(override.destination), JSON.stringify(override)] as const)
			);
			setDestinationOverridesState(current =>
				current.filter(override => {
					const key = JSON.stringify(override.destination);
					return savedByKey.get(key) !== JSON.stringify(override);
				})
			);
		},
		[]
	);

	const clearSubmissionDraft = useCallback(() => {
		resetData();
		setDestinationOverridesState([]);
		setLimitsState(undefined);
		setInputModalOpen(false);
	}, [resetData]);

	const reset = useCallback(() => {
		draftRevisionRef.current += 1;
		setLocalSelection(undefined);
		setInputModalOpen(false);
		commitInput(emptyInputDraft(''));
		setDestinationOverridesState([]);
		setLimitsState(undefined);
		setResetGeneration(value => value + 1);
	}, [commitInput]);

	const dataForSubmission = useCallback(
		(text?: string): unknown => {
			const draft = inputDraftRef.current.key === inputKey ? inputDraftRef.current : emptyInputDraft(inputKey);
			return workflowDataForSubmission(entry?.input, draft.value, text);
		},
		[entry?.input, inputKey]
	);

	const inputControl = useMemo<WorkflowComposerInputControl>(
		() => ({
			visible: Boolean(entryError) || entryInput?.available === false || hasAdditionalInput,
			state: baseValidation.state,
			accessibleLabel: inputLabel(baseValidation.state),
			// The composer does not preflight or reject workflow data. Submit
			// is the single backend admission boundary.
			blocksSubmission: false,
			hasSubmissionData: hasAdditionalInput && currentDraft.value !== undefined,
			allowsEmptySubmission:
				entry?.presentation.mode === WorkflowEntryPresentationMode.WorkflowEntryPresentationModeProcessLaunch &&
				entryInput?.available !== false,
			submitLabel:
				entry?.presentation.mode === WorkflowEntryPresentationMode.WorkflowEntryPresentationModeProcessLaunch
					? 'Start workflow'
					: 'Send message',
			open: () => {
				setInputModalOpen(true);
			},
		}),
		[
			baseValidation.state,
			currentDraft.value,
			entry?.presentation.mode,
			entryError,
			entryInput?.available,
			hasAdditionalInput,
		]
	);

	return {
		options,
		getDraftRevision,
		entry,
		selection,
		selectedOption,
		selectionIsPersisted: sessionID !== undefined,
		submissionSelection: localSelectionApplies ? localSelection?.selection : undefined,
		loading: optionsLoading || entryLoading,
		limits,
		setLimits,
		destinationOverrides,
		setDestinationOverrides,
		error: entryError ?? catalogError,
		data: currentDraft.value,
		rawData: currentDraft.raw,
		inputState: baseValidation.state,
		inputError: baseValidation.error,
		inputModalOpen,
		inputControl,
		selectWorkflow,
		selectWorkflowByArtifact,
		reloadOptions,
		refreshEntryDescription,
		setData,
		setRawData,
		restoreData,
		resetData,
		captureSnapshot,
		restoreSnapshot,
		clearSubmissionDraft,
		restoreDestinationOverrides,
		clearDestinationOverrides,
		clearSavedDestinationOverrides,
		openInputModal: () => {
			setInputModalOpen(true);
		},
		closeInputModal: () => {
			setInputModalOpen(false);
		},
		reset,
		dataForSubmission,
	};
}
