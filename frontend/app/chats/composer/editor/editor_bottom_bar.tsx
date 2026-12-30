import type { Dispatch, RefObject, SetStateAction } from 'react';
import { memo, useMemo } from 'react';

import type { MenuStore } from '@ariakit/react';

import type { ArtifactRef } from '@/appsdk/artifacts/spec/artifact';

import type { AttachmentDraftItem, AttachmentHandle, PathAttachmentsResult } from '@/appsdk/contexts/spec/attachment';
import type { DirectoryAttachmentGroup } from '@/appsdk/contexts/spec/attachment_draft';
import { AttachmentPickerChip } from '@/appsdk/contexts/components/attachmentcomposer/attachment_picker_chip';

import type { UseComposerMCPResult } from '@/appsdk/mcps/components/mcpcomposer/mcp_composer_types';
import { MCPBottomBarChip } from '@/appsdk/mcps/components/mcpcomposer/mcp_bottom_bar_chip';

import type { WorkflowEntryAttachmentDestination } from '@/appsdk/sessions/spec/workflow_base';
import type { ComposerAgentSkillContext } from '@/appsdk/sessions/components/workflowcomposer/use_agent_skill_context';
import { WorkflowAttachmentDestinationControls } from '@/appsdk/sessions/components/workflowcomposer/workflow_attachment_destination_controls';

import type { ComposerSkillCatalogItem } from '@/appsdk/skills/spec/skill_app_interface';
import type { SystemPromptController } from '@/appsdk/skills/components/skillcomposer/use_system_prompt';
import { SkillTemplateBottomBarChip } from '@/appsdk/skills/components/skillcomposer/skill_template_bottom_bar_chip';
import { SkillsBottomBarChip } from '@/appsdk/skills/components/skillcomposer/skills_bottom_bar_chip';

import type { UIToolCatalogEntry } from '@/appsdk/tools/spec/ui_tool';

import type { AttachedToolEntry } from '@/chats/composer/document/tool_document_ops';
import type { ConversationToolStateEntry } from '@/chats/composer/tools/lib/conversation_tool_utils';
import type { ToolCatalogState } from '@/chats/composer/tools/use_tool';
import type { WebSearchChoiceTemplate } from '@/chats/composer/tools/websearch_utils';
import type { ComposerWorkspaceController } from '@/chats/composer/workspaces/use_composer_workspace';
import type { ShortcutConfig } from '@/chats/lib/keyboard_shortcuts';
import { KeyboardShortcutsMenu } from '@/chats/composer/editor/keyboard_shortcuts_bottom_bar_chip';
import { ToolsBottomBarChip } from '@/chats/composer/tools/tools_bottom_bar_chip';
import { WorkspaceBottomBarChip } from '@/chats/composer/workspaces/workspace_bottom_bar_chip';
import { formatShortcut } from '@/chats/lib/keyboard_shortcuts';

interface EditorBottomBarProps {
	reply: boolean;
	draftEpoch: number;
	onAttachFiles: () => Promise<void> | void;
	onAttachDirectory: () => Promise<void> | void;
	onAttachURL: (url: string) => Promise<void> | void;
	onOpenUrlAttachmentModal?: () => void;
	onUrlAttachmentModalClose?: () => void;
	onInsertTemplateText: (text: string) => Promise<void> | void;
	onTemplateRendered: (skillRef: ArtifactRef) => void;
	attachments: AttachmentDraftItem[];
	removedStandaloneAttachments: AttachmentDraftItem[];
	directoryGroups: DirectoryAttachmentGroup[];
	attachmentHandles: AttachmentHandle[];
	removedAttachmentHandles: AttachmentHandle[];
	workflowAttachmentDestinations?: WorkflowEntryAttachmentDestination[];
	workflowAttachmentDestinationByKey: Readonly<Record<string, string>>;
	onWorkflowAttachmentDestinationChange: (attachmentKey: string, destination: string) => void;
	onAttachApprovedTemplateResourcePaths: (
		paths: string[],
		canApply: () => boolean
	) => Promise<PathAttachmentsResult | undefined>;
	templateMenuState: MenuStore;
	toolMenuState: MenuStore;
	attachmentMenuState: MenuStore;
	skillsMenuState: MenuStore;
	mcpMenuState: MenuStore;
	workspaceMenuState: MenuStore;
	workspaceState: ComposerWorkspaceController;

	templateButtonRef: RefObject<HTMLButtonElement | null>;
	toolButtonRef: RefObject<HTMLButtonElement | null>;
	attachmentButtonRef: RefObject<HTMLButtonElement | null>;
	toolArgsEventTarget?: EventTarget | null;

	shortcutConfig: ShortcutConfig;

