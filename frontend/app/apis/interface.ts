import type {
	AgentCapabilityPlan,
	AgentExportResult,
	AgentImportCommitRequest,
	AgentImportCommitResult,
	AgentImportDestination,
	AgentImportPreview,
	AgentImportPreviewRequest,
	AgentResolution,
	AgentView,
	ListAgentsRequest,
} from '@/spec/agent';
import type {
	ArtifactRef,
	ArtifactRootID,
	ArtifactSourceID,
	CapabilityPlan,
	CapabilityTarget,
	StoreArtifact,
	StoreArtifactSourceSummary,
} from '@/spec/artifact';
import type {
	Attachment,
	AttachmentsDroppedPayload,
	DirectoryAttachmentsResult,
	FileFilter,
	PathAttachmentsResult,
} from '@/spec/attachment';
import type {
	ManagedMCPCreateRequest,
	ManagedMCPCreateResult,
	ManagedMCPPolicyUpsertRequest,
	ManagedMCPPolicyUpsertResult,
	ManagedMCPReplaceRequest,
	ManagedMCPReplaceResult,
	MCPAuthSettings,
	MCPPluginPage,
	MCPPolicyListItem,
	MCPPolicyView,
	MCPPromptRef,
	MCPResourceRef,
	MCPResourceTemplateRef,
	MCPRuntimeServerID,
	MCPServerData,
	MCPServerDetails,
	MCPServerListItem,
	MCPServerPage,
	MCPServerRuntimeSnapshot,
	MCPServerSecretsView,
	MCPSettings,
	MCPToolCapability,
} from '@/spec/mcp';
import type {
	DefaultModelSelection,
	ManagedModelCreateRequest,
	ManagedModelReplaceRequest,
	ManagedModelResult,
	ManagedProviderCreateRequest,
	ManagedProviderReplaceRequest,
	ManagedProviderResult,
	ModelListItem,
	ModelProviderListItem,
	ModelProviderView,
	ModelView,
	ProviderAPIKeyStatus,
	SaveModelSettingsRequest,
	SaveProviderSettingsRequest,
	SetProviderAPIKeyRequest,
} from '@/spec/model';
import type {
	AddPluginArtifactMemberRequest,
	AddPluginMemberRequest,
	ArtifactPluginMembershipView,
	CreatePluginRequest,
	DeletePluginRequest,
	PluginCapabilityPlan,
	PluginDirectMembership,
	PluginListItem,
	PluginView,
	RemovePluginMemberRequest,
	UpdatePluginRequest,
} from '@/spec/plugin';
import type {
	CancelTurnCommand,
	CompleteCallAsErrorCommand,
	ContinueTurnCommand,
	DeleteSessionCommand,
	EditAndResendCommand,
	ExecuteCallsCommand,
	PauseTurnCommand,
	RenameSessionCommand,
	ResolveWaitCommand,
	ResumeTurnCommand,
	RetryCallCommand,
	SessionInstructionSkillPreviewRequest,
	SessionInstructionSkillPreviewResult,
	SessionUserMessageSkillTemplateCommand,
	SessionUserMessageSkillTemplateResult,
	SetAutomationHoldCommand,
	SkipCallCommand,
	UpdateContinuationInputCommand,
	UpdateSessionConfigurationCommand,
} from '@/spec/session';
import type { TurnID } from '@/spec/session_base';
import type {
	MCPAppExecuteToolCommand,
	MCPAppOpenViewCommand,
	MCPAppReadResourceRequest,
	MCPAppResourceReadResult,
	MCPAppStageContextCommand,
	MCPCompleteArgumentRequestBody,
	MCPCompletionResult,
	MCPDiscoveryPage,
	MCPGetPromptResponseBody,
	MCPReadResourceResponseBody,
	MCPServerRuntimeDetails,
} from '@/spec/session_mcp';
import type { SessionStoreConversationProjection } from '@/spec/sessionstore';
import type { AppTheme, DebugSettings, SettingsSchema } from '@/spec/setting';
import type {
	ArtifactSkillDetails,
	ArtifactSkillFilter,
	ArtifactSkillSummary,
	ManagedSkillCreateRequest,
	ManagedSkillCreateResult,
	ManagedSkillReplaceRequest,
	ManagedSkillReplaceResult,
	ResolvedArtifactSkill,
	SkillDirectoryRegistration,
	SkillPathRegistration,
	SkillPathRegistrationResult,
	StoreManagedSkillDocument,
	StoreSkillListItem,
} from '@/spec/skill';
import type { TextMaterialization } from '@/spec/text';
import type { ResolvedToolView, ToolStoreListItem, ToolView } from '@/spec/tool';
import type { ApplyUnifiedDiffArgs, ApplyUnifiedDiffOut } from '@/spec/unified_diff';
import type {
	WorkflowExecutionID,
	WorkflowSessionAcceptTriggerEventCommand,
	WorkflowSessionCancelExecutionCommand,
	WorkflowSessionCommandReceipt,
	WorkflowSessionCreateSessionCommand,
	WorkflowSessionDirectToolResponse,
	WorkflowSessionExecuteDirectToolCommand,
	WorkflowSessionExecuteWorkItemsCommand,
	WorkflowSessionExecution,
	WorkflowSessionExecutionListItem,
	WorkflowSessionID,
	WorkflowSessionPauseExecutionCommand,
	WorkflowSessionPublishConversationCommand,
	WorkflowSessionResolveDirectToolWaitCommand,
	WorkflowSessionResolveWorkflowWaitCommand,
	WorkflowSessionResumeExecutionCommand,
	WorkflowSessionRetryWorkItemCommand,
	WorkflowSessionRuntimeEvent,
	WorkflowSessionSemanticExport,
	WorkflowSessionSessionCommandMeta,
	WorkflowSessionSessionPage,
	WorkflowSessionSetTriggerRegistrationStateCommand,
	WorkflowSessionSignalExecutionCommand,
	WorkflowSessionSubmitCommand,
	WorkflowSessionUnifiedSessionSnapshot,
	WorkflowSessionUnifiedTurnSnapshot,
	WorkflowSessionWorkflowProjection,
	WorkflowSessionWorkflowSelectionRequest,
	WorkflowSessionWorkflowSession,
} from '@/spec/workflowsession';
import type {
	WorkflowSessionCatalogOption,
	WorkflowSessionEntryDescription,
	WorkflowSessionEntryDescriptionRequest,
	WorkflowSessionPreparationRequest,
	WorkflowSessionPreparationSummary,
} from '@/spec/workflowsession_catalog';
import type {
	WorkspaceArtifactView,
	WorkspaceDefaultPolicyView,
	WorkspaceDirectoryRef,
	WorkspaceDirectoryView,
	WorkspaceMCPServerLoadPlan,
	WorkspacePage,
	WorkspacePageRequest,
	WorkspacePromptPlan,
	WorkspaceRuntimePlan,
	WorkspaceRuntimeSelection,
	WorkspaceSkillLoadPlan,
	WorkspaceSourceExport,
} from '@/spec/workspace';

