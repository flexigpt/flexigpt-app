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
import { ContentItemKind, ToolType } from '@/appsdk/models/inference';
import { SessionTurnState } from '@/appsdk/sessions/base';
import {
	SessionToolCallState,
	SessionToolResultKind,
	SessionWaitKind,
	SessionWaitResolution,
	SessionWaitStatus,
} from '@/appsdk/sessions/base_tool';
import { uiSessionResponseKey } from '@/appsdk/sessions/ui_workflow';
import { WorkflowActionKind, WorkflowExecutionState, WorkflowSessionClosingPhase } from '@/appsdk/sessions/workflow';
import { toolStoreChoiceTypeFromInference } from '@/appsdk/tools/tool';
import { UIToolCallStatus, UIToolOutputKind } from '@/appsdk/tools/ui_tool';
import { scopedRuntimeActions } from '@/chats/workflowsession/runtime_action_scope';
import {
	isProviderCall,
	linksCall,
	needsActionInput,
	sessionToolCallActions,
} from '@/chats/workflowsession/tool_actions';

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

export function foregroundOwner(view: SessionRuntimeView): string | undefined {
	if (view.foregroundExecutionID) {
		return view.foregroundExecutionID;
	}
	const owners = view.executions.filter(e => e.foreground && runtimeExecutionIsActive(e));
	return owners.length === 1 ? owners[0].executionID : undefined;
}

export function foregroundOwnsInput(view: SessionRuntimeView): boolean {
	const id = foregroundOwner(view);
	if (!id) {
		return view.executions.some(e => e.foreground && runtimeExecutionIsActive(e));
	}
	const execution = view.executions.find(e => e.executionID === id);
	return (
		!execution ||
		runtimeExecutionIsActive(execution) ||
		view.responses.some(r => r.executionID === id && runtimeResponseIsActive(r))
	);
}

export type ComposerScopeTarget = Pick<WorkflowResponseTarget, 'sessionID' | 'executionID'> &
	Partial<Pick<WorkflowResponseTarget, 'workItemID'>>;

export function selectedRuntimeResponse(
	view: SessionRuntimeView,
	preferred?: ComposerScopeTarget
): WorkflowResponsePresentation | undefined {
	if (preferred) {
		if (preferred.sessionID !== view.sessionID) {
			return undefined;
		}
		if (preferred.workItemID) {
			return view.responses.find(
				response => response.executionID === preferred.executionID && response.workItemID === preferred.workItemID
			);
		}
	}

	const id = preferred?.executionID ?? foregroundOwner(view);
	const foreground = view.responses.filter(response => response.executionID === id);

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
	return scopedRuntimeActions(view, response.executionID, response.workItemID);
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
		sessionActions: target ? sessionToolCallActions(call, actions) : undefined,
		providerManaged: isProviderCall(call),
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
	if (!response || !runtimeResponseIsActive(response) || response.state === SessionTurnState.Cancelling) {
		return { calls: [], outputs: [] };
	}

	const actions = runtimeResponseActions(view, response);
	const target = runtimeResponseTarget(view.sessionID, response);
	const openWaits = (response.waits ?? []).filter(
		wait => wait.status === SessionWaitStatus.Pending || wait.status === SessionWaitStatus.Resolving
	);
	const calls = (response.toolCalls ?? []).filter(call => !isProviderCall(call) && !call.consumedByOperationID);
	const outputs = calls.flatMap(call => {
		const result = call.results?.find(
			candidate => candidate.id === call.selectedResultID && candidate.callID === call.id
		);
		return result ? [{ ...projectRuntimeToolResult(result, call), responseTarget: target }] : [];
	});

	return {
		calls: calls.map(call => ({
			...projectRuntimeToolCall(call, target, actions),
			waitID:
				openWaits.find(w => linksCall(w, call))?.id ??
				(call.waitID && !(response.waits ?? []).some(wait => wait.id === call.waitID) ? call.waitID : undefined),
		})),
		outputs,
	};
}

type ReplyAction =
	{ kind: 'continue' } | { kind: 'responseWait'; waitID: string } | { kind: 'workflowWait'; waitID: string };

function offersContinue(
	wait: { status: string; inputSchema?: unknown; allowedResolutions?: readonly string[] },
	resolver: WorkflowActionDescriptor | undefined
): boolean {
	const choices: readonly string[] = resolver?.allowedResolutions ?? wait.allowedResolutions ?? [];
	return (
		wait.status === String(SessionWaitStatus.Pending) &&
		resolver?.available !== false &&
		!needsActionInput(wait.inputSchema) &&
		!needsActionInput(resolver?.inputSchema) &&
		choices.includes(SessionWaitResolution.Continue)
	);
}

