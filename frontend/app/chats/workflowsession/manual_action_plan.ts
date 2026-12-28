import type { WorkflowResponsePresentation, WorkflowResponseTarget } from '@/appsdk/sessions/spec/workflow';
import type { UIToolCall, UIToolOutput } from '@/appsdk/tools/spec/ui_tool';
import { SessionTurnState } from '@/appsdk/sessions/spec/base';
import {
	SessionToolCallState as Call,
	SessionWaitKind,
	SessionWaitResolution,
	SessionWaitStatus,
} from '@/appsdk/sessions/spec/base_tool';
import { uiSessionResponseKey, uiSessionToolCallKey } from '@/appsdk/sessions/spec/ui_workflow';
import {
	WorkflowActionKind as Action,
	WorkflowWorkItemState as Step,
	WorkflowExecutionState,
	WorkflowWaitKind,
	WorkflowWaitResolution,
	WorkflowWorkItemType,
} from '@/appsdk/sessions/spec/workflow';

import type {
	WorkflowSessionReviewAction,
	WorkflowSessionReviewItem,
} from '@/chats/conversation/workflow_review_types';
import type { ComposerScopeTarget } from '@/chats/workflowsession/runtime_presentation';
import type { SessionRuntimeView } from '@/chats/workflowsession/session_event_store';
import { WorkflowSessionReviewOwner as Owner } from '@/chats/conversation/workflow_review_types';
import {
	collectWorkflowSessionReviewItems,
	workflowReviewAllowedResolutions,
} from '@/chats/conversation/workflow_review_utils';
import { scopedRuntimeActions } from '@/chats/workflowsession/runtime_action_scope';
import {
	foregroundOwner,
	getRuntimeResponseComposerState,
	projectRuntimeResponseToolActivity,
	runtimeExecutionIsActive,
	runtimeResponseIsActive,
	runtimeResponseTarget,
} from '@/chats/workflowsession/runtime_presentation';
import { isProviderCall, needsActionInput } from '@/chats/workflowsession/tool_actions';

function workflowToolApprovalKey(target: WorkflowResponseTarget, id: string) {
	return uiSessionToolCallKey(target.sessionID, target.executionID, target.workItemID, id);
}

export function responseKey(target: WorkflowResponseTarget) {
	return uiSessionResponseKey(target.sessionID, target.executionID, target.workItemID);
}

function stepKey(target: WorkflowResponseTarget) {
	return JSON.stringify(['step', responseKey(target)]);
}

export interface PendingRow {
	key: string;
	target: WorkflowResponseTarget;
	label: string;
	call?: UIToolCall;
	reviews: WorkflowSessionReviewItem[];
	beforeRun: WorkflowSessionReviewAction[];
	runnable: boolean;
	individual: boolean;
	retry: boolean;
	skip: boolean;
	useError: boolean;
	preparing: boolean;
	busy: boolean;
}

function rowRequiresUserAttention(row: PendingRow): boolean {
	if (row.busy || row.preparing) {
		return false;
	}

	// Recovery always requires an explicit user decision, even when the
	// original call was automatic.
	if (row.retry || row.skip || row.useError) {
		return true;
	}

	// Workflow work-item rows have no runtime auto-execution projection in
	// this presentation. When the runtime exposes one, it is actionable.
	if (!row.call) {
		return row.runnable || row.reviews.length > 0;
	}

	// Input-required approvals remain manual even for an otherwise automatic
	// Tool. A no-input approval for an automatic Tool is runtime-owned.
	if (row.reviews.some(review => needsActionInput(review.inputSchema))) {
		return true;
	}

	return row.call.automatic !== true && (row.runnable || row.reviews.length > 0);
}

// A manual dispatch boundary is not a second Tool to execute. Conversely,
// a wait offering approval choices must not be stripped as a dispatch boundary.
export function simpleDispatchBoundary(item: WorkflowSessionReviewItem): boolean {
	if (
		item.owner !== Owner.Response ||
		item.requestKind !== SessionWaitKind.ManualToolExecution ||
		item.baseWait.status !== SessionWaitStatus.Pending ||
		needsActionInput(item.inputSchema)
	) {
		return false;
	}
	const choices = [...(item.baseWait.allowedResolutions ?? []), ...workflowReviewAllowedResolutions(item)];
	return !choices.some(
		choice =>
			choice === String(SessionWaitResolution.ApproveOnce) ||
			choice === String(SessionWaitResolution.ApproveAlways) ||
			choice === String(SessionWaitResolution.DenyOnce) ||
			choice === String(SessionWaitResolution.DenyAlways)
	);
}

