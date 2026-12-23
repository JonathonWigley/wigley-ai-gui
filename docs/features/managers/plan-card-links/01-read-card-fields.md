# 01 — Read the new card fields

Status: done
Type: Task
Rung: standard · default
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/managers/contract.ts` · `src/plugins/managers/main/intake-state.ts` ·
           `src/plugins/managers/main/initiatives-watch.ts` · `src/plugins/managers/main/result-hold.ts` ·
           `src/plugins/managers/page/hub-sections.ts` · `src/plugins/managers/page/demo-steps.ts` ·
           `src/plugins/managers/contract.test-support.ts` · test `src/plugins/managers/main/intake-state.test.ts` ·
           `src/plugins/managers/main/initiatives-watch.test.ts` · `src/plugins/managers/main/result-hold.test.ts` ·
           `src/plugins/managers/page/hub-sections.test.ts` · and the other fixtures that build an `Initiative`:
           `src/plugins/managers/main/start.test.ts` · `src/plugins/managers/main/route-gate.test.ts` ·
           `src/plugins/managers/main/manager-flow.test.ts` · `src/plugins/managers/main/reset-list.test.ts` ·
           `src/plugins/managers/main/card-sync.test.ts` · `src/plugins/managers/page/initiatives-model.test.ts` ·
           `src/plugins/managers/page/start.test.ts` · `src/plugins/managers/page/demo-steps.test.ts` ·
           `src/plugins/managers/layouts/default/layout.test.ts`
Trees:     wigley-ai-gui@card-model-app
Consumes:  `Initiative`, `InitiativeAsk` in `contract.ts` (in the tree; `readItem` sets `note: null`, `ask: null`, `for: []`)
Produces:  `export interface DoneLine`, `export interface CardName`, and `goal`, `doneWhen`, `plan`, `for` on `Initiative`
           in `src/plugins/managers/contract.ts`, as plan.md § File Structure gives them
           `export function initiativeOf(over?: Partial<Initiative>): Initiative` in `src/plugins/managers/contract.test-support.ts`

Decisions:
- `readItem` maps `show --json`: `note` ← `note`, `goal` ← `goal`, `doneWhen` ← `done_when`, `plan` ← `plan`, `ask` ←
  `ask {kind, target}`, `for` ← `for` (ids). A key that is missing reads as null or `[]`, so a ledger an older `intake`
  wrote still reads. A field of the wrong shape skips the item with a reason, as the reader does for its other fields.
- An unknown `ask.kind` is kept as the ledger words it, since `InitiativeAsk.kind` already is.
- The reader gives each `for` entry `name: null`. `initiatives-watch.ts` fills the name when it builds a snapshot: the
  card's title, or its request while it has none, looked up across every ledger of the snapshot. An id under a ledger
  alias resolves through the snapshot's `aliases`.
- `hub-sections.ts` builds the `For:` line from the names that are not null, and leaves the line out when none is.
- `unstartedFollowUps` and `staleCards` in `result-hold.ts` leave out a card whose `ask` is not null.
- One builder replaces the `Initiative` literals the test files each carry: `initiativeOf` holds the defaults, and a file
  keeps its own small wrapper only where its tests share other defaults.

GIVEN a ledger item with every new key WHEN it is read THEN each field holds its value, a met line its evidence, a dropped line its reason
GIVEN an item with none of the new keys WHEN it is read THEN the four are null or `[]` and the item is kept
GIVEN `done_when` is a string WHEN it is read THEN the item is skipped and its reason names `done_when`
GIVEN an ask card in one ledger for a card in another WHEN the snapshot is built THEN `for` carries that card's title
GIVEN an ask for one known and one unknown card WHEN its row is drawn THEN `For:` names the known card alone
GIVEN a routed ask card with a rank WHEN the held result's blocks are built THEN neither block lists it

Tests:     rows in `intake-state.test.ts`'s field table · `names the cards an ask is for, across ledgers` in
           `initiatives-watch.test.ts` · rows in `hub-sections.test.ts` and `result-hold.test.ts`
Done when: `npm run typecheck` exits 0; no test file but `contract.test-support.ts` builds a whole `Initiative` literal
Commit:    one commit for the group

## Proof

Commit c8559589d · proof: diff read; typecheck, lint and src/plugins/managers tests (1830) pass on the wave · concerns: withCardNames resolves a ledger alias itself, as card-sync.ts folderIdOf does: two copies of one rule; demo-steps.ts keeps its own Initiative literal
