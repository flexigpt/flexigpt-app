import type { Dispatch, SetStateAction } from 'react';
import { useCallback, useMemo, useRef, useState } from 'react';

import type { ArtifactRef } from '@/spec/artifact';
import type { SessionArtifactSelection } from '@/spec/session_base_core';
import { ArtifactState } from '@/spec/artifact';
import { SkillInsert, SkillSessionSyncMode } from '@/spec/skill';

import { getErrorMessage } from '@/lib/error_utils';
import { resolveStateUpdate } from '@/lib/hook_utils';

import { useAsyncResource } from '@/hooks/use_async_resource';

import type { ComposerSkillCatalogItem } from '@/apis/skill_management';
import { skillManagementAPI } from '@/apis/baseapi';
import { clampActiveSkillRefsToEnabled, normalizeSkillRefs, skillRefKey } from '@/apis/skill_management';

interface ApplySkillSelectionStateOptions {
	syncSession?: SkillSessionSyncMode;
	forceResetSession?: boolean;
	workspace?: ArtifactRef | null;
	workspaceSkillRefs?: ArtifactRef[];
}

interface UseComposerSkillsResult {
	allSkills: ComposerSkillCatalogItem[];
	templateSkills: ComposerSkillCatalogItem[];
	skillsLoading: boolean;
	skillsLoadError: string | null;
	enabledSkillRefs: ArtifactRef[];
	activeSkillRefs: ArtifactRef[];
	installedEnabledSkillRefs: ArtifactRef[];
	installedActiveSkillRefs: ArtifactRef[];
	setEnabledSkillRefs: Dispatch<SetStateAction<ArtifactRef[]>>;
	setActiveSkillRefs: Dispatch<SetStateAction<ArtifactRef[]>>;
	enableAllSkills: () => void;
	disableAllSkills: () => void;
	refreshSkills: () => Promise<void>;
	applySkillSelectionState: (
		nextEnabledInput: ArtifactRef[] | null | undefined,
		nextActiveInput: ArtifactRef[] | null | undefined,
		options?: ApplySkillSelectionStateOptions
	) => Promise<void>;
	applyWorkspaceSkillSelectionState: (
		workspace: ArtifactRef | undefined,
		nextWorkspaceEnabledInput: ArtifactRef[] | null | undefined,
		nextWorkspaceActiveInput: ArtifactRef[] | null | undefined,
		options?: Omit<ApplySkillSelectionStateOptions, 'workspace' | 'workspaceSkillRefs'>
	) => Promise<void>;
	applyInstalledSkillSelectionState: (
		nextEnabledInput: ArtifactRef[] | null | undefined,
		nextActiveInput: ArtifactRef[] | null | undefined,
		options?: ApplySkillSelectionStateOptions
	) => Promise<void>;
	getCurrentEnabledSkillRefs: () => ArtifactRef[];
	getCurrentActiveSkillRefs: () => ArtifactRef[];
	getCurrentInstalledEnabledSkillRefs: () => ArtifactRef[];
	getCurrentInstalledActiveSkillRefs: () => ArtifactRef[];
	getCurrentInstalledEnabledSkillSelections: () => SessionArtifactSelection[];
	getCurrentActiveSkillSelections: () => SessionArtifactSelection[];
	getCurrentInstalledActiveSkillSelections: () => SessionArtifactSelection[];
}

const areSkillRefListsEqual = (a: ArtifactRef[] | null | undefined, b: ArtifactRef[] | null | undefined): boolean => {
	const left = normalizeSkillRefs(a);
	const right = normalizeSkillRefs(b);

	if (left.length !== right.length) {
		return false;
	}

	for (let i = 0; i < left.length; i += 1) {
		if (skillRefKey(left[i]) !== skillRefKey(right[i])) {
			return false;
		}
	}
	return true;
};

function catalogItemRef(item: ComposerSkillCatalogItem): ArtifactRef {
	return {
		rootID: item.ref.rootID,
		artifactID: item.ref.artifactID,
	};
}

function catalogItemSelection(item: ComposerSkillCatalogItem): SessionArtifactSelection {
	return {
		rootID: item.ref.rootID,
		artifactID: item.ref.artifactID,
		expectedRevision: item.revision,
		...(item.definitionDigest ? { expectedDigest: item.definitionDigest } : {}),
	};
}

