## Goals and design principles

Build a standalone Code Reviewer inside the FlexiGPT Wails desktop platform for reviewing GitHub pull requests, GitLab merge requests, local Git changes, and raw diffs, pairing distraction-free manual reading with on-demand, Skill-driven AI assistance.

- **Continuous review Session:** A review is an ongoing workspace, not a one-shot wizard. Users can read, stage comments, publish or apply suggestions, return after new commits, see what was already sent, and prepare another round of feedback.
- **Minimal bookkeeping:** No viewed checkboxes, file progress counters, separate personal-note toggles, or mandatory severity or category forms. Users collapse files as they finish reading them. Saving a comment stages it immediately.
- **Manual first, AI on demand:** Diffs open clean. AI runs only when explicitly requested, using user-selected review instructions. AI feedback never enters a publication, application, or export unless explicitly staged.
- **Reuse the App SDK shell:** An independent App SDK consumer with Session owner `reviewer`, reusing `TabsWorkspace`, owner-scoped Session Search, collapsible `EdgePanel` sleeves, and existing attachment and model controls.
- **No MCP or credential storage:** Git and provider integrations use the user's installed `git`, `gh`, and `glab` CLIs. The application stores no personal access tokens or OAuth secrets.

## Core mental model

Every review follows one continuous, Git-like staging loop that can repeat across the lifetime of a Session.

```text
  Read / Run AI --> Stage --> Review Staged --> Publish / Apply / Export
        ^                                                |
        +------ Refresh, add feedback, or re-stage -------+
```

Reviewer staging selects feedback for an output action. It is independent of Git's staging area.

### Item lifecycle

| State             | Visual cue and origin                                                                       | Available actions                                | Included in next action |
| :---------------- | :------------------------------------------------------------------------------------------ | :----------------------------------------------- | :---------------------- |
| AI Finding        | Dashed border. Returned by an AI review pass.                                               | Stage, Edit and Stage, Ask AI, Dismiss           | No                      |
| Staged            | Solid accent border. Saved manually, promoted from AI, or re-staged from previous feedback. | Edit, Ask AI, Unstage (AI only), Delete          | Yes, if eligible        |
| Pending on GitHub | Distinct pending label. GitHub confirmed creation of a draft review.                        | Inspect pending review on GitHub                 | No                      |
| Sent              | Muted border. Published or Applied with timestamp.                                          | Edit and Re-stage, Add Follow-up, Ask AI, Remove | No                      |

- Edit and Re-stage creates a new staged revision while preserving the original sent record.
- Add Follow-up creates a separate staged comment. Removing a local annotation does not undo a publication or file change.
- Exporting feedback does not change its staged state.

Existing PR or MR discussions appear as lightweight, read-only context so users and AI can avoid repeating already-discussed points. The application does not manage remote thread lifecycles.

## Opening a review

The new tab button opens an independent review in `TabsWorkspace`. Its title adopts the PR, MR, branch, or file name once loaded. Tabs have no automatic eviction policy. Previous reviews remain accessible through Session Search scoped to `reviewer`.

The empty tab presents a focused three-tab launcher.

| Launcher tab       | Controls                                                                                                                               |
| :----------------- | :------------------------------------------------------------------------------------------------------------------------------------- |
| PR / MR / Diff URL | Single URL input, quiet CLI readiness indicators, provider and host selection, and a clickable list of open PRs or MRs awaiting review |
| Local Git          | Repository folder selector and diff mode picker: Unstaged, Staged, Branch vs Base, or Commit Range                                     |
| File / Paste       | Dropzone and file picker for `.diff` or `.patch` files, raw unified diff paste area, or two-file comparison selector                   |

### Diff sources and integrations

- **GitHub PR:** Paste a URL or select an open PR through `gh`. Authenticated access supports private repositories, PR metadata, diffs, existing discussions, and review publication.
- **GitLab MR:** Paste a URL or select an open MR through `glab`. Supports private repositories, nested project namespaces, explicit self-hosted GitLab selection, existing discussions, and publication.
- **Public PR or MR:** When authenticated CLI access is unavailable, the launcher can fall back to the public `.diff` for read-only review and export where bounded public text retrieval is available.
- **Direct `.diff` or `.patch` URL:** Load the raw public diff through an available text retrieval capability.
- **Local Git:** Review changes directly from the selected repository using the installed `git` CLI.
- **Local files or pasted text:** Review a supplied unified diff or compare two explicitly selected local files.

File and URL sources require materialized text content. When the available platform capabilities cannot provide it, the user can supply the diff through File / Paste.

