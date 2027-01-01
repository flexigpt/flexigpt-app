# Proposal: Unified Offline Diagramming Studio

## Implementation record

The Diagrammer application is a separate consumer of the App SDK.
Its frontend entry point is `frontend/app/diagrams/page.tsx`.

The current implementation supports Mermaid, D2, Graphviz, Excalidraw
and Draw.io. PlantUML has been removed from the active scope.
History is managed through advanced model parameters only.
The shared document workspace page, isolated text request configuration,
and ordinary-message workflow resolution are App SDK responsibilities.
The model status rail uses the common Session model status projection.
Durable version reconstruction reads the narrow message text projection.
Diagrammer does not depend on Code Reviewer or its provider integration.
The desktop route and navigation integration are complete.

The following design decisions apply to the frontend implementation:

- The explicit Session owner is `diagrammer`.
- New Sessions are created through the owner-aware `createSession` command.
- Session ownership is validated again after runtime hydration.
- Diagram tabs are independent and have no automatic eviction policy.
- Browser storage contains allowlisted tab and command identities only.
- Working source is saved as a framed next-turn user input.
- Completed, durable assistant messages are version candidates.
- Local rendering determines whether a candidate is a valid diagram version.
- Historical previews do not replace the editable working copy.
- An explicit restore creates a new working copy without deleting history.
- Manual-source comparison is independent of the unsaved-changes flag.
- Format conversion and repair explicitly include the relevant source.
- Format instructions are bundled local Markdown resources.
- Diagrammer does not require an installed Skill or MCP server.
- Shared SVG presentation and CodeMirror editing belong to the App SDK.
- The Chat Mermaid enlargement surface uses the shared SVG viewport.

### Source delivery status

- [x] Frontend workspace and shared component source authored.
- [x] Session submission and version projection source authored.
- [x] Local Mermaid and Graphviz renderer integration authored.
- [x] D2 and Excalidraw integration source authored.
- [x] Basic local Draw.io geometry rendering authored.
- [x] Deterministic protocol and tab tests authored.
- [x] Initial repository patches applied by the application owner.
- [x] Desktop route and navigation registration integrated.
- [x] Shared model status and durable message-text refinements authored.
- [ ] Session owner and pending-input behavior verified against the backend.
- [ ] D2 worker and WebAssembly distribution verified.
- [ ] Excalidraw offline font and shape identity behavior verified.
- [ ] Full Draw.io stencil and routing compatibility integrated.
- [ ] Exact source mapping for all diagram families verified.
- [ ] Production Wails offline rendering verified.
- [ ] Type checking, lint, tests and desktop acceptance checks passed.

Source delivery does not constitute runtime verification.

In this proposal, I outline the architecture, symmetric collapsible layout, and concrete LLM protocol for an offline-first, multi-format Diagramming Studio inside our Wails (Go + React/TypeScript) desktop app.

The studio mirrors our existing Chat UI's muscle memory while reusing shared primitives already available in common, including the tab workspace, session search, collapsible edge panels, interactive SVG viewport, and most core domain capabilities. The center diagram canvas has three independently collapsible surfaces: Code Panel (Left), Version Timeline (Right), and AI Composer (Bottom). We support Mermaid, D2, PlantUML, Graphviz, Excalidraw, and Draw.io with zero Docker, zero external servers, and zero MCP dependencies.

## Shared Component Strategy and Reuse

Most domain primitives, the tab workspace, and session search are already available in common and shared across applications.

- Owner-scoped Session Search (`appsdk/sessions/components/search`):
  - Chat and Diagrammer share the Session search input, recent results, local title matching, backend content search, pagination, keyboard navigation, confirmation, and coordinated deletion lifecycle.
  - Each application supplies its explicit Session owner, product labels, title fallback, selection callback, and open Session IDs.
  - Search caches and asynchronous request generations are isolated by mounted search scope.
  - Diagrammer must validate the owner again when it hydrates a selected Session. Search filtering does not replace authoritative ownership validation.
  - Diagrammer can provide application-specific result metadata and additional deletion restrictions without importing Chat components.
  - Deletion confirmation closes immediately after the user confirms or dismisses it. A bounded background observer processes terminal deletion evidence without blocking the workspace or cancelling an admitted backend command.
