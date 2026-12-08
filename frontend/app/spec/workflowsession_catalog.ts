import type { SessionConfiguration, SessionUserInput } from '@/spec/session';
import type { SessionID } from '@/spec/session_base';
import type {
	WorkflowSessionArtifactSelection,
	WorkflowSessionCanonicalValue,
	WorkflowSessionSelectionRequest,
	WorkflowSessionSubmitLimits,
} from '@/spec/workflowsession';

export enum WorkflowSessionWorkflowAvailability {
	Available = 'available',
	Unavailable = 'unavailable',
}

export enum WorkflowSessionParticipantKind {
	Agent = 'agent',
	Model = 'model',
	Tool = 'tool',
	Workflow = 'workflow',
	Step = 'step',
}

export enum WorkflowSessionAttachmentDestinationKind {
	SharedMessage = 'sharedMessage',
	WorkflowData = 'workflowData',
}

export enum WorkflowSessionPreparationSeverity {
	Info = 'info',
	Warning = 'warning',
	Error = 'error',
}

export enum WorkflowSessionAdditionalInputState {
	Unavailable = 'unavailable',
	Loading = 'loading',
	NotRequired = 'notRequired',
	Optional = 'optional',
	Defaulted = 'defaulted',
	Edited = 'edited',
	Incomplete = 'incomplete',
	Invalid = 'invalid',
}

export interface WorkflowSessionCatalogOption {
	selection: WorkflowSessionSelectionRequest;
	displayName: string;
	description?: string;
	availability: WorkflowSessionWorkflowAvailability;
	availabilityReason?: string;
	isDefault?: boolean;
}

interface WorkflowSessionEntryParticipant {
	key: string;
	displayName: string;
	description?: string;
	kind: WorkflowSessionParticipantKind;
	replaceable: boolean;
}

export interface WorkflowSessionEntryInput {
	available: boolean;
	schema?: WorkflowSessionCanonicalValue;
	defaultValue?: WorkflowSessionCanonicalValue;
	required: boolean;
	primaryTextDestination?: string;
	supportsJSON: boolean;
}

interface WorkflowSessionAttachmentDestination {
	key: string;
	displayName: string;
	description?: string;
	kind: WorkflowSessionAttachmentDestinationKind;
	isDefault?: boolean;
}

interface WorkflowSessionEntryTrigger {
	name: string;
	displayName: string;
	description?: string;
}

export interface WorkflowSessionEntryDescription {
	workflow: WorkflowSessionCatalogOption;
	input?: WorkflowSessionEntryInput;
	participants: WorkflowSessionEntryParticipant[];
	attachmentDestinations: WorkflowSessionAttachmentDestination[];
	triggers: WorkflowSessionEntryTrigger[];
}

export interface WorkflowSessionEntryDescriptionRequest {
	sessionID?: SessionID;
	selection?: WorkflowSessionSelectionRequest;
}

interface WorkflowSessionPreparationParticipant {
	key: string;
	displayName: string;
	kind: WorkflowSessionParticipantKind;
	modelDisplayName?: string;
	modelSource?: string;
}

interface WorkflowSessionPreparationDiagnostic {
	code: string;
	message: string;
	severity: WorkflowSessionPreparationSeverity;
}

export interface WorkflowSessionPreparationSummary {
	entry: WorkflowSessionEntryDescription;
	ready: boolean;
	effectiveModelCount: number;
	participants: WorkflowSessionPreparationParticipant[];
	diagnostics?: WorkflowSessionPreparationDiagnostic[];
}

interface WorkflowSessionPreparationInput {
	message?: SessionUserInput;
	data?: WorkflowSessionCanonicalValue;
}

export interface WorkflowSessionPreparationRequest {
	sessionID?: SessionID;
	input: WorkflowSessionPreparationInput;
	configuration?: SessionConfiguration;
	workflowSelection?: WorkflowSessionSelectionRequest;
	bindings?: Record<string, WorkflowSessionArtifactSelection>;
	limits?: WorkflowSessionSubmitLimits;
}