	attachedToolEntries: AttachedToolEntry[];
	conversationToolsState: ConversationToolStateEntry[];
	setConversationToolsState: Dispatch<SetStateAction<ConversationToolStateEntry[]>>;
	onAttachTool: (item: UIToolCatalogEntry, autoExecute: boolean) => void;
	onDetachToolByKey: (key: string) => void;
	onSetAttachedToolAutoExecute: (key: string, autoExecute: boolean) => void;
	onRemoveAttachedTool: (entry: AttachedToolEntry) => void;
	onRemoveAllAttachedTools: (entries: AttachedToolEntry[]) => void;
	onEditAttachedToolOptions: (entry: AttachedToolEntry) => void;
	onOpenAttachedToolDetails?: (entry: AttachedToolEntry) => void;
	onOpenConversationToolDetails?: (entry: ConversationToolStateEntry) => void;

	// Web-search state comes from EditorArea (separate UX/state)
	webSearchTemplates: WebSearchChoiceTemplate[];
	setWebSearchTemplates: Dispatch<SetStateAction<WebSearchChoiceTemplate[]>>;
	toolCatalog: ToolCatalogState;

	// Skills state comes from EditorArea (conversation-level)
	allSkills: ComposerSkillCatalogItem[];
	skillsLoading?: boolean;
	templateSkills: ComposerSkillCatalogItem[];
	skillsLoadError?: string | null;
	enabledSkillRefs: ArtifactRef[];
	activeSkillRefs: ArtifactRef[];
	setEnabledSkillRefs: Dispatch<SetStateAction<ArtifactRef[]>>;
	setActiveSkillRefs: Dispatch<SetStateAction<ArtifactRef[]>>;
	onEnableAllSkills: () => void;
	onDisableAllSkills: () => void;
	onRefreshSkills: () => Promise<void>;
	systemPrompt: SystemPromptController;
	agentSkills: ComposerAgentSkillContext[];
	agentSkillsLoading: boolean;
	agentSkillsError?: string;
	workspaceActiveSkillRefs: ArtifactRef[];
	isInputLocked?: boolean;
	mcpState: UseComposerMCPResult;
	skillsManageHref?: string;
	mcpManageHref?: string;
}

