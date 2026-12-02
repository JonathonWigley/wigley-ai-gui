# 21 — A manager session's hub shows its Updates section: what reached the manager, newest first

Status: not started
Type: Task
Rung: hard · a once-a-minute redraw timer with its own lifecycle, a section that appears and disappears, and a layout part contract with no named pattern path to copy (13's section is the nearest, not a path)
Wave: 8 · Depends on: 13 (same files), 18 (the slot), 20 (both list `src/plugins/managers/page/start.ts`)
Plan: [plan.md](plan.md)

Held (the task stays `not started`): the user is choosing between this section as mocked (open, five lines, `N more`), folded with only the count
not taken in, or no section. Nothing else depends on it: 13 draws Initiatives alone, and 18's slot and notices are
settled whatever the answer. If the user drops it, delete this task; if folded, keep the summary and drop the lines.

Files:
- create `src/plugins/managers/page/updates-model.ts`
- modify `src/plugins/managers/page/hub-sections.ts`
- modify `src/plugins/managers/page/start.ts`
- modify `src/plugins/managers/page/demo-steps.ts`
- modify `src/plugins/managers/manifest.ts` (the `showAllUpdates` command)
- modify `src/plugins/managers/layouts/layout.d.ts`
- modify `src/plugins/managers/layouts/default/layout.js`
- modify `src/plugins/managers/layouts/default/layout.css`
- modify `src/plugins/managers/page/layout/read-managers-layout.ts`
- modify `docs/features/managers/design.md` (§ The manager's side pane: the Updates bullet, if the answer changes it)
- test `src/plugins/managers/page/updates-model.test.ts`
- test `src/plugins/managers/page/hub-sections.test.ts`
- test `src/plugins/managers/layouts/default/layout.test.ts`
- test `src/plugins/managers/page/demo-steps.test.ts`
Bookkeeping: `CHANGELOG.md` — under `## Unreleased` › `### Added`: `A manager session's side pane shows its Updates: what its workers and the chatroom sent it, newest first, marked once the manager has taken each in, a click opening the worker it came from.`. The main agent writes it when it commits the group, so groups of one wave never clash on the file.

Consumes:
- `ManagerNotification { id; at; from; kind: NoticeKind; summary; takenIn }` and `managersNotificationsSlot` (keyed
  by manager row id, newest first) in `src/plugins/managers/contract.ts` ← 18
- `createHubSections`, `HubKit` (with `openWorker`) in `layout.d.ts`, and the hub's tagged-manager rule ← 13

Produces:
- In `updates-model.ts`: `UPDATES_SHOWN = 5`, `ageText(ms: number): string`, and
  `updatesModel(list: readonly ManagerNotification[], workers: readonly { rowId: string; title: string }[], showAll:
  boolean, now: number): UpdatesInput`.
- The managers layout part `updates?(parent: HTMLElement, input: UpdatesInput, kit: UpdatesKit): ManagersPart`, with
  `interface UpdateInput { id: string; takenIn: boolean; kind: NoticeKind; warn: boolean; text: string; age: string;
  workerRowId: string | null }`, `interface UpdatesInput { lines: readonly UpdateInput[]; more: number }` and
  `interface UpdatesKit extends HubKit { showAll(element: HTMLElement): void }` (`HubKit`, from 13, holds
  `openWorker`).
- `createHubSections` gains `updates: ChatSidePart`.
- The page command `managers.showAllUpdates` (`targets: true`, no arg), label `show every update`, group `sessions`,
  no key.

## Decisions

- **The section.** `ChatSidePart` id `managers.updates`, title `Updates`, order `22`, right after Initiatives. It
  draws only on a tagged manager's session, as 13's does, and also draws nothing for a manager with no notifications.
- **Summary.** `<n> not taken in`, `n` the count of items with `takenIn` false; null at 0.
- **Lines.** Newest first, the first `UPDATES_SHOWN` (5), then a link `<n> more` while more are held. A click on it runs
  `managers.showAllUpdates` targeted at the hub's session, which shows every item for that session for the app run.
- **A line.** The mark (`◦` accent while not taken in, `✓` dim once taken in), the kind word (`question` and `blocker`
  in the warning colour, `warn: true`), the text `<from>: <summary>` (`<from>` alone when `summary` is `''`), cut with
  an ellipsis, and the age. A line not taken in draws its text in the full foreground colour, the rest secondary.
- **Look.** `docs/features/managers/mock.md` § Updates section (held), in theme variables.
- **Click.** A line whose `from` equals the title (`editableTitle`, else `label`) of one of the manager's workers runs
  `sessions.selectRow` with that row id (`HubKit.openWorker`); with none, the line takes no click. Two workers with
  one title: the first in the side bar's order, which is the order of the `workers` input (the manager's workers in
  `sessionsRowsSlot` order, as 13's model reads them).
- **Age.** `ageText`: under 60 s `now` (an `at` later than `now`, by clock skew or a restored list, reads `now`), under 60 min `<n>m`, under 24 h `<n>h`, else `<n>d`, floored. The part redraws
  once a minute while it draws any line, and on each change of `managers.notifications`, `managers.state`, the rows
  and the layouts.
- **Demo.** The managers demo step's manager shows seven sample notifications, newest first: a `result` not taken
  in, then taken in: a `question`, a `stopped`, a `handoff` and three `result`s. The summary reads `1 not taken in`; the
  section shows five lines and `2 more`.

GIVEN a manager M with 12 notifications, the newest a `result` not taken in WHEN M's hub draws THEN Updates reads `1
not taken in`, five lines show newest first with the first marked `◦`, and `7 more` follows
GIVEN that section WHEN the user clicks `7 more` THEN all twelve show, in M's hub alone
GIVEN a `question` line from a present worker WHEN the user clicks it THEN that worker's row becomes active
GIVEN every item taken in WHEN the hub draws THEN the summary is empty

## Tests

- `updatesModel ($case)` in `updates-model.test.ts`, an `it.each`: `five of twelve with more 7`, `show all`,
  `question and blocker warn`, `empty summary text`, `from matches a worker`, `from matches no worker`. Breaks if the
  oldest show first, or a line links a row of another manager.
- `ageText ($case)`: 59 s `now`, 61 s `1m`, 59 min `59m`, 3 h `3h`, 2 days `2d`, an `at` after `now` `now`. Breaks on
  an off-by-one boundary or a negative age.
- A `hubSections_Updates` fake-timer case: a line aged `59m` reads `1h` after a minute passes; the timer stops when no
  line draws, and at dispose. Breaks if ages go stale or a timer outlives the part.
- A `hubSections_Updates` click case: a line whose `from` is a worker's title runs `sessions.selectRow` with that row id;
  two workers with one title open the first in the `workers` order; a `from` matching none takes no click.
- `hubSections_Updates ($case)`: `summary counts not taken in`, `no notifications draws nothing`, `show all for one
  session`, `a no-manager session draws nothing`.
- A default-layout case: marks, the warn class, the `N more` link only when `more > 0`.

Done when: compiles; `npm run typecheck` and `npm run lint` pass; the test gate runs the tests above.

Commit: one commit for the group.

## Proof
