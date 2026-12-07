# 01 — Batch time

Status: not started
Type: Task
Rung: hard · adds the BatchState contract 03 consumes, with schedule edge cases
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     create `src/plugins/auto-retro/main/batch-time.ts` · test `src/plugins/auto-retro/main/batch-time.test.ts`
Consumes:  `nextOccurrence(schedule, after)` and `latestOccurrence(schedule, after, notAfter)` from `src/plugins/scheduling/schedule.ts` · `ScheduledTaskView` from `src/plugins/scheduling/contract.ts` (all in the tree)
Produces:  in `src/plugins/auto-retro/main/batch-time.ts`:
           `export type BatchState = { kind: 'held'; reason: string; served: number | null } | { kind: 'waits'; at: number; served: number } | { kind: 'due'; occurrence: number; served: number }`
           `export function findRetroTask(tasks: readonly ScheduledTaskView[], command: string): ScheduledTaskView | null`
           `export function batchState(input: { task: ScheduledTaskView | null; command: string; served: number | null; leadMs: number; now: number }): BatchState`

Decisions:
- `findRetroTask`: the command's text up to its first whitespace (`/wigley:retro` for `/wigley:retro auto {sessions} --request {request}`) is the task word; a task matches when its `task.prompt.trim()` equals the word. Of several matches, an unpaused one wins over a paused one, then the lowest `task.id`, for a stable pick. Demo tasks (`DEMO_TASK_IDS` in scheduling's contract) never match.
- Every returned state carries `served`, the value 03 persists in `queue.json`.
- `batchState`, in order:
  1. `task === null` → `{ kind: 'held', reason: 'no scheduled task runs <word>', served }`, `<word>` the command's first word, `served` passed through unchanged.
  2. `served` is null → it starts at `latestOccurrence(schedule, now - 31 days, now + leadMs)`; when that is null, at `now`. This runs before the pause check, so a task already paused when the queue first finds it starts `served` too, and its held items run at once on resume (the user's word: held while paused, analyzed once resumed).
  3. `task.task.paused` → `{ kind: 'held', reason: 'the scheduled retro "<task name>" is paused', served }`.
  4. `O = nextOccurrence(schedule, served)`; null (a spent one-time task) → `{ kind: 'held', reason: 'the scheduled retro "<task name>" has no next run', served }`.
  5. `now >= O - leadMs` → `{ kind: 'due', occurrence: O, served }`, else `{ kind: 'waits', at: O - leadMs, served }`.
- Pure: no clock read, no I/O; `now` and `leadMs` come in.

GIVEN task null WHEN batchState THEN held, reason `no scheduled task runs /wigley:retro`
GIVEN a daily 07:00 task named "Retro daily", paused, served null, now 15:00 WHEN batchState THEN held, reason `the scheduled retro "Retro daily" is paused`, served = today 07:00
GIVEN daily 07:00, served null, now 05:30, lead 60 min WHEN batchState THEN waits at today 06:00, served = yesterday 07:00
GIVEN daily 07:00, served null, now 06:30, lead 60 min WHEN batchState THEN waits at tomorrow 06:00, served = today 07:00 (its batch time has passed)
GIVEN daily 07:00, served = yesterday 07:00, now 06:10 WHEN batchState THEN due, occurrence today 07:00
GIVEN daily 07:00, served = 3 days ago 07:00 (the task was paused, now resumed), now 15:00 WHEN batchState THEN due, occurrence 2 days ago 07:00
GIVEN served = today 07:00 (the batch served it), now 06:40 WHEN batchState THEN waits at tomorrow 06:00
GIVEN a spent once task WHEN batchState THEN held, reason `the scheduled retro "<name>" has no next run`
GIVEN tasks with prompts `/wigley:retro`, ` /wigley:retro `, `/wigley:retro backfill 3` and a demo task WHEN findRetroTask THEN only the first two match, an unpaused one over a paused one

Tests:     `batch-time.test.ts` — one table test for `batchState` (the GIVEN rows above, local-time instants built with `new Date(y, m, d, h, min).getTime()` so the test holds in any timezone) and one for `findRetroTask`; tasks built as factory's `schedule-join.test.ts` builds its `ScheduledTaskView`s
Done when: compiles (`npm run typecheck`); the test gate runs the tests above
Commit:    one commit for the group

## Proof
