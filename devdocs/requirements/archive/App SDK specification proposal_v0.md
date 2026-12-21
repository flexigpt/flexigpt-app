## Recommendation

Define a new consumer contract around these concepts:

- **Catalogs** describe capabilities that an app can use.
- **Runs** execute work against a model, agent, tool, or workflow.
- **Sessions** optionally retain conversation history and app-authored preferences.
- **Context** supplies resources, prompts, skills, workspaces, and attachments.
- **Interactions** handle approvals, user input, authentication, and recovery.
- **Host services** handle file pickers, downloads, external links, and embedded views.
- **Management** remains a separate contract and dependency graph.

The key change is that an app submits intent and reads normalized results. It does not assemble backend identities, reconstruct execution state, or interpret provider output formats.

A chat app can use sessions and transcripts. A chess tutor can submit a position as structured input without creating a conversation. A diagrammer can request schema-validated output and save its own document. None of these apps needs to know whether the backend uses the current WorkflowSession engine.

### What the supplied code shows

Paths below are relative to `frontend/app/`.

| Observed issue                                                                                       | Inspected evidence                                                                                                                                                                             | Proposed change                                                                                                                   |
| ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| The root exposes several names for the same combined session service.                                | `appsdk/appapi.ts`, `AppAPI` constructor                                                                                                                                                       | Independent domain ports. An implementation can share internals without exposing that arrangement.                                |
| The base-session interface already depends on workflow and UI contracts.                             | `appsdk/sessions/session_app_interface.ts`, `IBaseSessionAppAPI`                                                                                                                               | Public session, run, and observation contracts with no BaseSession/WorkflowSession distinction.                                   |
| Consumer DTOs expose storage, provider, and UI details.                                              | `appsdk/uispec/ui_model.ts`, `appsdk/tools/tool.ts`, `appsdk/skills/skill.ts`, `appsdk/workspaces/workspace.ts`                                                                                | Consumer-owned descriptors, opaque references, and semantic capabilities.                                                         |
| Chat currently calls management APIs for ordinary reads and hydration.                               | `chats/composer/editor/restore_session_context.ts`, `chats/composer/tools/use_composer_tool_config.ts`, `chats/composer/skills/use_agent_skill_context.ts`                                     | App catalogs support lookup and selection restoration directly.                                                                   |
| Chat also performs management operations and uses management-page APIs for refresh.                  | `chats/composer/skills/skills_bottom_bar_chip.tsx`, `chats/composer/skills/use_composer_skills.ts`, `chats/composer/tools/use_tool.tsx`, `chats/composer/workspaces/use_composer_workspace.ts` | Catalog refresh stays in the app contract. Creation, registration, installation, and configuration move to trusted management UI. |
| Chat reconstructs normalized messages, tool activity, workflow ownership, and command preconditions. | `chats/workflowsession/conversation_projection.ts`, `workflow_commands.ts`, `chats/conversation/workflow_review_utils.ts`                                                                      | Backend-independent read models and opaque action tokens.                                                                         |
| Some consumer operations bypass the App SDK.                                                         | `chats/mcpapps/mcp_app_view.tsx`, `chats/composer/mcp/use_composer_mcp.ts`, `chats/messages/message_citations_bar.tsx`, `message_media_content.tsx`                                            | App-facing host interfaces for links, files, and embedded views.                                                                  |
| Retry-related names do not describe the current behavior.                                            | `chats/workflowsession/command_dispatch.ts`, particularly `findWorkflowSessionCommandRetry`                                                                                                    | An explicit command-outcome and recovery contract. No assumed frontend retry cache.                                               |

These are observations from the supplied declarations and Chat code. The backend implementations were not supplied, so the guarantees below are proposed requirements, not claims about current backend behavior.

## Package arrangement

- `app-sdk/contracts/core`
- `app-sdk/contracts/catalogs`
- `app-sdk/contracts/models`
- `app-sdk/contracts/agents`
- `app-sdk/contracts/tools`
- `app-sdk/contracts/skills`
- `app-sdk/contracts/context`
- `app-sdk/contracts/workspaces`
- `app-sdk/contracts/integrations`
- `app-sdk/contracts/attachments`
- `app-sdk/contracts/sessions`
- `app-sdk/contracts/transcripts`
- `app-sdk/contracts/runs`
- `app-sdk/contracts/interactions`
- `app-sdk/contracts/workflows`
- `app-sdk/contracts/embedded-apps`
- `app-sdk/contracts/documents`
- `app-sdk/contracts/host`
- `app-sdk/adapters/flexigpt`
- `app-sdk-ui`, optional shared controls and renderers
- `management-sdk`, separate management contracts and adapters
- `management-ui`, management routes and page projections

Consumer contracts must not import management contracts, generated transport models, provider SDK models, React, or Chat types. Only the optional browser host contract below uses DOM types.

The following is the complete proposed declaration set. Service APIs are interfaces. Supporting unions are included to make request and result shapes precise. The blocks can form one declaration module; the section names identify their ownership when split into files.

## Proposed interfaces

### Application composition

```ts
// app-sdk/contracts/app.ts

/**
 * One SDK instance is bound to an application and authenticated caller.
 *
 * Apps cannot change that binding by supplying another application ID.
 * Backend authorization still applies to every request and reference.
 *
 * Optional domains are negotiated when the SDK instance is created.
 * Their presence means that the contract is supported, not that every
 * resource in that domain is currently usable.
 */
export interface IAppSDK {
  readonly info: AppSDKInfo;

  readonly commands: ICommandAPI;
  readonly models: IModelAPI;
  readonly runs: IRunAPI;
  readonly transcripts: ITranscriptAPI;
  readonly interactions: IInteractionAPI;
  readonly assets: IAssetAPI;

  readonly sessions?: ISessionAPI;
  readonly agents?: IAgentAPI;
  readonly tools?: IToolAPI;
  readonly skills?: ISkillAPI;
  readonly context?: IContextAPI;
  readonly workspaces?: IWorkspaceAPI;
  readonly integrations?: IIntegrationAPI;
  readonly attachments?: IAttachmentAPI;
  readonly workflows?: IWorkflowAPI;
  readonly embeddedApps?: IEmbeddedAppAPI;

  /**
   * Optional storage for application-owned business data.
   * This is not the capability registry or management artifact store.
   */
  readonly documents?: IAppDocumentAPI;
}

export interface AppSDKInfo {
  readonly contract: {
    readonly major: 1;
    readonly minor: number;
  };

  readonly applicationId: string;

  /**
   * References are stable within this namespace across reconnects.
   * They are not assumed to identify the same object on another backend.
   */
  readonly referenceNamespace: string;

  readonly supportedRunKinds: readonly (
    | "model"
    | "agent"
    | "tool"
    | "workflow"
  )[];

  readonly features: {
    readonly atomicManualBatches: boolean;
    readonly transcriptReplacement: boolean;
    readonly privateTranscripts: boolean;
    readonly semanticSessionExport: boolean;
  };

  readonly schemaDialects: readonly string[];
  readonly extensions: readonly ExtensionDescriptor[];
}

/**
 * An app receives this object, or a narrower dependency interface composed
 * from these ports. There are no mutable global SDK exports.
 */
export interface AppServices {
  readonly sdk: IAppSDK;
  readonly host: IAppHost;
}

/**
 * Owned by the application shell, not by a page or component.
 *
 * Disposal releases observations, temporary source grants, connection
 * leases, and embedded views owned by this SDK instance.
 *
 * It does not cancel admitted runs or change shared configuration.
 */
export interface IAppServicesLifetime {
  readonly services: AppServices;
  dispose(): Promise<void>;
}
```

### Core values, errors, commands, and observations

```ts
// app-sdk/contracts/core.ts

export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonObject
  | readonly JsonValue[];

export interface JsonObject {
  readonly [key: string]: JsonValue;
}

/**
 * JSON numbers must be finite.
 * Undefined means omission and is not a JSON value.
 *
 * Adapters normalize transport JSON exactly once. They must not guess that
 * a string or a numeric array contains encoded JSON.
 */
export interface JsonSchema {
  readonly dialect: string;
  readonly document: boolean | JsonObject;
}

/**
 * An opaque identity, not a storage address or an authorization grant.
 * Apps may compare kind and id. Apps must not parse id.
 */
export interface Ref<K extends string> {
  readonly kind: K;
  readonly id: string;
}

export interface Selection<K extends string> {
  readonly ref: Ref<K>;

  /**
   * A guard against silently using a changed effective definition.
   * Omission requests the currently effective version at admission.
   *
   * This is not a request to execute an archived implementation.
   */
  readonly expectedVersion?: string;
}

export interface PinnedSelection<K extends string> extends Selection<K> {
  readonly expectedVersion: string;
}

export interface CapturedSelection<K extends string> {
  readonly ref: Ref<K>;
  readonly version: string;

  /**
   * Captured display metadata remains readable if the catalog item later
   * changes or disappears.
   */
  readonly displayName: string;
  readonly description?: string;
}

export interface Versioned<T> {
  readonly version: string;
  readonly value: T;
}

export interface ReadBarrier {
  readonly token: string;
}

export interface RequestOptions {
  /**
   * Cancels the caller's request or wait.
   * It does not cancel work that has already been admitted.
   */
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
}

export interface ReadOptions extends RequestOptions {
  /**
   * Fresh means revalidate the app-facing read model.
   * It does not register sources, enable resources, or change settings.
   */
  readonly freshness?: "cached" | "fresh";

  /**
   * The response must include the effects covered by this barrier.
   * An implementation must wait or report an error, not return older data.
   */
  readonly after?: ReadBarrier;
}

export interface ObserveOptions {
  readonly signal?: AbortSignal;
}

export interface Observation<T> {
  readonly value: T;
  readonly cursor: string;
  readonly observedAt: string;

  /**
   * True after an initial read or a reconnect that required resynchronization.
   */
  readonly resynchronized: boolean;
}

export interface Observer<T> {
  next(observation: Observation<T>): void;

  /**
   * An observation error does not mean the resource was deleted.
   * The last readable value remains valid as historical information.
   */
  error(problem: SDKProblem): void;
}

export interface Subscription {
  /**
   * Idempotent. No further callbacks occur after this returns.
   * Unsubscription never executes, continues, or cancels backend work.
   */
  unsubscribe(): void;
}

export interface PageRequest {
  readonly cursor?: string;
  readonly limit?: number;
}

export interface Page<T> {
  readonly items: readonly T[];
  readonly nextCursor?: string;

  /**
   * Cursors are bound to the query, caller scope, and this collection view.
   * An expired cursor produces cursor-expired, not a silently mixed page.
   */
  readonly viewVersion: string;
}

export interface GetRequest<K extends string> {
  readonly ref: Ref<K>;
}

export interface DiagnosticSubject {
  /** RFC 6901 pointer into the public request, not a backend source path. */
  readonly inputPath?: string;
  readonly resource?: Ref<string>;
  readonly slotId?: string;
}

export interface Diagnostic {
  readonly severity: "info" | "warning" | "error";
  readonly code: string;
  readonly message: string;
  readonly subject?: DiagnosticSubject;
}

export interface SetupHint {
  readonly topic:
    | "models"
    | "agents"
    | "tools"
    | "skills"
    | "workspaces"
    | "integrations";

  readonly subject?: Ref<string>;
  readonly message: string;
}

export interface SDKProblem {
  readonly code:
    | "invalid-input"
    | "not-found"
    | "forbidden"
    | "unsupported"
    | "unavailable"
    | "conflict"
    | "selection-changed"
    | "authentication-required"
    | "configuration-required"
    | "limit-exceeded"
    | "cursor-expired"
    | "command-expired"
    | "cancelled"
    | "timeout"
    | "transport"
    | "internal";

  readonly message: string;
  readonly detailCode?: string;
  readonly diagnostics?: readonly Diagnostic[];
  readonly setup?: SetupHint;
  readonly traceId?: string;

  /**
   * A retry instruction is not permission to repeat an external effect.
   * same-command requires the original command ID and unchanged request.
   */
  readonly retry: "never" | "read-again" | "same-command";
}

/**
 * Read methods reject with this normalized SDK exception.
 * Generated transport exceptions do not cross the app boundary.
 */
export interface SDKFailure extends Error {
  readonly name: "SDKFailure";
  readonly problem: SDKProblem;
}

export interface CommandOptions extends RequestOptions {
  readonly commandId: string;
}

export interface CommandCommitted<T> {
  readonly kind: "committed";
  readonly value: T;
  readonly barrier: ReadBarrier;
  readonly duplicate: boolean;
}

export interface CommandPending {
  /**
   * The command identity is durably recorded, but admission has not
   * reached a final outcome.
   */
  readonly kind: "pending";
  readonly retryAfterMs?: number;
}

export interface CommandRejected {
  /** No requested domain change was committed. */
  readonly kind: "rejected";
  readonly problem: SDKProblem;
}

export interface CommandIndeterminate {
  /**
   * Delivery or acknowledgement was lost.
   * This is not evidence that admission failed.
   */
  readonly kind: "indeterminate";
  readonly problem: SDKProblem;
}

export interface CommandResult<T> {
  readonly commandId: string;
  readonly outcome:
    | CommandCommitted<T>
    | CommandPending
    | CommandRejected
    | CommandIndeterminate;
}

export interface CommandEffects {
  readonly created: readonly Ref<string>[];
  readonly updated: readonly Ref<string>[];
  readonly removed: readonly Ref<string>[];
}

export interface CommandRecord {
  readonly commandId: string;
  readonly operation: string;
  readonly recordedAt: string;
  readonly state: "pending" | "committed" | "rejected";
  readonly effects: CommandEffects;
  readonly problem?: SDKProblem;
  readonly barrier?: ReadBarrier;
}

export interface CommandNotFound {
  readonly state: "not-found";
  readonly commandId: string;
}

export interface CommandExpired {
  readonly state: "expired";
  readonly commandId: string;
}

export interface CommandQuery extends PageRequest {
  readonly states?: readonly CommandRecord["state"][];
  readonly recordedAfter?: string;
}

export interface ICommandAPI {
  /**
   * Creates a client-side identity before dispatch.
   * The caller retains the ID and request if it needs to retry.
   */
  newId(): string;

  inspect(
    request: { readonly commandId: string },
    options?: ReadOptions,
  ): Promise<CommandRecord | CommandNotFound | CommandExpired>;

  list(
    request?: CommandQuery,
    options?: ReadOptions,
  ): Promise<Page<CommandRecord>>;
}

/**
 * Command rules for all domains:
 *
 * - Same scope, ID, and request returns the original admission outcome.
 * - Same ID with a different request is rejected.
 * - Duplicate lookup occurs before checking stale action/version guards.
 * - Expired IDs are not admitted again as new work.
 * - A committed run-start command is not a completed run.
 * - An uncertain tool effect is distinct from indeterminate command delivery.
 *
 * Ordinary SDK observations deliver complete normalized snapshots.
 * They provide an initial snapshot, suppress stale responses, and recover
 * gaps before delivering another current snapshot. Callbacks are not invoked
 * synchronously before observe returns.
 *
 * All timestamps are RFC 3339 UTC strings. Durations use milliseconds.
 */
export interface ExtensionDescriptor {
  readonly id: string;
  readonly version: string;
  readonly displayName: string;
  readonly inputSchema?: JsonSchema;
  readonly outputSchema?: JsonSchema;
}

export interface ExtensionValue {
  readonly id: string;
  readonly version: string;
  readonly value: JsonValue;
}
```

