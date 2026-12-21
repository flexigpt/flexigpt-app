# Assessment and recommended scope

## 1. The deficiencies in the current state

The main deficiency is not the domain-folder arrangement. It is that the existing app boundary is not consistently usable on its own, and Chat contains reusable runtime-client behavior that another app would have to reproduce.

The current SDK already has several important capabilities:

- Separate app and management interfaces.
- Domain APIs for models, agents, tools, skills, workspaces, and MCP.
- Durable selections with revision and digest guards.
- Command identities and admission receipts.
- Structured Workflow input and results.
- Runtime-owned execution and approval decisions.
- Session and execution observations.
- Captured invocation configuration.

Those are existing capabilities, not gains created by Proposals 1 or 2.

Also, several things are not deficiencies by themselves:

- Multiple interfaces sharing one implementation.
- A large backend implementation behind several small interfaces.
- An identity containing two opaque strings instead of one.
- Current names such as Session, Turn, or Workflow.
- Existing enums or positional methods.

Changing these without reducing consumer work or improving behavior would mostly be cosmetic.

Paths below are relative to `frontend/app/`.

### Deficiency A: an execution-only app cannot reliably use the existing app boundary

Several consumer paths call management interfaces even though equivalent app operations already exist.

| Consumer code                                         | Current dependency                                     | Existing app alternative                 |
| ----------------------------------------------------- | ------------------------------------------------------ | ---------------------------------------- |
| `chats/composer/editor/restore_session_context.ts`    | `toolManagementAPI.mapToolTarget`, `resolveToolTarget` | The same methods exist on `IToolAppAPI`  |
| `chats/composer/tools/use_composer_tool_config.ts`    | `toolManagementAPI.resolveToolTarget`                  | `IToolAppAPI.resolveToolTarget`          |
| `chats/composer/skills/use_agent_skill_context.ts`    | `agentManagementAPI.resolveAgent`                      | `IAgentAppAPI.resolveAgent`              |
| `chats/composer/skills/use_composer_skills.ts`        | Management-page catalog refresh                        | `listComposerSkillCatalog(true)`         |
| `chats/composer/tools/use_tool.tsx`                   | Management-page catalog refresh                        | App catalog read with refresh            |
| `chats/composer/workspaces/use_composer_workspace.ts` | Management-page loading for catalog refresh            | `listComposerWorkspaceDirectories(true)` |

This is a concrete problem, not just naming.

An application initialized with `setAppAPI()` but without management initialization can reach these paths and fail through the uninitialized management proxies. The existing app interfaces are present, but the consumer does not consistently use them.

There are also actual configuration operations inside consumer components:

- Skill creation and forking in `skills_bottom_bar_chip.tsx`.
- Workspace registration and source refresh in `use_composer_workspace.ts`.
- Installation setup components imported from workspace and MCP controls.

Those cannot be fixed merely by replacing an import. Their UI ownership must change, or an appropriately scoped app operation must be introduced where the operation is genuinely runtime usage.

**Smallest useful correction:** use the existing app methods for reads, separate configuration UI ownership, and add only the missing scoped runtime operation.

### Deficiency B: reusable runtime interpretation lives in Chat

A new app can call the existing backend. The difficult part comes after that call.

Chat currently handles:

- Converting protocol output into usable text, media, citations, and Tool results.
- Combining recorded messages with in-progress and interrupted output.
- Associating messages, model operations, Turns, and Workflow executions.
- Deduplicating related BaseSession and Workflow requests.
- Constructing command metadata for different owners.
- Deciding which backend command corresponds to a displayed action.
- Restoring captured configuration without substituting current defaults.

Evidence:

- `chats/workflowsession/conversation_projection.ts`
- `chats/workflowsession/completion_output_projection.ts`
- `chats/workflowsession/workflow_commands.ts`
- `chats/conversation/workflow_review_utils.ts`
- `chats/workflowsession/tool_actions.ts`

Some of that is legitimate Chat presentation. For example, whether a Tool result appears in a footer is a Chat decision.

However, decoding a Tool result, locating its selected runtime result, or deciding which revision fields belong to an action is not specific to Chat.

**Concrete consequence:** another app either copies this machinery or starts depending on Chat modules.

**Smallest useful correction:** provide shared consumer read projections and action dispatch over the current session services. This does not require replacing the execution engine or every command DTO.

### Deficiency C: request recovery is incomplete at the consumer boundary

The backend contract already exposes command identities and receipts. The issue is how the consumer retains and handles them.

In `command_dispatch.ts`:

- The comments explicitly state that commands are no longer retained.
- `findWorkflowSessionCommandRetry()` always returns `undefined`.
- The removal functions are no-ops.

In `use_session_submission.ts`:

- A new command ID is generated for each send attempt.
- The command is not retained for a later retry.
- The failure path removes pending submission presentation.

In `workflow_commands.ts`:

- A pending receipt produces an error telling the caller to retry the original command.

This creates a mismatch: the UI can tell the user to retry the original command while no longer retaining it.

A lost acknowledgement does not prove that the backend rejected the submission. Creating a new command ID for an accidental retry can admit another operation.

This is a risk visible in the consumer code. It is not evidence that the backend lacks an idempotency ledger.

**Smallest useful correction:** retain the exact command ID and transmitted request in the SDK client, distinguish rejection from uncertainty, and retry the same command explicitly.

A new backend command-status endpoint is useful for some recovery cases, but it is not necessarily required for the first correction.

### Deficiency D: configuration and JSON transformations have fidelity hazards

Two specific examples matter.

#### Destination configuration conversion

`sessionConfigurationFromInvocationDefaults()` does not process the top-level `clear` or `collectionPolicies` fields of `SessionInvocationDefaultsOverride`.

The reverse conversion does emit some collection policies.

Therefore, these representations are not currently a lossless round trip.

The exact user-visible effect depends on backend merge semantics, but the representational loss is visible in the code.

#### Opaque JSON decoding

`decodeWorkflowSessionOpaqueJSON()`:

- Converts `null` to `undefined`.
- Attempts to parse strings.
- Attempts to decode numeric arrays as JSON bytes.

That is valid only when the caller already knows the field’s transport encoding. It cannot also serve as a general normalizer for native JSON values.

**Smallest useful correction:**

