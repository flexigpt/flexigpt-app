## Settled capability model

The supported Tool classes are:

| Tool class                        | Model interaction | Direct execution       | Special scope               |
| --------------------------------- | ----------------- | ---------------------- | --------------------------- |
| Artifact-backed Go Tool           | Yes               | Yes                    | None                        |
| Artifact-backed provider SDK Tool | Yes               | No                     | Provider-owned protocol     |
| MCP Tool                          | Yes               | Yes                    | MCP policy and approval     |
| MCP App Tool                      | Yes               | No generic direct mode | App instance and view scope |
| Skill Tool                        | Yes               | No generic direct mode | Base Turn Skill session     |

The direct-capable set is therefore:

- Artifact-backed Go Tools.
- MCP Tools.

Skill Tools, provider SDK Tools, and MCP App Tools remain valid capabilities, but they have contracts that require their existing owners.

## Applied work that is no longer a gap

The applied patch resolved these items:

| Area                               | Result                                                                                                |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Workflow invocation defaults       | Workflow captures effective Session defaults and call defaults during admission.                      |
| Explicit Workflow target ownership | Captured Session Model and Agent selectors cannot replace an explicit Workflow Model or Agent target. |
| Source-backed contribution replay  | Base lowering rebuilds source-backed collections only from `PreparedContributionPlan`.                |
| Direct Tool proposal rewrite       | Workflow no longer writes a second proposal back into a Tool WorkItem after binding.                  |
| Attachment reference conversion    | Setup delegates reconstruction to Attachment Runtime.                                                 |
| Prepared contribution provenance   | Unused aggregate-level owner provenance was removed.                                                  |

The remaining work is architectural cleanup and direct Tool normalization.

# Non-direct Tool gaps

## 1. Normal and Workflow source preparation still overlap

### Observed state

Normal Session preparation is implemented in:

- `internal/agentruntimesetup/sessionruntime/coordinator.go`
- `internal/agentruntimesetup/sessionruntime/composition.go`
- `internal/agentruntimesetup/sessionruntime/mcp.go`
- `internal/agentruntimesetup/sessionruntime/tooling.go`

Workflow source-pinned preparation is implemented in:

- `internal/agentruntimesetup/contributionruntime/prepared.go`
- `internal/agentruntimesetup/workflowruntime/model_agent_adapter.go`
- `internal/agentruntimesetup/workflowruntime/compiler_invocation.go`
- `internal/agentruntimesetup/mcpruntime/workflow_preparation.go`

Both paths perform related work:

- Artifact pinning.
- Agent capability resolution.
- Workspace capability resolution.
- Text contribution materialization.
- Tool selection preparation.
- Skill selection preparation.
- MCP selection preparation.

### Stable model

The shared behavior belongs below both setup paths.

```text
Artifact and domain APIs
  -> source-pinned contribution primitives
  -> normal Session preparation adapter
  -> Workflow admission adapter
```

The normal Session adapter retains:

- Normal conversation behavior.
- Live Session configuration behavior at normal Turn admission.
- Resolution diagnostics for the normal UI.
- Normal Turn history rules.

The Workflow adapter retains:

- Workflow Artifact closure planning.
- Workflow target selection.
- Captured source pins.
- Graph logical-time boundaries.
- Durable replay facts.

BaseSession must not import Workflow setup or Workflow source packages. Workflow setup must not become a dependency of normal BaseSession composition.

### Gap

The current overlap is not another provider runtime, but it is duplicate source-selection orchestration. It needs one lower shared contribution layer with two adapters.

## 2. `WorkflowLLMInvocation` contains two representations

### Observed state

`internal/agentruntime-go/workflowsession/workflow_program.go` defines `WorkflowLLMInvocation` with both:

- Template fields:
  - `MessageSegments`
  - `InstructionSegments`
  - `WorkflowValue` expressions
- Captured fields:
  - `Messages`
  - `Instructions`

`internal/agentruntime-go/workflowsession/workflow_invocation.go` captures template values into concrete values.

The current first-call path captures the invocation twice:

```text
WorkflowInterpreter.call
  -> captureWorkflowLLMInvocation

prepareWorkflowLLMInvocation
  -> captureWorkflowLLMInvocation again
```

The second capture normally receives literal values and does not alter behavior. It is still redundant.

