import { AttachmentContentBlockMode, AttachmentKind, AttachmentReferenceKind } from '@/appsdk/contexts/spec/attachment';

import { CitationKind, ContentItemKind, ImageDetail, ToolType } from '@/appsdk/models/spec/inference';
import { ModelDefaultField } from '@/appsdk/models/spec/model';

import {
	SessionAutomationHoldScope,
	SessionConfigurationOwner,
	SessionDiagnosticSeverity,
	SessionInvocationDefaultField,
	SessionMCPSelectionAvailability,
	SessionMessageRole,
	SessionModelOperationPreparationState,
	SessionModelOperationState,
	SessionPreparedContributionKind,
	SessionResolutionState,
	SessionTurnOutcomeKind,
	SessionTurnOwnerCategory,
	SessionTurnState,
	SessionWorkspaceContextOutcome,
} from '@/appsdk/sessions/spec/base';
import { SessionActivityOverrideMode, SessionCollectionOverrideMode } from '@/appsdk/sessions/spec/base_core';
import { MCPToolExposure } from '@/appsdk/sessions/spec/base_mcp';
import {
	DirectToolState,
	SessionToolAttemptState,
	SessionToolBindingKind,
	SessionToolCallSource,
	SessionToolCallState,
	SessionToolResultKind,
	SessionWaitKind,
	SessionWaitResolution,
	SessionWaitStatus,
} from '@/appsdk/sessions/spec/base_tool';

import type { WailsEnumSchema } from '@/apis/apiutils/enum_projection';
import {
	arrayField,
	enumField,
	objectField,
	optionalEnumField,
	projectWailsEnumSchema,
} from '@/apis/apiutils/enum_projection';

const attachmentHandleEnumSchema = objectField({
	mode: enumField(AttachmentContentBlockMode),
	kind: optionalEnumField(AttachmentKind),
});

const attachmentReferenceEnumSchema = objectField({
	kind: enumField(AttachmentReferenceKind),
});

const citationEnumSchema = objectField({
	kind: enumField(CitationKind),
});

const toolOutputItemEnumSchema = objectField({
	kind: enumField(ContentItemKind),
	textItem: objectField({
		citations: arrayField(citationEnumSchema),
	}),
	imageItem: objectField({
		detail: optionalEnumField(ImageDetail),
	}),
});

export const toolOutputItemsEnumSchema: WailsEnumSchema = arrayField(toolOutputItemEnumSchema);

const modelDefaultsOverrideEnumSchema = objectField({
	clear: arrayField(enumField(ModelDefaultField)),
});

const toolBindingEnumSchema = objectField({
	kind: enumField(SessionToolBindingKind),
});

const toolAttemptEnumSchema = objectField({
	state: enumField(SessionToolAttemptState),
});

const sessionToolResultEnumSchema = objectField({
	type: optionalEnumField(ToolType),
	kind: enumField(SessionToolResultKind),
	contents: arrayField(toolOutputItemEnumSchema),
});

const sessionToolCallEnumSchema = objectField({
	type: optionalEnumField(ToolType),
	binding: toolBindingEnumSchema,
	source: optionalEnumField(SessionToolCallSource),
	state: enumField(SessionToolCallState),
	attempts: arrayField(toolAttemptEnumSchema),
	results: arrayField(sessionToolResultEnumSchema),
});

const turnWaitEnumSchema = objectField({
	kind: enumField(SessionWaitKind),
	status: enumField(SessionWaitStatus),
	allowedResolutions: arrayField(enumField(SessionWaitResolution)),
});

const directToolWaitEnumSchema = objectField({
	kind: enumField(SessionWaitKind),
	allowedResolutions: arrayField(enumField(SessionWaitResolution)),
});

const mcpServerSelectionEnumSchema = objectField({
	toolExposure: enumField(MCPToolExposure),
});

const mcpServerOverrideEnumSchema = objectField({
	mode: enumField(SessionCollectionOverrideMode),
	value: mcpServerSelectionEnumSchema,
});

const artifactOverrideEnumSchema = objectField({
	mode: enumField(SessionCollectionOverrideMode),
});

const instructionOverrideEnumSchema = objectField({
	mode: enumField(SessionCollectionOverrideMode),
});

const toolOverrideEnumSchema = objectField({
	mode: enumField(SessionCollectionOverrideMode),
});

const activeSkillOverrideEnumSchema = objectField({
	mode: enumField(SessionActivityOverrideMode),
});

const workspaceSelectionOverridesEnumSchema = objectField({
	context: arrayField(artifactOverrideEnumSchema),
	skills: arrayField(artifactOverrideEnumSchema),
	mcp: arrayField(mcpServerOverrideEnumSchema),
});

const sessionInstructionEnumSchema = objectField({
	owner: optionalEnumField(SessionConfigurationOwner),
});

const sessionCollectionPolicyEnumSchema = objectField({
	mode: optionalEnumField(SessionCollectionOverrideMode),
});

const sessionCollectionPoliciesEnumSchema = objectField({
	systemInstructions: sessionCollectionPolicyEnumSchema,
	instructionArtifacts: sessionCollectionPolicyEnumSchema,
	toolSelections: sessionCollectionPolicyEnumSchema,
	skills: sessionCollectionPolicyEnumSchema,
	activeSkills: sessionCollectionPolicyEnumSchema,
	mcp: sessionCollectionPolicyEnumSchema,
});

