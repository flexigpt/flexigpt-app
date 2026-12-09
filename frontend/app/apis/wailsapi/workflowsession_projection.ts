import type { ConversationProjection, SessionRuntimeEvent } from '@/spec/session_base';
import type { DirectToolResponse } from '@/spec/session_base_tool';
import type { SemanticSessionExport, WorkflowExecutionListItem } from '@/spec/session_store';
import type {
	UnifiedSessionSnapshot,
	UnifiedTurnSnapshot,
	WorkflowActivity,
	WorkflowAttempt,
	WorkflowCleanupState,
	WorkflowCompletedOperationFacts,
	WorkflowEffectContract,
	WorkflowEffectRecord,
	WorkflowExecution,
	WorkflowExecutionBudget,
	WorkflowExecutionBudgetUsage,
	WorkflowExecutionControls,
	WorkflowExecutionOutcome,
	WorkflowExternalReceipt,
	WorkflowOperationTargetFacts,
	WorkflowProgramFrame,
	WorkflowProjection,
	WorkflowRuntimeEvent,
	WorkflowSanitizedError,
	WorkflowSession,
	WorkflowSessionCommandReceipt,
	WorkflowSessionCommandRejection,
	WorkflowSessionEvent,
	WorkflowSessionPreparationFailure,
	WorkflowState,
	WorkflowStepOutcomeProjection,
	WorkflowTriggerOccurrence,
	WorkflowTriggerRegistration,
	WorkflowTurnProvenance,
	WorkflowWait,
	WorkflowWaitRequest,
	WorkflowWorkItem,
} from '@/spec/session_workflow';
import type {
	WorkflowCatalogOption,
	WorkflowEntryAttachmentDestination,
	WorkflowEntryDescription,
	WorkflowEntryInput,
	WorkflowEntryParticipant,
	WorkflowEntryTrigger,
	WorkflowPreparationDiagnostic,
	WorkflowPreparationParticipant,
	WorkflowPreparationSummary,
} from '@/spec/workflow';
import { SessionRuntimeEventKind } from '@/spec/session_base';
import {
	SessionWorkflowPublicationState,
	SessionWorkflowSubmissionState,
	WorkflowActionKind,
	WorkflowActivityKind,
	WorkflowActivityPhase,
	WorkflowActivityVisibility,
	WorkflowAttemptState,
	WorkflowBaseTurnControlKind,
	WorkflowBaseTurnControlState,
	WorkflowChildFrameLifetime,
	WorkflowCompensationErrorPolicy,
	WorkflowCompensationState,
	WorkflowEffectKind,
	WorkflowEffectState,
	WorkflowErrorCategory,
	WorkflowExecutionChildLifetime,
	WorkflowExecutionOutcomeKind,
	WorkflowExecutionState,
	WorkflowFramePortDeliveryMode,
	WorkflowJoinWorkPolicy,
	WorkflowPortAccess,
	WorkflowPortDirection,
	WorkflowProgramFramePortBoundary,
	WorkflowProgramFrameState,
	WorkflowResourceWaitReason,
	WorkflowRuntimeEventKind,
	WorkflowSessionCommandRejectionCode,
	WorkflowSessionCommandRejectionOwner,
	WorkflowSessionEventOwner,
	WorkflowStepOutcomeStatus,
	WorkflowTriggerKind,
	WorkflowTriggerOccurrenceState,
	WorkflowTriggerRegistrationState,
	WorkflowWaitKind,
	WorkflowWaitResolution,
	WorkflowWaitStatus,
	WorkflowWaitStatus as WorkflowWaitStatusValue,
	WorkflowWorkItemState,
	WorkflowWorkItemType,
} from '@/spec/session_workflow';
import {
	WorkflowAttachmentDestinationKind,
	WorkflowOptionAvailability,
	WorkflowParticipantKind,
	WorkflowPreparationSeverity,
} from '@/spec/workflow';

import {
	assertSessionCapturedInvocationEnumContract,
	assertSessionConfigurationEnumContract,
	assertSessionOperationResolutionSummaryEnumContract,
	assertSessionTurnExecutionPolicyEnumContract,
	assertSessionTurnOwnerEnumContract,
	directToolInvocationFromWails,
	directToolResponseFromWails,
	toolExecutionResultFromWails,
} from '@/apis/wailsapi/session_enum_projection';
import {
	sessionConversationMessageFromWails,
	sessionConversationProjectionFromWails,
	sessionFromWails,
	sessionSnapshotFromWails,
	sessionTurnSnapshotFromWails,
} from '@/apis/wailsapi/session_projection';
import { enumFromWails, requiredObject, wailsArrayOrEmpty, wailsObjectArrayOrEmpty } from '@/apis/wailsapi/transport';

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

