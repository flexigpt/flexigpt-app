import type { SessionStoreConversationProjection } from '@/spec/session_store';
import type {
	WorkflowSessionActivity,
	WorkflowSessionArtifactSelection,
	WorkflowSessionAttempt,
	WorkflowSessionCommandReceipt,
	WorkflowSessionDirectToolResponse,
	WorkflowSessionExecution,
	WorkflowSessionExecutionListItem,
	WorkflowSessionExecutionOutcome,
	WorkflowSessionProgramFrame,
	WorkflowSessionRuntimeEvent,
	WorkflowSessionSanitizedError,
	WorkflowSessionSemanticExport,
	WorkflowSessionSessionListItem,
	WorkflowSessionSessionPage,
	WorkflowSessionTriggerOccurrence,
	WorkflowSessionTriggerRegistration,
	WorkflowSessionUnifiedSessionSnapshot,
	WorkflowSessionUnifiedTurnSnapshot,
	WorkflowSessionWait,
	WorkflowSessionWaitRequest,
	WorkflowSessionWorkflowCommandRecord,
	WorkflowSessionWorkflowProjection,
	WorkflowSessionWorkflowSelectionRequest,
	WorkflowSessionWorkflowSession,
	WorkflowSessionWorkflowState,
	WorkflowSessionWorkflowStepOutcomeProjection,
} from '@/spec/workflowsession';
import type {
	WorkflowSessionCatalogOption,
	WorkflowSessionEntryDescription,
	WorkflowSessionPreparationSummary,
} from '@/spec/workflowsession_catalog';
import { SessionToolResultKind } from '@/spec/session_base';
import {
	WorkflowSessionActionKind,
	WorkflowSessionActivityKind,
	WorkflowSessionActivityVisibility,
	WorkflowSessionAttemptState,
	WorkflowSessionChildFrameLifetime,
	WorkflowSessionCompensationErrorPolicy,
	WorkflowSessionCompensationState,
	WorkflowSessionEffectKind,
	WorkflowSessionEffectState,
	WorkflowSessionErrorCategory,
	WorkflowSessionExecutionChildLifetime,
	WorkflowSessionExecutionOutcomeKind,
	WorkflowSessionExecutionState,
	WorkflowSessionFramePortDeliveryMode,
	WorkflowSessionProgramFrameState,
	WorkflowSessionResourceWaitReason,
	WorkflowSessionRuntimeEventKind,
	WorkflowSessionRuntimeEventOwner,
	WorkflowSessionTriggerOccurrenceState,
	WorkflowSessionTriggerRegistrationState,
	WorkflowSessionWaitKind,
	WorkflowSessionWaitResolution,
	WorkflowSessionWaitStatus,
	WorkflowSessionWorkflowActivityPhase,
	WorkflowSessionWorkflowPortAccess,
	WorkflowSessionWorkflowPortDirection,
	WorkflowSessionWorkflowStepOutcomeStatus,
	WorkflowSessionWorkflowTriggerKind,
	WorkflowSessionWorkItemState,
	WorkflowSessionWorkItemType,
} from '@/spec/workflowsession';
import {
	WorkflowSessionAttachmentDestinationKind,
	WorkflowSessionParticipantKind,
	WorkflowSessionPreparationSeverity,
	WorkflowSessionWorkflowAvailability,
} from '@/spec/workflowsession_catalog';

import {
	sessionCommandReceiptFromWails,
	sessionConversationProjectionFromWails,
	sessionFromWails,
	sessionSnapshotFromWails,
	sessionTurnSnapshotFromWails,
} from '@/apis/wailsapi/session_projection';
import {
	enumFromWails,
	optionalWailsString,
	requiredObject,
	requireWailsBoolean,
	requireWailsFiniteNumber,
	requireWailsString,
	stringArrayFromWails,
	wailsArrayOrEmpty,
	wailsObjectArrayOrEmpty,
} from '@/apis/wailsapi/transport';

function optionalObject(value: unknown, field: string): Record<string, unknown> | undefined {
	if (value === null || value === undefined) {
		return undefined;
	}

	return requiredObject<Record<string, unknown>>(value, field);
}

function optionalEnum<T extends string>(
	value: unknown,
	values: Readonly<Record<string, T>>,
	field: string
): T | undefined {
	if (value === null || value === undefined) {
		return undefined;
	}

	return enumFromWails(value, values, field);
}

function optionalArray<T extends object>(
	value: unknown,
	field: string,
	project: (item: unknown, itemField: string) => T
): T[] | undefined {
	if (value === null || value === undefined) {
		return undefined;
	}

	return wailsObjectArrayOrEmpty(value, field).map((item, index) => project(item, `${field}[${index}]`));
}

function sanitizedErrorFromWails(value: unknown, operation: string): WorkflowSessionSanitizedError {
	const error = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...error,
		code: requireWailsString(error.code, `${operation}.code`),
		message: requireWailsString(error.message, `${operation}.message`),
		category: optionalEnum(error.category, WorkflowSessionErrorCategory, `${operation}.category`),
		effectState: optionalEnum(error.effectState, WorkflowSessionEffectState, `${operation}.effectState`),
		causes: optionalArray(error.causes, `${operation}.causes`, sanitizedErrorFromWails),
	} as WorkflowSessionSanitizedError;
}

function commandRejectionFromWails(
	value: unknown,
	operation: string
): NonNullable<WorkflowSessionCommandReceipt['rejection']> {
	const rejection = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...rejection,
		code: requireWailsString(rejection.code, `${operation}.code`),
		message: requireWailsString(rejection.message, `${operation}.message`),
	} as NonNullable<WorkflowSessionCommandReceipt['rejection']>;
}

