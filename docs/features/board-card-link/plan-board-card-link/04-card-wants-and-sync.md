# 04 — Card wants and the card sync

Status: done
Type: Task
Rung: deep · async writes, persistence across restarts, and a resend loop that must settle
Wave: 2 · Depends on: 03
Plan: [plan.md](plan.md)

Files:     create `src/plugins/managers/main/card-sync.ts` · test `src/plugins/managers/main/card-sync.test.ts` ·
           create `src/plugins/managers/main/card-wants.ts` · test `src/plugins/managers/main/card-wants.test.ts` ·
           modify `src/plugins/managers/main/managers-store.ts` · test `src/plugins/managers/main/managers-store.test.ts` ·
           modify `src/plugins/mailbox/contract.ts` · modify `src/plugins/mailbox/main/policy.ts` · test
           `src/plugins/mailbox/main/policy.test.ts`
Trees:     wigley-ai-gui@board-card-link
Consumes:  `BoardWriter.write`, `WriteOutcome`, `CardMove`, `HeldWaitsKind`, `HeldWaits` ← 03 · `sendEvent`
           (`main/send-event.ts`, signature `(mailbox, rowId, body, data, notSent, sent?)`)
Produces:  `WaitsSource`, `CardWants` in `card-wants.ts`; `CardEvent`, `CardSync`, `createCardSync` in `card-sync.ts`;
           `WantsRecord`, `loadedWants`, `saveWants` in `managers-store.ts`; the `card-refused` `EventData` member and
           its `next-turn` policy — each exactly as plan.md § File Structure gives it
Decisions: wants are state, events are events (form 1797348358-0c58874d Q2) · resend after every read in which a card
           lacks a want; never skip a send on a read (design.md § The board writer) · one `card-refused` per refused
           `link`, `close` or `install`, to the ledger's manager, `next-turn` (form 1797349114-aca3f4ff Q2, narrowed in
           the cold read: design.md § Refused moves) · the wants are the whole truth for the held kinds (plan.md
           Decisions) · `card-wants.ts` holds the state and its pure diff; `card-sync.ts` owns every write and the
           persistence calls, so the wants stay testable without a writer · `managers.json`'s `wants` field holds the
           record; a file with only the old `cards` field loads it as `rows` (links of workers running across the
           upgrade survive), `wants` wins when both are present; `saveWants` writes only `wants`
Done when: the five test files pass (npm test script, filtered); typecheck errors only in files 05–07 list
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
- `setWaits(source, card, waits)`: `waits` non-null sets the source's want; null ends it; a want equal to the one held
  (same kind and text) changes nothing. A source replacing its want with another kind ends the old kind as null does.
  When ending a want leaves no source wanting that kind on the card, the kind joins `clears[card]`; a set of a kind
  removes it from `clears`.
- The wanted entry of a kind on a card: the first source wanting it in the order `managerForm`, `workerForm`, `stage`,
  `routeGate`.
- `cardsOf`, `rowsOf` read `rows` (never a ledger read). `cardsWaitedBy(source)` lists the cards the source wants a
  waits on.
- `rename(renamed)`: rewrites every card id in `rows`, `unlinks`, `waits`, `clears`, merging a renamed id into one
  already held (as `renamedCards` in `card-links.ts` does).
- `movesOf(card)`: every move the wants make on the card — a `link` per wanted row, an `unlink` per pending unlink, a
  `waits` per wanted kind, a `clearWaits` per pending clear. `lacking(card, read)`: the subset the read does not show
  (row missing, unlinked row still present, wanted entry missing or with another text, cleared kind still present),
  plus a `clearWaits` for each entry of a held kind in the read that no source wants (the whole-truth rule); `read`
  undefined lacks every move of `movesOf`. A pending unlink or clear the read shows satisfied leaves the record.

**Sync** (`card-sync.ts`):

- Before `start()`, nothing is sent: `read` does nothing, and `event` calls are held and sent at `start()` in call
  order. The wiring calls `start()` once the restore and the first source reconcile are done; `start()` sends every
  card's `movesOf`, then the held events.
