# 04 — Card wants and the card sync

Status: not started
Type: Task
Rung: deep · async writes, persistence across restarts, and a resend loop that must settle
Wave: 2 · Depends on: 03
Plan: [plan.md](plan.md)

Files:     create `src/plugins/managers/main/card-sync.ts` · test `src/plugins/managers/main/card-sync.test.ts` ·
           create `src/plugins/managers/main/card-wants.ts` · test `src/plugins/managers/main/card-wants.test.ts` ·
           modify `src/plugins/managers/main/managers-store.ts` · test `src/plugins/managers/main/managers-store.test.ts` ·
           modify `src/plugins/mailbox/contract.ts` · modify `src/plugins/mailbox/main/policy.ts`
Trees:     wigley-ai-gui@board-card-link
Consumes:  `BoardWriter.write`, `WriteOutcome`, `CardMove`, `HeldWaitsKind` ← 03 · `sendEvent` (`main/send-event.ts`)
Produces:  `WaitsSource`, `CardWants` in `card-wants.ts`; `CardEvent`, `CardSync`, `createCardSync` in `card-sync.ts`;
           `WantsRecord`, `loadedWants`, `saveWants` in `managers-store.ts`; the `card-refused` `EventData` member and
           its `next-turn` policy — each exactly as plan.md § File Structure gives it
Decisions: wants are state, events are events (form 1797348358-0c58874d Q2) · resend after every read in which a card
           lacks a want; never skip a send on a read (design.md § The board writer) · one `card-refused` per refused
           move, to the ledger's manager, `next-turn` (form 1797349114-aca3f4ff Q2) · `card-wants.ts` holds the state
           and its pure diff; `card-sync.ts` owns every write and the persistence calls, so the wants stay testable
           without a writer · the old `cards` field in `managers.json` loads as `rows` (links of workers running across
           the upgrade survive); `saveWants` writes only the new field
Done when: the four test files pass (npm test script, filtered); typecheck errors only in files 05–07 list
Commit:    one commit for the group

## Behaviour

`createCardSync` returns one object that is both `CardWants` and `CardSync`: the wants interface for the sources,
the sync interface for the wiring. Internally keep the pure state in `card-wants.ts` (a class or factory over a
`WantsRecord` with the methods below, each returning what changed) and the I/O in `card-sync.ts`.

**Wants** (`card-wants.ts`):

- `link(row, cards)`: adds each card not yet held by the row, in order; a card that is no card id is skipped with a
  log line (as `card-links.ts` does); a card waiting to be unlinked for that row leaves `unlinks`. Changed cards: the
  added ones.
- `forget(row)`: moves the row's cards to `unlinks[row]`. `restore(isOpenRow)`: loads the record, forgets each saved
  row `isOpenRow` rejects; kept rows and pending unlinks and clears stay; every card in the record counts as changed.
- `setWaits(source, card, waits)`: `waits` non-null sets the source's want (its `kind` must be held: `answer`,
  `review`, `input`); null ends it. When that ends the last source wanting the kind on the card, the kind joins
  `clears[card]`; a set of a kind removes it from `clears`.
- The wanted entry of a kind on a card: the first source wanting it in the order `managerForm`, `workerForm`, `stage`,
  `routeGate`.
- `cardsOf`, `rowsOf` read `rows` (never a ledger read). `cardsWaitedBy(source)` lists the cards the source wants a
  waits on.
- `rename(renamed)`: rewrites every card id in `rows`, `unlinks`, `waits`, `clears`, merging a renamed id into one
  already held (as `renamedCards` in `card-links.ts` does).
- `movesOf(card)`: every move the wants make on the card — a `link` per wanted row, an `unlink` per pending unlink, a
  `waits` per wanted kind, a `clearWaits` per pending clear. `lacking(card, read)`: the subset the read does not show
  (row missing, unlinked row still present, wanted entry missing or with another text, cleared kind still present);
  `read` undefined lacks every move.

**Sync** (`card-sync.ts`):

