# Session roles — plan

Feature: session roles · Implements: none · Ticket: none · Intake: I39
Target: wigley-ai-gui `main`, and the `ai` repo `main` for tasks 02 and 03 · Written: 2026-12-03

REQUIRED SUB-SKILL: Use wigley:make to implement this plan

## Goal

Every session the app starts runs as a role: worker or manager. The user picks the role in a Role step of the start
prompt (cursor on Worker), and a manager can pass one to `start_session`. A role is a folder of open-format files in
`~/wigley-agents/roles/`: a Claude settings file the app passes with `--settings` and a rules file it pins into the
system prompt. A manager starts without the Artifact tool, the seven connectors managers never call and the five
machine skills, and keeps its manager rules through compaction. Workers keep everything, the game skills included.

## Architecture

- **App (wigley-ai-gui)**:
  - The chat plugin owns roles: the `rolesFolder` and `defaultRole` settings, the roles catalog, the Role step, the
    row's saved role, and `AgentStart.role`.
  - The claude-code adapter maps `AgentStart.role` to `--settings`.
  - The managers plugin makes the row's role its tag.
  - `start_session` takes `role`.
- **`ai` repo**:
  - `wigley-agents/roles/` holds the role files.
  - `.claude/settings.json` turns the PeopleFun data plugins and the pf-data-mcp connector off for the `ai` project.
  - `wigley-ai-marketplace/scripts/check_roles.py` checks the roles.
- **Out of the repos**: none. `~/.claude/settings.json` is not touched.

```
start prompt: Folder/Project → Profile → Role → sign-in → Session
                                         │ StartRequest.role / ResumeRequest.role
start_session(role) ─────────────────────┤ LaunchRequest.role
                                         ▼
chat row: role (saved, kept across clear/restart/relaunch) ◄── chat.setRole ◄── managers.toggleManager
                                         │ each process start
                       roles.resolve(role ?? defaultRole)   (catalog refreshed through Files before the start)
                       ├─ rules.md text → AgentStart.instructions (after global texts, before row readers)
                       └─ AgentStart.role {name, folder}
                                         ▼
claude-code adapter: stat <folder>/claude.settings.json → --settings <path> (when the file exists)
```

## Preconditions

- **P1, before any app task** (01, 04–08): `plan/forms-queue` is on `origin/main`. Its session, Forms Queue Make,
  pushes it when its user asks. It changes `chat/contract.ts`, `chat-sessions.ts`, the chat layouts, the managers
  plugin, the `managing-workers` skill and `managers/design.md`. (`managers-gaps`, the other branch this waited on,
  landed in `fa765ef8`, auri 1.30.0, before the cold read.)
  - Check: `git -C ~/Documents/wigley-ai-gui fetch origin && git -C ~/Documents/wigley-ai-gui merge-base --is-ancestor plan/forms-queue origin/main`.
  - When it fails, wait. Re-read each app task's Files against `git diff --name-only e1bbd3f2..origin/main` first.
  - Tasks 02 and 03 do not wait. They, and 08's `ai` edit, run in an `ai` worktree per
    `~/wigley-agents/WigleyRepos.md` § Commit and push, which the run log names as `<ai>`; 09 reads the `ai` files
    there, since they reach `~/Documents/ai` only at the hand-off push.
- **P2**: written against app `origin/main` a0e42320 and `ai` `origin/main` f702da872; the plan branch was rebased
  onto app `origin/main` e1bbd3f2 at the cold read, after `managers-gaps` landed. The cold readers judged the tasks
  against a0e42320's tree, so each app task re-reads its Files as they stand before starting.
