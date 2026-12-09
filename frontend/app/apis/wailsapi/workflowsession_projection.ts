import type { ConversationProjection, SessionRuntimeEvent } from '@/spec/session_base';
import type { SessionArtifactSelection } from '@/spec/session_base_core';
import type { DirectToolResponse } from '@/spec/session_base_tool';
import type {
	SemanticSessionExport,
	WorkflowExecutionListItem,
	WorkflowSessionListItem,
	WorkflowSessionPage,
} from '@/spec/session_store';
import type {
	SessionWorkflowCommandRejection,
	SessionWorkflowTurnProvenance,
	UnifiedSessionSnapshot,
	UnifiedTurnSnapshot,
	WorkflowActivity,
	WorkflowAttempt,
	WorkflowChannelForward,
	WorkflowChannelLog,
	WorkflowChannelMessage,
	WorkflowCleanupState,
	WorkflowCommandReceipt,
	WorkflowCommandRecord,
	WorkflowCompletedOperationFacts,
	WorkflowEffectContract,
	WorkflowEffectRecord,
	WorkflowExecution,
	WorkflowExecutionBudget,
	WorkflowExecutionBudgetUsage,
	WorkflowExecutionControls,
	WorkflowExecutionOutcome,
	WorkflowExecutionSignal,
	WorkflowExternalReceipt,
	WorkflowJoinBoundary,
	WorkflowOperationTargetFacts,
	WorkflowProgramFrame,
	WorkflowProjection,
	WorkflowResourceLease,
	WorkflowRuntimeEvent,
	WorkflowSanitizedError,
	WorkflowSemanticBinding,
	WorkflowSession,
	WorkflowSessionCommandReceipt,
	WorkflowSessionEvent,
	WorkflowSessionPreparationFailure,
	WorkflowSessionSelection,
	WorkflowState,
	WorkflowStepOutcomeProjection,
	WorkflowTriggerOccurrence,
	WorkflowTriggerRegistration,
	WorkflowWait,
	WorkflowWaitRequest,
	WorkflowWorkItem,
} from '@/spec/session_workflow';
import type {
	WorkflowCatalogOption,
	WorkflowEntryDescription,
	WorkflowPreparationSummary,
	WorkflowSelectionRequest,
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
	WorkflowWorkItemID,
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

function workflowWorkItemIDFromWails(value: unknown, field: string): WorkflowWorkItemID {
	return enumFromWails(value, WorkflowWorkItemID, field);
}

function optionalWorkflowWorkItemIDFromWails(value: unknown, field: string): WorkflowWorkItemID | undefined {
	if (value === null || value === undefined) {
		return undefined;
	}

	return workflowWorkItemIDFromWails(value, field);
}

function optionalWorkflowWorkItemIDsFromWails(value: unknown, field: string): WorkflowWorkItemID[] | undefined {
	if (value === null || value === undefined) {
		return undefined;
	}

	return wailsArrayOrEmpty(value, field).map((item, index) => workflowWorkItemIDFromWails(item, `${field}[${index}]`));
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
		code: requireWailsString(error.code, `${operation}.code`),
		message: requireWailsString(error.message, `${operation}.message`),
		category: optionalEnum(error.category, WorkflowErrorCategory, `${operation}.category`),
		effectState: optionalEnum(error.effectState, WorkflowEffectState, `${operation}.effectState`),
		causes: optionalArray(error.causes, `${operation}.causes`, sanitizedErrorFromWails),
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
		ports: optionalArray(intent.ports, `${operation}.ports`, portPlanFromWails),
	};
}

function forkBoundaryFromWails(value: unknown, operation: string): Record<string, unknown> {
	const fork = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...fork,
		workItemID: workflowWorkItemIDFromWails(fork.workItemID, `${operation}.workItemID`),
		frames: wailsObjectArrayOrEmpty(fork.frames, `${operation}.frames`).map((frame, index) =>
			programFrameIntentFromWails(frame, `${operation}.frames[${index}]`)
		),
	};
}

