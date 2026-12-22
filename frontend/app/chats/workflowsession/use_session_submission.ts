import type { RefObject } from 'react';
import { useCallback, useRef } from 'react';

import { chatReportError, chatTrace } from '@/lib/chat_trace';
import { generateTitle } from '@/lib/title_utils';
import { getUUIDv7 } from '@/lib/uuid_utils';

import {
	captureDiffAttachmentPathEvidence,
	getConversationDiffPathCache,
} from '@/components/markdown/diff/diff_path_cache';

import type { UIModelOption } from '@/appsdk/models/ui_model';
import type { SessionConfiguration } from '@/appsdk/sessions/base';
import type { TurnID } from '@/appsdk/sessions/base_core';
import type { UIConversationMessage } from '@/appsdk/sessions/ui_conversation';
import type { WorkflowExecution, WorkflowSessionCommandReceipt } from '@/appsdk/sessions/workflow';
import type { WorkflowSelectionRequest } from '@/appsdk/sessions/workflow_base';
import type { UIToolOutput } from '@/appsdk/tools/ui_tool';
import type { EditorExternalMessage, EditorSubmitPayload } from '@/chats/composer/editor/editor_types';
import type { ChatTabState, PendingChatSubmission } from '@/chats/tabs/tabs_model';
import { workflowSessionAppAPI } from '@/appsdk/app/appapi';
import { RoleEnum } from '@/appsdk/models/inference';
import {
	UIWorkflowInputOrigin,
	UIWorkflowSessionPreferenceScope,
	UIWorkflowSessionViewLifecycle,
} from '@/appsdk/sessions/ui_workflow';
import { continuationInputForTurn } from '@/chats/composer/workflows/session_attachment_input';
import { workflowInputJSON } from '@/chats/composer/workflows/workflow_input';
import { buildBaseSessionSubmissionIntent } from '@/chats/workflowsession/base_submission_intent';
import {
	sessionConfigurationForMessage,
	sessionTurnHasLiveRuntimeWork,
} from '@/chats/workflowsession/conversation_projection';
import { selectedSessionTurn } from '@/chats/workflowsession/session_commands';
import {
	requireAcceptedWorkflowSessionCommand,
	workflowSessionBaseCommandMeta,
	WorkflowSessionCommandError,
	workflowSessionCommandMeta,
} from '@/chats/workflowsession/workflow_commands';
import {
	workflowSessionHasLiveForegroundWork,
	workflowSessionIsClosing,
} from '@/chats/workflowsession/workflow_lifecycle';
import { buildWorkflowSessionSubmissionIntent } from '@/chats/workflowsession/workflow_submission_intent';

interface UseSendMessageArgs {
	tabsRef: RefObject<ChatTabState[]>;
	updateTab: (tabId: string, updater: (tab: ChatTabState) => ChatTabState) => void;
	scrollTabToBottomSoon: (tabId: string) => void;
	clearScrollForReplacement: (tabId: string) => void;
	tabExists: (tabId: string) => boolean;
	loadExternalMessageForTab: (tabId: string, message: EditorExternalMessage) => boolean;
}

type SessionSubmissionResult = SessionConfiguration | undefined;

interface AcceptedSubmission {
	sessionID: string;
	receipt: WorkflowSessionCommandReceipt;
	configuration: SessionConfiguration;
}