### Shared catalog contract

```ts
// app-sdk/contracts/catalogs.ts

export type CatalogKind =
  | "model"
  | "agent"
  | "tool"
  | "skill"
  | "workspace"
  | "integration"
  | "resource"
  | "resource-template"
  | "prompt"
  | "workflow";

export interface Available {
  readonly kind: "available";
}

export interface Unavailable {
  readonly kind: "unavailable";
  readonly code: string;
  readonly message: string;
  readonly setup?: SetupHint;
}

export interface CatalogGroup {
  readonly id: string;
  readonly displayName: string;
}

export interface CatalogItem<K extends CatalogKind> {
  /** Ready to retain and pass to invocation APIs. */
  readonly selection: PinnedSelection<K>;
  readonly displayName: string;
  readonly description?: string;
  readonly tags: readonly string[];
  readonly group?: CatalogGroup;
  readonly availability: Available | Unavailable;
}

export interface CatalogQuery extends PageRequest {
  readonly search?: string;
  readonly tags?: readonly string[];
  readonly availability?: "available" | "all";
}

export interface CatalogVersion {
  readonly version: string;
}

export interface ResolvedCatalogItem<T> {
  readonly kind: "resolved";
  readonly item: T;
}

export interface ChangedCatalogItem<T> {
  readonly kind: "changed";
  readonly current: T;
  readonly diagnostic: Diagnostic;
}

export interface UnresolvedCatalogItem {
  readonly kind: "unavailable";
  readonly problem: SDKProblem;
}

export interface SelectionResolution<K extends CatalogKind, T> {
  readonly requested: Selection<K>;
  readonly result:
    | ResolvedCatalogItem<T>
    | ChangedCatalogItem<T>
    | UnresolvedCatalogItem;
}

export interface ResolveSelectionsRequest<K extends CatalogKind> {
  readonly selections: readonly Selection<K>[];
}

/**
 * Lists app-visible capabilities, not administrative records.
 *
 * A successful empty list is valid. It is distinct from a failed catalog read.
 * Refreshing metadata never rewrites a retained selection or its version guard.
 */
export interface IReadCatalog<
  K extends CatalogKind,
  TSummary extends CatalogItem<K>,
  TDetail extends TSummary = TSummary,
  TQuery extends CatalogQuery = CatalogQuery,
> {
  list(request?: TQuery, options?: ReadOptions): Promise<Page<TSummary>>;

  get(request: GetRequest<K>, options?: ReadOptions): Promise<TDetail>;

  /**
   * Returns one result per requested selection, in request order.
   * Missing or changed selections are retained, not silently discarded.
   */
  resolve(
    request: ResolveSelectionsRequest<K>,
    options?: ReadOptions,
  ): Promise<readonly SelectionResolution<K, TDetail>[]>;

  observeChanges(
    observer: Observer<CatalogVersion>,
    options?: ObserveOptions,
  ): Subscription;
}
```

### Normalized content, resources, and prompts

```ts
// app-sdk/contracts/context.ts

export interface TextRange {
  /** Zero-based, end-exclusive UTF-16 offsets in the owning text part. */
  readonly start: number;
  readonly end: number;
}

export interface Citation {
  readonly title?: string;
  readonly source:
    | { readonly kind: "url"; readonly url: string }
    | { readonly kind: "resource"; readonly resource: Ref<"resource"> };

  readonly range?: TextRange;
  readonly quotedText?: string;
}

export interface TextPart {
  readonly kind: "text";
  readonly id: string;
  readonly text: string;
  readonly format: "plain" | "markdown";
  readonly citations: readonly Citation[];
}

export interface MediaPart {
  readonly kind: "media";
  readonly id: string;
  readonly media: "image" | "file" | "audio" | "video";
  readonly asset: Ref<"asset">;
  readonly displayName: string;
  readonly mediaType: string;
  readonly description?: string;
}

export interface JsonPart {
  readonly kind: "json";
  readonly id: string;
  readonly value: JsonValue;
  readonly schema?: JsonSchema;
}

export interface LinkPart {
  readonly kind: "link";
  readonly id: string;
  readonly url: string;
  readonly title?: string;
  readonly description?: string;
}

export interface RefusalPart {
  readonly kind: "refusal";
  readonly id: string;
  readonly message: string;
}

export interface ReasoningPart {
  readonly kind: "reasoning";
  readonly id: string;
  readonly form: "summary" | "provider-visible";
  readonly text: string;

  /**
   * Only provider-supplied, user-visible content is exposed.
   * Provider continuation tokens, signatures, and hidden reasoning state
   * remain inside the implementation.
   */
}

export interface EmbeddedAppPart {
  readonly kind: "embedded-app";
  readonly id: string;
  readonly app: Ref<"embedded-app">;
  readonly displayName: string;
  readonly fallbackText?: string;
}

export interface ExtensionPart {
  readonly kind: "extension";
  readonly id: string;
  readonly extension: ExtensionValue;
  readonly fallbackText: string;
}

export type ContentPart =
  | TextPart
  | MediaPart
  | JsonPart
  | LinkPart
  | RefusalPart
  | ReasoningPart
  | EmbeddedAppPart
  | ExtensionPart;

export interface Content {
  readonly parts: readonly ContentPart[];
}

/**
 * App-supplied message content. System/developer instruction authority is
 * represented by invocation configuration, not by arbitrary role strings.
 */
export interface InputMessage {
  readonly role: "user" | "assistant";
  readonly content: Content;
}

export interface SourceDocument {
  readonly mediaType: string;
  readonly suggestedFileName: string;
  readonly text: string;
  readonly version: string;
}

/**
 * A resource may be backed by a text artifact, repository file, remote
 * integration, document index, or another backend implementation.
 */
export interface ResourceSummary extends CatalogItem<"resource"> {
  readonly mediaType?: string;
  readonly sizeBytes?: number;
  readonly integration?: Ref<"integration">;
  readonly defaultPlacement: "instructions" | "reference";
}

export interface ResourceDetails extends ResourceSummary {
  readonly readable: boolean;
  readonly descriptionOfContent?: string;
}

export interface ResourceQuery extends CatalogQuery {
  readonly integration?: Ref<"integration">;
  readonly workspace?: Ref<"workspace">;
  readonly mediaTypes?: readonly string[];
}

export interface ResourceRead {
  readonly source: CapturedSelection<"resource">;
  readonly content: Content;
  readonly diagnostics: readonly Diagnostic[];
  readonly truncated: boolean;
}

export interface IResourceAPI extends IReadCatalog<
  "resource",
  ResourceSummary,
  ResourceDetails,
  ResourceQuery
> {
  read(
    request: {
      readonly resource: Selection<"resource">;
      readonly maxBytes?: number;
    },
    options?: ReadOptions,
  ): Promise<ResourceRead>;
}

export interface PromptSummary extends CatalogItem<"prompt"> {
  readonly argumentsSchema: JsonSchema;
  readonly integration?: Ref<"integration">;
  readonly originSkill?: Ref<"skill">;
}

export interface PromptDetails extends PromptSummary {
  readonly supportsCompletion: boolean;
  readonly hasResourceSuggestions: boolean;
}

export interface PromptQuery extends CatalogQuery {
  readonly integration?: Ref<"integration">;
  readonly originSkill?: Ref<"skill">;
}

export interface PromptRenderRequest {
  readonly prompt: Selection<"prompt">;
  readonly arguments?: JsonObject;
  readonly session?: Ref<"session">;
}

export interface RenderedPrompt {
  readonly source: CapturedSelection<"prompt">;
  readonly messages: readonly InputMessage[];
  readonly instructions: readonly {
    readonly displayName: string;
    readonly text: string;
  }[];

  readonly suggestedResources: readonly ResourceSummary[];
  readonly diagnostics: readonly Diagnostic[];

  /**
   * Rendering has no execution or Skill-session side effect.
   * Inserting rendered text does not activate the originating Skill.
   * Suppressing a separately inherited Skill requires explicit invocation
   * intent, rather than a hidden effect of this read.
   */
  readonly originSkill?: CapturedSelection<"skill">;
}

export interface ArgumentCompletionRequest<
  K extends "prompt" | "resource-template",
> {
  readonly target: Selection<K>;
  readonly argument: string;
  readonly prefix: string;
  readonly arguments?: JsonObject;
}

export interface ArgumentCompletions {
  readonly values: readonly string[];
  readonly total?: number;
  readonly hasMore: boolean;
}

export interface IPromptAPI extends IReadCatalog<
  "prompt",
  PromptSummary,
  PromptDetails,
  PromptQuery
> {
  render(
    request: PromptRenderRequest,
    options?: ReadOptions,
  ): Promise<RenderedPrompt>;

  complete(
    request: ArgumentCompletionRequest<"prompt">,
    options?: ReadOptions,
  ): Promise<ArgumentCompletions>;

  readSource(
    request: { readonly prompt: Selection<"prompt"> },
    options?: ReadOptions,
  ): Promise<SourceDocument>;
}

export interface ResourceTemplateSummary extends CatalogItem<"resource-template"> {
  readonly argumentsSchema: JsonSchema;
  readonly integration?: Ref<"integration">;
  readonly mediaType?: string;
  readonly supportsCompletion: boolean;
}

export interface ResourceTemplateQuery extends CatalogQuery {
  readonly integration?: Ref<"integration">;
}

export interface IResourceTemplateAPI extends IReadCatalog<
  "resource-template",
  ResourceTemplateSummary,
  ResourceTemplateSummary,
  ResourceTemplateQuery
> {
  /**
   * The implementation expands and validates the template.
   * Apps do not construct provider URIs or runtime server identities.
   */
  expand(
    request: {
      readonly template: Selection<"resource-template">;
      readonly arguments: JsonObject;
    },
    options?: ReadOptions,
  ): Promise<ResourceSummary>;

  complete(
    request: ArgumentCompletionRequest<"resource-template">,
    options?: ReadOptions,
  ): Promise<ArgumentCompletions>;
}

export interface IContextAPI {
  readonly resources: IResourceAPI;
  readonly prompts: IPromptAPI;
  readonly resourceTemplates: IResourceTemplateAPI;
}
```

### Models

```ts
// app-sdk/contracts/models.ts

export type Modality = "text" | "image" | "file" | "audio" | "video";

export interface AutomaticReasoning {
  readonly mode: "automatic";
  readonly summary?: "automatic" | "none" | "concise" | "detailed";
}

export interface DisabledReasoning {
  readonly mode: "disabled";
}

export interface EffortReasoning {
  readonly mode: "effort";
  readonly effort:
    | "minimal"
    | "low"
    | "medium"
    | "high"
    | "extra-high"
    | "maximum";

  readonly summary?: "automatic" | "none" | "concise" | "detailed";
}

export interface BudgetReasoning {
  readonly mode: "token-budget";
  readonly tokens: number;
  readonly summary?: "automatic" | "none" | "concise" | "detailed";
}

export type ReasoningSettings =
  | AutomaticReasoning
  | DisabledReasoning
  | EffortReasoning
  | BudgetReasoning;

export interface TextOutputFormat {
  readonly kind: "text";
}

export interface JsonOutputFormat {
  readonly kind: "json";
}

export interface SchemaOutputFormat {
  readonly kind: "json-schema";
  readonly name: string;
  readonly description?: string;
  readonly schema: JsonSchema;

  /**
   * validate requires schema validation before successful completion.
   * Refusals and invalid output are reported explicitly.
   */
  readonly enforcement: "validate" | "best-effort";
}

export type OutputFormat =
  | TextOutputFormat
  | JsonOutputFormat
  | SchemaOutputFormat;

export interface CacheSettings {
  readonly mode: "disabled" | "allowed";
  readonly maxRetentionMs?: number;
  readonly key?: string;
}

export interface ModelSettings {
  readonly temperature?: number;
  readonly maxInputTokens?: number;
  readonly maxOutputTokens?: number;
  readonly timeoutMs?: number;
  readonly stopSequences?: readonly string[];
  readonly reasoning?: ReasoningSettings;
  readonly outputFormat?: OutputFormat;
  readonly verbosity?: "low" | "medium" | "high" | "extra-high" | "maximum";
  readonly cache?: CacheSettings;
  readonly outputDelivery?: "incremental" | "complete";
  readonly extensions?: readonly ExtensionValue[];
}

export interface ModelCapabilities {
  readonly inputModalities: readonly Modality[];
  readonly outputModalities: readonly Modality[];
  readonly modelToolCalls: boolean;
  readonly parallelToolCalls: boolean;
  readonly incrementalOutput: boolean;
  readonly outputFormats: readonly OutputFormat["kind"][];

  /**
   * Describes supported ModelSettings values and combinations.
   * It owns ranges, supported reasoning levels, cache restrictions, and
   * conditional rules such as temperature with reasoning.
   *
   * Apps must not infer support from a provider or adapter name.
   */
  readonly settingsSchema: JsonSchema;
  readonly extensions: readonly ExtensionDescriptor[];
}

export interface ModelSummary extends CatalogItem<"model"> {
  readonly inputModalities: readonly Modality[];
  readonly outputModalities: readonly Modality[];
}

export interface ModelDetails extends ModelSummary {
  readonly capabilities: ModelCapabilities;

  /**
   * Display information only. These values must not be diffed against
   * edited controls to reconstruct user intent.
   */
  readonly defaultSettings: ModelSettings;
}

export interface ModelQuery extends CatalogQuery {
  readonly inputModalities?: readonly Modality[];
  readonly outputModalities?: readonly Modality[];
  readonly requiresToolCalls?: boolean;
  readonly requiresSchemaOutput?: boolean;
}

export interface IModelAPI extends IReadCatalog<
  "model",
  ModelSummary,
  ModelDetails,
  ModelQuery
> {
  /**
   * Informational application default.
   * Invocation omission is resolved by runs, including target defaults.
   * A consumer does not inject this selection to simulate inheritance.
   */
  getDefault(options?: ReadOptions): Promise<PinnedSelection<"model"> | null>;
}
```

