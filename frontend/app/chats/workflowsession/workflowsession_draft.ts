import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import type { ArtifactRef } from '@/spec/artifact';
import type { SessionID } from '@/spec/session/base_core';
import type { UIWorkflowAdditionalInputValidation } from '@/spec/session/ui_workflow';
import type {
	WorkflowEntryDescription,
	WorkflowPreparationRequest,
	WorkflowPreparationSummary,
	WorkflowSubmissionLimits,
} from '@/spec/session/workflow';
import type {
	WorkflowAdditionalInputPreparation,
	WorkflowBindingDescriptor,
	WorkflowCatalogOption,
	WorkflowDestinationOverride,
	WorkflowSelectionRequest,
} from '@/spec/session/workflow_base';
import {
	UIWorkflowAdditionalInputState,
	UIWorkflowInputOrigin,
	UIWorkflowSessionLaunchState,
} from '@/spec/session/ui_workflow';
import { WorkflowEntryPresentationMode } from '@/spec/session/workflow';
import {
	WorkflowAdditionalInputFieldState,
	WorkflowBindingTargetFamily,
	WorkflowOptionAvailability,
	WorkflowPreparationSeverity,
	workflowSelectionKey,
} from '@/spec/session/workflow_base';

import { workflowSessionManagementAPI } from '@/apis/baseapi';

import {
	deriveWorkflowAdditionalInputState,
	workflowDataForSubmission,
	workflowHasAdditionalInput,
	workflowInputJSON,
} from '@/chats/workflowsession/workflow_input';
import { compactWorkflowSubmissionLimits } from '@/chats/workflowsession/workflow_limits';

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
	destinationOverrides: WorkflowDestinationOverride[];
	limits?: WorkflowSubmissionLimits;
}

export interface WorkflowSessionDraft {
	options: WorkflowCatalogOption[];
	entry?: WorkflowEntryDescription;
	selection?: WorkflowSelectionRequest;
	selectedOption?: WorkflowCatalogOption;
	selectionIsPersisted: boolean;
	/**
	 * A local selection change that must be carried by the next admission.
	 */
	submissionSelection?: WorkflowSelectionRequest;
	loading: boolean;
	agentBinding?: WorkflowBindingDescriptor;
	agentSelectionLabel: string;
	requiresModel?: boolean;
	modelReady?: boolean;
	modelReadinessReason?: string;
	modelRequirementLoading: boolean;
	limits?: WorkflowSubmissionLimits;
	preparation?: WorkflowPreparationSummary;
	preparationReady?: boolean;
	preparationBlockedReason?: string;
	preparationError?: string;
	setLimits: (limits?: WorkflowSubmissionLimits) => void;
	destinationOverrides: WorkflowDestinationOverride[];
	setDestinationOverrides: (overrides: WorkflowDestinationOverride[]) => void;
	additionalInput?: WorkflowAdditionalInputPreparation;
	agentSelectionHelp: string;
	error?: string;
	data?: unknown;
	rawData: string;
	inputState: UIWorkflowAdditionalInputState;
	inputError?: string;
	inputModalOpen: boolean;
	inputControl: WorkflowComposerInputControl;
	launchState: UIWorkflowSessionLaunchState;
	armNewExecution: () => void;
	selectWorkflow: (selection?: WorkflowSelectionRequest, options?: { committed?: boolean }) => void;
	selectWorkflowByArtifact: (workflow?: ArtifactRef, agent?: ArtifactRef) => Promise<boolean>;
	reloadOptions: () => Promise<void>;
	setData: (value: unknown) => void;
	setRawData: (value: string) => void;
	restoreData: (value: unknown) => void;
	resetData: () => void;
	captureSnapshot: () => WorkflowSessionDraftSnapshot;
	restoreSnapshot: (snapshot: WorkflowSessionDraftSnapshot) => void;
	clearSubmissionDraft: () => void;
	restoreDestinationOverrides: (overrides: WorkflowDestinationOverride[]) => void;
	clearDestinationOverrides: () => void;
	openInputModal: () => void;
	prepareAdditionalInput: () => Promise<WorkflowAdditionalInputPreparation | undefined>;
	closeInputModal: () => void;
	reset: () => void;
	requestPreparation: () => void;
	dataForSubmission: (text?: string) => unknown;
}

