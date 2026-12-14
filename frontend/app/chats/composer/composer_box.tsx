import { forwardRef, memo, useCallback, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';

import type { ArtifactRef } from '@/spec/artifact';
import type { AttachmentsDroppedPayload } from '@/spec/attachment';
import type { Continuation, SessionConfiguration, SessionInvocationDefaultsOverride } from '@/spec/session/base';
import type { SessionID } from '@/spec/session/base_core';
import type { UIModelOption } from '@/spec/session/ui_model';
import type { UIToolCall, UIToolOutput, UIToolStoreChoice } from '@/spec/session/ui_tool';
import type { WorkflowPreparationRequest } from '@/spec/session/workflow';
import type {
	WorkflowDestinationOverride,
	WorkflowEntryDestination,
	WorkflowSelectionRequest,
} from '@/spec/session/workflow_base';
import {
	UIWorkflowInputOrigin,
	UIWorkflowSessionLaunchState,
	UIWorkflowSessionPreferenceScope,
} from '@/spec/session/ui_workflow';
import { WorkflowEntryPresentationMode } from '@/spec/session/workflow';
import {
	workflowDestinationKey,
	WorkflowDestinationOverrideState,
	WorkflowOptionAvailability,
	workflowSelectionKey,
} from '@/spec/session/workflow_base';

import type { ShortcutConfig } from '@/lib/keyboard_shortcuts';

import { normalizeSkillRefs } from '@/apis/skill_management';

import type { EditorAreaHandle } from '@/chats/composer/editor/editor_area';
import type { EditorExternalMessage, EditorSubmitPayload } from '@/chats/composer/editor/editor_types';
import type { ChatWorkflowStarter } from '@/chats/conversation/starter_intent';
import type { WorkflowSessionDraftSnapshot } from '@/chats/workflowsession/workflowsession_draft';
import type { WorkflowManualWorkItem } from '@/chats/workflowsession/workflowsession_lifecycle';
import { EditorArea } from '@/chats/composer/editor/editor_area';
import { ContextBar } from '@/chats/composer/editor/editor_context_bar';
import { useComposerContextState } from '@/chats/composer/editor/use_editor_context_state';
import { RestoreRequestGuard } from '@/chats/composer/restore_request_guard';
import { useSystemPrompt } from '@/chats/composer/skills/use_system_prompt';
import {
	sessionConfigurationFromInvocationDefaults,
	workflowDestinationConfigurationFromSessionConfiguration,
} from '@/chats/workflowsession/base_configuration';
import { WorkflowAdditionalInputModal } from '@/chats/workflowsession/workflow_additional_input_modal';
import { WorkflowDestinationPreferencesModal } from '@/chats/workflowsession/workflow_destination_preferences_modal';
import { workflowInputJSON } from '@/chats/workflowsession/workflow_input';
import { WorkflowLimitsModal } from '@/chats/workflowsession/workflow_limits_modal';
import { WorkflowParticipantTargetsModal } from '@/chats/workflowsession/workflow_participant_targets_modal';
import { useWorkflowSessionDraft } from '@/chats/workflowsession/workflowsession_draft';
import { buildWorkflowSessionSubmissionIntent } from '@/chats/workflowsession/workflowsession_intent';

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
	loadExternalMessage(message: EditorExternalMessage): void;
	setConversationToolsFromChoices(tools: UIToolStoreChoice[]): void;
	setWebSearchFromChoices(tools: UIToolStoreChoice[]): void;
	applyAttachmentsDrop(payload: AttachmentsDroppedPayload): void;
	setSkillStateFromMessage(enabledRefs: ArtifactRef[], activeRefs: ArtifactRef[]): void;
	restoreSessionConfiguration(configuration: SessionConfiguration): Promise<void>;
	acknowledgeRetainedSubmission(configuration: SessionConfiguration, draftIdentity: string): boolean;
}