function commandRejectionFromWails(value: unknown, operation: string): SessionWorkflowCommandRejection {
	const rejection = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...rejection,
		code: enumFromWails(rejection.code, WorkflowSessionCommandRejectionCode, `${operation}.code`),
		owner: enumFromWails(rejection.owner, WorkflowSessionCommandRejectionOwner, `${operation}.owner`),
		message: requireWailsString(rejection.message, `${operation}.message`),
		retryable:
			rejection.retryable === null || rejection.retryable === undefined
				? undefined
				: requireWailsBoolean(rejection.retryable, `${operation}.retryable`),
	} as SessionWorkflowCommandRejection;
}

function effectContractFromWails(value: unknown, operation: string): WorkflowEffectContract {
	const effect = requiredObject<Record<string, unknown>>(value, operation);

	return {
		kind: enumFromWails(effect.kind, WorkflowEffectKind, `${operation}.kind`),
		idempotencyKey: optionalWailsString(effect.idempotencyKey, `${operation}.idempotencyKey`),
		keyedNative:
			effect.keyedNative === null || effect.keyedNative === undefined
				? undefined
				: requireWailsBoolean(effect.keyedNative, `${operation}.keyedNative`),
		reconcile:
			effect.reconcile === null || effect.reconcile === undefined
				? undefined
				: requireWailsBoolean(effect.reconcile, `${operation}.reconcile`),
		compensate:
			effect.compensate === null || effect.compensate === undefined
				? undefined
				: requireWailsBoolean(effect.compensate, `${operation}.compensate`),
	};
}

function workflowSemanticBindingFromWails(value: unknown, operation: string): WorkflowSemanticBinding {
	const binding = requiredObject<Record<string, unknown>>(value, operation);

	return {
		version: requireWailsString(binding.version, `${operation}.version`),
		artifacts:
			binding.artifacts === null || binding.artifacts === undefined
				? undefined
				: wailsObjectArrayOrEmpty(binding.artifacts, `${operation}.artifacts`).map((rawArtifact, index) => {
						const artifact = requiredObject<Record<string, unknown>>(rawArtifact, `${operation}.artifacts[${index}]`);

						return {
							rootID: requireWailsString(artifact.rootID, `${operation}.artifacts[${index}].rootID`),
							artifactID: requireWailsString(artifact.artifactID, `${operation}.artifacts[${index}].artifactID`),
							revision: requireWailsFiniteNumber(artifact.revision, `${operation}.artifacts[${index}].revision`),
							digest: requireWailsString(artifact.digest, `${operation}.artifacts[${index}].digest`),
						};
					}),
		targetFingerprint: requireWailsString(binding.targetFingerprint, `${operation}.targetFingerprint`),
		boundAt: requireWailsString(binding.boundAt, `${operation}.boundAt`),
	};
}

function workflowOperationTargetFactsFromWails(value: unknown, operation: string): WorkflowOperationTargetFacts {
	const target = requiredObject<Record<string, unknown>>(value, operation);

	return {
		name: requireWailsString(target.name, `${operation}.name`),
		workItemType: enumFromWails(target.workItemType, WorkflowWorkItemType, `${operation}.workItemType`),
		binding:
			target.binding === null || target.binding === undefined
				? undefined
				: workflowSemanticBindingFromWails(target.binding, `${operation}.binding`),
	};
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

	const completion = optionalObject(request.completion, `${operation}.completion`);

	return {
		...projectedRequest,
		kind: enumFromWails(request.kind, WorkflowWaitKind, `${operation}.kind`),
		allowedResolutions: wailsArrayOrEmpty(request.allowedResolutions, `${operation}.allowedResolutions`).map(
			(resolution, index) =>
				enumFromWails(resolution, WorkflowWaitResolution, `${operation}.allowedResolutions[${index}]`)
		),
		completion:
			completion === undefined
				? undefined
				: {
						...completion,
						workItemID: optionalWorkflowWorkItemIDFromWails(
							completion.workItemID,
							`${operation}.completion.workItemID`
						),
					},
	} as WorkflowWaitRequest;
}

