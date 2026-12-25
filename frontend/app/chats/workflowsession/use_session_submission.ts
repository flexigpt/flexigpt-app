import type { RefObject } from 'react';
import { useCallback, useRef } from 'react';

import { chatReportError, chatTrace } from '@/lib/chat_trace';
import { generateTitle } from '@/lib/title_utils';
import { getUUIDv7 } from '@/lib/uuid_utils';

import type { UIModelOption } from '@/appsdk/models/ui_model';
import type { SessionConfiguration } from '@/appsdk/sessions/base';
import type {
	WorkflowApplySessionPreferencesAndSubmitCommand,
	WorkflowResponseTarget,
	WorkflowSessionCommandReceipt,
} from '@/appsdk/sessions/workflow';
import type { EditorExternalMessage, EditorSubmitPayload } from '@/chats/composer/editor/editor_types';
import type { ChatTabState, PendingChatSubmission, RetainedChatSubmissionAttempt } from '@/chats/tabs/tabs_model';
import type { SessionRuntimeStore } from '@/chats/workflowsession/session_event_store';
import { workflowSessionAppAPI } from '@/appsdk/app/appapi';
import { RoleEnum } from '@/appsdk/models/inference';
import {
	UIWorkflowInputOrigin,
	UIWorkflowSessionPreferenceScope,
	UIWorkflowSessionViewLifecycle,
} from '@/appsdk/sessions/ui_workflow';
import { WorkflowResponseControlKind } from '@/appsdk/sessions/workflow';
import { continuationInputForTurn } from '@/chats/composer/workflows/session_attachment_input';
import { workflowAttachmentHandleKey } from '@/chats/composer/workflows/workflow_attachment_routing';
import { workflowInputJSON, workflowPrimaryTextFromData } from '@/chats/composer/workflows/workflow_input';
import { pendingChatSubmissionIsAcknowledged } from '@/chats/tabs/tabs_model';
import { buildBaseSessionSubmissionIntent } from '@/chats/workflowsession/base_submission_intent';
import { controlRuntimeResponse, waitForRuntimeValue } from '@/chats/workflowsession/runtime_commands';
import {
	getRuntimeResponseComposerState,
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
	loadExternalMessageForTab: (tabId: string, message: EditorExternalMessage) => Promise<boolean>;
	acknowledgeRetainedSubmissionForTab: (
		tabId: string,
		configuration: SessionConfiguration,
		draftIdentity: string
	) => boolean;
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
	acknowledgeRetainedSubmissionForTab,
}: UseSendMessageArgs) {
	const buildingRef = useRef(new Set<string>());
	const editRequestsRef = useRef(new Map<string, symbol>());

	const settleAcceptedSubmission = useCallback(
		(
			tabID: string,
			attempt: RetainedChatSubmissionAttempt,
			receipt: WorkflowSessionCommandReceipt,
			store: SessionRuntimeStore,
			acknowledgeDraft: boolean
		) => {
			const owner = tabsRef.current.find(tab => tab.tabId === tabID);
			if (
				owner?.sessionID !== attempt.sessionID ||
				owner.retainedSubmission?.commandID !== attempt.commandID ||
				owner.runtimeStore !== store
			) {
				return;
			}

			updateTab(tabID, current => {
				if (current.sessionID !== attempt.sessionID || current.retainedSubmission?.commandID !== attempt.commandID) {
					return current;
				}
				const pending: PendingChatSubmission | undefined = current.pendingSubmission
					? {
							...current.pendingSubmission,
							stage: 'preparing',
							messageIDs: receipt.messageIDs,
						}
					: undefined;
				const view = store.getSnapshot();
				const observed =
					receipt.executionID !== undefined &&
					view.executions.some(execution => execution.executionID === receipt.executionID);
				const acknowledged =
					pendingChatSubmissionIsAcknowledged(pending, view.conversation.messages) ||
					(observed && !pending?.messageIDs?.length && !pending?.text.trim());
				const pendingExecutionID = observed ? undefined : receipt.executionID;

				return {
					...current,
					sessionID: attempt.sessionID,
					runtimeStore: store,
					isPersisted: true,
					isLoaded: view.hydrated,
					isHydrating: !view.hydrated,
					composerConfigurationRestored: true,
					editingMessageId: null,
					activeExecutionID: receipt.executionID ?? current.activeExecutionID,
					pendingExecutionID,
					pendingSubmission: acknowledged ? undefined : pending,
					retainedSubmission: undefined,
					submissionRecovery: undefined,
					runtimeError: undefined,
					runtimeNotice: undefined,
					preparationFailure: undefined,
					isBusy:
						!view.hydrated || view.hasLiveWork || Boolean(!acknowledged && pending) || Boolean(pendingExecutionID),
				};
			});

			if (acknowledgeDraft) {
				acknowledgeRetainedSubmissionForTab(tabID, attempt.acceptedConfiguration, attempt.draftIdentity);
			}
			scrollTabToBottomSoon(tabID);
		},
		[acknowledgeRetainedSubmissionForTab, scrollTabToBottomSoon, tabsRef, updateTab]
	);

	const executeRetainedSubmission = useCallback(
		async (
			tabID: string,
			attempt: RetainedChatSubmissionAttempt,
			store: SessionRuntimeStore,
			acknowledgeDraft: boolean
		): Promise<SessionConfiguration> => {
			try {
				const returned = await workflowSessionAppAPI.applySessionPreferencesAndSubmit(
					structuredClone(attempt.command) as WorkflowApplySessionPreferencesAndSubmitCommand
				);
				if (
					returned.commandID !== attempt.commandID ||
					(returned.sessionID !== undefined && returned.sessionID !== attempt.sessionID)
				) {
					throw new Error('The backend returned a submission receipt for another command or conversation.');
				}
				const receipt = requireAcceptedWorkflowSessionCommand(returned, 'Submit message');
				settleAcceptedSubmission(tabID, attempt, receipt, store, acknowledgeDraft);
				return attempt.acceptedConfiguration;
			} catch (error) {
				const definitive =
					error instanceof WorkflowSessionCommandError && !error.receipt.accepted && !error.receipt.pending;

				updateTab(tabID, current => {
					if (current.sessionID !== attempt.sessionID || current.retainedSubmission?.commandID !== attempt.commandID) {
						return current;
					}
					return {
						...current,
						pendingSubmission: definitive
							? undefined
							: current.pendingSubmission
								? { ...current.pendingSubmission, stage: 'ambiguous' }
								: undefined,
						retainedSubmission: definitive ? undefined : attempt,
						submissionRecovery: definitive
							? undefined
							: {
									sessionID: attempt.sessionID,
									commandID: attempt.commandID,
									createdAt: attempt.createdAt,
								},
						isBusy: definitive ? (current.runtimeStore?.getSnapshot().hasLiveWork ?? false) : true,
						runtimeError:
							error instanceof Error
								? definitive
									? error.message
									: `${error.message} Use “Retry original submission” to replay the retained command.`
								: 'Submission outcome is unknown. Retry the original submission.',
					};
				});
				throw error;
			}
		},
		[settleAcceptedSubmission, updateTab]
	);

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
			if (tab.retainedSubmission) {
				throw new Error('An earlier submission has an unknown outcome. Retry the original submission first.');
			}
			if (tab.submissionRecovery) {
				throw new Error('The previous submission outcome must be checked before another message can be sent.');
			}

			buildingRef.current.add(tabID);
			editRequestsRef.current.delete(tabID);
			let preparedSessionID: string | undefined;
			let createdSession = false;
			let commandSubmitted = false;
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
				const currentOwner = tabsRef.current.find(candidate => candidate.tabId === tabID);
				if (
					!currentOwner ||
					currentOwner.sessionID !== tab.sessionID ||
					currentOwner.editingMessageId !== tab.editingMessageId
				) {
					throw new Error('The conversation or edit target changed before submission.');
				}
				const sessionID = tab.sessionID ?? getUUIDv7();
				preparedSessionID = sessionID;
				createdSession = tab.sessionID === undefined;
				// This attaches and buffers before Submit. Initial hydration follows
				// Session creation; existing Sessions do not receive another read.
				const store = prepareSessionRuntimeForTab(tabID, sessionID);
				const saveDefaults = payload.preferenceScope === UIWorkflowSessionPreferenceScope.Session;
				const command: WorkflowApplySessionPreferencesAndSubmitCommand = {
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
				const attempt: RetainedChatSubmissionAttempt = {
					sessionID,
					commandID: command.meta.id,
					draftIdentity: payload.draftIdentity,
					createdAt: payload.submittedAt ?? new Date().toISOString(),
					command: structuredClone(command),
					acceptedConfiguration: structuredClone(intent.configuration),
					createdSession: tab.sessionID === undefined,
				};

				chatTrace('send.runtime-command.requested', {
					tabID,
					sessionID,
					commandID: command.meta.id,
					textLength: payload.text.length,
					saveDefaults,
					replacing: Boolean(tab.editingMessageId),
				});
				updateTab(tabID, current => {
					if (current.sessionID !== tab.sessionID && current.sessionID !== sessionID) {
						return current;
					}
					return {
						...current,
						sessionID,
						runtimeStore: store,
						isPersisted: current.isPersisted,
						sessionLifecycle:
							current.sessionID === undefined ? UIWorkflowSessionViewLifecycle.Initializing : current.sessionLifecycle,
						isLoaded: current.sessionID === undefined ? false : current.isLoaded,
						isHydrating: current.sessionID === undefined ? true : current.isHydrating,
						retainedSubmission: attempt,
						submissionRecovery: {
							sessionID,
							commandID: attempt.commandID,
							createdAt: attempt.createdAt,
						},
						isBusy: true,
					};
				});
				commandSubmitted = true;
				return await executeRetainedSubmission(tabID, attempt, store, false);
			} catch (error) {
				chatReportError('send.runtime-command.failed', error, { tabID, sessionID: preparedSessionID });
				if (!commandSubmitted) {
					updateTab(tabID, current => {
						if (current.sessionID !== tab.sessionID) {
							return current;
						}
						return {
							...current,
							pendingSubmission: undefined,
							isBusy: current.runtimeStore?.getSnapshot().hasLiveWork ?? false,
							runtimeError: error instanceof Error ? error.message : 'The message could not be prepared.',
						};
					});
				}
				const definitive =
					error instanceof WorkflowSessionCommandError && !error.receipt.accepted && !error.receipt.pending;

				if (definitive && createdSession && preparedSessionID) {
					// Atomic admission failed before a new Session existed. Keep
					// the Composer draft, but restore a genuine scratch tab.
					updateTab(tabID, current =>
						current.sessionID === preparedSessionID
							? {
									...current,
									sessionID: undefined,
									runtimeStore: undefined,
									activeExecutionID: undefined,
									pendingExecutionID: undefined,
									pendingSubmission: undefined,
									retainedSubmission: undefined,
									submissionRecovery: undefined,
									sessionLifecycle: UIWorkflowSessionViewLifecycle.Draft,
									isPersisted: false,
									isLoaded: true,
									isHydrating: false,
									composerConfigurationRestored: true,
									composerConfigurationVersion: undefined,
									isBusy: false,
								}
							: current
					);
				}
				if (definitive) {
					updateTab(tabID, current => ({
						...current,
						preparationFailure: error.receipt.preparationFailure,
					}));
				}
				if (preparedSessionID && !tabsRef.current.find(t => t.tabId === tabID)?.retainedSubmission) {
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
			executeRetainedSubmission,
			prepareSessionRuntimeForTab,
			scrollTabToBottomSoon,
			tabExists,
			tabsRef,
			updateTab,
		]
	);

	const retryOriginalSubmissionForTab = useCallback(
		async (tabID: string): Promise<void> => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === tabID);
			const attempt = tab?.retainedSubmission;
			const recovery = attempt ?? tab?.submissionRecovery;
			if (!tab || !recovery) {
				throw new Error('There is no previous submission to check.');
			}
			if (buildingRef.current.has(tabID)) {
				throw new Error('A submission is already being sent or recovered.');
			}

			buildingRef.current.add(tabID);
			try {
				const outcome = await workflowSessionAppAPI
					.getSessionCommandOutcome(recovery.sessionID, recovery.commandID)
					.catch((error: unknown) => {
						chatReportError('send.command-outcome.failed', error, {
							tabID,
							sessionID: recovery.sessionID,
							commandID: recovery.commandID,
						});
						if (!attempt) {
							throw error;
						}
						return undefined;
					});

				if (outcome && (outcome.sessionID !== recovery.sessionID || outcome.commandID !== recovery.commandID)) {
					throw new Error('The command outcome belongs to another submission.');
				}
				if (outcome?.found && outcome.receipt) {
					const receipt = outcome.receipt;
					if (
						receipt.commandID !== recovery.commandID ||
						(receipt.sessionID !== undefined && receipt.sessionID !== recovery.sessionID)
					) {
						throw new Error('The command receipt belongs to another submission.');
					}
					if (!receipt.accepted && !receipt.pending) {
						updateTab(tabID, current =>
							current.sessionID === recovery.sessionID
								? {
										...current,
										retainedSubmission: undefined,
										submissionRecovery: undefined,
										pendingSubmission: undefined,
										isBusy: current.runtimeStore?.getSnapshot().hasLiveWork ?? false,
										preparationFailure: receipt.preparationFailure,
									}
								: current
						);
					}
					const accepted = requireAcceptedWorkflowSessionCommand(receipt, 'Recover submission');
					if (attempt) {
						const store = prepareSessionRuntimeForTab(tabID, attempt.sessionID);
						settleAcceptedSubmission(tabID, attempt, accepted, store, true);
					} else {
						updateTab(tabID, current =>
							current.sessionID === recovery.sessionID && current.submissionRecovery?.commandID === recovery.commandID
								? {
										...current,
										submissionRecovery: undefined,
										runtimeError: undefined,
										runtimeNotice: 'The previous submission was accepted.',
									}
								: current
						);
					}
					return;
				}
				if (!tab || !attempt) {
					throw new Error(
						'The outcome is not yet known. The original input is not stored after reload, so it cannot be replayed from this tab.'
					);
				}

				const store = prepareSessionRuntimeForTab(tabID, attempt.sessionID);
				await executeRetainedSubmission(tabID, attempt, store, true);
			} finally {
				buildingRef.current.delete(tabID);
			}
		},
		[executeRetainedSubmission, prepareSessionRuntimeForTab, settleAcceptedSubmission, tabsRef, updateTab]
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
			const view = store.getSnapshot();
			const response = preferred ? selectedRuntimeResponse(view, preferred) : undefined;
			if (
				!response ||
				!getRuntimeResponseComposerState(view, response).canStageContinuationInput ||
				tab.editingMessageId ||
				view.needsResync ||
				!view.hydrated
			) {
				throw new Error('The continuation response is unavailable.');
			}
			if (buildingRef.current.has(tabID)) {
				throw new Error('A continuation is already being sent.');
			}

			buildingRef.current.add(tabID);
			editRequestsRef.current.delete(tabID);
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
						v => {
							const current = v.responses.find(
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
			const response = store && preferred ? selectedRuntimeResponse(store.getSnapshot(), preferred) : undefined;
			if (
				!tab?.sessionID ||
				!store ||
				!response ||
				unavailable(tab) ||
				tab.editingMessageId ||
				!getRuntimeResponseComposerState(store.getSnapshot(), response).canContinueWithoutDraft
			) {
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
			if (
				!tab?.sessionID ||
				tab.isHydrating ||
				unavailable(tab) ||
				buildingRef.current.has(tabID) ||
				tab.retainedSubmission ||
				tab.submissionRecovery ||
				message?.role !== RoleEnum.User
			) {
				return false;
			}
			const request = Symbol(messageID);
			editRequestsRef.current.set(tabID, request);
			const isCurrent = () =>
				editRequestsRef.current.get(tabID) === request &&
				!buildingRef.current.has(tabID) &&
				tabsRef.current.some(
					candidate =>
						candidate.tabId === tabID &&
						candidate.sessionID === tab.sessionID &&
						candidate.conversation.messages.some(item => item.id === messageID)
				);

			chatTrace('edit.draft.requested', {
				tabID,
				sessionID: tab.sessionID,
				messageID,
			});

			const draft = await workflowSessionAppAPI.prepareMessageEditDraft(tab.sessionID, messageID);
			if (draft.sessionID !== tab.sessionID || draft.messageID !== messageID) {
				throw new Error('The edit draft belongs to another message.');
			}
			if (!isCurrent()) {
				return false;
			}

			let text = draft.message.text ?? '';
			let textSource: 'message' | 'workflow-data' | 'conversation-projection' | 'empty' = text.trim()
				? 'message'
				: 'empty';

			// A Workflow can declare that the main Composer text belongs in
			// business input. In that case the durable shared message text can
			// correctly be empty. Read the selected entry and restore the text
			// from its declared primary-text destination.
			if (!text.trim() && draft.data !== undefined) {
				try {
					const entry = await workflowSessionAppAPI.getWorkflowEntryDescription({
						sessionID: tab.sessionID,
						selection: draft.workflow,
					});
					const workflowText = workflowPrimaryTextFromData(entry.input, draft.data);

					if (workflowText !== undefined) {
						text = workflowText;
						textSource = 'workflow-data';
					}
				} catch (error) {
					chatReportError('edit.draft.primary-text.read-failed', error, {
						tabID,
						sessionID: tab.sessionID,
						messageID,
					});
				}
			}
			if (!isCurrent()) {
				return false;
			}

			if (textSource !== 'workflow-data' && !text.trim() && message.uiContent.trim()) {
				text = message.uiContent;
				textSource = 'conversation-projection';
			}

			const workflowAttachments = draft.workflowAttachments ?? [];
			const attachmentHandles = [
				...(draft.message.attachments ?? []),
				...workflowAttachments.flatMap(attachment => attachment.attachments ?? []),
			];
			const workflowAttachmentRoutes = Object.fromEntries(
				workflowAttachments.flatMap(attachment =>
					(attachment.attachments ?? []).map(
						handle => [workflowAttachmentHandleKey(handle), attachment.destination] as const
					)
				)
			);

			chatTrace('edit.draft.prepared', {
				tabID,
				sessionID: tab.sessionID,
				messageID,
				textSource,
				textLength: text.length,
				sharedAttachmentCount: draft.message.attachments?.length ?? 0,
				workflowAttachmentCount: workflowAttachments.reduce(
					(count, attachment) => count + (attachment.attachments?.length ?? 0),
					0
				),
				workflowAttachmentDestinationCount: workflowAttachments.length,
				hasWorkflowData: draft.data !== undefined,
				hasResultSource: draft.resultSource !== undefined,
			});

			const loaded = await loadExternalMessageForTab(tabID, {
				text,
				isEditing: true,
				sessionConfiguration: draft.configuration,
				attachmentHandles: structuredClone(attachmentHandles),
				appContext: draft.message.appContext,
				workflowAttachmentRoutes,
				workflowResultSource: draft.resultSource,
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

			chatTrace('edit.draft.composer-load.completed', {
				tabID,
				sessionID: tab.sessionID,
				messageID,
				loaded,
				textSource,
				textLength: text.length,
				attachmentHandleCount: attachmentHandles.length,
				workflowAttachmentRouteCount: Object.keys(workflowAttachmentRoutes).length,
			});

			if (loaded && isCurrent()) {
				updateTab(tabID, current => ({ ...current, editingMessageId: messageID }));
			}

			return loaded && isCurrent();
		},
		[loadExternalMessageForTab, tabsRef, updateTab]
	);

	const cancelEditingForTab = useCallback(
		(tabID: string) => {
			editRequestsRef.current.delete(tabID);
			updateTab(tabID, current => ({ ...current, editingMessageId: null }));
		},
		[updateTab]
	);

	return {
		sendMessageForTab,
		retryOriginalSubmissionForTab,
		stageContinuationForTab,
		continueAcceptedContinuationForTab,
		beginEditMessageForTab,
		cancelEditingForTab,
	};
}