function prerequisite(item: WorkflowSessionReviewItem): WorkflowSessionReviewAction | undefined {
	if (needsActionInput(item.inputSchema)) {
		return undefined;
	}
	const choices = workflowReviewAllowedResolutions(item);
	const linkedTool = (item.toolCallIDs?.length ?? 0) > 0 && item.toolTarget !== undefined;
	if (item.owner === Owner.Response) {
		if (
			(linkedTool || item.requestKind === SessionWaitKind.Approval) &&
			choices.includes(SessionWaitResolution.ApproveOnce)
		) {
			return { owner: Owner.Response, item, resolution: SessionWaitResolution.ApproveOnce };
		}
	} else {
		if (
			(linkedTool || item.requestKind === WorkflowWaitKind.Approval) &&
			choices.includes(WorkflowWaitResolution.ApproveOnce)
		) {
			return { owner: Owner.Workflow, item, resolution: WorkflowWaitResolution.ApproveOnce };
		}
		if (item.requestKind === WorkflowWaitKind.Manual && choices.includes(WorkflowWaitResolution.Execute)) {
			return { owner: Owner.Workflow, item, resolution: WorkflowWaitResolution.Execute };
		}
	}
	return undefined;
}

function executionOf(item: WorkflowSessionReviewItem) {
	return item.owner === Owner.Workflow ? item.executionID : item.target.executionID;
}

function stepOf(item: WorkflowSessionReviewItem) {
	return item.owner === Owner.Workflow ? item.workflowWait.workItemID : item.target.workItemID;
}

