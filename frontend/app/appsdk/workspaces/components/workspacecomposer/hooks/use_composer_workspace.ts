import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { workspaceAppAPI } from '@/appsdk/app/spec/appapi';
import { throwIfAborted } from '@/appsdk/app/lib/async_utils';
import { useAsyncResource } from '@/appsdk/app/hooks/use_async_resource';

import type { ArtifactRef, CapabilityOccurrence } from '@/appsdk/artifacts/spec/artifact';
import { ArtifactState } from '@/appsdk/artifacts/spec/artifact';
import { artifactRefKey } from '@/appsdk/artifacts/lib/artifact_identity_utils';

import type { ArtifactOverride, WorkspaceSelectionIntent } from '@/appsdk/sessions/spec/base';
import type { MCPServerOverride } from '@/appsdk/sessions/spec/base_mcp';
import { SessionCollectionOverrideMode } from '@/appsdk/sessions/spec/base_core';

import type {
	WorkspaceConversationResourceSelectionRef,
	WorkspaceConversationSelection,
	WorkspaceDirectoryView,
	WorkspaceMCPServer,
	WorkspacePromptContribution,
	WorkspaceRuntimePlan,
	WorkspaceRuntimeSelection,
	WorkspaceSkill,
} from '@/appsdk/workspaces/spec/workspace';
import { WorkspaceInsertTarget } from '@/appsdk/workspaces/spec/workspace';
import { subscribeWorkspaceCatalogChange } from '@/appsdk/workspaces/lib/workspace_catalog_events';
import { workspaceDisplayName, workspaceRuntimeSourceIssue } from '@/appsdk/workspaces/lib/workspace_presentation';

export interface UseComposerWorkspaceArgs {
	applyWorkspaceSkillSelectionState: (workspaceEnabled: ArtifactRef[], workspaceActive: ArtifactRef[]) => Promise<void>;
	getCurrentActiveSkillRefs: () => ArtifactRef[];
}

export interface ComposerWorkspaceCandidate {
	directory: WorkspaceDirectoryView;
	workspace: WorkspaceDirectoryView['workspaces'][number];
}

export interface ComposerWorkspaceController {
	directories: WorkspaceDirectoryView[];
	workspaces: ComposerWorkspaceCandidate[];
	workspacesLoading: boolean;
	workspacesLoadError: string | null;

	selection: WorkspaceConversationSelection | undefined;
	workspace: ComposerWorkspaceCandidate | undefined;
	plan: WorkspaceRuntimePlan | undefined;
	contexts: WorkspacePromptContribution[];
	skills: WorkspaceSkill[];

	selectionLoading: boolean;
	catalogKnown: boolean;
	selectionError: string | null;
	blockingError: string | null;
	selectedContextIDs: Set<string>;
	selectedSkillIDs: Set<string>;
	selectedMCPIDs: Set<string>;
	missingContextRefs: WorkspaceConversationResourceSelectionRef[];
	missingSkillRefs: WorkspaceConversationResourceSelectionRef[];
	missingMCPRefs: WorkspaceConversationResourceSelectionRef[];
	changedCount: number;
	attentionCount: number;
	capabilityIssues: CapabilityOccurrence[];

	refreshWorkspaces: () => Promise<void>;
	attachWorkspace: (workspace: ComposerWorkspaceCandidate) => Promise<void>;
	attachWorkspaceByRef: (workspace: ArtifactRef) => Promise<void>;
	restoreSelection: (selection?: WorkspaceConversationSelection) => Promise<void>;
	restoreSessionIntent: (intent?: WorkspaceSelectionIntent) => Promise<void>;
	detachWorkspace: () => Promise<void>;
	updateSelectionFromCurrentContents: () => Promise<void>;
	toggleContext: (context: WorkspacePromptContribution, selected: boolean) => void;
	toggleSkill: (skill: WorkspaceSkill, selected: boolean) => Promise<void>;
	setSkillActive: (skill: WorkspaceSkill, active: boolean) => Promise<void>;
	toggleMCP: (server: WorkspaceMCPServer, selected: boolean) => void;
	removeContextRef: (artifact: ArtifactRef) => void;
	removeSkillRef: (artifact: ArtifactRef) => Promise<void>;
	removeMCPRef: (artifact: ArtifactRef) => void;
	refreshSelectedWorkspace: () => Promise<void>;
	getSelectionSnapshot: () => WorkspaceConversationSelection | undefined;
}

