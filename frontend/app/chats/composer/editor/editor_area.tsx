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
	FiEdit2,
	FiFastForward,
	FiGitBranch,
	FiPlay,
	FiSend,
	FiSliders,
	FiTool,
	FiTrash2,
	FiX,
} from 'react-icons/fi';

import { useMenuStore, useStoreState } from '@ariakit/react';
import { Plate, PlateContent } from 'platejs/react';

import type { ArtifactRef } from '@/spec/artifact';
import type { AttachmentHandle, AttachmentsDroppedPayload } from '@/spec/attachment';
import type { Continuation, SessionConfiguration } from '@/spec/session/base';
import type { UIMCPConversationContext } from '@/spec/session/ui_mcp';
import type {
	UIToolCall,
	UIToolCatalogEntry,
	UIToolOutput,
	UIToolSelectionIssue,
	UIToolStoreChoice,
} from '@/spec/session/ui_tool';
import type { WorkflowResultSourceReference, WorkflowSessionPreparationFailure } from '@/spec/session/workflow';
import type { WorkflowEntryAttachmentDestination } from '@/spec/session/workflow_base';
import type { ToolArgsTarget } from '@/spec/tool';
import type { WorkspaceConversationSelection } from '@/spec/workspace';
import { UIWorkflowAdditionalInputState } from '@/spec/session/ui_workflow';

import type { ShortcutConfig } from '@/lib/keyboard_shortcuts';

import { useEnterSubmit } from '@/hooks/use_enter_submit';
import { useTools } from '@/hooks/use_tool';

import { normalizeSkillRefs } from '@/apis/skill_management';
import { toolIdentityKey } from '@/apis/tool_management';

import { HoverTip } from '@/components/hover_tip';

import type { EditorExternalMessage, EditorSubmitPayload } from '@/chats/composer/editor/editor_types';
import type { AttachedToolEntry } from '@/chats/composer/platedoc/tool_document_ops';
import type { ComposerAgentSkillContext } from '@/chats/composer/skills/use_agent_skill_context';
import type { SystemPromptController } from '@/chats/composer/skills/use_system_prompt';
import type { ConversationToolStateEntry } from '@/chats/composer/tools/lib/conversation_tool_utils';
import type { ToolDetailsState } from '@/chats/composer/tools/tool_details_modal';
import type { WebSearchChoiceTemplate } from '@/chats/composer/tools/websearch_utils';
import type { WorkflowComposerInputControl } from '@/chats/workflowsession/workflowsession_draft';
import type { WorkflowManualWorkItem } from '@/chats/workflowsession/workflowsession_lifecycle';
import { attachmentIdentityKey } from '@/attachments/attachment_presentation';
import { CapturedAttachmentChips } from '@/attachments/captured_attachment_chips';
import { DirectoryChip } from '@/chats/composer/attachments/attachment_directory_chip';
import { isAttachmentMissing } from '@/chats/composer/attachments/attachment_editor_utils';
import { StandaloneAttachmentsChip } from '@/chats/composer/attachments/attachment_standalone_chips';
import { useComposerAttachments } from '@/chats/composer/attachments/use_composer_attachments';
import { EditorBottomBar } from '@/chats/composer/editor/editor_bottom_bar';
import { SessionToolActivityChips } from '@/chats/composer/editor/session_tool_activity_chips';
import { useComposerMCP } from '@/chats/composer/mcp/use_composer_mcp';
import { buildEditorValueFromPlainText, insertPlainTextAsSingleBlock } from '@/chats/composer/platedoc/platedoc_utils';
import {
	getAttachedTools,
	insertToolSelectionNode,
	removeToolByKey,
	setAttachedToolUserArgSchemaInstanceBySelectionID,
	setToolAutoExecuteByKey,
} from '@/chats/composer/platedoc/tool_document_ops';
import { useComposerDocument } from '@/chats/composer/platedoc/use_composer_document';
import { useComposerSkills } from '@/chats/composer/skills/use_composer_skills';
import { useComposerToolConfig } from '@/chats/composer/toolruntime/use_composer_tool_config';
import { dispatchOpenToolArgs, useOpenToolArgs } from '@/chats/composer/toolruntime/use_open_toolargs_event';
import {
	conversationToolsToChoices,
	mergeConversationToolsWithNewChoices,
} from '@/chats/composer/tools/lib/conversation_tool_utils';
import { dedupeToolChoices, uiToolChoiceToToolStoreChoice } from '@/chats/composer/tools/lib/tool_choice_utils';
import { ToolDetailsModal } from '@/chats/composer/tools/tool_details_modal';
import { ToolArgsModalHost } from '@/chats/composer/tools/tool_user_args_host';
import { buildWebSearchChoicesForSubmit } from '@/chats/composer/tools/websearch_utils';
import { useComposerWorkspace } from '@/chats/composer/workspaces/use_composer_workspace';
import { hydrateSessionMCPOverrides, hydrateSessionToolOverrides } from '@/chats/workflowsession/base_composer_restore';
import {
	sessionActiveSkillSelectionsFromOverrides,
	sessionArtifactSelectionsFromOverrides,
} from '@/chats/workflowsession/base_configuration';
import { workflowAttachmentInputsFromComposer } from '@/chats/workflowsession/workflow_attachment_routing';
import { WorkflowPreparationNotice } from '@/chats/workflowsession/workflow_preparation_notice';
import { WorkflowWorkItemChips } from '@/chats/workflowsession/workflow_work_item_chips';
import { workflowSessionSubmissionFailureMessage } from '@/chats/workflowsession/workflowsession_presentation';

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
	loadExternalMessage: (msg: EditorExternalMessage) => void;
	setDraftText: (text: string) => void;
	setDraftTextIfEmpty: (text: string) => boolean;
	resetEditor: () => void;
	setConversationToolsFromChoices: (tools: UIToolStoreChoice[]) => void;
	setToolSelectionIssues: (issues: UIToolSelectionIssue[]) => void;
	setMCPContextFromMessage: (context?: UIMCPConversationContext) => void;
	clearMCPContext: () => void;
	setWebSearchFromChoices: (tools: UIToolStoreChoice[]) => void;
	applyAttachmentsDrop: (payload: AttachmentsDroppedPayload) => void;
	setSkillStateFromMessage: (enabledRefs: ArtifactRef[], activeRefs: ArtifactRef[]) => void;
	setWorkspaceSelectionFromMessage: (selection?: WorkspaceConversationSelection) => void;
	restoreSessionConfiguration: (configuration: SessionConfiguration) => Promise<void>;
	isDraftUnchanged: (identity: string) => boolean;
	captureDraft: () => EditorExternalMessage;
	captureSubmissionPayload: (draftIdentity?: string) => EditorSubmitPayload;
	restoreDraft: (draft: EditorExternalMessage) => void;
	acknowledgeSubmission: (identity: string) => boolean;
}