function effectContractFromWails(value: unknown, operation: string): Record<string, unknown> {
	const effect = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...effect,
		kind: enumFromWails(effect.kind, WorkflowSessionEffectKind, `${operation}.kind`),
	};
}

function portPlanFromWails(value: unknown, operation: string): Record<string, unknown> {
	const plan = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...plan,
		direction: enumFromWails(plan.direction, WorkflowSessionWorkflowPortDirection, `${operation}.direction`),
		access: enumFromWails(plan.access, WorkflowSessionWorkflowPortAccess, `${operation}.access`),
	};
}

function waitRequestFromWails(value: unknown, operation: string): WorkflowSessionWaitRequest {
	const request = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...request,
		kind: enumFromWails(request.kind, WorkflowSessionWaitKind, `${operation}.kind`),
		allowedResolutions: wailsArrayOrEmpty(request.allowedResolutions, `${operation}.allowedResolutions`).map(
			(resolution, index) =>
				enumFromWails(resolution, WorkflowSessionWaitResolution, `${operation}.allowedResolutions[${index}]`)
		),
	} as WorkflowSessionWaitRequest;
}

function waitFromWails(value: unknown, operation: string): WorkflowSessionWait {
	const wait = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...wait,
		status: enumFromWails(wait.status, WorkflowSessionWaitStatus, `${operation}.status`),
		request: waitRequestFromWails(wait.request, `${operation}.request`),
		resolution: optionalEnum(wait.resolution, WorkflowSessionWaitResolution, `${operation}.resolution`),
		error:
			wait.error === null || wait.error === undefined
				? undefined
				: sanitizedErrorFromWails(wait.error, `${operation}.error`),
	} as WorkflowSessionWait;
}

function attemptFromWails(value: unknown, operation: string): WorkflowSessionAttempt {
	const attempt = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...attempt,
		state: enumFromWails(attempt.state, WorkflowSessionAttemptState, `${operation}.state`),
		effectState: optionalEnum(attempt.effectState, WorkflowSessionEffectState, `${operation}.effectState`),
		error:
			attempt.error === null || attempt.error === undefined
				? undefined
				: sanitizedErrorFromWails(attempt.error, `${operation}.error`),
	} as WorkflowSessionAttempt;
}

function workItemInputFromWails(value: unknown, operation: string): Record<string, unknown> {
	const input = requiredObject<Record<string, unknown>>(value, operation);
	const output: Record<string, unknown> = { ...input };

	const wait = optionalObject(input.wait, `${operation}.wait`);
	if (wait?.request !== undefined) {
		output.wait = {
			...wait,
			request: waitRequestFromWails(wait.request, `${operation}.wait.request`),
		};
	}

	return output;
}

function workItemOutputFromWails(value: unknown, operation: string): Record<string, unknown> {
	const output = requiredObject<Record<string, unknown>>(value, operation);
	const tool = optionalObject(output.tool, `${operation}.tool`);

	return {
		...output,
		...(tool
			? {
					tool: {
						...tool,
						kind: enumFromWails(tool.kind, SessionToolResultKind, `${operation}.tool.kind`),
					},
				}
			: {}),
	};
}

function workItemFromWails(value: unknown, operation: string): Record<string, unknown> {
	const item = requiredObject<Record<string, unknown>>(value, operation);
	const retry = optionalObject(item.retry, `${operation}.retry`);
	const retryMatch = retry ? optionalObject(retry.match, `${operation}.retry.match`) : undefined;
	const resourceWait = optionalObject(item.resourceWait, `${operation}.resourceWait`);

	return {
		...item,
		type: enumFromWails(item.type, WorkflowSessionWorkItemType, `${operation}.type`),
		state: enumFromWails(item.state, WorkflowSessionWorkItemState, `${operation}.state`),
		effect: effectContractFromWails(item.effect, `${operation}.effect`),
		effectState: optionalEnum(item.effectState, WorkflowSessionEffectState, `${operation}.effectState`),
		compensationPolicy: optionalEnum(
			item.compensationPolicy,
			WorkflowSessionCompensationErrorPolicy,
			`${operation}.compensationPolicy`
		),
		retry:
			retry === undefined
				? undefined
				: {
						...retry,
						...(retryMatch
							? {
									match: {
										...retryMatch,
										categories:
											retryMatch.categories === null || retryMatch.categories === undefined
												? undefined
												: wailsArrayOrEmpty(retryMatch.categories, `${operation}.retry.match.categories`).map(
														(category, index) =>
															enumFromWails(
																category,
																WorkflowSessionErrorCategory,
																`${operation}.retry.match.categories[${index}]`
															)
													),
										effectStates:
											retryMatch.effectStates === null || retryMatch.effectStates === undefined
												? undefined
												: wailsArrayOrEmpty(retryMatch.effectStates, `${operation}.retry.match.effectStates`).map(
														(state, index) =>
															enumFromWails(
																state,
																WorkflowSessionEffectState,
																`${operation}.retry.match.effectStates[${index}]`
															)
													),
									},
								}
							: {}),
					},
		resourceWait:
			resourceWait === undefined
				? undefined
				: {
						...resourceWait,
						reason: enumFromWails(
							resourceWait.reason,
							WorkflowSessionResourceWaitReason,
							`${operation}.resourceWait.reason`
						),
					},
		ports: optionalArray(item.ports, `${operation}.ports`, portPlanFromWails),
		input: workItemInputFromWails(item.input, `${operation}.input`),
		output:
			item.output === null || item.output === undefined
				? undefined
				: workItemOutputFromWails(item.output, `${operation}.output`),
		error:
			item.error === null || item.error === undefined
				? undefined
				: sanitizedErrorFromWails(item.error, `${operation}.error`),
	};
}

