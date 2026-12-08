import type {
	SessionV3Activity,
	SessionV3ArtifactSelection,
	SessionV3Attempt,
	SessionV3CommandReceipt,
	SessionV3ConversationProjection,
	SessionV3DirectToolResponse,
	SessionV3Execution,
	SessionV3ExecutionListItem,
	SessionV3ExecutionOutcome,
	SessionV3ProgramFrame,
	SessionV3RuntimeEvent,
	SessionV3SanitizedError,
	SessionV3SemanticSessionExport,
	SessionV3SessionListItem,
	SessionV3SessionPage,
	SessionV3TriggerOccurrence,
	SessionV3TriggerRegistration,
	SessionV3UnifiedSessionSnapshot,
	SessionV3UnifiedTurnSnapshot,
	SessionV3Wait,
	SessionV3WaitRequest,
	SessionV3WorkflowCommandRecord,
	SessionV3WorkflowProjection,
	SessionV3WorkflowSelectionRequest,
	SessionV3WorkflowSession,
	SessionV3WorkflowState,
	SessionV3WorkflowStepOutcomeProjection,
} from '@/spec/sessionv3';
import type {
	WorkflowSessionCatalogOption,
	WorkflowSessionEntryDescription,
	WorkflowSessionPreparationSummary,
} from '@/spec/workflowsession_catalog';
import { SessionToolResultKind } from '@/spec/session_base';
import {
	SessionV3ActionKind,
	SessionV3ActivityKind,
	SessionV3ActivityVisibility,
	SessionV3AttemptState,
	SessionV3ChildFrameLifetime,
	SessionV3CompensationErrorPolicy,
	SessionV3CompensationState,
	SessionV3EffectKind,
	SessionV3EffectState,
	SessionV3ErrorCategory,
	SessionV3ExecutionChildLifetime,
	SessionV3ExecutionOutcomeKind,
	SessionV3ExecutionState,
	SessionV3FramePortDeliveryMode,
	SessionV3ProgramFrameState,
	SessionV3ResourceWaitReason,
	SessionV3RuntimeEventKind,
	SessionV3RuntimeEventOwner,
	SessionV3TriggerOccurrenceState,
	SessionV3TriggerRegistrationState,
	SessionV3WaitKind,
	SessionV3WaitResolution,
	SessionV3WaitStatus,
	SessionV3WorkflowActivityPhase,
	SessionV3WorkflowPortAccess,
	SessionV3WorkflowPortDirection,
	SessionV3WorkflowStepOutcomeStatus,
	SessionV3WorkflowTriggerKind,
	SessionV3WorkItemState,
	SessionV3WorkItemType,
} from '@/spec/sessionv3';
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

function sanitizedErrorFromWails(value: unknown, operation: string): SessionV3SanitizedError {
	const error = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...error,
		code: requireWailsString(error.code, `${operation}.code`),
		message: requireWailsString(error.message, `${operation}.message`),
		category: optionalEnum(error.category, SessionV3ErrorCategory, `${operation}.category`),
		effectState: optionalEnum(error.effectState, SessionV3EffectState, `${operation}.effectState`),
		causes: optionalArray(error.causes, `${operation}.causes`, sanitizedErrorFromWails),
	} as SessionV3SanitizedError;
}

function commandRejectionFromWails(
	value: unknown,
	operation: string
): NonNullable<SessionV3CommandReceipt['rejection']> {
	const rejection = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...rejection,
		code: requireWailsString(rejection.code, `${operation}.code`),
		message: requireWailsString(rejection.message, `${operation}.message`),
	} as NonNullable<SessionV3CommandReceipt['rejection']>;
}

function effectContractFromWails(value: unknown, operation: string): Record<string, unknown> {
	const effect = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...effect,
		kind: enumFromWails(effect.kind, SessionV3EffectKind, `${operation}.kind`),
	};
}

function portPlanFromWails(value: unknown, operation: string): Record<string, unknown> {
	const plan = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...plan,
		direction: enumFromWails(plan.direction, SessionV3WorkflowPortDirection, `${operation}.direction`),
		access: enumFromWails(plan.access, SessionV3WorkflowPortAccess, `${operation}.access`),
	};
}

function waitRequestFromWails(value: unknown, operation: string): SessionV3WaitRequest {
	const request = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...request,
		kind: enumFromWails(request.kind, SessionV3WaitKind, `${operation}.kind`),
		allowedResolutions: wailsArrayOrEmpty(request.allowedResolutions, `${operation}.allowedResolutions`).map(
			(resolution, index) =>
				enumFromWails(resolution, SessionV3WaitResolution, `${operation}.allowedResolutions[${index}]`)
		),
	} as SessionV3WaitRequest;
}

