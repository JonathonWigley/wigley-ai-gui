# 08 — Manager card: compacting, no context meter

Status: not started
Type: Batch
Rung: standard · one state added along an existing precedence path, one row part's brief build removed
Wave: 3 · Depends on: 03 (both modify `card-line.ts`, `layout.d.ts`, the default layout and `page/start.ts`)
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/managers/page/card-line.ts` · test `src/plugins/managers/page/card-line.test.ts` · modify
           `src/plugins/managers/layouts/layout.d.ts` · modify `src/plugins/managers/layouts/default/layout.js` · test
           `src/plugins/managers/layouts/default/layout.test.ts` · modify `src/plugins/managers/page/start.ts` · test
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
- The default layout's `cardLine` draws `compacting` as it draws `working` (no new colour); a state class
  `is-compacting` on the line, as the other states have, if the layout sets one per state.
- `usage/page/start.ts`: `usage.rowLine` loses its `briefBuild`, so a manager's card draws no context meter. Brief rows
  are drawn only in the Managers section (`briefTopRows`, `managers/page/start.ts:246`), so no other card changes.
- The comment heads in `card-line.ts` and the `layout.d.ts` doc on `ManagerState` name the new state and its rank.
- CHANGELOG (Unreleased, Changed): "A manager's composer is the chat box alone, with a pulsing compacting line while
  the session compacts; its context line, workflow strip and status line are gone (the model and mode keys still
  work). The manager card drops its context meter and shows `compacting` while the manager compacts."
GIVEN a manager whose chat session holds a compaction and whose row needs the user, with 2 need-you items WHEN its
card draws THEN the line reads `compacting · 2 need you`
GIVEN a manager with no compaction WHEN its card draws THEN the line is as task 03 leaves it, and no context meter row
draws under it
Tests:
- `card-line.test.ts`: rows for compacting alone (`compacting`), compacting with needs you and 2 need-you items
  (`compacting · 2 need you`), compacting over error and over working.
- `layout.test.ts` (managers default): the card line row with state `compacting`.
- `start.test.ts` (page): a card whose chat session holds a compaction reads `compacting`, and its text drops it once
  the compaction ends.
- `usage/page/start.test.ts`: `rowParts_OnlyTheContextLineHasABriefBuild` becomes "no row part has a briefBuild".
Done when: `npm run typecheck` passes; the test gate runs the tests above.
Commit:    one commit for the group.

## Proof