function workspaceOverrideKey(key: string): string {
	const prefix = 'artifact:';

	return key.startsWith(prefix) ? key.slice(prefix.length) : key;
}

function workspaceRefOf(candidate: ComposerWorkspaceCandidate): ArtifactRef {
	return {
		rootID: candidate.workspace.workspace.artifact.rootID,
		artifactID: candidate.workspace.workspace.artifact.id,
	};
}

function cloneSelection(
	selection: WorkspaceConversationSelection | undefined
): WorkspaceConversationSelection | undefined {
	if (!selection) {
		return undefined;
	}

	return {
		...selection,
		workspace: { ...selection.workspace },
		contextRefs: selection.contextRefs?.map(ref => ({
			...ref,
			artifact: { ...ref.artifact },
		})),
		skillRefs: selection.skillRefs?.map(ref => ({
			...ref,
			artifact: { ...ref.artifact },
		})),
		mcpRefs: selection.mcpRefs?.map(ref => ({
			...ref,
			artifact: { ...ref.artifact },
		})),
	};
}

function workspaceRuntimeSelectionFromConversationSelection(
	selection: WorkspaceConversationSelection
): WorkspaceRuntimeSelection {
	return {
		...(selection.contextRefs === undefined
			? {}
			: {
					promptArtifacts: selection.contextRefs.map(reference => ({ ...reference.artifact })),
				}),
		...(selection.skillRefs === undefined
			? {}
			: {
					skillArtifacts: selection.skillRefs.map(reference => ({ ...reference.artifact })),
				}),
		...(selection.mcpRefs === undefined
			? {}
			: {
					mcpArtifacts: selection.mcpRefs.map(reference => ({ ...reference.artifact })),
				}),
		requireComplete: false,
	};
}

function contextRefOf(value: WorkspacePromptContribution): WorkspaceConversationResourceSelectionRef {
	return {
		artifact: { ...value.artifact },
		name: value.name,
		locator: value.locator,
		definitionDigest: value.definitionDigest,
		artifactRevision: value.artifactRevision,
	};
}

function skillRefOf(value: WorkspaceSkill): WorkspaceConversationResourceSelectionRef {
	return {
		artifact: { ...value.artifact },
		name: value.name,
		locator: value.locator,
		definitionDigest: value.definitionDigest,
		artifactRevision: value.artifactRevision,
	};
}

function selectionFromPlan(
	candidate: ComposerWorkspaceCandidate,
	plan: WorkspaceRuntimePlan
): WorkspaceConversationSelection {
	return {
		workspace: workspaceRefOf(candidate),
		displayName: workspaceDisplayName(candidate.directory, candidate.workspace),
		workspaceRevision: candidate.workspace.workspace.artifact.revision,
		contextRefs: plan.prompt.contributions.map(contextRefOf),
		skillRefs: plan.skills.skills
			.filter(skill => skill.insert === WorkspaceInsertTarget.Instructions)
			.map(r => {
				return skillRefOf(r);
			}),
		mcpRefs: plan.mcpServers.servers.map(server => ({
			artifact: { ...server.artifact },
			name: server.name,
			locator: undefined,
			definitionDigest: server.definitionDigest,
			artifactRevision: server.artifactRevision,
		})),
	};
}

function applyArtifactOverrides(
	baseline: WorkspaceConversationResourceSelectionRef[],
	overrides: ArtifactOverride[] | undefined
): WorkspaceConversationResourceSelectionRef[] {
	const byKey = new Map(baseline.map(value => [artifactRefKey(value.artifact), value] as const));
	const order = baseline.map(value => artifactRefKey(value.artifact));
	let replacementStarted = false;

	for (const override of overrides ?? []) {
		switch (override.mode) {
			case SessionCollectionOverrideMode.Inherit:
				continue;

			case SessionCollectionOverrideMode.Remove:
				byKey.delete(workspaceOverrideKey(override.key));
				continue;

			case SessionCollectionOverrideMode.Replace:
				if (!replacementStarted) {
					byKey.clear();
					order.length = 0;
					replacementStarted = true;
				}
				break;

			case SessionCollectionOverrideMode.Add:
				break;
		}

		if (!override.value) {
			continue;
		}

		const key = artifactRefKey(override.value);
		if (!order.includes(key)) {
			order.push(key);
		}
		byKey.set(key, {
			artifact: { rootID: override.value.rootID, artifactID: override.value.artifactID },
			artifactRevision: override.value.expectedRevision,
			definitionDigest: override.value.expectedDigest,
		});
	}

	return order.flatMap(key => {
		const value = byKey.get(key);
		return value ? [value] : [];
	});
}

