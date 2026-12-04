# Session migration: split `basesession` and `workflowsession`

This proposal replaces the previous session-migration proposal. The current
application has no `sessionv2` or `sessionv3` runtime package.

## Remaining known behavior from proposal 1 implementation

- BaseSession deletion writes the full canonical Session tombstone. It removes
  both Base and Workflow payloads for that Session ID. This is acceptable
  because deletion is a user-visible Session deletion, not a partial runtime
  cleanup.
- WorkflowSession has no Session deletion command, deletion sink, or durable
  tombstone authority. It only forgets its process-local extension after the
  BaseSession deletion commit.
- V2 lists skip Workflow-only documents. V3 lists continue to use canonical index and FTS data.
- V2 search may use canonical FTS behavior. Exact legacy substring behavior is not preserved.
- BaseSession types are concrete types. The inspected `session` and
  `basesession` source contains no Go `type X = Y` aliases.
- V2 wire adapters remain only where their JSON shape differs from the
  BaseSession contract.

## Current decision

Create:

```text
internal/agentruntime-go/basesession
internal/agentruntime-go/workflowsession
```

No compatibility Session runtime package remains.

- BaseSession is the frontend-visible normal chat path.
- WorkflowSession is initialized for Workflow execution.
- The frontend does not call WorkflowSession normal-chat APIs.
- WorkflowSession has no normal Session lifecycle, conversation, App,
  attachment-admission, normal projection, or Session deletion authority.

```mermaid
flowchart TB
    Frontend[Wails frontend] --> BS[basesession]
    WS[workflowsession] --> BS

    WorkflowSetup[workflowruntime] --> WS
    BaseSetup[sessionruntime] --> BS
    WorkflowSetup --> WS

    BS --> Store[sessionstorev3]
    WS --> Store
```

## Dependency direction

```text
session -> basesession
workflowsession -> basesession
workflowruntime -> workflowsession
sessionstorev3 -> basesession and workflowsession
basesession must not import workflowsession
basesession must not import session
domain packages must not import session packages
```

## `basesession` ownership

`basesession` owns normal Session behavior and canonical normal types.

It owns:

- Session identity, title, metadata, revision, commands, event sequence, tombstone state.
- Session defaults and invocation defaults.
- Artifact selections, pins, model defaults, Tool selections, Skill selections, MCP selections.
- Attachment handles and attachment admission contracts.
- Conversation messages.
- Durable normal turns.
- One active normal turn per Session.
- Model operations with immutable history and current snapshots.
- Model stream state.
- Provider usage, protocol outputs, debugger details.
- Tool calls, attempts, results, waits, continuation, controls, limits, usage, outcomes.
- App instances, App views, App context.
- Detailed runtime events and subscriptions.
- Checkpoint, recovery, deletion, read, list, search, and export ports.
- Base projections.

BaseSession owns normal conversation and normal LLM round trips. A normal
user-visible request creates one BaseSession `Turn`; its `ModelOperation`
records the LLM request and response lifecycle. WorkflowSession must not
create a second normal conversation or normal-turn representation for that
same request.

The base runtime must preserve detailed V2-compatible events:

- Session lifecycle.
- Turn lifecycle.
- Model operation lifecycle.
- Text and thinking stream events.
- Tool lifecycle.
- Wait lifecycle.
- Continuation lifecycle.
- Automation changes.
- App lifecycle.
- Recovery.

The base runtime must preserve V2-compatible stream callbacks and usage.

## `workflowsession` ownership

`workflowsession` owns advanced Workflow and execution behavior.

It owns:

- Workflow executions.
- Program frames.
- WorkItems.
- Workflow attempts.
- Workflow waits, timers, channels, subscriptions, ports.
- Trigger registrations and occurrences.
- Nested Workflow calls and child executions.
- Structured control flow.
- Resource claims, leases, rate windows, budgets.
- Retry scheduling.
- Reconciliation.
- Saga compensation.
- Workflow recovery and projections.
- Workflow Runtime commands.

`Execution` is not a BaseSession `Turn`. An Execution can contain multiple
LLM WorkItems, nested ProgramFrames, timers, trigger occurrences, child
Executions, retries, leases, compensation, and concurrent work. These facts
cannot be represented by one normal chat turn without moving Workflow
scheduling into BaseSession.

Workflow-scoped LLM message, Tool-result, invocation-default,
invocation-budget, and App-context snapshots remain Workflow WorkItem replay
facts. They are not BaseSession conversation, normal ModelOperation, normal
Tool-call, or App lifecycle facts.