function waitFromWails(value: unknown, operation: string): SessionV3Wait {
	const wait = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...wait,
		status: enumFromWails(wait.status, SessionV3WaitStatus, `${operation}.status`),
		request: waitRequestFromWails(wait.request, `${operation}.request`),
		resolution: optionalEnum(wait.resolution, SessionV3WaitResolution, `${operation}.resolution`),
		error:
			wait.error === null || wait.error === undefined
				? undefined
				: sanitizedErrorFromWails(wait.error, `${operation}.error`),
	} as SessionV3Wait;
}

function attemptFromWails(value: unknown, operation: string): SessionV3Attempt {
	const attempt = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...attempt,
		state: enumFromWails(attempt.state, SessionV3AttemptState, `${operation}.state`),
		effectState: optionalEnum(attempt.effectState, SessionV3EffectState, `${operation}.effectState`),
		error:
			attempt.error === null || attempt.error === undefined
				? undefined
				: sanitizedErrorFromWails(attempt.error, `${operation}.error`),
	} as SessionV3Attempt;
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
		type: enumFromWails(item.type, SessionV3WorkItemType, `${operation}.type`),
		state: enumFromWails(item.state, SessionV3WorkItemState, `${operation}.state`),
		effect: effectContractFromWails(item.effect, `${operation}.effect`),
		effectState: optionalEnum(item.effectState, SessionV3EffectState, `${operation}.effectState`),
		compensationPolicy: optionalEnum(
			item.compensationPolicy,
			SessionV3CompensationErrorPolicy,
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
																SessionV3ErrorCategory,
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
																SessionV3EffectState,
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
						reason: enumFromWails(resourceWait.reason, SessionV3ResourceWaitReason, `${operation}.resourceWait.reason`),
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

function programFrameFromWails(value: unknown, operation: string): SessionV3ProgramFrame {
	const frame = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...frame,
		lifetime: optionalEnum(frame.lifetime, SessionV3ChildFrameLifetime, `${operation}.lifetime`),
		status: enumFromWails(frame.status, SessionV3ProgramFrameState, `${operation}.status`),
		portDelivery: optionalEnum(frame.portDelivery, SessionV3FramePortDeliveryMode, `${operation}.portDelivery`),
		ports: optionalArray(frame.ports, `${operation}.ports`, portPlanFromWails),
		error:
			frame.error === null || frame.error === undefined
				? undefined
				: sanitizedErrorFromWails(frame.error, `${operation}.error`),
	} as SessionV3ProgramFrame;
}

function executionOutcomeFromWails(value: unknown, operation: string): SessionV3ExecutionOutcome {
	const outcome = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...outcome,
		kind: enumFromWails(outcome.kind, SessionV3ExecutionOutcomeKind, `${operation}.kind`),
		error:
			outcome.error === null || outcome.error === undefined
				? undefined
				: sanitizedErrorFromWails(outcome.error, `${operation}.error`),
	} as SessionV3ExecutionOutcome;
}

function triggerOccurrenceFromWails(value: unknown, operation: string): SessionV3TriggerOccurrence {
	const occurrence = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...occurrence,
		state: enumFromWails(occurrence.state, SessionV3TriggerOccurrenceState, `${operation}.state`),
		error:
			occurrence.error === null || occurrence.error === undefined
				? undefined
				: sanitizedErrorFromWails(occurrence.error, `${operation}.error`),
	} as SessionV3TriggerOccurrence;
}

function triggerRegistrationFromWails(value: unknown, operation: string): SessionV3TriggerRegistration {
	const registration = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...registration,
		kind: enumFromWails(registration.kind, SessionV3WorkflowTriggerKind, `${operation}.kind`),
		state: enumFromWails(registration.state, SessionV3TriggerRegistrationState, `${operation}.state`),
		occurrences: optionalArray(registration.occurrences, `${operation}.occurrences`, triggerOccurrenceFromWails),
	} as SessionV3TriggerRegistration;
}

function activityFromWails(value: unknown, operation: string): SessionV3Activity {
	const activity = requiredObject<Record<string, unknown>>(value, operation);
	const action = optionalObject(activity.action, `${operation}.action`);
	const workflow = optionalObject(activity.workflow, `${operation}.workflow`);
	const wait = optionalObject(activity.wait, `${operation}.wait`);

	return {
		...activity,
		kind: enumFromWails(activity.kind, SessionV3ActivityKind, `${operation}.kind`),
		visibility: enumFromWails(activity.visibility, SessionV3ActivityVisibility, `${operation}.visibility`),
		action:
			action === undefined
				? undefined
				: {
						...action,
						actionKind: optionalEnum(action.actionKind, SessionV3ActionKind, `${operation}.action.actionKind`),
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
						phase: enumFromWails(workflow.phase, SessionV3WorkflowActivityPhase, `${operation}.workflow.phase`),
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
						status: enumFromWails(wait.status, SessionV3WaitStatus, `${operation}.wait.status`),
						resolution: optionalEnum(wait.resolution, SessionV3WaitResolution, `${operation}.wait.resolution`),
						error:
							wait.error === null || wait.error === undefined
								? undefined
								: sanitizedErrorFromWails(wait.error, `${operation}.wait.error`),
					},
	} as SessionV3Activity;
}

