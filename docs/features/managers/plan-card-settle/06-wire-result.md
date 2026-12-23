# 06 — Wire the closing result

Status: not started
Type: Task
Rung: hard · a refusal, a hold and a close each judge one result at a different moment
Wave: 4 · Depends on: 02, 04, 05
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/managers/main/start.ts` · `src/plugins/managers/main/result-cards.ts` · test
           `src/plugins/managers/main/start.test.ts` · `src/plugins/managers/main/result-cards.test.ts`
Trees:     wigley-ai-gui@card-model-app
Consumes:  `judgeResults`, `ResultVerdict`, `resultListOf` ← 02 · `unsettledOf`, `settlesSince` ← 04 · `lastResultOf` ← 05 ·
           `unpushedReasonsOf`, `resultHeard`, `closesCards` (in the tree with `stop-gate-followups`)
Produces:  `export function resultJudgement(facts: { list: 'full' | 'short' | null; status: string; holdsOrSettled: boolean; unsettled: readonly string[]; unnamed: readonly string[] }): ResultVerdict | null`
           in `src/plugins/managers/main/result-cards.ts`

Decisions:
- **The judge**, for a real worker's result:
  - it holds no card and settled none since its last `done` result → null, the eight labels hold
  - `full` → passed, `null` list → refused, naming the two labels the short list needs
  - `short` with a status other than `done` → passed
  - `short` and `done` → refused while `unsettled` is not empty, naming each card by id and title, with `settle_card` as the way on; else refused while
    `unnamed` is not empty, naming each hash; else passed
- **`unnamed`**: the session's own recorded commits (`commitsOf(row, [])`) that are `unpushed` or `lost`, whose hash or `latestSha`, compared by
  the shorter one's length, is in no settle of the row since its last `done` result and not in the body.
- The cards come from a fresh read of the ledgers of the row's cards. When that read or `commitsOf` fails, its check passes with a log line: a
  broken read must not trap a finished worker.
- **On the manager's receipt**: a `short` result closes no card, opens no install card and reads no push state. `Judged:` is read on both lists.
  An entry is skipped when its card, freshly read, holds a verdict of the same kind recorded since the row's last `done` result before this
  one: `settle_card` wrote it, and the card may be closed. Any other entry is sent as today.
  A `full` one keeps today's path for the linked cards with no settle of the row since its last `done` result before this one; the settled
  ones are left to their settles. A `full` result whose cards are all settled opens no install card.
- One result carries both lists' labels: `full` wins.

GIVEN two linked cards, one settled, WHEN a short `done` result is sent THEN it is refused naming the other; `partial` passes
GIVEN an unpushed commit named in a settle, or in the body by a 7-character hash THEN it passes; named nowhere it is refused with the hash
GIVEN a peer's unpushed commit in the same folder THEN the result passes
GIVEN a full result with one settled and one unsettled card THEN it closes the unsettled one alone
GIVEN a card closed by a settle that carried a verdict WHEN the result's `Judged:` names the same verdict THEN no verdict is sent and no `verdict-refused` goes out; an entry for another card is written
GIVEN the ledger read fails THEN the result passes and the failure is logged

Tests:     `resultJudgement` table in `result-cards.test.ts` · one hook-up case per bullet group in `start.test.ts`
Done when: `npm run typecheck` exits 0
Commit:    one commit for the group

## Proof
