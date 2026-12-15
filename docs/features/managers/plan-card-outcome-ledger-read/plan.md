# Card outcome stream and every-ledger read — plan

Feature: managers (board card writes) · Implements: none · Ticket: none
Target: main of wigley-ai-gui · Written: 2026-12-15

REQUIRED SUB-SKILL: Use wigley:make to implement this plan

## Goal

Replace two seams of the app's card writing that each needed fixes in several review rounds of the board card link:

1. A card event reports through one outcome stream of tries, the first try marked, in place of a promise plus a
   `firstTried` callback (`CardSync.event`, read by `completion-notice.ts`).
2. Every card's ledger is in a known state for the card sync — read, not yet read, unreadable or unknown — in place of
   the uncovered-card rules (`coverOf`, `owed`, `releaseUncovered`). No read, no write. An unreadable ledger tells its
   manager once per outage through a new `ledger-unreadable` mailbox event (the user's pick, form 1797359555-3586c475);
   a card on an unknown ledger is refused at once.

## Architecture

All in `src/plugins/managers/main/` and the mailbox plugin's contract and policy:

- `intake-state.ts` reads each listed ledger's `aliases`; `initiatives-watch.ts` publishes, beside the good reads, each
  listed ledger whose show reads nothing (`unreadable`, with the logged line) and an alias → folder map.
- `start.ts` builds the card sync's `BoardRead` from the snapshot: every listed ledger with its state, the aliases, the
  owned set. Its `managerOfCard` falls back to the linked workers' manager for a card on an unknown ledger.
- `card-sync.ts` judges each card by its ledger's state, renames alias card ids to folder ids at a read, sends the
  `ledger-unreadable` event, and returns `EventTries` from `event`.
- `completion-notice.ts` reads each close's stream.
- The mailbox contract adds the `ledger-unreadable` event kind, delivered `next-turn`.

Unchanged: `BoardWriter`, `CardWants`, `card-moves.ts`, the intake tool.

## Preconditions

- Target tip: `main` at `2909552c9` (`git -C ~/Documents/wigley-ai-gui rev-parse main origin/main`, both
  `2909552c9e1fc7a5f73e21b94ee03069626d8874` at plan time).
- Every ledger the board lists is a domain ledger; cards live only there: `intake ledgers --json` lists only `domain`
  ledgers (intake README § Ledger kinds), and the machine's 11 ledgers all print `kind: domain` (measured at plan
  time, re-verify).
- `intake ledgers --json` prints `aliases` on every entry, `[]` when none (`intake ledgers --json | head -c 600`
  shows `"aliases": ["harness"]` on `auri-engine`).
- `intake show` of an unknown name exits 2 (`UNKNOWN_LEDGER_EXIT` in `initiatives-watch.ts`, intake README §
  Commands), and so does every write: an exit-2 write prints no outcome, so `BoardWriter.write` returns `failed`.
- `CardSync.event`'s callers: `start.ts` (`void cardSync.event(change.move)`) and `completion-notice.ts` (the close
  with `firstTried`, the install with `.then`): `grep -rn "\.event(" src/plugins/managers/main --include=*.ts`.
- `completionNotice.result` is awaited only inside `resultHeard`, itself fired with `void` (`start.ts` near line 1678),
  so a close held until its ledger reads blocks no caller.

## Docs written ahead

Commit `609a4e411` on branch `card-outcome-ledger-read`:

- `docs/features/managers/design.md` — § The board writer (outcome table, the sync, Events), new § Every card's
  ledger is read, § Refused moves
- `docs/features/mailbox/design.md` — the `ledger-unreadable` event and its delivery row
- `agent-plugin/rules/manager.md` — the `ledger-unreadable` message bullet and the contents line
- `agent-plugin/skills/mailbox/SKILL.md` — the next-turn row
- `docs/features/followups.md` — the two entries this plan designs, removed

## Mandatory Reads

- `AGENTS.md` (repo root) — § Intent, § Architecture as it covers the managers and mailbox plugins, § README,
  changelog and boundary, § Running and testing
- `docs/features/managers/design.md` — § The board writer, § Every card's ledger is read, § Card links and moves,
  § The completion notice and install cards, § Refused moves
- `docs/features/mailbox/design.md` — the managers events list and the delivery table
- No `CLAUDE*.md`, `AGENTS.local.md` or `.claude/rules/*.md` sits in the repo (`ls .claude/rules` absent at plan time)

## Design Overview

