# 02 — Card fields and commands in intake

Status: done
Type: Task
Rung: deep · changes the ledger's event format and the version 2 JSON the app's board writer and Initiatives section read
Wave: 2 · Depends on: 01 (its Committing tests assert 01's local write: no sync before the write, the push after it; `show --json` calls 01's `read_renumbers`)
Plan: [plan.md](plan.md)

Files (ai):
- modify `wigley-agents/tools/intake/intake`
- test `wigley-agents/tools/intake/tests/test_intake.py`
- modify `wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_checks/sources.py` (`OPEN_STATES`, `fold_intake`)
- test `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_manager_checks_intake.py`

The intake README is written ahead (plan.md § Docs written ahead): it is the spec for every flag, refusal line and
output below, word for word, with two exceptions this task's Decisions settle against it: `origin.id` is the source
card id `<from>/I<n>` (the README says `I<n>`), and the item gains a `closed` field (the README names none). Task 13
fixes those README lines to the code.

Consumes:  the local write and background push of `store_git.write_and_commit` ← 01 (no call changes; the tests'
`isolated_env` sets `STORE_GIT_PUSH=foreground`) · `store_git.read_renumbers(lock_root, ledger_path)` ← 01
Produces (the command line is the contract; task 03's board writer and task 05's capture run these):
- `intake capture <ledger> --text <message> --source <ref> [--actor app]` → stdout `I<n> add`; an `add` event with
  `state: "captured"`, `route: null`, `request` the text trimmed (newlines kept)
- `intake link <ledger> <id> --row <rowId>` → `I<n> link`; `intake unlink <ledger> <id> --row <rowId>` → `I<n> unlink`;
  a link of a row already linked, or an unlink of a row not linked, writes nothing, prints nothing and exits 0
- `intake relay <from-ledger> <id> --to <domain> --words <text> [--source <ref>]` → `<from>/I<n> relay` then
  `<domain>/I<k> add`, both ledgers in one commit `intake relay: <from>/I<n> → <domain>/I<k>`
- `intake pick <ledger> <id> (--now|--backlog) --words <text> --source <ref>` → `I<n> pick`
- `intake park <ledger> <id> [--until reset] --why <text>` → `I<n> park`
- `intake add … [--waits <kind> [<text>]] [--actor app]`, `intake update <ledger> <id> --waits <kind> [<text>] --actor app`
  and `--waits none --actor app` (taken on a `captured` item too), `intake close <ledger> <id> --evidence <text> [--actor app]`
- the install card (D1): `intake add <ledger> --request <text> --title <title> --route follow-up --source <card id> --waits install <text> --actor app`
- `intake show <ledger> --json` and `intake due <ledger> --json` → `"version": 2`; each item holds the Items fields,
  `rows`, `until`, `origin` and `closed` included, then `open`, then `captured`; `closed` is the `at` of the `close`
  event that made the item `done` (the same time format as `updated`), null on every other item; `show --json` also carries a top-level
  `renamed` list, `[{"seq": n, "from": "I12", "to": "I13"}, …]` in `seq` order, `[]` for none (D6)
- `intake task start <id>`: every other `in progress` task gets a `state` event to `pending` with the note
  `paused: <id> started`, before the start's own event, in the same write
- in the script: `JSON_VERSION = 2` (domain `show` and `due`), `TASK_JSON_VERSION = 1` (`task show`),
  `LEDGERS_JSON_VERSION = 1` (`ledgers`); `CAPTURED = "captured"`, `OFFERED = "offered"`,
  `OPEN = ("new", "routed", "in progress", "offered")`, `WAITS_KINDS = ("answer", "review", "input", "install")`,
  `TOOL_WAITS = ("pick",)`, `ACTORS = ("app",)`, `UNTIL = ("reset",)`,
  `SETTABLE_STATES = ("new", "routed", "in progress", "parked")` (the `--state` choices of `add` and `update`)

Decisions:
- **States.** `captured` and `offered` join. `captured` is neither open nor closed: `show` without `--all` leaves it
  out, `--all` lists it, and the JSON lists it with `open: false, captured: true`. `offered` is open. Every other item
  reads `captured: false`. A v1 ledger loads unchanged: `rows` reads `[]`, `until` and `origin` null.
