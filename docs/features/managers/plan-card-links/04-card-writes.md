# 04 — The card writes: unlink with a line, plan, kept cards

Status: done
Type: Task
Rung: hard · four persisted facts join one state machine whose retries, renames and restores must agree
Wave: 2 · Depends on: 01
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/managers/contract.ts` · `src/plugins/managers/main/board-writer.ts` ·
           `src/plugins/managers/main/card-wants.ts` · `src/plugins/managers/main/card-sync.ts` ·
           `src/plugins/managers/main/managers-store.ts` · `src/plugins/managers/main/result-cards.ts` ·
           test `src/plugins/managers/main/board-writer.test.ts` · `src/plugins/managers/main/card-wants.test.ts` ·
           `src/plugins/managers/main/card-sync.test.ts` · `src/plugins/managers/main/managers-store.test.ts` ·
           `src/plugins/managers/main/result-cards.test.ts`
Trees:     wigley-ai-gui@card-model-app
Consumes:  `plan: string | null` on `Initiative` ← 01
Produces:  the three `CardMove` members of plan.md § File Structure in `src/plugins/managers/contract.ts`
           `unlink`, `forget`, `setPlan`, `takeKept` and `export interface RowEnding` in `src/plugins/managers/main/card-wants.ts`,
           as plan.md § File Structure gives them
           `stops: Readonly<Record<string, Readonly<Record<CardId, string>>>>`, `plans: Readonly<Record<CardId, string | null>>` and
           `kept: Readonly<Record<string, readonly CardId[]>>` on `WantsRecord` in `src/plugins/managers/main/managers-store.ts`

Decisions:
- **Writer.** `unlink` with a `stopped` adds `--stopped=<text>` as one argument; null adds nothing. `plan` runs
  `update <ledger> <id> --plan=<folder>`, or `--plan=none` for null, with `--actor app`, the renumber argument and `--json`
  as the sibling moves. `close` keeps its call; `cause` changes only the words of a refusal.
- **Identity.** `moveKey` and `isSameEvent` ignore an unlink's `stopped` and a close's `cause`: a second unlink of the same
  row and card is the same move. A `plan` move's key holds its folder.
- **`unlink(row, cards)`** moves those cards of `row` to its pending unlinks with no line; the others stay linked. A card
  `row` does not hold is skipped.
- **`forget(row, ending)`** unlinks every card of `row`, each with `ending.stoppedOf(card)` when that is not null, and keeps the
  row's cards under `ending.session` when that is not null. Left out, it does what it does today. A second `forget` of a
  row that holds nothing changes no line and no kept list: one close fires up to three events.
- **`stops`** lives and dies with its pending unlink: dropped when the unlink settles, is refused, or its card is linked to
  the row again. Text is one line, at most 500 code points (`cutToCodePoints`).
- **`restore`**: a saved row no longer open unlinks with the line `its session was gone when the app started`, unless a
  saved line exists.
- **`setPlan(card, folder)`** is a want per card, a newer one replacing it. It is sent while a read shows another `plan`
  (`lacking`), and dropped once written, once a read shows it (`dropSettled`), or once refused. An answer to an older
  folder's write never drops a newer want. A refusal is only logged (`refusedWordsOf` null): a closed card refuses.
- **`takeKept(session)`** returns and drops the list. The newest 200 sessions are kept, oldest dropped first.
- **`rename`** follows a renumber through `stops`, `plans` and `kept`.
- `managers-store.ts` reads the three new keys entry by entry, a bad entry dropped, a missing key empty.
- `refusedWordsOf` for a close: `close it on a worker's result` for `result`, `close it as installed` for `installed`.
  `result-cards.ts` sends `cause: 'result'`.
- `forget`'s second parameter is optional so `main/start.ts` compiles unchanged here; task 06 passes it.

GIVEN a row holding two cards WHEN `unlink` names one THEN one unlink move goes out with no `--stopped`, and `cardsOf` holds the other
GIVEN `forget` with a line per card WHEN the ledger is unread THEN after a restore the unlink still carries its line
GIVEN a pending unlink with a line WHEN the card is linked to the row again THEN neither the unlink nor the line is sent
GIVEN a plan want for folder A in flight WHEN B is set THEN A's `written` leaves the B want, and B goes out
GIVEN a plan want on a card that is done WHEN intake refuses THEN the want is gone, nothing is retried and no manager is told
GIVEN a renumber I3 → I4 WHEN each new record names I3 THEN each names I4
GIVEN 201 kept sessions THEN the oldest is gone and `takeKept` of the newest answers its cards once

Tests:     rows in `board-writer.test.ts`'s argument table · `card-wants.test.ts` and `card-sync.test.ts` per the lines above ·
           a round trip and a bad-entry row in `managers-store.test.ts`
Done when: `npm run typecheck` exits 0
Commit:    one commit for the group

## Proof

Commit ee3e40c4a · proof: diff read; typecheck, lint and src/plugins/managers tests (1875) pass on the wave · concerns: an unlink in flight whose row is linked and forgotten again drops the newer unlink and its line; takeLedgerLinks can take back a card unlink just removed if its read began before the write; setPlan back to the last-read folder sends nothing until a read shows the other folder
