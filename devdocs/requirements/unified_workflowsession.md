# Unified WorkflowSession system

## 1. Objective and architectural philosophy

### 1.1. Objective

WorkflowSession becomes the sole application entry point for durable Session work.

Every application Session has an effective Workflow selection. Ordinary chat uses a built-in Base Workflow. Other Workflows add orchestration without replacing the Session input, conversation, Turn, Tool, App, or output contracts.

BaseSession remains the execution foundation. It owns Session state and coherent model interactions. WorkflowSession owns process selection, admission coordination, routing, and graph execution.

The system contains one Session aggregate, one coherent-turn implementation, and one canonical Store document.

### 1.2. Meaning of the Base Workflow

The Base Workflow defines the minimum useful Session process:

- Accept the standard Session message input.
- Select an Agent through a declared Agent binding.
- Use the Base Agent when the caller has not selected another Agent.
- Apply normal Session configuration and invocation overrides.
- Admit a foreground Base Turn under Agent execution policy.
- Expose the normal conversation, streaming, Tools, waits, Skills, Apps, and controls.
- Complete when the coherent Turn reaches its terminal outcome.

The Base Workflow is an ordinary checked-in Workflow Artifact. Its execution uses the same planning, admission, scheduling, and Base Turn integration as other Workflows.

It is not an empty Artifact that activates hidden chat behavior.

The supplied Base Agent remains the default Agent. Selecting another Agent replaces that binding. It does not automatically combine the selected Agent with the Base Agent.

### 1.3. Session and execution lifetime

A Session is the durable user interaction context.

A selected Workflow determines the process for subsequent submissions. It is not itself an active Execution.

Each new submission creates an Execution. The Base Workflow normally creates one Base Turn in that Execution. Tool-result continuation can create several ModelOperations inside that Turn.

Long-lived processes can retain an Execution across several explicit signals or responses. The ordinary chat process does not require a permanent Workflow message loop.

### 1.4. Responsibility boundaries

| Owner                               | Responsibility                                                                                                                                                          |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| WorkflowSession application service | Complete application API, effective Workflow selection, submission coordination, command routing, and composed read models                                              |
| WorkflowSession graph runtime       | Executions, frames, WorkItems, scheduling, graph waits, resources, graph retries, budgets, and cleanup                                                                  |
| BaseSession                         | Session identity and configuration, conversation semantics, input admission, Turns, ModelOperations, model Tool protocol, continuation, Skills, Apps, and Base controls |
| Workflow Artifact domain            | Declaration grammar, typed binding declarations, composition, static relationships, interfaces, and source planning                                                     |
| Workflow setup                      | Resolve invocation bindings, capture source facts, lower admitted plans, and prepare graph admission                                                                    |
| Shared Session setup                | Prepare and execute Base interactions through domain APIs                                                                                                               |
| Native domains                      | Inference, Attachment, Tool, MCP, Skill, and other native behavior                                                                                                      |
| Canonical Store                     | Owner-preserving persistence, deletion barriers, restoration, indexes, search, and semantic export                                                                      |
| Wails wrapper                       | Transport delegation and event forwarding                                                                                                                               |

The application service is the desired application composition boundary. It is not a compatibility layer for a previous public Session system.

The graph runtime does not gain authority to mutate Base state directly.

## 2. Requirements

### 2.1. Functional preservation and breaking changes

This is a breaking but functionally preserving change.

APIs, names, transport shapes, and development persistence shapes can change where required. Every existing linear-session function must remain fully available through the unified system.

There is no v3 consumer compatibility requirement. The v2 Session APIs will be removed after v3 supports their full functional set.

Tests and code documentation are outside the scope of this proposal.

### 2.2. Mandatory Workflow selection

Every application Session must have an effective selected Workflow.

- Omitted selection resolves to the configured default or the built-in Base Workflow.
- The resolved selection is explicit in Session snapshots.
- An invalid explicit selection returns a clear error.
- Failure of an admitted pinned Workflow does not silently select a different process.
- A Session can change its selected Workflow without changing its identity.

BaseSession remains reusable without Workflow package dependencies. Mandatory Workflow selection is an application composition rule, not a dependency from BaseSession to WorkflowSession.

### 2.3. One execution implementation

All Session model work runs through Base Turns.

WorkflowSession must not implement provider dispatch, model streaming, model-originated Tool batching, Tool-result continuation, Skill sessions, or App lifecycle a second time.

Direct graph work can run without a model Turn.

### 2.4. Uniform interaction contracts

The public submission contract contains:

| Field               | Meaning                                                                                 |
| ------------------- | --------------------------------------------------------------------------------------- |
| `meta`              | Stable command identity and explicitly named expected versions                          |
| `sessionID`         | Canonical Session identity                                                              |
| `input.message`     | Optional shared Base user input, including text, attachments, App context, and metadata |
| `input.data`        | Optional structured Workflow input                                                      |
| `configuration`     | Optional invocation configuration using the Base configuration contract                 |
| `bindings`          | Optional values for Workflow-declared callable bindings                                 |
| `limits`            | Explicit Base Turn and graph limits                                                     |
| `workflowSelection` | Optional explicit selection change admitted with this submission                        |

There is no `normal` versus `workflow` submission format.

`limits` has two explicit scopes:

- `limits.turn` applies to each Base Turn admitted by this submission.
- `limits.execution` narrows the Workflow Artifact execution budget.

The caller cannot widen an Artifact-declared graph limit. A direct-only
submission can use either limit without creating a synthetic Base message.

The Base Workflow accepts ordinary message input without requiring business data. A direct-only Workflow can accept structured data without requiring a message or Agent.

