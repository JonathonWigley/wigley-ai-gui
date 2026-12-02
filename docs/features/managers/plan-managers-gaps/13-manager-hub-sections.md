# 13 — A manager session's hub shows its Initiatives section: each open ask with the worker that has it

Status: done
Type: Task
Rung: hard · a new hub section through the managers layout contract, a sessions export for the workers' chips, a
fold command and live redraws over four sources
Wave: 6 · Depends on: 10, 11, 12 (10 and 11 list `src/plugins/managers/page/start.ts`; 10 adds `slimBuild`)
Plan: [plan.md](plan.md)

Files:
- create `src/plugins/managers/page/initiatives-model.ts`
- create `src/plugins/managers/page/hub-sections.ts`
- modify `src/plugins/managers/page/start.ts`
- modify `src/plugins/managers/page/demo-steps.ts`
- modify `src/plugins/managers/manifest.ts` (`chat` moves from `reads.page` to `dependsOn.page`; the
  `toggleHubFold` command; the header comment)
- modify `src/plugins/managers/layouts/layout.d.ts`
- modify `src/plugins/managers/layouts/default/layout.js`
- modify `src/plugins/managers/layouts/default/layout.css`
- modify `src/plugins/managers/page/layout/read-managers-layout.ts`
- modify `src/plugins/sessions/contract.ts` (`drawSlimParts` on `SessionsPageExports`)
- modify `src/plugins/sessions/page/start.ts`
- modify `src/plugins/sessions/page/layout/sessions-parts.ts` (the slim-part build that `slimParts` uses, shared with
  `drawSlimParts`)
- test `src/plugins/managers/page/initiatives-model.test.ts`
- test `src/plugins/managers/page/hub-sections.test.ts`
- test `src/plugins/managers/page/start.test.ts`
- test `src/plugins/managers/page/demo-steps.test.ts`
- test `src/plugins/managers/layouts/default/layout.test.ts` (create if absent, modelled on another plugin's
  `layouts/default/layout.test.ts`)
- test `src/plugins/sessions/page/layout/sessions-parts.test.ts`
Bookkeeping: `CHANGELOG.md` — under `## Unreleased` › `### Added`: `A manager session's side pane shows its Initiatives: each open ask the manager took on, with the worker that has it, its workflow size and step, a click opening that worker, and folded Parked and Done counts.`. The main agent writes it when it commits the group, so groups of one wave never clash on the file.

Consumes:
- `Initiative`, `isOpenInitiative` and `managersInitiativesSlot` in `src/plugins/managers/contract.ts` ← 12
- `SessionPart.slimBuild` in `src/plugins/sessions/contract.ts` ← 10
- `ChatSidePart`, `ChatSideSection` and `chatPageKey`'s `addSidePart` in `src/plugins/chat/contract.ts` (tree)
- `managers.state`, `sessionsRowsSlot`, `sessionsActivitySlot` (tree; a worker's top activity tone is read
  from that slot); `ActivityTone` in `src/contracts/contributions.ts` (the `layout.d.ts`
  import); the command `sessions.selectRow` (tree)

Produces:
- In `src/plugins/managers/page/initiatives-model.ts`:
  - `interface InitiativeEntry { initiative: Initiative; workerRowIds: readonly string[] }`
  - `interface InitiativesModel { open: readonly InitiativeEntry[]; parked: readonly Initiative[]; done: readonly
    Initiative[] }`
  - `initiativesModel(initiatives: readonly Initiative[], workers: readonly { rowId: string; title: string }[]):
    InitiativesModel`
- `SessionsPageExports.drawSlimParts(parent: HTMLElement, sessionId: string): Disposable` in
  `src/plugins/sessions/contract.ts`: draws each row part's `slimBuild` for the session into `parent`, in the parts'
  usual order, as a slim row's `slimParts` does; the `Disposable` runs every build's `dispose`.
- The managers layout part `initiatives?(parent: HTMLElement, input: InitiativesInput, kit: InitiativesKit):
  ManagersPart` in `src/plugins/managers/layouts/layout.d.ts`, with:
  - `interface InitiativeWorkerInput { rowId: string; title: string; tone: ActivityTone }`
  - `interface InitiativeInput { text: string; workers: readonly InitiativeWorkerInput[] }`
  - `interface InitiativeFoldInput { id: 'parked' | 'done'; title: string; count: number; open: boolean; items:
    readonly string[] }`
  - `interface InitiativesInput { open: readonly InitiativeInput[]; folds: readonly InitiativeFoldInput[] }`
  - `interface HubKit extends ManagersKit { openWorker(element: HTMLElement, rowId: string): void }`, the one kit
    both hub sections share; task 21's `UpdatesKit` extends it too.
  - `interface InitiativesKit extends HubKit { workerChip(parent: HTMLElement, rowId: string): HTMLElement;
    toggleFold(element: HTMLElement, id: 'parked' | 'done'): void }`
- `createHubSections(deps): { initiatives: ChatSidePart; changed(): void; dispose(): void }` in
  `src/plugins/managers/page/hub-sections.ts`. Task 21 adds its own part beside it.
- The page command `managers.toggleHubFold` (`arg: 'string'`, `parked` or `done`; `targets: true`), label `fold
  parked or done initiatives`, group `sessions`, no key.

The design is `docs/features/managers/design.md` § The manager's side pane, and § Initiatives.

## Decisions

**The model.**
- `open`: one entry per open initiative of the manager, in ledger order. `workerRowIds`: the manager's worker rows
  whose title (`editableTitle`, else `label`) equals the initiative's `owner`, in the side bar's order of the
  manager's workers; empty when `owner` is null or names no present worker.
