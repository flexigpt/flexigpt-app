import type { ArtifactDiagnostic } from '@/appsdk/artifacts/spec/artifact';
import type { ArtifactPluginMembershipView, PluginListItem, PluginView } from '@/appsdk/artifacts/spec/plugin';

import type {
	ArtifactSkillDetails,
	ArtifactSkillSummary,
	SkillDocumentInput,
	SkillResourceInfo,
	StoreSkillListItem,
} from '@/appsdk/skills/spec/skill';

/**
 * Management presentation for one Skill Artifact.
 */
export interface SkillManagementPresentation {
	details?: ArtifactSkillDetails;
	summary?: ArtifactSkillSummary;
	document?: SkillDocumentInput;
	memberships?: ArtifactPluginMembershipView[];
	location?: string;
	resources?: SkillResourceInfo;
	runtimeWarnings?: string[];
	diagnostics?: ArtifactDiagnostic[];
	errors: string[];
}

/**
 * Expanded Skill Plugin data.
 */
export interface SkillPluginSkills {
	plugin: PluginView;
	skills: StoreSkillListItem[];
	diagnostics: string[];
}

/**
 * Initial Skill management page data.
 */
export interface SkillManagementPageData {
	plugins: PluginListItem[];
	skills: StoreSkillListItem[];
	presentations: Record<string, SkillManagementPresentation>;
}

/**
 * Provides management-page projection and lazy detail reads for Skills.
 */
export interface ISkillManagementPageAPI {
	/**
	 * Refreshes Composer Skill catalog data used by management controls.
	 */
	refreshSkillCatalog(): Promise<void>;

	/**
	 * Loads initial Skill management page data.
	 */
	loadManagementPageData(): Promise<SkillManagementPageData>;

	/**
	 * Loads presentation data for a list of Skills.
	 */
	loadSkillPresentations(skills: StoreSkillListItem[]): Promise<Record<string, SkillManagementPresentation>>;

	/**
	 * Loads presentation data for one Skill.
	 */
	getSkillPresentation(skill: StoreSkillListItem): Promise<SkillManagementPresentation>;

	/**
	 * Loads effective membership and diagnostics for one Skill Plugin.
	 */
	getSkillPluginSkills(plugin: PluginListItem, listedSkills?: StoreSkillListItem[]): Promise<SkillPluginSkills>;
}
