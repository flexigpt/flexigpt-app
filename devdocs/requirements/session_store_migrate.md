# Proposal 1: Remove `legacy-v2` persistence and make V2 a canonical read-projection facade

## Decision

Keep the V2 runtime and V2 Wails API temporarily, but remove the V2 persisted document model.

The V2 facade becomes the compatibility boundary. It must no longer be a second Store implementation.

The resulting ownership is:

```mermaid
flowchart LR
    V2API[V2 Wails API] --> V2Runtime[Existing V2 runtime]
    V2Runtime --> Bridge[V2 checkpoint and recovery bridge]
    Bridge --> Store[Canonical sessionstorev3.Store]

    Store --> Canonical[Canonical session document]
    Store --> Attachments[Canonical attachment snapshots]
    Store --> Derived[Derived index and FTS]

    V2API --> ReadFacade[V2 read projection facade]
    ReadFacade --> Store

    V3API[V3 API, not active during this change] --> Store
```

The V2 runtime remains the active behavior engine for now. It continues to provide:

- Detailed V2 stream callbacks.
- V2 runtime event notifications.
- V2 Run usage.
- V2 Tool and wait behavior.
- V2 UI behavior.

The Store becomes the only durable authority.

No existing `legacy-v2` data must be migrated, imported, exported, or preserved. The old data can be deleted.

## Current problem

The existing compatibility facade is not only a facade.

It owns a second persisted model:

- `internal/sessionstorev3/store.go` has `v2Documents`.
- `internal/sessionstorev3/store.go:New` creates `legacy-v2`.
- `internal/sessionstorev3/v2_compat.go` defines `v2Document`.
- `V2Compatibility.HandleCheckpoint` writes `v2Document` values.
- `V2Compatibility.Restore` restores V2 Sessions and Runs from those documents.
- `V2Compatibility.ListSessions`, `SearchSessions`, and `ExportSession` query the V2 document collection directly.

This must end. The Store must not import V2 runtime types or own V2 persistence behavior.

## Target structure

Create a dedicated compatibility package outside `sessionstorev3`.

Suggested package:

```text
internal/sessionv2compat
```

Suggested responsibilities:

| Component               | Responsibility                                                                                    |
| ----------------------- | ------------------------------------------------------------------------------------------------- |
| `CheckpointBridge`      | Converts V2 checkpoint state into the canonical persisted session representation.                 |
| `RecoveryBridge`        | Reconstructs V2 runtime Session and Run views from canonical persisted state.                     |
| `ReadFacade`            | Implements V2 Store reads from canonical Store reads and projections.                             |
| `ProjectionAdapter`     | Converts canonical Session data to V2 `Session`, `RunSnapshot`, conversation, lists, and exports. |
| `AttachmentProjection`  | Loads canonical attachment snapshots when V2 references are required by a V2 read model.          |
| `CompatibilityMetadata` | Retains only V2 facts that cannot be derived from canonical data.                                 |

The compatibility package may import:

```text
internal/agentruntime-go/session
internal/agentruntime-go/sessionv3
internal/sessionstorev3
```

The canonical Store must not import:

```text
internal/agentruntime-go/session
internal/sessionv2compat
```

## Canonical write behavior

The compatibility bridge must write canonical session state only.

It must not write:

- `v2Document`
- A V2 transcript copy
- A V2 Run array copy
- A second V2 search index
- A second V2 export document
- A second V2 tombstone model

A small compatibility section is acceptable only for facts that cannot be reconstructed from canonical state. Examples:

```text
V2 Run ID to canonical normal-turn identity
V2 Run revision
V2 command fingerprint identity
V2 configuration intent, only if V3 defaults cannot reconstruct it
```

It must not become a hidden copy of the old V2 Session and Run model.

## Canonical read behavior

The V2 read facade should read from the canonical Store:

- `sessionstorev3.Store.ReadSession`
- `sessionstorev3.Store.ReadConversation`
- `sessionstorev3.Store.ReadSessionRuntimeProjection`
- `sessionstorev3.Store.ReadSessionSnapshotProjection`
- `sessionstorev3.Store.ReadExecution`
- attachment snapshot reads through the canonical attachment Store

The V2 read facade must produce:

