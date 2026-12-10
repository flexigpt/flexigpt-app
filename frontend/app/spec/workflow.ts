import type { SessionArtifactSelection, SessionID } from '@/spec/session_base_core';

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

export enum UIWorkflowAdditionalInputState {
	Unavailable = 'unavailable',
	Loading = 'loading',
	NotRequired = 'notRequired',
	Optional = 'optional',
	Defaulted = 'defaulted',
	Edited = 'edited',
	Incomplete = 'incomplete',
	Invalid = 'invalid',
}

export enum UIWorkflowInputOrigin {
	Omitted = 'omitted',
	Default = 'default',
	Edited = 'edited',
}

export enum UIWorkflowJSONType {
	Object = 'object',
	Array = 'array',
	String = 'string',
	Number = 'number',
	Integer = 'integer',
	Boolean = 'boolean',
	Null = 'null',
}

export interface WorkflowAdditionalInputValidation {
	state: UIWorkflowAdditionalInputState;
	error?: string;
	invalidProperty?: string;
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

/** @public */
export interface WorkflowPreparationDiagnostic {
	code: string;
	message: string;
	severity: WorkflowPreparationSeverity;
}

export interface WorkflowPreparationSummary {
	entry: WorkflowEntryDescription;
	ready: boolean;
	effectiveModelCount: number;
	participants: WorkflowPreparationParticipant[];
	diagnostics?: WorkflowPreparationDiagnostic[];
}