interface EditorAreaProps {
	isGenerating: boolean;
	isActive: boolean;
	isVisible: boolean;
	isInputLocked: boolean;
	externalError?: string;
	externalNotice?: string;
	preparationFailure?: WorkflowSessionPreparationFailure;
	onDismissExternalError?: () => void;
	hasPendingAdmission?: boolean;
	onRetryPendingSubmission?: () => Promise<void>;
	submissionContextKey?: string;
	submissionBlockedReason?: string;
	onDraftTextChange: (text: string) => void;
	onPreparationIntentChange?: () => void;
	submissionMode?: 'message' | 'continuation';
	continuationCanContinue?: boolean;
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

export const EditorArea = forwardRef<EditorAreaHandle, EditorAreaProps>(function EditorArea(
	{
		isGenerating,
		isInputLocked: inputLocked,
		externalError,
		externalNotice,
		preparationFailure,
		onDismissExternalError,
		hasPendingAdmission = false,
		onRetryPendingSubmission,
		submissionContextKey,
		submissionBlockedReason,
		onDraftTextChange,
		onPreparationIntentChange,
		isActive,
		isVisible,
		submissionMode = 'message',
		continuationCanContinue = false,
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
	const preparationIntentChangeRef = useRef(onPreparationIntentChange);
	const preparationIntentTimerRef = useRef<number | null>(null);

	useLayoutEffect(() => {
		preparationIntentChangeRef.current = onPreparationIntentChange;
	}, [onPreparationIntentChange]);

	const schedulePreparationIntentChange = useCallback(() => {
		if (preparationIntentTimerRef.current !== null) {
			return;
		}

		preparationIntentTimerRef.current = window.setTimeout(() => {
			preparationIntentTimerRef.current = null;
			preparationIntentChangeRef.current?.();
		}, 120);
	}, []);

	useEffect(() => {
		return () => {
			if (preparationIntentTimerRef.current !== null) {
				window.clearTimeout(preparationIntentTimerRef.current);
				preparationIntentTimerRef.current = null;
			}
		};
	}, []);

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
		ignoreMissingAttachments,
		loadAttachmentsFromMessage,
	} = useComposerAttachments({
		isBusy: isGenerating,
		focusEditorAtEnd,
	});

	const [submitError, setSubmitError] = useState<string | null>(null);
	const [isSubmitting, setIsSubmitting] = useState(false);
	const isSubmittingRef = useRef(false);
	const submitVisualFrameRef = useRef<number | null>(null);

	const [toolOutputs, setToolOutputs] = useState<UIToolOutput[]>([]);
	const [attachmentHandles, setAttachmentHandles] = useState<AttachmentHandle[]>([]);
	const [workflowAttachmentRoutes, setWorkflowAttachmentRoutes] = useState<Record<string, string>>({});
	const [workflowResultSource, setWorkflowResultSource] = useState<WorkflowResultSourceReference>();
	const [renderOnlySkillRefs, setRenderOnlySkillRefs] = useState<ArtifactRef[]>([]);
	const preservedConfigurationRef = useRef<SessionConfiguration | undefined>(undefined);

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
	} = useComposerSkills();

	const workspace = useComposerWorkspace({
		applyWorkspaceSkillSelectionState,
		getCurrentActiveSkillRefs,
	});

	const workspaceSelectionPending = workspace.selectionLoading;
	const workspaceControlsLocked = isInputLocked || isSubmitting || workspaceSelectionPending;

	const {
		conversationToolsState,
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

	const handleOpenConversationToolDetails = useCallback((entry: ConversationToolStateEntry) => {
		setToolDetailsState({ kind: 'choice', choice: entry.toolStoreChoice });
	}, []);

	const handleOpenAttachedToolDetails = useCallback((entry: AttachedToolEntry) => {
		setToolDetailsState({ kind: 'choice', choice: uiToolChoiceToToolStoreChoice(entry) });
	}, []);

	const attachedToolIdentityKeys = useMemo(() => {
		return new Set(attachedToolEntries.map(entry => toolIdentityKey(entry.target)));
	}, [attachedToolEntries]);

	const attachedToolPreparationKey = useMemo(
		() =>
			JSON.stringify(
				attachedToolEntries.map(entry => ({
					target: entry.target,
					autoExecute: entry.autoExecute,
					userArgSchemaInstance: entry.userArgSchemaInstance,
				}))
			),
		[attachedToolEntries]
	);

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
	const hasNewContinuationInput =
		hasText || attachments.length > 0 || attachmentHandles.length > 0 || mcp.selectedServerCount > 0;
	const continueAcceptedWithoutNewInput =
		submissionMode === 'continuation' &&
		hasContinuationToSend &&
		acceptedContinuation !== undefined &&
		!hasNewContinuationInput;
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
		directoryGroups.length > 0 ||
		toolOutputs.length > 0 ||
		workflowResultSource !== undefined ||
		sessionToolCalls.length > 0 ||
		sessionToolOutputs.length > 0 ||
		workflowManualItems.length > 0;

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
			insertPlainTextAsSingleBlock(editor, text);
			focusEditorAtEnd();
		},
		[editor, focusEditorAtEnd]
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

	const restorePreEditContext = useCallback(() => {
		const previousConversationTools = preEditConversationToolsRef.current;
		const previousWebSearchTemplates = preEditWebSearchTemplatesRef.current;
		const previousMCPContext = preEditMCPContextRef.current;
		const previousEnabledSkills = preEditEnabledSkillRefsRef.current;
		const previousActiveSkills = preEditActiveSkillRefsRef.current;
		const previousWorkspace = preEditWorkspaceSelectionRef.current;

		if (previousConversationTools) {
			setConversationToolsState(previousConversationTools);
		}
		if (previousWebSearchTemplates) {
			setWebSearchTemplates(previousWebSearchTemplates);
		}
		if (preEditToolSelectionIssuesRef.current) {
			setToolSelectionIssues(preEditToolSelectionIssuesRef.current);
		}
		if (previousMCPContext !== null) {
			mcp.restoreContext(previousMCPContext ?? undefined);
		}
		if (previousEnabledSkills || previousActiveSkills) {
			void applySkillSelectionState(
				previousEnabledSkills ?? getCurrentEnabledSkillRefs(),
				previousActiveSkills ?? getCurrentActiveSkillRefs()
			);
		}
		if (previousWorkspace !== null) {
			void workspace.restoreSelection(previousWorkspace);
		}

		clearPreEditSnapshot();
	}, [
		applySkillSelectionState,
		clearPreEditSnapshot,
		getCurrentActiveSkillRefs,
		getCurrentEnabledSkillRefs,
		mcp,
		setConversationToolsState,
		setWebSearchTemplates,
		workspace,
	]);

	const getDraftIdentity = useCallback(
		() =>
			JSON.stringify({
				submissionContextKey,
				document: editor.children,
				attachments,
				attachmentHandles,
				workflowAttachmentRoutes,
				workflowResultSource,
				tools: conversationToolsState,
				webSearch: webSearchTemplates,
				mcp: mcp.mcpContext,
				toolOutputs,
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
			submissionContextKey,
			editor,
			attachments,
			attachmentHandles,
			workflowAttachmentRoutes,
			workflowResultSource,
			conversationToolsState,
			webSearchTemplates,
			mcp.mcpContext,
			toolOutputs,
			getCurrentInstalledEnabledSkillRefs,
			getCurrentActiveSkillRefs,
			workspace,
			systemPrompt,
			renderOnlySkillRefs,
		]
	);
	const getDraftIdentityRef = useRef(getDraftIdentity);

	useEffect(() => {
		// Preparation is a backend-owned read. This only coalesces local intent
		// changes before the complete request is sent to that backend read.
		schedulePreparationIntentChange();
	}, [
		activeSkillRefs,
		attachedToolPreparationKey,
		attachmentHandles,
		attachments,
		conversationToolsState,
		mcp.mcpContext,
		renderOnlySkillRefs,
		schedulePreparationIntentChange,
		systemPrompt.additionalSessionInstructionText,
		systemPrompt.includeModelDefault,
		systemPrompt.selectedInstructionSourceKeys,
		toolOutputs,
		workflowAttachmentRoutes,
		workflowResultSource,
		webSearchTemplates,
		workspace.plan,
		workspace.selection,
	]);

	useLayoutEffect(() => {
		getDraftIdentityRef.current = getDraftIdentity;
	}, [getDraftIdentity]);
	const isSendButtonEnabled = useMemo(() => {
		if (
			isInputLocked ||
			isSubmitting ||
			submissionBlockedReason ||
			workflowInput?.blocksSubmission ||
			externalMessageRestoreFailed ||
			workspace.blockingError ||
			toolArgsBlocked ||
			toolSelectionIssues.length > 0 ||
			mcp.argumentsBlocked
		) {
			return false;
		}

		if (hasText || hasContinuationToSend) {
			return true;
		}

		const hasAttachments = attachments.length > 0 || attachmentHandles.length > 0;
		const hasOutputs = toolOutputs.length > 0;
		const hasMCPContent = mcp.selectedServerCount > 0;
		const hasWorkflowData = workflowInput?.hasSubmissionData ?? false;
		const hasResultSource = workflowResultSource !== undefined;
		const allowsEmptyWorkflowSubmission = workflowInput?.allowsEmptySubmission ?? false;

		return (
			hasAttachments ||
			hasOutputs ||
			hasMCPContent ||
			hasWorkflowData ||
			hasResultSource ||
			allowsEmptyWorkflowSubmission
		);
	}, [
		attachments.length,
		attachmentHandles.length,
		hasContinuationToSend,
		hasText,
		isInputLocked,
		isSubmitting,
		mcp.selectedServerCount,
		toolOutputs.length,
		workflowInput?.allowsEmptySubmission,
		workflowInput?.blocksSubmission,
		workflowInput?.hasSubmissionData,
		submissionBlockedReason,
		workflowResultSource,
		externalMessageRestoreFailed,
		workspace.blockingError,
		toolArgsBlocked,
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

	const clearComposerTransientState = useCallback(() => {
		externalMessageRestoreVersionRef.current += 1;
		sessionConfigurationRestoreVersionRef.current += 1;
		setExternalMessageRestorePending(false);
		setExternalMessageRestoreFailed(false);
		closeAllMenus();
		setSubmitError(null);
		setSubmitting(false);
		setToolDetailsState(null);
		setToolArgsTarget(null);
		clearAttachments();
		setToolOutputs([]);
		setAttachmentHandles([]);
		clearAttachedToolValidation();
		setWorkflowAttachmentRoutes({});
		setWorkflowResultSource(undefined);
		setRenderOnlySkillRefs([]);
		preservedConfigurationRef.current = undefined;
	}, [clearAttachedToolValidation, clearAttachments, closeAllMenus, setSubmitting]);

	const resetEditor = useCallback(() => {
		clearComposerTransientState();
		resetEditorDocument();
		onDraftTextChange('');
	}, [clearComposerTransientState, onDraftTextChange, resetEditorDocument]);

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
				...(editingMessageId && toolOutputs.length > 0
					? { carryForwardToolResultIDs: [...new Set(toolOutputs.map(output => output.id).filter(Boolean))] }
					: {}),
				...(workflowResultSource ? { workflowResultSource } : {}),
			};
		},
		[
			attachmentHandles,
			attachments,
			continuationCanContinue,
			conversationToolsState,
			editingMessageId,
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
		setSubmitError(null);
		setSubmitting(true);

		const submittedAt = new Date().toISOString();
		let didSend = false;
		let submissionStarted = false;
		let submittedToolChoices: UIToolStoreChoice[] | null = null;
		let submittedDraftIdentity: string | undefined;

		try {
			submittedDraftIdentity = getDraftIdentityRef.current();
			const textToSend = editor.api.string([]);
			const finalToolOutputs = toolOutputs;
			const hasNonEmptyText = textToSend.trim().length > 0;
			const hasAttachmentsToSend = attachments.length > 0 || attachmentHandles.length > 0;
			const hasToolOutputsToSend = finalToolOutputs.length > 0;
			const hasMCPContentToSend = mcp.selectedServerCount > 0;
			const hasWorkflowData = workflowInput?.hasSubmissionData ?? false;
			const hasResultSource = workflowResultSource !== undefined;
			const allowsEmptyWorkflowSubmission = workflowInput?.allowsEmptySubmission ?? false;

			if (
				!hasNonEmptyText &&
				!hasAttachmentsToSend &&
				!hasToolOutputsToSend &&
				!hasMCPContentToSend &&
				!hasContinuationToSend &&
				!hasWorkflowData &&
				!hasResultSource &&
				!allowsEmptyWorkflowSubmission
			) {
				setSubmitError('Nothing to send. Add text, attachments, tool outputs, or MCP context first.');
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

			setSubmitError(null);
			submittedToolChoices = payload.finalToolChoices;
			didSend = true;
		} catch (error: unknown) {
			setSubmitError(error instanceof Error ? error.message : workflowSessionSubmissionFailureMessage());
			if (submissionStarted) {
				onSubmissionFailed?.();
			}
		} finally {
			setSubmitting(false);

			if (didSend && submittedDraftIdentity !== undefined && getDraftIdentityRef.current() === submittedDraftIdentity) {
				resetEditor();
				clearPreEditSnapshot();

				if (submittedToolChoices && submittedToolChoices.length > 0) {
					setConversationToolsState(previous =>
						mergeConversationToolsWithNewChoices(previous, submittedToolChoices as UIToolStoreChoice[])
					);
				}
				onSubmissionAccepted?.();
			}
		}
	}, [
		attachments,
		attachmentHandles,
		clearPreEditSnapshot,
		captureSubmissionPayload,
		workflowResultSource,
		closeAllMenus,
		editor,
		hasContinuationToSend,
		isInputLocked,
		isSendButtonEnabled,
		mcp,
		onSubmit,
		onSubmissionAccepted,
		onSubmissionFailed,
		onSubmissionStarted,
		onDismissExternalError,
		resetEditor,
		setConversationToolsState,
		setSubmitting,
		toolOutputs,
		submissionBlockedReason,
		workflowInput,
		submissionMode,
	]);

	const retryPendingSubmission = useCallback(async () => {
		if (!onRetryPendingSubmission || isSubmittingRef.current || isInputLocked) {
			return;
		}

		setSubmitting(true);
		setSubmitError(null);
		onDismissExternalError?.();
		try {
			await onRetryPendingSubmission();
		} catch (error: unknown) {
			setSubmitError(error instanceof Error ? error.message : workflowSessionSubmissionFailureMessage());
			onSubmissionFailed?.();
		} finally {
			setSubmitting(false);
		}
	}, [isInputLocked, onDismissExternalError, onRetryPendingSubmission, onSubmissionFailed, setSubmitting]);

	const submitPrimaryAction = useCallback(() => {
		if (continueAcceptedWithoutNewInput && onContinueAcceptedContinuation) {
			onContinueAcceptedContinuation();
			return;
		}

		void doSubmit();
	}, [continueAcceptedWithoutNewInput, doSubmit, onContinueAcceptedContinuation]);

	const handleSubmit: SubmitEventHandler<HTMLFormElement> = event => {
		event.preventDefault();
		submitPrimaryAction();
	};

	const loadExternalMessage = useCallback(
		(incoming: EditorExternalMessage) => {
			if (externalMessageLoadReleaseTimerRef.current !== null) {
				window.clearTimeout(externalMessageLoadReleaseTimerRef.current);
				externalMessageLoadReleaseTimerRef.current = null;
			}

			isLoadingExternalMessageRef.current = true;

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

				clearComposerTransientState();
				preservedConfigurationRef.current = incoming.sessionConfiguration
					? structuredClone(incoming.sessionConfiguration)
					: undefined;

				replaceEditorDocument(buildEditorValueFromPlainText(incoming.text ?? ''), 'end');
				onDraftTextChange(incoming.text ?? '');
				loadAttachmentsFromMessage(incoming.attachments);
				setAttachmentHandles(structuredClone(incoming.attachmentHandles ?? []));
				setWorkflowResultSource(incoming.workflowResultSource);
				setWorkflowAttachmentRoutes(structuredClone(incoming.workflowAttachmentRoutes ?? {}));

				const replaceContext = incoming.isEditing === true;
				if (replaceContext || incoming.toolChoices !== undefined) {
					const choices = incoming.toolChoices ?? [];
					applyConversationToolsFromChoices(choices);
					applyWebSearchFromChoices(choices);
					setToolSelectionIssues(incoming.toolSelectionIssues ?? []);
				}
				if (replaceContext || incoming.mcpContext !== undefined) {
					mcp.restoreContext(incoming.mcpContext);
				}

				if (
					(!incoming.sessionConfiguration && replaceContext) ||
					incoming.enabledSkillRefs !== undefined ||
					incoming.activeSkillRefs !== undefined
				) {
					void applySkillSelectionState(incoming.enabledSkillRefs ?? [], incoming.activeSkillRefs ?? []);
				}
				if ((!incoming.sessionConfiguration && replaceContext) || incoming.workspaceSelection !== undefined) {
					void workspace.restoreSelection(incoming.workspaceSelection);
				}
				setToolOutputs(incoming.toolOutputs ?? []);

				const configuration = incoming.sessionConfiguration;
				if (configuration) {
					const restoreVersion = externalMessageRestoreVersionRef.current;
					setExternalMessageRestorePending(true);

					void Promise.all([
						incoming.toolChoices === undefined
							? hydrateSessionToolOverrides(configuration.tools)
							: Promise.resolve({
									choices: incoming.toolChoices,
									issues: incoming.toolSelectionIssues ?? [],
								}),
						hydrateSessionMCPOverrides(configuration.mcp),
						(async () => {
							if (incoming.workspaceSelection !== undefined) {
								await workspace.restoreSelection(incoming.workspaceSelection);
							} else {
								await workspace.restoreSessionIntent(configuration.workspace);
							}
							if (externalMessageRestoreVersionRef.current !== restoreVersion) {
								return;
							}

							await applyInstalledSkillSelectionState(
								incoming.enabledSkillRefs ??
									sessionArtifactSelectionsFromOverrides(configuration.skills).map(selection => ({
										rootID: selection.rootID,
										artifactID: selection.artifactID,
									})),
								incoming.activeSkillRefs ??
									sessionActiveSkillSelectionsFromOverrides(configuration.activeSkills).map(selection => ({
										rootID: selection.rootID,
										artifactID: selection.artifactID,
									}))
							);
						})(),
					])
						.then(([tools, context]) => {
							if (externalMessageRestoreVersionRef.current !== restoreVersion) {
								return;
							}

							applyConversationToolsFromChoices(tools.choices);
							applyWebSearchFromChoices(tools.choices);
							setToolSelectionIssues(tools.issues);
							mcp.restoreContext(context ?? incoming.mcpContext);
						})
						.catch((error: unknown) => {
							if (externalMessageRestoreVersionRef.current !== restoreVersion) {
								return;
							}

							setExternalMessageRestoreFailed(true);
							setSubmitError(
								`The original message settings could not be restored. Cancel editing and reopen the message. ${
									error instanceof Error ? error.message : ''
								}`.trim()
							);
						})
						.finally(() => {
							if (externalMessageRestoreVersionRef.current === restoreVersion) {
								setExternalMessageRestorePending(false);
							}
						});
				}
			} finally {
				externalMessageLoadReleaseTimerRef.current = window.setTimeout(() => {
					externalMessageLoadReleaseTimerRef.current = null;
					isLoadingExternalMessageRef.current = false;
				}, 0);
			}
		},
		[
			applyConversationToolsFromChoices,
			applyInstalledSkillSelectionState,
			applySkillSelectionState,
			applyWebSearchFromChoices,
			clearComposerTransientState,
			conversationToolsState,
			getCurrentActiveSkillRefs,
			getCurrentEnabledSkillRefs,
			loadAttachmentsFromMessage,
			mcp,
			onDraftTextChange,
			replaceEditorDocument,
			toolSelectionIssues,
			webSearchTemplates,
			workspace,
		]
	);

	const captureDraft = useCallback((): EditorExternalMessage => {
		const attachedChoices = getAttachedTools(editor);
		const finalChoices = dedupeToolChoices([
			...attachedChoices,
			...conversationToolsToChoices(conversationToolsState),
			...buildWebSearchChoicesForSubmit(webSearchTemplates),
		]);

		return {
			text: editor.api.string([]),
			...(preservedConfigurationRef.current
				? { sessionConfiguration: structuredClone(preservedConfigurationRef.current) }
				: {}),
			attachments: structuredClone(attachments),
			attachmentHandles: structuredClone(attachmentHandles),
			toolChoices: structuredClone(finalChoices),
			toolSelectionIssues: structuredClone(toolSelectionIssues),
			mcpContext: mcp.mcpContext ? structuredClone(mcp.mcpContext) : undefined,
			toolOutputs: structuredClone(toolOutputs),
			enabledSkillRefs: structuredClone(getCurrentInstalledEnabledSkillRefs()),
			activeSkillRefs: structuredClone(getCurrentInstalledActiveSkillRefs()),
			workspaceSelection: workspace.getSelectionSnapshot(),
			workflowResultSource: workflowResultSource ? structuredClone(workflowResultSource) : undefined,
			workflowAttachmentRoutes: structuredClone(workflowAttachmentRoutes),
		};
	}, [
		attachmentHandles,
		attachments,
		conversationToolsState,
		editor,
		getCurrentInstalledActiveSkillRefs,
		getCurrentInstalledEnabledSkillRefs,
		mcp.mcpContext,
		toolOutputs,
		toolSelectionIssues,
		webSearchTemplates,
		workflowAttachmentRoutes,
		workflowResultSource,
		workspace,
	]);

	const setDraftText = useCallback(
		(text: string) => {
			closeAllMenus();
			setSubmitError(null);
			replaceEditorDocument(buildEditorValueFromPlainText(text), 'end');
			onDraftTextChange(text);

			window.requestAnimationFrame(() => {
				focusEditorAtEnd();
			});
		},
		[closeAllMenus, focusEditorAtEnd, onDraftTextChange, replaceEditorDocument]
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

		onDraftTextChange(editor.api.string([]));
		handleAttachedToolsChanged();

		// Typing changes only the message body. It must not repeatedly ask the
		// backend to recompute workflow target or model readiness.

		if (submitError) {
			setSubmitError(null);
		}

		if (isLoadingExternalMessageRef.current) {
			return;
		}

		const hasTextNow = hasTextRef.current;
		const hasAttachmentCandidates =
			attachments.length > 0 || removedStandaloneAttachments.length > 0 || directoryGroups.length > 0;
		const hasToolOutputsLocal = toolOutputs.length > 0;
		const isEffectivelyEmpty = !hasTextNow && !hasAttachmentCandidates && !hasToolOutputsLocal;

		if (editingMessageId && isEffectivelyEmpty) {
			restorePreEditContext();
			cancelEditing();
		}
	}, [
		attachments.length,
		cancelEditing,
		directoryGroups.length,
		editingMessageId,
		handleAttachedToolsChanged,
		hasTextRef,
		editor,
		onDraftTextChange,
		onEditorChange,
		removedStandaloneAttachments.length,
		restorePreEditContext,
		submitError,
		toolOutputs.length,
	]);

