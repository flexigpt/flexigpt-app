import type { AttachmentHandle, AttachmentReference } from '@/spec/attachment';
import type { ToolOutputItemUnion } from '@/spec/inference';
import type {
	SessionActiveSkillOverride,
	SessionArtifactOverride,
	SessionConfiguration,
	SessionContinuation,
	SessionConversationMessage,
	SessionInstructionOverride,
	SessionModelDefaultsOverride,
	SessionToolOverride,
	SessionTurnOwner,
	SessionUserInput,
	SessionWorkspaceSelectionIntent,
} from '@/spec/session_base';
import type { MCPServerOverride, MCPServerSelection } from '@/spec/session_base_mcp';
import type {
	DirectToolInvocation,
	DirectToolResponse,
	SessionToolResult,
	ToolExecutionResult,
} from '@/spec/session_base_tool';
import { AttachmentContentBlockMode, AttachmentKind, AttachmentReferenceKind } from '@/spec/attachment';
import { ContentItemKind, ImageDetail, ToolType } from '@/spec/inference';
import {
	SessionAutomationHoldScope,
	SessionConfigurationOwner,
	SessionDiagnosticSeverity,
	SessionMCPSelectionAvailability,
	SessionMessageRole,
	SessionModelDefaultField,
	SessionOperationState,
	SessionPreparationState,
	SessionPreparedContributionKind,
	SessionResolutionState,
	SessionTurnExecutionMode,
	SessionTurnOutcomeKind,
	SessionTurnOwnerCategory,
	SessionTurnState,
	SessionWorkspaceContextOutcome,
} from '@/spec/session_base';
import { SessionActivityOverrideMode, SessionCollectionOverrideMode } from '@/spec/session_base_core';
import { MCPToolExposure } from '@/spec/session_base_mcp';
import {
	DirectToolOrigin,
	DirectToolState,
	SessionToolAttemptState,
	SessionToolBindingKind,
	SessionToolCallSource,
	SessionToolCallState,
	SessionToolResultKind,
	SessionWaitKind,
	SessionWaitResolution,
	SessionWaitStatus,
} from '@/spec/session_base_tool';

import {
	enumFromWails,
	enumToWails,
	requiredObject,
	wailsArrayOrEmpty,
	wailsObjectArrayOrEmpty,
} from '@/apis/wailsapi/transport';

type WailsObject = Record<string, unknown>;

function objectAt(value: unknown, field: string): WailsObject {
	return requiredObject<WailsObject>(value, field);
}

function optionalObjectAt(value: unknown, field: string): WailsObject | undefined {
	if (value === null || value === undefined) {
		return undefined;
	}

	return objectAt(value, field);
}

function optionalObjectArray(
	value: unknown,
	field: string,
	assertItem: (item: WailsObject, itemField: string) => void
): void {
	if (value === null || value === undefined) {
		return;
	}

	wailsObjectArrayOrEmpty<WailsObject>(value, field).forEach((item, index) => {
		assertItem(item, `${field}[${index}]`);
	});
}

function enumArray<T extends string>(value: unknown, values: Readonly<Record<string, T>>, field: string): void {
	wailsArrayOrEmpty(value, field).forEach((item, index) => {
		enumFromWails(item, values, `${field}[${index}]`);
	});
}

function optionalEnum<T extends string>(value: unknown, values: Readonly<Record<string, T>>, field: string): void {
	if (value === null || value === undefined) {
		return;
	}

	enumFromWails(value, values, field);
}

function optionalEnumArray<T extends string>(value: unknown, values: Readonly<Record<string, T>>, field: string): void {
	if (value === null || value === undefined) {
		return;
	}

	enumArray(value, values, field);
}

function optionalEnumToWails<T extends string>(
	value: T | undefined,
	values: Readonly<Record<string, T>>,
	field: string
): T | undefined {
	if (value === undefined) {
		return undefined;
	}

	return enumToWails(value, values, field);
}

