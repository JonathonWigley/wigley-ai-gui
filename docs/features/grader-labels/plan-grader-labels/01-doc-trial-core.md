# 01 — doc-trial: label values, undo, private notes, drop

Status: done
Type: Batch
Rung: hard · adds the `ROW_VALUES`, `is_current`, `Example.dropped` and private-notes contract that 02 consumes
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

All paths are in the ai worktree `~/Documents/.worktrees/ai-grader-labels`, under
`wigley-agents/tools/doc-trial/`. Read the README there first: § Example, § Label and
§ Calibration already describe the behaviour this task builds (Docs written ahead).

Files (ai):
- modify `wigley-agents/tools/doc-trial/doctrial/calibrate.py`
- modify `wigley-agents/tools/doc-trial/doctrial/suite.py`
- modify `wigley-agents/tools/doc-trial/doctrial/commands/label.py`
- modify `wigley-agents/tools/doc-trial/doctrial/commands/example.py`
- test `wigley-agents/tools/doc-trial/tests/test_calibrate.py`
- test `wigley-agents/tools/doc-trial/tests/test_suite.py`
- test `wigley-agents/tools/doc-trial/tests/test_label.py`

Do not edit `doctrial/claude.py` or `doctrial/config.py`: peer branches edit them.

Consumes: `Suite`, `Label`, `Example`, `SuiteError`, `split_for` in `doctrial/suite.py` (the tree) ·
`write_frontmatter(header, body)` in `doctrial/frontmatter.py` (the tree) · `ExitCode` in
`doctrial/codes.py` (the tree)

Produces:
- in `doctrial/calibrate.py`:
  - `NA = "na"`, `CLEAR = "clear"`
  - `LABEL_VALUES = (YES, NO, NA)`, `ROW_VALUES = (YES, NO, NA, CLEAR)`
  - `def is_current(label: Label, criterion: Criterion, example: Example) -> bool`
  - `def make_label(suite: Suite, criterion: Criterion, example: Example, value: str, note: str, now: datetime) -> Label` (signature unchanged; accepts `ROW_VALUES`)
  - `def undo_label(suite: Suite, criterion: Criterion, example: Example, now: datetime) -> Label`
  - the calibration entry key `"dropped_examples": int`
- in `doctrial/suite.py`:
  - `Example.dropped: str | None` (last field of the dataclass)
  - `def set_dropped(self, example_id: str, reason: str | None) -> None` on `Suite`
  - `def append_private_note(self, criterion_id: str, example_id: str, at: str, note: str) -> None` on `Suite`
  - `def private_notes(self, criterion_id: str) -> dict[tuple[str, str], str]` on `Suite`, keyed `(example, at)`
- CLI: `doc-trial label <criterion> <example> yes|no|na [--note <text>] [--json]`,
  `doc-trial label <criterion> <example> --undo [--json]`, `doc-trial example drop <example> --reason <text>`,
  `doc-trial example undrop <example>`
- the stdout object `{"schema": "doc-trial.labels.written/1", "example": "<id>", "label": "yes" | "no" | "na" | null, "split": "dev" | "test"}`
- in `tests/test_label.py`: `class CommandTestCase(CalibrateTestCase)` with `self.context`, `self.out`,
  `self.err` and the examples `ex-a`, `ex-b`, `ex-c`

Decisions:
- Label values (Decision 3). `na` is a label: it is current like `yes` and `no`, so `next_unlabelled`
  passes it. `clear` means "no current label" (Decision 9). Only `undo_label` writes `clear`: the
  `label` command's value argument accepts `LABEL_VALUES` only.
- `_read_control` keeps `expect` to `yes` or `no`. It checks `(YES, NO)`, not `LABEL_VALUES`, since
  `LABEL_VALUES` now holds `na`.
- `make_label` raises `ValueError` for a value outside `ROW_VALUES`. Its message names the value.
- `is_current` is the one staleness rule: `label.criterion_sha == criterion.sha` and
  `label.record_sha` equals the SHA-256 of `example.record_path`'s bytes. `current_labels` calls it.
  02 calls it too.
- `current_labels`: the last row per example still wins. When that last row is `clear`, the example
  is in neither `current` nor the stale count. A missing example still counts in `missing`, whatever
  its last row.
- `next_unlabelled` also passes every example whose `dropped` is not `None`.
- Calibration (Decision 4). `calibrate` builds no job for a current label whose value is `na`, and no
  job for a current label whose example is dropped. The entry gains `"dropped_examples"`: the number
  of current labels, of any value, skipped because their example is dropped. Place it after
  `"stale_labels"`. `missing_examples` and `stale_labels` keep their meaning.