It may consume immutable BaseSession facts through the canonical document. It
must not own normal conversation state, normal invocation defaults, normal
App state, attachment admission, or normal Session deletion.

## Canonical document

Use one persisted aggregate.

Conceptual shape:

```go
type SessionDocument struct {
    Base     basesession.Session    `json:"base"`
    Workflow workflowsession.State  `json:"workflow,omitempty"`
}
```

Mandatory constraints:

- Base state is stored once.
- Workflow `State` stores only Workflow extension facts.
- Workflow Session runtime uses a transient BaseSession-backed view. It does
  not persist copied Base identity, title, timestamps, normal configuration,
  conversation, turns, normal command records, or Base event sequence.
- Workflow state is optional.
- V2 adapter reads and writes Base state only.
- Workflow runtime extends the same canonical document.
- No second Store.
- No V2 document collection.
- No V2 JSON blob.
- `basesession` remains independent of `workflowsession`.

## Movement plan

### From `internal/agentruntime-go/session`

Keep in `session`:

- V2 public commands.
- V2 public responses.
- V2 Session, Run, conversation, list, search, and export transport types.
- Thin V2 to Base adapters.

Move or rewrite into `basesession`:

- Runtime ownership.
- Session lifecycle.
- Turn lifecycle.
- Sequential model and Tool driver.
- Dispatch.
- Streams.
- Waits.
- Pause, resume, cancel.
- Events.
- Recovery.
- App behavior.
- Normal configuration and operation preparation.

Relevant current behavior is in:

```text
runtime.go
commands.go
dispatch.go
chat_driver.go
driver.go
preparation.go
panic.go
app.go
ports.go
```

Do not copy the old implementation verbatim. Convert it to canonical Base facts with durable turns and immutable model operation snapshots.

### From `internal/agentruntime-go/sessionv3`

Move normal behavior into `basesession`:

- Normal Session commands.
- Normal conversation interpreter.
- Agent-loop interpreter.
- Normal App behavior.
- Normal configuration and model defaults.
- Normal projections.
- Attachment identity behavior.
- Base validation and clone behavior.

Move Workflow and execution behavior into `workflowsession`:

- All `workflow*.go`.
- Compensation.
- Coordination.
- Ports.
- Resources.
- Retry.
- Triggers.
- Budgets.
- Effect state.
- Runtime lifecycle, children, durability, forks, joins, reconciliation.
- Workflow-specific commands and projections.

Move Workflow-specific types from `sessionv3/types.go` into `workflowsession`.

The old `sessionv3` package must disappear.

## Retry policy

The runtime must become tolerant of Tool retry.

Remove Base and Workflow safety gates based on:

- Effect replay safety.
- Retry effect safety.
- Uncertain effect state.
- Non-idempotent effect kind.
- Recovery uncertainty alone.

Required behavior:

- Allow manual retry for non-active Tool work that is failed, blocked, uncertain, or completed with a non-success Tool result.
- Do not reject retry only because the effect is uncertain or non-idempotent.
- Do not reject configured automatic retry only because work is not replay-safe.
- Preserve attempts and effect facts.
- Keep lifecycle integrity:
  - no retry while binding, dispatched, or resolving
  - no mutation after a result is consumed by a later model operation
  - no invalid command or revision transition
- Keep admission, Tool binding, MCP policy, MCP approval, MCP digest, MCP source, and runtime target checks in their existing domains.
- Do not move MCP safety policy into Base or Workflow Session code.

This gives V2-like tolerance while retaining domain-owned safety.

## Setup movement

Replace `sessionv3runtime` with appropriately named Base and Workflow setup packages.

For example:

```text
internal/agentruntimesetup/basesessionruntime
internal/agentruntimesetup/workflowsessionruntime
```

Exact setup package names may differ, but the split must preserve this boundary:

- Base setup prepares normal model dispatch plans and Tool choices.
- Workflow setup prepares Workflow programs and Workflow commands.
- No Session package imports Artifact Store packages directly through new code beyond the transitional compatibility already present.
- No domain package imports Session packages.

## Application composition

After the split:

- Initialize BaseSession Runtime for V2 behavior.
- Keep existing V2 Wails methods stable.
- Keep V3 backend initialized and exercised.
- Replace V3 wrapper dependencies on `sessionv3` with `basesession` and `workflowsession`.
- Update setup imports to the new setup packages.
- Delete `sessionv3` and `sessionv3runtime` only after no code imports them.

## Explicit non-goals

This task does not:

