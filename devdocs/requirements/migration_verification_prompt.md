# Prompt 1: Verify Store consolidation and BaseSession/WorkflowSession refactor

This is a repository verification session. It is not an implementation session.

No tools are available. Inspect only the attached source files and requirement files. Do not claim that you ran commands, compiled code, executed tests, or changed files.

Do not output code changes, diffs, shell commands, implementation plans, or generic advice. Produce a rigorous verification report.

The following requirement documents are attached and are the current intended design:

- `devdocs/requirements/session_store_migrate.md`
- `devdocs/requirements/session_store_migrate_prompt.md`
- `devdocs/requirements/session_migration.md`
- `devdocs/requirements/session_migration_prompt.md`

The implementation-progress checklist in the requirements is not evidence. Verify each claimed completion against the actual supplied code.

Priority of evidence:

1. Actual supplied source code.
2. Current requirement documents listed above.
3. Explicit constraints in this prompt.
4. Earlier architecture discussion only where it does not conflict with the current requirement documents.

If a required source file is unavailable, state exactly what cannot be verified, why, and the smallest additional file set needed. Do not infer compliance from a missing file.

## Objective

Verify whether both completed changes are actually complete, correct, and structurally sound:

1. Store consolidation:
   - `legacy-v2` persistence was removed.
   - V2 compatibility remains inside `internal/sessionstorev3`.
   - V2 reads, checkpoints, deletion, recovery, list, search, and export use canonical Store data.
   - There is one persisted Session aggregate and one Store.
   - No old document migration or legacy document read path remains.

2. BaseSession and WorkflowSession split:
   - Normal session behavior and canonical base types moved into `internal/agentruntime-go/basesession`.
   - Advanced workflow and execution behavior moved into `internal/agentruntime-go/workflowsession`.
   - V2 remains as a thin adapter and transport language in `internal/agentruntime-go/session`.
   - `sessionv3` and `sessionv3runtime` were removed completely. Not attached means removed can be assumed.
   - V2 and V3 backend paths coexist safely against one canonical Store.
   - Existing V2 stream callbacks, usage, events, and UI behavior remain available.
   - Workflow behavior remains available and isolated from normal Session behavior.

This is an audit. Be strict. A requirement is not complete merely because a similarly named file or type exists.

## Required output format

Use plain Markdown with these exact top-level sections:

```text
# Executive verdict
# Compliance matrix
# Critical blockers
# Major defects and architectural violations
# Behavioral compatibility findings
# Store and persistence findings
# Package and dependency findings
# Event, stream, usage, and projection findings
# Retry and safety-boundary findings
# Validation and translation findings
# Data-loss, concurrency, and recovery findings
# Verified strengths
# Missing evidence
# Final verdict
```

Use these statuses exactly:

```text
Pass
Partial
Fail
Not verifiable
```

For every finding, include:

- Requirement.
- Status.
- Observed evidence.
- Exact file path and symbol or nearby code identifier.
- Why the evidence passes or fails.
- Consequence.
- Smallest corrective direction.

Do not use vague statements such as “looks correct,” “probably okay,” “appears fine,” or “should work.”

## Current architecture requirements to verify

### A. One Store and one persisted aggregate

Verify all of these:

- `internal/sessionstorev3.Store` has no `legacy-v2` mapstore collection.
- `legacyV2Directory` is removed.
- `v2Documents` is removed.
- No `v2Document`, `v2DocumentKind`, `stableV2Filename`, `decodeV2DocumentJSON`, `validateV2Document`, or equivalent legacy persistence model remains.
- No code creates, reads, scans, restores, or writes `<store-base>/legacy-v2`.
- If startup cleanup intentionally removes `<store-base>/legacy-v2`, verify that it is explicit and has correct error handling.
- No V2 document migration, import, export, backup, or fallback decoder exists.
- The only supported persistence round trip is newly written canonical data:
  - active V2 runtime checkpoint
  - canonical Store write
  - canonical Store read or restore
  - V2 projection or V2 runtime restore
- Base and Workflow facts are preserved together during any canonical document write.
- A V2 Base write cannot erase an existing Workflow payload.
- A Workflow write cannot erase an existing Base payload.
- Full user-visible deletion is allowed to remove both Base and Workflow payloads and write one complete tombstone.
- V2 list behavior may skip Workflow-only documents.
- V3 list and search may use canonical index and FTS behavior.
- V2 search does not need to preserve legacy substring or decimal-token semantics.

