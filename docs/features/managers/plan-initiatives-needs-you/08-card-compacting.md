# 08 — Manager card: compacting, no context meter

Status: done
Type: Batch
Rung: standard · one state added along `card-line.ts`'s existing `managerState` chain (error, reviewing, working),
one row part's brief build removed
Wave: 4 · Depends on: 03 (both modify `card-line.ts`, `layout.d.ts`, the default layout's test and `page/start.ts`),
07 (both modify `CHANGELOG.md`)
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/managers/page/card-line.ts` · test `src/plugins/managers/page/card-line.test.ts` · modify
           `src/plugins/managers/layouts/layout.d.ts` · test `src/plugins/managers/layouts/default/layout.test.ts` ·
           modify `src/plugins/managers/manifest.ts` · modify `src/plugins/managers/page/start.ts` · test
           `src/plugins/managers/page/start.test.ts` · modify `src/plugins/usage/page/start.ts` · test
           `src/plugins/usage/page/start.test.ts` · modify `CHANGELOG.md`
Consumes:  `ManagerCardFacts.needYou`, `ManagerCardLineInput.needYou` ← 03 (`card-line.ts`, `layout.d.ts`);
           `ChatSessionInfo.compaction` (exists)
Produces:  `ManagerState = 'compacting' | 'error' | 'reviewing' | 'working' | 'idle'` in `layout.d.ts`;
           `ManagerCardFacts.compacting: boolean`
Decisions:
- `managerState`: `compacting` first, before the needs-you check, so the word shows while a compaction runs even on a
  row that needs the user; then as today (needs you → null, error, reviewing, working, idle). `STATE_WORDS.compacting
  = 'compacting'`. The card line reads `compacting · 2 need you`.
- `start.ts` `drawCard`: `compacting: (chatSessions.get(sessionId)?.compaction ?? null) !== null`; the card already
  redraws on each `chat.session` change.
- No `layout.js` change: the default layout's `cardLine` already draws the state as
  `managers-card-state managers-card-state--${state}` (`layouts/default/layout.js:20`), so `compacting` gets
  `managers-card-state--compacting` with no CSS rule and draws as `working` does.
- `usage/page/start.ts`: `usage.rowLine` loses its `briefBuild`, so a manager's card draws no context meter. Brief rows
  are drawn only in the Managers section (`briefTopRows`, `managers/page/start.ts:246`), so no other card changes.
- The comment heads in `card-line.ts` and the `layout.d.ts` doc on `ManagerState` name the new state and its rank.
  The `layout.d.ts` doc on `ManagerCardLineInput` (as task 03 leaves it) says `state` is null while the card shows
  Needs you unless it is `compacting`, and its word list gains `compacting`: user layouts under
  `layouts/managers/<name>/` read that contract.
- Comments left untrue by the change, fixed in the same commit: `usage/page/start.ts:59` (the context also on a brief
  row through its `briefBuild`: now no brief row), the header comment over `drawCard` in `managers/page/start.ts`
  (about lines 154-158: the card line also shows `compacting`), `managers/manifest.ts:21-22` (the card line's state
  and count). Line numbers measured at plan time, before task 03; re-verify.
- CHANGELOG (Unreleased, Changed): add to task 07's bullet, after its sentences: "The manager card drops its context
  meter and shows `compacting` while the manager compacts."
GIVEN a manager whose chat session holds a compaction and whose row needs the user, with 2 need-you items WHEN its
card draws THEN the line reads `compacting · 2 need you`
GIVEN a manager with no compaction WHEN its card draws THEN the line is as task 03 leaves it, and no context meter row
draws under it
Tests:
- `card-line.test.ts`: rows for compacting alone (`compacting`), compacting with needs you and 2 need-you items
  (`compacting · 2 need you`), compacting over error and over working.
- `layout.test.ts` (managers default): a `cardLine ($case)` row with state `compacting`, expecting
  `managers-card-state managers-card-state--compacting span:compacting`.
- `start.test.ts` (page): a card whose chat session holds a compaction reads `compacting`, and its text drops it once
  the compaction ends; the same card with its row needing the user and one need-you item reads
  `compacting · 1 need you`.
- `usage/page/start.test.ts`: `rowParts_OnlyTheContextLineHasABriefBuild` becomes "no row part has a briefBuild".
Done when: `npm run typecheck` passes; the test gate runs the tests above.
Commit:    one commit for the group.

## Proof

Commit 4d0b7b02e · proof: diff read: ManagerState compacting, ManagerCardFacts.compacting present; usage.rowLine briefBuild removed; typecheck pass · concerns: start.test compacting row unrun (activeTime assumption); managers page start.test rowParts test still passes briefBuild fixtures