New submissions, Turn continuation, graph signals, and wait responses remain separate command meanings. The service does not infer their meaning from the presence of text.

### 2.5. Uniform results and observations

Commands use one public receipt envelope.

The receipt contains:

- Command identity.
- Accepted or rejected status.
- Duplicate status.
- Relevant Session, Execution, Turn, operation, ToolCall, and wait references.
- Explicit owner-scoped versions.
- Preparation diagnostics and failure details.
- Committed-admission status where admission is asynchronous or incomplete.

Acceptance means durable admission of the stated command. It does not mean successful completion of model or graph work.

Interaction results contain:

- Published conversation message references.
- Optional structured result data.
- Outcome and error facts.
- Source provenance.
- Additive graph references and progress.

Detailed model output, thinking, protocol output, usage, debugger facts, Tools, Skills, Apps, and recovery state remain available through Base-derived projections.

Queries and request-response helpers retain typed results. Uniform interaction contracts do not require a Skill preview, App resource read, and durable submission to return the same payload.

### 2.6. Wails request ownership

The application uses inline Wails request-response calls.

The Wails bridge already creates detached request values. Requests and responses are discarded after the call. The service and setup layers consume those request-owned values without defensive request or response cloning.

Runtime synchronization and durable snapshot boundaries remain responsible for protecting concurrently mutable runtime state. Transport forwarding adds no cloning layer.

Request-owned values can move directly into durable admission and command
state. Copies remain only where a runtime lock is released, a mutable runtime
aggregate is exposed as a snapshot, or a durable checkpoint requires isolation.

After Base admits a foreground message, WorkflowSession removes the copied
prepared-input payload. It retains the origin message identity and exact
post-admission conversation boundary while Workflow start remains pending.

## 3. End-to-end flows

### 3.1. Session creation

`CreateSession` creates a Base Session and establishes its selected Workflow.

The service performs the following sequence:

- Resolve the effective Workflow and its declared binding defaults.
- Prepare Base configuration through shared Session setup.
- Use stable Session and subcommand identities.
- Commit Base Session creation through BaseSession.
- Commit the Workflow selection through WorkflowSession.
- Return a ready Session only after both required facts are durable.

Interrupted creation resumes through the same command identity. A partially initialized Session is not exposed as ready for submission.

Creation does not start an Execution or invoke a Model.

The default Base Workflow can be selected before a Model credential is configured. Execution readiness is checked when model work is admitted.

### 3.2. New submission

`Submit` is the single application command for new Session work.

The admission sequence is:

- Check the caller command identity before current source resolution or attachment capture.
- Reserve stable identities for the Execution, Base message, and required internal commands.
- Capture the selected Workflow binding generation and relevant configuration versions.
- Validate and prepare the shared message input through Base-owned preparation.
- Capture attachment source references into immutable handles.
- Resolve declared callable bindings and prepare the Workflow snapshot.
- Persist the queued Execution, foreground claim where required, and pending Base input-admission intent.
- Admit the prepared conversation input through an idempotent Base command.
- Remove the copied pending input payload after Base admission is accepted or observed.
- Release graph scheduling only after the required Base input and graph intent are durable.

Pending durable input contains admitted semantic content and attachment handles, not mutable attachment source references.

After Base input admission is accepted or observed, pending Workflow state
retains its exact result boundary but not a second message payload.

`PreparedConversationInput` also retains the exact post-admission
conversation boundary. WorkflowSession transfers that boundary to foreground
Base Turn admission. It does not reuse the pre-admission boundary.

BaseSession also derives the selected `interaction.history` projection from
the prepared input, its history policy, and its replacement boundary.
WorkflowSession transfers that Base-derived projection into Workflow
evaluation. It does not independently select conversation history.

An input-admission failure settles the queued Execution without model dispatch.

The current Workflow-to-Base admission pattern is extended for this coordination. No separate interaction aggregate or execution store is introduced.

### 3.3. Conversation input and Workflow evaluation

BaseSession owns the canonical message admitted from `input.message`.

Workflow durable state retains its message reference. Workflow expressions receive an authorized read-only projection through a standard `interaction` context.

- `input` continues to represent Workflow business data.
- `interaction.message` identifies the current admitted message.
- `interaction.history` exposes the selected conversation boundary where declared.
- Configuration and binding facts are captured explicitly.
- Internal graph channels remain separate from the Session conversation.

This avoids embedding a second authoritative conversation inside `ProgramSnapshot.Input`.

Workflow model templates can refer to shared Base message values or references. They must preserve rich message semantics and provenance.

### 3.4. Model and Agent node admission

Every Model or Agent node uses one Base Turn admission contract.

The contract separates:

- Generic execution owner.
- Conversation or transcript scope.
- History selection boundary.
- Current input identity.
- Execution policy.
- Captured invocation facts.
- Base Turn limits.

The Base Workflow selects foreground conversation participation.

Internal graph nodes normally select isolated interaction input.

Workflow persists the intended relationship before Base admission. After acceptance, Workflow retains graph-owned references and provenance, not copied executable transcripts.

### 3.5. Continuation and intervention

A Turn wait does not create another Execution.

Commands for continuation input, manual Tool execution, approval resolution, Tool retry, automation holds, pause, resume, and cancellation target the existing Base Turn.

BaseSession validates each transition and preserves required-result continuation and consumed-result protection.

Workflow observes the resulting authoritative Base state and advances only when its node completion boundary is satisfied.

A graph human-response wait remains graph-owned. Its response does not become Base continuation input unless the Workflow explicitly uses that response in a later Turn.

