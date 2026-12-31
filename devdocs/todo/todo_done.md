# Project Done Items

## M1

- Design and implement AppLayout
  - [x] Manages overall layout structure

  - [x] Sidebar on the left
    - [x] Handles click events
    - [x] Settings icons at the bottom
    - [x] Should be hidden behind a hamburger on small screen. Always visible on large.
    - [x] Clicking icons should redirect to corresponding pages

- Theming
  - [x] Define and apply dark and light themes
  - [x] Applies consistent theming across all components

- Chat page
  - [x] a navbar with new chat button on left, export button on right, search in center
    - [x] Search should list conversations that match the search input. Also should behave like a autocomplete

  - [x] send message input field with a "send" button
    - [x] It should have "type message..." as hint
    - [x] send button should be enabled only when something is typed
    - [x] styled as a box with top as circular
    - [x] fixed at bottom of the parent container
    - [ ] Input box styling issues. should be centered on medium screens and small screens too.

  - [x] chat message list
    - [x] These are in the body, below navbar and above input
    - [x] is a card layout scrollable vertically and can have user and then assistant

  - [x] Each chat bubble should be a card
    - [x] It should have avatar/icon on left/right depending on the user
    - [x] Card body should support code with highlighting.
      - [x] Code block should have a header that has language on right, copy button on left.
      - [x] It should have scroll horizontal support.
    - [x] Footer:
      - [x] It should support copy, edit, button (depends on type of user) on left side.
      - [x] after it, there should be a "feedback" button. that should open a input text field with a send button.
        - [x] It should have a like dislike button on left side
        - [x] people can add free text feedback in input field
      - [x] Footer also should have a dropdown on right, which opens a code block on click, that is json sent of the request/response.

  - [ ] Advanced:
    - [ ] ~~Support add file, add image~~
    - [ ] ~~Support streaming response~~

- Electron support
  - [x] Support electron based bundling for desktop
  - [x] Test with prod build and run appimage.
  - [ ] ~~Add icon in title bar and ass appIcon for tray~~
  - [x] Add a desktop entry so that appimage can be registered with the system

- Settings screen
  - [x] A settings page is a multi card page.
  - [x] The settings page has a multiple cards and a "export settings" functionality
  - [x] Support all settings from vscode extension
  - [ ] ~~"import settings" functionality too~~
  - Card widget:
    - [x] Each card widget has a header i.e the settings name
    - [x] The body is a table of key value pairs
    - [x] The first row is a fixed frozen row with colum names i.e column1: key, column 2: value
    - [ ] ~~There are then rows of "predefined keys", these rows are not deleteable. Also the keys are not editable, only the values are.~~
    - [ ] ~~There should be capability to add and remove other rows.~~
    - [x] There is should be a capability to display a value as "hidden" i.e "\*\*\*", based on some input type (e.g: password or secret or apikeys)
    - [ ] ~~There should be a explicit "save settings" button too. That can have a dummy implementation for now. Ideally this should be in card footer.~~

- Settings State DB
  - [x] Create a state db that can store and retrieve settings
  - [x] Connect all above widgets to a background settings state lib (ideally json file based)
  - [ ] ~~The lib should provide CRUD functionality with some keys being immutable (for above "predefined keys")~~
  - [ ] ~~It should also provide and import export functionality. The export should be as a json file, same with import.~~

- LLM Provider
  - [x] Implement llm providers
  - [x] connect this with chat page

- Conversation State DB:
  - [x] Add a "conversations state db".
  - [x] It should provide a functionality of add a conversation, remove a conversation, list conversation titles, remove all conversations
  - [x] A conversation has a title, id (uuidv7), created time, modified time, list of messages
  - [x] For each conversation it should have a add message, list all messages interface.
  - [x] Each conversation should be saved as a "json file" in some predefined folder.
  - [x] Connect UI to this state db

- Conversation list
  - [x] Fetch conversation titles and add it to the drawer
  - [x] provide a new chat, delete one conversation, delete all conversations actions

- [x] code inline line overflow handle
- [x] feedback integration removal
- [x] sort order of drop down, during load
- [x] sort order of drop down, after new chat
- [x] title population
- [x] Full copy for assistant
- [x] Streaming
  - [x] aiprovider support
  - [x] page support
  - [x] add other providers
    - [x] Openai
    - [x] anthropic
    - [x] google
  - [x] someway to show things are loading
- [x] Content:
  - [x] Emoji
  - [ ] ~~Subscript~~
  - [ ] ~~custom headings~~
  - [ ] ~~navigate in same doc~~
  - [ ] ~~Math handling~~
- [x] packaged app debug
- [x] Move ai provider to electron main
- [x] screen blanks if lot of data is put in inputfield
- [x] selection doesnt reset on new conversation in search bar
- [x] today vs yesterday in group
- [x] logger is imported in securejsondb before it is set as ipc logger
- [x] error handling review and fix
- [x] Blanket error handle in api fetch chat helper
- [x] Add edit functionality
- [x] ability to discard previous message history in next call
- [x] ability to choose provider and model and temperature in the chat itself.
- [x] populate initial choices in input options
- [x] Take default model and temp from settings without caching
- [x] focus on edit box if someone presses edit. as of now focus is at end of page
- [x] In chat the last used model should be stored ideally so that next time you load the chat it loads that model by default
- [x] url in output and input should be clickable and copiable
- [x] Enable right click context menu
- [x] word wrap for single word if it is too long.
- [x] scroll handling for edit text area
- [x] Icon of user and assistant should be near bottom of card rather than at top
- [x] Mac install shows no title bar, better add a plain titlebar.
- [x] Mac: Add how to install non signed pkg in readme. click > ok > settings > privacy and security > blocked > open anyway
- [x] Mac icns file not present. Need proper icns file added
- [x] chat load is not happening before a request fire
- [x] if the app is on for a long time, looks like the conversation list is removed
- [x] there is some jerkiness in chat load for today

- Wails migrate
  - [x] Translate securejsondb to go
  - [x] Translate settings store and conversation store to go
  - [x] Move next frontend to appropriate folder and change config and build system as seen in wails template

  - [x] Transform next app to work with multiple backend provider like electron or wails.
    - [x] Involves segregating models and creating a facade to redirect to window apis that are injected by backend
    - [x] Ideally interface declaration should be present in frontend and all calls should be made to interface by components, the exact implementation should decide which backend is present and redirect there.
    - [x] wails main.go app integrations
    - [x] Logger integration

  - [x] Translate aiprovider to go. Try and use langchaingo directly
  - [x] Implement streaming.
  - [x] Integrate other AI providers: anthropic, google, hf

- [x] Add support for first getting available ai providers and then configuring them accordingly. UI needs to be modified as collapsed cards and disabled cards
- [x] Only enabled chat options should be available
- [x] Get most consts through API
- [x] AI provider: get masked http details from langchaingo whenever available and then send in details
- [ ] ~~Error wrapper and unwrapper on backend main and base apis~~
- [x] Whether to stream or not should be decided by model in conjunction with provider in frontend.
- [x] integrate file logger
- [x] Math formulas in content needs to render properly
- [x] Mermaid diagrams and sequence diagrams should render properly
- [x] Adapt download button to wails
- [x] ~~Need a resend button too~~
- [x] Cursor should move to text area after loading a chat or other chat actions
- [x] Scroll bug in input text area
- [x] load chats properly at new chat etc. handle caching as needed
  - [x] Wails app test doesnt show any delay. Need to test electron.
- [x] Flatpak installer for Linux
- [x] PKG installer for Mac
- [x] NSIS installer for Windows
- [x] Wails save file dialog opens and saves but file not seen on system
- [x] Remove electron
- [x] Remove nextjs and use react router v7
  - [x] migrate to react 19
  - [x] use vite
  - [x] migrate to eslint 9
  - [x] use spa mode
  - [x] remove postcss
  - [x] remove eslint, prettier, knip from top

- [x] hydrationfallback addition
- [x] use loaders to do client loading of pre dom loading content like settings
- [x] Buttons in nav bar changed styling during migration, rectify
- [x] font google local source
- [x] Need an about section someplace with version of software, dev name etc
  - [x] Added simple version in title bar for now.
- [x] For user message, do not render as markdown, render as is.
- [x] Support developer message for openai. Add Formatting re-enabled on first line of developer message in >o1 models for md output.

