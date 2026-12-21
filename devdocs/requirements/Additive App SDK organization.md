## Additive App SDK organization

### 1. Target folder structure

The current `appsdk` remains the application SDK. The change adds missing consumer-facing capabilities inside that SDK and separates the existing management interfaces into `managementsdk`.

The new functional domains are:

- `app`: SDK composition, binding identity, and local lifetime.
- `commands`: client-side command retention, delivery status, and same-command recovery.
- `host`: platform interactions and shell-owned interactive handoffs.

The existing domains gain these capabilities:

- `sessions`: consumer views, action dispatch, and source-preserving configuration editing.
- `contexts`: normalized content returned to consumers.
- `models`: explicit missing parameter-capability metadata.
- `workspaces`: scoped synchronization of already registered Workspace contents.

`utils` is a grouping folder only. It contains no implementation or interface files directly.

```text
frontend/app/
  appsdk/
    app/
      appapi.ts                              moved, existing compatibility composition
      app_runtime_interface.ts               new composition
      app_lifecycle_interface.ts             new local lifetime contract

    agents/
      agent.ts                               retained
      agent_app_interface.ts                 retained

    artifacts/
      artifact.ts                            retained v1 shared contracts
      plugin.ts                              retained v1 shared contracts

    commands/
      command.ts                             new delivery/recovery records
      command_recovery_app_interface.ts      new client recovery API

    contexts/
      attachment.ts                          retained
      text.ts                                retained
      context_app_interface.ts               retained
      app_content.ts                         new normalized consumer content

    host/
      host.ts                                new host request/result records
      host_app_interface.ts                  new host API

    jsonschema/
      json.ts                                retained JSON and JSON Schema value types

    logs/
      log_app_interface.ts                   retained

    mcps/
      mcp.ts                                 retained
      mcp_app_interface.ts                   retained
      ui_mcp.ts                              moved without changing its shape

    models/
      inference.ts                           retained
      inference_labels.ts                    retained
      model.ts                               retained, small additive capability field
      model_app_interface.ts                 retained
      model_catalog_error.ts                 retained
      provider_sdk.ts                        retained as v1 compatibility metadata
      ui_model.ts                            moved without changing its shape
      model_parameter_capability.ts          new capability metadata

    sessions/
      base.ts                                retained
      base_core.ts                           retained Session-owned primitives
      base_mcp.ts                            retained
      base_tool.ts                           retained
      store.ts                               retained
      workflow.ts                            retained
      workflow_base.ts                       retained

      session_app_interface.ts               retained
      workflow_app_interface.ts              retained
      session_mcp_app_interface.ts            retained
      direct_tool_app_interface.ts            retained

      ui_conversation.ts                     moved without changing its shape
      ui_workflow.ts                         moved without changing its shape

      session_view.ts                        new consumer read records
      session_view_app_interface.ts          new consumer read API
      session_action.ts                      new consumer action records
      session_action_app_interface.ts        new action dispatcher
      session_authoring.ts                   new explicit-edit records
      session_authoring_app_interface.ts     new source-preserving edit API
      session_services_interface.ts          new composition of Session facets

    skills/
      skill.ts                               retained
      skill_app_interface.ts                 retained

    tools/
      tool.ts                                retained
      tool_app_interface.ts                  retained
      ui_tool.ts                             moved without changing its shape

    workspaces/
      workspace.ts                           retained
      workspace_app_interface.ts             retained, optional refresh facet added
      workspace_refresh.ts                   new scoped-refresh records
      workspace_refresh_app_interface.ts     new scoped-refresh API

    utils/
      identity/
        identity_utils_interface.ts
      json/
        json_utils_interface.ts
      text/
        text_range.ts
      markdown/
        markdown_utils_interface.ts
      diff/
        diff_utils_interface.ts

    appapi.ts                                temporary forwarding entrypoint only

  managementsdk/
    app/
      managementapi.ts                       moved
      managementpageapi.ts                   moved

    agents/
      agent_management_interface.ts          moved
      agent_management_page_interface.ts     moved

    models/
      model_management_interface.ts          moved
      model_management_page_interface.ts     moved

    tools/
      tool_management_interface.ts           moved
      tool_management_page_interface.ts      moved

    skills/
      skill_management_interface.ts          moved
      skill_management_page_interface.ts     moved

    mcps/
      mcp_management_interface.ts            moved
      mcp_management_page_interface.ts        moved

    workspaces/
      workspace_management_interface.ts      moved
      workspace_management_page_interface.ts moved
```

