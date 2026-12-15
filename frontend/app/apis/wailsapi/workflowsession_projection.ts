import type { ConversationProjection } from '@/spec/session/base';
import type { DirectToolResponse } from '@/spec/session/base_tool';
import type { SemanticSessionExport, WorkflowExecutionListItem } from '@/spec/session/store';
import type {
	UnifiedSessionReadResult,
	UnifiedSessionSnapshot,
	UnifiedTurnSnapshot,
	WorkflowEntryDescription,
	WorkflowExecution,
	WorkflowPreparationSummary,
	WorkflowProjection,
	WorkflowSession,
	WorkflowSessionCommandReceipt,
	WorkflowSessionEvent,
	WorkflowState,
	WorkflowTriggerRegistrationPresentation,
} from '@/spec/session/workflow';
import type {
	WorkflowBindingOption,
	WorkflowCatalogOption,
	WorkflowDestinationPreferenceSet,
	WorkflowDestinationTargetChoice,
} from '@/spec/session/workflow_base';
import { SessionRuntimeEventKind } from '@/spec/session/base';
import { UnifiedSessionReadState, WorkflowRuntimeEventKind, WorkflowSessionEventOwner } from '@/spec/session/workflow';

import {
	sessionConversationMessageFromWails,
	sessionConversationProjectionFromWails,
	sessionFromWails,
	sessionSnapshotFromWails,
	sessionTurnSnapshotFromWails,
} from '@/apis/wailsapi/session_projection';
import { enumFromWails, fromWails, jsonSchemaFromWails } from '@/apis/wailsapi/transport';
import {
	projectUnifiedSessionReadResultEnvelopeEnums,
	projectUnifiedSessionSnapshotEnvelopeEnums,
	projectUnifiedTurnSnapshotEnvelopeEnums,
	projectWorkflowBindingOptionsEnums,
	projectWorkflowCatalogOptionsEnums,
	projectWorkflowDestinationOptionsEnums,
	projectWorkflowDestinationPreferenceSetEnums,
	projectWorkflowDirectToolResponseEnums,
	projectWorkflowEntryDescriptionEnums,
	projectWorkflowExecutionEnums,
	projectWorkflowExecutionListEnums,
	projectWorkflowPreparationSummaryEnvelopeEnums,
	projectWorkflowProjectionEnums,
	projectWorkflowSessionEnums,
	projectWorkflowSessionReceiptEnums,
	projectWorkflowStateEnums,
	projectWorkflowTriggerRegistrationPresentationEnums,
} from '@/apis/wailsapi/workflow_enum_projection';

function record(value: unknown): Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function each(value: unknown, project: (value: unknown, index: number) => void): void {
	if (Array.isArray(value)) {
		value.forEach((item, index) => {
			project(item, index);
		});
	}
}

function isWailsRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isRecordArray(value: unknown): value is Record<string, unknown>[] {
	return (
		Array.isArray(value) &&
		value.every(r => {
			return isWailsRecord(r);
		})
	);
}

function isCompleteUnifiedSnapshot(value: unknown): boolean {
	if (!isWailsRecord(value) || !isWailsRecord(value.base) || !isWailsRecord(value.workflow)) {
		return false;
	}

	const session = isWailsRecord(value.base.session) ? value.base.session : undefined;
	const conversation = session && isWailsRecord(session.conversation) ? session.conversation : undefined;

	return Boolean(
		conversation &&
		isRecordArray(conversation.messages) &&
		isRecordArray(value.base.turns) &&
		isRecordArray(value.workflow.executions)
	);
}

function projectWorkflowEntryInputSchema(value: unknown, operation: string): void {
	const input = record(value).input;

	if (isWailsRecord(input) && input.schema !== undefined && input.schema !== null) {
		input.schema = jsonSchemaFromWails(input.schema, `${operation}.input.schema`);
	}
}

function projectAdmissionBytes(value: unknown, operation: string): void {
	const admission = record(value);

	each(admission.history, (message, index) => {
		sessionConversationMessageFromWails(message, `${operation}.history[${index}]`);
	});

	if (admission.current !== null && admission.current !== undefined) {
		sessionConversationMessageFromWails(admission.current, `${operation}.current`);
	}
}