interface ComposerBoxProps {
	onSend: (message: EditorSubmitPayload, options: UIModelOption) => Promise<SessionConfiguration | undefined>;
	isActive: boolean;
	tabID: string;
	isVisible: boolean;
	isGenerating: boolean;
	allowContinuationInput?: boolean;
	continuationCanContinue?: boolean;
	acceptedContinuation?: Continuation;
	continuationTargetLabel?: string;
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
	onSelectWorkflow?: (selection: WorkflowSelectionRequest) => Promise<boolean>;
	onPersistWorkflowDestinationPreferences?: (
		selection: WorkflowSelectionRequest,
		overrides: WorkflowDestinationOverride[]
	) => Promise<boolean>;
}

export const ComposerBox = memo(
	forwardRef<ComposerBoxHandle, ComposerBoxProps>(function ComposerBox(
		{
			onSend,
			isActive,
			isVisible,
			isGenerating,
			allowContinuationInput = false,
			continuationCanContinue = false,
			acceptedContinuation,
			continuationTargetLabel,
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
			onSelectWorkflow,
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
		const [participantTargetsOpen, setParticipantTargetsOpen] = useState(false);
		const [limitsOpen, setLimitsOpen] = useState(false);
		const [destinationPreferencesOpen, setDestinationPreferencesOpen] = useState(false);
		const [composerText, setComposerText] = useState('');
		const [destinationConfigurationScope, setDestinationConfigurationScope] = useState<DestinationConfigurationScope>();
		const systemPrompt = useSystemPrompt({
			// Workflow-owned business input is local composer state. It is not
			// persisted until Submit durably admits an Execution.
			modelDefaultPrompt: composerContext.selectedModel.systemPrompt,
			modelOptionsLoaded: composerContext.modelOptionsLoaded,
		});

		const preparationRequestRef = useRef<(() => Promise<WorkflowPreparationRequest | undefined>) | undefined>(
			undefined
		);
		const requestWorkflowPreparation = useCallback(
			() => preparationRequestRef.current?.() ?? Promise.resolve(undefined),
			[]
		);
		const composerPreparationConfigurationKey = JSON.stringify({
			model: composerContext.modelOptions.model,
			requestPatch: composerContext.modelOptions.requestPatch,
			modelSource: composerContext.modelSelectionSource,
			history: composerContext.historySelection,
		});
		const workflowDraft = useWorkflowSessionDraft(
			workflowSelection,
			requestWorkflowPreparation,
			sessionID,
			composerText,
			composerPreparationConfigurationKey,
			isActive && isVisible && !allowContinuationInput
		);
		const isOrdinaryMessageWorkflow =
			workflowDraft.entry?.presentation.mode ===
			WorkflowEntryPresentationMode.WorkflowEntryPresentationModeOrdinaryMessage;
		const preferenceScope =
			preferenceScopeOverride ??
			(isOrdinaryMessageWorkflow
				? UIWorkflowSessionPreferenceScope.Session
				: UIWorkflowSessionPreferenceScope.Execution);
		const modelReadinessBlockedReason =
			!allowContinuationInput && workflowDraft.requiresModel === true && workflowDraft.modelReady === false
				? workflowDraft.modelReadinessReason ||
					'This Workflow needs a runnable Model. Configure or select a Model before starting this execution.'
				: undefined;
		const workflowPreparationBlockedReason =
			!allowContinuationInput && !workflowDraft.inputControl.blocksSubmission
				? workflowDraft.modelRequirementLoading
					? 'Checking the current Workflow preparation.'
					: (workflowDraft.preparationError ??
						(workflowDraft.preparationReady === false
							? workflowDraft.preparationBlockedReason ||
								'The selected Workflow is not ready to start. Review its requirements and try again.'
							: undefined))
				: undefined;

		const enrichWorkflowSubmissionPayload = useCallback(
			(payload: EditorSubmitPayload, forPreparation = false): EditorSubmitPayload => {
				const nonSessionSkillRefs = normalizeSkillRefs([...(payload.nonSessionSkillRefs ?? [])]);
				const workflowData = allowContinuationInput ? undefined : workflowDraft.dataForSubmission(payload.text);
				const selectedWorkflow = forPreparation ? workflowDraft.selection : workflowDraft.submissionSelection;

				return {
					...payload,
					...(nonSessionSkillRefs.length > 0 ? { nonSessionSkillRefs } : {}),
					...(selectedWorkflow ? { workflowSelection: selectedWorkflow } : {}),
					...(workflowData === undefined ? {} : { workflowData }),
					modelSelectionSource: composerContext.modelSelectionSource,
					historySelection: composerContext.historySelection,
					preferenceScope,
					workflowLimits: allowContinuationInput ? undefined : workflowDraft.limits,
					workflowDisplayName: workflowDraft.selectedOption?.displayName,
					...(allowContinuationInput || workflowDraft.destinationOverrides.length === 0
						? {}
						: { workflowDestinationOverrides: workflowDraft.destinationOverrides }),
				};
			},
			[
				allowContinuationInput,
				composerContext.historySelection,
				composerContext.modelSelectionSource,
				preferenceScope,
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

				return restoreGuardRef.current.isCurrent(restoreGeneration);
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
				editorAreaRef.current?.restoreDraft(scope.editorDraft);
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
			const key = JSON.stringify(scope.destination.destination);
			const existing = workflowDraft.destinationOverrides.find(
				override => JSON.stringify(override.destination) === key
			);
			const nextOverrides = [
				...workflowDraft.destinationOverrides.filter(override => JSON.stringify(override.destination) !== key),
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

		useLayoutEffect(() => {
			const request = async (): Promise<WorkflowPreparationRequest | undefined> => {
				if (allowContinuationInput) {
					return undefined;
				}

				const payload = editorAreaRef.current?.captureSubmissionPayload('workflow-preparation');
				if (!payload) {
					return undefined;
				}

				const intent = await buildWorkflowSessionSubmissionIntent(
					enrichWorkflowSubmissionPayload(payload, true),
					composerContext.modelOptions
				);

				return {
					...(sessionID ? { sessionID } : {}),
					input: intent.input,
					configuration: intent.configuration,
					...(intent.workflowSelection ? { workflowSelection: intent.workflowSelection } : {}),
					...(intent.limits ? { limits: intent.limits } : {}),
					...(intent.destinationOverrides ? { destinationOverrides: intent.destinationOverrides } : {}),
				};
			};

			preparationRequestRef.current = request;
			return () => {
				if (preparationRequestRef.current === request) {
					preparationRequestRef.current = undefined;
				}
			};
		}, [allowContinuationInput, composerContext.modelOptions, enrichWorkflowSubmissionPayload, sessionID]);

		const loadExternalMessage = useCallback(
			(message: EditorExternalMessage) => {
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
					void restoreComposerConfiguration(message.sessionConfiguration).catch((error: unknown) => {
						console.error('Failed to restore Composer state for edit:', error);
					});
				}

				if (!message.isEditing && message.sessionConfiguration) {
					composerConfigurationRef.current = structuredClone(message.sessionConfiguration);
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
			setParticipantTargetsOpen(false);
			setLimitsOpen(false);
			setDestinationPreferencesOpen(false);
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
					throw new Error('This conversation is closing or unavailable for new messages.');
				}

				const acceptedConfiguration = await onSend(
					enrichWorkflowSubmissionPayload(payload),
					composerContext.modelOptions
				);

				if (!acceptedConfiguration) {
					// Resolving without acceptance makes EditorArea clear a
					// draft which was never submitted.
					throw new Error('The message was not accepted. Your draft has been kept.');
				}

				composerConfigurationRef.current = structuredClone(acceptedConfiguration);
				preEditConfigurationRef.current = undefined;
			},
			[composerContext.modelOptions, enrichWorkflowSubmissionPayload, isAdmissionClosed, onSend]
		);

		const handleSubmissionAccepted = useCallback(() => {
			if (!allowContinuationInput) {
				workflowDraft.clearSubmissionDraft();
			}
		}, [allowContinuationInput, workflowDraft]);

		useImperativeHandle(
			ref,
			() => ({
				focus: () => editorAreaRef.current?.focus(),
				getUIModelOption: () => composerContext.modelOptions,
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
					composerConfigurationRef.current = structuredClone(configuration);
					preEditConfigurationRef.current = undefined;
					const cleared = editorAreaRef.current?.acknowledgeSubmission(draftIdentity) ?? false;
					if (cleared && !allowContinuationInput) {
						workflowDraft.clearSubmissionDraft();
					}
					return cleared;
				},
			}),
			[
				allowContinuationInput,
				composerContext,
				loadExternalMessage,
				resetForNewConversation,
				resetComposerState,
				restoreComposerConfiguration,
				workflowDraft,
			]
		);
		const preparationKey = JSON.stringify({
			model: composerContext.modelOptions.model,
			requestPatch: composerContext.modelOptions.requestPatch,
			modelSource: composerContext.modelSelectionSource,
			history: composerContext.includePreviousMessages,
			workflow: workflowDraft.selection,
			workflowInput: workflowDraft.rawData,
			destinationOverrides: workflowDraft.destinationOverrides,
			limits: workflowDraft.limits,
			preferenceScope,
		});
		const requestPreparation = useCallback(() => {
			workflowDraft.requestPreparation();
		}, [workflowDraft]);
		const messageWorkflow = workflowDraft.entry?.presentation.messageWorkflow;
		const canSelectMessageWorkflow = messageWorkflow?.availability === WorkflowOptionAvailability.Available;

		const selectMessageWorkflow = useCallback(async () => {
			if (!messageWorkflow || !canSelectMessageWorkflow) {
				return;
			}

			const next: WorkflowSelectionRequest = {
				workflow: messageWorkflow.workflow,
			};
			const accepted = onSelectWorkflow ? await onSelectWorkflow(next) : true;

			if (accepted) {
				workflowDraft.selectWorkflow(next, {
					committed: sessionID !== undefined && onSelectWorkflow !== undefined,
				});
			}
		}, [canSelectMessageWorkflow, messageWorkflow, onSelectWorkflow, sessionID, workflowDraft]);

		const participantTargetCount = Math.max(
			workflowDraft.entry?.bindings.filter(binding => binding.allowReplacement).length ?? 0,
			Object.keys(workflowDraft.selection?.bindings ?? {}).length
		);
		const destinationPreferenceCount = Math.max(
			workflowDraft.entry?.destinations.length ?? 0,
			workflowDraft.destinationOverrides.length
		);
		const conversationDefaultsLabel =
			workflowDraft.destinationOverrides.length > 0
				? 'Use shared settings and destinations as conversation defaults'
				: 'Use shared settings as conversation defaults';

		return (
			<div className="bg-base-200 flex w-full min-w-0 flex-col overflow-hidden">
				<div className="shrink-0">
					<ContextBar
						context={composerContext}
						workflowDraft={workflowDraft}
						onSelectWorkflow={destinationConfigurationScope ? undefined : onSelectWorkflow}
						workflowSelectionDisabled={destinationConfigurationScope !== undefined}
						onOpenWorkflowBindings={() => {
							setParticipantTargetsOpen(true);
						}}
					/>
					{destinationConfigurationScope ? (
						<div className="border-info/30 bg-info/10 mx-4 mt-2 flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-xs">
							<span className="min-w-0 grow">
								Editing named settings for {destinationConfigurationScope.destination.displayName}. These controls
								affect this destination only.
							</span>
							<button
								type="button"
								className="btn btn-info btn-xs rounded-lg"
								onClick={() => {
									void applyDestinationConfigurationScope();
								}}
							>
								Apply named settings
							</button>
							<button
								type="button"
								className="btn btn-ghost btn-xs rounded-lg"
								onClick={() => {
									void restoreDestinationConfigurationScope(destinationConfigurationScope);
								}}
							>
								Cancel
							</button>
						</div>
					) : null}
					{!allowContinuationInput && workflowDraft.launchState === UIWorkflowSessionLaunchState.Disarmed ? (
						<div className="border-warning/30 bg-warning/10 mx-4 mt-2 flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-xs">
							<span className="min-w-0 grow">
								This process launch was accepted. Select a new execution before starting it again.
							</span>
							<button
								type="button"
								className="btn btn-warning btn-xs rounded-lg"
								onClick={workflowDraft.armNewExecution}
							>
								New execution
							</button>
							<button
								type="button"
								className="btn btn-ghost btn-xs rounded-lg"
								disabled={!canSelectMessageWorkflow}
								title={messageWorkflow?.availabilityReason}
								onClick={() => {
									void selectMessageWorkflow();
								}}
							>
								Message
							</button>
						</div>
					) : null}
					<div className="text-base-content/70 flex flex-wrap items-center justify-between gap-2 px-4 py-1 text-xs">
						<div className="flex flex-wrap items-center gap-2">
							<span>
								{allowContinuationInput
									? continuationTargetLabel
										? `Settings for ${continuationTargetLabel}`
										: 'Settings for the next response operation'
									: 'Shared settings for the next execution'}
							</span>
							{!destinationConfigurationScope && !allowContinuationInput && participantTargetCount > 0 ? (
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
							{!destinationConfigurationScope && !allowContinuationInput && destinationPreferenceCount > 0 ? (
								<button
									type="button"
									className="btn btn-ghost btn-xs rounded-lg"
									disabled={isHydrating || isAdmissionClosed || hasPendingAdmission}
									onClick={() => {
										setDestinationPreferencesOpen(true);
									}}
								>
									Execution destinations ({destinationPreferenceCount})
								</button>
							) : null}
							{!destinationConfigurationScope && !allowContinuationInput ? (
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
									setPreferenceScopeOverride(
										event.currentTarget.checked
											? UIWorkflowSessionPreferenceScope.Session
											: UIWorkflowSessionPreferenceScope.Execution
									);
								}}
							/>
							<span>{conversationDefaultsLabel}</span>
						</label>
					</div>
				</div>

				<EditorArea
					ref={editorAreaRef}
					isGenerating={isGenerating}
					isActive={isActive}
					isVisible={isVisible}
					submissionMode={allowContinuationInput ? 'continuation' : 'message'}
					continuationCanContinue={continuationCanContinue}
					isInputLocked={isHydrating || isAdmissionClosed}
					preparationKey={preparationKey}
					submissionBlockedReason={
						destinationConfigurationScope
							? `Apply or cancel settings for ${destinationConfigurationScope.destination.displayName}.`
							: hasPendingAdmission
								? 'A submission needs confirmation. Retry the original submission.'
								: workflowDraft.launchState === UIWorkflowSessionLaunchState.Disarmed
									? 'Select New execution or Message before starting another process execution.'
									: modelReadinessBlockedReason
										? modelReadinessBlockedReason
										: workflowPreparationBlockedReason
											? workflowPreparationBlockedReason
											: undefined
					}
					onDraftTextChange={setComposerText}
					onPreparationIntentChange={requestPreparation}
					shortcutConfig={shortcutConfig}
					onSubmit={handleSubmit}
					onSubmissionAccepted={handleSubmissionAccepted}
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
					onCompleteSessionToolCallAsError={onCompleteSessionToolCallAsError}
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
					key={workflowSelectionKey(workflowDraft.selection)}
					isOpen={workflowDraft.inputModalOpen && isActive && isVisible}
					description={workflowDraft.entry?.input}
					value={workflowDraft.data}
					rawValue={workflowDraft.rawData}
					state={workflowDraft.inputState}
					error={workflowDraft.inputError}
					preparation={workflowDraft.additionalInput}
					onDone={workflowDraft.prepareAdditionalInput}
					onChange={workflowDraft.setData}
					onRawChange={workflowDraft.setRawData}
					onReset={workflowDraft.resetData}
					onRetry={workflowDraft.reloadOptions}
					onClose={workflowDraft.closeInputModal}
				/>

				<WorkflowParticipantTargetsModal
					isOpen={participantTargetsOpen && isActive && isVisible}
					sessionID={sessionID}
					draft={workflowDraft}
					onSelectWorkflow={onSelectWorkflow}
					onClose={() => {
						setParticipantTargetsOpen(false);
					}}
				/>

				<WorkflowDestinationPreferencesModal
					isOpen={destinationPreferencesOpen && isActive && isVisible}
					sessionID={sessionID}
					draft={workflowDraft}
					onPersist={onPersistWorkflowDestinationPreferences}
					onCaptureConfiguration={captureWorkflowDestinationConfiguration}
					onEditConfiguration={editDestinationConfiguration}
					onClose={() => {
						setDestinationPreferencesOpen(false);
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
