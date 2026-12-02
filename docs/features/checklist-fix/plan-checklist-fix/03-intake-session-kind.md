# 03 — intake: the `session` kind and `intake task`

Status: not started
Type: Task
Rung: hard · adds the `intake task` CLI and its JSON contract that 05, 06 and 07 consume
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files (ai):
- modify `wigley-agents/tools/intake/intake`
- test `wigley-agents/tools/intake/tests/test_intake.py`
- modify `wigley-agents/tools/intake/README.md`

Consumes: `commit_write(folder, root, message, write)`, `run_write(args, root, now, build_events)`,
`apply_event`, `load_items`, `LEDGER_KIND` in `wigley-agents/tools/intake/intake` (exist).

Produces (the CLI is the interface; every subcommand takes `--session <row>`, defaulting to `$WIGLEY_SESSION_ROW`,
and refuses with exit 2 when neither is set):
- `intake task add --session <row> --text <t> [--state pending|in progress] [--note <n>]` → prints the write line with
  the new id
- `intake task start <id>` (→ in progress) · `intake task done <id> [--note <n>]` · `intake task drop <id> --why <t>` ·
  `intake task reopen <id>` (done or dropped → pending) · `intake task note <id> --note <n>` ·
  `intake task reword <id> --text <t>`
- `intake task batch` — reads a JSON array of ops on stdin, each `{"op": "add"|"start"|"done"|"drop"|"reopen"|"note"|"reword", …the same fields}`,
  applied in order as one write; refuses the whole batch (exit 2, nothing written) when any op is refused
- `intake task show [--json]` — the table, or JSON:
  `{"version": 1, "ledger": "<row>", "kind": "session", "items": [{"id", "text", "state", "note", "updated"}]}`, items
  in id order, every state included; a ledger with no file yet prints the same shape with `"items": []`, exit 0
- `intake task path` — prints the ledger file's absolute path (whether or not it exists yet)
- The root: `INTAKE_SESSIONS_ROOT` env, default `~/.local/state/intake/sessions/`; file `<row>.jsonl`. Created on the
  first write.

Pinned values:
- Ids `T<n>`, next number, never reused.
- States `pending`, `in progress`, `done`, `dropped`. Open: `pending`, `in progress`.
- `note` is a string or null; `updated` UTC `YYYY-MM-DDTHH:MM:SSZ`.

Decisions (agreed with Intake Command Make):
- The session kind has its own item schema and events over the same event-line shape; `apply_event` branches on the
  ledger's kind. Domain ledgers, their commands and `show --json` v1 output stay byte-identical: the existing tests
  must pass unchanged.
- `commit_write` branches on kind: a session ledger is written under an exclusive file lock (`fcntl.flock` on the
  ledger file, with the existing `commit_wait_seconds` as the wait) and never touches git.
- `batch` exists for session ledgers only.
- `intake ledgers` keeps listing domain ledgers only (session ledgers are not managers' and would flood it).
- More than one state change may be legal from a state: `start` on `done` is refused (use `reopen`), `done` on
  `dropped` is refused, `drop` on `done` is refused.
- README: a new section "Session ledgers" (the root, the commands, the JSON, the lock, no git), and the `kind` line in
  Ledgers updated (`domain` and `session`).

GIVEN an empty root WHEN `intake task add --session r1 --text "Build"` runs THEN `r1.jsonl` exists and `show --json`
holds `T1` pending.
GIVEN `T1` done WHEN `start T1` runs THEN exit 2 and the ledger is unchanged.
GIVEN a batch `[add, start T1, done T9]` with no `T9` THEN exit 2 and nothing is written.
GIVEN neither `--session` nor `WIGLEY_SESSION_ROW` THEN exit 2.

Tests (`test_intake.py`, the existing style, root in a temp folder via `INTAKE_SESSIONS_ROOT`):
- one table over single commands → resulting `show --json` items (add, start, done with note, drop, reopen, note,
  reword)
- one table of refusals → exit 2 and file unchanged (the three illegal moves above, unknown id, empty text, no
  session)
- batch: all applied in order in one write; one refused op writes nothing
- `path` prints `<root>/<row>.jsonl`
- a domain ledger round trip after the change still matches the existing expected JSON (existing tests cover it;
  add nothing)

Done when: `python3 -m unittest discover -s wigley-agents/tools/intake/tests` passes in the `ai` worktree.

Commit: one commit in `ai` (made in the `ai` worktree; pushed at the run's close by `wigley-push`).

## Proof
