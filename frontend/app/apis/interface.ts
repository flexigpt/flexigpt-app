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
	CancelRunCommand,
	CompleteCallAsErrorCommand,
	ContinueRunCommand,
	CreateSessionCommand,
	DeleteSessionCommand,
	EditAndResendCommand,
	ExecuteCallsCommand,
	PauseRunCommand,
	RenameSessionCommand,
	ResolveWaitCommand,
	ResumeRunCommand,
	RetryCallCommand,
	Session,
	SessionInstructionSkillPreviewRequest,
	SessionInstructionSkillPreviewResult,
	SessionRunObserver,
	SessionRunSnapshot,
	SessionRuntimeListItem,
	SessionSnapshot,
	SessionSnapshotObserver,
	SessionUserMessageSkillTemplateCommand,
	SessionUserMessageSkillTemplateResult,
	SetAutomationHoldCommand,
	SkipCallCommand,
	StartRunCommand,
	UpdateContinuationInputCommand,
	UpdateSessionConfigurationCommand,
} from '@/spec/session';
import type { SessionCommandReceipt, SessionID, SessionRuntimeEvent, TurnID } from '@/spec/session_base';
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
import type {
	SessionStoreConversationProjection,
	SessionStoreListSessionRunsRequest,
	SessionStoreListSessionsRequest,
	SessionStoreRunListItem,
	SessionStoreSearchSessionsRequest,
	SessionStoreSessionPage,
} from '@/spec/sessionstore';
import type {
	SessionV3AcceptTriggerEventCommand,
	SessionV3ActivityProjection,
	SessionV3AppInstance,
	SessionV3AppResourceReadRequest,
	SessionV3AppResourceReadResult,
	SessionV3CancelExecutionCommand,
	SessionV3CommandReceipt,
	SessionV3CompleteConversationHandoffCommand,
	SessionV3CompleteToolCallAsErrorCommand,
	SessionV3ContinueExecutionCommand,
	SessionV3ConversationProjection,
	SessionV3CreateSessionCommand,
	SessionV3DeleteSessionCommand,
	SessionV3EditAndResendCommand,
	SessionV3ExecuteAppToolCommand,
	SessionV3ExecuteToolCallsCommand,
	SessionV3ExecuteWorkItemsCommand,
	SessionV3Execution,
	SessionV3ExecutionID,
	SessionV3ExecutionListItem,
	SessionV3ExecutionObserver,
	SessionV3ExecutionUsageProjection,
	SessionV3InstructionSkillPreviewRequest,
	SessionV3InstructionSkillPreviewResult,
	SessionV3ListExecutionsRequest,
	SessionV3ListSessionsRequest,
	SessionV3ModelOperationProjection,
	SessionV3OpenAppViewCommand,
	SessionV3PauseExecutionCommand,
	SessionV3RenameSessionCommand,
	SessionV3ResolveWaitCommand,
	SessionV3ResumeExecutionCommand,
	SessionV3RetryToolCallCommand,
	SessionV3RuntimeEvent,
	SessionV3SearchSessionsRequest,
	SessionV3SemanticSessionExport,
	SessionV3Session,
	SessionV3SessionID,
	SessionV3SessionPage,
	SessionV3SessionRuntimeProjection,
	SessionV3SessionSnapshotProjection,
	SessionV3SetAutomationHoldCommand,
	SessionV3SetTriggerRegistrationStateCommand,
	SessionV3SignalExecutionCommand,
	SessionV3SkipToolCallCommand,
	SessionV3SnapshotObserver,
	SessionV3StageAppContextCommand,
	SessionV3SubmitMessageCommand,
	SessionV3ToolAttemptProjection,
	SessionV3ToolCallProjection,
	SessionV3UpdateContinuationInputCommand,
	SessionV3UpdateSessionDefaultsCommand,
	SessionV3UserMessageSkillTemplatePreparationRequest,
	SessionV3UserMessageSkillTemplateResult,
	SessionV3WaitProjection,
	SessionV3WorkflowProjection,
} from '@/spec/sessionv3';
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
import type { WorkflowStartCommand, WorkflowTriggerRegistrationCommand } from '@/spec/workflow';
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

export interface ISessionRuntimeAPI {
	subscribeRuntimeEvents(listener: (event: SessionRuntimeEvent) => void): () => void;

	prepareUserMessageSkillTemplate(
		command: SessionUserMessageSkillTemplateCommand
	): Promise<SessionUserMessageSkillTemplateResult>;
	previewInstructionSkill(
		command: SessionInstructionSkillPreviewRequest
	): Promise<SessionInstructionSkillPreviewResult>;

