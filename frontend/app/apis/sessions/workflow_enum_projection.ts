import type { WailsEnumSchema } from '@/apis/apiutils/enum_projection';
import {
	arrayField,
	enumField,
	objectField,
	optionalEnumField,
	projectWailsEnumSchema,
} from '@/apis/apiutils/enum_projection';
import {
	conversationMessageEnumSchema,
	directToolInvocationEnumSchema,
	directToolResponseEnumSchema,
	operationResolutionEnumSchema,
	preparedConversationInputEnumSchema,
	sessionConfigurationEnumSchema,
	sessionEnumSchema,
	sessionInvocationDefaultsOverrideEnumSchema,
	toolExecutionResultEnumSchema,
	toolOutputItemsEnumSchema,
} from '@/apis/sessions/session_enum_projection';

import { SessionConfigurationOwner, SessionTurnExecutionMode, SessionTurnOwnerCategory } from '@/appsdk/sessions/base';
import {
	UnifiedSessionReadState,
	WorkflowActionAuthority,
	WorkflowActionKind,
	WorkflowActionOwner,
	WorkflowActivityActionKind,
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
	WorkflowEntryPresentationMode,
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
	WorkflowSessionClosingPhase,
	WorkflowSessionCommandRejectionCode,
	WorkflowSessionCommandRejectionOwner,
	WorkflowStepOutcomeStatus,
	WorkflowSubmissionState,
	WorkflowTargetKind,
	WorkflowTriggerBehavior,
	WorkflowTriggerKind,
	WorkflowTriggerMissedMode,
	WorkflowTriggerOccurrenceState,
	WorkflowTriggerOverlap,
	WorkflowTriggerRegistrationState,
	WorkflowWaitKind,
	WorkflowWaitResolution,
	WorkflowWaitStatus,
	WorkflowWorkItemState,
	WorkflowWorkItemType,
} from '@/appsdk/sessions/workflow';
import {
	WorkflowAdditionalInputFieldState,
	WorkflowAttachmentCardinality,
	WorkflowAttachmentDestinationKind,
	WorkflowAttachmentInteraction,
	WorkflowBindingTargetFamily,
	WorkflowDestinationKind,
	WorkflowDestinationOverrideState,
	WorkflowDestinationValueSource,
	WorkflowOptionAvailability,
	WorkflowParticipantKind,
	WorkflowPreparationAttachmentState,
	WorkflowPreparationContributionState,
	WorkflowPreparationSeverity,
} from '@/appsdk/sessions/workflow_base';

const sanitizedErrorFields: Record<string, WailsEnumSchema> = {
	category: optionalEnumField(WorkflowErrorCategory),
	effectState: optionalEnumField(WorkflowEffectState),
};

const sanitizedErrorEnumSchema = objectField(sanitizedErrorFields);
sanitizedErrorFields.causes = arrayField(sanitizedErrorEnumSchema);

const externalReceiptEnumSchema = objectField({
	effectState: optionalEnumField(WorkflowEffectState),
});

const workflowClosingEnumSchema = objectField({
	phase: enumField(WorkflowSessionClosingPhase),
	failure: sanitizedErrorEnumSchema,
});

const workflowDestinationRefEnumSchema = objectField({
	kind: enumField(WorkflowDestinationKind),
});

const workflowDestinationOverrideEnumSchema = objectField({
	destination: workflowDestinationRefEnumSchema,
	state: enumField(WorkflowDestinationOverrideState),
	configuration: sessionInvocationDefaultsOverrideEnumSchema,
});

const workflowDestinationPreferenceSetEnumSchema = objectField({
	overrides: arrayField(workflowDestinationOverrideEnumSchema),
});

const workflowDestinationDisplayEnumSchema = objectField({
	destination: workflowDestinationRefEnumSchema,
	targetKind: enumField(WorkflowTargetKind),
});

