import { SessionTurnExecutionMode, SessionTurnOwnerCategory } from '@/spec/session/base';
import {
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
	WorkflowConversationPublicationState,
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
	WorkflowSessionCommandRejectionCode,
	WorkflowSessionCommandRejectionOwner,
	WorkflowStepOutcomeStatus,
	WorkflowSubmissionState,
	WorkflowTriggerKind,
	WorkflowTriggerOccurrenceState,
	WorkflowTriggerRegistrationState,
	WorkflowWaitKind,
	WorkflowWaitResolution,
	WorkflowWaitStatus,
	WorkflowWorkItemState,
	WorkflowWorkItemType,
} from '@/spec/session/workflow';
import {
	WorkflowAttachmentDestinationKind,
	WorkflowOptionAvailability,
	WorkflowParticipantKind,
	WorkflowPreparationSeverity,
} from '@/spec/session/workflow_base';

import type { WailsEnumSchema } from '@/apis/wailsapi/enum_projection';
import {
	arrayField,
	enumField,
	objectField,
	optionalEnumField,
	projectWailsEnumSchema,
} from '@/apis/wailsapi/enum_projection';
import {
	conversationMessageEnumSchema,
	directToolInvocationEnumSchema,
	directToolResponseEnumSchema,
	operationResolutionEnumSchema,
	preparedConversationInputEnumSchema,
	sessionConfigurationEnumSchema,
	sessionEnumSchema,
	sessionSnapshotEnumSchema,
	toolExecutionResultEnumSchema,
	turnSnapshotEnumSchema,
} from '@/apis/wailsapi/session_enum_projection';

const sanitizedErrorFields: Record<string, WailsEnumSchema> = {
	category: optionalEnumField(WorkflowErrorCategory),
	effectState: optionalEnumField(WorkflowEffectState),
};

const sanitizedErrorEnumSchema = objectField(sanitizedErrorFields);
sanitizedErrorFields.causes = arrayField(sanitizedErrorEnumSchema);

const externalReceiptEnumSchema = objectField({
	effectState: optionalEnumField(WorkflowEffectState),
});

const portPlanEnumSchema = objectField({
	direction: enumField(WorkflowPortDirection),
	access: enumField(WorkflowPortAccess),
});

const waitRequestEnumSchema = objectField({
	kind: enumField(WorkflowWaitKind),
	allowedResolutions: arrayField(enumField(WorkflowWaitResolution)),
});

const workflowWaitEnumSchema = objectField({
	status: enumField(WorkflowWaitStatus),
	request: waitRequestEnumSchema,
	resolution: optionalEnumField(WorkflowWaitResolution),
	resolvedBy: objectField({}),
	error: sanitizedErrorEnumSchema,
	resolutionIntent: objectField({
		resolution: enumField(WorkflowWaitResolution),
	}),
});

const workflowActivityEnumSchema = objectField({
	kind: enumField(WorkflowActivityKind),
	visibility: enumField(WorkflowActivityVisibility),
	action: objectField({
		actionKind: optionalEnumField(WorkflowActionKind),
		error: sanitizedErrorEnumSchema,
		receipt: externalReceiptEnumSchema,
	}),
	workflow: objectField({
		phase: enumField(WorkflowActivityPhase),
		error: sanitizedErrorEnumSchema,
	}),
	wait: objectField({
		status: enumField(WorkflowWaitStatus),
		resolution: optionalEnumField(WorkflowWaitResolution),
		error: sanitizedErrorEnumSchema,
	}),
});

const workflowAttemptEnumSchema = objectField({
	state: enumField(WorkflowAttemptState),
	effectState: optionalEnumField(WorkflowEffectState),
	receipt: externalReceiptEnumSchema,
	error: sanitizedErrorEnumSchema,
});

const workflowEffectContractEnumSchema = objectField({
	kind: enumField(WorkflowEffectKind),
});

const workflowOperationTargetEnumSchema = objectField({
	workItemType: enumField(WorkflowWorkItemType),
});

const workflowOperationFactsEnumSchema = objectField({
	target: workflowOperationTargetEnumSchema,
	uncertainty: sanitizedErrorEnumSchema,
});

const workflowCompletedOperationFactsEnumSchema = objectField({
	target: workflowOperationTargetEnumSchema,
	effect: workflowEffectContractEnumSchema,
	effectState: enumField(WorkflowEffectState),
	receipt: externalReceiptEnumSchema,
});

const workflowEffectRecordEnumSchema = objectField({
	completed: workflowCompletedOperationFactsEnumSchema,
	compensationPolicy: enumField(WorkflowCompensationErrorPolicy),
	state: enumField(WorkflowCompensationState),
	receipt: externalReceiptEnumSchema,
	error: sanitizedErrorEnumSchema,
});

