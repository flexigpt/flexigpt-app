import type { CommandRecoveryService } from '@/apis/sessions/command_recovery';
import type { CapturedSessionAction, SessionActionRegistry } from '@/apis/sessions/session_action_registry';

import type { AppCommandProblem, AppCommandRecord } from '@/appsdk/commands/command';
import type {
	CompleteCallAsErrorCommand,
	ContinueTurnCommand,
	PauseTurnCommand,
	ResumeTurnCommand,
	RetryCallCommand,
	SkipCallCommand,
} from '@/appsdk/sessions/base';
import type { CommandID, SessionCommandMeta } from '@/appsdk/sessions/base_core';
import type { AppRuntimeAction, AppRuntimeActionRequest } from '@/appsdk/sessions/session_action';
import type { ISessionActionAppAPI } from '@/appsdk/sessions/session_action_app_interface';
import type { IWorkflowSessionAppAPI } from '@/appsdk/sessions/session_app_interface';
import type {
	WorkflowActionDescriptor,
	WorkflowCommandMeta,
	WorkflowSessionCommandReceipt,
} from '@/appsdk/sessions/workflow';
import { AppCommandOperation } from '@/appsdk/commands/command';
import { SessionWaitResolution } from '@/appsdk/sessions/base_tool';
import { AppRuntimeActionKind, AppWaitDecision } from '@/appsdk/sessions/session_action';
import { WorkflowActionKind, WorkflowWaitResolution } from '@/appsdk/sessions/workflow';

type DispatchResult =
	| {
			readonly ok: true;
			readonly operation: AppCommandOperation;
			readonly dispatch: () => Promise<WorkflowSessionCommandReceipt>;
	  }
	| {
			readonly ok: false;
			readonly operation?: AppCommandOperation;
			readonly problem: AppCommandProblem;
	  };

function commandProblem(code: string, message: string): AppCommandProblem {
	return { code, message };
}

function turnMeta(descriptor: WorkflowActionDescriptor, commandID: CommandID): SessionCommandMeta {
	return {
		id: commandID,
		expectedSessionRevision: descriptor.expectedBaseRevision,
		expectedTurnRevision: descriptor.expectedTurnRevision,
	};
}

function workflowMeta(descriptor: WorkflowActionDescriptor, commandID: CommandID): WorkflowCommandMeta {
	return {
		id: commandID,
		expectedWorkflowRevision: descriptor.expectedWorkflowRevision,
		expectedExecutionRevision: descriptor.expectedExecutionRevision,
	};
}

function operationForDescriptor(descriptor: WorkflowActionDescriptor): AppCommandOperation {
	switch (descriptor.kind) {
		case WorkflowActionKind.PauseTurn:
			return AppCommandOperation.PauseTurn;
		case WorkflowActionKind.ResumeTurn:
			return AppCommandOperation.ResumeTurn;
		case WorkflowActionKind.CancelTurn:
			return AppCommandOperation.CancelTurn;
		case WorkflowActionKind.ContinueTurn:
			return AppCommandOperation.ContinueTurn;
		case WorkflowActionKind.ExecuteToolCall:
			return AppCommandOperation.ExecuteCalls;
		case WorkflowActionKind.RetryToolCall:
			return AppCommandOperation.RetryCall;
		case WorkflowActionKind.SkipToolCall:
			return AppCommandOperation.SkipCall;
		case WorkflowActionKind.CompleteToolAsError:
			return AppCommandOperation.CompleteCallAsError;
		case WorkflowActionKind.PauseExecution:
			return AppCommandOperation.PauseExecution;
		case WorkflowActionKind.ResumeExecution:
			return AppCommandOperation.ResumeExecution;
		case WorkflowActionKind.CancelExecution:
			return AppCommandOperation.CancelExecution;
		case WorkflowActionKind.ExecuteWorkItem:
			return AppCommandOperation.ExecuteWorkItems;
		case WorkflowActionKind.RetryWorkItem:
			return AppCommandOperation.RetryWorkItem;
		case WorkflowActionKind.ResolveWait:
			return descriptor.executionID && descriptor.workItemID
				? AppCommandOperation.ResolveWorkflowWait
				: AppCommandOperation.ResolveTurnWait;
	}
}

