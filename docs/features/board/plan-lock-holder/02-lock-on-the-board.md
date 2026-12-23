# 02 — The lock on the board

Status: done
Type: Task
Rung: hard · adds the `BoardLock` contract and an async read whose failure and stop paths the feed must hold
Wave: 2 · Depends on: 01
Plan: [plan.md](plan.md)

Files (wigley-ai-gui):
- modify `src/plugins/board/contract.ts`
- modify `src/plugins/board/manifest.ts`
- create `src/plugins/board/main/lock-reads.ts`
- modify `src/plugins/board/main/board-feed.ts`
- modify `src/plugins/board/main/board-tools.ts`
- modify `src/plugins/board/main/start.ts`
- modify `CHANGELOG.md`
- test `src/plugins/board/main/lock-reads.test.ts`
- test `src/plugins/board/main/board-feed.test.ts`
- test `src/plugins/board/main/board-tools.test.ts`
- test `src/plugins/board/main/start.test.ts`

Trees:     wigley-ai-gui@lock-holder-board · ai@lock-holder-command
Consumes:  `decision lock-holder` ← 01
Produces:  `BoardLock` in `src/plugins/board/contract.ts`, and `locks(): readonly BoardLock[]` on `BoardMainExports`: every lock held as of the last read; it never waits

```ts
// A lock a live process holds. `resource` is its name as the board prints it; `holderRowId` the live session that
// holds it, null for none; `holder` that session's title, else `an ended session` or `a session outside the app`;
// `owner` the agent session id, null when unknown; `since` epoch ms.
export interface BoardLock {
  readonly resource: string;
  readonly holderRowId: string | null;
  readonly holder: string;
  readonly owner: string | null;
  readonly since: number | null;
  readonly pid: number | null;
  readonly command: string | null;
}
```

Decisions:
- `docs/features/board/design.md` § Locks is the behaviour.
- `lock-reads.ts` resolves `decision` with `processes.resolveProgram`, runs it with the arg `lock-holder` and a timeout of 5,000 ms, and parses stdout. Calls that overlap share one run. The plugin's stop kills a running read, so it does not wait for the timeout.
- No program or empty stdout: no lock, nothing logged. A failed run, a non-zero exit, a timeout, or JSON that is not an object with a string `owner`: no lock, one log line per distinct text. A read never rejects.
- `owner` `unknown` becomes null. A `since` or `pid` that does not parse becomes null.
- The resource name is `ledger writer lock`.
- The feed starts the lock read inside `refresh`, in the same `Promise.all` as the claims read, and keeps the last record. `locks()` maps the record to a `BoardLock` when it is called, against the tracked rows: the record's `row` when that row is tracked, else the tracked row whose `hostSessionId` equals `owner`, else null. With no match, `holder` is `an ended session` when the record has a `row`, and `a session outside the app` when it has none.
- `boardText` takes the locks. The top lines come first, then a blank line, then the rows or the `No live sessions` text.
- Top line: `Ledger writer lock: held by "<title>" for <time>, running <command>`. With no `holderRowId` the holder has no quotes, and ` (session <owner>)` follows it when `owner` is not null. A null `since` drops ` for <time>`. A null `command` drops `, running <command>`. The command prints in backticks.
- Row line, after the claims: `  holds the ledger writer lock for <time>, running <command>`, with the same drops.
- `<time>` is in whole units: seconds under a minute (`12 s`), minutes under an hour (`3 min`), then `2 h 5 min`. A `since` after now reads `0 s`. Search `src/shared` for a formatter that prints this before writing one.
- The `read_board` description names the ledger writer lock's holder. The drive action `read` keeps its result. A new drive action `locks` refreshes and returns `feed.locks()`.
- The comment in `manifest.ts` names the lock read.
- `CHANGELOG.md` § Unreleased, `### Added`: `read_board` shows which session holds the ledger writer lock, for how long, and the command it runs.

GIVEN a record whose row is a live session WHEN `read_board` runs THEN the top line names its title and its row carries the lock line
GIVEN a record with no row and an owner that no live session has WHEN `read_board` runs THEN the top line reads `a session outside the app (session <owner>)` and no row carries a lock line
GIVEN a board narrowed to a project that the holder is not in, or a board with no session, WHEN `read_board` runs THEN the top line still shows
GIVEN a held lock whose next read finds none WHEN `read_board` runs again THEN no lock line shows

Tests:
- `lock-reads.test.ts`: a table of run results to the parsed record or null, with whether a line is logged; two overlapping reads make one run; the stop kills a running read.
- `board-feed.test.ts`: a table of records to `holderRowId` and `holder` (row match, owner match, ended row, outside); a refresh that finds no lock clears the last one.
- `board-tools.test.ts`: rows added to the `read_board` tests for the GIVEN lines above, the three time units and the null drops.
- `start.test.ts`: one test that a scripted `decision lock-holder` run reaches the exported `locks()`.

Done when: `npm run typecheck`, `npm run lint` and the board plugin's tests pass in the worktree.
Commit:    one commit for the group

## Proof

Commit 2d49b750c (app) · proof: diff read; typecheck and lint pass; 211 board tests pass · concerns: read_board waits up to 5 s on a hung decision; a command holding a backtick prints unescaped