function sanitizedErrorFromWails(value: unknown, operation: string): WorkflowSanitizedError {
	const error = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...error,
		category: optionalEnum(error.category, WorkflowErrorCategory, `${operation}.category`),
		effectState: optionalEnum(error.effectState, WorkflowEffectState, `${operation}.effectState`),
	} as WorkflowSanitizedError;
}

function externalReceiptFromWails(value: unknown, operation: string): WorkflowExternalReceipt {
	const receipt = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...receipt,
		effectState: optionalEnum(receipt.effectState, WorkflowEffectState, `${operation}.effectState`),
	} as WorkflowExternalReceipt;
}

function baseTurnControlFromWails(value: unknown, operation: string): Record<string, unknown> {
	const control = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...control,
		kind: enumFromWails(control.kind, WorkflowBaseTurnControlKind, `${operation}.kind`),
		state: enumFromWails(control.state, WorkflowBaseTurnControlState, `${operation}.state`),
	};
}

function baseTurnReferenceFromWails(value: unknown, operation: string): Record<string, unknown> {
	const reference = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...reference,
		controls: optionalArray(reference.controls, `${operation}.controls`, baseTurnControlFromWails),
		constraintError:
			reference.constraintError === null || reference.constraintError === undefined
				? undefined
				: sanitizedErrorFromWails(reference.constraintError, `${operation}.constraintError`),
	};
}

function programFrameIntentFromWails(value: unknown, operation: string): Record<string, unknown> {
	const intent = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...intent,
		lifetime: optionalEnum(intent.lifetime, WorkflowChildFrameLifetime, `${operation}.lifetime`),
		portDelivery: optionalEnum(intent.portDelivery, WorkflowFramePortDeliveryMode, `${operation}.portDelivery`),
		portBoundary: optionalEnum(intent.portBoundary, WorkflowProgramFramePortBoundary, `${operation}.portBoundary`),
	};
}

function forkBoundaryFromWails(value: unknown, operation: string): Record<string, unknown> {
	const fork = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...fork,
		frames: wailsObjectArrayOrEmpty(fork.frames, `${operation}.frames`).map((frame, index) =>
			programFrameIntentFromWails(frame, `${operation}.frames[${index}]`)
		),
	};
}

function commandRejectionFromWails(value: unknown, operation: string): WorkflowSessionCommandRejection {
	const rejection = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...rejection,
		code: enumFromWails(rejection.code, WorkflowSessionCommandRejectionCode, `${operation}.code`),
		owner: enumFromWails(rejection.owner, WorkflowSessionCommandRejectionOwner, `${operation}.owner`),
	} as WorkflowSessionCommandRejection;
}

function effectContractFromWails(value: unknown, operation: string): WorkflowEffectContract {
	const effect = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...effect,
		kind: enumFromWails(effect.kind, WorkflowEffectKind, `${operation}.kind`),
	};
}

function workflowOperationTargetFactsFromWails(value: unknown, operation: string): WorkflowOperationTargetFacts {
	const target = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...target,
		workItemType: enumFromWails(target.workItemType, WorkflowWorkItemType, `${operation}.workItemType`),
	} as WorkflowOperationTargetFacts;
}

function portPlanFromWails(value: unknown, operation: string): Record<string, unknown> {
	const plan = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...plan,
		direction: enumFromWails(plan.direction, WorkflowPortDirection, `${operation}.direction`),
		access: enumFromWails(plan.access, WorkflowPortAccess, `${operation}.access`),
	};
}

function waitRequestFromWails(value: unknown, operation: string): WorkflowWaitRequest {
	const request = requiredObject<Record<string, unknown>>(value, operation);
	const projectedRequest = { ...request };
	delete projectedRequest.filter;

	return {
		...projectedRequest,
		kind: enumFromWails(request.kind, WorkflowWaitKind, `${operation}.kind`),
		allowedResolutions: wailsArrayOrEmpty(request.allowedResolutions, `${operation}.allowedResolutions`).map(
			(resolution, index) =>
				enumFromWails(resolution, WorkflowWaitResolution, `${operation}.allowedResolutions[${index}]`)
		),
	} as WorkflowWaitRequest;
}

function waitFromWails(value: unknown, operation: string): WorkflowWait {
	const wait = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...wait,
		status: enumFromWails(wait.status, WorkflowWaitStatusValue, `${operation}.status`),
		request: waitRequestFromWails(wait.request, `${operation}.request`),
		resolution: optionalEnum(wait.resolution, WorkflowWaitResolution, `${operation}.resolution`),
		error:
			wait.error === null || wait.error === undefined
				? undefined
				: sanitizedErrorFromWails(wait.error, `${operation}.error`),
		resolutionIntent:
			wait.resolutionIntent === null || wait.resolutionIntent === undefined
				? undefined
				: waitResolutionIntentFromWails(wait.resolutionIntent, `${operation}.resolutionIntent`),
	} as WorkflowWait;
}

