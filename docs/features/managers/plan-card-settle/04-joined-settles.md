# 04 — Joined settles and the smaller stale block

Status: not started
Type: Task
Rung: standard · default
Wave: 2 · Depends on: 01
Plan: [plan.md](plan.md)

Files:     create `src/plugins/managers/main/settles.ts` · modify `src/plugins/managers/main/result-hold.ts` ·
           test `src/plugins/managers/main/settles.test.ts` · `src/plugins/managers/main/result-hold.test.ts`
Trees:     wigley-ai-gui@card-model-app
Consumes:  `CardSettle`, `settles` on `Initiative` ← 01
Produces:  `settlesSince`, `unsettledOf`, `joinedSettles` in `src/plugins/managers/main/settles.ts`, as plan.md § File Structure gives them
           `settles(workerRow: string, cards: readonly Initiative[], messageIds: readonly number[]): Promise<string | null>` and
           `isIdleOpen(card: Initiative): boolean` on `ResultHoldDeps` in `src/plugins/managers/main/result-hold.ts`

Decisions:
- **`unsettledOf`**: the open, non-ask cards whose `rows` hold the row and that have no settle of it after `since`.
- **`joinedSettles`**: null for none, else per card, in the order first settled:

  ```
  Settled:
  <card id> · <title> — <done | open>
  Goal: <goal>
  - L1 met: <evidence>
  Stopped: <text>
  Not checked: <text>
  User owes: <kind> <target> (<ask id>)
  Commits: <repo> <hash>, not pushed
  Decided: … / Follow-up: … / Path: …
  ```

  A part with nothing is left out, `Not checked: none` too. Two settles of one card join under one head, the later `Stopped:` alone.
- The held result's suffix is the settles block, then today's stop, follow-ups and stale blocks. The settles come from the same fresh read of the
  cards. A read that failed gives `Settled: unavailable (<reason>)`, so a missing settle is never taken for none. The dep gets
  the released messages' ids, so the bound "last result" is the one before them.
- **Stale cards** keep only a card with an open session idle past the limit (`isIdleOpen`), on top of today's tests: a card with no
  open session shows in Next with its note.

GIVEN settles of one row before and after its last result THEN only the later ones join
GIVEN a card settled by another row THEN it is not joined and stays unsettled for this one
GIVEN an ask card linked to the row THEN `unsettledOf` leaves it out
GIVEN a stale card with no open session THEN the stale block leaves it out

Tests:     tables in `settles.test.ts` · the block order and the failed read in `result-hold.test.ts`
Done when: `npm run typecheck` exits 0 but for `start.ts` missing the two new deps, which task 05 gives
Commit:    one commit for the group

## Proof