const workflowExecutionDisplayEnumSchema = objectField({
	destinations: arrayField(workflowDestinationDisplayEnumSchema),
});

const workflowInvocationEnumSchema = objectField({
	configuration: sessionConfigurationEnumSchema,
	destinationOverrides: arrayField(workflowDestinationOverrideEnumSchema),
});

const workflowTriggerInvocationEnumSchema = objectField({
	configuration: sessionConfigurationEnumSchema,
});

const workflowActionDescriptorEnumSchema = objectField({
	kind: enumField(WorkflowActionKind),
	owner: enumField(WorkflowActionOwner),
	authority: enumField(WorkflowActionAuthority),
	allowedResolutions: arrayField(enumField(WorkflowWaitResolution)),
});

const workflowExecutionOriginEnumSchema = objectField({
	invocation: workflowInvocationEnumSchema,
	display: workflowExecutionDisplayEnumSchema,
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
		actionKind: optionalEnumField(WorkflowActivityActionKind),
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
	origin: workflowExecutionOriginEnumSchema,
});

const workflowTriggerOccurrenceEnumSchema = objectField({
	state: enumField(WorkflowTriggerOccurrenceState),
	error: sanitizedErrorEnumSchema,
});

const workflowTriggerRegistrationEnumSchema = objectField({
	kind: enumField(WorkflowTriggerKind),
	state: enumField(WorkflowTriggerRegistrationState),
	occurrences: arrayField(workflowTriggerOccurrenceEnumSchema),
	invocation: workflowTriggerInvocationEnumSchema,
});

const workflowTriggerEventPresentationEnumSchema = objectField({
	behavior: optionalEnumField(WorkflowTriggerBehavior),
});

const workflowTriggerSchedulePresentationEnumSchema = objectField({
	overlap: optionalEnumField(WorkflowTriggerOverlap),
	missed: objectField({
		mode: optionalEnumField(WorkflowTriggerMissedMode),
	}),
});

const workflowTriggerRegistrationPresentationEnumSchema = objectField({
	kind: enumField(WorkflowTriggerKind),
	state: enumField(WorkflowTriggerRegistrationState),
	event: workflowTriggerEventPresentationEnumSchema,
	schedule: workflowTriggerSchedulePresentationEnumSchema,
	invocation: workflowTriggerInvocationEnumSchema,
});

const workflowSubmissionEnumSchema = objectField({
	preparedInput: preparedConversationInputEnumSchema,
	sessionDefaults: sessionConfigurationEnumSchema,
	destinationPreferenceChanges: arrayField(workflowDestinationOverrideEnumSchema),
	state: enumField(WorkflowSubmissionState),
	error: sanitizedErrorEnumSchema,
});

const workflowPublicationEnumSchema = objectField({
	messages: arrayField(conversationMessageEnumSchema),
	state: enumField(WorkflowConversationPublicationState),
	error: sanitizedErrorEnumSchema,
});

const workflowConversationPublicationProjectionEnumSchema = objectField({
	state: enumField(WorkflowConversationPublicationState),
	error: sanitizedErrorEnumSchema,
});

const workflowWorkItemPresentationEnumSchema = objectField({
	type: enumField(WorkflowWorkItemType),
	state: enumField(WorkflowWorkItemState),
	error: sanitizedErrorEnumSchema,
});

const workflowExecutionResultPresentationEnumSchema = objectField({
	media: arrayField(
		objectField({
			contents: toolOutputItemsEnumSchema,
		})
	),
});

const workflowExecutionPresentationEnumSchema = objectField({
	state: enumField(WorkflowExecutionState),
	workflow: workflowExecutionDisplayEnumSchema,
	invocation: workflowInvocationEnumSchema,
	workItems: arrayField(workflowWorkItemPresentationEnumSchema),
	result: workflowExecutionResultPresentationEnumSchema,
	publications: arrayField(workflowConversationPublicationProjectionEnumSchema),
	actions: arrayField(workflowActionDescriptorEnumSchema),
	outcome: workflowExecutionOutcomeEnumSchema,
});