function attemptFromWails(value: unknown, operation: string): WorkflowAttempt {
	const attempt = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...attempt,
		state: enumFromWails(attempt.state, WorkflowAttemptState, `${operation}.state`),
		effectState: optionalEnum(attempt.effectState, WorkflowEffectState, `${operation}.effectState`),
		error:
			attempt.error === null || attempt.error === undefined
				? undefined
				: sanitizedErrorFromWails(attempt.error, `${operation}.error`),
		receipt:
			attempt.receipt === null || attempt.receipt === undefined
				? undefined
				: externalReceiptFromWails(attempt.receipt, `${operation}.receipt`),
		output:
			attempt.output === null || attempt.output === undefined
				? undefined
				: workItemOutputFromWails(attempt.output, `${operation}.output`),
	} as WorkflowAttempt;
}

function baseTurnAdmissionFromWails(value: unknown, operation: string): Record<string, unknown> {
	const admission = requiredObject<Record<string, unknown>>(value, operation);
	const capturedInvocation = optionalObject(admission.capturedInvocation, `${operation}.capturedInvocation`);

	assertSessionTurnOwnerEnumContract(admission.owner, `${operation}.owner`);
	assertSessionTurnExecutionPolicyEnumContract(admission.policy, `${operation}.policy`);
	assertSessionConfigurationEnumContract(admission.defaults, `${operation}.defaults`);

	if (capturedInvocation !== undefined) {
		assertSessionCapturedInvocationEnumContract(capturedInvocation, `${operation}.capturedInvocation`);
	}

	return {
		...admission,
		history:
			admission.history === null || admission.history === undefined
				? undefined
				: wailsObjectArrayOrEmpty(admission.history, `${operation}.history`).map((message, index) =>
						sessionConversationMessageFromWails(message, `${operation}.history[${index}]`)
					),
		current: sessionConversationMessageFromWails(admission.current, `${operation}.current`),
		capturedInvocation,
	};
}

function workflowOperationFactsFromWails(value: unknown, operation: string): Record<string, unknown> {
	const facts = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...facts,
		target: workflowOperationTargetFactsFromWails(facts.target, `${operation}.target`),
		uncertainty:
			facts.uncertainty === null || facts.uncertainty === undefined
				? undefined
				: sanitizedErrorFromWails(facts.uncertainty, `${operation}.uncertainty`),
	};
}

function workItemInputFromWails(value: unknown, operation: string): Record<string, unknown> {
	const input = requiredObject<Record<string, unknown>>(value, operation);
	const output: Record<string, unknown> = { ...input };

	const baseTurn = optionalObject(input.baseTurn, `${operation}.baseTurn`);
	if (baseTurn !== undefined) {
		output.baseTurn = {
			...baseTurn,
			...(baseTurn.admission === null || baseTurn.admission === undefined
				? {}
				: {
						admission: baseTurnAdmissionFromWails(baseTurn.admission, `${operation}.baseTurn.admission`),
					}),
			...(baseTurn.reference === null || baseTurn.reference === undefined
				? {}
				: {
						reference: baseTurnReferenceFromWails(baseTurn.reference, `${operation}.baseTurn.reference`),
					}),
		};
	}

	const tool = optionalObject(input.tool, `${operation}.tool`);
	if (tool?.invocation !== undefined && tool.invocation !== null) {
		output.tool = {
			...tool,
			invocation: directToolInvocationFromWails(tool.invocation, `${operation}.tool.invocation`),
		};
	}

	const childCall = optionalObject(input.childCall, `${operation}.childCall`);
	if (childCall?.completion !== undefined && childCall.completion !== null) {
		output.childCall = {
			...childCall,
		};
	}

	const wait = optionalObject(input.wait, `${operation}.wait`);
	if (wait?.request !== undefined) {
		output.wait = {
			...wait,
			request: waitRequestFromWails(wait.request, `${operation}.wait.request`),
		};
	}

	const join = optionalObject(input.join, `${operation}.join`);
	if (join?.policy !== undefined) {
		output.join = {
			...join,
			policy: enumFromWails(join.policy, WorkflowJoinWorkPolicy, `${operation}.join.policy`),
		};
	}

	const compensation = optionalObject(input.compensation, `${operation}.compensation`);
	if (compensation !== undefined) {
		output.compensation = {
			...compensation,
		};
	}

	const reconciliation = optionalObject(input.reconciliation, `${operation}.reconciliation`);
	if (reconciliation !== undefined) {
		output.reconciliation = {
			...reconciliation,
			operation: workflowOperationFactsFromWails(reconciliation.operation, `${operation}.reconciliation.operation`),
		};
	}

	return output;
}