### Agents, tools, and skills

```ts
// app-sdk/contracts/agents.ts

export interface DeclaredContribution {
  readonly id: string;
  readonly category:
    | "model"
    | "instructions"
    | "context"
    | "tool"
    | "skill"
    | "integration";

  readonly displayName: string;
  readonly description?: string;
  readonly required: boolean;
  readonly selection?: Selection<CatalogKind>;
  readonly availability: Available | Unavailable;
  readonly skillUse?: "available" | "active" | "instructions";
}

export interface AgentSummary extends CatalogItem<"agent"> {
  readonly inputSchema?: JsonSchema;
  readonly outputSchema?: JsonSchema;
}

export interface AgentDetails extends AgentSummary {
  readonly contributions: readonly DeclaredContribution[];
  readonly diagnostics: readonly Diagnostic[];
}

export interface IAgentAPI extends IReadCatalog<
  "agent",
  AgentSummary,
  AgentDetails
> {
  getDefault(options?: ReadOptions): Promise<PinnedSelection<"agent"> | null>;
}

// app-sdk/contracts/tools.ts

export interface ToolSummary extends CatalogItem<"tool"> {
  readonly categories: readonly string[];
  readonly integration?: Ref<"integration">;

  /**
   * Execution semantics, not implementation language or provider SDK type.
   */
  readonly execution: "runtime" | "model-provider";
  readonly supportsStandaloneInvocation: boolean;
  readonly supportsModelExposure: boolean;
}

export interface ToolDetails extends ToolSummary {
  /** Arguments of an actual Tool invocation. */
  readonly argumentsSchema: JsonSchema;

  /** User-authored options retained with a Tool selection. */
  readonly optionsSchema?: JsonSchema;

  readonly outputSchema?: JsonSchema;
  readonly schedulingModes: readonly ("manual" | "automatic")[];
  readonly risk: "unknown" | "read" | "write" | "destructive" | "open-world";

  /**
   * A display fact. Setting automatic scheduling never grants permission.
   */
  readonly approval: "policy-controlled" | "required";
}

export interface ToolQuery extends CatalogQuery {
  readonly integration?: Ref<"integration">;
  readonly categories?: readonly string[];
  readonly use?: "standalone" | "model";

  /** Compatibility filtering is performed by the implementation. */
  readonly model?: Selection<"model">;
}

export interface IToolAPI extends IReadCatalog<
  "tool",
  ToolSummary,
  ToolDetails,
  ToolQuery
> {
  /**
   * Direct execution uses runs.start with a ToolTarget.
   * It has the same progress, result, approval, cancellation, and recovery
   * contract as other work. There is no separate direct-tool protocol.
   */
}

// app-sdk/contracts/skills.ts

export interface SkillSummary extends CatalogItem<"skill"> {
  readonly supportedUses: readonly ("available" | "active" | "instructions")[];
  readonly argumentsSchema?: JsonSchema;
  readonly hasResources: boolean;

  /**
   * A user-message template is a prompt, not a runtime Skill activation.
   */
  readonly messageTemplate?: Selection<"prompt">;
  readonly instructionTemplate?: Selection<"prompt">;
}

export interface SkillDetails extends SkillSummary {
  readonly canActivateWithoutArguments: boolean;
  readonly diagnostics: readonly Diagnostic[];
}

export interface SkillQuery extends CatalogQuery {
  readonly use?: "available" | "active" | "instructions" | "message-template";
}

export interface ISkillAPI extends IReadCatalog<
  "skill",
  SkillSummary,
  SkillDetails,
  SkillQuery
> {
  listResources(
    request: {
      readonly skill: Selection<"skill">;
      readonly page?: PageRequest;
    },
    options?: ReadOptions,
  ): Promise<Page<ResourceSummary>>;

  readSource(
    request: { readonly skill: Selection<"skill"> },
    options?: ReadOptions,
  ): Promise<SourceDocument>;
}
```

### Invocation intent and resolution

```ts
// app-sdk/contracts/runs/configuration.ts

export interface SetPreference<T> {
  readonly mode: "set";
  readonly value: T;
}

export interface ClearPreference {
  readonly mode: "clear";
}

/**
 * An omitted preference inherits.
 *
 * clear suppresses an inherited application setting. It does not bypass
 * mandatory policy or imply that a provider has no intrinsic default.
 * Explicit disabling, where supported, uses the setting's disabled value.
 */
export type Preference<T> = SetPreference<T> | ClearPreference;

export interface ResourceUse<K extends CatalogKind> {
  readonly selection: Selection<K>;
}

/**
 * Identity is the resource reference, not a source path or plugin membership.
 *
 * include replaces a matching inherited use or appends a new use.
 * exclude removes matching inherited uses.
 * include and exclude must be disjoint.
 * New inclusions preserve request order.
 */
export interface ResourceCollectionPreference<
  K extends CatalogKind,
  T extends ResourceUse<K>,
> {
  readonly base: "inherit" | "empty";
  readonly include: readonly T[];
  readonly exclude: readonly Ref<K>[];
}

export interface InlineInstruction {
  readonly kind: "text";
  readonly id: string;
  readonly displayName?: string;
  readonly text: string;
}

export interface ResourceInstruction {
  readonly kind: "resource";
  readonly id: string;
  readonly resource: Selection<"resource">;
}

export interface PromptInstruction {
  readonly kind: "prompt";
  readonly id: string;
  readonly prompt: Selection<"prompt">;
  readonly arguments?: JsonObject;
}

export type InstructionUse =
  | InlineInstruction
  | ResourceInstruction
  | PromptInstruction;

export interface InstructionPreferences {
  readonly base: "inherit" | "empty";
  readonly include: readonly InstructionUse[];

  /**
   * Public instruction IDs returned in resolution reports, or IDs authored
   * by the app. These are not backend artifact keys.
   */
  readonly exclude: readonly string[];
}

export interface ContextUse extends ResourceUse<"resource"> {
  readonly placement: "instructions" | "reference";
}

export interface ToolUse extends ResourceUse<"tool"> {
  readonly options?: JsonValue;
  readonly scheduling?: "manual" | "automatic";

  /**
   * An app may request stricter approval. It cannot grant a global allow
   * policy by setting a selection property.
   */
  readonly approval?: "follow-policy" | "require-approval";
}

export interface SkillUse extends ResourceUse<"skill"> {
  readonly use: "available" | "active" | "instructions";
  readonly arguments?: JsonObject;
}

export interface NoIntegrationTools {
  readonly mode: "none";
}

export interface AllIntegrationTools {
  readonly mode: "all-eligible";

  /**
   * Optional guard on the discovery set.
   * Without it, admission captures the then-current eligible Tool set.
   * Permission checks still apply separately to every Tool.
   */
  readonly expectedCatalogVersion?: string;
}

export interface SelectedIntegrationTools {
  readonly mode: "selected";
  readonly tools: readonly ToolUse[];
}

export interface IntegrationUse extends ResourceUse<"integration"> {
  readonly includeInstructions?: boolean;
  readonly tools:
    | NoIntegrationTools
    | AllIntegrationTools
    | SelectedIntegrationTools;
}

export interface WorkspaceUse extends ResourceUse<"workspace"> {
  readonly context?: ResourceCollectionPreference<"resource", ContextUse>;
  readonly skills?: ResourceCollectionPreference<"skill", SkillUse>;
  readonly integrations?: ResourceCollectionPreference<
    "integration",
    IntegrationUse
  >;
}

export interface ModelPreferences {
  readonly temperature?: Preference<number>;
  readonly maxInputTokens?: Preference<number>;
  readonly maxOutputTokens?: Preference<number>;
  readonly timeoutMs?: Preference<number>;
  readonly stopSequences?: Preference<readonly string[]>;
  readonly reasoning?: Preference<ReasoningSettings>;
  readonly outputFormat?: Preference<OutputFormat>;
  readonly verbosity?: Preference<NonNullable<ModelSettings["verbosity"]>>;
  readonly cache?: Preference<CacheSettings>;
  readonly outputDelivery?: Preference<"incremental" | "complete">;
  readonly extensions?: readonly ExtensionValue[];
}

export interface AllHistory {
  readonly mode: "all";
}

export interface NoHistory {
  readonly mode: "none";
}

export interface RecentHistory {
  readonly mode: "recent-user-turns";
  readonly count: number;
}

export type HistoryPreference = AllHistory | NoHistory | RecentHistory;

/**
 * One authored configuration shape is used for:
 * - Session defaults.
 * - One Run.
 * - A Workflow slot.
 * - The next continuation.
 *
 * The implementation resolves the target baseline, then applies Session,
 * Run, and slot preferences in that order. Policy remains a constraint.
 *
 * Fixed target choices reject incompatible overrides. They do not silently
 * ignore them. Resolution reports identify each effective source.
 *
 * This object is intent, not a materialized runtime configuration.
 */
export interface InvocationPreferences {
  readonly model?: Preference<Selection<"model">>;
  readonly modelSettings?: ModelPreferences;
  readonly workspace?: Preference<WorkspaceUse>;
  readonly history?: Preference<HistoryPreference>;

  readonly instructions?: InstructionPreferences;
  readonly context?: ResourceCollectionPreference<"resource", ContextUse>;
  readonly tools?: ResourceCollectionPreference<"tool", ToolUse>;
  readonly skills?: ResourceCollectionPreference<"skill", SkillUse>;
  readonly integrations?: ResourceCollectionPreference<
    "integration",
    IntegrationUse
  >;
}

export interface ContributionSource {
  readonly layer:
    | "application"
    | "target"
    | "model"
    | "agent"
    | "workspace"
    | "session"
    | "run"
    | "slot";

  readonly resource?: CapturedSelection<CatalogKind>;
  readonly slotId?: string;
}

export interface ResolvedContribution {
  readonly id: string;
  readonly category: DeclaredContribution["category"] | "attachment";
  readonly displayName: string;
  readonly description?: string;
  readonly source: ContributionSource;

  readonly requested?: Selection<CatalogKind>;
  readonly used?: CapturedSelection<CatalogKind>;

  readonly state:
    | "included"
    | "excluded"
    | "unavailable"
    | "blocked"
    | "changed"
    | "truncated";

  readonly reason?: string;

  readonly detail?:
    | {
        readonly kind: "skill";
        readonly enabled: boolean;
        readonly active: boolean;
        readonly sessionAvailable: boolean;
      }
    | {
        readonly kind: "context";
        readonly originalBytes?: number;
        readonly includedBytes?: number;
        readonly displayLocations?: readonly string[];
      }
    | {
        readonly kind: "integration";
        readonly instructionsIncluded: boolean;
        readonly tools: readonly CapturedSelection<"tool">[];
        readonly resources: readonly CapturedSelection<"resource">[];
        readonly prompts: readonly CapturedSelection<"prompt">[];
      };
}

export interface ConfigurationReport {
  readonly ready: boolean;
  readonly model?: CapturedSelection<"model">;
  readonly modelSettings?: ModelSettings;
  readonly history?: HistoryPreference;
  readonly contributions: readonly ResolvedContribution[];
  readonly diagnostics: readonly Diagnostic[];
}
```

### Workspaces and integrations

```ts
// app-sdk/contracts/workspaces.ts

export interface WorkspaceSummary extends CatalogItem<"workspace"> {
  readonly memberCount: number;
  readonly sourceLabel?: string;
}

export interface WorkspaceDetails extends WorkspaceSummary {
  readonly diagnostics: readonly Diagnostic[];
}

export interface WorkspaceMember {
  readonly id: string;
  readonly contribution: DeclaredContribution;
  readonly selectedByDefault: boolean;

  /** Display only. Never accepted as authority to read a local file. */
  readonly relativeLocation?: string;
}

export interface WorkspacePreview {
  readonly workspace: CapturedSelection<"workspace">;
  readonly configuration: ConfigurationReport;
  readonly instructions: Content;
  readonly references: Content;
}

export interface IWorkspaceAPI extends IReadCatalog<
  "workspace",
  WorkspaceSummary,
  WorkspaceDetails
> {
  getDefault(
    options?: ReadOptions,
  ): Promise<PinnedSelection<"workspace"> | null>;

  listMembers(
    request: {
      readonly workspace: Selection<"workspace">;
      readonly page?: PageRequest;
    },
    options?: ReadOptions,
  ): Promise<Page<WorkspaceMember>>;

  preview(
    request: { readonly use: WorkspaceUse },
    options?: ReadOptions,
  ): Promise<WorkspacePreview>;

  readSource(
    request: { readonly workspace: Selection<"workspace"> },
    options?: ReadOptions,
  ): Promise<SourceDocument>;
}

// app-sdk/contracts/integrations.ts

export interface IntegrationSummary extends CatalogItem<"integration"> {
  /**
   * Descriptive protocol identity, for example mcp.
   * Apps do not select transports, commands, headers, or secret slots.
   */
  readonly protocol: string;
}

export interface IntegrationDetails extends IntegrationSummary {
  readonly capabilities: {
    readonly tools: boolean;
    readonly resources: boolean;
    readonly resourceTemplates: boolean;
    readonly prompts: boolean;
    readonly argumentCompletion: boolean;
    readonly embeddedApps: boolean;
  };

  readonly diagnostics: readonly Diagnostic[];
}

export interface IntegrationQuery extends CatalogQuery {
  readonly protocols?: readonly string[];
}

export interface IntegrationConnection {
  readonly ref: Ref<"connection">;
  readonly integration: Ref<"integration">;
  readonly state:
    | "connecting"
    | "authorization-required"
    | "ready"
    | "failed"
    | "released";

  readonly catalogVersion?: string;
  readonly interaction?: Ref<"interaction">;
  readonly problem?: SDKProblem;
  readonly expiresAt?: string;
}

export interface IIntegrationAPI extends IReadCatalog<
  "integration",
  IntegrationSummary,
  IntegrationDetails,
  IntegrationQuery
> {
  /**
   * Acquires an app-owned connection lease.
   *
   * Releasing this lease does not disconnect other apps or admitted Runs.
   * Runtime execution acquires its own connection requirements.
   */
  connect(
    request: {
      readonly integration: Selection<"integration">;
      readonly interactiveAuthorization: "allow" | "forbid";
    },
    options: CommandOptions,
  ): Promise<CommandResult<IntegrationConnection>>;

  getConnection(
    request: GetRequest<"connection">,
    options?: ReadOptions,
  ): Promise<IntegrationConnection>;

  observeConnection(
    request: GetRequest<"connection">,
    observer: Observer<IntegrationConnection>,
    options?: ObserveOptions,
  ): Subscription;

  releaseConnection(
    request: GetRequest<"connection">,
    options: CommandOptions,
  ): Promise<CommandResult<IntegrationConnection>>;

  /**
   * Refreshes runtime discovery only.
   * It does not edit installation settings or shared approval policy.
   *
   * Discovery is consumed through:
   * tools.list({ integration }),
   * context.resources.list({ integration }),
   * context.prompts.list({ integration }), and
   * context.resourceTemplates.list({ integration }).
   */
  refreshDiscovery(
    request: { readonly integration: Ref<"integration"> },
    options?: RequestOptions,
  ): Promise<CatalogVersion>;
}
```

