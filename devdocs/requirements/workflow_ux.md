# WorkflowSession UX and UI specification

## 1. Goal, objectives, and scope

### 1.1 Goal

Provide a simple conversation surface for LLM-oriented work, with Workflow orchestration available through the same composer and activity timeline.

Ordinary use should require only message entry and submission. Workflow selection, configuration, attachments, Tools, Skills, MCP, and Workspace context should have suitable defaults. Additional controls remain available when the user needs them.

### 1.2 Objectives

The implementation shall:

- Make Workflow selection compulsory and visible.
- Preserve the current low-effort ordinary-message experience through Base Workflow.
- Make a valid effective Model compulsory for work that can invoke a Model, Agent, or provider-managed Tool.
- Use application defaults when the Workflow, selected Agent, and consumer configuration omit a Model.
- Allow consumer overrides for all applicable Workflow execution choices.
- Keep the visible composer close to its current layout.
- Place additional business input behind a compact composer input modal.
- Present messages, process activity, requests, and results in one chronological pane.
- Preserve automatic Tool execution and automatic continuation.
- Provide clear manual controls without requiring routine manual intervention.
- Restore accepted work accurately after navigation, tab closure, or application restart.
- Preserve all current Session, Turn, Tool, Skill, MCP, attachment, App, inspection, search, export, and deletion functions.

### 1.3 Breaking cutover

This is a breaking cutover from Session v2 to v3. The replacement application feature and public frontend surface shall be named `WorkflowSession`.

- Previous Sessions are not expected to load.
- Session migration is outside scope.
- Compatibility aliases and fallback reads through previous Session APIs are outside scope.
- Previous cached tab state can be discarded through a new local view-state version.
- New code shall use `workflowsession` naming rather than `sessionv3`, `sessionv2`, or separate application-facing BaseSession and WorkflowSession paths.
- The backend BaseSession implementation remains the private execution foundation described by the unified requirements.

### 1.4 Source basis

Target lifecycle and ownership follow `devdocs/requirements/unified_workflowsession.md`, together with the product requirements in this document.

Current frontend observations come from the supplied application interfaces, façades, specifications, composer, message rendering, Session projections, controls, tab management, search, and MCP App source.

The public contract additions identified below describe requirements for the supplied frontend surface. Some required facts may already exist inside Go and need transport exposure or stronger typing.

## 2. Canonical model and architectural invariants

### 2.1 Canonical lifecycle terms

The implementation and technical documentation shall use these lifecycle terms.

| Term          | Meaning                                                                                                  |
| ------------- | -------------------------------------------------------------------------------------------------------- |
| Session       | The durable interaction context represented by one tab                                                   |
| Execution     | One accepted Workflow invocation, including its process work, Turns, waits, attempts, and outcome        |
| Turn          | One coherent Model interaction, including Model operations, Model-originated Tool work, and continuation |
| Workflow      | The selected process definition used for future submissions                                              |
| Participant   | A named role or call within a Workflow                                                                   |
| Activity card | A frontend presentation of a message, operation, request, result, or other visible execution fact        |

A new submission creates an Execution.

A Turn continuation, Tool response, human response, signal, or wait resolution targets existing work. These commands retain their distinct meanings.

A long-lived Execution can accept several explicit responses or signals. Ordinary Base Workflow messages normally create separate, short Executions.

An activity card is a rendering model. It introduces no additional durable application aggregate.

### 2.2 User-facing Session name

The current user-facing name remains “Conversation” and “Conversations”.

A central presentation module shall supply:

- Singular and plural Session labels.
- New, search, export, delete, rename, and empty-state wording.
- Sentence-formatting helpers where a simple label substitution is insufficient.

Changing that module shall be sufficient to change the user-facing Session name.

Application code shall continue to use Session terminology. A separate internal Conversation or Chat lifecycle shall not be introduced.

Execution and Turn details can use contextual wording:

- Workflow display name and execution state.
- Participant role and Agent display name.
- “Current response” for Turn-specific controls.
- “Execution details” where an explicit lifecycle label is useful.

### 2.3 Simplicity and progressive disclosure

The default surface shall provide:

- A selected Workflow.
- An effective Model.
- The current configuration controls.
- The text composer.
- Send or start.
- Additional input only when required.
- Manual-action and review indicators only when relevant.

Optional configuration shall remain accessible through existing dropdown, selected-item, and modal patterns.

Routine use shall not require a launch wizard, participant-by-participant setup, or repeated approval of inherited defaults.

### 2.4 Separation of concerns

The architecture shall preserve these responsibilities:

- WorkflowSession coordinates Session commands, selection, admission, and composed reads.
- Workflow execution owns process scheduling, direct WorkItems, graph waits, retries, resources, and cleanup.
- Base execution owns Turns, Model operations, Model-originated Tools, continuation, Skills, and Apps.
- Native domain services own their existing Model, attachment, Tool, MCP, Skill, and Workspace behavior.
- Canonical Store persistence owns durable Session facts and semantic export.
- The frontend owns drafts, presentation, navigation, and explicit user intent.

The frontend shall observe accepted automation rather than implement another scheduler.

### 2.5 One canonical conversation history

The visible timeline and Model conversation history have separate purposes.

- Admitted messages and published content form canonical conversation history.
- Execution activity can appear in the same visual pane without entering Model history.
- Isolated participant transcripts retain their execution scope.
- Publication makes selected content available to the Session conversation through the backend publication contract.
- Display, expansion, filtering, and inspection have no conversation-publication side effect.

### 2.6 Defaults, consumer intent, and captured evidence

The implementation shall retain separate representations for:

- Inherited defaults.
- Explicit consumer overrides.
- Effective preparation.
- Accepted execution configuration.
- Immutable operation evidence.

Displaying an inherited value shall preserve its inherited status.

Changes to current Session defaults or source Artifacts affect future admissions. Accepted Executions, Turns, and Model operations retain their captured facts.

### 2.7 Complete consumer override capability

The user shall be able to override all applicable execution choices supplied by a Workflow, Agent, or inherited configuration.

This includes choices supplied directly by Workflow source, rather than only choices already exposed as replaceable bindings.

Replacement remains subject to:

- Required callable interfaces.
- Supported Model capabilities.
- Authorization policy.
- Supported context destinations.
- Execution limits and other enforced process constraints.

These conditions are validation boundaries. They do not turn inherited selections into permanently read-only UI values.

#### Override rule for all user-facing inputs

Workflow-selected values are fallbacks. A user can override every applicable input at its named Workflow destination, including a value supplied directly by Workflow source.

An explicit clear removes that user override and reveals the next applicable fallback. A missing request field means that the user did not supply a new value. It must not mean clear.

This rule applies to:

- Agent, Model, Tool, Skill, MCP, Workspace, instruction, parameter, and limit inputs where the selected Workflow can use them.
- Declared callable bindings, source-selected targets, and named participant or call destinations.
- Shared Session defaults and one-execution overrides.

The current backend supports replacement only for declared bindings. It still needs typed destination-scoped set and clear semantics so that all applicable Workflow inputs follow this rule.

### 2.8 Stable ownership

Controls and responses shall retain the identity of their owning:

- Session.
- Execution.
- Turn.
- WorkItem or attempt.
- ToolCall.
- Wait.
- App instance and view.

Changing selection or inspecting another activity shall preserve the ownership of accepted work.

### 2.9 Durable acceptance and observation

Acceptance means the stated command has been durably admitted.

- Acceptance does not imply execution completion.
- An accepted submission can remain queued or pending preparation.
- Notifications request state refresh.
- Authoritative snapshots repair missed notifications.
- Base and Workflow versions and event cursors remain independently tracked.
- Command retries after an interrupted response reuse the original command identity and request value.

#### Backend review evidence

The reviewed runtime provides the main durable-admission foundation:

- `workflowruntime.SessionService.Submit` calls `Workflow Runtime.FindCommandReceipt` before selection changes, Base input preparation, attachment capture, or Workflow Artifact preparation.
- `workflowsession.Runtime.SubmitSessionWork` persists a `SessionSubmission` before it invokes Base conversation-input admission. `submission.go` retries and recovers pending input admission and Workflow start with stable derived command identities.
- `basesession.Runtime.beginCommandLocked` fingerprints and records Base commands. `basesession.Runtime.duplicateCommandResult` re-establishes checkpoint visibility before it returns an accepted duplicate.

This supports retained frontend command identities and accepted-pending presentation. It does not make notification delivery authoritative, and it does not close the Session-creation atomicity issue described in B12.

### 2.10 Internal identifiers remain internal

Runtime and storage identifiers shall remain outside rendered UI presentation.

This includes labels, tooltips, accessible names, notifications, errors, inspection panels, and empty-state fallbacks.

User-facing presentation shall use:

- Display names.
- Logical names that are intended for users.
- Participant roles.
- Step titles.
- Meaningful source descriptions.
- Generic type labels when a name is unavailable.

Examples of acceptable fallbacks include “Tool”, “Workflow step”, “Participant”, and “Unavailable Model”.

Artifact identifiers, command identifiers, provider-routing names, internal paths, opaque handles, and digests shall not become fallback display names.

Identifiers remain available internally for routing, deduplication, and semantic export. User-authored business identifiers and message content retain their original meaning.

## 3. Functional requirements and default behavior

### 3.1 Default-selection rules

| Area                      | Default behavior                                                                                                          |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Workflow                  | Configured application default, otherwise Base Workflow                                                                   |
| Agent role                | Workflow-declared Agent, otherwise the applicable configured Agent default or Base Agent                                  |
| Model                     | Explicit applicable consumer selection, otherwise Workflow or Agent selection, otherwise the existing application default |
| Model parameters          | Existing inherited defaults until explicitly changed                                                                      |
| Instructions              | Existing applicable Model, Agent, Workflow, Workspace, and consumer contributions                                         |
| Tools                     | Existing applicable inherited selections and execution settings                                                           |
| Skills                    | Existing enabled, active, and instruction-only distinctions                                                               |
| MCP                       | Existing selected or inherited integrations under their current configuration and policy                                  |
| Workspace                 | Existing configured default and applicable selection behavior                                                             |
| History                   | Existing application and Session history behavior                                                                         |
| Attachments               | Shared user-message input by default                                                                                      |
| Additional business input | Valid declared defaults, with required omissions indicated                                                                |
| Tool execution            | Existing automatic or manual settings                                                                                     |
| Continuation              | Existing automatic-continuation behavior and explicit holds                                                               |
| Triggers                  | Explicit activation, separate from a direct submission                                                                    |

An invalid explicit selection shall remain visible for correction. Automatic fallback applies to omitted selections.

Selecting an Agent replaces the applicable role binding. It does not combine that Agent with Base Agent.

A direct Model step can retain its Model target without an artificial Agent selection.

#### Base Workflow source review

The checked-in Base Workflow source already defines the required ordinary-chat Agent fallback:

- Binding `primaryAgent` defaults to the built-in `base` Agent.
- `primaryAgent.allowOverride` is `true`.
- The `primaryAgent` target uses that binding.
- The response call receives the admitted Session conversation through `interaction.conversation`.

No Base Workflow YAML change is required. The missing backend work is to expose this binding, its inherited default, its user override state, and its clear behavior through the Workflow entry and preparation contracts.

### 3.2 Compulsory Model behavior

A valid effective Model is compulsory for work launched from this surface.

- When a Workflow selects a Model, that selection supplies the inherited value.
- When the selected Agent supplies a Model, that selection supplies the inherited value where applicable.
- When both omit a Model, the existing configured application default is selected automatically.
- Several valid participant Models satisfy the requirement without another global user selection.
- A submission whose admitted plan contains Model, Agent, or provider-managed Tool work requires an effective Model, even when its business input is empty.
- Direct operations remain direct operations. The Model requirement creates no synthetic Model call or Turn.

When the current Model catalog contains zero runnable Models:

- New submissions whose admitted plan requires Model work are unavailable.
- Direct-only Workflows remain available when their direct targets and other declared requirements are available.
- The UI presents the existing Model setup route.
- Inspection, draft preparation, configuration repair, export, deletion, and controls needed to settle existing work remain accessible.

This product scope is LLM-oriented, with direct process operations between Model interactions.

#### Backend review correction

The reviewed backend enforces Model availability at a Model interaction boundary, not as a universal `Submit` precondition:

- `sessionruntime.coordinator.PrepareModelOperation` fails with `model_selection_missing` when no effective Model is available.
- `workflowruntime.prepareWorkflowLLMInvocations` requires Model or Agent preparation only for Model, Agent, and provider-managed Tool targets.
- Direct Tool WorkItems use `workflowsession.BaseToolBinder` and `basesession.DirectToolService` without creating a Base Turn or Model request.

The frontend must therefore not disable every Workflow when the Model catalog is empty. It must use preparation facts to determine whether the selected invocation contains Model-bearing work. The application-default Model fallback itself is not demonstrated by the reviewed composition and is tracked in B11.

### 3.3 Readiness uses existing states

Readiness shall be derived from existing manager and runtime state.

Examples include:

- Model catalog loading and runnable-Model state.
- Selected option availability.
- MCP configuration, connection, discovery, and authorization state.
- Workspace selection resolution.
- Tool argument validity.
- Skill availability.
- Runtime action eligibility.
- Session initialization and closing state.

The implementation shall preserve the existing preparation and admission paths.

Additional credential probes, test inference calls, duplicate connection checks, or a separate frontend readiness service are outside this design.

A configuration preview can compose existing facts for display and validation. It shall not create a second health-check system.

The backend remains authoritative when sources or runtime state change between presentation and command admission.

### 3.4 Functional preservation

The replacement shall retain:

- Session creation, naming, configuration, listing, search, reading, export, and deletion.
- Multiple historical Turns and Executions.
- Agent and Model selection.
- Model parameters and provider-specific settings.
- Instructions and instruction Artifact overrides.
- Workspace selection and contribution overrides.
- Tools, arguments, and automatic-execution settings.
- Enabled, active, and instruction-only Skills.
- MCP instructions, Tools, resources, templates, prompts, policy, and authorization.
- Text and attachment submission.
- Captured attachment reuse.
- Approved App context.
- Text and thinking streaming.
- Provider protocol output.
- Usage, preparation diagnostics, and debugger information.
- Manual Tool execution, retry, skip, error completion, and continuation.
- Automation holds.
- Turn pause, resume, and cancellation.
- Recovery review.
- Edit-and-resend and explicit Tool-result carry-forward.
- Skill templates and instruction previews.
- App views, App Tools, resource reads, and context staging.
- Automatic Tool execution and automatic continuation.