function stringSetsEqual(left: ReadonlySet<string>, right: ReadonlySet<string>): boolean {
	if (left.size !== right.size) {
		return false;
	}

	for (const value of left) {
		if (!right.has(value)) {
			return false;
		}
	}
	return true;
}

function isInstructionSkill(item: ComposerSkillCatalogItem): boolean {
	return item.insert === SkillInsert.Instructions;
}

export function useComposerSkills(): UseComposerSkillsResult {
	const [enabledSkillRefs, setEnabledSkillRefsRaw] = useState<ArtifactRef[]>([]);
	const [activeSkillRefs, setActiveSkillRefsRaw] = useState<ArtifactRef[]>([]);
	const [workspaceSkillRefKeys, setWorkspaceSkillRefKeys] = useState<ReadonlySet<string>>(() => new Set());

	const loadComposerSkills = useCallback(async (_signal: AbortSignal) => {
		return skillManagementAPI.listComposerSkillCatalog();
	}, []);

	const {
		data: composerSkills,
		error: catalogError,
		isLoading: skillsLoading,
		reloadOrThrow,
	} = useAsyncResource(loadComposerSkills, {
		initialData: [] satisfies ComposerSkillCatalogItem[],
	});

	const skillsLoadError = useMemo(() => {
		return catalogError ? getErrorMessage(catalogError, 'Failed to load the Skills catalog.') : null;
	}, [catalogError]);

	const enabledSkillRefsRef = useRef<ArtifactRef[]>([]);
	const activeSkillRefsRef = useRef<ArtifactRef[]>([]);
	const workspaceRefRef = useRef<ArtifactRef | undefined>(undefined);
	const workspaceSkillRefKeysRef = useRef<Set<string>>(new Set());

	const runtimeResolvedSkills = useMemo(() => composerSkills.filter(skill => skill.runtimeResolved), [composerSkills]);

	const allSkills = useMemo(
		() =>
			composerSkills.filter(s => {
				return s.insert !== SkillInsert.UserMessage;
			}),
		[composerSkills]
	);
	const templateSkills = useMemo(
		() => composerSkills.filter(skill => skill.insert === SkillInsert.UserMessage),
		[composerSkills]
	);

	const catalogByRefKey = useMemo(
		() => new Map(runtimeResolvedSkills.map(skill => [skillRefKey(catalogItemRef(skill)), skill])),
		[runtimeResolvedSkills]
	);

	const updateEnabledSkillRefsState = useCallback((next: ArtifactRef[]) => {
		enabledSkillRefsRef.current = next;
		setEnabledSkillRefsRaw(prev => (areSkillRefListsEqual(prev, next) ? prev : next));
	}, []);

	const updateActiveSkillRefsState = useCallback((next: ArtifactRef[]) => {
		const clampedNext = clampActiveSkillRefsToEnabled(enabledSkillRefsRef.current, next);
		activeSkillRefsRef.current = clampedNext;
		setActiveSkillRefsRaw(prev => (areSkillRefListsEqual(prev, clampedNext) ? prev : clampedNext));
	}, []);

	const updateWorkspaceSkillRefKeysState = useCallback((next: ReadonlySet<string>) => {
		const copied = new Set(next);
		workspaceSkillRefKeysRef.current = copied;
		setWorkspaceSkillRefKeys(previous => {
			return stringSetsEqual(previous, copied) ? previous : copied;
		});
	}, []);

	const getCurrentEnabledSkillRefs = useCallback(() => {
		return enabledSkillRefsRef.current;
	}, []);

	const getCurrentActiveSkillRefs = useCallback(() => {
		return activeSkillRefsRef.current;
	}, []);

	const getCurrentInstalledEnabledSkillRefs = useCallback(() => {
		const workspaceKeys = workspaceSkillRefKeysRef.current;
		return enabledSkillRefsRef.current.filter(ref => !workspaceKeys.has(skillRefKey(ref)));
	}, []);

	const getCurrentInstalledActiveSkillRefs = useCallback(() => {
		const workspaceKeys = workspaceSkillRefKeysRef.current;
		return activeSkillRefsRef.current.filter(ref => !workspaceKeys.has(skillRefKey(ref)));
	}, []);

	const installedEnabledSkillRefs = useMemo(
		() => enabledSkillRefs.filter(ref => !workspaceSkillRefKeys.has(skillRefKey(ref))),
		[enabledSkillRefs, workspaceSkillRefKeys]
	);

	const installedActiveSkillRefs = useMemo(
		() => activeSkillRefs.filter(ref => !workspaceSkillRefKeys.has(skillRefKey(ref))),
		[activeSkillRefs, workspaceSkillRefKeys]
	);

	const applySkillSelectionState = useCallback(
		async (
			nextEnabledInput: ArtifactRef[] | null | undefined,
			nextActiveInput: ArtifactRef[] | null | undefined,
			options?: ApplySkillSelectionStateOptions
		) => {
			const replacesWorkspace = options?.workspace !== undefined;
			const replacesWorkspaceSkillRefs = options?.workspaceSkillRefs !== undefined;
			const previousWorkspaceSkillRefKeys = workspaceSkillRefKeysRef.current;
			const nextWorkspaceSkillRefs = replacesWorkspaceSkillRefs
				? normalizeSkillRefs(options?.workspaceSkillRefs)
				: undefined;
			const nextWorkspaceSkillRefKeys = nextWorkspaceSkillRefs
				? new Set(
						nextWorkspaceSkillRefs.map(k => {
							return skillRefKey(k);
						})
					)
				: previousWorkspaceSkillRefKeys;

			workspaceRefRef.current = replacesWorkspace ? (options?.workspace ?? undefined) : workspaceRefRef.current;
			if (replacesWorkspaceSkillRefs) {
				updateWorkspaceSkillRefKeysState(nextWorkspaceSkillRefKeys);
			}
			const nextEnabled = normalizeSkillRefs(nextEnabledInput);
			updateEnabledSkillRefsState(nextEnabled);
			updateActiveSkillRefsState(clampActiveSkillRefsToEnabled(nextEnabled, nextActiveInput));
		},
		[updateActiveSkillRefsState, updateEnabledSkillRefsState, updateWorkspaceSkillRefKeysState]
	);

	const applyWorkspaceSkillSelectionState = useCallback(
		async (
			nextWorkspace: ArtifactRef | undefined,
			nextWorkspaceEnabledInput: ArtifactRef[] | null | undefined,
			nextWorkspaceActiveInput: ArtifactRef[] | null | undefined,
			options?: Omit<ApplySkillSelectionStateOptions, 'workspace' | 'workspaceSkillRefs'>
		) => {
			const previousWorkspaceKeys = workspaceSkillRefKeysRef.current;
			const retainedInstalledEnabled = enabledSkillRefsRef.current.filter(
				ref => !previousWorkspaceKeys.has(skillRefKey(ref))
			);
			const retainedInstalledActive = activeSkillRefsRef.current.filter(
				ref => !previousWorkspaceKeys.has(skillRefKey(ref))
			);
			const nextWorkspaceEnabled = normalizeSkillRefs(nextWorkspaceEnabledInput);
			const nextWorkspaceEnabledKeys = new Set(
				nextWorkspaceEnabled.map(k => {
					return skillRefKey(k);
				})
			);
			const nextWorkspaceActive = normalizeSkillRefs(nextWorkspaceActiveInput).filter(ref =>
				nextWorkspaceEnabledKeys.has(skillRefKey(ref))
			);

			await applySkillSelectionState(
				[...retainedInstalledEnabled, ...nextWorkspaceEnabled],
				[...retainedInstalledActive, ...nextWorkspaceActive],
				{
					...options,
					workspace: nextWorkspace ?? null,
					workspaceSkillRefs: nextWorkspaceEnabled,
				}
			);
		},
		[applySkillSelectionState]
	);

	const applyInstalledSkillSelectionState = useCallback(
		async (
			nextInstalledEnabledInput: ArtifactRef[] | null | undefined,
			nextInstalledActiveInput: ArtifactRef[] | null | undefined,
			options?: ApplySkillSelectionStateOptions
		) => {
			const workspaceKeys = workspaceSkillRefKeysRef.current;
			const retainedWorkspaceEnabled = getCurrentEnabledSkillRefs().filter(ref => workspaceKeys.has(skillRefKey(ref)));
			const retainedWorkspaceActive = getCurrentActiveSkillRefs().filter(ref => workspaceKeys.has(skillRefKey(ref)));
			const nextInstalledEnabled = normalizeSkillRefs(nextInstalledEnabledInput).filter(
				ref => !workspaceKeys.has(skillRefKey(ref))
			);
			const nextInstalledActive = normalizeSkillRefs(nextInstalledActiveInput).filter(
				ref => !workspaceKeys.has(skillRefKey(ref))
			);

			await applySkillSelectionState(
				[...nextInstalledEnabled, ...retainedWorkspaceEnabled],
				[...nextInstalledActive, ...retainedWorkspaceActive],
				options
			);
		},
		[applySkillSelectionState, getCurrentActiveSkillRefs, getCurrentEnabledSkillRefs]
	);

	const setEnabledSkillRefs = useCallback<Dispatch<SetStateAction<ArtifactRef[]>>>(
		update => {
			const prevEnabled = enabledSkillRefsRef.current;
			const nextEnabled = resolveStateUpdate(update, prevEnabled);
			void applySkillSelectionState(nextEnabled, activeSkillRefsRef.current, {
				syncSession: SkillSessionSyncMode.None,
			});
		},
		[applySkillSelectionState]
	);

	const setActiveSkillRefs = useCallback<Dispatch<SetStateAction<ArtifactRef[]>>>(
		update => {
			const prevActive = activeSkillRefsRef.current;
			const nextActive = resolveStateUpdate(update, prevActive);
			void applySkillSelectionState(enabledSkillRefsRef.current, nextActive, {
				syncSession: SkillSessionSyncMode.None,
			});
		},
		[applySkillSelectionState]
	);

	const refreshSkills = useCallback(async () => {
		skillManagementAPI.invalidateComposerSkillsCatalog();
		try {
			await reloadOrThrow();
		} catch {
			// useAsyncResource retains the error for the Composer controls.
		}
	}, [reloadOrThrow]);

	const enableAllSkills = useCallback(() => {
		const workspaceKeys = workspaceSkillRefKeysRef.current;
		const selectable = allSkills
			.filter(
				skill =>
					skill.enabled && skill.runtimeResolved && skill.state === ArtifactState.Available && isInstructionSkill(skill)
			)
			.map(s => {
				return catalogItemRef(s);
			});

		void applySkillSelectionState(
			[...enabledSkillRefsRef.current.filter(ref => workspaceKeys.has(skillRefKey(ref))), ...selectable],
			activeSkillRefsRef.current,
			{ syncSession: SkillSessionSyncMode.None }
		);
	}, [allSkills, applySkillSelectionState]);

	const disableAllSkills = useCallback(() => {
		const workspaceKeys = workspaceSkillRefKeysRef.current;
		const nextEnabled = enabledSkillRefsRef.current.filter(ref => workspaceKeys.has(skillRefKey(ref)));
		const nextActive = activeSkillRefsRef.current.filter(ref => workspaceKeys.has(skillRefKey(ref)));
		void applySkillSelectionState(nextEnabled, nextActive, {
			syncSession: SkillSessionSyncMode.None,
		});
	}, [applySkillSelectionState]);

	const selectionForRef = useCallback(
		(ref: ArtifactRef): SessionArtifactSelection => {
			const item = catalogByRefKey.get(skillRefKey(ref));
			return item ? catalogItemSelection(item) : { rootID: ref.rootID, artifactID: ref.artifactID };
		},
		[catalogByRefKey]
	);

	return {
		allSkills,
		templateSkills,
		skillsLoading,
		skillsLoadError,
		enabledSkillRefs,
		activeSkillRefs,
		installedEnabledSkillRefs,
		installedActiveSkillRefs,
		setEnabledSkillRefs,
		setActiveSkillRefs,
		enableAllSkills,
		disableAllSkills,
		refreshSkills,
		applySkillSelectionState,
		applyWorkspaceSkillSelectionState,
		applyInstalledSkillSelectionState,
		getCurrentEnabledSkillRefs,
		getCurrentActiveSkillRefs,
		getCurrentInstalledEnabledSkillRefs,
		getCurrentInstalledActiveSkillRefs,
		getCurrentInstalledEnabledSkillSelections: () =>
			getCurrentInstalledEnabledSkillRefs().map(r => {
				return selectionForRef(r);
			}),
		getCurrentActiveSkillSelections: () =>
			getCurrentActiveSkillRefs().map(r => {
				return selectionForRef(r);
			}),
		getCurrentInstalledActiveSkillSelections: () =>
			getCurrentInstalledActiveSkillRefs().map(r => {
				return selectionForRef(r);
			}),
	};
}
