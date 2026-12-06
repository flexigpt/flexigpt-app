# Corrected preparation proposal: keep the V2 facade inside `sessionstorev3`

The V2-facing read projection belongs in `internal/sessionstorev3`, with `v2_compat_read.go` as the public redirector. The facade can keep its existing Go-facing name, such as `V2Compatibility`, because the current wrappers already consume that API. However, the persisted schema must not contain V2-specific data, V2 metadata, or a hidden V2 document.

The important distinction is:

- V2 names may exist in Go adapter methods and file names because they describe a temporary transport facade.
- V2 names must not exist in the canonical persisted JSON schema.
- The persisted schema must use natural base-session concepts that will move to `basesession` later.

There should be no new `sessionv2compat` package.

There should be no `legacyV2`, `v2Document`, `v2State`, `v2Run`, `compatibility`, or similar persisted JSON field.

There should be no migration reader. Only documents written by the new implementation need to be restored and projected later.

## Goal

Remove the `legacy-v2` collection completely.

Keep this temporary public shape:

```go
sessionstorev3.Store
sessionstorev3.Store.V2Compatibility()
sessionstorev3.V2Compatibility
```

Change its implementation so that:

- `HandleCheckpoint` translates active V2 runtime checkpoints into natural canonical base-session facts.
- `HandleSessionDeleted` writes a canonical tombstone.
- `Restore` reads only canonical documents written by the new code.
- `ReadSession`, `ReadConversation`, `ReadRun`, list, search, and export all project from canonical Store data.
- No V2 document collection exists.
- No V2 document is read.
- No V2 document is written.

## Canonical schema direction

The first change should add only natural base-session concepts to the current canonical session model.

Good names:

```text
BaseSession
Conversation
Turn
TurnState
TurnLimits
TurnUsage
ModelOperation
ToolCall
ToolAttempt
ToolResult
Wait
Continuation
AppInstance
```

Bad names:

```text
V2Session
V2Run
LegacyV2
CompatibilityState
V2Document
LegacySessionBlob
V2ProjectionData
```

The natural base-session facts should be sufficient for:

- Session title, timestamps, revision, defaults, metadata.
- Conversation messages.
- Turn identity and turn revision.
- Active and terminal turn state.
- Model operations and stream state.
- Provider usage, protocol outputs, debugger details.
- Tool calls, attempts, results, waits, continuation, controls, and outcome.
- App instances, views, and App context.
- Attachment handles and attachment source projection through canonical snapshots.

The next structural change will move these natural types into:

```text
internal/agentruntime-go/basesession
```

This preparation change must not fake V2 Runs as V3 Workflow Executions. There is no need to construct ProgramFrames, Workflow WorkItems, Workflow retry state, or Workflow data merely to persist a normal V2 conversation.

## Canonical Store shape

The Store can retain its existing V3 document envelope, but it should contain a base-session representation in a natural form.

For example, the eventual direction can be conceptually similar to:

```go
type Session struct {
    ID            SessionID
    Revision      Revision
    Title         string
    CreatedAt     time.Time
    UpdatedAt     time.Time

    Base          BaseSession
    EventSequence uint64
    Commands      []CommandRecord
}
```

The exact field arrangement can differ. The constraints are:

- One canonical Session document.
- One canonical Session identity.
- One canonical tombstone model.
- One canonical attachment store.
- No V2 blob.
- No second transcript.
- No second Run list.
- No V2-only JSON section.

If existing current V3 fields can naturally hold a fact, reuse them. Add only fields that are necessary to represent normal base-session behavior without workflow fiction.

## `v2_compat_read.go` responsibility

Rename or replace the current `internal/sessionstorev3/v2_compat.go` with:

```text
internal/sessionstorev3/v2_compat_read.go
```

This file should be the public V2 facade entry point.

It should contain or expose:

```go
func (s *Store) V2Compatibility() *V2Compatibility
```

The facade should route V2 reads to canonical Store data:

```go
ReadSession
ReadConversation
ReadRun
ListSessionRuns
ListSessions
SearchSessions
ExportSession
```

It may use internal projection helpers in nearby files, for example:

```text
internal/sessionstorev3/v2_compat_projection.go
internal/sessionstorev3/v2_compat_write.go
```

Those files are still inside `sessionstorev3`. They are implementation files, not a second compatibility package.

