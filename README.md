# Auri

**Contents**

- **What Auri is** — the app, and the agent plugin it ships.
- **What it looks like** — the app on a fresh install with default settings.
- **Requirements** — the programs the app and its plugin run.
- **Install the app** — build and install the stable app, or run the dev app.
- **The auri agent plugin** — how app sessions get it, and installing it for terminal Claude Code and Codex.
- **Binding features with auri.json** — what a plugin's contributions turn on.
- **Settings** — where settings live, and every setting path.
- **Built-in plugins** — every plugin the app ships.
- **MCP tools** — every tool the `auri` server offers.
- **Skills** — the `auri` plugin's skills.
- **Hooks** — the `auri` plugin's hooks.
- **Data folders** — where the app keeps forms, primers and its endpoint.
- **License**

## What Auri is

Auri is a desktop app (Electron, macOS and Windows) for running and answering coding-agent sessions. It starts Claude
Code sessions and chats with them, shows each session's workflow, step and checklist, and opens a popup over a session
whenever its agent asks the user something: a form of questions and review findings, a primer, an audio
picker. It also browses every agent doc on the machine, runs scheduled tasks, keeps a backlog of follow-ups across
repos, labels doc-trial grader examples, carries every message one session's agent sends another through a mailbox
that always delivers, and keeps a board of every session's state and claims.

The app ships its own agent plugin, `auri`. The plugin carries the MCP server that connects a session to the app, the
hooks the app's features need, and skills that teach an agent each feature. Everything personal — a workflow's
stages, a retro command, where follow-ups live — comes from another plugin's `auri.json`, and a feature shows an
empty state until a plugin binds it.

The app shows as Auri. Its executable, bundle and every path keep the name `wigley-ai-gui`.

## What it looks like

These are a fresh install with default settings and no plugin bound through `auri.json`. The sessions run on the
app's test harness, so their messages are sample text.