function programFrameFromWails(value: unknown, operation: string): WorkflowSessionProgramFrame {
	const frame = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...frame,
		lifetime: optionalEnum(frame.lifetime, WorkflowSessionChildFrameLifetime, `${operation}.lifetime`),
		status: enumFromWails(frame.status, WorkflowSessionProgramFrameState, `${operation}.status`),
		portDelivery: optionalEnum(frame.portDelivery, WorkflowSessionFramePortDeliveryMode, `${operation}.portDelivery`),
		ports: optionalArray(frame.ports, `${operation}.ports`, portPlanFromWails),
		error:
			frame.error === null || frame.error === undefined
				? undefined
				: sanitizedErrorFromWails(frame.error, `${operation}.error`),
	} as WorkflowSessionProgramFrame;
}

function executionOutcomeFromWails(value: unknown, operation: string): WorkflowSessionExecutionOutcome {
	const outcome = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...outcome,
		kind: enumFromWails(outcome.kind, WorkflowSessionExecutionOutcomeKind, `${operation}.kind`),
		error:
			outcome.error === null || outcome.error === undefined
				? undefined
				: sanitizedErrorFromWails(outcome.error, `${operation}.error`),
	} as WorkflowSessionExecutionOutcome;
}

function triggerOccurrenceFromWails(value: unknown, operation: string): WorkflowSessionTriggerOccurrence {
	const occurrence = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...occurrence,
		state: enumFromWails(occurrence.state, WorkflowSessionTriggerOccurrenceState, `${operation}.state`),
		error:
			occurrence.error === null || occurrence.error === undefined
				? undefined
				: sanitizedErrorFromWails(occurrence.error, `${operation}.error`),
	} as WorkflowSessionTriggerOccurrence;
}

function triggerRegistrationFromWails(value: unknown, operation: string): WorkflowSessionTriggerRegistration {
	const registration = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...registration,
		kind: enumFromWails(registration.kind, WorkflowSessionWorkflowTriggerKind, `${operation}.kind`),
		state: enumFromWails(registration.state, WorkflowSessionTriggerRegistrationState, `${operation}.state`),
		occurrences: optionalArray(registration.occurrences, `${operation}.occurrences`, triggerOccurrenceFromWails),
	} as WorkflowSessionTriggerRegistration;
}

function activityFromWails(value: unknown, operation: string): WorkflowSessionActivity {
	const activity = requiredObject<Record<string, unknown>>(value, operation);
	const action = optionalObject(activity.action, `${operation}.action`);
	const workflow = optionalObject(activity.workflow, `${operation}.workflow`);
	const wait = optionalObject(activity.wait, `${operation}.wait`);

	return {
		...activity,
		kind: enumFromWails(activity.kind, WorkflowSessionActivityKind, `${operation}.kind`),
		visibility: enumFromWails(activity.visibility, WorkflowSessionActivityVisibility, `${operation}.visibility`),
		action:
			action === undefined
				? undefined
				: {
						...action,
						actionKind: optionalEnum(action.actionKind, WorkflowSessionActionKind, `${operation}.action.actionKind`),
						error:
							action.error === null || action.error === undefined
								? undefined
								: sanitizedErrorFromWails(action.error, `${operation}.action.error`),
					},
		workflow:
			workflow === undefined
				? undefined
				: {
						...workflow,
						phase: enumFromWails(workflow.phase, WorkflowSessionWorkflowActivityPhase, `${operation}.workflow.phase`),
						error:
							workflow.error === null || workflow.error === undefined
								? undefined
								: sanitizedErrorFromWails(workflow.error, `${operation}.workflow.error`),
					},
		wait:
			wait === undefined
				? undefined
				: {
						...wait,
						status: enumFromWails(wait.status, WorkflowSessionWaitStatus, `${operation}.wait.status`),
						resolution: optionalEnum(wait.resolution, WorkflowSessionWaitResolution, `${operation}.wait.resolution`),
						error:
							wait.error === null || wait.error === undefined
								? undefined
								: sanitizedErrorFromWails(wait.error, `${operation}.wait.error`),
					},
	} as WorkflowSessionActivity;
}

function executionFromWails(value: unknown, operation: string): WorkflowSessionExecution {
	const execution = requiredObject<Record<string, unknown>>(value, operation);
	const effects =
		execution.effects === null || execution.effects === undefined
			? undefined
			: wailsObjectArrayOrEmpty(execution.effects, `${operation}.effects`).map((effect, index) => {
					const current = requiredObject<Record<string, unknown>>(effect, `${operation}.effects[${index}]`);

					return {
						...current,
						state: enumFromWails(
							current.state,
							WorkflowSessionCompensationState,
							`${operation}.effects[${index}].state`
						),
						compensationPolicy: enumFromWails(
							current.compensationPolicy,
							WorkflowSessionCompensationErrorPolicy,
							`${operation}.effects[${index}].compensationPolicy`
						),
						error:
							current.error === null || current.error === undefined
								? undefined
								: sanitizedErrorFromWails(current.error, `${operation}.effects[${index}].error`),
					};
				});

	return {
		...execution,
		state: enumFromWails(execution.state, WorkflowSessionExecutionState, `${operation}.state`),
		lifetime: optionalEnum(execution.lifetime, WorkflowSessionExecutionChildLifetime, `${operation}.lifetime`),
		programFrames: wailsObjectArrayOrEmpty(execution.programFrames, `${operation}.programFrames`).map((frame, index) =>
			programFrameFromWails(frame, `${operation}.programFrames[${index}]`)
		),
		workItems: wailsObjectArrayOrEmpty(execution.workItems, `${operation}.workItems`).map((item, index) =>
			workItemFromWails(item, `${operation}.workItems[${index}]`)
		),
		attempts: wailsObjectArrayOrEmpty(execution.attempts, `${operation}.attempts`).map((attempt, index) =>
			attemptFromWails(attempt, `${operation}.attempts[${index}]`)
		),
		effects,
		waits: wailsObjectArrayOrEmpty(execution.waits, `${operation}.waits`).map((wait, index) =>
			waitFromWails(wait, `${operation}.waits[${index}]`)
		),
		outcome:
			execution.outcome === null || execution.outcome === undefined
				? undefined
				: executionOutcomeFromWails(execution.outcome, `${operation}.outcome`),
	} as WorkflowSessionExecution;
}

