import type { Artifact, ArtifactAddress, ArtifactRef, ArtifactState } from '@/appsdk/artifacts/spec/artifact';
import type { PluginListItem, PluginView } from '@/appsdk/artifacts/spec/plugin';

type MCPTimestamp = string;
export type MCPRuntimeServerID = string;
type MCPRuntimeCatalogID = string;

export interface PortableSource<T> {
	data: T;
	text: string;
	fileName: string;
	extension: string;
}

export const MCP_SCHEMA_VERSION = 'v1';
export const MCP_APP_HTML_MIME_TYPE = 'text/html;profile=mcp-app';

/**
 * Frontend normalization for the separate generated MCP page DTOs.
 *
 * The generated API still exposes named page DTOs below. Use those DTOs at a
 * direct Wails boundary when the endpoint return type identifies one.
 */
export interface MCPDiscoveryPage<T> {
	items: T[];
	nextPageToken?: string;
}

export enum MCPContentType {
	Text = 'text',
	Image = 'image',
	Audio = 'audio',
	ResourceLink = 'resource_link',
	Resource = 'resource',
}

interface MCPIcon {
	src: string;
	mimeType?: string;
	sizes?: string[];
	theme?: string;
}

export interface MCPResourceContents {
	uri: string;
	mimeType?: string;
	text?: string;
	blob?: number[];
	_meta?: Record<string, unknown>;
}

export interface MCPContent {
	type: MCPContentType;
	text?: string;
	data?: number[];
	mimeType?: string;
	uri?: string;
	name?: string;
	title?: string;
	description?: string;
	size?: number;
	resource?: MCPResourceContents;
	annotations?: Record<string, unknown>;
	_meta?: Record<string, unknown>;
	icons?: MCPIcon[];
}

interface MCPPromptMessage {
	role: string;
	content: MCPContent;
}

export interface MCPReadResourceResponseBody {
	server: MCPRuntimeServerID;
	uri: string;
	contents?: MCPContent[];
}

export interface MCPGetPromptResponseBody {
	server: MCPRuntimeServerID;
	promptName: string;
	description?: string;
	messages?: MCPPromptMessage[];
}

export interface MCPCompletionResult {
	values?: string[];
	total?: number;
	hasMore?: boolean;
}

/**
 * The generated binding declares refType as string. Keep this DTO broad so
 * future backend values are not rejected at the transport boundary.
 */

export interface MCPCompleteArgumentRequestBody {
	refType: string;
	name: string;
	argumentName: string;
	argumentValue?: string;
	context?: Record<string, string>;
}

export interface MCPPluginPage {
	items: PluginListItem[];
	nextPageToken?: string;
}

export interface MCPServerPage {
	items: MCPServerListItem[];
	nextPageToken?: string;
}

export enum MCPServerType {
	Stdio = 'stdio',
	HTTP = 'http',
}

export enum MCPTransportType {
	StreamableHTTP = 'streamableHTTP',
	Stdio = 'stdio',
}

export enum MCPInputKind {
	Text = 'text',
	Secret = 'secret',
	Path = 'path',
	OAuthClientCredentials = 'oauthClientCredentials',
}

export enum MCPSecretKind {
	StdioEnv = 'stdioEnv',
	OAuthClientCredentials = 'oauthClientCredentials',
	HTTPHeader = 'httpHeader',

	// Runtime-managed only. Put and Delete intentionally reject this value.
	OAuthToken = 'oauthToken',
}

export enum MCPTrustLevel {
	Untrusted = 'untrusted',
	Trusted = 'trusted',
}

export enum MCPHTTPAuthMode {
	None = 'none',
	APIKey = 'apiKey',
	OAuth = 'oauth',
	ClientCredentials = 'clientCredentials',
}

export enum MCPAuthState {
	NotRequired = 'notRequired',
	Required = 'required',
	Authorized = 'authorized',
	Expired = 'expired',
	InsufficientScope = 'insufficientScope',
	Error = 'error',
}

