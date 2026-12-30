import { workflowSessionAppAPI } from '@/appsdk/app/spec/appapi';

import type { WorkflowResponseTarget, WorkflowSessionCommandReceipt } from '@/appsdk/sessions/spec/workflow';
import { SessionAutomationHoldScope, SessionTurnState, UnifiedSessionReadState } from '@/appsdk/sessions/spec/base';
import { SessionToolCallState as Call, SessionWaitKind, SessionWaitResolution } from '@/appsdk/sessions/spec/base_tool';
import {
	WorkflowResponseControlKind as Control,
	WorkflowWorkItemState as Step,
	WorkflowWaitResolution,
} from '@/appsdk/sessions/spec/workflow';
import type { SessionRuntimeStore, SessionRuntimeView } from '@/appsdk/sessions/lib/session_runtime_store';
import { runRuntimeCommand } from '@/appsdk/sessions/lib/runtime_command_retry';
import { controlRuntimeResponse, waitForRuntimeValue } from '@/appsdk/sessions/lib/runtime_commands';
import { getRuntimeResponseComposerState, runtimeResponseIsActive } from '@/appsdk/sessions/lib/runtime_presentation';
import { isProviderCall } from '@/appsdk/sessions/lib/tool_actions';
import { SessionActionChanged } from '@/appsdk/sessions/lib/workflow_session_commands';

import type { WorkflowSessionReviewAction } from '@/chats/conversation/workflow_review_types';
import type { ManualActionPlan, PendingComposer, PendingRow } from '@/chats/workflowsession/manual_action_plan';
import { WorkflowSessionReviewOwner as Owner } from '@/chats/conversation/workflow_review_types';
import { workflowReviewAllowedResolutions } from '@/chats/conversation/workflow_review_utils';
import {
	manualPlan,
	responseFor,
	responseKey,
	simpleDispatchBoundary,
} from '@/chats/workflowsession/manual_action_plan';

type Current = () => PendingComposer;
type Batch = ManualActionPlan['batches'][number];
const resultTimeout = 10 * 60_000;

function changed(): never {
	throw new SessionActionChanged();
}

// Waiting for the next user decision is not a failed command.
export class ComposerReviewNeeded extends SessionActionChanged {
	constructor(readonly keys: string[]) {
		super();
	}
}

function handOffReview(scope: PendingComposer, batch: Batch, ignore: ReadonlySet<string> = new Set()) {
	const keys = scope.reviews
		.filter(w => {
			if (ignore.has(w.key) || simpleDispatchBoundary(w) || w.requestKind === SessionWaitKind.ContinuationReview) {
				return false;
			}
			const t =
				w.toolTarget ??
				(w.owner === Owner.Response
					? w.target
					: {
							sessionID: w.sessionID,
							executionID: w.executionID,
							workItemID: w.workflowWait.workItemID,
						});
			// An unassigned request may be reviewed as a request for this
			// participant. It never authorizes a specific call here.
			return (
				responseKey(t) === responseKey(batch.target) &&
				(!w.toolCallIDs?.length || w.toolCallIDs.some(id => batch.callIDs.includes(id)))
			);
		})
		.map(w => w.key);
	if (keys.length > 0) {
		throw new ComposerReviewNeeded(keys);
	}
}

function reachedResponse(
	view: SessionRuntimeView,
	receipt: WorkflowSessionCommandReceipt,
	target: WorkflowResponseTarget
) {
	const r = responseFor(view, target);
	return r !== undefined && r.revision >= (receipt.responseRevision ?? 0);
}

function reachedExecution(
	view: SessionRuntimeView,
	receipt: WorkflowSessionCommandReceipt,
	target: WorkflowResponseTarget
) {
	const e = view.executions.find(execution => execution.executionID === target.executionID);
	return e !== undefined && e.revision >= (receipt.executionRevision ?? 0);
}

