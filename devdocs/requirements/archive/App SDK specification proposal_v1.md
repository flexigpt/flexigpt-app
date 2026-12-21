# App SDK specification proposal

## Design

The SDK provides a stable application contract for capability discovery, execution, context, history, user interaction, and host integration.

The public specification uses:

- Domain folders under `sdk/spec`.
- String-valued enums for states, modes, categories, and operations.
- Composition instead of interface inheritance.
- Explicit request and response records.
- Serializable data records without instance methods.
- Shared utilities for mechanical transformations.
- Backend-owned admission, authorization, configuration resolution, and execution.
- Provider implementations outside the SDK.

`JsonValue` is the only value union in this proposal. It represents JSON itself. Domain alternatives use enum-tagged records.

An enum-tagged record can represent an invalid field combination at compile time. Its comments therefore define the required fields for each enum value. SDK boundary validation must enforce these rules. For example, a committed command must contain a result, and a model target must contain a model selection.

## Organization

```text
sdk/
  spec/
    core/
      values.ts
      operations.ts
      observations.ts
    catalogs/
      catalog.ts
    content/
      content.ts
    models/
      model.ts
    agents/
      agent.ts
    tools/
      tool.ts
    skills/
      skill.ts
    context/
      context.ts
    invocation/
      configuration.ts
    workspaces/
      workspace.ts
    integrations/
      integration.ts
    attachments/
      attachment.ts
    assets/
      asset.ts
    actions/
      action.ts
    sessions/
      session.ts
      export.ts
    transcripts/
      transcript.ts
    runs/
      admission.ts
      execution.ts
      activity.ts
      continuation.ts
    interactions/
      interaction.ts
    workflows/
      workflow.ts
      trigger.ts
    embeddedapps/
      embedded_app.ts
    documents/
      document.ts
    filechanges/
      file_change.ts
    host/
      host.ts
    utilities/
      identity.ts
      json.ts
      preferences.ts
      content.ts
      markdown.ts
      diff.ts
      results.ts
    presentation/
      presentation.ts
    application/
      app_sdk.ts

  runtime/
    initialization/
    validation/
    observations/
    caching/

  utilities/
    identity/
    json/
    preferences/
    content/
    markdown/
    diff/
    results/

  presentation/
    content/
    json/
    diff/
    embeddedapps/
```

Provider packages remain outside `sdk`. They supply the domain ports during initialization.

The declaration blocks below form one complete public specification. File labels identify ownership. Cross-file imports are omitted from this declaration listing; package files use explicit type imports between these domains.

# Specification

## Core values

```ts
// sdk/spec/core/values.ts

/** JSON values retain their native meaning across the SDK boundary. */
export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonObject
  | readonly JsonValue[];

/** JSON objects contain no undefined values, functions, or transport objects. */
export interface JsonObject {
  readonly [key: string]: JsonValue;
}

/** A string map used for labels and other explicitly string-valued metadata. */
export interface StringMap {
  readonly [key: string]: string;
}

/**
 * A JSON Schema document.
 *
 * document must be a boolean schema or a schema object.
 * dialect identifies the schema vocabulary and validation semantics.
 * External references are not fetched implicitly.
 */
export interface JsonSchema {
  readonly dialect: string;
  readonly document: JsonValue;
}

/** Public reference categories. These are not backend storage kinds. */
export enum ResourceKind {
  Model = "model",
  Agent = "agent",
  Tool = "tool",
  Skill = "skill",
  Workspace = "workspace",
  Integration = "integration",
  Connection = "connection",
  Resource = "resource",
  ResourceTemplate = "resource-template",
  Prompt = "prompt",
  Workflow = "workflow",

  Session = "session",
  SessionDeletion = "session-deletion",
  Message = "message",
  Run = "run",
  Activity = "activity",
  Attempt = "attempt",
  Effect = "effect",
  ToolResult = "tool-result",
  Interaction = "interaction",
  Publication = "publication",
  Trigger = "trigger",

  Asset = "asset",
  AttachmentDraft = "attachment-draft",
  Attachment = "attachment",

  EmbeddedApp = "embedded-app",
  EmbeddedView = "embedded-view",
  AppContextUpdate = "app-context-update",

  AppDocument = "app-document",
  FileGrant = "file-grant",
  DirectoryGrant = "directory-grant",
  FileChangeReview = "file-change-review",
  FileChangeApplication = "file-change-application",

  Extension = "extension",
}

/**
 * Stable opaque identity.
 *
 * namespace identifies the issuing reference authority.
 * id is stable across reconnects within that namespace.
 *
 * References are compared through the identity utilities. Their IDs must
 * not be parsed as paths, artifact addresses, provider names, or permissions.
 */
export interface ResourceRef<K extends ResourceKind = ResourceKind> {
  readonly namespace: string;
  readonly kind: K;
  readonly id: string;
}

/** Controls whether admission can use a changed effective definition. */
export enum SelectionVersionMode {
  Current = "current",
  RequireVersion = "require-version",
}

/**
 * Authored selection of a capability.
 *
 * Current resolves the effective definition at admission.
 * RequireVersion requires expectedVersion and rejects a changed definition.
 *
 * This is a compatibility guard, not a request to execute an archived binary.
 */
export interface ResourceSelection<K extends ResourceKind = ResourceKind> {
  readonly reference: ResourceRef<K>;
  readonly versionMode: SelectionVersionMode;
  readonly expectedVersion?: string;
}

/** Historical identity and display information captured during admission. */
export interface CapturedResource<K extends ResourceKind = ResourceKind> {
  readonly reference: ResourceRef<K>;
  readonly version: string;
  readonly displayName: string;
  readonly description?: string;
}

/** A versioned application-visible value. Versions are opaque equality tokens. */
export interface VersionedValue<T> {
  readonly version: string;
  readonly value: T;
}

/** A source range in UTF-16 code units, with an exclusive end offset. */
export interface TextRange {
  readonly start: number;
  readonly end: number;
}

/** Monetary amounts use decimal strings to avoid binary rounding changes. */
export interface Money {
  readonly amount: string;
  readonly currency: string;
}

/** Public availability does not expose installation documents or credentials. */
export enum AvailabilityState {
  Available = "available",
  Unavailable = "unavailable",
  Disabled = "disabled",
  Unsupported = "unsupported",
  AuthorizationRequired = "authorization-required",
  ConfigurationRequired = "configuration-required",
}

/** Describes whether a resource can currently be used and why it cannot. */
export interface Availability {
  readonly state: AvailabilityState;
  readonly reasonCode?: string;
  readonly message?: string;
}

/** Diagnostic severity is independent of transport error severity. */
export enum DiagnosticSeverity {
  Information = "information",
  Warning = "warning",
  Error = "error",
}

/** Identifies a public request field or resource associated with a diagnostic. */
export interface DiagnosticSubject {
  /** RFC 6901 pointer into a public request value. */
  readonly inputPath?: string;
  readonly resource?: ResourceRef;
  readonly slotId?: string;
}

/** A safe, structured explanation for validation or resolution behavior. */
export interface Diagnostic {
  readonly severity: DiagnosticSeverity;
  readonly code: string;
  readonly message: string;
  readonly subject?: DiagnosticSubject;
}

/** Stable error categories that consumers can handle without provider checks. */
export enum ProblemCode {
  InvalidInput = "invalid-input",
  InvalidResponse = "invalid-response",
  NotFound = "not-found",
  Forbidden = "forbidden",
  Unsupported = "unsupported",
  Unavailable = "unavailable",
  Conflict = "conflict",
  SelectionChanged = "selection-changed",
  AuthenticationRequired = "authentication-required",
  ConfigurationRequired = "configuration-required",
  LimitExceeded = "limit-exceeded",
  CursorExpired = "cursor-expired",
  CommandExpired = "command-expired",
  Cancelled = "cancelled",
  Timeout = "timeout",
  Transport = "transport",
  Internal = "internal",
}

/** Retry advice never authorizes repetition of an uncertain external effect. */
export enum RetryAdvice {
  None = "none",
  ReadAgain = "read-again",
  RepeatSameCommand = "repeat-same-command",
}

/** Normalized failure information. Raw transport exceptions remain private. */
export interface SDKProblem {
  readonly code: ProblemCode;
  readonly message: string;
  readonly detailCode?: string;
  readonly diagnostics: readonly Diagnostic[];
  readonly retry: RetryAdvice;
  readonly traceId?: string;
}

/** Describes an explicitly advertised, versioned extension. */
export interface ExtensionDescriptor {
  readonly id: string;
  readonly version: string;
  readonly displayName: string;
  readonly inputSchema?: JsonSchema;
  readonly outputSchema?: JsonSchema;
}

/**
 * Opt-in extension data.
 *
 * The receiving operation must advertise this extension and version.
 * Unknown extensions are rejected, not silently ignored.
 */
export interface ExtensionValue {
  readonly id: string;
  readonly version: string;
  readonly value: JsonValue;
}
```

## Operations and command recovery

```ts
// sdk/spec/core/operations.ts

/** Read outcomes distinguish a failed read from an empty successful result. */
export enum ReadState {
  Succeeded = "succeeded",
  Failed = "failed",
}

/**
 * Result of a read operation.
 *
 * Succeeded requires value and excludes problem.
 * Failed requires problem and excludes value.
 *
 * Valid empty arrays, false, zero, and null are successful values.
 */
export interface ReadResult<T> {
  readonly state: ReadState;
  readonly value?: T;
  readonly problem?: SDKProblem;
}

/** Indicates whether a read can use a previously validated cached value. */
export enum ReadFreshness {
  Cached = "cached",
  Fresh = "fresh",
}

/** Identifies committed effects that a subsequent read must include. */
export interface ReadBarrier {
  readonly token: string;
}

/**
 * Options for an individual request or wait.
 *
 * Aborting a request does not cancel an already admitted execution.
 * A command with uncertain delivery remains indeterminate after local abort.
 */
export interface RequestOptions {
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
}

/**
 * Fresh revalidates the application-facing read model.
 * It does not register sources or mutate shared configuration.
 *
 * after requires read-your-writes behavior for the specified barrier.
 * The implementation must wait or fail rather than return older data.
 */
export interface ReadOptions {
  readonly request?: RequestOptions;
  readonly freshness?: ReadFreshness;
  readonly after?: ReadBarrier;
}

/** Durable command admission outcomes. */
export enum CommandState {
  Committed = "committed",
  Pending = "pending",
  Rejected = "rejected",
  Indeterminate = "indeterminate",
}

/**
 * Result of a durable mutation.
 *
 * Committed requires value and barrier. Work started by the command can
 * still be queued, running, or waiting.
 *
 * Pending means the command identity is durably recorded but admission
 * has not reached a final outcome.
 *
 * Rejected requires problem and means no requested domain change committed.
 *
 * Indeterminate requires problem and means delivery or acknowledgement was
 * lost. It is not proof of rejection.
 */
export interface CommandResult<T> {
  readonly commandId: string;
  readonly state: CommandState;
  readonly value?: T;
  readonly barrier?: ReadBarrier;
  readonly duplicate?: boolean;
  readonly problem?: SDKProblem;
  readonly retryAfterMs?: number;
}

/** The caller creates and retains the command ID before dispatch. */
export interface CommandOptions {
  readonly commandId: string;
  readonly request?: RequestOptions;
}

/** Public references affected by a command, used during recovery. */
export interface CommandEffects {
  readonly created: readonly ResourceRef[];
  readonly updated: readonly ResourceRef[];
  readonly removed: readonly ResourceRef[];
}

/** Persistent command lookup states. Missing is not a delivery guarantee. */
export enum CommandLookupState {
  Missing = "missing",
  Pending = "pending",
  Committed = "committed",
  Rejected = "rejected",
  Expired = "expired",
}

/** Recoverable command information without exposing its backend ledger record. */
export interface CommandRecord {
  readonly commandId: string;
  readonly state: CommandLookupState;
  readonly operation?: string;
  readonly recordedAt?: string;
  readonly effects?: CommandEffects;
  readonly barrier?: ReadBarrier;
  readonly problem?: SDKProblem;
}

/** Pagination input. Cursors are opaque and bound to query and caller scope. */
export interface PageRequest {
  readonly cursor?: string;
  readonly limit?: number;
}

/**
 * A stable collection page.
 *
 * A next cursor belongs to this viewVersion. A stale or expired cursor
 * fails explicitly rather than mixing incompatible collection views.
 */
export interface Page<T> {
  readonly items: readonly T[];
  readonly nextCursor?: string;
  readonly viewVersion: string;
}

/** Filters the command history visible to the bound application. */
export interface CommandQuery {
  readonly page?: PageRequest;
  readonly states?: readonly CommandLookupState[];
  readonly recordedAfter?: string;
}

/** Acknowledges a completed mutation that has no larger resource result. */
export interface OperationReceipt {
  readonly affected: readonly ResourceRef[];
}

/**
 * Command recovery contract.
 *
 * Same scope, ID, and request returns the original admission outcome.
 * Reusing an ID with different request content is rejected.
 * Duplicate lookup occurs before stale action/version checks.
 * Expired command identities are not accepted again as new work.
 *
 * This API does not automatically replay commands.
 */
export interface ICommandAPI {
  /** Reads the known outcome and affected references for one command. */
  lookup(
    request: { readonly commandId: string },
    options?: ReadOptions,
  ): Promise<ReadResult<CommandRecord>>;

  /** Lists command records for recovery and application diagnostics. */
  list(
    request?: CommandQuery,
    options?: ReadOptions,
  ): Promise<ReadResult<Page<CommandRecord>>>;
}
```

## Observations

```ts
// sdk/spec/core/observations.ts

/** Reasons for an observation ending without explicit unsubscription. */
export enum ObservationEndReason {
  ResourceRemoved = "resource-removed",
  ScopeClosed = "scope-closed",
  AccessRevoked = "access-revoked",
}

/** Controls one observation subscription. */
export interface ObserveOptions {
  readonly signal?: AbortSignal;
}

/**
 * Complete normalized snapshot.
 *
 * resynchronized is true for the initial snapshot and after gap recovery.
 * cursor is an observation position, not an entity mutation version.
 */
export interface ObservedValue<T> {
  readonly value: T;
  readonly cursor: string;
  readonly observedAt: string;
  readonly resynchronized: boolean;
}

/**
 * Receives ordered, complete snapshots.
 *
 * Implementations suppress stale read responses and recover event gaps.
 * Intermediate streaming snapshots may be coalesced.
 * Terminal partial/final content must remain available.
 *
 * Errors do not imply deletion. No callback occurs synchronously before
 * the observe operation returns its subscription.
 */
export interface Observer<T> {
  next(value: ObservedValue<T>): void;
  error(problem: SDKProblem): void;
  complete?(reason: ObservationEndReason): void;
}

/** A local subscription handle, not a persisted domain object. */
export interface Subscription {
  /**
   * Idempotent. No callbacks occur after this returns.
   * Unsubscription never executes, continues, or cancels admitted work.
   */
  unsubscribe(): void;
}
```

## Catalog composition

```ts
// sdk/spec/catalogs/catalog.ts

/** Controls inclusion of currently unusable catalog entries. */
export enum CatalogAvailabilityFilter {
  Available = "available",
  AllVisible = "all-visible",
}

/** Optional display grouping without plugin or storage ownership semantics. */
export interface CatalogGroup {
  readonly id: string;
  readonly displayName: string;
}

/** Common consumer-facing description of an executable or readable resource. */
export interface CatalogDescriptor<K extends ResourceKind> {
  readonly reference: ResourceRef<K>;
  readonly version: string;
  readonly displayName: string;
  readonly description?: string;
  readonly tags: readonly string[];
  readonly groups: readonly CatalogGroup[];
  readonly availability: Availability;
}

/** Common catalog filtering. Domain requests compose this record. */
export interface CatalogQuery {
  readonly page?: PageRequest;
  readonly search?: string;
  readonly tags?: readonly string[];
  readonly groupId?: string;
  readonly availability?: CatalogAvailabilityFilter;
}

/** A catalog revision used for invalidation, not execution authorization. */
export interface CatalogVersion {
  readonly version: string;
}

/** Outcome of comparing a retained selection with the effective catalog. */
export enum SelectionResolutionState {
  Resolved = "resolved",
  Changed = "changed",
  Unavailable = "unavailable",
}

/**
 * Preserves the original selection while supplying current information.
 *
 * Resolved and Changed require current.
 * Unavailable requires problem.
 * No outcome rewrites requested.
 */
export interface SelectionResolution<K extends ResourceKind, TDetails> {
  readonly requested: ResourceSelection<K>;
  readonly state: SelectionResolutionState;
  readonly current?: TDetails;
  readonly problem?: SDKProblem;
}

/** Indicates whether an application default currently exists. */
export enum DefaultSelectionState {
  Selected = "selected",
  None = "none",
}

/** An informational default, not an instruction to persist it as user intent. */
export interface DefaultSelection<K extends ResourceKind> {
  readonly state: DefaultSelectionState;
  readonly selection?: ResourceSelection<K>;
  readonly message?: string;
}

/**
 * Composable read-only catalog port.
 *
 * TQuery, TSummary, and TDetails are explicit named domain records.
 * No domain API inherits this interface.
 */
export interface ICatalogAPI<
  K extends ResourceKind,
  TQuery,
  TSummary,
  TDetails,
> {
  /** Lists visible entries. A successful empty page is valid. */
  list(
    request?: TQuery,
    options?: ReadOptions,
  ): Promise<ReadResult<Page<TSummary>>>;

  /** Reads the current authorized details of one resource. */
  get(
    request: { readonly reference: ResourceRef<K> },
    options?: ReadOptions,
  ): Promise<ReadResult<TDetails>>;

  /**
   * Returns one result per requested selection, in request order.
   * Missing and changed selections are never silently discarded.
   */
  resolve(
    request: { readonly selections: readonly ResourceSelection<K>[] },
    options?: ReadOptions,
  ): Promise<ReadResult<readonly SelectionResolution<K, TDetails>[]>>;

  /** Observes catalog invalidation without requiring a page-specific API. */
  observeChanges(
    observer: Observer<CatalogVersion>,
    options?: ObserveOptions,
  ): Subscription;
}
```

## Normalized content

```ts
// sdk/spec/content/content.ts

/** Content categories understood by shared application renderers. */
export enum ContentKind {
  Text = "text",
  Media = "media",
  JSON = "json",
  Link = "link",
  Refusal = "refusal",
  Reasoning = "reasoning",
  EmbeddedApp = "embedded-app",
  Extension = "extension",
}

/** Text format does not select a provider request format. */
export enum TextFormat {
  Plain = "plain",
  Markdown = "markdown",
}

/** Portable input/output modalities. */
export enum Modality {
  Text = "text",
  Image = "image",
  File = "file",
  Audio = "audio",
  Video = "video",
}

/** Citation targets use public URLs or SDK resource identities. */
export enum CitationSourceKind {
  URL = "url",
  Resource = "resource",
}

/** Citation metadata attached to the text whose offsets it describes. */
export interface Citation {
  readonly kind: CitationSourceKind;
  readonly title?: string;
  readonly url?: string;
  readonly resource?: ResourceRef<ResourceKind.Resource>;
  readonly range?: TextRange;
  readonly quotedText?: string;
}

/** Text, including provider-normalized citation positions. */
export interface TextContent {
  readonly text: string;
  readonly format: TextFormat;
  readonly citations: readonly Citation[];
}

/** Binary or generated media stored behind an authorized asset reference. */
export interface MediaContent {
  readonly modality: Modality;
  readonly asset: ResourceRef<ResourceKind.Asset>;
  readonly displayName: string;
  readonly mediaType: string;
  readonly description?: string;
}

/** Structured content retains exact JSON value semantics. */
export interface JSONContent {
  readonly value: JsonValue;
  readonly schema?: JsonSchema;
}

/** A link is display data. Opening it remains a host operation. */
export interface LinkContent {
  readonly url: string;
  readonly title?: string;
  readonly description?: string;
}

/** A refusal is a content result, not a transport failure. */
export interface RefusalContent {
  readonly message: string;
}

/** Only explicitly user-visible provider reasoning content is exposed. */
export enum ReasoningContentForm {
  Summary = "summary",
  ProviderVisible = "provider-visible",
}

/** Provider continuation tokens and hidden reasoning state are excluded. */
export interface ReasoningContent {
  readonly form: ReasoningContentForm;
  readonly text: string;
}

/** Identifies an embedded application without exposing its protocol routing. */
export interface EmbeddedAppContent {
  readonly app: ResourceRef<ResourceKind.EmbeddedApp>;
  readonly displayName: string;
  readonly fallbackText?: string;
}

/** Unknown optional presentation features require a safe text fallback. */
export interface ExtensionContent {
  readonly extension: ExtensionValue;
  readonly fallbackText: string;
}

/**
 * Enum-tagged content record.
 *
 * Exactly the payload corresponding to kind must be present.
 * id remains stable while a streaming block grows and after it settles.
 *
 * Input operations validate permitted content kinds. A caller cannot create
 * authoritative Tool results or embedded-app provenance with content fields.
 */
export interface ContentBlock {
  readonly id: string;
  readonly kind: ContentKind;
  readonly text?: TextContent;
  readonly media?: MediaContent;
  readonly json?: JSONContent;
  readonly link?: LinkContent;
  readonly refusal?: RefusalContent;
  readonly reasoning?: ReasoningContent;
  readonly embeddedApp?: EmbeddedAppContent;
  readonly extension?: ExtensionContent;
}

/** Ordered content blocks. Consumers do not decode provider output unions. */
export interface Content {
  readonly blocks: readonly ContentBlock[];
}

/** Roles permitted in an app-supplied prompt message sequence. */
export enum InputMessageRole {
  User = "user",
  Assistant = "assistant",
}

/**
 * App-supplied prompt message.
 *
 * Instruction authority is supplied through invocation preferences.
 * These records do not claim to be previously accepted transcript messages.
 */
export interface InputMessage {
  readonly role: InputMessageRole;
  readonly content: Content;
}

/** Indicates whether source text has been reduced for authorized display. */
export enum SourceVisibility {
  Complete = "complete",
  Redacted = "redacted",
}

/** Readable source text, not an editable backend storage document. */
export interface SourceDocument {
  readonly mediaType: string;
  readonly suggestedFileName: string;
  readonly text: string;
  readonly version: string;
  readonly visibility: SourceVisibility;
}
```

