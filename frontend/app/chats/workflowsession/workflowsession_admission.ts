import type { SessionConfiguration, UpdateSessionConfigurationCommand } from '@/spec/session/base';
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
	workflowSessionBaseCommandMeta,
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
	preferencesSaved: boolean;
	responseUnknown: boolean;
	createCommand?: WorkflowSessionCreateCommand;
	createReceipt?: WorkflowSessionCommandReceipt;
	saveCommand?: UpdateSessionConfigurationCommand;
	saveReceipt?: WorkflowSessionCommandReceipt;
	submitCommand?: WorkflowSubmissionCommand;
	applySessionPreferencesAndSubmitCommand?: WorkflowApplySessionPreferencesAndSubmitCommand;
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
				preferencesSaved: attempt.preferencesSaved,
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
		if (this.attempts.has(tabID)) {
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
			preferencesSaved: false,
			responseUnknown: false,
		};

		if (!request.sessionID && request.preferenceScope !== UIWorkflowSessionPreferenceScope.Session) {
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
		onProgress({
			sessionID: attempt.sessionID,
			sessionConfirmed: attempt.sessionConfirmed,
			pending: {
				commandID: attempt.commandID,
				phase,
				responseUnknown: attempt.responseUnknown,
				preferencesSaved: attempt.preferencesSaved,
				message,
			},
		});
		attempt.phase = phase;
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
			if (!(error instanceof WorkflowSessionCommandError)) {
				attempt.responseUnknown = true;
			}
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
				this.removeAttempt(tabID);
				onProgress({
					sessionID: attempt.sessionID,
					sessionConfirmed: true,
				});
				return result;
			})
			.catch((error: unknown) => {
				const knownRejection =
					error instanceof WorkflowSessionCommandError && !error.receipt.accepted && !error.receipt.pending;
				const nothingAdmitted =
					!attempt.responseUnknown && !attempt.sessionConfirmed && !attempt.createReceipt && !attempt.saveReceipt;

				if (knownRejection || nothingAdmitted) {
					this.removeAttempt(tabID);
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
							: 'The accepted setup steps are retained. Retry continues the original submission.'
					);
				}

				const message = error instanceof Error ? error.message : 'Submission could not be completed.';
				if (attempt.preferencesSaved) {
					throw new Error(`Settings saved. The submission still needs attention. ${message}`);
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

	private async executeSessionPreferenceSubmission(
		attempt: WorkflowSessionAdmissionAttempt,
		onProgress: WorkflowSessionAdmissionProgressListener
	): Promise<WorkflowSessionAdmissionResult> {
		const request = attempt.request;
		const intent = request.intent;

		if (!attempt.applySessionPreferencesAndSubmitCommand) {
			const snapshot = request.sessionID ? await this.api.getSessionSnapshot(attempt.sessionID) : undefined;

			attempt.applySessionPreferencesAndSubmitCommand = {
				meta: workflowSessionCommandMeta({
					id: attempt.commandID,
					...(snapshot
						? {
								expectedBaseRevision: snapshot.base.session.revision,
								expectedWorkflowRevision: snapshot.workflow.workflowRevision,
								expectedBindingGeneration: snapshot.selection?.generation,
							}
						: {}),
				}),
				sessionID: attempt.sessionID,
				...(request.sessionID ? {} : { title: request.title }),
				sessionDefaults: intent.configuration,
				...(intent.destinationOverrides?.length
					? {
							destinationPreferences: intent.destinationOverrides,
						}
					: {}),
				submission: {
					input: intent.input,
					...(intent.workflowSelection ? { workflowSelection: intent.workflowSelection } : {}),
					...(intent.limits ? { limits: intent.limits } : {}),
					...(intent.destinationOverrides?.length
						? {
								destinationOverrides: intent.destinationOverrides,
							}
						: {}),
					...(intent.resultSource ? { resultSource: intent.resultSource } : {}),
					...(request.replaceMessageID ? { replaceMessageID: request.replaceMessageID } : {}),
					...(request.carryForwardToolResultIDs?.length
						? {
								carryForwardToolResultIDs: request.carryForwardToolResultIDs,
							}
						: {}),
				},
			};
		}

		const receipt = await this.command(
			attempt,
			onProgress,
			UIWorkflowSessionAdmissionPhase.Submitting,
			() =>
				this.api.applySessionPreferencesAndSubmit(
					attempt.applySessionPreferencesAndSubmitCommand as WorkflowApplySessionPreferencesAndSubmitCommand
				),
			'Save conversation settings and submit Workflow work'
		);

		attempt.sessionConfirmed = true;
		attempt.preferencesSaved = true;

		return {
			sessionID: attempt.sessionID,
			receipt,
			configuration: intent.configuration,
			draftIdentity: request.draftIdentity,
		};
	}

	private async execute(
		attempt: WorkflowSessionAdmissionAttempt,
		onProgress: WorkflowSessionAdmissionProgressListener
	): Promise<WorkflowSessionAdmissionResult> {
		const request = attempt.request;
		const intent = request.intent;

		if (request.preferenceScope === UIWorkflowSessionPreferenceScope.Session) {
			return this.executeSessionPreferenceSubmission(attempt, onProgress);
		}

		/*
		 * The backend duplicate lookup runs before its admission preparation.
		 * Once constructed, retries reuse this exact durable command value.
		 */
		if (!attempt.submitCommand) {
			this.progress(attempt, onProgress, UIWorkflowSessionAdmissionPhase.Preparing);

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
				attempt.preferencesSaved = false;
				this.progress(attempt, onProgress, UIWorkflowSessionAdmissionPhase.Preparing);
			}

			const snapshot = await this.api.getSessionSnapshot(attempt.sessionID);

			if (request.sessionID && !attempt.saveReceipt) {
				attempt.saveCommand ??= {
					meta: workflowSessionBaseCommandMeta(snapshot.base.session.revision),
					sessionID: attempt.sessionID,
					defaults: intent.configuration,
				};
				const command = attempt.saveCommand;
				attempt.saveReceipt = await this.command(
					attempt,
					onProgress,
					UIWorkflowSessionAdmissionPhase.SavingPreferences,
					() => this.api.updateSessionConfiguration(command),
					'Save conversation settings'
				);
				attempt.preferencesSaved = true;
			}

			// CreateSession owns initial Workflow selection. A following Submit
			// captures execution facts but must not re-select the same Workflow.
			const workflowSelection = attempt.createCommand ? undefined : intent.workflowSelection;

			attempt.submitCommand = {
				meta: workflowSessionCommandMeta({
					id: attempt.commandID,
					expectedBaseRevision: attempt.saveReceipt?.baseRevision ?? snapshot.base.session.revision,
					expectedWorkflowRevision: attempt.saveReceipt?.workflowRevision ?? snapshot.workflow.workflowRevision,
					expectedBindingGeneration: snapshot.selection?.generation,
				}),
				sessionID: attempt.sessionID,
				input: intent.input,
				configuration: intent.configuration,
				...(workflowSelection ? { workflowSelection } : {}),
				...(intent.limits ? { limits: intent.limits } : {}),
				...(intent.destinationOverrides?.length ? { destinationOverrides: intent.destinationOverrides } : {}),
				...(intent.resultSource ? { resultSource: intent.resultSource } : {}),
				...(request.replaceMessageID ? { replaceMessageID: request.replaceMessageID } : {}),
				...(request.carryForwardToolResultIDs?.length
					? { carryForwardToolResultIDs: request.carryForwardToolResultIDs }
					: {}),
			};
		}

		const command = attempt.submitCommand;
		const receipt = await this.command(
			attempt,
			onProgress,
			UIWorkflowSessionAdmissionPhase.Submitting,
			() => (command.replaceMessageID ? this.api.editAndResend(command) : this.api.submit(command)),
			command.replaceMessageID ? 'Replace and start' : 'Submit Workflow work'
		);

		return {
			sessionID: attempt.sessionID,
			receipt,
			configuration: intent.configuration,
			draftIdentity: request.draftIdentity,
		};
	}

	private removeAttempt(tabID: string): void {
		this.attempts.delete(tabID);
	}
}