function executionFromWails(value: unknown, operation: string): SessionV3Execution {
	const execution = requiredObject<Record<string, unknown>>(value, operation);
	const effects =
		execution.effects === null || execution.effects === undefined
			? undefined
			: wailsObjectArrayOrEmpty(execution.effects, `${operation}.effects`).map((effect, index) => {
					const current = requiredObject<Record<string, unknown>>(effect, `${operation}.effects[${index}]`);

					return {
						...current,
						state: enumFromWails(current.state, SessionV3CompensationState, `${operation}.effects[${index}].state`),
						compensationPolicy: enumFromWails(
							current.compensationPolicy,
							SessionV3CompensationErrorPolicy,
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
		state: enumFromWails(execution.state, SessionV3ExecutionState, `${operation}.state`),
		lifetime: optionalEnum(execution.lifetime, SessionV3ExecutionChildLifetime, `${operation}.lifetime`),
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
	} as SessionV3Execution;
}

export function sessionV3ExecutionFromWails(value: unknown, operation: string): SessionV3Execution {
	return executionFromWails(value, operation);
}

function workflowStepOutcomesFromWails(value: unknown, operation: string): SessionV3WorkflowStepOutcomeProjection[] {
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
							SessionV3WorkflowStepOutcomeStatus,
							`${operation}[${index}].outcomes[${outcomeIndex}].status`
						),
						effectState: optionalEnum(
							current.effectState,
							SessionV3EffectState,
							`${operation}[${index}].outcomes[${outcomeIndex}].effectState`
						),
						error:
							current.error === null || current.error === undefined
								? undefined
								: sanitizedErrorFromWails(current.error, `${operation}[${index}].outcomes[${outcomeIndex}].error`),
					};
				}
			),
		} as SessionV3WorkflowStepOutcomeProjection;
	});
}

export function sessionV3WorkflowProjectionFromWails(value: unknown, operation: string): SessionV3WorkflowProjection {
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

export function sessionV3WorkflowSessionFromWails(value: unknown, operation: string): SessionV3WorkflowSession {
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
						sessionV3WorkflowCommandRecordFromWails(command, `${operation}.workflowCommands[${index}]`)
					),
	} as SessionV3WorkflowSession;
}

function sessionV3WorkflowStateFromWails(value: unknown, operation: string): SessionV3WorkflowState {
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
						sessionV3WorkflowCommandRecordFromWails(command, `${operation}.commands[${index}]`)
					),
	} as SessionV3WorkflowState;
}

export function sessionV3UnifiedSessionSnapshotFromWails(
	value: unknown,
	operation: string
): SessionV3UnifiedSessionSnapshot {
	const snapshot = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...snapshot,
		base: sessionSnapshotFromWails(snapshot.base, `${operation}.base`),
		workflow: sessionV3WorkflowProjectionFromWails(snapshot.workflow, `${operation}.workflow`),
		ready: requireWailsBoolean(snapshot.ready, `${operation}.ready`),
		baseEventSequence: requireWailsFiniteNumber(snapshot.baseEventSequence, `${operation}.baseEventSequence`),
		workflowEventSequence: requireWailsFiniteNumber(
			snapshot.workflowEventSequence,
			`${operation}.workflowEventSequence`
		),
	} as SessionV3UnifiedSessionSnapshot;
}

export function sessionV3UnifiedTurnSnapshotFromWails(value: unknown, operation: string): SessionV3UnifiedTurnSnapshot {
	const snapshot = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...snapshot,
		base: sessionTurnSnapshotFromWails(snapshot.base, `${operation}.base`),
		workflow:
			snapshot.workflow === null || snapshot.workflow === undefined
				? undefined
				: wailsObjectArrayOrEmpty(snapshot.workflow, `${operation}.workflow`),
	} as SessionV3UnifiedTurnSnapshot;
}

export function sessionV3ConversationProjectionFromWails(
	value: unknown,
	operation: string
): SessionV3ConversationProjection {
	return sessionConversationProjectionFromWails(value, operation);
}