export interface MCPAuthStatus {
	server: MCPRuntimeServerID;
	authMode: MCPHTTPAuthMode;
	state: MCPAuthState;
	scopes?: string[];
	expiresAt?: MCPTimestamp;
	lastError?: string;
	authorizationServer?: string;
	resource?: string;
}

export interface MCPOAuthAuthorization {
	server: MCPRuntimeServerID;
	authorizationURL: string;
	expiresAt?: MCPTimestamp;
}

export enum MCPAuthHealthState {
	NotRequired = 'notRequired',
	NotConfigured = 'notConfigured',
	AuthorizationNeeded = 'authorizationNeeded',
	AuthorizationPending = 'authorizationPending',
	Authorized = 'authorized',
	Expired = 'expired',
	InsufficientScope = 'insufficientScope',
	Error = 'error',
}

export enum MCPApprovalRule {
	Ask = 'ask',
	Allow = 'allow',
	Deny = 'deny',
}

export enum MCPExecutionMode {
	Manual = 'manual',
	Auto = 'auto',
}

export enum MCPServerStatus {
	Disabled = 'disabled',
	Disconnected = 'disconnected',
	Connecting = 'connecting',
	Ready = 'ready',
	Error = 'error',
}

export enum MCPToolRisk {
	Unknown = 'unknown',
	Read = 'read',
	Write = 'write',
	Destructive = 'destructive',
	OpenWorld = 'openWorld',
}

export enum MCPTaskSupport {
	Forbidden = 'forbidden',
	Optional = 'optional',
	Required = 'required',
}

interface MCPServerPolicy {
	defaultApprovalRule: MCPApprovalRule;
	defaultExecutionMode: MCPExecutionMode;
	requireApprovalForUnknownRisk: boolean;
	requireApprovalForWrite: boolean;
	requireApprovalForDestructive: boolean;
}

interface MCPToolPolicyOverride {
	toolName: string;
	approvalRule?: MCPApprovalRule;
	executionMode?: MCPExecutionMode;
	allowStaleDigest?: boolean;
	expectedDigest?: string;
}

interface MCPAppsPolicy {
	enabled: boolean;
	allowAppInitiatedToolCalls: boolean;
	requireApprovalForOpenLink: boolean;
	requireApprovalForContextUpdates: boolean;
}

export interface MCPPolicy {
	trustLevel: MCPTrustLevel;
	defaultPolicy: MCPServerPolicy;
	toolPolicies?: Record<string, MCPToolPolicyOverride>;
	appsPolicy: MCPAppsPolicy;
}

interface MCPInputBinding {
	value?: string;
	secretRef?: string;
}

export interface MCPServerData {
	schemaVersion: string;
	selectedConnectionProfile?: string;
	inputs?: Record<string, MCPInputBinding>;
	additionalPolicies?: ArtifactRef[];
}

interface MCPInstallationInputView {
	value?: string;
	secretConfigured: boolean;
}

export interface MCPServerInstallationDataView {
	selectedConnectionProfile?: string;
	inputs?: Record<string, MCPInstallationInputView>;
	additionalPolicies?: ArtifactRef[];
}

interface MCPServerCore {
	type: MCPServerType;
	command?: string;
	args?: string[];
	env?: Record<string, string>;
	url?: string;
	headers?: Record<string, string>;
}

interface MCPServerInclude {
	tools?: string[];
	resources?: string[];
	prompts?: string[];
}

export interface MCPAuthenticationDeclaration {
	mode: MCPHTTPAuthMode;
	clientCredentialsInput?: string;
	clientIDMetadataDocumentURL?: string;
}

interface MCPInputDeclaration {
	kind: MCPInputKind;
	label?: string;
	description?: string;
	note?: string;
	placeholder?: string;
	required?: boolean;
	default?: string;
	clientSecretRequired?: boolean;
}