## Models

```ts
// sdk/spec/models/model.ts

/** Portable reasoning controls. Provider-specific controls use extensions. */
export enum ReasoningMode {
  Automatic = "automatic",
  Disabled = "disabled",
  Effort = "effort",
  TokenBudget = "token-budget",
}

/** Effort values are usable only when advertised by the selected model. */
export enum ReasoningEffort {
  Minimal = "minimal",
  Low = "low",
  Medium = "medium",
  High = "high",
  ExtraHigh = "extra-high",
  Maximum = "maximum",
}

/** Controls user-visible reasoning summaries where supported. */
export enum ReasoningSummaryMode {
  Automatic = "automatic",
  None = "none",
  Concise = "concise",
  Detailed = "detailed",
}

/**
 * Effort requires effort. TokenBudget requires tokens.
 * Other modes exclude both fields.
 */
export interface ReasoningSettings {
  readonly mode: ReasoningMode;
  readonly effort?: ReasoningEffort;
  readonly tokens?: number;
  readonly summary?: ReasoningSummaryMode;
}

/** Portable structured-output choices. */
export enum OutputFormatKind {
  Text = "text",
  JSON = "json",
  JSONSchema = "json-schema",
}

/** Required validation must complete before successful structured output. */
export enum OutputEnforcement {
  Validate = "validate",
  BestEffort = "best-effort",
}

/** Schema-backed output configuration. */
export interface SchemaOutputSettings {
  readonly name: string;
  readonly description?: string;
  readonly schema: JsonSchema;
  readonly enforcement: OutputEnforcement;
}

/** JSONSchema requires schemaSettings. Other kinds exclude it. */
export interface OutputFormatSettings {
  readonly kind: OutputFormatKind;
  readonly schemaSettings?: SchemaOutputSettings;
}

/** Portable output-detail preferences. */
export enum OutputVerbosity {
  Low = "low",
  Medium = "medium",
  High = "high",
  ExtraHigh = "extra-high",
  Maximum = "maximum",
}

/** Explicit cache behavior, subject to advertised model support. */
export enum CacheMode {
  Disabled = "disabled",
  Allowed = "allowed",
}

/** Cache controls do not expose provider cache-control placement rules. */
export interface CacheSettings {
  readonly mode: CacheMode;
  readonly maxRetentionMs?: number;
  readonly key?: string;
}

/** Selects incremental or complete output when supported. */
export enum OutputDelivery {
  Incremental = "incremental",
  Complete = "complete",
}

/** Effective or explicitly supplied model settings. */
export interface ModelSettings {
  readonly temperature?: number;
  readonly maxInputTokens?: number;
  readonly maxOutputTokens?: number;
  readonly timeoutMs?: number;
  readonly stopSequences?: readonly string[];
  readonly reasoning?: ReasoningSettings;
  readonly outputFormat?: OutputFormatSettings;
  readonly verbosity?: OutputVerbosity;
  readonly cache?: CacheSettings;
  readonly delivery?: OutputDelivery;
  readonly extensions?: readonly ExtensionValue[];
}

/** Capability constraints replace provider-name and SDK-type conditionals. */
export interface ModelCapabilities {
  readonly inputModalities: readonly Modality[];
  readonly outputModalities: readonly Modality[];
  readonly modelToolCalls: boolean;
  readonly parallelToolCalls: boolean;
  readonly incrementalOutput: boolean;
  readonly outputFormats: readonly OutputFormatKind[];

  /**
   * Validates ModelSettings, including ranges and combinations.
   * Examples include temperature limits and reasoning/temperature exclusions.
   */
  readonly settingsSchema: JsonSchema;
  readonly extensions: readonly ExtensionDescriptor[];
}

/** Lightweight model selection data. */
export interface ModelSummary {
  readonly resource: CatalogDescriptor<ResourceKind.Model>;
  readonly inputModalities: readonly Modality[];
  readonly outputModalities: readonly Modality[];
}

/** Details compose the summary; no conversion helper is needed to recover it. */
export interface ModelDetails {
  readonly summary: ModelSummary;
  readonly capabilities: ModelCapabilities;

  /** Display only. This is not a user-authored request patch. */
  readonly defaultSettings: ModelSettings;
}

/** Backend-evaluated model compatibility requirements. */
export interface ModelRequirements {
  readonly inputModalities?: readonly Modality[];
  readonly outputModalities?: readonly Modality[];
  readonly toolCalls?: boolean;
  readonly schemaOutput?: boolean;
}

/** Combines common discovery filters with model-specific requirements. */
export interface ModelQuery {
  readonly catalog?: CatalogQuery;
  readonly requirements?: ModelRequirements;
}

/** Application-visible model discovery and defaults. */
export interface IModelAPI {
  readonly catalog: ICatalogAPI<
    ResourceKind.Model,
    ModelQuery,
    ModelSummary,
    ModelDetails
  >;

  /**
   * Reads the application default for display.
   * Apps do not persist this value merely to implement inheritance.
   */
  getDefault(
    options?: ReadOptions,
  ): Promise<ReadResult<DefaultSelection<ResourceKind.Model>>>;
}
```

## Invocation configuration

```ts
// sdk/spec/invocation/configuration.ts

/** Explicit preference intent. Omission also means inheritance. */
export enum PreferenceMode {
  Inherit = "inherit",
  Set = "set",
  Clear = "clear",
}

/**
 * Set requires value. Inherit and Clear exclude value.
 *
 * Clear suppresses an inherited application setting. It does not remove
 * mandatory policy or guarantee removal of an intrinsic provider default.
 */
export interface ValuePreference<T> {
  readonly mode: PreferenceMode;
  readonly value?: T;
}

/** Defines the baseline used before explicit collection changes. */
export enum CollectionBase {
  Inherit = "inherit",
  Empty = "empty",
}

/**
 * Selection changes for one resource category.
 *
 * include replaces a matching inherited use or appends a new use.
 * exclude removes matching inherited uses.
 * The two sets must be disjoint. New inclusions retain request order.
 *
 * TUse is an explicit domain record, not a mapped or derived type.
 */
export interface ResourceCollectionPreferences<K extends ResourceKind, TUse> {
  readonly base: CollectionBase;
  readonly include: readonly TUse[];
  readonly exclude: readonly ResourceRef<K>[];
}

/** Instruction content can be inline or materialized from a public resource. */
export enum InstructionSourceKind {
  Text = "text",
  Resource = "resource",
  Prompt = "prompt",
}

/**
 * Exactly the payload corresponding to kind is required.
 * id is an app-visible instruction identity, not an artifact address.
 */
export interface InstructionUse {
  readonly id: string;
  readonly kind: InstructionSourceKind;
  readonly displayName?: string;
  readonly text?: string;
  readonly resource?: ResourceSelection<ResourceKind.Resource>;
  readonly prompt?: ResourceSelection<ResourceKind.Prompt>;
  readonly arguments?: JsonObject;
}

/** Authored instruction changes, including model-default instruction use. */
export interface InstructionPreferences {
  readonly base: CollectionBase;
  readonly include: readonly InstructionUse[];
  readonly exclude: readonly string[];
  readonly modelDefaults?: ValuePreference<boolean>;
}

/** Placement of selected contextual material. */
export enum ContextPlacement {
  Instructions = "instructions",
  Reference = "reference",
}

/** A resource selected for inference context. */
export interface ContextUse {
  readonly resource: ResourceSelection<ResourceKind.Resource>;
  readonly placement: ContextPlacement;
}

/** Scheduling and permission are separate controls. */
export enum ToolScheduling {
  Manual = "manual",
  Automatic = "automatic",
}

/** An app can request stricter approval, not grant a broader shared policy. */
export enum ToolApprovalPreference {
  FollowPolicy = "follow-policy",
  RequireApproval = "require-approval",
}

/** User-authored Tool selection and options. */
export interface ToolUse {
  readonly tool: ResourceSelection<ResourceKind.Tool>;
  readonly options?: JsonValue;
  readonly scheduling?: ToolScheduling;
  readonly approval?: ToolApprovalPreference;
}

/** A Skill's availability, active lifecycle, and text-only use are distinct. */
export enum SkillUseMode {
  Available = "available",
  Active = "active",
  Instructions = "instructions",
}

/** User-authored Skill use. It does not modify the Skill definition. */
export interface SkillUse {
  readonly skill: ResourceSelection<ResourceKind.Skill>;
  readonly mode: SkillUseMode;
  readonly arguments?: JsonObject;
}

/** Controls the integration Tool set exposed to a model. */
export enum IntegrationToolExposure {
  None = "none",
  AllEligible = "all-eligible",
  Selected = "selected",
}

/**
 * Selected requires selectedTools.
 * AllEligible captures the eligible discovery set at admission.
 * expectedCatalogVersion can reject a changed discovery set.
 */
export interface IntegrationUse {
  readonly integration: ResourceSelection<ResourceKind.Integration>;
  readonly includeInstructions?: boolean;
  readonly toolExposure: IntegrationToolExposure;
  readonly selectedTools?: readonly ToolUse[];
  readonly expectedCatalogVersion?: string;
}

/** Optional changes to one selected Workspace's contributions. */
export interface WorkspaceUse {
  readonly workspace: ResourceSelection<ResourceKind.Workspace>;
  readonly context?: ResourceCollectionPreferences<
    ResourceKind.Resource,
    ContextUse
  >;
  readonly skills?: ResourceCollectionPreferences<ResourceKind.Skill, SkillUse>;
  readonly integrations?: ResourceCollectionPreferences<
    ResourceKind.Integration,
    IntegrationUse
  >;
}

/** Model settings retain explicit authored intent separately from defaults. */
export interface ModelPreferences {
  readonly temperature?: ValuePreference<number>;
  readonly maxInputTokens?: ValuePreference<number>;
  readonly maxOutputTokens?: ValuePreference<number>;
  readonly timeoutMs?: ValuePreference<number>;
  readonly stopSequences?: ValuePreference<readonly string[]>;
  readonly reasoning?: ValuePreference<ReasoningSettings>;
  readonly outputFormat?: ValuePreference<OutputFormatSettings>;
  readonly verbosity?: ValuePreference<OutputVerbosity>;
  readonly cache?: ValuePreference<CacheSettings>;
  readonly delivery?: ValuePreference<OutputDelivery>;
  readonly extensions?: readonly ExtensionValue[];
}

/** History is a context preference, not a model property. */
export enum HistoryMode {
  All = "all",
  None = "none",
  RecentUserTurns = "recent-user-turns",
}

/** RecentUserTurns requires a nonnegative count. */
export interface HistoryPreferences {
  readonly mode: HistoryMode;
  readonly count?: number;
}

/**
 * One authored configuration record is used for Session defaults, a Run,
 * a Workflow slot, and a continuation.
 *
 * Resolution applies target baseline, Session preferences, Run preferences,
 * and slot preferences in that order. Policy constrains every layer.
 *
 * Fixed target settings reject incompatible overrides instead of silently
 * ignoring them.
 */
export interface InvocationPreferences {
  readonly model?: ValuePreference<ResourceSelection<ResourceKind.Model>>;
  readonly modelSettings?: ModelPreferences;
  readonly workspace?: ValuePreference<WorkspaceUse>;
  readonly history?: ValuePreference<HistoryPreferences>;

  readonly instructions?: InstructionPreferences;
  readonly context?: ResourceCollectionPreferences<
    ResourceKind.Resource,
    ContextUse
  >;
  readonly tools?: ResourceCollectionPreferences<ResourceKind.Tool, ToolUse>;
  readonly skills?: ResourceCollectionPreferences<ResourceKind.Skill, SkillUse>;
  readonly integrations?: ResourceCollectionPreferences<
    ResourceKind.Integration,
    IntegrationUse
  >;
}

/** Public contribution categories shared by explanation and inspection. */
export enum ContributionCategory {
  Model = "model",
  Instructions = "instructions",
  Context = "context",
  Tool = "tool",
  Skill = "skill",
  Integration = "integration",
  Attachment = "attachment",
}

/** Origin of an effective configuration contribution. */
export enum ConfigurationLayer {
  Application = "application",
  Target = "target",
  Model = "model",
  Agent = "agent",
  Workspace = "workspace",
  Session = "session",
  Run = "run",
  Slot = "slot",
}

/** Describes the source of a contribution without exposing storage topology. */
export interface ContributionSource {
  readonly layer: ConfigurationLayer;
  readonly resource?: CapturedResource;
  readonly slotId?: string;
}

/** Outcome of resolving a selected contribution. */
export enum ContributionState {
  Included = "included",
  Excluded = "excluded",
  Unavailable = "unavailable",
  Blocked = "blocked",
  Changed = "changed",
  Truncated = "truncated",
}

/** Captured Skill execution facts for inspection. */
export interface SkillResolutionFacts {
  readonly enabled: boolean;
  readonly active: boolean;
  readonly sessionAvailable: boolean;
}

/** Captured contextual-material usage. Locations are display-only. */
export interface ContextResolutionFacts {
  readonly originalBytes?: number;
  readonly includedBytes?: number;
  readonly displayLocations: readonly string[];
}

/** Captured integration contributions use normal public resource identities. */
export interface IntegrationResolutionFacts {
  readonly instructionsIncluded: boolean;
  readonly tools: readonly CapturedResource<ResourceKind.Tool>[];
  readonly resources: readonly CapturedResource<ResourceKind.Resource>[];
  readonly prompts: readonly CapturedResource<ResourceKind.Prompt>[];
}

/** A normalized resolution entry; category controls applicable detail fields. */
export interface ResolvedContribution {
  readonly id: string;
  readonly category: ContributionCategory;
  readonly displayName: string;
  readonly description?: string;
  readonly source: ContributionSource;
  readonly state: ContributionState;
  readonly requested?: ResourceSelection;
  readonly used?: CapturedResource;
  readonly reason?: string;
  readonly skill?: SkillResolutionFacts;
  readonly context?: ContextResolutionFacts;
  readonly integration?: IntegrationResolutionFacts;
}

/** Authorized instruction text used for preview or historical inspection. */
export interface ResolvedInstruction {
  readonly id: string;
  readonly displayName: string;
  readonly source: ContributionSource;
  readonly text?: string;
  readonly visibility: SourceVisibility;
}

/**
 * Backend-authored explanation of effective configuration.
 * Consumers never convert this record back into authored preferences.
 */
export interface ConfigurationReport {
  readonly ready: boolean;
  readonly model?: CapturedResource<ResourceKind.Model>;
  readonly modelSettings?: ModelSettings;
  readonly history?: HistoryPreferences;
  readonly instructions: readonly ResolvedInstruction[];
  readonly contributions: readonly ResolvedContribution[];
  readonly diagnostics: readonly Diagnostic[];
}

/** A declared capability relationship, including unavailable relationships. */
export interface DeclaredContribution {
  readonly id: string;
  readonly category: ContributionCategory;
  readonly displayName: string;
  readonly description?: string;
  readonly required: boolean;
  readonly selection?: ResourceSelection;
  readonly availability: Availability;
  readonly skillUse?: SkillUseMode;
}
```

## Agents, tools, and skills

```ts
// sdk/spec/agents/agent.ts

/** Lightweight selectable Agent information. */
export interface AgentSummary {
  readonly resource: CatalogDescriptor<ResourceKind.Agent>;
  readonly inputSchema?: JsonSchema;
  readonly outputSchema?: JsonSchema;
}

/** Agent details contain consumer capabilities, not import or plugin records. */
export interface AgentDetails {
  readonly summary: AgentSummary;
  readonly contributions: readonly DeclaredContribution[];
  readonly diagnostics: readonly Diagnostic[];
}

/** Agent discovery filters. */
export interface AgentQuery {
  readonly catalog?: CatalogQuery;
}

/** Reads usable Agents and their effective capability declarations. */
export interface IAgentAPI {
  readonly catalog: ICatalogAPI<
    ResourceKind.Agent,
    AgentQuery,
    AgentSummary,
    AgentDetails
  >;

  /** Reads the default Agent visible to this app scope. */
  getDefault(
    options?: ReadOptions,
  ): Promise<ReadResult<DefaultSelection<ResourceKind.Agent>>>;
}

// sdk/spec/tools/tool.ts

/** Execution location is semantic; implementation language is not exposed. */
export enum ToolExecutionKind {
  Runtime = "runtime",
  ModelProvider = "model-provider",
}

/** Standard categories support common controls without provider-name checks. */
export enum ToolCategory {
  General = "general",
  WebSearch = "web-search",
  Extension = "extension",
}

/** Risk labels are informative; authorization remains backend-owned. */
export enum ToolRisk {
  Unknown = "unknown",
  Read = "read",
  Write = "write",
  Destructive = "destructive",
  OpenWorld = "open-world",
}

/** Describes the intended use when querying compatible Tools. */
export enum ToolQueryUse {
  Any = "any",
  Standalone = "standalone",
  ModelExposure = "model-exposure",
}

/** Lightweight Tool information suitable for selection controls. */
export interface ToolSummary {
  readonly resource: CatalogDescriptor<ResourceKind.Tool>;
  readonly categories: readonly ToolCategory[];
  readonly extensionCategories: readonly string[];
  readonly integration?: ResourceRef<ResourceKind.Integration>;
  readonly execution: ToolExecutionKind;
  readonly standaloneInvocation: boolean;
  readonly modelExposure: boolean;
}

/** Actual invocation arguments and retained user options have separate schemas. */
export interface ToolDetails {
  readonly summary: ToolSummary;
  readonly argumentsSchema: JsonSchema;
  readonly optionsSchema?: JsonSchema;
  readonly outputSchema?: JsonSchema;
  readonly schedulingModes: readonly ToolScheduling[];
  readonly risk: ToolRisk;
  readonly approvalRequired: boolean;
}

/** Tool compatibility is resolved by the provider, not by UI heuristics. */
export interface ToolQuery {
  readonly catalog?: CatalogQuery;
  readonly integration?: ResourceRef<ResourceKind.Integration>;
  readonly categories?: readonly ToolCategory[];
  readonly use?: ToolQueryUse;
  readonly model?: ResourceSelection<ResourceKind.Model>;
}

/**
 * Tool discovery.
 *
 * Standalone execution uses runs.start with a Tool target.
 * Model-requested calls are inspected as activities.
 */
export interface IToolAPI {
  readonly catalog: ICatalogAPI<
    ResourceKind.Tool,
    ToolQuery,
    ToolSummary,
    ToolDetails
  >;
}

// sdk/spec/skills/skill.ts

/** Optional runtime activity filter for app-visible Skills. */
export enum SkillActivityFilter {
  Any = "any",
  Active = "active",
  Inactive = "inactive",
}

/** Selectable Skill metadata and its optional renderable prompt entries. */
export interface SkillSummary {
  readonly resource: CatalogDescriptor<ResourceKind.Skill>;
  readonly supportedUses: readonly SkillUseMode[];
  readonly argumentsSchema?: JsonSchema;
  readonly hasResources: boolean;
  readonly messageTemplate?: ResourceSelection<ResourceKind.Prompt>;
  readonly instructionTemplate?: ResourceSelection<ResourceKind.Prompt>;
}

/** Additional Skill facts needed by consumer controls. */
export interface SkillDetails {
  readonly summary: SkillSummary;
  readonly canActivateWithoutArguments: boolean;
  readonly diagnostics: readonly Diagnostic[];
}

/** Filters Skills without exposing runtime provider locations or source roots. */
export interface SkillQuery {
  readonly catalog?: CatalogQuery;
  readonly use?: SkillUseMode;
  readonly session?: ResourceRef<ResourceKind.Session>;
  readonly run?: ResourceRef<ResourceKind.Run>;
  readonly activity?: SkillActivityFilter;
}

/** One explicit Skill rendering request. */
export interface SkillRenderItem {
  readonly skill: ResourceSelection<ResourceKind.Skill>;
  readonly arguments?: JsonObject;
}

/** Rendered source text retains its captured Skill identity. */
export interface RenderedSkillInstruction {
  readonly skill: CapturedResource<ResourceKind.Skill>;
  readonly text: string;
  readonly tags: readonly string[];
}

/** Batch rendering preserves source order and supplies a combined preview. */
export interface SkillInstructionRendering {
  readonly sources: readonly RenderedSkillInstruction[];
  readonly combinedText: string;
  readonly diagnostics: readonly Diagnostic[];
}

/** Skill inspection and pure rendering, separate from runtime activation. */
export interface ISkillAPI {
  readonly catalog: ICatalogAPI<
    ResourceKind.Skill,
    SkillQuery,
    SkillSummary,
    SkillDetails
  >;

  /** Lists authorized resource references instead of native resource paths. */
  listResources(
    request: {
      readonly skill: ResourceSelection<ResourceKind.Skill>;
      readonly page?: PageRequest;
    },
    options?: ReadOptions,
  ): Promise<ReadResult<Page<ResourceSummary>>>;

  /** Reads authorized source text for inspection, copy, or download. */
  readSource(
    request: { readonly skill: ResourceSelection<ResourceKind.Skill> },
    options?: ReadOptions,
  ): Promise<ReadResult<SourceDocument>>;

  /**
   * Renders instructions without enabling or activating a Skill.
   * Runtime inclusion remains explicit InvocationPreferences intent.
   */
  renderInstructions(
    request: { readonly items: readonly SkillRenderItem[] },
    options?: ReadOptions,
  ): Promise<ReadResult<SkillInstructionRendering>>;
}
```

