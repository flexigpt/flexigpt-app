# Session architecture: BaseSession execution and WorkflowSession orchestration

## 1. Purpose and scope

BaseSession provides Session state and coherent model interactions. WorkflowSession adds durable graph orchestration over those interactions and over other domain operations.

The normal Wails application path and frontend migration to BaseSession are complete. WorkflowSession remains in development. Model and Agent nodes use BaseSession-owned Turns. Remaining work concerns verified integration defects and residual boundary duplication, not another model or Agent-loop implementation.

This document defines:

- The functional responsibilities of Session, Turn, ModelOperation, and Workflow Execution.
- The boundary between runtime state machines, setup, source planning, and domain execution.
- The interaction between graph nodes and BaseSession Turns.
- Persistence, command, concurrency, recovery, and lifecycle requirements.
- The current implementation and the remaining work.

WorkflowSession has no production consumer that requires preservation of its existing Go APIs or development persistence shapes. Its changes can be breaking.

Existing BaseSession normal-chat behavior and frontend integration must remain functional. Shared BaseSession changes must support applications that use BaseSession without WorkflowSession.

No new tests, separate documentation, or rollout code are required. Maintenance of this HLD is required. Formatting, compilation, and available static checks remain part of implementation.

## 2. Architectural goals

### 2.1. One implementation of a coherent model interaction

A model interaction can require several provider requests. A model can request Tools, wait for their results, and continue generation.

BaseSession owns that complete interaction as a Turn.

Normal chat and Workflow Model or Agent nodes use the same Turn implementation. They share:

- Model-operation lifecycle.
- Immutable operation inputs and preparation facts.
- Provider execution and streaming.
- Model-originated Tool calls.
- Tool attempts, results, waits, and approvals.
- Tool-result continuation and consumed-result protection.
- Skill and App interaction state.
- Turn controls, limits, outcomes, and recovery.

WorkflowSession adds graph relationships and scheduling. It does not maintain another model interaction engine.

### 2.2. Natural extension from BaseSession to WorkflowSession

The system has one canonical Session aggregate.

Workflow execution extends that Session with optional graph facts. It does not create a second normal Session, conversation runtime, configuration model, or model execution history.

A BaseSession application does not need Workflow packages, Workflow setup, or a Workflow runtime.

A Workflow application composes the same BaseSession runtime with the graph runtime and its domain bindings.

### 2.3. Functional reuse rather than type substitution

A cleanup is complete when callers use the shared behavior and the redundant implementation is removed.

Moving a type, introducing an alias, or adding an adapter is not sufficient when two implementations still perform the same work.

Shared behavior belongs in BaseSession or its owning domain. Workflow-only behavior stays in WorkflowSession.

Adapters remain where they translate different functional contracts, such as:

- Workflow expression templates into a concrete Base Turn input.
- Artifact-backed Model configuration into provider-ready configuration.
- Graph cancellation into a Base Turn cancellation command.
- Native domain output into a provider-neutral Tool result.

Adapters whose only purpose is to translate duplicate representations should disappear.

## 3. Fundamental execution model

### 3.1. Session

A Session identifies a durable interaction context and its history.

BaseSession owns:

- Session identity, title, configuration, metadata, and lifecycle.
- The normal conversation.
- Historical and active Turns.
- Base commands, revisions, event sequences, and deletion barriers.

A Session contains multiple Turns. Terminal Turns remain available for inspection and replay facts.

A Session can also contain optional Workflow extension state. That extension holds graph executions and graph-specific records.

### 3.2. Turn

A Turn is one coherent model interaction.

It begins with an admitted input and ends with a terminal outcome, subject to its configured interaction policy. Between those boundaries it can contain several model requests and Tool executions.

Example:

```text
Turn
  Input
    -> ModelOperation 1
    -> model requests Tool A and Tool B
    -> Tool attempts and selected results
    -> ModelOperation 2 receives those results
    -> terminal assistant response
```

A wait for approval, manual Tool execution, recovery review, or continuation does not create a different interaction owner. The same Turn retains the pending work and its relationships.

The normal-chat admission invariant is one active normal Turn per Session. Historical terminal Turns do not block later Turns.

Workflow-owned Turns use explicit ownership and conversation boundaries. They can run concurrently when graph scheduling permits that concurrency.

### 3.3. ModelOperation

A ModelOperation is one provider round trip within a Turn.

It records:

- The immutable effective configuration.
- Ordered history and current input.
- Preparation and resolved execution facts.
- Queued, preparing, running, and terminal lifecycle.
- Text and thinking streams.
- Protocol outputs and generated Tool proposals.
- Provider usage and debugger details.
- Failure, cancellation, and interruption facts.

A Turn can contain multiple ModelOperations. A Tool-result continuation creates another ModelOperation in the same Turn.

Immutable operation snapshots are intentional history. They are not a second mutable conversation or a second execution owner.

### 3.4. Model and Tool protocol coherence

BaseSession owns the relationship between a model Tool request and the results supplied to its continuation.

Required behavior includes:

- Associate each model-originated Tool call with its originating ModelOperation.
- Preserve provider call identity and prepared binding identity.
- Resolve all required local calls before continuation.
- Include the selected, unconsumed results in the next ModelOperation.
- Record which later ModelOperation consumed each result.
- Reject changes to results already consumed by a later operation.
- Keep provider-managed Tool observations distinct from locally executable calls.
- Preserve rich Tool output and provider protocol output.

Workflow scheduling cannot replace a required Tool result with unrelated graph data or start a continuation that bypasses these rules.

### 3.5. Workflow Execution

An Execution is one durable run of a Workflow graph.

It owns graph progress, not the internal protocol of a model interaction.

Existing Workflow persistence owns graph state, including graph-scheduled
direct Tool operations. Direct Tool support does not require an anonymous
Workflow host, a new Store document kind, or a synthetic Session.

An Execution can:

- Contain no model interactions.
- Start one or several Model or Agent nodes.
- Run independent branches.
- Wait for timers, events, channels, human responses, or child completion.
- Invoke Tools or nested Workflows.
- Apply retries, resource limits, reconciliation, and compensation.
- Remain active across process restart.

An Execution therefore contains or references Turns through its Model and Agent nodes. It does not replace the Turn.

### 3.6. ProgramFrames and WorkItems

A ProgramFrame is a durable interpreter scope within an Execution. It records structured control progress, child ownership, evaluation boundaries, and scope-local state.

A WorkItem is a graph scheduling unit. Its responsibilities include:

- Readiness and dependency relationships.
- Selected graph operation and captured graph input.
- Frame ownership.
- Scheduling, resources, and graph budgets.
- Graph attempt and retry relationships.
- Completion routing.

For a Model or Agent node, the WorkItem references a Base Turn. It does not independently execute provider requests or retain a second model transcript.

For a direct Tool node, the WorkItem owns graph scheduling around one prepared
direct Tool invocation. A direct Tool is not a provider Tool call, Base Turn
ToolCall, or model continuation. It does not require a model Turn.

Service and Activity callable targets are not supported. The source schema,
planning contracts, setup registry, runtime payloads, and dispatch adapters for
those target kinds have been removed. Timeline Activity records remain
non-executable graph audit and projection facts.

```mermaid
flowchart TB
    Document[Canonical Session document]
    Base[BaseSession state]
    Workflow[Optional Workflow state]

    Turn[Base Turn]
    Operation[Base ModelOperation]
    Tool[Base model-originated Tool calls]

    Execution[Workflow Execution]
    Frame[ProgramFrame]
    Node[Model or Agent graph node]
    Direct[Direct domain graph node]

    Document --> Base
    Document --> Workflow
    Base --> Turn
    Turn --> Operation
    Turn --> Tool

    Workflow --> Execution
    Execution --> Frame
    Frame --> Node
    Frame --> Direct
    Node -->|Turn reference| Turn
```

