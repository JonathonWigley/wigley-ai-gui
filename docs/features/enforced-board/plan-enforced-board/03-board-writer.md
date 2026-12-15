# 03 — Board writer and card model

Status: done
Type: Task
Rung: deep · crosses into the intake tool's JSON format and runs its writes serially with an in-memory overlay (async, data format)
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:
- create `src/plugins/managers/main/board-writer.ts`
- test `src/plugins/managers/main/board-writer.test.ts`
- modify `src/plugins/managers/contract.ts`
- modify `src/plugins/managers/contract.test-support.ts`
- modify `src/plugins/managers/main/intake-state.ts`
- test `src/plugins/managers/main/intake-state.test.ts`
- modify `src/plugins/managers/main/initiatives-watch.ts`
- test `src/plugins/managers/main/initiatives-watch.test.ts`
- modify `src/plugins/managers/main/selftest-fixture.ts`
- test `src/plugins/managers/main/selftest-fixture.test.ts`
- modify `src/plugins/managers/page/hub-sections.ts` · `src/plugins/managers/layouts/layout.d.ts` · `src/plugins/managers/page/demo-steps.ts`
- test `src/plugins/managers/page/hub-sections.test.ts` · `src/plugins/managers/page/initiatives-model.test.ts` ·
  `src/plugins/managers/page/start.test.ts` · `src/plugins/managers/main/manager-flow.test.ts` ·
  `src/plugins/managers/main/start.test.ts` (only the `Initiative` builders at :1217 and :4584 gain the new fields)

Consumes:  nothing from another task's code. It writes to the intake command lines and `show --json` version 2 that
           plan.md § File Structure names (task 02 builds them); the app runs the tool as a program, so this task
           compiles and passes its tests on fakes, and task 14 is where both run together.