export async function resolveComposerReview(
	store: SessionRuntimeStore,
	current: Current,
	action: WorkflowSessionReviewAction
) {
	const item = current().reviews.find(w => w.key === action.item.key);
	if (
		!item ||
		item.owner !== action.owner ||
		!workflowReviewAllowedResolutions(item).includes(action.resolution) ||
		JSON.stringify(item.inputSchema) !== JSON.stringify(action.item.inputSchema)
	) {
		changed();
	}

	const target =
		item.owner === Owner.Response
			? item.target
			: {
					sessionID: item.sessionID,
					executionID: item.executionID,
					workItemID: item.workflowWait.workItemID,
				};
	const receipt =
		action.owner === Owner.Response
			? await controlRuntimeResponse(
					store,
					target,
					Control.ResolveWait,
					{
						waitID: item.waitID,
						resolution: action.resolution,
						waitInput: action.input,
					},
					'Resolve Tool request'
				)
			: await runRuntimeCommand(
					target.sessionID,
					JSON.stringify(['wait', target.executionID, item.waitID, action.resolution, action.input]),
					id => ({
						meta: { id, expectedExecutionRevision: store.getExecution(target.executionID)?.revision },
						sessionID: target.sessionID,
						executionID: target.executionID,
						waitID: item.waitID,
						resolution: action.resolution,
						response: action.input,
					}),
					cmd => workflowSessionAppAPI.resolveWorkflowWait(cmd),
					'Resolve Workflow request'
				);

	await waitForRuntimeValue(
		store,
		view => {
			current();
			const owner =
				item.owner === Owner.Response
					? responseFor(view, target)
					: view.executions.find(e => e.executionID === target.executionID);
			if (!owner) {
				changed();
			}
			const observed =
				item.owner === Owner.Response
					? reachedResponse(view, receipt, target)
					: reachedExecution(view, receipt, target);
			if (!observed) {
				return undefined;
			}
			const wait = owner.waits?.find(w => w.id === item.waitID);
			if (!wait || String(wait.status) === 'resolved') {
				return true;
			}
			if (String(wait.status) === 'pending' || String(wait.status) === 'resolving') {
				return undefined;
			}
			return changed();
		},
		'the selected choice'
	);
}

export async function continueWithResults(store: SessionRuntimeStore, target: WorkflowResponseTarget) {
	const view = store.getSnapshot();
	if (!view.hydrated || view.needsResync || view.closing || view.readState !== UnifiedSessionReadState.Available) {
		changed();
	}
	const route = getRuntimeResponseComposerState(view, responseFor(view, target)).replyAction ?? changed();
	switch (route.kind) {
		case 'continue':
			return controlRuntimeResponse(store, target, Control.Continue, {}, 'Continue reply');
		case 'responseWait':
			return controlRuntimeResponse(
				store,
				target,
				Control.ResolveWait,
				{
					waitID: route.waitID,
					resolution: SessionWaitResolution.Continue,
				},
				'Continue reply'
			);
		case 'workflowWait': {
			const execution = store.getExecution(target.executionID) ?? changed();
			return runRuntimeCommand(
				target.sessionID,
				JSON.stringify(['wait', target.executionID, route.waitID, WorkflowWaitResolution.Continue, undefined]),
				id => ({
					meta: { id, expectedExecutionRevision: execution.revision },
					sessionID: target.sessionID,
					executionID: target.executionID,
					waitID: route.waitID,
					resolution: WorkflowWaitResolution.Continue,
				}),
				cmd => workflowSessionAppAPI.resolveWorkflowWait(cmd),
				'Continue reply'
			);
		}
	}
}

function started(state: Call) {
	return state === Call.ExecutionQueued || state === Call.Running || state === Call.Resolved || state === Call.Observed;
}

function stopped(state: Call) {
	return state === Call.Failed || state === Call.Blocked || state === Call.Uncertain || state === Call.Cancelled;
}

function checkCoverage(sent: readonly string[], admitted?: string[], alreadyActive?: string[]) {
	if (admitted === undefined && alreadyActive === undefined) {
		return;
	}
	const ids = new Set([...(admitted ?? []), ...(alreadyActive ?? [])]);
	if (sent.some(id => !ids.has(id))) {
		// Do not mask an incomplete batch receipt by replaying effects one by one.
		throw new Error(
			`Incomplete batch receipt: requested ${JSON.stringify(sent)}, acknowledged ${JSON.stringify([...ids])}.`
		);
	}
}