### Assets and attachments

```ts
// app-sdk/contracts/attachments.ts

export interface Asset {
  readonly ref: Ref<"asset">;
  readonly displayName: string;
  readonly mediaType: string;
  readonly sizeBytes?: number;
  readonly digest?: string;
}

export interface AssetChunk {
  readonly asset: Ref<"asset">;
  readonly offset: number;
  readonly bytes: Uint8Array;
  readonly totalBytes?: number;
  readonly end: boolean;
}

export interface AssetAccess {
  /**
   * A short-lived, host-readable URL. It is not a durable identity.
   * It may use a host-local or browser-local scheme.
   */
  readonly url: string;
  readonly expiresAt?: string;
  readonly mediaType: string;
}

export interface IAssetAPI {
  get(request: GetRequest<"asset">, options?: ReadOptions): Promise<Asset>;

  read(
    request: {
      readonly asset: Ref<"asset">;
      readonly offset?: number;
      readonly length?: number;
    },
    options?: RequestOptions,
  ): Promise<AssetChunk>;

  getAccess(
    request: {
      readonly asset: Ref<"asset">;
      readonly purpose: "display" | "download";
    },
    options?: RequestOptions,
  ): Promise<AssetAccess>;
}

export interface BytesAttachmentSource {
  readonly kind: "bytes";
  readonly displayName: string;
  readonly mediaType: string;
  readonly bytes: Uint8Array;
}

export interface URLAttachmentSource {
  readonly kind: "url";
  readonly url: string;
}

export interface GrantedFileAttachmentSource {
  readonly kind: "granted-file";
  readonly file: Ref<"file-grant">;
}

export interface ResourceAttachmentSource {
  readonly kind: "resource";
  readonly resource: Selection<"resource">;
}

export interface CapturedAttachmentSource {
  readonly kind: "captured";
  readonly attachment: Ref<"attachment">;
}

export type AttachmentSource =
  | BytesAttachmentSource
  | URLAttachmentSource
  | GrantedFileAttachmentSource
  | ResourceAttachmentSource
  | CapturedAttachmentSource;

export interface AttachmentMode {
  readonly id: string;
  readonly displayName: string;
  readonly description: string;
  readonly delivery: "text" | "image" | "file" | "link";
  readonly availability: Available | Unavailable;
}

export interface AttachmentDraft {
  readonly ref: Ref<"attachment-draft">;
  readonly displayName: string;
  readonly mediaType?: string;
  readonly sizeBytes?: number;
  readonly sourceVersion: string;
  readonly modes: readonly AttachmentMode[];
  readonly defaultModeId?: string;
  readonly availability: Available | Unavailable;
  readonly expiresAt: string;
}

export interface AttachmentStageItem {
  readonly clientKey: string;
  readonly result:
    | { readonly kind: "staged"; readonly draft: AttachmentDraft }
    | { readonly kind: "failed"; readonly problem: SDKProblem };
}

export interface AttachmentStageResult {
  readonly items: readonly AttachmentStageItem[];
  readonly diagnostics: readonly Diagnostic[];
}

export interface DraftAttachmentUse {
  readonly kind: "draft";
  readonly draft: Ref<"attachment-draft">;
  readonly modeId: string;
  readonly expectedSourceVersion: string;
}

export interface CapturedAttachmentUse {
  readonly kind: "captured";
  readonly attachment: Ref<"attachment">;
}

export type AttachmentUse = DraftAttachmentUse | CapturedAttachmentUse;

export interface CapturedAttachment {
  /**
   * Identifies one immutable captured representation, including its mode.
   * A changed mode or changed source produces another reference.
   */
  readonly ref: Ref<"attachment">;
  readonly displayName: string;
  readonly mediaType?: string;
  readonly mode: AttachmentMode;
  readonly sizeBytes?: number;
  readonly digest?: string;
  readonly originalAsset?: Ref<"asset">;
}

export interface AttachmentPort {
  readonly id: string;
  readonly displayName: string;
  readonly description?: string;
  readonly placement: "message" | "business-input";
  readonly cardinality: "one" | "many";
  readonly allowedDeliveries: readonly AttachmentMode["delivery"][];
  readonly default: boolean;
}

export interface AttachmentBinding {
  /**
   * Omission uses the entry's declared default port.
   * An unknown or removed explicit port is rejected, not redirected.
   */
  readonly portId?: string;
  readonly attachment: AttachmentUse;
}

export interface IAttachmentAPI {
  readonly limits: {
    readonly maxSourceBytes?: number;
    readonly maxCaptureBytes?: number;
    readonly maxAttachmentsPerSubmission?: number;
  };

  /**
   * Prepares temporary candidates and supported delivery modes.
   * Temporary state expires unless captured.
   *
   * URL access remains subject to fetch policy, including network-address,
   * redirect, credential, and size restrictions.
   */
  stage(
    request: {
      readonly items: readonly {
        readonly clientKey: string;
        readonly source: AttachmentSource;
      }[];
    },
    options?: RequestOptions,
  ): Promise<AttachmentStageResult>;

  /**
   * Optional explicit capture, for reuse outside an immediate submission.
   * The requested batch is committed atomically.
   *
   * runs.start also accepts draft attachments and performs capture during
   * admission. Apps need not call capture before sending.
   */
  capture(
    request: { readonly attachments: readonly DraftAttachmentUse[] },
    options: CommandOptions,
  ): Promise<CommandResult<readonly CapturedAttachment[]>>;

  get(
    request: GetRequest<"attachment">,
    options?: ReadOptions,
  ): Promise<CapturedAttachment>;

  read(
    request: GetRequest<"attachment">,
    options?: ReadOptions,
  ): Promise<Content>;

  /**
   * Releases temporary candidates only.
   * It cannot remove attachments retained by accepted work.
   */
  releaseDrafts(
    request: { readonly drafts: readonly Ref<"attachment-draft">[] },
    options?: RequestOptions,
  ): Promise<void>;
}
```

### Sessions and transcripts

```ts
// app-sdk/contracts/sessions.ts

export interface SessionMetadata {
  readonly title: string;
  readonly labels: Readonly<Record<string, string>>;
}

export interface SavedWorkflowChoices {
  readonly workflow: Selection<"workflow">;
  readonly overrides: readonly WorkflowSlotOverride[];
}

export interface SessionPreferences {
  readonly target?: RunTarget;
  readonly invocation: InvocationPreferences;
  readonly workflowChoices: readonly SavedWorkflowChoices[];
}

export interface SessionSummary {
  readonly ref: Ref<"session">;
  readonly title: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly lifecycle: "initializing" | "ready" | "closing" | "deletion-failed";

  readonly activity: {
    readonly running: number;
    readonly awaitingUser: number;
    readonly awaitingDependency: number;
  };
}

export interface SessionView extends SessionSummary {
  /**
   * These versions cover authored metadata and preferences respectively.
   * Streaming output does not invalidate either version.
   */
  readonly metadata: Versioned<SessionMetadata>;
  readonly preferences: Versioned<SessionPreferences>;
  readonly deletion?: SessionDeletion;
}

export interface SessionDeleted {
  readonly lifecycle: "deleted";
  readonly ref: Ref<"session">;
  readonly deletedAt: string;
}

export interface SessionDeletion {
  readonly ref: Ref<"session-deletion">;
  readonly state: "cancelling" | "settling" | "deleting" | "failed" | "deleted";

  readonly remaining: {
    readonly admissions: number;
    readonly runs: number;
    readonly publications: number;
  };

  readonly problem?: SDKProblem;
  readonly retry?: ActionDescriptor<"session.retry-deletion">;
}

export interface SessionQuery extends PageRequest {
  readonly search?: string;
  readonly searchIn?: "titles" | "content";
  readonly labels?: Readonly<Record<string, string>>;
  readonly order?: "recent" | "relevance";
}

export interface CreateSessionRequest {
  readonly metadata?: Partial<SessionMetadata>;
  readonly preferences?: SessionPreferences;
}

export interface ReplaceSessionPreferencesRequest {
  readonly session: Ref<"session">;
  readonly expectedVersion: string;

  /**
   * Complete replacement of authored Session preferences.
   * Omitted fields restore inheritance. Effective defaults are not copied.
   */
  readonly preferences: SessionPreferences;
}

export interface ISessionAPI {
  list(
    request?: SessionQuery,
    options?: ReadOptions,
  ): Promise<Page<SessionSummary>>;

  get(
    request: GetRequest<"session">,
    options?: ReadOptions,
  ): Promise<SessionView | SessionDeleted>;

  observe(
    request: GetRequest<"session">,
    observer: Observer<SessionView | SessionDeleted>,
    options?: ObserveOptions,
  ): Subscription;

  create(
    request: CreateSessionRequest,
    options: CommandOptions,
  ): Promise<CommandResult<SessionView>>;

  replaceMetadata(
    request: {
      readonly session: Ref<"session">;
      readonly expectedVersion: string;
      readonly metadata: SessionMetadata;
    },
    options: CommandOptions,
  ): Promise<CommandResult<SessionView>>;

  replacePreferences(
    request: ReplaceSessionPreferencesRequest,
    options: CommandOptions,
  ): Promise<CommandResult<SessionView>>;

  /**
   * Closes admission, stops this Session's future triggers, and coordinates
   * owned work and publications before deletion.
   *
   * Command commitment means deletion was accepted, not that it finished.
   * External effects are not undone by deleting a Session.
   */
  delete(
    request: { readonly session: Ref<"session">; readonly reason?: string },
    options: CommandOptions,
  ): Promise<CommandResult<SessionDeletion>>;

  retryDeletion(
    request: { readonly action: ActionToken<"session.retry-deletion"> },
    options: CommandOptions,
  ): Promise<CommandResult<SessionDeletion>>;

  export(
    request: {
      readonly session: Ref<"session">;
      readonly includePrivateTranscripts?: boolean;
    },
    options?: ReadOptions,
  ): Promise<SemanticSessionExport>;
}

// app-sdk/contracts/transcripts.ts

export interface TranscriptBoundary {
  /**
   * Changes when history is replaced.
   * Previously loaded pages from another generation must be discarded.
   */
  readonly generation: string;
  readonly head: string;
}

export interface Message {
  readonly ref: Ref<"message">;
  readonly version: string;
  readonly role: "user" | "assistant" | "tool";
  readonly state:
    | "queued"
    | "streaming"
    | "completed"
    | "incomplete"
    | "failed"
    | "cancelled";

  readonly createdAt: string;
  readonly updatedAt: string;
  readonly content: Content;

  readonly commandId?: string;
  readonly run?: Ref<"run">;
  readonly activity?: Ref<"activity">;
  readonly attachments: readonly CapturedAttachment[];
  readonly configuration?: ConfigurationReport;
  readonly usage?: TokenUsage;
  readonly problem?: SDKProblem;

  /**
   * A message has the same identity while streaming and after completion.
   * Apps do not manufacture stream-placeholder IDs.
   */
}

export interface TranscriptMessageEntry {
  readonly kind: "message";
  readonly id: string;
  readonly position: string;
  readonly occurredAt: string;
  readonly message: Message;
}

export interface TranscriptActivityEntry {
  readonly kind: "activity";
  readonly id: string;
  readonly position: string;
  readonly occurredAt: string;
  readonly activity: ActivitySummary;
}

export interface TranscriptNoticeEntry {
  readonly kind: "notice";
  readonly id: string;
  readonly position: string;
  readonly occurredAt: string;
  readonly run?: Ref<"run">;
  readonly severity: "info" | "warning" | "error";
  readonly title: string;
  readonly content?: Content;
}

export type TranscriptEntry =
  | TranscriptMessageEntry
  | TranscriptActivityEntry
  | TranscriptNoticeEntry;

export type TranscriptOwner = Ref<"session"> | Ref<"run"> | Ref<"activity">;

export interface TranscriptQuery extends PageRequest {
  readonly owner: TranscriptOwner;
  readonly boundary?: TranscriptBoundary;
  readonly direction?: "older" | "newer";
}

export interface TranscriptPage extends Page<TranscriptEntry> {
  readonly boundary: TranscriptBoundary;
}

export interface TranscriptWindow {
  readonly owner: TranscriptOwner;
  readonly boundary: TranscriptBoundary;
  readonly entries: readonly TranscriptEntry[];
  readonly olderCursor?: string;
}

/**
 * Read models contain authorized public facts, not provider input/output
 * unions or engine checkpoints.
 *
 * Session transcripts exclude private participant transcripts. Those are
 * available through their Run or Activity owner only when authorized.
 */
export interface ITranscriptAPI {
  list(
    request: TranscriptQuery,
    options?: ReadOptions,
  ): Promise<TranscriptPage>;

  getMessage(
    request: GetRequest<"message">,
    options?: ReadOptions,
  ): Promise<Message>;

  /**
   * Delivers a bounded, complete tail window.
   * Entries are already ordered. position is opaque to consumers.
   *
   * A new window replaces the previous window. Intermediate streaming
   * snapshots may be coalesced, but settled partial/final content is retained.
   */
  observe(
    request: {
      readonly owner: TranscriptOwner;
      readonly tailSize?: number;
    },
    observer: Observer<TranscriptWindow>,
    options?: ObserveOptions,
  ): Subscription;
}
```

