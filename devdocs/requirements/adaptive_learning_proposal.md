# Proposal: Adaptive Learning

## Goals and design principles

Build a standalone Adaptive Learning application (Session owner `adaptivelearner`) inside the FlexiGPT Wails desktop platform for deliberate skill building across DSA interview prep, programming language tracks, kids' Olympiads, chess tactics, and system design cases.

- **Continuous, self-paced sessions:** A session is an open-ended workspace scoped to a pack, stage, or topic, mirroring Code Reviewer's continuous session model. There are no daily sessions, batch quotas, streaks, XP points, badges, or overdue walls. Users solve one item or thirty in a sitting and return whenever they want.

- **Offline and manual first:** A user can install or mount a pack and start practicing immediately without configuring an API key. Deterministic local checkers handle grading and progression at local speed.

- **AI as a minor side character:** AI never interrupts a session, never opens automatically, and never mutates mastery state directly. Users open the AI panel explicitly when stuck or when they want an approach critique.

- **Zero backend domain coupling:** All BKT, FSRS (`ts-fsrs`), skill graph validation, pack indexing, and mock orchestration live in the TypeScript frontend. The Go host supplies a generic application registry and scoped JSON document store. It has no Adaptive Learning-specific tables, session types, or curriculum logic.

- **Reuse the App SDK shell:** Reuse `TabsWorkspace`, four-surface `EdgePanel` sleeves, owner-scoped Session Search, CodeMirror Monokai editing, `<InteractiveSvgViewport/>`, Remark and KaTeX Markdown rendering, and existing model, reasoning, attachment, and Skill preparation controls.

## Curriculum hierarchy

To give every domain a clear progression ladder without tying the system to academic terminology, Adaptive Learning uses a five-layer hierarchy where only Pack, Skill, and Item are required.

```text
Pack  (mounted repo or folder; durable progress boundary)
 └── Stage  (optional coarse rung or track; natural boundary for a Stage Mock)
      └── Topic  (optional cluster of related skills; holds one Concept Brief)
           └── Skill  (required atomic DAG node; owns prereqs, BKT, and FSRS)
                └── Item  (required concrete problem tagged with one or more Skills)

```

- **Pack:** Top-level container corresponding to a local folder or cloned repo. All durable mastery and attempt history are keyed to the Pack and its Skills.

- **Stage (optional):** A coarse rung on the ladder or a parallel track (such as a grade level, rating band, or difficulty tier). Stages provide clear milestones and default scopes for cold mocks.

- **Topic (optional):** A thematic grouping of closely related skills that shares an optional Concept Brief (the reference material linked from active problems). Topics support focused practice and Test Out.

- **Skill (required):** The atomic unit the adaptive engine tracks. Prerequisite edges (`prereqs`), BKT mastery probability, and FSRS retention stability live strictly on Skill nodes.

- **Item (required):** An individual problem or exercise tagged with one or more Skill IDs and a difficulty tier or rating.

If a mounted dataset has no `graph.yaml`, Stages and Topics are omitted and the pack degrades cleanly to `Pack -> Skill -> Item`.

| Domain               | Pack                | Stage (optional)                        | Topic (optional, holds Brief) | Skill (DAG node)                            |
| -------------------- | ------------------- | --------------------------------------- | ----------------------------- | ------------------------------------------- |
| DSA interview prep   | DSA Python          | Foundations / Core / Advanced           | Sliding Window                | Variable Window (`sw.variable`)             |
| Programming language | Go Fundamentals     | Tour / Idioms and Concurrency           | Channels                      | Select and Cancellation (`go.select`)       |
| Kids' Olympiad       | Kids' Olympiad      | Grade 5 Numerical / Analytical / Visual | Number Series                 | Alternating Series (`num.alt_series`)       |
| Chess tactics        | Chess Tactics       | 800-1200 / 1200-1600 / Endgames         | Pin                           | Pin Tier 2 (`pin.t2`)                       |
| System design        | System Design Cases | Data Layer                              | Caching                       | Write-Through vs Write-Back (`cache.write`) |

## Scoped sessions and shared progress

A large pack (such as a full Grade 1 to 12 Olympiad bank or a multi-tier Chess puzzle set) should not force all activity into one monolithic workspace. Instead, Adaptive Learning separates durable learner progress from active sessions:

- **Shared progress at Pack + Skill level:** All attempts, BKT probabilities, FSRS schedules, and item exposure records live on `(pack_id, skill_id)` and `(pack_id, item_id)`. Solving an item in a Topic session updates the exact same mastery and FSRS state seen by a Stage session.

- **A Session is a scoped workspace:** Every tab in `TabsWorkspace` represents a scoped session defined by `(pack_id, scope_type: pack | stage | topic, scope_id, mode: practice | mock)` paired with a scoped AI Session (`owner: adaptive_learning`).