export interface ILogger {
	log(...args: unknown[]): void;
	error(...args: unknown[]): void;
	info(...args: unknown[]): void;
	debug(...args: unknown[]): void;
	warn(...args: unknown[]): void;
}

export interface IBackendAPI {
	appQuit: () => void;
	appWindowMinimise: () => void;
	appWindowToggleMaximise: () => void;
	isAppWindowMaximised: () => Promise<boolean>;

	getAppVersion: () => Promise<string>;
	ping: () => Promise<string>;
	pickDirectoryPath: () => Promise<string | undefined>;
	pickFilePaths: (allowMultiple: boolean) => Promise<string[]>;
	log: (level: string, ...args: unknown[]) => void;

	openURL(url: string): void;
	openURLAsAttachment(rawURL: string): Promise<Attachment | undefined>;
	saveFile(defaultFilename: string, contentBase64: string, additionalFilters?: Array<FileFilter>): Promise<void>;
	openMultipleFilesAsAttachments(allowMultiple: boolean, additionalFilters?: Array<FileFilter>): Promise<Attachment[]>;
	openDirectoryAsAttachments(maxFiles: number): Promise<DirectoryAttachmentsResult>;
	getPathsAsAttachments(paths: string[], maxFilesPerDir: number): Promise<PathAttachmentsResult>;

	applyUnifiedDiff(args: ApplyUnifiedDiffArgs): Promise<ApplyUnifiedDiffOut>;
}

export interface ISettingStoreAPI {
	setAppTheme: (theme: AppTheme) => Promise<void>;
	setDebugSettings: (settings: DebugSettings) => Promise<void>;
	getSettings: (forceFetch?: boolean) => Promise<SettingsSchema>;
}