function attachmentHandleToWails(handle: AttachmentHandle, field: string): AttachmentHandle {
	const kind = optionalEnumToWails(handle.kind, AttachmentKind, `${field}.kind`);

	return {
		...handle,
		mode: enumToWails(handle.mode, AttachmentContentBlockMode, `${field}.mode`),
		...(kind === undefined ? {} : { kind }),
	};
}

function attachmentReferenceToWails(reference: AttachmentReference, field: string): AttachmentReference {
	const { handle, ...rest } = reference;

	return {
		...rest,
		kind: enumToWails(reference.kind, AttachmentReferenceKind, `${field}.kind`),
		...(handle === undefined ? {} : { handle: attachmentHandleToWails(handle, `${field}.handle`) }),
	};
}

function toolOutputItemToWails(item: ToolOutputItemUnion, field: string): ToolOutputItemUnion {
	const { imageItem, ...rest } = item;
	const detail =
		imageItem === undefined
			? undefined
			: optionalEnumToWails(imageItem.detail, ImageDetail, `${field}.imageItem.detail`);

	return {
		...rest,
		kind: enumToWails(item.kind, ContentItemKind, `${field}.kind`),
		...(imageItem === undefined
			? {}
			: {
					imageItem: {
						...imageItem,
						...(detail === undefined ? {} : { detail }),
					},
				}),
	};
}

function sessionToolResultToWails(result: SessionToolResult, field: string): SessionToolResult {
	const { contents, type, ...rest } = result;
	const mappedType = optionalEnumToWails(type, ToolType, `${field}.type`);

	return {
		...rest,
		kind: enumToWails(result.kind, SessionToolResultKind, `${field}.kind`),
		...(mappedType === undefined ? {} : { type: mappedType }),
		...(contents === undefined
			? {}
			: {
					contents: contents.map((item, index) => toolOutputItemToWails(item, `${field}.contents[${index}]`)),
				}),
	};
}

function turnOwnerToWails(owner: SessionTurnOwner, field: string): SessionTurnOwner {
	const category = optionalEnumToWails(owner.category, SessionTurnOwnerCategory, `${field}.category`);

	return {
		...owner,
		...(category === undefined ? {} : { category }),
	};
}

export function sessionConversationMessageToWails(
	message: SessionConversationMessage,
	field: string
): SessionConversationMessage {
	const { attachments, inputOwner, provenance, toolResults, ...rest } = message;

	return {
		...rest,
		role: enumToWails(message.role, SessionMessageRole, `${field}.role`),
		...(attachments === undefined
			? {}
			: {
					attachments: attachments.map((attachment, index) =>
						attachmentHandleToWails(attachment, `${field}.attachments[${index}]`)
					),
				}),
		...(inputOwner === undefined ? {} : { inputOwner: turnOwnerToWails(inputOwner, `${field}.inputOwner`) }),
		...(provenance === undefined
			? {}
			: {
					provenance: {
						...provenance,
						owner: turnOwnerToWails(provenance.owner, `${field}.provenance.owner`),
					},
				}),
		...(toolResults === undefined
			? {}
			: {
					toolResults: toolResults.map((result, index) =>
						sessionToolResultToWails(result, `${field}.toolResults[${index}]`)
					),
				}),
	};
}

export function sessionUserInputToWails(input: SessionUserInput, field: string): SessionUserInput {
	const { attachmentReferences, attachments, ...rest } = input;

	return {
		...rest,
		...(attachments === undefined
			? {}
			: {
					attachments: attachments.map((attachment, index) =>
						attachmentHandleToWails(attachment, `${field}.attachments[${index}]`)
					),
				}),
		...(attachmentReferences === undefined
			? {}
			: {
					attachmentReferences: attachmentReferences.map((reference, index) =>
						attachmentReferenceToWails(reference, `${field}.attachmentReferences[${index}]`)
					),
				}),
	};
}

function artifactOverrideToWails(override: SessionArtifactOverride, field: string): SessionArtifactOverride {
	return {
		...override,
		mode: enumToWails(override.mode, SessionCollectionOverrideMode, `${field}.mode`),
	};
}