interface MCPInstallationDeclaration {
	note?: string;
	inputs?: Record<string, MCPInputDeclaration>;
	allowEnvironment?: string[];
}

interface MCPStdioProfile {
	command?: string;
	args?: string[];
	env?: Record<string, string>;
	removeEnv?: string[];
}

interface MCPHTTPProfile {
	url?: string;
	headers?: Record<string, string>;
	removeHeaders?: string[];
}

interface MCPConnectionProfile {
	platforms?: Array<'linux' | 'darwin' | 'windows'>;
	stdio?: MCPStdioProfile;
	http?: MCPHTTPProfile;
}

interface MCPServerPolicyReference {
	name: string;
	required: boolean;
}

interface MCPServerConfiguration {
	timeoutMS?: number;
	auth: MCPAuthenticationDeclaration;
	install: MCPInstallationDeclaration;
	connectionProfiles?: Record<string, MCPConnectionProfile>;
	policy?: MCPServerPolicyReference;
}

/**
 * Exact frontend projection of Go server.ServerDocument.
 *
 * It is used for mutable user Servers and protected built-in Servers alike.
 * It is not a portable declaration and does not contain raw secret values.
 */
export interface MCPServerDocument {
	logicalName: string;
	logicalVersion?: string;
	displayName?: string;
	description?: string;
	labels?: Record<string, string>;
	mcpServer: MCPServerCore;
	include?: MCPServerInclude;
	configuration: MCPServerConfiguration;
}

export interface ManagedMCPCreateRequest {
	plugin: ArtifactRef;
	expectedPluginRevision: number;
	document: MCPServerDocument;
	enabled: boolean;
}

export interface ManagedMCPCreateResult {
	artifact: Artifact;
	address: ArtifactAddress;
	plugin: PluginView;
	membershipCreated: boolean;
}

export interface ManagedMCPPolicyUpsertRequest {
	plugin: ArtifactRef;
	expectedPluginRevision: number;
	name: string;
	description?: string;
	policy: MCPPolicy;
	enabled: boolean;
}

export interface ManagedMCPPolicyUpsertResult {
	artifact: Artifact;
	address: ArtifactAddress;
	plugin: PluginView;
	membershipCreated: boolean;
}

export interface ManagedMCPReplaceRequest {
	plugin: ArtifactRef;
	expectedPluginRevision: number;
	artifact: ArtifactRef;
	expectedArtifactRevision: number;
	document: MCPServerDocument;
	enabled: boolean;
}

export interface ManagedMCPReplaceResult {
	artifact: Artifact;
	address: ArtifactAddress;
	plugin: PluginView;
}

export interface MCPServerInstallationView {
	artifact: Artifact;
	document: MCPServerDocument;
	installation: MCPServerInstallationDataView;
	installationRevision: number;
	builtIn: boolean;
}

export interface MCPPolicyView {
	artifact: Artifact;
	body: MCPPolicy;
	builtIn: boolean;
}

interface MCPEffectivePolicy {
	body: MCPPolicy;
	conflicts?: Record<string, string>;
	digest: string;
}

export interface MCPAuthHealth {
	server: MCPRuntimeServerID;
	authMode: MCPHTTPAuthMode;
	state: MCPAuthHealthState;
	configured: boolean;
	resource?: string;
	scopes?: string[];
	expiresAt?: MCPTimestamp;
	authorizationPending?: boolean;
	authorizationURL?: string;
	authorizationExpiresAt?: MCPTimestamp;
	oauthRedirectURL?: string;
	oauthLoopbackListenAddr?: string;
	oauthLoopbackReady?: boolean;
	oauthLoopbackError?: string;
	lastError?: string;
}

interface MCPServerCapabilitiesSummary {
	tools?: boolean;
	toolsListChanged?: boolean;
	resources?: boolean;
	resourcesSubscribe?: boolean;
	resourcesListChanged?: boolean;
	prompts?: boolean;
	promptsListChanged?: boolean;
	completions?: boolean;
	experimental?: Record<string, unknown>;
	extensions?: Record<string, unknown>;
}

