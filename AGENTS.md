# wigley-ai-gui

**Contents**

- **Intent** — what every change is judged by: everything a plugin, every action a command, everything drawn through a layout, everything hot reloads, macOS and Windows now,
  any agent harness or model later, one user and no backwards compatibility.
- **Architecture** — build every change for extensibility with `wigley:codebase-design`; the core and its plugins, the
  layers, the relay and agent sessions, and where a new plugin, registration, shell area, mode, session tab, key, event, setting,
  user config file, theme, plugin data, layout, agent harness, session control, agent form type, MCP tool or
  third-party tool goes, and the layer check.
- **Review** — every review recommendation taken without a form round, by the rule `WigleyRepos.md` holds.
- **README, changelog and boundary** — the README and changelog kept true on every change, the version heading on
  landing, and the names no app code may hold.
- **Running and testing** — the stable and dev apps side by side, `npm run install-app` and the app icon, the restart, Node
  version, the self-test and the drive run the agent may start any time, and the checks only a real keyboard proves.
- **Dev quirks** — the startup reload, a session's stale forms schema, and the login shell's PATH and SSH_AUTH_SOCK.

UI work — a view, its CSS, a theme, a primitive, a layout or a key — reads `DESIGN.md` first: it is the standard
every view follows, and it says where a new value or primitive goes. A new or moved key also reads `docs/keymap.md`,
the rule for which key an action takes.

A user's request to change how the app looks or behaves goes into the repo's built-in `default` layout (and the
contract or kit part when the look needs one), because the user is the app's only user and wants every change in the
shipped app. Both apps read each `default`'s `layout.js` and `layout.css` live from the repo clone, so the edit shows
at once with no rebuild; CSS for parts the app draws itself still ships only with a rebuild. A user layout in
`~/.config/wigley-ai-gui/layouts/<owner>/<name>/` is written only when the user asks for one. `settings.json` can
still pick a user layout for an owner (`"<plugin>": { "layout": "<name>" }`, or the core `shell.layout`), which hides
a `default` change from the user's screen: check it before the change, apply the change to that layout too, and name
it in the report.

An Electron app (Forge 8, Vite, TypeScript) growing into a vim-first GUI over the wigley harness: CodeMirror 6 with
vim, app-owned Cmd keys and a global summon shortcut. Its live jobs: it is the only client of the `auri`
tools, receiving agents' review rounds, feature primers and audio pickers and showing each in a popup
over its agent session's tabs for the user to answer; and it
browses and edits every agent doc on the machine through the docs index, as a wiki over the user's own pages and as a tree of all of them (`docs_index.py`, in the app's agent plugin at `agent-plugin/scripts/docs-index/`,
whose README states the index schema). It also starts Claude Code sessions itself and
chats with them in each session's Chat tab, a round from that session sliding up over the chat in a popup that hides and shows
(`docs/features/agent-chat/design.md`, `docs/features/session-popups/design.md`).

## Intent

The user builds on this app indefinitely, as a base to grow in any direction, and expects to swap any third-party
tool, change how a feature works, or add one, as a local edit. Every change is judged by how well it serves these
goals; a change that closes one off is redesigned, and an existing gap found while working is raised with the user:

- **Everything is a plugin, and everything is hookable.** The core supplies the shell, events, commands and keys,
  settings, themes and services, and nothing else. Every layout, view, event and behaviour, the core's own included,
  is something a plugin can hook into, extend or replace, and a built-in plugin has no more reach than one loaded
  from a user folder would. A closed list, switch or union that a new plugin would have to edit is an extension
  point waiting to become a registration.
- **Every action is a command, shared state is published.** Every user action runs as a command, and every state
  change another plugin reads or a page reload keeps is published as an event or slot typed in its `contract.ts`, or
  held by its own main part behind its channel (forms' and primer's rounds, notes' drafts), so a plugin can hook, bind
  or read what the app itself does. A view's private draw state stays in the view. Drags and
  focus guards stay plain listeners, and a layout wanting something else writes its own listener knowingly.
- **Everything draws through a layout.** Every surface — each plugin's views, the overlays and dialogs, the shell
  chrome — draws through a user-editable layout, so any part of the app's look changes by editing a layout file,
  without a rebuild. A new view or surface ships with its layout contract and its `default` layout
  (`docs/features/layouts/design.md`).
- **Every feature has a demo step.** Each built-in plugin registers at least one demo step for what it shows the
  user, through the core `services.demoSteps` registry from its own `page/demo-steps.ts` (and `main/demo-steps.ts`
  for sample data in main), or declares why it has none in its manifest's `demoSkip`. A new feature or a changed
  look lands with its step updated; `npm run selftest -- --plugin demo` fails on a plugin with neither and on a step that throws
  (`docs/features/demo/design.md`).
- **Everything hot reloads.** A changed plugin, layout, theme, keymap or setting applies to the running app without
  a restart and without losing the user's work. So every registration a plugin makes can be undone, and state that
  must outlive a reload is kept where the reload does not reach it. Today settings, keymap, themes and layouts hot
  reload, plugins start and stop live from the `plugins.disabled` switch, and a plugin in the user folder reloads with
  new code on save (A user plugin, below). A built-in's code still needs a rebuild.
- **macOS and Windows, both working now.** A platform-specific need — key binds and their labels, paths, spawning
  processes, file watching, the icon badge, the relay's transport — is an adapter behind a contract, picked in the
  composition root, so adding one is a new adapter and features carry no `process.platform` checks. Login start
  (`LoginStart`, the session host starting at login for scheduled tasks) is one such seam, with a no-op adapter on
  Windows until its follow-up lands.
- **Any agent harness and model.** Claude Code and the ACP adapter (Auri, `wigley-harness`, and any other agent that
  speaks ACP; the ACP adapter is planned in `acp-adapter`, not built yet) sit behind `AgentHarness`, and no knowledge of one harness — its CLI,
  events, session controls, environment variables, model names — lives outside its adapter, so a new harness or
  model is a new adapter folder.
- **One user, no backwards compatibility.** The user is the app's only user and updates the app and
  wigley-ai-marketplace together. A change replaces a shape in place, with no migration, fallback or version
  shim: a contract, a config or data file the app writes, the docs index schema. A shape both folders read changes in
  both in the same piece of work.

## Architecture

Every change is designed with `wigley:codebase-design`, loaded before writing code: deep
modules behind small interfaces in `src/contracts/`, each third-party library behind one adapter, and wiring only in a
composition root.

The app is a **core** and its **plugins**, as in Neovim or VS Code. The core supplies the shell's areas and
modes, the command and key engine, settings, themes, the Bridge and services; every feature is a plugin, built-ins included, and
reaches the app only through the plugin API, so a new tool has the same reach as anything already built.

```
agent-plugin/    the `auri` agent plugin, passed to Claude Code with `--plugin-dir` and listed in
                 `.claude-plugin/marketplace.json`; its `rules/` folder holds the pinned manager
                 rules (`manager.md`, `worker-of-manager.md`) the managers plugin reads, and `manager-reference/`, the
                 files a manager reads on the triggers `manager.md`'s table names; its `scripts/` hold the hook
                 scripts, among them the Stop hooks `route-gate/` (managers' route gate), `hold-reminder/` (managers' hold
                 reminder), `completion-check/` (managers' completion check) and `stale-list-gate/` (workflow's
                 stale-list gate), each asking its plugin's hook handler
src/contracts/   interfaces and records crossing a seam, the plugin API among them (`active-time.ts`: the `ActiveTime`
                 record of a clock that counts only while something runs; `state.ts`: the `SlotKey` records, writers and
                 readers behind `api.state`, with `JsonSafe`; `core-state.ts`: the core's own slots;
                 `plugin-catalog.ts`: `CatalogEntry`, `PluginSource`, the user side's `WatchedPluginSource` and the
                 `PluginCatalog` the host, the plugin switch and the config read;
                 `list-picker.ts`: the shared list picker's contract behind `services.picker`; `system-stats.ts`: the
                 `SystemStats` service behind `services.systemStats` and its raw sample; `process-inspector.ts`: the `ProcessInspector` behind `services.processInspector`, what one process waits on, null on an OS with no adapter, in the self-test and in a drive run with fake system stats; `pull-requests.ts`: the `PullRequests` service behind `services.pullRequests`; `screen-capture.ts`: the
                 `ScreenCapture` service behind `services.screenCapture`, the windows the OS can stream; `demo.ts`: the demo's step records — `DemoStep` and `DemoMainStep`, the `DemoStepRegistry` behind `services.demoSteps`, `DEMO_SECTIONS` in run order, `DEMO_HARNESS_ID` and `DEMO_PROFILE`; `terminals.ts`: the `TerminalHost` behind main `services.terminals`, a session's shells; `pty.ts`: the pty spawn the session host's terminal table runs over; `terminal-emulator.ts`: the `TerminalEmulator` behind page `services.terminals`, which makes a terminal screen); imports nothing
src/config/      core commands and scopes, default settings, the core token registry and the built-in
                 themes  → read only by main
src/shared/      implementation both processes use (CommandRegistry, the plugin host, manifest merging, the event bus,
                 theme variables, `plugin-url.ts`: the `wigley-plugin:` URLs of a user plugin's files and the path each
                 serves from, `errorText`, `formatTokens` (`182k`), the fake agent harness, `fake-login-start.ts`: the
                 login start's test double, `fake-terminal-host.ts`: the `TerminalHost`'s double, the self-test's shells and a drive run's unless started with `--terminals live`, `keep-tail.ts`: `keepTail`, the cut of a shell's replay the host, the fake host and terminal main share, `permission-cap.ts`: `capPermission`, which lowers a permission control to a cap over a harness's order, `fake-fuzzy-matcher.test-support.ts`: the fuzzy matcher's test double, `active-time.ts`: the functions over an `ActiveTime`,
                 `platform.ts`: one builder of the `Platform` record per OS,
                 `program-lookup.ts`: the PATH × PATHEXT program search and the `cmd.exe` quoting of a `.cmd` start
                 (pure, so both OSes' rules are tested anywhere),
                 `bash-command.ts`: `bashCommandOf`, a Bash call input's command, which chat, live-view and checks read,
                 `command-match.ts`: `matchCommand` and `matchAllCommands`, a Bash line's segments that run a command pattern, each with its words, its positionals (the words past the program, assignments and flags aside), the folder a `cd` before it chose (`cdUnreadable` when that `cd` cannot be read, as `cd "$X"`, so a check run records nothing), the project path and whether the line's exit code speaks for it (live-view's playtest signal and checks' check runs read it); `( )` and `{ }` end a segment, a `cd` inside a subshell stops at its `)` and one inside a group carries on, and an unquoted `#` at a word's start comments out the rest of the line,
                 `carried-text.ts`: the marker lines of the text a restart carries into its new conversation, and the functions that cut it from drawn entries and titles,
                 `latest-usage.ts`: `withAgentEvent`, each host session's last main usage, which auto-compact and own-restart fold,
                 `command-pattern.ts`: `commandPatternOf` and `isFlag`, the field checks of a manifest's `CommandPattern` that the checks and live-view readers share,
                 `final-result.ts`: `finalResultRefusal`, `finalResultFields` and `resultStatusOf`, the labelled lines of a worker's final result and its status word, which mailbox's refusal and managers' result cards and completion check read,
                 `sequence-matcher.ts`: `matchSequences`, Python difflib's SequenceMatcher with no junk (opcodes and ratio), so the findings card marks an exact edit's changed words as the factory report does,
                 `within-deadline.ts`: `withinDeadline` and `TIMED_OUT`, a promise raced against a deadline, which the stop gate and the stop reports' facts wait use,
                 `path-glob.ts`: `matchesGlob`, a repo-relative path against a `*`, `?` and `**` glob (checks' `paths` and `testFiles`, and the board's `claimCoversPath`),
                 `clock-text.ts`: `clockTime` (`HH:MM`), `monthDayText`, `dayText` (`Today`, `Yesterday` or the month and day) and `rootLabel` (a clone's folder name, which the stop gate's reasons and a stop event's lines use),
                 `tool-summary.ts`: `toolSummary`, a tool call's one-line summary, which claude-code and the fake
                 harness build,
                 `harness-folders.ts`: each registered profile's harness folders and plugin installs,
                 `sample-plugin.ts`: `SAMPLE_PLUGIN_NAME` and `sampleQualified`, the one name the sample workflows,
                 the fake harness, the sample self-tests and the previews qualify their skills and agents under,
                 `command-args.ts`: `checkCommandArg`, which checks a run's argument against its manifest declaration,
                 `command-router.ts`: the run and intercept chain each process builds its commands on, over
                 `command-registry.ts`, which holds `onDidRun`,
                 `runtime-commands.ts`: the commands and binds parts add while they run, as each process's catalog, and a
                 part's `commands.onDidRun`,
                 `keys-for.ts`: the keys that run a command, as help and hints read them,
                 `demo-step-registry.ts`: `createDemoStepRegistry`, the one registry behind `services.demoSteps`, and `pluginDemoSteps`, one plugin's view of it, which refuses a step id outside `<plugin id>.`, `harness-profiles.ts`: `registeredProfiles` and `listedHarnesses`, which drops each `unlisted` harness for a reader that offers or polls profiles)
  plugin-catalog/ `validateManifest` and the manifest JSON Schema: the checks a user plugin's manifest meets at load →
                 pure, no I/O
  state/         `slot-store.ts`: the slot store main's holder, the page mirror and the plugin harness share
  layouts/       the layout registry behind the core LayoutService (main side)
  layout-url.ts  the `wigley-layout:` URLs that serve layout files to the page
  visual-url.ts  the `wigley-visual:` URLs that serve a visual's document by its source hash, and a local image or
                 video by its absolute path (`localMediaOf`, `localMediaPathOf`)
  page-block.ts  which html blocks name a page file instead of holding the page (`pagePathOf`), and a value's text with
                 each such path swapped for a copy's (`withPageCopies`) → pure, over `fences.ts`, the fence line reader
  page-file.ts   `readPageFile`, the one place the app opens a page file an html block names → through `services.files`;
                 `docs/features/visuals/design.md`
  visual-messages.ts the messages between a visual's frame and the page: theme in, height and `Esc` out
  sample-visuals.ts the sample UI mockup and flowchart the fake harness's `fake: visual` reply and the chat layout
                 preview draw
  file-url.ts    what `layout-url.ts` and `data-url.ts` share: per-segment encoding, scheme and revision checks,
                 and per-segment decoding that refuses an encoded `/`
  hosted-agent/  (planned in `acp-adapter`, not built yet) what every harness adapter over the session host shares: the pending pipe, the pipe forwarder, the
                 hosted-session shell with its permission waiting map, the attach skeleton, the fold effect types and
                 replay assembler, and the busy-refusal text manager controls match → main-side only, no electron
                 import; `docs/features/acp-adapter/design.md` § Shared hosted-session parts
  agent-forms/   the agent form lifecycle every agent form type shares (forms' rounds, the primer, the audio
                 picker): the service with
                 its per-session open forms (every call of a session the wake can wake, `AgentFormWake.canWake`, returns at once and its form stays open beside the rest; any other session's calls wait), deadline, re-attach and hand-back, its optional auto-answer
                 (`AgentFormAutoAnswer`: while `isOn` holds for a session, an open call shows no form and saves and
                 returns the type's own answers at once, the file marked `auto_answered`; answers the user gave come
                 first — a re-send of the form still unfinished in the window waits on it, a finished form no reply
                 has carried is returned or handed back as usual, and a re-send of the form the user last submitted
                 gets those answers again), the wake (a form the user finishes
                 while no call waits on it sends its session a message naming the collect tool, through the
                 `AgentFormWake` the service is handed: chat's `sendForReview` for a session chat owns, which is
                 also the session `canWake` answers true for, nothing for any other), the submit message (a type's `submitMessage`, given an `AgentFormSubmitContext` with the
                 session's ids and every other saved form, made only while a call waits: forms' `Approved in form:`
                 lines and its settle-audit line, sent
                 through the wake's `sendBeforeAnswers`, chat's `sendIntoTurn`, into the running turn; the calls
                 return once the agent queued it or after `MESSAGE_QUEUE_TIMEOUT_MS`, and the
                 payload says whether it was posted; with no call waiting the wake carries the message instead, and a turn that takes the message in after the queue timeout, through the wake or through `sendIntoTurn` while a call waits, still marks it posted, even when the session has since ended; the type's
                 `submitMessageSent` then gives fields to merge into the file, forms' `settle_audit_posted` once
                 the agent queued its line), a type's own fields (`openFields` as a new form opens,
                 `shownForm` to show the form from them, the page files its html blocks name (`form-pages.ts`: copied
                 into the saved forms' `pages` folder as the form is sent, with pictures of a look's, the window's form naming the copies), `fieldsAfterSave` on each save; `SavedAgentForm.fields`,
                 kept at the saved file's top level by `savedFormJson`), the service's `log` and `clock` deps
                 (`log` required when the type has any hook, `clock` when it has `fieldsAfterSave` or
                 `submitMessageSent`), the detach at an app quit (forms' and primer's `quit` stop: no waiting call is
                 answered and no form closes, so the relay holds each call and sends it to the next app run), the reopen
                 after a restart (`afterLoad`: once the saved forms are read and chat's and the presenter routes'
                 loads settle, and chat's `settled` for the session's row and its presenter's (`createRestartGate` in
                 `restart-gate.ts`; `open` and `collect` wait only for the loads), every open form of a session the wake can wake reopens by itself, oldest first,
                 passing over one that was sent again; a form a review passed, or one the user already saw (`shown_to_user`), is shown rather than held again, and
                 answers a review held (`answers_held_at`) are held again, or submitted when no route holds them now;
                 a session the wake cannot wake reopens only as its re-sent call runs),
                 the saved-form folder and memory stores,
                 the routing seam (`AgentFormRouting`: a form's owning session, `ownerSessionId` and `ownerLabel`,
                 split from its presenting session, the popup's `sessionId`; a route shows the form in another
                 session, or holds it there for review, and can hold the user's submit there too; `AgentFormHolds`
                 presents or finishes a held form, sends it back as a `rework` end carrying the type's opaque
                 rework, and releases or returns held answers; a route change moves held
                 and shown forms to the new route), `presenter-routing.ts` (`presenterRouting`: that seam over
                 sessions' presenter routes, shared by forms, the primer and the audio picker),
                 `form-owner.ts` (the one rule of which row owns a form: its current or a past conversation id made it, and no
                 other open row that made it holds that id),
                 the channel and scripted presenters, the MCP tool session, the drive actions that open a
                 form type's forms in a drive run's sessions, and the layout preview helper
                 (`agent-form-preview.ts`: a form type's sample in a session of its own, its form asked again and a
                 draft waited on; forms and the primer build their previews on it), and the demo helper (`demo-form.ts`: `openSampleForm`, a step's sample form in a demo session, over the type's memory service, so it saves no form and wakes no session) → main-side only
  paths/         the POSIX and Windows adapters behind `Paths`, picked by each composition root
  local-channel/ the local channel transport: a Unix socket on macOS, a named pipe on Windows, its path and its
                 newline-JSON framing; the sessions plugin's relay and the session host share it → main-side only,
                 no electron import
  followups/     the follow-up file module: parses a features home's follow-ups file into items (title, one line,
                 tags, body, line span, done) and turns a create, edit, tag change or delete into the file's new
                 text, in the file's own shape (triage.md § The project's follow-ups in wigley-ai-marketplace) →
                 pure, no I/O; Backlog and Docs' create dialog both write follow-ups through it
  image-types.ts the image media types the app attaches and pastes (chat and notes share it), the 5 MB base64 cap `MAX_IMAGE_BASE64`, and the helpers `extensionOf`, `base64LengthOf` and `base64Of`
  shrink-image.ts `shrinkToFit`: steps an image over the 5 MB cap down until it fits, through an `ImageEncoder` (the page's canvas adapter, or main's `services.images`)
  page/          page-only DOM builders plugins share: the paste and drop helpers (`file-drop/`: the text-paste rule, the file chip pattern, the canvas adapter behind `ImageEncoder`), the layout host
                 (`layout-host/`: showing layouts, the pick chain, drawing a part, rollback, chrome strips (`chrome-strip.ts`:
                 a slot drawn again on a changed input or pick, and its `is-no-target` marks), `BaseKit` (the kit every
                 owner's kit extends, with the shared `icon`, `chevron`, `edge`, `rowTrailing`, `meter`, `sparkline`, `duration`, `state` and
                 `findingCard`, the findings card every factory or hill-climb view draws a finding with, and Chat's `stepLine`, `toolRow` and `stepCount`, with the read-only forms `questionCard` (`ui/step-line.ts`, `ui/tool-row.ts`, `ui/question-card.ts`), which Chat's default layout and the Labels conversation draw through, and `memoryReviewCard` (`ui/memory-review-card.ts`), the Memory Review card that the forms kind and the Factory tab both draw through) and
                 `ownerBaseKitDeps` (the deps an owner's base kit is built from), the markdown mount
                 (`markdown-mount.ts`: draws markdown into an element, hydrates each registered fence's placeholder
                 through its contribution, reuses a mounted fence view while its language, closed flag and source are unchanged,
                 disposes the rest, and puts a copy button in each plain code block, whose click the core's
                 `src/renderer/code-copy-commands.ts` turns into `core.copyCode`; `kit.markdown` and the docs view draw through it), `fake-visual-frames.ts` (the visual
                 frames fake plugin tests open visuals through), `fake-terminal-emulator.ts` (the `TerminalEmulator`'s test double), `layout-parts.ts`
                 (`createLayoutParts`: an owner's shown layouts and its draws, kept by slot), `app-slot.ts` (where an
                 app element sits in a part), `read-layout-module.ts` (`readLayoutParts` and `requireLayoutParts`, the
                 reader skeleton), `test-layouts.ts` (the test helpers owners share),
                 `fake-layout-state.test-support.ts` (`noLayoutState`, the `kit.state` of a kit under test that reads no slot) and
                 `fake-kit-commands.test-support.ts` (`fakeKitCommandsOf`, the commands of a kit under test, each run going to a fake)), the reducer store, autosave,
                 editor boxes, the confirm prompt, the session form popup helper, the session form status line, the
                 session form lifecycle (the open forms' reducer, the close guard, send and close from main, the page
                 events queue), and the page place slots' helpers (`place-slot.ts`: `placeWrites`, which drops a write
                 equal to the last, and `pruneKeys`, which deletes the keys of rows or forms that ended while no page
                 ran, called once the restore window settles;
                 `page-hide.ts`: `onPageHide`, which hears the page's teardown; `session-form-places.ts`: the
                 place follow, restore and prune that forms and the primer share), and the demo stages' waits (`demo-form-wait.ts`: `showDemoForm`, the wait for a demo session's sample form to become active; `demo-start-prompt.ts`: `demoStartPrompt`, a stage's hold on chat's start prompt)
                 → imported only by src/renderer and plugins' page/ parts
    pane-tree/   the pane tree: panes as leaves of nested splits, kept as proportions (`pane-tree.ts`: split, close,
                 the pane toward a direction, focus, swap and nudge → pure), and its view (`pane-tree-view.ts`: a slot
                 per pane its owner fills, drag handles, the focused border, the outer focus and resize targets); a
                 leaf is an id string, so it knows nothing of sessions; Sessions mode is its owner
    ui/          the design primitives `DESIGN.md` lists, each a builder with its CSS beside it; `icon.ts` is the only
                 module naming the Codicons font
src/main/        core main process; main.ts is its composition root
  plugin-catalog/ the plugin catalog: the one live list of plugins over a built-in source and a user-folder source (a
                 load copies a user plugin to a revision folder and imports it by file URL through `import-module.ts`,
                 main's one dynamic import), and `plugin-types.ts`, which writes the contract types to
                 `plugins/_types/`
  plugins/       the main-side plugin API: per-plugin channel routing and services; `plugin-switch.ts`: the live
                 switch over `plugins.disabled` and the catalog; `applied-plugins.ts`: the applied disabled list, the plugins whose
                 parts do not run, which the served config carries as `plugins.disabled`
  page-parts.ts  asks the page's plugin host to stop, start or check its parts, over `bridge:plugin-parts`
  quit-wait.ts   the quit's hold in every mode and its `quit is waiting on …` log
  state/         the slot holder (`slot-holder.ts`): every slot's value, page-owned ones included, in main's memory, each
                 change numbered for the page mirror; `slot-pushes.ts` groups the pushes of one synchronous run;
                 `window-focus-slot.ts` writes `core.windowFocused`
  runtime-wiring.ts the runtime commands' wiring: each process's catalog slot merged into the served config, the
                 command router's remote hop to the page
  page-commands.ts runs a page command from main and resolves when the page says it settled
  config/        the ConfigStore: watches the user config folder, layers settings, keymap and themes over the
                 defaults, and tells its listeners each new config, which main.ts pushes to the page; and the
                 userConfig service, which reads and writes the user's `settings.json` and `keymap.json` layers
                 through the ConfigStore's own checks
  themes/        theme loader: parses a theme by the token registry and resolves `extends`
  ui-state/      the uiState file: app-written view state (`ui-state.json`) in the app instance's user data folder
  alerts/        the icon badge behind Alerts: the Dock badge on macOS, a taskbar overlay dot on Windows, none on
                 Linux; the badge sums the open counts each source sets. The app raises no system notification: a
                 finished turn or an open form marks its session's row instead
  images/        Electron's nativeImage behind ImageEncoder: re-encodes an image smaller, as PNG or JPEG only
  visual-pictures/ draws a visual to a PNG in a hidden window, behind VisualPictures
  process-inspector/ the macOS adapter behind ProcessInspector (`lsof`,
                 `sample`, `ps`, `find`), each parser a pure function over a command's text;
                 `docs/features/background-waits/design.md`
  system-stats/  the macOS and Windows adapters behind SystemStats, each reading the OS's own commands (`ps`, `vm_stat`,
                 `ioreg`, `netstat`; CIM and performance counters on Windows) and Node's `os.cpus()` into one raw
                 sample of cumulative counters, each parser a pure function over a command's text;
                 `docs/features/system-stats/design.md`
  screen-capture/ the adapters behind ScreenCapture: `screen-capture.ts` (the service over an OS window lister and
                 `electron-capture.ts`, Electron's `desktopCapturer` sources, Screen Recording access and its settings
                 pane on macOS), `mac-window-list.ts` and `windows-window-list.ts` (each lists the OS's windows with
                 owner pid and bounds in points: JXA over CoreGraphics; PowerShell over user32 and DWM, per-monitor-DPI
                 aware), `window-rows.ts` (their shared JSON row parser) and `unavailable-screen-capture.ts` (Linux,
                 whose list rejects); `docs/features/live-view/design.md`
  files/         file reads (whole as text or bytes, or the first or last bytes), modified times, atomic writes (a rename
                 EPERM or EBUSY holds is tried again), append, rename, trash, file deletes, folder lists and
                 watching, behind Files; on macOS any watch opening or closing
                 drops other watches' pending events, so each live watch hears `onMissed` and its caller rescans
  processes/     runs a program to its end, killed past an optional timeout, and returns its exit code and output;
                 spawns one with its stdin, stdout and stderr as text, its exit and its kill; or starts one detached,
                 its output appended to a log file when one is given, so it outlives the app's quit, behind
                 ProcessRunner; `resolveProgram` finds a program (`python`, `claude`, `unity`, `intake`, `decision`, `shell`, `carry-over`) from the Platform
                 record's per-OS candidates, `python` from the core `programs.python` setting first; on Windows a bare name is looked up over PATH × PATHEXT and a
                 `.cmd` or `.bat` starts through `cmd.exe /d /s /c` (`src/shared/program-lookup.ts`);
                 `limitRuns` caps how many of a runner's runs go at once (git's runner and gh's runner each hold their own limiter of 4), not its spawns;
                 `requiredStdout` runs a program and returns its stdout, rejecting naming the program when it cannot
                 run, times out or exits non-zero
  session-host/  the app's client of the session host behind SessionHost: connects, starts the host when none
                 answers through `ProcessRunner.startDetached`, drains an older protocol's host, and hands out hosted
                 processes and, beside them, the terminals (`TerminalHost`, a session's shells);
                 `docs/features/session-host/design.md`
  login-start/   the adapters behind LoginStart, which start the session host at login: Electron's `agentService`
                 login item, which `main.ts` uses in the live stable app on macOS; a LaunchAgent file, built and tested
                 but not wired in, for a Mac where the login item does not work; and a no-op for every other platform
                 and run
  git/           git adapter behind Git, over ProcessRunner: a clone's top folder, changed and unpushed paths,
                 upstream and its blobs, fetch and last fetch, a ref's commit and whether one commit is an ancestor of another, a file's text at a commit (`fileAt`), how many commits one ref has past another (`countCommits`) and the files and lines changed between two commits or trees (`diffStat`), a clone's origin repo name, the branch heads on origin that match a pattern (`remoteHeads`) and a commit's subject (`commitSubject`), a clone's worktrees (`worktrees`: each checkout's path, branch and whether it is the main tree) and its shared git folder (`commonDir`), a log over named paths, the commit that first added a text to a file (`firstAdded`), each local and remote-tracking branch with its tip's time (`branches`), the commits on every ref whose message matches a pattern (`commitsMatching`), and the reads a worker's stop facts rest on: a content id of the working tree, untracked files included and a submodule's own edits counted (`worktreeContentId`), the empty tree's sha (`emptyTree`), the merge base of two commits (`mergeBase`), a clone's default remote branch (`defaultRemoteBranch`), the changed files between two commits or trees with renames (`changes`), the lines added over named paths (`addedLines`) and the commits between two refs with whether a remote holds each (`commitsBetween`) → the only place the app runs `git`, except the Backlog self-test's fixture repo (its `init`,
                 `config`, `add` and two commits, run through `services.processes`)
  pull-requests/ the `gh` adapter behind PullRequests: each open, merged or closed pull request of a folder's GitHub
                 repo, or null when `gh` is missing or not logged in, the folder has no GitHub remote, or the run fails
                 or times out; the read covers only the 100 most recently created pull requests → the only
                 place the app runs `gh`
  layouts/       the core LayoutService: one registry per owner over the user config folder's `layouts/`, which writes
                 `kit.d.ts` and each owner's `layout.d.ts` and sends each owner's set of layouts to the page
  data-protocol/ the `wigley-data:` scheme serving each plugin's data folder to the page, the `wigley-layout:`
                 scheme serving the layouts folder, the `wigley-plugin:` scheme serving each user plugin's revision copy, and the `wigley-visual:` scheme serving each visual the page hands
                 over (`visual-documents.ts`: kept in memory by source hash, with its bootstrap script and a no-network
                 CSP header), and each local image or video file a visual or markdown names by absolute path, a
                 video's byte ranges through `local-media.ts`; `window.ts` refuses
                 any frame navigation off that scheme; `docs/features/visuals/design.md`
  drive/         the drive run: the page driver the self-test shares, the commands, their HTTP server, plugins'
                 drive actions and the video recorder, over a `DrivenWindow` → no electron import
src/session-host/ the session host process, its own composition root and build entry: owns every agent process,
                 logs their pipes, ends idle ones while no app is connected, and starts the app's pending runs at
                 their time (`pending-queue.ts`: the persisted pending table, run records, timers and skip rule), and
                 keeps each session's shell (`terminal-table.ts`: the terminal table, its output buffer and its
                 adoption by the next app run)
                 → imports only src/contracts,
                 and src/shared, plus `node-pty/` (the node-pty adapter, the only file that imports `node-pty`;
                 `check-layers.mts` names its own entry); no electron import