### Run admission and normalized execution

```ts
// app-sdk/contracts/runs.ts

export interface ApplicationDefaultTarget {
  readonly kind: "application-default";
}

export interface ModelTarget {
  readonly kind: "model";
  readonly model: Selection<"model">;
}

export interface AgentTarget {
  readonly kind: "agent";
  readonly agent: Selection<"agent">;
}

export interface ToolTarget {
  readonly kind: "tool";
  readonly tool: Selection<"tool">;
  readonly options?: JsonValue;
}

export interface WorkflowTarget {
  readonly kind: "workflow";
  readonly workflow: Selection<"workflow">;
  readonly overrides?: readonly WorkflowSlotOverride[];
}

export type RunTarget =
  | ApplicationDefaultTarget
  | ModelTarget
  | AgentTarget
  | ToolTarget
  | WorkflowTarget;

export interface TextPrompt {
  readonly kind: "text";
  readonly text: string;
}

export interface MessagePrompt {
  readonly kind: "messages";
  readonly messages: readonly InputMessage[];
}

export interface ResultSource {
  readonly source: Ref<"run"> | Ref<"tool-result">;
  readonly expectedVersion?: string;
}

/**
 * Text and business data are independent channels.
 *
 * A declared primary-text destination is applied by the implementation.
 * Apps do not write into Workflow business data using backend call paths.
 *
 * data preserves null, false, zero, empty strings, and empty collections.
 */
export interface RunInput {
  readonly prompt?: TextPrompt | MessagePrompt;
  readonly data?: JsonValue;
  readonly attachments?: readonly AttachmentBinding[];

  /**
   * References to accepted results, not fabricated Tool result records.
   * Ownership, provenance, version, and compatibility are checked at admission.
   */
  readonly resultSources?: readonly ResultSource[];

  readonly appContext?: readonly Ref<"app-context-update">[];
}

export interface Money {
  /** Decimal amount, without binary floating-point rounding. */
  readonly amount: string;
  readonly currency: string;
}

export interface ResponseLimits {
  readonly maxModelOperations?: number;
  readonly maxToolAttempts?: number;
}

export interface ExecutionLimits {
  readonly maxDurationMs?: number;
  readonly maxCleanupDurationMs?: number;
  readonly maxSteps?: number;
  readonly maxCallAttempts?: number;
  readonly maxDepth?: number;
  readonly maxConcurrentActivities?: number;
  readonly maxModelTokens?: number;
  readonly maxMessages?: number;
  readonly maxMessageBytes?: number;
  readonly maxEvents?: number;
  readonly maxEventBytes?: number;
  readonly maxCost?: Money;
}

export interface RunLimits {
  readonly perResponse?: ResponseLimits;
  readonly total?: ExecutionLimits;
}

export interface RunDraft {
  /**
   * Omission uses Session target preferences, then application defaults.
   * ApplicationDefaultTarget explicitly bypasses a saved Session target.
   */
  readonly target?: RunTarget;
  readonly input: RunInput;
  readonly preferences?: InvocationPreferences;
  readonly limits?: RunLimits;
}

export interface SessionPreferenceWrite {
  readonly expectedVersion: string;
  readonly preferences: SessionPreferences;
}

export interface ExistingSessionPlacement {
  readonly kind: "session";
  readonly session: Ref<"session">;
  readonly publication: "conversation" | "private";
  readonly expectedBoundary?: TranscriptBoundary;
  readonly savePreferences?: SessionPreferenceWrite;
}

export interface NewSessionPlacement {
  readonly kind: "new-session";
  readonly metadata?: Partial<SessionMetadata>;
  readonly preferences?: SessionPreferences;
  readonly publication: "conversation" | "private";
}

export interface ReplaceMessagePlacement {
  readonly kind: "replace-message";
  readonly session: Ref<"session">;
  readonly message: Ref<"message">;
  readonly expectedBoundary: TranscriptBoundary;
  readonly activeWork: "reject" | "cancel-owned";
  readonly savePreferences?: SessionPreferenceWrite;
}

export type RunPlacement =
  | ExistingSessionPlacement
  | NewSessionPlacement
  | ReplaceMessagePlacement;

export interface StartRunRequest {
  readonly draft: RunDraft;

  /**
   * Omission creates a standalone Run.
   * A Session is not required for structured model or Tool work.
   */
  readonly placement?: RunPlacement;
}

export interface ResolvedRunTarget {
  readonly kind: "model" | "agent" | "tool" | "workflow";
  readonly resource: CapturedSelection<CatalogKind>;
}

export interface EntryInputDescription {
  readonly businessDataSchema?: JsonSchema;
  readonly businessDataRequired: boolean;
  readonly defaultBusinessData?: JsonValue;

  /** RFC 6901 pointer. Empty string means a root string value. */
  readonly primaryTextDestination?: string;

  readonly acceptsText: boolean;
  readonly acceptsMessages: boolean;
  readonly acceptsResultSources: boolean;
  readonly attachments: readonly AttachmentPort[];
}

export interface InvocationDescription {
  readonly target: ResolvedRunTarget;
  readonly availability: Available | Unavailable;
  readonly input: EntryInputDescription;
  readonly interactionStyle: "message" | "process";
  readonly configuration: ConfigurationReport;
  readonly supportedLimitFields: readonly string[];
  readonly signals: readonly SignalDescription[];
}

export interface AttachmentEligibility {
  readonly index: number;
  readonly portId?: string;
  readonly state: "accepted" | "requires-capture" | "unavailable" | "invalid";
  readonly diagnostic?: Diagnostic;
}

export interface InvocationPreview {
  readonly description: InvocationDescription;
  readonly ready: boolean;
  readonly attachments: readonly AttachmentEligibility[];
  readonly diagnostics: readonly Diagnostic[];
}

export interface RunAdmission {
  readonly run: Ref<"run">;
  readonly session?: Ref<"session">;
  readonly inputMessages: readonly Ref<"message">[];
}

export interface TokenUsage {
  readonly inputTokens?: number;
  readonly cachedInputTokens?: number;
  readonly outputTokens?: number;
  readonly reasoningTokens?: number;
  readonly measurement: "reported" | "estimated" | "mixed";
}

export interface RunUsage {
  readonly modelOperations: number;
  readonly toolAttempts: number;
  readonly steps: number;
  readonly callAttempts: number;
  readonly messages: number;
  readonly messageBytes: number;
  readonly events: number;
  readonly eventBytes: number;
  readonly tokens?: TokenUsage;
  readonly cost?: Money;
}

export interface OutputValidation {
  readonly state: "not-requested" | "valid" | "invalid";
  readonly diagnostics: readonly Diagnostic[];
}

export interface RunOutput {
  readonly content: Content;

  /** Omitted means no structured value. Null is a present value. */
  readonly data?: JsonValue;
  readonly validation: OutputValidation;
}

export interface RunOutcome {
  readonly kind: "completed" | "failed" | "cancelled" | "interrupted";
  readonly completedAt: string;
  readonly problem?: SDKProblem;
}

export interface RunProgress {
  readonly totalActivities?: number;
  readonly completedActivities: number;
  readonly runningActivities: number;
  readonly waitingActivities: number;
  readonly failedActivities: number;
  readonly pendingInteractions: number;
}

export interface RunSnapshot {
  readonly ref: Ref<"run">;
  readonly version: string;
  readonly session?: Ref<"session">;
  readonly commandId: string;
  readonly target: ResolvedRunTarget;

  readonly state:
    | "queued"
    | "running"
    | "waiting"
    | "paused"
    | "cancelling"
    | "completed"
    | "failed"
    | "cancelled"
    | "interrupted";

  /**
   * Processing and needing attention are separate facts.
   * A waiting human request is not a generating model response.
   */
  readonly activity:
    | "processing"
    | "awaiting-user"
    | "awaiting-dependency"
    | "idle"
    | "settled";

  readonly createdAt: string;
  readonly startedAt?: string;
  readonly updatedAt: string;
  readonly outcome?: RunOutcome;

  readonly parent?: Ref<"run">;
  readonly cancellationOwnership: "root" | "with-parent" | "independent";

  readonly progress: RunProgress;
  readonly output: RunOutput;
  readonly usage: RunUsage;
  readonly limits: RunLimits;
  readonly actions: ExecutionActions;
  readonly publications: readonly ResultPublication[];
  readonly cleanup?: CleanupStatus;
}

export interface RunInvocation {
  readonly run: Ref<"run">;

  /** The accepted authored request, with new attachments captured. */
  readonly draft: RunDraft;

  readonly target: ResolvedRunTarget;
  readonly configuration: ConfigurationReport;
  readonly acceptedAt: string;
  readonly transcriptBoundary?: TranscriptBoundary;
}

export interface ReuseRunRequest {
  readonly source: Ref<"run"> | Ref<"message">;

  /**
   * captured preserves recorded selection guards.
   * current explicitly requests current definitions and reports changes.
   *
   * Neither option executes work.
   */
  readonly definitions: "captured" | "current";
}

export interface ReusableRunDraft {
  readonly draft: RunDraft;
  readonly requiresReview: boolean;
  readonly diagnostics: readonly Diagnostic[];
}

export interface RunQuery extends PageRequest {
  readonly session?: Ref<"session">;
  readonly parent?: Ref<"run">;
  readonly activeOnly?: boolean;
}

export interface ResultPublication {
  readonly ref: Ref<"publication">;
  readonly run: Ref<"run">;
  readonly session: Ref<"session">;
  readonly state: "pending" | "published" | "failed";
  readonly messages: readonly Ref<"message">[];
  readonly problem?: SDKProblem;
}

export interface RunDiagnostics {
  readonly run: Ref<"run">;
  readonly traceId?: string;
  readonly diagnostics: readonly Diagnostic[];
  readonly configuration?: ConfigurationReport;

  /**
   * Only normalized, authorized request content is exposed.
   * No transport headers, credentials, interpreter state, or provider
   * continuation material is included.
   */
  readonly input?: RunInput;
}

export interface IRunAPI {
  readonly activities: IActivityAPI;
  readonly controls: IExecutionControlAPI;
  readonly continuations: IContinuationAPI;

  describe(
    request: {
      readonly target?: RunTarget;
      readonly session?: Ref<"session">;
      readonly preferences?: InvocationPreferences;
    },
    options?: ReadOptions,
  ): Promise<InvocationDescription>;

  /**
   * Optional read-only validation and explanation.
   * It performs no model generation, Tool invocation, publication, or
   * preference write. It is not a reservation or execution authorization.
   */
  preview(
    request: StartRunRequest,
    options?: ReadOptions,
  ): Promise<InvocationPreview>;

  /**
   * The authoritative admission boundary.
   *
   * New Session creation, requested preference writes, transcript admission,
   * attachment retention, and Run admission are coordinated by this command.
   * A rejected admission does not leave partially saved preferences.
   *
   * Explicit unsupported settings are rejected, not silently dropped.
   *
   * Replacement creates a new transcript generation. Work from the old
   * generation cannot publish into the new branch. Historical Runs and
   * already performed external effects remain historical facts.
   */
  start(
    request: StartRunRequest,
    options: CommandOptions,
  ): Promise<CommandResult<RunAdmission>>;

  list(request?: RunQuery, options?: ReadOptions): Promise<Page<RunSnapshot>>;

  get(request: GetRequest<"run">, options?: ReadOptions): Promise<RunSnapshot>;

  observe(
    request: GetRequest<"run">,
    observer: Observer<RunSnapshot>,
    options?: ObserveOptions,
  ): Subscription;

  /**
   * Waits without executing another command.
   * Timeout or abort does not cancel the Run.
   */
  wait(
    request: {
      readonly run: Ref<"run">;
      readonly until: "settled" | "settled-or-needs-attention";
    },
    options?: RequestOptions,
  ): Promise<RunSnapshot>;

  getInvocation(
    request: { readonly run: Ref<"run"> },
    options?: ReadOptions,
  ): Promise<RunInvocation>;

  prepareReuse(
    request: ReuseRunRequest,
    options?: ReadOptions,
  ): Promise<ReusableRunDraft>;

  publishResult(
    request: {
      readonly run: Ref<"run">;
      readonly session: Ref<"session">;
      readonly expectedBoundary: TranscriptBoundary;
    },
    options: CommandOptions,
  ): Promise<CommandResult<ResultPublication>>;

  getPublication(
    request: GetRequest<"publication">,
    options?: ReadOptions,
  ): Promise<ResultPublication>;

  observePublication(
    request: GetRequest<"publication">,
    observer: Observer<ResultPublication>,
    options?: ObserveOptions,
  ): Subscription;

  readDiagnostics(
    request: { readonly run: Ref<"run"> },
    options?: ReadOptions,
  ): Promise<RunDiagnostics>;
}
```

### Activity inspection, controls, and continuations