interface MCPImplementationInfo {
	name?: string;
	version?: string;
}

export interface MCPServerRuntimeSnapshot {
	server: MCPRuntimeServerID;
	catalog: MCPRuntimeCatalogID;
	status: MCPServerStatus;
	generation: number;
	negotiatedProtocolVersion?: string;
	serverInfo?: MCPImplementationInfo;
	serverCapabilities?: MCPServerCapabilitiesSummary;
	instructions?: string;
	lastError?: string;
	lastConnectedAt?: string;
	lastSyncedAt?: string;
	toolCount: number;
	resourceCount: number;
	resourceTemplateCount: number;
	promptCount: number;
	snapshotDigest?: string;
}

export interface MCPServerRuntimeDetails {
	ref: ArtifactRef;
	connection: MCPServerRuntimeSnapshot;
	authorization?: MCPAuthStatus;
	pendingAuthorization?: MCPOAuthAuthorization;
}

export interface MCPServerDetails {
	settings: MCPServerInstallationView;
	policy: MCPEffectivePolicy;
	authorization: MCPAuthHealth;
	connection: MCPServerRuntimeSnapshot;
}

interface MCPServerSecretInput {
	name: string;
	label?: string;
	description?: string;
	required: boolean;
	kind: MCPInputKind;
	configured: boolean;
}

export interface MCPServerSecretsView {
	inputs: MCPServerSecretInput[];
}

export interface MCPAuthSettings {
	oauthLoopbackListenAddr?: string;
}

export interface MCPSettings {
	revision: number;
	oauthLoopbackListenAddr?: string;
}

export interface MCPServerListItem {
	ref: ArtifactRef;
	name: string;
	displayName: string;
	description?: string;
	state: ArtifactState;
	enabled: boolean;
	revision: number;
	definitionDigest?: string;
	builtIn: boolean;
}

export interface MCPPolicyListItem {
	ref: ArtifactRef;
	name: string;
	displayName: string;
	description?: string;
	state: ArtifactState;
	enabled: boolean;
	revision: number;
	definitionDigest?: string;
	builtIn: boolean;
}
export interface MCPPluginView {
	plugin: PluginListItem;
	ref: ArtifactRef;
	displayName: string;
	logicalName: string;
	description?: string;
	enabled: boolean;
	builtIn: boolean;
	editable: boolean;
	deletable: boolean;
	baseline: boolean;
}

export interface MCPServerView {
	ref: ArtifactRef;
	runtimeServerID?: MCPRuntimeServerID;
	artifact: Artifact;
	plugin: ArtifactRef;
	logicalName: string;
	displayName: string;
	document?: MCPServerDocument;
	installation?: MCPServerInstallationDataView;
	installationRevision?: number;
	enabled: boolean;
	builtIn: boolean;
	policy?: MCPEffectivePolicy;
	policyRef?: ArtifactRef;
	loadError?: string;
	authHealth?: MCPAuthHealth;
	runtime?: MCPServerRuntimeSnapshot;
}

export interface MCPSetupSecretTarget {
	kind: MCPSecretKind;
	slot: string;
}

export interface MCPSetupInputView {
	name: string;
	declaration: MCPInputDeclaration;
	target?: MCPSetupSecretTarget;
	boundValue?: string;
	secretConfigured: boolean;
}

export interface MCPSetupSubmissionValue {
	value?: string;
	clientID?: string;
	clientSecret?: string;
}

export interface MCPServerSetupView {
	server: ArtifactRef;
	displayName: string;
	builtIn: boolean;
	settingsRevision: number;
	note?: string;
	inputs: MCPSetupInputView[];
}

export interface MCPStdioSecretDraft {
	inputName?: string;
	envName: string;
	existingSecretConfigured?: boolean;
	secretValue: string;
	deleteExisting: boolean;
}

