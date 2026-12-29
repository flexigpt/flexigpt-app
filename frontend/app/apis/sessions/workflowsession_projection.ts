// oxlint-disable typescript/no-dynamic-delete
import type { ConversationMessage, ConversationProjection } from '@/appsdk/sessions/spec/base';
import type { MCPAppContextContent, MCPAppContextUpdate } from '@/appsdk/sessions/spec/base_mcp';
import type { DirectToolResponse } from '@/appsdk/sessions/spec/base_tool';
import type { WorkflowExecutionListItem } from '@/appsdk/sessions/spec/store';
import type {
	RuntimeEventReplayResult,
	SessionCommandOutcomeReadResult,
	SessionLifecycleReadResult,
	SessionRuntimeEvent,
	UnifiedSessionReadResult,
	UnifiedSessionSnapshot,
	WorkflowEntryDescription,
	WorkflowExecutionReuseDraft,
	WorkflowMessageEditDraft,
	WorkflowPreparationSummary,
	WorkflowResponseOperationFacts,
	WorkflowSessionCommandReceipt,
	WorkflowTriggerRegistrationPresentation,
} from '@/appsdk/sessions/spec/workflow';
import type {
	WorkflowBindingOption,
	WorkflowCatalogOption,
	WorkflowDestinationPreferenceSet,
	WorkflowDestinationTargetChoice,
} from '@/appsdk/sessions/spec/workflow_base';
import { SessionRuntimeEventKind, UnifiedSessionReadState } from '@/appsdk/sessions/spec/base';

import { enumFromWails, fromWails, goBytesFromWails, jsonSchemaFromWails } from '@/apis/apiutils/transport';
import {
	projectConversationMessageEnums,
	projectSessionConfigurationEnums,
	projectSessionRuntimeResponseEnums,
	projectSessionRuntimeUserInputEnums,
} from '@/apis/sessions/session_enum_projection';
import {
	projectSessionCommandOutcomeReadResultEnums,
	projectSessionLifecycleReadResultEnums,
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
	projectWorkflowExecutionListEnums,
	projectWorkflowExecutionReuseDraftEnums,
	projectWorkflowPreparationSummaryEnvelopeEnums,
	projectWorkflowResponseOperationFactsEnums,
	projectWorkflowSessionReceiptEnums,
	projectWorkflowTriggerRegistrationPresentationEnums,
} from '@/apis/sessions/workflow_enum_projection';
import { workflowResponseAppToolResultFromWails } from '@/apis/sessions/workflow_response_projection';

function appContextUpdateFromWails(value: unknown, operation: string): MCPAppContextUpdate {
	const update = value as Record<string, unknown>;

	if (Array.isArray(update.content)) {
		update.content.forEach((contentValue, index) => {
			const content = contentValue as MCPAppContextContent & Record<string, unknown>;
			content.data = goBytesFromWails(content.data, `${operation}.content[${index}].data`);
		});
	}

	return fromWails<MCPAppContextUpdate>(value);
}

function sessionConversationMessageFromWails(value: unknown, operation: string): ConversationMessage {
	const message = value as Record<string, unknown>;

	if (Array.isArray(message.appContext)) {
		message.appContext.forEach((context, index) => {
			appContextUpdateFromWails(context, `${operation}.appContext[${index}]`);
		});
	}

	projectConversationMessageEnums(value, operation);
	return fromWails<ConversationMessage>(value);
}

function sessionConversationProjectionFromWails(value: unknown, operation: string): ConversationProjection {
	const projection = value as Record<string, unknown>;

	if (Array.isArray(projection.messages)) {
		projection.messages.forEach((message, index) => {
			sessionConversationMessageFromWails(message, `${operation}.messages[${index}]`);
		});
	}

	return fromWails<ConversationProjection>(value);
}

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

function deleteNullField(rec: Record<string, unknown>, key: string): void {
	if (rec[key] === null) {
		delete rec[key];
	}
}

function projectOptionalRuntimeIdentity(parent: Record<string, unknown>, key: string, operation: string): void {
	if (parent[key] === null) {
		delete parent[key];
	}
	if (parent[key] !== undefined) {
		requireRuntimeIdentity(parent[key], `${operation}.${key}`);
	}
}