- [x] Add models as a configuration in providers where each model can be enabled disabled as required. Add a custom model entry support too.
  - [x] UI with card table and actions
  - [x] Modal for edit/add
  - [x] Backend integration
  - [x] Do not delete inbuilt models, just disable them.
  - [x] Input options temperature should come from either modelparams or modelinfo
  - [x] Link add model
  - [x] Add a custom provider and model name setting too so that an OAI compatible provider and model can be added
  - [ ] Add a new provider flow in providerSet
    - [x] engine delete end to end
    - [x] chat completion prefix end to end
    - [x] need promptlength and output as max in setting and param need to be similar in names, info need to be about "global defaults"
    - [x] setting provider attr for custom providers
      - [x] At load time need to init default + settings specific custom providers and models
      - [x] Better do it inside go rather than from frontend. may solve for api key thing too
    - [x] Need a dynamic time key encoder decoder for secrets
    - [x] Dont allow disabling default model
    - [x] atleast one model should be enabled
    - [x] default should have only enabled models
    - [x] reasoning models dont have tick as of now
    - [x] add buttons should be disabled until add reqs are met.
  - [x] Chat options is showing the new default model as default + the actual default model as tick mark
  - [x] delete of custom new providers need to be there similar to models
  - [x] add a note in add provider that only OAI compatible api can be served

- [x] Overflow issue in parent i.e whole page sometimes moves up
- [x] Param input content should preserve tabs/spaces etc

- [x] allow dot and spaces in providername and model name
- [x] reasoning models should have a "reasoning" effort param too.
  - [x] Add reasoning support in modelparams
  - [x] reasoning effort comes in multiple flavors: medium high less etc. number from x to y. find a way to represent them.
  - [x] See if temperature is almost always optional. Anthropic supports reasoning + normal mode too. Need to see how to represent that too without real overwhelming of the user. Represent appropriately in UI
    - [x] For anthropic: temp and thinking are not compatible. streaming is present. thinking is controlled as "budget tokens "
    - [x] For openai: temp and thinking are not compatible. can pass temp as 1 to some models after dec 24. streaming is present in newer api. thinking is controlled as effort, low medium high
    - [x] google doesnt mention any control on thinking model

  - [x] created a fork and try to merge pr for anthropic and openai in until we move away from langchaingo.

- [x] Support additional params from UI to backend
- [x] Represent reasoning process in UI
- [x] Conversations sometime dont load at init from homepage
- [x] deprecate 4.5preview
- [x] Home page overflows some times
- [x] Chat input fields scroll height mismatches with textarea
- [x] move packaging to build dir and add apple plist etc. also use apple developerid
- [x] Inter font files need to be cached in repo
  - [x] Did this by using font source npm
- [x] Signing for Mac pkg and Win
- [x] Mac pkg install is add the .app in ~/build/bin. It should be in application. Check the settings, conversation and log location
- [ ] ~~Ideally should detect any code or math blocks even in input, annotate them and then display. i.e format a normal text into proper md.~~
- [x] Math support broke in between, do math rendering before gfm
- [x] see how to set version increment seamlessly at one place only
  - [x] Version string to be passed via ldconfig to code and use from there
  - [x] render templates for flatpak and mac

- [x] JSONRPC
  - [x] jsonrpc message protocol implementation
  - [x] Supprot batch for jsonrpc
  - [x] stdio conn
  - [x] humaadapter for jsonrpc
    - [x] openapi docs for jsonrpc
  - [x] http transport for jsonrpc
  - [x] stdio transport

- [x] New conversation is created again and again even if empty
- [x] Input param validation: If formatting reenabled is there in runtime input params prompt it is still sent as double
- [x] Icon resolutions: revalidate icon and its resolutions available vs used

- [x] Initial inbuilt models should be available by default without a entry in settings.
- [x] Settings should be overrides and new/custom models/providers

- [x] Performance: There is large cpu consumption sometime, debug
  - [x] It is mainly seen if both wails dev and current app is open and being used wails://wails consumes 100%
  - [x] Also check when one request was fired but not allowed to complete for some reason
  - [x] Also, if the message thread gets very very big there seems to be a issue.
  - [x] it is seen that post data streaming the cpu percentage shoots up. May be stream callback leaks or looped somewhere?
  - [x] check again after installing new version for cpu issues

- [x] Conversation collection month provider has hardcoded partitions that returns current month only. Need to derive month from filename
- [x] katex and math symbols are on top of the search bar
- [ ] ~~If user has scrolled up, dont keep scrolling at bottom. this seems to introduce some unwanted cpy~~
- [x] Use shiki instead of react syntax highlighter
- [x] Nvidia issue debug and Ubuntu mate env vars fix
- [x] Move syntax highlighting to a worker

- [x] Better title deduce
  - [x] Use compromise and stopword for heuristic based titles for now

- [x] support events in simplemapdb
- [x] add fts using sqlite for simplemapdb
- [x] test and integrate fts with conversations
- [x] mtime should be added to cols in conversations and it should be used to do a incremental walk along with path used as externalID
- [x] the engine somehow has path etc as inbuilt. It looks very tightly coupled to files or something called as path. Ideally it should have opaque and its own semantics that the consumer will adapt to
- [x] Title change in chat causes new file to be created. ideally we want to only one file.
  - [x] separate out put conversation and add messages to conversation so that things are idempotent and id based comparisons can be made in put
  - [x] need listfiles with filtering in dirstore

- Entry Point (Focus / Empty Query)
  - [x] On focus, call `listConversations(pageSize=20)`
    - [x] Render a "Recent conversations" list inside the dropdown.
  - [x] Each row: title + last-modified date.
  - [x] Up/Down / mouse-hover highlight; ⏎ or click navigates to the convo.

- Local Autocomplete (Query Length 1-2)
  - [x] Filter the already-loaded titles in memory; update instantly.
  - [x] Footer item: "Press Enter to search all messages" (inactive until length ≥ 3).
  - [x] No backend round-trip.

- Debounced Full-Text Search (Query Length ≥ 3)
  - [x] After 300 ms of inactivity fire `searchConversations(q, undefined, 20)`.
  - [x] If another keystroke occurs, cancel the in-flight promise.
  - [x] Present results in two sub-groups
    - [x] 1. Title matches
    - [x] 2. Message matches (with 1-line highlighted snippet).
  - [x] Show spinner overlay while waiting; keep previous list dimmed for stability.

- Scroll-to-Load "More Results"
  - [x] Dropdown body has its own scroll container (max-height ~60 vh).
  - [x] When the user scrolls to 80 % of the container and `nextToken` exists
    - [x] -> automatically call `searchConversations(q, nextToken, 20)` and append rows.
  - [x] Optional footer: "End of results" or "Loading more".

- Interaction Rules
  - [x] up/down moves through visible items; focus wraps at top/bottom.
  - [x] enter or click on an item -> open convo.
  - [ ] ~~If item originated from a message match, auto-scroll & briefly highlight that message. (not sure how?)~~
  - [x] escape clears search & closes dropdown.
  - [ ] ~~If the user presses enter with no item highlighted, do nothing (they must choose).~~

- Performance & Networking
  - [x] Debounce: 300 ms; per-query request count rarely > 4.
  - [x] Cache last 5 queries (query string -> result set) for instant recall.
  - [x] Re-use a single `AbortController` per search bar instance to cancel stale fetches.

- Edge & Empty States
  - [x] No recent conversations -> "No conversations yet" illustration.
  - [x] No matches -> "No results for ‘XYZ’".
  - [x] Network / SQLite error -> inline error row + toast "Retry".
  - [x] Very long titles are ellipsized; full title appears in tooltip.

- [x] Search extras
  - [x] after load of prev conversation the cursor is still in box so for next time no one clicks or i can type again, but nothing happens there. ideally focus should move out so that user can come there again either via keyboard or click OR type should result in query
  - [x] right now after one query I have to explicitly click to get things to show again, i.e click out and then click in again.
  - [x] Search fully when only few chars is broken

- [x] post last streamed msg the scroll is moving a bit up
- [x] spinner before first response ~~(details if possible)~~
- [x] When scroll kicks in the font appears to be bolder. This is due to gpu composting issue with webkit. Put antialiasing on body to make experience consistent.

- [x] Refactor provider in prep for presets and skills flow
  - [x] Types in aiprovider
  - [x] We should store all these preset files in settings or their own domain folders?
  - [x] Remove confusion of ModelParams vs ModelSettings vs ModelPreset. What is stored is a ModelPreset. What comes in is a ModelParam.
  - [x] Default model also should be with presets, with name being "default preset".
  - [x] Check if inbuilt models have tooltip mentioning internal defaults
  - [x] Presets should have id/slug as unique, may be add id too as forward compatible thing.
  - [x] font of settings page
  - [x] api key in settings page is not validated before send and then set
  - [x] no config in providers gives empty unhandled page rejection in console
  - [x] use preset in input field and completion
  - [x] model preset can be loaded in input bar rather than just model. may need to figure out how to show/allow edits to the persona vs model preset