## 4. Functional ownership

### 4.1. BaseSession runtime

`internal/agentruntime-go/basesession` owns the reusable interaction state machines.

| Functional area         | BaseSession responsibility                                                                        |
| ----------------------- | ------------------------------------------------------------------------------------------------- |
| Session lifecycle       | Create, rename, configure, read, and delete Sessions                                              |
| Turn admission          | Admit normal and externally owned Turns with explicit scope                                       |
| Conversation boundaries | Select normal history or accept an explicit isolated interaction input                            |
| Model lifecycle         | Prepare, dispatch, stream, settle, and recover ModelOperations                                    |
| Model Tool protocol     | Register calls, select results, enforce continuation ordering, protect consumed results           |
| Tool lifecycle          | Evaluation, attempts, results, waits, manual controls, and retry eligibility for Turn-owned calls |
| Skills                  | Durable Turn-owned enabled and active state, with private execution in Skill Runtime              |
| Apps                    | App instances, views, approved context, and Turn-owned App Tool interaction                       |
| Controls                | Turn pause, resume, cancel, automation holds, and continuation                                    |
| Observability           | Detailed Base events, subscriptions, snapshots, usage, and debugger facts                         |
| Durability              | Base checkpoints, restoration, deletion commands, and tombstones                                  |

BaseSession interprets neither Workflow source nor graph topology.

It receives generic external-owner identities. It does not need to understand Execution IDs, WorkItem IDs, declaration paths, graph branches, or compensation policy.

### 4.2. BaseSession setup

`internal/agentruntimesetup/sessionruntime` prepares and executes Base interactions through domain APIs.

Its shared responsibilities include:

- Resolve Model, Agent, Workspace, Text, Tool, Skill, and MCP contributions.
- Apply Base-owned invocation configuration.
- Validate selected source identities and pins.
- Prepare effective instructions and provider Tool choices.
- Materialize admitted attachment handles.
- Build provider inputs from Base interaction snapshots.
- Prepare private Model execution resources.
- Call the inference runtime.
- Decode provider output and associate Tool proposals with prepared bindings.
- Adapt domain execution results to Base contracts.

These capabilities serve both normal and Workflow-owned Turns.

An explicitly prepared Workflow invocation can supply captured contribution facts. Base setup must consume those facts without rebuilding a different request from current Session defaults or current Agent and Workspace graphs.

Normal and Workflow invocation policies can differ where their behavior differs. Those differences must be explicit inputs to shared preparation, not separate provider execution implementations.

### 4.3. WorkflowSession runtime

`internal/agentruntime-go/workflowsession` owns durable graph orchestration.

Its responsibilities include:

- Executions and ProgramFrames.
- WorkItem dependencies and readiness.
- Structured control flow and interpreter state.
- Fork, join, completion, and child ownership.
- Workflow state updates and deterministic parent-state merges.
- Timers, channels, ports, event subscriptions, and signal delivery.
- Trigger registrations, occurrences, overlap policy, and queues.
- Resource claims, leases, rate windows, and graph concurrency.
- Execution, frame, and node budgets.
- Graph retry scheduling.
- Reconciliation and Saga compensation.
- Graph cancellation, bounded cleanup, and recovery.
- Workflow projections and Workflow commands.
- Durable references from Model and Agent nodes to Base Turns.

For a Model or Agent node, WorkflowSession decides when the node can start and what graph consequence follows its completion. BaseSession runs the coherent interaction.

WorkflowSession has no authority over normal Session creation, configuration mutation, attachment capture, normal conversation editing, App lifecycle, or Session deletion.

### 4.4. Workflow source planning and admission

Workflow source semantics and runtime graph execution are separate layers.

The Workflow Artifact domain resolves and validates:

- Source grammar and declaration validity.
- Static schemas and expression scope.
- Artifact composition and closure.
- Target relationships and interfaces.
- Declaration inventory and canonical paths.

`internal/agentruntimesetup/workflowruntime` then lowers those admitted facts into runtime values.

Workflow setup owns:

- Workflow command preparation.
- Stable caller command identity before source resolution.
- Artifact pin acquisition and verification.
- Runtime binding registration and capability checks.
- Runtime-neutral ProgramSnapshot construction.
- Typed Model and Agent invocation templates.
- Captured target, input, context, port, and contribution facts.
- Runtime composition.

Workflow setup does not execute graph control flow or duplicate Base provider execution.

### 4.5. Workflow-to-Base interaction boundary

The runtime has three narrow execution boundaries:

- Concrete Workflow node input into a Base-owned Turn request.
- Base Turn progress and terminal facts into graph-node progress.
- Direct Workflow Tool target and graph input into a prepared direct Tool
  invocation.

The Base Turn boundary does not translate between two complete model execution
representations.

Direct Tool preparation and execution use BaseSession-owned, session-agnostic
contracts. A direct Tool invocation has a direct origin, prepared Go or MCP
binding, explicit canonical arguments, and no provider Tool-call identity.

The composed direct Tool service adapts its invocation to the existing native
Go and MCP executors. This adapter is process-local. No durable Workflow or
BaseSession record stores a synthetic model ToolCall.

Workflow retains graph dispatch, WorkItem waits, effect projection, retry,
budget, compensation, and graph completion routing.

### 4.6. Direct Tool execution

Direct-capable Tool classes are:

- Artifact-backed Go Tools.
- MCP Tools.

Provider SDK Tools remain provider-managed inside a Base ModelOperation. Skill
Tools remain Base Turn-owned because they require a private Skill session. MCP
App Tools remain App-scoped because they require App instance and view
authorization.

Direct Tool origins are:

- `model`
- `user`
- `app`
- `automation`

`automation` identifies Workflow, trigger, and non-model Agent orchestration.
MCP policy and approval receive this source directly.

### 4.7. Domain execution

Native execution stays in its owning domain.

| Domain              | Responsibility                                                                                            |
| ------------------- | --------------------------------------------------------------------------------------------------------- |
| Inference           | Provider registration, capability resolution, transport, completion execution, stream callbacks           |
| Model setup         | Source-backed Model resolution, request defaults, credentials, immutable non-secret runtime configuration |
| Tool setup          | Tool binding, current executable verification, native invocation, provider-neutral output conversion      |
| MCP                 | Connection state, discovery, policy, approvals, source identity, digests, invocation, and App policy      |
| Skill               | Skill registration, rendering, private sessions, lifecycle Tools, and active-state observation            |
| Attachment          | Source inspection, immutable capture, handles, and materialization                                        |
| Direct Tool service | Direct Tool preparation, origin, evaluation, wait resolution, native dispatch, and result conversion      |

Runtime domains remain independent of Session and Workflow state machines. Setup adapters can implement Session or Workflow ports over those domains.

MCP policy must not move into either Session runtime.

URL normalization is Attachment-domain request-response behavior. Workflow
does not register or invoke it. Apply unified diff is an artifact-backed Go
Tool and uses the ordinary direct Tool, model ToolCall, or user direct Tool
path. Assistant Markdown has no authority to execute a Tool.

### 4.8. Direct Tool retention policy

Direct Tool execution has no persistence authority. It writes no Session,
conversation, Turn, ToolCall, execution ledger, Store document, or result
history.

- A user direct request returns its result and retains no durable execution
  record. Approval-pending data is process-private, expires, and is removed
  when claimed or closed.
- Workflow persists the WorkItem, attempts, waits, result, and effect facts
  required by its existing graph lifecycle. This is caller-owned Workflow
  state, not another direct Tool execution record.
- Other callers define their own retention policy explicitly.