### Stable model

The type boundary is explicit:

```text
WorkflowLLMInvocationTemplate
  -> evaluated at the graph logical boundary
CapturedWorkflowLLMInvocation
  -> converted once into BaseTurnWork
BaseTurnWork
  -> admitted as an external Base Turn
```

The template stores only:

- Expression templates.
- Static invocation defaults.
- Prepared target contribution facts.
- Static attachment handles.

The captured invocation stores only:

- Concrete ordered messages.
- Concrete instructions.
- Concrete selected target.
- Captured provider Tool choices.
- Captured graph context.

The Base Turn stores the authoritative interaction transcript after admission.

### Gap

The current dual-use type obscures the boundary and causes duplicate capture. It does not create a duplicate provider engine, but it is a type and behavior cleanup item.

## 3. Anonymous Workflow execution is not a first-class host

### Observed state

Current Workflow execution is stored as an optional extension of a canonical Base Session document:

- `internal/agentruntime-go/workflowsession/state.go`
- `internal/sessionstorev3/types.go`
- `internal/sessionstorev3/store.go`

An `Execution` always has a `SessionID`. The Session store document always contains Base state.

### Stable model

A Workflow has two valid hosts:

| Host                              | Purpose                                                                                          |
| --------------------------------- | ------------------------------------------------------------------------------------------------ |
| Session-backed Workflow execution | Graph execution that owns or observes Base Turns, conversation handoffs, or Session-scoped data. |
| Anonymous Workflow execution      | Graph execution with no conversation, no Base Turn, and no Base Session dependency.              |

An anonymous Workflow execution contains:

- Execution identity.
- Principal or automation identity.
- Program snapshot.
- Source pins.
- WorkItems.
- Attempts.
- Waits.
- Retry policy.
- Budget policy.
- Effect and compensation facts.
- Command ledger.
- Event sequence.

“Anonymous” means no conversation and no Base Session aggregate. It does not mean unauthenticated or policy-free.

An anonymous execution has an execution principal, tenant, or automation owner. That owner supplies authorization and policy context.

### Gap

The current Workflow runtime has the right `Execution`, `WorkItem`, wait, retry, budget, and effect machinery. Its persistence host is still Session-only. Direct automation without user input needs a standalone execution document rather than a synthetic Session.

## 4. Workflow Service and Activity bindings are being used as Tool substitutes

### Observed state

The Wails composition registers:

- `flexigpt.url.normalize`
- `flexigpt.text.apply-unified-diff`

from:

- `internal/agentruntimesetup/attachmentruntime/workflow_binding.go`
- `internal/agentruntimesetup/textruntime/workflow_binding.go`
- `cmd/agentgo/wrapper_session_workflow_bootstrap.go`

These are currently graph Service and Activity bindings.

### Stable model

A Workflow Service or Activity represents a genuine non-Tool domain operation.

A Tool-like function does not use Service or Activity merely because it can execute without a model interaction.

The application-specific bindings become:

| Existing binding   | Stable placement                                                            |
| ------------------ | --------------------------------------------------------------------------- |
| URL normalization  | Attachment-domain utility. Workflow has no target or binding for it.        |
| Apply unified diff | Artifact-backed Go Tool. Workflow invokes it through direct Tool execution. |

The generic Service and Activity framework remains meaningful only for actual Service or Activity contracts that are not Tool contracts. It is not a fallback path for Tool behavior.

# Direct Tool architecture

## Core principle

One native direct Tool invocation contract serves:

- Workflow direct Tool WorkItems.
- User direct Tool requests.
- Base Turn model ToolCalls, through a model-protocol adapter.

The owner differs by flow. The executor does not.

```mermaid
flowchart TB
    ToolArtifact[Tool Artifact]
    MCP[MCP Tool capability]
    Prepare[Direct Tool preparation]
    Execute[Direct Tool executor]

    Model[Base Turn model ToolCall]
    Workflow[Workflow Tool WorkItem]
    User[User direct Tool request]

    ToolArtifact --> Prepare
    MCP --> Prepare
    Prepare --> Execute

    Model --> Execute
    Workflow --> Execute
    User --> Execute
```

## Core contracts

The generic direct Tool contract is session-agnostic.

It contains these concepts:

| Contract                        | Purpose                                                                                        |
| ------------------------------- | ---------------------------------------------------------------------------------------------- |
| Prepared direct Tool invocation | Immutable selected Tool, binding, input, display facts, source pins, and execution capability. |
| Tool invocation origin          | Identifies model, user, app, or automation origin.                                             |
| Tool evaluation                 | Returns allowed, denied, or approval required.                                                 |
| Tool wait                       | Carries approval or other executor-owned wait facts.                                           |
| Tool execution result           | Carries text, structured output, rich content, error, and native receipt facts.                |
| Tool wait resolution            | Converts an approved or denied wait into an executable invocation or terminal result.          |

The generic contract does not contain:

- Model provider call ID.
- Model Tool choice ID.
- Required-result continuation state.
- Base Turn ID.
- Conversation history.
- Graph WorkItem ID.
- App view state.
- Skill session state.

Those facts belong to the caller-specific adapter.

## Prepared direct Tool invocation

A prepared direct Tool invocation contains:

- Direct-capable Tool kind.
- Immutable Tool binding.
- Artifact pin, when artifact-backed.
- MCP mapping and discovery digest, when MCP-backed.
- Concrete argument JSON.
- Tool display and schema facts.
- Invocation origin.
- Optional caller policy facts.

It does not use `basesession.ToolCallProposal` as its durable representation.

`ToolCallProposal` remains a model protocol representation. It is suitable for provider Tool choices and model-generated calls. It is not the durable direct Tool representation.

## Direct Tool origin

The stable origin set is:

| Origin       | Meaning                                                               |
| ------------ | --------------------------------------------------------------------- |
| `model`      | Provider model requested the Tool.                                    |
| `user`       | User explicitly invoked the Tool.                                     |
| `app`        | MCP App invoked the Tool.                                             |
| `automation` | Workflow, trigger, or non-model agent orchestration invoked the Tool. |

This resolves a current gap.

At present, a direct Workflow MCP Tool can appear to MCP policy as a model-originated Tool because `ToolCallSource` has no direct automation source and MCP mapping treats non-App calls as model calls.

The direct Tool contract carries `automation` directly. MCP policy and approval evaluate it as automation, not as model behavior.

## Native executor ownership

The generic direct Tool executor composes only direct-capable executors:

| Binding kind | Direct executor behavior                                            |
| ------------ | ------------------------------------------------------------------- |
| Go           | Artifact-backed Go Tool execution.                                  |
| MCP          | MCP policy evaluation, approval, invocation, and output conversion. |
| Provider SDK | Not direct-capable.                                                 |
| Skill        | Not direct-capable.                                                 |
| MCP App      | Not direct-capable.                                                 |
| Unresolved   | Not executable.                                                     |

This resolves another current gap.

The current `BaseToolBinder` can receive any generic Base Tool binding. A malformed Workflow WorkItem can theoretically contain a Skill binding. The direct executor contract rejects unsupported direct kinds before evaluation.

# Direct Tool flow models

## Model flow

A model-generated Tool call remains Base Turn-owned.

```text
ModelOperation
  -> provider Tool proposal
  -> Base Turn ToolCall
  -> generic Tool executor
  -> Base Turn ToolResult
  -> Base Turn continuation or terminal result
```

BaseSession owns:

- ToolCall identity.
- Provider call identity.
- Tool attempts.
- Approval wait.
- Selected Tool result.
- Result consumption.
- Continuation ordering.
- Model protocol history.

The generic executor owns only native Tool evaluation and execution.

## Workflow flow

A direct Workflow Tool remains Workflow-owned.

```text
Workflow admission
  -> prepare and pin direct Tool invocation
  -> persist Tool WorkItem

Workflow dispatch
  -> generic Tool evaluator
  -> graph wait when approval is required
  -> generic Tool executor
  -> WorkItem result and effect facts
```

Workflow owns:

- WorkItem identity.
- Graph attempt identity.
- Retry policy.
- Resource claims.
- Graph wait record.
- Cancellation.
- Effect state.
- Reconciliation and compensation.
- Graph-visible output.

The direct Tool does not create:

- A Base Turn.
- A Base ToolCall.
- A model continuation.
- Conversation history.

An anonymous Workflow uses the same flow. Its Execution host is standalone rather than Session-backed.

