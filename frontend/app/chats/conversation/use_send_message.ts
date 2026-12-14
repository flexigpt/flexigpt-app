import type { RefObject } from 'react';
import { useCallback, useEffect, useRef } from 'react';

import type { SessionConfiguration } from '@/spec/session/base';
import type { TurnID } from '@/spec/session/base_core';
import type { UIConversationMessage } from '@/spec/session/ui_conversation';
import type { UIModelOption } from '@/spec/session/ui_model';
import type { UIToolOutput } from '@/spec/session/ui_tool';
import type { UnifiedSessionSnapshot } from '@/spec/session/workflow';
import { RoleEnum } from '@/spec/inference';
import { UIWorkflowSessionPreferenceScope, UIWorkflowSessionViewLifecycle } from '@/spec/session/ui_workflow';

import { generateTitle } from '@/lib/title_utils';
import { getUUIDv7 } from '@/lib/uuid_utils';

import { workflowSessionManagementAPI } from '@/apis/baseapi';

import type { ComposerBoxHandle } from '@/chats/composer/composer_box';
import type { EditorExternalMessage, EditorSubmitPayload } from '@/chats/composer/editor/editor_types';
import type { ChatTabState, PendingChatSubmission } from '@/chats/tabs/tabs_model';
import type {
	WorkflowSessionAdmissionProgress,
	WorkflowSessionAdmissionResult,
} from '@/chats/workflowsession/workflowsession_admission';
import type { WorkflowSessionCommandRetry } from '@/chats/workflowsession/workflowsession_command_retry_cache';
import { continuationInputForTurn } from '@/attachments/session_attachment_input';
import { selectedSessionTurn } from '@/chats/workflowsession/base_commands';
import { sessionConfigurationForMessage, sessionTurnHasLiveRuntimeWork } from '@/chats/workflowsession/base_projection';
import { WorkflowSessionAdmissionCoordinator } from '@/chats/workflowsession/workflowsession_admission';
import { buildBaseSessionSubmissionIntent } from '@/chats/workflowsession/workflowsession_base_intent';
import {
	cacheWorkflowSessionCommandRetry,
	executeAcceptedWorkflowSessionCommandRetry,
	findWorkflowSessionCommandRetry,
	WorkflowSessionCommandRetryKind,
} from '@/chats/workflowsession/workflowsession_command_retry_cache';
import {
	workflowSessionBaseCommandMeta,
	WorkflowSessionCommandError,
} from '@/chats/workflowsession/workflowsession_commands';
import { buildWorkflowSessionSubmissionIntent } from '@/chats/workflowsession/workflowsession_intent';
import {
	workflowSessionHasLiveForegroundWork,
	workflowSessionIsClosing,
} from '@/chats/workflowsession/workflowsession_lifecycle';

interface UseSendMessageArgs {
	tabsRef: RefObject<ChatTabState[]>;
	updateTab: (tabId: string, updater: (tab: ChatTabState) => ChatTabState) => void;
	scrollTabToBottomSoon: (tabId: string) => void;
	tabExists: (tabId: string) => boolean;
	inputRefs: RefObject<Map<string, ComposerBoxHandle | null>>;
	onAuthoritativeSnapshot: (tabId: string, snapshot: UnifiedSessionSnapshot) => void;
	loadExternalMessageForTab: (tabId: string, message: EditorExternalMessage) => boolean;
}

type SessionSubmissionResult = SessionConfiguration | undefined;

function pendingChatSubmission(payload: EditorSubmitPayload, authoritativeMessageCount: number): PendingChatSubmission {
	return {
		id: `pending-submission:${getUUIDv7()}`,
		text: payload.text,
		createdAt: payload.submittedAt ?? new Date().toISOString(),
		stage: 'sending',
		authoritativeMessageCount,
	};
}

function tabHasActiveWork(tab: ChatTabState): boolean {
	return (
		Boolean(tab.pendingAdmission) ||
		Boolean(tab.pendingExecutionID) ||
		sessionTurnHasLiveRuntimeWork(
			tab.sessionSnapshot ? selectedSessionTurn(tab.sessionSnapshot, tab.activeTurnID) : undefined
		) ||
		workflowSessionHasLiveForegroundWork(tab.workflowSessionSnapshot)
	);
}