- Retain the original native preference representation during editing.
- Apply explicit edits to that representation.
- Normalize encoded JSON at the provider boundary using known field encodings.
- Test omitted values, `null`, strings, numeric arrays, `false`, and `0`.

No new global preference system is required.

### Deficiency E: some unsupported selections can be silently omitted

In `base_submission_intent.ts`:

- A Tool choice without `target.artifact` is skipped.
- An MCP server selection without a durable artifact reference is skipped.

The public capability model permits direct targets. Whether the current catalog exposes a selection that reaches this path is not established by the supplied files.

Nevertheless, the serializer can drop a selected capability rather than report that it cannot represent it.

**Smallest useful correction:** fail preparation with a specific diagnostic, or resolve the selection into a supported durable representation. Silent omission is not acceptable.

A universal new reference system is not required to stop this failure mode.

### Deficiency F: consumer controls contain backend-specific capability assumptions

Examples include:

- `UIModelOption` requiring `providerSDKType`.
- Cache-capability helpers receiving the provider SDK type from the UI.
- `modelSupportsTemperatureControl()` probing several possible property names and defaulting to `true`.
- Temperature controls imposing a fixed range.
- Reasoning controls using a fixed minimum despite an existing token-budget capability structure.

Sources:

- `appsdk/uispec/ui_model.ts`
- `chats/composer/models/model_option_helpers.ts`
- `chats/composer/models/advanced_params_modal.tsx`
- `chats/composer/models/hybrid_reasoning_dropdown.tsx`
- `appsdk/models/model.ts`

The supplied code does not prove that these assumptions are wrong for the current providers. It does show that another app must understand the same assumptions.

**Smallest useful correction:** complete effective capabilities in the provider layer, use the capabilities already present, and add the specific missing capability field. A generic parameter-description framework is not necessary yet.

### Deficiency G: some host operations bypass the SDK

Direct `backendAPI.openURL()` calls appear in:

- `chats/mcpapps/mcp_app_view.tsx`
- `chats/composer/mcp/use_composer_mcp.ts`
- `chats/messages/message_citations_bar.tsx`
- `chats/messages/message_media_content.tsx`

**Smallest useful correction:** one app-facing host operation. There is no need to replace all file and attachment interfaces to achieve this.

### Deficiency H: the guarantees are not covered by a consumer conformance boundary

The interfaces alone do not establish:

- Whether repeated commands are deduplicated before revision checks.
- Whether a fresh catalog read synchronizes source contents.
- Whether an observation recovers missed changes.
- Whether shared components make transitive management calls.
- Whether another app can complete its normal workflow without importing Chat code.

The absence of supplied tests does not prove that no tests exist. These are the checks needed to validate the proposed boundary.

**Smallest useful correction:** add targeted contract and integration tests. A larger interface specification does not replace them.

---

## 2. Which gaps produce the largest benefit?

The useful investments are those that reduce repeated application work or prevent incorrect behavior.

| Investment                                      | Concrete gain                                                                | Smallest adequate approach                                           | Priority  |
| ----------------------------------------------- | ---------------------------------------------------------------------------- | -------------------------------------------------------------------- | --------- |
| Remove management reads from consumer paths     | Apps work with only app services initialized                                 | Replace existing calls and enforce dependency checks                 | Immediate |
| Fix command uncertainty and replay identity     | Prevent accidental duplicate submissions and misleading retry behavior       | Client-side command retention around existing methods                | Immediate |
| Preserve authored configuration and JSON values | Prevent selections or values changing during restore/edit/send               | Fix codecs and add fidelity tests                                    | Immediate |
| Shared normalized runtime views                 | New apps do not implement provider-output and execution-state interpretation | Add a read facade over current snapshots                             | High      |
| Shared runtime action dispatch                  | New apps do not construct Base/Workflow revision combinations                | Dispatch existing action descriptors inside the SDK/provider adapter | High      |
| Complete effective model capabilities           | New apps do not branch on provider SDK names                                 | Complete current capability objects; add missing fields only         | High      |
| Small host port                                 | Remove direct backend dependencies from ordinary consumer code               | Inject link opening and shell-owned setup handoff                    | High      |
| Entirely new resource identity scheme           | Cleaner future backend mappings                                              | Not required for the above gains                                     | Defer     |
| New universal Run protocol                      | Broader common execution semantics                                           | Introduce only for an actual unmet execution use case                | Defer     |
| New app document storage                        | Shared durable business-data storage                                         | Separate product capability when required                            | Defer     |
| New asset/upload/grant system                   | Better large-media and device-access semantics                               | Separate work based on measured or security requirements             | Defer     |
| New imperative renderer interfaces              | Framework-independent presentation package                                   | Existing components can first receive injected dependencies          | Defer     |

### Important distinction

Retaining a command locally does not make the frontend the execution authority.

The backend remains responsible for admission, deduplication, authorization, and recovery. The client merely retains enough information to ask the same question again.

Similarly, a shared projection is not a second execution engine. It converts authoritative state into a useful read model.

---

## 3. Evaluation of Proposals 1 and 2

### What those proposals genuinely add

They establish a more independent public model:

- A common execution concept.
- Normalized content and results.
- Explicit command outcomes.
- Consistent observation semantics.
- Clearer capability discovery.
- Separation of host operations.
- Optional app-owned data storage.
- More explicit embedded-view lifetime.
- Stronger action and concurrency contracts.

These can be valuable.

However, some are already substantially present in the current backend. The proposal changes where and how consumers access them.

Other items are genuinely new backend capabilities. An interface declaration does not make them available.

### What should not be counted as new value

The following are not substantial new capabilities by themselves:

- Renaming methods.
- Replacing `ArtifactRef` with a different reference record.
- Replacing every command DTO with another command DTO.
- Moving files into a new folder tree.
- Replacing exceptions with `ReadResult<T>` throughout the system.
- Changing all DTO inheritance to composition.
- Replacing all domain alternatives with enum-tagged envelopes.
- Re-declaring existing Workflow features through a new Run API.

These changes can improve maintainability, but they need a demonstrated consumer or compatibility benefit to justify broad migration.

### Comparison