- [x] Integrate presets end to end
- [x] details loading is very slow as of now
- [x] request details are not visible in ui as of now.
- [x] input text box seems to cause some cpu consumption and jerkiness.
  - [x] autoresize is the issue.
  - [ ] ~~may be memoize other toolbar components too~~
- [x] Click on zoom for mermaid diagram

- [x] in modify modal, the search bar is visible i.e it doesnt get in background
- [x] Input field height should go to 16 rows most probably
- [x] prompt page table is not outlined

- [x] Add builtin with overlay
- [x] Integrate builtin into prompt template store
  - [x] fts and search pending
- [x] Integrate the store with UI
- [x] Startup issue in linux mint if sqlite file is missing.
- [x] Details expansion was giving large cpu
- [x] Ideally conversation list should be sorted based on modified time and not created time.

- [x] implement prompts and tools using dirstore+fts
- [x] set default provider is pending
- [x] Inbuilt model handling is pending in modelpresets.
- [x] May be in settings too, check.
- [x] In hybrid mode, temperature setting is not coming for sonnet etc

- [x] Add other daisyui themes to settings and then use them as a dropdown
- [x] theming adjustments for mermaid and code
- [x] scroll non needed on assistents reply, let it be where it is.
- [x] the scroll down buttons possition needs adjusting a bit
- [x] Scroll button needs to become visible as soon as some streamed message arrives

- Settings/Presets/Prompt/tool UI
  - [x] Add Auth keys for provider should be allowed for current providers, else point to add provider page
  - [x] In Add mode, it should be allowed to copy data from one of current things for all, with some mods in conflict avoiding fields
  - [x] If we try to set a inbuilt preset as default for first time there is a error as of now.

  - [x] overlay needs to have non bool flag support too, need it for default model support, currently no default model change supported for inbuilt ones
  - [x] Add default model in non bool overlay
  - [x] backend should check if atleast one of reasoning or temp is set

- [x] For new month of conversations etc, if we set default provider preset it says read partition error
  - [x] This is ok as it is read error at start and then next dr is created

- [x] Settings
  - [x] Need a settings data version and migration func
  - [x] API key should never reach frontend after save: Need to verify if some place this is remaining
  - [x] theme setting persistance and usage across installs

- [x] langchaingo seem to be moving very slow with no thinking support. better use official sdks from openai and anthropic
  - [x] Openai
    - [x] Add openai compatible provider presets: hf, deepseek, xai groq, openrouter, llamacpp as presets.
    - [x] Add Google also as openai compatible provider for now. gemini dev ai additions.

  - [x] Anthropic

  - [x] UI:
    - [x] Create provider should allow to choose the api sdk type
    - [ ] ~~Need to allow adding models to inbuilt providers, may need to list compatible ones in existing copy flow~~
    - [ ] ~~Need to check provider compatibility during "copy existing" flow for models i.e sdk should match. Add current providers models first, then add such models and then incompatable ones after that.~~
    - [x] If there was some amount of data that was streamed, but error occured at end someplace, the whole message goes away and only error is visible. Ideally you want to concat the issue at end and leave text as is. This is mostly UI issue.
    - [x] Need timeout in chat input field edit at runtime
    - [x] Need request cancel and request resend and response fetch synchronizations
    - [x] Thinking should be a collapsible card / dropdown / something inside the message block. Figure out the UX and implement.

- [x] Should not throw stack trace in fetch completion in case of abort

- [x] Conversations
  - [x] load all pages via infinite scroll for titles too.
  - [x] Support delete conversation. ~~Maybe, have soft delete then hard delete workflow.~~
  - [x] Support edit convo title too
  - [x] Check if title edits are proper and manual is preserved in second message edits too.

- [x] Add modal portals

- Tools Page
  - Header
    - [x] Design the header with the title "Tools."
    - [ ] ~~Implement a search bar for tool searching.~~

  - Main Content Area:
    - [ ] ~~Design the tool list in a card format.~~
    - [ ] ~~Display tool name, short description, and last modified date on each card.~~
    - [x] Add quick action icons/buttons for edit, delete, ~~and duplicate~~.
    - [x] Implement a "Create New Tool" button using a floating action button (FAB) or a clearly marked button.

- Create/Edit Tool Modal:
  - [x] Design the modal layout for creating/editing tools.
  - [x] Add a tool name field (required).
  - [ ] ~~Add a description field (optional).~~

  - [x] Usability
    - [x] Provide real-time validation and feedback for required fields.
    - [x] Use tooltips or inline messages for guidance on schema and function implementation.
    - [x] Ensure keyboard navigability.
    - [x] Implement ARIA labels and roles for screen readers.
  - [x] Action area:
    - [x] Implement a "Save & Close" option.
    - [x] Add a "Discard" button to exit without saving changes.

- Backend
  - [x] Integrate with json store for tool storage.
  - [x] Implement API endpoints for creating, retrieving, updating, and deleting tools.
  - [x] Ensure schema validation and function execution are supported on the backend.

- Prompt list page
  - Header
    - [x] Design the header with the title "Prompt Templates."
    - [ ] ~~Implement a search bar for prompt searching.~~

  - Main Content Area:
    - [ ] ~~Design the prompt list in a card format.~~
    - [ ] ~~Display prompt name, short description, short prompt start string and last modified date on each card.~~
    - [x] Add quick action icons/buttons for edit, delete, and ~~duplicate~~.
    - [x] Implement a "Create New Prompt" button using a floating action button (FAB) or a clearly marked button.

- Create/Edit Prompt Modal:
  - [x] Design the modal layout for creating/editing prompts.
  - [x] Add a prompt name field (required).
  - [ ] ~~Add a description field (optional).~~
  - [ ] ~~Implement a large text area for entering the prompt template. This should be large enough and scrollable~~
  - [ ] ~~May have preferred llm provider config (??)~~
  - [ ] Would need:
    - [x] ~~tools~~
    - [ ] ~~KB~~
  - [x] Usability
    - [x] Provide real-time validation and feedback for required fields.
    - [x] Use tooltips or inline messages for guidance on template strings.
    - [x] Ensure keyboard navigability.
    - [x] Implement ARIA labels and roles for screen readers.
  - [x] Detect template strings and dynamically add them to a "Variables" section.
    - [x] This should be below the scrollable area
    - [x] Automatically populate variables section with detected template strings.
    - [x] Implement fields for variable name, type dropdown, and default value.
  - [x] Action area: should be below variables
    - [x] Implement a "Save & Close" option.
    - [x] Add a "Discard" button to exit without saving changes.

- Backend
  - [x] Integrate with JSON file store per prompt
  - [x] get list of prompts using the partitioned file store

- Integration of prompts in chat
  - [ ] ~~Once defined all prompts should be available to use in chat via some keystroke (??).~~
  - [ ] ~~Would also need some way to indicate if someone wants to add a prompt as a system prompt or just prompt~~
  - [ ] ~~Ideally if it is just prompt it should just expand the prompt in the input box~~
  - [ ] ~~For any prompt with vars, the vars should be injected with defaults properly so that a user can edit them and frontend can parse it to create a proper string too.~~
  - [ ] ~~Can vars be few system functions like open file (??)~~

- [x] Chat input UI
  - [x] Add system prompt array to main bar.
  - [x] Move input to editor from text field

  - [x] prompt/tool inline elements:
    - [x] slash command plumbing
    - [x] prompt templates via slash command

    - [x] prompt visual filling via toolbar
      - [x] prompt toolbar/editing implementation
      - [x] system prompt updates from prompts
      - [x] may be allow expand/decompose for prompts user message
      - [x] toolbar outline and stacking with shadows and round corners styling

    - [x] tools via slash command
    - [x] check if proper memo etc is there for usetemplates and use tools etc
    - [x] tools slash command hooking, tools should be added to bottom of the editor rather than inline

- Completions API backend
  - [x] Integrate stores with llm. decide on if you want to populate the prompt in input so that var expansion etc can be done properly.

- [x] CPU is high when "thinking". Need to debug
- [x] After system restart if app is open it should start again, it is not happening in mac.
- [x] Implement responses api for openai new models and integrate gpt 5 codex too.

- [x] input area spacing and size when streaming back from assistant needs re-look
- [x] Tool invocation in backend
  - [x] base support
  - [x] Don't add go tools at runtime i.e only compiled tools are there
  - [x] invocation tests for go
  - [x] invocation tests for http, inbuilt and externally added

