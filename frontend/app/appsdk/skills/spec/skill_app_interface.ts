import type { ArtifactRef, ArtifactSourceHealth, ArtifactState } from '@/appsdk/artifacts/spec/artifact';

import type {
	InstructionSkillPreviewRequest,
	InstructionSkillPreviewResult,
	UserMessageSkillTemplatePreparationRequest,
	UserMessageSkillTemplateResult,
} from '@/appsdk/sessions/spec/base';

import type {
	ArtifactSkillDetails,
	ArtifactSkillFilter,
	ArtifactSkillSummary,
	ResolvedArtifactSkill,
	SkillArgument,
	SkillDocumentInput,
	SkillInsert,
	SkillResourceInfo,
	StoreSkillListItem,
} from '@/appsdk/skills/spec/skill';

interface ComposerSkillCatalogPlugin {
	ref: ArtifactRef;
	name: string;
	displayName: string;
}

/**
 * Skill data used by Composer controls.
 */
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
	insert?: SkillInsert;
	arguments?: SkillArgument[];
	tags?: string[];
	document?: SkillDocumentInput;
	location?: string;
	resources?: SkillResourceInfo;
	sourceID: string;
	sourceHealth: ArtifactSourceHealth;
	plugins: ComposerSkillCatalogPlugin[];
	runtimeWarnings?: string[];
	metadataError?: string;
	hasArguments: boolean;
	hasResources: boolean;
	runtimeResolved: boolean;
	runtimeError?: string;
}

/**
 * Rendered instruction text derived from an effective Skill.
 */
export interface PreparedInstructionSkillSource {
	skillRef: ArtifactRef;
	displayName: string;
	text: string;
}

interface PreparedInstructionSource {
	text: string;
	tags?: string[];
}

/**
 * Provides effective Skill selection and rendering functions for an
 * application.
 */
export interface ISkillAppAPI {
	/**
	 * Loads Skills usable in Composer and template controls.
	 */
	listComposerSkillCatalog(force?: boolean): Promise<ComposerSkillCatalogItem[]>;

	/**
	 * Resolves one effective Skill.
	 */
	resolveArtifactSkill(skill: ArtifactRef): Promise<ResolvedArtifactSkill>;

	/**
	 * Resolves multiple effective Skills.
	 */
	resolveArtifactSkills(skills: ArtifactRef[]): Promise<ResolvedArtifactSkill[]>;

	/**
	 * Lists effective Skill references for a runtime filter.
	 */
	listArtifactSkillRefs(filter: ArtifactSkillFilter): Promise<ArtifactRef[]>;

	/**
	 * Reads effective Skill summary data.
	 */
	describeArtifactSkill(skill: ArtifactRef): Promise<ArtifactSkillSummary>;

	/**
	 * Reads verified Skill details used by Composer UI.
	 */
	getArtifactSkillDetails(skill: ArtifactRef, expectedRevision: number): Promise<ArtifactSkillDetails>;

	/**
	 * Produces aggregate Skill prompt text for a runtime filter.
	 */
	getArtifactSkillsPrompt(filter: ArtifactSkillFilter): Promise<string>;

	/**
	 * Renders one Skill as instruction text.
	 */
	previewInstructionSkill(request: InstructionSkillPreviewRequest): Promise<InstructionSkillPreviewResult>;

	/**
	 * Renders one user-message Skill template.
	 */
	prepareUserMessageSkillTemplate(
		request: UserMessageSkillTemplatePreparationRequest
	): Promise<UserMessageSkillTemplateResult>;

	/**
	 * Renders instruction text for a set of selected Skills.
	 */
	prepareInstructionSkillSources(
		skillRefs: ArtifactRef[],
		signal?: AbortSignal
	): Promise<PreparedInstructionSkillSource[]>;

	/**
	 * Renders one simple instruction Skill into a reusable instruction source.
	 */
	prepareInstructionSource(skill: StoreSkillListItem): Promise<PreparedInstructionSource>;
}
