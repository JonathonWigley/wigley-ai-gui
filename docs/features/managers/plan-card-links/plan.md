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

- [x] [The card writes: unlink with a line, plan, kept cards](04-card-writes.md) — after 01
- [x] [The cards block in a worker's note](05-cards-block.md) — after 01

### Wave 3

- [x] [A session that closes, and installs that close themselves](06-close-and-installs.md) — after 02, 04, 05

### Wave 4

- [x] [Link by plan folder](07-link-by-plan.md) — after 03, 04, 06

### Wave 5

- [x] [The finished plan's button, and a resumed session](08-hand-over-and-resume.md) — after 04, 06, 07

### Wave 6

- [x] [Doc re-read](09-doc-re-read.md) — after 01–08
- [x] [Final verification](10-final-verification.md) — after 09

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
- 04 · hard · ee3e40c4a · diff read; typecheck, lint and src/plugins/managers tests (1875) pass on the wave · concerns: an unlink in flight whose row is linked and forgotten again drops the newer unlink and its line; takeLedgerLinks can take back a card unlink just removed if its read began before the write; setPlan back to the last-read folder sends nothing until a read shows the other folder
- 05 · standard · e11dae7d4 · diff read; typecheck, lint and src/plugins/managers tests (1875) pass on the wave · concerns: a request or goal holding blank lines can look like a break between cards
- amend (initiatives-model.ts to the plugin root) · standard · 39d91ba1f · diff read; same wave checks · concerns: none
- 06 · hard · a8072dabb · diff read; typecheck, lint and src/plugins/managers + src/plugins/mailbox tests (2255) pass on the wave · concerns: a worker closing within about 5 s of its closing result, before the close is written and read back, still shows in progress, so its manager may get a false cards-stopped; a row id back within the gap loses cards linked to it then; no test holds that a drive run or self-test closes no install ask; two rows closing together on one card send one event under the last title
- 07 · hard · 3e0640506 · diff read; typecheck, lint and whole suite (26,647) pass; grep for workerCardsOf prints nothing · concerns: reports live in memory only, so after an app restart a deleted folder clears no plan and a later-linked card takes no folder until the session reports again; a report before the first good list matches nothing and is not retried; a card given its plan after the report is not linked until the next report; a session tagged manager while its form is open leaves its answer wait until the next start; comments in card-sync.ts and card-moves.ts too narrow
- 08 · standard; four test setups corrected · ae0f77fa2 · diff read; typecheck, lint and whole suite (26,656) pass · concerns: takeKept empties the whole kept list, so a kept card whose ledger the last good list could not read is dropped for good; a resume within the seconds a close is still reading finds nothing kept
- 09 · standard · 5c9681ad6 · diff read; typecheck, lint and the whole suite pass (26,656) · concerns: none
- 10 · main agent · 5c7a86ba6 · self-test passed; in a drive run on scratch ledgers: a reported plan folder linked a user-started session and the card went In progress; Cmd+W moved it to Next with the line intake show holds; Recently closed resumed it under the new row, in progress; one ask card named two cards of two ledgers; Needs you, In progress and Next match the mock text at 2292x1329, 1x pixels. Dropped: hand-over order, folder matching, install auto-close, cards block text, each held by a test · concerns: a card given its plan after the session reported links only on the next report, as task 07 records

### Contract changes
- createPlanLinks: reported, gone, back, linked, dispose → the same plus forget(row) and rename(renamed) · why: a close ends a running match, a renumber carries who set each plan · consumers: 08 · group 07

### Rulings
- An empty-string note, goal or plan is kept as worded, not read as null — only a missing key reads as null — an empty line could draw · group 01
- A card with an ask of another kind never counts, whatever its install wait says — the Decision reads the wait only with no ask — it stays open until the user closes it · group 02
- Gone means the card folder does not exist, even below an ancestor inside a clone — covers a removed worktree nested in the main tree — a missing folder of a second clone with the same repo-relative path also matches · group 03
- A git or files failure on the reported folder itself matches nothing and logs — the plan covers only a failure on one of the folders — a card with the identical path is not linked on that call · group 03
- Amend from the manager (message 12331): page/initiatives-model.ts moves to the managers plugin root beside contract.ts, no behaviour change, its own commit — the planned backend split needs the grouping outside the page — only imports move if wrong · group main agent
- A plan answer or a read showing the folder drops the want only when no other plan write for that card runs — A, B, A in a row keeps the last A — one extra write · group 04
- cards() leaves out cards only kept holds — an unreadable ledger would otherwise tell its manager writes are held — renames reach them through keptCards() · group 04
- A session kept twice with no takeKept between holds both lists — nothing is lost — a resume could get extra cards · group 04
- main/start.test.ts edited outside Files: fixtures for the three new keys and the gone-at-start line — it would fail otherwise — none · group 04
- A card with no title heads its entry with the id alone; an empty request leaves out Request: — nothing to show — a bare entry · group 05
- start.test.ts and link-notes.ts comments edited outside Files — the change made them untrue — none · group 05
- cards-stopped card facts always come from listedInitiatives after the fresh reads end — a good read publishes there first — a stale fact picks who is told · group 06
- A stage no declared workflow names is left out of the line — never shown as an id — a shorter line · group 06
- The last message a worker sent its manager is any kind, progress included — the plan says the last message — a progress line may be quoted · group 06
- A row holding no cards starts neither read — nothing to say — a launch link still queued at the close is unlinked with step and plan only · group 06
- Each card manager is read at the close, and again at the unlink only when it had none — managerOfCard falls back to real.workers, emptied by then — none · group 06
- An installed close is sent once per card per app run and not re-sent from start.ts — card-sync re-sends a failed event itself — none · group 06
- planGone and planChanged count from any origin but replay, since the plan watch sends them as observed — a live-only check would make both dead · group 07
- the three signals act only while the flow plan is marked reported — a folder inferred from a file write is no report — if wrong, its deletion or return changes no card · group 07
- back sets the folder on open cards another row has not set since — if wrong, one card keeps the other row folder · group 07
- links read from a ledger count as linked, so they take the folder the row reported · group 07
- a resumed manager row takes nothing and leaves the kept list — if wrong, it does not get worker cards back · group 08
- a build row that already closed gets nothing and the plan row keeps its cards — if wrong, one manager link is missed · group 08
- a resume waits for the card sync start on the first good list, and sets the form and review waits at the link · group 08
- design.md names verdict among the once-only card events, as the code does — the line listed three — one word if wrong · group 09
- The install target takes one trailing parenthetical with none inside it — task 02 says a target naming a second thing never counts, and its pinned pattern let one through — a nested aside leaves the card open · group main agent
- A resume also links kept cards whose ledger is not read now — task 08 names cards the last list shows open, and an unread card is not a closed one — a card closed meanwhile sends one card-refused · group main agent
- Review findings 6, 7 and 8 get one fix: card sync ignores a ledger read that started before the card had its last landed write (LedgerState and LedgerInitiatives gain asOf, CardSync gains writesLanded) — the manager asked for the shared cause to be fixed where wants and reads are compared — a card waits one more read before it is compared · main agent
- Card sync asks for one more read of the ledger after each landed write (deps gain reread) — intake appends to the ledger before it commits and answers, so the read the file watch starts can predate the answer with none after it — one more intake show per landed write · main agent
- One function, judgeOwed, judges what a card is owed, on each read and each answered write or event; settled and refused of the wants became dropWant — the third repeat of the pending-end rule, stepped back by the manager — a wrong case leaves an end or an answer mark on the list until the next read · main agent
- A failed write or event leaves its card unjudged until the next read — the write may have landed — an end waits one read longer · main agent
- A failed write counts as one that may have landed until a show started after it; the show is asked for at the next clean answer on the card, never at the failure — a reread per failure would loop while intake is down — an owed end or answer mark can wait until the ledger is next shown · main agent
- Only a failed verdict holds back answer marks; any other failed write only stops an end — a failed link would otherwise keep an open form out of Needs you until the next show — an answer mark can be sent beside a failed write that is not a verdict · main agent

### Fixes in place
- main/card-wants.ts rename — a renumber onto a card the same row still links left a link and a pending unlink of one card — the pending unlink is dropped · group 04

### Review depth
- 01 · depth Full · changes a shared contract and how card data is read (`Initiative` in managers `contract.ts`) · cites: `+  for: readonly CardName[];`
- 02 · depth Full · changes a shared contract and crosses from plugin to core (`MainServices`) · cites: `+  appVersion: string;`
- 03 · depth Standard · over 200 added lines, so never Light; a new tested module with no contract, format or lifecycle change · cites: `+export function createPlanFolders(deps: PlanFolderDeps): PlanFolders {`
- 04 · depth Full · changes a save format (`WantsRecord`), a shared contract and concurrency · cites: `+  stops: Readonly<Record<string, Readonly<Record<CardId, string>>>>;`
- 05 · depth Standard · never Light (16 files, concern reported); no shared contract, saved format or lifecycle change · cites: `+    ...(packet.details === null ? [] : [packet.details]),`
- 06 · depth Full · changes a shared contract (new mailbox event kind) and the lifecycle of session close · cites: `+      kind: 'cards-stopped';`
- 07 · depth Full · concurrency (async folder matching raced by newer reports and closes) · cites: `+      if (reportOf(row) !== report) {`
- 08 · depth Full · changes a shared contract (`LaunchLink`) and the session resume lifecycle · cites: `+  startedBy: string | null;`
- 09 · depth Full · the doc re-read group: design signal, docs written ahead (risk_rules.py) · cites: `+**Links by plan, hand-over and close**:`

### Review rounds
- check step · 5c9681ad6 · no hits; typecheck clean
- implementation review · f4811751a2e0d640f996f8f6222ac7cadf3902a0 · NEEDS FIXES: 0 critical, 6 important, 12 minor, 2 pre-existing
- fix range 1 · 6bfc29f19..008e99c98 · tier High: concurrency between ledger reads and writes, and session lifecycle · hard fix B, design call: the interface of session-closes.ts · re-review: correctness
- re-review 1 · 008e99c98 · NEEDS FIXES (2 important, 3 minor; 1 of them pre-existing)
- fix range 2 · 008e99c98..51428c92b · tier Medium: ordering of card writes against ledger reads, all in the card sync, covered by table tests · re-review: correctness
- re-review 2 · 51428c92b · NEEDS FIXES (1 minor, a repeat, sent in a form; 1 minor pre-existing, folded into its choices)
- merge · 3a5633648 · origin/main 1.131.2; one test row of main fixed after it, c0b1db255 (its card was listed nowhere)
- fix range 3 · 7a0c56ef4 · tier Medium: ordering of card writes against ledger reads, one module, one test table · hard, design settled in the form answer · re-review: correctness, that change only
- re-review 3 · fe1cee01f · NEEDS FIXES (2 important, one cause: a failed write that may have landed is judged on an older show; behaviour older than this range). Settled without a form on the terms of the manager answer to the same rule: internal, one module, fixed in the one function
- fix range 4 · c3c8d7703 · tier Medium: ordering of card writes against ledger reads, one module · hard · re-review: correctness, that commit only
- re-review 4 · c3c8d7703 · PASS (1 minor, older: a verdict sent under an alias does not guard the card under its folder id; fixed in the last fix pass)
- last fix pass · tier Low: the answer guards compare folder ids, one module, three new table rows · no re-review per the last fix pass rule
- merge 2 · 66b7fbcf2 · origin/main 1.132.1; conflicts in CHANGELOG.md (both kept) and rules/manager.md (theirs)
- close pass · 3132c50c1 · 12

### Test gate
- Medium: card writes to ledgers, one plugin with small seams · the whole suite: 27,095 passed in 1,085 files, since the change crosses four plugins and a main merge · typecheck, lint and 14 Python script suites passed · skipped: none · known: none · PASS