export function pendingComposer(view: SessionRuntimeView, focus?: ComposerScopeTarget) {
	const executionID = focus
		? focus.sessionID === view.sessionID
			? focus.executionID
			: undefined
		: foregroundOwner(view);
	const execution = view.executions.find(e => e.executionID === executionID);
	const inScope = (id: string, work: string) => id === executionID && (!focus?.workItemID || focus.workItemID === work);
	const active = Boolean(
		executionID &&
		(!execution || (runtimeExecutionIsActive(execution) && execution.state !== WorkflowExecutionState.Cancelling))
	);
	const responses = active
		? view.responses.filter(
				r =>
					inScope(r.executionID, r.workItemID) && runtimeResponseIsActive(r) && r.state !== SessionTurnState.Cancelling
			)
		: [];
	const states = new Map(responses.map(r => [r.workItemID, getRuntimeResponseComposerState(view, r)] as const));
	const visibleResponses = responses.filter(r => !states.get(r.workItemID)?.generating);
	const generating = responses.length > 0 && visibleResponses.length === 0;
	const stable = active && !generating;
	const rows: PendingRow[] = [];
	const outputs: UIToolOutput[] = [];
	const missing: string[] = [];

	let replyGaps = 0;
	const unpublished = new Set<string>();
	for (const r of responses.filter(rF => states.get(rF.workItemID)?.generating)) {
		for (const c of r.toolCalls ?? []) {
			if (!isProviderCall(c) && !c.consumedByOperationID) {
				unpublished.add(workflowToolApprovalKey(runtimeResponseTarget(view.sessionID, r), c.id));
			}
		}
	}

	const attached = new Set<string>();
	const allReviews = stable
		? collectWorkflowSessionReviewItems(view).filter(item => {
				if (!inScope(executionOf(item), stepOf(item)) || states.get(stepOf(item))?.generating) {
					return false;
				}
				const target = item.toolTarget ?? (item.owner === Owner.Response ? item.target : undefined);
				if (!target) {
					return true;
				}
				const r = visibleResponses.find(candidate => candidate.workItemID === target.workItemID);
				if (!r) {
					return false;
				}
				// Including the wait in the general Review menu must not bypass
				// the same provider/consumption check used by the individual chip.
				return (item.toolCallIDs ?? []).every(id =>
					r.toolCalls?.some(c => c.id === id && !isProviderCall(c) && !c.consumedByOperationID)
				);
			})
		: [];
	const reviews = allReviews.filter(item => workflowReviewAllowedResolutions(item).length > 0);
	const follow = new Map<string, { target: WorkflowResponseTarget; ids: string[]; inputRevision: number }>();
	const replies = visibleResponses.filter(r => states.get(r.workItemID)?.canComposeContinuationInput);
	const isReplyReview = (w: WorkflowSessionReviewItem) => {
		if (w.owner === Owner.Response) {
			return w.requestKind === SessionWaitKind.ContinuationReview;
		}
		const route = states.get(stepOf(w))?.replyAction;
		if (route?.kind === 'workflowWait' && route.waitID === w.waitID) {
			return true;
		}
		const r = visibleResponses.find(candidate => candidate.workItemID === stepOf(w));
		return (
			view.waitRelations?.some(
				link =>
					link.executionID === w.executionID &&
					link.workItemID === stepOf(w) &&
					link.workflowWaitID === w.waitID &&
					r?.waits?.some(wait => wait.id === link.baseWaitID && wait.kind === SessionWaitKind.ContinuationReview)
			) === true
		);
	};

	for (const r of visibleResponses) {
		const target = runtimeResponseTarget(view.sessionID, r);
		const activity = projectRuntimeResponseToolActivity(view, r);
		outputs.push(...activity.outputs);
		const state = states.get(r.workItemID);
		const unconsumed = (r.toolCalls ?? []).filter(c => !isProviderCall(c) && !c.consumedByOperationID);
		const selected = new Set(unconsumed.filter(c => c.selectedResultID).map(c => c.id));
		if (state?.canContinueWithoutDraft || unconsumed.length > 0) {
			follow.set(responseKey(target), {
				target,
				ids: unconsumed.map(c => c.id),
				inputRevision: r.continuation.revision,
			});
		}

		for (const call of activity.calls) {
			const key = workflowToolApprovalKey(target, call.id);
			const linked = allReviews.filter(
				w => w.toolTarget && responseKey(w.toolTarget) === responseKey(target) && w.toolCallIDs?.includes(call.id)
			);
			const waits = linked.filter(w => !isReplyReview(w));
			const s = call.sessionState;
			const a = call.sessionActions;
			const terminal = s === Call.Resolved || s === Call.Observed || s === Call.Cancelled;
			const recovery = s === Call.Failed || s === Call.Uncertain || s === Call.Blocked;
			const retry = recovery && a?.canRetry === true;
			const skip = !terminal && a?.canSkip === true;
			const useError = recovery && a?.canUseError === true;

			// A selected terminal result is input for the reply. Generic
			// recovery descriptors do not turn it back into pending Tool work.
			if (terminal) {
				continue;
			}
			const busy =
				s === Call.Running || s === Call.ExecutionQueued || s === Call.Evaluating || s === Call.EvaluationQueued;
			const failed = recovery;

			const resultOnly = selected.has(call.id) && !busy && (!failed || state?.canContinueWithoutDraft);
			const dependencies = waits.filter(w => !simpleDispatchBoundary(w));
			const waitsForToolChoice = dependencies.length > 0;
			if (resultOnly && !waitsForToolChoice && !a?.canExecute && !retry && !skip && !useError) {
				continue;
			}
			for (const w of waits) {
				attached.add(w.key);
			}
			const beforeRun = dependencies.flatMap(w => prerequisite(w) ?? []);
			const danglingWait = Boolean(call.waitID && linked.length === 0);
			const runnable =
				!busy &&
				!failed &&
				!danglingWait &&
				dependencies.length === beforeRun.length &&
				(beforeRun.length > 0 || a?.canExecute === true);
			const review = dependencies.filter(w => reviews.includes(w));
			const preparing = !busy && !runnable && review.length === 0 && !retry && !skip && !useError;
			rows.push({
				key,
				target,
				label: call.displayName || 'Tool',
				call,
				reviews: review,
				beforeRun,
				runnable,
				individual: runnable && beforeRun.every(w => (w.item.toolCallIDs?.length ?? 0) <= 1),
				retry,
				skip,
				useError,
				busy,
				preparing,
			});
			if (preparing) {
				missing.push(JSON.stringify([key, s, call.waitID, waits.map(w => w.waitID).toSorted()]));
			}
		}

		if (
			!state?.canContinueWithoutDraft &&
			(state?.hasStagedContinuation || state?.hasSelectedResults) &&
			!rows.some(row => responseKey(row.target) === responseKey(target)) &&
			!reviews.some(w => stepOf(w) === r.workItemID && !isReplyReview(w) && !simpleDispatchBoundary(w))
		) {
			replyGaps++;
			missing.push(JSON.stringify(['follow', responseKey(target), state.inputKey]));
		}
	}

	// Completion can precede the response upsert, including the very first
	// upsert. These IDs can cause a read, never an approval or execution.
	for (const hint of view.completedCallHints ?? []) {
		if (!inScope(hint.executionID, hint.workItemID)) {
			continue;
		}
		const response = view.responses.find(r => r.executionID === hint.executionID && r.workItemID === hint.workItemID);
		if (response && !runtimeResponseIsActive(response)) {
			continue;
		}
		for (const id of hint.ids) {
			if (!response?.toolCalls?.some(c => c.id === id) || states.get(hint.workItemID)?.generating) {
				unpublished.add(uiSessionToolCallKey(view.sessionID, hint.executionID, hint.workItemID, id));
				missing.push(JSON.stringify(['announced', hint.executionID, hint.workItemID, id]));
			}
		}
	}

	if (stable && execution) {
		const actions = scopedRuntimeActions(view, execution.executionID);
		for (const item of execution.workItems) {
			if (states.get(item.id)?.generating) {
				continue;
			}
			if (!inScope(execution.executionID, item.id) || item.state === Step.Completed || item.state === Step.Cancelled) {
				continue;
			}
			const target = { sessionID: view.sessionID, executionID: execution.executionID, workItemID: item.id };
			const key = stepKey(target);
			const waits = allReviews.filter(
				w => w.owner === Owner.Workflow && !w.toolTarget && stepOf(w) === item.id && !isReplyReview(w)
			);
			const execute = actions.find(a => a.kind === Action.ExecuteWorkItem && a.workItemID === item.id);
			const retry = actions.some(
				a =>
					a.kind === Action.RetryWorkItem && a.workItemID === item.id && a.available && !needsActionInput(a.inputSchema)
			);
			// A BaseTurn already representing this reply is not another
			// manual step just because it has an *unavailable* execute button.
			// Keep real workflow waits and independently offered step actions.
			if (
				item.type === WorkflowWorkItemType.BaseTurn &&
				states.has(item.id) &&
				waits.length === 0 &&
				!execute?.available &&
				!retry
			) {
				continue;
			}
			const possibleManual =
				item.type === WorkflowWorkItemType.Tool &&
				[item.state].some(s => s === Step.Ready || s === Step.Blocked || s === Step.Uncertain);
			if (waits.length === 0 && !execute && !retry && !possibleManual) {
				continue;
			}
			if (waits.length === 0 && !retry && (item.state === Step.Binding || item.state === Step.Dispatched)) {
				continue;
			}
			for (const wait of waits) {
				attached.add(wait.key);
			}

			// An execution wait on a BaseTurn may mirror a Tool wait. Do not
			// approve it as an independent workflow step without a relation.
			const possibleMirror =
				item.type === WorkflowWorkItemType.BaseTurn &&
				waits.length > 0 &&
				rows.some(row => row.call && row.target.workItemID === item.id);
			const beforeRun = waits.flatMap(w => prerequisite(w) ?? []);
			const runnable =
				!possibleMirror &&
				item.state !== Step.Uncertain &&
				item.state !== Step.Failed &&
				item.state !== Step.Blocked &&
				beforeRun.length === waits.length &&
				(beforeRun.length > 0 || execute?.available === true) &&
				!needsActionInput(execute?.inputSchema);
			const review = waits.filter(w => reviews.includes(w));
			const preparing = !runnable && !retry && (review.length === 0 || possibleMirror);
			rows.push({
				key,
				target,
				label: item.displayName || 'Workflow step',
				reviews: review,
				beforeRun,
				runnable,
				individual: runnable,
				retry,
				skip: false,
				useError: false,
				preparing,
				busy: false,
			});
			if (preparing) {
				missing.push(JSON.stringify([key, item.state, waits.map(w => w.waitID).toSorted()]));
			}
		}
	}

	const otherRequests = allReviews.filter(w => {
		if (attached.has(w.key) || isReplyReview(w)) {
			return false;
		}
		// A response-wide manual dispatch wait need not have a call ID.
		// Membership/permission still comes from the individual calls.
		if (
			simpleDispatchBoundary(w) &&
			visibleResponses.some(
				r => r.workItemID === stepOf(w) && r.toolCalls?.some(c => !isProviderCall(c) && !c.consumedByOperationID)
			)
		) {
			return false;
		}
		return true;
	});
	for (const w of otherRequests) {
		if (!reviews.includes(w)) {
			missing.push(JSON.stringify(['wait', w.key]));
		}
	}
	const waiting = rows.filter(row => !row.runnable).length + otherRequests.length + unpublished.size;
	const waitingForReplyOnly =
		replyGaps > 0 && missing.length === replyGaps && rows.length === 0 && otherRequests.length === 0;
	const missingKey = missing.length > 0 ? JSON.stringify(missing.toSorted()) : '';
	const requiresUserAttention =
		stable &&
		(rows.some(r => {
			return rowRequiresUserAttention(r);
		}) ||
			otherRequests.some(request => reviews.includes(request)) ||
			replies.length > 0);
	const attention = stable && (rows.some(row => !row.preparing) || reviews.length > 0 || replies.length > 0);
	const episode = JSON.stringify([view.sessionID, executionID, focus?.workItemID]);
	return {
		sessionID: view.sessionID,
		executionID,
		responses,
		replies,
		rows,
		outputs,
		reviews,
		follow,
		waiting,
		replyGaps,
		unassignedWaits: otherRequests.map(w => w.key),
		unpublishedCount: unpublished.size,
		missingKey,
		attention,
		requiresUserAttention,
		episode,
		generating,
		visibleResponses,
		waitingForReplyOnly,
		focus,
	};
}