src/preload/     exposes only a one-time claim (`bridge-claim.ts`, as `window.wigley.claim()`) that hands the Bridge to the
                 page's first caller
src/renderer/    core page; renderer.ts is its composition root
  shell/         the shell registry, its areas and the default `ShellLayout`, and the modes; `shell-chrome.ts` draws the
                 title bar's context, dev tag and config problems, the activity bar's items, dividers and Pin button,
                 and each toast through the shell's layout (`layouts/`, the `shell.layout` setting)
  plugins/       the page-side plugin API
  state/         the page mirror (`page-state.ts`: main's snapshot, then each push, and the page's own writes sent back)
                 and `core-slots.ts`, which writes `core.mode`, `core.scope` and `core.theme`
  page-restores.ts the page's restore windows behind `api.restores`, one per page load and live start: the tracked
                 restores, and when each window settles (§ A slot)
  xterm/         the xterm.js adapter behind `TerminalEmulator` (`xterm-emulator.ts`; `key-rule.ts`: which keys the
                 screen leaves to the app) → the only `@xterm` import
  key-anchors.ts the anchors: draws a command's keys into an element a view names (§ Key hints); `anchor-wiring.ts`
                 redraws and shows or hides them on a keymap or scope change, and `box-focus.ts` tells whether focus is in
                 a text box
  markdown-it/   markdown adapter behind MarkdownRenderer; it owns the `:::name` block syntax, and blocks register
                 through `addBlock` beside `addFence`   → the only markdown-it import
  visual-frames/ the visual frames service plugins open a visual through: the sandboxed frame on the `wigley-visual:`
                 scheme, the theme posted in on load and on each change, and the height and `Esc` it posts out
  fzf/           fuzzy matcher adapter behind FuzzyMatcher: the `/` filters match with it and keep their order, while
                 the list pickers and the slash completion rank with it. Long free text (a description, a one-line
                 summary, a full path) goes by plain substring (`src/shared/matches-substring.ts`) in a filter that
                 hides rows; a list picker's label tier stays fuzzy over paths, because a picker ranks and name tiers
                 win                                                                                          → the only fzf import
  codemirror-vim/ editor (with fuzzy slash completion) and code-highlight adapters behind EditorHost and CodeHighlighter,
                 and the code colours
                 → the only codemirror, @codemirror, @lezer and @replit import
  fabric/        markup adapter behind MarkupEditor: pen, text, arrow and box drawn over an image, undo and redo,
                 flattened to a PNG                         → the only fabric import