- **Sensible pack defaults with free branching:** Each pack declares `default_session_scope: stage | topic | pack` in `pack.yaml` (defaulting to `stage` when Stages exist, otherwise `pack`). Users can spawn any Stage or Topic as its own independent tab at any time.

- **Scope-aware FSRS interleaving:** In a Stage session, the adaptive stream pulls due FSRS skills and active BKT frontier skills across that Stage's topics, preserving cold pattern recognition. In a Topic session, the stream stays strictly inside that Topic for focused study and scoped AI Q&A.

| Pack                | Default session scope | Typical Stage session                                    | Typical Topic session                                         |
| ------------------- | --------------------- | -------------------------------------------------------- | ------------------------------------------------------------- |
| Kids' Olympiad      | `stage`               | `Olympiad: Grade 5 Numerical` (interleaves grade topics) | `Olympiad: Number Series` (focused drill on one weak chapter) |
| Chess Tactics       | `stage`               | `Chess: 1000-1200` (mixed cold motif recognition)        | `Chess: Pin` (focused repetition on one motif)                |
| DSA Interview Prep  | `stage` or `topic`    | `DSA: Foundations` (interleaved tier practice)           | `DSA: Sliding Window` (deep dive with brief and Q&A)          |
| Go Fundamentals     | `stage`               | `Go: Tour` or `Go: Idioms`                               | `Go: Channels` (isolated concurrency drills)                  |
| System Design Cases | `pack` or `topic`     | `System Design`                                          | `System Design: Caching` (focused case and notes)             |

## Adaptive engine and policies

Two lightweight algorithms split responsibility cleanly across every Skill node: BKT (Bayesian Knowledge Tracing) drives initial acquisition across unseen items, and FSRS (Free Spaced Repetition Scheduler) drives long-term retention by resurfacing mastered skills with fresh unseen items when recall decays.

```text
  Read / Skip --> Attempt --> Verify --> Update BKT / FSRS --> Next Item
                     |                                            |
                     +---- Optional Hints / Brief / Ask AI -------+
                     +---- Cold Mock (labels hidden) -------------+

```

### Skill lifecycle

| State      | Active engine | Behavior in practice                                                               | Transition trigger                                                                |
| ---------- | ------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Unseen     | None          | Waiting behind prerequisites or unstarted                                          | Prerequisites met (or soft-gated) and first item opened                           |
| Learning   | BKT           | Serves unseen items and updates mastery probability $P(L)$                         | Crosses target threshold (`familiar` or `mastered`) with minimum item floor       |
| Familiar   | BKT or None   | Non-blocking orientation state for tour-style or rubric tracks                     | Optional progression to `mastered`, or stays complete if `familiar` is the target |
| Mastered   | FSRS          | Initializes FSRS stability; surfaces a fresh unseen item when `next_due_at` passes | Failure (`Again`) drops stability and optionally enters `relearning`              |
| Relearning | FSRS + BKT    | Surfaces 2 to 3 focused drills on a lapsed skill                                   | Crosses recovery threshold and returns to `mastered` with reduced stability       |

### Four policy knobs

Rather than hardcoding separate engines per domain, every pack sets defaults for four policy knobs, and any Stage, Topic, or Skill node can override them:

- **`gate_policy`:** Sets target state (`familiar` at $P(L) \ge 0.65$ with 1 to 2 checks and non-blocking progression, or `mastered` at $P(L) \ge 0.92$ to $0.95$ with 3 to 5 unseen items and prerequisite unlocking).

- **`eval_policy`:** Controls BKT slip and guess parameters (`strict` for deterministic tests and engines at `0.10 / 0.10`, `mcq` with elevated guess rate `0.25`, or `tolerant` for rubric checklists with dampened movement `0.20 / 0.25`).

- **`fsrs_mode`:** Chooses `active_push` (gently interleaves due skills into the adaptive stream without creating a blocking backlog), `passive_nudge` (tracks decay silently and flags stale skills in the tree without pushing them into the stream), or `none` (no scheduled reviews after reaching target state).

- **`mock_policy`:** Configures `cold_timed` (hidden tags, hints and AI locked, timer active), `mixed_untimed` (hidden tags without a strict clock), or `off`.

| Domain example                | Gate policy                     | Eval policy | FSRS mode       | Mock policy     |
| ----------------------------- | ------------------------------- | ----------- | --------------- | --------------- |
| Go tour (basics)              | `familiar` (soft)               | `strict`    | `none`          | `off`           |
| Go idioms and concurrency     | `mastered` (hard)               | `strict`    | `passive_nudge` | `mixed_untimed` |
| DSA interview prep            | `mastered` (hard)               | `strict`    | `active_push`   | `cold_timed`    |
| Kids' Olympiad (Grade 1 to N) | `mastered` (hard)               | `mcq`       | `active_push`   | `cold_timed`    |
| Chess tactics                 | `mastered` (hard, rating tiers) | `strict`    | `active_push`   | `cold_timed`    |
| System design cases           | `familiar` (soft)               | `tolerant`  | `passive_nudge` | `mixed_untimed` |

