import type { RefObject } from 'react';
import { useCallback, useRef } from 'react';

import type { SessionConfiguration } from '@/spec/session/base';
import type { UIModelOption } from '@/spec/session/ui_model';
import { RoleEnum } from '@/spec/inference';
import { UIWorkflowSessionPreferenceScope, UIWorkflowSessionViewLifecycle } from '@/spec/session/ui_workflow';

import { generateTitle } from '@/lib/title_utils';

import { workflowSessionManagementAPI } from '@/apis/baseapi';

import type { ComposerBoxHandle } from '@/chats/composer/composer_box';
import type { EditorExternalMessage, EditorSubmitPayload } from '@/chats/composer/editor/editor_types';
import type { ChatTabState } from '@/chats/tabs/tabs_model';
import type {
	WorkflowSessionAdmissionProgress,
	WorkflowSessionAdmissionResult,
} from '@/chats/workflowsession/workflowsession_admission';
import { continuationInputForTurn } from '@/chats/workflowsession/base_attachment_input';
import { selectedSessionTurn } from '@/chats/workflowsession/base_commands';
import { getSessionTurnComposerState } from '@/chats/workflowsession/base_composer_state';
import { sessionConfigurationForMessage, sessionTurnIsActive } from '@/chats/workflowsession/base_projection';
import { WorkflowSessionPreparationError } from '@/chats/workflowsession/workflow_preparation_error';
import { WorkflowSessionAdmissionCoordinator } from '@/chats/workflowsession/workflowsession_admission';
import {
	requireAcceptedWorkflowSessionCommand,
	workflowSessionBaseCommandMeta,
} from '@/chats/workflowsession/workflowsession_commands';
import { buildWorkflowSessionSubmissionIntent } from '@/chats/workflowsession/workflowsession_intent';
import {
	workflowSessionHasActiveForegroundExecution,
	workflowSessionIsClosing,
} from '@/chats/workflowsession/workflowsession_lifecycle';

interface UseSendMessageArgs {
	tabsRef: RefObject<ChatTabState[]>;
	updateTab: (tabId: string, updater: (tab: ChatTabState) => ChatTabState) => void;
	scrollTabToBottomSoon: (tabId: string) => void;
	tabExists: (tabId: string) => boolean;
	inputRefs: RefObject<Map<string, ComposerBoxHandle | null>>;
}

type SessionSubmissionResult = SessionConfiguration | undefined;

function tabHasActiveWork(tab: ChatTabState): boolean {
	return (
		Boolean(tab.pendingAdmission) ||
		Boolean(tab.pendingExecutionID) ||
		sessionTurnIsActive(tab.sessionSnapshot ? selectedSessionTurn(tab.sessionSnapshot, tab.activeTurnID) : undefined) ||
		workflowSessionHasActiveForegroundExecution(tab.workflowSessionSnapshot)
	);
}