function workItemOutputFromWails(value: unknown, operation: string): Record<string, unknown> {
	const output = requiredObject<Record<string, unknown>>(value, operation);
	const tool = optionalObject(output.tool, `${operation}.tool`);
	const receipt = optionalObject(output.receipt, `${operation}.receipt`);

	return {
		...output,
		...(tool
			? {
					tool: toolExecutionResultFromWails(tool, `${operation}.tool`),
				}
			: {}),
		...(receipt ? { receipt: externalReceiptFromWails(receipt, `${operation}.receipt`) } : {}),
	};
}

function workItemFromWails(value: unknown, operation: string): WorkflowWorkItem {
	const item = requiredObject<Record<string, unknown>>(value, operation);
	const retry = optionalObject(item.retry, `${operation}.retry`);
	const retryMatch = retry ? optionalObject(retry.match, `${operation}.retry.match`) : undefined;
	const resourceWait = optionalObject(item.resourceWait, `${operation}.resourceWait`);
	const baseProjectedItem = { ...item };
	delete baseProjectedItem.effectPlan;
	const projectedItem = { ...baseProjectedItem } as unknown as WorkflowWorkItem;

	return {
		...projectedItem,
		type: enumFromWails(item.type, WorkflowWorkItemType, `${operation}.type`),
		state: enumFromWails(item.state, WorkflowWorkItemState, `${operation}.state`),
		effect: effectContractFromWails(item.effect, `${operation}.effect`),
		effectState: optionalEnum(item.effectState, WorkflowEffectState, `${operation}.effectState`),
		usage: requiredObject<WorkflowExecutionBudgetUsage>(item.usage, `${operation}.usage`),
		compensationPolicy: optionalEnum(
			item.compensationPolicy,
			WorkflowCompensationErrorPolicy,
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
												: (wailsArrayOrEmpty(retryMatch.categories, `${operation}.retry.match.categories`).map(
														(category, index) =>
															enumFromWails(
																category,
																WorkflowErrorCategory,
																`${operation}.retry.match.categories[${index}]`
															)
													) as WorkflowErrorCategory[]),
										effectStates:
											retryMatch.effectStates === null || retryMatch.effectStates === undefined
												? undefined
												: (wailsArrayOrEmpty(retryMatch.effectStates, `${operation}.retry.match.effectStates`).map(
														(state, index) =>
															enumFromWails(
																state,
																WorkflowEffectState,
																`${operation}.retry.match.effectStates[${index}]`
															)
													) as WorkflowEffectState[]),
									},
								}
							: {}),
					},
		resourceWait:
			resourceWait === undefined
				? undefined
				: {
						...resourceWait,
						reason: enumFromWails(resourceWait.reason, WorkflowResourceWaitReason, `${operation}.resourceWait.reason`),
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
	} as WorkflowWorkItem;
}

function programFrameFromWails(value: unknown, operation: string): WorkflowProgramFrame {
	const frame = requiredObject<Record<string, unknown>>(value, operation);
	const fork = optionalObject(frame.fork, `${operation}.fork`);

	return {
		...frame,
		lifetime: optionalEnum(frame.lifetime, WorkflowChildFrameLifetime, `${operation}.lifetime`),
		status: enumFromWails(frame.status, WorkflowProgramFrameState, `${operation}.status`),
		portDelivery: optionalEnum(frame.portDelivery, WorkflowFramePortDeliveryMode, `${operation}.portDelivery`),
		fork: fork === undefined ? undefined : forkBoundaryFromWails(fork, `${operation}.fork`),
		joins: frame.joins,
		receipt:
			frame.receipt === null || frame.receipt === undefined
				? undefined
				: externalReceiptFromWails(frame.receipt, `${operation}.receipt`),
		error:
			frame.error === null || frame.error === undefined
				? undefined
				: sanitizedErrorFromWails(frame.error, `${operation}.error`),
	} as WorkflowProgramFrame;
}

function completedOperationFactsFromWails(value: unknown, operation: string): WorkflowCompletedOperationFacts {
	const facts = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...facts,
		target: workflowOperationTargetFactsFromWails(facts.target, `${operation}.target`),
		effect: effectContractFromWails(facts.effect, `${operation}.effect`),
		effectState: enumFromWails(facts.effectState, WorkflowEffectState, `${operation}.effectState`),
		receipt:
			facts.receipt === null || facts.receipt === undefined
				? undefined
				: externalReceiptFromWails(facts.receipt, `${operation}.receipt`),
	} as WorkflowCompletedOperationFacts;
}