const baseTurnAdmissionEnumSchema = objectField({
	owner: objectField({
		category: optionalEnumField(SessionTurnOwnerCategory),
	}),
	policy: objectField({
		mode: optionalEnumField(SessionTurnExecutionMode),
	}),
	defaults: sessionConfigurationEnumSchema,
	history: arrayField(conversationMessageEnumSchema),
	current: conversationMessageEnumSchema,
});

const baseTurnWorkEnumSchema = objectField({
	admission: baseTurnAdmissionEnumSchema,
	reference: objectField({
		controls: arrayField(
			objectField({
				kind: enumField(WorkflowBaseTurnControlKind),
				state: enumField(WorkflowBaseTurnControlState),
			})
		),
		constraintError: sanitizedErrorEnumSchema,
	}),
});

const workflowWorkItemInputEnumSchema = objectField({
	baseTurn: baseTurnWorkEnumSchema,
	tool: objectField({
		invocation: directToolInvocationEnumSchema,
	}),
	join: objectField({
		policy: enumField(WorkflowJoinWorkPolicy),
	}),
	wait: objectField({
		request: waitRequestEnumSchema,
	}),
	reconciliation: objectField({
		operation: workflowOperationFactsEnumSchema,
	}),
});

const workflowWorkItemOutputEnumSchema = objectField({
	tool: toolExecutionResultEnumSchema,
	receipt: externalReceiptEnumSchema,
});

const workflowWorkItemEnumSchema = objectField({
	type: enumField(WorkflowWorkItemType),
	state: enumField(WorkflowWorkItemState),
	effect: workflowEffectContractEnumSchema,
	effectState: optionalEnumField(WorkflowEffectState),
	compensationPolicy: optionalEnumField(WorkflowCompensationErrorPolicy),
	resourceWait: objectField({
		reason: enumField(WorkflowResourceWaitReason),
	}),
	ports: arrayField(portPlanEnumSchema),
	input: workflowWorkItemInputEnumSchema,
	output: workflowWorkItemOutputEnumSchema,
	error: sanitizedErrorEnumSchema,
});

const workflowProgramFrameEnumSchema = objectField({
	lifetime: optionalEnumField(WorkflowChildFrameLifetime),
	status: enumField(WorkflowProgramFrameState),
	ports: arrayField(portPlanEnumSchema),
	portDelivery: optionalEnumField(WorkflowFramePortDeliveryMode),
	portBoundary: optionalEnumField(WorkflowProgramFramePortBoundary),
	receipt: externalReceiptEnumSchema,
	error: sanitizedErrorEnumSchema,
});

const workflowExecutionOutcomeEnumSchema = objectField({
	kind: enumField(WorkflowExecutionOutcomeKind),
	error: sanitizedErrorEnumSchema,
});

const workflowExecutionEnumSchema = objectField({
	state: enumField(WorkflowExecutionState),
	lifetime: optionalEnumField(WorkflowExecutionChildLifetime),
	programFrames: arrayField(workflowProgramFrameEnumSchema),
	workItems: arrayField(workflowWorkItemEnumSchema),
	attempts: arrayField(workflowAttemptEnumSchema),
	effects: arrayField(workflowEffectRecordEnumSchema),
	waits: arrayField(workflowWaitEnumSchema),
	outcome: workflowExecutionOutcomeEnumSchema,
});

const workflowTriggerOccurrenceEnumSchema = objectField({
	state: enumField(WorkflowTriggerOccurrenceState),
	error: sanitizedErrorEnumSchema,
});

const workflowTriggerRegistrationEnumSchema = objectField({
	kind: enumField(WorkflowTriggerKind),
	state: enumField(WorkflowTriggerRegistrationState),
	occurrences: arrayField(workflowTriggerOccurrenceEnumSchema),
});

const workflowSubmissionEnumSchema = objectField({
	preparedInput: preparedConversationInputEnumSchema,
	state: enumField(WorkflowSubmissionState),
	error: sanitizedErrorEnumSchema,
});

const workflowPublicationEnumSchema = objectField({
	messages: arrayField(conversationMessageEnumSchema),
	state: enumField(WorkflowConversationPublicationState),
	error: sanitizedErrorEnumSchema,
});

const workflowStateEnumSchema = objectField({
	submissions: arrayField(workflowSubmissionEnumSchema),
	publications: arrayField(workflowPublicationEnumSchema),
	activities: arrayField(workflowActivityEnumSchema),
	executions: arrayField(workflowExecutionEnumSchema),
	triggers: arrayField(workflowTriggerRegistrationEnumSchema),
});

