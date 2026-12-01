# 09 — Factory keys, demo step, self-test and registration

Status: done
Type: Task
Rung: hard · adds a sample hold to main's report, decision and apply paths, async through a timer
Wave: 4 · Depends on: 07, 08
Plan: [plan.md](plan.md)

Files:
- modify `src/plugins/keymap.ts`
- modify `src/plugins/manifests.ts`
- modify `src/plugins/main.ts`
- modify `src/plugins/page.ts`
- modify `src/plugins/factory/main/start.ts`
- create `src/plugins/factory/main/selftest-fixture.ts` · test `src/plugins/factory/main/selftest-fixture.test.ts`
- create `src/plugins/factory/main/selftest-script.ts`
- create `src/plugins/factory/main/demo-steps.ts`
- create `src/plugins/factory/page/demo-steps.ts` · test `src/plugins/factory/page/demo-steps.test.ts`
- modify `src/plugins/factory/page/start.ts` (call `registerDemoSteps`)
- modify `AGENTS.md` (§ Running and testing: the self-test script list)
- modify `CHANGELOG.md`: under `## Unreleased` `### Added` (14's entry is already there), the line `- Factory tab (`Space k f`): this week's scheduled agent runs, the changes they propose, a one-at-a-time review of each, and Apply, which carries out your decisions in one session.`
- modify `src/plugins/factory/contract.ts` (the fixture task ids)
- modify `src/plugins/factory/main/schedule-join.ts` (export `toDecideOf`)

Consumes:
- `factoryManifest`: the main commands ← 05, and every page command and scope 08's table lists ← 08.
- `FactoryState`, `factoryStateSlot`, `DecisionKey`, `FACTORY_MODE_QUALIFIED_ID` ← 05.
- Main's handlers for `factory.decide`, `factory.undecide`, `factory.apply`, `factory.refresh`, the `unseen` clear on
  `coreModeSlot`, and the `factoryStateSlot` writer, in `src/plugins/factory/main/start.ts` ← 06, 07.
- `factoryPagePart` in `src/plugins/factory/page/start.ts` ← 08.
- The page log lines in 08 § Log lines ← 08.
- `src/plugins/factory/layouts/layout.d.ts` ← 08.

Produces:
- `export const factoryMainPart` registered in `src/plugins/main.ts`, `factoryPagePart` in `src/plugins/page.ts`,
  `factoryManifest` in `builtInManifests` in `src/plugins/manifests.ts`, right after `backlogManifest`.
- `export function factoryFixtureState(): FactoryState` in `src/plugins/factory/main/selftest-fixture.ts`.
- `export function factorySelfTestScript(deps: FactorySelfTestDeps): SelfTestScript` in
  `src/plugins/factory/main/selftest-script.ts`.
- `export function registerDemoSteps(…)` in `src/plugins/factory/main/demo-steps.ts` and
  `src/plugins/factory/page/demo-steps.ts`, step id `factory.mode`.
- In main: `holdSample(state: FactoryState): Disposable` (local to `main/start.ts`, handed to the demo and the
  self-test).

## Decisions

**Keys** (`src/plugins/keymap.ts`, in a new `// ── Factory ──` banner section after Backlog's; `docs/keymap.md`
already lists them):

| Keys | Scope | Command |
|---|---|---|
| `<Leader>kf` | `any` | `factory.open` (beside `<Leader>km`) |
| `j` / `k` / `gg` / `G` | `factory.overview`, `factory.walk` | `factory.down` / `up` / `top` / `bottom` |
| `<CR>` | `factory.overview` | `factory.review` |
| `R` | `factory.overview` | `factory.rescan` |
| `o` | `factory.overview` | `factory.showReport` |
| `gs` | `factory.overview`, `factory.sheet` | `factory.showSession` |
| `<C-l>` / `<C-h>` | `factory.walk` | `factory.nextFinding` / `prevFinding` |
| `<C-h>` | `factory.summary` | `factory.prevFinding` |
| `h` / `l` | `factory.walk` | `factory.focusList` / `focusCard` |
| `a` / `x` / `w` / `i` | `factory.walk` | `factory.approve` / `reject` / `keep` / `reason` |
| `<C-j>` / `<C-k>` / `<C-S-j>` / `<C-S-k>` | `factory.walk`, `factory.sheet` | `factory.lineDown` / `lineUp` / `halfPageDown` / `halfPageUp` |
| `<CR>` | `factory.summary` | `factory.nextTask` |
| `<CR>` | `factory.sheet` | `factory.back` |
| `<Esc>` | `factory.walk`, `factory.summary`, `factory.sheet` | `factory.back` |
| `<D-Enter>` | `factory.overview`, `factory.walk`, `factory.summary`, `factory.confirm` | `factory.confirmApply` |
| `y` | `factory.confirm` | `factory.confirmApply` |
| `n` / `<Esc>` | `factory.confirm` | `factory.back` |
| `<CR>` / `<Esc>` | `factory.box` | `factory.boxAccept` / `boxCancel` |