- **Event names.** Every event that makes an item stays `add` (`capture` and the relay's new card), so store-git's
  reconcile counts its id (`ledger_kind().creates` unchanged). New events: `link {row}`, `unlink {row}`,
  `pick {choice: "now"|"backlog", words, source}`, `park {why, until}`, `relay {to, words}`. `EVENTS` gains them.
  Any event may carry `actor: "app"` when the call passed `--actor app`; history prints it as a field.
- **Folding.** `link` appends the row to `rows` when absent; `unlink` removes it. `pick` sets `routed` (now) or
  `parked` with `until` null (backlog), and clears `waits`. `park` sets `parked`, `until` from the event, clears
  `waits`. `relay` sets `moved` with `moved_to` `<to>` (`<domain>/I<k>`), as a `move` event's fold does, and clears
  `waits` (D3: the source card points at the new card). Any event that leaves the item in a state other than `parked`
  sets `until` null; an `update --state parked` sets it null too. A `close` event sets `closed` to its `at`; a
  `reopen` sets it null; no other event changes it, so a `link` or `unlink` on a done card leaves `closed` as it was
  (each event still moves `updated`). A v1 ledger's done item reads the `at` of its last `close` event.
- **`--state` choices.** `add --state` and `update --state` take `SETTABLE_STATES`, as today: `offered` is set only
  by `relay`, and `captured` only by `capture`. `NOT_CLOSED = (*OPEN, "parked")` serves the refusals only.
- **Who writes `waits`.** `--waits` on `add` or `update` without `--actor app` is refused, exit 1:
  `--waits is the app's to write: the app sets and clears what a card waits on (--actor app)`. `--waits pick` is
  refused for every actor: `--waits pick is set by relay itself`. `update --waits` on an `offered` item is refused:
  `I<n> is offered: it waits on the user's pick; intake pick clears it`.
- **Which states each command takes** (a refusal names the state, as `state_refusal` does today, exit 1):

  | Command | Takes | Refusal for `captured` | Refusal for `offered` |
  |---|---|---|---|
  | `update` | not closed, `captured` | needs `--route`, unless the call is `--waits … --actor app` alone: `I<n> is captured: route it with --route` | `--state` or `--route`: `I<n> is offered: it leaves offered only through intake pick` |
  | `close` | not closed, `captured` | — | `I<n> is offered: it waits on the user's pick; intake pick or drop it` |
  | `drop` | not closed, `captured` | — | — |
  | `link` | `new`, `routed`, `in progress`, `parked` | `I<n> is captured: route it before a worker takes it` | `I<n> is offered: it waits on the user's pick; no worker takes it before` |
  | `unlink` | every state but `moved` | — | — |
  | `park` | `new`, `routed`, `in progress`, `parked` | `I<n> is captured: route it with --route park` | `I<n> is offered: intake pick --backlog parks it` |
  | `pick` | `offered` only | `pick takes only offered items` | — |
  | `relay` | `captured`, `new`, `routed`, `in progress`, `parked` | — | `I<n> is offered: it waits on the user's pick` |
  | `move` | not closed (as today) | `I<n> is captured: route it before moving it` | — |
  | `reopen` | as today | — | — |

- **`update` of a captured item** routes it: `--route` is required, and the item takes `--state` when given, else
  `routed`. Every other flag works as on an open item. The one exception (D5): `update <ledger> <id> --waits <kind>
  [<text>] --actor app`, or `--waits none --actor app`, with no other flag, sets or clears the waits and leaves the
  item `captured`. This is how the app marks a capture its route gate gave up on (`--waits input "Unrouted: …"`) and
  clears that mark.
- **`relay`.** It writes, in one write under the lock (the `run_move` pattern, `paths` both ledgers), a `relay` event in
  `<from>` and an `add` in `<domain>`: `request`, `title` and `received` from the source item; `source` from
  `--source`, else the source item's; `route: "relay"`; `owner` the target charter's `manager_session` (null when it
  names none); `state: "offered"`; `waits: {"kind": "pick", "text": null}`; `origin: {"ledger": <from folder>, "id":
  "<from folder>/I<n>", "words": <--words trimmed>}` (the source card id, qualified: Renumbers, below); `rows: []`; `corrects: null`. `--to` naming `<from>` is refused like `move`:
  `I<n> is already in <from>`. `--words` may hold newlines; empty is refused. `move` stays as it is: the manager's own
  hand-off of a misfiled item, with no pick. The relay sends no mail: the relaying manager sends the owner a
  `handoff` naming the new card id (manager rules, written ahead).
- **`pick`.** `--now` and `--backlog` are a required mutually exclusive argparse group (exit 2 for neither or both);
  `--words` and `--source` are required, non-empty. An origin's words are not checked against the pick's.
- **`park`.** `--why` is required, non-empty, one line. `--until` takes only `reset` (argparse choices, exit 2).
  `update --state parked` keeps working and writes `until: null`.
- **`link` and `unlink`.** `--row` is required, non-empty, one line. A write that would append no event raises a new
  `NoChange` exception from inside `write()`; `store_git` re-raises it after restoring nothing, and `run_write` catches
  it and exits 0 with no output and no commit.
- **`capture`.** `--text` and `--source` are required and non-empty. `title`, `owner`, `waits`, `corrects`: null.
  `received`: now.
- **Refusal order for `--waits`.** The `pick` check runs before `waits_refusals`, so `--waits pick --actor app` prints
  only `--waits pick is set by relay itself`.
- **`--actor`.** `add`, `update`, `close` and `capture` take `--actor` with choices `ACTORS`; the event records it.
- **Copies of the fold outside the tool.** The retro's `sources.py` `fold_intake` keeps its own fold of
  `intake.jsonl`. It follows this task: `OPEN_STATES` gains `offered`; `relay` sets `moved`, `pick` sets `routed`
  (`choice` now) or `parked` (backlog), `park` sets `parked`, `link` and `unlink` add and remove the row in `rows`, and
  `close` and `reopen` set and clear `closed`. A `captured` add stays not open. The handoff tool
  (`wigley-agents/tools/handoff/handoff`) reads `open` from `intake show --json`, so it needs no edit: an offered card
  is a relay that waits on the user's pick, and its Relays section listing it is true.
- **`move`** carries `rows`, `until` and `origin` into the new item (`MOVED_FIELDS` gains them).
- **Output.** The table's State cell reads `parked until reset` for a parked item whose `until` is `reset`. The count
  line is `<n> open, <n> parked, <n> closed, <n> captured`. The Route cell is empty for a captured item. `ledgers`'
  plain lines keep their shape; `offered` counts as open there.
- **JSON versions.** Only the domain item shape changes, so `show --json` and `due --json` go to 2 and `ledgers --json`
  and `task show --json` stay 1: the app's session task reader and ledger list read no new field.
- **`renamed` (D6).** A domain `show <ledger> --json` calls `store_git.read_renumbers(<lock root>, <the ledger file's
  path relative to the clone's top>)` and prints the result as the top-level `renamed` list, after `items`: each entry
  `{"seq", "from", "to"}`, the ids bare (`I12`), in `seq` order (the log's `at` and `ledger` fields are left out). A show
  removes nothing and changes nothing, so any number of shows print the same list: the app keeps the last `seq` it
  applied, not the tool. Plain `show`, `due --json` and `--all` without `--json` report none. A clone with no log
  prints `"renamed": []`. The ledger path: `git -C <root> rev-parse --show-prefix`, run with
  `store_git.GIT_TIMEOUT_SECONDS`, joined with `<ledger>/intake.jsonl`. When that git call fails, times out or the
  root is not in a git work tree, the path is `<ledger>/intake.jsonl` (relative to the root), and `renamed` is still
  read from the log with it.
- **`task start`.** The rule applies in `task_op_events` for `start` (single and batch): each task in `in progress`
  other than `<id>` gets `{"event": "state", "id": <it>, "state": "pending", "note": "paused: <id> started"}`, in id
  order, before the start's event. A start of a task already in progress writes nothing, as today, and pauses
  nothing. Each op still prints one line, naming the task the op started (`T4 start`): `task_events` prints
  `op["id"]` for every op that is not an `add`, not `op_events[0]["id"]`, which is now a paused task's id.
- **Renumbers.** A relay's `origin.id` is qualified, `<from>/I<n>`, as `relay.to` (`<domain>/I<k>`) is. store-git's
  `_renamed_id` rewrites a bare id only in the renumbered ledger's own file, and a qualified `<folder>/<old>` in every
  ledger. So a renumber of the source item rewrites `origin.id` to the new id, and a renumber of the target ledger's
  own `I<n>` leaves `origin.id` alone. A bare `origin.id` would be rewritten wrongly by the second case. No store-git
  change is needed. Readers take `origin.id` as a card id (`cardRefOf`, task 03).

GIVEN a captured item WHEN `show` runs without `--all` THEN it is not listed, and `show --json` lists it with `open: false` and `captured: true`
GIVEN a captured item WHEN `update --route worker` runs THEN it is `routed` and listed as open
GIVEN `update --waits answer "x"` without `--actor app` WHEN it runs THEN it exits 1 naming the app as the writer and writes nothing
GIVEN an item I3 in `managers` WHEN `relay managers I3 --to auri-engine --words "…"` runs THEN one commit holds both ledgers, stdout is `managers/I3 relay` then `auri-engine/I<k> add`, I3 is `moved` to `auri-engine/I<k>`, and the new card is `offered`, waits `pick`, owned by the auri-engine manager session, with `origin` set
GIVEN a captured item WHEN `update --waits input "Unrouted: x" --actor app` runs THEN it stays `captured` with those waits, and `--waits none --actor app` clears them
GIVEN a renumber `I12 → I13` logged for the `managers` ledger WHEN `show managers --json` runs twice THEN both print `"renamed": [{"seq": 1, "from": "I12", "to": "I13"}]`, and after a later `I13 → I14` the next show prints both entries in `seq` order
GIVEN an offered card WHEN `link` runs THEN it exits 1 and the card's `rows` stay empty
GIVEN an offered card WHEN `pick --backlog` runs THEN it is `parked` with no waits
GIVEN an open item WHEN `park --until reset` runs THEN it is `parked` with `until: "reset"`, and `reopen` clears `until`
GIVEN T1 in progress WHEN `task start T2` runs THEN T1 is `pending` with the note `paused: T2 started` and T2 is `in progress`

Tests (`test_intake.py`; `isolated_env` sets `STORE_GIT_PUSH=foreground`):
- existing cases updated to the new contract: every `--waits` call gains `--actor app`; version 1 assertions on
  `show --json` and `due --json` read 2; the count line gains `, 0 captured`; the item field lists gain `rows`,
  `until`, `origin`, `closed` and `captured`
- `Committing` moves to 01's local write: `test_commit` and `test_move_commits_both_ledgers_once` keep their
  assertions (the foreground push sends each commit); `test_write_reloads_the_tree_after_sync` and
  `test_write_refuses_a_folder_renamed_on_origin` become one case, `test_write_rechecks_the_tree_inside_the_lock`,
  whose tree changes between the tool's first resolve and its write, as a pusher's landing would change it: the
  test holds `store_git.writer_lock(root)` in-process, starts the tool with `subprocess.Popen`, waits 1 s for it to resolve and
  reach the lock, rewrites the charters
  as the old rows did, then lets go; the rows and their refusal lines stay as today (exit 2 naming the bad charter,
  exit 1 with `domain tree changed during the sync: …`), nothing written; `test_push_refused_keeps_the_commit` asserts the foreground
  `committed, not pushed:` line
- `test_capture_is_hidden_until_routed` — rows: (capture: table without it, `--all` with it, JSON `open` false and
  `captured` true); (capture then `update --route worker`: open, state `routed`); (capture then `close --evidence`:
  `done`); (capture then `update --note x` with no route: exit 1, the captured refusal); (capture then
  `update --waits input "Unrouted: x" --actor app`: still `captured`, waits set); (then `--waits none --actor app`:
  waits null); (capture then `update --waits input x --note y --actor app`: exit 1, the captured refusal)
- `test_waits_belongs_to_the_app` — rows: (`update --waits answer` without actor: exit 1, the line above);
  (with `--actor app`: set, event holds `actor`); (`--waits pick --actor app`: exit 1); (`add --waits install "Run the
  installer" --actor app`: set); (`update --waits none --actor app` on an offered card: exit 1)
- `test_state_rules_per_command` — one row per cell of the table above, exit code and stderr line
- `test_link_and_unlink` — rows: (link r1: `rows` `["r1"]`); (link r1 again: exit 0, no output, commit count
  unchanged); (link r2: `["r1", "r2"]`); (unlink r1: `["r2"]`); (unlink r9: exit 0, no output); (link on a done item:
  exit 1)
- `test_relay_makes_an_offered_card_in_the_owner_ledger` — the GIVEN above (the two stdout lines, the source's
  `moved` state and `moved_to`), plus the target JSON item's exact `origin`, `owner`, `route`, `waits`, `rows`; and
  rows for `--to` the same folder by alias (exit 1) and an offered source (exit 1)
- `test_show_json_reports_renames_by_seq` — rows: (a `.renumbered.jsonl` line for this ledger: two `show --json` runs
  both print `renamed` `[{"seq": 1, "from": "I12", "to": "I13"}]`, the line kept); (a second line `I13 → I14`: both
  entries, in `seq` order); (a line for another ledger: `[]`); (no log: `[]`); (the writer lock held by the test
  in-process: the same list, no wait); (plain `show` and `due --json`: the line kept). The test root is not a git
  work tree, so these rows write the log's `ledger` as `<ledger>/intake.jsonl`; one more row makes the root's parent a
  git work tree and writes `<root folder name>/<ledger>/intake.jsonl`, and the show reports that entry
- `test_pick` — rows: (`--now`: `routed`, waits null); (`--backlog`: `parked`, `until` null); (neither flag: exit 2);
  (on a routed item: exit 1)
- `test_park_until_reset` — rows: (`park --until reset`: `parked`, `until` `reset`, State cell `parked until reset`);
  (`park` alone: `until` null); (`update --state in progress` after: `until` null); (`--until later`: exit 2);
  (`park --until reset`, then `reopen`: `until` null); (`park --why ""`: exit 1, nothing written)
- `test_capture_refuses_blank` — rows: (`--text "  a\n  b  "`: `request` `a\n  b`, newlines kept); (`--text ""`: exit
  1); (`--text "x" --source ""`: exit 1)
- `test_relay_words_and_waits` — rows: (`--words ""`: exit 1, nothing written); (a source card waiting `answer`
  relayed: the source's `waits` is null)
- `test_settable_states` — rows: (`add --state offered`: exit 2); (`update --state offered` on a routed item: exit 2);
  (`add --state captured`: exit 2)
- `test_closed_time` — rows: (`close`: `closed` equals the close event's `at`); (then `link` and `unlink` on it:
  `closed` unchanged, `updated` moved); (then `reopen`: `closed` null); (a routed item: `closed` null)
- `test_waits_refusal_order` — `update --waits pick x --actor app`: exit 1, stderr is exactly
  `--waits pick is set by relay itself`
- `test_relay_origin_follows_renumbers` — rows, each on hand-written ledger lines merged through store-git's
  reconcile: (the source ledger renumbers `I3 → I5`: the offered card's `origin.id` reads `managers/I5`); (the target
  ledger renumbers its own `I3 → I5`: `origin.id` stays `managers/I3`)
- `test_move_carries_card_fields` — `rows`, `until`, `origin` arrive on the new item
- `test_task_start_pauses_the_running_task` (SessionWriting) — rows: (T1 in progress, start T2: T1 pending with the
  note, T2 in progress, stdout exactly `T2 start`); (start T2 while T2 already in progress: no event); (batch
  `start T1`, `start T2`: T1 ends pending, T2 in progress, stdout exactly `T1 start` then `T2 start`)
- `test_v1_ledger_loads` — a ledger written before this task (no `rows`, `until`, `origin`) reads `[]`, null, null
- `test_manager_checks_intake.py` (retro): `fold_intake` rows: an offered add is open; a `relay` event leaves the
  source `moved`, not open; `pick` now → `routed`, backlog → `parked`; `park` → `parked`; `link` then `unlink` →
  `rows` `[]`; a captured add is not open

Done when: `python3 -m unittest discover -s wigley-agents/tools/intake/tests` passes with 01 in the tree;
`python3 -m unittest discover -s wigley-ai-marketplace/plugins/wigley/scripts/retro/tests` passes; every refusal
line in the README's § Commands matches the script; the app reading version 2 is task 03's, and its live check is
task 14's.

Commit: one commit for the group, `intake: card fields, capture, link, relay, pick, park, app-only waits, JSON version 2 with renames`.

## Proof

Commit ai 962b96900 · proof: diff read: capture, link, unlink, relay, pick, park, the --actor app rule, install waits, JSON_VERSION 2 with captured and renamed, the task-start pause and every named constant present in intake; intake and sources.py py_compile clean · concerns: README lacks install, bare origin.id and closed (13 owns); test_closed_time hand-writes a link line after close; in-lock recheck test waits a fixed 1 s; nothing in the retro reads a relay event's to; history prints [] as a captured item's route; relayed-to evidence line follows the README not the task; clone_prefix uses store_git.GIT_TIMEOUT_SECONDS; show --json leaves moved items out; test_relay_origin_follows_renumbers relies on 01's fetch-before-push