The public facade should not directly access a V2 mapstore collection because that collection must no longer exist.

## Write and restore behavior

The V2 facade still needs checkpoint and recovery methods because the existing V2 runtime uses these ports.

Keep the existing V2-facing methods if current callers need them:

```go
HandleCheckpoint
HandleSessionDeleted
Restore
```

But change them so they translate between:

```text
V2 runtime checkpoint view
<-> natural canonical base-session document
```

The promised compatibility scope is only:

```text
new V2 runtime write
-> canonical Store document
-> new V2 runtime restore/read projection
```

Do not support:

```text
old legacy-v2 document
-> new Store
```

Do not add fallback decoders.

Do not add import code.

Do not add export code for old persisted data.

## Search and pagination

Search semantics are allowed to change.

The V2 facade should use canonical Store search where practical:

```go
Store.ListSessions
Store.SearchSessions
```

Then project the returned session list items to V2 response types.

It is acceptable that:

- Page tokens change.
- Search grammar changes.
- Full-text search includes richer canonical content.
- Sort behavior follows canonical Store behavior.

Do not recreate the old V2 manual scan and substring search.

## Attachments

V2 transport reads may still need V2 attachment references.

Use canonical attachment snapshots:

```go
Store.LoadSnapshot
attachment.AttachmentSnapshot.Reference
```

Do not persist attachment source references a second time only for V2.

The write path should capture normal attachment handles through the canonical attachment Store. The read projection can reconstruct a V2 attachment reference from the snapshot when a V2 response requires it.

## Minimal validation rule

Do not build a new validation subsystem for this change.

The prior bad direction to avoid is adding many artificial checks such as:

- Per-byte validation loops.
- New timestamp ordering rules.
- New revision ordering rules.
- Deep hand-written validation for every translated nested field.
- Duplicate validation that existing Store code already performs.
- V2-specific validation rules in the canonical schema.
- New maximums for each translated collection without an existing Store reason.

Use only:

- Existing Store document size limits.
- Existing Store identity checks.
- Existing `jsonutil` canonicalization and typed JSON decode helpers.
- Existing natural validation where it is already required by the canonical model.
- Minimal structural checks needed to avoid writing a malformed canonical document.

The translation should use `jsonutil` cloning and JSON-safe conversion. It should not attempt to prove every historical runtime invariant.

## Runtime ownership in this preparation change

Only the V2 runtime should be active against the canonical Store.

The current app initializes both:

- The V2 runtime.
- The V3 runtime.

That must not continue while they share canonical persisted documents.

For this preparation change:

- Keep the V2 runtime active.
- Keep V2 Wails wrappers active.
- Keep the V3 wrapper compiled if necessary.
- Do not initialize or restore an active V3 runtime that writes the same Store.
- Leave V3 frontend migration for the later structural change.

This preserves existing V2 stream callbacks and detailed events.

## Required source removals

Remove from `internal/sessionstorev3`:

```text
legacyV2Directory
Store.v2Documents
v2Document
v2DocumentKind
v2CompatibilitySchemaVersion
v2DocumentExtension
stableV2Filename
decodeV2DocumentJSON
validateV2Document
validateV2LiveDocument
legacy-v2 mapstore initialization
legacy-v2 mapstore close logic
legacy-v2 list and scan logic
```

Remove the physical Store subdirectory during Store startup:

```text
<store-base>/legacy-v2
```

No migration is required.

No old document read path is required.

The implementation may add these Store-local files:

```text
internal/sessionstorev3/v2_compat_read.go
internal/sessionstorev3/v2_compat_write.go
internal/sessionstorev3/v2_compat_projection.go
```

No new package should be created for V2 compatibility.

## Session migration completion task list

This list applies only to the current canonical format and current source. It does not require old V2 or old V3 documents to be readable. Do not add migration readers, fallback decoders, legacy imports, backup formats, or persisted V2 blobs.

- [ ] Make `basesession.Session` the only durable normal-session aggregate. Keep normal identity, title, revision, metadata, conversation, turns, model operations, Tool calls, waits, App facts, event sequence, and normal command records in `internal/agentruntime-go/basesession`. Current issue: `internal/agentruntime-go/workflowsession/state.go`, `StateFromSession`, and `SessionFromBase` create and persist a second normal-session representation through `Activities`, `Executions`, `ConversationOwnership`, and workflow-local commands.