- **P3, verified live at plan time** (2026-12-03, Claude Code 2.1.327):
  - What was checked:
    - A headless `claude -p … --output-format stream-json --verbose --model haiku` was started in
      `~/Documents/ai`, with and without `--settings` (probe script in the planning session's scratchpad,
      `roles-probe/probe.py`).
    - The `system`/`init` event was read: `tools`, `mcp_servers`, `plugins`, `skills`.
  - Results:
    - `enableArtifact: false` in `--settings` removes `Artifact`, `ArtifactComments` and `ArtifactData`, although
      user settings set `CLAUDE_CODE_ARTIFACT=1`.
    - `deniedMcpServers: [{"serverName": "claude.ai Figma"}]` removes that connector from `mcp_servers`.
    - `skillOverrides: {"audio-sourcing": "off"}` removes that loose skill.
    - `enabledPlugins: {"pf-data@synced": false}` removes the plugin and its skills.
    - `--resume <id> --settings <file>` applies the file on a resumed conversation.
    - Compaction: a conversation started with `--append-system-prompt "PINNED-MARK-4417: …"` (the flag the
      claude-code adapter passes the instructions with), then `--resume`d with the same flag and the prompt
      `/compact`, then resumed again, quoted the line verbatim and reported a summary of earlier messages. Pinned
      instructions survive compaction.
  - Re-check: none needed before the run; task 03 checks the project-scope forms live.
- **P4**: `~/.claude/plugins/known_marketplaces.json` maps each marketplace to its `installLocation`, and
  `~/.claude/plugins/synced/*/` holds claude.ai-synced plugins as `<name>~g<n>` folders.
  - Check: `python3 -c "import json;print(json.load(open('$HOME/.claude/plugins/known_marketplaces.json')).keys())"`.

## Docs written ahead

- App commit `31b591ff` on `plan/roles`:
  - `docs/features/roles/design.md` (new)
  - `docs/features/agent-harnesses/design.md` § Profiles and the agent of a session (the Role step bullet)
- `ai` commit `cdbdca3d6` on `main`: `wigley-agents/AgentsStandardMapping.md` (the roles row, marked planned).
- Written by tasks instead, because unpushed branches rewrite these files (P1):
  - `docs/features/managers/design.md` (06, 07)
  - `docs/features/agent-chat/design.md` (04)
  - `docs/features/projects/design.md` (05)
- Written by tasks instead, because each describes files its task creates:
  - `wigley-agents/roles/README.md` (03)
  - the marketplace `AGENTS.md` layout and Done lines (02)

## Mandatory Reads

- App: `AGENTS.md`, through line 1632 or its last line; `.agents/skills/drive/SKILL.md` (tasks 01 and 09).
- `ai`: `wigley-ai-marketplace/AGENTS.md` (02); `~/wigley-agents/WigleyRepos.md` (02, 03).
- `docs/features/roles/design.md`, the spec for every task.

## Design Overview

Decisions (the form and notice that settled each):

- **Roles**: two roles, `worker` and `manager`. No game-worker role and no game-skills guard: every worker keeps the
  game skills (the user, Q3 choice 2, 2026-12-03).
- **Role files**: a role is `<rolesFolder>/<name>/` with an optional `rules.md` (frontmatter `description`, stripped)
  and an optional `claude.settings.json`. It lists only what it turns off (R32 option B, user pick).
- **Role step**: after Profile, on every start, cursor on `defaultRole`. Rows run `defaultRole` first, then by name
  (Q1 choice 1).
- **Connectors**: one manager role and one deny list. Slack, Atlassian Rovo and pf-data-mcp stay (Q4 choice 1).
- **Game plugin split**: dropped. The five machine skills go off by `skillOverrides`, and the six plugin game skills
  stay where they are (decided, posted to Work Harness, message 5002).
- **The manager tag**: it is the row's role, through the managers plugin's `role` setting (decided).
- **A mid-way role change**: it is saved at once and applies at the next process start. Its rules also go as a
  message at the next turn start (decided; `--resume` keeps the first request's system prompt).
- **The roles catalog**: in the chat plugin (decided: chat owns the start prompt, the launch request and the
  instructions order). It reads disk only through the injected `Files`, refreshed at named points, and answers
  `startProcess` synchronously from its last refresh (decided at the cold read: plugin main code never reads
  `node:fs`, and `startProcess` is synchronous).
- **A row with no saved role** (a record from before this lands, or a start with no Role step) runs as
  `defaultRole` at each process start; a saved manager with no role keeps its tag through the managers reconcile
  (decided at the cold read). The claude-code adapter picks its own file from the role folder, so the next harness adds its
  own file (`codex.toml`) beside it.
- **Codex**: not launched by the app. `codex.toml` is a follow-up (R32.10).
- **The manager rules' home**: the app pins its own manager rules (`agent-plugin/rules/`), written harness-neutral,
  and the `auri:managing-workers` skill goes. The role's `rules.md` holds only the user's additions (Q2 choice 1;
  the user: "i do want to be able to use this flow with auri/codex/claude").

Out of scope, as follow-ups:

- The duplicate `~/wigley-agents/AGENTS.md` attachment on reads under `wigley-agents` (R32.8). The plugin list shows
  a built-in `cc-plugin-agents-md` plugin, so whether `claudeMdExcludes` reaches it needs a check first.
- Codex and Auri roles (R32.10): how each receives the pinned rules and its role's own settings (`codex.toml`,
  profiles, `skills.config`) once the app launches them. Documented, not tested.
