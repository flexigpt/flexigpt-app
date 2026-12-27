import type {
	WorkflowResponseControlCommand,
	WorkflowResponseControlKind,
	WorkflowResponseTarget,
	WorkflowSessionCommandReceipt,
} from '@/appsdk/spec/sessions/workflow';
import { workflowSessionAppAPI } from '@/appsdk/spec/app/appapi';
import { UnifiedSessionReadState } from '@/appsdk/spec/sessions/base';

import { countChatDebugEvent } from '@/lib/chat_debug_trace';
import { chatTrace } from '@/lib/chat_trace';

import type { SessionRuntimeStore, SessionRuntimeView } from '@/chats/workflowsession/session_event_store';
import { runRuntimeCommand } from '@/chats/workflowsession/runtime_command_retry';
import { noteToolActionCommand } from '@/chats/workflowsession/tool_action_inspection';
import { ChatActionChanged, WorkflowSessionCommandError } from '@/chats/workflowsession/workflow_commands';

type ResponseControlFields = Omit<WorkflowResponseControlCommand, 'meta' | 'target' | 'kind'>;

export async function controlRuntimeResponse(
	store: SessionRuntimeStore,
	target: WorkflowResponseTarget,
	kind: WorkflowResponseControlKind,
	fields: ResponseControlFields = {},
	label = 'Control response'
): Promise<WorkflowSessionCommandReceipt> {
	if (store.sessionID !== target.sessionID) {
		throw new Error('The response belongs to another conversation.');
	}

	const view = store.getSnapshot();
	if (
		!view.hydrated ||
		view.needsResync ||
		view.closing ||
		view.readState === UnifiedSessionReadState.Closing ||
		view.readState === UnifiedSessionReadState.Deleted ||
		view.readState === UnifiedSessionReadState.Unavailable
	) {
		throw new ChatActionChanged();
	}

	const response = store.getResponse(target.executionID, target.workItemID);
	if (!response) {
		throw new ChatActionChanged();
	}

	countChatDebugEvent('runtimeResponseCommands');
	chatTrace('runtime.response-command.requested', {
		sessionID: target.sessionID,
		executionID: target.executionID,
		workItemID: target.workItemID,
		kind,
		responseRevision: response.revision,
		callCount: fields.callIDs?.length ?? (fields.callID ? 1 : 0),
		hasWait: fields.waitID !== undefined,
	});

	const ids = fields.callIDs ?? (fields.callID ? [fields.callID] : undefined);
	noteToolActionCommand(store, 'request', kind, target, ids, fields.waitID, fields.continue);
	const receipt = await runRuntimeCommand(
		target.sessionID,
		JSON.stringify(['response', target.executionID, target.workItemID, kind, fields]),
		id => ({
			meta: {
				id,
				...(response.revision > 0 ? { expectedResponseRevision: response.revision } : {}),
			},
			target,
			kind,
			...fields,
		}),
		command => workflowSessionAppAPI.controlResponse(command),
		label
	).catch((cause: unknown) => {
		noteToolActionCommand(
			store,
			'failed',
			kind,
			target,
			ids,
			fields.waitID,
			fields.continue,
			cause instanceof WorkflowSessionCommandError ? cause.receipt : undefined
		);
		throw cause;
	});
	noteToolActionCommand(store, 'receipt', kind, target, ids, fields.waitID, fields.continue, receipt);

	chatTrace('runtime.response-command.accepted', {
		sessionID: target.sessionID,
		executionID: target.executionID,
		workItemID: target.workItemID,
		kind,
		commandID: receipt.commandID,
	});

	return receipt;
}

/**
 * Waits for authoritative event-reduced state. This function performs no read,
 * polling, command replay, or optimistic runtime-state mutation.
 */
export function waitForRuntimeValue<T>(
	store: SessionRuntimeStore,
	select: (view: SessionRuntimeView) => T | undefined,
	label: string,
	timeoutMS = 15_000
): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		let settled = false;
		// oxlint-disable-next-line unicorn/consistent-function-scoping
		let unsubscribe = () => {};

		const timer = setTimeout(() => {
			finish();
			reject(new Error(`Timed out waiting for ${label}.`));
		}, timeoutMS);

		const finish = () => {
			if (settled) {
				return;
			}
			settled = true;
			clearTimeout(timer);
			unsubscribe();
		};

		const check = () => {
			if (settled) {
				return;
			}
			try {
				const view = store.getSnapshot();
				if (
					!view.hydrated ||
					view.needsResync ||
					view.closing ||
					view.readState === UnifiedSessionReadState.Closing ||
					view.readState === UnifiedSessionReadState.Deleted ||
					view.readState === UnifiedSessionReadState.Unavailable
				) {
					throw new ChatActionChanged();
				}
				const value = select(view);
				if (value !== undefined) {
					finish();
					resolve(value);
				}
			} catch (error) {
				finish();
				reject(error);
			}
		};

		unsubscribe = store.subscribe(check);
		check();
	});
}
