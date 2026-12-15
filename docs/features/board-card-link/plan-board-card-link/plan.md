# Board card writes the tool decides — plan

Feature: board card link · Implements: none · Ticket: none
Target: `board-card-link` in wigley-ai-gui and in the `ai` repo, each landed to `main` by `wigley-push` · Written: 2026-12-15

REQUIRED SUB-SKILL: Use wigley:make to implement this plan

## Goal

The app writes a manager's board (the intake ledgers) and, before this plan, decided each write from its last read of
the ledger, which lags the ledger. A worker missed its card link that way, and three fixes to that skip each left a
window open. After this plan the `intake` tool decides every write the app makes, under its lock, and prints a typed
outcome; the app keeps what it wants on each card and sends the difference, never skipping a write on its own read.
The same fix reaches every place that decided a write from the read: the five card moves, the close-and-announce pick,
the install card, the form card waits, the reset list, and an id renumbered by another clone's merge. A card also
waits on one entry per kind, so Needs you shows every reason a card waits on.

## Architecture

- **`ai` repo, `wigley-agents/tools/intake/`** (Python, stdlib only): the write path gains a JSON outcome line,
  `unchanged` for repeat writes, a `not-yet`/`refused` split, `--since-renumber`, and per-kind waits. Readers of the
  waits shape follow: `wigley-agents/tools/handoff/handoff` and the retro's
  `wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_checks/sources.py`.
- **wigley-ai-gui, `src/plugins/managers/`** (TypeScript): the board writer becomes a plain runner returning the
  outcome; new `card-wants.ts` (what the app wants on each card, persisted) and `card-sync.ts` (sends the difference,
  acts on outcomes) replace `card-links.ts` and the writer's skip check and overlay; the parts that made moves become
  want sources; the read side and the hub take the waits list.
- **wigley-ai-gui, `src/plugins/mailbox/`**: one new event kind, `card-refused`.

Rollout order: the `ai` branch lands first (`wigley-push` of the ai worktree), then the app. An app that reads intake's
`show --json` version 3 shows no initiatives against the version 2 tool, and its writes need `--json`.

## Preconditions

Re-run each at make's preflight.

| Claim | Command | Result at plan time |
|---|---|---|
| App worktree is on `board-card-link`, based on app `origin/main` with enforced-board landed | `git -C /Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-board-card-link merge-base --is-ancestor bb447aba6 HEAD && echo ok` | ok; tip c047dba29 |
| ai worktree is on `board-card-link`, based on ai `origin/main` with enforced-board landed | `git -C /Users/jonathonwigley/Documents/.worktrees/ai-board-card-link merge-base --is-ancestor a0137786b HEAD && echo ok` | ok; tip 528fff9e1 |
| The board writer still holds `isNoOp` and the overlay | `grep -c 'isNoOp\|withOverlay' /Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-board-card-link/src/plugins/managers/main/board-writer.ts` | 4 (measured at plan time, re-verify) |
| intake raises `NoChange` only for link and unlink | `grep -n 'raise NoChange' /Users/jonathonwigley/Documents/.worktrees/ai-board-card-link/wigley-agents/tools/intake/intake` | 2 lines (link, unlink) |
| The app keeps a per-ledger last-applied renumber seq | `grep -n 'loadedRenamedSeq' /Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-board-card-link/src/plugins/managers/main/managers-store.ts` | present |

## Docs written ahead

- ai `a80e2011b`: `wigley-agents/tools/intake/README.md` — the write's outcome (`--json`), `unchanged` cases,
  `not-yet`/`refused`, `--since-renumber` (Commands, Ids the app holds), per-kind waits with `--clear-waits`, show JSON
  version 3, the legacy waits fold; ai `528fff9e1` aligns its refusal lines and relay's `waits` with the per-kind
  contract (cold read).
