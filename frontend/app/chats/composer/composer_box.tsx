import {
	forwardRef,
	memo,
	useCallback,
	useEffect,
	useImperativeHandle,
	useLayoutEffect,
	useRef,
	useState,
} from 'react';

import type { ArtifactRef } from '@/spec/artifact';
import type { AttachmentsDroppedPayload } from '@/spec/attachment';
import type { Continuation, SessionConfiguration } from '@/spec/session/base';
import type { SessionID } from '@/spec/session/base_core';
import type { UIRestorableConversationContext } from '@/spec/session/ui_conversation';
import type { UIMCPAppModelContextUpdate } from '@/spec/session/ui_mcp';
import type { UIModelOption } from '@/spec/session/ui_model';
import type { UIToolCall, UIToolOutput, UIToolStoreChoice } from '@/spec/session/ui_tool';
import type { WorkflowSelectionRequest } from '@/spec/session/workflow_base';
import { UIModelSelectionSource } from '@/spec/session/ui_model';
import { UIWorkflowInputOrigin, UIWorkflowSessionPreferenceScope } from '@/spec/session/ui_workflow';
import { SkillSessionSyncMode } from '@/spec/skill';

import type { ShortcutConfig } from '@/lib/keyboard_shortcuts';

import { normalizeSkillRefs } from '@/apis/skill_management';

import type { EditorAreaHandle } from '@/chats/composer/editor/editor_area';
import type { EditorExternalMessage, EditorSubmitPayload } from '@/chats/composer/editor/editor_types';
import type { AgentInstructionSourceDeclaration } from '@/chats/composer/skills/use_agent_system_prompt';
import type { ChatWorkflowStarter } from '@/chats/conversation/starter_intent';
import type { WorkflowSessionDraftSnapshot } from '@/chats/workflowsession/workflowsession_draft';
import type { WorkflowManualWorkItem } from '@/chats/workflowsession/workflowsession_lifecycle';
import type { WorkflowSessionComposerViewDraft } from '@/chats/workflowsession/workflowsession_view_state';
import { useAgentManager } from '@/chats/composer/agents/use_agent_manager';
import { EditorArea } from '@/chats/composer/editor/editor_area';
import { ContextBar } from '@/chats/composer/editor/editor_context_bar';
import { useComposerContextState } from '@/chats/composer/editor/use_editor_context_state';
import { RestoreRequestGuard } from '@/chats/composer/restore_request_guard';
import { useAgentSystemPrompt } from '@/chats/composer/skills/use_agent_system_prompt';
import { sessionInvocationModelOverrideFromComposer } from '@/chats/workflowsession/base_intent';
import { WorkflowAdditionalInputModal } from '@/chats/workflowsession/workflow_additional_input_modal';
import { WorkflowDestinationOverridesModal } from '@/chats/workflowsession/workflow_destination_overrides_modal';
import { workflowInputJSON, workflowSelectionKey } from '@/chats/workflowsession/workflow_input';
import { WorkflowLimitsModal } from '@/chats/workflowsession/workflow_limits_modal';
import { WorkflowParticipantTargetsModal } from '@/chats/workflowsession/workflow_participant_targets_modal';
import { useWorkflowSessionDraft } from '@/chats/workflowsession/workflowsession_draft';
import {
	readWorkflowSessionComposerViewDraft,
	writeWorkflowSessionComposerViewDraft,
} from '@/chats/workflowsession/workflowsession_view_state';

function editorDraftForViewRestore(draft: WorkflowSessionComposerViewDraft): EditorExternalMessage {
	return {
		...(draft.editorDraft ? structuredClone(draft.editorDraft) : {}),
		text: draft.text,
	};
}

function hasUnsubmittedComposerDraft(
	editorDraft: EditorExternalMessage | undefined,
	workflowDraft: WorkflowSessionDraftSnapshot
): boolean {
	return Boolean(
		editorDraft?.text.trim() ||
		(editorDraft?.attachments?.length ?? 0) > 0 ||
		(editorDraft?.attachmentHandles?.length ?? 0) > 0 ||
		(editorDraft?.toolChoices?.length ?? 0) > 0 ||
		(editorDraft?.toolSelectionIssues?.length ?? 0) > 0 ||
		(editorDraft?.mcpContext?.servers?.length ?? 0) > 0 ||
		(editorDraft?.mcpContext?.resources?.length ?? 0) > 0 ||
		(editorDraft?.mcpContext?.resourceTemplates?.length ?? 0) > 0 ||
		(editorDraft?.mcpContext?.prompts?.length ?? 0) > 0 ||
		(editorDraft?.mcpAppContextUpdates?.length ?? 0) > 0 ||
		(editorDraft?.toolOutputs?.length ?? 0) > 0 ||
		(editorDraft?.enabledSkillRefs?.length ?? 0) > 0 ||
		(editorDraft?.activeSkillRefs?.length ?? 0) > 0 ||
		editorDraft?.workspaceSelection ||
		editorDraft?.workflowResultSource ||
		Object.keys(editorDraft?.workflowAttachmentRoutes ?? {}).length > 0 ||
		workflowDraft.selectionChanged ||
		workflowDraft.data !== undefined ||
		workflowDraft.rawData.trim() ||
		workflowDraft.destinationOverrides.length > 0 ||
		workflowDraft.limits
	);
}