- [ ] Restrict `workflowsession.State` in `internal/agentruntime-go/workflowsession/state.go` to Workflow-only extension facts. Remove normal conversation messages, normal chat turns, normal Session defaults, normal model-operation state, and normal App session state from Workflow-owned persistence. Workflow state can retain Workflow executions, ProgramFrames, Workflow WorkItems, Workflow waits, triggers, resources, retries, reconciliation, compensation, Workflow command records, and Workflow-specific audit facts.

- [ ] Remove normal Session behavior from `internal/agentruntime-go/workflowsession`. Move or delete the normal behavior in `normal_session.go`, `normal_app.go`, `normal_configuration.go`, and the normal conversation and Agent-loop runtime paths in `program.go`. `workflowsession` must not own `SubmitMessage`, normal continuation control, normal Tool batch control, edit-and-resend, normal App Tool execution, or normal conversation ownership.

- [ ] Replace the current composite `workflowsession.Session` model with a Workflow runtime view that references canonical BaseSession facts instead of copying them. Current issue: `SessionFromBase` copies selected Base fields but does not include `basesession.Session.Conversation` or `basesession.Session.Turns`, while V3 projections read `Timeline` and `Executions`. The replacement must receive Base facts through a narrow BaseSession read interface and must persist only Workflow extension facts.

- [ ] Rework `internal/sessionstorev3.Store.ReadSession`, `ReadConversation`, `ReadSessionRuntimeProjection`, and `ReadSessionSnapshotProjection` so normal conversation and normal runtime projections come from BaseSession facts, while Workflow projections come from `workflowsession.State`. Do not route Base conversation reads through `workflowsession.BuildConversationProjection`, because that projection currently reads only Workflow `Timeline`.

- [ ] Keep V3 Workflow projection separate from Base projection. Update `internal/agentruntime-go/workflowsession/projection.go` so it projects Workflow executions, frames, WorkItems, Workflow waits, triggers, and Workflow activities only. Do not use `ActivityKindMessage` as a second normal conversation transcript.

- [x] Remove V2 Session contract ownership from normal setup. The coordinator,
  Model preparation, Tool preparation, MCP preparation, Skill preparation,
  and attachment hydration now consume BaseSession contracts directly.
- [ ] Rename or relocate the transitional
  `internal/agentruntimesetup/sessionruntime` package after its remaining V2
  composition entry point is moved. It must not regain V2 request, execution,
  or persistence ownership.

- [ ] Update `cmd/agentgo/wrapper_sessionv3_runtime.go` so V3 normal-session methods call BaseSession-owned runtime methods. `CreateSession`, `SubmitMessage`, `RenameSession`, `UpdateSessionDefaults`, normal continuation commands, normal Tool commands, normal App commands, and normal read projections must not call `workflowsession.Runtime` methods that return `ErrBaseSessionRequired`.

- [ ] Remove `normalSessionCommandUnavailable` from `internal/agentruntime-go/workflowsession/runtime.go` by removing the rejected normal command surface from WorkflowSession or by moving those commands to BaseSession. A public wrapper method must not remain bound to an implementation that always rejects the operation.

- [x] Keep `internal/agentruntime-go/session` as the V2 transport language only. Its `Runtime` translates V2-only command envelopes, snapshots, Run views, event names, and error payloads, but does not own normal execution state, normal setup policy, persistence state, or a second runtime lifecycle.

- [x] Preserve concrete V2 transport structs only where their JSON envelope differs. Shared values use temporary BaseSession aliases while callers are moved manually. V2-only command envelopes remain converted at the `session` adapter boundary.

- [x] Replaced transport-neutral duplicate contracts with direct BaseSession contracts. `session.Clock`, `session.IDGenerator`, `session.ModelStream`, `workflowsession.WorkStream`, and `workflowsession.AppResourceReadResult` no longer duplicate BaseSession contracts.

- [x] Replaced wire-neutral V2 runtime facts with BaseSession types. This includes lifecycle enums, artifact references, history selection, operation errors, Tool attempts, Skill state, Driver state, turn limits, turn usage, turn outcomes, and App context content. V2 raw-JSON transport values and V2-specific Run transport remain concrete.