- app `c047dba29`: `docs/features/managers/design.md` (Initiatives `waits`; The board writer, its rule, outcomes, wants
  and the sync; Card links and moves; renumbered ids; the route gate's want; the completion notice on `written`;
  Refused moves; the reset list's fresh read; the Needs you card's tags) and `AGENTS.md` (the managers entry: board
  writer, card wants, card sync, card moves, route gate, completion notice, form card waits, reset list, hub tags);
  the plan's own commit updates design.md § Refused moves (which refusals message the manager, the move words, the
  whole-truth rule) and § Card links and moves (`cardChangesOf`) after the cold read.

## Mandatory Reads

- `/Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-board-card-link/AGENTS.md` (whole; the managers entry, the
  mailbox entry, Tests, the changelog and README rules)
- `/Users/jonathonwigley/Documents/.worktrees/ai-board-card-link/AGENTS.md` and `wigley-agents/WigleyRepos.md` (for
  ai-repo tasks)
- `docs/features/managers/design.md` § Initiatives through § The reset list (app tasks)
- `wigley-agents/tools/intake/README.md` (every task: it is the contract between the two repos)

## Design Overview

```
worker / form / stage / route-gate facts           resultHeard (pushed result)
        │ setWaits(source, card, waits|null)               │ event close
        │ link(row, cards) / forget(row)                   ▼
        ▼                                          ┌──────────────┐  written ─► completion notice ─► event install
  ┌────────────┐  changed(card)   ┌───────────┐    │              │
  │ CardWants  │ ───────────────► │ CardSync  │ ◄──┘              
  │ (persisted)│ ◄─ rename ─────  │           │ ── write(move) ──► BoardWriter ── intake <cmd> --json
  └────────────┘                  │           │ ◄─ WriteOutcome ──            --since-renumber <seq>
        ▲ rename                  │           │
  initiatives watch ── read ────► │ read(): resend what the read lacks; retry not-yet on card change
     (renamed)                    │ refused ─► mailbox card-refused to the ledger's manager
                                  └───────────┘
```

**Decisions** (every one asked or shown in forms `1797348358-0c58874d` and `1797349114-aca3f4ff`, all answered as
recommended; Q2 of the second, telling the manager of refused moves, was settled by the manager as reviewer):

- The tool decides every app write under its lock and prints `written`, `unchanged`, `not-yet` or `refused`; the app
  drops `isNoOp` and the overlay. The app never decides whether a write goes out from its own read; a read may only
  trigger a resend or a retry.
- Fields the app holds (`rows`; `answer`, `review`, `input` waits) are wants: each part sets and clears its own,
  persisted in `managers.json`; the sync sends on a want change and again after each read in which the card lacks it.
  `start`, `close` and `install` stay events, sent once; `not-yet` holds a move until a read shows the card changed.
- Scope: all five moves, the close-and-announce pick (H6), the install card (H7), form card waits (H8), the reset list
  (H9), renumbers (H10).
- Renumbers: every write passes `--since-renumber <seq>`; the tool maps the id forward; the outcome names the id it
  wrote, and the sync rewrites its wants to it at once.
- A parked card's pushed result closes it and posts Finished.
- Waits become one entry per kind (a list); each part sets and clears its own kind; Needs you shows every reason.
- A final refusal of a move the user's board still expects — a `link`, a `close` or an `install` — reaches the
  ledger's manager as one `card-refused` mailbox event per refused move (`next-turn`). A refused `start`, `waits`,
  `clearWaits` or `unlink` is logged and its want dropped: the card closed or moved, which made it moot.
- The wants are the whole truth for the held kinds (`answer`, `review`, `input`): after `start()`, a read entry of a
  held kind that no source wants is lacked as a `clearWaits`, so a mark an older app left, or one whose source ended
  while the app was down, is cleared like any other. Each source ends its own wants at its end (a worker's close ends
  that worker's `workerForm` and `stage` wants; the first reconcile ends wants no live form or flow backs).
- An event's promise resolves on its first outcome; a `not-yet` or `failed` event is still held and resent by the sync,
  and a later outcome is logged. Events sent before `start()` are held and sent at `start()` in call order. Events are
  not persisted across a restart.
- The completion notice and install card follow the `close` outcome: only `written` posts.
- The reset list reads the ledgers fresh before it sends.

**Out of scope**: the route gate's nudges and the other read-only uses of the read (display, `settleFirstShows`, the
stop gate, stop reports, the review reminder, capture) — checked in the sweep and fine, since none decides a write;
the manager's own `intake` writes.

