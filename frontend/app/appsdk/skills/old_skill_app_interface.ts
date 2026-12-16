import type {
	ArtifactRef,
	ArtifactRootID,
	ArtifactSourceID,
	CapabilityPlan,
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
import type {
	ArtifactSkillDetails,
	ArtifactSkillFilter,
	ArtifactSkillSummary,
	ManagedSkillCreateRequest,
	ManagedSkillCreateResult,
	ManagedSkillReplaceRequest,
	ManagedSkillReplaceResult,
	ResolvedArtifactSkill,
	SkillDirectoryRegistration,
	SkillPathRegistration,
	SkillPathRegistrationResult,
	StoreManagedSkillDocument,
	StoreSkillListItem,
} from '@/appsdk/skills/skill';

export interface ISkillStoreAPI {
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
	setSkillPluginEnabled(plugin: ArtifactRef, expectedRevision: number, enabled: boolean): Promise<PluginView>;
	setSkillEnabled(skill: ArtifactRef, expectedRevision: number, enabled: boolean): Promise<StoreArtifact>;
	updateSkillPlugin(request: UpdatePluginRequest): Promise<PluginView>;
}

export interface ISkillAggregateAPI {
	resolveArtifactSkill(skill: ArtifactRef): Promise<ResolvedArtifactSkill>;

	resolveArtifactSkills(skills: ArtifactRef[]): Promise<ResolvedArtifactSkill[]>;

	listArtifactSkillRefs(filter: ArtifactSkillFilter): Promise<ArtifactRef[]>;

	describeArtifactSkill(skill: ArtifactRef): Promise<ArtifactSkillSummary>;
	getArtifactSkillsPrompt(filter: ArtifactSkillFilter): Promise<string>;
}