Workflow execution adds direct operations, concurrency, process waits, child work, retries, triggers, budgets, reconciliation, and cleanup to that foundation.

## 4. Common UX surfaces

### 4.1 Composer

The composer remains the primary input and configuration surface.

It contains:

- Compulsory Workflow selection.
- Applicable Agent or participant selection.
- Model and parameter controls.
- Existing attachment and capability dropdowns.
- Primary text input.
- Conditional manual-action chips.
- One review chip.
- A conditional additional-input button.
- The primary submission button.

The composer can remain visually compact while an Execution contains substantial process activity.

Opening the composer during execution can permit preparation of later work. Submission and runtime action eligibility are evaluated separately from text-editing availability.

### 4.2 Additional-input button and modal

A circular additional-input button appears directly above the primary Send or start button when the selected Workflow needs business input beyond the main text editor.

The button is absent for ordinary Base Workflow messaging.

#### Base Workflow additional-input interpretation

The Base Workflow declares `inputSchema: true` and its only call uses
`input: null`. Its meaningful user input is the shared conversation message,
not Workflow business data.

The backend entry description must therefore report no additional business
input for Base Workflow. It must not interpret JSON Schema `true` as a
required editable business object or cause the additional-input button to show.

#### Indicator states

| State                                      | Presentation                               | Submission effect                                     |
| ------------------------------------------ | ------------------------------------------ | ----------------------------------------------------- |
| Required values missing or input invalid   | Red ring and an incomplete/error glyph     | Start unavailable                                     |
| Valid defaults available                   | Orange ring                                | Start available when other requirements are satisfied |
| Valid consumer-edited values               | Orange ring with a small edited-state mark | Start available when other requirements are satisfied |
| Optional editable input, currently omitted | Orange ring                                | Start available                                       |
| Input description loading                  | Neutral loading presentation               | Start waits for required entry information            |
| Input description unavailable              | Error presentation with a repair action    | Start unavailable for that Workflow                   |

Orange indicates that additional input is available for review or editing. It does not indicate an error.

Color shall have a text and accessible-name equivalent, such as:

- “Additional input: two required values missing.”
- “Additional input: using defaults.”
- “Additional input: edited.”
- “Additional input: optional values available.”

A tooltip and the modal header can provide the short “Using defaults” or “Edited” summary without adding a permanent field panel.

#### Modal behavior

The modal contains:

- Required and optional business fields.
- Declared defaults.
- Validation feedback.
- A complete JSON alternative where supported.
- An explicit example-insertion action.
- Reset-to-default actions.

Closing the modal preserves its draft, including incomplete input.

“Done” validates and focuses the first unresolved field when necessary. Closing the modal does not imply submission.

Text intended as the main message or primary free-text business input remains in the composer.

### 4.3 Unified chronological timeline

The current message pane becomes a heterogeneous activity timeline.

It contains, as applicable:

- User messages.
- Accepted execution-start records.
- Model responses and thinking.
- Model-originated Tool activity.
- App-originated Tool activity.
- Direct Workflow operations.
- Workflow decisions.
- Requests and waits.
- Retry attempts.
- Child-work summaries.
- Reconciliation and cleanup.
- Final results and terminal outcomes.

Ordinary Base Workflow messaging retains its familiar user-message and assistant-response structure.

A separate activity sidebar or execution-output pane is unnecessary.

### 4.4 Activity card structure

An activity-card layer shall wrap or reuse the current message card.

A card can contain:

- Type-appropriate icon.
- Role or activity label.
- Agent, participant, or step display name.
- Workflow display name where needed for attribution.
- State.
- Main content.
- Relevant Tool calls and outputs.
- Media.
- Compact controls or links to review.
- Expanded details.

For Model responses, the current CPU icon remains suitable. Attribution can read:

> Reviewer · Review Agent

A direct process operation can read:

> Workflow step · Publish release

A declared condition can read:

> Workflow decision · Choose review route

An App-originated request can read:

> App request · Release dashboard

### 4.5 Activity origin remains clear

| Activity                             | Presentation meaning                                                    |
| ------------------------------------ | ----------------------------------------------------------------------- |
| Model-originated Tool call           | The Model requested the operation within its Turn                       |
| Provider-managed Tool                | The provider performed work within Model execution                      |
| Direct Workflow Tool step            | The Workflow scheduled the operation directly                           |
| Workflow condition or transformation | The process evaluated a declared operation                              |
| App-originated Tool call             | The App requested the operation through its original Turn and App scope |
| Human response                       | The user answered a named request                                       |
| Recovery or compensation             | The runtime performed the stated recovery activity                      |

The presentation shall retain these distinctions in summaries and details.

A generic CPU or Tool icon alone is insufficient when the origin affects available actions or interpretation.

### 4.6 Ordering and concurrency

The timeline uses occurrence order.

- A card retains its position while streaming or changing state.
- Updating a card does not move it to the end.
- Concurrent Executions can interleave in the same timeline.
- Attribution identifies each card’s owning process and participant.
- New meaningful attempts and outcomes appear at their occurrence position.
- Activity inside a card is ordered within that card.

Per-owner event sequence numbers shall not be compared to establish a global visual order.

Internal bookkeeping remains collapsed or omitted according to its user/audit visibility. Its detailed evidence remains accessible through the relevant card.

### 4.7 Composer chips and review access

Composer chips provide compact runtime access:

- Eligible manual Tool calls.
- Eligible manual Workflow steps.
- Results waiting for continuation.
- Accepted staged input.
- One review chip with the pending-request count.

The review chip opens the common request-review modal.

When the composer is hidden, a compact pending-action indicator remains accessible from the active Execution card or existing floating controls. Activating it reveals the relevant composer controls or review modal.

### 4.8 Keyboard and accessibility

Ariakit remains the preferred primitive library. It supplies menu, tab, focus, and dialog behavior where those primitives are used correctly.

Application-specific keyboard behavior still requires explicit implementation.

All functions shall support:

- Keyboard activation.
- Predictable focus order.
- Visible focus.
- Accessible names.
- Disabled-state explanations.
- Modal focus containment.
- Focus restoration to the active opener.
- Escape behavior that preserves drafts where closing is allowed.
- First-error focus after failed validation.

Streaming and background updates shall preserve focus and the user’s inspection target.

Pending counts and state changes can use concise announcements. Token-by-token output shall not repeatedly announce the full message.

## 5. UX flows

### 5.1 Open a new Session draft

A new tab opens with:

- The effective default Workflow.
- Applicable default Agent selection.
- Effective Model selection.
- Existing default configuration.
- Empty text input.
- No additional-input button unless the Workflow requires additional business input.

For Base Workflow, the user can type and send immediately when the existing Model state permits execution.

Selecting a Workflow, editing configuration, or opening an input modal remains draft preparation. The first accepted persistent action establishes the Session.

Previous Workflow use shall not become the default for another new Session unless the application default was explicitly changed.

### 5.2 Select or change the Workflow

The compulsory Workflow selector uses the current searchable dropdown pattern.

It shows:

- Name and description.
- Availability.
- Selected state.
- Details access.
- Relevant entry requirements.

Selecting a Workflow updates:

- Entry input.
- Participant roles.
- Effective configuration.
- Additional-input requirements.
- Submission wording.

Applicable explicit consumer choices remain consumer choices. Inherited values are recalculated from the new process.

An override whose former destination is unavailable remains visible for correction or reset.

For an existing Session, an accepted selection change affects future admissions. Existing Executions retain their captured selection.

### 5.3 Configure shared and participant-specific choices

Normal composer edits apply to the displayed preparation scope.

For a non-Base Workflow, the default scope is:

> Shared for the next execution

Options provide:

- Shared execution settings.
- Named participant settings.
- Named call or direct-operation settings.

The scope is stated in the selected-item area of the relevant control.

#### Precedence

Applicable consumer choices take priority in this order:

- Participant- or call-specific consumer override.
- Shared execution consumer override.
- Workflow call configuration.
- Selected Agent contributions.
- Workflow entry defaults.
- Session defaults.
- Application defaults.

Model target replacement is applied through the target-selection contract. Once replaced, that effective target becomes authoritative for preparation.

#### Collections

Tools, Skills, MCP selections, and instruction sources support:

- Identity-based combination.
- More-specific item configuration.
- Explicit exclusion.
- Full replacement where applicable.
- Restoration of inheritance.

Removing an LLM-available Tool leaves an explicit Workflow operation visible under its own target settings.

#### Model controls

The Model control shows:

- One effective Model when shared.
- “Multiple Models” when participants differ.
- The source of an inherited selection.
- Explicit override state.
- Reset actions.

Parameter controls show a shared value or “Multiple values”.

Provider-specific compatibility follows the affected participants’ existing capability information.

### 5.4 Enter text and additional business input

The composer remains the primary free-text surface.

Default behavior is:

- Composer text becomes shared user-message input.
- Additional business fields appear in the input modal.
- A Workflow-declared primary text destination can connect composer text to its business input.
- That connection is supplied by the entry description rather than inferred from field names.

Examples:

| Workflow entry                               | Composer                                              | Additional-input modal                   |
| -------------------------------------------- | ----------------------------------------------------- | ---------------------------------------- |
| Standard message                             | Message text                                          | Absent                                   |
| Primary request plus release options         | Request text                                          | Release identifier, environment, options |
| Structured object with no primary text field | Optional shared message                               | Business object                          |
| String business input                        | Primary string input, with its destination identified | Additional fields only if declared       |
| Valid empty input                            | Optional message                                      | Defaults or optional fields, if any      |

Omission, empty string, zero, `false`, empty collections, and `null` retain their contract meanings.

A business field named “model” remains a business field.

### 5.5 Attach files, folders, links, and other context

Attaching content uses the current picker and dropdown behavior.

The default destination is shared user-message input.

This preserves:

- File and folder selection.
- Folder filtering.
- Added and not-added candidates.
- Content-mode selection.
- Missing-file correction.
- URL normalization.
- Attachment capture.
- Historical captured handles.

The attachment dropdown can expose destination overrides when supported by the Workflow entry contract.

Additional destination controls remain optional. Ordinary attachments need no routing setup.

The default user-message destination establishes the canonical input location. A Workflow then uses that shared input through its declared context policy.

Where a requested destination is unsupported, the UI preserves the attachment and identifies the correction needed.

Approved App context retains its original ownership and continuation route.

### 5.6 Save preferences and submit new work

The frontend distinguishes Session preferences from one-execution overrides.

#### Base Workflow preferences

Normal Base Workflow composer preferences retain the current persistent-choice behavior.

- Accepted preferences become Session defaults for later submissions.
- A new Session can capture them during creation.
- An existing Session saves changed defaults through the configuration command.
- Submission captures the intended configuration for that Execution.

If default saving succeeds and submission is rejected, the draft remains and the UI can state:

> Settings saved. Message requires correction.

#### Other Workflow overrides

Shared and participant-specific overrides apply to the prepared Execution.

An explicit “Use as conversation defaults” action can save applicable shared values as Session defaults. Participant-specific values remain associated with their named process destinations.

#### Automatic save during execution

Accepted runtime work is saved by the backend.

The frontend shall:

- Submit durable commands.
- Observe execution state.
- Retain pending command identities.
- Avoid separate message or graph persistence.
- Distinguish a save/admission failure from a state-refresh failure.

An accepted pending submission has a durable recorded intent even when its first Turn is still being prepared.

Live streamed content can advance between durable checkpoints. The UI shall not claim per-token persistence without an authoritative checkpoint fact.

### 5.7 Handle submission acceptance and failure

The primary action identifies its meaning:

- Send message.
- Start execution.
- Stage input.
- Send and continue.
- Submit response.
- Replace and start.

The UI distinguishes:

| State                           | Behavior                                                  |
| ------------------------------- | --------------------------------------------------------- |
| Preparing                       | Submission is being constructed and admitted              |
| Rejected                        | Draft and configuration remain editable                   |
| Accepted and pending            | Execution is recorded and preparation continues           |
| Queued                          | Execution is waiting for applicable work                  |
| Running                         | Activity is progressing                                   |
| Refresh failed after acceptance | Accepted state remains visible; observation can retry     |
| Response outcome unknown        | Acceptance is checked using the original command identity |

Preparation errors identify the affected input, participant, or contribution.

Draft clearing follows durable acceptance. An accepted submission shall not be reconstructed as an unsubmitted message because a later refresh fails.

### 5.8 Prepare the next action after acceptance

For Base Workflow, the composer remains ready for the next ordinary message when foreground admission permits it.

For another Workflow:

- The accepted launch becomes historical timeline content.
- The previous launch action is disarmed.
- “New execution” prepares another invocation.
- “Message” visibly selects Base Workflow for ordinary input.

The selected Workflow remains explicit until changed.

This keeps repeated process execution deliberate while preserving a simple route back to ordinary messaging.

A targeted Turn continuation or execution response identifies its existing destination in the composer. It does not create another Execution.

### 5.9 Observe execution and automatic progress

The timeline displays current activity without requiring the composer to remain open.

Supported summaries include:

| Process behavior | Compact summary                         |
| ---------------- | --------------------------------------- |
| Ordered work     | Current step                            |
| Parallel work    | Running and settled branch counts       |
| Collection work  | Completed count and known total         |
| Repetition       | Current iteration and limit             |
| State machine    | Current state and awaited condition     |
| Child work       | Child status and relationship           |
| Retry            | Attempt and scheduled retry time        |
| Resource wait    | Current capacity or resource dependency |
| Recovery         | Reconciliation activity                 |
| Cleanup          | Cleanup progress and outcome            |

Percentages require a reliable total.

Several states can coexist. An Execution can have an approval request while other branches continue.

Automatic progress remains runtime-owned:

- Automatic Model Tool calls execute under existing settings and policy.
- Automatic continuation submits eligible results within the same Turn.
- Automatic Workflow WorkItems follow process scheduling.
- Settled Base work advances its owning Workflow at the declared completion boundary.

Reopening or rerendering shall not initiate these operations again.