async function executeCalls(store: SessionRuntimeStore, current: Current, batch: Batch, nativeFollow: boolean) {
	const select = (view: SessionRuntimeView) => {
		const scope = current();
		const r = responseFor(view, batch.target);
		if (!r) {
			changed();
		}
		const ids: string[] = [];
		handOffReview(scope, batch);
		for (const id of batch.callIDs) {
			const c = r.toolCalls?.find(call => call.id === id);
			if (!c || isProviderCall(c)) {
				changed();
			}
			if (c.consumedByOperationID || started(c.state)) {
				continue;
			}
			if (!runtimeResponseIsActive(r) || stopped(c.state)) {
				changed();
			}
			const row = scope.rows.find(
				scopeRow => scopeRow.call?.id === id && responseKey(scopeRow.target) === responseKey(batch.target)
			);
			if (!row?.runnable || row.beforeRun.length > 0 || !row.call?.sessionActions?.canExecute) {
				return undefined;
			}
			ids.push(id);
		}
		return ids;
	};
	// Wait for *every* not-yet-started member, not the first available member.
	await waitForRuntimeValue(store, select, 'all captured Tool actions');
	const ids = select(store.getSnapshot()) ?? changed();
	if (ids.length === 0) {
		return false;
	}
	const r = store.getResponse(batch.target.executionID, batch.target.workItemID) ?? changed();
	const follow =
		nativeFollow &&
		ids.length === batch.callIDs.length &&
		!(r.toolCalls ?? []).some(
			c =>
				!isProviderCall(c) &&
				!c.consumedByOperationID &&
				!batch.callIDs.includes(c.id) &&
				c.state !== Call.Resolved &&
				c.state !== Call.Observed
		);
	const receipt = await controlRuntimeResponse(
		store,
		batch.target,
		Control.ExecuteCalls,
		{ callIDs: ids, continue: follow },
		'Run Tool calls'
	);
	try {
		await waitForRuntimeValue(
			store,
			view => {
				const response = responseFor(view, batch.target) ?? changed();
				const captured = ids.map(id => {
					const c = response.toolCalls?.find(v => v.id === id);
					if (!c || isProviderCall(c)) {
						changed();
					}
					return c;
				});
				if (captured.every(c => c.consumedByOperationID || started(c.state))) {
					return reachedResponse(view, receipt, batch.target) ? true : undefined;
				}
				// Evaluation can publish an approval instead of a dispatch.
				// Release the command lock and present that choice; do not
				// wait for the user to approve with a disabled Review button.
				handOffReview(current(), batch);
				if (captured.some(c => !c.consumedByOperationID && stopped(c.state))) {
					throw new Error('A requested Tool did not finish.');
				}
				return undefined;
			},
			`dispatch of all ${ids.length} requested Tool calls (${JSON.stringify(ids)})`
		);
	} catch (error) {
		// Optional receipt lists are not a substitute for per-call state.
		// If observation fails, retain the specific partial-batch diagnostic.
		if (!(error instanceof SessionActionChanged)) {
			checkCoverage(ids, receipt.toolCallIDs, receipt.alreadyActiveToolCallIDs);
		}
		throw error;
	}
	return follow;
}

function stepStarted(state: Step) {
	return state === Step.Dispatched || state === Step.Binding || state === Step.Completed;
}

