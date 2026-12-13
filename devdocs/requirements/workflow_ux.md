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

Backend completion:

- `WorkflowEntryDescription.destinations` now reports each declared call
  destination, its effective fallback or saved preference, known compatible
  targets, and its destination-scoped `setTarget`, `setConfiguration`,
  `setDirectSettings`, and `clear` capabilities.
- The frontend gets additional candidate choices through
  `ListWorkflowDestinationOptions`. It sends the candidate Artifact
  selections that its catalog presents. The backend filters the result to the
  target families supported by the named call destination.
- The frontend saves a destination preference with
  `SetWorkflowDestinationPreferences`. It uses override state `clear` to
  restore the next fallback. Omission still means no change.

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

No Base Workflow YAML change is required. The Workflow entry transport now
exposes declared binding defaults, effective binding selections, compatible
binding choices, and availability facts. Destination-scoped set and clear
semantics for non-binding call targets are now exposed through
`WorkflowEntryDescription.destinations`. Frontend code uses the named call
path as `destination.callPath`, obtains candidates through
`ListWorkflowDestinationOptions`, and persists a set or clear through
`SetWorkflowDestinationPreferences`.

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
- Local unsubmitted composer input while its tab view remains mounted.
- Local review drafts while the review surface remains mounted.
- Selected inspection target.

Asynchronous restoration shall preserve newer user edits.
Browser persistence stores tab state only. Accepted Session, Execution, Turn,
wait, and continuation facts are restored from the backend.

Reopening observes work. Backend recovery resumes accepted work under stable command identities.

#### Backend review evidence

The backend recovery ordering is substantially implemented:

- `cmd/agentgo/app.go` initializes the Base runtime before the Workflow runtime.
- `basesession.Runtime.Restore` restores the Base aggregate and its command ledger before the Workflow runtime is composed.
- `workflowsession.Runtime.Restore` reconciles referenced Base Turns, resumes pending submissions and publications, resumes pending Session closes, restores due-time work, and performs a post-restore readiness wave.

This is evidence for backend reattachment and stable command recovery. It does not provide the frontend-safe historical Execution, result, trigger, and closing projections required by B5, B7, and B8.

### 5.19 Close or evict a tab

Closing a tab closes its view.

It does not cancel the Session’s Executions or disable triggers. Unsubmitted
composer and review drafts are process-local and are discarded when their view closes.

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

The public `WorkflowClosing` projection includes command identities, request
time, phase, progress, failure, retryability, retry command identity, and last
update time. The frontend uses this projection for closing notices and retry
eligibility.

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

## 6. Implementation status

### Frontend status

- The chat surface uses the unified `WorkflowSession` transport for durable
  Session work.
- Browser persistence retains tab view identity only. Accepted Session,
  Execution, Turn, wait, continuation, and result facts are reloaded from the
  backend.
- The composer exposes Workflow selection, declared callable bindings,
  additional input, shared configuration, limits, attachments, Tools, Skills,
  MCP, Workspace selection, reviews, Turn controls, Workflow controls,
  trigger management, timeline activity, execution inspection, result reuse,
  publication, edit-and-resend, search, export, and coordinated deletion.
- Runtime notifications are coalesced. Turn observers refresh only for their
  owning Base Turn. Inactive-tab updates do not force active-tab timeline
  rendering.

### Required transport completion

- `WorkflowEntryDescription` exposes `destinations` for every declared call.
  Each item contains the current effective value, known compatible target
  choices, and destination-scoped set and clear capabilities. The frontend
  can query additional catalog candidates through
  `ListWorkflowDestinationOptions`, then uses
  `SetWorkflowDestinationPreferences` with a `set` or `clear` override.
- `PrepareWorkflowSubmission` exposes `additionalInput`. Its field entries
  use RFC 6901 JSON Pointer paths. `missingFieldPaths`, `invalidFieldPaths`,
  and `firstErrorPath` are derived from the same admitted Workflow input
  schema that submission uses. The frontend uses `firstErrorPath` for modal
  focus and field state for the additional-input indicator. The empty pointer
  identifies a root-level schema error that cannot safely be attributed to a
  narrower field.
- `ApplySessionPreferencesAndSubmit` is the one durable WorkflowSession
  command for saving Session defaults, destination preferences, and a new
  submission. `submission.configuration` is invocation-scoped, while
  `sessionDefaults` is a separate optional persistent Session-default update.
  It uses one public `meta.id`; Base configuration and workflow preference
  subcommands use deterministic internal identities. The accepted receipt can
  be `pending` while Base input admission or default persistence completes.
  The frontend retries only this public command ID and does not sequence
  create, configuration, destination-preference, and submit commands itself.
- `WorkflowEntryDescription.presentation` reports whether the selected entry
  is ordinary repeated messaging or a deliberate process launch. It also
  provides the backend-owned Workflow selection for the Message action.
- `WorkflowEntryDescription.triggers` reports static event delivery or
  schedule timing facts before trigger registration. Registered trigger
  projections add current occurrence facts after registration.

### Source review status

The frontend implementation is not yet complete against this specification.
An exposed command or projection is not evidence that its complete UX is
implemented.

The reviewed source supports the unified command boundary, durable-result
inspection, scoped runtime controls, request review, accepted continuation,
semantic export, and coordinated deletion.

The frontend preserves execution-only configuration separately from an
explicit request to save Session defaults. Observing a Session does not issue
automatic rename commands. Browser persistence contains tab identity and
Session identity only.

Timeline presentation consumes the authoritative unified timeline. It adds
result and isolated-response cards from authoritative execution presentation
facts. It does not reconstruct graph scheduling or action eligibility.

MCP installation input is presented by one MCP-domain form shared by Agent
details, Workspace details, and MCP management.