export function useSendMessage({
	tabsRef,
	updateTab,
	scrollTabToBottomSoon,
	tabExists,
	inputRefs,
}: UseSendMessageArgs) {
	const coordinatorRef = useRef(new WorkflowSessionAdmissionCoordinator(workflowSessionManagementAPI));
	const buildingRef = useRef(new Set<string>());

	const admissionProgress = useCallback(
		(tabID: string, progress: WorkflowSessionAdmissionProgress) => {
			updateTab(tabID, current => {
				const next: ChatTabState = {
					...current,
					pendingAdmission: progress.pending,
					...(progress.sessionConfirmed && progress.sessionID
						? {
								sessionID: progress.sessionID,
								isPersisted: true,
								composerConfigurationRestored: true,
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

	const refreshAcceptedSnapshot = useCallback(
		async (tabID: string, sessionID: string) => {
			try {
				await workflowSessionManagementAPI.refreshSession(sessionID);
			} catch (error) {
				updateTab(tabID, current => ({
					...current,
					runtimeError: undefined,
					runtimeNotice:
						'The submission was accepted. The latest state could not be refreshed. Reopening or refreshing the view will check it again.',
				}));
				console.warn('Accepted submission snapshot refresh failed:', error);
			}
		},
		[updateTab]
	);

	const acceptAdmission = useCallback(
		async (
			tabID: string,
			result: WorkflowSessionAdmissionResult,
			retainedRetry: boolean
		): Promise<SessionConfiguration> => {
			const receipt = result.receipt;
			updateTab(tabID, current => ({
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
				preparationSummary: undefined,
				runtimeError: undefined,
				runtimeNotice: receipt.pending ? 'Submission accepted. Workflow preparation is continuing.' : undefined,
				isBusy: true,
			}));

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

			await refreshAcceptedSnapshot(tabID, result.sessionID);
			scrollTabToBottomSoon(tabID);
			return result.configuration;
		},
		[inputRefs, refreshAcceptedSnapshot, scrollTabToBottomSoon, updateTab]
	);

	const admissionFailure = useCallback(
		(tabID: string, error: unknown) => {
			updateTab(tabID, current => ({
				...current,
				isBusy: tabHasActiveWork(current),
				...(error instanceof WorkflowSessionPreparationError ? { preparationSummary: error.summary } : {}),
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
			if (tab.isBusy || tab.isHydrating) {
				throw new Error('The current foreground work must settle before another submission.');
			}
			if (!options.model) {
				throw new Error('Select an available Model before submitting.');
			}

			buildingRef.current.add(tabID);
			try {
				const originalConfiguration =
					tab.editingMessageId && tab.sessionSnapshot
						? sessionConfigurationForMessage(tab.sessionSnapshot, tab.editingMessageId)
						: undefined;
				const intent = await buildWorkflowSessionSubmissionIntent(
					{
						...payload,
						sessionConfigurationBaseline: originalConfiguration ?? payload.sessionConfigurationBaseline,
					},
					options
				);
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
		[acceptAdmission, admissionFailure, admissionProgress, tabExists, tabsRef]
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

	const stageContinuationForTab = useCallback(
		async (tabID: string, payload: EditorSubmitPayload, options: UIModelOption): Promise<SessionSubmissionResult> => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === tabID);
			if (!tab) {
				return undefined;
			}
			if (!tab.sessionID || !tab.sessionSnapshot) {
				throw new Error('An existing response is required for continuation input.');
			}
			if (payload.toolOutputs.length > 0) {
				throw new Error('Tool results belong to the existing response and cannot be restaged as composer input.');
			}

			const selected = selectedSessionTurn(tab.sessionSnapshot, tab.activeTurnID);
			if (!selected) {
				throw new Error('The target response is unavailable.');
			}

			const snapshot = await workflowSessionManagementAPI.getTurnSnapshot(selected.id);
			if (snapshot.base.sessionID !== tab.sessionID) {
				throw new Error('The target response does not belong to this conversation.');
			}
			const turn = snapshot.base.turn;
			const state = getSessionTurnComposerState(turn);
			if (!state.canStageContinuationInput) {
				throw new Error('Resolve the current response dependency before staging input.');
			}

			const submission = await buildWorkflowSessionSubmissionIntent(payload, options);
			const unconsumed =
				turn.continuation.revision > (turn.continuation.consumedRevision ?? 0) ? turn.continuation : undefined;
			const continuation = continuationInputForTurn({
				continuation: turn.continuation,
				text: submission.input.message?.text?.trim() ? submission.input.message.text : unconsumed?.text,
				durableAttachments: unconsumed?.attachments,
				durableAppContext: unconsumed?.appContext,
				sourceInput: submission.input.message ?? {},
				defaults: submission.configuration,
			});

			const staged = requireAcceptedWorkflowSessionCommand(
				await workflowSessionManagementAPI.updateContinuationInput({
					meta: workflowSessionBaseCommandMeta(snapshot.base.sessionRevision, turn.revision),
					sessionID: tab.sessionID,
					turnID: turn.id,
					expectedInputRevision: turn.continuation.revision,
					input: continuation,
				}),
				'Stage continuation input'
			);

			await refreshAcceptedSnapshot(tabID, tab.sessionID);
			if (!state.canComposeContinuationInput) {
				return submission.configuration;
			}

			try {
				requireAcceptedWorkflowSessionCommand(
					await workflowSessionManagementAPI.continueTurn({
						meta: workflowSessionBaseCommandMeta(
							staged.baseRevision ?? snapshot.base.sessionRevision,
							staged.turnRevision ?? turn.revision
						),
						sessionID: tab.sessionID,
						turnID: turn.id,
					}),
					'Continue response'
				);
				await refreshAcceptedSnapshot(tabID, tab.sessionID);
				scrollTabToBottomSoon(tabID);
			} catch (error) {
				updateTab(tabID, current => ({
					...current,
					runtimeNotice:
						'Input was accepted and remains staged. The response could not be continued. Continue the existing response rather than adding the same input again.',
					runtimeError: error instanceof Error ? error.message : 'Continuation failed.',
				}));
			}
			return submission.configuration;
		},
		[refreshAcceptedSnapshot, scrollTabToBottomSoon, tabsRef, updateTab]
	);

	const beginEditMessageForTab = useCallback(
		(tabID: string, messageID: string): boolean => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === tabID);
			if (!tab || tab.isBusy || tab.isHydrating || tab.pendingAdmission) {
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
				mcpAppContextUpdates: message.mcpAppContextUpdates,
				toolOutputs: message.uiToolOutputs,
				enabledSkillRefs: message.enabledSkillRefs,
				activeSkillRefs: message.activeSkillRefs,
				workspaceSelection: message.workspaceSelection,
				workflowData: presentation?.invocation?.input,
				workflowDestinationOverrides: presentation?.invocation?.destinationOverrides,
			};
			inputRefs.current.get(tabID)?.loadExternalMessage(external);
			updateTab(tabID, current => ({ ...current, editingMessageId: messageID }));
			return true;
		},
		[inputRefs, tabsRef, updateTab]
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
		beginEditMessageForTab,
		cancelEditingForTab,
	};
}
