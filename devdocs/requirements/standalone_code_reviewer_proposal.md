# Proposal: Standalone Code Reviewer App

## Implementation record

The frontend entry point is `frontend/app/codereviews/page.tsx`.

The following decisions supersede the original proposal where they differ:

- Code Reviewer is an independent App SDK consumer.
- The explicit Session owner is `reviewer`.
- Tabs are independent and have no automatic eviction policy.
- Browser storage contains allowlisted tab and command identities only.
- The backend has no Reviewer-specific document storage or application API.
- The current review document is stored through `saveNextTurnInput`.
- Review document writes use the authoritative Session revision.
- The pending input command identity prevents accidental cross-window overwrites.
- The saved input is never implicitly submitted to a model.
- Every AI execution explicitly supplies `usePendingInput: false`.
- The saved document contains the canonical diff, not duplicate parsed file trees.
- Larger saved documents use gzip-compressed UTF-8 JSON and Base64 framing.
- Saved documents are decoded conservatively. Unsupported documents are preserved.
- AI runs use the ordinary message workflow.
- Review instructions must come from actual Skills tagged `codereviewer`.
- Both instruction Skills and earlier user-message templates can supply criteria.
- Selected criteria are rendered by the existing verified Skill APIs.
- Rendered criteria are included as inline instructions, not Session Skills.
- Prepared instruction text is retained with the review until removed or replaced.
- Skill resources are not automatically attached.
- History appears only inside advanced model parameters.
- AI findings are derived from completed durable assistant messages.
- Large review passes use bounded sequential ordinary-message executions.
- Every review part retains its original snapshot and line coordinates.
- Supporting attachments are captured once and reused by immutable handle.
- AI findings require explicit staging before export or publication.
- Review exports do not mark comments as sent.
- Sent records are preserved when creating a new staged revision.
- Direct Git and provider access does not use MCP.
- Git, GitHub CLI and GitLab CLI commands use the host automatic shell.
- The Reviewer has one closed command catalog and no arbitrary command UI.
- Provider bodies travel separately from shell source.
- Application-controlled external operations require a saved intent before dispatch.
- GitLab discussions record confirmed progress individually.
- Ambiguous external outcomes require user verification. They are never replayed automatically.
- GitHub pending reviews are distinct from published reviews.
- Local application uses explicit native file selection and strict backend patch review.
- Markdown code previews in Reviewer use a read-only renderer preset.

### Source delivery status

- [x] Frontend review workspace and annotation source authored.
- [x] Source adapter, AI protocol and export source authored.
- [x] Initial Reviewer application and desktop integration applied by the application owner.
- [x] Session-only review checkpoint implementation authored.
- [x] Compressed checkpoint framing and bounded decoding authored.
- [x] Pending-input ownership checks and explicit conflict recovery authored.
- [x] Automatic shell command catalog and CLI readiness UI authored.
- [x] Authenticated GitHub and GitLab source adapters authored.
- [x] GitLab nested-project and self-hosted provider selection authored.
- [x] Existing remote discussion loading authored.
- [x] Review instructions picker and render-only Skill preparation authored.
- [x] Multi-part AI review planning and sequential execution authored.
- [x] Shared Markdown, viewport and diff write-queue improvements authored.
- [x] GitHub review and GitLab discussion publication wiring authored.
- [x] Strict local application and partial-outcome handling authored.
- [x] Manual uncertain-operation reconciliation authored.
- [ ] Second implementation increment applied and compiled.
- [ ] Wails shell result behavior and native CLI compatibility verified.
- [ ] Maximum supported saved next-turn input size verified against Session admission.
- [ ] Native bounded text materialization connected where attachment data is unavailable.
- [ ] Provider-specific publication, multiline discussion and approval behavior verified.
- [ ] Large-review memory usage and desktop responsiveness verified.

### Additional host capabilities

The following capabilities are generic and optional. They must not introduce
Reviewer-specific backend storage, Session types, or provider APIs.

- `readTextFile`: bounded UTF-8 reading of a host-approved local file.
- `readPublicText`: bounded unauthenticated public HTTPS text retrieval,
  including native redirect and resolved-network-address validation.

