# 01 — Read settles, and the two writes

Status: not started
Type: Task
Rung: standard · default
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/managers/contract.ts` · `src/plugins/managers/contract.test-support.ts` ·
           `src/plugins/managers/main/intake-state.ts` · `src/plugins/managers/main/board-writer.ts` ·
           test `src/plugins/managers/main/intake-state.test.ts` · `src/plugins/managers/main/board-writer.test.ts`
Trees:     wigley-ai-gui@card-model-app
Consumes:  `Initiative`, `initiativeOf` (in the tree once `plan-card-links` is done)
Produces:  `goalMet`, `settles` and `export interface CardSettle` in `src/plugins/managers/contract.ts`; `refine`, `settle` and `owes` on
           `WriteOutcome` in `src/plugins/managers/main/board-writer.ts`, as plan.md § File Structure gives them
           `export interface CardRefinement { row: string; goal: string | null; addLines: readonly string[]; rewordLines: readonly { line: string; text: string }[]; dropLines: readonly { line: string; why: string }[]; source: string | null }`
           `export interface SettleWrite { row: string; key: string; met: readonly { line: string; evidence: string }[]; stopped: string | null; notChecked: string; owes: readonly { kind: string; target: string }[]; commits: readonly { repo: string; hash: string; pushed: boolean }[]; decided: readonly string[]; followUps: readonly string[]; paths: readonly string[] }`
           both in `src/plugins/managers/main/board-writer.ts`

Decisions:
- A settle in `show --json` maps `not_checked` → `notChecked`, `follow_ups` → `followUps`, `at` → epoch ms. A settle that does not
  read is dropped with a log reason and its card kept: one bad settle must not hide a card.
- `refine` runs `update <ledger> <id> --row=<row>` with `--goal`, `--done-when`, `--reword=L1=…`, `--drop-line=L2=…`, `--source` as given.
  It passes no `--actor app`: the change is the session's. `settle` runs `settle <ledger> <id> --row --key …` with `--actor app`. Both
  take the renumber argument and `--json`, each free text as one `--flag=value` argument.
- `--commit=<repo>:<hash>` when pushed, else `--unpushed=<repo>:<hash>`.
- Both go through the writer's serial queue. A settle can wait on the ledger's lock twice on each of its tries, so its run gets
  waits of 8 s and a timeout of 60 s; every other run keeps today's. `not-yet` is the caller's to retry.
- `owes` is `[]` where the outcome line has none.

GIVEN a settle with two met lines, an ask and one commit of each kind WHEN it is written THEN the arguments are exactly those
GIVEN the same key again THEN `unchanged` with the first write's `owes`
GIVEN a refinement with no source THEN no `--source` argument, and the tool's refusal lines come back whole
GIVEN a card with one good and one malformed settle THEN the card reads with the good one

Tests:     rows in `board-writer.test.ts`'s argument table · rows in `intake-state.test.ts`
Done when: `npm run typecheck` exits 0
Commit:    one commit for the group

## Proof