- Add `factory.overview`, `factory.walk`, `factory.summary` and `factory.sheet` to the `<C-n>` scope list.
- Checked at plan time: `<Leader>kf` is unbound, and no `any` bind takes `a`, `x`, `w`, `i`, `h`, `l`, `R`, `o`,
  `gs`, `y`, `n`, `<C-h>`, `<C-l>` or `<D-Enter>`. Re-run `grep -n "<Leader>kf\|scope: 'any'" src/plugins/keymap.ts`
  before the edit; a new `any` bind on one of these keys is a stop and report.
- The `factory.box` reason box is a `textBoxInput` (as `backlog.box`), so typed letters never reach page keys and
  its Enter and Esc reach its scope's binds.

**Sample hold** (`main/start.ts`). `holdSample(state)` publishes `state` to `factoryStateSlot` until its dispose,
which publishes main's real state again. While a hold is active:
- report runs and watch triggers publish nothing; main's own surfacing (the `unseen` count from history, the toast and
  open-on-focus) does nothing.
- `factory.decide` and `factory.undecide` change the held state's `decisions` in memory (a decide also clears the
  key's `failures` entry, as 07's does), recompute each row's `toDecide` and publish it. The count is 06's rule,
  extracted from `joinSchedule` into `export function toDecideOf(report: FactoryReport | null, factory: string | null, decisions: Readonly<Record<DecisionKey, unknown>>): number | null`
  in `schedule-join.ts`, which the join and the hold both call.
- `factory.apply` sets `apply` to `{ phase: 'running', sessionRow: null, steps }`, one `pending` step per decision,
  and publishes. On the next `services.timers` tick (0 ms) it sets every step `done` with detail
  `sample: nothing applied`, removes those keys from `decisions` and `failures`, sets `phase: 'done'`, and publishes.
  It writes no decisions file and launches no session.
- `factory.refresh` logs `refresh ignored: sample held` and does nothing. (`openReport` and `openSession` are page
  commands, so the hold does not reach them; on the fixture they log 08's `no report for <factory>` and
  `no session for <task name>`.)
- When `coreModeSlot` becomes `FACTORY_MODE_QUALIFIED_ID`, the held `unseen` becomes 0 and main publishes the held
  state, as main's real state clears it.
- A second hold replaces the first; disposing a replaced hold does nothing.
- A hold's start raises 06's run generation, so a report run in flight drops its result. Its dispose cancels the
  pending apply tick, so nothing publishes the held state after it, and then runs the report as `factory.refresh`
  does, so the real state is current after the hold skipped runs, watches and surfacing.

Register the layout types in main as Backlog does: `import layoutTypes from '../layouts/layout.d.ts?raw'` and
`api.layouts.register({ layoutTypes })` at the end of `start`.

**Fixture** (`factoryFixtureState()`, one value the self-test and the demo share; dates fixed, no clock read):
- `status: 'ready'`, `error: null`, `week.start: '2026-11-30'`, counts `{scheduled: 4, ran: 3, paused: 1, missed: 0}`,
  `notes: ["Every run started late, at 11:17, because the app wasn't open at the scheduled times."]`,
  `unseen: 2`, `decisions: {}`, `apply: { phase: 'idle', sessionRow: null, steps: [] }`.
- Times are built from local fields with no clock read (`new Date(2026, 10, 30, 7, 0).toISOString()`), so each
  shows as written in any time zone. Task ids: `fixture-retro-weekly`, `fixture-harness-watch`,
  `fixture-ngp-review`, `fixture-factory-review`; `contract.ts` exports
  `FACTORY_FIXTURE_RETRO_TASK_ID = 'fixture-retro-weekly'`, which the fixture, the page demo half and its test import
  (a page file may not import `main/`).
