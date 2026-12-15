# 04 — Completion notice and wiring over the new sync

Status: not started
Type: Batch
Rung: hard · rewires the notice's async reads and the read snapshot
Wave: 3 · Depends on: 01, 03
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/managers/main/completion-notice.ts` · test `src/plugins/managers/main/completion-notice.test.ts` · modify `src/plugins/managers/main/start.ts` · modify `CHANGELOG.md`
Trees:     wigley-ai-gui@main
Consumes:  `event(move: CardEvent): EventTries` on `CardSync` ← 03 · `EventTry` ← 03 · `BoardRead` ← 03 · `LedgerState` ← 03 · `unreadable` on `InitiativesSnapshot` ← 01 · `aliases` on `InitiativesSnapshot` ← 01
Produces:  none
Decisions:
- **Completion notice**: `sendClose` returns the close's stream. `result` reads each stream's first record
  (together, as today's `Promise.all` over first tries); a close whose first record has `isFirst` and `written` goes
  in the one batched Finished line. Each other stream is read on until its `isLast` record; a `written` one posts its
  own line. The install card reads its stream to the end and logs `completion notice: install card for <card>
  <kind>` when the last outcome is not `written`. Every rule of today's notice stays: `isStopping` opens no install,
  the first line posted carries the install, `result` resolves once every close settled.
- **`boardReadOf`** builds `BoardRead`: for each listed domain ledger (the keys of `snapshot.parents`), `read` with
  its initiatives when `snapshot.ledgers` holds it, `unreadable` with its line when `snapshot.unreadable` holds it,
  else `unread`; `aliases` from `snapshot.aliases`; `owned` as today.
- **`managerOfCard`**: as today; when no single domain owner is found, the one real manager the card's linked rows
  report to (`cardSync.rowsOf(card)` mapped through `real.workers`, kept only when every row maps to the same manager
  row), else null.
- `start.ts`'s `void cardSync.event(change.move)` stays a call whose stream is not read.
- CHANGELOG, under `## Unreleased` › `### Changed`: one line saying the app holds card writes to a ledger it cannot
  read and tells that ledger's manager once, and refuses card moves on a ledger name intake does not know.
GIVEN two closes, one written on its first try and one `not-yet` then `written` WHEN the result is handled THEN one Finished line names the first card and a second line names the other once it settles
Tests:     `completion-notice.test.ts` — its fake sync returns a scripted `EventTries` per event in place of the promise and `firstTried`; every existing case keeps its expected lines (line 132 table, `result_PostsAWrittenCloseWhenItSettles`, `result_OpensNoInstallCardWhileStopping`, the install tables)
Done when: `npm run typecheck` passes; `npm run lint` passes; the test gate runs the tests above
Commit:    one commit for the group

## Premises

## Proof