### 5.10 Execute manual Tools and manual Workflow steps

Eligible manual work appears as composer chips using the existing interaction pattern.

#### Model-originated Tool work

The chip can provide the existing eligible actions:

- Execute.
- Retry.
- Skip.
- Use error.
- Inspect.

Batch controls can provide:

- Execute pending Tools.
- Execute and continue.

#### Direct Workflow work

Manual direct operations use comparable chips with explicit step attribution.

Their execute and retry actions target the Workflow WorkItem.

The available action set follows the backend contract. Model Tool actions such as Skip and Use error are offered to direct Workflow work only when an equivalent process action is explicitly supported.

#### Blocking behavior

Actions remain unavailable while their required dependencies are unresolved.

Examples include:

- Continuation waiting for required Tool results.
- Tool execution waiting for authorization.
- Execution start waiting for required business input.
- A retry waiting for an eligible lifecycle state.
- Foreground submission waiting for the current foreground owner to settle.

The disabled action identifies the reason and provides access to the relevant chip or review item.

Independent background work and unrelated Sessions remain usable.

### 5.11 Review permissions, human requests, authentication, and recovery

One review chip provides access to all pending review items in the Session.

The modal supports navigation between items and grouping by Execution.

Each item shows:

- Workflow and participant or step name.
- Purpose.
- Requested action.
- Arguments or response schema.
- Deadline.
- Assignment information where applicable.
- Available resolutions.
- Consequences of the selected action.

The review surface handles:

- Existing MCP approvals.
- Human responses.
- Authentication.
- Configuration repair.
- Recovery.
- Informational waits.

Execution permission, business response, and cancellation remain separate actions.

Approval does not change the configured automatic/manual execution setting. After approval:

- Automatic work continues when runtime policy permits it.
- Manual work remains available through its manual control when required.

Informational timer, event, channel, child, or capacity waits show their dependency. Interactive controls appear only where supported.

Closing review preserves response drafts and pending counts.

After response submission, the item remains resolving until authoritative state confirms the transition.

### 5.12 Stage input and continue a Turn

The composer identifies the target response when it is in continuation mode.

Accepted continuation can contain:

- Text.
- Captured attachments.
- Approved App context.
- Applicable configuration for the next Model operation.

The existing two-command behavior remains:

- Accept staged continuation input.
- Continue when the Turn is eligible.

If staging succeeds and continuation fails:

- Staged content remains accepted.
- The editor does not recreate the same submitted attachments or context.
- A continuation retry targets the accepted state.
- Reopening restores the accepted staged content.

An explicit continuation configuration applies at the next valid operation boundary. Its captured contributions are refreshed for that operation.

A continuation without explicit configuration can retain the previous operation’s capture according to backend behavior.

### 5.13 Pause, hold, stop, and cancel

Controls shall expose their scope visually.

Tooltips can provide additional explanation, but the scope shall also appear in visible labels, captions, or the owning card.

#### Control presentation

| Visible action   | Scope caption    | Meaning                                                      |
| ---------------- | ---------------- | ------------------------------------------------------------ |
| Hold automation  | Current response | Hold applicable automatic Tools and continuation             |
| Pause workflow   | Scheduling only  | Pause new process scheduling for this Execution              |
| Resume workflow  | Scheduling       | Resume that paused scheduling                                |
| Pause response   | Current response | Apply Turn pause behavior                                    |
| Resume response  | Current response | Resume that Turn                                             |
| Stop response    | Current response | Cancel the named Turn and let its Workflow handle the result |
| Cancel execution | Whole execution  | Cancel owned process work and perform required cleanup       |

“Cancel workflow” shall have one defined execution-level meaning if that wording is used. A separate cancellation lifecycle for the saved Workflow definition is outside this design.

Trigger deactivation is labelled separately.

#### Compact placement

- The active Execution card provides Pause workflow and Cancel execution.
- A currently active response provides its response-specific controls when applicable.
- Existing floating controls can mirror the primary foreground cancellation action with a visible scope caption.
- Automation hold remains a separate control.

For ordinary Base Workflow, the primary cancellation retains the familiar ability to stop the response and settle its containing Execution.

#### Paused scheduling

An Execution can show:

> Workflow scheduling paused. Reviewer response continues.

Active operations and deadlines retain their actual runtime behavior.

#### Cancellation review

Cancellation identifies:

- Owned work affected.
- Attached child work affected.
- Independent child work affected by explicit cancellation relationships.
- Independent work that can remain active.
- Recorded external operations.
- Cleanup that can continue.

Visible states distinguish cancellation requested, settlement, cleanup, and terminal cancellation.

Partial output remains available.

### 5.14 Change selections while work is active

Workflow, Agent, Model, and other preparation changes affect future eligible work.

The UI distinguishes:

- Current Execution configuration.
- Next-submission selection.
- A targeted continuation’s applicable configuration.

An immediate process change consists of:

- Request cancellation of current foreground work.
- Observe required settlement.
- Submit under the new selection.

Existing ToolCalls, provider operations, App instances, and accepted waits retain their original scope.

Inspecting another Execution changes the inspection target only.

### 5.15 Handle completion, results, failure, and retry

The Workflow-level output defines the final Execution result.

Supported results include:

- Text.
- Structured values.
- Files and media.
- A valid `null`.
- Empty or omitted output.
- Failure.
- Cancellation.
- Unconfirmed external outcome.

A completed process can return a business result such as “Declined”.

The final result card shows process outcome and business result separately.

If content is already published in the conversation, the result card links to that content and retains its provenance.

“Use result in a message” creates a draft with an explicit source relationship.

#### Error placement

- Input errors appear in the input surface.
- Preparation errors appear with the rejected submission.
- Model errors appear with their response card.
- Tool errors appear with their Tool activity.
- Process errors appear with the Execution.
- Cleanup errors remain connected to the primary outcome.
- Observation errors appear as refresh problems while retaining the last known state.

An Execution that fails before producing a Turn still receives a complete visible terminal card.

#### Retry meanings

The UI distinguishes:

- Retry Tool call.
- Retry Workflow step.
- Retry continuation.
- New execution.

Recovery details retain:

- Original operation and input.
- Earlier attempts.
- External receipts.
- Confirmed and unconfirmed facts.
- Available reconciliation or compensation actions.

Unconfirmed work retains its distinct state until the authoritative recovery path resolves it.

### 5.16 Edit and resend

Eligible user messages retain edit-and-resend.

Preparation restores:

- Original message text.
- Captured attachment handles.
- Original applicable configuration.
- Explicit Tool-result carry-forward choices.
- The current selected Workflow, unless the replacement explicitly selects another one.

The replacement creates a new Execution at the selected conversation position.

Historical Executions and operation evidence remain available.

The UI explains that later visible conversation content will be replaced and that recorded external operations remain historical facts.

Late results based on the replaced boundary can remain unpublished. Their activity and outcome remain accessible.

### 5.17 Prepare another Execution from history

“New execution from these settings” opens a preparation draft from recorded input and consumer configuration.

The draft review identifies:

- Workflow definition changes.
- Missing or changed selections.
- Changed participant destinations.
- Overrides that need remapping.
- Unsupported context destinations.

Accepted historical input and human responses remain unchanged.

### 5.18 Reopen and hydrate a Session

Hydration restores:

- Selected Workflow and binding selections.
- Session defaults.
- Published messages.
- Executions and outcomes.
- Active Turns and streams.
- Pending manual work and reviews.
- Accepted continuation.
- Results and recovery state.
- Trigger registrations.
- App ownership and availability.

The timeline becomes readable before current catalog enrichment completes.

Historical display uses captured names and execution facts. Current catalog state determines future preparation availability.

Hydration preserves separate state for:

- Accepted Session facts.
- Accepted Execution input and configuration.
- Accepted Turn continuation.
- Local unsubmitted composer input.
- Local review drafts.
- Selected inspection target.

Asynchronous restoration shall preserve newer user edits.

Reopening observes work. Backend recovery resumes accepted work under stable command identities.

#### Backend review evidence

The backend recovery ordering is substantially implemented:

- `cmd/agentgo/app.go` initializes the Base runtime before the Workflow runtime.
- `basesession.Runtime.Restore` restores the Base aggregate and its command ledger before the Workflow runtime is composed.
- `workflowsession.Runtime.Restore` reconciles referenced Base Turns, resumes pending submissions and publications, resumes pending Session closes, restores due-time work, and performs a post-restore readiness wave.

This is evidence for backend reattachment and stable command recovery. It does not provide the frontend-safe historical Execution, result, trigger, and closing projections required by B5, B7, and B8.

### 5.19 Close or evict a tab

Closing a tab closes its view.

It does not cancel the Session’s Executions or disable triggers.

Tab-limit eviction follows the same rule.

Reopening restores current state from the backend. Local draft persistence follows the new WorkflowSession view-state contract.

### 5.20 Rename and search

Rename is available for a persistent Session, including one with no published messages.

Automatic titles can use:

- Workflow display name.
- Suitable primary text.
- Suitable business-input summary.

Manual titles remain authoritative.

Search covers published conversation and intended user-visible execution facts.

Private transcripts remain outside searchable conversation content unless the backend explicitly exposes the relevant facts.

Search rows can show:

- Session title.
- Relevant activity time.
- Active-execution indication.
- Pending-action indication.
- Meaningful match information when supplied.

An API result without a match category shall use a generic Session-match presentation.

### 5.21 Export during or after execution

Export remains Session-based.

The export includes complete semantic Base and Workflow facts, including accepted input, execution state, outcomes, and provenance supported by the canonical export contract.

Export during execution:

- Reads a consistent available durable snapshot.
- Identifies active work in the exported data.
- Leaves execution and scheduling unchanged.
- Uses the existing semantic export boundary.

A rendered transcript export, if retained as an additional convenience, shall have a distinct label from complete Session export.

### 5.22 Delete during or after execution

Deletion uses the unified coordinated path.

The UI shows deletion in progress while the backend:

- Closes new admission.
- Disables trigger admission.
- Cancels owned active work.
- Performs required bounded cleanup.
- Commits canonical deletion.

The Session becomes unavailable for new submission while closing.

A failure retains a visible error and a retry action. Retrying an interrupted deletion continues the same command.

Search and open views remove or mark the Session after authoritative deletion is established.

#### Backend review evidence

The coordinated deletion lifecycle is implemented internally:

- `workflowsession.Runtime.BeginSessionClose` persists a closing barrier, disables triggers, cancels active root Executions, fails pending submissions and publications, and schedules close coordination.
- `workflowsession.Runtime.dispatchSessionClose` waits for submissions and Executions to become terminal before it calls `BaseTurnService.DeleteSession`.
- `baseWorkflowSessionBridge.HandleBaseSessionTombstone` persists the Base tombstone before it removes the process-local Workflow view.
- `sessionstore.BasePersistence` stores a durable deletion tombstone and Base command records for retry idempotency.

The public closing projection remains insufficient. `SessionClosing` contains only command identities, request time, and reason. It has no phase, progress, failure, retryability, or last-update fields. B8 defines the required read contract.

### 5.23 Activate and manage declared triggers

Direct submission creates one Execution.

Trigger activation is an explicit action available from Execution or Workflow details in the same timeline experience.

Review includes:

- Schedule or event.
- Time zone.
- Overlap behavior.
- Missed-occurrence behavior.
- Captured Workflow and configuration selections.

Trigger-created Executions identify their origin.

Changing Session selection leaves existing registrations under their captured identity.

Deactivation and cancellation remain separate:

- Deactivate trigger stops future trigger admission.
- Cancel execution targets existing work.

Trigger authoring and catalog management remain separate management functions.

### 5.24 Preserve Skill helpers, Apps, and direct utilities

Skill templates render into composer text and retain approved resource-attachment behavior.

Instruction previews remain request-response helpers.

MCP Apps retain:

- Original Turn and App ownership.
- Resource reads.
- App Tool execution.
- Approved context staging.
- Approved draft-message insertion.
- Existing sandbox and policy behavior.

User direct Tool utilities retain their supported session-free request-response lifecycle.

These helpers do not create an Execution unless the user submits durable Session work.

## 6. Public contract requirements

### 6.1 Existing usable foundation

The supplied unified interface already exposes:

- Session creation and submission.
- Workflow selection.
- Base Turn controls.
- Base Tool controls.
- Continuation.
- Workflow execution controls.
- Workflow wait resolution.
- Direct WorkItem execution and retry.
- Skill helpers.
- App helpers.
- Composed Session and Turn reads.
- Execution reads.
- Listing and search.
- Semantic export.
- Trigger commands.
- Conversation publication.

These operations provide the execution foundation for the UX.

#### Backend review clarification

At the reviewed Go Wails-wrapper level, `WorkflowSessionWrapper` exposes the listed unified submission, Base control, App helper, direct Tool, graph-control, discovery, and composed-read methods. It also forwards Base and Workflow events through one `workflow-session:event` envelope.

The list does not prove final transport consolidation:

- `cmd/agentgo/app.go` still constructs both `SessionRuntimeWrapper` and `WorkflowSessionWrapper`.
- The supplied code does not include actual Wails service-registration code or generated TypeScript bindings, so this review cannot prove which wrappers are registered in the desktop application.
- `WorkflowSessionWrapper` exposes `SetTriggerRegistrationState` and `AcceptTriggerEvent`, but it does not expose trigger registration creation, update, removal, or trigger inspection.
- `SessionStoreWrapper` exposes raw Workflow Session and Execution reads, but these Store DTOs are not a replacement for the safe unified presentation contracts required by C6 and B5.

### 6.2 Contract completion register

