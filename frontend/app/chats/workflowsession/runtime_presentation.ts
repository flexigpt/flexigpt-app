import type { SessionConfiguration } from '@/appsdk/sessions/base';
import type { SessionToolCall, SessionToolResult } from '@/appsdk/sessions/base_tool';
import type {
	SessionClosing,
	WorkflowActionDescriptor,
	WorkflowExecutionPresentation,
	WorkflowResponsePresentation,
	WorkflowResponseTarget,
} from '@/appsdk/sessions/workflow';
import type { UIToolCall, UIToolOutput, UIToolOutputUnion } from '@/appsdk/tools/ui_tool';
import type { SessionRuntimeView } from '@/chats/workflowsession/session_event_store';
import type { WorkflowManualWorkItem } from '@/chats/workflowsession/workflow_lifecycle';
import { ContentItemKind, ToolType } from '@/appsdk/models/inference';
import { SessionTurnState } from '@/appsdk/sessions/base';
import {
	SessionToolCallState,
	SessionToolResultKind,
	SessionWaitKind,
	SessionWaitStatus,
} from '@/appsdk/sessions/base_tool';
import {
	WorkflowActionKind,
	WorkflowActionOwner,
	WorkflowExecutionState,
	WorkflowSessionClosingPhase,
} from '@/appsdk/sessions/workflow';
import { toolStoreChoiceTypeFromInference } from '@/appsdk/tools/tool';
import { UIToolCallStatus, UIToolOutputKind } from '@/appsdk/tools/ui_tool';
import { sessionToolCallActions } from '@/chats/workflowsession/tool_actions';
import { WorkflowManualWorkItemScope } from '@/chats/workflowsession/workflow_lifecycle';

export function runtimeResponseTarget(
	sessionID: string,
	response: Pick<WorkflowResponsePresentation, 'executionID' | 'workItemID'>
): WorkflowResponseTarget {
	return {
		sessionID,
		executionID: response.executionID,
		workItemID: response.workItemID,
	};
}

export function runtimeResponseIsActive(response: WorkflowResponsePresentation | undefined): boolean {
	return Boolean(
		response &&
		response.state !== SessionTurnState.Completed &&
		response.state !== SessionTurnState.Failed &&
		response.state !== SessionTurnState.Cancelled
	);
}

export function runtimeResponseIsGenerating(response: WorkflowResponsePresentation | undefined): boolean {
	return response?.state === SessionTurnState.Queued || response?.state === SessionTurnState.Running;
}

export function runtimeExecutionIsActive(execution: WorkflowExecutionPresentation | undefined): boolean {
	return Boolean(
		execution &&
		execution.state !== WorkflowExecutionState.Completed &&
		execution.state !== WorkflowExecutionState.Failed &&
		execution.state !== WorkflowExecutionState.Cancelled
	);
}

export function selectedRuntimeResponse(
	view: SessionRuntimeView,
	preferred?: WorkflowResponseTarget
): WorkflowResponsePresentation | undefined {
	if (preferred) {
		if (preferred.sessionID !== view.sessionID) {
			return undefined;
		}
		return view.responses.find(
			response => response.executionID === preferred.executionID && response.workItemID === preferred.workItemID
		);
	}

	const foreground = view.foregroundExecutionID
		? view.responses.filter(response => response.executionID === view.foregroundExecutionID)
		: view.responses;

	return (
		foreground.findLast(f => {
			return runtimeResponseIsActive(f);
		}) ?? foreground.at(-1)
	);
}

export function runtimeResponseConfiguration(
	view: SessionRuntimeView,
	response: WorkflowResponsePresentation
): SessionConfiguration {
	return (
		response.continuation.defaults ??
		view.executions.find(execution => execution.executionID === response.executionID)?.invocation?.configuration ??
		view.composerConfiguration
	);
}

export function runtimeResponseActions(
	view: SessionRuntimeView,
	response: WorkflowResponsePresentation
): WorkflowActionDescriptor[] {
	const execution = view.executions.find(candidate => candidate.executionID === response.executionID);
	const source = execution ? execution.actions : view.actions;
	const callIDs = new Set((response.toolCalls ?? []).map(call => call.id));
	const waitIDs = new Set((response.waits ?? []).map(wait => wait.id));

	return source.filter(action => {
		if (action.executionID && action.executionID !== response.executionID) {
			return false;
		}
		if (action.workItemID) {
			return action.workItemID === response.workItemID;
		}
		if (action.owner === WorkflowActionOwner.ToolCall) {
			return action.toolCallID !== undefined && callIDs.has(action.toolCallID);
		}
		if (action.owner === WorkflowActionOwner.Wait) {
			return action.waitID !== undefined && waitIDs.has(action.waitID);
		}

		// An unscoped Turn descriptor cannot identify a participant in a
		// multi-response execution without exposing private Base Turn IDs.
		if (action.owner === WorkflowActionOwner.Turn) {
			return view.responses.filter(candidate => candidate.executionID === response.executionID).length === 1;
		}
		return false;
	});
}