- Tasks, in this order, every `due` on 2026-11-30 local time:
  1. `Retro weekly`, 07:00, factory `retro`, `ran-late`, one run at 11:17 (`rowId: null`), `toDecide: 2`.
  2. `Harness watch`, 08:00, factory `harness`, `ran-late`, one run at 11:17, `toDecide: 1`.
  3. `Agent-retro review (NGP)`, 08:00, factory null, `ran-late`, one run at 11:17 with `rowId: 'fixture-ngp-row'`,
     `toDecide: null`.
  4. `Factory review`, 09:30, factory null, `paused`, no runs, `toDecide: null`.
- Report factories:
  - `retro` (kind `retro`), `report: null`, one run with `note: null`; candidates in order:
    - `plan-reader-renames`, card, `Plan reader: list every name a rename touches`, kind `Skill fix`, two sessions,
      proposal `edits` (one edit to `~/fixture/skills/feature/plan-reader.md`, one `old` line, two `new` lines),
      draft `fresh`, evidence `{kind: 'untested', reason: "doc-trial isn't signed in to Claude."}`.
    - `chatroom-agent-only`, card, `The chatroom carries agent traffic only`, kind `Skill fix`, one session,
      proposal `edits` (one edit: one `old` line, two `new` lines), evidence `trial` with `met: true`,
      `cost_usd: 1.25` and three cells: model `sonnet`, `improve`, control `[1, 8]`, treatment `[8, 8]`; model
      `sonnet`, `hold`, control `[8, 8]`, treatment `[8, 8]`; model `opus`, role null, control `[3, 4]`, treatment
      null.
    - `retro-tools-pointer`, notice, `Retro and debug point to AGENTS.md § Tools`, kind `Fact fix`, evidence
      `{kind: 'notice', reason: 'it corrects a fact'}`, `commit: '1ca56e84e'`.
  - `harness` (kind `watch`), one run with `note: 'report not pushed'`; one candidate `escape-hidden-chars`, card,
    `Escape hidden characters in approval prompts`, kind `Watch item`, proposal `text`, evidence
    `{kind: 'grade', grade: 'practice', source: 'Claude Code changelog 2.1.318'}`.
- `failures: { 'retro/chatroom-agent-only': 'git push was refused' }`.
- `blockers: [{ text: "doc-trial isn't signed in to Claude, so nothing could be tested.", factories: ['retro'] }]`.
- Copy each other required field's text from the mocks' matching item. A field with no mock item: `on_approve` is
  README § Report's table sentence for that candidate's kind (the watch one with home `wigley-agents`); `finding`,
  `signal` and each session note are one plain sentence about the item; `generated` `2026-11-30T11:30:00Z`,
  `week_start` `2026-11-30`, `watch` `[]`, each run's `offered` `{notice: 0, card: <its cards>}` and `test_usd` `0`.

