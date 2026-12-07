# 01 — Batch time

Status: done
Type: Task
Rung: hard · adds the BatchState contract 03 consumes, with schedule edge cases
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     create `src/plugins/auto-retro/main/batch-time.ts` · test `src/plugins/auto-retro/main/batch-time.test.ts`
Consumes:  `nextOccurrence(schedule, after)` and `latestOccurrence(schedule, after, notAfter)` from `src/plugins/scheduling/schedule.ts` · `ScheduledTaskView` from `src/plugins/scheduling/contract.ts` (all in the tree)
Produces:  in `src/plugins/auto-retro/main/batch-time.ts`:
           `export type BatchState = { kind: 'held'; reason: string; served: number | null } | { kind: 'waits'; at: number; served: number } | { kind: 'due'; occurrence: number; served: number }`
           `export function retroTaskWord(command: string): string` — the command's text up to its first whitespace
           `export function findRetroTask(tasks: readonly ScheduledTaskView[], command: string): ScheduledTaskView | null`
           `export function batchState(input: { task: ScheduledTaskView | null; command: string; served: number | null; leadMs: number; now: number }): BatchState`

Decisions:
- `retroTaskWord` gives the task word (`/wigley:retro` for `/wigley:retro auto {sessions} --request {request}`); `findRetroTask` and the held reason both use it, so the word has one derivation. A task matches when its `task.prompt.trim()` equals the word. Of several matches, an unpaused one wins over a paused one, then the smallest `nextRun` (null last), then the lowest `task.id`: design.md § The batch's "soonest next run", read from the view's own `nextRun`, so the function stays pure with no `now`. Demo tasks (`DEMO_TASK_IDS` in scheduling's contract) never match.
- Every returned state carries `served`, the value 03 persists in `queue.json`.
- `batchState`, in order:
  1. `task === null` → `{ kind: 'held', reason: 'no scheduled task runs <word>', served }`, `<word>` the command's first word, `served` passed through unchanged.
  2. `served` is null → it starts at `latestOccurrence(schedule, now - 31 days, now + leadMs)`; when that is null, at `now`. This runs before the pause check, so a task already paused when the queue first finds it starts `served` too, and its held items run at once on resume (the user's word: held while paused, analyzed once resumed).
  3. `task.task.paused` → `{ kind: 'held', reason: 'the scheduled retro "<task name>" is paused', served }`.
  4. `L = latestOccurrence(schedule, served, now + leadMs)` (after `served`, exclusive; at or before `now + leadMs`, inclusive) non-null → `{ kind: 'due', occurrence: L, served }`: the latest occurrence whose batch time has passed, so after a pause or a closed app one `served` write catches up every missed occurrence and 03 needs no loop.
  5. `O = nextOccurrence(schedule, served)`; null (a spent one-time task) → `{ kind: 'held', reason: 'the scheduled retro "<task name>" has no next run', served }`; else `{ kind: 'waits', at: O - leadMs, served }`.
- Pure: no clock read, no I/O; `now` and `leadMs` come in.

GIVEN task null WHEN batchState THEN held, reason `no scheduled task runs /wigley:retro`
GIVEN a daily 07:00 task named "Retro daily", paused, served null, now 15:00 WHEN batchState THEN held, reason `the scheduled retro "Retro daily" is paused`, served = today 07:00
GIVEN daily 07:00, served null, now 05:30, lead 60 min WHEN batchState THEN waits at today 06:00, served = yesterday 07:00
GIVEN daily 07:00, served null, now 06:30, lead 60 min WHEN batchState THEN waits at tomorrow 06:00, served = today 07:00 (its batch time has passed)
GIVEN daily 07:00, served = yesterday 07:00, now 06:10 WHEN batchState THEN due, occurrence today 07:00
GIVEN daily 07:00, served = 3 days ago 07:00 (the task was paused, now resumed), now 15:00 WHEN batchState THEN due, occurrence today 07:00 (the missed days collapse into one batch)
GIVEN daily 07:00, served = yesterday 07:00, now exactly 06:00, lead 60 min WHEN batchState THEN due, occurrence today 07:00 (the batch time itself is due)
GIVEN daily 07:00, served = yesterday 07:00, now 06:59, lead 0 WHEN batchState THEN waits at today 07:00
GIVEN a once task at 40 days ago, served null, now T WHEN batchState THEN held `has no next run`, served = T (no occurrence within 31 days)
GIVEN served = S (non-null) and task null / paused / spent once WHEN batchState THEN each held state's served is S, unchanged
GIVEN served = today 07:00 (the batch served it), now 06:40 WHEN batchState THEN waits at tomorrow 06:00
GIVEN a spent once task WHEN batchState THEN held, reason `the scheduled retro "<name>" has no next run`
GIVEN `/wigley:retro auto {sessions} --request {request}` WHEN retroTaskWord THEN `/wigley:retro`
GIVEN [paused `aaaaaaaa` `/wigley:retro`, unpaused `bbbbbbbb` ` /wigley:retro `] WHEN findRetroTask THEN `bbbbbbbb` (unpaused wins, prompt trimmed)
GIVEN two unpaused matches, `aaaaaaaa` nextRun tomorrow and `bbbbbbbb` nextRun today WHEN findRetroTask THEN `bbbbbbbb` (soonest next run)
GIVEN two unpaused matches with equal nextRun, `bbbbbbbb` and `aaaaaaaa` WHEN findRetroTask THEN `aaaaaaaa` (lowest id)
GIVEN only `/wigley:retro backfill 3` and a demo task with prompt `/wigley:retro` WHEN findRetroTask THEN null; GIVEN no tasks THEN null

Tests:     `batch-time.test.ts` — one table test for `batchState` (the GIVEN rows above, local-time instants built with `new Date(y, m, d, h, min).getTime()` so the test holds in any timezone) and one for `findRetroTask`; tasks built as factory's `schedule-join.test.ts` builds its `ScheduledTaskView`s
Done when: `npm run typecheck` reports no error in `batch-time.ts` or `batch-time.test.ts` (02, in the same wave, leaves `start.ts` failing until 03); the test gate runs the tests above
Commit:    one commit for the group

## Proof

Commit 1b4ba300a · proof: diff read: the four Produces present as planned; wave typecheck: no error in batch-time files (start.ts only, as planned) · concerns: none
