import type { RefObject } from 'react';
import { useCallback } from 'react';

import type { UIModelOption } from '@/spec/model';
import type { SessionConfiguration } from '@/spec/session_base';
import type { SessionWorkflowSnapshot } from '@/spec/session_workflow';
import { RoleEnum } from '@/spec/inference';

import { generateTitle } from '@/lib/title_utils';

import { workflowSessionManagementAPI } from '@/apis/baseapi';

import type { ComposerBoxHandle } from '@/chats/composer/composer_box';
import type { EditorExternalMessage, EditorSubmitPayload } from '@/chats/composer/editor/editor_types';
import type { ChatTabState } from '@/chats/tabs/tabs_model';
import { continuationInputForTurn } from '@/chats/workflowsession/base_attachment_input';
import { selectedSessionTurn } from '@/chats/workflowsession/base_commands';
import { getSessionTurnComposerState } from '@/chats/workflowsession/base_composer_state';
import {
	projectSessionSnapshotToConversation,
	sessionConfigurationForMessage,
	sessionTurnIsActive,
} from '@/chats/workflowsession/base_projection';
import {
	requireAcceptedWorkflowSessionCommand,
	workflowExecutionIsActive,
	workflowSessionBaseCommandMeta,
	workflowSessionCommandMeta,
} from '@/chats/workflowsession/workflowsession_commands';
import { buildWorkflowSessionSubmissionIntent } from '@/chats/workflowsession/workflowsession_intent';
import {
	workflowSessionCanAcceptSubmission,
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

export function useSendMessage({
	tabsRef,
	updateTab,
	scrollTabToBottomSoon,
	tabExists,
	inputRefs,
}: UseSendMessageArgs) {
	const refreshAcceptedSnapshot = useCallback(
		async (
			tabId: string,
			sessionID: string,
			preferredTurnID?: string
		): Promise<SessionWorkflowSnapshot | undefined> => {
			try {
				const snapshot = await workflowSessionManagementAPI.getSessionSnapshot(sessionID);
				const baseSnapshot = snapshot.base;
				const selectedTurn = selectedSessionTurn(baseSnapshot, preferredTurnID);
				const foregroundExecution = snapshot.foregroundExecutionID
					? snapshot.workflow.executions.find(execution => execution.id === snapshot.foregroundExecutionID)
					: undefined;
				const foregroundExecutionIsActive = workflowExecutionIsActive(foregroundExecution);

				updateTab(tabId, current => {
					if (
						current.sessionID !== sessionID ||
						(current.workflowSessionSnapshot !== undefined &&
							current.workflowSessionSnapshot.baseEventSequence > snapshot.baseEventSequence &&
							current.workflowSessionSnapshot.workflowEventSequence > snapshot.workflowEventSequence)
					) {
						return current;
					}

					const pendingTurnAcknowledged =
						current.pendingTurnID !== undefined && baseSnapshot.turns.some(turn => turn.id === current.pendingTurnID);
					const pendingExecutionAcknowledged =
						current.pendingExecutionID !== undefined &&
						snapshot.workflow.executions.some(execution => execution.id === current.pendingExecutionID);

					return {
						...current,
						sessionSnapshot: baseSnapshot,
						workflowSessionSnapshot: snapshot,
						conversation: projectSessionSnapshotToConversation(baseSnapshot),
						activeTurnID: selectedTurn?.id,
						sessionLifecycle: snapshot.closing ? 'closing' : 'ready',
						activeExecutionID: snapshot.foregroundExecutionID,
						pendingTurnID: pendingTurnAcknowledged ? undefined : current.pendingTurnID,
						pendingExecutionID: pendingExecutionAcknowledged ? undefined : current.pendingExecutionID,
						isBusy: sessionTurnIsActive(selectedTurn) || foregroundExecutionIsActive,
					};
				});

				return snapshot;
			} catch (error) {
				console.warn('Accepted Session command could not refresh its authoritative snapshot:', error);
				return undefined;
			}
		},
		[updateTab]
	);

	const updateStreamingMessage = useCallback(
		async (tabId: string, payload: EditorSubmitPayload, options: UIModelOption): Promise<SessionSubmissionResult> => {
			if (!tabExists(tabId)) {
				return undefined;
			}

			if (!options.model) {
				throw new Error('Select an available Artifact-backed model before sending.');
			}

			const tab = tabsRef.current.find(candidate => candidate.tabId === tabId);
			if (!tab) {
				return undefined;
			}
			if (
				tab.sessionLifecycle === 'closing' ||
				tab.sessionLifecycle === 'deleted' ||
				tab.sessionLifecycle === 'unavailable'
			) {
				throw new Error('This conversation is unavailable for new messages.');
			}

			try {
				const submission = await buildWorkflowSessionSubmissionIntent(payload, options);

				if (!tab.sessionID) {
					const title = tab.manualTitleLocked
						? tab.conversation.title
						: generateTitle(payload.text || tab.conversation.title).title;
					const created = requireAcceptedWorkflowSessionCommand(
						await workflowSessionManagementAPI.createSession({
							meta: workflowSessionCommandMeta(),
							title,
							defaults: submission.configuration,
							...(submission.workflowSelection
								? {
										workflow: submission.workflowSelection,
									}
								: {}),
						}),
						'Create WorkflowSession'
					);

					if (!created.sessionID) {
						throw new Error('WorkflowSession accepted creation without returning a Session identity.');
					}

					updateTab(tabId, current => ({
						...current,
						sessionID: created.sessionID,
						composerConfigurationRestored: true,
						sessionLifecycle: 'ready',
						isPersisted: true,
					}));

					const submitted = requireAcceptedWorkflowSessionCommand(
						await workflowSessionManagementAPI.submit({
							meta: workflowSessionCommandMeta({
								expectedBaseRevision: created.baseRevision,
								expectedWorkflowRevision: created.workflowRevision,
							}),
							sessionID: created.sessionID,
							input: submission.input,
							configuration: submission.configuration,
							...(submission.bindings ? { bindings: submission.bindings } : {}),
							...(submission.limits ? { limits: submission.limits } : {}),
						}),
						'Submit WorkflowSession work'
					);
					updateTab(tabId, current => ({
						...current,
						activeTurnID: submitted.turnID,
						pendingTurnID: submitted.turnID,
						activeExecutionID: submitted.executionID,
						pendingExecutionID: submitted.executionID,
						isBusy: true,
						runtimeError: undefined,
					}));
					await refreshAcceptedSnapshot(tabId, created.sessionID, submitted.turnID);
					scrollTabToBottomSoon(tabId);
					return submission.configuration;
				}

				const snapshot = await workflowSessionManagementAPI.getSessionSnapshot(tab.sessionID);

				if (!workflowSessionCanAcceptSubmission(snapshot)) {
					throw new Error(
						workflowSessionIsClosing(snapshot)
							? 'This conversation is closing and cannot accept a new message.'
							: 'This conversation is still initializing and cannot accept a new message.'
					);
				}

				if (snapshot.foregroundExecutionID) {
					const foreground = snapshot.workflow.executions.find(
						execution => execution.id === snapshot.foregroundExecutionID
					);
					if (workflowExecutionIsActive(foreground)) {
						throw new Error('This Conversation already has active foreground work.');
					}
				}

				const submitted = requireAcceptedWorkflowSessionCommand(
					await workflowSessionManagementAPI.submit({
						meta: workflowSessionCommandMeta({
							expectedBaseRevision: snapshot.base.session.revision,
							expectedWorkflowRevision: snapshot.workflow.sessionRevision,
							expectedBindingGeneration: snapshot.selection?.generation,
						}),
						sessionID: tab.sessionID,
						input: submission.input,
						configuration: submission.configuration,
						...(submission.workflowSelection ? { workflowSelection: submission.workflowSelection } : {}),
						...(submission.bindings ? { bindings: submission.bindings } : {}),
						...(submission.limits ? { limits: submission.limits } : {}),
					}),
					'Submit WorkflowSession work'
				);
				updateTab(tabId, current => ({
					...current,
					activeTurnID: submitted.turnID,
					pendingTurnID: submitted.turnID,
					activeExecutionID: submitted.executionID,
					pendingExecutionID: submitted.executionID,
					isBusy: true,
					runtimeError: undefined,
				}));
				await refreshAcceptedSnapshot(tabId, tab.sessionID, submitted.turnID);
				scrollTabToBottomSoon(tabId);
				return submission.configuration;
			} catch (submitError) {
				updateTab(tabId, current => ({
					...current,
					isBusy: false,
					pendingTurnID: undefined,
					pendingExecutionID: undefined,
					runtimeError: submitError instanceof Error ? submitError.message : 'WorkflowSession submission failed.',
				}));
				throw submitError;
			}
		},
		[refreshAcceptedSnapshot, scrollTabToBottomSoon, tabExists, tabsRef, updateTab]
	);

	const stageContinuationForTab = useCallback(
		async (tabId: string, payload: EditorSubmitPayload, options: UIModelOption): Promise<SessionSubmissionResult> => {
			const tab = tabsRef.current.find(candidate => candidate.tabId === tabId);

			if (!tab) {
				return undefined;
			}
			if (!options.model) {
				throw new Error('Select an available Artifact-backed model before continuing this Turn.');
			}
			if (!tab.sessionID) {
				throw new Error('A Session is required before continuation input can be staged.');
			}
			if (payload.toolOutputs.length > 0) {
				throw new Error(
					'Tool results are owned by the active Session Turn and cannot be staged from the Composer continuation input.'
				);
			}

			try {
				// Tool execution and wait resolution can advance the revision
				// between the last rendered snapshot and clicking Send.
				const workflowSnapshot = await workflowSessionManagementAPI.getSessionSnapshot(tab.sessionID);
				const snapshot = workflowSnapshot.base;
				const turn = selectedSessionTurn(snapshot, tab.activeTurnID);

				if (!turn) {
					throw new Error('The active Turn is unavailable.');
				}
				const composerState = getSessionTurnComposerState(turn);
				if (!composerState.canStageContinuationInput) {
					throw new Error('This Turn cannot accept continuation input until its current wait is resolved.');
				}

				const submission = await buildWorkflowSessionSubmissionIntent(payload, options);
				const unconsumedContinuation =
					turn.continuation.revision > (turn.continuation.consumedRevision ?? 0) ? turn.continuation : undefined;
				const continuation = continuationInputForTurn({
					continuation: turn.continuation,
					text: submission.input.message?.text?.trim() ? submission.input.message.text : unconsumedContinuation?.text,
					durableAttachments: unconsumedContinuation?.attachments,
					durableAppContext: unconsumedContinuation?.appContext,
					sourceInput: submission.input.message ?? {},
					defaults: submission.configuration,
				});

				const staged = requireAcceptedWorkflowSessionCommand(
					await workflowSessionManagementAPI.updateContinuationInput({
						meta: workflowSessionBaseCommandMeta(snapshot.session.revision, turn.revision),
						sessionID: tab.sessionID,
						turnID: turn.id,
						expectedInputRevision: turn.continuation.revision,
						input: continuation,
					}),
					'Stage continuation input'
				);
				await refreshAcceptedSnapshot(tabId, tab.sessionID, turn.id);

				// A manual Tool batch can accept input before its calls finish.
				// Keep that input staged for "Run Tools and continue" instead
				// of sending a ContinueTurn command that the Runtime must reject.
				if (!composerState.canComposeContinuationInput) {
					updateTab(tabId, current => ({
						...current,
						runtimeError: undefined,
					}));
					return submission.configuration;
				}

				try {
					requireAcceptedWorkflowSessionCommand(
						await workflowSessionManagementAPI.continueTurn({
							meta: workflowSessionBaseCommandMeta(
								staged.baseRevision ?? snapshot.session.revision,
								staged.turnRevision ?? turn.revision
							),
							sessionID: tab.sessionID,
							turnID: turn.id,
						}),
						'Continue Turn'
					);
					await refreshAcceptedSnapshot(tabId, tab.sessionID, turn.id);
				} catch (error) {
					// The draft was accepted into continuation input already.
					// Keeping it in the editor would stage attachments/context
					// a second time when the user retries.
					const refreshed = await workflowSessionManagementAPI.getSessionSnapshot(tab.sessionID).catch(() => undefined);
					updateTab(tabId, current => ({
						...current,
						...(refreshed
							? {
									sessionSnapshot: refreshed.base,
									workflowSessionSnapshot: refreshed,
								}
							: {}),
						runtimeError: `Input was staged, but the Turn could not be continued. Send again to retry. ${
							error instanceof Error ? error.message : ''
						}`.trim(),
					}));
					return submission.configuration;
				}

				updateTab(tabId, current => ({
					...current,
					isBusy: true,
					runtimeError: undefined,
				}));
				scrollTabToBottomSoon(tabId);
				return submission.configuration;
			} catch (error) {
				updateTab(tabId, current => ({
					...current,
					runtimeError:
						error instanceof Error
							? error.message
							: 'The continuation input could not be accepted by the Session Runtime.',
				}));
				throw error;
			}
		},
		[refreshAcceptedSnapshot, scrollTabToBottomSoon, tabsRef, updateTab]
	);

	const sendMessageForTab = useCallback(
		async (tabId: string, payload: EditorSubmitPayload, options: UIModelOption): Promise<SessionSubmissionResult> => {
			const tab = tabsRef.current.find(t => t.tabId === tabId);
			if (!tab) {
				return undefined;
			}
			if (
				tab.sessionLifecycle === 'closing' ||
				tab.sessionLifecycle === 'deleted' ||
				tab.sessionLifecycle === 'unavailable'
			) {
				throw new Error('This conversation is unavailable for new messages.');
			}
			if (tab.isBusy || tab.isHydrating) {
				throw new Error('Wait for the current operation to finish before sending.');
			}

			if (tab.editingMessageId) {
				if (!tab.sessionID || !tab.sessionSnapshot) {
					throw new Error('Edit-and-resend requires an existing Session snapshot.');
				}
				const durableMessage = tab.sessionSnapshot.session.conversation.messages.find(
					message => message.id === tab.editingMessageId
				);
				const existingAttachmentHandles = durableMessage?.attachments ?? [];
				const originalConfiguration = sessionConfigurationForMessage(tab.sessionSnapshot, tab.editingMessageId);
				const workflowSnapshot = await workflowSessionManagementAPI.getSessionSnapshot(tab.sessionID);
				const submission = await buildWorkflowSessionSubmissionIntent(
					{
						...payload,
						existingAttachmentHandles,
						sessionConfigurationBaseline: originalConfiguration ?? payload.sessionConfigurationBaseline,
					},
					options
				);
				const resent = requireAcceptedWorkflowSessionCommand(
					await workflowSessionManagementAPI.submit({
						meta: workflowSessionCommandMeta({
							expectedBaseRevision: workflowSnapshot.base.session.revision,
							expectedWorkflowRevision: workflowSnapshot.workflow.sessionRevision,
							expectedBindingGeneration: workflowSnapshot.selection?.generation,
						}),
						sessionID: tab.sessionID,
						replaceMessageID: tab.editingMessageId,
						input: submission.input,
						configuration: submission.configuration,
						...(submission.workflowSelection ? { workflowSelection: submission.workflowSelection } : {}),
						...(submission.bindings ? { bindings: submission.bindings } : {}),
						...(submission.limits ? { limits: submission.limits } : {}),
						...(payload.carryForwardToolResultIDs?.length
							? {
									carryForwardToolResultIDs: payload.carryForwardToolResultIDs,
								}
							: {}),
					}),
					'Replace and submit WorkflowSession work'
				);
				updateTab(tabId, current => ({
					...current,
					editingMessageId: null,
					activeTurnID: resent.turnID,
					pendingTurnID: resent.turnID,
					activeExecutionID: resent.executionID,
					pendingExecutionID: resent.executionID,
					isBusy: true,
					runtimeError: undefined,
				}));
				await refreshAcceptedSnapshot(tabId, tab.sessionID, resent.turnID);
				scrollTabToBottomSoon(tabId);
				return submission.configuration;
			}

			return updateStreamingMessage(tabId, payload, options);
		},
		[tabsRef, updateStreamingMessage, updateTab, refreshAcceptedSnapshot, scrollTabToBottomSoon]
	);

	const beginEditMessageForTab = useCallback(
		(tabId: string, id: string) => {
			const tab = tabsRef.current.find(t => t.tabId === tabId);
			if (!tab) {
				return false;
			}
			if (tab.isBusy || tab.isHydrating) {
				return false;
			}

			const message = tab.conversation.messages.find(m => m.id === id);
			if (!message) {
				return false;
			}
			if (message.role !== RoleEnum.User) {
				return false;
			}

			const external: EditorExternalMessage = {
				text: message.uiContent ?? '',
				isEditing: true,
				sessionConfiguration: tab.sessionSnapshot
					? sessionConfigurationForMessage(tab.sessionSnapshot, message.id)
					: undefined,
				attachmentHandles: tab.sessionSnapshot?.session.conversation.messages.find(value => value.id === message.id)
					?.attachments,
				toolChoices: message.uiToolChoices,
				toolSelectionIssues: message.uiToolSelectionIssues,
				mcpContext: message.mcpContext,
				mcpAppContextUpdates: message.mcpAppContextUpdates,
				toolOutputs: message.uiToolOutputs,
				enabledSkillRefs: message.enabledSkillRefs,
				activeSkillRefs: message.activeSkillRefs,
				workspaceSelection: message.workspaceSelection,
			};

			inputRefs.current.get(tabId)?.loadExternalMessage(external);
			updateTab(tabId, current => ({ ...current, editingMessageId: id }));
			return true;
		},
		[inputRefs, tabsRef, updateTab]
	);

	const cancelEditingForTab = useCallback(
		(tabId: string) => {
			updateTab(tabId, current => ({ ...current, editingMessageId: null }));
		},
		[updateTab]
	);

	return {
		sendMessageForTab,
		stageContinuationForTab,
		beginEditMessageForTab,
		cancelEditingForTab,
	};
}
