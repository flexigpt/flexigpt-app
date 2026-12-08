// oxlint-disable react/set-state-in-effect react-you-might-not-need-an-effect/no-chain-state-updates
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { SessionWorkflowSelection } from '@/spec/session_workflow';
import type { WorkflowEntryDescription, WorkflowEntryInput, WorkflowOption, WorkflowSelection } from '@/spec/workflow';
import { WorkflowAdditionalInputState } from '@/spec/workflow';

import { workflowSessionManagementAPI } from '@/apis/baseapi';

export interface WorkflowComposerInputControl {
	visible: boolean;
	state: WorkflowAdditionalInputState;
	accessibleLabel: string;
	blocksSubmission: boolean;
	hasSubmissionData: boolean;
	allowsEmptySubmission: boolean;
	submitLabel: string;
	open: () => void;
}

export interface WorkflowSessionDraft {
	options: WorkflowOption[];
	entry?: WorkflowEntryDescription;
	selection?: WorkflowSelection;
	selectedOption?: WorkflowOption;
	loading: boolean;
	error?: string;

	data?: unknown;
	inputState: WorkflowAdditionalInputState;
	inputError?: string;
	inputModalOpen: boolean;

	inputControl: WorkflowComposerInputControl;

	selectWorkflow: (selection?: WorkflowSelection) => void;
	selectWorkflowByArtifactID: (artifactID: string) => Promise<boolean>;
	reloadOptions: () => Promise<void>;
	setData: (value: unknown) => void;
	setInputError: (message?: string) => void;
	resetData: () => void;
	openInputModal: () => void;
	closeInputModal: () => void;
	reset: () => void;
	dataForSubmission: (messageText: string) => unknown;
}

function artifactSelectionKey(selection: WorkflowSelection['workflow']): string {
	return [
		selection.rootID,
		selection.artifactID,
		selection.expectedRevision ?? '',
		selection.expectedDigest ?? '',
	].join(':');
}

function selectionKey(selection: WorkflowSelection | undefined): string {
	if (!selection) {
		return 'default';
	}

	const bindingKeys = Object.keys(selection.bindings ?? {}).toSorted();
	const bindingValue = bindingKeys
		.map(key => {
			const binding = selection.bindings?.[key];
			return binding ? `${key}:${artifactSelectionKey(binding)}` : `${key}:`;
		})
		.join('|');

	return `${artifactSelectionKey(selection.workflow)}:${bindingValue}`;
}

function selectionFromOption(option: WorkflowOption): WorkflowSelection {
	return {
		workflow: structuredClone(option.workflow),
	};
}

function selectionFromSnapshot(selection: SessionWorkflowSelection | undefined): WorkflowSelection | undefined {
	if (!selection) {
		return undefined;
	}

	return {
		workflow: {
			rootID: selection.workflow.rootID,
			artifactID: selection.workflow.artifactID,
			expectedRevision: selection.workflow.expectedRevision,
			expectedDigest: selection.workflow.expectedDigest,
		},
		bindings: selection.bindings ? structuredClone(selection.bindings) : undefined,
	};
}

