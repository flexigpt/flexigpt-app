import type { RefObject } from 'react';
import { useCallback, useRef } from 'react';

import { chatReportError, chatTrace } from '@/lib/chat_trace';
import { generateTitle } from '@/lib/title_utils';
import { getUUIDv7 } from '@/lib/uuid_utils';

import type { UIModelOption } from '@/appsdk/models/ui_model';
import type { SessionConfiguration } from '@/appsdk/sessions/base';
import type { WorkflowResponseTarget } from '@/appsdk/sessions/workflow_response';
import type { EditorExternalMessage, EditorSubmitPayload } from '@/chats/composer/editor/editor_types';
import type { ChatTabState, PendingChatSubmission } from '@/chats/tabs/tabs_model';
import type { SessionRuntimeStore } from '@/chats/workflowsession/session_event_store';
import { workflowSessionAppAPI } from '@/appsdk/app/appapi';
import { RoleEnum } from '@/appsdk/models/inference';
import {
	UIWorkflowInputOrigin,
	UIWorkflowSessionPreferenceScope,
	UIWorkflowSessionViewLifecycle,
} from '@/appsdk/sessions/ui_workflow';
import { WorkflowResponseControlKind } from '@/appsdk/sessions/workflow_response';
import { continuationInputForTurn } from '@/chats/composer/workflows/session_attachment_input';
import { workflowInputJSON } from '@/chats/composer/workflows/workflow_input';
import { pendingChatSubmissionIsAcknowledged } from '@/chats/tabs/tabs_model';
import { buildBaseSessionSubmissionIntent } from '@/chats/workflowsession/base_submission_intent';
import { controlRuntimeResponse, waitForRuntimeValue } from '@/chats/workflowsession/runtime_commands';
import {
	runtimeResponseIsGenerating,
	runtimeResponseTarget,
	selectedRuntimeResponse,
} from '@/chats/workflowsession/runtime_presentation';
import {
	requireAcceptedWorkflowSessionCommand,
	WorkflowSessionCommandError,
	workflowSessionCommandMeta,
} from '@/chats/workflowsession/workflow_commands';
import { buildWorkflowSessionSubmissionIntent } from '@/chats/workflowsession/workflow_submission_intent';

interface UseSendMessageArgs {
	tabsRef: RefObject<ChatTabState[]>;
	updateTab: (tabId: string, updater: (tab: ChatTabState) => ChatTabState) => void;
	scrollTabToBottomSoon: (tabId: string) => void;
	clearScrollForReplacement: (tabId: string) => void;
	tabExists: (tabId: string) => boolean;
	loadExternalMessageForTab: (tabId: string, message: EditorExternalMessage) => boolean;
	prepareSessionRuntimeForTab: (tabId: string, sessionID: string) => SessionRuntimeStore;
	discardPreparedSessionRuntimeForTab: (tabId: string, sessionID: string) => void;
}

function unavailable(tab: ChatTabState): boolean {
	return (
		tab.sessionLifecycle === UIWorkflowSessionViewLifecycle.Closing ||
		tab.sessionLifecycle === UIWorkflowSessionViewLifecycle.Deleted ||
		tab.sessionLifecycle === UIWorkflowSessionViewLifecycle.Initializing ||
		tab.sessionLifecycle === UIWorkflowSessionViewLifecycle.Unavailable ||
		tab.runtimeStore?.getSnapshot().closing !== undefined
	);
}

