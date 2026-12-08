// oxlint-disable react/set-state-in-effect react-you-might-not-need-an-effect/no-chain-state-updates
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { WorkflowSessionSelection, WorkflowSessionSelectionRequest } from '@/spec/workflowsession';
import type {
	WorkflowSessionCatalogOption,
	WorkflowSessionEntryDescription,
	WorkflowSessionEntryInput,
} from '@/spec/workflowsession_catalog';
import { WorkflowSessionAdditionalInputState } from '@/spec/workflowsession_catalog';

import { workflowSessionManagementAPI } from '@/apis/baseapi';

export interface WorkflowComposerInputControl {
	visible: boolean;
	state: WorkflowSessionAdditionalInputState;
	accessibleLabel: string;
	blocksSubmission: boolean;
	hasSubmissionData: boolean;
	allowsEmptySubmission: boolean;
	submitLabel: string;
	open: () => void;
}

export interface WorkflowSessionDraft {
	options: WorkflowSessionCatalogOption[];
	entry?: WorkflowSessionEntryDescription;
	selection?: WorkflowSessionSelectionRequest;
	selectedOption?: WorkflowSessionCatalogOption;
	loading: boolean;
	error?: string;

	data?: unknown;
	inputState: WorkflowSessionAdditionalInputState;
	inputError?: string;
	inputModalOpen: boolean;

	inputControl: WorkflowComposerInputControl;

	selectWorkflow: (selection?: WorkflowSessionSelectionRequest) => void;
	selectWorkflowByArtifactID: (artifactID: string) => Promise<boolean>;
	setData: (value: unknown) => void;
	setInputError: (message?: string) => void;
	resetData: () => void;
	openInputModal: () => void;
	closeInputModal: () => void;
	reset: () => void;
	dataForSubmission: (messageText: string) => unknown;
}

function selectionKey(selection: WorkflowSessionSelectionRequest | undefined): string {
	if (!selection) {
		return 'default';
	}

	const bindingKeys = Object.keys(selection.bindings ?? {}).toSorted();
	const bindingValue = bindingKeys
		.map(key => {
			const binding = selection.bindings?.[key];
			return `${key}:${binding?.rootID ?? ''}:${binding?.artifactID ?? ''}`;
		})
		.join('|');

	return `${selection.workflow.rootID}:${selection.workflow.artifactID}:${bindingValue}`;
}

function selectionFromSnapshot(
	selection: WorkflowSessionSelection | undefined
): WorkflowSessionSelectionRequest | undefined {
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

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function descriptionRequiredKeys(description: WorkflowSessionEntryInput | undefined): string[] {
	const schema = description?.schema;
	if (!isRecord(schema) || !Array.isArray(schema.required)) {
		return [];
	}

	return schema.required.filter((value): value is string => typeof value === 'string' && value.trim().length > 0);
}

function validateAdditionalInput(
	description: WorkflowSessionEntryInput | undefined,
	value: unknown,
	parseError: string | undefined,
	origin: 'default' | 'edited' | 'omitted'
): WorkflowSessionAdditionalInputState {
	if (!description?.available) {
		return WorkflowSessionAdditionalInputState.NotRequired;
	}
	if (parseError) {
		return WorkflowSessionAdditionalInputState.Invalid;
	}
	if (value === undefined) {
		return description.required
			? WorkflowSessionAdditionalInputState.Incomplete
			: WorkflowSessionAdditionalInputState.Optional;
	}

	const requiredKeys = descriptionRequiredKeys(description);
	if (requiredKeys.length > 0 && (!isRecord(value) || requiredKeys.some(key => !(key in value)))) {
		return WorkflowSessionAdditionalInputState.Incomplete;
	}

	return origin === 'edited'
		? WorkflowSessionAdditionalInputState.Edited
		: WorkflowSessionAdditionalInputState.Defaulted;
}

function additionalInputAccessibleLabel(state: WorkflowSessionAdditionalInputState): string {
	switch (state) {
		case WorkflowSessionAdditionalInputState.Incomplete:
			return 'Additional input: required values are missing.';
		case WorkflowSessionAdditionalInputState.Invalid:
			return 'Additional input: the entered value is invalid.';
		case WorkflowSessionAdditionalInputState.Defaulted:
			return 'Additional input: using defaults.';
		case WorkflowSessionAdditionalInputState.Edited:
			return 'Additional input: edited.';
		case WorkflowSessionAdditionalInputState.Optional:
			return 'Additional input: optional values are available.';
		case WorkflowSessionAdditionalInputState.Loading:
			return 'Additional input: loading.';
		case WorkflowSessionAdditionalInputState.Unavailable:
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
	persistedSelection: WorkflowSessionSelection | undefined
): WorkflowSessionDraft {
	const [options, setOptions] = useState<WorkflowSessionCatalogOption[]>([]);
	const [explicitSelection, setExplicitSelection] = useState<WorkflowSessionSelectionRequest | undefined>();
	const [entry, setEntry] = useState<WorkflowSessionEntryDescription>();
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
		let cancelled = false;

		void workflowSessionManagementAPI
			.listWorkflowOptions()
			.then(value => {
				if (!cancelled) {
					setOptions(value);
				}
			})
			.catch((cause: unknown) => {
				if (!cancelled) {
					setError(cause instanceof Error ? cause.message : 'Workflow discovery is unavailable.');
				}
			});

		return () => {
			cancelled = true;
		};
	}, []);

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
		const key = selectionKey(effectiveSelection);
		return options.find(option => selectionKey(option.selection) === key);
	}, [effectiveSelection, options]);

	const inputState = useMemo(
		() =>
			loading && entry === undefined
				? WorkflowSessionAdditionalInputState.Loading
				: error
					? WorkflowSessionAdditionalInputState.Unavailable
					: validateAdditionalInput(entry?.input, data, inputError, dataOrigin),
		[data, dataOrigin, entry, error, inputError, loading]
	);

	const selectWorkflow = useCallback((selection?: WorkflowSessionSelectionRequest) => {
		setExplicitSelection(selection ? structuredClone(selection) : undefined);
	}, []);

	const selectWorkflowByArtifactID = useCallback(
		async (artifactID: string): Promise<boolean> => {
			const normalized = artifactID.trim();
			if (!normalized) {
				return true;
			}

			const available = options.length > 0 ? options : await workflowSessionManagementAPI.listWorkflowOptions();

			const match = available.find(option => option.selection.workflow.artifactID === normalized);
			if (!match) {
				setError('The requested Workflow is not available.');
				return false;
			}

			setOptions(available);
			setExplicitSelection(structuredClone(match.selection));
			return true;
		},
		[options]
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
			inputState === WorkflowSessionAdditionalInputState.Loading ||
			inputState === WorkflowSessionAdditionalInputState.Unavailable ||
			inputState === WorkflowSessionAdditionalInputState.Incomplete ||
			inputState === WorkflowSessionAdditionalInputState.Invalid;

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
				inputState === WorkflowSessionAdditionalInputState.Optional,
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