No automatic conversation staging or dedicated direct-result storage API is
required. A caller can supply selected result data through an existing input
contract when it chooses to use that data.

## 5. Required Model and Agent node behavior

### 5.1. Node admission and Turn ownership

Each admitted Model or Agent node execution owns a Base Turn.

BaseSession needs a generic ownership contract with:

- Owner category.
- Stable owner identity.
- Interaction or conversation scope.
- Explicit input and history policy.
- Turn execution policy.

The contract must not import Workflow types.

Workflow state records the relationship between:

- Execution.
- Frame and WorkItem.
- Graph attempt.
- Base Turn ID.

Each graph `Attempt` owns the durable Base Turn ID for its graph attempt.
The current `BaseTurnWork` retains only active admission, control, accounting,
and settlement facts. It does not retain copied historical `BaseTurnReference`
values.

The relationship supports idempotent restart and command replay.

Workflow retains concrete Base admission facts only while a persisted node
start intent has not yet produced an admitted Base Turn. Those temporary facts
include the isolated transcript, defaults, and captured invocation.

After Base accepts the Turn, or Workflow reconciliation observes the admitted
Turn, Workflow removes those facts and retains only graph-owned references.
A graph retry retains only the prior Turn ID until the next admission facts
commit. It reads the first operation of that authoritative Base Turn to
construct the next pending Base admission. It does not retain a second
executable transcript, model configuration, or copied historical Base Turn
reference after admission. Retry-boundary Model and Agent children use the
same source-only transfer. Their next child snapshot strips captured LLM
invocation and port-input facts, retains only the prior Base Turn ID, and
creates a source-only `BaseTurnWork` for BaseSession reconstruction.

### 5.2. Input capture and history

Normal chat uses the normal Session conversation and its history policy.

Workflow nodes use an explicit ordered interaction boundary. Their input can be derived from graph state, expressions, channel snapshots, or prior graph outcomes.

At the node boundary:

1. Workflow evaluates graph expressions at the recorded logical time.
2. Workflow captures the concrete selected target and graph input.
3. Required message and invocation values become Base Turn input.
4. BaseSession retains the interaction facts needed for model execution and continuation.

Internal Workflow messages must not enter normal chat history merely because the Turn belongs to the same Session.

This isolation requires an explicit Base conversation or transcript scope. It does not require a second Workflow conversation engine.

Workflow can retain source expressions and graph input facts required for graph replay. Once a Base Turn owns concrete model input, Workflow must reference that input rather than maintain a second executable transcript.

### 5.3. Single-model and Agent policies

The current single-model and Agent paths have different completion behavior.

- A single-model node requests one model round trip and exposes that operation's result.
- An Agent node can execute model-originated Tools and continue until the coherent interaction completes or waits for intervention.

Both use Base Turn and ModelOperation machinery. Their different completion rules belong in explicit Base execution policy or a Base driver.

A single-model node that returns local Tool requests must preserve those requests and report the configured boundary accurately. It must not report a fully completed Tool interaction while required results remain unresolved.

The implementation must preserve intentional single-model behavior without retaining a second provider driver.

### 5.4. Model-originated Tools

A Tool requested by a model belongs to the Base Turn.

BaseSession owns:

- ToolCall identity and origin.
- Prepared binding and arguments.
- Evaluation and approval wait.
- Attempts and selected results.
- Retry and manual-result eligibility.
- Consumed-result protection.
- Continuation into the next ModelOperation.

Workflow can expose a model-originated Tool as a graph scheduling node when graph policy needs that visibility. Such a node references the Base Turn and ToolCall IDs.

There is only one dispatch authority for each call.

- Base automation can execute it under Base policy.
- Or Workflow can schedule it and request execution through Base commands.

These modes must be explicit. Both runtimes must not independently dispatch the same Tool call.

Ordinary Agent Tool calls need not become separate graph nodes when Base Turn automation already provides the required behavior.

### 5.5. Node output

Workflow observes an authoritative Base Turn result.

Graph-visible output can include a deliberate projection, such as final assistant text or structured output. That projection records the Base Turn and operation identity from which it was selected.

It is not another authoritative copy of:

- Model stream state.
- Provider usage.
- Debug details.
- Provider protocol outputs.
- Tool calls and results.
- Turn transcript.

Persisted graph output is valid where later expressions need a stable value. Its role is graph data, not model lifecycle ownership.

### 5.6. Direct domain nodes

A direct Workflow Go or MCP Tool can exist without a model interaction. The
Workflow WorkItem persists the prepared direct Tool invocation and owns graph
lifecycle state.

```text
Workflow admission
  -> prepared direct Tool target
  -> WorkItem direct Tool invocation
  -> direct Tool evaluation, wait, or execution
  -> WorkItem output and graph effect facts
```

A direct Tool has explicit canonical arguments and final structured output.
The generic direct Tool contract does not merge graph input ports into Tool
arguments and does not expose a Tool output stream.

No artificial Base Turn is required for deterministic graph work or a direct
Tool invocation. Shared direct Tool preparation, policy evaluation, native
execution, approval handling, and output conversion remain common across
Workflow, user direct requests, and Base model Tool adapters.

### 5.7. Handoffs

A Workflow handoff records graph-level routing and return policy:

- Which interaction scope is assigned to which Agent.
- Which node or child execution owns the handoff.
- Whether routing returns to the previous owner after completion.

BaseSession owns the resulting coherent Turns and their messages, Tools, waits, and App state.

The referenced Base Turn settles a handoff when its graph node reaches its
final terminal state. Rejected, cancelled, budget-blocked, and other
non-admitted Base Turn outcomes also settle the graph handoff. Workflow has no
separate complete-handoff command or child-frame handoff lifecycle.

The remaining handoff behavior must use the Base interaction boundary. A long-lived Workflow-owned Agent loop must not recreate the deleted normal conversation runtime.

## 6. Commands, scheduling, and lifecycle

### 6.1. Durable start sequence

Graph scheduling and Base Turn execution have different owners. Their handoff must be recoverable.

Required sequence:

1. Persist graph-node admission, stable identity, and intended Base Turn relationship.
2. Request the Base Turn through an idempotent Base command.
3. Persist Base Turn admission before its external work can start.
4. Record or recover the accepted relationship in graph state.
5. Observe Base progress and advance the graph when the required boundary is reached.

Recovery must handle interruption between any two steps.

A lost response or repeated scheduler pass must not create another Turn for the same graph attempt.

### 6.2. Completion delivery

Base events notify the Workflow runtime that a referenced Turn changed.

The Base snapshot remains authoritative. Workflow completion processing must be idempotent and recoverable from persisted references and snapshots.

A dropped event, full subscriber buffer, or process restart must not leave a node permanently waiting.

The graph may advance only after the relevant Base result is durable.

### 6.3. Revisions and event sequences

Base and Workflow have different mutation streams.

- Base revision and sequence describe Base-owned facts.
- Workflow revision and sequence describe graph-owned facts.
- Turn and Execution revisions describe their respective entities.

Their fields and optimistic-concurrency checks must identify the correct owner.

Taking the maximum of Base and Workflow revisions or sequences does not create a valid aggregate version. It can make unrelated mutations appear to satisfy another owner's concurrency check.

A command that depends on both Base configuration and graph state must carry or capture both relevant versions.

### 6.4. Pause, cancellation, and cleanup

Workflow pause controls graph admission and scheduling.

Base Turn pause controls the referenced coherent interaction. Whether an Execution pause also pauses already-running Turns must be an explicit command policy.

Execution cancellation must:

- Stop new graph work.
- Request cancellation of owned active Base Turns.
- Retain their references while late results settle.
- Apply child ownership and cancellation policy.
- Preserve observed effects and results.
- Run declared bounded cleanup where applicable.
- Reach terminal state only after required owned work and cleanup settle.

Normal Session deletion remains a BaseSession command. Workflow cleanup cannot delete the Session.

### 6.5. Retry ownership

Two retry levels exist.

- Base Tool retry repeats a Turn-owned Tool call before its selected result is consumed.
- Graph-node retry repeats a failed logical graph operation under Workflow retry policy.

A graph retry of a Model or Agent interaction normally creates a new Base Turn for the new graph attempt. Previous Turns and results remain historical facts.

Restoring or reattaching an existing graph attempt uses its existing Turn. It is not a retry.

Every graph attempt must retain the Turn relationship needed to distinguish these cases.

### 6.6. Retry tolerance and domain checks

Manual retry is permitted for non-active Tool work that is:

- Failed.
- Blocked.
- Uncertain.
- Completed with a non-success Tool result.

Uncertainty, non-idempotent effects, or recovery uncertainty alone must not reject retry.

Configured automatic retry is subject to its matcher, limits, deadlines, and lifecycle rules. It must not be rejected solely because work is not replay-safe.

Required integrity remains:

- No overlapping retry while work is binding, dispatched, or resolving.
- No overwrite of a result consumed by a later model operation.
- No invalid revision or command transition.
- Preserve attempts and effect evidence.
- Reapply domain binding, target, approval, policy, source, and digest checks.

Workflow effect facts remain useful for reconciliation and compensation even when they do not prohibit retry.

### 6.7. Budgets and usage

BaseSession owns actual model and Turn-owned Tool usage.

Workflow owns aggregate graph budgets across nodes, frames, and child executions.

Workflow accounting must reference Base operations and attempts with stable identities so that:

- Repeated completion delivery does not charge usage twice.
- Recovery reconstructs the same usage.
- Retries retain the cost of earlier attempts.
- Parallel nodes consume the intended shared budget.
- Cleanup follows its declared budget and deadline policy.

Graph accounting is a derived ledger over Base usage, not another provider usage record.

## 7. Persistence and runtime composition

### 7.1. Canonical document

One Store persists one canonical Session document.

Conceptual live shape:

```go
type SessionDocument struct {
    Base     basesession.Session   `json:"base"`
    Workflow *workflowsession.State `json:"workflow,omitempty"`
}
```

The Store also persists canonical deletion barriers and attachment snapshot records.

Attachment records are auxiliary immutable payload storage. They are not a second Session aggregate.

Constraints:

- Base facts are stored once.
- Workflow state is optional.
- BaseSession remains independent of WorkflowSession.
- Base-only applications use the same Base contracts.
- Workflow checkpoints preserve current Base state.
- Base checkpoints preserve current Workflow state.
- Neither runtime writes a stale full document over the other owner.
- Tombstones prevent late checkpoints from recreating a deleted Session.
- Index and FTS data are derived read models.

### 7.2. Runtime views

A Workflow runtime can consume immutable Base snapshots.

Embedding a BaseSession struct in a process-local Workflow view does not grant Base mutation authority and does not replace shared Turn execution.

Runtime views must preserve required input facts through cloning and dispatch. Required configuration must not disappear because a field is excluded from JSON and a clone uses JSON serialization.

Synchronization must reject stale snapshots or otherwise preserve newer observed Base facts. It must not reset graph progress.

### 7.3. Commit ordering

External work starts only after its owning durable intent commits.

This requirement applies to:

- Base model and Tool dispatch.
- Workflow direct domain dispatch.
- Workflow-to-Base Turn admission.
- Accepted wait resolutions.
- Retries and child scheduling.

Base dispatch uses the synchronous checkpoint commit result before external work starts. Launch order alone is not treated as commit order.

Derived index failure after document commit is different from document failure. A committed mutation must not be repeated because its index update failed.

### 7.4. Recovery

BaseSession restores Turns, ModelOperations, Tool calls, waits, controls, and interaction history.

WorkflowSession restores graph state and references. It then reconciles each active referenced Turn:

- Existing active Turn: reattach and observe.
- Existing terminal Turn: settle the graph node idempotently.
- Persisted start intent without admitted Turn: retry the same Base command.
- Missing or conflicting reference: record an explicit integrity failure.

Workflow recovery must not independently mark Base model work uncertain, reconstruct provider requests, or recreate Base approval waits.

Direct Workflow domain work retains its existing graph recovery, effect, reconciliation, and compensation behavior.

### 7.5. Application composition

The Wails application composes:

- BaseSession runtime and normal frontend methods.
- WorkflowSession runtime and Workflow command preparation.
- Shared domain services.
- One canonical `sessionstorev3.Store`.

Shutdown closes graph scheduling and owned interactions before dependent domain services and the Store.

The composition must not require an application-specific bridge to implement core coherent-turn behavior. Core interaction ownership belongs in the runtime contracts. Wails wrappers remain transport delegation.

## 8. Package and dependency boundaries

| Package or layer                                      | Intended role                                                                |
| ----------------------------------------------------- | ---------------------------------------------------------------------------- |
| `agentruntime-go/basesession`                         | Session aggregate and coherent interaction state machines                    |
| `agentruntime-go/workflowsession`                     | Durable graph state machines and Base Turn references                        |
| `agentruntimesetup/sessionruntime`                    | Shared Base preparation, Model execution, and domain composition             |
| `agentruntimesetup/workflowruntime`                   | Workflow admission, lowering, command preparation, and graph bindings        |
| `agentruntimesetup/contributionruntime`               | Shared source-backed contribution preparation                                |
| Model, Tool, Skill, MCP, Attachment domains and setup | Native behavior and domain-specific adaptation                               |
| `sessionstorev3`                                      | Canonical persistence, owner-preserving writes, recovery, index, FTS, export |
| `cmd/agentgo`                                         | Application composition and Wails transport                                  |

Dependency rules:

```text
workflowsession -> basesession
sessionruntime -> basesession and owning domain APIs
workflowruntime -> workflowsession, basesession, and setup/domain APIs
sessionstorev3 -> basesession and workflowsession
cmd/agentgo -> composed runtimes and setup

basesession must not import workflowsession
basesession must not import Workflow setup
runtime domains must not import Session runtimes
Session runtimes must not import Artifact Store implementation packages
```

The implemented dependency direction for direct Tool execution is:

```text
basesession -> Base-owned direct invocation contracts
workflowsession -> basesession direct invocation contracts
sessionruntime -> toolruntime and mcpruntime executors
workflowruntime -> Workflow admission and direct Tool preparation
cmd/agentgo -> composed Base runtime and direct request transport
```

Captured source-contribution contracts used by both Workflow setup and Base
Turn preparation are BaseSession-owned. Workflow setup produces those facts,
and BaseSession lowers them into its invocation configuration and captured
provider Tool choices.

Their final owner must:

- Avoid a Base-to-Workflow dependency.
- Keep domain-specific meaning in the domain.
- Permit Base-only composition.
- Avoid cycles introduced by Tool bindings, contribution plans, and provider plans.

## 9. Current implementation state

### 9.1. Completed migration baseline

- [x] Normal runtime ownership is in `basesession`.
- [x] The Wails normal Session path and frontend use BaseSession.
- [x] There is no `sessionv2` or `sessionv3` runtime package.
- [x] Workflow runtime and setup packages use WorkflowSession naming.
- [x] Normal Session, conversation, App, attachment-admission, and deletion APIs have been removed from WorkflowSession.
- [x] The residual normal conversation interpreter has been removed from WorkflowSession.
- [x] Base and optional Workflow state use one canonical Store document.
- [x] Invocation-default types and merge behavior are Base-owned.
- [x] Base command fingerprinting is shared.
- [x] Workflow extension bookkeeping has explicitly named Workflow fields.
- [x] Workflow deletion sink and tombstone authority have been removed.
- [x] Workflow frontend Skill-template and instruction-preview contracts have been removed.