function instructionOverrideToWails(override: SessionInstructionOverride, field: string): SessionInstructionOverride {
	return {
		...override,
		mode: enumToWails(override.mode, SessionCollectionOverrideMode, `${field}.mode`),
	};
}

function toolOverrideToWails(override: SessionToolOverride, field: string): SessionToolOverride {
	return {
		...override,
		mode: enumToWails(override.mode, SessionCollectionOverrideMode, `${field}.mode`),
	};
}

function activeSkillOverrideToWails(override: SessionActiveSkillOverride, field: string): SessionActiveSkillOverride {
	return {
		...override,
		mode: enumToWails(override.mode, SessionActivityOverrideMode, `${field}.mode`),
	};
}

function modelDefaultsOverrideToWails(
	override: SessionModelDefaultsOverride,
	field: string
): SessionModelDefaultsOverride {
	const { clear, ...rest } = override;

	return {
		...rest,
		...(clear === undefined
			? {}
			: {
					clear: clear.map((value, index) => enumToWails(value, SessionModelDefaultField, `${field}.clear[${index}]`)),
				}),
	};
}

function mcpServerSelectionToWails(selection: MCPServerSelection, field: string): MCPServerSelection {
	return {
		...selection,
		toolExposure: enumToWails(selection.toolExposure, MCPToolExposure, `${field}.toolExposure`),
	};
}

function mcpServerOverrideToWails(override: MCPServerOverride, field: string): MCPServerOverride {
	const { value, ...rest } = override;

	return {
		...rest,
		mode: enumToWails(override.mode, SessionCollectionOverrideMode, `${field}.mode`),
		...(value === undefined ? {} : { value: mcpServerSelectionToWails(value, `${field}.value`) }),
	};
}

function workspaceSelectionToWails(
	selection: SessionWorkspaceSelectionIntent,
	field: string
): SessionWorkspaceSelectionIntent {
	const { context, mcp, skills, ...rest } = selection;

	return {
		...rest,
		...(context === undefined
			? {}
			: {
					context: context.map((override, index) => artifactOverrideToWails(override, `${field}.context[${index}]`)),
				}),
		...(skills === undefined
			? {}
			: {
					skills: skills.map((override, index) => artifactOverrideToWails(override, `${field}.skills[${index}]`)),
				}),
		...(mcp === undefined
			? {}
			: {
					mcp: mcp.map((override, index) => mcpServerOverrideToWails(override, `${field}.mcp[${index}]`)),
				}),
	};
}

export function sessionConfigurationToWails(configuration: SessionConfiguration, field: string): SessionConfiguration {
	const { activeSkills, instructions, mcp, modelOverrides, skills, tools, workspace, ...rest } = configuration;

	return {
		...rest,
		...(workspace === undefined ? {} : { workspace: workspaceSelectionToWails(workspace, `${field}.workspace`) }),
		...(modelOverrides === undefined
			? {}
			: { modelOverrides: modelDefaultsOverrideToWails(modelOverrides, `${field}.modelOverrides`) }),
		...(instructions === undefined
			? {}
			: {
					instructions: instructions.map((override, index) =>
						instructionOverrideToWails(override, `${field}.instructions[${index}]`)
					),
				}),
		...(tools === undefined
			? {}
			: {
					tools: tools.map((override, index) => toolOverrideToWails(override, `${field}.tools[${index}]`)),
				}),
		...(skills === undefined
			? {}
			: {
					skills: skills.map((override, index) => artifactOverrideToWails(override, `${field}.skills[${index}]`)),
				}),
		...(activeSkills === undefined
			? {}
			: {
					activeSkills: activeSkills.map((override, index) =>
						activeSkillOverrideToWails(override, `${field}.activeSkills[${index}]`)
					),
				}),
		...(mcp === undefined
			? {}
			: {
					mcp: mcp.map((override, index) => mcpServerOverrideToWails(override, `${field}.mcp[${index}]`)),
				}),
	};
}