export function getRuntimeResponseComposerState(
	view: SessionRuntimeView,
	response: WorkflowResponsePresentation | undefined
) {
	const isActive = runtimeResponseIsActive(response);
	const generating = Boolean(
		response &&
		runtimeResponseIsGenerating(response) &&
		(response.state === SessionTurnState.Queued ||
			!view.finishedModelResponses?.has(
				uiSessionResponseKey(view.sessionID, response.executionID, response.workItemID)
			))
	);
	const waits = isActive
		? (response?.waits ?? []).filter(
				wait => wait.status === SessionWaitStatus.Pending || wait.status === SessionWaitStatus.Resolving
			)
		: [];
	const calls = isActive
		? (response?.toolCalls ?? []).filter(call => !isProviderCall(call) && !call.consumedByOperationID)
		: [];
	const actions = response ? runtimeResponseActions(view, response) : [];
	const continueAction = actions.findLast(action => action.kind === WorkflowActionKind.ContinueTurn);
	const hasSelectedResults = calls.some(call => Boolean(call.selectedResultID));
	let replyAction: ReplyAction | undefined;

	if (response && isActive && !generating && response.state !== SessionTurnState.Cancelling) {
		if (continueAction?.available && !needsActionInput(continueAction.inputSchema)) {
			// This is admission for the response, not for a Tool. In particular,
			// a selected skip/error result need not look like a successful call.
			replyAction = { kind: 'continue' };
		} else {
			const relevantWaits = waits.filter(wait => {
				const linked = (response.toolCalls ?? []).filter(call => linksCall(wait, call));
				return (
					linked.length === 0 ||
					linked.some(
						call =>
							!isProviderCall(call) &&
							!call.consumedByOperationID &&
							!(
								wait.kind === SessionWaitKind.ManualToolExecution &&
								call.selectedResultID &&
								(call.state === SessionToolCallState.Resolved || call.state === SessionToolCallState.Observed)
							)
					)
				);
			});
			const wait = relevantWaits.length === 1 ? relevantWaits[0] : undefined;
			if (
				wait?.kind === SessionWaitKind.ContinuationReview &&
				wait.status === SessionWaitStatus.Pending &&
				!needsActionInput(wait.inputSchema)
			) {
				const resolver = actions.find(a => a.kind === WorkflowActionKind.ResolveWait && a.waitID === wait.id);
				if (offersContinue(wait, resolver)) {
					replyAction = { kind: 'responseWait', waitID: wait.id };
				} else if (!needsActionInput(resolver?.inputSchema)) {
					// The public relation, not an equal-looking ID or a display
					// label, can designate an execution-side representation.
					const links = (view.waitRelations ?? []).filter(
						link =>
							link.executionID === response.executionID &&
							link.workItemID === response.workItemID &&
							link.baseWaitID === wait.id &&
							link.workflowWaitID
					);
					const execution = view.executions.find(e => e.executionID === response.executionID);
					const mirror =
						links.length === 1
							? execution?.waits?.find(w => w.id === links[0].workflowWaitID && w.workItemID === response.workItemID)
							: undefined;
					if (mirror) {
						const action = scopedRuntimeActions(view, response.executionID).find(
							a => a.kind === WorkflowActionKind.ResolveWait && a.waitID === mirror.id
						);
						if (offersContinue(mirror, action)) {
							replyAction = { kind: 'workflowWait', waitID: mirror.id };
						}
					}
				}
			}
		}
	}

	const canComposeContinuationInput = replyAction !== undefined;
	const canStageContinuationInput =
		canComposeContinuationInput ||
		(response?.state === SessionTurnState.Waiting &&
			waits.every(
				w =>
					w.status === SessionWaitStatus.Pending &&
					(w.kind === SessionWaitKind.ManualToolExecution || w.kind === SessionWaitKind.ContinuationReview)
			));
	const hasStagedContinuation = Boolean(
		isActive && response && response.continuation.revision > (response.continuation.consumedRevision ?? 0)
	);

	return {
		isActive,
		generating,
		hasSelectedResults,
		replyAction,
		pendingWait: waits[0],
		hasStagedContinuation,
		canStageContinuationInput,
		canComposeContinuationInput,
		canContinueWithoutDraft: canComposeContinuationInput,
		// A form rendered for a result batch must not submit a later batch.
		inputKey: response
			? JSON.stringify([
					view.sessionID,
					response.executionID,
					response.workItemID,
					response.continuation.revision,
					replyAction,
					calls.map(call => [call.id, call.selectedResultID]).toSorted(([a], [b]) => (a ?? '').localeCompare(b ?? '')),
				])
			: '',
	};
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

	return phase;
}