function normalizeOptionalRecordArray(parent: Record<string, unknown>, key: string, operation: string): void {
	const value = parent[key];

	if (value === null) {
		delete parent[key];
		return;
	}
	if (value === undefined) {
		return;
	}
	if (!Array.isArray(value)) {
		throw new TypeError(`${operation}.${key} is not an array.`);
	}

	value.forEach((item, index) => {
		requireRuntimeRecord(item, `${operation}.${key}[${index}]`);
	});
}

function normalizeRecordedOperationFacts(value: unknown, operation: string): void {
	const facts = requireRuntimeRecord(value, operation);
	requireRuntimeIdentity(facts.operationID, `${operation}.operationID`);

	if (typeof facts.automatic !== 'boolean') {
		throw new TypeError(`${operation}.automatic is not boolean.`);
	}
	if (typeof facts.usable !== 'boolean') {
		throw new TypeError(`${operation}.usable is not boolean.`);
	}

	deleteNullField(facts, 'error');
	deleteNullField(facts, 'runtimeModel');
	deleteNullField(facts, 'usage');
	normalizeOptionalRecordArray(facts, 'effectiveSkills', operation);
	normalizeOptionalRecordArray(facts, 'activeSkills', operation);
	normalizeOptionalRecordArray(facts, 'toolChoices', operation);

	if (facts.error !== undefined) {
		const error = requireRuntimeRecord(facts.error, `${operation}.error`);
		if (typeof error.code !== 'string' || typeof error.message !== 'string') {
			throw new TypeError(`${operation}.error is invalid.`);
		}
	}

	if (facts.runtimeModel !== undefined) {
		const runtimeModel = requireRuntimeRecord(facts.runtimeModel, `${operation}.runtimeModel`);
		for (const key of ['providerName', 'modelName']) {
			if (runtimeModel[key] !== undefined && typeof runtimeModel[key] !== 'string') {
				throw new TypeError(`${operation}.runtimeModel.${key} is not text.`);
			}
		}
	}

	if (facts.usage !== undefined) {
		const usage = requireRuntimeRecord(facts.usage, `${operation}.usage`);
		for (const key of [
			'inputTokensTotal',
			'inputTokensCached',
			'inputTokensUncached',
			'outputTokens',
			'reasoningTokens',
		]) {
			if (typeof usage[key] !== 'number' || !Number.isFinite(usage[key])) {
				throw new TypeError(`${operation}.usage.${key} is not a finite number.`);
			}
		}
	}

	const resolution = requireRuntimeRecord(facts.resolution, `${operation}.resolution`);
	if (typeof resolution.version !== 'number' || !Number.isSafeInteger(resolution.version)) {
		throw new TypeError(`${operation}.resolution.version is not a valid version.`);
	}

	if (Array.isArray(facts.toolChoices)) {
		facts.toolChoices.forEach((val, index) => {
			const choice = requireRuntimeRecord(val, `${operation}.toolChoices[${index}]`);
			if (typeof choice.name !== 'string') {
				throw new TypeError(`${operation}.toolChoices[${index}].name is not text.`);
			}
			for (const key of ['required', 'providerManaged', 'automatic']) {
				if (typeof choice[key] !== 'boolean') {
					throw new TypeError(`${operation}.toolChoices[${index}].${key} is not boolean.`);
				}
			}
		});
	}
}

function projectConversationBoundary(value: unknown, operation: string): void {
	const boundary = requireRuntimeRecord(value, operation);
	requireRuntimeCursor(boundary.revision, `${operation}.revision`);
	requireRuntimeCursor(boundary.epoch, `${operation}.epoch`);

	if (boundary.messageID === null) {
		delete boundary.messageID;
	}
	if (boundary.messageID !== undefined) {
		requireRuntimeIdentity(boundary.messageID, `${operation}.messageID`);
	}
}