const workflowStateEnumSchema = objectField({
	closing: workflowClosingEnumSchema,
	destinationPreferences: arrayField(workflowDestinationPreferenceSetEnumSchema),
	submissions: arrayField(workflowSubmissionEnumSchema),
	publications: arrayField(workflowPublicationEnumSchema),
	activities: arrayField(workflowActivityEnumSchema),
	executions: arrayField(workflowExecutionEnumSchema),
	triggers: arrayField(workflowTriggerRegistrationEnumSchema),
});

const workflowSessionEnumSchema = objectField({
	base: sessionEnumSchema,
	closing: workflowClosingEnumSchema,
	destinationPreferences: arrayField(workflowDestinationPreferenceSetEnumSchema),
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
	presentations: arrayField(workflowExecutionPresentationEnumSchema),
	publications: arrayField(workflowConversationPublicationProjectionEnumSchema),
	destinationPreferences: arrayField(workflowDestinationPreferenceSetEnumSchema),
	triggers: arrayField(workflowTriggerRegistrationPresentationEnumSchema),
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

const workflowEntryPresentationEnumSchema = objectField({
	mode: enumField(WorkflowEntryPresentationMode),
	messageWorkflow: workflowCatalogOptionEnumSchema,
});

const workflowEntryParticipantEnumSchema = objectField({
	kind: enumField(WorkflowParticipantKind),
});

const workflowBindingOptionEnumSchema = objectField({
	availability: enumField(WorkflowOptionAvailability),
});

const workflowBindingDescriptorEnumSchema = objectField({
	targetFamily: enumField(WorkflowBindingTargetFamily),
	default: workflowBindingOptionEnumSchema,
	effective: workflowBindingOptionEnumSchema,
	options: arrayField(workflowBindingOptionEnumSchema),
});

const workflowDestinationTargetChoiceEnumSchema = objectField({
	targetKind: enumField(WorkflowParticipantKind),
	availability: enumField(WorkflowOptionAvailability),
});

const workflowEntryDestinationValueEnumSchema = objectField({
	source: enumField(WorkflowDestinationValueSource),
	target: workflowDestinationTargetChoiceEnumSchema,
	configuration: sessionInvocationDefaultsOverrideEnumSchema,
});

const workflowEntryDestinationEnumSchema = objectField({
	destination: workflowDestinationRefEnumSchema,
	targetKinds: arrayField(enumField(WorkflowParticipantKind)),
	effective: workflowEntryDestinationValueEnumSchema,
	targetChoices: arrayField(workflowDestinationTargetChoiceEnumSchema),
});

const workflowEntryAttachmentDestinationEnumSchema = objectField({
	kind: enumField(WorkflowAttachmentDestinationKind),
	cardinality: enumField(WorkflowAttachmentCardinality),
	interaction: optionalEnumField(WorkflowAttachmentInteraction),
});

const workflowAdditionalInputFieldEnumSchema = objectField({
	state: enumField(WorkflowAdditionalInputFieldState),
});

const workflowAdditionalInputPreparationEnumSchema = objectField({
	fields: arrayField(workflowAdditionalInputFieldEnumSchema),
});

const workflowEntryTriggerEventEnumSchema = objectField({
	behavior: enumField(WorkflowTriggerBehavior),
});

const workflowEntryTriggerScheduleEnumSchema = objectField({
	overlap: enumField(WorkflowTriggerOverlap),
	missed: objectField({
		mode: optionalEnumField(WorkflowTriggerMissedMode),
	}),
});

const workflowEntryTriggerEnumSchema = objectField({
	kind: enumField(WorkflowTriggerKind),
	event: workflowEntryTriggerEventEnumSchema,
	schedule: workflowEntryTriggerScheduleEnumSchema,
});

const workflowEntryDescriptionEnumSchema = objectField({
	workflow: workflowCatalogOptionEnumSchema,
	presentation: workflowEntryPresentationEnumSchema,
	destinations: arrayField(workflowEntryDestinationEnumSchema),
	bindings: arrayField(workflowBindingDescriptorEnumSchema),
	participants: arrayField(workflowEntryParticipantEnumSchema),
	attachmentDestinations: arrayField(workflowEntryAttachmentDestinationEnumSchema),
	triggers: arrayField(workflowEntryTriggerEnumSchema),
});

const workflowPreparationContributionEnumSchema = objectField({
	owner: enumField(SessionConfigurationOwner),
	state: enumField(WorkflowPreparationContributionState),
});

const workflowPreparationParticipantEnumSchema = objectField({
	kind: enumField(WorkflowParticipantKind),
});

const workflowPreparationDestinationEnumSchema = objectField({
	destination: workflowDestinationRefEnumSchema,
	targetKind: enumField(WorkflowParticipantKind),
	contributions: arrayField(workflowPreparationContributionEnumSchema),
});

const workflowPreparationAttachmentEligibilityEnumSchema = objectField({
	cardinality: enumField(WorkflowAttachmentCardinality),
	interaction: optionalEnumField(WorkflowAttachmentInteraction),
	state: enumField(WorkflowPreparationAttachmentState),
});

const workflowPreparationSubjectEnumSchema = objectField({
	destination: workflowDestinationRefEnumSchema,
});

const workflowPreparationSummaryEnvelopeEnumSchema = objectField({
	participants: arrayField(workflowPreparationParticipantEnumSchema),
	additionalInput: workflowAdditionalInputPreparationEnumSchema,
	destinations: arrayField(workflowPreparationDestinationEnumSchema),
	attachments: arrayField(workflowPreparationAttachmentEligibilityEnumSchema),
	diagnostics: arrayField(
		objectField({
			severity: enumField(WorkflowPreparationSeverity),
			subject: workflowPreparationSubjectEnumSchema,
		})
	),
});

const workflowExecutionListItemEnumSchema = objectField({
	state: enumField(WorkflowExecutionState),
	outcome: workflowExecutionOutcomeEnumSchema,
});

const unifiedTimelineItemEnumSchema = objectField({
	message: conversationMessageEnumSchema,
	activity: workflowActivityEnumSchema,
});

const unifiedSessionPresentationEnumSchema = objectField({
	authorityBoundary: enumField(WorkflowActionAuthority),
	timeline: arrayField(unifiedTimelineItemEnumSchema),
	executions: arrayField(workflowExecutionPresentationEnumSchema),
	actions: arrayField(workflowActionDescriptorEnumSchema),
});

const unifiedSessionSnapshotEnvelopeEnumSchema = objectField({
	closing: workflowClosingEnumSchema,
	presentation: unifiedSessionPresentationEnumSchema,
});

const unifiedTurnSnapshotEnvelopeEnumSchema = objectField({
	actions: arrayField(workflowActionDescriptorEnumSchema),
});

const unifiedSessionReadResultEnvelopeEnumSchema = objectField({
	state: enumField(UnifiedSessionReadState),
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

export function projectWorkflowPreparationSummaryEnvelopeEnums(value: unknown, operation: string): void {
	projectWailsEnumSchema(value, workflowPreparationSummaryEnvelopeEnumSchema, operation);
}

export function projectWorkflowExecutionListEnums(value: unknown, operation: string): void {
	projectWailsEnumSchema(value, arrayField(workflowExecutionListItemEnumSchema), operation);
}

export function projectWorkflowDirectToolResponseEnums(value: unknown, operation: string): void {
	projectWailsEnumSchema(value, directToolResponseEnumSchema, operation);
}

export function projectWorkflowTriggerRegistrationPresentationEnums(value: unknown, operation: string): void {
	projectWailsEnumSchema(value, workflowTriggerRegistrationPresentationEnumSchema, operation);
}

export function projectWorkflowDestinationPreferenceSetEnums(value: unknown, operation: string): void {
	projectWailsEnumSchema(value, workflowDestinationPreferenceSetEnumSchema, operation);
}

export function projectWorkflowBindingOptionsEnums(value: unknown, operation: string): void {
	projectWailsEnumSchema(value, arrayField(workflowBindingOptionEnumSchema), operation);
}

export function projectWorkflowDestinationOptionsEnums(value: unknown, operation: string): void {
	projectWailsEnumSchema(value, arrayField(workflowDestinationTargetChoiceEnumSchema), operation);
}

export function projectUnifiedSessionSnapshotEnvelopeEnums(value: unknown, operation: string): void {
	projectWailsEnumSchema(value, unifiedSessionSnapshotEnvelopeEnumSchema, operation);
}

export function projectUnifiedTurnSnapshotEnvelopeEnums(value: unknown, operation: string): void {
	projectWailsEnumSchema(value, unifiedTurnSnapshotEnvelopeEnumSchema, operation);
}

export function projectUnifiedSessionReadResultEnvelopeEnums(value: unknown, operation: string): void {
	projectWailsEnumSchema(value, unifiedSessionReadResultEnvelopeEnumSchema, operation);
}

const runtimeWaitPresentationEnumSchema = objectField({
	status: enumField(WorkflowWaitStatus),
	kind: enumField(WorkflowWaitKind),
	allowedResolutions: arrayField(enumField(WorkflowWaitResolution)),
	resolution: optionalEnumField(WorkflowWaitResolution),
	error: sanitizedErrorEnumSchema,
});

const runtimeStepOutcomeProjectionEnumSchema = objectField({
	outcomes: arrayField(workflowStepOutcomeEnumSchema),
});

const runtimeExecutionExtensionEnumSchema = objectField({
	waits: arrayField(runtimeWaitPresentationEnumSchema),
	stepOutcomes: arrayField(runtimeStepOutcomeProjectionEnumSchema),
});

const runtimeComposerConfigurationEnumSchema = objectField({
	configuration: sessionConfigurationEnumSchema,
});

const runtimeEventStateEnumSchema = objectField({
	closing: workflowClosingEnumSchema,
	composerConfiguration: runtimeComposerConfigurationEnumSchema,
});

const runtimeSnapshotEnumSchema = objectField({
	closing: workflowClosingEnumSchema,
	composerConfiguration: runtimeComposerConfigurationEnumSchema,
	presentation: objectField({
		authorityBoundary: enumField(WorkflowActionAuthority),
		actions: arrayField(workflowActionDescriptorEnumSchema),
	}),
	destinationPreferences: arrayField(workflowDestinationPreferenceSetEnumSchema),
	triggers: arrayField(workflowTriggerRegistrationPresentationEnumSchema),
	stepOutcomes: arrayField(runtimeStepOutcomeProjectionEnumSchema),
});

export function projectSessionRuntimeExecutionEnums(value: unknown, operation: string): void {
	projectWailsEnumSchema(value, workflowExecutionPresentationEnumSchema, operation);
	projectWailsEnumSchema(value, runtimeExecutionExtensionEnumSchema, operation);
}

export function projectSessionRuntimeActivityEnums(value: unknown, operation: string): void {
	projectWailsEnumSchema(value, workflowActivityEnumSchema, operation);
}

export function projectSessionRuntimeEventStateEnums(value: unknown, operation: string): void {
	projectWailsEnumSchema(value, runtimeEventStateEnumSchema, operation);
}

export function projectSessionRuntimeSnapshotEnums(value: unknown, operation: string): void {
	projectWailsEnumSchema(value, runtimeSnapshotEnumSchema, operation);
}

export function projectWorkflowDestinationOverridesEnums(value: unknown, operation: string): void {
	projectWailsEnumSchema(value, arrayField(workflowDestinationOverrideEnumSchema), operation);
}