### 3.6. Completion and publication

Foreground Base Turns update the Session conversation through Base-owned behavior.

Isolated graph Turns retain their private transcripts. The Workflow can publish selected results through a generic Base conversation-publication command.

Publication records:

- Destination conversation.
- Stable publication identity.
- Source Execution, WorkItem, Turn, operation, and message references where applicable.
- Selected semantic content.
- Expected conversation boundary.

Publication does not dispatch a Model or execute a Tool.

Existing Base conversation messages can retain the selected content with source provenance. This is a deliberate conversation projection, not a second model lifecycle.

A publication that retains provider protocol facts must preserve a protocol-complete message group. A semantic summary must not introduce unmatched Tool requests or Tool results into later history.

The same foreground message is not appended again when Workflow settlement observes it.

WorkflowSession persists generic publication obligations before it invokes
BaseSession's idempotent publication command. A transport failure retries the
same Base command identity after recovery. A rejected exact conversation
boundary settles the obligation as failed. A declarative Workflow source
operation for publication is still separate work; the durable graph command is
available now for Runtime-owned publication policy.

### 3.7. Workflow and Agent selection changes

`SelectWorkflow` changes the process for future admissions.

- The new selection receives a distinct binding generation.
- Existing Executions retain their captured Workflow and bindings.
- Existing Turns retain their current ownership and protocol obligations.
- The Session conversation remains available.
- Workflow-local state is not automatically converted into another Workflow's state.
- Trigger registrations retain their admitted Workflow identity until explicitly changed.

Agent selection uses the same future-admission rule through a declared Agent binding.

A Workflow can expose an Agent binding, fix an Agent target, or expose several independently named bindings. A Session Agent selection affects only its declared destination.

### 3.8. Switching while work is active

Selection can change while an Execution is active. New foreground execution still follows foreground admission rules.

For an immediate change:

- The user requests cancellation of current foreground work.
- Base Turns and required graph cleanup settle.
- The next submission uses the new selection.

Independent background Executions can remain active under their original bindings.

Their later results do not enter the foreground conversation without an explicit publication policy and a valid conversation boundary.

No command reparents an in-flight provider operation or unresolved ToolCall to a new Workflow.

An explicit Base Turn retry can reuse a previously admitted foreground user
message without replacing its historical `ModelOperationID` or hydrated provider
facts. BaseSession reconstructs this retry from the prior authoritative Turn;
WorkflowSession retains and submits only the source Turn identity. The retry
stores its own operation current and appends only its new assistant outcome.
Each retry receives a fresh Base Turn identity and deterministic Base command
identity. Once a source Turn exists, WorkflowSession discards the original
admission payload and does not retain a second executable transcript or
captured invocation.

### 3.9. Edit and resend

`EditAndResend` preserves the current linear behavior through two coordinated owners.

BaseSession:

- Validates the replacement user message.
- Selects the preceding conversation boundary.
- Applies explicit Tool-result carry-forward rules.
- Admits the replacement input.
- Preserves historical Turns and immutable operation facts.

WorkflowSession:

- Admits a new Execution for the replacement submission.
- Uses the current selected Workflow unless the request explicitly selects another one.
- Links the new submission to its replaced conversation position.
- Records the replaced Workflow Execution identity when the replaced message
  originated from a Workflow Execution.
- Preserves earlier Execution history.

Editing conversation history does not undo external effects or rerun previous graph operations.

Late publication from work based on the replaced boundary must be rejected or retained as unpublished output. It must not silently append to the revised foreground conversation.

### 3.10. Deletion and recovery

Deletion is coordinated by the application service.

- Persist a closing barrier against new submissions, graph starts, trigger delivery, and publication.
- Disable or stop Session trigger admission.
- Cancel active owned Executions and Turns.
- Complete required bounded cleanup and settlement.
- Invoke BaseSession's canonical deletion command.
- Remove process-local graph views after the Base tombstone commits.

BaseSession remains the only canonical deletion authority.

Recovery restores Base state before graph reconciliation. Pending input admission, Turn admission, control delivery, selection initialization, and publication resume with stable identities.

Recovery reattaches accepted work rather than repeating it.

WorkflowSession persists a closing barrier before it disables trigger
delivery, cancels owned Executions, and waits for Base Turn settlement. It then
uses a deterministic Base deletion command identity. The existing Base Wails
wrapper remains temporarily available, but the unified deletion path is the
only path that coordinates graph cleanup.

## 4. Linear chat functionality support

### 4.1. Base Workflow definition

The proposed built-in Artifact is `base`, with a display name such as `Base Workflow`.

Its process consists of one Agent-policy interaction.

| Property         | Required behavior                                                            |
| ---------------- | ---------------------------------------------------------------------------- |
| Message input    | Standard Base user input                                                     |
| Structured input | Optional; not required for ordinary chat                                     |
| Agent binding    | Named primary Agent binding                                                  |
| Default Agent    | Built-in `base` Agent                                                        |
| Agent override   | Any available Agent selected through that binding                            |
| Model selection  | Explicit invocation Model, then Session Model, then Agent Model contribution |
| History          | Normal Base conversation history policy                                      |
| Conversation     | Foreground participation                                                     |
| Completion       | Coherent Base Turn completion                                                |
| Output           | Normal rich conversation projection and Turn references                      |
| Retry            | No additional automatic whole-Turn retry unless explicitly configured        |
| Limits           | Existing Base Turn defaults and explicit caller limits                       |

The Artifact adds no business-specific instructions or mandatory Tools.

The built-in installation uses `internal/artifactbuiltin/workflows/core-workflows/base/workflow.yaml`.

