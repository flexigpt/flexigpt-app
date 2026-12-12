import type { SessionConfiguration } from '@/spec/session/base';
import type { MessageID, SessionID, ToolResultID } from '@/spec/session/base_core';
import type { UIWorkflowSessionPendingAdmission } from '@/spec/session/ui_workflow';
import type {
	WorkflowApplySessionPreferencesAndSubmitCommand,
	WorkflowSessionCommandReceipt,
	WorkflowSessionCreateCommand,
	WorkflowSubmissionCommand,
} from '@/spec/session/workflow';
import { UIWorkflowSessionAdmissionPhase, UIWorkflowSessionPreferenceScope } from '@/spec/session/ui_workflow';

import { getUUIDv7 } from '@/lib/uuid_utils';

import type { WorkflowSessionManagementAPI } from '@/apis/workflowsession_management';

import type { WorkflowSessionSubmissionIntent } from '@/chats/workflowsession/workflowsession_intent';
import {
	requireAcceptedWorkflowSessionCommand,
	WorkflowSessionCommandError,
	workflowSessionCommandMeta,
} from '@/chats/workflowsession/workflowsession_commands';

export interface WorkflowSessionAdmissionRequest {
	sessionID?: SessionID;
	title: string;
	intent: WorkflowSessionSubmissionIntent;
	draftIdentity: string;
	preferenceScope: UIWorkflowSessionPreferenceScope;
	replaceMessageID?: MessageID;
	carryForwardToolResultIDs?: ToolResultID[];
}

export interface WorkflowSessionAdmissionProgress {
	sessionID?: SessionID;
	sessionConfirmed: boolean;
	pending?: UIWorkflowSessionPendingAdmission;
}

export interface WorkflowSessionAdmissionResult {
	sessionID: SessionID;
	receipt: WorkflowSessionCommandReceipt;
	configuration: SessionConfiguration;
	draftIdentity: string;
}

export type WorkflowSessionAdmissionProgressListener = (progress: WorkflowSessionAdmissionProgress) => void;

interface WorkflowSessionAdmissionAttempt {
	request: WorkflowSessionAdmissionRequest;
	sessionID: SessionID;
	commandID: string;
	phase: UIWorkflowSessionAdmissionPhase;
	sessionConfirmed: boolean;
	responseUnknown: boolean;
	createCommand?: WorkflowSessionCreateCommand;
	createReceipt?: WorkflowSessionCommandReceipt;
	submitCommand?: WorkflowSubmissionCommand;
	preferenceCommand?: WorkflowApplySessionPreferencesAndSubmitCommand;
}

export class WorkflowSessionAdmissionCoordinator {
	private readonly attempts = new Map<string, WorkflowSessionAdmissionAttempt>();
	private readonly running = new Map<string, Promise<WorkflowSessionAdmissionResult>>();
	private readonly api: WorkflowSessionManagementAPI;

	constructor(api: WorkflowSessionManagementAPI) {
		this.api = api;
	}

	hasPending(tabID: string): boolean {
		return this.attempts.has(tabID);
	}

	discard(tabID: string): void {
		this.attempts.delete(tabID);
	}

	pendingProgress(tabID: string): WorkflowSessionAdmissionProgress | undefined {
		const attempt = this.attempts.get(tabID);
		if (!attempt) {
			return undefined;
		}

		return {
			sessionID: attempt.sessionID,
			sessionConfirmed: attempt.sessionConfirmed,
			pending: {
				commandID: attempt.commandID,
				phase: attempt.phase,
				responseUnknown: attempt.responseUnknown,
				preferencesSaved: false,
				message:
					attempt.phase === UIWorkflowSessionAdmissionPhase.RetryRequired
						? 'Retry checks the original command identity and request value.'
						: undefined,
			},
		};
	}

