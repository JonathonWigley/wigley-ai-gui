# 02 — Intake: duties and resume notes

Status: done
Type: Batch
Rung: hard · adds the `duty` route and the `due`, `when` and `note` JSON fields that 04 consumes
Wave: 1
Plan: [plan.md](plan.md)

Files (ai):
- modify `wigley-agents/tools/intake/intake`
- test `wigley-agents/tools/intake/tests/test_intake.py`
- modify `wigley-agents/tools/intake/README.md` (drop each "planned in `manager-handoff`" mark this task builds)

Read first: `wigley-agents/tools/intake/README.md` as committed in `1e38e7084` (the docs written
ahead). It states every behaviour below in user terms. Where this task and the README differ, report
the difference as a concern; do not pick one silently.

Consumes: nothing.

Produces (all in `wigley-agents/tools/intake/intake`):
- `"duty"` in `ROUTES`.
- `add` flags `--due <time>` and `--when <text>`; `update` flags `--due <time>|none`, `--when <text>|none`, `--note <text>|none`.
- `ITEM_FIELDS` gains `"due"`, `"when"`, `"note"`, in that order, after `"covers"` and before `"updated"`. `show --json` items carry them; JSON `version` stays `1`.
- Command `intake due <ledger> [--json]`. Text: one line per duty, `<id> <title or request> — due <due>` or `<id> <title or request> — when <when>`. JSON: `{"version": 1, "ledger": "<ledger>", "items": [<item with exactly ITEM_FIELDS>]}`.

