import { mapWithConcurrency, throwIfAborted } from '@/lib/async_utils';
import { createSharedAsyncCatalog } from '@/lib/shared_async_catalog';

import * as skillAggregate from '@/apis/skills/skill_aggregate';
import * as skillStore from '@/apis/skills/skill_store';

import type {
	ArtifactRef,
	ArtifactRootID,
	ArtifactSourceID,
	CapabilityPlan,
	CapabilityTarget,
	StoreArtifact,
	StoreArtifactSourceSummary,
} from '@/appsdk/artifacts/artifact';
import type {
	AddPluginArtifactMemberRequest,
	AddPluginMemberRequest,
	ArtifactPluginMembershipView,
	CreatePluginRequest,
	DeletePluginRequest,
	PluginCapabilityPlan,
	PluginListItem,
	PluginView,
	RemovePluginMemberRequest,
	UpdatePluginRequest,
} from '@/appsdk/artifacts/plugin';
import type { IModelManagementAPI, ModelManagementItem } from '@/appsdk/models/model_management_interface';
import type {
	InstructionSkillPreviewRequest,
	InstructionSkillPreviewResult,
	UserMessageSkillTemplatePreparationRequest,
	UserMessageSkillTemplateResult,
} from '@/appsdk/sessions/base';
import type { IWorkflowSessionAppAPI } from '@/appsdk/sessions/session_app_interface';
import type {
	ArtifactSkillDetails,
	ArtifactSkillFilter,
	ArtifactSkillSummary,
	ManagedSkillCreateRequest,
	ManagedSkillCreateResult,
	ManagedSkillReplaceRequest,
	ManagedSkillReplaceResult,
	ResolvedArtifactSkill,
	SkillArgument,
	SkillDirectoryRegistration,
	SkillDocumentInput,
	SkillPathRegistration,
	SkillPathRegistrationResult,
	SkillResourceInfo,
	StoreManagedSkillDocument,
	StoreSkillListItem,
} from '@/appsdk/skills/skill';
import type { ISkillAppAPI } from '@/appsdk/skills/skill_app_interface';
import type { ISkillManagementAPI } from '@/appsdk/skills/skill_management_interface';
import type { ISkillManagementPageAPI } from '@/appsdk/skills/skill_management_page_interface';
import type { ResolvedToolView } from '@/appsdk/tools/tool';
import type { IToolAppAPI } from '@/appsdk/tools/tool_app_interface';
import { artifactRefKey, ArtifactState, CapabilityResolutionStatus } from '@/appsdk/artifacts/artifact';
import { SkillInsert } from '@/appsdk/skills/skill';

export function skillRefKey(ref: ArtifactRef): string {
	return artifactRefKey(ref);
}

export function skillArtifactKey(ref: ArtifactRef): string {
	return JSON.stringify([ref.rootID, ref.artifactID]);
}

export function sameSkillArtifact(left: ArtifactRef, right: ArtifactRef): boolean {
	return left.rootID === right.rootID && left.artifactID === right.artifactID;
}

export function canManageSkillPlugin(plugin: PluginListItem): boolean {
	return !plugin.builtIn && (plugin.baseline || plugin.editable);
}

export function canWriteSkillPlugin(plugin: PluginListItem): boolean {
	return canManageSkillPlugin(plugin) && plugin.enabled && plugin.state === ArtifactState.Available;
}

function isSkillArtifactRef(ref: unknown): ref is ArtifactRef {
	if (ref === null || typeof ref !== 'object') {
		return false;
	}
	const value = ref as Partial<ArtifactRef>;
	return (
		typeof value.rootID === 'string' &&
		value.rootID.trim().length > 0 &&
		typeof value.artifactID === 'string' &&
		value.artifactID.trim().length > 0
	);
}

function dedupeSkillRefs(refs: ArtifactRef[] | null | undefined): ArtifactRef[] {
	const seen = new Set<string>();
	const out: ArtifactRef[] = [];
	for (const r of refs ?? []) {
		if (!isSkillArtifactRef(r)) {
			continue;
		}
		const key = skillRefKey(r);
		if (!seen.has(key)) {
			seen.add(key);
			out.push({ rootID: r.rootID, artifactID: r.artifactID });
		}
	}
	return out;
}

export const normalizeSkillRefs = (refs: ArtifactRef[] | null | undefined): ArtifactRef[] => {
	return dedupeSkillRefs(refs ?? []);
};