function validateRequest(action: AppRuntimeAction, request: AppRuntimeActionRequest): AppCommandProblem | undefined {
	if (request.decision !== undefined) {
		if (action.kind !== AppRuntimeActionKind.Respond) {
			return commandProblem('irrelevant-parameter', 'decision is valid only for Respond actions.');
		}
		if (!action.decisions?.includes(request.decision)) {
			return commandProblem('invalid-decision', 'The captured action does not allow this decision.');
		}
	}
	if (request.input !== undefined && action.kind !== AppRuntimeActionKind.Respond) {
		return commandProblem('irrelevant-parameter', 'input is valid only for Respond actions.');
	}
	if (request.errorText !== undefined && action.kind !== AppRuntimeActionKind.UseError) {
		return commandProblem('irrelevant-parameter', 'errorText is valid only for UseError actions.');
	}
	if (request.reason !== undefined && action.kind !== AppRuntimeActionKind.Cancel) {
		return commandProblem('irrelevant-parameter', 'reason is valid only for Cancel actions.');
	}
	if (request.continueResponse !== undefined) {
		if (action.kind !== AppRuntimeActionKind.Execute) {
			return commandProblem('irrelevant-parameter', 'continueResponse is valid only for Execute actions.');
		}
		if (request.continueResponse && !action.supportsResponseContinuation) {
			return commandProblem('unsupported-continuation', 'This action does not support response continuation.');
		}
	}
	if (action.kind === AppRuntimeActionKind.Respond && request.decision === undefined) {
		return commandProblem('missing-decision', 'Respond actions require a decision.');
	}
	if (action.kind === AppRuntimeActionKind.UseError && (request.errorText === undefined || !request.errorText.trim())) {
		return commandProblem('missing-error-text', 'UseError actions require a non-empty errorText.');
	}

	return undefined;
}

function toSessionWaitResolution(decision: AppWaitDecision): SessionWaitResolution | undefined {
	switch (decision) {
		case AppWaitDecision.ApproveOnce:
			return SessionWaitResolution.ApproveOnce;
		case AppWaitDecision.ApproveAlways:
			return SessionWaitResolution.ApproveAlways;
		case AppWaitDecision.DenyOnce:
			return SessionWaitResolution.DenyOnce;
		case AppWaitDecision.DenyAlways:
			return SessionWaitResolution.DenyAlways;
		case AppWaitDecision.Continue:
			return SessionWaitResolution.Continue;
		case AppWaitDecision.Cancel:
			return SessionWaitResolution.Cancel;
		default:
			return undefined;
	}
}

function toWorkflowWaitResolution(decision: AppWaitDecision): WorkflowWaitResolution | undefined {
	switch (decision) {
		case AppWaitDecision.ApproveOnce:
			return WorkflowWaitResolution.ApproveOnce;
		case AppWaitDecision.ApproveAlways:
			return WorkflowWaitResolution.ApproveAlways;
		case AppWaitDecision.DenyOnce:
			return WorkflowWaitResolution.DenyOnce;
		case AppWaitDecision.DenyAlways:
			return WorkflowWaitResolution.DenyAlways;
		case AppWaitDecision.Continue:
			return WorkflowWaitResolution.Continue;
		case AppWaitDecision.Cancel:
			return WorkflowWaitResolution.Cancel;
		case AppWaitDecision.Execute:
			return WorkflowWaitResolution.Execute;
		case AppWaitDecision.Respond:
			return WorkflowWaitResolution.Respond;
		case AppWaitDecision.Signal:
			return WorkflowWaitResolution.Signal;
	}
}

function missingTarget(operation: AppCommandOperation, message: string): DispatchResult {
	return {
		ok: false,
		operation,
		problem: commandProblem('missing-action-target', message),
	};
}

export class SessionActionAPI implements ISessionActionAppAPI {
	constructor(
		private readonly session: IWorkflowSessionAppAPI,
		private readonly registry: SessionActionRegistry,
		private readonly recovery: CommandRecoveryService
	) {}