export const sessionConfigurationEnumSchema: WailsEnumSchema = objectField({
	modelOverrides: modelDefaultsOverrideEnumSchema,
	instructions: arrayField(instructionOverrideEnumSchema),
	tools: arrayField(toolOverrideEnumSchema),
	skills: arrayField(artifactOverrideEnumSchema),
	activeSkills: arrayField(activeSkillOverrideEnumSchema),
	mcp: arrayField(mcpServerOverrideEnumSchema),
	workspace: workspaceSelectionOverridesEnumSchema,
});

export const sessionInvocationDefaultsOverrideEnumSchema: WailsEnumSchema = objectField({
	modelOverrides: modelDefaultsOverrideEnumSchema,
	workspaceOverrides: workspaceSelectionOverridesEnumSchema,
	systemInstructions: arrayField(sessionInstructionEnumSchema),
	mcp: arrayField(mcpServerSelectionEnumSchema),
	collectionPolicies: sessionCollectionPoliciesEnumSchema,
	clear: arrayField(enumField(SessionInvocationDefaultField)),
});

const turnOwnerEnumSchema = objectField({
	category: optionalEnumField(SessionTurnOwnerCategory),
});

const mcpResolutionDetailsEnumSchema = objectField({
	tools: arrayField(
		objectField({
			availability: enumField(SessionMCPSelectionAvailability),
		})
	),
	resources: arrayField(
		objectField({
			availability: enumField(SessionMCPSelectionAvailability),
		})
	),
	resourceTemplates: arrayField(
		objectField({
			availability: enumField(SessionMCPSelectionAvailability),
		})
	),
	prompts: arrayField(
		objectField({
			availability: enumField(SessionMCPSelectionAvailability),
		})
	),
});

const resolutionItemEnumSchema = objectField({
	owner: enumField(SessionConfigurationOwner),
	state: enumField(SessionResolutionState),
	workspaceContext: objectField({
		outcome: enumField(SessionWorkspaceContextOutcome),
	}),
	mcp: mcpResolutionDetailsEnumSchema,
});

const preparedContributionOrderEnumSchema = objectField({
	kind: enumField(SessionPreparedContributionKind),
	owner: enumField(SessionConfigurationOwner),
});

export const operationResolutionEnumSchema: WailsEnumSchema = objectField({
	agent: resolutionItemEnumSchema,
	workspace: resolutionItemEnumSchema,
	model: resolutionItemEnumSchema,
	instructions: arrayField(resolutionItemEnumSchema),
	tools: arrayField(resolutionItemEnumSchema),
	skills: arrayField(resolutionItemEnumSchema),
	mcp: arrayField(resolutionItemEnumSchema),
	attachments: arrayField(resolutionItemEnumSchema),
	diagnostics: arrayField(
		objectField({
			severity: enumField(SessionDiagnosticSeverity),
		})
	),
	contributionOrder: arrayField(preparedContributionOrderEnumSchema),
});

const recordedModelOperationToolChoiceEnumSchema = objectField({
	type: optionalEnumField(ToolType),
});

export const recordedModelOperationFactsEnumSchema: WailsEnumSchema = objectField({
	state: enumField(SessionModelOperationState),
	preparationState: enumField(SessionModelOperationPreparationState),
	resolution: operationResolutionEnumSchema,
	toolChoices: arrayField(recordedModelOperationToolChoiceEnumSchema),
});

const conversationMessageEnumSchema: WailsEnumSchema = objectField({
	role: enumField(SessionMessageRole),
	inputOwner: turnOwnerEnumSchema,
	provenance: objectField({
		owner: turnOwnerEnumSchema,
	}),
	attachments: arrayField(attachmentHandleEnumSchema),
	toolResults: arrayField(sessionToolResultEnumSchema),
});

const continuationEnumSchema = objectField({
	attachments: arrayField(attachmentHandleEnumSchema),
	attachmentReferences: arrayField(attachmentReferenceEnumSchema),
	defaults: sessionConfigurationEnumSchema,
});

const toolExecutionResultEnumSchema: WailsEnumSchema = objectField({
	kind: enumField(SessionToolResultKind),
	contents: arrayField(toolOutputItemEnumSchema),
});

export const directToolResponseEnumSchema = objectField({
	state: enumField(DirectToolState),
	result: toolExecutionResultEnumSchema,
	wait: directToolWaitEnumSchema,
});

export function projectConversationMessageEnums(value: unknown, operation: string): void {
	projectWailsEnumSchema(value, conversationMessageEnumSchema, operation);
}

const runtimeResponseAutomationEnumSchema = objectField({
	automaticToolsScope: optionalEnumField(SessionAutomationHoldScope),
	automaticFollowUpScope: optionalEnumField(SessionAutomationHoldScope),
});

const runtimeResponseEnumSchema = objectField({
	state: enumField(SessionTurnState),
	continuation: continuationEnumSchema,
	automation: runtimeResponseAutomationEnumSchema,
	toolCalls: arrayField(sessionToolCallEnumSchema),
	waits: arrayField(turnWaitEnumSchema),
	outcome: objectField({
		kind: enumField(SessionTurnOutcomeKind),
	}),
});

export const runtimeUserInputEnumSchema: WailsEnumSchema = objectField({
	attachments: arrayField(attachmentHandleEnumSchema),
	attachmentReferences: arrayField(attachmentReferenceEnumSchema),
});

export function projectSessionRuntimeResponseEnums(value: unknown, operation: string): void {
	projectWailsEnumSchema(value, runtimeResponseEnumSchema, operation);
}

export function projectSessionRuntimeUserInputEnums(value: unknown, operation: string): void {
	projectWailsEnumSchema(value, runtimeUserInputEnumSchema, operation);
}

export function projectSessionConfigurationEnums(value: unknown, operation: string): void {
	projectWailsEnumSchema(value, sessionConfigurationEnumSchema, operation);
}