- [ ] Remove all Go type aliases from the migration path. The attached
  `session` and `basesession` source currently has no `type X = Y`
  declarations. Recheck uninspected callers before deleting any alias that is
  outside this source set.

- [x] Remove V2 direct Tool capability selection end to end. The V2 wire
  boundary retains only `capability.artifact`; BaseSession accepts only
  `ToolSelectionIntent.Artifact`.

- [ ] Replace `workflowsession` aliases of BaseSession IDs and normal types with direct references to `basesession` types in function signatures and fields. For Workflow-only concepts, define concrete Workflow types in `workflowsession`. Do not recreate BaseSession types under WorkflowSession names. This remains out of scope for the V2 Session cleanup.

- [ ] Replace V2 attachment aliases with either direct `attachment` domain types at internal boundaries or concrete V2 wire structs at the V2 boundary. `session.AttachmentReference` must not remain a type alias if aliases are removed, but V2 wire compatibility must remain explicit through conversion code.

- [ ] Define one canonical Store write contract for Base and Workflow changes. `BasePersistence.HandleCheckpoint` must update Base facts while preserving the current Workflow extension. Workflow checkpoint handling must update Workflow facts while preserving the current Base aggregate. Neither path may serialize a composite Workflow Session that duplicates Base conversation state.

- [ ] Change `baseWorkflowSessionBridge.HandleCheckpoint` in `cmd/agentgo/base_workflow_session_bridge.go` so it synchronizes WorkflowSession from the Base snapshot that the Store actually retained or committed. Current issue: `BasePersistence.HandleCheckpoint` can retain a newer Base checkpoint through `mergeBaseSessions`, while the bridge synchronizes the older submitted `view.Session`.

- [ ] Serialize Base checkpoint synchronization per Session or attach a monotonic checkpoint generation to the bridge. `basesession.Runtime.flushEffects` dispatches checkpoint effects asynchronously, so a later state mutation can reach Store before an earlier checkpoint. The bridge must never apply an older Base view to WorkflowSession after the Store has retained a newer one.

- [ ] Preserve the existing `DerivedIndexError.CheckpointCommitted` behavior while changing bridge synchronization. A derived index failure can still mean that the canonical document committed. The bridge must synchronize from the canonical committed document, not from the failed derived-index operation input.

- [ ] Replace the Base deletion port that accepts only a Session ID with a canonical tombstone write that carries deletion time and complete command records. Current issue: `basesession.Runtime.DeleteSession` removes the live Session before `finishCommandLocked`, and `BasePersistence.HandleSessionDeleted` writes an empty tombstone command list.

- [ ] Persist the accepted deletion receipt before removing the live BaseSession aggregate. The canonical tombstone must contain the deletion command receipt and all retained Base and Workflow command records, keyed by command ID and checked for fingerprint conflicts.

- [ ] Make both BaseSession deletion and WorkflowSession deletion call the same Store tombstone operation. The operation must remove both Base and Workflow payloads, preserve one complete command record set, delete derived index entries, and restore durable retired-session command idempotency after restart.

- [ ] Remove the separate Workflow command view that loses Base command records. `workflowsession.State.Commands` and `SessionFromBase` currently use Workflow commands without merging `basesession.Session.Commands`. Define one canonical aggregate command record representation for tombstones and one clear ownership rule for live Base and Workflow commands.

- [ ] Make `sessionstorev3.V2Compatibility()` the single V2 read projection facade. Keep `ReadSession`, `ReadConversation`, `ReadRun`, list, search, and export in `internal/sessionstorev3/v2_compat_read.go`, all sourced from canonical Base facts and attachment snapshots.

- [ ] Make `BasePersistence` the sole canonical V2 write, delete, and recovery path used by the active V2 runtime. If any retained public `V2Compatibility` checkpoint, deletion, or restore methods are required, implement them only as thin delegates to `BasePersistence`; they must not introduce a V2 document model, V2 blob, V2 collection, or V2 conversion checkpoint.

- [ ] Keep `sessionstorev3` persistence neutral. `sessionDocument` must remain one envelope with canonical Base facts and optional Workflow extension facts. Do not add fields named for V2, compatibility, legacy state, V2 Run, V2 Session, or raw V2 JSON.

