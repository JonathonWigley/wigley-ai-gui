# 01 — Ledger runs in `intake task`

Status: done
Type: Task
Rung: deep · changes the ledger's event format and writes several events under the lock; the app reads the ledger concurrently
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files (ai):
- modify `wigley-agents/tools/intake/intake`
- test `wigley-agents/tools/intake/tests/test_intake.py`

Every path is in the ai worktree `/Users/jonathonwigley/Documents/.worktrees/ai-task-list-truth`.

Consumes:  nothing

Produces:
- CLI `intake task run [--session <row>] --label <text> [--carry-since <iso8601>]`, a new parser in
  `add_task_parser` in `wigley-agents/tools/intake/intake`, beside `batch` and `show`. It is not an op of
  `TASK_OP_FIELDS`: `batch` takes no `run` op.
  - stdout: one line, `R<n> run` (for example `R1 run`), exit 0.
  - exit 2, nothing written: an empty or blank `--label`; a `--carry-since` that is not an ISO 8601 time; no
    session or a bad row (the existing `prepare_session_ledger` rule); a malformed ledger line.
  - exit 1, nothing written: the lock not taken in time, stderr `intake: not recorded: ledger is locked`
    (the existing `locked_write` rule).
- Ledger events, appended in one `store_git.append_events` call under the existing `<row>.lock`:
  - first `{"event": "run", "run": "R<n>", "label": <label>, "carried": [<ids>], "at": <now>}`
  - then, for each closed task in id order, `{"event": "state", "id": <id>, "state": "dropped", "note": "closed: <label> run started", "at": <now>}`
- `TASK_EVENTS = ("add", "state", "note", "reword", "run")` and
  `TASK_FIELDS = ("id", "text", "state", "note", "updated", "run")` in `wigley-agents/tools/intake/intake`.
  Every task record in `intake task show --json` `items` holds `run`: `"R<n>"`, or `null`.
- `intake task show [--session <row>] [--all] [--json]` in `add_task_parser`: the current run's tasks, or every
  task with `--all`.

Decisions:
- Match the docs written ahead: the intake `README.md` § Session ledgers (the command table, Tasks, Transitions,
  Runs, JSON and Ledger file paragraphs) and § Exit codes. The README is in the ai worktree already. Do not edit
  it. Report each place where the README and this task disagree as a concern; task 05 fixes the doc.
- The run switch rules and the ledger shape are settled in plan.md § Run switch rules and § Ledger shape (Q3).
  The app writes the close, never the agent (plan.md § Run switch rules, Decided).
- `R<n>` is the highest `R` number in the ledger plus 1, from `R1`. It is never reused.
- The fold gives each task its `run`:
  - An `add` takes the latest `run` event before it, or `null` when no `run` event came before it.
  - A carried id takes the run that carried it.
  - A `state` event that moves a task from `done` or `dropped` to `pending` (a reopen) sets the task's `run` to the
    latest `run` event before it, or `null` when there is none. This is how a reopened task of an earlier run joins
    the current run.
  - A task closed by a run keeps its own `run`.
- A `run` event names no task `id`. The session fold must keep the latest run id beside the items, because
  `run_task_show` and the run write both need it. How the fold returns it is the implementer's choice; the domain
  fold (`apply_event` for `LEDGER_KIND`) does not change.
- A `run` event is malformed, and the read exits 2 like any other bad line, when its `run` does not match
  `^R([0-9]+)$`, when it repeats a run id, when `carried` is not a list, or when `carried` names an id the ledger
  does not hold.
- `--carry-since` carries every task, in any state and of any run, whose `add` event `at` is at or after the given
  time. After a `/clear` the turn's tasks already belong to the `clear` run, and they must still carry into the
  first workflow's run (plan.md § Run switch rules). Compare times with `parse_time`. Without `--carry-since`, `carried` is `[]`.
- The run closes every open task (`pending` or `in progress`) that it does not carry, whatever its `run`. A `done` or
  `dropped` task does not change.
- Parse `--carry-since` with an argparse `type=` function that returns `format_time(parse_time(value))` and raises
  `argparse.ArgumentTypeError` on a `ValueError`, as `received_argument` does. argparse then exits 2. A date alone
  is not accepted: the app always sends a full time.
- Store `--label` as given. Refuse a blank label with the task commands' rule: `empty_text_refusals` raised as
  `InputError` (exit 2).
- `show` prints the current run's tasks: the tasks whose `run` is the latest run id. When the ledger has no `run`
  event, it prints every task. `--all` prints every task.
- `show --json` keeps its version 1 object `{"version", "ledger", "kind", "items"}` with no new top-level key.
  `items` holds the printed tasks in id order, each with `run`.
- The text table without `--all` keeps `| # | Task | State | Note |`. With `--all` it is
  `| # | Run | Task | State | Note |`, the Run cell blank for `null`. The count line
  `<n> open, <n> done, <n> dropped` counts the printed tasks only.
- `run` reads and writes through `run_task_write`'s pattern: `cut_unterminated_line`, read, build the events, append
  once, all inside `locked_write`. It does not go through `task_events`, since it is no op.
- Help text: `run` — "start a new run: close the earlier runs' open tasks (the app runs it at a run switch)";
  `show` — "the table of the current run's tasks"; `show --all` — "every task, with its run"; `show --json` —
  "version 1 JSON holding the printed tasks".
- The subagent refusal of `intake task run` (`TASK_WRITE` in `agent-plugin/scripts/checklist/hook.py`) is task 03's,
  in the app repo. This task does not edit it.

