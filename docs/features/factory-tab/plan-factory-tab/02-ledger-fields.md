# 02 — Ledger `evidence`, `test_note`, the `note` command and the measures `note`

Status: done
Type: Batch
Rung: hard · adds the `evidence` and `test_note` fields and the measures `note` key, which 04 reads
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files (ai):
- modify `wigley-ai-marketplace/plugins/wigley/scripts/factory/ledger.py`
- test `wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/test_ledger.py`

Consumes:  nothing
Produces (all in `ledger.py`):
- constants `EVIDENCE = "evidence"`, `TEST_NOTE = "test_note"`, `EVIDENCE_GRADES = ("measured", "abstract", "practice")`
- `def note_refusal(root: Path, slug: str, evidence: str | None, test_note: str | None) -> str`
- `def note(root: Path, slug: str, evidence: str | None, test_note: str | None) -> None`
- `def measure_note_refusal(root: Path, run: str, note: str) -> str`
- `def set_measure_note(root: Path, run: str, note: str) -> None`
- CLI: `ledger.py note <slug> [--evidence <grade>] [--test <text>]`, `ledger.py add … --evidence <grade>`,
  `ledger.py measures add … --note <text>`, `ledger.py measures note --run <id> --note <text>`
- `queued`'s card object gains `"evidence"` and `"test_note"`, each `""` when absent, right after `"signal"`

Decisions:
- The format reference is `README.md` beside the script, written ahead: § Candidate fields and statuses (`evidence`,
  `test_note`) and § Commands (`add`, `note`, `card`, `queued`, `measures add`, `measures note`). Build to it. Do not
  edit it; report a line the code cannot meet as a concern.
- Each field is one frontmatter line, written only through `set_field` and removed only through `remove_field`.
- **`add --evidence`.** Add the argument to the `add` parser only (not `seed`), inside the same `fields` group, the way
  `--directive` is added for `add` alone: `default=""`, help `optional: measured, abstract or practice, a watch
  item's evidence grade`. Add `"evidence"` to the `fields` keys `main` builds for `add`.
  - `add_refusal` refuses a grade outside `EVIDENCE_GRADES` with `--evidence '<value>' is not one of measured,
    abstract, practice`, placed right after the `--directive` check.
  - `new_candidate_text` writes `evidence: <grade>` after the `directive` line when a grade is given.
  - `add_occurrence`, on an existing candidate, calls `set_field(path, EVIDENCE, grade)` after it writes the
    occurrence line. A grade replaces the one held. An `already` result writes nothing, as today.
- **`note`.** A new subcommand with `slug`, `--evidence` (`default=None`) and `--test` (`default=None`,
  `dest="test_note"`). It does not read the kinds, so it stays out of `KINDS_COMMANDS`. `note_refusal` returns, in this
  order:
  1. both flags `None`: `note needs --evidence, --test or both`
  2. a grade outside `EVIDENCE_GRADES`: `--evidence '<value>' is not one of measured, abstract, practice`
  3. a `--test` given: `one_line_refusal("--test", test_note)`
  4. no `candidates/<slug>.md`: `no open candidate <slug>`
  5. a status outside `OPEN_STATUSES`: `<slug> is <status>; note writes only to an open candidate (watching, carded,
     committed)`

  A malformed candidate is taken: `note` writes only frontmatter, as `close` does. `note` sets `evidence` to the grade
  and `test_note` to `one_line(test_note)`, each only when given. `main` prints `noted`.
- **`card`.** With a trial, `card` also calls `remove_field(path, TEST_NOTE)`. Without a trial it leaves `test_note`.
  `keep` leaves both fields.
- **`queued`.** The card object's field tuple becomes `(TRIAL, TRIAL_LINE, SIGNAL, EVIDENCE, TEST_NOTE)`. The notice
  object does not change.
