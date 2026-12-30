import type {
	Artifact,
	ArtifactDiagnostic,
	ArtifactDigest,
	ArtifactKind,
	ArtifactLocator,
	ArtifactRef,
	ArtifactRoot,
	ArtifactRootID,
	ArtifactSourceHealth,
	ArtifactSourceID,
	ArtifactSourceSummary,
	ArtifactState,
	CapabilityPlan,
} from '@/appsdk/artifacts/spec/artifact';

export enum WorkspaceDirectoryOrigin {
	Default = 'default',
	Manifest = 'manifest',
}

export enum WorkspaceInsertTarget {
	Instructions = 'instructions',
	UserMessage = 'user-message',
}

export enum WorkspacePromptCompositionStatus {
	Included = 'included',
	Truncated = 'truncated',
	Excluded = 'excluded',
	Denied = 'denied',
	Unavailable = 'unavailable',
}

enum WorkspaceConversationSelectionStatus {
	Ready = 'ready',
	Partial = 'partial',
	Unavailable = 'unavailable',
}

enum WorkspaceConversationContextUsageStatus {
	Included = 'included',
	Truncated = 'truncated',
	Excluded = 'excluded',
	Denied = 'denied',
	Unavailable = 'unavailable',
}

enum WorkspaceConversationSkillUsageStatus {
	Available = 'available',
	Unavailable = 'unavailable',
}

export enum WorkspaceSourceFormat {
	WorkspaceSourceFormatYAML = 'yaml',
	WorkspaceSourceFormatJSON = 'json',
}

export interface WorkspaceSourceExport {
	content: string;
	suggestedFileName: string;
	format: WorkspaceSourceFormat;
}

export interface WorkspaceDirectoryRef {
	rootID: ArtifactRootID;
}

export interface WorkspaceDirectoryRelocationRequest {
	directory: WorkspaceDirectoryRef;
	expectedDirectoryRevision: number;
	path: string;
}

export interface WorkspaceDirectoryRestoreRequest {
	directory: WorkspaceDirectoryRef;
	path: string;
}

interface WorkspaceView {
	artifact: Artifact;
	description?: string;
}

export interface WorkspaceDirectoryWorkspace {
	workspace: WorkspaceView;
	origin: WorkspaceDirectoryOrigin;
	manifestLocator?: ArtifactLocator;
}

export interface WorkspaceDirectoryView {
	ref: WorkspaceDirectoryRef;
	root: ArtifactRoot;
	directorySource: ArtifactSourceSummary;
	policyHealth: ArtifactSourceHealth;
	enabled: boolean;
	policyID: string;
	policyVersion: string;
	policyDigest: ArtifactDigest;
	workspaces: WorkspaceDirectoryWorkspace[];
	diagnostics?: ArtifactDiagnostic[];
}

/**
 * The paged directory endpoint deliberately does not return Root,
 * Source, Workspace, or diagnostic detail.
 */
export interface WorkspaceDirectoryListItem {
	ref: WorkspaceDirectoryRef;
	rootID: ArtifactRootID;
	rootDisplayName: string;
	enabled: boolean;
	directorySourceID: ArtifactSourceID;
	directorySourceRevision: number;
	policyID: string;
	policyVersion: string;
	policyDigest: ArtifactDigest;
	directoryHealth: ArtifactSourceHealth;
	policyHealth: ArtifactSourceHealth;
}

export interface WorkspacePageRequest {
	cursor?: string;
	limit?: number;
}

export interface WorkspacePage {
	items: WorkspaceDirectoryListItem[];
	nextCursor?: string;
}

export function workspaceDirectoryListItemFromView(view: WorkspaceDirectoryView): WorkspaceDirectoryListItem {
	return {
		ref: view.ref,
		rootID: view.root.id,
		rootDisplayName: view.root.displayName,
		enabled: view.enabled,
		directorySourceID: view.directorySource.id,
		directorySourceRevision: view.directorySource.revision,
		policyID: view.policyID,
		policyVersion: view.policyVersion,
		policyDigest: view.policyDigest,
		directoryHealth: view.directorySource.health,
		policyHealth: view.policyHealth,
	};
}

export interface WorkspaceDefaultPolicyView {
	policyID: string;
	policyVersion: string;
	policyDigest: ArtifactDigest;
	yaml: string;
}

export interface WorkspaceArtifactView {
	artifact: ArtifactRef;
	revision: number;
	displayName: string;
	kind: ArtifactKind;
	logicalName: string;
	logicalVersion?: string;
	enabled: boolean;
	state: ArtifactState;
	sourceID: ArtifactSourceID;
	locator: ArtifactLocator;
	subresourceLocator?: ArtifactLocator;
}