### 4.2. Foreground ownership

One foreground Execution owns admission to the main conversation at a time.

This claim covers graph intervals before, between, and after Base Turns. A graph can be active while no Turn is active, so a Turn-only check is insufficient.

BaseSession separately enforces one active writer Turn for the selected conversation scope.

Isolated graph Turns can run concurrently when graph policy permits.

Ownership and transcript scope are independent. A Workflow-owned Turn can participate in the main conversation without becoming a normal unowned Turn.

### 4.3. Preserved behavior

The Base Workflow must preserve:

- Session creation, naming, configuration, listing, search, reading, export, and deletion.
- Multiple historical Turns.
- Ordinary conversation history selection.
- Agent and Model selection.
- Instructions and instruction Artifact overrides.
- Workspace context and selection overrides.
- Tool selection, arguments, and automatic-execution settings.
- Enabled Skills, active Skills, and instruction-mode Skills.
- MCP instructions, Tool exposure, resources, templates, prompts, and policy constraints.
- Text, attachment handles, attachment capture, and historical replay.
- Approved App context.
- Text streaming and thinking streaming.
- Rich provider protocol output.
- Usage, preparation diagnostics, and debugger details.
- Manual Tool execution and explicit continuation.
- Tool retry, skip, and complete-as-error.
- Automation holds.
- Turn pause, resume, and cancellation.
- Recovery review.
- Edit-and-resend and explicit Tool-result carry-forward.
- Skill template preparation and instruction preview.
- App views, App Tool execution, App resource reads, and context staging.

These functions remain Base-owned. Workflow hosting changes how a Turn is admitted and observed, not the internal meaning of its controls.

### 4.4. Configuration capture

Session configuration remains user intent. Operation preparation remains immutable execution evidence.

The Base Workflow resolves current configuration for each new submission. Existing operations are not rebuilt when Session defaults change.

Explicit continuation configuration applies to the next operation at the valid Base boundary. It must refresh the affected captured contribution facts without retaining stale Tool choices from an earlier configuration.

Contribution preparation preserves source identity, ordering, inclusion decisions, and diagnostics. Flattening Agent or Workspace contributions must not remove the provenance required by the current resolution UI.

An explicit direct-only submission configuration uses the BaseSession
configuration-preparation path before Workflow planning. A foreground
submission uses the same prepared configuration fact returned with its
prepared conversation input.

Captured Workflow invocation facts are operation-scoped. A continuation with
explicit configuration starts from that configuration and does not retain the
previous operation's captured Tool choices. A continuation without explicit
configuration can reuse the immutable capture of its preceding operation.

## 5. Complex Workflow functionality support

### 5.1. Shared interaction boundary

Complex Workflows use the same submission envelope, Base input values, attachment handles, result envelope, and control surface.

Additional capabilities include:

- Several Model or Agent nodes.
- Isolated parallel interactions.
- Structured selection and iteration.
- Nested Workflows.
- Channels and events.
- Human responses and timers.
- Started child work and explicit ownership.
- Resource limits and leases.
- Graph retries.
- Reconciliation and compensation.
- Triggers and schedules.

These capabilities add graph facts. They do not replace the Base interaction contract.

### 5.2. Conversation participation

A Workflow declares how it uses the Session conversation.

- A foreground interaction can use the normal Session history and publish directly through Base.
- Internal interactions use explicit isolated input.
- Selected internal results can be published with provenance.
- Structured results can be returned without inventing assistant text.
- No-output Workflows can complete without publishing a message.

Every foreground model admission identifies its current Base input and history boundary. Graph-generated internal messages remain isolated unless explicitly admitted or published.

### 5.3. Callable binding slots

The Workflow language gains typed callable binding declarations.

A binding declaration specifies:

- Binding name.
- Target family.
- Default source reference, if supplied.
- Required callable interface.
- Whether caller replacement is permitted.
- Any declared selection constraints.

A target can refer to a declared binding instead of only a fixed reference.

Planning resolves supplied binding selections and defaults before producing the executable closure. The closure contains the actual selected Artifacts and pins.

The Base Workflow exposes a primary Agent binding with the Base Agent as its default.

This capability does not permit a graph expression to introduce an unplanned Artifact target during execution.

Callable bindings support Agent, Model, direct Tool, MCP Tool, and nested
Workflow targets. For an MCP Tool binding, the declaration default retains
the MCP Tool name and a caller replacement selects the MCP Server Artifact.
Provider-managed Tools remain Model interaction facts and are admitted through
their owning Base Turn.

### 5.4. Target and Model precedence

Precedence follows the target contract.

| Target form           | Selection rule                                                                               |
| --------------------- | -------------------------------------------------------------------------------------------- |
| Fixed Model           | The target Model is authoritative                                                            |
| Fixed Agent           | The target Agent is authoritative; an exposed Model override can supply or replace its Model |
| Agent binding         | The admitted binding determines the Agent; normal exposed Model precedence applies           |
| Several graph Agents  | Each target or binding retains its own identity                                              |
| Provider-managed Tool | Its owning Model interaction remains explicit                                                |

The current unconditional removal of both inherited Model and Agent selectors is replaced with these target-specific rules.

A minimal Agent with no Model member is valid when an effective Model is supplied by the exposed Session or invocation configuration.

### 5.5. Direct Tools and specialized domains

Direct graph Go and MCP Tools remain WorkItems without artificial model Turns.

Model-originated Tools remain Base ToolCalls. Base-managed dispatch remains their single dispatch authority.