function optionMatchesSelection(option: WorkflowOption, selection: WorkflowSelection | undefined): boolean {
	if (!selection) {
		return false;
	}

	return (
		option.workflow.rootID === selection.workflow.rootID && option.workflow.artifactID === selection.workflow.artifactID
	);
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function descriptionRequiredKeys(description: WorkflowEntryInput | undefined): string[] {
	const schema = description?.schema;
	if (!isRecord(schema) || !Array.isArray(schema.required)) {
		return [];
	}

	return schema.required.filter((value): value is string => typeof value === 'string' && value.trim().length > 0);
}

function validateAdditionalInput(
	description: WorkflowEntryInput | undefined,
	value: unknown,
	parseError: string | undefined,
	origin: 'default' | 'edited' | 'omitted'
): WorkflowAdditionalInputState {
	if (!description?.available) {
		return WorkflowAdditionalInputState.NotRequired;
	}
	if (parseError) {
		return WorkflowAdditionalInputState.Invalid;
	}
	if (value === undefined) {
		return description.required ? WorkflowAdditionalInputState.Incomplete : WorkflowAdditionalInputState.Optional;
	}

	const requiredKeys = descriptionRequiredKeys(description);
	if (requiredKeys.length > 0 && (!isRecord(value) || requiredKeys.some(key => !(key in value)))) {
		return WorkflowAdditionalInputState.Incomplete;
	}

	return origin === 'edited' ? WorkflowAdditionalInputState.Edited : WorkflowAdditionalInputState.Defaulted;
}

function additionalInputAccessibleLabel(state: WorkflowAdditionalInputState): string {
	switch (state) {
		case WorkflowAdditionalInputState.Incomplete:
			return 'Additional input: required values are missing.';
		case WorkflowAdditionalInputState.Invalid:
			return 'Additional input: the entered value is invalid.';
		case WorkflowAdditionalInputState.Defaulted:
			return 'Additional input: using defaults.';
		case WorkflowAdditionalInputState.Edited:
			return 'Additional input: edited.';
		case WorkflowAdditionalInputState.Optional:
			return 'Additional input: optional values are available.';
		case WorkflowAdditionalInputState.Loading:
			return 'Additional input: loading.';
		case WorkflowAdditionalInputState.Unavailable:
			return 'Additional input: unavailable.';
		default:
			return 'Additional input is not required.';
	}
}

function assignPrimaryText(current: unknown, destination: string | undefined, text: string): unknown {
	if (!destination || !text) {
		return current;
	}
	if (destination === '$') {
		return text;
	}

	const result = isRecord(current) ? structuredClone(current) : {};
	const path = destination
		.split('.')
		.map(segment => segment.trim())
		.filter(Boolean);

	if (path.length === 0) {
		return current;
	}

	let cursor: Record<string, unknown> = result;
	for (const segment of path.slice(0, -1)) {
		const child = cursor[segment];
		if (!isRecord(child)) {
			cursor[segment] = {};
		}
		cursor = cursor[segment] as Record<string, unknown>;
	}
	cursor[path.at(-1) as string] = text;
	return result;
}

export function useWorkflowSessionDraft(
	persistedSelection: SessionWorkflowSelection | undefined
): WorkflowSessionDraft {
	const [options, setOptions] = useState<WorkflowOption[]>([]);
	const [explicitSelection, setExplicitSelection] = useState<WorkflowSelection | undefined>();
	const [entry, setEntry] = useState<WorkflowEntryDescription>();
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState<string>();
	const [data, setData] = useState<unknown>();
	const [dataOrigin, setDataOrigin] = useState<'default' | 'edited' | 'omitted'>('omitted');
	const [inputError, setInputError] = useState<string>();
	const [inputModalOpen, setInputModalOpen] = useState(false);
	const requestGeneration = useRef(0);
	const persistedKeyRef = useRef('');

	const persisted = selectionFromSnapshot(persistedSelection);
	const effectiveSelection = explicitSelection ?? persisted;
	const effectiveKey = selectionKey(effectiveSelection);

	const reloadOptions = useCallback(async (): Promise<void> => {
		try {
			const value = await workflowSessionManagementAPI.listWorkflowOptions();
			setOptions(value);
			setError(undefined);
		} catch (cause: unknown) {
			setError(cause instanceof Error ? cause.message : 'Workflow discovery is unavailable.');
		}
	}, []);

	useEffect(() => {
		const persistedKey = selectionKey(persisted);
		if (persistedKeyRef.current === persistedKey) {
			return;
		}

		persistedKeyRef.current = persistedKey;
		// oxlint-disable-next-line react-you-might-not-need-an-effect/no-adjust-state-on-prop-change
		setExplicitSelection(undefined);
	}, [persisted]);

	useEffect(() => {
		void reloadOptions();
	}, [reloadOptions]);

	useEffect(() => {
		const generation = requestGeneration.current + 1;
		requestGeneration.current = generation;
		setLoading(true);
		setError(undefined);
		setEntry(undefined);
		setInputError(undefined);
		setData(undefined);
		setDataOrigin('omitted');

		void workflowSessionManagementAPI
			.getWorkflowEntryDescription({
				selection: effectiveSelection,
			})
			.then(description => {
				if (requestGeneration.current !== generation) {
					return;
				}

				setEntry(description);
				const input = description.input;
				if (input?.available && input.defaultValue !== undefined) {
					setData(structuredClone(input.defaultValue));
					setDataOrigin('default');
				}
			})
			.catch((cause: unknown) => {
				if (requestGeneration.current !== generation) {
					return;
				}
				setError(cause instanceof Error ? cause.message : 'The selected Workflow is unavailable.');
			})
			.finally(() => {
				if (requestGeneration.current === generation) {
					setLoading(false);
				}
			});
	}, [effectiveKey, effectiveSelection]);

	const selectedOption = useMemo(() => {
		return options.find(option => optionMatchesSelection(option, effectiveSelection));
	}, [effectiveSelection, options]);

	const inputState = useMemo(
		() =>
			loading && entry === undefined
				? WorkflowAdditionalInputState.Loading
				: error
					? WorkflowAdditionalInputState.Unavailable
					: validateAdditionalInput(entry?.input, data, inputError, dataOrigin),
		[data, dataOrigin, entry, error, inputError, loading]
	);

	const selectWorkflow = useCallback((selection?: WorkflowSelection) => {
		setExplicitSelection(selection ? structuredClone(selection) : undefined);
	}, []);

	const selectWorkflowByArtifactID = useCallback(
		async (artifactID: string): Promise<boolean> => {
			const normalized = artifactID.trim();
			if (!normalized) {
				setExplicitSelection(undefined);
				await reloadOptions();
				return true;
			}

			const available = options.length > 0 ? options : await workflowSessionManagementAPI.listWorkflowOptions();

			const match = available.find(option => option.workflow.artifactID === normalized);
			if (!match) {
				setError('The requested Workflow is not available.');
				return false;
			}

			setOptions(available);
			setExplicitSelection(selectionFromOption(match));
			return true;
		},
		[options, reloadOptions]
	);

	const resetData = useCallback(() => {
		const input = entry?.input;
		setInputError(undefined);
		if (input?.defaultValue !== undefined) {
			setData(structuredClone(input.defaultValue));
			setDataOrigin('default');
			return;
		}
		setData(undefined);
		setDataOrigin('omitted');
	}, [entry?.input]);

	const reset = useCallback(() => {
		setExplicitSelection(undefined);
		setInputModalOpen(false);
		setInputError(undefined);
		setData(undefined);
		setDataOrigin('omitted');
	}, []);

	const dataForSubmission = useCallback(
		(messageText: string): unknown => {
			if (!entry?.input?.available) {
				return undefined;
			}
			return assignPrimaryText(data, entry.input.primaryTextDestination, messageText);
		},
		[data, entry]
	);

	const inputControl = useMemo<WorkflowComposerInputControl>(() => {
		const visible = entry?.input?.available === true;
		const blocksSubmission =
			inputState === WorkflowAdditionalInputState.Loading ||
			inputState === WorkflowAdditionalInputState.Unavailable ||
			inputState === WorkflowAdditionalInputState.Incomplete ||
			inputState === WorkflowAdditionalInputState.Invalid;

		return {
			visible,
			state: inputState,
			accessibleLabel: additionalInputAccessibleLabel(inputState),
			blocksSubmission,
			hasSubmissionData: data !== undefined,
			allowsEmptySubmission:
				visible &&
				!entry?.input?.required &&
				data === undefined &&
				inputState === WorkflowAdditionalInputState.Optional,
			submitLabel:
				selectedOption?.isDefault === true || effectiveSelection === undefined ? 'Send message' : 'Start execution',
			open: () => {
				setInputModalOpen(true);
			},
		};
	}, [
		data,
		effectiveSelection,
		entry?.input?.required,
		entry?.input?.available,
		inputState,
		selectedOption?.isDefault,
	]);

	return {
		options,
		entry,
		selection: effectiveSelection,
		selectedOption,
		loading,
		error,
		data,
		inputState,
		inputError,
		inputModalOpen,
		inputControl,
		selectWorkflow,
		selectWorkflowByArtifactID,
		reloadOptions,
		setData: value => {
			setData(value);
			setDataOrigin('edited');
			setInputError(undefined);
		},
		setInputError,
		resetData,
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