function applyMCPOverrides(
	baseline: WorkspaceConversationResourceSelectionRef[],
	overrides: MCPServerOverride[] | undefined
): WorkspaceConversationResourceSelectionRef[] {
	const byKey = new Map(baseline.map(value => [artifactRefKey(value.artifact), value] as const));
	const order = baseline.map(value => artifactRefKey(value.artifact));
	let replacementStarted = false;

	for (const override of overrides ?? []) {
		switch (override.mode) {
			case SessionCollectionOverrideMode.Inherit:
				continue;
			case SessionCollectionOverrideMode.Remove:
				byKey.delete(workspaceOverrideKey(override.key));
				continue;
			case SessionCollectionOverrideMode.Replace:
				if (!replacementStarted) {
					byKey.clear();
					order.length = 0;
					replacementStarted = true;
				}
				break;
			case SessionCollectionOverrideMode.Add:
				break;
		}

		if (!override.value) {
			continue;
		}
		const key = artifactRefKey(override.value.server);
		if (!order.includes(key)) {
			order.push(key);
		}
		byKey.set(key, {
			artifact: {
				rootID: override.value.server.rootID,
				artifactID: override.value.server.artifactID,
			},
			artifactRevision: override.value.server.expectedRevision,
			definitionDigest: override.value.server.expectedDigest,
		});
	}

	return order.flatMap(key => {
		const value = byKey.get(key);
		return value ? [value] : [];
	});
}

function selectionFromSessionIntent(
	candidate: ComposerWorkspaceCandidate,
	plan: WorkspaceRuntimePlan,
	intent: WorkspaceSelectionIntent
): WorkspaceConversationSelection {
	const baseline = selectionFromPlan(candidate, plan);

	return {
		...baseline,
		workspace: {
			rootID: intent.workspace.rootID,
			artifactID: intent.workspace.artifactID,
		},
		workspaceRevision: intent.workspace.expectedRevision || baseline.workspaceRevision,
		contextRefs: applyArtifactOverrides(baseline.contextRefs ?? [], intent.context),
		skillRefs: applyArtifactOverrides(baseline.skillRefs ?? [], intent.skills),
		mcpRefs: applyMCPOverrides(baseline.mcpRefs ?? [], intent.mcp),
	};
}

function candidatesFor(directories: WorkspaceDirectoryView[]): ComposerWorkspaceCandidate[] {
	return directories.flatMap(directory =>
		directory.workspaces.map(workspace => ({
			directory,
			workspace,
		}))
	);
}

function candidateForRef(
	candidates: ComposerWorkspaceCandidate[],
	ref: ArtifactRef
): ComposerWorkspaceCandidate | undefined {
	return candidates.find(candidate => artifactRefKey(workspaceRefOf(candidate)) === artifactRefKey(ref));
}

function isCandidateAvailable(candidate: ComposerWorkspaceCandidate): boolean {
	if (workspaceRuntimeSourceIssue(candidate.directory)) {
		return false;
	}

	const artifact = candidate.workspace.workspace.artifact;

	return candidate.directory.enabled && artifact.enabled && artifact.state === ArtifactState.Available;
}