Decisions:
- **Fields on the item.** `apply_event` add: `due` and `when` from the event with `.get` (null when absent), `note` null. `update` applies `due`, `when`, `note` when present in the event. Old ledgers load unchanged.
- **Duty invariant.** After a call, an item whose route is `duty` holds a non-null `due` or `when`; an item on any other route holds both null. Refusals (exit 1, listed with the call's other refusals): `add --route duty` with neither flag (`--route duty needs --due or --when`); `--due` or `--when` on an item that would not end on route `duty` (`--due and --when take only --route duty, not <route>`); `update` that would leave a duty with neither (`<id> is a duty: it needs a --due or a --when`); `update --route duty` on an item that holds neither, when the call gives neither.
- **Route change off duty.** `update --route <other>` on a `duty` item writes `"due": null, "when": null` in the event, as the `amend` → other route move writes `covers` null. This holds for `--route amend` too: `update_events` takes its `args.route == "amend"` branch first, so the clearing of `due` and `when` must sit outside that `if`/`elif`, and `amend` → `duty` still writes `covers` null.
- **none.** `update --due none`, `--when none`, `--note none` write the field as null. On `add`, `none` for `--due` or `--when` is refused (`--due none takes only update`, and the same for `--when`). `--due` takes an argparse `type=` function, one pattern with `--received`: it returns a `none` sentinel for `none` and otherwise calls `received_argument`. So a bad time is a usage error (exit 2) printed by argparse before the lock, as the README says of `--received`, and `add --due none` reaches the refusals (exit 1, `--due none takes only update`).
- **Text checks.** `--when` and `--note` empty after trimming: refused, through `empty_text_refusals`. `--when` holding a newline: refused, through `newline_refusals`. `--note` may hold newlines. Both are stored trimmed.
- **update needs a flag.** The "update needs at least one of …" refusal line names `--due`, `--when` and `--note` too.
- **Notes on closed items.** `update` keeps refusing a closed item, so a closed item's note is frozen; `reopen` keeps the note.
- **show table** adds no column and no cell for `due`, `when` or `note`. `history` prints the new fields through `history_detail` unchanged (`note=<text>`, `due=null`).
- **due command.** Read-only, no lock, through `read_items`. First group: items with route `duty`, state in `OPEN`, `due` not null and `due` ≤ now, ordered by `due` then id number. Second group: items with route `duty`, state in `OPEN`, `when` not null, not in the first group, ordered by id number. A duty whose `due` lies ahead and has no `when` is not listed. Parked duties are not listed. Each text cell through `one_line`. `INTAKE_NOW` fixes now, as for writes. The line's tail follows the group: a first-group duty prints `— due <due>` even when it also holds a `when`, and a second-group duty prints `— when <when>` even when it also holds a future `due`.
- `README.md`: drop each "planned in `manager-handoff`, not built yet" mark for what this task builds, and fix any line the built code contradicts.

GIVEN `add --route duty --when "the 1.49 release is cut"` WHEN `due` runs THEN the item prints `I1 <title or request> — when the 1.49 release is cut`.
GIVEN a duty with `--due 2026-12-02` WHEN `due` runs at `2026-12-01T10:00:00Z` THEN nothing prints; WHEN it runs at `2026-12-02T00:00:00Z` THEN `I1 … — due 2026-12-02T00:00:00Z` prints.
GIVEN a worker item WHEN `update --note "Plan written; next: start make"` runs THEN `show --json` holds the note and the table is unchanged; WHEN `update --note none` runs THEN the note is null.
GIVEN a duty WHEN `update --route worker` runs THEN its `due` and `when` are null.

Tests (add to `wigley-agents/tools/intake/tests/test_intake.py`; one test per behaviour, cases as table rows):
- `Writing.test_duty_due_and_when_round_trip` — rows: (`--due 2026-12-02`, due `2026-12-02T00:00:00Z`, when null) · (`--due 2026-12-02T09:30:00Z`, that due, null) · (`--when "the release is cut"`, null, that text) · (both flags, both values) · (`update --due none` on a duty with both, due null) · (`update --when "x"` on a due-only duty, both set) · (`update --route worker` on a duty, both null, event holds both nulls) · (`update --route amend --covers I2 --stage s --test t` on a duty, both null, event holds `due` and `when` null beside `covers`, `stage`, `test`) · (`update --route duty --when x` on an `amend` item, when set, event holds `covers` null) · (`update --due none --when x` on a due-only duty, due null and when set, passes whatever the flag order). Asserts through `items()` and the ledger's last event.
- `Writing.test_duty_refusals` — rows, each exit 1 with its exact line and no ledger change: `add --route duty` with neither · `add --route worker --due 2026-12-02` · `update` of a worker item with `--when x` · `update --due none` on a due-only duty · `update --when none` on a when-only duty · `update --route duty` on a worker item with neither flag · `add --route duty --due none` · `add --route duty --when "a\nb"` · `add --route duty --when " "`. Plus `add --route duty --due tomorrow` and `update --due tomorrow`: each exit 2 with argparse's usage message and no lock taken.
- `Writing.test_resume_note` — rows: set a note · replace it · a note with a newline is stored with it · `--note none` clears it · `--note " "` refused (exit 1) · `add --note x` is a usage error (exit 2) · `update --note x` on a closed item refused (exit 1). Asserts `items()["I1"]["note"]` and that `show`'s table text is identical before and after each note change.
- `Reading.test_due_lists_passed_then_conditions` — one ledger at fixed `INTAKE_NOW`: a passed-due duty, an older passed-due duty, a passed-due duty that also holds a `when`, a future-due duty, a when-only duty, a duty with a future due and a when, a done duty with a passed due, a parked duty with a when, a non-duty item. Exact text output, in order: the passed duties by `due` then id (the one with a `when` prints `— due <due>` and is not repeated in the second group), then the when-only duty and the future-due-with-when duty by id, each printing `— when <when>`. `--json` lists the same ids in the same order, each item with exactly `ITEM_FIELDS`.
- `Reading.test_json_contract` — add rows: an old-shape `add` event written with `write_ledger` and no `due`, `when` or `note` reads all three as null; every item's keys equal `ITEM_FIELDS` with the three new names.
- `Writing.test_event_fields` — add rows: a duty `add` event holds `due` and `when`; a non-duty `add` event holds neither key; an `update --note` event holds only `note` beside `event`, `id`, `at`.
- `Reading.test_history_and_ledgers_text` — add a row: a `--note` update line reads `note=<text>`, a `--note none` line reads `note=null`.

Run: `python3 -m unittest discover -s /Users/jonathonwigley/Documents/.worktrees/ai-manager-handoff/wigley-agents/tools/intake/tests` (the README's Tests line, pointed at the worktree).

Done when: the suite passes in the worktree; `intake add --help`, `intake update --help` and `intake due --help` list the new flags; the intake README has no "planned in `manager-handoff`" mark for what this task built.
Commit: one commit for the group, by pathspec, in the ai worktree.

## Proof

Commit ai c0550c94c · proof: diff read: ROUTES duty, ITEM_FIELDS due/when/note, add/update flags, run_due present; script parses; tests deferred to the test gate · concerns: README fixed in three lines (add --note usage error, update --route duty refusal, update event fields); no-lock check for bad --due is ledger bytes unchanged only