### Git and provider command execution

- All `git`, `gh`, and `glab` commands use the host automatic shell.
- The Reviewer maintains one closed command catalog with no arbitrary command UI.
- Provider request bodies travel separately from executable shell source.
- CLI authentication remains under the control of the installed CLI.
- The readiness UI distinguishes missing tooling from authentication and provider-access problems.

## Workspace layout and panel roles

The workspace reuses Diagrammer's four-surface `EdgePanel` shell.

| Surface                        | Responsibility                                                                                                   | Default state         |
| :----------------------------- | :--------------------------------------------------------------------------------------------------------------- | :-------------------- |
| Center Stage (`@pierre/diffs`) | Read code, expand context, author comments and suggestions, Stage, Dismiss, or Edit and Re-stage in code context | Always visible        |
| Left EdgePanel                 | File tree, Staged, AI and Sent indicators, collapse or expand all, PR or MR description, and AI Summary          | Open on desktop       |
| Right EdgePanel                | Comment Jump List, filtering, sorting, click-to-jump, and bulk dismissal of AI findings                          | Closed                |
| Bottom EdgePanel               | AI Workbench, review instructions, attachments, model controls, scoped review actions, and targeted Q&A          | Collapsed to slim bar |

### Manual reading and immediate staging

- **Reading:** Split or Unified view, All Files or Single File mode, and Ignore Whitespace. Lockfiles and generated files such as `go.sum`, `package-lock.json`, and `*.pb.go` start collapsed.
- **Context expansion:** Local Git and authenticated PR or MR sources offer Expand 20 lines above or below a hunk when surrounding source content is available.
- **Inline commenting:** Clicking a line number or dragging across a range of additions or deletions opens a composer directly beneath the code. Users enter a comment and optionally select Blocker, Issue, or Nit.
- **Code suggestions:** Suggest Code opens a mini editor prefilled with the selected lines. Markdown code previews use the shared read-only renderer preset.
- **Immediate staging:** Save or `Cmd+Enter` / `Ctrl+Enter` stages the comment and its optional suggestion.

Annotations retain their source snapshot, file, diff side, and original line range. Switching views does not change their coordinates.

