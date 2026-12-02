# 16 — Final verification

Status: not started
Type: Task
Rung: standard · runs checks and the drive, changes no code unless a check fails
Wave: 7 · Depends on: 01–15 (it checks the whole committed run)
Plan: [plan.md](plan.md)

Files:
- none planned; a failing check is fixed in the file it names, as its own commit

Consumes:  the committed code of tasks 01–15
Produces:  nothing code reads

Decisions:
- Run every check below in the worktree, in this order: the whole-repo gates, then the deferred checks, then the drive
  run, then the live Auri check. A failing check is fixed at its cause and the gates run again.
- The drive runs with `--harness acp-fake` per the repo's drive skill (`.agents/skills/drive/SKILL.md`). It is the
  app's own fake agent (`scripts/fake-acp-agent.mjs`), so no third-party code runs.
- The live Auri check runs against the built ACP server the plan's last Preconditions row proved (harness entry
  1.8). If `auri acp` stopped answering since preflight, the wrap-up carries one line: `Not checked: a live Auri
  session (auri acp did not answer initialize)`. No install or build of Auri is part of this task.
- Nothing here destroys the user's state: the drive and the live check use the drive skill's own profile and data
  folders, never the user's `~/.auri` sign-in or app data.

GIVEN every task committed WHEN the gates, the deferred checks and the drive run THEN each passes, and the user sees
a screenshot of the grouped Profile step.

Checks:
1. Gates: `npm run typecheck`, `npm run lint`, `npm test` — each exits 0.
2. Deferred checks — each task's "Deferred to 16" lines, one row each:

   | From | Check | Where |
   |---|---|---|
   | 02 | A Claude session still starts, streams, answers a permission prompt, is detached by a relaunch and re-attached with its history | drive, `--harness claude` |
   | 03, 14 | The Profile step lists both fake agents, each under its own heading, and no Claude Code; screenshot it | drive, `--harness acp-fake` |
   | 14 | `fake-auri`: a chat turn, a permission card answered, an interrupt during `fake: hold`, `/clear`, and `fake: retry` showing one reply | drive, `--harness acp-fake` |
   | 13 | After `_auri/stream_discarded` (`fake: retry`), chat hides the assistant entry sent again with empty text | drive, `--harness acp-fake` |
   | 14 | `fake-acp`: a chat turn, a permission card, an interrupt, and a line typed during a turn waiting until the turn ends | drive, `--harness acp-fake` |
   | 14 | Screenshots of the `fake-auri` chat with a tool call, a compaction row (`fake: compact`) and a subagent (`fake: agents`), checked by eye | drive, `--harness acp-fake` |
   | 11 | `auri auth status --json` and one ask through `auri --prompt` against the user's `auri` | live |
   | 11 | An Auri sign-in from the start prompt's sign-in step shows `AURI_HOME=<dir> auri auth add anthropic` in its error (provisional, plan.md § Decisions) | live, a signed-out drive profile |
   | 13 | A live Auri session: a turn, steer mid-turn, `/clear`, compaction, background activity, an interrupt | live |

3. Drive runs: follow the repo's drive skill for each `drive` row, `--harness claude` for 02's and
   `--harness acp-fake` for the rest. Show the Profile step screenshot and the `fake-auri` screenshots to the user in
   the wrap-up by their absolute paths.
4. Live rows: run against the built Auri the last Preconditions row proved, on a drive profile whose `AURI_HOME` is
   a fresh folder the drive skill makes, never the user's `~/.auri`.

Tests:     none new (verification only)
Done when: every check above passes or is named in a `Not checked:` line; the screenshot is in the wrap-up
Commit:    only for a fix a check forced, one commit per fix
