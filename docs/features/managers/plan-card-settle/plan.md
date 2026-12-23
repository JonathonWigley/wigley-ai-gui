# Card settles — plan

Feature: [managers](../design.md) · Implements: `../design.md` § Settles and the closing result · Ticket: none
Target: `card-model-app` once `plan-card-links` and `stop-gate-followups` are on `main` · Written: 2026-12-23

REQUIRED SUB-SKILL: Use wigley:make to implement this plan

## Goal

A worker says, card by card, what its work met. Each card closes on its own lines, what the user owes becomes one ask
however many cards wait on it, and the worker's closing result shrinks to two lines with the settles joined to it.

**Not released before the manager of this domain allows it.** An `intake` older than the settle event refuses a whole ledger
that holds one. Until then the tools exist only in an app started on a scratch ledger root, and the branch does not land.

## Architecture

- **Two tools** (`main/card-tools.ts`) contributed through `sessions.contributeTools`, main agent only. They call two new
  methods of the one board writer and give the worker the write's own answer.
- **The settle writes are direct calls, not card-sync moves.** The sync retries behind the caller's back; a settle's caller
  is there to call again, and its key makes the repeat harmless.
- **`checks.commitsOf`** says whether a remote holds each commit. The managers plugin looks at no git itself.
- **One registration in the mailbox** (`judgeResults`), beside `holdResults`: managers decides which labels a worker owes.
  The mailbox keeps the eight-label rule for a worker no judge claims.
- **`main/settles.ts`**: pure reads over `Initiative.settles`: a row's settles since a time, the linked cards without one, the
  joined text.

## Preconditions

- `plan-card-links` is finished: `test ! -e docs/features/managers/plan-card-links/plan.md` and
  `grep -n "takeKept" src/plugins/managers/main/card-wants.ts` prints a line.
- `stop-gate-followups` is on the base: `grep -n "commitsOf" src/plugins/checks/contract.ts` prints a line, and
  `SessionCommit` there has `repo` and `state`. Read at `025efaf3d`; it was still changing when this was written. Diff
  `src/plugins/checks/contract.ts`, `managers/main/{start,result-cards,stop-gate}.ts` against that commit first.
- `intake settle --help` exits 0. Checked on a scratch ledger 2026-12-23: a settle answers `written` with `"owes": [ids]`; the
  same key answers `unchanged` with the same ids; an unlinked row `not-yet` (exit 1); an open line with no `--stopped`
  `refused`, naming the line. `update --row --goal` with no `--source` from a session that is not the card's first is `refused`.

## Docs written ahead

Commit `fd68a21e4`: `docs/features/managers/design.md` § Settles and the closing result, marked "Planned in `plan-card-settle`,
not built yet".

## Mandatory Reads

- `AGENTS.md` at the repo's root, through its last line
- `.agents/skills/drive/SKILL.md` for the final verification
- `docs/features/managers/design.md`

## Design Overview

```
settle_card ─► linked? ─► commitsOf(row, hashes) ─► verdict, when given ─► writer.settle ─► answer to the worker
                                                        └─ owes ─► settle-owes event to the manager
send_message kind result ─► mailbox ─► judgeResults ─► short list / eight labels / refusal
held result released ─► settles since its last result, joined ─► stop block ─► follow-ups ─► stale cards
manager's receipt ─► eight labels: close linked cards with no settle · short list: close nothing · Judged: on both
```

**Decisions**

- Two time bounds, both read from the worker's stored messages. Whether a card is settled counts from its last
  `Status: done` result, so a `partial` between does not ask for the same settle twice. The joined text counts from its last
  result of any status, so no settle reaches the manager twice.
- A settle with no `toolUseId` takes a fresh uuid as its key.
- A worker that holds a card may send either list. A worker with none owes the eight labels.
- `partial` and `blocked` pass every check.
- `settle_card` takes an optional verdict for its card. The card model's design has no such argument; without it a verdict on a card
  its own settle closes is lost.
- Nothing names a workflow skill.

**Out of scope**

- The words of the worker and manager rules, which tell workers to use the tools: the managers domain's next part.
- A tool for a manager to settle a card.

## File Structure

New in `src/plugins/managers/main/`: `card-tools.ts` (the tools' definitions and calls), `settles.ts` (the pure reads). New in
`src/shared/`: none; `final-result.ts` grows the shorter list.

```ts
// contract.ts, on Initiative
goalMet: { evidence: string } | null;
settles: readonly CardSettle[];
export interface CardSettle {
  row: string; key: string; at: number; // epoch ms
  met: readonly { line: string; evidence: string }[];
  stopped: string | null; notChecked: string | null;
  commits: readonly { repo: string; hash: string; pushed: boolean }[];
  owes: readonly CardId[];
  decided: readonly string[]; followUps: readonly string[]; paths: readonly string[];
}

// main/board-writer.ts, on BoardWriter
refine(card: CardId, change: CardRefinement): Promise<WriteOutcome>;
settle(card: CardId, settle: SettleWrite): Promise<WriteOutcome>;
// WriteOutcome 'written' and 'unchanged' gain: owes: readonly CardId[]

// main/settles.ts
export function settlesSince(cards: readonly Initiative[], row: string, since: number): readonly { card: Initiative; settle: CardSettle }[];
export function unsettledOf(cards: readonly Initiative[], row: string, since: number): readonly Initiative[];
export function joinedSettles(settles: readonly { card: Initiative; settle: CardSettle }[], nameOf: (card: CardId) => string | null): string | null;

// mailbox/contract.ts, on MailboxMainExports
judgeResults(judge: (rowId: string, body: string) => Promise<ResultVerdict | null>): Disposable; // null: not judged, the eight labels hold
export type ResultVerdict = { kind: 'passed' } | { kind: 'refused'; reason: string };
```

## Tasks

`wigley:make` ticks a box once its group is committed and proved, and sets `Status: done` in the task document in the
same change. The run is done when every box is ticked.

Critical path: 01 → 03 → 05 → 06

### Wave 1

- [ ] [Read settles, and the two writes](01-settle-writes.md)
- [ ] [The shorter result, and who judges it](02-shorter-result.md)

### Wave 2

- [ ] [The two tools](03-card-tools.md) — after 01
- [ ] [Joined settles and the smaller stale block](04-joined-settles.md) — after 01

### Wave 3

- [ ] [Wire the tools, the owed event and the close](05-wire-tools.md) — after 01–04

### Wave 4

- [ ] [Wire the closing result](06-wire-result.md) — after 02, 04, 05

### Wave 5

- [ ] [The release gate](07-release-gate.md) — after 06, and on the manager's word

### Wave 6

- [ ] [Doc re-read](08-doc-re-read.md) — after 01–07
- [ ] [Final verification](09-final-verification.md) — after 08

## Hand-off

Runs after `../plan-card-links/`. Tasks 01 to 06 can be built with the tools guarded; task 07, the release gate, waits on the
manager's word.

**Cold read, two gaps, closed**

- A close after a settle and a short `done` would have overwritten the settle's `stopped` note and raised a false
  `cards-stopped`. Task 05 now leaves out any card the session settled.
- A verdict on a card its own settle closed was lost. `settle_card` takes an optional `judged`, written before the settle (task
  03), and the result's receipt skips a verdict already written (task 06).

**For the Managers session, through the manager**

- `judged` is an argument its tool design does not have, and the worker rules it writes next should name it. If it says no,
  drop it from tasks 03 and 06; a `Judged:` line for a card a settle closed then comes back as `verdict-refused`.

## Run log

Review base:

### Groups

### Contract changes

### Rulings

### Fixes in place

### Review depth

### Review rounds

### Test gate
