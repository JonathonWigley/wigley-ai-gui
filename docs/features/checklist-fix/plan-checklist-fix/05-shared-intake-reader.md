# 05 — Shared intake reader

Status: not started
Type: Task
Rung: hard · adds the shared `src/shared/intake` layer and the `intake` program that 07 consumes
Wave: 2 · Depends on: 03
Plan: [plan.md](plan.md)

Files (wigley-ai-gui):
- create `src/shared/intake/session-tasks.ts`
- test `src/shared/intake/session-tasks.test.ts`
- modify `src/contracts/platform.ts`
- modify `src/shared/platform.ts`
- test `src/shared/platform.test.ts`
- modify `src/shared/program-lookup.ts`
- modify `src/main/main.ts` (only if the program switch there needs the new name)
- modify `scripts/check-layers.mts`
- modify `src/plugins/managers/main/intake-state.ts` and `src/plugins/managers/main/initiatives-watch.ts` only when
  they exist on the branch (see Decisions)

Consumes: `intake task show --session <row> --json` and `intake task path --session <row>` ← 03 (the JSON in
plan.md § Shared names).

Produces:
- `export interface SessionTask { id: string; text: string; state: 'pending' | 'in progress' | 'done' | 'dropped'; note: string | null; updated: string }` in `src/shared/intake/session-tasks.ts`
- `export type IntakeRun = (args: readonly string[]) => Promise<{ code: number; stdout: string; stderr: string }>` in the same file
- `export function parseSessionTasks(json: string): SessionTask[]` — throws on a `version` other than 1, a `kind`
  other than `session`, or a malformed item, naming the field
- `export async function readSessionTasks(run: IntakeRun, rowId: string): Promise<SessionTask[]>` — runs
  `task show --session <rowId> --json`; a missing ledger is `[]` (03's `show` prints an empty `items` list for it)
- `export async function sessionLedgerPath(run: IntakeRun, rowId: string): Promise<string>` — runs `task path`
- `PlatformPrograms.intake: readonly ProgramCandidate[]` in `src/contracts/platform.ts`, with its candidates in
  `src/shared/platform.ts` (the bare command `intake`, found on `PATH` the way the other programs are)

Decisions:
- The module is pure apart from the injected `run`: the caller (workflow main in 07) builds `run` from the platform's
  process runner with `PlatformPrograms.intake`. Follow how `python` is looked up and run: its candidates in
  `src/shared/platform.ts` (~lines 22 and 52), its not-found text in `src/shared/program-lookup.ts` (~line 33, add
  `intake: 'intake was not found on PATH'`), and its resolution in `src/main/main.ts` (~line 508; `intake` takes no
  setting).
- `check-layers.mts`: `src/shared/intake` is allowed in every plugin root, `main/` and `page/`, written beside the
  `src/shared/paths` and `src/shared/followups` entries.
- **Managers Gaps Plan's reader.** If `src/plugins/managers/main/intake-state.ts` exists on the branch when this task
  runs, lift its runner and its `readLedgers` / `readLedgerShow` parsers into `src/shared/intake/` (a second file,
  `ledgers.ts`, unchanged in behaviour), point managers at them, and drop managers' `PlatformPrograms.intake` if it
  added its own (one entry). If it does not exist, write only the session module; Managers Gaps rebases onto it
  (clash rule: whoever lands second rebases).
- Boundary: no path under the user's home is named in `src/`; the CLI owns the default root.

GIVEN the JSON 03 prints for two items WHEN parsed THEN two `SessionTask`s in order with their notes.
GIVEN `"kind": "domain"` THEN `parseSessionTasks` throws naming `kind`.
GIVEN `run` exits 2 THEN `readSessionTasks` rejects with the stderr text.

Tests (`session-tasks.test.ts`): one table for `parseSessionTasks` (good, empty, wrong version, wrong kind, item
missing `state`, unknown state); `readSessionTasks` and `sessionLedgerPath` against a fake `run` built in the test
(the argument list, a non-zero exit). `platform.test.ts`: a row for the `intake` candidate if the file tables the
programs.

Done when: `npm test` passes the files above; `npm run lint` passes.

Commit: one commit.

## Proof