export function workflowSessionExecutionFromWails(value: unknown, operation: string): WorkflowSessionExecution {
	return executionFromWails(value, operation);
}

function workflowStepOutcomesFromWails(
	value: unknown,
	operation: string
): WorkflowSessionWorkflowStepOutcomeProjection[] {
	return wailsObjectArrayOrEmpty(value, operation).map((rawProjection, index) => {
		const projection = requiredObject<Record<string, unknown>>(rawProjection, `${operation}[${index}]`);

		return {
			...projection,
			outcomes: wailsObjectArrayOrEmpty(projection.outcomes, `${operation}[${index}].outcomes`).map(
				(outcome, outcomeIndex) => {
					const current = requiredObject<Record<string, unknown>>(
						outcome,
						`${operation}[${index}].outcomes[${outcomeIndex}]`
					);

					return {
						...current,
						status: enumFromWails(
							current.status,
							WorkflowSessionWorkflowStepOutcomeStatus,
							`${operation}[${index}].outcomes[${outcomeIndex}].status`
						),
						effectState: optionalEnum(
							current.effectState,
							WorkflowSessionEffectState,
							`${operation}[${index}].outcomes[${outcomeIndex}].effectState`
						),
						error:
							current.error === null || current.error === undefined
								? undefined
								: sanitizedErrorFromWails(current.error, `${operation}[${index}].outcomes[${outcomeIndex}].error`),
					};
				}
			),
		} as WorkflowSessionWorkflowStepOutcomeProjection;
	});
}

export function workflowSessionWorkflowProjectionFromWails(
	value: unknown,
	operation: string
): WorkflowSessionWorkflowProjection {
	const projection = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...projection,
		schemaVersion: requireWailsString(projection.schemaVersion, `${operation}.schemaVersion`),
		sessionID: requireWailsString(projection.sessionID, `${operation}.sessionID`),
		sessionRevision: requireWailsFiniteNumber(projection.sessionRevision, `${operation}.sessionRevision`),
		activities: wailsObjectArrayOrEmpty(projection.activities, `${operation}.activities`).map((activity, index) =>
			activityFromWails(activity, `${operation}.activities[${index}]`)
		),
		executions: wailsObjectArrayOrEmpty(projection.executions, `${operation}.executions`).map((execution, index) =>
			executionFromWails(execution, `${operation}.executions[${index}]`)
		),
		stepOutcomes: workflowStepOutcomesFromWails(projection.stepOutcomes, `${operation}.stepOutcomes`),
	};
}

export function workflowSessionWorkflowSessionFromWails(
	value: unknown,
	operation: string
): WorkflowSessionWorkflowSession {
	const session = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...session,
		base: sessionFromWails(session.base, `${operation}.base`),
		workflowInitialized: requireWailsBoolean(session.workflowInitialized, `${operation}.workflowInitialized`),
		workflowRevision: requireWailsFiniteNumber(session.workflowRevision, `${operation}.workflowRevision`),
		workflowUpdatedAt: requireWailsString(session.workflowUpdatedAt, `${operation}.workflowUpdatedAt`),
		timeline: optionalArray(session.timeline, `${operation}.timeline`, activityFromWails),
		executions: optionalArray(session.executions, `${operation}.executions`, executionFromWails),
		triggers: optionalArray(session.triggers, `${operation}.triggers`, triggerRegistrationFromWails),
		workflowEventSequence: requireWailsFiniteNumber(
			session.workflowEventSequence,
			`${operation}.workflowEventSequence`
		),
		workflowCommands:
			session.workflowCommands === null || session.workflowCommands === undefined
				? undefined
				: wailsObjectArrayOrEmpty(session.workflowCommands, `${operation}.workflowCommands`).map((command, index) =>
						workflowSessionWorkflowCommandRecordFromWails(command, `${operation}.workflowCommands[${index}]`)
					),
	} as WorkflowSessionWorkflowSession;
}

function workflowSessionWorkflowStateFromWails(value: unknown, operation: string): WorkflowSessionWorkflowState {
	const state = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...state,
		workflowInitialized: requireWailsBoolean(state.workflowInitialized, `${operation}.workflowInitialized`),
		revision: requireWailsFiniteNumber(state.revision, `${operation}.revision`),
		activities: optionalArray(state.activities, `${operation}.activities`, activityFromWails),
		executions: optionalArray(state.executions, `${operation}.executions`, executionFromWails),
		triggers: optionalArray(state.triggers, `${operation}.triggers`, triggerRegistrationFromWails),
		eventSequence: requireWailsFiniteNumber(state.eventSequence, `${operation}.eventSequence`),
		commands:
			state.commands === null || state.commands === undefined
				? undefined
				: wailsObjectArrayOrEmpty(state.commands, `${operation}.commands`).map((command, index) =>
						workflowSessionWorkflowCommandRecordFromWails(command, `${operation}.commands[${index}]`)
					),
	} as WorkflowSessionWorkflowState;
}

