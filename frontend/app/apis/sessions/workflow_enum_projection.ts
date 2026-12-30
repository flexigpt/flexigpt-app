import { AttachmentContentBlockMode, AttachmentKind } from '@/appsdk/contexts/spec/attachment';

import { SessionConfigurationOwner, UnifiedSessionReadState } from '@/appsdk/sessions/spec/base';
import {
	WorkflowActionAuthority,
	WorkflowActionKind,
	WorkflowActionOwner,
	WorkflowActivityActionKind,
	WorkflowActivityKind,
	WorkflowActivityPhase,
	WorkflowActivityVisibility,
	WorkflowConversationPublicationState,
	WorkflowEffectState,
	WorkflowEntryPresentationMode,
	WorkflowErrorCategory,
	WorkflowExecutionOutcomeKind,
	WorkflowExecutionState,
	WorkflowSessionClosingPhase,
	WorkflowSessionCommandRejectionCode,
	WorkflowSessionCommandRejectionOwner,
	WorkflowStepOutcomeStatus,
	WorkflowTargetKind,
	WorkflowTriggerBehavior,
	WorkflowTriggerKind,
	WorkflowTriggerMissedMode,
	WorkflowTriggerOverlap,
	WorkflowTriggerRegistrationState,
	WorkflowWaitKind,
	WorkflowWaitResolution,
	WorkflowWaitStatus,
	WorkflowWorkItemState,
	WorkflowWorkItemType,
} from '@/appsdk/sessions/spec/workflow';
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
} from '@/appsdk/sessions/spec/workflow_base';

import type { WailsEnumSchema } from '@/apis/apiutils/enum_projection';
import {
	arrayField,
	enumField,
	objectField,
	optionalEnumField,
	projectWailsEnumSchema,
} from '@/apis/apiutils/enum_projection';
import {
	directToolResponseEnumSchema,
	operationResolutionEnumSchema,
	recordedModelOperationFactsEnumSchema,
	runtimeUserInputEnumSchema,
	sessionConfigurationEnumSchema,
	sessionInvocationDefaultsOverrideEnumSchema,
	toolOutputItemsEnumSchema,
} from '@/apis/sessions/session_enum_projection';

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

const workflowAttachmentInputEnumSchema = objectField({
	attachments: arrayField(
		objectField({
			mode: enumField(AttachmentContentBlockMode),
			kind: optionalEnumField(AttachmentKind),
		})
	),
});

const workflowInvocationEnumSchema = objectField({
	configuration: sessionConfigurationEnumSchema,
	destinationOverrides: arrayField(workflowDestinationOverrideEnumSchema),
	attachments: arrayField(workflowAttachmentInputEnumSchema),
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

const workflowExecutionOutcomeEnumSchema = objectField({
	kind: enumField(WorkflowExecutionOutcomeKind),
	error: sanitizedErrorEnumSchema,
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

const workflowStepOutcomeEnumSchema = objectField({
	status: enumField(WorkflowStepOutcomeStatus),
	effectState: optionalEnumField(WorkflowEffectState),
	error: sanitizedErrorEnumSchema,
	receipt: externalReceiptEnumSchema,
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

const sessionLifecycleReadResultEnumSchema = objectField({
	state: enumField(UnifiedSessionReadState),
	closing: workflowClosingEnumSchema,
});

const sessionCommandOutcomeReadResultEnumSchema = objectField({
	state: enumField(UnifiedSessionReadState),
	receipt: workflowSessionReceiptEnumSchema,
});

const workflowExecutionReuseDraftEnumSchema = objectField({
	sharedMessage: runtimeUserInputEnumSchema,
	workflowAttachments: arrayField(workflowAttachmentInputEnumSchema),
	configuration: sessionConfigurationEnumSchema,
	destinationOverrides: arrayField(workflowDestinationOverrideEnumSchema),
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

const workflowResponseOperationFactsEnumSchema = objectField({
	operation: recordedModelOperationFactsEnumSchema,
});

export function projectWorkflowSessionReceiptEnums(value: unknown, operation: string): void {
	projectWailsEnumSchema(value, workflowSessionReceiptEnumSchema, operation);
}

export function projectSessionLifecycleReadResultEnums(value: unknown, operation: string): void {
	projectWailsEnumSchema(value, sessionLifecycleReadResultEnumSchema, operation);
}

export function projectSessionCommandOutcomeReadResultEnums(value: unknown, operation: string): void {
	projectWailsEnumSchema(value, sessionCommandOutcomeReadResultEnumSchema, operation);
}

export function projectWorkflowExecutionReuseDraftEnums(value: unknown, operation: string): void {
	projectWailsEnumSchema(value, workflowExecutionReuseDraftEnumSchema, operation);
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

export function projectWorkflowResponseOperationFactsEnums(value: unknown, operation: string): void {
	projectWailsEnumSchema(value, workflowResponseOperationFactsEnumSchema, operation);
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
