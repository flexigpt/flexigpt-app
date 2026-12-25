import type { ManualActionPlan } from '@/chats/workflowsession/manual_action_plan';
import type { SessionRuntimeStore, SessionRuntimeView } from '@/chats/workflowsession/session_event_store';
import { SessionTurnState } from '@/appsdk/sessions/base';
import { SessionToolCallState, SessionWaitKind, SessionWaitStatus } from '@/appsdk/sessions/base_tool';
import { WorkflowResponseControlKind } from '@/appsdk/sessions/workflow';
import { controlRuntimeResponse, waitForRuntimeValue } from '@/chats/workflowsession/runtime_commands';
import {
	getRuntimeResponseComposerState,
	projectRuntimeResponseToolActivity,
	runtimeResponseIsActive,
} from '@/chats/workflowsession/runtime_presentation';

type Decision = { kind: 'execute'; ids: string[] } | { kind: 'continue' } | { kind: 'done' };

export async function runResponseBatch(
	store: SessionRuntimeStore,
	batch: ManualActionPlan['responseBatches'][number],
	afterApproval: boolean,
	followUp: boolean,
	command = controlRuntimeResponse
): Promise<void> {
	const target = batch.target;
	if (store.sessionID !== target.sessionID) {
		throw new Error('The Tool batch belongs to another conversation.');
	}
	const captured = new Set(batch.callIDs);
	const select = (view: SessionRuntimeView): Decision | undefined => {
		if (!view.hydrated || view.needsResync || view.closing) {
			throw new Error('Tool actions are unavailable.');
		}
		const response = view.responses.find(
			r => r.executionID === target.executionID && r.workItemID === target.workItemID
		);
		if (!response) {
			throw new Error('The response for this Tool batch is no longer available.');
		}
		const projected = projectRuntimeResponseToolActivity(view, response).calls;
		const ids: string[] = [];
		let running = false;
		let consumed = false;
		for (const id of captured) {
			const call = response.toolCalls?.find(c => c.id === id);
			if (!call || call.providerManaged) {
				throw new Error('The captured Tool batch changed. Review it again.');
			}
			if (call.consumedByOperationID) {
				consumed = true;
				continue;
			}
			if (
				[
					SessionToolCallState.Blocked,
					SessionToolCallState.Failed,
					SessionToolCallState.Uncertain,
					SessionToolCallState.Cancelled,
				].includes(call.state)
			) {
				throw new Error(call.lastFailure || 'A Tool action stopped. Review the call before proceeding.');
			}
			if (call.state === SessionToolCallState.Observed || call.state === SessionToolCallState.Resolved) {
				continue;
			}
			if (call.state === SessionToolCallState.ExecutionQueued || call.state === SessionToolCallState.Running) {
				running = true;
				continue;
			}
			const blocked = response.waits?.some(
				w =>
					(w.status === SessionWaitStatus.Pending || w.status === SessionWaitStatus.Resolving) &&
					w.kind !== SessionWaitKind.ManualToolExecution &&
					(w.toolCallID ? w.toolCallID === id : w.id === call.waitID)
			);
			if (!blocked && projected.find(c => c.id === id)?.sessionActions?.canExecute) {
				ids.push(id);
			} else if (afterApproval && runtimeResponseIsActive(response)) {
				return undefined;
			} else {
				throw new Error('A captured Tool is no longer executable. Review the current actions.');
			}
		}
		if (ids.length > 0) {
			return { kind: 'execute', ids };
		}
		if (!followUp || consumed || !runtimeResponseIsActive(response)) {
			return { kind: 'done' };
		}
		if (running) {
			return undefined;
		}
		// Approval can start an automatic call. If its result is now waiting,
		// continue once, but do not continue a later batch or execute the call again.
		if (
			response.state === SessionTurnState.Waiting &&
			!response.toolCalls?.some(c => !c.providerManaged && !c.consumedByOperationID && !captured.has(c.id)) &&
			getRuntimeResponseComposerState(view, response).canContinueWithoutDraft
		) {
			return { kind: 'continue' };
		}
		return { kind: 'done' };
	};

	let decision = select(store.getSnapshot());
	if (!decision) {
		await waitForRuntimeValue(store, select, 'the captured Tool batch');
		decision = select(store.getSnapshot());
	}
	if (!decision) {
		throw new Error('The Tool batch changed. Review the current actions.');
	}
	if (decision.kind === 'execute') {
		await command(
			store,
			target,
			WorkflowResponseControlKind.ExecuteCalls,
			{ callIDs: decision.ids, continue: followUp },
			followUp ? 'Execute Tool calls and continue' : 'Execute Tool calls'
		);
	} else if (decision.kind === 'continue') {
		await command(store, target, WorkflowResponseControlKind.Continue, {}, 'Continue with Tool results');
	}
}