export function workflowSessionUnifiedSessionSnapshotFromWails(
	value: unknown,
	operation: string
): WorkflowSessionUnifiedSessionSnapshot {
	const snapshot = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...snapshot,
		base: sessionSnapshotFromWails(snapshot.base, `${operation}.base`),
		workflow: workflowSessionWorkflowProjectionFromWails(snapshot.workflow, `${operation}.workflow`),
		ready: requireWailsBoolean(snapshot.ready, `${operation}.ready`),
		baseEventSequence: requireWailsFiniteNumber(snapshot.baseEventSequence, `${operation}.baseEventSequence`),
		workflowEventSequence: requireWailsFiniteNumber(
			snapshot.workflowEventSequence,
			`${operation}.workflowEventSequence`
		),
	} as WorkflowSessionUnifiedSessionSnapshot;
}

export function workflowSessionUnifiedTurnSnapshotFromWails(
	value: unknown,
	operation: string
): WorkflowSessionUnifiedTurnSnapshot {
	const snapshot = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...snapshot,
		base: sessionTurnSnapshotFromWails(snapshot.base, `${operation}.base`),
		workflow:
			snapshot.workflow === null || snapshot.workflow === undefined
				? undefined
				: wailsObjectArrayOrEmpty(snapshot.workflow, `${operation}.workflow`),
	} as WorkflowSessionUnifiedTurnSnapshot;
}

export function workflowSessionConversationProjectionFromWails(
	value: unknown,
	operation: string
): SessionStoreConversationProjection {
	return sessionConversationProjectionFromWails(value, operation);
}

export function workflowSessionSessionCommandReceiptFromWails(
	value: unknown,
	operation: string
): WorkflowSessionCommandReceipt {
	const receipt = requiredObject<Record<string, unknown>>(value, operation);

	return {
		commandID: requireWailsString(receipt.commandID, `${operation}.commandID`),
		accepted: requireWailsBoolean(receipt.accepted, `${operation}.accepted`),
		duplicate:
			receipt.duplicate === null || receipt.duplicate === undefined
				? undefined
				: requireWailsBoolean(receipt.duplicate, `${operation}.duplicate`),
		committed:
			receipt.committed === null || receipt.committed === undefined
				? undefined
				: requireWailsBoolean(receipt.committed, `${operation}.committed`),
		pending:
			receipt.pending === null || receipt.pending === undefined
				? undefined
				: requireWailsBoolean(receipt.pending, `${operation}.pending`),
		sessionID: optionalWailsString(receipt.sessionID, `${operation}.sessionID`),
		turnID: optionalWailsString(receipt.turnID, `${operation}.turnID`),
		turnRevision:
			receipt.turnRevision === null || receipt.turnRevision === undefined
				? undefined
				: requireWailsFiniteNumber(receipt.turnRevision, `${operation}.turnRevision`),
		baseRevision:
			receipt.baseRevision === null || receipt.baseRevision === undefined
				? undefined
				: requireWailsFiniteNumber(receipt.baseRevision, `${operation}.baseRevision`),
		workflowRevision:
			receipt.workflowRevision === null || receipt.workflowRevision === undefined
				? undefined
				: requireWailsFiniteNumber(receipt.workflowRevision, `${operation}.workflowRevision`),
		executionID: optionalWailsString(receipt.executionID, `${operation}.executionID`),
		executionRevision:
			receipt.executionRevision === null || receipt.executionRevision === undefined
				? undefined
				: requireWailsFiniteNumber(receipt.executionRevision, `${operation}.executionRevision`),
		rejection:
			receipt.rejection === null || receipt.rejection === undefined
				? undefined
				: commandRejectionFromWails(receipt.rejection, `${operation}.rejection`),
		operationIDs: stringArrayFromWails(receipt.operationIDs, `${operation}.operationIDs`),
		toolCallIDs: stringArrayFromWails(receipt.toolCallIDs, `${operation}.toolCallIDs`),
		alreadyActiveToolCallIDs: stringArrayFromWails(
			receipt.alreadyActiveToolCallIDs,
			`${operation}.alreadyActiveToolCallIDs`
		),
		workflowEventSequence:
			receipt.workflowEventSequence === null || receipt.workflowEventSequence === undefined
				? undefined
				: requireWailsFiniteNumber(receipt.workflowEventSequence, `${operation}.workflowEventSequence`),
		messageIDs: stringArrayFromWails(receipt.messageIDs, `${operation}.messageIDs`),
		message: optionalWailsString(receipt.message, `${operation}.message`),
	};
}

