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

new:

- [ ] no modal within modal. have fat workflow settings and flat model settings. no modal should launch other modal anywehre. ensure that.
- [ ] reasoning needs to be in the dropdowns only below i.e reasoning or temperature. hybrid and normal reasoning cna be single dropdown only as needed. tep generally is not there is reasoning is there, if reasoning is there and temp is also there in some model then we can put temp in the modal and then haverasoning down. if reasoning none is htere then temp can be there.
- [ ] history was kept as dropdown in modal. it cna be but it shoudl be using by app specific dropdown there and not the aria dropdown as with modal it wont work. also it shoudl be simiarl to other options i.e label insdie grid and then options not liek now where there is some arbitrary section at top.
- make sure spacing etc is new dropdowns of agent and workflow is consistent with oithers nad behaviour is same i.e you are not overriding any in management header things taht others have not overridden
- advanced thing needs to be a small button within the visual dropdown of each thing and just a icon with a hovertip of "advanced" settings. no names etc to occupy unnecessary space.
- agents show model/skills/tools list for some reason?? they shoudl be agent only. also no other decorations. see how skills dropdown or mcp dropdown works with mangement dropdowns, visually all these new dropdowns need to be similar. make it that way only. show only agents. why is there a rounded box in agents?? there are some "unavaialble" things there for some reason??
- if no workflow triggers exist in workflow, things associated with it shoudl nto be shown liek the side bar workflow triggers button or things inside the mdoal etc.
- lets say i send hi to a chat workflow without changing anythinhg, i see a hi bubble first with preparing response. it never quits. then in a second or so i see second hi bubble of user. then nothing happens. so i guess request is lost? note hat we shoudl imemdiatly show the user bubble directly and pending response in footer, but no second bubble should come?? no logs in backend or frontend and preparing resposne laoder is on always. ensure that UI does UI things only and backend is the exec authority. UI shoudl be responsibile for presentation and aggregation of request and send and get response and display only.no business logic ownership.
- also after the above, if i click compose buttom, then hi again is there in the text box?? if it is new text why should old text be there? nothing is happening is a bigger concern (most probably request lost), but this is also problematic?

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