![Sessions mode: two sessions in the side bar, one session's chat, its hub and the system stats](docs/images/sessions-chat.png)

Sessions mode: each session's row in the side bar, its chat and composer, its hub, and system stats on the right.

![A form open over a session, with its items on the left and a finding's choices on the right](docs/images/forms-round.png)

A form an agent sent, open over its session; the row shows Needs you until it is answered.

![The Space key menu open at the bottom of the window](docs/images/key-menu.png)

The key menu `Space` opens: every leader action, grouped.

![Settings mode on its Core section](docs/images/settings.png)

Settings mode: every setting, grouped by plugin, each with its description.

## Requirements

- macOS or Windows.
- Node.js at the version in `.nvmrc`, for building the app.
- The Claude Code CLI (`claude`) on `PATH` or in `~/.local/bin`, or named by the `claude-code.command` setting.
- Python 3 with the standard library only: the MCP relay, the hooks and the docs index run on it. The
  `programs.python` setting names it when the default lookup does not find it.
- The `intake` command on `PATH` or in `~/.local/bin`: the app reads
  each session's task list from its ledger through it. Without it a session's list does not show.
- git.
- The `intake` command on `PATH` or in `~/.local/bin`, for a manager session's Initiatives; without it they show none.
- The `decision` command on `PATH` or in `~/.local/bin`, for the standing instructions and decisions pinned to a
  manager session and its workers, and for the ledger writer lock's holder on the board; without it none are read and
  the board shows no holder.
- The `carry-over` command on `PATH` or in `~/.local/bin`, for restarting long sessions with `own-restart.workers`
  or `own-restart.managers`; without it no session restarts.
- The `research` command on `PATH`, for agents to search past research; without it they search none.
- The GitHub CLI (`gh`), logged in, for the Board's suggested moves from pull requests; without it those suggestions
  are skipped.

## Install the app

1. Clone the repo and work from its root:

   ```
   git clone https://github.com/JonathonWigley/wigley-ai-gui.git
   cd wigley-ai-gui
   ```

   The repo is public, so the clone needs no GitHub account.

2. Select the Node.js version in `.nvmrc`, then run `npm ci` to install the build dependencies. On macOS and Linux,
   `nvm use` reads `.nvmrc`. On Windows, nvm-windows does not read it: run `nvm install <version>` and
   `nvm use <version>` with the version the file holds.
3. On a Mac, once per machine: `npm run create-signing-identity`. It makes a self-signed certificate in a keychain of
   its own, so macOS keeps the app's privacy grants across rebuilds. When macOS asks for Documents access on the first
   start, answer Allow: a denied grant makes every session under `~/Documents` exit with `EPERM`.
4. `npm run install-app`. It builds `main` (`-- --ref <ref>` builds another committed ref) in a build-only worktree,
   installs it as `/Applications/wigley-ai-gui.app` on macOS or under `%LOCALAPPDATA%\Programs\wigley-ai-gui\` on
   Windows, and restarts the app when it was running. Running sessions keep going.
5. Check that it works. Start Auri, start a session in any project folder, and ask its agent to send a form
   with one question: the form opens as a popup over the session and returns when submitted. Settings lists each
   feature an `auri.json` can bind, and each shows its empty state until an installed plugin binds it.

`npm start` runs the dev app beside the stable one, shown as Auri Dev, with its own user data and relay endpoint
(`~/.agents/wigley-ai-gui-dev/`). Both share the user config folder.

Checks: `npm run typecheck`, `npm run lint` (the layer, style, changelog and boundary scripts, `oxlint --deny-warnings`
and `oxfmt --check`), `npm test`, `npm run selftest`. Before landing on `main`, `npm run changelog:release` moves the
`## Unreleased` entries of `CHANGELOG.md` under a version heading and bumps the version in `package.json` and both
plugin manifests.

## The auri agent plugin

- **Sessions the app starts** get the plugin with no install step: the app passes `--plugin-dir <app>/agent-plugin`
  and `--permission-prompt-tool mcp__plugin_auri_auri__permission_prompt` to every Claude Code session it launches,
  and sets `WIGLEY_SESSION_ROW` and `WIGLEY_AI_GUI_ENDPOINT_DIR` on it.
- **Terminal Claude Code sessions** install it from this repo's marketplace file:

  ```
  claude plugin marketplace add <path to this clone>
  claude plugin install auri@auri
  ```

  `marketplace add` reads `.claude-plugin/marketplace.json` at the clone's root: the marketplace `auri`, which lists
  the plugin `auri` at `./agent-plugin`. The plugin's version, in both its manifests, is the app's `package.json`
  version. A terminal session reaches the stable app through the relay, which starts the app when it is not
  running. Forms work; the checklist gate does not apply outside the app. The install goes into the profile
  `CLAUDE_CONFIG_DIR` names (default `~/.claude`): run both commands once more with `CLAUDE_CONFIG_DIR` set for each
  other profile, unless that profile's `plugins` folder links to one that already has it.

- **Codex** reads the plugin's Codex manifest, `agent-plugin/.codex-plugin/plugin.json`, and this repo's
  `.claude-plugin/marketplace.json` as a legacy-compatible marketplace file. Add the marketplace with
  `codex plugin marketplace add <path to this clone>`, then install `auri` from the Plugins directory. To enable it
  for one project instead, set `[plugins."auri@auri"]` to `enabled = true` in that repo's `.codex/config.toml`.
  Codex's docs name no command-line install for a plugin, so none is given here.
- **Tool names.** Claude Code names the tools `mcp__plugin_auri_auri__<tool>` and Codex `mcp__auri__<tool>`, so
  skills name each tool by server and bare name ("the `auri` server's `ask_round` tool"). To pre-approve every tool
  in Claude Code, add `"mcp__plugin_auri_auri__*"` under `permissions.allow` in the profile's `settings.json`. That
  also approves `start_session` and `run_command`, which start sessions and run app commands; the app's own
  Allow or Deny form still gates a risky command.

The relay, endpoint and start scripts and their full contract are in `agent-plugin/scripts/relay/` and its
`README.md`. To start or restart the app by hand: `python3 agent-plugin/scripts/relay/start_app.py` (`--restart`,
`--dev`, `--from <folder>`).

## Binding features with auri.json

Any installed agent plugin may hold an `auri.json` at its root. It binds these features:

| Key          | Feature                                                                                   | How it runs                                      |
| ------------ | ----------------------------------------------------------------------------------------- | ------------------------------------------------ |
| `workflows`  | declared workflows: stages, steps, actions, side pane                                     | each one on unless switched off (`workflow.off`) |
| `planFormat` | how a workflow's plan file is read                                                        | per workflow, from its own plugin                |
| `retro`      | a background retro of each ended conversation, a manager's compaction, or a session's ask | one plugin at a time (`auto-retro.strategy`)     |
| `backlog`    | where follow-up files live                                                                | one plugin at a time (`backlog.strategy`)        |
| `factory`    | the factory report script, apply command and folder                                       | one plugin at a time (`factory.strategy`)        |
| `labels`     | grader examples to label, through doc-trial                                               | one plugin at a time (`labels.strategy`)         |
| `docs`       | the docs index's global folders, wiki page, skill links                                   | every plugin merged                              |
| `liveView`   | commands that open and close the Live view, and its probe                                 | every plugin merged                              |
| `checks`     | the check commands a worker's stop gate reads, and the test files                         | every plugin merged                              |

With no plugin binding a feature, it shows its empty state. A bad file shows a config problem in the title bar,
naming the plugin. The `auri` plugin's `writing-auri-json` skill is the guide for writing one, and
`docs/features/feature-contributions/design.md` is the full contract. The app writes the file's JSON schema to
`~/.config/wigley-ai-gui/plugins/_types/auri.schema.json` at each start.

## Settings

Settings live in `~/.config/wigley-ai-gui/settings.json`, shared by the stable and dev apps, and change live. Settings
mode edits every one. In the file, a plugin's setting nests under its plugin id: `auto-retro.strategy` is
`{ "auto-retro": { "strategy": "" } }`. Every plugin's `layout` setting names a layout folder under
`~/.config/wigley-ai-gui/layouts/<plugin>/`, or `default`.

Core:

- `window.width`, `window.height`, `window.minWidth`, `window.minHeight` — the window's size and minimum size.
- `theme`, `transparency` — the theme, and `system`, `full` or `reduced` transparency.
- `fonts.ui`, `fonts.mono`, `fonts.uiSize`, `fonts.monoSize`, `fonts.proseSize`, `fonts.terminal`, `fonts.terminalSize` — font families and sizes.
- `keySequenceTimeoutMs` — how long a key sequence waits for its next key.
- `shell.layout` — the shell's layout.
- `shell.activityBar.groups`, `shell.activityBar.hidden` — the activity bar's groups and the modes it hides, overriding each plugin's suggested place.
- `plugins.disabled` — plugin ids the app does not run. Default: `agent-lines`, `agent-skills`,
  `context-sources`, `usage-tab-line`, `docs-session-tab`, `unity-pool`.
- `programs.python` — the Python the docs index and unity-pool run.

By plugin:

| Plugin              | Settings                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sessions`          | `sessions.layout`, `sessions.titleMaxLength`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `claude-code`       | `claude-code.command`, `claude-code.profiles`, `claude-code.askModel`, `claude-code.compactWindows.tiers.weakest`, `claude-code.compactWindows.tiers.weak`, `claude-code.compactWindows.tiers.strong`, `claude-code.compactWindows.tiers.strongest`, `claude-code.compactWindows.unplaced`, `claude-code.compactWindows.families`, `claude-code.restartSizes.tiers.weakest`, `claude-code.restartSizes.tiers.weak`, `claude-code.restartSizes.tiers.strong`, `claude-code.restartSizes.tiers.strongest`, `claude-code.restartSizes.unplaced` |
| `forms`             | `forms.autosaveDelayMs`, `forms.deadlineSeconds`, `forms.layout`, `forms.probeBlindEnabled`, `forms.probeBlindRate`, `forms.probeBlindMaxPerDay`, `forms.probeFormatEnabled`, `forms.probeFormatRate`, `forms.probeSettleAuditEnabled`, `forms.probeSettleAuditRate`, `forms.probeSettleAuditMaxPerDay`, `forms.probeRepeatEnabled`, `forms.probeRepeatShare`, `forms.probeRepeatMaxPerDay`                                                                                                                                                  |
| `primer`            | `primer.autosaveDelayMs`, `primer.deadlineSeconds`, `primer.layout`                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `audio-picker`      | `audio-picker.autosaveDelayMs`, `audio-picker.deadlineSeconds`, `audio-picker.layout`                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `chat`              | `chat.projects`, `chat.layout`, `chat.keepIdleMinutes`, `chat.completionDescriptions`, `chat.defaultHarness`, `chat.rolesFolder`, `chat.defaultRole`                                                                                                                                                                                                                                                                                                                                                                                         |
| `auto-compact`      | `auto-compact.minTokens`, `auto-compact.agentWaitMinTokens`, `auto-compact.deadlineMinutes`                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `own-restart`       | `own-restart.workers`, `own-restart.managers`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `session-stash`     | `session-stash.layout`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `session-log`       | `session-log.recentlyClosedCount`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `auto-retro`        | `auto-retro.strategy`, `auto-retro.layout`, `auto-retro.settleSeconds`, `auto-retro.batchLeadMinutes`                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `agent-lines`       | `agent-lines.layout`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `agent-strip`       | `agent-strip.layout`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `agent-skills`      | `agent-skills.layout`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `context-sources`   | `context-sources.layout`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `permission-review` | `permission-review.layout`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `live-view`         | `live-view.frameRate`, `live-view.layout`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `mailbox`           | `mailbox.bodyCap`, `mailbox.sendsPerMinute`, `mailbox.keepDays`, `mailbox.layout`                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `board`             | `board.claimMinutes`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `keys`              | `keys.whichKeyDelayMs`, `keys.whichKeyTimeoutMs`, `keys.showHints`, `keys.layout`                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `docs`              | `docs.scriptPath`, `docs.layout`, `docs.recentChangesLimit`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `gallery`           | `gallery.layout`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `settings`          | `settings.layout`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `scoped-agents`     | `scoped-agents.layout`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `backlog`           | `backlog.strategy`, `backlog.tags`, `backlog.layout`, `backlog.launchBrief`, `backlog.repoFolders`                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `factory`           | `factory.strategy`, `factory.layout`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `labels`            | `labels.strategy`, `labels.layout`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `work`              | `work.profile`, `work.intervalMinutes`, `work.lookbackHours`, `work.channels`, `work.broadcastChannels`, `work.keywords`, `work.stallHours`, `work.detailComments`, `work.threadReplies`, `work.jiraQuery`, `work.columns`, `work.signals.branch`, `work.signals.commit`, `work.signals.pr_opened`, `work.signals.pr_merged`, `work.signals.session`, `work.repoFolders`, `work.projects`                                                                                                                                                    |
| `work-inbox`        | `work-inbox.layout`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `work-board`        | `work-board.layout`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `notes`             | `notes.launchBrief`, `notes.autosaveDelayMs`, `notes.layout`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `practice`          | `practice.folder`, `practice.compiler`, `practice.flags`, `practice.timeLimitMs`, `practice.reviewSteps`, `practice.layout`                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `usage`             | `usage.pollIntervalSeconds`, `usage.layout`, `usage.spendLines`                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `workflow`          | `workflow.off`, `workflow.autoStart`, `workflow.layout`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `unity-pool`        | `unity-pool.scriptPath`, `unity-pool.layout`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `managers`          | `managers.layout`, `managers.model`, `managers.effort`, `managers.stallMinutes`, `managers.flaggedWakeStreak`, `managers.lookupNudgeAfter`, `managers.staleCardHours`, `managers.role`, `managers.cardFreeRoles`                                                                                                                                                                                                                                                                                                                             |
| `system-stats`      | `system-stats.refreshSeconds`, `system-stats.processRows`, `system-stats.layout`                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `visual`            | `visual.layout`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `explain`           | `explain.layout`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `terminal`          | `terminal.layout`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `builds`            | `builds.backends`, `builds.layout`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `scheduling`        | `scheduling.layout`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `demo`              | `demo.layout`, `demo.autoplaySeconds`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `app-update`        | `app-update.layout`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

Settings worth setting first:

- `claude-code.profiles` — the Claude Code profiles a session can start in: a name and its config folder each.
- `claude-code.askModel` — the model one-shot asks, such as the permission review, run on: `sonnet` by default, an alias
  or a full model name.
- `claude-code.compactWindows` — the auto-compact window each session gets by its model's strength tier (`tiers`:
  weakest 150000, weak 200000, strong 300000, strongest 300000), the window of a model no rule places (`unplaced`,
  200000), and the `families` rules that place a model in a tier by its name (Haiku, Sonnet, Opus, Fable). Each session
  starts with every model's window and keeps it through a model switch; a change applies to sessions started after it.
- `claude-code.restartSizes` — the context, in tokens, at which a session restarts as a fresh conversation, by the tier
  `claude-code.compactWindows.families` places its model in (`tiers`: weakest 100000, weak 150000, strong 200000,
  strongest 200000), and for a model no rule places (`unplaced`, 150000). It is read at each check and acts only on
  the sessions `own-restart.workers` and `own-restart.managers` cover. A size at or above the same tier's compact window is refused and logged, and that tier's sessions
  do not restart.
- `chat.projects` — the projects the start prompt offers: a name and a folder or a `unity-pool` pool each, and an
  optional profile every session of the project runs under.
- `chat.rolesFolder` — the folder of role folders a new session can start as, each holding an optional `rules.md`,
  harness settings files and an optional `role.json` whose `preloadTools` the role's sessions load up front; empty, the start prompt shows no Role step. `chat.defaultRole` names the role a session
  takes when nothing picks one.
- `auto-retro.strategy`, `backlog.strategy`, `factory.strategy`, `labels.strategy` — `''` picks the one installed strategy, or shows a
  choice when several are installed.
- `workflow.off` — qualified workflow ids (`<plugin>:<id>`) to switch off. `workflow.autoStart` lists
  `{ "workflow", "seconds" }` records whose stages run their `auto` action after a countdown.
- `unity-pool.scriptPath` — the `unity-pool` script the Unity pool panel runs. The plugin is off by default: remove
  `unity-pool` from `plugins.disabled` to use it.
- `builds.backends` — the build backends this machine uses (`teamcity` or `local`), each with the games it
  tracks, their build kinds (each with the files it offers for download, as `downloads`) and their sets. An agent
  adds a game on the user's ask.
- `usage.spendLines` — extra spend shown after the profiles in the usage details, one card per
  `{ "label", "command", "args" }`. The command prints a spend report as JSON (`docs/features/usage/design.md`
  § Extra spend lines) and runs at most once per `minIntervalMinutes` (default 15); `"enabled": false` hides the card.
- `docs.scriptPath` — empty runs the app's own `agent-plugin/scripts/docs-index/docs_index.py`.

## Built-in plugins

Every feature is a plugin in `src/plugins/<id>/`. Settings mode's Plugins section switches each one on or off.

| Plugin              | What it does                                                                                                                                                                                                                                                                                                                                                             |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `sessions`          | Sessions mode, with a side bar row for each agent session beside its panes and tabs; `za` folds and unfolds a row's nested rows. An agent renames its session on the user's word with `sessions.setTitle`.                                                                                                                                                               |
| `claude-code`       | Runs agent sessions on the Claude Code CLI.                                                                                                                                                                                                                                                                                                                              |
| `forms`             | Shows each form an agent asks in a popup, to answer it.                                                                                                                                                                                                                                                                                                                  |
| `agent-commands`    | Lets an agent list and run the app's commands and read its state, asking before a risky one.                                                                                                                                                                                                                                                                             |
| `primer`            | Shows each primer an agent opens, to tick and edit its tasks.                                                                                                                                                                                                                                                                                                            |
| `audio-picker`      | Shows each audio picker an agent opens, to play candidate sounds and choose one per moment.                                                                                                                                                                                                                                                                              |
| `chat`              | Runs agent sessions in the Chat tab: the transcript, the composer and the start prompt.                                                                                                                                                                                                                                                                                  |
| `auto-compact`      | Compacts an idle session with a cold prompt cache before the next message, when its context is large.                                                                                                                                                                                                                                                                    |
| `own-restart`       | Restarts a long session as a fresh conversation in the same row, with what it needs carried over, through the `carry-over` command on `PATH` or in `~/.local/bin`. Off by default.                                                                                                                                                                                       |
| `session-stash`     | Stashes a session with a note, and offers it again in the start prompt.                                                                                                                                                                                                                                                                                                  |
| `session-log`       | Records each session's start and end, and offers closed sessions again.                                                                                                                                                                                                                                                                                                  |
| `auto-retro`        | Runs the picked retro strategy's command in the background for each conversation the user or a restart ends and each manager's compaction, and each `auto-retro.retroNow` ask, batched `auto-retro.batchLeadMinutes` before the scheduled retro task and held while it is paused or missing. `auto-retro.removeQueued` drops queued ones.                                |
| `agents`            | Tracks the subagents, tasks and skills each session runs.                                                                                                                                                                                                                                                                                                                |
| `agent-lines`       | Shows a working line under each session row while its agents run.                                                                                                                                                                                                                                                                                                        |
| `agent-strip`       | Shows a box for each subagent and task above the composer.                                                                                                                                                                                                                                                                                                               |
| `agent-skills`      | Lists the skills each session's agents started.                                                                                                                                                                                                                                                                                                                          |
| `context-sources`   | Shows what fills each session's context.                                                                                                                                                                                                                                                                                                                                 |
| `permission-review` | Reviews each approval with a separate model: a summary and an approve-or-deny verdict on the card.                                                                                                                                                                                                                                                                       |
| `live-view`         | Streams a Unity editor's Game View into the session hub while an agent plays it.                                                                                                                                                                                                                                                                                         |
| `checks`            | Records each session's check runs and reads its git facts for a manager's worker stop gate and stop event, from the `checks` section of each plugin's `auri.json`.                                                                                                                                                                                                       |
| `mailbox`           | Every message an agent or the app sends a session: one addressed send that always arrives, kept on disk, and the Messages section in each session's hub.                                                                                                                                                                                                                 |
| `waits`             | Stops a session's command that can never finish, such as one waiting for input nothing will send, within about a minute, and tells the session why. macOS only.                                                                                                                                                                                                          |
| `pauses`            | Tells an agent when its work was held up, for how long and why: the machine asleep, a usage or spend limit, an expired sign-in, a full context window, the network or the provider out, or the user's stop.                                                                                                                                                              |
| `board`             | The live board of every session's state, branch, edits and manager, advisory claims, and the warning before an edit or commit that touches another session's.                                                                                                                                                                                                            |
| `keys`              | Key hints: which-key, the help overlay and a search over every leader action.                                                                                                                                                                                                                                                                                            |
| `docs`              | Docs mode: browse and edit every agent doc on the machine, as a wiki and a tree.                                                                                                                                                                                                                                                                                         |
| `docs-session-tab`  | A Docs tab in each session, over the docs that session reads.                                                                                                                                                                                                                                                                                                            |
| `terminal`          | A shell for each session in a drawer under its tabs, where an agent types a command for the user to run.                                                                                                                                                                                                                                                                 |
| `gallery`           | Gallery mode: every design primitive in every state.                                                                                                                                                                                                                                                                                                                     |
| `settings`          | Settings mode: every setting and key bind.                                                                                                                                                                                                                                                                                                                               |
| `scoped-agents`     | Runs the agent chats a plugin owns per scope, such as Backlog's assistant.                                                                                                                                                                                                                                                                                               |
| `backlog`           | Backlog mode: every repo's follow-ups in one table, their staleness, and chunks started as sessions.                                                                                                                                                                                                                                                                     |
| `factory`           | Factory mode: the week's scheduled runs, each factory's findings walked one at a time, and one Apply that carries out the decisions.                                                                                                                                                                                                                                     |
| `labels`            | Labels mode: label doc-trial grader examples with keys, with each criterion's progress towards calibration, and read examples with no criterion (`w` wrong, `f` fine).                                                                                                                                                                                                   |
| `work`              | Slack and Jira work gathered by background worker sessions, with every card action: send, dismiss, snooze, move, accept, start a session.                                                                                                                                                                                                                                |
| `work-inbox`        | Inbox mode: Slack threads sorted by what needs you, with drafts ready to send.                                                                                                                                                                                                                                                                                           |
| `work-board`        | Board mode: your Jira tickets and local tasks in columns, with suggested moves.                                                                                                                                                                                                                                                                                          |
| `notes`             | A note popup over every mode that sends a note to a follow-up or a new session.                                                                                                                                                                                                                                                                                          |
| `practice`          | Practice mode: coding problems in C++ with a judge, progress and an interviewer.                                                                                                                                                                                                                                                                                         |
| `usage`             | Plan usage in the status bar, and each session's context and spend.                                                                                                                                                                                                                                                                                                      |
| `usage-tab-line`    | Each session's usage line in its tab bar.                                                                                                                                                                                                                                                                                                                                |
| `workflow`          | Each session's workflow, step and checklist on its row, above the composer and in a side pane; the Checklist flow, declared workflows and the plan capability.                                                                                                                                                                                                           |
| `contributions`     | Reads every installed plugin's `auri.json` and serves its sections to the features.                                                                                                                                                                                                                                                                                      |
| `unity-pool`        | Which Unity pool clone each session holds, with Hold, Release and Open buttons. Off by default.                                                                                                                                                                                                                                                                          |
| `managers`          | Manager sessions: each holds worker sessions in the Managers section at the top of the side bar, and a worker's forms go to its manager first. `<Leader>bm` tags a manager, `<Leader>ba` attaches a worker, `<Leader>bf` flips Answers forms. A manager hands off to a new manager when the user tells it to, or tells a new session to take over (`managers.takeOver`). |
| `system-stats`      | CPU, GPU, RAM, network and disk use in the right bar.                                                                                                                                                                                                                                                                                                                    |
| `visual`            | Draws the html code blocks an agent writes as live visuals, and opens a clicked picture full size.                                                                                                                                                                                                                                                                       |
| `markdown-blocks`   | Draws the `:::changes`, `:::tree` and `:::details` blocks agents write.                                                                                                                                                                                                                                                                                                  |
| `explain`           | Draws the decision lens, proposal compare, mechanism walkthrough and change tour blocks agents write as data.                                                                                                                                                                                                                                                            |
| `scheduling`        | Runs agent tasks on a schedule as new sessions, headless unless a task is attended; an unattended task also runs while the app is closed.                                                                                                                                                                                                                                |
| `builds`            | Builds mode: the CI and local builds of the tracked games, queued in one press, with each build's jobs as a graph and its logs and files saved to Downloads; each session's builds on its row and in its hub, and a build offer above its composer.                                                                                                                      |
| `builds-teamcity`   | The `teamcity` build backend, over the TeamCity CLI.                                                                                                                                                                                                                                                                                                                     |
| `builds-local`      | The `local` build backend: a command per build kind, run in the game's clone.                                                                                                                                                                                                                                                                                            |
| `window`            | The command that brings the app forward from any other app.                                                                                                                                                                                                                                                                                                              |
| `demo`              | Walks through every feature on sample data, one step at a time.                                                                                                                                                                                                                                                                                                          |
| `app-update`        | Shows Update available when origin's `main` has moved past the installed app's commit.                                                                                                                                                                                                                                                                                   |

## MCP tools

The `auri` server offers these tools to every session, unless the row says otherwise.

| Tool                        | What it does                                                                                                                                                                                       |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `set_session_title`         | Names the session in the side bar.                                                                                                                                                                 |
| `permission_prompt`         | Answers Claude Code's permission prompts for a session the app started.                                                                                                                            |
| `start_session`             | Starts a new, independent chat session with a first message.                                                                                                                                       |
| `set_headless`              | Turns the session's headless mode on or off.                                                                                                                                                       |
| `ask_round`                 | Sends a form and waits for the answers.                                                                                                                                                            |
| `collect_last_round`        | Re-attaches to the open form, or returns the last finished form's answers.                                                                                                                         |
| `pass_round`                | Pass a form another session's agent asked, which the app holds for your review, to the user in this session.                                                                                       |
| `send_back_round`           | Send a form held for your review back to the asking agent, unseen by the user: a failed look with the critic's checklist and the reference paths, or the form with a note on what to research.     |
| `answer_round`              | Answer every item of a form held for your review yourself, or none; an item with a choice that approves an action always goes to the user.                                                         |
| `release_round`             | Send the user's answers to a form you reviewed on to the asking agent, unchanged.                                                                                                                  |
| `return_round`              | Send a form you reviewed back to the user showing only the items you question, each with your callout; the other answers are held back.                                                            |
| `tell_user`                 | Draws its markdown text in the manager's own chat as the manager's message, even in a turn worker messages alone started, and marks the manager's row. Answers only a manager's main agent.        |
| `move_on`                   | Ends the hold a user's stop put on this manager session, delivering what its workers sent meanwhile in order. Answers only a manager's main agent.                                                 |
| `list_commands`             | Lists the app's commands.                                                                                                                                                                          |
| `run_command`               | Runs one app command by id, asking the user first when it is risky.                                                                                                                                |
| `read_state`                | Reads the app's state slots as JSON.                                                                                                                                                               |
| `open_primer`               | Opens a primer and waits for the user's edits.                                                                                                                                                     |
| `collect_last_primer`       | Re-attaches to the open primer, or returns the last finished one.                                                                                                                                  |
| `open_audio_picker`         | Opens an audio picker and waits for the user's picks.                                                                                                                                              |
| `collect_last_audio_picker` | Re-attaches to the open audio picker, or returns the last finished one.                                                                                                                            |
| `show_live_view`            | Streams a Unity editor's Game View into the session's Live section.                                                                                                                                |
| `hide_live_view`            | Stops the Live section's stream.                                                                                                                                                                   |
| `set_workflow_step`         | Sets the session's step in its workflow. Offered while an enabled declared workflow names a step.                                                                                                  |
| `set_workflow_plan`         | Sets the plan folder the session's run writes. Offered while an enabled workflow uses the plan capability.                                                                                         |
| `send_message`              | Sends a message of a kind to other sessions, named by title or row id, within the sender's reporting lines; it always arrives.                                                                     |
| `read_messages`             | Reads the messages waiting for this session that no transport delivered, one message whole, or a conversation.                                                                                     |
| `read_board`                | Reads the board: who holds the ledger writer lock, and each live session's state, branch, uncommitted files, claims and manager, in attention order.                                               |
| `claim`                     | Claims a path glob, a branch or a named resource for a time; advisory, it warns and never blocks.                                                                                                  |
| `release_claim`             | Ends one claim, or every claim of this session.                                                                                                                                                    |
| `read_backlog_state`        | Reads what the user sees in Backlog. Answers only the Backlog assistant.                                                                                                                           |
| `set_backlog_chunks`        | Replaces one repo's unstarted chunks. Answers only the Backlog assistant.                                                                                                                          |
| `report_factory_step`       | Reports one decision's result in a Factory apply. Answers only the apply session Factory started.                                                                                                  |
| `read_work_state`           | Reads what the Inbox and Board hold: the running job, the Board columns, every item and card, each with the stamp of its stored detail. Answers only the running work job's session.               |
| `record_work_items`         | Adds or updates Slack conversations in the Inbox, and clears the ones the user has since answered, each with its thread detail when the thread moved. Answers only the running work job's session. |
| `record_work_tickets`       | Records the user's Jira tickets on the Board, with their statuses, the statuses their transitions reach and each ticket's detail when it moved. Answers only the running work job's session.       |
| `report_work_job`           | Ends the job with whether it did what its message asked and a one-line note. Answers only the running work job's session.                                                                          |
| `add_practice_problem`      | Adds or rewrites a Practice problem.                                                                                                                                                               |
| `read_practice_state`       | Reads what the user sees in Practice. Answers only a Practice interviewer session.                                                                                                                 |
| `schedule_task`             | Schedules a prompt to run on a schedule.                                                                                                                                                           |
| `list_scheduled_tasks`      | Lists the scheduled tasks.                                                                                                                                                                         |
| `update_scheduled_task`     | Changes a scheduled task.                                                                                                                                                                          |
| `remove_scheduled_task`     | Removes a scheduled task.                                                                                                                                                                          |

## Skills

The `auri` plugin's skills, in `agent-plugin/skills/<name>/`:

| Skill                          | What it teaches                                                                                    |
| ------------------------------ | -------------------------------------------------------------------------------------------------- |
| `auri:forms`                   | Asking the user in a form: wording, outcomes, headless, the written fallback.                      |
| `auri:visuals`                 | Live html visuals, images and videos in replies and forms; mocks of a look decision.               |
| `auri:explain`                 | The data of a decision lens, proposal compare, mechanism walkthrough or change tour block.         |
| `auri:mailbox`                 | What to send another session, when, to whom and of which kind; reading the board; claims.          |
| `auri:manager-handoff`         | Handing a manager's domain and workers to a new manager session, or restarting it.                 |
| `auri:workflows-and-checklist` | Session title, checklist, steps and plans; the Checklist flow and the edit gate.                   |
| `auri:backlog-format`          | The follow-up file format, and the Backlog assistant's tools.                                      |
| `auri:primer`                  | Opening a primer and reading the edited triage.                                                    |
| `auri:audio-picker`            | Opening an audio picker and reading the picks.                                                     |
| `auri:live-view`               | Streaming a Unity Game View, the `liveView` command patterns, and the probe.                       |
| `auri:writing-auri-json`       | Writing a plugin's `auri.json`.                                                                    |
| `auri:builds`                  | Queueing and offering builds, reading `builds.snapshot`, and tracking a game in `builds.backends`. |
| `auri:terminal`                | Typing a command into the session's terminal for the user to run, and reading its output.          |

The app pins two rules files from `agent-plugin/rules/` at each process start, in place of a skill: `manager.md` on
every manager session, and `worker-of-manager.md` in the note a worker of a manager carries. `manager.md` is the
manager's core: a manager reads the `rules/manager-reference/` files on the triggers the core's table names.

## Hooks

The `auri` plugin's hooks, in `agent-plugin/hooks/hooks.json`. Each runs a Python script under
`agent-plugin/scripts/`, always exits 0, and does nothing outside the case its row names.

| Event                | Matcher                                      | Script                       | What it does                                                                                                                                                                                                                                                |
| -------------------- | -------------------------------------------- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PreToolUse`         | `Edit\|Write\|MultiEdit\|NotebookEdit\|Bash` | `scripts/board/`             | Before an edit or a commit, asks the app's `board.pre` handler and names another session's claim or uncommitted edits on the same paths.                                                                                                                    |
| `PostToolUse`        | `Edit\|Write\|MultiEdit\|NotebookEdit`       | `scripts/board/`             | Reports the touched paths to the app's `board.post` handler, so the board knows which session wrote each file.                                                                                                                                              |
| `PostToolUse`        | —                                            | `scripts/pauses/`            | In an app session, after any tool call of the agent or a subagent, adds the app's line about a pause the session was not yet told of.                                                                                                                       |
| `PostToolUseFailure` | —                                            | `scripts/pauses/`            | The same after a failed tool call.                                                                                                                                                                                                                          |
| `PreToolUse`         | `Bash`                                       | `scripts/checks/`            | Tells the app's `checks.bashCall` hook the folder a Bash call starts in; prints nothing and never blocks.                                                                                                                                                   |
| `PreToolUse`         | `Edit\|Write\|MultiEdit\|NotebookEdit`       | `scripts/checklist/`         | In an app session, denies the main agent's edit until the session has written its task list.                                                                                                                                                                |
| `PreToolUse`         | `Bash`                                       | `scripts/checklist/`         | In an app session, denies a subagent's `intake task` write, since only the main agent's list counts.                                                                                                                                                        |
| `Stop`               | —                                            | `scripts/checklist/`         | In an app session, reminds the agent after a turn that did work and left open items unchanged.                                                                                                                                                              |
| `Stop`               | —                                            | `scripts/hold-reminder/`     | On a held manager's stop whose reply does not name the stop hold, sends the manager back once.                                                                                                                                                              |
| `Stop`               | —                                            | `scripts/completion-check/`  | On a manager's turn that worker messages alone started and that took in a worker's done or blocked result, sends the manager back once when it called neither `tell_user` nor a form.                                                                       |
| `Stop`               | —                                            | `scripts/route-gate/`        | On a manager, blocks a stop twice at most while a message the user sent it is still captured and not routed.                                                                                                                                                |
| `Stop`               | —                                            | `scripts/stop-gate/`         | On a manager's worker, blocks a stop twice at most while the work since its last stop changed a clone and reported nothing, or a check the change needs failed, went stale or never ran, or ends with nothing sent, open or held for its manager to act on. |
| `PermissionDenied`   | —                                            | `scripts/approval-stop/`     | In an app session's main agent, tells the app which tool the auto-mode classifier denied this turn.                                                                                                                                                         |
| `Stop`               | —                                            | `scripts/approval-stop/`     | In an app session's main agent, sends a turn whose call the auto-mode classifier denied back once when it ends with no form open, to ask for the approval in a form.                                                                                        |
| `Stop`               | —                                            | `scripts/stale-list-gate/`   | In an app session's main agent, blocks a stop twice at most while the task list is stale: tasks still running past the run's close, every task pending after a write in a work folder, or none running while the turn works.                                |
| `SessionStart`       | `compact`                                    | `scripts/checklist/`         | In an app session, shows the last step and checklist again after a compaction.                                                                                                                                                                              |
| `PreToolUse`         | `Agent\|Monitor`                             | `scripts/agent-guard/`       | In a manager's main agent, refuses the call and says to give the job to a worker, so nothing of a manager's runs between messages.                                                                                                                          |
| `PreToolUse`         | `Bash`                                       | `scripts/agent-guard/`       | In a manager's main agent, refuses a background command (one ended with `&` included), and a git run that writes history or switches a branch, `wigley-push` and transport, but for a commit of its domain folders' own files.                               |
| `PreToolUse`         | `Read\|Grep\|Glob\|WebSearch\|WebFetch`      | `scripts/agent-guard/`       | In a manager's main agent, counts each lookup (and each Bash run of a lookup program) of the turn and, past `managers.lookupNudgeAfter`, adds one reminder per turn to hand the question to a worker; the call runs.                                        |
| `PreToolUse`         | `Edit\|Write\|MultiEdit\|NotebookEdit`       | `scripts/agent-guard/`       | In a manager's main agent, refuses an edit inside a git working tree outside the manager's domain folders.                                                                                                                                                  |
| `PreToolUse`         | `AskUserQuestion`                            | `scripts/ask-user-question/` | Denies the call and points the agent at the `auri` server's `ask_round` tool.                                                                                                                                                                               |
| `PreToolUse`         | `mcp__plugin_auri_auri__ask_round`           | `scripts/look-checks/`       | Refuses a `design` render with no reference or mock beside it, and an image missing, blank, tiny, stale or mostly margin.                                                                                                                                   |
| `PreCompact`         | —                                            | `scripts/precompact/`        | In an app session, tells the compaction summary to keep open intake ids, form rounds and look references.                                                                                                                                                   |

An app session is one whose environment holds `WIGLEY_SESSION_ROW`, which the app sets on every session it starts.

## Data folders

- `~/.agents/wigley-ai-gui/` — the stable app's relay endpoint and tool list (`~/.agents/wigley-ai-gui-dev/` for the
  dev app).
- `~/.agents/wigley-forms/rounds/` — one JSON file per form, pruned after 90 days.
- `~/.agents/wigley-primer/primers/` — one JSON file per primer.
- `~/.agents/wigley-docs/` — the docs index and its config.
- `~/.config/wigley-ai-gui/` — settings, keymap, themes, layouts and user plugins.

## License

MIT. See `LICENSE`.