export function sessionContinuationToWails(input: SessionContinuation, field: string): SessionContinuation {
	const { attachmentReferences, attachments, defaults, ...rest } = input;

	return {
		...rest,
		...(attachments === undefined
			? {}
			: {
					attachments: attachments.map((attachment, index) =>
						attachmentHandleToWails(attachment, `${field}.attachments[${index}]`)
					),
				}),
		...(attachmentReferences === undefined
			? {}
			: {
					attachmentReferences: attachmentReferences.map((reference, index) =>
						attachmentReferenceToWails(reference, `${field}.attachmentReferences[${index}]`)
					),
				}),
		...(defaults === undefined ? {} : { defaults: sessionConfigurationToWails(defaults, `${field}.defaults`) }),
	};
}

function assertArtifactSelection(value: unknown, field: string): void {
	objectAt(value, field);
}

function assertAttachmentHandle(value: unknown, field: string): void {
	const handle = objectAt(value, field);

	enumFromWails(handle.mode, AttachmentContentBlockMode, `${field}.mode`);
	optionalEnum(handle.kind, AttachmentKind, `${field}.kind`);
}

function assertAttachmentReference(value: unknown, field: string): void {
	const reference = objectAt(value, field);

	enumFromWails(reference.kind, AttachmentReferenceKind, `${field}.kind`);

	const handle = optionalObjectAt(reference.handle, `${field}.handle`);
	if (handle !== undefined) {
		assertAttachmentHandle(handle, `${field}.handle`);
	}
}

function assertToolOutputItem(value: unknown, field: string): void {
	const item = objectAt(value, field);

	enumFromWails(item.kind, ContentItemKind, `${field}.kind`);

	const imageItem = optionalObjectAt(item.imageItem, `${field}.imageItem`);
	if (imageItem !== undefined) {
		optionalEnum(imageItem.detail, ImageDetail, `${field}.imageItem.detail`);
	}
}

function assertToolBinding(value: unknown, field: string): void {
	const binding = objectAt(value, field);

	enumFromWails(binding.kind, SessionToolBindingKind, `${field}.kind`);
}

function assertToolResult(value: unknown, field: string): void {
	const result = objectAt(value, field);

	enumFromWails(result.kind, SessionToolResultKind, `${field}.kind`);
	optionalEnum(result.type, ToolType, `${field}.type`);
	optionalObjectArray(result.contents, `${field}.contents`, assertToolOutputItem);
}

function assertDirectToolResult(value: unknown, field: string): void {
	const result = objectAt(value, field);

	enumFromWails(result.kind, SessionToolResultKind, `${field}.kind`);
	optionalObjectArray(result.contents, `${field}.contents`, assertToolOutputItem);
}

function assertToolAttempt(value: unknown, field: string): void {
	const attempt = objectAt(value, field);

	enumFromWails(attempt.state, SessionToolAttemptState, `${field}.state`);
}

function assertToolCall(value: unknown, field: string): void {
	const call = objectAt(value, field);

	optionalEnum(call.type, ToolType, `${field}.type`);
	assertToolBinding(call.binding, `${field}.binding`);
	enumFromWails(call.state, SessionToolCallState, `${field}.state`);
	optionalEnum(call.source, SessionToolCallSource, `${field}.source`);
	optionalObjectArray(call.attempts, `${field}.attempts`, assertToolAttempt);
	optionalObjectArray(call.results, `${field}.results`, assertToolResult);
}

function assertToolCallProposal(value: unknown, field: string): void {
	const proposal = objectAt(value, field);

	optionalEnum(proposal.type, ToolType, `${field}.type`);
	assertToolBinding(proposal.binding, `${field}.binding`);
	optionalEnum(proposal.source, SessionToolCallSource, `${field}.source`);
}

function assertPreparedToolChoice(value: unknown, field: string): void {
	const choice = objectAt(value, field);

	assertToolCallProposal(choice.proposal, `${field}.proposal`);
}

function assertWait(value: unknown, field: string): void {
	const wait = objectAt(value, field);

	enumFromWails(wait.kind, SessionWaitKind, `${field}.kind`);
	enumFromWails(wait.status, SessionWaitStatus, `${field}.status`);
	optionalEnumArray(wait.allowedResolutions, SessionWaitResolution, `${field}.allowedResolutions`);
}