- Undo (Decision 9, with the coordinator's ruling: a real step back, not a toggle). Answer rows
  keep `by: "user"`, and `make_label` still sets it. An undo row carries `by: "undo"`.
  `undo_label` reads `suite.labels(criterion.id)`, takes the rows whose `example` is `example.id` in
  file order, and replays them as a stack:
  - a row with `by == "user"` (any value: `yes`, `no`, `na` or `clear`) pushes itself
  - a row with `by == "undo"` pops one row

  Then this undo pops one more row:
  - When the stack is empty before that pop, there is nothing to pop. Raise
    `SuiteError("example <id> has no answer to undo for <criterion id>")`, so the command exits 4.
    This covers an example with no rows, and one whose answers are all undone.
  - When the stack still holds a row after the pop, return `dataclasses.replace(top, by="undo")`,
    where `top` is the new top of the stack. Every other field stays as it was, `at` and the
    hashes included. The copied hashes keep a stale row stale. The copied `at` keeps the
    private-note join on `(example, at)`.
  - When the stack is empty after the pop, return
    `dataclasses.replace(make_label(suite, criterion, example, CLEAR, "", now), by="undo")`.
  - The command appends the returned row with `suite.append_label`.
  - Undo of a dropped example is allowed: undo repairs history.
- The `label` command refuses a write of `yes`, `no` or `na` to a dropped example. It raises
  `SuiteError("example <id> is dropped (<reason>); undrop it first")`, so the command exits 4.
- Usage errors exit 4 through the parser, as they do now:
  - `--undo` with a value
  - `--undo` with no example
  - `--undo` with `--note`
  - `--undo` with `--next`
  - `--json` with `--next`
- `--json` (plan.md JSON contract). A write prints the `doc-trial.labels.written/1` object as one
  line of `json.dumps(..., ensure_ascii=False)` in place of the split line. `label` is the value of
  the row appended, or `null` when that row is `clear`. `split` is the row's `split`. Without
  `--json`:
  - a write prints the split, as now
  - an undo prints the appended row's value: `yes`, `no`, `na` or `clear`
- Private notes (Decision 10). When the example is private and `--note` holds text, the command
  does these steps in this order:
  1. It calls `suite.append_private_note(criterion.id, example.id, row.at, note)`. The note goes
     first: a note without a row joins nothing, but a row without its note loses the note.
  2. It appends the row with `note` set to `""`.

  A public example keeps its note on the row, as now.
- `append_private_note` appends one line to `<private_root>/criteria/<criterion_id>/notes.jsonl`. It
  creates the folders when needed. The line is `json.dumps({"example": example_id, "at": at, "note": note}, ensure_ascii=False)`.
  `private_notes` returns `{}` when the file is absent. It reads every non-blank line, and a later
  line wins for the same `(example, at)` key. A line that is not JSON, or lacks a key, raises
  `SuiteError("<path>:<line number>: not a note row: …")`, the shape `Suite.labels` uses.
- `Example.dropped` (Decision 4). Add `"dropped"` to the example's `allow_only` set. Read it with
  `reader.optional("dropped", str, None)`. A `dropped` key that is empty or holds only whitespace
  raises `SuiteError("<path>: dropped must hold a reason")`.
- `set_dropped(example_id, reason)` (Decision 4). It edits the `example.toml` that
  `self.example(example_id)` loads, with the standard library only:
  - It refuses a file that holds a table header: any line whose first non-space character is `[`.
    It raises `SuiteError("<path>: holds a [table] header; set dropped by hand")`. Reason: a key
    appended after a table header becomes a key of that table.
  - `reason` not `None`: `reason.strip()` must not be empty, else raise
    `SuiteError("a drop needs a reason")`. The new line is the one header line that
    `write_frontmatter({"dropped": reason.strip()}, "")` writes between its two fence lines. This is
    the same TOML escaping `cutting._write_example` uses. When a line whose text matches
    `^dropped\s*=` exists, replace that line. Otherwise append the new line, after a newline when
    the file does not end in one.
  - `reason` is `None`: when the example's `dropped` is `None`, raise
    `SuiteError("example <id> is not dropped")`, so `undrop` exits 4. Otherwise remove the
    `^dropped\s*=` line.
  - Keep every other line byte for byte.
  - A refusal leaves the file unchanged.
- `example drop <example> --reason <text>` calls `ctx.suite.set_dropped(example, text)` and prints
  `example <id> dropped`. `example undrop <example>` calls `ctx.suite.set_dropped(example, None)` and
  prints `example <id> undropped`. `--reason` is a required option. Neither prints JSON (plan.md
  JSON contract). Update `example.py`'s module docstring and `HELP` to name the two actions.
- Update the module docstring and `HELP` of `label.py` to name `na`, `--undo` and `--json`.

GIVEN an example with rows `yes` then `no` WHEN `label <c> <e> --undo` runs THEN the last row of
`labels.jsonl` equals the `yes` row in every field but `by`, which is `undo`, and `current_labels`
gives `yes`
GIVEN rows `yes`, `no` WHEN `--undo` runs twice THEN the last row is a `clear` row with `by: "undo"`,
and the example has no current label and is not stale
GIVEN an example with no rows, or with `yes` and one undo WHEN `--undo` runs THEN the exit code is 4
and nothing is written
GIVEN a private example WHEN `label <c> <e> no --note "late"` runs THEN `labels.jsonl` does not hold
`late`, and `private_notes(c)[(e, at)]` is `late`
GIVEN a dropped example with a current `yes` label WHEN calibrate runs THEN no prompt names it and
`dropped_examples` is 1
GIVEN an `example.toml` with no `dropped` key WHEN `drop` then `undrop` run THEN the file's bytes
equal the original bytes

Tests:
- `test_calibrate.py`:
  - `CurrentLabelsTests.test_last_row_wins` becomes a table. Rows (history → current value or none,
    stale count): `yes, no` → `no`, 0 · `yes, clear` → none, 0 · `clear, na` → `na`, 0. The second row
    catches a `current_labels` that counts `clear` as a label or as stale.
  - `MakeLabelTests.test_value_other_than_yes_or_no_raises` gains a row: `""` raises. Rename it to
    `test_value_outside_the_row_values_raises`.
  - `ControlsTests.test_control_expect_other_than_yes_or_no_raises` becomes a table with rows `maybe`
    and `na`. Each raises `SuiteError` naming the value. The `na` row catches `_read_control`
    checking against the widened `LABEL_VALUES`.
  - new `SkippedLabelsTests.test_na_labels_and_dropped_examples_are_not_judged`. Build two dev
    examples labelled `yes`, one example labelled `na`, one example labelled `yes` and then
    dropped, and one example labelled `na` and then dropped (write each `dropped` line into its
    `example.toml`). Assert:
    - the `FakeAsk` prompts name only the two `yes` examples
    - `entry["dev"]["n_yes"] + entry["test"]["n_yes"]` is 2
    - `entry["dropped_examples"]` is 2: a dropped label counts whatever its value
  - new `UndoLabelTests.test_undo_steps_back_one_answer`. A table. Each row builds its history, and
    appends each `undo` in it as the `undo_label` result. Then the row runs one more `undo_label`
    and checks the row it returns. Rows (history → the returned row):
    - `[yes]` → a `clear` row with the current hashes and `by: "undo"`
    - `[yes, no]` → the `yes` row with `by: "undo"`, every other field equal, `at` included
    - `[yes, no, undo]` → a `clear` row with `by: "undo"`. This is "yes, no, undo, undo → clear",
      and it catches a toggle that restores `no`.
    - `[yes, undo, no]` → a `clear` row with `by: "undo"`. The stack replays as: `yes` pushes, the
      undo row pops it, `no` pushes, and this undo pops `no` and leaves the stack empty. It catches an
      undo that restores `yes` by skipping the pop of an undo row.
    - `[no(stale), yes]` → the stale `no` row with `by: "undo"`, so `current_labels` counts it
      stale. Build the stale row with `dataclasses.replace(row, criterion_sha="an-older-sha")`, the
      way `test_stale_last_row_hides_a_valid_earlier_row` does.
  - new `UndoLabelTests.test_undo_keeps_the_copied_at_for_the_private_note_join`. A private example
    answers `yes --note A`, then `no --note B`, then `--undo` runs through the command. The appended
    row's `at` equals the `yes` row's `at`, and `private_notes(c)[(e, at)]` is `A`.
  - new `UndoLabelTests.test_undo_with_nothing_to_pop_raises`. Rows: no rows · `[yes, undo]`. Each
    raises `SuiteError` naming the example id.
- `test_suite.py`:
  - `ExampleTests.test_invalid_example_toml_raises_naming_file_and_field` gains rows:
    `dropped = 7` → `["dropped", "str"]` · `dropped = "  "` → `["dropped"]`.
  - new `ExampleTests.test_example_dropped_parses_and_defaults_to_none`. Rows: absent → `None` ·
    `dropped = "ends early"` → `"ends early"`.
  - new `SetDroppedTests.test_set_dropped_writes_replaces_and_removes_the_key`. A table, each row
    checked through `suite.example(id).dropped` and the file text. Rows:
    - no key + `"ends early"` → `"ends early"`, and every earlier line is kept
    - `dropped = "a"` + `"b"` → `"b"`, and the file holds one `dropped` line
    - `dropped = "a"` + `None` → `None`
    - a file with no final newline + `"x"` → `"x"`
    - a reason holding `"`, `\` and a newline → that exact reason, read back
  - new `SetDroppedTests.test_drop_then_undrop_leaves_the_file_as_it_was`: the bytes before equal
    the bytes after.
  - new `SetDroppedTests.test_set_dropped_refusals_leave_the_file_unchanged`. Rows (file, reason →
    words in the message): no key, `""` → `reason` · no key, `"  "` → `reason` · no key, `None` →
    `not dropped` · a file holding `[extra]` and `"x"` → `[table]`, the path. Each row asserts that
    `SuiteError` is raised and that the file bytes are unchanged.
  - new `PrivateNotesTests.test_append_then_read_keys_notes_by_example_and_time`. Assert:
    - an absent file gives `{}`
    - the file is written under `self.private / "criteria"`, and nothing is written under
      `self.root`
    - two notes on one example at two times, and a later note on the same `(example, at)`, read
      back with the later note winning
  - new `PrivateNotesTests.test_bad_note_line_raises_naming_file_and_line`: the message holds the
    path and `:2`.
- `test_label.py`:
  - `test_append_writes_one_row_with_its_note_and_prints_its_split` becomes a table with rows `yes`
    with note `asked late` · `na` with note `""`.
  - new `test_note_on_a_private_example_stays_in_the_private_home`. A private example gets
    `no --note "asked late"`. Assert:
    - `labels.jsonl`'s text does not hold `asked late`
    - the row's `note` is `""`
    - `suite.private_notes(CRITERION)` maps `(example id, row.at)` to `asked late`
  - `test_unknown_criterion_or_example_exits_refused` gains rows, each exiting 4 and naming the id:
    - `--undo` on an example with no rows
    - `--undo` on an example whose one answer is already undone (`yes`, then `--undo`)
    - `yes` on a dropped example
  - Rename it to `test_refused_writes_exit_refused_naming_the_id`.
  - `test_usage_errors_exit_refused` gains rows:
    - `[CRITERION, "ex-a", "clear"]`
    - `--undo` with a value
    - `--undo` with no example
    - `--undo` with `--note x`
    - `--json` with `--next`
  - new `test_json_prints_the_written_object`. Rows (argv after an earlier `yes` on `ex-a` → parsed
    stdout): `ex-b yes --json` → `{"schema": "doc-trial.labels.written/1", "example": "ex-b", "label": "yes", "split": split_for("ex-b")}`
    · `ex-a --undo --json` → the same shape with `"label": None`.
  - new `test_undo_of_a_dropped_example_is_allowed`: `yes` on `ex-a`, `drop`, then `--undo` → exit 0, and
    the last row is a `clear` row with `by: "undo"`.
  - new `test_a_glued_value_starting_with_a_dash_is_stored_verbatim`. Rows: `ex-a yes --note=-x` → the
    row's `note` is `-x` · `example drop ex-a --reason=- dup` → `dropped` is `- dup`. Both exit 0. The app
    (05) passes `--note=<text>` and `--reason=<text>` in this glued form, because argparse reads a
    spaced value that starts with `-` as an option and exits 4.
  - new `test_next_skips_na_and_dropped_examples_and_shows_a_cleared_one`. Rows (state of `ex-a` →
    first line of `--next`): labelled `na` → `example ex-b` · dropped → `example ex-b` · labelled
    `yes`, then undone to `clear` → `example ex-a`.
  - Move `LabelCommandTests.setUp` (the `Context`, `out`, `err` and the examples `ex-a`, `ex-b`,
    `ex-c`) into a new base class `CommandTestCase(CalibrateTestCase)` in `test_label.py`.
    `LabelCommandTests` and the class below subclass it, and 02's tests import it.
  - new `ExampleDropCommandTests(CommandTestCase).test_drop_and_undrop_write_through_the_suite`. It
    runs `main(["example", …], self.context)`. Rows:
    - `drop ex-a --reason "ends early"` → exit 0, `dropped` is `"ends early"`
    - `undrop ex-a` → exit 0, `dropped` is `None`
    - `undrop ex-a` again → exit 4
    - `drop ex-a` with no `--reason` → `SystemExit` code 4

Done when: from `wigley-agents/tools/doc-trial/tests`, `python3 -m unittest test_calibrate test_suite test_label`
passes. The test gate runs these three modules.

Commit: one commit for the group, in the ai worktree on `grader-labels`.

## Proof

Commit 403952ae5 · proof: diff read: every Produces present (NA, CLEAR, LABEL_VALUES, ROW_VALUES, is_current, undo_label, dropped_examples, Example.dropped, set_dropped, append_private_note, private_notes, label --undo/--json/na, example drop/undrop, CommandTestCase); imports and compileall clean · concerns: drop on a last line with no final newline writes it back with one, untested
