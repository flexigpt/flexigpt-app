import { enumFromWails, fromWails, jsonSchemaFromWails } from '@/apis/apiutils/transport';
import {
	projectSessionConfigurationEnums,
	projectSessionRuntimeResponseEnums,
	projectSessionRuntimeUserInputEnums,
} from '@/apis/sessions/session_enum_projection';
import {
	appContextUpdateFromWails,
	sessionConversationMessageFromWails,
	sessionConversationProjectionFromWails,
	sessionFromWails,
} from '@/apis/sessions/session_projection';
import {
	projectSessionRuntimeActivityEnums,
	projectSessionRuntimeEventStateEnums,
	projectSessionRuntimeExecutionEnums,
	projectSessionRuntimeSnapshotEnums,
	projectWorkflowBindingOptionsEnums,
	projectWorkflowCatalogOptionsEnums,
	projectWorkflowDestinationOptionsEnums,
	projectWorkflowDestinationOverridesEnums,
	projectWorkflowDestinationPreferenceSetEnums,
	projectWorkflowDirectToolResponseEnums,
	projectWorkflowEntryDescriptionEnums,
	projectWorkflowExecutionEnums,
	projectWorkflowExecutionListEnums,
	projectWorkflowPreparationSummaryEnvelopeEnums,
	projectWorkflowSessionEnums,
	projectWorkflowSessionReceiptEnums,
	projectWorkflowStateEnums,
	projectWorkflowTriggerRegistrationPresentationEnums,
} from '@/apis/sessions/workflow_enum_projection';
import { workflowResponseAppToolResultFromWails } from '@/apis/sessions/workflow_response_projection';

import type { DirectToolResponse } from '@/appsdk/sessions/base_tool';
import type {
	SessionMessageEditDraft,
	SessionRuntimeEvent,
	SessionRuntimeReadResult,
	SessionRuntimeSnapshot,
} from '@/appsdk/sessions/session_runtime';
import type { SemanticSessionExport, WorkflowExecutionListItem } from '@/appsdk/sessions/store';
import type {
	WorkflowEntryDescription,
	WorkflowExecution,
	WorkflowPreparationSummary,
	WorkflowSession,
	WorkflowSessionCommandReceipt,
	WorkflowState,
	WorkflowTriggerRegistrationPresentation,
} from '@/appsdk/sessions/workflow';
import type {
	WorkflowBindingOption,
	WorkflowCatalogOption,
	WorkflowDestinationPreferenceSet,
	WorkflowDestinationTargetChoice,
} from '@/appsdk/sessions/workflow_base';
import { SessionRuntimeEventKind } from '@/appsdk/sessions/base';
import { SessionRuntimeReadState } from '@/appsdk/sessions/session_runtime';

function requireRuntimeRecord(value: unknown, operation: string): Record<string, unknown> {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) {
		throw new Error(`${operation} returned an invalid runtime object.`);
	}
	return value as Record<string, unknown>;
}

function requireRuntimeIdentity(value: unknown, operation: string): void {
	if (typeof value !== 'string' || !value.trim()) {
		throw new Error(`${operation} is missing an identity.`);
	}
}

function requireRuntimeCursor(value: unknown, operation: string, minimum = 0): void {
	if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < minimum) {
		throw new Error(`${operation} is not a valid runtime cursor.`);
	}
}

function normalizeRuntimeRecords(parent: Record<string, unknown>, key: string, operation: string): void {
	const values = compactNullableRecords(parent[key]);
	if (values === undefined) {
		throw new Error(`${operation}.${key} is not a runtime object array.`);
	}
	parent[key] = values;
}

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