Inspect at least:

```text
internal/sessionstorev3/store.go
internal/sessionstorev3/store_helpers.go
internal/sessionstorev3/types.go
internal/sessionstorev3/store_fts.go
internal/sessionstorev3/attachment_store.go
internal/sessionstorev3/v2_compat_read.go
internal/sessionstorev3/v2_compat_write.go
internal/sessionstorev3/v2_compat_projection.go
```

If names differ, find their actual replacements.

### B. V2 facade placement and persisted-schema neutrality

Verify all of these:

- No new external compatibility package exists, such as:
  - `sessionv2compat`
  - `v2compat`
  - `legacycompat`
  - equivalent package names
- V2 compatibility code lives inside `internal/sessionstorev3`.
- `sessionstorev3/v2_compat_read.go`, or its actual replacement, is the main V2 Store read redirector.
- `Store.V2Compatibility()` remains available if existing wrappers require it.
- V2 may appear in Go adapter names, file names, method names, and V2 transport conversion code.
- Persisted canonical JSON must not contain V2-specific concepts such as:
  - `v2`
  - `legacyV2`
  - `v2Document`
  - `v2Session`
  - `v2Run`
  - `compatibility`
  - `legacySessionBlob`
  - a raw V2 JSON blob
- The canonical model uses natural base-session concepts instead, such as Session, BaseSession, Conversation, Turn, ModelOperation, ToolCall, ToolAttempt, ToolResult, Wait, Continuation, and AppInstance.
- There is no second persisted transcript, Run list, search index, or V2-only state model.
- V2 read projections reconstruct only from canonical base facts and canonical attachment snapshots.

Treat a persisted V2-shaped blob or a hidden V2 state copy as a failure, even if it happens to be inside a canonical V3 file.

### C. BaseSession ownership

Verify that `internal/agentruntime-go/basesession` owns normal Session behavior and canonical normal types.

At minimum, determine where these are truly defined and owned:

- Session identity, title, metadata, revision, event sequence, command records, tombstone facts.
- Session defaults and invocation defaults.
- Artifact selections and pins.
- Model defaults.
- Tool, Skill, and MCP selections.
- Attachment handles and admission contracts.
- Normal messages and normal conversation facts.
- Durable normal turns.
- One-active-turn behavior.
- Model operations.
- Streamed text and thinking.
- Provider usage.
- Protocol outputs and debugger details.
- Tool calls, attempts, results, waits, continuation, controls, limits, usage, and outcomes.
- App instances, App views, App context, and App resource behavior.
- Detailed runtime events and subscriptions.
- Checkpoint, recovery, deletion, read, list, search, and export ports.
- Base projections.

Inspect whether `basesession` merely aliases V2 `session` types.

If `basesession` imports `session`, or canonical base type ownership still resides in `session`, classify this as at least `Partial` and explain whether it violates the required dependency direction:

```text
session -> basesession
basesession must not import session
```

Do not accept a type alias as a complete ownership move when it creates a reverse dependency or leaves the old V2 package as the real owner of canonical base behavior.

### D. WorkflowSession ownership

Verify that `internal/agentruntime-go/workflowsession` owns advanced workflow and execution behavior.

Check ownership of:

- Workflow executions.
- ProgramFrames.
- WorkItems.
- Workflow attempts.
- Workflow waits and timers.
- Ports, channels, signals, and subscriptions.
- Trigger registrations and occurrences.
- Nested Workflow calls and child executions.
- Structured control flow.
- Resource claims, leases, rate windows, and Workflow budgets.
- Retry scheduling.
- Reconciliation.
- Saga compensation.
- Workflow recovery.
- Workflow projections.
- Workflow commands.

Verify that WorkflowSession may use BaseSession facts but does not own normal conversation state.

### E. Required package and import boundaries

Verify all of these:

```text
session -> basesession
workflowsession -> basesession
workflowruntime -> workflowsession
sessionstorev3 -> basesession and workflowsession
basesession must not import workflowsession
basesession must not import session
domain packages must not import session packages
```

Check for:

- Direct or transitive import cycles.
- Old package imports.
- Old type aliases that preserve forbidden ownership.
- `sessionv3` imports.
- `sessionv3runtime` imports.
- New domain-to-session imports.
- Workflow code embedded in BaseSession.
- Normal Session code embedded in WorkflowSession.
- Store code containing normal runtime business logic rather than persistence and projections.
- V2 package retaining independent runtime state machines instead of adapting BaseSession.