	const restoreSessionConfiguration = useCallback(
		async (configuration: SessionConfiguration) => {
			const restoreVersion = sessionConfigurationRestoreVersionRef.current + 1;
			sessionConfigurationRestoreVersionRef.current = restoreVersion;

			const isCurrentRestore = () => sessionConfigurationRestoreVersionRef.current === restoreVersion;
			preservedConfigurationRef.current = structuredClone(configuration);

			// Invalidate an older edit hydration before restoring a Session.
			externalMessageRestoreVersionRef.current += 1;
			setExternalMessageRestorePending(true);
			setExternalMessageRestoreFailed(false);
			setSubmitError(null);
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

			const [toolStateResult, mcpContextResult] = await Promise.allSettled([
				hydrateSessionToolOverrides(configuration.tools),
				hydrateSessionMCPOverrides(configuration.mcp),
			]);

			if (!isCurrentRestore()) {
				return;
			}

			if (toolStateResult.status === 'fulfilled') {
				applyConversationToolsFromChoices(toolStateResult.value.choices);
				applyWebSearchFromChoices(toolStateResult.value.choices);
				setToolSelectionIssues(toolStateResult.value.issues);
			} else {
				restoreErrors.push(
					`Tools could not be restored: ${
						toolStateResult.reason instanceof Error
							? toolStateResult.reason.message
							: 'saved Tool selections are unavailable'
					}`
				);
			}

			if (mcpContextResult.status === 'fulfilled') {
				mcp.restoreContext(mcpContextResult.value);
			} else {
				restoreErrors.push(
					`MCP context could not be restored: ${
						mcpContextResult.reason instanceof Error
							? mcpContextResult.reason.message
							: 'saved MCP selections are unavailable'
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

				await applyInstalledSkillSelectionState(
					enabledSelections.map(selection => ({
						rootID: selection.rootID,
						artifactID: selection.artifactID,
					})),
					activeSelections.map(selection => ({
						rootID: selection.rootID,
						artifactID: selection.artifactID,
					}))
				);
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

			setExternalMessageRestorePending(false);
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
			mcp,
			workspace,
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
			applyAttachmentsDrop,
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
			restoreDraft: draft => {
				loadExternalMessage(draft);
			},
			acknowledgeSubmission: identity => {
				if (getDraftIdentityRef.current() !== identity) {
					return false;
				}
				resetEditor();
				clearPreEditSnapshot();
				return true;
			},
		}),
		[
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
		resetEditor();
		restorePreEditContext();
		cancelEditing();
	}, [cancelEditing, resetEditor, restorePreEditContext]);

	const sendActionText =
		submissionMode === 'continuation'
			? continueAcceptedWithoutNewInput
				? 'Continue response'
				: continuationCanContinue
					? 'Send and continue'
					: 'Stage input for pending Tools'
			: editingMessageId
				? 'Replace and start'
				: (workflowInput?.submitLabel ?? 'Send message');

	const erroredToolOutputsReadyToSubmit =
		toolOutputs.some(output => output.isError && !output.isSkipped) && !isInputLocked;
	const displayedError = submitError ?? externalError ?? preparationFailure?.message;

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
						<span className="min-w-0 wrap-break-word whitespace-pre-wrap">{displayedError}</span>
					</div>
				) : null}

				{externalNotice ? (
					<output className="alert alert-info mx-4 mt-3 mb-1 text-sm">
						<span>{externalNotice}</span>
					</output>
				) : null}

				{hasPendingAdmission && onRetryPendingSubmission ? (
					<div className="mx-4 mt-3 mb-1 flex items-center gap-3 text-xs">
						<span className="min-w-0 flex-1">
							The original submission needs confirmation. Retry keeps its command identity and input.
						</span>
						<button
							type="button"
							className="btn btn-warning btn-xs shrink-0 rounded-lg"
							disabled={isSubmitting || isInputLocked}
							onClick={() => {
								void retryPendingSubmission();
							}}
						>
							{isSubmitting ? 'Checking submission…' : 'Retry submission'}
						</button>
					</div>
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
								setSubmitError(null);
							}}
						>
							Ignore unavailable
						</button>
					</div>
				) : null}

				{submissionMode === 'continuation' && !continuationCanContinue ? (
					<output className="alert alert-info mx-4 mt-3 mb-1 flex items-start gap-2 text-sm">
						<FiTool size={16} className="mt-0.5 shrink-0" />
						<span>Input will be staged until pending Tool calls are resolved.</span>
					</output>
				) : null}

				{submissionMode === 'continuation' && acceptedContinuation && hasContinuationToSend ? (
					<output className="alert alert-info mx-4 mt-3 mb-1 flex items-start gap-2 text-sm">
						<FiCheck size={16} className="mt-0.5 shrink-0" />
						<span className="min-w-0">
							Accepted continuation input is staged for this response.
							{acceptedContinuation.text?.trim()
								? ' Its text remains staged and is not copied back into this editor.'
								: ''}
							{(acceptedContinuation.attachments?.length ?? 0) > 0
								? ` ${acceptedContinuation.attachments?.length} captured attachment${
										acceptedContinuation.attachments?.length === 1 ? '' : 's'
									} remain staged.`
								: ''}
						</span>
					</output>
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

				{!submitError && erroredToolOutputsReadyToSubmit ? (
					<output className="alert alert-warning mx-4 mt-3 mb-1 flex items-start gap-2 text-sm">
						<FiTool size={16} className="mt-0.5" />
						<span>A carried Tool result contains an error. Submit it to the model or remove it before sending.</span>
					</output>
				) : null}

				<Plate editor={editor} onChange={handleEditorDocumentChange}>
					<div className="bg-base-100 border-base-200 mx-1 flex max-h-full min-h-0 max-w-full min-w-0 flex-[1_1_auto] overflow-hidden rounded-2xl border p-0">
						<div className="flex min-h-0 min-w-0 grow flex-col p-0">
							{editingMessageId ? (
								<div className="flex min-h-0 items-center justify-end gap-2 pt-1 pr-3 pb-0 text-xs">
									<div className="flex items-center gap-2">
										<FiEdit2 size={14} />
										<span>
											Replacing this message starts a new execution and replaces later conversation content. Recorded
											external operations remain historical facts.
											{toolOutputs.length > 0
												? ` ${toolOutputs.length} related Tool result${
														toolOutputs.length === 1 ? '' : 's'
													} are selected for carry-forward. Remove any result that should not be carried forward.`
												: ''}
										</span>
									</div>
									<button
										type="button"
										className="btn btn-circle btn-neutral btn-xs shrink-0"
										onClick={handleCancelEditing}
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
										<CapturedAttachmentChips
											handles={attachmentHandles}
											disabled={isInputLocked || isSubmitting}
											onRemove={handle => {
												setAttachmentHandles(previous =>
													previous.filter(
														candidate =>
															candidate.attachmentID !== handle.attachmentID ||
															candidate.snapshotID !== handle.snapshotID
													)
												);
											}}
										/>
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
										{/* Aggregated chip for standalone attachments */}
										<StandaloneAttachmentsChip
											attachments={standaloneAttachments}
											removedAttachments={removedStandaloneAttachments}
											onRemoveAttachment={handleRemoveAttachment}
											onRestoreAttachments={handleRestoreStandaloneAttachments}
											onClearAttachments={handleClearStandaloneAttachments}
											onChangeAttachmentContentBlockMode={handleChangeAttachmentContentBlockMode}
											disabled={isInputLocked || isSubmitting}
										/>

										{/* Folder groups */}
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
											runtimeCalls={sessionToolCalls}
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
										<WorkflowWorkItemChips
											items={workflowManualItems}
											onExecute={onExecuteWorkflowWorkItem}
											onRetry={onRetryWorkflowWorkItem}
										/>
									</div>
								) : null}
							</div>
						</div>

						<div className="flex shrink-0 flex-col items-end justify-end gap-2 p-1">
							{workflowInput?.visible ? (
								<HoverTip content={workflowInput.accessibleLabel} placement="left">
									<button
										type="button"
										className={`btn btn-circle btn-sm bg-base-100 relative order-1 shrink-0 border-2 ${
											workflowInput.state === UIWorkflowAdditionalInputState.Incomplete ||
											workflowInput.state === UIWorkflowAdditionalInputState.Invalid ||
											workflowInput.state === UIWorkflowAdditionalInputState.Unavailable
												? 'border-error text-error'
												: workflowInput.state === UIWorkflowAdditionalInputState.Loading
													? 'border-base-content/30'
													: 'border-warning text-warning'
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

							{reviewItemCount > 0 ? (
								<HoverTip
									content={`${reviewItemCount} request${reviewItemCount === 1 ? '' : 's'} need review`}
									placement="left"
								>
									<button
										type="button"
										className="btn btn-circle btn-info btn-sm shrink-0"
										onClick={onOpenReview}
										aria-label={`${reviewItemCount} requests need review`}
									>
										<span className="text-xs font-semibold">{reviewItemCount}</span>
									</button>
								</HoverTip>
							) : null}

							{showPendingToolControls ? (
								<>
									<HoverTip content="Execute pending response Tools" placement="left">
										<button
											type="button"
											className="btn btn-circle btn-neutral btn-sm shrink-0"
											onClick={() => {
												onExecutePendingTurnTools(false);
											}}
											aria-label="Execute pending response Tools"
										>
											<FiPlay size={18} />
										</button>
									</HoverTip>

									<HoverTip content="Execute pending response Tools and continue" placement="left">
										<button
											type="button"
											className="btn btn-circle btn-primary btn-sm shrink-0"
											onClick={() => {
												onExecutePendingTurnTools(true);
											}}
											aria-label="Execute pending response Tools and continue"
										>
											<FiFastForward size={18} />
										</button>
									</HoverTip>
								</>
							) : null}

							{stagedAppContextUpdateCount > 0 ? (
								<HoverTip
									content={`Discard ${stagedAppContextUpdateCount} staged MCP App context update${
										stagedAppContextUpdateCount === 1 ? '' : 's'
									}`}
									placement="left"
								>
									<button
										type="button"
										className="btn btn-circle btn-info btn-sm shrink-0"
										onClick={onDiscardStagedAppContext}
										aria-label="Discard staged MCP App context"
									>
										<FiTrash2 size={16} />
									</button>
								</HoverTip>
							) : null}

							<HoverTip content={submissionBlockedReason ?? sendActionText} placement="left">
								<button
									type="button"
									className={`btn btn-circle btn-neutral btn-sm order-2 shrink-0 ${!isSendButtonEnabled ? 'btn-disabled' : ''}`}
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
						isInputLocked={workspaceControlsLocked || !isActive}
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