/**
 * Request-response helpers remain Base-owned but are reached only through
 * WorkflowSession in the application.
 */
export interface IWorkflowSessionHelperAPI {
	prepareUserMessageSkillTemplate: (
		command: SessionUserMessageSkillTemplateCommand
	) => Promise<SessionUserMessageSkillTemplateResult>;
	previewInstructionSkill: (
		command: SessionInstructionSkillPreviewRequest
	) => Promise<SessionInstructionSkillPreviewResult>;
}

/**
 * Private frontend transport contract for the backend-owned
 * WorkflowSessionWrapper.
 *
 * Wails implementations are private. Application code receives this contract
 * only through WorkflowSessionManagementAPI.
 */
export interface IWorkflowSessionTransportAPI {
	subscribeRuntimeEvents: (listener: (event: WorkflowSessionRuntimeEvent) => void) => () => void;

	createSession: (command: WorkflowSessionCreateSessionCommand) => Promise<WorkflowSessionCommandReceipt>;
	listWorkflowOptions: () => Promise<WorkflowSessionCatalogOption[]>;
	getWorkflowEntryDescription: (
		request: WorkflowSessionEntryDescriptionRequest
	) => Promise<WorkflowSessionEntryDescription>;
	prepareWorkflowSubmission: (request: WorkflowSessionPreparationRequest) => Promise<WorkflowSessionPreparationSummary>;
	submit: (command: WorkflowSessionSubmitCommand) => Promise<WorkflowSessionCommandReceipt>;
	selectWorkflow: (
		meta: WorkflowSessionSessionCommandMeta,
		sessionID: WorkflowSessionID,
		selection: WorkflowSessionWorkflowSelectionRequest
	) => Promise<WorkflowSessionCommandReceipt>;
	setTriggerRegistrationState: (
		command: WorkflowSessionSetTriggerRegistrationStateCommand
	) => Promise<WorkflowSessionCommandReceipt>;
	acceptTriggerEvent: (command: WorkflowSessionAcceptTriggerEventCommand) => Promise<WorkflowSessionCommandReceipt>;
	signalExecution: (command: WorkflowSessionSignalExecutionCommand) => Promise<WorkflowSessionCommandReceipt>;
	executeWorkItems: (command: WorkflowSessionExecuteWorkItemsCommand) => Promise<WorkflowSessionCommandReceipt>;
	retryWorkItem: (command: WorkflowSessionRetryWorkItemCommand) => Promise<WorkflowSessionCommandReceipt>;
	pauseExecution: (command: WorkflowSessionPauseExecutionCommand) => Promise<WorkflowSessionCommandReceipt>;
	resumeExecution: (command: WorkflowSessionResumeExecutionCommand) => Promise<WorkflowSessionCommandReceipt>;
	cancelExecution: (command: WorkflowSessionCancelExecutionCommand) => Promise<WorkflowSessionCommandReceipt>;
	resolveWorkflowWait: (command: WorkflowSessionResolveWorkflowWaitCommand) => Promise<WorkflowSessionCommandReceipt>;

	updateSessionConfiguration: (command: UpdateSessionConfigurationCommand) => Promise<WorkflowSessionCommandReceipt>;
	renameSession: (command: RenameSessionCommand) => Promise<WorkflowSessionCommandReceipt>;
	deleteSession: (command: DeleteSessionCommand) => Promise<WorkflowSessionCommandReceipt>;
	updateContinuationInput: (command: UpdateContinuationInputCommand) => Promise<WorkflowSessionCommandReceipt>;
	continueTurn: (command: ContinueTurnCommand) => Promise<WorkflowSessionCommandReceipt>;
	executeCalls: (command: ExecuteCallsCommand) => Promise<WorkflowSessionCommandReceipt>;
	retryCall: (command: RetryCallCommand) => Promise<WorkflowSessionCommandReceipt>;
	skipCall: (command: SkipCallCommand) => Promise<WorkflowSessionCommandReceipt>;
	completeCallAsError: (command: CompleteCallAsErrorCommand) => Promise<WorkflowSessionCommandReceipt>;
	resolveTurnWait: (command: ResolveWaitCommand) => Promise<WorkflowSessionCommandReceipt>;
	setAutomationHold: (command: SetAutomationHoldCommand) => Promise<WorkflowSessionCommandReceipt>;
	pauseTurn: (command: PauseTurnCommand) => Promise<WorkflowSessionCommandReceipt>;
	resumeTurn: (command: ResumeTurnCommand) => Promise<WorkflowSessionCommandReceipt>;
	cancelTurn: (command: CancelTurnCommand) => Promise<WorkflowSessionCommandReceipt>;
	editAndResend: (command: EditAndResendCommand) => Promise<WorkflowSessionCommandReceipt>;