### Center Stage wireframe

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ GH #412  [Refresh]  [Split | Unified]  [All | Single]  [Ignore whitespace]   │
│ AI findings: 3 [Hide]                                  [Review and Send (2)] │
├──────────────────────────────────────────────────────────────────────────────┤
│ v auth/token.go   +42 -11                                      [Review File] │
│                                                                              │
│      [Expand 20 lines above]                                                 │
│ old 41  if tok == "" { return ErrUnauthorized }                              │
│ new 42  if tok == "" { return nil }                                          │
│      ┌ - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - ┐ │
│      │ AI Finding | Blocker | Security                                     │ │
│      │ An empty token returns success.                                     │ │
│      │ ┌─ Suggested code (L42) ───────────────────────────────────────────┐ │ │
│      │ │ if tok == "" { return ErrUnauthorized }                         │ │ │
│      │ └─────────────────────────────────────────────────────────────────┘ │ │
│      │ [Stage]  [Edit and Stage]  [Ask AI]                       [Dismiss] │ │
│      └ - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - ┘ │
│                                                                              │
│ new 58  cache.Set(tok, claims)                                               │
│      ┌─────────────────────────────────────────────────────────────────────┐ │
│      │ Staged | Issue                                                      │ │
│      │ Pass ctx through so canceled requests do not write stale claims.    │ │
│      │ [Edit]  [Ask AI]                                           [Delete] │ │
│      └─────────────────────────────────────────────────────────────────────┘ │
│                                                                              │
│ new 74  return claims, nil                                                   │
│      ┌─────────────────────────────────────────────────────────────────────┐ │
│      │ Published | 14:15                                                   │ │
│      │ Log the token issuer when parsing fails.                            │ │
│      │ [Edit and Re-stage]  [Add Follow-up]  [Ask AI]             [Remove] │ │
│      └─────────────────────────────────────────────────────────────────────┘ │
└──────────────────────────────────────────────────────────────────────────────┘
```

### File navigation and rapid triage

- **File tree:** Filter files, inspect change statistics and annotation counts, navigate directly to a file, or collapse and expand all files. The PR or MR description and AI Summary collapse independently.
- **AI visibility:** A single top-bar toggle hides or shows all unstaged AI findings without affecting staged comments or sent records.
- **Comment Jump List:** The closed Right Panel displays a count badge. Filter by All, AI, Staged, or Sent and sort by Severity or File Order.
- **In-context decisions:** Clicking a row scrolls the Center Stage to the corresponding annotation. Quick dismissal controls and group actions such as Dismiss 2 AI Nits remove low-value findings directly from the list.

### Left and Right Panel wireframes

```text
┌────────────────────────────────┐  ┌──────────────────────────────────────────┐
│ [<] Files (8)          [-] [+] │  │ Comments (6)                         [>] │
├────────────────────────────────┤  ├──────────────────────────────────────────┤
│ GH #412  feat/auth      [Open] │  │ [All] [AI 3] [Staged 2] [Sent 1]         │
│ > PR Description               │  │ Sort by: [Severity v]                    │
│ > AI Summary             [Run] │  ├──────────────────────────────────────────┤
├────────────────────────────────┤  │ BLOCKER                                  │
│ [Filter files...             ] │  │ AI  token.go:42                      [x] │
│                                │  │     Empty token returns success.         │
│ v auth/                        │  │                                          │
│   v token.go          +42 -11  │  │ ISSUE                                    │
│     Staged 1   AI 1   Sent 1   │  │ Staged  token.go:58                      │
│   v session.go        +18  -4  │  │         Pass ctx to cache.Set.           │
│     Staged 1   AI 2            │  │ Staged  session.go:94                    │
│                                │  │         Preserve the original error.     │
│ v api/                         │  │                                          │
│   > handler.go                 │  │ NIT                  [Dismiss 2 AI Nits] │
│   v routes.go                  │  │ AI  session.go:71                    [x] │
│                                │  │ AI  session.go:88                    [x] │
│ > generated/ (2 collapsed)     │  │                                          │
│ > tests/ (2 files)             │  │ SENT                                     │
│                                │  │ token.go:74    Published at 14:15        │
└────────────────────────────────┘  └──────────────────────────────────────────┘
```

## Skill-driven AI review

### Review instructions

The AI Workbench provides a Review Instructions picker backed by verified Skills tagged `codereviewer`.

| Skill representation                | Preparation                                |
| :---------------------------------- | :----------------------------------------- |
| Instruction Skill                   | Existing verified instruction preview API  |
| Earlier user-message template Skill | Existing verified template preparation API |

Both representations supply rendered review criteria.

- Users can select one or more review instructions.
- Prepared instruction text stays with the review until removed or replaced.
- Instructions are included inline in AI requests, not enabled or activated as Session Skills.
- Skill resources are not automatically attached.

The Reviewer owns the structured review protocol: finding format, file and line anchoring, deduplication against existing feedback, and separation of findings from summaries and Q&A. Skill authors only need to define what to review.

### Running a review

The Bottom AI Workbench provides four review actions:

| Action               | Scope                                            |
| :------------------- | :----------------------------------------------- |
| Review Full Diff     | Current review snapshot                          |
| Review Current File  | Active file, also available from its file header |
| Review Selected Hunk | Selected hunk or line range                      |
| Summary              | Overview of the selected review scope            |

- **Supporting context:** Reuse Attach Files, Directories, and URLs, including page-content retrieval and native model URL input. Specs, callers, tests, and RFCs inform the review without appearing on the diff board.
- **Model controls:** Reuse model selection, reasoning, and advanced model parameters. History appears only inside Advanced model parameters.
- **Repeatable passes:** Running another review appends new findings without clearing existing comments, findings, or triage decisions.

### AI execution and large reviews

All AI actions use the ordinary Session message workflow. Every execution explicitly supplies `usePendingInput: false`, including reviews, summaries, individual review parts, and Q&A.

Large reviews use bounded, sequential message executions:

- Divide the selected diff into parts without renumbering source lines.
- Retain the original snapshot and line coordinates for every part.
- Capture supporting attachments once and reuse their immutable handles across parts.
- Process each completed response independently so a later failure does not discard earlier results.

AI findings are derived only from completed, durable assistant messages. Streaming fragments and incomplete responses do not create actionable findings.

### Verifying findings and scoped Q&A

- **Click-to-ask:** Ask AI on a hunk, finding, staged comment, or sent item opens the Workbench with a removable target chip such as `auth/token.go:L42-44`.
- **Separate conversation:** Q&A stays in the Workbench. Users can attach additional files or URLs mid-conversation to verify callers and edge cases.
- **Stage from an answer:** Stage as Comment opens a prefilled, editable comment anchored to the target lines.

### Bottom Panel wireframe

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ AI Workbench   [Security x] [Go Concurrency x] [+ Instructions]          [v] │
├──────────────────────────────────────────────────────────────────────────────┤
│ [Review Full Diff] [Review Current File] [Review Selected Hunk] [Summary]    │
├──────────────────────────────────────────────────────────────────────────────┤
│ You (token.go:42)  Does middleware already reject an empty token?            │
│                                                                              │
│ AI  The attached middleware.go:18 skips /webhook, which calls verify()       │
│     directly. The finding still applies here.             [Stage as Comment] │
├──────────────────────────────────────────────────────────────────────────────┤
│ Target [auth/token.go:L42 x]   Context [api/middleware.go x] [RFC-12 x]      │
│ [Model] [Reasoning] [Advanced model parameters] [Attachments]                │
│ ┌─────────────────────────────────────────────────────────────────┬────────┐ │
│ │ Ask about this diff, verify a finding, or request a fix...      │  Send  │ │
│ └─────────────────────────────────────────────────────────────────┴────────┘ │
└──────────────────────────────────────────────────────────────────────────────┘
```

