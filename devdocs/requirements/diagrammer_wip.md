# Diagrammer: implementation proposal and patches

I would implement Diagrammer as a separate application page parallel to Chats, not as another Chat mode.

The existing SDK already provides most of the infrastructure needed. The important separation is that **Chat presents a conversation, while Diagrammer presents a working document derived from a Session**. Both applications can use the same Session runtime, model preferences, attachment infrastructure, workspace tabs, and desktop integration without sharing their application state.

I propose the following implementation:

- A new `frontend/app/diagrams/` application.
- Common SVG presentation components in `appsdk/app/components/svg/`.
- A common CodeMirror-based source editor in `appsdk/app/components/codeeditor/`.
- Common model controls extracted from Chat into `appsdk/sessions/components/modelcomposer/`.
- Common submission configuration helpers in `appsdk/sessions/lib/`.
- Reuse of the existing attachment draft runtime and picker components.
- Reuse of the existing Session runtime without introducing another Session store.
- Local rendering adapters, LLM protocol, version projection, source management, and selection behavior owned by Diagrammer.

There is one important renderer limitation. I can implement the core application, Mermaid, Graphviz, and the remaining renderer integration architecture from the supplied contracts. The exact browser distribution contracts for PlantUML and D2 are not included. I will not invent package APIs or claim six-engine compatibility without those contracts. The implementation below includes local D2 integration against its expected JS API, native Excalidraw SVG export, an offline Draw.io geometry renderer, and a restricted PlantUML sequence renderer. I distinguish these from full compatibility in the closing status.

The router, application navigation registry, package manifest, Wails bindings, and backend implementation are also not included. I give their integration contracts separately.

# 3. Implementation decisions

## 3.1 Session ownership and creation

The supplied SDK already includes:

- `WorkflowSessionCreateCommand.owner`
- `UnifiedSessionSnapshot.owner`
- `SessionRuntimeView.owner`
- Owner-scoped Session list and search requests
- `saveNextTurnInput`
- `WorkflowSubmissionInput.usePendingInput`
- `getSessionCommandOutcome`

I would use one explicit owner:

```ts
export const DIAGRAM_SESSION_OWNER = "diagrammer";
```

I would not use `DEFAULT_SESSION_OWNER`.

There is a significant distinction between Chat and Diagrammer creation:

`WorkflowApplySessionPreferencesAndSubmitCommand` does not expose an owner field in the supplied `appsdk/sessions/spec/workflow.ts`.

Consequently, Diagrammer cannot safely use Chat's implicit Session creation path for its first AI request. It must explicitly create an owner-scoped Session before submitting work.

The lifecycle is:

```text
New tab
    |
Local editor and composer
    |
First Save or Send
    |
Attach SessionRuntimeConnection
    |
createSession(owner: diagrammer)
    |
Initial hydration
    |
Validate authoritative owner
    |
Save pending input or submit
```

Opening an existing Session follows the same ownership check after hydration.

## 3.2 Version history

I would not introduce a separate diagram-history database or store a growing version array in Session metadata.

Instead:

- Each durable completed assistant message with a valid diagram fence is a version candidate.
- The assistant message ID is the stable version ID.
- The fence language determines the stored format.
- The fence body determines the source.
- The following text determines the summary.
- A candidate must pass local rendering before being displayed as a valid version.

This gives Diagrammer a recoverable version history directly from the Session.

An incomplete stream, cancelled operation, failed operation, or transient runtime row does not create a version.

## 3.3 Working source versus AI source

There are three separate concepts:

| Value                | Meaning                                                  |
| -------------------- | -------------------------------------------------------- |
| Latest AI version    | Last successfully rendered durable assistant diagram     |
| Saved working source | Source in the Session's pending next-turn input          |
| Local working source | Current editable source, including unsaved modifications |

The dirty state is a comparison between the local working source and the last saved baseline.

The `Send Full` decision is a comparison between the working source and the latest AI version. It is **not** derived from the dirty flag.

For example:

```text
AI produces v3
    |
User modifies source
    |
User clicks Save
    |
dirty = false
manualChangesSinceAI = true
```

The next request must still include the full source.

## 3.4 Historical version behavior

Selecting an older version will open a read-only historical preview.

The historical version does not overwrite the working source.

The user can explicitly select `Use as working copy` to restore that version into the editable source. This does not remove newer versions or rewrite Session history.

This avoids accidental destructive branching.

## 3.5 Pending input behavior

The supplied SDK explicitly states that `PendingUserInput` is a future user input, not a generic application document.

Therefore:

- Code Panel Save stores a real framed diagram snapshot as `UserInput.text`.
- It does not store zoom, layout, selection coordinates, or timeline arrays.
- Repeated saves replace that pending input.
- If a pending input exists when sending, Diagrammer stages the complete framed request and consumes it with `usePendingInput: true`.
- Otherwise, Diagrammer submits one explicit shared user message.