export function useSendMessage({
	tabsRef,
	updateTab,
	scrollTabToBottomSoon,
	clearScrollForReplacement,
	tabExists,
	loadExternalMessageForTab,
	prepareSessionRuntimeForTab,
	discardPreparedSessionRuntimeForTab,
}: UseSendMessageArgs) {
	const buildingRef = useRef(new Set<string>());

	const sendMessageForTab = useCallback(
		async (
			tabID: string,
			payload: EditorSubmitPayload,
			options: UIModelOption
		): Promise<SessionConfiguration | undefined> => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === tabID);
			if (!tab || !tabExists(tabID)) {
				return undefined;
			}
			if (tab.isHydrating || !tab.isLoaded || !tab.composerConfigurationRestored) {
				throw new Error('Conversation settings are still loading. Your draft has been kept.');
			}
			if (unavailable(tab)) {
				throw new Error('This conversation is unavailable for new submissions.');
			}
			if (buildingRef.current.has(tabID)) {
				throw new Error('A message is already being sent.');
			}

			buildingRef.current.add(tabID);
			let preparedSessionID: string | undefined;
			if (tab.editingMessageId) {
				clearScrollForReplacement(tabID);
			}

			updateTab(tabID, current => {
				const replacementIndex = current.editingMessageId
					? current.conversation.messages.findIndex(message => message.id === current.editingMessageId)
					: -1;
				return {
					...current,
					pendingSubmission: {
						id: `pending-submission:${getUUIDv7()}`,
						text: payload.text,
						createdAt: payload.submittedAt ?? new Date().toISOString(),
						stage: 'sending',
						replacesMessageID: current.editingMessageId ?? undefined,
						authoritativeMessageCount: replacementIndex >= 0 ? replacementIndex : current.conversation.messages.length,
					},
					isBusy: true,
					runtimeError: undefined,
					runtimeNotice: undefined,
					preparationFailure: undefined,
				};
			});
			scrollTabToBottomSoon(tabID);

			try {
				const intent = await buildWorkflowSessionSubmissionIntent(payload, options);
				const sessionID = tab.sessionID ?? getUUIDv7();
				preparedSessionID = sessionID;
				// This attaches and buffers before Submit. Initial hydration follows
				// Session creation; existing Sessions do not receive another read.
				const store = prepareSessionRuntimeForTab(tabID, sessionID);
				const saveDefaults = payload.preferenceScope === UIWorkflowSessionPreferenceScope.Session;
				const command = {
					meta: workflowSessionCommandMeta(),
					sessionID,
					...(tab.sessionID
						? {}
						: {
								title: tab.manualTitleLocked
									? tab.conversation.title
									: generateTitle(payload.text.trim() || payload.workflowDisplayName || tab.conversation.title).title,
							}),
					...(saveDefaults ? { sessionDefaults: intent.sessionDefaultsConfiguration } : {}),
					...(saveDefaults && intent.destinationOverrides?.length
						? { destinationPreferences: intent.destinationOverrides }
						: {}),
					submission: {
						input: intent.input,
						configuration: intent.configuration,
						workflowSelection: intent.workflowSelection,
						limits: intent.limits,
						destinationOverrides: intent.destinationOverrides,
						resultSource: intent.resultSource,
						replaceMessageID: tab.editingMessageId ?? undefined,
					},
				};

				chatTrace('send.runtime-command.requested', {
					tabID,
					sessionID,
					commandID: command.meta.id,
					textLength: payload.text.length,
					saveDefaults,
					replacing: Boolean(tab.editingMessageId),
				});
				const receipt = requireAcceptedWorkflowSessionCommand(
					await workflowSessionAppAPI.applySessionPreferencesAndSubmit(command),
					'Submit message'
				);

				updateTab(tabID, current => {
					if (current.sessionID !== tab.sessionID && current.sessionID !== sessionID) {
						return current;
					}
					const pending: PendingChatSubmission | undefined = current.pendingSubmission
						? {
								...current.pendingSubmission,
								stage: 'preparing',
								messageIDs: receipt.messageIDs,
							}
						: undefined;
					const submittedAt = pending?.createdAt;
					const view = store.getSnapshot();
					const acknowledged = pendingChatSubmissionIsAcknowledged(pending, view.conversation.messages);

					return {
						...current,
						sessionID,
						runtimeStore: store,
						isPersisted: true,
						composerConfigurationRestored: true,
						editingMessageId: null,
						activeExecutionID: receipt.executionID ?? current.activeExecutionID,
						pendingExecutionID: view.executions.some(execution => execution.executionID === receipt.executionID)
							? undefined
							: receipt.executionID,
						pendingSubmission: acknowledged ? undefined : pending,
						responseStartedAtByMessageID: submittedAt
							? {
									...current.responseStartedAtByMessageID,
									...Object.fromEntries((receipt.messageIDs ?? []).map(messageID => [messageID, submittedAt])),
								}
							: current.responseStartedAtByMessageID,
						runtimeError: undefined,
						runtimeNotice: undefined,
						preparationFailure: undefined,
						isBusy: true,
					};
				});
				scrollTabToBottomSoon(tabID);
				return intent.configuration;
			} catch (error) {
				chatReportError('send.runtime-command.failed', error, { tabID, sessionID: preparedSessionID });
				updateTab(tabID, current => ({
					...current,
					pendingSubmission: undefined,
					isBusy: current.runtimeStore?.getSnapshot().hasLiveWork ?? false,
					preparationFailure:
						error instanceof WorkflowSessionCommandError ? error.receipt.preparationFailure : undefined,
					runtimeError: error instanceof Error ? error.message : 'Submission failed.',
				}));
				if (preparedSessionID) {
					discardPreparedSessionRuntimeForTab(tabID, preparedSessionID);
				}
				throw error;
			} finally {
				buildingRef.current.delete(tabID);
			}
		},
		[
			clearScrollForReplacement,
			discardPreparedSessionRuntimeForTab,
			prepareSessionRuntimeForTab,
			scrollTabToBottomSoon,
			tabExists,
			tabsRef,
			updateTab,
		]
	);

	const stageContinuationForTab = useCallback(
		async (
			tabID: string,
			payload: EditorSubmitPayload,
			options: UIModelOption,
			preferred?: WorkflowResponseTarget
		): Promise<SessionConfiguration | undefined> => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === tabID);
			const store = tab?.runtimeStore;
			if (!tab?.sessionID || !store || unavailable(tab)) {
				throw new Error('The continuation target is unavailable.');
			}
			const response = selectedRuntimeResponse(store.getSnapshot(), preferred);
			if (!response) {
				throw new Error('The continuation response is unavailable.');
			}
			if (buildingRef.current.has(tabID)) {
				throw new Error('A continuation is already being sent.');
			}

			buildingRef.current.add(tabID);
			try {
				const submission = await buildBaseSessionSubmissionIntent(payload, options);
				const target = runtimeResponseTarget(tab.sessionID, response);
				const unconsumed =
					response.continuation.revision > (response.continuation.consumedRevision ?? 0)
						? response.continuation
						: undefined;
				const continuation = continuationInputForTurn({
					continuation: response.continuation,
					text: submission.input.text?.trim() ? submission.input.text : unconsumed?.text,
					durableAttachments: unconsumed?.attachments,
					durableAppContext: unconsumed?.appContext,
					sourceInput: submission.input,
					defaults: submission.configuration,
				});

				await controlRuntimeResponse(
					store,
					target,
					WorkflowResponseControlKind.UpdateContinuation,
					{ expectedInputRevision: response.continuation.revision, continuation },
					'Stage continuation input'
				);

				if (payload.continueAfterStaging) {
					// The receipt acknowledges admission. The runtime event supplies
					// the revision used by the subsequent Continue command.
					void waitForRuntimeValue(
						store,
						view => {
							const current = view.responses.find(
								item => item.executionID === target.executionID && item.workItemID === target.workItemID
							);
							return current &&
								(current.continuation.revision > response.continuation.revision || runtimeResponseIsGenerating(current))
								? current
								: undefined;
						},
						'the staged continuation'
					)
						.then(async current => {
							if (!runtimeResponseIsGenerating(current)) {
								await controlRuntimeResponse(
									store,
									target,
									WorkflowResponseControlKind.Continue,
									{},
									'Continue response'
								);
							}
							scrollTabToBottomSoon(tabID);
						})
						.catch((error: unknown) => {
							updateTab(tabID, current =>
								current.sessionID === target.sessionID
									? {
											...current,
											runtimeError: error instanceof Error ? error.message : 'The staged input could not continue.',
											runtimeNotice: 'Your input is saved. Continue the response when it is ready.',
										}
									: current
							);
						});
				}

				return submission.configuration;
			} finally {
				buildingRef.current.delete(tabID);
			}
		},
		[scrollTabToBottomSoon, tabsRef, updateTab]
	);

	const continueAcceptedContinuationForTab = useCallback(
		async (tabID: string, preferred?: WorkflowResponseTarget): Promise<void> => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === tabID);
			const store = tab?.runtimeStore;
			const response = store ? selectedRuntimeResponse(store.getSnapshot(), preferred) : undefined;
			if (!tab?.sessionID || !store || !response) {
				throw new Error('The continuation target is unavailable.');
			}
			await controlRuntimeResponse(
				store,
				runtimeResponseTarget(tab.sessionID, response),
				WorkflowResponseControlKind.Continue,
				{},
				'Continue response'
			);
			scrollTabToBottomSoon(tabID);
		},
		[scrollTabToBottomSoon, tabsRef]
	);

	const beginEditMessageForTab = useCallback(
		async (tabID: string, messageID: string): Promise<boolean> => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === tabID);
			const message = tab?.conversation.messages.find(candidate => candidate.id === messageID);
			if (!tab?.sessionID || tab.isHydrating || message?.role !== RoleEnum.User) {
				return false;
			}

			const draft = await workflowSessionAppAPI.prepareMessageEditDraft(tab.sessionID, messageID);
			if (draft.sessionID !== tab.sessionID || draft.messageID !== messageID) {
				throw new Error('The edit draft belongs to another message.');
			}
			if (!tabsRef.current.some(candidate => candidate.tabId === tabID && candidate.sessionID === draft.sessionID)) {
				return false;
			}

			const loaded = loadExternalMessageForTab(tabID, {
				text: draft.message.text ?? message.uiContent,
				isEditing: true,
				sessionConfiguration: draft.configuration,
				attachmentHandles: draft.message.attachments,
				appContext: draft.message.appContext,
				workflowDraft: {
					selectionExplicit: true,
					selection: draft.workflow,
					selectionChanged: true,
					data: structuredClone(draft.data),
					rawData: workflowInputJSON(draft.data),
					origin: UIWorkflowInputOrigin.Edited,
					destinationOverrides: structuredClone(draft.destinationOverrides ?? []),
					limits: draft.limits,
				},
			});
			if (loaded) {
				updateTab(tabID, current => ({ ...current, editingMessageId: messageID }));
			}
			return loaded;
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
