# 04 — Completion notice and wiring over the new sync

Status: done
Type: Batch
Rung: deep · async stream reads, and the first-line-carries-install ordering across them
Wave: 3 · Depends on: 01, 03
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/managers/main/completion-notice.ts` · test `src/plugins/managers/main/completion-notice.test.ts` · modify `src/plugins/managers/main/start.ts` · test `src/plugins/managers/main/start.test.ts` · modify `CHANGELOG.md`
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
  its initiatives when `snapshot.ledgers` holds it, `unreadable` with `reason` set to its line when `snapshot.unreadable` holds it,
  else `unread`; `aliases` from `snapshot.aliases`; `owned` as today.
- **`managerOfCard`**: as today; when no manager's domain holds the card's ledger (zero owners), the one real manager
  the card's linked rows report to (`cardSync.rowsOf(card)` mapped through `real.workers`): null when any row is
  unmapped, when the rows map to different managers, or when the card has no linked row. Two owners stay null, as
  today.
- `start.ts`'s `void cardSync.event(change.move)` stays a call whose stream is not read.
- CHANGELOG: `## Unreleased` is empty, so add a `### Changed` heading under it (`scripts/check-changelog.mts` fails an entry under no `###` heading) and one line saying the app holds card writes to a ledger it cannot
  read and tells that ledger's manager once, and refuses card moves on a ledger name intake does not know.
GIVEN two closes, one written on its first try and one `not-yet` then `written` WHEN the result is handled THEN one Finished line names the first card and a second line names the other once it settles
Tests:     `completion-notice.test.ts` — its fake sync returns a scripted `EventTries` per event in place of the promise and `firstTried`; every existing case keeps its expected lines (line 132 table, `result_PostsAWrittenCloseWhenItSettles`, `result_OpensNoInstallCardWhileStopping`, the install tables)
           `start.test.ts` — the case at ~4809 ("a launch whose link is refused on a ledger no manager's domain holds", card `other/I4`) becomes two: a listed ledger no domain holds, where the link is written and a refusal's `card-refused` falls back to the worker's manager; and an unlisted ledger, where the link is refused with `no domain ledger is named other`, no write runs, and `card-refused` goes to the worker's manager. New cases: a listed ledger whose show exits 2 holds the link and mails its manager one `ledger-unreadable`; a card linked by two workers of different managers on an unowned ledger mails no one and logs the no-manager line
Done when: `npm run typecheck` passes; `npm run lint` passes; the test gate runs the tests above
Commit:    one commit for the group

## Premises

| Premise | Tree | Kind | Verdict | Evidence |
|---|---|---|---|---|
| `src/plugins/managers/main/completion-notice.ts` exists, with `sendClose`, `result`, `postFinished` | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/completion-notice.ts` 43–136 |
| today's `result` reads each close's first try together with `Promise.all`, posts one batched Finished line for first-try writes, then a line per later `written` close | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/completion-notice.ts` 95–110 |
| `isStopping` opens no install; the first line posted carries the install; `result` resolves once every close settled | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/completion-notice.ts` 21–22, 88–94, 103–110, 27–28 |
| the install card logs `completion notice: install card for <card> <kind>` when its outcome is not `written` | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/completion-notice.ts` 77–83 |
| `CompletionNoticeDeps.sync` is `Pick<CardSync, 'event'>` | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/completion-notice.ts` 23 |
| `WriteOutcome` has kinds `written`, `unchanged`, `not-yet`, `refused`, `failed` | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/board-writer.ts` 39–46 |
| `src/plugins/managers/main/completion-notice.test.ts` fake sync returns a promise and calls `firstTried` per event | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/completion-notice.test.ts` 95–114 |
| the test file has a table at line 132, `result_PostsAWrittenCloseWhenItSettles`, `result_OpensNoInstallCardWhileStopping` and install tables | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/completion-notice.test.ts` 132 (`it.each`), 247, 278, 317, 360–410 |
| `start.ts` has `boardReadOf` building `BoardRead` from the snapshot, `owned` from `ledgerByRow` | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/start.ts` 883–890 |
| `start.ts` has `managerOfCard` returning the single domain owner, else null | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/start.ts` 870–880 |
| `start.ts` calls `void cardSync.event(change.move)` without reading its result | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/start.ts` 1031 |
| `cardSync.rowsOf(card)` exists | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/card-sync.ts` 79 (returns `CardSync & CardWants & Disposable`), 386; used in `src/plugins/managers/main/start.ts` 1010–1011 |
| `real.workers` maps a worker row to its manager row | wigley-ai-gui@main | tree | holds | `src/plugins/managers/contract.ts` 15–23 |
| the keys of `snapshot.parents` are the listed domain ledgers | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/initiatives-watch.ts` 47–51 |
| `snapshot.ledgers` holds each read ledger with its initiatives | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/initiatives-watch.ts` 39–45, 50 |
| `CHANGELOG.md`'s `## Unreleased` is empty, so the task adds `### Changed` under it (premise corrected after the check found it false as first written) | wigley-ai-gui@main | tree | holds | `CHANGELOG.md` 8–10: `## Unreleased` is empty, followed directly by `## 1.86.0`; the task must add the `### Changed` heading (`scripts/check-changelog.mts` fails an Unreleased entry under no `###` heading) |
| `npm run typecheck` and `npm run lint` exist | wigley-ai-gui@main | tree | holds | `package.json` 17, 22 |
| `event(move: CardEvent): EventTries` on `CardSync` | plan | sibling | holds | `03-card-sync-states-and-stream.md` Produces |
| `EventTry` with `outcome`, `isFirst`, `isLast` | plan | sibling | holds | `03-card-sync-states-and-stream.md` Produces |
| `EventTries` is `AsyncIterable<EventTry>` | plan | sibling | holds | `03-card-sync-states-and-stream.md` Produces |
| `BoardRead` with `ledgers: ReadonlyMap<string, LedgerState>`, `aliases: ReadonlyMap<string, string>`, `owned` | plan | sibling | holds | `03-card-sync-states-and-stream.md` Produces |
| `LedgerState` with `read` (initiatives), `unread`, `unreadable` (reason) | plan | sibling | holds | `03-card-sync-states-and-stream.md` Produces (task 04 says "with its line"; 03 names the field `reason`) |
| a `written` close stream ends at `isLast`; `not-yet` then `written` yields two records | plan | sibling | holds | `03-card-sync-states-and-stream.md` Decisions › EventTries and its third GIVEN |
| `firstTried`/`EventOptions` removed, so the fake's `firstTried` must go | plan | sibling | holds | `03-card-sync-states-and-stream.md` Decisions, first line |
| `unreadable: Readonly<Record<string, string>>` on `InitiativesSnapshot` holding the logged line | plan | sibling | holds | `01-snapshot-ledger-states.md` Produces and Decisions |
| `aliases: Readonly<Record<string, string>>` on `InitiativesSnapshot` (alias → folder) | plan | sibling | holds | `01-snapshot-ledger-states.md` Produces and Decisions; 04 converts it to `BoardRead`'s `ReadonlyMap` |
| the app refuses card moves on a ledger name intake does not know, and tells an unreadable ledger's manager once (CHANGELOG claim) | plan | sibling | holds | `03-card-sync-states-and-stream.md` Decisions › unknown, unreadable notice |

## Proof

Commit b5161a41c, ac27f7036 · proof: diff read matches Decisions; typecheck passed; first npm test failed 2 of 04's new start.test cases (stale fixtures), fixed in ac27f7036: start.test 261 and card-sync.test 59 pass · concerns: no start-level test of boardReadOf aliases/unread or the fallback's null branches; formatting unchecked by the implementer