interface WorkflowSelectionDraft {
	baseKey: string;
	selection?: WorkflowSelectionRequest;
	committed: boolean;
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
}

interface WorkflowModelRequirement {
	key: string;
	scopeKey: string;
	loading: boolean;
	requiresModel?: boolean;
	modelReady?: boolean;
	modelReadinessReason?: string;
	additionalInput?: WorkflowAdditionalInputPreparation;
	summary?: WorkflowPreparationSummary;
	ready?: boolean;
	blockedReason?: string;
	preparationError?: string;
}

interface WorkflowPreparationRequestCache {
	key: string;
	promise: Promise<WorkflowPreparationSummary | undefined>;
}

function optionMatches(option: WorkflowCatalogOption, selection: WorkflowSelectionRequest | undefined): boolean {
	return (
		selection !== undefined &&
		option.workflow.rootID === selection.workflow.rootID &&
		option.workflow.artifactID === selection.workflow.artifactID
	);
}

function inputLabel(s: UIWorkflowAdditionalInputState): string {
	switch (s) {
		case UIWorkflowAdditionalInputState.Incomplete:
		case UIWorkflowAdditionalInputState.Invalid:
			return `Additional input: correction is required.`;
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

function additionalInputValidation(
	base: UIWorkflowAdditionalInputValidation,
	preparation: WorkflowAdditionalInputPreparation | undefined
): UIWorkflowAdditionalInputValidation {
	if (
		!preparation ||
		base.state === UIWorkflowAdditionalInputState.Unavailable ||
		base.state === UIWorkflowAdditionalInputState.Loading ||
		base.state === UIWorkflowAdditionalInputState.NotRequired ||
		preparation.valid
	) {
		return base;
	}

	const firstErrorPath =
		preparation.firstErrorPath ?? preparation.missingFieldPaths?.[0] ?? preparation.invalidFieldPaths?.[0];
	const firstField =
		firstErrorPath === undefined ? undefined : preparation.fields.find(field => field.path === firstErrorPath);
	const missing =
		firstField?.state === WorkflowAdditionalInputFieldState.Missing ||
		(firstErrorPath !== undefined && preparation.missingFieldPaths?.includes(firstErrorPath) === true);

	return {
		state: missing ? UIWorkflowAdditionalInputState.Incomplete : UIWorkflowAdditionalInputState.Invalid,
		error: firstField?.message ?? 'Additional input needs correction.',
		...(firstErrorPath === undefined ? {} : { invalidProperty: firstErrorPath }),
	};
}

function additionalInputWithoutPrimaryText(
	preparation: WorkflowAdditionalInputPreparation | undefined,
	primaryTextDestination: string | null | undefined
): WorkflowAdditionalInputPreparation | undefined {
	if (!preparation || primaryTextDestination === undefined || primaryTextDestination === null) {
		return preparation;
	}

	const keepsField = (path: string): boolean => {
		if (path === primaryTextDestination) {
			return false;
		}

		// A root string schema reports its only validation issue at the root.
		// The editor already validates ordinary message presence, so this is
		// not an additional-input modal concern.
		return !(primaryTextDestination === '' && path === '');
	};

	const fields = preparation.fields.filter(field => keepsField(field.path));
	const missingFieldPaths = (preparation.missingFieldPaths ?? []).filter(f => {
		return keepsField(f);
	});
	const invalidFieldPaths = (preparation.invalidFieldPaths ?? []).filter(f => {
		return keepsField(f);
	});
	const hasIgnoredPrimaryError = preparation.fields.some(
		field =>
			!keepsField(field.path) &&
			(field.state === WorkflowAdditionalInputFieldState.Missing ||
				field.state === WorkflowAdditionalInputFieldState.Invalid)
	);
	const firstErrorPath =
		fields.find(
			field =>
				field.state === WorkflowAdditionalInputFieldState.Missing ||
				field.state === WorkflowAdditionalInputFieldState.Invalid
		)?.path ?? undefined;

	return {
		available: preparation.available,
		required: preparation.required,
		valid:
			missingFieldPaths.length === 0 && invalidFieldPaths.length === 0 && (preparation.valid || hasIgnoredPrimaryError),
		fields,
		...(missingFieldPaths.length > 0 ? { missingFieldPaths } : {}),
		...(invalidFieldPaths.length > 0 ? { invalidFieldPaths } : {}),
		...(firstErrorPath === undefined ? {} : { firstErrorPath }),
	};
}

function modelReadinessFromPreparation(summary: WorkflowPreparationSummary): {
	requiresModel: boolean;
	modelReady: boolean;
	modelReadinessReason?: string;
} {
	const requiredModels = summary.destinations.flatMap(destination =>
		destination.model?.required ? [destination.model] : []
	);
	const unavailable = requiredModels.find(model => !model.ready);

	return {
		requiresModel: requiredModels.length > 0,
		modelReady: unavailable === undefined,
		...(unavailable?.reason ? { modelReadinessReason: unavailable.reason } : {}),
	};
}

function workflowPreparationReadiness(
	summary: WorkflowPreparationSummary
): Pick<WorkflowModelRequirement, 'ready' | 'blockedReason'> {
	const blocker = summary.diagnostics?.find(diagnostic => diagnostic.severity === WorkflowPreparationSeverity.Error);

	return {
		ready: summary.ready,
		...(blocker?.message ? { blockedReason: blocker.message } : {}),
	};
}

export function useWorkflowSessionDraft(
	persistedSelection: WorkflowSelectionRequest | undefined,
	sessionID?: SessionID,
	prepareRequest?: () => Promise<WorkflowPreparationRequest | undefined>,
	preparationDependencyKey = '',
	preparationEnabled = false
): WorkflowSessionDraft {
	const [options, setOptions] = useState<WorkflowCatalogOption[]>([]);
	const [catalogError, setCatalogError] = useState<string>();
	const [optionsLoading, setOptionsLoading] = useState(false);
	const [localSelection, setLocalSelection] = useState<WorkflowSelectionDraft>();
	const [description, setDescription] = useState<WorkflowDescriptionState>({ key: '' });
	const [inputDraft, setInputDraft] = useState<WorkflowInputDraft>(() => emptyInputDraft(''));
	const [modelRequirement, setModelRequirement] = useState<WorkflowModelRequirement>({
		key: '',
		scopeKey: '',
		loading: false,
	});
	const [lastResolvedModelRequirement, setLastResolvedModelRequirement] = useState<WorkflowModelRequirement>();
	const [preparationRevision, setPreparationRevision] = useState(0);
	const [launchState, setLaunchState] = useState(UIWorkflowSessionLaunchState.Armed);
	const [inputModalOpen, setInputModalOpen] = useState(false);
	const [destinationOverrides, setDestinationOverridesState] = useState<WorkflowDestinationOverride[]>([]);
	const [limits, setLimitsState] = useState<WorkflowSubmissionLimits>();
	const [entryRefresh, setEntryRefresh] = useState(0);
	const [resetGeneration, setResetGeneration] = useState(0);
	const inputDraftRef = useRef(inputDraft);
	const entryRequestRef = useRef(0);
	const catalogRequestRef = useRef(0);
	const requestedSelectionRef = useRef<WorkflowSelectionRequest | undefined>(undefined);
	const preparationRequestCacheRef = useRef<WorkflowPreparationRequestCache | undefined>(undefined);

	const persistedKey = workflowSelectionKey(persistedSelection);
	const localSelectionApplies = localSelection?.baseKey === persistedKey;
	const requestedSelection = localSelectionApplies ? localSelection?.selection : persistedSelection;
	const requestedKey = workflowSelectionKey(requestedSelection);
	const submissionSelection =
		localSelectionApplies && !localSelection?.committed ? localSelection?.selection : undefined;

	useLayoutEffect(() => {
		requestedSelectionRef.current = requestedSelection;
	}, [requestedSelection]);

	const inputSelectionKey = workflowSelectionKey(
		requestedSelection ? { workflow: requestedSelection.workflow } : undefined
	);
	// The mounted composer owns its draft. Admission assigning a SessionID
	// must not replace authored workflow input with entry defaults.
	const draftKey = JSON.stringify([inputSelectionKey, resetGeneration]);
	const descriptionKey = JSON.stringify([sessionID ?? '', draftKey, requestedKey, entryRefresh]);
	const entry = description.key === descriptionKey ? description.entry : undefined;
	const entryError = description.key === descriptionKey ? description.error : undefined;
	const entryLoading = description.key !== descriptionKey;
	const agentSelection = workflowAgentSelectionPresentation(entry, entryLoading, entryError);
	const currentDraft = inputDraft.key === draftKey ? inputDraft : emptyInputDraft(draftKey);
	const modelRequirementScopeKey = JSON.stringify([sessionID ?? '', requestedKey, entryRefresh]);
	const modelRequirementKey = JSON.stringify([
		modelRequirementScopeKey,
		workflowInputJSON(currentDraft.value),
		JSON.stringify(destinationOverrides),
		JSON.stringify(limits),
		preparationDependencyKey,
		preparationRevision,
	]);
	// Message text changes are intentionally excluded. They do not change
	// target or model readiness. The editor still supplies current text when
	// a user explicitly checks additional input or submits.

	const commitInput = useCallback((next: WorkflowInputDraft) => {
		inputDraftRef.current = next;
		setInputDraft(next);
	}, []);

	const setLimits = useCallback((next: WorkflowSubmissionLimits | undefined) => {
		setLimitsState(compactWorkflowSubmissionLimits(next));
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
		const timer = window.setTimeout(() => {
			void loadOptions();
		}, 0);

		return () => {
			window.clearTimeout(timer);
			catalogRequestRef.current += 1;
		};
	}, [loadOptions]);

	useEffect(() => {
		const request = ++entryRequestRef.current;
		const selectionForRequest = requestedSelectionRef.current;

		void workflowSessionManagementAPI
			.getWorkflowEntryDescription({
				sessionID,
				selection: selectionForRequest,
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
	}, [commitInput, descriptionKey, draftKey, sessionID]);

	useEffect(() => {
		let active = true;
		const timer = window.setTimeout(() => {
			if (!active) {
				return;
			}
			const requestPreparation = prepareRequest;
			if (!preparationEnabled || !requestPreparation) {
				return;
			}
			if (
				entryLoading ||
				entryError ||
				!entry ||
				entry.workflow.availability !== WorkflowOptionAvailability.Available
			) {
				return;
			}

			setModelRequirement({
				key: modelRequirementKey,
				scopeKey: modelRequirementScopeKey,
				loading: true,
			});

			const cached = preparationRequestCacheRef.current;
			const preparation =
				cached?.key === modelRequirementKey
					? cached.promise
					: (() => {
							const promise = Promise.resolve()
								.then(() => requestPreparation())
								.then(request =>
									request ? workflowSessionManagementAPI.prepareWorkflowSubmission(request) : undefined
								);

							preparationRequestCacheRef.current = {
								key: modelRequirementKey,
								promise,
							};
							return promise;
						})();

			void preparation
				.then(summary => {
					if (active && summary) {
						const modelReadiness = modelReadinessFromPreparation(summary);
						const readiness = workflowPreparationReadiness(summary);
						const nextRequirement: WorkflowModelRequirement = {
							key: modelRequirementKey,
							scopeKey: modelRequirementScopeKey,
							loading: false,
							...modelReadiness,
							...readiness,
							additionalInput: summary.additionalInput,
							summary,
						};
						setModelRequirement(nextRequirement);
						setLastResolvedModelRequirement(nextRequirement);
						return;
					}

					if (active) {
						const nextRequirement: WorkflowModelRequirement = {
							key: modelRequirementKey,
							scopeKey: modelRequirementScopeKey,
							loading: false,
						};
						setModelRequirement(nextRequirement);
						setLastResolvedModelRequirement(nextRequirement);
					}
				})
				.catch((error: unknown) => {
					if (active) {
						setModelRequirement({
							key: modelRequirementKey,
							scopeKey: modelRequirementScopeKey,
							loading: false,
							preparationError:
								error instanceof Error && error.message.trim()
									? error.message
									: 'The selected Workflow could not be prepared.',
						});
					}
				});
		}, 120);

		return () => {
			active = false;
			window.clearTimeout(timer);
		};
	}, [
		entry,
		entryError,
		entryLoading,
		modelRequirementKey,
		preparationEnabled,
		prepareRequest,
		modelRequirementScopeKey,
	]);

	const selectedOption = entry?.workflow ?? options.find(option => optionMatches(option, requestedSelection));
	const selection = useMemo(
		() => requestedSelection ?? (entry ? { workflow: structuredClone(entry.workflow.workflow) } : undefined),
		[entry, requestedSelection]
	);

	const entryInput = entry?.input;
	const workflowIsAvailable = entry?.workflow.availability === WorkflowOptionAvailability.Available;
	const currentPreparation = modelRequirement.key === modelRequirementKey ? modelRequirement : undefined;
	const retainedPreparation =
		lastResolvedModelRequirement?.scopeKey === modelRequirementScopeKey ? lastResolvedModelRequirement : undefined;
	const presentationPreparation =
		currentPreparation && !currentPreparation.loading && !currentPreparation.preparationError
			? currentPreparation
			: retainedPreparation;
	const modelRequirementLoading =
		preparationEnabled &&
		(entryLoading || (workflowIsAvailable && (currentPreparation === undefined || currentPreparation.loading)));
	const requiresModel = preparationEnabled && workflowIsAvailable ? presentationPreparation?.requiresModel : undefined;
	const modelReady = preparationEnabled && workflowIsAvailable ? presentationPreparation?.modelReady : undefined;
	const modelReadinessReason =
		preparationEnabled && workflowIsAvailable ? presentationPreparation?.modelReadinessReason : undefined;
	const preparationReady = preparationEnabled && workflowIsAvailable ? presentationPreparation?.ready : undefined;
	const preparationBlockedReason =
		preparationEnabled && workflowIsAvailable ? presentationPreparation?.blockedReason : undefined;
	const preparationError = preparationEnabled && workflowIsAvailable ? currentPreparation?.preparationError : undefined;
	const validation: UIWorkflowAdditionalInputValidation = entryLoading
		? {
				state: UIWorkflowAdditionalInputState.Loading,
			}
		: entryError || entry?.workflow.availability !== WorkflowOptionAvailability.Available
			? {
					state: UIWorkflowAdditionalInputState.Unavailable,
					error: entryError ?? entry?.workflow.availabilityReason ?? 'The Workflow is unavailable.',
				}
			: deriveWorkflowAdditionalInputState(entryInput, currentDraft.origin);
	const submissionData = workflowDataForSubmission(entryInput, currentDraft.value);
	const hasAdditionalBusinessInput = workflowHasAdditionalInput(entryInput);
	const additionalInput = additionalInputWithoutPrimaryText(
		preparationEnabled ? presentationPreparation?.additionalInput : undefined,
		entryInput?.primaryTextDestination
	);
	const resolvedValidation = additionalInputValidation(validation, additionalInput);
	const inputValidation =
		resolvedValidation.state === UIWorkflowAdditionalInputState.Unavailable
			? resolvedValidation
			: hasAdditionalBusinessInput && preparationEnabled && modelRequirementLoading
				? {
						state: UIWorkflowAdditionalInputState.Loading,
					}
				: hasAdditionalBusinessInput && preparationEnabled && preparationError
					? {
							state: UIWorkflowAdditionalInputState.Unavailable,
							error: preparationError,
						}
					: resolvedValidation;

	const selectWorkflow = useCallback(
		(next?: WorkflowSelectionRequest, opt?: { committed?: boolean }) => {
			if (workflowSelectionKey(next) === persistedKey) {
				setLocalSelection(undefined);
			} else {
				setLocalSelection({
					baseKey: persistedKey,
					selection: next ? structuredClone(next) : undefined,
					committed: opt?.committed === true,
				});
			}
			setLaunchState(UIWorkflowSessionLaunchState.Armed);
			setInputModalOpen(false);
		},
		[persistedKey]
	);

	const reloadOptions = useCallback(async () => {
		setEntryRefresh(value => value + 1);
		await loadOptions();
	}, [loadOptions]);

	const selectWorkflowByArtifact = useCallback(
		async (workflow: ArtifactRef | undefined, agent?: ArtifactRef): Promise<boolean> => {
			const available = options.length > 0 ? options : await workflowSessionManagementAPI.listWorkflowOptions();
			const match = workflow
				? available.find(
						option => option.workflow.rootID === workflow.rootID && option.workflow.artifactID === workflow.artifactID
					)
				: undefined;
			if (workflow && (!match || match.availability !== WorkflowOptionAvailability.Available)) {
				setCatalogError('The requested Workflow is unavailable.');
				return false;
			}
			setOptions(available);
			const nextSelection = match ? { workflow: match.workflow } : undefined;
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

	const captureSnapshot = useCallback((): WorkflowSessionDraftSnapshot => {
		const draft = inputDraftRef.current.key === draftKey ? inputDraftRef.current : emptyInputDraft(draftKey);

		return {
			...(selection ? { selection: structuredClone(selection) } : {}),
			selectionChanged: localSelectionApplies && localSelection !== undefined,
			...(draft.value === undefined ? {} : { data: structuredClone(draft.value) }),
			rawData: draft.raw,
			origin: draft.origin,
			destinationOverrides: structuredClone(destinationOverrides),
			...(limits ? { limits: structuredClone(limits) } : {}),
		};
	}, [destinationOverrides, draftKey, limits, localSelection, localSelectionApplies, selection]);

	const restoreSnapshot = useCallback(
		(snapshot: WorkflowSessionDraftSnapshot) => {
			const nextSelection = snapshot.selection ? structuredClone(snapshot.selection) : undefined;
			const nextKey = workflowSelectionKey(nextSelection);
			const nextInputSelectionKey = workflowSelectionKey(
				nextSelection ? { workflow: nextSelection.workflow } : undefined
			);

			commitInput({
				key: JSON.stringify([nextInputSelectionKey, resetGeneration]),
				value: snapshot.data === undefined ? undefined : structuredClone(snapshot.data),
				raw: snapshot.rawData,
				origin: snapshot.origin,
			});
			setLocalSelection(
				nextKey === persistedKey
					? undefined
					: {
							baseKey: persistedKey,
							selection: nextSelection,
							committed: !snapshot.selectionChanged,
						}
			);
			setDestinationOverridesState(structuredClone(snapshot.destinationOverrides));
			setLimitsState(compactWorkflowSubmissionLimits(snapshot.limits));
			setInputModalOpen(false);
			setLaunchState(UIWorkflowSessionLaunchState.Armed);
		},
		[commitInput, persistedKey, resetGeneration]
	);

	const setDestinationOverrides = useCallback((overrides: WorkflowDestinationOverride[]) => {
		setDestinationOverridesState(structuredClone(overrides));
	}, []);

	const restoreDestinationOverrides = useCallback(
		(overrides: WorkflowDestinationOverride[]) => {
			setDestinationOverrides(overrides);
		},
		[setDestinationOverrides]
	);

	const clearDestinationOverrides = useCallback(() => {
		setDestinationOverridesState([]);
	}, []);

	const setRawData = useCallback(
		(raw: string) => {
			if (!raw.trim()) {
				commitInput({ ...emptyInputDraft(draftKey), raw });
				return;
			}

			// Local parsing improves the value sent to preparation, but it
			// never establishes input validity. Backend preparation and
			// admission remain the validation authority.
			let value: unknown = raw;
			try {
				value = JSON.parse(raw);
			} catch {
				// Preserve the authored value. The backend reports whether the
				// declared Workflow input accepts it.
			}

			commitInput({
				key: draftKey,
				value,
				raw,
				origin: UIWorkflowInputOrigin.Edited,
			});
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
	}, [entry?.input?.defaultValue, draftKey, commitInput]);

	const clearSubmissionDraft = useCallback(() => {
		resetData();
		setDestinationOverridesState([]);
		setLimitsState(undefined);
		setInputModalOpen(false);
		setLaunchState(
			entry?.presentation.mode === WorkflowEntryPresentationMode.WorkflowEntryPresentationModeProcessLaunch
				? UIWorkflowSessionLaunchState.Disarmed
				: UIWorkflowSessionLaunchState.Armed
		);
	}, [entry?.presentation.mode, resetData]);

	const reset = useCallback(() => {
		setLocalSelection(undefined);
		setInputModalOpen(false);
		commitInput(emptyInputDraft(''));
		setDestinationOverridesState([]);
		setLimitsState(undefined);
		setResetGeneration(value => value + 1);
		setLaunchState(UIWorkflowSessionLaunchState.Armed);
	}, [commitInput]);

	const dataForSubmission = useCallback(
		(text?: string): unknown => {
			const draft = inputDraftRef.current.key === draftKey ? inputDraftRef.current : emptyInputDraft(draftKey);
			return workflowDataForSubmission(entry?.input, draft.value, text);
		},
		[entry?.input, draftKey]
	);

	const inputControl = useMemo<WorkflowComposerInputControl>(() => {
		const hasUnavailableEntryInput = entryInput?.available === false;
		const blocksSubmission =
			inputValidation.state === UIWorkflowAdditionalInputState.Incomplete ||
			inputValidation.state === UIWorkflowAdditionalInputState.Invalid ||
			inputValidation.state === UIWorkflowAdditionalInputState.Unavailable ||
			inputValidation.state === UIWorkflowAdditionalInputState.Loading;

		return {
			visible: Boolean(entryError) || hasUnavailableEntryInput || hasAdditionalBusinessInput,
			state: inputValidation.state,
			accessibleLabel: inputLabel(inputValidation.state),
			blocksSubmission,
			hasSubmissionData: hasAdditionalBusinessInput && submissionData !== undefined,
			allowsEmptySubmission:
				!blocksSubmission &&
				entry?.presentation.mode === WorkflowEntryPresentationMode.WorkflowEntryPresentationModeProcessLaunch &&
				entryInput?.available !== false,
			submitLabel:
				entry?.presentation.mode === WorkflowEntryPresentationMode.WorkflowEntryPresentationModeProcessLaunch ||
				hasAdditionalBusinessInput ||
				entry?.input?.available === false
					? 'Start execution'
					: 'Send message',
			open: () => {
				setInputModalOpen(true);
			},
		};
	}, [
		entry?.presentation.mode,
		entry?.input?.available,
		entryError,
		entryInput?.available,
		hasAdditionalBusinessInput,
		inputValidation.state,
		submissionData,
	]);

	const prepareAdditionalInput = useCallback(async () => {
		if (!preparationEnabled || !prepareRequest) {
			// Submit is the only authoritative validation boundary. The modal
			// edits declared input but does not perform a second backend
			// preparation request before a normal chat send.
			return {
				available: entryInput?.available !== false,
				required: entryInput?.required === true,
				valid: true,
				fields: [],
			};
		}

		const request = await prepareRequest();
		if (!request) {
			return undefined;
		}

		const summary = await workflowSessionManagementAPI.prepareWorkflowSubmission(request);

		const nextRequirement: WorkflowModelRequirement = {
			key: modelRequirementKey,
			scopeKey: modelRequirementScopeKey,
			loading: false,
			...modelReadinessFromPreparation(summary),
			...workflowPreparationReadiness(summary),
			additionalInput: summary.additionalInput,
			summary,
		};
		setModelRequirement(nextRequirement);
		setLastResolvedModelRequirement(nextRequirement);

		return additionalInputWithoutPrimaryText(summary.additionalInput, entryInput?.primaryTextDestination);
	}, [
		entryInput?.primaryTextDestination,
		modelRequirementKey,
		modelRequirementScopeKey,
		prepareRequest,
		entryInput?.required,
		entryInput?.available,
		preparationEnabled,
	]);

	return {
		options,
		entry,
		selection,
		selectionIsPersisted: sessionID !== undefined,
		selectedOption,
		submissionSelection,
		loading: optionsLoading || entryLoading,
		agentBinding: agentSelection.binding,
		agentSelectionLabel: agentSelection.label,
		requiresModel,
		modelReady,
		modelReadinessReason,
		preparation: presentationPreparation?.summary,
		preparationReady,
		preparationBlockedReason,
		preparationError,
		limits,
		setLimits,
		destinationOverrides,
		setDestinationOverrides,
		additionalInput,
		agentSelectionHelp: agentSelection.help,
		error: entryError ?? catalogError,
		data: currentDraft.value,
		rawData: currentDraft.raw,
		inputState: inputValidation.state,
		inputError: inputValidation.error,
		inputModalOpen,
		inputControl,
		launchState,
		armNewExecution: () => {
			setLaunchState(UIWorkflowSessionLaunchState.Armed);
		},
		selectWorkflow,
		selectWorkflowByArtifact,
		reloadOptions,
		setData,
		setRawData,
		restoreData,
		resetData,
		captureSnapshot,
		restoreSnapshot,
		clearSubmissionDraft,
		restoreDestinationOverrides,
		clearDestinationOverrides,
		openInputModal: () => {
			setInputModalOpen(true);
		},
		prepareAdditionalInput,
		closeInputModal: () => {
			setInputModalOpen(false);
		},
		modelRequirementLoading,
		reset,
		requestPreparation: () => {
			if (preparationEnabled) {
				setPreparationRevision(value => value + 1);
			}
		},
		dataForSubmission,
	};
}