- [x] Tool invoke when doing prompt template preprocess run
- [x] prompt templates to fill in full text including preprocessors and then give back message blocks to caller for exec.

- [x] prompt and tool processing for ai completion call

- [x] edit message should fall to the editor with attachments/tools so that resend is consistent
- [x] render images and attachments in msg ui
- [x] attachment tools buttons and shortcuts etc dropdowns ui
- [x] slow paste handling
- [x] system prompt delete is via sys dialog. need it to be a modal
- [x] request details are not very useful as of now in the ui. need what was actually sent rather than out version of completion data. may empty out some data things, but others can be given. Most probably need to check response too.

- [x] Details need to pop up as modal
- [x] need info to user on how the url or any attachment for that matter was processed. like was it finally done as text or link or bytes or what.
- [x] If api errors due to token length issues etc, the reply is fully omitted. need to make same as partial response in api abort cases.
- [x] Update ALL modals to use dialog showmodal with backdrop and escape handling.
- [x] url validation check in all modals after novalidate
- [x] Ariakit select for some select items and menus so that we get proper keyboard navigation.
- [x] Tooltips in checkboxes

- attachments
  - [x] attachments separate package.
  - [x] Need image and associated processing in one place
  - [x] any extension that can be read as text in one place
  - [x] web url that is just html fetch
  - [x] url modal needs styling

  - [x] pdf and associated processing in one place. Integrate a pdf text extractor.
  - [x] need to allow dirs too with some good boundaries.
  - [x] for attachments, need to detect mime and type of file etc is backend and ui should use it rather than infering using extension.
  - [x] Skip dot dirs inside the selected dir

  - [x] attachments from prev turns also need to be used. they may need to be freshly hydrated again, but need to be used.
  - [x] input notes should talk about attachments, turns, etc.
  - [x] get visible text from html needs to be implemented and a new mode raw vs visible text needs to be added.
  - [ ] ~~look at how we send attachment kind text as of now. if it is sent already as text block, we would have to skip them.~~
    - [ ] ~~It is sent as a text block but never propagated back to conversation store. so ok.~~

  - [x] Most probably we want atleast url content blocks, non image ones atleast to persist in conversation. May look at other text ones too.

- [x] Lots of testing needed for new attachments.
  - [x] Check debug details.
  - [x] Attachment follow through across conversations.
  - [x] cache token usage.
  - [x] url attachments.

- Usage:
  - [x] With attachments, token usage display seems more important.

- [x] check if extraction pipeline for PDF urls is handled properly.

- [x] tool enhancements
  - [x] attached tools to be given back as schema to consumers for exec
  - [x] backend of tool calls and outputs from build to fetch to back
  - [x] testing of chip bars
  - [x] tool exec bars review
  - [x] tool choices also need to be added as chips
  - [x] anthropic needs thinking blocks too in response.
  - [x] message attachments bar needs to have similar dropdown info chips rather than one long bar.
  - [x] url attach is still leading to a submit.

  - [x] check for empty msg with only toolresult in fe. seems some issue
    - [x] abort and then edit again is also some issue.
  - [x] the mode menu looks cutoff after pushed inside the composer.
  - [x] tool choices need to be added as "previous tool choices" and an option to reattach needs to be given.

- [x] 5.1 codex max, deepseek 3.2, 5.2
- [x] Can now introduce a independent per message thinking block and manage it as separate input block in the api

- [x] Need to migrate to content block array to support citations in conversation turns.
- [x] migrate to inference go
  - [x] adopt any types that can be adopted
  - [x] rewrite to remove build step in current code
  - [x] move the attachments hydration in prep step in current code
  - [x] think through input type and conversation storage type
    - [x] this and new inference api adoption would need to be hand in hand
  - [x] UIToolOutput and invoke tool needs to handle error response and bool
  - [x] Check if tool output is set properly in chat history.
  - [x] also may want to have a hydrate chat function that creates a proper chat from stored chat and then set.
  - [x] we return err from fetch completion which results in wails throwing error. what we should be doing is setting error object and then sending back with err nil.
- [x] typing ":" opens something in platejs.

- [x] reasoning content has status attached in input even though output did not have one
- [x] in readfile toolcall, if we say read pdf, llm calls text encoding. now readfile tries to read as stringed text even if no extraction or anything is done and we end up passing gibberish. need to rectify the toolcall.
  - [x] there is some tool error when doing this for openai 5.1
  - [x] haiku image worked.
- [x] in tooloutput, once we get the output, we are attaching it as text always, we want tools to return some content types and then create appropriate content blocks in output.
- [x] if there is a toolcall, and we dont input anything, it doesnt activate run and send button.
  - [x] in fast forward we seem to get some error. check if it is due to above or actual issue

- [x] UI for web search.
  - [x] citations to show.
    - [x] message citations bar needs proper tooltip
    - [x] tool details modal need to use message content card.
  - [x] tool calls to show in some way and not in composer chip.
  - [x] no callable tool call jsut chips end to end.

- [x] scroll to top button needed
- [x] Adding a small visual distinction between provider‑managed web search calls vs. “suggested” function/custom calls in message history.
- [x] edit user args modal opens and closes immediately.
- [x] web search: we may want a vanity chip, if space is there, in bottom actions bar, that has quick attach web search button, which will insert web search tool. this is just quick shortcut and should be synced with in composer behavior. if tool is already present it should show tick else cross. no other action other than add/remove.
- [x] for args edit, right now it is json with no indication of shape etc. we may want to actually render a json schema with empty and then let user edit. if he submits empty again, we may need way to see that it is default value or actual new value.
- [x] we should also trigger a scroll after adding thinking blob

- [x] frameless app
- [x] editor becomes heavy when lots of input content is there. verify and rectify.
  - [x] when edit chat is called for a message, it takes a LOT of time to get to input area
- [x] single tilda causes subscript ideally it should be double? No.
- [x] in input editor if i give something between tilda it doesnt work. may be i have disabled subscript super script plugins and not really skipped them somehow.

- [x] interleaved reasoning and tools
  - [x] reasoning text and switch between openai and anthropic is not working properly. better on switch would be to drop anything excess and then work with options.
  - [x] reverse anyways may not be possible as anthropic uses encrypted content, so would be better to add the message as user message to the chat.

- [x] tabs
  - [x] with more and more usage, atleast some tabs seem to be worthwhile to do. basically start a command in one and then switch to another. we would need to ensure that we dont really mix anything anywhere and streaming is proper but req wise it seems worthwhile to do.
  - [x] with tabs, we should put title and edit/export in proper places so that we get better space vertically.

- [x] after edit in editor, the cursor is going to end of the text and not immediately after. check.
- [x] do we need buttons/icon buttons as circle?
- [x] may be restore tabs should be present for cross page/restart navigation
- [x] shortcuts for tabs
- [x] chat page cleanup/refactor
- [x] ps1 file is causing crash.
  - [x] treat as unreadable

- [x] License additions in published binaries.
- [x] mime sniffing can be enriched in llmtools and then dropped from flexigpt
- [x] we can give option to change mermaids rendering theme inline.
- [x] View mode needed for builtins
- [x] prompt template add/edit needs enrichment. same to check for tools.
- [x] prompt modal doesn't close on outside click. all form modals in prompt and tool.

- [x] edit and save template doesn't work. says template slug already exists.
  - [x] most probably a mismatch between backend and frontend.
  - [x] behavior is that for tool and prompts we need versions to be different. once a version is created we dont allow anything except enable disable.

- [x] prompt template, role/vartype/varsource dropdown uses select

- [x] File name and details also should be sent along with file text from attachments
  - [x] ensure new line properly at end of file block.
- [x] shell tool should block all rm/curl etc. people can use specialized tools for that.
- [x] after paste cursor has again moved out someplace as of 72.
- [x] we should look at restricting sqlite search to last n days. ideally 30. Not now.
- [x] no scroll bar when no of tools/files chips become large.

- [x] tool features
  - [x] Implementation of openai/anthropic etc built-in tools that have been analyzed and filtered.
  - [x] Analysis of openai/anthropic etc given tools so that they can be invoked in api directly.
  - [ ] ~~parallel tools can be created locally~~