Produces:
- in `src/plugins/managers/contract.ts`:
  - `export type CardId = string;` (`<ledger>/I<n>`, such as `managers/I29`)
  - `export function cardIdOf(ledger: string, id: string): CardId`
  - `export function cardRefOf(card: CardId): { ledger: string; id: string } | null` (null for anything not
    `<ledger>/I<n>`: a ledger with no `/` and no whitespace, then `/I` and digits)
  - `export const INITIATIVE_WAITS_KINDS = ['answer', 'review', 'input', 'pick', 'install'] as const;`
  - `export type CardWaits = InitiativeWaits;` (one shape: what a `CardMove` writes is what the reader gives back)
  - `export type CardMove = { card: CardId } & ({ kind: 'start' } | { kind: 'waits'; waits: CardWaits | null; clears?: CardWaits['kind'] } | { kind: 'close'; evidence: string } | { kind: 'link'; row: string } | { kind: 'unlink'; row: string } | { kind: 'install'; text: string });`
    (an `install` move's `card` is the source card: the new card opens in its ledger with `--source <card>`)
  - `export interface InitiativeOrigin { ledger: string; id: CardId; words: string }` (`id` is the source card id,
    `<ledger>/I<n>`, as task 02 writes it)
  - `Initiative.id` is a `CardId`, `<ledger>/I<n>` (it was the bare item id)
  - `Initiative.state`: `'captured' | 'new' | 'routed' | 'in progress' | 'offered' | 'parked' | 'done' | 'dropped' | 'moved'`
  - `Initiative` gains `rows: readonly string[]`, `until: 'reset' | null`, `origin: InitiativeOrigin | null`,
    `closed: number | null` (epoch ms of the close that made it `done`, null otherwise), `unrouted: boolean`
  - `export const UNROUTED_PREFIX = 'Unrouted'`: `unrouted` is
    `state === 'captured' && waits?.kind === 'input' && waits.text` starting with `UNROUTED_PREFIX` (05's
    `UNROUTED_WAITS` text starts with it; the route gate is its one writer)
  - `needsYou(initiative)`: `(initiative.open || initiative.unrouted) && initiative.waits !== null`; `needYouCount`
    keeps counting through `needsYou`, so it counts an unrouted captured card too (D5)
- in `src/plugins/managers/main/board-writer.ts`:
  - `export interface BoardWriter { capture(ledger: string, text: string, source: string): Promise<CardId>; apply(moves: readonly CardMove[]): Promise<void>; renamed(renamed: ReadonlyMap<CardId, CardId>): void; }`
  - `export function createBoardWriter(deps: { processes: Pick<ProcessRunner, 'run' | 'resolveProgram'>; initiativeOf(card: CardId): Initiative | null; renamed(renamed: ReadonlyMap<CardId, CardId>): void; log: PluginLog }): BoardWriter & Disposable`
- in `src/plugins/managers/main/initiatives-watch.ts`:
  - `export function initiativeOf(snapshot: InitiativesSnapshot, card: CardId): Initiative | null` (the initiative of
    the ledger's last good read whose `id` equals `card`; null for an unknown ledger or item, or a card id `cardRefOf`
    cannot read)
  - `InitiativesWatch` gains `refresh(ledgers?: readonly string[]): Promise<InitiativesSnapshot>` (D10)
  - `createInitiativesWatch`'s deps gain `renamed(renamed: ReadonlyMap<CardId, CardId>): void` (D6, one renumber per
    call), `renamedSeq: { of(ledger: string): number | null; set(ledger: string, seq: number): void }` (the kept last
    applied `seq` per ledger, null for none; 09 wires it to `ManagersStore.loadedRenamedSeq()` / `saveRenamedSeq()`, 04)
    and `ready: Promise<unknown>` (the watch's first list waits for it; 09 wires it)
  - in `src/plugins/managers/main/intake-state.ts`, `LedgerShowRead`'s `ok` variant gains
    `renamed: readonly { seq: number; from: string; to: string }[]`
- in `src/plugins/managers/contract.test-support.ts`: `intakeOpen(state)` true for new, routed, in progress and offered

Decisions:
- **Reuse the watch's program seam.** `createBoardWriter` resolves `intake` with `processes.resolveProgram('intake')`
  and runs `processes.run(program.command, [...program.args, ...args], { timeoutMs: 30_000, signal })`, as
  `initiatives-watch.ts` does (`run`, `RUN_TIMEOUT_MS`). A found program is kept for later writes; a null lookup is
  not kept, so the next write looks again. Start passes the same `processes` the watch gets, so a self-test or drive
  run writes only to the fixture's stand-in, never the user's ledgers.
- **One write at a time.** Every `capture` and every `apply` runs on one `createSerialQueue()` from
  `src/shared/serial-queue.ts`, in call order; an `apply` runs its moves in array order inside one queue step.
- **Move → command** (each `<ledger>` and `<id>` from `cardRefOf(move.card)`; a move whose card does not read is
  logged `board move skipped: <card> is no card id` and skipped):

  | move | intake arguments |
  |---|---|
  | `start` | `update <ledger> <id> --state "in progress" --actor app` |
  | `waits` with a value | `update <ledger> <id> --waits <kind> <text, '' for null> --actor app` |
  | `waits` null | `update <ledger> <id> --waits none --actor app` |
  | `close` | `close <ledger> <id> --evidence <evidence> --actor app` |
  | `link` | `link <ledger> <id> --row <row>` |
  | `unlink` | `unlink <ledger> <id> --row <row>` |
  | `install` | `add <ledger> --request <text> --title <installTitle> --route follow-up --source <card> --waits install <text> --actor app` |

  `installTitle`: replace each run of whitespace in `text` (`\s+`, newlines included) with one space, trim, then
  return `Install: ` followed by that text cut by `cutToCodePoints` so the whole title is at most 40 code points
  (intake's title limit).
  `--request` stays: `intake add` requires it (`intake`, `add.add_argument("--request", required=True)`), which the
  bare command of plan.md's D1 leaves out.
  `"in progress"` is one argument, never shell-joined: `run` takes an argument array.
- **No-op moves write nothing**, read against `initiativeOf(card)` with the writer's overlay (next bullet) applied.
  A card `initiativeOf` does not know is written as asked:
  - `start` only on a card in state `new`, `routed` or `parked` (a worker that starts on a parked card takes it up)
  - `waits` only on a card that is open or `captured`, and only when the waits differ from the card's (kind and text);
    a `waits` null move carrying `clears` writes only when the card's current waits kind is `clears`, so one writer's
    clear never removes waits another writer set on the same card (a card linked to two rows, 06's form-card `answer`,
    05's unrouted `input`)
  - `close` only on an open card
  - `link` only when `rows` lacks the row; `unlink` only when `rows` holds it
  - `install` always writes
- **Overlay.** Right after a write exits 0, the writer records what it changed for that card (state, waits, rows) with
  the `updated` the card had when the write ran. Each later no-op check reads the card with the overlay applied. The
  overlay entry is dropped once `initiativeOf(card).updated` differs from the recorded one: the watch has read the
  ledger since. This keeps two quick moves (two `turnStarted`s before the watch re-reads) from writing twice.
- **Failures never reject `apply`.** A run that throws, exits non-zero or finds no program logs one line,
  `intake <command> <card> <exitText(result)>` (or `not run: <errorText>`, or `programNotFoundMessage('intake')`), each
  line once per writer (as the watch's `logOnce`), and `apply` goes on with the next move.
- **`capture`** runs `capture <ledger> --text <text> --source <source> --actor app` and resolves the new card from
  intake's line `I<n> add` (task 02): the first word of the trimmed stdout, when it is `I<n>`, gives
  `cardIdOf(ledger, 'I<n>')`. Any other stdout, a non-zero exit, a throw or no program rejects with an `Error` whose
  message names the reason.
- **`renamed` (D6)** drops the overlay entry of each old id in the map, then calls `deps.renamed(renamed)`, which 09
  wires to `CardLinks.rename` (04). After `dispose` it does nothing.
- **The watch's renames.** `readLedgerShow` reads the top-level `renamed`: missing → `[]`; a list whose entries each hold
  an integer `seq` of at least 1 and `from` and `to` of the form `I<n>` → kept; anything else reads `[]` and logs once
  (`<ledger>: renamed is not a list of renumbers`), the items still read. After each good `show`, before it publishes the
  snapshot, the watch reads `deps.renamedSeq.of(ledger)`:
  - none kept (the ledger's first read): it applies nothing and sets the kept seq to the list's highest `seq`, 0 for an
    empty list, since renumbers older than this read predate every link the app holds;
  - a kept value: it calls `deps.renamed` once per entry whose `seq` is above it, in list order, each with a one-entry map
    `cardIdOf(ledger, from)` → `cardIdOf(ledger, to)`, so a chain `I12 → I13 → I14` resolves step by step; then, when any
    entry was applied, it sets the kept seq to the highest applied `seq`.
  The tool reports the same list on every show, so a read superseded by a newer scan, or a restart, applies no entry
  twice: an entry applies only while its `seq` is above the kept one.
- **`refresh(ledgers?)` (D10)** shows the named ledgers of the current list again now (every ledger of the list when
  `ledgers` is omitted; a named ledger the list does not hold is left out), as a change under each ledger's folder
  would (a `show` already running gets its one more run after it), and resolves with the snapshot once each of those
  runs settled. Before the first list it lists first. Every pending refresh settles with the last snapshot when a
  rescan replaces the list, when a list fails, and at `dispose`; after `dispose` it resolves at once with the last
  snapshot. The route gate (05) reads through it with the manager row's own ledgers, so a route the manager ran just
  before its stop is seen, at the cost of one `show` per ledger of that row only.
- **`ready` holds the first list.** `createInitiativesWatch` no longer calls `rescan()` in its body at once: it calls
  it once `deps.ready` settles, resolved or rejected. Until then the snapshot is the empty, not `listed` one, and a
  `refresh` waits for the first list as before. `dispose` before `ready` settles makes the later settle do nothing.
  Why: the first good `show` re-baselines a ledger's kept `renamedSeq`, so it must not run before `managers.json` has
  loaded and `CardLinks.restore` has merged the saved links (09 wires `ready` to that step).
- **Readers of `Initiative.id`.** `readLedgerShow` sets `id = cardIdOf(ledger, item.id)`, so `Initiative.id` is the
  card id every task uses: `initiativeOf` matches it by equality, 05 splits it at its last `/I`, 08 sends
  `cards.map((card) => card.id)`, 10 shows the text after its last `/`. At plan time no non-test code reads
  `Initiative.id` (`hub-sections.ts` and `layout.js` draw no id); before the commit, `grep -rn "\.id\b"` over
  `src/plugins/managers` and fix each reader of an `Initiative`'s id. Every `Initiative` builder in the listed tests
  and `page/demo-steps.ts` sets `id` as `<ledger>/I<n>`.
- **`dispose`** aborts every run in flight through the writer's `AbortController`; later `apply` calls resolve at
  once without running, later `capture` calls reject with `board writer stopped`. A call queued before `dispose` and
  not yet run settles the same way when its turn comes: an `apply` resolves without a run, a `capture` rejects.
- **Reader, version 2.** `readLedgerShow` accepts `version: 2` only (AGENTS.md § Intent: one user, no version shim);
  `readLedgers` keeps `version: 1`, since plan.md names no change to `intake ledgers --json` (see the report's seam
  note). Per item, on top of today's rules:
  - `state` may also be `captured`, `offered` or `moved` (`STATES` gains them; `moved` reads with `open: false`);
    `waits.kind` may also be `pick` or `install`
  - `closed`: missing or null → null; a string `Date.parse` reads → that epoch ms; anything else skips the item
    (`<at>.closed is not a time`)
  - `rows`: missing → `[]`; an array of strings → kept; anything else skips the item (`<at>.rows is not an array of strings`)
  - `until`: missing or null → null; `"reset"` → `'reset'`; anything else skips the item
  - `origin`: missing or null → null; an object with string `ledger`, `id`, `words` → kept; anything else skips the item
  - the tool's `captured` flag is not read: `state` carries it
  - `unrouted` is `state === 'captured' && waits?.kind === 'input' && waits.text` starting with `UNROUTED_PREFIX`.
    The route gate (05) is its one writer: it marks a captured card it gave up on after its two nudges with
    `UNROUTED_WAITS`. Any other waits on a captured card does not make it unrouted.
- **Self-test stand-in.** `standInIntake` prints `version: 2` for `show` and answers every write command (`capture`,
  `link`, `unlink`, `update`, `close`, `add`, `relay`, `pick`, `park`) with exit 0, appending its argument list as one
  JSON line to `writes.jsonl` beside the fixture's `intake.jsonl`; `capture` prints `I<n> add`, n being one more than
  the `capture` lines already in `writes.jsonl`. It never changes what `show` prints, and its `show` prints
  `"renamed": []`.
- **Hub until 10.** `GROUP_TITLES` in `hub-sections.ts` gains `pick: 'Needs your pick'` and
  `install: 'Needs your install'`, and `layout.d.ts`'s `InitiativeWaitsKind` gains `'pick' | 'install'`, only so the
  hub compiles; task 10 redraws the section.
- Every `Initiative` builder in the listed tests and `page/demo-steps.ts` gains `rows: []`, `until: null`,
  `origin: null`, `closed: null`, `unrouted: false` as its defaults.
- Every `createInitiativesWatch` call in the listed tests passes `ready: Promise.resolve()`.

GIVEN a version 2 show with a captured item carrying waits WHEN `readLedgerShow` runs THEN that initiative has `unrouted: true`, `open: false`, and `needsYou` is true
GIVEN a version 1 show WHEN `readLedgerShow` runs THEN it answers `unknownVersion` with version 1
GIVEN a card already `in progress` WHEN `apply([{ card, kind: 'start' }])` runs THEN no intake program runs
GIVEN two `start` moves for one `routed` card in two `apply` calls before the snapshot changes WHEN both settle THEN intake ran once
GIVEN the first of two moves exits 1 WHEN `apply` runs THEN the second move still runs and one log line names the first
GIVEN a running `apply` WHEN `capture` is called THEN capture's run starts only after apply's last run settles
GIVEN a `show` of `managers` with `renamed: [{"seq": 3, "from": "I12", "to": "I14"}]` and a kept seq of 2 WHEN the watch reads it THEN `deps.renamed` gets `managers/I12 → managers/I14` once, before the snapshot is published, and the kept seq is set to 3
GIVEN the same `show` read again with the kept seq at 3 WHEN the watch reads it THEN `deps.renamed` is not called
GIVEN no kept seq and a `show` listing `seq` 1 and 2 WHEN the watch reads it THEN `deps.renamed` is not called and the kept seq is set to 2
GIVEN a kept seq of 0 and entries `I12 → I13` (seq 1) and `I13 → I14` (seq 2) WHEN the watch reads it THEN `deps.renamed` gets the two one-entry maps in that order
GIVEN a card with an overlay entry for `managers/I12` WHEN `writer.renamed` gets `managers/I12 → managers/I14` THEN the overlay entry is gone and `deps.renamed` got the same map
GIVEN a ledger routed by a manager just before the watch re-read it WHEN `refresh()` is called THEN it resolves with a snapshot holding the routed state

Tests:
- `intake-state.test.ts` `readLedgerShow_ReadsVersionTwo` — one table, a row per case: an item `I7` of ledger
  `managers` (`id` `managers/I7`), captured with `UNROUTED_WAITS`-shaped waits `{ input, 'Unrouted: x' }` (unrouted
  true), captured with waits `{ input, 'other' }` (unrouted false), captured without waits (unrouted false), `moved`
  (read, `open` false), `closed` `"2026-12-14T10:00:00Z"` (its epoch ms), `closed: 7` (skipped), missing `closed`
  (null), offered with `pick` waits, parked with `until: "reset"`, relayed with
  `origin`, missing `rows`/`until`/`origin` (defaults), `rows: "x"` (skipped, reason `items.0.rows is not an array of
  strings`), `until: "later"` (skipped), `origin: { ledger: 1 }` (skipped), version 1 (`unknownVersion`), `renamed`
  `[{"seq": 3, "from": "I12", "to": "I14"}]` (kept), `renamed` missing (`[]`), `renamed: {"I12": "I14"}` and
  `renamed: [{"seq": "x", "from": "I12", "to": "I14"}]` (`[]`, items still read)
- `initiatives-model.test.ts` existing `needsYou` table gains rows: captured + unrouted + waits → true; captured, not
  unrouted, waits → false; moved → false
- `board-writer.test.ts`:
  - `apply_RunsEachMoveAsIntakeArgs` — a row per move kind in the table above, asserting the exact argument list;
    plus an `install` move whose text is `"  install\n  Auri 1.79.0 from the release branch of the app  "`: the
    `--title` argument starts `Install: install Auri 1.79.0 from`, holds no newline and no double space, and is at
    most 40 code points
  - `apply_SkipsNoOpMoves` — rows: start on in progress, start on offered, waits equal, waits on done, close on done,
    link already linked, unlink not linked, waits null `clears: 'review'` on a card waiting `answer` → no run; unknown
    card, start on parked → runs
  - `apply_OverlayHoldsUntilSnapshotMoves` — second start skipped while `updated` unchanged, written again after a
    snapshot whose card went back to `routed` with a new `updated`
  - `apply_LogsFailureAndGoesOn` — exit 1, throw, no program: one log line each, later move runs
  - `writes_RunOneAtATime` — capture queued behind apply, order of runs asserted
  - `capture_ReadsTheNewId` — `I7 add\n` → `managers/I7`; `I7\n` → `managers/I7`; `oops` rejects; exit 1 rejects
  - `renamed_DropsTheOverlayAndPassesItOn` — rows: an overlaid old id (dropped; a later `start` on the new id is
    checked against the snapshot alone); no overlay (map passed on unchanged); after dispose (nothing passed)
  - `dispose_StopsWrites` — in-flight run's signal aborted; later apply runs nothing; later capture rejects; an apply
    queued behind the in-flight run before `dispose` resolves with no run, and a queued capture rejects
- `initiatives-watch.test.ts` `initiativeOf_FindsTheCard` — rows: known card (`managers/I7` finds the item whose
  `id` is `managers/I7`), unknown ledger, unknown id, bad id
- `initiatives-watch.test.ts` `ready_HoldsTheFirstList` — rows: (`ready` pending: no `ledgers` run, snapshot not
  `listed`; `ready` resolves: the list runs); (`ready` rejects: the list runs); (dispose before `ready` settles: no
  run after)
- `initiatives-watch.test.ts` `renamed_AppliedBySeq` — rows: entries above the kept seq (one call per entry, in order,
  one-entry maps of card ids, before `changed`, then the kept seq set to the highest applied); the same show again (no
  call: an entry applies once, also across a restart that reloads the kept seq); no kept seq (no call, the kept seq set to
  the list's highest, 0 for an empty list); a chain over two entries (two calls in `seq` order); an empty `renamed` (no
  call); two ledgers each renamed (each against its own kept seq)
- `initiatives-watch.test.ts` `refresh_ShowsEveryLedgerAgain` — rows: (two ledgers, no run in flight: two `show` runs,
  resolves with their reads); (`refresh(['managers'])` over two ledgers: one `show` run, of `managers`); (a named
  ledger the list lacks: no run for it); (a `show` in flight: one more run after it, resolves after that one); (before
  the first list: lists, then shows); (a pending refresh when a rescan replaces the list: settles with the last
  snapshot); (a pending refresh when the list fails: settles with the last snapshot); (a pending refresh at dispose:
  settles with the last snapshot); (after dispose: resolves at once, no run)
- `selftest-fixture.test.ts` existing stand-in test gains rows: `show` prints version 2 with `renamed: []`; `capture`
  twice prints `I1 add` then `I2 add` and `writes.jsonl` holds both argument lists
Done when: `npm run typecheck` and `npm run lint` pass (its changelog step excepted until 13: plan.md § Tasks); the test gate runs the tests above
Commit:    one commit for the group

## Proof

Commit b976c4378 · proof: diff read: every Produces signature present in contract.ts, board-writer.ts, initiatives-watch.ts; wave 1 typecheck passed · concerns: start.ts (09's file) passes inert watch deps; start.test show scripts moved to version 2; several multi-line comments; first list waits one microtask on ready