export const clampActiveSkillRefsToEnabled = (
	enabledRefs: ArtifactRef[] | null | undefined,
	activeRefs: ArtifactRef[] | null | undefined
): ArtifactRef[] => {
	const enabled = normalizeSkillRefs(enabledRefs);
	if (enabled.length === 0) {
		return [];
	}

	const allow = new Set(enabled.map(r => skillRefKey(r)));
	return dedupeSkillRefs(
		(activeRefs ?? []).filter(ref => {
			return allow.has(skillRefKey(ref));
		})
	);
};

export function isSkillsToolName(name: string | undefined): boolean {
	const n = (name ?? '').trim();
	return n.startsWith('skills-');
}

export interface SkillManagementPresentation {
	details?: ArtifactSkillDetails;
	summary?: ArtifactSkillSummary;
	document?: SkillDocumentInput;
	memberships?: ArtifactPluginMembershipView[];
	location?: string;
	resources?: SkillResourceInfo;
	runtimeWarnings?: string[];
	diagnostics?: StoreArtifact['diagnostics'];
	errors: string[];
}

export interface SkillPluginSkills {
	plugin: PluginView;
	skills: StoreSkillListItem[];
	diagnostics: string[];
}

export interface SkillRegistrationOutcome {
	source: StoreArtifactSourceSummary;
	attachedCount: number;
	warnings: string[];
}

export interface SkillRemovalOutcome {
	detached: boolean;
	purged: boolean;
	warning?: string;
}

export interface ComposerSkillCatalogItem {
	ref: ArtifactRef;
	name: string;
	displayName: string;
	description?: string;
	state: ArtifactState;
	enabled: boolean;
	builtIn: boolean;
	managed: boolean;
	revision: number;
	definitionDigest?: string;
	insert: SkillInsert | undefined;
	arguments?: SkillArgument[];
	tags?: string[];
	document?: SkillDocumentInput;
	location?: string;
	resources?: SkillResourceInfo;
	sourceID?: string;
	plugins: Array<{ ref: ArtifactRef; name: string; displayName: string }>;
	runtimeWarnings?: string[];
	metadataError?: string;
	hasArguments: boolean;
	hasResources: boolean;
	runtimeResolved: boolean;
	runtimeError?: string;
}

export interface PreparedInstructionSkillSource {
	skillRef: ArtifactRef;
	displayName: string;
	text: string;
}

interface ComposerSkillSummaryLoad {
	summary?: ArtifactSkillSummary;
	error?: string;
}

export interface SkillManagementPageData {
	plugins: PluginListItem[];
	skills: StoreSkillListItem[];
	presentations: Record<string, SkillManagementPresentation>;
}

const errorText = (error: unknown, fallback: string) =>
	error instanceof Error && error.message.trim() ? error.message : fallback;

export class SkillManagementAPI implements ISkillAppAPI, ISkillManagementAPI, ISkillManagementPageAPI {
	private readonly tools: IToolAppAPI;
	private readonly models: IModelManagementAPI;
	private readonly sessions: IWorkflowSessionAppAPI;

	constructor(tools: IToolAppAPI, models: IModelManagementAPI, sessions: IWorkflowSessionAppAPI) {
		this.tools = tools;
		this.models = models;
		this.sessions = sessions;
	}

	private readonly presentationLoads = new Map<string, Promise<SkillManagementPresentation>>();

	private readonly composerSkillCatalog = createSharedAsyncCatalog<ComposerSkillCatalogItem[]>(() =>
		this.loadComposerSkillCatalog()
	);

	invalidateComposerSkillsCatalog(): void {
		this.composerSkillCatalog.invalidate();
		this.presentationLoads.clear();
	}

	listComposerSkillCatalog(force = false): Promise<ComposerSkillCatalogItem[]> {
		return this.composerSkillCatalog.load(force);
	}

	async refreshSkillCatalog(): Promise<void> {
		await this.composerSkillCatalog.load(true);
	}

