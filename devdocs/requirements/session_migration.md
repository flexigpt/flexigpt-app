# Proposal 2: Create `basesession` and `workflowsession`, preserve V2 through a thin adapter, delete `sessionv3`

## Decision

Create two new runtime directories:

```text
internal/agentruntime-go/basesession
internal/agentruntime-go/workflowsession
```

Keep the existing directory:

```text
internal/agentruntime-go/session
```

The retained `session` package becomes the temporary V2 language and adapter package. It must stop being the independent source of normal-session business logic.

Delete:

```text
internal/agentruntime-go/sessionv3
```

There is no external consumer of the V3 package. Breaking V3 package paths and V3 Go APIs is acceptable.

## Intended architecture

```mermaid
flowchart TB
    V2[session package: V2 types and adapter] --> BS[basesession]
    V3Normal[New normal API] --> BS

    WS[workflowsession] --> BS
    WorkflowSetup[workflowruntime] --> WS

    BS --> Store[Canonical Store]
    WS --> Store

    Domains[Attachment, Model, Tool, Skill, MCP] --> Setup[Setup adapters]
    Setup --> BS
    Setup --> WS
```

Dependency direction:

```text
session -> basesession
workflowsession -> basesession
workflowruntime -> workflowsession
sessionstorev3 -> basesession and workflowsession
basesession must not import workflowsession
basesession must not import session
```

The workflow package can extend a base session. The base package must not know that workflow exists.

## BaseSession ownership

`basesession` becomes the canonical home for normal-session behavior and types.

It owns:

- Session identity, title, metadata, revision, command records, and tombstones.
- Session defaults and invocation defaults.
- Artifact selections, artifact pins, model defaults, Tool selections, Skill selections, MCP selections, and attachment handles.
- Message and action activity types needed by normal chat.
- Normal conversation turn identity.
- One active turn per Session.
- Model operations.
- Model stream state.
- Provider usage.
- Provider protocol output and debugger details.
- Tool calls, Tool attempts, Tool results, waits, App instances, App views, and App context.
- Normal continuation input.
- Manual Tool execution.
- Tool retry, skip, and completion.
- Normal Tool automation.
- Pause, resume, cancel.
- Edit-and-resend.
- Attachment admission.
- Checkpoint and recovery ports.
- Detailed runtime events.
- V2-compatible stream and usage events.
- Canonical normal-session projections.

The base runtime should use a durable `Turn` model. It should not use Workflow `Execution` as a substitute for a normal V2 Run.

The base runtime should support V3-quality semantics:

- Canonical attachment handles.
- Canonical JSON values.
- Durable command receipts.
- Source-pinned model dispatch facts.
- Rich Tool output.
- Provider usage and debug output.
- App semantic bindings.
- Modern configuration defaults and invocation overrides.

## WorkflowSession ownership

`workflowsession` owns advanced V3 workflow and execution behavior.

It owns:

- Workflow Session extension state.
- Workflow executions.
- Program frames.
- WorkItems.
- workflow-specific attempts.
- Workflow waits, timers, channels, subscriptions, and ports.
- Workflow trigger registrations and trigger occurrences.
- Nested Workflow calls.
- Structured Workflow control.
- Resource claims, leases, rate windows, and Workflow budgets.
- Reconciliation.
- Saga compensation.
- Workflow-specific recovery.
- Workflow projections.
- Workflow Runtime events.

It may reuse base Session facts and base activity types. It must not move normal conversation state back into Workflow execution types.

## Canonical document shape

Use one persisted document model.

A suitable aggregate shape is:

```go
type SessionDocument struct {
    Base      basesession.Session      `json:"base"`
    Workflow  workflowsession.State    `json:"workflow,omitempty"`
}
```

Equivalent naming is acceptable, but these constraints are required:

- Base state is stored once.
- Workflow state is optional extension state.
- V2 compatibility reads and writes only the base portion.
- Workflow runtime extends the same Session document.
- No second Store, no V2 document collection, and no duplicated transcript.
- `basesession` must not import `workflowsession`.
- `workflowsession` may import `basesession`.

## What moves from `session`

The existing `session` package has two roles:

- V2 wire contract.
- Old V2 normal runtime implementation.

Split those roles.

Keep in `internal/agentruntime-go/session`:

- V2 public command types.
- V2 public response types.
- V2 `Session`, `Run`, and projection types while V2 remains public.
- V2 Wails-facing API language.
- Thin conversion adapters to `basesession`.

Move or rewrite into `basesession`:

- Runtime state ownership.
- Session lifecycle.
- Run or turn lifecycle.
- Sequential model and Tool driver.
- Dispatch.
- Stream handling.
- Wait handling.
- Pause/resume/cancel.
- Events.
- Recovery.
- App behavior.
- Normal configuration semantics.
- Model operation preparation ports.

Relevant existing files:

```text
internal/agentruntime-go/session/runtime.go
internal/agentruntime-go/session/commands.go
internal/agentruntime-go/session/dispatch.go
internal/agentruntime-go/session/chat_driver.go
internal/agentruntime-go/session/driver.go
internal/agentruntime-go/session/preparation.go
internal/agentruntime-go/session/panic.go
internal/agentruntime-go/session/app.go
internal/agentruntime-go/session/ports.go
```

Do not merely rename those files. The resulting base model must use V3-quality durable facts and a real turn type.

## What moves from `sessionv3` into `basesession`

Move or rewrite normal-session concepts from `sessionv3` into `basesession`:

```text
normal_session.go
normal_app.go
normal_configuration.go
normal_model_defaults.go
normal normal-conversation portions of program.go
normal portions of projection.go
attachment_identity.go
base session defaults and attachment types from types.go
base validation from validation.go
base clone helpers from value.go
```

Also move needed V3-quality normal model fields:

- Attachment handles.
- Message activities.
- LLM output.
- Tool output.
- App semantic binding.
- canonical values.
- detailed model usage.
- protocol output.
- debugger output.
- command receipts.
- normal wait state.

## What moves from `sessionv3` into `workflowsession`

Move workflow and execution-specific concepts into `workflowsession`:

```text
workflow*.go
compensation.go
coordination.go
ports.go
ports_runtime.go
resource_namespace.go
retry.go
retry_program.go
runtime_children.go
runtime_child_cancel.go
runtime_durability.go
runtime_fork_join.go
runtime_lifecycle.go
runtime_reconciliation.go
runtime_resources.go
runtime_triggers.go
subscription_runtime.go
budget.go
budget_scope.go
due_time.go
effect_state.go
error.go
error_classification.go
human_wait.go
```

Move Workflow-specific types from `sessionv3/types.go` into `workflowsession`:

- `Execution`
- `ProgramFrame`
- `ProgramSnapshot`
- `ProgramState`
- `WorkItem`
- `Attempt`
- Workflow waits and Workflow completion handles
- Workflow resources
- Workflow signals and channels
- Workflow triggers
- Workflow ports
- Workflow budgets
- Workflow effects, compensation, reconciliation, and retry records
- Workflow-specific Runtime commands and projections

## Retry policy change

The runtime should not make safety policy decisions about whether a Tool may retry.

Admission and MCP policy remain responsible for safety-relevant checks:

- Artifact and Tool admission.
- MCP Tool policy.
- MCP approval.
- MCP digest validation.
- MCP source validation.
- Tool binding validity.
- Runtime target availability.

The runtime should retain only lifecycle integrity checks.

### Remove runtime retry safety gates

Current restrictive code includes:

```text
internal/agentruntime-go/sessionv3/normal_session.go:manualToolRetryAllowed
internal/agentruntime-go/sessionv3/retry.go:prepareRetryLocked
internal/agentruntime-go/sessionv3/effect_state.go:effectReplaySafe
internal/agentruntime-go/sessionv3/effect_state.go:retryEffectSafe
internal/agentruntime-go/sessionv3/runtime.go:recoverLocked
```

Required new policy:

- A manual retry may be accepted for a non-active Tool call that has a non-success result, failed state, blocked state, or uncertain state.
- Effect state must not block manual retry.
- Replay-safe checks must not block configured automatic retry.
- Recovery uncertainty must remain visible, but must not permanently prevent a user retry.
- Preserve prior attempt and effect facts for audit and projection.
- Do not retry an actively binding, dispatched, or resolving Tool item.
- Do not allow mutation of a Tool result already consumed by a later model operation unless the caller explicitly creates a new turn or edit-and-resend boundary.
- Keep MCP approval and MCP policy validation in MCP runtime code.
- Keep binding validation in Tool and setup code.
- Keep command revision and command identity integrity checks.

This gives V2-like tolerance without making the runtime silently invent a valid state transition.

## Event and usage requirements

The base runtime must preserve detailed events.

The V2 UI and backend use stream callbacks and usage. Do not reduce them to V3-style coarse refresh events.

The base event model must include at least:

- Session created, renamed, configuration changed, deleted.
- Turn accepted, started, state changed, completed, failed, cancelled.
- Model operation queued, prepared, started, stream text appended, stream thinking appended, finished.
- Provider usage attached to the model operation.
- Tool proposed, evaluation started, execution requested, attempt started, result recorded, failed, retried.
- Wait requested, resolving, resolved, expired.
- Continuation updated and consumed.
- Automation state changed.
- App instance created, App view opened, App context staged.
- Recovery applied.

The V2 adapter in `session` should preserve existing event names and transport payload behavior.

## Existing setup ownership

Keep these package boundaries:

- `attachment` remains Attachment domain.
- `inference` remains provider execution domain.
- `skill` remains Skill runtime domain.
- `mcp` remains MCP connection, policy, and invocation domain.
- `workbinding` remains neutral service and activity binding contract.
- `contributionruntime` remains source-pinned contribution preparation.
- `toolruntime` remains Tool binding and output conversion.
- `workflowruntime` remains Workflow Artifact admission and setup composition.

Do not move domain code into `basesession` or `workflowsession`.

## Application composition result

After this change:

- `cmd/agentgo` initializes BaseSession Runtime for V2 behavior.
- Existing V2 Wails methods call a thin adapter in `internal/agentruntime-go/session`.
- The new normal API can call `basesession` directly.
- Workflow runtime uses `workflowsession`.
- No package remains named `sessionv3`.
- No code imports `internal/agentruntime-go/sessionv3`.
- No code imports `internal/agentruntimesetup/sessionv3runtime`.
- Replace the latter with appropriately named BaseSession and WorkflowSession setup packages.
- V3 package breaking changes are allowed.
- No frontend migration is required in this change.

## Explicit deletion target

After imports and references are moved:

```text
internal/agentruntime-go/sessionv3
internal/agentruntimesetup/sessionv3runtime
```

Delete these with explicit `rm -rf` commands in the implementation output. Do not use Git commands.