src/plugins/     every plugin, one folder each; manifests.ts lists every built-in manifest, keymap.ts holds
                 every built-in default key, main.ts and page.ts the parts each root starts
  contributions/ manifest.ts, contract.ts (`FeatureReader`, `ContributionsMainExports` with `registerFeature`, `strategies` and `onChanged`, `pickStrategy`, `strategyControlKind`), main/ (reads the `auri.json` at the root of the app's own agent plugin and of every plugin a registered profile installs, watches them, hands each section to the reader the feature registered under its key, and holds a refused section as a config problem, serving that plugin's last good copy in its place), page/ (the `strategy:<feature>` and `strategy-list:workflows` control kinds Settings draws); draws nothing; starts ahead of every feature that reads it; `docs/features/feature-contributions/design.md`
  sessions/      manifest.ts, contract.ts (also the `sessions.rows`, `sessions.selection`, `sessions.active`,
                 `sessions.activity` and `sessions.place` slots, the last holding each session's selected tab, selection
                 count and hidden popups, `followRows`, and the row's `owner`: the plugin a row with no place in the side bar belongs to), session-title.ts (the title rules main and page share), main/ (the
                 session list — rows, their titles and project names (a registered namer's, chat's projects, else the origin repo's), the selected session, written to the `rows` and `selection` slots, tool routing — the
                 `set_session_title` tool, relay, the hook route (`addHookHandler`: a relay hello with a `hook` field is one request and one reply, opening no session), endpoint files, the offline table for the closed app (`offlineEnv`, the relay's offline env; `replayCalls`, the calls the relay logged while the app was closed), `holdConnects` (relay connects wait on a promise), `addStopPass` (a `stop` hook request a pass names is answered `{}`, unasked of its handler; chat passes a row in its note turn), MCP adapter → the only @modelcontextprotocol import,
                 `presenter-routes.ts`: the presenter route (`addPresenterRoute`, `presenterOf`, `onPresenterChanged`,
                 and `holdPresenters`/`presentersReady`, by which a plugin whose route answers only after a load holds
                 back what would ask it too soon, and the handle's `park`, by which a plugin stopping for a quit or a reload leaves its route answering until it is back:
                 which session presents an owning session's forms, whether its agent reviews them, the hooks that
                 add lines to its hand-offs at `before-user`, `after-user` and `turn-end`, and the `sections` the `before-user` hand-off writes, each with a 5 s deadline), `closeRefusal` (asks every
                 close guard and closes nothing), `selftest-nesting-script.ts`: the nested rows' self-test),
                 page/ (Sessions mode: the sidebar, whose rows sit in project groups under Favorites and Recent sections, then
                 the sections other plugins register through `addSection`, each claiming its own rows, at the top
                 (`placement: 'top'`, above Favorites) or after Recent, with rows nested one level under a parent row
                 (`parentOf`, a section's `nestedLine` under each nested row, and a row part's `slimBuild` on a slim row's title line, or drawn elsewhere through the page export `drawSlimParts`; a section's `briefTopRows` draws its top rows as brief cards: the title line over only the parts' `briefBuild`s, no slim parts; its `reorderTopRows` lets the user drag its top rows into an order kept in `uiState` by `section-order.ts`) that fold and unfold
                 (`row-folds.ts`: `za`, `sessions.listFold`, or a click on the row's chevron, `sessions.foldRowAt`;
                 the folded rows kept in `uiState`), row tags (`setRowTag`, held in the shared `src/shared/page/session-tags.ts` store), `rowInFocus` (the list
                 cursor's row while the list holds the keys, else the focused pane's session), and `showOnly`, which narrows the side bar to one such section until its handle is disposed —
                 recency order in session-recency.ts, favorite projects in project-favorites.ts, the order in
                 sidebar-order.ts, the drawing in sidebar-view.ts — the pane tree of whole sessions with its split, swap and close commands and the
                 shared list picker's `picker` scope, each session's tabs, popups and drawer (`addTab`, `addPopup`, `addDrawer`, the hidden bar), the row and bar parts other plugins add,
                 each row's activities, the rename dialog, and the layout preview rows;
                 sessions-page-model.ts, DOM-free: the page's state and how a rows or selection notice applies to the panes),
                 layouts/ (the sessions Layout contract and the built-in `default` layout, with the `popup`, `popupBar` and `drawer` parts);
                 `docs/features/session-popups/design.md`, `docs/features/session-titles/design.md`, `docs/features/session-groups/design.md`
  agents/        manifest.ts, contract.ts, roster.ts (the pure reducer folding agent events into a session's roster),
                 main/ (hears `chat.agentEvent`, keeps each session's roster, dropping a carried conversation's (`chat.conversationCarried`), appends each event to
                 `logs/<host session id>.jsonl` in its plugin data, the layout preview (`sampleRoster`, exported for the demo step), and writes the `agents.rosters`
                 slot the views below read); draws nothing; `docs/features/agent-tower/design.md`
  agent-lines/   main/ (registers its layouts, hands the lines' self-test script), page/ (the working line
                 under each session row while it runs a subagent or task, through sessions' `addRowPart`), layouts/ (its Layout contract and
                 `default` layout); in `plugins.disabled` by default
  agent-strip/   main/ (registers its layouts, hands its self-test script), page/ (the strip of subagent and task boxes above the Chat composer's box, through chat's
                 `addComposerPart`, with a stop on chat's entry cursor), layouts/ (its Layout contract and `default`
                 layout); `docs/features/chat-bar/design.md`
  agent-skills/  main/ (registers its layouts, hands its self-test script), page/ (the session hub's Skills section,
                 through chat's `addSidePart`), layouts/ (its Layout contract and `default` layout);
                 `docs/features/chat-bar/design.md`
  terminal/      main/ (one shell per session, kept in the session host: owns `terminal.type` and the
                 `terminal.output` slot, hands chat the session note and its self-test script, registers its demo
                 step), page/ (the drawer under the session's tabs
                 through sessions' `addDrawer`, its screen drawn by the `TerminalEmulator` service), layouts/ (its
                 Layout contract and `default` layout, the drawer's header, which holds the chord's key hint);
                 `docs/features/terminal/design.md`
  context-sources/ manifest.ts, contract.ts (the `context-sources.breakdowns` slot: each session's last main-agent
                 `contextBreakdown` agent event), main/ (folds `chat.agentEvent` into the slot, deletes on
                 `sessions.ended`, hands its self-test script), page/ (the session hub's Context section through chat's
                 `addSidePart`: the sources' bar, the window's fill, a row per source that opens into its items),
                 layouts/ (its Layout contract and `default` layout); `docs/features/chat-bar/design.md` § The session hub
  checks/        manifest.ts, contract.ts (`CheckState`, `RootFacts`, `SessionFacts`, and the `checksMainKey` export `factsOf`; `GateOutcome` lives in the mailbox contract), main/ (`checks-reader.ts`, the reader of the `checks` section of `auri.json`, merged across plugins; `check-runs.ts`: records each session's Bash calls that match a check command, with their kind, root and the root's content id, and the roots the session may change, each with its last good live read (main clone, HEAD, branch), taken when the root joins and at each settled Bash call, git run only when the root's live state on disk changed (`check-runs-key.ts`), until a read finds a main tree or, after a good read, fails with the root's folder gone; `session-facts.ts`: answers `factsOf` with each root's branch, base, diff, deleted and skipped tests and commits from git, and each required check kind's state; a linked worktree whose folder is gone reads its commits in its main clone from the last head the runs kept, with no diff or check states): the facts a manager's worker stop gate and a worker's stop event read; `docs/features/worker-stop-gates/design.md`
  live-view/     manifest.ts, contract.ts (the `live-view.picks` slot: each session's stream pick), window-pick.ts (the
                 editor window lookup, the crop and the moved check, and `demoStreamPick`, the window the demo step streams: the Unity editor, else the app's own, as pure functions), playtest-command.ts (a Bash
                 command's playtest signal, a pure function over `src/shared/command-match.ts`), main/ (`live-view-reader.ts`, the reader of the `liveView` section of `auri.json`; the `show_live_view` and `hide_live_view` tools,
                 the window list through `services.screenCapture`, the playtest watch: opens a session's Live view when
                 a live Bash call matching an installed `liveView` strategy's `open` patterns succeeds, read through
                 chat's entries, cropped to the Game View that `game-view-probe.ts` reads by running the strategy's `probe`
                 script through the `unity` CLI, else the whole editor, and closes the view
                 it opened on a call matching its `close` patterns for the same project; the preview sample, its
                 self-test script),
                 page/ (live-section.ts, the session hub's Live section through chat's `addSidePart` with `shrinksLast`,
                 streaming only while on screen; stream-source.ts, the capture or `sample:` stream; layout/, the layout
                 reader), layouts/ (its Layout contract and `default` layout); `docs/features/live-view/design.md`
  auto-retro/    manifest.ts (the `auto-retro.retroNow` and `auto-retro.removeQueued` commands, the second dropping queued items by host id and exact `until`), contract.ts, main/ (`retro-reader.ts`, the reader of the `retro` section of `auri.json`; hears `chat.sessionClosed`, `chat.sessionCleared`,
                 `chat.agentEvent`, `chat.conversationCarried` and `managers.workerClosed`, queues a user close, a clear, a restart (as a clear, or for a manager row as a compaction), a finished live compaction of a row `managers.everyRow` lists as a manager, or a `retroNow` run by the calling session,
                 when the picked retro strategy's `on` lists that trigger, in `queue.json` in its plugin data, a closing worker's item carrying its manager; launches one unattended session at a time through chat's `launch`: every item, asked ones included, batched per profile once the batch is due (`batch-time.ts`, pure: the scheduled retro task in `scheduling.state`, found by the strategy command's first word, its next occurrence after `served` less the `batchLeadMinutes` setting, held while that task is paused, missing or has no next run; a batch of several sessions is titled `Retro: <n> sessions`), running the strategy's `command` in its `folder` with `{sessions}` replaced by the hosts' ids and
                 `{request}` by the path of the run's request file (`request-file.ts`: each session's range, trigger, note, manager and the mailbox's `messagesOf`, in `requests/` in its plugin data, deleted when the run closes or is dropped), appending each launched run's host id and each session's trigger to `runs.jsonl` in its plugin data (`run-log.ts`), and
                 closes it through chat's `close` once its turn ends with nothing running, or with `start-failed` once it rests without having run its first turn), page/ (the Retro section
                 through sessions' `addSection`, its header's queued count), layouts/ (its Layout contract and `default`
                 layout); `docs/features/auto-retro/design.md`
  scheduling/    scheduled tasks: the task file and the schedule parser at the root; main/ (the task and history stores,
                 the run planner, preparing each planned run through chat and queueing it in the session host, adopting
                 each run the host started as a row, the four task tools, the self-test script, `demo-tasks.ts`: the three in-memory tasks `DEMO_TASK_IDS` names, shown beside the real ones for the demo step); page/ (Schedules mode
                 and the Scheduled runs section through sessions' `addSection`); layouts/ (its Layout contract and
                 `default` layout); `docs/features/scheduled-tasks/design.md`
  auto-compact/  manifest.ts, main/ and a page part that draws nothing and registers its demo step (folds `chat.agentEvent` into each host session's last main usage,
                 registers the send gate that compacts a cold-cache session before a message when its context is above
                 the `minTokens` setting, and gives chat the same threshold for the harness's idle compaction; reads
                 `workflow.flows` and, through chat's `compact`, compacts a workflow session once per wait when its main
                 turn ends while its subagents run and its context is above the `agentWaitMinTokens` setting, the
                 rule in `main/agent-wait.ts`; gives chat the `deadlineMinutes` setting as the deadline of every
                 compaction, past which chat interrupts one still running so the queue behind it goes out; a carried conversation
                 drops its usage and the row's wait; publishes `minTokens` in the `auto-compact.minTokens` slot, declared in
                 `contract.ts`, for own-restart); `docs/features/auto-compact/design.md`
  waits/         manifest.ts and main/ only (reads the process list every 15 s while a running task can be matched
                 to its processes, stops one that is certainly stuck through chat's `stopTask`, and mails its session
                 why; does nothing where `services.processInspector` is null); `docs/features/background-waits/design.md`
  own-restart/   manifest.ts (the `workers` and `managers` settings, off by default), main/ (restarts a long session as a
                 fresh conversation in the same row, holding no rule of when to restart: `facts.ts` collects what the
                 `carry-over` command reads and `carry-over.ts` calls it, which answers when to restart and what to carry;
                 `row-runs.ts` keeps one timer a row, answers chat's send and restart gates, which `start.ts` registers,
                 and drives chat's `writeNote` and `swapConversation`; `note-state.ts` keeps each row's ready note in
                 `note-state.json`, `start-tokens.ts` each row's starting context size in `start-tokens.json`, both
                 through `row-store.ts`, the one row-keyed file store; `drive-actions.ts`: the `own-restart.prepare` drive
                 action; `stand-in.ts`: the stand-in `carry-over` of the self-test and the drive run; `selftest-script.ts`);
                 `docs/features/own-restart/design.md`
  session-log/   manifest.ts, main/ and a page part that draws nothing and registers its demo step (hears chat's and sessions' lifecycle events, a restart's as a `carried` line, appends each to
                 `session-events.jsonl` in its plugin data, registers the Recently closed resume section through chat's
                 `addResumeSection`, hands its self-test script; `sampleRecentlyClosed` gives the demo step's rows while the demo runs); `docs/features/session-log/design.md`
  session-stash/ manifest.ts, contract.ts, main/ (keeps each asked stash until its session's user close, writes it to
                 `stashed.json` in its plugin data, removes it on resume, registers the Stashed resume section through
                 chat's `addResumeSection` ahead of session-log's, hands its self-test script; while the demo runs (`SessionStashDeps.isDemoRunning`) its rows are `sampleStashRows` in `sampleProjectDir`), page/ (`Space '`: the
                 note dialog over the focused pane's session, then sessions' `closeSession`), layouts/ (its Layout
                 contract and `default` layout); `docs/features/session-stash/design.md`
  window/        manifest.ts and main/ only (the `window.summon` command, which brings the app forward through
                 `services.window.summon`)
  agent-commands/ manifest.ts (declares `readsEverySlot`), main/ and a page part that draws nothing and registers its demo step (the `list_commands`, `run_command` and
                 `read_state` tools through sessions' `contributeTools`, for every session, subagents included; a
                 risky command asks the user through forms' `confirm` and is refused for a headless or unattended
                 caller; main exports `addRiskyExemption`, which lets a plugin exempt a narrow kind of risky run from
                 the confirm; its drive actions call a tool as a session; `confirmRequest` builds that confirm, which the demo step shows through forms' `confirmSample`); `docs/features/agent-commands/design.md`
  permission-review/ manifest.ts, contract.ts (the `permission-review.reviews` slot), main/ (watches `chat.entries` and
                 `forms.confirms`, runs each review through the session harness's `ask`, logs outcomes, registers its demo
                 step, hands its self-test script), page/ (the verdict part, through chat's `addEntryPart` and forms'
                 `addCardPart`), layouts/ (its Layout contract and `default` layout); `docs/features/permission-review/design.md`
  claude-code/   manifest.ts (the `command`, `profiles` and `askModel` settings), main/ (the Claude Code CLI adapter behind
                 AgentHarness, registered through `services.agentHarnesses`: it resolves a profile's config folder,
                 lists and reads Claude's saved sessions and project folders, runs `claude auth` sign-in, sign-out and
                 status and `claude -p /usage` (the plan usage poll) and `ask` (an isolated one-shot `claude -p` for
                 `AgentHarness.ask`), each one-shot started through
                 `ProcessRunner.spawn`, asks each session for `get_context_usage` and `get_settings`, and contributes
                 Claude's `permission_prompt` MCP tool, routed to the session's process; an empty `command` looks
                 `claude` up on PATH, then in `~/.local/bin`) → the only place the app spawns `claude`;
                 `docs/features/agent-harnesses/design.md`
  acp/           (planned in `acp-adapter`, not built yet) manifest.ts (the `agents` setting: one entry per ACP agent, Auri built in), main/ (one `AgentHarness`
                 per entry, registered through `services.agentHarnesses`: the JSON-RPC framing and ACP types against
                 one pinned schema (`wire/`), the decoder and fold of session updates, Auri's `_auri/` dialect, the
                 permission answers on the pipe, `auri --prompt` and `auri auth` for Auri) → the only place the app
                 spawns an ACP agent; `docs/features/acp-adapter/design.md`
  forms/         manifest.ts, contract.ts, main/ (the round form type, its MCP tools, the preview round; `round-cards.ts`: the presenter that writes each shown round naming Initiatives cards (`ask_round`'s `cards`) into the `forms.cards` slot under its owner's row until the round closes; the
                 review hold (`review.ts`): a round whose presenter route reviews is held, published in the
                 `forms.held` slot, and its presenting session gets a `form-handoff` event through the mailbox's `send`,
                 with the route's `before-user` hook lines and its `Research:`, `Images:` and `Looks:` blocks (each
                 question's or memory review's `research` field, which `research-required.ts`, a wrapper outermost on the agents' forms
                 service in `start.ts`, then `ask-round-rules.ts` (an item an `ask_round` rule sends back; `record-ids.ts` holds what a record id is, for
                 the review tools too), then
                 the layout check, refuses a reviewed round's item to lack unless it has a `look` or an
                 `approves` choice; each image's
                 absolute path, by `images.ts`'s `shownImages`; each look item's send-backs used); each hold records the turn that took its hand-off in, read from the
                 hand-off's `delivered` receipt, and
                 stays until a review tool ends it or the presenting session's process stops, which releases it (a held round shows, held answers go on), while a hand-off
                 the mailbox drops releases its form at once; `review-tools.ts`: `pass_round` (shows the held round to
                 the user there, with changed recommendations and each settled item taken off the form, its answer
                 returned to the asker marked `settled_by: reviewer`, with no notice to the user; each item
                 carries a `research` entry, saved with the review; refusing a
                 round with a look item (a question's `look`
                 field) whose `looks` lack the critic's report or carry one not in its shape, or carry a fail while send-backs remain, a settle on a
                 look or `approves` item or on the app's repeat question, and a settle of every item),
                 `send_back_round` (ends the held round back to its asker unseen, outcome `rework` with each failed
                 look's checklist and references, at most two per worker row and look, or, with no failing look, the
                 reviewer's required note, a `research` entry per item and per-item notes, at most two per worker row and form
                 heading; both write each verdict through
                 `look-verdicts.ts`, the one writer of `~/.agents/wigley-forms/look-verdicts.jsonl`, and a form
                 send-back is counted through `form-send-backs.ts`, the one writer of
                 `~/.agents/wigley-forms/form-send-backs.jsonl`) and `answer_round`
                 (answers every item or none, in the user's place, each item carrying a `research` entry saved with
                 the review, refusing a partial answer, an item with an `approves`
                 choice, an answer to the app's repeat question (left unanswered) and any round with a look item, so no reviewer's pick fills the user's form; its answers saved
                 `answered_by: reviewer`); the
                 user's submit of a reviewed round is held for the presenting session too (held answers, with the
                 `after-user` hook lines), which sends it on unchanged with `release_round` or reopens it with
                 `return_round` showing only the items it questions, each with its callout (the item callout the
                 round popup draws), the rest held back with their answers (`returnedRound`, `wholeOf`);
                 a submit with no hold sends the presenting session one answer copy line; the
                 agents' service draws probes over the round type (`withProbes`: probes and a repeat card on a new
                 round, the settle-audit line on submit) and the preview's shows fixed probes (`previewRoundType`);
                 the agents' service auto-answers a headless chat session's rounds with every item's recommendation,
                 outcome `auto_answered`, and the preview's never does), page/ (the round popup), layouts/ (the
                 Layout contract and the built-in `default` layout); `memory-review.ts`, the shared `memory_review` kind
                 spec, `MemoryReview` type and fixed choices, which main's `main/kinds/memory-review/` and the page's
                 `page/kinds/memory-review/` both import, and `main/kinds/research-field.ts`, the `research` field the
                 question and memory review kinds share; main exports `confirm` (an Allow or Deny round
                 on forms' confirm service, apart from the agents' service so an open form keeps its slot: a fresh
                 form session and round each call, kept in memory, shown first in the popup of the calling
                 session's presenter route and never held for review; its request carries a required `subject` (a `ConfirmSubject`, or null for none), published in the `forms.confirms` slot while the round is open) and `confirmSample` (the same round as a sample that saves nothing and wakes no session, for a demo step) to agent-commands, and `approvedActions` (the actions the user's own submit approved in the form of a round id a live session's row owns, `[]` for a form that ended any other way, `null` for none it owns) to managers, `formsOf` (the agents' rounds a live session's row owns and no reply has carried, each with its heading, state and item titles) to own-restart, `addOpenFormSource` (registers a read of whether a session has a form open, each over its own form service) to primer and audio-picker, and `hasOpenForm` (whether a session has an agents' round or a registered source's form open; a confirm round never counts) to workflow
  primer/        manifest.ts, contract.ts, main/ (the feature primer form type, its MCP tools, fixtures, `DEMO_PRIMER_ARGS` (the demo step's sample primer),
                 preview/: the layout preview's sample primer in a session of its own),
                 page/ (the primer popup: the tasks, items and card columns, the feature, task and item cards, and
                 the review pane), layouts/ (the primer Layout contract and the built-in `default` layout)
  audio-picker/  manifest.ts, contract.ts, ids.ts, main/ (the audio picker form type, its MCP tools
                 `open_audio_picker` and `collect_last_audio_picker`, the audio reads that serve only files the
                 session's open picker lists, fixtures (`writeSampleSoundsIn` writes the demo step's sample sounds into a folder it is given), preview/: the layout preview's sample picker in a session of
                 its own), page/ (the picker popup: one list of moment sections with candidate rows; audio/: the Web
                 Audio playback, the decoded-buffer cache and the waveforms; layout/: the kit the layout draws with),
                 layouts/ (the audio picker Layout contract and the built-in `default` layout);
                 `docs/features/audio-picker/design.md`
  docs/          manifest.ts, contract.ts, main/ (the index source registry, docs index runs, file changes inside
                 the indexed folders only and never to a third-party doc, watching the open file, the git statuses
                 of marketplace clone plugin files, the log behind Recent changes, `addSampleDocs`: a sample docs home, `SAMPLE_HOME_FOLDER` in a scratch folder registered as the `SAMPLE_SOURCE_ID` source until disposed, the demo's Docs steps show), page/ (one docs view per source — the machine view's wiki sidebar built
                 from the `wikiMain` page the `docs` contributions name, its Main and list pages, and the tree under Starred, Mine and
                 Third-party roots by the index's `owner`, the only sidebar of a session's docs view, rendered page with its status chips, right column and section editing, document editor (takes dropped and pasted files as relative links) —
                 shown as Docs mode over the machine's index, its sidebar in the side
                 bar, and as a split of tree and page in each view `addView` hands out, the `docs-session-tab` plugin's
                 session tab among them), layouts/ (the docs Layout contract and the built-in `default` layout);
                 `docs/features/docs-browser/design.md`, `docs/features/docs-wiki/design.md`
  backlog/       manifest.ts, contract.ts, row-key.ts (`rowKey`, shared by main and the page), ready.ts (`AGENT_READY`,
                 `isReady`), main/ (start.ts, the main part's reader of the follow-up files of every features home
                 through docs' index, with file watching, its exporter (the `load`, `tags` and `fileNote` it exports to
                 notes) and its `addScopedAgent` registrar;
                 homes.ts, `groupHomes` and `markCreateTargets`; rows.ts, one row per item; note-images.ts, each
                 item's images under the home's `followups-images/`; followup-writes.ts, `fileNote`'s guarded write
                 (`writeFollowupEdit`) and `readFollowupText`;
                 staleness.ts, each item's git staleness through `Git.log` and `Git.firstAdded`, cached in plugin data;
                 repo-folder.ts, each repo's folder (the in-repo path, else the `repoFolders` setting); chunk-store.ts,
                 the chunks in plugin data and their one writer; chunk-message.ts, a chunk's first message;
                 chunk-start.ts, starts through chat's `launch` and retiring on `sessionClosed` or once chat no longer
                 holds the session; assistant.ts, the assistant's constants, instructions, `assistant.json`
                 store and sweep message; backlog-tools.ts, the `read_backlog_state` and `set_backlog_chunks`
                 tools; drive-actions.ts and the self-test's fixture and script), page/ (Backlog mode: backlog-state.ts,
                 the pure view state; backlog-view.ts, the filter bar, one table of every repo's follow-ups, the review
                 pane, the chunk strip and the assistant pane through scoped-agents' `addAgentPane`; layout/, the layout
                 reader and kit), layouts/ (the backlog Layout contract and the built-in `default` layout);
                 `docs/features/backlog/design.md`
  factory/       manifest.ts, contract.ts (contract A's `FactoryReport` types, `FactoryDecision` (`rule_keep`, `rule_discard` and `rule_replace` are a Memory Review card's
                 Keep, Discard and Replace), `FactoryMemoryReview` and `memoryReviewOf(candidate)`, `DecisionKey`, the
                 `factory.state` slot, `FactoryChannel`, `FACTORY_MODE_ID`, `factoryReviewTaskCommand`), main/
                 (`factory-reader.ts`, the reader of the `factory` section of `auri.json`; `report-run.ts`, which runs the
                 picked strategy's `report.py report` through `services.processes` and parses its stdout; `start.ts`, which
                 runs it at each pick and again 2 s after a change under a path its `watch` names; `schedule-join.ts`, the
                 pure join of the report with `scheduling.state` into each task's row, counts and notes; `factory-store.ts`,
                 the decisions, failures, apply record and seen runs in `store.json` in its plugin data, with one writer;
                 `decisions.ts`, the pure changes to that store and the decisions file of contract B; `factory.apply`, which
                 writes the decisions file and launches the apply session through chat's `launch`; `step-tool.ts`, the
                 `report_factory_step` tool through sessions' `contributeTools`, answering only that session; the finish on
                 chat's `turnFinished`, `sessionClosed` and `processEnded`; `surfacing.ts`, the unseen count and the done
                 batch behind the once-a-day toast and the open on focus; `holdSample`, which the demo step and the
                 self-test (`selftest-fixture.ts`, `selftest-script.ts`) use to publish a sample week), page/ (Factory mode:
                 `factory-state.ts`, the pure view state; `factory-model.ts`, the layout inputs, `cardOf` among them, which
                 maps a candidate's `card` to the findings card's input and its `memory_review` to the Memory Review
                 card's; `factory-view.ts`, the
                 overview, the task walk and the apply sheets; layout/, the layout reader and kit), layouts/ (the factory
                 Layout contract and the built-in `default` layout, whose `card` part draws the finding through
                 `kit.findingCard`, or through `kit.memoryReviewCard` when the candidate carries a `memory_review`);
                 `docs/features/factory/design.md`
  labels/        manifest.ts, contract.ts (the `labels.state` slot, which holds criterion ids, counts, the status and
                 the problem line, each criterion's status and its bad, re-confirm and stale counts, and never an example's text; the page's `labels.place` slot of ids, the Read row flag and filters;
                 `LabelsChannel`, which carries the answers, the keep and the Read pass calls `readQueue`, `readShow`, `readNote` and `undoRead`; the page commands that write (the answers, keep, the two read verdicts, drop, undo and the box's accept) are
                 `risky`, so an agent runs them through `run_command` only on the user's Allow), main/
                 (`labels-reader.ts`, the reader of the `labels` section of `auri.json`; `doc-trial-cli.ts`, the only
                 place the app spawns `doc-trial`: it runs the picked strategy's `script` with Python through
                 `services.processes`, calls `labels`, `label`, `example drop`, `example undrop` and `read queue`, `show`, `note` and `undo`, and checks each JSON reply's `schema` and fields; `labels-main.ts`, which reads
                 `labels criteria` at each pick, on `labels.refresh`, after a write only while the folder watch is not
                 whole (the watch's 2 s debounced read covers it otherwise) and 2 s after a change under a folder the
                 reply's `watch` names, drops a read a newer pick overtook, runs the writes one at a time and keeps this
                 sitting's answer undo stack and read undo stack in memory; start.ts, the wiring; `selftest-fixture.ts`, a fake `doc-trial` Python
                 script and its `suite/state.json` written into the temp home at start outside a live run, bound as
                 `LABELS_FIXTURE_CONTRIBUTION`; `selftest-script.ts`; `demo-steps.ts`, the demo step's half, which
                 writes the same fixture into the step's scratch folder and holds a `docTrialCli` over it in place of
                 whatever binds Labels for the step's length, in every run mode; `drive-actions.ts`, the drive actions
                 `labels.seed`, which writes the fixture again in its first state and drops a `bindScript` override, and
                 `labels.bindScript`, which binds a script path, or null for the unbound state, for the run), page/
                 (Labels mode on `Space k l`: `labels-state.ts`, the pure view state; `judge-model.ts`, the pure judge-view inputs (conversation entries, moments, answer rows, the word diff); `rested-read.ts`, the read a resting cursor asks for; `labels-view.ts`, the Read row, criteria, examples or the Read queue, and the judge view or the read view, in three panes, answered by key; `demo-steps.ts`; layout/, the layout
                 reader and kit), layouts/ (its Layout contract and `default` layout);
                 `docs/features/grader-labels/design.md`
  work/          manifest.ts, contract.ts (the `work.state` slot, the keyed `work.details` slot of each ticket's and
                 thread's stored detail, the work commands including `workCommentCommand` and the `comment` job
                 (`WorkJob`, `WorkChannel.comment`), `WorkChannel`, `columnForStatus`), contract.test-support.ts (the
                 `workItem`, `jiraCard`, `localCard`, `ticketDetail` and `threadDetail` fixtures), main/ (store.ts, the
                 `work.json` store in plugin data with its one writer and `buildWorkState`; job-queue.ts, the pure queue
                 reducer; job-runner.ts, one unattended session per job through chat's `launch` with `permissions:
                 'auto'` and `owner: 'work'`; a job ends on an idle settle, on its row's process ending, on the timeout,
                 or on a close matched by row or host id; the running job follows its row to a new host after `/clear`,
                 and a restart claims the row by row or host id; and a launched row has a 30 s host wait; only the
                 installed app's live run launches workers, while a drive run or the dev app queues jobs, logs each one
                 not launched and notes it on `job.running`; job-rows.ts, the `job-rows.json` record of launched rows;
                 sweep-timer.ts, the one-shot timer re-armed after each sweep; work-tools.ts, the `read_work_state`,
                 `record_work_items`, `record_work_tickets` and `report_work_job` tools, which answer only the running
                 job's session; job-text.ts, the worker's instructions and each job's message; detection.ts, the pure
                 suggested moves; signals.ts, its signals, read from `services.git`, `services.pullRequests`,
                 `chat.session` and `sessions.rows`; actions.ts, each card action and the clearing of closed items;
                 spin-up.ts, a session started from a card; the self-test's fixture and script, and the `work.seed`
                 drive action), page/ (runs each command through the channel, and a spin-up that needs the new-session
                 prompt through chat's `newSessionWithDraft`); `docs/features/work-inbox/design.md`
  work-inbox/    manifest.ts, contract.ts (`work-inbox.place`), main/ (registers the layouts only), page/ (Inbox mode:
                 the section nav in the side bar, and the cards and the cursor item's detail pane with its reply box in
                 the sheet's split; inbox-state.ts, the pure view state; inbox-view.ts; sample-state.ts and the demo
                 step; layout/, the layout reader and kit; inbox.css, the containers' styles), layouts/ (the Inbox
                 Layout contract and the built-in `default` layout); `docs/features/work-inbox/design.md`
  work-board/    manifest.ts, contract.ts (`work-board.place`), main/ (registers the layouts only), page/ (Board mode:
                 the columns and the detail pane in the sheet's split; board-state.ts, the pure view state;
                 board-view.ts; board.css, the container's styles; sample-state.ts and the demo step; layout/, the
                 layout reader and kit), layouts/ (the Board Layout contract and the built-in `default` layout);
                 `docs/features/work-inbox/design.md`
  practice/      manifest.ts, contract.ts, main/ (the practice folder's problems through one problem store, the judge
                 that compiles and runs C++ through `services.processes`, the generated driver and prelude, progress and
                 the review ladder, the `add_practice_problem` and `read_practice_state` tools, the import session
                 through chat's `launch`, the interviewer as a scoped-agents registration with its `progress.json`
                 store (`interviewer-agent.ts`; `practice-sessions.ts` runs the import session only), a `problems/` watch started at the first list, the self-test's script
                 and its `writeFixture` drive action), page/ (Practice mode: the problem list in the side bar, the
                 stacked problem pane, editor and console, the interviewer pane through scoped-agents' `addAgentPane`, the import box), layouts/
                 (the practice Layout contract and the built-in `default` layout); `docs/features/practice/design.md`
  scoped-agents/ manifest.ts, contract.ts, main/ (owned chat sessions keyed by owner, agent id and scope, registered
                 through `addScopedAgent` with the owner's manifest id and a store adapter each: launched on the
                 first ask through chat's `launch`, resumed through chat's `resume`, the superseded row closed, chat's
                 `sessionOpened`, `sessionClosed` and `sessionCleared` heard once for every registration, `scopeOf`
                 for each owner's tool check), page/ (the agent pane `addAgentPane` hands out: the ask box until the
                 first message, then the session's chat view through chat's `mountChat`; a pane inside a host's right-bar contribution is host-owned: `entersFrom` and `resizeTarget` null, `holdsKeys()` for the host's `keepsTurn`; the `scoped-agents.ask`
                 keys), layouts/ (the scoped-agents Layout contract with its `askBox` part and the built-in `default`
                 layout); `docs/features/scoped-agents/design.md`
  demo/          manifest.ts, contract.ts (the `demo.run` slot: running, step, beat, autoplay, `realShown`: whether the real sessions show beside the Demo section; `DemoChannel`, the page's calls into main's run), main/ (the run: the
                 demo harness registered while it runs, the scratch folder, demo sessions through chat's ephemeral
                 `launch`, the main halves of steps from `services.demoSteps`, off-by-default plugins through the
                 plugin switch's `runDisabledForNow`, one scoped-agents step agent per step, the real-session step, its
                 self-test script: the keys, a walk through every step before the Live section, and the coverage check), page/ (the Demo panel in the left bar: the step list over
                 the step agent's pane; the caption in the status bar; the Demo side-bar section through sessions'
                 `addSection` and `showOnly`; autoplay; the `Space d` commands; `coverage.ts`: `missingCoverage`, the built-in plugins with neither a step nor a `demoSkip`, reported to main's script), layouts/ (the demo Layout contract and
                 the built-in `default` layout); `docs/features/demo/design.md`
  chat/          manifest.ts, contract.ts, main/ (owned sessions' agent processes and chat entries, written to the
                 `chat.session`, `chat.entries`, `chat.controls`, `chat.commands`, `chat.queued` and `chat.returned`
                 slots through `chat-slots.ts`, the start_session and set_headless MCP tools (start_session records
                 its caller as the launch's `startedBy`, which the new row's `sessionOpened` carries, refuses a folder that is a project's extra working folder through `projects.ts`'s `extraFolderOwner` and the harness's `extraFolders`, and takes an optional `role`, checked against the refreshed roles catalog, and once its arguments are valid asks the launch checks that other plugins register through `addLaunchCheck`, in registration order, returning the first refusal text as its error), `roles.ts` (the roles catalog, read from the `rolesFolder` setting and served through the `roles` channel), recent folders,
                 archived sessions, resume, sign-in, `row-pins.ts` (the pinned blocks each row's conversation holds, saved with
                 the row, and the changed-pins note a due row's next turn leads with, `docs/features/agent-chat/design.md`
                 § Changed pins; `pinnedTexts` puts the held blocks, or its stand-in text, where a reader lists an
                 `UnreadPins`), `pinned-units.ts` (`pinnedChanges`: what of a held block changed, its units compared by
                 heading and text, the names of the units gone, and whether only a `Not shown:` line differs), the restart of a row as a fresh conversation, which the own-restart
                 plugin drives through `addSendGate`, `addRestartGate`, `restartFacts`, `writeNote` and `swapConversation`
                 (`note-turn.ts`: the hidden turn that writes the note; `send-wait.ts`: a gate's `wait`; `conversation-swap.ts`:
                 the swap's types, time limits and pure helpers, while `chat-sessions.ts` runs its steps, undo and
                 recovery; `carried-conversations.ts`: each finished swap and note turn span
                 in `carried-conversations.json`; `chain-history.ts`: one history over a row's carried conversations; the events
                 `chat.conversationCarried` and `chat.noteTurnFinished`), preview/: the layout preview's sample session, held with no
                 process), page/ (the Chat tab with its attached images and image viewer, app slash commands and the
                 sign-in dialog, the start prompt with its project, folder, profile, role, sign-in and session steps),
                 layouts/ (the chat Layout contract and the built-in `default` chat layout, which draws its step lines and tool rows through the shared kit's `stepLine` and `toolRow`); `image-rules.ts` at the
                 root holds the attach rules both parts share; a mailbox message reaches chat as a `UserMessage` whose `mail`
                 lists each delivered message's id, sender, kind and subject: main writes the mailbox's envelope lines, and the
                 page draws each as one collapsed row with its sender tag, an app event dim, and on a chat-only row draws nothing
                 of it or of a turn that mail alone started, a message tool's call excepted (`docs/features/mailbox/design.md` § What the user sees); main
                 names the turn that took mail in on the call that carried it (`sendForReview`'s result, a send prefix's `delivered`) and reports `mailTakenInLate` (mail that an attach's replay or the saved conversation shows taken in), `mailKept` (mail a refused turn left in the conversation) and `contextReset` (a conversation that holds none of its earlier messages whole); a turn the provider refuses until the user acts or a limit resets stands as `ChatSessionInfo.blocked` (`turn-blocks.ts`), which `userSent`, a compaction, a clear, a sign-in or the reset (`unblocked`) ends, as does, for a sign-in refusal, a login that works (`loginWorked`, held back after a refused retry by `createLoginRetries`); and exports
                 `isHeadless` and `isUnattended` to agent-commands; main exports `launch` (a background session with a first message; `ephemeral` marks a demo session, which chat never saves to `open-sessions.json` nor records among recent folders, and the key rides on the payloads of `sessionOpened`, `sessionClosed`, `sessionCleared` and `processEnded`) and
                 `defaultProfile` to notes, `send`, `sendIntoTurn` and `profileOf` to forms, the primer and audio-picker (the form wake), `restored` and `settled` (resolves once a restored row's process state is known, reading no history) to the same three (the reopen after a restart), `sendForReview` (into the running turn, else as `send`; resolves with the number of the turn that took the message in, or null when it was dropped) to forms (the form wake's `byUser` send), `send`, `clear`, `launch`, `profileOf` and `activeTime` (a session's clock) to workflow, `isHeadless` (whether a session is headless) to forms and workflow, `launchedHeadless` (whether its process started headless) to workflow, `launch` (with `unattended`: every permission prompt denied at once), `close` (one owned session, with a reason) and `loadHistory` (a restored row's history, read once chat's restore ends; resolves only once chat has read it, through a harness wait or a missing harness or profile, or `unreadable` when this app can never read it, or `gone`) to auto-retro, `launch` (with `unattended`, `owner` and `permissions: 'auto'`, the harness's most permissive launch) and `close` to work, `addInstructions` (text every session chat starts carries to its harness, before `HEADLESS_NOTE` while the row is headless)
                 to visual and workflow, `send`, `sendIntoTurn`, `restored`, `pickControl` (sets a control as the user's pick in the chat picker does: a running row at once, a resting row as a saved pick its next start passes), `addRowInstructions` (text one row carries to its harness at each of its process starts, after the `addInstructions` texts, an `UnreadPins` standing for blocks it could not read) and `addChatOnly` (a reader of which rows are chat-only: their transcript hides the messages that carry `mail` and their composer is the box alone, published as `ChatSessionInfo.chatOnly`), `addLaunchCheck` (a rule `start_session` asks before it launches: given the calling row and the role the call named, null or a refusal text; managers refuses a domain pending manager's launch of a non-manager), `userTyped` (the texts the user sent from a row's composer by key or click, oldest first, the newest 50 kept and saved with the row as `typed`, kept across a clear; a send that an agent's `chat.send` command run starts, a send chat refuses, a text longer than `USER_TYPED_MAX_LENGTH` (2000) characters, and other plugins' `byUser` sends are not in it), `launch` (its drive action's seeded rows), `profileOf` (an ended manager's profile), `close` (the manager a takeover ends), `restart` and `notice` (`/restart-all`'s restart of each manager and its notices in the caller's chat), `pinsMoved` (what a reader pins on a row may have changed: the row's next turn compares it and leads with what differs; it starts no turn) and `turnFinished`'s `stopped` (the turn ended because the user interrupted it) to managers, `profileOf`, `sendForReview` (a send that resolves with the turn that took it in, or null), `addSendPrefix` (a reader of the `SendPrefix` text a plugin owes a row, which leads the row's next message that starts a turn, `docs/features/agent-chat/design.md` § Send prefix; managers adds one too, the held line as an app note, `src/shared/app-note.ts`, which the page leaves out of a chat-only row's message), `addInstructions`, `restored` and `toolCaller` to mailbox (its chat transport: every write by `sendForReview`, into a running turn or a send at idle that starts a resting process, and the lead-in of the next turn; mailbox never calls `send`), `addSendGate`, `addIdleCompactThreshold`, `addCompactionDeadline` and `compact` (an app compaction of an idle session) to auto-compact, `addResumeSection` (a titled list of saved sessions at the top of the start prompt) to session-stash and session-log, `addPoolProvider` (a pool project's clone folders, `docs/features/projects/design.md`) to unity-pool, `findTask` and `stopTask` (a running task's processes, and its stop, `docs/features/background-waits/design.md`) to waits, `launch` and `resume` (each with `instructions`, text that one session alone carries to its harness, and `owner`, the plugin whose row it is), `defaultProfile`, `profileOf`, `send` and `close` to scoped-agents, `launch` and `defaultProfile` to practice (its import session), `launch`, `defaultProfile`, `profileOf` and `restored` (settles once chat's restore of saved sessions has run) to backlog, `prepareLaunch` (a launch the session host starts later), `adopt` (opens the row of a run the host started), `projects`, `profileOf`, `defaultProfile`, `restored` and `onInstructionsChanged` (an `addInstructions` registration or disposal) to scheduling, `launch`, `close`, `closeSessionsIn` and `defaultProfile` to demo, and `launch` and `closeSessionsIn` to self-test scripts, and `launch`, `close`, `resume`, `projects`, `defaultProfile` and `restored` to work, `loginWorked` (a profile's login worked in a request that started then, which frees its rows refused for `signIn` before it) and `isSignedOut` (whether a row of the profile is refused for `signIn`) to usage; page exports `mountChat` (a session's chat view built into another plugin's element) to scoped-agents, `addMessageTool` (a tool whose main-agent call draws as the agent's own message, even in a turn mail alone started) to managers, `setHeaderTag` (a source's tag in the session hub's header, beside the session's own tags) to managers, `addSidePart` (a section in every session's hub) to mailbox, as to every other plugin that draws one, `showHubForNow` (the session hub shown in every Chat tab with one part expanded, until disposed) to the demo steps of live-view, context-sources, agent-skills and managers, `addCompletionRow` (a draw for the `/` completion's rows) and `activeTime` (a session's clock), `setHeadless` (turns a session's headless flag on or off) to workflow, `newSessionWithDraft` (opens the new-session prompt, and once the started session has its Chat tab, both its `chat.session` key and its `sessions.rows` row, fills its box unsent; resolves to the session's id, or null when the draft ends: the prompt is cancelled or a chat picker list supersedes it, the start fails, or no tab exists 10 s after the start; its `PickerRequest.cancelled?()` in `chat/page/picker.ts` reports a cancel) to work; its page publishes the `chat.focus` slot (the visible Chat tab's focused session, entry and block), which visual reads; the `start_session` tool and a workflow's launch action (the sample Large's make-in-new-session) copy the asking session's headless flag into their launch; its page also draws each session's run time and profile under its row, through
                 sessions' `addRowPart` and the `rowClock` and `rowProfile` layout parts; main keeps each session's clock, `docs/features/session-clock/design.md`
  keys/          manifest.ts, contract.ts (types `KeysPageEvents`), main/ (registers the layouts only), page/ (which-key, the help overlay,
                 the leader search (`leader-search.ts`), the title bar's Keys button, and the placement check over the core's anchors), layouts/
                 (the keys Layout contract and the built-in `default` layout)
  gallery/       manifest.ts, main/ (registers the layouts only), page/ (Gallery mode: every primitive in every state,
                 a transparency switch, and a swap of the shell to a test layout), layouts/ (the gallery Layout
                 contract and the built-in `default` layout)
  settings/      manifest.ts, contract.ts, main/ (the userConfig reads and writes, `Cmd+,`), page/ (Settings mode:
                 a form over every setting, every command's binds with its key recorder (`key-recorder.ts`) and the leader tree
                 (`leader-tree.ts`, `leader-menu-view.ts`; the view's `openSectionAt` and `returnToPlace` serve the demo's Settings step), `docs/features/settings/design.md`), layouts/
                 (the settings Layout contract and the built-in `default` layout)
  notes/         manifest.ts, contract.ts, main/ (the kept draft in plugin data, window captures through `services.window.capture`, sending a note
                 to a follow-up through backlog's exports or to a new session through chat's), page/ (the note
                 popup over any mode, whose `showSample` shows `sample-note.ts`'s sample note in place of the draft for the demo step: fields, images, markup, target, session and follow-up pickers,
                 `docs/features/notes/design.md`), layouts/ (the notes Layout contract and the built-in `default`
                 layout)
  usage/         manifest.ts, contract.ts, main/ (polls each registered harness's profiles' plan usage, reads the
                 extra spend lines' commands, folds both with
                 `chat.planUsage` and `chat.agentEvent` into the `usage.snapshot` slot, a row's spend keeping what its carried conversations spent (`chat.conversationCarried`); `plan-poller.ts` polls on the
                 interval and sooner (`pollSoon`) after a turn ends on a signed-out profile, and each good poll is
                 reported to `chat.loginWorked`), page/ (the status-bar plan line, each session's context line
                 above the Chat box through chat's `addComposerPart` and its spend in the Chat status line through `addStatusPart`, its context meter and cache mark under each session row, and the right-bar details),
                 layouts/ (the usage Layout contract and the built-in `default` layout),
                 `docs/features/usage/design.md`
  usage-tab-line/ main/ (registers its demo step's main half only) and page/ (each session's usage line in its tab bar through sessions' `addBarPart`, drawn by
                 usage's own session-line part through a usage page export, so the line has one look); in
                 `plugins.disabled` by default
  markdown-blocks/ manifest.ts, page/ only (the `:::changes`, `:::tree` and `:::details` blocks, added through the
                 `markdown` service's `addBlock`; forms and chat depend on it)
  explain/       manifest.ts (the `explain.layout` setting and the preview commands), contract.ts (`ExplainChannel`:
                 `tourStatus`, `tourLines` and `sampleTour`, the change tour's git reads), sample-explanations.ts (one
                 sample of each format), main/ (`start.ts` registers its layouts and demo step, hands chat the
                 `session-note.ts` text through `addInstructions`, and answers the channel through `tour-git.ts`, whose
                 status and line reads run `services.git`; the self-test script), page/ (`start.ts` and `fence-view.ts`
                 contribute the `explain-lens`, `explain-compare`, `explain-walk` and `explain-tour` fences, each
                 non-live; `model/` parses each body into a checked model; `geometry/` lays the boxes-and-arrows grid
                 and the walkthrough's lanes out as pure geometry; `layout/` reads the `explain.layout` setting and
                 builds the parts a layout draws through; `views/` draws each format and reads the tour's git;
                 `preview.ts` is the `Space z l e` preview, and the demo step), layouts/ (`layout.d.ts` its Layout
                 contract, `default/` the `layout.js` and `layout.css` that draw every view); `docs/features/explain/design.md`
  docs-session-tab/ page/ only (each session's Docs tab through sessions' `addTab`, a split of tree and page built
                 through docs' `addView`); in `plugins.disabled` by default; `docs/features/docs-browser/design.md`
  workflow/      manifest.ts, contract.ts (also `sampleFlow`, a `SessionFlow` built for a demo step), flow.ts (the pure fold of signals into a session's flow, run through the
                 rules of the flow's current workflow alone), main/ (the engine: hears `chat.agentEvent` and the sessions
                 events, keeps each session's flow in its plugin data and writes it to the `workflow.flows` slot, contributes
                 `set_workflow_step` through sessions' `contributeTools` (each result of a headless
                 session but an error ends on chat's `HEADLESS_NOTE`, and the first after headless turns off on
                 `HEADLESS_OFF_NOTE`: one line state per app session across tool sessions, started at the first result under each host
                 id from chat's `launchedHeadless`, the flag the session's process started with), watches each open flow's `intake` session ledger and folds its items as the task list, writes `intake task run` on a run switch (`main/run-writer.ts`) and re-reads the ledger, blocks a main agent's stop at most twice in a row while that list is stale (`main/stale-list-gate.ts`, hook `workflow.staleListGate`), appends a line to
                 `runs.jsonl` when a workflow finishes, holds a flow in a stage that declares a `review` while its worker has a reviewing presenter route (`review-fold.ts` enters the hold in the fold; `stage-reviews.ts` keeps the record, sends the `stage-held`, `stage-sent-back` and `stage-released` mail, and runs the manager's `workflow.approveReview`, `workflow.sendBackReview` and `workflow.handReviewToUser` commands and the user's override), folds a live turn end of a plan-following flow only after the plan watch reads the plan again (at most `PLAN_READ_WAIT_MS`), reads the `workflows` and `planFormat` sections of `auri.json` through `contributions`, builds each declared workflow and the built-in Checklist and Manager flows through `addWorkflow`, and exports `addWorkflow`, `holdFoldsUntil` (holds every fold until a promise settles: the managers plugin's first bases) and `setBase` (a base flow another plugin puts a session on over its claimed run, held for the app run and never saved: the managers plugin's Manager flow)), page/
                 (hosts the row chip, the composer strip and the side pane, each drawn through the flow's workflow's layout,
                 and the preview; exports `addWorkflow`, `createWorkflowDraw` and `showSample`, which draws a given flow in place of a session's own until disposed), layouts/ (the workflow Layout contract and kit, no
                 layout of its own); it names no skill and no workflow's stages beyond idle (`IDLE_STAGE`); the strip ends on the Headless chip (`kit.headlessChip`), which runs `toggleHeadless`, and the row shows a `Headless` tag while the session is headless; the chip's `No workflow`, `Working` and `Headless` tags are the exception to
                 the layout rule: the engine draws them with no layout, since no workflow owns such a flow or the flag; `docs/features/workflow/design.md`,
                 `docs/features/workflow-levels/design.md`; declared/ (each declared workflow's main and page halves, its
                 actions and auto-start countdown, and `fixtures/sample-auri.json`, the two sample workflows, Build and
                 Spike, that `sampleDeclared` reads under the sample plugin's name (`src/shared/sample-plugin.ts`) or `demo`, for tests, the self-test and the
                 demo steps), plan/ (the plan capability: the plan fold, the watch of every copy of a plan folder across a
                 clone's worktrees, `set_workflow_plan`, the `plan-runs/<row>.json` report files and the plan side pane)
  unity-pool/    manifest.ts, contract.ts, main/ (watches `~/.local/state/unity-pool/*/state.json` into the `unity-pool.snapshot` slot, runs
                 `unity-pool hold|release|open` for the panel, gives chat its pools' clone folders, hands its self-test script, shows the sample pool `DEMO_POOL` while the demo step is entered), page/ (the clone badge under
                 each session row through sessions' `addRowPart`, the right-bar panel), layouts/ (the unity-pool
                 Layout contract and the built-in `default` layout); `docs/features/unity-pool/design.md`
  mailbox/       manifest.ts (the `bodyCap`, `sendsPerMinute`, `keepDays` and `layout` settings, and the page commands `mailbox.toggleMessage` and `mailbox.showAllMessages`), contract.ts (`MailMessage`, the
                 agent and event kinds with each event's typed `data`, `Delivery`, `Receipt`, `SendRequest`, `Transport`,
                 `MailboxMainExports` and `mailboxMainKey`, the `mailbox.receipt` event and the `mailbox.views` slot), main/
                 (the store: `messages/` and `receipts/` day files, `sequence.json` and `holds.json` in its plugin data, a memory
                 store for a demo stage, the queue rebuilt from the logs at start, day files past `keepDays` deleted at start and
                 daily by `retention-schedule.ts`; `reply-keeper.ts`: each row's reply in a turn that mail alone started, live or
                 read from its saved conversation, for the Messages section; `policy.ts`: `deliveryOf`, each kind's `interrupt`, `next-turn` or `record` for its recipient;
                 `reporting-lines.ts`: `refusalOf` and `managerCopiesOf`, read from `managers.everyRow` as a slot, so mailbox never
                 depends on managers; `delivered-text.ts`: the text a delivery hands chat, each message under the `[#<id> <kind> from "<title>" at HH:MM]` line that `src/shared/mail-envelope.ts` writes and chat's page and retro read back; delivery through the
                 `Transport` seam, whose one transport is chat's (into a running turn, a send at idle, a process start with the
                 message as its next prompt, the lead-in of the next turn), batching what waits for one row, and dropping the
                 `role-changed` mail (a `next-turn` event) a row is
                 owed when its new process starts, whatever starts it, since that process's instructions carry its current
                 role; the stop hold (`hold`, `release`); delivery also at a note turn's end (`chat.noteTurnFinished`); `dropOwed`, which drops a row's owed mail of a kind as `superseded`; no mail to a row whose turns are refused (chat's `ChatSessionInfo.blocked`) or one the user interrupted, a `signed-in` event to each row a working login frees (chat's `unblocked` for `signIn`), waits of 30 s to 15 min between other returns, and a retry that names mail the conversation already holds (chat's `mailKept`) in one line; the `send_message` and `read_messages` tools through sessions'
                 `contributeTools`; the guards; the main exports `send` for app senders and `messagesOf` for auto-retro and the managers stop gate, and `holdResults` and `releaseMessage` for the per-message result hold (a message's `held` state, tied to the sending turn; its suffix at delivery lives in memory only); a stored `worker-stopped` event without the `StoppedWorker` fields `facts`, `gate` and `flagged` (checks' worker facts, the gate's outcome, the flagged streak) is read back with `null`, `null` and `0`, and the mailbox's main reads `checks` for them),
                 page/ (the Messages section in every session's hub through chat's `addSidePart`: the session's own messages,
                 and on a manager's session every message to or from its workers, drawn by the `layout` setting's mailbox layout; `block-line.ts`: what blocks a session, on its row), layouts/ (its
                 Layout contract and `default` layout); `docs/features/mailbox/design.md`
  board/         manifest.ts (the `claimMinutes` setting), contract.ts (`BoardRow`, `BoardLock`, `Claim`,
                 `boardMainKey`, `BoardHookRequest`), main/ (the board fed from chat's session state, sessions' activity, workflow flows,
                 `unity-pool.snapshot`, `managers.everyRow` and git through `services.git`, read fresh at each `refresh`, else only for a
                 clone holding a session's uncommitted write, after a write, a session opened, a turn's start or end, a finished background task or a
                 tool call that may change git, or before an edit warning names a file in it, at most once per two seconds per root; claims in `claims.json`, advisory and timed, an expired one gone from every read at once;
                 the ledger writer lock's live holder, read by running `decision lock-holder` at each refresh; the touches, each uncommitted file's writing session; the `read_board`, `claim` and `release_claim` tools; the
                 `board.pre` and `board.post` hook handlers through sessions' `addHookHandler`); `docs/features/board/design.md`
  managers/      manifest.ts (the `managers.toggleManager`, `managers.attach` and `managers.toggleAnswers` commands,
                 keys `<Leader>bm`, `<Leader>ba` and `<Leader>bf`, the `managers.takeOver` command, with no key, the page command `managers.toggleHubFold` (one of the Initiatives folds: Next or Done today), which acts on its run's target, else the focused pane's session, and the `layout`, `model`, `effort` and `role` settings),
                 contract.ts (`ManagersState`: each manager with its Answers forms switch, each
                 worker's manager; the `managers.state` slot, and `managers.everyRow`, which keeps the real ones beside a demo's for a main part that judges a row; `Initiative` and the `managers.initiatives` slot; the
                 `released` event and `ManagersChannel`), initiatives-model.ts (the pure grouping and order of a manager's cards into Needs you, In progress, Next and Done today, for a main part or a page), main/ (the initiatives reader (`intake-state.ts`: the pure parse of
                 `intake ledgers --json` and `intake show --json`; `initiatives-watch.ts`: runs them and watches the ledgers,
                 read only, as unity-pool's pool watch; the ledgers keyed to the manager row by session title: `ledgerByRow` maps a row to every domain ledger it owns, as a string[] root first, and the initiatives watch carries each domain's parent and relists on a `domain.json` change, and tells `domainFilesChanged` of a change to a domain's files other than its `intake.jsonl`); the board writer (`board-writer.ts`: the one place the app runs a card write, each write an `intake` run, moves waiting on one ledger together as one `intake batch`, each move alone when that batch was refused, with `--json` and `--since-renumber`, each free-text value one `--flag=value` argument so a value starting with `-` is not read as a flag, its lock and free-main waits (`INTAKE_LOCK_WAIT`, `INTAKE_COMMIT_WAIT`) set under the run's timeout, one at a time in call order, deciding nothing: `capture` opens a hidden captured card, `write` runs one card move and returns the tool's outcome, `written`, `unchanged`, `not-yet` or `refused`); the card wants (`card-wants.ts`: what the app wants on each card for the fields it holds, each linked session's cards as the card's rows, each card's plan folder and the unlink lines, the cards of closed sessions, a card a ledger read shows linked to a live worker of the reading manager taken in as a launch link (`takeLedgerLinks`, in each read of `readDomainLedgers`), and each part's own `answer`, `review` or `input` waits, kept in `managers.json`, a renumbered id rewritten in place) and the card sync (`card-sync.ts`: sends the moves that bring the ledger to the wants, at a want change what the card's last read lacks plus its pending unlinks and clears, and after each read what that read shows a card lacks, nothing at its start before the first read; it judges each card by its ledger's state in the listed snapshot: `read` (sends what the last read lacks), `unread` or `unreadable` (writes nothing, holds its wants and events to the first read showing it read, the unreadable ledger's manager hearing once per outage as a `ledger-unreadable` event) or unknown (no listed ledger or alias names it: refused at once); each read renames a card id on a domain's alias to its folder's, and clears an `answer`, `review` or `input` mark no want names only on the ledgers this app's own managers own, never the `answer` a changed or disproved verdict set (`isVerdictWaits`), to which it sends no `answer` want or clear while a read shows it (nor does it send any card one while the card's last read is older than its last landed write or its last failed `verdict`, or while a `verdict` event on the card runs); the `start`, `close`, `install` and `verdict` events go once each, `event` returning an `EventTries` stream of tries, `{ outcome, isFirst, isLast }`, the sender's first marked, ending at the settled outcome, `written`, `unchanged` or `refused`, a `not-yet` or `failed` try sent again; it holds a `not-yet` move for the card's next change, sends a refused link, close or install to the manager as a `card-refused` event through the mailbox, a refused waits, clear, plan, unlink or start only logged, a refused verdict told by its sender; the app never decides a write from its read); the card moves (`card-moves.ts`: the wants and events a linked session's turn, held stage and open form make on its cards); the install asks (`install-asks.ts`: the open install cards the running app's version satisfies); the plan folders (`plan-folders.ts`: which cards' plan folders are a reported folder, across a clone's checkouts); the plan links (`plan-links.ts`: links a session that reports a plan folder to the cards built from it and sets, clears and rewrites their `plan`, a plan reported before the first good list matched once that list is shown); the stopped line (`stopped-line.ts`: the line an unlink leaves saying where a closed session stopped); the session closes (`session-closes.ts`: which cards a close stopped, a card a finished result is closing aside, who is told in `cards-stopped`, the reads and their deadline, and the wait of a resume for a running close of the same session, which takes back kept cards whose ledger is not read then, their link held until it reads); the ledger folder (`ledger-folder.ts`: the one rule that a ledger alias names its folder's ledger); the capture (`capture.ts`: each message the user typed to a real manager becomes a hidden captured card in the manager's first ledger, through chat's `typedSent`, which fires when the message is written to the agent, not when chat accepts the send) and the route gate (`route-gate.ts`: the `managers.routeGate` hook handler that answers the `route-gate` Stop hook, blocking a manager's stop twice at most in a row while a captured card is not routed, then wanting its `input` waits so it shows unrouted and waits on the user); the result cards (`result-cards.ts`: sends the `close` of each card of a linked worker's done, pushed result whose `You need to:` holds only `install` items or `nothing`, and opens the install card its `You need to:` item starting `install` asks for on the first written close, else on the worker's first card, at once for a pushed result whose cards stay open, none while the app stops; and `judge` records each entry of every linked worker's result's `Judged:` line (`judged-entries.ts`: `judgedEntriesOf`) as that card's `verdict` event, ahead of the closes, an entry that does not read or that intake refuses going to the manager as a `verdict-refused` event; `close`, `openInstall` and `judge` are its three calls; it posts nothing to chat); the form card waits (`form-card-waits.ts`: each card a manager's open form names, read from forms' `forms.cards` slot, wants `answer` waits until no open form names it); the reset list (`reset-list.ts`: once per plan usage reset of a manager's profile, read from `usage`'s snapshot and kept in `managers.json`, a missed reset sent at the next start, one `reset-list` event through the mailbox naming the cards a fresh read of the ledgers shows parked until the reset); the domain status (`domain-status.ts`: `nextDomainStatus` finds the manager rows no domain charter in the last good `intake ledgers` list names, domain pending, none before the first good list; `domainPendingNote`, the note a pending manager gets as a `domain-pending` event through the mailbox once per pending spell and pinned at each of its process starts while pending; `LAUNCH_REFUSAL`, `CARDS_REFUSAL` and `attachRefusal`, the texts that refuse its workers; main's `start.ts` publishes the status in the slots `managers.domains`, each manager's ledger names, and `managers.domainPending`, the pending rows, both declared in `contract.ts`, and registers the launch check through chat's `addLaunchCheck`, which refuses a pending manager's `start_session` of a non-manager, and a real manager's start of a non-manager that names no `cards` (`CARDS_REFUSAL`), while a start in a role of the `cardFreeRoles` setting (by default `artifact-publisher`; a launch with no role takes chat's default role) needs no cards and is still linked as the manager's worker; `managers-state.ts`'s `attach` refuses an attach to a pending manager); the decisions beyond the standing instructions (`decisions-beyond-standing.ts`: `BEYOND_STANDING` and `PASSED_DOWN_BEYOND_STANDING`, the standing reads with `--not-kind process` in place of `--kind process`, `decision show <node> --own [--passed-down] --not-kind process --brief --qualified`), the decision blocks (`decision-blocks.ts`: the headings `Standing instructions (<node>)` and `Pinned and open decisions (<node>)`, each block's `Not shown:` line, the unread entry of a node with no good read, its `Not read:` line under the heading, the one entry per kind before a good ledger list, and which text is loud) and the decision section (`decision-section.ts`: the presenter section `Decisions:` of a manager's form hand-off, per item the decisions its research cites and the top `decision search` hits across the manager's domains); the domain tree (`domain-tree.ts`: `chainOf`, `rootFirst` and `nodesOfDomains`, the nodes on a row's domains' chains, root first, each once, owned or an ancestor); the domain rebind (`domain-rebind.ts`: a real manager row's title change runs `decision rebind <domain> --manager "<new title>"` for each domain its old title held, and the row keeps those domains through `ledgerByRow`'s `movingDomains` until the good list names the new title); the held reads (`held-reads.ts`: `createHeldReads`, a keyed read's last good value, one read in flight per key with one repeat after a request during it, a failed first read retried by `ensure`, `follow` reading only what is new, failed or past its `goodUntil`, `reread` one key again, and told through `endedUnread`, `dispose` aborting the reads) and the domain blocks (`domain-blocks.ts`: an adapter over it, the domain block source, one seam that runs a domain program per node and keeps its last good read, `notShownOf(domain)` giving the count of records in force the block does not list, from the source's second run with its `everyRecordFlag` (`--unpinned`), `isProgramMissing(domain)` telling a domain unread because the program is missing, and exporting `headedBlock` and `recordCount` to its sources, with adapters for the decisions beyond the standing instructions, the standing instructions (`standing-instructions.ts`: an owned node read with `decision show <node> --own --kind process --brief --qualified`, an ancestor with `--own --passed-down --kind process --brief --qualified`, rerun when that domain's own files change (`domainFilesChanged`) and, at the next ledger change, once a record's end date passed or a read failed, never for a card write, one `Standing instructions (<node>)` block per node pinned after the manager rules at each manager-role row's process start) and the worker rules (`worker-rules.ts`: `decision worker-rules <node> --show` for each node on the chains, a block headed `Rules from <node>:`, pinned in the worker note root first; `createWorkerBriefs`, the other adapter over held reads, reads a node folder's `worker-brief.md` as a block headed `Brief from <node>:`, pinned after that node's `Rules from` block); the pin marks (`pin-marks.ts`: calls chat's `pinsMoved` for each running manager's or worker's row whose loud blocks differ from those last seen on it, and for a running row marked before that is no longer either; a row's key is dropped at its process end); `coalesced.ts`: `createCoalesced`, which runs the pin check once a burst of ledger writes settles, 2 s quiet or 10 s after the burst's first request); the worker decisions (`worker-decisions.ts`: `createWorkerPackets` builds one `Pinned and open decisions (<node>)` block per node on the chains of a worker's card domains, root first, from the node's standing and beyond-standing reads (both `--brief --qualified`, an ancestor's `--passed-down`), each record printed once across the blocks, its `Not shown:` line adding both reads' counts, its heading and `Not read: run decision show <node> --own [--passed-down] --brief` for a node whose read ended with no good one held, and gives a worker's card nodes, its card labels and its `WorkerPacket`, the cards line, card blocks and decisions blocks; the launch check starts a launch's card-domain read); the worker note (`worker-note.ts`: the note a worker carries at each process start, as separate blocks, in order the head with the cards line, the pinned rules, a block per card, each node's `Rules from` then `Brief from` block, the decisions blocks); the card blocks (`cards-block.ts`: one per card of a worker, `Your card <id>:`, then its title, request, goal, done-when lines and plan); the
                 Manager flow set on each manager row through workflow's `setBase` (`manager-flow.ts`: its stage and need-you count; main reads each manager row's top activity from `sessions.activity` for the stage's Waiting on you), the
                 managers and their workers' links in `managers.json` (`managers-state.ts`, `managers-store.ts`); the real managers' row ids written to `manager-rows.json` in the app's endpoint folder for the agent-guard hook (`manager-rows-file.ts`); a row is a manager exactly while its chat role is the `role` setting, so the tag sets that role (chat's default role on an untag) and each role change brings the record in line; a launch's
                 `startedBy` linking the new row as its starter's worker, the end of a link at the close of either
                 row, the presenter route that sends a worker's forms to its running manager for review, with its
                 hooks (`hooks.ts`: the switch line and `review-note.ts`'s pointer to the pinned manager rules at `before-user`, the answer
                 review at `after-user`, the nudge at `turn-end`, a worker's turn end); the worker stop events
                 (`stop-reports.ts`: a manager, resting or running, gets a `worker-stopped` event through the mailbox for each worker turn end, which wakes a resting one only when it needs the manager (the run ended with no terminal action, that is no result, blocker or question to the manager, no answer to it with no open work left, no open form of the worker's own and no plan hold the run began, and none of the worker's own subagents or background tasks runs; or a flagged waiting stop with no terminal action after `flaggedWakeStreak` flagged run-ending stops in a row) and otherwise leads its next turn, and skipped while the worker's stage is held for this manager's review (`isHeldForReview`; a stop whose flow still shows a running turn waits for the fold, at most `STOP_REPORT_SETTLE_MS`, 6 s), a `worker-ended` at its process end (needing the manager only when the process ended with no terminal action mid-turn, or crashed while the worker waited on its own work) and a `worker-stalled` at each `stallMinutes` mark a held wait still runs, naming each subagent and task waited on, its state and last activity, waking the manager once per wait when the worker made no commit since its last stop and once per finished turn that still waits when nothing it waits on still runs; a wait that ends with no turn after it for 60 s runs the mark at once; `waited-work.ts` holds what each row waits on, in memory, from chat's agent events, and reads each task's processes; an event that repeats the worker's last to its manager is not sent; a `worker-stopped` also carries the worker's facts from checks' `factsOf` (waited on for 5 s), the stop gate's outcome and its flagged streak: `Checks:`, diff, deleted and skipped tests, commits with push state, `Stop gate:` and, when the streak is past 0, `Flagged stops in a row:` lines; a facts read that timed out or failed leaves `facts` null; chat's `turnFinished` reaches the stop gate before the reports, so a stop that went through unjudged closes the gate's window and a standing block becomes a flagged let-through);
                 (`result-hold.ts`: a linked worker's `result` to its manager is held through the mailbox's `holdResults` until the stop report of its turn, then released with `Stop of this turn:`, the follow-ups block and the `Stale cards:` block (from the same cards read, left out at a `staleCardHours` of 0 or below) appended to the manager's copy only; the 60 s cap, a closed worker or manager also release it);
                 the review reminder (`review-reminder.ts`: one `review-reminder` event through the mailbox when a manager's turn took in held worker forms and left them unreviewed, held while the manager's own subagents or background tasks run and sent at the first turn end with none, their end at idle, or the process end, naming each once, with a stages paragraph (the event's `stages`) naming each worker stage held for its review once per hold, and at the part's start, once the load and chat's restore settle, one message per manager naming the taken-in forms already held for it; the seed sees no flow, so a stage held in an earlier app run is named as it lands only when its hand-off was already taken in, and any other gets a fresh or owed `stage-held` from workflow);
                 `carried-prefix.ts`: a restart marks a manager, drops its owed `review-reminder` mail and sends none while
                 marked; its next message leads with a send prefix naming each taken-in form and held stage. The mark ends
                 when that message is delivered, when the restart ends with no such message in flight, or when the row is
                 cleared or closed;
                 every real manager row chat-only through chat's `addChatOnly` (no mailbox rows, the composer's box alone);
                 the role note (`role-notes.ts`: a running row whose role changed gets a `role-changed` event through the mailbox, one short line, which leads its next turn); the pinned manager rules (`agent-plugin/rules/manager.md` and `worker-of-manager.md`, read at plugin start and again at every tag, the latest read kept, `manager.md` carried through chat's `addRowInstructions` for a manager-role row, the `manager-reference/` files never pinned but read on the triggers `manager.md`'s table names); the manager controls (`manager-controls.ts`: the tag sets the row's model and effort from
                 `managers.model` and `managers.effort` through chat's `pickControl`); the manager exemption
                 (`manager-exemption.ts`, through agent-commands' `addRiskyExemption`: a manager's main agent runs every
                 risky `sessions.*` and `workflow.*` command with no Allow); the worker note and rules (`worker-note.ts`, carried
                 through chat's `addRowInstructions` at each worker process start); the stop hold (a `turnFinished` with `stopped` on a real manager calls the mailbox's `hold`; `move-on-tool.ts`: the `move_on` tool, and the `managers.moveOn` command, release it through the mailbox's `release`; `hold-note.ts`: chat's send prefix that leads each held manager's turn with a `[Stop hold]` line naming the mailbox's `heldCount`); `tell-user-tool.ts`: the `tell_user` tool, which marks the manager's row and which the page registers with chat's `addMessageTool`; `hold-note.ts`'s hold reminder: the `managers.holdReminder` hook handler that answers the `hold-reminder` Stop hook and sends back a held manager's reply that does not name the hold; `completion-check.ts`: the `managers.completionCheck` hook handler that answers the `completion-check` Stop hook from a per-turn tracker of the turn numbers since the last turn end and the main agent's calls that reach the user, and sends back once a real manager's mail-only turn that took in a worker's `result` with `Status:` `done` or `blocked` (its receipt placed in one of those turns) and told the user nothing; `stop-gate.ts`: the `managers.stopGate` hook handler that answers the `stop-gate` Stop hook for a manager's worker, blocking a stop twice at most while the turn ended with no terminal action (`SILENT_STOP_LINE`) or the work since its last stop that went through (a window, its roots' baselines read at its first turn) changed a clone and reported nothing, or left a check the change needs failed, stale or never run, and keeping the outcome for the worker's stop event; `forward-approval.ts`: the `managers.forwardFormApproval` and `managers.forwardChatApproval` commands, which post an approval the user gave the manager in its form (forms' `approvedActions`) or typed in its chat (chat's `userTyped`) into its own worker as the user's own message; `take-over.ts`: the `managers.takeOver` command, which moves another manager's workers and Answers forms switch to the calling manager (`managers-state.ts`'s `tookOver`), closes that manager's row and retitles the caller, or takes over an ended manager (the `ended` record in `managers.state` and `managers.json`, written at a manager row's close and kept 30 days) by re-linking its former workers still open and free; its demo step's main half,
                 its self-test script, and `drive-actions.ts`: the `managers.seed` drive action, a manager with owned and
                 connected workers attached, and `seed-store.ts`: `seed.json` in the plugin's data, the folders the last seed made, which a seed after an app restart closes), page/ (the Managers section at the top of the side bar, each worker nested
                 under its manager on a slim row with its worker line (`worker-line.ts`), each manager row drawn brief
                 (`briefTopRows`: a high-level card) with its card line part `managers.cardLine` (`card-line.ts`: its
                 state, `compacting` included, and the `Needs you` tag while the mailbox view holds the manager or an initiative needs the user) and dragged into the user's order (`reorderTopRows`), a manager session's hub sections through chat's `addSidePart`
                 (`hub-sections.ts`: Initiatives, the stop hold first, then the Needs you cards each with a reason tag per thing it waits on, the In progress cards each with its newest open session, each card's last verdict as a line under its first (`verdictInputOf`), the Next cards and the Done today fold, from the plugin root's `initiatives-model.ts`), the `Answers forms` tag in the hub header through chat's `setHeaderTag`, the `at manager` row activity, the
                 commands and the manager picker, the toast of a manager's end, the demo step), layouts/ (its Layout
                 contract and `default` layout); `docs/features/managers/design.md`
  builds/        manifest.ts, contract.ts (the `BuildBackend` seam, `BackendKind`,
                 `BuildRecord`, the `builds.snapshot` and `builds.sessions` slots, `buildsMainKey`), builds-model.ts (the
                 pure fold of backend records, session links, set runs and offers into the slots, and the builds that
                 ended or started failing), main/ (the backend registry behind `addBackend`, the `backends` setting's
                 parse, the poller, the session links, set runs and offers in plugin data, the `build-finished` event to
                 the session that queued the build through the mailbox's `send`, a set's agent through chat's `launch`, the commands, its self-test script over a fixture
                 backend, its demo steps), page/ (Builds mode on `Space k m`, the row line through sessions'
                 `addRowPart`, the `building` activity, the hub's Builds section through chat's `addSidePart`, the offer
                 card through chat's `addComposerPart`), layouts/ (its Layout contract and `default` layout);
                 `docs/features/builds/design.md`
  builds-teamcity/ manifest.ts, main/ (the `teamcity` backend kind through
                 `builds`' `addBackend`, over the `teamcity` CLI: the one function that spawns it, and the parsers of its
                 JSON) → the only place the app spawns `teamcity`
  builds-local/  manifest.ts, main/ (the `local` backend kind through `builds`'
                 `addBackend`: each kind's command run detached in the game's clone, the run records in plugin data,
                 the progress estimate, cancel)
  system-stats/  manifest.ts, contract.ts (the `system-stats.snapshot` slot), main/ (polls `services.systemStats` while a
                 page shows the panel in a visible document, folds two samples into the snapshot with rates, groups and 60 s history, joins
                 `chat.session` pids with `sessions.rows` titles into one group per session's process tree, hands its
                 self-test script), page/ (the right-bar panel through `api.areas.rightBar.contribute` with `focus` and
                 `left`, hidden and shown by `Space v y`), layouts/ (the system-stats Layout contract and the built-in
                 `default` layout); `docs/features/system-stats/design.md`
  app-update/    manifest.ts, contract.ts (the `app-update.status` slot: none, available with its short sha, installing,
                 failed with the error), main/ (fetches `services.appBuild`'s clone every 15 minutes and on window focus,
                 decides in update-decision.ts, starts `install-app --ref origin/main` through
                 `processes.startDetached` with the per-OS line in install-command.ts, polls the exit-code file the line
                 writes, hands its self-test script over a fixture seed, shows a sample update in the button while the demo step is entered), page/ (the Update available button at the
                 title bar's end through `api.areas.titleBar.contribute`, shown only while the status is not none),
                 layouts/ (its Layout contract and `default` layout); the dev app bakes no commit and checks nothing;
                 `docs/features/app-update/design.md`
  visual/        manifest.ts, contract.ts, main/ (the session note it hands chat's `addInstructions`, the layout
                 registration), page/ (`html-fence.ts`, the `html` fence contribution: the "drawing visual…" card for
                 an open block, a visual frame for a closed one, its page read through main's `readPage` when the block names
                 a file; `visual-registry.ts` the source of each closed
                 visual on the page; `visual-width.ts` a visual's width, the agent's wide mark and its flip;
                 `visual-overlay.ts` and `visual-commands.ts` the full-size overlay and its `v` key on chat's
                 focused entry, opening at the first visual or picture in the cursor's block (`picture.ts`, a click's route too), `h`/`l` between visuals and `Esc` to
                 close, and the `w` key flipping that same visual's width),
                 layouts/ (the visual Layout contract and the built-in `default` layout);
                 `docs/features/visuals/design.md`
```

Each Claude Code or Codex session runs the `auri` plugin's `relay.py` (`agent-plugin/scripts/relay/`, whose README
states the tool contract, the saved-round file format readers of the saved files read, and the relay's side of the
channel). The README and the app's side of each contract change in the same commit. Each relay connection is one agent session, owned by the `sessions` plugin. A
connected session (one the app did not start, such as a terminal `claude` or Codex session) has no row in the sessions
sidebar until a plugin needs the user there: `mark` or `activate` adds its row, as a form opening does, and `release` closes it
again once every close guard allows, as the form presenter does after every form close, by submit, cancel or
any other close (the close guard of a session's other open form keeps the row). The user may also close the row,
which `mark` or `activate` brings back; it leaves for good when the session disconnects. A row `release` closed
while selected comes back selected when the session's next form marks it within 30 seconds (a back-to-back
round), unless the user picked another row first; later, it comes back marked. A session the app starts (`open`) is an
owned session: its row exists from start, the relay connection whose hello carries the owned row's app id (the hello's
`row_id`, when the row has no host session id yet, the hello carries none, or the two match) or the host session id the
owned session holds (the hello's `session_id`) joins that row instead of adding one, and the host session id moves when
the harness reports a new one (a newer relay takes the join from an older one still connected, as when the harness
restarts its MCP connection), and the row ends when its owner ends it: chat keeps
its rows through its own restart or reload, its stop `keep`ing each one for the restarted part's restore to adopt
(`OwnedSession.keep`), so the places of the session's tabs survive it, and across a relaunch, re-attaching each one whose process the session host still runs, and after a process
exits, resting until the next message, and ends one only when the user closes it (`docs/features/agent-chat/design.md` § Saved sessions). A relay
hello carrying a `hook` field is one request, routed to the handler a plugin registers with `sessions.addHookHandler`
and answered with one line, opening no session (the board's edit and commit hooks `board.pre` and `board.post`, the checks Bash-call report `checks.bashCall`, the workflow plugin's checklist gate, approval stop check `workflow.approvalStop` and stale-list gate `workflow.staleListGate`, managers' hold reminder `managers.holdReminder`, route gate `managers.routeGate`, worker stop gate `managers.stopGate` and agent guard `managers.agentGuard`). A plugin's close
guard (`addCloseGuard`) refuses a close while the plugin still has something open there (forms: an open round; primer:
an open primer; audio-picker: an open picker), since main, not the page, decides. The user's close key ends the hold
first: a tab or popup that `closesAtOnce` has the guard's `cancelHold` cancel the round, then the close goes through
with no prompt. The review's Cancel prompt is a different act: it cancels the round and leaves the session open.

The `auri` plugin's hooks (`agent-plugin/hooks/hooks.json`) run from the plugin folder a session started with, so a
session started before a change still calls the old script paths. Each hook command ends `|| true`: Python exits 2 on
a missing script, and a hook's exit 2 blocks the session's tool call or turn end. `agentPluginHooks_CommandsNameExistingScripts`
in `src/shared/agent-plugin.test.ts` pins that shape. A change that moves or renames a hook script leaves a stub at the
old path for one release, a script that exits 0 and prints nothing, and the next release removes it.

- **A plugin** is a folder in `src/plugins/<id>/`: `manifest.ts` declares its commands (each with a label, a group
  and the process it runs in), key scopes (each with the title help shows over its keys), settings (and
  `settingControls`, which binds a setting to its control kind: A setting), an optional `keys` field (binds and
  editor `remaps`: A key), an optional `demoSkip` (one sentence on why the plugin has no demo step: Intent), `designDocs` (the repo paths of its design docs, the main one first, `[]` for none) and the plugins it depends on (a built-in plugin's default keys sit in
  `src/plugins/keymap.ts`); `main/`
  and `page/` each export a part, the manifest with a start function that receives that process's plugin API and
  returns the handlers for the manifest's commands that run in that process, plus `exports` and `dispose`.
  `exports(consumer)` gives each dependent its own view of the plugin's exports, and every registration a
  dependent makes through it is filed with `consumer.track`, so the host undoes it when that dependent stops.
  `dispose` undoes only what the plugin API cannot see (A registration, below). The compiler checks every command that runs in a process has a handler there and
  every key names a declared command running in the key's process (page and editor keys a page command; app,
  global and intercept keys a main one). A built-in plugin's manifest joins `src/plugins/manifests.ts`, which main
  builds the served keymap, labels and settings from, and its parts join `src/plugins/main.ts` and
  `src/plugins/page.ts`, which the built-in plugin source hands the plugin catalog (A user plugin, below). A main part starts at app
  launch and a page part on every page load, and either starts or stops live after that. The plugin host's
  `start(ids)` starts the named parts in dependency order and throws, starting none, when one depends on a part not
  started; `stop(id)` stops the plugin's dependents first, in reverse start order, then awaits the part's `dispose`
  and disposes its registrations; `restart(id)` stops the plugin with its dependents and starts them again, new
  registrations and the same slots. A main part's `dispose` hears how it stops (`PartStop`): `restart` for a restart
  or reload that starts it again, `end` for a switch-off and a removal, `quit` for the app's quit. A part's optional `ready()` runs once every part of its process has started,
  and after a live start once the parts that start brought up have started: put work that needs its siblings
  started there, not in `start`. A part's optional `mayStop()` gives a reason in words the user reads when it must
  not stop now (a round is open); the switch asks it before a switch-off, and a restart and quit do not. Quit
  stops every main part this way, waits for every stop in every mode, and logs `quit is waiting on <ids>` after 5
  seconds; from its first task on main sends the page no plugin message: those stops end rows the next start
  restores, and a page told of it would save them as gone (panes, recency).
- **A registration** — a listener, a handler, a contribution, a scope, a mode, a timer, a watch, a command —
  returns a `Disposable` (`src/contracts/disposable.ts`), so a plugin can stop and start again. The plugin API
  records each registration a plugin makes through `api`, its per-plugin service views included (timers,
  `files.watch`, `processes.run`, editors and their ex commands, markdown fences and blocks, alert counts), and the host disposes them when the plugin stops. A
  registration made after the stop is disposed at once. A plugin's own `dispose` undoes only what `api` cannot see:
  DOM listeners on `window` or `document`, observers, animation frames, and promises it still waits on. A view's
  `dispose` undoes everything it drew or added outside its own root, since a stop removes the root and nothing else:
  an element appended to a parent it did not create, a listener on `window`, `document` or an element it did not
  create, an observer, a timer or animation frame, a Disposable handed back to it (a drawn part, anchors, a pushed
  scope, a child view) and an entry in state another module holds. A continuation a stop cannot cancel checks its
  part's `isStopped` (a view's `isDisposed`), which `dispose` sets as its first line, and a teardown of several steps
  that can throw runs them through `callEach` (`src/shared/call-each.ts`), so one throw skips none of the rest.
- **A disabled plugin** is one named in the core setting `plugins.disabled`: none of its parts run, and the list applies
  live. Main's plugin switch (`src/main/plugins/plugin-switch.ts`) takes each new list and follows the plugin
  catalog: a plugin that arrives starts, one that leaves stops as a switch-off does, and one with a new entry reloads
  with its dependents (A user plugin, below). A switch-off sets the applied
  list and pushes the served config before it stops any part, so a disabled plugin's binds leave while their handlers
  still exist; it then stops the page parts (the page answers over `bridge:plugin-parts`), then the main parts, and
  clears the owners' slots. A switch-on starts the main parts, sets the applied list, then starts the page parts. A
  restart sets the plugin and its dependents as the applied paused list, whose binds alone the served config drops, and
  pushes the served config before its page stop; it clears the list and pushes again after its main start, before its
  page start. The served config drops a disabled plugin's commands, binds and key scopes (`appliedCommands`, `appliedScopes` and
  `withAppliedList` in `src/shared/plugin-manifests.ts`), so help, which-key and Settings' keymap section list none. A
  plugin that a running plugin depends on is locked (`neededBy` names the dependents), and naming it is a config
  problem, so the last good config stays. A part's `mayStop` refusal is also held as a `settings.json` config problem,
  and the switch asks again every 2 seconds until the part lets go or the list changes. Settings' Plugins section
  (`src/plugins/settings/page/plugin-rows*.ts`) switches plugins from the `core.plugins` slot, shows what locks a row,
  and drive actions `core.stopPlugin`, `core.startPlugin` and `core.restartPlugin` do the same for a run. Each `core.plugins` row carries the manifest's `demoSkip` (`PluginStatus.demoSkip`, null with none), which the demo's coverage check reads. `runDisabledForNow()` on the switch (`services.pluginSwitch`) starts each built-in plugin that both the default settings' `plugins.disabled` and the user's list name, in memory, until its hold is disposed, so the demo shows the off-by-default plugins; it writes no config, and the last hold's dispose applies the user's list again. A view that
  can be switched off is its own plugin over a data plugin that stays on (`docs/features/chat-bar/design.md` § Optional
  plugins).
- **A user plugin** is a folder in `~/.config/wigley-ai-gui/plugins/<id>/`: `manifest.json`, an optional `main.js`
  and an optional `page.js`, plain ES modules that each export a named `start(api)`, typed with `// @ts-check` against the `.d.ts` files and
  `manifest.schema.json` the app writes to `plugins/_types/` at start, and an optional `layouts/default/`. From
  `main.js` or `page.js` the types come in with
  `/** @import { UserMainApi, UserMainStart } from '../_types/plugin' */` (`UserPageApi` and `UserPageStart` for the
  page), a dependency's contract with
  `/** @import { ChatMainExports } from '../_types/plugins/chat/contract' */`, and the manifest's type with
  `/** @import { PluginManifest } from '../_types/contracts/plugin' */`; `manifest.json` names its schema with
  `"$schema": "../_types/manifest.schema.json"`. The relative path follows the file's depth: a `.js` under
  `layouts/default/` reaches `_types` by `../../../_types`. The plugin
  catalog (`src/main/plugin-catalog/`) is the one live list of plugins: it merges the built-in source and the
  user-folder source, a user plugin with a built-in's id replacing the whole built-in, and the host, the switch, the
  config schema and the `core.plugins` slot read it. `validateManifest` runs at load the checks `definePlugin` makes at
  compile time. Main imports `main.js` from a per-revision copy of the folder; the page imports `page.js` on the
  `wigley-plugin:` scheme. A save reloads the plugin once the edits settle, when its files differ from the last load, and `core.reloadPlugin` (no default key)
  reloads it with no change; a reload stops its dependents too. A load that fails keeps the last good version and shows the error as a
  config problem and on its Settings row. Settings and binds under a plugin that is not loaded are kept and ignored.
  Each load copies the folder to `<userData>/plugin-code/<id>/<revision>/`; a plugin's first load in a launch deletes the revisions an earlier launch left, and `loadAll` deletes the copies of plugins no longer in the folder.
  A user plugin draws only through its layout kit and bundles its own packages
  (`docs/features/plugin-framework/design.md` § Runtime loader (Wave 4 step 3)).
- **A plugin talks** to its other process over its own channel (`api.channel`), typed by its `contract.ts`, and to
  another plugin through the exported API of a plugin its manifest depends on, or through events. The manifest's
  `dependsOn` has a `main` and a `page` list, each naming the plugins whose exports that process reads or whose
  events it hears there. A plugin reads a dependency with `api.dependency(key)`, where the key is the typed
  `DependencyKey` the provider's `contract.ts` exports for that process (`sessionsMainKey`, `sessionsPageKey`). The
  compiler rejects a key for the other process or for a plugin missing from that process's list. A plugin imports
  only `src/contracts`, `src/shared`, its own folder, and the `contract.ts` of a plugin its manifest depends on or
  reads, which types that plugin's exports, keys and events.
- **A slot** is a value a late reader wants, typed by a `SlotKey` in the owner's `contract.ts`: one value, keyed values,
  or keyed lists whose items are added or replaced by id. `api.state.publish(key)` gives the owner the only writer, and
  `api.state.read(key)` gives any plugin `get` and a disposable `on`; a layout reads through `kit.state.read(id)`. The
  core holds every slot in main's memory and mirrors it to the page, page-owned slots included, so the value outlives an
  owner's restart and a page reload, not an app restart. The page gets main's changes one synchronous run at a time:
  of the sets to a value slot or one keyed entry, the first and the last, and every delete, clear and list change,
  all ahead of any later message main sends it, the log aside. So a page listener never counts on a value between
  them. A plugin the switch turns off has its slots cleared (`clearOwner`); a restart keeps them. A page plugin keeps
  what a reload restores — a draft, a selected row, a view — in a `<id>.place` slot it writes as the state changes and
  reads at start (`chat.place` with `chat.draftImages`, `forms.place`, `primer.place`, `docs.place`, `sessions.place`,
  among others). A restore that settles after the part's start returns and can move the key base goes to
  `api.restores.track` (docs' reopened doc once its view shows, forms' and primer's open forms read, sessions' first
  placing of the panes), and `api.restores.onSettled` hears the restore window settle: every part its opener started ran
  `ready()` and none of its tracked restores is pending (`PageRestores` in `src/contracts/plugin.ts`). Restores belong
  to a restore window, which a page load or a live start opens: the page calls `pageHost.ready(); restores.partsReady()`
  once the page's parts started at load, and the `start` answer reopens the window before its parts start and calls
  `partsReady` after. A part that prunes the places of rows main does not hold prunes from `onSettled`, so the rows
  chat's restore reopens are in the mirror first. A key base change before the window settles is a restore's, so notes'
  restored popup stays open through it. `sessions.activity` clears itself at each page start, since its sources set
  their activities again, and `sessions.active` goes back to null until the first panes are placed. A new start
  publishes the same key and reads the last value. Slot values are JSON; what is not stays in the owner's closure. A
  main part whose manifest declares `readsEverySlot: true` reads any slot by id through `api.state.readAny` and lists
  the ids through `api.state.slotIds`, page-owned slots included; `agent-commands` alone declares it. A plugin that only
  reads a slot or hears an event lists its owner in the manifest's `reads`, which carries no start order. A value
  belongs in a slot and a moment in an event.
  The core's own slots are `core.mode`, `core.scope`, `core.theme`, `core.windowFocused`, `core.agentHarnesses` (each
  registered harness's label and declarations, keyed by harness id), `core.plugins` (each catalog plugin's label,
  origin, whether it runs, what depends on it and its load problem, then each plugin that failed its first load) and the
  two runtime command
  catalogs (`src/contracts/core-state.ts`) (`docs/features/plugin-framework/design.md` § Commands and state).
- **A command** takes at most one argument, declared in the manifest as a number, a string or a small record;
  a handler reads it as `context.arg`. `api.commands.run` works from either process, and the core routes it to the
  process the command runs in. `commands.register` and `keys.bind` add commands and binds at runtime as a layer under
  the user's `keymap.json`; `commands.intercept` wraps a command and `commands.onDidRun` hears it. A bind carries the
  argument as `arg`, checked at load. A click runs a command too: a layout's `kit.button(parent, label, command, { arg })`
  and `kit.command(qualifiedId, arg)` name one by id, and a view's own click handler runs the command a key would. A run
  also carries two optional session ids beside its argument, `targetSessionId` (the session the command acts on) and
  `callerSessionId` (the session whose agent asked), on `PageCommandContext` and `MainCommandContext` and across the
  page hop both ways. Only a command whose declaration carries `targets: true` (it acts on a session without that
  session's UI shown or focused) reads the target, and a target passes a mode-shown guard; a run that gives any other
  command a target is refused. The core router's and registry's runs and `commands.runFor` resolve `'ran'` or
  `'skipped'` (an intercept kept the handler from running); a plugin's plain `api.commands.run` resolves no value.
  `commands.runFor(id, arg, sessions)` is a reporting run, which rejects with the failure where `run` logs and resolves,
  a page handler's failure coming back to main with the done message; `commands.list()` gives every live command the
  process knows. A declaration's `risky: true` marks a command an agent runs only on the user's Allow, unless a
  plugin's exemption answers the run (`docs/features/agent-commands/design.md` § Risky commands).
- **An event** is published with `api.events.emit` under the publishing plugin's id (`closed` in plugin
  `sessions` is `sessions.closed`) and heard with `api.events.on` by any plugin; its payload type lives in
  the publisher's `contract.ts`, and the core has no events of its own: a part that needs
  its siblings started uses `ready()`. A state change a late reader wants is
  a slot, and an event is the moment: a note filed, a doc saved, a turn started or finished, a message sent, a help
  overlay opened. Each process has its own bus, and nothing crosses processes on it: a plugin's own
  channel does that.
- **The shell** is a registry of areas — title bar, activity bar, left bar, side bar, main, right bar, panel, status bar, overlay — laid
  out by one `ShellLayout` module in `src/renderer/shell/`. A page plugin may replace the layout through the shell
  API (`shell.setLayout`); every contribution it makes returns a `Disposable`, and so does replacing the layout. The
  areas are the fixed set `AreaName` names, and a contribution carries an order and an alignment. Reworking the window's structure is
  editing the default layout or adding a plugin; track sizes are theme tokens, except the side, left and right bars' widths, which
  open at their tokens and then are the user's, resized through the split core and kept in `uiState`
  (`shell.side-bar-width`, `shell.left-bar-width`, `shell.right-bar-width`). The left bar (between the activity bar and
  the side bar) and the right bar (beside `main`'s end) belong to no mode: each sits in place across every mode, stays
  hidden while empty, and takes contributions through `api.areas.leftBar` or `api.areas.rightBar` (a `BarArea`); a
  contribution with rows to act on passes `focus` with it, which sets its own key scope and cursor, and `left`, which
  the core calls when its turn ends, and becomes a stop for the core's focus keys (`BarOptions`). In a window too
  narrow for every bar beside `main`, the side bar narrows to its least width first, then the left bar, then the right
  bar. Once the left bar would go over beside a side bar at its least width, the side bar is crowded
  (`isSideBarCrowded`) and lays out as in a narrow window, hidden or opened over the content, so it never lies beside
  under the left bar; the left and right bars then widen into the room it gave up and narrow again, in that order.
  The left or right bar lies over when the room left for it is less than its least width and `main`'s, the right bar
  over `main`'s end and the left bar against the activity bar over `main`'s start (a side bar over `main` is laid
  past it). Only the side bar resizes by keys; the left and right bars by drag alone.
- **A mode** fills the content sheet, and the core shows one at a time: a plugin registers its mode, with its icon,
  title, an optional side bar element, its suggested `place` in the activity bar and the `showCommand` whose key the
  bar shows, through the page plugin API, and binds the command that shows it
  (Sessions on `Space k s`, Docs on `Space k d`, Schedules on `Space k t`; pressed while its mode already shows, the same command toggles the
  side bar). The activity bar lists every mode in groups, by the plugins' suggested places or wholly by the core
  `shell.activityBar` setting, peeks its names on hover and pins open on `Space v p`
  (`docs/features/activity-bar/design.md`); the side bar slot shows the shown mode's side bar, and the mode's
  handle sets the title bar's context and the count on its activity item. In a narrow window — below 680 px, or with the left bar crowding the side bar,
  as the Demo panel opening can — the side bar opens over the content, and a plugin
  calls its handle's `picked()` when the user picks something in its side bar, which closes that overlay. The core tells the
  shown mode when its side bar hides (`sideBarHidden`) or opens over the content (`sideBarOpenedOver`), and its plugin
  moves focus out of or into the side bar there. A narrowing (by either cause) that hides the side bar from beside the
  content tells the shown mode only through `sideBarNarrowed`, which moves no focus (Docs closes its filter box
  there), so focus survives a narrow-and-widen round trip. A mode with a side bar gives `focusSideBar`, which sets the side bar's key scope and
  focuses its list, and every mode gives `focusMain`, which gives main's last pane back its scope and focus; the
  core's focus keys reach the side bar and the right bar only through these (A focus target, below). A hidden mode keeps its state,
  so leaving one never loses work in it, but it keeps no keys: each mode, each session tab and each session popup is told when it becomes
  the visible one (`shown`), a session tab also when it stops (`hidden`), and its plugin sets its key scope there.
  Sessions emits `tabShown` for each tab told it shows. A new full-window feature is a new mode, with no
  core edit.
- **A session tab** is added to a session by the plugin that fills it, through the `sessions` page export `addTab`:
  chat adds a Chat tab to each session it starts, and the `docs-session-tab` plugin (disabled by default) a Docs tab to each
  session when it connects. A session's tabs drop when its row leaves, closed by the user or ended, and
  each plugin forgets the session when its row leaves the `sessions.rows` slot (`followRows`); the user moves between tabs with `Option+o` /
  `Option+i` and between sessions with `Option+Shift+o` / `Option+Shift+i`. A tab names its Codicon (`icon`), and
  the tab bar draws it with the title as its tooltip.
- **A session popup** is a surface that slides up over a session's tabs while a plugin has something for the user,
  added through the `sessions` page export `addPopup` (`SessionPopupView` in, `SessionPopupHandle` out; one per id per
  session). Forms adds one for a session's rounds, primer for its primer and audio-picker for its pickers, through the
  shared `src/shared/page/session-form-popups.ts`, and disposes it when the last form leaves. A popup holds several
  forms and shows one of them: the popup order puts a form shown with `leads` (forms' Allow prompt) first, then the rest oldest first; with two or more forms a tab per form heads the popup, and the user picks the active one (click, or `gt`/`gT`, `<A-S-n>`/`<A-S-p>`); closing the active form shows the first form in that order, except that closing a leading form gives back the form and view it took over, unless the user picked another form meanwhile or another leading form is still open, and its status reads `<n> more` while
  others wait. `<Leader>bp`
  (`sessions.togglePopup`, scope `any`) hides and shows it; hidden, it leaves a bar at the bottom of the session's frame.
  An open popup is the visible surface and holds the key scope, and its `beforeClose` joins the tabs' close guards.
  A page reload brings back the popup of a round, primer or audio picker the last page showed, hidden when that page
  had hidden it. The sessions layout draws it through the `popup` and `popupBar` parts
  (`docs/features/session-popups/design.md`).
- **A session part** (`SessionPart`) is what a plugin draws for every session on a sessions surface: sessions hands
  it a wrapper and the session id, and the part draws through its own plugin's layout. It has the same shape as forms'
  `addCardPart`. A **row part** draws under every session row in the side bar, through the `sessions` page export
  `addRowPart`; the agent-lines plugin's working line, workflow's chip (the level badge, the stage tag, and the `No workflow`, `Working` and `Headless` tags), chat's run time and profile, usage's context meter and cache mark, managers' card line (a manager card's state and need-you count, brief only), unity-pool's clone badge, and the round status that forms and primer draw (`forms.status`, `primer.status`) are among them. A row part's optional `tooltip` joins the row's tooltip. A **bar part** draws in every session's tab
  bar, which moves with its session between panes, through `addBarPart`; the usage-tab-line plugin's per-session line
  is one.
  Information about one session goes in a session part, not on a shared bar.
- **A row activity** is the short state a session's row shows beside its title — a label holding its word (working,
  needs you, done, answered, error, ready to make, closed), also in the row's tooltip; the default layout leaves working off the title line, since the workflow chip's tag says it. A page plugin sets one per session under its own source id through the
  `sessions` page export `setActivity`, and the row shows the highest rank, so a new state is a registration in the
  plugin that knows it, never an edit to sessions. One that sets an `emphasis` also asks the row to catch the eye at a
  scan of the list: `raised` for a state the user may come to when ready, `urgent` for one blocked on the user. A **session title** has three sources (user, agent, first message) kept on the row;
  the agent sets its own through the `set_session_title` tool, and replaces the user's on the user's word through the
  `sessions.setTitle` command (`docs/features/session-titles/design.md`).
- **A composer part** is what a plugin draws above the Chat composer's box, through the `chat` page export
  `addComposerPart`, the same shape as a session part: chat hands each part a wrapper and the session id. The workflow
  plugin's strip and the agent strip are two. A part may offer a **stop**: `j` on the entry cursor's last stop (the
  newest pending row, else the last block of the last entry or an open last run's last step) hands the cursor to it, and the part holds
  its own key scope until it hands the cursor back. A chat-only row (a manager's) draws no composer part.
- **A side part** is what a plugin draws in the session hub beside the Chat tab's transcript, through the `chat` page
  export `addSidePart`: a composer part's shape plus a `title` and an `order`, and `build` also gets a handle that sets
  the section's summary. Chat draws each part's section frame, with the summary the part sets (`setSummary(text, 'accent')` draws it in the accent), keeps its collapse (a part marked `startsCollapsed` starts folded, and `uiState`'s `expanded-sections` keeps the part ids the user opened) and sizes the hub by a drag on its start edge or by Alt+Shift+h/l while the hub has the keys. The workflow plugin's side pane (one section per workflow, a plan pane or a checklist as the workflow's `sidePane` declares),
  the agent-skills plugin's list, the context-sources plugin's breakdown and the live-view plugin's stream are four. A part marked `shrinksLast` keeps its height while the others give theirs up, and one marked `keepsHeight` (the workflow's side pane) keeps its height ahead of every other, a `shrinksLast` one included. A side part takes no key scope and no stop: the hub is a pane of chat's
  own (Alt+l from the transcript or the box), whose cursor walks the section heads chat draws, `Enter` or `l`
  folding one.
- **A status part** is what a plugin draws in the Chat status line under the box, through the `chat` page export
  `addStatusPart`, the same shape; the usage plugin's spend is one. Usage's context line is a composer part. A
  chat-only row draws no status line.
- **A send gate** is a rule a plugin runs before chat main writes a message to an idle session, through the `chat`
  main export `addSendGate`. A gate answers a hold (`{ action: 'compact', reason }`), a `wait` with a function chat calls
  once the message is queued, for a rule that must run a program first, or nothing. Gates added with `first` are asked
  ahead of the others, and the first answer wins unless its `wait` ends `next`. Chat does the holding, so a new pre-send
  rule is a gate in its own plugin: `own-restart`'s is added `first`, `auto-compact`'s is not
  (`docs/features/auto-compact/design.md`).
- **A conversation id that changes on the same work** is `carried`: the row keeps
  its past ids, `sessions.hostSessionChanged` says so, and a check of whose form something is accepts the past ids through
  the one ownership function in `src/shared/agent-forms/`. A listener that does something it cannot undo waits for
  `chat.conversationCarried` (`docs/features/own-restart/design.md`).
- **A chat pane** is one pane of Sessions mode's pane tree (`src/shared/page/pane-tree/`, the sessions plugin its
  owner): it shows one whole session, tab bar included, and a session shows in at most one pane. The side bar drives
  the focused pane, and the visible surface, whose `shown` sets the key scope and whose `isVisible` reads true, is the
  focused pane's top open popup, else its selected tab; a tab in an unfocused pane is on screen but holds no keys. A pane keeps at least 280 px
  of width beside another pane and 160 px of height above or below one (`docs/features/chat-panes/design.md`).
  A **row with an owner** — opened with an `owner`, the plugin it belongs to; not the "owned session" of `open` — has
  no place in the side bar, the next and previous session keys or the pane tree: it shows only where scoped-agents mounts
  its chat view for the owner, through chat's `mountChat` (Practice's interviewer and Backlog's assistant, `docs/features/scoped-agents/design.md`). The start
  prompt's saved sessions leave out a session on such a row, and a `resume` whose `owner` differs from the held row's
  (no owner counting as one) rejects; scoped-agents then launches a fresh session.
- **A key** is a default bind in `src/plugins/keymap.ts`, the one file holding every built-in key (core and
  built-in plugins), naming its command and scope in full: `forms.nextItem` in scope `forms.review`. A bind is one
  vim-notation entry (`<Leader>ks`, `gg`, `<A-o>`) written once; the merge expands it into the page bind and the box
  bind it stands for, a leader bind into both and any other bind into the page bind, unless `where` (`page`,
  `box` or `both`) says otherwise, so the key engine reads page and editor binds as before. Keys never
  call code directly, so rebinding never touches a handler. Built-in manifests declare commands and scopes only; a
  manifest's optional `keys` is for a plugin from outside the repo. The keymap merges in layers — the default
  keymap, then each manifest's `keys` in dependency order, then the user's `keymap.json`, in the same entry format —
  where a later layer's bind replaces an earlier one with the same keys in the same scope and an `unbind` entry
  removes one; only a clash inside one layer is an error. A manifest's `keys` also takes `remaps`, in the user
  keymap's shape and layered the same way; main serves the remaps again without the disabled plugins' (`appliedRemaps`), so a disabled plugin's remaps
  leave and a paused plugin's stay, as they have no handler. Which key a bind takes follows `docs/keymap.md`, and its
  leader group is named in the file's `groups` for which-key (layered the same way, by prefix). Each process checks every keymap it installs, at startup and on
  each config change, for a key that names no registered
  command, and main and the page both reject a key bound twice in one scope. A page key may be a chord in vim notation (`<C-h>`, `<A-o>`,
  `<D-w>`; its key is a lowercase letter, a digit or symbol written as the character it types (`<C-/>`, `<C-?>`, never
  `<C-S-/>`), vim's names `lt`, `Bslash`, `Bar` and `Space`, Enter, Tab or F1–F12 (these two alone too: `<Tab>`,
  `<F5>`), or an arrow, Home, End, PageUp, PageDown, BS or Del with Ctrl, Alt or Cmd; `CHORD_NOTATION_RULE` in
  `src/shared/chord-notation.ts` is the rule). A chord matches the typed character, and the physical key for an Option
  chord where `platform.keys` says so (macOS, which turns Option+o into `ø`) and for a key that types no ASCII letter,
  digit or symbol (a Cyrillic layout's Ctrl+j); an AltGr press is typing, never a chord, where `platform.keys` says so
  (Windows, Linux). A chord bind fires inside a text box
  too, in every vim mode, ahead of the editor, except a key the editor takes itself (`EditorHost.takesChordKey`: an open completion popup's). A plugin's own text box may keep typed keys from the page keys while
  Tab, Enter, Escape and chords still reach its scope's binds (`textBoxInput`, `src/shared/page/text-box.ts`, which docs and settings share). An editor key carries a scope as a page key does and runs only while
  that scope is in force, so two plugins' editors may bind one vim key in different scopes. It fires in normal mode,
  or in insert mode with `mode: 'insert'` (one key the host can type unbound, today only `<CR>`, as in the chat
  picker's filter). Vim keeps one mapping per key sequence and mode for every editor, so a sequence bound in any
  scope runs nothing in the others (the page logs `<keys> has no bind in <scope>`; an insert key types as it does
  unbound, Enter breaking the line), and startup fails on two binds in one mode with the same keys in overlapping
  scopes or on keys that begin another same-mode bind's longer keys in any scope. Esc while a sequence waits cancels
  it and runs nothing.
- **Debug and testing keys** sit under `Space z`, so everyday keys stay clear of them (the layout previews under
  `Space z l`: forms' on `Space z l o`, the primer's on `Space z l p`, sessions' on `Space z l s`, chat's on
  `Space z l c`, agents' on `Space z l a`, workflow's (Build's sample session in every stage) on `Space z l w`,
  the audio picker's on `Space z l m` and explain's (one sample of each format) on
  `Space z l e`; the gallery's `Space z g`, which shows Gallery mode, and its `Space z s`, which swaps the shell to a
  test layout and back).
- **A key scope** in force is the top of the page core's scope stack: `api.keys.setScope` sets a plugin's base
  scope (forms' view), and `api.keys.pushScope` lays a scope over it until its `pop` (help's `keys.help`), so a
  modal view never fights the plugin under it for the scope. The pushed scope's `onBaseChanged` hears the set scope
  change under it, so a modal view can close when the view beneath it moves on (help closes on it).
- **A resize target** is the divider the core's resize commands (`panes.resizePaneLeft` / `Right` / `Up` / `Down`,
  `Alt+Shift+hjkl`) move. A view hands the core its focused pane's divider with
  `api.panes.setResizeTarget(target)` each time it sets its key scope, after `keys.setScope`: the right divider of
  the focused pane when it has one, else its left one, as tmux picks, and `null` when no split pane has focus. Every
  base scope change drops the target. A `ResizeTarget` (`src/contracts/panes.ts`) is one `nudge(direction)`, which
  returns false when the direction's axis is not its own (a side-by-side `Split` given up or down, a column `Split`
  given left or right) or its handle has no layout box (a stacked, start-hidden or end-hidden `Split`), so a hidden view divider passes the press on; every `Split` is
  one. A press goes to the view's target, then, when it returns false or none is set, to the outer panes' target, then
  to the side bar (left and right only); a press nothing takes logs `no pane divider runs <direction>`.
- **A focus target** is how the core's focus commands (`panes.focusLeft` / `Right` / `Up` / `Down`, `Alt+hjkl`) move
  inside a view, as smart-splits does between Neovim and tmux. A view hands it over with
  `api.panes.setFocusTarget(target)` beside its resize target, and every base scope change drops it too. Its
  `move(direction)` moves focus to the view's own pane that way and returns true, or returns false at the view's edge;
  the core then moves to the outer pane that way, then, at main's edge, to the **areas**: left to the shown mode's
  side bar through the mode's `focusSideBar`, right to the right bar's first contribution that took `focus`, Alt+j/k
  between such contributions in one bar, and back to main from either through the mode's `focusMain`. Left of the
  side bar, or of main while the side bar is no stop (hidden, or the shown mode gives no `focusSideBar`), Alt+h
  reaches the left bar's first stop, and Alt+l leaves it for the side bar while that is a stop, else for main. The core keeps which
  area holds the keys and resets it to main on every base scope change it did not make, so a click into main ends
  an area's turn; a left-bar or right-bar stop's turn also ends when the DOM focus moves out of its bar, to an element or to none (a click
  on no focusable spot in main), and the core then calls the contribution's `left` and blurs whatever the
  contribution still holds focused; focus gone to no element, or to an element whose view sets no base scope of its own
  as the focus move settles, also runs the mode's `focusMain`. Under a pushed scope
  the focus moving into its overlay leaves the turn running, and a disposed stop holding the keys gives main its keys
  back only once no scope is pushed. A narrow mode's side bar opened over main holds the keys as the side area. A bar stop whose `keepsTurn()` returns true (`BarOptions` in `src/contracts/plugin.ts`, `BarStop` in `src/renderer/pane-targets.ts`) keeps its turn through a base scope change it makes itself, as the Demo panel does while its step agent's pane holds the keys. A hidden side bar, left bar or right bar is no stop. Every move takes the DOM focus with it, so no box in
  the pane left behind keeps the caret. The core does nothing at the outer edge but log `no pane <direction>`.
  While a scope is pushed (a dialog, a confirm, a picker, help) the core asks neither and logs
  `no pane <direction> while a scope is pushed`: a move would change the set scope, whose `onBaseChanged` dismisses
  the pushed scope, or move focus behind it. **The outer panes** are the
  panes around the view, handed over by the mode that tiles them with `api.panes.setOuterPanes({ focus, resize })`
  and kept across scope changes until that mode sets null (Sessions mode's chat panes and Practice's interviewer
  pane and Backlog's assistant pane, each set while its mode shows). A
  view never binds `Alt+hjkl` itself: the key engine cannot hold a key in one scope and in `any` both. The split core draws each handle's
  resize prompt (`⌥⇧H ◂ ▸ ⌥⇧L`, shown on hover, during a drag and for a moment after a nudge) through the anchor
  function it is given: a view passes its `keys.anchor`, the shell anchors the side bar handle's prompt through the
  keys `mountShell` is given. A `Split` and the side bar's `SplitDivider` have `dispose`, which disconnects the observer, removes
  the drag listeners and disposes the prompt's anchors; a view that drops a split calls it.
- **A drop target** is how files dropped or pasted reach a plugin's text box: the view registers its element and
  `take(files)` with `api.drops.addTarget`, which returns a `Disposable`. The page core routes a drop to the innermost
  target under the pointer and a paste to the innermost target holding focus (else the one that last held it); a
  one-line input under the pointer or focused takes plain paths ahead of any target; a drop on nothing toasts
  `Nothing here takes files`, and no file drop navigates the window. A target inserts at its box's cursor through
  `TextEditor.insert`, keeping focus and the vim mode. A file's path comes from the Bridge's `pathForFile`; a file with
  none (a screenshot) is saved through `savePasted` first. What each surface makes of a file is
  `docs/features/file-drop/design.md`.
- **Key hints** read the merged keymap. The core draws every hint in place. The `keys` plugin keeps which-key after a
  pending prefix, the leader search on `Space /`, help on `Space ?` (`<Leader>?` in a box, and the title bar's Keys button), the `showHints` setting and
  the placement check. The app has no bottom key list: a key shows where it acts, as a game puts a button prompt beside the thing it moves
  (`docs/features/key-hints/design.md`).
  - **An anchor** is an element a view names, with the command it runs and the scope it fires in, through
    `api.keys.anchor`, which returns a Disposable. The core (`src/renderer/key-anchors.ts`) draws the KeyPrompt
    primitive into it, redraws it on each keymap change, draws nothing when the command is unbound or the keys plugin's
    `showHints` setting (`"keys": { "showHints": false }` in `settings.json`, which the plugin hands the core through
    `keys.setHintsShown`) is off, so the anchor takes no space, and hides it, keeping its space, until the page parts
    have started and while its scope is not the one in force (an anchor with no scope always shows). With the keys
    plugin stopped or disabled, hints show. A plugin draws no key
    hint of its own.
  - **The view places and styles each anchor** by one of four placement kinds (`DESIGN.md` § Keys and focus): an edge
    prompt, a cursor prompt, a control hint or a box hint. The parts around anchors — chevrons, edge prompts, box
    hints, stacks of one command's anchors, and recording and disposing anchors — come from
    `src/shared/page/ui/key-anchors.ts`.
  - **Vim's own keys** — the key sequences listed in `src/shared/vim-keys.ts` (`j`, `k`, `gg`, Enter, Esc, the `<C-j>` scroll
    keys and the like), in any spelling of them (`<esc>`, `<Return>`, `<c-j>`) — need no anchor and show in help
    only; a view may still anchor one, as Accept does with Enter. An anchor prints the command's first bind that is
    not one of vim's own keys, or its first bind when every bind is; the user's binds come before the defaults. Leader
    sequences show in which-key.
  - **Every other bind has an anchor.** At the end of a whole self-test run (a filtered run skips it; the
    `keys-check-placement` page event, named with the line's prefix in `src/shared/placement-check.ts`, which the
    runner and the plugin share) the plugin logs `[keys] unplaced <keys> <command> in <scope>`, once per scope and bind, for each bind firing in a
    scope that was in force during the page load whose command no anchor named during the page load, in that scope or
    with no scope, on an element seen on the page (connected when the anchor drew, hid or showed, was disposed, or at
    the check). Leader sequences and vim's own keys are left out. The self-test fails on that line, so a new
    built-in key ships with its place on screen. A target drawn only in some states (a ninth choice, a permission
    card, the Model and Controls chips) is placed by a self-test fixture state that builds it, shown or hidden; never
    by a stand-in element made only to satisfy the gate.
  - Every layout's `keyHint` and `keysFor` kit calls (`BaseKit`) keep their shape and route through anchors. The
    shell's kit takes any plugin's qualified command id, and its anchors show once the page parts have started.

  Every hint is drawn by the Kbd primitive through `formatChord` (`formatVimToken` for a text box's keys),
  which prints a chord for the platform the served config names: on macOS the modifiers and Return, Tab, Esc,
  Backspace, Delete and the arrows as glyphs (⌃ ⌥ ⇧ ⌘, ↩ ⇥ ⎋ ⌫ ⌦ ← ↑ → ↓) and every other named key, Space
  included, by name; elsewhere as words. Help prints intercepted chords (`chordName`) and accelerators
  (`formatAccelerator`) the same way. The core and the editor
  host report a pending prefix through `api.keys`; the editor host reads it from vim's pending input, behind
  `EditorHost`.

- **A theme** is a JSON file of a `palette`, `tokens`, a `reduced` block of overrides for reduced transparency, and
  a `colorScheme`; a user theme sets `extends` to a base theme and lists only the tokens it changes. Every token has
  a kind: colour, length, duration, number, shadow, filter or raw CSS. A core token is declared with its kind in the
  core token registry, and a theme with no `extends` sets every core token (the loader rejects one that misses any).
  A plugin token is declared with its kind and default in its manifest's `themeTokens` (qualified
  `<pluginId>.<token>`), so a theme written before the plugin still loads. A colour token may name another as
  `var(--wg-<name>)`, which the loader checks exists. Views read a token as
  `--wg-<name>` and never write a raw value (`DESIGN.md` § Tokens and themes). Built-in themes live in
  `src/config/themes/`; the user's own in the `themes` folder of the user config folder override a built-in of the
  same name. A broken theme keeps the last good one and shows its error.
- **An item kind** in a forms round — question, finding, memory review, or a plugin's own — is two registrations tied by
  one `ItemKindSpec` id (its wire keys `argsKey`, `bodyKey` and `resultKey`, and whether it is answerable): a
  `MainItemKind` (the kind's part of the `ask_round` schema, its validation, fingerprint, saved entries and results)
  through `FormsMainExports.registerKind` (`formsMainKey`), and a `PageKind` (how its saved entries restore, how its
  answers change and what Enter accepts, its text boxes, its card input and its rail place) through
  `FormsPageExports.registerKind`. The built-ins register the same way: `BUILT_IN_KINDS` in
  `main/kinds/formats.ts` from `main/kinds/<kind>/<kind>-format.ts`, and `BUILT_IN_PAGE_KINDS` in
  `page/kinds/formats.ts` from `page/kinds/<kind>/<kind>-card.ts`; each process keeps a registry
  (`main/kinds/registry.ts`, `page/kinds/page-kinds.ts`) that checks a registration and tells the rest when the set
  changes. Main re-contributes the MCP tools on each change, and the page re-derives every open round, keeping a
  departed kind's draft entries. A round's lists are records keyed by kind id (`Round.items`, `Round.bodyKeys`,
  `FormBody` and `AnswersPayload` by wire key), so a new kind edits no table. The page's round state sits in
  `page/round-model.ts` (types, the rail order), `round-answers.ts` (answers and picks; `findingActionOf` and
  `findingActionWord`), `round-draft.ts` (the saved body and the restore) and `form-state.ts` (the store and its
  reducer); the finding's pick rules are in `page/kinds/finding/finding-answer.ts`. The page hands a layout each
  kind's card input, and a layout draws a plugin kind through `cards.kinds[id]` or its `cards.other` (A forms layout).
  `memory_review` (wire keys `memory_reviews`, `memory_review_answers`; rail order 15, prefix `M`) is a built-in kind
  whose id sits outside `BuiltInItemKind`, so a layout draws it through `cards.kinds.memory_review` and the `LayoutCards`
  contract stays as it was; its spec and types are in `memory-review.ts` at the forms root, which main and page both
  import. The built-ins register in the order finding, memory review, question. It carries `research` under the
  question's rule (`main/kinds/research-field.ts`) and gets a manager's `pass_round` review as a question does.
- **A finding origin** — `caused`, `pre_existing`, `design`, `nit` — is one `FindingOriginSpec` (forms' `contract.ts`;
  the built-ins in `finding-origins.ts`) registered through `registerFindingOrigin` in both processes,
  `FormsMainExports` and `FormsPageExports`, each with the same spec: the card it draws as (Defect, Decision, Nit),
  the words of its sections, the fields it requires (`requiresSeverity`, `requiresProof`; `proof` is required on
  `nit` alone), its choice bounds, its meaning, its chip text and theme token, and the actions it offers with the
  card's word for each. Origins that share a card carry equal card-level fields. Main's parser (which rejects a choice
  opening with one of those words), the tool text (`main/kinds/finding/finding-text.ts`) and
  the page's card read the registered specs; a disposed origin is retired, so new rounds refuse it and open rounds
  keep reading it. An origin's chip colour is its qualified `themeToken`, which its plugin declares in its manifest's
  `themeTokens`. A saved finding entry carries `action_label` and `recommend_action_label`, the card's words for the
  picked and the recommended action, so retro reads them from the data. Every finding card shows all its choices grouped under the action each one names (`fix_now` when it
  names none), numbered down the card, and an action with no choices takes one number on its own header; picking a
  choice or a bare header sets the action, so choice and action are one pick. The recommended pick is tagged
  Recommended in the accent, and Accept (Enter) takes it: the user ruled out folding the alternatives away, since
  it biased answers toward the recommendation. A deferral action shows its `action_reasons` entry under its header;
  the tool asks for the entry of the recommended action, and accepts one for any deferral action the origin offers.
- **An agent harness** — Claude Code, and Auri and any ACP agent through the `acp` plugin (planned in `acp-adapter`,
  not built yet) — is an adapter behind `AgentHarness` in
  `src/contracts/agent.ts`, which a harness plugin registers through the main service `services.agentHarnesses`
  (the `claude-code` plugin registers Claude's); the registry publishes each harness's label and declarations in
  `core.agentHarnesses`, and no code outside a harness's plugin names its CLI, files, environment or ids
  (`docs/features/agent-harnesses/design.md`). The fake in `src/shared/`, registered by the composition root under
  the id `fake`, drives the tests and the self-test. The demo registers a second fake under the id `demo`, with `AgentHarnessInfo.unlisted`: a harness the app runs sessions on but never offers or polls, which the start prompt, usage polling, scheduling and the docs index leave out through `listedHarnesses`. A harness also prepares a run the session host starts later
  (`prepareRun`, which spawns and writes nothing but may look up the harness's program: the spawn with its opening
  stdin lines, carried env and unset names), declares the controls a
  new session starts from (`startControls`) and lowers a task's controls to the calling session's (`capControls`).
  The adapter alone reads its harness's output and turns it into chat entries, each carrying the raw
  events and `at`, the time it first appeared (stamped through the injected `Clock`, or read from the transcript for
  history), so a chat layout can show any field and the chat never parses a harness's JSON. The Claude adapter's
  readings of the CLI (`docs/features/agent-chat/claude-stream.md`): it reports permission mode `manual` as
  `default`, no event reports effort but `get_settings` does, `total_cost_usd` is cumulative per process, only a `control_request`
  interrupt keeps the process alive (SIGINT ends it), and a message written during a tool turn folds into that turn
  with no `result` of its own, so the adapter tracks each message by its client `uuid` (§ Message lifecycle) rather
  than counting results. Listing a folder's saved sessions and reading one into chat
  entries are adapter calls too (`listSessions`, `history`), so Claude's transcript format stays in
  `src/plugins/claude-code/main/transcripts.ts`. That format is undocumented and was measured on the installed CLI, so a
  resume that lists nothing or draws raw entries starts with `transcripts.ts` and a fresh look at a transcript's line
  shapes. A launch's `permissions` (`AgentStart.permissions`, `'default'` or `'auto'`) is a role-based choice that each
  harness maps to its own mode: Claude Code maps `'auto'` to `--dangerously-skip-permissions` with mode
  `bypassPermissions`, granted at launch only: a process launched without that flag refuses bypass. A launch's `role`
  (`AgentStart.role`, null for none) names a role folder; each harness reads its own file from it, Claude Code's
  `claude.settings.json` passed as `--settings` when it exists. Chat adds the role's rules to the instructions itself.
- **An agent event** — a subagent spawned or finished, a tool call, context usage, a compaction, a user message — is
  the harness-neutral record (`AgentEvent` in `src/contracts/agent.ts`) the adapter sends through
  `AgentProcessEvents.agentEvent` beside the chat entries, naming its agent (`main` or a subagent's id). Chat main
  forwards each owned session's as `chat.agentEvent`; the agents plugin and the Agent Tower read only these, never a
  harness's JSON (`docs/features/agent-tower/design.md`). A new kind of event is a new member of the union, added
  when a producer emits it.
- **A session control** — Claude's permission mode, effort and model — is declared by the harness adapter (id,
  label, choices, current value, and an optional `role`), and the Chat tab draws whatever its adapter declares. Chat's
  pick keys find a control by its role (`model`, `permissionMode`, `effort`), never by its id. A role gets its key as a
  command in chat's manifest (raw `m`, `e`, `o` in the chat scope; `<Leader>cm`, `<Leader>ce`, `<Leader>co` in the
  composer box, where raw keys are vim's); `c` (`<Leader>cc` in the box) lists every control, so a new adapter's
  controls are reachable before they get a key.
- **An agent form type** — a kind of form an agent opens and gets answers from, forms' round, the feature primer and the
  audio picker — is an `AgentFormType` (`src/contracts/agent-forms.ts`): how to parse the agent's args, fingerprint
  them, read the page's body back and build each reply payload, and optionally its submit message (`submitMessage`,
  `submitMessageSent`) and its own saved fields (`openFields`, `shownForm`, `fieldsAfterSave`), how a saved body and a
  reviewer's settles map onto the form the user is shown (`savedBody`, `shownBody`, `settledForm`), and the payload of a
  form a reviewer sent back (`reworkPayload`). Its plugin hands the type to the shared service in
  `src/shared/agent-forms/`, which owns the open forms of a session, the deadline, re-attach, hand-back and the
  saved-form files, and adds only its own MCP tools and page.
- **An agent form source** — MCP today, the wigley harness next — is an adapter that calls the form type's
  `AgentFormService`; it never reaches the store, the deadline or the window directly. It reads saved forms only
  through a function the composition root injects, as the layout preview reads saved round args through `savedArgs`.
- **A docs index source** — the machine index, one per live session today — is an `IndexSource` registered through
  the `docs` main export `addSource`, which returns a Disposable; the source's entries feed the docs write guard while
  it is registered. A plugin shows a docs view over a source through the `docs` page export `addView`, and opens a
  doc in Docs mode with `openDoc`.
- **An MCP tool** is contributed to the `sessions` plugin by the plugin that runs it, with a handler per session;
  sessions writes every contributed tool into `tools.json` and routes each call by tool name, so its MCP adapter
  names no tool. Before it runs a call, sessions asks each **tool-call guard** (`addToolCallGuard`, beside
  `addCloseGuard`), so a rule over calls is one registration. A contribution marks its tools main-agent-only with
  `{ mainAgentOnly: true }` (the workflow tools, `set_session_title`, the four scheduling tools, forms' review tools
  `pass_round`, `send_back_round`, `answer_round`, `release_round` and `return_round`, and managers'
  `tell_user` and `move_on`); chat's guard,
  which it registers through `addToolCallGuard`, answers a subagent's call of such a tool with a success that changes
  nothing. `contributeTools` returns a `Disposable`, and a contribution or its disposal reaches every live
  session: sessions starts or ends the contribution's tool session there and sends MCP
  `notifications/tools/list_changed`. A plugin whose tool text depends on a registry contributes again on each change
  (forms, on a kind or origin change), keeping its sessions' state. A contribution also declares each tool's answer
  while the app is closed, and whether the call replays onto its row when the app opens, through
  `contributeTools(…, { offline })`; sessions writes them to `offline.json` for the relay, and a tool left out answers
  that it did not run (`docs/features/scheduled-tasks/design.md` § With the app closed). A contribution names its
  tools' turn roles through `contributeTools(…, { turnRoles })` — `reports` (bookkeeping) or `waitsOnUser` (a form
  the user answers), every tool left out `work` — and a plugin reads them through `turnRoleOf`, never another
  plugin's tool list. A contribution names the tools whose call puts something in front of the user through
  `contributeTools(…, { reachesUser })` (managers' `tell_user`, forms' `ask_round` and `pass_round`, `open_primer`,
  `open_audio_picker`; never a tool that reads an answer back), and a plugin reads the mark through `reachesUser`.
  A plugin registers a preload source through `addToolPreload`, which names per session the tools the server marks to
  load up front; the relay's away-time `tools.json` list carries no preload marks. Stopping sessions leaves
  `endpoint.json` and `tools.json` in place, since the relay answers `tools/list` from `tools.json` while the app is
  away. Claude Code keeps the tool schemas a session started with, so a new tool reaches only sessions started after it
  lands. An agent reaches every app action through `agent-commands`' three tools, `list_commands`, `run_command` and
  `read_state`, so a new agent ability is a new command, never a new tool.
- **An ambient service** — the clock, timers, ids, the home folder, files (with watching), processes, git (main only), pull requests (`pullRequests`, main only, through the `gh` CLI), image re-encoding (`images`, main only), a picture of a visual (`visualPictures`, main only), the machine's CPU, GPU, memory, network and disk readings (`systemStats`, main only), what one process waits on (`processInspector`, main only, null where the app has no inspector), the windows the OS can stream (`screenCapture`, main only), starting the session host at login (`loginStart`, main only), the session's shells (`terminals`, both processes: main's `TerminalHost`, the page's `TerminalEmulator`), the demo step registry (`demoSteps`, both processes: the core owns it, so no plugin depends on `demo`), the plugin switch's `mayDisable` and `runDisabledForNow` (`pluginSwitch`, main only), the clone the app was built from (`cloneDir`, main only, null when none resolves), opening a link in the default browser, the Downloads folder and showing a file in Finder or Explorer (`downloadsDir` and `revealPath`, main only), how the app was started (`runMode`: live, self-test or drive), the `Platform` record of the OS the app runs on (`platform`, with the OS string as `platform.os`; a page reads the same record as `api.platform`) — reaches a plugin
  through `api.services`, filled in by the composition root, so a test hands the plugin a fake. Each plugin gets
  its own view of the services that hold something open, so stopping the plugin clears its pending timers, closes its
  watches, aborts its running processes and kills its spawned ones (a detached start outlives it), destroys its
  editors, drops its ex commands (`editor.defineEx`: after the drop `:name` reports vim's `Not an editor command` and
  its prefix is free again; the pinned engine cannot restore an earlier command, so `defineEx` refuses a name or prefix
  that names one of vim's own) and zeroes its alert counts. `services.log` is
  scoped to the plugin: a plugin calls `log(message)`, and the line shows as `[<id>] message` under its own id. The page's services add `picker` (the shared list picker,
  wired to the plugin's scope, log and overlay), `chooseFolder` (the native folder dialog, null when dismissed) and
  `openExternal` (an http or https link in the default app; main refuses any other). The page's home folder
  is the real path of main's, served in the config, so every view shows a folder under it as `~` through
  `services.homeDir`. A plugin cannot replace a core service: each is built at one place in its composition root, and
  plugins extend it through its seams.
- **A path** is handled through `services.paths` on both sides, the `Paths` contract (`src/contracts/paths.ts`)
  with a POSIX and a Windows adapter in `src/shared/paths/`, each composition root picking one: main by the OS it
  runs on, the page by the served `platform.os`. Page and shared code that joins, splits or shows a full path calls it,
  and so does every path compare in either process, so no plugin writes `/` into a full path or compares paths as
  strings; main-side code may join and split with `node:path`, which follows the OS main runs on, and a Unix socket
  path, which exists only on POSIX, is written with `/` and `path.posix`. Windows paths show with backslashes and the home folder
  as `~`, accept either separator when typed, and compare case-insensitively. A path relative to a scoped `Files`
  (plugin data) stays `/`-separated on every OS.
- **A setting** is a core setting in `src/contracts/settings.ts` and `src/config/settings.ts`, or a plugin's own in
  its manifest's `settings`. Each one declares a label and a one-line description by its dotted path, in
  `settingInfo` beside its default (`src/config/settings.ts` or the manifest), which Settings mode draws as its row;
  the compiler fails on a setting with no declaration. A setting's **control kind** is a string id on its row's
  `control` (`{ kind, choices }`): the built-ins are `number`, `string`, `boolean`, `choice`, `theme`, `json` and
  `layout`, and a manifest's `settingControls` binds a plugin setting's dotted path to another id. The settings
  page registers each kind through `SettingsPageExports.addControlKind` (how its row prints a value and edits it, in
  a box or the list picker); a row whose kind no registration holds prints its value as JSON and only resets. Main
  still checks a written value by its default's shape, whatever the kind. The `layout` kind picks from the layout
  names of the owner the path starts with, which the user config service's `read()` serves as `layoutNames`. The user overrides any of them in `settings.json` (plugin
  settings under the plugin id), by hand or from Settings mode. The ConfigStore rejects a `settings.json` naming a
  setting that no longer exists, and the app keeps no table of renamed settings, so a change that renames, moves or
  removes a setting also edits `~/.config/wigley-ai-gui/settings.json` to match, and the report names that edit. When
  it moves a layout setting to another owner or changes a layout contract, the report also names each user layout
  under `layouts/` that the change orphans or leaves on the old contract.
- **The user config folder** is `~/.config/wigley-ai-gui/` on both OSes: `settings.json`, `keymap.json`,
  `scheduled-tasks.json`, `themes/` and `layouts/`, each holding only what the user changes, shared by the stable and dev apps. Main's ConfigStore watches it and serves every new config to
  the page over the Bridge, so everything hot reloads: plugins read `settings()` and `keys.keymap()` with
  `onChanged` rather than keeping a copy, and a setting read only when something is created (window size, the claude
  command) applies to the next one. A broken file keeps the last good config and shows the problem as a title bar
  badge and a toast. Code that writes `settings.json` or `keymap.json` goes through the `userConfig` main service, which runs the
  ConfigStore's check on the new layer and refuses one that fails, so a write never leaves a broken file; themes
  are written by hand. App-written state, such as split widths, goes to the `uiState` service, never to the user's config.
- **A third-party tool** gets a contract in `src/contracts/` and an adapter folder of its own; the core hands
  plugins the shared ones (editor, markdown, fuzzy matcher) as services. Swapping it is a new adapter folder against the same
  contract, and one changed line in the composition root. Reach for a maintained library behind an adapter, and the
  upstream tool's own behaviour (vim's for keys, neovim's pickers), before porting a subset or writing custom logic:
  the user picks the established behaviour every time.
- **Plugin data** — files a plugin keeps for the user — lives in the plugin's own folder,
  `plugins/<id>/` in the app instance's user data folder, so the stable and dev apps keep separate data (in the
  self-test, `plugin-data/` in the temp home; in a drive run, in the run's own home). Main reaches it through
  `api.data`, the files service scoped to that folder, which refuses a path outside it. The page loads a file from
  it by the URL `api.dataUrl(path, revision)` builds on the `wigley-data:` scheme, which the page's CSP allows for
  scripts and styles; `revision` sits in the URL's path, so a changed module and every relative import under it load
  fresh. The scheme serves plugin data only: layouts load on their own `wigley-layout:` scheme and a user plugin's code on `wigley-plugin:`
  (`wigley-plugin://<id>/~<revision>/<path>`, served from the plugin's revision copy under
  `<userData>/plugin-code/<id>/<revision>/`, which the page's CSP also allows for scripts and styles).
- **A layout** is an owner's user-editable look; the owner is a plugin or the shell. Layouts live in the user config
  folder, `layouts/<owner>/<name>/layout.js` with an optional `layout.css`, shared by the stable and dev apps; each
  owner's built-in `default` is read live from the repo clone (`docs/features/layouts/design.md` § Live defaults).
  Main's core LayoutService watches that folder and announces each owner's set of layouts, each with its own revision,
  so saving one reloads only that one. A plugin's main part registers its contract text with `api.layouts.register` and
  its page part draws with `api.layouts.show`, handing over its built-in `default` layout, its reader and its setting;
  the shell registers with the core (`layouts.register('shell', shellLayoutTypes, 'src/renderer/shell/layouts/default')`
  in `main.ts`) and shows through the page host in `renderer.ts`. Each app writes `layouts/kit.d.ts` (the shared kit
  types) and `layouts/<owner>/layout.d.ts` at start. The page's layout host (`src/shared/page/layout-host/`) picks the
  layout (the owner's setting — `<plugin>.layout`, or the core `shell.layout` — and `default` when unset; each such row in Settings mode picks from the owner's layout names, its
  `layout` control kind), checks it
  with the owner's reader, draws each part, rolls back a part that throws and draws it with `default`, redraws on a
  reload, and refreshes every show on each config change. The page claims the Bridge once at start, so a layout reaches
  the app only through its kit, and no `window.wigley` holds the Bridge; this is no sandbox, since a layout shares the
  page's DOM. A layout draws every pane and every repeated row, card or entry; the app keeps selection, keys, scrolling,
  split widths, text boxes and editors. The root of every part a layout draws carries `data-layout="<name>"` and
  `data-layout-owner="<owner>"`, and each loaded layout gets its own stylesheet link, so a layout's CSS selects under
  its own name and restyles nothing another layout drew; the default's CSS is one link of its own, ahead of them. A
  loaded layout stays available while its revision is current, so a round naming one another round loaded draws with it
  at once. A view that needs agent data to show anything has a preview sample under `Space z l` for iterating its layout
  in place. A user plugin's `default` layout is `layouts/default/` in its own folder, which its main part registers
  with `api.layouts.register` and which the page reads live, as the clone's `default` is read; its page part draws a
  part through its layout kit with the show's `draw(part, parent, input)`, the way a built-in page part does.
  `docs/features/layouts/design.md` lists every owner and its surfaces.
  - **A part a layout leaves out** (not defined, or set to `undefined`) draws with `default`. A part may add only its
    root to its parent: one that leaves another node beside it falls back like one that throws.
  - **A list picker draws a layout's rows** (`drawRow`): the picker owns a drawn row's click, its `ui-row--action`
    class and mousedown handling, appends `trailing` when the row left it out, and runs the row's dispose before the
    row draws again and on close.
  - `src/shared/layouts/layout-contracts.test.ts` type-checks every owner's `layout.d.ts` against the shared kit, so a
    member that clashes with `BaseKit` fails the suite.
- **A chat layout** draws each entry kind through a builder that takes `(parent, entry, kit)`, appends its element
  to `parent` and returns it (`src/plugins/chat/layouts/layout.d.ts`). `ChatKit` extends the shared base kit
  (`markdown`, `card`, `statusDot` with `setDotStatus`, `sectionHeader`, `keyHint` and the rest) with chat's parts:
  `json`, `expander` (a collapsible card), `collapsibleCard`, `collapsibleRow` (the plain one-line collapsible a
  step row draws with), `edgeCard` (a card with a status edge),
  `permissionActions` (Allow once / Deny with their keys), and `images` (a user entry's thumbnails, which open the
  image viewer). Every part takes its parent first. Beside the entries, the layout draws the other Chat tab surfaces
  through parts that take `(parent, input, kit)` and return a `PartView`: `activity` (one run of the agent's steps,
  `docs/features/agent-chat/design.md` § Activity line), `working` (the activity dock in the session hub's Main agent
  section: the running turn, then its finished line, § Activity dock), `workingLine` (its one line in the composer's `working` slot), `sideSection` and `sessionFacts` (the hub's section frame and Session header),
  `queuedMessage` (one pending message's row, § Pending messages), `completionDescription` (a `/` completion row's description), `composer`, `statusLine`, `attachments`, `pickerRow`, `pickerHeading`, `signIn`, `reasonBox`, `closeConfirm` and
  `imageViewer`, each with a kit that extends the base kit (`activity`, `working`, `queuedMessage`, `pickerHeading` and `imageViewer`
  take the base kit itself). Beside the parts, the boolean `activityInTranscript` says whether the entry list draws
  the activity lines and their steps; a layout that leaves it out takes `default`'s, `false`.
  A user chat layout defines only the entry builders and the parts it changes: a kind or part it leaves out draws with
  `default`, with no toast. A user builder that throws draws with `default`; the entry toasts once per kind, naming what
  drew it: `default`, or a bare line when `default` throws too. An entry of a harness kind (`<harness id>:<kind>`)
  carries only `raw`. A plugin draws entries of any kind, known or a harness's, through the `chat` page export
  `addEntryRenderer({ kind, match?, build })`, whose `build` takes an entry builder's arguments. An entry draws with
  the user's layout when it names the kind; else with the plugin renderers, the latest added first, the first whose
  `kind` matches and whose `match` passes when given; else with `default`, whose `raw` builder draws a harness kind. A
  harness kind joins no activity run. A plugin draws a part inside an entry kind through the `chat` page export
  `addEntryPart({ id, kinds, build })`, placed by a layout's `kit.entryParts(parent)`: permission-review's verdict.
- **A forms layout** draws the forms view: the named cards (`question`, `finding`), `cards.kinds` (a
  builder per kind id outside the named cards: each plugin kind's, and the built-in `memory_review`), `cards.other` (the card of a plugin kind no layout in the chain has a `kinds` builder
  for), the `head`, `rail` and `review` panes, the rail's `railHead` and `railFoot`, the `pager` over
  the cards and the popup's `tabStrip`, and the cancel prompt's frame and body (`dialogFrame`, `confirmBody`), which the `forms.layout` setting
  picks, never a round. A finding's card, origin, action and severity are strings,
  since a plugin may register more. Its contract is `src/plugins/forms/layouts/layout.d.ts`: the input for each card and
  pane, and the kit of ready-made parts (sections, the choice list a question's card and an answerable plugin kind's
  card share (`choiceList`), grouped choices, answer controls, verdict, rail entry, save status, unanswered and item edges, review row,
  round note, send and cancel buttons, other plugins' card parts (`contributedParts`), the plain parts `card`, `tag`,
  `kbd`, `button` — a command id with its `arg`, variant and `keys` — and `sectionHeader`, and
  `command(qualifiedId, arg?)` and `keysFor(qualifiedId)`
  for any plugin's command), each of which keeps itself up to date. The app keeps which item is selected, the keys,
  scrolling, the split width, the cancel prompt's lifecycle, and the save state's text, which a layout places through `kit.saveStatus`. The built-in `default` layout is
  `layouts/default/layout.js`, plain JS that `// @ts-check` types against that contract; it defines every card and
  every part but the head, and draws the forms look. The user's forms
  layouts are folders in `~/.config/wigley-ai-gui/layouts/forms/`; a user layout defines only the parts it changes.
  - **Which layout draws what:** a card comes from the first layout defining its kind among the item's `layout`,
    the round's `layout`, the `forms.layout` setting and `default` (a plugin kind: the first `cards.kinds[id]`, else
    the first `cards.other`); a pane the same way without the item. One page
    module resolves this, so round-view names no layout. An `ask_round` naming a layout missing from the folder
    fails with the names the folder holds. A user layout counts as missing until the layout registry has listed it,
    which briefly it has not at app start and just after a new layout folder is written, so an agent retries such a
    refusal once.
  - **An agent wanting a look no layout has** writes a new layout folder, names it in the round, and lists each
    layout it wrote or changed in the context of a question on that round, so the user sees the file while its look is on screen.
  - **Reloads:** saving a layout's code (`.js`, `.mjs`), data (`.json`), image or font files redraws only the cards,
    panes and strips whose layout changed, and keeps every box with its text, cursor, vim mode and undo; saving only its
    style (`.css`) restyles in place with no redraw; editor swap and lock files do neither. A card or pane that throws
    falls back to `default`, and a reload that fails keeps the last good version of that layout.
  - `Space z l o` opens the preview round in the user's layout and selects its row; the round sends nothing and
    raises no notification or badge.
  - **Other plugins** reach the forms view through the page exports (`FormsPageExports` in
    `src/plugins/forms/contract.ts`): `activeRound`, `answers`, `addCardPart` (drawn where a card calls
    `kit.contributedParts`, else at the card's end), `addReviewColumn` (one `span.review-cell` per review row),
    `registerKind` and `registerFindingOrigin` (An item kind, A finding origin); forms' main exports the same two,
    and `confirm`, an Allow or Deny round on forms' confirm service, shown first in its popup (`FormsMainExports`). The page emits `roundShown`, `answerChanged`, `roundFinished` and `viewChanged`
    (`FormsPageEvents`, from `page/forms-events.ts`; `viewChanged` carries the `FormsScreen` shown), each logged as
    `[forms] event <name> …`.
- `npm run lint` runs `scripts/check-layers.mts`, which fails on an import crossing a boundary its rules do not
  allow. A plugin's rules are derived in `scripts/layer-rules.mts` from the folder convention and its manifest's
  per-process `dependsOn` and `reads`: its `main/` may import the `contract.ts` of each plugin in `dependsOn.main` or
  `reads.main`, and its `page/` those in `dependsOn.page` or `reads.page`. Each plugin's `contract.ts` is a layer of its own, with `src/contracts` and the
  contracts of the plugins it depends on or reads. `src/shared/paths` and `src/shared/followups` are allowed in every
  plugin root, `main/` and `page/`, and the four page kits (`src/shared/page` and its `ui`, `layout-host` and `file-drop`
  folders) in every `page/`. A plugin needing more, such as a `node:` package or an extra sublayer, gets an entry in the
  `PLUGIN_EXTRAS` table in `check-layers.mts`. The core layers `src/main/plugin-catalog` (node and file access, for loading a user plugin) and
  `src/shared/plugin-catalog` (pure manifest checks) are rules of their own. The script also fails when `src/plugins/main.ts`, `page.ts` or
  `manifests.ts` misses a plugin folder's part or manifest, or lists one twice. A new core layer or adapter gets a
  `CORE_LAYERS` entry in `check-layers.mts`, and the composition root's entry lists it. A plugin contract's
  `contract.test-support.ts`, the fixtures of its records (sessions' `sessionRow`), belongs to that contract's layer,
  so any file that may import the contract may import it. A plugin's test follows its
  folder's rules, faking a provider with `fakeDependency`; a test that must start a real provider part has a whole-file
  `sublayers` entry under its plugin in `PLUGIN_EXTRAS`. A page part test that draws a layout part starts the part
  with `startDrawingPagePart` (`src/shared/page/layout-host/page-part-harness.test-support.ts`), whose
  `layouts.show` draws through the real owner show; `startPagePart`'s `draw` throws, since `src/shared` may not
  import the layout host.
- It also runs `scripts/check-styles.mts`, which fails on a raw colour, length, duration or font stack in CSS or an
  inline style under `src/`, and on `backdrop-filter` outside `src/shared/page/ui/materials.css`. It judges every file under
  `src/` and takes no argument.

## Review

The user takes every recommendation in a review of this repo, apart from the findings that stop for the user: only
those go out in a forms round. The rule's one home is
`~/wigley-agents/WigleyRepos.md` § Review, which holds it for every wigley repo.

## README, changelog and boundary

Anyone can set the app up from `README.md` alone, and `CHANGELOG.md` tells them what each version changed, so both
stay true on every change:

- **README.** A change that adds, removes or renames a built-in plugin, a contributed MCP tool, a setting, an `auri`
  skill or a hook updates `README.md` in the same change, as does a change to install or setup steps. The Vitest
  test `scripts/readme-coverage.test.mts` fails when the README leaves out a built-in plugin id, a tool name, a
  setting path, an `agent-plugin/skills/` skill (as `auri:<folder>`) or an `agent-plugin/hooks/hooks.json` hook's
  event and `scripts/<folder>/`, each in backticks; its pin on the tool count fails when the tool scan finds fewer.
- **Changelog.** A change to app code — anything outside `docs/`, `.claude/`, `.agents/` and the root `*.md` files —
  or to `agent-plugin/` adds one line per user-visible change under `## Unreleased` in `CHANGELOG.md`, under
  `### Added`, `### Changed`, `### Fixed` or `### Removed`. `npm run lint:changelog`, part of `npm run lint`, fails
  when the branch changes such a file against `origin/main` and adds no entry line to `CHANGELOG.md` (an entry
  `changelog:release` moved under a version heading `origin/main` lacks still counts); with no `origin/main` it
  skips that check. `scripts/changelog-rules.mts` `needsEntry` holds the paths that need no entry; change both
  together.
- **Version heading on landing.** Landing on `main` runs `npm run changelog:release` in the branch before the merge:
  it moves the `## Unreleased` entries under `## <version> — <YYYY-MM-DD>` and bumps the version in `package.json`,
  `agent-plugin/.claude-plugin/plugin.json` and `agent-plugin/.codex-plugin/plugin.json` together, MINOR when Added,
  Changed or Removed hold entries and PATCH when only Fixed does. `wigley-push` runs it after rebasing the branch
  onto `main` and commits what it wrote as `Release auri <version>`, the branch's last commit before the secrets
  scan (`~/wigley-agents/tools/wigley-push/README.md` § Steps); the pushing session neither runs nor commits it.
  `npm run lint:changelog` fails when the three versions disagree.

**Boundary.** The app works for anyone, so no code names one user's setup: every personal binding comes from a
plugin's `auri.json` (`docs/features/feature-contributions/design.md`). The scan reads `src/`, `agent-plugin/`,
`scripts/`, `.claude-plugin/` and every root file but `AGENTS.md`, `DESIGN.md`, `LICENSE` and `package-lock.json`
(`README.md`, `CHANGELOG.md`, `package.json` and `forge.config.mts` included). None of them names `~/wigley-agents`,
`wigley-features`, `wigley-ai-marketplace`, a `wigley:` skill, the `wigley` plugin key, `WigleyCapture`, `capture.py`,
`plan.py`, a `unity-pool` install path, an email address at any domain but a reserved one (`example.com`, `*.invalid`,
`*.test`, …; `git@` is no address), a `/Users/<name>` home path (placeholder names such as `you` and `user` pass), or a
local name: this machine's git `user.email` and each `boundary.name` (set with
`git config --global --add boundary.name <name>`, for an employer, say) are read at run time, so the rules file names
no one.
Exempt, as tests, fixtures and sample data (`scripts/boundary-rules.mts` `isExempt`; change both together): files
ending `.test.ts`, `.test.mts` or `.test-support.ts`, any path with a `fixtures` folder, `src/**/demo-steps.ts`,
`src/**/selftest-fixture.ts`, `docs/features/**`, `agent-plugin/**/tests/**` and `scripts/boundary-rules.mts` itself.
`AGENTS.md`, `DESIGN.md`, `.claude/` and `.agents/` sit outside the scan. Sample data elsewhere names the sample
plugin through `src/shared/sample-plugin.ts`. `npm run lint:boundary`, part of `npm run lint`, fails on any such
name and prints its file and line.

## Running and testing

- **The stable app and the dev app** run side by side, so the user keeps working in the stable app while editing
  and testing the repo. A packaged app is the stable one; `npm start` is the dev one. `main.ts` decides this once,
  from `app.isPackaged`, as the app instance (`src/contracts/app-instance.ts`):

  ```
                      stable (installed)                 dev (npm start)
  shows as            Auri                               Auri Dev, with a Dev tag in the title bar
  user data, lock     <appData>/wigley-ai-gui            <appData>/wigley-ai-gui-dev
  relay endpoint      ~/.agents/wigley-ai-gui/           ~/.agents/wigley-ai-gui-dev/
  global shortcuts    registered                         none
  scheduled tasks     queued and fired                   shown and edited, never fired
  user config         ~/.config/wigley-ai-gui/, shared by both
  ```

  An agent session's relay finds the stable app by default. The dev app gets rounds from the sessions its own Chat tab
  starts, which the app points at its endpoint folder, and from a session started with `WIGLEY_AI_GUI_ENDPOINT_DIR`
  set to the full path of `~/.agents/wigley-ai-gui-dev` (the relay expands no `~`). The self-test's user data is
  `<appData>/wigley-ai-gui-selftest` and a drive run's its run folder's `user-data/`, both with Chromium's HTTP and code
  caches off, since no run reuses them (a dev start serves the page's modules from a fresh dev server URL), and on
  Chromium's fake audio output (`disable-audio-output`), whose timer runs the Web Audio clock even when the machine's
  output device renders nothing, such as a closed MacBook's speakers; a drive run points its Claude
  sessions at `<run home>/.agents/<instance id>`. "Auri" is only the name the app shows (`app.setName` at start,
  for the Mac app menu's items): the exe, the bundle and every path keep `wigley-ai-gui`. Under `npm start` the Mac Dock still says Electron, since Electron cannot rename
  the Dock label of an unbundled app.

- `npm run install-app` builds and installs the stable app from `main` (the updater passes
  `--ref origin/main`). It packages in a build-only worktree beside the git checkout, `.wigley-ai-gui-build`, so neither
  uncommitted edits nor the dev app's `.vite/build` are touched, and runs `npm ci` there when its `node_modules` is
  missing or the lockfile changed since the last one; the repo's `postinstall` (`scripts/node-pty-helper-mode.mts`)
  runs with it and makes node-pty's macOS `spawn-helper` executable. It copies the packaged app beside the install while the
  stable app still runs, then quits that app, never force-killing it: one still running after 15 s fails the install
  and leaves the installed app untouched, the staged copy waiting for the next run, which deletes it. Quitting ends
  no session: the session host keeps running from the old build (`docs/features/session-host/design.md`). On macOS
  it then swaps the copy in for `/Applications/wigley-ai-gui.app`. On Windows a running host locks its exe's folder,
  so each build installs into its own `app-<short sha>` folder under `%LOCALAPPDATA%\Programs\wigley-ai-gui\`, the
  Start menu shortcut named Auri moves to it, and each older `app-*` folder is deleted when no process holds it. It
  starts the app again when it was running. Each OS builds its own app; a
  locally built app needs no signing identity. On macOS, packaging rewrites the bundle's shown names
  (`CFBundleName`, which the menu bar shows, and `CFBundleDisplayName`) to Auri in `Info.plist`, renames the
  `wigley-ai-gui Helper*.app` bundles to `Auri Helper*.app` (Electron finds its helpers by `CFBundleName`), and
  re-signs it (`forge.config.mts`'s `postPackage`), which refuses an `osxSign` config. Packaging also writes
  `NSAppleEventsUsageDescription` into `Info.plist` through `extendInfo`, so tools in sessions can ask for
  Automation. It signs with the
  self-signed certificate `npm run create-signing-identity` makes once per Mac, in a keychain of its own, and
  ad hoc on a Mac without one. macOS ties an ad hoc app's privacy grants to its code hash, so each ad hoc install
  loses them and asks again; a denied Documents grant makes every session in `~/Documents` exit with `EPERM`. The
  `install` skill (`.agents/skills/install/SKILL.md`) holds the steps. The installed app's icon is `assets/icon/` (`icon.ico`, `icon.icns` and `icon.png`, drawn from `auri-source.png`),
  which `node scripts/make-icon.mts` rebuilds on Windows (`make-icon.ps1` holds the crop); the dev app keeps Electron's icon.
- **To put the running app on a new build**, run the `auri` plugin's `start_app.py`
  (`agent-plugin/scripts/relay/` in this repo) with `--restart --dev` for the dev app, or
  `--from <checkout>` to start the dev app from that checkout, such as the worktree holding the change. It quits
  only the process the endpoint file names, waits for it to exit, starts the app and waits for its channel; a hand
  `pkill` misses processes and hits drive runs. A page edit hot reloads with no restart; a main-process edit needs
  one. The stable app runs the build `npm run install-app` last installed, and that command already restarts it.
  The relay README's Restarting the app holds the rules.
- Node is pinned in `.nvmrc`. A shell that started on another version runs commands as
  `source ~/.nvm/nvm.sh && nvm use && npm run …`.
- `npm test` runs the Vitest suite: every module whose correctness follows from inputs and outputs — round
  logic, saved rounds, answer state, markdown, theme loading, the keymap — is tested there, without Electron. It also
  type-checks the type tests, `*.test-d.ts` files holding the claims that misuse fails to compile, through `tsc`
  (`typecheck` in `vitest.config.mts`), and runs them once more at run time. Two adapters of one contract run one
  suite of shared cases, kept in a `*.test-support.ts` module (the Files contract in
  `src/shared/files-contract.test-support.ts`). On macOS the run, like `npm run selftest` and a drive run's app, holds
  the machine awake with `caffeinate` until it exits (`scripts/keep-awake.mts`), since a closed MacBook sleeps mid-run;
  the hold keeps a closed MacBook awake only on AC power.
- Why a self-test or drive run's app is set up unlike a real one: `docs/features/self-test/design.md`.
- `npm run selftest` is the agent's loop, run filtered to what the change touches, which the user allows any time:
  `--plugin <id>` for each touched plugin, or `--group <name>` for the touched groups. A whole run runs every script, several
  minutes of a full Electron app against well under one for a plugin, so it runs only when the user asks for one in
  the current turn; a merge, a re-check after a fix and a final
  pass all run filtered too, and only when the change's risk tier calls for a live run
  (the `wigley:review` skill's `risk.md`). `npm run selftest -- --plugin <id>` runs only that plugin's script
  (repeat the flag or give a comma list), and `--group <name>` (repeatable) runs that group, named `<plugin>: <name>`
  as the report prints it or bare for that name in every script (a name several scripts share usually needs its `<plugin>: ` prefix, since a
  bare name that cuts an earlier script short is refused), together with the groups before it in its script, since a
  group starts from the page they left. A filtered run serves the page every script's binds and settings, checks a script's result
  only when the run reaches the script's last group, and skips the end-of-run placement check. It fails before any
  step on a plugin or group no script holds, naming the known ones, and on a filter that cuts a script short of its
  last group and keeps a script after it, since the cut script leaves its fixture open: run that script's groups on
  their own. A cut script's result that rejects by the end of the run still fails it. It renders the window
  offscreen as an accessory app, so it never takes the user's foreground; the core's driver (`src/main/selftest.ts`,
  its step runner in `src/main/selftest-runner.ts`) runs the script a plugin hands it — the forms plugin's opens
  fixture sessions through `sessions` and their rounds through `FormsService` — drives keys with
  `sendInputEvent`, checks the lines each step adds to the page's log and the result the script checks, and exits
  non-zero on a failure. A key behaviour the agent adds or fixes gets a step in its plugin's self-test script
  (`src/plugins/forms/main/selftest-script.ts` for forms, its group `presenter route` for a round a presenter route
  shows in another session's popup, `src/plugins/sessions/main/selftest-nesting-script.ts` for the side bar's nested
  rows and their folding, `src/plugins/managers/main/selftest-script.ts` for tagging and attaching, folding, the
  plan approval hold, the Answers forms switch, the untag of a manager, attaching a connected session and dragging a manager card, `src/plugins/primer/main/selftest-script.ts` for the
  primer, `src/plugins/audio-picker/main/selftest-script.ts` for the audio picker,
  `src/plugins/agent-lines/main/selftest-script.ts` for the sidebar working line, `src/plugins/agent-strip/main/selftest-script.ts` for the strip, `src/plugins/workflow/main/sample-build-selftest-script.ts` for
  the sample Build, `src/plugins/workflow/main/sample-selftest-scripts.ts` for the sample Spike, `src/plugins/unity-pool/main/selftest-script.ts` for the pool badge and panel, `src/plugins/session-log/main/selftest-script.ts` for Recently closed, `src/plugins/session-stash/main/selftest-script.ts` for Stashed, `src/plugins/own-restart/main/selftest-script.ts` for the own restart, `src/plugins/context-sources/main/selftest-script.ts` for the hub's Context section, `src/plugins/permission-review/main/selftest-script.ts` for the permission card's verdict, `src/plugins/live-view/main/selftest-script.ts` for the hub's Live section, `src/plugins/app-update/main/selftest-script.ts` for the update button, `src/plugins/system-stats/main/selftest-script.ts` for the system stats panel, `src/plugins/scheduling/main/selftest-script.ts` for Schedules mode and the Scheduled runs section, `src/plugins/work/main/selftest-script.ts` for the work plugin, Inbox mode and Board mode, `src/plugins/factory/main/selftest-script.ts` for Factory mode, `src/plugins/labels/main/selftest-script.ts` for Labels mode, `src/plugins/demo/main/selftest-script.ts` for the demo's keys, its walk through every step before the Live section and its coverage check (every built-in plugin has a demo step or a `demoSkip`, and no step failed), `src/plugins/terminal/main/selftest-script.ts` for the terminal drawer, `src/plugins/explain/main/selftest-script.ts` for the explain blocks and their preview, `src/main/selftest-user-plugin.ts` for the runtime plugin loader, handed over by `main.ts` under the fixture's id `selftest-user`); a step with no keys waits for its line, and a step's `writeFile` writes a file under the self-test's temp
  home before its keys, as an outside change on disk, a step's `remove` deletes a file or folder there after the
  write and before the keys, a step's `click` (a CSS selector) clicks its first match once with the left button
  after the removal and before the keys, failing the step without pressing them when the click cannot land, a
  step's `drag` (a selector and a distance) drags once after the click and fails the step likewise, and a
  step's `screenshot` (a lowercase name in words joined by
  `-`) saves a PNG of the window, once the step's line has been waited for, to
  `.selftest/screenshots/<plugin>-<name>.png` (git-ignored, emptied when the self-test starts)
  for the agent to check against `DESIGN.md`. A script's steps sit in named groups, each with a `why` saying what
  the group proves, and a step may add its own `why`; the report prints `group <plugin>: <name>` before the group's
  steps, and a failed step prints the group's why and the step's own. The groups are checked when the handover
  closes, once every part has started: a blank or repeated group name, a blank `why`, a bad `width` or a bad
  `repeat` (or a `repeat` beside `alsoExpect`) fails the self-test before any step runs. A step's `width` (a positive
  whole number, or `'start'`, the width the self-test began on) sets the window's content width before the step's
  write and keys and holds it, the fit check returning to it, until a later step sets another or the script ends;
  every script starts and ends on the start width. A run a reload interrupted does not restore the width itself: the
  next run resizes back on opening. A step's `repeat: { until, max }` presses its keys again after each `expect` line
  until the `until` line is logged; the first press counts toward `max` (a whole number of at least 2), and passing
  the cap without `until` fails. It reports one line, `<keys> ×<presses> -> <until>`, and its `screenshot` saves one
  PNG per press, `<plugin>-<name>-<n>.png`, file n after press n; its `click` lands once, before the first press. A
  step to a session row uses sessions' `stepToSessionRow(key, until, max)`, which repeats `Alt+Shift+o` or
  `Alt+Shift+i` until `until`, since rows can draw in any order. A step's `alsoExpect` holds patterns that must each
  match a line logged after the step began, before or after `expect`, for a line carrying a value the script cannot
  know (chat's clear step matches the notes line naming the row's random new host id) or a second line the step's keys
  cause, in either order. A line the fixture's opening causes goes in `open`'s `alsoShown` patterns, waited for with
  the shown line from before `open`: logged before the first step began, it would never reach that step's
  `alsoExpect` (usage's script waits there for usage-tab-line's session line). The self-test's user config
  folder sits in its temp home. The script's `settings` override plugin settings in the config main serves the page
  (forms' sets a short `keys.whichKeyTimeoutMs`, so a step can wait out the panel); main parts start on the
  ConfigStore's config, which under the self-test is the empty config folder in its temp home, so the defaults, with
  no script `settings` over them. A plugin may hand several scripts (the workflow plugin hands one per sample workflow), and the scripts run in hand-over order, so in plugin start order; a plugin filter runs every script of that plugin. The
  keys plugin's main part only registers its layouts and hands no script, so its steps live in forms' script, whose
  fixture gives them scopes full of binds and a box to type in. The gallery's main part hands none either, so its
  steps live in forms' and docs' scripts. Chat's script runs its sessions
  over the fake agent harness, whose controls are Mode, Effort, Model and Verbosity so every chip and its pick key draws, its steps covering the resume list, archive and slash completion. Docs'
  (`src/plugins/docs/main/selftest-script.ts`) runs over a fixture (`selftest-fixture.ts`) that writes docs, an
  index and a stand-in `docs_index.py` into the temp home at start when the home holds none yet, and again at each
  script run, so its steps never reach the user's docs or index. Settings'
  (`src/plugins/settings/main/selftest-script.ts`) drives the form over the temp home's empty config folder, its
  steps editing `settings.json` and `keymap.json` through the form and, as outside changes, through `writeFile`. The
  self-test emulates page focus as a drive run does, so a focus-dependent check can be a self-test step.
- A drive run (`npm run drive`) is how the agent checks a change in the running app: a change to what the app
  shows or how it reacts, at a risk tier that calls for a live run (the `wigley:review` skill's `risk.md`),
  is driven end to end, and its captures read, before the work is done. It runs offscreen as
  an accessory app on its own temp home, beside the user's app, so the agent starts one whenever a check needs it.
  The `drive` skill (`.agents/skills/drive/SKILL.md`) holds the loop. A plugin offers its fixtures to a drive run as
  drive actions (`api.drive`), so a new plugin's fixtures need no core edit.
- A layout or setting-gated change is checked against the user's own state, not the defaults: the window and pane
  sizes and the settings that gate the change, read from the running app's `ui-state.json` and config. The change is
  confirmed to take effect there before it is built on, and mocks and sign-off renders are drawn there
  (`auri:visuals`, the live window size).
- Forms visuals are checked live on the preview round (`Space z l o`): the built-in sample shows every card, and each
  further press swaps in the next saved real round, then back to the sample.
- Synthetic keys never reach a global shortcut, never compose a dead key (macOS Option+n) and never meet IME
  composition, and an offscreen window shows no native notification or dialog. Those checks are the user's, in a
  visible `npm start`: the agent lists them in its wrap-up with their steps and does not wait on them.

## Dev quirks

- An app launched from Finder or the Dock inherits launchd's environment, so before plugins start main swaps in the
  PATH and SSH_AUTH_SOCK the user's login shell builds (`src/main/login-shell-env.ts`), keeping each inherited one when
  the read fails or the shell sets it empty. PATH, since launchd's bare one finds the system's programs, not the
  user's; SSH_AUTH_SOCK, since launchd's agent is not the one a profile exports (1Password's), so an ssh host whose
  config reads `IdentityAgent SSH_AUTH_SOCK` gets no key and the app update's `git fetch` of the clone is denied. Main
  reads them only when the app's parent is launchd (`process.ppid === 1`): a terminal start (`npm start`) and the
  self-test keep the environment of the shell that ran them, nvm or a venv included. The read's shell leads its own process
  group. The read ends at the end marker, not when stdout closes, since a process the profile starts can hold stdout
  open; the end marker or the 3 s cap kills that whole group.
- Under `electron-forge start` the page usually loads twice at startup: Forge's dev server reloads every connected
  page when a build lands after the page connected, which nothing guarantees. Code that acts on page load runs on
  every load, as the self-test does. Main numbers each load by the window's navigation count, 1 for the first: the
  self-test prints `[selftest] page load <n> starts its run`, and a drive run's `ready` returns `load`.
- Every `electron-forge start` (a dev drive run, the self-test, the user's `npm start`) empties and rewrites the one
  `.vite/build` and bakes its own dev-server URL into `main.cjs`. Two starts that overlap launch Electron on a
  missing `main.cjs` (Electron's "Error launching app" dialog, on the user's screen) or point one app's page at the
  other's dev server. Dev drive starts (`start`, `restart`) and `npm run selftest` take `.drive/start.lock`, which
  holds the taker's pid, from just before the spawn until the app reports load 2, past the startup reload that
  re-reads `preload.cjs` from `.vite/build`: a drive start asks `ready` until it does, the self-test reads its page
  load lines. A page with no reload 10 s after load 1 reported releases the lock anyway, and a reload later than that
  can still read another start's build; the self-test also releases when its child closes, and a packaged drive start
  skips the lock. A start that finds a live holder prints `Waiting for another dev start (pid <pid>) to finish`; a
  dead holder's lock is cleared; after 120 s the start fails naming the lock's absolute path to delete when no start
  is running. The user's `npm start` is outside it, so work that runs drive checks beside a peer's runs in a
  worktree, which has its own `.vite`.
- A session's `ask_round` schema is fixed when the session starts, so after a change to the forms tool contract the
  running session still offers the old shape. Take the fields the server now requires from its error, and send a
  sample round that needs the new schema from a new session.