	private async loadComposerSkillCatalog(): Promise<ComposerSkillCatalogItem[]> {
		const [plugins, skills] = await Promise.all([
			skillStore.listSkillPluginsForManagement(),
			skillStore.listSkillsForManagement(),
		]);
		const pluginPlans = await mapWithConcurrency(plugins, 8, async plugin => {
			try {
				return {
					plugin,
					plan: await skillStore.resolveSkillPlugin(plugin.ref),
				};
			} catch {
				return {
					plugin,
					plan: undefined,
				};
			}
		});

		const eligibleSkillKeys = new Set<string>();
		const sourcePluginsBySkillKey = new Map<
			string,
			Array<{
				ref: ArtifactRef;
				name: string;
				displayName: string;
			}>
		>();

		for (const { plugin, plan } of pluginPlans) {
			for (const occurrence of plan?.occurrences ?? []) {
				const target = occurrence.target;
				if (occurrence.type !== 'skill' || !target?.artifact) {
					continue;
				}

				const skillRef = target.artifact;
				const key = skillArtifactKey(skillRef);
				const existingSources = sourcePluginsBySkillKey.get(key) ?? [];

				if (!existingSources.some(source => sameSkillArtifact(source.ref, plugin.ref))) {
					sourcePluginsBySkillKey.set(key, [
						...existingSources,
						{
							ref: plugin.ref,
							name: plugin.name,
							displayName: plugin.displayName || plugin.name,
						},
					]);
				}

				if (
					plugin.enabled &&
					plugin.state === ArtifactState.Available &&
					occurrence.status === CapabilityResolutionStatus.Available
				) {
					eligibleSkillKeys.add(key);
				}
			}
		}

		const summaryEntries = await mapWithConcurrency(skills, 8, async skill => {
			const key = skillArtifactKey(skill.ref);
			let value: ComposerSkillSummaryLoad;

			try {
				value = {
					summary: await skillAggregate.describeArtifactSkill(skill.ref),
				};
			} catch (error) {
				value = {
					error: errorText(error, 'Skill interpretation is unavailable.'),
				};
			}

			return [key, value] as const;
		});
		const summariesBySkillKey = new Map<string, ComposerSkillSummaryLoad>(summaryEntries);

		return skills
			.map(skill => {
				const key = skillArtifactKey(skill.ref);
				const load = summariesBySkillKey.get(key);
				const summary = load?.summary;
				const eligible = eligibleSkillKeys.has(key);

				return {
					ref: skill.ref,
					name: skill.name,
					displayName: skill.displayName || skill.name,
					description: skill.description,
					state: skill.state,
					enabled: skill.enabled && summary?.IsEnabled === true && eligible,
					builtIn: skill.builtIn,
					managed: skill.managed,
					revision: skill.revision,
					definitionDigest: skill.definitionDigest,
					insert: summary?.Insert,
					hasArguments: summary?.HasArguments ?? false,
					hasResources: summary?.HasResources ?? false,
					runtimeResolved: summary !== undefined,
					runtimeError:
						load?.error ??
						(!summary
							? 'Skill interpretation is unavailable.'
							: !eligible
								? 'No enabled Plugin currently resolves this Skill.'
								: undefined),
					plugins: (sourcePluginsBySkillKey.get(key) ?? []).toSorted((left, right) =>
						left.displayName.localeCompare(right.displayName, undefined, {
							numeric: true,
							sensitivity: 'base',
						})
					),
				} satisfies ComposerSkillCatalogItem;
			})
			.toSorted((left, right) => {
				const display = left.displayName.localeCompare(right.displayName, undefined, {
					numeric: true,
					sensitivity: 'base',
				});

				return display !== 0 ? display : left.name.localeCompare(right.name, undefined, { sensitivity: 'base' });
			});
	}

	private async mutate<T>(operation: () => Promise<T>): Promise<T> {
		try {
			return await operation();
		} finally {
			// A multi-step operation can fail after a durable mutation.
			this.invalidateComposerSkillsCatalog();
		}
	}

	async loadManagementPageData(): Promise<SkillManagementPageData> {
		const [plugins, skills] = await Promise.all([
			skillStore.listSkillPluginsForManagement(),
			skillStore.listSkillsForManagement(),
		]);

		return {
			plugins,
			skills,
			presentations: await this.loadSkillPresentations(skills),
		};
	}

	async loadSkillPresentations(skills: StoreSkillListItem[]): Promise<Record<string, SkillManagementPresentation>> {
		const values = await mapWithConcurrency(skills, 8, async skill => ({
			key: skillArtifactKey(skill.ref),
			value: await this.getSkillPresentation(skill),
		}));
		return Object.fromEntries(values.map(value => [value.key, value.value]));
	}

