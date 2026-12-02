## Corrected proposal

The existing `internal/agentruntime-go/attachment` package should become the one attachment runtime for both Session V2 and Session V3.

It already owns the correct business area:

- `Attachment`, `FileRef`, `ImageRef`, `URLRef`, `GenericRef`;
- `AttachmentReference` and its source/provenance forms;
- attachment modes;
- MIME detection;
- local-file reads;
- image reads;
- URL normalization and fetching;
- local snapshot-change detection;
- provider-neutral `ContentBlock`.

The target shape is:

```text
attachment package
  owns attachment semantics and snapshot operations

canonical Session Store
  owns mapstore persistence of attachment snapshot records

V2 and V3 Session documents
  store attachment handles only

V2 and V3 model preparation
  ask attachment runtime to materialize handles into ContentBlocks
```

The current `internal/sessionstorev3` is the appropriate canonical Session Store implementation. After the old `internal/sessionstore` implementation is retired, the canonical package can be renamed to `sessionstore` if that is desired. The important point is that there is one live Session Store and one attachment collection under it.

---

# a) Current V3 behavior

Current V3 stores attachment payloads inline in the Session document.

Observed flow:

```text
sessionv3.AttachmentSource
  -> SessionV3Admitter
  -> BuildContentBlocks
  -> sessionv3.Attachment{Text, Base64Data, URL}
  -> MessageActivity.Attachments
  -> Session JSON document
```

Evidence:

- `sessionv3.Attachment` has inline `Text`, `Base64Data`, `URL`, and `SourceURL` fields in `internal/agentruntime-go/sessionv3/types.go`.
- `sessionV3AttachmentSnapshot` fills those fields in `internal/agentruntimesetup/attachmentruntime/sessionv3_admission.go`.
- `sessionstorev3.Store.writeDocument` serializes the complete Session document in `internal/sessionstorev3/store_helpers.go`.
- `sessionstorev3.New` opens document, index, and FTS stores. It has no attachment snapshot collection in `internal/sessionstorev3/store.go`.

So V3 currently has no separate attachment file storage.

The proposed design changes that to:

```text
Session document
  -> attachment.AttachmentHandle

attachment mapstore collection
  -> attachment.AttachmentSnapshot
  -> original source reference
  -> all captured mode representations
```

---

# Canonical attachment model

The existing `attachment.AttachmentReference` should remain the canonical source and provenance descriptor.

It already contains most V2 facts that need preservation:

```go
type AttachmentReference struct {
    Kind           AttachmentReferenceKind
    Label          string
    Mode           string
    AvailableModes []string

    File      *LocalAttachmentReference
    Image     *LocalAttachmentReference
    URL       *URLAttachmentReference
    Generic   *GenericAttachmentReference
}
```

This should not be translated into a second V3-specific source model.

Instead, add snapshot types to `internal/agentruntime-go/attachment`.

```go
type AttachmentSnapshotID string
type AttachmentID string

type AttachmentHandle struct {
    AttachmentID AttachmentID         `json:"attachmentID"`
    SnapshotID   AttachmentSnapshotID `json:"snapshotID"`

    // Message-specific selection.
    Label string                     `json:"label,omitempty"`
    Mode  AttachmentContentBlockMode `json:"mode"`

    // Small summary values. No payload data.
    Kind   AttachmentKind `json:"kind,omitempty"`
    Digest string         `json:"digest,omitempty"`
}

type AttachmentSnapshot struct {
    ID        AttachmentSnapshotID `json:"id"`
    CreatedAt time.Time            `json:"createdAt"`

    // Existing V2 source/provenance object.
    Reference AttachmentReference `json:"reference"`

    // Captured results for one or more V2 modes.
    Representations []AttachmentRepresentation `json:"representations"`
}

type AttachmentRepresentation struct {
    Mode   AttachmentContentBlockMode `json:"mode"`
    Block  ContentBlock               `json:"block"`
    Digest string                     `json:"digest,omitempty"`

    State   AttachmentRepresentationState `json:"state"`
    Failure string                       `json:"failure,omitempty"`
}

type AttachmentRepresentationState string

const (
    AttachmentRepresentationCaptured   AttachmentRepresentationState = "captured"
    AttachmentRepresentationUnavailable AttachmentRepresentationState = "unavailable"
)
```