function toolStatus(state: SessionToolCallState): UIToolCallStatus {
	switch (state) {
		case SessionToolCallState.Running:
		case SessionToolCallState.Evaluating:
		case SessionToolCallState.EvaluationQueued:
		case SessionToolCallState.ExecutionQueued:
			return UIToolCallStatus.Running;
		case SessionToolCallState.Resolved:
		case SessionToolCallState.Observed:
			return UIToolCallStatus.Succeeded;
		case SessionToolCallState.Failed:
			return UIToolCallStatus.Failed;
		case SessionToolCallState.Waiting:
			return UIToolCallStatus.Waiting;
		case SessionToolCallState.Blocked:
			return UIToolCallStatus.Blocked;
		case SessionToolCallState.Uncertain:
			return UIToolCallStatus.Uncertain;
		case SessionToolCallState.Cancelled:
			return UIToolCallStatus.Cancelled;
		default:
			return UIToolCallStatus.Pending;
	}
}

export function projectRuntimeToolCall(
	call: SessionToolCall,
	target?: WorkflowResponseTarget,
	actions: readonly WorkflowActionDescriptor[] = []
): UIToolCall {
	const availableActions = call.providerManaged || call.consumedByOperationID ? [] : actions;

	return {
		id: call.id,
		callID: call.providerCallID || call.id,
		name: call.name,
		displayName: call.displayName?.trim() || 'Tool',
		description: call.description,
		arguments: typeof call.arguments === 'string' ? call.arguments : JSON.stringify(call.arguments ?? {}),
		choiceID: call.choiceID ?? '',
		type: toolStoreChoiceTypeFromInference(call.type ?? ToolType.Function),
		status: toolStatus(call.state),
		sessionState: call.state,
		responseTarget: target,
		sessionActions: sessionToolCallActions(call, availableActions),
		providerManaged: call.providerManaged,
		consumedByOperationID: call.consumedByOperationID,
		source: call.source,
		automatic: call.automatic,
		errorMessage: call.lastFailure,
		waitID: call.waitID,
	};
}

export function projectRuntimeToolResult(result: SessionToolResult, call?: SessionToolCall): UIToolOutput {
	const contents: UIToolOutputUnion[] = [];

	for (const item of result.contents ?? []) {
		switch (item.kind) {
			case ContentItemKind.Text:
				if (item.textItem?.text !== undefined) {
					contents.push({ kind: UIToolOutputKind.Text, textItem: { text: item.textItem.text } });
				}
				break;
			case ContentItemKind.Image:
				if (item.imageItem?.imageData !== undefined || item.imageItem?.imageURL) {
					contents.push({
						kind: UIToolOutputKind.Image,
						imageItem: {
							detail: item.imageItem.detail ?? 'auto',
							imageName: item.imageItem.imageName ?? 'image',
							imageMIME: item.imageItem.imageMIME ?? 'application/octet-stream',
							imageData: item.imageItem.imageData,
							imageURL: item.imageItem.imageURL,
						},
					});
				}
				break;
			case ContentItemKind.File:
				if (item.fileItem?.fileData !== undefined || item.fileItem?.fileURL) {
					contents.push({
						kind: UIToolOutputKind.File,
						fileItem: {
							fileName: item.fileItem.fileName ?? 'file',
							fileMIME: item.fileItem.fileMIME ?? 'application/octet-stream',
							fileData: item.fileItem.fileData,
							fileURL: item.fileItem.fileURL,
						},
					});
				}
				break;
			default:
				break;
		}
	}

	if (contents.length === 0) {
		const text =
			result.text ??
			result.error ??
			(result.structured === undefined ? undefined : JSON.stringify(result.structured, null, 2));
		if (text !== undefined) {
			contents.push({ kind: UIToolOutputKind.Text, textItem: { text } });
		}
	}

	const displayName = call?.displayName?.trim() || 'Tool';

	return {
		id: result.id,
		callID: result.callID,
		name: result.name,
		displayName,
		description: call?.description,
		appToolName: call?.name,
		choiceID: result.choiceID ?? call?.choiceID ?? '',
		type: toolStoreChoiceTypeFromInference(result.type ?? call?.type ?? ToolType.Function),
		summary:
			result.kind === SessionToolResultKind.Success
				? `Result: ${displayName}`
				: result.kind === SessionToolResultKind.Skipped
					? `Skipped: ${displayName}`
					: result.kind === SessionToolResultKind.Uncertain
						? `Outcome unconfirmed: ${displayName}`
						: `Tool error: ${displayName}`,
		toolOutputs: contents.length > 0 ? contents : undefined,
		isError: result.kind !== SessionToolResultKind.Success,
		isSkipped: result.kind === SessionToolResultKind.Skipped,
		isUncertain: result.kind === SessionToolResultKind.Uncertain,
		source: call?.source,
		errorMessage: result.error,
		arguments: call
			? typeof call.arguments === 'string'
				? call.arguments
				: JSON.stringify(call.arguments ?? {})
			: undefined,
	};
}