The final behavior of pending-input attachment capture and consumption must be checked against the backend implementation, which is not supplied.

## 3.6 Rendering and SVG security

Model-generated SVG-related content is untrusted input.

The implementation uses:

- Strict Mermaid rendering for Diagrammer.
- SVG sanitization before interactive display or SVG export.
- An isolated, script-disabled iframe for interactive SVG content.
- No direct installation of renderer markup into the application's main DOM.
- No automatic execution of renderer-provided link callbacks.
- Bounded PNG dimensions.
- Local rendering and source validation.
- Request-generation guards to prevent stale previews.

The original Chat card retains its image-based presentation. Its enlarged view uses the common interactive viewport with selection disabled.

## 3.7 Reuse boundaries

| Capability                      | Implementation                                |
| ------------------------------- | --------------------------------------------- |
| Page frame                      | Existing `PageFrame`                          |
| Tab layout                      | Existing `TabsWorkspace`                      |
| Tab runtime                     | Existing `useWorkspaceTabs`                   |
| Safe tab persistence            | Existing `TabsPersistence`                    |
| Search                          | Existing `SessionSearch`                      |
| Deletion lifecycle              | Existing `useSessionDeletion`                 |
| Panel geometry                  | Existing `EdgePanel`                          |
| Models                          | Existing `useSessionModelPreferencesState`    |
| Reasoning controls              | Existing SDK dropdowns                        |
| Model/Reasoning group           | Extracted shared component                    |
| History                         | Existing `PreviousMessagesDropdown`           |
| Attachments                     | Existing `useComposerAttachments` and chips   |
| Session event reduction         | Existing `SessionRuntimeConnection`           |
| Session streaming               | Existing stream source and hook               |
| Command delivery                | Existing receipts plus shared recovery helper |
| Source editor                   | New reusable SDK component                    |
| SVG viewport                    | New reusable SDK component                    |
| Diagram formats and AI protocol | Diagrammer only                               |
| Version history                 | Diagrammer only                               |
| Working-source state            | Diagrammer only                               |

Code import uses a browser file input because the supplied `IHostAppAPI.pickFilePaths` returns paths, not source content. `IAttachmentAppAPI` also does not expose an unrestricted path-to-text read API.

A file input avoids adding a privileged filesystem API solely for Diagrammer.

The D2 package's worker and WASM asset handling needs a production build check. In particular, an engine that resolves its worker or WASM from a CDN would not satisfy the offline requirement.

This adapter implements a strict local sequence-diagram subset. It deliberately rejects unsupported syntax instead of silently rendering a different diagram.

A complete TeaVM-based engine can replace `renderSvg` later without changing the workspace, Session protocol, or selection contract.

The Excalidraw source sent to the model is a semantic projection, not the complete persisted editor state.

Excalidraw's exact exported SVG shape identity is version-dependent. This implementation uses preserved IDs when available and unique text matching otherwise. It does not invent an element ID from a non-unique label.

The immediate local implementation supports:

- Uncompressed `mxGraphModel`.
- Uncompressed `mxfile` containing a diagram.
- Compressed Draw.io diagram payloads.
- Rectangles, rounded rectangles, ellipses, diamonds, and text.
- Basic connected edges.
- Cell identification.
- Theme-aware fallback colors.

It does not claim compatibility with every Draw.io stencil, routing algorithm, or custom shape.

## Local format skills

These are bundled application instructions, not installed Skill Artifacts.

They do not require the Skill catalog, MCP servers, tools, or Workspace integration.

The code uses CDATA inside the XML-style blocks. This is important because all six supported source formats can contain characters that would otherwise interfere with the message framing.

It also avoids accidental interpretation of Draw.io XML as the outer request structure.

This is the layer that distinguishes actual durable assistant messages from stream presentation rows.

The supplied `SessionRuntimeStore` is particularly useful here because it exposes `getRawConversationMessage`. A transient response row can appear in `view.conversation.messages` before a durable message has been published.

The model and history settings come from the existing SDK controller.

The application adds only:

- System instructions.
- Selected format skill.
- Diagram source.
- Selected target.
- User prompt.
- Attachments.
- One model-operation limit.

An important detail here is that `model.requestPatch` remains the source of authored settings. The implementation does not convert the effective `ModelParam` into an implicit collection of user settings.

I would keep this controller outside React.

The controller owns:

- Session creation and hydration.
- Session ownership validation.
- Version reconciliation.
- Working source and saved baseline.
- Historical preview identity.
- Manual save commands.
- AI submission.
- Delivery recovery.
- Session lifecycle.
- Dirty-state protection.

React owns:

- Visibility of the three panels.
- Modal visibility.
- Focus and editor handles.
- Attachment drafts.
- Model preference controllers.
- Canvas interaction.