function waitFromWails(value: unknown, operation: string): WorkflowWait {
	const wait = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...wait,
		workItemID: workflowWorkItemIDFromWails(wait.workItemID, `${operation}.workItemID`),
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
		workItemID: workflowWorkItemIDFromWails(attempt.workItemID, `${operation}.workItemID`),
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

function completionHandleFromWails(value: unknown, operation: string): Record<string, unknown> {
	const completion = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...completion,
		workItemID: optionalWorkflowWorkItemIDFromWails(completion.workItemID, `${operation}.workItemID`),
	};
}

function workflowOperationFactsFromWails(value: unknown, operation: string): Record<string, unknown> {
	const facts = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...facts,
		workItemID: workflowWorkItemIDFromWails(facts.workItemID, `${operation}.workItemID`),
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
			completion: completionHandleFromWails(childCall.completion, `${operation}.childCall.completion`),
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
			originalWorkItemID: workflowWorkItemIDFromWails(
				compensation.originalWorkItemID,
				`${operation}.compensation.originalWorkItemID`
			),
		};
	}

	const reconciliation = optionalObject(input.reconciliation, `${operation}.reconciliation`);
	if (reconciliation !== undefined) {
		output.reconciliation = {
			...reconciliation,
			originalWorkItemID: workflowWorkItemIDFromWails(
				reconciliation.originalWorkItemID,
				`${operation}.reconciliation.originalWorkItemID`
			),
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
	const projectedItem = { ...item };
	delete projectedItem.effectPlan;

	return {
		...projectedItem,
		id: workflowWorkItemIDFromWails(item.id, `${operation}.id`),
		frameID: requireWailsString(item.frameID, `${operation}.frameID`),
		originWorkItemID: optionalWorkflowWorkItemIDFromWails(item.originWorkItemID, `${operation}.originWorkItemID`),
		dependencies: optionalWorkflowWorkItemIDsFromWails(item.dependencies, `${operation}.dependencies`),
		type: enumFromWails(item.type, WorkflowWorkItemType, `${operation}.type`),
		state: enumFromWails(item.state, WorkflowWorkItemState, `${operation}.state`),
		effect: effectContractFromWails(item.effect, `${operation}.effect`),
		effectState: optionalEnum(item.effectState, WorkflowEffectState, `${operation}.effectState`),
		automatic: requireWailsBoolean(item.automatic, `${operation}.automatic`),
		requested: requireWailsBoolean(item.requested, `${operation}.requested`),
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
												: wailsArrayOrEmpty(retryMatch.categories, `${operation}.retry.match.categories`).map(
														(category, index) =>
															enumFromWails(
																category,
																WorkflowErrorCategory,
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
																WorkflowEffectState,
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
						reason: enumFromWails(resourceWait.reason, WorkflowResourceWaitReason, `${operation}.resourceWait.reason`),
					},
		ports: optionalArray(item.ports, `${operation}.ports`, portPlanFromWails),
		input: workItemInputFromWails(item.input, `${operation}.input`),
		createdAt: requireWailsString(item.createdAt, `${operation}.createdAt`),
		consumedByWorkItemID: optionalWorkflowWorkItemIDFromWails(
			item.consumedByWorkItemID,
			`${operation}.consumedByWorkItemID`
		),
		updatedAt: requireWailsString(item.updatedAt, `${operation}.updatedAt`),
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

function workflowProgramFrameJoinFromWails(value: unknown, operation: string): WorkflowJoinBoundary {
	const join = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...join,
		workItemID: workflowWorkItemIDFromWails(join.workItemID, `${operation}.workItemID`),
	} as WorkflowJoinBoundary;
}

function programFrameFromWails(value: unknown, operation: string): WorkflowProgramFrame {
	const frame = requiredObject<Record<string, unknown>>(value, operation);
	const fork = optionalObject(frame.fork, `${operation}.fork`);

	return {
		...frame,
		lifetime: optionalEnum(frame.lifetime, WorkflowChildFrameLifetime, `${operation}.lifetime`),
		status: enumFromWails(frame.status, WorkflowProgramFrameState, `${operation}.status`),
		portDelivery: optionalEnum(frame.portDelivery, WorkflowFramePortDeliveryMode, `${operation}.portDelivery`),
		ports: optionalArray(frame.ports, `${operation}.ports`, portPlanFromWails),
		fork: fork === undefined ? undefined : forkBoundaryFromWails(fork, `${operation}.fork`),
		joins: optionalArray(frame.joins, `${operation}.joins`, workflowProgramFrameJoinFromWails),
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
		originalWorkItemID: workflowWorkItemIDFromWails(facts.originalWorkItemID, `${operation}.originalWorkItemID`),
		originalAttemptID: requireWailsString(facts.originalAttemptID, `${operation}.originalAttemptID`),
		originalFrameID: requireWailsString(facts.originalFrameID, `${operation}.originalFrameID`),
		effectID: requireWailsString(facts.effectID, `${operation}.effectID`),
		target: workflowOperationTargetFactsFromWails(facts.target, `${operation}.target`),
		effect: effectContractFromWails(facts.effect, `${operation}.effect`),
		effectState: enumFromWails(facts.effectState, WorkflowEffectState, `${operation}.effectState`),
		input: facts.input,
		output: facts.output,
		idempotencyKey: requireWailsString(facts.idempotencyKey, `${operation}.idempotencyKey`),
		compensationWorkItemID: workflowWorkItemIDFromWails(
			facts.compensationWorkItemID,
			`${operation}.compensationWorkItemID`
		),
		compensationFrameID: requireWailsString(facts.compensationFrameID, `${operation}.compensationFrameID`),
		receipt:
			facts.receipt === null || facts.receipt === undefined
				? undefined
				: externalReceiptFromWails(facts.receipt, `${operation}.receipt`),
	} satisfies WorkflowCompletedOperationFacts;
}

function effectRecordFromWails(value: unknown, operation: string): WorkflowEffectRecord {
	const effect = requiredObject<Record<string, unknown>>(value, operation);
	const projectedEffect = { ...effect };
	delete projectedEffect.compensation;

	return {
		...projectedEffect,
		originalWorkItemID: workflowWorkItemIDFromWails(effect.originalWorkItemID, `${operation}.originalWorkItemID`),
		dependencies: optionalWorkflowWorkItemIDsFromWails(effect.dependencies, `${operation}.dependencies`),
		completed: completedOperationFactsFromWails(effect.completed, `${operation}.completed`),
		compensationWorkItemID: optionalWorkflowWorkItemIDFromWails(
			effect.compensationWorkItemID,
			`${operation}.compensationWorkItemID`
		),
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

function executionSignalFromWails(value: unknown, operation: string): WorkflowExecutionSignal {
	const signal = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...signal,
		ownerWorkItemID: optionalWorkflowWorkItemIDFromWails(signal.ownerWorkItemID, `${operation}.ownerWorkItemID`),
	} as WorkflowExecutionSignal;
}

function channelMessageFromWails(value: unknown, operation: string): WorkflowChannelMessage {
	const message = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...message,
		ownerWorkItemID: optionalWorkflowWorkItemIDFromWails(message.ownerWorkItemID, `${operation}.ownerWorkItemID`),
	} as WorkflowChannelMessage;
}

function channelLogFromWails(value: unknown, operation: string): WorkflowChannelLog {
	const channel = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...channel,
		messages: wailsObjectArrayOrEmpty(channel.messages, `${operation}.messages`).map((message, index) =>
			channelMessageFromWails(message, `${operation}.messages[${index}]`)
		),
	} as WorkflowChannelLog;
}

function channelForwardFromWails(value: unknown, operation: string): WorkflowChannelForward {
	const forward = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...forward,
		receivingWorkItemID: optionalWorkflowWorkItemIDFromWails(
			forward.receivingWorkItemID,
			`${operation}.receivingWorkItemID`
		),
	} as WorkflowChannelForward;
}

function resourceLeaseFromWails(value: unknown, operation: string): WorkflowResourceLease {
	const lease = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...lease,
		workItemID: optionalWorkflowWorkItemIDFromWails(lease.workItemID, `${operation}.workItemID`),
	} as WorkflowResourceLease;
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
		workItemID: optionalWorkflowWorkItemIDFromWails(activity.workItemID, `${operation}.workItemID`),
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
		receipt: workflowCommandReceiptFromWails(intent.receipt, `${operation}.receipt`),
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
		id: requireWailsString(execution.id, `${operation}.id`),
		sessionID: requireWailsString(execution.sessionID, `${operation}.sessionID`),
		revision: requireWailsFiniteNumber(execution.revision, `${operation}.revision`),
		state: enumFromWails(execution.state, WorkflowExecutionState, `${operation}.state`),
		createdAt: requireWailsString(execution.createdAt, `${operation}.createdAt`),
		updatedAt: requireWailsString(execution.updatedAt, `${operation}.updatedAt`),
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
		signals: optionalArray(execution.signals, `${operation}.signals`, executionSignalFromWails),
		channels: optionalArray(execution.channels, `${operation}.channels`, channelLogFromWails),
		channelForwards: optionalArray(execution.channelForwards, `${operation}.channelForwards`, channelForwardFromWails),
		resourceLeases: optionalArray(execution.resourceLeases, `${operation}.resourceLeases`, resourceLeaseFromWails),
		eventSequence: requireWailsFiniteNumber(execution.eventSequence, `${operation}.eventSequence`),
		outcome:
			execution.outcome === null || execution.outcome === undefined
				? undefined
				: executionOutcomeFromWails(execution.outcome, `${operation}.outcome`),
	} satisfies WorkflowExecution;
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

