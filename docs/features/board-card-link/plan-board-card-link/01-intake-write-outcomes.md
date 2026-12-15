# 01 — intake: write outcomes, unchanged writes and renumbered ids

Status: done
Type: Task
Rung: deep · changes the write path's exit and output contract under the store-git lock, and maps ids through the renumber log
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files (ai):    modify `wigley-agents/tools/intake/intake` · test `wigley-agents/tools/intake/tests/test_intake.py`
Trees:     ai@board-card-link
Consumes:  `store_git.read_renumbers(lock_root, ledger_path)` (the tree holds it, `wigley-agents/tools/store-git/store_git.py`)
Produces:  `--json` on `capture`, `add`, `update`, `close`, `link`, `unlink`, printing the outcome line in README
           § Output, The write's outcome · `--since-renumber <seq>` on `update`, `close`, `link`, `unlink` · `unchanged`
           for a repeat `update` and a `close` of a `done` card
Decisions: the contract is the README as committed in a80e2011b (§ Commands, Ids the app holds; § Output, The
           write's outcome; § Exit codes) — build exactly that · this task keeps `waits` single-valued; 02 changes its
           shape (README's per-kind lines are 02's)
Done when: the tests below pass; `python3 -m unittest discover -s <worktree>/wigley-agents/tools/intake/tests` green
Commit:    one commit for the group

## What changes

**Outcome classes on refusals.** A not-yet reason is a line of a `str` subclass (`NotYetLine`); every other line is a
plain `str`. `Refusal`'s outcome is `not-yet` when every line it carries is a `NotYetLine`, else `refused`, so a call
whose reasons mix both classes is `refused`. The not-yet lines, all produced today by `card_refusal` and
`update_card_refusals`: the card is `captured` (update without `--route`, `link`), the card is `offered` (`update
--state/--route/--waits`, `close`, `link`). The parked-waits line is a `NotYetLine` only at the `update_events` call
site, and only when the card is already `parked` and stays so (README § Output, The write's outcome); from `add` (`add
--state parked --waits`) and from `update --state parked --waits` on a card not yet parked it stays plain, since the
call itself asks for a state that refuses waits. `with_amend_rule`'s lines are plain. Every other reason (unknown id,
closed, `moved`, text and flag refusals) is plain.

**The id on an outcome.** `Refusal` and `NoChange` carry `item_id`, set inside `run_write`'s `write()` once the id is
mapped: the mapped id when it names an item of the loaded ledger, the new id for `capture`/`add`, else null. A
`Refusal` raised before the ledger is read (`require_unchanged_tree`, and the lock's `NotRecorded` that `commit_write`
turns into one) carries null. `resolved_ledger` raises `InputError` (exit 2) outside `write()`, so it is no outcome.

**Unchanged writes.** `NoChange` is raised only when no refusal fires: refusals keep winning.

- `update_events`: after every refusal check, at the final return, with `changes` non-empty: when the call carries no
  `--evidence` and every key of `changes` already equals the item's current value (`waits` compared as the event would
  write it: the `{"kind","text"}` dict or null), raise `NoChange`. An amend update compares `covers` against the item;
  `stage` and `test` are no item fields (`UPDATE_FIELDS` and `added_item` hold neither), so they compare against the
  latest `add` or `update` event of that id that carries `stage`, and count as changed when none does. A route update of a captured card always writes (it changes `state`). An update with no flag
  stays the "needs at least one of" refusal.
- `close_events`: a `done` item raises `NoChange` after the other refusal checks (so `close I1 --evidence " "` on a
  `done` card stays refused) and in place of the closed-state refusal; `dropped` and `moved` stay refusals.

**`--since-renumber <seq>`** (non-negative int; a bad value is an input error, exit 2). At the top of `run_write`'s inner
`write()`, which runs under the writer lock, before `load_items` and the builder, map `args.id`: take `store_git.read_renumbers(<lock
root>, <ledger path>)` entries with `seq > given`, in seq order, and for each whose `from` equals the current id,
move to its `to`. Use the same lock root and ledger key `renamed_entries` uses (`clone_prefix(root)` + ledger +
`intake.jsonl`); lift that key computation into one helper both call. Set `args.id` to the result so every check,
event and output line names the mapped id.

**`--json` output.** One line, `json.dumps` with the README's keys in the README's order:
`version` 1, `outcome`, `ledger` (folder name), `id`, `events` (each event's name, `[]` when none), `reasons`.

- `written`: after `commit_write` succeeds, in place of the `<id> <event>` lines. `capture` and `add` name the new id.
- `unchanged`: where `run_write` catches `NoChange`; exit 0.
- `not-yet` / `refused`: printed from `run_write` (which holds the resolved folder name; `args.ledger` may be an
  alias), catching every `Refusal` the write raises, "not recorded" included (`refused`); stdout gets the line, stderr
  still gets each `intake: <line>`, exit 1, and the `Refusal` is not re-raised to `main`'s handler. `id` is the
  `Refusal`'s `item_id`.
- Input errors (exit 2) print no JSON. Stderr renumber notes print as today.
- Without `--json`, every output stays byte-for-byte as today. Commands without `--json` (`drop`, `reopen`, `pick`,
  `park`, `move`, `relay`) read the flag as `getattr(args, "json", False)` wherever shared code reads it.

Add `--json` and `--since-renumber` through one helper beside `add_actor_argument`, wired on the six subcommands
(`--since-renumber` on the four that take an id).

## Tests

Add rows to the existing tests that own each rule, and one new test per new rule, all through `run_tool`; the unchanged
rows run against a git `repo_root` where a commit count is asserted:

- `test_link_and_unlink` → rename to `test_unchanged_writes_print_and_commit_nothing` (keep its "link on a done item"
  subtest) with rows: link again, unlink absent, update with the same `--state`, update with the same `--waits` kind
  and text (`--waits review "plan ready" --actor app` twice), update `--waits none` on a card with none, a repeat amend
  update (`--route amend --owner … --covers X` and its stage answer, twice), close of a `done` card. Each: exit 0,
  empty stdout, no new commit. The repeat-close row asserts the evidence list is unchanged.
- `Writing.test_refusals` (the class at about line 279, not `SessionWriting`'s): its `close of a closed item` row
  already uses a dropped card; leave it. Add a row: `close I1 --evidence " "` on a `done` card stays refused.
- new `test_json_outcome_line`: a table over `(call, outcome, exit, id, events)`: capture (written, new id, `["add"]`),
  link (written), link again (unchanged, `[]`), update same state (unchanged), link on a captured card (not-yet, 1),
  update `--waits review --actor app` on an offered card (not-yet), `close` and `link` of an offered card (a relay
  builds one; not-yet), update `--waits review --actor app` on a parked card (not-yet), `add --state parked --waits
  answer --actor app` (refused, id null), close of a dropped card (refused), link on an unknown id (refused, `id`
  null), a mixed call — `update` of a captured card with no `--route` and an empty `--title` — (refused). Assert the
  parsed JSON, the exit code, and that `reasons` equals the stderr lines without their `intake: ` prefix.
- new `test_since_renumber_maps_the_id_forward`, run outside a repo (no commit count; the renumber log's ledger key is
  then the unprefixed `harness/intake.jsonl`, as the existing `show` renumber test uses), items I12–I14 built with
  `write_ledger` events, and the `write_renumbers` helper moved from `Reading` up to `IntakeCase`: with renumbers
  I12→I13 (seq 5) and I13→I14 (seq 6): `link I12 --row r --since-renumber 4` links I14 and the JSON `id` is `I14`;
  `--since-renumber 5` from I13 links I14; `--since-renumber 6` from I12 links I12; no flag links I12; `close I12
  --since-renumber 4 --evidence x` closes I14. A ledger's entries for another ledger are ignored (one row).
- new `test_input_errors_print_no_json`: `--since-renumber -1` and `--since-renumber x` exit 2 with empty stdout.

Break check: a flipped class (a captured reason tagged refused) fails the not-yet rows; a dropped `NoChange` on close
fails the repeat-close row; mapping that ignores seq order fails the chained row.

## Premises

| Premise | Tree | Kind | Verdict | Evidence |
|---|---|---|---|---|
| `store_git.read_renumbers(lock_root, ledger_path)` exists and returns the ledger's entries in `seq` order | ai@board-card-link | tree | holds | `wigley-agents/tools/store-git/store_git.py` 965–971: filters on `entry["ledger"] == ledger_path`, sorted by `seq` |
| The README contract as committed in a80e2011b holds § Commands (Ids the app holds), § Output (The write's outcome) and § Exit codes | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/README.md` 123–170 (Ids the app holds), 268–300 (The write's outcome), 547–555 (Exit codes); 528fff9e1 changed only per-kind waits refusal lines and relay's `waits`, which are 02's |
| The README's outcome line keys and order: `version` 1, `outcome`, `ledger`, `id`, `events`, `reasons` | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/README.md` 275–278 example line |
| README `not-yet` covers captured, offered, and parked with a `--waits` kind; a mix of not-yet and other reasons is `refused`; input errors print no JSON | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/README.md` 280–291 |
| README: `unchanged` for a repeat update with no `--evidence` and a close of a `done` card; `dropped` close stays refused | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/README.md` 132–133 (update, close rows), 282–285 |
| `Refusal` and `NoChange` exception classes exist | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/intake` 126–131 |
| `NoChange` is raised today only by `link` and `unlink` | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/intake` 974, 986 |
| The captured not-yet lines come from `card_refusal` (link) and `update_card_refusals` (update without `--route`) | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/intake` 442–448, 963–968 |
| The offered not-yet lines come from `update_card_refusals` (`--state`/`--route`/`--waits`), `close_events` and `link_events` via `card_refusal` | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/intake` 449–456, 920–921, 964–968 |
| The parked-waits line comes from `parked_waits_refusals`, called from both `add_events` and `update_events` | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/intake` 459–463, 832, 905–906 |
| `with_amend_rule` appends the amend rule line to refusals | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/intake` 583–585 |
| A `Refusal` can be raised before the ledger is read, by "the lock" and by `resolved_ledger` | ai@board-card-link | tree | holds | Fixed in the task after the re-check, which found it false: `wigley-agents/tools/intake/intake` 210–225: `resolved_ledger` raises `InputError` (exit 2), never a `Refusal`, and runs outside `write()`; the pre-read `Refusal`s are `require_unchanged_tree` 228–242 (inside `write()`, before `ledger_text`) and the lock/not-free `NotRecorded` mapped in `commit_write` 683–684 |
| `run_write` holds the resolved folder name (`args.ledger` may be an alias) and its inner `write()` runs under the writer lock | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/intake` 699–718; `wigley-agents/tools/store-git/store_git.py` 304–313 (`write()` called inside `writer_lock(lock_root)`) |
| "not recorded" reaches `run_write` as a `Refusal` from `commit_write` | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/intake` 683–684 |
| Stderr renumber notes print from `commit_write` | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/intake` 685–686 |
| `renamed_entries` uses lock root `root` and key `clone_prefix(root)` + ledger + `intake.jsonl`; `clone_prefix` exists | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/intake` 1300–1315; `commit_write` passes `root` as `lock_root` 677–681 |
| `update_events` builds `changes` with `waits` as `waits_value` (the `{"kind","text"}` dict or null), and a captured card routed sets `state` | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/intake` 598–602, 868–880 |
| A repeat amend update can be found unchanged by comparing `covers`, `stage` and `test` "like any field" against the item's current value | ai@board-card-link | tree | holds | Fixed in the task after the re-check, which found it false: `wigley-agents/tools/intake/intake` 52 `UPDATE_FIELDS` and 341 `apply_change`: an update folds only `UPDATE_FIELDS` (holds `covers`, not `stage` or `test`), and `added_item` 327–334 stores no `stage`/`test`; the item never holds them, so `amend_fields` 592–595 `stage`/`test` never equal a current value and the repeat-amend test row would write. The task must fold `stage`/`test` into the item or compare them against the last amend event |
| The "needs at least one of" refusal exists for an update with no flag | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/intake` 897–901 |
| `close_events` refuses a closed item through `card_refusal`, and an empty `--evidence` through `empty_text_refusals` | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/intake` 919–926 |
| `add_actor_argument` exists, wired on `add`, `capture`, `update`, `close`; `link`/`unlink` built in one loop | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/intake` 1394, 1401, 1426, 1433, 1455–1465, 1530–1531 |
| `drop`, `reopen`, `pick`, `park` share `run_write` (so shared code must read `getattr(args, "json", False)`); `move`, `relay` have their own runners | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/intake` 1441, 1447, 1485, 1492; 726, 750 |
| Without `--json` a write prints `<id> <event>` lines | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/intake` 721–722 |
| `test_link_and_unlink` exists with a "link on a done item" subtest, on a git `repo_root` with `commit_count` | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/tests/test_intake.py` 1287–1312 (class `Cards`) |
| `Writing.test_refusals` sits near line 279, separate from `SessionWriting.test_refusals`, and its "close of a closed item" row uses a dropped card | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/tests/test_intake.py` 221, 279, 287; `SessionWriting` 1786 |
| `run_tool`, `write_ledger`, `repo_root`, `commit_count` are `IntakeCase` helpers | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/tests/test_intake.py` 131, 156, 160, 186 |
| `write_renumbers` lives on `Reading` and writes the log under `self.root` | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/tests/test_intake.py` 792–794 |
| The existing show renumber test uses the unprefixed `harness/intake.jsonl` key outside a repo | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/tests/test_intake.py` 807 |
| `relayed_card` builds an offered card for the offered rows | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/tests/test_intake.py` 214–218 |
| Done-when command `python3 -m unittest discover -s …/wigley-agents/tools/intake/tests` is the README's test command | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/README.md` 557–559 |
| Decisions: intake decides every write with typed outcomes; unchanged repeat writes; `--since-renumber` included | world | world | holds | form round `1797348358-0c58874d` questions 1 and 4 answered choice 1 by the user; `1797349114-aca3f4ff` notices 3, 4 and 8 carry no comment |
| 02 owns the per-kind waits shape, so 01 keeps `waits` single-valued | plan | sibling | holds | `plan.md` File Structure (intake 01 outcome, 02 per-kind waits); `02-intake-waits-per-kind.md` listed for per-kind waits |

## Proof

Commit ai 6ca3d0d84 · proof: diff read: --json, --since-renumber, NotYetLine, item_id on Refusal/NoChange present; py_compile and test parse pass; tests run at the test gate · concerns: test_json_outcome_line rows share one ledger in order; Refusal.outcome() with no lines would say not-yet (unreachable); JSON reasons are ASCII-escaped
