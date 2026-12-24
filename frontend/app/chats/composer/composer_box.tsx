import { forwardRef, memo, useCallback, useImperativeHandle, useRef, useState } from 'react';

import type { ShortcutConfig } from '@/lib/keyboard_shortcuts';
import { chatReportError, chatTrace } from '@/lib/chat_trace';

import type { ArtifactRef } from '@/appsdk/artifacts/artifact';
import type { AttachmentsDroppedPayload } from '@/appsdk/contexts/attachment';
import type { UIModelOption } from '@/appsdk/models/ui_model';
import type { Continuation, SessionConfiguration, SessionInvocationDefaultsOverride } from '@/appsdk/sessions/base';
import type { SessionID } from '@/appsdk/sessions/base_core';
import type { WorkflowSessionPreparationFailure } from '@/appsdk/sessions/workflow';
import type {
	WorkflowDestinationOverride,
	WorkflowEntryDestination,
	WorkflowSelectionRequest,
} from '@/appsdk/sessions/workflow_base';
import type { UIToolCall, UIToolOutput, UIToolStoreChoice } from '@/appsdk/tools/ui_tool';
import type { EditorAreaHandle } from '@/chats/composer/editor/editor_area';
import type { EditorExternalMessage, EditorSubmitPayload } from '@/chats/composer/editor/editor_types';
import type { WorkflowSessionDraftSnapshot } from '@/chats/composer/workflows/use_workflow_draft';
import type { ChatWorkflowStarter } from '@/chats/conversation/starter_intent';
import type { WorkflowManualWorkItem } from '@/chats/workflowsession/workflow_lifecycle';
import { UIWorkflowInputOrigin, UIWorkflowSessionPreferenceScope } from '@/appsdk/sessions/ui_workflow';
import {
	workflowDestinationKey,
	WorkflowDestinationOverrideState,
	workflowSelectionKey,
} from '@/appsdk/sessions/workflow_base';
import { EditorArea } from '@/chats/composer/editor/editor_area';
import { ContextBar } from '@/chats/composer/editor/editor_context_bar';
import { useComposerContextState } from '@/chats/composer/editor/use_editor_context_state';
import { AdvancedParamsModal } from '@/chats/composer/models/advanced_params_modal';
import { RestoreRequestGuard } from '@/chats/composer/restore_request_guard';
import { useAgentSkillContext } from '@/chats/composer/skills/use_agent_skill_context';
import { useSystemPrompt } from '@/chats/composer/skills/use_system_prompt';
import { useWorkflowSessionDraft } from '@/chats/composer/workflows/use_workflow_draft';
import { WorkflowAdditionalInputModal } from '@/chats/composer/workflows/workflow_additional_input_modal';
import { WorkflowAdvancedSettingsModal } from '@/chats/composer/workflows/workflow_advanced_settings_modal';
import { workflowInputJSON } from '@/chats/composer/workflows/workflow_input';
import {
	sessionConfigurationFromInvocationDefaults,
	workflowDestinationConfigurationFromSessionConfiguration,
} from '@/chats/workflowsession/session_configuration';
import { buildWorkflowSessionSubmissionIntent } from '@/chats/workflowsession/workflow_submission_intent';
import { normalizeSkillRefs } from '@/skills/skill_utils';