- tool auto execute
  - [x] tools should have a configuration which says can autoexecute i.e without user consent vs not.
    - with this config we can have a "agent loop" of sort for file edits/mods etc
    - major question remains as to what sort of tools should be auto exec vs not. write anything being human in loop is safest anycase. for write ones, we may want to see if we need to have a "keep old file as renamed" with some sessionid/tmp extension so that reverting is easier.

  - [x] backend to have flag for recommendation per tool
  - [x] at choice time ui can show autoexecute true/false and set default to provided one and then allow to change.
    - [x] Right now you can set it at insertion time (picker), and see it in details, but you can’t toggle it later from the “Tools” chip menu.
    - [x] toggle has a delayed view effect, i.e doesnt really show immediately. if you click it doesnt change, but if you click next, then it changes.
    - [x] tool menu doesnt show tick when selected. also this should be grid based display, the tick, the auto toggle aligned to some col, and version.

  - [x] UI needs to be so that we dont waste a lot of space for tool call only or tool result only cards.
    - [x] a tool call only and tool output only message may be rendered as a single line after this.
    - [x] rather that drop down in ui for toolcalls we need to show them as visible chips like citations if there is some "content" (not just thinking content)
    - [x] the type of chip shown can be specific to tool call like if toolcall is of type replacetext, we can have chip that shows diff and have run button there too. or generic if no other chip present.
    - [x] same can be for result but as of now we dont have tool results with special ui reqs.

- [x] editor is starting to look very very heavy, review to see for better refactoring and perf opt.
- [x] in message attachment bar chips, we want to not show a dropdown if there is only 1 call/result/output.

- [x] Chats vs Chat with AI from home
  - [x] Should one create a new chat, and other load recent chat or go to search?
  - [x] Do we want a home page at all? should it be direct chat landing page with redirects to other pages?

- [x] responses api integration for o3-pro.
  - [x] create model preset should allow the api function type
  - [x] The responses api seems a bit weird and sdk seems immature for it as of now. Evaluate at a later time again.
  - [x] Things not available due to not moving to responses as of now: reasoning thought process, state management on openai, prompt template usage from openai servers. Not sure if tool calls have some problems in chat completions vs this one including openai mcp servers and tools.

- [x] if there is a very large table in md, the ui hangs.
  - [x] scroll conflicts fixed
- [x] if there are attachments in previous message and then it was changed and then we resend it, the app crashes without trace.
- [x] mdx is not readable

- [x] UI tables alignment for config pages
- [x] when thinking, dont show streaming text in bottom line, do that only when streaming actual data.

- [x] when we send attachments, like go files. openai is consuming a lot of tokens, i.e if tiktoken says x, is is almost 2x generally. check if we are sending things double or something. req debug details doesnt show double atleast, but better print and check.
  - [x] xml encoding caused bloat and resend did not clean hydrated inputs.

- [x] opus 4.6 has now adaptive thinking which is basically thinking with levels
  - [x] inference go needs adjustment to support new anthropic sdk
- [x] verify and add proper model preset valid capabilities per model in inbuilt models
- [x] represent thinking capability overrides in ui.

- [x] ModelParams enhancements
  - [x] additional params from apis
    - [x] support in inference go api
    - [x] adapt in model preset spec and provider set
  - [x] UI for additional params in modelpreset
  - [x] UI for additional things in chatoptions
  - [x] validations in inference go for supporting modal capabilities verification.
  - [x] valid input output modalities, valid levels, valid reasoning types, etc need to be added to modelpresetspec.

- [x] Agent skills
  - [x] skills tools: list, activate, readfile, run, deactivate
  - [x] skills runtime
  - [x] skills discovery/add/remove/management backend
    - [x] store req/resp/code/test
    - [x] embedded fs skill provider for runtime. Approach:
      - [x] materialize the embedded fs containing skills into a read app data dir.
      - [x] no symlinks, skill name and dir name should match
      - [x] then use current fs skill provider.
    - [x] runtime integration appropriately
      - [x] need agentskills to support allowlist of skills to get a prompt
      - [x] runtime lifecycle integration
      - [x] runtime tools integration
    - [x] agentgo and httpbackend integration with api exposure
  - [x] skills discovery/add/remove/management ui
    - [x] spec types, skills and skill runtime
    - [x] bundles page, card, add/edit/view modal
    - [x] skills add/edit/view modal
  - [ ] skills in chat ui.
    - [x] most probably like web search, enable button in bottom, with all available skills from catalog
    - [x] inside the dropdown we can have a select sub skill set for progressive disclosure
    - [x] then in the prompt and then progressive disclosure
    - [x] when the skills functionality is enabled we inject the available skills prompt, with the load tool.
    - [x] From load tool, when something is activated, we inject that skills body in prompt and attach, read file, run script, unload tool.
    - [x] lifecycle of when all unloaded vs some loaded etc needs to be managed.
    - [x] also session per convo needs to be managed.
    - [ ] ~~Should ew expose current tools as skills (unnecessary redirection most probably?)?~~
    - [x] in new skill flow, check about reload of a conversation and reenabling already active skills. current call to skills sessions from editor seems to not pass any active skills.

  - [x] Skill flow
    - when user selects skills, and no skills in last message and when user selects skills, and skills selected but not loaded in last message:
      - need to attach skills rules, extra prompt
      - need to attach skills available prompt
      - need to attach skills load tool

    - when user selects skills, and skills selected and some loaded
      - need to attach skills rules, extra prompt
      - need to attach skill tools all: load/unload/read/run

    - load/read/run tool called: run/load and return tool result

    - unload called:
      - set skills inactive. if some skill still active, return here
      - if no skill active return to user select skill and no skill loaded state

    - user doesn't select skills,
      - nothing to do. remove any additional prompts if some state is present somewhere.

- [x] chats
  - [x] context deadline exceeded error or may be other errors dont show up as content box? it comes out as minimal single line item.
  - [x] perf:
    - [x] react virtuoso
    - [x] throttle time tuning,
    - [ ] ~~offload some md parsing/rendering etc to worker~~
    - [ ] ~~use sync external store for some stores and selectors for partial subscriptions.~~

- [x] context bar
  - [x] system prompts need to be non editor specific list i.e across tabs. also we should not have edit, we should have a fork button, figitbranch, and add button that has copy for existing anycase.
  - [x] multi selection possibility. This needs to evolve as additional/multiple system prompts and a way to send a concatenated thing of all these together.
  - [x] rather than ignore chat, we can have a combo drop down option, i.e include messages: all, only last message, ignore all, send last n messages i.e last 2/3/n etc including the user one that initiated it. we can make option names based on behaviour.

- [x] bottom bar
  - [x] if you start a web search, then change model whose sdk is different that before, there is arbitrary behavior as of now wrt web search selection.

- [x] react virtoso examples refer and see if it improves some flickerings etc in the conversation area.
  - [x] also chat jumps to top if we move away for a while.
  - [x] autoscroll is erratic
  - [x] is react virtuoso cross tab safe?
  - [x] some message jumps at message boundary?

- [x] prev user turns. send valid user turns and not pure slice.

- AssistantPreset
  - [x] core philosophy is that it is a starting point for user with recommended things. user can change post that as needed.
  - [x] should have tool sets and autoexec config too so that the "agent" loop is kind of autonomous
  - [x] create refs and patch objects in current specs first. do associated cleanups.
    - [x] modelpreset
    - [x] tool
  - [x] support storing sys prompts in prompt templates
  - [x] conversation to include additional things wrt assistant and current absent contexts. idea is to have "full vs increment" in message turn.
    - [x] we store modelparams on assitant turn as of now. we need to verify what needs to happen for user turn, what shoudl be restored back, what should not etc. this needs a end to end look.
  - [ ] ~~clean fetch completion api. it should take current params and value as separate inputs and NOT take current message input. a hydrated current message should be sent back.~~
  - [x] assistant store
  - [x] UI to manage preset
  - [x] UI integration in chat. should have select and reset capability, with indication that default is overridden in xyz things.
  - [x] have a default "empty" assistant i.e all allowed.
  - [x] review for and handle stale refs in the preset, no fk present so need to validate properly.
  - [x] assistant add edit.
    - [x] tools should have args only if args schema is present
    - [x] model patch should start with model defaults
  - [x] modelpreset should not be selected if it is disabled even if it comes from conversation.

- [x] ~~modelpreset only this is not version based as of now. should it be version based?~~
  - [x] ~~better do it before assistant preset.~~

- Sys prompt:
  - [x] We may want to have a explicit prompt saying that use explicit tools rather than shell wherever possible.
  - [x] store it as prompt templates.
  - [x] look at prompt templates structure and see how to have sys prompts separate than body prompts

- [x] ui jumps to top after tab switch.

- [x] context bar
  - [x] tooltips are needed. ariakit ones as daisyui ones can get cutoff

- [x] Sys prompt:
  - [x] may also need a default bundle for editable instructions only sys prompts that people can add to directly from chat.

