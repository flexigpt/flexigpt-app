import type { KeyboardEvent as ReactKeyboardEvent, SubmitEventHandler } from 'react';
import {
	forwardRef,
	useCallback,
	useEffect,
	useImperativeHandle,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from 'react';
import {
	FiAlertTriangle,
	FiCheck,
	FiClipboard,
	FiEdit2,
	FiFastForward,
	FiGitBranch,
	FiPlay,
	FiSend,
	FiSliders,
	FiTool,
	FiX,
} from 'react-icons/fi';

import { useMenuStore, useStoreState } from '@ariakit/react';
import { Plate, PlateContent } from 'platejs/react';

import type { ShortcutConfig } from '@/lib/keyboard_shortcuts';
import { chatReportError, chatTrace } from '@/lib/chat_trace';

import { useEnterSubmit } from '@/hooks/use_enter_submit';

import { HoverTip } from '@/components/hover_tip';

import type { ArtifactRef } from '@/appsdk/artifacts/artifact';
import type { AttachmentHandle, AttachmentsDroppedPayload } from '@/appsdk/contexts/attachment';
import type { UIMCPConversationContext } from '@/appsdk/mcps/ui_mcp';
import type { Continuation, SessionConfiguration } from '@/appsdk/sessions/base';
import type { MCPAppContextUpdate } from '@/appsdk/sessions/base_mcp';
import type { WorkflowResultSourceReference, WorkflowSessionPreparationFailure } from '@/appsdk/sessions/workflow';
import type { WorkflowEntryAttachmentDestination } from '@/appsdk/sessions/workflow_base';
import type { ToolArgsTarget } from '@/appsdk/tools/tool';
import type {
	UIToolCall,
	UIToolCatalogEntry,
	UIToolOutput,
	UIToolSelectionIssue,
	UIToolStoreChoice,
} from '@/appsdk/tools/ui_tool';
import type { WorkspaceConversationSelection } from '@/appsdk/workspaces/workspace';
import type { AttachedToolEntry } from '@/chats/composer/document/tool_document_ops';
import type { EditorExternalMessage, EditorSubmitPayload } from '@/chats/composer/editor/editor_types';
import type { ComposerAgentSkillContext } from '@/chats/composer/skills/use_agent_skill_context';
import type { SystemPromptController } from '@/chats/composer/skills/use_system_prompt';
import type { ConversationToolStateEntry } from '@/chats/composer/tools/lib/conversation_tool_utils';
import type { ToolDetailsState } from '@/chats/composer/tools/tool_details_modal';
import type { WebSearchChoiceTemplate } from '@/chats/composer/tools/websearch_utils';
import type { WorkflowComposerInputControl } from '@/chats/composer/workflows/use_workflow_draft';
import type { WorkflowManualWorkItem } from '@/chats/workflowsession/workflow_lifecycle';
import { UIWorkflowAdditionalInputState } from '@/appsdk/sessions/ui_workflow';
import { DirectoryChip } from '@/chats/composer/attachments/attachment_directory_chip';
import { isAttachmentMissing } from '@/chats/composer/attachments/attachment_editor_utils';
import { attachmentHandleKey, attachmentIdentityKey } from '@/chats/composer/attachments/attachment_presentation';
import { ComposerAttachmentChipCollection } from '@/chats/composer/attachments/composer_attachment_chip_collection';
import { useComposerAttachments } from '@/chats/composer/attachments/use_composer_attachments';
import { buildEditorValueFromPlainText, insertPlainTextAsSingleBlock } from '@/chats/composer/document/document_utils';
import {
	getAttachedTools,
	insertToolSelectionNode,
	removeToolByKey,
	setAttachedToolUserArgSchemaInstanceBySelectionID,
	setToolAutoExecuteByKey,
} from '@/chats/composer/document/tool_document_ops';
import { useComposerDocument } from '@/chats/composer/document/use_composer_document';
import { ComposerRuntimeActions } from '@/chats/composer/editor/composer_runtime_actions';
import { EditorBottomBar } from '@/chats/composer/editor/editor_bottom_bar';
import {
	hydrateSessionMCPOverrides,
	hydrateSessionToolOverrides,
} from '@/chats/composer/editor/restore_session_context';
import { SessionToolActivityChips } from '@/chats/composer/editor/session_tool_activity_chips';
import { useComposerMCP } from '@/chats/composer/mcp/use_composer_mcp';
import { useComposerSkills } from '@/chats/composer/skills/use_composer_skills';
import {
	conversationToolsToChoices,
	mergeConversationToolsWithNewChoices,
} from '@/chats/composer/tools/lib/conversation_tool_utils';
import { dedupeToolChoices, uiToolChoiceToToolStoreChoice } from '@/chats/composer/tools/lib/tool_choice_utils';
import { ToolDetailsModal } from '@/chats/composer/tools/tool_details_modal';
import { ToolArgsModalHost } from '@/chats/composer/tools/tool_user_args_host';
import { useComposerToolConfig } from '@/chats/composer/tools/use_composer_tool_config';
import { dispatchOpenToolArgs, useOpenToolArgs } from '@/chats/composer/tools/use_open_toolargs_event';
import { useTools } from '@/chats/composer/tools/use_tool';
import { buildWebSearchChoicesForSubmit, getWebSearchConfiguration } from '@/chats/composer/tools/websearch_utils';
import { workflowAttachmentInputsFromComposer } from '@/chats/composer/workflows/workflow_attachment_routing';
import { WorkflowPreparationNotice } from '@/chats/composer/workflows/workflow_preparation_notice';
import { useComposerWorkspace } from '@/chats/composer/workspaces/use_composer_workspace';
import { workflowSessionSubmissionFailureMessage } from '@/chats/workflowsession/conversation_labels';
import {
	sessionActiveSkillSelectionsFromOverrides,
	sessionArtifactSelectionsFromOverrides,
} from '@/chats/workflowsession/session_configuration';
import { normalizeSkillRefs } from '@/skills/skill_utils';
import { toolIdentityKey } from '@/tools/tool_utils';

export interface EditorAreaHandle {
	focus: () => void;
	openTemplateMenu: () => void;
	openToolMenu: () => void;
	openAttachmentMenu: () => void;
	openSystemPromptMenu: () => void;
	openSkillsMenu: () => void;
	openMCPMenu: () => void;
	openWorkspaceMenu: () => void;
	clearWorkspace: () => void;
	loadExternalMessage: (msg: EditorExternalMessage) => Promise<boolean>;
	setDraftText: (text: string) => void;
	setDraftTextIfEmpty: (text: string) => boolean;
	resetEditor: () => void;
	setConversationToolsFromChoices: (tools: UIToolStoreChoice[]) => void;
	setToolSelectionIssues: (issues: UIToolSelectionIssue[]) => void;
	setMCPContextFromMessage: (context?: UIMCPConversationContext) => void;
	clearMCPContext: () => void;
	setWebSearchFromChoices: (tools: UIToolStoreChoice[]) => void;
	applyAttachmentsDrop: (payload: AttachmentsDroppedPayload) => boolean;
	setSkillStateFromMessage: (enabledRefs: ArtifactRef[], activeRefs: ArtifactRef[]) => void;
	setWorkspaceSelectionFromMessage: (selection?: WorkspaceConversationSelection) => void;
	restoreSessionConfiguration: (configuration: SessionConfiguration) => Promise<void>;
	isDraftUnchanged: (identity: string) => boolean;
	captureDraft: () => EditorExternalMessage;
	captureSubmissionPayload: (draftIdentity?: string) => EditorSubmitPayload;
	restoreDraft: (draft: EditorExternalMessage) => Promise<void>;
	acknowledgeSubmission: (identity: string) => boolean;
}

interface EditorAreaProps {
	isGenerating: boolean;
	isActive: boolean;
	isVisible: boolean;
	isInputLocked: boolean;
	runtimeActionsLocked?: boolean;
	externalError?: string;
	externalNotice?: string;
	preparationFailure?: WorkflowSessionPreparationFailure;
	onDismissExternalError?: () => void;
	getSubmissionContextKey?: () => string;
	submissionBlockedReason?: string;
	submissionMode?: 'message' | 'continuation';
	continuationCanContinue?: boolean;
	onStartNewWorkflowMessage?: () => void;
	acceptedContinuation?: Continuation;
	onContinueAcceptedContinuation?: () => void;
	shortcutConfig: ShortcutConfig;
	onSubmit: (payload: EditorSubmitPayload) => Promise<void>;
	onSubmissionAccepted?: () => void;
	onSubmissionStarted?: () => void;
	onSubmissionFailed?: () => void;
	editingMessageId: string | null;
	cancelEditing: () => void;
	systemPrompt: SystemPromptController;
	canContinueWithoutDraft: boolean;
	approvalToolCallKeys: ReadonlySet<string>;
	approvalWorkflowWorkItemKeys: ReadonlySet<string>;
	onRequestToolApproval: (call: UIToolCall) => void;
	onRequestWorkflowApproval: (item: WorkflowManualWorkItem) => void;
	fastForwardActionCount: number;
	fastForwardApprovalCount: number;
	fastForwardWaitingCount: number;
	onFastForward: (continueAfterRun: boolean) => void;
	sessionToolCalls: UIToolCall[];
	sessionToolOutputs: UIToolOutput[];
	onRunSessionToolCall: (call: UIToolCall) => void;
	onRetrySessionToolCall: (call: UIToolCall) => void;
	onSkipSessionToolCall: (call: UIToolCall) => void;
	onCompleteSessionToolCallAsError: (call: UIToolCall) => void;
	stagedAppContextUpdateCount: number;
	onDiscardStagedAppContext: () => void;
	workflowInput?: WorkflowComposerInputControl;
	workflowAttachmentDestinations?: WorkflowEntryAttachmentDestination[];
	agentSkills: ComposerAgentSkillContext[];
	agentSkillsLoading: boolean;
	agentSkillsError?: string;
	reviewItemCount: number;
	onOpenReview: () => void;
	workflowManualItems: WorkflowManualWorkItem[];
	onExecuteWorkflowWorkItem: (item: WorkflowManualWorkItem) => void;
	onRetryWorkflowWorkItem: (item: WorkflowManualWorkItem) => void;
}

function focusMenuSearchOrFirstItem(menuElement: HTMLElement | null | undefined) {
	const searchInput = menuElement?.querySelector<HTMLInputElement>('[data-searchable-menu-input="true"]');
	if (searchInput) {
		searchInput.focus({ preventScroll: true });
		searchInput.select();
		return;
	}

	menuElement
		?.querySelector<HTMLElement>(
			'[data-searchable-menu-item="true"]:not([aria-disabled="true"]):not(:disabled), [role="menuitem"]'
		)
		?.focus();
}

function userVisibleError(...values: Array<string | undefined>): string | undefined {
	for (const value of values) {
		const text = value?.trim();
		if (!text || text === 'null' || text === 'undefined') {
			continue;
		}
		return text;
	}
	return undefined;
}

function uniqueAttachmentHandles(handles: readonly AttachmentHandle[]): AttachmentHandle[] {
	const seen = new Set<string>();
	const output: AttachmentHandle[] = [];

	for (const handle of handles) {
		const key = attachmentHandleKey(handle);
		if (!seen.has(key)) {
			seen.add(key);
			output.push(handle);
		}
	}

	return output;
}

interface SessionConfigurationRestoreOptions {
	invalidateExternalMessageLoad?: boolean;
	manageRestoreLock?: boolean;
}

export const EditorArea = forwardRef<EditorAreaHandle, EditorAreaProps>(function EditorArea(
	{
		isGenerating,
		isInputLocked: inputLocked,
		runtimeActionsLocked = inputLocked,
		externalError,
		externalNotice,
		preparationFailure,
		onDismissExternalError,
		getSubmissionContextKey,
		submissionBlockedReason,
		isActive,
		isVisible,
		submissionMode = 'message',
		continuationCanContinue = false,
		onStartNewWorkflowMessage,
		acceptedContinuation,
		onContinueAcceptedContinuation,
		shortcutConfig,
		onSubmit,
		onSubmissionAccepted,
		onSubmissionStarted,
		onSubmissionFailed,
		editingMessageId,
		cancelEditing,
		systemPrompt,
		canContinueWithoutDraft,
		approvalToolCallKeys,
		approvalWorkflowWorkItemKeys,
		onRequestToolApproval,
		onRequestWorkflowApproval,
		fastForwardActionCount,
		fastForwardApprovalCount,
		fastForwardWaitingCount,
		onFastForward,
		sessionToolCalls,
		sessionToolOutputs,
		onRunSessionToolCall,
		onRetrySessionToolCall,
		onSkipSessionToolCall,
		onCompleteSessionToolCallAsError,
		stagedAppContextUpdateCount,
		onDiscardStagedAppContext,
		workflowInput,
		workflowAttachmentDestinations,
		agentSkills,
		agentSkillsLoading,
		agentSkillsError,
		reviewItemCount,
		onOpenReview,
		workflowManualItems,
		onExecuteWorkflowWorkItem,
		onRetryWorkflowWorkItem,
	},
	ref
) {
	const [externalMessageRestorePending, setExternalMessageRestorePending] = useState(false);
	const [externalMessageRestoreFailed, setExternalMessageRestoreFailed] = useState(false);
	const externalMessageRestoreVersionRef = useRef(0);
	const sessionConfigurationRestoreVersionRef = useRef(0);
	const isInputLocked = inputLocked || externalMessageRestorePending;
	const [isSubmitting, setIsSubmitting] = useState(false);
	const isSubmittingRef = useRef(false);
	const [draftEpoch, setDraftEpoch] = useState(0);
	const hasContinuationToSend = submissionMode === 'continuation' && canContinueWithoutDraft && !editingMessageId;

	const {
		editor,
		contentRef,
		hasText,
		hasTextRef,
		attachedToolEntries,
		getAttachedToolEntriesSnapshot,
		onEditorChange,
		onEditorPaste,
		scrollSelectionIntoEditorView,
		replaceEditorDocument,
		resetEditorDocument,
		focusEditorAtEnd,
		focusEditorPreservingSelection,
	} = useComposerDocument({
		isBusy: isInputLocked,
		isActive,
	});

	const templateMenu = useMenuStore({ placement: 'top-start', focusLoop: true });
	const toolMenu = useMenuStore({ placement: 'top-start', focusLoop: true });
	const attachmentMenu = useMenuStore({ placement: 'top-start', focusLoop: true });
	const skillsMenu = useMenuStore({ placement: 'top-start', focusLoop: true });
	const mcpMenu = useMenuStore({ placement: 'top-start', focusLoop: true });
	const workspaceMenu = useMenuStore({ placement: 'top-start', focusLoop: true });
	const mcpMenuOpen = useStoreState(mcpMenu, 'open');
	const mcp = useComposerMCP(mcpMenuOpen);

	const templateButtonRef = useRef<HTMLButtonElement | null>(null);
	const toolButtonRef = useRef<HTMLButtonElement | null>(null);
	const attachmentButtonRef = useRef<HTMLButtonElement | null>(null);

	const toolArgsEventTarget = useMemo<EventTarget | null>(() => {
		return typeof EventTarget !== 'undefined' ? new EventTarget() : null;
	}, []);

	const menuOpenedByShortcutRef = useRef({
		templates: false,
		tools: false,
		attachments: false,
		skills: false,
		mcp: false,
		workspace: false,
	});
	const suppressNextAttachmentMenuFocusRestoreRef = useRef(false);

	const {
		attachments,
		directoryGroups,
		removedStandaloneAttachments,
		attachFiles: handleAttachFiles,
		attachDirectory: handleAttachDirectory,
		attachURL: handleAttachURL,
		attachPathsAsAttachments,
		changeAttachmentMode: handleChangeAttachmentContentBlockMode,
		removeAttachment: handleRemoveAttachment,
		removeDirectoryGroup: handleRemoveDirectoryGroup,
		removeDirectoryAttachments: handleRemoveDirectoryAttachments,
		restoreStandaloneAttachments: handleRestoreStandaloneAttachments,
		restoreDirectoryAttachments: handleRestoreDirectoryAttachments,
		removeOverflowDir: handleRemoveOverflowDir,
		applyAttachmentsDrop,
		clearAttachments,
		clearStandaloneAttachments: handleClearStandaloneAttachments,
		captureAttachmentDraft,
		restoreAttachmentDraft,
		ignoreMissingAttachments,
		loadAttachmentsFromMessage,
	} = useComposerAttachments({
		isBusy: isGenerating,
		isInputLocked: isInputLocked || isSubmitting,
		focusEditorAtEnd,
	});

	const [submitError, setSubmitError] = useState<string | undefined>(undefined);
	const submitVisualFrameRef = useRef<number | null>(null);

	const [toolOutputs, setToolOutputs] = useState<UIToolOutput[]>([]);
	const [appContext, setAppContext] = useState<MCPAppContextUpdate[]>([]);
	const [attachmentHandles, setAttachmentHandlesState] = useState<AttachmentHandle[]>([]);
	const [removedAttachmentHandles, setRemovedAttachmentHandlesState] = useState<AttachmentHandle[]>([]);
	const [workflowAttachmentRoutes, setWorkflowAttachmentRoutes] = useState<Record<string, string>>({});
	const [workflowResultSource, setWorkflowResultSource] = useState<WorkflowResultSourceReference>();
	const [renderOnlySkillRefs, setRenderOnlySkillRefs] = useState<ArtifactRef[]>([]);
	const preservedConfigurationRef = useRef<SessionConfiguration | undefined>(undefined);
	const attachmentHandlesRef = useRef<AttachmentHandle[]>([]);
	const removedAttachmentHandlesRef = useRef<AttachmentHandle[]>([]);

	const replaceAttachmentHandles = useCallback((nextHandles: AttachmentHandle[]) => {
		const next = uniqueAttachmentHandles(nextHandles);
		attachmentHandlesRef.current = next;
		setAttachmentHandlesState(next);
	}, []);
	const replaceRemovedAttachmentHandles = useCallback((nextHandles: AttachmentHandle[]) => {
		const next = uniqueAttachmentHandles(nextHandles);
		removedAttachmentHandlesRef.current = next;
		setRemovedAttachmentHandlesState(next);
	}, []);
	const handleRemoveAttachmentHandle = useCallback(
		(handle: AttachmentHandle) => {
			const key = attachmentHandleKey(handle);
			const nextActive = attachmentHandlesRef.current.filter(candidate => attachmentHandleKey(candidate) !== key);

			if (nextActive.length === attachmentHandlesRef.current.length) {
				return;
			}

			replaceAttachmentHandles(nextActive);
			replaceRemovedAttachmentHandles([...removedAttachmentHandlesRef.current, handle]);
		},
		[replaceAttachmentHandles, replaceRemovedAttachmentHandles]
	);

	const handleRestoreAttachmentHandles = useCallback(
		(handles: AttachmentHandle[]) => {
			const requested = new Set(handles.map(handle => attachmentHandleKey(handle)));
			const restored = removedAttachmentHandlesRef.current.filter(handle => requested.has(attachmentHandleKey(handle)));

			if (restored.length === 0) {
				return;
			}

			replaceAttachmentHandles([...attachmentHandlesRef.current, ...restored]);
			replaceRemovedAttachmentHandles(
				removedAttachmentHandlesRef.current.filter(handle => !requested.has(attachmentHandleKey(handle)))
			);
		},
		[replaceAttachmentHandles, replaceRemovedAttachmentHandles]
	);

	const handleClearStandaloneAttachmentChoices = useCallback(() => {
		handleClearStandaloneAttachments();
		replaceAttachmentHandles([]);
		replaceRemovedAttachmentHandles([]);
	}, [handleClearStandaloneAttachments, replaceAttachmentHandles, replaceRemovedAttachmentHandles]);

	const isLoadingExternalMessageRef = useRef(false);
	const externalMessageLoadReleaseTimerRef = useRef<number | null>(null);
	const toolCatalog = useTools();
	const [toolSelectionIssues, setToolSelectionIssues] = useState<UIToolSelectionIssue[]>([]);
	const [toolDetailsState, setToolDetailsState] = useState<ToolDetailsState>(null);
	const [toolArgsTarget, setToolArgsTarget] = useState<ToolArgsTarget | null>(null);

	useOpenToolArgs(target => {
		setToolArgsTarget(target);
	}, toolArgsEventTarget);

	const {
		allSkills,
		skillsLoading,
		templateSkills,
		skillsLoadError,
		activeSkillRefs,
		installedEnabledSkillRefs,
		installedActiveSkillRefs,
		setEnabledSkillRefs,
		setActiveSkillRefs,
		enableAllSkills,
		disableAllSkills,
		refreshSkills,
		applyInstalledSkillSelectionState,
		applySkillSelectionState,
		applyWorkspaceSkillSelectionState,
		getCurrentEnabledSkillRefs,
		getCurrentActiveSkillRefs,
		getCurrentInstalledEnabledSkillRefs,
		getCurrentInstalledActiveSkillRefs,
		getCurrentInstalledEnabledSkillSelections,
		getCurrentActiveSkillSelections,
		restoreSessionSkillSelections,
		captureSkillSelectionSnapshot,
		restoreSkillSelectionSnapshot,
	} = useComposerSkills();

	const workspace = useComposerWorkspace({
		applyWorkspaceSkillSelectionState,
		getCurrentActiveSkillRefs,
	});

	const workspaceSelectionPending = workspace.selectionLoading;
	const workspaceControlsLocked = isInputLocked || isSubmitting || workspaceSelectionPending;

	const {
		conversationToolsState,
		getSelectionRevision: getToolSelectionRevision,
		setConversationToolsState,
		webSearchTemplates,
		setWebSearchTemplates,
		toolArgsBlocked,
		recomputeAttachedToolArgsBlocked: handleAttachedToolsChanged,
		clearAttachedToolValidation,
		applyConversationToolsFromChoices,
		applyWebSearchFromChoices,
	} = useComposerToolConfig({
		getAttachedToolEntries: getAttachedToolEntriesSnapshot,
	});

	const webSearchBlocked = getWebSearchConfiguration(webSearchTemplates, toolCatalog.data, toolCatalog.ready).blocked;

	const handleOpenConversationToolDetails = useCallback((entry: ConversationToolStateEntry) => {
		setToolDetailsState({ kind: 'choice', choice: entry.toolStoreChoice });
	}, []);

	const handleOpenAttachedToolDetails = useCallback((entry: AttachedToolEntry) => {
		setToolDetailsState({ kind: 'choice', choice: uiToolChoiceToToolStoreChoice(entry) });
	}, []);

	const attachedToolIdentityKeys = useMemo(() => {
		return new Set(attachedToolEntries.map(entry => toolIdentityKey(entry.target)));
	}, [attachedToolEntries]);

	const standaloneAttachments = useMemo(() => {
		const ownedAttachmentKeys = new Set<string>();
		for (const group of directoryGroups) {
			for (const attachmentKey of group.ownedAttachmentKeys) {
				ownedAttachmentKeys.add(attachmentKey);
			}
		}

		return attachments.filter(attachment => !ownedAttachmentKeys.has(attachmentIdentityKey(attachment)));
	}, [attachments, directoryGroups]);
	const missingAttachments = useMemo(
		() => attachments.filter(attachment => isAttachmentMissing(attachment)),
		[attachments]
	);
	const hasMissingAttachments = missingAttachments.length > 0;
	const hasInvalidAttachments = attachments.some(attachment => attachment.isError || isAttachmentMissing(attachment));
	const hasNewContinuationInput =
		hasText || attachments.length > 0 || attachmentHandles.length > 0 || appContext.length > 0;
	const continueAcceptedWithoutNewInput =
		submissionMode === 'continuation' && hasContinuationToSend && !hasNewContinuationInput;
	const acceptedContinuationSummary = acceptedContinuation
		? [
				acceptedContinuation.text !== undefined ? 'Text' : undefined,
				(acceptedContinuation.attachments?.length ?? 0) > 0
					? `${acceptedContinuation.attachments?.length} attachment${
							acceptedContinuation.attachments?.length === 1 ? '' : 's'
						}`
					: undefined,
				(acceptedContinuation.appContext?.length ?? 0) > 0
					? `${acceptedContinuation.appContext?.length} App context update${
							acceptedContinuation.appContext?.length === 1 ? '' : 's'
						}`
					: undefined,
				Object.keys(acceptedContinuation.defaults ?? {}).length > 0 ? 'Configuration' : undefined,
			].filter((value): value is string => value !== undefined)
		: [];
	const acceptedContinuationLabel = acceptedContinuationSummary.join(' · ') || 'Accepted input';

	const hasEditorChips =
		attachments.length > 0 ||
		attachmentHandles.length > 0 ||
		acceptedContinuation !== undefined ||
		removedStandaloneAttachments.length > 0 ||
		removedAttachmentHandles.length > 0 ||
		directoryGroups.length > 0 ||
		toolOutputs.length > 0 ||
		appContext.length > 0 ||
		sessionToolOutputs.length > 0 ||
		workflowResultSource !== undefined;

	useEffect(() => {
		return () => {
			if (externalMessageLoadReleaseTimerRef.current !== null) {
				window.clearTimeout(externalMessageLoadReleaseTimerRef.current);
				externalMessageLoadReleaseTimerRef.current = null;
			}
		};
	}, []);

	useEffect(() => {
		return () => {
			if (submitVisualFrameRef.current !== null) {
				window.cancelAnimationFrame(submitVisualFrameRef.current);
				submitVisualFrameRef.current = null;
			}
		};
	}, []);

	const handleInsertTemplateText = useCallback(
		(text: string) => {
			insertPlainTextAsSingleBlock(editor.tf, text);
			focusEditorAtEnd();
		},
		[editor.tf, focusEditorAtEnd]
	);

	const attachApprovedTemplateResourcePaths = useCallback(
		(paths: string[], canApply: () => boolean) => {
			return attachPathsAsAttachments(paths, undefined, {
				canApply,
			});
		},
		[attachPathsAsAttachments]
	);

	const handleAttachTool = useCallback(
		(item: UIToolCatalogEntry, autoExecute: boolean) => {
			const identityKey = toolIdentityKey(item.target);
			if (attachedToolIdentityKeys.has(identityKey)) {
				return;
			}

			insertToolSelectionNode(editor, item, autoExecute);
			handleAttachedToolsChanged();
		},
		[attachedToolIdentityKeys, editor, handleAttachedToolsChanged]
	);

	const handleDetachAttachedToolByKey = useCallback(
		(identityKey: string) => {
			if (!attachedToolIdentityKeys.has(identityKey)) {
				return;
			}

			removeToolByKey(editor, identityKey);
			handleAttachedToolsChanged();
		},
		[attachedToolIdentityKeys, editor, handleAttachedToolsChanged]
	);

	const handleSetAttachedToolAutoExecuteByKey = useCallback(
		(identityKey: string, autoExecute: boolean) => {
			if (!attachedToolIdentityKeys.has(identityKey)) {
				return;
			}

			setToolAutoExecuteByKey(editor, identityKey, autoExecute);
			handleAttachedToolsChanged();
		},
		[attachedToolIdentityKeys, editor, handleAttachedToolsChanged]
	);

	const handleRemoveAttachedTool = useCallback(
		(entry: AttachedToolEntry) => {
			handleDetachAttachedToolByKey(toolIdentityKey(entry.target));
		},
		[handleDetachAttachedToolByKey]
	);

	const handleRemoveAllAttachedTools = useCallback(
		(entries: AttachedToolEntry[]) => {
			if (entries.length === 0) {
				return;
			}

			const uniqueKeys = new Set<string>();

			for (const entry of entries) {
				const identityKey = toolIdentityKey(entry.target);
				if (!attachedToolIdentityKeys.has(identityKey) || uniqueKeys.has(identityKey)) {
					continue;
				}
				uniqueKeys.add(identityKey);
			}

			if (uniqueKeys.size === 0) {
				return;
			}

			for (const identityKey of uniqueKeys) {
				removeToolByKey(editor, identityKey);
			}

			handleAttachedToolsChanged();
		},
		[attachedToolIdentityKeys, editor, handleAttachedToolsChanged]
	);

	const handleEditAttachedToolOptions = useCallback(
		(entry: AttachedToolEntry) => {
			dispatchOpenToolArgs({ kind: 'attached', selectionID: entry.selectionID }, toolArgsEventTarget);
		},
		[toolArgsEventTarget]
	);

	const handleSetAttachedToolUserArgSchemaInstance = useCallback(
		(selectionID: string, newInstance: string) => {
			setAttachedToolUserArgSchemaInstanceBySelectionID(editor, selectionID, newInstance);
			handleAttachedToolsChanged();
		},
		[editor, handleAttachedToolsChanged]
	);

	const preEditConversationToolsRef = useRef<ConversationToolStateEntry[] | null>(null);
	const preEditWebSearchTemplatesRef = useRef<WebSearchChoiceTemplate[] | null>(null);
	const preEditToolSelectionIssuesRef = useRef<UIToolSelectionIssue[] | null>(null);
	const preEditMCPContextRef = useRef<UIMCPConversationContext | undefined | null>(null);
	const preEditEnabledSkillRefsRef = useRef<ArtifactRef[] | null>(null);
	const preEditActiveSkillRefsRef = useRef<ArtifactRef[] | null>(null);
	const preEditWorkspaceSelectionRef = useRef<WorkspaceConversationSelection | undefined | null>(null);

	const templateMenuOpen = useStoreState(templateMenu, 'open');
	const toolMenuOpen = useStoreState(toolMenu, 'open');
	const attachmentMenuOpen = useStoreState(attachmentMenu, 'open');
	const skillsMenuOpen = useStoreState(skillsMenu, 'open');
	const workspaceMenuOpen = useStoreState(workspaceMenu, 'open');
	const templateMenuEl = useStoreState(templateMenu, 'contentElement');
	const toolMenuEl = useStoreState(toolMenu, 'contentElement');
	const attachmentMenuEl = useStoreState(attachmentMenu, 'contentElement');
	const skillsMenuEl = useStoreState(skillsMenu, 'contentElement');
	const mcpMenuEl = useStoreState(mcpMenu, 'contentElement');
	const workspaceMenuEl = useStoreState(workspaceMenu, 'contentElement');

	const clearPreEditSnapshot = useCallback(() => {
		preEditConversationToolsRef.current = null;
		preEditWebSearchTemplatesRef.current = null;
		preEditToolSelectionIssuesRef.current = null;
		preEditMCPContextRef.current = null;
		preEditEnabledSkillRefsRef.current = null;
		preEditActiveSkillRefsRef.current = null;
		preEditWorkspaceSelectionRef.current = null;
	}, []);

	const closeAllMenus = useCallback(() => {
		templateMenu.hide();
		toolMenu.hide();
		attachmentMenu.hide();
		skillsMenu.hide();
		mcpMenu.hide();
		workspaceMenu.hide();
	}, [attachmentMenu, mcpMenu, skillsMenu, templateMenu, toolMenu, workspaceMenu]);

	useEffect(() => {
		if (!isActive || !isVisible) {
			closeAllMenus();
		}
	}, [closeAllMenus, isActive, isVisible]);

	useEffect(() => {
		if (!templateMenuOpen) {
			if (menuOpenedByShortcutRef.current.templates) {
				menuOpenedByShortcutRef.current.templates = false;
				requestAnimationFrame(() => {
					focusEditorPreservingSelection();
				});
			}
			return;
		}
		if (!menuOpenedByShortcutRef.current.templates) {
			return;
		}

		requestAnimationFrame(() => {
			focusMenuSearchOrFirstItem(templateMenuEl);
		});
	}, [focusEditorPreservingSelection, templateMenuEl, templateMenuOpen]);

	useEffect(() => {
		if (!toolMenuOpen) {
			if (menuOpenedByShortcutRef.current.tools) {
				menuOpenedByShortcutRef.current.tools = false;
				requestAnimationFrame(() => {
					focusEditorPreservingSelection();
				});
			}
			return;
		}
		if (!menuOpenedByShortcutRef.current.tools) {
			return;
		}

		requestAnimationFrame(() => {
			focusMenuSearchOrFirstItem(toolMenuEl);
		});
	}, [focusEditorPreservingSelection, toolMenuEl, toolMenuOpen]);

	useEffect(() => {
		if (!attachmentMenuOpen) {
			if (suppressNextAttachmentMenuFocusRestoreRef.current) {
				suppressNextAttachmentMenuFocusRestoreRef.current = false;
				menuOpenedByShortcutRef.current.attachments = false;
				return;
			}
			if (menuOpenedByShortcutRef.current.attachments) {
				menuOpenedByShortcutRef.current.attachments = false;
				requestAnimationFrame(() => {
					focusEditorPreservingSelection();
				});
			}
			return;
		}
		if (!menuOpenedByShortcutRef.current.attachments) {
			return;
		}

		requestAnimationFrame(() => {
			focusMenuSearchOrFirstItem(attachmentMenuEl);
		});
	}, [attachmentMenuEl, attachmentMenuOpen, focusEditorPreservingSelection]);

	useEffect(() => {
		if (!skillsMenuOpen) {
			if (menuOpenedByShortcutRef.current.skills) {
				menuOpenedByShortcutRef.current.skills = false;
				requestAnimationFrame(() => {
					focusEditorPreservingSelection();
				});
			}
			return;
		}
		if (!menuOpenedByShortcutRef.current.skills) {
			return;
		}

		requestAnimationFrame(() => {
			focusMenuSearchOrFirstItem(skillsMenuEl);
		});
	}, [focusEditorPreservingSelection, skillsMenuEl, skillsMenuOpen]);

	useEffect(() => {
		if (!mcpMenuOpen) {
			if (menuOpenedByShortcutRef.current.mcp) {
				menuOpenedByShortcutRef.current.mcp = false;
				requestAnimationFrame(() => {
					focusEditorPreservingSelection();
				});
			}
			return;
		}
		if (!menuOpenedByShortcutRef.current.mcp) {
			return;
		}

		requestAnimationFrame(() => {
			focusMenuSearchOrFirstItem(mcpMenuEl);
		});
	}, [focusEditorPreservingSelection, mcpMenuEl, mcpMenuOpen]);

	useEffect(() => {
		if (!workspaceMenuOpen) {
			if (menuOpenedByShortcutRef.current.workspace) {
				menuOpenedByShortcutRef.current.workspace = false;
				requestAnimationFrame(() => {
					focusEditorPreservingSelection();
				});
			}
			return;
		}
		if (!menuOpenedByShortcutRef.current.workspace) {
			return;
		}

		requestAnimationFrame(() => {
			focusMenuSearchOrFirstItem(workspaceMenuEl);
		});
	}, [focusEditorPreservingSelection, workspaceMenuEl, workspaceMenuOpen]);

	const openTemplatePicker = useCallback(() => {
		if (isInputLocked) {
			return;
		}

		menuOpenedByShortcutRef.current.templates = true;
		closeAllMenus();
		templateMenu.show();
		templateButtonRef.current?.focus({ preventScroll: true });
	}, [closeAllMenus, isInputLocked, templateMenu]);

	const openToolPicker = useCallback(() => {
		if (isInputLocked) {
			return;
		}

		menuOpenedByShortcutRef.current.tools = true;
		closeAllMenus();
		toolMenu.show();
		toolButtonRef.current?.focus({ preventScroll: true });
	}, [closeAllMenus, isInputLocked, toolMenu]);

	const openAttachmentPicker = useCallback(() => {
		if (isInputLocked) {
			return;
		}

		menuOpenedByShortcutRef.current.attachments = true;
		closeAllMenus();
		attachmentMenu.show();
		attachmentButtonRef.current?.focus({ preventScroll: true });
	}, [attachmentMenu, closeAllMenus, isInputLocked]);

	const openSkillsPicker = useCallback(() => {
		if (isInputLocked) {
			return;
		}

		menuOpenedByShortcutRef.current.skills = true;
		closeAllMenus();
		skillsMenu.show();
	}, [closeAllMenus, isInputLocked, skillsMenu]);

	const openMCPPicker = useCallback(() => {
		if (isInputLocked) {
			return;
		}

		menuOpenedByShortcutRef.current.mcp = true;
		closeAllMenus();
		mcpMenu.show();
	}, [closeAllMenus, isInputLocked, mcpMenu]);

	const openWorkspacePicker = useCallback(() => {
		if (workspaceControlsLocked) {
			return;
		}

		menuOpenedByShortcutRef.current.workspace = true;
		closeAllMenus();
		workspaceMenu.show();
	}, [closeAllMenus, workspaceControlsLocked, workspaceMenu]);

	const getDraftIdentity = useCallback(
		() =>
			JSON.stringify({
				submissionContextKey: getSubmissionContextKey?.(),
				restoreVersion: externalMessageRestoreVersionRef.current,
				document: editor.children,
				attachmentDraft: captureAttachmentDraft(),
				attachmentHandles: attachmentHandlesRef.current,
				removedAttachmentHandles: removedAttachmentHandlesRef.current,
				workflowAttachmentRoutes,
				workflowResultSource,
				toolsRevision: getToolSelectionRevision(),
				mcpRevision: mcp.getSelectionRevision(),
				toolOutputs,
				appContext,
				enabledSkills: getCurrentInstalledEnabledSkillRefs(),
				activeSkills: getCurrentActiveSkillRefs(),
				workspace: workspace.getSelectionSnapshot(),
				instructions: systemPrompt.selectedSessionInstructionOverrides,
				additionalInstructions: systemPrompt.additionalSessionInstructionText,
				includeModelDefault: systemPrompt.includeModelDefaultPreference,
				renderOnlySkillRefs,
			}),
		// Preparation updates are backend-readiness updates. They must not
		// make an unchanged authored draft look newer than an accepted send.
		[
			getSubmissionContextKey,
			editor,
			captureAttachmentDraft,
			workflowAttachmentRoutes,
			workflowResultSource,
			getToolSelectionRevision,
			mcp,
			toolOutputs,
			appContext,
			getCurrentInstalledEnabledSkillRefs,
			getCurrentActiveSkillRefs,
			workspace,
			systemPrompt,
			renderOnlySkillRefs,
		]
	);
	const getDraftIdentityRef = useRef(getDraftIdentity);
	const submissionAcceptedRef = useRef(onSubmissionAccepted);

	useLayoutEffect(() => {
		getDraftIdentityRef.current = getDraftIdentity;
		submissionAcceptedRef.current = onSubmissionAccepted;
	}, [getDraftIdentity, onSubmissionAccepted]);

	const isSendButtonEnabled = useMemo(() => {
		if (continueAcceptedWithoutNewInput) {
			return !runtimeActionsLocked && !isSubmitting && !submissionBlockedReason;
		}
		if (
			isInputLocked ||
			isSubmitting ||
			submissionBlockedReason ||
			workflowInput?.blocksSubmission ||
			externalMessageRestoreFailed ||
			workspace.blockingError ||
			toolArgsBlocked ||
			webSearchBlocked ||
			toolSelectionIssues.length > 0 ||
			hasInvalidAttachments ||
			toolOutputs.length > 0 ||
			mcp.submissionIssue ||
			mcp.argumentsBlocked
		) {
			return false;
		}

		if (hasText || hasContinuationToSend) {
			return true;
		}

		const hasAttachments = attachments.length > 0 || attachmentHandles.length > 0;
		const hasCapturedAppContext = appContext.length > 0;
		const hasWorkflowData = workflowInput?.hasSubmissionData ?? false;
		const hasResultSource = workflowResultSource !== undefined;
		const allowsEmptyWorkflowSubmission = workflowInput?.allowsEmptySubmission ?? false;

		return (
			hasAttachments || hasCapturedAppContext || hasWorkflowData || hasResultSource || allowsEmptyWorkflowSubmission
		);
	}, [
		attachments.length,
		attachmentHandles.length,
		hasContinuationToSend,
		hasText,
		isInputLocked,
		isSubmitting,
		runtimeActionsLocked,
		continueAcceptedWithoutNewInput,
		hasInvalidAttachments,
		mcp.submissionIssue,
		toolOutputs.length,
		appContext.length,
		workflowInput?.allowsEmptySubmission,
		workflowInput?.blocksSubmission,
		workflowInput?.hasSubmissionData,
		submissionBlockedReason,
		workflowResultSource,
		externalMessageRestoreFailed,
		workspace.blockingError,
		toolArgsBlocked,
		webSearchBlocked,
		toolSelectionIssues.length,
		mcp.argumentsBlocked,
	]);

	const { formRef, onKeyDown } = useEnterSubmit({
		isBusy: isGenerating || isSubmitting,
		canSubmit: () => isSendButtonEnabled && !isSubmittingRef.current,
		insertSoftBreak: () => {
			editor.tf.insertSoftBreak();
		},
	});

	const handleEditorKeyDown = useCallback(
		(event: ReactKeyboardEvent<HTMLDivElement>) => {
			onKeyDown(event);
			if (event.defaultPrevented) {
				return;
			}
			if (event.key !== 'PageUp' && event.key !== 'PageDown') {
				return;
			}

			const editorElement = contentRef.current;
			if (!editorElement) {
				return;
			}

			event.preventDefault();
			event.stopPropagation();

			const direction = event.key === 'PageDown' ? 1 : -1;
			const delta = Math.max(120, editorElement.clientHeight * 0.85) * direction;
			const maxTop = Math.max(0, editorElement.scrollHeight - editorElement.clientHeight);
			editorElement.scrollTop = Math.max(0, Math.min(maxTop, editorElement.scrollTop + delta));
		},
		[contentRef, onKeyDown]
	);

	const setSubmitting = useCallback((next: boolean, options?: { deferVisual?: boolean }) => {
		isSubmittingRef.current = next;

		if (submitVisualFrameRef.current !== null) {
			window.cancelAnimationFrame(submitVisualFrameRef.current);
			submitVisualFrameRef.current = null;
		}

		if (next && options?.deferVisual) {
			submitVisualFrameRef.current = window.requestAnimationFrame(() => {
				submitVisualFrameRef.current = null;
				setIsSubmitting(current => (current === next ? current : next));
			});
			return;
		}

		setIsSubmitting(current => (current === next ? current : next));
	}, []);

	const handleTemplateRendered = useCallback((skillRef: ArtifactRef) => {
		setRenderOnlySkillRefs(previous =>
			normalizeSkillRefs([...previous, { rootID: skillRef.rootID, artifactID: skillRef.artifactID }])
		);
	}, []);

	const clearComposerTransientState = useCallback(
		(invalidateExternalRestore = true) => {
			setDraftEpoch(current => current + 1);
			if (invalidateExternalRestore) {
				externalMessageRestoreVersionRef.current += 1;
				isLoadingExternalMessageRef.current = false;
				if (externalMessageLoadReleaseTimerRef.current !== null) {
					window.clearTimeout(externalMessageLoadReleaseTimerRef.current);
					externalMessageLoadReleaseTimerRef.current = null;
				}
			}
			sessionConfigurationRestoreVersionRef.current += 1;
			setExternalMessageRestorePending(false);
			setExternalMessageRestoreFailed(false);
			closeAllMenus();
			setSubmitError(undefined);
			setSubmitting(false);
			setToolDetailsState(null);
			setToolArgsTarget(null);
			clearAttachments();
			setToolOutputs([]);
			setAppContext([]);
			replaceAttachmentHandles([]);
			replaceRemovedAttachmentHandles([]);
			clearAttachedToolValidation();
			setWorkflowAttachmentRoutes({});
			setWorkflowResultSource(undefined);
			setRenderOnlySkillRefs([]);
			preservedConfigurationRef.current = undefined;
		},
		[
			clearAttachedToolValidation,
			clearAttachments,
			closeAllMenus,
			replaceAttachmentHandles,
			replaceRemovedAttachmentHandles,
			setSubmitting,
		]
	);

	const resetEditor = useCallback(() => {
		clearComposerTransientState();
		resetEditorDocument();
	}, [clearComposerTransientState, resetEditorDocument]);

	const acknowledgeSubmission = useCallback(
		(identity: string): boolean => {
			if (getDraftIdentityRef.current() !== identity) {
				return false;
			}

			const choices = getAttachedTools(editor).map(choice => uiToolChoiceToToolStoreChoice(choice));
			resetEditor();
			clearPreEditSnapshot();
			if (choices.length > 0) {
				setConversationToolsState(previous => mergeConversationToolsWithNewChoices(previous, choices));
			}
			return true;
		},
		[clearPreEditSnapshot, editor, resetEditor, setConversationToolsState]
	);

	const captureSubmissionPayload = useCallback(
		(draftIdentity = ''): EditorSubmitPayload => {
			const text = editor.api.string([]);
			const attachedTools = getAttachedTools(editor);
			const explicitChoices = attachedTools.map(choice => uiToolChoiceToToolStoreChoice(choice));
			const conversationChoices = conversationToolsToChoices(conversationToolsState);
			const webSearchChoices = buildWebSearchChoicesForSubmit(webSearchTemplates);
			const finalToolChoices = dedupeToolChoices([...explicitChoices, ...conversationChoices, ...webSearchChoices]);
			const nonSessionSkillRefs = normalizeSkillRefs([
				...systemPrompt.selectedInstructionSkillRefs,
				...renderOnlySkillRefs,
			]);
			const routedAttachments = workflowAttachmentInputsFromComposer({
				sourceAttachments: attachments,
				attachmentHandles,
				destinations: workflowAttachmentDestinations,
				destinationByAttachmentKey: workflowAttachmentRoutes,
			});

			return {
				text,
				draftIdentity,
				continueAfterStaging: submissionMode === 'continuation' && continuationCanContinue,
				...(preservedConfigurationRef.current
					? {
							preservedConfiguration: structuredClone(preservedConfigurationRef.current),
						}
					: {}),
				existingAttachmentHandles: routedAttachments.sharedAttachmentHandles,
				additionalSessionInstructionText: systemPrompt.additionalSessionInstructionText.trim() || undefined,
				selectedSessionInstructionOverrides:
					systemPrompt.selectedSessionInstructionOverrides.length > 0
						? structuredClone(systemPrompt.selectedSessionInstructionOverrides)
						: undefined,
				includeModelDefault: systemPrompt.includeModelDefaultPreference,
				attachedTools,
				attachments: routedAttachments.sharedSourceAttachments,
				...(routedAttachments.workflowAttachments.length > 0
					? { workflowAttachments: routedAttachments.workflowAttachments }
					: {}),
				toolOutputs,
				appContext: structuredClone(appContext),
				finalToolChoices,
				mcpContext: mcp.mcpContext,
				enabledSkillRefs: getCurrentInstalledEnabledSkillRefs(),
				activeSkillRefs: getCurrentInstalledActiveSkillRefs(),
				enabledSkillSelections: getCurrentInstalledEnabledSkillSelections(),
				activeSkillSelections: getCurrentActiveSkillSelections(),
				workspaceSelection: workspace.getSelectionSnapshot(),
				workspacePlan: workspace.plan,
				...(nonSessionSkillRefs.length > 0 ? { nonSessionSkillRefs } : {}),
				...(toolSelectionIssues.length > 0 ? { unresolvedToolSelections: structuredClone(toolSelectionIssues) } : {}),
				...(workflowResultSource ? { workflowResultSource } : {}),
			};
		},
		[
			attachmentHandles,
			attachments,
			continuationCanContinue,
			conversationToolsState,
			editor,
			getCurrentActiveSkillSelections,
			getCurrentInstalledActiveSkillRefs,
			getCurrentInstalledEnabledSkillRefs,
			getCurrentInstalledEnabledSkillSelections,
			mcp.mcpContext,
			renderOnlySkillRefs,
			submissionMode,
			systemPrompt,
			toolOutputs,
			appContext,
			toolSelectionIssues,
			webSearchTemplates,
			workflowAttachmentDestinations,
			workflowAttachmentRoutes,
			workflowResultSource,
			workspace,
		]
	);

	const doSubmit = useCallback(async () => {
		if (submissionBlockedReason) {
			setSubmitError(submissionBlockedReason);
			return;
		}
		if (workflowInput?.blocksSubmission) {
			setSubmitError(workflowInput.accessibleLabel);
			return;
		}

		if (isSubmittingRef.current || isInputLocked || !isSendButtonEnabled) {
			return;
		}

		closeAllMenus();
		setSubmitError(undefined);
		setSubmitting(true);

		chatTrace('editor.submit.requested', {
			submissionMode,
			editingMessage: editingMessageId !== null,
			textLength: editor.api.string([]).length,
			attachmentCount: attachments.length + attachmentHandles.length,
			toolOutputCount: toolOutputs.length,
			mcpServerCount: mcp.selectedServerCount,
		});

		const submittedAt = new Date().toISOString();
		let didSend = false;
		let submissionStarted = false;
		let submittedDraftIdentity: string | undefined;

		try {
			submittedDraftIdentity = getDraftIdentityRef.current();
			const textToSend = editor.api.string([]);
			const finalToolOutputs = toolOutputs;
			const hasNonEmptyText = textToSend.trim().length > 0;
			const hasAttachmentsToSend = attachments.length > 0 || attachmentHandles.length > 0;
			const hasToolOutputsToSend = finalToolOutputs.length > 0;
			const hasCapturedAppContext = appContext.length > 0;
			const hasWorkflowData = workflowInput?.hasSubmissionData ?? false;
			const hasResultSource = workflowResultSource !== undefined;
			const allowsEmptyWorkflowSubmission = workflowInput?.allowsEmptySubmission ?? false;

			if (
				!hasNonEmptyText &&
				!hasAttachmentsToSend &&
				!hasToolOutputsToSend &&
				!hasCapturedAppContext &&
				!hasContinuationToSend &&
				!hasWorkflowData &&
				!hasResultSource &&
				!allowsEmptyWorkflowSubmission
			) {
				setSubmitError('Nothing to send. Add a message, attachment, app context, or workflow input.');
				return;
			}

			const payload = {
				...captureSubmissionPayload(submittedDraftIdentity),
				submittedAt,
			};
			onDismissExternalError?.();
			if (submissionMode === 'message') {
				submissionStarted = true;
				onSubmissionStarted?.();
			}

			await onSubmit(payload);

			chatTrace('editor.submit.accepted', {
				submissionMode,
				editingMessage: editingMessageId !== null,
				draftIdentityLength: submittedDraftIdentity.length,
			});
			setSubmitError(undefined);
			didSend = true;
		} catch (error: unknown) {
			chatReportError('editor.submit.failed', error, {
				submissionMode,
				editingMessage: editingMessageId !== null,
			});
			setSubmitError(error instanceof Error ? error.message : workflowSessionSubmissionFailureMessage());
			if (submissionStarted) {
				onSubmissionFailed?.();
			}
		} finally {
			setSubmitting(false);

			if (didSend && submittedDraftIdentity !== undefined && acknowledgeSubmission(submittedDraftIdentity)) {
				submissionAcceptedRef.current?.();
			}
		}
	}, [
		acknowledgeSubmission,
		attachments,
		attachmentHandles,
		captureSubmissionPayload,
		workflowResultSource,
		closeAllMenus,
		editor,
		hasContinuationToSend,
		isInputLocked,
		isSendButtonEnabled,
		mcp,
		onSubmit,
		onSubmissionFailed,
		onSubmissionStarted,
		onDismissExternalError,
		setSubmitting,
		toolOutputs,
		appContext,
		submissionBlockedReason,
		workflowInput,
		submissionMode,
		editingMessageId,
	]);

	const submitPrimaryAction = useCallback(() => {
		if (!isSendButtonEnabled || isSubmittingRef.current) {
			return;
		}
		if (continueAcceptedWithoutNewInput && onContinueAcceptedContinuation) {
			onContinueAcceptedContinuation();
			return;
		}

		void doSubmit();
	}, [continueAcceptedWithoutNewInput, doSubmit, isSendButtonEnabled, onContinueAcceptedContinuation]);

	const handleSubmit: SubmitEventHandler<HTMLFormElement> = event => {
		event.preventDefault();
		submitPrimaryAction();
	};

	const captureDraft = useCallback((): EditorExternalMessage => {
		const attachedChoices = getAttachedTools(editor);
		const finalChoices = dedupeToolChoices([
			...attachedChoices,
			...conversationToolsToChoices(conversationToolsState),
			...buildWebSearchChoicesForSubmit(webSearchTemplates),
		]);

		return {
			text: editor.api.string([]),
			editorDocument: structuredClone(editor.children),
			conversationToolsState: structuredClone(conversationToolsState),
			webSearchTemplates: structuredClone(webSearchTemplates),
			renderOnlySkillRefs: structuredClone(renderOnlySkillRefs),
			...(preservedConfigurationRef.current
				? { sessionConfiguration: structuredClone(preservedConfigurationRef.current) }
				: {}),
			attachments: structuredClone(attachments),
			attachmentDraft: captureAttachmentDraft(),
			attachmentHandles: structuredClone(attachmentHandles),
			removedAttachmentHandles: structuredClone(removedAttachmentHandles),
			toolChoices: structuredClone(finalChoices),
			toolSelectionIssues: structuredClone(toolSelectionIssues),
			mcpContext: mcp.mcpContext ? structuredClone(mcp.mcpContext) : undefined,
			toolOutputs: structuredClone(toolOutputs),
			appContext: structuredClone(appContext),
			enabledSkillRefs: structuredClone(getCurrentEnabledSkillRefs()),
			activeSkillRefs: structuredClone(getCurrentActiveSkillRefs()),
			skillSelectionSnapshot: captureSkillSelectionSnapshot(),
			workspaceSelection: workspace.getSelectionSnapshot(),
			workflowResultSource: workflowResultSource ? structuredClone(workflowResultSource) : undefined,
			workflowAttachmentRoutes: structuredClone(workflowAttachmentRoutes),
		};
	}, [
		attachmentHandles,
		attachments,
		captureAttachmentDraft,
		captureSkillSelectionSnapshot,
		conversationToolsState,
		editor,
		getCurrentActiveSkillRefs,
		getCurrentEnabledSkillRefs,
		mcp.mcpContext,
		removedAttachmentHandles,
		renderOnlySkillRefs,
		toolOutputs,
		appContext,
		toolSelectionIssues,
		webSearchTemplates,
		workflowAttachmentRoutes,
		workflowResultSource,
		workspace,
	]);

	const setDraftText = useCallback(
		(text: string) => {
			closeAllMenus();
			setSubmitError(undefined);
			replaceEditorDocument(buildEditorValueFromPlainText(text), 'end');

			window.requestAnimationFrame(() => {
				focusEditorAtEnd();
			});
		},
		[closeAllMenus, focusEditorAtEnd, replaceEditorDocument]
	);

	const setDraftTextIfEmpty = useCallback(
		(text: string) => {
			if (text.trim().length === 0 || hasTextRef.current) {
				return false;
			}

			setDraftText(text);
			return true;
		},
		[hasTextRef, setDraftText]
	);

	const handleEditorDocumentChange = useCallback(() => {
		const didProcessChange = onEditorChange();
		if (!didProcessChange) {
			return;
		}

		if (isLoadingExternalMessageRef.current) {
			return;
		}

		handleAttachedToolsChanged();

		// Typing changes only the message body. It must not repeatedly ask the
		// backend to recompute workflow target or model readiness.

		if (submitError && !externalMessageRestoreFailed) {
			setSubmitError(undefined);
		}

		// Empty text is not an edit cancellation. Immutable handles,
		// Workflow data, App context, and result provenance can remain.
		// Only the explicit Cancel action leaves edit mode.
	}, [externalMessageRestoreFailed, handleAttachedToolsChanged, onEditorChange, submitError]);

	const restoreSessionConfiguration = useCallback(
		async (
			configuration: SessionConfiguration,
			{ invalidateExternalMessageLoad = true, manageRestoreLock = true }: SessionConfigurationRestoreOptions = {}
		) => {
			const restoreVersion = sessionConfigurationRestoreVersionRef.current + 1;
			sessionConfigurationRestoreVersionRef.current = restoreVersion;

			const isCurrentRestore = () => sessionConfigurationRestoreVersionRef.current === restoreVersion;
			preservedConfigurationRef.current = structuredClone(configuration);

			if (invalidateExternalMessageLoad) {
				externalMessageRestoreVersionRef.current += 1;
			}
			if (manageRestoreLock) {
				setExternalMessageRestorePending(true);
				setExternalMessageRestoreFailed(false);
			}
			setSubmitError(undefined);
			setToolOutputs([]);
			clearAttachedToolValidation();
			clearAttachments();
			applyConversationToolsFromChoices([]);
			applyWebSearchFromChoices([]);
			setToolSelectionIssues([]);
			mcp.clear();

			const restoreErrors: string[] = [];

			try {
				await workspace.detachWorkspace();
			} catch (error) {
				restoreErrors.push(
					`Workspace reset failed: ${
						error instanceof Error ? error.message : 'the existing Workspace selection could not be cleared'
					}`
				);
			}
			if (!isCurrentRestore()) {
				return;
			}

			try {
				await applyInstalledSkillSelectionState([], []);
			} catch (error) {
				restoreErrors.push(
					`Skill reset failed: ${
						error instanceof Error ? error.message : 'the existing Skill selection could not be cleared'
					}`
				);
			}
			if (!isCurrentRestore()) {
				return;
			}

			try {
				const tools = await hydrateSessionToolOverrides(configuration.tools);
				if (!isCurrentRestore()) {
					return;
				}
				applyConversationToolsFromChoices(tools.choices);
				applyWebSearchFromChoices(tools.choices);
				setToolSelectionIssues(tools.issues);
			} catch (error) {
				restoreErrors.push(
					`Tools could not be restored: ${
						error instanceof Error ? error.message : 'saved Tool selections are unavailable'
					}`
				);
			}

			if (!isCurrentRestore()) {
				return;
			}

			try {
				const context = await hydrateSessionMCPOverrides(configuration.mcp);
				if (!isCurrentRestore()) {
					return;
				}
				mcp.restoreContext(context);
			} catch (error) {
				restoreErrors.push(
					`MCP context could not be restored: ${
						error instanceof Error ? error.message : 'saved MCP selections are unavailable'
					}`
				);
			}
			if (!isCurrentRestore()) {
				return;
			}

			try {
				await workspace.restoreSessionIntent(configuration.workspace);
			} catch (error) {
				restoreErrors.push(
					`Workspace could not be restored: ${
						error instanceof Error ? error.message : 'saved Workspace selections are unavailable'
					}`
				);
			}
			if (!isCurrentRestore()) {
				return;
			}

			try {
				const enabledSelections = sessionArtifactSelectionsFromOverrides(configuration.skills);
				const activeSelections = sessionActiveSkillSelectionsFromOverrides(configuration.activeSkills);

				await restoreSessionSkillSelections(enabledSelections, activeSelections);
			} catch (error) {
				restoreErrors.push(
					`Skills could not be restored: ${
						error instanceof Error ? error.message : 'saved Skill selections are unavailable'
					}`
				);
			}

			if (!isCurrentRestore()) {
				return;
			}

			if (manageRestoreLock) {
				setExternalMessageRestorePending(false);
			}
			if (restoreErrors.length > 0) {
				const message = `Some saved Composer settings could not be restored:\n${restoreErrors.join('\n')}`;
				setExternalMessageRestoreFailed(true);
				setSubmitError(message);
				throw new Error(message);
			}
		},
		[
			applyConversationToolsFromChoices,
			applyInstalledSkillSelectionState,
			applyWebSearchFromChoices,
			clearAttachedToolValidation,
			clearAttachments,
			restoreSessionSkillSelections,
			mcp,
			workspace,
		]
	);
	const loadExternalMessage = useCallback(
		async (incoming: EditorExternalMessage): Promise<boolean> => {
			if (incoming.appendToDraft) {
				if (isInputLocked || isSubmittingRef.current) {
					throw new Error('The composer is busy. The App message was not added.');
				}
				const end = editor.api.end([]);
				if (!end) {
					throw new Error('The composer document is unavailable.');
				}
				const separator = editor.api.string([]).length > 0 ? '\n\n' : '';
				editor.tf.select(end);
				insertPlainTextAsSingleBlock(editor.tf, `${separator}${incoming.text}`);
				handleEditorDocumentChange();
				focusEditorAtEnd();
				return true;
			}

			const restoreVersion = ++externalMessageRestoreVersionRef.current;
			sessionConfigurationRestoreVersionRef.current += 1;
			const isCurrent = () => externalMessageRestoreVersionRef.current === restoreVersion;

			if (externalMessageLoadReleaseTimerRef.current !== null) {
				window.clearTimeout(externalMessageLoadReleaseTimerRef.current);
				externalMessageLoadReleaseTimerRef.current = null;
			}

			isLoadingExternalMessageRef.current = true;
			chatTrace('editor.external-message.restore.requested', {
				editingMessage: incoming.isEditing === true,
				textLength: incoming.text?.length ?? 0,
				sourceAttachmentCount: incoming.attachments?.length ?? 0,
				attachmentHandleCount: incoming.attachmentHandles?.length ?? 0,
				removedAttachmentHandleCount: incoming.removedAttachmentHandles?.length ?? 0,
				workflowAttachmentRouteCount: Object.keys(incoming.workflowAttachmentRoutes ?? {}).length,
				hasWorkflowData: incoming.workflowData !== undefined,
				hasResultSource: incoming.workflowResultSource !== undefined,
				hasSessionConfiguration: incoming.sessionConfiguration !== undefined,
			});

			try {
				// External MCP/App drafts are not message edits.
				if (incoming.isEditing && !preEditConversationToolsRef.current) {
					preEditConversationToolsRef.current = conversationToolsState;
				}
				if (incoming.isEditing && !preEditWebSearchTemplatesRef.current) {
					preEditWebSearchTemplatesRef.current = webSearchTemplates;
				}
				if (incoming.isEditing && !preEditToolSelectionIssuesRef.current) {
					preEditToolSelectionIssuesRef.current = toolSelectionIssues;
				}
				if (incoming.isEditing && preEditMCPContextRef.current === null) {
					preEditMCPContextRef.current = mcp.mcpContext;
				}
				if (incoming.isEditing && !preEditEnabledSkillRefsRef.current) {
					preEditEnabledSkillRefsRef.current = getCurrentEnabledSkillRefs();
				}
				if (incoming.isEditing && !preEditActiveSkillRefsRef.current) {
					preEditActiveSkillRefsRef.current = getCurrentActiveSkillRefs();
				}
				if (incoming.isEditing && preEditWorkspaceSelectionRef.current === null) {
					preEditWorkspaceSelectionRef.current = workspace.getSelectionSnapshot();
				}

				clearComposerTransientState(false);
				setExternalMessageRestorePending(true);
				setExternalMessageRestoreFailed(false);
				preservedConfigurationRef.current = incoming.sessionConfiguration
					? structuredClone(incoming.sessionConfiguration)
					: undefined;

				// Configuration restoration clears Composer context state.
				// It must complete before text, immutable handles, routed
				// workflow attachments, and explicit draft choices are applied.
				if (incoming.sessionConfiguration) {
					try {
						await restoreSessionConfiguration(incoming.sessionConfiguration, {
							invalidateExternalMessageLoad: false,
							manageRestoreLock: false,
						});
					} catch {
						// The lower-level restore has already recorded a
						// user-visible error and locked submission. Keep the
						// editable draft available so the user can replace or
						// discard unavailable saved selections.
					}

					if (!isCurrent()) {
						return false;
					}
				}

				replaceEditorDocument(
					incoming.editorDocument
						? structuredClone(incoming.editorDocument)
						: buildEditorValueFromPlainText(incoming.text ?? ''),
					'end'
				);
				chatTrace('editor.external-message.restore.document-applied', {
					editingMessage: incoming.isEditing === true,
					requestedTextLength: incoming.text?.length ?? 0,
					documentTextLength: editor.api.string([]).length,
				});

				if (incoming.attachmentDraft) {
					restoreAttachmentDraft(incoming.attachmentDraft);
				} else {
					loadAttachmentsFromMessage(incoming.attachments);
				}

				const nextAttachmentHandles = uniqueAttachmentHandles(structuredClone(incoming.attachmentHandles ?? []));
				const activeHandleKeys = new Set(nextAttachmentHandles.map(handle => attachmentHandleKey(handle)));

				replaceAttachmentHandles(nextAttachmentHandles);
				replaceRemovedAttachmentHandles(
					uniqueAttachmentHandles(structuredClone(incoming.removedAttachmentHandles ?? [])).filter(
						handle => !activeHandleKeys.has(attachmentHandleKey(handle))
					)
				);
				setWorkflowResultSource(incoming.workflowResultSource);
				setWorkflowAttachmentRoutes(structuredClone(incoming.workflowAttachmentRoutes ?? {}));

				const replaceContextWithoutSessionConfiguration =
					incoming.editorDocument !== undefined ||
					(incoming.isEditing === true && incoming.sessionConfiguration === undefined);
				// A local snapshot is a complete replacement. Undefined MCP
				// or Workspace values mean that the original draft had none.
				if (replaceContextWithoutSessionConfiguration || incoming.toolChoices !== undefined) {
					const choices = incoming.toolChoices ?? [];
					applyConversationToolsFromChoices(choices);
					applyWebSearchFromChoices(choices);
					setToolSelectionIssues(incoming.toolSelectionIssues ?? []);
				}
				if (incoming.conversationToolsState !== undefined) {
					setConversationToolsState(structuredClone(incoming.conversationToolsState));
				}
				if (incoming.webSearchTemplates !== undefined) {
					setWebSearchTemplates(structuredClone(incoming.webSearchTemplates));
				}
				setRenderOnlySkillRefs(structuredClone(incoming.renderOnlySkillRefs ?? []));

				if (replaceContextWithoutSessionConfiguration || incoming.mcpContext !== undefined) {
					mcp.restoreContext(incoming.mcpContext);
				}

				if (replaceContextWithoutSessionConfiguration || incoming.workspaceSelection !== undefined) {
					await workspace.restoreSelection(incoming.workspaceSelection);
					if (!isCurrent()) {
						return false;
					}
				}
				if (incoming.skillSelectionSnapshot) {
					await restoreSkillSelectionSnapshot(incoming.skillSelectionSnapshot);
				} else if (
					replaceContextWithoutSessionConfiguration ||
					incoming.enabledSkillRefs !== undefined ||
					incoming.activeSkillRefs !== undefined
				) {
					await applySkillSelectionState(incoming.enabledSkillRefs ?? [], incoming.activeSkillRefs ?? []);
				}
				if (!isCurrent()) {
					return false;
				}
				setToolOutputs(incoming.toolOutputs ?? []);
				setAppContext(structuredClone(incoming.appContext ?? []));
				chatTrace('editor.external-message.restore.applied', {
					editingMessage: incoming.isEditing === true,
					documentTextLength: editor.api.string([]).length,
					attachmentHandleCount: nextAttachmentHandles.length,
					removedAttachmentHandleCount: uniqueAttachmentHandles(incoming.removedAttachmentHandles ?? []).length,
					workflowAttachmentRouteCount: Object.keys(incoming.workflowAttachmentRoutes ?? {}).length,
					hasWorkflowResultSource: incoming.workflowResultSource !== undefined,
				});
				return isCurrent();
			} finally {
				if (isCurrent()) {
					setExternalMessageRestorePending(false);
					externalMessageLoadReleaseTimerRef.current = window.setTimeout(() => {
						if (isCurrent()) {
							externalMessageLoadReleaseTimerRef.current = null;
							isLoadingExternalMessageRef.current = false;
						}
					}, 0);
				}
			}
		},
		[
			isInputLocked,
			handleEditorDocumentChange,
			focusEditorAtEnd,
			applyConversationToolsFromChoices,
			applySkillSelectionState,
			applyWebSearchFromChoices,
			clearComposerTransientState,
			conversationToolsState,
			getCurrentActiveSkillRefs,
			getCurrentEnabledSkillRefs,
			loadAttachmentsFromMessage,
			replaceAttachmentHandles,
			replaceRemovedAttachmentHandles,
			restoreAttachmentDraft,
			restoreSessionConfiguration,
			restoreSkillSelectionSnapshot,
			setConversationToolsState,
			setWebSearchTemplates,
			mcp,
			replaceEditorDocument,
			toolSelectionIssues,
			webSearchTemplates,
			workspace,
			editor.api,
			editor.tf,
		]
	);
	useImperativeHandle(
		ref,
		() => ({
			focus: () => {
				focusEditorAtEnd();
			},
			openTemplateMenu: () => {
				openTemplatePicker();
			},
			openToolMenu: () => {
				openToolPicker();
			},
			openAttachmentMenu: () => {
				openAttachmentPicker();
			},
			openSystemPromptMenu: () => {
				openSkillsPicker();
			},
			openSkillsMenu: () => {
				openSkillsPicker();
			},
			openMCPMenu: () => {
				openMCPPicker();
			},
			openWorkspaceMenu: () => {
				openWorkspacePicker();
			},
			clearWorkspace: () => {
				void workspace.detachWorkspace();
			},
			loadExternalMessage,
			setDraftText,
			setDraftTextIfEmpty,
			resetEditor: () => {
				resetEditor();
				clearPreEditSnapshot();
			},
			setConversationToolsFromChoices: applyConversationToolsFromChoices,
			setToolSelectionIssues,
			setWebSearchFromChoices: applyWebSearchFromChoices,
			setMCPContextFromMessage: context => {
				mcp.restoreContext(context);
			},
			clearMCPContext: () => {
				mcp.clear();
			},
			applyAttachmentsDrop: payload => !isInputLocked && !isSubmittingRef.current && applyAttachmentsDrop(payload),
			setSkillStateFromMessage: (enabledRefs, activeRefs) => {
				void applySkillSelectionState(enabledRefs, activeRefs);
			},
			setWorkspaceSelectionFromMessage: selection => {
				void workspace.restoreSelection(selection);
			},
			restoreSessionConfiguration,
			isDraftUnchanged: identity => getDraftIdentityRef.current() === identity,
			captureDraft,
			captureSubmissionPayload,
			restoreDraft: async draft => {
				if (!(await loadExternalMessage(draft))) {
					throw new Error('The local composer draft restore was superseded.');
				}
			},
			acknowledgeSubmission,
		}),
		[
			acknowledgeSubmission,
			isInputLocked,
			applyConversationToolsFromChoices,
			applyAttachmentsDrop,
			captureDraft,
			captureSubmissionPayload,
			applySkillSelectionState,
			applyWebSearchFromChoices,
			clearPreEditSnapshot,
			focusEditorAtEnd,
			loadExternalMessage,
			mcp,
			openAttachmentPicker,
			openMCPPicker,
			openSkillsPicker,
			openTemplatePicker,
			openToolPicker,
			openWorkspacePicker,
			resetEditor,
			restoreSessionConfiguration,
			setDraftText,
			setDraftTextIfEmpty,
			workspace,
		]
	);

	const handleCancelEditing = useCallback(() => {
		// ComposerBox restores the model, instructions, Workflow, and
		// editor snapshot in one ordered operation. Starting another
		// Workspace/Skill restore here would race that operation.
		cancelEditing();
	}, [cancelEditing]);

	const sendActionText =
		submissionMode === 'continuation'
			? continueAcceptedWithoutNewInput
				? 'Continue response with saved input/results'
				: continuationCanContinue
					? 'Send and continue'
					: 'Stage input for pending Tools'
			: editingMessageId
				? 'Replace and start'
				: (workflowInput?.submitLabel ?? 'Send message');

	const submitVisibleError = userVisibleError(submitError);
	const externalVisibleError = userVisibleError(externalError);
	const preparationVisibleError = userVisibleError(preparationFailure?.message);
	const displayedError = submitVisibleError ?? externalVisibleError ?? preparationVisibleError;

	return (
		<div className="mx-0 flex max-h-128 w-full min-w-0 flex-col overflow-hidden">
			<form ref={formRef} noValidate onSubmit={handleSubmit} className="max-h-full">
				{displayedError && preparationFailure?.message === displayedError ? (
					<div className="mx-4 mt-3">
						<WorkflowPreparationNotice failure={preparationFailure} />
					</div>
				) : displayedError ? (
					<div className="alert alert-error mx-4 mt-3 mb-1 flex items-start gap-2 text-sm" role="alert">
						<FiAlertTriangle size={16} className="mt-0.5" />
						<span className="min-w-0 grow wrap-break-word whitespace-pre-wrap">{displayedError}</span>
						{externalMessageRestoreFailed ? (
							<button
								type="button"
								className="btn btn-warning btn-xs shrink-0 rounded-lg"
								disabled={isInputLocked || isSubmitting}
								onClick={() => {
									// This is an explicit user decision to use
									// the currently visible values instead of
									// unavailable restored configuration.
									setExternalMessageRestoreFailed(false);
									setSubmitError(undefined);
								}}
							>
								Use current choices
							</button>
						) : null}
					</div>
				) : null}

				{externalNotice ? (
					<output className="alert alert-info mx-4 mt-3 mb-1 text-sm">
						<span>{externalNotice}</span>
					</output>
				) : null}

				{mcp.submissionIssue ? (
					<output className="text-warning mx-4 mt-2 block text-xs">{mcp.submissionIssue}</output>
				) : null}
				{hasInvalidAttachments && !hasMissingAttachments ? (
					<p className="text-warning mx-4 mt-2 text-xs">Remove unreadable or oversized attachments before sending.</p>
				) : null}

				{hasMissingAttachments ? (
					<div className="alert alert-warning mx-4 mt-3 mb-1 flex items-start gap-2 text-sm" role="alert">
						<FiAlertTriangle size={16} className="mt-0.5 shrink-0" />
						<div className="min-w-0 flex-1">
							<div>
								{missingAttachments.length} attachment{missingAttachments.length === 1 ? '' : 's'} can no longer be
								found at the saved local path.
							</div>
							<div className="mt-1 text-xs">
								Ignore unavailable attachments to move them to Not added. Review the draft, then submit manually.
							</div>
						</div>
						<button
							type="button"
							className="btn btn-warning btn-xs shrink-0 rounded-lg"
							disabled={isInputLocked || isSubmitting}
							onClick={() => {
								ignoreMissingAttachments();
								setSubmitError(undefined);
							}}
						>
							Ignore unavailable
						</button>
					</div>
				) : null}

				{submissionMode === 'continuation' && !continuationCanContinue ? (
					<output className="text-base-content/60 mx-4 mt-2 block text-xs">
						Your input will be used after the pending tools are resolved.
					</output>
				) : null}
				{submissionMode === 'continuation' && onStartNewWorkflowMessage ? (
					<div className="mx-4 mt-2 flex justify-end">
						<button type="button" className="btn btn-ghost btn-xs rounded-lg" onClick={onStartNewWorkflowMessage}>
							Start a new workflow message
						</button>
					</div>
				) : null}

				{toolSelectionIssues.length > 0 ? (
					<div className="alert alert-warning mx-4 mt-3 mb-1 block text-sm">
						<p>Some saved Tool selections are unavailable. Remove and reselect them before sending.</p>
						{toolSelectionIssues.map(issue => (
							<div key={issue.selection.choiceID} className="mt-2 flex items-start gap-2">
								<div className="min-w-0 flex-1">
									<div>{issue.selection.target.name}</div>
									<div className="text-xs">{issue.message}</div>
								</div>
								<button
									type="button"
									className="btn btn-ghost btn-xs"
									disabled={isInputLocked || isSubmitting}
									onClick={() => {
										setToolSelectionIssues(previous =>
											previous.filter(value => value.selection.choiceID !== issue.selection.choiceID)
										);
									}}
								>
									Remove selection
								</button>
							</div>
						))}
					</div>
				) : null}

				{toolOutputs.length > 0 ? (
					<output className="alert alert-warning mx-4 mt-3 mb-1 flex items-start gap-2 text-sm">
						<FiTool size={16} className="mt-0.5" />
						<span>Remove carried Tool results before sending. Runtime results remain owned by their response.</span>
					</output>
				) : null}

				<Plate editor={editor} onChange={handleEditorDocumentChange}>
					<div className="bg-base-100 border-base-200 mx-1 flex max-h-full min-h-0 max-w-full min-w-0 flex-[1_1_auto] overflow-hidden rounded-2xl border p-0">
						<div className="flex min-h-0 min-w-0 grow flex-col p-0">
							{editingMessageId ? (
								<div className="flex min-h-0 items-center justify-end gap-2 pt-1 pr-3 pb-0 text-xs">
									<div className="flex items-center gap-2">
										<FiEdit2 size={14} />
										<span>Replacing this message starts a new execution and replaces later conversation content.</span>
									</div>
									<button
										type="button"
										className="btn btn-circle btn-neutral btn-xs shrink-0"
										onClick={handleCancelEditing}
										disabled={isSubmitting || externalMessageRestorePending}
										title="Cancel Edit"
									>
										<FiX size={14} />
									</button>
								</div>
							) : null}

							<div className="flex min-h-18 min-w-0 grow gap-2 overflow-hidden px-2 py-1">
								<PlateContent
									ref={contentRef}
									placeholder="Type message..."
									spellCheck={false}
									autoCorrect="off"
									autoCapitalize="off"
									readOnly={isInputLocked || !isActive || !isVisible}
									tabIndex={isActive && isVisible ? 0 : -1}
									onKeyDown={handleEditorKeyDown}
									onPaste={onEditorPaste}
									scrollSelectionIntoView={scrollSelectionIntoEditorView}
									className="max-h-96 min-w-0 flex-1 resize-none overflow-x-hidden overflow-y-auto overscroll-contain bg-transparent p-1 wrap-break-word whitespace-break-spaces tab-2 outline-none focus:outline-none"
									style={{
										fontSize: 14,
										lineHeight: 1.5,
										whiteSpace: 'break-spaces',
										tabSize: 2,
										minHeight: '4.5rem',
										boxSizing: 'border-box',
										overflowAnchor: 'none',
										overscrollBehavior: 'contain',
									}}
								/>
							</div>

							<div className="w-full min-w-0 shrink-0 items-center overflow-x-auto overscroll-contain p-1 text-xs">
								{hasEditorChips ? (
									<div
										className="app-scrollbar-thin flex w-max shrink-0 flex-nowrap items-center gap-1 p-1"
										style={{ scrollbarGutter: 'stable' }}
									>
										{acceptedContinuation ? (
											<output
												className="bg-info/10 text-info-content flex shrink-0 items-center gap-2 rounded-2xl px-2 py-1 text-xs"
												data-editor-accepted-continuation
												aria-label={`Accepted staged continuation input: ${acceptedContinuationLabel}`}
												title={`Accepted staged continuation input: ${acceptedContinuationLabel}`}
											>
												<FiCheck size={13} aria-hidden="true" />
												<span>Staged input</span>
												<span className="text-base-content/60">{acceptedContinuationLabel}</span>
											</output>
										) : null}
										{workflowResultSource ? (
											<div
												className="bg-base-200 flex shrink-0 items-center gap-2 rounded-2xl px-2 py-1 text-xs"
												data-editor-workflow-result-source
												title="This draft retains its relationship to an execution result."
											>
												<FiGitBranch size={13} aria-hidden="true" />
												<span>Execution result source</span>
												<button
													type="button"
													className="btn btn-ghost btn-xs text-error rounded-lg px-1"
													disabled={isInputLocked || isSubmitting}
													onClick={() => {
														setWorkflowResultSource(undefined);
													}}
													aria-label="Remove execution result source"
												>
													<FiX size={13} />
												</button>
											</div>
										) : null}
										{appContext.length > 0 ? (
											<div className="bg-base-200 flex shrink-0 items-center gap-2 rounded-2xl px-2 py-1 text-xs">
												<span>Captured App context ({appContext.length})</span>
												<button
													type="button"
													className="btn btn-ghost btn-xs rounded-lg"
													disabled={isInputLocked || isSubmitting}
													onClick={() => {
														setAppContext([]);
													}}
													aria-label="Remove captured App context"
												>
													<FiX size={13} />
												</button>
											</div>
										) : null}
										<ComposerAttachmentChipCollection
											attachments={standaloneAttachments}
											removedAttachments={removedStandaloneAttachments}
											attachmentHandles={attachmentHandles}
											removedAttachmentHandles={removedAttachmentHandles}
											onRemoveAttachment={handleRemoveAttachment}
											onRemoveAttachmentHandle={handleRemoveAttachmentHandle}
											onRestoreAttachments={handleRestoreStandaloneAttachments}
											onRestoreAttachmentHandles={handleRestoreAttachmentHandles}
											onClearAttachmentChoices={handleClearStandaloneAttachmentChoices}
											onChangeAttachmentContentBlockMode={handleChangeAttachmentContentBlockMode}
											disabled={isInputLocked || isSubmitting}
										/>

										{directoryGroups.map(group => (
											<DirectoryChip
												key={group.id}
												group={group}
												attachments={attachments}
												onChangeAttachmentContentBlockMode={handleChangeAttachmentContentBlockMode}
												onRemoveDirectoryGroup={handleRemoveDirectoryGroup}
												onRemoveDirectoryAttachments={handleRemoveDirectoryAttachments}
												onRestoreDirectoryAttachments={handleRestoreDirectoryAttachments}
												onRemoveOverflowDir={handleRemoveOverflowDir}
												disabled={isInputLocked || isSubmitting}
											/>
										))}

										<SessionToolActivityChips
											runtimeCalls={[]}
											runtimeOutputs={sessionToolOutputs}
											draftOutputs={toolOutputs}
											onRunCall={onRunSessionToolCall}
											onRetryCall={onRetrySessionToolCall}
											onSkipCall={onSkipSessionToolCall}
											onUseError={onCompleteSessionToolCallAsError}
											onInspectCall={call => {
												setToolDetailsState({ kind: 'call', call });
											}}
											onInspectOutput={output => {
												setToolDetailsState({ kind: 'output', output });
											}}
											onRemoveDraftOutput={output => {
												setToolOutputs(previous => previous.filter(candidate => candidate.id !== output.id));
											}}
										/>
									</div>
								) : null}

								<fieldset disabled={runtimeActionsLocked || isSubmitting} className="m-0 min-w-0 shrink-0 border-0 p-0">
									{reviewItemCount > 0 || fastForwardActionCount > 0 || fastForwardWaitingCount > 0 ? (
										<div className="border-base-content/10 mt-1 border-t pt-1">
											<div className="app-scrollbar-thin flex min-w-max items-center gap-2 overflow-x-auto overscroll-contain p-1">
												{fastForwardActionCount > 0 ? (
													<>
														<button
															type="button"
															className="btn btn-primary btn-xs shrink-0 rounded-lg"
															disabled={fastForwardWaitingCount > 0}
															onClick={() => {
																onFastForward(true);
															}}
															title="Approve once, run every currently actionable Tool, and continue the current response."
														>
															<FiFastForward size={13} />
															{fastForwardApprovalCount > 0 ? 'Approve, run & submit' : 'Run & submit'}
														</button>
														<button
															type="button"
															className="btn btn-neutral btn-xs shrink-0 rounded-lg"
															disabled={fastForwardWaitingCount > 0}
															onClick={() => {
																onFastForward(false);
															}}
															title="Approve once and run every currently actionable Tool without continuing the response."
														>
															<FiPlay size={13} />
															{fastForwardApprovalCount > 0 ? 'Approve & run' : 'Run all'}
														</button>
													</>
												) : null}
												{fastForwardWaitingCount > 0 ? (
													<output className="text-base-content/60 shrink-0 px-1">
														Waiting for {fastForwardWaitingCount} Tool action
														{fastForwardWaitingCount === 1 ? '' : 's'}…
													</output>
												) : null}
												{reviewItemCount > 0 ? (
													<button
														type="button"
														className="btn btn-ghost btn-xs shrink-0 rounded-lg"
														onClick={onOpenReview}
													>
														<FiClipboard size={13} />
														Review {reviewItemCount}
													</button>
												) : null}
											</div>
										</div>
									) : null}

									<ComposerRuntimeActions
										calls={sessionToolCalls}
										workItems={workflowManualItems}
										stagedAppContextUpdateCount={stagedAppContextUpdateCount}
										approvalToolCallKeys={approvalToolCallKeys}
										approvalWorkflowWorkItemKeys={approvalWorkflowWorkItemKeys}
										onRequestToolApproval={onRequestToolApproval}
										onRequestWorkflowApproval={onRequestWorkflowApproval}
										onRunCall={onRunSessionToolCall}
										onRetryCall={onRetrySessionToolCall}
										onSkipCall={onSkipSessionToolCall}
										onUseError={onCompleteSessionToolCallAsError}
										onInspectCall={call => {
											setToolDetailsState({ kind: 'call', call });
										}}
										onExecuteWorkItem={onExecuteWorkflowWorkItem}
										onRetryWorkItem={onRetryWorkflowWorkItem}
										onDiscardStagedAppContext={onDiscardStagedAppContext}
									/>
								</fieldset>
							</div>
						</div>

						<div className="flex shrink-0 flex-col items-end justify-end gap-2 p-1">
							{workflowInput?.visible ? (
								<HoverTip content={workflowInput.accessibleLabel} placement="left">
									<button
										type="button"
										className={`btn btn-circle btn-sm bg-base-100 relative shrink-0 border-2 ${
											workflowInput.state === UIWorkflowAdditionalInputState.Incomplete ||
											workflowInput.state === UIWorkflowAdditionalInputState.Invalid ||
											workflowInput.state === UIWorkflowAdditionalInputState.Unavailable
												? 'border-error text-error'
												: workflowInput.state === UIWorkflowAdditionalInputState.Loading
													? 'border-base-content/30'
													: 'border-base-content/20 text-base-content/70'
										}`}
										onClick={workflowInput.open}
										aria-label={workflowInput.accessibleLabel}
										disabled={isInputLocked || isSubmitting}
									>
										{workflowInput.state === UIWorkflowAdditionalInputState.Loading ? (
											<span className="loading loading-spinner loading-xs" aria-hidden="true" />
										) : workflowInput.state === UIWorkflowAdditionalInputState.Incomplete ||
										  workflowInput.state === UIWorkflowAdditionalInputState.Invalid ||
										  workflowInput.state === UIWorkflowAdditionalInputState.Unavailable ? (
											<FiAlertTriangle size={17} aria-hidden="true" />
										) : (
											<FiSliders size={17} aria-hidden="true" />
										)}
										<span className="sr-only">{workflowInput.accessibleLabel}</span>
										{workflowInput.state === UIWorkflowAdditionalInputState.Edited ? (
											<FiCheck
												className="bg-base-100 absolute right-0 bottom-0 rounded-full"
												size={10}
												aria-hidden="true"
											/>
										) : null}
									</button>
								</HoverTip>
							) : null}

							<HoverTip content={submissionBlockedReason ?? sendActionText} placement="left">
								<button
									type="button"
									className={`btn btn-circle btn-neutral btn-sm shrink-0 ${!isSendButtonEnabled ? 'btn-disabled' : ''}`}
									disabled={!isSendButtonEnabled}
									onClick={() => {
										if (!isSendButtonEnabled) {
											return;
										}
										submitPrimaryAction();
									}}
									aria-label={sendActionText}
								>
									<FiSend size={18} />
								</button>
							</HoverTip>
						</div>
					</div>

					<EditorBottomBar
						draftEpoch={draftEpoch}
						onAttachFiles={handleAttachFiles}
						onAttachDirectory={handleAttachDirectory}
						onAttachURL={handleAttachURL}
						onOpenAttachmentUrlModal={() => {
							suppressNextAttachmentMenuFocusRestoreRef.current = true;
						}}
						onUrlAttachmentModalClose={() => {
							focusEditorAtEnd();
						}}
						onTemplateRendered={handleTemplateRendered}
						attachments={attachments}
						directoryGroups={directoryGroups}
						removedStandaloneAttachments={removedStandaloneAttachments}
						attachmentHandles={attachmentHandles}
						removedAttachmentHandles={removedAttachmentHandles}
						workflowAttachmentDestinations={workflowAttachmentDestinations}
						workflowAttachmentDestinationByKey={workflowAttachmentRoutes}
						onWorkflowAttachmentDestinationChange={(attachmentKey, destination) => {
							setWorkflowAttachmentRoutes(previous => ({
								...previous,
								[attachmentKey]: destination,
							}));
						}}
						onInsertTemplateText={handleInsertTemplateText}
						onAttachApprovedTemplateResourcePaths={attachApprovedTemplateResourcePaths}
						templateMenuState={templateMenu}
						toolMenuState={toolMenu}
						attachmentMenuState={attachmentMenu}
						skillsMenuState={skillsMenu}
						mcpMenuState={mcpMenu}
						workspaceMenuState={workspaceMenu}
						workspaceState={workspace}
						templateButtonRef={templateButtonRef}
						toolButtonRef={toolButtonRef}
						attachmentButtonRef={attachmentButtonRef}
						toolArgsEventTarget={toolArgsEventTarget}
						shortcutConfig={shortcutConfig}
						attachedToolEntries={attachedToolEntries}
						conversationToolsState={conversationToolsState}
						setConversationToolsState={setConversationToolsState}
						onAttachTool={handleAttachTool}
						onDetachToolByKey={handleDetachAttachedToolByKey}
						onSetAttachedToolAutoExecute={handleSetAttachedToolAutoExecuteByKey}
						webSearchTemplates={webSearchTemplates}
						setWebSearchTemplates={setWebSearchTemplates}
						toolCatalog={toolCatalog}
						onRemoveAttachedTool={handleRemoveAttachedTool}
						onRemoveAllAttachedTools={handleRemoveAllAttachedTools}
						onEditAttachedToolOptions={handleEditAttachedToolOptions}
						onOpenAttachedToolDetails={handleOpenAttachedToolDetails}
						onOpenConversationToolDetails={handleOpenConversationToolDetails}
						allSkills={allSkills}
						skillsLoading={skillsLoading}
						templateSkills={templateSkills}
						enabledSkillRefs={installedEnabledSkillRefs}
						activeSkillRefs={installedActiveSkillRefs}
						setEnabledSkillRefs={setEnabledSkillRefs}
						setActiveSkillRefs={setActiveSkillRefs}
						onEnableAllSkills={enableAllSkills}
						onDisableAllSkills={disableAllSkills}
						onRefreshSkills={refreshSkills}
						systemPrompt={systemPrompt}
						agentSkills={agentSkills}
						agentSkillsLoading={agentSkillsLoading}
						agentSkillsError={agentSkillsError}
						workspaceActiveSkillRefs={activeSkillRefs}
						isInputLocked={workspaceControlsLocked || !isActive || !isVisible}
						mcpState={mcp}
						skillsLoadError={skillsLoadError}
					/>
				</Plate>
			</form>

			<ToolDetailsModal
				state={isActive ? toolDetailsState : null}
				onClose={() => {
					setToolDetailsState(null);
				}}
			/>

			<ToolArgsModalHost
				attachedToolEntries={attachedToolEntries}
				setAttachedToolUserArgSchemaInstance={handleSetAttachedToolUserArgSchemaInstance}
				conversationToolsState={conversationToolsState}
				setConversationToolsState={setConversationToolsState}
				toolArgsTarget={isActive ? toolArgsTarget : null}
				setToolArgsTarget={setToolArgsTarget}
				recomputeAttachedToolArgsBlocked={handleAttachedToolsChanged}
				webSearchTemplates={webSearchTemplates}
				setWebSearchTemplates={setWebSearchTemplates}
				toolCatalog={toolCatalog}
			/>
		</div>
	);
});
