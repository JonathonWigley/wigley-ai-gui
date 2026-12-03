# 09 — Final verification

Status: not started
Type: Task
Wave: 6 · Depends on: 08
Plan: [plan.md](plan.md)

Run by `wigley:make` in its live session after the test gate, through the app's drive tooling
(`.agents/skills/drive/SKILL.md`) on a built run of this branch. Risk tier: every session the app starts changes how
it launches, so each check below is a live run.

**Setup.**
- The `ai` work (02, 03, 08) lives in the run's `ai` worktree until the hand-off push, so `~/Documents/ai` does not
  hold it yet. Every `ai` path below is that worktree's absolute path, written `<ai>`, as the run log names it.
- Point the driven run's chat `rolesFolder` at `<ai>/wigley-agents/roles` (03's files).
- Read each started session's launch through its process args, `ps -o args= -p <pid>` of the `claude` child, and
  through the `system`/`init` event of a headless `claude -p` run with the same cwd and `--settings` (the `plan.md`
  P3 method).

**Checks.**

- **E1 (expected) — a manager's first request.**
  - Start a session from the start prompt, picking Manager in the Role step, in `<ai>` (its `.claude/settings.json`
    is 03's).
  - Its args carry `--settings <ai>/wigley-agents/roles/manager/claude.settings.json`, the absolute path.
  - The init lacks:
    - `Artifact`, `ArtifactComments` and `ArtifactData`
    - the seven denied connectors
    - the five machine skills
    - the `pf-data`, `pf-platform` and `pt-platform-skills` plugins (the `ai` project file)
  - The init keeps `claude.ai Slack`, `claude.ai Atlassian Rovo` and the `wigley` and `auri` skills.
  - The row shows as a manager with the manager model and effort.
- **E2 (expected, proved headless at plan time — compaction) — the rules survive a forced compaction.**
  - Read the first body line of `<ai>/wigley-agents/roles/manager/rules.md` and the first line of
    `agent-plugin/rules/manager.md`; these two strings are the expected values.
  - In E1's manager, send `/compact`.
  - Then ask it to quote the first line of each set of pinned manager rules, without naming either line.
  - Both strings appear in its reply, and in no prompt the check sent.
- **E3 (expected) — a worker keeps everything.**
  - Start a session picking Worker (Enter on the Role step) in `~/Documents/dev/peoplefun/new-games-prototypes`.
  - Its args carry no `--settings`.
  - Its init holds `Artifact`, `wigley:unity-playtest`, `auri:live-view`, `auri:builds` and the five machine skills.
- **E4 (low-confidence: snapshot resume) — tagging mid-way.**
  - Tag E3's worker with `<Leader>bm` while it rests.
  - Its next turn start gets the tagged message with the manager rules.
  - After a process restart (send to the row after its process ends, or `/clear`), its args carry the manager
    `--settings`.
  - Untagging sends `This session is no longer a manager: the manager rules above no longer apply.` at the next
    turn start.
- **E5 (expected) — `start_session` with a role.**
  - From E1's manager, call `start_session` with `role: "manager"`. The new row is a manager, and its args carry
    the manager `--settings`.
  - Call it with `role: "boss"`. It fails with the roles list.
- **E6 (expected) — the Role step look.**
  - The live Role step at the live window size matches the render signed off in 01.
  - The `Ctrl+n` open and a project with a pinned profile both show the step.
- **E7 (expected) — the role check.**
  - `python3 <ai>/wigley-ai-marketplace/scripts/check_roles.py` exits 0 on the worktree's roles (its default root).
  - Exits 1 on a scratch copy given `--roles-root` whose manager settings name `ghost` in `skillOverrides`.

**After the push** (not a check): with the app carrying roles installed, ask Work Harness for an `approves` pick to
set `"chat": { "rolesFolder": "~/wigley-agents/roles" }` in the user's `~/.config/wigley-ai-gui/settings.json`.
Set it on approval. That setting changes what every session the app starts loads. Without an approval it goes into
the run's result to Work Harness as the one step left for the user.

## Proof