function projectExecutionBytes(value: unknown, operation: string): void {
	const execution = record(value);

	each(execution.workItems, (item, index) => {
		const input = record(record(item).input);
		const baseTurn = input.baseTurn;

		if (baseTurn === null || baseTurn === undefined) {
			return;
		}

		const admission = record(baseTurn).admission;
		if (admission !== null && admission !== undefined) {
			projectAdmissionBytes(admission, `${operation}.workItems[${index}].input.baseTurn.admission`);
		}
	});
}

export function workflowSessionExecutionFromWails(value: unknown, operation: string): WorkflowExecution {
	projectExecutionBytes(value, operation);
	projectWorkflowExecutionEnums(value, operation);
	return fromWails<WorkflowExecution>(value);
}

function projectWorkflowStateBytes(value: unknown, operation: string): void {
	const state = record(value);

	each(state.submissions, (submission, index) => {
		const preparedInput = record(submission).preparedInput;
		if (preparedInput !== null && preparedInput !== undefined) {
			const current = record(preparedInput).current;
			if (current !== null && current !== undefined) {
				sessionConversationMessageFromWails(current, `${operation}.submissions[${index}].preparedInput.current`);
			}
		}
	});

	each(state.publications, (publication, publicationIndex) => {
		each(record(publication).messages, (message, messageIndex) => {
			sessionConversationMessageFromWails(
				message,
				`${operation}.publications[${publicationIndex}].messages[${messageIndex}]`
			);
		});
	});

	each(state.executions, (execution, index) => {
		projectExecutionBytes(execution, `${operation}.executions[${index}]`);
	});
}

export function workflowSessionWorkflowProjectionFromWails(value: unknown, operation: string): WorkflowProjection {
	const projection = record(value);
	each(projection.executions, (execution, index) => {
		projectExecutionBytes(execution, `${operation}.executions[${index}]`);
	});
	projectWorkflowProjectionEnums(value, operation);
	return fromWails<WorkflowProjection>(value);
}

export function workflowSessionFromWails(value: unknown, operation: string): WorkflowSession {
	const session = record(value);
	sessionFromWails(session.base, `${operation}.base`);
	projectWorkflowStateBytes(value, operation);
	projectWorkflowSessionEnums(value, operation);
	return fromWails<WorkflowSession>(value);
}

function projectUnifiedSessionPresentationBytes(value: unknown, operation: string): void {
	const presentation = record(value);

	each(presentation.timeline, (itemValue, index) => {
		const item = record(itemValue);

		if (item.message !== null && item.message !== undefined) {
			sessionConversationMessageFromWails(item.message, `${operation}.timeline[${index}].message`);
		}
	});
}

function workflowSessionWorkflowStateFromWails(value: unknown, operation: string): WorkflowState {
	projectWorkflowStateBytes(value, operation);
	projectWorkflowStateEnums(value, operation);
	return fromWails<WorkflowState>(value);
}

export function workflowSessionUnifiedSessionSnapshotFromWails(
	value: unknown,
	operation: string
): UnifiedSessionSnapshot {
	const snapshot = record(value);
	sessionSnapshotFromWails(snapshot.base, `${operation}.base`);
	workflowSessionWorkflowProjectionFromWails(snapshot.workflow, `${operation}.workflow`);

	if (snapshot.presentation !== null && snapshot.presentation !== undefined) {
		projectUnifiedSessionPresentationBytes(snapshot.presentation, `${operation}.presentation`);
	}

	projectUnifiedSessionSnapshotEnvelopeEnums(value, operation);
	return fromWails<UnifiedSessionSnapshot>(value);
}

export function workflowSessionUnifiedTurnSnapshotFromWails(value: unknown, operation: string): UnifiedTurnSnapshot {
	sessionTurnSnapshotFromWails(record(value).base, `${operation}.base`);
	projectUnifiedTurnSnapshotEnvelopeEnums(value, operation);
	return fromWails<UnifiedTurnSnapshot>(value);
}

export function workflowSessionReadResultFromWails(value: unknown, operation: string): UnifiedSessionReadResult {
	const result = record(value);

	if (result.snapshot !== null && result.snapshot !== undefined) {
		if (isCompleteUnifiedSnapshot(result.snapshot)) {
			workflowSessionUnifiedSessionSnapshotFromWails(result.snapshot, `${operation}.snapshot`);
		} else {
			result.snapshot = undefined;
			result.state = UnifiedSessionReadState.Initializing;
			result.message = 'Conversation is being initialized.';
		}
	}

	projectUnifiedSessionReadResultEnvelopeEnums(value, operation);
	return fromWails<UnifiedSessionReadResult>(value);
}