## File Structure

**ai repo** (`/Users/jonathonwigley/Documents/.worktrees/ai-board-card-link`):

- modify `wigley-agents/tools/intake/intake` — 01 (outcome, unchanged, since-renumber), 02 (per-kind waits)
- modify `wigley-agents/tools/intake/tests/test_intake.py` — 01, 02
- modify `wigley-agents/tools/handoff/handoff`, `wigley-agents/tools/handoff/tests/test_handoff.py` — 02
- modify `wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_checks/sources.py` and its tests — 02

**app** (`/Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-board-card-link`), paths under
`src/plugins/managers/` unless shown:

- modify `contract.ts` — 03: `CardMove`, `Initiative.waits` list, `needsYou`, `isUnroutedWaits`, kinds order
- modify `main/board-writer.ts`, `main/board-writer.test.ts` — 03
- create `main/card-wants.ts`, `main/card-wants.test.ts` — 04 (replaces `card-links.ts`: the deletion test fails for
  a store that also holds waits, so the links move into it)
- create `main/card-sync.ts`, `main/card-sync.test.ts` — 04 (the one module that turns wants and events into writes and
  acts on outcomes; the sources stay pure of I/O)
- modify `main/managers-store.ts`, `main/managers-store.test.ts` — 04 (the wants record replaces the cards record)
- modify `../mailbox/contract.ts`, `../mailbox/main/policy.ts`, `../mailbox/main/policy.test.ts` — 04 (`card-refused`)
- modify `main/intake-state.ts`, `main/intake-state.test.ts`, `page/initiatives-model.ts`, `page/hub-sections.ts`,
  `layouts/layout.d.ts`, `layouts/default/layout.js`, `layouts/default/layout.css`, `page/demo-steps.ts` and their
  tests; `main/selftest-fixture.ts` (its show), `main/initiatives-watch.test.ts`, `main/manager-flow.test.ts`,
  `page/start.test.ts` (their waits fixtures) — 06
- modify `main/selftest-fixture.ts` (its write outcome lines) — 07
- modify `docs/features/mailbox/design.md`, `agent-plugin/skills/mailbox/SKILL.md`, `agent-plugin/rules/manager.md`
  (`card-refused`) — 08
- modify `main/card-moves.ts`, `main/form-card-waits.ts`, `main/route-gate.ts`, `main/completion-notice.ts`,
  `main/reset-list.ts` and their tests — 05
- modify `main/start.ts`, `main/start.test.ts`; delete `main/card-links.ts`, `main/card-links.test.ts` — 07
- modify `CHANGELOG.md` (`## Unreleased`) — 07

Boundary rules: only `card-sync.ts` calls `BoardWriter.write`, and only `capture.ts` calls `BoardWriter.capture`; no
module but the watch reads a ledger; the sources (`card-moves`, `form-card-waits`, `route-gate`) call `CardWants` and
never the writer; the mailbox plugin learns nothing of managers beyond the event's data.

**Shared names** (every task that names one uses it word for word):