- Collapsible Edge Panels (`appsdk/app/components/edgepanel`):
  - Chat and Diagrammer share a controlled `EdgePanel` frame with bottom, left, and right placement, docked and overlay modes, custom toggle icons, and two independently oriented action groups.
  - Each panel is an edge-attached sleeve with separate projecting folder-style tabs for its toggle and action groups. There is no continuous action toolbar connecting those tabs.
  - The bottom toggle is geometrically centered. Side toggles are positioned at the top. Empty action tabs disappear completely.
  - The sleeve owns its long-axis dimensions through `bottomWidth` and `sideHeight`. The application content fills the available surface with a small configurable inset.
  - The bottom sleeve defaults to a responsive width of 11/12 and 5/6 at XL. Side sleeves are vertically centered and have independently configurable expanded width and height.
  - Opening and closing use directional CSS transitions and respect reduced-motion preferences. Panel geometry does not require a JavaScript measurement feedback loop.
  - The frame preserves mounted editor and composer state during collapse. The application owns visibility, focus requests, automatic collapse, and dirty-state policy.
  - The Code Panel uses a left panel with an edit opener and a directional close chevron.
  - The Version Timeline uses a right panel with default directional chevrons.
  - The AI Composer uses a bottom panel with the default directional chevrons.
  - Desktop side panels can participate in normal workspace layout. Narrow-screen panels can overlay the canvas without replacing their editor instances.
- Generic Workspace Tabs (`appsdk/app/components/tabs`):
  - Chat and Diagrammer use the same headless tab runtime, React integration hook, tab bar, and workspace layout available in common. Each application owns its tab model and session integration. The diagram's title lives exclusively in the tab title (no redundant headers inside the workspace).
  - Chat maintains one reusable scratch tab and its existing 16-tab LRU policy.
  - Diagrammer creates independent diagram tabs without automatic eviction of unsaved work. It owns dirty-state confirmation, session hydration, and editor lifecycle.
  - Each application selects a separate persistence key and explicitly projects safe tab metadata. Diagram source and version history remain session-owned.
- Shared `<InteractiveSvgViewport />` Component:
  - Extract our existing Mermaid zoom/pan logic into a prop-controlled viewport supporting zoom, pan, fit-to-screen, fullscreen expand, dark/light diagram theme toggle, theme-aware PNG/SVG download, and optional click-to-select node callbacks. Chat markdown renders use it with selection disabled; Diagrammer enables click-to-target selection via props.
- Reused Cockpit Controls:
  - Directly reuse our existing Attach (Files, Directories, URLs) component and History Scope selector inside the bottom composer.
- Decoupled Prompt Input and Monokai Code Editor:
  - Prompt Input: A lightweight, dedicated text input box in the bottom composer for reliable typing (avoiding current Plate stability quirks, with a path to unify later).
  - Code Panel: CodeMirror or Monaco locked strictly to a Monokai theme (matching our existing Shiki Monokai markdown highlighter). Only subtle container background/border decorations adjust to the app UI.

## UX, Layout and Responsive Strategy

Desktop layout with 3 collapsible surfaces around the center canvas:

```text
┌──────────────────────────────────────────────────────────────────────────────────┐
│ [ Checkout Flow × ]  [ Auth ERD × ]  [ + ]                                       │
├────────────────────┬────────────────────────────────────────┬────────────────────┤
│ [«] Code (v3)      │      [Theme][Zoom][Expand][Download]   │ Versions       [»] │
│ [Import][Exp][Save]│                                        │                    │
│ (Monokai)          │                    ┌───────────────┐   │  ● v1 [Mermaid]    │
│                    │                    │🎯 Auth Svc [×]│   │    ▸ AI notes (1)  │
│                    │                    │[Ask AI] [Code]│   │  ● v2 [Mermaid]    │
│ 12 API --> Auth    │       ┌───────┐    └───────┬───────┘   │    ▸ AI notes (1)  │
│>13 Auth[Auth Svc]  │       │  API  │ ───► ┌─────┴────┐      │  ◉ v3 [D2]         │
│ 14 Auth --> DB     │       └───────┘      │*Auth Svc*│      │    ▸ AI notes (1)  │
│                    │                      └──────────┘      │                    │
│                    ├────────────────────────────────────────┤                    │
│                    │ [Format▾][Model▾][Rsn▾][History▾] [⌄]  │                    │
│                    │ [🎯 "Auth Svc" (L13) ×] [↻ Send Full]  │                    │
│                    │ [+ Attach (File/Dir/URL)] [Ask AI... ] │                    │
└────────────────────┴────────────────────────────────────────┴────────────────────┘
```

Panel placement and behavior:

- Top Bar: Use `TabsWorkspace` from `appsdk/app/components/tabs`. The tab title is the diagram title. The `+` action creates an independent diagram workspace.
- Left Collapsible Panel (Code Panel - Current Version): Displays the active version's source in Monokai. All code-level actions live together in its header: Import, Export, and Save.
- Center Viewport (`<InteractiveSvgViewport />`): Houses the rendered diagram with a top-right floating toolbar for Dark/Light Theme, Zoom, Expand to Fullscreen, and Theme-Aware Download (PNG / SVG).
- Right Collapsible Panel (Version Timeline): Subtle list of AI-committed versions, where every version displays its format badge (e.g., `v1 [Mermaid]`, `v3 [D2]`). Assistant text replies are collapsed by default between versions.
- Bottom Collapsible Composer (Center-Anchored): Houses Format, Model, Reasoning, History, Target Chip, Send Full, Attach (Files/Dirs/URLs), and the prompt input.
  - Auto-Collapse: Opens by default on an empty session. Immediately after sending a prompt, it auto-collapses downward to maximize canvas space, leaving a compact button at the bottom to re-open it.

Responsive behavior on smaller screens:

- Because Left, Right, and Bottom are all collapsible surfaces, we do not need a separate stacked layout. On narrow screens, all three act as collapsible overlays over the center canvas—only their defaults change (Left and Right default to closed; Bottom defaults to open only on an empty session).

## AI Flow vs. Diagram Source (Session-Only Model)

We are not building a separate file-management or standalone "Save Diagram" database; everything lives inside the session.

- AI Turns Create Versions: Every completed AI generation or edit commits a version node (`v1`, `v2`, `v3`) in the session with `{ id, format, source, summary }`.
- Manual Edits Equal Editing the Pending/Open User Turn: When a user edits code manually in the Left Code Panel, the SVG live-renders immediately, but it does not create a new version node in the timeline. Clicking Save (next to Import/Export) simply updates the current open/pending user turn's working source in the session—multiple manual saves without an AI turn overwrite that same pending state rather than creating multiple snapshots. (Optional sugar for explicit manual checkpoints can be added later if needed.)
- Import Code vs. Attach Context:
  - Import (Left Code Panel): Loads a diagram file (`.mmd`, `.d2`, `.puml`, `.dot`, `.excalidraw`, `.drawio`), auto-detects its format, and populates the working source locally (zero LLM call).
  - Attach (Bottom Composer): Reuses our Files, Directories, and URLs attachment flow so the LLM can read codebases, schemas, or docs to generate diagrams.

## SVG Node Selection UX (Floating Pill and Composer Sync)

Clicking any node or edge in `<InteractiveSvgViewport />` triggers a coordinated, low-friction flow:

- Inline Floating Pill (Over the Node): A compact popover appears directly above the selected SVG element: `🎯 "Auth Svc"  [Ask AI] [Edit Code] [×]`.
  - Clicking `[Ask AI]` opens the Bottom Composer (if collapsed) and focuses the input box with the Target Chip already attached.
  - Clicking `[Edit Code]` opens the Left Code Panel (if collapsed) and scrolls/highlights the exact line range.
- Passive Sync (When Panels Are Already Open): If the Left Code Panel is already open, it immediately jumps to and highlights the line; if the Bottom Composer is already open, the dismissible Target Chip (`🎯 "Auth Svc" (L13) ×`) appears automatically above the input.

## Cross-Format Conversion

Selecting Convert to [Format] on an existing diagram packages the current diagram source with the Target Format Skill, asks the LLM to translate the semantics into the target syntax, validates/renders it locally, and commits it as the next version tagged with its new format badge. Clicking older versions in the timeline still renders them using their original stored format.

## LLM Syntax Error and Auto-Heal Flow

- When the LLM finishes streaming, the local `DiagramAdapter` attempts to parse and render the new code.
- Non-Destructive Failure: If parsing fails, the viewport keeps the last valid SVG visible (dimmed slightly) and displays a clean error banner showing the exact parser error message.
- Recovery: The banner offers two actions: Edit Manually (jumps to the failing line in the Left Code Panel) or Fix with AI (sends a 1-step repair turn containing the broken code and the exact parser error string). Optionally, we can allow 1 automatic silent retry before surfacing the banner.

## Predictable History Scope and Snapshot Sending

To make context behavior completely predictable, the History control (`Current Only`, `Last N`, `All`) and the `Send Full` toggle follow strict rules:

| History Setting                          | Conversation Turns Sent          | Diagram Source Snapshot Sent?                                                                                                                                                        |
| :--------------------------------------- | :------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Current Only`                           | None (0 prior turns)             | Always sent (required so the LLM knows what diagram exists). `Send Full` toggle is implicitly locked ON.                                                                             |
| `Last N` (Recommended Default: `Last 3`) | Last N user/assistant turn pairs | Auto-sent if a manual edit occurred since the last AI turn, OR if the user checks `Send Full`. Otherwise omitted (the LLM already has the latest code in the recent assistant turn). |
| `All`                                    | Full session history             | Auto-sent if a manual edit occurred since the last AI turn, OR if `Send Full` is checked. Otherwise omitted.                                                                         |

Never sent: raw rendered SVG DOM, Excalidraw noise fields like `seed`/`versionNonce`/`updated`, or UI state like zoom/pan/collapsed panels.

## Message Framing: Same User Message (Structured Blocks)

I recommend sending the diagram snapshot, target selection, and user prompt inside the same `user` message using clean XML-style delimiters—not as separate consecutive user messages:

```xml
<current_diagram format="mermaid">
...current source (only included per table above)...
</current_diagram>
<target_selection id="Auth" line="13">
Auth[Auth Service]
</target_selection>
<user_request>
Split this into OAuth and JWT services and connect both to Redis.
</user_request>
```

Why: Strictly alternating `user`/`assistant` turns works reliably across every provider (Anthropic, OpenAI, Gemini, and local Ollama models), whereas consecutive `user` messages are rejected or merged unpredictably by several APIs.

## Output Strategy: Full Replacement via Fenced Markdown

- Full Diagram Output (Not Diffs): Always instruct the LLM to output the complete updated diagram source. Diagrams are compact (typically 20–150 lines / 200–1,000 tokens). Search-and-replace diffs are notoriously brittle on whitespace, indentation, and duplicate labels in Mermaid, D2, and Draw.io XML.
- Fenced Markdown Block and Short Summary (Not Tool Invocations): Instruct the LLM to return a single fenced code block (`mermaid...`) followed by a 1–2 sentence change summary (which populates the collapsed timeline note).
  - Why: Zero-MCP, works identically across reasoning models, cloud models, and local models (many of which have inconsistent tool-calling), and lets us stream and extract the code cleanly with a simple deterministic parser.

## Unified Offline Renderers (DiagramAdapter)

All 6 formats run 100% locally inside the Wails WebView behind one TypeScript interface:

```ts
export type DiagramFormat =
  | "mermaid"
  | "d2"
  | "plantuml"
  | "graphviz"
  | "excalidraw"
  | "drawio";

export interface SelectionContext {
  id: string;
  label: string;
  lineRange?: [number, number];
  snippet: string;
}

export interface DiagramAdapter {
  renderSvg(
    source: string,
    theme: "light" | "dark",
  ): Promise<{ svg?: string; error?: string }>;
  resolveClick(target: SVGElement, source: string): SelectionContext | null;
  sanitizeForLlm(source: string): string;
}
```

| Format     | Local JS/Wasm Engine                     | License          | Click-to-Select Hook                        |
| :--------- | :--------------------------------------- | :--------------- | :------------------------------------------ |
| Mermaid    | `mermaid`                                | MIT              | `<g class="node" id="...">`                 |
| D2         | `@d2lang/d2` (Wasm)                      | MPL-2.0          | Encoded shape class/key IDs                 |
| PlantUML   | `@plantuml/core` (TeaVM/Wasm)            | Apache-2.0 / MIT | `<g>` titles and text labels                |
| Graphviz   | `@viz-js/viz` (Wasm)                     | MIT              | `<g class="node"><title>`                   |
| Excalidraw | `@excalidraw/excalidraw` (`exportToSvg`) | MIT              | `data-id` matching JSON element `id`        |
| Draw.io    | `@maxgraph/core` (~400 KB headless)      | Apache-2.0       | `data-cell-id` matching `<mxCell id="...">` |

## Local AI Orchestration (Zero-MCP)

- Base System Instructions (Always-On): Enforces returning the full valid diagram in a single fenced code block plus a 1–2 sentence summary, and scoped edits when `<target_selection>` is present.
- Format Skills (Dynamically Injected): Lightweight local Markdown files (`skills/mermaid.md`, `skills/d2.md`, `skills/drawio.md`, etc.). Only the active (or target conversion) format's skill is injected.
- Local Deterministic Functions: `sanitize_source()`, `validate_and_render()`, `extract_node_context()`, and `commit_version_snapshot()`.