These changes establish package and lifecycle ownership. Model and Agent execution reuse is implemented; remaining defects are tracked separately below.

### 9.2. Base coherent interaction

Implemented in:

- `internal/agentruntime-go/basesession/types.go`
- `internal/agentruntime-go/basesession/commands.go`
- `internal/agentruntime-go/basesession/chat_driver.go`
- `internal/agentruntime-go/basesession/dispatch.go`
- `internal/agentruntime-go/basesession/runtime.go`
- `internal/agentruntime-go/basesession/preparation.go`
- `internal/agentruntime-go/basesession/app.go`

Current behavior includes:

- Multiple historical Turns per Session.
- One active Turn admission check.
- Sequential Model and Tool progression.
- Immutable ModelOperation history and current snapshots.
- Required Tool-result continuation.
- Selected-result consumption tracking.
- Streaming, usage, protocol output, and debug details.
- Turn-owned waits, recovery, controls, Skills, and Apps.

Current external-interaction behavior also includes:

- Generic external Turn owner and isolated interaction scope contracts.
- Independent external Turn admission without normal-conversation mutation.
- Explicit ordered history and current input for external Turns.
- Agent and single-model Base drivers.
- Normal active-turn admission remains scoped to normal conversation Turns.

Current durability behavior:

- [x] Base external dispatch starts only after its checkpoint sink reports a
      committed semantic document.
- [x] Captured Workflow contribution facts are lowered through BaseSession and
      retained in the admitted external Turn boundary.

### 9.3. Workflow graph engine

Implemented across:

- `workflowsession/runtime*.go`
- `workflowsession/workflow*.go`
- `workflowsession/coordination.go`
- `workflowsession/ports*.go`
- `workflowsession/budget*.go`
- `workflowsession/retry*.go`
- `workflowsession/compensation.go`
- `workflowsession/subscription_runtime.go`

Graph mechanisms already exist for:

- Executions, frames, WorkItems, and attempts.
- Structured control flow.
- Durable fork and join boundaries.
- Triggers, schedules, event delivery, and queues.
- Channels, subscriptions, ports, and nested port forwarding.
- Resource claims, leases, rates, and budgets.
- Retry scheduling.
- Reconciliation, Saga compensation, and bounded cleanup.
- Post-checkpoint readiness selection.

This functionality stays. Its Model and Agent integration changes to Base Turn references.

### 9.4. Model and Agent integration

Workflow Model and Agent nodes now admit isolated BaseSession Turns. Workflow
WorkItems retain Base Turn references, graph-attempt identity, and graph-visible
provenance projections. BaseSession remains the sole owner of provider dispatch,
streams, model-originated Tools, Tool attempts, continuation, waits, and usage.

Workflow LLM invocation templates and captured invocations are now separate
durable types. The interpreter evaluates a template once at the graph logical
boundary. A captured invocation retains its logical capture time, literal
messages, instructions, defaults, target facts, and graph context. BaseTurnWork
retains the concrete Base interaction boundary only while Base admission is
pending. After admission, the WorkItem retains the Base Turn relationship and
graph provenance only. A graph retry reconstructs a new pending admission from
the prior Base Turn’s first operation.

Retry-boundary Model and Agent retries now use the same transfer rule. When
the initial child Base Turn is admitted, Workflow removes the captured
invocation and captured port-input payload from both the active child snapshot
and its retry template. The retry boundary retains only the Base Turn ID until
the next source-only `BaseTurnWork` commits its reconstructed admission.

The source-pinned `PreparedContributionPlan` is now BaseSession-owned. Workflow
setup creates it, BaseSession lowers it in recorded contribution order, and
WorkflowSession retains only the resulting Base Turn configuration,
`CapturedInvocation`, and graph input boundary.

Artifact source reads, Artifact identity checks, and selection-pin comparison
are shared through `contributionruntime` and BaseSession. Normal Session setup
retains live-resolution diagnostics and normal interaction policy. Workflow
admission retains strict source-pinned capture policy. These are different
adapters over shared source primitives, not duplicate provider execution.

Workflow admission resolves effective Base invocation defaults from captured
Session defaults and node call defaults before it prepares each target. It
removes inherited Model and Agent selectors at this boundary because the typed
Workflow target is authoritative. The durable invocation retains the resulting
Base-owned defaults, not the source override. Callable target binding does not
run a second zero-default Model or Agent contribution preparation pass. Each
typed call captures its source contributions once with its effective defaults,
and BaseSession performs provider-runtime preparation when it admits the Turn.
Dispatch and recovery therefore do not read current Session configuration.

Direct-only Workflow admission does not require a Model or Agent invocation
adapter. Go-only Workflows do not require an MCP preparer. A target-specific
setup dependency is required only when the admitted source inventory uses that
target class.

The removed Workflow-owned Model path included `LLMWork`, `LLMOutput`,
`LLMStreamState`, provider dispatch plans, provider replay, Agent-loop Tool
batching, and Workflow-owned continuation controls. Direct Workflow Tool
WorkItems remain because they are graph-scheduled operations rather than
model-originated Tool protocol state. Service and Activity execution contracts
have been removed across source admission, setup, runtime, and composition.
Direct Tool WorkItems retain a prepared binding and use the same composed
direct Tool service as session-free user requests.

The direct Tool WorkItem retains `DirectToolInvocation`, not
`ToolCallProposal`. Its durable state contains no provider call identity,
choice ID, required-result continuation flag, Turn identity, or conversation
history. The composed direct Tool service uses an ephemeral adapter for the
existing native executor boundary only.

Workflow Model and Agent nodes pass captured MCP context through their isolated
Base Turn message boundary. They pass captured MCP provider Tool choices and
Base bindings through a Base-owned `CapturedInvocation`. Base setup consumes
those facts directly and does not rediscover MCP Tool choices while it prepares
the Turn. Workflow removes those copied pending-admission facts after the
referenced Base Turn is admitted.

Direct Workflow Tool WorkItems retain their admitted `DirectToolInvocation`.
The graph binder passes this value to the shared `DirectToolService`. That
service creates only the ephemeral `basesession.ToolCall` required by the
existing `ToolExecutor`; it does not return a proposal for Runtime to write
back into durable WorkItem state. BaseSession owns that ephemeral direct
invocation adapter, including direct-origin to Tool-call-source mapping.
Setup forwards the request-owned invocation without cloning it.

Workflow-to-Base cancellation and recovery retain an unadmitted `Binding`
WorkItem as the durable idempotent Base start intent. Recovery first queries
the planned Base Turn. If no Base Turn exists, a cancelled Execution settles
the WorkItem without admitting a new Turn. If Base accepted the Turn, Workflow
reattaches it and delivers the durable Base cancellation command.

When reconciliation observes an active accepted Base Turn after an interrupted
admission handoff, Workflow changes the graph Attempt from `intent` to
`dispatched` before it waits for Base settlement. This preserves the one
Attempt-to-Base-Turn relation through lost admission responses and recovery.

### 9.5. Setup and domain reuse

Existing shared capabilities include:

- Model runtime configuration resolution and rehydration in `modelruntime`.
- Native Tool output conversion and binding utilities in `toolruntime`.
- MCP connection, mapping, policy, approval, and invocation behavior.
- Skill registration, rendering, and hydration.
- Attachment capture and provider-content conversion.
- Source-backed contribution preparation in `contributionruntime`.