- **Held moves.** A move or event that came back `not-yet` is held with the card's last read `updated`. A held move is
  skipped by every send below, and only a read whose `updated` for that card differs from the recorded one (or whose
  read shows the card where it was unread) sends it again. A move already running is skipped the same way.
- After `start`, each wants call that changed cards sends those cards' moves at once — all of `movesOf` but the held
  ones, not the lacking subset — and saves the record.
- `read(initiatives)` (every item of a listed snapshot; Run log ruling after 04): for each card in the wants, and each
  card showing a held-kind mark, send `lacking(card, <its read>)` but the held and running moves; and release the held moves whose card's `updated` changed, as above.
- Outcomes: `written`/`unchanged` — a pending unlink or clear leaves the record; when the outcome's card differs from
  the move's, `rename` the old id to the new one at once. `not-yet` — hold the move. `refused` — drop the want behind it
  (a set source want ends, a link drops that row's card, a pending unlink or clear leaves the record); for a `link`
  send one `card-refused` (below); for `waits`, `clearWaits` and `unlink` log one line (`card sync: <move> on <card>
  refused: <reasons>`) and send no message. `failed` — logged by the writer; resent at the next `read`.
- **Saving.** Every record change saves it — a wants call, an outcome that drops a want or a pending entry, a rename,
  a read that finds a pending entry satisfied. A save failure is logged, never thrown.
- `event(move)`: sends `start`, `close` or `install` once; the promise resolves with its first outcome, whatever it
  is. A `not-yet` event stays held and is resent on a changed `updated`, a `failed` one at the next `read`; a later
  outcome of a resent event is logged (`card sync: <move> on <card> later <outcome kind>`). A refused `close` or
  `install` sends `card-refused`; a refused `start` is logged as a waits refusal is. A second event of the same card
  and kind while one is held joins the held one and resolves with its first outcome. `dispose` drops the held events.
  Events are not persisted.
- `rename(renamed)` (from the watch's renumbers) rewrites wants and every held move's and event's card, and saves.
- `card-refused`: `sendEvent(mailbox, managerOf(card), body, {kind: 'card-refused', card, move, reasons}, (reason) =>
  log('card sync: card-refused to <row> not sent: <reason>'))`, skipped with a log line when `managerOf` is null.
  `managerOf` returns the manager's row id. `move` in plain words, as design.md § Refused moves gives them: `link
  worker <row>`, `close it on a worker's result`, `open an install card`. Body: one line `The app could not <move> on
  <card id>:` then each reason on its own line, then `The card stays as the ledger holds it; reopen it or let it be.`
- Writes go through `writer.write` one move at a time in the order sent; the writer's queue keeps them in call order.

**Store.** `WantsRecord` replaces `CardsRecord` in the file's state (load, save, the default `{rows:{}, unlinks:{},
waits:{}, clears:{}}`) under the field `wants`; a file with only the old `cards` field loads `rows` from it. Loading
validates as `cardsOf` does today: a bad card id, an unknown source key or a kind outside `HeldWaitsKind` is dropped.
`RenamedSeqRecord` is untouched.

**Mailbox.** Add `'card-refused'` to `EVENT_KINDS`, the `EventData` member, and `'card-refused': 'next-turn'` in the
policy map.

## Tests

- `card-wants.test.ts`, one table per rule: `link`/`forget`/`restore` (rows, unlinks, a gone row, a bad id);
  `setWaits` (priority: `managerForm` heading over `workerForm` null for `answer`; two sources, one ending, the other's
  entry wanted; an equal want changes nothing; a source switching `review` → `answer` queues the `review` clear); the
  clear tombstone (last source ends → clear pending; a new set removes it); `rename` (old id, an id already held, a
  chain); `lacking` rows (each move kind present and absent in a read; another text; undefined read; a held-kind entry
  no source wants → `clearWaits`; an `install` or `pick` entry no source wants → nothing; a pending clear the read shows
  done leaves the record).
- `card-sync.test.ts` with a fake writer recording calls and returning scripted outcomes:
  `sync_HoldsEverythingUntilStart` (a want change and an event before start send nothing; at start the moves, then the
  event); `wantChange_SendsEveryMoveOfTheCard ($case)` (including a card with a held not-yet move: not resent);
  `read_ResendsWhatTheReadLacks ($case)` (a lagging read: one resend, `unchanged`, nothing more on the next same read);
  `outcome_ ($case)` rows for written, unchanged, a renamed id, not-yet held then resent on a changed `updated` and not
  on the same one, a refused link sending one `card-refused` (body and move words asserted) and dropping the want, a
  refused waits and a refused unlink logged with no message and dropped, `managerOf` null logged with no send, failed
  resent at the next read; `event_ResolvesWithItsFirstOutcome ($case)`: written, unchanged, refused close (one
  `card-refused`, `close it on a worker's result`), refused install (`open an install card`), not-yet (resolves
  not-yet; a later written is logged), failed (resolves failed; resent at the next read), a second close joining a held
  one; `rename_RewritesHeldMoves`; `save_ ($case)`: after an outcome drops a want, after a rename, a failing save
  logged; `restart_KeepsPendingUnlinksAndClears` (a record saved with an unlink and a clear is sent after `start`).
- `managers-store.test.ts`: the old `cards` field loads as `rows`; `wants` wins over `cards`; the wants record
  round-trips; a bad id, source or kind is dropped on load.
- `policy.test.ts`: rows `{kind: 'card-refused', copy: false, expected: 'next-turn'}` and its copy row, as the
  neighbouring kinds have.

Break check: a resend that sends only on change (no read pass) fails the lagging-read row; a refused want kept fails
the second-read row of the refused case; a not-yet resent on every read fails the same-`updated` row; a refused
waits sending a message fails its row.

## Premises

| Premise | Tree | Kind | Verdict | Evidence |
|---|---|---|---|---|
| `sendEvent(mailbox, rowId, body, data, notSent, sent?)` in `main/send-event.ts`, `mailbox: Pick<MailboxMainExports, 'send'>` | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/send-event.ts` 7–14 |
| `MailboxMainExports.send` exists | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/mailbox/contract.ts` 376–377 |
| `PluginLog` type exists | wigley-ai-gui@board-card-link | tree | holds | `src/contracts/log.ts` 5 |
| `card-links.ts` skips a card that is no card id with a log line | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/card-links.ts` link(): `cardRefOf(card) === null` → `card link skipped: … is no card id` |
| `renamedCards` in `card-links.ts` merges a renamed id into one already held | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/card-links.ts` `renamedCards`: drops the old id when `cards` already holds the new one |
| `CardLinks` interface has `link`, `forget`, `cardsOf`, `rowsOf`, `restore(isOpenRow)`, `rename` to carry into `CardWants` | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/card-links.ts` `CardLinks` interface |
| `managers-store.ts` holds `CardsRecord`, `loadedCards`, `saveCards`, a saved `cards` field in `managers.json`, and `RenamedSeqRecord` | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/managers-store.ts` 12, 15, 18, 45–49, 63, 234 |
| store load validates card lists as `cardsOf` does (drops entries with a bad card id) | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/managers-store.ts` 155–173: `isCardList` with `cardRefOf`, `cardsOf` filters |
| `ManagersStore` type exists for `Pick<ManagersStore, 'loadedWants' \| 'saveWants'>` | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/managers-store.ts` 36 |
| only `card-links.ts`, `managers-store.ts` and their tests use `loadedCards`/`saveCards`/`CardsRecord` (typecheck errors stay in 04's and 07's files) | wigley-ai-gui@board-card-link | tree | holds | `git grep` at ccde61267: `src/plugins/managers/main/card-links.ts`, `card-links.test.ts`, `managers-store.ts`, `managers-store.test.ts` only; 07 deletes card-links and owns `start.ts` |
| mailbox `EVENT_KINDS` list and `EventData` union exist to extend | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/mailbox/contract.ts` 20–37, 107 |
| `next-turn` is a `Delivery` and the policy map is keyed per kind | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/mailbox/contract.ts` 245; `src/plugins/mailbox/main/policy.ts` 3–27 (`DIRECT_DELIVERY: Record<MailKind, Delivery>`, the only exhaustive map over kinds in src) |
| `policy.test.ts` has `{kind, copy, expected}` rows and copy rows as the neighbouring kinds have | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/mailbox/main/policy.test.ts` 24–101; copy rows exist for `stage-held`, `stage-sent-back`, `stage-released` (most event kinds have none); a `next-turn` copy resolves `next-turn` per `policy.ts` `deliveryByKind` |
| `Initiative.updated` exists for the held-move release check | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/contract.ts` 146 (`updated: string`, the tool's ISO time) |
| `cardRefOf` / `CardId` exist for the card-id check | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/contract.ts` 45, 54 |
| npm `test` (vitest) and `typecheck` (tsc) scripts exist | wigley-ai-gui@board-card-link | tree | holds | `package.json` 22–23 |
| design.md § The board writer: resend after every read in which a card lacks a want; a read never decides a send | wigley-ai-gui@board-card-link | tree | holds | `docs/features/managers/design.md` 224–278 |
| design.md § Refused moves: one `card-refused` per refused link/close/install, `next-turn`, the move words `link worker <row>`, `close it on a worker's result`, `open an install card`; refused start/waits/clear/unlink logged and dropped | wigley-ai-gui@board-card-link | tree | holds | `docs/features/managers/design.md` 358–372 |
| the wants are the whole truth for held kinds (cleared when no part wants them) | wigley-ai-gui@board-card-link | tree | holds | `docs/features/managers/design.md` 370–372; plan.md Decisions |
| `BoardWriter.write`, `WriteOutcome`, `CardMove` (with `clearWaits`), `HeldWaitsKind`, `HeldWaits` produced by 03 | plan | sibling | holds | `03-board-writer-runner.md` Produces, "each exactly as plan.md § File Structure gives it" |
| the writer's queue keeps writes in call order | plan | sibling | holds | `03-board-writer-runner.md` Decisions: one run at a time in call order (`createSerialQueue`); tree `src/plugins/managers/main/board-writer.ts` 11, 65 |
| a `failed` outcome is logged by the writer | plan | sibling | holds | `03-board-writer-runner.md` What changes: `failed` logged once per distinct line (`logOnce`) |
| `managerOf(card)` returns the manager's row id, supplied by the wiring | plan | sibling | holds | `07-wire-the-sync.md` 32–34 |
| form 1797348358-0c58874d Q2: wants are state, events stay events | world | world | holds | round file: Q2 "Keep sending what the app owes", answer choice 1 (recommended), answered by the user |
| form 1797349114-aca3f4ff Q2: refused move reaches the manager through the mailbox, once per refused move | world | world | holds | round file: Q2 "A move intake refuses for good", choice 1 (recommended), settled by the reviewer (manager) citing managers/D29, not the user directly; narrowing to link/close/install is from the cold read, recorded in design.md § Refused moves |

## Proof

Commit ada04c7a4 · proof: Diff read: WaitsSource, CardWants, CardEvent, CardSync, createCardSync, WantsRecord, loadedWants, saveWants, card-refused EventData member and next-turn policy present; oxfmt and oxlint clean (two no-useless-spread warnings); typecheck: two errors at card-wants.ts 447-448 (renamed.get possibly undefined), fixed in the read fix pass · concerns: whole-truth rule reached only cards the wants name (ruled: read takes every item); extra exports createWantsState/WantsState/ReadCard/WAITS_SOURCES/isHeldWaitsKind; lacking split into lacking and dropSettled; a held move whose want ended stays held until its card changes; dispose resolves pending events failed
