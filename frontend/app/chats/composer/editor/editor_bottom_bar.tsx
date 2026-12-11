import type { Dispatch, RefObject, SetStateAction } from 'react';
import { memo, useMemo } from 'react';

import type { MenuStore } from '@ariakit/react';

import type { ArtifactRef } from '@/spec/artifact';
import type { AttachmentHandle, PathAttachmentsResult } from '@/spec/attachment';
import type { ProviderSDKType } from '@/spec/provider_sdk';
import type { UIAttachment } from '@/spec/session/ui_conversation';
import type { UIToolCatalogEntry } from '@/spec/session/ui_tool';
import type { WorkflowEntryAttachmentDestination } from '@/spec/session/workflow_base';

import type { ShortcutConfig } from '@/lib/keyboard_shortcuts';
import { formatShortcut } from '@/lib/keyboard_shortcuts';

import type { ToolCatalogState } from '@/hooks/use_tool';

import type { ComposerSkillCatalogItem } from '@/apis/skill_management';

import type { AgentManagerState } from '@/chats/composer/agents/use_agent_manager';
import type { DirectoryAttachmentGroup } from '@/chats/composer/attachments/attachment_editor_utils';
import type { UseComposerMCPResult } from '@/chats/composer/mcp/mcp_composer_types';
import type { AttachedToolEntry } from '@/chats/composer/platedoc/tool_document_ops';
import type { AgentSystemPromptController } from '@/chats/composer/skills/use_agent_system_prompt';
import type { ConversationToolStateEntry } from '@/chats/composer/tools/lib/conversation_tool_utils';
import type { WebSearchChoiceTemplate } from '@/chats/composer/tools/websearch_utils';
import type { ComposerWorkspaceController } from '@/chats/composer/workspaces/use_composer_workspace';
import { AttachmentBottomBarChip } from '@/chats/composer/attachments/attachment_bottom_bar_chip';
import { KeyboardShortcutsMenu } from '@/chats/composer/editor/keyboard_shortcuts_bottom_bar_chip';
import { MCPBottomBarChip } from '@/chats/composer/mcp/mcp_bottom_bar_chip';
import { SkillTemplateBottomBarChip } from '@/chats/composer/skills/skill_template_bottom_bar_chip';
import { SkillsBottomBarChip } from '@/chats/composer/skills/skills_bottom_bar_chip';
import { ToolsBottomBarChip } from '@/chats/composer/tools/tools_bottom_bar_chip';
import { WorkspaceBottomBarChip } from '@/chats/composer/workspaces/workspace_bottom_bar_chip';

interface EditorBottomBarProps {
	onAttachFiles: () => Promise<void> | void;
	onAttachDirectory: () => Promise<void> | void;
	agentManager?: AgentManagerState;
	onAttachURL: (url: string) => Promise<void> | void;
	onOpenAttachmentUrlModal?: () => void;
	onUrlAttachmentModalClose?: () => void;
	onInsertTemplateText: (text: string) => Promise<void> | void;
	onTemplateRendered: (skillRef: ArtifactRef) => void;
	attachments: UIAttachment[];
	removedStandaloneAttachments: UIAttachment[];
	directoryGroups: DirectoryAttachmentGroup[];
	attachmentHandles: AttachmentHandle[];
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
	currentProviderSDKType: ProviderSDKType;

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
	systemPrompt: AgentSystemPromptController;
	workspaceActiveSkillRefs: ArtifactRef[];
	isInputLocked?: boolean;
	mcpState: UseComposerMCPResult;
	mcpAppContextUpdateCount?: number;
	onClearMCPAppContextUpdates?: () => void;
}

export const EditorBottomBar = memo(function EditorBottomBar({
	onAttachFiles,
	onAttachDirectory,
	agentManager,
	onAttachURL,
	onOpenAttachmentUrlModal,
	onUrlAttachmentModalClose,
	onInsertTemplateText,
	onTemplateRendered,
	attachments,
	removedStandaloneAttachments,
	directoryGroups,
	attachmentHandles,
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
	currentProviderSDKType,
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
	workspaceActiveSkillRefs,
	isInputLocked = false,
	mcpState,
	mcpAppContextUpdateCount = 0,
	onClearMCPAppContextUpdates,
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
			className="bg-base-200 mx-1 max-w-full shrink-0 overflow-hidden p-0"
			data-attachments-bottom-bar
			aria-label="Workspace, attachments, MCP, tools, skills, and templates"
		>
			<div className="flex items-center gap-1 overflow-x-auto p-1 text-xs shadow-none">
				<div className="flex items-center gap-1">
					<AttachmentBottomBarChip
						store={attachmentMenuState}
						buttonRef={attachmentButtonRef}
						shortcut={shortcutLabels.attachments}
						onAttachFiles={onAttachFiles}
						onAttachDirectory={onAttachDirectory}
						onAttachURL={onAttachURL}
						onOpenAttachmentUrlModal={onOpenAttachmentUrlModal}
						onUrlAttachmentModalClose={onUrlAttachmentModalClose}
						attachments={attachments}
						removedStandaloneAttachments={removedStandaloneAttachments}
						directoryGroups={directoryGroups}
						attachmentHandles={attachmentHandles}
						workflowAttachmentDestinations={workflowAttachmentDestinations}
						workflowAttachmentDestinationByKey={workflowAttachmentDestinationByKey}
						onWorkflowAttachmentDestinationChange={onWorkflowAttachmentDestinationChange}
						isInputLocked={isInputLocked}
					/>

					<WorkspaceBottomBarChip
						store={workspaceMenuState}
						state={workspaceState}
						activeSkillRefs={workspaceActiveSkillRefs}
						isInputLocked={isInputLocked}
					/>

					<SkillsBottomBarChip
						store={skillsMenuState}
						shortcut={shortcutLabels.skills}
						agentManager={agentManager}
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
						isInputLocked={isInputLocked}
					/>

					<SkillTemplateBottomBarChip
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
					/>

					<MCPBottomBarChip
						store={mcpMenuState}
						shortcut={shortcutLabels.mcp}
						agentManager={agentManager}
						state={mcpState}
						isInputLocked={isInputLocked}
						appContextUpdateCount={mcpAppContextUpdateCount}
						onClearAppContextUpdates={onClearMCPAppContextUpdates}
					/>

					<ToolsBottomBarChip
						store={toolMenuState}
						buttonRef={toolButtonRef}
						agentManager={agentManager}
						shortcut={shortcutLabels.tools}
						currentProviderSDKType={currentProviderSDKType}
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

				<div className="ml-auto flex items-center gap-1">
					<KeyboardShortcutsMenu shortcutConfig={shortcutConfig} />
				</div>
			</div>
		</div>
	);
});