- Shortening the game skills' descriptions, with detail moved into reference files.
- A process restart when a live row's role changes.

## File Structure

Shared names (every task uses them verbatim):

- `RoleEntry` in `src/plugins/chat/contract.ts`: `{ name: string; description: string | null }`.
- In `src/plugins/chat/main/roles.ts`:
  - `ResolvedRole`: `{ name: string; folder: string; rules: string | null }`.
  - `RoleCatalog`:
    - `refresh(): Promise<void>`: reads the roles folder through `Files`; never rejects
    - `list(): RoleEntry[]`: from the last refresh, `defaultRole` first, then by name
    - `resolve(name: string | null): ResolvedRole | null`: synchronous, from the last refresh
    - `defaultRole(): string`
    - `folder(): string`: the `~`-expanded `rolesFolder`, `''` when unset
  - `createRoleCatalog(deps: RoleCatalogDeps): RoleCatalog`, with `RoleCatalogDeps = { files: Pick<Files, 'list' |
    'stat' | 'read'>; paths: Pick<Paths, 'expandTilde' | 'join'>; homeDir: string; settings: () => { rolesFolder:
    string; defaultRole: string }; log: PluginLog }`.
  - `parseRulesFile(text: string): { description: string | null; body: string | null }`.
  - Refresh points: chat start, a change of `rolesFolder` or `defaultRole`, each `roles` channel call (01); each
    async request handler that leads to a process start (04); `roleRules` (04); `start_session` with a role (05).
- `StartRequest.role: string | null`, `LaunchRequest.role?: string`, `ResumeRequest.role?: string` (01) and
  `AdoptRequest.role: string | null` (04) in `src/plugins/chat/contract.ts`.
- `ChatSessionsDeps.roles: Pick<RoleCatalog, 'refresh' | 'resolve' | 'defaultRole' | 'folder'>` (04).
- `AgentStart.role: { name: string; folder: string } | null` in `src/contracts/agent.ts`.
- `ChatMainExports.setRole(rowId: string, role: string | null): void`,
  `ChatMainExports.roleOf(rowId: string): string | null`, `ChatMainExports.defaultRole(): string`,
  `ChatMainExports.roleRules(role: string): Promise<string | null>`, and
  `ChatMainExports.onRoleChanged(listener: (rowId: string, role: string | null) => void): Disposable`, in
  `src/plugins/chat/contract.ts`.
- The chat channel `roles`, which returns `RoleEntry[]`.
- Settings: chat `rolesFolder` (default `''`) and `defaultRole` (default `'worker'`); managers `role` (default
  `'manager'`).

New files:

- `src/plugins/chat/main/roles.ts` and its test: the catalog, one module beside `projects.ts`.
- `wigley-ai-marketplace/scripts/check_roles.py` and its test: the role check, beside `check_pointers.py`.
- `wigley-agents/roles/{README.md, worker/rules.md, manager/rules.md, manager/claude.settings.json}`.
- `.claude/settings.json` at the `ai` root.

Boundary rules:

- App code names no personal path: the roles folder comes only from the `rolesFolder` setting.
- The app names the files `claude.settings.json` and `rules.md` only inside `roles.ts` (rules) and the claude-code
  harness (settings).
- Chat main reads role files only through the injected `Files`, never `node:fs`.