Provider SDK Tools remain provider-managed inside ModelOperations. Skill Tools remain inside Base Turn Skill sessions. MCP App Tools remain App-scoped.

User direct Tool requests remain session-free request-response operations with their existing process-private approval handling and retention policy.

Workflow selection is compulsory for durable Session interaction. It does not require URL normalization, Skill preview, or user direct Tool execution to create an Execution.

### 5.6. Controls and graph limits

Control scope remains explicit.

| Control                  | Meaning                                                               |
| ------------------------ | --------------------------------------------------------------------- |
| Pause Turn               | Apply Base Turn pause semantics                                       |
| Pause Execution          | Stop new graph admission and scheduling; active Turns continue        |
| Cancel Turn              | Cancel the coherent interaction and let the graph observe its outcome |
| Cancel Execution         | Stop graph work, cancel owned Turns, and run required cleanup         |
| Retry ToolCall           | Retry eligible unconsumed Base Tool work                              |
| Retry WorkItem           | Start a new graph attempt under graph lifecycle rules                 |
| Change selected Workflow | Affect future admissions                                              |

Uniform public input does not imply support for native model input ports. Current model-node input-port restrictions remain explicit until a separate capability is implemented.

Monetary budgets retain their current requirement for a setup-owned meter.

## 6. Current Session API support and replacement

### 6.1. Public application surface

One WorkflowSession Wails service exposes the complete Session API.

The current Base runtime remains an internal dependency. Its public Wails Session entry points are removed after their functions are available through the unified service.

No legacy method aliases are required.

Until Wails transport consolidation is complete, the dedicated SessionStore
wrapper exposes canonical list, read, search, projection, and export APIs.
Runtime setup does not import or own SessionStore implementations.

During the transport transition, the WorkflowSession Wails wrapper exposes
the complete unified command surface, including Base-owned controls and
request-response helpers. The legacy BaseSession wrapper remains registered
until the final transport replacement removes the duplicate surface.

### 6.2. API mapping

| Current API                                     | Unified application API or behavior                        | Functional owner                                         |
| ----------------------------------------------- | ---------------------------------------------------------- | -------------------------------------------------------- |
| `CreateSession`                                 | `CreateSession`, including effective Workflow selection    | Service coordination, Base lifecycle, Workflow selection |
| `RenameSession`                                 | Same function                                              | Base                                                     |
| `UpdateSessionConfiguration`                    | Same function for Base configuration                       | Base                                                     |
| No current equivalent                           | `SelectWorkflow` and declared binding updates              | Workflow                                                 |
| `StartTurn`                                     | `Submit` under the selected Workflow                       | Workflow admission, Base execution                       |
| `StartWorkflow`                                 | `Submit` using standard message and structured-data input  | Workflow                                                 |
| `UpdateContinuationInput`                       | Same function with explicit Turn target                    | Base                                                     |
| `ContinueTurn`                                  | Same function                                              | Base                                                     |
| `ExecuteCalls`                                  | Same function                                              | Base                                                     |
| `RetryCall`                                     | Same function                                              | Base                                                     |
| `SkipCall`                                      | Same function                                              | Base                                                     |
| `CompleteCallAsError`                           | Same function                                              | Base                                                     |
| Base `ResolveWait`                              | Resolve a Turn-owned wait through an explicit owner target | Base                                                     |
| `SetAutomationHold`                             | Same function                                              | Base                                                     |
| `PauseTurn`, `ResumeTurn`, `CancelTurn`         | Same functions                                             | Base                                                     |
| `EditAndResend`                                 | Conversation replacement plus a new Workflow admission     | Base and Workflow                                        |
| `PrepareUserMessageSkillTemplate`               | Same request-response capability                           | Shared Session setup                                     |
| `PreviewInstructionSkill`                       | Same request-response capability                           | Shared Session setup                                     |
| `OpenAppView`                                   | Same function with original Turn and App identities        | Base                                                     |
| `ExecuteAppTool`                                | Same function                                              | Base and MCP                                             |
| `StageAppContext`                               | Same function                                              | Base and MCP                                             |
| `ReadAppResource`                               | Same request-response capability                           | Base authorization and MCP                               |
| `ExecuteDirectTool`                             | Same session-free capability                               | Shared direct Tool path                                  |
| `ResolveDirectToolWait`                         | Same session-free capability                               | Shared direct Tool path                                  |
| `GetSessionSnapshot`                            | Composed Session snapshot                                  | Service read model                                       |
| `GetTurnSnapshot`                               | Full Base Turn snapshot with additive graph provenance     | Base read model                                          |
| Runtime `ListSessions` and Store `ListSessions` | One paginated application listing                          | Canonical Store                                          |
| Store `ReadSession`                             | Canonical composed Session read                            | Canonical Store                                          |
| Store `ReadConversation`                        | Shared conversation projection                             | Base projection                                          |
| Store `ReadTurn`, `ListTurns`                   | Full Turn inspection and listing                           | Base projection                                          |
| Store `SearchSessions`                          | Search published conversation and graph-visible facts      | Canonical Store                                          |
| Store `ExportSession`                           | Complete semantic Session export                           | Canonical Store                                          |
| `DeleteSession`                                 | Coordinated close, settlement, and canonical deletion      | Service, Workflow, and Base                              |

A command that targets a Base entity does not become a graph command merely because it is exposed through WorkflowSession.

The unified `GetTurnSnapshot` result contains the complete Base Turn snapshot
and additive Workflow provenance for every owning Execution, WorkItem, and
historical graph Attempt.

### 6.3. BaseSession enhancements

BaseSession requires the following extensions:

- Generic conversation-input admission without automatic model dispatch.
- Admission of a prepared foreground Turn owned by an external orchestrator.
- Conversation-scoped active-writer checks independent of owner category.
- Reuse of an already admitted current message without duplicate insertion.
- Explicit history boundaries suitable for delayed graph admission.
- Source-Turn retry admission that reconstructs external Turn facts internally.
- Generic idempotent publication of selected results.
- Conversation replacement that can be coordinated with later Workflow admission.
- Reliable command commit results.
- Preservation of all existing Turn, Tool, Skill, App, and recovery behavior.

Normal and external admission entry points can share one internal implementation. Foreground and isolated history policies remain explicit because they have different behavior.

BaseSession must not import Workflow types.

## 7. WorkflowSession enhancements

### 7.1. Application service

Extend the setup-owned composition below Wails into a complete WorkflowSession application service.

The service composes:

- Base lifecycle and interaction commands.
- Graph commands.
- Workflow planning and admission.
- Default Workflow selection.
- Declared invocation bindings.
- Composed live read models and event forwarding.

Canonical Store query, projection, search, and export operations remain owned
by the dedicated SessionStore wrapper during transport transition. The setup
service depends only on BaseSession, WorkflowSession, and Workflow admission
contracts.

The existing `WorkflowCommandService` is a suitable starting point. The graph runtime remains focused on graph state machines.

### 7.2. Durable state

Workflow state adds:

- Current Workflow selection and binding generation.
- Declared binding values.
- Initialization and closing barriers.
- Foreground Execution ownership.
- Pending input-admission and publication obligations where required.

These facts belong in the existing Workflow extension.

Base configuration, conversation, Turns, Tools, Apps, and model history remain stored once under Base ownership.

Each Execution retains its admitted Workflow identity, binding generation, invocation facts, and input references. Selection changes do not mutate historical Executions.

### 7.3. Workflow source and planning

Extend the Workflow domain and lowering path for:

- Typed callable binding declarations.
- Targets supplied through those bindings.
- Binding-aware closure resolution.
- The standard `interaction` expression context.
- Rich Base message references in model invocation templates.
- Explicit foreground or isolated conversation policy.
- Explicit result-publication declarations where needed.

The Base Workflow uses these ordinary capabilities. It requires no special interpreter or source-name check.

Static source validity remains Workflow-domain-owned. Runtime setup resolves current selections and capabilities. Runtime executes admitted values.

### 7.4. Existing graph API mapping

| Current Workflow API                                   | Unified behavior                                        |
| ------------------------------------------------------ | ------------------------------------------------------- |
| `StartWorkflow`                                        | New execution admission through `Submit`                |
| `RegisterWorkflowTriggers`                             | Retained, with explicit Workflow and binding capture    |
| `SetTriggerRegistrationState`                          | Retained                                                |
| `AcceptTriggerEvent`                                   | Retained                                                |
| `SignalExecution`                                      | Retained for explicit delivery to an existing Execution |
| `ExecuteWorkItems`                                     | Retained                                                |
| `PauseExecution`, `ResumeExecution`, `CancelExecution` | Retained with unchanged graph scope                     |
| Workflow `ResolveWait`                                 | Retained through an explicit graph-wait target          |
| `Workflow`                                             | Graph detail within the composed read surface           |
| `Execution`, `ListExecutions`                          | Retained                                                |
| `ExportWorkflowState`                                  | Replaced by complete semantic Session export            |
| No exposed manual WorkItem retry                       | Add an explicit command where graph retry is required   |

Turn wait resolution and graph wait resolution can share a public command envelope with a tagged owner target. They retain different runtime handlers and validation.

### 7.5. Versions, receipts, and command identity

Public contracts use unambiguous fields such as:

- `expectedBaseRevision`.
- `expectedWorkflowRevision`.
- `expectedTurnRevision`.
- `expectedExecutionRevision`.
- `expectedBindingGeneration`.
- An explicit conversation boundary where required.

Base and Workflow revisions are never merged into one numeric maximum.

Commands check only the versions relevant to their semantics. Unrelated streaming must not invalidate a stable isolated admission.

Internal subcommands use deterministic identities derived from the public command and operation kind.

Duplicate lookup occurs before source reads and preparation. Duplicate admission returns the previously accepted relationship rather than preparing a different request from current defaults.

### 7.6. Projections, events, search, and export

The Session snapshot contains:

- Base Session information and configuration.
- Selected Workflow and exposed bindings.
- Conversation projection.
- Turn references and detailed Turn access.
- Active foreground Execution.
- Additive graph summaries, waits, and outcomes.
- Independent owner versions and event cursors.

Base and graph events use one public notification envelope with an explicit owner.

Detailed Base streaming events remain available. The graph text-port projection is not the frontend's replacement for Base text, thinking, Tool, App, or preparation events.

Events are notifications. Authoritative snapshots repair missed notifications. Graph reconciliation must also recover missed Base settlement independently of frontend delivery.

Search indexes published conversation messages and intended graph-visible information. Private internal transcripts do not become searchable conversation content merely because they share a Session.

Export uses the existing complete semantic export boundary and preserves both Base and Workflow facts.

### 7.7. Persistence and integration corrections

The unified path must preserve commit-before-dispatch and owner-preserving Store writes.

Required corrections include:

- Return actual checkpoint commitment through Base command results.
- Distinguish semantic commitment from derived-index failure.
- Forward Base Turn limits through graph admission.
- Account Model usage only when authoritative, or apply idempotent usage updates.
- Record actual usage above a graph limit before cancellation.
- Retain cancellation obligations until the referenced Base work settles.
- Preserve resource ownership for active Base Turns during recovery.
- Prevent cleanup expiry from abandoning an active Base Turn or undelivered cancellation obligation.
- Keep pending publication recoverable and idempotent.
- Preserve source preparation diagnostics through captured invocation lowering.

