This is an execution session. It is not an analysis session.

The attached repository state includes the completed Store-consolidation preparation change. Treat that change as already implemented.

Implement the requested structural refactor completely from the attached repository code and instructions.

No tools are available. Do not claim that files were modified locally. Return the complete implementation as output text only.

The attached code instructions, language instructions, and Markdown instructions are mandatory. Follow them exactly. If they conflict with this prompt, follow the attached instructions.

Do not stop at analysis, questions, alternatives, a plan, or a partial patch. Produce the complete code change.

Required directory changes:

Create:

- `internal/agentruntime-go/basesession`
- `internal/agentruntime-go/workflowsession`

Keep:

- `internal/agentruntime-go/session`

Delete after all imports and references are moved:

- `internal/agentruntime-go/sessionv3`
- `internal/agentruntimesetup/sessionv3runtime`

No code may import the deleted `sessionv3` or `sessionv3runtime` packages after the change.

Coexistence requirements:

- V2 and V3 remain and coexist in backend code.
- V2 remains the frontend-visible normal chat path.
- V3 backend remains initialized and exercised.
- Frontend does not use V3 until V2 is completely deleted and V3 is fully ready.
- No frontend migration is required.
- No V2 deletion is required.
- Do not remove V3 Workflow backend code.
- Restore or preserve backend initialization for both V2 and V3 against the same canonical Store.

Architecture requirements:

- `basesession` owns all normal Session behavior and all canonical normal-session types.
- `workflowsession` owns advanced Workflow and execution behavior.
- `session` remains the temporary V2 transport language and thin V2 adapter package.
- `session` must not remain an independent normal-session business runtime.
- V2 public APIs remain stable.
- V3 package APIs may break.
- There is no V2 and V3 workflow coexistence requirement for users, but both runtimes must remain present and compilable in backend code.
- No legacy V2 persistence model may be reintroduced.
- The canonical Store remains the only Store.

Dependency direction:

- `session -> basesession`
- `workflowsession -> basesession`
- `workflowruntime -> workflowsession`
- `sessionstorev3` may compose canonical Base and Workflow documents
- `basesession` must not import `workflowsession`
- `basesession` must not import `session`
- domain packages must not import Session packages

BaseSession responsibilities:

Move or rewrite normal-session behavior into `basesession`:

- Session identity, title, metadata, revision, commands, event sequence, tombstone state.
- Session defaults and invocation defaults.
- Artifact selections, pins, model defaults, Tool selections, Skill selections, MCP selections.
- Attachment handles and admission contracts.
- Conversation messages.
- Durable normal turns.
- One active normal turn per Session.
- Model operations with immutable history and current snapshots.
- Model stream state.
- Provider usage, protocol outputs, debugger output.
- Tool calls, attempts, results, waits, continuation, controls, limits, usage, outcomes.
- App instances, App views, App context.
- Detailed runtime events and subscriptions.
- Checkpoint and recovery ports.
- Base projections and read models.
- V3-quality defaults, canonical values, model dispatch plans, and rich Tool outputs.

The base runtime must preserve detailed stream callbacks and usage used by V2 UI and backend code. Do not reduce detailed events to coarse refresh notifications.

WorkflowSession responsibilities:

Move workflow and execution-specific behavior into `workflowsession`:

- Workflow executions.
- ProgramFrames.
- WorkItems.
- Workflow attempts.
- Workflow waits and timers.
- Workflow ports, channels, signals, subscriptions.
- Trigger registration and occurrence behavior.
- Nested Workflow execution.
- Structured control flow.
- Resource claims, leases, rate windows, workflow budgets.
- Retry scheduling.
- Reconciliation.
- Saga compensation.
- Workflow recovery and projections.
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
- V2 adapter reads and writes Base state only.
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
- Translate V2 Session and Run views from Base Session and turn projections.
- Preserve V2 Wails method names.
- Preserve detailed V2 runtime event names and payloads.
- Preserve V2 stream text, stream thinking, usage, Tool, wait, and App semantics.
- Treat V2 direct capability selection as intentionally removed. Do not add it to BaseSession. Reject it clearly if it reaches the adapter.
- Do not remove App-initiated Tool execution. It is distinct from direct capability selection.

Retry policy requirements:

The runtime must become much more tolerant of Tool retry. Runtime must not make safety policy decisions based on effect replay safety.

Change the current restrictive behavior represented by:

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

- add tests
- add documentation
- add rollout code
- reintroduce `legacy-v2`
- preserve old V3 package compatibility
- keep duplicate normal-session business logic
- keep duplicate base type declarations
- use Git commands

Output requirements:

- Output implementation text only.
- Begin with exact shell commands required to create, move, or delete source files.
- Use `mkdir -p` for required new directories.
- Use `mv` for file moves.
- Use `rm -rf` for files or directories that must be deleted.
- Never use `git mv`, `git rm`, or any Git command.
- If a mechanical search-and-replace is necessary, provide an exact reproducible command before the diffs. Use search-and-replace commands only where safe and deterministic.
- For deleted files, provide explicit `rm -rf` commands. Do not represent deletion with a diff.
- For moved files, provide explicit `mkdir -p` and `mv` commands. Then provide diffs for changed destination files and import users.
- After commands, provide unified diffs only.
- Put each changed file in its own fenced `diff` block.
- Every diff hunk must contain at least two unchanged context lines before and after each change when file bounds permit.
- Do not provide prose analysis, alternatives, summaries, test plans, or questions.
