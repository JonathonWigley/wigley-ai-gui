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

**Outcome classes on refusals.** `Refusal` gains a class: `not-yet` when every reason it carries is one the card's
state can outgrow, else `refused`. The not-yet reasons, all produced today by `card_refusal`, `update_card_refusals`
and `parked_waits_refusals`: the card is `captured` (update without `--route`, `link`), the card is `offered` (`update
--state/--route/--waits`, `close`, `link`), and a `--waits` kind on a card that is or would end `parked`. Tag those
raise sites; every other reason (unknown id, closed, `moved`, text and flag refusals) is `refused`. A call whose
reasons mix both classes is `refused`.

**Unchanged writes.** `NoChange` gains the id it was raised for, so the outcome line can name it.

- `update_events`: after building `changes`, when the call carries no `--evidence` and every key of `changes` already
  equals the item's current value (`waits` compared as the event would write it: the `{"kind","text"}` dict or null),
  raise `NoChange`. An amend update compares `covers`, `stage` and `test` like any field. A route update of a captured
  card always writes (it changes `state`).
- `close_events`: a `done` item raises `NoChange` before the closed-state refusal; `dropped` and `moved` stay refusals.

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
- `not-yet` / `refused`: where a `Refusal` from the write's builders or `commit_write` ("not recorded" is `refused`)
  reaches `main`; stdout gets the line, stderr still gets each `intake: <line>`, exit 1. `id` is the mapped id when it
  names an item, else null.
- Input errors (exit 2) print no JSON. Stderr renumber notes print as today.
- Without `--json`, every output stays byte-for-byte as today.

Add `--json` and `--since-renumber` through one helper beside `add_actor_argument`, wired on the six subcommands
(`--since-renumber` on the four that take an id).

## Tests

Add rows to the existing tests that own each rule, and one new test per new rule, all through `run_tool` against a git
`repo_root` where a commit count is asserted:

- `test_link_and_unlink` → rename to `test_unchanged_writes_print_and_commit_nothing` with rows: link again, unlink
  absent, update with the same `--state`, update with the same `--waits` kind and text, update `--waits none` on a card
  with none, close of a `done` card. Each: exit 0, empty stdout, no new commit. The repeat-close row asserts the
  evidence list is unchanged.
- `test_refusals`: the `close of a closed item` row now covers only `dropped`; keep its line.
- new `test_json_outcome_line`: a table over `(call, outcome, exit, id, events)`: capture (written, new id, `["add"]`),
  link (written), link again (unchanged, `[]`), update same state (unchanged), link on a captured card (not-yet, 1),
  update `--waits review --actor app` on an offered card (not-yet), update `--waits review --actor app` on a parked card
  (not-yet), close of a dropped card (refused), link on an unknown id (refused, `id` null), a mixed call — `update` of a
  captured card with no `--route` and an empty `--title` — (refused). Assert the parsed JSON, the exit code, and that
  `reasons` equals the stderr lines without their `intake: ` prefix.
- new `test_since_renumber_maps_the_id_forward`: with `write_renumbers` holding I12→I13 (seq 5) and I13→I14 (seq 6),
  and items I12 (origin's), I13, I14: `link I12 --row r --since-renumber 4` links I14 and the JSON `id` is `I14`;
  `--since-renumber 5` from I13 links I14; `--since-renumber 6` from I12 links I12; no flag links I12. A ledger's
  entries for another ledger are ignored (one row).
- new `test_input_errors_print_no_json`: `--since-renumber -1` and `--since-renumber x` exit 2 with empty stdout.

Break check: a flipped class (a captured reason tagged refused) fails the not-yet rows; a dropped `NoChange` on close
fails the repeat-close row; mapping that ignores seq order fails the chained row.

## Premises

## Proof