function pendingChatSubmission(
	payload: EditorSubmitPayload,
	authoritativeMessageCount: number,
	replacesMessageID?: string
): PendingChatSubmission {
	return {
		id: `pending-submission:${getUUIDv7()}`,
		text: payload.text,
		createdAt: payload.submittedAt ?? new Date().toISOString(),
		stage: 'sending',
		...(replacesMessageID ? { replacesMessageID } : {}),
		diffPathEvidence: captureDiffAttachmentPathEvidence(payload.attachments, payload.workflowAttachments),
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

function operationIDsForEditedMessage(tab: ChatTabState, messageID: string): ReadonlySet<string> {
	const source = tab.conversation.messages.find(message => message.id === messageID);
	const sourceOperationID = source?.modelOperationID;

	if (!sourceOperationID) {
		return new Set();
	}

	const turn = tab.sessionSnapshot?.turns.find(candidate =>
		candidate.modelOperations?.some(
			operation => operation.id === sourceOperationID || operation.current.id === messageID
		)
	);

	return new Set(turn?.modelOperations?.map(operation => operation.id));
}

function carryForwardToolOutputsForEdit(
	messages: UIConversationMessage[],
	messageID: string,
	operationIDs: ReadonlySet<string>
): UIToolOutput[] {
	const sourceIndex = messages.findIndex(message => message.id === messageID);

	if (sourceIndex < 0 || operationIDs.size === 0) {
		return [];
	}

	const outputsByID = new Map<string, UIToolOutput>();

	for (let index = sourceIndex + 1; index < messages.length; index += 1) {
		const message = messages[index];

		// A later user input begins another conversation branch. It must
		// never donate Tool results to the edited source message.
		if (message.role === RoleEnum.User) {
			break;
		}

		if (!message.modelOperationID || !operationIDs.has(message.modelOperationID)) {
			continue;
		}

		for (const output of message.uiToolOutputs ?? []) {
			outputsByID.set(output.id, output);
		}
	}

	return [...outputsByID.values()];
}

function workflowSelectionForEditedExecution(
	execution: WorkflowExecution | undefined
): WorkflowSelectionRequest | undefined {
	if (!execution?.origin) {
		return undefined;
	}

	return {
		workflow: {
			rootID: execution.origin.workflow.rootID,
			artifactID: execution.origin.workflow.artifactID,
			expectedRevision: execution.origin.workflow.revision,
			expectedDigest: execution.origin.workflow.digest,
		},
		...(execution.origin.bindings ? { bindings: structuredClone(execution.origin.bindings) } : {}),
	};
}

export function useSendMessage({
	tabsRef,
	updateTab,
	scrollTabToBottomSoon,
	clearScrollForReplacement,
	tabExists,
	loadExternalMessageForTab,
}: UseSendMessageArgs) {
	const buildingRef = useRef(new Set<string>());

	const presentSubmittedMessage = useCallback(
		(tabID: string, payload: EditorSubmitPayload) => {
			const editingMessageID = tabsRef.current.find(tab => tab.tabId === tabID)?.editingMessageId;

			if (editingMessageID) {
				clearScrollForReplacement(tabID);
			}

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
						replacementIndex >= 0 ? replacementIndex : current.conversation.messages.length,
						current.editingMessageId ?? undefined
					),
					runtimeError: undefined,
					preparationFailure: undefined,
					runtimeNotice: undefined,
					isBusy: true,
				};
			});
			scrollTabToBottomSoon(tabID);
		},
		[clearScrollForReplacement, scrollTabToBottomSoon, tabsRef, updateTab]
	);

	const acceptSubmission = useCallback(
		(tabID: string, result: AcceptedSubmission): SessionConfiguration => {
			const { receipt, sessionID, configuration } = result;
			const evidence = tabsRef.current.find(tab => tab.tabId === tabID)?.pendingSubmission?.diffPathEvidence;
			if (evidence?.length) {
				const cache = getConversationDiffPathCache(tabID, sessionID);
				for (const messageID of receipt.messageIDs ?? []) {
					cache.stageMessageEvidence(messageID, evidence);
				}
			}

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
		[scrollTabToBottomSoon, tabsRef, updateTab]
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
					history: intent.configuration.history,
					sessionDefaultHistory: tab.sessionSnapshot?.session.defaults.history,
					visibleMessageCount: tab.conversation.messages.length,
					durableMessageCount: tab.sessionSnapshot?.session.conversation.messages.length,
				});

				const receipt = await workflowSessionAppAPI.applySessionPreferencesAndSubmit(command);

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
				chatReportError('send.command.failed', error, {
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

			const turnSnapshot = await workflowSessionAppAPI.getTurnSnapshot(selected.id);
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

			chatTrace('continuation.input.requested', {
				tabID,
				sessionID: tab.sessionID,
				turnID: turn.id,
				history: submission.configuration.history,
				turnDefaultHistory: turn.defaults.history,
				priorContinuationHistory: turn.continuation.defaults?.history,
				modelOperationCount: turn.modelOperations?.length ?? 0,
				durableMessageCount: tab.sessionSnapshot.session.conversation.messages.length,
			});

			const stageReceipt = await workflowSessionAppAPI.updateContinuationInput({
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
				const stagedSnapshot = await workflowSessionAppAPI.getTurnSnapshot(turn.id);
				if (stagedSnapshot.base.sessionID !== tab.sessionID || stagedSnapshot.base.turn.id !== turn.id) {
					throw new Error('The staged continuation belongs to another response.');
				}

				const continueReceipt = await workflowSessionAppAPI.continueTurn({
					meta: workflowSessionBaseCommandMeta(stagedSnapshot.base.sessionRevision, stagedSnapshot.base.turn.revision),
					sessionID: tab.sessionID,
					turnID: turn.id,
				});
				requireAcceptedWorkflowSessionCommand(continueReceipt, 'Continue response');
				const evidence = captureDiffAttachmentPathEvidence(payload.attachments, continuation);
				if (evidence.length > 0) {
					const cache = getConversationDiffPathCache(tabID, tab.sessionID);
					for (const messageID of continueReceipt.messageIDs ?? []) {
						cache.stageMessageEvidence(messageID, evidence);
					}
				}
				scrollTabToBottomSoon(tabID);
			} catch (error) {
				updateTab(tabID, current => ({
					...current,
					runtimeError: error instanceof Error ? error.message : 'The staged input could not continue.',
					runtimeNotice: 'Your input is saved. Continue the response when it is ready.',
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

			const snapshot = await workflowSessionAppAPI.getTurnSnapshot(selected.id);
			if (snapshot.base.sessionID !== tab.sessionID || snapshot.base.turn.id !== selected.id) {
				throw new Error('The continuation does not belong to this conversation.');
			}

			chatTrace('continuation.accepted.requested', {
				tabID,
				sessionID: tab.sessionID,
				turnID: snapshot.base.turn.id,
				turnDefaultHistory: snapshot.base.turn.defaults.history,
				continuationHistory: snapshot.base.turn.continuation.defaults?.history,
				modelOperationCount: snapshot.base.turn.modelOperations?.length ?? 0,
			});

			const receipt = await workflowSessionAppAPI.continueTurn({
				meta: workflowSessionBaseCommandMeta(snapshot.base.sessionRevision, snapshot.base.turn.revision),
				sessionID: tab.sessionID,
				turnID: snapshot.base.turn.id,
			});
			requireAcceptedWorkflowSessionCommand(receipt, 'Continue response');
			const evidence = captureDiffAttachmentPathEvidence([], snapshot.base.turn.continuation);
			if (evidence.length > 0) {
				const cache = getConversationDiffPathCache(tabID, tab.sessionID);
				for (const messageID of receipt.messageIDs ?? []) {
					cache.stageMessageEvidence(messageID, evidence);
				}
			}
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
			const sourceConfiguration =
				presentation?.invocation?.configuration ??
				(tab.sessionSnapshot ? sessionConfigurationForMessage(tab.sessionSnapshot, messageID) : undefined);
			const sourceOperationIDs = operationIDsForEditedMessage(tab, messageID);
			const workflowSelection = workflowSelectionForEditedExecution(execution);
			const workflowDraft = execution
				? {
						selectionExplicit: true,
						...(workflowSelection ? { selection: workflowSelection } : {}),
						selectionChanged: workflowSelection !== undefined,
						...(presentation?.invocation?.input === undefined
							? {}
							: { data: structuredClone(presentation.invocation.input) }),
						rawData: workflowInputJSON(presentation?.invocation?.input),
						origin:
							presentation?.invocation?.input === undefined
								? UIWorkflowInputOrigin.Omitted
								: UIWorkflowInputOrigin.Edited,
						destinationOverrides: structuredClone(presentation?.invocation?.destinationOverrides ?? []),
						...(presentation?.invocation
							? {
									limits: {
										turn: presentation.invocation.turnLimits,
										execution: presentation.invocation.executionLimits,
									},
								}
							: {}),
					}
				: undefined;

			const external: EditorExternalMessage = {
				text: message.uiContent,
				isEditing: true,
				// Workflow invocation configuration is the captured source of
				// truth. It contains the original MCP, Tool, Skill, Workspace,
				// model, history, and instruction selections.
				sessionConfiguration: sourceConfiguration,
				attachmentHandles: tab.sessionSnapshot?.session.conversation.messages.find(
					candidate => candidate.id === messageID
				)?.attachments,
				toolOutputs: carryForwardToolOutputsForEdit(tab.conversation.messages, messageID, sourceOperationIDs),
				...(workflowDraft ? { workflowDraft } : {}),
				// Older non-Workflow messages can lack captured operation
				// configuration. Retain their projected fallback only then.
				...(sourceConfiguration
					? {}
					: {
							toolChoices: message.uiToolChoices,
							toolSelectionIssues: message.uiToolSelectionIssues,
							mcpContext: message.mcpContext,
							enabledSkillRefs: message.enabledSkillRefs,
							activeSkillRefs: message.activeSkillRefs,
							workspaceSelection: message.workspaceSelection,
						}),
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