## Context resources and templates

```ts
// sdk/spec/context/context.ts

/** A resource can represent text, a repository item, or remote integration data. */
export interface ResourceSummary {
  readonly resource: CatalogDescriptor<ResourceKind.Resource>;
  readonly mediaType?: string;
  readonly sizeBytes?: number;
  readonly integration?: ResourceRef<ResourceKind.Integration>;
  readonly defaultPlacement: ContextPlacement;
}

/** Current resource-read capabilities. */
export interface ResourceDetails {
  readonly summary: ResourceSummary;
  readonly readable: boolean;
}

/** Resource discovery can be restricted to an integration or Workspace. */
export interface ResourceQuery {
  readonly catalog?: CatalogQuery;
  readonly integration?: ResourceRef<ResourceKind.Integration>;
  readonly workspace?: ResourceRef<ResourceKind.Workspace>;
  readonly mediaTypes?: readonly string[];
}

/** Materialized resource content and its captured version. */
export interface ResourceMaterialization {
  readonly resource: CapturedResource<ResourceKind.Resource>;
  readonly content: Content;
  readonly truncated: boolean;
  readonly diagnostics: readonly Diagnostic[];
}

/** Reads app-authorized contextual resources. */
export interface IResourceAPI {
  readonly catalog: ICatalogAPI<
    ResourceKind.Resource,
    ResourceQuery,
    ResourceSummary,
    ResourceDetails
  >;

  /** Materializes the requested version within authorization and size limits. */
  read(
    request: {
      readonly resource: ResourceSelection<ResourceKind.Resource>;
      readonly maxBytes?: number;
    },
    options?: ReadOptions,
  ): Promise<ReadResult<ResourceMaterialization>>;
}

/** Prompt templates include integration prompts and Skill message templates. */
export interface PromptSummary {
  readonly resource: CatalogDescriptor<ResourceKind.Prompt>;
  readonly argumentsSchema: JsonSchema;
  readonly integration?: ResourceRef<ResourceKind.Integration>;
  readonly originSkill?: ResourceRef<ResourceKind.Skill>;
}

/** Declares optional prompt inspection and completion features. */
export interface PromptDetails {
  readonly summary: PromptSummary;
  readonly argumentCompletion: boolean;
  readonly sourceReadable: boolean;
  readonly resourceSuggestions: boolean;
}

/** Prompt discovery filters. */
export interface PromptQuery {
  readonly catalog?: CatalogQuery;
  readonly integration?: ResourceRef<ResourceKind.Integration>;
  readonly originSkill?: ResourceRef<ResourceKind.Skill>;
}

/** A rendered instruction segment returned by a template. */
export interface RenderedPromptInstruction {
  readonly displayName: string;
  readonly text: string;
}

/**
 * Rendering is a read and does not execute work or activate Skills.
 * Suggested resources are not automatically attached.
 */
export interface PromptRendering {
  readonly prompt: CapturedResource<ResourceKind.Prompt>;
  readonly messages: readonly InputMessage[];
  readonly instructions: readonly RenderedPromptInstruction[];
  readonly suggestedResources: readonly ResourceSummary[];
  readonly originSkill?: CapturedResource<ResourceKind.Skill>;
  readonly diagnostics: readonly Diagnostic[];
}

/** Argument completions are suggestions, not validation or authorization. */
export interface ArgumentCompletions {
  readonly values: readonly string[];
  readonly total?: number;
  readonly hasMore: boolean;
}

/** Prompt materialization and completion. */
export interface IPromptAPI {
  readonly catalog: ICatalogAPI<
    ResourceKind.Prompt,
    PromptQuery,
    PromptSummary,
    PromptDetails
  >;

  /** Renders a prompt. Session context is optional; empty IDs are invalid. */
  render(
    request: {
      readonly prompt: ResourceSelection<ResourceKind.Prompt>;
      readonly arguments?: JsonObject;
      readonly session?: ResourceRef<ResourceKind.Session>;
    },
    options?: ReadOptions,
  ): Promise<ReadResult<PromptRendering>>;

  /** Completes one argument using the supplied current argument context. */
  completeArgument(
    request: {
      readonly prompt: ResourceSelection<ResourceKind.Prompt>;
      readonly argument: string;
      readonly prefix: string;
      readonly arguments?: JsonObject;
    },
    options?: ReadOptions,
  ): Promise<ReadResult<ArgumentCompletions>>;

  /** Reads the authorized unrendered source when the capability permits it. */
  readSource(
    request: { readonly prompt: ResourceSelection<ResourceKind.Prompt> },
    options?: ReadOptions,
  ): Promise<ReadResult<SourceDocument>>;
}

/** A parameterized resource address resolved by the implementation. */
export interface ResourceTemplateSummary {
  readonly resource: CatalogDescriptor<ResourceKind.ResourceTemplate>;
  readonly argumentsSchema: JsonSchema;
  readonly integration?: ResourceRef<ResourceKind.Integration>;
  readonly mediaType?: string;
  readonly argumentCompletion: boolean;
}

/** Resource-template details compose the summary. */
export interface ResourceTemplateDetails {
  readonly summary: ResourceTemplateSummary;
}

/** Resource-template discovery filters. */
export interface ResourceTemplateQuery {
  readonly catalog?: CatalogQuery;
  readonly integration?: ResourceRef<ResourceKind.Integration>;
}

/** Resource expansion avoids caller-built provider URIs. */
export interface IResourceTemplateAPI {
  readonly catalog: ICatalogAPI<
    ResourceKind.ResourceTemplate,
    ResourceTemplateQuery,
    ResourceTemplateSummary,
    ResourceTemplateDetails
  >;

  /** Resolves arguments into an authorized resource reference. */
  expand(
    request: {
      readonly template: ResourceSelection<ResourceKind.ResourceTemplate>;
      readonly arguments: JsonObject;
    },
    options?: ReadOptions,
  ): Promise<ReadResult<ResourceSummary>>;

  /** Completes one resource-template argument. */
  completeArgument(
    request: {
      readonly template: ResourceSelection<ResourceKind.ResourceTemplate>;
      readonly argument: string;
      readonly prefix: string;
      readonly arguments?: JsonObject;
    },
    options?: ReadOptions,
  ): Promise<ReadResult<ArgumentCompletions>>;
}

/** Composed context domain. */
export interface IContextAPI {
  readonly resources: IResourceAPI;
  readonly prompts: IPromptAPI;
  readonly resourceTemplates: IResourceTemplateAPI;
}
```

## Workspaces and integrations

```ts
// sdk/spec/workspaces/workspace.ts

/** Consumer-visible Workspace information, independent of directory storage. */
export interface WorkspaceSummary {
  readonly resource: CatalogDescriptor<ResourceKind.Workspace>;
  readonly memberCount: number;
  readonly sourceLabel?: string;
}

/** Workspace details contain availability diagnostics, not directory records. */
export interface WorkspaceDetails {
  readonly summary: WorkspaceSummary;
  readonly sourceReadable: boolean;
  readonly diagnostics: readonly Diagnostic[];
}

/** Workspace discovery filters. */
export interface WorkspaceQuery {
  readonly catalog?: CatalogQuery;
}

/** One selectable Workspace contribution. */
export interface WorkspaceMember {
  readonly id: string;
  readonly contribution: DeclaredContribution;
  readonly selectedByDefault: boolean;

  /** Display only. This cannot authorize a file read or write. */
  readonly relativeLocation?: string;
}

/** Backend-composed Workspace preview. */
export interface WorkspacePreview {
  readonly workspace: CapturedResource<ResourceKind.Workspace>;
  readonly configuration: ConfigurationReport;
  readonly instructions: Content;
  readonly references: Content;
}

/** Workspace discovery, member selection, and context preview. */
export interface IWorkspaceAPI {
  readonly catalog: ICatalogAPI<
    ResourceKind.Workspace,
    WorkspaceQuery,
    WorkspaceSummary,
    WorkspaceDetails
  >;

  /** Reads the default Workspace visible to the app. */
  getDefault(
    options?: ReadOptions,
  ): Promise<ReadResult<DefaultSelection<ResourceKind.Workspace>>>;

  /** Lists available and unavailable contributions without dropping selections. */
  listMembers(
    request: {
      readonly workspace: ResourceSelection<ResourceKind.Workspace>;
      readonly page?: PageRequest;
    },
    options?: ReadOptions,
  ): Promise<ReadResult<Page<WorkspaceMember>>>;

  /** Resolves selected contents without starting a Run. */
  preview(
    request: { readonly use: WorkspaceUse },
    options?: ReadOptions,
  ): Promise<ReadResult<WorkspacePreview>>;

  /** Reads authorized source text if this Workspace exposes a source. */
  readSource(
    request: { readonly workspace: ResourceSelection<ResourceKind.Workspace> },
    options?: ReadOptions,
  ): Promise<ReadResult<SourceDocument>>;
}

// sdk/spec/integrations/integration.ts

/** Descriptive integration protocols; transport installation is not exposed. */
export enum IntegrationProtocol {
  MCP = "mcp",
  Extension = "extension",
}

/** Integration discovery information. */
export interface IntegrationSummary {
  readonly resource: CatalogDescriptor<ResourceKind.Integration>;
  readonly protocol: IntegrationProtocol;
  readonly extensionProtocolId?: string;
}

/** Features available through the normal Tool and context catalogs. */
export interface IntegrationCapabilities {
  readonly tools: boolean;
  readonly resources: boolean;
  readonly resourceTemplates: boolean;
  readonly prompts: boolean;
  readonly argumentCompletion: boolean;
  readonly embeddedApps: boolean;
}

/** Integration details do not contain commands, headers, or secret bindings. */
export interface IntegrationDetails {
  readonly summary: IntegrationSummary;
  readonly capabilities: IntegrationCapabilities;
  readonly connectionDescription?: string;
  readonly diagnostics: readonly Diagnostic[];
}

/** Integration catalog filtering. */
export interface IntegrationQuery {
  readonly catalog?: CatalogQuery;
  readonly protocol?: IntegrationProtocol;
}

/** Runtime connection states for an app-owned lease. */
export enum ConnectionState {
  Connecting = "connecting",
  AuthorizationRequired = "authorization-required",
  Ready = "ready",
  Failed = "failed",
  Released = "released",
  Expired = "expired",
}

/** Whether connecting may initiate an interactive authorization challenge. */
export enum InteractiveAuthorizationMode {
  Allow = "allow",
  Forbid = "forbid",
}

/** App-owned connection demand, separate from a shared physical connection. */
export interface IntegrationConnection {
  readonly reference: ResourceRef<ResourceKind.Connection>;
  readonly integration: ResourceRef<ResourceKind.Integration>;
  readonly state: ConnectionState;
  readonly catalogVersion?: string;
  readonly interaction?: ResourceRef<ResourceKind.Interaction>;
  readonly expiresAt?: string;
  readonly problem?: SDKProblem;
}

/** Runtime integration operations without exposing runtime-server ID mapping. */
export interface IIntegrationAPI {
  readonly catalog: ICatalogAPI<
    ResourceKind.Integration,
    IntegrationQuery,
    IntegrationSummary,
    IntegrationDetails
  >;

  /** Acquires app-owned connection demand and starts permitted authorization. */
  connect(
    request: {
      readonly integration: ResourceSelection<ResourceKind.Integration>;
      readonly authorization: InteractiveAuthorizationMode;
    },
    options: CommandOptions,
  ): Promise<CommandResult<IntegrationConnection>>;

  /** Reads a connection lease and its authorization request, if any. */
  getConnection(
    request: { readonly connection: ResourceRef<ResourceKind.Connection> },
    options?: ReadOptions,
  ): Promise<ReadResult<IntegrationConnection>>;

  /** Observes connection progress without app-owned polling loops. */
  observeConnection(
    request: { readonly connection: ResourceRef<ResourceKind.Connection> },
    observer: Observer<IntegrationConnection>,
    options?: ObserveOptions,
  ): Subscription;

  /**
   * Releases this app's lease.
   * It does not disconnect another app or an admitted Run.
   */
  releaseConnection(
    request: { readonly connection: ResourceRef<ResourceKind.Connection> },
    options: CommandOptions,
  ): Promise<CommandResult<IntegrationConnection>>;

  /**
   * Refreshes runtime discovery.
   * Tools and context entries remain accessible through their normal catalogs.
   */
  refreshDiscovery(
    request: { readonly integration: ResourceRef<ResourceKind.Integration> },
    options?: RequestOptions,
  ): Promise<ReadResult<CatalogVersion>>;
}
```

## Assets and attachments

```ts
// sdk/spec/assets/asset.ts

/** Metadata for an immutable readable binary asset. */
export interface Asset {
  readonly reference: ResourceRef<ResourceKind.Asset>;
  readonly displayName: string;
  readonly mediaType: string;
  readonly sizeBytes?: number;
  readonly digest?: string;
}

/** A bounded binary read. Bytes are normalized by the provider adapter. */
export interface BinaryChunk {
  readonly offset: number;
  readonly bytes: Uint8Array;
  readonly totalBytes?: number;
  readonly end: boolean;
}

/** Purpose of a short-lived asset access URL. */
export enum AssetAccessPurpose {
  Display = "display",
  Download = "download",
}

/** Host-readable access URL. It is not a durable asset identity. */
export interface AssetAccess {
  readonly url: string;
  readonly expiresAt?: string;
  readonly mediaType: string;
}

/** Authorized binary access, independent of provider media encoding. */
export interface IAssetAPI {
  /** Reads asset metadata. */
  get(
    request: { readonly asset: ResourceRef<ResourceKind.Asset> },
    options?: ReadOptions,
  ): Promise<ReadResult<Asset>>;

  /** Reads a byte range without requiring full in-memory materialization. */
  read(
    request: {
      readonly asset: ResourceRef<ResourceKind.Asset>;
      readonly offset?: number;
      readonly length?: number;
    },
    options?: RequestOptions,
  ): Promise<ReadResult<BinaryChunk>>;

  /** Creates short-lived display or download access. */
  getAccess(
    request: {
      readonly asset: ResourceRef<ResourceKind.Asset>;
      readonly purpose: AssetAccessPurpose;
    },
    options?: RequestOptions,
  ): Promise<ReadResult<AssetAccess>>;
}

// sdk/spec/attachments/attachment.ts

/** Supported attachment-source forms. */
export enum AttachmentSourceKind {
  Bytes = "bytes",
  URL = "url",
  GrantedFile = "granted-file",
  Resource = "resource",
  CapturedAttachment = "captured-attachment",
}

/** Binary attachment input supplied directly by an app. */
export interface AttachmentBytes {
  readonly displayName: string;
  readonly mediaType: string;
  readonly bytes: Uint8Array;
}

/** Exactly the payload corresponding to kind is required. */
export interface AttachmentSource {
  readonly kind: AttachmentSourceKind;
  readonly bytes?: AttachmentBytes;
  readonly url?: string;
  readonly file?: ResourceRef<ResourceKind.FileGrant>;
  readonly resource?: ResourceSelection<ResourceKind.Resource>;
  readonly captured?: ResourceRef<ResourceKind.Attachment>;
}

/** Delivery semantics are stable; processor-specific mode IDs remain extensible. */
export enum AttachmentDelivery {
  Text = "text",
  Image = "image",
  File = "file",
  Link = "link",
  Audio = "audio",
  Video = "video",
}

/** A backend-offered representation of a source. */
export interface AttachmentMode {
  readonly id: string;
  readonly displayName: string;
  readonly description: string;
  readonly delivery: AttachmentDelivery;
  readonly availability: Availability;
}

/** Temporary attachment candidate. It is not a durable message attachment. */
export interface AttachmentDraft {
  readonly reference: ResourceRef<ResourceKind.AttachmentDraft>;
  readonly displayName: string;
  readonly mediaType?: string;
  readonly sizeBytes?: number;
  readonly sourceVersion: string;
  readonly modes: readonly AttachmentMode[];
  readonly defaultModeId?: string;
  readonly availability: Availability;
  readonly expiresAt: string;
}

/** State of one source in a batch staging request. */
export enum AttachmentStageState {
  Staged = "staged",
  Failed = "failed",
}

/** Staged requires draft; Failed requires problem. */
export interface AttachmentStageItem {
  readonly clientKey: string;
  readonly state: AttachmentStageState;
  readonly draft?: AttachmentDraft;
  readonly problem?: SDKProblem;
}

/** Per-item staging outcomes permit visible partial source-selection failures. */
export interface AttachmentStageResult {
  readonly items: readonly AttachmentStageItem[];
  readonly diagnostics: readonly Diagnostic[];
}

/** A representation chosen from one temporary candidate. */
export interface DraftAttachmentSelection {
  readonly draft: ResourceRef<ResourceKind.AttachmentDraft>;
  readonly modeId: string;
  readonly expectedSourceVersion: string;
}

/** Distinguishes new source capture from reuse of an immutable attachment. */
export enum AttachmentUseKind {
  Draft = "draft",
  Captured = "captured",
}

/** Exactly the payload corresponding to kind is required. */
export interface AttachmentUse {
  readonly kind: AttachmentUseKind;
  readonly draft?: DraftAttachmentSelection;
  readonly captured?: ResourceRef<ResourceKind.Attachment>;
}

/** One immutable captured representation, including the selected mode. */
export interface CapturedAttachment {
  readonly reference: ResourceRef<ResourceKind.Attachment>;
  readonly displayName: string;
  readonly mediaType?: string;
  readonly mode: AttachmentMode;
  readonly sizeBytes?: number;
  readonly digest?: string;
  readonly originalAsset?: ResourceRef<ResourceKind.Asset>;
}

/** Declared destination of an attachment. */
export enum AttachmentPlacement {
  Message = "message",
  BusinessInput = "business-input",
}

/** Number of attachments permitted by one destination. */
export enum AttachmentCardinality {
  One = "one",
  Many = "many",
}

/** App-visible attachment destination. IDs are not interpreter paths. */
export interface AttachmentPort {
  readonly id: string;
  readonly displayName: string;
  readonly description?: string;
  readonly placement: AttachmentPlacement;
  readonly cardinality: AttachmentCardinality;
  readonly deliveries: readonly AttachmentDelivery[];
  readonly isDefault: boolean;
}

/** An unknown explicit port is rejected, not redirected to a default. */
export interface AttachmentBinding {
  readonly portId?: string;
  readonly attachment: AttachmentUse;
}

/** Current provider limits; admission rechecks them. */
export interface AttachmentLimits {
  readonly maxSourceBytes?: number;
  readonly maxCaptureBytes?: number;
  readonly maxAttachmentsPerSubmission?: number;
}

/** Attachment preparation and immutable capture. */
export interface IAttachmentAPI {
  /** Reads currently applicable size and count limits. */
  getLimits(options?: ReadOptions): Promise<ReadResult<AttachmentLimits>>;

  /**
   * Prepares temporary candidates and their available modes.
   * URL fetches follow network, redirect, credential, and size policy.
   *
   * Host file grants are redeemed through the bound host adapter.
   * Grant IDs are never interpreted as native paths.
   */
  stage(
    request: {
      readonly items: readonly {
        readonly clientKey: string;
        readonly source: AttachmentSource;
      }[];
    },
    options?: RequestOptions,
  ): Promise<ReadResult<AttachmentStageResult>>;

  /**
   * Captures a selected batch atomically for later reuse.
   * Runs can also capture draft attachments during admission.
   * A changed sourceVersion is reported rather than silently recaptured.
   */
  capture(
    request: { readonly attachments: readonly DraftAttachmentSelection[] },
    options: CommandOptions,
  ): Promise<CommandResult<readonly CapturedAttachment[]>>;

  /** Reads captured metadata without re-reading the original source. */
  get(
    request: { readonly attachment: ResourceRef<ResourceKind.Attachment> },
    options?: ReadOptions,
  ): Promise<ReadResult<CapturedAttachment>>;

  /** Reads the captured representation, not current source-file contents. */
  read(
    request: { readonly attachment: ResourceRef<ResourceKind.Attachment> },
    options?: ReadOptions,
  ): Promise<ReadResult<Content>>;

  /** Releases temporary drafts only; retained captured content is unaffected. */
  releaseDrafts(
    request: {
      readonly drafts: readonly ResourceRef<ResourceKind.AttachmentDraft>[];
    },
    options?: RequestOptions,
  ): Promise<ReadResult<OperationReceipt>>;
}
```

## Actions

