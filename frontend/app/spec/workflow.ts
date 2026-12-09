import type { SessionArtifactSelection, SessionID, SessionOpaqueJSON } from '@/spec/session_base_core';

/**
 * Workflow declaration-selection and workflow discovery contracts.
 *
 * This file has no WorkflowSession runtime state, execution state, work item,
 * Session command, or BaseSession aggregate type.
 */

/** @public */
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

/**
 * Frontend-only Composer state for an additional Workflow input.
 *
 * This is not a Go runtime or persisted Session enum.
 */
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

/** @public */
export interface WorkflowCatalogOption {
	workflow: SessionArtifactSelection;
	displayName: string;
	description?: string;
	availability: WorkflowOptionAvailability;
	availabilityReason?: string;
	isDefault?: boolean;
}

export interface WorkflowEntryParticipant {
	key: string;
	displayName: string;
	description?: string;
	kind: WorkflowParticipantKind;
	replaceable: boolean;
}

export interface WorkflowEntryInput {
	available: boolean;
	schema?: SessionOpaqueJSON;
	defaultValue?: SessionOpaqueJSON;
	required: boolean;
	primaryTextDestination?: string;
	supportsJSON: boolean;
}

export interface WorkflowEntryAttachmentDestination {
	key: string;
	displayName: string;
	description?: string;
	kind: WorkflowAttachmentDestinationKind;
	default?: boolean;
}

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

export interface WorkflowPreparationParticipant {
	key: string;
	displayName: string;
	kind: WorkflowParticipantKind;
	modelDisplayName?: string;
	modelSource?: string;
}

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
