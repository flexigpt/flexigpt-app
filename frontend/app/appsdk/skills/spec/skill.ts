import type {
	Artifact,
	ArtifactAddress,
	ArtifactDigest,
	ArtifactRef,
	ArtifactRootID,
	ArtifactSourceHealth,
	ArtifactSourceID,
	ArtifactSourceSummary,
	ArtifactState,
	ManagedPackageFile,
} from '@/appsdk/artifacts/spec/artifact';
import type { PluginView } from '@/appsdk/artifacts/spec/plugin';

export enum SkillInsert {
	Instructions = 'instructions',
	UserMessage = 'user-message',
}

export interface SkillArgument {
	name: string;
	description?: string;
	default?: string;
}

/**
 *
 *  listing paths must use this lightweight object. A full
 * `Artifact` is fetched only by direct edit, delete, and source flows.
 */
export interface StoreSkillListItem {
	ref: ArtifactRef;
	name: string;
	displayName: string;
	description?: string;
	state: ArtifactState;
	enabled: boolean;
	revision: number;
	definitionDigest?: ArtifactDigest;
	builtIn: boolean;
	managed: boolean;
	sourceID: ArtifactSourceID;
	sourceHealth: ArtifactSourceHealth;
}

export interface SkillDocumentInput {
	name: string;
	displayName?: string;
	description: string;
	insert: SkillInsert;
	arguments?: SkillArgument[];
	tags?: string[];
	markdownBody: string;
	rawFrontmatter?: Record<string, unknown>;
}

enum RuntimeSkillActivity {
	Any = 'any',
	Active = 'active',
	Inactive = 'inactive',
}

export interface SkillResourceInfo {
	hasResources: boolean;
	totalCount: number;
	locations?: string[];
	moreLocations: boolean;
}

/**
 * Runtime-native skill identity. Provider type remains a string because
 * Agent Skills providers are registry-extensible.
 */
interface RuntimeSkillDefinition {
	type: string;
	name: string;
	location: string;
}

export interface ManagedSkillCreateRequest {
	plugin: ArtifactRef;
	expectedPluginRevision: number;
	skillName: string;
	skillMD?: number[];
	files?: ManagedPackageFile[];
	enabled: boolean;
}

export interface ManagedSkillCreateResult {
	artifact: Artifact;
	address: ArtifactAddress;
	plugin: PluginView;
	membershipCreated: boolean;
}

export interface ManagedSkillReplaceRequest {
	plugin: ArtifactRef;
	expectedPluginRevision: number;
	artifact: ArtifactRef;
	expectedArtifactRevision: number;
	skillName: string;
	skillMD?: number[];
	files?: ManagedPackageFile[];
	enabled: boolean;
}

export interface ManagedSkillReplaceResult {
	artifact: Artifact;
	address: ArtifactAddress;
	plugin: PluginView;
}

export interface StoreManagedSkillDocument {
	artifact: Artifact;
	document: SkillDocumentInput;
}

export interface ArtifactSkillDetails {
	artifact: Artifact;
	document: SkillDocumentInput;
	location: string;
	resources: SkillResourceInfo;
	runtimeWarnings?: string[];
}

export interface SkillDirectoryRegistration {
	rootID: ArtifactRootID;
	rootPath: string;
	sourceDisplayName: string;
}

export interface SkillPathRegistration {
	rootID: ArtifactRootID;
	path: string;
	sourceDisplayName?: string;
	enabled: boolean;
}

export interface SkillPathRegistrationResult {
	source: ArtifactSourceSummary;
	artifact: Artifact;
}

/**
 * Aggregate-owned Artifact Skill filter. This is the frontend application
 * contract for `SkillAggregateWrapper`, not a runtime-native filter.
 */
export interface ArtifactSkillFilter {
	types?: string[];
	inserts?: SkillInsert[];
	namePrefix?: string;
	locationPrefix?: string;
	allowArtifacts?: ArtifactRef[];
	sessionID?: string;
	activity?: RuntimeSkillActivity;
}

/**
 * Direct result of `SkillAggregateWrapper.ResolveArtifactSkill`.
 *
 * The uppercase property names are intentional. The Go aggregate result has
 * no JSON field tags, so Wails preserves exported Go field names.
 */
export interface ResolvedArtifactSkill {
	Artifact: ArtifactRef;
	Definition: RuntimeSkillDefinition;
	Version: string;
	Revision: number;
	DefinitionDigest: ArtifactDigest;
	Enabled: boolean;
	DisplayName: string;
	Description: string;
	SourceLocation: string;
}

/**
 * Direct result of `SkillAggregateWrapper.DescribeArtifactSkill`.
 *
 * The uppercase property names are intentional for the same reason as
 * `ResolvedArtifactSkill`.
 */
export interface ArtifactSkillSummary {
	Artifact: ArtifactRef;
	IsEnabled: boolean;
	Insert: SkillInsert;
	HasArguments: boolean;
	HasResources: boolean;
}