Model completion interpretation is Model-runtime-owned. Attachment
provider-content conversion is Attachment-runtime-owned. Session setup consumes
both adapters and no longer maintains equivalent local conversions.

Attachment setup delegates durable source-reference reconstruction to
`attachment.AttachmentFromReference`. It retains only Session admission,
snapshot capture, and immutable-handle materialization behavior.

Attachment snapshot capture and materialization retain their freshly created
or Store-decoded content blocks directly. They do not clone request-owned
content blocks before provider adaptation. The Store snapshot remains the
durable immutability boundary.

Workflow Model and Agent preparation lowers captured source facts into the
BaseSession configuration contract and `CapturedInvocation` before external
Turn admission. The Base
setup path remains the only provider-input, provider-output, Tool proposal,
Tool evaluation, Tool execution, approval, and continuation implementation.

Direct Workflow Go and MCP Tool nodes use the shared Base Tool executors.
Workflow-only adapters retain graph scheduling, effect-state projection,
Workflow waits, resource ownership, and port behavior. There is no
Workflow-specific Skill Tool executor. Model-originated Skill Tools remain
Base Turn-owned.

### 9.6. Store and composition

Implemented in:

- `internal/sessionstorev3/base_session.go`
- `internal/sessionstorev3/store.go`
- `internal/sessionstorev3/store_helpers.go`
- `internal/sessionstorev3/store_fts.go`
- `internal/sessionstorev3/attachment_store.go`
- `cmd/agentgo/wrapper_session_base_workflow_bridge.go`
- `cmd/agentgo/wrapper_session_workflow_*.go`

Current behavior includes owner-preserving Base and Workflow payload writes, canonical tombstones, derived indexes, FTS, attachment storage, and runtime initialization.

Implemented persistence and synchronization behavior includes:

- Turn-reference validation and recovery are implemented for admitted Base Turns.
- Base and Workflow revision checks are independent.
- Stale Base synchronization is ignored.
- Redundant Workflow provider plans and Model payloads are removed.
- Cancellation of all process-local graph work after Base deletion.
- Base tombstones with accepted command records are delivered through the preferred sink.
- Attachment snapshots use the BaseSession schema identifier and do not import
  WorkflowSession. Base-only runtime composition can retain attachments.

No anonymous Workflow document or direct Tool Store contract is required.
`sessionstorev3` continues to persist the existing canonical Session and
optional Workflow state. Direct user execution does not invoke it. Workflow
direct execution is retained only through the existing Workflow checkpoint.

### 9.7. Established integration boundaries

Resolved observations in the supplied implementation:

- [x] `SessionFromBase` preserves Workflow revision and event sequence as
      explicitly Workflow-owned facts. It does not merge them with Base revision.
- [x] Workflow Model and Agent nodes admit isolated Base-owned Turns and now
      pass captured MCP provider Tool choices through `CapturedInvocation`.
- [x] Base deletion prefers `SessionTombstoneSink` and retains delete-command
      records.
- [x] `ForgetBaseSession` cancels execution due times and Session trigger
      timers.
- [x] Obsolete Workflow Skill preview and template contracts were removed.
- [x] Store, runtime, and setup use explicitly scoped Workflow fields.
- [x] Workflow external Turn admission forwards captured invocation facts.
- [x] External Turn continuation appends to its isolated transcript.
- [x] Source admission no longer rejects retry solely because a target is
      non-idempotent.
- [x] External Base Turn admission rechecks Session identity, Turn identity,
      owner, and isolated scope after preparation without rejecting a stable
      Workflow command for unrelated Base Session revision changes.
- [x] Base Turn WorkItems use graph step, resource, concurrency, attempt,
      and deadline handling before Base admission.
- [x] Base Turn snapshots charge actual Model and Tool usage while active and
      retain budget excess before they request Base Turn cancellation.
- [x] Base Turn admission and control obligations are durable. Recovery
      replays unresolved admission intents and pending controls only after the
      referenced Base Turn is admitted.
- [x] User direct approval resolution claims pending work once and expires
      process-private pending data without creating persistent execution state.
- [x] Base Turn WorkItems discard their admission transcript, defaults, and
      captured invocation after Base admission. Graph retry reconstructs a new
      pending admission from the previous authoritative Base Turn.
- [x] Workflow continuation controls, execution automation controls, and
      child-frame handoff completion paths were removed. Base Turn controls and
      terminal settlement are the only coherent-interaction control boundary.
- [x] Unused Workflow Tool mutation command declarations and the unimplemented
      Base Turn continue-control declaration were removed. Model-originated
      Tool retry, skip, and manual completion remain BaseSession commands;
      direct graph Tool retry remains Workflow WorkItem retry behavior.

## 10. Pending implementation tasks

### 10.1. Base Turn ownership and interaction scope

- [x] BaseSession owns the coherent Turn and ModelOperation model.
- [x] Add generic external-owner and interaction-scope contracts without Workflow imports.
- [x] Separate normal active-turn admission from externally owned Turn admission.
- [x] Preserve one active normal Turn per Session.
- [x] Permit independently scoped Workflow Turns under graph admission.
- [x] Support explicit ordered input and history without normal conversation mutation.
- [x] Keep continuation messages, model-originated Tools, Skills, and Apps within the owning Turn scope.
- [x] Validate ownership and scope during admission and restoration.

Completion condition: parallel Workflow nodes can own Base Turns without sharing mutable interaction history or blocking an unrelated normal Turn.

### 10.2. Shared preparation and execution

- [x] Base normal setup implements Model preparation and execution.
- [x] Domain-owned Model configuration and native output helpers exist.
- [x] Inventory equivalent preparation, input, output, and execution behavior in both setup paths.
- [x] Move shared Tool proposal, binding, output, and replay contracts to Base or owning domain packages.
- [x] Extend Base preparation to accept captured Workflow invocation facts.
- [x] Capture effective Base invocation defaults at Workflow admission, apply
      node defaults once, and prevent inherited Session Model or Agent
      selectors from replacing the typed Workflow target.
- [x] Preserve explicit input order, selected pins, Tool configuration, instructions, and prepared context.
- [x] Preserve exact prepared provider input and non-secret configuration where replay requires them.
- [x] Keep credentials, clients, authorization tokens, and private Skill sessions outside persistence.
- [x] Use one provider dispatch, stream callback, and Tool-proposal decoding implementation.
- [x] Express single-model versus Agent completion behavior through shared Base policy or drivers.
- [x] Remove duplicate Workflow preparation and execution after callers use the shared path.

Completion condition: every Model or Agent interaction executes through BaseSession and shared setup, including recovery.

### 10.3. Workflow node-to-Turn coordination

- [x] Add durable Base Turn references to Model and Agent node attempts.
- [x] Persist node-start intent before Base admission.
- [x] Use stable Turn and command identities for repeated admission.
- [x] Reattach to accepted Turns after interrupted handoffs.
- [x] Settle graph nodes from authoritative Base snapshots.
- [x] Use events as notifications, with snapshot reconciliation for missed delivery.
- [x] Preserve graph-visible output selection with Base provenance.
- [x] Make completion processing idempotent.
- [x] Route handoff interactions through the same Base Turn boundary.
- [x] Remove Base admission payloads after accepted or observed admission and
      reconstruct retry admission from the prior Base Turn instead of retaining
      duplicate Workflow-owned interaction facts. Historical graph-attempt to
      Base-Turn identity is retained by `Attempt`; a WorkItem retains only the
      temporary retry source required to create the next admission.

Completion condition: interruption before or after Base admission cannot create duplicate Turns or lose graph completion.

### 10.4. Model-originated Tool coherence

