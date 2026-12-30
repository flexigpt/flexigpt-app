import { workflowSessionAppAPI } from '@/appsdk/app/spec/appapi';

import type {
	WorkflowResponseControlCommand,
	WorkflowResponseControlKind,
	WorkflowResponseTarget,
	WorkflowSessionCommandReceipt,
} from '@/appsdk/sessions/spec/workflow';
import { UnifiedSessionReadState } from '@/appsdk/sessions/spec/base';
import type { SessionRuntimeStore, SessionRuntimeView } from '@/appsdk/sessions/lib/session_runtime_store';
import { runRuntimeCommand } from '@/appsdk/sessions/lib/runtime_command_retry';
import { noteSessionRuntimeResponseCommand } from '@/appsdk/sessions/lib/runtime_inspection';
import { sessionRuntimeDiagnostics } from '@/appsdk/sessions/lib/session_runtime_diagnostics';
import { SessionActionChanged, WorkflowSessionCommandError } from '@/appsdk/sessions/lib/workflow_session_commands';

type ResponseControlFields = Omit<WorkflowResponseControlCommand, 'meta' | 'target' | 'kind'>;

export async function controlRuntimeResponse(
	store: SessionRuntimeStore,
	target: WorkflowResponseTarget,
	kind: WorkflowResponseControlKind,
	fields: ResponseControlFields = {},
	label = 'Control response'
): Promise<WorkflowSessionCommandReceipt> {
	if (store.sessionID !== target.sessionID) {
		throw new Error('The response belongs to another session.');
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
		throw new SessionActionChanged();
	}

	const response = store.getResponse(target.executionID, target.workItemID);
	if (!response) {
		throw new SessionActionChanged();
	}

	sessionRuntimeDiagnostics.count('runtimeResponseCommands');
	sessionRuntimeDiagnostics.trace('runtime.response-command.requested', {
		sessionID: target.sessionID,
		executionID: target.executionID,
		workItemID: target.workItemID,
		kind,
		responseRevision: response.revision,
		callCount: fields.callIDs?.length ?? (fields.callID ? 1 : 0),
		hasWait: fields.waitID !== undefined,
	});

	const ids = fields.callIDs ?? (fields.callID ? [fields.callID] : undefined);

	noteSessionRuntimeResponseCommand(store, 'request', kind, target, ids, fields.waitID, fields.continue);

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
		noteSessionRuntimeResponseCommand(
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

	noteSessionRuntimeResponseCommand(store, 'receipt', kind, target, ids, fields.waitID, fields.continue, receipt);

	sessionRuntimeDiagnostics.trace('runtime.response-command.accepted', {
		sessionID: target.sessionID,
		executionID: target.executionID,
		workItemID: target.workItemID,
		kind,
		commandID: receipt.commandID,
	});

	return receipt;
}

/**
 * Waits for event-reduced state only. It performs no read, polling, command
 * replay, or optimistic state mutation.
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

		const finish = () => {
			if (settled) {
				return;
			}

			settled = true;
			clearTimeout(timer);
			unsubscribe();
		};

		const timer = setTimeout(() => {
			finish();
			reject(new Error(`Timed out waiting for ${label}.`));
		}, timeoutMS);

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
					throw new SessionActionChanged();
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
