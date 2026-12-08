import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { ArtifactRef, CapabilityOccurrence } from '@/spec/artifact';
import type { SessionArtifactOverride, SessionWorkspaceSelectionIntent } from '@/spec/session_base';
import type { MCPServerOverride } from '@/spec/session_mcp';
import type { SkillRef } from '@/spec/skill';
import type {
	WorkspaceConversationResourceSelectionRef,
	WorkspaceConversationSelection,
	WorkspaceDirectoryView,
	WorkspaceMCPServer,
	WorkspacePromptContribution,
	WorkspaceRef,
	WorkspaceRuntimePlan,
	WorkspaceSkill,
} from '@/spec/workspace';
import { artifactRefKey, ArtifactState } from '@/spec/artifact';
import { SessionCollectionOverrideMode } from '@/spec/session_core';
import { SkillSessionSyncMode } from '@/spec/skill';
import { WorkspaceInsertTarget } from '@/spec/workspace';

import { throwIfAborted } from '@/lib/async_utils';

import { useAsyncResource } from '@/hooks/use_async_resource';

import { workspaceManagementAPI } from '@/apis/baseapi';

import { workspaceDisplayName } from '@/workspaces/workspace_presentation';

interface SkillSelectionApplyOptions {
	syncSession?: SkillSessionSyncMode;
	forceResetSession?: boolean;
}

