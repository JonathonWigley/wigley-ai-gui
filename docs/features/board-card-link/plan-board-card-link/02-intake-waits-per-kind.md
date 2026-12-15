# 02 — intake: one waits entry per kind

Status: not started
Type: Task
Rung: deep · changes a stored data format whose old events must replay identically, and two readers in other tools
Wave: 2 · Depends on: 01
Plan: [plan.md](plan.md)

Files (ai):    modify `wigley-agents/tools/intake/intake` · test `wigley-agents/tools/intake/tests/test_intake.py` ·
           modify `wigley-agents/tools/handoff/handoff` · test `wigley-agents/tools/handoff/tests/test_handoff.py` ·
           modify `wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_checks/sources.py` · test
           `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/manager_fakes.py` and each retro
           test_manager_checks file that asserts on waits · modify the wigley plugin's version files, the part
           WigleyRepos names for a plugin script change
Trees:     ai@board-card-link
Consumes:  `--json` outcome and the `unchanged` compare in `update_events` ← 01
Produces:  item `waits` as a list of `{"kind","text"}` in kind order (`answer`, `review`, `input`, `install`, `pick`),
           `[]` for none · `update --waits <kind> [<text>]` sets one kind · `update --clear-waits <kind>` · events
           `waits_set` / `waits_clear` · `show`/`due --json` version 3
Decisions: the contract is README a80e2011b (§ Items `waits`; § Commands `update`; refusal bullets; § Output Waits cell,
           history, version 3; § Ledger file `update` row and the fold paragraph) — build exactly that · `--waits none`
           goes: `none` becomes an unknown kind (refusal) · `add --waits <kind> [<text>]` writes `waits` as a one-entry
           list
Done when: the tests below pass; the intake, handoff and retro suites green
Commit:    one commit for the group

## What changes

**Fold.** One normaliser, `waits_list(value)`, used wherever an event's `waits` is read (`added_item`, `apply_change`
for a legacy `update`, the `move` add): a list passes through; a dict with a `kind` key becomes `[that dict]`; null
becomes `[]`. A legacy `update` holding `waits` replaces the whole list (old writes replaced whatever the card waited
on). A new `update` applies `waits_set` (replace that kind's entry or insert it in kind order) then `waits_clear` (drop
that kind). Every clear site that sets `waits = None` today sets `[]`. Replaying any ledger written before this task
must give the same cards with `waits` as a list: a row of the fold test proves it on legacy events.

**Writes.** `update --waits K [T]` writes `waits_set: {"kind": K, "text": T or null}`; `--clear-waits K` writes
`waits_clear: K`; both in one call for two different kinds, refused for the same kind. `waits_refusals` and
`waits_writer_refusals` cover `--clear-waits` the same way (`--actor app` required, `pick` refused from any actor,
kinds `answer`/`review`/`input`/`install`). The parked-waits refusal applies to `--waits` only (a clear on a parked
card is `unchanged`, since parked cards hold no waits). 01's unchanged compare: `--waits K T` is unchanged when the
card's `K` entry already has text `T`; `--clear-waits K` when the card holds no `K` entry. Offered cards refuse both
(not-yet, as 01 tagged). `relay` writes the new card's `waits` as `[{"kind": "pick", "text": null}]`; `move`'s add
copies the list.

**Output.** `JSON_VERSION = 3`. Waits cell: the entries in order, joined by ` · `, each `<kind>` or `<kind>: <text>`.
`history`: `waits` as the cell or `none`, `waits_set` as one entry, `waits_clear` as its kind.

**handoff** (`waits_suffix`, about line 276): read `waits` as a list (a dict from an older intake still accepted as one
entry) and print each entry in the shape it prints one today, joined by `, `.

**retro `fold_intake`** (`sources.py`, about line 351, as it stands after a0137786b): apply the same normaliser and the
same `waits_set`/`waits_clear` folding, so its replay of raw events matches intake's; read the module first, since
a0137786b changed the retro's intake reads.

## Tests

- `test_title_and_waits_round_trip`: rewrite its waits rows to the list: set answer; set review beside it (both held,
  in kind order); replace answer's text; clear answer (review stays); clear an absent kind (unchanged, no commit);
  close clears all; park clears all.
- `test_refusals`: rows for `--clear-waits` without `--actor app`, `--clear-waits pick`, `--waits none` (unknown kind),
  the same kind on both flags.
- new `test_legacy_waits_events_fold_as_a_whole_list`: `write_ledger` with an `add` holding a `{"kind":"answer"}` dict,
  a legacy `update` holding a review dict (list becomes `[review]`), a legacy `update` with `waits: null` (`[]`), a
  `move`'s add holding a dict; assert `show --json` items' `waits`.
- the show-JSON and history tests: version 3, list values, `waits_set=review: plan ready`, `waits_clear=answer`.
- `test_waits_belongs_to_the_app` and the offered/relay rows: `pick` entry as a list.
- handoff: a row with two entries; retro: a fixture with `waits_set`/`waits_clear` events folding to the list.

## Premises

## Proof
