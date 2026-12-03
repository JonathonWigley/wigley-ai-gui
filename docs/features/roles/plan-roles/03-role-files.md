# 03 — Role files and the ai project's settings

Status: done
Type: Task
Rung: standard · settings files in the shape of `~/Documents/ai/.claude/settings.local.json`, whose every value is pinned below and was verified live at plan time (plan.md P3)
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files (ai):
- create `wigley-agents/roles/README.md`
- create `wigley-agents/roles/worker/rules.md`
- create `wigley-agents/roles/manager/rules.md`
- create `wigley-agents/roles/manager/claude.settings.json`
- create `.claude/settings.json`
Consumes:  the role folder shape in `docs/features/roles/design.md` (app repo, docs written ahead)
Produces:  the `worker` and `manager` roles in `~/wigley-agents/roles/` · the `ai` project's committed Claude settings
Decisions:
- **Gate first.** These files change what the agent's own sessions load. Before writing any of them, post a `question`
  to Work Harness:
  - choice 1, tagged `approves`: "Approve: create ~/wigley-agents/roles (manager settings: Artifact off, 7
    connectors denied, 5 machine skills off) and ai/.claude/settings.json (pt-platform-skills, pf-data and
    pf-platform plugins and the pf-data-mcp connector off for every session in ai)"
  - choice 2: "Hold"
  - Write nothing until choice 1 comes back. Nothing third-party is installed.
- **`manager/claude.settings.json`**, exactly:
  ```json
  {
    "enableArtifact": false,
    "deniedMcpServers": [
      { "serverName": "claude.ai Figma" },
      { "serverName": "claude.ai Google Drive" },
      { "serverName": "claude.ai Meetings" },
      { "serverName": "claude.ai Claude Docs" },
      { "serverName": "claude.ai Claude Data" },
      { "serverName": "claude.ai platform-mcp-remoteconfig" },
      { "serverName": "claude.ai Gmail" }
    ],
    "skillOverrides": {
      "audio-sourcing": "off",
      "create-rcs": "off",
      "publish-feature-catalog": "off",
      "sync-project-skills": "off",
      "teamcity-builds": "off"
    }
  }
  ```
- **`worker/rules.md`**: frontmatter `description: Builds, fixes and plans work in one session.` and no body. The
  worker turns nothing off, so it has no settings file.
- **`manager/rules.md`**:
  - Frontmatter `description: Runs worker sessions and answers their forms.`
  - The body, written to `wigley:writing-for-agents`, says:
    - a manager session starts without the tools, connectors and skills its role's settings turn off (the list lives
      in `claude.settings.json` alone)
    - work that needs any of them, a page or an artifact included, goes to a worker started with `start_session`
    - a manager does no game work itself: it starts a worker in the game's folder
  - Write nothing else: the app's own manager rules (07) live in the app, and this file holds only the user's
    additions.
- **`roles/README.md`**:
  - What a role folder holds, in the terms of `docs/features/roles/design.md` § What a role is, linked by its GitHub
    path in `JonathonWigley/wigley-ai-gui`.
  - The two roles.
  - That the app reads the folder through its chat `rolesFolder` setting.
  - That `wigley-ai-marketplace/scripts/check_roles.py` checks it.
  - That a role lists only what it turns off.
- **`ai/.claude/settings.json`**, exactly:
  ```json
  {
    "enabledPlugins": {
      "pt-platform-skills@peoplefun-platform": false,
      "pf-data@synced": false,
      "pf-platform@synced": false
    },
    "deniedMcpServers": [{ "serverName": "claude.ai pf-data-mcp" }]
  }
  ```
- **`AgentsStandardMapping.md`** keeps its planned mark: the app does not read the folder until 04 lands, and 08
  drops the mark.
- **Live check of the project file**, after the write in this worktree:
  - Run a headless `claude -p` with its cwd at the worktree root (the `plan.md` P3 method; any `--model haiku` start
    that prints the `system`/`init` event).
  - Its `plugins` must lack `pf-data`, `pf-platform` and `pt-platform-skills`, and its `mcp_servers` must lack
    `claude.ai pf-data-mcp`.
  - Then run with `--settings <worktree>/wigley-agents/roles/manager/claude.settings.json`: `tools` lacks `Artifact`,
    `mcp_servers` lacks the seven, and `skills` lacks the five.
  - Record both outputs' relevant lines in Proof.
GIVEN the committed project file WHEN a session starts in the `ai` folder THEN the PeopleFun data plugins and pf-data-mcp are absent
Tests: none. These are settings with no logic; the live check above and 09 cover them.
Done when: the gate was approved, the two live checks passed and are recorded in Proof, and the commit is made.
Commit: one commit for the group in the `ai` repo.

## Proof

Commit 1be275b74 (ai) · proof: Live check 1 (cwd ai worktree): no pt-platform-skills, pf-data, pf-platform plugins, no claude.ai pf-data-mcp. Check 2 (--settings manager): no Artifact tool, seven connectors blocked, five skills absent (exit 1 was error_max_turns of the 1-turn probe). check_roles.py clean. · concerns: pt-platform-skills also loads as the org-synced copy pt-platform-skills@synced; both ids turned off