## User flow

A user direct Tool request is request-response behavior, not Session state.

```text
User selects a direct-capable Tool
  -> direct Tool preparation
  -> generic Tool evaluator
  -> execute immediately or return approval request
  -> resolve approval
  -> execute and return result
```

The user path has:

- No Session requirement.
- No conversation mutation.
- No Base Turn.
- No fake provider Tool result.
- No automatic retry after uncertainty.

For approval-required MCP Tools, the direct Tool service keeps a process-private pending invocation with a bounded lifetime. Resolution uses that invocation identity and the approval identity.

A process restart invalidates an unfinished user direct request. This is correct for a non-durable request-response action.

If a user needs durable retry, wait, cancellation, or recovery semantics, the invocation becomes an anonymous Workflow execution rather than a Session record.

## Agent flow

“Agent” has two meanings.

| Agent behavior                                                               | Correct Tool flow                    |
| ---------------------------------------------------------------------------- | ------------------------------------ |
| A model Agent requests a Tool during generation                              | Base Turn model ToolCall flow.       |
| Non-model orchestration executes a Tool before, after, or without generation | Workflow direct Tool flow.           |
| An automation job executes a Tool                                            | Anonymous Workflow direct Tool flow. |

This gives agent behavior a uniform native Tool contract without forcing every Tool invocation through a model or a Session.

## Result propagation

A direct Tool result does not become a model Tool result automatically.

| Source               | Result owner              | Model visibility                                      |
| -------------------- | ------------------------- | ----------------------------------------------------- |
| Model ToolCall       | Base Turn ToolResult      | Provider continuation receives it.                    |
| Workflow direct Tool | Workflow WorkItem output  | Graph expressions and later nodes receive it.         |
| User direct Tool     | Direct response           | Explicit user action can attach it as future context. |
| Anonymous Workflow   | Anonymous WorkItem output | Graph expressions and external caller receive it.     |

A user direct result that enters normal chat is represented as explicit user-approved context or a user-authored message. It is not represented as a fake provider Tool output.

# URL normalization and apply-diff

## URL normalization

The stable behavior is:

```text
Frontend or setup request
  -> Attachment domain utility
  -> normalized URL result
```

It has:

- No Workflow target.
- No Workflow binding.
- No Session record.
- No Tool lifecycle.
- No retry or effect record.

If product requirements later classify URL normalization as a Tool, it becomes an artifact-backed Go Tool. Until then it remains Attachment-domain behavior.

## Apply unified diff

The stable behavior is:

```text
Artifact-backed apply-diff Go Tool
  -> direct Workflow Tool WorkItem
  -> user direct Tool request
  -> model ToolCall when requested by a model
```

It has one Tool definition and one native implementation.

The current Workflow Activity binding disappears. The Wails utility exposure becomes a user direct Tool request over the same Tool definition and executor.

Apply-diff remains non-idempotent. Therefore:

- Workflow owns retry, uncertainty, effect, and recovery facts.
- A user direct invocation returns uncertainty rather than performing hidden automatic retry.
- A model ToolCall follows Base Turn retry and continuation rules.

The markdown parser path has no execution authority. Assistant text does not execute a diff merely because it contains a Markdown block.

# Remaining direct Tool gaps

| Gap                            | Current behavior                                           | Stable result                                                            |
| ------------------------------ | ---------------------------------------------------------- | ------------------------------------------------------------------------ |
| Direct Tool DTO                | Workflow uses `ToolCallProposal` and synthetic `ToolCall`. | Generic prepared direct Tool invocation.                                 |
| Direct Tool origin             | Workflow MCP calls can appear model-originated.            | Explicit `automation` origin.                                            |
| Direct Tool binding validation | Generic binder can accept unsupported binding kinds.       | Direct executor accepts Go and MCP only.                                 |
| User direct API                | No common direct Tool API exists.                          | Session-free direct Tool request-response API.                           |
| Workflow direct Tool source    | Workflow-specific preparers exist.                         | Shared direct Tool preparation used by Workflow and user APIs.           |
| Apply-diff Activity            | Special Workflow Activity binding.                         | Artifact-backed direct Go Tool.                                          |
| URL normalization Service      | Special Workflow Service binding.                          | Attachment utility outside Workflow.                                     |
| Anonymous Workflow host        | Workflow execution is Session-backed only.                 | Standalone anonymous Workflow Execution host.                            |
| Direct Tool result semantics   | No user result staging contract.                           | Explicit context/message staging only.                                   |
| Direct Tool port behavior      | Input ports and stream ports are rejected.                 | Explicit arguments and final output are the stable direct Tool contract. |