export function useComposerWorkspace({
	applyWorkspaceSkillSelectionState,
	getCurrentActiveSkillRefs,
}: UseComposerWorkspaceArgs): ComposerWorkspaceController {
	const loadDirectories = useCallback(async (signal: AbortSignal) => {
		const directories = await workspaceAppAPI.listComposerWorkspaceDirectories();
		throwIfAborted(signal);

		return directories;
	}, []);

	const {
		data: directories,
		error: directoriesError,
		isLoading: initialDirectoriesLoading,
		isRefreshing: directoriesRefreshing,
		reloadOrThrow,
		setData: setDirectories,
	} = useAsyncResource(loadDirectories, {
		initialData: [] as WorkspaceDirectoryView[],
	});

	const [selection, setSelection] = useState<WorkspaceConversationSelection>();
	const [workspace, setWorkspace] = useState<ComposerWorkspaceCandidate>();
	const [plan, setPlan] = useState<WorkspaceRuntimePlan>();
	const [selectionLoading, setSelectionLoading] = useState(false);
	const [selectionError, setSelectionError] = useState<string | null>(null);

	const requestVersion = useRef(0);
	const selectionRef = useRef<WorkspaceConversationSelection | undefined>(undefined);

	const workspaces = useMemo(() => candidatesFor(directories), [directories]);

	const replaceSelection = useCallback((next: WorkspaceConversationSelection | undefined) => {
		const cloned = cloneSelection(next);
		selectionRef.current = cloned;
		setSelection(cloned);
	}, []);

	const syncWorkspaceSkills = useCallback(
		async (nextSelection: WorkspaceConversationSelection | undefined, nextPlan: WorkspaceRuntimePlan | undefined) => {
			const selected = new Set((nextSelection?.skillRefs ?? []).map(ref => artifactRefKey(ref.artifact)));
			const enabled = (nextPlan?.skills.skills ?? [])
				.filter(
					skill => skill.insert === WorkspaceInsertTarget.Instructions && selected.has(artifactRefKey(skill.artifact))
				)
				.map(skill => skill.artifact as ArtifactRef);

			const enabledKeys = new Set(enabled.map(value => artifactRefKey(value)));
			const active = getCurrentActiveSkillRefs().filter(value => enabledKeys.has(artifactRefKey(value)));

			await applyWorkspaceSkillSelectionState(enabled, active);
		},
		[applyWorkspaceSkillSelectionState, getCurrentActiveSkillRefs]
	);

	const resolveCandidate = useCallback(
		async (
			candidate: ComposerWorkspaceCandidate,
			existingSelection?: WorkspaceConversationSelection,
			intent?: WorkspaceSelectionIntent,
			refreshedPlan?: WorkspaceRuntimePlan
		) => {
			const version = requestVersion.current + 1;
			requestVersion.current = version;
			setSelectionLoading(true);
			setSelectionError(null);

			const sourceIssue = workspaceRuntimeSourceIssue(candidate.directory);
			if (sourceIssue) {
				const unavailableSelection = cloneSelection(existingSelection) ?? {
					workspace: workspaceRefOf(candidate),
					displayName: workspaceDisplayName(candidate.directory, candidate.workspace),
					workspaceRevision: intent?.workspace.expectedRevision ?? candidate.workspace.workspace.artifact.revision,
				};

				replaceSelection(unavailableSelection);
				setWorkspace(candidate);
				setPlan(undefined);

				try {
					await syncWorkspaceSkills(undefined, undefined);
					if (requestVersion.current === version) {
						setSelectionError(`${sourceIssue.message}. Refresh or recover the Workspace before using it.`);
					}
				} finally {
					if (requestVersion.current === version) {
						setSelectionLoading(false);
					}
				}

				return;
			}

			try {
				const nextPlan =
					refreshedPlan ??
					(await workspaceAppAPI.resolveWorkspaceRuntimePlan(workspaceRefOf(candidate), {
						requireComplete: false,
					}));
				if (requestVersion.current !== version) {
					return;
				}

				const baseline = selectionFromPlan(candidate, nextPlan);
				const restored = cloneSelection(existingSelection);
				const nextSelection = intent
					? selectionFromSessionIntent(candidate, nextPlan, intent)
					: restored
						? {
								...baseline,
								...restored,
								contextRefs: restored.contextRefs ?? baseline.contextRefs,
								skillRefs: restored.skillRefs ?? baseline.skillRefs,
								mcpRefs: restored.mcpRefs ?? baseline.mcpRefs,
							}
						: baseline;

				replaceSelection(nextSelection);
				setWorkspace(candidate);
				setPlan(nextPlan);
				await syncWorkspaceSkills(nextSelection, nextPlan);

				if (requestVersion.current === version) {
					setSelectionError(null);
				}
			} catch (cause) {
				if (requestVersion.current === version) {
					setPlan(undefined);
					setWorkspace(undefined);
					setSelectionError(cause instanceof Error ? cause.message : 'The selected Workspace could not be resolved.');
				}
				throw cause;
			} finally {
				if (requestVersion.current === version) {
					setSelectionLoading(false);
				}
			}
		},
		[replaceSelection, syncWorkspaceSkills]
	);

	const refreshWorkspaces = useCallback(async () => {
		await workspaceAppAPI.listComposerWorkspaceDirectories(true);

		try {
			await reloadOrThrow();
		} catch {
			// The async resource publishes the error while retaining existing data.
		}
	}, [reloadOrThrow]);

	const attachWorkspace = useCallback(
		async (candidate: ComposerWorkspaceCandidate) => {
			if (!isCandidateAvailable(candidate)) {
				throw new Error(
					workspaceRuntimeSourceIssue(candidate.directory)?.message ??
						'This Workspace is not currently enabled and available.'
				);
			}
			await resolveCandidate(candidate);
		},
		[resolveCandidate]
	);

	const attachWorkspaceByRef = useCallback(
		async (reference: ArtifactRef) => {
			const refreshedDirectories = await workspaceAppAPI.listComposerWorkspaceDirectories(true);
			setDirectories(refreshedDirectories);

			const candidate = candidateForRef(candidatesFor(refreshedDirectories), reference);
			if (!candidate) {
				throw new Error(
					'Workspace setup completed, but the selected Workspace is not available in an application-visible directory.'
				);
			}

			await attachWorkspace(candidate);
		},
		[attachWorkspace, setDirectories]
	);

	const detachWorkspace = useCallback(async () => {
		requestVersion.current += 1;
		replaceSelection(undefined);
		setWorkspace(undefined);
		setPlan(undefined);
		setSelectionError(null);
		setSelectionLoading(false);
		await syncWorkspaceSkills(undefined, undefined);
	}, [replaceSelection, syncWorkspaceSkills]);

	useEffect(() => {
		return subscribeWorkspaceCatalogChange(change => {
			void (async () => {
				const refreshedDirectories = await workspaceAppAPI.listComposerWorkspaceDirectories(true);
				setDirectories(refreshedDirectories);

				const currentSelection = selectionRef.current;
				if (!currentSelection || currentSelection.workspace.rootID !== change.rootID) {
					return;
				}

				if (change.resetSelections) {
					await detachWorkspace();
					return;
				}

				const candidate = candidateForRef(candidatesFor(refreshedDirectories), currentSelection.workspace);
				if (!candidate) {
					setWorkspace(undefined);
					setPlan(undefined);
					setSelectionError('The selected Workspace is no longer effective in its directory.');
					await syncWorkspaceSkills(undefined, undefined);
					return;
				}

				await resolveCandidate(candidate, currentSelection);
			})().catch((cause: unknown) => {
				if (selectionRef.current?.workspace.rootID === change.rootID) {
					setSelectionError(cause instanceof Error ? cause.message : 'Workspace status could not be reloaded.');
				}
			});
		});
	}, [detachWorkspace, resolveCandidate, setDirectories, syncWorkspaceSkills]);

	const restoreSelection = useCallback(
		async (nextSelection?: WorkspaceConversationSelection) => {
			if (!nextSelection) {
				await detachWorkspace();
				return;
			}

			const version = ++requestVersion.current;
			let nextDirectories = directories;
			let candidate = candidateForRef(candidatesFor(nextDirectories), nextSelection.workspace);

			if (!candidate) {
				nextDirectories = await workspaceAppAPI.listComposerWorkspaceDirectories();
				if (requestVersion.current !== version) {
					return;
				}
				setDirectories(nextDirectories);
				candidate = candidateForRef(candidatesFor(nextDirectories), nextSelection.workspace);
			}

			if (!candidate) {
				replaceSelection(nextSelection);
				setWorkspace(undefined);
				setPlan(undefined);
				setSelectionError('The Workspace selected by this conversation is no longer effective in its directory.');
				await syncWorkspaceSkills(undefined, undefined);
				return;
			}

			await resolveCandidate(candidate, nextSelection);
		},
		[detachWorkspace, directories, replaceSelection, resolveCandidate, setDirectories, syncWorkspaceSkills]
	);

	const restoreSessionIntent = useCallback(
		async (intent?: WorkspaceSelectionIntent) => {
			if (!intent) {
				await detachWorkspace();
				return;
			}

			const version = ++requestVersion.current;
			let nextDirectories = directories;
			let candidate = candidateForRef(candidatesFor(nextDirectories), {
				rootID: intent.workspace.rootID,
				artifactID: intent.workspace.artifactID,
			});

			if (!candidate) {
				nextDirectories = await workspaceAppAPI.listComposerWorkspaceDirectories(true);
				if (requestVersion.current !== version) {
					return;
				}
				setDirectories(nextDirectories);
				candidate = candidateForRef(candidatesFor(nextDirectories), {
					rootID: intent.workspace.rootID,
					artifactID: intent.workspace.artifactID,
				});
			}

			if (!candidate) {
				replaceSelection({
					workspace: {
						rootID: intent.workspace.rootID,
						artifactID: intent.workspace.artifactID,
					},
					workspaceRevision: intent.workspace.expectedRevision,
				});
				setWorkspace(undefined);
				setPlan(undefined);
				setSelectionError('The Session-selected Workspace is no longer effective in its directory.');
				await syncWorkspaceSkills(undefined, undefined);
				return;
			}

			await resolveCandidate(candidate, undefined, intent);
		},
		[detachWorkspace, directories, replaceSelection, resolveCandidate, setDirectories, syncWorkspaceSkills]
	);

	const updateSelectionFromCurrentContents = useCallback(async () => {
		if (!workspace || !plan) {
			return;
		}

		const next = selectionFromPlan(workspace, plan);
		replaceSelection(next);
		await syncWorkspaceSkills(next, plan);
	}, [plan, replaceSelection, syncWorkspaceSkills, workspace]);

	const toggleContext = useCallback(
		(context: WorkspacePromptContribution, selected: boolean) => {
			const current = selectionRef.current;
			if (!current) {
				return;
			}

			const refs = new Map((current.contextRefs ?? []).map(ref => [artifactRefKey(ref.artifact), ref]));
			if (selected) {
				refs.set(artifactRefKey(context.artifact), contextRefOf(context));
			} else {
				refs.delete(artifactRefKey(context.artifact));
			}

			replaceSelection({
				...current,
				contextRefs: [...refs.values()],
			});
		},
		[replaceSelection]
	);

	const toggleSkill = useCallback(
		async (skill: WorkspaceSkill, selected: boolean) => {
			if (skill.insert !== WorkspaceInsertTarget.Instructions) {
				return;
			}

			const current = selectionRef.current;
			if (!current) {
				return;
			}

			const refs = new Map((current.skillRefs ?? []).map(ref => [artifactRefKey(ref.artifact), ref]));
			if (selected) {
				refs.set(artifactRefKey(skill.artifact), skillRefOf(skill));
			} else {
				refs.delete(artifactRefKey(skill.artifact));
			}

			const next = {
				...current,
				skillRefs: [...refs.values()],
			};
			replaceSelection(next);
			await syncWorkspaceSkills(next, plan);
		},
		[plan, replaceSelection, syncWorkspaceSkills]
	);

	const toggleMCP = useCallback(
		(server: WorkspaceMCPServer, selected: boolean) => {
			const current = selectionRef.current;
			if (!current) {
				return;
			}

			const refs = new Map((current.mcpRefs ?? []).map(ref => [artifactRefKey(ref.artifact), ref] as const));
			if (selected) {
				refs.set(artifactRefKey(server.artifact), {
					artifact: { ...server.artifact },
					name: server.name,
					definitionDigest: server.definitionDigest,
					artifactRevision: server.artifactRevision,
				});
			} else {
				refs.delete(artifactRefKey(server.artifact));
			}

			replaceSelection({ ...current, mcpRefs: [...refs.values()] });
		},
		[replaceSelection]
	);

	const setSkillActive = useCallback(
		async (skill: WorkspaceSkill, active: boolean) => {
			if (skill.insert !== WorkspaceInsertTarget.Instructions) {
				return;
			}

			const current = selectionRef.current;
			if (!current || !plan) {
				return;
			}

			const selectedSkillKeys = new Set((current.skillRefs ?? []).map(ref => artifactRefKey(ref.artifact)));
			if (!selectedSkillKeys.has(artifactRefKey(skill.artifact))) {
				return;
			}

			const enabled = plan.skills.skills
				.filter(
					candidate =>
						candidate.insert === WorkspaceInsertTarget.Instructions &&
						selectedSkillKeys.has(artifactRefKey(candidate.artifact))
				)
				.map(candidate => candidate.artifact as ArtifactRef);
			const enabledKeys = new Set(
				enabled.map(e => {
					return artifactRefKey(e);
				})
			);
			const activeByKey = new Map(
				getCurrentActiveSkillRefs()
					.filter(ref => enabledKeys.has(artifactRefKey(ref)))
					.map(ref => [artifactRefKey(ref), ref] as const)
			);

			if (active) {
				activeByKey.set(artifactRefKey(skill.artifact), skill.artifact as ArtifactRef);
			} else {
				activeByKey.delete(artifactRefKey(skill.artifact));
			}

			await applyWorkspaceSkillSelectionState(enabled, [...activeByKey.values()]);
		},
		[applyWorkspaceSkillSelectionState, getCurrentActiveSkillRefs, plan]
	);

	const removeContextRef = useCallback(
		(artifact: ArtifactRef) => {
			const current = selectionRef.current;
			if (!current) {
				return;
			}

			replaceSelection({
				...current,
				contextRefs: (current.contextRefs ?? []).filter(
					ref => artifactRefKey(ref.artifact) !== artifactRefKey(artifact)
				),
			});
		},
		[replaceSelection]
	);

	const removeSkillRef = useCallback(
		async (artifact: ArtifactRef) => {
			const current = selectionRef.current;
			if (!current) {
				return;
			}

			const next = {
				...current,
				skillRefs: (current.skillRefs ?? []).filter(ref => artifactRefKey(ref.artifact) !== artifactRefKey(artifact)),
			};
			replaceSelection(next);
			await syncWorkspaceSkills(next, plan);
		},
		[plan, replaceSelection, syncWorkspaceSkills]
	);

	const removeMCPRef = useCallback(
		(artifact: ArtifactRef) => {
			const current = selectionRef.current;
			if (!current) {
				return;
			}

			replaceSelection({
				...current,
				mcpRefs: (current.mcpRefs ?? []).filter(ref => artifactRefKey(ref.artifact) !== artifactRefKey(artifact)),
			});
		},
		[replaceSelection]
	);

	const refreshSelectedWorkspace = useCallback(async () => {
		const current = workspace;
		const currentSelection = selectionRef.current;
		if (!current || !currentSelection) {
			return;
		}

		const contentRefresh = workspaceAppAPI.contentRefresh;
		if (!contentRefresh) {
			throw new Error('Workspace content refresh is unavailable in this app host.');
		}

		try {
			const refreshedResult = await contentRefresh.refresh({
				workspace: { ...currentSelection.workspace },
				selection: workspaceRuntimeSelectionFromConversationSelection(currentSelection),
			});
			const refreshedDirectory = refreshedResult.directory;
			const nextDirectories = [
				...directories.filter(directory => directory.ref.rootID !== refreshedDirectory.ref.rootID),
				refreshedDirectory,
			];

			setDirectories(nextDirectories);

			const candidate = candidateForRef(candidatesFor(nextDirectories), currentSelection.workspace);
			if (!candidate) {
				setWorkspace(undefined);
				setPlan(undefined);
				setSelectionError('The selected Workspace is no longer effective after refresh.');
				await syncWorkspaceSkills(undefined, undefined);
				return;
			}

			await resolveCandidate(candidate, currentSelection, undefined, refreshedResult.plan);
		} catch (cause) {
			/*
			 * A source-unavailable refresh can persist health successfully while
			 * strict runtime-plan construction fails. Reload the degraded view
			 * before surfacing the focused source error.
			 */
			const refreshedDirectories = await workspaceAppAPI.listComposerWorkspaceDirectories(true).catch(() => undefined);
			if (!refreshedDirectories) {
				throw cause;
			}

			setDirectories(refreshedDirectories);

			const candidate = candidateForRef(candidatesFor(refreshedDirectories), currentSelection.workspace);
			const sourceIssue = candidate ? workspaceRuntimeSourceIssue(candidate.directory) : undefined;
			if (!candidate || !sourceIssue) {
				throw cause;
			}

			setWorkspace(candidate);
			setPlan(undefined);
			await syncWorkspaceSkills(undefined, undefined);
			setSelectionError(`${sourceIssue.message}. Refresh or recover the Workspace before using it.`);
			throw new Error(sourceIssue.message, { cause: cause });
		}
	}, [directories, resolveCandidate, setDirectories, syncWorkspaceSkills, workspace]);

	const selectedContextIDs = useMemo(
		() => new Set((selection?.contextRefs ?? []).map(ref => artifactRefKey(ref.artifact))),
		[selection]
	);
	const selectedSkillIDs = useMemo(
		() => new Set((selection?.skillRefs ?? []).map(ref => artifactRefKey(ref.artifact))),
		[selection]
	);
	const selectedMCPIDs = useMemo(
		() => new Set((selection?.mcpRefs ?? []).map(ref => artifactRefKey(ref.artifact))),
		[selection]
	);

	const contexts = plan?.prompt.contributions ?? [];
	const skills = plan?.skills.skills ?? [];
	const contextsByRef = new Map(contexts.map(value => [artifactRefKey(value.artifact), value]));
	const skillsByRef = new Map(skills.map(value => [artifactRefKey(value.artifact), value]));
	const mcpByRef = new Map((plan?.mcpServers.servers ?? []).map(value => [artifactRefKey(value.artifact), value]));

	const missingContextRefs = (selection?.contextRefs ?? []).filter(
		ref => !contextsByRef.has(artifactRefKey(ref.artifact))
	);
	const missingSkillRefs = (selection?.skillRefs ?? []).filter(ref => !skillsByRef.has(artifactRefKey(ref.artifact)));
	const missingMCPRefs = (selection?.mcpRefs ?? []).filter(ref => !mcpByRef.has(artifactRefKey(ref.artifact)));

	const changedCount = [...(selection?.contextRefs ?? []), ...(selection?.skillRefs ?? [])].filter(ref => {
		const current = contextsByRef.get(artifactRefKey(ref.artifact)) ?? skillsByRef.get(artifactRefKey(ref.artifact));
		return (
			current !== undefined &&
			((ref.definitionDigest !== undefined && ref.definitionDigest !== current.definitionDigest) ||
				(ref.artifactRevision !== undefined && ref.artifactRevision !== current.artifactRevision))
		);
	}).length;

	const capabilityIssues = (plan?.capabilities.occurrences ?? []).filter(occurrence => {
		return occurrence.required && occurrence.status.toString() !== 'available';
	});

	const blockingError = selectionLoading
		? 'Workspace selection is still resolving. Wait for it to finish before sending.'
		: selection && !workspace
			? (selectionError ?? 'The selected Workspace is no longer effective. Detach it or select another Workspace.')
			: workspace && !isCandidateAvailable(workspace)
				? (workspaceRuntimeSourceIssue(workspace.directory)?.message ??
					'The selected Workspace is disabled or unavailable.')
				: null;

	return {
		directories,
		workspaces,
		workspacesLoading: initialDirectoriesLoading || directoriesRefreshing,
		workspacesLoadError: directoriesError
			? directoriesError instanceof Error
				? directoriesError.message
				: 'Workspace directories could not be loaded.'
			: null,
		selection,
		workspace,
		plan,
		contexts,
		skills,
		selectionLoading,
		catalogKnown: plan !== undefined,
		selectionError,
		blockingError,
		selectedContextIDs,
		selectedSkillIDs,
		selectedMCPIDs,
		missingContextRefs,
		missingSkillRefs,
		missingMCPRefs,
		changedCount,
		attentionCount:
			missingContextRefs.length +
			missingSkillRefs.length +
			missingMCPRefs.length +
			changedCount +
			capabilityIssues.length +
			(selectionError ? 1 : 0),
		capabilityIssues,
		refreshWorkspaces,
		attachWorkspace,
		attachWorkspaceByRef,
		restoreSelection,
		restoreSessionIntent,
		detachWorkspace,
		updateSelectionFromCurrentContents,
		toggleContext,
		toggleSkill,
		setSkillActive,
		toggleMCP,
		removeContextRef,
		removeSkillRef,
		removeMCPRef,
		refreshSelectedWorkspace,
		getSelectionSnapshot: () => cloneSelection(selectionRef.current),
	};
}