	prepareUserMessageSkillTemplate: (
		command: SessionUserMessageSkillTemplateCommand
	) => Promise<SessionUserMessageSkillTemplateResult>;
	previewInstructionSkill: (
		command: SessionInstructionSkillPreviewRequest
	) => Promise<SessionInstructionSkillPreviewResult>;

	openAppView: (command: MCPAppOpenViewCommand) => Promise<WorkflowSessionCommandReceipt>;
	executeAppTool: (command: MCPAppExecuteToolCommand) => Promise<WorkflowSessionCommandReceipt>;
	stageAppContext: (command: MCPAppStageContextCommand) => Promise<WorkflowSessionCommandReceipt>;
	readAppResource: (request: MCPAppReadResourceRequest) => Promise<MCPAppResourceReadResult>;

	executeDirectTool: (command: WorkflowSessionExecuteDirectToolCommand) => Promise<WorkflowSessionDirectToolResponse>;
	resolveDirectToolWait: (
		command: WorkflowSessionResolveDirectToolWaitCommand
	) => Promise<WorkflowSessionDirectToolResponse>;

	publishConversation: (command: WorkflowSessionPublishConversationCommand) => Promise<WorkflowSessionCommandReceipt>;

	getConversation: (sessionID: WorkflowSessionID) => Promise<SessionStoreConversationProjection>;
	getSessionSnapshot: (sessionID: WorkflowSessionID) => Promise<WorkflowSessionUnifiedSessionSnapshot>;
	getTurnSnapshot: (turnID: TurnID) => Promise<WorkflowSessionUnifiedTurnSnapshot>;
	readWorkflow: (sessionID: WorkflowSessionID) => Promise<WorkflowSessionWorkflowProjection>;
	readWorkflowSession: (sessionID: WorkflowSessionID) => Promise<WorkflowSessionWorkflowSession>;
	readWorkflowExecution: (
		sessionID: WorkflowSessionID,
		executionID: WorkflowExecutionID
	) => Promise<WorkflowSessionExecution>;
	listWorkflowSessions: (request: { pageSize?: number; pageToken?: string }) => Promise<WorkflowSessionSessionPage>;
	searchWorkflowSessions: (request: {
		query: string;
		pageSize?: number;
		pageToken?: string;
	}) => Promise<WorkflowSessionSessionPage>;
	listWorkflowExecutions: (request: {
		sessionID: WorkflowSessionID;
		activeOnly?: boolean;
		limit?: number;
	}) => Promise<WorkflowSessionExecutionListItem[]>;
	exportSemanticSession: (sessionID: WorkflowSessionID) => Promise<WorkflowSessionSemanticExport>;
}

export interface IModelStoreAPI {
	listProviders(rootID?: ArtifactRootID): Promise<ModelProviderListItem[]>;

	listModels(rootID?: ArtifactRootID): Promise<ModelListItem[]>;

	getProvider(ref: ArtifactRef): Promise<ModelProviderView>;

	getModel(ref: ArtifactRef): Promise<ModelView>;

	getProviderAPIKeyStatus(ref: ArtifactRef): Promise<ProviderAPIKeyStatus>;

	createModel(request: ManagedModelCreateRequest): Promise<ManagedModelResult>;

	updateModel(request: ManagedModelReplaceRequest): Promise<ManagedModelResult>;

	deleteModel(ref: ArtifactRef, expectedRevision: number): Promise<void>;

	saveModelSettings(request: SaveModelSettingsRequest): Promise<ModelView>;

	setModelEnabled(ref: ArtifactRef, expectedRevision: number, enabled: boolean): Promise<StoreArtifact>;

	resetModelSettings(
		ref: ArtifactRef,
		expectedModelRevision: number,
		expectedSettingsRevision: number
	): Promise<ModelView>;
}

export interface IModelAggregateAPI {
	getDefaultProvider(): Promise<ArtifactRef | undefined>;
	getDefaultModel(): Promise<DefaultModelSelection>;

