# Agent harnesses: design

**Contents**

- **Intent** — what the harness seams are for.
- **Registry** — how a harness reaches the app, and how plugins and pages see it.
- **The claude-code plugin** — Claude Code as one plugin among harnesses, and the services it needs.
- **Profiles and the agent of a session** — who owns profiles, and how a new session picks its agent.
- **Joining an app-started session** — the row id in the relay's hello.
- **Permission prompts** — the adapter owns the MCP route and the reply.
- **One-shot asks** — `AgentHarness.ask`, a prompt with no tools and no session, and Claude Code's isolated run of it.
- **Docs and a harness's folders** — what docs asks an adapter, and why the index file keeps its list.
- **A harness reloading** — what happens to running sessions.
- **Rejected** — approaches weighed and dropped, with the reason.

## Intent

Claude Code is the first harness. Auri (`wigley-harness`), Codex and any other agent that speaks ACP follow through
one adapter (`docs/features/acp-adapter/design.md`; planned in `acp-adapter`, not built yet). A new harness is a new plugin folder that
registers an adapter, and no code outside that folder names a harness's CLI, files, environment variables, control ids
or output format. Every decision below serves that.

## Registry

- A harness plugin registers its `AgentHarness` through the main service `services.agentHarnesses`
  (`AgentHarnessRegistry`: `register`, `list`, `get`). `register` returns a handle that is a `Disposable`, because a
  user-folder harness plugin may reload; its `refresh()` re-reads the adapter's declarations after the plugin's
  settings change.
- The registry writes the core slot `core.agentHarnesses`, keyed by harness id, holding each harness's
  `AgentHarnessInfo`: label, capabilities, clear aliases, profiles and project config folder name. Pages and layouts
  read labels and declarations from it, through `harnessLabel` (`src/shared/agent-harness-label.ts`). The slot's `on`
  is the change signal, so the registry has no listener API of its own.
- A harness id no adapter registered shows a stand-in label from `harnessLabel`'s small table of known ids (`codex` →
  `Codex`, for a Codex terminal session's relay hello), else its raw id. The table is a stand-in until the Codex
  adapter lands and registers its own label; an adapter's label always wins over it.
- `capabilities` is a closed record of required booleans. Every reader is chat code that branches per flag, so the
  compiler checking that each adapter declares each flag is worth more than an open set nobody reads.

## The claude-code plugin

- The built-in plugin `claude-code` holds the Claude adapter and registers it. Its harness keeps the id `claude`,
  which relay hellos and saved sessions already carry.
- It owns its settings: `claude-code.command` (the program a session runs), `claude-code.profiles` and
  `claude-code.askModel` (the model a one-shot ask runs on, default `sonnet`).
- The core hands every main part what the adapter used to take from `main.ts`: the session host
  (`services.sessionHost`, already a service), a streaming spawn on `services.processes` that a plugin stop kills like
  its other runs, the agent environment (`services.agentEnvironment`: the app's environment plus the relay's
  endpoint folder), and `services.agentHomeDir` (the home the adapter runs as: the user's real home in a drive run
  on Claude, `services.homeDir` otherwise). A user-folder harness plugin so has the same reach as the built-in one.
- In a run whose harness is the fake (the self-test, a drive run on the fake), the composition root registers the fake
  under its own id `fake` and leaves `claude-code` out of the built-in plugins, so no run spawns a real `claude`.

## Profiles and the agent of a session

- Each harness plugin owns its profiles (name and config folder) as its own setting. A profile carries its harness by
  where it lives. Chat, usage and docs read every harness's profiles from the registry.
- Profile names are unique across harnesses, so a project's pinned profile, recent folders and saved sessions keep
  naming a profile by name alone. When two harnesses declare one name, the first registered keeps it and the
  registry logs the clash.
- Planned in `acp-adapter`, not built yet: this bullet, the cursor and pin bullets below, and the extension point;
  today the Profile step lists only `defaultHarness`'s profiles.
- Every new session picks its agent, so a problem in one agent never blocks work. The start prompt's Profile step
  lists every listed harness's profiles, grouped under each harness's label (a `pickerHeading` per harness), and the
  picked profile names the harness. A harness with no profiles shows no group; the prompt reports only when no
  harness has any. The step is skipped when exactly one profile exists across every harness.
- The cursor starts on the profile last used in that folder, else on the first profile of chat's `defaultHarness`
  setting (default `claude`), else on the first row. `defaultHarness` places the cursor and gives
  `chat.defaultProfile` its harness; it never hides another harness, and a missing or profile-less default harness no
  longer stops the prompt.
- A project that pins a profile pins it within that profile's harness: the step still shows the other harnesses'
  profiles, the pinned profile is the only row under its own harness, and the cursor starts on it.
- A resumed or re-attached session runs on the harness it was saved with.
- The start prompt's steps and rows stay open to more kinds: a further step goes between the Profile step and
  sign-in, through `openProfileStep`'s continuation, and a further row kind is a new member of `PickerItemInput` that
  the chat layout's `pickerRow` draws. The Role step (`../roles/design.md`)
  is the first such step.
- Every adapter reports its session id after start (`events.sessionId`); `AgentStart.sessionId` is null for a new
  session. Claude's adapter mints the uuid itself, because Claude takes it on the command line and Codex mints its own.