function hasUnsubmittedComposerDraft(
	editorDraft: EditorExternalMessage | undefined,
	workflowDraft: WorkflowSessionDraftSnapshot
): boolean {
	return Boolean(
		editorDraft?.text.trim() ||
		(editorDraft?.attachments?.length ?? 0) > 0 ||
		(editorDraft?.attachmentDraft?.removedStandaloneAttachments.length ?? 0) > 0 ||
		(editorDraft?.attachmentDraft?.directoryGroups.length ?? 0) > 0 ||
		(editorDraft?.attachmentHandles?.length ?? 0) > 0 ||
		(editorDraft?.removedAttachmentHandles?.length ?? 0) > 0 ||
		(editorDraft?.toolChoices?.length ?? 0) > 0 ||
		(editorDraft?.toolSelectionIssues?.length ?? 0) > 0 ||
		(editorDraft?.mcpContext?.servers?.length ?? 0) > 0 ||
		(editorDraft?.mcpContext?.resources?.length ?? 0) > 0 ||
		(editorDraft?.mcpContext?.resourceTemplates?.length ?? 0) > 0 ||
		(editorDraft?.mcpContext?.prompts?.length ?? 0) > 0 ||
		(editorDraft?.toolOutputs?.length ?? 0) > 0 ||
		(editorDraft?.appContext?.length ?? 0) > 0 ||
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

interface DestinationConfigurationScope {
	destination: WorkflowEntryDestination;
	configuration: SessionConfiguration;
	editorDraft: EditorExternalMessage;
	workflowDraft: WorkflowSessionDraftSnapshot;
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
	loadExternalMessage(message: EditorExternalMessage): Promise<void>;
	setConversationToolsFromChoices(tools: UIToolStoreChoice[]): void;
	setWebSearchFromChoices(tools: UIToolStoreChoice[]): void;
	applyAttachmentsDrop(payload: AttachmentsDroppedPayload): void;
	setSkillStateFromMessage(enabledRefs: ArtifactRef[], activeRefs: ArtifactRef[]): void;
	restoreSessionConfiguration(configuration: SessionConfiguration): Promise<void>;
	acknowledgeRetainedSubmission(configuration: SessionConfiguration, draftIdentity: string): boolean;
	startNewRequestDraft(): void;
}

interface ComposerBoxProps {
	onSend: (message: EditorSubmitPayload, options: UIModelOption) => Promise<SessionConfiguration | undefined>;
	isActive: boolean;
	tabID: string;
	isVisible: boolean;
	isGenerating: boolean;
	inputMode?: 'message' | 'continuation';
	allowContinuationInput?: boolean;
	continuationCanContinue?: boolean;
	continuationTargetStale?: boolean;
	onStartNewWorkflowMessage?: () => void;
	acceptedContinuation?: Continuation;
	continuationTargetLabel?: string;
	isAdmissionClosed?: boolean;
	isHydrating: boolean;
	conversationError?: string;
	conversationNotice?: string;
	preparationFailure?: WorkflowSessionPreparationFailure;
	onDismissConversationError?: () => void;
	onSubmissionStarted?: () => void;
	onSubmissionFailed?: () => void;
	onContinueAcceptedContinuation?: () => void;
	shortcutConfig: ShortcutConfig;
	editingMessageId: string | null;
	onCancelEditing: () => void;
	canContinueWithoutDraft: boolean;
	approvalToolCallKeys: ReadonlySet<string>;
	approvalWorkflowWorkItemKeys: ReadonlySet<string>;
	onRequestToolApproval: (call: UIToolCall) => void;
	onRequestWorkflowApproval: (item: WorkflowManualWorkItem) => void;
	fastForwardActionCount: number;
	fastForwardApprovalCount: number;
	onFastForward: () => void;
	sessionToolCalls: UIToolCall[];
	sessionToolOutputs: UIToolOutput[];
	onRunSessionToolCall: (call: UIToolCall) => void;
	onRetrySessionToolCall: (call: UIToolCall) => void;
	onSkipSessionToolCall: (call: UIToolCall) => void;
	onCompleteSessionToolCallAsError: (call: UIToolCall) => void;
	stagedAppContextUpdateCount: number;
	onDiscardStagedAppContext: () => void;
	reviewItemCount: number;
	onOpenReview: () => void;
	workflowManualItems: WorkflowManualWorkItem[];
	onExecuteWorkflowWorkItem: (item: WorkflowManualWorkItem) => void;
	onRetryWorkflowWorkItem: (item: WorkflowManualWorkItem) => void;
	workflowSelection?: WorkflowSelectionRequest;
	sessionID?: SessionID;
	onPersistWorkflowDestinationPreferences?: (
		selection: WorkflowSelectionRequest,
		overrides: WorkflowDestinationOverride[]
	) => Promise<boolean>;
}

export const ComposerBox = memo(
	forwardRef<ComposerBoxHandle, ComposerBoxProps>(function ComposerBox(
		{
			onSend,
			tabID,
			isActive,
			isVisible,
			isGenerating,
			inputMode = 'message',
			allowContinuationInput = false,
			continuationCanContinue = false,
			continuationTargetStale = false,
			onStartNewWorkflowMessage,
			acceptedContinuation,
			isAdmissionClosed = false,
			isHydrating,
			conversationError,
			conversationNotice,
			preparationFailure,
			onDismissConversationError,
			onSubmissionStarted,
			onSubmissionFailed,
			onContinueAcceptedContinuation,
			shortcutConfig,
			editingMessageId,
			onCancelEditing,
			canContinueWithoutDraft,
			approvalToolCallKeys,
			approvalWorkflowWorkItemKeys,
			onRequestToolApproval,
			onRequestWorkflowApproval,
			fastForwardActionCount,
			fastForwardApprovalCount,
			onFastForward,
			sessionToolCalls,
			sessionToolOutputs,
			onRunSessionToolCall,
			onRetrySessionToolCall,
			onSkipSessionToolCall,
			onCompleteSessionToolCallAsError,
			stagedAppContextUpdateCount,
			onDiscardStagedAppContext,
			reviewItemCount,
			onOpenReview,
			workflowManualItems,
			onExecuteWorkflowWorkItem,
			onRetryWorkflowWorkItem,
			workflowSelection,
			sessionID,
			onPersistWorkflowDestinationPreferences,
		},
		ref
	) {
		const editorAreaRef = useRef<EditorAreaHandle>(null);
		const composerConfigurationRef = useRef<SessionConfiguration | undefined>(undefined);
		const preEditConfigurationRef = useRef<SessionConfiguration | undefined>(undefined);
		const preEditWorkflowDraftRef = useRef<WorkflowSessionDraftSnapshot | undefined>(undefined);
		const preEditEditorDraftRef = useRef<EditorExternalMessage | undefined>(undefined);
		const restoreGuardRef = useRef(new RestoreRequestGuard());
		const composerContext = useComposerContextState();
		const [preferenceScopeOverride, setPreferenceScopeOverride] = useState<UIWorkflowSessionPreferenceScope>();
		const [workflowSettingsOpen, setWorkflowSettingsOpen] = useState(false);
		const [modelSettingsOpen, setModelSettingsOpen] = useState(false);
		const [destinationConfigurationScope, setDestinationConfigurationScope] = useState<DestinationConfigurationScope>();
		const systemPrompt = useSystemPrompt({
			// Workflow-owned business input is local composer state. It is not
			// persisted until Submit durably admits an Execution.
			modelDefaultPrompt: composerContext.selectedModel.systemPrompt,
			modelOptionsLoaded: composerContext.modelOptionsLoaded,
		});

		const workflowDraft = useWorkflowSessionDraft(workflowSelection, sessionID);
		const agentSkillContext = useAgentSkillContext(workflowDraft);
		const continuationMode = inputMode === 'continuation';

		const preferenceScope = preferenceScopeOverride ?? UIWorkflowSessionPreferenceScope.Execution;

		const openWorkflowInput = useCallback(() => {
			setWorkflowSettingsOpen(false);
			setModelSettingsOpen(false);
			workflowDraft.openInputModal();
		}, [workflowDraft]);

		const enrichWorkflowSubmissionPayload = useCallback(
			(payload: EditorSubmitPayload, forPreparation = false): EditorSubmitPayload => {
				const nonSessionSkillRefs = normalizeSkillRefs([...(payload.nonSessionSkillRefs ?? [])]);
				const workflowData = continuationMode ? undefined : workflowDraft.dataForSubmission(payload.text);
				const selectedWorkflow = forPreparation
					? workflowDraft.selection
					: (workflowDraft.submissionSelection ?? (sessionID === undefined ? workflowDraft.selection : undefined));
				// Editor drafts reset after an accepted submission. Retain the
				// accepted configuration as the next-turn fallback until a
				// Session restore or a new conversation replaces it.
				const preservedConfiguration = payload.preservedConfiguration ?? composerConfigurationRef.current;

				return {
					...payload,
					...(preservedConfiguration ? { preservedConfiguration: structuredClone(preservedConfiguration) } : {}),
					...(nonSessionSkillRefs.length > 0 ? { nonSessionSkillRefs } : {}),
					...(selectedWorkflow ? { workflowSelection: selectedWorkflow } : {}),
					...(workflowData === undefined ? {} : { workflowData }),
					modelSelectionSource: composerContext.modelSelectionSource,
					historySelection: composerContext.historySelection,
					preferenceScope,
					workflowLimits: continuationMode ? undefined : workflowDraft.limits,
					workflowDisplayName: workflowDraft.selectedOption?.displayName,
					...(continuationMode || workflowDraft.destinationOverrides.length === 0
						? {}
						: { workflowDestinationOverrides: workflowDraft.destinationOverrides }),
				};
			},
			[
				continuationMode,
				composerContext.historySelection,
				composerContext.modelSelectionSource,
				preferenceScope,
				sessionID,
				workflowDraft,
			]
		);

		const captureComposerConfiguration = useCallback(async (): Promise<SessionConfiguration | undefined> => {
			const payload = editorAreaRef.current?.captureSubmissionPayload('workflow-destination-configuration');
			if (!payload) {
				return undefined;
			}

			const intent = await buildWorkflowSessionSubmissionIntent(
				enrichWorkflowSubmissionPayload(payload),
				composerContext.modelOptions
			);

			return intent.configuration;
		}, [composerContext.modelOptions, enrichWorkflowSubmissionPayload]);

		const captureWorkflowDestinationConfiguration = useCallback(async (): Promise<
			SessionInvocationDefaultsOverride | undefined
		> => {
			const configuration = await captureComposerConfiguration();
			if (!configuration) {
				return undefined;
			}

			return workflowDestinationConfigurationFromSessionConfiguration(configuration);
		}, [captureComposerConfiguration]);

		const restoreComposerConfiguration = useCallback(
			async (configuration: SessionConfiguration) => {
				const restoreGeneration = restoreGuardRef.current.begin();
				composerContext.restoreSessionConfiguration(configuration);
				systemPrompt.restoreSessionConfiguration(configuration);

				return restoreGeneration;
			},
			[composerContext, systemPrompt]
		);

		const restoreDestinationConfigurationScope = useCallback(
			async (
				scope: DestinationConfigurationScope,
				destinationOverrides: WorkflowDestinationOverride[] = scope.workflowDraft.destinationOverrides
			) => {
				await restoreComposerConfiguration(scope.configuration);
				await editorAreaRef.current?.restoreSessionConfiguration(scope.configuration);
				await editorAreaRef.current?.restoreDraft(scope.editorDraft);
				workflowDraft.restoreSnapshot({
					...scope.workflowDraft,
					destinationOverrides,
				});
				setDestinationConfigurationScope(undefined);
			},
			[restoreComposerConfiguration, workflowDraft]
		);

		const editDestinationConfiguration = useCallback(
			async (destination: WorkflowEntryDestination) => {
				const configuration = await captureComposerConfiguration();
				const editorDraft = editorAreaRef.current?.captureDraft();
				if (!configuration || !editorDraft) {
					return;
				}

				const existing = workflowDraft.destinationOverrides.find(
					override => workflowDestinationKey(override.destination) === workflowDestinationKey(destination.destination)
				);
				const scopedConfiguration = existing?.configuration
					? {
							...configuration,
							...sessionConfigurationFromInvocationDefaults(existing.configuration),
						}
					: configuration;
				const scope: DestinationConfigurationScope = {
					destination,
					configuration,
					editorDraft,
					workflowDraft: workflowDraft.captureSnapshot(),
				};

				await restoreComposerConfiguration(scopedConfiguration);
				await editorAreaRef.current?.restoreSessionConfiguration(scopedConfiguration);
				setDestinationConfigurationScope(scope);
			},
			[captureComposerConfiguration, restoreComposerConfiguration, workflowDraft]
		);

		const applyDestinationConfigurationScope = useCallback(async () => {
			const scope = destinationConfigurationScope;
			if (!scope) {
				return;
			}

			const configuration = await captureWorkflowDestinationConfiguration();
			const key = workflowDestinationKey(scope.destination.destination);
			const existing = workflowDraft.destinationOverrides.find(
				override => workflowDestinationKey(override.destination) === key
			);
			const nextOverrides = [
				...workflowDraft.destinationOverrides.filter(override => workflowDestinationKey(override.destination) !== key),
				{
					...existing,
					destination: scope.destination.destination,
					state: WorkflowDestinationOverrideState.Set,
					...(configuration ? { configuration } : {}),
				},
			];

			await restoreDestinationConfigurationScope(scope, nextOverrides);
		}, [
			captureWorkflowDestinationConfiguration,
			destinationConfigurationScope,
			restoreDestinationConfigurationScope,
			workflowDraft,
		]);

		const loadExternalMessage = useCallback(
			async (message: EditorExternalMessage): Promise<void> => {
				const generation = restoreGuardRef.current.begin();
				if (message.isEditing && message.sessionConfiguration) {
					if (!preEditWorkflowDraftRef.current) {
						preEditWorkflowDraftRef.current = workflowDraft.captureSnapshot();
					}
					if (!preEditEditorDraftRef.current) {
						preEditEditorDraftRef.current = editorAreaRef.current?.captureDraft();
					}
					if (!preEditConfigurationRef.current && composerConfigurationRef.current) {
						preEditConfigurationRef.current = structuredClone(composerConfigurationRef.current);
					}

					composerConfigurationRef.current = structuredClone(message.sessionConfiguration);
					await restoreComposerConfiguration(message.sessionConfiguration);
					if (!restoreGuardRef.current.isCurrent(generation)) {
						return;
					}
				}

				if (!message.isEditing && message.sessionConfiguration) {
					composerConfigurationRef.current = structuredClone(message.sessionConfiguration);
					await restoreComposerConfiguration(message.sessionConfiguration);
					if (!restoreGuardRef.current.isCurrent(generation)) {
						return;
					}
				}

				await editorAreaRef.current?.loadExternalMessage(message);
				if (!restoreGuardRef.current.isCurrent(generation)) {
					return;
				}

				if (message.isEditing) {
					if (message.workflowDraft) {
						// Restore selection, business input, destinations, and
						// limits together. Separate state writes can otherwise
						// apply input to the Workflow selected before the edit.
						workflowDraft.restoreSnapshot(message.workflowDraft);
					} else {
						// Backward-compatible path for callers that still use
						// the older individual restore fields.
						workflowDraft.restoreData(message.workflowData);
						workflowDraft.restoreDestinationOverrides(message.workflowDestinationOverrides ?? []);
						workflowDraft.setLimits(message.workflowLimits);
					}
				} else if (message.workflowSelection || message.workflowData !== undefined) {
					workflowDraft.restoreSnapshot({
						selection: message.workflowSelection,
						selectionExplicit: message.workflowSelection !== undefined,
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
				void editorAreaRef.current?.restoreDraft(editorSnapshot);
			}

			if (previous) {
				composerConfigurationRef.current = structuredClone(previous);
				void restoreComposerConfiguration(previous).catch((error: unknown) => {
					console.error('Failed to restore Composer state after edit cancellation:', error);
				});
			}

			onCancelEditing();
		}, [onCancelEditing, restoreComposerConfiguration, workflowDraft]);

		const resetComposerState = useCallback(() => {
			restoreGuardRef.current.invalidate();
			preEditConfigurationRef.current = undefined;
			composerConfigurationRef.current = undefined;
			workflowDraft.reset();
			preEditWorkflowDraftRef.current = undefined;
			preEditEditorDraftRef.current = undefined;
			setWorkflowSettingsOpen(false);
			setModelSettingsOpen(false);
			setDestinationConfigurationScope(undefined);
			setPreferenceScopeOverride(undefined);

			const editor = editorAreaRef.current;
			editor?.resetEditor();
			editor?.setConversationToolsFromChoices([]);
			editor?.setWebSearchFromChoices([]);
			editor?.setToolSelectionIssues([]);
			editor?.clearMCPContext();
			editor?.clearWorkspace();
			editor?.setSkillStateFromMessage([], []);

			const model = composerContext.resetForNewConversation();
			systemPrompt.resetForNewConversation(model.systemPrompt);
		}, [composerContext, systemPrompt, workflowDraft]);

		const resetForNewConversation = useCallback(async () => {
			resetComposerState();
		}, [resetComposerState]);

		const handleSubmit = useCallback(
			async (payload: EditorSubmitPayload): Promise<void> => {
				if (isAdmissionClosed) {
					chatTrace('composer.submit.rejected-locally', {
						tabID,
						reason: 'admission-closed',
					});
					throw new Error('This conversation is closing or unavailable for new messages.');
				}

				const workflowPayload = enrichWorkflowSubmissionPayload(payload);
				chatTrace('composer.submit.to-send', {
					tabID,
					sessionID,
					textLength: payload.text.length,
					hasWorkflowData: workflowPayload.workflowData !== undefined,
					hasWorkflowSelection: workflowPayload.workflowSelection !== undefined,
					preferenceScope: workflowPayload.preferenceScope,
					historySelection: workflowPayload.historySelection,
					preservedHistory: payload.preservedConfiguration?.history,
					includePreviousMessages: composerContext.includePreviousMessages,
				});

				let acceptedConfiguration: SessionConfiguration | undefined;
				try {
					acceptedConfiguration = await onSend(workflowPayload, composerContext.modelOptions);
				} catch (error) {
					chatReportError('composer.submit.send-failed', error, {
						tabID,
						sessionID,
					});
					throw error;
				}

				if (!acceptedConfiguration) {
					chatTrace('composer.submit.not-accepted', {
						tabID,
						sessionID,
					});
					// Resolving without acceptance makes EditorArea clear a
					// draft which was never submitted.
					throw new Error('The message was not accepted. Your draft has been kept.');
				}

				composerConfigurationRef.current = structuredClone(acceptedConfiguration);
				preEditConfigurationRef.current = undefined;
				chatTrace('composer.submit.accepted', {
					tabID,
					sessionID,
					hasModelSelection: acceptedConfiguration.model !== undefined,
					hasAgentSelection: acceptedConfiguration.agent !== undefined,
				});
			},
			[
				composerContext.includePreviousMessages,
				composerContext.modelOptions,
				enrichWorkflowSubmissionPayload,
				isAdmissionClosed,
				onSend,
				sessionID,
				tabID,
			]
		);

		const handleSubmissionAccepted = useCallback(() => {
			if (!continuationMode) {
				workflowDraft.clearSubmissionDraft();
			}
		}, [continuationMode, workflowDraft]);

		useImperativeHandle(
			ref,
			() => ({
				focus: () => editorAreaRef.current?.focus(),
				getUIModelOption: () => composerContext.modelOptions,
				resetEditor: () => editorAreaRef.current?.resetEditor(),
				startNewRequestDraft: () => {
					preEditConfigurationRef.current = undefined;
					preEditWorkflowDraftRef.current = undefined;
					preEditEditorDraftRef.current = undefined;
					workflowDraft.clearSubmissionDraft();
					editorAreaRef.current?.resetEditor();
				},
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

					if (!starter.workflow && !starter.agent) {
						return true;
					}

					return workflowDraft.selectWorkflowByArtifact(starter.workflow, starter.agent);
				},
				loadExternalMessage,
				setConversationToolsFromChoices: tools => editorAreaRef.current?.setConversationToolsFromChoices(tools),
				setWebSearchFromChoices: tools => editorAreaRef.current?.setWebSearchFromChoices(tools),
				applyAttachmentsDrop: payload => editorAreaRef.current?.applyAttachmentsDrop(payload),
				setSkillStateFromMessage: (enabled, active) => editorAreaRef.current?.setSkillStateFromMessage(enabled, active),
				restoreSessionConfiguration: async configuration => {
					const editor = editorAreaRef.current;
					const retainedEditorDraft = editor?.captureDraft();
					const retainedWorkflowDraft = workflowDraft.captureSnapshot();
					const restoreLocalDraft = hasUnsubmittedComposerDraft(retainedEditorDraft, retainedWorkflowDraft);

					editor?.resetEditor();
					composerConfigurationRef.current = structuredClone(configuration);
					preEditConfigurationRef.current = undefined;

					const generation = await restoreComposerConfiguration(configuration);
					if (!restoreGuardRef.current.isCurrent(generation)) {
						return;
					}
					await editor?.restoreSessionConfiguration(configuration);
					if (!restoreGuardRef.current.isCurrent(generation)) {
						return;
					}

					if (restoreLocalDraft && retainedEditorDraft) {
						workflowDraft.restoreSnapshot(retainedWorkflowDraft);
						await editor?.restoreDraft(retainedEditorDraft);
					}
				},
				acknowledgeRetainedSubmission: (configuration, draftIdentity) => {
					composerConfigurationRef.current = structuredClone(configuration);
					preEditConfigurationRef.current = undefined;
					const cleared = editorAreaRef.current?.acknowledgeSubmission(draftIdentity) ?? false;
					if (cleared && !continuationMode) {
						workflowDraft.clearSubmissionDraft();
					}
					return cleared;
				},
			}),
			[
				continuationMode,
				composerContext,
				loadExternalMessage,
				resetForNewConversation,
				resetComposerState,
				restoreComposerConfiguration,
				workflowDraft,
			]
		);

		return (
			<div className="bg-base-200 flex w-full min-w-0 flex-col overflow-hidden">
				<div className="shrink-0">
					<ContextBar
						context={composerContext}
						workflowDraft={workflowDraft}
						workflowSelectionDisabled={destinationConfigurationScope !== undefined || allowContinuationInput}
						sessionID={sessionID}
						onOpenWorkflowSettings={() => {
							if (!allowContinuationInput) {
								workflowDraft.closeInputModal();
								setModelSettingsOpen(false);
								setWorkflowSettingsOpen(true);
							}
						}}
						onOpenModelSettings={() => {
							if (!allowContinuationInput) {
								workflowDraft.closeInputModal();
								setWorkflowSettingsOpen(false);
								setModelSettingsOpen(true);
							}
						}}
					/>
					{destinationConfigurationScope ? (
						<div className="border-info/30 bg-info/10 mx-4 mt-2 flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-xs">
							<span className="min-w-0 grow">
								Custom settings for {destinationConfigurationScope.destination.displayName} are open.
							</span>
							<button
								type="button"
								className="btn btn-info btn-xs rounded-lg"
								onClick={() => {
									void applyDestinationConfigurationScope();
								}}
							>
								Save settings
							</button>
							<button
								type="button"
								className="btn btn-ghost btn-xs rounded-lg"
								onClick={() => {
									void restoreDestinationConfigurationScope(destinationConfigurationScope);
								}}
							>
								Discard
							</button>
						</div>
					) : null}
				</div>

				<EditorArea
					ref={editorAreaRef}
					isGenerating={isGenerating}
					isActive={isActive}
					isVisible={isVisible}
					submissionMode={continuationMode ? 'continuation' : 'message'}
					continuationCanContinue={continuationCanContinue}
					onStartNewWorkflowMessage={onStartNewWorkflowMessage}
					externalError={conversationError}
					externalNotice={conversationNotice}
					preparationFailure={preparationFailure}
					onDismissExternalError={onDismissConversationError}
					submissionContextKey={JSON.stringify({
						model: composerContext.modelOptions.model,
						modelRevision: composerContext.modelOptions.modelArtifactRevision,
						modelDigest: composerContext.modelOptions.modelDefinitionDigest,
						requestPatch: composerContext.modelOptions.requestPatch,
						modelSource: composerContext.modelSelectionSource,
						history: composerContext.historySelection,
						workflow: workflowDraft.selection,
						rawData: workflowDraft.rawData,
						data: workflowDraft.data,
						destinations: workflowDraft.destinationOverrides,
						limits: workflowDraft.limits,
						preferenceScope,
					})}
					isInputLocked={isHydrating || isAdmissionClosed}
					submissionBlockedReason={
						continuationTargetStale
							? 'The selected participant response is no longer current. Start a new workflow message or reopen the participant response.'
							: destinationConfigurationScope
								? `Save or discard custom settings for ${destinationConfigurationScope.destination.displayName}.`
								: undefined
					}
					shortcutConfig={shortcutConfig}
					onSubmit={handleSubmit}
					onSubmissionAccepted={handleSubmissionAccepted}
					onSubmissionStarted={onSubmissionStarted}
					onSubmissionFailed={onSubmissionFailed}
					editingMessageId={editingMessageId}
					cancelEditing={cancelEditingAndRestoreComposer}
					systemPrompt={systemPrompt}
					canContinueWithoutDraft={continuationMode && canContinueWithoutDraft}
					approvalToolCallKeys={approvalToolCallKeys}
					approvalWorkflowWorkItemKeys={approvalWorkflowWorkItemKeys}
					onRequestToolApproval={onRequestToolApproval}
					onRequestWorkflowApproval={onRequestWorkflowApproval}
					fastForwardActionCount={fastForwardActionCount}
					fastForwardApprovalCount={fastForwardApprovalCount}
					onFastForward={onFastForward}
					acceptedContinuation={acceptedContinuation}
					onContinueAcceptedContinuation={onContinueAcceptedContinuation}
					sessionToolCalls={sessionToolCalls}
					sessionToolOutputs={sessionToolOutputs}
					onRunSessionToolCall={onRunSessionToolCall}
					onRetrySessionToolCall={onRetrySessionToolCall}
					onSkipSessionToolCall={onSkipSessionToolCall}
					onCompleteSessionToolCallAsError={onCompleteSessionToolCallAsError}
					stagedAppContextUpdateCount={stagedAppContextUpdateCount}
					onDiscardStagedAppContext={onDiscardStagedAppContext}
					workflowInput={continuationMode ? undefined : { ...workflowDraft.inputControl, open: openWorkflowInput }}
					workflowAttachmentDestinations={continuationMode ? undefined : workflowDraft.entry?.attachmentDestinations}
					agentSkills={agentSkillContext.skills}
					agentSkillsLoading={agentSkillContext.loading}
					agentSkillsError={agentSkillContext.error}
					reviewItemCount={reviewItemCount}
					onOpenReview={onOpenReview}
					workflowManualItems={workflowManualItems}
					onExecuteWorkflowWorkItem={onExecuteWorkflowWorkItem}
					onRetryWorkflowWorkItem={onRetryWorkflowWorkItem}
				/>

				<WorkflowAdvancedSettingsModal
					isOpen={workflowSettingsOpen && !workflowDraft.inputModalOpen && isActive && isVisible}
					onClose={() => {
						setWorkflowSettingsOpen(false);
					}}
					workflowDraft={workflowDraft}
					sessionID={sessionID}
					rememberForConversation={preferenceScope === UIWorkflowSessionPreferenceScope.Session}
					onRememberForConversationChange={remember => {
						setPreferenceScopeOverride(
							remember ? UIWorkflowSessionPreferenceScope.Session : UIWorkflowSessionPreferenceScope.Execution
						);
					}}
					onPersistDestinationPreferences={onPersistWorkflowDestinationPreferences}
					onCaptureDestinationConfiguration={captureWorkflowDestinationConfiguration}
					onEditDestinationConfiguration={editDestinationConfiguration}
					disabled={isHydrating || isAdmissionClosed || continuationMode}
				/>

				<AdvancedParamsModal
					isOpen={modelSettingsOpen && !workflowDraft.inputModalOpen && isActive && isVisible}
					onClose={() => {
						setModelSettingsOpen(false);
					}}
					currentModel={composerContext.selectedModel}
					composerContext={composerContext}
					onSave={composerContext.applyAdvancedModel}
				/>

				<WorkflowAdditionalInputModal
					key={workflowSelectionKey(workflowDraft.selection)}
					isOpen={workflowDraft.inputModalOpen && isActive && isVisible}
					description={workflowDraft.entry?.input}
					value={workflowDraft.data}
					rawValue={workflowDraft.rawData}
					state={workflowDraft.inputState}
					error={workflowDraft.inputError}
					onChange={workflowDraft.setData}
					onRawChange={workflowDraft.setRawData}
					onReset={workflowDraft.resetData}
					onRetry={workflowDraft.reloadOptions}
					onClose={workflowDraft.closeInputModal}
				/>
			</div>
		);
	})
);
