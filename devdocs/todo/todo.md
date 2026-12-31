# Project TODO

## Laundry list

- Testing
  - [ ] test enhanced mcp apps.
  - [ ] test web search etc and pending user args etc after bottom bar migration.
  - [ ] test with some skill that has scripts too
  - [ ] test workspace
  - [ ] test all management pages again properly

- [x] when my workspace was unavailable due to fs full issue (and the repo moved elsewhere), a simple skills refresh and hydration errored saying fs was unavialble and then keep erroring. i had to manually create the said dir and then the refresh worked. and still the dir was popualted again. see how to make it more robust.
- [x] project source id and health and adapt to artifacts.
- [x] the tool tip is there for a while and then goes away near sleeve. also lots of status seem not to be projected properly liek waiting etc based on events. it seems to be based on messages ratehr than
- [x] there is a buffer full " operation="runtime event subscriber" message="runtime event subscriber buffer is full; subscriber was disconnected" " thing that comes in backend as of now. see how and why.

- [ ] there is a delete provider add provider that keeps happening again and again, see why.
  - [ ] time=2026-12-31T08:51:37.527+05:30 level=INFO msg="openai responses api LLM: provider de initialized" name=runtime-1d38d443c46a18e36eea525d
        time=2026-12-31T08:51:37.527+05:30 level=INFO msg=deleteProvider name=runtime-1d38d443c46a18e36eea525d
        time=2026-12-31T08:52:33.178+05:30 level=INFO msg="add provider" name=runtime-8e66d7693d970fe82c3a6fec
        time=2026-12-31T08:52:33.178+05:30 level=INFO msg="openai responses api LLM provider initialized" name=runtime-8e66d7693d970fe82c3a6fec

- [x] the sleeve tabs pullers of all panels should overlap with content of other things (optionally as per user req) same with side actions.

- [ ] diagrammer added some deps and additional katex mostly. see vite build optimizations etc.
  - [ ] look at backend integration, default workflow selection etc.

- [x] digrammer ui
  - [x] the actions should be below that sleeve tab and not in panel
  - [x] the code mermaid badge etc as header is not good. it cna be some small neutral/faint thing inside the editor as a in editor header of sort, or not be there at all
  - [x] both panels should be same size.
  - [x] send full is somehow inside editor. it should be inside the history option or in that line.
  - [x] model and reasoning etc should be right most after mermaid.
  - [ ] there is a slight line now between tab pullers etc and the sleeve.
  - [ ] the pulers width/height needs to reduce a bit
  - [ ] empty code mirror or versions should result in them being closed. a new entry should open version and code.
  - [ ] the version selection in version copy should be a checkbox visible so user knows where to click. as of now it is the blue dot there but how to guess the click area is unknown.
  - [ ] when i do mermaid diagrams i see hta some nodes are not clickable liek in pie chart i dont see anythng clickable. also seems like clicking ocne and then trying to click same thing again doesnt work out i.e it doesnt click. also when clicking a node it doesnt really jump on line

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