## Joining an app-started session

- The relay's hello carries the row id (`row_id`), which every adapter puts in its process's environment as
  `WIGLEY_SESSION_ROW`, and the harness id, which every adapter puts there as `WIGLEY_AGENT_HARNESS` and the relay
  reads before its own Claude and Codex checks (the harness id planned in `acp-adapter`, not built yet). Sessions joins an owned row by it, so `open` needs no host session id, and the host id is set
  when the adapter reports it.
- The row id holds across `/clear`, which changes the host id, so the newer relay of a cleared session joins the same
  row.
- A process an agent starts inside an app session (a nested `claude -p`) inherits `WIGLEY_SESSION_ROW`. A hello whose
  row id names an owned row joins it only while the row has no host id yet, or the hello's session id equals the
  row's host id, or the hello carries no session id; any other hello connects as a session of its own.

## Permission prompts

- The `claude-code` plugin contributes Claude's `permission_prompt` MCP tool to sessions itself and routes each call
  by the session's row id to its process. The process raises `events.permission`; chat draws the entry and answers
  with `answerPermission(id, { allowed, reason })`, and the adapter writes Claude's reply JSON. An unattended session
  is chat's rule, answered the same way.
- Sessions hands each call's raw MCP `_meta` to the adapter registered under the hello's harness id, which reads its
  own tool-use id key. The MCP server's own name comes from the endpoint the composition root hands sessions.

## One-shot asks

- `AgentHarness.ask(request: AgentAsk): Promise<string>` runs one prompt with its own instructions on a profile. It
  has no tools and no session, and it saves nothing. It resolves with the model's reply text and rejects with a reason
  the user can read.
- `AgentAsk` is `{ profileDir, instructions, prompt, signal }`: the profile's config folder, the system prompt, the
  prompt and an abort signal that kills the run.
- Model names stay in the adapter. Claude Code reads its `claude-code.askModel` setting, default `sonnet`, so no caller
  names a model.
- Claude Code runs `claude -p` with the prompt on stdin and flags that replace its system prompt and turn off
  tools, MCP servers, settings, slash commands and session saving. Each flag keeps something that is not the call
  (a project's `CLAUDE.md`, a hook, a skill) away from the model. The full list, with the reason for each, is in
  `docs/features/permission-review/design.md` § The one-shot ask.
- The ask runs with the profile's `CLAUDE_CONFIG_DIR`, so it signs in with the session's own account, in a folder of
  its own inside the OS temp folder, made per ask with a random name and holding only the instructions file it passes
  with `--system-prompt-file`, so no project file is near it. The folder is removed once the ask settles and its
  child, if one started, has closed.
- The ACP adapter answers `ask` for Auri with `auri --prompt` and no tools, and rejects it for a plain ACP agent
  (`docs/features/acp-adapter/design.md` § Outside a session; planned in `acp-adapter`, not built yet).
- The fake harness answers `ask` with a scripted reply, `setAskReply(text)`, and fails the next one with
  `failNextAsk(message)`, so no test or demo spawns a model.

## Docs and a harness's folders

- Each adapter declares its config and plugin-cache roots and its project config folder name (`.claude`), and lists
  a profile's installed plugins (`installedPlugins`) as plain records, so docs parses no harness's file format.
- Each adapter lists the extra working folders a project's own config grants its sessions (`extraFolders`, Claude's
  `permissions.additionalDirectories` in the project's `.claude/settings.json` and `settings.local.json`), leaving out
  folders a profile grants every project, so chat's `start_session` can refuse to start in another project's extra
  folder (`docs/features/projects/design.md` § Starting from an agent) without reading a harness's files.
- Docs' write guard and lookups take every registered profile's folder. The docs index file
  (`~/.agents/wigley-docs/config.json`) keeps `claudeConfigDirs` as `docs_index.py`'s own list: the script also runs
  from a terminal, where the app's settings are out of reach. That use is why both lists stay.

## A harness reloading

Agent processes run in the session host, so a harness plugin's stop drops only the adapter object. Chat detaches a
leaving harness's sessions, shows them waiting, and re-attaches each live one through `attach` when the harness
registers again, the path an app relaunch already takes. A process that has not reported its session id yet, or is a
clear's fresh process, cannot be found again, so chat ends it instead, logged, and its row waits with none
(`agent-chat/design.md`). An adapter's stop disposes its registration before it tears down its process objects:
chat's leave handling ends that kind of process through them, and on a torn-down object the end does nothing.

## Rejected

- **A separate Agent step before the Profile step.** Profile names already name their harness, and every other place
  that starts a session picks by profile, so grouping the Profile step by harness gives the choice with no new step
  (chosen by the user on 2026-12-02).
- **A pinned profile that hides the other harnesses.** A project would be blocked whenever its pinned harness is.
- **Joining by a harness-minted id reported after start.** A relay can connect before the id is reported, so the join
  would need a wait and a timeout; the row id is in the environment before the process starts.
- **Moving `claudeConfigDirs` out of the docs index file.** Terminal runs of `docs_index.py` would lose the list.
- **Docs reading each harness's installed-plugins file by a declared path.** It leaves the JSON and TOML formats in
  docs.
- **A harness plugin refusing to stop while its sessions run.** A code change to the adapter would wait for every
  session to end.