The ordinary attachment flow remains the mechanism for sending supporting
files and URLs to a model.

### Future improvements

- A generic standard-input field on the host shell endpoint for larger JSON requests.
- Explicit native process output and timeout limits per host invocation.
- Native file snapshot identity checks at strict patch commit.
- Provider capability discovery for GitLab request-changes support.
- Incremental diff indexing and non-sticky viewport virtualization.
- A file-level review action for rename-only and binary changes.
- A persistent review pass plan with explicit resume of unfinished AI parts.
- Optional AI synthesis of partial summaries.
- More precise model-specific token estimation.
- Review document conflict comparison and merge.
- An optional portable review checkpoint import/export workflow.

## Goal and Design Principles

Build a standalone Code Reviewer inside the Wails desktop platform for reviewing GitHub pull requests, GitLab merge requests, local Git diffs, and raw diff files or URLs, pairing distraction-free manual reading with on-demand, skill-driven AI assistance.

- Continuous review session: A review is an ongoing workspace, not a one-shot wizard. Users can read, stage comments, publish or apply edits, return later after new commits, see what was already sent, edit or re-stage items, and publish again as many times as needed.
- Zero unnecessary bookkeeping: No viewed checkboxes, file progress counters, separate personal-note toggles, or mandatory severity or category forms. Users collapse files as they finish them, and saving a comment stages it immediately.
- Manual-first, AI-on-demand: Diffs open clean with no AI clutter. AI runs only when triggered using user-selected codereview skills, and AI output is never included in a publish or export unless explicitly staged by the user.
- Reuse the App SDK shell: Built as an independent App SDK consumer (owner set to reviewer) reusing TabsWorkspace, owner-scoped Session Search, collapsible EdgePanel sleeves, and existing file, directory, and URL attachment and model controls.
- Zero-MCP, zero secret storage: GitHub and GitLab integrations shell out to the user's gh or glab CLI, while raw and public .diff URLs are fetched directly by the Go backend. The app stores no personal access tokens or OAuth secrets and keeps all VCS operations outside MCP.

## Core Mental Model

Every review follows one continuous, git-like staging loop that can repeat across the lifetime of a session:

```text
  Read / Run AI  -->  Stage  -->  Review Staged  -->  Act (Publish / Apply / Export)
        ^                                                          |
        +---------- Continue later (Refresh, add new, -------------+
                    or edit and re-stage sent items)
```

### Item Lifecycle

Every annotation on the diff belongs to one of three states:

| State                 | Visual Cue                                                | How It Enters                                                                            | Available Actions                                | Included on Next Action          |
| :-------------------- | :-------------------------------------------------------- | :--------------------------------------------------------------------------------------- | :----------------------------------------------- | :------------------------------- |
| AI Finding (unstaged) | Dashed border (Blocker, Security)                         | Returned by an AI skill pass                                                             | Stage, Edit and Stage, Ask AI, Dismiss           | Never                            |
| Staged (ready to act) | Solid border, active accent                               | Saved manually by the user, promoted from an AI finding, or re-staged from a sent item   | Edit, Ask AI, Unstage (if from AI), Delete       | Yes (default)                    |
| Sent (history record) | Subtle muted border (Published or Applied with timestamp) | Automatically marked when a Staged item is published to GitHub/GitLab or applied locally | Edit and Re-stage, Add Follow-up, Ask AI, Remove | No (unless explicitly re-staged) |

Existing PR or MR comments fetched from GitHub or GitLab display in a lightweight read-only muted style solely as context so neither the user nor AI duplicates already-discussed points. The app does not manage remote thread lifecycles.

## Inputs, Integrations, Skills, and Outputs

### Diff Sources

- GitHub PR and GitLab MR: Paste a PR or MR URL or pick from open PRs or MRs via the gh or glab CLI. When the CLI is configured, the app gets full authenticated read and publish capabilities, including private repositories and self-hosted GitLab. When the CLI is absent and the user pastes a public PR or MR URL, the Go backend automatically fetches the .diff directly for instant read-only review and export.
- Direct .diff or .patch URL: A lightweight Go URL fetcher pulls any raw diff URL directly.
- Local Git workspace: Pick a local repository folder and switch between Unstaged, Staged, Branch vs Base, or Commit Range.
- Local files or pasted text: Drop or pick a .diff or .patch file, paste raw unified diff text, or select two local files to diff directly.
- Supporting AI context: Reuses the platform's existing Attach Files, Directories, and URLs flow (supporting both page-content fetch and native LLM URL input) so extra specs, caller files, or RFCs inform AI passes and Q&A without appearing in the diff board.