No new Session store, anonymous Workflow host, or direct Tool execution store is required.

### 7.8. Application composition

Application startup installs and exposes the Base Workflow through the existing Artifact composition system.

Required composition changes include:

- Built-in Workflow package compilation, generated-catalog loading, and
  protected topology installation.
- Catalog access and default Workflow selection.
- Binding-aware planning.
- Construction of the unified Session service.
- Internal construction of Base and graph runtimes.
- Canonical checkpoint synchronization below the transport layer.
- One Wails Session binding and event-forwarding surface.

Before that final binding consolidation, SessionStore APIs remain exposed from
their dedicated wrapper and are not dependencies of agentruntime setup.

Shutdown closes graph scheduling and active Base interactions before dependent domain services and the Store.

## 8. Implementation task list

Checked items identify implementation authored in the delivered patch set.
Application and executable verification remain separate completion states.

- [x] Define the common application submission, receipt, result, target, and version contracts.
- [x] Add typed callable binding declarations and binding-aware Workflow planning.
- [x] Add Model and Agent callable binding declarations, default bindings, caller replacement selection, and binding-aware planning.
- [x] Extend callable binding replacement to direct Tool, MCP Tool, provider-managed Tool, and nested Workflow targets.
- [x] Define Base foreground participation, conversation-input admission, exact history boundaries, and semantic publication contracts.
- [x] Define durable selected Workflow, binding generation, foreground Execution ownership, and Execution-origin state.
- [x] Define durable initialization and closing barriers.
- [x] Persist a Base-neutral initialization intent in the Base create command,
      reconstruct the Workflow initialization obligation from that intent during
      recovery, and expose initialization separately from ready Session state.
- [x] Add typed available, initializing, closing, deleted, and unavailable
      unified Session read outcomes.
- [x] Add durable close phase, progress, failure, retryability, retry-command,
      and update facts.
- [x] Add result-oriented publication that derives semantic output in
      WorkflowSession and preserves result-derived user-message provenance.
- [x] Add request preparation that captures attachments without model dispatch.
- [x] Add prepared conversation-input admission with stable message identity.
- [x] Reuse admitted foreground input when an external owner admits its Base Turn.
- [x] Derive Workflow interaction history from BaseSession prepared-input history selection and replacement behavior.
- [x] Move external Base Turn retry reconstruction into BaseSession and retain only source Turn identity in Workflow retry state.
- [x] Enforce one active foreground writer independently of owner category.
- [x] Preserve isolated interaction admission for independent graph nodes.
- [x] Retain an explicit Session or invocation Model for Agent contribution preparation.
- [x] Keep a fixed Model target authoritative through explicit contribution preparation.
- [x] Add shared Base messages to Workflow message capture, including identity, App context, metadata, Tool results, and provider protocol facts.
- [x] Preserve captured contribution ordering and owner provenance through invocation lowering.
- [x] Add a source-preparation diagnostic contract where setup can emit diagnostics before invocation lowering.
- [x] Refresh captured contribution facts correctly when continuation configuration changes.
- [x] Keep Agent requirement admission independent of an Agent-owned Model;
      require an effective Model only at an admitted Model, Agent, or
      provider-managed Tool interaction boundary.
- [x] Project captured Base contribution inclusion, exclusion, source owner,
      context eligibility, attachment eligibility, capability facts, and
      correction selectors into `WorkflowPreparationSummary` without creating
      a second Base interaction or capturing request-owned attachment sources
      during preview.
- [x] Add idempotent semantic conversation publication with source references and an exact conversation boundary.
- [x] Add prepared conversation replacement and authoritative Tool-result carry-forward.
- [x] Increment conversation epoch on history replacement to invalidate stale publication.
- [x] Propagate Base command checkpoint failure to command callers.
- [x] Retain blocked Base effects and retry their commits before dispatch.
- [x] Re-establish checkpoint visibility before returning an accepted duplicate Base command.
- [x] Implement the setup-owned WorkflowSession application service.
- [ ] Wire the application service as the sole Wails Session transport surface.
- [x] Add recoverable submission coordination, durable pending input transfer, and recovery replay after process interruption.
- [x] Persist foreground submission ownership before Base conversation input admission.
- [x] Retry pending Base input admission and internal Workflow start from durable submission state.
- [x] Remove copied pending input content after Base admission while retaining the admitted message identity and exact post-admission boundary.
- [x] Preserve selected Workflow origin and binding generation while a pending submission starts.
- [x] Add stable submission subcommand identities for Base creation, input admission, and Workflow selection.
- [x] Add foreground Execution claims and reject concurrent foreground submission.
- [x] Add the built-in Base Workflow Artifact.
- [x] Add Workflow built-in package compilation, catalog installer integration, and protected topology installation.
- [x] Add application default Workflow selection for new unified Session creation.
- [x] Supply an installed-Workflow catalog implementation to
      `WorkflowSessionParams.Catalog`. Workflow discovery enumerates installed
      Workflow Artifacts across application Roots rather than only the
      configured default Workflow.
- [x] Generate and commit the canonical `workflowcatalog/catalog_generated.json` payload from the source compiler.
- [x] Implement selected Workflow changes for future admissions.
- [x] Implement Model and Agent binding changes for future admissions.
- [x] Restrict implicit Session Agent configuration to the configured default
      Workflow Agent binding. Other Workflow Agent destinations require an
      explicit named binding selection.
