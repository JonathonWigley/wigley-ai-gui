# 15 — Slim worker rows

Status: done
Type: Task
Rung: hard · adds a sessions seam (`SidebarSection.nestedLine`, `SessionRowInput.slim`, `RowKit.slimLine`) and swaps a
managers layout part; its one-second tick follows `row-clock.ts`
Wave: 6 · Depends on: 07, 14 (both done; 14 left `manifest.ts`)
Plan: [plan.md](plan.md)

Why: the user approved the manager row of the first render (task 09, `scratchpad/render-09/both-open.png` and
`cursor-on-worker.png`) and asked for slimmer worker rows (Run log, Ruling "Render 09", Harness 3588). The user's
note, verbatim: "we can cut some of hte info from worker agents to make them a bit cleaner and smaller than the
managers. lets keep the info that we give to subagents, minus the actual work log capture." The user picked this
drawing for a worker row:

```
│ ● Fix login                         [Needs you]     line 1: state dot, title (regular weight), Needs you only when it applies
│   ai · Opus · High · 126k · 3m 05s · $0.42          line 2, faint, one line
```

- No card of its own. The row stays indented behind the vertical rule.
- Line 2 holds the `RosterAgent` fields the agent box shows (`src/plugins/agents/contract.ts`), minus `tools`:
  project · model · effort · context tokens · time running or `idle` · spend.
- Left out: the context bar, the separate chips, the icon row (run time, cache mark) and every tool-call list.