function assertArtifactOverride(value: unknown, field: string): void {
	const override = objectAt(value, field);

	enumFromWails(override.mode, SessionCollectionOverrideMode, `${field}.mode`);

	const selection = optionalObjectAt(override.value, `${field}.value`);
	if (selection !== undefined) {
		assertArtifactSelection(selection, `${field}.value`);
	}
}

function assertInstructionOverride(value: unknown, field: string): void {
	const override = objectAt(value, field);

	enumFromWails(override.mode, SessionCollectionOverrideMode, `${field}.mode`);

	const selection = optionalObjectAt(override.value, `${field}.value`);
	const artifact =
		selection === undefined ? undefined : optionalObjectAt(selection.artifact, `${field}.value.artifact`);

	if (artifact !== undefined) {
		assertArtifactSelection(artifact, `${field}.value.artifact`);
	}
}

function assertToolOverride(value: unknown, field: string): void {
	const override = objectAt(value, field);

	enumFromWails(override.mode, SessionCollectionOverrideMode, `${field}.mode`);

	const selection = optionalObjectAt(override.value, `${field}.value`);
	if (selection !== undefined) {
		assertArtifactSelection(selection.artifact, `${field}.value.artifact`);
	}
}

function assertActiveSkillOverride(value: unknown, field: string): void {
	const override = objectAt(value, field);

	enumFromWails(override.mode, SessionActivityOverrideMode, `${field}.mode`);

	const selection = optionalObjectAt(override.value, `${field}.value`);
	if (selection !== undefined) {
		assertArtifactSelection(selection, `${field}.value`);
	}
}

function assertModelDefaultsOverride(value: unknown, field: string): void {
	const override = objectAt(value, field);

	optionalEnumArray(override.clear, SessionModelDefaultField, `${field}.clear`);
}

function assertMCPServerSelection(value: unknown, field: string): void {
	const selection = objectAt(value, field);

	assertArtifactSelection(selection.server, `${field}.server`);
	enumFromWails(selection.toolExposure, MCPToolExposure, `${field}.toolExposure`);
}

function assertMCPServerOverride(value: unknown, field: string): void {
	const override = objectAt(value, field);

	enumFromWails(override.mode, SessionCollectionOverrideMode, `${field}.mode`);

	const selection = optionalObjectAt(override.value, `${field}.value`);
	if (selection !== undefined) {
		assertMCPServerSelection(selection, `${field}.value`);
	}
}

function assertWorkspaceSelection(value: unknown, field: string): void {
	const selection = objectAt(value, field);

	assertArtifactSelection(selection.workspace, `${field}.workspace`);
	optionalObjectArray(selection.context, `${field}.context`, assertArtifactOverride);
	optionalObjectArray(selection.skills, `${field}.skills`, assertArtifactOverride);
	optionalObjectArray(selection.mcp, `${field}.mcp`, assertMCPServerOverride);
}

function assertSessionConfiguration(value: unknown, field: string): void {
	const configuration = objectAt(value, field);

	const agent = optionalObjectAt(configuration.agent, `${field}.agent`);
	if (agent !== undefined) {
		assertArtifactSelection(agent, `${field}.agent`);
	}

	const workspace = optionalObjectAt(configuration.workspace, `${field}.workspace`);
	if (workspace !== undefined) {
		assertWorkspaceSelection(workspace, `${field}.workspace`);
	}

	const model = optionalObjectAt(configuration.model, `${field}.model`);
	if (model !== undefined) {
		assertArtifactSelection(model, `${field}.model`);
	}

	const modelOverrides = optionalObjectAt(configuration.modelOverrides, `${field}.modelOverrides`);
	if (modelOverrides !== undefined) {
		assertModelDefaultsOverride(modelOverrides, `${field}.modelOverrides`);
	}

	optionalObjectArray(configuration.instructions, `${field}.instructions`, assertInstructionOverride);
	optionalObjectArray(configuration.tools, `${field}.tools`, assertToolOverride);
	optionalObjectArray(configuration.skills, `${field}.skills`, assertArtifactOverride);
	optionalObjectArray(configuration.activeSkills, `${field}.activeSkills`, assertActiveSkillOverride);
	optionalObjectArray(configuration.mcp, `${field}.mcp`, assertMCPServerOverride);
}