- [ ] Update `documentFTSValues` in `internal/sessionstorev3/store_fts.go` after the state split. Index Base conversation text once from BaseSession, then index Workflow-specific action and workflow activity text from Workflow state. Do not index a duplicate normal message transcript from Workflow `Activities`.

- [ ] Keep V2 list and search behavior sourced from canonical index and FTS. V2 list may skip a document without Base state. Do not restore manual V2 substring scans, decimal-token behavior, or a second V2 search index.

- [ ] Move attachment-domain conversion out of Session-dependent attachment setup. `internal/agentruntimesetup/attachmentruntime/session_references.go`, `sessionv3_admission.go`, and `workflow_binding.go` must not import `session` or `workflowsession`. Their inputs and outputs must use attachment-domain records. BaseSession and WorkflowSession adapters must translate at composition boundaries.

- [x] Remove the fallback source-backed attachment materialization path for durable Session data in `ReferenceMaterializer.ContentBlocks`. Current code accepts references without handles and falls back to source inspection. For newly written canonical Session data, durable replay must use attachment snapshot handles only. Keep any pre-admission source inspection outside persisted Session replay.

- [ ] Keep attachment handles in canonical Base facts and reconstruct V2 attachment references only in `sessionstorev3/v2_compat_projection.go` through `Store.LoadSnapshot` and `AttachmentSnapshot.Reference`. Do not persist a duplicate V2 attachment reference copy.

- [ ] Move V2 MCP adapter types out of `internal/agentruntimesetup/mcpruntime/tool_executor.go`. The MCP domain must expose MCP-domain evaluation, approval, invocation, and result contracts. A BaseSession composition adapter must convert between those contracts and BaseSession Tool ports. `mcpruntime` must not import `session`.

- [ ] Move V3 MCP adapter types out of `internal/agentruntimesetup/mcpruntime/v3.go` and `workflow_preparation.go`. MCP discovery, approval, policy, digest, connection, and invocation remain MCP-domain behavior. WorkflowSession composition translates prepared MCP facts into Workflow Tool bindings.

- [ ] Move Tool runtime Session adapters out of `internal/agentruntimesetup/toolruntime/contracts.go`, `go_executor.go`, `v3.go`, and `provider_sdk.go`. Tool runtime must expose Tool-domain binding and execution contracts. BaseSession and WorkflowSession setup adapters must own conversion to normal Tool calls and Workflow WorkItems.

- [ ] Move Skill runtime Session adapters out of `internal/agentruntimesetup/skillruntime/session_executor.go`, `v3.go`, and `v3_hydration.go`. Skill runtime must expose Skill selection, rendering, lifecycle Tool, and execution contracts without importing Session packages. BaseSession and WorkflowSession composition must translate those contracts.

- [ ] Move contribution result types out of `internal/agentruntimesetup/contributionruntime/prepared.go`. `PreparedContributionPlan` currently uses `workflowsession` types directly. Define neutral contribution-domain selections, pins, Tool facts, Skill facts, MCP facts, and ownership facts in the contribution boundary. Convert them to BaseSession or WorkflowSession types in the corresponding setup package.

- [ ] Remove `workflowsession` imports from `internal/agentruntime-go/workbinding/contracts.go`. Define neutral workbinding request, result, effect, wait, and port contracts there. Keep conversion between neutral workbinding contracts and WorkflowSession WorkItem types in `agentruntimesetup/workflowruntime`.

- [ ] Keep `workflowruntime -> workflowsession` as the allowed setup-to-runtime dependency. Do not move Artifact Store, Tool, MCP, Model, Skill, or source-domain logic into `workflowsession` to compensate for removed domain-to-session imports.

- [ ] Keep inference independent from Session internals. `internal/agentruntime-go/inference` must continue to receive only a prepared provider configuration, prepared inputs, prepared Tool choices, and stream callbacks. Do not move Session selection, Artifact resolution, attachment materialization, MCP preparation, or Skill rendering into inference.

- [ ] Separate durable App route facts from private runtime bindings. Current issue: `basesession.AppInstance.Route` and `AppRoute.Binding` use `json:"-"`, and recovery clears routes. Persist only a canonical semantic route record that is safe to store, such as server identity, resource URI, immutable Tool binding identity, and required source pin. Keep live client handles, approval tokens, and private executor state out of persistence.