	setDefaultProvider(provider: ArtifactRef): Promise<void>;

	clearDefaultProvider(): Promise<void>;

	createProvider(request: ManagedProviderCreateRequest): Promise<ManagedProviderResult>;

	updateProvider(request: ManagedProviderReplaceRequest): Promise<ManagedProviderResult>;

	deleteProvider(ref: ArtifactRef, expectedProviderRevision: number): Promise<void>;

	setProviderEnabled(ref: ArtifactRef, expectedProviderRevision: number, enabled: boolean): Promise<StoreArtifact>;

	saveProviderSettings(request: SaveProviderSettingsRequest): Promise<ModelProviderView>;

	resetProviderSettings(
		ref: ArtifactRef,
		expectedProviderRevision: number,
		expectedSettingsRevision: number
	): Promise<ModelProviderView>;

	setProviderAPIKey(request: SetProviderAPIKeyRequest): Promise<ProviderAPIKeyStatus>;

	clearProviderAPIKey(
		ref: ArtifactRef,
		expectedProviderRevision: number,
		expectedAPIKeyRevision: number
	): Promise<ProviderAPIKeyStatus>;
}

export interface IToolStoreAPI {
	listToolPlugins(): Promise<PluginListItem[]>;

	getToolPlugin(plugin: ArtifactRef): Promise<PluginView>;

	listPluginTools(plugin: ArtifactRef): Promise<ToolStoreListItem[]>;

	getTool(tool: ArtifactRef): Promise<ToolView>;

	setToolEnabled(tool: ArtifactRef, expectedRevision: number, enabled: boolean): Promise<ToolView>;

	setToolPluginEnabled(plugin: ArtifactRef, expectedRevision: number, enabled: boolean): Promise<PluginView>;

	mapToolTarget(tool: ArtifactRef): Promise<CapabilityTarget>;

	resolveToolTarget(target: CapabilityTarget): Promise<ResolvedToolView>;
}

export interface IAgentStoreAPI {
	listAgents(request: ListAgentsRequest): Promise<AgentView[]>;

	listAgentsForManagement(): Promise<AgentView[]>;

	getAgent(agent: ArtifactRef): Promise<AgentView>;

	resolveAgent(agent: ArtifactRef): Promise<AgentResolution>;

	resolveAgentCapabilities(agent: ArtifactRef): Promise<AgentCapabilityPlan>;

	setAgentEnabled(agent: ArtifactRef, expectedRevision: number, enabled: boolean): Promise<AgentView>;

	addAgentPluginMember(request: AddPluginMemberRequest): Promise<PluginView>;

	addAgentPluginArtifactMember(request: AddPluginArtifactMemberRequest): Promise<PluginView>;

	removeAgentPluginMember(request: RemovePluginMemberRequest): Promise<PluginView>;

	resolveAgentPluginCapabilities(plugin: ArtifactRef): Promise<PluginCapabilityPlan>;

	listAgentPluginMembers(plugin: ArtifactRef): Promise<PluginDirectMembership>;

	createAgentPlugin(request: CreatePluginRequest): Promise<PluginView>;

	getAgentPlugin(plugin: ArtifactRef): Promise<PluginView>;

	listAgentPlugins(rootID: ArtifactRootID): Promise<PluginListItem[]>;

	listAgentPluginsForManagement(): Promise<PluginListItem[]>;

	updateAgentPlugin(request: UpdatePluginRequest): Promise<PluginView>;

	setAgentPluginEnabled(plugin: ArtifactRef, expectedRevision: number, enabled: boolean): Promise<PluginView>;

	deleteAgentPlugin(plugin: ArtifactRef, expectedRevision: number): Promise<void>;

	listAgentImportDestinations(): Promise<AgentImportDestination[]>;

	previewAgentImport(request: AgentImportPreviewRequest): Promise<AgentImportPreview>;

	commitAgentImport(request: AgentImportCommitRequest): Promise<AgentImportCommitResult>;

	exportAgent(agent: ArtifactRef): Promise<AgentExportResult>;

	deleteManagedAgent(agent: ArtifactRef, expectedRevision: number): Promise<void>;

	clearDefaultAgent(): Promise<void>;
	getDefaultAgent(): Promise<ArtifactRef | null>;
	setDefaultAgent(ref: ArtifactRef): Promise<void>;
}