```ts
// sdk/spec/actions/action.ts

/** Stable public action identities. */
export enum ActionKind {
  Pause = "pause",
  Resume = "resume",
  Cancel = "cancel",
  Execute = "execute",
  Retry = "retry",
  Skip = "skip",
  UseError = "use-error",
  SetAutomation = "set-automation",
  StageContinuation = "stage-continuation",
  Continue = "continue",
  RespondToInteraction = "respond-to-interaction",
  RetrySessionDeletion = "retry-session-deletion",
}

/**
 * Operation-specific precondition and routing token.
 *
 * It binds relevant target state and policy facts without exposing internal
 * revision combinations. Authorization is still checked on every request.
 */
export interface ActionToken<K extends ActionKind = ActionKind> {
  readonly kind: K;
  readonly token: string;
}

/** Whether an action is presently available. */
export enum ActionAvailability {
  Available = "available",
  Unavailable = "unavailable",
}

/** Explicit control scope prevents confusing scheduler pause with response pause. */
export enum ActionScope {
  Scheduling = "scheduling",
  Response = "response",
  Operation = "operation",
  OwnedRunTree = "owned-run-tree",
}

/** User-visible cancellation consequences captured with an action. */
export interface CancellationImpact {
  readonly ownedActiveChildren: number;
  readonly independentChildrenRemaining: number;
  readonly cleanupRequired: boolean;
  readonly externalEffectsMayRemain: boolean;
  readonly uncertainEffects: number;
}

/**
 * Available requires token. Unavailable requires a reason and excludes token.
 * A stale token cannot be replaced automatically after user confirmation.
 */
export interface ActionOffer<K extends ActionKind> {
  readonly subject: ResourceRef;
  readonly displayName: string;
  readonly scope: ActionScope;
  readonly consequence: string;
  readonly availability: ActionAvailability;
  readonly token?: ActionToken<K>;
  readonly reason?: string;
  readonly cancellationImpact?: CancellationImpact;
}

/** Typed composition of actions relevant to a Run or Activity. */
export interface ExecutionActions {
  readonly pause?: ActionOffer<ActionKind.Pause>;
  readonly resume?: ActionOffer<ActionKind.Resume>;
  readonly cancel?: ActionOffer<ActionKind.Cancel>;
  readonly execute?: ActionOffer<ActionKind.Execute>;
  readonly retry?: ActionOffer<ActionKind.Retry>;
  readonly skip?: ActionOffer<ActionKind.Skip>;
  readonly useError?: ActionOffer<ActionKind.UseError>;
  readonly automation?: ActionOffer<ActionKind.SetAutomation>;
  readonly stageContinuation?: ActionOffer<ActionKind.StageContinuation>;
  readonly continue?: ActionOffer<ActionKind.Continue>;
}

/** Admitted control operation. Target state is then read through observations. */
export interface ActionAdmission {
  readonly subject: ResourceRef;
  readonly run: ResourceRef<ResourceKind.Run>;
}
```

## Run admission

```ts
// sdk/spec/runs/admission.ts

/** Public executable target categories. */
export enum RunTargetKind {
  ApplicationDefault = "application-default",
  Model = "model",
  Agent = "agent",
  Tool = "tool",
  Workflow = "workflow",
}

/**
 * Exactly the target payload corresponding to kind is required.
 * ApplicationDefault excludes all payloads.
 *
 * ApplicationDefault explicitly bypasses a saved Session target.
 * An omitted target inherits Session target, then application target.
 */
export interface RunTarget {
  readonly kind: RunTargetKind;
  readonly model?: ResourceSelection<ResourceKind.Model>;
  readonly agent?: ResourceSelection<ResourceKind.Agent>;
  readonly tool?: ToolTargetSelection;
  readonly workflow?: WorkflowSelection;
}

/** Tool invocation target with optional retained user options. */
export interface ToolTargetSelection {
  readonly tool: ResourceSelection<ResourceKind.Tool>;
  readonly options?: JsonValue;
}

/** Primary prompt forms. Business data remains a separate channel. */
export enum PromptInputKind {
  Text = "text",
  Messages = "messages",
}

/** Text requires text; Messages requires messages. */
export interface PromptInput {
  readonly kind: PromptInputKind;
  readonly text?: string;
  readonly messages?: readonly InputMessage[];
}

/** Kinds of accepted runtime results that can be reused as input. */
export enum ResultSourceKind {
  Run = "run",
  ToolResult = "tool-result",
}

/** Reuses accepted results without allowing fabricated Tool-result records. */
export interface ResultSource {
  readonly kind: ResultSourceKind;
  readonly run?: ResourceRef<ResourceKind.Run>;
  readonly toolResult?: ResourceRef<ResourceKind.ToolResult>;
  readonly expectedVersion?: string;
}

/**
 * Submitted input.
 *
 * data retains exact JSON semantics. Omission is not JSON null.
 * Attachment ports and result-source ownership are validated at admission.
 * App context references must belong to an authorized execution context.
 */
export interface RunInput {
  readonly prompt?: PromptInput;
  readonly data?: JsonValue;
  readonly attachments?: readonly AttachmentBinding[];
  readonly resultSources?: readonly ResultSource[];
  readonly appContext?: readonly ResourceRef<ResourceKind.AppContextUpdate>[];
}

/** Limits independently applied to each model-bearing response. */
export interface ResponseLimits {
  readonly maxModelOperations?: number;
  readonly maxToolAttempts?: number;
}

/** Limits for the whole admitted execution. Durations use milliseconds. */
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

/** Authored limits can narrow effective limits but cannot relax mandatory policy. */
export interface RunLimits {
  readonly perResponse?: ResponseLimits;
  readonly total?: ExecutionLimits;
}

/** The same draft can be previewed, submitted, retained, or prepared for reuse. */
export interface RunDraft {
  readonly target?: RunTarget;
  readonly input: RunInput;
  readonly preferences?: InvocationPreferences;
  readonly limits?: RunLimits;
}

/** Controls automatic publication to shared conversation history. */
export enum PublicationMode {
  Conversation = "conversation",
  Private = "private",
}

/** Determines how admission handles active work on a replaced transcript branch. */
export enum ReplacementActiveWorkPolicy {
  Reject = "reject",
  CancelOwned = "cancel-owned",
}

/** Captures an optional atomic replacement of Session preferences. */
export interface SessionPreferenceWrite {
  readonly expectedVersion: string;
  readonly preferences: SessionPreferences;
}

/** Placement forms supported by Run admission. */
export enum RunPlacementKind {
  Standalone = "standalone",
  ExistingSession = "existing-session",
  NewSession = "new-session",
  ReplaceMessage = "replace-message",
}

/** Existing-Session placement and optional preference update. */
export interface ExistingSessionPlacement {
  readonly session: ResourceRef<ResourceKind.Session>;
  readonly publication: PublicationMode;
  readonly expectedBoundary?: TranscriptBoundary;
  readonly savePreferences?: SessionPreferenceWrite;
}

/** New-Session creation is part of the same admission command. */
export interface NewSessionPlacement {
  readonly metadata?: SessionMetadata;
  readonly preferences?: SessionPreferences;
  readonly publication: PublicationMode;
}

/** Replaces a visible input branch without rewriting historical executions. */
export interface MessageReplacementPlacement {
  readonly session: ResourceRef<ResourceKind.Session>;
  readonly message: ResourceRef<ResourceKind.Message>;
  readonly expectedBoundary: TranscriptBoundary;
  readonly activeWork: ReplacementActiveWorkPolicy;
  readonly savePreferences?: SessionPreferenceWrite;
}

/** Exactly the placement payload corresponding to kind is required. */
export interface RunPlacement {
  readonly kind: RunPlacementKind;
  readonly existingSession?: ExistingSessionPlacement;
  readonly newSession?: NewSessionPlacement;
  readonly replacement?: MessageReplacementPlacement;
}

/** Omitted placement means standalone execution. */
export interface StartRunRequest {
  readonly draft: RunDraft;
  readonly placement?: RunPlacement;
}

/** Captured target facts. ApplicationDefault is resolved before capture. */
export interface ResolvedRunTarget {
  readonly kind: RunTargetKind;
  readonly resource: CapturedResource;
}

/** Controls whether a generic UI presents repeated messaging or process launch. */
export enum EntryInteractionStyle {
  Message = "message",
  Process = "process",
}

/** Schema and channel requirements for one executable entry. */
export interface EntryInputDescription {
  readonly businessDataSchema?: JsonSchema;
  readonly businessDataRequired: boolean;
  readonly defaultBusinessData?: JsonValue;

  /**
   * RFC 6901 pointer. Empty string means a root string input.
   * The implementation applies primary text to this destination.
   */
  readonly primaryTextDestination?: string;

  readonly acceptsText: boolean;
  readonly acceptsMessages: boolean;
  readonly acceptsResultSources: boolean;
  readonly attachments: readonly AttachmentPort[];
}

/** Public signal entry point. */
export interface SignalDescription {
  readonly name: string;
  readonly displayName: string;
  readonly inputSchema: JsonSchema;
  readonly correlationSchema?: JsonSchema;
}

/** Description used to build input controls without inspecting a Workflow graph. */
export interface InvocationDescription {
  readonly target: ResolvedRunTarget;
  readonly availability: Availability;
  readonly input: EntryInputDescription;
  readonly interactionStyle: EntryInteractionStyle;
  readonly configuration: ConfigurationReport;
  readonly supportedLimitFields: readonly string[];
  readonly signals: readonly SignalDescription[];
}

/** Preview outcome for one attachment binding. */
export enum AttachmentEligibilityState {
  Accepted = "accepted",
  RequiresCapture = "requires-capture",
  Unavailable = "unavailable",
  Invalid = "invalid",
}

/** Associates a preview diagnostic with a submitted attachment position. */
export interface AttachmentEligibility {
  readonly index: number;
  readonly portId?: string;
  readonly state: AttachmentEligibilityState;
  readonly diagnostic?: Diagnostic;
}

/** Read-only readiness information. It is not a reservation or action grant. */
export interface InvocationPreview {
  readonly description: InvocationDescription;
  readonly ready: boolean;
  readonly attachments: readonly AttachmentEligibility[];
  readonly diagnostics: readonly Diagnostic[];
}

/** Durable identities returned after Run admission. */
export interface RunAdmission {
  readonly run: ResourceRef<ResourceKind.Run>;
  readonly session?: ResourceRef<ResourceKind.Session>;
  readonly inputMessages: readonly ResourceRef<ResourceKind.Message>[];
}

/** Selects how historical resource versions are handled during draft preparation. */
export enum ReuseDefinitionMode {
  Captured = "captured",
  Current = "current",
}

/** Historical reuse can start from a Run or its admitted input message. */
export enum ReuseSourceKind {
  Run = "run",
  Message = "message",
}

/** Reuse preparation never starts work. */
export interface ReuseRunRequest {
  readonly kind: ReuseSourceKind;
  readonly run?: ResourceRef<ResourceKind.Run>;
  readonly message?: ResourceRef<ResourceKind.Message>;
  readonly definitions: ReuseDefinitionMode;
}

/** Reports changed definitions instead of silently adopting them. */
export interface ReusableRunDraft {
  readonly draft: RunDraft;
  readonly requiresReview: boolean;
  readonly diagnostics: readonly Diagnostic[];
}
```

## Execution and activity inspection

```ts
// sdk/spec/runs/execution.ts

/** Public execution lifecycle, independent of backend aggregate names. */
export enum RunState {
  Queued = "queued",
  Running = "running",
  Waiting = "waiting",
  Paused = "paused",
  Cancelling = "cancelling",
  Completed = "completed",
  Failed = "failed",
  Cancelled = "cancelled",
  Interrupted = "interrupted",
}

/** Distinguishes processing from attention and dependency waiting. */
export enum RunActivityState {
  Processing = "processing",
  AwaitingUser = "awaiting-user",
  AwaitingDependency = "awaiting-dependency",
  Idle = "idle",
  Settled = "settled",
}

/** Describes ownership when a parent execution is cancelled. */
export enum CancellationOwnership {
  Root = "root",
  WithParent = "with-parent",
  Independent = "independent",
}

/** Identifies the precision of reported token usage. */
export enum UsageMeasurement {
  Reported = "reported",
  Estimated = "estimated",
  Mixed = "mixed",
}

/** Missing token counts mean unavailable, not zero. */
export interface TokenUsage {
  readonly inputTokens?: number;
  readonly cachedInputTokens?: number;
  readonly outputTokens?: number;
  readonly reasoningTokens?: number;
  readonly measurement: UsageMeasurement;
}

/** Execution usage counters exposed for application inspection. */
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

/** Structured-output validation outcome. */
export enum OutputValidationState {
  NotRequested = "not-requested",
  Valid = "valid",
  Invalid = "invalid",
}

/** Required schema validation failures cannot be reported as successful output. */
export interface OutputValidation {
  readonly state: OutputValidationState;
  readonly diagnostics: readonly Diagnostic[];
}

/** Normalized model, Agent, Tool, or Workflow output. */
export interface RunOutput {
  readonly content: Content;
  readonly data?: JsonValue;
  readonly validation: OutputValidation;
}

/** Terminal execution outcomes. */
export enum RunOutcomeKind {
  Completed = "completed",
  Failed = "failed",
  Cancelled = "cancelled",
  Interrupted = "interrupted",
}

/** Terminal facts retain any partial output in the associated Run record. */
export interface RunOutcome {
  readonly kind: RunOutcomeKind;
  readonly completedAt: string;
  readonly problem?: SDKProblem;
}

/** Progress is supplied by the backend; consumers do not scan engine state. */
export interface RunProgress {
  readonly totalActivities?: number;
  readonly completedActivities: number;
  readonly runningActivities: number;
  readonly waitingActivities: number;
  readonly failedActivities: number;
  readonly pendingInteractions: number;
}

/** Publication lifecycle is distinct from execution completion. */
export enum PublicationState {
  Pending = "pending",
  Published = "published",
  Failed = "failed",
}

/** Tracks publication into a guarded transcript boundary. */
export interface ResultPublication {
  readonly reference: ResourceRef<ResourceKind.Publication>;
  readonly run: ResourceRef<ResourceKind.Run>;
  readonly session: ResourceRef<ResourceKind.Session>;
  readonly state: PublicationState;
  readonly messages: readonly ResourceRef<ResourceKind.Message>[];
  readonly problem?: SDKProblem;
}

/** Cleanup lifecycle for settling owned external work. */
export enum CleanupState {
  Active = "active",
  Settling = "settling",
  Completed = "completed",
  Expired = "expired",
  Failed = "failed",
}

/** Safe cleanup information, without compensation program declarations. */
export interface CleanupStatus {
  readonly state: CleanupState;
  readonly startedAt?: string;
  readonly deadline?: string;
  readonly problem?: SDKProblem;
}

/**
 * Readable execution facts.
 * This record contains no action tokens and is safe for semantic export.
 */
export interface RunRecord {
  readonly reference: ResourceRef<ResourceKind.Run>;
  readonly version: string;
  readonly session?: ResourceRef<ResourceKind.Session>;
  readonly commandId: string;
  readonly target: ResolvedRunTarget;
  readonly state: RunState;
  readonly activity: RunActivityState;
  readonly createdAt: string;
  readonly startedAt?: string;
  readonly updatedAt: string;
  readonly outcome?: RunOutcome;
  readonly parent?: ResourceRef<ResourceKind.Run>;
  readonly cancellationOwnership: CancellationOwnership;
  readonly progress: RunProgress;
  readonly output: RunOutput;
  readonly usage: RunUsage;
  readonly limits: RunLimits;
  readonly publications: readonly ResultPublication[];
  readonly cleanup?: CleanupStatus;
}

/** Live control availability is composed separately from historical facts. */
export interface RunSnapshot {
  readonly record: RunRecord;
  readonly actions: ExecutionActions;
}

/** Accepted authored input and captured effective configuration. */
export interface RunInvocation {
  readonly run: ResourceRef<ResourceKind.Run>;
  readonly draft: RunDraft;
  readonly target: ResolvedRunTarget;
  readonly configuration: ConfigurationReport;
  readonly acceptedAt: string;
  readonly transcriptBoundary?: TranscriptBoundary;
}

/** Run discovery filters. */
export interface RunQuery {
  readonly page?: PageRequest;
  readonly session?: ResourceRef<ResourceKind.Session>;
  readonly parent?: ResourceRef<ResourceKind.Run>;
  readonly activeOnly?: boolean;
}

/** Defines when a caller's non-mutating wait can complete. */
export enum RunWaitCondition {
  Settled = "settled",
  SettledOrNeedsAttention = "settled-or-needs-attention",
}

/** Authorized diagnostic data without raw provider requests or credentials. */
export interface RunDiagnostics {
  readonly run: ResourceRef<ResourceKind.Run>;
  readonly traceId?: string;
  readonly diagnostics: readonly Diagnostic[];
  readonly configuration?: ConfigurationReport;
  readonly input?: RunInput;
}

/** Common execution boundary for all supported target kinds. */
export interface IRunAPI {
  readonly activities: IActivityAPI;
  readonly controls: IExecutionControlAPI;
  readonly continuations: IContinuationAPI;

  /** Describes effective entry requirements and configuration sources. */
  describe(
    request: {
      readonly target?: RunTarget;
      readonly session?: ResourceRef<ResourceKind.Session>;
      readonly preferences?: InvocationPreferences;
    },
    options?: ReadOptions,
  ): Promise<ReadResult<InvocationDescription>>;

  /**
   * Performs optional read-only preparation.
   * It does not generate, invoke Tools, publish results, or save preferences.
   */
  preview(
    request: StartRunRequest,
    options?: ReadOptions,
  ): Promise<ReadResult<InvocationPreview>>;

  /**
   * Authoritative admission.
   *
   * Requested Session creation, preference writes, transcript admission,
   * attachment retention, and Run admission are coordinated.
   * Rejection does not leave partially saved user preferences.
   *
   * Transcript replacement fences old work from publishing into the new
   * generation. Historical Runs and external effects remain historical facts.
   *
   * Unsupported explicit settings are rejected, not silently omitted.
   */
  start(
    request: StartRunRequest,
    options: CommandOptions,
  ): Promise<CommandResult<RunAdmission>>;

  /** Lists normalized Run records without loading all activities. */
  list(
    request?: RunQuery,
    options?: ReadOptions,
  ): Promise<ReadResult<Page<RunRecord>>>;

  /** Reads current facts and currently offered controls. */
  get(
    request: { readonly run: ResourceRef<ResourceKind.Run> },
    options?: ReadOptions,
  ): Promise<ReadResult<RunSnapshot>>;

  /** Observes complete output/progress snapshots with reconnect recovery. */
  observe(
    request: { readonly run: ResourceRef<ResourceKind.Run> },
    observer: Observer<RunSnapshot>,
    options?: ObserveOptions,
  ): Subscription;

  /** Waits without issuing another execution command. Abort does not cancel. */
  wait(
    request: {
      readonly run: ResourceRef<ResourceKind.Run>;
      readonly condition: RunWaitCondition;
    },
    options?: RequestOptions,
  ): Promise<ReadResult<RunSnapshot>>;

  /** Reads accepted input/settings rather than reconstructing them from output. */
  getInvocation(
    request: { readonly run: ResourceRef<ResourceKind.Run> },
    options?: ReadOptions,
  ): Promise<ReadResult<RunInvocation>>;

  /** Prepares an editable draft from recorded input and settings. */
  prepareReuse(
    request: ReuseRunRequest,
    options?: ReadOptions,
  ): Promise<ReadResult<ReusableRunDraft>>;

  /** Publishes a result only at the specified current transcript boundary. */
  publishResult(
    request: {
      readonly run: ResourceRef<ResourceKind.Run>;
      readonly session: ResourceRef<ResourceKind.Session>;
      readonly expectedBoundary: TranscriptBoundary;
    },
    options: CommandOptions,
  ): Promise<CommandResult<ResultPublication>>;

  /** Reads publication state after admission or reconnect. */
  getPublication(
    request: { readonly publication: ResourceRef<ResourceKind.Publication> },
    options?: ReadOptions,
  ): Promise<ReadResult<ResultPublication>>;

  /** Observes publication completion independently of Run completion. */
  observePublication(
    request: { readonly publication: ResourceRef<ResourceKind.Publication> },
    observer: Observer<ResultPublication>,
    options?: ObserveOptions,
  ): Subscription;

  /** Reads normalized, authorized diagnostic information. */
  readDiagnostics(
    request: { readonly run: ResourceRef<ResourceKind.Run> },
    options?: ReadOptions,
  ): Promise<ReadResult<RunDiagnostics>>;
}

// sdk/spec/runs/activity.ts

/** External confirmation information, independent of transport attempts. */
export interface ExternalReceipt {
  readonly system: string;
  readonly reference: string;
  readonly confirmedAt: string;
}

/** Certainty of an external effect. */
export enum EffectCertainty {
  NotStarted = "not-started",
  InFlight = "in-flight",
  Applied = "applied",
  NotApplied = "not-applied",
  Uncertain = "uncertain",
}

/** Compensation status does not imply the original effect never occurred. */
export enum CompensationState {
  NotApplicable = "not-applicable",
  Pending = "pending",
  Running = "running",
  Completed = "completed",
  Failed = "failed",
  Uncertain = "uncertain",
}

/** Combined external-effect facts. */
export interface EffectStatus {
  readonly certainty: EffectCertainty;
  readonly receipt?: ExternalReceipt;
  readonly compensation: CompensationState;
}

/** Readable external-effect history. */
export interface EffectRecord {
  readonly reference: ResourceRef<ResourceKind.Effect>;
  readonly activity: ResourceRef<ResourceKind.Activity>;
  readonly displayName: string;
  readonly status: EffectStatus;
  readonly input?: JsonValue;
  readonly output?: JsonValue;
  readonly problem?: SDKProblem;
}

/** Runtime Tool-result outcomes. */
export enum ToolResultKind {
  Success = "success",
  Error = "error",
  Skipped = "skipped",
  Uncertain = "uncertain",
}

/** Accepted Tool result with normalized content and structured data. */
export interface ToolResult {
  readonly reference: ResourceRef<ResourceKind.ToolResult>;
  readonly version: string;
  readonly kind: ToolResultKind;
  readonly output: RunOutput;
  readonly problem?: SDKProblem;
  readonly createdAt: string;
}

/** Origin is assigned by the backend, not accepted as caller authority. */
export enum ToolCallOrigin {
  Model = "model",
  User = "user",
  EmbeddedApp = "embedded-app",
  Automation = "automation",
}

/** Actual scheduling mode recorded for an invocation. */
export enum ToolExecutionScheduling {
  Manual = "manual",
  Automatic = "automatic",
  ProviderControlled = "provider-controlled",
}

/** Tool-call facts suitable for current controls and historical inspection. */
export interface ToolExecutionDetails {
  readonly tool: CapturedResource<ResourceKind.Tool>;
  readonly arguments: JsonValue;
  readonly options?: JsonValue;
  readonly origin: ToolCallOrigin;
  readonly execution: ToolExecutionKind;
  readonly scheduling: ToolExecutionScheduling;

  /** The runtime selects the result. Apps do not infer it from array order. */
  readonly selectedResult?: ToolResult;
}

/** Public activity categories, not interpreter work-item types. */
export enum ActivityKind {
  Response = "response",
  Tool = "tool",
  Workflow = "workflow",
  Transformation = "transformation",
  Decision = "decision",
  Dependency = "dependency",
  Cleanup = "cleanup",
  Other = "other",
}

/** Common activity lifecycle. */
export enum ActivityState {
  Ready = "ready",
  Running = "running",
  Waiting = "waiting",
  Paused = "paused",
  Completed = "completed",
  Failed = "failed",
  Cancelled = "cancelled",
  Uncertain = "uncertain",
}

/** Lightweight activity data. */
export interface ActivitySummary {
  readonly reference: ResourceRef<ResourceKind.Activity>;
  readonly run: ResourceRef<ResourceKind.Run>;
  readonly parent?: ResourceRef<ResourceKind.Activity>;
  readonly childRun?: ResourceRef<ResourceKind.Run>;
  readonly kind: ActivityKind;
  readonly displayName: string;
  readonly summary?: string;
  readonly state: ActivityState;
  readonly automatic: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly problem?: SDKProblem;
}

/** Detailed historical facts, without live action tokens. */
export interface ActivityRecord {
  readonly summary: ActivitySummary;
  readonly version: string;
  readonly input?: RunInput;
  readonly output?: RunOutput;
  readonly configuration?: ConfigurationReport;
  readonly tool?: ToolExecutionDetails;
  readonly retryAt?: string;
  readonly dependencyDescription?: string;
  readonly usage?: RunUsage;
  readonly transcriptAvailable: boolean;
  readonly receipts: readonly ExternalReceipt[];
}

/** Current activity facts and independently evaluated controls. */
export interface ActivitySnapshot {
  readonly record: ActivityRecord;
  readonly actions: ExecutionActions;
}

/** Attempt lifecycle is separate from command admission. */
export enum AttemptState {
  Running = "running",
  Completed = "completed",
  Failed = "failed",
  Cancelled = "cancelled",
  Uncertain = "uncertain",
}

/** One recorded attempt of an activity. */
export interface ActivityAttempt {
  readonly reference: ResourceRef<ResourceKind.Attempt>;
  readonly activity: ResourceRef<ResourceKind.Activity>;
  readonly number: number;
  readonly state: AttemptState;
  readonly startedAt: string;
  readonly finishedAt?: string;
  readonly output?: RunOutput;
  readonly effect?: EffectStatus;
  readonly problem?: SDKProblem;
}

/** Dedicated inspection avoids loading a complete execution engine aggregate. */
export interface IActivityAPI {
  /** Lists activities in authoritative display order. */
  list(
    request: {
      readonly run: ResourceRef<ResourceKind.Run>;
      readonly parent?: ResourceRef<ResourceKind.Activity>;
      readonly page?: PageRequest;
    },
    options?: ReadOptions,
  ): Promise<ReadResult<Page<ActivitySummary>>>;

  /** Reads one activity with its current controls. */
  get(
    request: { readonly activity: ResourceRef<ResourceKind.Activity> },
    options?: ReadOptions,
  ): Promise<ReadResult<ActivitySnapshot>>;

  /** Observes one participant response or Tool activity. */
  observe(
    request: { readonly activity: ResourceRef<ResourceKind.Activity> },
    observer: Observer<ActivitySnapshot>,
    options?: ObserveOptions,
  ): Subscription;

  /** Lists recorded attempts without exposing dispatch machinery. */
  listAttempts(
    request: {
      readonly activity: ResourceRef<ResourceKind.Activity>;
      readonly page?: PageRequest;
    },
    options?: ReadOptions,
  ): Promise<ReadResult<Page<ActivityAttempt>>>;

  /** Lists external effects and compensation outcomes for a Run. */
  listEffects(
    request: {
      readonly run: ResourceRef<ResourceKind.Run>;
      readonly page?: PageRequest;
    },
    options?: ReadOptions,
  ): Promise<ReadResult<Page<EffectRecord>>>;
}
```