Explicitly search conceptually for residual imports or path references to:

```text
internal/agentruntime-go/sessionv3
internal/agentruntimesetup/sessionv3runtime
```

If either deleted package still exists, or any import remains, report it as a blocker unless the actual code proves the path is intentionally a non-runtime compatibility stub. State that proof precisely.

### F. V2 adapter and V2 behavior

Verify that `internal/agentruntime-go/session` is now a thin V2 transport adapter.

Verify preservation of V2 public behavior:

- V2 Wails method names.
- V2 Session and Run transport types.
- V2 Session and Run snapshots.
- V2 conversation projection.
- V2 list, search, and export methods.
- V2 stream text events.
- V2 stream thinking events.
- V2 model usage.
- V2 Tool events.
- V2 wait events.
- V2 App events.
- V2 user-message Skill template behavior.
- V2 instruction Skill preview behavior.
- V2 attachment behavior.
- V2 App Tool behavior.

Verify that V2 direct capability selection is intentionally removed:

- Do not require V3 or BaseSession support for direct capability selection.
- Verify that a non-empty legacy direct capability selection is rejected clearly if it can still reach the adapter.
- Verify that this does not accidentally remove App-initiated Tool execution.
- Distinguish `DirectCapabilitySelection` from `ExecuteAppTool`.

Verify that normal Session behavior remains serial:

- One active normal turn per Session.
- No overlapping normal model turn.
- A turn may still contain multiple sequential model and Tool operations.
- Workflow parallelism must not become normal-chat parallelism.

### G. V2 and V3 backend coexistence

The current requirement is that V2 and V3 backend paths coexist in code and are both initialized, while the frontend remains V2-visible.

Verify:

- V2 backend remains initialized.
- V3 backend remains initialized and exercised.
- Both use the same canonical Store safely.
- No duplicate Store is created.
- No independent legacy V2 Store exists.
- V2 Base writes preserve Workflow data.
- Workflow writes preserve Base data.
- Restore ordering does not duplicate, erase, or conflict with a Session owned by the other backend.
- Event publication from one backend does not incorrectly masquerade as the other backend’s event protocol.
- V2 frontend wrappers do not accidentally call V3 APIs.
- V3 wrappers do not accidentally mutate V2 adapter-only state.

Report any unresolved dual-runtime ownership conflict as a critical blocker.

### H. Retry policy and safety boundaries

Verify the intended retry change.

The Session runtime must no longer reject retry only because of:

- `effectReplaySafe`
- `retryEffectSafe`
- uncertain effect state
- non-idempotent effect kind
- recovery uncertainty alone

Verify both manual retry and configured automatic retry.

Required tolerated retry behavior:

- Failed Tool work.
- Blocked Tool work.
- Uncertain Tool work.
- Completed Tool work with a non-success Tool result.

Required lifecycle protections that must remain:

- No retry while binding.
- No retry while dispatched.
- No retry while resolving.
- No mutation after a Tool result is consumed by a later model operation.
- No invalid command identity or revision transition.
- No mutation of a terminal execution when lifecycle semantics prohibit it.

Verify that runtime retry relaxation did not remove domain-owned safety:

- Tool admission remains in Tool setup or Tool runtime.
- MCP policy remains in MCP domain.
- MCP approval remains in MCP domain.
- MCP digest validation remains in MCP domain.
- MCP source validation remains in MCP domain.
- Artifact and target pin validation remain at their owning setup or domain boundary.
- BaseSession and WorkflowSession do not invent MCP safety policy.

Inspect equivalent replacements for the prior restrictive symbols:

```text
manualToolRetryAllowed
effectReplaySafe
retryEffectSafe
prepareRetryLocked
recoverLocked
```

### I. Detailed events, stream callbacks, usage, and projections

Verify that the refactor preserved detailed normal runtime events.

Do not accept a coarse `workChanged` or refresh-only event as sufficient replacement for V2 events.

Verify support for:

- Session lifecycle events.
- Turn lifecycle events.
- Model operation queued, prepared, started, stream text, stream thinking, and finished events.
- Provider usage.
- Tool proposed, evaluated, requested, attempted, settled, retried, and failed events.
- Wait requested, resolving, resolved, and expired events.
- Continuation events.
- Automation events.
- App instance, view, and context events.
- Recovery events.