GIVEN a ledger with T1 `pending` and T2 `in progress` and no run WHEN `intake task run --label large` runs THEN it
prints `R1 run`, and T1 and T2 are `dropped` with note `closed: large run started` and `run` `null`
GIVEN a ledger with T1 `done` WHEN a run starts THEN T1 stays `done` with its note
GIVEN run R1 holds T1 `pending` WHEN `intake task run --label b` runs THEN it prints `R2 run`, and T1 is `dropped`
with `run` `R1`
GIVEN T1 added at 10:00 and T2 added at 11:00, no run WHEN `intake task run --label x --carry-since 2026-12-01T11:00:00Z`
runs THEN T2 stays open with `run` `R1`, T1 is `dropped`, and the run event's `carried` is `["T2"]`
GIVEN run R1 (label `clear`) at 09:00, T1 added after it at 09:30 and T2 at 11:00 WHEN a run starts with
`--carry-since` 10:00 THEN T2 is carried into R2 and T1 is `dropped`
GIVEN T1 dropped by run R1 WHEN `intake task reopen T1` runs THEN T1 is `pending` with `run` `R1`, and its note
stays `closed: <label> run started` (a reopen keeps the note, as it does for every intake item)
GIVEN T2 added after `--carry-since` and then dropped by the agent WHEN the run starts THEN T2 is in `carried`, stays
`dropped`, and has the new run
GIVEN run R1 holds T2 and T1 has `run` `null` WHEN `intake task show --json` runs THEN `items` holds T2 alone; with
`--all` it holds T1 and T2
GIVEN a ledger with no `run` event WHEN `intake task show` runs THEN it prints every task, and the table has no Run
column
GIVEN a blank `--label`, or `--carry-since yesterday` WHEN `intake task run` runs THEN it exits 2, prints nothing on
stdout, and the ledger bytes do not change
GIVEN the lock is held WHEN `intake task run --label x` runs THEN it exits 1 with
`intake: not recorded: ledger is locked` and writes nothing

Tests: in `wigley-agents/tools/intake/tests/test_intake.py`. Follow the file's pattern: a `SessionCase` subclass,
one test per behaviour, cases as rows with `subTest` and `fresh_root`, `INTAKE_NOW` through `now=at(day)`.
- New class `SessionRuns(SessionCase)`:
  - `test_run_closes_the_earlier_open_tasks` — rows (name, setup calls, run args, stdout, each task's
    `(state, note, run)`, the run event's `carried`): a first run on a ledger with no file prints `R1 run` with
    `carried` `[]`; `pending` and `in progress` tasks close with `closed: <label> run started` and a `done` task
    stays `done`; a second run prints `R2 run` and closes R1's open task, which keeps `run` `R1`; `--carry-since`
    carries the tasks added at or after it, a `done` one included, and closes the older ones; a task of the
    latest run (a `clear` run) added after `--carry-since` is carried too.
  - `test_run_event_fields` — the bytes before the run are unchanged, and the appended events are exactly the run
    event, then one `state` event per closed task in id order, every field and `at` checked.
  - `test_task_run_field` — rows: a task added before any run has `run` `null`; a task added after R1 has `R1`; a
    task dropped by R1 and then reopened has `R1` and keeps the `closed: … run started` note; a carried task has
    the carrying run; a `dropped` task added after `--carry-since` is carried, stays `dropped`, and has the new run.
  - `test_run_event_validation` — rows (name, hand-written `run` line appended to a valid ledger): run id `"x1"`;
    a repeated `R1`; `carried` a string; `carried` `["T9"]` (no such task); plus a row with a malformed ledger line.
    Each row: `task show --json` and `task run --label x` both exit 2, and the ledger bytes do not change.
  - `test_run_refusals` — rows (name, call, options, exit code): blank label (2); `--carry-since` not a time (2); a
    date alone in `--carry-since` (2); no session (2); lock held (1). Each row: stdout empty, stderr not empty,
    ledger bytes and the root listing unchanged, as `SessionWriting.test_refusals` checks.
- `SessionBatch.test_batch_refusals` — add the row `("run is no batch op", json.dumps([{"op": "run", "label": "x"}]))`.
- `SessionReading.test_json_contract` — each expected item gains `"run": None`.
- `SessionReading.test_show_prints_the_current_run` — rows (name, show args, the printed ids): `show --json`
  prints the latest run's tasks; `show --json --all` prints every task; on a ledger with no `run` event,
  `show --json` prints every task.
- `SessionReading.test_show_all_table` — the exact `show --all` text: the Run column, a blank Run cell for a `null`
  run, and the count line over every task.
- `SessionReading.test_show_table` stays as it is: it pins the table of a ledger with no run.

Done when: `python3 -m unittest discover -s /Users/jonathonwigley/Documents/.worktrees/ai-task-list-truth/wigley-agents/tools/intake/tests`
passes. The run, the `--all` table and the reopen run match the README § Session ledgers. Live checks of the app
writing a run are task 06's (Final verification).

Commit: one commit in the ai worktree, branch `task-list-truth`, `wigley-agents/tools/intake/intake` and its test by
pathspec.

## Proof

Commit ai 1fe32b725 · proof: diff read; Produces present (task run, show --all, run field, TASK_FIELDS); parse check · concerns: README omits date-alone refusal, run-event validation rules, carried task updated unchanged (for 05); a carried task may be one already closed when added after carry-since
