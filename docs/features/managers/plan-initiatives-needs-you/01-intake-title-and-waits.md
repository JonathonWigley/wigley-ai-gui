# 01 — Intake title and waits

Status: not started
Type: Task
Rung: hard · changes the ledger's event and JSON format that task 02 reads
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files (ai):  modify `wigley-agents/tools/intake/intake` · test `wigley-agents/tools/intake/tests/test_intake.py`
Consumes:  the README written ahead (`wigley-agents/tools/intake/README.md` at `23da548ed`), the spec of every
           flag, refusal and output below
Produces:  item fields `title` (str or None) and `waits` (`{"kind": str, "text": str or None}` or None) in
           `ITEM_FIELDS` order `id, received, source, request, title, route, owner, state, waits, evidence, corrects,
           updated`, in `show --json`
Decisions:
- Work in the `ai` worktree `/Users/jonathonwigley/Documents/.worktrees/ai-initiatives-needs-you`, branch
  `plan/initiatives-needs-you`.
- `add` takes `--title <text>` and `--waits KIND [TEXT]` (same parsing and refusals as `update`, but `none` is refused
  on `add` with `--waits none takes only update`); its add event gains `"title": <text or null>` and `"waits": <object
  or null>`. `close` and `drop` events clear the item's waits (`apply_event` sets `waits` None on `close` and `drop`);
  their event lines gain no field.
- (Work Harness correction, 2026-12-03: waits settable on add and update, cleared by close.)
- An add event with no `title` key (every
  event written before this change) loads as `title` None; every item loads with `waits` None.
- `update` takes `--title <text>` and `--waits KIND [TEXT]` (`nargs="+"`, metavar `KIND [TEXT]`). The update event
  carries `"title": <text>` and/or `"waits": {"kind", "text"}` or `"waits": null` for `none`; `apply_event` applies
  `title` and `waits` when the key is present. `update`'s "needs at least one" refusal names `--title` and `--waits`
  too.
- Refusals (a `Refusal`, exit 1, listed with every other reason of the call), each worded:
  - `--title is longer than 40 characters` (counted after `strip()`, on the text as given)
  - `--title holds a newline`, `--waits text holds a newline`
  - `--waits kind must be answer, review, input or none, not <kind>`
  - `--waits takes one text at most` (three or more values)
  - `--waits none takes no text`
  - an empty `--title` or `--waits` text after trimming: the existing `<flag> is empty` line via `empty_text_refusals`.
- `show` table gains a `Waits` column after State: `<kind>` or `<kind>: <text>`, empty for None. Its header and
  separator lines as in the README's Output example.
- `history` prints `waits=<kind>: <text>`, `waits=<kind>` or `waits=none` for an update's waits; every other field as
  now.
- `add --title` is not required: an old manager skill keeps working.
- `show --json` stays `JSON_VERSION = 1`.
GIVEN an item updated with `--waits answer "which look"` WHEN `show --json` runs THEN its item holds
`"waits": {"kind": "answer", "text": "which look"}`
GIVEN that item WHEN `update --waits none` runs THEN `show --json` holds `"waits": null`
GIVEN an item with waits set WHEN `close` (or `drop`) runs THEN `show --json` holds `"waits": null` for it
GIVEN a ledger written before this change WHEN `show --json` runs THEN every item holds `"title": null, "waits": null`
Tests:     add to the existing cases in `test_intake.py`, following its `IntakeCase` helpers:
- `Writing.test_title_and_waits_round_trip` — add with `--title`, update `--title`, `--waits review`, `--waits answer
  "which look"`, `--waits none`; then add with `--waits input "sign in"` and close it; after each, `show --json`'s item fields equal
  the expected values above. A row in `test_refusals` for `add --waits none`.
- rows added to `Writing.test_refusals` for each refusal line above, and the extended "needs at least one" line.
- rows added to `Writing.test_input_errors` only if argparse rejects a case first (none expected).
- `Writing.test_event_fields`: the add event holds `title`; the update event holds `waits` as written.
- `Reading.test_show_table`: the header and a row with `answer: which look` in the Waits cell.
- `Reading.test_json_contract`: the field list equals the new `ITEM_FIELDS` order, and a pre-change ledger reads with
  both null.
- a history row: `waits=answer: which look` and `waits=none`.
Done when: `python3 -m unittest discover -s wigley-agents/tools/intake/tests` passes in the worktree (this tool's own
suite is fast; the test gate reruns it).
Commit:    one commit in the `ai` worktree, pathspec the two files.

## Proof
