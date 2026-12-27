import type { Dispatch, SetStateAction } from 'react';
import { useCallback, useMemo, useRef, useState } from 'react';

import type { ArtifactRef } from '@/appsdk/artifacts/spec/artifact';
import type { SessionArtifactSelection } from '@/appsdk/sessions/spec/base_core';
import type { ComposerSkillCatalogItem } from '@/appsdk/skills/spec/skill_app_interface';
import { useAsyncResource } from '@/appsdk/app/hooks/use_async_resource';
import { getErrorMessage } from '@/appsdk/app/lib/error_utils';
import { skillAppAPI } from '@/appsdk/app/spec/appapi';
import { ArtifactState } from '@/appsdk/artifacts/spec/artifact';
import { SkillInsert } from '@/appsdk/skills/spec/skill';

import type { SkillSelectionPinSnapshot } from '@/chats/composer/skills/skill_selection_pins';
import { SkillSelectionPins } from '@/chats/composer/skills/skill_selection_pins';
import { resolveStateUpdate } from '@/chats/lib/hook_utils';
import { normalizeSkillRefs, skillRefKey } from '@/skills/skill_utils';

interface WorkspaceSkillSelectionState {
	workspaceSkillRefs?: ArtifactRef[];
}

export interface ComposerSkillSelectionSnapshot {
	enabled: ArtifactRef[];
	active: ArtifactRef[];
	workspaceKeys: string[];
	pins: SkillSelectionPinSnapshot;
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
		workspaceState?: WorkspaceSkillSelectionState
	) => Promise<void>;
	applyWorkspaceSkillSelectionState: (
		nextWorkspaceEnabledInput: ArtifactRef[] | null | undefined,
		nextWorkspaceActiveInput: ArtifactRef[] | null | undefined
	) => Promise<void>;
	applyInstalledSkillSelectionState: (
		nextEnabledInput: ArtifactRef[] | null | undefined,
		nextActiveInput: ArtifactRef[] | null | undefined
	) => Promise<void>;
	getCurrentEnabledSkillRefs: () => ArtifactRef[];
	getCurrentActiveSkillRefs: () => ArtifactRef[];
	getCurrentInstalledEnabledSkillRefs: () => ArtifactRef[];
	getCurrentInstalledActiveSkillRefs: () => ArtifactRef[];
	getCurrentInstalledEnabledSkillSelections: () => SessionArtifactSelection[];
	getCurrentActiveSkillSelections: () => SessionArtifactSelection[];
	getCurrentInstalledActiveSkillSelections: () => SessionArtifactSelection[];
	restoreSessionSkillSelections: (
		enabled: SessionArtifactSelection[],
		active: SessionArtifactSelection[]
	) => Promise<void>;
	captureSkillSelectionSnapshot: () => ComposerSkillSelectionSnapshot;
	restoreSkillSelectionSnapshot: (snapshot: ComposerSkillSelectionSnapshot) => Promise<void>;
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
		return skillAppAPI.listComposerSkillCatalog();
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
	const workspaceSkillRefKeysRef = useRef<Set<string>>(new Set());
	const selectionPinsRef = useRef(new SkillSelectionPins());
	const [pinnedEnabledSkillKeys, setPinnedEnabledSkillKeys] = useState<ReadonlySet<string>>(() => new Set());
	const [pinnedActiveSkillKeys, setPinnedActiveSkillKeys] = useState<ReadonlySet<string>>(() => new Set());

	const syncPinnedSkillKeys = useCallback(() => {
		const pins = selectionPinsRef.current.capture();
		const nextEnabledSkillKeys = new Set(pins.enabled.map(pin => skillRefKey(pin)));
		const nextActiveSkillKeys = new Set(pins.active.map(pin => skillRefKey(pin)));
		setPinnedEnabledSkillKeys(previous =>
			stringSetsEqual(previous, nextEnabledSkillKeys) ? previous : nextEnabledSkillKeys
		);
		setPinnedActiveSkillKeys(previous =>
			stringSetsEqual(previous, nextActiveSkillKeys) ? previous : nextActiveSkillKeys
		);
	}, []);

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
		const normalizedNext = normalizeSkillRefs(next);
		activeSkillRefsRef.current = normalizedNext;
		setActiveSkillRefsRaw(prev => (areSkillRefListsEqual(prev, normalizedNext) ? prev : normalizedNext));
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
		return enabledSkillRefsRef.current.filter(
			ref => !workspaceKeys.has(skillRefKey(ref)) || selectionPinsRef.current.hasEnabled(ref)
		);
	}, []);

	const getCurrentInstalledActiveSkillRefs = useCallback(() => {
		const workspaceKeys = workspaceSkillRefKeysRef.current;
		return activeSkillRefsRef.current.filter(
			ref => !workspaceKeys.has(skillRefKey(ref)) || selectionPinsRef.current.hasActive(ref)
		);
	}, []);

	const installedEnabledSkillRefs = useMemo(
		() =>
			enabledSkillRefs.filter(
				ref => !workspaceSkillRefKeys.has(skillRefKey(ref)) || pinnedEnabledSkillKeys.has(skillRefKey(ref))
			),
		[enabledSkillRefs, pinnedEnabledSkillKeys, workspaceSkillRefKeys]
	);

	const installedActiveSkillRefs = useMemo(
		() =>
			activeSkillRefs.filter(
				ref => !workspaceSkillRefKeys.has(skillRefKey(ref)) || pinnedActiveSkillKeys.has(skillRefKey(ref))
			),
		[activeSkillRefs, pinnedActiveSkillKeys, workspaceSkillRefKeys]
	);

	const applySkillSelectionState = useCallback(
		async (
			nextEnabledInput: ArtifactRef[] | null | undefined,
			nextActiveInput: ArtifactRef[] | null | undefined,
			workspaceState?: WorkspaceSkillSelectionState
		) => {
			const previousWorkspaceSkillRefKeys = workspaceSkillRefKeysRef.current;
			const nextWorkspaceSkillRefs =
				workspaceState?.workspaceSkillRefs === undefined
					? undefined
					: normalizeSkillRefs(workspaceState.workspaceSkillRefs);
			const nextWorkspaceSkillRefKeys = nextWorkspaceSkillRefs
				? new Set(
						nextWorkspaceSkillRefs.map(k => {
							return skillRefKey(k);
						})
					)
				: previousWorkspaceSkillRefKeys;

			if (nextWorkspaceSkillRefs !== undefined) {
				updateWorkspaceSkillRefKeysState(nextWorkspaceSkillRefKeys);
			}
			const nextEnabled = normalizeSkillRefs(nextEnabledInput);
			const nextActive = normalizeSkillRefs(nextActiveInput);
			updateEnabledSkillRefsState(nextEnabled);
			updateActiveSkillRefsState(nextActive);
			selectionPinsRef.current.retain(nextEnabled, nextActive);
			syncPinnedSkillKeys();
		},
		[syncPinnedSkillKeys, updateActiveSkillRefsState, updateEnabledSkillRefsState, updateWorkspaceSkillRefKeysState]
	);

	const applyWorkspaceSkillSelectionState = useCallback(
		async (
			nextWorkspaceEnabledInput: ArtifactRef[] | null | undefined,
			nextWorkspaceActiveInput: ArtifactRef[] | null | undefined
		) => {
			const previousWorkspaceKeys = workspaceSkillRefKeysRef.current;
			const retainedInstalledEnabled = enabledSkillRefsRef.current.filter(
				ref => !previousWorkspaceKeys.has(skillRefKey(ref)) || selectionPinsRef.current.hasEnabled(ref)
			);
			const retainedInstalledActive = activeSkillRefsRef.current.filter(
				ref => !previousWorkspaceKeys.has(skillRefKey(ref)) || selectionPinsRef.current.hasActive(ref)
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
				{ workspaceSkillRefs: nextWorkspaceEnabled }
			);
		},
		[applySkillSelectionState]
	);

	const applyInstalledSkillSelectionState = useCallback(
		async (
			nextInstalledEnabledInput: ArtifactRef[] | null | undefined,
			nextInstalledActiveInput: ArtifactRef[] | null | undefined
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
				[...nextInstalledActive, ...retainedWorkspaceActive]
			);
		},
		[applySkillSelectionState, getCurrentActiveSkillRefs, getCurrentEnabledSkillRefs]
	);

	const setEnabledSkillRefs = useCallback<Dispatch<SetStateAction<ArtifactRef[]>>>(
		update => {
			const prevEnabled = enabledSkillRefsRef.current;
			const nextEnabled = resolveStateUpdate(update, prevEnabled);
			const nextKeys = new Set(
				nextEnabled.map(s => {
					return skillRefKey(s);
				})
			);
			const removedKeys = new Set(
				prevEnabled
					.filter(ref => !nextKeys.has(skillRefKey(ref)))
					.map(s => {
						return skillRefKey(s);
					})
			);
			void applySkillSelectionState(
				nextEnabled,
				activeSkillRefsRef.current.filter(ref => !removedKeys.has(skillRefKey(ref)))
			);
		},
		[applySkillSelectionState]
	);

	const setActiveSkillRefs = useCallback<Dispatch<SetStateAction<ArtifactRef[]>>>(
		update => {
			const prevActive = activeSkillRefsRef.current;
			const nextActive = resolveStateUpdate(update, prevActive);
			void applySkillSelectionState(enabledSkillRefsRef.current, nextActive);
		},
		[applySkillSelectionState]
	);

	const refreshSkills = useCallback(async () => {
		await skillAppAPI.listComposerSkillCatalog(true);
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
			activeSkillRefsRef.current
		);
	}, [allSkills, applySkillSelectionState]);

	const disableAllSkills = useCallback(() => {
		const workspaceKeys = workspaceSkillRefKeysRef.current;
		const nextEnabled = enabledSkillRefsRef.current.filter(ref => workspaceKeys.has(skillRefKey(ref)));
		const nextActive = activeSkillRefsRef.current.filter(
			ref => workspaceKeys.has(skillRefKey(ref)) && !selectionPinsRef.current.hasActive(ref)
		);
		selectionPinsRef.current.restore({ enabled: [], active: [] });
		void applySkillSelectionState(nextEnabled, nextActive);
	}, [applySkillSelectionState]);

	const selectionForRef = useCallback(
		(ref: ArtifactRef): SessionArtifactSelection => {
			const item = catalogByRefKey.get(skillRefKey(ref));
			return item ? catalogItemSelection(item) : { rootID: ref.rootID, artifactID: ref.artifactID };
		},
		[catalogByRefKey]
	);

	const getCurrentInstalledEnabledSkillSelections = useCallback(
		() =>
			getCurrentInstalledEnabledSkillRefs().map(s => {
				return selectionPinsRef.current.enabledSelection(s, selectionForRef(s));
			}),
		[getCurrentInstalledEnabledSkillRefs, selectionForRef]
	);
	const getCurrentActiveSkillSelections = useCallback(
		() =>
			getCurrentActiveSkillRefs().map(s => {
				return selectionPinsRef.current.activeSelection(s, selectionForRef(s));
			}),
		[getCurrentActiveSkillRefs, selectionForRef]
	);
	const getCurrentInstalledActiveSkillSelections = useCallback(
		() =>
			getCurrentInstalledActiveSkillRefs().map(s => {
				return selectionPinsRef.current.activeSelection(s, selectionForRef(s));
			}),
		[getCurrentInstalledActiveSkillRefs, selectionForRef]
	);

	const restoreSessionSkillSelections = useCallback(
		async (enabled: SessionArtifactSelection[], active: SessionArtifactSelection[]) => {
			const workspaceKeys = workspaceSkillRefKeysRef.current;
			const workspaceEnabled = enabledSkillRefsRef.current.filter(ref => workspaceKeys.has(skillRefKey(ref)));
			selectionPinsRef.current.restore({ enabled, active });
			await applySkillSelectionState(normalizeSkillRefs([...workspaceEnabled, ...enabled]), normalizeSkillRefs(active));
		},
		[applySkillSelectionState]
	);

	const captureSkillSelectionSnapshot = useCallback(
		(): ComposerSkillSelectionSnapshot => ({
			enabled: structuredClone(enabledSkillRefsRef.current),
			active: structuredClone(activeSkillRefsRef.current),
			workspaceKeys: [...workspaceSkillRefKeysRef.current],
			pins: selectionPinsRef.current.capture(),
		}),
		[]
	);

	const restoreSkillSelectionSnapshot = useCallback(
		async (snapshot: ComposerSkillSelectionSnapshot) => {
			selectionPinsRef.current.restore(snapshot.pins);
			updateWorkspaceSkillRefKeysState(new Set(snapshot.workspaceKeys));
			await applySkillSelectionState(structuredClone(snapshot.enabled), structuredClone(snapshot.active));
		},
		[applySkillSelectionState, updateWorkspaceSkillRefKeysState]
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
		getCurrentInstalledEnabledSkillSelections,
		getCurrentActiveSkillSelections,
		getCurrentInstalledActiveSkillSelections,
		restoreSessionSkillSelections,
		captureSkillSelectionSnapshot,
		restoreSkillSelectionSnapshot,
	};
}