Inspect:

```text
cmd/agentgo/wrapper_session_runtime.go
cmd/agentgo/wrapper_sessionv3_runtime.go
basesession runtime event code
workflowsession runtime event code
```

Verify that:

- V2 Wails event names remain stable where the V2 frontend depends on them.
- V2 stream output remains observable during generation.
- Provider usage survives canonical persistence and restore.
- Model protocol output and debugger details are not lost during projection.
- Projection reads do not silently erase Tool output, App data, or attachment facts.

### J. Attachment, App, Skill, Tool, MCP, inference, and domain boundaries

Verify that the rich domain boundaries remain opaque to Session code.

The following domain packages must not become coupled to Session internals:

```text
attachment
inference
skill
mcp
workbinding
contributionruntime
toolruntime
modelruntime
workflowruntime
```

Verify:

- Attachment snapshot storage remains canonical and Store-owned.
- V2 projection obtains attachment references from canonical attachment snapshots only when needed.
- Session packages do not absorb file, URL, MIME, provider, MCP transport, OAuth, secret, or Artifact Store business logic.
- Inference receives prepared provider requests, not Session resolution concerns.
- MCP continues to own approval, policy, discovery, digest, connection, and invocation.
- Skill continues to own Skill Runtime sessions and rendering.
- Tool Runtime continues to own Tool binding and execution adaptation.
- Workflow admission remains setup-owned, not embedded in runtime Session packages.
- No new domain package imports `basesession`, `workflowsession`, or `session`.

### K. Minimal validation and JSON translation

Inspect all validation added or materially changed by these refactors.

Report validation as a defect if it adds unnecessary migration or compatibility constraints such as:

- byte-by-byte validation
- arbitrary per-field byte limits
- artificial timestamp ordering checks
- artificial revision ordering checks
- recursive compatibility validators
- duplicate V2-specific validators
- requirement that old legacy documents satisfy new schema
- a separate validation framework outside existing `jsonutil` and natural model validation

Expected approach:

- Existing Store size limits remain valid.
- Existing Store identity checks remain valid.
- `jsonutil` canonicalization, cloning, and typed decode helpers are used.
- Natural model validation may remain where already necessary.
- Translation validation is minimal and structural.
- New code should not overvalidate facts produced by its own typed write path.

For each excessive validation, identify the exact function, why it is unnecessary, and the likely compatibility or maintenance cost.

### L. Bug hunt

Search for code-level defects, including:

- data loss during Base or Workflow checkpoint writes
- stale pointers or shallow-copy aliasing
- incorrect JSON cloning
- attachment-handle loss
- command-record loss
- tombstone command loss
- race conditions around Store locks
- deadlock risk from facade methods calling locked Store methods
- duplicate runtime restoration
- Session revision corruption
- event sequence gaps
- stream checkpoint data loss
- model usage loss
- Tool result loss
- App route or App binding loss
- invalid projection after restart
- V2 Run-to-turn mapping instability
- V2 list count errors
- Workflow-only document visibility errors
- FTS or derived-index corruption after Base-only writes
- Store index failures that incorrectly cause a canonical write to be retried
- package cycles
- stale imports
- unused or impossible runtime initialization paths
- old V2 runtime implementation surviving in parallel with BaseSession
- old V3 runtime implementation surviving after package movement

Do not speculate without evidence. Mark genuine risks as inference and explain the exact source basis.

## Final verdict rules

Return separate verdicts for:

```text
Store consolidation
BaseSession ownership
WorkflowSession ownership
V2 adapter thinness
V2/V3 coexistence safety
Retry policy change
Event and usage preservation
Domain boundary preservation
Overall refactor readiness
```

Use this final scale:

```text
Ready
Ready with non-blocking defects
Not ready
Not verifiable
```

A result cannot be `Ready` if any of these are true:

- legacy V2 document persistence remains
- a second Store remains
- V2-specific state is persisted as a canonical blob
- `basesession` imports `session` or `workflowsession`
- `workflowsession` owns normal Session behavior
- old `sessionv3` or `sessionv3runtime` imports remain
- V2 and V3 can overwrite or erase each other’s canonical data
- detailed V2 stream and usage behavior is lost
- runtime retry remains blocked solely by replay-safety or uncertain-effect gates
- domain safety policy moved into Session code
- new overvalidation prevents the required self-written round trip
