import type { WorkflowActionDescriptor } from '@/appsdk/sessions/spec/workflow';
import type { SessionRuntimeStore } from '@/appsdk/sessions/lib/session_runtime_store';
import { getSessionRuntimeRead, getSessionRuntimeResponseCommands } from '@/appsdk/sessions/lib/runtime_inspection';
import { getRuntimeResponseComposerState, runtimeResponseActions } from '@/appsdk/sessions/lib/runtime_presentation';
import { needsActionInput } from '@/appsdk/sessions/lib/tool_actions';

import type { PendingComposer } from '@/chats/workflowsession/manual_action_plan';
import { manualPlan } from '@/chats/workflowsession/manual_action_plan';

export const INSPECT_TOOL_ACTIONS = 'flexigpt:inspect-tool-actions';

function actionFact(a: WorkflowActionDescriptor) {
	return {
		kind: a.kind,
		owner: a.owner,
		available: a.available,
		executionID: a.executionID,
		workItemID: a.workItemID,
		toolCallID: a.toolCallID,
		waitID: a.waitID,
		hasTurnQualifier: Boolean(a.turnID),
		requiresInput: needsActionInput(a.inputSchema),
		choices: a.allowedResolutions,
		expectedBaseRevision: a.expectedBaseRevision,
		expectedWorkflowRevision: a.expectedWorkflowRevision,
		expectedExecutionRevision: a.expectedExecutionRevision,
		expectedTurnRevision: a.expectedTurnRevision,
	};
}

function cut(actions: readonly WorkflowActionDescriptor[]) {
	return {
		count: actions.length,
		first: actions.slice(0, 128).map(a => {
			return actionFact(a);
		}),
	};
}

export function printToolActionInspection(
	store: SessionRuntimeStore,
	scope: PendingComposer,
	gates: Record<string, string | boolean | undefined>
) {
	const v = store.getSnapshot();
	const execution = v.executions.find(e => e.executionID === scope.executionID);
	const play = manualPlan(scope);
	const forward = manualPlan(scope, undefined, true);
	const lastRead = getSessionRuntimeRead(store);
	const result = {
		gates,
		sessionID: v.sessionID,
		foreground: v.foregroundExecutionID,
		executionID: scope.executionID,
		sequence: v.eventSequence,
		baseRevision: v.sessionRevision,
		workflowRevision: v.workflowRevision,
		hydrated: v.hydrated,
		readState: v.readState,
		needsRead: Boolean(v.needsResync),
		lastRead: lastRead
			? {
					sequence: lastRead.sequence,
					actions: cut(lastRead.actions),
				}
			: undefined,
		snapshotActionsNow: cut(v.actions),
		execution: execution && {
			state: execution.state,
			revision: execution.revision,
			actions: cut(execution.actions),
			steps: execution.workItems.map(s => ({ id: s.id, type: s.type, state: s.state })),
			waits: execution.waits?.map(w => ({
				id: w.id,
				workItemID: w.workItemID,
				kind: w.kind,
				status: w.status,
				choices: w.allowedResolutions,
				requiresInput: needsActionInput(w.inputSchema),
			})),
		},
		relations: v.waitRelations
			?.filter(w => w.executionID === scope.executionID)
			.map(w => ({
				workItemID: w.workItemID,
				baseWaitID: w.baseWaitID,
				workflowWaitID: w.workflowWaitID,
			})),
		responses: scope.responses.map(r => {
			const state = getRuntimeResponseComposerState(v, r);
			return {
				workItemID: r.workItemID,
				state: r.state,
				status: r.status,
				revision: r.revision,
				inputRevision: r.continuation.revision,
				consumedRevision: r.continuation.consumedRevision,
				generating: state.generating,
				replyAction: state.replyAction ?? null,
				selected: state.hasSelectedResults,
				followUpHeld: r.automation?.automaticFollowUpHeld,
				scopedActions: cut(runtimeResponseActions(v, r)),
				calls: r.toolCalls?.map(c => ({
					id: c.id,
					state: c.state,
					waitID: c.waitID,
					selectedResultID: c.selectedResultID,
					consumed: Boolean(c.consumedByOperationID),
					provider: c.providerManaged === true,
					automatic: c.automatic === true,
				})),
				waits: r.waits?.map(w => ({
					id: w.id,
					kind: w.kind,
					status: w.status,
					toolCallID: w.toolCallID,
					choices: w.allowedResolutions,
					requiresInput: needsActionInput(w.inputSchema),
				})),
			};
		}),
		rows: scope.rows.map(r => ({
			workItemID: r.target.workItemID,
			callID: r.call?.id,
			runnable: r.runnable,
			individual: r.individual,
			preparing: r.preparing,
			busy: r.busy,
			retry: r.retry,
			skip: r.skip,
			useError: r.useError,
			choices: r.reviews.map(w => w.waitID),
			prerequisites: r.beforeRun.map(a => [a.item.waitID, a.resolution]),
		})),
		waiting: scope.waiting,
		unassigned: scope.unassignedWaits,
		unpublished: scope.unpublishedCount,
		replyGaps: scope.replyGaps,
		play: play?.batches ?? null,
		forward: forward?.batches ?? null,
		lastResponseCommands: getSessionRuntimeResponseCommands(store),
	};
	console.info('chat.tool-actions.scope', JSON.stringify(result));
}