## Execution controls and continuations

```ts
// sdk/spec/runs/continuation.ts

/** Automation holds do not pause an already dispatched operation. */
export enum AutomationHoldChange {
  Hold = "hold",
  Release = "release",
}

/** Duration of an automation hold. */
export enum AutomationHoldDuration {
  OneBatch = "one-batch",
  UntilChanged = "until-changed",
}

/** Executes one captured manual action and optionally requests later continuation. */
export interface ExecuteActionRequest {
  readonly action: ActionToken<ActionKind.Execute>;
  readonly continueParent: boolean;
}

/** A batch approval is explicitly limited to an approve-once decision. */
export interface ApproveOnceRequest {
  readonly decision: InteractionDecisionKind.ApproveOnce;
  readonly action: ActionToken<ActionKind.RespondToInteraction>;
}

/**
 * Captured manual work only.
 *
 * New pending actions, authentication, configuration, and recovery requests
 * are not implicitly added to this batch.
 */
export interface ManualBatchRequest {
  /** Must identify the owning Session or Run. */
  readonly scope: ResourceRef;
  readonly approvals: readonly ApproveOnceRequest[];
  readonly executions: readonly ExecuteActionRequest[];
}

/** Records accepted batch work. External effects do not form a transaction. */
export interface ManualBatchAdmission {
  readonly actions: readonly ActionAdmission[];
  readonly interactions: readonly ResourceRef<ResourceKind.Interaction>[];
}

/** Shared controls remove response-engine versus Workflow-engine routing from apps. */
export interface IExecutionControlAPI {
  /** Pauses the stated scope; already dispatched I/O can continue. */
  pause(
    request: { readonly action: ActionToken<ActionKind.Pause> },
    options: CommandOptions,
  ): Promise<CommandResult<ActionAdmission>>;

  /** Resumes the scope bound to the offered action. */
  resume(
    request: { readonly action: ActionToken<ActionKind.Resume> },
    options: CommandOptions,
  ): Promise<CommandResult<ActionAdmission>>;

  /** Requests cancellation and settlement, preserving partial output. */
  cancel(
    request: {
      readonly action: ActionToken<ActionKind.Cancel>;
      readonly reason?: string;
    },
    options: CommandOptions,
  ): Promise<CommandResult<ActionAdmission>>;

  /** Executes only the action identified by the offered token. */
  execute(
    request: ExecuteActionRequest,
    options: CommandOptions,
  ): Promise<CommandResult<ActionAdmission>>;

  /** Requests a runtime-authorized retry, not an unconditional repeated effect. */
  retry(
    request: { readonly action: ActionToken<ActionKind.Retry> },
    options: CommandOptions,
  ): Promise<CommandResult<ActionAdmission>>;

  /** Records an explicit skipped outcome where the runtime permits it. */
  skip(
    request: { readonly action: ActionToken<ActionKind.Skip> },
    options: CommandOptions,
  ): Promise<CommandResult<ActionAdmission>>;

  /** Completes unresolved work with a user-selected error outcome. */
  useError(
    request: {
      readonly action: ActionToken<ActionKind.UseError>;
      readonly message: string;
    },
    options: CommandOptions,
  ): Promise<CommandResult<ActionAdmission>>;

  /** Changes automation holds without changing approval policy. */
  setAutomation(
    request: {
      readonly action: ActionToken<ActionKind.SetAutomation>;
      readonly tools?: AutomationHoldChange;
      readonly continuation?: AutomationHoldChange;
      readonly duration: AutomationHoldDuration;
    },
    options: CommandOptions,
  ): Promise<CommandResult<ActionAdmission>>;

  /**
   * Optional negotiated capability.
   * Admission of approvals and executions is all-or-nothing.
   * The implementation coordinates transitions; the UI does not poll for
   * permission changes before dispatching another command.
   */
  executeManualBatch(
    request: ManualBatchRequest,
    options: CommandOptions,
  ): Promise<CommandResult<ManualBatchAdmission>>;
}

/** Staged input lifecycle. */
export enum ContinuationState {
  Empty = "empty",
  Staged = "staged",
  Consumed = "consumed",
}

/** Complete authored value for the next continuation. */
export interface ContinuationValue {
  readonly input: RunInput;
  readonly preferences?: InvocationPreferences;
}

/** A continuation belongs to a Run or a response Activity. */
export interface ContinuationSnapshot {
  readonly subject: ResourceRef;
  readonly version: string;
  readonly state: ContinuationState;
  readonly value?: ContinuationValue;
  readonly updatedAt?: string;
  readonly actions: ExecutionActions;
}

/** Replacement and clearing are explicit operations rather than null sentinels. */
export enum ContinuationChangeKind {
  Replace = "replace",
  Clear = "clear",
}

/** Staging and continuing are separate operations with an atomic combined path. */
export interface IContinuationAPI {
  /** Reads staged input. subject must identify a Run or response Activity. */
  get(
    request: { readonly subject: ResourceRef },
    options?: ReadOptions,
  ): Promise<ReadResult<ContinuationSnapshot>>;

  /**
   * Replaces the entire staged value under its own version guard.
   * Replace requires value. Clear excludes value.
   * Omitted fields inside a replacement are not retained from old input.
   */
  change(
    request: {
      readonly action: ActionToken<ActionKind.StageContinuation>;
      readonly expectedVersion: string;
      readonly kind: ContinuationChangeKind;
      readonly value?: ContinuationValue;
    },
    options: CommandOptions,
  ): Promise<CommandResult<ContinuationSnapshot>>;

  /**
   * With replacement, stages and requests continuation atomically.
   * Without it, consumes the staged version bound to the action token.
   */
  continue(
    request: {
      readonly action: ActionToken<ActionKind.Continue>;
      readonly replacement?: ContinuationValue;
    },
    options: CommandOptions,
  ): Promise<CommandResult<ActionAdmission>>;
}
```

## Interactions

```ts
// sdk/spec/interactions/interaction.ts

/** Public requests that can require attention or explain a dependency. */
export enum InteractionKind {
  Approval = "approval",
  Input = "input",
  Authentication = "authentication",
  Configuration = "configuration",
  Recovery = "recovery",
  ManualExecution = "manual-execution",
  ContinuationReview = "continuation-review",
  Dependency = "dependency",
}

/** Interaction lifecycle. Resolving is not yet resolved. */
export enum InteractionState {
  Pending = "pending",
  Resolving = "resolving",
  Resolved = "resolved",
  Expired = "expired",
  Cancelled = "cancelled",
  Invalid = "invalid",
}

/** Consumer decisions; broader shared policy mutations are not represented. */
export enum InteractionDecisionKind {
  ApproveOnce = "approve-once",
  DenyOnce = "deny-once",
  ApproveSession = "approve-session",
  DenySession = "deny-session",
  Respond = "respond",
  Continue = "continue",
  Cancel = "cancel",
  Authorize = "authorize",
  Recover = "recover",
  Execute = "execute",
  Signal = "signal",
}

/** Informational dependencies need not offer a user response. */
export enum DependencyKind {
  Timer = "timer",
  Event = "event",
  Child = "child",
  Resource = "resource",
  Other = "other",
}

/** Readable authorization challenge. Credentials are never supplied here. */
export interface AuthorizationChallenge {
  readonly url: string;
  readonly expiresAt?: string;
}

/** Safe historical decision information without reusable action tokens. */
export interface InteractionDecisionDescription {
  readonly decision: InteractionDecisionKind;
  readonly displayName: string;
  readonly consequence: string;
  readonly inputSchema?: JsonSchema;
}

/** A currently offered decision bound to a specific request state. */
export interface InteractionOption {
  readonly description: InteractionDecisionDescription;
  readonly action: ActionToken<ActionKind.RespondToInteraction>;
}

/** Historical interaction facts; kind determines applicable detail fields. */
export interface InteractionRecord {
  readonly reference: ResourceRef<ResourceKind.Interaction>;
  readonly version: string;
  readonly subject: ResourceRef;
  readonly session?: ResourceRef<ResourceKind.Session>;
  readonly run?: ResourceRef<ResourceKind.Run>;
  readonly kind: InteractionKind;
  readonly state: InteractionState;
  readonly displayName: string;
  readonly description?: string;
  readonly createdAt: string;
  readonly expiresAt?: string;

  readonly inputSchema?: JsonSchema;
  readonly defaultValue?: JsonValue;
  readonly inputPreview?: Content;
  readonly risk?: ToolRisk;
  readonly effect?: EffectStatus;
  readonly dependency?: DependencyKind;
  readonly expectedAt?: string;

  readonly assignedUserDisplayNames: readonly string[];
  readonly assignedRoleDisplayNames: readonly string[];
  readonly decisions: readonly InteractionDecisionDescription[];
  readonly problem?: SDKProblem;
}

/** Active authorization challenges and response tokens are not archival data. */
export interface InteractionSnapshot {
  readonly record: InteractionRecord;
  readonly options: readonly InteractionOption[];
  readonly authorization?: AuthorizationChallenge;
}

/** Filters app-visible requests. */
export interface InteractionQuery {
  readonly page?: PageRequest;
  readonly session?: ResourceRef<ResourceKind.Session>;
  readonly run?: ResourceRef<ResourceKind.Run>;
  readonly pendingOnly?: boolean;
}

/** A decision and its offered token must match. The backend checks both. */
export interface InteractionResponse {
  readonly action: ActionToken<ActionKind.RespondToInteraction>;
  readonly decision: InteractionDecisionKind;
  readonly input?: JsonValue;
}

/** One logical request has one public identity, regardless of internal owners. */
export interface IInteractionAPI {
  /** Lists requests without duplicate response/Workflow representations. */
  list(
    request?: InteractionQuery,
    options?: ReadOptions,
  ): Promise<ReadResult<Page<InteractionRecord>>>;

  /** Reads current response options and any runtime authorization challenge. */
  get(
    request: { readonly interaction: ResourceRef<ResourceKind.Interaction> },
    options?: ReadOptions,
  ): Promise<ReadResult<InteractionSnapshot>>;

  /** Observes request resolution and authorization progress. */
  observe(
    request: { readonly interaction: ResourceRef<ResourceKind.Interaction> },
    observer: Observer<InteractionSnapshot>,
    options?: ObserveOptions,
  ): Subscription;

  /**
   * Records an offered response.
   *
   * Actor identity comes from the authenticated caller.
   * Approval alone does not imply execution or change scheduling preferences.
   * Runtime authorization cancellation uses an offered Cancel decision.
   */
  respond(
    request: InteractionResponse,
    options: CommandOptions,
  ): Promise<CommandResult<InteractionSnapshot>>;
}
```

## Sessions and transcripts

```ts
// sdk/spec/sessions/session.ts

/** User-authored Session metadata. */
export interface SessionMetadata {
  readonly title: string;
  readonly labels: StringMap;
}

/** Saved choices for a particular Workflow identity. */
export interface SavedWorkflowChoices {
  readonly workflow: ResourceSelection<ResourceKind.Workflow>;
  readonly overrides: readonly WorkflowSlotOverride[];
}

/** Session defaults are authored intent, not flattened effective configuration. */
export interface SessionPreferences {
  readonly target?: RunTarget;
  readonly invocation: InvocationPreferences;
  readonly workflowChoices: readonly SavedWorkflowChoices[];
}

/** Session lifecycle is distinct from temporary read unavailability. */
export enum SessionLifecycle {
  Initializing = "initializing",
  Ready = "ready",
  Closing = "closing",
  DeletionFailed = "deletion-failed",
  Deleted = "deleted",
}

/** Aggregated activity facts for session lists and tabs. */
export interface SessionActivity {
  readonly running: number;
  readonly awaitingUser: number;
  readonly awaitingDependency: number;
}

/** Lightweight Session listing data. */
export interface SessionSummary {
  readonly reference: ResourceRef<ResourceKind.Session>;
  readonly title: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly lifecycle: SessionLifecycle;
  readonly activity: SessionActivity;
}

/** Coordinated deletion lifecycle. */
export enum SessionDeletionState {
  Cancelling = "cancelling",
  Settling = "settling",
  Deleting = "deleting",
  Failed = "failed",
  Deleted = "deleted",
}

/** Safe deletion progress without an executable retry token. */
export interface SessionDeletionRecord {
  readonly reference: ResourceRef<ResourceKind.SessionDeletion>;
  readonly state: SessionDeletionState;
  readonly remainingAdmissions: number;
  readonly remainingRuns: number;
  readonly remainingPublications: number;
  readonly problem?: SDKProblem;
}

/** Current deletion progress and optional retry action. */
export interface SessionDeletionSnapshot {
  readonly record: SessionDeletionRecord;
  readonly retry?: ActionOffer<ActionKind.RetrySessionDeletion>;
}

/**
 * Non-deleted Sessions include metadata and preferences.
 * Deleted Sessions retain identity and deletion time, not an editable value.
 *
 * Metadata and preference versions exclude streaming-output changes.
 */
export interface SessionSnapshot {
  readonly summary: SessionSummary;
  readonly metadata?: VersionedValue<SessionMetadata>;
  readonly preferences?: VersionedValue<SessionPreferences>;
  readonly deletion?: SessionDeletionSnapshot;
  readonly deletedAt?: string;
}

/** Session search scope. */
export enum SessionSearchScope {
  Titles = "titles",
  Content = "content",
}

/** Session list ordering. */
export enum SessionOrder {
  Recent = "recent",
  Relevance = "relevance",
}

/** Search and pagination share one domain request. */
export interface SessionQuery {
  readonly page?: PageRequest;
  readonly search?: string;
  readonly searchScope?: SessionSearchScope;
  readonly labels?: StringMap;
  readonly order?: SessionOrder;
}

/** Durable context and preferences, without an embedded execution-engine graph. */
export interface ISessionAPI {
  /** Lists or searches Sessions visible to the bound app. */
  list(
    request?: SessionQuery,
    options?: ReadOptions,
  ): Promise<ReadResult<Page<SessionSummary>>>;

  /** Reads current Session state or an authoritative deleted tombstone. */
  get(
    request: { readonly session: ResourceRef<ResourceKind.Session> },
    options?: ReadOptions,
  ): Promise<ReadResult<SessionSnapshot>>;

  /** Observes lifecycle, metadata, preferences, and activity facts. */
  observe(
    request: { readonly session: ResourceRef<ResourceKind.Session> },
    observer: Observer<SessionSnapshot>,
    options?: ObserveOptions,
  ): Subscription;

  /** Creates a Session without starting work. */
  create(
    request: {
      readonly metadata?: SessionMetadata;
      readonly preferences?: SessionPreferences;
    },
    options: CommandOptions,
  ): Promise<CommandResult<SessionSnapshot>>;

  /** Replaces authored metadata under its metadata-version guard. */
  replaceMetadata(
    request: {
      readonly session: ResourceRef<ResourceKind.Session>;
      readonly expectedVersion: string;
      readonly metadata: SessionMetadata;
    },
    options: CommandOptions,
  ): Promise<CommandResult<SessionSnapshot>>;

  /**
   * Replaces authored preferences completely.
   * Omitted preference fields restore inheritance.
   */
  replacePreferences(
    request: {
      readonly session: ResourceRef<ResourceKind.Session>;
      readonly expectedVersion: string;
      readonly preferences: SessionPreferences;
    },
    options: CommandOptions,
  ): Promise<CommandResult<SessionSnapshot>>;

  /**
   * Closes admission and future Session triggers, then settles owned work.
   * Commitment acknowledges deletion admission, not completed deletion.
   * Deletion does not undo external effects.
   */
  delete(
    request: {
      readonly session: ResourceRef<ResourceKind.Session>;
      readonly reason?: string;
    },
    options: CommandOptions,
  ): Promise<CommandResult<SessionDeletionSnapshot>>;

  /** Retries deletion using a current backend-offered action. */
  retryDeletion(
    request: { readonly action: ActionToken<ActionKind.RetrySessionDeletion> },
    options: CommandOptions,
  ): Promise<CommandResult<SessionDeletionSnapshot>>;

  /** Exports authorized semantic facts at one consistent read boundary. */
  export(
    request: {
      readonly session: ResourceRef<ResourceKind.Session>;
      readonly includePrivateTranscripts: boolean;
    },
    options?: ReadOptions,
  ): Promise<ReadResult<SemanticSessionExport>>;
}

// sdk/spec/transcripts/transcript.ts

/** Identifies a transcript generation and its current append boundary. */
export interface TranscriptBoundary {
  readonly generation: string;
  readonly head: string;
}

/** Roles of accepted transcript messages. */
export enum MessageRole {
  User = "user",
  Assistant = "assistant",
  Tool = "tool",
}

/** Accepted message lifecycle. */
export enum MessageState {
  Queued = "queued",
  Streaming = "streaming",
  Completed = "completed",
  Incomplete = "incomplete",
  Failed = "failed",
  Cancelled = "cancelled",
}

/**
 * Normalized message.
 *
 * Identity remains stable through streaming and settlement.
 * commandId correlates accepted input without matching text heuristically.
 */
export interface Message {
  readonly reference: ResourceRef<ResourceKind.Message>;
  readonly version: string;
  readonly role: MessageRole;
  readonly state: MessageState;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly content: Content;
  readonly commandId?: string;
  readonly run?: ResourceRef<ResourceKind.Run>;
  readonly activity?: ResourceRef<ResourceKind.Activity>;
  readonly attachments: readonly CapturedAttachment[];
  readonly configuration?: ConfigurationReport;
  readonly usage?: TokenUsage;
  readonly problem?: SDKProblem;
}

/** User-facing transcript entry categories. */
export enum TranscriptEntryKind {
  Message = "message",
  Activity = "activity",
  Notice = "notice",
}

/** An informational or terminal notice that is not fabricated model content. */
export interface TranscriptNotice {
  readonly run?: ResourceRef<ResourceKind.Run>;
  readonly severity: DiagnosticSeverity;
  readonly title: string;
  readonly content?: Content;
}

/**
 * Exactly the payload corresponding to kind is required.
 *
 * Entries arrive in authoritative order. position is not parsed by apps.
 * Historical activity entries contain facts, not live action tokens.
 */
export interface TranscriptEntry {
  readonly id: string;
  readonly position: string;
  readonly occurredAt: string;
  readonly kind: TranscriptEntryKind;
  readonly message?: Message;
  readonly activity?: ActivityRecord;
  readonly notice?: TranscriptNotice;
}

/** Traversal direction for transcript pagination. */
export enum TranscriptDirection {
  Older = "older",
  Newer = "newer",
}

/** owner must identify a Session, Run, or transcript-bearing Activity. */
export interface TranscriptQuery {
  readonly owner: ResourceRef;
  readonly boundary?: TranscriptBoundary;
  readonly page?: PageRequest;
  readonly direction?: TranscriptDirection;
}

/** A transcript page composes generic pagination with branch identity. */
export interface TranscriptPage {
  readonly page: Page<TranscriptEntry>;
  readonly boundary: TranscriptBoundary;
}

/** A bounded complete tail window delivered during observation. */
export interface TranscriptWindow {
  readonly owner: ResourceRef;
  readonly boundary: TranscriptBoundary;
  readonly entries: readonly TranscriptEntry[];
  readonly olderCursor?: string;
}

/** Shared and private transcripts use the same normalized read contract. */
export interface ITranscriptAPI {
  /** Reads an authorized transcript page. Private content is never auto-published. */
  list(
    request: TranscriptQuery,
    options?: ReadOptions,
  ): Promise<ReadResult<TranscriptPage>>;

  /** Reads one accepted message. */
  getMessage(
    request: { readonly message: ResourceRef<ResourceKind.Message> },
    options?: ReadOptions,
  ): Promise<ReadResult<Message>>;

  /**
   * Replaces the previous tail window on each delivery.
   * A changed generation invalidates previously cached pages.
   */
  observe(
    request: {
      readonly owner: ResourceRef;
      readonly tailSize?: number;
    },
    observer: Observer<TranscriptWindow>,
    options?: ObserveOptions,
  ): Subscription;
}
```