	getSkillPresentation(skill: StoreSkillListItem): Promise<SkillManagementPresentation> {
		const key = JSON.stringify([
			skill.ref.rootID,
			skill.ref.artifactID,
			skill.revision,
			skill.definitionDigest,
			skill.enabled,
			skill.state,
		]);
		const existing = this.presentationLoads.get(key);
		if (existing) {
			return existing;
		}

		const load = (async (): Promise<SkillManagementPresentation> => {
			const [summary, details, memberships] = await Promise.allSettled([
				skillAggregate.describeArtifactSkill(skill.ref),
				skillStore.getArtifactSkillDetails(skill.ref, skill.revision),
				skillStore.listSkillPluginMemberships(skill.ref),
			]);
			const result: SkillManagementPresentation = { errors: [] };

			if (summary.status === 'fulfilled') {
				result.summary = summary.value;
			} else {
				result.errors.push(errorText(summary.reason, 'Skill interpretation could not be loaded.'));
			}
			if (details.status === 'fulfilled') {
				result.details = details.value;
				result.document = details.value.document;
				result.location = details.value.location;
				result.resources = details.value.resources;
				result.runtimeWarnings = details.value.runtimeWarnings;
				result.diagnostics = details.value.artifact.diagnostics;
			} else {
				result.errors.push(errorText(details.reason, 'Verified Skill details could not be loaded.'));
			}
			if (memberships.status === 'fulfilled') {
				result.memberships = memberships.value;
			} else {
				result.errors.push(errorText(memberships.reason, 'Plugin memberships could not be loaded.'));
			}
			return result;
		})();

		this.presentationLoads.set(key, load);
		return load;
	}

	async getSkillPluginSkills(
		plugin: PluginListItem | ArtifactRef,
		listedSkills?: StoreSkillListItem[]
	): Promise<SkillPluginSkills> {
		const pluginRef = 'ref' in plugin ? plugin.ref : plugin;
		const [view, plan, allSkills] = await Promise.all([
			skillStore.getSkillPlugin(pluginRef),
			skillStore.resolveSkillPlugin(pluginRef),
			listedSkills ? Promise.resolve(listedSkills) : skillStore.listSkillsForManagement(),
		]);
		if (view.artifact.revision !== plan.plugin.artifact.revision) {
			throw new Error('The Plugin changed while its membership was loading. Refresh and try again.');
		}

		const selected = new Set<string>();
		const diagnostics: string[] = [];
		for (const occurrence of plan.occurrences) {
			if (occurrence.type === 'skill' && occurrence.target?.artifact) {
				selected.add(skillArtifactKey(occurrence.target.artifact));
			}
			if (occurrence.status !== CapabilityResolutionStatus.Available) {
				diagnostics.push(occurrence.message || `${occurrence.name || occurrence.path}: ${occurrence.status}`);
			}
		}
		if (!plan.complete && diagnostics.length === 0) {
			diagnostics.push('Plugin capability resolution is incomplete.');
		}

		// Failures here must not turn into an empty, apparently deletable Plugin.
		const memberships = await mapWithConcurrency(allSkills, 8, async skill => ({
			skill,
			values: await skillStore.listSkillPluginMemberships(skill.ref),
		}));
		for (const membership of memberships) {
			if (membership.values.some(value => sameSkillArtifact(value.plugin, pluginRef))) {
				selected.add(skillArtifactKey(membership.skill.ref));
			}
		}

		return {
			plugin: view,
			skills: allSkills
				.filter(skill => selected.has(skillArtifactKey(skill.ref)))
				.toSorted((left, right) =>
					(left.displayName || left.name).localeCompare(right.displayName || right.name, undefined, {
						numeric: true,
						sensitivity: 'base',
					})
				),
			diagnostics,
		};
	}

	private async getMutablePlugin(
		plugin: ArtifactRef,
		expectedRevision: number,
		requireEnabled: boolean
	): Promise<PluginListItem> {
		const plugins = await skillStore.listSkillPluginsForManagement();
		const current = plugins.find(value => sameSkillArtifact(value.ref, plugin));
		if (!current) {
			throw new Error('Skill Plugin is unavailable.');
		}
		if (current.revision !== expectedRevision) {
			throw new Error('Skill Plugin changed. Refresh before applying this change.');
		}
		if (requireEnabled ? !canWriteSkillPlugin(current) : !canManageSkillPlugin(current)) {
			throw new Error(
				requireEnabled
					? 'An available, enabled, editable Skill Plugin is required.'
					: 'This Skill Plugin does not allow membership changes.'
			);
		}
		return current;
	}