function compactNullableRecords(value: unknown): Record<string, unknown>[] | undefined {
	if (value === undefined || value === null) {
		return [];
	}
	if (!Array.isArray(value)) {
		return undefined;
	}

	const output: Record<string, unknown>[] = [];
	for (const item of value) {
		// Wails can transiently encode an empty typed slice slot as null. A
		// null slot is not a Workflow or BaseSession fact and must not make an
		// otherwise complete snapshot appear permanently initializing.
		if (item === null || item === undefined) {
			continue;
		}
		if (!isWailsRecord(item)) {
			return undefined;
		}
		output.push(item);
	}
	return output;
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

export function workflowSessionFromWails(value: unknown, operation: string): WorkflowSession {
	const session = record(value);
	sessionFromWails(session.base, `${operation}.base`);
	projectWorkflowStateBytes(value, operation);
	projectWorkflowSessionEnums(value, operation);
	return fromWails<WorkflowSession>(value);
}

function workflowSessionWorkflowStateFromWails(value: unknown, operation: string): WorkflowState {
	projectWorkflowStateBytes(value, operation);
	projectWorkflowStateEnums(value, operation);
	return fromWails<WorkflowState>(value);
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

export function workflowSessionRuntimeCommandReceiptFromWails(
	value: unknown,
	operation: string
): WorkflowSessionCommandReceipt {
	if (value === null || value === undefined) {
		throw new Error(`${operation} returned no command receipt.`);
	}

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

function normalizeRuntimeResponse(value: unknown): void {
	if (!isWailsRecord(value)) {
		throw new Error('The runtime response is not an object.');
	}

	for (const key of ['toolCalls', 'waits'] as const) {
		normalizeRuntimeRecords(value, key, 'RuntimeResponse');
	}
	requireRuntimeRecord(value.continuation, 'RuntimeResponse.continuation');
}

function normalizeRuntimeExecution(value: unknown): void {
	if (!isWailsRecord(value)) {
		throw new Error('The runtime execution is not an object.');
	}

	for (const key of ['workItems', 'waits', 'stepOutcomes', 'publications', 'actions'] as const) {
		normalizeRuntimeRecords(value, key, 'RuntimeExecution');
	}
	each(value.stepOutcomes, projection => {
		normalizeRuntimeRecords(
			requireRuntimeRecord(projection, 'RuntimeExecution.stepOutcomes'),
			'outcomes',
			'RuntimeExecution.stepOutcomes'
		);
	});
}

function projectRuntimeResponse(value: unknown, operation: string): void {
	normalizeRuntimeResponse(value);
	const continuation = record(record(value).continuation);
	each(continuation.appContext, (context, index) => {
		appContextUpdateFromWails(context, `${operation}.continuation.appContext[${index}]`);
	});
	projectSessionRuntimeResponseEnums(value, operation);
}

function normalizeRuntimeSnapshot(value: Record<string, unknown>): void {
	const presentation = record(value.presentation);

	for (const key of ['timeline', 'executions', 'responses', 'apps', 'actions'] as const) {
		normalizeRuntimeRecords(presentation, key, 'RuntimeSnapshot.presentation');
	}

	for (const key of ['destinationPreferences', 'triggers', 'stepOutcomes'] as const) {
		normalizeRuntimeRecords(value, key, 'RuntimeSnapshot');
	}

	each(presentation.responses, response => {
		normalizeRuntimeResponse(response);
	});
	each(presentation.executions, execution => {
		normalizeRuntimeExecution(execution);
	});

	value.presentation = presentation;
}

function workflowSessionRuntimeSnapshotFromWails(value: unknown, operation: string): SessionRuntimeSnapshot {
	const snapshot = requireRuntimeRecord(value, operation);
	requireRuntimeIdentity(snapshot.sessionID, `${operation}.sessionID`);
	requireRuntimeIdentity(snapshot.eventStreamID, `${operation}.eventStreamID`);
	requireRuntimeCursor(snapshot.eventSequence, `${operation}.eventSequence`);
	const composer = requireRuntimeRecord(snapshot.composerConfiguration, `${operation}.composerConfiguration`);
	requireRuntimeRecord(composer.configuration, `${operation}.composerConfiguration.configuration`);

	if (!isWailsRecord(snapshot.conversation) || !isWailsRecord(snapshot.presentation)) {
		throw new Error(`${operation} returned an incomplete runtime Session snapshot.`);
	}
	normalizeRuntimeRecords(snapshot.conversation, 'messages', `${operation}.conversation`);
	sessionConversationProjectionFromWails(snapshot.conversation, `${operation}.conversation`);
	normalizeRuntimeSnapshot(snapshot);
	const presentation = record(snapshot.presentation);
	each(presentation.timeline, (itemValue, index) => {
		const item = record(itemValue);
		if (item.message !== null && item.message !== undefined) {
			sessionConversationMessageFromWails(item.message, `${operation}.presentation.timeline[${index}].message`);
		}
		if (item.activity !== null && item.activity !== undefined) {
			projectSessionRuntimeActivityEnums(item.activity, `${operation}.presentation.timeline[${index}].activity`);
		}
	});
	each(presentation.executions, (execution, index) => {
		projectSessionRuntimeExecutionEnums(execution, `${operation}.presentation.executions[${index}]`);
	});
	each(presentation.responses, (response, index) => {
		projectRuntimeResponse(response, `${operation}.presentation.responses[${index}]`);
	});
	projectSessionRuntimeSnapshotEnums(snapshot, operation);
	return fromWails<SessionRuntimeSnapshot>(value);
}

export function workflowSessionRuntimeReadResultFromWails(value: unknown, operation: string): SessionRuntimeReadResult {
	const result = requireRuntimeRecord(value, operation);
	result.state = enumFromWails(result.state, SessionRuntimeReadState, `${operation}.state`);

	if (result.snapshot !== null && result.snapshot !== undefined) {
		result.snapshot = workflowSessionRuntimeSnapshotFromWails(result.snapshot, `${operation}.snapshot`);
	}
	if (result.state === SessionRuntimeReadState.Available && !result.snapshot) {
		throw new Error(`${operation} returned Available without a runtime snapshot.`);
	}

	return fromWails<SessionRuntimeReadResult>(value);
}

export function workflowSessionRuntimeEventFromWails(value: unknown, operation: string): SessionRuntimeEvent {
	const event = requireRuntimeRecord(value, operation);
	requireRuntimeIdentity(event.sessionID, `${operation}.sessionID`);
	requireRuntimeIdentity(event.eventStreamID, `${operation}.eventStreamID`);
	requireRuntimeCursor(event.eventSequence, `${operation}.eventSequence`, 1);
	requireRuntimeCursor(event.sequence, `${operation}.sequence`);
	const state = requireRuntimeRecord(event.session, `${operation}.session`);
	for (const key of ['revision', 'workflowRevision', 'conversationRevision', 'conversationEpoch']) {
		requireRuntimeCursor(state[key], `${operation}.session.${key}`);
	}
	event.kind = enumFromWails(event.kind, SessionRuntimeEventKind, `${operation}.kind`);
	projectSessionRuntimeEventStateEnums(event.session, `${operation}.session`);

	if (
		event.kind === SessionRuntimeEventKind.ResponseTextDelta ||
		event.kind === SessionRuntimeEventKind.ResponseThinkingDelta
	) {
		requireRuntimeIdentity(event.executionID, `${operation}.executionID`);
		requireRuntimeIdentity(event.workItemID, `${operation}.workItemID`);
		const delta = requireRuntimeRecord(event.responseDelta, `${operation}.responseDelta`);
		requireRuntimeCursor(delta.byteOffset, `${operation}.responseDelta.byteOffset`);
		if (typeof delta.text !== 'string') {
			throw new TypeError(`${operation}.responseDelta.text is not text.`);
		}
	}

	if (event.message !== null && event.message !== undefined) {
		sessionConversationMessageFromWails(event.message, `${operation}.message`);
	}
	if (event.response !== null && event.response !== undefined) {
		projectRuntimeResponse(event.response, `${operation}.response`);
	}
	if (event.execution !== null && event.execution !== undefined) {
		normalizeRuntimeExecution(event.execution);
		projectSessionRuntimeExecutionEnums(event.execution, `${operation}.execution`);
	}
	if (event.activity !== null && event.activity !== undefined) {
		projectSessionRuntimeActivityEnums(event.activity, `${operation}.activity`);
	}
	if (event.appToolResult !== null && event.appToolResult !== undefined) {
		event.appToolResult = workflowResponseAppToolResultFromWails(event.appToolResult, `${operation}.appToolResult`);
	}

	return fromWails<SessionRuntimeEvent>(value);
}

export function workflowSessionMessageEditDraftFromWails(value: unknown, operation: string): SessionMessageEditDraft {
	const draft = record(value);
	const message = record(draft.message);
	each(message.appContext, (context, index) => {
		appContextUpdateFromWails(context, `${operation}.message.appContext[${index}]`);
	});
	projectSessionRuntimeUserInputEnums(draft.message, `${operation}.message`);
	projectSessionConfigurationEnums(draft.configuration, `${operation}.configuration`);
	if (Array.isArray(draft.destinationOverrides)) {
		projectWorkflowDestinationOverridesEnums(draft.destinationOverrides, `${operation}.destinationOverrides`);
	}
	return fromWails<SessionMessageEditDraft>(value);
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