Pattern: read these before you start.
- `kit.foldToggle` and `kit.contributedParts` in `src/plugins/sessions/page/layout/sessions-parts.ts` (a row kit
  member that throws on misuse), and `section(parent, input, header)` there (a section's own part handed to a draw).
- `drawFoot` and `addRowPart` in `src/plugins/managers/page/start.ts` (a managers layout part drawn into a held
  wrapper, its text logged on change).
- `src/plugins/chat/page/row-clock.ts` (the one-second `createPendingTick`, and `duration` from one kit built with a
  no-op `recordAnchor`).
- `agentFooter` and `tokenCount` in `src/plugins/agent-strip/layouts/default/layout.js` (the agent box's context and
  spend text).

Files:     modify `src/plugins/sessions/contract.ts` · modify `src/plugins/sessions/layouts/layout.d.ts` ·
           modify `src/plugins/sessions/layouts/default/layout.js` · modify `src/plugins/sessions/layouts/default/layout.css` ·
           modify `src/plugins/sessions/page/layout/sessions-parts.ts` · test `src/plugins/sessions/page/layout/sessions-parts.test.ts` ·
           modify `src/plugins/sessions/page/sidebar-view.ts` · test `src/plugins/sessions/page/sessions-view.test.ts` ·
           modify `src/plugins/sessions/page/preview.ts` · test `src/plugins/sessions/page/preview.test.ts` ·
           create `src/plugins/managers/page/worker-line.ts` · test `src/plugins/managers/page/worker-line.test.ts` ·
           modify `src/plugins/managers/page/start.ts` · test `src/plugins/managers/page/start.test.ts` ·
           modify `src/plugins/managers/layouts/layout.d.ts` · modify `src/plugins/managers/layouts/default/layout.js` ·
           modify `src/plugins/managers/layouts/default/layout.css` ·
           modify `src/plugins/managers/page/layout/read-managers-layout.ts` · modify `src/plugins/managers/manifest.ts` ·
           modify `src/plugins/managers/main/selftest-script.ts` ·
           modify `DESIGN.md` · modify `docs/features/session-groups/design.md` · modify `docs/features/layouts/design.md` ·
           modify `docs/features/managers/design.md` · modify `docs/features/managers/mock.md`
Consumes:  From the tree:
           - `SidebarSection`, `SessionPart`, `SessionsPageExports.addSection` (`src/plugins/sessions/contract.ts`);
             `SessionRowInput`, `RowKit`, `ActivityInput` (`src/plugins/sessions/layouts/layout.d.ts`);
             `SessionsParts.row`, `placeContributedPart` (`src/shared/page/contributed-parts.ts`), `ROW_PARTS`;
             `drawRow` and `drawPluginSection` (`src/plugins/sessions/page/sidebar-view.ts`); `RowNest`
             (`src/plugins/sessions/page/sidebar-order.ts`); `PREVIEW_TOP_SECTION` (`src/plugins/sessions/page/preview.ts`).
           - `BaseKit.statusDot(parent, status: DotStatus)`, `BaseKit.duration(ms)`
             (`src/shared/page/layout-host/kit.d.ts`).
           - `sessionsRowsSlot` (`SessionRow.project`); `chatSessionSlot` (`ChatSessionInfo.activeTime: ActiveTime`),
             `chatControlsSlot: KeyedSlotKey<SessionControl[], 'main', 'chat'>` (`src/plugins/chat/contract.ts`);
             `SessionControl { id; label; choices: ControlChoice[]; value: string | null; role?: string }`,
             `ControlChoice { value; label }`, `CONTROL_ROLES.model`, `CONTROL_ROLES.effort` (`src/contracts/agent.ts`);
             `usageSnapshotSlot: SlotKey<UsageSnapshot, 'main', 'usage'>`, `SessionUsage.usage: UsageAgentEvent | null`
             with `contextTokens: number` and `spendUsd: number | null` (`src/plugins/usage/contract.ts`,
             `src/contracts/agent.ts`); `activeMsAt(time, now)` (`src/shared/active-time.ts`);
             `createPendingTick(timers, ms, run): { setNeeded(isNeeded: boolean): void }` (`src/shared/pending-tick.ts`).
           - The managers page part, its `managerFoot` part and its `managers.foot` and `managers.project` row parts
             ← 07 (`src/plugins/managers/page/start.ts`).
Produces:  Sessions (a contract change: log it under the Run log's Contract changes):
           - `SidebarSection.nestedLine?: SessionPart` in `src/plugins/sessions/contract.ts`.
           - `SessionRowInput.slim: boolean` and `RowKit.slimLine(parent: HTMLElement): HTMLElement` in
             `src/plugins/sessions/layouts/layout.d.ts`.
           - `SessionsParts.row(parent: HTMLElement, input: SessionRowInput, line: SessionPart | null):
             DrawnPart<DrawnRow>` in `src/plugins/sessions/page/layout/sessions-parts.ts` (the third parameter is new).
           Managers:
           - In `src/plugins/managers/layouts/layout.d.ts`: `interface WorkerLineInput { project: string; model: string |
             null; effort: string | null; contextTokens: number | null; activeMs: number | null; spendUsd: number | null;
             text: string }`, and `Layout.workerLine?(parent: HTMLElement, input: WorkerLineInput, kit: ManagersKit):
             ManagersPart`. `workerProject` and `WorkerProjectInput` are removed.
           - In `src/plugins/managers/page/worker-line.ts`: `function workerLineText(facts: Omit<WorkerLineInput, 'text'>,
             duration: (ms: number) => string): string`.
           - The page log line `[managers] line <worker title>: <text>`.
Decisions:
- **The seam** (drafter; a sessions contract change, plan boundary rule kept): a section opts its nested rows into
  the slim look by handing sessions the part that draws their second line. Sessions names no manager or worker.
  - `SidebarSection.nestedLine?: SessionPart`. Contract comment: "Set, the section's nested rows draw slim: two lines
    and no card, the first the row's state dot, title, tags and a Tag for an activity that needs the user, the second
    this part, built for the row; no other plugin's row part draws on a slim row. Left out, nested rows draw as every
    other row." The `addSection` paragraph gains one sentence: "A section's `nestedLine` builds on each side bar draw
    of each of its nested rows, so a line whose content changes between draws redraws into its own wrapper itself."
  - A row is slim when its nest's `depth` is 1 and its section has a `nestedLine`. `drawPluginSection` passes the
    line (`nest.depth > 0 ? section.nestedLine ?? null : null`) to `drawRow`, which passes it to `parts.row` and sets
    `slim: line !== null`. A project group's row passes null.
  - `SessionRowInput.slim: boolean` — the comment: "`slim` is true on a nested row whose section sets `nestedLine`,
    false on every other row; `default` draws a slim row with no card and no status edge: a status dot in its
    activity's tone (`attention` for a marked row with no activity, `idle` with neither), the title in regular weight,
    its tags, and a Tag only for an activity that needs the user (tone `attention` or emphasis `urgent`), over the line
    `slimLine` places."
  - `RowKit.slimLine(parent)` — the comment: "`div.session-row-line` (`data-part="<part id>"`) appended to `parent`,
    holding the line the row's section draws (`SidebarSection.nestedLine`); returns it. A slim row that leaves it out
    gets it appended at the end of its element. A part that throws is logged, and the div returned is empty and outside
    the tree. A second call throws `slimLine placed twice`, and a call on a row that is not slim throws `slimLine on a
    row that is not slim`, so the row draws with `default`." Build it with `placeContributedPart` and a place whose
    `noun` is `row line` and whose `wrapperClass` is `session-row-line`.
  - `RowKit.contributedParts` on a slim row throws `contributedParts on a slim row`, so a user layout that does not
    know slim rows draws them with `default`. The app's fallback append (`if (!isPlaced && …)`) places no row parts on
    a slim row; it appends the line instead when the layout left `slimLine` out. Add both to the contract comments of
    `contributedParts` and `SessionRowInput`.
  - Kept on a slim row, as on every row: the click, `is-selected`, `is-cursor`, `is-on-screen`, the tooltip (title ·
    label · activity · each row part's tooltip), and the cursor prompt on its own line on the prompted row.
- **Line 1** (user's drawing; drafter for the cases it leaves open): the dot takes `ActivityInput.tone` of the row's
  shown activity (`input.activity ?? (input.marked ? MARKED_ROW_ACTIVITY : null)`), else `idle`. So a working worker
  shows a `running` dot, a worker whose form waits on the user an `attention` dot and the `Needs you` Tag (solid, as
  today), `at manager` an `idle` dot with no label, and an error an `error` dot with no Tag. The slim row draws its
  row tags before the Tag: no plugin tags a worker today, and a generic row does not hide another plugin's tag.
- **Line 2 data** (drafter, from the tree; each source is a slot the page reads):

  | Piece | Source | Text | Unknown |
  |---|---|---|---|
  | project | `sessions.rows` → `SessionRow.project` | as stored | never: a row without `sessions.rows` draws no line |
  | model | `chat.controls` → the control whose `role` is `CONTROL_ROLES.model` | the `label` of the choice whose `value` is the control's `value`, else the `value` | no control, or `value` null: left out |
  | effort | `chat.controls` → the control whose `role` is `CONTROL_ROLES.effort` | as model | as model |
  | context tokens | `usage.snapshot` → the `SessionUsage` whose `sessionId` is the row → `usage.contextTokens` | `tokenCount` of the agent box: `>= 999_500` → `(t / 1_000_000).toFixed(1)` + `M`, else `Math.round(t / 1000)` + `k` | no entry or `usage` null: left out |
  | time | `chat.session` → `activeTime`; running while `activeTime.since !== null` | running: `duration(activeMsAt(activeTime, clock.now()))`; else `idle` | no `chat.session` key: `idle` |
  | spend | `usage.snapshot` → as context → `usage.spendUsd` | `$` + `spendUsd.toFixed(2)` | null: left out |

  `workerLineText` joins the known pieces with ` · ` in the table's order. `WorkerLineInput.activeMs` is the running
  ms, null while paused or with no `chat.session` key. The time is the session's active time, the same number the
  card's row clock showed, since a worker's process has no spawn time the roster keeps.
- **Who draws line 2** (AGENTS.md "A layout": layout-drawn pieces stay in layout files): managers adds the section with
  `nestedLine: { id: 'managers.workerLine', build }`, one part object made once at start and passed on each
  `addSection`. Its `build(wrapper, sessionId)` holds the wrapper, as `addRowPart` does today, and draws the managers
  layout part `workerLine` into it with the input above. The default `workerLine` draws one
  `span.managers-worker-line` holding `input.text`. A row id that is no worker, or that `sessions.rows` does not hold,
  draws nothing.
- **Redraws**: a held line draws again on each change of `managers.state`, `sessions.rows`, the layouts (all through
  `redrawParts`), and of `chat.session`, `chat.controls` (only that key's line) and `usage.snapshot` (every held line).
  A one-second tick (`createPendingTick(services.timers, 1000, …)`, as `row-clock.ts`) draws again each held line
  whose worker's clock runs; after every draw pass, `setNeeded` is true while any held line's worker runs. `dispose`
  sets it false, so the part's stop leaves no timer (the harness's `counts().timers` is 0).
- **Log**: a draw that is not the tick logs `line <worker title>: <text>` when the text differs from the text last
  logged for that row (`<worker title>` by `titleOf`). The tick logs nothing, so a running worker writes no line a
  second.
- **The project chip goes** (drafter): a worker's row is always nested, so always slim, and a slim row draws no row
  parts. Remove the `managers.project` row part, `drawProject`, the `projects` map, the `workerProject` layout part,
  `WorkerProjectInput`, the `.managers-project` rule and its `LAYOUT_PARTS` entry. `managers.foot` stays: the manager
  row keeps its card, approved as rendered.
- **Manifest** (AGENTS.md "A slot"): `reads.page` becomes `['forms', 'chat', 'usage']`. A missing `usage` plugin
  leaves context and spend out. Replace "a worker's project chip" with "a worker's slim line (its project, model,
  effort, context, running time and spend)" in the manifest comment and in `settingInfo.layout.description`.
- **Managers layout contract text** (`src/plugins/managers/layouts/layout.d.ts`): the header names the line: "Under
  each worker's row, as its section's nested line (`SidebarSection.nestedLine`, part id `managers.workerLine`), the
  app draws one `workerLine`: its project, model, effort, context tokens, running time or `idle`, and spend." The app
  keeps the tick and the redraws listed above. `WorkerLineInput` comment: each field null while unknown; `activeMs`
  null while the worker is not working; `text` the line the default draws, pieces joined by ` · `.
- **Look** (`DESIGN.md` § Colour, § Type, side bar paragraph):
  - The slim row: no `card-background`, no `card-border` (keep a transparent 1px border so the indent holds),
    `padding-block: var(--wg-space-0_5)`. Hover fills `list-hover-background`; selected takes `list-active-background`;
    the cursor keeps its focus ring; the nested rule (`session-row--nested::after`) stays.
  - Line 1: the grid gets a dot column first, as the foldable row's chevron column (`auto minmax(auto, max-content)
    minmax(auto, 1fr)`), with `margin-inline-end: var(--wg-space-1)` on the dot. The title is `weight-regular`, `fg`
    (DESIGN.md § Type: `weight-medium` is for labels and active items).
  - Line 2 (`.session-row-line`, in sessions' CSS): spans every column, `text-12`, `fg-tertiary` (Text role: hints and
    metadata), one line, ellipsized (`white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0`).
    `.managers-worker-line` adds `font-variant-numeric: tabular-nums` (§ Type: numbers that change).
  - No status colour on line 2 and no status edge: the dot is the one status mark (§ Colour: status colours only where
    status exists, as small marks).
  - `npm run lint`'s `check-styles` refuses raw lengths and colours: use tokens only.
- **Preview** (AGENTS.md "A layout": a view needing agent data has a preview sample): `PREVIEW_TOP_SECTION` gains a
  `nestedLine` whose build writes the fixed text `wigley-ai-gui · Opus · High · 84k · 3m 05s · $0.42` into its wrapper,
  so `Space z l s` shows slim nested rows. The nesting self-test section (`page/selftest-nesting.ts`) keeps no
  `nestedLine`, so the card nested row stays covered.
- **Docs**:
  - `DESIGN.md` side bar paragraph: after the nested-row sentence, add "A section may draw its nested rows slim: no
    card, a status dot, the title in regular weight and a Needs you Tag on the first line, and one `text-12`
    `fg-tertiary` line under it, ellipsized (the Managers section's workers)."
  - `docs/features/session-groups/design.md`: in the plugin sections bullet, the `nestedLine` rule; in the layout
    paragraph (line ~108), `slim` and `slimLine`. Line 56's "planned, not built yet" for the Managers section is stale:
    change it to built.
  - `docs/features/layouts/design.md` line 151: the managers row reads "the manager's foot line (worker count and
    states) under its row and the worker's slim line (project, model, effort, context, running time, spend)".
  - `docs/features/managers/design.md`: the Contents line and § The side bar's foot-line bullet replace the project
    chip with the slim worker row and its line.
  - `docs/features/managers/mock.md`: add a line under the title: "Worker rows revised on 2026-12-01 after the first
    render (Harness 3588): slim rows." Redraw the text form's and the html's worker rows to the drawing above (dot,
    title, `Needs you` on the second worker, a faint second line), and rewrite the "Workers are normal session cards"
    bullet. Keep the manager rows as they are. Task 09's second render reads against this mock.
- **Self-test** (`src/plugins/managers/main/selftest-script.ts`): the `Enter` step's `alsoExpect` gains
  ``new RegExp(`^\\[managers\\] line ${WORKER_TITLE}: `)``, and its `why` becomes "No row but the boss draws a foot line,
  and the worker draws slim with its line." No new step.
- **Changelog, README, AGENTS.md**: this task adds no line. The Managers section's changelog line (task 10) covers the
  worker rows. The `SidebarSection.nestedLine` seam belongs in AGENTS.md's "A session part" item: task 10 adds it.

Items:
1. Sessions contract and layout contract: `SidebarSection.nestedLine`, `SessionRowInput.slim`, `RowKit.slimLine`, the
   `contributedParts` throw, the comments above.
2. `sessions-parts.ts`: the `row` signature, `slimLine`, the throws, the fallback append. `sidebar-view.ts`: pass the
   line and `slim`. Fix every other `parts.row` caller to compile.
3. Sessions default layout: the slim row in `layout.js` (header comment too) and `layout.css`.
4. Sessions preview: the sample `nestedLine`.
5. Managers: `worker-line.ts`, the `workerLine` layout part, the section's `nestedLine`, the redraws, the tick, the
   log; remove the project chip; the manifest.
6. Self-test step, DESIGN.md and the four docs.

GIVEN a section with `nestedLine` and a parent with one nested row WHEN the side bar draws THEN the parent row is not slim and draws its row parts, and the nested row is slim and holds one `.session-row-line` with the part's content and no `.session-row-parts`
GIVEN a section with no `nestedLine` WHEN its nested row draws THEN it is not slim
GIVEN a user layout whose `row` calls `contributedParts` on a slim row, or `slimLine` twice, or `slimLine` on a row that is not slim WHEN the row draws THEN it draws with `default`
GIVEN a slim row whose layout leaves `slimLine` out WHEN it draws THEN the line is appended at its element's end
GIVEN the default layout and a slim row with activity running / marked with no activity / `at manager` (`idle`) / none WHEN it draws THEN its dot is running / attention and a `Needs you` Tag / idle and no label / idle and no label
GIVEN worker `w1` with project `ai`, model `Opus`, effort `High`, 126 000 context tokens, a running clock of 185 s and spend 0.42 WHEN its line draws THEN it reads `ai · Opus · High · 126k · 3m 05s · $0.42`
GIVEN a running worker's line WHEN the harness advances 1 s THEN the line reads one second more and no new `line` log line is written
GIVEN the part stopped WHEN counts are read THEN no timer is pending

Tests:
- `src/plugins/sessions/page/layout/sessions-parts.test.ts`:
  - `sessionsParts_PartFails_DrawsWithDefault` (the existing table) gains three rows, `row places contributedParts on
    a slim row`, `row places slimLine twice` and `row places slimLine on a row that is not slim` — catches a misused kit
    that draws a half row. The table's setup gains a slim nested row the way `nests` does.
  - `row_SlimRow_DotTitleAndLine` (`it.each`) through `default` — catches the wrong state on the dot or a lost Needs
    you Tag. Rows (activity input → dot status class, Tag text or none): `{ word: 'working', tone: 'running', emphasis:
    null }` → running, none; `marked: true`, activity null → attention, `Needs you`; `{ word: 'at manager', tone:
    'idle', emphasis: null }` → idle, none; activity null, not marked → idle, none. Each row also asserts one
    `.session-row-line` holding the line part's text and no `.session-row-parts`.
  - `row_SlimRowWithoutSlimLine_AppendsTheLine` — a user `row` that never calls `slimLine` gets the line as its
    element's last child. Catches a lost line.
- `src/plugins/sessions/page/sessions-view.test.ts`, beside `sessionsView_TopSection_DrawsBeforeFavoritesWithNestedRows`
  — `sessionsView_SectionNestedLine_DrawsNestedRowsSlim` (`it.each`): a section with `nestedLine` → the parent row has
  `.session-row-parts`, no `session-row--slim`; the nested row has `session-row--slim`, one `.session-row-line`; a
  section without it → the nested row has no `session-row--slim`. Catches the seam not wired, or a slim parent.
- `src/plugins/sessions/page/preview.test.ts`: update `preview_SampleRows_CoverEveryRowState` and any expectation the
  sample's slim rows move. No new test.
- `src/plugins/managers/page/worker-line.test.ts` — `workerLineText_PiecesInOrder` (`it.each`), `duration` faked as
  ``(ms) => `${ms}ms` ``. Catches a lost or misordered piece. Rows: all known (`ai`, `Opus`, `High`, 126 000, 185 000,
  0.42) → `ai · Opus · High · 126k · 185000ms · $0.42`; `activeMs` null → `… · idle · …`; model, effort, context and
  spend null with `activeMs` null → `ai · idle`; 1 200 000 tokens → `1.2M`; 499 tokens → `0k`; spend 0 → `$0.00`.
- `src/plugins/managers/page/start.test.ts`:
  - `rowParts_DeclineOtherRows` loses its three `managers.project` rows.
  - `nestedLine_DrawsOnlyAWorkersLine` (`it.each`): the last added section's `nestedLine` built on `w1` → one child
    whose text starts `<w1 project> · `; on `m1` and `p1` → none. Publish `chat.session`, `chat.controls` and
    `usage.snapshot` values on the harness for `w1`. Catches the line missing, or drawn on a manager.
  - `workerLine_Running_TicksWithoutLogging`: `w1`'s `activeTime` `{ totalMs: 0, since: <now> }`; build the line;
    `harness.advance(1000)` → the text's time piece reads `1s`, and the log holds one `[managers] line Fix login: `
    line, not two. Then publish `since: null` → the text reads `idle`, and a further `advance(1000)` draws nothing new.
    Catches a tick that logs, or a tick that never stops.
  - The existing stop test keeps `counts: noCounts` with a running worker's line built. Catches a timer left pending.

Self-test: the managers self-test's attach step expects the `line` log (Decisions). Run it with the repo's self-test
command (AGENTS.md § Running and testing). No render here: task 09's second render shows the look to the user, and
this task leaves the look to that render.
Done when: compiles (`npm run typecheck`), `npm run lint` passes (`lint:fix` first for formatting), the tests above and
the sessions and managers suites pass (`src/plugins/sessions`, `src/plugins/managers`), the managers self-test passes,
and no file outside `src/plugins/managers/`, the skill and the docs names "manager" or "worker" (`git diff` grep over
`src/plugins/sessions`).
Commit:    one commit for the group

## Proof

Commit 3b6405e8 · proof: diff read: SidebarSection.nestedLine, slim rows, workerLine in managers page; wave 6 typecheck clean; sessions and managers page tests pass (1048), two stale sessions-view tests fixed · concerns: tokenCount copied from the agent box layout (layouts import nothing); workerLineFacts and PREVIEW_NESTED_LINE exported for tests; slim row keeps the session-row-edge tone class with the edge hidden; sidebar-view.test.ts edited outside Files for the new line argument; long lines left for lint:fix