## Tasks

> `wigley:make` ticks a box once its group is committed and proved, and sets `Status: done` in the
> task document in the same change. The run is done when every box is ticked.

Critical path: 01 → 04 → 06 → 07 → 08 → 09

### Wave 1
- [x] [Role step and roles catalog, with the look signed off](01-role-step.md)
- [x] [Role check script](02-check-roles.md)
- [x] [Role files and the ai project's settings](03-role-files.md)

### Wave 2
- [x] [The role reaches the launch](04-role-launch.md) — after 01

### Wave 3
- [x] [start_session takes a role](05-start-session-role.md) — after 01, 04
- [x] [The manager tag is the row's role](06-manager-role-tag.md) — after 04

### Wave 4
- [x] [Manager rules pinned](07-manager-rules.md) — after 06

### Wave 5
- [x] [Doc re-read](08-doc-re-read.md) — after 02, 03, 05, 07

### Wave 6
- [ ] [Final verification](09-final-verification.md) — after 08

## Run log

Review base: 08b4615fc

### Groups
- 02 · standard · a7fce7dd1 · diff read against every Decision and test row; py_compile clean; check_pointers' one failure is a pre-existing ~/wigley-agents/learning/candidates line outside this change; unit tests wait for the test gate · concerns: nothing run by the worker; the synced file-beside-folders row also fires the single-role off line, unasserted
- 01 · hard · 4997c3170 · Diff read; typecheck 0, lint 0, chat tests 2953/2953. Look signed off by the user with a change (name-only rows, Manager first); re-rendered at 2x (.drive/roles-look2/screenshots/role-step.png) and checked against the Project step. · concerns: Role mapped at the launch sites with ?? null; roles list by name (code-unit order), not default-first
- 03 · standard · 1be275b74 (ai) · Live check 1 (cwd ai worktree): no pt-platform-skills, pf-data, pf-platform plugins, no claude.ai pf-data-mcp. Check 2 (--settings manager): no Artifact tool, seven connectors blocked, five skills absent (exit 1 was error_max_turns of the 1-turn probe). check_roles.py clean. · concerns: pt-platform-skills also loads as the org-synced copy pt-platform-skills@synced; both ids turned off
- 04 · deep · 4583981f2 · Diff read: every Produces signature present (AgentStart.role, AdoptRequest.role, ChatSessionsDeps.roles, the five ChatMainExports members); typecheck 0, lint 0, 10 touched test files pass (1456). · concerns: readRunRecord returns the raw record (adoptedRecordOf uses run.role ?? null); start_session's launch calls sync chat.launch with no refresh (handed to 05); a missing role logs at every start of its row; resume role paths have no dedicated test
- 05 · standard · e1bf7d2c0 · Diff read: role property, chooseRole validation, launch awaits refresh; wave typecheck 0, lint 0; start-session-tool tests 37/37. · concerns: StartSessionToolDeps.roles comment says default role first (stale since 01's by-name order); a call with a role refreshes the catalog twice
- 06 · deep · 0f2228cc4 · Diff read: managers.role setting and createRoleNotes(deps) with changed/forget/dispose present; wave typecheck 0, lint 0; 4 test files 396 pass. · concerns: A connected (terminal) row can no longer be tagged manager (setRole ignores it); untag does nothing when chat.defaultRole equals managers.role; ManagersChannel.toggleManager comment in managers/contract.ts describes the old flip; role note carries no MessageNotice
- 07 · hard · d8d84e6c0, aa3896b6a (ai) · Diff read: rules/manager.md and rules/worker-of-manager.md present, start.ts reads both; wave typecheck 0, lint 0; managers tests + readme-coverage + agent-plugin 627 pass; recall hook 9 pass; managing-workers grep clean over src, agent-plugin, README, docs/features/managers. · concerns: A missing pinned rules file is only logged; worker-note lines overlap worker-of-manager.md; ai mentions of auri:managing-workers left in wigley-harness/docs/features/followups/manager-facts.md and a benchmark record
- 08 · standard · 94858a692, e726f76f9 (ai) · Diff read; typecheck 0, lint 0, readme-coverage 254 pass; check_pointers only the known pre-existing failure; no planned mark left. · concerns: untag is a no-op when chat.defaultRole equals managers.role, undocumented
### Contract changes
### Rulings
- ai review base 2f88b9fd6; <ai> = /Users/jonathonwigley/Documents/.worktrees/ai-roles; app worktree /Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-roles — main agent
- 02: clean run prints nothing; a missing roles root exits 0 before the config dir is read · group 02
- 02: off-in-every-role is the intersection of each role's false plugins; a role with no or invalid settings keeps every plugin on · group 02
- Manager first by name order; defaultRole only names the role a session takes when nothing picks one (user's look sign-off) · group 01
- Added pt-platform-skills@synced: false beside the planned @peoplefun-platform line: plugin P3 found only the marketplace copy · group 03
- Channel start stays sync without refresh: the Role step's roles call refreshes just before it · group 04
- ChatChannel.clear returns Promise<void> and chat-sessions gains roleSettingsChanged(), beyond the Produces list · group 04
- StartSessionToolDeps gains roles() and launch returns Promise<string>; start.ts's start_session launch refreshes the catalog first (04's handover) · group 05
- Role note goes into the running turn or at the next turn start via sendIntoTurnOrSend, never waking a resting row; forgotten on sessionCleared and close · group 06
- managerControls.tagged runs on every real tag, not for a saved manager keeping its entry · group 06
- manager-facts plan edits skipped: that plan closed and its folder is deleted on ai main · group 07
- workerNote takes pinnedRules, RoleNotes gains managerRules(), LinkNotes gains pinnedRules(); a manager-role row gets no worker note; edits outside Files: link-notes, review-reminder, forms skill, recall hook (named the skill) · group 07
- ai worktree rebased onto ai main 9dda61da3 before 07 (40 commits behind); the ai review range is now 9dda61da3..roles
- Log scan after wave 5: typecheck and lint clean; one caused lint warning, no-useless-spread at src/plugins/managers/main/start.test.ts:280 (deliberate copy while listeners remove themselves)
### Review rounds
- Round 1 fix range: app 7586f5c88 (docs), a9ef7f34e (managers notes, toggle), 13f1837b3 (chat refresh ownership, resting-row send order); ai 102b33452 (check_roles buckets, role docs). Risk: High — 13f1837b3 changes the send and start path concurrency (async start/clear, per-row resting start, queue-before-wait). Re-review: correctness on a9ef7f34e and 13f1837b3.
- Round 2 fix range: app 1dfb2ec02 (managers: Q1 connected rows, R1 process-end forget, R2 role notices out of notifications, re-review #3/#5/#6). Risk: Medium (lifecycle listeners and a load-time untag in one plugin). Re-review: correctness on 1dfb2ec02 (cycle 2).
- Round 2 fix range: app 029bfcfaf (chat: R3 resting-start reshape, re-review #1/#3/#4/#5/#6). Risk: High (send queue concurrency). Re-review: correctness on 029bfcfaf (cycle 2). Typecheck clean, lint exit 0 over 1dfb2ec02 and 029bfcfaf.
- Fix 8bf8ffad5 (clear gate): Low, closed on commit and compile
- Fix 372a67ce1 (M1 slot watch, M2 untag paths dropped, M3 toggle waits for restore): Medium; targeted correctness read of M1: mechanism holds, NEEDS FIXES with 2 determined (seed test row; pre-existing sessionCleared forget drops a fresh process's note), both applied
- Merge 28fa44848 of origin/main 1bc43f889 (stop hold): outside the review range; the resting held-send test gained a release row; covered by the test gate
- Fix e31ae9442 (M1 read findings; pinned rules name their folder): Low, closed on commit and compile; tests at the gate
### Test gate
- Full npm test at e31ae9442 (whole suite: the run changes chat's send path, managers and the agent plugin): 23098 of 23100 pass; the 2 failures are node-files watch_TempFileEvent timing rows (src/main/files, untouched by the run), which fail on a different row each full run and pass 73/73 alone; follow-up per Work Harness. Typecheck and lint clean. ai: check_roles.py exits 0, and 1 on a ghost skillOverride (E7).
