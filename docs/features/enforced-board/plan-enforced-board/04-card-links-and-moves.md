# 04 — Card links and moves

Status: done
Type: Task
Rung: deep · carries `cards` from chat's `start_session` across the plugin boundary and persists links in `managers.json` (save data)
Wave: 2 · Depends on: 03
Plan: [plan.md](plan.md)

Files:
- create `src/plugins/managers/main/card-links.ts` · test `src/plugins/managers/main/card-links.test.ts`
- create `src/plugins/managers/main/card-moves.ts` · test `src/plugins/managers/main/card-moves.test.ts`
- modify `src/plugins/managers/main/managers-store.ts` · test `src/plugins/managers/main/managers-store.test.ts`
- modify `src/plugins/chat/contract.ts`
- modify `src/plugins/chat/main/start-session-tool.ts` · test `src/plugins/chat/main/start-session-tool.test.ts`
- modify `src/plugins/chat/main/chat-sessions.ts` · test `src/plugins/chat/main/chat-sessions.test.ts`

Consumes:  `CardId`, `CardMove`, `cardRefOf` ← 03 · `BoardWriter.apply` ← 03 · `HeldRound` (`src/plugins/forms/contract.ts`, in the tree)
Produces:
- in `src/plugins/managers/main/card-moves.ts`:
  - `export type BoardEvent = { kind: 'turnStarted' } | { kind: 'stageHeld' } | { kind: 'stageReleased' } | { kind: 'sentBack' } | { kind: 'formWithUser'; open: boolean } | { kind: 'result'; text: string; pushed: boolean; installNeeded: boolean } | { kind: 'closed' };`
  - `export function cardMovesOf(event: BoardEvent, cards: readonly CardId[]): CardMove[]`
  - `export function isFormWithUser(held: readonly HeldRound[] | undefined, hasOpenForm: boolean): boolean`
- in `src/plugins/managers/main/card-links.ts`:
  - `export interface CardLinks { link(row: string, cards: readonly CardId[]): void; cardsOf(row: string): readonly CardId[]; rowsOf(card: CardId): readonly string[]; forget(row: string): void; restore(isOpenRow: (row: string) => boolean): void; rename(renamed: ReadonlyMap<CardId, CardId>): void; }`
  - `export function createCardLinks(deps: { store: Pick<ManagersStore, 'loadedCards' | 'saveCards'>; apply(moves: readonly CardMove[]): Promise<void>; log: PluginLog }): CardLinks`
- in `src/plugins/managers/main/managers-store.ts`, `ManagersStore` gains:
  - `loadedCards(): Readonly<Record<string, readonly CardId[]>>`
  - `saveCards(cards: Readonly<Record<string, readonly CardId[]>>): Promise<void>`
  - `loadedRenamedSeq(): Readonly<Record<string, number>>`: ledger → the last renumber `seq` the app applied; the held
    map, what the last good `load` read or the last `saveRenamedSeq` was given, `{}` before either (D6)
  - `saveRenamedSeq(seqs: Readonly<Record<string, number>>): Promise<void>`
- in `src/plugins/chat/contract.ts`: `LaunchRequest` gains `cards?: readonly string[]`; `ChatMainEvents.sessionOpened`
  gains `cards?: readonly string[]`
- `start_session` input `cards?: string[]` (`START_SESSION_TOOL.inputSchema`)

