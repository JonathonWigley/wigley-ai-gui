# 06 — Final verification

Status: done
Type: Task
Wave: 3 · Depends on: 05 (runs after every code task and the doc re-read)
Plan: [plan.md](plan.md)

`wigley:make` walks this once, in its live session, after its test gate. Risk tier: the change alters what every
app session's side pane and turn end show, so the live checks below run; each is tagged with why it is on the list.

Setup: the app worktree, `npm run selftest` and `npm run drive` per the worktree's `AGENTS.md` § Running and
testing and `.agents/skills/drive/SKILL.md`. The drive leaves `HOME` as the CLI's, and `intake` writes to its
default state folder unless `INTAKE_SESSIONS_ROOT` is set, so start the drive run with
`INTAKE_SESSIONS_ROOT=<run folder>/ledgers` in its environment (every `start` and `restart` alike) and run each
`intake task show` of the checks with the same value; before the first check, confirm a ledger file appears under
that folder. The `intake` the self-test and the drive run resolve must be the ai worktree's copy
(`/Users/jonathonwigley/Documents/.worktrees/ai-task-list-truth/wigley-agents/tools/intake`), put first on PATH for
both: `~/.local/bin/intake` links to the main ai clone, which has no `task run`, and against it every run write
fails and is only logged. Check which one runs before the first check.

Checks:

1. **Self-test, filtered** — `npm run selftest -- --plugin workflow` passes (expected: the sample Small, Medium,
   Spike and Large scripts fold claims and clears through the new run rules; low-confidence: the scripts built
   flows with `settledTaskIds` before 04).
2. **Run switch in the pane** (low-confidence: the fold, the intake write and the ledger re-read meet only here) —
   in a drive run, a session on a sample workflow writes two tasks, ticks one, then a different sample workflow
   claims it. Capture the side pane before and after: after the claim it shows only the new run's tasks (none, or
   the new skill's list), with no earlier task. The ledger file (`intake task show --all --session <row>`) shows the
   earlier open task `dropped` with note `closed: <label> run started` and the new run's `R<n>`.
3. **Same-turn carry** (low-confidence: depends on the turn start time reaching the fold) — on the Checklist flow,
   tasks written in the same turn as the first claim stay in the pane after the claim; a task written in an earlier
   turn is gone. Then a `/clear`, a task written, and a workflow's claim in that turn: the task stays.
4. **`/clear`** (expected path) — after `/clear` the pane shows no earlier task, and the edit gate asks for a new list.
5. **Reminder** (expected path) — a turn of only `Read` calls ends with no reminder; a turn with a Bash call and no
   list change ends with one that names both in-progress tasks when two are in progress; a turn that leaves a form
   open ends with none.

Captures go under the drive run's folder; name each still in the wrap-up.

Dropped (covered by tests in 01–04): the run event's shape and drops (01's tests), the switch rules table
(04's `flow.test.ts` rows), `readsOnly` classification (02's tests), the hook's text (03's `test_hook.py`).

Not checked by the agent: none expected.

## Proof

Commit none · proof: live: selftest --plugin workflow passed; drive runs tlt06b/tlt06c: run switch, same-turn carry, /clear, reminder all PASS (report 06-1.md) · concerns: drive runs have no sample auri.json; fake harness cannot write the ledger, so checks 2-5 ran on real Claude