function effectRecordFromWails(value: unknown, operation: string): WorkflowEffectRecord {
	const effect = requiredObject<Record<string, unknown>>(value, operation);
	const projectedEffect = { ...effect };
	delete projectedEffect.compensation;

	return {
		...projectedEffect,
		originalWorkItemID: effect.originalWorkItemID,
		dependencies: effect.dependencies,
		completed: completedOperationFactsFromWails(effect.completed, `${operation}.completed`),
		compensationWorkItemID: effect.compensationWorkItemID,
		state: enumFromWails(effect.state, WorkflowCompensationState, `${operation}.state`),
		compensationPolicy: enumFromWails(
			effect.compensationPolicy,
			WorkflowCompensationErrorPolicy,
			`${operation}.compensationPolicy`
		),
		error:
			effect.error === null || effect.error === undefined
				? undefined
				: sanitizedErrorFromWails(effect.error, `${operation}.error`),
		receipt:
			effect.receipt === null || effect.receipt === undefined
				? undefined
				: externalReceiptFromWails(effect.receipt, `${operation}.receipt`),
	} as WorkflowEffectRecord;
}

function executionOutcomeFromWails(value: unknown, operation: string): WorkflowExecutionOutcome {
	const outcome = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...outcome,
		kind: enumFromWails(outcome.kind, WorkflowExecutionOutcomeKind, `${operation}.kind`),
		error:
			outcome.error === null || outcome.error === undefined
				? undefined
				: sanitizedErrorFromWails(outcome.error, `${operation}.error`),
	} as WorkflowExecutionOutcome;
}

function triggerOccurrenceFromWails(value: unknown, operation: string): WorkflowTriggerOccurrence {
	const occurrence = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...occurrence,
		state: enumFromWails(occurrence.state, WorkflowTriggerOccurrenceState, `${operation}.state`),
		error:
			occurrence.error === null || occurrence.error === undefined
				? undefined
				: sanitizedErrorFromWails(occurrence.error, `${operation}.error`),
	} as WorkflowTriggerOccurrence;
}

function triggerRegistrationFromWails(value: unknown, operation: string): WorkflowTriggerRegistration {
	const registration = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...registration,
		kind: enumFromWails(registration.kind, WorkflowTriggerKind, `${operation}.kind`),
		state: enumFromWails(registration.state, WorkflowTriggerRegistrationState, `${operation}.state`),
		occurrences: optionalArray(registration.occurrences, `${operation}.occurrences`, triggerOccurrenceFromWails),
	} as WorkflowTriggerRegistration;
}

function activityFromWails(value: unknown, operation: string): WorkflowActivity {
	const activity = requiredObject<Record<string, unknown>>(value, operation);
	const action = optionalObject(activity.action, `${operation}.action`);
	const workflow = optionalObject(activity.workflow, `${operation}.workflow`);
	const wait = optionalObject(activity.wait, `${operation}.wait`);

	return {
		...activity,
		kind: enumFromWails(activity.kind, WorkflowActivityKind, `${operation}.kind`),
		visibility: enumFromWails(activity.visibility, WorkflowActivityVisibility, `${operation}.visibility`),
		action:
			action === undefined
				? undefined
				: {
						...action,
						actionKind: optionalEnum(action.actionKind, WorkflowActionKind, `${operation}.action.actionKind`),
						receipt:
							action.receipt === null || action.receipt === undefined
								? undefined
								: externalReceiptFromWails(action.receipt, `${operation}.action.receipt`),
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
						phase: enumFromWails(workflow.phase, WorkflowActivityPhase, `${operation}.workflow.phase`),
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
						status: enumFromWails(wait.status, WorkflowWaitStatus, `${operation}.wait.status`),
						resolution: optionalEnum(wait.resolution, WorkflowWaitResolution, `${operation}.wait.resolution`),
						error:
							wait.error === null || wait.error === undefined
								? undefined
								: sanitizedErrorFromWails(wait.error, `${operation}.wait.error`),
					},
	} as WorkflowActivity;
}

function waitResolutionIntentFromWails(value: unknown, operation: string): Record<string, unknown> {
	const intent = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...intent,
		resolution: enumFromWails(intent.resolution, WorkflowWaitResolution, `${operation}.resolution`),
	};
}