| Objective                                     | Current state                                                    | Proposal 1                                            | Proposal 2                                              | Smaller additive approach                                           |
| --------------------------------------------- | ---------------------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------- |
| App works without management services         | Interfaces largely support it; consumers violate it              | Supports it                                           | Supports it                                             | Achievable mostly with existing methods                             |
| Another app avoids Chat runtime glue          | Not yet                                                          | Normalized public model                               | Same, with more detailed utility/presentation contracts | Achievable with shared views and dispatch                           |
| Safe retry after acknowledgement loss         | Backend identity exists; client handling has gaps                | New command contract                                  | New command envelopes and recovery interface            | Existing IDs and receipts can support the first correction          |
| Structured app input and results              | Already available through Workflows                              | Generalizes it                                        | Generalizes it                                          | Retain existing structured channels                                 |
| Provider-specific rendering stays out of apps | Not consistently                                                 | Strong separation                                     | Strong separation                                       | Normalize the common read path first                                |
| Entire backend-neutral public surface         | Not achieved                                                     | Strong target architecture                            | Strong target architecture                              | Partial; legacy advanced contracts remain                           |
| Atomic approval-and-execute batches           | Not established by the supplied implementation                   | Required capability                                   | Required capability                                     | Cannot be manufactured by a client facade                           |
| Caller-owned connection leases                | Not expressed by current interface                               | Required capability                                   | Required capability                                     | Requires targeted runtime support if needed                         |
| Durable app business documents                | No general app document API shown                                | New optional domain                                   | New optional domain                                     | Independent feature, not needed for SDK stabilization               |
| Authorized diff application                   | Existing UI integration; lower-level implementation not supplied | Not fully specified                                   | New explicit domain                                     | Reuse existing implementation first; review its boundary separately |
| Migration cost                                | None                                                             | High adapter and consumer cost                        | Higher declaration and validation surface               | Low for boundary fixes; medium for shared runtime client            |
| Stored-data compatibility                     | Existing behavior                                                | Needs a compatibility strategy if stored forms change | Same                                                    | Existing stored forms remain unchanged                              |

### Proposal 2 versus Proposal 1

Proposal 2 improves consistency with the preferred coding style. It does not materially increase the core business benefit of normalized execution and consumer isolation.

It also adds costs:

- More enum/payload validation.
- More explicit result-envelope handling.
- More public utility and presentation interfaces to maintain.
- Additional domains that are not needed to solve the current consumer problem.

Composition and enums are reasonable preferences for new work. They are not sufficient reasons to rewrite stable existing records.

### Can all the gains be obtained with a smaller step?

Most of the immediate application-development gains can.

Some stronger guarantees cannot be obtained by a frontend-only change:

- Durable recovery when the client has lost both its command body and acknowledgement.
- Atomic multi-action admission.
- Backend-enforced app isolation.
- Shared-connection lease semantics.
- Durable app document storage.
- New media retention or streaming guarantees.

But even these do not require replacing the entire SDK. Each can be added as a focused capability to the existing boundary.

For example, a command-status query can be added without replacing every command type. An atomic manual-action command can be added without replacing Sessions and Workflows with a new execution model.

## Decision

Adopt a third proposal: **stabilize the existing app boundary and add a reusable consumer runtime client**.

Keep Proposals 1 and 2 as design references, not as a migration mandate.

The third proposal has two cost levels:

- A small correction layer that is justified immediately.
- A bounded shared runtime layer that is justified by the planned second app.

It does not require a new backend execution model, new persisted identities, or a new storage format.

---

# 4. Proposal 3: additive consumer runtime stabilization

## 4.1 Scope

### Retained without redesign

The following remain part of the v1 contract:

- `ArtifactRef`
- `SessionArtifactSelection`
- `SessionConfiguration`
- `SessionInvocationDefaultsOverride`
- `ModelRequestPatch`
- `WorkflowSubmissionInput`
- `WorkflowSelectionRequest`
- `WorkflowDestinationOverride`
- `WorkflowSubmissionLimits`
- Existing command metadata and receipts
- Existing app-domain interfaces
- Existing Session and Workflow execution behavior
- Existing semantic export behavior

No stored selection or Session migration is required by this proposal.

### Added

- A normalized consumer read facade.
- An SDK-side action dispatcher using existing backend action descriptors.
- A client command-retention and replay service.
- A small host interface.
- A scoped Workspace-content refresh operation.
- One missing model-capability description.

### Explicitly not added

- A universal replacement Run protocol.
- A new reference namespace scheme.
- A replacement preference language.
- Generic app document storage.
- A new asset storage system.
- A new file-grant or patch-application protocol.
- A new renderer lifecycle abstraction.
- A mandatory rewrite of Chat’s advanced inspection panels.

The new facade is the normal path for new apps. Existing advanced APIs remain available during migration.

This is a complete delta specification: existing interfaces and DTOs remain defined by the supplied files; all newly introduced contracts are below.

---

## 4.2 Consumer runtime views

These views remove the need for each app to interpret provider output and reconstruct common runtime state.

They do not replace every advanced inspection object.