- [x] Expose mapped Base command and request-response helpers through the application service.
- [x] Expose graph controls with explicit entity and wait ownership through the application service.
- [x] Expose mapped Base controls and graph controls from the WorkflowSession Wails wrapper while retaining the BaseSession wrapper during transport transition.
- [x] Add explicit manual graph WorkItem retry for eligible Tool and Base Turn work.
- [x] Prepare direct-only invocation configuration through BaseSession before Workflow lowering.
- [x] Compose Base and Workflow snapshots through the application service.
- [x] Remove redundant request-owned cloning from unified selection, submission, Base input, continuation, and App admission paths.
- [x] Remove command-only attachment source references from Base snapshot cloning and move request-owned canonical values directly into Workflow setup and Go Tool dispatch.
- [x] Keep agentruntime setup independent from SessionStore and expose canonical Store APIs through the dedicated SessionStore wrapper.
- [x] Compose unified event envelopes and composed snapshots through the application service; expose paginated listing, search, projection, and semantic export through the dedicated Store wrapper.
- [x] Add Base Turn graph provenance to the unified Turn snapshot without copying Base Turn state.
- [x] Route edit-and-resend through unified submission, prepared conversation replacement, and Workflow Execution origin capture.
- [x] Add sparse destination-scoped set and clear semantics for callable
      binding selections and statically selected call destinations, including
      Model or Agent invocation configuration, direct Tool arguments, and direct
      Tool automatic-execution settings.
- [x] Extend destination target replacement to dynamic target-set call
      destinations while preserving source target-set constraints through durable
      source-member to prepared-target mappings.
- [x] Apply direct Tool arguments and automatic-execution settings only to
      direct Tool destinations. Reject invocation configuration on direct
      destinations, direct settings on Model or Agent destinations, and
      binding destinations with non-target settings.
- [x] Add persistent destination-specific Session preferences and preserve
      them separately from one-execution destination overrides.
- [x] Add declared Workflow attachment destinations with cardinality,
      accepted-mode, immutable-handle, and `workflowData` interaction contracts.
- [x] Capture accepted invocation configuration, destination overrides,
      caller limits, Workflow display facts, and replacement facts on each
      Execution origin.
- [x] Add safe Execution presentation, result presence, direct-result media,
      typed progress, WorkItem-to-Turn links, publication state, and stable
      timestamp-plus-identity occurrence ordering facts.
- [x] Add backend-owned action descriptors and explicit local-only authority facts.
- [x] Add typed Base-wait to Workflow Execution and WorkItem ownership relations.
- [x] Add trigger registration creation, replacement, removal, listing, detail, and captured invocation projection contracts.
- [x] Persist semantic command commitment and derived-index repair state in
      BaseSession and WorkflowSession command receipts.
- [x] Refresh unified Base and Workflow command receipts from owner command
      ledgers before they are returned. `committed` and
      `derivedIndexPending` now describe the authoritative checkpoint state.
- [x] Return a non-accepted unified receipt for valid command requests that
      fail during Workflow, Base configuration, attachment, or invocation
      preparation before durable admission.
- [x] Add explicit root Workflow result-media declarations and project only
      declared direct Tool media as final-result media.
- [x] Prepare Model and Agent trigger invocations during trigger registration,
      carry captured Turn limits into trigger programs, and apply captured
      execution-budget narrowing when a trigger creates an Execution.
- [x] Exclude audit-only Workflow activity and isolated Base Turn Tool activity
      from semantic Session search indexing.
- [x] Preserve historical Workflow Execution provenance as a first-class replacement relation.
- [x] Coordinate closing barriers, triggers, cancellation, bounded cleanup, canonical deletion, and recovery.
- [x] Add durable graph publication obligations and recoverable publication delivery.
- [x] Carry public Submit Base Turn limits through nested invocation templates, capture, graph admission, dispatch, and retry reconstruction.
- [x] Persist and apply public Submit execution-budget narrowing during durable Workflow admission.
- [x] Defer Model usage accounting until usage is observed or the ModelOperation is terminal.
- [x] Apply idempotent incremental Model usage updates.
- [x] Record observed usage above graph limits before requesting cancellation.
- [x] Preserve resource leases held by admitted active Base Turns during recovery.
- [x] Retain Base Turn cancellation and settlement obligations when graph cleanup expires.
- [x] Keep closing Sessions in settlement until submissions, Executions,
      publications, and Base Turns are terminal.
- [x] Expose `inputSchema: false` as an unavailable Workflow entry input while
      preserving message-only behavior for `inputSchema: true`.
- [x] Add periodic authoritative Base reconciliation for missed notifications.
- [x] Release graph mutexes on closed, missing-owner, and stale-admission response paths.
- [x] Allocate a fresh Base Turn reference for each retry and use BaseSession source-Turn reconstruction after the initial admission.
- [x] Clear original Base admission facts after source-Turn transfer and preserve conversation handoff ownership without aliasing its prior owner.
- [x] Rename browser-visible raw graph command and receipt revision fields to
      `expectedWorkflowRevision` and `workflowRevision`.
- [x] Return the unified Session receipt envelope for browser-visible
      Execution-result publication.
- [ ] Replace split Wails Session surfaces with the unified service after retirement of the retained BaseSession Wails wrapper is approved.
- [ ] Remove superseded public Session entry points and redundant orchestration behavior after the transport consolidation.
- [ ] Remove the v2 Session APIs after the complete v3 functional set is available.
- [ ] Apply formatting, compile affected packages, and reconcile all resulting integration findings.