- [x] BaseSession enforces required-result continuation and consumed-result protection.
- [x] Make BaseSession the sole owner of model-originated Tool calls in Workflow Turns.
- [x] Replace Workflow Tool copies with Turn and ToolCall references where graph visibility is needed.
- [x] Define Base-managed dispatch as the Workflow Model and Agent policy.
- [x] Bind direct Workflow Tool nodes during admission and dispatch them
      through the shared session-free direct Tool service.
- [x] Keep graph-managed model Tool scheduling absent because no admitted
      Workflow source contract defines a separate graph dispatch authority for
      model-originated Tools. Base-managed dispatch is the only supported mode.
- [x] Keep approval, manual execution, retry, skip, and complete-as-error behavior on the Base call.
- [x] Resume the same Turn after required results settle.
- [x] Remove duplicate Workflow Agent Tool batching and continuation logic.
- [x] Preserve rich output, Skill changes, and App results through the shared path.

Completion condition: one model Tool request has one authoritative call, result history, approval lifecycle, and consumption relationship.

### 10.5. Controls, retries, and accounting

- [x] Workflow graph retries, deadlines, budgets, and cleanup mechanisms exist.
- [x] Shared Base Tool retry eligibility exists.
- [x] Propagate graph cancellation to owned active Turns.
- [x] Define pause behavior: Execution pause stops graph admission and does not pause active Base Turns.
- [x] Retain Turn references until required cancellation settlement completes.
- [x] Create a new Turn for a new graph interaction attempt while preserving earlier attempts.
- [x] Reuse the existing Turn for restoration and reattachment.
- [x] Account for Base model and Tool usage once per stable operation or attempt identity.
- [x] Preserve graph aggregate budgets and cleanup limits.
- [x] Permit eligible uncertain and non-idempotent Tool retry without bypassing domain checks.
- [x] Reconcile recovery-review and terminal-owner restrictions with required manual retry behavior.
- [x] Keep Workflow pause and cancellation graph-scoped. Base continuation,
      Tool automation, and Turn controls remain Base-owned.

Completion condition: controls and retries operate at the intended owner boundary without duplicate dispatch, lost history, or duplicate usage charges.

### 10.6. Persistence and commit ordering

- [x] One canonical Store document contains Base and optional Workflow state.
- [x] Owner-preserving payload writes exist.
- [x] Add validation for referenced Session and admitted Turn identities.
- [x] Preserve Base and Workflow versions independently.
- [x] Replace maximum-based revision composition and ambiguous concurrency checks.
- [x] Make Base external dispatch depend on durable intent commit.
- [x] Preserve the distinction between uncommitted failure and derived-index failure after commit.
- [x] Prevent stale runtime snapshots from replacing newer owner facts.
- [x] Remove duplicate Workflow model payloads from documents, indexes, projections, and export.
- [x] Keep attachment persistence usable by Base-only applications without Workflow schema ownership.

Completion condition: each fact has one owner and one authoritative persisted representation, and external work cannot start ahead of its durable intent.

### 10.7. Recovery and deletion

- [x] Base owns canonical Session deletion.
- [x] Workflow durable deletion authority has been removed.
- [x] Deliver Base tombstones, including command records, through the preferred persistence sink.
- [x] Restore Base interaction state before graph reconciliation depends on it.
- [x] Reconcile active graph nodes with existing Base Turns.
- [x] Recover missed terminal notifications without repeating provider work.
- [x] Cancel Session trigger timers as well as execution work after deletion.
- [x] Reject late checkpoints and admission for retired Sessions.
- [x] Remove obsolete reverse-deletion helpers that have no remaining owner.
- [x] Preserve direct Workflow domain recovery, reconciliation, and compensation.

Completion condition: restart and deletion preserve command identity, prevent resurrection, and leave no active graph scheduler attached to a deleted Session.

### 10.8. Preserve graph functionality

- [x] Structured control, triggers, channels, ports, resources, retries, reconciliation, and compensation are implemented.
- [x] Keep those mechanisms while replacing Model and Agent execution.
- [x] Preserve captured logical-time, target-set, context, and port boundaries.
- [x] Preserve nested Workflow isolation and child ownership.
- [x] Keep direct non-LLM nodes independent from Base Turns.
- [x] Keep direct-only Workflow admission independent from Model and Agent
      setup adapters, and keep Go-only Workflow admission independent from MCP
      preparation.
- [x] Reconcile model-node completion with graph work, port delivery, and compensation consequences.
- [x] Remove outer and inner attempt duplication where a Model node no longer needs separate child-provider execution boundaries.

Completion condition: the graph engine retains its existing functional purpose without retaining an independent coherent-turn engine.

### 10.9. Type and behavior cleanup

- [x] Base invocation defaults and command fingerprint behavior are shared.
- [x] Residual normal conversation and frontend Skill helper paths have been removed from WorkflowSession.
- [x] Maintain a redundancy inventory as each affected contract is reconciled in Sections 9.4 and 10.
- [x] Remove Workflow-owned LLM streams, outputs, provider plans, Tool-result transcripts, and Agent-loop state after their behavior moves.
- [x] Reconcile duplicate Tool bindings and outputs through Base or owning domain contracts.
- [x] Reuse Base Turn waits, controls, Tool lifecycle, and immutable operation snapshots for model-originated Tools.
- [x] Retain graph wait payloads where timers, channels, events, or human assignment give them different behavior.
- [x] Share Artifact source reads, Artifact identity checks, and selection-pin
      comparison through `contributionruntime` and BaseSession while retaining
      distinct normal and Workflow preparation policy adapters.
- [x] Split Workflow LLM templates from captured invocations and remove the
      duplicate invocation capture pass.
- [x] Remove unused `PreparedContributionPlan` owner provenance. Contribution
      order and each contribution retain the owner facts used during lowering.
- [x] Remove Service and Activity source target kinds, planning facts, setup
      registry, runtime payloads, dispatch plans, and binding adapters.
- [x] Remove the duplicate Workflow Tool router, late unresolved Tool binding,
      Workflow message activity transcript, Tool-result activity transcript, and
      Workflow-only Skill preview contracts.
- [x] Keep admitted direct Tool proposals in their WorkItems. The graph binder
      no longer writes a duplicate proposal back after Base Tool evaluation.
- [x] Remove the inert Workflow mutating-Tool observation branch. Direct Tool
      settlement now relies only on the shared confirmed result and explicit
      effect-state contract.
- [x] Delegate attachment-reference reconstruction to Attachment Runtime
      instead of maintaining a setup-side converter.
- [x] Remove obsolete provider adapters, fallback model plans, Agent-loop constructors, and unused contracts.
- [x] Update every caller, setup dependency, wrapper, and Store consumer in the same change.
- [x] Move captured contribution plan types, validation, and contribution-order
      lowering from WorkflowSession to BaseSession.
- [x] Remove the provider-managed Workflow Tool choice payload. The graph
      retains only the owner Model pin and Tool Artifact pin; Base setup
      creates the provider Tool choice.
- [x] Consolidate MCP selection constraints, resource-template expansion,
      completion interpretation, and attachment provider-content adaptation in
      their owning domain or setup package.
- [x] Replace cloned whole-WorkItem retry history with attempt-owned output
      evidence only when retry transfers ownership away from current WorkItem
      output. Base Turn retry stores its historical Base Turn ID on the
      graph Attempt and keeps only a temporary retry source ID before the next
      Base admission commits. Retry-boundary Model and Agent children use the
      same source-only handoff, and their next child snapshot removes captured
      LLM invocation and port-input payloads before Base admission
      reconstruction.
- [x] Remove obsolete Workflow continuation, automatic Tool control, and
      child-frame handoff controls, including orphan Workflow Tool mutation
      command types and the unimplemented Base Turn continue control. Base Turn
      terminal settlement now owns coherent-interaction completion.
