import type { AttachmentHandle, AttachmentReference } from '@/appsdk/contexts/attachment';
import type { JSONSchema, JSONValue } from '@/appsdk/jsonschema/json';
import type { SessionConfigurationOwner, SessionInvocationDefaultsOverride } from '@/appsdk/sessions/base';
import type { SessionArtifactSelection, SessionID, SessionOpaqueJSON } from '@/appsdk/sessions/base_core';

export interface WorkflowSelectionRequest {
	workflow: SessionArtifactSelection;
	bindings?: Record<string, SessionArtifactSelection>;
}

function workflowArtifactSelectionIdentity(selection: SessionArtifactSelection): unknown[] {
	return [selection.rootID, selection.artifactID, selection.expectedRevision, selection.expectedDigest];
}

/**
 * Stable frontend identity for an explicit Workflow selection request.
 *
 * This identity is presentation-local. It is never sent to the backend and
 * does not replace backend Artifact pins or command identities.
 */
export function workflowSelectionKey(selection: WorkflowSelectionRequest | undefined): string {
	if (!selection) {
		return 'default';
	}

	return JSON.stringify([
		workflowArtifactSelectionIdentity(selection.workflow),
		Object.entries(selection.bindings ?? {})
			.toSorted(([left], [right]) => left.localeCompare(right))
			.map(([key, value]) => [key, workflowArtifactSelectionIdentity(value)]),
	]);
}

export enum WorkflowOptionAvailability {
	Available = 'available',
	Unavailable = 'unavailable',
}

export enum WorkflowParticipantKind {
	Agent = 'agent',
	Model = 'model',
	Tool = 'tool',
	Workflow = 'workflow',
	Step = 'step',
}

export enum WorkflowAttachmentDestinationKind {
	SharedMessage = 'sharedMessage',
	WorkflowData = 'workflowData',
}

export enum WorkflowPreparationSeverity {
	Info = 'info',
	Warning = 'warning',
	Error = 'error',
}

export enum WorkflowAttachmentCardinality {
	One = 'one',
	Many = 'many',
}

export enum WorkflowAttachmentInteraction {
	WorkflowData = 'workflowData',
}

export enum WorkflowBindingTargetFamily {
	Agent = 'agent',
	Model = 'model',
	Tool = 'tool',
	Workflow = 'workflow',
	MCPTool = 'mcpTool',
}

export enum WorkflowDestinationKind {
	Call = 'call',
	Binding = 'binding',
}

export enum WorkflowDestinationOverrideState {
	Set = 'set',
	Clear = 'clear',
}

export enum WorkflowDestinationValueSource {
	Workflow = 'workflow',
	Preference = 'preference',
}

export enum WorkflowPreparationAttachmentState {
	Available = 'available',
	Accepted = 'accepted',
	RequiresCapture = 'requiresCapture',
	Deferred = 'deferred',
	Invalid = 'invalid',
}

export enum WorkflowAdditionalInputFieldState {
	Valid = 'valid',
	Missing = 'missing',
	Invalid = 'invalid',
	Omitted = 'omitted',
}

export enum WorkflowPreparationContributionState {
	Included = 'included',
	Excluded = 'excluded',
	Unavailable = 'unavailable',
}

export interface WorkflowDestinationRef {
	kind: WorkflowDestinationKind;
	callPath?: string;
	bindingKey?: string;
}

export function workflowDestinationKey(destination: WorkflowDestinationRef): string {
	if (destination.kind === WorkflowDestinationKind.Binding) {
		return `binding:${destination.bindingKey ?? ''}`;
	}

	return `call:${destination.callPath ?? ''}`;
}

export interface WorkflowDirectOperationSettings {
	arguments?: SessionOpaqueJSON;
	automatic?: boolean;
}

export interface WorkflowDestinationOverride {
	destination: WorkflowDestinationRef;
	state: WorkflowDestinationOverrideState;
	target?: SessionArtifactSelection;
	configuration?: SessionInvocationDefaultsOverride;
	direct?: WorkflowDirectOperationSettings;
}

export interface WorkflowDestinationTargetChoice {
	selection: SessionArtifactSelection;
	displayName: string;
	targetKind: WorkflowParticipantKind;
	availability: WorkflowOptionAvailability;
	availabilityReason?: string;
	source: string;
}

export interface WorkflowEntryDestinationValue {
	source: WorkflowDestinationValueSource;
	target?: WorkflowDestinationTargetChoice;
	configuration?: SessionInvocationDefaultsOverride;
	direct?: WorkflowDirectOperationSettings;
}

export interface WorkflowEntryDestinationCapabilities {
	setTarget: boolean;
	setConfiguration: boolean;
	setDirectSettings: boolean;
	clear: boolean;
}

export interface WorkflowEntryDestination {
	destination: WorkflowDestinationRef;
	displayName: string;
	targetKinds: WorkflowParticipantKind[];
	effective: WorkflowEntryDestinationValue;
	targetChoices: WorkflowDestinationTargetChoice[];
	capabilities: WorkflowEntryDestinationCapabilities;
}

export interface WorkflowDestinationPreferenceSet {
	workflow: SessionArtifactSelection;
	overrides?: WorkflowDestinationOverride[];
	updatedAt: string;
}

