# 07 — Final verification

Status: not started
Type: Task
Wave: 3 · Depends on: 06 (it checks the finished, re-read run)
Plan: [plan.md](plan.md)

Files (app): none; the run writes only captures under `.selftest/` and `.drive/` (both git-ignored).
Machine (no commit): the `~/.local/bin/handoff` symlink and its `~/.agents/AGENTS.local.md` § Tools line.
Consumes: everything 01–06 produce.

`wigley:make` walks these checks once, after its test gate, in its live session, in the app worktree
`/Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-manager-handoff`. The agent starts no installed app and
installs nothing: the checks run in the self-test and in a drive run, which AGENTS.md § Running and testing lets the
agent start at any time, offscreen, on its own temp home. Run each npm command as `source ~/.nvm/nvm.sh && nvm use
&& npm run …`. A drive run leaves `HOME` as the user's, so `decision`, `intake` and `handoff` read the real
domains, read-only here.

Version, changelog and README: no task bumps a version; 03 and 05 add the `## Unreleased` lines and 03 the README
rows; landing runs `npm run changelog:release` through `wigley-push`. Check 1 confirms the lines are there.

Decisions:
- Risk tier: the takeover closes a manager row and moves the user's worker links, so the live checks run filtered
  to the managers plugin (`npm run selftest -- --plugin managers`), never the whole suite.
- Drive runs use the fake harness, except check 6's last part, which names its real-Claude cost.
- **Order: land first.** `~/.local/bin/decision` and `intake` link into `~/wigley-agents/tools/`, the ai `main`
  clone, which holds 01, 02 and 04 only after the ai worktree lands. So both worktrees land on `main` before these
  checks (the plan's landing step), and checks 3 to 6 run against `main`'s tools on `PATH`. Before the land,
  `decision show --kind process` exits on an unknown flag and `handoff` is not on `PATH`.

## Before the checks

Once ai `main` holds `wigley-agents/tools/handoff/handoff`:

1. `ln -s /Users/jonathonwigley/wigley-agents/tools/handoff/handoff /Users/jonathonwigley/.local/bin/handoff`, as
   `decision` and `intake` are linked. Skip it when the link already points there.
2. Add, after the `intake` line of `~/.agents/AGENTS.local.md` § Tools,
   `` - `handoff` — symlink `~/.local/bin/handoff`; no config; reads the domain ledgers, `research`, `transcript-recall` and `~/.agents/wigley-forms/rounds/` ``
   (a machine file, never committed), unless the line is there.
3. `command -v handoff` prints `/Users/jonathonwigley/.local/bin/handoff`, and `decision show harness --kind process
   --brief` exits 0. Report both machine changes in the Proof.

## Checks

1. **Lint and docs** — expected. `npm run lint` passes (changelog, boundary, readme coverage, layers). `CHANGELOG.md`
   `## Unreleased` holds 03's and 05's lines; `README.md` lists `auri:manager-handoff`.
2. **Self-test** — expected. `npm run selftest -- --plugin managers` passes, the `hand off picker` group included;
   read `.selftest/screenshots/managers-hand-off-picker.png` against `DESIGN.md`: the picker titled
   `Hand off "managers self-test boss" to`, the row's own profile first with `· restart here`.
3. **`handoff brief`, read-only** — expected. Run
   `handoff brief harness --from 7f96ceaf-aad8-44dc-9b6f-571877817678`. Exit 0. The sections appear in plan.md's
   order: Charter, Standing instructions, Decisions in force, Duties, Relays, Open items with owners and notes, Worker
   brief path, Research cards, User messages and form answers, Predecessor's open forms; an empty store reads `none`.
   Standing instructions lists the harness `process` records (D32, D33, D35, D46, D48, D53, D54 at plan time, plus any
   recorded since: compare with `decision show harness --kind process --brief`). The user messages section holds that
   session's prompts. Run `git -C ~/Documents/ai status --short` before and after: no change.
4. **Pinned block from the real harness domain** — expected. `npm run drive -- start`, then `managers.seed` (one
   worker). Rename the seeded manager to `Work Harness` (`sessions.renameSession` on its row). `app.log` shows
   `[managers] standing instructions harness: <n> records`, where `<n>` equals the line count of
   `decision show harness --kind process --brief`. Restart the manager's process (send it a message); its row
   instructions are the managers reader's output, covered line for line by 05's
   `managerRules_AppendTheStandingInstructions`.
5. **Hand off and take over in the app** — expected for the app steps. In the same drive run, seed a manager with two
   workers (`managers.seed` with `workers: 2`) and set rules on it with `managers.setRules`. Press `Space b o` on the
   manager and pick its own profile (`restart here`): `app.log` shows `hand off: <title> → <profile>, row <new id>`
   and a new manager-role row whose first message is the takeover prompt with the old row's id, host session id and
   profile. Do check 6's steps before the takeover. Then run `managers.takeOver` as the new row's agent through
   `agent-commands.call` with `{ "sessionId": "<the new row's host session id, which forms keys its tool session by; not the row id>", "tool": "run_command", "args":
   { "command": "managers.takeOver", "arg": { "from": "<old row id>", "title": "" } } }`, and read the result with
   `agent-commands.result`: `Ran managers.takeOver.` Then `read_state managers.state`: no entry for the old row;
   worker 1 (the revived one) and check 6's attached worker under the new row; no entry for worker 2 (closed in check
   6); the new row's `answersForms` and `workerRules` equal the old row's. `app.log` holds the reply line with
   `moved 1 workers (<worker 1 id>)`. The old row and worker 2 are gone from `sessions.rows`, and the new row's title
   equals the old one. Screenshot the side bar: one manager card, two workers under it.