- Migrate the frontend to V3.
- Delete V2.
- Reintroduce `legacy-v2`.
- Preserve old V3 package compatibility.
- Preserve old V3 Go APIs.
- Add tests.
- Add documentation.
- Add rollout code.
- Reintroduce direct Tool capability selection.

## WorkflowSession reconciliation

- BaseSession command fingerprinting is the shared canonical implementation.
- Workflow command records, revisions, timestamps, and event sequences are
  explicitly Workflow-scoped extension facts. They have different command
  receipts and event payloads from BaseSession normal command records.

## Implementation progress

- [x] Authored package moves from `sessionv3` to `workflowsession`.
- [x] Authored setup package moves to `workflowsessionruntime`.
- [x] Removed the remaining V2-owned normal runtime implementation files from `session`.
- [x] Kept V2 public transport contracts and routed V2 runtime composition through `basesession`.
- [x] Replaced V2 compatibility checkpoint and recovery wiring with canonical `BasePersistence`.
- [x] Persisted Base facts once and Workflow facts as optional `workflowsession.State`.
- [x] Authored deterministic retired-import replacement commands.
- [x] Authored Base-owned Model defaults and shared Tool retry eligibility.
- [x] Authored retry history, automatic retry, and recovery changes.
- [x] Preserved the existing V2 and V3 backend initialization calls.
- [x] Moved normal V2 runtime ownership to `basesession`.
- [x] Kept durable Base turns as the canonical normal execution model.
- [x] Moved canonical Store Base types into `basesession`.
- [x] Completed V2 adapter and shared-document Base plus Workflow state integration.
- [x] Replaced V2 duplicate shared App, Tool, preparation, resolution, model-default, MCP, Skill, and configuration component contracts with BaseSession compatibility aliases.
- [x] Changed V2 `runID` transport fields that identify a Base turn to `turnID`; retained V2-only envelope names where changing another JSON tag would change the wire contract.
- [x] Changed shared V2 runtime values from `json.RawMessage` to `jsonutil.CanonicalValue`; runtime-private authorization remains excluded from JSON.
- [x] Removed V2 setup port duplication. Normal setup now implements
      BaseSession preparation and execution contracts directly.
- [x] Removed the unused V2 driver and operation-preparation contract copies.
- [x] Removed V2 direct Tool capability selection. The V2 compatibility
      boundary accepts only `capability.artifact`; BaseSession receives only
      source-backed Artifact selections.
- [x] Converted BaseSession driver state, event data, and transient Tool
      authorization values from `json.RawMessage` to `jsonutil.CanonicalValue`.
- [x] Verified that the current V2 transport has no `json:"runID"` tag.
- [x] Removed WorkflowSession normal lifecycle, message submission,
      continuation editing, edit-and-resend, normal App, attachment-admission,
      normal projection, and Session-deletion APIs.
- [x] Moved Workflow invocation-default types and merge behavior to
      `basesession`; WorkflowSession now consumes BaseSession-owned invocation
      defaults only.
- [x] Removed the WorkflowSession legacy temperature mirror. Model request
      defaults now use `basesession.ModelDefaultsOverride` only.
- [x] Removed the duplicate checkpoint from Workflow command admission.
      BaseSession checkpoints Base facts; the bridge only synchronizes the
      already-committed Base snapshot into the Workflow runtime view.
- [x] Renamed Wails composition from Session V3 terminology to
      WorkflowSession terminology.
- [x] Kept Workflow WorkItems, ProgramFrames, triggers, resource claims,
      retries, reconciliation, compensation, and Workflow-scoped Agent loops.
      These are execution-domain facts, not duplicate normal Session behavior.
- [x] Kept Workflow message, Tool-result, invocation-default, invocation-budget,
      and immutable App-context input snapshots. These are WorkItem replay facts,
      not BaseSession conversation or App lifecycle ownership.
- [x] Removed the residual WorkflowSession normal conversation interpreter and
      its normal agent-loop entry path. BaseSession is now the only normal
      conversation and normal Turn owner.
- [x] Removed orphaned WorkflowSession user-message Skill-template and
      instruction-preview contracts. BaseSession owns these normal frontend
      operations.
- [x] Changed the Workflow runtime composite to embed a BaseSession snapshot
      and persist only explicitly scoped Workflow extension facts.
- [x] Renamed Workflow extension revision, update timestamp, event sequence,
      and command ledger fields so they cannot be confused with BaseSession
      aggregate facts.
- [x] Removed Workflow Session deletion sinks, Workflow tombstones, and
      tombstone recovery. BaseSession is the sole Session deletion authority.
- [x] Reused `basesession.CommandFingerprint` for Workflow command records.
