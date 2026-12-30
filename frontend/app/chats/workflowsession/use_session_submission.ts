import type { RefObject } from 'react';
import { useCallback, useRef, useState } from 'react';

import { workflowSessionAppAPI } from '@/appsdk/app/spec/appapi';
import { omitManyKeys } from '@/appsdk/app/lib/obj_utils';
import { getUUIDv7 } from '@/appsdk/app/lib/uuid_utils';

import type { UIModelOption } from '@/appsdk/models/spec/ui_model';
import { ReasoningType, RoleEnum } from '@/appsdk/models/spec/inference';
import { ModelDefaultField } from '@/appsdk/models/spec/model';

import type { SessionConfiguration } from '@/appsdk/sessions/spec/base';
import type {
	WorkflowApplySessionPreferencesAndSubmitCommand,
	WorkflowResponseTarget,
	WorkflowSessionCommandReceipt,
} from '@/appsdk/sessions/spec/workflow';
import { SessionTurnState } from '@/appsdk/sessions/spec/base';
import {
	UIWorkflowInputOrigin,
	UIWorkflowSessionPreferenceScope,
	UIWorkflowSessionViewLifecycle,
} from '@/appsdk/sessions/spec/ui_workflow';
import { WorkflowResponseControlKind } from '@/appsdk/sessions/spec/workflow';
import type { SessionRuntimeStore } from '@/appsdk/sessions/lib/session_runtime_store';
import { controlRuntimeResponse, waitForRuntimeValue } from '@/appsdk/sessions/lib/runtime_commands';
import {
	foregroundOwnsInput,
	getRuntimeResponseComposerState,
	runtimeResponseConfiguration,
	runtimeResponseIsActive,
	selectedRuntimeResponse,
} from '@/appsdk/sessions/lib/runtime_presentation';
import {
	continuationInputForTurn,
	sessionUserInputFromAttachments,
} from '@/appsdk/sessions/lib/session_attachment_input';
import { workflowAttachmentHandleKey } from '@/appsdk/sessions/lib/workflow_attachment_routing';
import {
	requireAcceptedWorkflowSessionCommand,
	SessionActionChanged,
	SessionDeliveryUnconfirmed,
	WorkflowSessionCommandError,
	workflowSessionCommandMeta,
} from '@/appsdk/sessions/lib/workflow_session_commands';
import {
	workflowInputJSON,
	workflowPrimaryTextFromData,
} from '@/appsdk/sessions/components/workflowcomposer/workflow_input';

import type { EditorExternalMessage, EditorSubmitPayload } from '@/chats/composer/editor/editor_types';
import type {
	ChatTabState,
	PendingChatSubmission,
	PendingInitialResponse,
	RetainedChatSubmissionAttempt,
} from '@/chats/tabs/tabs_model';
import { chatDiagnostics } from '@/chats/lib/chat_diagnostics';
import { generateTitle } from '@/chats/lib/title_utils';
import {
	pendingChatSubmissionExpectsDurableMessage,
	pendingChatSubmissionIsAcknowledged,
} from '@/chats/tabs/tabs_model';
import { withComposerCommand } from '@/chats/workflowsession/composer_command_lock';
import { continueWithResults } from '@/chats/workflowsession/run_response_batch';
import { isChatActionTransition, reportChatFailure } from '@/chats/workflowsession/workflow_commands';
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