function projectRuntimeMessageOrigin(value: unknown, operation: string): void {
	const origin = requireRuntimeRecord(value, operation);
	requireRuntimeIdentity(origin.messageID, `${operation}.messageID`);
	requireRuntimeIdentity(origin.executionID, `${operation}.executionID`);

	if (origin.workItemID === null) {
		delete origin.workItemID;
	}
	if (origin.workItemID !== undefined) {
		requireRuntimeIdentity(origin.workItemID, `${operation}.workItemID`);
	}
	if (origin.responseID === null) {
		delete origin.responseID;
	}
	if (origin.responseID !== undefined) {
		requireRuntimeIdentity(origin.responseID, `${operation}.responseID`);
	}
}

function projectRuntimeUserInput(value: unknown, operation: string): void {
	const input = requireRuntimeRecord(value, operation);

	each(input.appContext, (context, index) => {
		appContextUpdateFromWails(context, `${operation}.appContext[${index}]`);
	});
	projectSessionRuntimeUserInputEnums(input, operation);
}

function projectPendingUserInput(value: unknown, operation: string): void {
	const pending = requireRuntimeRecord(value, operation);
	projectRuntimeUserInput(pending.input, `${operation}.input`);
}

function normalizeRuntimeRecords(parent: Record<string, unknown>, key: string, operation: string): void {
	const values = compactNullableRecords(parent[key]);
	if (values === undefined) {
		throw new Error(`${operation}.${key} is not a runtime object array.`);
	}
	parent[key] = values;
}