	async refreshSkillPluginSources(plugin: ArtifactRef): Promise<void> {
		const data = await this.getSkillPluginSkills(plugin);
		const listedPlugins = await skillStore.listSkillPluginsForManagement();
		const item = listedPlugins.find(value => sameSkillArtifact(value.ref, plugin));
		const sources = new Map<string, { rootID: string; sourceID: string }>();
		if (item && !item.builtIn) {
			sources.set(JSON.stringify([item.ref.rootID, item.sourceID]), {
				rootID: item.ref.rootID,
				sourceID: item.sourceID,
			});
		}
		const artifacts = await mapWithConcurrency(
			data.skills.filter(skill => !skill.builtIn),
			8,
			skill => skillStore.getSkill(skill.ref)
		);
		for (const artifact of artifacts) {
			sources.set(JSON.stringify([artifact.rootID, artifact.binding.sourceID]), {
				rootID: artifact.rootID,
				sourceID: artifact.binding.sourceID,
			});
		}
		await this.mutate(async () => {
			for (const source of sources.values()) {
				await skillStore.refreshSkillSource(source.rootID, source.sourceID);
			}
		});
	}

	async refreshAllSkillSources(): Promise<void> {
		const [plugins, skills] = await Promise.all([
			skillStore.listSkillPluginsForManagement(),
			skillStore.listSkillsForManagement(),
		]);
		const sources = new Map<string, { rootID: string; sourceID: string }>();
		for (const plugin of plugins.filter(value => !value.builtIn)) {
			sources.set(JSON.stringify([plugin.ref.rootID, plugin.sourceID]), {
				rootID: plugin.ref.rootID,
				sourceID: plugin.sourceID,
			});
		}
		const artifacts = await mapWithConcurrency(
			skills.filter(skill => !skill.builtIn),
			8,
			skill => skillStore.getSkill(skill.ref)
		);
		for (const artifact of artifacts) {
			sources.set(JSON.stringify([artifact.rootID, artifact.binding.sourceID]), {
				rootID: artifact.rootID,
				sourceID: artifact.binding.sourceID,
			});
		}
		await this.mutate(async () => {
			for (const source of sources.values()) {
				await skillStore.refreshSkillSource(source.rootID, source.sourceID);
			}
		});
	}

	async registerSkillDirectoryAndAttach(
		request: SkillDirectoryRegistration,
		destination?: PluginListItem
	): Promise<SkillRegistrationOutcome> {
		if (destination) {
			await this.getMutablePlugin(destination.ref, destination.revision, true);
			if (destination.ref.rootID !== request.rootID) {
				throw new Error('Directory and destination Plugin must use the same Root.');
			}
		}

		return this.mutate(async () => {
			const source = await skillStore.registerSkillDirectory(request);
			const outcome: SkillRegistrationOutcome = { source, attachedCount: 0, warnings: [] };
			try {
				await skillStore.refreshSkillSource(request.rootID, source.id);
				if (!destination) {
					return outcome;
				}
				const skills = await skillStore.listSkills(request.rootID);
				const artifacts = await mapWithConcurrency(skills, 8, skill => skillStore.getSkill(skill.ref));
				let revision = destination.revision;
				for (const artifact of artifacts.filter(value => value.binding.sourceID === source.id)) {
					const ref = { rootID: artifact.rootID, artifactID: artifact.id };
					const memberships = await skillStore.listSkillPluginMemberships(ref);
					if (memberships.some(value => sameSkillArtifact(value.plugin, destination.ref))) {
						continue;
					}
					const updated = await skillStore.attachSkillArtifactToPlugin({
						plugin: destination.ref,
						expectedRevision: revision,
						artifact: ref,
					});
					revision = updated.artifact.revision;
					outcome.attachedCount += 1;
				}
			} catch (error) {
				outcome.warnings.push(
					`Directory registered, but discovery or attachment did not finish: ${
						error instanceof Error ? error.message : 'unknown error'
					}. Refresh and use Attach Existing for remaining Artifacts.`
				);
			}
			return outcome;
		});
	}

