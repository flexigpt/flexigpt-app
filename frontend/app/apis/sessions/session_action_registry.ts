import type { JSONObject, JSONSchema } from '@/appsdk/jsonschema/json';
import type { SessionID } from '@/appsdk/sessions/base_core';
import type { AppRuntimeAction, AppRuntimeActionRef, AppWaitDecision } from '@/appsdk/sessions/session_action';
import type { WorkflowActionDescriptor } from '@/appsdk/sessions/workflow';
import {
	AppRuntimeActionKind,
	AppRuntimeActionScope,
	AppWaitDecision as WaitDecision,
} from '@/appsdk/sessions/session_action';
import { WorkflowActionKind, WorkflowActionOwner, WorkflowWaitResolution } from '@/appsdk/sessions/workflow';

export interface CapturedSessionAction {
	readonly sessionID: SessionID;
	readonly descriptor: WorkflowActionDescriptor;
	readonly action: AppRuntimeAction;
}

function hashActionIdentity(value: string): string {
	let hash = 0x811c9dc5;
	for (let index = 0; index < value.length; index += 1) {
		hash ^= value.charCodeAt(index);
		hash = Math.imul(hash, 0x01000193);
	}
	return (hash >>> 0).toString(16).padStart(8, '0');
}

function toJSONSchema(value: unknown): JSONSchema | undefined {
	if (typeof value === 'boolean') {
		return value;
	}
	if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
		return value as JSONObject;
	}

	return undefined;
}

function mapActionKind(kind: WorkflowActionKind): AppRuntimeActionKind {
	switch (kind) {
		case WorkflowActionKind.PauseExecution:
		case WorkflowActionKind.PauseTurn:
			return AppRuntimeActionKind.Pause;
		case WorkflowActionKind.ResumeExecution:
		case WorkflowActionKind.ResumeTurn:
			return AppRuntimeActionKind.Resume;
		case WorkflowActionKind.CancelExecution:
		case WorkflowActionKind.CancelTurn:
			return AppRuntimeActionKind.Cancel;
		case WorkflowActionKind.ExecuteWorkItem:
		case WorkflowActionKind.ExecuteToolCall:
			return AppRuntimeActionKind.Execute;
		case WorkflowActionKind.RetryWorkItem:
		case WorkflowActionKind.RetryToolCall:
			return AppRuntimeActionKind.Retry;
		case WorkflowActionKind.SkipToolCall:
			return AppRuntimeActionKind.Skip;
		case WorkflowActionKind.CompleteToolAsError:
			return AppRuntimeActionKind.UseError;
		case WorkflowActionKind.ContinueTurn:
			return AppRuntimeActionKind.Continue;
		case WorkflowActionKind.ResolveWait:
			return AppRuntimeActionKind.Respond;
	}
}

function mapActionScope(owner: WorkflowActionOwner): AppRuntimeActionScope {
	switch (owner) {
		case WorkflowActionOwner.Execution:
			return AppRuntimeActionScope.Execution;
		case WorkflowActionOwner.WorkItem:
			return AppRuntimeActionScope.WorkflowStep;
		case WorkflowActionOwner.Turn:
			return AppRuntimeActionScope.Response;
		case WorkflowActionOwner.ToolCall:
			return AppRuntimeActionScope.ToolCall;
		case WorkflowActionOwner.Wait:
			return AppRuntimeActionScope.Request;
	}
}

function mapDecision(resolution: WorkflowWaitResolution): AppWaitDecision {
	switch (resolution) {
		case WorkflowWaitResolution.ApproveOnce:
			return WaitDecision.ApproveOnce;
		case WorkflowWaitResolution.ApproveAlways:
			return WaitDecision.ApproveAlways;
		case WorkflowWaitResolution.DenyOnce:
			return WaitDecision.DenyOnce;
		case WorkflowWaitResolution.DenyAlways:
			return WaitDecision.DenyAlways;
		case WorkflowWaitResolution.Continue:
			return WaitDecision.Continue;
		case WorkflowWaitResolution.Cancel:
			return WaitDecision.Cancel;
		case WorkflowWaitResolution.Execute:
			return WaitDecision.Execute;
		case WorkflowWaitResolution.Respond:
			return WaitDecision.Respond;
		case WorkflowWaitResolution.Signal:
			return WaitDecision.Signal;
	}
}

function actionLabel(kind: WorkflowActionKind): string {
	switch (kind) {
		case WorkflowActionKind.PauseExecution:
		case WorkflowActionKind.PauseTurn:
			return 'Pause';
		case WorkflowActionKind.ResumeExecution:
		case WorkflowActionKind.ResumeTurn:
			return 'Resume';
		case WorkflowActionKind.CancelExecution:
		case WorkflowActionKind.CancelTurn:
			return 'Cancel';
		case WorkflowActionKind.ExecuteWorkItem:
		case WorkflowActionKind.ExecuteToolCall:
			return 'Execute';
		case WorkflowActionKind.RetryWorkItem:
		case WorkflowActionKind.RetryToolCall:
			return 'Retry';
		case WorkflowActionKind.SkipToolCall:
			return 'Skip';
		case WorkflowActionKind.CompleteToolAsError:
			return 'Use error';
		case WorkflowActionKind.ContinueTurn:
			return 'Continue';
		case WorkflowActionKind.ResolveWait:
			return 'Respond';
	}
}

export class SessionActionRegistry {
	private readonly actions = new Map<string, CapturedSessionAction>();

	constructor(private readonly runtimeID: string) {}

	register(sessionID: SessionID, descriptor: WorkflowActionDescriptor): AppRuntimeAction {
		const id = `${sessionID}:${hashActionIdentity(JSON.stringify([sessionID, descriptor]))}`;
		const action: AppRuntimeAction = {
			reference: { runtimeID: this.runtimeID, id },
			kind: mapActionKind(descriptor.kind),
			scope: mapActionScope(descriptor.owner),
			label: actionLabel(descriptor.kind),
			available: descriptor.available,
			disabledReason: descriptor.disabledReason,
			consequence: descriptor.consequence,
			inputSchema: toJSONSchema(descriptor.inputSchema),
			decisions: descriptor.allowedResolutions?.map(mapDecision),
			supportsResponseContinuation: descriptor.kind === WorkflowActionKind.ExecuteToolCall,
		};

		this.actions.set(id, { sessionID, descriptor, action });
		return action;
	}

	get(reference: AppRuntimeActionRef): CapturedSessionAction | undefined {
		if (reference.runtimeID !== this.runtimeID) {
			return undefined;
		}

		return this.actions.get(reference.id);
	}

	dispose(): void {
		this.actions.clear();
	}
}
