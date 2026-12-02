# Prompt 1: Execute the Store-consolidation preparation

This is an execution session. It is not an analysis session.

Implement the requested code change completely from the attached repository code and instructions.

No tools are available. Do not claim that files were modified locally. Return the complete implementation as output text only.

The attached code instructions, language instructions, and Markdown instructions are mandatory. Follow them exactly. If they conflict with this prompt, follow the attached instructions.

Scope:

Remove the legacy V2 persisted session model and make V2 compatibility use canonical Store-backed projections only.

The current code has a canonical `sessionstorev3.Store`, but it also has a separate persisted V2 model under `legacy-v2`. Remove that separate V2 model completely. No legacy V2 data migration, import, export, backup, or compatibility reader is required. Deletion of legacy V2 data is intentional.

Required architecture:

- Keep the existing V2 runtime and V2 Wails API working.
- Keep detailed V2 stream callbacks, usage, and V2 runtime events working.
- Use one canonical Store as the durable authority.
- Move V2 compatibility behavior out of `internal/sessionstorev3`.
- Add a dedicated compatibility package outside `sessionstorev3`. A suitable name is `internal/sessionv2compat`.
- The compatibility package may import V2 runtime types, V3 runtime types, and `sessionstorev3`.
- `sessionstorev3` must not import V2 runtime types or the compatibility package.
- V2 compatibility must be a translation and projection layer, not a second persistence model.
- Do not keep a V2 Session, V2 Run list, V2 transcript, V2 search index, or V2 document collection as another authoritative persisted model.
- A small canonical compatibility metadata section is allowed only for irreducible V2 identity, revision, command identity, or configuration-intent facts. Do not use it as a hidden V2 state copy.

Required Store changes:

- Remove `legacyV2Directory`.
- Remove `Store.v2Documents`.
- Remove V2 mapstore initialization and close logic.
- Remove `internal/sessionstorev3/v2_compat.go`, or replace it with no V2 persistence behavior.
- Remove all V2 document schema and V2 filename helpers from `sessionstorev3`.
- Remove the physical `<store-base>/legacy-v2` directory during Store initialization with explicit error handling. There is no migration requirement.
- Preserve canonical documents, canonical attachment snapshots, indexes, FTS, tombstones, and Store-owned projections.

Required compatibility package behavior:

- Add a checkpoint bridge that implements the V2 checkpoint and deletion ports used by `internal/agentruntime-go/session.Runtime`.
- Add a recovery bridge that restores V2 runtime Session and Run views from canonical Store state.
- Add a read facade that supports the current V2 wrapper read methods:
  - ReadSession
  - ReadConversation
  - ListSessions
  - SearchSessions
  - ReadRun
  - ListSessionRuns
  - ExportSession
- Read only canonical Store data.
- Search semantics may change. It is acceptable to use canonical V3 Store search and canonical V3 pagination behavior, then adapt result fields to V2 response types.
- Preserve V2 attachment reference compatibility by loading canonical attachment snapshots when a V2 read projection requires reference fields.
- Preserve enough canonical information for V2 recovery, V2 Run snapshots, stream state, model usage, Tool state, waits, App state, and exported V2 views.

Runtime ownership requirements:

- Do not initialize two live runtimes that restore and mutate the same canonical Store documents.
- During this change, V2 remains the active runtime behavior engine.
- The V3 wrapper may remain compiled, but it must not restore and mutate the same Session documents while V2 is active.
- Keep existing V2 Wails API method names and transport types stable.

Application composition requirements:

- Update `cmd/agentgo/app.go`.
- Update `cmd/agentgo/wrapper_session_store.go`.
- Update `cmd/agentgo/wrapper_session_runtime_bootstrap.go` only as needed to inject the new bridge.
- Keep `cmd/agentgo/wrapper_session_runtime.go` event behavior stable.
- Remove dead `sessions_v1` application path initialization if no source path still needs it.
- Do not use `sessionV3Store.V2Compatibility()` after this change.

Do not:

- Add tests.
- Add documentation.
- Add rollout code.
- Preserve legacy V2 files.
- Implement the later `basesession` or `workflowsession` package split.
- Change Tool retry policy in this task.
- Reintroduce direct Tool capability selection into V3.

Output requirements:

- Output implementation text only.
- Begin with exact shell commands required to create, move, or delete source files.
- Use `mkdir -p` for required new directories.
- Use `mv` for file moves.
- Use `rm -rf` for files or directories that must be removed.
- Never use `git mv`, `git rm`, or any Git command.
- If a mechanical search-and-replace is needed, provide an exact reproducible command before the diffs. Use search-and-replace commands only where they are safe and deterministic.
- For deleted files, provide explicit `rm -rf` commands. Do not represent file deletion with a diff.
- For moved files, provide explicit `mkdir -p` and `mv` commands. Then provide diffs for changed destination files and import users.
- After commands, provide unified diffs only.
- Put each changed file in its own fenced `diff` block.
- Every diff hunk must contain at least two unchanged context lines before and after each change when file bounds permit.
- Do not provide prose analysis, alternatives, summaries, test plans, or questions.
- Do not stop at a proposal. Produce the complete code change.