export function workflowSessionWorkflowCommandReceiptFromWails(
	value: unknown,
	operation: string
): WorkflowSessionCommandReceipt {
	const receipt = requiredObject<Record<string, unknown>>(value, operation);

	return {
		commandID: requireWailsString(receipt.commandID, `${operation}.commandID`),
		accepted: requireWailsBoolean(receipt.accepted, `${operation}.accepted`),
		duplicate:
			receipt.duplicate === null || receipt.duplicate === undefined
				? undefined
				: requireWailsBoolean(receipt.duplicate, `${operation}.duplicate`),
		committed:
			receipt.committed === null || receipt.committed === undefined
				? undefined
				: requireWailsBoolean(receipt.committed, `${operation}.committed`),
		pending:
			receipt.pending === null || receipt.pending === undefined
				? undefined
				: requireWailsBoolean(receipt.pending, `${operation}.pending`),
		sessionID: optionalWailsString(receipt.sessionID, `${operation}.sessionID`),
		turnID: optionalWailsString(receipt.turnID, `${operation}.turnID`),
		turnRevision:
			receipt.turnRevision === null || receipt.turnRevision === undefined
				? undefined
				: requireWailsFiniteNumber(receipt.turnRevision, `${operation}.turnRevision`),
		baseRevision:
			receipt.baseRevision === null || receipt.baseRevision === undefined
				? undefined
				: requireWailsFiniteNumber(receipt.baseRevision, `${operation}.baseRevision`),
		sessionRevision:
			receipt.sessionRevision === null || receipt.sessionRevision === undefined
				? undefined
				: requireWailsFiniteNumber(receipt.sessionRevision, `${operation}.sessionRevision`),
		executionID: optionalWailsString(receipt.executionID, `${operation}.executionID`),
		executionRevision:
			receipt.executionRevision === null || receipt.executionRevision === undefined
				? undefined
				: requireWailsFiniteNumber(receipt.executionRevision, `${operation}.executionRevision`),
		rejection:
			receipt.rejection === null || receipt.rejection === undefined
				? undefined
				: commandRejectionFromWails(receipt.rejection, `${operation}.rejection`),
		operationIDs: stringArrayFromWails(receipt.operationIDs, `${operation}.operationIDs`),
		toolCallIDs: stringArrayFromWails(receipt.toolCallIDs, `${operation}.toolCallIDs`),
		alreadyActiveToolCallIDs: stringArrayFromWails(
			receipt.alreadyActiveToolCallIDs,
			`${operation}.alreadyActiveToolCallIDs`
		),
		activityIDs: stringArrayFromWails(receipt.activityIDs, `${operation}.activityIDs`),
		workflowEventSequence:
			receipt.workflowEventSequence === null || receipt.workflowEventSequence === undefined
				? undefined
				: requireWailsFiniteNumber(receipt.workflowEventSequence, `${operation}.workflowEventSequence`),
		workItemIDs: stringArrayFromWails(receipt.workItemIDs, `${operation}.workItemIDs`),
		messageIDs: stringArrayFromWails(receipt.messageIDs, `${operation}.messageIDs`),
		waitIDs: stringArrayFromWails(receipt.waitIDs, `${operation}.waitIDs`),
		appInstanceIDs: stringArrayFromWails(receipt.appInstanceIDs, `${operation}.appInstanceIDs`),
		message: optionalWailsString(receipt.message, `${operation}.message`),
	};
}

export function workflowSessionBaseCommandReceiptFromWails(
	value: unknown,
	operation = 'Workflow Session Base command'
): WorkflowSessionCommandReceipt {
	const receipt = sessionCommandReceiptFromWails(value, operation);

	return {
		commandID: receipt.commandID,
		accepted: receipt.accepted,
		duplicate: receipt.duplicate,
		sessionID: receipt.sessionID,
		baseRevision: receipt.sessionRevision,
		sessionRevision: receipt.sessionRevision,
		turnRevision: receipt.turnRevision,
		messageIDs: receipt.messageIDs,
		operationIDs: receipt.operationIDs,
		toolCallIDs: receipt.toolCallIDs,
		waitIDs: receipt.waitIDs,
		alreadyActiveToolCallIDs: receipt.alreadyActiveToolCallIDs,
		starterText: receipt.starterText,
		message: receipt.message,
		rejection: undefined,
		preparationFailure: receipt.preparationFailure,
	};
}

function workflowSessionWorkflowCommandRecordFromWails(
	value: unknown,
	operation: string
): WorkflowSessionWorkflowCommandRecord {
	const record = requiredObject<Record<string, unknown>>(value, operation);

	return {
		id: requireWailsString(record.id, `${operation}.id`),
		fingerprint: requireWailsString(record.fingerprint, `${operation}.fingerprint`),
		receipt: workflowSessionWorkflowCommandReceiptFromWails(record.receipt, `${operation}.receipt`),
		recordedAt: requireWailsString(record.recordedAt, `${operation}.recordedAt`),
	};
}

export function workflowSessionSessionPageFromWails(value: unknown, operation: string): WorkflowSessionSessionPage {
	const page = requiredObject<Record<string, unknown>>(value, operation);

	return {
		items: wailsObjectArrayOrEmpty(page.items, `${operation}.items`).map(
			(rawItem, index): WorkflowSessionSessionListItem => {
				const item = requiredObject<Record<string, unknown>>(rawItem, `${operation}.items[${index}]`);

				return {
					...item,
					id: requireWailsString(item.id, `${operation}.items[${index}].id`),
					revision: requireWailsFiniteNumber(item.revision, `${operation}.items[${index}].revision`),
					workflowRevision:
						item.workflowRevision === null || item.workflowRevision === undefined
							? undefined
							: requireWailsFiniteNumber(item.workflowRevision, `${operation}.items[${index}].workflowRevision`),
					title: optionalWailsString(item.title, `${operation}.items[${index}].title`),
					createdAt: requireWailsString(item.createdAt, `${operation}.items[${index}].createdAt`),
					updatedAt: requireWailsString(item.updatedAt, `${operation}.items[${index}].updatedAt`),
					workflowUpdatedAt: requireWailsString(
						item.workflowUpdatedAt,
						`${operation}.items[${index}].workflowUpdatedAt`
					),
					executionCount: requireWailsFiniteNumber(item.executionCount, `${operation}.items[${index}].executionCount`),
					activeExecutionIDs: stringArrayFromWails(
						item.activeExecutionIDs,
						`${operation}.items[${index}].activeExecutionIDs`
					),
					turnCount:
						item.turnCount === null || item.turnCount === undefined
							? undefined
							: requireWailsFiniteNumber(item.turnCount, `${operation}.items[${index}].turnCount`),
					activeTurnIDs: stringArrayFromWails(item.activeTurnIDs, `${operation}.items[${index}].activeTurnIDs`),
				};
			}
		),
		nextPageToken: optionalWailsString(page.nextPageToken, `${operation}.nextPageToken`) || undefined,
	};
}

