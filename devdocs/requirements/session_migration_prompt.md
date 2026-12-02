# Prompt 2: Execute the `basesession` and `workflowsession` structural cut

This is an execution session. It is not an analysis session.

The attached repository state includes the completed Store-consolidation preparation change described before this prompt. Treat that change as already implemented.

Implement the requested structural refactor completely from the attached repository code and instructions.

No tools are available. Do not claim that files were modified locally. Return the complete implementation as output text only.

The attached code instructions, language instructions, and Markdown instructions are mandatory. Follow them exactly. If they conflict with this prompt, follow the attached instructions.

Do not stop at analysis, a design, questions, or a partial patch. Produce the complete code change.

Required directory structure:

Create:

- `internal/agentruntime-go/basesession`
- `internal/agentruntime-go/workflowsession`

Keep:

- `internal/agentruntime-go/session`

Delete after all imports and references are moved:

- `internal/agentruntime-go/sessionv3`
- `internal/agentruntimesetup/sessionv3runtime`

No code may import the deleted `sessionv3` or `sessionv3runtime` packages after the change.

Architecture requirements:

- `basesession` owns all normal Session behavior and all normal-session canonical types.
- `workflowsession` owns advanced Workflow and execution behavior.
- `session` remains the temporary V2 transport language and thin V2 adapter package.
- `session` must not remain an independent normal-session business runtime.
- V2 APIs remain stable.
- V3 package APIs may break.
- There is no V2 and V3 workflow coexistence requirement.
- No frontend migration is required.
- No legacy V2 persistence model may be reintroduced.
- The canonical Store remains the only Store.

Required dependency direction:

- `session -> basesession`
- `workflowsession -> basesession`
- `workflowruntime -> workflowsession`
- `basesession` must not import `workflowsession`
- `basesession` must not import `session`
- Domain packages must not import either Session package
- `sessionstorev3` may compose the canonical base and workflow document, but must not contain V2 business logic

BaseSession responsibilities:

Move or rewrite normal-session behavior into `basesession`:

- Session identity, defaults, metadata, title, revision, command records, and deletion state.
- Canonical attachment handles and attachment admission.
- Normal message Activities.
- Durable normal turns.
- One active normal turn per Session.
- Model operations and model stream state.
- Provider usage, protocol outputs, and debugger output.
- Tool calls, attempts, results, waits, continuation input, automation, pause, resume, cancel, and edit-and-resend.
- App instances, App views, App context, and App resource interaction contracts.
- Detailed runtime events and subscriptions.
- Checkpoint and recovery ports.
- Base projections and normal-session read models.
- V3-quality defaults, artifact pins, canonical values, model dispatch plans, and rich Tool outputs.

The base runtime must preserve detailed stream callbacks and usage. The V2 UI and backend use them.

Do not collapse detailed events into a coarse refresh event.

WorkflowSession responsibilities:

Move workflow and execution-specific behavior into `workflowsession`:

- Workflow executions.
- ProgramFrames.
- WorkItems.
- Workflow attempts.
- Workflow waits and timers.
- Workflow ports, channels, signals, and subscriptions.
- Trigger registration and trigger occurrence behavior.
- Nested Workflow execution.
- Structured control flow.
- Resource claims, leases, rate windows, and workflow budgets.
- Retry scheduling.
- Reconciliation.
- Saga compensation.
- Workflow recovery and Workflow projections.
- Workflow runtime commands.

A suitable canonical persisted aggregate is:

```go
type SessionDocument struct {
    Base     basesession.Session   `json:"base"`
    Workflow workflowsession.State `json:"workflow,omitempty"`
}
```

Equivalent names are allowed, but the following are mandatory:

- Base state is stored once.
- Workflow state is optional extension state.
- V2 adapter reads and writes base state only.
- Workflow extends the same canonical persisted document.
- Do not create a second Store, transcript, Run list, or V2 document model.
- `basesession` must remain independent of `workflowsession`.

Required source movement:

From `internal/agentruntime-go/session`, retain V2 public contract types and transport-facing adapter code, but move or rewrite old runtime ownership into `basesession`.

The old V2 runtime files that contain normal-session behavior include:

- `runtime.go`
- `commands.go`
- `dispatch.go`
- `chat_driver.go`
- `driver.go`
- `preparation.go`
- `panic.go`
- `app.go`
- `ports.go`

