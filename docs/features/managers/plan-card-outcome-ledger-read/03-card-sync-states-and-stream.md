# 03 — Card sync: ledger states and the outcome stream

Status: done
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
- The ledger state of a card: `cardRefOf(card).ledger`, resolved through the last read's `aliases` first, looked up in
  the last read's `ledgers`; absent there, the card is on an unknown ledger. So a link, restore or `event` on an alias
  id between reads is judged as its folder's ledger (and renamed at the next read), never refused as unknown. A card
  id `cardRefOf` returns null for (`contract.ts` 54–57) is refused like an unknown ledger, reason
  `'<card> is not a card id'`, with no write. `owned` is consulted only for a ledger whose state is `read`.
- A want restored from the saved record (`restore`) on a ledger the first read does not list is refused like any
  other unknown-ledger want: the user's pick was to refuse an unknown ledger at once, and a write there exits 2. Before the first read no state is known and nothing is sent (as today's `started`/first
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
- **A write is held** for a ledger when a read, a want change or an `event` call finds a card on that ledger, while
  it is unread or unreadable, with any want, held move or waiting, held or failed event: the sync cannot know what
  an unread ledger lacks, so every wanted card counts.
- **Across a gap**: the first read showing a ledger `read` after it was unread or unreadable releases every held
  (`not-yet`) move and event on it, whatever its `updated`, since the `updated` comparison cannot be judged across
  the gap.
- **unreadable notice**: the first time a write is held for an unreadable ledger the sync has not marked told, it sends
  `sendEvent(deps.mailbox, managerOf(card), body, { kind: 'ledger-unreadable', ledger, reason }, notSent)` (`send-event.ts` lines 7–14; `notSent` logs as the `card-refused` call at `card-sync.ts` 188–194 does) and marks the
  ledger told; a read showing the ledger `read` clears the mark. No manager row: one log line,
  `card sync: ledger-unreadable on <ledger> not sent: no manager`, and the ledger is marked told all the same, so the
  line logs once per outage. An unread ledger never sends the notice. Body: `The app cannot read the ledger <ledger>:`,
  the reason, then `The app holds its card writes and sends them at its first good read.`
- **aliases**: at each read, before anything else, every card id the sync holds (wants, held moves, events,
  `lastShown` keys) whose ledger is a key of `aliases` is renamed to `<folder>/<id>` through the existing `rename`, in
  one map, so the record saves once.
- Removed: `coverOf`'s undefined branch and every rule keyed on it — `owed` as "uncovered card sent once",
  `releaseUncovered`, the `failed`-on-uncovered owed add, the `isReleased` uncovered clause. A set of cards whose wants
  changed while their ledger was unread may stay, under a name for that job.
- **EventTries**: each caller gets its own buffered stream; `event` returns it at once. The sender's stream gets one
  record per try of the event from its first try on, the first with `isFirst: true`; `isFirst` is true only on the sender's first record, so an unknown-ledger refusal after an earlier `not-yet` try
  has `isFirst: false`. `not-yet` and `failed` records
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
           - rows in the state table: unread sends no notice; a `failed` event on an unreadable ledger is held, not resent; a card id `cardRefOf` cannot parse is refused with no write; an unreadable ledger with no manager logs the no-manager line once over two reads
           - `read_ReleasesHeldWritesAfterAGap` — a `not-yet` close, then the ledger unreadable, then read with the same `updated`: the close is resent
           - `read_RenamesAliasCardsToTheirFolder` also renames a held move, a waiting event and `lastShown`, and a link on an alias id after a read is written to the folder id, not refused
           - an event with a `not-yet` first try whose ledger the next read drops yields `refused` with `isFirst: false`
Done when: `npm test -- src/plugins/managers/main/card-sync.test.ts` passes; the test gate runs the tests above
Commit:    one commit for the group

## Premises

