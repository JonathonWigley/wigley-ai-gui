# 03 — Critic verdict record

Status: done
Type: Task
Rung: hard · a new command-line script with a join over the saved round files; no existing script to copy
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     create `agent-plugin/scripts/look-critic/record.py` · create `agent-plugin/scripts/look-critic/tests/__init__.py` · test `agent-plugin/scripts/look-critic/tests/test_record.py`
Consumes:  nothing
Produces:  the commands `record.py verdict` and `record.py report`, as `agent-plugin/skills/managing-workers/look-critic.md` § Recording each round describes them (docs written ahead)

## What it does

A stdlib Python 3.9+ script with two subcommands (argparse). Both take `--store <path>` (default
`~/.agents/wigley-forms/look-verdicts.jsonl`); `report` also takes `--rounds <dir>` (default
`~/.agents/wigley-forms/rounds`).

**`verdict --round <id> --worker <title> --look <item title> --verdict pass|fail --regions <text>`**

- Appends one JSON line to the store, creating the folder and file when absent:
  `{"at": <unix seconds float>, "round": …, "worker": …, "look": …, "verdict": …, "regions": …}`.
- Prints `attempt <n> of look "<look>" from "<worker>"`. `n` is the count of lines in the store, this one included,
  whose `worker` and `look` both equal the arguments exactly.
- `--verdict` other than `pass` or `fail` is an argparse error (exit 2).

**`report`**

- Reads every store line. A line that is not valid JSON is skipped and counted.
- When several lines share one `round` and one `look`, only the last of them is reported. A send-back makes a new
  round, so each attempt normally has its own round id.
- For each reported line, reads `<rounds>/<round>.json` and classifies the user's answer to the item:
  - The item is the question in `args.questions` whose `title` equals the line's `look`. The answer is the entry in
    `body.answers` whose `index` equals that question's 1-based position. `index` and `choice` are 1-based in the
    saved file; `choice` 0 means no choice picked (contract: `KindDraftCodec` in `src/plugins/forms/contract.ts`).
  - Apply the classes in this order; the first that matches wins:
    1. `open`: no round file, a round file that is not valid JSON, an `outcome` other than `submitted` (`open` and
       `cancelled` rounds carry draft bodies), no `body`, no such question, no such answer, or an answer with
       `not_applicable` true.
    2. `reviewer`: the round's `answered_by` is `reviewer`, or `auto_answered` is true (the manager's or the app's
       answer, never the user's).
    3. `rejected`: a non-empty `sent_back` list on the round, `choice` 0, or a chosen text that starts with
       `Send back` (case-insensitive).
    4. `approved`: every other answer.
- Prints one line per verdict: `<round> · <worker> · <look> · critic <verdict> · user <class>`, then a total line:
  `agreed <a> of <n> answered · open <o> · reviewer <r> · skipped lines <s>`. `answered` counts `approved` and
  `rejected` rows. A row agrees when the critic said `pass` and the user `approved`, or `fail` and `rejected`.
- Exit 0, also with an empty or missing store (it prints the total line with zeros).

## Decisions

- The store is append-only; the script never rewrites it.
- `report` reads round files only; it never writes them.
- The real saved round `~/.agents/wigley-forms/rounds/1796321039-a0f8c92e.json` has the shape this task reads: its one
  question's answer is `{"index": 1, "choice": 0, "notes": "this is a mess, …"}` and `answered_by` is `user`.
- Most saved rounds have no `answered_by` key. A missing key is not `reviewer`.
- `--store` and `--rounds` expand a leading `~`.

## Tests

`test_record.py`, with a temp store and a temp rounds folder holding round files the test writes in the saved shape.

- `test_verdict_counts_attempts`: three `verdict` calls, two for worker A look X and one for worker A look Y, print
  attempt 1, attempt 2 and attempt 1, and the store holds three lines.
- `test_report_classifies_answers`, one table. Each row asserts the whole printed row line
  (`<round> · <worker> · <look> · critic <verdict> · user <class>`). All rows have `outcome` `submitted` unless named.
  - a plain choice → approved
  - a choice whose text is `Send back: render again` → rejected
  - `choice` 0 with notes → rejected
  - `sent_back` non-empty → rejected
  - `answered_by` `reviewer` with `sent_back` non-empty → reviewer
  - `auto_answered` true → reviewer
  - outcome `open` with a draft body → open
  - outcome `cancelled` with a draft body → open
  - an answer with `not_applicable` true → open
  - no round file → open
  - a round file that is not valid JSON → open
  - a question title that does not match → open
- `test_report_agreement_total`: rows for a pass that was approved, a fail that was approved, one open and one
  reviewer print `agreed 1 of 2 answered · open 1 · reviewer 1 · skipped lines 0`.
- `test_report_last_line_per_round`: a fail then a pass for one round and look report one row, `critic pass`.
- `test_report_skips_bad_lines`: a store with one broken line prints `skipped lines 1`.
- `test_report_missing_store`: prints `agreed 0 of 0 answered · open 0 · reviewer 0 · skipped lines 0` and exits 0.
- `test_verdict_rejects_other_values`: `--verdict maybe` exits 2.

Done when: the tests pass under `(cd agent-plugin/scripts/look-critic && python3 -m unittest discover -s tests)`.
Commit: one commit for the group.

## Proof

Commit e8a8eade · proof: diff read: Produces present; wave 1 compile (py_compile, tsc, boundary) passed · concerns: look-critic.md § Recording each round disagrees with the task on agreement count, rejected classes, reviewer and skipped lines (task 08 fixes the doc)