Do not blindly rename files. Convert them into a base runtime with canonical V3-quality facts and a durable turn model.

Move or rewrite normal V3 behavior from `sessionv3` into `basesession`, including:

- normal session commands
- normal conversation interpreter
- agent loop interpreter
- normal App behavior
- normal configuration and model default behavior
- normal projections
- attachment identity behavior
- base validation and clone behavior
- base Session defaults, messages, attachments, Tools, waits, Apps, events, and command receipts

Move workflow and execution behavior from `sessionv3` into `workflowsession`, including:

- all `workflow*.go`
- compensation
- coordination
- ports
- resources
- retry
- triggers
- workflow budgets
- workflow effect state
- workflow runtime lifecycle
- workflow child execution and frame behavior
- workflow-specific types and projections

Do not leave duplicate base types in both packages.

V2 adapter requirements:

- Keep V2 public command and response types in `internal/agentruntime-go/session`.
- Implement a thin adapter from V2 command types to `basesession` command types.
- Translate V2 Session and Run views from base Session and turn projections.
- Preserve V2 Wails method names.
- Preserve detailed V2 runtime event names and payloads.
- Preserve V2 stream text, stream thinking, usage, Tool, wait, and App semantics.
- Treat V2 direct capability selection as intentionally removed. Do not add it to BaseSession. Reject it clearly if it reaches the adapter.
- Do not remove App-initiated Tool execution. It is distinct from direct capability selection.

Retry policy requirements:

The runtime must become much more tolerant of Tool retry. Runtime must not make policy decisions based on effect replay safety.

Change the current restrictive behavior in the old V3 code, including the logic represented by:

- `manualToolRetryAllowed`
- `retryEffectSafe`
- `effectReplaySafe`
- retry restrictions in `prepareRetryLocked`
- recovery paths that permanently block a user retry due only to uncertainty

Required behavior:

- Allow manual retry for non-active Tool work that is failed, blocked, uncertain, or completed with a non-success Tool output.
- Do not reject retry only because effect state is uncertain or non-idempotent.
- Do not reject configured automatic retry only because a work item is not replay-safe.
- Keep old attempts and effect facts for audit.
- Keep lifecycle integrity checks:
  - no retry while binding, dispatched, or resolving
  - no mutation after a result is consumed by a later model operation
  - no invalid command identity or revision transition
- Keep admission, Tool binding, MCP policy, MCP approval, MCP digest, and MCP source checks in their existing domain boundaries.
- Do not move MCP safety policy into BaseSession or WorkflowSession.

Application composition requirements:

Update all relevant composition and wrapper files, including:

- `cmd/agentgo/app.go`
- `cmd/agentgo/wrapper_session_runtime.go`
- `cmd/agentgo/wrapper_session_runtime_bootstrap.go`
- `cmd/agentgo/wrapper_session_store.go`
- `cmd/agentgo/wrapper_sessionv3_bootstrap.go`
- `cmd/agentgo/wrapper_sessionv3_runtime.go`

Use BaseSession for V2 runtime behavior.

Use WorkflowSession for advanced workflow behavior.

Update setup packages and imports so that:

- old normal V3 setup moves to a BaseSession setup package as needed
- Workflow setup imports WorkflowSession types
- no code imports `sessionv3`
- no code imports `sessionv3runtime`

Do not:

- Add tests.
- Add documentation.
- Add rollout code.
- Reintroduce `legacy-v2`.
- Preserve old V3 package compatibility.
- Keep duplicate normal-session business logic.
- Keep duplicate base type declarations.
- Use Git commands.

Output requirements:

- Output implementation text only.
- Begin with exact shell commands required to create, move, or delete source files.
- Use `mkdir -p` for required new directories.
- Use `mv` for file moves.
- Use `rm -rf` for files or directories that must be removed.
- Never use `git mv`, `git rm`, or any Git command.
- If a mechanical search-and-replace is needed, provide an exact reproducible command before the diffs. Use search-and-replace commands only where they are safe and deterministic.
- For deleted files, provide explicit `rm -rf` commands. Do not represent deletion with a diff.
- For moved files, provide explicit `mkdir -p` and `mv` commands. Then provide diffs for changed destination files and import users.
- After commands, provide unified diffs only.
- Put each changed file in its own fenced `diff` block.
- Every diff hunk must contain at least two unchanged context lines before and after each change when file bounds permit.
- Do not provide prose analysis, alternatives, summaries, test plans, or questions.
