# Product & Architecture Proposal: Dual-Mode Code Review System

## 1. Executive Summary & Core Philosophy

Instead of forcing all code review into chat bubbles—or forcing quick AI fixes out of chat—the system splits code review into **two distinct modes powered by one shared diff engine (`@pierre/diffs`)**:

1. **In-Chat Iterative Refinement (`mode="refine"`):** Tightly coupled to the active conversation. Built to fix AI-generated diffs quickly without losing chat momentum.
2. **Dedicated AI-Assisted Review Workspace (`mode="triage"`):** A standalone, full-screen workspace for reviewing external PRs or local diffs with AI first-pass triage, human curation, and external export.

Both modes share the exact same React diff viewer, syntax highlighting (Shiki), and line-annotation components, while keeping navigation, history, and end-actions separate.

---

## 2. Foundation: Upgrading Existing Chat Diff Blocks

### Current State vs. Proposed State

Currently, assistant bubbles render diff blocks (from triple-backtick markdown or tool calls) with headers containing `Review` (applicability check), `Inspect` (diff modal with target path, hunks, diagnosis), and `Apply`.

* **De-duplicate & Clarify Actions:** Fold the applicability check into a passive status pill and reserve **`Review`** for actual line-level commenting.
* **New Diff Block Header:**
  * **Left side:** File path + Applicability Badge (`Applies cleanly` in green, or `2 conflicts` in amber — clicking opens the diagnosis view).
  * **Right side:** `[Inspect]` (read-only metadata/hunk diagnosis) | `[Review]` (opens interactive `@pierre/diffs` modal/drawer) | `[Apply]` (applies patch to local workspace).
  * *(Normal non-diff code blocks remain untouched with `Copy` / `Download`.)*

---

## 3. Workflow 1: In-Chat Iterative AI Refinement

**Goal:** Let users give precise, spatial feedback on an AI-generated diff and trigger a targeted fix in the next chat turn.

### UX & User Flow

1. **Trigger:** User clicks **`Review`** on any diff block inside an assistant bubble (markdown or tool call).
2. **The Upgraded Review Modal / Slide-Over Drawer:**
   * **Top Bar:** Displays target file path, hunk applicability status, and a collapsible diagnosis drawer (preserving existing `Inspect` data).
   * **Main Stage (`@pierre/diffs`):** Renders the unified or split diff with Shiki highlighting.
   * **Hunk Locking (`[Keep]`):** Each hunk header has a toggle allowing the user to lock parts that are already correct so the AI does not touch them in the next turn.
   * **Line & Range Commenting:** Clicking a line number (or dragging across a range) opens an inline popover with quick-intent pills (`[Bug]`, `[Simplify]`, `[Edge case]`, `[Rename]`) and a text input.
   * **Inline "Ask" vs. "Fix":** Users can either queue a change request or ask a quick inline question about a line without triggering a full regeneration.
3. **Closing the Loop (Back to Chat):**
   * Sticky bottom bar displays: `[ 3 pending comments · 2 hunks locked ]` and a primary CTA: **`Send Review to AI`**.
   * Clicking **`Send Review to AI`** closes the modal and automatically posts a structured **User Bubble** into the chat thread (rendered cleanly as a collapsible "Review Feedback" card rather than raw prompt text).
   * **Prompt Serialization:** Under the hood, only the commented hunks (with 3–5 lines of context), line numbers, user comments, and explicit instructions to preserve locked hunks are sent to the LLM.
   * **Next Turn:** The assistant replies with an updated diff block. A small checklist at the top of the new diff shows `3/3 comments addressed` so the user can verify fixes and hit **`Apply`**.

---

## 4. Workflow 2: Dedicated AI-Assisted PR / Diff Review Workspace

**Goal:** Provide a fast, distraction-free environment to review external GitHub PRs or local `.diff`/`.patch` files using AI for the noisy first pass and the human as editor-in-chief.

### Navigation & Entry Points

Keep this out of the main chat history list so multi-file reviews do not bury regular conversations:

1. **Primary Sidebar:** Add a **`Reviews`** tab next to **`Chats`** with a **`+ New Review`** button (accepts GitHub PR URLs, pasted diffs, or uploaded `.patch` files).
2. **One-Way Chat Handoff:** If a user pastes a GitHub PR link or large diff directly into a regular chat message, the assistant does not dump a massive review into chat. Instead, it replies with a compact **Handoff Card** (`PR #412 · 8 files changed`) with an **`Open in Review Workspace`** button.

### Workspace Layout (3-Pane Architecture)

* **Left Pane (Navigation & Triage — ~240px):**
  * Toggle between **File Tree** (`@pierre/trees`) and **AI Findings** (a flat checklist of issues sorted by severity).
  * Files show severity dots (Red = Bug/Risk, Amber = Logic/Edge case, Grey = Clean/Safe to skim) and a `Viewed` checkbox.
* **Center Pane (The Diff Stage — Fluid Width):**
  * **PR Summary Banner (Top):** Collapsible 3-bullet AI overview (*What changed*, *Risky areas*, *Safe to skim*).
  * **`@pierre/diffs` Viewer:** Pre-populated with AI draft annotations directly under relevant lines.
  * **Draft vs. Approved Visual States:**
    * *AI Drafts* render with a dashed border and `AI Draft` badge. They **never** export until approved.
    * *Human-Approved / Manual Comments* render with a solid border.
  * **Inline Comment Actions:** `[Approve (A)]`, `[Edit (E)]`, `[Dismiss (X)]`, `[Make Softer]` (rewrites preachy AI phrasing into collaborative teammate tone), and `[Ask AI]` (verifies false positives).
* **Right Pane (Scoped Chat Sidekick — Collapsible, Collapsed by Default):**
  * Scoped strictly to the active review.
  * Opens automatically when a user clicks `[Ask AI]` on a draft comment, pre-loaded with that hunk so the user can privately challenge the AI before deciding to keep or dismiss the comment.
* **Bottom Sticky Ship Bar:**
  * Displays queue status (`4 Approved · 2 Drafts Remaining`) and export actions: **`Copy as Markdown`** or **`Post Review to GitHub`** (no `Apply` button).

---

## 5. Shared Technical Architecture (`@pierre/diffs`)

Both workflows reuse a single core component (`<CodeReviewViewer />`) driven by a unified annotation schema and mode flag:

```ts
type ReviewMode = 'refine' | 'triage';

interface ReviewAnnotation {
  id: string;
  filePath: string;
  lineStart: number;
  lineEnd: number;
  author: 'human' | 'ai';
  status: 'draft' | 'approved' | 'pending_fix' | 'resolved';
  severity?: 'bug' | 'edge_case' | 'nitpick';
  body: string;
  suggestedCode?: string; // Optional GitHub-style suggestion block
}
```

| Layer | Implementation Strategy |
| :--- | :--- |
| **Rendering & Highlighting** | `@pierre/diffs` (`FileDiff` / `MultiFileDiff`) configured with existing Shiki highlighter/worker pool. |
| **Inline UI Injection** | `lineAnnotations` + `renderAnnotation` callback rendering custom React cards (comment composers in `refine` mode; triage cards in `triage` mode). |
| **State Ownership** | **`refine` mode:** Scoped to the specific chat message/turn ID. **`triage` mode:** Stored in a dedicated `reviews` store/table separate from chat threads. |
| **Keyboard Shortcuts** | Shared navigation (`J`/`K` next/prev comment or hunk) + `triage`-specific triage keys (`A` approve, `E` edit, `X` dismiss). |

---

## 6. Recommended Phased Rollout

* **Phase 1 (Foundation & Use Case 1):** Swap current diff modal renderer to `@pierre/diffs`, separate the applicability badge from the `Review` button, and add line commenting + `Send Review to AI` back into the chat turn loop.
* **Phase 2 (Hunk Locking & Turn Diffing):** Add `[Keep]` hunk locks and turn-over-turn comment resolution tracking (`3/3 addressed`).
* **Phase 3 (Use Case 2 Workspace):** Add the `Reviews` sidebar tab, the 3-pane triage workspace, AI draft generation with severity filtering, the scoped chat sidekick, and Markdown/GitHub export.