```ts
// app-sdk/contracts/runs/activities.ts

export type ExecutionSubject = Ref<"run"> | Ref<"activity">;

export interface ExternalReceipt {
  readonly system: string;
  readonly reference: string;
  readonly confirmedAt: string;
}

export interface EffectStatus {
  readonly certainty:
    | "not-started"
    | "in-flight"
    | "applied"
    | "not-applied"
    | "uncertain";

  readonly receipt?: ExternalReceipt;
  readonly compensation:
    | "not-applicable"
    | "pending"
    | "running"
    | "completed"
    | "failed"
    | "uncertain";
}

export interface EffectRecord {
  readonly ref: Ref<"effect">;
  readonly activity: Ref<"activity">;
  readonly displayName: string;
  readonly status: EffectStatus;
  readonly input?: JsonValue;
  readonly output?: JsonValue;
  readonly problem?: SDKProblem;
}

export interface CleanupStatus {
  readonly state: "active" | "settling" | "completed" | "expired" | "failed";
  readonly startedAt?: string;
  readonly deadline?: string;
  readonly problem?: SDKProblem;
}

export interface ToolResult {
  readonly ref: Ref<"tool-result">;
  readonly version: string;
  readonly kind: "success" | "error" | "skipped" | "uncertain";
  readonly output: RunOutput;
  readonly problem?: SDKProblem;
  readonly createdAt: string;
}

export interface ToolExecutionDetails {
  readonly tool: CapturedSelection<"tool">;
  readonly arguments: JsonValue;
  readonly options?: JsonValue;
  readonly origin: "model" | "user" | "embedded-app" | "automation";
  readonly execution: "runtime" | "model-provider";
  readonly scheduling: "manual" | "automatic" | "provider-controlled";

  /**
   * The runtime identifies the selected result.
   * Consumers do not choose the last array element or match provider names.
   */
  readonly selectedResult?: ToolResult;
}

export interface ActivitySummary {
  readonly ref: Ref<"activity">;
  readonly run: Ref<"run">;
  readonly parent?: Ref<"activity">;
  readonly childRun?: Ref<"run">;

  readonly kind:
    | "response"
    | "tool"
    | "workflow"
    | "transformation"
    | "decision"
    | "dependency"
    | "cleanup"
    | "other";

  readonly displayName: string;
  readonly summary?: string;
  readonly state:
    | "ready"
    | "running"
    | "waiting"
    | "paused"
    | "completed"
    | "failed"
    | "cancelled"
    | "uncertain";

  readonly automatic: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly actions: ExecutionActions;
  readonly problem?: SDKProblem;
}

export interface ActivityDetails extends ActivitySummary {
  readonly version: string;
  readonly input?: RunInput;
  readonly output?: RunOutput;
  readonly configuration?: ConfigurationReport;
  readonly tool?: ToolExecutionDetails;
  readonly retryAt?: string;
  readonly dependencyDescription?: string;
  readonly usage?: RunUsage;
  readonly transcriptAvailable: boolean;
}

export interface ActivityAttempt {
  readonly ref: Ref<"attempt">;
  readonly activity: Ref<"activity">;
  readonly number: number;
  readonly state:
    | "running"
    | "completed"
    | "failed"
    | "cancelled"
    | "uncertain";
  readonly startedAt: string;
  readonly finishedAt?: string;
  readonly output?: RunOutput;
  readonly effect?: EffectStatus;
  readonly problem?: SDKProblem;
}

export interface IActivityAPI {
  list(
    request: {
      readonly run: Ref<"run">;
      readonly parent?: Ref<"activity">;
      readonly page?: PageRequest;
    },
    options?: ReadOptions,
  ): Promise<Page<ActivitySummary>>;

  get(
    request: GetRequest<"activity">,
    options?: ReadOptions,
  ): Promise<ActivityDetails>;

  observe(
    request: GetRequest<"activity">,
    observer: Observer<ActivityDetails>,
    options?: ObserveOptions,
  ): Subscription;

  listAttempts(
    request: {
      readonly activity: Ref<"activity">;
      readonly page?: PageRequest;
    },
    options?: ReadOptions,
  ): Promise<Page<ActivityAttempt>>;

  listEffects(
    request: {
      readonly run: Ref<"run">;
      readonly page?: PageRequest;
    },
    options?: ReadOptions,
  ): Promise<Page<EffectRecord>>;
}

// app-sdk/contracts/runs/controls.ts

/**
 * Opaque operation-specific precondition.
 *
 * It binds the action to the target, relevant state, and policy facts.
 * It does not expose Base/Workflow/Turn/Execution revision combinations.
 * It is not a substitute for caller authorization.
 */
export interface ActionToken<K extends string> {
  readonly kind: K;
  readonly token: string;
}

export interface ActionEnabled<K extends string> {
  readonly available: true;
  readonly action: ActionToken<K>;
}

export interface ActionDisabled {
  readonly available: false;
  readonly reason: string;
}

export interface CancellationImpact {
  readonly ownedActiveChildren: number;
  readonly independentChildrenRemaining: number;
  readonly cleanupRequired: boolean;
  readonly externalEffectsMayRemain: boolean;
  readonly uncertainEffects: number;
}

export interface ActionDescriptor<K extends string> {
  readonly subject: Ref<string>;
  readonly displayName: string;
  readonly scope: "scheduling" | "response" | "operation" | "owned-run-tree";
  readonly consequence: string;
  readonly availability: ActionEnabled<K> | ActionDisabled;
  readonly cancellationImpact?: CancellationImpact;
}

export interface ExecutionActions {
  readonly pause?: ActionDescriptor<"execution.pause">;
  readonly resume?: ActionDescriptor<"execution.resume">;
  readonly cancel?: ActionDescriptor<"execution.cancel">;
  readonly execute?: ActionDescriptor<"execution.execute">;
  readonly retry?: ActionDescriptor<"execution.retry">;
  readonly skip?: ActionDescriptor<"execution.skip">;
  readonly useError?: ActionDescriptor<"execution.use-error">;
  readonly automation?: ActionDescriptor<"execution.automation">;
  readonly stageContinuation?: ActionDescriptor<"continuation.stage">;
  readonly continue?: ActionDescriptor<"continuation.continue">;
}

export interface ActionAdmission {
  readonly subject: ExecutionSubject;
  readonly run: Ref<"run">;
}

export interface ExecuteActionRequest {
  readonly action: ActionToken<"execution.execute">;

  /**
   * Requests continuation after these accepted results settle.
   * It does not permit unrelated or newly appearing manual work.
   */
  readonly continueParent: boolean;
}

export interface ManualBatchRequest {
  readonly scope: Ref<"session"> | Ref<"run">;

  /**
   * Only captured approve-once decisions are accepted here.
   * Authentication, configuration, recovery, and arbitrary human answers
   * are not automatically included in a fast-forward operation.
   */
  readonly approvals: readonly ActionToken<"interaction.approve-once">[];
  readonly executions: readonly ExecuteActionRequest[];
}

export interface ManualBatchAdmission {
  readonly actions: readonly ActionAdmission[];
  readonly interactions: readonly Ref<"interaction">[];
}

export interface IExecutionControlAPI {
  /**
   * Pause affects the descriptor's stated scope.
   * Already dispatched I/O may continue unless the descriptor states
   * that interruption is supported.
   */
  pause(
    request: { readonly action: ActionToken<"execution.pause"> },
    options: CommandOptions,
  ): Promise<CommandResult<ActionAdmission>>;

  resume(
    request: { readonly action: ActionToken<"execution.resume"> },
    options: CommandOptions,
  ): Promise<CommandResult<ActionAdmission>>;

  /**
   * Cancellation is a request to stop and settle owned work.
   * Partial output remains readable. External effects are not rolled back
   * merely because cancellation was accepted.
   */
  cancel(
    request: {
      readonly action: ActionToken<"execution.cancel">;
      readonly reason?: string;
    },
    options: CommandOptions,
  ): Promise<CommandResult<ActionAdmission>>;

  execute(
    request: ExecuteActionRequest,
    options: CommandOptions,
  ): Promise<CommandResult<ActionAdmission>>;

  retry(
    request: { readonly action: ActionToken<"execution.retry"> },
    options: CommandOptions,
  ): Promise<CommandResult<ActionAdmission>>;

  skip(
    request: { readonly action: ActionToken<"execution.skip"> },
    options: CommandOptions,
  ): Promise<CommandResult<ActionAdmission>>;

  useError(
    request: {
      readonly action: ActionToken<"execution.use-error">;
      readonly message: string;
    },
    options: CommandOptions,
  ): Promise<CommandResult<ActionAdmission>>;

  setAutomation(
    request: {
      readonly action: ActionToken<"execution.automation">;
      readonly tools?: "hold" | "release";
      readonly continuation?: "hold" | "release";
      readonly duration: "one-batch" | "until-changed";
    },
    options: CommandOptions,
  ): Promise<CommandResult<ActionAdmission>>;

  /**
   * Optional capability reported by AppSDKInfo.
   *
   * Validation and admission of the captured batch are all-or-nothing.
   * Execution of external effects is not a transaction.
   * The backend coordinates approval transitions and continuation.
   * The frontend does not poll for execute buttons to become available.
   */
  executeManualBatch(
    request: ManualBatchRequest,
    options: CommandOptions,
  ): Promise<CommandResult<ManualBatchAdmission>>;
}

// app-sdk/contracts/runs/continuations.ts

export interface ContinuationValue {
  readonly input: RunInput;
  readonly preferences?: InvocationPreferences;
}

export interface ContinuationSnapshot {
  readonly subject: ExecutionSubject;
  readonly version: string;
  readonly state: "empty" | "staged" | "consumed";
  readonly value?: ContinuationValue;
  readonly updatedAt?: string;
  readonly actions: ExecutionActions;
}

export interface IContinuationAPI {
  get(
    request: { readonly subject: ExecutionSubject },
    options?: ReadOptions,
  ): Promise<ContinuationSnapshot>;

  /**
   * Complete replacement of staged input, protected by its own version.
   * Null clears it. Omitting fields inside a replacement does not retain
   * prior attachments or app context accidentally.
   */
  replace(
    request: {
      readonly action: ActionToken<"continuation.stage">;
      readonly expectedVersion: string;
      readonly value: ContinuationValue | null;
    },
    options: CommandOptions,
  ): Promise<CommandResult<ContinuationSnapshot>>;

  /**
   * With input, stages and requests continuation in one command.
   * Without input, consumes the staged version bound by the action.
   *
   * This is separate from approval and from automatic scheduling policy.
   */
  continue(
    request: {
      readonly action: ActionToken<"continuation.continue">;
      readonly input?: ContinuationValue;
    },
    options: CommandOptions,
  ): Promise<CommandResult<ActionAdmission>>;
}
```

### Interactions

```ts
// app-sdk/contracts/interactions.ts

export interface InteractionOption<K extends string> {
  readonly kind: K;
  readonly displayName: string;
  readonly consequence: string;
  readonly action: ActionToken<K>;
  readonly inputSchema?: JsonSchema;
}

export type InteractionDecision =
  | InteractionOption<"interaction.approve-once">
  | InteractionOption<"interaction.deny-once">
  | InteractionOption<"interaction.approve-session">
  | InteractionOption<"interaction.deny-session">
  | InteractionOption<"interaction.respond">
  | InteractionOption<"interaction.continue">
  | InteractionOption<"interaction.cancel">
  | InteractionOption<"interaction.authorize">
  | InteractionOption<"interaction.recover">;

export interface InteractionBase {
  readonly ref: Ref<"interaction">;
  readonly version: string;
  readonly subject:
    | ExecutionSubject
    | Ref<"connection">
    | Ref<"app-context-update">;
  readonly session?: Ref<"session">;
  readonly run?: Ref<"run">;
  readonly displayName: string;
  readonly description?: string;
  readonly state:
    | "pending"
    | "resolving"
    | "resolved"
    | "expired"
    | "cancelled";
  readonly createdAt: string;
  readonly expiresAt?: string;
  readonly options: readonly InteractionDecision[];

  readonly assignment?: {
    readonly userDisplayNames: readonly string[];
    readonly roleDisplayNames: readonly string[];
  };

  readonly problem?: SDKProblem;
}

export interface ApprovalInteraction extends InteractionBase {
  readonly kind: "approval";
  readonly operation: string;
  readonly inputPreview?: Content;
  readonly risk: ToolDetails["risk"];
}

export interface InputInteraction extends InteractionBase {
  readonly kind: "input";
  readonly inputSchema: JsonSchema;
  readonly defaultValue?: JsonValue;
}

export interface AuthenticationInteraction extends InteractionBase {
  readonly kind: "authentication";

  /**
   * Runtime authorization only.
   * Provider keys, installation secrets, and client-credential configuration
   * are not edited through an interaction response.
   */
  readonly authorization?: {
    readonly url: string;
    readonly expiresAt?: string;
  };

  readonly setup?: SetupHint;
}

export interface ConfigurationInteraction extends InteractionBase {
  readonly kind: "configuration";
  readonly setup: SetupHint;
}

export interface RecoveryInteraction extends InteractionBase {
  readonly kind: "recovery";
  readonly effect?: EffectStatus;
}

export interface DependencyInteraction extends InteractionBase {
  readonly kind: "dependency";
  readonly dependency: "timer" | "event" | "child" | "resource" | "other";
  readonly expectedAt?: string;
}

export type Interaction =
  | ApprovalInteraction
  | InputInteraction
  | AuthenticationInteraction
  | ConfigurationInteraction
  | RecoveryInteraction
  | DependencyInteraction;

export interface InteractionQuery extends PageRequest {
  readonly session?: Ref<"session">;
  readonly run?: Ref<"run">;
  readonly pendingOnly?: boolean;
}

export interface InteractionResponse {
  readonly action: InteractionDecision["action"];
  readonly input?: JsonValue;
}

export interface IInteractionAPI {
  /**
   * One logical request has one identity even if the backend represents it
   * in both a response engine and a Workflow engine.
   */
  list(
    request?: InteractionQuery,
    options?: ReadOptions,
  ): Promise<Page<Interaction>>;

  get(
    request: GetRequest<"interaction">,
    options?: ReadOptions,
  ): Promise<Interaction>;

  observe(
    request: GetRequest<"interaction">,
    observer: Observer<Interaction>,
    options?: ObserveOptions,
  ): Subscription;

  /**
   * The offered action identifies the decision and its state preconditions.
   * Actor identity and authority come from the authenticated caller.
   *
   * Approval does not imply execution or a change to scheduling preferences.
   * Session-scoped decisions are offered only when policy permits them.
   * Global "allow always" policy editing belongs to management.
   */
  respond(
    request: InteractionResponse,
    options: CommandOptions,
  ): Promise<CommandResult<Interaction>>;
}
```

### Workflows and triggers