- [x] autoexec engine has issues with multiple tool calls. also the state machine is fragile when it comes to some running some resolving etc. deep dive and rectify.

- [x] debug flag/s (maybe one for scrubbing, one for key activate etc etc) for provider in UI settings
  - [x] backend is mostly there. the application of settings path is problematic as of now.
    - [x] inference go needs dynamic debug client setting support. then adapt to inference wrapper and then to settings api.
  - [x] UI has some inbuilt selects etc. test and change.

- [x] need to add default assistant preset support e2e

- [x] Tool calls
  - [x] error result submit creates some api processing issue.
    - [ ] ~~also may be error or other results also, we may need some "editor" to edit and submit results ??~~
  - [x] fast forward has some alert in composer saying waiting for tool calls to complete before completing. need to see if it is broken after refactor
  - [x] do autosubmit on fast forward.

- [x] remove virtuoso, no really benifit seen, too many scroll issues faced.
- [x] Assistant hydration should result in tool calls loaded again. No need to auto exec them.
- [x] chat search on load doesnt close. on click outside doesnt close.

- [x] shell env resolution to user login shell
- [x] api processing error not getting uicontent if present.

- [x] attachments need to include absolute path most probably. think through and see how to fit it. tool calls need some way to say that start from this.
- [x] available skills prompts etc should not contain xml. move skill prompt to internal agentskills.

- [x] jsdom next major
- [x] vite 8: react router dev support. react router has some cleanup planned with vite8. would be better to wait until react router stamps it as ok.

- [x] better software assistant using new skills.
  - [x] file level only software dev flow, guidance in tool that if replace text doesnt work fall to file based things.
  - [x] also parallel work doing is not followed. need to be explicit.
  - [x] one single shot assistant that asks for changes in one shot and write to files.
  - [x] one discovery and edit assistant that first discovers things, then confirms and then single shot edit. A slight separation of spec driven dev.
  - [x] one discovery only assistant that first discovers things via searches, questions etc. may see if this is jsut a phase of above via some skill or different assistant.

- [x] if tool call and tool results are "json" try to pretty print in details. there can be fall back to plain text if it is so.
- [x] have a preload active as a bool in assistant preset
  - [x] backend changes
  - [x] ui type adoption
  - [x] ui adoption and runtime injection
- [x] request details modal needs to have that json display thing.

- [x] need to check if anthropic needs explicit caching setting (openai has implicit for 5 mins) so that tool calls loop is better.
  - [x] this is a "feature" in anthropic and chargeable for cache write.
  - [x] implement this after feature filters support and additional param support features in apis.
  - [x] hook in inference
  - [x] adopt as a preset param
  - [x] adopt in ui with defaults

- [x] sys prompt to move to bottom bar rather than context bar.
- [x] ariakit tooltips on enable web search and all others
- [x] spec driven dev and others: enforcing bfs
- [x] invalid id set for tool output once in error case for replacetext line. verify id an call id are preserved end to end.
- [x] skills active and enabled are set properly on convo reload, but the ticks inside the menu are not visible.
- [x] context bar: ariakit menu styling and tooltips proper.
- [x] tab lazy load
- [x] sys prompt locked on input locked
- [x] for anthropic tool results should be before tool use and then other messages it seems.

- [x] preset on click doesn't close
- [x] skill count drift
- [x] Skill
  - [x] include some builtin skills and test on all platforms, full flow.
    - [x] include spec driven dev
  - [x] with the number of skills present, maybe we dont want to enable all on click for the enable skills button, may be have a button at bottom on open that says enable all separately. also show collapsed bundles at start and then expanding if needed.
  - [x] enable autoexec for load/unload/readresource

- [x] tools issues
  - [x] flatpak shell path issue. need hostspawn support in llm tools.
  - [x] test on flatpak

- [x] docs inside the app
  - [x] docs in md
  - [x] bundle with app
- [x] better docs and better ux inside app.
- [ ] ~~icon needs to be sharper and cleaner.~~
- [ ] ~~set skill as active immediately button is also needed manually~~
- [x] google genai sdk integration from inference.
  - [x] google doesnt have "assistant role. it has role "model". mapping verify. thoughts are not visible in ui as of now.
  - [x] may be if there is just thought response but no tool calls, we may want to show thoughts or may be even if there are tool calls showing thoughts is not a bad idea ?? need to analyze carefully. may be thought with calls can have a thoughts button in single row to show thoughts separately rather than details or details can extract thoughts and show even today.
  - [x] some issue with tool calls and parts streaming i think i am seeing some streams etc but no tool calls in ui neither response.
  - [x] tool call was visible in non streaming mode but again thought signature seems missing in submit.
  - [x] signature seems to be not wired correctly.

- [x] test all providers again for normal, attach, tool, autoexec, shell , skill flows.
- [x] mkdir in writefile.
- [x] findtext should allow match lines if those are empty or empty string as such.
- [x] input focus issues after paste and may be other edit time focus issues.
- [x] url text and other modals focus to start typing mods.
- [x] reasoning xhigh is not set on opus 4.7. dig.
- [x] test shell and hostspawn exec on mac
- [x] test shell and hostspawn exec on win
  - [x] powershell is most probably not getting the default path as go mod verify did not work

- [x] M1 - API coverage:
  - [x] Modalities coverage:
    - [x] Text
      - [x] content in/out
      - [x] reasoning in/out
      - [x] extracted web pages input
      - [x] extracted pdf input

    - [x] Image input
    - [x] Document input
    - [x] Image url input
    - [x] Document url input

  - [x] Tools
    - [x] built-in tools from apis
      - [x] web search

    - [x] local replacements for some builtin tools that are very vendor specific
      - [x] bash: yes.
      - [x] apply patch: No. this is very error prone, cosnidering unidiff vs V4A diff formats and compatibility issues.
      - [x] text editor: yes

    - [x] Dont: New stateful APIs and its hooks from vendors
      - [x] stored responses, stored conversations, on server memory context, on server prompt templates etc.

  - [x] Agent Skills but via local "skills" flow

## M2

- [x] inference go
  - [x] move capability override functionality here.
  - [x] add defaults for standard vendors and models there and use it inside builtin data.

- [x] llm tools
  - [x] search files (and may be others too), need to explicit setting to exclude hidden files/folders. (may be list dir too.)
  - [x] read/replace text utils, may need to support approx line numbers so that llm can be more specific on where to read / write etc.
    - [x] replace has lots of ambiguous mismatch errors. need a way to narrow down, and have errors better communicated back that are actionable.

- [x] menu classes cleanup in dropdowns
- [x] docs update to place product as repeatable workflows rather than just chat
- [x] starter workflows in homepage and load it in chats
- [x] better security privacy and workflow recipe guides
- [x] better assistant presets: definitely need one which is just fs read and explore setup rather than whole fs exec thing. may have read only, read write read write exec presets
- [x] better assistants that are more of a good starter recipes for full development
- [x] assistant preset behavior notes to document: all things are starter including prompts, tools, skills etc. all things can change as required.
- [x] should document what to check to know the prompts supplied for presets, how to modify prompts etc.

- [x] Add a onboarding flow where the first api key addition and getting started is seamless.
- [x] once you open a tool in edit mode and then close without editing, next edit modal doesn't open
  - [x] this is the react double rendering problem in dev with no solution as of now.
- [x] product spec writer needs better name to identify with common prd mrd type things
- [x] may be docs auditor can be a read only thing?
- [x] group assistant presets with bundles. same for models, prompts, skills, tools, system prompts.

- [x] error but ready to submit needs better visual thing so that people know it can be submitted. as of now it shows red and it feels like send is blocked, but we sho9udl properly say that tool errored, but this can be submitted, cannot submit can be red, but error but can submit needs better representation.

- [x] add msg to msg jump button: seems more and more useful for large prompts. these should be along with other up and down current scroll buttons. like forward fast forward, back fast back but jump scroll counterparts. icons should indicate accordingly. their trigger shoudl be presense or absense of last/next messages rather than busy states.

