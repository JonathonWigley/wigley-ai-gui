# Session roles

**Contents**

- **Status** — what is built.
- **What a role is** — the role folder, its files, and the app settings that find it.
- **Picking a role** — the start prompt's Role step and `start_session`'s `role`.
- **How a role reaches a session** — the row's role, the launch, and a change mid-session.
- **Managers** — the manager tag is the row's role.
- **Roles on this Mac** — the user's two roles and what each turns off.
- **Rejected** — the choices weighed and dropped.

## Status

Built: the roles catalog, the Role step, `start_session`'s `role`, the role at each launch, the manager tag as the
row's role, and the pinned manager rules. Not built: `codex.toml`, and a process restart when a live row's role
changes. Research: R32 (option B) and R29.

## What a role is

A role is a folder `<rolesFolder>/<name>/`, in open formats, holding what a session of that role is told and what it
starts without:

- `rules.md`: Markdown added to the session's system prompt at every process start, on every harness. A YAML
  frontmatter `description:` line, when present, is a one-line summary for agents and tools (the Role step shows the
  name only), and is stripped before the text reaches the session.
- `claude.settings.json`: Claude Code settings the claude-code adapter passes with `--settings` (one file, the
  highest settings scope below managed). A role turns things off: `enableArtifact: false`, `deniedMcpServers`,
  `skillOverrides` for a non-plugin skill, `enabledPlugins` with `false`. A new skill, plugin or connector therefore
  reaches every role until a role turns it off.
- `codex.toml`: not read yet; the Codex adapter's file once one launches Codex (follow-up).
- `role.json`: a JSON object. `preloadTools` lists bare names of the app's MCP tools (such as `ask_round`) that the
  role's sessions load up front, where a session otherwise finds a tool through tool search. A missing `preloadTools`
  is an empty list, and an empty name is dropped. A file that is no JSON object, or whose `preloadTools` is present
  but no list of strings, is logged and ignored; a file that cannot be read is logged, and the role keeps its rules
  and settings with no preloaded tools.

Each file may be missing. Chat lists every subfolder of `rolesFolder` as a role, by folder name.

Chat settings:

- `rolesFolder`: the folder of role folders; `~` expands. Empty (the default), the app has no roles, shows no Role
  step and launches every session as it does today.
- `defaultRole`: the role a session takes when nothing picks one, such as a row saved before roles existed
  (default `worker`). It does not order or pre-select the Role step. A missing role folder of that name means no role.

## Picking a role

- The start prompt shows a **Role** step after the Profile step and before sign-in, through the Profile step's one
  continuation (`checkProfile`), on every start, `Ctrl+n` included, whenever `rolesFolder` lists any role. Its rows are
  the roles by name, so `manager` comes before `worker`. Each row shows the name only, and the cursor starts on the
  first row. The `description` line is not drawn. The step is never skipped while a role exists: it is
  the one place a session's role is chosen.
- `start_session` takes an optional `role`, a role folder's name. Left out, the new session takes `defaultRole`. An
  unknown name fails the call with the list of roles.

## How a role reaches a session

- The row keeps its role (`role: string | null`) with the row, across a clear, a process restart and a relaunch, the
  way it keeps `permissions`. `LaunchRequest`, `StartRequest`, `ResumeRequest` and `AdoptRequest` carry it.
- At each process start chat resolves the role's folder and passes `AgentStart.role` (`{ name, folder } | null`); the
  claude-code adapter adds `--settings <folder>/claude.settings.json` when that file exists. Chat adds the role's
  `rules.md` text to `AgentStart.instructions` after the global texts and before the row readers' texts.
- Chat reads the role's `preloadTools` with the role catalog and registers a preload source with the sessions plugin
  (`addToolPreload`). Each `tools/list` a session's relay answers marks every tool the source names with the session's
  harness's preload mark; the claude-code harness's mark is `anthropic/alwaysLoad: true`, which has Claude Code load the
  tool at start. A harness with no mark leaves the list unmarked, and a name no tool has is logged and ignored.
