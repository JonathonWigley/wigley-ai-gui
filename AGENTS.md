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

The code and its docs say what each folder holds:

- `src/contracts/` holds every service and record that crosses a seam, `src/shared/` the logic more than one plugin or
  process uses, `src/main/` and `src/renderer/` the core, one folder per part, and `src/plugins/<id>/` one feature each.
- A plugin's `manifest.ts` names its design docs in `designDocs`. Read them before you change how the feature behaves.
- The core's design docs sit in `docs/features/<part>/`, such as `session-host/` and `plugin-framework/`.
  `docs/features/acp-adapter/design.md` is planned, not built.
- A filter that hides rows matches names with the fuzzy matcher and long free text (a description, a summary, a path) as
  a plain substring (`src/shared/matches-substring.ts`). A list picker ranks, so it stays fuzzy over paths.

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
and answered with one line, opening no session (the board's edit and commit hooks `board.pre` and `board.post`, the checks Bash-call report `checks.bashCall`, the pauses told after a tool call `pauses.toolEnded`, the workflow plugin's checklist gate, approval stop check `workflow.approvalStop` and stale-list gate `workflow.staleListGate`, managers' hold reminder `managers.holdReminder`, route gate `managers.routeGate`, worker stop gate `managers.stopGate` and agent guard `managers.agentGuard`). A plugin's close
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
  stops every main part this way, waits for every stop and then every file change still being written, in every mode,
  and logs `quit is waiting on <names>` after 5 seconds; from its first task on main sends the page no plugin message: those stops end rows the next start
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
  stable app still runs, then quits that app, never force-killing it: one still running after 120 s fails the install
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
  one. Give the command a timeout of at least 180 s: it waits up to 120 s for the quit and 45 s for the start, and one
  cut off between them leaves no app running.
  The stable app runs the build `npm run install-app` last installed, and that command already restarts it.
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