export function workflowSessionExecutionListFromWails(
	value: unknown,
	operation: string
): WorkflowSessionExecutionListItem[] {
	return wailsObjectArrayOrEmpty(value, operation).map((rawItem, index) => {
		const item = requiredObject<Record<string, unknown>>(rawItem, `${operation}[${index}]`);

		return {
			...item,
			id: requireWailsString(item.id, `${operation}[${index}].id`),
			revision: requireWailsFiniteNumber(item.revision, `${operation}[${index}].revision`),
			state: enumFromWails(item.state, WorkflowSessionExecutionState, `${operation}[${index}].state`),
			outcome:
				item.outcome === null || item.outcome === undefined
					? undefined
					: executionOutcomeFromWails(item.outcome, `${operation}[${index}].outcome`),
			waitCount: requireWailsFiniteNumber(item.waitCount, `${operation}[${index}].waitCount`),
		} as WorkflowSessionExecutionListItem;
	});
}

export function workflowSessionSemanticSessionExportFromWails(
	value: unknown,
	operation: string
): WorkflowSessionSemanticExport {
	const exported = requiredObject<Record<string, unknown>>(value, operation);

	return {
		base: sessionFromWails(exported.base, `${operation}.base`),
		workflow:
			exported.workflow === null || exported.workflow === undefined
				? undefined
				: workflowSessionWorkflowStateFromWails(exported.workflow, `${operation}.workflow`),
	};
}

function artifactSelectionFromWails(value: unknown, operation: string): WorkflowSessionArtifactSelection {
	const artifact = requiredObject<Record<string, unknown>>(value, operation);

	return {
		rootID: requireWailsString(artifact.rootID, `${operation}.rootID`),
		artifactID: requireWailsString(artifact.artifactID, `${operation}.artifactID`),
		expectedRevision:
			artifact.expectedRevision === null || artifact.expectedRevision === undefined
				? undefined
				: requireWailsFiniteNumber(artifact.expectedRevision, `${operation}.expectedRevision`),
		expectedDigest: optionalWailsString(artifact.expectedDigest, `${operation}.expectedDigest`),
	};
}

function workflowSelectionRequestFromWails(value: unknown, operation: string): WorkflowSessionWorkflowSelectionRequest {
	const selection = requiredObject<Record<string, unknown>>(value, operation);
	const rawBindings =
		selection.bindings === null || selection.bindings === undefined
			? undefined
			: requiredObject<Record<string, unknown>>(selection.bindings, `${operation}.bindings`);
	const bindings: Record<string, WorkflowSessionArtifactSelection> = {};

	if (rawBindings !== undefined) {
		for (const key of Object.keys(rawBindings)) {
			bindings[key] = artifactSelectionFromWails(rawBindings[key], `${operation}.bindings[${JSON.stringify(key)}]`);
		}
	}

	return {
		workflow: artifactSelectionFromWails(selection.workflow, `${operation}.workflow`),
		...(rawBindings === undefined ? {} : { bindings }),
	};
}

function workflowCatalogOptionFromWails(value: unknown, operation: string): WorkflowSessionCatalogOption {
	const option = requiredObject<Record<string, unknown>>(value, operation);
	const availability = enumFromWails(
		option.availability,
		WorkflowSessionWorkflowAvailability,
		`${operation}.availability`
	);

	return {
		selection: workflowSelectionRequestFromWails(option, operation),
		displayName: requireWailsString(option.displayName, `${operation}.displayName`),
		description: optionalWailsString(option.description, `${operation}.description`),
		availability,
		availabilityReason: optionalWailsString(option.availabilityReason, `${operation}.availabilityReason`),
		isDefault:
			option.isDefault === null || option.isDefault === undefined
				? undefined
				: requireWailsBoolean(option.isDefault, `${operation}.isDefault`),
	};
}

export function workflowSessionCatalogOptionsFromWails(
	value: unknown,
	operation: string
): WorkflowSessionCatalogOption[] {
	return wailsObjectArrayOrEmpty(value, operation).map((option, index) =>
		workflowCatalogOptionFromWails(option, `${operation}[${index}]`)
	);
}

