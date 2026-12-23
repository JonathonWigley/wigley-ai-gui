# 02 — The shorter result, and who judges it

Status: not started
Type: Task
Rung: standard · default
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     modify `src/shared/final-result.ts` · `src/plugins/mailbox/contract.ts` · `src/plugins/mailbox/main/mailbox-service.ts` ·
           `src/plugins/mailbox/main/start.ts` · `src/plugins/mailbox/main/mailbox-tools.ts` · `src/plugins/mailbox/main/policy.ts` ·
           test `src/shared/final-result.test.ts` · `src/plugins/mailbox/main/mailbox-service.test.ts` · `src/plugins/mailbox/main/policy.test.ts`
Trees:     wigley-ai-gui@card-model-app
Consumes:  `finalResultRefusal`, `finalResultFields`, `holdResults` (in the tree)
Produces:  `export const SHORT_RESULT_LABELS = ['Status:', 'Not checked:'] as const` and
           `export function resultListOf(body: string): 'full' | 'short' | null` in `src/shared/final-result.ts`
           `judgeResults` and `export type ResultVerdict` in `src/plugins/mailbox/contract.ts`, as plan.md § File Structure gives them
           event kinds `settle-owes` `{ workerTitle: string; card: string; asks: readonly string[] }` and `cards-linked`
           `{ cards: readonly string[] }` in `src/plugins/mailbox/contract.ts`, both policy `next-turn` apart from the wake below

Decisions:
- `resultListOf`: `full` when all eight labels start a line, else `short` when both short ones do, else null. `finalResultFields` reads
  `Not checked:` too; it stays out of `FINAL_RESULT_LABELS`.
- `judgeResults` copies `holdResults`' registration: one judge, a later one replaces it, disposing a replaced one changes nothing. The judge is
  asked for a worker's main-agent `result` alone, before the send's synchronous part, so two sends of one row keep their order. A
  judge that throws or takes over 10 s is logged and the eight-label rule decides.
- `null` from the judge keeps today's rule and its words.
- `settle-owes` wakes the manager at once, as `question` does: what the user owes should not wait for a turn. `cards-linked` waits for
  the row's next turn.
- The `send_message` description says a worker that holds a card needs only the two lines.

GIVEN a body with both short labels alone THEN `resultListOf` is `short`; with all eight and `Not checked:` it is `full`
GIVEN a judge that refuses WHEN a worker sends a result THEN the send is refused with its reason and nothing is stored
GIVEN a judge that answers null, or none registered, WHEN the body has the two labels alone THEN today's refusal names the missing ones
GIVEN a judge still running WHEN the same row sends a question THEN the two are stored in the order sent
GIVEN a user's or a manager's `result` THEN the judge is not asked

Tests:     `resultListOf` table · the judge cases in `mailbox-service.test.ts` · two rows in `policy.test.ts`
Done when: `npm run typecheck` exits 0
Commit:    one commit for the group

## Proof
