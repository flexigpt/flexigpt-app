import type { RefObject } from 'react';
import { useCallback, useRef } from 'react';

import type { SessionConfiguration } from '@/spec/session/base';
import type { TurnID } from '@/spec/session/base_core';
import type { UIConversationMessage } from '@/spec/session/ui_conversation';
import type { UIModelOption } from '@/spec/session/ui_model';
import type { UIToolOutput } from '@/spec/session/ui_tool';
import type { WorkflowSessionCommandReceipt } from '@/spec/session/workflow';
import { RoleEnum } from '@/spec/inference';
import { UIWorkflowSessionPreferenceScope, UIWorkflowSessionViewLifecycle } from '@/spec/session/ui_workflow';

import { chatTrace, chatTraceError } from '@/lib/chat_trace';
import { generateTitle } from '@/lib/title_utils';
import { getUUIDv7 } from '@/lib/uuid_utils';

import { workflowSessionManagementAPI } from '@/apis/baseapi';

import type { EditorExternalMessage, EditorSubmitPayload } from '@/chats/composer/editor/editor_types';
import type { ChatTabState, PendingChatSubmission } from '@/chats/tabs/tabs_model';
import { continuationInputForTurn } from '@/attachments/session_attachment_input';
import { selectedSessionTurn } from '@/chats/workflowsession/base_commands';
import { sessionConfigurationForMessage, sessionTurnHasLiveRuntimeWork } from '@/chats/workflowsession/base_projection';
import { buildBaseSessionSubmissionIntent } from '@/chats/workflowsession/workflowsession_base_intent';
import {
	requireAcceptedWorkflowSessionCommand,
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
	loadExternalMessageForTab: (tabId: string, message: EditorExternalMessage) => boolean;
}

type SessionSubmissionResult = SessionConfiguration | undefined;