export function workflowSessionFromWails(value: unknown, operation: string): WorkflowSession {
	const session = requiredObject<Record<string, unknown>>(value, operation);
	const base = sessionFromWails(session.base, `${operation}.base`);

	return {
		...session,
		base,
		workflowInitialized: requireWailsBoolean(session.workflowInitialized, `${operation}.workflowInitialized`),
		workflowRevision: requireWailsFiniteNumber(session.workflowRevision, `${operation}.workflowRevision`),
		workflowUpdatedAt: requireWailsString(session.workflowUpdatedAt, `${operation}.workflowUpdatedAt`),
		workflowSelection:
			session.workflowSelection === null || session.workflowSelection === undefined
				? undefined
				: sessionWorkflowSelectionFromWails(session.workflowSelection, `${operation}.workflowSelection`),
		timeline: optionalArray(session.timeline, `${operation}.timeline`, activityFromWails),
		submissions: optionalArray(session.submissions, `${operation}.submissions`, workflowSubmissionFromWails),
		publications: optionalArray(
			session.publications,
			`${operation}.publications`,
			workflowConversationPublicationFromWails
		),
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
	} as WorkflowSession;
}

function workflowSessionWorkflowStateFromWails(value: unknown, operation: string): WorkflowState {
	const state = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...state,
		workflowInitialized: requireWailsBoolean(state.workflowInitialized, `${operation}.workflowInitialized`),
		revision: requireWailsFiniteNumber(state.revision, `${operation}.revision`),
		workflowSelection:
			state.workflowSelection === null || state.workflowSelection === undefined
				? undefined
				: sessionWorkflowSelectionFromWails(state.workflowSelection, `${operation}.workflowSelection`),
		activities: optionalArray(state.activities, `${operation}.activities`, activityFromWails),
		submissions: optionalArray(state.submissions, `${operation}.submissions`, workflowSubmissionFromWails),
		publications: optionalArray(
			state.publications,
			`${operation}.publications`,
			workflowConversationPublicationFromWails
		),
		executions: optionalArray(state.executions, `${operation}.executions`, executionFromWails),
		triggers: optionalArray(state.triggers, `${operation}.triggers`, triggerRegistrationFromWails),
		eventSequence: requireWailsFiniteNumber(state.eventSequence, `${operation}.eventSequence`),
		commands:
			state.commands === null || state.commands === undefined
				? undefined
				: wailsObjectArrayOrEmpty(state.commands, `${operation}.commands`).map((command, index) =>
						workflowSessionWorkflowCommandRecordFromWails(command, `${operation}.commands[${index}]`)
					),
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
		ready: requireWailsBoolean(snapshot.ready, `${operation}.ready`),
		baseEventSequence: requireWailsFiniteNumber(snapshot.baseEventSequence, `${operation}.baseEventSequence`),
		workflowEventSequence: requireWailsFiniteNumber(
			snapshot.workflowEventSequence,
			`${operation}.workflowEventSequence`
		),
	} as UnifiedSessionSnapshot;
}