- A role folder that vanished, or a role name no longer in the folder, starts the session with no role and logs it.
- A role change on a live row (`chat.setRole`) is saved at once and applies at the row's next process start. A
  resumed conversation keeps the system prompt of its first request until it compacts (`agent-chat/design.md`, the
  instructions paragraph), so the plugin that changes a role calls chat's
  `pinsMoved`, and the row's next turn leads with the new rules in the changed-pins note, as the managers plugin does at
  a tag or untag.

## Managers

- The manager tag is the row's role: the managers plugin's `role` setting (default `manager`) names the role that
  makes a row a manager. Picking that role at start, `start_session` with it, and `managers.toggleManager` all set
  it; untagging sets `defaultRole`. One record holds the tag: the row's role. A connected (terminal) row has no chat
  role, so it is never a manager: the toggle refuses it. One saved as a manager by an earlier run is dropped at the
  load, its workers released, since sessions clears its rows at app start and a connected session joins with a new
  id.
- The app pins its own manager rules on every manager row, so a clone of the app ships complete manager behaviour on
  any harness it runs:
  - `agent-plugin/rules/manager.md` is the core of the managers' procedure, written free of any one harness. It is
    added after the role's `rules.md` at each process start.
  - `agent-plugin/rules/manager-reference/` holds the rest of the procedure. It is not pinned: a manager reads each file
    on the trigger the core's table names, again after a compaction.
  - `agent-plugin/rules/worker-of-manager.md` joins a worker's note.
  - The role's `rules.md` holds only the user's own additions.
  - Pinned text survives compaction, where a skill body comes back cut to 5k tokens (R32.6, R32.7).
- Tagging mid-session sends the manager rules at the next turn start (above); `enableArtifact` and the connector
  switches apply at the row's next process start.

## Roles on this Mac

`~/wigley-agents/roles/` (see its `README.md`) holds `worker`, `manager` and `artifact-publisher`; the app's
`rolesFolder` names it.

- **worker** turns off only the Artifact tool: every skill, the game skills included, and every connector stay. It is
  the default role, so the user's own sessions, auto-retros and scheduled sweeps run as it too.
- **artifact-publisher** keeps the Artifact tool and turns off the manager's connectors and machine skills. A manager or a
  session with no manager starts one with `start_session` to publish a page; a manager's worker asks its manager to.
- **manager** starts without the Artifact tool (a page a manager is asked for goes to an artifact-publisher), without the
  connectors managers never call (Figma, Google Drive, Meetings, Claude Docs, Claude Data, platform-mcp-remoteconfig,
  Gmail; Slack, Atlassian Rovo and pf-data-mcp stay), and with the five machine skills off. Its `rules.md` holds the
  user's own manager rules.
- The `ai` project's committed `.claude/settings.json` turns off `pt-platform-skills@peoplefun-platform`,
  `pt-platform-skills@synced`, `pf-data@synced`, `pf-platform@synced` and the pf-data-mcp connector for every session there, terminal ones
  included.
- `wigley-ai-marketplace/scripts/check_roles.py` fails when a role's settings use a key it does not know, turn off a
  plugin no marketplace on this Mac lists (synced plugin ids are read from bucket folders, `synced/<bucket>/<name>[~gN]/`, and dot-named role folders are skipped, as the app's catalog does), or a loose skill that does not exist, or when every role turns one plugin
  off.

## Rejected

- **A game-worker role and game plugins.** Every worker keeps the game skills (the user, 2026-12-03: "one worker with
  all the game skills on"), so a worker handed game work mid-session already has them. Moving the six plugin game
  skills into their own plugins only to switch them off for managers would save about 830 tokens a manager call at
  the cost of a second app plugin and about 25 rewritten references; the five machine skills, which are not plugin
  skills, are turned off by name instead. A skill whose size matters is cut by moving detail into reference files.
- **The role inside the Profile step** (D37's grouped step). That step is skipped when one profile remains or a
  project pins one, so the choice would vanish for most starts.
- **An agent definition per role** (`--agent`): a non-empty body replaces Claude Code's whole system prompt, and its
  `skills:` list restricts nothing (R32.1, R32.2).