## Workflows and triggers

```ts
// sdk/spec/workflows/workflow.ts

/** A Workflow selection and its authored public-slot overrides. */
export interface WorkflowSelection {
  readonly workflow: ResourceSelection<ResourceKind.Workflow>;
  readonly overrides: readonly WorkflowSlotOverride[];
}

/** Lightweight Workflow information. */
export interface WorkflowSummary {
  readonly resource: CatalogDescriptor<ResourceKind.Workflow>;
  readonly interactionStyle: EntryInteractionStyle;
  readonly inputSchema?: JsonSchema;
  readonly outputSchema?: JsonSchema;
}

/** Workflow features used to decide whether optional controls are useful. */
export interface WorkflowDetails {
  readonly summary: WorkflowSummary;
  readonly configurableSlots: boolean;
  readonly triggers: boolean;
}

/** Workflow discovery filters. */
export interface WorkflowQuery {
  readonly catalog?: CatalogQuery;
}

/** A compatible public target option. ApplicationDefault is not a slot choice. */
export interface WorkflowSlotChoice {
  readonly target: RunTarget;
  readonly displayName: string;
  readonly description?: string;
  readonly availability: Availability;
}

/** Effective source of a slot value. */
export enum WorkflowSlotValueSource {
  Definition = "definition",
  Session = "session",
  Run = "run",
}

/** Current effective slot values for display. */
export interface WorkflowSlotValue {
  readonly target?: WorkflowSlotChoice;
  readonly preferences?: InvocationPreferences;
  readonly toolOptions?: JsonValue;
  readonly scheduling?: ToolScheduling;
  readonly source: WorkflowSlotValueSource;
}

/** Declares independently editable aspects of a public slot. */
export interface WorkflowSlotCapabilities {
  readonly target: boolean;
  readonly preferences: boolean;
  readonly toolOptions: boolean;
  readonly scheduling: boolean;
}

/**
 * Stable public slot identity scoped to a Workflow definition.
 * It can represent a participant binding or an operation destination.
 * It must not be interpreted as a backend call path.
 */
export interface WorkflowSlot {
  readonly id: string;
  readonly displayName: string;
  readonly description?: string;
  readonly targetKinds: readonly RunTargetKind[];
  readonly current: WorkflowSlotValue;
  readonly capabilities: WorkflowSlotCapabilities;
}

/** Selects a custom slot value or restores the Workflow definition value. */
export enum WorkflowSlotOverrideKind {
  Set = "set",
  DefinitionDefault = "definition-default",
}

/** DefinitionDefault excludes all custom-value fields. */
export interface WorkflowSlotOverride {
  readonly slotId: string;
  readonly kind: WorkflowSlotOverrideKind;
  readonly target?: RunTarget;
  readonly preferences?: InvocationPreferences;
  readonly toolOptions?: ValuePreference<JsonValue>;
  readonly scheduling?: ValuePreference<ToolScheduling>;
}

/** Workflow entry requirements used by both forms and chat-style composers. */
export interface WorkflowEntry {
  readonly workflow: CapturedResource<ResourceKind.Workflow>;
  readonly description: InvocationDescription;
  readonly slots: readonly WorkflowSlot[];
  readonly triggers: readonly TriggerDefinition[];
}

/** Compatible choices are discovered by the backend, not supplied as artifacts. */
export interface WorkflowSlotQuery {
  readonly workflow: ResourceSelection<ResourceKind.Workflow>;
  readonly slotId: string;
  readonly session?: ResourceRef<ResourceKind.Session>;
  readonly search?: string;
  readonly page?: PageRequest;
}

/** Optional Workflow capability domain. Execution still uses IRunAPI. */
export interface IWorkflowAPI {
  readonly catalog: ICatalogAPI<
    ResourceKind.Workflow,
    WorkflowQuery,
    WorkflowSummary,
    WorkflowDetails
  >;

  readonly triggers: IWorkflowTriggerAPI;

  /** Reads the default Workflow visible to the app. */
  getDefault(
    options?: ReadOptions,
  ): Promise<ReadResult<DefaultSelection<ResourceKind.Workflow>>>;

  /** Reads public input, slot, and trigger descriptions. */
  describe(
    request: {
      readonly workflow: WorkflowSelection;
      readonly session?: ResourceRef<ResourceKind.Session>;
      readonly preferences?: InvocationPreferences;
    },
    options?: ReadOptions,
  ): Promise<ReadResult<WorkflowEntry>>;

  /** Lists compatible targets for a declared public slot. */
  listSlotChoices(
    request: WorkflowSlotQuery,
    options?: ReadOptions,
  ): Promise<ReadResult<Page<WorkflowSlotChoice>>>;

  /** Sends a declared signal to an authorized running execution. */
  signal(
    request: {
      readonly run: ResourceRef<ResourceKind.Run>;
      readonly name: string;
      readonly data: JsonValue;
      readonly correlation?: JsonValue;
    },
    options: CommandOptions,
  ): Promise<CommandResult<ActionAdmission>>;
}

// sdk/spec/workflows/trigger.ts

/** Trigger entry categories. */
export enum TriggerKind {
  Event = "event",
  Schedule = "schedule",
}

/** Event-trigger behavior is declared by the Workflow. */
export enum TriggerEventBehavior {
  Start = "start",
  Signal = "signal",
  StartOrSignal = "start-or-signal",
}

/** Behavior when another occurrence is still active. */
export enum TriggerOverlap {
  Allow = "allow",
  Skip = "skip",
  Queue = "queue",
  Replace = "replace",
}

/** Handling of occurrences missed while the runtime was unavailable. */
export enum TriggerMissedMode {
  Skip = "skip",
  Latest = "latest",
  CatchUp = "catch-up",
}

/** Declared schedule forms. */
export enum ScheduleKind {
  Interval = "interval",
  Calendar = "calendar",
}

/** Explicit calendar syntax avoids an implicit backend parser dependency. */
export enum CalendarSyntax {
  Cron5 = "cron-5",
  Cron6 = "cron-6",
  Extension = "extension",
}

/** Calendar schedules require a time zone and identified syntax. */
export interface CalendarSchedule {
  readonly syntax: CalendarSyntax;
  readonly extensionSyntaxId?: string;
  readonly expression: string;
  readonly timeZone: string;
}

/** Interval requires intervalMs; Calendar requires calendar. */
export interface TriggerSchedule {
  readonly kind: ScheduleKind;
  readonly intervalMs?: number;
  readonly calendar?: CalendarSchedule;
  readonly overlap: TriggerOverlap;
  readonly missed: TriggerMissedMode;
  readonly maxCatchUpOccurrences?: number;
}

/** Declared event input and correlation requirements. */
export interface TriggerEventDefinition {
  readonly eventName: string;
  readonly behavior: TriggerEventBehavior;
  readonly dataSchema: JsonSchema;
  readonly correlationSchema?: JsonSchema;
}

/** Exactly the payload corresponding to kind is required. */
export interface TriggerDefinition {
  readonly name: string;
  readonly displayName: string;
  readonly description?: string;
  readonly kind: TriggerKind;
  readonly event?: TriggerEventDefinition;
  readonly schedule?: TriggerSchedule;
}

/** Registration lifecycle. Disabling does not cancel existing Runs. */
export enum TriggerRegistrationState {
  Active = "active",
  Disabled = "disabled",
  Removed = "removed",
}

/** Captured invocation facts remain fixed until an explicit replacement. */
export interface TriggerCapture {
  readonly workflow: WorkflowSelection;
  readonly preferences: InvocationPreferences;
  readonly limits?: RunLimits;
  readonly configuration: ConfigurationReport;
}

/** One registered trigger owned by a Session. */
export interface TriggerRegistration {
  readonly reference: ResourceRef<ResourceKind.Trigger>;
  readonly version: string;
  readonly session: ResourceRef<ResourceKind.Session>;
  readonly definition: TriggerDefinition;
  readonly state: TriggerRegistrationState;
  readonly capture: TriggerCapture;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly nextOccurrenceAt?: string;
  readonly lastOccurrenceAt?: string;
  readonly replacedBy?: ResourceRef<ResourceKind.Trigger>;
}

/** Guard for replacing an existing registration capture. */
export interface TriggerReplacement {
  readonly trigger: ResourceRef<ResourceKind.Trigger>;
  readonly expectedVersion: string;
}

/** Trigger occurrence outcomes. */
export enum TriggerOccurrenceState {
  Accepted = "accepted",
  Started = "started",
  Signalled = "signalled",
  Queued = "queued",
  Skipped = "skipped",
  Replaced = "replaced",
  Failed = "failed",
}

/** Safe trigger history without interpreter registrations or program snapshots. */
export interface TriggerOccurrence {
  readonly eventId: string;
  readonly occurredAt: string;
  readonly state: TriggerOccurrenceState;
  readonly runs: readonly ResourceRef<ResourceKind.Run>[];
  readonly problem?: SDKProblem;
}

/** Runtime trigger operations for app-owned Sessions. */
export interface IWorkflowTriggerAPI {
  /** Lists registrations for a Session. */
  list(
    request: {
      readonly session: ResourceRef<ResourceKind.Session>;
      readonly page?: PageRequest;
    },
    options?: ReadOptions,
  ): Promise<ReadResult<Page<TriggerRegistration>>>;

  /** Reads one registration and its captured invocation. */
  get(
    request: { readonly trigger: ResourceRef<ResourceKind.Trigger> },
    options?: ReadOptions,
  ): Promise<ReadResult<TriggerRegistration>>;

  /** Observes state and occurrence-timing changes. */
  observe(
    request: { readonly trigger: ResourceRef<ResourceKind.Trigger> },
    observer: Observer<TriggerRegistration>,
    options?: ObserveOptions,
  ): Subscription;

  /** Captures invocation settings and registers the specified declared triggers. */
  register(
    request: {
      readonly session: ResourceRef<ResourceKind.Session>;
      readonly workflow: WorkflowSelection;
      readonly triggerNames: readonly string[];
      readonly preferences?: InvocationPreferences;
      readonly limits?: RunLimits;
      readonly replace?: readonly TriggerReplacement[];
    },
    options: CommandOptions,
  ): Promise<CommandResult<readonly TriggerRegistration[]>>;

  /** Enables or disables future occurrences without changing the capture. */
  setEnabled(
    request: {
      readonly trigger: ResourceRef<ResourceKind.Trigger>;
      readonly expectedVersion: string;
      readonly enabled: boolean;
    },
    options: CommandOptions,
  ): Promise<CommandResult<TriggerRegistration>>;

  /** Removes registration for future occurrences. Existing Runs remain facts. */
  remove(
    request: {
      readonly trigger: ResourceRef<ResourceKind.Trigger>;
      readonly expectedVersion: string;
    },
    options: CommandOptions,
  ): Promise<CommandResult<TriggerRegistration>>;

  /**
   * Accepts an event from the bound app scope.
   * eventId deduplicates source events in addition to commandId.
   * Caller-supplied source or actor impersonation is not supported.
   */
  acceptEvent(
    request: {
      readonly session: ResourceRef<ResourceKind.Session>;
      readonly eventId: string;
      readonly name: string;
      readonly data: JsonValue;
      readonly correlation?: JsonValue;
      readonly occurredAt: string;
    },
    options: CommandOptions,
  ): Promise<CommandResult<TriggerOccurrence>>;

  /** Lists public occurrence history. */
  listOccurrences(
    request: {
      readonly trigger: ResourceRef<ResourceKind.Trigger>;
      readonly page?: PageRequest;
    },
    options?: ReadOptions,
  ): Promise<ReadResult<Page<TriggerOccurrence>>>;
}
```

## Embedded applications

```ts
// sdk/spec/embeddedapps/embedded_app.ts

/** Supported embedded application protocols. */
export enum EmbeddedAppProtocol {
  MCPApp = "mcp-app",
}

/** Lifetime and authority of one rendered view. */
export enum EmbeddedViewState {
  Active = "active",
  ReadOnly = "read-only",
  Closed = "closed",
  Expired = "expired",
}

/** Host capabilities that may be granted to an isolated view. */
export enum EmbeddedPermission {
  Camera = "camera",
  Microphone = "microphone",
  Geolocation = "geolocation",
  ClipboardWrite = "clipboard-write",
}

/** Application descriptor produced by accepted runtime output. */
export interface EmbeddedAppDescriptor {
  readonly reference: ResourceRef<ResourceKind.EmbeddedApp>;
  readonly owner: ResourceRef;
  readonly session?: ResourceRef<ResourceKind.Session>;
  readonly integration: ResourceRef<ResourceKind.Integration>;
  readonly displayName: string;
  readonly protocol: EmbeddedAppProtocol;
  readonly availability: Availability;
}

/** App-owned view lease. It does not expose arbitrary server routing. */
export interface EmbeddedView {
  readonly reference: ResourceRef<ResourceKind.EmbeddedView>;
  readonly app: ResourceRef<ResourceKind.EmbeddedApp>;
  readonly owner: ResourceRef;
  readonly state: EmbeddedViewState;
  readonly expiresAt: string;
  readonly toolCalls: boolean;
  readonly resourceReads: boolean;
  readonly contextUpdates: boolean;
}

/** Effective sandbox restrictions, not untrusted application declarations. */
export interface EmbeddedSandboxPolicy {
  readonly connectOrigins: readonly string[];
  readonly resourceOrigins: readonly string[];
  readonly frameOrigins: readonly string[];
  readonly baseOrigins: readonly string[];
  readonly permissions: readonly EmbeddedPermission[];

  /**
   * The trusted renderer always isolates origin.
   * There is deliberately no allowSameOrigin setting.
   */
}

/** HTML remains untrusted even after the resource is authorized. */
export interface EmbeddedDocument {
  readonly mediaType: string;
  readonly html: string;
  readonly sandbox: EmbeddedSandboxPolicy;
}

/** Context updates are staged, not immediate model invocations. */
export enum AppContextUpdateState {
  AwaitingApproval = "awaiting-approval",
  Staged = "staged",
  Consumed = "consumed",
  Discarded = "discarded",
}

/** At least one of content or data is required. */
export interface AppContextUpdateInput {
  readonly content?: Content;
  readonly data?: JsonValue;
  readonly displayName?: string;
}

/** Server-authored owner, source, and lifecycle facts. */
export interface AppContextUpdate {
  readonly reference: ResourceRef<ResourceKind.AppContextUpdate>;
  readonly version: string;
  readonly owner: ResourceRef;
  readonly app: ResourceRef<ResourceKind.EmbeddedApp>;
  readonly state: AppContextUpdateState;
  readonly input: AppContextUpdateInput;
  readonly interaction?: ResourceRef<ResourceKind.Interaction>;
  readonly createdAt: string;
}

/** Execution-facing embedded-app operations, separate from frame rendering. */
export interface IEmbeddedAppAPI {
  /** Reads the authorized application descriptor. */
  get(
    request: { readonly app: ResourceRef<ResourceKind.EmbeddedApp> },
    options?: ReadOptions,
  ): Promise<ReadResult<EmbeddedAppDescriptor>>;

  /** Opens a bounded view lease for one accepted application instance. */
  open(
    request: { readonly app: ResourceRef<ResourceKind.EmbeddedApp> },
    options: CommandOptions,
  ): Promise<CommandResult<EmbeddedView>>;

  /** Reads current view lifetime and allowed operations. */
  getView(
    request: { readonly view: ResourceRef<ResourceKind.EmbeddedView> },
    options?: ReadOptions,
  ): Promise<ReadResult<EmbeddedView>>;

  /** Renews an authorized lease; revoked views cannot be revived by renewal. */
  renewView(
    request: { readonly view: ResourceRef<ResourceKind.EmbeddedView> },
    options: CommandOptions,
  ): Promise<CommandResult<EmbeddedView>>;

  /** Closes the view without claiming cancellation of already admitted Tools. */
  close(
    request: { readonly view: ResourceRef<ResourceKind.EmbeddedView> },
    options: CommandOptions,
  ): Promise<CommandResult<EmbeddedView>>;

  /** Reads the document with effective sandbox restrictions. */
  readDocument(
    request: { readonly view: ResourceRef<ResourceKind.EmbeddedView> },
    options?: ReadOptions,
  ): Promise<ReadResult<EmbeddedDocument>>;

  /** Reads a protocol-local URI after same-integration and resource checks. */
  readResource(
    request: {
      readonly view: ResourceRef<ResourceKind.EmbeddedView>;
      readonly uri: string;
    },
    options?: ReadOptions,
  ): Promise<ReadResult<Content>>;

  /**
   * Derives origin and integration from the view.
   * The caller cannot change server identity or claim a user-origin Tool call.
   */
  invokeTool(
    request: {
      readonly view: ResourceRef<ResourceKind.EmbeddedView>;
      readonly toolName: string;
      readonly arguments?: JsonObject;
    },
    options: CommandOptions,
  ): Promise<CommandResult<RunAdmission>>;

  /** Stages context under policy and approval; never silently submits it. */
  stageContext(
    request: {
      readonly view: ResourceRef<ResourceKind.EmbeddedView>;
      readonly update: AppContextUpdateInput;
    },
    options: CommandOptions,
  ): Promise<CommandResult<AppContextUpdate>>;

  /** Reads the accepted context-update lifecycle. */
  getContextUpdate(
    request: { readonly update: ResourceRef<ResourceKind.AppContextUpdate> },
    options?: ReadOptions,
  ): Promise<ReadResult<AppContextUpdate>>;

  /** Observes approval, staging, consumption, or discard. */
  observeContextUpdate(
    request: { readonly update: ResourceRef<ResourceKind.AppContextUpdate> },
    observer: Observer<AppContextUpdate>,
    options?: ObserveOptions,
  ): Subscription;
}
```

## App documents and export