	async addSkillPathAndAttach(
		plugin: PluginListItem,
		path: string
	): Promise<{ artifact: StoreArtifact; attached: boolean; warning?: string }> {
		await this.getMutablePlugin(plugin.ref, plugin.revision, true);
		return this.mutate(async () => {
			const registered = await skillStore.addSkillPath({
				rootID: plugin.ref.rootID,
				path,
				sourceDisplayName: `${plugin.displayName || plugin.name} external Skill`,
				enabled: true,
			});
			try {
				await skillStore.attachSkillArtifactToPlugin({
					plugin: plugin.ref,
					expectedRevision: plugin.revision,
					artifact: { rootID: registered.artifact.rootID, artifactID: registered.artifact.id },
				});
				return { artifact: registered.artifact, attached: true };
			} catch (error) {
				return {
					artifact: registered.artifact,
					attached: false,
					warning: `Path registered, but Plugin attachment failed: ${
						error instanceof Error ? error.message : 'unknown error'
					}. Use Attach Existing rather than registering the path again.`,
				};
			}
		});
	}

	async detachSkillFromPlugin(plugin: PluginListItem, skill: StoreSkillListItem): Promise<void> {
		await this.getMutablePlugin(plugin.ref, plugin.revision, false);
		const memberships = await skillStore.listSkillPluginMemberships(skill.ref);
		const membership = memberships.find(value => sameSkillArtifact(value.plugin, plugin.ref));
		if (!membership) {
			throw new Error('This Skill is not a direct member. Inspect the Plugin declaration instead.');
		}
		const view = await skillStore.getSkillPlugin(plugin.ref);
		if (view.artifact.revision !== plugin.revision || membership.pluginRevision !== plugin.revision) {
			throw new Error('Plugin membership changed. Refresh before detaching.');
		}
		if (view.entries[membership.memberIndex]?.selector) {
			throw new Error('This Skill is selected by a declaration. Remove that declaration in Plugin Details.');
		}
		await this.removeSkillPluginMember({
			plugin: plugin.ref,
			expectedRevision: plugin.revision,
			index: membership.memberIndex,
		});
	}

	async deleteSkillFromPlugin(plugin: PluginListItem, skill: StoreSkillListItem): Promise<SkillRemovalOutcome> {
		const current = (await skillStore.listSkills(skill.ref.rootID)).find(value =>
			sameSkillArtifact(value.ref, skill.ref)
		);
		if (!current || current.revision !== skill.revision) {
			throw new Error('Skill changed or disappeared. Refresh before deleting.');
		}
		if (current.builtIn) {
			throw new Error('Built-in Skills cannot be deleted.');
		}
		await this.detachSkillFromPlugin(plugin, current);
		if (!current.managed) {
			return { detached: true, purged: false };
		}
		try {
			const remaining = await skillStore.listSkillPluginMemberships(current.ref);
			if (remaining.length > 0) {
				return { detached: true, purged: false };
			}
			await this.purgeSkill(current.ref, current.revision);
			return { detached: true, purged: true };
		} catch (error) {
			return {
				detached: true,
				purged: false,
				warning: `Skill removed from the Plugin, but managed cleanup did not finish: ${
					error instanceof Error ? error.message : 'unknown error'
				}. The Artifact remains available under Unattached Skills.`,
			};
		}
	}

	getArtifactSkillDetails(skill: ArtifactRef, expectedRevision: number): Promise<ArtifactSkillDetails> {
		return skillStore.getArtifactSkillDetails(skill, expectedRevision);
	}

	previewInstructionSkill(command: InstructionSkillPreviewRequest): Promise<InstructionSkillPreviewResult> {
		return this.sessions.previewInstructionSkill(command);
	}

	/**
	 * Renders Agent instruction-mode Skills through the existing management
	 * facade. Composer code must not call Wails bindings directly.
	 *
	 * These are intentionally rendered as explicit Composer instruction
	 * sources rather than being treated as enabled/active Skill-session state.
	 */
	async prepareInstructionSkillSources(
		skillRefs: ArtifactRef[],
		signal?: AbortSignal
	): Promise<PreparedInstructionSkillSource[]> {
		const seen = new Set<string>();
		const uniqueRefs = skillRefs.filter(skill => {
			const key = skillArtifactKey(skill);
			if (seen.has(key)) {
				return false;
			}
			seen.add(key);
			return true;
		});

		if (uniqueRefs.length === 0) {
			return [];
		}

		return mapWithConcurrency(
			uniqueRefs,
			4,
			async skillRef => {
				if (signal) {
					throwIfAborted(signal);
				}

				const [rendered, artifact] = await Promise.all([
					this.previewInstructionSkill({
						skill: skillRef,
						arguments: {},
					}),
					skillStore.getSkill(skillRef).catch(() => undefined),
				]);

				if (signal) {
					throwIfAborted(signal);
				}

				if (!rendered.text.trim()) {
					throw new Error('Instruction Skill rendered no instruction text.');
				}

				return {
					skillRef: rendered.skill,
					displayName: artifact?.displayName.trim() || artifact?.logicalName.trim() || 'Instruction Skill',
					text: rendered.text,
				};
			},
			signal
		);
	}