Provider implementations remain outside both SDK folders. Existing React pages and shared components are not moved into the SDK merely because they consume it.

#### Dependency direction

- Consumer apps depend on `appsdk`.
- Management pages depend on `managementsdk`.
- `managementsdk` can reuse existing domain value types and app read interfaces from `appsdk`.
- `appsdk` must not import `managementsdk`.
- The application shell can depend on both and implement interactive setup handoffs.
- External providers implement and bind the relevant SDK interfaces.

#### Host placement

`host` belongs in `appsdk/host`, not in `managementsdk`.

Opening a link, handling a local presentation lifetime, or requesting shell UI is not a management-domain operation. Putting these interfaces in `managementsdk` would recreate the dependency that consumer apps must avoid.

The implementation of a setup handoff can use management services. That implementation belongs in the shell, outside the consumer app and outside `appsdk`.

### 2. What moves now, and what does not

#### Whole-file moves

The move plan includes:

- The application composition.
- Both management compositions.
- The twelve domain management and management-page interface files.
- The five existing UI contract files, placed under their owning domains.

These are path changes only. Their public shapes do not change.

#### Mixed domain files remain in place

The following files contain both app-relevant and management-relevant records. They must not be moved wholesale.

| File                      | Reason to retain it in this increment                                                                            |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `artifacts/artifact.ts`   | App identities and runtime selections depend on it. Existing app read models also expose some store projections. |
| `artifacts/plugin.ts`     | Existing `ResolvedToolView`, MCP declarations, and other v1 records still reference its types.                   |
| `agents/agent.ts`         | Agent app views and capability plans share the file with import/export records.                                  |
| `models/model.ts`         | App capabilities and request preferences share the file with provider configuration and mutation records.        |
| `skills/skill.ts`         | Runtime Skill metadata shares the file with registration and managed-package records.                            |
| `mcps/mcp.ts`             | Runtime content/discovery contracts share the file with installation and configuration records.                  |
| `workspaces/workspace.ts` | Runtime plans share the file with directory and policy projections.                                              |
| `models/provider_sdk.ts`  | Existing `UIModelOption` and capability helpers still depend on its enum and metadata.                           |

Moving these files into `managementsdk` now would make `appsdk` depend back on management types.

Administrative-only DTO extraction can follow later, one domain at a time. It is not required to remove management service dependencies from consumer apps.

## 3. Move commands

These commands describe the repository change. They have not been executed.

They move only files present in the supplied source, rewrite their exact alias imports in frontend source files, and retain one application compatibility entrypoint.

> file code that was copied for move removed.

No management forwarding modules are recreated under `appsdk`.

### Removal policy

No runtime source file requires unconditional `rm` in this increment.

After their callers have migrated and reference checks pass, these files can be removed:

```bash
## Conditional cleanup only, not part of the initial move script.

## Remove after retry callers use the command recovery service.
rm -- chats/workflowsession/command_dispatch.ts

## Remove after all consumers receive normalized values and no longer decode
## transport-owned opaque JSON.
rm -- chats/workflowsession/opaque_json.ts
```

`opaque_json.ts` must not simply be moved into generic JSON utilities. Its encoding guesses are provider-boundary behavior, not general JSON behavior.

---

## 4. Additive contracts

The existing app interfaces and command DTOs remain in use. The additions below do not introduce a replacement execution protocol.

All new domain states use enums. New interfaces use composition, not inheritance or mapped DTO types.

> contracts added to the code attached separatly as concrete files.

## 5. Consumer changes required to obtain the value

Interfaces and file moves alone are not the completed change.