function workflowTurnProvenanceFromWails(value: unknown, operation: string): SessionWorkflowTurnProvenance {
	const provenance = requiredObject<Record<string, unknown>>(value, operation);

	return {
		...provenance,
		workItemID: workflowWorkItemIDFromWails(provenance.workItemID, `${operation}.workItemID`),
	} as SessionWorkflowTurnProvenance;
}

export function workflowSessionUnifiedTurnSnapshotFromWails(value: unknown, operation: string): UnifiedTurnSnapshot {
	const snapshot = requiredObject<Record<string, unknown>>(value, operation);

	return {
		base: sessionTurnSnapshotFromWails(snapshot.base, `${operation}.base`),
		workflow:
			snapshot.workflow === null || snapshot.workflow === undefined
				? undefined
				: wailsObjectArrayOrEmpty(snapshot.workflow, `${operation}.workflow`).map((provenance, index) =>
						workflowTurnProvenanceFromWails(provenance, `${operation}.workflow[${index}]`)
					),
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
		code: requireWailsString(failure.code, `${operation}.code`),
		message: requireWailsString(failure.message, `${operation}.message`),
		resolution,
	} as WorkflowSessionPreparationFailure;
}

export function workflowSessionRuntimeCommandReceiptFromWails(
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
		committed: requireWailsBoolean(receipt.committed, `${operation}.committed`),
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
		waitIDs: stringArrayFromWails(receipt.waitIDs, `${operation}.waitIDs`),
		activityIDs: stringArrayFromWails(receipt.activityIDs, `${operation}.activityIDs`),
		workItemIDs: optionalWorkflowWorkItemIDsFromWails(receipt.workItemIDs, `${operation}.workItemIDs`),
		appInstanceIDs: stringArrayFromWails(receipt.appInstanceIDs, `${operation}.appInstanceIDs`),
		workflowEventSequence:
			receipt.workflowEventSequence === null || receipt.workflowEventSequence === undefined
				? undefined
				: requireWailsFiniteNumber(receipt.workflowEventSequence, `${operation}.workflowEventSequence`),
		messageIDs: stringArrayFromWails(receipt.messageIDs, `${operation}.messageIDs`),
		preparationFailure:
			receipt.preparationFailure === null || receipt.preparationFailure === undefined
				? undefined
				: workflowSessionPreparationFailureFromWails(receipt.preparationFailure, `${operation}.preparationFailure`),
		message: optionalWailsString(receipt.message, `${operation}.message`),
	};
}