function assertConversationMessage(value: unknown, field: string): void {
	const message = objectAt(value, field);

	enumFromWails(message.role, SessionMessageRole, `${field}.role`);
	optionalObjectArray(message.attachments, `${field}.attachments`, assertAttachmentHandle);
	optionalObjectArray(message.attachmentReferences, `${field}.attachmentReferences`, assertAttachmentReference);
	optionalObjectArray(message.toolResults, `${field}.toolResults`, assertToolResult);

	const inputOwner = optionalObjectAt(message.inputOwner, `${field}.inputOwner`);
	if (inputOwner !== undefined) {
		assertTurnOwner(inputOwner, `${field}.inputOwner`);
	}

	const provenance = optionalObjectAt(message.provenance, `${field}.provenance`);
	if (provenance !== undefined) {
		assertTurnOwner(provenance.owner, `${field}.provenance.owner`);
	}
}

function assertContinuation(value: unknown, field: string): void {
	const continuation = objectAt(value, field);

	optionalObjectArray(continuation.attachments, `${field}.attachments`, assertAttachmentHandle);
	optionalObjectArray(continuation.attachmentReferences, `${field}.attachmentReferences`, assertAttachmentReference);

	const defaults = optionalObjectAt(continuation.defaults, `${field}.defaults`);
	if (defaults !== undefined) {
		assertSessionConfiguration(defaults, `${field}.defaults`);
	}
}

function assertMCPResolutionDetails(value: unknown, field: string): void {
	const details = objectAt(value, field);

	for (const collection of ['tools', 'resources', 'resourceTemplates', 'prompts']) {
		optionalObjectArray(details[collection], `${field}.${collection}`, (item, itemField) => {
			enumFromWails(item.availability, SessionMCPSelectionAvailability, `${itemField}.availability`);
		});
	}
}

function assertResolutionDiagnostic(value: unknown, field: string): void {
	const diagnostic = objectAt(value, field);

	enumFromWails(diagnostic.severity, SessionDiagnosticSeverity, `${field}.severity`);
}

function assertPreparedContributionOrder(value: unknown, field: string): void {
	const contribution = objectAt(value, field);

	enumFromWails(contribution.kind, SessionPreparedContributionKind, `${field}.kind`);
	enumFromWails(contribution.owner, SessionConfigurationOwner, `${field}.owner`);
}

function assertResolutionItem(value: unknown, field: string): void {
	const item = objectAt(value, field);

	enumFromWails(item.owner, SessionConfigurationOwner, `${field}.owner`);
	enumFromWails(item.state, SessionResolutionState, `${field}.state`);

	const workspaceContext = optionalObjectAt(item.workspaceContext, `${field}.workspaceContext`);
	if (workspaceContext !== undefined) {
		enumFromWails(workspaceContext.outcome, SessionWorkspaceContextOutcome, `${field}.workspaceContext.outcome`);
	}

	const mcp = optionalObjectAt(item.mcp, `${field}.mcp`);
	if (mcp !== undefined) {
		assertMCPResolutionDetails(mcp, `${field}.mcp`);
	}
}

function assertOperationResolutionSummary(value: unknown, field: string): void {
	const summary = objectAt(value, field);

	for (const singleton of ['agent', 'workspace', 'model']) {
		const item = optionalObjectAt(summary[singleton], `${field}.${singleton}`);
		if (item !== undefined) {
			assertResolutionItem(item, `${field}.${singleton}`);
		}
	}

	for (const collection of ['instructions', 'tools', 'skills', 'mcp', 'attachments']) {
		optionalObjectArray(summary[collection], `${field}.${collection}`, assertResolutionItem);
	}

	optionalObjectArray(summary.diagnostics, `${field}.diagnostics`, assertResolutionDiagnostic);
	optionalObjectArray(summary.contributionOrder, `${field}.contributionOrder`, assertPreparedContributionOrder);
}