function executionFromWails(value: unknown, operation: string): WorkflowExecution {
	const execution = requiredObject<Record<string, unknown>>(value, operation);
	const effects =
		execution.effects === null || execution.effects === undefined
			? undefined
			: (wailsObjectArrayOrEmpty(execution.effects, `${operation}.effects`).map((effect, index) =>
					effectRecordFromWails(effect, `${operation}.effects[${index}]`)
				) as WorkflowEffectRecord[]);

	return {
		...execution,
		state: enumFromWails(execution.state, WorkflowExecutionState, `${operation}.state`),
		lifetime: optionalEnum(execution.lifetime, WorkflowExecutionChildLifetime, `${operation}.lifetime`),
		childBudget: requiredObject<WorkflowExecutionBudget>(execution.childBudget, `${operation}.childBudget`),
		budget: requiredObject<WorkflowExecutionBudget>(execution.budget, `${operation}.budget`),
		usage: requiredObject<WorkflowExecutionBudgetUsage>(execution.usage, `${operation}.usage`),
		cleanup: requiredObject<WorkflowCleanupState>(execution.cleanup, `${operation}.cleanup`),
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
		controls: requiredObject<WorkflowExecutionControls>(execution.controls, `${operation}.controls`),
		outcome:
			execution.outcome === null || execution.outcome === undefined
				? undefined
				: executionOutcomeFromWails(execution.outcome, `${operation}.outcome`),
	} as WorkflowExecution;
}

export function workflowSessionExecutionFromWails(value: unknown, operation: string): WorkflowExecution {
	return executionFromWails(value, operation);
}

function workflowStepOutcomesFromWails(value: unknown, operation: string): WorkflowStepOutcomeProjection[] {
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
							WorkflowStepOutcomeStatus,
							`${operation}[${index}].outcomes[${outcomeIndex}].status`
						),
						effectState: optionalEnum(
							current.effectState,
							WorkflowEffectState,
							`${operation}[${index}].outcomes[${outcomeIndex}].effectState`
						),
						error:
							current.error === null || current.error === undefined
								? undefined
								: sanitizedErrorFromWails(current.error, `${operation}[${index}].outcomes[${outcomeIndex}].error`),
						receipt:
							current.receipt === null || current.receipt === undefined
								? undefined
								: externalReceiptFromWails(current.receipt, `${operation}[${index}].outcomes[${outcomeIndex}].receipt`),
					};
				}
			),
		} as WorkflowStepOutcomeProjection;
	});
}

function workflowSubmissionFromWails(value: unknown, operation: string): Record<string, unknown> {
	const submission = requiredObject<Record<string, unknown>>(value, operation);
	const preparedInput = optionalObject(submission.preparedInput, `${operation}.preparedInput`);

	if (preparedInput !== undefined) {
		assertSessionTurnOwnerEnumContract(preparedInput.owner, `${operation}.preparedInput.owner`);
		assertSessionConfigurationEnumContract(preparedInput.defaults, `${operation}.preparedInput.defaults`);
	}

	return {
		...submission,
		state: enumFromWails(submission.state, SessionWorkflowSubmissionState, `${operation}.state`),
		preparedInput:
			preparedInput === undefined
				? undefined
				: {
						...preparedInput,
						current: sessionConversationMessageFromWails(preparedInput.current, `${operation}.preparedInput.current`),
					},
		error:
			submission.error === null || submission.error === undefined
				? undefined
				: sanitizedErrorFromWails(submission.error, `${operation}.error`),
	};
}

function workflowConversationPublicationFromWails(value: unknown, operation: string): Record<string, unknown> {
	const publication = requiredObject<Record<string, unknown>>(value, operation);
	const source = requiredObject<Record<string, unknown>>(publication.source, `${operation}.source`);

	assertSessionTurnOwnerEnumContract(source.owner, `${operation}.source.owner`);

	return {
		...publication,
		state: enumFromWails(publication.state, SessionWorkflowPublicationState, `${operation}.state`),
		source,
		messages: wailsObjectArrayOrEmpty(publication.messages, `${operation}.messages`).map((message, index) =>
			sessionConversationMessageFromWails(message, `${operation}.messages[${index}]`)
		),
		error:
			publication.error === null || publication.error === undefined
				? undefined
				: sanitizedErrorFromWails(publication.error, `${operation}.error`),
	};
}

export function workflowSessionWorkflowProjectionFromWails(value: unknown, operation: string): WorkflowProjection {
	const projection = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...projection,
		activities: wailsObjectArrayOrEmpty(projection.activities, `${operation}.activities`).map((activity, index) =>
			activityFromWails(activity, `${operation}.activities[${index}]`)
		),
		executions: wailsObjectArrayOrEmpty(projection.executions, `${operation}.executions`).map((execution, index) =>
			executionFromWails(execution, `${operation}.executions[${index}]`)
		),
		stepOutcomes: workflowStepOutcomesFromWails(projection.stepOutcomes, `${operation}.stepOutcomes`),
	} as WorkflowProjection;
}

