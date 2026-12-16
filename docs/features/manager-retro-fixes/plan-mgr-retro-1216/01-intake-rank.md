# 01 — Intake rank

Status: done
Type: Task
Rung: standard · adds one optional field through the same add/update/`none` path `due` and `when` follow
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files (ai):  modify `wigley-agents/tools/intake/intake` · modify `wigley-agents/tools/intake/README.md` · test `wigley-agents/tools/intake/tests/test_intake.py`
Trees:     ai@mgr-retro-1216 (worktree `/Users/jonathonwigley/Documents/.worktrees/ai-intake-show-filters`)
Consumes:  none
Produces:  item field `rank` (int ≥ 1 or null) in the ledger events, in `intake show <ledger> --json` items, and a `Rank` column in the `show` table
           `intake add … --rank <n>` and `intake update … --rank <n>|none`
Decisions:
- `rank` joins `ITEM_FIELDS` right after `until`, and `MOVED_FIELDS` (so `move` carries it) and `UPDATE_FIELDS`. It
  is null on a new item unless `--rank` is given. `added_item` (it lists the item's fields by hand) reads
  `event.get("rank")`, so ledgers written before the field load as null; `apply_change` needs only the
  `UPDATE_FIELDS` entry.
- Parse `--rank` with an ASCII regex as `seq_argument` does: `[1-9][0-9]*`, or `none` on `update` to clear it.
  Anything else is an argparse error in the house form, value quoted: `bad rank '0': expected a whole number from 1,
  or none`.
- `--rank` is accepted on any item `add` creates and on any item `update` may change (not closed; a captured item
  only together with `--route`, as the other fields are). `update --rank` alone is enough for update's "needs at
  least one of …" check, and `--rank` joins that message's flag list. `park`, `reopen`, `link` and `unlink` keep the
  rank; `close` and `drop` keep it too (history stays as it was).
- `move` keeps the rank; the receiving manager re-ranks the card in its own list. Ties sort by id.
- An `update` whose `--rank` equals the item's rank writes nothing, like every other unchanged field; so does
  `--rank none` on an unranked item.
- `show`'s table keeps its id order and takes a `Rank` column after `Route`, blank when null. The header is exactly
  `| # | Received | Request | Route | Rank | Owner | State | Waits | Evidence |` with a nine-column separator row;
  `--all`, `--id` and `--state` print the same table. `--json` carries `"rank"` on every item. `JSON_VERSION` stays 3:
  the field is additive, and the app's parser (task 05) reads it.
- The `decision` tool's own `MOVED_FIELDS` moves decision records, not intake items, and `handoff` reads intake JSON
  by key, so neither changes.
- README: add `[--rank <n>]` to the `add` row and `[--rank <n>|none]` to the `update` row of the command table, and
  drop "(planned in `mgr-retro-1216`, not built yet)" from the `rank` field row once the code is in. Update the
  README's `show` table example (near line 315) to the new header, and add `rank` to the `add`, `update` and `move`
  rows of its event-fields table (near lines 378–379).
GIVEN a follow-up item added with `--rank 2` WHEN `show --json` runs THEN the item's `rank` is 2
GIVEN an item with rank 2 WHEN `update --rank none` runs THEN its rank is null and the table's Rank cell is blank
GIVEN `update --rank 0` WHEN it runs THEN it exits 2 with `bad rank '0'` and writes nothing
GIVEN a ranked item WHEN `park` then `reopen` run THEN its rank is unchanged
Tests:     in `test_intake.py`: rows in `test_title_and_waits_round_trip` (near line 461, the add/update table test):
           add with rank, update to another rank, clear with `none`, equal rank writes nothing, `none` on an unranked
           item writes nothing, `update --rank` alone accepted. Refused rows for `0`, `x`, `-1`, `01`, `1.5`, `+3` and
           an empty string; a closed item refused; a captured item refused without `--route`. Kept through park and
           reopen (beside `test_park_until_reset`) and through `move`. Fixtures: `rank` after `until` in the test's
           `ITEM_FIELDS`/`JSON_ITEM_FIELDS`, `"rank"` added to `MOVED_ADD` (line 33); the header and rows in
           `test_show_table` (near line 780); the "needs at least one of" message (near line 327).
Done when: the intake suite passes (`python3 -m unittest discover -s wigley-agents/tools/intake/tests`)
Commit:    one commit for the group

## Premises

| Premise | Tree | Kind | Verdict | Evidence |
|---|---|---|---|---|
| `wigley-agents/tools/intake/intake`, `README.md` and `tests/test_intake.py` exist | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/intake/intake` (1767 lines), `wigley-agents/tools/intake/README.md` (586), `wigley-agents/tools/intake/tests/test_intake.py` (2495) at 33420d295 |
| `due` and `when` follow one add/update/`none` path that `rank` can copy | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/intake/intake` 1528–1548: `add` has no `--until` or `--note`; `until` has no `update` flag (set by `park` 398, nulled on `--state parked` 994–995); `note` is update-only (1582) with no table column. The add + update + `none` path `rank` describes is the `due`/`when` one: add 1543–1544, update 1574–1580, update loop 1012–1015 |
| `ITEM_FIELDS` exists with `until` in it, and `--json` items are built from it | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/intake/intake` 55–58 (`until` then `origin`); `item_json` 1381–1383 |
| `MOVED_FIELDS` exists and `move` copies the item through it | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/intake/intake` 59–62; move's add event 915 |
| `UPDATE_FIELDS` exists and `apply_change` needs only that entry to fold an update | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/intake/intake` 53; `apply_change` 380 |
| `added_item` lists the item's fields by hand and reads optional ones with `event.get` | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/intake/intake` 358–374 (`until`, `note`, `due`, `when` via `event.get`) |
| `seq_argument` parses with an ASCII regex and errors in the `bad <thing> '<value>': expected …` form | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/intake/intake` 84 `SEQ_PATTERN = re.compile(r"[0-9]+")` with `fullmatch`; 219–223 message with `{value!r}` |
| an argparse type error exits 2 and writes nothing | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/intake/intake` 1754: `parse_args()` runs before any write, outside `main`'s try; argparse exits 2 on a type error |
| `none` is the existing clear value | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/intake/intake` 76 `CLEAR_VALUE = "none"`, 1012–1015 |
| `update` refuses a closed item | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/intake/intake` 1016 `state_refusal(..., (*NOT_CLOSED, CAPTURED), "update", ...)` |
| a captured item's update needs `--route`, as the other fields do (waits-only excepted) | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/intake/intake` 503–510 `update_card_refusals` |
| update's "needs at least one of …" check and message exist | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/intake/intake` 1018–1022 (fires when `changes` is empty) |
| an update whose fields already hold the values writes nothing, `None == None` included | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/intake/intake` 1038–1040 `NoChange`; `holds_change` 1044–1050 generic `item[name] == value` |
| `park`, `reopen`, `link`, `unlink`, `close`, `drop` leave other fields untouched | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/intake/intake` 382–400 |
| `show` table is in id order, with header `\| # \| Received \| Request \| Route \| Owner \| State \| Waits \| Evidence \|` and an eight-column separator | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/intake/intake` 1423 `ordered(items)`, 1442 header; `item_row` 699–704 |
| `show` has `--all`, `--id`, `--state`, and they print the same table | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/intake/intake` 1657–1659; 1440–1443 one header for every filter |
| `--json` carries every `ITEM_FIELDS` field on every item (`show` and `due`) | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/intake/intake` 1383, 1433, 1496 |
| `JSON_VERSION` is 3 | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/intake/intake` 82 |
| the `decision` tool's `MOVED_FIELDS` is about decision records | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/decision/decision` 45–48 (`key`, `kind`, `decision`, …) |
| `handoff` reads intake JSON by key, so an added key breaks nothing | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/handoff/handoff` 247–268 (`item["id"]`, `item.get("open")`, `item["route"]`, `item["state"]`) |
| README command table has an `add` row and an `update` row to extend | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/intake/README.md` 135, 136 |
| README `rank` field row carries "(planned in `mgr-retro-1216`, not built yet)" | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/intake/README.md` 82 |
| README `show` table example near line 315 holds the current header | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/intake/README.md` 315–316 |
| `test_title_and_waits_round_trip` near line 461 is the add/update table test | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/intake/tests/test_intake.py` 461 (rows of call, item, expected fields, event count) |
| `test_park_until_reset` exists to sit beside | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/intake/tests/test_intake.py` 1622 (class `Cards`) |
| the test file has `ITEM_FIELDS` and `JSON_ITEM_FIELDS` fixtures with `until` in them | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/intake/tests/test_intake.py` 28–32 |
| `MOVED_ADD` fixture is at line 33 | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/intake/tests/test_intake.py` 33–36: `MOVED_ADD` starts at 33; line 30 is inside `ITEM_FIELDS` |
| `test_show_table` near line 780 hard-codes the header and rows | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/intake/tests/test_intake.py` 780–799 (class `Reading`); the second `test_show_table` at 2470 is the session task table, untouched |
| the "needs at least one of" message is pinned near line 327 | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/intake/tests/test_intake.py` 325–329 |
| a move test exists to add a `rank` carry case to | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/intake/tests/test_intake.py` 1145 `test_move_carries_the_item`, 1706 `test_move_carries_card_fields` |
| `python3 -m unittest discover -s wigley-agents/tools/intake/tests` runs the suite | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/intake/tests/test_intake.py` holds unittest classes; `wigley-agents/tools/intake/README.md` 582 names the same folder |
| task 05's parser reads `rank` from `intake show --json` | plan | sibling | holds | `05-result-with-stop.md` Consumes line 11, Approach line 73 |

## Proof

Commit 28384e6a7 · proof: diff read: rank in ITEM/MOVED/UPDATE_FIELDS, add/update --rank with house error form, Rank column, README rows; py parse ok; tests at the gate · concerns: new tests unrun: -1 as argparse value, captured-item refusal text assumed