Decisions:
- **`cardMovesOf`** is pure and returns `[]` for an empty `cards`. Per event, in `cards` order:

  | event | moves per card |
  |---|---|
  | `turnStarted` | `start` |
  | `stageHeld` | `waits` `{ kind: 'review', text: null }` |
  | `stageReleased` | `waits` null, `clears: 'review'` |
  | `sentBack` | `waits` null, `clears: 'review'`, then `start` |
  | `formWithUser` open | `waits` `{ kind: 'answer', text: null }` |
  | `formWithUser` closed | `waits` null, `clears: 'answer'` |
  | `result`, `pushed` | `close` with `evidence: text` |
  | `result`, not `pushed` | none: the manager closes it by hand |
  | `closed` | none: a worker's close leaves its card open (the unlink is `CardLinks.forget`'s) |

  `cardMovesOf` makes no install move, whatever `installNeeded` says: task 06's completion notice owns the install
  card (D4), and 09 sets `installNeeded` from 06's `installNeededOf`. `pushed` is the all-pushed rule (D2): at least
  one root, none `unknown`, no unpushed commit since the merge base; a result that is not all pushed leaves the card
  in progress for the manager to close. `stageReleased` is a variant plan.md's first `BoardEvent` lacked: without it a
  card keeps `waits review` after the reviewer approves the plan. Every clear names the kind its event set (`clears`,
  03's no-op rule), since a card's waits has several writers: another linked row, 06's form cards, 05's route gate.
  A `result` closes the card whatever waits remain.
- **A card linked to several rows** closes only on the pushed `result` of its last open linked row: 09 drops from a
  result's `cards` each card whose `rowsOf` names another row still open, and logs
  `card kept open: <card> still worked by <title>`. The manager closes a card left open when that other row ends
  without a result.
- **`isFormWithUser`** is true when `hasOpenForm` and `held` holds no round: a linked worker's round is held
  `before-user` for its manager's review before it shows, and `after-user` once the user's answers wait for that
  review, so an open round with no held round is the one in front of the user (`formsHeldSlot`'s doc,
  `src/plugins/forms/contract.ts:973-994`; `FormsMainExports.hasOpenForm`, `:916-928`). Forms exposes no event for a
  round reaching or leaving the user; task 09 reads this on each change of the worker's `forms.held` key and at each
  of its tool calls finishing and turn ends, and turns a change into `formWithUser`.
- **`CardLinks`** holds worker row → card ids, in link order. `rowsOf(card)` lists every row holding the card, in
  insertion order of rows.
  - `link(row, cards)`: each card `cardRefOf` cannot read is dropped with one log line
    (`card link skipped: <card> is no card id`); a card the row already holds is skipped. When any card is new, the
    map is saved through `store.saveCards` and `apply` gets one `{ card, kind: 'link', row }` per new card, in order.
    A save or apply rejection is logged (`card links not saved: …`), never thrown.
  - `forget(row)`: a row with cards is dropped, the map saved, and `apply` gets one `unlink` per card. A row with none
    does nothing.
  - `restore(isOpenRow)`: merges `store.loadedCards()` under the current map (a row the current map holds keeps its
    current cards), then forgets, as `forget` does, each restored row `isOpenRow` answers false for, and gives `apply`
    one `link` per card of each kept row (the writer skips a card whose `rows` already hold the row), so a `link`
    whose intake write failed last run reaches the ledger now. Called once, after the managers file loads and chat's
    restore settles, and before the initiatives watch's first list (task 09 wires the watch's `ready` dep, 03, to
    settle after `restore`): `rename` before `restore` would rewrite an
    empty map while the kept seq moved past the entry, and the stale ids would come back from the file.
  - `rename(renamed)` (D6): every row holding an old id of the map holds its new id in its place, in the same position
    (a row that already holds the new id drops the old one). When any row changed, the map is saved through
    `store.saveCards`; nothing goes to `apply`, since intake's merge already renumbered the `link` events with their
    card. A map naming no linked card does nothing. 09 wires `BoardWriter`'s `renamed` dep to it; the watch (03) calls it
    with one renumber per call, in `seq` order, so a chain `I12 → I13 → I14` resolves step by step.
  - It writes nothing to intake itself: every write is a `CardMove` through `apply`, which is `BoardWriter.apply`.
  - Why the map is kept beside the ledger's `card.rows`: the watch reads a ledger on its own cadence, so a `link`
    followed at once by `turnStarted` would find no row in the snapshot yet, and a manager's worker may hold a card in
    a ledger the watch does not read. The map is the app's record of its links; the ledger's `rows` follow it, and
    `restore` re-sends the links each start.
  - Who gets linked is 09's call: only a row started by a real manager (`startedBy`) that became that manager's
    worker; 09 sends `turnStarted` right after the link, since the first turn may start before `sessionOpened`. A row
    that closes before `sessionOpened` is never linked, and its cards stay as they were.