- V2 `Session`
- V2 conversation projection
- V2 `RunSnapshot`
- V2 Run lists
- V2 Session lists
- V2 search results
- V2 semantic export text

Search behavior may change. It is acceptable for the V2 facade to delegate to canonical V3 search and adapt returned Session list items to V2 transport types.

The facade does not need to preserve:

- V2 substring-only search.
- V2 decimal page token behavior.
- V2 exact search sort behavior.

## Runtime ownership during this change

Do not run an independent V3 Runtime over the same canonical Store while the V2 runtime remains active.

The application should have:

- One active V2 runtime.
- One canonical Store.
- One V2 checkpoint/recovery bridge.
- One V2 read facade.

The V3 wrapper may remain compiled, but it must not restore and mutate the same canonical Session documents during this change.

This prevents two state machines from restoring and writing the same logical Session.

## Stream, usage, and event requirements

The V2 runtime event behavior must remain unchanged.

Observed V2 event behavior includes:

- `Runtime.Subscribe`.
- Detailed V2 `RuntimeEvent` values.
- Model stream text events.
- Model stream thinking events.
- Model operation state events.
- Tool state events.
- Wait state events.
- Per-operation provider usage.
- Debug and protocol output state.

Relevant code:

- `internal/agentruntime-go/session/runtime.go:Subscribe`
- `internal/agentruntime-go/session/runtime.go:recordRunEventLocked`
- `internal/agentruntime-go/session/dispatch.go:appendModelStream`
- `internal/agentruntime-go/session/dispatch.go:finishModelExecution`
- `cmd/agentgo/wrapper_session_runtime.go:setApplication`

The bridge must preserve enough canonical facts that V2 recovery and V2 Store reads retain usage, stream state, model output, Tool state, and wait state.

The current V2 runtime itself can continue publishing the detailed events. The Store bridge must not replace V2 runtime events with V3 coarse `workChanged` events.

## Legacy deletion requirements

Remove the V2 document collection and its physical directory.

Source-level removals include:

```text
internal/sessionstorev3/v2_compat.go
legacyV2Directory
Store.v2Documents
stableV2Filename
v2Document
v2DocumentKind
V2Compatibility persistence methods
```

Expected physical cleanup behavior:

```text
<canonical-session-store-base>/legacy-v2
```

No migration or backup code is required.

The existing app path `sessions_v1` is also dead in the supplied composition. It should be removed from active initialization if no remaining source references require it.

Relevant current code:

- `cmd/agentgo/app.go:newApp`
- `cmd/agentgo/app.go:initManagers`
- `internal/sessionstorev3/store.go`
- `internal/sessionstorev3/v2_compat.go`

## Expected code changes

### `internal/sessionstorev3`

Change `Store` so it owns only canonical V3 persistence:

- Remove `legacyV2Directory`.
- Remove `v2Documents`.
- Remove V2 document initialization from `New`.
- Remove V2 document cleanup from `Close`.
- Remove the V2 compatibility persistence facade.
- Keep canonical documents, index, FTS, tombstones, and attachments.

### New `internal/sessionv2compat`

Add:

```text
checkpoint_bridge.go
recovery_bridge.go
read_facade.go
projection.go
attachment_projection.go
types.go
```

The bridge must implement the old V2 runtime ports:

```go
sessionRuntime.CheckpointSink
sessionRuntime.RecoverySource
sessionRuntime.SessionDeletionSink
```

The read facade must provide the methods currently consumed by:

```text
cmd/agentgo/wrapper_session_store.go
```

### `cmd/agentgo`

Change composition so:

- `SessionStoreWrapper` receives a V2 read facade interface.
- `InitComposedSessionRuntime` receives the V2 checkpoint and recovery bridge.
- `sessionstorev3.Store.V2Compatibility()` is removed.
- The app does not initialize a second live V3 Runtime against the same Store during this preparation change.
- Existing V2 Wails method names and return types remain stable.

## Explicit non-goals

This change does not:

- Retire the V2 runtime.
- Move packages into `basesession`.
- Move workflow code.
- Preserve `legacy-v2` data.
- Add a V3 frontend migration.
- Preserve old V2 search semantics.
- Add tests or documentation.
- Change Tool retry policy yet.

The next proposal performs the runtime and package split.