```ts
// sdk/spec/sessions/consumer_view.ts

import type { AttachmentHandle } from "@/appsdk/contexts/attachment";
import type { JSONSchema, JSONValue } from "@/appsdk/jsonschema/json";
import type { InferenceUsage } from "@/appsdk/models/inference";
import type {
  OperationResolutionSummary,
  SessionConfiguration,
  SessionMessageRole,
  SessionTurnState,
} from "@/appsdk/sessions/base";
import type {
  AppInstanceID,
  MessageID,
  ModelOperationID,
  SessionID,
  SessionRevision,
  ToolCallID,
  ToolResultID,
  TurnID,
} from "@/appsdk/sessions/base_core";
import type {
  SessionToolCallSource,
  SessionToolResultKind,
} from "@/appsdk/sessions/base_tool";
import type {
  WorkflowExecutionID,
  WorkflowExecutionProgress,
  WorkflowExecutionState,
} from "@/appsdk/sessions/workflow";
import type { WorkflowSelectionRequest } from "@/appsdk/sessions/workflow_base";

import type { AppRuntimeAction } from "../actions/consumer_action";

/** Read failure information, without raw transport or provider exception objects. */
export interface AppViewProblem {
  readonly code: string;
  readonly message: string;
}

/** Temporary read failure is not represented as deletion. */
export enum AppSessionViewState {
  Available = "available",
  Initializing = "initializing",
  Closing = "closing",
  Deleted = "deleted",
  Unavailable = "unavailable",
}

/** Common output lifecycle for rendering. */
export enum AppOutputState {
  Unknown = "unknown",
  Pending = "pending",
  Streaming = "streaming",
  Completed = "completed",
  Incomplete = "incomplete",
  Failed = "failed",
  Cancelled = "cancelled",
}

/** Content kinds supported by the shared consumer projection. */
export enum AppContentKind {
  Text = "text",
  Image = "image",
  File = "file",
  JSON = "json",
  Link = "link",
  Refusal = "refusal",
  Unsupported = "unsupported",
}

/** Existing media delivery forms are retained; no asset-store migration is required. */
export enum AppMediaSourceKind {
  URL = "url",
  Base64 = "base64",
}

/**
 * One normalized media value.
 *
 * URL requires url. Base64 requires base64Data.
 * The adapter converts known transport encodings before exposing this record.
 */
export interface AppMedia {
  readonly sourceKind: AppMediaSourceKind;
  readonly displayName: string;
  readonly mediaType: string;
  readonly url?: string;
  readonly base64Data?: string;
}

/** Citation positions refer to the associated public text, when positions are known. */
export interface AppCitation {
  readonly url: string;
  readonly title?: string;
  readonly citedText?: string;
  readonly startIndex?: number;
  readonly endIndex?: number;
}

/**
 * Exactly the payload appropriate to kind is supplied.
 *
 * Text and Refusal use text.
 * Image and File use media.
 * JSON uses value, including explicit null.
 * Link uses url and an optional label.
 * Unsupported uses label and explanation instead of silently dropping content.
 */
export interface AppContentBlock {
  readonly key: string;
  readonly kind: AppContentKind;
  readonly text?: string;
  readonly media?: AppMedia;
  readonly value?: JSONValue;
  readonly url?: string;
  readonly label?: string;
  readonly explanation?: string;
  readonly citations?: readonly AppCitation[];
}

/** Only user-visible reasoning already supplied by the backend is exposed. */
export enum AppReasoningKind {
  Summary = "summary",
  VisibleText = "visibleText",
}

/** Provider continuation fingerprints, signatures, and encrypted state are excluded. */
export interface AppReasoningText {
  readonly kind: AppReasoningKind;
  readonly text: string;
}

/** Identifies an existing Session-owned embedded app without changing its backend ID. */
export interface AppEmbeddedReference {
  readonly sessionID: SessionID;
  readonly turnID: TurnID;
  readonly appInstanceID: AppInstanceID;
  readonly displayName: string;
}

/** Common Tool activity states for rendering and attention controls. */
export enum AppToolState {
  Pending = "pending",
  Running = "running",
  Waiting = "waiting",
  Succeeded = "succeeded",
  Failed = "failed",
  Skipped = "skipped",
  Blocked = "blocked",
  Uncertain = "uncertain",
  Cancelled = "cancelled",
}

/** Selected runtime result, not a result inferred from array order. */
export interface AppToolResultView {
  readonly resultID: ToolResultID;
  readonly callID: ToolCallID;
  readonly kind: SessionToolResultKind;
  readonly displayName: string;
  readonly content: readonly AppContentBlock[];
  readonly structured?: JSONValue;
  readonly embeddedApp?: AppEmbeddedReference;
  readonly problem?: AppViewProblem;
  readonly createdAt: string;
}

/**
 * Normalized Tool-call facts.
 *
 * Available actions come from backend descriptors.
 * automatic and source are display facts, not permission to execute.
 */
export interface AppToolCallView {
  readonly callID: ToolCallID;
  readonly displayName: string;
  readonly description?: string;
  readonly arguments?: JSONValue;
  readonly state: AppToolState;
  readonly automatic?: boolean;
  readonly providerManaged?: boolean;
  readonly source?: SessionToolCallSource;
  readonly selectedResult?: AppToolResultView;
  readonly actions: readonly AppRuntimeAction[];
  readonly problem?: AppViewProblem;
}

/** Distinguishes a recorded transcript message from an operation-output projection. */
export enum AppMessageSource {
  Transcript = "transcript",
  OperationOutput = "operationOutput",
}

/**
 * Consumer message projection.
 *
 * key is a stable rendering identity.
 * messageID is present only when there is an authoritative message record.
 *
 * The adapter handles live output, terminal partial output, and deduplication.
 * Consumers do not manufacture Session stream placeholder IDs.
 */
export interface AppMessageView {
  readonly key: string;
  readonly source: AppMessageSource;
  readonly messageID?: MessageID;
  readonly operationID?: ModelOperationID;
  readonly turnID?: TurnID;
  readonly executionID?: WorkflowExecutionID;

  readonly role: SessionMessageRole;
  readonly state: AppOutputState;
  readonly createdAt: string;
  readonly content: readonly AppContentBlock[];
  readonly reasoning: readonly AppReasoningText[];

  readonly attachments: readonly AttachmentHandle[];
  readonly toolCalls: readonly AppToolCallView[];
  readonly toolResults: readonly AppToolResultView[];

  readonly configuration?: OperationResolutionSummary;
  readonly usage?: InferenceUsage;
  readonly problem?: AppViewProblem;
}

/** User-attention categories, independent of Base/Workflow wait ownership. */
export enum AppAttentionKind {
  Approval = "approval",
  ManualExecution = "manualExecution",
  UserInput = "userInput",
  Authentication = "authentication",
  Configuration = "configuration",
  ContinuationReview = "continuationReview",
  Recovery = "recovery",
}

/**
 * One logical request appears once.
 *
 * The adapter uses existing wait relations to remove duplicate representations.
 * Informational dependencies are not presented as human requests unless they
 * offer an explicit response.
 */
export interface AppAttentionItem {
  readonly key: string;
  readonly kind: AppAttentionKind;
  readonly title: string;
  readonly summary?: JSONValue;
  readonly inputSchema?: JSONSchema;
  readonly workflowDisplayName?: string;
  readonly participantDisplayName?: string;
  readonly createdAt: string;
  readonly expiresAt?: string;
  readonly actions: readonly AppRuntimeAction[];
}

/**
 * Existing structured Workflow result, normalized at the adapter boundary.
 *
 * present=false means there is no published result.
 * value=null is a present JSON value.
 *
 * Text is not automatically parsed as JSON. A structured value is exposed only
 * from a source whose encoding and semantics are known.
 */
export interface AppExecutionResultView {
  readonly present: boolean;
  readonly value?: JSONValue;
  readonly content: readonly AppContentBlock[];
}

/** Common execution view; advanced engine inspection remains on the existing API. */
export interface AppExecutionView {
  readonly sessionID: SessionID;
  readonly executionID: WorkflowExecutionID;
  readonly revision: SessionRevision;
  readonly state: WorkflowExecutionState;
  readonly displayName: string;
  readonly description?: string;
  readonly foreground: boolean;
  readonly progress: WorkflowExecutionProgress;
  readonly result: AppExecutionResultView;
  readonly responseIDs: readonly TurnID[];
  readonly actions: readonly AppRuntimeAction[];
  readonly attention: readonly AppAttentionItem[];
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly problem?: AppViewProblem;
}

/** Read-only summary of accepted staged continuation input. */
export interface AppContinuationView {
  readonly revision: SessionRevision;
  readonly unconsumed: boolean;
  readonly text?: string;
  readonly attachments: readonly AttachmentHandle[];
  readonly appContextUpdateCount: number;
  readonly configuration?: SessionConfiguration;
}

/** One response, including a private participant response when authorized. */
export interface AppResponseView {
  readonly sessionID: SessionID;
  readonly turnID: TurnID;
  readonly state: SessionTurnState;
  readonly isolated: boolean;
  readonly processing: boolean;
  readonly configuration: SessionConfiguration;
  readonly continuation: AppContinuationView;
  readonly messages: readonly AppMessageView[];
  readonly toolCalls: readonly AppToolCallView[];
  readonly attention: readonly AppAttentionItem[];
  readonly actions: readonly AppRuntimeAction[];
}

/**
 * Ordinary application session view.
 *
 * It contains no interpreter frames, provider protocol unions, command ledger,
 * or raw runtime configuration.
 *
 * Message placement, footer styling, tabs, scrolling, and local draft state
 * remain application presentation concerns.
 */
export interface AppSessionView {
  readonly sessionID: SessionID;
  readonly title: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly configuration: SessionConfiguration;
  readonly workflowSelection?: WorkflowSelectionRequest;
  readonly foregroundExecutionID?: WorkflowExecutionID;

  readonly processing: boolean;
  readonly needsAttention: boolean;
  readonly messages: readonly AppMessageView[];
  readonly executions: readonly AppExecutionView[];
  readonly attention: readonly AppAttentionItem[];
  readonly actions: readonly AppRuntimeAction[];
}

/** Closing or initializing reads may include a usable historical view. */
export interface AppSessionViewRead {
  readonly state: AppSessionViewState;
  readonly view?: AppSessionView;
  readonly message?: string;
}

/** Observation states do not conflate failed reads with removed resources. */
export enum AppViewObservationKind {
  Snapshot = "snapshot",
  Unavailable = "unavailable",
  Deleted = "deleted",
  Error = "error",
}

/** Snapshot requires value. Error requires problem. */
export interface AppViewObservation<T> {
  readonly kind: AppViewObservationKind;
  readonly value?: T;
  readonly problem?: AppViewProblem;
}

/** Local waiting can be cancelled even if the underlying transport read cannot. */
export interface AppViewReadOptions {
  readonly signal?: AbortSignal;
  readonly refresh?: boolean;
}

/**
 * Additive read facade over existing Session observations and snapshots.
 *
 * Views for the same Session share observation and projection work.
 * Catalog metadata is not fetched separately for every historical message.
 *
 * Observing never executes Tools, resolves requests, or continues work.
 * Unsubscription does not cancel admitted work.
 */
export interface IAppRuntimeViewAPI {
  readSession(
    sessionID: SessionID,
    options?: AppViewReadOptions,
  ): Promise<AppSessionViewRead>;

  observeSession(
    sessionID: SessionID,
    listener: (value: AppViewObservation<AppSessionViewRead>) => void,
  ): () => void;

  readExecution(
    sessionID: SessionID,
    executionID: WorkflowExecutionID,
    options?: AppViewReadOptions,
  ): Promise<AppExecutionView>;

  observeExecution(
    sessionID: SessionID,
    executionID: WorkflowExecutionID,
    listener: (value: AppViewObservation<AppExecutionView>) => void,
  ): () => void;

  readResponse(
    sessionID: SessionID,
    turnID: TurnID,
    options?: AppViewReadOptions,
  ): Promise<AppResponseView>;

  observeResponse(
    sessionID: SessionID,
    turnID: TurnID,
    listener: (value: AppViewObservation<AppResponseView>) => void,
  ): () => void;
}
```

