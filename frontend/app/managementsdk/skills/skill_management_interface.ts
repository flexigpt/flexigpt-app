import type {
	ArtifactRef,
	ArtifactRootID,
	ArtifactSourceID,
	CapabilityPlan,
	StoreArtifact,
	StoreArtifactSourceSummary,
} from '@/appsdk/spec/artifacts/artifact';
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
} from '@/appsdk/spec/artifacts/plugin';
import type {
	ArtifactSkillDetails,
	ManagedSkillCreateRequest,
	ManagedSkillCreateResult,
	ManagedSkillReplaceRequest,
	ManagedSkillReplaceResult,
	SkillDirectoryRegistration,
	SkillDocumentInput,
	SkillPathRegistration,
	SkillPathRegistrationResult,
	StoreManagedSkillDocument,
	StoreSkillListItem,
} from '@/appsdk/spec/skills/skill';

/**
 * Result of directory registration and optional Plugin attachment.
 */
export interface SkillRegistrationOutcome {
	source: StoreArtifactSourceSummary;
	attachedCount: number;
	warnings: string[];
}

/**
 * Result of removing a Skill from a Plugin and optionally purging it.
 */
export interface SkillRemovalOutcome {
	detached: boolean;
	purged: boolean;
	warning?: string;
}

/**
 * Manages Skill Artifacts, Skill Plugins, sources, package files, and
 * membership.
 */
export interface ISkillManagementAPI {
	getArtifactSkillDetails(skill: ArtifactRef, expectedRevision: number): Promise<ArtifactSkillDetails>;

	addSkillPluginMember(request: AddPluginMemberRequest): Promise<PluginView>;

	addSkillPath(request: SkillPathRegistration): Promise<SkillPathRegistrationResult>;

	attachSkillArtifactToPlugin(request: AddPluginArtifactMemberRequest): Promise<PluginView>;

	createManagedSkill(request: ManagedSkillCreateRequest): Promise<ManagedSkillCreateResult>;

	replaceManagedSkill(request: ManagedSkillReplaceRequest): Promise<ManagedSkillReplaceResult>;

	createSkillPlugin(request: CreatePluginRequest): Promise<PluginView>;

	deleteSkillPlugin(request: DeletePluginRequest): Promise<void>;

	getManagedSkillDocument(skill: ArtifactRef): Promise<StoreManagedSkillDocument>;

	getSkill(skill: ArtifactRef): Promise<StoreArtifact>;

	getSkillPlugin(plugin: ArtifactRef): Promise<PluginView>;

	listSkillPluginMemberships(skill: ArtifactRef): Promise<ArtifactPluginMembershipView[]>;

	listSkillPlugins(rootID: ArtifactRootID): Promise<PluginListItem[]>;

	listSkillPluginsForManagement(): Promise<PluginListItem[]>;

	listSkills(rootID: ArtifactRootID): Promise<StoreSkillListItem[]>;

	listSkillsForManagement(): Promise<StoreSkillListItem[]>;

	purgeSkill(skill: ArtifactRef, expectedRevision: number): Promise<void>;

	refreshSkillSource(rootID: ArtifactRootID, sourceID: ArtifactSourceID): Promise<void>;

	registerSkillDirectory(request: SkillDirectoryRegistration): Promise<StoreArtifactSourceSummary>;

	removeSkillPluginMember(request: RemovePluginMemberRequest): Promise<PluginView>;

	resolveSkillCapabilities(skill: ArtifactRef): Promise<CapabilityPlan>;

	resolveSkillPlugin(plugin: ArtifactRef): Promise<PluginCapabilityPlan>;

	setSkillEnabled(skill: ArtifactRef, expectedRevision: number, enabled: boolean): Promise<StoreArtifact>;

	setSkillPluginEnabled(plugin: ArtifactRef, expectedRevision: number, enabled: boolean): Promise<PluginView>;

	updateSkillPlugin(request: UpdatePluginRequest): Promise<PluginView>;

	/**
	 * Refreshes managed and external sources associated with a Skill Plugin.
	 */
	refreshSkillPluginSources(plugin: ArtifactRef): Promise<void>;

	/**
	 * Refreshes all mutable Skill sources visible to management.
	 */
	refreshAllSkillSources(): Promise<void>;

	/**
	 * Registers an external Skill directory and optionally attaches discovered
	 * Skills to a target Plugin.
	 */
	registerSkillDirectoryAndAttach(
		request: SkillDirectoryRegistration,
		destination?: PluginListItem
	): Promise<SkillRegistrationOutcome>;

	/**
	 * Registers one external Skill path and attaches it to a Plugin.
	 */
	addSkillPathAndAttach(
		plugin: PluginListItem,
		path: string
	): Promise<{
		artifact: StoreArtifact;
		attached: boolean;
		warning?: string;
	}>;

	/**
	 * Removes a direct Skill membership from a Plugin.
	 */
	detachSkillFromPlugin(plugin: PluginListItem, skill: StoreSkillListItem): Promise<void>;

	/**
	 * Removes a Skill from a Plugin and purges it when safe.
	 */
	deleteSkillFromPlugin(plugin: PluginListItem, skill: StoreSkillListItem): Promise<SkillRemovalOutcome>;

	/**
	 * Returns a verified Skill document for a management editor or fork flow.
	 */
	copySkillDocument(skill: StoreSkillListItem): Promise<SkillDocumentInput>;
}
