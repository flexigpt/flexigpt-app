export type ArtifactRootID = string;
export type ArtifactSourceID = string;
export type ArtifactID = string;
type ArtifactStorageKey = string;

/**
 * Artifact kinds and Source kinds are registry-extensible backend identifiers.
 * They intentionally remain strings rather than frontend enums.
 */
export type ArtifactKind = string;

export type ArtifactLocator = string;
export type ArtifactDigest = string;

export enum ArtifactState {
	Available = 'available',
	Missing = 'missing',
	Invalid = 'invalid',
	Incompatible = 'incompatible',
}

export enum ArtifactDiagnosticSeverity {
	Error = 'error',
	Warning = 'warning',
	Info = 'info',
}

export interface ArtifactRef {
	rootID: ArtifactRootID;
	artifactID: ArtifactID;
}

interface ArtifactDiagnosticLocation {
	locator?: ArtifactLocator;
	subresourceLocator?: ArtifactLocator;
	line?: number;
	column?: number;
}

export interface ArtifactDiagnostic {
	severity: ArtifactDiagnosticSeverity;
	code: string;
	message: string;
	location?: ArtifactDiagnosticLocation;
}

interface ArtifactSourceBinding {
	sourceID: ArtifactSourceID;
	locator: ArtifactLocator;
	subresourceLocator?: ArtifactLocator;
}

export interface Artifact {
	id: string;
	rootID: ArtifactRootID;
	binding: ArtifactSourceBinding;
	kind: ArtifactKind;
	logicalName: string;
	logicalVersion?: string;
	resolvedDefinition?: ArtifactDigest;
	sourceContentDigest?: ArtifactDigest;
	state: ArtifactState;
	diagnostics?: ArtifactDiagnostic[];
	displayName: string;
	enabled: boolean;
	revision: number;
	createdAt: string;
	modifiedAt: string;
}

export interface ArtifactAddress {
	rootID: ArtifactRootID;
	artifactID: string;
	kind: ArtifactKind;
	logicalName: string;
}

interface ArtifactDirectoryRoot {
	root: ArtifactLocator;
	recursive?: boolean;
	includePatterns?: string[];
	excludePatterns?: string[];
}

interface ArtifactDecoderHint {
	locator: ArtifactLocator;
	recursive?: boolean;
	decoderIDs: string[];
}

interface ArtifactDiscoverySpec {
	explicitLocators?: ArtifactLocator[];
	directoryRoots?: ArtifactDirectoryRoot[];
	decoderHints?: ArtifactDecoderHint[];
	allowedDecoderIDs?: string[];
	expectedContentDigests?: Record<string, string>;
	authoritative?: boolean;
	maxCandidateBytes?: number;
	maxTotalBytes?: number;
	maxCandidates?: number;
	maxEntries?: number;
	maxDepth?: number;
}

/**
 * SourceHealthStatus describes the latest physical observation of one Source.
 * Artifact state remains committed catalog evidence. Source health reports
 * whether that evidence can currently be refreshed.
 */
/** @public */
export enum ArtifactSourceHealthStatus {
	ArtifactSourceHealthStatusUnknown = 'unknown',
	ArtifactSourceHealthStatusCurrent = 'current',
	ArtifactSourceHealthStatusStale = 'stale',
	ArtifactSourceHealthStatusUnavailable = 'unavailable',
}

/**
 * SourceHealth is source-level observation state. It is deliberately separate
 * from Artifact state because a temporarily inaccessible Source does not prove
 * that every Artifact from that Source is missing.
 */
export interface ArtifactSourceHealth {
	status: ArtifactSourceHealthStatus;

	/**
	 * observedRevision is the Source revision observed by the last health
	 * publication. A later Source configuration or discovery change makes the
	 * projected health stale until a refresh succeeds.
	 */
	observedRevision?: number;
	observedAt?: string;
	diagnostics?: ArtifactDiagnostic[];
}

export interface ArtifactSourceSummary {
	id: ArtifactSourceID;
	rootID: ArtifactRootID;
	rootStorageKey: ArtifactStorageKey;
	storageKey: ArtifactStorageKey;
	kind: string;
	displayName: string;
	enabled: boolean;
	discovery: ArtifactDiscoverySpec;
	health: ArtifactSourceHealth;
	revision: number;
	createdAt: string;
	modifiedAt: string;
	retiredAt?: string;
}

export interface ArtifactRoot {
	id: ArtifactRootID;
	storageKey: ArtifactStorageKey;
	displayName: string;
	description?: string;
	revision: number;
	createdAt: string;
	modifiedAt: string;
	retiredAt?: string;
}

export interface ManagedPackageFile {
	locator: ArtifactLocator;
	content: number[];
}

export enum CapabilityTargetForm {
	Artifact = 'artifact',
	Direct = 'direct',
}

export enum CapabilityTargetProvenance {
	CurrentRoot = 'currentRoot',
	BuiltinScope = 'builtinScope',
	CompositionSource = 'compositionSource',
	DirectCapability = 'directCapability',
}

/**
 * Exact frontend projection of generated `composition.CapabilityTarget`.
 *
 * Artifact targets preserve source-backed Artifact identity. Direct targets
 * preserve provider-owned identity that has no Artifact record.
 */
export interface CapabilityTarget {
	form: CapabilityTargetForm;
	type: ArtifactKind;
	name: string;
	provenance: CapabilityTargetProvenance;
	artifact?: ArtifactRef;
	providerIdentity?: string;
	providerLocalID?: string;
	evidence?: ArtifactDigest;
}

export enum CapabilityResolutionStatus {
	Available = 'available',
	Unavailable = 'unavailable',
	Ambiguous = 'ambiguous',
}

export interface CapabilityOccurrence {
	path: string;
	kind: string;
	type: string;
	name?: string;
	status: CapabilityResolutionStatus;
	required: boolean;
	scope?: string;
	target?: CapabilityTarget;
	overrides?: Record<string, number[]>;
	use?: Record<string, number[]>;
	code?: string;
	message?: string;
}

export interface CapabilityPlan {
	rootArtifact?: ArtifactRef;
	rootTarget?: CapabilityTarget;
	rootType: string;
	rootName: string;
	occurrences: CapabilityOccurrence[];
	complete: boolean;
}

export type PortableScalar = string | number | boolean | null;
export type PortableValue = PortableScalar | PortableValue[] | { [key: string]: PortableValue };

export interface PortableSource<T> {
	data: T;
	text: string;
	fileName: string;
	extension: string;
}
