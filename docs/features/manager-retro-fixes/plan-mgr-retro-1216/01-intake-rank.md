# 01 — Intake rank

Status: not started
Type: Task
Rung: standard · adds one optional field through the same add/update/show path `until` and `note` follow
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files (ai):  modify `wigley-agents/tools/intake/intake` · modify `wigley-agents/tools/intake/README.md` · test `wigley-agents/tools/intake/tests/test_intake.py`
Trees:     ai@mgr-retro-1216 (worktree `/Users/jonathonwigley/Documents/.worktrees/ai-intake-show-filters`)
Consumes:  none
Produces:  item field `rank` (int ≥ 1 or null) in the ledger events, in `intake show <ledger> --json` items, and a `Rank` column in the `show` table
           `intake add … --rank <n>` and `intake update … --rank <n>|none`
Decisions:
- `rank` joins `ITEM_FIELDS` and `MOVED_FIELDS` (so `move` carries it) and `UPDATE_FIELDS`; it is null on a new item
  unless `--rank` is given. `--rank` takes a whole number from 1, or `none` on `update` to clear it; anything else is
  an argparse error naming the value (`bad rank …: expected a whole number from 1, or none`).
- `--rank` is accepted on any item `add` creates and on any item `update` may change (not closed; a captured item
  only together with `--route`, as the other fields are). `park`, `reopen`, `link` and `unlink` keep the rank;
  `close` and `drop` keep it too (history stays as it was).
- An `update` whose `--rank` equals the item's rank writes nothing, like every other unchanged field.
- `show`'s table keeps its id order and adds a `Rank` column after `Route`, blank when null. `--json` carries
  `"rank"` on every item. `JSON_VERSION` stays 3: the field is additive, and the app's parser (task 05) reads it.
- README: add `[--rank <n>]` to the `add` row and `[--rank <n>|none]` to the `update` row of the command table, and
  drop "(planned in `mgr-retro-1216`, not built yet)" from the `rank` field row once the code is in.
GIVEN a follow-up item added with `--rank 2` WHEN `show --json` runs THEN the item's `rank` is 2
GIVEN an item with rank 2 WHEN `update --rank none` runs THEN its rank is null and the table's Rank cell is blank
GIVEN `update --rank 0` WHEN it runs THEN it exits 2 with `bad rank 0` and writes nothing
GIVEN a ranked item WHEN `park` then `reopen` run THEN its rank is unchanged
Tests:     rows added to the existing add/update/show table tests in `test_intake.py` (find the test that owns `--note`
           and `--until` round trips and add `rank` cases there): add with rank, update to another rank, clear with
           `none`, refused `0` and `x`, kept through park and reopen, kept through `move`, the table's Rank column.
Done when: the intake suite passes (`python3 -m unittest discover -s wigley-agents/tools/intake/tests`)
Commit:    one commit for the group

## Premises

## Proof