export interface UseComposerWorkspaceArgs {
	applyWorkspaceSkillSelectionState: (
		workspace: WorkspaceRef | undefined,
		workspaceEnabled: SkillRef[],
		workspaceActive: SkillRef[],
		options?: SkillSelectionApplyOptions
	) => Promise<void>;
	getCurrentActiveSkillRefs: () => SkillRef[];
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
	restoreSelection: (selection?: WorkspaceConversationSelection, syncSkills?: boolean) => Promise<void>;
	restoreSessionIntent: (intent?: SessionWorkspaceSelectionIntent, syncSkills?: boolean) => Promise<void>;
	detachWorkspace: (syncSkills?: boolean) => Promise<void>;
	updateSelectionFromCurrentContents: () => Promise<void>;
	toggleContext: (context: WorkspacePromptContribution, selected: boolean) => void;
	toggleSkill: (skill: WorkspaceSkill, selected: boolean) => Promise<void>;
	setSkillActive: (skill: WorkspaceSkill, active: boolean) => Promise<void>;
	toggleMCP: (server: WorkspaceMCPServer, selected: boolean) => void;
	removeContextRef: (artifact: ArtifactRef) => void;
	removeSkillRef: (artifact: ArtifactRef) => Promise<void>;
	removeMCPRef: (artifact: ArtifactRef) => void;
	refreshSelectedWorkspace: () => Promise<void>;
	createWorkspaceDirectory: (path: string) => Promise<void>;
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
	overrides: SessionArtifactOverride[] | undefined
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
		if (!byKey.has(key)) {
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
		if (!byKey.has(key)) {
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
	intent: SessionWorkspaceSelectionIntent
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
	const artifact = candidate.workspace.workspace.artifact;
	return candidate.directory.enabled && artifact.enabled && artifact.state === ArtifactState.Available;
}

interface ComposerWorkspaceCatalog {
	directories: WorkspaceDirectoryView[];
	defaultWorkspace: ArtifactRef | null;
}

export function useComposerWorkspace({
	applyWorkspaceSkillSelectionState,
	getCurrentActiveSkillRefs,
}: UseComposerWorkspaceArgs): ComposerWorkspaceController {
	const loadDirectories = useCallback(async (signal: AbortSignal) => {
		const [directories, defaultWorkspace] = await Promise.all([
			workspaceManagementAPI.listComposerWorkspaceDirectories(),
			workspaceManagementAPI.getDefaultWorkspace().catch(() => null),
		]);
		throwIfAborted(signal);

		return {
			directories,
			defaultWorkspace,
		} satisfies ComposerWorkspaceCatalog;
	}, []);

	const {
		data: workspaceCatalog,
		error: directoriesError,
		isLoading: initialDirectoriesLoading,
		isRefreshing: directoriesRefreshing,
		hasResolved,
		reloadOrThrow,
		setData: setDirectories,
	} = useAsyncResource(loadDirectories, {
		initialData: {
			directories: [],
			defaultWorkspace: null,
		} satisfies ComposerWorkspaceCatalog,
	});
	const directories = workspaceCatalog.directories;
	const defaultWorkspace = workspaceCatalog.defaultWorkspace;

	const [selection, setSelection] = useState<WorkspaceConversationSelection>();
	const [workspace, setWorkspace] = useState<ComposerWorkspaceCandidate>();
	const [plan, setPlan] = useState<WorkspaceRuntimePlan>();
	const [selectionLoading, setSelectionLoading] = useState(false);
	const [selectionError, setSelectionError] = useState<string | null>(null);

	const requestVersion = useRef(0);
	const selectionRef = useRef<WorkspaceConversationSelection | undefined>(undefined);
	const initialDefaultHandledRef = useRef(false);

	const workspaces = useMemo(() => candidatesFor(directories), [directories]);

	const replaceSelection = useCallback((next: WorkspaceConversationSelection | undefined) => {
		const cloned = cloneSelection(next);
		selectionRef.current = cloned;
		setSelection(cloned);
	}, []);

	const syncWorkspaceSkills = useCallback(
		async (
			nextSelection: WorkspaceConversationSelection | undefined,
			nextPlan: WorkspaceRuntimePlan | undefined,
			syncSession: SkillSessionSyncMode
		) => {
			const selected = new Set((nextSelection?.skillRefs ?? []).map(ref => artifactRefKey(ref.artifact)));
			const enabled = (nextPlan?.skills.skills ?? [])
				.filter(
					skill => skill.insert === WorkspaceInsertTarget.Instructions && selected.has(artifactRefKey(skill.artifact))
				)
				.map(skill => skill.artifact as SkillRef);

			const enabledKeys = new Set(enabled.map(value => artifactRefKey(value)));
			const active = getCurrentActiveSkillRefs().filter(value => enabledKeys.has(artifactRefKey(value)));

			await applyWorkspaceSkillSelectionState(nextSelection?.workspace, enabled, active, { syncSession });
		},
		[applyWorkspaceSkillSelectionState, getCurrentActiveSkillRefs]
	);

	const resolveCandidate = useCallback(
		async (
			candidate: ComposerWorkspaceCandidate,
			existingSelection?: WorkspaceConversationSelection,
			syncSession = SkillSessionSyncMode.EnsureIfEnabled,
			intent?: SessionWorkspaceSelectionIntent
		) => {
			const version = requestVersion.current + 1;
			requestVersion.current = version;
			setSelectionLoading(true);
			setSelectionError(null);

			try {
				const nextPlan = await workspaceManagementAPI.resolveWorkspaceRuntimePlan(workspaceRefOf(candidate), {
					requireComplete: false,
				});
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
				await syncWorkspaceSkills(nextSelection, nextPlan, syncSession);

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
		workspaceManagementAPI.invalidateComposerWorkspaceCatalog();

		try {
			await reloadOrThrow();
		} catch {
			// The async resource publishes the error while retaining existing data.
		}
	}, [reloadOrThrow]);

	const attachWorkspace = useCallback(
		async (candidate: ComposerWorkspaceCandidate) => {
			initialDefaultHandledRef.current = true;
			if (!isCandidateAvailable(candidate)) {
				throw new Error('This Workspace is not currently enabled and available.');
			}
			await resolveCandidate(candidate);
		},
		[resolveCandidate]
	);

	const detachWorkspace = useCallback(
		async (syncSkills = true) => {
			requestVersion.current += 1;
			initialDefaultHandledRef.current = true;
			replaceSelection(undefined);
			setWorkspace(undefined);
			setPlan(undefined);
			setSelectionError(null);
			setSelectionLoading(false);

			if (syncSkills) {
				await syncWorkspaceSkills(undefined, undefined, SkillSessionSyncMode.IfSessionExists);
			}
		},
		[replaceSelection, syncWorkspaceSkills]
	);

	const restoreSelection = useCallback(
		async (nextSelection?: WorkspaceConversationSelection, syncSkills = true) => {
			if (!nextSelection) {
				await detachWorkspace(syncSkills);
				return;
			}
			initialDefaultHandledRef.current = true;

			let nextDirectories = directories;
			let candidate = candidateForRef(candidatesFor(nextDirectories), nextSelection.workspace);

			if (!candidate) {
				nextDirectories = await workspaceManagementAPI.listComposerWorkspaceDirectories();
				setDirectories(previous => ({ ...previous, directories: nextDirectories }));
				candidate = candidateForRef(candidatesFor(nextDirectories), nextSelection.workspace);
			}

			if (!candidate) {
				replaceSelection(nextSelection);
				setWorkspace(undefined);
				setPlan(undefined);
				setSelectionError('The Workspace selected by this conversation is no longer effective in its directory.');
				await syncWorkspaceSkills(
					undefined,
					undefined,
					syncSkills ? SkillSessionSyncMode.IfSessionExists : SkillSessionSyncMode.None
				);
				return;
			}

			await resolveCandidate(
				candidate,
				nextSelection,
				syncSkills ? SkillSessionSyncMode.EnsureIfEnabled : SkillSessionSyncMode.None
			);
		},
		[detachWorkspace, directories, replaceSelection, resolveCandidate, setDirectories, syncWorkspaceSkills]
	);

	const restoreSessionIntent = useCallback(
		async (intent?: SessionWorkspaceSelectionIntent, syncSkills = true) => {
			if (!intent) {
				await detachWorkspace(syncSkills);
				return;
			}
			initialDefaultHandledRef.current = true;

			let nextDirectories = directories;
			let candidate = candidateForRef(candidatesFor(nextDirectories), {
				rootID: intent.workspace.rootID,
				artifactID: intent.workspace.artifactID,
			});

			if (!candidate) {
				nextDirectories = await workspaceManagementAPI.listComposerWorkspaceDirectories(true);
				setDirectories(previous => ({ ...previous, directories: nextDirectories }));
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
				await syncWorkspaceSkills(undefined, undefined, SkillSessionSyncMode.None);
				return;
			}

			await resolveCandidate(candidate, undefined, SkillSessionSyncMode.None, intent);
		},
		[detachWorkspace, directories, replaceSelection, resolveCandidate, setDirectories, syncWorkspaceSkills]
	);

	const updateSelectionFromCurrentContents = useCallback(async () => {
		if (!workspace || !plan) {
			return;
		}

		const next = selectionFromPlan(workspace, plan);
		replaceSelection(next);
		await syncWorkspaceSkills(next, plan, SkillSessionSyncMode.IfSessionExists);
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
			await syncWorkspaceSkills(next, plan, SkillSessionSyncMode.IfSessionExists);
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
				.map(candidate => candidate.artifact as SkillRef);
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
				activeByKey.set(artifactRefKey(skill.artifact), skill.artifact as SkillRef);
			} else {
				activeByKey.delete(artifactRefKey(skill.artifact));
			}

			await applyWorkspaceSkillSelectionState(current.workspace, enabled, [...activeByKey.values()], {
				syncSession: SkillSessionSyncMode.IfSessionExists,
			});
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
			await syncWorkspaceSkills(next, plan, SkillSessionSyncMode.IfSessionExists);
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

		const refreshed = await workspaceManagementAPI.refreshWorkspaceDirectory(current.directory.ref);
		setDirectories(previous => ({
			...previous,
			directories: previous.directories.map(directory =>
				directory.ref.rootID === refreshed.ref.rootID ? refreshed : directory
			),
		}));

		const candidate = candidateForRef(
			candidatesFor([...directories.filter(directory => directory.ref.rootID !== refreshed.ref.rootID), refreshed]),
			currentSelection.workspace
		);

		if (!candidate) {
			setWorkspace(undefined);
			setPlan(undefined);
			setSelectionError('The selected Workspace is no longer effective after refresh.');
			return;
		}

		await resolveCandidate(candidate, currentSelection, SkillSessionSyncMode.IfSessionExists);
	}, [directories, resolveCandidate, setDirectories, workspace]);

	const createWorkspaceDirectory = useCallback(
		async (path: string) => {
			const directory = await workspaceManagementAPI.registerWorkspaceDirectory(path);
			setDirectories(previous => {
				const withoutCurrent = previous.directories.filter(value => value.ref.rootID !== directory.ref.rootID);
				return { ...previous, directories: [...withoutCurrent, directory] };
			});

			const candidate = candidatesFor([directory])[0];
			if (!candidate) {
				throw new Error(
					'The directory was registered, but it has no effective Workspace. Fix any Workspace manifest diagnostics and refresh.'
				);
			}

			await attachWorkspace(candidate);
		},
		[attachWorkspace, setDirectories]
	);

	useEffect(() => {
		if (!hasResolved || initialDefaultHandledRef.current || selectionRef.current || selectionLoading) {
			return;
		}

		initialDefaultHandledRef.current = true;

		if (!defaultWorkspace) {
			return;
		}

		const candidate = candidateForRef(workspaces, defaultWorkspace);

		if (!candidate || !isCandidateAvailable(candidate)) {
			return;
		}

		// oxlint-disable-next-line react/set-state-in-effect
		void resolveCandidate(candidate).catch(() => undefined);
	}, [defaultWorkspace, hasResolved, resolveCandidate, selectionLoading, workspaces]);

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
				? 'The selected Workspace is disabled or unavailable.'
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
		createWorkspaceDirectory,
		getSelectionSnapshot: () => cloneSelection(selectionRef.current),
	};
}