- **Persisted in `managers.json`** under a top-level `cards` key, `{ "<workerRowId>": ["<ledger>/I<n>", …] }`:
  - `load()` keeps its signature and also reads `cards`: a missing key reads `{}`; an entry whose value is not an
    array of strings `cardRefOf` reads is dropped, without failing the load. `loadedCards()` gives the held map: what the last good
    `load` read or the last `saveCards` was given, `{}` before either (a good `load` replaces a value `saveCards` only
    held before it). A top-level `renamedSeq`, `{ "<ledger>": <n> }`, reads the same way: a missing key reads
    `{}`; an entry whose value is not a non-negative integer is dropped, without failing the load.
  - The store holds the last state, cards and renumber seqs it loaded or was asked to save. `save(state)` writes
    `{ managers, workers, ended, cards, renamedSeq }` with the held cards and seqs; `saveCards(cards)` and
    `saveRenamedSeq(seqs)` write the held state with the new value. All run on the store's one write queue.
  - Before a good `load` or a `save`, `saveCards` and `saveRenamedSeq` only hold their value for the next write: the
    store never writes a file whose managers it has not read, so a run whose load failed (start's `savesNothing`)
    writes no cards or seqs either. Their promise resolves.
- **`start_session` `cards`**:
  - schema: `cards: { type: 'array', items: { type: 'string' }, description: "Ids of the Initiatives cards the new session works on, each \`<ledger>/I<n>\` (managers/I29), \`<ledger>\` being the ledger name \`intake ledgers\` lists, not an alias; a manager's worker is linked to them." }`
  - card ids carry the ledger name `intake ledgers` lists, the folder name the watch keys ledgers by. An alias is not
    resolved: a card id with an alias links a card no ledger read finds, so its moves write to intake, which resolves
    the alias, but `initiativeOf` and the Initiatives section never match it.
  - the tool description gains one sentence: ``"`cards` names the cards the session works on; the app links the session to them."``
  - missing or null → no cards; an empty array → no cards; anything but an array of non-blank strings is the error
    `cards must be a list of card ids, such as managers/I29.` and launches nothing. Chat checks only the shape: what a
    card id is belongs to managers (`cardRefOf`).
  - the request carries `cards` beside `startedBy`. In `chat-sessions.ts`, `cards` follows `startedBy`'s path: the
    opening record (`startedBy: request.startedBy ?? null`, ~:5203, and its types ~:969, ~:4202), the row's
    `pendingOpened` (~:751, set ~:3070 and ~:4240) and `emitSessionOpened` (~:3256), which adds `cards` only when
    non-empty. Chat does not save it, as it does not save `startedBy`, and a prepared launch ignores it.
- Managers reads `cards` only from the `chat.sessionOpened` event (chat's contract); nothing in managers imports chat's
  main code, and nothing in chat imports managers.

GIVEN a `result` with `pushed` and `installNeeded` WHEN `cardMovesOf` runs over two cards THEN it returns close, close and no install move
GIVEN a `result` that is not `pushed` WHEN `cardMovesOf` runs THEN it returns no move and the cards stay in progress
GIVEN rows `w1` and `w2` linked to `managers/I12` WHEN `rename` gets `managers/I12 → managers/I14` THEN both rows hold `managers/I14` in its place, the map is saved once, and `apply` is not called
GIVEN `sentBack` WHEN `cardMovesOf` runs THEN each card gets waits null then start
GIVEN a held `before-user` round and an open form WHEN `isFormWithUser` runs THEN it is false
GIVEN row `w` linked to `managers/I29` WHEN `link('w', ['managers/I29', 'bad'])` runs THEN nothing is saved or applied and one line names `bad`
GIVEN a `managers.json` with `cards: { "w": ["managers/I3", 7] }` WHEN `load` runs THEN the state loads and `loadedCards()` holds no `w`
GIVEN a store whose load rejected WHEN `saveCards` or `saveRenamedSeq` runs THEN no file is written
GIVEN a `managers.json` with `renamedSeq: { "managers": 4, "auri": "x" }` WHEN `load` runs THEN `loadedRenamedSeq()` is `{ managers: 4 }`
GIVEN `saveRenamedSeq({ managers: 5 })` after a good load WHEN a new store loads the same file THEN `loadedRenamedSeq()` is `{ managers: 5 }`
GIVEN `start_session` with `cards: ['managers/I29']` WHEN the launch opens its row THEN `sessionOpened` carries `cards: ['managers/I29']` and `startedBy`

Tests:
- `card-moves.test.ts` `cardMovesOf_MapsEachEvent` — one table, a row per line of the event table above plus: empty
  cards → `[]`; pushed result with `installNeeded`, two cards (closes only)
- `card-moves.test.ts` `isFormWithUser_ReadsHeldAndOpen` — rows: open, none held → true; open, before-user → false;
  open, after-user → false; closed → false
- `card-links.test.ts` `link_SavesAndAppliesNewCards` (rows: two new cards → one save, two `link` moves in order; a
  card the row holds plus one new → one save, one move; only held cards → no save, no apply), `link_DropsBadIds`,
  `forget_UnlinksEachCard` (rows: a row with two cards → save, two `unlink`; a row with none → no save, no apply),
  `restore_MergesUnderCurrentAndForgetsGoneRows` (rows: a current row keeps its cards over the file's; a file row
  `isOpenRow` rejects is forgotten with `unlink`s; a kept file row's cards are re-sent as `link`s),
  `rowsOf_ListsEveryHolder`, `saveFailure_IsLogged`,
  `rename_RewritesLinkedIds` (rows: two rows holding the old id; a row holding both old and new; a map naming no
  linked card: no save; `apply` never called)
- `managers-store.test.ts` `cards_RoundTrip` — rows: save then saveCards writes both; saveCards before load writes
  nothing and resolves; `loadedCards()` after saveCards gives the saved map; bad entry dropped on load; file without
  `cards` reads `{}`
- `managers-store.test.ts` `renamedSeq_RoundTrip` — rows: save then saveRenamedSeq writes both and a new store reads the
  seq back; saveRenamedSeq before load writes nothing; a non-integer entry dropped on load; file without `renamedSeq`
  reads `{}`; saveCards after saveRenamedSeq keeps the seqs
- `start-session-tool.test.ts` existing argument table gains rows: `cards` list passed in the request; `cards: []`
  and `cards: null` pass none; `cards: 'x'`, `cards: ['']` and `cards: [' ']` fail with the error text above
- `chat-sessions.test.ts` the existing `sessionOpened` `startedBy` test gains rows: launch with cards emits them;
  launch without cards has no `cards` key
Done when: `npm run typecheck` and `npm run lint` pass (its changelog step excepted until 13: plan.md § Tasks); the test gate runs the tests above
Commit:    one commit for the group

## Proof

Commit 079f1322d · proof: diff read: CardLinks, createCardLinks, BoardEvent, cardMovesOf, isFormWithUser, store loadedCards/saveCards/loadedRenamedSeq/saveRenamedSeq, chat cards present; typecheck at e2e5cc7f6 passed · concerns: CardLinks doc comment seven lines; managers.json descriptions in start.ts and manifest.ts omit the new keys (09, 13); every save now writes cards and renamedSeq
