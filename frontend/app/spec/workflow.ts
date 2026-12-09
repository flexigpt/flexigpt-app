import type { SessionArtifactSelection, SessionID } from '@/spec/session_base_core';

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

type WorkflowJSONValue = string | number | boolean | null | WorkflowJSONObject | WorkflowJSONValue[];

interface WorkflowJSONObject {
	[key: string]: WorkflowJSONValue | undefined;
}

/**
 * Typed Draft-07-compatible Workflow entry schema. The index signature keeps
 * backend-defined JSON Schema keywords representable without using opaque
 * payload types for known entry-description fields.
 */
type WorkflowJSONSchema = boolean | WorkflowJSONSchemaObject;

interface WorkflowJSONSchemaObject {
	$id?: string;
	$schema?: string;
	title?: string;
	description?: string;
	type?: UIWorkflowJSONType | UIWorkflowJSONType[];
	properties?: Record<string, WorkflowJSONSchema>;
	required?: string[];
	enum?: WorkflowJSONValue[];
	const?: WorkflowJSONValue;
	default?: WorkflowJSONValue;
	examples?: WorkflowJSONValue[];
	items?: WorkflowJSONSchema | WorkflowJSONSchema[];
	additionalProperties?: WorkflowJSONSchema;
	patternProperties?: Record<string, WorkflowJSONSchema>;
	allOf?: WorkflowJSONSchema[];
	anyOf?: WorkflowJSONSchema[];
	oneOf?: WorkflowJSONSchema[];
	if?: WorkflowJSONSchema;
	then?: WorkflowJSONSchema;
	else?: WorkflowJSONSchema;
	minItems?: number;
	maxItems?: number;
	minProperties?: number;
	maxProperties?: number;
	minLength?: number;
	maxLength?: number;
	minimum?: number;
	maximum?: number;
	multipleOf?: number;
	uniqueItems?: boolean;
	format?: string;
	[keyword: string]:
		WorkflowJSONValue | WorkflowJSONSchema | WorkflowJSONSchema[] | Record<string, WorkflowJSONSchema> | undefined;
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
	schema?: WorkflowJSONSchema;
	defaultValue?: WorkflowJSONValue;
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
