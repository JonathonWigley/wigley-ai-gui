# 03 — intake: the `session` kind and `intake task`

Status: done
Type: Task
Rung: deep · adds a cross-process locked writer and the `intake task` CLI and JSON contract that 05, 06 and 07
consume, read by the app's watcher while writes are in flight
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files (ai):
- modify `wigley-agents/tools/intake/intake`
- test `wigley-agents/tools/intake/tests/test_intake.py`
- modify `wigley-agents/tools/intake/README.md`

Consumes: `commit_write(folder, root, message, write)`, `run_write(args, root, now, build_events)`,
`apply_event`, `load_items`, `LEDGER_KIND`, `commit_wait_seconds`, `InputError`, `Refusal` in
`wigley-agents/tools/intake/intake` (exist).

Produces (the CLI is the interface; every subcommand takes `--session <row>`, defaulting to `$WIGLEY_SESSION_ROW`,
and refuses with exit 2 when neither is set, or when the row is empty, `.`, `..`, or holds a path separator):
- `intake task add --session <row> --text <t> [--state pending|in progress] [--note <n>]` → prints the write line with
  the new id
- `intake task start <id>` · `intake task done <id> [--note <n>]` · `intake task drop <id> --why <t>` ·
  `intake task reopen <id>` · `intake task note <id> --note <n>` · `intake task reword <id> --text <t>`
- `intake task batch` — reads a JSON array of ops on stdin, each
  `{"op": "add"|"start"|"done"|"drop"|"reopen"|"note"|"reword", "id"?, "text"?, "state"?, "note"?, "why"?}` (the
  fields the matching command's flags take; `id` names an existing item or one an earlier `add` in the same batch
  made), applied in order as one write. It prints one line per op in order, `<id> <op>`, so the agent learns the new
  ids. It refuses the whole batch (exit 2, nothing written) when any op is refused, and on malformed JSON, a
  non-array, an unknown `op` or a missing required field.
- `intake task show [--json]` — the table, or JSON:
  `{"version": 1, "ledger": "<row>", "kind": "session", "items": [{"id", "text", "state", "note", "updated"}]}`, items
  in id order, every state included; a ledger with no file yet prints the same shape with `"items": []`, exit 0
- `intake task path` — prints the ledger file's absolute path on one line, whether or not the file exists yet
- The root: `INTAKE_SESSIONS_ROOT` env, default `~/.local/state/intake/sessions/`; file `<row>.jsonl`. `path`, `show`
  and every write create the root folder when missing (idempotent), so 07 can watch the folder before the first
  write; the file appears on the first write.

Pinned values:
- Ids `T<n>`, next number, never reused.
- States `pending`, `in progress`, `done`, `dropped`. Open: `pending`, `in progress`.
- `note` is a string or null; `updated` UTC `YYYY-MM-DDTHH:MM:SSZ`.
- One `note` per item, replaced by the last writer: `add --note`, `done --note`, `note --note`, and `drop --why`
  (which writes `note`). A command with no note flag leaves the note as it is.
- Session events (one JSON object per line, the domain line shape): `add{id,text,state,note,at}`,
  `state{id,state,note?,at}`, `note{id,note,at}`, `reword{id,text,at}`.
- Transitions (every cell not listed is refused):

  | Command | From | To |
  |---|---|---|
  | `start` | pending | in progress |
  | `start` | in progress | in progress (no-op, exit 0) |
  | `done` | pending, in progress | done |
  | `drop` | pending, in progress | dropped |
  | `reopen` | done, dropped | pending |
  | `note`, `reword` | any | same state |

- Exit codes: every session-command refusal (an illegal move, an unknown id, empty text, a bad row, a rejected batch)
  raises `InputError`, exit 2. A lock timeout raises `Refusal("not recorded: ledger is locked")`, exit 1.

Decisions (agreed with Intake Command Make):
- The session kind has its own item schema and events over the same event-line shape. `apply_event` and `load_items`
  take the ledger kind as a parameter and branch on it; a session ledger's `where` text is built from its own file
  name, not the `LEDGER` constant. Domain ledgers, their commands and `show --json` v1 output stay byte-identical:
  the existing tests must pass unchanged.
- `commit_write` branches on kind: a session ledger never touches git. Its write locks a sibling `<root>/<row>.lock`
  (opened `a`) with `fcntl.flock(LOCK_EX | LOCK_NB)`, polled until `commit_wait_seconds()` elapses (flock has no
  timeout of its own; `store_git.writer_lock` is not reused), and does the whole read-modify-append inside the lock.
  `show` and `path` take no lock; `show` reads with `skip_unterminated=True`, as `read_items` does, so a partial last
  line from an append in flight is skipped. `.lock` files are never listed or read as ledgers.
- `batch` exists for session ledgers only.
- `intake ledgers` keeps listing domain ledgers only (session ledgers are not managers' and would flood it).
- README: a new section "Session ledgers" (the root, the commands, the JSON, the transitions, the lock, no git), and
  the `kind` line in Ledgers updated (`domain` and `session`).

GIVEN an empty root WHEN `intake task add --session r1 --text "Build"` runs THEN `r1.jsonl` exists and `show --json`
holds `T1` pending.
GIVEN `T1` done WHEN `start T1` runs THEN exit 2 and the ledger is unchanged.
GIVEN a batch `[add, start T1, done T9]` with no `T9` THEN exit 2 and nothing is written.
GIVEN neither `--session` nor `WIGLEY_SESSION_ROW` THEN exit 2.
GIVEN another process holds the lock and `INTAKE_COMMIT_WAIT=0` THEN a write exits 1 and the ledger is unchanged.

Tests (`test_intake.py`, the existing style, root in a temp folder via `INTAKE_SESSIONS_ROOT`):
- one table over single commands → resulting `show --json` items: each allowed cell of the transitions table, done
  with a note, drop with why, note replacing, a command with no note flag keeping the note, reword
- one table of refusals → exit 2 and file unchanged: each refused transition cell, unknown id, empty text, no
  session, each bad row form
- batch: all applied in order in one write, with its stdout lines; one refused op writes nothing; malformed JSON,
  non-array, unknown op and a missing field each exit 2
- the lock: the test holds `flock` on `<row>.lock` and runs a write with `INTAKE_COMMIT_WAIT=0` → exit 1, file
  unchanged
- `path` prints `<root>/<row>.jsonl` and creates the root; `show --json` with no root and with no file both print
  `items: []`, exit 0
- a domain ledger round trip after the change still matches the existing expected JSON (existing tests cover it;
  add nothing)

Done when: `python3 -m unittest discover -s wigley-agents/tools/intake/tests` passes in the `ai` worktree.

Commit: one commit in `ai` (made in the `ai` worktree; pushed at the run's close by `wigley-push`).

## Proof

Commit 6b4b9aa83 (ai) · proof: diff read: every intake task subcommand, sessions root, <row>.lock flock, show --json shape present; both files parse · concerns: a concurrent show can see part of a batch; a crashed partial append blocks later writes until fixed by hand; lock test assumes BlockingIOError on macOS; NUL in row unguarded