interface SubmittedModelPresentation {
	sessionID: string;
	executionID?: string;
	modelName?: string;
	reasoningLabel?: string;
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

function initialResponsePresentation(
	localMessageID: string,
	startedAt: string,
	options: UIModelOption
): PendingInitialResponse {
	const reasoningDefaults = options.requestPatch?.defaults?.reasoning;
	const reasoningType = reasoningDefaults?.type ?? options.reasoning?.type;
	const reasoningLevel = reasoningDefaults?.level ?? options.reasoning?.level;
	const reasoningTokens = reasoningDefaults?.tokens ?? options.reasoning?.tokens;
	const reasoningLabel = options.requestPatch?.clear?.includes(ModelDefaultField.Reasoning)
		? 'Reasoning off'
		: reasoningType === ReasoningType.HybridWithTokens
			? reasoningTokens === undefined
				? 'Reasoning on'
				: `Reasoning ${reasoningTokens.toLocaleString()} tokens`
			: reasoningLevel
				? `Reasoning: ${reasoningLevel}`
				: reasoningType
					? 'Reasoning on'
					: undefined;
	const modelName = options.modelDisplayName.trim() || options.logicalName.trim();

	return {
		localMessageID,
		startedAt,
		phase: 'preparing',
		...(modelName ? { modelName } : {}),
		...(reasoningLabel ? { reasoningLabel } : {}),
	};
}

function initialResponseHasStarted(store: SessionRuntimeStore, executionID: string | undefined): boolean {
	if (!executionID) {
		return false;
	}

	const view = store.getSnapshot();
	const execution = view.executions.find(candidate => candidate.executionID === executionID);

	if (execution?.outcome) {
		return true;
	}

	return view.responses.some(response => {
		if (response.executionID !== executionID) {
			return false;
		}

		if (
			[SessionTurnState.Completed, SessionTurnState.Failed, SessionTurnState.Cancelled].includes(response.state) ||
			Boolean(response.text?.trim() || response.thinking?.trim() || response.error || response.toolCalls?.length)
		) {
			return true;
		}

		const message = store.getMessageForResponse(response.executionID, response.workItemID);

		return Boolean(
			message &&
			(message.uiContent.trim() ||
				message.error ||
				(message.uiToolCalls?.length ?? 0) > 0 ||
				(message.uiToolOutputs?.length ?? 0) > 0 ||
				(message.uiReasoningContents ?? []).some(
					content =>
						(content.summary ?? []).some(value => /\S/.test(value)) ||
						(content.thinking ?? []).some(value => /\S/.test(value))
				))
		);
	});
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
	const presentationByAttempt = useRef(new WeakMap<RetainedChatSubmissionAttempt, PendingInitialResponse>());
	const [submittedModels, setSubmittedModels] = useState<Record<string, SubmittedModelPresentation | undefined>>({});

	const forgetSubmittedModel = useCallback((tabID: string) => {
		setSubmittedModels(previous => (previous[tabID] === undefined ? previous : omitManyKeys(previous, [tabID])));
	}, []);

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

			// Pending response state can be cleared as soon as output arrives.
			// The accepted model presentation has a longer lifetime.
			const presentation = presentationByAttempt.current.get(attempt) ?? owner.pendingInitialResponse;
			if (presentation) {
				const model: SubmittedModelPresentation = {
					sessionID: attempt.sessionID,
					executionID: receipt.executionID,
					modelName: presentation.modelName,
					reasoningLabel: presentation.reasoningLabel,
				};
				setSubmittedModels(previous => ({ ...previous, [tabID]: model }));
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
							commandID: attempt.commandID,
							expectedExecutionID: receipt.executionID ?? current.pendingSubmission.expectedExecutionID,
						}
					: undefined;
				const view = store.getSnapshot();
				const pendingInitialResponse = current.pendingInitialResponse;
				const expectedInitialResponseExecutionID = receipt.executionID ?? pendingInitialResponse?.expectedExecutionID;
				const initialResponseAlreadyStarted = initialResponseHasStarted(store, expectedInitialResponseExecutionID);
				const updatedPendingInitialResponse =
					pendingInitialResponse &&
					(pendingInitialResponse.commandID === undefined || pendingInitialResponse.commandID === attempt.commandID)
						? initialResponseAlreadyStarted
							? undefined
							: {
									...pendingInitialResponse,
									phase: 'waiting' as const,
									commandID: attempt.commandID,
									...(receipt.messageIDs === undefined ? {} : { messageIDs: [...receipt.messageIDs] }),
									...(expectedInitialResponseExecutionID === undefined
										? {}
										: { expectedExecutionID: expectedInitialResponseExecutionID }),
								}
						: pendingInitialResponse;
				const expectedExecutionID = pending?.expectedExecutionID ?? receipt.executionID;
				const observed =
					expectedExecutionID !== undefined &&
					view.executions.some(execution => execution.executionID === expectedExecutionID);
				const durableMessageObserved = Boolean(
					pending &&
					pending.stage === 'preparing' &&
					pendingChatSubmissionExpectsDurableMessage(pending) &&
					expectedExecutionID &&
					view.conversation.messages
						.slice(Math.max(0, pending.authoritativeMessageCount))
						.some(
							message =>
								message.role === RoleEnum.User && store.getExecutionIDForMessage(message.id) === expectedExecutionID
						)
				);
				const acknowledged =
					pendingChatSubmissionIsAcknowledged(pending, view.conversation.messages) ||
					durableMessageObserved ||
					Boolean(pending && !pendingChatSubmissionExpectsDurableMessage(pending) && observed);
				const pendingExecutionID = observed ? undefined : expectedExecutionID;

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
					pendingInitialResponse: updatedPendingInitialResponse,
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
						pendingInitialResponse: undefined,
						retainedSubmission: definitive ? undefined : attempt,
						submissionRecovery: definitive
							? undefined
							: {
									sessionID: attempt.sessionID,
									commandID: attempt.commandID,
									createdAt: attempt.createdAt,
								},
						isBusy: definitive ? (current.runtimeStore?.getSnapshot().hasLiveWork ?? false) : true,
						runtimeError: undefined,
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
			const view = tab.runtimeStore?.getSnapshot();
			if (
				tab.sessionID &&
				(!view?.hydrated ||
					view.needsResync ||
					foregroundOwnsInput(view) ||
					tab.pendingExecutionID ||
					tab.pendingSubmission)
			) {
				throw new SessionActionChanged();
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
			const submissionCreatedAt = payload.submittedAt ?? new Date().toISOString();
			const pendingSubmissionID = `pending-submission:${getUUIDv7()}`;
			const pendingInitialResponse = initialResponsePresentation(pendingSubmissionID, submissionCreatedAt, options);
			if (tab.editingMessageId) {
				clearScrollForReplacement(tabID);
			}
			const expectsDurableMessage =
				Boolean(payload.text.trim()) ||
				payload.attachments.length > 0 ||
				(payload.existingAttachmentHandles?.length ?? 0) > 0 ||
				(payload.appContext?.length ?? 0) > 0 ||
				payload.workflowResultSource !== undefined;

			updateTab(tabID, current => {
				const replacementIndex = current.editingMessageId
					? current.conversation.messages.findIndex(message => message.id === current.editingMessageId)
					: -1;
				return {
					...current,
					pendingSubmission: {
						id: pendingSubmissionID,
						text: payload.text,
						createdAt: submissionCreatedAt,
						stage: 'sending',
						replacesMessageID: current.editingMessageId ?? undefined,
						authoritativeMessageCount: replacementIndex >= 0 ? replacementIndex : current.conversation.messages.length,
						expectsDurableMessage,
					},
					pendingInitialResponse,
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
					throw new SessionActionChanged();
				}
				const latest = currentOwner.runtimeStore?.getSnapshot();
				if (currentOwner.sessionID && (!latest?.hydrated || latest.needsResync || foregroundOwnsInput(latest))) {
					throw new SessionActionChanged();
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
					createdAt: submissionCreatedAt,
					command: structuredClone(command),
					acceptedConfiguration: structuredClone(intent.configuration),
					createdSession: tab.sessionID === undefined,
				};
				presentationByAttempt.current.set(attempt, pendingInitialResponse);

				chatDiagnostics.trace('send.runtime-command.requested', {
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
				const failure = reportChatFailure('send.runtime-command.failed', error, {
					tabID,
					sessionID: preparedSessionID,
				});
				if (!commandSubmitted) {
					updateTab(tabID, current => {
						if (current.sessionID !== tab.sessionID) {
							return current;
						}
						return {
							...current,
							pendingSubmission: undefined,
							pendingInitialResponse: undefined,
							isBusy: current.runtimeStore?.getSnapshot().hasLiveWork ?? false,
							runtimeError: undefined,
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
									pendingInitialResponse: undefined,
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
				if (definitive && !isChatActionTransition(error)) {
					updateTab(tabID, current => ({
						...current,
						preparationFailure: error.receipt.preparationFailure,
					}));
				}
				if (preparedSessionID && !tabsRef.current.find(t => t.tabId === tabID)?.retainedSubmission) {
					discardPreparedSessionRuntimeForTab(tabID, preparedSessionID);
				}
				if (commandSubmitted && !definitive && tabsRef.current.find(t => t.tabId === tabID)?.retainedSubmission) {
					throw new SessionDeliveryUnconfirmed('Delivery not confirmed.', { cause: failure });
				}
				throw failure;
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
		async (tabID: string, replay = false): Promise<void> => {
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
						throw reportChatFailure('send.command-outcome.failed', error, {
							tabID,
							sessionID: recovery.sessionID,
							commandID: recovery.commandID,
						});
					});
				const owner = tabsRef.current.find(t => t.tabId === tabID);
				if (owner?.sessionID !== recovery.sessionID || owner.submissionRecovery?.commandID !== recovery.commandID) {
					return;
				}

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
										pendingInitialResponse: undefined,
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
										runtimeNotice: undefined,
									}
								: current
						);
					}
					return;
				}
				// A background check can never replay a content-bearing command.
				if (!replay || !attempt) {
					return;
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
			_options: UIModelOption,
			preferred?: WorkflowResponseTarget,
			inputKey?: string
		): Promise<SessionConfiguration | undefined> => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === tabID);
			const store = tab?.runtimeStore;
			if (!tab?.sessionID || !store || !preferred || !inputKey || buildingRef.current.has(tabID)) {
				throw new SessionActionChanged();
			}
			const target = preferred;
			const live = () => {
				const owner = tabsRef.current.find(t => t.tabId === tabID);
				const view = store.getSnapshot();
				const response = selectedRuntimeResponse(view, target);
				if (
					!owner ||
					owner.runtimeStore !== store ||
					owner.sessionID !== target.sessionID ||
					owner.editingMessageId ||
					unavailable(owner) ||
					!view.hydrated ||
					view.needsResync ||
					!response
				) {
					throw new SessionActionChanged();
				}
				return { response, state: getRuntimeResponseComposerState(view, response), view };
			};
			return withComposerCommand(store, async () => {
				const { response, state, view } = live();
				if (state.inputKey !== inputKey || !state.canContinueWithoutDraft) {
					throw new SessionActionChanged();
				}
				// A carried chip is never a source of result contents or authorization.
				for (const output of payload.toolOutputs) {
					const t = output.responseTarget;
					if (
						!t ||
						t.sessionID !== target.sessionID ||
						t.executionID !== target.executionID ||
						t.workItemID !== target.workItemID ||
						!response.toolCalls?.some(
							c =>
								c.id === output.callID &&
								!c.providerManaged &&
								!c.consumedByOperationID &&
								c.selectedResultID === output.id
						)
					) {
						throw new SessionActionChanged();
					}
				}
				const defaults = runtimeResponseConfiguration(view, response);
				const withInput = Boolean(
					payload.text.trim() ||
					payload.attachments.length > 0 ||
					payload.existingAttachmentHandles?.length ||
					payload.appContext?.length
				);
				if (withInput) {
					const old = response.continuation;
					const retained = state.hasStagedContinuation ? old : undefined;
					const sourceInput = sessionUserInputFromAttachments({
						text: payload.text,
						sourceAttachments: payload.attachments,
						existingAttachmentHandles: payload.existingAttachmentHandles,
						appContext: payload.appContext,
					});
					const continuation = continuationInputForTurn({
						continuation: old,
						text: payload.text.trim() ? payload.text : retained?.text,
						durableAttachments: retained?.attachments,
						durableAppContext: retained?.appContext,
						sourceInput,
						defaults,
					});
					const receipt = await controlRuntimeResponse(
						store,
						target,
						WorkflowResponseControlKind.UpdateContinuation,
						{ expectedInputRevision: old.revision, continuation },
						'Add input to reply'
					);
					const batch = JSON.stringify(
						(response.toolCalls ?? [])
							.filter(c => !c.consumedByOperationID)
							.map(c => [c.id, c.selectedResultID])
							.toSorted(([a], [b]) => (a ?? '').localeCompare(b ?? ''))
					);
					const decision = () => {
						const latest = live();
						const input = latest.response.continuation;
						if (input.revision <= old.revision || latest.response.revision < (receipt.responseRevision ?? 0)) {
							return undefined;
						}
						if ((input.consumedRevision ?? 0) > old.revision) {
							return 'done';
						}
						if (
							!runtimeResponseIsActive(latest.response) ||
							input.text !== continuation.text ||
							batch !==
								JSON.stringify(
									(latest.response.toolCalls ?? [])
										.filter(c => !c.consumedByOperationID)
										.map(c => [c.id, c.selectedResultID])
										.toSorted(([a], [b]) => (a ?? '').localeCompare(b ?? ''))
								)
						) {
							throw new SessionActionChanged();
						}
						return latest.state.canContinueWithoutDraft ? 'continue' : undefined;
					};
					try {
						await waitForRuntimeValue(store, decision, 'the saved reply');
						if (decision() === 'continue') {
							await continueWithResults(store, target);
						}
					} catch (error) {
						// The update was accepted. Do not ask the user to send the
						// attachments again. The saved input is restored from the response.
						reportChatFailure('chat.saved-reply.follow-up', error, { tabID });
						updateTab(tabID, t =>
							t.runtimeStore === store
								? {
										...t,
										runtimeError: isChatActionTransition(error)
											? undefined
											: 'Your input was saved. Continue the reply when it is ready.',
									}
								: t
						);
					}
				} else {
					const receipt = await continueWithResults(store, target);
					await waitForRuntimeValue(
						store,
						() => {
							const next = live();
							return next.response.revision >= (receipt.responseRevision ?? 0) &&
								(next.state.inputKey !== inputKey || !next.state.canContinueWithoutDraft)
								? true
								: undefined;
						},
						'the reply to continue'
					);
				}
				scrollTabToBottomSoon(tabID);
				return defaults;
			});
		},
		[scrollTabToBottomSoon, tabsRef, updateTab]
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
				(tab.runtimeStore && foregroundOwnsInput(tab.runtimeStore.getSnapshot())) ||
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

			chatDiagnostics.trace('edit.draft.requested', {
				tabID,
				sessionID: tab.sessionID,
				messageID,
			});

			const draft = await workflowSessionAppAPI.prepareMessageEditDraft(tab.sessionID, messageID);
			// A fallback draft can legitimately have an empty executionID.
			// InvocationCaptured, not executionID text, determines how the
			// editor restores workflow-owned historical inputs.
			if (draft.sessionID !== tab.sessionID || draft.messageID !== messageID) {
				throw new Error('The edit draft belongs to another message.');
			}
			if (!isCurrent()) {
				return false;
			}

			const currentSessionView = tabsRef.current
				.find(candidate => candidate.tabId === tabID)
				?.runtimeStore?.getSnapshot();
			if (!draft.invocationCaptured && (!currentSessionView?.hydrated || currentSessionView.needsResync)) {
				throw new SessionActionChanged();
			}

			const configuration = draft.invocationCaptured ? draft.configuration : currentSessionView?.composerConfiguration;
			if (!configuration) {
				throw new SessionActionChanged();
			}

			const currentWorkflow = currentSessionView?.selection
				? {
						workflow: structuredClone(currentSessionView.selection.workflow),
						...(currentSessionView.selection.bindings
							? { bindings: structuredClone(currentSessionView.selection.bindings) }
							: {}),
					}
				: undefined;

			let text = draft.message.text ?? '';
			let textSource: 'message' | 'workflow-data' | 'conversation-projection' | 'empty' = text.trim()
				? 'message'
				: 'empty';

			// A Workflow can declare that the main Composer text belongs in
			// business input. In that case the durable shared message text can
			// correctly be empty. Read the selected entry and restore the text
			// from its declared primary-text destination.
			if (draft.invocationCaptured && !text.trim() && draft.data !== undefined) {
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
					chatDiagnostics.reportError('edit.draft.primary-text.read-failed', error, {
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

			const workflowAttachments = draft.invocationCaptured ? (draft.workflowAttachments ?? []) : [];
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
			const workflowDraft = draft.invocationCaptured
				? {
						selectionExplicit: true,
						selection: structuredClone(draft.workflow),
						selectionChanged: true,
						data: structuredClone(draft.data),
						rawData: workflowInputJSON(draft.data),
						origin: UIWorkflowInputOrigin.Edited,
						destinationOverrides: structuredClone(draft.destinationOverrides ?? []),
						limits: draft.limits,
					}
				: {
						selectionExplicit: true,
						...(currentWorkflow ? { selection: currentWorkflow } : {}),
						selectionChanged: false,
						rawData: '',
						origin: UIWorkflowInputOrigin.Omitted,
						destinationOverrides: [],
					};

			chatDiagnostics.trace('edit.draft.prepared', {
				tabID,
				sessionID: tab.sessionID,
				messageID,
				invocationCaptured: draft.invocationCaptured,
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
				sessionConfiguration: structuredClone(configuration),
				attachmentHandles: structuredClone(attachmentHandles),
				appContext: draft.message.appContext,
				workflowAttachmentRoutes,
				...(draft.invocationCaptured && draft.resultSource ? { workflowResultSource: draft.resultSource } : {}),
				workflowDraft,
			});

			chatDiagnostics.trace('edit.draft.composer-load.completed', {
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
		submittedModels,
		forgetSubmittedModel,
		sendMessageForTab,
		retryOriginalSubmissionForTab,
		stageContinuationForTab,
		beginEditMessageForTab,
		cancelEditingForTab,
	};
}