| Premise | Tree | Kind | Verdict | Evidence |
|---|---|---|---|---|
| `src/plugins/managers/main/card-sync.ts` exists | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/card-sync.ts` 1–536 |
| `src/plugins/managers/main/card-sync.test.ts` exists | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/card-sync.test.ts` 178 `describe('createCardSync'` |
| `{ kind: 'ledger-unreadable'; ledger: string; reason: string }` member of `EventData` | plan | sibling | holds | `02-ledger-unreadable-event.md` Produces names the member with that shape |
| `BoardRead` exists in `card-sync.ts` and is reshaped (not new) | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/card-sync.ts` 23–26: today `{ ledgers: readonly { ledger; initiatives }[]; owned: ReadonlySet<string> }`; the task replaces `ledgers` with a map and adds `aliases` |
| `Initiative`, `CardId`, `CardEvent`, `WriteOutcome` types exist for the produced signatures | wigley-ai-gui@main | tree | holds | `src/plugins/managers/contract.ts` 45, 146; `src/plugins/managers/main/card-sync.ts` 17–20; `src/plugins/managers/main/board-writer.ts` 39–46 |
| `CardSync.event` exists, returning a promise with `EventOptions` | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/card-sync.ts` 37 `event(move: CardEvent, options?: EventOptions): Promise<WriteOutcome>` |
| `EventOptions`, `firstTried`, `Waiter.firstTried`, `tellFirstTry` exist to remove | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/card-sync.ts` 29–31, 56–60, 525–529 |
| `cardRefOf(card).ledger` gives a card's ledger | wigley-ai-gui@main | tree | holds | `src/plugins/managers/contract.ts` 54–57: returns `{ ledger, id } \| null`, null for an id not `<ledger>/I<n>`; the task names no state for a null ref (today such a card is uncovered, `card-sync.ts` 127–130) |
| Today nothing is sent before `start`/the first read | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/card-sync.ts` 146–151, 319, 424: the gate is `started` only; `src/plugins/managers/main/start.ts` 1875–1877 calls `cardSync.start()` then `cardSync.read(...)` in the same step, so no write runs between them |
| `lackingOf` exists and judges against `lastShown` | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/card-sync.ts` 133–138, 86 |
| `isOwned` comes from `owned` | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/card-sync.ts` 325, 134–137 (`covered.set(ledger, board.owned.has(ledger))`) |
| held `not-yet` moves and events are released when a read shows the card's `updated` changed | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/card-sync.ts` 330–349 (`isChanged`, `isReleased`), 242, 283 |
| `failed` events are resent at every read | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/card-sync.ts` 344–349, 370–372 |
| stray held-kind marks are cleared on owned ledgers | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/card-sync.ts` 350–355; `src/plugins/managers/main/card-wants.ts` 278–300 (`clearsStrays`) |
| today's first read after `start` sends what each card lacks and every waiting event | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/card-sync.ts` 356–372 |
| "each pending unlink and clear" has a source (`wants.endsOf`) | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/card-wants.ts` 55–56, 277 |
| `moveAnswered` and `eventAnswered` have `refused` branches that drop the want and send `card-refused` for link, close and install | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/card-sync.ts` 226–231, 288–291, 197–206, 451–462; `src/plugins/managers/main/card-wants.ts` 343–357 (`refused` drops link, unlink, clearWaits, waits wants) |
| `WriteOutcome` `refused` carries `reasons` and a nullable `card` | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/board-writer.ts` 41–45 |
| `sendEvent(deps.mailbox, managerOf(card), body, { kind: 'ledger-unreadable', … }, notSent)` matches `sendEvent`'s signature (premise corrected after the check found the four-argument call false) | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/send-event.ts` 7–14: a fifth parameter `notSent: (reason: string) => void` is required; the existing call passes a log callback (`src/plugins/managers/main/card-sync.ts` 188–194) |
| `deps.managerOf(card)` exists and may return null | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/card-sync.ts` 76, 178–182 |
| the existing `rename` renames wants, held moves, events and `lastShown` keys in one map and saves once | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/card-sync.ts` 295–316: one `save()` when `wants.rename` changed the record; running moves and `owed` are renamed too |
| card ids are `<folder>/<id>` (`harness/I5` → `auri-engine/I5`) | wigley-ai-gui@main | tree | holds | `src/plugins/managers/contract.ts` 44–51 |
| `coverOf`'s undefined branch, `owed`, `releaseUncovered`, the `failed`-on-uncovered owed add and the `isReleased` uncovered clause exist to remove | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/card-sync.ts` 127–138, 88–89, 157–171, 232–235, 335–336, 359–362; `owed` also holds cards changed before `start` (148) |
| a joining caller joins only a held or failed event | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/card-sync.ts` 403–413 |
| `joinedOutcomeOf` reads `written` as `unchanged` | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/card-sync.ts` 519–523 |
| `STOPPED` is the outcome after dispose or a call after dispose | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/card-sync.ts` 44, 398–401, 435–442 |
| `later <kind>` per-try log line for resent tries, once per kind change | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/card-sync.ts` 265–268 |
| `start.ts` and `completion-notice.ts` are the callers that stop compiling (use `firstTried` / the promise) | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/completion-notice.ts` 78, 131–133; `src/plugins/managers/main/start.ts` 1031, 937, 1877 (`boardReadOf` builds today's `BoardRead`); also `src/plugins/managers/main/completion-notice.test.ts` 105–108 |
| `npm test -- src/plugins/managers/main/card-sync.test.ts` runs one file | wigley-ai-gui@main | tree | holds | `package.json` 23 `"test": "vitest run"` |
| tests pinning the uncovered rules exist to replace | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/card-sync.test.ts` 266, 274, 381, 387, 394, 624, 634 |
| tests pass `firstTried` | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/card-sync.test.ts` 556, 687–688 (`event_ResolvesOnceItSettles`, 678) |
| the test setup records mailbox sends and saves for the new assertions | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/card-sync.test.ts` 37–59, 93 (`saves`, `sends`, `managerOf` fake for `managers/` cards) |

## Proof

Commit 7097e9b72 · proof: diff read: every Produces present, removed names gone; card-sync.test.ts 59 passed; full compile waits on 04 by plan · concerns: design.md's board-writer section says every caller reads one stream (05 fixes); lastShown rename unobservable; managerOf may get an unparseable id (04 must return null); formatting unchecked