export function workflowSessionTriggerRegistrationPresentationFromWails(
	value: unknown,
	operation: string
): WorkflowTriggerRegistrationPresentation {
	projectWorkflowTriggerRegistrationPresentationEnums(value, operation);
	return fromWails<WorkflowTriggerRegistrationPresentation>(value);
}

export function workflowSessionBindingOptionsFromWails(value: unknown, operation: string): WorkflowBindingOption[] {
	projectWorkflowBindingOptionsEnums(value, operation);
	return fromWails<WorkflowBindingOption[]>(value);
}

export function workflowSessionDestinationTargetChoicesFromWails(
	value: unknown,
	operation: string
): WorkflowDestinationTargetChoice[] {
	projectWorkflowDestinationOptionsEnums(value, operation);
	return fromWails<WorkflowDestinationTargetChoice[]>(value);
}

export function workflowSessionDestinationPreferencesFromWails(
	value: unknown,
	operation: string
): [WorkflowDestinationPreferenceSet, boolean] {
	const result = fromWails<[WorkflowDestinationPreferenceSet, boolean]>(value);
	projectWorkflowDestinationPreferenceSetEnums(result[0], `${operation}[0]`);
	return result;
}

export function workflowSessionConversationProjectionFromWails(
	value: unknown,
	operation: string
): ConversationProjection {
	return sessionConversationProjectionFromWails(value, operation);
}

export function workflowSessionRuntimeCommandReceiptFromWails(
	value: unknown,
	operation: string
): WorkflowSessionCommandReceipt {
	projectWorkflowSessionReceiptEnums(value, operation);
	return fromWails<WorkflowSessionCommandReceipt>(value);
}

export function workflowSessionExecutionListFromWails(value: unknown, operation: string): WorkflowExecutionListItem[] {
	projectWorkflowExecutionListEnums(value, operation);
	return fromWails<WorkflowExecutionListItem[]>(value);
}

export function workflowSessionSemanticSessionExportFromWails(
	value: unknown,
	operation: string
): SemanticSessionExport {
	const exported = record(value);
	sessionFromWails(exported.base, `${operation}.base`);

	if (exported.workflow !== null && exported.workflow !== undefined) {
		workflowSessionWorkflowStateFromWails(exported.workflow, `${operation}.workflow`);
	}

	return fromWails<SemanticSessionExport>(value);
}

export function workflowSessionCatalogOptionsFromWails(value: unknown, operation: string): WorkflowCatalogOption[] {
	projectWorkflowCatalogOptionsEnums(value, operation);
	return fromWails<WorkflowCatalogOption[]>(value);
}

export function workflowSessionEntryDescriptionFromWails(value: unknown, operation: string): WorkflowEntryDescription {
	projectWorkflowEntryInputSchema(value, operation);
	projectWorkflowEntryDescriptionEnums(value, operation);
	return fromWails<WorkflowEntryDescription>(value);
}

export function workflowSessionEventFromWails(value: unknown, operation: string): WorkflowSessionEvent {
	const event = record(value);

	event.owner = enumFromWails(event.owner, WorkflowSessionEventOwner, `${operation}.owner`);

	if (event.base !== null && event.base !== undefined) {
		record(event.base).kind = enumFromWails(record(event.base).kind, SessionRuntimeEventKind, `${operation}.base.kind`);
	}

	if (event.workflow !== null && event.workflow !== undefined) {
		record(event.workflow).kind = enumFromWails(
			record(event.workflow).kind,
			WorkflowRuntimeEventKind,
			`${operation}.workflow.kind`
		);
	}

	return fromWails<WorkflowSessionEvent>(value);
}

export function workflowSessionDirectToolResponseFromWails(value: unknown, operation: string): DirectToolResponse {
	projectWorkflowDirectToolResponseEnums(value, operation);
	return fromWails<DirectToolResponse>(value);
}

export function workflowSessionPreparationSummaryFromWails(
	value: unknown,
	operation: string
): WorkflowPreparationSummary {
	const summary = record(value);

	if (summary.entry !== null && summary.entry !== undefined) {
		workflowSessionEntryDescriptionFromWails(summary.entry, `${operation}.entry`);
	}

	projectWorkflowPreparationSummaryEnvelopeEnums(value, operation);
	return fromWails<WorkflowPreparationSummary>(value);
}