export interface ComposerBoxHandle {
	getUIModelOption(): UIModelOption;
	focus(): void;
	resetEditor(): void;
	resetForNewConversation(): Promise<void>;
	openTemplateMenu(): void;
	openToolMenu(): void;
	openAttachmentMenu(): void;
	openSystemPromptMenu(): void;
	openSkillsMenu(): void;
	openMCPMenu(): void;
	openWorkspaceMenu(): void;
	loadWorkflowStarter(starter: ChatWorkflowStarter): Promise<boolean>;
	loadExternalMessage(message: EditorExternalMessage): void;
	setConversationToolsFromChoices(tools: UIToolStoreChoice[]): void;
	setWebSearchFromChoices(tools: UIToolStoreChoice[]): void;
	appendMCPAppContextUpdate(update: UIMCPAppModelContextUpdate): void;
	applyAttachmentsDrop(payload: AttachmentsDroppedPayload): void;
	setSkillStateFromMessage(
		enabledRefs: ArtifactRef[],
		activeRefs: ArtifactRef[],
		options?: {
			syncSession?: SkillSessionSyncMode;
			forceResetSession?: boolean;
		}
	): void;
	restoreConversationContext(context: UIRestorableConversationContext): void;
	restoreSessionConfiguration(configuration: SessionConfiguration): Promise<void>;
	acknowledgeRetainedSubmission(configuration: SessionConfiguration, draftIdentity: string): boolean;
}

interface ComposerBoxProps {
	onSend: (message: EditorSubmitPayload, options: UIModelOption) => Promise<SessionConfiguration | undefined>;
	isActive: boolean;
	isBusy: boolean;
	tabID: string;
	isVisible: boolean;
	isGenerating: boolean;
	allowContinuationInput?: boolean;
	continuationCanContinue?: boolean;
	acceptedContinuation?: Continuation;
	isAdmissionClosed?: boolean;
	isHydrating: boolean;
	hasPendingAdmission?: boolean;
	onContinueAcceptedContinuation?: () => void;
	shortcutConfig: ShortcutConfig;
	editingMessageId: string | null;
	onCancelEditing: () => void;
	showPendingToolControls: boolean;
	canContinueWithoutDraft: boolean;
	onExecutePendingTurnTools: (continueTurn: boolean) => void;
	sessionToolCalls: UIToolCall[];
	sessionToolOutputs: UIToolOutput[];
	onRunSessionToolCall: (call: UIToolCall) => void;
	onRetrySessionToolCall: (call: UIToolCall) => void;
	onSkipSessionToolCall: (call: UIToolCall) => void;
	stagedAppContextUpdateCount: number;
	onDiscardStagedAppContext: () => void;
	reviewItemCount: number;
	onOpenReview: () => void;
	workflowManualItems: WorkflowManualWorkItem[];
	onExecuteWorkflowWorkItem: (item: WorkflowManualWorkItem) => void;
	onRetryWorkflowWorkItem: (item: WorkflowManualWorkItem) => void;
	workflowSelection?: WorkflowSelectionRequest;
	sessionID?: SessionID;
	onSelectWorkflow?: (selection: WorkflowSelectionRequest) => Promise<boolean>;
}