Important properties:

- `AttachmentReference` retains original refs and available modes.
- `AttachmentSnapshot` retains captured content blocks.
- `AttachmentHandle` is the only attachment value stored in a Session message.
- `ContentBlock` remains the exact provider-neutral representation.
- Historical snapshots are immutable.
- A mode change can select another representation from the same snapshot.
- A source refresh creates a new snapshot, not a mutation of an old snapshot.

---

## Directory attachment correction

A directory is never an Attachment, AttachmentReference, AttachmentSnapshot,
or AttachmentHandle.

Directory selection belongs to a UI, TUI, or other consumer. That consumer can
scan candidates, show selected and unselected files, and submit only selected
file references to the attachment runtime.

The existing directory scan result types are picker transport only. They are
not inference input, Session state, snapshot state, or provider content.

The later directory-reference and directory-snapshot material in this document
is superseded by this section. It remains temporarily as historical design
context until the picker transport moves from the attachment package into its
own consumer-facing package.

# Mapstore attachment collection

The canonical Session Store should own one attachment collection under its base directory.

```text
<session-store-base>/
  documents/
  index/
  fts/
  attachments/
```

Use a separate `mapstore.MapDirectoryStore` for `attachments`.

The attachment runtime remains independent from `mapstore`. It receives a small storage interface. `sessionstorev3` implements that interface with mapstore.

```go
type SnapshotStore interface {
    StoreSnapshot(
        ctx context.Context,
        owner AttachmentStorageOwner,
        snapshot AttachmentSnapshot,
    ) (AttachmentHandle, error)

    LoadSnapshot(
        ctx context.Context,
        handle AttachmentHandle,
    ) (AttachmentSnapshot, error)

    HasSnapshot(
        ctx context.Context,
        handle AttachmentHandle,
    ) (bool, error)
}
```

`AttachmentStorageOwner` is a storage placement hint. The attachment package treats it as opaque metadata.

```go
type AttachmentStorageOwner struct {
    Namespace string    `json:"namespace"`
    ParentID  string    `json:"parentID"`
    ItemID    string    `json:"itemID"`
    CreatedAt time.Time `json:"createdAt"`
}
```

For Session attachments:

```text
Namespace = "session"
ParentID  = SessionID
ItemID    = MessageID
CreatedAt = Message.CreatedAt
```

The attachment domain does not interpret Session IDs. It only passes the storage owner to the persistence port.

## Partition layout

The attachment `PartitionProvider` should produce this logical layout:

```text
attachments/
  <YYYY-MM>/
    <session-id>/
      <message-id>/
        <attachment-id>--<snapshot-id>.attachment.json
```

Example:

```text
attachments/
  2026-03/
    0195af33-7c01-7abc-8e10-123456789abc/
      0195af34-3aa1-7abc-8e10-123456789abc/
        0195af35-4be2-7abc-8e10-123456789abc--0195af35-4be3-7abc-8e10-123456789abc.attachment.json
```

The month should come from the message creation time, not from snapshot capture time.

That matters for V2 import:

- an old message from January remains in the January partition;
- a migration performed in March does not place all old attachment snapshots in March;
- all attachments for one message remain physically identifiable together.

## File-key design

The mapstore file key must encode:

- snapshot ID;
- attachment ID;
- Session ID;
- message ID;
- message creation time or a UUIDv7-derived month.

A custom `AttachmentPartitionProvider` can decode those fields from the file key and return:

```text
<month>/<session-id>/<message-id>
```

The implementation should follow the existing `mapstore.PartitionProvider` contract. The supplied code shows `dirpartition.MonthPartitionProvider` deriving a partition from a `FileKey`; the attachment provider follows the same pattern with additional Session and message identity segments.

