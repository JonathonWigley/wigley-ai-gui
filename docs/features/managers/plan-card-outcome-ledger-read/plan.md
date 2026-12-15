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
  listed ledger whose show reads nothing (`unreadable`, with the logged line) and an alias → ledger-name map.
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
  it is unreadable (a read, want change or event finding any wanted card there); the sync remembers the ledger as
  told until a read shows it `read`. No manager: logged once, the ledger marked told all the same. The first good
  read after a gap releases every held move and event on the ledger.
- `EventTries` is an `AsyncIterable<EventTry>`, `EventTry = { outcome: WriteOutcome; isFirst: boolean; isLast:
  boolean }`. The sender's first try is the only record with `isFirst`. `not-yet` and `failed` tries are records with
  `isLast: false`; the settling try has `isLast: true`. A joining caller's stream starts at the next try and reads
  `unchanged` for `written`. Dispose ends every open stream with `{ outcome: STOPPED, isFirst: false, isLast: true }`.
  An unknown-ledger refusal on a first try is one record, `isFirst: true, isLast: true`. Records are buffered per stream, so a
  caller that never reads (`start.ts`) loses nothing and blocks nothing.
- The completion notice's behaviour is unchanged: one Finished line for every close whose first record is
  `isFirst` and `written`, one line per close that settles `written` later, no install card while stopping.
- `managerOfCard` in `start.ts`: the domain owner as today; when no manager's domain holds the ledger, the one real
  manager of the card's linked worker rows (`cardSync.rowsOf` → `real.workers`), null when a row is unmapped, the rows
  map to several managers, or none is linked. Two owners stay null.

Out of scope: the intake tool, `BoardWriter`, `CardWants`' rules, the board's display of an unreadable ledger.

## File Structure

Modified:

- `src/plugins/managers/main/intake-state.ts`, `intake-state.test.ts` — `IntakeLedger.aliases`
- `src/plugins/managers/main/initiatives-watch.ts`, `initiatives-watch.test.ts` — `unreadable`, `aliases` on the snapshot
- `src/plugins/mailbox/contract.ts`, `src/plugins/mailbox/main/policy.ts`, `policy.test.ts` — `ledger-unreadable`
- `src/plugins/managers/main/card-sync.ts`, `card-sync.test.ts` — ledger states, `EventTries`
- `src/plugins/managers/main/completion-notice.ts`, `completion-notice.test.ts` — reads the stream
- `src/plugins/managers/main/start.ts`, `start.test.ts` — the snapshot literal (01), `boardReadOf`, `managerOfCard` (04)
- `CHANGELOG.md` — one `### Changed` line under `## Unreleased`

No new files. Boundary: no code in the mailbox plugin reads managers types; the event's data is plain strings.

## Tasks

> `wigley:make` ticks a box once its group is committed and proved, and sets `Status: done` in the
> task document in the same change. The run is done when every box is ticked.

Critical path: 02 → 03 → 04 → 05

### Wave 1
- [x] [Ledger states and aliases on the board snapshot](01-snapshot-ledger-states.md)
- [x] [The ledger-unreadable mailbox event](02-ledger-unreadable-event.md)

### Wave 2
- [x] [Card sync: ledger states and the outcome stream](03-card-sync-states-and-stream.md) — after 02

### Wave 3
- [x] [Completion notice and wiring over the new sync](04-notice-and-wiring.md) — after 01, 03

### Wave 4
- [x] [Doc re-read](05-doc-re-read.md) — after 04
- [ ] [Final verification](06-final-verification.md)

## Run log