```
intake ledgers ──▶ InitiativesWatch ──snapshot{ledgers(read), unreadable, aliases, parents…}──▶ start.ts boardReadOf
                                                                                                      │
                                                         BoardRead{ledgers: Map<folder, LedgerState>, aliases, owned}
                                                                                                      ▼
CardWants ──want changes──▶ CardSync ── state of card's ledger ──┬─ read ────────▶ send what the read lacks
start.ts/notice ──event()──▶   │                                  ├─ unread ──────▶ hold until first read
                               │                                  ├─ unreadable ──▶ hold; ledger-unreadable once per outage
                               │                                  └─ unknown ─────▶ refuse now (card-refused for link/close/install)
                               └── event() returns EventTries: {outcome, isFirst, isLast} per try ──▶ completion notice
```

Decisions:

- `LedgerState` is `{ kind: 'read'; initiatives } | { kind: 'unread' } | { kind: 'unreadable'; reason }`. A ledger
  the map lacks, after alias resolution, is unknown.
- Before `start` and before the first read, nothing is written, as today. A card on an unread or unreadable ledger
  holds every want move and event; the first read showing its ledger `read` sends what the card lacks and the held
  events, exactly as a first read after start does today.
- Alias ids are renamed through the sync's own `rename` at each read, before anything else the read does, so wants,
  held moves, events and the saved record all move to the folder id.
- Unknown ledger: each lacking want move and each event on the card settles as
  `{ kind: 'refused', reasons: ['no domain ledger is named <ledger>'] }` through the same path a tool `refused` takes
  (the want dropped through `wants.refused`, `card-refused` for link, close and install). It is decided once per want
  change and once per read that finds the card still wanted.
- `ledger-unreadable` goes to `managerOf(<a card on the ledger>)` the first time a write is held for the ledger while
  it is unreadable; the sync remembers the ledger as told until a read shows it `read`. No manager: logged.
- `EventTries` is an `AsyncIterable<EventTry>`, `EventTry = { outcome: WriteOutcome; isFirst: boolean; isLast:
  boolean }`. The sender's first try is the only record with `isFirst`. `not-yet` and `failed` tries are records with
  `isLast: false`; the settling try has `isLast: true`. A joining caller's stream starts at the next try and reads
  `unchanged` for `written`. Dispose ends every open stream with `{ outcome: STOPPED, isFirst: false, isLast: true }`.
  An unknown-ledger refusal is one record, `isFirst: true, isLast: true`. Records are buffered per stream, so a
  caller that never reads (`start.ts`) loses nothing and blocks nothing.
- The completion notice's behaviour is unchanged: one Finished line for every close whose first record is
  `isFirst` and `written`, one line per close that settles `written` later, no install card while stopping.
- `managerOfCard` in `start.ts`: the domain owner as today; when no listed ledger owner is found, the one real manager
  of the card's linked worker rows (`cardSync.rowsOf` → `real.workers`), null when none or several.

Out of scope: the intake tool, `BoardWriter`, `CardWants`' rules, the board's display of an unreadable ledger.

## File Structure

Modified:

- `src/plugins/managers/main/intake-state.ts`, `intake-state.test.ts` — `IntakeLedger.aliases`
- `src/plugins/managers/main/initiatives-watch.ts`, `initiatives-watch.test.ts` — `unreadable`, `aliases` on the snapshot
- `src/plugins/mailbox/contract.ts`, `src/plugins/mailbox/main/policy.ts`, `policy.test.ts` — `ledger-unreadable`
- `src/plugins/managers/main/card-sync.ts`, `card-sync.test.ts` — ledger states, `EventTries`
- `src/plugins/managers/main/completion-notice.ts`, `completion-notice.test.ts` — reads the stream
- `src/plugins/managers/main/start.ts` — `boardReadOf`, `managerOfCard`
- `CHANGELOG.md` — one `### Changed` line under `## Unreleased`

No new files. Boundary: no code in the mailbox plugin reads managers types; the event's data is plain strings.

## Tasks

> `wigley:make` ticks a box once its group is committed and proved, and sets `Status: done` in the
> task document in the same change. The run is done when every box is ticked.

Critical path: 02 → 03 → 04 → 05

### Wave 1
- [ ] [Ledger states and aliases on the board snapshot](01-snapshot-ledger-states.md)
- [ ] [The ledger-unreadable mailbox event](02-ledger-unreadable-event.md)

### Wave 2
- [ ] [Card sync: ledger states and the outcome stream](03-card-sync-states-and-stream.md) — after 02

### Wave 3
- [ ] [Completion notice and wiring over the new sync](04-notice-and-wiring.md) — after 01, 03

### Wave 4
- [ ] [Doc re-read](05-doc-re-read.md) — after 04
- [ ] [Final verification](06-final-verification.md)

## Run log