### Base invariants

- **Strict content and state separation:** Mounted folders and cloned repos are strictly read-only. User progress never writes into pack directories.

- **Stable semantic IDs:** Packs, skills, and items use author-defined slugs (`pack_id`, `skill_id`, `item_id`), never auto-increment IDs or content hashes, so upstream edits never reset history.

- **Append-only attempt ledger as source of truth:** Every attempt appends an immutable record. BKT and FSRS tables are materialized caches that can be replayed deterministically if policy knobs or weights change.

- **Validated DAG with safe fallback:** Explicit graphs are verified acyclic on load, with clear lint errors for broken references. Missing graphs fall back automatically to flat, difficulty-tiered skills.

- **Normalized engine boundary:** BKT and FSRS never parse source code, math text, chess moves, or rubrics. Every interaction runner emits `(skill_ids, pass_bool, fsrs_grade, hints_used, duration_ms)`.

- **Graceful pack drift:** If an updated repo removes or renames an item, historical attempts remain intact, missing items are skipped during selection, and skill mastery is preserved.

## Onboarding, discovery, and pack tracking

Opening a new tab in `TabsWorkspace` shows a single-page launcher with no setup wizard and no API key gate.

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ [ Olympiad: Grade 5 x ]  [ DSA: Sliding Window x ]  [ + ]                    │
├──────────────────────────────────────────────────────────────────────────────┤
│  RECENT SESSIONS                                                             │
│  ┌──────────────────────┐  ┌──────────────────────┐  ┌─────────────────────┐ │
│  │ Olympiad: Grade 5    │  │ DSA: Sliding Window  │  │ Chess: 1000-1200    │ │
│  │ Stage | 9/18 skills  │  │ Topic | 1/2 skills   │  │ Stage | 6/15 skills │ │
│  └──────────────────────┘  └──────────────────────┘  └─────────────────────┘ │
│                                                                              │
│  INSTALLED PACKS                                                             │
│  DSA Python (14/25) [Open Stage v]   Kids' Olympiad (22/90) [Open Stage v]   │
│                                                                              │
│  START SOMETHING NEW                                                         │
│  [ Curated Starters ]   [ Import Repo / Folder ]   [ Find with AI ]          │
│                                                                              │
│  ┌─────────────────────────────────────────────────────────────────────────┐ │
│  │  DSA Interview Prep (Python)     ~25 skills | 750 items      [Install]  │ │
│  │  Go Tour and Idioms (Exercism)   36 skills | 168 items       [Install]  │ │
│  │  Kids' Olympiad (Grade 1-12)     Numerical, Logic, Visual    [Install]  │ │
│  │  Chess Tactics (Lichess Curated) 40 skills | 10k puzzles     [Install]  │ │
│  │  System Design Cases             25 briefs | 20 rubric cases [Install]  │ │
│  └─────────────────────────────────────────────────────────────────────────┘ │
└──────────────────────────────────────────────────────────────────────────────┘