export function workflowSessionEntryDescriptionFromWails(
	value: unknown,
	operation: string
): WorkflowSessionEntryDescription {
	const entry = requiredObject<Record<string, unknown>>(value, operation);
	const input = optionalObject(entry.input, `${operation}.input`);

	return {
		workflow: workflowCatalogOptionFromWails(entry.workflow, `${operation}.workflow`),
		input: input
			? {
					available: requireWailsBoolean(input.available, `${operation}.input.available`),
					schema: input.schema,
					defaultValue: input.defaultValue,
					required: requireWailsBoolean(input.required, `${operation}.input.required`),
					primaryTextDestination: optionalWailsString(
						input.primaryTextDestination,
						`${operation}.input.primaryTextDestination`
					),
					supportsJSON: requireWailsBoolean(input.supportsJSON, `${operation}.input.supportsJSON`),
				}
			: undefined,
		participants: wailsObjectArrayOrEmpty(entry.participants, `${operation}.participants`).map((item, index) => {
			const participant = requiredObject<Record<string, unknown>>(item, `${operation}.participants[${index}]`);
			const kind = enumFromWails(
				participant.kind,
				WorkflowSessionParticipantKind,
				`${operation}.participants[${index}].kind`
			);

			return {
				key: requireWailsString(participant.key, `${operation}.participants[${index}].key`),
				displayName: requireWailsString(participant.displayName, `${operation}.participants[${index}].displayName`),
				description: optionalWailsString(participant.description, `${operation}.participants[${index}].description`),
				kind,
				replaceable: requireWailsBoolean(participant.replaceable, `${operation}.participants[${index}].replaceable`),
			};
		}),
		attachmentDestinations: wailsObjectArrayOrEmpty(
			entry.attachmentDestinations,
			`${operation}.attachmentDestinations`
		).map((item, index) => {
			const destination = requiredObject<Record<string, unknown>>(
				item,
				`${operation}.attachmentDestinations[${index}]`
			);
			const kind = enumFromWails(
				destination.kind,
				WorkflowSessionAttachmentDestinationKind,
				`${operation}.attachmentDestinations[${index}].kind`
			);

			return {
				key: requireWailsString(destination.key, `${operation}.attachmentDestinations[${index}].key`),
				displayName: requireWailsString(
					destination.displayName,
					`${operation}.attachmentDestinations[${index}].displayName`
				),
				description: optionalWailsString(
					destination.description,
					`${operation}.attachmentDestinations[${index}].description`
				),
				kind,
				isDefault:
					destination.default === null || destination.default === undefined
						? undefined
						: requireWailsBoolean(destination.default, `${operation}.attachmentDestinations[${index}].default`),
			};
		}),
		triggers: wailsObjectArrayOrEmpty(entry.triggers, `${operation}.triggers`).map((item, index) => {
			const trigger = requiredObject<Record<string, unknown>>(item, `${operation}.triggers[${index}]`);
			return {
				name: requireWailsString(trigger.name, `${operation}.triggers[${index}].name`),
				displayName: requireWailsString(trigger.displayName, `${operation}.triggers[${index}].displayName`),
				description: optionalWailsString(trigger.description, `${operation}.triggers[${index}].description`),
			};
		}),
	};
}

export function workflowSessionRuntimeEventFromWails(value: unknown, operation: string): WorkflowSessionRuntimeEvent {
	const envelope = requiredObject<Record<string, unknown>>(value, operation);
	const owner = enumFromWails(envelope.owner, WorkflowSessionRuntimeEventOwner, `${operation}.owner`);
	const event =
		owner === WorkflowSessionRuntimeEventOwner.Base
			? requiredObject<Record<string, unknown>>(envelope.base, `${operation}.base`)
			: requiredObject<Record<string, unknown>>(envelope.workflow, `${operation}.workflow`);

	return {
		sessionID: requireWailsString(envelope.sessionID, `${operation}.sessionID`),
		executionID: optionalWailsString(event.executionID, `${operation}.executionID`),
		sequence: requireWailsFiniteNumber(event.sequence, `${operation}.sequence`),
		owner,
		baseSequence:
			event.baseSequence === null || event.baseSequence === undefined
				? undefined
				: requireWailsFiniteNumber(event.baseSequence, `${operation}.baseSequence`),
		workflowSequence:
			event.workflowSequence === null || event.workflowSequence === undefined
				? undefined
				: requireWailsFiniteNumber(event.workflowSequence, `${operation}.workflowSequence`),
		kind: enumFromWails(event.kind, WorkflowSessionRuntimeEventKind, `${operation}.kind`),
		at: requireWailsString(event.at, `${operation}.at`),
	};
}

export function workflowSessionDirectToolResponseFromWails(
	value: unknown,
	operation: string
): WorkflowSessionDirectToolResponse {
	const response = requiredObject<Record<string, unknown>>(value, operation);

	const state = requireWailsString(response.state, `${operation}.state`);
	if (state !== 'waiting' && state !== 'completed') {
		throw new Error(`Invalid ${operation}.state: ${state}`);
	}

	return {
		...response,
		invocationID: requireWailsString(response.invocationID, `${operation}.invocationID`),
		state,
	} as WorkflowSessionDirectToolResponse;
}

export function workflowSessionPreparationSummaryFromWails(
	value: unknown,
	operation: string
): WorkflowSessionPreparationSummary {
	const summary = requiredObject<Record<string, unknown>>(value, operation);

	return {
		entry: workflowSessionEntryDescriptionFromWails(summary.entry, `${operation}.entry`),
		ready: requireWailsBoolean(summary.ready, `${operation}.ready`),
		effectiveModelCount: requireWailsFiniteNumber(summary.effectiveModelCount, `${operation}.effectiveModelCount`),
		participants: wailsObjectArrayOrEmpty(summary.participants, `${operation}.participants`).map((item, index) => {
			const participant = requiredObject<Record<string, unknown>>(item, `${operation}.participants[${index}]`);
			const kind = enumFromWails(
				participant.kind,
				WorkflowSessionParticipantKind,
				`${operation}.participants[${index}].kind`
			);

			return {
				key: requireWailsString(participant.key, `${operation}.participants[${index}].key`),
				displayName: requireWailsString(participant.displayName, `${operation}.participants[${index}].displayName`),
				kind,
				modelDisplayName: optionalWailsString(
					participant.modelDisplayName,
					`${operation}.participants[${index}].modelDisplayName`
				),
				modelSource: optionalWailsString(participant.modelSource, `${operation}.participants[${index}].modelSource`),
			};
		}),
		diagnostics: optionalArray(summary.diagnostics, `${operation}.diagnostics`, (item, field) => {
			const diagnostic = requiredObject<Record<string, unknown>>(item, field);
			const severity = enumFromWails(diagnostic.severity, WorkflowSessionPreparationSeverity, `${field}.severity`);

			return {
				code: requireWailsString(diagnostic.code, `${field}.code`),
				message: requireWailsString(diagnostic.message, `${field}.message`),
				severity,
			};
		}),
	};
}