export function sessionV3SessionCommandReceiptFromWails(value: unknown, operation: string): SessionV3CommandReceipt {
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

export function sessionV3WorkflowCommandReceiptFromWails(value: unknown, operation: string): SessionV3CommandReceipt {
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

export function sessionV3BaseCommandReceiptFromWails(
	value: unknown,
	operation = 'Session V3 Base command'
): SessionV3CommandReceipt {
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

function sessionV3WorkflowCommandRecordFromWails(value: unknown, operation: string): SessionV3WorkflowCommandRecord {
	const record = requiredObject<Record<string, unknown>>(value, operation);

	return {
		id: requireWailsString(record.id, `${operation}.id`),
		fingerprint: requireWailsString(record.fingerprint, `${operation}.fingerprint`),
		receipt: sessionV3WorkflowCommandReceiptFromWails(record.receipt, `${operation}.receipt`),
		recordedAt: requireWailsString(record.recordedAt, `${operation}.recordedAt`),
	};
}

export function sessionV3SessionPageFromWails(value: unknown, operation: string): SessionV3SessionPage {
	const page = requiredObject<Record<string, unknown>>(value, operation);

	return {
		items: wailsObjectArrayOrEmpty(page.items, `${operation}.items`).map((rawItem, index): SessionV3SessionListItem => {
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
				workflowUpdatedAt: requireWailsString(item.workflowUpdatedAt, `${operation}.items[${index}].workflowUpdatedAt`),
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
		}),
		nextPageToken: optionalWailsString(page.nextPageToken, `${operation}.nextPageToken`) || undefined,
	};
}

export function sessionV3ExecutionListFromWails(value: unknown, operation: string): SessionV3ExecutionListItem[] {
	return wailsObjectArrayOrEmpty(value, operation).map((rawItem, index) => {
		const item = requiredObject<Record<string, unknown>>(rawItem, `${operation}[${index}]`);

		return {
			...item,
			id: requireWailsString(item.id, `${operation}[${index}].id`),
			revision: requireWailsFiniteNumber(item.revision, `${operation}[${index}].revision`),
			state: enumFromWails(item.state, SessionV3ExecutionState, `${operation}[${index}].state`),
			outcome:
				item.outcome === null || item.outcome === undefined
					? undefined
					: executionOutcomeFromWails(item.outcome, `${operation}[${index}].outcome`),
			waitCount: requireWailsFiniteNumber(item.waitCount, `${operation}[${index}].waitCount`),
		} as SessionV3ExecutionListItem;
	});
}

export function sessionV3SemanticSessionExportFromWails(
	value: unknown,
	operation: string
): SessionV3SemanticSessionExport {
	const exported = requiredObject<Record<string, unknown>>(value, operation);

	return {
		base: sessionFromWails(exported.base, `${operation}.base`),
		workflow:
			exported.workflow === null || exported.workflow === undefined
				? undefined
				: sessionV3WorkflowStateFromWails(exported.workflow, `${operation}.workflow`),
	};
}

function artifactSelectionFromWails(value: unknown, operation: string): SessionV3ArtifactSelection {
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

function workflowSelectionRequestFromWails(value: unknown, operation: string): SessionV3WorkflowSelectionRequest {
	const selection = requiredObject<Record<string, unknown>>(value, operation);
	const rawBindings =
		selection.bindings === null || selection.bindings === undefined
			? undefined
			: requiredObject<Record<string, unknown>>(selection.bindings, `${operation}.bindings`);
	const bindings: Record<string, SessionV3ArtifactSelection> = {};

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

export function sessionV3RuntimeEventFromWails(value: unknown, operation: string): SessionV3RuntimeEvent {
	const envelope = requiredObject<Record<string, unknown>>(value, operation);
	const owner = enumFromWails(envelope.owner, SessionV3RuntimeEventOwner, `${operation}.owner`);
	const event =
		owner === SessionV3RuntimeEventOwner.Base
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
		kind: enumFromWails(event.kind, SessionV3RuntimeEventKind, `${operation}.kind`),
		at: requireWailsString(event.at, `${operation}.at`),
	};
}

export function sessionV3DirectToolResponseFromWails(value: unknown, operation: string): SessionV3DirectToolResponse {
	const response = requiredObject<Record<string, unknown>>(value, operation);

	const state = requireWailsString(response.state, `${operation}.state`);
	if (state !== 'waiting' && state !== 'completed') {
		throw new Error(`Invalid ${operation}.state: ${state}`);
	}

	return {
		...response,
		invocationID: requireWailsString(response.invocationID, `${operation}.invocationID`),
		state,
	} as SessionV3DirectToolResponse;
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