- [ ] Add recovery-time App route rebinding through the MCP domain. After BaseSession restore, validate that the persisted App route still belongs to the originating MCP server and re-create only the process-private execution binding required by `ExecuteAppTool` and `ReadAppResource`. Do not treat a recovered App as permanently unavailable merely because a private pointer was not serialized.

- [ ] Preserve V2 App behavior through the adapter after App route rebinding. `session.Runtime.ExecuteAppTool`, `OpenAppView`, `StageAppContext`, and `ReadAppResource` must continue to map V2 Run and App identifiers to BaseSession turn and App identifiers without using direct capability selection.

- [x] Replace package-local JSON conversion helpers with direct `jsonutil` use. Remove `cloneJSON` and `cloneRaw` in `internal/agentruntime-go/session`, `cloneJSON` and `cloneRaw` in `internal/agentruntime-go/basesession`, `canonicalTranslate`, `cloneV2Raw`, and `cloneV2RawSlice` in `internal/sessionstorev3/v2_compat_projection.go`, and clone wrappers in `internal/agentruntime-go/workflowsession` that only call `jsonutil.CloneJSONInValue`.

- [x] Add only narrowly necessary JSON helpers to `internal/jsonutil`. Add a shared raw JSON clone helper for `json.RawMessage` if needed, and use existing `EncodeToJSONRaw`, `DecodeJSONRaw`, `DecodeJSONRawNumbers`, `CanonicalValueFrom`, `DecodeCanonicalValue`, `Canonicalize`, and `CloneJSON` instead of creating package-local JSON utility facades.

- [x] Stop using `CloneJSONInValue` where clone failure can silently preserve the input reference. `jsonutil.CloneJSONInValue` returns the original input on marshal or unmarshal failure. Durable state mutations must use the error-returning `jsonutil.CloneJSON` or operate on immutable typed values. Do not rely on a failed JSON clone to create ownership isolation.

- [ ] Split durable data from runtime-private fields before using JSON cloning. Current issue: JSON cloning drops `json:"-"` fields, which is why `basesession.CloneSession` manually restores attachment references and still loses App routes. Persistent structs must contain only durable facts. Runtime-private bindings must live in explicit private registries or be rebuilt through owning domains.

- [x] Replace direct `encoding/json` marshal, unmarshal, decoder, and raw-copy operations at durable Session, Workflow, Store, and setup boundaries with the appropriate `jsonutil` operation. This includes durable driver state in `basesession/driver.go` and `chat_driver.go`, Session and Workflow state decoding, Store document decoding, V2 projection conversion, and adapter translation. Keep direct `encoding/json` use only inside `jsonutil` or where an external library requires a raw transport value after `jsonutil` has produced it.

- [x] Convert arbitrary JSON persisted by BaseSession from `json.RawMessage` to `jsonutil.CanonicalValue` where it is part of canonical durable facts. This includes metadata, protocol inputs and outputs, Tool arguments, structured Tool output, App output, wait summaries, wait schemas, continuation metadata, driver state, and debugger data. Keep `json.RawMessage` only at the V2 transport boundary where the V2 API requires it.

- [x] Remove byte-for-byte canonical JSON validation from Store restore and projection paths. `internal/sessionstorev3/store_helpers.go` currently uses `jsonutil.DecodeCanonicalObjectExactInto` for session documents and index records. Use canonicalization plus typed structural decoding instead. Canonical Store writes can still produce canonical bytes, but reads must not reject a structurally valid current-format document only because of field order or whitespace.

- [x] Use `jsonutil.CanonicalValue` for remaining BaseSession driver state,
  Runtime event data, and runtime-private Tool authorization values. These
  values retain their JSON payload form without exposing `json.RawMessage`.

- [x] Remove recursive full-model validation from normal Store read and write paths when the data was produced by the typed runtime path. Keep Store document size limits, canonical Session ID validation, document-kind checks, Base-versus-envelope identity checks, and required payload presence checks. Do not recursively validate every Workflow timestamp, revision, sequence, nested output, or historical execution invariant on every checkpoint and restore.

- [x] Remove arbitrary BaseSession and WorkflowSession identifier limits that are not Store identity rules. `basesession.ValidateID` and `workflowsession.validateID` currently impose a `16<<10` limit on many unrelated IDs. Let owning domains validate their own Artifact, MCP, Tool, and provider identifiers. Keep the Store Session ID check through `uuidutil.ValidateUUIDv7`.