const workflowSessionEnumSchema = objectField({
	base: sessionEnumSchema,
	submissions: arrayField(workflowSubmissionEnumSchema),
	publications: arrayField(workflowPublicationEnumSchema),
	timeline: arrayField(workflowActivityEnumSchema),
	executions: arrayField(workflowExecutionEnumSchema),
	triggers: arrayField(workflowTriggerRegistrationEnumSchema),
});

const workflowStepOutcomeEnumSchema = objectField({
	status: enumField(WorkflowStepOutcomeStatus),
	effectState: optionalEnumField(WorkflowEffectState),
	error: sanitizedErrorEnumSchema,
	receipt: externalReceiptEnumSchema,
});

const workflowProjectionEnumSchema = objectField({
	activities: arrayField(workflowActivityEnumSchema),
	executions: arrayField(workflowExecutionEnumSchema),
	stepOutcomes: arrayField(
		objectField({
			outcomes: arrayField(workflowStepOutcomeEnumSchema),
		})
	),
});

const workflowSessionReceiptEnumSchema = objectField({
	rejection: objectField({
		code: enumField(WorkflowSessionCommandRejectionCode),
		owner: enumField(WorkflowSessionCommandRejectionOwner),
	}),
	preparationFailure: objectField({
		resolution: operationResolutionEnumSchema,
	}),
});

const workflowCatalogOptionEnumSchema = objectField({
	availability: enumField(WorkflowOptionAvailability),
});

const workflowEntryDescriptionEnumSchema = objectField({
	workflow: workflowCatalogOptionEnumSchema,
	participants: arrayField(
		objectField({
			kind: enumField(WorkflowParticipantKind),
		})
	),
	attachmentDestinations: arrayField(
		objectField({
			kind: enumField(WorkflowAttachmentDestinationKind),
		})
	),
});

const workflowPreparationSummaryEnumSchema = objectField({
	entry: workflowEntryDescriptionEnumSchema,
	participants: arrayField(
		objectField({
			kind: enumField(WorkflowParticipantKind),
		})
	),
	diagnostics: arrayField(
		objectField({
			severity: enumField(WorkflowPreparationSeverity),
		})
	),
});

const workflowExecutionListItemEnumSchema = objectField({
	state: enumField(WorkflowExecutionState),
	outcome: workflowExecutionOutcomeEnumSchema,
});

export function projectWorkflowExecutionEnums(value: unknown, operation: string): void {
	projectWailsEnumSchema(value, workflowExecutionEnumSchema, operation);
}

export function projectWorkflowProjectionEnums(value: unknown, operation: string): void {
	projectWailsEnumSchema(value, workflowProjectionEnumSchema, operation);
}

export function projectWorkflowStateEnums(value: unknown, operation: string): void {
	projectWailsEnumSchema(value, workflowStateEnumSchema, operation);
}

export function projectWorkflowSessionEnums(value: unknown, operation: string): void {
	projectWailsEnumSchema(value, workflowSessionEnumSchema, operation);
}

export function projectWorkflowSessionReceiptEnums(value: unknown, operation: string): void {
	projectWailsEnumSchema(value, workflowSessionReceiptEnumSchema, operation);
}

export function projectWorkflowCatalogOptionsEnums(value: unknown, operation: string): void {
	projectWailsEnumSchema(value, arrayField(workflowCatalogOptionEnumSchema), operation);
}

export function projectWorkflowEntryDescriptionEnums(value: unknown, operation: string): void {
	projectWailsEnumSchema(value, workflowEntryDescriptionEnumSchema, operation);
}

export function projectWorkflowPreparationSummaryEnums(value: unknown, operation: string): void {
	projectWailsEnumSchema(value, workflowPreparationSummaryEnumSchema, operation);
}

export function projectWorkflowExecutionListEnums(value: unknown, operation: string): void {
	projectWailsEnumSchema(value, arrayField(workflowExecutionListItemEnumSchema), operation);
}

export function projectWorkflowDirectToolResponseEnums(value: unknown, operation: string): void {
	projectWailsEnumSchema(value, directToolResponseEnumSchema, operation);
}

export function projectUnifiedSessionSnapshotEnums(value: unknown, operation: string): void {
	projectWailsEnumSchema(
		value,
		objectField({
			base: sessionSnapshotEnumSchema,
			workflow: workflowProjectionEnumSchema,
		}),
		operation
	);
}

export function projectUnifiedTurnSnapshotEnums(value: unknown, operation: string): void {
	projectWailsEnumSchema(
		value,
		objectField({
			base: turnSnapshotEnumSchema,
		}),
		operation
	);
}