export function projectRuntimeResponseToolActivity(
	view: SessionRuntimeView,
	response: WorkflowResponsePresentation | undefined
): { calls: UIToolCall[]; outputs: UIToolOutput[] } {
	if (!response) {
		return { calls: [], outputs: [] };
	}

	const actions = runtimeResponseActions(view, response);
	const target = runtimeResponseTarget(view.sessionID, response);
	const persistedResultIDs = new Set(
		view.conversation.messages.flatMap(message => (message.uiToolOutputs ?? []).map(output => output.id))
	);
	const active = runtimeResponseIsActive(response);
	const pendingCallIDs = new Set(
		(response.waits ?? [])
			.filter(wait => wait.status === SessionWaitStatus.Pending || wait.status === SessionWaitStatus.Resolving)
			.flatMap(wait => (wait.toolCallID ? [wait.toolCallID] : []))
	);
	const calls = (response.toolCalls ?? []).filter(call => {
		if (call.consumedByOperationID) {
			return false;
		}
		if (active || pendingCallIDs.has(call.id)) {
			return true;
		}
		const available = sessionToolCallActions(call, call.providerManaged ? [] : actions);
		return available.canExecute || available.canRetry || available.canSkip || available.canUseError;
	});
	const outputs = calls.flatMap(call => {
		const result = call.results?.find(candidate => candidate.id === call.selectedResultID);
		return result && !persistedResultIDs.has(result.id) ? [projectRuntimeToolResult(result, call)] : [];
	});

	return {
		calls: calls.map(call => projectRuntimeToolCall(call, target, actions)),
		outputs,
	};
}

export function getRuntimeResponseComposerState(
	view: SessionRuntimeView,
	response: WorkflowResponsePresentation | undefined
) {
	const isActive = runtimeResponseIsActive(response);
	const waits = isActive
		? (response?.waits ?? []).filter(
				wait => wait.status === SessionWaitStatus.Pending || wait.status === SessionWaitStatus.Resolving
			)
		: [];
	const calls = isActive
		? (response?.toolCalls ?? []).filter(call => !call.providerManaged && !call.consumedByOperationID)
		: [];
	const actions = response ? runtimeResponseActions(view, response) : [];
	const continueAction = actions.findLast(action => action.kind === WorkflowActionKind.ContinueTurn);
	const hasUnresolvedCalls = calls.some(
		call => call.state !== SessionToolCallState.Resolved && call.state !== SessionToolCallState.Observed
	);
	const canStageContinuationInput =
		response?.state === SessionTurnState.Waiting &&
		waits.every(
			wait =>
				wait.status === SessionWaitStatus.Pending &&
				(wait.kind === SessionWaitKind.ManualToolExecution || wait.kind === SessionWaitKind.ContinuationReview)
		);
	const canComposeContinuationInput =
		canStageContinuationInput &&
		(continueAction ? continueAction.available : !hasUnresolvedCalls && waits.length === 0);
	const hasStagedContinuation = Boolean(
		isActive && response && response.continuation.revision > (response.continuation.consumedRevision ?? 0)
	);
	const hasAcceptedContent = hasStagedContinuation || calls.some(call => call.selectedResultID !== undefined);

	return {
		isActive,
		pendingWait: waits[0],
		hasStagedContinuation,
		canStageContinuationInput,
		canComposeContinuationInput,
		canContinueWithoutDraft:
			hasAcceptedContent && (continueAction ? continueAction.available : canComposeContinuationInput),
	};
}

export function manualRuntimeWorkItems(view: SessionRuntimeView): WorkflowManualWorkItem[] {
	return view.executions.flatMap(execution =>
		execution.workItems.flatMap(item => {
			const execute = execution.actions.find(
				action => action.kind === WorkflowActionKind.ExecuteWorkItem && action.workItemID === item.id
			);
			const retry = execution.actions.find(
				action => action.kind === WorkflowActionKind.RetryWorkItem && action.workItemID === item.id
			);

			if (!execute && !retry) {
				return [];
			}

			return [
				{
					sessionID: view.sessionID,
					executionID: execution.executionID,
					workItemID: item.id,
					scope:
						execution.executionID === view.foregroundExecutionID
							? WorkflowManualWorkItemScope.Foreground
							: WorkflowManualWorkItemScope.Background,
					label: item.displayName || 'Workflow step',
					canExecute: execute?.available === true,
					canRetry: retry?.available === true,
					executeDisabledReason: execute?.disabledReason,
					retryDisabledReason: retry?.disabledReason,
				},
			];
		})
	);
}

export function runtimeClosingMessage(closing: SessionClosing | undefined): string | undefined {
	if (!closing) {
		return undefined;
	}

	const phase =
		closing.phase === WorkflowSessionClosingPhase.Cancelling
			? 'Cancellation is in progress.'
			: closing.phase === WorkflowSessionClosingPhase.Settling
				? 'Waiting for accepted work to settle.'
				: closing.phase === WorkflowSessionClosingPhase.Deleting
					? 'Committing deletion.'
					: 'Deletion needs attention.';

	return [phase, closing.failure?.message].filter(Boolean).join(' ');
}