**Self-test** (`selftest-script.ts`, Backlog's shape; `main/start.ts` runs `services.selfTest?.run(...)`). `open()`
holds `factoryFixtureState()` (a fresh value each run, the last run's hold disposed) and returns
`{ shownLine: '[factory] state ready 4 tasks', result }`. Groups, each step's `expect` a whole line, page lines from
08 § Log lines:

- `open`: `Space k f` → `[factory] shown` (`checksFit`, screenshot `overview`); `<A-S-o>` → `[sessions] session keys
  ignored: Sessions mode is hidden`; `j` → `selected Harness watch`; `G` → `selected Factory review`; `gg` →
  `selected Retro weekly`; `R` → `refresh ignored: sample held`; `o` → `no report for retro`.
- `walk`: `Enter` → `walk Retro weekly 1 of 3`; `a` → `decided plan-reader-renames approve`, also
  `finding 2 of 3 The chatroom carries agent traffic only` (screenshot `walk`: trial bars and the failure card);
  `<C-h>` → `finding 1 of 3 Plan reader: list every name a rename touches`; `a` → `undecided plan-reader-renames`;
  `a` → `decided plan-reader-renames approve`; `l` → `card focused`; `h` → `list focused`;
  `i`, `not now`, `Enter` → `reason saved chatroom-agent-only`; `x` → `decided chatroom-agent-only reject`, also
  `finding 3 of 3 Retro and debug point to AGENTS.md § Tools`; `a` → `approve ignored: retro-tools-pointer is a
  notice` (screenshot `notice`).
- `notice`: `<C-l>` → `decided retro-tools-pointer keep`, also `summary Retro weekly` (screenshot `summary`; passing
  the notice recorded `keep`); `<C-h>` → `finding 3 of 3 Retro and debug point to AGENTS.md § Tools`; `x` →
  `decided retro-tools-pointer revert`, also `summary Retro weekly`.
- `next task`: `Enter` → `walk Harness watch 1 of 1`; `w` → `decided escape-hidden-chars keep`, also
  `summary Harness watch`; `Enter` → `no next task`.
- `apply`: `<D-Enter>` → `confirm 4 decisions` (screenshot `confirm`); `n` → `summary Harness watch`;
  `<D-Enter>` → `confirm 4 decisions`; `y` → `apply running`, also `apply done 4 of 4` (screenshot `done`);
  `gs` → `no apply session`; `Escape` → `overview`.

Every scope (`overview`, `walk`, `summary`, `confirm`, `sheet`, `box`) comes into force, so the whole run's
placement check sees each non-vim bind's anchor. `scrollsItself`: `.factory-task-cell` and `.factory-finding-title`
(08's class names for the overview table's task cell and the mini-list title), which clip their text.

**Demo step.** Page half (`page/demo-steps.ts`, Backlog's shape): id `factory.mode`, section `modes`, order `36`
(`work-inbox.mode` holds 35), title `Factory`,
caption `Factory: this week's scheduled agent runs and the changes they propose, decided one by one.`, files
`src/plugins/factory/page/factory-view.ts`, `src/plugins/factory/main/start.ts`, `src/plugins/factory/main/report-run.ts`. Two beats: `overview` shows the mode (`MODES_SHOW`,
`'factory.main'`); `walk` runs `factory.review` with the Retro weekly task's id. Main half
(`main/demo-steps.ts`): `enter` holds `factoryFixtureState()` through `holdSample`, returns `{ sessions: {},
dispose }`, and dispose releases the hold. The step writes nothing and launches no session.

**Registration.** `factoryManifest` joins `builtInManifests` after `backlogManifest`; the main part joins
`src/plugins/main.ts` and the page part `src/plugins/page.ts` beside Backlog's. Add
`src/plugins/factory/main/selftest-script.ts` for Factory mode to the self-test script list in AGENTS.md § Running
and testing.

## GIVEN / WHEN / THEN

- GIVEN a held sample with 4 decisions WHEN `factory.apply` runs THEN the slot shows `running` with 4 pending steps,
  then `done` with 4 done steps and no decisions; no file is written and no session starts.
- GIVEN a held sample WHEN the hold is disposed THEN the slot holds main's real state again, a pending apply tick
  publishes nothing, and the report runs once.
- GIVEN a held sample WHEN `factory.decide` approves a Retro weekly card THEN that row's `toDecide` drops by one.

## Tests

- `selftest-fixture.test.ts`: content validation of the fixture: each row's `toDecide` equals its factory's
  undecided candidates; `counts.scheduled` equals the row count, `ran` the ran rows, `paused` the paused rows;
  every `failures` key names a candidate; every row's `factory` names a report factory or is null.
- `demo-steps.test.ts` (page): Backlog's `demo-steps.test.ts` shape: the step registers under `factory.mode`, its
  two beats run `MODES_SHOW` and then `factory.review` with the fixture task's id.
- The hold's apply path is proved by the self-test's `apply` group. `start.test.ts` rows (the part harness): the
  hold's apply writes no file and launches no session; a decide recomputes `toDecide`; dispose restores the real
  state, cancels a pending tick and runs the report once; a second hold replaces the first and disposing the first
  then does nothing.

## Done when

`npm run typecheck`, `npm run lint`, the two test files, the new `start.test.ts` rows, and
`src/plugins/keymap.test.ts`, `src/plugins/manifests.test.ts`, `src/plugins/main.test.ts` and
`src/plugins/page.test.ts` pass; `npm run selftest -- --plugin factory` passes;
`npm run selftest -- --plugin demo` passes (the coverage check finds the `factory.mode` step).

Commit: one commit for the group.

## Proof

Commit app d8bfe642 · proof: diff read: keymap Factory section and <Leader>kf, C-n scopes; manifest, main and page parts registered after Backlog; holdSample in main start.ts; toDecideOf exported; fixture, self-test script, both demo halves; AGENTS.md self-test list; CHANGELOG line; typecheck and npm run lint pass · concerns: a self-test re-run after a page reload may not log the shown line (status and row count unchanged) and starts with the cursor on Harness watch; first run unaffected