### Why this addition earns its cost

A chess tutor or diagrammer can now consume:

- Execution progress.
- A structured result.
- Normalized text and media.
- Requests requiring user attention.
- Available actions.

It does not need `conversation_projection.ts`, `opaque_json.ts`, or owner-specific action-routing code.

This is a meaningful consumer boundary. It is not a complete replacement of the existing backend contract.

---

## 4.3 SDK-side action dispatch

This uses existing backend action descriptors. It does not introduce new server-issued action tokens.

```ts
// sdk/spec/actions/consumer_action.ts

import type { JSONSchema, JSONValue } from "@/appsdk/jsonschema/json";
import type { CommandID } from "@/appsdk/sessions/base_core";

import type { AppCommandRecord } from "../commands/consumer_command";

/** Common action meanings used by consumer controls. */
export enum AppRuntimeActionKind {
  Pause = "pause",
  Resume = "resume",
  Cancel = "cancel",
  Execute = "execute",
  Retry = "retry",
  Skip = "skip",
  UseError = "useError",
  Continue = "continue",
  Respond = "respond",
}

/** Explicit scope avoids confusing Workflow scheduling with one response. */
export enum AppRuntimeActionScope {
  Execution = "execution",
  Response = "response",
  ToolCall = "toolCall",
  WorkflowStep = "workflowStep",
  Request = "request",
}

/** Existing decision meanings are preserved, not silently reinterpreted. */
export enum AppWaitDecision {
  ApproveOnce = "approveOnce",
  ApproveAlways = "approveAlways",
  DenyOnce = "denyOnce",
  DenyAlways = "denyAlways",
  Continue = "continue",
  Cancel = "cancel",
  Execute = "execute",
  Respond = "respond",
  Signal = "signal",
}

/**
 * SDK-local routing reference.
 *
 * It identifies a captured backend descriptor in this SDK instance.
 * It is not a backend authorization token and is not persisted by the app.
 */
export interface AppRuntimeActionRef {
  readonly id: string;
}

/** Current backend-derived action availability. */
export interface AppRuntimeAction {
  readonly reference: AppRuntimeActionRef;
  readonly kind: AppRuntimeActionKind;
  readonly scope: AppRuntimeActionScope;
  readonly label: string;
  readonly available: boolean;
  readonly disabledReason?: string;
  readonly consequence?: string;
  readonly inputSchema?: JSONSchema;
  readonly decisions?: readonly AppWaitDecision[];

  /**
   * True only where the existing command supports requesting response
   * continuation after Tool execution.
   */
  readonly supportsResponseContinuation?: boolean;
}

/**
 * Parameters accepted by the selected action.
 *
 * Respond uses decision and optional input.
 * UseError uses errorText.
 * Cancel can use reason.
 * Execute can use continueResponse when advertised.
 *
 * Irrelevant parameters are rejected rather than ignored.
 */
export interface AppRuntimeActionRequest {
  readonly action: AppRuntimeActionRef;
  readonly decision?: AppWaitDecision;
  readonly input?: JSONValue;
  readonly errorText?: string;
  readonly reason?: string;
  readonly continueResponse?: boolean;
}

/**
 * Routes a finite set of consumer actions to existing typed commands.
 *
 * The implementation retains the captured owner and applicable revision
 * preconditions. It does not silently replace a stale action with a new one.
 *
 * Backend admission remains the final authority.
 */
export interface IAppRuntimeActionAPI {
  perform(
    request: AppRuntimeActionRequest,
    options: { readonly commandID: CommandID },
  ): Promise<AppCommandRecord>;
}
```

