import type { RefObject } from 'react';
import { useCallback } from 'react';

import type { UIModelOption } from '@/spec/model';
import type { SessionConfiguration, SessionSnapshot } from '@/spec/session';
import { RoleEnum } from '@/spec/inference';
import { SessionTurnState } from '@/spec/session_base';

import { generateTitle } from '@/lib/title_utils';

import { sessionManagementAPI } from '@/apis/baseapi';

import type { ComposerBoxHandle } from '@/chats/composer/composer_box';
import type { EditorExternalMessage, EditorSubmitPayload } from '@/chats/composer/editor/editor_types';
import type { ChatTabState } from '@/chats/tabs/tabs_model';
import { continuationInputForTurn } from '@/chats/session/session_attachment_input';
import {
	requireAcceptedSessionCommand,
	selectedSessionTurn,
	sessionCommandMeta,
} from '@/chats/session/session_commands';
import { getSessionTurnComposerState } from '@/chats/session/session_composer_state';
import { buildSessionSubmissionIntent } from '@/chats/session/session_intent';
import {
	projectSessionSnapshotToConversation,
	sessionConfigurationForMessage,
	sessionTurnIsActive,
} from '@/chats/session/session_projection';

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
		async (tabId: string, sessionID: string, preferredTurnID?: string): Promise<SessionSnapshot | undefined> => {
			try {
				const snapshot = await sessionManagementAPI.getSessionSnapshot(sessionID);
				const selectedTurn = selectedSessionTurn(snapshot, preferredTurnID);

				updateTab(tabId, current => {
					if (
						current.sessionID !== sessionID ||
						(current.sessionSnapshot !== undefined && current.sessionSnapshot.sequence > snapshot.sequence)
					) {
						return current;
					}

					const pendingTurnAcknowledged =
						current.pendingTurnID !== undefined && snapshot.turns.some(turn => turn.id === current.pendingTurnID);

					return {
						...current,
						sessionSnapshot: snapshot,
						conversation: projectSessionSnapshotToConversation(snapshot, selectedTurn?.id),
						activeTurnID: selectedTurn?.id,
						pendingTurnID: pendingTurnAcknowledged ? undefined : current.pendingTurnID,
						isBusy: sessionTurnIsActive(selectedTurn),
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

			try {
				const submission = await buildSessionSubmissionIntent(payload, options);

				if (!tab.sessionID) {
					const title = tab.manualTitleLocked
						? tab.conversation.title
						: generateTitle(payload.text || tab.conversation.title).title;
					const created = requireAcceptedSessionCommand(
						await sessionManagementAPI.createSession({
							meta: sessionCommandMeta(),
							title,
							defaults: submission.defaults,
						}),
						'Create Session'
					);

					if (!created.sessionID || created.sessionRevision === undefined) {
						throw new Error('Session Runtime accepted creation without returning a Session identity.');
					}

					updateTab(tabId, current => ({
						...current,
						sessionID: created.sessionID,
						composerConfigurationRestored: true,
						isPersisted: true,
					}));

					const started = requireAcceptedSessionCommand(
						await sessionManagementAPI.startTurn({
							meta: sessionCommandMeta(created.sessionRevision),
							sessionID: created.sessionID,
							input: submission.input,
						}),
						'Start Turn'
					);
					updateTab(tabId, current => ({
						...current,
						activeTurnID: started.turnID,
						pendingTurnID: started.turnID,
						isBusy: true,
						runtimeError: undefined,
					}));
					await refreshAcceptedSnapshot(tabId, created.sessionID, started.turnID);
					scrollTabToBottomSoon(tabId);
					return submission.defaults;
				}

				const snapshot = await sessionManagementAPI.getSessionSnapshot(tab.sessionID);

				if (
					snapshot.turns.some(
						turn =>
							turn.state !== SessionTurnState.Completed &&
							turn.state !== SessionTurnState.Failed &&
							turn.state !== SessionTurnState.Cancelled
					)
				) {
					throw new Error('This Session already has an active Turn.');
				}

				const started = requireAcceptedSessionCommand(
					await sessionManagementAPI.startTurn({
						meta: sessionCommandMeta(snapshot.session.revision),
						sessionID: tab.sessionID,
						input: submission.input,
						defaults: submission.defaults,
					}),
					'Start Turn'
				);
				updateTab(tabId, current => ({
					...current,
					activeTurnID: started.turnID,
					pendingTurnID: started.turnID,
					isBusy: true,
					runtimeError: undefined,
				}));
				await refreshAcceptedSnapshot(tabId, tab.sessionID, started.turnID);
				scrollTabToBottomSoon(tabId);
				return submission.defaults;
			} catch (submitError) {
				updateTab(tabId, current => ({
					...current,
					isBusy: false,
					pendingTurnID: undefined,
					runtimeError: submitError instanceof Error ? submitError.message : 'Session submission failed.',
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
				const snapshot = await sessionManagementAPI.getSessionSnapshot(tab.sessionID);
				const turn = selectedSessionTurn(snapshot, tab.activeTurnID);

				if (!turn) {
					throw new Error('The active Turn is unavailable.');
				}
				const composerState = getSessionTurnComposerState(turn);
				if (!composerState.canStageContinuationInput) {
					throw new Error('This Turn cannot accept continuation input until its current wait is resolved.');
				}

				const submission = await buildSessionSubmissionIntent(payload, options);
				const unconsumedContinuation =
					turn.continuation.revision > (turn.continuation.consumedRevision ?? 0) ? turn.continuation : undefined;
				const continuation = continuationInputForTurn({
					continuation: turn.continuation,
					text: submission.input.text?.trim() ? submission.input.text : unconsumedContinuation?.text,
					durableAttachments: unconsumedContinuation?.attachments,
					durableAppContext: unconsumedContinuation?.appContext,
					sourceInput: submission.input,
					defaults: submission.defaults,
				});

				const staged = requireAcceptedSessionCommand(
					await sessionManagementAPI.updateContinuationInput({
						meta: sessionCommandMeta(snapshot.session.revision, turn.revision),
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
					return submission.defaults;
				}

				try {
					requireAcceptedSessionCommand(
						await sessionManagementAPI.continueTurn({
							meta: sessionCommandMeta(
								staged.sessionRevision ?? snapshot.session.revision,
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
					const refreshed = await sessionManagementAPI.getSessionSnapshot(tab.sessionID).catch(() => undefined);
					updateTab(tabId, current => ({
						...current,
						...(refreshed ? { sessionSnapshot: refreshed } : {}),
						runtimeError: `Input was staged, but the Turn could not be continued. Send again to retry. ${
							error instanceof Error ? error.message : ''
						}`.trim(),
					}));
					return submission.defaults;
				}

				updateTab(tabId, current => ({
					...current,
					isBusy: true,
					runtimeError: undefined,
				}));
				scrollTabToBottomSoon(tabId);
				return submission.defaults;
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
				const submission = await buildSessionSubmissionIntent(
					{
						...payload,
						existingAttachmentHandles,
						sessionConfigurationBaseline: originalConfiguration ?? payload.sessionConfigurationBaseline,
					},
					options
				);
				const resent = requireAcceptedSessionCommand(
					await sessionManagementAPI.editAndResend({
						meta: sessionCommandMeta(tab.sessionSnapshot.session.revision),
						sessionID: tab.sessionID,
						...(tab.activeTurnID ? { turnID: tab.activeTurnID } : {}),
						replaceMessageID: tab.editingMessageId,
						input: submission.input,
						defaults: submission.defaults,
						...(payload.carryForwardToolResultIDs?.length
							? {
									carryForwardToolResultIDs: payload.carryForwardToolResultIDs,
								}
							: {}),
					}),
					'Edit and resend Turn'
				);
				updateTab(tabId, current => ({
					...current,
					editingMessageId: null,
					activeTurnID: resent.turnID,
					pendingTurnID: resent.turnID,
					isBusy: true,
					runtimeError: undefined,
				}));
				await refreshAcceptedSnapshot(tabId, tab.sessionID, resent.turnID);
				scrollTabToBottomSoon(tabId);
				return submission.defaults;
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