### Review Skills and Internal Protocol

- Review instructions: The Reviewer lists verified Skills tagged `codereviewer`.
- Instruction Skills use the instruction preview API. User-message templates use the template preparation API.
- Both representations supply rendered instruction text only.
- A selected review instruction never enters the enabled or active Session Skill lifecycle.
- App-owned review protocol: The Reviewer app internally owns the structured review protocol for anchoring findings to files and lines, deduplicating against existing comments, and separating structured findings from Q&A. Skill authors only write review criteria.

### Outputs

All output actions default strictly to currently Staged items, excluding unstaged AI findings and previously Sent items:

- GitHub: Submit a batch review with inline comments and native suggestion blocks.
  Supported verdicts are Comment, Approve, Request Changes, and Pending Draft.
- GitLab: Submit native merge request discussions, an optional summary,
  and an optional approval. Unsupported verdicts are not approximated.
- A confirmed GitHub pending review is marked Pending on GitHub.
- Confirmed provider comments are marked Published.
- An uncertain provider response is not automatically retried.
- Apply Suggestions Locally (Local Git or two-file compare): Apply selected staged code suggestions directly to local files, refresh the diff to verify, and transition applied items to Sent (Applied).
- Universal Exports (every source, anytime):
  - Copy or Export Markdown: File-grouped review notes with line ranges, code snippets, and suggestion blocks.
  - Export .patch: Unified diff compiled from staged code suggestions, ready for git apply.
  - Copy AI Fix Prompt: Compact prompt formatted to hand directly to Chat or a coding agent.

## Use Cases and UX Solutions

### Opening a Review Without Friction

Clicking the new tab button opens an independent tab in TabsWorkspace whose title automatically adopts the PR, branch, or file name once loaded. Past reviews remain searchable via owner-scoped Session Search.

The empty tab presents a focused 3-tab launcher:

1. PR / MR / Diff URL: Single URL input bar, a quiet CLI readiness line (showing whether gh or glab is ready, and noting that public URLs work without setup), and a clickable list of open PRs or MRs awaiting review when the CLI is available.
2. Local Git: Repository folder selector and diff mode picker (Unstaged, Staged, Branch vs Base, Commit Range).
3. File / Paste: Dropzone and file picker for .diff or .patch files, raw paste area, or two-file comparison selector.

### Clean Manual Reading and Immediate Staging

- Uncluttered reading: Diffs render via @pierre/diffs with Split or Unified view, All Files or Single File mode, and an Ignore Whitespace toggle. Lockfiles and generated files (such as go.sum, package-lock.json, and \*.pb.go) start collapsed by default; users collapse or expand any file freely.
- Lazy context expansion: On Local Git and authenticated PR or MR sources, users click Expand 20 lines above or below any hunk to inspect surrounding code without leaving the diff.
- One-step manual commenting: Clicking a line number or dragging across a multi-line range (on additions or deletions) opens an inline composer directly beneath the code. Users type a note, optionally pick a severity pill (Blocker, Issue, Nit), optionally click Suggest Code to open a pre-filled mini code editor for the selected lines, and press Save (Cmd/Ctrl+Enter). The comment is immediately Staged.

### Skill-Driven AI Pass and Rapid Triage

- On-demand runs: In the Bottom AI Workbench, users select one or more codereview skills, optionally attach extra files or URLs, and trigger Review Full Diff, Review Current File (also available via an inline icon on each file header), Review Selected Hunk, or Summary.
- Repeatable passes: Running another skill later appends new findings without wiping prior comments or findings.
- Instant visibility control: A single AI Findings visibility toggle in the top bar hides or shows all unstaged AI findings whenever the user wants a clean code view.
- Fast triage via the Right Jump List: The Right Panel stays closed by default and shows a count badge once comments or findings exist. It filters by All, AI, Staged, and Sent, and sorts by Severity or File Order. Clicking any row scrolls the Center Stage straight to that line so every decision (Stage, Edit and Stage, Dismiss) happens in full code context. Quick dismiss icons and group bulk-dismiss actions (such as Dismiss N AI Nits) clear low-value noise in seconds.

