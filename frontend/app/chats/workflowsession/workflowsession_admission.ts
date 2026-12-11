import type { SessionConfiguration, UpdateSessionConfigurationCommand } from '@/spec/session/base';
import type { MessageID, SessionID, ToolResultID } from '@/spec/session/base_core';
import type { UIWorkflowSessionPendingAdmission } from '@/spec/session/ui_workflow';
import type {
	WorkflowSessionCommandReceipt,
	WorkflowSessionCreateCommand,
	WorkflowSubmissionCommand,
} from '@/spec/session/workflow';
import { UIWorkflowSessionAdmissionPhase, UIWorkflowSessionPreferenceScope } from '@/spec/session/ui_workflow';

import { getUUIDv7 } from '@/lib/uuid_utils';

import type { WorkflowSessionManagementAPI } from '@/apis/workflowsession_management';

import type { WorkflowSessionSubmissionIntent } from '@/chats/workflowsession/workflowsession_intent';
import { WorkflowSessionPreparationError } from '@/chats/workflowsession/workflow_preparation_error';
import {
	requireAcceptedWorkflowSessionCommand,
	workflowSessionBaseCommandMeta,
	WorkflowSessionCommandError,
	workflowSessionCommandMeta,
} from '@/chats/workflowsession/workflowsession_commands';
import {
	workflowSessionCanAcceptSubmission,
	workflowSessionHasActiveForegroundExecution,
} from '@/chats/workflowsession/workflowsession_lifecycle';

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
	sessionConfirmed: boolean;
	prepared: boolean;
	preferencesSaved: boolean;
	responseUnknown: boolean;
	createCommand?: WorkflowSessionCreateCommand;
	createReceipt?: WorkflowSessionCommandReceipt;
	saveCommand?: UpdateSessionConfigurationCommand;
	saveReceipt?: WorkflowSessionCommandReceipt;
	submitCommand?: WorkflowSubmissionCommand;
}

export class WorkflowSessionAdmissionCoordinator {
	private readonly attempts = new Map<string, WorkflowSessionAdmissionAttempt>();
	private readonly running = new Map<string, Promise<WorkflowSessionAdmissionResult>>();

	// oxlint-disable-next-line typescript/parameter-properties
	constructor(private readonly api: WorkflowSessionManagementAPI) {}

	hasPending(tabID: string): boolean {
		return this.attempts.has(tabID);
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

		const retained = structuredClone(request);
		const sessionID = retained.sessionID ?? getUUIDv7();
		const attempt: WorkflowSessionAdmissionAttempt = {
			request: retained,
			sessionID,
			commandID: getUUIDv7(),
			sessionConfirmed: retained.sessionID !== undefined,
			prepared: false,
			preferencesSaved: false,
			responseUnknown: false,
		};

		if (!retained.sessionID) {
			attempt.createCommand = {
				meta: workflowSessionCommandMeta(),
				sessionID,
				title: retained.title,
				...(retained.preferenceScope === UIWorkflowSessionPreferenceScope.Session
					? { defaults: retained.intent.configuration }
					: {}),
				...(retained.intent.workflowSelection ? { workflow: retained.intent.workflowSelection } : {}),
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

	private async prepare(attempt: WorkflowSessionAdmissionAttempt): Promise<void> {
		if (attempt.prepared) {
			return;
		}
		const intent = attempt.request.intent;
		const summary = await this.api.prepareWorkflowSubmission({
			...(attempt.sessionConfirmed ? { sessionID: attempt.sessionID } : {}),
			input: intent.input,
			configuration: intent.configuration,
			...(intent.workflowSelection ? { workflowSelection: intent.workflowSelection } : {}),
			...(intent.bindings ? { bindings: intent.bindings } : {}),
			...(intent.limits ? { limits: intent.limits } : {}),
			...(intent.destinationOverrides?.length ? { destinationOverrides: intent.destinationOverrides } : {}),
		});
		if (!summary.ready) {
			throw new WorkflowSessionPreparationError(summary);
		}
		attempt.prepared = true;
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
				this.attempts.delete(tabID);
				onProgress({
					sessionID: attempt.sessionID,
					sessionConfirmed: true,
				});
				return result;
			})
			.catch((error: unknown) => {
				const knownRejection =
					error instanceof WorkflowSessionCommandError && !error.receipt.accepted && !error.receipt.pending;
				const preparationRejected = error instanceof WorkflowSessionPreparationError;
				const nothingAdmitted =
					!attempt.responseUnknown && !attempt.sessionConfirmed && !attempt.createReceipt && !attempt.saveReceipt;

				if (knownRejection || preparationRejected || nothingAdmitted) {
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

	private async execute(
		attempt: WorkflowSessionAdmissionAttempt,
		onProgress: WorkflowSessionAdmissionProgressListener
	): Promise<WorkflowSessionAdmissionResult> {
		const request = attempt.request;
		const intent = request.intent;

		/*
		 * Duplicate lookup is reached before new snapshot reads or preparation
		 * whenever the submission command has already been constructed.
		 */
		if (!attempt.submitCommand) {
			this.progress(attempt, onProgress, UIWorkflowSessionAdmissionPhase.Preparing);
			await this.prepare(attempt);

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
				attempt.preferencesSaved = request.preferenceScope === UIWorkflowSessionPreferenceScope.Session;
				this.progress(attempt, onProgress, UIWorkflowSessionAdmissionPhase.Preparing);
			}

			const snapshot = await this.api.getSessionSnapshot(attempt.sessionID);
			if (!workflowSessionCanAcceptSubmission(snapshot)) {
				throw new Error('The conversation is still initializing or is closing.');
			}
			if (workflowSessionHasActiveForegroundExecution(snapshot)) {
				throw new Error('The conversation already has active foreground work.');
			}

			if (
				request.sessionID &&
				request.preferenceScope === UIWorkflowSessionPreferenceScope.Session &&
				!attempt.saveReceipt
			) {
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
				...(intent.workflowSelection ? { workflowSelection: intent.workflowSelection } : {}),
				...(intent.bindings ? { bindings: intent.bindings } : {}),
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
}
