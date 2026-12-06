# Prompt 2: Create the proposal for full V2 retirement and direct V3 frontend migration

````text
This is a proposal and architecture session. It is not an implementation session.

No tools are available. Inspect only the attached current repository code, current requirement documents, and any verification report supplied with this prompt.

Do not claim that you modified files, ran commands, compiled code, executed tests, or validated runtime behavior.

Do not output implementation diffs. Do not output a partial implementation. Produce a complete code-level refactoring proposal for the remaining work.

The current repository has already attempted these changes:

- Store consolidation into one canonical Store.
- V2 projection and persistence behavior inside `sessionstorev3`.
- `basesession` and `workflowsession` package separation.
- Continued V2 frontend behavior through a thin adapter.
- Continued V3 backend initialization.
- Relaxed runtime Tool retry policy.
- Removal of the old `sessionv3` package path and `sessionv3runtime` setup path.

Do not assume these changes are correct. Derive the actual current state from supplied source code and from any attached verification report.

## Goal

Create the proposal for completing the remaining migration:

```text
V2 frontend and V2 API behavior
-> direct BaseSession and WorkflowSession frontend/API behavior
-> remove V2 adapter, V2 transport contracts, V2 Store projections, and V2 runtime code
````

The final state must have:

- One canonical persisted Session aggregate.
- One Store.
- BaseSession as the normal chat runtime.
- WorkflowSession as the advanced workflow runtime.
- No V2 runtime.
- No V2 Wails wrapper.
- No V2 Store read facade.
- No V2 Session or Run transport types.
- No legacy V2 document support.
- No direct capability selection.
- No duplicate normal-session business logic.
- No duplicate base types.
- No V2-only compatibility metadata left in the canonical schema.
- V3 frontend APIs that use BaseSession for normal chat and WorkflowSession for workflows.

## Current product rules to preserve

The final migration must preserve these semantic requirements unless the source code proves they no longer exist:

- Normal Session behavior is serial:
  - one active normal turn per Session
  - no overlapping normal model turn
  - a turn may include multiple sequential model and Tool operations
- Advanced workflow behavior is separate from normal Session behavior.
- Search semantics may change.
- No migration of old legacy V2 documents is needed.
- No import or export support for old legacy V2 documents is needed.
- Direct Tool capability selection is intentionally removed.
- App-initiated Tool execution is not the same as direct Tool capability selection and must not be removed accidentally.
- Runtime retry should remain tolerant:
  - manual retry for failed, blocked, uncertain, and completed non-success Tool work
  - no retry refusal solely because of effect replay safety, uncertainty, or non-idempotent effect kind
  - lifecycle integrity remains enforced
  - MCP, Tool, Artifact, and admission safety remain domain-owned
- Detailed events, streamed text, streamed thinking, provider usage, protocol output, debugger output, Tool state, wait state, Skill behavior, attachment behavior, and App behavior are product capabilities.
- Domain packages remain capability-oriented and opaque to Session concerns.

## Required investigation

Inspect the actual code and identify:

- The current V2 frontend and Wails method surface.
- The current V2 adapter surface.
- The current BaseSession normal API surface.
- The current WorkflowSession API surface.
- Existing V2 transport types and all internal consumers.
- Existing V2 Store facade methods and all consumers.
- Existing V2 event names and event consumers.
- Existing V2 response shapes that frontend code uses.
- Existing V3 wrapper methods and frontend consumers, if frontend source is attached.
- Any remaining V2 package dependencies in setup, Store, wrappers, or domain code.
- Any current canonical schema fields used only by V2 projection.
- Any BaseSession or WorkflowSession API gaps that block frontend migration.
- Any behavior that cannot be retained without a deliberate breaking API decision.

If frontend code is not attached, explicitly state that frontend-specific migration completeness is not verifiable and list the exact frontend files or generated binding files needed.

## Required output format

Use plain Markdown with these exact top-level sections:

```text
# Executive conclusion
# Current-state code map
# V2 retirement target architecture
# V2 capability disposition matrix
# Frontend and Wails API migration map
# Store and schema cleanup plan
# Event, stream, usage, and projection migration
# BaseSession completion work
# WorkflowSession completion work
# Domain-boundary constraints
# Retry and safety-boundary constraints
# Concrete implementation sequence
# Exact source moves and deletions
# Compatibility decisions that can be removed
# Risks and required decisions
# Missing evidence
```

Separate observed facts from recommendations.

For every material conclusion, cite:

```text
file path
symbol or nearby identifier
observed behavior
```

## Required proposal content

### A. Current-state code map

Map actual ownership for:

- `internal/agentruntime-go/session`
- `internal/agentruntime-go/basesession`
- `internal/agentruntime-go/workflowsession`
- `internal/sessionstorev3`
- `cmd/agentgo` wrappers and application composition
- Base setup packages
- Workflow setup packages
- frontend or generated bindings if supplied

Identify residual V2 ownership that must be removed.

### B. V2 capability disposition matrix

Create a complete matrix for every meaningful V2 capability.

For each capability, state:

- Current V2 transport/API.
- Current BaseSession or WorkflowSession equivalent.
- Final target API.
- Preserve, translate temporarily, replace, intentionally remove, or delete.
- Required source changes.
- Compatibility risk.

Include at least:

- Session create, rename, defaults/configuration, delete.
- Session list, search, conversation read, export.
- Session snapshot and turn snapshot.
- Start Run or submit message.
- Turn IDs, revisions, limits, usage, outcomes.
- Continuation input and continuation.
- Tool execution, retry, skip, error completion.
- Provider-managed Tools.
- waits and wait resolution.
- pause, resume, cancel, automation.
- model streaming text and thinking.
- provider usage.
- protocol output and debugger data.
- attachments.
- Skill templates and instruction preview.
- Skill Tool execution.
- MCP Tool execution and approval.
- App view, App Tool, App context, and App resource.
- event subscriptions.
- direct capability selection.
- edit-and-resend.
- workflow commands and projections.

### C. Frontend and Wails API migration map

Propose the direct replacement of V2 Wails methods with BaseSession and WorkflowSession methods.

Include:

- Method name mapping.
- Request type mapping.
- Response type mapping.
- Event name and payload mapping.
- Snapshot and projection mapping.
- Error and command receipt mapping.
- How turn identity replaces V2 Run identity.
- How frontend stream and usage displays continue to work.
- Which V2 methods can be removed only after frontend callers move.
- Which V3 wrapper methods need redesign rather than direct reuse.

Do not assume the frontend can consume raw Workflow execution objects as normal chat state.

### D. Store and schema cleanup

Propose removal of all V2-only Store code after frontend migration.

Include exact expected removals:

- V2 Store facade methods.
- V2 projection files.
- V2 compatibility read/write helpers.
- V2 transport imports from `sessionstorev3`.
- V2-only natural schema fields, but only after BaseSession has a direct canonical replacement.
- V2-only wrapper methods.
- V2-only command and response records if no longer needed.

Do not reintroduce a second Store or a migration layer.

Do not require old V2 document import, export, backup, or fallback decoding.

### E. BaseSession completion work

Determine whether BaseSession already fully owns normal behavior.

If not, specify the exact missing types, symbols, and modules to move or rewrite.

The final BaseSession design must own:

- Normal Session and turn state.
- Normal projections.
- detailed events.
- stream state.
- usage.
- Tool and wait state.
- App state.
- attachment handles.
- durable command records.
- Base persistence ports.
- direct normal frontend API.

The final BaseSession package must not import V2 `session` transport types.

### F. WorkflowSession completion work

Determine whether WorkflowSession is properly an extension over BaseSession.

Require:

- Workflow execution state does not own normal chat.
- Workflow writes preserve Base state.
- Base writes preserve Workflow state.
- Workflow setup remains outside runtime source resolution.
- Workflow-specific triggers, ports, compensation, reconciliation, resources, budgets, and nested execution remain in WorkflowSession.
- Workflow frontend projections remain separate from normal conversation projections.

### G. Domain boundaries

Preserve existing opaque domain boundaries.

Do not propose moving these concerns into BaseSession or WorkflowSession:

- Artifact Store internals.
- provider clients.
- credentials.
- OAuth.
- MCP transport.
- MCP policy.
- MCP approvals.
- file and URL inspection.
- MIME handling.
- native Tool invocation.
- Skill catalog ownership.
- domain binding implementations.

Use the actual existing ports and setup adapters.

### H. Retry and safety boundaries

The final proposal must retain tolerant runtime retry.

It must not reintroduce runtime gates based only on:

- replay safety
- effect safety
- uncertainty
- non-idempotence

It must preserve:

- lifecycle integrity
- consumed-result protection
- command identity
- revision integrity
- domain-owned Tool and MCP policy checks

Clearly identify any current code that would reintroduce old restrictive behavior.

### I. Exact implementation sequence

Provide a dependency-aware implementation sequence with actual files and symbols.

Do not use vague items such as:

```text
update all imports
migrate frontend
refactor session
clean up types
```

Instead identify:

- exact packages
- exact files
- exact symbols
- expected delete or move operations
- expected wrapper changes
- expected Store changes
- expected setup changes
- expected frontend binding changes where evidence exists

For every eventual deletion, provide an explicit intended command in this format:

```sh
rm -rf path/to/file-or-directory
```

Do not use Git commands.

For every eventual source move, provide an explicit intended command in this format:

```sh
mkdir -p destination-directory
mv source-path destination-path
```

If a safe mechanical replacement is useful, provide an exact reproducible command. Do not use broad unsafe replacement instructions.

## Scope exclusions

Exclude:

- test implementation
- documentation implementation
- rollout planning
- legacy V2 document migration
- old V2 import/export support

You may identify missing evidence, but do not turn missing tests into a blocker unless source code cannot establish a required behavior.

## Suggested attachments for both prompts

For the V2-retirement proposal prompt, attach the same files plus:

```text
frontend source tree
generated Wails binding source
frontend event subscriptions
frontend Session and Run state stores
frontend API call wrappers
```

If frontend code is not available, the second prompt will still produce the backend proposal, but it should explicitly mark the frontend migration map as not fully verifiable.