I have intentionally labeled the result metadata as turns, not versions. Failed generations and repair requests mean the number of turns is not necessarily the number of valid versions.

# 15. Workspace layout and runtime integration

This is where the existing `EdgePanel` abstraction provides most of the layout work.

The structure is:

```text
Workspace flex row
    Left EdgePanel
    Center grid
        Canvas
        Bottom EdgePanel
    Right EdgePanel
```

Desktop side panels use `docked`.

On narrow screens, both side panels and the composer use `overlay`. The editor stays mounted when its panel closes.

# 16. Diagrammer application page

This is the equivalent of the existing `chats/page.tsx`, with application-specific tab policy and Session lifecycle.

It follows the existing Chat arrangement:

- Search in the host title bar.
- Shared workspace tab strip.
- Retained workspaces.
- Independent editor and composer state.
- No redundant diagram title inside the canvas.
- Dirty-close confirmation.
- Keyboard shortcuts matching Chat.

# 20. Important integration observations

## 20.3 Backend contract that needs confirmation

I would specifically check these three situations before considering Session persistence complete.

### Explicit Session creation without a model

Saving a manually authored diagram should work without a runnable AI provider.

The intended creation payload is:

```ts
{
	meta: { id: commandID },
	sessionID,
	owner: 'diagrammer',
	title: 'Checkout flow',
	defaults: {
		history: {
			includePreviousUserTurns: 3,
		},
	},
}
```

A Session containing only pending input should be a valid, searchable Diagrammer Session.

### Pending input replacement and consumption

The expected sequence is:

```text
Save source A
    pending input = A

Save source B
    pending input = B

Send request
    pending input = framed B + request + attachment references

Submit with usePendingInput = true
    pending input consumed
    exactly one durable user message admitted
```

The supplied public TypeScript contracts support expressing this flow. They do not prove its complete backend behavior.

### Pending-input change events

The supplied runtime reducer retains the pending-input body only if the incoming command ID and timestamp match the retained body.

For a newly saved pending input, normal runtime events contain:

```ts
{
	hasPendingInput: true,
	pendingInputCommandID: string,
	pendingInputUpdatedAt: string,
}
```

They do not contain the new pending-input body.

This is why the Diagrammer controller retains its locally saved source and uses the command ID as delivery evidence. It does not repeatedly hydrate the entire Session after saving.

A future narrow `getPendingInput` endpoint would improve multi-window synchronization and conflict resolution.

# 21. Recommended follow-up adjustments

## 21.1 Full PlantUML compatibility

This is the largest renderer-specific gap.

A complete implementation needs an actual browser-local PlantUML distribution with:

- A documented JavaScript entry point.
- Local TeaVM/WASM assets.
- No remote include resolution.
- No filesystem access.
- A deterministic SVG result.
- A documented licensing and redistribution model.

The restricted renderer delivered above provides usable sequence diagrams without pretending to implement all of PlantUML.

## 21.2 Complete Draw.io compatibility

The supplied requirements propose `@maxgraph/core`. That is a reasonable direction, but a graph model library alone does not reproduce the complete Draw.io application.

The next renderer increment should cover:

- Nested cells and container transforms.
- Relative coordinates.
- Custom stencils.
- Orthogonal routing.
- Multiple diagram pages.
- Draw.io style inheritance.
- Font and HTML-label compatibility.
- Compressed-source selection mapping.

The existing adapter boundary accommodates this without changing Session handling.

## 21.3 Richer source mapping

Current selection resolution is conservative. If the source contains duplicate labels, it does not fabricate an exact line range.

The stronger implementation should use parser-produced mappings:

```ts
interface DiagramSourceMapEntry {
  elementID: string;
  kind: "node" | "edge" | "group";
  label: string;
  fromLine: number;
  toLine: number;
  fromColumn?: number;
  toColumn?: number;
}
```

That is preferable to continually extending regular expressions, particularly for nested D2 structures, Mermaid sequence diagrams, compressed Draw.io source, and Excalidraw groups.

## 21.4 Session history performance

The current implementation validates historical version candidates locally, using a per-tab validation cache and bounded SVG cache.

For very large Sessions, I would move historical validation into a progressive queue:

- Validate the latest candidate first.
- Open the workspace when the working diagram is ready.
- Validate older versions in idle periods.
- Never block typing on historical rendering.
- Retain stable version numbering during validation.

A durable backend validation projection would be useful only if the application later needs server-side diagram search or cross-device synchronization.

## 21.5 Source-preserving failure recovery

There are a few edge cases to harden after confirming the backend protocol:

- Saving a draft and then staging a request that omits its source.
- Preserving the previous manual baseline when a generated result fails validation.
- Restoring an interrupted staged request with attachment handles.
- Clearing resolved syntax-error banners after a manual repair.
- Recovering an ambiguous Session creation across application restart.
- Preventing an application navigation or native window close from silently discarding local edits.

The current implementation includes source dirty protection, tab-close confirmation, command identity retention, and explicit same-command retry. Native Wails close interception and SPA navigation blocking require the host lifecycle and router contracts.

## 21.6 Further Chat extraction

I would leave the following Chat components where they are for now:

- Plate document operations.
- Chat message bubbles.
- Chat-specific manual Tool action plans.
- MCP App rendering.
- Chat message edit-and-resend behavior.
- Chat workflow review.
- Conversation scroll restoration.

They do not provide enough direct Diagrammer reuse to justify moving them into the SDK in this change.

The most useful next common extractions would be the keyboard shortcut registration mechanism, the activity status pill, and the complete attachment-handle draft controller.

## Implementation status

- [x] Reviewed the supplied requirements, Chat source, App SDK Session contracts, runtime store, tabs, search, attachments, model preferences, and Mermaid presentation.
- [x] Authored the parallel `diagrams/` application page and application-specific domain structure.
- [x] Authored shared CodeMirror and Monokai editor components.
- [x] Authored a shared interactive SVG viewport with zoom, pan, fit, expansion, theme support, PNG/SVG export, and optional selection.
- [x] Authored Chat Mermaid enlargement integration using the shared viewport.
- [x] Authored shared model controls, model configuration projection, attachment composition, Enter submission, and command-delivery helpers.
- [x] Authored owner-scoped search, independent diagram tabs, safe browser-storage projection, editor retention, and dirty-close confirmation.
- [x] Authored the three-panel desktop and narrow-screen workspace.
- [x] Authored Session-backed working-source saves, AI submission, history scope, source framing, conversion, local validation, version timeline, and explicit repair flow.
- [x] Authored local format instruction files and all six adapter entry points.
- [x] Authored Mermaid and Graphviz rendering, D2 integration, Excalidraw export, restricted PlantUML sequence rendering, and basic Draw.io XML rendering.
- [x] Authored protocol, command-delivery, and tab persistence tests.
- [x] Authored a unified diff for the supplied requirements document.
- [ ] Full PlantUML and Draw.io compatibility remains incomplete.
- [ ] Complete node and edge source mapping across all six formats remains incomplete.
- [ ] Host route and navigation registration remain unintegrated because the corresponding source files were not supplied.
- [ ] Native close protection and SPA navigation guards remain unintegrated because the host lifecycle contracts were not supplied.
- [ ] Pending-input consumption, interrupted submission recovery, and external-edit reconciliation require backend contract verification and additional hardening.
- [ ] Dependency versions, package declarations, WASM workers, offline assets, and WebView compatibility remain unverified.
- [ ] No files have been applied or commands executed. This is an authored source delivery through Markdown, as requested. Type checking, lint, tests, and desktop execution have not been run.

## Next steps

### Expected user actions

- [ ] Review the proposed separation between SDK primitives and the Diagrammer application.
- [ ] Apply the dependency additions, directory creation, file moves, complete replacement files, new files, and unified diffs from this response.
- [ ] Confirm patch application with `git diff --check`. The pass criterion is no whitespace or malformed-patch errors.
- [ ] Run the frontend project's existing type-check and lint commands. If the project uses standard TypeScript and Vitest commands, the initial checks are:

```bash
cd frontend

npx tsc --noEmit

npx vitest run app/diagrams/__tests__
```

- [ ] Run the existing frontend production build. The pass criterion is successful bundling without unresolved CodeMirror, SVG, D2, Excalidraw, Markdown resource, or WASM dependencies.
- [ ] Provide the existing frontend package manifest, router registration, application navigation registry, Vite configuration, and relevant Wails Session bridge implementation. These are the smallest missing inputs for exact integration patches.
- [ ] Provide any compiler, lint, build, or runtime errors from the applied source. The third-party renderer signatures are particularly important because their installed versions were not available for inspection.

### Remaining implementation work

- [ ] Integrate the exact host route, sidebar entry, and native window-close lifecycle against the application shell.
- [ ] Resolve package-specific D2 and Excalidraw integration differences and verify locally bundled assets.
- [ ] Integrate the complete offline PlantUML engine and full Draw.io rendering engine.
- [ ] Add authoritative source maps for structured formats and additional diagram families.
- [ ] Verify manual save, repeated save, submission consumption, failed generation, interrupted submission, and Session reopening against the actual backend.
- [ ] Add end-to-end tests for cross-owner rejection, stale rendering, tab switching, dirty navigation, generated diagram repair, and independent Session command recovery.
- [ ] Verify the packaged Wails application with network access disabled, including SVG/PNG downloads, local imports, renderer workers, and complete Session history restoration.