	prepareUserMessageSkillTemplate(
		command: UserMessageSkillTemplatePreparationRequest
	): Promise<UserMessageSkillTemplateResult> {
		return this.sessions.prepareUserMessageSkillTemplate(command);
	}

	async copySkillDocument(skill: StoreSkillListItem): Promise<SkillDocumentInput> {
		const details = await this.getArtifactSkillDetails(skill.ref, skill.revision);
		if (details.artifact.revision !== skill.revision) {
			throw new Error('Skill changed. Refresh before copying its document.');
		}
		return details.document;
	}

	async prepareInstructionSource(skill: StoreSkillListItem): Promise<{
		text: string;
		tags?: string[];
	}> {
		const [details, summary] = await Promise.all([
			this.getArtifactSkillDetails(skill.ref, skill.revision),
			this.describeArtifactSkill(skill.ref),
		]);
		if (
			summary.Insert !== SkillInsert.Instructions ||
			summary.HasArguments ||
			summary.HasResources ||
			details.resources.hasResources ||
			(details.document.arguments?.length ?? 0) > 0
		) {
			throw new Error('Only instruction Skills without arguments or resources can be flattened.');
		}
		const rendered = await this.previewInstructionSkill({
			skill: {
				...skill.ref,
				expectedRevision: skill.revision,
				...(skill.definitionDigest ? { expectedDigest: skill.definitionDigest } : {}),
			},
			arguments: {},
		});
		if (!rendered.text.trim()) {
			throw new Error('This Skill rendered no instruction text.');
		}
		return { text: rendered.text, tags: details.document.tags };
	}

	getArtifactSkillsPrompt(filter: ArtifactSkillFilter): Promise<string> {
		return skillAggregate.getArtifactSkillsPrompt(filter);
	}

	resolveArtifactSkill(skill: ArtifactRef): Promise<ResolvedArtifactSkill> {
		return skillAggregate.resolveArtifactSkill(skill);
	}

	resolveArtifactSkills(skills: ArtifactRef[]): Promise<ResolvedArtifactSkill[]> {
		return skillAggregate.resolveArtifactSkills(skills);
	}

	listArtifactSkillRefs(filter: ArtifactSkillFilter): Promise<ArtifactRef[]> {
		return skillAggregate.listArtifactSkillRefs(filter);
	}

	describeArtifactSkill(skill: ArtifactRef): Promise<ArtifactSkillSummary> {
		return skillAggregate.describeArtifactSkill(skill);
	}

	addSkillPluginMember(request: AddPluginMemberRequest): Promise<PluginView> {
		return this.mutate(() => skillStore.addSkillPluginMember(request));
	}

	addSkillPath(request: SkillPathRegistration): Promise<SkillPathRegistrationResult> {
		return this.mutate(() => skillStore.addSkillPath(request));
	}

	attachSkillArtifactToPlugin(request: AddPluginArtifactMemberRequest): Promise<PluginView> {
		return this.mutate(() => skillStore.attachSkillArtifactToPlugin(request));
	}

	createManagedSkill(request: ManagedSkillCreateRequest): Promise<ManagedSkillCreateResult> {
		return this.mutate(() => skillStore.createManagedSkill(request));
	}

	replaceManagedSkill(request: ManagedSkillReplaceRequest): Promise<ManagedSkillReplaceResult> {
		return this.mutate(async () => {
			await this.getMutablePlugin(request.plugin, request.expectedPluginRevision, true);
			const summary = await skillAggregate.describeArtifactSkill(request.artifact);
			if (summary.HasResources) {
				throw new Error(
					'This Skill contains package resources. Document-only replacement is disabled; fork its document instead.'
				);
			}
			// If resource interpretation fails, do not guess that the package is empty.
			return skillStore.replaceManagedSkill(request);
		});
	}

	createSkillPlugin(request: CreatePluginRequest): Promise<PluginView> {
		return this.mutate(async () => {
			if (request.rootID) {
				const plugins = await skillStore.listSkillPluginsForManagement();
				if (!plugins.some(plugin => plugin.ref.rootID === request.rootID && plugin.baseline && !plugin.builtIn)) {
					throw new Error('The selected Root has no user Skill baseline Plugin.');
				}
			}
			return skillStore.createSkillPlugin(request);
		});
	}