export interface MCPHTTPSecretDraft {
	inputName?: string;
	headerName: string;
	valuePrefix: string;
	valueSuffix: string;
	existingSecretConfigured?: boolean;
	secretValue: string;
	deleteExisting: boolean;
}

interface MCPOAuthClientCredentialsDraft {
	inputName?: string;
	existingSecretConfigured?: boolean;
	secretJSON: string;
	deleteExisting: boolean;
	useClientCredentials: boolean;
}

export interface MCPServerDraft {
	logicalName: string;
	displayName: string;
	enabled: boolean;
	transport: MCPTransportType;
	trustLevel: MCPTrustLevel;

	stdioCommand: string;
	stdioArgs: string[];
	stdioEnv: Record<string, string>;
	stdioStartupTimeoutMS?: number;
	stdioSecrets: MCPStdioSecretDraft[];

	httpURL: string;
	httpHeaders: Record<string, string>;
	httpTimeoutMS?: number;
	httpAuthMode: MCPHTTPAuthMode;
	httpAPIKey?: MCPHTTPSecretDraft;
	httpOAuthClientCredentials: MCPOAuthClientCredentialsDraft;
	httpClientIDMetadataDocumentURL: string;

	defaultPolicy: MCPServerPolicy;
	toolPolicies: Record<string, MCPToolPolicyOverride>;
	appsPolicy: MCPAppsPolicy;
}

interface MCPToolAnnotations {
	destructiveHint?: boolean;
	idempotentHint: boolean;
	openWorldHint?: boolean;
	readOnlyHint: boolean;
	title?: string;
}

export enum MCPAppVisibility {
	Model = 'model',
	App = 'app',
}

interface MCPToolAppInfo {
	resourceUri?: string;
	visibility?: MCPAppVisibility[];
}

export interface MCPToolCapability {
	server: MCPRuntimeServerID;
	toolName: string;
	providerToolName: string;
	choiceID: string;

	title?: string;
	displayName: string;
	description?: string;

	inputSchema?: Record<string, unknown>;
	outputSchema?: Record<string, unknown>;

	annotations?: MCPToolAnnotations;
	inferredRisk: MCPToolRisk;
	approvalRule: MCPApprovalRule;
	executionMode: MCPExecutionMode;
	taskSupport: MCPTaskSupport;
	app?: MCPToolAppInfo;

	digest: string;
	enabled: boolean;
	stale?: boolean;
}

export interface MCPResourceRef {
	server: MCPRuntimeServerID;
	uri: string;
	name?: string;
	title?: string;
	displayName: string;
	description?: string;
	mimeType?: string;
	size?: number;
	annotations?: Record<string, unknown>;
	digest?: string;
}

export interface MCPArgumentDefinition {
	name: string;
	title?: string;
	description?: string;
	required?: boolean;
}

export interface MCPResourceTemplateRef {
	server: MCPRuntimeServerID;
	uriTemplate: string;
	name?: string;
	title?: string;
	displayName: string;
	description?: string;
	mimeType?: string;
	arguments?: Record<string, MCPArgumentDefinition>;
	annotations?: Record<string, unknown>;
	digest?: string;
}

export interface MCPPromptRef {
	server: MCPRuntimeServerID;
	promptName: string;
	title?: string;
	displayName: string;
	description?: string;
	arguments?: Record<string, MCPArgumentDefinition>;
	digest?: string;
}

export interface MCPRuntimeResourceTemplateSelection extends MCPResourceTemplateRef {
	argumentValues?: Record<string, string>;
}

export interface MCPRuntimePromptSelection extends MCPPromptRef {
	argumentValues?: Record<string, string>;
}

export type MCPPromptPage = MCPDiscoveryPage<MCPPromptRef>;

export type MCPResourcePage = MCPDiscoveryPage<MCPResourceRef>;

export type MCPResourceTemplatePage = MCPDiscoveryPage<MCPResourceTemplateRef>;

export type MCPToolCapabilityPage = MCPDiscoveryPage<MCPToolCapability>;
