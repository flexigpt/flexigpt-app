import type {
	UnifiedSessionSnapshot,
	WorkflowActionDescriptor,
	WorkflowResponseTarget,
	WorkflowSessionCommandReceipt,
} from '@/appsdk/sessions/spec/workflow';

import type { PendingComposer } from '@/chats/workflowsession/manual_action_plan';
import type { SessionRuntimeStore } from '@/chats/workflowsession/session_event_store';
import { manualPlan } from '@/chats/workflowsession/manual_action_plan';
import { getRuntimeResponseComposerState, runtimeResponseActions } from '@/chats/workflowsession/runtime_presentation';
import { needsActionInput } from '@/chats/workflowsession/tool_actions';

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

const reads = new WeakMap<SessionRuntimeStore, { sequence: number; actions: ReturnType<typeof cut> }>();

export function noteToolActionRead(store: SessionRuntimeStore, snapshot: UnifiedSessionSnapshot) {
	reads.set(store, { sequence: snapshot.eventSequence, actions: cut(snapshot.presentation.actions) });
}

interface CommandFact {
	kind: string;
	target: WorkflowResponseTarget;
	callIDs?: readonly string[];
	waitID?: string;
	follow?: boolean;
	phase: 'request' | 'receipt' | 'failed';
	commandID?: string;
	accepted?: boolean;
	pending?: boolean;
	committed?: boolean;
	admitted?: string[];
	alreadyActive?: string[];
	waits?: string[];
	rejection?: string;
}

const commands = new WeakMap<SessionRuntimeStore, CommandFact[]>();

export function noteToolActionCommand(
	store: SessionRuntimeStore,
	phase: CommandFact['phase'],
	kind: string,
	target: WorkflowResponseTarget,
	ids?: readonly string[],
	waitID?: string,
	follow?: boolean,
	receipt?: WorkflowSessionCommandReceipt
) {
	const next: CommandFact = {
		phase,
		kind,
		target,
		callIDs: ids,
		waitID,
		follow,
		commandID: receipt?.commandID,
		accepted: receipt?.accepted,
		pending: receipt?.pending,
		committed: receipt?.committed,
		admitted: receipt?.toolCallIDs,
		alreadyActive: receipt?.alreadyActiveToolCallIDs,
		waits: receipt?.waitIDs,
		rejection: receipt?.rejection?.code,
	};
	commands.set(store, [...(commands.get(store) ?? []).slice(-15), next]);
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
		lastRead: reads.get(store),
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
		lastResponseCommands: commands.get(store) ?? [],
	};
	console.info('chat.tool-actions.scope', JSON.stringify(result));
}