This removes repeated revision and owner routing from applications without requiring a backend action-token protocol.

It does not make approval plus execution atomic. That remains a separate backend capability.

---

## 4.4 Client command retention and recovery

Existing mutation signatures remain unchanged. The Session service supplied to consumers is wrapped so commands are retained before transport dispatch.

```ts
// sdk/spec/commands/consumer_command.ts

import type { CommandID, SessionID } from "@/appsdk/sessions/base_core";

import type { WorkflowSessionCommandReceipt } from "@/appsdk/sessions/workflow";

/** These are client admission-observation states, not execution states. */
export enum AppCommandState {
  NotRetained = "notRetained",
  Retained = "retained",
  InFlight = "inFlight",
  Pending = "pending",
  Committed = "committed",
  Rejected = "rejected",
  OutcomeUnknown = "outcomeUnknown",
  FailedBeforeDispatch = "failedBeforeDispatch",
}

/** Initial scope deliberately avoids introducing a durable frontend outbox. */
export enum AppCommandRetention {
  Memory = "memory",
}

/** Safe client-side failure information. */
export interface AppCommandProblem {
  readonly code: string;
  readonly message: string;
}

/**
 * Public command status.
 *
 * Exact transmitted request content is retained privately, not exposed in logs
 * or this record.
 *
 * Committed means accepted && committed in the existing receipt.
 * Pending means the backend reports unfinished admission.
 * Rejected requires a definitive rejection.
 * OutcomeUnknown must not be treated as rejection.
 */
export interface AppCommandRecord {
  readonly commandID: CommandID;
  readonly sessionID?: SessionID;
  readonly operation?: string;
  readonly state: AppCommandState;
  readonly retention: AppCommandRetention;
  readonly receipt?: WorkflowSessionCommandReceipt;
  readonly problem?: AppCommandProblem;
  readonly canRetrySameCommand: boolean;
}

/**
 * SDK client service associated with the composed Session command API.
 *
 * Retention preserves retry identity; it is not an execution queue or a
 * replacement for backend command ledgers.
 *
 * This first version survives component and page unmounting within the SDK
 * lifetime. It does not promise recovery after process restart.
 */
export interface IAppCommandRecoveryAPI {
  /** Creates an ID before constructing and dispatching a command. */
  newCommandID(): CommandID;

  /** Reads local status. NotRetained does not imply backend rejection. */
  inspect(commandID: CommandID): AppCommandRecord;

  /** Lists retained commands whose final admission outcome is not known. */
  listUnsettled(): readonly AppCommandRecord[];

  /** Observes local receipt/delivery changes without issuing backend commands. */
  observe(
    commandID: CommandID,
    listener: (record: AppCommandRecord) => void,
  ): () => void;

  /**
   * Explicitly resends the exact retained operation, ID, and transmitted
   * request. It never reconstructs the request from current UI state.
   *
   * It fails when no request is retained or when replay is not supported
   * for that command family.
   */
  retrySame(commandID: CommandID): Promise<AppCommandRecord>;

  /**
   * Removes local replay material.
   * This does not cancel backend work and can forfeit local recovery.
   */
  release(commandID: CommandID): void;
}
```

### Required implementation behavior

The wrapper must:

- Capture the final transmitted request before the first dispatch.
- Retain generated identifiers as part of that request.
- Reject reuse of a retained command ID with different content.
- Share an in-flight attempt rather than dispatch duplicate local requests.
- Record pending and uncertain outcomes without claiming failure.
- Retry only through explicit `retrySame`.
- Preserve the original command after an acknowledgement failure.
- Avoid exposing retained prompt and attachment data through diagnostic logs.

The documented command-ID contract must be verified for each wrapped mutation family before replay is enabled.

Direct Tool invocation remains on its current interface. Replay safety for `ExecuteDirectToolCommand` must not be assumed merely because it has an invocation ID.

### What this does not solve

Memory retention does not recover a command body after process restart.

If restart recovery is required, add one of these focused capabilities:

- A scoped durable client journal.
- An authoritative backend command-status/receipt query.
- Both, when the product requires them.

Neither requires replacing all command DTOs.

---

## 4.5 Small host boundary

