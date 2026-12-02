# 16 — Final verification

Status: not started
Type: Task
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
  app's own fake agent (`scripts/fake-acp-agent.mjs`), so no third-party code runs. That run registers the app's fake
  harness `Fake` beside `fake-auri` and `fake-acp` and leaves Claude Code out (task 14), so every row that needs a
  second, non-ACP harness uses `Fake`.
- The live Auri check runs against the built ACP server the plan's last Preconditions row proved (harness entry
  1.8). If `auri acp` stopped answering since preflight, the wrap-up carries one line: `Not checked: a live Auri
  session (auri acp did not answer initialize)`. No install or build of Auri is part of this task.
- Nothing here destroys the user's state. The drive skill makes no Auri folder of its own, and a drive on `claude`
  runs agents in the user's real home (`driveAgents`, `src/main/main.ts` about line 429), where the default Auri entry
  reads `~/.auri`. So the live rows that need no credential run on a fresh folder the agent makes under the session
  scratchpad (`<scratch>/auri-home`), never the user's `~/.auri`: a shell run with `AURI_HOME=<scratch>/auri-home`,
  and in a drive on `claude`, `setting acp.agents` with the Auri entry's profile `configDir` set to that folder.
- The live rows that need a signed-in Auri (a turn, a steer, `/clear`, a compaction, background activity, an
  interrupt, an ask, the account reading signed in after a sign-in) cannot run on a fresh folder, and the user's
  `~/.auri` is not used. The wrap-up names them in one line: `Not checked: a live Auri turn and a signed-in account
  (need a signed-in AURI_HOME)`.
- No ACP agent launches the relay yet: the fake agent never reads `mcpServers`, and Auri ignores them until its MCP
  stage. Task 05's relay hello under an ACP agent is named in one line: `Not checked: the relay hello under an ACP
  agent (no ACP agent launches the relay yet)`.

GIVEN every task committed WHEN the gates, the deferred checks and the drive run THEN each passes, and the user sees
a screenshot of the grouped Profile step.

Checks:
1. Gates: `npm run typecheck`, `npm run lint`, `npm test` — each exits 0.
2. Deferred checks — each task's "Deferred to 16" lines, one row each:

   | From | Check | Where |
   |---|---|---|
   | 02 | A Claude session still starts, streams, answers a permission prompt, is detached by a relaunch and re-attached with its history | drive, `--harness claude` |
   | 03, 14 | The Profile step lists `Fake`, `Fake Auri` and `Fake ACP agent`, each under its own heading, the cursor on `fake-auri`'s profile, and no Claude Code; screenshot it | drive, `--harness acp-fake` |
   | 04 | The `/` completion of a `Fake` row lists `/reset`; that of a `fake-acp` row does not | drive, `--harness acp-fake` |
   | 06 | After one `fake-acp` session has run, the Schedules editor's control rows change when the Profile row changes from a `Fake` profile to the `fake-acp` profile | drive, `--harness acp-fake` |
   | 14 | `fake-auri`: a chat turn, a permission card answered, an interrupt during `fake: hold`, `/clear`, and `fake: retry` showing one reply | drive, `--harness acp-fake` |
   | 13 | After `_auri/stream_discarded` (`fake: retry`), what chat draws for the assistant entry sent again with empty text; screenshot it | drive, `--harness acp-fake` |
   | 14 | `fake-acp`: a chat turn, a permission card, an interrupt, and a line typed during a turn waiting until the turn ends | drive, `--harness acp-fake` |
   | 14 | Screenshots of the `fake-auri` chat with a tool call, a compaction row (`fake: compact`) and a subagent (`fake: agents`), checked by eye | drive, `--harness acp-fake` |
   | 11 | `AURI_HOME=<scratch>/auri-home auri auth status --json` prints `signedIn: false`, and the account view of a drive on `claude` with that folder as the Auri profile reads signed out | live, the `auri` binary, the fresh folder |
   | 11 | An Auri sign-in from the start prompt's sign-in step, on the fresh-folder profile, shows `AURI_HOME=<scratch>/auri-home auri auth add anthropic` in its error (plan.md § Decisions, Sign-in) | live, drive on `claude`, the fresh folder |
   | 05 | The relay hello under an ACP agent | `Not checked:` line (Decisions) |
   | 11, 13 | One ask through `auri --prompt`; a live Auri session: a turn, steer mid-turn, `/clear`, compaction, background activity, an interrupt | `Not checked:` line (Decisions) |

3. Drive runs: follow the repo's drive skill for each `drive` row, `--harness claude` for 02's and the live rows,
   and `--harness acp-fake` for the rest. Show the Profile step screenshot, the `fake: retry` screenshot and the
   `fake-auri` screenshots to the user in the wrap-up by their absolute paths.
4. Live rows: run against the built Auri the last Preconditions row proved, on the fresh `<scratch>/auri-home`
   folder only.

Tests:     none new (verification only)
Done when: every check above passes or is named in a `Not checked:` line; the screenshots are in the wrap-up
Commit:    only for a fix a check forced, one commit per fix