- [x] high cpu due to system prompt rerenders
- [x] check if attachments becoming stale and getting new or files deleted causes panic anywhere. it is seen that lets say i attached attachment a, sent message, then got llm response, now underlying files changed. i.e some files changed and some files got deleted. then i started edit. also, lets say i added a folder that was going to deduplicate against previous time attachments but now in the edit message. a prod bundled thing actually crashes without any trace as of now. check if there is a frontend thing issue or not.
- [ ] ~~may be in chats page even if there is no message card focus and someone does a page up/down when no modals are open, we can still scroll up/down. as of now lack of focus creates a issue.~~
- [x] cursor up and down has some jerk in composer, this is post a paste of some code. check any rerenders anyplace that can cause this.
- [x] block autoexec should be a high level button for just in case things i.e the llm is spiralling and you want the next turn to not autoexec as you want to give some direction to llm. this should be visible when there is atleast one auto exec tool during send. but it should be active during streaming and busy periods too, and value should be used during next autoexec run after assistant message. in next turn again if there are no autoexec tools, the button should not be visible. it should be present just above the stop streaming button, and should be indicative enough to tell that it is autoexec stop.
- [x] would be a good idea to have a "starting text" in assistant preset. this can be inserted in the box if there is no text already there in composer.
  - [x] populate current builtins with a good starting text. see if home needs better or same.

- [x] MCP local connections and hooks
  - [x] mcp integrate in http backend

- [x] remove tool chips in composer for choices
- [x] make bottom bar choices of skill, sys prompt, tool, mcp coherent and same way. remove web search chip and push inside tools. see where to move shortcuts, input tips etc.

- [x] mcp apps testing. simple github mcp app get me tested.
- [x] mermaid diagram code needs to be collapsed and then expand on demand or if there is error in rendering.
- [x] need coherence in message bottom bar.
- [ ] ~~thinking scrolls even if manual scroll happens by user. not a issue for now.~~
- [x] the tools shown in the dropdown: maybe don't show tools that are selected below, and show them only in selected tools. this is mainly convo vs normal tools i think issue.
- [x] diff can be applied to files by letting UI detect diff files and doing a optimistic dry run of apply to that file and then give manual apply button in UI.
- [x] keep diff previews visible before the final apply action.
- [x] add a small diff preview mode so edits can be reviewed before applying them.
- [x] need UI cleanup of diff. more styling and better styling needed.

- [x] verify copy-existing-configuration behavior across MCP and other config types.
- [x] thinking fence scroll behaviour rectify
- [x] file wise separation in Diff UI apply.
- [x] Need more cleanup wrt shortcuts, and shortcuts to add mcp, skills etc.
- [x] Need more cleanup input tips
- [x] after shortcut click, the abort modal is not on abort as such. for keyboard one it should atleast highlight where it is and then see. highlight on close.
- [x] need to update docs for mcp and diff render support.

- [x] Add diff out guidance to md sys prompt
- [x] need a file ops only assistant, may be add diff to other text things in assistants.
- [x] when a large text is pasted the composer moves up.

- [x] eslint 10: pending plugins support.
  - [x] monitor oxclint for a while. ecosystem seems weak as of now.
  - [x] Added oxlint fully. removed eslint.

- [x] assistant presets: mcps in presets
- [x] if we move out of tab and in background if tool calls come, they are not loaded and auto exec and submitted.
- [x] pageup after or during paste makes the composer and whole page move up. need steps to reproduce.

- [x] Provider setup polish:
  - [x] should have properly complete and verified presets
  - [x] all models from leading providers including chinese ones via openrouter and hugging face as remote servers
  - [x] local servers support
  - [x] anthropic, openai, google gemini, mistral, xai,
  - [x] hf, openrouter
  - [x] vllm, lm studio, ollama, localai, slang, llamacpp

