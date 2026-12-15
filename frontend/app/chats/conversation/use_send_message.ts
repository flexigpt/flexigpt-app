import type { RefObject } from 'react';
import { useCallback, useRef } from 'react';

import type { SessionConfiguration } from '@/spec/session/base';
import type { TurnID } from '@/spec/session/base_core';
import type { UIConversationMessage } from '@/spec/session/ui_conversation';
import type { UIModelOption } from '@/spec/session/ui_model';
import type { UIToolOutput } from '@/spec/session/ui_tool';
import type { UnifiedSessionSnapshot, WorkflowSessionCommandReceipt } from '@/spec/session/workflow';
import { RoleEnum } from '@/spec/inference';
import { UIWorkflowSessionPreferenceScope, UIWorkflowSessionViewLifecycle } from '@/spec/session/ui_workflow';

import { chatTrace, chatTraceError } from '@/lib/chat_trace';
import { generateTitle } from '@/lib/title_utils';
import { getUUIDv7 } from '@/lib/uuid_utils';

import { workflowSessionManagementAPI } from '@/apis/baseapi';

import type { EditorExternalMessage, EditorSubmitPayload } from '@/chats/composer/editor/editor_types';
import type { ChatTabState, PendingChatSubmission } from '@/chats/tabs/tabs_model';
import type { WorkflowSessionCommandRetry } from '@/chats/workflowsession/workflowsession_command_retry_cache';
import { continuationInputForTurn } from '@/attachments/session_attachment_input';
import { selectedSessionTurn } from '@/chats/workflowsession/base_commands';
import { sessionConfigurationForMessage, sessionTurnHasLiveRuntimeWork } from '@/chats/workflowsession/base_projection';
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
	workflowSessionCommandMeta,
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

interface AcceptedSubmission {
	sessionID: string;
	receipt: WorkflowSessionCommandReceipt;
	configuration: SessionConfiguration;
}

function tabHasActiveWork(tab: ChatTabState): boolean {
	return (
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
	onAuthoritativeSnapshot,
	loadExternalMessageForTab,
}: UseSendMessageArgs) {
	const buildingRef = useRef(new Set<string>());

	const executeCommandRetry = useCallback(
		(entry: WorkflowSessionCommandRetry, label: string) =>
			executeAcceptedWorkflowSessionCommandRetry(workflowSessionManagementAPI, entry, label),
		[]
	);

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

	const acceptSubmission = useCallback(
		(tabID: string, result: AcceptedSubmission): SessionConfiguration => {
			const { receipt, sessionID, configuration } = result;
			updateTab(tabID, current => {
				const submittedAt = current.pendingSubmission?.createdAt;
				return {
					...current,
					sessionID,
					isPersisted: true,
					composerConfigurationRestored: true,
					editingMessageId: null,
					activeTurnID: receipt.turnID ?? current.activeTurnID,
					pendingTurnID: receipt.turnID,
					activeExecutionID: receipt.executionID,
					pendingExecutionID: receipt.executionID,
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

			void refreshAcceptedSnapshot(tabID, sessionID);
			scrollTabToBottomSoon(tabID);
			return configuration;
		},
		[refreshAcceptedSnapshot, scrollTabToBottomSoon, updateTab]
	);

	const submissionFailure = useCallback(
		(tabID: string, error: unknown) => {
			const preparationFailure =
				error instanceof WorkflowSessionCommandError ? error.receipt.preparationFailure : undefined;

			updateTab(tabID, current => {
				return {
					...current,
					isBusy: tabHasActiveWork(current),
					pendingSubmission: undefined,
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
			if (buildingRef.current.has(tabID)) {
				throw new Error('A message is already being sent.');
			}

			buildingRef.current.add(tabID);
			try {
				presentSubmittedMessage(tabID, payload);
				const intent = await buildWorkflowSessionSubmissionIntent(payload, options);
				const title = tab.manualTitleLocked
					? tab.conversation.title
					: generateTitle(payload.text.trim() || payload.workflowDisplayName || tab.conversation.title).title;
				const sessionID = tab.sessionID ?? getUUIDv7();
				const preferenceScope = payload.preferenceScope ?? UIWorkflowSessionPreferenceScope.Execution;
				const saveSessionDefaults = preferenceScope === UIWorkflowSessionPreferenceScope.Session;
				const command = {
					meta: workflowSessionCommandMeta({ id: getUUIDv7() }),
					sessionID,
					...(tab.sessionID ? {} : { title }),
					...(saveSessionDefaults ? { sessionDefaults: intent.sessionDefaultsConfiguration } : {}),
					...(saveSessionDefaults && intent.destinationOverrides?.length
						? { destinationPreferences: intent.destinationOverrides }
						: {}),
					submission: {
						input: intent.input,
						configuration: intent.configuration,
						...(intent.workflowSelection ? { workflowSelection: intent.workflowSelection } : {}),
						...(intent.limits ? { limits: intent.limits } : {}),
						...(intent.destinationOverrides?.length ? { destinationOverrides: intent.destinationOverrides } : {}),
						...(intent.resultSource ? { resultSource: intent.resultSource } : {}),
						...(tab.editingMessageId ? { replaceMessageID: tab.editingMessageId } : {}),
						...(payload.carryForwardToolResultIDs?.length
							? { carryForwardToolResultIDs: payload.carryForwardToolResultIDs }
							: {}),
					},
				};

				chatTrace('send.command.requested', {
					tabID,
					sessionID,
					commandID: command.meta.id,
					textLength: payload.text.length,
					hasSharedMessage: intent.input.message !== undefined,
					hasWorkflowData: intent.input.data !== undefined,
					hasWorkflowSelection: intent.workflowSelection !== undefined,
					saveSessionDefaults,
				});

				const receipt = await workflowSessionManagementAPI.applySessionPreferencesAndSubmit(command);

				chatTrace('send.command.receipt', {
					tabID,
					sessionID,
					commandID: receipt.commandID,
					accepted: receipt.accepted,
					committed: receipt.committed,
					pending: receipt.pending,
					turnID: receipt.turnID,
					executionID: receipt.executionID,
					message: receipt.message,
				});

				if (!receipt.accepted) {
					throw new WorkflowSessionCommandError(
						receipt,
						saveSessionDefaults ? 'Save conversation defaults and submit' : 'Submit message'
					);
				}

				return acceptSubmission(tabID, {
					sessionID,
					receipt,
					configuration: intent.configuration,
				});
			} catch (error) {
				chatTraceError('send.command.failed', error, {
					tabID,
					sessionID: tab.sessionID,
				});
				submissionFailure(tabID, error);
				throw error;
			} finally {
				buildingRef.current.delete(tabID);
			}
		},
		[acceptSubmission, presentSubmittedMessage, submissionFailure, tabExists, tabsRef]
	);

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
			if (!tab || tab.isHydrating) {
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
		stageContinuationForTab,
		retryPendingContinuationForTab,
		continueAcceptedContinuationForTab,
		beginEditMessageForTab,
		cancelEditingForTab,
	};
}