	perform(request: AppRuntimeActionRequest, options: { readonly commandID: CommandID }): Promise<AppCommandRecord> {
		const captured = this.registry.get(request.action);
		if (!captured) {
			return Promise.resolve(
				this.recovery.recordFailure({
					commandID: options.commandID,
					problem: commandProblem(
						'unknown-action',
						'The action is not available in this runtime. Read a current view and try again.'
					),
				})
			);
		}

		const validation = validateRequest(captured.action, request);
		const operation = operationForDescriptor(captured.descriptor);
		if (validation) {
			return Promise.resolve(
				this.recovery.recordFailure({
					commandID: options.commandID,
					operation,
					sessionID: captured.sessionID,
					problem: validation,
				})
			);
		}

		const built = this.buildDispatch(captured, request, options.commandID);
		if (!built.ok) {
			return Promise.resolve(
				this.recovery.recordFailure({
					commandID: options.commandID,
					operation: built.operation ?? operation,
					sessionID: captured.sessionID,
					problem: built.problem,
				})
			);
		}

		return this.recovery.executeCommand({
			commandID: options.commandID,
			operation: built.operation,
			sessionID: captured.sessionID,
			dispatch: built.dispatch,
		});
	}

	private buildDispatch(
		captured: CapturedSessionAction,
		request: AppRuntimeActionRequest,
		commandID: CommandID
	): DispatchResult {
		const descriptor = captured.descriptor;
		const sessionID = captured.sessionID;
		const operation = operationForDescriptor(descriptor);

		switch (descriptor.kind) {
			case WorkflowActionKind.PauseTurn: {
				if (!descriptor.turnID) {
					return missingTarget(operation, 'PauseTurn requires turnID.');
				}
				const command: PauseTurnCommand = {
					meta: turnMeta(descriptor, commandID),
					sessionID,
					turnID: descriptor.turnID,
				};
				return { ok: true, operation, dispatch: () => this.session.pauseTurn(command) };
			}
			case WorkflowActionKind.ResumeTurn: {
				if (!descriptor.turnID) {
					return missingTarget(operation, 'ResumeTurn requires turnID.');
				}
				const command: ResumeTurnCommand = {
					meta: turnMeta(descriptor, commandID),
					sessionID,
					turnID: descriptor.turnID,
				};
				return { ok: true, operation, dispatch: () => this.session.resumeTurn(command) };
			}
			case WorkflowActionKind.CancelTurn: {
				if (!descriptor.turnID) {
					return missingTarget(operation, 'CancelTurn requires turnID.');
				}
				return {
					ok: true,
					operation,
					dispatch: () =>
						this.session.cancelTurn({
							meta: turnMeta(descriptor, commandID),
							sessionID,
							turnID: descriptor.turnID ?? '',
							reason: request.reason,
						}),
				};
			}
			case WorkflowActionKind.ContinueTurn: {
				if (!descriptor.turnID) {
					return missingTarget(operation, 'ContinueTurn requires turnID.');
				}
				const command: ContinueTurnCommand = {
					meta: turnMeta(descriptor, commandID),
					sessionID,
					turnID: descriptor.turnID,
				};
				return { ok: true, operation, dispatch: () => this.session.continueTurn(command) };
			}
			case WorkflowActionKind.ExecuteToolCall: {
				if (!descriptor.turnID || !descriptor.toolCallID) {
					return missingTarget(operation, 'ExecuteToolCall requires turnID and toolCallID.');
				}
				return {
					ok: true,
					operation,
					dispatch: () =>
						this.session.executeCalls({
							meta: turnMeta(descriptor, commandID),
							sessionID,
							turnID: descriptor.turnID ?? '',
							callIDs: descriptor.toolCallID ? [descriptor.toolCallID] : [],
							continue: request.continueResponse ?? false,
						}),
				};
			}
			case WorkflowActionKind.RetryToolCall: {
				if (!descriptor.turnID || !descriptor.toolCallID) {
					return missingTarget(operation, 'RetryToolCall requires turnID and toolCallID.');
				}
				const command: RetryCallCommand = {
					meta: turnMeta(descriptor, commandID),
					sessionID,
					turnID: descriptor.turnID,
					callID: descriptor.toolCallID,
				};
				return { ok: true, operation, dispatch: () => this.session.retryCall(command) };
			}
			case WorkflowActionKind.SkipToolCall: {
				if (!descriptor.turnID || !descriptor.toolCallID) {
					return missingTarget(operation, 'SkipToolCall requires turnID and toolCallID.');
				}
				const command: SkipCallCommand = {
					meta: turnMeta(descriptor, commandID),
					sessionID,
					turnID: descriptor.turnID,
					callID: descriptor.toolCallID,
				};
				return { ok: true, operation, dispatch: () => this.session.skipCall(command) };
			}
			case WorkflowActionKind.CompleteToolAsError: {
				if (!descriptor.turnID || !descriptor.toolCallID || !request.errorText) {
					return missingTarget(operation, 'CompleteToolAsError requires turnID, toolCallID, and errorText.');
				}
				const command: CompleteCallAsErrorCommand = {
					meta: turnMeta(descriptor, commandID),
					sessionID,
					turnID: descriptor.turnID,
					callID: descriptor.toolCallID,
					error: request.errorText,
				};
				return { ok: true, operation, dispatch: () => this.session.completeCallAsError(command) };
			}
			case WorkflowActionKind.PauseExecution: {
				if (!descriptor.executionID) {
					return missingTarget(operation, 'PauseExecution requires executionID.');
				}
				return {
					ok: true,
					operation,
					dispatch: () =>
						this.session.pauseExecution({
							meta: workflowMeta(descriptor, commandID),
							sessionID,
							executionID: descriptor.executionID ?? '',
						}),
				};
			}
			case WorkflowActionKind.ResumeExecution: {
				if (!descriptor.executionID) {
					return missingTarget(operation, 'ResumeExecution requires executionID.');
				}
				return {
					ok: true,
					operation,
					dispatch: () =>
						this.session.resumeExecution({
							meta: workflowMeta(descriptor, commandID),
							sessionID,
							executionID: descriptor.executionID ?? '',
						}),
				};
			}
			case WorkflowActionKind.CancelExecution: {
				if (!descriptor.executionID) {
					return missingTarget(operation, 'CancelExecution requires executionID.');
				}
				return {
					ok: true,
					operation,
					dispatch: () =>
						this.session.cancelExecution({
							meta: workflowMeta(descriptor, commandID),
							sessionID,
							executionID: descriptor.executionID ?? '',
							reason: request.reason,
						}),
				};
			}
			case WorkflowActionKind.ExecuteWorkItem: {
				if (!descriptor.executionID || !descriptor.workItemID) {
					return missingTarget(operation, 'ExecuteWorkItem requires executionID and workItemID.');
				}
				return {
					ok: true,
					operation,
					dispatch: () =>
						this.session.executeWorkItems({
							meta: workflowMeta(descriptor, commandID),
							sessionID,
							executionID: descriptor.executionID ?? '',
							workItemIDs: descriptor.workItemID ? [descriptor.workItemID] : [],
						}),
				};
			}
			case WorkflowActionKind.RetryWorkItem: {
				if (!descriptor.executionID || !descriptor.workItemID) {
					return missingTarget(operation, 'RetryWorkItem requires executionID and workItemID.');
				}
				return {
					ok: true,
					operation,
					dispatch: () =>
						this.session.retryWorkItem({
							meta: workflowMeta(descriptor, commandID),
							sessionID,
							executionID: descriptor.executionID ?? '',
							workItemID: descriptor.workItemID ?? '',
						}),
				};
			}
			case WorkflowActionKind.ResolveWait: {
				if (!descriptor.waitID) {
					return missingTarget(operation, 'ResolveWait requires waitID.');
				}
				if (!request.decision) {
					return {
						ok: false,
						operation,
						problem: commandProblem('missing-decision', 'ResolveWait requires a decision.'),
					};
				}

				if (descriptor.executionID && descriptor.workItemID) {
					const resolution = toWorkflowWaitResolution(request.decision);
					if (!resolution) {
						return {
							ok: false,
							operation,
							problem: commandProblem('invalid-decision', 'This Workflow wait does not allow that decision.'),
						};
					}
					return {
						ok: true,
						operation,
						dispatch: () =>
							this.session.resolveWorkflowWait({
								meta: workflowMeta(descriptor, commandID),
								sessionID,
								executionID: descriptor.executionID ?? '',
								waitID: descriptor.waitID ?? '',
								resolution,
								response: request.input,
							}),
					};
				}

				if (!descriptor.turnID) {
					return missingTarget(operation, 'ResolveWait requires turnID or executionID and workItemID.');
				}
				const resolution = toSessionWaitResolution(request.decision);
				if (!resolution) {
					return {
						ok: false,
						operation,
						problem: commandProblem('invalid-decision', 'This Turn wait does not allow that decision.'),
					};
				}
				return {
					ok: true,
					operation,
					dispatch: () =>
						this.session.resolveTurnWait({
							meta: turnMeta(descriptor, commandID),
							sessionID,
							turnID: descriptor.turnID ?? '',
							waitID: descriptor.waitID ?? '',
							resolution,
							input: request.input,
						}),
				};
			}
		}
	}
}