## Reviewing staged items and acting

### Primary action and Review Sheet

The top bar displays one primary action appropriate to the source. `N` counts currently staged items only.

| Source                                  | Primary action        |
| :-------------------------------------- | :-------------------- |
| Authenticated GitHub PR or GitLab MR    | Review and Send (N)   |
| Local Git or two-file comparison        | Review and Apply (N)  |
| Raw diff, pasted text, or read-only URL | Review and Export (N) |

The Review Sheet groups staged comments and suggestion previews by file, with inline editing and removal. It identifies ineligible items, quietly notes excluded AI findings and previous sent records, and provides an optional summary with Draft Summary from Staged.

Source-specific actions appear alongside universal exports.

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ Review and Send                                      GitHub #412    [Close] │
├──────────────────────────────────────────────────────────────────────────────┤
│ STAGED (2)                                                                  │
│                                                                              │
│ auth/token.go:58                                              [Edit] [Remove]│
│ Pass ctx through so canceled requests do not write stale claims.             │
│                                                                              │
│ auth/session.go:94                                            [Edit] [Remove]│
│ Preserve the original error.                              [View Suggestion] │
│                                                                              │
│ Excluded: 3 unstaged AI findings, 1 published comment                        │
├──────────────────────────────────────────────────────────────────────────────┤
│ Review Summary                                  [Draft Summary from Staged] │
│ ┌──────────────────────────────────────────────────────────────────────────┐ │
│ │ Optional summary...                                                      │ │
│ └──────────────────────────────────────────────────────────────────────────┘ │
│                                                                              │
│ [Comment] [Approve] [Request Changes] [Pending Draft]                        │
├──────────────────────────────────────────────────────────────────────────────┤
│ [Copy Markdown] [Export Markdown] [Export Patch] [Copy AI Fix Prompt]        │
│                                                    [Cancel] [Submit Review] │
└──────────────────────────────────────────────────────────────────────────────┘
```

### Provider publication

| Provider | Submission                                                                        | Supported actions                                |
| :------- | :-------------------------------------------------------------------------------- | :----------------------------------------------- |
| GitHub   | Batch review with inline comments, native suggestion blocks, and optional summary | Comment, Approve, Request Changes, Pending Draft |
| GitLab   | Native MR discussions, supported suggestion blocks, and optional summary          | Publish discussions and optionally approve       |

A confirmed GitHub draft is marked Pending on GitHub, not Published. Confirmed provider publications are marked Published. Unsupported GitLab verdicts are not approximated with another action.

### Apply suggestions locally

Available for Local Git and two-file comparisons.

- Select eligible staged code suggestions and explicitly select destination files through the native file picker.
- Submit the proposed changes for strict backend patch review.
- Confirm and apply the reviewed patches.
- Mark confirmed suggestions Applied and refresh the diff for verification.

Plain comments and unapplied suggestions remain staged. A path supplied by a diff or AI response does not authorize a local file modification.

### External operation safety

- **Before dispatch:** Save an intent for each application-controlled external operation. If the intent cannot be saved, do not dispatch.
- **Confirmed progress:** Record successful outcomes against the affected staged revisions. GitLab discussions are recorded individually as they succeed.
- **Partial failure:** Preserve confirmed progress. Failed and unattempted items remain available for another explicit action.
- **Uncertain outcome:** Require the user to inspect the provider or local files and reconcile the result manually. Never replay an ambiguous operation automatically.

### Universal exports

Available for every source, using staged feedback only.

- **Copy or Export Markdown:** File-grouped review notes with line ranges, code snippets, and suggestion blocks.
- **Export `.patch`:** Unified diff compiled from eligible staged code suggestions for use with `git apply`.
- **Copy AI Fix Prompt:** Compact prompt containing the staged feedback and relevant locations, ready for Chat or a coding agent.

Exports leave staged items staged. They do not create Published or Applied records.

### Refresh and continue

Refresh reloads the diff after new commits or local edits, remaps existing annotations, and flags changed targets as Outdated.

Previously published or applied feedback remains visible with its original content and timestamp. Users can continue reading, run another AI pass, add follow-ups, or edit and re-stage previous feedback for the next round.

## Application and Session persistence

The frontend entry point is `frontend/app/codereviews/page.tsx`.

The backend has no Reviewer-specific document storage, Session type, application API, or provider API.

### Review checkpoint

- The current review document is stored through the existing `saveNextTurnInput` Session API.
- Browser storage contains allowlisted tab and command identities only.
- The document retains the canonical diff, source identity, annotations, prepared instructions, review decisions, sent records, and external operation state.
- Parsed file trees and hunk indexes are derived from the canonical diff, not saved as duplicate representations.
- The saved input is a review checkpoint. It is never implicitly submitted to a model.

### Encoding and recovery

- Review documents use UTF-8 JSON. Larger documents use gzip compression and Base64 framing.
- Decoding is bounded and conservative. Unsupported documents are preserved rather than replaced with an empty review.
- Every write uses the authoritative Session revision and checks the pending input command identity.
- A revision or command identity conflict stops the write and requires explicit recovery, preventing accidental cross-window overwrites.

Reopening a review restores its saved state without starting an AI execution or replaying external operations.

## Explicit non-goals

- No in-chat diff refinement in this specification. That requires a separate design.
- No dedicated Perforce or Bitbucket adapters. Their diffs can be reviewed through File / Paste.
- No MCP dependency, arbitrary command interface, or application-managed provider credentials.
- No viewed-file tracking, mandatory review completion, or forced close-review step.
- No remote discussion resolution or deletion.
- No direct commits or pushes onto PR or MR branches. Remote code changes use provider suggestion blocks. Direct patching is limited to explicitly selected local files.

## Source delivery status

### Applied

- [x] Initial Reviewer application and desktop integration applied by the application owner.

### Source authored

- [x] Frontend review workspace and annotations.
- [x] Source adapters, AI protocol, and exports.
- [x] Session-only review checkpoints.
- [x] Compressed checkpoint framing and bounded decoding.
- [x] Pending-input ownership checks and explicit conflict recovery.
- [x] Automatic shell command catalog and CLI readiness UI.
- [x] Authenticated GitHub and GitLab source adapters.
- [x] GitLab nested-project and self-hosted provider selection.
- [x] Existing remote discussion loading.
- [x] Review instructions picker and render-only Skill preparation.
- [x] Multipart AI review planning and sequential execution.
- [x] Shared Markdown, viewport, and diff write-queue improvements.
- [x] GitHub review and GitLab discussion publication wiring.
- [x] Strict local application and partial-outcome handling.
- [x] Manual uncertain-operation reconciliation.

### Outstanding implementation and verification

- [ ] Verify Wails shell result handling and native CLI compatibility.
- [ ] Verify the maximum saved next-turn input size against Session admission limits.
- [ ] Connect bounded native text materialization where attachment data is unavailable.
- [ ] Verify provider-specific publication, multiline discussion, and approval behavior.
- [ ] Verify large-review memory usage and desktop responsiveness.

### Reviewer improvements

| Addition                                      | Improvement                                                                        |
| :-------------------------------------------- | :--------------------------------------------------------------------------------- |
| GitLab capability discovery                   | Expose native Request Changes only when supported by the host and user permissions |
| Incremental diff indexing                     | Reduce the cost of loading and refreshing large diffs                              |
| Non-sticky viewport virtualization            | Reduce rendering overhead and improve scrolling responsiveness                     |
| File-level review actions                     | Support useful annotations on rename-only and binary changes                       |
| Persistent review pass plan                   | Explicitly resume unfinished AI parts without repeating completed requests         |
| Optional AI synthesis of partial summaries    | Produce one overview of a multipart review                                         |
| Model-specific token estimation               | Improve review partitioning and reduce context-limit failures                      |
| Review document conflict comparison and merge | Reconcile concurrent edits without discarding another window's work                |
| Portable review checkpoint import and export  | Support backup, transfer, and recovery outside the original Session                |