```ts
// sdk/spec/documents/document.ts

/** Application business-document lifecycle. */
export enum AppDocumentState {
  Available = "available",
  Deleted = "deleted",
}

/** Lightweight document metadata. This is not a capability-registry artifact. */
export interface AppDocumentSummary {
  readonly reference: ResourceRef<ResourceKind.AppDocument>;
  readonly version: string;
  readonly collection: string;
  readonly title: string;
  readonly schemaVersion: string;
  readonly labels: StringMap;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** App-owned document contents, never automatically sent to a model. */
export interface AppDocument {
  readonly summary: AppDocumentSummary;
  readonly data: JsonValue;
}

/** Observation result including an explicit deletion state. */
export interface AppDocumentSnapshot {
  readonly state: AppDocumentState;
  readonly reference: ResourceRef<ResourceKind.AppDocument>;
  readonly document?: AppDocument;
  readonly deletedAt?: string;
}

/** Complete authored value used for document creation and replacement. */
export interface AppDocumentValue {
  readonly title: string;
  readonly schemaVersion: string;
  readonly labels: StringMap;
  readonly data: JsonValue;
}

/** Optional app-private storage for lessons, diagrams, and similar business data. */
export interface IAppDocumentAPI {
  /** Lists documents in one app-owned collection. */
  list(
    request: {
      readonly collection: string;
      readonly labels?: StringMap;
      readonly page?: PageRequest;
    },
    options?: ReadOptions,
  ): Promise<ReadResult<Page<AppDocumentSummary>>>;

  /** Reads a document or an authoritative deletion snapshot. */
  get(
    request: { readonly document: ResourceRef<ResourceKind.AppDocument> },
    options?: ReadOptions,
  ): Promise<ReadResult<AppDocumentSnapshot>>;

  /** Observes changes without allowing last-write-wins replacement. */
  observe(
    request: { readonly document: ResourceRef<ResourceKind.AppDocument> },
    observer: Observer<AppDocumentSnapshot>,
    options?: ObserveOptions,
  ): Subscription;

  /** Creates an application document under collection quotas. */
  create(
    request: {
      readonly collection: string;
      readonly value: AppDocumentValue;
    },
    options: CommandOptions,
  ): Promise<CommandResult<AppDocument>>;

  /** Replaces data and metadata under an explicit version guard. */
  replace(
    request: {
      readonly document: ResourceRef<ResourceKind.AppDocument>;
      readonly expectedVersion: string;
      readonly value: AppDocumentValue;
    },
    options: CommandOptions,
  ): Promise<CommandResult<AppDocument>>;

  /** Deletes an app document without altering referenced runtime history. */
  delete(
    request: {
      readonly document: ResourceRef<ResourceKind.AppDocument>;
      readonly expectedVersion: string;
    },
    options: CommandOptions,
  ): Promise<CommandResult<AppDocumentSnapshot>>;
}

// sdk/spec/sessions/export.ts

/** Archived Session values exclude current action tokens. */
export interface ExportedSession {
  readonly summary: SessionSummary;
  readonly metadata: VersionedValue<SessionMetadata>;
  readonly preferences: VersionedValue<SessionPreferences>;
  readonly deletion?: SessionDeletionRecord;
}

/** Archived execution facts exclude current control and response tokens. */
export interface ExportedRun {
  readonly record: RunRecord;
  readonly invocation: RunInvocation;
  readonly activities: readonly ActivityRecord[];
  readonly attempts: readonly ActivityAttempt[];
  readonly effects: readonly EffectRecord[];
  readonly interactions: readonly InteractionRecord[];
}

/** One authorized transcript captured for export. */
export interface ExportedTranscript {
  readonly owner: ResourceRef;
  readonly boundary: TranscriptBoundary;
  readonly entries: readonly TranscriptEntry[];
}

/** Export formats are explicitly versioned public records. */
export enum SessionExportFormat {
  SemanticSession = "semantic-session",
}

/**
 * Semantic export, not an execution-engine checkpoint.
 *
 * Binary assets are referenced rather than embedded.
 * Only authorized private transcripts are included.
 * Expired authorizations and reusable action tokens are not exported.
 */
export interface SemanticSessionExport {
  readonly format: SessionExportFormat;
  readonly version: number;
  readonly exportedAt: string;
  readonly referenceNamespace: string;
  readonly session: ExportedSession;
  readonly transcripts: readonly ExportedTranscript[];
  readonly runs: readonly ExportedRun[];
  readonly triggers: readonly TriggerRegistration[];
  readonly attachments: readonly CapturedAttachment[];
  readonly assets: readonly Asset[];
  readonly diagnostics: readonly Diagnostic[];
}
```

## File-change operations

This optional domain gives shared diff components an app-facing write boundary. Parsing a diff and applying it remain different operations.

```ts
// sdk/spec/filechanges/file_change.ts

/** Supported semantic file changes. */
export enum FileChangeKind {
  Create = "create",
  Modify = "modify",
  Delete = "delete",
  Rename = "rename",
}

/** Hunk-line categories in a parsed patch. */
export enum DiffLineKind {
  Context = "context",
  Added = "added",
  Removed = "removed",
}

/** One parsed hunk line. It carries no file-access authority. */
export interface DiffLine {
  readonly kind: DiffLineKind;
  readonly text: string;
}

/** One hunk with positions in the old and new text. */
export interface DiffHunk {
  readonly id: string;
  readonly oldStart: number;
  readonly oldCount: number;
  readonly newStart: number;
  readonly newCount: number;
  readonly lines: readonly DiffLine[];
}

/** Parsed patch section. Paths are untrusted identifiers until authorized. */
export interface PatchFile {
  readonly id: string;
  readonly kind: FileChangeKind;
  readonly oldPath?: string;
  readonly newPath?: string;
  readonly hunks: readonly DiffHunk[];
  readonly sourceRange: TextRange;
}

/** Pure parsing output for display and selection. */
export interface PatchDocument {
  readonly source: string;
  readonly files: readonly PatchFile[];
  readonly diagnostics: readonly Diagnostic[];
}

/** Selects all hunks or an explicit subset. */
export enum PatchHunkSelectionMode {
  All = "all",
  Selected = "selected",
}

/** Selected requires hunkIds. All excludes hunkIds. */
export interface PatchFileSelection {
  readonly fileId: string;
  readonly mode: PatchHunkSelectionMode;
  readonly hunkIds?: readonly string[];
}

/** Authorized target forms. */
export enum PatchTargetKind {
  FileGrant = "file-grant",
  DirectoryRelative = "directory-relative",
}

/**
 * Explicit target authority for one patch file.
 *
 * FileGrant requires file.
 * DirectoryRelative requires directory and relativePath.
 * Relative paths cannot escape their grant, including through symbolic links.
 */
export interface PatchTarget {
  readonly fileId: string;
  readonly kind: PatchTargetKind;
  readonly file?: ResourceRef<ResourceKind.FileGrant>;
  readonly directory?: ResourceRef<ResourceKind.DirectoryGrant>;
  readonly relativePath?: string;
  readonly renameDestination?: string;
}

/** Backend dry-run status for one selected change. */
export enum FileChangeReviewState {
  Ready = "ready",
  NeedsTarget = "needs-target",
  Conflict = "conflict",
  Denied = "denied",
  Invalid = "invalid",
}

/** Reviewed change information suitable for a diff viewer. */
export interface ReviewedFileChange {
  readonly fileId: string;
  readonly displayName: string;
  readonly state: FileChangeReviewState;
  readonly message?: string;
  readonly expectedContentVersion?: string;
}

/**
 * An immutable review binds exact patch text, selections, targets, and
 * expected target content versions.
 */
export interface FileChangeReview {
  readonly reference: ResourceRef<ResourceKind.FileChangeReview>;
  readonly version: string;
  readonly expiresAt: string;
  readonly changes: readonly ReviewedFileChange[];
  readonly diagnostics: readonly Diagnostic[];
}

/** Application lifecycle; stopping does not undo submitted writes. */
export enum FileChangeApplicationState {
  WaitingApproval = "waiting-approval",
  Running = "running",
  Completed = "completed",
  Partial = "partial",
  Failed = "failed",
  Cancelled = "cancelled",
  Uncertain = "uncertain",
}

/** Per-file write outcome. */
export enum FileChangeOutcomeState {
  Pending = "pending",
  Applied = "applied",
  Skipped = "skipped",
  Failed = "failed",
  Uncertain = "uncertain",
}

/** Explicit result for each reviewed file change. */
export interface FileChangeOutcome {
  readonly fileId: string;
  readonly state: FileChangeOutcomeState;
  readonly resultingContentVersion?: string;
  readonly problem?: SDKProblem;
}

/** Durable progress for an admitted patch application. */
export interface FileChangeApplication {
  readonly reference: ResourceRef<ResourceKind.FileChangeApplication>;
  readonly review: ResourceRef<ResourceKind.FileChangeReview>;
  readonly state: FileChangeApplicationState;
  readonly outcomes: readonly FileChangeOutcome[];
  readonly interaction?: ResourceRef<ResourceKind.Interaction>;
  readonly problem?: SDKProblem;
}

/** Optional authorized file-change port for diff-capable apps. */
export interface IFileChangeAPI {
  /**
   * Performs a dry run. No file is changed.
   * The implementation reparses and validates the patch rather than trusting
   * frontend-generated hunk IDs or target suggestions.
   */
  review(
    request: {
      readonly patch: PatchDocument;
      readonly selections: readonly PatchFileSelection[];
      readonly targets: readonly PatchTarget[];
    },
    options?: RequestOptions,
  ): Promise<ReadResult<FileChangeReview>>;

  /**
   * Applies exactly the reviewed change set after rechecking content versions,
   * grants, and required approval. Stale review data is rejected.
   *
   * Multi-file writes are not assumed to be a filesystem transaction.
   */
  apply(
    request: {
      readonly review: ResourceRef<ResourceKind.FileChangeReview>;
      readonly expectedVersion: string;
    },
    options: CommandOptions,
  ): Promise<CommandResult<FileChangeApplication>>;

  /** Reads actual application progress after reconnect or lost acknowledgement. */
  getApplication(
    request: {
      readonly application: ResourceRef<ResourceKind.FileChangeApplication>;
    },
    options?: ReadOptions,
  ): Promise<ReadResult<FileChangeApplication>>;

  /** Observes per-file results without replaying writes. */
  observeApplication(
    request: {
      readonly application: ResourceRef<ResourceKind.FileChangeApplication>;
    },
    observer: Observer<FileChangeApplication>,
    options?: ObserveOptions,
  ): Subscription;

  /** Stops remaining work. Already submitted writes may still finish. */
  cancelApplication(
    request: {
      readonly application: ResourceRef<ResourceKind.FileChangeApplication>;
    },
    options: CommandOptions,
  ): Promise<CommandResult<FileChangeApplication>>;
}
```

## Host services

```ts
// sdk/spec/host/host.ts

/** Structured logging levels. */
export enum LogLevel {
  Debug = "debug",
  Information = "information",
  Warning = "warning",
  Error = "error",
}

/** Log data must not include secrets or opaque provider continuation material. */
export interface LogEntry {
  readonly level: LogLevel;
  readonly event: string;
  readonly message?: string;
  readonly fields?: JsonObject;
  readonly problem?: SDKProblem;
}

/** A local logging port; it is not a backend domain mutation. */
export interface ILogger {
  write(entry: LogEntry): void;
  withContext(fields: JsonObject): ILogger;
}

/** Requested host access. Grants cannot be upgraded by editing their metadata. */
export enum FileAccessMode {
  Read = "read",
  Write = "write",
  ReadWrite = "read-write",
}

/** Open file-filter values are intentional; extensions and MIME types are registries. */
export interface FileAcceptFilter {
  readonly displayName: string;
  readonly mediaTypes?: readonly string[];
  readonly extensions?: readonly string[];
}

/** Authorized file handle, not a native path. */
export interface GrantedFile {
  readonly reference: ResourceRef<ResourceKind.FileGrant>;
  readonly displayName: string;
  readonly mediaType?: string;
  readonly sizeBytes?: number;
  readonly relativePath?: string;
  readonly access: FileAccessMode;
  readonly expiresAt?: string;
}

/** Authorized directory handle for bounded enumeration or explicitly allowed writes. */
export interface GrantedDirectory {
  readonly reference: ResourceRef<ResourceKind.DirectoryGrant>;
  readonly displayName: string;
  readonly access: FileAccessMode;
  readonly expiresAt?: string;
}

/** User cancellation is a normal picker outcome. */
export enum PickerState {
  Selected = "selected",
  Cancelled = "cancelled",
}

/** Selected requires files. Cancelled excludes files. */
export interface FilePickerResult {
  readonly state: PickerState;
  readonly files?: readonly GrantedFile[];
}

/** Selected requires directory. Cancelled excludes directory. */
export interface DirectoryPickerResult {
  readonly state: PickerState;
  readonly directory?: GrantedDirectory;
}

/** Outcome of requesting access to a user-supplied native path. */
export enum PathAccessState {
  File = "file",
  Directory = "directory",
  Denied = "denied",
}

/** Exactly the payload corresponding to state is present. */
export interface PathAccessResult {
  readonly requestedPath: string;
  readonly state: PathAccessState;
  readonly file?: GrantedFile;
  readonly directory?: GrantedDirectory;
  readonly problem?: SDKProblem;
}

/** Directory enumeration reports skipped entries rather than silently dropping them. */
export interface DirectoryFilePage {
  readonly page: Page<GrantedFile>;
  readonly skipped: readonly {
    readonly relativePath: string;
    readonly reason: string;
  }[];
  readonly truncated: boolean;
}

/** Save-source categories. */
export enum SaveSourceKind {
  Text = "text",
  Bytes = "bytes",
  Asset = "asset",
}

/** Exactly the payload corresponding to kind is required. */
export interface SaveSource {
  readonly kind: SaveSourceKind;
  readonly text?: string;
  readonly bytes?: Uint8Array;
  readonly asset?: ResourceRef<ResourceKind.Asset>;
  readonly mediaType?: string;
}

/** Save-dialog completion. */
export enum SaveState {
  Saved = "saved",
  Cancelled = "cancelled",
}

/** Device-facing file access, separate from capability and invocation contracts. */
export interface IHostFileAPI {
  /** Opens a read-authorized file picker. */
  pickFiles(
    request: {
      readonly multiple: boolean;
      readonly accept?: readonly FileAcceptFilter[];
    },
    options?: RequestOptions,
  ): Promise<ReadResult<FilePickerResult>>;

  /** Opens a directory picker with explicit requested access. */
  pickDirectory(
    request: {
      readonly title?: string;
      readonly access: FileAccessMode;
    },
    options?: RequestOptions,
  ): Promise<ReadResult<DirectoryPickerResult>>;

  /**
   * Optional native-host operation for user-supplied paths.
   * It requests access rather than assuming that a path is authorized.
   */
  requestPathAccess?(
    request: {
      readonly paths: readonly string[];
      readonly access: FileAccessMode;
    },
    options?: RequestOptions,
  ): Promise<ReadResult<readonly PathAccessResult[]>>;

  /** Enumerates authorized files with bounded pagination. */
  listDirectoryFiles(
    request: {
      readonly directory: ResourceRef<ResourceKind.DirectoryGrant>;
      readonly recursive: boolean;
      readonly page?: PageRequest;
    },
    options?: RequestOptions,
  ): Promise<ReadResult<DirectoryFilePage>>;

  /** Redeems a read grant without exposing a native path to the consumer. */
  read(
    request: {
      readonly file: ResourceRef<ResourceKind.FileGrant>;
      readonly offset?: number;
      readonly length?: number;
    },
    options?: RequestOptions,
  ): Promise<ReadResult<BinaryChunk>>;

  /** Saves through a host-controlled destination dialog. */
  save(
    request: {
      readonly suggestedFileName: string;
      readonly source: SaveSource;
      readonly accept?: readonly FileAcceptFilter[];
    },
    options?: RequestOptions,
  ): Promise<ReadResult<SaveState>>;
}

/** Drop payloads carry authorized handles rather than backend-built attachments. */
export interface HostDrop {
  readonly id: string;
  readonly files: readonly GrantedFile[];
  readonly directories: readonly GrantedDirectory[];
  readonly clientX: number;
  readonly clientY: number;
  readonly diagnostics: readonly Diagnostic[];
}

/** Browser-only drop registration scoped to an app-owned element. */
export interface IHostDropAPI {
  register(
    request: { readonly element: HTMLElement },
    listener: (drop: HostDrop) => void,
  ): Subscription;
}

/** Host link-opening outcomes. */
export enum OpenLinkState {
  Opened = "opened",
  Denied = "denied",
  Cancelled = "cancelled",
}

/** External navigation with host validation and required consent. */
export interface IHostLinkAPI {
  /**
   * Embedded-origin requests retain their view identity.
   * No caller-supplied approved flag can bypass host consent.
   */
  open(
    request: {
      readonly url: string;
      readonly sourceView?: ResourceRef<ResourceKind.EmbeddedView>;
    },
    options?: RequestOptions,
  ): Promise<ReadResult<OpenLinkState>>;
}

/** Theme vocabulary used by optional browser presentation. */
export enum AppearanceTheme {
  Light = "light",
  Dark = "dark",
}

/** Appearance data contains no execution authority. */
export interface Appearance {
  readonly theme: AppearanceTheme;
  readonly locale?: string;
  readonly timeZone?: string;
}

/** Approved request to place editable text in the owning app's draft. */
export interface EmbeddedDraftRequest {
  readonly view: ResourceRef<ResourceKind.EmbeddedView>;
  readonly owner: ResourceRef;
  readonly session?: ResourceRef<ResourceKind.Session>;
  readonly text: string;
}

/** Events emitted by the trusted embedded renderer. */
export interface EmbeddedViewEvents {
  /** Requests a draft only. It never means automatic submission. */
  onDraft(request: EmbeddedDraftRequest): void;
  onProblem(problem: SDKProblem): void;
}

/** Local rendered-view handle. */
export interface EmbeddedViewHandle {
  readonly view: ResourceRef<ResourceKind.EmbeddedView>;
  updateAppearance(appearance: Appearance): void;

  /**
   * Removes the frame, closes the lease, and stops view-local callbacks.
   * Already admitted work can still finish.
   */
  dispose(): Promise<void>;
}

/**
 * Trusted browser renderer.
 *
 * Owns protocol negotiation, sandbox/CSP enforcement, message validation,
 * consent UI, request correlation, and teardown.
 *
 * Embedded content never receives AppSDK or host service objects directly.
 */
export interface IHostEmbeddedViewAPI {
  mount(
    request: {
      readonly container: HTMLElement;
      readonly app: ResourceRef<ResourceKind.EmbeddedApp>;
      readonly appearance: Appearance;
      readonly initialHeight?: number;
    },
    events: EmbeddedViewEvents,
    options?: RequestOptions,
  ): Promise<ReadResult<EmbeddedViewHandle>>;
}

/** Host capabilities are composed independently of backend service capabilities. */
export interface AppHostPorts {
  readonly logger: ILogger;
  readonly files?: IHostFileAPI;
  readonly drops?: IHostDropAPI;
  readonly links?: IHostLinkAPI;
  readonly embeddedViews?: IHostEmbeddedViewAPI;
}
```

## Shared utilities

These interfaces keep transformations explicit and reusable without adding behavior to serialized records.