```ts
// app-sdk/contracts/workflows.ts

export interface WorkflowSummary extends CatalogItem<"workflow"> {
  readonly interactionStyle: "message" | "process";
  readonly inputSchema?: JsonSchema;
  readonly outputSchema?: JsonSchema;
}

export interface WorkflowDetails extends WorkflowSummary {
  readonly hasConfigurableSlots: boolean;
  readonly hasTriggers: boolean;
}

export interface WorkflowSlotChoice {
  readonly target: Exclude<RunTarget, ApplicationDefaultTarget>;
  readonly displayName: string;
  readonly description?: string;
  readonly availability: Available | Unavailable;
}

export interface WorkflowSlotValue {
  readonly target?: WorkflowSlotChoice;
  readonly preferences?: InvocationPreferences;
  readonly toolOptions?: JsonValue;
  readonly scheduling?: "manual" | "automatic";
  readonly source: "definition" | "session" | "run";
}

export interface WorkflowSlot {
  /**
   * Public identity scoped to a Workflow definition.
   * An implementation may map it to a binding or call destination.
   * Apps must not parse it as an interpreter path.
   */
  readonly id: string;
  readonly displayName: string;
  readonly description?: string;
  readonly targetKinds: readonly ("model" | "agent" | "tool" | "workflow")[];
  readonly current: WorkflowSlotValue;

  readonly editable: {
    readonly target: boolean;
    readonly preferences: boolean;
    readonly toolOptions: boolean;
    readonly scheduling: boolean;
  };
}

export interface SetWorkflowSlot {
  readonly kind: "set";
  readonly slotId: string;
  readonly target?: Exclude<RunTarget, ApplicationDefaultTarget>;
  readonly preferences?: InvocationPreferences;
  readonly toolOptions?: Preference<JsonValue>;
  readonly scheduling?: Preference<"manual" | "automatic">;
}

export interface DefaultWorkflowSlot {
  /**
   * Uses this slot's Workflow definition rather than a saved Session choice.
   */
  readonly kind: "definition-default";
  readonly slotId: string;
}

export type WorkflowSlotOverride = SetWorkflowSlot | DefaultWorkflowSlot;

export interface SignalDescription {
  readonly name: string;
  readonly displayName: string;
  readonly inputSchema: JsonSchema;
  readonly correlationSchema?: JsonSchema;
}

export interface EventTriggerDefinition {
  readonly kind: "event";
  readonly name: string;
  readonly displayName: string;
  readonly description?: string;
  readonly eventName: string;
  readonly behavior: "start" | "signal" | "start-or-signal";
  readonly dataSchema: JsonSchema;
  readonly correlationSchema?: JsonSchema;
}

export interface ScheduleTriggerDefinition {
  readonly kind: "schedule";
  readonly name: string;
  readonly displayName: string;
  readonly description?: string;

  /**
   * Calendar syntax is declared explicitly rather than assumed to be
   * a backend duration/parser format.
   */
  readonly schedule:
    | {
        readonly kind: "interval";
        readonly intervalMs: number;
      }
    | {
        readonly kind: "calendar";
        readonly syntax: "cron";
        readonly expression: string;
        readonly timeZone: string;
      };

  readonly overlap: "allow" | "skip" | "queue" | "replace";
  readonly missed:
    | { readonly mode: "skip" }
    | { readonly mode: "latest" }
    | { readonly mode: "catch-up"; readonly maxOccurrences: number };
}

export type TriggerDefinition =
  | EventTriggerDefinition
  | ScheduleTriggerDefinition;

export interface WorkflowEntry {
  readonly workflow: CapturedSelection<"workflow">;
  readonly description: InvocationDescription;
  readonly slots: readonly WorkflowSlot[];
  readonly triggers: readonly TriggerDefinition[];
}

export interface WorkflowChoiceQuery extends PageRequest {
  readonly workflow: Selection<"workflow">;
  readonly slotId: string;
  readonly session?: Ref<"session">;
  readonly search?: string;
}

export interface TriggerCapture {
  readonly workflow: WorkflowTarget;
  readonly preferences: InvocationPreferences;
  readonly limits?: RunLimits;

  /**
   * Captured versions and effective facts are fixed for this registration.
   * Later composer or Session preference changes do not update the capture.
   */
  readonly configuration: ConfigurationReport;
}

export interface TriggerRegistration {
  readonly ref: Ref<"trigger">;
  readonly version: string;
  readonly session: Ref<"session">;
  readonly definition: TriggerDefinition;
  readonly state: "active" | "disabled" | "removed";
  readonly capture: TriggerCapture;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly nextOccurrenceAt?: string;
  readonly lastOccurrenceAt?: string;
  readonly replacedBy?: Ref<"trigger">;
}

export interface RegisterTriggersRequest {
  readonly session: Ref<"session">;
  readonly workflow: WorkflowTarget;
  readonly triggerNames: readonly string[];
  readonly preferences?: InvocationPreferences;
  readonly limits?: RunLimits;

  readonly replace?: readonly {
    readonly trigger: Ref<"trigger">;
    readonly expectedVersion: string;
  }[];
}

export interface TriggerEventReceipt {
  readonly eventId: string;
  readonly disposition: "started" | "signalled" | "queued" | "skipped";
  readonly runs: readonly Ref<"run">[];
}

export interface IWorkflowTriggerAPI {
  list(
    request: {
      readonly session: Ref<"session">;
      readonly page?: PageRequest;
    },
    options?: ReadOptions,
  ): Promise<Page<TriggerRegistration>>;

  get(
    request: GetRequest<"trigger">,
    options?: ReadOptions,
  ): Promise<TriggerRegistration>;

  observe(
    request: GetRequest<"trigger">,
    observer: Observer<TriggerRegistration>,
    options?: ObserveOptions,
  ): Subscription;

  register(
    request: RegisterTriggersRequest,
    options: CommandOptions,
  ): Promise<CommandResult<readonly TriggerRegistration[]>>;

  setEnabled(
    request: {
      readonly trigger: Ref<"trigger">;
      readonly expectedVersion: string;
      readonly enabled: boolean;
    },
    options: CommandOptions,
  ): Promise<CommandResult<TriggerRegistration>>;

  remove(
    request: {
      readonly trigger: Ref<"trigger">;
      readonly expectedVersion: string;
    },
    options: CommandOptions,
  ): Promise<CommandResult<TriggerRegistration>>;

  /**
   * Accepts an event from the bound application scope.
   * eventId provides source-event deduplication in addition to commandId.
   * The caller cannot impersonate another event source or actor.
   */
  acceptEvent(
    request: {
      readonly session: Ref<"session">;
      readonly eventId: string;
      readonly name: string;
      readonly data: JsonValue;
      readonly correlation?: JsonValue;
      readonly occurredAt: string;
    },
    options: CommandOptions,
  ): Promise<CommandResult<TriggerEventReceipt>>;
}

export interface IWorkflowAPI extends IReadCatalog<
  "workflow",
  WorkflowSummary,
  WorkflowDetails
> {
  readonly triggers: IWorkflowTriggerAPI;

  getDefault(
    options?: ReadOptions,
  ): Promise<PinnedSelection<"workflow"> | null>;

  describe(
    request: {
      readonly workflow: WorkflowTarget;
      readonly session?: Ref<"session">;
      readonly preferences?: InvocationPreferences;
    },
    options?: ReadOptions,
  ): Promise<WorkflowEntry>;

  /**
   * The backend discovers and filters compatible choices.
   * Consumers do not enumerate arbitrary candidate artifacts first.
   */
  listSlotChoices(
    request: WorkflowChoiceQuery,
    options?: ReadOptions,
  ): Promise<Page<WorkflowSlotChoice>>;

  signal(
    request: {
      readonly run: Ref<"run">;
      readonly name: string;
      readonly data: JsonValue;
      readonly correlation?: JsonValue;
    },
    options: CommandOptions,
  ): Promise<CommandResult<ActionAdmission>>;

  /**
   * Workflow execution uses runs.start.
   * Inspection uses runs.activities.
   * Controls use runs.controls.
   * Requests use interactions.
   * Publication and historical reuse use runs.
   *
   * Interpreter frames, leases, retry programs, compensation declarations,
   * and raw Workflow state are not consumer contracts.
   */
}
```

### Embedded applications

```ts
// app-sdk/contracts/embedded-apps.ts

export interface EmbeddedAppDescriptor {
  readonly ref: Ref<"embedded-app">;
  readonly owner: ExecutionSubject;
  readonly session?: Ref<"session">;
  readonly integration: Ref<"integration">;
  readonly displayName: string;
  readonly protocol: "mcp-app";
  readonly availability: Available | Unavailable;
}

export interface EmbeddedView {
  readonly ref: Ref<"embedded-view">;
  readonly app: Ref<"embedded-app">;
  readonly owner: ExecutionSubject;
  readonly state: "active" | "read-only" | "closed";
  readonly expiresAt: string;

  readonly capabilities: {
    readonly toolCalls: boolean;
    readonly resourceReads: boolean;
    readonly contextUpdates: boolean;
  };
}

export interface EmbeddedSandboxPolicy {
  readonly allowSameOrigin: false;
  readonly connectOrigins: readonly string[];
  readonly resourceOrigins: readonly string[];
  readonly frameOrigins: readonly string[];
  readonly baseOrigins: readonly string[];

  /**
   * Effective allowed permissions, not the untrusted application's wishes.
   * The trusted host may further restrict them.
   */
  readonly permissions: readonly (
    | "camera"
    | "microphone"
    | "geolocation"
    | "clipboard-write"
  )[];
}

export interface EmbeddedDocument {
  readonly mediaType: "text/html;profile=mcp-app";
  readonly html: string;
  readonly sandbox: EmbeddedSandboxPolicy;
}

export interface AppContextUpdateInput {
  readonly content?: Content;
  readonly data?: JsonValue;
  readonly displayName?: string;
}

export interface AppContextUpdate {
  readonly ref: Ref<"app-context-update">;
  readonly version: string;
  readonly owner: ExecutionSubject;
  readonly app: Ref<"embedded-app">;
  readonly state: "awaiting-approval" | "staged" | "consumed" | "discarded";
  readonly input: AppContextUpdateInput;
  readonly interaction?: Ref<"interaction">;
  readonly createdAt: string;
}

export interface IEmbeddedAppAPI {
  get(
    request: GetRequest<"embedded-app">,
    options?: ReadOptions,
  ): Promise<EmbeddedAppDescriptor>;

  open(
    request: { readonly app: Ref<"embedded-app"> },
    options: CommandOptions,
  ): Promise<CommandResult<EmbeddedView>>;

  getView(
    request: GetRequest<"embedded-view">,
    options?: ReadOptions,
  ): Promise<EmbeddedView>;

  renewView(
    request: GetRequest<"embedded-view">,
    options: CommandOptions,
  ): Promise<CommandResult<EmbeddedView>>;

  close(
    request: GetRequest<"embedded-view">,
    options: CommandOptions,
  ): Promise<CommandResult<EmbeddedView>>;

  readDocument(
    request: { readonly view: Ref<"embedded-view"> },
    options?: ReadOptions,
  ): Promise<EmbeddedDocument>;

  /**
   * URI is protocol-local to the bound view.
   * Same-integration and resource policy checks occur on every read.
   */
  readResource(
    request: {
      readonly view: Ref<"embedded-view">;
      readonly uri: string;
    },
    options?: ReadOptions,
  ): Promise<Content>;

  /**
   * The implementation derives origin, integration, and owner from the view.
   * The caller cannot supply a different server or forge source=user.
   *
   * Results and approval waits use the ordinary Run contract.
   */
  invokeTool(
    request: {
      readonly view: Ref<"embedded-view">;
      readonly toolName: string;
      readonly arguments?: JsonObject;
    },
    options: CommandOptions,
  ): Promise<CommandResult<RunAdmission>>;

  /**
   * Records context for later consumption, subject to backend policy.
   * This never silently starts another model request.
   */
  stageContext(
    request: {
      readonly view: Ref<"embedded-view">;
      readonly update: AppContextUpdateInput;
    },
    options: CommandOptions,
  ): Promise<CommandResult<AppContextUpdate>>;

  getContextUpdate(
    request: GetRequest<"app-context-update">,
    options?: ReadOptions,
  ): Promise<AppContextUpdate>;

  observeContextUpdate(
    request: GetRequest<"app-context-update">,
    observer: Observer<AppContextUpdate>,
    options?: ObserveOptions,
  ): Subscription;
}
```

### App-owned documents and semantic export

```ts
// app-sdk/contracts/documents.ts

export interface AppDocumentSummary {
  readonly ref: Ref<"app-document">;
  readonly version: string;
  readonly collection: string;
  readonly title: string;
  readonly schemaVersion: string;
  readonly labels: Readonly<Record<string, string>>;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface AppDocument extends AppDocumentSummary {
  readonly data: JsonValue;
}

export interface AppDocumentQuery extends PageRequest {
  readonly collection: string;
  readonly labels?: Readonly<Record<string, string>>;
}

export interface AppDocumentValue {
  readonly title: string;
  readonly schemaVersion: string;
  readonly labels: Readonly<Record<string, string>>;
  readonly data: JsonValue;
}

export interface AppDocumentDeleted {
  readonly ref: Ref<"app-document">;
  readonly deletedAt: string;
}

/**
 * Optional app-private business storage, for example a chess lesson or
 * diagram document.
 *
 * Data is not automatically sent to a model.
 * It cannot configure Providers, Tools, Skills, integrations, or policies.
 * The app owns its schema and schema migrations.
 */
export interface IAppDocumentAPI {
  list(
    request: AppDocumentQuery,
    options?: ReadOptions,
  ): Promise<Page<AppDocumentSummary>>;

  get(
    request: GetRequest<"app-document">,
    options?: ReadOptions,
  ): Promise<AppDocument>;

  observe(
    request: GetRequest<"app-document">,
    observer: Observer<AppDocument | AppDocumentDeleted>,
    options?: ObserveOptions,
  ): Subscription;

  create(
    request: {
      readonly collection: string;
      readonly value: AppDocumentValue;
    },
    options: CommandOptions,
  ): Promise<CommandResult<AppDocument>>;

  replace(
    request: {
      readonly document: Ref<"app-document">;
      readonly expectedVersion: string;
      readonly value: AppDocumentValue;
    },
    options: CommandOptions,
  ): Promise<CommandResult<AppDocument>>;

  delete(
    request: {
      readonly document: Ref<"app-document">;
      readonly expectedVersion: string;
    },
    options: CommandOptions,
  ): Promise<CommandResult<AppDocumentDeleted>>;
}

// app-sdk/contracts/sessions/export.ts

export interface ExportedRun {
  readonly snapshot: RunSnapshot;
  readonly invocation: RunInvocation;
  readonly activities: readonly ActivityDetails[];
  readonly attempts: readonly ActivityAttempt[];
  readonly effects: readonly EffectRecord[];
  readonly interactions: readonly Interaction[];
}

export interface ExportedTranscript {
  readonly owner: TranscriptOwner;
  readonly boundary: TranscriptBoundary;
  readonly entries: readonly TranscriptEntry[];
}

/**
 * Versioned export of authorized semantic facts.
 *
 * This is not an interpreter checkpoint or a promise of executable replay.
 * Binary assets are referenced, not embedded. Their bytes remain accessible
 * through assets while retained and authorized.
 *
 * Action tokens are omitted or disabled in exported snapshots. Exporting
 * historical facts must not export a reusable execution authorization.
 */
export interface SemanticSessionExport {
  readonly format: "app-sdk.session";
  readonly version: 1;
  readonly exportedAt: string;
  readonly referenceNamespace: string;
  readonly session: SessionView;
  readonly transcripts: readonly ExportedTranscript[];
  readonly runs: readonly ExportedRun[];
  readonly triggers: readonly TriggerRegistration[];
  readonly attachments: readonly CapturedAttachment[];
  readonly assets: readonly Asset[];
  readonly diagnostics: readonly Diagnostic[];
}
```

