# Initiatives needs-you — plan

Feature: managers (Initiatives section) · Implements: none · Ticket: none (intake I64, I66, I68 in the `harness` ledger)
Target: `main` of `wigley-ai-gui` and `main` of `ai` · Written: 2026-12-03

REQUIRED SUB-SKILL: Use wigley:make to implement this plan

## Goal

A manager's Initiatives section shows only what the user owes: the open intake items that wait on the user's answer,
review or input, grouped by that kind, each under a short title. Items under way with nothing owed are not shown.
The section summary, the manager's card line and its Manager flow tag count those items (`2 need you`) in place of
the open count.

I68: a manager's composer becomes the chat box alone, whose border turns accent and which reads `Compacting… 0:42`
while empty as the manager compacts, and the manager card drops its context meter and shows `compacting` as its state.

## Architecture

Two repos, one data flow:

- `ai` repo, `wigley-agents/tools/intake/intake` (Python): the ledger gains two item fields, `title` and `waits`,
  set by `intake add --title`, `intake update --title` and `intake update --waits <kind> [<text>] | none`, and shown in
  `show --json` (still version 1, two added fields), the `show` table's Waits column and `history`.
- App repo, `src/plugins/managers`: main parses the two fields (`intake-state.ts`) into `Initiative`
  (`contract.ts`); the page groups the initiatives that need you (`initiatives-model.ts`), builds the reshaped
  layout input (`hub-sections.ts`, `layouts/layout.d.ts`) and the default layout draws it (`layouts/default/`); the
  card line counts need-you (`card-line.ts`, `start.ts`).
- App repo, `src/plugins/workflow`: `FlowBase.open` becomes `FlowBase.needYou`, its template variable `{base.needYou}`,
  and the Manager flow's progress reads ` · {base.needYou} need you`; `managers/main/manager-flow.ts` sets it.
- The manager writes the fields, per `auri:managing-workers` § Intake (written ahead). The app only reads.
- App repo, `src/plugins/chat` (I68): the `addNoticeHiding` reader seam becomes `addChatOnly`, published as
  `ChatSessionInfo.chatOnly`; a chat-only row hides notices as today and its composer draws the box alone, which chat
  marks while the session compacts. Managers registers its real manager rows, as it does now. Usage's row meter loses its `briefBuild`;
  the manager card line gains the `compacting` state.

## Preconditions

Each re-run by `wigley:make` before the first subagent:

- App docs ahead are on branch `plan/initiatives-needs-you` at `29a2d9554` (plus this plan's commit), based on app
  `main` `1ebee3828`: `git -C /Users/jonathonwigley/Documents/wigley-ai-gui log --oneline -3 plan/initiatives-needs-you`.
- `ai` docs ahead are on branch `plan/initiatives-needs-you` of the `ai` clone at `23da548ed`, based on
  `origin/main` `1122c5500`, in worktree `/Users/jonathonwigley/Documents/.worktrees/ai-initiatives-needs-you`:
  `git -C /Users/jonathonwigley/Documents/ai log --oneline -2 plan/initiatives-needs-you`. Task 01 works on this branch;
  task 05 runs `wigley-push` on that worktree once its README commit is in, landing 01 and 05 together.
- `FlowBase.open` is read only where the File Structure lists (measured at plan time, re-verify):
  `grep -rn "base.open\|base\.open" src --include='*.ts'` in the app worktree lists `workflow/contract.ts`,
  `workflow/declared/templates.ts` and `templates.test.ts`; `tsc` finds every `open:` literal of a `FlowBase`.
- An `intake` write under a `DECISION_DOMAINS_ROOT` outside any git work tree writes the file without a commit or
  push (`store_git.write_and_commit`): check `git -C /private/tmp rev-parse` fails before task 06 writes there. Never
  run an `intake` write against `~/wigley-agents/domains` from this run: each write there commits and pushes `ai`.
- Q1 (the look) is answered: cards, option 2; `docs/features/managers/mock.md` § Initiatives section holds it.
- The compacting mark (I68) is answered: option 2, an accent border on the box and `Compacting… <m:ss>` while the
  box is empty (Work Harness #5386); task 07 and `docs/features/chat-bar/design.md` § The composer hold it.

## Docs written ahead

- App, commit `29a2d9554`: `docs/features/managers/design.md` (Initiatives, The Manager flow, The manager's side
  pane, card line), `docs/features/managers/mock.md` (§ Initiatives section, card line), `docs/features/workflow/design.md`
  (Manager flow table and progress, strip example), `docs/features/feature-contributions/design.md` (`{base.needYou}`),
  `agent-plugin/skills/managing-workers/SKILL.md` § Intake (step 1 `--title`, new step 6 What the user owes).
- App, I68 commit: `docs/features/chat-bar/design.md` (chat-only row, context line), `docs/features/managers/design.md`
  (card line `compacting`, brief foot, § The manager's composer, Hiding), `docs/features/agent-chat/design.md`
  (`addChatOnly`, `chatOnly`), `docs/features/usage/design.md` (row meter, composer part), `AGENTS.md` (composer part,
  status part, managers entry).
- `ai`, commit `23da548ed`: `wigley-agents/tools/intake/README.md` (Items `title` and `waits`, add and update flags,
  refusals, Waits column).

## Mandatory Reads

- `/Users/jonathonwigley/Documents/wigley-ai-gui/AGENTS.md` (whole) — every app task.
- `~/wigley-agents/AGENTS.md`, `~/wigley-agents/WigleyRepos.md` § Commit and push — task 01 and the close.
- `wigley:writing-code`, `wigley:writing-tests` (read from
  `/Users/jonathonwigley/Documents/ai/wigley-ai-marketplace/plugins/wigley/skills/`).

## Design Overview

```
manager ──intake add --title / update --waits──▶ intake.jsonl (ai tool, sole writer)
                                                     │ show --json  {…, title, waits}
                                                     ▼
main: intake-state.readLedgerShow ─▶ Initiative{…, title, waits} ─▶ managers.initiatives slot
                                                     │
page: initiativesModel ─▶ groups answer│review│input (open ∧ waits≠null), parked, done
        ├─ hub-sections ─▶ InitiativesInput{groups, folds} ─▶ layout.initiatives (default: cards under group heads)
        │                   summary `<n> need you`
        └─ start.drawCard ─▶ managerCardLine{needYou} ─▶ `working · 2 need you`
main: managerBase ─▶ FlowBase{needYou} ─▶ Manager flow tag `Managing · 2 need you`
```

Decisions (from Work Harness, message #5282, and the agent's Decided notices it accepted):

- Short title: a ledger `title` field the manager writes (Q2 option 1); an item without one shows its request, cut to
  one line. The full request is the item's tooltip.
- What the user owes: a ledger `waits` field, kind `answer`, `review` or `input` plus an optional short text
  (Q3 option 1). Its text, when set, replaces the worker line; with no text the item shows its workers. No signal is
  derived in the app.
- Under-way items with nothing owed are not shown at all (Q4 option 1). Parked and Done stay as folded counts.
- Group order answer, review, input; an empty group is left out; with none, a dim `Nothing needs you` line.
- `N need you` replaces `N open` on the section summary, the card line and the Manager flow tag.
- The look: option 2, cards under group heads (Q1, the user's pick: "it gives more clarity and there shouldn't be
  nearly as many active at a time any more"); `mock.md` § Initiatives section holds the spec.
- From Work Harness's correction (2026-12-03): `--waits` on `add` and `update`; `close` and `drop` clear it; the
  skill marks a topic the conversation moved on from unresolved. Its "one quiet count line that opens the rest" was
  superseded by message #5282 (Q4: not shown at all); Parked and Done stay as folds.
- Settled by the agent: `--waits none` clears (on `update`);
  a title is at most 40 characters; title and waits text are one line (a newline is refused); `show --json` stays
  version 1 with the two fields added (null when unset); `history` prints a waits as `waits=<kind>: <text>`,
  `waits=<kind>` or `waits=none`; an item whose `waits` the app cannot read is skipped and logged, like an unknown
  state; `FlowBase.open` is renamed `needYou` rather than kept with a new meaning (local tools, no compatibility kept).
- I68, from the user via Work Harness: a manager's composer is the box alone plus one compacting mark; the context
  meter, cache, workflow strip with its Headless chip, repo, branch, model and mode chips and spend go. Workers keep
  theirs. Settled by the agent (Decided, sent with #5373): the agent strip, build offer, type hint and running-key
  hints go too, attachments stay; one chat seam (`addNoticeHiding` → `addChatOnly`, one flag for both behaviours)
  rather than a second reader or four plugins reading managers; the pickers stay on their keys with no new command;
  the manager card drops usage's meter row and ranks `compacting` first. Headless keeps its routes (`<Leader>wh`,
  `set_headless`, inheritance) but shows nowhere on a manager row: a card tag is a follow-up for Work Harness.
  The user picked the box mark (option 2, #5386): the border is the mark that stays once the user types.

Out of scope:

- Backfilling titles and waits on the live `harness` ledger's open items: the manager's job once this ships, named in
  the hand-off for Work Harness.
- Worker chat parts of the same layout files (Stop Report Filter's area): leave `workerChat` and its CSS untouched.
- A Headless mark for a manager row (I68 follow-up).

## File Structure

App repo (`/Users/jonathonwigley/Documents/wigley-ai-gui`, run from its worktree):

- modify `src/plugins/managers/contract.ts` — `Initiative.title`, `Initiative.waits`, `InitiativeWaits`,
  `needsYou`, `needYouCount`.
- modify `src/plugins/managers/main/intake-state.ts`, test `intake-state.test.ts` — parse `title`, `waits`.
- modify `src/plugins/managers/page/initiatives-model.ts`, test `initiatives-model.test.ts` — groups.
- modify `src/plugins/managers/layouts/layout.d.ts` — `InitiativesInput` reshaped, `ManagerCardLineInput.needYou`.
- modify `src/plugins/managers/layouts/default/layout.js`, `layout.css`, test `layout.test.ts` — the new
  `initiatives` and the card line's count.
- modify `src/plugins/managers/page/hub-sections.ts`, test `hub-sections.test.ts`.
- modify `src/plugins/managers/page/card-line.ts`, `start.ts`, tests `card-line.test.ts`, `start.test.ts`.
- modify `src/plugins/managers/page/demo-steps.ts`, test `demo-steps.test.ts` — sample initiatives with titles and
  waits.
- modify `src/plugins/managers/main/manager-flow.ts`, tests `manager-flow.test.ts`, `main/start.test.ts`.
- modify `src/plugins/managers/main/initiatives-watch.test.ts` — its `Initiative` helper.
- modify `src/plugins/workflow/contract.ts`, `declared/templates.ts`, `page/demo-steps.ts`, `page/start.ts`, and the tests holding a
  `FlowBase` literal: `flow.test.ts`, `page/workflow-view.test.ts`, `page/demo-steps.test.ts`,
  `declared/templates.test.ts`, `declared/checklist-hook.test.ts`, `main/start.test.ts`, `main/flow-store.test.ts`.
- modify `src/plugins/managers/manifest.ts` — comments that name the open count.
- modify `CHANGELOG.md` (Unreleased).
- I68 (task 07): modify `src/plugins/chat/contract.ts`, `main/chat-sessions.ts`, `main/start.ts`,
  `main/preview/chat-preview.ts`, `page/entry-list.ts`, `page/chat-view.ts`, `page/composer-kit.ts`,
  `page/composer-input.ts`, `page/chat.css`, `layouts/layout.d.ts`, `layouts/default/layout.js`;
  `src/plugins/managers/main/start.ts`; the test supports and tests that name the renamed seam (task 07's Files).
- I68 (task 08): modify `src/plugins/usage/page/start.ts` and its test; the card files of task 03 again.

`ai` repo (`/Users/jonathonwigley/Documents/.worktrees/ai-initiatives-needs-you`):

- modify `wigley-agents/tools/intake/intake`, test `wigley-agents/tools/intake/tests/test_intake.py`.

Shared names (more than one task uses them, spelled exactly):

```ts
// src/plugins/managers/contract.ts
export type InitiativeWaitsKind = 'answer' | 'review' | 'input';
export interface InitiativeWaits { kind: InitiativeWaitsKind; text: string | null; }
export interface Initiative { id; text; title: string | null; state; owner; waits: InitiativeWaits | null; updated; }
export function needsYou(initiative: Initiative): boolean;            // open and waits !== null
export function needYouCount(initiatives: readonly Initiative[]): number;
// src/plugins/workflow/contract.ts
export interface FlowBase { workflow: WorkflowId; stage: StageId; needYou: number; }
// src/plugins/chat/contract.ts (task 07)
ChatSessionInfo.chatOnly: boolean;   chat.addChatOnly(read: (row: { rowId: string }) => boolean): ChatOnlyHandle;
// src/plugins/managers/layouts/layout.d.ts (task 08)
export type ManagerState = 'compacting' | 'error' | 'reviewing' | 'working' | 'idle';
```

JSON item from `intake show --json` (task 01 writes it, task 02 reads it): every field in the README's Items table,
`title` a string or null, `waits` `{"kind": "answer"|"review"|"input", "text": <string or null>}` or null.

Boundary: the app never writes the ledger; managers never imports workflow (the chip still comes through
`drawSlimParts`).

## Tasks

> `wigley:make` ticks a box once its group is committed and proved, and sets `Status: done` in the
> task document in the same change. The run is done when every box is ticked.

Critical path: 02 → 03 → 07 → 08 → 05

### Wave 1
- [x] [Intake title and waits](01-intake-title-and-waits.md)
- [x] [Initiative title, waits and groups](02-initiative-fields-and-groups.md)

### Wave 2
- [x] [Initiatives section and card line](03-initiatives-section-and-card.md) — after 02
- [x] [Manager flow need-you count](04-manager-flow-need-you.md) — after 02

### Wave 3
- [x] [Chat-only rows: the manager's composer](07-chat-only-composer.md) — after 03, 04

### Wave 4
- [x] [Manager card: compacting, no context meter](08-card-compacting.md) — after 03, 07

### Wave 5
- [x] [Doc re-read](05-doc-re-read.md) — after 01, 03, 04, 07, 08

### Wave 6
- [ ] [Final verification](06-final-verification.md)

## Run log

Review base: d9f7d43ff

### Groups
- 01 · deep · ai a5d25d6c1 · diff read: ITEM_FIELDS order, add/update flags, refusals, Waits column, history waits all present; parser builds (update --help); suite at the test gate · concerns: argparse two-part metavar with nargs=+ unverified by worker — parser builds, help prints KIND [TEXT ...]
- 02 · hard · b7e596f8c · diff read: contract names, readItem/readWaits, groups model present; wave 2 tsc passed · concerns: initiatives-model.test helper defaults waits to answer
- 03 · hard · 2e8d29251 · diff read: layout.d.ts Produces, hub-sections groups/summary/log, default layout cards, card line needYou present; wave 2 tsc passed; oxfmt fixes b640e7de3 · concerns: manifest.ts Manager flow comment reworded (task 04's count); CHANGELOG adds a new Changed heading
- 04 · standard · 7f0f16816 · diff read: FlowBase.needYou, base.needYou template, managerBase needYouCount present; wave 2 tsc passed · concerns: workflow/layouts/default/layout.test.ts keeps opaque ' · 2 open' progress strings
- 07 · hard · 3e53863ca · diff read: addChatOnly/ChatOnlyHandle/ChatSessionInfo.chatOnly/ComposerInput.chatOnly present; typecheck pass; oxfmt fixed in follow-up commit · concerns: chat-view.test harness moved to fakeTimers + settable clock (unrun); hint offset adds CodeMirror default padding 4px/6px (live check 6); transcript turn line and hub activity dock still draw on chat-only rows
- 08 · standard · 4d0b7b02e · diff read: ManagerState compacting, ManagerCardFacts.compacting present; usage.rowLine briefBuild removed; typecheck pass · concerns: start.test compacting row unrun (activeTime assumption); managers page start.test rowParts test still passes briefBuild fixtures
- 05 · standard · 3252bc59c · 19 stale doc lines fixed; leftovers grep (incl. Done fold) clean; ai intake README matched the tool, no ai commit needed; wigley-push landed ai main 91c90c33b (task 01 rebased) · concerns: none
### Contract changes
### Rulings
- Preflight: app plan branch rebased onto app main da2f6b26d (agent-chat design.md conflict merged: main's notice-turns text kept, the plan's addChatOnly/chatOnly wording applied); ai plan branch rebased onto origin/main, ai review base a0717fe67 — main moved; builds on origin's latest — a stale plan line in 07 would show in its diff read · main agent
- add --waits none <text> refuses only 'takes only update'; order: bad kind, too many values, none on add, text after none, empty/newline — spec precedence silent on add — a different refusal line on a rare misuse · group 01 · group 01
- empty waits text reads '--waits text is empty'; newline checks run on the trimmed text — matches the newline line's flag name — a trailing newline is accepted · group 01 · group 01
- --waits help shows KIND [TEXT ...] (metavar tuple) not KIND [TEXT] — argparse prints a bracketed string badly — help text only · group 01 · group 01
- a waits with no kind is skipped as 'items.<n>.waits.kind is missing' (shared unread helper) — the helper's existing wording — a log line only · group 02 · group 02
- readItem does not trim title; only '' reads as null — the tool stores titles trimmed — a whitespace-only title would show blank · group 02 · group 02
- folds drawn as one foot row managers-initiative-folds, open fold titles under it, as mock.md draws — task named no foot class — CSS only · group 03 · group 03
- an item owned by another manager's worker still draws its card (it waits on review) with no worker row — 'draws nothing' read as no worker row — a test expectation · group 03 · group 03
- workflow-view.test.ts progress expectations at ~960/~1007 also read ' · 2 need you' — the stub emits it — test strings only · group 04 · group 04
- Wave 3 (07) starts before task 03's look sign-off answer — 07 shares only CHANGELOG.md with 03, and a sign-off change lands in managers layout files 07 never touches — a sign-off change to CHANGELOG would need a merge by hand · main agent
- 07: no onTextChange in composer-input.ts; EditorEvents.changed and boxChanged already report every edit · group 07
- 07: status parts also skipped on chat-only rows (no part build runs) · group 07
- 03 sign-off (user, via Work Harness #5496): look signed off as built; the Done fold and its list are removed from the Initiatives section (the side bar shows current work, not a log); Parked stays. Built by a fix subagent after 08.
- 05: ai repo needed no doc commit (README already matched); task 01 landed on ai main via wigley-push, rebased to 91c90c33b · group 05
- Log scan: typecheck clean; lint fails check-styles on raw px in chat.css .chat-box-compacting-hint (6px, 4px, task 07) — handed to review as a determined finding; oxlint warnings all pre-existing; oxfmt clean.
### Review rounds
- Round 1 (implementation review, head e8351628a): NEEDS FIXES — 0 Critical, 3 Important (1 open: chat-only drops agent strip/build offer → Work Harness Q1), 15 Minor; report scratchpad/review-e8351628a.md
- Round 1 fix range: app 1b9453819 88469b7e1 8e3375e2e, ai 25fc3a759 5da7b18cd. Risk Medium: the composer now offers the parts its last draw placed (placedParts) and pins CodeMirror padding on every chat box, and intake refuses waits on parked items; re-review, correctness lane, on these commits.
- Round 1 re-review (correctness, fix commits): every prior finding closed; three determined Minor intake items (add parked clears waits, two test rows, README wrap) applied in ai 44e9674bd, closed by commit. Merged origin/main 1bc43f889 at 45a275fef (Work Harness #5564).
### Test gate
