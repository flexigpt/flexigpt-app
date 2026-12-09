// oxlint-disable react/set-state-in-effect react-you-might-not-need-an-effect/no-chain-state-updates
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type {
	WorkflowCatalogOption,
	WorkflowEntryDescription,
	WorkflowEntryInput,
	WorkflowSelectionRequest,
} from '@/spec/workflow';
import { UIWorkflowAdditionalInputState } from '@/spec/workflow';

import { workflowSessionManagementAPI } from '@/apis/baseapi';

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

export interface WorkflowSessionDraft {
	options: WorkflowCatalogOption[];
	entry?: WorkflowEntryDescription;
	selection?: WorkflowSelectionRequest;
	selectedOption?: WorkflowCatalogOption;
	loading: boolean;
	error?: string;

	data?: unknown;
	inputState: UIWorkflowAdditionalInputState;
	inputError?: string;
	inputModalOpen: boolean;

	inputControl: WorkflowComposerInputControl;

	selectWorkflow: (selection?: WorkflowSelectionRequest) => void;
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

function artifactSelectionKey(selection: WorkflowSelectionRequest['workflow']): string {
	return [
		selection.rootID,
		selection.artifactID,
		selection.expectedRevision ?? '',
		selection.expectedDigest ?? '',
	].join(':');
}

function selectionKey(selection: WorkflowSelectionRequest | undefined): string {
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

function selectionFromOption(option: WorkflowCatalogOption): WorkflowSelectionRequest {
	return {
		workflow: structuredClone(option.workflow),
	};
}

function selectionFromSnapshot(selection: WorkflowSelectionRequest | undefined): WorkflowSelectionRequest | undefined {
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

function optionMatchesSelection(
	option: WorkflowCatalogOption,
	selection: WorkflowSelectionRequest | undefined
): boolean {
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
): UIWorkflowAdditionalInputState {
	if (!description?.available) {
		return UIWorkflowAdditionalInputState.NotRequired;
	}
	if (parseError) {
		return UIWorkflowAdditionalInputState.Invalid;
	}
	if (value === undefined) {
		return description.required ? UIWorkflowAdditionalInputState.Incomplete : UIWorkflowAdditionalInputState.Optional;
	}

	const requiredKeys = descriptionRequiredKeys(description);
	if (requiredKeys.length > 0 && (!isRecord(value) || requiredKeys.some(key => !(key in value)))) {
		return UIWorkflowAdditionalInputState.Incomplete;
	}

	return origin === 'edited' ? UIWorkflowAdditionalInputState.Edited : UIWorkflowAdditionalInputState.Defaulted;
}

function additionalInputAccessibleLabel(state: UIWorkflowAdditionalInputState): string {
	switch (state) {
		case UIWorkflowAdditionalInputState.Incomplete:
			return 'Additional input: required values are missing.';
		case UIWorkflowAdditionalInputState.Invalid:
			return 'Additional input: the entered value is invalid.';
		case UIWorkflowAdditionalInputState.Defaulted:
			return 'Additional input: using defaults.';
		case UIWorkflowAdditionalInputState.Edited:
			return 'Additional input: edited.';
		case UIWorkflowAdditionalInputState.Optional:
			return 'Additional input: optional values are available.';
		case UIWorkflowAdditionalInputState.Loading:
			return 'Additional input: loading.';
		case UIWorkflowAdditionalInputState.Unavailable:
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
	persistedSelection: WorkflowSelectionRequest | undefined
): WorkflowSessionDraft {
	const [options, setOptions] = useState<WorkflowCatalogOption[]>([]);
	const [explicitSelection, setExplicitSelection] = useState<WorkflowSelectionRequest | undefined>();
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
				? UIWorkflowAdditionalInputState.Loading
				: error
					? UIWorkflowAdditionalInputState.Unavailable
					: validateAdditionalInput(entry?.input, data, inputError, dataOrigin),
		[data, dataOrigin, entry, error, inputError, loading]
	);

	const selectWorkflow = useCallback((selection?: WorkflowSelectionRequest) => {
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
			inputState === UIWorkflowAdditionalInputState.Loading ||
			inputState === UIWorkflowAdditionalInputState.Unavailable ||
			inputState === UIWorkflowAdditionalInputState.Incomplete ||
			inputState === UIWorkflowAdditionalInputState.Invalid;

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
				inputState === UIWorkflowAdditionalInputState.Optional,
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