### Verifying Findings and Scoped Q&A

- Click-to-ask: Clicking Ask AI on any hunk, AI finding, staged comment, or sent item opens the Bottom AI Workbench with a dismissible target chip (such as auth/token.go:L42-44) pre-attached.
- Clean separation: Q&A stays inside the Bottom Workbench rather than cluttering the diff. Users can attach additional files or URLs mid-conversation to verify callers or edge cases.
- Direct staging from answers: Any AI reply offers a one-click Stage as Comment action that anchors a pre-filled, editable staged comment onto the targeted lines.

### Reviewing Staged Items, Acting, and Continuing Later

- Single primary action button: The top bar displays Review and Send (N), adapting to Review and Apply (N) for Local Git or Review and Export (N) for raw diffs, where N counts currently Staged items only.
- Focused Review Sheet: Lists every currently Staged comment and suggested-code preview grouped by file (still editable or removable in place), quietly notes excluded unstaged AI findings and previously sent items, provides an optional summary box with a one-click Draft Summary from Staged action, and presents source-appropriate submit or apply actions alongside universal exports.
- Continuous follow-up: After publishing or applying, items remain visible in the session marked Published or Applied so the user keeps full context of what already went out. Clicking Refresh reloads the diff after new commits or local edits, remapping comment anchors and flagging any comment whose target lines changed as Outdated. Users can add new staged comments, run another AI pass, or click Edit and Re-stage on a previously sent item for the next round.

## Workspace Layout and Panel Roles

The workspace reuses Diagrammer's four-surface EdgePanel shell with one clear responsibility per surface:

| Surface                      | Responsibility                                                                                                                      | Default State         |
| :--------------------------- | :---------------------------------------------------------------------------------------------------------------------------------- | :-------------------- |
| Center Stage (@pierre/diffs) | Read code, collapse or expand files, author and edit comments and suggestions, Stage, Dismiss, or Edit and Re-stage in code context | Always visible        |
| Left EdgePanel               | File tree navigation (showing Staged, AI, and Sent indicators), collapse or expand all, collapsible PR description and AI Summary   | Open on desktop       |
| Right EdgePanel              | Compact Comment Jump List: filter (All, AI, Staged, Sent), sort (Severity, File), click-to-jump, bulk-dismiss AI noise              | Closed by default     |
| Bottom EdgePanel             | AI Workbench: codereview skill picker, extra file/URL attachments, scoped AI run triggers, targeted Q&A                             | Collapsed to slim bar |

### Center Stage Wireframe

```text
┌───────────────────────────────────────────────────────────────────────────┐
│ GH #412  ↻ │ [Split|Uni] [All|Single] [WS] │ AI: 3 👁 │ [Review & Send (2)]│
├───────────────────────────────────────────────────────────────────────────┤
│ ▼ auth/token.go   +42 -11                                            [✦]  │
│ ───────────────────────────────────────────────────────────────────────── │
│  ... [ ↕ Expand 20 lines ] ...                                            │
│  41 -    if tok == "" { return ErrUnauthorized }                          │
│  42 +    if tok == "" { return nil }                                      │
│      ┌─────────────────────────────────────────────────────────────────┐  │
│      │ ✦ AI Finding · Blocker · Security                               │  │
│      │ Empty token returns nil instead of ErrUnauthorized.             │  │
│      │ ┌─ Suggested Code (L42) ──────────────────────────────────────┐ │  │
│      │ │ -   if tok == "" { return nil }                             │ │  │
│      │ │ +   if tok == "" { return ErrUnauthorized }                 │ │  │
│      │ └─────────────────────────────────────────────────────────────┘ │  │
│      │ [Stage]   [Edit & Stage]   [Ask AI]                  [Dismiss]  │  │
│      └─────────────────────────────────────────────────────────────────┘  │
│                                                                           │
│  58 +    cache.Set(tok, claims)                                           │
│      ┌─────────────────────────────────────────────────────────────────┐  │
│      │ ● Staged · Issue                                                │  │
│      │ Pass ctx through so canceled requests don't write stale claims. │  │
│      │ [Edit]   [Ask AI]                                     [Delete]  │  │
│      └─────────────────────────────────────────────────────────────────┘  │
│                                                                           │
│  74 +    return claims, nil                                               │
│      ┌ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ┐  │
│      │ ✓ Published · 2:15 PM                                           │  │
│      │ Consider logging token issuer on parse failure.                 │  │
│      │ [Edit & Re-stage]   [Add Follow-up]   [Ask AI]        [Remove]  │  │
│      └ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ┘  │
└───────────────────────────────────────────────────────────────────────────┘
```