### Remaining frontend requirements

- Complete preparation integration. The additional-input preview currently
  carries business data, primary composer text, destination overrides, and
  limits. It does not yet carry the complete attachment, MCP, Workspace,
  instruction, Skill, and shared Model configuration used by submission.
  Readiness must use one complete preparation request built from the same
  explicit intent as admission. The frontend must not add a second validator.
- Effective Model presentation. The Model control must display backend
  preparation facts for Workflow and Agent inheritance, source attribution,
  and multiple participant Models. A current application-catalog selection
  must not be presented as the effective Model for every destination.
- Destination configuration. Named destinations need the complete supported
  configuration and direct-argument editors, explicit set and clear actions,
  and compatible catalog candidates supplied to the existing destination
  option query. The current modal implements target choice and direct
  automation, not the complete configuration surface.
- Sparse intent preservation. Composer restoration must retain explicit
  collection removals, replacements, inheritance, scalar clears, and original
  pins independently of enriched picker choices. Rebuilding a collection
  from visible enabled items is not a lossless representation of saved
  configuration.
- Additional-input editing. Root and single-property primary text destinations
  are connected to the composer. Nested primary destinations need a documented
  path grammar and the shared JSON Schema path utilities. Structured fields
  without a JSON alternative need an editable field surface rather than an
  instruction to use an unavailable JSON editor.
- Launch rearming. After acceptance, non-Base process launch must be disarmed
  until New execution is selected. Message must explicitly select the
  backend-described ordinary-message Workflow. Classification must not depend
  on Artifact names, guessed graph topology, or frontend source inspection.
- Trigger review. Activation and capture replacement must show the selected
  trigger's schedule or event, time zone, overlap behavior, missed-occurrence
  behavior, and captured selections before admission.
- Historical reuse. New execution from recorded settings needs a visible
  comparison of changed definitions, unavailable destinations, unsupported
  context routes, and overrides that need remapping.
- Semantic validation ownership. Model, MCP, Skill, and Workspace management
  still contain frontend semantic validators and multi-command domain
  mutations. Their owning backend services remain authoritative. UI syntax
  editing, field presentation, browser sandboxing, and explicit consent remain
  frontend responsibilities.
- Observation performance. Session reads are frame-coalesced. Multiple MCP
  Apps observing the same Turn still need a shared Turn observation read.
  Search invalidation must exclude token-only output notifications, and tab
  persistence must not be scheduled by unchanged tab identity on every
  streaming snapshot.
- React lifecycle audit. Remaining ref-backed render access and lint
  suppressions in tab element registration, shared async-resource hooks,
  management loading, and nested menu controls require review with the
  repository lint configuration. Removing a suppression without changing
  the relevant lifecycle is not completion evidence.

### Backend contract requirements

#### Invocation configuration in atomic admission

The atomic contract now has two independent inputs:

- `ApplySessionPreferencesAndSubmit.sessionDefaults` is an optional durable
  Session-default update.
- `ApplySessionPreferencesAndSubmit.submission.configuration` is an optional
  execution-only configuration for the submitted Execution.

When `submission.configuration` is omitted, the submitted Execution uses the
current Session defaults. If the same command supplies `sessionDefaults`, the
Execution uses those new defaults. When `submission.configuration` is
supplied, it takes precedence for that Execution and is never stored as a
Session default.

For foreground work, WorkflowSession persists `sessionDefaults` with its
deterministic internal Base command identity before it admits the user
message. The message retains its exact conversation boundary, and its
invocation configuration remains execution-scoped. This preserves the
existing behavior where settings can save even if a later message admission
fails.

Frontend consumption:

- Put temporary shared composer settings in `submission.configuration`.
- Put settings selected by an explicit “Use as conversation defaults” action
  in `sessionDefaults`.
- Both fields can be present in one request.
- Omit `submission.configuration` to inherit. Use the established Base
  configuration `clear` fields and collection override modes for an explicit
  clear. Omission and JSON `null` do not mean clear.
- Retry the same public `meta.id` with the same complete request after an
  interrupted response. The frontend must not retry internal Base command
  identities or issue its own configuration-update sequence.

#### Entry presentation facts

`WorkflowEntryDescription.presentation` is backend-owned presentation data:

- `presentation.mode` is `ordinaryMessage` or `processLaunch`.
- `presentation.messageWorkflow` is the catalog option that the Message action
  must select. It includes availability and the canonical Workflow selection.

The application setup supplies `OrdinaryMessageWorkflow` as the built-in Base
Workflow. Existing composition falls back to `DefaultWorkflow`, but setup must
supply `OrdinaryMessageWorkflow` when the configured default is a deliberate
process Workflow.

Frontend consumption:

- When `presentation.mode` is `ordinaryMessage`, keep the composer ready for
  the next message after durable acceptance.
- When it is `processLaunch`, disarm the prior launch after acceptance and
  require the user to select New execution before another process launch.
- The Message action uses
  `presentation.messageWorkflow.workflow` with `SelectWorkflow`. It must not
  classify Workflows from Artifact names, guessed topology, or frontend source
  inspection.
- Disable Message when `presentation.messageWorkflow.availability` is
  `unavailable`, and show its `availabilityReason`.

Each `WorkflowEntryDescription.triggers` item now contains:

- `kind`.
- For event triggers, `event.event` and the effective `event.behavior`.
- For schedule triggers, `schedule.calendar`, `schedule.interval`,
  `schedule.timeZone`, effective `schedule.overlap`, and `schedule.missed`.

These are declaration facts for pre-registration review. They intentionally do
not include `nextOccurrence` or `lastOccurrence`. After registration, consume
`TriggerRegistrationPresentation.schedule` for those runtime occurrence facts.