export type PendingComposer = ReturnType<typeof pendingComposer>;

export function manualPlan(scope: PendingComposer, key?: string, submit = false) {
	if (scope.generating || (!key && (scope.waiting > 0 || (submit && scope.replyGaps > 0)))) {
		return undefined;
	}
	const rows = key ? scope.rows.filter(r => r.key === key && r.individual) : scope.rows;
	if (rows.length === 0 || rows.some(r => !r.runnable)) {
		return undefined;
	}
	const waits = new Map<string, WorkflowSessionReviewAction>();
	const batches = new Map<string, { target: WorkflowResponseTarget; callIDs: string[] }>();
	const steps = new Map<string, WorkflowResponseTarget>();
	for (const row of rows) {
		for (const approval of row.beforeRun) {
			waits.set(approval.item.key, approval);
		}
		if (row.call) {
			const k = responseKey(row.target);
			const batch = batches.get(k) ?? { target: row.target, callIDs: [] };
			batch.callIDs.push(row.call.id);
			batches.set(k, batch);
		} else {
			steps.set(row.key, row.target);
		}
	}
	const follow = submit
		? [...scope.follow.values()].filter(
				f =>
					batches.has(responseKey(f.target)) ||
					scope.replies.some(r => r.executionID === f.target.executionID && r.workItemID === f.target.workItemID)
			)
		: [];
	return {
		focus: scope.focus,
		executionID: scope.executionID,
		key,
		signature: JSON.stringify([
			rows.map(r => r.key).toSorted(),
			[...waits.values()].map(w => JSON.stringify([w.item.key, w.resolution])).toSorted(),
			follow.map(f => JSON.stringify([responseKey(f.target), f.ids.toSorted(), f.inputRevision])).toSorted(),
		]),
		waits: [...waits.values()],
		batches: [...batches.values()],
		steps: [...steps.values()],
		follow,
	};
}

export type ManualActionPlan = NonNullable<ReturnType<typeof manualPlan>>;

export function responseFor(
	view: SessionRuntimeView,
	target: WorkflowResponseTarget
): WorkflowResponsePresentation | undefined {
	return view.sessionID === target.sessionID
		? view.responses.find(r => r.executionID === target.executionID && r.workItemID === target.workItemID)
		: undefined;
}