	start(
		tabID: string,
		request: WorkflowSessionAdmissionRequest,
		onProgress: WorkflowSessionAdmissionProgressListener
	): Promise<WorkflowSessionAdmissionResult> {
		if (this.attempts.has(tabID) || this.running.has(tabID)) {
			return Promise.reject(
				new Error('A previous submission needs confirmation. Retry that submission before starting another one.')
			);
		}

		const sessionID = request.sessionID ?? getUUIDv7();
		const attempt: WorkflowSessionAdmissionAttempt = {
			request,
			sessionID,
			commandID: getUUIDv7(),
			phase: UIWorkflowSessionAdmissionPhase.Preparing,
			sessionConfirmed: request.sessionID !== undefined,
			responseUnknown: false,
		};

		if (!request.sessionID && request.preferenceScope === UIWorkflowSessionPreferenceScope.Execution) {
			attempt.createCommand = {
				meta: workflowSessionCommandMeta(),
				sessionID,
				title: request.title,
				...(request.intent.workflowSelection ? { workflow: request.intent.workflowSelection } : {}),
			};
		}

		this.attempts.set(tabID, attempt);
		return this.run(tabID, attempt, onProgress);
	}

	retry(tabID: string, onProgress: WorkflowSessionAdmissionProgressListener): Promise<WorkflowSessionAdmissionResult> {
		const attempt = this.attempts.get(tabID);
		if (!attempt) {
			return Promise.reject(new Error('There is no retained submission to retry.'));
		}

		return this.run(tabID, attempt, onProgress);
	}

	private progress(
		attempt: WorkflowSessionAdmissionAttempt,
		onProgress: WorkflowSessionAdmissionProgressListener,
		phase: UIWorkflowSessionAdmissionPhase,
		message?: string
	): void {
		attempt.phase = phase;
		onProgress({
			sessionID: attempt.sessionID,
			sessionConfirmed: attempt.sessionConfirmed,
			pending: {
				commandID: attempt.commandID,
				phase,
				responseUnknown: attempt.responseUnknown,
				preferencesSaved: false,
				message,
			},
		});
	}

	private async command(
		attempt: WorkflowSessionAdmissionAttempt,
		onProgress: WorkflowSessionAdmissionProgressListener,
		phase: UIWorkflowSessionAdmissionPhase,
		operation: () => Promise<WorkflowSessionCommandReceipt>,
		label: string
	): Promise<WorkflowSessionCommandReceipt> {
		this.progress(attempt, onProgress, phase);

		try {
			const receipt = await operation();
			attempt.responseUnknown = false;
			return requireAcceptedWorkflowSessionCommand(receipt, label);
		} catch (error) {
			attempt.responseUnknown = !(error instanceof WorkflowSessionCommandError);
			throw error;
		}
	}

	private run(
		tabID: string,
		attempt: WorkflowSessionAdmissionAttempt,
		onProgress: WorkflowSessionAdmissionProgressListener
	): Promise<WorkflowSessionAdmissionResult> {
		const existing = this.running.get(tabID);
		if (existing) {
			return existing;
		}

		const promise = this.execute(attempt, onProgress)
			.then(result => {
				if (this.attempts.get(tabID) === attempt) {
					this.attempts.delete(tabID);
					onProgress({
						sessionID: attempt.sessionID,
						sessionConfirmed: true,
					});
				}
				return result;
			})
			.catch((error: unknown) => {
				if (this.attempts.get(tabID) !== attempt) {
					throw error;
				}

				const knownRejection =
					error instanceof WorkflowSessionCommandError && !error.receipt.accepted && !error.receipt.pending;
				const commandWasConstructed = attempt.submitCommand !== undefined || attempt.preferenceCommand !== undefined;

				if (knownRejection || (!attempt.responseUnknown && !commandWasConstructed && !attempt.createReceipt)) {
					this.attempts.delete(tabID);
					onProgress({
						sessionID: attempt.sessionID,
						sessionConfirmed: attempt.sessionConfirmed,
					});
				} else {
					this.progress(
						attempt,
						onProgress,
						UIWorkflowSessionAdmissionPhase.RetryRequired,
						attempt.responseUnknown
							? 'The command response was interrupted. Retry checks the original command.'
							: 'Retry continues the retained submission without rebuilding its input.'
					);
				}

				throw error;
			})
			.finally(() => {
				if (this.running.get(tabID) === promise) {
					this.running.delete(tabID);
				}
			});

		this.running.set(tabID, promise);
		return promise;
	}