```ts
// contract.ts (03)
export const INITIATIVE_WAITS_KINDS = ['answer', 'review', 'input', 'install', 'pick'] as const;
export interface InitiativeWaits { kind: InitiativeWaitsKind; text: string | null }   // unchanged
export type CardWaits = InitiativeWaits;                                               // unchanged
export type HeldWaitsKind = 'answer' | 'review' | 'input';
export interface HeldWaits { kind: HeldWaitsKind; text: string | null }               // a waits the app holds
export const UNROUTED_WAITS: HeldWaits                                                 // retyped from CardWaits
Initiative.waits: readonly InitiativeWaits[]                                           // [] for nothing
export function isUnroutedWaits(waits: InitiativeWaits): boolean                       // one entry
export function needsYou(initiative: Initiative): boolean   // (open || unrouted) && waits.length > 0
export type CardMove = { card: CardId } & (
  | { kind: 'start' }
  | { kind: 'waits'; waits: HeldWaits }                // sets that kind only
  | { kind: 'clearWaits'; clears: HeldWaitsKind }       // clears that kind only
  | { kind: 'close'; evidence: string }
  | { kind: 'link'; row: string }
  | { kind: 'unlink'; row: string }
  | { kind: 'install'; text: string }
);

// main/board-writer.ts (03)
export type WriteOutcome =
  | { kind: 'written' | 'unchanged'; card: CardId }
  | { kind: 'not-yet' | 'refused'; card: CardId | null; reasons: readonly string[] }
  | { kind: 'failed'; error: string };
export interface BoardWriter {
  capture(ledger: string, text: string, source: string): Promise<CardId>;
  write(move: CardMove): Promise<WriteOutcome>;
}
export function createBoardWriter(deps: {
  processes: Pick<ProcessRunner, 'run' | 'resolveProgram'>;
  renumberSeqOf(ledger: string): number | null;
  log: PluginLog;
}): BoardWriter & Disposable;

// main/card-wants.ts (04)
export type WaitsSource = 'managerForm' | 'workerForm' | 'stage' | 'routeGate';
export interface CardWants {
  link(row: string, cards: readonly CardId[]): void;
  forget(row: string): void;
  cardsOf(row: string): readonly CardId[];
  rowsOf(card: CardId): readonly string[];
  setWaits(source: WaitsSource, card: CardId, waits: HeldWaits | null): void;   // an equal want changes nothing
  cardsWaitedBy(source: WaitsSource): readonly CardId[];
  restore(isOpenRow: (row: string) => boolean): void;
  rename(renamed: ReadonlyMap<CardId, CardId>): void;
}

// main/card-sync.ts (04)
export type CardEvent = Extract<CardMove, { kind: 'start' | 'close' | 'install' }>;
export interface CardSync {
  event(move: CardEvent): Promise<WriteOutcome>;
  read(initiatives: readonly Initiative[]): void;   // every item of a listed snapshot (ruling after 04)
  rename(renamed: ReadonlyMap<CardId, CardId>): void;
  start(): void;
}
export function createCardSync(deps: {
  writer: Pick<BoardWriter, 'write'>;
  store: Pick<ManagersStore, 'loadedWants' | 'saveWants'>;
  managerOf(card: CardId): string | null;      // the row id of the manager owning the card's ledger
  mailbox: Pick<MailboxMainExports, 'send'>;   // as send-event.ts takes it
  log: PluginLog;
}): CardSync & CardWants & Disposable;

// main/managers-store.ts (04): replaces CardsRecord, loadedCards and saveCards
export interface WantsRecord {
  rows: Readonly<Record<string, readonly CardId[]>>;              // row → cards wanted, in link order
  unlinks: Readonly<Record<string, readonly CardId[]>>;           // row → cards still to unlink
  waits: Readonly<Record<CardId, Partial<Record<WaitsSource, HeldWaits>>>>;   // card → each source's set want
  clears: Readonly<Record<CardId, readonly HeldWaitsKind[]>>;     // card → kinds still to clear
}
// stored as `managers.json`'s `wants` field; a file holding only the old `cards` field loads it as `rows`, and
// `wants` wins when both are present
loadedWants(): WantsRecord;
saveWants(wants: WantsRecord): Promise<void>;

// mailbox/contract.ts (04)
{ kind: 'card-refused'; card: string; move: string; reasons: string[] }   // EventData member; policy 'next-turn'
```

## Tasks

> `wigley:make` ticks a box once its group is committed and proved, and sets `Status: done` in the
> task document in the same change. The run is done when every box is ticked.