	openAppView(command: MCPAppOpenViewCommand): Promise<SessionCommandReceipt>;
	executeAppTool(command: MCPAppExecuteToolCommand): Promise<SessionCommandReceipt>;
	stageAppContext(command: MCPAppStageContextCommand): Promise<SessionCommandReceipt>;
	readAppResource(request: MCPAppReadResourceRequest): Promise<MCPAppResourceReadResult>;

	createSession(command: CreateSessionCommand): Promise<SessionCommandReceipt>;
	updateSessionConfiguration(command: UpdateSessionConfigurationCommand): Promise<SessionCommandReceipt>;
	renameSession(command: RenameSessionCommand): Promise<SessionCommandReceipt>;
	deleteSession(command: DeleteSessionCommand): Promise<SessionCommandReceipt>;

	startRun(command: StartRunCommand): Promise<SessionCommandReceipt>;
	updateContinuationInput(command: UpdateContinuationInputCommand): Promise<SessionCommandReceipt>;
	continueRun(command: ContinueRunCommand): Promise<SessionCommandReceipt>;
	executeCalls(command: ExecuteCallsCommand): Promise<SessionCommandReceipt>;
	retryCall(command: RetryCallCommand): Promise<SessionCommandReceipt>;
	skipCall(command: SkipCallCommand): Promise<SessionCommandReceipt>;
	completeCallAsError(command: CompleteCallAsErrorCommand): Promise<SessionCommandReceipt>;
	resolveWait(command: ResolveWaitCommand): Promise<SessionCommandReceipt>;
	setAutomationHold(command: SetAutomationHoldCommand): Promise<SessionCommandReceipt>;
	pauseRun(command: PauseRunCommand): Promise<SessionCommandReceipt>;
	resumeRun(command: ResumeRunCommand): Promise<SessionCommandReceipt>;
	cancelRun(command: CancelRunCommand): Promise<SessionCommandReceipt>;
	editAndResend(command: EditAndResendCommand): Promise<SessionCommandReceipt>;

	getSessionSnapshot(sessionID: SessionID): Promise<SessionSnapshot>;
	getRunSnapshot(turnID: TurnID): Promise<SessionRunSnapshot>;
	listRuntimeSessions(): Promise<SessionRuntimeListItem[]>;
}

export interface ISessionStoreAPI {
	readSession(sessionID: SessionID, forceFetch?: boolean): Promise<Session>;
	readConversation(sessionID: SessionID, forceFetch?: boolean): Promise<SessionStoreConversationProjection>;
	readRun(sessionID: SessionID, turnID: TurnID, forceFetch?: boolean): Promise<SessionRunSnapshot>;
	listSessions(request?: SessionStoreListSessionsRequest): Promise<SessionStoreSessionPage>;
	searchSessions(request: SessionStoreSearchSessionsRequest): Promise<SessionStoreSessionPage>;
	listSessionRuns(request: SessionStoreListSessionRunsRequest): Promise<SessionStoreRunListItem[]>;
	exportSession(sessionID: SessionID): Promise<string>;
}

export interface ISessionManagementAPI extends ISessionRuntimeAPI, ISessionStoreAPI {
	observeSession(sessionID: SessionID, listener: SessionSnapshotObserver): () => void;

	observeRun(sessionID: SessionID, turnID: TurnID, listener: SessionRunObserver): () => void;

	dispose(): void;
}

/**
 * Frontend transport contract for the backend-owned SessionV3Wrapper.
 *
 * Wails implementations are private. Application code receives this contract
 * only through SessionV3ManagementAPI.
 */
export interface ISessionV3API {
	subscribeRuntimeEvents: (listener: (event: SessionV3RuntimeEvent) => void) => () => void;

	createSession: (command: SessionV3CreateSessionCommand) => Promise<SessionV3CommandReceipt>;
	submitMessage: (command: SessionV3SubmitMessageCommand) => Promise<SessionV3CommandReceipt>;

	startWorkflow: (command: WorkflowStartCommand) => Promise<SessionV3CommandReceipt>;
	registerWorkflowTriggers: (command: WorkflowTriggerRegistrationCommand) => Promise<SessionV3CommandReceipt>;
	setTriggerRegistrationState: (
		command: SessionV3SetTriggerRegistrationStateCommand
	) => Promise<SessionV3CommandReceipt>;
	acceptTriggerEvent: (command: SessionV3AcceptTriggerEventCommand) => Promise<SessionV3CommandReceipt>;