The filename can contain the attachment and snapshot IDs. The directory contains the Session and message IDs. That gives both human inspection value and deterministic mapstore routing.

---

# Why the message ID must be allocated before attachment capture

Current V3 `SubmitMessage` admits attachment sources before it creates the final Activity ID.

The proposed storage layout requires the message ID before attachment snapshot persistence.

The command path therefore needs a prepared message identity:

```text
Generate message/activity ID
  -> construct AttachmentStorageOwner
  -> capture attachment snapshots
  -> build MessageInput with AttachmentHandles
  -> persist Session mutation
```

V2 already does something similar in `StartRun`:

- it allocates `plannedMessageID` before preparation in `session/commands.go`.

V3 should adopt the same pattern for:

- `SubmitMessage`;
- `EditAndResend`;
- continuation input that contains attachments.

For continuation input, `ContinuationInput` needs a durable future message identity, for example:

```go
type ContinuationInput struct {
    MessageID string `json:"messageID,omitempty"`
    // existing fields...
}
```

The identity is allocated when continuation input is staged. When `ContinueExecution` creates the actual message Activity, it uses that identity.

This gives attachment snapshots a stable message folder before content capture.

---

# Attachment runtime operations

The attachment package should expose four main operations.

## 1. Inspect source

This is the current mode-detection behavior, generalized into an explicit operation.

```go
func (r *Runtime) Inspect(
    ctx context.Context,
    reference AttachmentReference,
) (AttachmentInspection, error)
```

It returns:

- normalized source reference;
- label;
- available modes;
- default mode;
- MIME facts;
- directory candidates;
- directory overflow facts;
- source status.

It should reuse existing functions:

- `BuildAttachmentForFile`;
- `BuildAttachmentForURLWithContext`;
- `WalkDirectoryWithFiles`;
- `PopulateRef`.

This replaces V3-only reduced `AttachmentSourceMode` handling.

## 2. Capture snapshot

```go
func (r *Runtime) Capture(
    ctx context.Context,
    owner AttachmentStorageOwner,
    reference AttachmentReference,
    options CaptureOptions,
) (AttachmentHandle, error)
```

This:

- retains the original `AttachmentReference`;
- captures one or more mode representations;
- stores the snapshot through `SnapshotStore`;
- returns a lightweight `AttachmentHandle`.

For V2 behavior, the default should capture all available V2 modes.

## 3. Materialize captured content

```go
func (r *Runtime) Materialize(
    ctx context.Context,
    handle AttachmentHandle,
    options MaterializeOptions,
) (*ContentBlock, error)
```

Normal provider preparation uses this operation.

It:

- loads the snapshot;
- selects the representation matching `handle.Mode`;
- returns a cloned `ContentBlock`;
- performs no filesystem read;
- performs no URL fetch.

This is the normal replay path for V2 and V3.

## 4. Override or refresh

```go
func (r *Runtime) Override(
    ctx context.Context,
    owner AttachmentStorageOwner,
    handle AttachmentHandle,
    request AttachmentOverrideRequest,
) (AttachmentHandle, error)
```

The request can express:

```go
type AttachmentOverrideRequest struct {
    Mode   AttachmentContentBlockMode
    Policy AttachmentUsePolicy
}

type AttachmentUsePolicy string

const (
    AttachmentUseCapturedRepresentation AttachmentUsePolicy = "captured"
    AttachmentRefreshOriginalSource      AttachmentUsePolicy = "refreshOriginal"
    AttachmentRequireOriginalSource      AttachmentUsePolicy = "requireOriginal"
)
```

Semantics:

| Request                                           | Result                                                  |
| ------------------------------------------------- | ------------------------------------------------------- |
| Same mode, captured                               | Reuse existing handle                                   |
| Another captured mode                             | New handle, same snapshot ID, different mode            |
| New mode, source refresh requested                | Read/fetch original source and create new snapshot      |
| Source required but unavailable                   | Return source-unavailable error                         |
| Source changed but captured representation exists | Use captured representation unless refresh is requested |

