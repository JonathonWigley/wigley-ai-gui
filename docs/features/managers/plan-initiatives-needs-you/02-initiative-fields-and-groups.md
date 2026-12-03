# 02 — Initiative title, waits and groups

Status: done
Type: Batch
Rung: hard · adds the `Initiative` fields and the `needsYou` contract tasks 03 and 04 consume
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/managers/contract.ts` · modify `src/plugins/managers/main/intake-state.ts` · test
           `src/plugins/managers/main/intake-state.test.ts` · modify `src/plugins/managers/page/initiatives-model.ts` ·
           test `src/plugins/managers/page/initiatives-model.test.ts` · test
           `src/plugins/managers/main/initiatives-watch.test.ts` (its `initiative(id)` helper gains `title: null, waits:
           null`)
Consumes:  the JSON item shape in plan.md § File Structure (task 01 writes it; this task reads it from its spec)
Produces:
- in `contract.ts`: `export type InitiativeWaitsKind = 'answer' | 'review' | 'input';`,
  `export interface InitiativeWaits { kind: InitiativeWaitsKind; text: string | null; }`, `Initiative` gains
  `title: string | null` and `waits: InitiativeWaits | null`, `export function needsYou(initiative: Initiative): boolean`
  (`isOpenInitiative(initiative) && initiative.waits !== null`), `export function needYouCount(initiatives: readonly
  Initiative[]): number`.
- in `initiatives-model.ts`: `export interface InitiativeGroup { kind: InitiativeWaitsKind; entries: readonly
  InitiativeEntry[]; }` and `InitiativesModel` becomes `{ groups: readonly InitiativeGroup[]; parked: readonly
  Initiative[]; done: readonly Initiative[]; }`; `initiativesModel(initiatives, workers)` keeps its signature.
Decisions:
- `readItem` (intake-state.ts): `title` missing or null → null; a string → itself, `''` → null; any other type skips
  the item (`items.<n>.title is not a string or null`). `waits` missing or null → null; an object whose `kind` is one
  of the three words and whose `text` is missing, null or a string → `{ kind, text }`, with `''` text as null; any
  other value skips the item, with these reasons through `unread`: `items.<n>.title is not a string or null`,
  `items.<n>.waits is not an object or null`, `items.<n>.waits.kind is not one of answer, review, input`,
  `items.<n>.waits.text is not a string or null`. The
  doc comment on `readLedgerShow` names both fields.
- `initiativesModel`: `groups` in the order answer, review, input, each holding the entries of the initiatives that
  `needsYou` with that kind, in ledger order, each with its `workerRowIds` as today; a kind with none is left out.
  Open initiatives that wait on nothing are in no list. `parked` and `done` as today.
- Every place that builds an `Initiative` in this task's files fills `title` and `waits`; other files' literals are
  tasks 03 and 04's (tsc names them).
GIVEN a ledger item with `"waits": {"kind": "review", "text": null}` WHEN it is read THEN its initiative's waits is
`{ kind: 'review', text: null }`
GIVEN initiatives [open answer, open none, open review, parked with waits, done] WHEN `initiativesModel` runs THEN
groups are [answer: 1, review: 1], parked holds 1, done holds 1, and the open one with no waits is in none
Tests:
- `intake-state.test.ts` `readLedgerShow`: rows added to its item table for title string, title `''` → null, title
  number → skipped with its reason, waits each kind with and without text, waits `''` text → null, waits unknown kind
  → skipped, waits a string → skipped, both fields missing → null.
- `initiatives-model.test.ts`: the existing split test rewritten to the groups shape with the GIVEN above; a case
  with no initiative needing you gives `groups: []`; worker matching by owner kept as an existing row.
- `needsYou` and `needYouCount`: a table in `initiatives-model.test.ts` (each of new, routed, in progress, parked, done, dropped, with and without waits; true only for the three open
  states with waits)
  — no new test file.
Done when: `npm run typecheck` passes for these files' own errors (other tasks' files may not compile until wave 2
lands); the test gate runs the tests above.
Commit:    one commit for the group.

## Proof

Commit b7e596f8c · proof: diff read: contract names, readItem/readWaits, groups model present; wave 2 tsc passed · concerns: initiatives-model.test helper defaults waits to answer