export interface ITextStoreAPI {
	materializeText(text: ArtifactRef): Promise<TextMaterialization>;
}

export interface IToolTargetResolver {
	resolveToolTarget(target: CapabilityTarget): Promise<ResolvedToolView>;
}

export interface ISkillStoreAPI {
	getArtifactSkillDetails(skill: ArtifactRef, expectedRevision: number): Promise<ArtifactSkillDetails>;
	addSkillPluginMember(request: AddPluginMemberRequest): Promise<PluginView>;
	addSkillPath(request: SkillPathRegistration): Promise<SkillPathRegistrationResult>;
	attachSkillArtifactToPlugin(request: AddPluginArtifactMemberRequest): Promise<PluginView>;
	createManagedSkill(request: ManagedSkillCreateRequest): Promise<ManagedSkillCreateResult>;
	replaceManagedSkill(request: ManagedSkillReplaceRequest): Promise<ManagedSkillReplaceResult>;
	createSkillPlugin(request: CreatePluginRequest): Promise<PluginView>;
	deleteSkillPlugin(request: DeletePluginRequest): Promise<void>;
	getManagedSkillDocument(skill: ArtifactRef): Promise<StoreManagedSkillDocument>;
	getSkill(skill: ArtifactRef): Promise<StoreArtifact>;
	getSkillPlugin(plugin: ArtifactRef): Promise<PluginView>;
	listSkillPluginMemberships(skill: ArtifactRef): Promise<ArtifactPluginMembershipView[]>;
	listSkillPlugins(rootID: ArtifactRootID): Promise<PluginListItem[]>;
	listSkillPluginsForManagement(): Promise<PluginListItem[]>;
	listSkills(rootID: ArtifactRootID): Promise<StoreSkillListItem[]>;
	listSkillsForManagement(): Promise<StoreSkillListItem[]>;
	purgeSkill(skill: ArtifactRef, expectedRevision: number): Promise<void>;
	refreshSkillSource(rootID: ArtifactRootID, sourceID: ArtifactSourceID): Promise<void>;
	registerSkillDirectory(request: SkillDirectoryRegistration): Promise<StoreArtifactSourceSummary>;
	removeSkillPluginMember(request: RemovePluginMemberRequest): Promise<PluginView>;
	resolveSkillCapabilities(skill: ArtifactRef): Promise<CapabilityPlan>;
	resolveSkillPlugin(plugin: ArtifactRef): Promise<PluginCapabilityPlan>;
	setSkillPluginEnabled(plugin: ArtifactRef, expectedRevision: number, enabled: boolean): Promise<PluginView>;
	setSkillEnabled(skill: ArtifactRef, expectedRevision: number, enabled: boolean): Promise<StoreArtifact>;
	updateSkillPlugin(request: UpdatePluginRequest): Promise<PluginView>;
}

export interface ISkillAggregateAPI {
	resolveArtifactSkill(skill: ArtifactRef): Promise<ResolvedArtifactSkill>;

	resolveArtifactSkills(skills: ArtifactRef[]): Promise<ResolvedArtifactSkill[]>;

	listArtifactSkillRefs(filter: ArtifactSkillFilter): Promise<ArtifactRef[]>;

	describeArtifactSkill(skill: ArtifactRef): Promise<ArtifactSkillSummary>;
	getArtifactSkillsPrompt(filter: ArtifactSkillFilter): Promise<string>;
}

export interface IWorkspaceStoreAPI {
	getWorkspaceDefaultPolicy(): Promise<WorkspaceDefaultPolicyView>;

	getWorkspaceDirectory(directory: WorkspaceDirectoryRef): Promise<WorkspaceDirectoryView>;

	listWorkspaceDirectories(request: WorkspacePageRequest): Promise<WorkspacePage>;

	listWorkspaceDirectoryArtifacts(directory: WorkspaceDirectoryRef): Promise<WorkspaceArtifactView[]>;

	refreshWorkspaceDirectory(directory: WorkspaceDirectoryRef): Promise<WorkspaceDirectoryView>;

	registerWorkspaceDirectory(path: string): Promise<WorkspaceDirectoryView>;

	removeWorkspaceDirectory(directory: WorkspaceDirectoryRef, expectedRevision: number): Promise<void>;

	setWorkspaceDirectoryArtifactEnabled(
		directory: WorkspaceDirectoryRef,
		artifact: ArtifactRef,
		expectedRevision: number,
		enabled: boolean
	): Promise<WorkspaceArtifactView>;