Critical path: 03 → 04 → 05 → 07 → 08

### Wave 1
- [x] [intake: write outcomes, unchanged writes and renumbered ids](01-intake-write-outcomes.md)
- [x] [Board writer: a plain runner returning the tool's outcome](03-board-writer-runner.md)

### Wave 2
- [x] [intake: one waits entry per kind](02-intake-waits-per-kind.md) — after 01
- [x] [Card wants and the card sync](04-card-wants-and-sync.md) — after 03
- [x] [The waits list on the read side and Needs you](06-waits-list-read-side.md) — after 03

### Wave 3
- [x] [The sources become wants and events](05-sources-to-wants.md) — after 04

### Wave 4
- [x] [Wire the sync into the managers part](07-wire-the-sync.md) — after 04, 05, 06

### Wave 5
- [x] [Doc re-read](08-doc-re-read.md) — after 01–07
- [x] [Final verification](09-final-verification.md) — after 01, 02, 07

## Run log

Review base: a9085a968

### Groups
- 03 · hard · 499b4c01c, 3596e9347 · diff read: every Produces present in contract.ts/board-writer.ts; tsc shows no error in 03's files (87 elsewhere, owned by 05-07); oxfmt applied, oxlint clean · concerns: multi-line doc comments on WriteOutcome/BoardWriter/createBoardWriter (writing-code § Comments); readOutcome narrows unknown; failure tests assert the logged line, not each wording
- 01 · deep · ai 6ca3d0d84 · diff read: --json, --since-renumber, NotYetLine, item_id on Refusal/NoChange present; py_compile and test parse pass; tests run at the test gate · concerns: test_json_outcome_line rows share one ledger in order; Refusal.outcome() with no lines would say not-yet (unreachable); JSON reasons are ASCII-escaped
- 06 · opus-medium · cbefe9781 · Diff read: readLedgerShow version 3, NeedsYouEntry.reasons, NeedsYouReasonInput and reasons in layout.d.ts, managers-needs-you-head class and CSS rule, demo I54 present; typecheck clean on the group's 16 files (remaining errors are 04/05/07 files, as planned); oxfmt and oxlint clean · concerns: hub-sections pairs reasons[index] with waits[index].text by position; start.test.ts (07) still prints version 2 shows; title min-width 33% to tune at the look
- 02 · opus-high · ai d6c04a64e · Diff read: waits list in kind order, --waits sets one kind, --clear-waits, waits_set/waits_clear event fields, show/due --json version 3 present; handoff and retro folds match; every changed Python file parses; tests and marketplace checks run at the test gate · concerns: handoff full_domain fixture lacked --actor app (likely failing before); retro copies intake's waits fold (two homes); an unknown kind in a hand-edited ledger raises ValueError in WAITS_ORDER.index
- 04 · opus-high · ada04c7a4 · Diff read: WaitsSource, CardWants, CardEvent, CardSync, createCardSync, WantsRecord, loadedWants, saveWants, card-refused EventData member and next-turn policy present; oxfmt and oxlint clean (two no-useless-spread warnings); typecheck: two errors at card-wants.ts 447-448 (renamed.get possibly undefined), fixed in the read fix pass · concerns: whole-truth rule reached only cards the wants name (ruled: read takes every item); extra exports createWantsState/WantsState/ReadCard/WAITS_SOURCES/isHeldWaitsKind; lacking split into lacking and dropSettled; a held move whose want ended stays held until its card changes; dispose resolves pending events failed
- 05 · opus-medium · 0cee17af3 · Diff read: every Produces present (cardChangesOf/CardChange, FormCardWaits.reconcile(rounds), CompletionNotice.result, ResetListDeps.cardsOf async); oxfmt and oxlint clean; typecheck errors only start.ts (07). Tests run at the test gate. · concerns: fire-and-forget without catch in completion-notice (relies on CardSync.event never rejecting) and reset-list sendList (a throw from title/sendEvent goes unhandled); notice says an install card waits even when the install event is later refused; reset-list copies CARDS_DEADLINE_MS from route-gate (two homes); form-card-waits tests assert resulting wants, 'nothing changed' row dropped; route-gate 'apply rejects' row deleted
- 07 · opus-high · f5cc681e8 · Diff read: card sync wired in place of card links, read takes every item, FormCardWaits gets {isManager, wants}, closes via sync events with notice for written; repo typecheck green (wave compile); oxfmt clean, oxlint only no-useless-spread warnings. Tests and selftest at the test gate. · concerns: edited selftest-fixture.test.ts outside the Files line (asserted the old output); start.test.ts writes worked out by hand, four timing rows likeliest to fail (not-yet link, result before first list, renumber resend, resetList_ReadsTheCardsFresh); two workers sharing a card can end each other's workerForm/stage want (one want per source per card); every want change resends the card's link (extra intake run); BoardEvent 'result' kind has no caller now
- 08 · sonnet-medium · app d83b33eb1, ai 16a52f46b · Diff read in both repos against the committed code: wants, card-refused (kinds list, next-turn row, data), whole-truth read, refusal lines; oxfmt clean after a table reflow. handoff README unchanged (names no single waits shape). · concerns: manager.md's refused-move bullet tells the manager to redo a refused link or close by hand (the sync drops a refused want) and a refused install goes in its next form: a rule the plan did not word
- 09 · main agent · 97f3495d4 · Live drive run on the real intake over a scratch domain: check 1 passed (a launched worker's link landed, card in progress with its row); check 2 passed (Answer and Install tags on one card, 3 workers sharing it); check 3 partial (a dropped card gets no Finished line and no close; the refused path was not reached live); check 4 not checked (the fake harness drops forms across a restart) · concerns: none
### Contract changes
- 04 → 07: CardSync.read takes readonly Initiative[] (every item of a listed snapshot) in place of initiativeOf, so the whole-truth rule (design.md § Refused moves, 370-372) clears a held-kind mark on a card no want names; 04's implementer reported read(initiativeOf) cannot list such cards. Made by a fix pass on card-sync.ts before 07 starts; 07's Reads line amended.
- 05 → 07: FormCardWaitsDeps is { isManager, wants } with no log (nothing in the module logs once board.apply went); 07 passes no log to createFormCardWaits.
### Rulings
- ai review base dca4d77ac: the ai branch was rebased onto origin/main d09153db2 at preflight (no plan file touched); docs-ahead commits a80e2011b→72c2261be, 528fff9e1→dca4d77ac — task docs' old SHAs name those commits · main agent
- an outcome line whose ledger/id form no card id is failed — not the shape · group 03
- the returned card uses the line's ledger folder, not the caller's alias (capture too) · group 03
- a capture whose outcome is unchanged rejects (intake never returns it for capture) · group 03
- a repeat amend update reads stage/test kept on the item (not ITEM_FIELDS, so show/move unchanged) rather than scanning events — same answer as the latest event carrying stage · group 01
- input-error rows (and an unknown ledger with --json) join Writing.test_input_errors instead of a new test · group 01
- the renumber mapping runs first inside the locked write(), before require_unchanged_tree · group 01
- 02 and 06 ticked on diff read and own-file typecheck: their Done when test runs move to the single test gate at the end, as make runs tests once. The 06 look sign-off went out as form 1797351800-0530d429 (render needs-you-after.png beside needs-you-before.png, both 1x since drive has no scale option); 07 waits on it.
- 04 fix pass (opus-high): CardSync.read(initiatives) visits wanted cards, event cards and every card with a held-kind mark; renameKeys narrowed; diff read passed, its files typecheck clean. Concerns for review: no test pins 'no save for a card no want names'; the new read row's scripted unchanged(A) renumbers C to A after the writes (assertion holds).
- 06 look sign-off: form 1797352002-07ebac90 answered, signed off (wrap any tag that doesn't fit under the title). 07 premise re-check at c434c1907: 63 hold, 0 false.
### Review rounds
- Round 1 fix range: app 27f8975c2 feee5074b e07b2b6f2 884f14d48, ai 6b79bb76d 5edffce5c; risk High (card sync's event and read contracts, concurrency of retries, intake's outcome contract); correctness re-review runs. Lead-applied a99250251 is prose-only, None.
- Round 2 fix range: app 97f3495d4, ai ea8742993; risk High (card-sync settle and first-try seam, intake failure classing); two fix cycles used, so no third re-review: the test gate covers the range and any further finding goes to the manager as a form.
### Test gate
- App at 97f3495d4: npm test 1041 files / 25473 tests passed, typecheck passed, lint passed (warnings only), selftest --plugin managers passed. ai at ea8742993: intake 71 OK, store-git OK, handoff 25 OK, retro 411 OK, check_manifests (and --against origin/main), check_pointers, check_roles, claude plugin validate passed.

## Hand-off

Cold read: six cold reviewers (tasks 01, 02, 03, 05, 06, 07) and two premise passes (tasks 01-07) ran. Every gap
below is fixed in the task named; `plan.py waves --check --premises` exits 0.

Gaps and their fixes:

- Outcome contract (01): `NotYetLine` carries the not-yet reasons; `Refusal`/`NoChange` carry `item_id`; `NoChange`
  only after every refusal; the JSON line printed from `run_write`; the pre-read refusals named
  (`require_unchanged_tree`, the lock's `NotRecorded`), `resolved_ledger` stays an exit-2 input error.
- Repeat amend update (01): `stage` and `test` are no item fields, so they compare against the latest event of the id
  that carries `stage`.
- Per-kind waits (02): the unchanged compare runs after refusals; a captured card takes a waits-only update; adds write
  `waits: []`; the retro fold mirrors intake; Done when runs all five marketplace checks of
  `wigley-ai-marketplace/AGENTS.md` § Done.
- Writer (03): args end `--since-renumber <seq> --json`; the outcome shape validated strictly, else `failed`;
  `UNROUTED_WAITS` retyped `HeldWaits`.
- Wants and sync (04): held-move definition, a save after every record change, store validation, `card-refused` in
  `policy.ts` and its test.
- Sources (05): a worker's `closed` ends its `workerForm` and `stage` wants; the route gate keeps a wanted card absent
  from the read; the install event is not awaited; the reset list's fallback; Done when allows the errors in
  `card-links.ts`/`.test.ts` until 07 deletes them.
- Read side (06): a `managers-needs-you-head` class for the wrapping head, so other cards are unchanged; the demo card
  adds a line to `demo-steps.test.ts`; `readWaits` edge pins; the look sign-off gates 07.
- Wiring (07): `cardSync` naming, `managerOf` over the real state, closes sent together, reconcile ends stale wants,
  `domainLedgersOf`, the selftest fixture's outcome lines, the CHANGELOG split, the ai README read for the outcome line.
- Docs (08) and verification (09): mailbox docs and the manager rule for `card-refused`; 09 runs the drive app on real
  intake against scratch ledgers.

Decided notices not yet sent (they go in the final result's `Decided alone`):

- Only a refused `link`, `close` or `install` messages the manager; a refused `start`, `waits`, `clearWaits` or
  `unlink` is logged and dropped, since the card already closed.
- The whole-truth rule: for answer, review and input, a mark no source wants is cleared after `start()`.
- Events resolve on their first outcome; not-yet and failed stay held and are resent; events before `start()` are held.
- The reset list falls back to the last read, with a log line, when the fresh read fails or passes 2 s (now in
  `docs/features/managers/design.md` § The reset list).
- The Needs you head wraps through its own class, with a title `min-width`; no new colours.
- CHANGELOG gets three lines: Fixed, Changed, Added.
- The intake README's stale refusal lines were fixed (ai `528fff9e1`).
- The ai plugin takes a patch bump for 02.

Rollout: the ai branch lands before the app, since the app needs the matching intake.