### Required substitutions

| Current consumer behavior                                                               | Required replacement                  |
| --------------------------------------------------------------------------------------- | ------------------------------------- |
| Tool hydration through `toolManagementAPI`                                              | Existing `toolAppAPI` methods         |
| Agent capability reads through `agentManagementAPI`                                     | Existing `agentAppAPI` methods        |
| Skill catalog refresh through management-page API                                       | App Skill catalog refresh             |
| Tool catalog refresh through management-page API                                        | App Tool catalog refresh              |
| Workspace catalog loading through management-page API                                   | App Workspace catalog read            |
| Registered Workspace source synchronization through management API                      | `workspaces.contentRefresh.refresh()` |
| Skill creation/forking or Workspace registration inside consumer component dependencies | Shell-owned `host.requestSetup()`     |
| Direct `backendAPI.openURL()`                                                           | `host.openExternalURL()`              |
| Per-app provider-output decoding                                                        | Session consumer views                |
| Per-app owner/revision command routing                                                  | Session action dispatcher             |
| No-op retry helpers                                                                     | Command recovery service              |
| Flattening native destination preferences and serializing them back                     | Source-preserving authoring edits     |

The direct management-read cases are visible in:

- `chats/composer/editor/restore_session_context.ts`
- `chats/composer/tools/use_composer_tool_config.ts`
- `chats/composer/skills/use_agent_skill_context.ts`
- `chats/composer/skills/use_composer_skills.ts`
- `chats/composer/tools/use_tool.tsx`
- `chats/composer/workspaces/use_composer_workspace.ts`

The configuration UI dependencies are visible in `skills_bottom_bar_chip.tsx`, Workspace controls, and imported installation-setup components.

### Required correctness changes

#### Command handling

- Retain the final transmitted command before dispatch.
- Retain generated IDs in that request.
- Do not reconstruct a retry from current editor state.
- Do not generate a new command ID merely because the acknowledgement was lost.
- Do not clear a newer draft when an older command is acknowledged.
- Keep pending and uncertain admission states distinct from rejection.

#### Configuration editing

- Preserve untouched `clear` and `collectionPolicies` values.
- Preserve authored revision and digest guards.
- Do not diff effective model defaults to infer authored intent.
- Do not use a display projection as a serialization format.

The supplied `sessionConfigurationFromInvocationDefaults()` omits `clear` and `collectionPolicies`. That path must change, not merely move.

#### JSON handling

- Decode transport data according to the known field encoding.
- Preserve native strings as strings.
- Preserve numeric arrays as arrays.
- Preserve `null`, `false`, and `0`.
- Keep omission distinct from `null`.

#### Selection admission

The serializers in `base_submission_intent.ts` must not silently skip:

- A selected Tool with no representable durable target.
- A selected MCP server with no durable selection.

They must retain the draft and report a specific error or resolve the selection through a supported app operation.

---

## 6. Value delivered by this increment

These gains follow from implementing the behavior above, not from the directory moves alone.

| Value                                                   | Concrete result                                                                                                               |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| App-only initialization works                           | Tool restoration, Agent capability inspection, and catalog refresh do not require management initialization.                  |
| New apps need less runtime code                         | They read normalized messages, execution results, requests, and available actions instead of copying Chat’s projection logic. |
| Retry behavior becomes reliable within the SDK lifetime | Lost acknowledgements can be retried using the original command identity and request.                                         |
| Authored intent survives editing                        | Clear, remove, replace, and inherited settings are not lost through a display conversion.                                     |
| JSON values retain meaning                              | A JSON string, `null`, or numeric array is not changed by a consumer-side encoding guess.                                     |
| Provider changes have a smaller consumer impact         | Output adaptation and owner-specific command routing are concentrated in one binding/client layer.                            |
| Host dependencies are explicit                          | Link opening and setup handoff no longer pull direct transport or management services into consumers.                         |
| Lifetime ownership is explicit                          | Closing one app’s local runtime does not mean stopping backend work or another app’s observations.                            |
| Shared utilities remove repeated mechanics              | Identity comparison, guarded selection creation, JSON editing, and read-only Markdown/diff parsing can be reused.             |
| Existing investments remain usable                      | Current commands, selections, persistence, Workflow behavior, and advanced inspection APIs remain available.                  |