- `parked` and `done`: the parked and done initiatives, in ledger order. Dropped ones are left out.
- A worker of another manager is never matched.

**The section (pinned).**
- A `ChatSidePart` with id `managers.initiatives`, title `Initiatives`, order `21`: after the workflow pane (20) and
  builds' section (20), before the skills (30) and context (35) sections.
- It draws only on a session that is a tagged manager in `managers.state` (the demo state's included); on any other
  session it draws no element, so chat hides the section. A tag or an untag redraws it.
- The summary (`section.setSummary`) is `<n> open`, `n` the open count; null at 0 and on a hidden section.
- It draws even with no initiatives at all when the session is a manager: no open lines and no folds, summary null.
  (The section frame shows with an empty body; the default layout draws a dim `No initiatives` line.)

**The look (round 2's style 2; the mock is approved).**
- Each open initiative: a small-caps label (its `text`, cut with an ellipsis on one line), then a line per matching
  worker: its status dot in the worker's top activity tone, its title, then the worker's compact chip (`L Plan`,
  `L Make 4/9`) placed by `kit.workerChip`. An initiative with no matching worker shows one dim `not started` line.
- Then `Parked · <n>` and `Done · <n>`, dim fold rows with a `▸` / `▾` chevron, each left out at a count of 0,
  folded at first. Opened, a fold lists its initiatives' `text`, dim, one line each.
- The default layout's CSS follows `docs/features/managers/mock.md` § Initiatives section (the `.lbl`, `.ir` and `.fl`
  rules, sizes and theme variables); use the app's theme variables only.

**Wiring.**
- `kit.workerChip(parent, rowId)` appends a holder and calls sessions' `drawSlimParts(holder, rowId)`; the managers
  page disposes each on the part's next draw and at its dispose. Managers never imports workflow: the chip is
  whatever row parts carry a `slimBuild` (today workflow's chip alone).
- `kit.openWorker(element, rowId)` binds the element's click to the command `sessions.selectRow` with the row id.
- `kit.toggleFold(element, id)` binds the click to `managers.toggleHubFold` with `id`, targeted at the hub's session.
  The command flips that session's fold `id`; the open state is kept in the page per session per fold for the app
  run, not saved. With no target it acts on the focused pane's session; on a session that is no manager it does
  nothing.
- The part redraws into its own wrappers on each change of `managers.state`, `managers.initiatives`,
  `sessions.rows`, `sessions.activity` (the dots) and the managers layouts, and on a fold toggle.

**Demo.** The managers demo step's manager gets sample initiatives through the page model's input (no ledger): three
open, one with no worker, one parked and two done, and the step expands the hub's Initiatives section with chat's
`showHubForNow('managers.initiatives')`, so it shows labels, workers with chips, a `not started` line and both folds.

GIVEN a manager M with open initiatives A (owner `Intake Tool Plan`) and B (owner null), and a worker titled `Intake
Tool Plan` WHEN M's Chat tab shows THEN the hub's Initiatives section reads `2 open`, A's label has the worker's line
with its dot and chip, and B's label has `not started`
GIVEN a session that is no manager WHEN its Chat tab shows THEN no Initiatives section draws
GIVEN M with 1 parked and 6 done WHEN the section draws THEN `Parked · 1` and `Done · 6` draw folded; WHEN the user
clicks `Done · 6` THEN its six texts show, and another manager's Done stays folded
GIVEN the worker line under A WHEN the user clicks it THEN the worker's row becomes the active session
GIVEN M untagged WHEN the state changes THEN M's Initiatives section hides

## Tests

- `initiativesModel ($case)` in `initiatives-model.test.ts`, an `it.each`: `a worker owns one`, `two workers share an
  owner title`, `no owner: no workers`, `owner names no present worker`, `another manager's worker not matched`,
  `parked and done split out, dropped left out`, `ledger order kept`. Breaks if a closed initiative lands in `open`,
  a dropped one shows, or a worker of another manager is matched.
- `hubSections_Initiatives ($case)` in `hub-sections.test.ts`, with fake chat, sessions and slots: `a manager draws
  with summary`, `no manager draws nothing`, `zero open: summary null`, `tag then untag shows then hides`, `toggle
  opens one fold of one session`, `an initiatives change redraws`, `a worker line's click runs sessions.selectRow
  with the row id`, `a redraw disposes the previous drawSlimParts holders`, `dispose disposes them`. Breaks if the section shows on a worker, the fold state
  leaks across sessions, a click opens nothing, or a chip subscription leaks.
- A default-layout case: labels in order, a worker line with dot, title and the chip holder, `not started`, folds
  closed with no items, an open fold with its items, a zero-count fold left out, and `workerChip` draws nothing when no
  row part has a `slimBuild`. Breaks if a fold starts open.
- `drawSlimParts` cases in `sessions-parts.test.ts`, added to 10's `slimParts_PartsWithSlimBuild_DrawOnTheSlimRow`
  table where the rule is shared: `drawn outside a row`, `disposed`. Breaks if a part without `slimBuild` draws in the
  hub.
- A managers `page/start.test.ts` case: `toggleHubFold` with a target flips only that session's fold.
- The demo-steps test covers the step's Initiatives section.

Done when: compiles; `npm run typecheck` and `npm run lint` pass; `grep -rn "plugins/workflow" src/plugins/managers/page`
prints nothing; the test gate runs the tests above.

Commit: one commit for the group.

## Proof

Commit f4c916f6 · proof: diff read: initiativesModel, drawSlimParts, initiatives layout part with HubKit/InitiativesKit, createHubSections, toggleHubFold; wave 6 typecheck clean · concerns: AGENTS.md managers entry lacks toggleHubFold; oxfmt not run (long template lines in hub-sections); drawSlimParts not tracked per consumer