```ts
// sdk/spec/utilities/identity.ts

/** Mechanical identity helpers; none of these resolve backend capabilities. */
export interface IIdentityUtilities {
  /** Creates a local command identity before dispatch. */
  newCommandId(): string;

  /** Creates a local UI/draft identity with no backend authority. */
  newLocalId(): string;

  /** Compares namespace, resource kind, and opaque ID. */
  equal(left: ResourceRef, right: ResourceRef): boolean;

  /** Produces a collision-safe local map key. It is not a backend address. */
  key(reference: ResourceRef): string;

  /** Creates a guarded selection from a displayed catalog descriptor. */
  select<K extends ResourceKind>(
    descriptor: CatalogDescriptor<K>,
  ): ResourceSelection<K>;

  /** Retains the captured version guard during historical reuse. */
  selectCaptured<K extends ResourceKind>(
    captured: CapturedResource<K>,
  ): ResourceSelection<K>;
}

// sdk/spec/utilities/json.ts

/** Validation distinguishes unsupported validation from a valid value. */
export enum ValidationState {
  Valid = "valid",
  Invalid = "invalid",
  Unsupported = "unsupported",
}

/** Valid requires value. Invalid and Unsupported contain diagnostics. */
export interface ValidationResult<T> {
  readonly state: ValidationState;
  readonly value?: T;
  readonly diagnostics: readonly Diagnostic[];
}

/** Distinguishes an omitted field from a present JSON null. */
export enum ValuePresence {
  Omitted = "omitted",
  Present = "present",
}

/** Present requires value, including when that value is null. */
export interface JSONFieldValue {
  readonly presence: ValuePresence;
  readonly value?: JsonValue;
}

/** Explicit JSON-pointer edits. */
export enum JSONPointerChangeKind {
  Set = "set",
  Remove = "remove",
}

/** Set requires value. Remove excludes it. */
export interface JSONPointerChange {
  readonly kind: JSONPointerChangeKind;
  readonly pointer: string;
  readonly value?: JsonValue;
}

/** Pure JSON utilities used by forms, previews, and structured-output consumers. */
export interface IJSONUtilities {
  /**
   * Parses explicitly supplied JSON text.
   * It never guesses that a normal string or numeric array contains JSON.
   */
  parse(
    text: string,
    options?: { readonly maxCharacters?: number },
  ): ValidationResult<JsonValue>;

  /** Formats a JSON value without changing null or other falsy values. */
  format(value: JsonValue, options?: { readonly indentation?: number }): string;

  /** Performs advisory local validation using the declared supported dialect. */
  validate(request: {
    readonly value: JsonValue;
    readonly schema: JsonSchema;
  }): ValidationResult<JsonValue>;

  /** Reads a pointer with explicit missing-versus-null semantics. */
  get(request: {
    readonly value: JsonValue;
    readonly pointer: string;
  }): JSONFieldValue;

  /** Returns a new JSON value and leaves the input unchanged. */
  change(request: {
    readonly value: JsonValue;
    readonly change: JSONPointerChange;
  }): ValidationResult<JsonValue>;
}

// sdk/spec/utilities/preferences.ts

/** Mechanical authoring operations; no operation resolves inherited behavior. */
export interface IPreferenceUtilities {
  /** Replaces explicit model-selection intent. */
  withModel(
    preferences: InvocationPreferences,
    change: ValuePreference<ResourceSelection<ResourceKind.Model>>,
  ): InvocationPreferences;

  /** Replaces explicit model-setting intent without diffing effective defaults. */
  withModelSettings(
    preferences: InvocationPreferences,
    settings: ModelPreferences,
  ): InvocationPreferences;

  /** Replaces explicit Workspace intent. */
  withWorkspace(
    preferences: InvocationPreferences,
    change: ValuePreference<WorkspaceUse>,
  ): InvocationPreferences;

  /** Replaces history intent. */
  withHistory(
    preferences: InvocationPreferences,
    change: ValuePreference<HistoryPreferences>,
  ): InvocationPreferences;

  /** Replaces instruction collection intent. */
  withInstructions(
    preferences: InvocationPreferences,
    instructions: InstructionPreferences,
  ): InvocationPreferences;

  /** Replaces contextual-resource collection intent. */
  withContext(
    preferences: InvocationPreferences,
    context: ResourceCollectionPreferences<ResourceKind.Resource, ContextUse>,
  ): InvocationPreferences;

  /** Replaces Tool collection intent while retaining the supplied version guards. */
  withTools(
    preferences: InvocationPreferences,
    tools: ResourceCollectionPreferences<ResourceKind.Tool, ToolUse>,
  ): InvocationPreferences;

  /** Replaces Skill use intent without activating anything locally. */
  withSkills(
    preferences: InvocationPreferences,
    skills: ResourceCollectionPreferences<ResourceKind.Skill, SkillUse>,
  ): InvocationPreferences;

  /** Replaces integration-selection intent without connecting anything locally. */
  withIntegrations(
    preferences: InvocationPreferences,
    integrations: ResourceCollectionPreferences<
      ResourceKind.Integration,
      IntegrationUse
    >,
  ): InvocationPreferences;
}

// sdk/spec/utilities/content.ts

/** Explicit options for extracting copyable text from normalized content. */
export interface PlainTextOptions {
  readonly includeReasoning: boolean;
  readonly includeRefusals: boolean;
  readonly includeLinkURLs: boolean;
  readonly includeExtensionFallbacks: boolean;
}

/** Pure projections of already normalized public content. */
export interface IContentUtilities {
  plainText(content: Content, options: PlainTextOptions): string;
  media(content: Content): readonly MediaContent[];
  citations(content: Content): readonly Citation[];
  embeddedApps(content: Content): readonly EmbeddedAppContent[];
}

// sdk/spec/utilities/markdown.ts

/** One code block in Markdown source. */
export interface MarkdownCodeBlock {
  readonly id: string;
  readonly language?: string;
  readonly text: string;
  readonly range: TextRange;
  readonly complete: boolean;
}

/** One parsed Markdown link. URL validation remains a host responsibility. */
export interface MarkdownLink {
  readonly text: string;
  readonly url: string;
  readonly range: TextRange;
}

/** Bounded structural analysis for display and attached diff controls. */
export interface MarkdownAnalysis {
  readonly codeBlocks: readonly MarkdownCodeBlock[];
  readonly links: readonly MarkdownLink[];
  readonly diagnostics: readonly Diagnostic[];
}

/** Pure Markdown analysis. It performs no navigation, fetching, or file access. */
export interface IMarkdownUtilities {
  analyze(request: {
    readonly source: string;
    readonly complete: boolean;
    readonly maxCharacters?: number;
  }): MarkdownAnalysis;

  /** Produces display/copy text without executing embedded content. */
  toPlainText(source: string): string;
}

// sdk/spec/utilities/diff.ts

/** Explicitly documented patch-source formats. */
export enum PatchSyntax {
  Unified = "unified",
  Git = "git",
  Extension = "extension",
}

/** Pure parsing and extraction; it never selects or writes a native target. */
export interface IDiffUtilities {
  parse(request: {
    readonly source: string;
    readonly syntax: PatchSyntax;
    readonly extensionSyntaxId?: string;
  }): ValidationResult<PatchDocument>;

  /** Extracts patch candidates from already identified Markdown code blocks. */
  extract(request: {
    readonly markdown: MarkdownAnalysis;
  }): readonly PatchDocument[];
}

// sdk/spec/utilities/results.ts

/** Convenience accessors centralize enum-envelope invariant checks. */
export interface IResultUtilities {
  /**
   * Returns the successful value.
   * Otherwise throws a local SDK error carrying the normalized problem.
   * This is an explicit convenience, not the remote operation contract.
   */
  readValue<T>(result: ReadResult<T>): T;

  /**
   * Returns only a committed command value.
   * Pending and Indeterminate never count as success.
   */
  committedValue<T>(result: CommandResult<T>): T;

  /** Returns a token only when the offered action is available and valid. */
  actionToken<K extends ActionKind>(offer: ActionOffer<K>): ActionToken<K>;

  /** Normalizes an unexpected local exception for logging or presentation. */
  problem(error: unknown): SDKProblem;
}

/** Standard deterministic helpers supplied by the SDK, not by each app. */
export interface SDKUtilities {
  readonly identity: IIdentityUtilities;
  readonly json: IJSONUtilities;
  readonly preferences: IPreferenceUtilities;
  readonly content: IContentUtilities;
  readonly markdown: IMarkdownUtilities;
  readonly diff: IDiffUtilities;
  readonly results: IResultUtilities;
}
```

The utilities deliberately do not contain artifact-address conversion, provider-output decoding, runtime-server ID mapping, or configuration resolution. Those transformations belong to the external provider implementation.

The composed DTOs also remove several conversions entirely. For example, `ToolDetails.summary` is already the compact Tool representation.

## Optional shared presentation

```ts
// sdk/spec/presentation/presentation.ts

/** A local rendered component handle. It owns no backend execution. */
export interface PresentationHandle<TModel> {
  update(model: TModel): void;
  dispose(): void;
}

/** Content presentation choices independent of a UI framework. */
export interface ContentViewModel {
  readonly content: Content;
  readonly streaming: boolean;
  readonly renderMarkdown: boolean;
  readonly showReasoning: boolean;
  readonly appearance: Appearance;
}

/** Explicit user interactions emitted by a content renderer. */
export interface ContentViewEvents {
  openLink(url: string): void;
  downloadAsset(asset: ResourceRef<ResourceKind.Asset>): void;
  openEmbeddedApp(app: ResourceRef<ResourceKind.EmbeddedApp>): void;
  inspectPatch(patch: PatchDocument): void;
}

/**
 * Shared normalized-content renderer.
 *
 * Covers Markdown, citations, media, refusals, structured values, and
 * extension fallbacks. It emits intentions rather than calling backend APIs.
 */
export interface IContentRenderer {
  mount(
    request: {
      readonly container: HTMLElement;
      readonly model: ContentViewModel;
    },
    events: ContentViewEvents,
  ): PresentationHandle<ContentViewModel>;
}

/** A schema-backed editor preserves omitted and explicit null values. */
export interface JSONEditorModel {
  readonly value: JSONFieldValue;
  readonly schema?: JsonSchema;
  readonly readOnly: boolean;
  readonly diagnostics: readonly Diagnostic[];
}

/** Local editor events. Backend admission remains authoritative. */
export interface JSONEditorEvents {
  change(value: JSONFieldValue): void;
}

/** Shared JSON editor without app-specific Workflow form dependencies. */
export interface IJSONEditor {
  mount(
    request: {
      readonly container: HTMLElement;
      readonly model: JSONEditorModel;
    },
    events: JSONEditorEvents,
  ): PresentationHandle<JSONEditorModel>;
}

/** Diff presentation separates parsed source from authoritative review results. */
export interface DiffViewModel {
  readonly patch: PatchDocument;
  readonly review?: FileChangeReview;
  readonly application?: FileChangeApplication;
  readonly readOnly: boolean;
}

/** Explicit actions; a renderer never automatically applies generated patches. */
export interface DiffViewEvents {
  review(selections: readonly PatchFileSelection[]): void;
  apply(review: FileChangeReview): void;
  stop(application: FileChangeApplication): void;
}

/** Shared diff display and action controls. */
export interface IDiffViewer {
  mount(
    request: {
      readonly container: HTMLElement;
      readonly model: DiffViewModel;
    },
    events: DiffViewEvents,
  ): PresentationHandle<DiffViewModel>;
}

/**
 * Optional browser presentation package.
 * Framework-specific components can implement these interfaces.
 * Headless apps and backend providers do not depend on this package.
 */
export interface PresentationPorts {
  readonly content: IContentRenderer;
  readonly json: IJSONEditor;
  readonly diff: IDiffViewer;
}
```

## SDK composition and initialization

```ts
// sdk/spec/application/app_sdk.ts

/** Public specification version negotiated before exposing the SDK to an app. */
export interface SpecificationVersion {
  readonly major: number;
  readonly minor: number;
}

/** Backend-enforced application scope. These fields are descriptive to consumers. */
export interface ApplicationScope {
  readonly applicationId: string;
  readonly scopeId: string;
  readonly referenceNamespace: string;
}

/** Optional semantic guarantees negotiated by the bound provider. */
export interface SDKFeatures {
  readonly atomicManualBatches: boolean;
  readonly transcriptReplacement: boolean;
  readonly privateTranscripts: boolean;
  readonly semanticSessionExport: boolean;
}

/** Immutable information for one SDK binding. Resource availability can still change. */
export interface SDKInformation {
  readonly specification: SpecificationVersion;
  readonly scope: ApplicationScope;
  readonly supportedTargets: readonly RunTargetKind[];
  readonly features: SDKFeatures;
  readonly schemaDialects: readonly string[];
  readonly extensions: readonly ExtensionDescriptor[];
}

/**
 * Backend-facing application ports supplied by an external provider.
 *
 * Optional ports mean that the domain is not supported by this binding.
 * A supported domain with no usable resources returns an empty catalog or
 * explicit unavailable entries, not a missing service.
 */
export interface AppBackendPorts {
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
  readonly documents?: IAppDocumentAPI;
  readonly fileChanges?: IFileChangeAPI;
}

/**
 * The object injected into an app, or used to compose a narrower app dependency.
 *
 * Backend services, host services, utilities, and presentation remain separate
 * so a consumer can identify which operations perform I/O or cause effects.
 */
export interface AppSDK {
  readonly information: SDKInformation;
  readonly api: AppBackendPorts;
  readonly host: AppHostPorts;
  readonly utilities: SDKUtilities;
  readonly presentation?: PresentationPorts;
}

/** Provider-local release hook. It does not shut down shared backend services. */
export interface BindingRelease {
  release(): Promise<void>;
}

/** Inputs assembled by the shell from providers outside the SDK. */
export interface AppSDKInitialization {
  readonly information: SDKInformation;
  readonly backend: AppBackendPorts;
  readonly host: AppHostPorts;

  /** Omission uses the SDK's standard utility implementations. */
  readonly utilities?: SDKUtilities;

  readonly presentation?: PresentationPorts;
  readonly bindingRelease?: BindingRelease;
}

/**
 * Shell-owned SDK lifetime.
 *
 * Disposal releases local subscriptions, temporary grants, connection demand,
 * and view leases. It does not cancel admitted Runs or change shared settings.
 */
export interface AppSDKLifetime {
  readonly sdk: AppSDK;
  dispose(): Promise<void>;
}

/**
 * Creates independent SDK instances after validating specification support
 * and supplied ports. It does not install mutable process-global exports.
 *
 * Multiple apps, tests, and provider bindings can exist concurrently.
 */
export interface IAppSDKInitializer {
  initialize(
    request: AppSDKInitialization,
  ): Promise<ReadResult<AppSDKLifetime>>;
}
```

# Functional preservation analysis

## Coverage inventory

The baseline contains:

- 13 domain app interfaces with 124 declared methods.
- Five logger methods.
- One aggregate lifecycle method.
- 130 method declarations in total.

Inherited methods are counted where declared. Root aliases and singleton initialization helpers are excluded.

All 13 domain interface groups have an explicit destination in this specification. This is functional coverage, not a claim of one-to-one signature or payload compatibility.

| Baseline interface               | Methods | Preservation assessment                                                                                                                                                                                                     | Proposed destination                                             |
| -------------------------------- | ------: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `IAgentAppAPI`                   |       6 | Agent discovery, details, effective capability explanation, and default selection retained. Separate preload and duplicate resolution entry points consolidated.                                                            | `IAgentAPI.catalog`, `AgentDetails`, `IRunAPI.describe`          |
| `IModelAppAPI`                   |       2 | Catalog and refresh behavior retained. Default discovery moves into the Model domain.                                                                                                                                       | `IModelAPI`, `ReadFreshness.Fresh`                               |
| `IToolAppAPI`                    |       8 | Discovery, definition lookup, and retained-selection hydration retained. Artifact-target conversion becomes provider-internal. Summary conversion becomes direct composition.                                               | `IToolAPI.catalog`, `SelectionResolution`, `ToolDetails.summary` |
| `ISkillAppAPI`                   |      11 | Discovery, activity filtering, source/resource inspection, instruction rendering, and templates retained. Rendering no longer resides in session interfaces. Runtime-location filters are not retained as portable filters. | `ISkillAPI`, `IPromptAPI`                                        |
| `IWorkspaceAppAPI`               |       7 | Workspace discovery, defaults, contents, contribution selection, and preview retained. Directory/store projections are replaced by Workspace descriptors and members.                                                       | `IWorkspaceAPI`, `WorkspaceUse`                                  |
| `ITextAppAPI`                    |       1 | Text materialization retained and generalized to readable resources.                                                                                                                                                        | `IResourceAPI.read`                                              |
| `IAttachmentAppAPI`              |       5 | Files, directories, URLs, explicit paths, and saving retained across host and attachment ports. Native paths no longer enter execution contracts directly.                                                                  | `IHostFileAPI`, `IAttachmentAPI`                                 |
| `IAttachmentsDropAppAPI`         |       1 | Drop registration retained with element-scoped ownership and file grants.                                                                                                                                                   | `IHostDropAPI`                                                   |
| `IMCPAppAPI`                     |      17 | Connection use, authorization, discovery, resource reads, prompt rendering, completion, and Tool lookup retained. Runtime-server identity translation becomes internal.                                                     | `IIntegrationAPI`, `IToolAPI`, `IContextAPI`, `IInteractionAPI`  |
| `IBaseSessionAppAPI`             |      28 | Session lifecycle, search, preferences, transcript reads, continuation, controls, Tool resolution, and waits retained. Raw engine events and aggregate shapes are replaced.                                                 | `ISessionAPI`, `ITranscriptAPI`, `IRunAPI`, `IInteractionAPI`    |
| `IWorkflowAppAPI`                |      32 | Workflow selection, input requirements, preparation, submission, slot choices, triggers, signals, execution controls, publication, and reuse retained. Candidate enumeration and engine ownership are hidden.               | `IWorkflowAPI`, `IRunAPI`, `ISessionAPI`                         |
| `IMCPAppSessionAPI`              |       4 | View opening, resource access, app Tool calls, and context staging retained.                                                                                                                                                | `IEmbeddedAppAPI`                                                |
| `IDirectToolAppAPI`              |       2 | Direct Tool invocation and wait resolution retained through the common execution model. Durable observation and recovery are stronger requirements.                                                                         | Tool-target `IRunAPI.start`, `IInteractionAPI`                   |
| `ILogger`                        |       5 | Logging retained with structured entries instead of console-style variadic arguments.                                                                                                                                       | `ILogger`                                                        |
| `IWorkflowSessionAppAPI.dispose` |       1 | Lifetime control retained but moved away from consumer pages and the session domain.                                                                                                                                        | `AppSDKLifetime`                                                 |

Inventory sources: the corresponding files under `appsdk/*/*_app_interface.ts`, `appsdk/logs/log_app_interface.ts`, and `appsdk/sessions/session_app_interface.ts`.

## Mostly preserved and reorganized

The largest part of the service surface retains existing consumer behavior.

- Catalog selection and refresh.
- Model settings and explicit preference intent.
- Agent capability inspection.
- Tool options, manual execution, retries, skips, and error results.
- Skill availability, activation, instruction rendering, and templates.
- Workspace contribution selection.
- Integration connection use, resources, prompts, and argument completion.
- Attachments and immutable captured attachment reuse.
- Session search, title changes, preferences, and coordinated deletion.
- Workflow business input, target replacement, destination settings, limits, triggers, and signals.
- Continuation staging and execution.
- Runtime approvals and human input.
- Execution inspection, external effects, cleanup, result publication, and historical reuse.
- Embedded application tools, resource reads, and staged context.

The significant change is ownership: consumers use normalized domain records instead of constructing the backend’s preferred representation.

Relevant consumer evidence includes:

- `chats/workflowsession/base_submission_intent.ts`
- `chats/workflowsession/session_configuration.ts`
- `chats/composer/editor/restore_session_context.ts`
- `chats/workflowsession/conversation_projection.ts`
- `chats/conversation/workflow_execution_details.tsx`
- `chats/conversation/workflow_review_utils.ts`
- `chats/composer/workflows/workflow_destination_preferences_modal.tsx`

## Deliberate changes, not simple renames

| Change                                                                     | Consequence                                                                                                   |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Enum-tagged DTOs replace domain unions.                                    | Public records become uniform. Runtime boundary validation must enforce field combinations.                   |
| Composition replaces inherited views and mapped types.                     | A detailed object contains its summary explicitly. Consumers no longer need projection helpers to recover it. |
| Opaque references replace artifact/root/provider-runtime addressing.       | Backend migrations do not require consumer identity reconstruction.                                           |
| A Run is independent of a Session or Workflow.                             | Structured apps do not need an artificial conversation or invisible message Workflow.                         |
| Integration connection release is lease-scoped.                            | One app does not disconnect another app’s accepted work.                                                      |
| One interaction identity represents one logical request.                   | Consumers no longer deduplicate Base/Workflow wait representations.                                           |
| Historical records exclude current action tokens.                          | Export and inspection cannot accidentally distribute reusable controls.                                       |
| Semantic export excludes engine checkpoints.                               | Public content and execution facts remain available; exact engine restoration is not part of this contract.   |
| Explicit session-scoped approval replaces unrestricted “always” decisions. | Runtime approval cannot silently become a shared policy edit.                                                 |
| Provider-specific settings use advertised extensions.                      | Advanced features remain possible, but their portability limits are explicit.                                 |
| Native file paths become grants before use.                                | Display text and model-generated paths do not become file-access authority.                                   |

Raw provider input/output unions, interpreter frames, command-ledger internals, encrypted continuation material, plugin membership, and store-source topology are intentionally not preserved as consumer DTOs.

Relevant baseline sources:

- `appsdk/models/inference.ts`
- `appsdk/uispec/ui_model.ts`
- `appsdk/sessions/base.ts`
- `appsdk/sessions/workflow.ts`
- `appsdk/artifacts/artifact.ts`
- `appsdk/artifacts/plugin.ts`

## Net-new contract capabilities

These additions are more than naming changes.

| Addition                                                                 | Purpose                                                                                      |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| Command lookup and command history                                       | Recover from lost acknowledgements without inventing another command identity.               |
| Explicit indeterminate command results                                   | Prevent delivery uncertainty from being treated as rejection.                                |
| Read barriers                                                            | Define read-your-writes behavior across reads and cached projections.                        |
| Normalized observation guarantees                                        | Centralize initial reads, ordering, stale-response suppression, reconnect, and gap recovery. |
| Opaque action tokens                                                     | Remove composite backend revision handling from apps.                                        |
| Atomic manual-batch admission                                            | Replace approval-transition polling and sequential frontend orchestration.                   |
| Atomic stage-and-continue                                                | Remove the stage, read, then continue race from consumers.                                   |
| Backend-prepared historical reuse                                        | Preserve accepted intent and report changed definitions before another run.                  |
| App-owned document storage                                               | Support lessons, diagrams, and other business data without misusing capability artifacts.    |
| Unified asset access                                                     | Normalize generated binary output without provider base64/URL branching.                     |
| Explicit view renewal and closure                                        | Make embedded-view lifetime and revocation part of the contract.                             |
| Typed file-change review and application                                 | Give diff components a safe app-facing execution boundary.                                   |
| Shared identity, JSON, preference, content, Markdown, and diff utilities | Remove repeated mechanical transformations from each app.                                    |
| Shared presentation ports                                                | Reuse renderers and editors without coupling contracts to React or a specific app.           |

Some capabilities already have partial equivalents in the consumer code. The new requirement is that they become SDK or provider obligations rather than app-specific reconstruction.

Examples:

- `chats/workflowsession/command_dispatch.ts` explicitly does not retain retry state and `findWorkflowSessionCommandRetry` returns `undefined`.
- `chats/conversation/conversation_area.tsx` coordinates manual approval and execution readiness.
- `chats/tabs/use_chats_controller.ts` handles observation refresh and stale snapshot checks.
- `chats/mcpapps/mcp_app_view.tsx` implements view-local request/result correlation and lifetime handling.
- `chats/workflowsession/opaque_json.ts` performs transport-shape interpretation inside the consumer.

## Shared component scope

The SDK should absorb reusable mechanics, not application product behavior.

| Shared SDK concern                                     | App-owned concern                                           |
| ------------------------------------------------------ | ----------------------------------------------------------- |
| Reference equality and local keys                      | Which capabilities the app chooses                          |
| JSON parsing, pointers, and advisory schema validation | Business validation, such as legal chess moves              |
| Authored preference updates                            | Which preferences the UI offers                             |
| Normalized content rendering                           | Page layout and product terminology                         |
| Markdown and diff parsing                              | Whether a patch should be proposed to the user              |
| File-change review/application port                    | The user’s selected target and approval                     |
| Embedded protocol hosting                              | Where approved draft text appears                           |
| Observation recovery                                   | Tab layout, focus, scrolling, and unsent draft preservation |

In particular, the SDK should not expose a new collection of helpers that merely rename current artifact conversions. The public records remove those conversions where possible. The remaining provider-specific conversions stay in the external provider.

## Completion criteria

The specification is ready for implementation when the declaration package and provider conformance suite establish:

- No consumer dependency on provider transport types.
- No interface inheritance or mapped DTO projections in the public specification.
- Valid enum/payload combinations at every boundary.
- Correct omission, `null`, `false`, `0`, and empty-value behavior.
- Stable references and captured versions during refresh and reuse.
- Duplicate-command handling before stale-token checks.
- No automatic replay of uncertain effects.
- Correct stream recovery and transcript-generation replacement.
- Approval, execution, automation, and cancellation remaining separate.
- Host grants, embedded-view ownership, and app scope enforced on use.
- Shared presentation components emitting intentions rather than performing hidden effects.

The source-based compatibility inventory is complete for the supplied app interfaces and consumer files. Compilation and provider runtime conformance remain implementation checks; neither has been executed as part of this proposal.