function workflowSessionWorkflowCommandRecordFromWails(value: unknown, operation: string): WorkflowCommandRecord {
	const record = requiredObject<Record<string, unknown>>(value, operation);

	return {
		id: requireWailsString(record.id, `${operation}.id`),
		fingerprint: requireWailsString(record.fingerprint, `${operation}.fingerprint`),
		receipt: workflowCommandReceiptFromWails(record.receipt, `${operation}.receipt`),
		recordedAt: requireWailsString(record.recordedAt, `${operation}.recordedAt`),
	};
}

export function workflowCommandReceiptFromWails(value: unknown, operation: string): WorkflowCommandReceipt {
	const receipt = requiredObject<Record<string, unknown>>(value, operation);

	return {
		commandID: requireWailsString(receipt.commandID, `${operation}.commandID`),
		accepted: requireWailsBoolean(receipt.accepted, `${operation}.accepted`),
		pending:
			receipt.pending === null || receipt.pending === undefined
				? undefined
				: requireWailsBoolean(receipt.pending, `${operation}.pending`),
		duplicate:
			receipt.duplicate === null || receipt.duplicate === undefined
				? undefined
				: requireWailsBoolean(receipt.duplicate, `${operation}.duplicate`),
		sessionID: optionalWailsString(receipt.sessionID, `${operation}.sessionID`),
		executionID: optionalWailsString(receipt.executionID, `${operation}.executionID`),
		sessionRevision:
			receipt.sessionRevision === null || receipt.sessionRevision === undefined
				? undefined
				: requireWailsFiniteNumber(receipt.sessionRevision, `${operation}.sessionRevision`),
		executionRevision:
			receipt.executionRevision === null || receipt.executionRevision === undefined
				? undefined
				: requireWailsFiniteNumber(receipt.executionRevision, `${operation}.executionRevision`),
		activityIDs: stringArrayFromWails(receipt.activityIDs, `${operation}.activityIDs`),
		workItemIDs: optionalWorkflowWorkItemIDsFromWails(receipt.workItemIDs, `${operation}.workItemIDs`),
		messageIDs: stringArrayFromWails(receipt.messageIDs, `${operation}.messageIDs`),
		waitIDs: stringArrayFromWails(receipt.waitIDs, `${operation}.waitIDs`),
		appInstanceIDs: stringArrayFromWails(receipt.appInstanceIDs, `${operation}.appInstanceIDs`),
		message: optionalWailsString(receipt.message, `${operation}.message`),
	};
}

