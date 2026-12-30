# Project TODO

## Laundry list

- Testing
  - [ ] test enhanced mcp apps.
  - [ ] test web search etc and pending user args etc after bottom bar migration.
  - [ ] test with some skill that has scripts too
  - [ ] test workspace
  - [ ] test all management pages again properly

- [ ] commonization
  - [x] integrate session owner thing in chats
  - [x] remove sidebar and do a nav
  - [x] session search with owner type etc shoudl be common
  - [x] the composer and other open close sliders should have a common frame. where we say that it is left or right or bottom and then the opener i.e fast forward chevron type cna be in center for bottomm and top for side ones. and then these can have actions on left, right top bottom etc this wil lbe used in diagrammer too.
  - [x] how to get details component for apps is a question mark still.

  - [ ] move remaining components in mcp workspaces workflows agents and tools to common

  - [ ] the model name and level thing shoudl be as a hovertip near composer sleeve tab. for bottom it can be on top and for side it can be sit below it (soem other tip i think that consumer wil provide as needed).

- [ ] backend
  - [ ] when my workspace was unavailable due to fs full issue (and the repo moved elsewhere), a simple skills refresh and hydration errored saying fs was unavialble and then keep erroring. i had to manually create the said dir and then the refresh worked. and still the dir was popualted again. see how to make it more robust.

## M-n

- [ ] agent to agent and workflow support backend + ui.
  - [x] mostly loop and team as a artifact doesn't really make sense as it is not saying anything concrete.
  - [x] see if plugin and workflow are exactly same as now. not domain same but behavior needed and flows etc.
  - [x] maybe agents and agent to agent communication and a stronger workflow schema that can express a team based workflow (where each agent is a team member anycase), and loop semantics inbuilt supported is better.
  - [x] workflow backend
  - [x] workflow based session backend
  - [x] workflow chat integrated ui
  - [ ] testing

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
- [ ] ideally we want docs to be on website I think now, rather than in app at some point. better ux and more frequent updates may be possible there.