# Remaining non-direct gaps

| Gap                                                      | Stable result                                                                                              |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Normal and Workflow source preparation overlap           | Shared lower source-contribution primitives with separate normal and Workflow adapters.                    |
| `WorkflowLLMInvocation` dual template and captured shape | Separate template and captured invocation types.                                                           |
| Double invocation capture                                | One capture at the logical graph boundary.                                                                 |
| Workflow source planning versus Base execution boundary  | Workflow stores graph plans and concrete Base Turn input only. Base owns ModelOperation and Tool protocol. |
| Standalone automation                                    | Anonymous Workflow Execution host without Base Session state.                                              |
| Service and Activity misuse                              | No application utility uses Service or Activity as a Tool substitute.                                      |
| HLD wording                                              | Direct Tool, anonymous Workflow, utility, and Service/Activity boundaries reflect this model.              |

# Task list

## Shared Tool runtime contracts

- [ ] Define a session-agnostic direct Tool invocation contract.
- [ ] Define a direct Tool origin contract with `model`, `user`, `app`, and `automation`.
- [ ] Define direct-capability eligibility for Go and MCP bindings.
- [ ] Preserve provider SDK, Skill, and MCP App contracts outside generic direct execution.
- [ ] Move generic Tool preparation, evaluation, execution, and wait-resolution contracts below BaseSession and WorkflowSession.
- [ ] Adapt BaseSession model ToolCall lifecycle to the shared native executor contract.
- [ ] Remove direct Workflow dependence on `ToolCallProposal` and synthetic `ToolCall`.

## Workflow direct Tool execution

- [ ] Replace `ToolWork.Proposal` with a generic prepared direct Tool invocation.
- [ ] Restrict direct Workflow Tool bindings to Go and MCP.
- [ ] Carry `automation` origin through MCP policy, approval, invocation, and audit facts.
- [ ] Preserve Workflow ownership of WorkItem attempts, waits, retries, budgets, effects, compensation, and recovery.
- [ ] Keep direct Tool input as explicit argument JSON and output as final structured output.
- [ ] Remove URL normalization from Workflow targets and binding registration.
- [ ] Replace apply-diff Activity execution with the artifact-backed direct Go Tool path.
- [ ] Remove special Activity and Service registrations after their Tool or utility replacements are active.

## User direct Tool execution

- [ ] Add a session-free direct Tool request-response service.
- [ ] Add direct Tool preparation from an artifact selection or MCP Tool selection.
- [ ] Add process-private approval-pending invocation handling for user MCP Tool calls.
- [ ] Return structured rich Tool results without creating Session, Turn, ToolCall, or conversation records.
- [ ] Define explicit user-approved context staging for results that enter a later normal model interaction.
- [ ] Route the Wails apply-diff utility exposure through the direct Tool service.

## Anonymous Workflow execution

- [ ] Define a standalone anonymous Workflow Execution aggregate.
- [ ] Define an execution principal and policy context for anonymous automation.
- [ ] Provide persistence, command identity, event sequence, waits, retries, budgets, effects, and cancellation without a Base Session document.
- [ ] Reuse the existing graph WorkItem state machine for direct Tool execution.
- [ ] Keep Session-backed Workflow execution as the host used when Base Turns, conversation handoffs, or Session data are required.

## Invocation and preparation cleanup

- [ ] Split `WorkflowLLMInvocationTemplate` from captured invocation facts.
- [ ] Remove the duplicate capture pass between `WorkflowInterpreter.call` and `prepareWorkflowLLMInvocation`.
- [ ] Consolidate Artifact pinning, contribution ordering, Tool preparation, and MCP preparation below normal Session and Workflow setup adapters.
- [ ] Preserve normal Session live-admission semantics and Workflow source-pinned semantics as separate public behaviors.
- [ ] Update the HLD to remove the special URL normalization and apply-diff binding model and to define the direct Tool and anonymous Workflow boundaries.