### Host services

```ts
// app-sdk/contracts/host.ts

export interface LogEntry {
  readonly level: "debug" | "info" | "warning" | "error";
  readonly event: string;
  readonly message?: string;
  readonly fields?: JsonObject;
  readonly problem?: SDKProblem;
}

export interface ILogger {
  write(entry: LogEntry): void;
  withContext(fields: JsonObject): ILogger;
}

export interface FileAcceptFilter {
  readonly displayName: string;
  readonly mediaTypes?: readonly string[];
  readonly extensions?: readonly string[];
}

export interface GrantedFile {
  readonly ref: Ref<"file-grant">;
  readonly displayName: string;
  readonly mediaType?: string;
  readonly sizeBytes?: number;
  readonly relativePath?: string;
  readonly expiresAt?: string;
}

export interface GrantedDirectory {
  readonly ref: Ref<"directory-grant">;
  readonly displayName: string;
  readonly expiresAt?: string;
}

export interface PickerCancelled {
  readonly kind: "cancelled";
}

export interface FilesPicked {
  readonly kind: "selected";
  readonly files: readonly GrantedFile[];
}

export interface DirectoryPicked {
  readonly kind: "selected";
  readonly directory: GrantedDirectory;
}

export interface FileGrantResult {
  readonly requestedPath: string;
  readonly result:
    | { readonly kind: "file"; readonly file: GrantedFile }
    | { readonly kind: "directory"; readonly directory: GrantedDirectory }
    | { readonly kind: "denied"; readonly problem: SDKProblem };
}

export interface DirectoryFilePage extends Page<GrantedFile> {
  readonly skipped: readonly {
    readonly relativePath: string;
    readonly reason: string;
  }[];

  readonly truncated: boolean;
}

export interface SaveTextSource {
  readonly kind: "text";
  readonly text: string;
  readonly mediaType: string;
}

export interface SaveBytesSource {
  readonly kind: "bytes";
  readonly bytes: Uint8Array;
  readonly mediaType: string;
}

export interface SaveAssetSource {
  readonly kind: "asset";
  readonly asset: Ref<"asset">;
}

export interface IHostFileAPI {
  pickFiles(
    request: {
      readonly multiple: boolean;
      readonly accept?: readonly FileAcceptFilter[];
    },
    options?: RequestOptions,
  ): Promise<FilesPicked | PickerCancelled>;

  pickDirectory(
    request: { readonly title?: string },
    options?: RequestOptions,
  ): Promise<DirectoryPicked | PickerCancelled>;

  /**
   * Optional native-host capability.
   * It requests authorized access to user-supplied paths.
   * It does not register a Workspace or create a shared source.
   */
  requestReadAccess?(
    request: { readonly paths: readonly string[] },
    options?: RequestOptions,
  ): Promise<readonly FileGrantResult[]>;

  listDirectoryFiles(
    request: {
      readonly directory: Ref<"directory-grant">;
      readonly recursive: boolean;
      readonly page?: PageRequest;
    },
    options?: RequestOptions,
  ): Promise<DirectoryFilePage>;

  save(
    request: {
      readonly suggestedFileName: string;
      readonly source: SaveTextSource | SaveBytesSource | SaveAssetSource;
      readonly accept?: readonly FileAcceptFilter[];
    },
    options?: RequestOptions,
  ): Promise<{ readonly kind: "saved" } | PickerCancelled>;
}

export interface HostDrop {
  readonly id: string;
  readonly files: readonly GrantedFile[];
  readonly directories: readonly GrantedDirectory[];
  readonly clientX: number;
  readonly clientY: number;
  readonly diagnostics: readonly Diagnostic[];
}

/**
 * Browser-host interface only.
 * Registration is scoped to an element and this app instance.
 * There is no process-global active consumer callback.
 */
export interface IHostDropAPI {
  register(
    request: { readonly element: HTMLElement },
    listener: (drop: HostDrop) => void,
  ): Subscription;
}

export interface IHostLinkAPI {
  /**
   * The host validates the URL and applies required user consent.
   * Embedded-origin requests must retain their view identity.
   *
   * Applications cannot bypass consent with an approved boolean.
   */
  open(
    request: {
      readonly url: string;
      readonly sourceView?: Ref<"embedded-view">;
    },
    options?: RequestOptions,
  ): Promise<{
    readonly outcome: "opened" | "denied" | "cancelled";
  }>;
}

export interface IHostSetupAPI {
  /**
   * Opens trusted shell-owned setup UI, if the caller can access it.
   *
   * This is navigation, not a proxy for management mutations.
   * No settings documents, secret values, or management service objects
   * are returned to the consumer app.
   *
   * Catalog observers report relevant changes after setup.
   */
  open(
    request: SetupHint,
    options?: RequestOptions,
  ): Promise<{
    readonly outcome: "closed" | "unavailable" | "denied";
  }>;
}

export interface EmbeddedDraftRequest {
  readonly view: Ref<"embedded-view">;
  readonly owner: ExecutionSubject;
  readonly session?: Ref<"session">;
  readonly text: string;
}

export interface EmbeddedViewEvents {
  /**
   * Emitted only after required host consent.
   * It requests an editable draft, not automatic submission.
   */
  onDraft(request: EmbeddedDraftRequest): void;
  onProblem(problem: SDKProblem): void;
}

export interface EmbeddedViewHandle {
  readonly view: Ref<"embedded-view">;

  updateAppearance(request: {
    readonly theme: "light" | "dark";
    readonly locale?: string;
    readonly timeZone?: string;
  }): void;

  /**
   * Removes the frame, closes the view lease, stops callbacks, and rejects
   * pending view-local waits. Already admitted Tool work may still finish.
   */
  dispose(): Promise<void>;
}

/**
 * Optional trusted browser renderer.
 *
 * It owns protocol negotiation, iframe isolation, CSP enforcement,
 * postMessage validation, request correlation, consent UI, and teardown.
 *
 * Embedded content never receives IAppSDK or IAppHost directly.
 * Consumer apps do not implement the MCP protocol router again.
 */
export interface IHostEmbeddedViewAPI {
  mount(
    request: {
      readonly container: HTMLElement;
      readonly app: Ref<"embedded-app">;
      readonly theme: "light" | "dark";
      readonly locale?: string;
      readonly initialHeight?: number;
    },
    events: EmbeddedViewEvents,
    options?: RequestOptions,
  ): Promise<EmbeddedViewHandle>;
}

export interface IAppHost {
  readonly logger: ILogger;
  readonly files?: IHostFileAPI;
  readonly drops?: IHostDropAPI;
  readonly links?: IHostLinkAPI;
  readonly setup?: IHostSetupAPI;
  readonly embeddedViews?: IHostEmbeddedViewAPI;
}
```

## Why this arrangement is different

### A run is the common execution boundary

The current public boundary largely follows the backend aggregate arrangement. The proposal follows the consumer task instead.

- A model response is a run.
- An agent task is a run.
- A standalone tool invocation is a run.
- A workflow invocation is a run.

They share admission, observation, output, cancellation, interactions, and recovery. They do not need to share an internal engine.

This also removes the need for a chess tutor or diagrammer to select an otherwise invisible “message workflow” before it can use inference.

### Sessions retain context, not the backend execution graph

A session owns history and preferences. It does not expose a nested BaseSession plus WorkflowState.

A consumer that needs details reads activities, attempts, effects, and private transcripts through dedicated interfaces. A consumer that only needs the answer reads the run output.

This preserves useful inspection without exposing program frames, resource leases, binding generations, or raw provider continuation state.

### Catalog objects are usable without management hydration

A selected tool is already a public tool selection. It does not need these conversions:

- Artifact to capability target.
- Capability target to tool plus plugin.
- Tool plus plugin to UI choice.
- UI choice back to a session artifact selection.

The same rule applies to models, skills, workspaces, and integration resources. Historical display comes from captured metadata. Current lookup is a separate operation that can report a changed or unavailable selection.

### Intent and effective configuration remain separate

This is important to retain from the better parts of the current design.

The supplied `UIModelOption.requestPatch` and submission code already distinguish authored preferences from displayed defaults. The proposal makes that distinction consistent across all domains.

- Catalog defaults are display facts.
- `InvocationPreferences` is authored intent.
- `ConfigurationReport` explains what the implementation used.
- `RunInvocation` records accepted historical facts.

A catalog refresh must not change a saved selection. A restored UI must not infer intent by comparing effective values.

### Administration is actually outside consumer apps

The current Chat “create Skill,” “fork Skill,” “register Workspace directory,” and installation-setup flows are management features, even when they appear inside a composer.

Under this proposal:

- The app can inspect and use authorized capabilities.
- The app can request that the shell open setup.
- The shell owns the management route and management dependencies.
- The app receives catalog changes, not management objects or mutation access.

Moving existing management calls behind an app method with the same administrative behavior would not establish the requested boundary.

### MCP remains supported without defining the whole SDK

MCP servers become app-visible integrations. Their tools, resources, prompts, and resource templates use the normal domain catalogs.

MCP-specific protocol names and resource URIs remain only where they are needed: the embedded-view boundary and its trusted renderer. Runtime server IDs, transport commands, installation inputs, and provider tool-name mappings stay inside the adapter.

## Coverage of the supplied Chat features

| Current consumer need                          | Proposed interface                                    |
| ---------------------------------------------- | ----------------------------------------------------- |
| Model selection and advanced parameters        | `IModelAPI`, `ModelPreferences`                       |
| Agent selection and included capabilities      | `IAgentAPI`, `IRunAPI.describe`                       |
| Tools, user options, provider web search       | `IToolAPI`, `ToolUse`, tool categories                |
| Standalone tool execution                      | `IRunAPI.start` with `ToolTarget`                     |
| Templates and instruction sources              | `IPromptAPI`, `InstructionPreferences`, `ISkillAPI`   |
| Enabled and active skills                      | `SkillUse`, `ConfigurationReport`                     |
| Workspace selection and member inspection      | `IWorkspaceAPI`, `WorkspaceUse`                       |
| Files, directories, URLs, attachment modes     | Host file grants, `IAttachmentAPI`                    |
| Durable attachment reuse during editing        | `CapturedAttachmentUse`                               |
| Integration discovery and OAuth                | `IIntegrationAPI`, `IInteractionAPI`                  |
| Session search, rename, preferences, deletion  | `ISessionAPI`                                         |
| Streaming messages, citations, media, refusals | `ITranscriptAPI`, `Content`, `IAssetAPI`              |
| Workflow business input and attachment routing | `RunInput`, `EntryInputDescription`, `AttachmentPort` |
| Workflow bindings and destination overrides    | `WorkflowSlot`, `WorkflowSlotOverride`                |
| Tool and workflow manual actions               | `IExecutionControlAPI`                                |
| Approval review and human response forms       | `IInteractionAPI`                                     |
| Staged continuation and app context            | `IContinuationAPI`, `IEmbeddedAppAPI`                 |
| Pause, stop, and automation holds              | Typed execution controls with explicit scope          |
| Attempts, effects, cleanup, child executions   | `IActivityAPI`, `RunSnapshot`                         |
| Triggers and signals                           | `IWorkflowTriggerAPI`, `IWorkflowAPI.signal`          |
| Result publication and historical reuse        | `IRunAPI.publishResult`, `prepareReuse`               |
| Embedded MCP applications                      | `IEmbeddedAppAPI`, trusted host renderer              |
| Export                                         | `ISessionAPI.export`                                  |
| Chess lessons and diagram documents            | Optional `IAppDocumentAPI`                            |

Tabs, scrolling, editor state, keyboard shortcuts, markdown rendering, and local draft preservation remain app or shared UI concerns. They do not belong in the backend contract.

## Adoption and verification

I would introduce this as a new contract version, rather than rename the existing interfaces in place.

- Implement a FlexiGPT adapter that maps the current backend to these public concepts.
- Move transport decoding and normalized execution projection out of Chat.
- Migrate Chat to the new interfaces as the first conformance consumer.
- Remove consumer imports of `managementapi`, `managementpageapi`, generated bindings, and direct backend APIs.
- Add import-boundary checks for consumer apps and the public contract package.
- Add a small second consumer, such as a structured chess-position analysis screen, before stabilizing the contract.

Some proposed guarantees may require backend work. An adapter must not pretend to provide atomic admission, durable command recovery, safe action preconditions, or coordinated batches when the backend does not support them.

The main conformance checks should cover:

- Lost acknowledgements and identical-command retries.
- Changed requests under an existing command ID.
- Stale selections and action tokens.
- Reconnect during streaming, with no lost terminal partial output.
- Transcript replacement while old work is still active.
- Approval without unintended execution.
- Cancellation without claiming that external effects were undone.
- Cross-app reference access and shared-connection isolation.
- Exact preservation of JSON `null`, `false`, `0`, arrays, and strings.
- Captured attachments surviving source-file changes.
- Historical settings remaining unchanged after catalog updates.
- Embedded views enforcing owner, integration, permission, and lifetime boundaries.

Inspected coverage was the supplied SDK declarations and supplied Chat files. No repository changes or compiler/runtime checks were performed. Verification of the FlexiGPT mapping requires its transport adapters and backend admission, persistence, observation, and authorization implementations.

The intended outcome is a small common path for app writers, with optional depth: **select capabilities, submit a run, observe normalized output, and handle explicit interactions**. Backend structure and management operations stay behind that boundary.