function assertCapturedInvocation(value: unknown, field: string): void {
	const invocation = objectAt(value, field);

	optionalObjectArray(invocation.toolChoices, `${field}.toolChoices`, assertPreparedToolChoice);
	optionalObjectArray(invocation.contributionOrder, `${field}.contributionOrder`, assertPreparedContributionOrder);
	optionalObjectArray(invocation.sourceDiagnostics, `${field}.sourceDiagnostics`, assertResolutionDiagnostic);
}

function assertOperationPreparation(value: unknown, field: string): void {
	const preparation = objectAt(value, field);

	enumFromWails(preparation.state, SessionPreparationState, `${field}.state`);
	assertOperationResolutionSummary(preparation.resolution, `${field}.resolution`);
	optionalObjectArray(preparation.providerToolProposals, `${field}.providerToolProposals`, assertToolCallProposal);
}

function assertModelOperation(value: unknown, field: string): void {
	const operation = objectAt(value, field);

	enumFromWails(operation.state, SessionOperationState, `${field}.state`);
	assertSessionConfiguration(operation.defaults, `${field}.defaults`);
	assertConversationMessage(operation.current, `${field}.current`);
	optionalObjectArray(operation.history, `${field}.history`, assertConversationMessage);

	const capturedInvocation = optionalObjectAt(operation.capturedInvocation, `${field}.capturedInvocation`);
	if (capturedInvocation !== undefined) {
		assertCapturedInvocation(capturedInvocation, `${field}.capturedInvocation`);
	}

	assertOperationPreparation(operation.preparation, `${field}.preparation`);
}

function assertTurnOwner(value: unknown, field: string): void {
	const owner = objectAt(value, field);

	optionalEnum(owner.category, SessionTurnOwnerCategory, `${field}.category`);
}

function assertTurnExecutionPolicy(value: unknown, field: string): void {
	const policy = objectAt(value, field);

	optionalEnum(policy.mode, SessionTurnExecutionMode, `${field}.mode`);
}

function assertAutomationHold(value: unknown, field: string): void {
	const hold = objectAt(value, field);

	optionalEnum(hold.scope, SessionAutomationHoldScope, `${field}.scope`);
}

function assertTurnOutcome(value: unknown, field: string): void {
	const outcome = objectAt(value, field);

	enumFromWails(outcome.kind, SessionTurnOutcomeKind, `${field}.kind`);
}

function assertTurn(value: unknown, field: string): void {
	const turn = objectAt(value, field);

	assertTurnOwner(turn.owner, `${field}.owner`);
	assertTurnExecutionPolicy(turn.policy, `${field}.policy`);
	enumFromWails(turn.state, SessionTurnState, `${field}.state`);
	assertSessionConfiguration(turn.defaults, `${field}.defaults`);
	optionalObjectArray(turn.transcript, `${field}.transcript`, assertConversationMessage);
	optionalObjectArray(turn.modelOperations, `${field}.modelOperations`, assertModelOperation);
	optionalObjectArray(turn.toolCalls, `${field}.toolCalls`, assertToolCall);
	optionalObjectArray(turn.waits, `${field}.waits`, assertWait);

	const controls = objectAt(turn.controls, `${field}.controls`);
	assertAutomationHold(controls.automaticTools, `${field}.controls.automaticTools`);
	assertAutomationHold(controls.automaticContinuation, `${field}.controls.automaticContinuation`);

	const outcome = optionalObjectAt(turn.outcome, `${field}.outcome`);
	if (outcome !== undefined) {
		assertTurnOutcome(outcome, `${field}.outcome`);
	}
}

function assertCommandReceipt(value: unknown, field: string): void {
	const receipt = objectAt(value, field);
	const failure = optionalObjectAt(receipt.preparationFailure, `${field}.preparationFailure`);

	if (failure !== undefined) {
		assertOperationResolutionSummary(failure.resolution, `${field}.preparationFailure.resolution`);
	}
}

