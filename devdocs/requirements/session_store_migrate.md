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