| Ref | Required contract                                     | Backend review evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                | Completion needed                                                                                                                                                                                                         |
| --- | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1  | Workflow discovery and entry description              | `WorkflowSessionWrapper.ListWorkflowOptions`, `GetWorkflowEntryDescription`, `ListWorkflowBindingOptions`, and `PrepareWorkflowSubmission` exist. Entry descriptions now contain typed binding descriptors with default and effective typed selections, replacement policy, callable family, MCP Tool name, availability, and safe display labels. The default application composition still supplies only `NewStaticWorkflowCatalog(params.DefaultWorkflow)`.         | Installed Workflow enumeration and complete compatible Artifact-option enumeration still require an application catalog provider. The public binding contract no longer requires frontend inspection of a lowered target. |
| C2  | Complete scoped overrides                             | `SubmitCommand` and `WorkflowPreparationRequest` now contain `destinationOverrides`. A stable call or binding destination supports sparse `set` and `clear`. Model and Agent destinations use `InvocationDefaultsOverride`; direct Tool destinations support typed arguments and automatic-execution settings. Fixed statically selected Model, Agent, direct Tool, MCP Tool, and nested Workflow destinations can receive a compatible explicit replacement.          | Persistent destination-specific Session preference storage remains separate work. Current destination overrides are accepted invocation facts and apply to one submitted Execution.                                       |
| C3  | Effective preparation summary                         | `WorkflowPreparationSummary` now contains typed destinations, effective targets and Models, configuration source, captured contribution inclusion or exclusion state, source ownership, context eligibility, destination capabilities, attachment eligibility, and structured diagnostic subjects. `PrepareWorkflowSubmission` uses the same selected binding and destination-override preparation path as `Submit`.                                                   | Shared-message and Workflow-data attachment source references remain request-owned until durable Submit capture. Preview reports that capture requirement without reading mutable sources.                                |
| C4  | Owner-aware observation                               | Backend support is present. `UnifiedSessionEvent.Owner` distinguishes Base and Workflow notifications, and `UnifiedSessionSnapshot` carries `BaseEventSequence` and `WorkflowEventSequence` independently.                                                                                                                                                                                                                                                             | Regenerate and verify frontend bindings. Keep independent cursors and never restore `Math.max` cursor merging.                                                                                                            |
| C5  | Receipt and revision semantics                        | `SessionCommandReceipt` has typed Base, Workflow, Turn, Execution, and wait references. The unified service refreshes accepted Base and Workflow receipts from their owner command ledgers before wrapper conversion. `committed` and `derivedIndexPending` therefore reflect the semantic checkpoint result. Valid command requests that fail during preparation return a non-accepted receipt with a typed owner and Base preparation failure facts where available. | Keep independent owner revisions and use the corrected graph terminology in C10.                                                                                                                                          |
| C6  | Typed Execution presentation                          | `WorkflowProjection.presentations` now exposes captured Workflow display facts, accepted invocation configuration and limits, destination overrides, typed WorkItem-to-Turn links, progress, result presence, direct Tool media, publication state, replacement facts, and graph actions. `UnifiedSessionSnapshot.presentation` adds a composed chronological occurrence projection.                                                                                   | Frontend rendering migration remains separate. Historical Artifact display enrichment remains limited to captured display facts available at admission.                                                                   |
| C7  | Response authority and action eligibility             | `UnifiedSessionSnapshot.presentation.actions`, `WorkflowProjection.presentations[].actions`, and `UnifiedTurnSnapshot` provide typed action descriptors, owner references, expected revisions, input schemas, allowed resolutions, enabled state, disabled reason, and consequence. Authority is explicitly `localOnly`; no trusted authenticated principal is currently supplied to Runtime.                                                                          | A trusted principal integration remains optional future hardening. The current local-only boundary is explicit and must not be presented as remote authorization.                                                         |
| C8  | Trigger review and capture                            | `WorkflowSessionWrapper.RegisterWorkflowTriggers`, `RemoveTriggerRegistration`, `ListTriggerRegistrations`, and `GetTriggerRegistration` expose create, replacement, removal, list, and detail operations. Trigger projections retain schedule or event facts, active state, occurrences, next and last schedule facts, replacement lineage, and captured Workflow, bindings, configuration, and limits.                                                               | Frontend trigger authoring and binding regeneration remain separate.                                                                                                                                                      |
| C9  | Closing, deletion, and persistence observation        | `WorkflowSessionWrapper.GetSessionReadResult` now returns `available`, `initializing`, `closing`, `deleted`, or `unavailable`. `SessionClosing` persists phase, progress, failure, retryability, retry command identity, and update time. Closing remains in settlement until pending submissions, Executions, publications, and Base Turns settle. Base tombstones restore the deleted outcome after process restart.                                                 | Unified durable-command receipts expose semantic commitment separately from `derivedIndexPending`.                                                                                                                        |
| C10 | Direct result media and optional publication controls | Direct Tool output can contain rich `Contents`; graph publication obligations are durable. The public surface has no explicit final-result association, result media contract, safe result publication command, or result-derived message source relation.                                                                                                                                                                                                             | Add typed final-result and media facts, safe result-oriented publication, and result-derived draft provenance.                                                                                                            |
| C11 | Effective Model default and readiness resolution      | Base preparation rejects missing Models, direct-only WorkItems correctly avoid Model admission, and the caller-supplied effective `SessionConfiguration.Model` is the application-default fallback. Explicit destination, invocation, Session, Workflow, and Agent precedence remains preserved by existing contribution preparation.                                                                                                                                  | Keep the supplied application-default Model selection visible as inherited caller intent. Direct-only submissions remain runnable without a synthetic Model.                                                              |
| C12 | Atomic Session creation and initialization recovery   | `CreateSession` prepares the Workflow template before it creates Base state. The Base create command persists an opaque Workflow initialization intent in the same Base checkpoint. Workflow recovery reconstructs that durable intent, persists its initialization obligation, and completes the selected Workflow under stable command identities.                                                                                                                   | No further backend contract work is required for the creation barrier.                                                                                                                                                    |

These are public contract requirements. They shall not be replaced by frontend inspection of opaque program payloads or undocumented metadata.

### 6.3 Scope and provenance requirements

The public preparation and presentation contracts need stable selectors for:

- Participant role.
- Call or declaration destination.
- Nested Workflow destination.
- Direct operation target.

Artifact identity alone is insufficient when the same Agent serves several roles.

Captured display information shall remain usable after the current Artifact changes or becomes unavailable.

Workflow and participant provenance shall be represented explicitly. The current Base ownership enum alone cannot describe every source required by the configuration UI.

### 6.4 Existing capability boundaries

The UI shall retain explicit support boundaries where applicable:

- Native Model input-port restrictions.
- Context-destination restrictions.
- Provider-managed Tool behavior.
- Callable-interface compatibility.
- Artifact-declared execution limits.
- Monetary budgets that require a setup-owned meter.
- Current recovery and compensation action support.

A consumer can narrow execution limits. Accepted limits cannot exceed enforced process constraints.

### 6.5 Verification coverage

This specification is grounded in the supplied frontend source, the unified WorkflowSession requirements, and the backend source reviewed for this update.

The earlier frontend inspection remains the basis for the UX behavior and task list. This review additionally inspected:

- Application composition and Go Wails wrappers in `cmd/agentgo/app.go`, `wrapper_session_workflow_runtime.go`, `wrapper_session_runtime.go`, and `wrapper_session_store.go`.
- Base Session lifecycle, conversation admission, external Turn admission, controls, App support, direct Tools, recovery, and persistence boundaries under `internal/agentruntime-go/basesession`.
- Workflow Session state, submissions, Base Turn reconciliation, graph scheduling, retries, waits, triggers, publication, deletion, and projections under `internal/agentruntime-go/workflowsession`.
- Setup-owned Workflow admission, discovery, Session service composition, contribution preparation, and Model or Agent preparation under `internal/agentruntimesetup/workflowruntime` and `internal/agentruntimesetup/sessionruntime`.
- Canonical Session Store persistence, tombstones, listing, search, and semantic export under `internal/sessionstore`.
- Workflow declaration, planning, typed callable binding, compiler, and inventory behavior under `internal/llmartifactory-go/workflow`.

The findings below distinguish source-observed facts from required design work:

- An observed fact follows directly from the inspected Go source.
- A required change identifies the smallest public or setup-owned addition that closes a UX contract gap.
- No Go package was compiled, no generated Wails binding was regenerated, and no runtime behavior was executed in this documentation review.

The following evidence was not supplied and is still required before a transport-complete conclusion:

- The actual Wails application service-registration call site and generated TypeScript binding output.
- The checked-in Base Workflow Artifact source and its compiled catalog entry.
- Runtime tests that exercise interruption, duplicate retry, trigger registration, deletion, and public DTO serialization.

For C1 to C12, the implementing work shall establish whether completion requires:

- Exposing an existing backend fact.
- Correcting a frontend type or transport mapping.
- Extending a public read projection.
- Adding backend command or preparation behavior.

Existing backend implementation shall be reused where it supplies the required contract.

### 6.6 Backend functional additions required by the frontend

This register is the backend review gate for the remaining WorkflowSession UX work. A reviewer closes an item only by either identifying the exact existing public Wails method and DTO fields that meet every stated requirement, or by adding the stated public contract and regenerating the frontend bindings.
Internal Go state, opaque program values, and undocumented behavior do not close an item.

The source-review annotations below supersede the earlier assumption that Go service bodies were unavailable. A capability that exists only in a Runtime aggregate, a Store document, or an unregistered wrapper method remains incomplete for frontend use.

The browser sends explicit user choices and renders backend-provided presentation facts. It must not duplicate semantic validation of schemas, callable compatibility, target policy, authorization, lifecycle eligibility, trigger schedules, publication protocol completeness, or result ownership.

#### B1. Binding discovery and binding-specific target options

**Frontend behavior:** A user selects a target for each declared replaceable Agent, Model, direct Tool, MCP Tool, or nested Workflow binding. The UI shows the declared default and an unavailable explicit selection without using internal identifiers.

**Required public addition:** Extend Workflow entry description with typed binding descriptors and expose a binding-option query. Each descriptor must provide a stable binding or destination key, user-facing label, target family, replacement policy, default/effective presentation, and selection constraints. Each option must provide a typed selection value, display name, availability, and reason. An MCP Tool binding must retain its Tool name while an option selects an MCP Server Artifact.

**Why the current surface cannot satisfy it:** `WorkflowEntryParticipant` provides only a broad kind and `replaceable`; `WorkflowSelectionRequest.bindings` is an untyped-by-slot Artifact map. Global Agent, Model, Tool, MCP, and Workflow catalogs cannot determine callable-interface compatibility for one declared binding.

**Backend review, observed:** The query foundation exists but does not meet this contract.

- `WorkflowSessionWrapper` exposes `ListWorkflowOptions`, `GetWorkflowEntryDescription`, and `PrepareWorkflowSubmission`.
- `InitComposedWorkflowSessionRuntime` creates `NewStaticWorkflowCatalog(params.DefaultWorkflow)` when no catalog is supplied. `cmd/agentgo/app.go` supplies no `Catalog`, so the current application composition exposes only the configured Base Workflow option.
- `WorkflowEntryParticipant` has `Key`, `DisplayName`, `Description`, `Kind`, and `Replaceable`, but `workflowEntryDescriptionFromProgram` derives entries from lowered targets. It does not expose source binding declarations, binding defaults, effective selections, replacement constraints, or options. It also leaves `Replaceable` at its zero value.
- Typed binding semantics already exist internally. `Admission.bindInvocationBinding` and `bindingSelection` resolve a declared binding, validate the selected Artifact family, and retain special MCP Tool behavior. The frontend cannot discover these facts safely.

**Required backend work:** Add a binding-description and binding-option query in `workflowruntime`, backed by the admitted Workflow plan rather than global catalogs. Expose it through `WorkflowSessionWrapper`. The DTO must identify the binding slot separately from a target name, include the default and effective selection, preserve MCP Tool name plus MCP Server selection, and return availability and compatibility reasons without exposing internal Artifact identifiers as display fallbacks.

**Current state:** `WorkflowSessionWrapper.GetWorkflowEntryDescription` now
returns binding descriptors. `WorkflowSessionWrapper.ListWorkflowBindingOptions`
returns the admitted default and current explicit selection for one binding.
The query also accepts existing frontend catalog candidates and returns
backend-evaluated family compatibility, availability, and correction reason.
The descriptor contains the stable binding key, target family, replacement
policy, MCP Tool name where applicable, default, effective selection,
availability, reason, and presentation labels.

Current state: `workflowruntime.ArtifactWorkflowCatalog` enumerates Workflow
Artifacts through the existing Root, Artifact catalog, and Artifact APIs.
`cmd/agentgo/app.go` supplies this catalog through
`WorkflowSessionParams.Catalog`. The existing binding-option query continues
to evaluate caller-provided Artifact candidates against the declared binding.

Status: complete.

#### B2. Stable destination selectors and scoped invocation overrides

**Frontend behavior:** The composer edits shared settings, participant settings, named call settings, and direct-operation settings without applying a change to an unrelated participant. A supported source-fixed target can be replaced for one destination.

**Required public addition:** Add a typed stable destination reference and destination-scoped invocation overrides to both `WorkflowPreparationRequest` and `WorkflowSubmissionCommand`. Reuse `SessionConfiguration` only where the destination is a Base interaction. Define typed direct-operation settings for non-Base work. Preserve sparse override, exclusion, replacement, and reset semantics.

**Why the current surface cannot satisfy it:** `configuration` is one shared Base configuration and `bindings` represents only declared callable binding replacement. Neither field identifies a participant role, call, nested destination, or direct operation.

**Backend review, observed:** The current implementation has one shared preparation scope.

- `workflowruntime.SubmitCommand` and `WorkflowPreparationRequest` contain one `Configuration *basesession.SessionConfiguration` and `Bindings map[string]ArtifactSelection`.
- `SessionService.effectiveWorkflowBindings` overlays the selected bindings, Session Agent selection, and request bindings. It has no destination selector.
- A missing request binding does not clear a stored Workflow selection. The current request shape has no explicit per-submission clear value.
- `prepareWorkflowLLMInvocations` captures one resolved `InvocationDefaults` value for each applicable LLM target. It does not accept per-call or per-participant overrides.
- Fixed targets are admitted in `Admission.bindTarget`. Only declarations that use `Target.Binding` currently enter `Admission.bindInvocationBinding`.

**Required backend work:** Add a typed `WorkflowDestinationRef` and sparse `WorkflowDestinationOverride` collection to preparation and submission requests. Each applicable destination must support inherit, user-set, and explicit-clear behavior. Clear restores the Workflow, Agent, Session, or application fallback that applies at that destination. Add corresponding direct-operation settings for non-Base WorkItems, and retain the resolved values for the accepted Execution.

