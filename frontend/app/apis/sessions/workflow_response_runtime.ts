import { enumToWails, toWails } from '@/apis/apiutils/transport';
import {
	sessionAttachmentContentFromWails,
	workflowResponseAppResourceFromWails,
	workflowResponseAppToolResultFromWails,
} from '@/apis/sessions/workflow_response_projection';
import { workflowSessionRuntimeCommandReceiptFromWails } from '@/apis/sessions/workflowsession_projection';
import { appContextUpdateToWails, withWailsAppContext } from '@/apis/sessions/workflowsession_runtime';
import {
	ControlResponse,
	ExecuteWorkflowResponseAppTool,
	OpenWorkflowResponseAppView,
	ReadAttachmentContent,
	ReadWorkflowResponseAppResource,
	ReadWorkflowResponseAppToolResult,
	StageWorkflowResponseAppContext,
} from '@/apis/wailsbinding/github.com/flexigpt/flexigpt-app/cmd/agentgo/workflowsessionwrapper';

import type { MCPReadResourceResponseBody } from '@/appsdk/mcps/mcp';
import type {
	SessionAttachmentContentReadRequest,
	SessionAttachmentContentReadResult,
} from '@/appsdk/sessions/session_attachment';
import type { WorkflowSessionCommandReceipt } from '@/appsdk/sessions/workflow';
import type {
	ExecuteWorkflowResponseAppToolCommand,
	OpenWorkflowResponseAppViewCommand,
	ReadWorkflowResponseAppResourceRequest,
	ReadWorkflowResponseAppToolResultRequest,
	StageWorkflowResponseAppContextCommand,
	WorkflowResponseAppToolResult,
	WorkflowResponseControlCommand,
} from '@/appsdk/sessions/workflow_response';
import { AttachmentContentBlockMode, AttachmentKind } from '@/appsdk/contexts/attachment';
import { SessionAutomationHoldScope } from '@/appsdk/sessions/base';
import { SessionWaitResolution } from '@/appsdk/sessions/base_tool';
import { WorkflowResponseControlKind } from '@/appsdk/sessions/workflow_response';

function responseControlToWails(command: WorkflowResponseControlCommand): Parameters<typeof ControlResponse>[0] {
	const { kind, resolution, holdScope, continuation, ...rest } = command;

	return toWails<Parameters<typeof ControlResponse>[0]>({
		...rest,
		kind: enumToWails(kind, WorkflowResponseControlKind, 'ControlResponse.kind'),
		...(resolution === undefined
			? {}
			: {
					resolution: enumToWails(resolution, SessionWaitResolution, 'ControlResponse.resolution'),
				}),
		...(holdScope === undefined
			? {}
			: {
					holdScope: enumToWails(holdScope, SessionAutomationHoldScope, 'ControlResponse.holdScope'),
				}),
		...(continuation === undefined
			? {}
			: {
					continuation: withWailsAppContext(continuation, 'ControlResponse.continuation'),
				}),
	});
}

export async function controlResponse(command: WorkflowResponseControlCommand): Promise<WorkflowSessionCommandReceipt> {
	return workflowSessionRuntimeCommandReceiptFromWails(
		await ControlResponse(responseControlToWails(command)),
		'ControlResponse'
	);
}

export async function openWorkflowResponseAppView(
	command: OpenWorkflowResponseAppViewCommand
): Promise<WorkflowSessionCommandReceipt> {
	return workflowSessionRuntimeCommandReceiptFromWails(
		await OpenWorkflowResponseAppView(toWails<Parameters<typeof OpenWorkflowResponseAppView>[0]>(command)),
		'OpenWorkflowResponseAppView'
	);
}

export async function executeWorkflowResponseAppTool(
	command: ExecuteWorkflowResponseAppToolCommand
): Promise<WorkflowSessionCommandReceipt> {
	return workflowSessionRuntimeCommandReceiptFromWails(
		await ExecuteWorkflowResponseAppTool(toWails<Parameters<typeof ExecuteWorkflowResponseAppTool>[0]>(command)),
		'ExecuteWorkflowResponseAppTool'
	);
}

export async function stageWorkflowResponseAppContext(
	command: StageWorkflowResponseAppContextCommand
): Promise<WorkflowSessionCommandReceipt> {
	const { update, ...rest } = command;
	const wire = toWails<Parameters<typeof StageWorkflowResponseAppContext>[0]>({
		...rest,
		update: appContextUpdateToWails(update, 'StageWorkflowResponseAppContext.update'),
	});

	return workflowSessionRuntimeCommandReceiptFromWails(
		await StageWorkflowResponseAppContext(wire),
		'StageWorkflowResponseAppContext'
	);
}

export async function readWorkflowResponseAppResource(
	request: ReadWorkflowResponseAppResourceRequest
): Promise<MCPReadResourceResponseBody> {
	return workflowResponseAppResourceFromWails(
		await ReadWorkflowResponseAppResource(toWails<Parameters<typeof ReadWorkflowResponseAppResource>[0]>(request)),
		'ReadWorkflowResponseAppResource'
	);
}

export async function readWorkflowResponseAppToolResult(
	request: ReadWorkflowResponseAppToolResultRequest
): Promise<WorkflowResponseAppToolResult> {
	return workflowResponseAppToolResultFromWails(
		await ReadWorkflowResponseAppToolResult(toWails<Parameters<typeof ReadWorkflowResponseAppToolResult>[0]>(request)),
		'ReadWorkflowResponseAppToolResult'
	);
}

export async function readAttachmentContent(
	request: SessionAttachmentContentReadRequest
): Promise<SessionAttachmentContentReadResult> {
	const { kind, mode, ...handle } = request.handle;
	const wire = toWails<Parameters<typeof ReadAttachmentContent>[0]>({
		handle: {
			...handle,
			mode: enumToWails(mode, AttachmentContentBlockMode, 'ReadAttachmentContent.handle.mode'),
			...(kind === undefined
				? {}
				: {
						kind: enumToWails(kind, AttachmentKind, 'ReadAttachmentContent.handle.kind'),
					}),
		},
	});

	return sessionAttachmentContentFromWails(await ReadAttachmentContent(wire), 'ReadAttachmentContent');
}
