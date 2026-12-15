# 03 — Card sync: ledger states and the outcome stream

Status: not started
Type: Task
Rung: deep · async event lifecycle across reads, renames and dispose
Wave: 2 · Depends on: 02
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/managers/main/card-sync.ts` · test `src/plugins/managers/main/card-sync.test.ts`
Trees:     wigley-ai-gui@main
Consumes:  `{ kind: 'ledger-unreadable'; ledger: string; reason: string }` member of `EventData` ← 02
Produces:  `export type LedgerState = { kind: 'read'; initiatives: readonly Initiative[] } | { kind: 'unread' } | { kind: 'unreadable'; reason: string }` in `src/plugins/managers/main/card-sync.ts`
           `export interface BoardRead { ledgers: ReadonlyMap<string, LedgerState>; aliases: ReadonlyMap<string, string>; owned: ReadonlySet<string> }` in `src/plugins/managers/main/card-sync.ts`
           `export interface EventTry { outcome: WriteOutcome; isFirst: boolean; isLast: boolean }` in `src/plugins/managers/main/card-sync.ts`
           `export type EventTries = AsyncIterable<EventTry>` in `src/plugins/managers/main/card-sync.ts`
           `event(move: CardEvent): EventTries` on `CardSync` in `src/plugins/managers/main/card-sync.ts`
Decisions:
- `EventOptions` and `firstTried` are removed, with `Waiter.firstTried` and `tellFirstTry`.
- The ledger state of a card: `cardRefOf(card).ledger` looked up in the last read's `ledgers`; absent there, the card
  is on an unknown ledger. Before the first read no state is known and nothing is sent (as today's `started`/first
  read rule).
- **read**: today's covered path — `lackingOf` against `lastShown`, `isOwned` from `owned`, held `not-yet` moves and
  events released when the read shows the card's `updated` changed, `failed` events resent at every read, stray
  held-kind marks cleared on owned ledgers.
- **unread** and **unreadable**: no want move and no event on the card is written. A want change keeps the card
  owed for the next read; held and waiting events stay; the first read showing the ledger `read` sends what the card
  lacks and every waiting, held or failed event on it, as today's first read after `start` does.
- **unknown**: each move `lackingOf` returns and each pending unlink or clear, and each event on the card, settles
  `{ kind: 'refused', reasons: ['no domain ledger is named <ledger>'] }` without a write, through `moveAnswered`'s and
  `eventAnswered`'s `refused` branches, so the want drops and link, close and install send `card-refused`. Decided at
  each want change and at each read that still finds the card wanted.
- **unreadable notice**: when a write is held for an unreadable ledger the sync has not told about, it sends
  `sendEvent(deps.mailbox, managerOf(card), body, { kind: 'ledger-unreadable', ledger, reason })` and marks the
  ledger told; a read showing the ledger `read` clears the mark. No manager row: one log line,
  `card sync: ledger-unreadable on <ledger> not sent: no manager`. Body: `The app cannot read the ledger <ledger>:`,
  the reason, then `The app holds its card writes and sends them at its first good read.`
- **aliases**: at each read, before anything else, every card id the sync holds (wants, held moves, events,
  `lastShown` keys) whose ledger is a key of `aliases` is renamed to `<folder>/<id>` through the existing `rename`, in
  one map, so the record saves once.
- Removed: `coverOf`'s undefined branch and every rule keyed on it — `owed` as "uncovered card sent once",
  `releaseUncovered`, the `failed`-on-uncovered owed add, the `isReleased` uncovered clause. A set of cards whose wants
  changed while their ledger was unread may stay, under a name for that job.
- **EventTries**: each caller gets its own buffered stream; `event` returns it at once. The sender's stream gets one
  record per try of the event from its first try on, the first with `isFirst: true`; `not-yet` and `failed` records
  have `isLast: false`; `written`, `unchanged` and `refused` end it with `isLast: true`. A caller joining a held or
  failed event gets a stream starting at the event's next try, every record `isFirst: false`, `written` read as
  `unchanged` (`joinedOutcomeOf`). Disposed before the event settles, or called after dispose: one record
  `{ outcome: STOPPED, isFirst: false, isLast: true }`. The iterator ends after the `isLast` record. A per-try log line
  for resent tries stays as today (`later <kind>`, once per kind change).
- `start.ts` and `completion-notice.ts` stop compiling until 04: this group's proof is its own test file,
  `npm test -- src/plugins/managers/main/card-sync.test.ts`; 04 restores the full compile.
GIVEN a card on an unreadable ledger with a link wanted WHEN reads come in THEN nothing is written, one `ledger-unreadable` goes to its manager, and the first read showing the ledger read sends the link
GIVEN a close event on an unknown ledger WHEN it is sent THEN its stream yields one `refused` record with `isFirst` and `isLast`, no write runs, and one `card-refused` is sent
GIVEN a close whose first try is `not-yet` WHEN a read shows the card changed and the retry is `written` THEN the stream yields `not-yet` (`isFirst`, not last) then `written` (last)
Tests:     `card-sync.test.ts`:
           - the tests that pin the uncovered rules (cards whose ledger the read lacks being sent once per change, owed after failure, released at every read) are replaced by one table `read_JudgesEachCardByItsLedgerState` with one row per state — read, unread, unreadable, unknown — asserting the writes run, the moves held, and the mailbox events sent
           - `unreadable_TellsTheManagerOncePerOutage` — two reads unreadable send one event; read then unreadable again sends a second
           - `read_RenamesAliasCardsToTheirFolder` — a want on `harness/I5` with `aliases` `harness → auri-engine` is written as `auri-engine/I5` and saved once
           - `event_StreamsEachTryWithTheFirstMarked` — a table: written first try; not-yet then written; failed then written; refused; joiner reads unchanged with no first; dispose ends with the stopped record
           - every test that passed `firstTried` reads the stream instead
Done when: `npm test -- src/plugins/managers/main/card-sync.test.ts` passes; the test gate runs the tests above
Commit:    one commit for the group

## Premises

## Proof