- Nothing is sent before `start()`, which the wiring calls once the restore and the first source reconcile are done;
  `start()` sends every card's `movesOf`.
- After `start`, each wants call that changed cards sends those cards' moves at once — all of `movesOf`, not the
  lacking subset — and saves the record (a save failure is logged, never thrown).
- `read(initiativeOf)`: for each card in the wants, send `lacking(card, initiativeOf(card))`, skipping a move already
  in flight; and for each held not-yet move or event whose card's read `updated` differs from the `updated` recorded
  when it came back not-yet (or the card read appears where it was unread), send it again.
- Outcomes: `written`/`unchanged` — a pending unlink or clear leaves the record; when the outcome's card differs
  from the move's, `rename` the old id to the new one at once. `not-yet` — hold the move with the card's last read
  `updated`. `refused` — send one `card-refused` (below) and drop the want behind it: a set source want ends, a link
  drops that row's card, a pending unlink or clear leaves the record. `failed` — logged by the writer; resent at the
  next `read`.
- `event(move)`: sends `start`, `close` or `install` once; resolves with its outcome once it is `written`, `unchanged`
  or `refused` (a refused event also sends `card-refused`); a `not-yet` event is held as above and resolves when a
  resend ends; a `failed` event is resent at the next `read`; `dispose` resolves every held event `failed`.
- `rename(renamed)` (from the watch's renumbers) rewrites wants and every held move's card.
- `card-refused`: `sendEvent(mailbox, managerOf(card), body, {kind: 'card-refused', card, move, reasons})`, skipped with
  a log line when `managerOf` is null. `move` in plain words: `link worker <row>`, `unlink worker <row>`, `wait on
  <kind>`, `clear its <kind> wait`, `start it`, `close it on a worker's result`, `open an install card`. Body: one
  line `The app could not <move> on <card id>:` then each reason on its own line, then `The card stays as the ledger
  holds it; reopen it or let it be.`
- Writes go through `writer.write` one move at a time in the order sent; the writer's queue keeps them in call order.

**Store.** `WantsRecord` replaces `CardsRecord` in the file's state (load, save, the default `{rows:{}, unlinks:{},
waits:{}, clears:{}}`); a file with only the old `cards` field loads `rows` from it. `RenamedSeqRecord` is untouched.

**Mailbox.** Add `'card-refused'` to `EVENT_KINDS`, the `EventData` member, and `'card-refused': 'next-turn'` in the
policy map.

## Tests

- `card-wants.test.ts`, one table per rule: `link`/`forget`/`restore` (rows, unlinks, a gone row, a bad id);
  `setWaits` priority (`managerForm` heading over `workerForm` null for `answer`; two sources, one ending, the other's
  entry wanted); the clear tombstone (last source ends → clear pending; a new set removes it); `rename` (old id, an id
  already held, a chain); `lacking` rows (each move kind present and absent in a read; another text; undefined read).
- `card-sync.test.ts` with a fake writer recording calls and returning scripted outcomes:
  `sync_SendsNothingBeforeStart`; `wantChange_SendsEveryMoveOfTheCard ($case)`; `read_ResendsWhatTheReadLacks ($case)`
  (a lagging read: one resend, `unchanged`, nothing more on the next same read); `outcome_ ($case)` rows for written,
  unchanged, a renamed id, not-yet held then resent on a changed `updated` and not on the same one, refused sending one
  `card-refused` with the plain-words move and dropping the want, failed resent at the next read;
  `event_ResolvesWithItsOutcome ($case)` including not-yet then written after a read; `dispose_ResolvesHeldEventsFailed`;
  `restart_KeepsPendingUnlinksAndClears` (a record saved with an unlink and a clear is sent after `start`).
- `managers-store.test.ts`: the old `cards` field loads as `rows`; the wants record round-trips.

Break check: a resend that sends only on change (no read pass) fails the lagging-read row; a refused want kept fails
the second-read row of the refused case; a not-yet resent on every read fails the same-`updated` row.

## Premises

## Proof