- [x] Remove the `maximumMessageAttachmentSources` limit in `workflowsession.MessageInput.Validate` unless it is an established attachment-domain admission limit. Store document size and attachment-domain capture limits are the correct boundaries. Session runtime must not add an independent arbitrary source-count cap.

- [x] Remove artificial timestamp ordering checks from persistence translation and restore validation where they are not needed for immediate execution. Review `CleanupState.Validate`, `Attempt.Validate`, `retryProgramState.Validate`, and similar methods. Keep only checks that prevent an actual invalid runtime operation, not checks that reject historical durable facts because one timestamp precedes another.

- [ ] Remove redundant nested nil checks after successful construction. `newApp`, wrapper initializers, `sessionruntime.New`, `workflowsessionruntime.New`, `workflowruntime.NewAdmission`, `basesession.NewRuntime`, and `workflowsession.NewRuntime` must validate mandatory dependencies once. After construction, internal methods must treat immutable dependency fields as present instead of repeatedly checking parent service structs for nil.

- [ ] Keep nil and closed-state checks only at true lifecycle boundaries. Retain checks for optional command fields, externally supplied input pointers, cancelled contexts, wrapper methods callable after close, and explicit runtime shutdown. Remove repeated checks such as `if b == nil || b.mcpTools == nil`, `if e == nil || e.runtime == nil`, and equivalent dependency guards inside internal execution methods after the constructor has established the invariant.

- [ ] Make dependency fields immutable after construction so removal of repeated nil checks is safe. Do not support late rebinding of Model, Tool, MCP, Skill, attachment, Artifact, or provider dependencies. A close operation may mark the runtime closed, but it must not partially null internal dependencies while work can still execute.

- [ ] Keep one BaseSession retry eligibility implementation. `basesession.ToolRetryEligibility` must remain the lifecycle-only retry authority. Workflow retry code can use the BaseSession eligibility type directly after alias removal, but must not recreate replay-safety, effect-kind, non-idempotency, or recovery-uncertainty rejection gates.

- [ ] Preserve retry lifecycle guards while removing duplicate code. Retry must reject binding, dispatched, resolving, consumed, terminal, and invalid revision states. It must allow failed, blocked, uncertain, and completed non-success Tool work when those lifecycle guards pass. MCP admission and approval rules remain domain checks, not retry eligibility checks.

- [ ] Preserve detailed V2 events while moving normal behavior to BaseSession. Keep `session-runtime:event`, V2 Run event names, text stream events, thinking stream events, usage, Tool events, wait events, continuation events, automation events, App events, and recovery events. `session/adapter_translate.go` must explicitly convert every BaseSession event payload that differs from the V2 transport shape.

- [ ] Keep V3 Workflow events on `session-v3-runtime:event` and do not use coarse Workflow `workChanged` events as a replacement for V2 normal runtime events. V2 normal events must continue to come from BaseSession; V3 Workflow events must describe Workflow execution facts only.

- [ ] Preserve provider usage, protocol outputs, debugger details, Tool output contents, attachment handles, and App semantic output in BaseSession projection. `sessionstorev3/v2_compat_projection.go` must translate these canonical facts without creating a V2 persisted cache or silently discarding fields.

- [ ] Keep one Store instance in `cmd/agentgo/app.go`. Continue passing the same `sessionstorev3.Store` to Base persistence, V2 read projection, attachment snapshot storage, and Workflow persistence. Do not create a V2 Store, a Workflow-only Store, or a second attachment Store.

- [ ] Keep startup ordering explicit: initialize BaseSession persistence and restore first, initialize WorkflowSession after BaseSession is available, then bind the Base-to-Workflow bridge. After the ownership split, the bridge must synchronize only Base facts and must not create or restore a duplicate normal conversation runtime.

- [ ] Remove stale package names and imports after the moves. `internal/agentruntimesetup/sessionruntime` must no longer be the normal canonical setup owner after BaseSession setup exists. Keep `workflowsessionruntime` limited to Workflow binding and execution composition. Ensure no package imports deleted `sessionv3` or `sessionv3runtime` paths and no new compatibility package is introduced outside `sessionstorev3`.