```ts
// sdk/spec/host/consumer_host.ts

import type { ArtifactRef } from "@/appsdk/artifacts/artifact";
import type { SessionArtifactSelection } from "@/appsdk/sessions/base_core";

/** Outcome of asking the host to open an external URL. */
export enum AppOpenURLState {
  Opened = "opened",
  Denied = "denied",
  Cancelled = "cancelled",
}

/** Opened means accepted by the host, not that a remote page finished loading. */
export interface AppOpenURLResult {
  readonly state: AppOpenURLState;
  readonly message?: string;
}

/** Areas for an optional shell-owned interactive setup handoff. */
export enum AppSetupArea {
  Models = "models",
  Agents = "agents",
  Tools = "tools",
  Skills = "skills",
  Workspaces = "workspaces",
  MCP = "mcp",
}

/** These are UI intentions, not configuration mutation commands. */
export enum AppSetupIntent {
  Configure = "configure",
  Create = "create",
  Fork = "fork",
}

/**
 * Requests trusted shell UI.
 *
 * It contains no settings document, credentials, filesystem registration,
 * or instruction to commit a configuration mutation automatically.
 */
export interface AppSetupRequest {
  readonly area: AppSetupArea;
  readonly intent: AppSetupIntent;
  readonly subject?: ArtifactRef;
}

/** Setup UI can be absent or inaccessible in an execution-only host. */
export enum AppSetupState {
  Completed = "completed",
  Cancelled = "cancelled",
  Unavailable = "unavailable",
}

/** A resulting selection is re-read through the app domain API. */
export interface AppSetupResult {
  readonly state: AppSetupState;
  readonly selection?: SessionArtifactSelection;
  readonly message?: string;
}

/** Minimal host services required by the supplied consumer paths. */
export interface IAppHostAPI {
  /** Applies host URL policy before delegating to the operating environment. */
  openExternalURL(url: string): Promise<AppOpenURLResult>;

  /**
   * Opens shell-owned authorized UI.
   * Consumer components do not import that UI's service dependencies.
   */
  requestSetup?(request: AppSetupRequest): Promise<AppSetupResult>;
}
```

This preserves access to configuration affordances without turning the App SDK into a renamed configuration API.

The existing embedded-app consent flow still applies. A generic link-opening method is not itself a replacement for embedded-view policy enforcement.

---

## 4.6 Scoped Workspace-content refresh

A cache refresh and a source-content refresh are not necessarily equivalent. The contract should distinguish them.

```ts
// sdk/spec/workspaces/workspace_refresh.ts

import type { ArtifactRef } from "@/appsdk/artifacts/artifact";
import type {
  WorkspaceDirectoryView,
  WorkspaceRuntimePlan,
  WorkspaceRuntimeSelection,
} from "@/appsdk/workspaces/workspace";

/** Existing v1 read models are retained for this additive operation. */
export interface AppWorkspaceRefreshResult {
  readonly directory: WorkspaceDirectoryView;
  readonly plan: WorkspaceRuntimePlan;
}

/**
 * Refreshes contents of an already app-visible registered Workspace.
 *
 * It does not register directories, change source configuration, enable
 * resources, change policy, or change the default Workspace.
 */
export interface IAppWorkspaceContentRefreshAPI {
  refresh(request: {
    readonly workspace: ArtifactRef;
    readonly selection: WorkspaceRuntimeSelection;
  }): Promise<AppWorkspaceRefreshResult>;
}
```

The current provider may implement this through existing backend refresh and resolution operations.

Whether that composition is authorized and behaviorally equivalent must be checked in the provider implementation. A `force=true` catalog read must not be claimed to perform this synchronization unless it actually does.

---

## 4.7 Targeted model-capability addition

The existing reasoning, output, Tool, stop-sequence, and cache capabilities should be used rather than replaced.

Temperature support needs an explicit description instead of property-name probing.

```ts
// Addition to the existing appsdk/models/model.ts

/** Missing information is not equivalent to support. */
export enum ModelParameterSupport {
  Supported = "supported",
  Unsupported = "unsupported",
  Unknown = "unknown",
}

/**
 * Effective temperature controls available to an application.
 *
 * Missing bounds mean no bound is known to the consumer.
 * The consumer must not invent a range or silently clamp retained intent.
 */
export interface ModelTemperatureCapabilities {
  support: ModelParameterSupport;
  minimum?: number;
  maximum?: number;
}

/**
 * Existing fields remain unchanged.
 * temperatureCapabilities is the only additive field in this declaration.
 */
export interface ModelCapabilities {
  modalitiesIn?: ModelModalityIn[];
  modalitiesOut?: ModelModalityOut[];
  reasoningCapabilities?: ModelReasoningCapabilities;
  stopSequenceCapabilities?: ModelStopSequenceCapabilities;
  outputCapabilities?: ModelOutputCapabilities;
  toolCapabilities?: ModelToolCapabilities;
  cacheCapabilities?: ModelCacheCapabilities;
  paramDialect?: ModelParameterDialect;

  temperatureCapabilities?: ModelTemperatureCapabilities;
}
```

An absent `temperatureCapabilities` value means unknown.

The implementation work is not complete until the controls consume this field and existing reasoning-budget capabilities. Merely adding the type produces no benefit.

---

## 4.8 Composition without replacing `AppAPI`

```ts
// sdk/spec/application/consumer_services.ts

import type { AppAPIDependencies } from "@/appsdk/appapi";

import type { IAppRuntimeViewAPI } from "../sessions/consumer_view";

import type { IAppRuntimeActionAPI } from "../actions/consumer_action";

import type { IAppCommandRecoveryAPI } from "../commands/consumer_command";

import type { IAppHostAPI } from "../host/consumer_host";

import type { IAppWorkspaceContentRefreshAPI } from "../workspaces/workspace_refresh";

/**
 * Additive application composition.
 *
 * api retains the existing app-domain interfaces.
 * Its Session implementation uses the command-retention wrapper associated
 * with commands.
 *
 * An external provider assembles this object. No provider implementation,
 * transport binding, or backend registration belongs inside the specification.
 */
export interface AppConsumerServices {
  readonly api: AppAPIDependencies;

  readonly views: IAppRuntimeViewAPI;
  readonly actions: IAppRuntimeActionAPI;
  readonly commands: IAppCommandRecoveryAPI;
  readonly host: IAppHostAPI;

  readonly workspaceContentRefresh?: IAppWorkspaceContentRefreshAPI;
}
```

The current `AppAPI` initialization can continue for existing consumers. New applications receive this composition, or a narrower app-owned dependency interface.