export interface WorkspacePromptContribution {
	artifact: ArtifactRef;
	artifactRevision: number;
	definitionDigest: ArtifactDigest;
	kind: ArtifactKind;
	name: string;
	insert: WorkspaceInsertTarget;
	mediaType?: string;
	locator?: ArtifactLocator;
	sourceLocators?: ArtifactLocator[];
	originalBytes: number;
	includedBytes: number;
	truncated: boolean;
}

interface WorkspacePromptDecision {
	artifact: ArtifactRef;
	status: WorkspacePromptCompositionStatus;
	code?: string;
	originalBytes: number;
	includedBytes: number;
}

export interface WorkspacePromptPlan {
	workspace: ArtifactRef;
	contributions: WorkspacePromptContribution[];
	instructions: string;
	userMessage: string;
	diagnostics?: ArtifactDiagnostic[];
	decisions: WorkspacePromptDecision[];
}

export interface WorkspaceSkill {
	artifact: ArtifactRef;
	artifactRevision: number;
	definitionDigest: ArtifactDigest;
	name: string;
	displayName?: string;
	insert?: WorkspaceInsertTarget;
	locator?: ArtifactLocator;
	version: string;
}

export interface WorkspaceSkillLoadPlan {
	workspace: ArtifactRef;
	skills: WorkspaceSkill[];
}

export interface WorkspaceMCPServer {
	artifact: ArtifactRef;
	artifactRevision: number;
	definitionDigest: ArtifactDigest;
	name: string;
	displayName?: string;
	builtIn: boolean;
	version: ArtifactDigest;
	locator?: ArtifactLocator;
	subresourceLocator?: ArtifactLocator;
}

export interface WorkspaceMCPServerLoadPlan {
	workspace: ArtifactRef;
	servers: WorkspaceMCPServer[];
}

export interface WorkspaceRuntimeSelection {
	promptArtifacts?: ArtifactRef[];
	skillArtifacts?: ArtifactRef[];
	mcpArtifacts?: ArtifactRef[];
	requireComplete?: boolean;
}

export interface WorkspaceRuntimePlan {
	workspace: WorkspaceView;
	capabilities: CapabilityPlan;
	prompt: WorkspacePromptPlan;
	skills: WorkspaceSkillLoadPlan;
	mcpServers: WorkspaceMCPServerLoadPlan;
}

export interface WorkspaceConversationResourceSelectionRef {
	artifact: ArtifactRef;
	name?: string;
	locator?: ArtifactLocator;
	definitionDigest?: ArtifactDigest;
	artifactRevision?: number;
}

export interface WorkspaceConversationSelection {
	workspace: ArtifactRef;
	displayName?: string;
	workspaceRevision?: number;
	contextRefs?: WorkspaceConversationResourceSelectionRef[];
	skillRefs?: WorkspaceConversationResourceSelectionRef[];
	mcpRefs?: WorkspaceConversationResourceSelectionRef[];
}

interface WorkspaceConversationContextUsage {
	artifact: ArtifactRef;
	name?: string;
	locator?: ArtifactLocator;
	selectedDefinitionDigest?: ArtifactDigest;
	usedDefinitionDigest?: ArtifactDigest;
	usedArtifactRevision?: number;
	status: WorkspaceConversationContextUsageStatus;
	code?: string;
	originalBytes?: number;
	includedBytes?: number;
	changed?: boolean;
	diagnostics?: ArtifactDiagnostic[];
}

interface WorkspaceConversationSkillUsage {
	artifact: ArtifactRef;
	name?: string;
	displayName?: string;
	locator?: ArtifactLocator;
	selectedDefinitionDigest?: ArtifactDigest;
	usedDefinitionDigest?: ArtifactDigest;
	usedArtifactRevision?: number;
	status: WorkspaceConversationSkillUsageStatus;
	changed?: boolean;
	sessionAvailable?: boolean;
	active?: boolean;
	advertised?: boolean;
	diagnostics?: ArtifactDiagnostic[];
}

export interface WorkspaceConversationUsage {
	workspace: ArtifactRef;
	displayName?: string;
	workspaceRevision?: number;
	status: WorkspaceConversationSelectionStatus;
	contexts?: WorkspaceConversationContextUsage[];
	skills?: WorkspaceConversationSkillUsage[];
	diagnostics?: ArtifactDiagnostic[];
}
