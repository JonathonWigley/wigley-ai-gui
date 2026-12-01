# 02 — doc-trial: the labels JSON command

Status: done
Type: Task
Rung: hard · produces the three JSON shapes the app's doc-trial seam (05) parses
Wave: 2 · Depends on: 01
Plan: [plan.md](plan.md)

All paths are in the ai worktree `~/Documents/.worktrees/ai-grader-labels`, under
`wigley-agents/tools/doc-trial/`. Read the README there first: § Labels JSON already describes this
command (Docs written ahead).

Files (ai):
- create `wigley-agents/tools/doc-trial/doctrial/commands/labels.py`
- test `wigley-agents/tools/doc-trial/tests/test_labels_command.py` (create)

Registration needs no edit to `doctrial/commands/__init__.py`: `command_modules` finds every module
in the package that defines `NAME`, `HELP`, `register` and `run` ("Adding a command is adding a
file"). Do not edit `doctrial/claude.py` or `doctrial/config.py`: peer branches edit them.

Consumes:
- `NA`, `CLEAR`, `ROW_VALUES` ← 01 · `is_current(label, criterion, example)` ← 01
- `Example.dropped` ← 01 · `Suite.private_notes(criterion_id)` ← 01
- `CommandTestCase` in `tests/test_label.py` ← 01
- the tree: `examples(suite)`, `example_text(example, criterion)`, `DECISIVE_MIN_PER_CLASS`, `YES`,
  `NO`, `TEST`, `DEV` in `doctrial/calibrate.py` · `redact(text, values)` and `CUT_MARK` in
  `doctrial/judge.py` · `split_for` and `Suite` in `doctrial/suite.py` · `ExitCode` in
  `doctrial/codes.py`

Produces:
- `NAME = "labels"`, `HELP`, `register(parser)`, `run(args, ctx) -> int` in
  `doctrial/commands/labels.py`
- `doc-trial labels criteria --json` → `doc-trial.labels.criteria/1`
- `doc-trial labels examples <criterion> --json` → `doc-trial.labels.examples/1`
- `doc-trial labels show <criterion> <example> --json` → `doc-trial.labels.show/1`

Each object is exactly the shape in plan.md § JSON contract: the same keys, the same nesting and no
extra key. Print it as one line, `json.dumps(obj, ensure_ascii=False)`, to `ctx.out`. Exit
`ExitCode.MET`.

Decisions:
- Read-only (Decision 2). The command writes no file and starts no process. doc-trial is the one
  reader of the suite and the private home.
- Parser. `register` adds a required subparser group (`dest="labels_action"`) with three actions:
  - `criteria`
  - `examples <criterion>`
  - `show <criterion> <example>`

  Each action takes `--json` (`store_true`) and sets its own parser as a default, the way
  `label.py` sets `label_parser`.
- `--json` is required. When it is absent, `run` calls that action's `parser.error("labels prints JSON only: add --json")`.
  The `_Parser` class in `cli.py` turns that into a usage error with exit 4. The app always passes
  `--json`. A text form would be a second output to keep true.
- "Cut for it" means `not example.criteria or criterion.id in example.criteria`. This is the rule
  `next_unlabelled` uses. Only examples cut for the criterion, or for no criterion, appear or count.
- The last row of an example is its last row in `suite.labels(criterion.id)`, in file order. Read
  the labels once per criterion. Call `is_current` only for an example that has a last row, since it
  hashes `record.json`.
- Example states. Each example cut for the criterion is in exactly one state. Check the states in
  this order:

  | State | Test | `criteria` counts | `examples` row |
  |---|---|---|---|
  | dropped | `example.dropped is not None` | `dropped` += 1 only | `dropped`: the reason · `label` and `stale` as for the states below |
  | unlabelled | no last row, or the last row is `clear` | `pool[split]` += 1 | `label: null`, `stale: false` |
  | labelled | `is_current(last row, …)` | `pool[split]` += 1 · `labels[split][value]` += 1 | `label`: the value, `stale: false` |
  | stale | otherwise | `pool[split]` += 1 · `stale` += 1 | `label`: the old value, `stale: true` |

  `split` is `split_for(example.id)`. In the `examples` row of a dropped example, `label` and
  `stale` follow the unlabelled, labelled and stale rules, as if it were not dropped. The app shows
  them beside the drop reason.
- An example whose last row is `clear` is not stale, even when an earlier row is stale. This
  matches `current_labels` (01) and Decision 9: `clear` means "no current label".
- `labels criteria`:
  - `watch` holds exactly four absolute paths, as strings, in this order:
    1. `str(suite.root / "criteria")`
    2. `str(suite.root / "examples")`
    3. `str(suite.private_root / "examples")`
    4. `str(suite.private_root / "criteria")`

    List each path whether it exists or not. The app watches them (Decision 2), and the private
    `criteria/` folder exists only after the first private note.
  - `need` is `DECISIVE_MIN_PER_CLASS`.
  - `criteria`: one entry per folder under `suite.root / "criteria"` that holds `criterion.md`, in
    id order. Load each entry with `suite.criterion(id)`. A criterion that fails to load raises
    `SuiteError`, so the command exits 4 and the app shows the problem (Decision 16). An absent
    `criteria/` folder gives `[]`. The app orders the criteria (Decision 8), not this command.
  - `calibration`: from `suite.calibration(id)`, take the entry with the largest `at` string. The
    strings are UTC `%Y-%m-%dT%H:%M:%SZ`, so string order is time order. Emit
    `{"decisive": entry.get("decisive") is True, "judge_model": entry["judge_model"], "at": entry["at"]}`.
    Emit `null` when there is no file or no entry.
  - Load the examples once with `examples(suite)`. Do not load them once per criterion.
- `labels examples <criterion>`: one row per example cut for the criterion, dropped ones included,
  in id order. `private` is `example.private`. `task` is the task line below.
- Task line (120 chars):
  1. Take the first line of `example.task` that holds a non-space character, with trailing
     whitespace stripped. A task with no such line gives `""`.
  2. Apply `redact(line, [example.project])`.
  3. When the result is longer than 120 characters, cut it to its first 119 characters plus
     `CUT_MARK` (`…`). The result is then exactly 120 characters.

  Redact before cutting, so a project path cut in half is never left unredacted.
- `labels show <criterion> <example>`:
  - `criterion`: `{"id": criterion.id, "body": criterion.body}`.
  - `example`: `id`, `private`, `split`, `dropped`, and `task` =
    `redact(example.task, [example.project]).rstrip("\n")`. This is what `label --next` prints under
    `## Task`.
  - `text`: `example_text(example, criterion)`.
  - `label`: `null` when the example has no last row, or its last row is `clear`. Otherwise
    `{"value": row.label, "note": …, "at": row.at, "stale": not is_current(row, criterion, example)}`.
  - The private-note join runs here (Decision 10). For a private example, `note` is
    `suite.private_notes(criterion.id).get((example.id, row.at), row.note)`. For a public example,
    `note` is `row.note`.
  - `show` serves any example id, whether or not it is cut for the criterion. The app only asks for
    rows that `examples` listed.
- An unknown criterion or example raises `SuiteError` from `suite.criterion` or `suite.example`, so
  the command exits 4 with the message on stderr (Decision 16).

GIVEN a criterion with one example in each state WHEN `labels criteria --json` runs THEN each example
counts once, as the state table says
GIVEN a private example labelled `no --note "asked late"` WHEN `labels show` runs THEN
`label.note` is `asked late`
GIVEN any action without `--json` WHEN it runs THEN it exits 4 with a usage error and prints nothing
to stdout

Tests: `tests/test_labels_command.py`, `class LabelsCommandTests(CommandTestCase)`. Build every
example, row and note in the test, through `make_example`, the `label` command and
`suite.set_dropped`. Use `ids_in(split, n, prefix)` from `test_calibrate` to put examples in a known
split. Parse stdout with `json.loads`.
- `test_criteria_counts_each_example_state_once`. Build these examples for `CRITERION`:
  - test-split: one unlabelled, one current `yes`, one current `na`
  - dev-split: one current `no`, one stale `yes` (rewrite its row with
    `dataclasses.replace(row, criterion_sha="an-older-sha")`), one labelled `yes` then undone to
    `clear`
  - one dropped example with a current `yes`
  - one example cut for `other-criterion` only, with a current `yes`

  Assert the whole entry: `pool` `{"test": 3, "dev": 3}` · `labels` test
  `{"yes": 1, "no": 0, "na": 1}`, dev `{"yes": 0, "no": 1, "na": 0}` · `stale` 1 · `dropped` 1. Each
  break below changes one number: a dropped example in the pool, `clear` read as stale, `na` read as
  unlabelled, the other criterion's example counted.
- `test_criteria_lists_watch_need_and_newest_calibration`. Assert:
  - `watch` equals the four paths, in order
  - `need` is 30
  - `calibration` is `None` with no file
  - with two entries written to `calibration.json` (`at` `2026-11-01T00:00:00Z` with
    `decisive: true`, and `2026-11-20T00:00:00Z` with `decisive: false`, in that file order), the
    output is the second entry's fields
  - with the two entries in the opposite file order, the output is the same. This catches a
    "last entry" reading.
- `test_examples_lists_every_example_cut_for_the_criterion_by_id`. Assert the whole `examples` list
  for a set that holds a private example, a stale example (its old `label` and `stale: true`), a
  dropped example with its reason, and an example cut for another criterion, which is absent. Also
  assert the `criterion` and `schema` fields.
- `test_task_line_is_the_first_text_line_redacted_and_cut`. A table over `task.txt` → `task`:
  - `"\n   \nFix it in <project>.\nThen test.\n"` → `"Fix it in <run>."`
  - 200 × `a` → 119 × `a` + `…`
  - exactly 120 × `a` → unchanged
  - `""` → `""`
  - 100 × `a`, then the project path of `make_example` (`/Users/someone/work/<id>`, 24 chars for
    `ex-a`), then 100 × `a` → 100 × `a` + `<run>` + 14 × `a` + `…`. The redacted line is 205 chars;
    the cut keeps 119 (100 + 5 + 14) plus `CUT_MARK`, 120 in all. Redact comes before the cut, so
    the path is never cut in half. The row rewrites `task.txt`.
- `test_show_prints_the_example_as_the_judge_reads_it`. For a labelled public example, assert:
  - `text == example_text(...)`
  - `example.task` is redacted, with its trailing newline stripped
  - `criterion.body` is the criterion body
  - `label` is `value`, `note`, `at` and `stale: false`
- `test_show_label_and_note_by_example_state`. A table (state → `label`):
  - private, `no --note "asked late"` → note `asked late`
  - public, `yes --note "kept"` → note `kept`
  - labelled then undone to `clear` → `None`
  - private example: `yes --note A`, then `no --note B`, then `--undo` → label `yes`, note `A`. This
    catches an undo whose copied `at` loses the private-note join on `(example, at)`.
  - stale → `stale: true`
- `test_without_json_is_a_usage_error`. Rows: `["labels", "criteria"]`,
  `["labels", "examples", CRITERION]`, `["labels", "show", CRITERION, "ex-a"]`. Each raises
  `SystemExit` with code 4, and stdout stays empty.
- `test_unknown_criterion_or_example_exits_refused`. Rows: `examples no-such`, `show no-such ex-a`,
  `show CRITERION no-such`. Each exits 4 and stderr names the id.

Done when: from `wigley-agents/tools/doc-trial/tests`, `python3 -m unittest test_labels_command`
passes. The test gate runs it.

Commit: one commit for the group, in the ai worktree on `grader-labels`.

## Proof

Commit 2cf3903e1 · proof: diff read: labels criteria/examples/show with the three schemas and the plan's keys, found by command_modules; import and compileall clean · concerns: the cut-for-criterion rule is written twice (calibrate.next_unlabelled inline, labels._cut_for); a calibration entry missing at or judge_model exits 4 with a traceback rather than a SuiteError