export const ComposerBox = memo(
	forwardRef<ComposerBoxHandle, ComposerBoxProps>(function ComposerBox(
		{
			onSend,
			isBusy,
			isActive,
			tabID,
			isVisible,
			isGenerating,
			allowContinuationInput = false,
			continuationCanContinue = false,
			acceptedContinuation,
			isAdmissionClosed = false,
			isHydrating,
			hasPendingAdmission = false,
			onContinueAcceptedContinuation,
			shortcutConfig,
			editingMessageId,
			onCancelEditing,
			showPendingToolControls,
			canContinueWithoutDraft,
			onExecutePendingTurnTools,
			sessionToolCalls,
			sessionToolOutputs,
			onRunSessionToolCall,
			onRetrySessionToolCall,
			onSkipSessionToolCall,
			stagedAppContextUpdateCount,
			onDiscardStagedAppContext,
			reviewItemCount,
			onOpenReview,
			workflowManualItems,
			onExecuteWorkflowWorkItem,
			onRetryWorkflowWorkItem,
			workflowSelection,
			sessionID,
			onSelectWorkflow,
		},
		ref
	) {
		const editorAreaRef = useRef<EditorAreaHandle>(null);
		const sessionConfigurationBaselineRef = useRef<SessionConfiguration | undefined>(undefined);
		const preEditConfigurationRef = useRef<SessionConfiguration | undefined>(undefined);
		const preEditWorkflowDraftRef = useRef<WorkflowSessionDraftSnapshot | undefined>(undefined);
		const preEditEditorDraftRef = useRef<EditorExternalMessage | undefined>(undefined);
		const restoredViewDraftKeyRef = useRef<string | undefined>(undefined);
		const restoreGuardRef = useRef(new RestoreRequestGuard());
		const composerContext = useComposerContextState();
		const [draftText, setDraftText] = useState('');
		const [editorDraftRevision, setEditorDraftRevision] = useState(0);
		const [preferenceScope, setPreferenceScope] = useState(UIWorkflowSessionPreferenceScope.Execution);
		const [participantTargetsOpen, setParticipantTargetsOpen] = useState(false);
		const [destinationOverridesOpen, setDestinationOverridesOpen] = useState(false);
		const [limitsOpen, setLimitsOpen] = useState(false);
		const systemPrompt = useAgentSystemPrompt({
			// Workflow-owned business input is local composer state. It is not
			// persisted until Submit durably admits an Execution.
			modelDefaultPrompt: composerContext.selectedModel.systemPrompt,
			modelOptionsLoaded: composerContext.modelOptionsLoaded,
		});

		const applyAgentUserMessageStarter = useCallback((text: string): boolean => {
			return editorAreaRef.current?.setDraftTextIfEmpty(text) ?? false;
		}, []);

		const replaceAgentInstructionSources = useCallback(
			(sources: AgentInstructionSourceDeclaration[]) => {
				systemPrompt.replaceAgentInstructionSources(sources);
			},
			[systemPrompt]
		);

		const clearAgentInstructionSources = useCallback(() => {
			systemPrompt.clearAgentInstructionSources();
		}, [systemPrompt]);

		const setAgentInstructionSourceSelected = useCallback(
			(occurrencePath: string, selected: boolean) => {
				systemPrompt.setAgentInstructionSourceSelected(occurrencePath, selected);
			},
			[systemPrompt]
		);

		const workflowDraft = useWorkflowSessionDraft(workflowSelection, draftText, sessionID);
		const restoreWorkflowDraftSnapshot = workflowDraft.restoreSnapshot;
		const viewDraftKey = `${tabID}:${sessionID ?? ''}`;
		const [viewDraftReadyKey, setViewDraftReadyKey] = useState('');
		const [viewDraftRestore, setViewDraftRestore] = useState<{
			key: string;
			draft?: WorkflowSessionComposerViewDraft;
		}>({ key: '' });
		const viewDraftRestoreKey = viewDraftRestore.key;

		useEffect(() => {
			if (isHydrating || viewDraftRestoreKey === viewDraftKey) {
				return;
			}

			const saved = readWorkflowSessionComposerViewDraft(tabID, sessionID);
			// oxlint-disable-next-line react-you-might-not-need-an-effect/no-derived-state
			setViewDraftRestore({ key: viewDraftKey, draft: saved });
			// oxlint-disable-next-line react-you-might-not-need-an-effect/no-derived-state
			setViewDraftReadyKey(viewDraftKey);

			if (saved) {
				// oxlint-disable-next-line react-you-might-not-need-an-effect/no-derived-state
				setPreferenceScope(saved.preferenceScope);
			}
		}, [isHydrating, sessionID, tabID, viewDraftKey, viewDraftRestoreKey]);

		useLayoutEffect(() => {
			if (isHydrating || viewDraftRestore.key !== viewDraftKey || restoredViewDraftKeyRef.current === viewDraftKey) {
				return;
			}

			restoredViewDraftKeyRef.current = viewDraftKey;
			const saved = viewDraftRestore.draft;
			if (!saved) {
				return;
			}

			restoreWorkflowDraftSnapshot({
				selection: saved.selection,
				data: saved.data,
				selectionChanged:
					saved.selectionChanged ??
					(saved.selection !== undefined &&
						workflowSelectionKey(saved.selection) !== workflowSelectionKey(workflowSelection)),
				rawData: saved.rawData,
				origin: saved.data === undefined ? UIWorkflowInputOrigin.Omitted : UIWorkflowInputOrigin.Edited,
				destinationOverrides: saved.destinationOverrides,
				limits: saved.limits,
			});
			editorAreaRef.current?.restoreDraft(editorDraftForViewRestore(saved));
		}, [isHydrating, restoreWorkflowDraftSnapshot, viewDraftKey, viewDraftRestore, workflowSelection]);

		useEffect(() => {
			if (viewDraftReadyKey !== viewDraftKey || isHydrating || editingMessageId) {
				return;
			}

			const frame = window.requestAnimationFrame(() => {
				const editorDraft = editorAreaRef.current?.captureDraft();
				if (!editorDraft) {
					return;
				}

				const snapshot = workflowDraft.captureSnapshot();
				writeWorkflowSessionComposerViewDraft({
					tabID,
					sessionID,
					text: draftText,
					editorDraft: {
						...editorDraft,
						text: draftText,
					},
					selectionChanged: snapshot.selectionChanged,
					selection: snapshot.selection,
					data: snapshot.data,
					rawData: snapshot.rawData,
					destinationOverrides: snapshot.destinationOverrides,
					limits: snapshot.limits,
					preferenceScope,
					updatedAt: '',
				});
			});

			return () => {
				window.cancelAnimationFrame(frame);
			};
		}, [
			draftText,
			editingMessageId,
			editorDraftRevision,
			isHydrating,
			preferenceScope,
			sessionID,
			tabID,
			viewDraftKey,
			viewDraftReadyKey,
			workflowDraft,
		]);

		const agent = useAgentManager(composerContext, {
			automaticDefault: false,
			applyUserMessageStarter: applyAgentUserMessageStarter,
			replaceAgentInstructionSources,
			clearAgentInstructionSources,
			setAgentInstructionSourceSelected,
		});

		const workflowAgentSelection = workflowDraft.agentBinding?.effective?.selection;
		const workflowAgentSelectionKey = JSON.stringify(workflowAgentSelection ?? null);

		useEffect(() => {
			const explicitModel =
				composerContext.modelSelectionSource === UIModelSelectionSource.Session
					? composerContext.modelOptions.model
					: undefined;
			void agent.restoreSelectedAgent(
				workflowAgentSelection,
				explicitModel ? UIModelSelectionSource.Session : UIModelSelectionSource.Agent,
				{
					...sessionConfigurationBaselineRef.current,
					model: explicitModel ? { ...explicitModel } : undefined,
				}
			);
			// Only a binding change or completion of Agent catalog loading
			// restores this inherited preview. Ordinary composer edits do not.
			// oxlint-disable-next-line react/exhaustive-deps
		}, [agent.loading, workflowAgentSelectionKey]);

		const restoreComposerConfiguration = useCallback(
			async (configuration: SessionConfiguration) => {
				const restoreGeneration = restoreGuardRef.current.begin();
				composerContext.restoreSessionConfiguration(configuration);
				systemPrompt.restoreSessionConfiguration(configuration);

				await agent.restoreSelectedAgent(
					workflowDraft.agentBinding?.effective?.selection,
					configuration.model ? UIModelSelectionSource.Session : UIModelSelectionSource.Agent,
					configuration
				);
				return restoreGuardRef.current.isCurrent(restoreGeneration);
			},
			[agent, composerContext, systemPrompt, workflowDraft.agentBinding]
		);

		const loadExternalMessage = useCallback(
			(message: EditorExternalMessage) => {
				if (message.isEditing && message.sessionConfiguration) {
					if (!preEditWorkflowDraftRef.current) {
						preEditWorkflowDraftRef.current = workflowDraft.captureSnapshot();
					}
					if (!preEditEditorDraftRef.current) {
						preEditEditorDraftRef.current = editorAreaRef.current?.captureDraft();
					}
					if (!preEditConfigurationRef.current && sessionConfigurationBaselineRef.current) {
						preEditConfigurationRef.current = structuredClone(sessionConfigurationBaselineRef.current);
					}

					sessionConfigurationBaselineRef.current = structuredClone(message.sessionConfiguration);
					void restoreComposerConfiguration(message.sessionConfiguration).catch((error: unknown) => {
						console.error('Failed to restore Composer state for edit:', error);
					});
				}

				if (!message.isEditing && message.sessionConfiguration) {
					sessionConfigurationBaselineRef.current = structuredClone(message.sessionConfiguration);
					void restoreComposerConfiguration(message.sessionConfiguration).catch((error: unknown) => {
						console.error('Failed to restore Composer state for execution reuse:', error);
					});
				}

				editorAreaRef.current?.loadExternalMessage(message);

				if (message.isEditing) {
					workflowDraft.restoreData(message.workflowData);
					workflowDraft.restoreDestinationOverrides(message.workflowDestinationOverrides ?? []);
					workflowDraft.setLimits(message.workflowLimits);
				} else if (message.workflowSelection || message.workflowData !== undefined) {
					workflowDraft.restoreSnapshot({
						selection: message.workflowSelection,
						data: message.workflowData,
						selectionChanged:
							message.workflowSelection !== undefined &&
							workflowSelectionKey(message.workflowSelection) !== workflowSelectionKey(workflowSelection),
						rawData: workflowInputJSON(message.workflowData),
						origin: message.workflowData === undefined ? UIWorkflowInputOrigin.Omitted : UIWorkflowInputOrigin.Edited,
						destinationOverrides: message.workflowDestinationOverrides ?? [],
						limits: message.workflowLimits,
					});
				}
			},
			[restoreComposerConfiguration, workflowDraft, workflowSelection]
		);

		const cancelEditingAndRestoreComposer = useCallback(() => {
			const previous = preEditConfigurationRef.current;
			preEditConfigurationRef.current = undefined;
			const workflowSnapshot = preEditWorkflowDraftRef.current;
			const editorSnapshot = preEditEditorDraftRef.current;
			preEditWorkflowDraftRef.current = undefined;
			preEditEditorDraftRef.current = undefined;

			if (workflowSnapshot) {
				workflowDraft.restoreSnapshot(workflowSnapshot);
			}
			if (editorSnapshot) {
				editorAreaRef.current?.restoreDraft(editorSnapshot);
			}

			if (previous) {
				sessionConfigurationBaselineRef.current = structuredClone(previous);
				void restoreComposerConfiguration(previous).catch((error: unknown) => {
					console.error('Failed to restore Composer state after edit cancellation:', error);
				});
			}

			onCancelEditing();
		}, [onCancelEditing, restoreComposerConfiguration, workflowDraft]);

		const resetComposerState = useCallback(() => {
			restoreGuardRef.current.invalidate();
			preEditConfigurationRef.current = undefined;
			agent.clearAgentTracking();
			sessionConfigurationBaselineRef.current = undefined;
			workflowDraft.reset();
			preEditWorkflowDraftRef.current = undefined;
			preEditEditorDraftRef.current = undefined;
			setPreferenceScope(UIWorkflowSessionPreferenceScope.Execution);
			setParticipantTargetsOpen(false);
			setDestinationOverridesOpen(false);
			setLimitsOpen(false);

			const editor = editorAreaRef.current;
			editor?.resetEditor();
			editor?.setConversationToolsFromChoices([]);
			editor?.setWebSearchFromChoices([]);
			editor?.setToolSelectionIssues([]);
			editor?.clearMCPContext();
			editor?.clearWorkspace();
			editor?.setSkillStateFromMessage([], [], {
				syncSession: SkillSessionSyncMode.None,
				forceResetSession: true,
			});

			const model = composerContext.resetForNewConversation();
			systemPrompt.resetForNewConversation(model.systemPrompt);
		}, [agent, composerContext, systemPrompt, workflowDraft]);

		const resetForNewConversation = useCallback(async () => {
			resetComposerState();
		}, [resetComposerState]);

		const handleSubmit = useCallback(
			async (payload: EditorSubmitPayload): Promise<void> => {
				if (isAdmissionClosed) {
					throw new Error('This conversation is closing or unavailable for new messages.');
				}

				if (!allowContinuationInput && workflowDraft.inputControl.blocksSubmission) {
					throw new Error(workflowDraft.inputControl.accessibleLabel);
				}

				const nonSessionSkillRefs = normalizeSkillRefs([...(payload.nonSessionSkillRefs ?? [])]);
				const workflowData = allowContinuationInput ? undefined : workflowDraft.dataForSubmission(payload.text);
				const selectedWorkflowAgentBinding = workflowDraft.agentBinding;
				const agentSelection = selectedWorkflowAgentBinding?.effective?.selection;
				const bindings = {
					...workflowDraft.selection?.bindings,
					...payload.workflowBindings,
				};
				const destinationOverrides = workflowDraft.destinationOverrides;

				const acceptedConfiguration = await onSend(
					{
						...payload,
						sessionConfigurationBaseline: sessionConfigurationBaselineRef.current
							? structuredClone(sessionConfigurationBaselineRef.current)
							: undefined,
						...(nonSessionSkillRefs.length > 0 ? { nonSessionSkillRefs } : {}),
						...(agentSelection && agent.capabilityExclusions.length > 0
							? {
									agentCapabilityExclusions: agent.capabilityExclusions,
								}
							: {}),
						...(agentSelection && agent.releasedCapabilityExclusionKeys.length > 0
							? {
									agentCapabilityInclusionKeys: agent.releasedCapabilityExclusionKeys,
								}
							: {}),
						...(agentSelection && agent.agentSkillActivityOverrides.length > 0
							? {
									agentSkillActivityOverrides: agent.agentSkillActivityOverrides,
								}
							: {}),
						...(agentSelection && agent.releasedAgentSkillActivityOverrideKeys.length > 0
							? {
									agentSkillActivityInclusionKeys: agent.releasedAgentSkillActivityOverrideKeys,
								}
							: {}),
						...(workflowDraft.submissionSelection ? { workflowSelection: workflowDraft.submissionSelection } : {}),
						...(workflowData === undefined
							? {}
							: {
									workflowData,
								}),
						modelSelectionSource: composerContext.modelSelectionSource,
						preferenceScope,
						workflowLimits: allowContinuationInput ? undefined : workflowDraft.limits,
						workflowDisplayName: workflowDraft.selectedOption?.displayName,
						...(Object.keys(bindings).length > 0 ? { workflowBindings: bindings } : {}),
						...(destinationOverrides.length > 0 ? { workflowDestinationOverrides: destinationOverrides } : {}),
					},
					composerContext.modelOptions
				);

				if (!acceptedConfiguration) {
					// Resolving without acceptance makes EditorArea clear a
					// draft which was never submitted.
					throw new Error('The message was not accepted. Your draft has been kept.');
				}

				const submittedDraftIsCurrent = editorAreaRef.current?.isDraftUnchanged(payload.draftIdentity) ?? false;

				sessionConfigurationBaselineRef.current = structuredClone(acceptedConfiguration);
				preEditConfigurationRef.current = undefined;
				if (!allowContinuationInput && submittedDraftIsCurrent) {
					workflowDraft.clearSubmissionDraft();
				}
				if (submittedDraftIsCurrent) {
					agent.acknowledgeAgentSelectionPinRefresh();
				}
			},
			[
				agent,
				allowContinuationInput,
				composerContext.modelOptions,
				composerContext.modelSelectionSource,
				isAdmissionClosed,
				onSend,
				workflowDraft,
				preferenceScope,
			]
		);

		useImperativeHandle(
			ref,
			() => ({
				getUIModelOption: () => composerContext.modelOptions,
				focus: () => editorAreaRef.current?.focus(),
				resetEditor: () => editorAreaRef.current?.resetEditor(),
				resetForNewConversation,
				openTemplateMenu: () => editorAreaRef.current?.openTemplateMenu(),
				openToolMenu: () => editorAreaRef.current?.openToolMenu(),
				openAttachmentMenu: () => editorAreaRef.current?.openAttachmentMenu(),
				openSystemPromptMenu: () => editorAreaRef.current?.openSystemPromptMenu(),
				openSkillsMenu: () => editorAreaRef.current?.openSkillsMenu(),
				openMCPMenu: () => editorAreaRef.current?.openMCPMenu(),
				openWorkspaceMenu: () => editorAreaRef.current?.openWorkspaceMenu(),
				loadWorkflowStarter: async starter => {
					resetComposerState();
					editorAreaRef.current?.setDraftText(starter.draft ?? '');

					if (!starter.workflowID && !starter.agent) {
						return true;
					}

					return workflowDraft.selectWorkflowByArtifactID(starter.workflowID ?? '', starter.agent);
				},
				loadExternalMessage,
				setConversationToolsFromChoices: tools => editorAreaRef.current?.setConversationToolsFromChoices(tools),
				setWebSearchFromChoices: tools => editorAreaRef.current?.setWebSearchFromChoices(tools),
				appendMCPAppContextUpdate: update => editorAreaRef.current?.appendMCPAppContextUpdate(update),
				applyAttachmentsDrop: payload => editorAreaRef.current?.applyAttachmentsDrop(payload),
				setSkillStateFromMessage: (enabled, active, options) =>
					editorAreaRef.current?.setSkillStateFromMessage(enabled, active, options),
				restoreConversationContext: context => {
					agent.clearAgentTracking();
					restoreGuardRef.current.invalidate();
					preEditConfigurationRef.current = undefined;
					preEditWorkflowDraftRef.current = undefined;
					preEditEditorDraftRef.current = undefined;

					const model = composerContext.restoreConversationContext(context);
					systemPrompt.restoreConversationContext(model?.systemPrompt ?? '', context.modelParam);

					const editor = editorAreaRef.current;
					editor?.setConversationToolsFromChoices(context.toolChoices);
					editor?.setWebSearchFromChoices(context.webSearchChoices);
					editor?.setToolSelectionIssues(context.toolSelectionIssues ?? []);
					editor?.setMCPContextFromMessage(context.mcpContext);
					editor?.setMCPAppContextUpdatesFromMessage(context.mcpAppContextUpdates);
					editor?.setSkillStateFromMessage(context.enabledSkillRefs, context.activeSkillRefs, {
						syncSession: SkillSessionSyncMode.None,
						forceResetSession: true,
					});
					editor?.setWorkspaceSelectionFromMessage(context.workspaceSelection, false);

					// Preserve restored conversation state while retaining the
					// Base/default Agent as the visible tracked selection.
					void agent.trackDefaultAgentWithoutApplying();
				},
				restoreSessionConfiguration: async configuration => {
					const editor = editorAreaRef.current;
					const retainedEditorDraft = editor?.captureDraft();
					const retainedWorkflowDraft = workflowDraft.captureSnapshot();
					const restoreLocalDraft = hasUnsubmittedComposerDraft(retainedEditorDraft, retainedWorkflowDraft);

					editor?.resetEditor();
					sessionConfigurationBaselineRef.current = structuredClone(configuration);
					preEditConfigurationRef.current = undefined;

					const restored = await restoreComposerConfiguration(configuration);
					if (!restored) {
						return;
					}
					await editor?.restoreSessionConfiguration(configuration);

					if (restoreLocalDraft && retainedEditorDraft) {
						workflowDraft.restoreSnapshot(retainedWorkflowDraft);
						editor?.restoreDraft(retainedEditorDraft);
					}
				},
				acknowledgeRetainedSubmission: (configuration, draftIdentity) => {
					sessionConfigurationBaselineRef.current = structuredClone(configuration);
					preEditConfigurationRef.current = undefined;
					const cleared = editorAreaRef.current?.acknowledgeSubmission(draftIdentity) ?? false;
					if (cleared) {
						agent.acknowledgeAgentSelectionPinRefresh();
					}
					return cleared;
				},
			}),
			[
				agent,
				composerContext,
				loadExternalMessage,
				resetForNewConversation,
				resetComposerState,
				restoreComposerConfiguration,
				systemPrompt,
				workflowDraft,
			]
		);
		const preparationKey = JSON.stringify({
			model: composerContext.modelOptions.model,
			requestPatch: composerContext.modelOptions.requestPatch,
			modelSource: composerContext.modelSelectionSource,
			history: composerContext.includePreviousMessages,
			agent: workflowDraft.agentBinding ? agent.selectedAgentKey : undefined,
			agentRevision: workflowDraft.agentBinding ? agent.selectedAgent?.agent.revision : undefined,
			agentExclusions: workflowDraft.agentBinding ? agent.capabilityExclusions : [],
			agentActivity: workflowDraft.agentBinding ? agent.agentSkillActivityOverrides : [],
			workflow: workflowDraft.selection,
			workflowInput: workflowDraft.rawData,
			destinationOverrides: workflowDraft.destinationOverrides,
			limits: workflowDraft.limits,
			preferenceScope,
		});
		const participantTargetCount =
			workflowDraft.entry?.bindings.filter(binding => binding.allowReplacement).length ?? 0;
		const destinationInvocationConfiguration = sessionInvocationModelOverrideFromComposer(
			composerContext.modelOptions,
			systemPrompt.includeModelDefault
		);

		return (
			<div className="bg-base-200 flex w-full min-w-0 flex-col overflow-hidden">
				<div className="shrink-0">
					<ContextBar
						context={composerContext}
						agent={agent}
						workflowDraft={workflowDraft}
						onSelectWorkflow={onSelectWorkflow}
						onOpenWorkflowBindings={() => {
							setParticipantTargetsOpen(true);
						}}
					/>
					<div className="text-base-content/70 flex flex-wrap items-center justify-between gap-2 px-4 py-1 text-xs">
						<div className="flex flex-wrap items-center gap-2">
							<span>
								{allowContinuationInput
									? 'Settings for the next response operation'
									: 'Shared settings for the next execution'}
							</span>
							{!allowContinuationInput && participantTargetCount > 0 ? (
								<button
									type="button"
									className="btn btn-ghost btn-xs rounded-lg"
									disabled={isHydrating || isAdmissionClosed || hasPendingAdmission}
									onClick={() => {
										setParticipantTargetsOpen(true);
									}}
								>
									Workflow bindings ({participantTargetCount})
								</button>
							) : null}
							{!allowContinuationInput && workflowDraft.selection ? (
								<button
									type="button"
									className="btn btn-ghost btn-xs rounded-lg"
									disabled={isHydrating || isAdmissionClosed || hasPendingAdmission}
									onClick={() => {
										setDestinationOverridesOpen(true);
									}}
								>
									Execution destinations
								</button>
							) : null}
							{!allowContinuationInput ? (
								<button
									type="button"
									className="btn btn-ghost btn-xs rounded-lg"
									disabled={isHydrating || isAdmissionClosed || hasPendingAdmission}
									onClick={() => {
										setLimitsOpen(true);
									}}
								>
									Execution limits{workflowDraft.limits ? ' · Edited' : ''}
								</button>
							) : null}
						</div>
						<label className="flex items-center gap-2">
							<input
								type="checkbox"
								className="checkbox checkbox-xs"
								checked={preferenceScope === UIWorkflowSessionPreferenceScope.Session}
								disabled={isHydrating || isAdmissionClosed || hasPendingAdmission}
								onChange={event => {
									setPreferenceScope(
										event.currentTarget.checked
											? UIWorkflowSessionPreferenceScope.Session
											: UIWorkflowSessionPreferenceScope.Execution
									);
								}}
							/>
							<span>Use shared settings as conversation defaults</span>
						</label>
					</div>
				</div>

				<EditorArea
					ref={editorAreaRef}
					isGenerating={isGenerating}
					isActive={isActive}
					isVisible={isVisible}
					agentManager={workflowDraft.agentBinding ? agent : undefined}
					submissionMode={allowContinuationInput ? 'continuation' : 'message'}
					continuationCanContinue={continuationCanContinue}
					isInputLocked={isHydrating || isAdmissionClosed}
					preparationKey={preparationKey}
					submissionBlockedReason={
						hasPendingAdmission
							? 'A submission needs confirmation. Retry the original submission.'
							: isBusy && !allowContinuationInput
								? 'The current foreground execution must settle before another submission.'
								: undefined
					}
					onDraftTextChange={setDraftText}
					onDraftStateChange={() => {
						setEditorDraftRevision(previous => previous + 1);
					}}
					currentProviderSDKType={composerContext.modelOptions.providerSDKType}
					shortcutConfig={shortcutConfig}
					onSubmit={handleSubmit}
					editingMessageId={editingMessageId}
					cancelEditing={cancelEditingAndRestoreComposer}
					systemPrompt={systemPrompt}
					showPendingToolControls={showPendingToolControls}
					canContinueWithoutDraft={canContinueWithoutDraft}
					onExecutePendingTurnTools={onExecutePendingTurnTools}
					acceptedContinuation={acceptedContinuation}
					onContinueAcceptedContinuation={onContinueAcceptedContinuation}
					sessionToolCalls={sessionToolCalls}
					sessionToolOutputs={sessionToolOutputs}
					onRunSessionToolCall={onRunSessionToolCall}
					onRetrySessionToolCall={onRetrySessionToolCall}
					onSkipSessionToolCall={onSkipSessionToolCall}
					stagedAppContextUpdateCount={stagedAppContextUpdateCount}
					onDiscardStagedAppContext={onDiscardStagedAppContext}
					workflowInput={allowContinuationInput ? undefined : workflowDraft.inputControl}
					workflowAttachmentDestinations={
						allowContinuationInput ? undefined : workflowDraft.entry?.attachmentDestinations
					}
					reviewItemCount={reviewItemCount}
					onOpenReview={onOpenReview}
					workflowManualItems={workflowManualItems}
					onExecuteWorkflowWorkItem={onExecuteWorkflowWorkItem}
					onRetryWorkflowWorkItem={onRetryWorkflowWorkItem}
				/>

				<WorkflowAdditionalInputModal
					isOpen={workflowDraft.inputModalOpen && isActive && isVisible}
					description={workflowDraft.entry?.input}
					value={workflowDraft.data}
					rawValue={workflowDraft.rawData}
					state={workflowDraft.inputState}
					error={workflowDraft.inputError}
					onChange={workflowDraft.setData}
					onRawChange={workflowDraft.setRawData}
					onValidate={workflowDraft.validateInput}
					onReset={workflowDraft.resetData}
					onRetry={workflowDraft.reloadOptions}
					onClose={workflowDraft.closeInputModal}
				/>

				<WorkflowDestinationOverridesModal
					isOpen={destinationOverridesOpen && isActive && isVisible}
					sessionID={sessionID}
					draft={workflowDraft}
					agents={agent.agentOptions}
					models={composerContext.allOptions}
					sharedInvocationConfiguration={destinationInvocationConfiguration}
					onClose={() => {
						setDestinationOverridesOpen(false);
					}}
				/>

				<WorkflowParticipantTargetsModal
					isOpen={participantTargetsOpen && isActive && isVisible}
					sessionID={sessionID}
					draft={workflowDraft}
					agents={agent.agentOptions}
					models={composerContext.allOptions}
					onSelectWorkflow={onSelectWorkflow}
					onClose={() => {
						setParticipantTargetsOpen(false);
					}}
				/>

				<WorkflowLimitsModal
					isOpen={limitsOpen && isActive && isVisible}
					value={workflowDraft.limits}
					onChange={workflowDraft.setLimits}
					onClose={() => {
						setLimitsOpen(false);
					}}
				/>
			</div>
		);
	})
);