function carryForwardToolOutputsForEdit(messages: UIConversationMessage[], messageID: string): UIToolOutput[] {
	const sourceIndex = messages.findIndex(message => message.id === messageID);

	if (sourceIndex < 0) {
		return [];
	}

	const outputsByID = new Map<string, UIToolOutput>();
	let observedAssistantResponse = false;

	const appendOutputs = (message: UIConversationMessage) => {
		for (const output of message.uiToolOutputs ?? []) {
			if (!outputsByID.has(output.id)) {
				outputsByID.set(output.id, output);
			}
		}
	};

	for (let index = sourceIndex + 1; index < messages.length; index += 1) {
		const message = messages[index];

		if (message.role === RoleEnum.Assistant) {
			observedAssistantResponse = true;
			appendOutputs(message);
			continue;
		}

		if (message.role === RoleEnum.User && observedAssistantResponse) {
			appendOutputs(message);
			break;
		}
	}

	return [...outputsByID.values()];
}

export function useSendMessage({
	tabsRef,
	updateTab,
	scrollTabToBottomSoon,
	tabExists,
	inputRefs,
	onAuthoritativeSnapshot,
	loadExternalMessageForTab,
}: UseSendMessageArgs) {
	const coordinatorRef = useRef(new WorkflowSessionAdmissionCoordinator(workflowSessionManagementAPI));
	const buildingRef = useRef(new Set<string>());
	const restoredAdmissionTabsRef = useRef(new Set<string>());

	const executeCommandRetry = useCallback(
		(entry: WorkflowSessionCommandRetry, label: string) =>
			executeAcceptedWorkflowSessionCommandRetry(workflowSessionManagementAPI, entry, label),
		[]
	);

	const admissionProgress = useCallback(
		(tabID: string, progress: WorkflowSessionAdmissionProgress) => {
			updateTab(tabID, current => {
				const pendingSubmission =
					progress.pending && current.pendingSubmission
						? { ...current.pendingSubmission, stage: 'sending' as const }
						: current.pendingSubmission;
				const reserveSessionForPendingAdmission =
					progress.pending !== undefined &&
					!progress.sessionConfirmed &&
					!current.sessionID &&
					progress.sessionID !== undefined;
				const resetRejectedProvisionalSession =
					progress.pending === undefined &&
					!progress.sessionConfirmed &&
					!current.isPersisted &&
					current.sessionID === progress.sessionID;
				const next: ChatTabState = {
					...current,
					pendingAdmission: progress.pending,
					pendingSubmission: resetRejectedProvisionalSession ? undefined : pendingSubmission,
					...(progress.sessionConfirmed && progress.sessionID
						? {
								sessionID: progress.sessionID,
								isPersisted: true,
								composerConfigurationRestored: true,
							}
						: resetRejectedProvisionalSession
							? {
									sessionID: undefined,
									sessionSnapshot: undefined,
									workflowSessionSnapshot: undefined,
									activeTurnID: undefined,
									pendingTurnID: undefined,
									activeExecutionID: undefined,
									pendingExecutionID: undefined,
									sessionLifecycle: UIWorkflowSessionViewLifecycle.Draft,
									isLoaded: true,
									isHydrating: false,
									isPersisted: false,
									composerConfigurationRestored: true,
								}
							: reserveSessionForPendingAdmission
								? {
										// This is tab identity only. The request body,
										// receipt, and durable Session facts remain
										// backend-owned.
										sessionID: progress.sessionID,
										isPersisted: false,
									}
								: {}),
				};
				return {
					...next,
					isBusy: progress.pending ? true : tabHasActiveWork(next),
				};
			});
		},
		[updateTab]
	);

	useEffect(() => {
		for (const tab of tabsRef.current) {
			if (restoredAdmissionTabsRef.current.has(tab.tabId)) {
				continue;
			}

			const progress = coordinatorRef.current.pendingProgress(tab.tabId);
			if (!progress) {
				continue;
			}

			restoredAdmissionTabsRef.current.add(tab.tabId);
			admissionProgress(tab.tabId, progress);
		}
	}, [admissionProgress, tabsRef]);

	const presentSubmittedMessage = useCallback(
		(tabID: string, payload: EditorSubmitPayload) => {
			updateTab(tabID, current => {
				if (current.pendingSubmission) {
					return current;
				}

				const replacementIndex = current.editingMessageId
					? current.conversation.messages.findIndex(message => message.id === current.editingMessageId)
					: -1;
				const submission = pendingChatSubmission(
					payload,
					replacementIndex >= 0 ? replacementIndex : current.conversation.messages.length
				);

				return {
					...current,
					pendingSubmission: submission,
					runtimeError: undefined,
					preparationFailure: undefined,
					runtimeNotice: undefined,
					isBusy: true,
				};
			});
			scrollTabToBottomSoon(tabID);
		},
		[scrollTabToBottomSoon, updateTab]
	);

	const refreshAcceptedSnapshot = useCallback(
		async (tabID: string, sessionID: string) => {
			const applyLatestSnapshot = async (): Promise<boolean> => {
				const read = await workflowSessionManagementAPI.getSessionReadResult(sessionID);

				if (!read.snapshot) {
					return false;
				}

				onAuthoritativeSnapshot(tabID, read.snapshot);
				return true;
			};

			try {
				await workflowSessionManagementAPI.refreshSession(sessionID);
				if (await applyLatestSnapshot()) {
					return;
				}

				updateTab(tabID, current => ({
					...current,
					runtimeError: undefined,
					runtimeNotice: 'Your message was received. The response is still starting.',
				}));
			} catch (error) {
				try {
					if (await applyLatestSnapshot()) {
						return;
					}
				} catch {
					// Keep the original refresh failure message below.
				}

				updateTab(tabID, current => ({
					...current,
					runtimeError: undefined,
					runtimeNotice: 'Your message was sent. The view will update when it reconnects.',
				}));
				console.warn('Accepted submission snapshot refresh failed:', error);
			}
		},
		[onAuthoritativeSnapshot, updateTab]
	);

	const replayRetainedContinuationForTab = useCallback(
		async (
			tabID: string,
			expectedDraftIdentity?: string,
			targetTurnID?: TurnID
		): Promise<SessionConfiguration | undefined> => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === tabID);
			const turn = tab?.sessionSnapshot
				? targetTurnID
					? tab.sessionSnapshot.turns.find(candidate => candidate.id === targetTurnID)
					: selectedSessionTurn(tab.sessionSnapshot, tab.activeTurnID)
				: undefined;

			if (!tab?.sessionID || !turn) {
				throw new Error('The retained continuation target is unavailable.');
			}

			const subjectKey = `turn:${turn.id}`;
			const stageRecord = findWorkflowSessionCommandRetry({
				kind: WorkflowSessionCommandRetryKind.ContinuationInput,
				sessionID: tab.sessionID,
				subjectKey,
			});
			const continueRecord = findWorkflowSessionCommandRetry({
				kind: WorkflowSessionCommandRetryKind.ContinueTurn,
				sessionID: tab.sessionID,
				subjectKey,
			});
			const stage =
				stageRecord?.kind === WorkflowSessionCommandRetryKind.ContinuationInput && 'command' in stageRecord
					? stageRecord
					: undefined;
			const continuation =
				continueRecord?.kind === WorkflowSessionCommandRetryKind.ContinueTurn && 'command' in continueRecord
					? continueRecord
					: undefined;

			if (!stage && !continuation) {
				return undefined;
			}

			const retainedDraftIdentity = stage?.draftIdentity ?? continuation?.draftIdentity;
			if (
				expectedDraftIdentity !== undefined &&
				retainedDraftIdentity !== undefined &&
				retainedDraftIdentity !== expectedDraftIdentity
			) {
				throw new Error(
					'An earlier continuation command needs confirmation. The newer local draft was preserved and was not sent.'
				);
			}

			let stageAccepted = false;
			try {
				if (stage) {
					await executeCommandRetry(stage, 'Stage continuation input');
					stageAccepted = true;
				}
				if (continuation) {
					await executeCommandRetry(continuation, 'Continue response');
				} else if (stage?.continueAfterStaging) {
					const staged = await workflowSessionManagementAPI.getTurnSnapshot(turn.id);
					if (staged.base.sessionID !== tab.sessionID || staged.base.turn.id !== turn.id) {
						throw new Error('The staged continuation belongs to another response.');
					}
					const next = cacheWorkflowSessionCommandRetry({
						kind: WorkflowSessionCommandRetryKind.ContinueTurn,
						sessionID: tab.sessionID,
						subjectKey,
						draftIdentity: stage.draftIdentity,
						command: {
							meta: workflowSessionBaseCommandMeta(undefined, staged.base.turn.revision),
							sessionID: tab.sessionID,
							turnID: turn.id,
						},
					});
					await executeCommandRetry(next, 'Continue response');
				}
			} catch (error) {
				if (stageAccepted && stage) {
					// Preserve the complete original action if its dependent
					// read or continue command could not be confirmed.
					cacheWorkflowSessionCommandRetry(stage);
				}
				throw error;
			}

			await refreshAcceptedSnapshot(tabID, tab.sessionID);
			scrollTabToBottomSoon(tabID);
			const refreshed = await workflowSessionManagementAPI.getTurnSnapshot(turn.id).catch(() => undefined);

			const stagedDefaults = stage?.command.input.defaults;
			return stagedDefaults ?? refreshed?.base.turn.continuation.defaults ?? turn.continuation.defaults;
		},
		[executeCommandRetry, refreshAcceptedSnapshot, scrollTabToBottomSoon, tabsRef]
	);

	const acceptAdmission = useCallback(
		async (
			tabID: string,
			result: WorkflowSessionAdmissionResult,
			retainedRetry: boolean
		): Promise<SessionConfiguration> => {
			const receipt = result.receipt;
			updateTab(tabID, current => {
				const submittedAt = current.pendingSubmission?.createdAt;
				return {
					...current,
					sessionID: result.sessionID,
					isPersisted: true,
					composerConfigurationRestored: true,
					editingMessageId: null,
					activeTurnID: receipt.turnID ?? current.activeTurnID,
					pendingTurnID: receipt.turnID,
					activeExecutionID: receipt.executionID,
					pendingExecutionID: receipt.executionID,
					pendingAdmission: undefined,
					preparationFailure: undefined,
					responseStartedAtByMessageID: submittedAt
						? {
								...current.responseStartedAtByMessageID,
								...Object.fromEntries((receipt.messageIDs ?? []).map(messageID => [messageID, submittedAt])),
							}
						: current.responseStartedAtByMessageID,
					runtimeError: undefined,
					pendingSubmission: current.pendingSubmission
						? {
								...current.pendingSubmission,
								stage: 'preparing',
								...(receipt.messageIDs?.length ? { messageIDs: [...receipt.messageIDs] } : {}),
							}
						: undefined,
					runtimeNotice: undefined,
					isBusy: true,
				};
			});

			if (retainedRetry) {
				const cleared =
					inputRefs.current.get(tabID)?.acknowledgeRetainedSubmission(result.configuration, result.draftIdentity) ??
					false;
				if (!cleared) {
					updateTab(tabID, current => ({
						...current,
						runtimeNotice: 'The original submission was accepted. The newer local draft was preserved.',
					}));
				}
			}

			// Command acceptance is enough to clear the local draft. Snapshot
			// refresh is presentation work and must not delay the composer.
			void refreshAcceptedSnapshot(tabID, result.sessionID);
			scrollTabToBottomSoon(tabID);
			return result.configuration;
		},
		[inputRefs, refreshAcceptedSnapshot, scrollTabToBottomSoon, updateTab]
	);

	const admissionFailure = useCallback(
		(tabID: string, error: unknown) => {
			const preparationFailure =
				error instanceof WorkflowSessionCommandError ? error.receipt.preparationFailure : undefined;

			updateTab(tabID, current => {
				const retainSubmission = current.pendingAdmission !== undefined;

				return {
					...current,
					isBusy: tabHasActiveWork(current),
					pendingSubmission: retainSubmission
						? current.pendingSubmission
							? { ...current.pendingSubmission, stage: 'sending' }
							: undefined
						: undefined,
					...(preparationFailure ? { preparationFailure } : {}),
					runtimeError: error instanceof Error ? error.message : 'Submission failed.',
				};
			});
		},
		[updateTab]
	);

	const sendMessageForTab = useCallback(
		async (tabID: string, payload: EditorSubmitPayload, options: UIModelOption): Promise<SessionSubmissionResult> => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === tabID);
			if (!tab || !tabExists(tabID)) {
				return undefined;
			}
			if (tab.isHydrating || !tab.isLoaded || !tab.composerConfigurationRestored) {
				throw new Error('Conversation settings are still loading. Your draft has been kept.');
			}
			if (
				tab.sessionLifecycle === UIWorkflowSessionViewLifecycle.Closing ||
				tab.sessionLifecycle === UIWorkflowSessionViewLifecycle.Deleted ||
				tab.sessionLifecycle === UIWorkflowSessionViewLifecycle.Initializing ||
				tab.sessionLifecycle === UIWorkflowSessionViewLifecycle.Unavailable ||
				workflowSessionIsClosing(tab.workflowSessionSnapshot)
			) {
				throw new Error('This conversation is unavailable for new submissions.');
			}
			if (buildingRef.current.has(tabID) || coordinatorRef.current.hasPending(tabID)) {
				throw new Error('The original submission is still pending. Use Retry submission to check it.');
			}

			buildingRef.current.add(tabID);
			try {
				presentSubmittedMessage(tabID, payload);
				const intent = await buildWorkflowSessionSubmissionIntent(payload, options);
				const title = tab.manualTitleLocked
					? tab.conversation.title
					: generateTitle(payload.text.trim() || payload.workflowDisplayName || tab.conversation.title).title;

				const result = await coordinatorRef.current.start(
					tabID,
					{
						sessionID: tab.sessionID,
						title,
						intent,
						draftIdentity: payload.draftIdentity,
						preferenceScope: payload.preferenceScope ?? UIWorkflowSessionPreferenceScope.Execution,
						...(tab.editingMessageId ? { replaceMessageID: tab.editingMessageId } : {}),
						...(payload.carryForwardToolResultIDs?.length
							? { carryForwardToolResultIDs: payload.carryForwardToolResultIDs }
							: {}),
					},
					progress => {
						admissionProgress(tabID, progress);
					}
				);
				return await acceptAdmission(tabID, result, false);
			} catch (error) {
				admissionFailure(tabID, error);
				throw error;
			} finally {
				buildingRef.current.delete(tabID);
			}
		},
		[acceptAdmission, admissionFailure, admissionProgress, presentSubmittedMessage, tabExists, tabsRef]
	);

	const retryPendingSubmissionForTab = useCallback(
		async (tabID: string): Promise<void> => {
			try {
				const result = await coordinatorRef.current.retry(tabID, progress => {
					admissionProgress(tabID, progress);
				});
				await acceptAdmission(tabID, result, true);
			} catch (error) {
				admissionFailure(tabID, error);
				throw error;
			}
		},
		[acceptAdmission, admissionFailure, admissionProgress]
	);

	const discardPendingSubmissionForTab = useCallback((tabID: string) => {
		coordinatorRef.current.discard(tabID);
	}, []);

	const stageContinuationForTab = useCallback(
		async (
			tabID: string,
			payload: EditorSubmitPayload,
			options: UIModelOption,
			targetTurnID?: TurnID
		): Promise<SessionSubmissionResult> => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === tabID);
			if (!tab) {
				return undefined;
			}
			if (!tab.sessionID || !tab.sessionSnapshot) {
				throw new Error('An existing response is required for continuation input.');
			}

			const selected = targetTurnID
				? tab.sessionSnapshot.turns.find(candidate => candidate.id === targetTurnID)
				: selectedSessionTurn(tab.sessionSnapshot, tab.activeTurnID);

			if (!selected) {
				throw new Error('The target response is unavailable.');
			}

			const snapshot = await workflowSessionManagementAPI.getTurnSnapshot(selected.id);
			if (snapshot.base.sessionID !== tab.sessionID) {
				throw new Error('The target response does not belong to this conversation.');
			}
			const turn = snapshot.base.turn;
			const replayed = await replayRetainedContinuationForTab(tabID, payload.draftIdentity, targetTurnID);
			if (replayed) {
				return replayed;
			}

			const submission = await buildBaseSessionSubmissionIntent(payload, options);
			const subjectKey = `turn:${turn.id}`;
			const unconsumed =
				turn.continuation.revision > (turn.continuation.consumedRevision ?? 0) ? turn.continuation : undefined;
			const continuation = continuationInputForTurn({
				continuation: turn.continuation,
				text: submission.input.text?.trim() ? submission.input.text : unconsumed?.text,
				durableAttachments: unconsumed?.attachments,
				durableAppContext: unconsumed?.appContext,
				sourceInput: submission.input,
				defaults: submission.configuration,
			});

			const stageEntry = cacheWorkflowSessionCommandRetry({
				kind: WorkflowSessionCommandRetryKind.ContinuationInput,
				sessionID: tab.sessionID,
				subjectKey,
				draftIdentity: payload.draftIdentity,
				continueAfterStaging: payload.continueAfterStaging,
				command: {
					meta: workflowSessionBaseCommandMeta(snapshot.base.sessionRevision, turn.revision),
					sessionID: tab.sessionID,
					turnID: turn.id,
					expectedInputRevision: turn.continuation.revision,
					input: continuation,
				},
			});
			await executeCommandRetry(stageEntry, 'Stage continuation input');
			await refreshAcceptedSnapshot(tabID, tab.sessionID);

			if (payload.continueAfterStaging) {
				try {
					const staged = await workflowSessionManagementAPI.getTurnSnapshot(turn.id);
					const continueEntry = cacheWorkflowSessionCommandRetry({
						kind: WorkflowSessionCommandRetryKind.ContinueTurn,
						sessionID: tab.sessionID,
						subjectKey,
						draftIdentity: payload.draftIdentity,
						command: {
							meta: workflowSessionBaseCommandMeta(undefined, staged.base.turn.revision),
							sessionID: tab.sessionID,
							turnID: turn.id,
						},
					});
					await executeCommandRetry(continueEntry, 'Continue response');
					await refreshAcceptedSnapshot(tabID, tab.sessionID);
					scrollTabToBottomSoon(tabID);
				} catch (error) {
					updateTab(tabID, current => ({
						...current,
						runtimeError: error instanceof Error ? error.message : 'The accepted input could not be continued.',
						runtimeNotice: 'Input was accepted and remains staged. Retry continuation, not input submission.',
					}));
				}
			}

			return submission.configuration;
		},
		[
			executeCommandRetry,
			refreshAcceptedSnapshot,
			replayRetainedContinuationForTab,
			scrollTabToBottomSoon,
			tabsRef,
			updateTab,
		]
	);

	const retryPendingContinuationForTab = useCallback(
		async (tabID: string): Promise<void> => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === tabID);
			const turn = tab?.sessionSnapshot ? selectedSessionTurn(tab.sessionSnapshot, tab.activeTurnID) : undefined;

			if (!tab?.sessionID || !turn) {
				throw new Error('The retained continuation target is unavailable.');
			}

			const replayed = await replayRetainedContinuationForTab(tabID);
			if (!replayed) {
				throw new Error('There is no retained continuation command to retry.');
			}
		},
		[replayRetainedContinuationForTab, tabsRef]
	);

	const continueAcceptedContinuationForTab = useCallback(
		async (tabID: string, targetTurnID?: TurnID): Promise<void> => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === tabID);
			const selected = tab?.sessionSnapshot
				? targetTurnID
					? tab.sessionSnapshot.turns.find(candidate => candidate.id === targetTurnID)
					: selectedSessionTurn(tab.sessionSnapshot, tab.activeTurnID)
				: undefined;

			if (!tab?.sessionID || !selected) {
				throw new Error('The accepted continuation target is unavailable.');
			}

			const snapshot = await workflowSessionManagementAPI.getTurnSnapshot(selected.id);
			if (snapshot.base.sessionID !== tab.sessionID) {
				throw new Error('The continuation does not belong to this conversation.');
			}

			const turn = snapshot.base.turn;
			const subjectKey = `turn:${turn.id}`;
			const retry =
				findWorkflowSessionCommandRetry({
					kind: WorkflowSessionCommandRetryKind.ContinueTurn,
					sessionID: tab.sessionID,
					subjectKey,
				}) ??
				cacheWorkflowSessionCommandRetry({
					kind: WorkflowSessionCommandRetryKind.ContinueTurn,
					sessionID: tab.sessionID,
					subjectKey,
					command: {
						meta: workflowSessionBaseCommandMeta(snapshot.base.sessionRevision, turn.revision),
						sessionID: tab.sessionID,
						turnID: turn.id,
					},
				});

			await executeCommandRetry(retry, 'Continue response');
			await refreshAcceptedSnapshot(tabID, tab.sessionID);
			scrollTabToBottomSoon(tabID);
		},
		[executeCommandRetry, refreshAcceptedSnapshot, scrollTabToBottomSoon, tabsRef]
	);

	const beginEditMessageForTab = useCallback(
		(tabID: string, messageID: string): boolean => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === tabID);
			if (!tab || tab.isHydrating || tab.pendingAdmission) {
				return false;
			}
			const message = tab.conversation.messages.find(candidate => candidate.id === messageID);
			if (!message || message.role !== RoleEnum.User) {
				return false;
			}
			const execution = tab.workflowSessionSnapshot?.workflow.executions.find(
				candidate => candidate.origin?.inputMessageID === messageID
			);
			const presentation = execution
				? tab.workflowSessionSnapshot?.presentation.executions.find(candidate => candidate.executionID === execution.id)
				: undefined;
			const carryForwardToolOutputs = carryForwardToolOutputsForEdit(tab.conversation.messages, messageID);
			const external: EditorExternalMessage = {
				text: message.uiContent,
				isEditing: true,
				sessionConfiguration: tab.sessionSnapshot
					? sessionConfigurationForMessage(tab.sessionSnapshot, messageID)
					: undefined,
				attachmentHandles: tab.sessionSnapshot?.session.conversation.messages.find(
					candidate => candidate.id === messageID
				)?.attachments,
				toolChoices: message.uiToolChoices,
				toolSelectionIssues: message.uiToolSelectionIssues,
				mcpContext: message.mcpContext,
				toolOutputs: carryForwardToolOutputs,
				enabledSkillRefs: message.enabledSkillRefs,
				activeSkillRefs: message.activeSkillRefs,
				workspaceSelection: message.workspaceSelection,
				workflowData: presentation?.invocation?.input,
				workflowDestinationOverrides: presentation?.invocation?.destinationOverrides,
				workflowLimits: presentation?.invocation
					? { turn: presentation.invocation.turnLimits, execution: presentation.invocation.executionLimits }
					: undefined,
			};
			if (!loadExternalMessageForTab(tabID, external)) {
				return false;
			}

			updateTab(tabID, current => ({ ...current, editingMessageId: messageID }));
			return true;
		},
		[loadExternalMessageForTab, tabsRef, updateTab]
	);

	const cancelEditingForTab = useCallback(
		(tabID: string) => {
			updateTab(tabID, current => ({ ...current, editingMessageId: null }));
		},
		[updateTab]
	);

	return {
		sendMessageForTab,
		retryPendingSubmissionForTab,
		stageContinuationForTab,
		retryPendingContinuationForTab,
		continueAcceptedContinuationForTab,
		beginEditMessageForTab,
		cancelEditingForTab,
		discardPendingSubmissionForTab,
	};
}