	setWorkspaceDirectoryEnabled(
		directory: WorkspaceDirectoryRef,
		expectedRevision: number,
		enabled: boolean
	): Promise<WorkspaceDirectoryView>;

	clearDefaultWorkspace(): Promise<void>;
	exportWorkspaceSource(directory: WorkspaceDirectoryRef, workspace: ArtifactRef): Promise<WorkspaceSourceExport>;
	getDefaultWorkspace(): Promise<ArtifactRef | null>;
	setDefaultWorkspace(ref: ArtifactRef): Promise<void>;
}

export interface IWorkspaceRuntimeAPI {
	composeWorkspacePrompt(workspace: ArtifactRef, artifacts: ArtifactRef[]): Promise<WorkspacePromptPlan>;

	loadWorkspaceMCPServers(workspace: ArtifactRef, artifacts: ArtifactRef[]): Promise<WorkspaceMCPServerLoadPlan>;

	loadWorkspaceSkills(workspace: ArtifactRef, artifacts: ArtifactRef[]): Promise<WorkspaceSkillLoadPlan>;

	resolveWorkspaceRuntimePlan(
		workspace: ArtifactRef,
		selection: WorkspaceRuntimeSelection
	): Promise<WorkspaceRuntimePlan>;
}

export interface IWorkspaceManagementAPI {
	getWorkspaceDefaultPolicy(): Promise<WorkspaceDefaultPolicyView>;

	getWorkspaceDirectory(directory: WorkspaceDirectoryRef): Promise<WorkspaceDirectoryView>;

	listWorkspaceDirectories(request: WorkspacePageRequest): Promise<WorkspacePage>;

	listWorkspaceDirectoryArtifacts(directory: WorkspaceDirectoryRef): Promise<WorkspaceArtifactView[]>;

	refreshWorkspaceDirectory(directory: WorkspaceDirectoryRef): Promise<WorkspaceDirectoryView>;

	registerWorkspaceDirectory(path: string): Promise<WorkspaceDirectoryView>;

	removeWorkspaceDirectory(directory: WorkspaceDirectoryRef, expectedRevision: number): Promise<void>;

	setWorkspaceDirectoryArtifactEnabled(
		directory: WorkspaceDirectoryRef,
		artifact: ArtifactRef,
		expectedRevision: number,
		enabled: boolean
	): Promise<WorkspaceArtifactView>;

	setWorkspaceDirectoryEnabled(
		directory: WorkspaceDirectoryRef,
		expectedRevision: number,
		enabled: boolean
	): Promise<WorkspaceDirectoryView>;

	composeWorkspacePrompt(workspace: ArtifactRef, artifacts: ArtifactRef[]): Promise<WorkspacePromptPlan>;

	loadWorkspaceMCPServers(workspace: ArtifactRef, artifacts: ArtifactRef[]): Promise<WorkspaceMCPServerLoadPlan>;

	loadWorkspaceSkills(workspace: ArtifactRef, artifacts: ArtifactRef[]): Promise<WorkspaceSkillLoadPlan>;

	resolveWorkspaceRuntimePlan(
		workspace: ArtifactRef,
		selection: WorkspaceRuntimeSelection
	): Promise<WorkspaceRuntimePlan>;
}

export interface IAttachmentsDropAPI {
	/**
	 * Must be idempotent. Registers the underlying platform event listener. returns cleanup func.
	 */
	startListener(): () => void;

	/**
	 * Sets the current active target (e.g. the chat composer).
	 * Returns an unregister function.
	 */
	registerDropTarget(fn: (payload: AttachmentsDroppedPayload) => void): () => void;

	/**
	 * Called when a drop happens but there is no active target yet.
	 * Useful to navigate to /chats and let pending drops flush.
	 */
	setNoTargetHandler(fn: ((payload: AttachmentsDroppedPayload) => void) | null): void;
}

export interface IMCPStoreAPI {
	addMCPPluginMember(request: AddPluginMemberRequest): Promise<PluginView>;

	removeMCPPluginMember(request: RemovePluginMemberRequest): Promise<PluginView>;

	addMCPServerToPlugin(request: AddPluginArtifactMemberRequest): Promise<PluginView>;

	createMCPPlugin(request: CreatePluginRequest): Promise<PluginView>;