6. **One worker revived, one replaced** — low-confidence: the drive's fake harness runs no skill, so the app half is
   driven by hand and the agent half needs real Claude. In check 5's run, after the hand-off and before the takeover:
   - *Replaced*: attach a fresh session to the new manager with `managers.attach` (the stand-in for the new worker
     the successor's `start_session` starts), then close worker 2 with `sessions.closeSession`: worker 2's row and
     its link go, and the attached worker stays linked to the new manager through the takeover.
   - *Revived*: after check 5's takeover, `chat.sendTo` worker 1 through `run_command` as the new manager: the
     message lands in worker 1's chat and its stop report goes to the new manager.
   Then, with `npm run drive -- start --harness claude` (spends tokens; name it in the report), give a manager two
   real workers, one mid-plan with a plan folder, hand off to the same profile, and let the successor run
   `auri:manager-handoff` § Taking over: its first form carries one Decided notice per worker (one revive, one
   new), the new worker's prompt names the tree, branch, plan folder and step to resume, and the old worker row is
   closed. When the real-Claude run cannot reach a profile or a domain, list this part under `Not checked:`.

Dropped (a task's test pins it): the takeover's refusals, order and failures (03 `takeOver_Refused`,
`takeOver_RunsInOrder`, `takeOver_CloseFails_NotesWorkersAndRejects`, `takeOver_TitleNotSet_NotesWorkersAndRejects`,
`takeOver_NothingToMove_StillClosesAndRetitles`), the prompt text (03 `takeoverPrompt_IsThePinnedText`), the
picker's choices (03 `handOffChoices_OwnProfileFirst`), the block's format and refresh outcomes (05
`standingBlock_HeadingThenOutput`, `refresh_Outcomes`, `ensure_RunsAfterRename`), and the closed row's retro: a
drive run has no retro strategy pick, so auto-retro queues nothing (its user-close rule is auto-retro's own).

Not checked (the user's): the real move of the `harness` domain from "Work Harness" on the work profile to a
manager on the personal profile, which is the user's first use.

Done when: the steps before the checks are done, checks 1–5 pass and 6 passes or names what it could not reach;
each capture is read.

## Proof