function projectWorkflowAttachmentInputs(parent: Record<string, unknown>, key: string, operation: string): void {
	const groups = compactNullableRecords(parent[key]);
	if (groups === undefined) {
		throw new Error(`${operation}.${key} is not a workflow attachment array.`);
	}

	parent[key] = groups;

	for (const [index, group] of groups.entries()) {
		const handles = compactNullableRecords(group.attachments);
		if (handles === undefined) {
			throw new Error(`${operation}.${key}[${index}].attachments is not an attachment-handle array.`);
		}

		group.attachments = handles;
		projectSessionRuntimeUserInputEnums(group, `${operation}.${key}[${index}]`);
	}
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

export function workflowSessionCatalogOptionsFromWails(value: unknown, operation: string): WorkflowCatalogOption[] {
	projectWorkflowCatalogOptionsEnums(value, operation);
	return fromWails<WorkflowCatalogOption[]>(value);
}

export function workflowSessionEntryDescriptionFromWails(value: unknown, operation: string): WorkflowEntryDescription {
	projectWorkflowEntryInputSchema(value, operation);
	projectWorkflowEntryDescriptionEnums(value, operation);
	return fromWails<WorkflowEntryDescription>(value);
}

export function workflowResponseOperationFactsFromWails(
	value: unknown,
	operation: string
): WorkflowResponseOperationFacts {
	const result = requireRuntimeRecord(value, operation);
	requireRuntimeIdentity(result.sessionID, `${operation}.sessionID`);
	requireRuntimeIdentity(result.executionID, `${operation}.executionID`);
	requireRuntimeIdentity(result.workItemID, `${operation}.workItemID`);
	normalizeRecordedOperationFacts(result.operation, `${operation}.operation`);
	projectWorkflowResponseOperationFactsEnums(result, operation);

	return fromWails<WorkflowResponseOperationFacts>(result);
}

function normalizeRuntimeResponse(value: unknown): void {
	if (!isWailsRecord(value)) {
		throw new Error('The runtime response is not an object.');
	}

	for (const key of ['toolCalls', 'waits'] as const) {
		normalizeRuntimeRecords(value, key, 'RuntimeResponse');
	}

	if (value.automation === null) {
		delete value.automation;
	} else if (value.automation !== undefined) {
		const automation = requireRuntimeRecord(value.automation, 'RuntimeResponse.automation');

		for (const key of [
			'automaticToolsHeld',
			'canHoldAutomaticTools',
			'canResumeAutomaticTools',
			'automaticFollowUpHeld',
			'canHoldAutomaticFollowUp',
			'canResumeAutomaticFollowUp',
		] as const) {
			if (typeof automation[key] !== 'boolean') {
				throw new TypeError(`RuntimeResponse.automation.${key} is not boolean.`);
			}
		}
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
	projectOptionalRuntimeIdentity(value, 'replacementMessageID', 'RuntimeExecution');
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

	for (const key of [
		'timeline',
		'executions',
		'responses',
		'apps',
		'actions',
		'messageOrigins',
		'messageUsages',
	] as const) {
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

function workflowSessionRuntimeSnapshotFromWails(value: unknown, operation: string): UnifiedSessionSnapshot {
	const snapshot = requireRuntimeRecord(value, operation);
	requireRuntimeIdentity(snapshot.sessionID, `${operation}.sessionID`);
	requireRuntimeIdentity(snapshot.eventStreamID, `${operation}.eventStreamID`);
	requireRuntimeCursor(snapshot.eventSequence, `${operation}.eventSequence`);
	projectConversationBoundary(snapshot.conversationBoundary, `${operation}.conversationBoundary`);

	if (snapshot.pendingInput === null) {
		delete snapshot.pendingInput;
	} else if (snapshot.pendingInput !== undefined) {
		projectPendingUserInput(snapshot.pendingInput, `${operation}.pendingInput`);
	}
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
	each(presentation.messageOrigins, (origin, index) => {
		projectRuntimeMessageOrigin(origin, `${operation}.presentation.messageOrigins[${index}]`);
	});
	projectSessionRuntimeSnapshotEnums(snapshot, operation);
	return fromWails<UnifiedSessionSnapshot>(value);
}

export function workflowUnifiedSessionReadResultFromWails(value: unknown, operation: string): UnifiedSessionReadResult {
	const result = requireRuntimeRecord(value, operation);
	result.state = enumFromWails(result.state, UnifiedSessionReadState, `${operation}.state`);

	if (result.snapshot !== null && result.snapshot !== undefined) {
		result.snapshot = workflowSessionRuntimeSnapshotFromWails(result.snapshot, `${operation}.snapshot`);
	}
	if (result.state === UnifiedSessionReadState.Available && !result.snapshot) {
		throw new Error(`${operation} returned Available without a runtime snapshot.`);
	}

	return fromWails<UnifiedSessionReadResult>(value);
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
	projectConversationBoundary(state.conversationBoundary, `${operation}.session.conversationBoundary`);
	event.kind = enumFromWails(event.kind, SessionRuntimeEventKind, `${operation}.kind`);
	projectSessionRuntimeEventStateEnums(event.session, `${operation}.session`);
	projectOptionalRuntimeIdentity(event, 'replacementMessageID', operation);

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
	if (event.messageOrigin !== null && event.messageOrigin !== undefined) {
		projectRuntimeMessageOrigin(event.messageOrigin, `${operation}.messageOrigin`);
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

	if (event.kind === SessionRuntimeEventKind.ConversationReplaced) {
		requireRuntimeIdentity(event.replacementMessageID, `${operation}.replacementMessageID`);
		if (event.message === null || event.message === undefined) {
			throw new Error(`${operation}.message is required for a conversation replacement.`);
		}
	}

	return fromWails<SessionRuntimeEvent>(value);
}

export function workflowRuntimeEventReplayResultFromWails(value: unknown, operation: string): RuntimeEventReplayResult {
	const result = requireRuntimeRecord(value, operation);
	requireRuntimeIdentity(result.sessionID, `${operation}.sessionID`);
	requireRuntimeIdentity(result.eventStreamID, `${operation}.eventStreamID`);
	requireRuntimeCursor(result.afterEventSequence, `${operation}.afterEventSequence`);
	requireRuntimeCursor(result.latestEventSequence, `${operation}.latestEventSequence`);

	if (typeof result.available !== 'boolean') {
		throw new TypeError(`${operation}.available is not boolean.`);
	}
	if ((result.latestEventSequence as number) < (result.afterEventSequence as number)) {
		throw new Error(`${operation}.latestEventSequence precedes its requested cursor.`);
	}

	let events: unknown[] = [];
	if (result.events === null) {
		delete result.events;
	} else if (result.events !== undefined) {
		if (!Array.isArray(result.events)) {
			throw new TypeError(`${operation}.events is not an array.`);
		}
		events = result.events;
	}

	if (!result.available) {
		if (events.length > 0) {
			throw new Error(`${operation} returned replay events when replay is unavailable.`);
		}
		return fromWails<RuntimeEventReplayResult>(result);
	}

	let expectedSequence = (result.afterEventSequence as number) + 1;
	const projected = events.map((event, index) => {
		const next = workflowSessionRuntimeEventFromWails(event, `${operation}.events[${index}]`);
		if (next.sessionID !== result.sessionID || next.eventStreamID !== result.eventStreamID) {
			throw new Error(`${operation}.events[${index}] belongs to another Session or event stream.`);
		}
		if (next.eventSequence !== expectedSequence) {
			throw new Error(`${operation}.events is not contiguous at event sequence ${next.eventSequence}.`);
		}
		expectedSequence += 1;
		return next;
	});

	if (expectedSequence - 1 !== result.latestEventSequence) {
		throw new Error(`${operation}.events does not reach latestEventSequence.`);
	}

	result.events = projected;
	return fromWails<RuntimeEventReplayResult>(result);
}

export function workflowWorkflowMessageEditDraftFromWails(value: unknown, operation: string): WorkflowMessageEditDraft {
	const draft = record(value);
	projectRuntimeUserInput(draft.message, `${operation}.message`);
	projectSessionConfigurationEnums(draft.configuration, `${operation}.configuration`);
	projectWorkflowAttachmentInputs(draft, 'workflowAttachments', operation);

	if (Array.isArray(draft.destinationOverrides)) {
		projectWorkflowDestinationOverridesEnums(draft.destinationOverrides, `${operation}.destinationOverrides`);
	}

	return fromWails<WorkflowMessageEditDraft>(value);
}

export function workflowSessionExecutionReuseDraftFromWails(
	value: unknown,
	operation: string
): WorkflowExecutionReuseDraft {
	const draft = requireRuntimeRecord(value, operation);
	requireRuntimeIdentity(draft.sessionID, `${operation}.sessionID`);
	requireRuntimeIdentity(draft.executionID, `${operation}.executionID`);
	requireRuntimeCursor(draft.sourceExecutionRevision, `${operation}.sourceExecutionRevision`);

	if (typeof draft.available !== 'boolean') {
		throw new TypeError(`${operation}.available is not boolean.`);
	}
	if (!Object.hasOwn(draft, 'businessInput')) {
		throw new Error(`${operation}.businessInput is missing.`);
	}

	if (draft.sharedMessage !== null && draft.sharedMessage !== undefined) {
		projectRuntimeUserInput(draft.sharedMessage, `${operation}.sharedMessage`);
	}
	projectWorkflowAttachmentInputs(draft, 'workflowAttachments', operation);
	projectSessionConfigurationEnums(draft.configuration, `${operation}.configuration`);

	if (Array.isArray(draft.destinationOverrides)) {
		projectWorkflowDestinationOverridesEnums(draft.destinationOverrides, `${operation}.destinationOverrides`);
	}
	projectWorkflowExecutionReuseDraftEnums(draft, operation);
	return fromWails<WorkflowExecutionReuseDraft>(draft);
}

export function workflowSessionLifecycleReadResultFromWails(
	value: unknown,
	operation: string
): SessionLifecycleReadResult {
	const result = requireRuntimeRecord(value, operation);
	requireRuntimeIdentity(result.sessionID, `${operation}.sessionID`);
	requireRuntimeCursor(result.eventSequence, `${operation}.eventSequence`);
	if (result.eventStreamID === null) {
		delete result.eventStreamID;
	}
	if (result.eventStreamID !== undefined) {
		requireRuntimeIdentity(result.eventStreamID, `${operation}.eventStreamID`);
	}
	projectSessionLifecycleReadResultEnums(result, operation);
	return fromWails<SessionLifecycleReadResult>(result);
}

export function workflowSessionCommandOutcomeReadResultFromWails(
	value: unknown,
	operation: string
): SessionCommandOutcomeReadResult {
	const result = requireRuntimeRecord(value, operation);
	requireRuntimeIdentity(result.sessionID, `${operation}.sessionID`);
	requireRuntimeIdentity(result.commandID, `${operation}.commandID`);
	if (typeof result.found !== 'boolean') {
		throw new TypeError(`${operation}.found is not boolean.`);
	}
	projectSessionCommandOutcomeReadResultEnums(result, operation);
	return fromWails<SessionCommandOutcomeReadResult>(result);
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