- **`measures`.** The `action` choices become `("add", "note")`. Add `--note` (help `measures add or note: the run's
  last-line reason, one line`).
  - No action: the flags are checked in the order `--run`, `--json`, `--note`, and the first one given wins. `--json`
    prints `--json needs measures add`; `--run` or `--note` prints `<flag> needs measures add or measures note`
    (today's `--run needs measures add` changes to this wording). Each exits 1.
  - `measures add --note`: refused through `one_line_refusal("--note", note)` before the row is built, whenever the
    flag is given (`note is not None`, so a blank `--note ""` is refused, not skipped). The row gains
    `"note": one_line(note)` after every other key, `source` included. `MEASURE_OPTIONAL` stays `("source",)`, so a
    `note` key in `--json` is refused as an unknown key.
  - `measures note`: needs `--run` and `--note` (`measures note needs <flag>`), refuses `--json` (`--json needs
    measures add`), refuses a `--run` that is not one token with the `add` message, then `measure_note_refusal`:
    `one_line_refusal("--note", note)`, then `<root>/measures.jsonl holds no row for run <id>`.
    `set_measure_note` rewrites only the line whose row has that `run`: the row with `note` set to `one_line(note)`
    (in place when the key exists, else last), serialized with `separators=(",", ":")`. Every other line stays
    byte-identical. Read the file with `splitlines()`, parse each non-blank line (a line that is not JSON raises, as
    `measure_rows` does), replace only the first line whose row has that `run`, keep blank and every other line as
    read, and write `"\n".join(lines) + "\n"`. `main` prints `noted`. It does not read the kinds.

GIVEN a carded candidate WHEN `note <slug> --test "doc-trial sign-in expired"` runs THEN its frontmatter holds
`test_note: doc-trial sign-in expired`, it prints `noted`, and `queued` shows that `test_note`.
GIVEN that candidate WHEN `card <slug> --signal S --trial <folder> --trial-line L` runs THEN `test_note` is gone.
GIVEN a watching candidate WHEN `add <slug> … --evidence abstract` runs with a new session THEN `evidence: abstract`
replaces any grade it held.
GIVEN a rejected candidate in `candidates/` WHEN `note` runs THEN it exits 1 and writes nothing.
GIVEN two measures rows WHEN `measures note --run r2 --note "stopped: lock held"` runs THEN row r2 ends with
`"note":"stopped: lock held"` and row r1's line is unchanged.

Tests (in `test_ledger.py`, using `write_candidate`, `run_main` and `self.trial_folder()`):
- `test_note_sets_evidence_and_test_note_and_refuses_what_it_cannot_write`: a table of refusals (no flag, grade
  `measurd`, `--test ""`, `--test "a\nb"`, missing slug, a `rejected` candidate in `candidates/`), each exit 1 with the
  file byte-identical; then the writes on a watching, a carded and a malformed candidate, read back with `self.fields`,
  including `note --evidence` alone leaving `test_note` and `note --test` alone leaving `evidence`.
- `test_add_writes_and_replaces_the_evidence_grade`: create with `--evidence practice`, add a new session with
  `--evidence measured`, re-add that same session with `--evidence abstract` (an `already` result: the grade stays
  `measured`), then refuse `--evidence gut`.
- `test_card_with_a_trial_removes_test_note_and_one_without_keeps_it`, with a `keep` row that leaves both `evidence`
  and `test_note`.
- `test_queued_lists_cards_then_unreviewed_notices_until_review_clear`: the expected card objects gain
  `"evidence": ""` and `"test_note": ""`; give one card a `test_note` through `note` and expect it.
- `test_measures_add_fills_date_run_and_factory_and_refuses_a_bad_row`: add a row with `--note N` whose last key is
  `note`; add `{**valid, "note": "N"}` to `bad`; `--note ""` and `--note "a\nb"` each exit 1 with `measures.jsonl`
  unchanged.
- `test_measures_note_amends_one_rows_note_and_refuses_a_missing_run`: amends a row with no note and then replaces it;
  the other line stays byte-identical; refuses a missing run, a blank note and `--json`; with no action, `--run`
  alone, `--json` alone and `--note` alone each exit 1 with their message.

Done when: `(cd wigley-ai-marketplace/plugins/wigley/scripts/factory && python3 -m unittest discover)` passes.
Commit:    one commit for the group

## Proof

Commit ai f9730dafa · proof: diff read: EVIDENCE, TEST_NOTE, EVIDENCE_GRADES, note/note_refusal, measure_note_refusal/set_measure_note, CLI note, add --evidence, measures add --note, measures note, queued evidence/test_note all present; wave 1 py_compile clean · concerns: tests written, not run (test gate)