export function workflowSessionFromWails(value: unknown, operation: string): WorkflowSession {
	const session = requiredObject<Record<string, unknown>>(value, operation);
	const base = sessionFromWails(session.base, `${operation}.base`);

	return {
		...session,
		base,
		timeline: optionalArray(session.timeline, `${operation}.timeline`, activityFromWails),
		submissions: optionalArray(session.submissions, `${operation}.submissions`, workflowSubmissionFromWails),
		publications: optionalArray(
			session.publications,
			`${operation}.publications`,
			workflowConversationPublicationFromWails
		),
		executions: optionalArray(session.executions, `${operation}.executions`, executionFromWails),
		triggers: optionalArray(session.triggers, `${operation}.triggers`, triggerRegistrationFromWails),
	} as WorkflowSession;
}

function workflowSessionWorkflowStateFromWails(value: unknown, operation: string): WorkflowState {
	const state = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...state,
		activities: optionalArray(state.activities, `${operation}.activities`, activityFromWails),
		submissions: optionalArray(state.submissions, `${operation}.submissions`, workflowSubmissionFromWails),
		publications: optionalArray(
			state.publications,
			`${operation}.publications`,
			workflowConversationPublicationFromWails
		),
		executions: optionalArray(state.executions, `${operation}.executions`, executionFromWails),
		triggers: optionalArray(state.triggers, `${operation}.triggers`, triggerRegistrationFromWails),
	} as WorkflowState;
}

export function workflowSessionUnifiedSessionSnapshotFromWails(
	value: unknown,
	operation: string
): UnifiedSessionSnapshot {
	const snapshot = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...snapshot,
		base: sessionSnapshotFromWails(snapshot.base, `${operation}.base`),
		workflow: workflowSessionWorkflowProjectionFromWails(snapshot.workflow, `${operation}.workflow`),
	} as UnifiedSessionSnapshot;
}

export function workflowSessionUnifiedTurnSnapshotFromWails(value: unknown, operation: string): UnifiedTurnSnapshot {
	const snapshot = requiredObject<Record<string, unknown>>(value, operation);

	return {
		base: sessionTurnSnapshotFromWails(snapshot.base, `${operation}.base`),
		workflow: snapshot.workflow as WorkflowTurnProvenance[] | undefined,
	};
}

export function workflowSessionConversationProjectionFromWails(
	value: unknown,
	operation: string
): ConversationProjection {
	return sessionConversationProjectionFromWails(value, operation);
}

function workflowSessionPreparationFailureFromWails(
	value: unknown,
	operation: string
): WorkflowSessionPreparationFailure {
	const failure = requiredObject<Record<string, unknown>>(value, operation);
	const resolution = requiredObject(failure.resolution, `${operation}.resolution`);

	assertSessionOperationResolutionSummaryEnumContract(resolution, `${operation}.resolution`);

	return {
		code: failure.code,
		message: failure.message,
		resolution,
	} as WorkflowSessionPreparationFailure;
}

export function workflowSessionRuntimeCommandReceiptFromWails(
	value: unknown,
	operation: string
): WorkflowSessionCommandReceipt {
	const receipt = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...receipt,
		rejection:
			receipt.rejection === null || receipt.rejection === undefined
				? undefined
				: commandRejectionFromWails(receipt.rejection, `${operation}.rejection`),
		preparationFailure:
			receipt.preparationFailure === null || receipt.preparationFailure === undefined
				? undefined
				: workflowSessionPreparationFailureFromWails(receipt.preparationFailure, `${operation}.preparationFailure`),
	} as WorkflowSessionCommandReceipt;
}

export function workflowSessionExecutionListFromWails(value: unknown, operation: string): WorkflowExecutionListItem[] {
	return wailsObjectArrayOrEmpty(value, operation).map((rawItem, index) => {
		const item = requiredObject<Record<string, unknown>>(rawItem, `${operation}[${index}]`);

		return {
			...item,
			state: enumFromWails(item.state, WorkflowExecutionState, `${operation}[${index}].state`),
			outcome:
				item.outcome === null || item.outcome === undefined
					? undefined
					: executionOutcomeFromWails(item.outcome, `${operation}[${index}].outcome`),
		} as WorkflowExecutionListItem;
	});
}

export function workflowSessionSemanticSessionExportFromWails(
	value: unknown,
	operation: string
): SemanticSessionExport {
	const exported = requiredObject<Record<string, unknown>>(value, operation);

	return {
		base: sessionFromWails(exported.base, `${operation}.base`),
		workflow:
			exported.workflow === null || exported.workflow === undefined
				? undefined
				: workflowSessionWorkflowStateFromWails(exported.workflow, `${operation}.workflow`),
	};
}
function workflowCatalogOptionFromWails(value: unknown, operation: string): WorkflowCatalogOption {
	const option = requiredObject<Record<string, unknown>>(value, operation);
	const availability = enumFromWails(option.availability, WorkflowOptionAvailability, `${operation}.availability`);

	return {
		...option,
		availability,
	} as WorkflowCatalogOption;
}