async function executeSteps(store: SessionRuntimeStore, current: Current, plan: ManualActionPlan, settle: boolean) {
	if (plan.steps.length === 0) {
		return;
	}
	const target = plan.steps[0];
	const select = () => {
		const scope = current();
		const e = store.getExecution(target.executionID) ?? changed();
		const ids: string[] = [];
		for (const t of plan.steps) {
			const step = e.workItems.find(w => w.id === t.workItemID) ?? changed();
			if (stepStarted(step.state)) {
				continue;
			}
			if ([Step.Failed, Step.Cancelled, Step.Blocked, Step.Uncertain].includes(step.state)) {
				changed();
			}
			const row = scope.rows.find(w => !w.call && w.target.workItemID === t.workItemID);
			if (!row?.runnable || row.beforeRun.length > 0) {
				return undefined;
			}
			ids.push(t.workItemID);
		}
		return ids;
	};
	await waitForRuntimeValue(store, select, 'all captured steps');
	const ids = select() ?? changed();
	if (ids.length > 0) {
		const receipt = await runRuntimeCommand(
			target.sessionID,
			JSON.stringify(['steps', target.executionID, ids.toSorted()]),
			id => ({
				meta: { id, expectedExecutionRevision: store.getExecution(target.executionID)?.revision },
				sessionID: target.sessionID,
				executionID: target.executionID,
				workItemIDs: ids,
			}),
			cmd => workflowSessionAppAPI.executeWorkItems(cmd),
			'Run steps'
		);
		checkCoverage(ids, receipt.workItemIDs);
		await waitForRuntimeValue(
			store,
			v => (reachedExecution(v, receipt, target) ? true : undefined),
			'the accepted steps'
		);
	}
	await waitForRuntimeValue(
		store,
		() => {
			const e = store.getExecution(target.executionID) ?? changed();
			return plan.steps.every(t => {
				const step = e.workItems.find(w => w.id === t.workItemID) ?? changed();
				if ([Step.Failed, Step.Cancelled, Step.Blocked, Step.Uncertain].includes(step.state)) {
					throw new Error('A requested step did not finish.');
				}
				return settle ? step.state === Step.Completed : stepStarted(step.state);
			})
				? true
				: undefined;
		},
		'the requested steps',
		settle ? resultTimeout : undefined
	);
}

async function holdFollowUp(store: SessionRuntimeStore, target: WorkflowResponseTarget) {
	const r = store.getResponse(target.executionID, target.workItemID) ?? changed();
	if (r.automation?.automaticFollowUpHeld || !r.automation?.canHoldAutomaticFollowUp) {
		return;
	}
	const receipt = await controlRuntimeResponse(
		store,
		target,
		Control.SetAutomationHold,
		{
			continuationHold: true,
			enabled: true,
			holdScope: SessionAutomationHoldScope.OneBatch,
		},
		'Hold follow-up for this batch'
	);
	await waitForRuntimeValue(
		store,
		v => {
			const live = responseFor(v, target);
			if (!live || !runtimeResponseIsActive(live)) {
				changed();
			}
			return reachedResponse(v, receipt, target) && live.automation?.automaticFollowUpHeld ? true : undefined;
		},
		'the follow-up choice'
	);
}