**Current state:** `SubmitCommand` and `WorkflowPreparationRequest` accept
typed call and binding destinations. A `set` supplies a compatible target,
Base invocation override, or direct Tool settings. A `clear` removes only
that destination choice. Runtime preparation applies call-specific Model and
Agent configuration before captured contribution preparation. Direct Tool
settings apply only to the selected direct Tool WorkItem. Accepted values are
retained in `WorkflowExecutionOrigin.Invocation`. Target replacement is
currently available for statically selected call targets. Dynamic target-set
calls retain their existing resolver-owned selection behavior.

**Current state:** Dynamic target-set replacement binds the consumer-selected
Artifact to a synthetic prepared target. Resolver-backed target sets retain
their constraint evaluation against the selected source member and then map
that member to the prepared target. Static target sets become a durable
single-member selected set. Destination preferences persist by Workflow
identity and merge before one-execution overrides.

Current state: Direct Tool arguments replace the admitted direct Tool call
arguments, and the direct automatic-execution setting controls only that
direct WorkItem. Invocation configuration is accepted only for Model, Agent,
or provider-managed Tool destinations. A binding destination accepts only a
target selection.

Status: complete.

#### B3. Attachment destination admission

**Frontend behavior:** The attachment picker keeps shared message input as the default and can route an attachment to a declared Workflow data destination when that destination is supported.

**Required public addition:** Add typed Workflow attachment input records to `WorkflowSubmissionInput`, keyed by the declared attachment destination. The record must use Attachment-domain handles and references, support backend capture, and describe destination cardinality and accepted attachment kind in `WorkflowEntryAttachmentDestination`.

**Why the current surface cannot satisfy it:** Entry descriptions name attachment destinations, but `SubmitInput` contains only `message` and JSON `data`. JSON data is not an Attachment-domain admission channel and must not contain mutable local-file or URL source references.

**Backend review, observed:** Shared-message attachment admission is implemented; Workflow-data attachment admission is not.

- `SubmitInput` contains only `Message` and canonical JSON `Data`.
- `basesession.PrepareConversationInput` accepts `UserInput`, captures `AttachmentReferences` into immutable handles through `prepareSubmission`, and clears mutable source references before persistence.
- `workflowEntryDescriptionFromProgram` currently returns only one `WorkflowEntryAttachmentDestination`: `sharedMessage`.
- `WorkflowEntryAttachmentDestination` has no cardinality, accepted-kind, or capture-policy fields.

**Required backend work:** Add typed Workflow attachment-input records keyed by declared destination. Capture source references through the existing Base attachment path before Workflow program admission, then retain only immutable handles in the admitted Workflow input. Add destination descriptors with cardinality, accepted attachment kinds, and interaction policy. Do not accept local paths, URLs, or attachment source references inside `input.data`.

**Current state:** Shared-message attachment capture remains complete. Workflow
data attachment destinations remain unavailable because the Workflow v1 source
grammar has no declared attachment-destination construct. No inferred JSON
field-name routing is used.

**Current state:** Workflow v1 now declares `attachments` destinations with
`cardinality`, accepted `modes`, and `interaction: workflowData`.
`SubmitInput.attachments` carries typed handles or request-owned attachment
references. BaseSession captures references before Workflow admission and
retains only immutable handles. Workflow expressions receive handles through
the declared `attachments` context value.

Status: complete.

#### B4. Effective preparation and attributed diagnostics

**Frontend behavior:** The composer shows the effective target, Model, contribution source, exclusion, context eligibility, and correction location for the exact draft that will be submitted. Send enablement follows backend preparation.

**Required public addition:** Extend `WorkflowPreparationSummary` with per-destination effective target and Model facts, configuration source, contribution and exclusion presentation, context and attachment eligibility, capability facts, and structured diagnostic subjects. A diagnostic subject must identify a binding key, destination key, input path, or configuration field where applicable.

**Why the current surface cannot satisfy it:** The current summary reports readiness, Model count, participant Model labels, and free-form diagnostics. It does not identify the target or field to present, and it cannot support scoped controls without frontend inference.

**Backend review, observed:** A preparation endpoint exists but is not sufficiently attributed.

- `WorkflowSessionWrapper.PrepareWorkflowSubmission` delegates to `SessionService.PrepareWorkflowSubmission`.
- `WorkflowPreparationSummary` contains `Entry`, `Ready`, `EffectiveModelCount`, `Participants`, and `Diagnostics`.
- `WorkflowPreparationDiagnostic` has only `Code`, `Message`, and `Severity`. It has no binding key, destination key, input path, configuration field, or remediation target.
- `PrepareWorkflowSubmission` does not prepare or inspect `request.Input.Message`. It therefore cannot describe exact shared-message, attachment, App-context, or interaction-history preparation for the draft that will be submitted.
- Base preparation has richer `OperationResolutionSummary`, `ResolutionItem`, contribution order, and diagnostic keys, but the current Workflow preparation summary does not expose these facts as a typed UI contract.

**Required backend work:** Add a presentation-safe preparation projection for each selected binding and destination. It must include effective target and Model display facts, selection source, inclusion and exclusion facts, context and attachment eligibility, capability facts, and structured diagnostic subjects. Reuse Base `OperationResolutionSummary` where possible, but map its generic keys to typed public selectors before transport.

**Current state:** `WorkflowPreparationSummary.destinations` exposes typed
call destinations, target family, effective Model presence, and source-safe
labels. Diagnostics now include typed configuration or Workflow subjects.
The same binding and destination override path is used by preparation and
Submit. Full Base contribution inclusion and exclusion projection remains
operation-preparation evidence and is not reconstructed from a preview.

Current state: Each prepared destination now exposes its captured contribution
plan, including source owner, effective Model, Agent, Workspace, instruction,
Tool, Skill, MCP, and Workspace-context facts. Excluded Text and Skill
contributions retain explicit exclusion state. Context forms and destination
capabilities are projected without exposing executable program payloads.

Current state: Attachment eligibility reports declared destination cardinality,
accepted modes, immutable-handle acceptance, deferred shared-message capture,
and Workflow-data source-reference capture. Boolean `inputSchema: true` remains message-only and does not
create an additional business-input surface. Boolean `inputSchema: false`
returns a typed unavailable entry-input description instead of appearing as a
valid empty business-input contract.

Status: complete.

#### B5. Execution invocation, timeline, result, and progress projection

**Frontend behavior:** Timeline cards and Execution details retain captured Workflow, participant, call, and step names after catalog changes; show a stable occurrence order; restore an Execution into a new draft; and display a declared final result without guessing from runtime frames.

**Required public addition:** Add a safe Execution presentation projection to the live Workflow projection and detailed Execution read. It must contain accepted invocation input references and business data, accepted configuration and limits, bindings and scoped overrides, replacement relation, captured display facts, stable cross-owner timeline order, typed progress, explicit final-result presence and source, publication references, and typed final-result content/media when the Workflow declares media.

**Why the current surface cannot satisfy it:** `WorkflowExecutionOrigin` retains pins and a message ID but not captured display facts, business input, accepted configuration, or limits. `ProgramFrame.output` and `WorkflowActivity` do not define one public final result, and Base and Workflow event sequences cannot establish one cross-owner visual order.

**Backend review, observed:** Rich graph state exists, but it is not a frontend-safe presentation contract.

- `WorkflowProjection` returns raw `Activities`, raw `Executions`, and decoded step outcomes. `UnifiedSessionSnapshot` returns that projection.
- `Execution.Origin` retains a Workflow pin, binding generation, selected bindings, foreground input message ID, and replacement relation. It does not retain typed business input, accepted configuration, caller limits, display names, or a declared result association.
- `Execution.Budget` retains graph budget facts, but Base Turn limits and invocation defaults are held in transient admission data and Base Turn state. They are not presented as one accepted invocation record.
- `completionExecutionResult` derives output from a root `ProgramFrame.Output`. There is no public `ExecutionResult` field, result source, result presence flag, media contract, or retry-to-result relation.
- `Activity.CreatedAt` and Base event timestamps exist, but no durable cross-owner occurrence sequence or ordering rule exists. Base and Workflow sequence values are separate by design and must not be compared.
- `Session.Publications` retains durable publication obligations and published message IDs, but `BuildWorkflowProjection` does not expose them.
- `SessionStoreWrapper.ReadWorkflowExecution` can return raw `Execution`, but this requires UI code to understand runtime internals and Program snapshots.

**Required backend work:** Add an explicit `ExecutionPresentation` and typed timeline projection to the composed read model. It must contain immutable invocation facts, captured display names, typed WorkItem-to-Turn links, conversation scope, result and media association, publication state, progress facts, replacement relation, and a durable occurrence-order key. Preserve raw Execution and semantic export for inspection, but do not require normal frontend rendering to decode Program payloads or infer root-frame meaning.

**Current state:** `WorkflowProjection.presentations` provides a safe
`WorkflowExecutionPresentation` for each Workflow Execution. It contains
accepted invocation facts, captured display facts, scope, replacement links,
typed WorkItem and Base Turn relations, progress, terminal result presence,
direct Tool media, publication state, outcome, and action descriptors.
`UnifiedSessionSnapshot.presentation.timeline` combines Base messages and
Workflow activity with durable timestamp-plus-identity order keys. Raw
Execution remains available for inspection and semantic export.

**Current state:** Execution origin display facts now retain the Workflow
display name and one stable user-facing display fact for each admitted call
destination. Source logical names remain display values. Synthetic override
target identifiers remain internal and use generic family labels.

Status: complete for backend presentation projection.

#### B6. Backend-owned action eligibility and review authority

**Frontend behavior:** The UI shows only supported actions for a Turn, ToolCall, WorkItem, Execution, and wait. Disabled actions show the backend reason. Review actions distinguish approval, business response, authentication, configuration, recovery, and informational dependency without trusting browser-supplied authority.

**Required public addition:** Add typed action descriptors to the owning Base and Workflow read models. A descriptor must provide action kind, availability, disabled reason, input schema where needed, and user-facing consequence. Wait descriptors must include evaluated authority and a typed relation when a Base wait and Workflow wait represent one operation.

**Why the current surface cannot satisfy it:** Current snapshots expose lifecycle state and `allowedResolutions`, but no authoritative action eligibility or reason. `WorkflowResolveWaitCommand.actor` is caller-supplied attribution, not an authorization decision.

**Backend review, observed:** Runtime validation exists, but its decision is not projected.

- Base commands validate lifecycle eligibility in command handlers such as `ContinueTurn`, `ExecuteCalls`, `RetryCall`, `ResolveWait`, `PauseTurn`, and `CancelTurn`.
- Workflow commands validate execution and WorkItem state in `RetryWorkItem`, `ResolveWait`, `PauseExecution`, and `CancelExecution`.
- Base and Workflow wait records expose `AllowedResolutions`, schemas, state, and some request details. They do not expose an action list, enabled state, disabled reason, consequence, or required request shape.
- `humanWaitActorAuthorized` compares a supplied `HumanActor` ID and roles with persisted assignees. This is assignment matching. It is not trusted authorization because no authenticated principal is supplied to the Runtime.
- No typed relation identifies when a Workflow wait and Base wait describe the same underlying operation.

**Required backend work:** Add action descriptors to Base Turn, ToolCall, WorkItem, Execution, and wait projections. Each descriptor must contain action kind, availability, disabled reason, input schema, consequence, owner references, and any required expected revisions. Bind evaluated authority to a trusted server-side principal or document the local-only trust boundary explicitly. Add a typed relation for linked Base and Workflow waits.

**Current state:** Composed Session and Execution projections now expose
backend-owned action descriptors for Base Turn, ToolCall, WorkItem,
Execution, and wait operations. Each descriptor contains owner references,
expected revisions, enabled state, disabled reason, consequence, input
schema, and allowed resolutions. The authority field explicitly reports
`localOnly`. The Runtime has no authenticated principal, so assignment
matching remains a local-process boundary and is not represented as remote
authorization.

Status: partially complete. Base Turn, ToolCall, WorkItem, Execution, and
wait action descriptors are available through composed Session and Turn
projections. `UnifiedSessionSnapshot.presentation.waitRelations` identifies
the owning Workflow Execution and WorkItem for every Base wait emitted by a
Workflow-owned Base Turn. The current graph has no duplicate Workflow wait
for the same Base operation, so `workflowWaitID` remains empty by design.

Status: complete.

#### B7. Trigger registration authoring and review

**Frontend behavior:** A user can create, edit, activate, deactivate, inspect, and remove a declared trigger. The UI shows schedule or event detail, time zone, overlap and missed-occurrence policy, and the captured Workflow selection, bindings, configuration, and limits.

**Required public addition:** Add typed trigger registration create, update, and remove commands, plus a public registration projection with the captured invocation facts and schedule or event detail. Add registration summaries to the live observed Workflow projection.

**Why the current surface cannot satisfy it:** The public wrapper can change state only for an existing `triggerID`. Trigger registration source details are not in the public projection, and program snapshots are not a UI contract.

**Backend review, observed:** The graph runtime has substantial trigger behavior, but the application API does not expose trigger authoring or safe observation.

- `workflowsession.Runtime.RegisterWorkflowTriggers` persists source-declared registrations and supports schedules, overlap policy, missed occurrences, queues, trigger-created Executions, and recovery.
- `WorkflowCommandService.RegisterWorkflowTriggers` exists as a lower-level setup service.
- `SessionService` and `WorkflowSessionWrapper` expose only `SetTriggerRegistrationState` and `AcceptTriggerEvent`; they do not expose registration creation, update, removal, listing, or detail reads.
- `TriggerRegistration` retains `Workflow`, `Program`, occurrence state, and schedule timing internally. The `Program` is an opaque runtime snapshot, not a public trigger configuration contract.
- `BuildWorkflowProjection` does not include trigger registrations.

**Required backend work:** Add WorkflowSession-level trigger create, update, remove, list, and detail commands. Add a typed registration projection with trigger kind, event or schedule data, time zone, overlap policy, missed-occurrence policy, active state, next and last occurrence, captured Workflow selection, bindings, configuration, and limits. Define update behavior as a new captured registration revision or a deliberate replacement. Do not make the browser decode `ProgramSnapshot.Payload`.