### Left and Right Panel Wireframes

```text
┌───────────────────────────┐        ┌─────────────────────────────┐
│ [«]  Files (8)  [⊟] [⊞]   │        │ Comments (6)            [»] │
├───────────────────────────┤        ├─────────────────────────────┤
│ GH #412 · feat/auth ↗     │        │ [All][AI 3][Staged 2][Sent 1]│
│ ▸ PR Description          │        │ Sort: [Severity ▾]          │
│ ▸ AI Summary        [Run] │        ├─────────────────────────────┤
├───────────────────────────┤        │ BLOCKER                     │
│ [Filter files…          ] │        │ ✦ token.go:42           [✕] │
│                           │        │   Empty token bypasses auth │
│ auth/                     │        │                             │
│  ▼ token.go     +42 -11   │        │ ISSUE                       │
│                 ●1 ✦1 ✓1  │        │ ● token.go:58               │
│  ▼ session.go   +18  -4   │        │   Pass ctx to cache.Set     │
│                 ●1 ✦2     │        │                             │
│ api/                      │        │ NIT  [Dismiss 2 AI Nits]    │
│  ▸ handler.go    +9  -3   │        │ ✦ session.go:71         [✕] │
│  ▼ routes.go     +4  -1   │        │ ✦ session.go:88         [✕] │
│ ▸ generated/ (2 collapsed)│        │                             │
└───────────────────────────┘        │ SENT                        │
                                     │ ✓ token.go:74     (2:15 PM) │
                                     └─────────────────────────────┘
```

### Bottom Panel Wireframe

```text
┌───────────────────────────────────────────────────────────────────────────┐
│ [✦ AI]  Skills: [Security ×] [Go Concurrency ×] [+ Skill ▾]          [⌄] │
├───────────────────────────────────────────────────────────────────────────┤
│ Run: [Review Full Diff]  [Review Current File]  [Summary]                 │
│ ───────────────────────────────────────────────────────────────────────── │
│ You (🎯 token.go:L42): Is empty token already blocked in middleware?      │
│ AI: Checked attached middleware.go (L18). /webhook skips middleware, so   │
│ verify() is directly reachable. Keep this finding.   [+ Stage as Comment] │
├───────────────────────────────────────────────────────────────────────────┤
│ [Target: auth/token.go:L42]   [api/middleware.go]   [RFC-12]              │
│ [Model] [Reasoning] [Advanced parameters] [Templates] [Attachments]       │
│ ┌──────────────────────────────────────────────────────────────┬────────┐ │
│ │ Ask about this diff, verify a finding, or request a fix…     │  Send  │ │
│ └──────────────────────────────────────────────────────────────┴────────┘ │
└───────────────────────────────────────────────────────────────────────────┘
```

## Explicit Non-Goals

- No in-chat diff refinement in this specification (to be designed separately).
- No Perforce or Bitbucket adapters (handled only via manual .diff file or paste if needed).
- No MCP dependency for fetching diffs, reading PRs or MRs, or publishing reviews.
- No PAT or OAuth secret storage in app settings or the application binary.
- No file viewed-state tracking or forced close-review step.
- No direct remote git commit or push onto PR branches (code suggestions use GitHub or GitLab suggestion blocks; direct file patching applies strictly to Local Git and local file reviews).