	deleteSkillPlugin(request: DeletePluginRequest): Promise<void> {
		return this.mutate(async () => {
			const view = await skillStore.getSkillPlugin(request.plugin);
			if (view.artifact.revision !== request.expectedRevision) {
				throw new Error('Plugin changed. Refresh before deleting.');
			}
			if (!view.deletable || view.baseline || view.members.length > 0 || view.entries.length > 0) {
				throw new Error('Only an empty, deletable Skill Plugin can be deleted.');
			}
			await skillStore.deleteSkillPlugin(request);
		});
	}

	getManagedSkillDocument(skill: ArtifactRef): Promise<StoreManagedSkillDocument> {
		return skillStore.getManagedSkillDocument(skill);
	}

	getSkill(skill: ArtifactRef): Promise<StoreArtifact> {
		return skillStore.getSkill(skill);
	}

	getSkillPlugin(plugin: ArtifactRef): Promise<PluginView> {
		return skillStore.getSkillPlugin(plugin);
	}

	listSkillPluginMemberships(skill: ArtifactRef): Promise<ArtifactPluginMembershipView[]> {
		return skillStore.listSkillPluginMemberships(skill);
	}

	listSkillPlugins(rootID: ArtifactRootID): Promise<PluginListItem[]> {
		return skillStore.listSkillPlugins(rootID);
	}

	listSkillPluginsForManagement(): Promise<PluginListItem[]> {
		return skillStore.listSkillPluginsForManagement();
	}

	listSkills(rootID: ArtifactRootID): Promise<StoreSkillListItem[]> {
		return skillStore.listSkills(rootID);
	}

	listSkillsForManagement(): Promise<StoreSkillListItem[]> {
		return skillStore.listSkillsForManagement();
	}

	purgeSkill(skill: ArtifactRef, expectedRevision: number): Promise<void> {
		return this.mutate(async () => {
			const current = (await skillStore.listSkills(skill.rootID)).find(value => sameSkillArtifact(value.ref, skill));
			if (!current || current.revision !== expectedRevision) {
				throw new Error('Skill changed or disappeared. Refresh before purging.');
			}
			if (!current.managed || current.builtIn) {
				throw new Error('Only a user-managed Skill Artifact can be purged.');
			}
			const memberships = await skillStore.listSkillPluginMemberships(skill);
			if (memberships.length > 0) {
				throw new Error('This Skill is still used by a Plugin. Remove its memberships before purging.');
			}
			await skillStore.purgeSkill(skill, expectedRevision);
		});
	}

	refreshSkillSource(rootID: ArtifactRootID, sourceID: ArtifactSourceID): Promise<void> {
		return this.mutate(() => skillStore.refreshSkillSource(rootID, sourceID));
	}

	registerSkillDirectory(request: SkillDirectoryRegistration): Promise<StoreArtifactSourceSummary> {
		return this.mutate(() => skillStore.registerSkillDirectory(request));
	}

	removeSkillPluginMember(request: RemovePluginMemberRequest): Promise<PluginView> {
		return this.mutate(() => skillStore.removeSkillPluginMember(request));
	}

	resolveSkillCapabilities(skill: ArtifactRef): Promise<CapabilityPlan> {
		return skillStore.resolveSkillCapabilities(skill);
	}

	resolveSkillPlugin(plugin: ArtifactRef): Promise<PluginCapabilityPlan> {
		return skillStore.resolveSkillPlugin(plugin);
	}

	setSkillEnabled(skill: ArtifactRef, expectedRevision: number, enabled: boolean): Promise<StoreArtifact> {
		return this.mutate(() => skillStore.setSkillEnabled(skill, expectedRevision, enabled));
	}

	setSkillPluginEnabled(plugin: ArtifactRef, expectedRevision: number, enabled: boolean): Promise<PluginView> {
		return this.mutate(() => skillStore.setSkillPluginEnabled(plugin, expectedRevision, enabled));
	}

	updateSkillPlugin(request: UpdatePluginRequest): Promise<PluginView> {
		return this.mutate(() => skillStore.updateSkillPlugin(request));
	}

	resolveToolTarget(target: CapabilityTarget): Promise<ResolvedToolView> {
		return this.tools.resolveToolTarget(target);
	}

	resolveMappedModelTarget(target: CapabilityTarget): Promise<ModelManagementItem> {
		return this.models.resolveMappedModelTarget(target);
	}
}