- [x] better more inbuilt mcps. mcp tools from leading providers presets completions.
  - [x] Management: Atlassian, Notion
  - [x] Documents: Box
  - [x] Design: Canva, figma
  - [x] Cloudflare: multiple like Docs, Workers, Observability, etc
  - [x] Software dev: GitHub, Netlify, Stack Overflow, Vercel, Hugging Face
  - [x] Jobs: Indeed
  - [x] Search: Exa, Brave, BGPT
  - [x] Google: Google Big Query, Google Compute Engine, Google GKE , Google Maps, [Other MCP servers](https://github.com/google/mcp), gmail, calender
  - [x] MS: teams, 365
  - [x] Slack
  - [x] Zoom

- [x] better simple search inside dropdown selectors for context and presets
- [x] enhance the file name detection when we are using tool calls and also when we have openai style patch out rather than unified diff.
- [x] llmtools: git tools, fetch webpage to md
- [x] an attachment/tool and apply diff to code preset will be good. simple template and tool
  - [x] this is not needed as of now as if diffs come in they are automatically detected and apply is presented and attachments and tools can be added custom way anycase.

- [x] Doc stores/vector stores connections. No need - MCPs serve this well.
- [x] inline math seems to have regressed somewhere to not rendering.
- [x] github pr review preset. Not doing this as of now. Reasoning:
  - [x] a github pr review flow is so that a user can review someone else's PR, not self (self reviews would be better done on local code rather than github pr).
  - [x] Reviewing someone else's code means providing them with a review feedback.
  - [x] this cannot be done unless llms generate a structured review and we attach a analyze LLM output and then submit to github style flow.
  - [x] this is possible today as LLM generates a tool call and then we attach a UI for it. In MCP world this is better handled as a MCP app extension attached to a tool.
  - [x] github has few MCP apps, today. no point in entering this area myself for now.

- [x] MCP flows review and harden and more automatic in places where it is a bit jerky today.
- [x] there is a significant slowdown during streaming now.

- [x] skill page perf is bad as of now
- [x] remove tool http support.
- [x] calling "initialize": sending "initialize": rejected by transport: authorization server does not advertise RFC 9207 iss parameter support but iss was received in the authorization response authorization server does not advertise RFC 9207 iss parameter support but iss was received in the authorization response
- [x] "local host not ready yet" display in the mcp authz modal.
- [x] there is some workspace specific metadata extension and mcp extensions added. need to verify what they are and how.
- [x] assistant preset to agent migration
- [x] pull artifactstore into main

- [x] in go 1.27 here is some issue related to double escaped strings. you need to clean json first and then decode actually. need to debug deeply
- [x] in diff ui, when there is streaming ongoing the diffs in previous message say need info and dont resolve paths or apply.
- [x] if a new file creation is there in diff of multi files it doesnt work.
- [x] the modal has bugs when multi file things are done. mostly some files are nto shown at all. some files which are shown may or may not be dry run. the error in file is displayed at top and nto near dry run or same file. apply file similalry at top is problematic in message.
- [x] loading skills and mcps etc take a lot of time. may be a short circuit path that can actually compile and validate and keep things at compile time itself is needed?
- [x] no user message skills available??
- [x] system prompts didnt seem to get loaded, shows "no system instruction sources"
- [x] copy button in different tab seems to lag when there is some other streaming etc going on. there is a large paint ongoing which may give a lag feeling. may look at it sometime later.
- [x] base agent is not loaded. there is no agent at start.
- [x] submit error button is there even if there is no run done yet for tool call chip.

- [x] mcps that are not really configured are shown. we should not do such thing. only configured and connect pending things should be shown. other can be just a small line saying, configuration pending manage from managements page.
- [x] mcp chip in messages is taller than others. why it uses different chip i dont know. also some ids etc that are internal are used in ui
- [x] mcp servers not loaded still in management page
- [x] mcp oauth thing says no configuration client method sent in initialize.
- [x] in thinking send in inference, make sure that the first message sent doesnt have encrypted thinking or any such input. same for tool output.

- [x] check similar any json raw strings needed double decode in go 1.27.
- [x] reading scrolling tables inside md is problematic. try to build a word wrap and a zoom out with wordwrap, option to enable disable it and then full screen zoom for it. like mermaid zoom i.e show some icon for zooming over a hover and on click it can open as modal. in line we can show wordwrapped.
- [x] diffs inside a largish convo is sometimes showing blank ui in between when we scroll. sometimes with diffs i.e even in stable state (no streaming) but long enough conversation, we get large cpu usage. in streaming scrolling is worse.
- [x] modelpresets to artifactstore
- [x] settings as title bar item and not sidebar. authkeys in Models page only.

- [x] a folder selection/input an be given in context bar to say that your current work folder is so and so, so that any claude.md or skills or anything can be selected and auto injected as a "Starter recipe"

- [x] Workflow sharing: easier add via some files/schemas etc. Assistant presets, Model presets, Skills, MCPs, Prompt templates etc.
  - [x] easier preset import bundles and flows. e.g: just import a preset bundle that has assistant, models, prompts etc.
    - [x] may be as a json import bundle or jsonc format
    - [x] better thing is to establish a jsonschema format for each thing, and then ship corresponding json as individual outputs.

- [x] diff now has inspect path and then review again. we want Review first and then on that click review should already be done. should not cause perf regression.
- [x] in case where manually path is entered, even if we put the target, the review doesn't work.
- [x] need font mono in header things properly
- [x] attachments should have search too
- [x] ui consistency in all composer controls
- [x] hold next automation batch will be good to be inside the editor only with tool tip at max.
- [x] see if there are any other floating things anyplace in ui.
- [x] directory chip: two borders are there side by side if there is nothing removed yet. also remove folder should be someplace else.
- [x] need counts for attachments
- [x] times on resp etc will be good i.e we should show timings of one round trip that happened. mostly in the footer someplace. just assistant round trip time would be good.
- [x] title rename is not working in ui i.e if i press edit button on title and rename then i do not get any change anyhwere. there is no backend error
- [x] plate doc has weird behavior with cursor. sometimes it goes up and sometimes it doesn't, this is when we use arrows etc and there is already a multi line input. this looks like happening during streaming in other tab most probably. may be normally too, but streaming is confirmed issue.
- [x] if i say cancel a request i.e from stop button, it comes as context cancelled now and not actual error like before. also text or thinking that was streamed is not retained in ui and it shows full assistant replaced with context cancelled. we need to show actual error as appended text with italics and some color error to the bottom of any already streamed thinking or content. that shoudl not go away until user actually closes it. in the backend the streamed one should be retained until either user edits a previous message and sends so we start a new chain or let the partial response be there as empty on error.
- [x] add as code in md, output format skill too
- [x] need a skill that says dont use the dont do this do that, and advise with mouthful of words language without solution.
- [x] docs clean
- [x] after a cancellation backend keeps the run, but frontend projects it twice even if there is a new run.
- [x] skill selection shows some arbitrary thing rather than skill name. same checks needed for mcps etc. need skill view dropdown type things also. may be better to do a details modal views like agents in the dropdowns.
- [x] tools dont seem to be loaded from agent. template doesnt go into composer it seems.
- [x] verify tool and template population and override
- [x] as of now in agent declarations we show the md body of skill, but it should ideally show the actual md source i.e frontmatter and everything.
- [x] all skills and other artifacts should always have a copy/export button across the board. this reinforces our artifact driven operation model celanly. the artifacts should be rendered uniformly across the board as a copy/export text which is lazy loaded when someone clicks show or export or copy. may be each artifact domains minimal renderer can be inside that folder and then used everwher as needed. liek skill inlien renders can be in app/skills and then used in skill, composer, agent, workspace etc. focus shoudl be to create proper common components in proper palces and then use it uniformly.
- [x] management ui should be uniform with minimal overrides and ideally consumers shoudl be uniformized to use simialr things rather than doing their own things.
- [x] template args are not rendered for some reason now in template modal. also the modal doesnt show the actual template with placeholders etc.
- [x] code delivery skill should enforce ownership cost sensitivity and max parallelism properly.
- [x] when streaming diff apply paths are not populated.
- [x] add a default agent selection preference and a default workspace one
- [x] verify new management ui in all pages
- [x] diff styling needs a bit of red in blocked things. collapsed target picker.
- [x] add outputschema to llmtools go and then plug it end to end.
- [x] there is a session refresh error even if content did not change.
- [x] skill tools should mention that resource and scripts only from fodler will be run using that tool.
- [x] message chips are still backend concept heavy. need cleaning. verify now.

- [x] verify diff applicability in streaming

- [x] tools seem to be attached even if i have removed them in session. also remove session overrides does nothing for agent tools.
- [x] add text when a tool call or output is pending doesnt seem to work. this happens before a active tool call run is not done i.e composer has tool call.
- [x] attachments that are not present have started to show that these are not there. may want to show that these are not there and do we want to continue.
- [x] topology minor changes reallocates artifactids.

- [x] tool results are not visible in assistant message
- [x] need the composer to collapse as needed or auto when reading or some better ux.
- [x] apply all diffs in convo is also needed in some way.
- [x] anthropic released sdk v2 - temperature is not there in sdk, most probably cannot use current api version with new sdk.

- [x] the compose button populates old message?? why?? edit shoudl popualte the edited message but compose shoudl start liek a new request in the convo?
- [x] the tooltip says captured attachment and not attachment name i.e path.
- [x] search doesnt work on path and partial thing i.e it is not ranked like before. as of now it is jsut on some name only i think.
- [x] search seems to have a refresh even if a new conversation has not been added and it is jsut saved from previous.

- [x] after diff fixes looks like target paths are not being populated form the convo now. for attachments etc and in diff there will be relative paths only we need to match those paths properly in attachments and give while making sure add paths are taken care of. currently some regex also comes there. no paths like with some regex etc shoudl be there. only proper paths that were there in convo and relative to the dirs in those paths a new path added in those fodlers are allowed and shoudl be absolute paths only. so lets say i have attachments 100 and then the llm outputs diffs with elative paths of those attachmetns with removign root of dir, then we shoudl be able to populate paths properly as target and use then when doing review all etc.

- [x] deepseek has only high and xhigh in openrouter, recheck. thereis low, high, max.
- [x] deepseek outputs a lot of thinking tokes, mostly the summary is detailed as of now. better convert it to concise or something. deepskeek can either exclude or include all. no in between. left as is.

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

- [x] redundant pause, there is workflow scheduling pause and some other pause. there shoudl be only one pause i think which is pause autosubmit? may be if one implies other then we shoudl remove the other. there is zap and pause and non zap etc. should see their roles and then decide.
- [x] approve and run is there, but fast forward doesnt seem to approve once and exec and submit all at once still. i saw some approve nad once in chip and then manually had to approve the modal again. also there is a jerky delay between modal opening etc.
- [x] there seems to be some chat icon somewhere someplace. why??
- [x] chips are not stable. liek when i click run in web search chip, then the chip goes away first then the mdoal opens, then when approved that chip is gone, then the result appears. seems liek slowish and more importantly lossy process.
- [x] scroll eats a lot of processor and gpu still.

- [x] ui jank
  - [x] after send of user message, composer closes temporarily
  - [x] then it opens with some message as pending actions or waiting for actions etc
  - [x] then a assistant bubble flashes
  - [x] then composer stays open only

- [x] commonization
  - [x] integrate session owner thing in chats
  - [x] remove sidebar and do a nav
  - [x] session search with owner type etc shoudl be common
  - [x] the composer and other open close sliders should have a common frame. where we say that it is left or right or bottom and then the opener i.e fast forward chevron type cna be in center for bottomm and top for side ones. and then these can have actions on left, right top bottom etc this wil lbe used in diagrammer too.
  - [x] how to get details component for apps is a question mark still.
  - [x] move remaining components in mcp workspaces workflows agents and tools to common
  - [x] the model name and level thing should be as a hovertip near composer sleeve tab. for bottom it can be on top and for side it can be sit below it (soem other tip i think that consumer wil provide as needed).

- [x] when my workspace was unavailable due to fs full issue (and the repo moved elsewhere), a simple skills refresh and hydration errored saying fs was unavialble and then keep erroring. i had to manually create the said dir and then the refresh worked. and still the dir was popualted again. see how to make it more robust.
- [x] project source id and health and adapt to artifacts.
- [x] the tool tip is there for a while and then goes away near sleeve. also lots of status seem not to be projected properly liek waiting etc based on events. it seems to be based on messages ratehr than
- [x] there is a buffer full " operation="runtime event subscriber" message="runtime event subscriber buffer is full; subscriber was disconnected" " thing that comes in backend as of now. see how and why.

- [x] the sleeve tabs pullers of all panels should overlap with content of other things (optionally as per user req) same with side actions.

- [x] diagrammer added some deps and additional katex mostly. see vite build optimizations etc.
  - [x] look at backend integration, default workflow selection etc.

- [x] digrammer ui
  - [x] the actions should be below that sleeve tab and not in panel
  - [x] the code mermaid badge etc as header is not good. it cna be some small neutral/faint thing inside the editor as a in editor header of sort, or not be there at all
  - [x] both panels should be same size.
  - [x] send full is somehow inside editor. it should be inside the history option or in that line.
  - [x] model and reasoning etc should be right most after mermaid.
  - [x] there is a slight line now between tab pullers etc and the sleeve.
  - [x] the pulers width/height needs to reduce a bit
  - [x] empty code mirror or versions should result in them being closed. a new entry should open version and code.
  - [x] the version selection in version copy should be a checkbox visible so user knows where to click. as of now it is the blue dot there but how to guess the click area is unknown.
  - [x] when i do mermaid diagrams i see hta some nodes are not clickable liek in pie chart i dont see anythng clickable. also seems like clicking ocne and then trying to click same thing again doesnt work out i.e it doesnt click. also when clicking a node it doesnt really jump on line