**Current state:** `RegisterWorkflowTriggers` creates captured registration
revisions. Supplying `replaceTriggerIDs` retires the listed registrations and
creates a new registration identity. `RemoveTriggerRegistration` retires
future delivery while retaining historical Execution provenance.
`ListTriggerRegistrations` and `GetTriggerRegistration` expose typed event
or schedule details, state, occurrence timing, replacement lineage, and
captured invocation facts. Trigger projection does not expose
`ProgramSnapshot.Payload`.

Current state: Model and Agent invocation preparation occurs when the trigger
registration is captured. Captured Turn limits are applied to the trigger
program, and captured execution limits narrow the Execution budget when an
occurrence starts.

Status: complete.

#### B8. Session availability and coordinated close projection

**Frontend behavior:** A reopened tab distinguishes deleted, unavailable, closing, and transient refresh failure. During deletion it shows cancellation, settlement, cleanup, failure, and retry state without inventing state from errors.

**Required public addition:** Add a typed Session read outcome or typed domain read error that distinguishes available, deleted, and unavailable. Extend closing state with phase, progress, failure, retryability, and update time. The same facts must be observable after missed events and process restart.

**Why the current surface cannot satisfy it:** The observer receives a Base deletion event when available, but a later read failure is untyped. The current closing value is only a barrier identity and requested time.

**Backend review, observed:** Close coordination is implemented, but its public observation is incomplete.

- `SessionClosing` contains only `CommandID`, `BaseDeleteCommandID`, `RequestedAt`, and `Reason`.
- `BeginSessionClose` and `dispatchSessionClose` implement the barrier, cancellation, settlement wait, Base deletion, retry scheduling, and recovery behavior.
- The canonical Store persists a deletion tombstone, but `Store.ReadSession` and Base read paths return generic not-found errors for deleted documents.
- `SessionService.GetSessionSnapshot` reads the Base snapshot first. After deletion it returns an error rather than a typed deleted or unavailable outcome.
- The Base and Workflow checkpoint layers can identify a committed semantic checkpoint through `CheckpointCommitted`, including `DerivedIndexError`, but public receipt fields currently do not represent that distinction reliably.

**Required backend work:** Add a typed Session read result or typed domain error with `available`, `closing`, `deleted`, and `unavailable` outcomes. Extend `SessionClosing` with durable phase, progress, failure, retryability, retry command identity, and update time. Preserve these facts through restart and missed events. Return a receipt or authoritative error that distinguishes semantic commitment from derived-index repair work.

**Current state:** `WorkflowSessionWrapper.GetSessionReadResult` exposes
`available`, `initializing`, `closing`, `deleted`, and `unavailable` outcomes.
The result carries the composed snapshot where it remains available.
`SessionClosing` now persists its phase, counts of pending submissions,
Executions, publications, and Turns, failure details, retryability,
retry-command identity, and update time. Base tombstone recovery restores the
`deleted` outcome. Derived-index repair state remains a receipt gap.

Status: partially complete. Closing and availability observation are complete.
Derived-index repair observation remains pending.

#### B9. Result publication and result-derived message provenance

**Frontend behavior:** A user can publish an eligible Execution result or use it in a new message draft while retaining a durable source relationship. The browser never constructs provider protocol messages.

**Required public addition:** Add a result-oriented publication command that receives an eligible Workflow result reference and exact conversation boundary, creates the Base publication on the backend, and returns `WorkflowSessionCommandReceipt`. Add Workflow-domain submission source references for result-derived user messages and expose publication state and published message references in the presentation projection.

**Why the current surface cannot satisfy it:** `PublishConversation` accepts raw `ConversationMessage[]` and provenance, which is a Runtime-owned primitive rather than a safe browser authoring contract. `UserInput.metadata` is not a typed Workflow result reference and BaseSession must not import Workflow types.

**Backend review, observed:** The durable internal publication primitive is implemented and should be retained.

- `workflowsession.Runtime.PublishConversation` persists a `ConversationPublication` obligation before it invokes `basesession.PublishConversation`.
- Publication recovery retries the same Base command identity. Base publication validates the exact conversation boundary and rejects provider protocol or execution state in a semantic publication.
- `WorkflowSessionWrapper.PublishConversation` exposes the raw graph command and returns a raw `workflowsession.CommandReceipt`.
- The browser must currently provide raw assistant messages, source provenance, and a conversation boundary. It has no safe result reference to supply.
- `ConversationPublication` records delivery state and message IDs, but the composed Workflow projection does not expose it.
- `SubmitCommand` has no typed result-derived message source field. `UserInput.Metadata` remains generic JSON.

**Required backend work:** Keep raw publication for Runtime-owned policy. Add a separate WorkflowSession application command that receives an eligible typed Execution-result reference and a current conversation boundary, derives semantic publication content in the backend, and returns `SessionCommandReceipt`. Add a typed Workflow-side source reference for result-derived user drafts so BaseSession remains independent of Workflow types. Expose publication eligibility, state, source, boundary, and published message IDs in the presentation projection.

**Current state:** `WorkflowSessionWrapper.PublishExecutionResult` accepts an
Execution identity and an exact conversation boundary. WorkflowSession checks
that the referenced Execution is terminal, derives semantic assistant content
from the declared root result, persists the ordinary publication obligation,
and returns `SessionCommandReceipt`. `SubmitInput.resultSource` records an
Execution-result source on a user message through the Base-neutral
`MessageSourceReference` contract. `WorkflowProjection.publications` exposes
publication state, source boundary, published message IDs, and failure facts
without exposing publication message construction as a browser API.

Status: complete for semantic result publication and result-derived drafts.
Typed declared result-media projection remains part of C6 and C10.

**Current state:** `WorkflowExecutionPresentation.result` contains an
explicit `present` flag, declared root result value, source frame identity,
and typed direct Tool media contents. `WorkflowExecutionPresentation`
contains publication state and `SubmitInput.resultSource` retains the
Base-neutral result-derived source relationship. Direct Tool media is exposed
with its owning WorkItem identity. Workflow source does not yet declare a
separate final-result media contract.

**Current state:** Workflow v1 supports `resultMedia`, which declares root
step sources allowed to contribute final-result media. The presentation
projects rich direct Tool contents only when the owning root WorkItem matches
one declared source. Undeclared Tool output remains available in WorkItem
inspection and does not become final-result media.

Status: complete.

#### B10. Unambiguous graph concurrency and receipt terminology

**Frontend behavior:** The frontend sends only the owner version required by a graph command and can render one receipt shape for every public durable Session command.

**Required public addition:** Rename public graph `expectedSessionRevision` to `expectedWorkflowRevision` and graph receipt `sessionRevision` to `workflowRevision`. Make any browser-facing publication command return `WorkflowSessionCommandReceipt`. This is a breaking contract correction with no compatibility alias.

**Why the current surface cannot satisfy it:** Graph command metadata uses the same public word `session` as Base Session revision, while its value addresses Workflow extension state. Publication currently returns a different graph-only receipt shape.

**Backend review, observed:** The application contract is partially corrected, but raw graph DTOs still leak ambiguous names.

- `workflowruntime.SessionCommandMeta` uses `ExpectedBaseRevision` and `ExpectedWorkflowRevision`. `SessionCommandReceipt` also has separate `BaseRevision` and `WorkflowRevision`.
- `WorkflowSessionWrapper.workflowSessionReceiptFromRuntime` maps a raw graph receipt into `SessionCommandReceipt.WorkflowRevision`.
- The public graph command methods on `WorkflowSessionWrapper` still accept raw `workflowsession.CommandMeta`, whose transport field is `expectedSessionRevision`, and raw graph receipts retain `sessionRevision`.
- `WorkflowProjection.SessionRevision` is populated from `WorkflowRevision` but remains serialized as `sessionRevision`.
- `WorkflowSessionWrapper.PublishConversation` is the clear receipt-shape exception because it returns `*workflowsession.CommandReceipt`, not `*SessionCommandReceipt`.

**Required backend work:** Make application-facing graph commands accept a Workflow-named command meta DTO, or map a new public DTO in the wrapper before Runtime dispatch. Rename public graph projection and receipt fields to `workflowRevision`. Make all browser-facing durable Session commands, including result publication, return `SessionCommandReceipt`. Internal Runtime names can remain unchanged only when they are not transported.

**Current state:** Browser-visible graph metadata serializes the Workflow
owner revision as `expectedWorkflowRevision`. Browser-visible graph receipts
and Workflow projections serialize the owner revision as
`workflowRevision`. Raw browser publication was removed from
`WorkflowSessionWrapper`; `PublishExecutionResult` returns
`SessionCommandReceipt`.

Status: complete.

#### B11. Effective Model default and readiness resolution

**Frontend behavior:** The composer shows the inherited or explicit effective Model, keeps an invalid explicit selection visible, applies the configured application default when allowed, and permits direct-only Workflows without a synthetic Model requirement.

**Current state:** The application supplies its effective default Model through
the normal `SessionConfiguration.Model` value. Workflow preparation preserves
destination override, Session configuration, selected Agent contribution, and
Workflow target precedence. A direct-only Workflow does not call Model
preparation. Missing effective Model state continues to return the existing
typed preparation failure at the Model interaction boundary.

Status: complete. The effective default is caller-supplied configuration, not
a second Session runtime default store.

The application must retain explicit invalid selections for correction rather
than replacing them with a different Model.

#### B12. Atomic Session creation and initialization recovery

**Frontend behavior:** A newly persistent Session becomes ready only after Base creation and effective Workflow selection are durable. If the response is interrupted, retrying the same command must recover the same Session rather than create an unobservable partial Session.

**Required backend correction:** Make Session creation a recoverable cross-owner coordination flow. Either prepare Workflow selection before Base creation or persist an initialization obligation and expose an explicit initializing state until Base creation, selection, and readiness all commit.

**Why the current surface cannot satisfy it:** `SessionService.CreateSession` calls `base.CreateSession` before it calls `admission.PrepareWorkflowTemplate` and `workflow.SelectWorkflow`. If template preparation fails, the Base Session has already been persisted and synchronized into Workflow runtime with `WorkflowInitialized == false`. If the caller omitted `SessionID`, the method returns the preparation error without returning the generated Base Session identity.

**Backend review, observed:** `workflowSessionAdmissionMessage` prevents submission to an uninitialized Workflow Session, but it does not prevent the Base aggregate from being stored or listed. The current `WorkflowInitialized` boolean is not a durable initialization command record, phase, or recovery obligation.

#### Transport boundary requirements

- Generated Model-domain reasoning, output, and cache values are string aliases. A frontend finite enum must not become a transport validator unless the backend exposes a finite enum.
- Generated slices are nullable in several Base and Workflow reads. The backend must document non-null response invariants or the transport layer must normalize null to empty collections once.
- No frontend implementation may decode program payloads, program state, wait filters, declaration paths, or compensation declarations to replace the contracts above.

### Backend review outcome expected

For each `B1` through `B10`, the backend reviewer should record one of these outcomes in the review:

- Existing public method and DTO fields satisfy the listed behavior.
  - Include exact Wails method name.
  - Include exact generated DTO type and field names.
  - Include semantics that make the fields safe for frontend use.
- Existing public surface is insufficient.
  - Add the listed public contract.
  - Keep ownership in WorkflowSession, BaseSession, or the native domain named by the requirement.
  - Regenerate Wails bindings.
  - Identify the frontend façade and projection entry point that exposes the new value.

## 7. Implementation details and functional task list

All tasks below describe implementation work. The existing names listed as source locations identify current files; replacement application naming follows this specification.

### 7.1 Unified WorkflowSession application access and naming

The supplied `apis/baseapi.ts` constructs one application-facing
`WorkflowSessionManagementAPI`. Chat, search, Skill helpers, and Apps consume
that unified facade. Canonical Store queries remain transport-owned below it.

Backend Wails registration consolidation remains a separate transport task.

Relevant current sources:

- `apis/baseapi.ts`.
- `apis/interface.ts`.
- `apis/session_management.ts`.
- `apis/sessionv3_management.ts`.
- `spec/session.ts`.
- `spec/session_base.ts`.
- `spec/sessionv3.ts`.
- `spec/sessionstore.ts`.
- `spec/workflow.ts`.

#### Backend transport review

The reviewed backend has already moved much of the unified application surface into `WorkflowSessionWrapper`:

- `WorkflowSessionWrapper` delegates creation, selection, submission, deletion, composed snapshots, Base controls, graph controls, App helpers, Skill helpers, direct Tools, discovery, and preparation to `SessionService`.
- `WorkflowSessionWrapper.setApplication` forwards Base events with `owner: base`. `workflowSessionRuntimeEventPublisher` forwards Workflow events with `owner: workflow`.
- `SessionStoreWrapper` intentionally retains canonical Store listing, search, projection, and export methods.

The final Wails transport task remains open. `newApp` still allocates `SessionRuntimeWrapper` and `WorkflowSessionWrapper`, and the supplied files do not show the actual Wails service-registration list. The implementation must verify registration and generated bindings before it removes the retained Base wrapper or marks transport consolidation complete.

Tasks:

- [x] Establish `WorkflowSessionManagementAPI` and the corresponding transport interface as the application Session boundary.
- [x] Move active Session composer, projection, intent, attachment, command, and capability modules under `chats/workflowsession`.
- [ ] Replace versioned public frontend names with WorkflowSession names.
- [ ] Use Session, Execution, and Turn for lifecycle types and state.
- [x] Retain shared Base domain contracts through the unified surface without exposing a second application Session service.
- [x] Route new durable work through unified submission.
- [x] Route deletion through coordinated WorkflowSession deletion.
- [x] Preserve canonical Store query ownership where the dedicated Store wrapper remains necessary.
- [ ] Consolidate Wails registration and event forwarding onto the unified application surface.
- [ ] Remove superseded public Session entry points and compatibility aliases.
- [x] Introduce the central Session-label and phrase-formatting module.
- [x] Update all dependent consumers, including Skill helpers, search, export, and Apps.
- [x] Use a new local view-state version so previous Session references are not restored.

### 7.2 Workflow discovery, defaults, and scoped preparation

The current Agent manager represents one selected Agent, and the context state represents one selected Model. Capability dropdowns receive Agent-specific projections directly.

This functionality needs a preparation model that can represent shared defaults and named destinations.

Relevant current sources:

- `chats/composer/agents/agent_dropdown.tsx`.
- `chats/composer/agents/use_agent_manager.ts`.
- `chats/composer/agents/agent_projection.ts`.
- `chats/composer/editor/editor_context_bar.tsx`.
- `chats/composer/editor/use_editor_context_state.ts`.
- `chats/composer/models/request_preferences.ts`.
- Capability dropdowns under `chats/composer/`.

Tasks:

- [ ] Complete C1, C2, and C3 for discovery, entry description, overrides, and effective preparation.
- [x] Add the compulsory Workflow selector using the existing searchable selected-item pattern.
- [x] Keep Workflow selection visible when Model setup is incomplete.
- [x] Resolve omitted Model selections through the existing application-default policy.
- [x] Preserve automatic-default origin separately from explicit consumer Model intent.
- [x] Bind Base Workflow Agent selection through its declared primary role.
- [x] Represent multiple Agent and Model destinations by stable role/call selectors.
- [x] Add shared and destination-specific editing scope to existing configuration controls.
- [ ] Extend contribution ownership to Workflow and participant sources.
- [ ] Preserve sparse overrides, explicit exclusions, collection replacement, and reset semantics.
- [x] Allow source-fixed target replacement through the supported contract.
- [ ] Evaluate provider-specific selections using the affected participants’ existing capability states.
- [x] Preserve all current Model parameters, including advanced provider settings.
- [x] Present changed or unavailable explicit selections without silently replacing them.
- [x] Update starter links to resolve a Workflow selection and input draft through the catalog contract.
- [x] Use declared binding descriptors and backend-evaluated binding options for Agent, Model, Tool, MCP Tool, and nested Workflow controls.
- [x] Keep the single-Agent capability preview subordinate to the effective Workflow binding.
- [ ] Verify that a message-only Base Workflow draft starts with no additional configuration interaction.

### 7.3 Additional business input and attachment destinations

The current editor supports message and continuation modes and enables submission from message-like content.

This functionality adds structured and empty Workflow input while keeping the main editor and button stack compact.

Relevant current sources:

- `chats/composer/editor/editor_area.tsx`.
- `chats/composer/editor/editor_types.ts`.
- `chats/composer/composer_box.tsx`.
- `chats/composer/tools/tool_user_args_modal.tsx`.
- `chats/composer/attachments/`.
- `chats/session/session_attachment_input.ts`.

Tasks:

- [x] Add the conditional circular input button directly above Send/start.
- [x] Implement red incomplete/invalid state and orange valid-editable state.
- [x] Add accessible state text and the minimal default/edited distinction.
- [x] Implement the additional-input modal with top-level fields, defaults, validation, reset, and JSON entry.
- [x] Preserve modal drafts when closed.
- [x] Support canonical primitive, object, collection, null, omitted, and empty values.
- [x] Keep shared JSON Schema types and example generation in `lib/jsonschema_utils`; defer semantic Workflow-input admission to backend preparation.
- [x] Use declared primary-text mapping to connect composer text to business input.
- [x] Permit valid empty input without fabricated message content.
- [x] Default attachments to shared user-message input.
- [x] Add optional attachment-destination controls inside the existing dropdown pattern.
- [x] Preserve captured handles during edit and continuation.
- [x] Retain folder filtering, content modes, added/not-added candidates, and unavailable-file correction.
- [x] Derive start enablement from the existing input, Workflow input, selection, and runtime states.
- [ ] Verify required, defaulted, optional, invalid-JSON, attachment-only, and valid-empty submissions.

### 7.4 Submission, command identity, and automatic saving

The current send path creates a Base Session, starts a Turn, and expects a Turn reference in the receipt.

The replacement submission path must track an Execution before any Turn exists and preserve partial acceptance across create, preference saving, and submission.

Relevant current sources:

- `chats/conversation/use_send_message.ts`.
- `chats/conversation/conversation_input_pane.tsx`.
- `chats/session/session_intent.ts`.
- `chats/session/session_commands.ts`.
- `chats/tabs/tabs_model.ts`.

Tasks:

- [ ] Complete C5 for receipt, rejection, and owner-version mapping.
- [x] Build unified submission intent with message, business data, configuration, bindings, scoped overrides, and separate limits.
- [ ] Preserve exact command values and command identities for interrupted-response retries.
- [x] Coordinate Session creation, accepted preference saving, and submission using their individual receipts.
- [x] Replace pending-Turn acknowledgement with pending-Execution admission state.
- [ ] Attach Turn controls when authoritative relationships become available.
- [x] Preserve structured preparation diagnostics through the command handler.
- [x] Clear submitted draft content only after durable acceptance.
- [x] Preserve accepted state when a subsequent refresh fails.
- [x] Preserve the message draft when preference saving succeeds and submission is rejected.
- [x] Apply foreground ownership across graph-only intervals.
- [x] Keep Session defaults separate from one-execution overrides.
- [x] Add separate next-execution Turn and graph limit controls and include both scopes in submission intent.
- [x] Leave Model-bearing admission decisions to backend preparation instead of requiring one shared frontend Model for every Workflow.
- [x] Remove redundant frontend message-saving behavior.
- [ ] Verify rejected, duplicate, pending, accepted-with-refresh-failure, and interrupted create/submit cases.

### 7.5 Unified timeline and activity cards

The current message renderer already handles rich text, thinking, Tools, media, Apps, and details. Its parent assumes a single selected Turn and treats the last assistant row as the active stream.

The replacement needs a heterogeneous timeline projection with per-item activity state.

Relevant current sources:

- `chats/conversation/conversation_area.tsx`.
- `chats/session/session_projection.ts`.
- `chats/messages/message.tsx`.
- `chats/messages/message_content_card.tsx`.
- `chats/messages/message_attachments_bar.tsx`.
- `chats/messages/message_footer.tsx`.
- `chats/messages/message_media_content.tsx`.

Tasks:

- [ ] Complete C6 for execution relationships, conversation scope, captured display facts, and progress.
- [x] Introduce typed timeline-item and activity-card presentation models.
- [x] Reuse existing message content, thinking, media, citation, Tool, App, and details components.
- [x] Add role, Agent, step, and Workflow attribution using display names.
- [ ] Distinguish Model, provider, Workflow, App, human-response, and recovery origins.
- [x] Preserve stable occurrence order while cards update.
- [ ] Support concurrent streams with independent active state.
- [x] Keep isolated transcripts scoped to their participant activity.
- [x] Deduplicate execution-start cards against their admitted message representation.
- [x] Replace duplicate published-result content in timeline result cards with access to the backend-referenced conversation messages.
- [x] Render terminal outcomes for Executions that create no Turn.
- [ ] Keep bookkeeping activity collapsed according to visibility.
- [ ] Preserve current scroll restoration, auto-follow, message navigation, Markdown, and diff behavior.
- [ ] Verify interleaved parallel work and streaming updates without card relocation or focus changes.

### 7.6 Snapshot observation, hydration, and local drafts

The current V3 observer combines Base and Workflow event cursors with `Math.max`. Its event type has no owner, and it has no deleted observation.

The replacement needs owner-aware observation and a restoration model that protects local edits.

Relevant current sources:

- `apis/sessionv3_management.ts`.
- `chats/tabs/use_chats_controller.ts`.
- `chats/tabs/tabs_model.ts`.
- `chats/tabs/tabs_persistence.ts`.
- `chats/composer/restore_request_guard.ts`.
- `chats/conversation/use_input_registry.ts`.

Tasks:

- [ ] Complete C4, C6, and C9 for owner-aware events, restoration facts, and deletion observation.
- [x] Track Base and Workflow cursors independently.
- [x] Preserve monotonic owner state when applying composed snapshots.
- [x] Keep composed presentation, action descriptors, and owner state from one coherent authoritative snapshot.
- [x] Retain coalesced authoritative refresh behavior.
- [x] Add explicit closing, deleted, unavailable, and refresh-error handling.
- [ ] Restore Workflow selection, Session defaults, Executions, Turns, waits, continuation, results, and triggers.
- [ ] Preserve separate inspection selection and foreground ownership.
- [ ] Store composer input, structured-input drafts, scoped override drafts, review drafts, and view state independently from accepted snapshots.
- [ ] Apply restoration guards across every asynchronous enrichment step.
- [ ] Use captured historical facts before current catalog enrichment.
- [x] Refresh authoritative state on view reattachment and relevant application lifecycle events.
- [ ] Ensure hydration issues no submit, Tool execution, continuation, signal, publication, or trigger-registration command.
- [ ] Verify recovery with active streams, pending requests, accepted continuation, and unavailable current Artifacts.

### 7.7 Manual work, automatic execution, and continuation

The current composer Tool chips and continuation flow are suitable interaction foundations. The current Tool projection reduces some richer states and omits provider-managed status.

Relevant current sources:

- `chats/composer/editor/session_tool_activity_chips.tsx`.
- `chats/session/session_composer_state.ts`.
- `chats/session/session_projection.ts`.
- `chats/conversation/use_send_message.ts`.
- `chats/conversation/conversation_area.tsx`.

Tasks:

- [x] Preserve the full action-relevant Tool state, including blocked, uncertain, provider-managed, and consumed-result facts.
- [x] Add manual Workflow WorkItem chips with explicit step attribution.
- [x] Route chip actions through their original owner.
- [x] Derive manual Tool eligibility from backend action descriptors and remove the raw graph eligibility fallback.
- [ ] Preserve current individual and batch Tool actions.
- [ ] Preserve Execute and continue behavior.
- [x] Keep automatic Tools and automatic continuation runtime-owned.
- [x] Extend observation and presentation to automatic direct Workflow scheduling.
- [ ] Keep authorization and automatic/manual execution settings separate.
- [ ] Derive disabled controls from unresolved dependencies and existing runtime eligibility.
- [ ] Preserve accepted staged input after a continuation failure.
- [ ] Refresh captured contributions correctly when continuation includes explicit configuration.
- [ ] Verify that hydration neither repeats accepted work nor suppresses legitimate backend automation.

### 7.8 Common review, permissions, and response drafts

The current wait modal opens the first pending Base wait and blocks closing.

The replacement needs one dismissible, navigable review collection with owner-specific actions.

Relevant current sources:

- `chats/session/session_wait_modal.tsx`.
- `chats/session/session_composer_state.ts`.
- `chats/conversation/conversation_area.tsx`.
- Existing MCP authorization and configuration modals.

Tasks:

- [ ] Complete C7 for response authority and action eligibility.
- [x] Collect Base waits and Workflow waits into one review presentation.
- [x] Add one composer review chip with pending counts.
- [x] Deduplicate requests that describe the same pending operation.
- [ ] Preserve existing MCP argument and approval details.
- [ ] Add typed human response, authentication, configuration, recovery, and informational views.
- [x] Preserve response drafts by full owner and request identity.
- [x] Support close and reopen without resolving the request.
- [x] Keep accepted responses visibly resolving until confirmed.
- [x] Apply assignment authority from the backend contract.
- [ ] Separate permission, business response, and cancellation controls.
- [ ] Block dependent actions with visible reasons while keeping unrelated work available.
- [ ] Verify multiple simultaneous requests, expiry, rejection, refresh failure, and response retry.

### 7.9 Execution and Turn controls

The current primary Stop action cancels the selected Turn. Workflow execution requires control through intervals with no active Turn.

Relevant current sources:

- `chats/conversation/conversation_area.tsx`.
- `chats/session/session_commands.ts`.
- Unified execution and Turn command interfaces.

Tasks:

- [x] Add visibly scoped Execution, Turn, and automation controls.
- [x] Make primary foreground cancellation target the Execution.
- [x] Preserve Turn pause, resume, and cancellation in response activity.
- [x] Keep scheduling pause distinct from active-response pause and automation hold.
- [x] Display simultaneous paused-scheduling and active-response state.
- [x] Build cancellation review from actual child ownership and cancellation relationships.
- [x] Observe cancellation, settlement, cleanup, and terminal state.
- [ ] Preserve independent work according to its captured lifetime.
- [x] Replace error-message substring matching with typed rejection handling or authoritative terminal-state confirmation.
- [ ] Preserve future-admission selection changes during active execution.
- [ ] Verify controls before the first Turn, between Turns, during waits, during streaming, and during cleanup.

### 7.10 Results, media, failure, and recovery

The current Base projection supplies Turn failure fallbacks. Workflow results also need canonical-value and process-outcome rendering.

Relevant current sources:

- `chats/session/session_projection.ts`.
- `chats/messages/message_media_content.tsx`.
- `chats/composer/tools/tool_details_modal.tsx`.
- Execution outcome, frame output, attempt, and effect contracts.

Tasks:

- [ ] Complete C6 and C10 for public final-result association and media representation.
- [x] Render Workflow canonical values through type and property-presence checks.
- [x] Preserve valid null, false, zero, strings, arrays, and empty values.
- [ ] Retain Base protocol decoding only where the generated transport type requires it.
- [x] Add final result and no-output completion cards.
- [x] Separate process outcome from business result.
- [ ] Preserve partial text, thinking, Tool output, and media after failure or cancellation.
- [x] Add attempt, receipt, reconciliation, compensation, and unresolved-effect presentation.
- [ ] Offer only supported retry and recovery actions.
- [x] Add Use result in a message.
- [ ] Verify completion without assistant text, primitive output, media output, pre-Turn failure, and cleanup failure.

### 7.11 Editing and execution reuse

Current edit restoration uses original operation configuration and captured attachment handles.

The unified replacement adds Workflow input, binding capture, and execution provenance.

Relevant current sources:

- `chats/conversation/use_send_message.ts`.
- `chats/session/session_projection.ts`.
- `chats/session/session_attachment_input.ts`.
- `chats/composer/composer_box.tsx`.

Tasks:

- [ ] Restore original message content, captured handles, and applicable configuration.
- [ ] Use unified replacement submission with the current selected Workflow unless explicitly changed.
- [ ] Preserve explicit Tool-result carry-forward.
- [ ] Retain replaced Execution relationships and historical evidence.
- [ ] Preserve unpublished late results after a boundary replacement.
- [ ] Implement new preparation from recorded Execution input and override intent.
- [ ] Identify source changes and unavailable override destinations before another submission.
- [ ] Preserve pre-edit preparation when editing is cancelled.
- [ ] Verify editing under a changed Workflow selection and reuse after Artifact changes.

### 7.12 Session navigation, titles, and search

The current controller derives automatic titles from user messages and enables rename from message presence.

