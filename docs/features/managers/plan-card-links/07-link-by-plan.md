# 07 — Link by plan folder

Status: done
Type: Task
Rung: hard · async folder matching against a list and a session that both move
Wave: 4 · Depends on: 03, 04, 06
Plan: [plan.md](plan.md)

Files:     create `src/plugins/managers/main/plan-links.ts` · modify `src/plugins/managers/main/start.ts` ·
           test `src/plugins/managers/main/plan-links.test.ts` · `src/plugins/managers/main/start.test.ts`
Trees:     wigley-ai-gui@card-model-app
Consumes:  `PlanFolders.matching` ← 03 · `setPlan`, `link`, `cardsOf` on `CardWants` ← 04 · `start.ts` after 06's edit ← 06 ·
           `workflow.observe`'s `folded(FoldEvent)`, signals `planReported`, `planGone`, `planChanged`, `PlanState.dir` (in the tree)
Produces:  `export function createPlanLinks(deps: PlanLinksDeps): { reported(row: string, folder: string): void; gone(row: string): void; back(row: string, folder: string): void; linked(row: string, cards: readonly CardId[]): void } & Disposable`
           in `src/plugins/managers/main/plan-links.ts`

Decisions:
- **Reported** (`planReported`, origin `live`, a folder set): match the folder against the `plan` of every open, non-ask card of
  the last good list, link the row to each match, then `setPlan(card, folder)` on every open card the row holds. The last
  report of a row wins: an older match that ends later links nothing.
- **A manager row** reports nothing here. Demo rows neither.
- **Gone** (`planGone`): `setPlan(card, null)` on each open card the row holds whose folder this row last set. **Back**
  (`planChanged` after a gone): the folder again. `planChanged` with no gone before it writes nothing.
- **Linked**: a card linked to a row that already reported a folder takes that folder.
- A done, dropped or moved card is left alone, since the tool refuses it; its last path stays.
- A replayed or loaded fold links nothing: the ledger already holds what it said.
- A new link starts the card (`turnStarted`) as a launch's does, and `followWorkerCards` runs.
- **Sessions the user started hold cards.** In `start.ts`, `workerCardsOf`, `workerWaitsOn` and `reconcileFormCardWaits` drop
  their real-worker filter, so a card's start, form and review waits follow any linked session; `workerCardsOf` is renamed
  `cardsOfSession`. What the row gets as a note, and `resultHeard`, still ask for a real worker.
- The managers session's ruling: a link by plan unlinks nobody, the plan session included.

GIVEN a session the user started reports a folder two open cards name WHEN the match ends THEN both are linked to it and started, and nobody is unlinked
GIVEN the same from another checkout of the clone THEN the same, and each card's plan becomes the reported folder
GIVEN a manager reports a plan folder THEN no card is linked to it
GIVEN a session holding a card moves from plan A to B while A is matching THEN only B's cards link
GIVEN the folder is deleted, then comes back THEN `--plan=none`, then the folder; with the card closed between, neither
GIVEN a user-started session on a card opens a form THEN the card waits on `answer` until the form ends

Tests:     `plan-links.test.ts` for the rules · in `start.test.ts` one case per seam: the signal, the manager row, the form wait
Done when: `npm run typecheck` exits 0; `grep -rn "workerCardsOf" src/plugins/managers` prints nothing
Commit:    one commit for the group

## Proof

Commit 3e0640506 · proof: diff read; typecheck, lint and whole suite (26,647) pass; grep for workerCardsOf prints nothing · concerns: reports live in memory only, so after an app restart a deleted folder clears no plan and a later-linked card takes no folder until the session reports again; a report before the first good list matches nothing and is not retried; a card given its plan after the report is not linked until the next report; a session tagged manager while its form is open leaves its answer wait until the next start; comments in card-sync.ts and card-moves.ts too narrow