- [x] Keep Workflow target transport capability in Workflow setup only.
      `WorkflowTarget` no longer persists a second callable capability model;
      admission validates the setup capability against the admitted inventory.
- [x] Move provider usage token projection to BaseSession. Workflow budget
      accounting consumes the Base-owned projection instead of decoding
      provider usage fields.

Completion condition: remaining similar structures have a documented functional difference, not only a different name or package.

### 10.10. Direct Tool execution and caller-owned retention

- [x] Add BaseSession-owned session-agnostic direct Tool contracts for
      preparation, origin, evaluation, wait resolution, execution, and rich
      output.
- [x] Replace durable direct Workflow `ToolCallProposal` state with a generic
      prepared direct Tool invocation.
- [x] Restrict direct execution to artifact-backed Go and MCP Tool bindings.
- [x] Add explicit `automation` origin through MCP policy, approval,
      invocation, and audit behavior.
- [x] Keep provider SDK Tools inside Base ModelOperations, Skill Tools inside
      Base Turn Skill sessions, and MCP App Tools inside App lifecycle scope.
- [x] Add a session-free user direct Tool request-response service with
      process-private bounded approval-pending invocations.
- [x] Keep direct user results outside Session and conversation state. No
      dedicated result staging or persistence contract is required.
- [x] Remove apply unified diff Workflow Activity registration. The
      artifact-backed Go Tool remains the only Workflow apply-diff path.
- [x] Remove URL normalization Workflow Service registration and retain URL
      normalization as Attachment-domain request-response behavior.
- [x] Keep assistant Markdown outside Tool execution authority.
- [x] Use existing Workflow state for graph-owned direct Tool lifecycle facts.
      Add no anonymous host, synthetic Session, or direct Tool Store document.
- [x] Keep MCP App-scoped Tools out of user and automation direct execution.
      Model visibility applies only to model-originated provider Tool exposure;
      direct Go and MCP Tool preparation uses the direct execution boundary.
- [x] Remove unused generic Service and Activity capability paths.

Completion condition: a Go or MCP Tool has one native direct execution
contract. Model Tool lifecycle remains Base Turn-owned; Workflow stores its
own graph facts; user direct execution creates no durable record.

### 10.11. Application integration and completion

- [x] Base and Workflow runtimes are initialized in Wails composition.
- [x] Normal frontend behavior uses BaseSession.
- [x] Wire Workflow node admission and observation to the shared Base runtime.
- [x] Reduce the application-specific bridge to canonical checkpoint synchronization only.
- [x] Preserve Base-only runtime construction.
- [x] Align shutdown ordering with graph and Turn ownership.
- [x] Resolve residual references from earlier package cleanup.
- [x] Update the current-state and task sections of this HLD as work completes.
- [x] Add no new tests, separate documentation, compatibility runtime packages, or rollout code.

### 10.12. Remaining implementation evidence

- [x] Reconcile external Turn admission with concurrent Base mutations.
      Isolated external Turn input and captured defaults no longer depend on
      unrelated Base Session revision changes during preparation.
- [x] Apply graph resource, concurrency, and per-attempt deadline handling to
      Base Turn WorkItems. The Base Turn path shares graph dispatch preflight,
      retains resources through Base settlement, arms and cancels deadlines by
      admitted Base Turn WorkItem identity, and cancels an
      admitted Turn when its graph attempt deadline expires.
- [x] Reconcile Base Turn usage accounting with active interactions and budget
      excess. Usage now records against stable Base operation and Tool attempt
      identities before terminal settlement, including usage above a limit.
- [x] Reconcile Base Turn recovery and cancellation-delivery obligations.
      Binding state is a durable Base admission intent, and durable pending
      controls are resumed after Base reattachment instead of existing only in
      a process-private queue.
- [x] Verify MCP policy handling of the `automation` source.
      `mcppolicy.EvaluateTool` treats automation as a non-user source for
      manual execution. Direct Tool adaptation, MCP invocation validation,
      and approval identity preserve the source from Workflow dispatch through
      policy evaluation and approval resolution.
- [x] Reconcile Base Turn payload retention with graph retry. Workflow drops
      copied interaction facts after Base admission, rebuilds a retry admission
      from the prior Base Turn’s first operation, and cannot overwrite an
      already terminal graph node with a late Base admission response.
- [x] Reconcile direct MCP Tool scope with MCP Apps metadata. User and
      automation direct calls reject App-scoped Tools, while provider model
      visibility remains specific to model-originated Tool choices.
- [x] Replace the duplicate Workflow retry snapshot with the existing graph
      Attempt relation as the owner of retried output and historical Base Turn
      identity. The WorkItem keeps no copied prior Base Turn reference after
      a retry transition.
- [x] Preserve an unadmitted Base Turn `Binding` WorkItem during Workflow
      recovery. Reconciliation observes an accepted Base Turn before the
      Runtime retries the same idempotent admission command.
- [x] Stop cancellation from admitting a new Base Turn only to cancel it.
      An admission already in flight retains its control obligation; a
      recovered or observed accepted Turn receives the existing cancellation
      command; an absent Turn settles as non-admitted graph work.
- [x] Reattach an accepted Base Turn observed while its Workflow WorkItem is
      `Ready` as well as `Binding`. This prevents recovery from leaving a
      Base-owned active interaction in an undispatchable graph state.
- [x] Reconcile graph Attempt state with an authoritative active Base Turn
      snapshot. A recovered accepted admission changes the existing Attempt
      from `intent` to `dispatched`; Workflow does not create another attempt.
- [x] Preserve target transport duplicate-mode rejection after moving
      transport capability from durable Workflow targets to setup-local
      admission facts.
- [x] Keep the shared Base local Tool-batch progression state authoritative
      for Agent continuation. The single-model and Agent drivers no longer
      retain separate batch variables.
- [x] Consolidate shared local Tool-batch driver progression in BaseSession.
      Single-model and Agent policies retain different terminal and
      continuation behavior without duplicate Tool dispatch state machines.
- [x] Reconcile retry-boundary Model and Agent retries with Base Turn source
      transfer. After initial admission, the retry boundary removes captured
      invocation and port-input copies, retains only the admitted Base Turn
      ID, and uses `BaseTurnWork.RetrySourceTurnID` to reconstruct the next
      admission from the first operation of the authoritative Base Turn.

## 11. Completion criteria

The migration is complete when:

- Normal chat and Workflow Model or Agent nodes use BaseSession Turns.
- A coherent model interaction has one implementation and one durable owner.
- A ModelOperation remains one provider round trip within that Turn.
- WorkflowSession contains graph state and Base interaction references, not another provider or Agent-loop runtime.
- Direct domain nodes retain graph scheduling without artificial model Turns.
- Base-only applications require no Workflow runtime.
- Direct Go and MCP Tool execution uses one BaseSession-owned,
  session-agnostic native contract.
- Model ToolCalls and Workflow WorkItems retain their own lifecycle facts.
- Direct user execution creates no durable execution or conversation record.
- Direct Tool support adds no Store contract or anonymous Workflow host.
- Provider SDK Tools, Skill Tools, and MCP App Tools retain their specialized
  owner boundaries.
- URL normalization has no Workflow binding.
- Apply unified diff has no Workflow Activity binding.
- Parallel graph nodes have isolated interaction state.
- Required Tool-result continuation and consumed-result protection remain enforced.
- Restart, retry, cancellation, and deletion preserve durable ownership and command identity.
- Setup uses shared execution behavior and owning domain APIs.
- Canonical persistence, projections, and exports contain no redundant authoritative model state.
- All affected callers and composition paths compile.
- This HLD reflects the implemented state and contains no completed work marked as pending.