	private async execute(
		attempt: WorkflowSessionAdmissionAttempt,
		onProgress: WorkflowSessionAdmissionProgressListener
	): Promise<WorkflowSessionAdmissionResult> {
		const { request } = attempt;
		const { intent } = request;
		let receipt: WorkflowSessionCommandReceipt;

		if (request.preferenceScope === UIWorkflowSessionPreferenceScope.Session) {
			if (!attempt.preferenceCommand) {
				attempt.preferenceCommand = {
					meta: workflowSessionCommandMeta({ id: attempt.commandID }),
					sessionID: attempt.sessionID,
					...(request.sessionID ? {} : { title: request.title }),
					sessionDefaults: intent.configuration,
					submission: {
						input: intent.input,
						...(intent.workflowSelection ? { workflowSelection: intent.workflowSelection } : {}),
						...(intent.limits ? { limits: intent.limits } : {}),
						...(intent.destinationOverrides?.length ? { destinationOverrides: intent.destinationOverrides } : {}),
						...(intent.resultSource ? { resultSource: intent.resultSource } : {}),
						...(request.replaceMessageID ? { replaceMessageID: request.replaceMessageID } : {}),
						...(request.carryForwardToolResultIDs?.length
							? { carryForwardToolResultIDs: request.carryForwardToolResultIDs }
							: {}),
					},
				};
			}

			const command = attempt.preferenceCommand;
			receipt = await this.command(
				attempt,
				onProgress,
				UIWorkflowSessionAdmissionPhase.Submitting,
				() => this.api.applySessionPreferencesAndSubmit(command),
				'Save conversation defaults and submit'
			);
		} else {
			if (attempt.createCommand && !attempt.createReceipt) {
				const command = attempt.createCommand;
				attempt.createReceipt = await this.command(
					attempt,
					onProgress,
					UIWorkflowSessionAdmissionPhase.Creating,
					() => this.api.createSession(command),
					'Create conversation'
				);
				attempt.sessionConfirmed = true;
			}

			attempt.submitCommand ??= {
				meta: workflowSessionCommandMeta({ id: attempt.commandID }),
				sessionID: attempt.sessionID,
				input: intent.input,
				configuration: intent.configuration,
				...(attempt.createCommand || !intent.workflowSelection ? {} : { workflowSelection: intent.workflowSelection }),
				...(intent.limits ? { limits: intent.limits } : {}),
				...(intent.destinationOverrides?.length ? { destinationOverrides: intent.destinationOverrides } : {}),
				...(intent.resultSource ? { resultSource: intent.resultSource } : {}),
				...(request.replaceMessageID ? { replaceMessageID: request.replaceMessageID } : {}),
				...(request.carryForwardToolResultIDs?.length
					? { carryForwardToolResultIDs: request.carryForwardToolResultIDs }
					: {}),
			};

			const command = attempt.submitCommand;
			receipt = await this.command(
				attempt,
				onProgress,
				UIWorkflowSessionAdmissionPhase.Submitting,
				() => (command.replaceMessageID ? this.api.editAndResend(command) : this.api.submit(command)),
				command.replaceMessageID ? 'Replace and start' : 'Submit Workflow work'
			);
		}

		attempt.sessionConfirmed = true;
		return {
			sessionID: attempt.sessionID,
			receipt,
			configuration: intent.configuration,
			draftIdentity: request.draftIdentity,
		};
	}
}