There is no requirement to change every current global import in the same release.

---

# 5. Required implementation changes without new public APIs

These changes are part of Proposal 3 even though they do not need another interface.

## Dependency corrections

- Replace the management read calls with their existing app equivalents.
- Use existing app catalog refresh paths.
- Remove management-page APIs from consumer loading paths.
- Replace direct backend link-opening calls with the host port.
- Move configuration dialogs behind shell composition.
- Audit shared Skill, Workspace, MCP, download, and diff components for transitive dependencies.

Pure styling components with “management” in their name do not need to be moved merely because of that name. The dependency and behavior matter.

## Configuration fidelity

The configuration editor must retain its native source object.

For destination editing:

- Keep the original `SessionInvocationDefaultsOverride`.
- Track fields that the user actually edits.
- Apply those edits to the original representation.
- Preserve untouched `clear`, `collectionPolicies`, pinned selections, and collection operations.

A projection into common controls is acceptable. Treating that projection as a lossless serialization format is not.

## JSON normalization

- Decode according to the known transport field type.
- Preserve native JSON strings as strings.
- Preserve native numeric arrays as arrays.
- Preserve `null` as a value.
- Keep omission distinct from `null`.
- Remove transport decoding from ordinary application modules.

## Selection validation

Before dispatch:

- A selected capability that cannot be serialized must produce a diagnostic.
- The original selection must remain in the draft.
- An unavailable or changed selection must not silently disappear.
- Refreshing metadata must not silently replace an authored version guard.

## Shared code placement

Code that knows the current backend representation belongs in the external provider adapter or its compatibility layer.

Reusable UI behavior belongs in shared SDK/client components.

Application-specific behavior remains in the app.

For example:

- Decoding `protocolOutputs`: provider adapter.
- Selecting the authoritative Tool result: shared runtime projection.
- Mapping an offered action to the existing typed command: shared client adapter.
- Choosing a footer rather than a message bubble: Chat UI.
- Validating legal chess moves: chess app.
- Selecting how a diagram is edited: diagrammer app.

---

# 6. Delivery plan and stopping points

## Wave A: make the existing boundary real

Deliver:

- Direct management-read substitutions.
- App catalog refresh ownership.
- Host link abstraction.
- Shell-owned setup handoff.
- Scoped Workspace-content refresh where required.
- Import-boundary tests.

Acceptance evidence:

- Initialize app services without initializing management services.
- Restore Tool selections, inspect Agent capabilities, refresh catalogs, and select a Workspace.
- No consumer path reaches an uninitialized management proxy.
- No supplied direct `backendAPI.openURL` consumer call remains.

This wave produces real value even if no normalized runtime facade is built yet.

## Wave B: close correctness and recovery gaps

Deliver:

- Exact command retention.
- Correct pending and uncertain UI states.
- Explicit same-command retry.
- Configuration-edit fidelity.
- Field-aware JSON normalization.
- Fail-closed handling of unsupported selections.
- Model capability consumption.

Acceptance evidence:

- Simulate a lost acknowledgement after backend acceptance.
- Retry uses the same ID and identical request.
- No second execution is admitted.
- A pending command does not become a fresh send accidentally.
- Edited drafts are not cleared when an older submission is acknowledged.
- Explicit removal, replacement, clear, `null`, `false`, `0`, strings, and numeric arrays survive the relevant paths.

## Wave C: make the second app inexpensive

Deliver:

- Consumer runtime views.
- Shared action dispatch.
- Extraction of the required common rendering/controller code.

Acceptance evidence:

- A small non-Chat app submits structured input through the existing submission API.
- It observes progress and consumes a result through `IAppRuntimeViewAPI`.
- It handles a user request through `IAppRuntimeActionAPI`.
- It imports no Chat runtime modules.
- It contains no provider-output decoder.
- It constructs no Base/Workflow revision combination for offered actions.
- It imports no management or direct transport API.

This is the most useful proof that the SDK work is paying for itself.

A second app need not have a full product UI for this check. An end-to-end feature slice is sufficient.

---

# 7. What would justify moving further toward the larger proposals?

A broader public contract becomes justified when a concrete requirement cannot fit the retained boundary cleanly.

| Trigger                                                                                                                | Targeted next change                                                                      |
| ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| A real second backend cannot implement the required v1 invocation semantics without fake values or misleading behavior | Introduce a portable invocation profile for those actual operations                       |
| Several apps need standalone, sessionless generation                                                                   | Add a standalone execution capability with defined persistence and cancellation semantics |
| Restart recovery is a product requirement                                                                              | Add authoritative command lookup and/or a scoped durable client journal                   |
| Approval and execution must be admitted atomically                                                                     | Add one backend coordinated-action command                                                |
| One app’s connection controls must not affect another app’s work                                                       | Define and implement connection-demand ownership                                          |
| Large binary outputs make inline media impractical                                                                     | Introduce an asset-access domain                                                          |
| Apps require shared durable business documents                                                                         | Add app document storage as an independent capability                                     |
| Native file access needs a stronger authorization boundary                                                             | Introduce grants and reviewed file-change operations after a focused security review      |

None of these triggers automatically justifies replacing every other domain.

---

# 8. Verification limits

The assessment is grounded in the supplied SDK declarations and consumer files.

The following implementation evidence is still needed for sign-off:

- Session and Workflow command-ledger behavior, especially duplicate lookup before revision checks.
- Provider implementations of catalog refresh and Workspace synchronization.
- Observation ordering and reconnect behavior.
- Transport encoding of opaque JSON fields.
- Shared components imported from `skills`, `workspaces`, `mcpservers`, and the Markdown/diff implementation.

These are validation requirements, not reasons to postpone the boundary corrections that are already supported by the existing interfaces.

## Final recommendation

The larger proposals should not be implemented as a broad rewrite now.

The immediate investment should be:

- Make the existing app interfaces sufficient in actual consumer paths.
- Fix request and value fidelity.
- Retain command identity correctly.
- Centralize reusable runtime projection and action dispatch.
- Prove the result with one non-Chat application slice.

That captures most of the concrete near-term value without paying for a new identity system, execution protocol, storage model, renderer abstraction, and error protocol at the same time.

The success measure is not a cleaner directory tree. It is that the next app contains its business behavior and UI, rather than another copy of Chat’s backend-client machinery.
