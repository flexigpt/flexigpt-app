# Project TODO

## Laundry list

- Testing
  - [ ] test enhanced mcp apps.
  - [ ] test web search etc and pending user args etc after bottom bar migration.
  - [ ] test with some skill that has scripts too
  - [ ] test workspace
  - [ ] test all management pages again properly

- [ ] diff issues
  - [ ] in review all modal: done things can be green, the blocked can be red and need info as yellow tints with pending things on top and done below.
  - [ ] in the batch modal of apply, similarly there can be tabs that have applied separatly insdie, need info separatly and bocked separatly and only tabs that actually have something can be there. there can be gree/etc tint per done card too. in hunks once applied, we may want to say applied jsut now or something.
  - [ ] the nav buttons need to be just above the edit etc buttons
  - [ ] a lot of diffs in the chat slows down the chat a lot especially when streaming later.
  - [ ] add file in diff always said need info even if a evidence in previous attached files says that there is a valid and inside the already attached paths exist. we should not exec on relative paths, but if a concrete absolute path which is inside any of the folders of previously attached files exist then we should say ok to that path.
  - [ ] previous hunks next hunks need some coloring
  - [ ] already applied hunk shoudl not block hunk application or file application
  - [ ] after applied we need to show x already applied out of n rather than 0 out of n again
  - [ ] if same path multi diffs are there see that they are serialized top down in application too, unrelated ones can go parallelly anycase.

- [ ] docs should go as a link into the settings gear. ideally we want docs to be on website I think now, rather than in app at some point. better ux and more frequent updates may be possible there.

bugs:

- [ ] need model name nad reasoning/temp somewhere when composer is hidden, better at message botton near streaming. after streaming it is ok to not show.
- [ ] as i type the workflow composer checks model requirements again and again.
- [ ] there is some use shared settings for default and multi row options and shared settings row that shows some execution limits and what not and bindings and something. most of these are never going to be overridden, we had a advanced param modal for workflow, we shoudl have some advanced control small button near selected workflow and then if someoen needs one can change all these settings etc in modal
- [ ] in the agent and workflow etc in the selections, non-app dropdown is used. its the OS select div, need to use actual app dropdown. also there is a soemthing like "default agent/workflow" "selected agent/workflow", some unavialaible things, etc to select from. we need proper names etc
- [ ] i think showing default as actually whate-ever is the actual default and nto somm arbitrary row of default, is missing. may need better ux there.
- [ ] In execution destinations, simiarlly there are agent rows which are all same i.e has name "Agent" and not actaully agent name.
- [ ] there is something like: "Editing named settings for PrimaryAgent. These controls affect this destination only." what?? how does user know any of this??
- [ ] "execution limits, seem to be more prominent than needed? seems like lot of internal things are bubbling to user.
- [ ] it says "workflow accepted, workflow preperation is continuing" ?? "Execution accepted. Preparing the authoritative workflow state…" ?? why show this? what do we achieve? and it is at top withotu any activity window? as soon as user sends a message, its activity bubble needs to occur? if a workflow is selectable means it was prepared and sent? what are we preparing again? why ui needs to do anything? it needs to send the workflow to backend for processing? Also, CPU is 100% here, seems some busy loop.
- [ ] "invalid workflow session event" logs are there one sampel error logs is below.

new:

- [ ] submit blocks when we send looks like i.e the composer doesnt close and activity window does not appear immediatly. UI should submit to backend immediatly and then backend can take as much time as needed for the request? may be UI is doing soem unncessary stuff or waiting on backend to return response or something?

## M-n

- [ ] agent to agent and workflow support backend + ui.
  - [x] mostly loop and team as a artifact doesn't really make sense as it is not saying anything concrete.
  - [x] see if plugin and workflow are exactly same as now. not domain same but behavior needed and flows etc.
  - [x] maybe agents and agent to agent communication and a stronger workflow schema that can express a team based workflow (where each agent is a team member anycase), and loop semantics inbuilt supported is better.
  - [ ] workflow backend
  - [ ] workflow based session backend
  - [ ] workflow chat integrated ui
  - [ ] workflow management ui -> deliberate on whether this needs to be artifact ui now.

- [ ] artifactory, llm artifacts and then agentruntime repo. much tighter api surface.
  - [ ] should have per repo docs + skills + workspace def
  - [ ] the declarations, hierarchy and operational thing should be mentioned in the repos and then in flexigpt repo docs too.

- [ ] FlexiGPT repos automation using workspaces
  - [ ] add wails considerations skill in flexigpt repo.
  - [ ] add workspaces of frontend wails bridge and backend work in flexigpt
  - [x] add skills in inference. and a workspace config too.

## M-n+1

- [ ] App SDK
  - [ ] An ai intro tutorial app builtin will be good.
  - [ ] An learn chess app will also be nice
  - [ ] Start with the noted apps support

## M-n+2

- [ ] Distribution
  - [ ] vscode extension?? May need to decide some policies like - no workspace selection (as current will be default) etc
    - [ ] may need some ui level size handling. should be straightforward enough though
  - [ ] mobile apps (because wails supports it now)?? Same ui clean as vscode
  - [x] cli - No. Not interested.

## M-n+m

- [ ] Docs clean: positioning wrt repeatable workflows and enhanced guidance
  - [x] setup steps for local or custom models
  - recommended models
  - context length notes
  - limitations
  - troubleshooting

- Reliability polish. Mostly done but review:
  - [ ] request cancellation
  - [ ] stream abort behavior
  - [x] attachment stale file behavior
  - [ ] failed tool call recovery
  - [ ] corrupted local data recovery
  - [ ] app startup if one catalog is malformed
  - [ ] safe migration of local files
  - [ ] large conversation performance

- Error and empty-state quality.
  - Mostly done but review.
  - Each empty state should answer: what happened, why it matters, what to do next.
  - Polish the boring parts. Add helpful empty states for:
    - [ ] no provider key
    - [ ] no model preset
    - [ ] no assistant selected
    - [ ] no conversations
    - [ ] no search result
    - [ ] broken imported pack
    - [ ] stale attachment
    - [ ] missing tool arg
    - [ ] disabled provider
    - [ ] incompatible web search
    - [ ] missing skill

- [ ] artifacts store enabled disabled in artifact directly and not overlay. at some point this should change so that builtin artifacts have everything from builtin and user preferences are in overay for builtin.
- [ ] be careful when adding something to disabled internally for models etc. main issue stems from the enabled universal state. doing a disable to enable of a mdoel doesnt really have any effect as of now if it was previously disabled at hydration time.
- [ ] even if all files are attached; larger models tend to just call tools if they are present for arbitrary things without actually seeing if analysis is to be done with current already present context or not. This is even with that skill we have related to use context. see if the skill needs more better wording.
