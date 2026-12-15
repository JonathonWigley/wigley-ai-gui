# 01 — intake: write outcomes, unchanged writes and renumbered ids

Status: not started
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
`Refusal` raised before the ledger is read (the lock, `resolved_ledger`) carries null.

**Unchanged writes.** `NoChange` is raised only when no refusal fires: refusals keep winning.

- `update_events`: after every refusal check, at the final return, with `changes` non-empty: when the call carries no
  `--evidence` and every key of `changes` already equals the item's current value (`waits` compared as the event would
  write it: the `{"kind","text"}` dict or null), raise `NoChange`. An amend update compares `covers`, `stage` and
  `test` like any field. A route update of a captured card always writes (it changes `state`). An update with no flag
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

## Proof
