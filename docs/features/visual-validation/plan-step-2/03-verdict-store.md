# 03 — Verdict store

Status: done
Type: Task
Rung: hard · adds the `LookVerdicts` store and `MAX_SEND_BACKS` that 05 and 06 consume
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:
- create `src/plugins/forms/main/look-verdicts.ts`
- test `src/plugins/forms/main/look-verdicts.test.ts`

Consumes: `Files` (`src/contracts/files.ts`: `read`, `append`), `isMissingFile` (same file), `createSerialQueue`
(`src/shared/serial-queue.ts`), `createMemoryFiles` (`src/shared/memory-files.ts`) for the test — all in the tree.

Produces (all in `src/plugins/forms/main/look-verdicts.ts`):
- `export const MAX_SEND_BACKS = 2;`
- `export interface LookVerdictLine { at: number; round: string; worker: string; worker_row: string; look: string; verdict: 'pass' | 'fail'; regions: string; action: 'pass' | 'send_back'; }`
- `export interface LookVerdicts { appendVerdicts(lines: readonly LookVerdictLine[]): Promise<void>; sendBacksOf(workerRow: string, look: string): Promise<number>; }`
- `export function createLookVerdicts(deps: { files: Pick<Files, 'read' | 'append'>; path: string }): LookVerdicts`

Decisions:
- **The path comes in as a dependency**, as `createFolderFormStore` takes its `dir`: 05 builds it in `start.ts` as
  `services.paths.join(services.homeDir, LOOK_VERDICTS_FILE)` (the constant 01 adds to `contract.ts`). This module
  imports neither, so it runs in wave 1 beside 01.
- **One writer.** Only this module writes the store; nothing else in the app reads it.
- **Line shape** as plan.md pins: one JSON object per line, keys in the order `at`, `round`, `worker`, `worker_row`,
  `look`, `verdict`, `regions`, `action`, each line `JSON.stringify` of an object built in that order, ending `\n`.
  `appendVerdicts` writes every line of one call in one `files.append`; an empty list writes nothing and resolves.
- **Order.** Appends and reads run through one `createSerialQueue`, so two calls' lines never interleave and a
  `sendBacksOf` started after an append sees its lines. A failed append rejects with the files error; the queue goes on.
- **Reading.** `sendBacksOf` reads the whole file. A missing file (`isMissingFile`) counts 0; any other read failure
  rejects with the error. Each line is parsed alone: a blank line, a line that is not JSON, or one that is not an object
  is skipped. A line counts when `worker_row === workerRow`, `look === look`, `verdict === 'fail'` and its `action` is
  `'send_back'`; a line with no `action` reads as `pass` (step 1's lines), so it never counts. Values are compared as
  strings exactly as stored.
- **The count is capped.** `sendBacksOf` returns `Math.min(count, MAX_SEND_BACKS)`. A form with two failing looks, one
  at the cap and one below it, goes back whole (05), so the spent look gains a third `send_back` line. The cap keeps
  its count at 2 everywhere: 05's guard and `used`, and 06's `Looks:` line.
- **A line that is valid JSON but not an object** (`null`, `[1]`, `"x"`, `3`) is skipped like a line that is not JSON.
  Check the parsed value is a non-null, non-array object before any property read.
- **The cap's value** lives here as `MAX_SEND_BACKS`; 05's guard and texts and 06's hand-off line read it.

GIVEN an empty store WHEN `sendBacksOf('row-1', 'Shop popup')` runs THEN it resolves 0
GIVEN lines for row-1 "Shop popup": a fail with action `send_back`, a fail with no action, a pass with action `pass`,
and a fail `send_back` for row-2 WHEN `sendBacksOf('row-1', 'Shop popup')` runs THEN it resolves 1
GIVEN two `appendVerdicts` calls not awaited in turn WHEN both settle THEN the file holds the first call's lines, then
the second's, each line whole

Tests (`look-verdicts.test.ts`, over `createMemoryFiles`):
- `appendVerdicts_WritesOneJsonLinePerVerdict` — the file text equals the expected lines exactly, keys in the pinned
  order, one trailing newline each; an empty list leaves no file.
- `sendBacksOf_CountsOnlySendBackFails: $case` — table: missing file → 0; another row's line; another look's line; a
  fail with no `action`; a fail with `action: 'pass'`; a pass with `action: 'send_back'`; a line that is not JSON, a
  `null` line, a `[1]` line and a blank line between two counted lines → 2; three counted lines → 2 (the cap).
- `appendVerdicts_TwoCallsUnawaited_KeepCallOrder` — the second call's lines follow the first's.
- `sendBacksOf_StartedAfterAppend_SeesTheLines` — start `appendVerdicts` with one counted line, then start
  `sendBacksOf` without awaiting the append: it resolves 1.
- `appendVerdicts_Rejects_NextCallStillWrites` — a files double whose first `append` rejects: that call rejects with
  the error; a second `appendVerdicts` writes its lines, and a later `sendBacksOf` counts them.
- `sendBacksOf_ReadFails_Rejects` — a files fake whose `read` rejects with a non-missing error: the promise rejects
  with that error.

Done when: `npm run typecheck` passes; `npm test -- src/plugins/forms/main/look-verdicts.test.ts` passes. Live checks:
none here; task 09 (Final verification) runs them.

Commit: one commit for the group.

## Proof

Commit 1f5691dc6 · proof: diff read: every Produces present; wave 1 typecheck passed; tests at the gate · concerns: none
