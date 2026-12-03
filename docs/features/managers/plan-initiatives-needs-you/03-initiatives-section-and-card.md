# 03 — Initiatives section and card line

Status: done
Type: Batch
Rung: hard · reshapes the layout contract's `InitiativesInput` and the card line's count, with the look
Wave: 2 · Depends on: 02
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/managers/layouts/layout.d.ts` · modify `src/plugins/managers/layouts/default/layout.js` ·
           modify `src/plugins/managers/layouts/default/layout.css` · test
           `src/plugins/managers/layouts/default/layout.test.ts` · modify `src/plugins/managers/page/hub-sections.ts` ·
           test `src/plugins/managers/page/hub-sections.test.ts` · modify `src/plugins/managers/page/card-line.ts` ·
           test `src/plugins/managers/page/card-line.test.ts` · modify `src/plugins/managers/page/start.ts` · test
           `src/plugins/managers/page/start.test.ts` · modify `src/plugins/managers/page/demo-steps.ts` · test
           `src/plugins/managers/page/demo-steps.test.ts` · modify `src/plugins/managers/manifest.ts` (comments only) ·
           modify `CHANGELOG.md`
Consumes:  `Initiative.title`, `Initiative.waits`, `InitiativeWaitsKind`, `needYouCount` ← 02 (`contract.ts`);
           `InitiativesModel.groups`, `InitiativeGroup` ← 02 (`initiatives-model.ts`)
Produces (layout.d.ts):
```ts
export interface InitiativeInput { title: string; request: string; waitsText: string | null; workers: readonly InitiativeWorkerInput[]; }
export interface InitiativeGroupInput { id: InitiativeWaitsKind; title: string; items: readonly InitiativeInput[]; }
export interface InitiativesInput { groups: readonly InitiativeGroupInput[]; folds: readonly InitiativeFoldInput[]; }
export interface ManagerCardLineInput { state: ManagerState | null; word: string | null; needYou: number; text: string; }
```
(`InitiativeWaitsKind` re-declared in layout.d.ts as the same three-word union, since layouts import nothing from
the app; `InitiativeFoldInput.items` stays `readonly string[]`, now titles.)
Pinned values:
- group titles: answer `Needs your answer`, review `Needs your review`, input `Needs your input`.
- section summary `<n> need you` (n = items across groups), null at 0; log text `<n> need you, <p> parked, <d> done`.
- empty body line `Nothing needs you` (shown whenever `groups` is empty, folds still drawn after it). The old
  `No initiatives` line goes.
- card line ` · <n> need you` (`working · 2 need you`, `2 need you` alone while Needs you shows), left out at 0.
- CHANGELOG (Unreleased, Changed): "A manager's Initiatives section shows only the items that wait on the user,
  grouped by answer, review and input under each item's short title; the section, the manager card and the Manager
  flow tag count them (`2 need you`). Managers set the title and what an item waits on with `intake --title` and
  `--waits`."
Decisions:
- `hub-sections.ts` `initiativesInputOf`: each group's item `title` is `initiative.title ?? initiative.text`,
  `request` is `initiative.text`, `waitsText` is `initiative.waits.text`, `workers` as today. Fold items are titles
  the same way.
- Default layout `initiatives` per `docs/features/managers/mock.md` § Initiatives section (the user's Q1 pick, option 2,
  cards under group heads): for each group a head (label, then its count), then each item as a card holding its
  title (the card's `title` attribute = `request`) over one line — the `waitsText` when not null; else one row
  per worker (status dot, title, `workerChip`, `openWorker`) as today; else no line. CSS class names stay under the
  `managers-initiative…` prefix; the old label class and `not started` line go. The CSS selectors stay scoped as the
  file does now.
- The item's container (the card) carries the `title` attribute, so hovering anywhere on the card shows the request.
- A group head is two spans, the label then the count, with no literal space between them (the gap is CSS), as
  mock.md draws it.
- Class names: group `managers-initiative-group`, its head `managers-initiative-group-head`, its count
  `managers-initiative-group-count`, card `managers-initiative`, title `managers-initiative-title`, the waits text line
  `managers-initiative-line`. The worker-row classes `managers-initiative-worker` and `managers-initiative-worker-title`
  stay as they are: `hub-sections.test.ts` and `start.test.ts` read rows by them.
- Every comment in this task's files that describes the old count or body (`open initiatives`, `open count`,
  `<n> open`) is reworded to need-you: `start.ts` (~156), `manifest.ts` (~17–22), `card-line.ts`'s header,
  `hub-sections.ts` `initiativesSummary` and `initiativesLogText`.
- No compatibility shim: `InitiativesInput.open` goes and `ManagerCardLineInput.open` becomes `needYou`; a user layout
  under `layouts/managers/<name>/` that reads `open` falls back to the default or draws no count (local tools, no
  backwards compatibility). The default layout's top comment and the `initiatives` part comment describe the new body.
- `cardLine` in layout.js reads `input.needYou` and draws `<n> need you`.
- `card-line.ts`: `ManagerCardFacts.open` → `needYou`; `managerCardLine` text per the pinned value. `start.ts`
  `drawCard` passes `needYou: needYouCount(initiativesOf(sessionId))` (drop the `isOpenInitiative` import if unused).
- `layout.d.ts` header comment: the summary words become `<n> need you`, the initiatives description becomes the
  groups; doc comments on each changed interface say what each field holds.
- `demo-steps.ts` `sampleInitiatives`: give each sample a title and these waits — `i1` `Remove the TUI`, title
  `Remove the TUI`, waits `review` no text (shows its worker); `i2` title `Transport to relay`, waits `answer` text
  `which retry policy`; `i3` no waits (hidden); `i4`, `i5`, `i6` titles equal to their text, no waits. Its demo text
  line (line ~195) says the hub lists "the initiatives that need you, with the workers that have them".
- Leave the `workerChat` part and its CSS untouched (Stop Report Filter edits them).
GIVEN two open initiatives waiting on review and one under way WHEN the hub draws THEN the section shows one group
whose head label reads `Needs your review` and whose count reads `2`, and the summary reads `2 need you`
GIVEN an initiative with waits text WHEN drawn THEN its line is the text and no worker row draws
GIVEN no initiative needing you and two done WHEN drawn THEN `Nothing needs you` then `Done · 2`
Tests:
- `hub-sections.test.ts`: rewrite the initiatives input and summary cases to the GIVENs above; the log line row uses
  the pinned log text; fold items are titles; an item with no title takes its request.
- `layout.test.ts` (default layout): rows for the group head label and count as separate elements (`Needs your
  review`, `2`), the waits text line vs worker rows, the card's `title` attribute equal to the request, the `Nothing needs you` line; the card line rows with `needYou` (replace
  the three `open` rows: `error · 2 need you`, `3 need you`, `idle`).
- `card-line.test.ts`: the table's `open` column becomes `needYou` with the new text.
- `start.test.ts` (page): its `initiative()` helper (line ~80) takes a `waits` argument, default null; the card
  fixtures at ~336–339 give the two open items waits `review`; the card texts at ~377–384 read `· 2 need you`;
  `initiativesHub_MatchesOnlyTheManagersWorkers` (~802–821) gives its owned items waits and asserts the unowned item
  and an open item with no waits draw nothing.
- `demo-steps.test.ts`: its `showInitiatives` recorder line becomes `<state> <owner> <title> <waits kind or none>`, with
  the expected values the samples above pin; the comment near line ~95 that names the `not started` line is reworded.

Look sign-off (after the tests pass, before the commit closes the task): render the `managers.section` demo step
(drive skill, § Loop) — its samples hold an answer item with a text line and a review item with a worker row, and
need no ledger. Window 4584×2658 with `document.documentElement.style.zoom="2"`, hub 516 px; scroll every ancestor to
the top, take a full-window `screenshot`, crop to the section's bounding rect with `sips`. Post the crop's path to
Work Harness as a `question` for the user's sign-off and wait for the answer before wave 3; a change asked for is
made in this task.
Done when: `npm run typecheck` passes for these files; the test gate runs the tests above.
Commit:    one commit for the group.

## Proof

Commit 2e8d29251 · proof: diff read: layout.d.ts Produces, hub-sections groups/summary/log, default layout cards, card line needYou present; wave 2 tsc passed; oxfmt fixes b640e7de3 · concerns: manifest.ts Manager flow comment reworded (task 04's count); CHANGELOG adds a new Changed heading