This is the correct place for V2 `OverrideOriginal` and `ForceFetch` behavior.

---

# Capturing V2 modes

A snapshot contains all representations that V2 offered for that source.

| Source             | V2 modes                              | Captured snapshot representations                      |
| ------------------ | ------------------------------------- | ------------------------------------------------------ |
| Local text file    | `text`                                | text `ContentBlock`                                    |
| Local image        | `image`                               | image `ContentBlock`                                   |
| PDF                | `text`, `file`                        | extracted text block and raw file block                |
| Unsupported binary | `not-readable`                        | display-only text block                                |
| URL image          | `image`, `imageurl`, `textlink`       | fetched image, direct image URL, text link             |
| URL PDF            | `text`, `file`, `fileurl`, `textlink` | fetched text, fetched file, direct file URL, text link |
| URL page           | `page`, `textlink`                    | fetched page content and text link                     |
| URL text           | `text`, `textlink`                    | fetched text and text link                             |
| URL file           | `file`, `textlink`                    | fetched file and text link                             |
| Generic reference  | text-link or special mode             | display representation                                 |

This is important for PDF and URL modes.

A PDF captured initially as text can later be sent as a file from the same snapshot. It does not need the original filesystem file to remain available.

---

# Direct image and file URL modes

Current V3 has a specific gap.

V2 supports:

- `AttachmentContentBlockModeImageURL`
- `AttachmentContentBlockModeFileURL`

Current V3 `AttachmentSourceMode` does not expose those choices.

The attachment domain already supports them:

- `URLRef.buildImageURLContentBlock`
- `URLRef.buildFileURLContentBlock`

The new source input should use `AttachmentContentBlockMode` directly, rather than a reduced V3-only enum.

That restores:

```text
imageurl
fileurl
textlink
```

without changing provider behavior.

A direct URL representation is a `ContentBlock` with URL fields and no base64 payload. Its snapshot record remains small.

---

# Source-change behavior

V2 currently checks local source changes when it materializes an attachment.

The new behavior can preserve that capability while improving normal replay.

## Normal model replay

```text
AttachmentHandle
  -> captured ContentBlock
  -> provider input
```

This is stable even if the original source changed or disappeared.

## Source status query

The attachment runtime can expose:

```go
func (r *Runtime) InspectOriginalSource(
    ctx context.Context,
    handle AttachmentHandle,
) (AttachmentSourceState, error)
```

Possible values:

```text
original
changed
missing
unreadable
```

The UI can show that a source changed after attachment.

## Explicit V2-style guarded materialization

A caller that requires exact V2 behavior can request source validation before use:

```text
source unchanged
  -> use captured representation

source changed or missing
  -> return V2-style display-only placeholder
```

The normal V3 behavior should use the captured representation. That is the useful V3 improvement.

---

# Directory snapshots

Current V2 directory behavior already exists in `attachment/dir_walk.go`.

The new snapshot record should preserve:

- root directory reference;
- selected child references;
- child handles;
- scanned file count;
- total size;
- `HasMore`;
- `OverflowDirs`;
- child relative paths.

Conceptually:

```go
type DirectoryAttachmentSnapshot struct {
    Root             AttachmentReference
    Children         []AttachmentHandle
    ScannedFileCount int
    TotalSize        int64
    HasMore          bool
    OverflowDirs     []DirectoryOverflowInfo
}
```

The Session message stores one handle for the directory group.

Provider materialization expands that group into ordered child content blocks.

This retains V2 directory identity. Current V3 flattens directory files and adds one text truncation notice, which loses the directory object and overflow details.

---

# Generic references

Current V2 has `GenericRef`:

```go
type GenericRef struct {
    Handle     string
    OrigHandle string
}
```

The snapshot runtime should retain it exactly.

For provider content, current V2 behavior is already display-oriented:

```text
[Attachment: <label> — <handle>]
```

A generic snapshot representation can use that same text behavior.

This supports current V2 generic attachment behavior without making Session know what a PR, commit, or document index is.

---

# Session document types

The V3 Session message should no longer embed inline attachment content.

Current V3 shape:

```go
type MessageActivity struct {
    Attachments []Attachment
}
```

Target shape:

```go
type MessageActivity struct {
    Attachments []attachment.AttachmentHandle
}
```

The same change applies to all durable V3 attachment locations:

- `MessageActivity.Attachments`;
- `WorkflowLLMMessage.Attachments`;
- `MessageDispatchPlan.Attachments`;
- `AttachmentDispatchPlan`;
- continuation input attachments;
- edit-and-resend input attachments.

The attachment domain remains the only place that knows how to convert a source reference or snapshot record into `ContentBlock`.

---

# Provider input path

Current V3 provider input uses:

```text
sessionv3.Attachment
  -> attachmentruntime.ProviderContentItem
  -> inference item
```

Target path:

```text
attachment.AttachmentHandle
  -> attachment.Runtime.Materialize
  -> attachment.ContentBlock
  -> inference item
```

The existing `attachment.ContentBlock` type already contains:

- text;
- base64 image/file data;
- MIME type;
- file name;
- file path;
- URL.

This lets provider adaptation preserve V2 text formatting:

```text
<<<FILE path="...">>>
...
<<<END FILE>>>
```

The materializer can expose:

- full local path for V2 behavior;
- directory-relative display path;
- label-only path policy for native V3 behavior.

That policy belongs at the provider-content adapter boundary, not in Session storage.

---

# Changes to `attachmentruntime`

The setup package can shrink to composition glue.

Current attachment business logic that belongs in `agentruntime-go/attachment`:

| Current location                             | Target             |
| -------------------------------------------- | ------------------ |
| `ReferenceMaterializer.prepareReference`     | attachment runtime |
| `ReferenceMaterializer.materializeReference` | attachment runtime |
| `attachmentReferenceFromAttachment`          | attachment runtime |
| V2 reference/source conversion               | attachment runtime |
| V3 source admission capture                  | attachment runtime |
| URL normalization behavior                   | attachment runtime |
| mode validation                              | attachment runtime |
| source refresh/override behavior             | attachment runtime |

The setup layer then wires:

```text
attachment.Runtime
  + sessionstore attachment SnapshotStore
  + existing llmtools filesystem/image/URL capabilities
  + provider content adapter
```

`workflow_binding.go` can remain a setup binding because it implements a Workflow `workbinding.Binding`. Its URL-normalization behavior should call the attachment-domain URL capability.

`provider_content.go` remains setup-side only if it becomes a generic `ContentBlock -> inference content item` adapter. It should not depend on `sessionv3.Attachment`.

---

# Unified V2 and V3 Session Store proposal

Use the current `sessionstorev3` implementation as the canonical Store, extended with the attachment mapstore collection.

The current `internal/sessionstore` becomes the source reader for V2 import only.

The canonical Store contains:

```text
Session documents
Session indexes
Session FTS data
Attachment snapshot records
```

Both V2-originated and V3-originated Session messages use the same attachment snapshot collection.

## V2 import into canonical Store

For every V2 transcript message with attachments:

```text
V2 TranscriptMessage
  -> existing attachment.AttachmentReference
  -> attachment runtime Capture
  -> attachment snapshot record in canonical Store
  -> AttachmentHandle(s)
  -> canonical Session message/activity
```

Attachment storage ownership uses:

```text
SessionID       = V2 Session ID
MessageID       = V2 TranscriptMessage.ID
MessageCreatedAt = V2 TranscriptMessage.CreatedAt
```

This gives imported V2 attachments the same folder layout as native V3 attachments.

## Existing V3 inline attachment conversion

For each existing V3 message attachment:

```text
Current V3 inline Attachment
  -> create AttachmentSnapshot
  -> create AttachmentHandle
  -> rewrite V3 message to handle
```

Existing V3 attachments may not contain original local source references. Their snapshot record therefore contains:

- captured inline representation;
- label;
- MIME;
- URL/source URL where available;
- selected mode only;
- no source-refresh capability unless source facts exist.

That is correct because current V3 did not retain those source facts.

## Canonical Session conversion

The V2-to-canonical Session conversion has two related parts:

| Concern                     | Conversion                                                              |
| --------------------------- | ----------------------------------------------------------------------- |
| Messages and attachments    | V2 transcript message -> canonical message/activity + AttachmentHandles |
| V2 Runs and execution state | V2 Run -> canonical V3 execution/turn representation                    |

The attachment conversion is independent of the V2 Run-to-V3 execution mapping. It uses only:

- Session ID;
- message ID;
- message timestamp;
- V2 attachment references.

That separation is useful: attachment migration can be complete even while the broader V2 execution projection is being finalized.

## Deprecated old Store surface

After canonical import:

- old V2 Store documents are no longer live runtime data;
- attachment snapshots exist only under the canonical Store attachment collection;
- V2-originated Sessions use the same attachment runtime as V3;
- old V2 Store reads can be replaced by projections from canonical Session documents if they remain temporarily exposed.

This gives the new attachment behavior immediately to V2-originated Sessions and removes the need for two attachment persistence paths.

---

# Session Runtime integration

The V2 and V3 Session Runtimes should receive an attachment service, not a Store.

The existing V3 dependency:

```go
type AttachmentAdmission interface {
    AdmitAttachments(
        ctx context.Context,
        request AttachmentAdmissionRequest,
    ) ([]Attachment, error)
}
```

becomes conceptually:

```go
type AttachmentAdmission interface {
    AdmitAttachments(
        ctx context.Context,
        request AttachmentAdmissionRequest,
    ) ([]attachment.AttachmentHandle, error)
}
```

The V2 equivalent follows the same pattern.

At model preparation time, setup receives the same attachment runtime and calls:

```go
Materialize(ctx, handle, MaterializeOptions{
    Mode: handle.Mode,
})
```

The Session Runtime itself:

- persists handles;
- copies handles on continuation;
- copies or replaces handles during edit/resend;
- never opens attachment files;
- never fetches URLs;
- never reads original source paths;
- never imports mapstore.

---

# Resulting V2 behavior

| V2 behavior                     | Shared attachment runtime behavior                           |
| ------------------------------- | ------------------------------------------------------------ |
| File ref with original metadata | Stored in snapshot `Reference`                               |
| Image ref with dimensions/MIME  | Stored in snapshot `Reference`                               |
| URL normalization               | Stored in snapshot `Reference`                               |
| Text/file/image/page/link modes | Captured representations                                     |
| `imageurl` and `fileurl`        | Captured direct URL representations                          |
| PDF text/file switch            | Both representations available                               |
| Generic handle                  | Stored in generic reference snapshot                         |
| Original source changed         | Source status available; captured snapshot remains usable    |
| V2 guarded source behavior      | Available through explicit source-validation materialization |
| Explicit override original      | New snapshot from original source                            |
| Edit and resend                 | New handle or new snapshot; old message remains immutable    |
| Historical replay               | Snapshot materialization, no source dependency               |
| V3 large inline content issue   | Payload moves into attachment mapstore files                 |

---

# Required invariant

One attachment snapshot belongs to one message attachment instance.

That gives the requested physical and semantic ownership:

```text
month
  -> session
    -> message
      -> attachment instance
        -> immutable snapshot record
        -> all supported representations
```

Reusing the same attachment in another message creates another attachment instance under that message folder. The source descriptor can be identical, but each message has an independently identifiable snapshot record.

This keeps:

- message-level traceability;
- edit behavior;
- Session deletion reasoning;
- per-message inspection;
- V2 attachment semantics;
- V3 immutable replay behavior.