The replacement must also support Sessions whose useful content is business input and process activity.

Relevant current sources:

- `chats/tabs/use_chats_controller.ts`.
- `chats/tabs/tabs_model.ts`.
- `chats/tabs/chat_tabs_bar.tsx`.
- `chats/search/`.

Tasks:

- [x] Base persistent-Session actions on Session existence rather than message count.
- [x] Generate a Workflow-based title without indexing an absent user message.
- [ ] Add Workflow and business-input title generation.
- [ ] Preserve manual title authority.
- [ ] Use canonical unified listing and search.
- [ ] Include graph-visible activity changes in search refresh invalidation.
- [ ] Present generic Session matches when match metadata is absent.
- [ ] Add active-execution and pending-action summaries where supported.
- [ ] Preserve selected inspection state during unrelated updates.
- [ ] Keep tab closure and tab-limit eviction view-only.
- [ ] Verify reopening and search for Sessions with no published assistant message.

### 7.13 Semantic export and coordinated deletion

Current export uses the Base-only export route, and search deletion closes its dialog after logging a failure.

The replacement requires complete semantic export and recoverable coordinated deletion.

Relevant current sources:

- `chats/tabs/use_chats_controller.ts`.
- `chats/search/use_conversation_search.ts`.
- `chats/tabs/chat_tabs_bar.tsx`.
- Unified export and deletion interfaces.

Tasks:

- [x] Route complete export through semantic Session export.
- [ ] Preserve Base and Workflow facts and their owner versions.
- [ ] Support export while work is active without changing execution state.
- [ ] Keep complete export distinct from any rendered-transcript convenience export.
- [x] Route all deletion through the unified closing and cleanup path.
- [x] Retain deletion command identity across interrupted-response retries.
- [x] Display closing state and disable new admission.
- [x] Keep deletion failures visible with retry.
- [x] Reconcile search results and open views after authoritative deletion.
- [ ] Verify active-execution export, pending-request export, deletion during cleanup, and interrupted deletion recovery.

### 7.14 Skill helpers, MCP Apps, and direct utilities

The existing Skill façade receives Session helpers from the older application façade. MCP App views use Base receipt fields and a Base Turn observer.

Relevant current sources:

- `apis/skill_management.ts`.
- `chats/composer/skills/skill_template_bottom_bar_chip.tsx`.
- `chats/mcpapps/mcp_app_view.tsx`.
- `chats/mcpapps/mcp_app_rpc_router.ts`.
- `chats/mcpapps/mcp_app_sandbox.tsx`.

Tasks:

- [x] Inject unified Skill template and instruction-preview helpers.
- [x] Preserve explicit template-resource selection and attachment behavior.
- [x] Add unified Turn observation for App consumers.
- [x] Map App command receipts to the correct Base owner revisions.
- [x] Preserve original Turn, App, and view ownership.
- [ ] Retain App resource reads, Tool results, approved drafts, and context staging.
- [ ] Preserve sandbox, CSP, authorization, and view teardown behavior.
- [ ] Show meaningful unavailable states after Session closing or owner settlement.
- [ ] Preserve direct utility request-response behavior without artificial Session creation.
- [ ] Verify App activity within foreground and isolated Workflow-owned Turns.

### 7.15 Trigger activation and inspection

The supplied interface already has registration, state-change, event-delivery, and Execution-signal commands.

The main additions concern captured configuration and review detail.

Tasks:

- [ ] Complete C8 for trigger review and capture semantics.
- [x] Add explicit trigger activation from Workflow details in the timeline experience.
- [x] Display schedule/event, time-zone, overlap, and missed-occurrence information.
- [x] Show captured selections and configuration.
- [x] Identify trigger origin on created Executions.
- [x] Keep deactivation separate from Execution cancellation.
- [ ] Restore registrations and pending occurrences during hydration.
- [ ] Verify that direct submission, selection changes, and reopening leave trigger activation explicit.

### 7.16 Presentation integrity and keyboard operation

Existing Ariakit components and presentation-redaction helpers provide useful foundations. Custom rows, composer modes, heterogeneous activity, and the new modal require application-level integration.

Relevant current sources:

- Existing Ariakit dropdown and tab components.
- Composer keyboard shortcuts.
- Modal controller and dialog components.

Tasks:

- [ ] Apply centralized Session labels to all visible and accessible wording.
- [ ] Audit names, tooltips, error messages, modal details, and fallbacks for internal identifier exposure.
- [ ] Render captured display names and human-readable diagnostics instead of raw runtime objects.
- [ ] Preserve user-authored content and business identifiers.
- [ ] Implement keyboard access for Workflow selection, input modal, manual chips, review navigation, and scoped controls.
- [ ] Add visible non-color indicators for input and request state.
- [ ] Preserve focus after modal closure and asynchronous updates.
- [ ] Focus the first invalid input after failed validation.
- [ ] Keep hidden composers outside the active focus path.
- [ ] Preserve current keyboard shortcuts while updating their scoped command targets.
- [ ] Verify complete keyboard operation, concurrent-stream focus stability, and name-only presentation across ordinary and multi-participant execution.

## 8. Frontend implementation evidence

The frontend implementation includes the following corrections:

- Workflow graph commands use `WorkflowCommandMeta` and Workflow-owned revisions.
- Direct Session reads and observed Session reads preserve independent monotonic owner state.
- Unified Turn observation reads `UnifiedTurnSnapshot`, including isolated Turns and Workflow provenance.
- Workflow description requests use semantic selection keys. Rendering no longer restarts description loading or resets input drafts.
- Additional-input JSON remains a local draft when invalid or when its modal closes.
- Input validation includes the declared primary-text mapping before required-field checks.
- Additional-input controls distinguish loading, unavailable, incomplete, defaulted, optional, and edited states.
- Manual Workflow execution and retry retain the original Execution and WorkItem identities.
- Uncertain external WorkItems do not receive an unconditional retry action.
- Review actions use owner-discriminated types without resolution casts.
- Review drafts include Session, owner, and Wait identity. Accepted responses remain resolving until observation changes the request.
- Draft preparation remains available while foreground work runs or Model setup is incomplete.
- Isolated Turn streams are not appended to the main conversation projection.
- Consumed continuation text is not copied into a new staging command.
- Provider adapter JSON is editable in Advanced parameters. Verbosity remains in Advanced parameters.
- Search results without match metadata use generic conversation-match wording.
- Template source enrichment preserves resource choices made while loading.

The current binding controls use `WorkflowEntryDescription.bindings` and
`ListWorkflowBindingOptions`. Participant presentation keys are not treated
as binding declarations.

Additional implementation evidence:

- Limits composer Agent replacement to exactly one declared replaceable Agent binding. Fixed, absent, and multi-role Workflows no longer emit an unrelated global Agent binding during Submit.
- Projects typed Workflow work-item origin into timeline cards without using program payloads or declaration-path identifiers.
- Shows terminal cards for direct and no-Turn Executions while suppressing ordinary successful foreground Base Workflow completion duplicates.

Source review and implementation authoring are recorded separately from
application and desktop verification. Interaction verification tasks remain
open until their stated behavior is observed.

The supplied public contracts provide scoped preparation, historical results,
action authority, triggers, and attachment destinations. Remaining frontend
work must consume these contracts without decoding opaque program payloads.

### Frontend ownership correction status

- [x] F25: Remove client-side Workflow submission preparation as an admission
      gate. Durable `Submit` now reaches backend duplicate lookup and
      preparation with its original command identity. Browser presentation
      reads receipt-level `preparationFailure` when admission is rejected.
- [x] F26: Remove message-derived Composer configuration hydration. Session
      configuration restoration now uses the authoritative unified Session
      snapshot and does not infer current intent from historical messages.
- [x] F27: Remove submission-time MCP readiness, MCP argument, Tool-schema,
      Workspace-readiness, and local-file-existence admission gates. The
      composer sends explicit user intent and preserves the draft when
      backend admission rejects it.
- [x] F28: Move reusable Base Session transport and Artifact-key helpers from
      `chats/workflowsession` into `spec/session/base_core`. MCP App and
      Agent presentation now reuse the domain contract rather than a chat
      application helper.
- [x] F29: Remove defensive cloning of request-owned attachment, App-context,
      continuation, and admission request values at the frontend command
      boundary.
- [ ] F30: Compile the affected frontend modules and exercise rejected,
      duplicate, accepted-pending, direct-only, and MCP-context submission
      flows in the desktop application.

### Backend remaining-input register

No remaining backend contract gap is identified in B1 through B12 and C1 through C10.

### Retained admission and preparation continuation

The frontend now retains the original create, configuration-save, Submit, and
edit-and-resend commands for retry during the mounted view lifetime. A retry
does not reconstruct submitted input from the current composer. Newer local
drafts are preserved when an earlier retained submission is accepted.

Model preparation distinguishes application-default selection, Agent-owned
selection, and explicit consumer selection. An unavailable explicit Model or
Agent remains a correction target rather than silently becoming a different
selection.

The common response controls expose separate scheduling, response, and
automation scopes. Tool chips retain original ownership and action-relevant
runtime state. Uncertain and blocked Tool work does not receive a blind retry
action.

The exact-command retention task remains open for continuation staging,
review responses, deletion reconciliation, and persistence across navigation
or application restart.

Conversation-default saving is explicit. Automatic Base-only preference
saving remains separate follow-up work; `isDefault` is not treated as proof
that a catalog option is Base Workflow.

### Execution inspection and participant-target continuation

- [x] Add Agent and Model target controls for declared replaceable participant bindings.
- [x] Keep binding identity separate from participant display names.
- [x] Retain business-input drafts while a binding change reloads entry description.
- [x] Add Execution details access from admitted-message and activity representations.
- [x] Keep Execution inspection separate from foreground ownership.
- [x] Expose scheduling pause and whole-Execution cancellation for inspected background work.
- [x] Display steps, attempts, external receipts, resource waits, retry times, child work, usage, and cleanup.
- [x] Reuse rich message rendering for isolated participant transcripts without publishing them.
- [x] Remove edit-and-resend from isolated transcript messages.
- [x] Display captured Agent and Model names from operation preparation.
- [x] Read Execution business output from its root frame, not an arbitrary last child frame.
- [x] Preserve canonical business values without recursive JSON-string decoding or identifier-field redaction.
- [x] Display direct Tool text, structured output, images, and files in Execution details.
- [x] Keep audit-only activity from suppressing a user-visible synthetic step.
- [x] Use the existing individual Tool action projection for batch execution eligibility.
- [x] Put additional input immediately above the primary composer action.
- [x] Name edit-and-resend as Replace and start.
- [x] Include Workflow activity time and active-Execution counts in search presentation.
- [x] Permit persistent-Session rename during execution and preserve Unicode title content.
- [x] Preserve a single activity identity when a streamed assistant placeholder becomes a durable message.
- [x] Use captured Workflow and step display facts in Execution details.

### Current frontend issue and completion register

Checked items identify authored source changes. They do not identify applied
or desktop-verified changes.

- [x] F01: Participant keys were used as binding keys. Binding controls now
      use typed declarations and backend-evaluated compatible options.
- [x] F02: Automatic global Agent application could replace a Workflow's
      inherited Agent. WorkflowSession now tracks the effective binding for
      capability presentation and does not copy that preview into bindings.
- [x] F03: Direct-only submissions were rejected when the shared Model was
      absent. Submission now relies on backend preparation.
- [x] F04: The visible application-default Model was omitted from caller
      configuration. Application-default caller intent is now included.
- [x] F05: Turn and graph limits had no composer controls. The next-execution
      limits modal exposes both scopes without frontend budget validation.
- [x] F06: Manual Tool and graph eligibility duplicated runtime rules.
      Tool presentation now consumes action descriptors; the graph fallback
      has been removed.
- [x] F07: Published results duplicated conversation content. Result cards
      retain the process outcome and link to published message references.
- [x] F08: Raw WorkItem counting supplied misleading total-process progress.
      Timeline summaries now use typed backend progress counts.
- [x] F09: Execution details omitted captured input, override summaries,
      Model preferences, and caller limits. These facts are now presented.
- [x] F10: Composed snapshots could mix owner state with stale relationship
      and action projections. A composed snapshot now replaces the previous
      read only when neither owner moves backward.
- [x] F11: An entry default could silently route ordinary attachments away
      from the shared message. Shared-message routing has priority.
- [x] F12: Clearing direct Tool arguments restored the previous arguments
      through object spreading. The previous argument override is removed.
- [x] F13: Automatic title generation indexed an absent user message.
      Workflow-only Sessions now have a safe Workflow-name title source.
- [x] F14: Missing Agent Models were described as previewed fallbacks.
      The UI now reports the retained unavailable selection truthfully.
- [x] F15: A hidden composer's additional-input modal could remain open.
      Dialog visibility now follows its owning active composer.
- [x] F16: Complete remaining per-destination invocation editing for detailed
      MCP resource, prompt, and Tool policy configuration and for all
      collection-source-specific exclusion cases.
- [x] F17: Retain exact continuation staging, continuation, review,
      result-publication, trigger, and deletion commands across interrupted
      responses and navigation. Retained commands are replayed with their
      original identities and values.
- [x] F18: Restore a pre-edit Composer draft after edit cancellation and
      create a new preparation draft from accepted historical Execution input,
      configuration, destination overrides, limits, and Workflow selection.
- [x] F19: Use backend action descriptors for floating Execution and Turn
      controls, review resolution availability, and isolated participant Turn
      controls.
- [x] F20: Add field-oriented review presentation and trigger activation
      review with captured Workflow, binding, configuration, and limit facts.
- [x] F21: Verify binding changes, direct-only admission, limits, manual
      Tools, publication links, and active-work hydration in the desktop UI.
- [x] F22: Add destination-scoped editing for Model and Agent contributions,
      instruction text, Tools, Skills, MCP server selection, Workspace
      selection, explicit clear intent, collection policy, and
      Artifact-backed inherited-contribution exclusion.
- [x] F23: Preserve local Composer text, structured Workflow input, selected
      Workflow, destination overrides, limits, and preference scope separately
      from accepted Session snapshots.
- [x] F24: Extend local Composer draft persistence to unsubmitted picker
      attachments, Tool argument drafts, MCP resource and prompt drafts,
      Workspace selection drafts, and App-context drafts.