The required compatibility check is a small non-Chat application slice that:

- Receives only `AppRuntimeServices`.
- Submits structured input through the existing Workflow command API.
- Reads progress and results through `sessions.views`.
- Handles an offered action through `sessions.actions`.
- Contains no Chat runtime imports.
- Contains no provider-output decoder.
- Contains no management or direct transport imports.

That is the proof that the SDK additions are reducing app-development work.

---

## 7. Remaining value and how to obtain it

This increment deliberately does not claim complete backend independence for every retained v1 DTO.

| Remaining value                                   | Why it remains                                                               | Focused way to obtain it                                                                                              |
| ------------------------------------------------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Recovery after process restart                    | The command journal is memory-owned                                          | Add an authoritative command-receipt lookup and, if needed, a scoped durable client journal                           |
| Atomic approval and execution                     | The existing operations are separately admitted                              | Add one coordinated backend command using current IDs and receipts                                                    |
| Backend-enforced app isolation                    | A local `applicationID` is not authorization                                 | Bind application scope in backend admission and queries                                                               |
| Caller-owned connection leases                    | Current MCP methods expose server connection operations, not lease ownership | Add scoped acquire/release semantics when concurrent-app requirements demand them                                     |
| Fully portable invocation inputs                  | Existing Session and Workflow input contracts remain                         | Define a smaller portable invocation profile against a real second backend, then adapt the retained advanced contract |
| Cleaner catalog DTOs                              | Some app reads still expose v1 store/plugin/provider projections             | Replace those read models per domain when a consumer or second backend demonstrates the need                          |
| Standalone app document storage                   | No general business-document store is introduced                             | Add a dedicated `documents` domain when lessons or diagrams require shared durable storage                            |
| Large-media storage and transfer                  | Existing inline media delivery remains                                       | Add an `assets` domain based on actual size, retention, and transport requirements                                    |
| Stronger native file authorization                | Existing attachment/path behavior remains                                    | Add host grants and a reviewed file-change domain after inspecting the current implementation                         |
| Transport-independent diff application components | Their backend-connected implementations were not supplied                    | Inspect their current request/response contracts, inject that operation boundary, and keep parsing utilities pure     |
| Removal of all management-only DTOs from `appsdk` | Mixed v1 files remain shared                                                 | Extract administrative records only after their app-facing read dependencies have narrower replacements               |

None of these requires a wholesale SDK replacement.

For example, restart recovery requires a focused recovery capability. It does not require replacing `ArtifactRef`, all command DTOs, or the complete Session model.

---

## 8. Completion evidence and inspected coverage

The folder and move plan covers all supplied SDK composition files, management interfaces, management-page interfaces, and UI contract files.

Implementation sign-off should establish:

- No `managementsdk` imports from `appsdk`.
- No direct management-service imports from consumer apps.
- App-only initialization succeeds for consumer read and restore flows.
- Same-command replay is verified against the backend ledger behavior.
- Pending and uncertain outcomes do not produce accidental fresh submissions.
- Native configuration edits preserve untouched intent.
- JSON normalization is field-aware.
- Observations suppress stale updates and recover readable state.
- Runtime disposal does not cancel accepted backend work or another binding.
- The non-Chat feature slice uses only SDK interfaces.

The remaining implementation evidence is specific:

- Provider implementations for command admission and deduplication.
- Provider implementations for catalog freshness and Workspace synchronization.
- Transport definitions for opaque JSON fields.
- Shared Skill, Workspace, MCP, download, and backend-connected diff component implementations.

Those sources are needed to verify transitive dependency removal and runtime guarantees. No repository changes, compilation, or runtime tests were executed in this proposal.

The target is therefore a stronger current SDK, not a parallel replacement SDK: management operations move out, reusable application runtime behavior moves in, and the existing execution and persistence contracts remain intact.
