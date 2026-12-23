# 04 — The shared usage fold

Status: done
Type: Task
Rung: standard · default
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:
- create `src/shared/latest-usage.ts`
- modify `src/plugins/auto-compact/main/send-gate.ts`
- modify `src/plugins/auto-compact/main/start.ts`
- test (create) `src/shared/latest-usage.test.ts`
- test `src/plugins/auto-compact/main/send-gate.test.ts`

Trees: wigley-ai-gui@main

Consumes: nothing

Produces, moved unchanged into `src/shared/latest-usage.ts`:
- `export type LatestUsage = ReadonlyMap<string, UsageAgentEvent>`
- `export function withAgentEvent(latest, hostSessionId, event): LatestUsage`, its parameter types as they are now

Decisions:
- The two leave `send-gate.ts` whole. `compactionDeadlineMs`, `restartCompacts` and `sendGateVerdict` stay there, and
  `send-gate.ts` imports what it still needs from the new file.
- `send-gate.ts` re-exports nothing. Its only importers are auto-compact's `start.ts` and `send-gate.test.ts`, and both
  import the fold from `src/shared/latest-usage.ts`.
- The behaviour does not change: a main-agent usage replaces the kept one unless it is older; a `compactionEnded` with
  outcome `done` drops that session's usage; every other event returns the same map object.
- `src/shared` may import `src/contracts` and its own files, which is all the fold needs (`replaces-usage.ts` is there
  already), so `scripts/check-layers.mts` needs no change.
- The new file has no comments. Those above the moved code do not move with it.

GIVEN a kept usage WHEN an older one arrives THEN the same map comes back
GIVEN a kept usage WHEN one with the same time arrives THEN it replaces the kept one
GIVEN usage kept for two sessions WHEN a compaction of the first ends `done` THEN only the first is dropped
GIVEN a kept usage WHEN a compaction ends `failed` or `interrupted` THEN the same map comes back
GIVEN a session whose usage was dropped WHEN its next usage arrives THEN it is kept

Tests:
- `src/shared/latest-usage.test.ts`: `withAgentEvent_NoChange_ReturnsSameMap` moves here with its seven cases. One more
  table covers the folds that change the map: first usage, newer, same time, `done` for one of two sessions, usage after
  `done`.
- `send-gate.test.ts`: loses the moved test, keeps its verdict table with the same expected values, and imports the fold
  from its new home.

Done when: `grep -rnE "withAgentEvent|LatestUsage" src --include='*.ts'` shows the definitions only in `src/shared/latest-usage.ts`; `npm run typecheck` exits 0; `npm test -- src/shared/latest-usage.test.ts src/plugins/auto-compact` passes; `npm run lint` is clean but for its changelog line, which 01 settles
Commit: one commit, by pathspec

## Proof

Commit e6d955a67 · proof: typecheck clean; tests of src/shared and src/plugins/auto-compact pass · concerns: auto-compact/page/demo-steps.ts lists send-gate.ts and start.ts for auto-compact.compact, not src/shared/latest-usage.ts