```

### Entry paths

- **Recent Sessions:** Reopens any recent scoped practice or mock session in one click. Historical sessions are also accessible via owner-scoped Session Search (`owner: adaptive_learning`).

- **Installed Packs:** Selecting an installed pack expands its Stages and Topics so the user can launch a new Stage session, Topic session, or Stage Mock directly.

- **Curated Starters:** Backed by a small bundled catalog JSON inside the app (no marketplace backend), with optional refresh from a public catalog URL via `fetchURL`. Clicking Install invokes the host GitHub or Hugging Face cloner into a default managed packs directory and opens the pack's default scope immediately.

- **Import Repo / Folder:** One URL input auto-detects GitHub repository URLs and Hugging Face dataset URLs (optionally previewing `pack.yaml` metadata via `fetchURL` before cloning into the managed directory), paired with a Pick Local Folder button (`pickDir`) that mounts an existing directory in place without copying files.

- **Find with AI:** Optional discovery view using the user's configured model to suggest matching starter packs, locate public GitHub or Hugging Face datasets, or draft a `pack.yaml` and `graph.yaml` wrapper. If no API key is configured, a quiet inline link points to model settings while Curated Starters and Import remain fully usable.

### Tracking mounted packs

All pack metadata is stored in the user store (`packs` sub-schema) keyed by `pack_id`:

- **Cloned repos (`github` or `huggingface`):** Store `remote_url`, `local_path`, and `last_synced_ref`. A quiet Sync button pulls updates and refreshes the pack cache without touching progress.

- **Local folders (`local_dir`):** Store `local_path` and a directory fingerprint. Clicking Refresh re-walks the folder and updates changed files.

- **Relocate recovery:** If a user moves a local folder on disk, the pack entry offers a Relocate Folder action (`pickDir`) that rebinds `local_path` to the existing `pack_id` with zero history loss.

## Workspace layout and panel roles

The workspace reuses the four-surface `EdgePanel` frame from Diagrammer and Code Reviewer. All three collapsible panels (Left, Right, and Bottom) are edge-attached sleeves controlled by identical projecting folder-style toggle puller tabs, with no continuous toolbar or permanent bottom bar connecting them. Side toggles sit at the top, the bottom toggle is geometrically centered, and mounted editor and composer state is preserved across collapse and expand transitions.

| Surface          | Responsibility                                                                                                                              | Default state                   |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| Center Stage     | Scope bar, problem statement, guidance pointer, native input surface, and Prev/Next/Submit controls                                         | Always visible                  |
| Left EdgePanel   | Scoped progress summary, curriculum tree (rooted at session scope with full-pack link), Mock Tests, Recent Misses, and Pack Overview/Policy | Open on desktop                 |
| Right EdgePanel  | Reference drawer with three tabs: Hints, Solution, and Brief                                                                                | Closed (sleeve puller tab only) |
| Bottom EdgePanel | Minimal-intervention AI assistant with problem context chip, optional Coaching Skill, attachments, and model controls                       | Closed (sleeve puller tab only) |

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ [ DSA: Foundations x ]  [ Mock: Foundations x ]  [ + ]                       │
├────────────────────┬────────────────────────────────────────┬────────────────┤
│ [<] DSA Python     │ Scope: Foundations       [Blind: On]   │                │
│ Foundations (5/7)  │────────────────────────────────────────│                │
│ [Full Pack] [Sync] │ Longest Substring Without Repeating    │                │
├────────────────────┤ Topic: Sliding Window  [Read Brief ->] │                │
│ TOPICS IN SCOPE    │                                        │          [ < ] │
│  v Arrays       ok │ Given a string s, return the length of │          Hints │
│  v Two Ptrs     ok │ the longest substring without          │          (2)   │
│  v Sliding W.  72% │ repeating characters...                │          Soln  │
│    * Fixed     due │                                        │          Brief │
│    * Variable  72% │ ┌─ CodeMirror (Monokai) ─────────────┐ │                │
│  > Binary S.   new │ │ def length_of_longest(s: str):     │ │                │
│                    │ │     ...                            │ │                │
│ MOCK TESTS         │ └────────────────────────────────────┘ │                │
│  [Stage Mock ->]   │                                        │                │
│  [New Custom Mock] │────────────────────────────────────────│                │
│  Past Mocks (2)    │ [< Prev] [Skip] [Reveal]  [Run][Submit]│                │
│                    │ (After submit: [Again|Hard|Good*|Easy] │                │
│ Recent Misses (3)  │                              [Next ->])│                │
│                    │                                        │                │
│ [Pack Overview]    │                 [ ^ AI ]               │                │
└────────────────────┴────────────────────────────────────────┴────────────────┘

```

### Center Stage

- **Scope header:** Displays the current session scope (`Scope: Foundations` or `Scope: Sliding Window`), the Blind Tags toggle, and a quiet local runner status indicator when relevant (for example, `Python 3.12 ready` or `Python missing`) mirroring Code Reviewer's CLI readiness pattern.

- **Guidance pointer:** Placed directly below the problem title whenever the active skill belongs to a Topic with a Concept Brief. When Blind Tags is off, it displays the topic name (`Topic: Sliding Window ->`). When Blind Tags is on and the item is unsolved, it masks the topic (`Read related brief (reveals topic)`). Clicking it opens the Right EdgePanel directly to the `Brief` tab without clearing the user's in-progress answer.

