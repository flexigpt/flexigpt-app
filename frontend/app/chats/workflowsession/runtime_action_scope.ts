import type {
	UnifiedSessionSnapshot,
	WorkflowActionDescriptor,
	WorkflowResponsePresentation,
} from '@/appsdk/sessions/workflow';
import type { SessionRuntimeView } from '@/chats/workflowsession/session_event_store';
import { WorkflowActionKind, WorkflowActionOwner } from '@/appsdk/sessions/workflow';

type Owners = Pick<SessionRuntimeView, 'responses' | 'executions'>;
interface Route {
	executionID: string;
	workItemID?: string;
	response?: WorkflowResponsePresentation;
}

const callKinds = new Set([
	WorkflowActionKind.ExecuteToolCall,
	WorkflowActionKind.RetryToolCall,
	WorkflowActionKind.SkipToolCall,
	WorkflowActionKind.CompleteToolAsError,
]);

function routeFor(owners: Owners, action: WorkflowActionDescriptor, envelope?: string): Route | undefined {
	if (action.executionID && envelope && action.executionID !== envelope) {
		return undefined;
	}
	const executionID = action.executionID ?? envelope;
	const wait = action.kind === WorkflowActionKind.ResolveWait;
	const call = callKinds.has(action.kind);
	const turn = action.owner === WorkflowActionOwner.Turn;
	const candidates: Route[] = [];

	if (call || wait || turn) {
		for (const response of owners.responses) {
			if (executionID && executionID !== response.executionID) {
				continue;
			}
			if (action.workItemID && action.workItemID !== response.workItemID) {
				continue;
			}
			if (call && !action.toolCallID) {
				continue;
			}
			if (action.toolCallID && !response.toolCalls?.some(c => c.id === action.toolCallID)) {
				continue;
			}
			if (wait && (!action.waitID || !response.waits?.some(w => w.id === action.waitID))) {
				continue;
			}
			if (action.turnID) {
				const execution = owners.executions.find(e => e.executionID === response.executionID);
				const turnID = execution?.workItems.find(i => i.id === response.workItemID)?.baseTurnID;
				if (turnID && turnID !== action.turnID) {
					continue;
				}
				if (!turnID && !action.workItemID && !action.toolCallID && !action.waitID) {
					continue;
				}
			}
			candidates.push({ executionID: response.executionID, workItemID: response.workItemID, response });
		}
	}
	if (!call && !turn && !action.turnID && !action.toolCallID) {
		for (const execution of owners.executions) {
			if (executionID && executionID !== execution.executionID) {
				continue;
			}
			if (action.workItemID && !execution.workItems.some(i => i.id === action.workItemID)) {
				continue;
			}
			if (
				wait &&
				!execution.waits?.some(
					w => w.id === action.waitID && (!action.workItemID || w.workItemID === action.workItemID)
				)
			) {
				continue;
			}
			candidates.push({ executionID: execution.executionID, workItemID: action.workItemID });
		}
	}
	return candidates.length === 1 ? candidates[0] : undefined;
}

/** Snapshot-only fallbacks. Scope and revision stamps are local lookup guards, not command fields. */
export function captureSnapshotActions(snapshot: UnifiedSessionSnapshot): WorkflowActionDescriptor[] {
	const owners = snapshot.presentation;
	return owners.actions.flatMap(action => {
		const route = routeFor(owners, action);
		if (!route) {
			return [];
		}
		const execution = owners.executions.find(e => e.executionID === route.executionID);
		return [
			{
				...action,
				executionID: route.executionID,
				workItemID: route.workItemID,
				expectedExecutionRevision: action.expectedExecutionRevision ?? execution?.revision,
				expectedTurnRevision: action.expectedTurnRevision ?? route.response?.revision,
			},
		];
	});
}

/** Without a response ID this returns Workflow actions, not actions of its Base Turns. */
export function scopedRuntimeActions(
	view: SessionRuntimeView,
	executionID: string,
	responseWorkItemID?: string
): WorkflowActionDescriptor[] {
	const execution = view.executions.find(e => e.executionID === executionID);
	const actions = new Map<string, WorkflowActionDescriptor>();

	const add = (action: WorkflowActionDescriptor, envelope?: string) => {
		const route = routeFor(view, action, envelope);
		if (!route || route.executionID !== executionID || route.response?.workItemID !== responseWorkItemID) {
			return;
		}
		if (action.expectedExecutionRevision !== undefined && action.expectedExecutionRevision !== execution?.revision) {
			return;
		}
		if (action.expectedTurnRevision !== undefined && action.expectedTurnRevision !== route.response?.revision) {
			return;
		}
		if (action.expectedBaseRevision !== undefined && action.expectedBaseRevision !== view.sessionRevision) {
			return;
		}
		if (action.expectedWorkflowRevision !== undefined && action.expectedWorkflowRevision !== view.workflowRevision) {
			return;
		}
		const key = JSON.stringify([action.kind, route.workItemID, action.toolCallID, action.waitID]);
		actions.set(key, action);
	};

	for (const action of view.actions) {
		add(action);
	}
	// A local disabled descriptor replaces, rather than ORs with, a global enabled one.
	for (const action of execution?.actions ?? []) {
		add(action, executionID);
	}
	return [...actions.values()];
}