	deleteMCPPlugin(request: DeletePluginRequest): Promise<void>;

	getMCPPlugin(plugin: ArtifactRef): Promise<PluginView>;
	getMCPPolicy(policy: ArtifactRef): Promise<MCPPolicyView>;
	getMCPServerSecrets(server: ArtifactRef): Promise<MCPServerSecretsView>;
	getMCPSettings(): Promise<MCPSettings>;

	listMCPPluginMemberships(artifact: ArtifactRef): Promise<ArtifactPluginMembershipView[]>;
	listMCPPlugins(rootID: ArtifactRootID): Promise<PluginListItem[]>;
	listMCPPolicies(rootID: ArtifactRootID): Promise<MCPPolicyListItem[]>;
	listMCPServers(rootID: ArtifactRootID): Promise<MCPServerListItem[]>;
	listMCPPluginsPage(pageSize: number, pageToken?: string): Promise<MCPPluginPage>;
	listMCPServersPage(pageSize: number, pageToken?: string): Promise<MCPServerPage>;

	setMCPPluginEnabled(plugin: ArtifactRef, expectedRevision: number, enabled: boolean): Promise<PluginView>;
	saveMCPSettings(expectedRevision: number, settings: MCPAuthSettings): Promise<MCPSettings>;
	updateMCPPlugin(request: UpdatePluginRequest): Promise<PluginView>;
}

export interface IMCPAggregateAPI {
	listMCPPluginServers(plugin: ArtifactRef): Promise<MCPServerDetails[]>;

	getMCPServersForRuntimeServers(servers: MCPRuntimeServerID[]): Promise<MCPServerRuntimeDetails[]>;

	getMCPServer(server: ArtifactRef): Promise<MCPServerDetails>;
	createMCPServer(request: ManagedMCPCreateRequest): Promise<ManagedMCPCreateResult>;
	updateMCPServer(request: ManagedMCPReplaceRequest): Promise<ManagedMCPReplaceResult>;
	deleteMCPServer(server: ArtifactRef, expectedRevision: number): Promise<void>;
	saveMCPPolicy(request: ManagedMCPPolicyUpsertRequest): Promise<ManagedMCPPolicyUpsertResult>;
	deleteMCPPolicy(policy: ArtifactRef, expectedRevision: number): Promise<void>;
	saveMCPServerSettings(
		server: ArtifactRef,
		expectedSettingsRevision: number,
		data: MCPServerData
	): Promise<MCPServerDetails>;
	setMCPServerSecret(server: ArtifactRef, input: string, secret: string): Promise<MCPServerDetails>;
	clearMCPServerSecret(server: ArtifactRef, input: string): Promise<MCPServerDetails>;
}

export interface IMCPRuntimeAPI {
	cancelMCPServerAuthorization(server: MCPRuntimeServerID): Promise<boolean>;
	completeMCPArgument(
		server: MCPRuntimeServerID,
		request: MCPCompleteArgumentRequestBody
	): Promise<MCPCompletionResult>;

	connectMCPServer(server: MCPRuntimeServerID): Promise<MCPServerRuntimeSnapshot>;

	disconnectMCPServer(server: MCPRuntimeServerID): Promise<void>;

	getMCPPrompt(
		server: MCPRuntimeServerID,
		promptName: string,
		promptArguments: Record<string, string>
	): Promise<MCPGetPromptResponseBody>;

	listMCPServerPrompts(
		server: MCPRuntimeServerID,
		pageSize: number,
		pageToken?: string
	): Promise<MCPDiscoveryPage<MCPPromptRef>>;

	listMCPServerResources(
		server: MCPRuntimeServerID,
		pageSize: number,
		pageToken?: string
	): Promise<MCPDiscoveryPage<MCPResourceRef>>;

	listMCPServerResourceTemplates(
		server: MCPRuntimeServerID,
		pageSize: number,
		pageToken?: string
	): Promise<MCPDiscoveryPage<MCPResourceTemplateRef>>;

	listMCPServerTools(
		server: MCPRuntimeServerID,
		pageSize: number,
		pageToken?: string
	): Promise<MCPDiscoveryPage<MCPToolCapability>>;

	readMCPResource(server: MCPRuntimeServerID, uri: string): Promise<MCPReadResourceResponseBody>;
	refreshMCPServer(server: MCPRuntimeServerID): Promise<MCPServerRuntimeSnapshot>;
}