export interface WorkflowAttachmentSubmissionInput {
	destination: string;
	attachments?: AttachmentHandle[];
	attachmentReferences?: AttachmentReference[];
}

export interface WorkflowBindingOption {
	selection: SessionArtifactSelection;
	displayName: string;
	availability: WorkflowOptionAvailability;
	availabilityReason?: string;
	source: string;
}

export interface WorkflowBindingDescriptor {
	key: string;
	displayName: string;
	description?: string;
	targetFamily: WorkflowBindingTargetFamily;
	allowReplacement: boolean;
	mcpToolName?: string;
	default?: WorkflowBindingOption;
	effective?: WorkflowBindingOption;
	options: WorkflowBindingOption[];
}

export interface WorkflowBindingOptionRequest {
	sessionID?: SessionID;
	selection?: WorkflowSelectionRequest;
	bindingKey: string;
	candidates?: SessionArtifactSelection[];
}

export interface WorkflowDestinationOptionRequest {
	sessionID?: SessionID;
	selection?: WorkflowSelectionRequest;
	destination: WorkflowDestinationRef;
	candidates?: SessionArtifactSelection[];
}

export interface WorkflowCatalogOption {
	workflow: SessionArtifactSelection;
	displayName: string;
	description?: string;
	availability: WorkflowOptionAvailability;
	availabilityReason?: string;
	isDefault?: boolean;
}

/** @public */
export interface WorkflowEntryParticipant {
	key: string;
	displayName: string;
	description?: string;
	kind: WorkflowParticipantKind;
	replaceable: boolean;
}

export interface WorkflowEntryInput {
	available: boolean;
	unavailableReason?: string;
	schema?: JSONSchema;
	defaultValue?: JSONValue;
	required: boolean;
	/**
	 * PrimaryTextDestination is a declared RFC 6901 pointer into input.data.
	 * A non-nil empty value identifies a root string input. Nil means that
	 * composer text has no declared Workflow business-input destination.
	 */
	primaryTextDestination?: string | null;
	supportsJSON: boolean;
}

export interface WorkflowAdditionalInputField {
	/**
	 * RFC 6901 JSON Pointer. The empty string identifies the root input value.
	 */
	path: string;
	required: boolean;
	state: WorkflowAdditionalInputFieldState;
	value?: SessionOpaqueJSON;
	defaultValue?: SessionOpaqueJSON;
	message?: string;
}

export interface WorkflowAdditionalInputPreparation {
	available: boolean;
	required: boolean;
	valid: boolean;
	fields: WorkflowAdditionalInputField[];
	missingFieldPaths?: string[];
	invalidFieldPaths?: string[];
	firstErrorPath?: string;
}

/** @public */
export interface WorkflowEntryAttachmentDestination {
	key: string;
	displayName: string;
	description?: string;
	kind: WorkflowAttachmentDestinationKind;
	default?: boolean;
	cardinality: WorkflowAttachmentCardinality;
	modes?: string[];
	interaction?: WorkflowAttachmentInteraction;
}

/** @public */
export interface WorkflowPreparationParticipant {
	key: string;
	displayName: string;
	kind: WorkflowParticipantKind;
	modelDisplayName?: string;
	modelSource?: string;
}

export interface WorkflowPreparationAttachmentEligibility {
	destination: string;
	displayName: string;
	cardinality: WorkflowAttachmentCardinality;
	modes?: string[];
	interaction?: WorkflowAttachmentInteraction;
	state: WorkflowPreparationAttachmentState;
	attachmentCount: number;
	sourceReferenceCount: number;
	reason?: string;
}

export interface WorkflowPreparationCapabilities {
	modelRequired: boolean;
	supportsInvocationConfiguration: boolean;
	supportsDirectOperationSettings: boolean;
	supportsTurnLimits: boolean;
	contextForms?: string[];
}

export interface WorkflowPreparationContextEligibility {
	name: string;
	available: boolean;
	reason?: string;
}

export interface WorkflowPreparationContribution {
	kind: string;
	owner: SessionConfigurationOwner;
	state: WorkflowPreparationContributionState;
	selection?: SessionArtifactSelection;
	displayName: string;
	reason?: string;
}

/**
 * WorkflowPreparationModel is the authoritative readiness fact for one
 * Model-bearing call destination. Frontends use it for display and gating;
 * they must not synthesize an application-default Model selection.
 */
export interface WorkflowPreparationModel {
	required: boolean;
	ready: boolean;
	selection?: SessionArtifactSelection;
	displayName?: string;
	source?: string;
	reason?: string;
}

export interface WorkflowPreparationDestination {
	destination: WorkflowDestinationRef;
	displayName: string;
	targetKind: WorkflowParticipantKind;
	targetDisplayName: string;
	modelDisplayName?: string;
	modelSource?: string;
	configurationSource?: string;
	contributions: WorkflowPreparationContribution[];
	contextEligibility: WorkflowPreparationContextEligibility[];
	model?: WorkflowPreparationModel;
	capabilities: WorkflowPreparationCapabilities;
}

export interface WorkflowPreparationSubject {
	bindingKey?: string;
	destination?: WorkflowDestinationRef;
	inputPath?: string;
	configurationField?: string;
}

/** @public */
export interface WorkflowPreparationDiagnostic {
	code: string;
	message: string;
	severity: WorkflowPreparationSeverity;
	subject?: WorkflowPreparationSubject;
}