Review base: 00c67d9ef3fa5d4bc9bc5f518e4719f9aa494b48
### Groups
- 02 · hard · e1c2aa15b · diff read matches Produces; wave 1 typecheck passed · concerns: none
- 01 · hard (one outside-Files ticket ruled: selftest-fixture.test.ts) · 79a5dc478 · diff read matches every Produces; wave 1 typecheck passed · concerns: the list-drop count in takeLedgers is not separately testable (parents always changes too)
- 03 · deep · 7097e9b72 · diff read: every Produces present, removed names gone; card-sync.test.ts 59 passed; full compile waits on 04 by plan · concerns: design.md's board-writer section says every caller reads one stream (05 fixes); lastShown rename unobservable; managerOf may get an unparseable id (04 must return null); formatting unchecked
- 04 · deep → deep: two stale start.test expectations · b5161a41c, ac27f7036 · diff read matches Decisions; typecheck passed; first npm test failed 2 of 04's new start.test cases (stale fixtures), fixed in ac27f7036: start.test 261 and card-sync.test 59 pass · concerns: no start-level test of boardReadOf aliases/unread or the fallback's null branches; formatting unchecked by the implementer
- 05 · standard · 669f2c2b9 · diff read: design.md, AGENTS.md managers paragraph and mailbox SKILL.md match the code; oxfmt --check clean on the five docs; the firstTried/coverOf grep is empty apart from two unrelated uses of the word 'uncovered' · concerns: the extended grep hits the plain word 'uncovered' in src/plugins/demo/contract.ts and drive-commands.test.ts, unrelated
### Contract changes
- CardSync gains isLedgerHeld(card): true while the card's ledger is unread or unreadable; the completion notice's sync dep is Pick<CardSync, 'event' | 'isLedgerHeld'> (review fix e7d7de202)
### Rulings
- 05 also re-reads AGENTS.md's managers architecture line (card sync, completion notice), which describes the uncovered-card rules and firstTried this run removes — the repo's AGENTS.md is the doc a future agent reads first — a stale architecture line misleads every managers change · main agent
- 01's Files widen to src/plugins/managers/main/selftest-fixture.test.ts: its expected readLedgers entry gains aliases: [] — the missing-aliases-reads-[] Decision changes that exact-equality fixture — none, a test expectation only · main agent
- An alias naming a listed ledger of any kind is dropped, not only a domain one — a session ledger's own ids must not route to a domain — an alias equal to a session ledger name would not map · group 01 · group 01
- A nothing outcome publishes when it drops a read or its line changes; only an identical line publishes nothing — the Tests row asks for that — one extra publish per changed stderr · group 01 · group 01
- A move on an alias id between reads is written under the alias id (intake resolves aliases) and renamed at the next read, not renamed first — the Decisions rename at each read — if the folder id was meant, about five lines in changed/event · group 03 · group 03
- Unknown-ledger refusal carries card: null, WriteOutcome's convention for an id naming no item — 04 reads no card off a refused close · group 03 · group 03
- Want changes during a gap are kept in changedWhileHeld and their pending unlinks and clears go at the first read showing the ledger read — matches the deferred want change — a stale unlink after a long gap · group 03 · group 03
- A move or event already running when its ledger turns unknown settles by its in-flight outcome, not a refusal — the write already went — none · group 03 · group 03
- 04's Files widen to card-sync.ts for one swap: moveAnswered's refused case tells the manager before it drops the refused link's want, so managerOfCard's linked-worker fallback still sees the row — the plan's Decisions send a refused link's card-refused to the worker's manager — the refused worker's own row now counts for the fallback · main agent
- managerOfCard maps an alias ledger to its folder before the owner lookup — alias ids persist between reads — three lines · group 04 · group 04
- An unknown-ledger launch logs no refused start: the link is refused before the turn starts, so no start is raised — the start-included rule covers a still-linked card — a start refusal goes unlogged · group 04 · group 04
- Finding 4 (a linked row outside real.workers vetoes the fallback manager) kept as the plan's Hand-off decided — main agent
### Review rounds
- Round 1 (10fa70467): NEEDS FIXES — 2 Important (waiting events never joined; a held close held the Finished line), 6 Minor; lead-applied 4dc990cc4 (design.md refused-moves prose); fixes e6b55d807, c5e688874 (also an alias id's lost --since-renumber guard the new start rows found), e7d7de202. Fix range 4dc990cc4..e7d7de202 tier: Medium — event joining, completion-notice timing and the renumber guard move behaviour; re-review runs.

## Hand-off

Cold read (two Sonnet readers over 01–02 and 03–05) and premise check (one Opus reader per code task: 01 16/16 hold,
02 9/10, 03 31/32, 04 26/27) found these gaps; each is closed in the task named.

- 01: a missing `aliases` reads as `[]` like `parent` (was `invalid`, which would blank the board on an older `intake`
  and break every ledger fixture); a non-list or non-string element stays `invalid`.
- 01: `start.ts`'s snapshot literal and the watch tests' snapshot literals gain `unreadable` and `aliases`, so wave 1
  compiles.
- 01: `aliases` maps to the ledger name (card-id prefix), not the `folders` path; domain ledgers only; a real name
  beats an alias; a doubly claimed alias goes to the first in list order; an alias-only relist publishes.
- 01: `unreadable` clears in `showNothingAndRetry` and on a list drop; tests for `kept`, drop and a repeated exit 2.
- 02: rung raised to hard (03 consumes its `EventData` member); the `card-refused` comment premise corrected.
- `docs/features/mailbox/design.md` kinds list and data sentence gained `ledger-unreadable` (fixed in the docs-ahead
  commit's file, committed with this hand-off).
- 03: the state lookup resolves aliases first, so an alias id between reads is never refused; an unparseable card id
  is refused with no write; `owned` counts only for a `read` ledger; restored wants on an unlisted ledger are refused.
- 03: "a write is held" pinned (a read, want change or event finding any wanted card on the ledger); no-manager marks
  the ledger told (one log line per outage); the first good read after a gap releases every held move and event;
  `isFirst` only on the sender's first record; `sendEvent` gets its `notSent` callback; added test rows.
- 04: rung raised to deep; `start.test.ts` joins its files, with the `other/I4` case split into a listed-unowned and an
  unlisted ledger plus cases for the unreadable mail and the fallback; `managerOfCard` falls back only on zero owners,
  any unmapped row giving null, worded the same in plan.md; the CHANGELOG `### Changed` heading is added by the task.
- 05: code and the Decisions win over a doc; Done when greps the removed names.

Notices not yet sent (for the manager's review):

- Decided: `managerOfCard` falls back to the single real manager of the card's linked workers when no domain holds
  the card's ledger, so an unknown-ledger refusal still reaches someone.
- Decided: the unreadable notice goes once per outage, at the first held write, and the no-manager case logs once.
- Decided: a missing `aliases` in `intake ledgers --json` reads as none rather than invalid.
- Decided: a card restored from the saved record onto a ledger the first read does not list is refused at once.
- Decided: no live check; the change is main-process logic pinned by unit tests (06 names what stays unchecked).