export function workflowSessionSessionPageFromWails(value: unknown, operation: string): WorkflowSessionPage {
	const page = requiredObject<Record<string, unknown>>(value, operation);

	return {
		items: wailsObjectArrayOrEmpty(page.items, `${operation}.items`).map((rawItem, index): WorkflowSessionListItem => {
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
	} satisfies WorkflowSessionPage;
}

export function workflowSessionExecutionListFromWails(value: unknown, operation: string): WorkflowExecutionListItem[] {
	return wailsObjectArrayOrEmpty(value, operation).map((rawItem, index) => {
		const item = requiredObject<Record<string, unknown>>(rawItem, `${operation}[${index}]`);

		return {
			...item,
			id: requireWailsString(item.id, `${operation}[${index}].id`),
			revision: requireWailsFiniteNumber(item.revision, `${operation}[${index}].revision`),
			state: enumFromWails(item.state, WorkflowExecutionState, `${operation}[${index}].state`),
			outcome:
				item.outcome === null || item.outcome === undefined
					? undefined
					: executionOutcomeFromWails(item.outcome, `${operation}[${index}].outcome`),
			waitCount: requireWailsFiniteNumber(item.waitCount, `${operation}[${index}].waitCount`),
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

function artifactSelectionFromWails(value: unknown, operation: string): SessionArtifactSelection {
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

function sessionWorkflowSelectionFromWails(value: unknown, operation: string) {
	const selection = requiredObject<Record<string, unknown>>(value, operation);
	const requested = workflowSelectionRequestFromWails(selection, operation);

	return {
		workflow: requested.workflow,
		bindings: requested.bindings,
		generation: requireWailsFiniteNumber(selection.generation, `${operation}.generation`),
		updatedAt: requireWailsString(selection.updatedAt, `${operation}.updatedAt`),
	} satisfies WorkflowSessionSelection;
}

function workflowSelectionRequestFromWails(value: unknown, operation: string): WorkflowSelectionRequest {
	const selection = requiredObject<Record<string, unknown>>(value, operation);
	const rawBindings =
		selection.bindings === null || selection.bindings === undefined
			? undefined
			: requiredObject<Record<string, unknown>>(selection.bindings, `${operation}.bindings`);
	const bindings: Record<string, SessionArtifactSelection> = {};

	if (rawBindings !== undefined) {
		for (const key of Object.keys(rawBindings)) {
			bindings[key] = artifactSelectionFromWails(rawBindings[key], `${operation}.bindings[${JSON.stringify(key)}]`);
		}
	}

	return {
		workflow: artifactSelectionFromWails(selection.workflow, `${operation}.workflow`),
		...(rawBindings === undefined ? {} : { bindings }),
	} satisfies WorkflowSelectionRequest;
}

function workflowCatalogOptionFromWails(value: unknown, operation: string): WorkflowCatalogOption {
	const option = requiredObject<Record<string, unknown>>(value, operation);
	const availability = enumFromWails(option.availability, WorkflowOptionAvailability, `${operation}.availability`);

	return {
		workflow: artifactSelectionFromWails(option.workflow, `${operation}.workflow`),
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

export function workflowSessionCatalogOptionsFromWails(value: unknown, operation: string): WorkflowCatalogOption[] {
	return wailsObjectArrayOrEmpty(value, operation).map((option, index) =>
		workflowCatalogOptionFromWails(option, `${operation}[${index}]`)
	);
}

export function workflowSessionEntryDescriptionFromWails(value: unknown, operation: string): WorkflowEntryDescription {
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
			const kind = enumFromWails(participant.kind, WorkflowParticipantKind, `${operation}.participants[${index}].kind`);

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
				WorkflowAttachmentDestinationKind,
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
				default:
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

function sessionRuntimeEventFromWails(value: unknown, operation: string): SessionRuntimeEvent {
	const event = requiredObject<Record<string, unknown>>(value, operation);

	return {
		sessionID: requireWailsString(event.sessionID, `${operation}.sessionID`),
		turnID: optionalWailsString(event.turnID, `${operation}.turnID`),
		sequence: requireWailsFiniteNumber(event.sequence, `${operation}.sequence`),
		turnSequence:
			event.turnSequence === null || event.turnSequence === undefined
				? undefined
				: requireWailsFiniteNumber(event.turnSequence, `${operation}.turnSequence`),
		commandID: optionalWailsString(event.commandID, `${operation}.commandID`),
		operationID: optionalWailsString(event.operationID, `${operation}.operationID`),
		toolCallID: optionalWailsString(event.toolCallID, `${operation}.toolCallID`),
		toolAttemptID: optionalWailsString(event.toolAttemptID, `${operation}.toolAttemptID`),
		waitID: optionalWailsString(event.waitID, `${operation}.waitID`),
		kind: enumFromWails(event.kind, SessionRuntimeEventKind, `${operation}.kind`),
		at: requireWailsString(event.at, `${operation}.at`),
		data: event.data,
	};
}

function workflowRuntimeEventFromWails(value: unknown, operation: string): WorkflowRuntimeEvent {
	const event = requiredObject<Record<string, unknown>>(value, operation);

	return {
		sessionID: requireWailsString(event.sessionID, `${operation}.sessionID`),
		executionID: optionalWailsString(event.executionID, `${operation}.executionID`),
		sequence: requireWailsFiniteNumber(event.sequence, `${operation}.sequence`),
		kind: enumFromWails(event.kind, WorkflowRuntimeEventKind, `${operation}.kind`),
		at: requireWailsString(event.at, `${operation}.at`),
	};
}

export function workflowSessionEventFromWails(value: unknown, operation: string): WorkflowSessionEvent {
	const envelope = requiredObject<Record<string, unknown>>(value, operation);
	const owner = enumFromWails(envelope.owner, WorkflowSessionEventOwner, `${operation}.owner`);
	const sessionID = requireWailsString(envelope.sessionID, `${operation}.sessionID`);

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
		entry: workflowSessionEntryDescriptionFromWails(summary.entry, `${operation}.entry`),
		ready: requireWailsBoolean(summary.ready, `${operation}.ready`),
		effectiveModelCount: requireWailsFiniteNumber(summary.effectiveModelCount, `${operation}.effectiveModelCount`),
		participants: wailsObjectArrayOrEmpty(summary.participants, `${operation}.participants`).map((item, index) => {
			const participant = requiredObject<Record<string, unknown>>(item, `${operation}.participants[${index}]`);
			const kind = enumFromWails(participant.kind, WorkflowParticipantKind, `${operation}.participants[${index}].kind`);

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
			const severity = enumFromWails(diagnostic.severity, WorkflowPreparationSeverity, `${field}.severity`);

			return {
				code: requireWailsString(diagnostic.code, `${field}.code`),
				message: requireWailsString(diagnostic.message, `${field}.message`),
				severity,
			};
		}),
	};
}
