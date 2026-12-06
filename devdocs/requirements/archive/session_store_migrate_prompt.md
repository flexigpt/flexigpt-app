This is an execution session. It is not an analysis session.

Implement the requested code change completely from the attached repository code and instructions.

No tools are available. Do not claim that files were modified locally. Return the complete implementation as output text only.

The attached code instructions, language instructions, and Markdown instructions are mandatory. Follow them exactly. If they conflict with this prompt, follow the attached instructions.

Do not stop at analysis, questions, alternatives, a plan, or a partial patch. Produce the complete code change.

Task:

Remove the legacy V2 persisted document model from `sessionstorev3`.

Keep the existing V2 runtime and V2 Wails API working temporarily, but make V2 Store reads, checkpoints, deletion, and recovery operate only through one canonical Store document model.

There must be no new package such as `sessionv2compat`, `v2compat`, `legacycompat`, or similar.

All temporary V2 transport projection code must remain inside:

```text
internal/sessionstorev3
```

The main public facade file must be:

```text
internal/sessionstorev3/v2_compat_read.go
```

It must remain the public redirector for the existing V2-facing Store API, including:

```go
func (s *Store) V2Compatibility() *V2Compatibility
```

The facade may use Store-local helper files such as:

```text
internal/sessionstorev3/v2_compat_write.go
internal/sessionstorev3/v2_compat_projection.go
```

Do not create a compatibility package outside `sessionstorev3`.

Canonical schema requirements:

- Do not add persisted JSON fields or persisted types named `V2`, `LegacyV2`, `Compatibility`, `V2Document`, `V2Run`, `V2Session`, `LegacySessionBlob`, or equivalent.
- Do not persist a V2 Session or V2 Run as a JSON blob.
- Do not retain a second V2 transcript, V2 Run list, V2 search index, or V2 document collection.
- Add only natural base-session concepts needed for normal chat and later `basesession` extraction.
- Good natural names include `BaseSession`, `Conversation`, `Turn`, `TurnState`, `ModelOperation`, `ToolCall`, `ToolAttempt`, `ToolResult`, `Wait`, `Continuation`, and `AppInstance`.
- The new canonical data must be useful as the source model for a later BaseSession package.
- Do not fake V2 Runs as V3 Workflow Executions, ProgramFrames, or Workflow WorkItems.
- There are no old legacy documents that must be translated or read.

Compatibility scope:

The only required round trip is:

```text
new active V2 runtime checkpoint
-> canonical Store write
-> canonical Store read or restore
-> new active V2 runtime projection
```

Do not implement:

```text
old legacy-v2 document import
old legacy-v2 document export
old document fallback decode
old document migration
old document backup
```

Store changes:

- Remove `legacyV2Directory`.
- Remove `Store.v2Documents`.
- Remove V2 mapstore initialization and close logic.
- Remove `v2Document`, `v2DocumentKind`, V2 document filename helpers, V2 document decoders, and V2 document validators.
- Remove manual V2 document scan and V2 document search.
- Delete `<store-base>/legacy-v2` with explicit error handling when Store opens. This deletion is intentional. No migration is required.
- Preserve canonical document persistence, tombstones, attachment snapshots, index, FTS, and derived repair behavior.

V2 facade behavior:

Keep the existing V2-facing facade methods needed by callers, but route them through canonical data only:

```text
HandleCheckpoint
HandleSessionDeleted
Restore
ReadSession
ReadConversation
ReadRun
ListSessionRuns
ListSessions
SearchSessions
ExportSession
```

The V2 read facade must project canonical natural base-session facts into existing V2 transport types.

Search behavior may change.

It is acceptable for V2 `ListSessions` and `SearchSessions` to use canonical Store list and FTS behavior, including canonical page tokens and ordering, then translate items to V2 response types.

Attachment behavior:

- Persist and use canonical attachment handles.
- When V2 read projections require attachment references, load the canonical attachment snapshot and reconstruct the V2-facing reference from `AttachmentSnapshot.Reference`.
- Do not persist duplicate attachment reference data only for V2.

Validation requirements:

Do not invent a new validation framework.

Do not add:

- byte-by-byte validation
- timestamp ordering checks
- revision ordering checks
- recursive field-by-field compatibility validation
- new V2-specific validators
- duplicate checks that are not required by existing Store invariants
- new collection-size limits without an existing Store reason

Use only:

- existing Store document limits
- existing Store identity checks
- existing `jsonutil` canonicalization, cloning, and typed JSON decode helpers
- existing natural model validation where already required
- minimal structural checks needed to prevent malformed canonical persistence

The translation should be JSON-safe and simple. Prefer `jsonutil` translation and cloning over hand-written deep validation.

Runtime ownership requirements:

- V2 remains the active runtime behavior engine in this task.
- Existing V2 stream callbacks, V2 runtime events, model usage, Tool state, waits, and App behavior must remain available.
- Do not initialize or restore a second live V3 runtime against the same canonical Store documents.
- Update `cmd/agentgo/app.go` so V3 runtime initialization does not create a competing writer during this task.
- The V3 wrapper may remain compiled and inert if needed for Wails binding generation.
- Keep V2 Wails API method names and V2 transport types stable.

Update the current wrappers and bootstrap code as needed:

```text
cmd/agentgo/app.go
cmd/agentgo/wrapper_session_store.go
cmd/agentgo/wrapper_session_runtime.go
cmd/agentgo/wrapper_session_runtime_bootstrap.go
cmd/agentgo/wrapper_sessionv3_bootstrap.go
cmd/agentgo/wrapper_sessionv3_runtime.go
```

Do not:

- create a new V2 compatibility package
- keep `legacy-v2`
- add a V2 persisted schema section
- add a V2 JSON blob inside the canonical document
- preserve old legacy documents
- add tests
- add documentation
- add rollout code
- change Tool retry policy
- reintroduce direct Tool capability selection
- use Git commands

Output requirements:

- Output implementation text only.
- Begin with exact shell commands required to create, move, or delete source files.
- Use `mkdir -p` for required directories.
- Use `mv` for file moves.
- Use `rm -rf` for files or directories that must be deleted.
- Never use `git mv`, `git rm`, or any Git command.
- If a mechanical search-and-replace is necessary, provide an exact reproducible command before the diffs. Use it only where safe and deterministic.
- For deleted files, provide explicit `rm -rf` commands. Do not represent deletion with a diff.
- For moved files, provide explicit `mkdir -p` and `mv` commands. Then provide diffs for changed destination files and import users.
- After commands, provide unified diffs only.
- Put each changed file in its own fenced `diff` block.
- Every diff hunk must contain at least two unchanged context lines before and after each change when file bounds permit.
- Do not provide prose analysis, alternatives, summaries, test plans, or questions.
