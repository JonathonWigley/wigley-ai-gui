# Card links — plan

Feature: [managers](../design.md) · Implements: `../design.md` § The Initiatives data, § The manager's side pane · Ticket: none
Target: `card-model-app`, landing on `main` · Written: 2026-12-23

REQUIRED SUB-SKILL: Use wigley:make to implement this plan

## Goal

The app reads every card field the intake tool now writes, and keeps each card linked to the session that works on it:
through a plan folder, the finished plan's button, a close and a resume. An install card closes itself once the running
app is at or above its version. No settle is written.

This plan is a release of its own. `plan-card-settle` builds on it and is released later.

## Architecture

One plugin, `managers`, plus three small seams outside it.

- **Reader** (`main/intake-state.ts`, `main/initiatives-watch.ts`): the ledgers' cards, now with their real fields.
- **Card wants** (`main/card-wants.ts`), the one record of what each card should hold, gains three facts: the line an
  unlink leaves, the plan folder, and the cards a closed session held. All persist in `managers.json`, so a quit loses
  none and a renumber renames them with the rest.
- **Pure modules**: `install-asks.ts` (which install cards the running app satisfies), `plan-folders.ts` (whether two
  paths are one plan folder), `stopped-line.ts` (where a session stopped), `cards-block.ts` (the worker's cards block).
- **Wiring** in `main/start.ts`, the only place that hears chat, workflow and mailbox.
- **Outside the plugin**: `MainServices.appVersion` (contracts and main), `LaunchLink.startedBy` may be null (workflow),
  one event kind `cards-stopped` (mailbox).

## Preconditions

- The branch sits on local `main` `75b79f360` (1.130.0): `git merge-base HEAD main` prints it. Diff from this tip at the
  start; `git diff --name-only 75b79f360..main`.
- `intake settle --help` exits 0 on this machine, so `show --json` gives `goal`, `done_when`, `goal_met`, `plan`, `ask`,
  `for`, `settles`: checked 2026-12-23 on a scratch ledger.
- On that ledger: `update <ledger> <id> --plan=<folder> --actor app` answers `written`, then `unchanged`; `--plan=none`
  clears it; on a `done` card both are `refused`. `unlink … --stopped=<text>` with another row left ignores the text;
  on the last row it sets `routed` and `note`. `close <ask> --evidence=<text> --actor app` answers `written`, then
  `unchanged`.
- No build here writes to a ledger the user has. A live check sets `DECISION_DOMAINS_ROOT` to a scratch folder and
  `MANAGERS_DRIVE_REAL_INTAKE=1`.

## Docs written ahead

Commit `fd68a21e4`: `docs/features/managers/design.md`, and the comments of `src/plugins/managers/manifest.ts`. Each part
not built is marked "planned in `plan-card-links`, not built yet".

## Mandatory Reads

- `AGENTS.md` at the repo's root, through its last line
- `.agents/skills/drive/SKILL.md` for the final verification
- `docs/features/managers/design.md`

## Design Overview

```
workflow signal planReported ──► plan-links ──► link(row, cards whose plan is that folder)
                                     └────────► setPlan(card, folder) ──► intake update --plan
button on a finished plan ─────► link(new row, cards) ─► unlink(plan row, cards passed)
session closes ─► stopped line ─► forget(row, {stopped, session}) ─► intake unlink --stopped
                       └────────► cards-stopped event to the card's manager
session resumed ─► takeKept(harness session) ─► link(new row, cards still open)
good read ─► installsDone(cards, app version) ─► event close
```

**Decisions**

- A plan folder and an unlink's line are wants, not events: a newer value replaces an older one still waiting on its
  ledger, so a late retry never writes the old one over the new.
- Linking by plan includes sessions the user started. Only a manager row is never linked (the managers session's ruling
  behind `design.md` § Links by plan).
- The hand-off links first, then unlinks the plan session from the cards it passed and no others. A session linked by
  reporting a plan unlinks nobody.
- A session that is itself unlinked while open leaves no line: only a close writes `--stopped`.
- The cards block wakes no running worker.
- The list's look and Next's first five with a `<n> more` fold are signed off by the user, as built in `22ca49e2c`.

**Out of scope**

- Settles, the two tools, the shorter result: `plan-card-settle`.
- Matching a plan across two separate clones of one repo.
- Restoring a resumed session's manager. Only its cards come back.
- The two untrue "reopened card goes to `in progress`" lines: branch `docs-rewrite-go-live` fixes both.
- A `cards-stopped` event for a row found gone at app start. The card's note says so and it shows in Next.

## File Structure

New, all in `src/plugins/managers/main/`, each a pure module with its test beside it:

| File | Holds |
|---|---|
| `install-asks.ts` | `installsDone` |
| `plan-folders.ts` | `createPlanFolders` |
| `stopped-line.ts` | `stoppedLineOf` |
| `cards-block.ts` | `cardsBlockOf` |
| `plan-links.ts` | `createPlanLinks` |

Shared signatures more than one task uses:

```ts
// contract.ts
export interface DoneLine {
  line: string; // 'L1', …
  text: string;
  met: { evidence: string } | null;
  dropped: { why: string } | null;
}
export interface CardName { id: CardId; name: string | null } // null: no read ledger holds the card
// on Initiative
goal: string | null; doneWhen: readonly DoneLine[]; plan: string | null; for: readonly CardName[];
// CardMove
| { kind: 'unlink'; row: string; stopped: string | null }
| { kind: 'plan'; folder: string | null }
| { kind: 'close'; evidence: string; cause: 'result' | 'installed' }

// main/card-wants.ts, on CardWants
unlink(row: string, cards: readonly CardId[]): void;
forget(row: string, ending?: RowEnding): void;
setPlan(card: CardId, folder: string | null): void;
takeKept(session: string): readonly CardId[];
export interface RowEnding {
  session: string | null; // the harness session id the row's cards are kept under
  stoppedOf(card: CardId): string | null;
}
```

Boundary rules: `managers` imports no other plugin's `main/`; the workflow helper `planCopies` is not exported, so
`plan-folders.ts` reads `services.git` itself. No file names a workflow skill.

## Tasks

`wigley:make` ticks a box once its group is committed and proved, and sets `Status: done` in the task document in the
same change. The run is done when every box is ticked.

Critical path: 01 → 04 → 06 → 07 → 08

### Wave 1

- [x] [Read the new card fields](01-read-card-fields.md)
- [x] [Which install cards the running app satisfies](02-install-asks.md)
- [x] [Two paths, one plan folder](03-plan-folders.md)

### Wave 2

- [ ] [The card writes: unlink with a line, plan, kept cards](04-card-writes.md) — after 01
- [ ] [The cards block in a worker's note](05-cards-block.md) — after 01

### Wave 3

- [ ] [A session that closes, and installs that close themselves](06-close-and-installs.md) — after 02, 04, 05

### Wave 4

- [ ] [Link by plan folder](07-link-by-plan.md) — after 03, 04, 06

### Wave 5

- [ ] [The finished plan's button, and a resumed session](08-hand-over-and-resume.md) — after 04, 06, 07

### Wave 6

- [ ] [Doc re-read](09-doc-re-read.md) — after 01–08
- [ ] [Final verification](10-final-verification.md) — after 09

## Hand-off

Two plans, run in order. This one releases alone and writes no settle. `../plan-card-settle/` builds on it and on
`stop-gate-followups`; its tools stay behind a guard until its release gate, which waits on the manager's word.

**Cold read, one gap, closed**

- A closing session's harness id was read after its row was gone, so a resume would have linked nothing. Task 06 keeps the id in its
  own map, the tests of 06 and 08 remove the row first as the app does, and task 10 checks a live close and resume.

**For the manager**

- The user signed off the list's look and Next's first five with a `<n> more` fold. The look is built, in `22ca49e2c`.
- The two untrue lines about a reopened card are left to `docs-rewrite-go-live`, which fixes both.
- Before make: rebase onto what has landed. The base is local `main` at `75b79f360`; nothing is pushed.

## Run log

Review base: 8686615660f150a60d28885952d8df48c900cd36

### Groups
- 01 · standard · c8559589d · diff read; typecheck, lint and src/plugins/managers tests (1830) pass on the wave · concerns: withCardNames resolves a ledger alias itself, as card-sync.ts folderIdOf does: two copies of one rule; demo-steps.ts keeps its own Initiative literal
- 02 · standard · 5d311456e · diff read; typecheck, lint and src/plugins/managers tests (1830) pass on the wave · concerns: a card with no ask and two install waits is judged on the first alone, so a second thing owed could be closed with it
- 03 · standard · 31d69861d · diff read; typecheck, lint and src/plugins/managers tests (1830) pass on the wave · concerns: none

### Contract changes

### Rulings
- An empty-string note, goal or plan is kept as worded, not read as null — only a missing key reads as null — an empty line could draw · group 01
- A card with an ask of another kind never counts, whatever its install wait says — the Decision reads the wait only with no ask — it stays open until the user closes it · group 02
- Gone means the card folder does not exist, even below an ancestor inside a clone — covers a removed worktree nested in the main tree — a missing folder of a second clone with the same repo-relative path also matches · group 03
- A git or files failure on the reported folder itself matches nothing and logs — the plan covers only a failure on one of the folders — a card with the identical path is not linked on that call · group 03
- Amend from the manager (message 12331): page/initiatives-model.ts moves to the managers plugin root beside contract.ts, no behaviour change, its own commit — the planned backend split needs the grouping outside the page — only imports move if wrong · group main agent

### Fixes in place

### Review depth

### Review rounds

### Test gate
