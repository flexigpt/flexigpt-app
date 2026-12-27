import type {
	UnifiedSessionSnapshot,
	WorkflowActionDescriptor,
	WorkflowResponsePresentation,
} from '@/appsdk/sessions/spec/workflow';
import { SessionTurnState } from '@/appsdk/sessions/spec/base';
import { WorkflowActionKind as Kind, WorkflowActionOwner as Owner } from '@/appsdk/sessions/spec/workflow';

import type { SessionRuntimeView } from '@/chats/workflowsession/session_event_store';

interface Route {
	executionID: string;
	workItemID?: string;
	response?: WorkflowResponsePresentation;
}

type Owners = Pick<SessionRuntimeView, 'responses' | 'executions'>;

const callKinds = new Set([Kind.ExecuteToolCall, Kind.RetryToolCall, Kind.SkipToolCall, Kind.CompleteToolAsError]);
const responseKinds = new Set([Kind.PauseTurn, Kind.ResumeTurn, Kind.CancelTurn, Kind.ContinueTurn]);
const terminalResponseStates = new Set([
	SessionTurnState.Completed,
	SessionTurnState.Failed,
	SessionTurnState.Cancelled,
]);

function routeFor(view: Owners, action: WorkflowActionDescriptor, envelope?: string): Route | undefined {
	if (envelope && action.executionID && envelope !== action.executionID) {
		return undefined;
	}
	const executionID = action.executionID ?? envelope;
	const wait = action.kind === Kind.ResolveWait;
	const call = callKinds.has(action.kind);
	const responseControl = responseKinds.has(action.kind);
	const responseOwnedWait = wait && (action.owner === Owner.Turn || action.owner === Owner.ToolCall);
	const responseOwnedAction = call || responseControl || responseOwnedWait;
	// A response control can be addressed by an execution and a backend Turn
	// identity without repeating the public WorkItem ID. The composer cannot
	// route from a Turn ID, so infer a route only when exactly one live
	// response exists in the known execution.
	const inferUnqualifiedResponseRoute = responseControl && !action.workItemID && !action.toolCallID && !action.waitID;
	const candidates: Route[] = [];

	if ((call && !action.toolCallID) || (wait && !action.waitID)) {
		return undefined;
	}

	// Response controls are public Workflow-response controls. The backend
	// now supplies executionID and workItemID for every response-owned action.
	// Never infer a public WorkItem from a Base Turn identity or from another
	// active response.
	if (responseOwnedAction && (!executionID || !action.workItemID)) {
		return undefined;
	}

	if (
		(call || wait || responseControl) &&
		(action.workItemID || action.toolCallID || action.waitID || inferUnqualifiedResponseRoute)
	) {
		for (const response of view.responses) {
			if (
				(executionID && response.executionID !== executionID) ||
				(action.workItemID && response.workItemID !== action.workItemID) ||
				(action.toolCallID && !response.toolCalls?.some(c => c.id === action.toolCallID)) ||
				(action.waitID && !response.waits?.some(w => w.id === action.waitID)) ||
				(inferUnqualifiedResponseRoute && terminalResponseStates.has(response.state))
			) {
				continue;
			}
			if (wait && (action.owner === Owner.Execution || action.owner === Owner.WorkItem)) {
				continue;
			}
			candidates.push({ executionID: response.executionID, workItemID: response.workItemID, response });
		}
	}

	if (
		!call &&
		!responseControl &&
		!action.toolCallID &&
		action.owner !== Owner.Turn &&
		action.owner !== Owner.ToolCall
	) {
		for (const execution of view.executions) {
			if (
				(executionID && execution.executionID !== executionID) ||
				(!executionID && !action.workItemID && !action.waitID) ||
				(action.workItemID && !execution.workItems.some(w => w.id === action.workItemID))
			) {
				continue;
			}
			const linked = wait
				? execution.waits?.find(
						w => w.id === action.waitID && (!action.workItemID || w.workItemID === action.workItemID)
					)
				: undefined;
			if (!wait || linked) {
				candidates.push({ executionID: execution.executionID, workItemID: action.workItemID ?? linked?.workItemID });
			}
		}
	}

	return candidates.length === 1 ? candidates[0] : undefined;
}

export function captureSnapshotActions(snapshot: UnifiedSessionSnapshot): WorkflowActionDescriptor[] {
	return snapshot.presentation.actions.flatMap(action => {
		const route = routeFor(snapshot.presentation, action);
		if (!route) {
			return [];
		}
		const execution = snapshot.presentation.executions.find(e => e.executionID === route.executionID);
		return [
			{
				...action,
				executionID: route.executionID,
				workItemID: route.workItemID,
				expectedTurnRevision: action.expectedTurnRevision ?? route.response?.revision,
				expectedExecutionRevision: action.expectedExecutionRevision ?? execution?.revision,
			},
		];
	});
}

export function scopedRuntimeActions(
	view: SessionRuntimeView,
	executionID: string,
	responseWorkItemID?: string
): WorkflowActionDescriptor[] {
	const execution = view.executions.find(e => e.executionID === executionID);
	const byKey = new Map<string, WorkflowActionDescriptor>();

	function add(action: WorkflowActionDescriptor, envelope?: string) {
		const route = routeFor(view, action, envelope);
		if (!route || route.executionID !== executionID || route.response?.workItemID !== responseWorkItemID) {
			return;
		}
		const key = JSON.stringify([action.kind, route.workItemID, action.toolCallID, action.waitID]);
		// Compare fences before replacing a descriptor. Only a current
		// descriptor, including a current denial, can replace another.
		if (
			(action.expectedExecutionRevision !== undefined && execution?.revision !== action.expectedExecutionRevision) ||
			(action.expectedTurnRevision !== undefined && route.response?.revision !== action.expectedTurnRevision) ||
			(action.expectedBaseRevision !== undefined && view.sessionRevision !== action.expectedBaseRevision) ||
			(action.expectedWorkflowRevision !== undefined && view.workflowRevision !== action.expectedWorkflowRevision)
		) {
			return;
		}
		byKey.set(key, { ...action, executionID, workItemID: route.workItemID });
	}

	for (const action of view.actions) {
		add(action);
	}
	for (const action of execution?.actions ?? []) {
		add(action, executionID);
	}
	return [...byKey.values()];
}