export const EditorBottomBar = memo(function EditorBottomBar({
	reply,
	draftEpoch,
	onAttachFiles,
	onAttachDirectory,
	onAttachURL,
	onOpenUrlAttachmentModal,
	onUrlAttachmentModalClose,
	onInsertTemplateText,
	onTemplateRendered,
	attachments,
	removedStandaloneAttachments,
	directoryGroups,
	attachmentHandles,
	removedAttachmentHandles,
	workflowAttachmentDestinations,
	workflowAttachmentDestinationByKey,
	onWorkflowAttachmentDestinationChange,
	onAttachApprovedTemplateResourcePaths,
	templateMenuState,
	toolMenuState,
	attachmentMenuState,
	skillsMenuState,
	mcpMenuState,
	workspaceMenuState,
	workspaceState,
	templateButtonRef,
	toolButtonRef,
	attachmentButtonRef,
	toolArgsEventTarget,
	shortcutConfig,
	attachedToolEntries,
	conversationToolsState,
	setConversationToolsState,
	onAttachTool,
	onDetachToolByKey,
	onSetAttachedToolAutoExecute,
	onRemoveAttachedTool,
	onRemoveAllAttachedTools,
	onEditAttachedToolOptions,
	onOpenAttachedToolDetails,
	onOpenConversationToolDetails,
	webSearchTemplates,
	setWebSearchTemplates,
	toolCatalog,
	allSkills,
	skillsLoading = false,
	templateSkills,
	skillsLoadError,
	enabledSkillRefs,
	activeSkillRefs,
	setEnabledSkillRefs,
	setActiveSkillRefs,
	onEnableAllSkills,
	onDisableAllSkills,
	onRefreshSkills,
	systemPrompt,
	agentSkills,
	agentSkillsLoading,
	agentSkillsError,
	workspaceActiveSkillRefs,
	isInputLocked = false,
	mcpState,
	skillsManageHref,
	mcpManageHref,
}: EditorBottomBarProps) {
	const shortcutLabels = useMemo(
		() => ({
			templates: formatShortcut(shortcutConfig.insertTemplate),
			tools: formatShortcut(shortcutConfig.insertTool),
			attachments: formatShortcut(shortcutConfig.insertAttachment),
			skills: formatShortcut(shortcutConfig.attachSkills),
			mcp: formatShortcut(shortcutConfig.attachMCP),
		}),
		[shortcutConfig]
	);

	return (
		<div
			className="bg-base-200 mx-1 max-w-full min-w-0 shrink-0 overflow-hidden p-0"
			data-attachments-bottom-bar
			// oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
			role="group"
			aria-label={
				reply
					? 'Reply attachments and next-message choices'
					: 'Workspace, attachments, MCP, tools, skills, and templates'
			}
			title={
				reply ? 'Text and attachments go with this reply. Selection settings apply to the next new message.' : undefined
			}
		>
			<div className="app-scrollbar-thin flex min-w-0 items-center gap-1 overflow-x-auto overflow-y-hidden overscroll-x-contain p-1 text-xs">
				<div className="flex shrink-0 items-center gap-1">
					<AttachmentPickerChip
						store={attachmentMenuState}
						buttonRef={attachmentButtonRef}
						shortcut={shortcutLabels.attachments}
						onAttachFiles={onAttachFiles}
						onAttachDirectory={onAttachDirectory}
						onAttachURL={onAttachURL}
						onOpenUrlAttachmentModal={onOpenUrlAttachmentModal}
						onUrlAttachmentModalClose={onUrlAttachmentModalClose}
						attachments={attachments}
						removedStandaloneAttachments={removedStandaloneAttachments}
						directoryGroups={directoryGroups}
						attachmentHandles={attachmentHandles}
						removedAttachmentHandles={removedAttachmentHandles}
						addedPanelContent={
							<WorkflowAttachmentDestinationControls
								attachments={attachments}
								attachmentHandles={attachmentHandles}
								destinations={workflowAttachmentDestinations ?? []}
								destinationByAttachmentKey={workflowAttachmentDestinationByKey}
								disabled={isInputLocked}
								onChange={onWorkflowAttachmentDestinationChange}
							/>
						}
						isInputLocked={isInputLocked}
					/>

					<WorkspaceBottomBarChip
						store={workspaceMenuState}
						state={workspaceState}
						activeSkillRefs={workspaceActiveSkillRefs}
						isInputLocked={isInputLocked}
					/>

					<SkillsBottomBarChip
						key={`skills:${draftEpoch}`}
						store={skillsMenuState}
						shortcut={shortcutLabels.skills}
						allSkills={allSkills}
						loading={skillsLoading}
						loadError={skillsLoadError}
						enabledSkillRefs={enabledSkillRefs}
						activeSkillRefs={activeSkillRefs}
						setEnabledSkillRefs={setEnabledSkillRefs}
						setActiveSkillRefs={setActiveSkillRefs}
						onEnableAll={onEnableAllSkills}
						onDisableAll={onDisableAllSkills}
						onRefreshSkills={onRefreshSkills}
						systemPrompt={systemPrompt}
						agentSkills={agentSkills}
						agentSkillsLoading={agentSkillsLoading}
						agentSkillsError={agentSkillsError}
						isInputLocked={isInputLocked}
						manageHref={skillsManageHref}
					/>

					<SkillTemplateBottomBarChip
						key={`templates:${draftEpoch}`}
						store={templateMenuState}
						buttonRef={templateButtonRef}
						shortcut={shortcutLabels.templates}
						items={templateSkills}
						loading={skillsLoading}
						loadError={skillsLoadError}
						onRefresh={onRefreshSkills}
						onInsertTemplateText={onInsertTemplateText}
						onTemplateRendered={onTemplateRendered}
						onAttachApprovedTemplateResourcePaths={onAttachApprovedTemplateResourcePaths}
						isInputLocked={isInputLocked}
						manageHref={skillsManageHref}
					/>

					<MCPBottomBarChip
						store={mcpMenuState}
						shortcut={shortcutLabels.mcp}
						state={mcpState}
						isInputLocked={isInputLocked}
						manageHref={mcpManageHref}
					/>

					<ToolsBottomBarChip
						store={toolMenuState}
						buttonRef={toolButtonRef}
						shortcut={shortcutLabels.tools}
						attachedToolEntries={attachedToolEntries}
						conversationToolsState={conversationToolsState}
						setConversationToolsState={setConversationToolsState}
						onAttachTool={onAttachTool}
						onDetachToolByKey={onDetachToolByKey}
						onSetAttachedToolAutoExecute={onSetAttachedToolAutoExecute}
						onRemoveAttachedTool={onRemoveAttachedTool}
						onRemoveAllAttachedTools={onRemoveAllAttachedTools}
						onEditAttachedToolOptions={onEditAttachedToolOptions}
						onOpenAttachedToolDetails={onOpenAttachedToolDetails}
						onOpenConversationToolDetails={onOpenConversationToolDetails}
						webSearchTemplates={webSearchTemplates}
						setWebSearchTemplates={setWebSearchTemplates}
						toolCatalog={toolCatalog}
						toolArgsEventTarget={toolArgsEventTarget}
						isInputLocked={isInputLocked}
					/>
				</div>
				<div className="ml-auto flex shrink-0 items-center gap-1">
					<KeyboardShortcutsMenu shortcutConfig={shortcutConfig} />
				</div>
			</div>
		</div>
	);
});