- **Navigation and submission bar:**
  - While solving: `< Prev`, `Skip`, and `Reveal Solution` on the left; `Run` (for code items) and `Submit` on the right.

  - After submitting or revealing: Verdict appears inline, the auto-computed grade strip appears (`Again | Hard | Good | Easy` with the system's pick pre-selected for optional 1-click override), and `Next ->` becomes the primary `Cmd+Enter` / `Ctrl+Enter` action.

  - Stepping backward with `< Prev` browses earlier items from the current session in read-only mode alongside your submitted answer and Right Panel solution, with a `Jump to Current` action.

### Left EdgePanel

- **Scope header:** Shows factual progress for the active scope (`5/7 skills mastered`, `2 due`), a `Full Pack` toggle to inspect the entire pack tree or open another Stage or Topic in a new tab, and a `Sync / Refresh` icon.

- **Curriculum tree:** Expandable Topics and Skills within the active scope with quiet state markers (`unseen`, `%` while learning in BKT, `ok` for familiar/mastered, `due` when FSRS schedules review, `lock` when hard-gated). Clicking a Topic opens its Concept Brief in Center Stage with `Practice Here`, `Open in New Tab`, and `Test Out` actions. Clicking a Skill serves items for that skill.

- **Mock Tests section:** Inline `Stage Mock` action for the active scope, a `New Custom Mock` builder (select stages or topics, item count, and optional timer), and `Past Mocks` with date, score, and elapsed time to reopen any historical debrief.

- **Recent Misses and Pack Overview:** Quick list of recently failed items within the pack, plus an `Overview / Policy` view showing mastery per Stage, skills currently due or stale, recent attempt history, and per-pack policy overrides (Blind Tags default, soft vs. strict gating, FSRS mode).

### Right EdgePanel

Closed by default while solving so spoilers stay hidden, displaying a quiet hint count badge on its sleeve puller tab. Houses three tabs:

- **Hints:** Graduated reveal (`Hint 1 of 3`, `Reveal Next Hint`). Viewing hints factors quietly into the computed grade.

- **Solution:** Locked behind `Reveal Solution (marks as missed)` while unsolved. Automatically unlocks and becomes active on submit or reveal, presenting the canonical solution, explanation, and complexity or shortcut notes.

- **Brief:** Renders the associated Topic's Markdown Concept Brief side by side with the active problem.

### Bottom EdgePanel

Collapsed by default to a single centered projecting sleeve puller tab (`^ AI`), matching Diagrammer's bottom `EdgePanel` sleeve. Never opens automatically.

- **Explicit entry only:** Opens only when the user clicks the bottom puller tab.

- **Automatic context chip:** Attaches a removable chip containing the current problem statement, user's current draft, latest test output if run, and solved/unsolved state to eliminate copy-pasting.

- **Controls:** Reuses model selection, reasoning, advanced model parameters, optional attachment picker (for personal notes or docs), and an optional Coaching Skill picker (`adaptive-learning-coach` tag).

## Input surfaces for code, math, and text

CodeMirror is used strictly for `code` items. For math and short answers, forcing raw LaTeX or a code editor creates friction, especially for kids or rapid Olympiad drills. Each of the five interaction primitives renders a purpose-built input surface reusing existing platform components:

| Interaction type  | Primary domains                                                  | Input surface                                                                                                                                   | Verification (v1)                                                           |
| ----------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `choice`          | Olympiad (Numerical, Analytical, Visual), theory, grammar        | Clickable option cards rendered via existing Remark + KaTeX, `<InteractiveSvgViewport/>` for SVGs, and `readFile` binary mode for raster images | Exact index or multi-index match                                            |
| `short_answer`    | Olympiad math, GSM8K, ASDiv, numeric and cloze checks            | Plain single-line text input; when `input_mode: "math"`, adds ASCII-math live KaTeX preview + compact symbol strip                              | Normalized string, numeric tolerance, or simplified rational fraction match |
| `code`            | DSA interview prep, Go tour and idioms, SQL                      | CodeMirror (Monokai) editor with language mode and inline Run / Test output tray                                                                | Closed host shell runner executing local toolchain tests via `stdin`        |
| `rubric_freeform` | System design cases, architecture critiques, written derivations | Multi-line Markdown textarea with Write / Preview toggle (existing Remark + KaTeX) paired with interactive rubric checklist                     | User-confirmed rubric checklist (optional AI critique suggests ticks)       |
| `domain_plugin`   | Chess tactics and endgames                                       | Embedded interactive board (`fen` + `uci_moves`)                                                                                                | Deterministic move sequence check                                           |

### Math text input without a heavy math engine

For `short_answer` items with `input_mode: "math"`:

- **Natural ASCII math entry:** Users type normally (`3/4`, `sqrt(2)`, `x^2 + 1`, `pi`, `2:3`) into a standard text input. Raw LaTeX (`\frac{3}{4}`) is also accepted if typed directly.

- **Live KaTeX preview:** A lightweight deterministic ASCII-to-LaTeX formatter (\~60 lines of TypeScript handling fractions `a/b`, powers `^`, `sqrt(...)`, `pi`, `<=`, `>=`, `!=`) feeds the existing KaTeX renderer so formatted math previews live directly beneath the field.

- **Optional compact symbol strip:** A single unobtrusive row of clickable chips (`/` fraction, `^` power, `sqrt()`, `pi`, `<=`, `>=`, `!=`) inserts syntax at the cursor for kids or mouse users.

- **Clean v1 normalization:** Before comparing against `accepted_answers`, the checker trims whitespace, normalizes Unicode minus and multiplication signs, reduces simple integer fractions (matching `0.5`, `1/2`, and `2/4` when numeric/rational checking is enabled), and checks optional numeric tolerance. Full symbolic algebra equivalence is deferred.

## Core user flows

### Continuous scoped practice

1. Open or resume a scoped session tab (for example, `Olympiad: Grade 5 Numerical` or `DSA: Sliding Window`). Land directly on the next selected item with Hints and AI closed. Stop after 2 items or continue for 40 with no session timer or quota wall.

2. Need context? Click `Read Brief ->` to open the Topic brief in the Right Panel without losing your draft, step through static Hints in the Right Panel, or click the Bottom puller tab for one targeted AI question.

3. Submit to run deterministic verification. Review the unlocked canonical solution and explanation in the Right Panel, optionally override the pre-selected grade (`Again | Hard | Good | Easy`), and press `Cmd+Enter` for `Next ->` (or `< Prev` to revisit an earlier item).

### Topic brief and test-out

Clicking any Topic in the Left Panel displays its Concept Brief in Center Stage with header actions to practice in the current tab, open the Topic in a new session tab, or run `Test Out`. Test Out serves 2 to 3 unseen cold items with hints disabled: passing cleanly marks the Topic's skills as reaching their target state (`familiar` or `mastered`), seeds FSRS if enabled, and unlocks downstream nodes immediately; missing drops straight into practice on the failed skill.

### Cold mocks and debrief loop-back

Launching a Stage Mock or Custom Mock opens an independent tab in `TabsWorkspace` (for example, `Mock: Foundations`) with no automatic eviction policy.

- **During the mock:** The Left EdgePanel switches to a numbered question navigator (`Q1` to `Q6` with answered indicators). Topic and skill tags are hidden, the Right and Bottom panels are locked, and an optional countdown timer runs in the top bar. Users move freely between items and finish with `Submit Mock`.

- **Debrief and feedback loop:** Submitting switches the tab into Debrief view showing pass/fail per item, time spent, revealed hidden skill tags, Right Panel solutions, and unlocked Bottom AI access. Clean passes extend FSRS stability; misses or timeouts lower stability or push those skills to the front of the adaptive selector in future practice.

## Minimal-intervention AI and Skill integration

- **Coaching Skills (`adaptive-learning-coach` tag):** Mirrors Code Reviewer's review instructions picker using the existing verified instruction preview API and template preparation API. Prepared instruction text is included inline in coaching requests rather than activated as Session Skills, and Skill resources are not automatically attached.

- **Protocol ownership:** Adaptive Learning owns the prompt framing, including explicit solved/unsolved flags so the model avoids spoiling answers while an attempt is still in progress.

- **Standard message execution:** All AI calls use the ordinary Session message workflow with `usePendingInput: false`.

- **Scoped coaching history vs. durable progress:** Each Adaptive Learning tab binds its Bottom AI panel to its own scoped AI Session (`owner: adaptivelearner`), keeping Q&A history clean and searchable per Stage or Topic. AI responses never write directly to BKT/FSRS tables.

- **No MCP or arbitrary tool calling:** Adaptive Learning does not expose MCP servers or arbitrary shell commands inside the AI panel.

## Content pack format and open datasets

Packs contain strictly plain, uncompressed files on disk (`.yaml`, `.md`, `.jsonl`, `.csv`, `.tsv`, `.svg`, `.json`, plus optional `.png`, `.jpg`, or `.webp` raster assets). No gzip or archive unpacking is supported.

```text
dsa-python-pack/
├── pack.yaml                # Manifest, default_session_scope, policy defaults, sources
├── graph.yaml               # Optional: Stages -> Topics -> Skill DAG + briefs
├── briefs/                  # Topic Concept Briefs (Markdown + KaTeX)
│   └── sliding-window.md
├── items/                   # Option A: Human-authored item directories
│   └── sw-var-004/
│       ├── item.yaml
│       ├── prompt.md
│       ├── solution.md
│       └── payload/
├── banks/                   # Option B: Plain dataset shards (JSONL / CSV / TSV)
│   └── problems.jsonl
└── assets/                  # Local SVGs or raster images referenced by relative path

```

### Declarative field mapper

To load flat open datasets without writing dataset-specific adapters in app code, `pack.yaml` supports a generic `sources` block mapping flat columns onto the canonical item schema:

```text
schema_version: 1
pack_id: "olympiad-math-core"
title: "Olympiad Numerical Core"
default_session_scope: "stage"
defaults:
  gate_policy: { target: "mastered", threshold: 0.94, min_items: 4, hard_gate: true }
  eval_policy: { mode: "mcq", p_slip: 0.10, p_guess: 0.25 }
  fsrs_mode: "active_push"
  mock_policy: "cold_timed"
sources:
  - file: "banks/hendrycks_math_slice.jsonl"
    format: "jsonl"
    interaction_type: "short_answer"
    input_mode: "math"
    map:
      id: "math-{{row_index}}"
      prompt: "$.problem"
      solution: "$.solution"
      difficulty: "$.level"
      skills: "$.type"
    payload_map:
      checker: "normalized_math"
      extract_answer_regex: "\\\\boxed\\{(.+)\\}"
    skill_aliases:
      "Number Theory": ["nt.core"]
      "Counting & Probability": ["comb.core"]

```

### Practical non-overlapping starter packs

Because a single learner consumes roughly 25 to 40 unseen items per skill over two years, curated starter packs slice large upstream datasets to keep plain uncompressed repos fast and lightweight (roughly 40 to 55 MB total across all five domains):

| Starter pack               | Upstream source                                                                       | Practical slice                                                               | Uncompressed size |
| -------------------------- | ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ----------------- |
| DSA Interview Prep         | `newfacade/LeetCodeDataset`                                                           | \~25 skills x 30 items (\~750 items) + 20-node DAG                            | \~20 to 25 MB     |
| System Design Cases        | `donnemartin/system-design-primer`                                                    | \~25 concept briefs + \~20 rubric cases                                       | \~1 to 2 MB       |
| Kids' Olympiad (G1 to G12) | `ASDiv`, `openai/gsm8k`, `hendrycks_math`, pre-baked `reasoning-gym` and `TACIT` SVGs | \~100 skills x 30 items (\~3,000 items, zero Python generator runtime)        | \~12 to 18 MB     |
| Go Tour and Idioms         | `exercism/go`                                                                         | Full track (168 items across 36 skills) converted from `config.json`          | \~3 to 5 MB       |
| Chess Tactics              | Lichess Open Puzzle DB                                                                | \~40 motifs x 4 rating tiers x 50 high-popularity puzzles (\~8k to 20k items) | \~1.5 to 3.5 MB   |

## Performance, indexing, and caching

Raw mounted repos are processed once into a disposable local WebView cache rather than reparsed on every tab open or duplicated into durable user storage.

- **Two-tier disposable cache (IndexedDB):**
  - _Lightweight Pack Index_ (loaded into memory when opening a tab): Holds the validated `graph`, skill-to-item ID lists, difficulty tiers, and item pointers (file path or shard key). Even for a 20,000-puzzle chess pack, this index is \~1 to 2 MB and loads in tens of milliseconds.

  - _Lazy Item Store_ (fetched on demand): For per-item directories (`items/*`), only `item.yaml` metadata is indexed during scan; `prompt.md`, `solution.md`, `payload`, and referenced `assets/*` are read lazily via `readFile` (text mode for Markdown/JSON/SVG, binary base64 mode for raster images) when an item is selected. For flat `.jsonl`, `.csv`, and `.tsv` banks, rows are parsed once during indexing into IndexedDB keyed by `(pack_id, item_id)` so large test payloads do not remain in JS heap memory.

- **Fast change detection:** On pack open or Sync/Refresh, the host directory walker computes a cheap directory fingerprint from `(relative_path, size, mtime)`. If the fingerprint matches the cached index, parsing is skipped completely. If changed, only modified files or shards are re-indexed.

- **Web Worker indexing:** JSONL/CSV parsing, declarative field mapping, and DAG validation run inside a dedicated Web Worker so mounting or refreshing a 20 MB pack never blocks UI rendering.

- **Bounded load warning:** Display a clear non-blocking warning if a user points a pack at an unsliced multi-hundred-megabyte raw dataset so desktop responsiveness stays predictable.

## Persistence and user store sub-schemas

The frontend entry point is `frontend/app/adaptive-learning/page.tsx`. Durable learner data lives strictly in the platform's generic per-user application store across seven schemas. Browser storage holds only allowlisted tab identities and the disposable IndexedDB pack cache.

### Platform storage contract

- Application ID: `adaptivelearner`.
- Display name: `Adaptive Learning`.
- The host seeds `genericsession`, `reviewer`, `diagrammer`, and `adaptivelearner` as built-in application registrations at startup.
- Platform identifiers (`appId`, `userId`, and registered schema names) use lowercase letters, digits, and hyphens. They do not use underscores.
- Application registration is managed through the settings application registry.
- `adaptivelearner` is already registered by the host before the frontend bridge starts.
- The application registers its seven named document schemas through the generic userdata service.
- All seven durable schemas use `scope: "user"`.
- An omitted `userId` resolves to the built-in `default` user.
- `PutDocument` replaces one complete JSON object.
- `GetDocument` retrieves one object by its logical document ID.
- `GetDocuments` retrieves a schema collection or all user-scoped application documents.
- `DeleteDocument` removes a mutable document.
- The `attempts` schema registers with `createOnly: true`. Finalized attempts use unique IDs and cannot be replaced or deleted through the generic API.
- Composite document IDs use `JSON.stringify([pack_id, skill_id])` or `JSON.stringify([pack_id, item_id])` within the platform document ID length limit.
- The `profile` schema uses the default singleton document ID.
- The frontend owns document validation, schema evolution, and replay of derived state.

### Durable learner schemas

| Sub-schema      | Primary key         | Stored fields                                                                                                                                                           |
| --------------- | ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packs`         | `pack_id`           | `source_type`, `local_path`, `remote_url`, `last_synced_ref`, `dir_fingerprint`, `policy_overrides_json`, `installed_at`                                                |
| `sessions`      | `session_id`        | `pack_id`, `scope_type`, `scope_id`, `mode`, `title`, `ai_session_id`, `last_item_id`, `last_opened_at`                                                                 |
| `attempts`      | `attempt_id`        | Append-only ledger: `timestamp`, `pack_id`, `session_id`, `item_id`, `mode`, `skill_ids_json`, `outcome`, `fsrs_grade`, `hints_used`, `duration_ms`, `eval_detail_json` |
| `skill-state`   | `pack_id, skill_id` | Materialized cache: `status`, `p_mastery`, `distinct_items_passed`, `stability`, `difficulty`, `last_review_at`, `next_due_at`, `reps`, `lapses`                        |
| `item-exposure` | `pack_id, item_id`  | `times_seen`, `last_seen_at`, `last_outcome`, `skipped`                                                                                                                 |
| `mocks`         | `mock_id`           | `pack_id`, `session_id`, `title`, `created_at`, `submitted_at`, `time_limit_sec`, `item_ids_json`, `responses_json`, `score_summary_json`                               |
| `profile`       | `singleton`         | `target_retention`, `fsrs_weights_json`, `default_coach_skill_id`                                                                                                       |

If a pack's policy knobs or FSRS weights change, the frontend replays `attempts` for that `pack_id` to deterministically rebuild `skill-state`. Local profile isolation comes directly from the host's per-user application store separation.

The attempt ledger is persisted before derived skill and item state. The generic store does not provide a transaction across document files. The frontend must support replay after an interrupted update.

Multiple active tabs share one frontend learner persistence service per application and user. That service coordinates updates to the same logical skill or item document. It does not maintain independent authoritative copies per tab.

## Host capabilities

Adaptive Learning keeps the Go backend free of app-specific logic and runs entirely on existing generic host primitives:

| Host capability                                     | Status                                                    | Usage in Adaptive Learning                                                                                                                     |
| --------------------------------------------------- | --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Application registry and scoped JSON document store | Backend implementation specified; frontend bridge pending | Uses the host-seeded `adaptivelearner` registration and persists the seven durable schemas through the generic userdata APIs                   |
| `pickDir`, `pickFile`                               | Available                                                 | Mounts local pack folders and relocates moved folders                                                                                          |
| `readFile` (text + binary base64)                   | Available                                                 | Reads plain text pack files lazily and loads local SVG or raster image assets without an asset server                                          |
| `fetchURL`                                          | Available                                                 | Optionally refreshes the Curated Starters catalog JSON and previews remote `pack.yaml` metadata before cloning                                 |
| Directory walker                                    | Available                                                 | Walks mounted packs (skipping `.git`, `node_modules`, `__pycache__`) and returns `(relative_path, size, mtime)` for cheap cache fingerprinting |
| GitHub and Hugging Face cloners                     | Available                                                 | Installs and updates starter packs or pasted repo/dataset URLs into a managed packs directory                                                  |
| Host automatic shell (with `stdin`)                 | Available                                                 | Executes local code runners (`python3`, `go test`) against test harnesses cleanly via `stdin`                                                  |

## Explicit non-goals

- No daily sessions, batch quotas, streaks, hearts, XP, badges, or overdue walls.

- No bookmarks or built-in scratchpad in this release.

- No gzip or compressed pack formats; all pack files are plain uncompressed text, SVG, or raster image files on disk.

- No pack approval or trust confirmation gates.

- No symbolic algebra engine in v1.

- No hosted course marketplace, user accounts service, or cloud sync backend.

- No Adaptive Learning-specific Go backend storage, APIs, or curriculum logic.

- No Docker containers or external code-execution servers.

- No MCP dependencies or arbitrary tool execution inside the AI assistant.

- No automatic AI mutations of BKT/FSRS state.

## Deferred and future considerations

- **Symbolic math equivalence checking:** Integrating a lightweight JS/Wasm algebra engine (such as `nerdamer` or `@cortex-js/compute-engine`) so equivalent algebraic forms like `(x + 1)^2` and `x^2 + 2x + 1` verify automatically without enumerating variants.

- **WYSIWYG math input (`mathlive`):** Upgrading `input_mode: "math"` to `<math-field>` if advanced algebra or calculus packs later benefit from visual stacked fractions and nested roots beyond ASCII math + live KaTeX preview.

- **Multi-file scratch execution for compiled language tracks:** Confirming a simple host temporary-directory pattern for multi-file `go test` exercises (such as `exercism/go`) alongside single-file `stdin` execution.

- **Personalized FSRS optimizer:** Running FSRS weight optimization over the local `attempts` ledger once a user logs 500+ reviews.

- **Deferred UX and portability additions:** Bookmarks, a Center Stage scratchpad, portable attempt-ledger JSONL export/import for cross-machine backup, and natural-language audio playback.