interface AcceptedSubmission {
	sessionID: string;
	receipt: WorkflowSessionCommandReceipt;
	configuration: SessionConfiguration;
}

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

	for (let index = sourceIndex + 1; index < messages.length; index += 1) {
		const message = messages[index];

		if (message.role === RoleEnum.Assistant) {
			observedAssistantResponse = true;
			for (const output of message.uiToolOutputs ?? []) {
				outputsByID.set(output.id, output);
			}
			continue;
		}

		if (message.role === RoleEnum.User && observedAssistantResponse) {
			for (const output of message.uiToolOutputs ?? []) {
				outputsByID.set(output.id, output);
			}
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
	loadExternalMessageForTab,
}: UseSendMessageArgs) {
	const buildingRef = useRef(new Set<string>());

	const presentSubmittedMessage = useCallback(
		(tabID: string, payload: EditorSubmitPayload) => {
			updateTab(tabID, current => {
				if (current.pendingSubmission) {
					return current;
				}

				const replacementIndex = current.editingMessageId
					? current.conversation.messages.findIndex(message => message.id === current.editingMessageId)
					: -1;

				return {
					...current,
					pendingSubmission: pendingChatSubmission(
						payload,
						replacementIndex >= 0 ? replacementIndex : current.conversation.messages.length
					),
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
					runtimeNotice: undefined,
					pendingSubmission: current.pendingSubmission
						? {
								...current.pendingSubmission,
								stage: 'preparing',
								...(receipt.messageIDs?.length ? { messageIDs: [...receipt.messageIDs] } : {}),
							}
						: undefined,
					isBusy: true,
				};
			});

			// The session observer performs the next authoritative read. Do not
			// issue a second frontend refresh here.
			scrollTabToBottomSoon(tabID);
			return configuration;
		},
		[scrollTabToBottomSoon, updateTab]
	);

	const submissionFailure = useCallback(
		(tabID: string, error: unknown) => {
			const preparationFailure =
				error instanceof WorkflowSessionCommandError ? error.receipt.preparationFailure : undefined;

			updateTab(tabID, current => ({
				...current,
				isBusy: tabHasActiveWork(current),
				pendingSubmission: undefined,
				...(preparationFailure ? { preparationFailure } : {}),
				runtimeError: error instanceof Error ? error.message : 'Submission failed.',
			}));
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

				requireAcceptedWorkflowSessionCommand(
					receipt,
					saveSessionDefaults ? 'Save conversation defaults and submit' : 'Submit message'
				);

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

			if (!tab?.sessionID || !tab.sessionSnapshot) {
				throw new Error('An existing response is required for continuation input.');
			}

			const selected = targetTurnID
				? tab.sessionSnapshot.turns.find(candidate => candidate.id === targetTurnID)
				: selectedSessionTurn(tab.sessionSnapshot, tab.activeTurnID);

			if (!selected) {
				throw new Error('The target response is unavailable.');
			}

			const turnSnapshot = await workflowSessionManagementAPI.getTurnSnapshot(selected.id);
			if (turnSnapshot.base.sessionID !== tab.sessionID || turnSnapshot.base.turn.id !== selected.id) {
				throw new Error('The target response does not belong to this conversation.');
			}

			const turn = turnSnapshot.base.turn;
			const submission = await buildBaseSessionSubmissionIntent(payload, options);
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

			const stageReceipt = await workflowSessionManagementAPI.updateContinuationInput({
				meta: workflowSessionBaseCommandMeta(turnSnapshot.base.sessionRevision, turn.revision),
				sessionID: tab.sessionID,
				turnID: turn.id,
				expectedInputRevision: turn.continuation.revision,
				input: continuation,
			});
			requireAcceptedWorkflowSessionCommand(stageReceipt, 'Stage continuation input');

			if (!payload.continueAfterStaging) {
				return submission.configuration;
			}

			try {
				const stagedSnapshot = await workflowSessionManagementAPI.getTurnSnapshot(turn.id);
				if (stagedSnapshot.base.sessionID !== tab.sessionID || stagedSnapshot.base.turn.id !== turn.id) {
					throw new Error('The staged continuation belongs to another response.');
				}

				const continueReceipt = await workflowSessionManagementAPI.continueTurn({
					meta: workflowSessionBaseCommandMeta(stagedSnapshot.base.sessionRevision, stagedSnapshot.base.turn.revision),
					sessionID: tab.sessionID,
					turnID: turn.id,
				});
				requireAcceptedWorkflowSessionCommand(continueReceipt, 'Continue response');
				scrollTabToBottomSoon(tabID);
			} catch (error) {
				updateTab(tabID, current => ({
					...current,
					runtimeError: error instanceof Error ? error.message : 'The staged input could not continue.',
					runtimeNotice: 'Input is staged. Use Continue response when the backend reports it is available.',
				}));
			}

			return submission.configuration;
		},
		[scrollTabToBottomSoon, tabsRef, updateTab]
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
			if (snapshot.base.sessionID !== tab.sessionID || snapshot.base.turn.id !== selected.id) {
				throw new Error('The continuation does not belong to this conversation.');
			}

			const receipt = await workflowSessionManagementAPI.continueTurn({
				meta: workflowSessionBaseCommandMeta(snapshot.base.sessionRevision, snapshot.base.turn.revision),
				sessionID: tab.sessionID,
				turnID: snapshot.base.turn.id,
			});
			requireAcceptedWorkflowSessionCommand(receipt, 'Continue response');
			scrollTabToBottomSoon(tabID);
		},
		[scrollTabToBottomSoon, tabsRef]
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
				toolOutputs: carryForwardToolOutputsForEdit(tab.conversation.messages, messageID),
				enabledSkillRefs: message.enabledSkillRefs,
				activeSkillRefs: message.activeSkillRefs,
				workspaceSelection: message.workspaceSelection,
				workflowData: presentation?.invocation?.input,
				workflowDestinationOverrides: presentation?.invocation?.destinationOverrides,
				workflowLimits: presentation?.invocation
					? {
							turn: presentation.invocation.turnLimits,
							execution: presentation.invocation.executionLimits,
						}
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
		continueAcceptedContinuationForTab,
		beginEditMessageForTab,
		cancelEditingForTab,
	};
}
