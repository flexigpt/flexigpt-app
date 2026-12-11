import type { AttachmentHandle, AttachmentReference } from '@/spec/attachment';
import type { SessionConfigurationOwner, SessionInvocationDefaultsOverride } from '@/spec/session/base';
import type { SessionArtifactSelection, SessionID, SessionOpaqueJSON } from '@/spec/session/base_core';

import type { JSONSchema, JSONValue } from '@/lib/jsonschema_utils';

export interface WorkflowSelectionRequest {
	workflow: SessionArtifactSelection;
	bindings?: Record<string, SessionArtifactSelection>;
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

export enum WorkflowPreparationAttachmentState {
	Available = 'available',
	Accepted = 'accepted',
	RequiresCapture = 'requiresCapture',
	Deferred = 'deferred',
	Invalid = 'invalid',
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
	primaryTextDestination?: string;
	supportsJSON: boolean;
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
export interface WorkflowEntryTrigger {
	name: string;
	displayName: string;
	description?: string;
}

export interface WorkflowEntryDescription {
	workflow: WorkflowCatalogOption;
	input?: WorkflowEntryInput;
	participants: WorkflowEntryParticipant[];
	bindings: WorkflowBindingDescriptor[];
	attachmentDestinations: WorkflowEntryAttachmentDestination[];
	triggers: WorkflowEntryTrigger[];
}

export interface WorkflowEntryDescriptionRequest {
	sessionID?: SessionID;
	selection?: WorkflowSelectionRequest;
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

export interface WorkflowPreparationSummary {
	entry: WorkflowEntryDescription;
	ready: boolean;
	effectiveModelCount: number;
	participants: WorkflowPreparationParticipant[];
	destinations: WorkflowPreparationDestination[];
	attachments: WorkflowPreparationAttachmentEligibility[];
	diagnostics?: WorkflowPreparationDiagnostic[];
}