export function workflowSessionCatalogOptionsFromWails(value: unknown, operation: string): WorkflowCatalogOption[] {
	return wailsObjectArrayOrEmpty(value, operation).map((option, index) =>
		workflowCatalogOptionFromWails(option, `${operation}[${index}]`)
	);
}

export function workflowSessionEntryDescriptionFromWails(value: unknown, operation: string): WorkflowEntryDescription {
	const entry = requiredObject<Record<string, unknown>>(value, operation);
	const input = optionalObject(entry.input, `${operation}.input`);

	return {
		workflow: entry.workflow as WorkflowCatalogOption,
		input: input as WorkflowEntryInput | undefined,
		participants: wailsObjectArrayOrEmpty(entry.participants, `${operation}.participants`).map((item, index) => {
			const participant = requiredObject<Record<string, unknown>>(item, `${operation}.participants[${index}]`);
			const kind = enumFromWails(participant.kind, WorkflowParticipantKind, `${operation}.participants[${index}].kind`);

			return {
				key: participant.key,
				displayName: participant.displayName,
				description: participant.description,
				kind,
				replaceable: participant.replaceable,
			};
		}) as WorkflowEntryParticipant[],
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
				WorkflowAttachmentDestinationKind,
				`${operation}.attachmentDestinations[${index}].kind`
			);

			return {
				key: destination.key,
				displayName: destination.displayName,
				description: destination.description,
				kind,
				default: destination.default,
			};
		}) as WorkflowEntryAttachmentDestination[],
		triggers: entry.triggers as WorkflowEntryTrigger[],
	};
}

function sessionRuntimeEventFromWails(value: unknown, operation: string): SessionRuntimeEvent {
	const event = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...event,
		kind: enumFromWails(event.kind, SessionRuntimeEventKind, `${operation}.kind`),
	} as SessionRuntimeEvent;
}

function workflowRuntimeEventFromWails(value: unknown, operation: string): WorkflowRuntimeEvent {
	const event = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...event,
		kind: enumFromWails(event.kind, WorkflowRuntimeEventKind, `${operation}.kind`),
	} as WorkflowRuntimeEvent;
}

export function workflowSessionEventFromWails(value: unknown, operation: string): WorkflowSessionEvent {
	const envelope = requiredObject<Record<string, unknown>>(value, operation);
	const owner = enumFromWails(envelope.owner, WorkflowSessionEventOwner, `${operation}.owner`);
	const sessionID = envelope.sessionID as string;

	if (owner === WorkflowSessionEventOwner.Base) {
		return {
			owner,
			sessionID,
			base: sessionRuntimeEventFromWails(envelope.base, `${operation}.base`),
		};
	}

	return {
		owner,
		sessionID,
		workflow: workflowRuntimeEventFromWails(envelope.workflow, `${operation}.workflow`),
	};
}

export function workflowSessionDirectToolResponseFromWails(value: unknown, operation: string): DirectToolResponse {
	return directToolResponseFromWails(value, operation);
}

export function workflowSessionPreparationSummaryFromWails(
	value: unknown,
	operation: string
): WorkflowPreparationSummary {
	const summary = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...summary,
		entry: workflowSessionEntryDescriptionFromWails(summary.entry, `${operation}.entry`),
		participants: wailsObjectArrayOrEmpty(summary.participants, `${operation}.participants`).map((item, index) => {
			const participant = requiredObject<Record<string, unknown>>(item, `${operation}.participants[${index}]`);
			const kind = enumFromWails(participant.kind, WorkflowParticipantKind, `${operation}.participants[${index}].kind`);

			return {
				key: participant.key,
				displayName: participant.displayName,
				kind,
				modelDisplayName: participant.modelDisplayName,
				modelSource: participant.modelSource,
			};
		}) as WorkflowPreparationParticipant[],
		diagnostics: optionalArray(summary.diagnostics, `${operation}.diagnostics`, (item, field) => {
			const diagnostic = requiredObject<Record<string, unknown>>(item, field);
			const severity = enumFromWails(diagnostic.severity, WorkflowPreparationSeverity, `${field}.severity`);

			return {
				code: diagnostic.code,
				message: diagnostic.message,
				severity,
			};
		}) as WorkflowPreparationDiagnostic[],
	} as WorkflowPreparationSummary;
}