export async function runManualPlan(
	store: SessionRuntimeStore,
	current: Current,
	plan: ManualActionPlan,
	submit: boolean
) {
	const initial = current();
	if (manualPlan(initial, plan.key, submit)?.signature !== plan.signature) {
		for (const b of plan.batches) {
			handOffReview(initial, b);
		}
		changed();
	}
	const native = submit && plan.batches.length === 1 && plan.follow.length === 1 && plan.steps.length === 0;
	for (const b of plan.batches) {
		current();
		// ExecuteCalls already carries continue:false for manual dispatch.
		// A hold is needed only if resolving an approval can itself start
		// an automatic call before the requested dispatch/continuation.
		const approvalCanStartAutomatic = initial.rows.some(
			row =>
				row.call?.automatic === true &&
				responseKey(row.target) === responseKey(b.target) &&
				b.callIDs.includes(row.call.id) &&
				row.beforeRun.length > 0
		);
		if (!native && approvalCanStartAutomatic) {
			await holdFollowUp(store, b.target);
		}
	}
	for (const approval of plan.waits) {
		// Resolve only the captured ID and choice. A newly arrived wait,
		// especially one requiring input, is never substituted for it.
		await resolveComposerReview(store, current, approval);
	}
	await executeSteps(store, current, plan, submit && plan.follow.length > 0);
	const nativeTargets = new Set<string>();
	for (const batch of plan.batches) {
		const captured = plan.follow.find(f => responseKey(f.target) === responseKey(batch.target));
		const r = store.getResponse(batch.target.executionID, batch.target.workItemID) ?? changed();
		const sameInput =
			captured &&
			captured.inputRevision === r.continuation.revision &&
			(r.toolCalls ?? []).every(c => isProviderCall(c) || c.consumedByOperationID || captured.ids.includes(c.id));
		if (await executeCalls(store, current, batch, native && Boolean(sameInput))) {
			nativeTargets.add(responseKey(batch.target));
		}
	}
	if (!submit) {
		return;
	}

	// For mixed plans, gather *all* results before continuing any response.
	// Also covers calls that approval itself caused the backend to dispatch.
	const targets: WorkflowResponseTarget[] = [];
	for (const f of plan.follow) {
		if (nativeTargets.has(responseKey(f.target))) {
			continue;
		}
		const decision = () => {
			const scope = current();
			const view = store.getSnapshot();
			const r = responseFor(view, f.target) ?? changed();
			if (!runtimeResponseIsActive(r) || r.state === SessionTurnState.Cancelling) {
				return 'done';
			}
			const live = (r.toolCalls ?? []).filter(c => !isProviderCall(c) && !c.consumedByOperationID);
			if (live.some(c => !f.ids.includes(c.id)) || r.continuation.revision !== f.inputRevision) {
				changed();
			}
			if (f.ids.length > 0 && live.length === 0) {
				return 'done';
			}
			handOffReview(scope, { target: f.target, callIDs: f.ids });
			if (live.some(c => stopped(c.state))) {
				throw new Error('A requested Tool did not finish.');
			}
			// A direct Send may use an offered Continue. A captured batch
			// additionally promised to wait for each of its own results.
			if (live.some(c => !c.selectedResultID)) {
				return undefined;
			}
			if (f.ids.some(id => !r.toolCalls?.some(c => c.id === id))) {
				changed();
			}
			return getRuntimeResponseComposerState(view, r).canContinueWithoutDraft ? 'continue' : undefined;
		};
		if ((await waitForRuntimeValue(store, decision, 'Tool results', resultTimeout)) === 'continue') {
			targets.push(f.target);
		}
	}
	for (const target of targets) {
		current();
		const f = plan.follow.find(entry => responseKey(entry.target) === responseKey(target)) ?? changed();
		const r = store.getResponse(target.executionID, target.workItemID) ?? changed();
		const calls = (r.toolCalls ?? []).filter(c => !isProviderCall(c) && !c.consumedByOperationID);
		if (
			r.continuation.revision !== f.inputRevision ||
			calls.some(c => !f.ids.includes(c.id)) ||
			f.ids.some(id => !r.toolCalls?.some(c => c.id === id))
		) {
			changed();
		}
		if (calls.some(c => !c.selectedResultID)) {
			changed();
		}

		if (f.ids.length > 0 && calls.length === 0) {
			continue;
		}
		await continueWithResults(store, target);
	}
}

export async function recoverComposerItem(
	store: SessionRuntimeStore,
	current: Current,
	captured: PendingRow,
	choice: 'retry' | 'skip' | 'useError'
) {
	const row = current().rows.find(item => item.key === captured.key);
	if (!row?.[choice]) {
		changed();
	}
	const t = row.target;
	if (!row.call) {
		if (choice !== 'retry') {
			changed();
		}
		const revision = store.getExecution(t.executionID)?.revision ?? changed();
		const receipt = await runRuntimeCommand(
			t.sessionID,
			JSON.stringify(['retry-step', t.executionID, t.workItemID]),
			id => ({ meta: { id, expectedExecutionRevision: revision }, ...t }),
			cmd => workflowSessionAppAPI.retryWorkItem(cmd),
			'Retry step'
		);
		await waitForRuntimeValue(
			store,
			v =>
				reachedExecution(v, receipt, t) && (store.getExecution(t.executionID)?.revision ?? 0) > revision
					? true
					: undefined,
			'the step to update'
		);
		return;
	}
	const revision = responseFor(store.getSnapshot(), t)?.revision ?? changed();
	const receipt = await controlRuntimeResponse(
		store,
		t,
		choice === 'retry' ? Control.RetryCall : choice === 'skip' ? Control.SkipCall : Control.CompleteCallAsError,
		{ callID: row.call.id, ...(choice === 'useError' ? { error: row.call.errorMessage || 'The Tool failed.' } : {}) },
		'Update Tool'
	);
	await waitForRuntimeValue(
		store,
		v => (reachedResponse(v, receipt, t) && (responseFor(v, t)?.revision ?? 0) > revision ? true : undefined),
		'the Tool to update'
	);
}