function assertSession(value: unknown, field: string): void {
	const session = objectAt(value, field);

	assertSessionConfiguration(session.defaults, `${field}.defaults`);

	const conversation = objectAt(session.conversation, `${field}.conversation`);
	optionalObjectArray(conversation.messages, `${field}.conversation.messages`, assertConversationMessage);
	optionalObjectArray(session.turns, `${field}.turns`, assertTurn);

	optionalObjectArray(session.commands, `${field}.commands`, (record, recordField) => {
		assertCommandReceipt(record.receipt, `${recordField}.receipt`);
	});
}

export function assertSessionConversationMessageEnumContract(value: unknown, operation: string): void {
	assertConversationMessage(value, operation);
}

export function assertSessionContinuationEnumContract(value: unknown, operation: string): void {
	assertContinuation(value, operation);
}

export function assertSessionModelOperationEnumContract(value: unknown, operation: string): void {
	assertModelOperation(value, operation);
}

export function assertSessionTurnEnumContract(value: unknown, operation: string): void {
	assertTurn(value, operation);
}

export function assertSessionEnumContract(value: unknown, operation: string): void {
	assertSession(value, operation);
}

export function assertSessionConfigurationEnumContract(value: unknown, operation: string): void {
	assertSessionConfiguration(value, operation);
}

export function assertSessionCapturedInvocationEnumContract(value: unknown, operation: string): void {
	assertCapturedInvocation(value, operation);
}

export function assertSessionOperationResolutionSummaryEnumContract(value: unknown, operation: string): void {
	assertOperationResolutionSummary(value, operation);
}

export function assertSessionTurnOwnerEnumContract(value: unknown, operation: string): void {
	assertTurnOwner(value, operation);
}

export function assertSessionTurnExecutionPolicyEnumContract(value: unknown, operation: string): void {
	assertTurnExecutionPolicy(value, operation);
}

export function toolExecutionResultFromWails(value: unknown, operation: string): ToolExecutionResult {
	const result = objectAt(value, operation);
	assertDirectToolResult(result, operation);

	return {
		...result,
		kind: enumFromWails(result.kind, SessionToolResultKind, `${operation}.kind`),
	} as ToolExecutionResult;
}

export function directToolInvocationFromWails(value: unknown, operation: string): DirectToolInvocation {
	const invocation = objectAt(value, operation);
	const tool = objectAt(invocation.tool, `${operation}.tool`);
	const binding = objectAt(tool.binding, `${operation}.tool.binding`);

	return {
		...invocation,
		origin: enumFromWails(invocation.origin, DirectToolOrigin, `${operation}.origin`),
		tool: {
			...tool,
			type:
				tool.type === null || tool.type === undefined
					? undefined
					: enumFromWails(tool.type, ToolType, `${operation}.tool.type`),
			binding: {
				...binding,
				kind: enumFromWails(binding.kind, SessionToolBindingKind, `${operation}.tool.binding.kind`),
			},
		},
	} as DirectToolInvocation;
}

export function directToolResponseFromWails(value: unknown, operation: string): DirectToolResponse {
	const response = objectAt(value, operation);
	const state = enumFromWails(response.state, DirectToolState, `${operation}.state`);

	const result = optionalObjectAt(response.result, `${operation}.result`);
	const wait = optionalObjectAt(response.wait, `${operation}.wait`);

	return {
		...response,
		state,
		...(result === undefined ? {} : { result: toolExecutionResultFromWails(result, `${operation}.result`) }),
		...(wait === undefined
			? {}
			: {
					wait: {
						...wait,
						kind: enumFromWails(wait.kind, SessionWaitKind, `${operation}.wait.kind`),
						allowedResolutions:
							wait.allowedResolutions === null || wait.allowedResolutions === undefined
								? undefined
								: wailsArrayOrEmpty(wait.allowedResolutions, `${operation}.wait.allowedResolutions`).map(
										(resolution, index) =>
											enumFromWails(resolution, SessionWaitResolution, `${operation}.wait.allowedResolutions[${index}]`)
									),
					},
				}),
	} as DirectToolResponse;
}
