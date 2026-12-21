# Project TODO

## Laundry list

- Testing
  - [ ] test enhanced mcp apps.
  - [ ] test web search etc and pending user args etc after bottom bar migration.
  - [ ] test with some skill that has scripts too
  - [ ] test workspace
  - [ ] test all management pages again properly

- [ ] the compose button populates old message?? why?? edit shoudl popualte the edited message but compose shoudl start liek a new request in the convo?
- [ ] the tooltip says captured attachment and not attachment name i.e path.
- [ ] search doesnt work on path and partial thing i.e it is not ranked like before. as of now it is jsut on some name only i think.
- [ ] search seems to have a refresh even if a new conversation has not been added and it is jsut saved from previous.
- [ ] after diff fixes looks like target paths are not being popualted form hte convo now. for attachments etc and in diff there will be relative paths only we need to match those paths properly in attachments and give while making sure add paths are taken care of. currently some regex also comes there.

- [ ] deepseek has only high and xhigh in openrouter, recheck.
- [ ] deepseek outputs a lot of thinking tokes, mostly the summary is detailed as of now. better convert it to concise or something.

- [x] limit should be 32mb or more i think? extrapolate from million tokens now.
- [x] diff issues
  - [x] in review all modal: done things can be green, the blocked can be red and need info as yellow tints with pending things on top and done below.
  - [x] in the batch modal of apply, similarly there can be tabs that have applied separately inside, need info separately and blocked separately and only tabs that actually have something can be there. there can be gree/etc tint per done card too. in hunks once applied, we may want to say applied just now or something.
  - [x] the nav buttons need to be just above the edit etc buttons
  - [x] a lot of diffs in the chat slows down the chat a lot especially when streaming later.
  - [x] add file in diff always said need info even if a evidence in previous attached files says that there is a valid and inside the already attached paths exist. we should not exec on relative paths, but if a concrete absolute path which is inside any of the folders of previously attached files exist then we should say ok to that path.
  - [x] previous hunks next hunks need some coloring
  - [x] already applied hunk should not block hunk application or file application
  - [x] after applied we need to show x already applied out of n rather than 0 out of n again
  - [x] if same path multi diffs are there see that they are serialized top down in application too, unrelated ones can go parallelly anycase.

- [x] docs should go as a link into the settings gear.

- [x] in editor area, when editing, what we see is that later results are put in composer for some reason. they should not be put there. only results in this turn are to be added. this is edit workflow i.e when editing a previous messages, later results are there i.e not really that were in this turn but some later exec too. also, the selected mcp that was there in previous message are not there. also may be other things are not there??
- [x] when i do edit, i see that older messages are visible in the scroll for a second and then get replaced. it should not happen. edit submit shoudl have clear scroll on submit.
- [x]
- [x] redundant pause, there is workflow scheduling pause and some other pause. there shoudl be only one pause i think which is pause autosubmit? may be if one implies other then we shoudl remove the other. there is zap and pause and non zap etc. should see their roles and then decide.
- [x] approve and run is there, but fast forward doesnt seem to approve once and exec and submit all at once still. i saw some approve nad once in chip and then manually had to approve the modal again. also there is a jerky delay between modal opening etc.
- [x] there seems to be some chat icon somewhere someplace. why??
- [x] chips are not stable. liek when i click run in web search chip, then the chip goes away first then the mdoal opens, then when approved that chip is gone, then the result appears. seems liek slowish and more importantly lossy process.
- [x] scroll eats a lot of processor and gpu still.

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
