import { mapWithConcurrency } from '@/lib/async_utils';

import type { StoreSkillListItem } from '@/appsdk/skills/skill';
import type { ISkillAppAPI } from '@/appsdk/skills/skill_app_interface';
import type { ISkillManagementAPI } from '@/appsdk/skills/skill_management_interface';
import type {
	ISkillManagementPageAPI,
	SkillManagementPageData,
	SkillManagementPresentation,
	SkillPluginSkills,
} from '@/appsdk/skills/skill_management_page_interface';
import { artifactRefKey, CapabilityResolutionStatus } from '@/appsdk/artifacts/artifact';

/**
 * Builds Skill management page projections from the domain APIs.
 */
export class SkillManagementPageProjection implements ISkillManagementPageAPI {
	constructor(
		private readonly management: ISkillManagementAPI,
		private readonly app: ISkillAppAPI
	) {}

	async refreshSkillCatalog(): Promise<void> {
		await this.app.listComposerSkillCatalog(true);
	}

	async loadManagementPageData(): Promise<SkillManagementPageData> {
		const [plugins, skills] = await Promise.all([
			this.management.listSkillPluginsForManagement(),
			this.management.listSkillsForManagement(),
		]);

		return {
			plugins,
			skills,
			presentations: await this.loadSkillPresentations(skills),
		};
	}

	async loadSkillPresentations(skills: StoreSkillListItem[]): Promise<Record<string, SkillManagementPresentation>> {
		const values = await mapWithConcurrency(skills, 8, async skill => ({
			key: artifactRefKey(skill.ref),
			value: await this.getSkillPresentation(skill),
		}));

		return Object.fromEntries(values.map(value => [value.key, value.value]));
	}

	async getSkillPresentation(skill: StoreSkillListItem): Promise<SkillManagementPresentation> {
		const [summary, details, memberships] = await Promise.allSettled([
			this.app.describeArtifactSkill(skill.ref),
			this.management.getArtifactSkillDetails(skill.ref, skill.revision),
			this.management.listSkillPluginMemberships(skill.ref),
		]);

		const result: SkillManagementPresentation = {
			errors: [],
		};

		if (summary.status === 'fulfilled') {
			result.summary = summary.value;
		} else {
			result.errors.push(errorMessage(summary.reason, 'Skill interpretation could not be loaded.'));
		}

		if (details.status === 'fulfilled') {
			result.details = details.value;
			result.document = details.value.document;
			result.location = details.value.location;
			result.resources = details.value.resources;
			result.runtimeWarnings = details.value.runtimeWarnings;
			result.diagnostics = details.value.artifact.diagnostics;
		} else {
			result.errors.push(errorMessage(details.reason, 'Verified Skill details could not be loaded.'));
		}

		if (memberships.status === 'fulfilled') {
			result.memberships = memberships.value;
		} else {
			result.errors.push(errorMessage(memberships.reason, 'Plugin memberships could not be loaded.'));
		}

		return result;
	}

	async getSkillPluginSkills(
		plugin: Parameters<ISkillManagementPageAPI['getSkillPluginSkills']>[0],
		listedSkills?: StoreSkillListItem[]
	): Promise<SkillPluginSkills> {
		const [view, plan, allSkills] = await Promise.all([
			this.management.getSkillPlugin(plugin.ref),
			this.management.resolveSkillPlugin(plugin.ref),
			listedSkills ? Promise.resolve(listedSkills) : this.management.listSkillsForManagement(),
		]);

		if (view.artifact.revision !== plan.plugin.artifact.revision) {
			throw new Error('The Skill Plugin changed while its membership was loading.');
		}

		const selected = new Set<string>();
		const diagnostics: string[] = [];

		for (const occurrence of plan.occurrences) {
			if (occurrence.type === 'skill' && occurrence.target?.artifact) {
				selected.add(artifactRefKey(occurrence.target.artifact));
			}
			if (occurrence.status !== CapabilityResolutionStatus.Available) {
				diagnostics.push(occurrence.message || `${occurrence.name || occurrence.path}: ${occurrence.status}`);
			}
		}

		if (!plan.complete && diagnostics.length === 0) {
			diagnostics.push('Skill Plugin capability resolution is incomplete.');
		}

		const memberships = await mapWithConcurrency(allSkills, 8, async skill => ({
			skill,
			values: await this.management.listSkillPluginMemberships(skill.ref),
		}));

		for (const membership of memberships) {
			if (membership.values.some(value => sameArtifact(value.plugin, plugin.ref))) {
				selected.add(artifactRefKey(membership.skill.ref));
			}
		}

		return {
			plugin: view,
			skills: allSkills
				.filter(skill => selected.has(artifactRefKey(skill.ref)))
				.toSorted((left, right) =>
					(left.displayName || left.name).localeCompare(right.displayName || right.name, undefined, {
						numeric: true,
						sensitivity: 'base',
					})
				),
			diagnostics,
		};
	}
}

function sameArtifact(
	left: { rootID: string; artifactID: string },
	right: { rootID: string; artifactID: string }
): boolean {
	return left.rootID === right.rootID && left.artifactID === right.artifactID;
}

function errorMessage(error: unknown, fallback: string): string {
	return error instanceof Error && error.message.trim() ? error.message : fallback;
}
