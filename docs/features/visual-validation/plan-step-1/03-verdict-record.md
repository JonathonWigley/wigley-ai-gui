# 03 — Critic verdict record

Status: not started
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
- For each line, reads `<rounds>/<round>.json` and classifies the user's answer to the item:
  - The item is the question in `args.questions` whose `title` equals the line's `look`. The answer is the entry in
    `body.answers` whose `index` equals that question's 1-based position. `index` and `choice` are 1-based in the
    saved file; `choice` 0 means no choice picked (contract: `KindDraftCodec` in `src/plugins/forms/contract.ts`).
  - `open`: no round file, no `body`, no such question, or no such answer.
  - `reviewer`: the round's `answered_by` is `reviewer` (the manager's answer, never the user's).
  - `approved`: `choice` ≥ 1 and the chosen choice's text does not start with `Send back` (case-insensitive).
  - `rejected`: any other answered state: `choice` 0, or a chosen text that starts with `Send back`, or a non-empty
    `sent_back` list on the round.
- Prints one line per verdict: `<round> · <worker> · <look> · critic <verdict> · user <class>`, then a total line:
  `agreed <a> of <n> answered · open <o> · reviewer <r> · skipped lines <s>`. `answered` counts `approved` and
  `rejected` rows. A row agrees when the critic said `pass` and the user `approved`, or `fail` and `rejected`.
- Exit 0, also with an empty or missing store (it prints the total line with zeros).

## Decisions

- The store is append-only; the script never rewrites it.
- `report` reads round files only; it never writes them.
- The real saved round `~/.agents/wigley-forms/rounds/1796321039-a0f8c92e.json` has the shape this task reads: its one
  question's answer is `{"index": 1, "choice": 0, "notes": "this is a mess, …"}` and `answered_by` is `user`.

## Tests

`test_record.py`, with a temp store and a temp rounds folder holding round files the test writes in the saved shape.

- `test_verdict_counts_attempts`: three `verdict` calls, two for worker A look X and one for worker A look Y, print
  attempt 1, attempt 2 and attempt 1, and the store holds three lines.
- `test_report_classifies_answers`, one table: an answer with a plain choice → approved; a choice whose text is
  `Send back: render again` → rejected; `choice` 0 with notes → rejected; a round with `sent_back` non-empty →
  rejected; `answered_by` `reviewer` → reviewer; no round file → open; a question title that does not match → open.
- `test_report_agreement_total`: a pass that was approved and a fail that was approved print `agreed 1 of 2 answered`.
- `test_report_skips_bad_lines`: a store with one broken line prints `skipped lines 1`.

Done when: the tests pass under `(cd agent-plugin/scripts/look-critic && python3 -m unittest discover -s tests)`.
Commit: one commit for the group.

## Proof