	signalExecution: (command: SessionV3SignalExecutionCommand) => Promise<SessionV3CommandReceipt>;
	executeWorkItems: (command: SessionV3ExecuteWorkItemsCommand) => Promise<SessionV3CommandReceipt>;
	continueExecution: (command: SessionV3ContinueExecutionCommand) => Promise<SessionV3CommandReceipt>;
	completeConversationHandoff: (
		command: SessionV3CompleteConversationHandoffCommand
	) => Promise<SessionV3CommandReceipt>;
	pauseExecution: (command: SessionV3PauseExecutionCommand) => Promise<SessionV3CommandReceipt>;
	resumeExecution: (command: SessionV3ResumeExecutionCommand) => Promise<SessionV3CommandReceipt>;
	cancelExecution: (command: SessionV3CancelExecutionCommand) => Promise<SessionV3CommandReceipt>;
	resolveWait: (command: SessionV3ResolveWaitCommand) => Promise<SessionV3CommandReceipt>;

	renameSession: (command: SessionV3RenameSessionCommand) => Promise<SessionV3CommandReceipt>;
	updateSessionDefaults: (command: SessionV3UpdateSessionDefaultsCommand) => Promise<SessionV3CommandReceipt>;
	prepareUserMessageSkillTemplate: (
		request: SessionV3UserMessageSkillTemplatePreparationRequest
	) => Promise<SessionV3UserMessageSkillTemplateResult>;
	previewInstructionSkill: (
		request: SessionV3InstructionSkillPreviewRequest
	) => Promise<SessionV3InstructionSkillPreviewResult>;
	updateContinuationInput: (command: SessionV3UpdateContinuationInputCommand) => Promise<SessionV3CommandReceipt>;

	executeToolCalls: (command: SessionV3ExecuteToolCallsCommand) => Promise<SessionV3CommandReceipt>;
	retryToolCall: (command: SessionV3RetryToolCallCommand) => Promise<SessionV3CommandReceipt>;
	skipToolCall: (command: SessionV3SkipToolCallCommand) => Promise<SessionV3CommandReceipt>;
	completeToolCallAsError: (command: SessionV3CompleteToolCallAsErrorCommand) => Promise<SessionV3CommandReceipt>;
	setAutomationHold: (command: SessionV3SetAutomationHoldCommand) => Promise<SessionV3CommandReceipt>;

	openAppView: (command: SessionV3OpenAppViewCommand) => Promise<SessionV3CommandReceipt>;
	executeAppTool: (command: SessionV3ExecuteAppToolCommand) => Promise<SessionV3CommandReceipt>;
	stageAppContext: (command: SessionV3StageAppContextCommand) => Promise<SessionV3CommandReceipt>;
	readAppResource: (request: SessionV3AppResourceReadRequest) => Promise<SessionV3AppResourceReadResult>;

	editAndResend: (command: SessionV3EditAndResendCommand) => Promise<SessionV3CommandReceipt>;
	deleteSession: (command: SessionV3DeleteSessionCommand) => Promise<SessionV3CommandReceipt>;

	conversation: (id: SessionV3SessionID) => Promise<SessionV3ConversationProjection>;
	activities: (id: SessionV3SessionID) => Promise<SessionV3ActivityProjection>;
	sessionRuntimeProjection: (id: SessionV3SessionID) => Promise<SessionV3SessionRuntimeProjection>;
	snapshot: (id: SessionV3SessionID) => Promise<SessionV3SessionSnapshotProjection>;
	modelOperations: (id: SessionV3SessionID) => Promise<SessionV3ModelOperationProjection[]>;
	toolCalls: (id: SessionV3SessionID) => Promise<SessionV3ToolCallProjection[]>;
	toolAttempts: (id: SessionV3SessionID) => Promise<SessionV3ToolAttemptProjection[]>;
	waits: (id: SessionV3SessionID) => Promise<SessionV3WaitProjection[]>;
	apps: (id: SessionV3SessionID) => Promise<SessionV3AppInstance[]>;
	usage: (id: SessionV3SessionID) => Promise<SessionV3ExecutionUsageProjection[]>;
	workflow: (id: SessionV3SessionID) => Promise<SessionV3WorkflowProjection>;
	execution: (sessionID: SessionV3SessionID, executionID: SessionV3ExecutionID) => Promise<SessionV3Execution>;

	listSessions: (request: SessionV3ListSessionsRequest) => Promise<SessionV3SessionPage>;
	searchSessions: (request: SessionV3SearchSessionsRequest) => Promise<SessionV3SessionPage>;
	listExecutions: (request: SessionV3ListExecutionsRequest) => Promise<SessionV3ExecutionListItem[]>;
	session: (id: SessionV3SessionID) => Promise<SessionV3Session>;
	exportSession: (id: SessionV3SessionID) => Promise<SessionV3SemanticSessionExport>;
}

export interface ISessionV3ManagementAPI extends ISessionV3API {
	observeSession: (sessionID: SessionV3SessionID, listener: SessionV3SnapshotObserver) => () => void;
	observeExecution: (
		sessionID: SessionV3SessionID,
		executionID: SessionV3ExecutionID,
		listener: SessionV3ExecutionObserver
	) => () => void;

	dispose: () => void;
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
