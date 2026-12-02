# 08 — Board names the manager

Status: done
Type: Task
Rung: standard · one new board field fed from a slot exactly as `unity-pool.snapshot` feeds `clone`; no lifecycle
Wave: 3 · Depends on: 05
Plan: [plan.md](plan.md)

Pattern: the board's `clone` field, read from `unity-pool.snapshot` — `BoardInputs.pools` in
`src/plugins/chatroom/main/board.ts`, `BoardFeedDeps.pools` in `main/board-feed.ts`, `poolSlot` and `poolSlot.on` in
`main/start.ts`, `reads: { main: ['unity-pool'] }` in `manifest.ts`. Follow it step for step.

Files:     modify `src/plugins/chatroom/contract.ts` · modify `src/plugins/chatroom/manifest.ts` ·
           modify `src/plugins/chatroom/main/board.ts` · modify `src/plugins/chatroom/main/board-feed.ts` ·
           modify `src/plugins/chatroom/main/start.ts` · modify `src/plugins/chatroom/main/chatroom-tools.ts` ·
           modify `src/plugins/chatroom/page/preview-sample.ts` · modify `docs/features/chatroom/design.md` ·
           test `src/plugins/chatroom/main/board.test.ts` · test `src/plugins/chatroom/main/board-feed.test.ts` ·
           test `src/plugins/chatroom/main/chatroom-tools.test.ts` · test `src/plugins/chatroom/main/room-views.test.ts` ·
           test `src/plugins/chatroom/page/chatroom-state.test.ts` · test `src/plugins/chatroom/page/start.test.ts` ·
           test `src/plugins/chatroom/main/start.test.ts`
Consumes:  `interface ManagersState { managers: Record<string, { answersForms: boolean }>; workers: Record<string, string> }`
           and `managersStateSlot` (`managers.state`, main) ← 05 (`src/plugins/managers/contract.ts`)
           From the tree: `Roster.participant(rowId, null).name` (`main/roster.ts`), the name the board already gives
           each session
Produces:  `BoardRow.manager: string | null` in `src/plugins/chatroom/contract.ts`;
           `BoardInputs.managers: ReadonlyMap<string, string>` in `main/board.ts`;
           `BoardFeedDeps.managers(): ManagersState | null` in `main/board-feed.ts`
Decisions:
- `BoardRow` gains `readonly manager: string | null`, after `claims` (plan § File Structure). Add one sentence to the
  doc comment above `BoardRow`: ``manager` is the name of the session's manager, as the board names that session;
  null for a session no manager holds.`
- `BoardInputs` gains `readonly managers: ReadonlyMap<string, string>`: a worker's row id → its manager's name. Add to
  the `BoardInputs` comment: ``managers` maps each worker's row id to its manager's name.` `buildRow` sets
  `manager: inputs.managers.get(session.rowId) ?? null`.
- `BoardFeedDeps` gains `managers(): ManagersState | null` (comment: `managers` the managers plugin's state).
  `rows(room)` builds the map from it: for each `[workerId, managerId]` of `Object.entries(state.workers)`, the value
  is `roster.participant(managerId, null).name`, so a manager in another room is named the same way (the roster names
  any row by its titles). `null` state gives an empty map.
- `main/start.ts`: `const managersSlot = api.state.read(managersStateSlot)`; pass
  `managers: () => managersSlot.get() ?? null` to `createBoardFeed`; `managersSlot.on(…)` refreshes every roster
  session's room, as `poolSlot.on` does.
- A manager's rename (drafter, from the tree): the board reads a manager's name from the roster at each build, and
  `rowsSlot.on` refreshes only the changed row's own room (`refreshRowRoom`), and only for a roster session. So in
  the `rowsSlot.on` handler of `main/start.ts`, when the changed row id is a key of
  `managersSlot.get()?.managers`, also refresh every roster session's room, as `poolSlot.on` does. This holds when
  the manager is not in the roster or sits in another room. The handler's existing `roster.has` branch stays.
- `manifest.ts`: `reads: { main: ['unity-pool', 'managers'], page: [] }` (plan § Boundary rules: chatroom reads
  `managers` main). In the manifest's top comment, extend "and reads `unity-pool` for the board's clones" to "and
  reads `unity-pool` for the board's clones and `managers` for each session's manager".
- `chatroom_board` description in `BOARD_TOOL` (`main/chatroom-tools.ts`), exact new text:
  `The board of this project's chatroom, or of another project's with \`room\`: each live session's state (working, idle, waiting, done, connected), folder, branch, pool clone, uncommitted files with the session that wrote each, unpushed changes, claims, and the manager session it reports to.`
  The handler's JSON output needs no change: the field rides in `rows`.
- Every `BoardRow` literal in the files listed under Files gains `manager: null` (`preview-sample.ts` has two, the
  tests one or two each), so the page's layout preview and the tests compile. The page draws nothing new.
- `docs/features/chatroom/design.md` § The board: add a bullet after **claims**:
  `- **manager** — the name of the session's manager, from \`managers.state\`; null for a session no manager holds.`
- Wording: the chatroom files name a "manager" (the plan's `BoardRow.manager`, a named exception in plan.md's
  Boundary rules) and never a "worker".
- Changelog: this task adds no line (task 01 added the branch's entry; task 10 adds the board's `manager` line).
GIVEN worker rB of manager rA WHEN the board builds THEN rB's `manager` is rA's board name and rA's `manager` is null
GIVEN no managers state WHEN the board builds THEN every row's `manager` is null
GIVEN `managers.state` changes WHEN it lands THEN each roster session's room refreshes, and `onChanged` fires for a room whose rows differ
GIVEN a manager renamed WHEN its row changes in `sessions.rows` THEN each worker's room refreshes and names the new title
GIVEN a worker whose manager the roster does not hold WHEN the board builds THEN `manager` is the roster's name for that row id
Tests:
- `board.test.ts` — new `it.each` in `describe('buildBoard')`, `manager: $name → $expected`, the break it catches: a
  row that drops or misnames its manager. Rows: `inputs({ managers: new Map([['A', 'Boss']]) })` → `'Boss'`;
  `inputs({ managers: new Map([['B', 'Boss']]) })` → `null`; `inputs()` (empty map) → `null`. The `inputs()` helper
  gains `managers: new Map()`.
- `board-feed.test.ts` — the `Inputs` interface gains `managers?: ManagersState | null` and `feedOver` passes
  `managers: () => inputs.managers ?? null`. In `rows_FromInputs`, add `managers: { managers: { rA: { answersForms:
  false } }, workers: { rB: 'rA' } }` and assert `rowOf(rows, 'rB').manager` is `'Alpha'` and
  `rowOf(rows, 'rA').manager` is `null`.
- `board-feed.test.ts` — new `rows_ManagerNamedByTheRoster` (`it.each`), the break it catches: a manager outside the
  worker's room or the roster named wrongly or dropped. Rows: `workers: { rB: 'rC' }` (`rC` is in room `b`, `rB` in
  room `a`) → `rowOf(feed.rows('a'), 'rB').manager` is `'Gamma'`; `workers: { rA: 'rZ' }` (`rZ` in no room and not
  in the roster; the roster names it `session rZ`, `roster.ts` `mainName`) → `rowOf(feed.rows('a'), 'rA').manager`
  is `'session rZ'`.
- `main/start.test.ts` (chatroom) — a row in `board_FollowsLiveSources: $source`, `source: 'the managers slot'`:
  `act` publishes `harness.state.publish(managersStateSlot).set({ managers: { rB: { answersForms: false } }, workers:
  { rA: 'rB' } })`; `read: (row) => row.manager`; `expected: 'Peer'` (`TITLES.rB`). Catches the `managersSlot.on`
  wiring missing, so the board keeps the old field until an unrelated change.
- `main/start.test.ts` (chatroom) — new `board_ManagerRenamed_RefreshesItsWorkersRooms`: publish the managers state
  above, connect `rA` only (so `rB` is not in the roster), settle; set `TITLES.rB = 'Peer renamed'` (restore it in a
  `finally`), publish `sessionRow('rB')` to `sessionsRowsSlot`, settle, `harness.advance(GIT_READ_WINDOW_MS)`,
  settle → `roomView('game')` board row `rA` has `manager: 'Peer renamed'`. Catches a rename that leaves the
  workers' boards on the old name.
- `chatroom-tools.test.ts`, `room-views.test.ts`, `chatroom-state.test.ts`, `page/start.test.ts`: the `manager: null`
  field only; no new case.
Self-test: none (no key or visible behaviour; the board's JSON carries the field).
Done when: compiles (`npm run typecheck`), `npm run lint` passes, the chatroom tests pass
Commit:    one commit for the group

## Proof

Commit dbd239bd, 77195c19 · proof: diff read: BoardRow.manager, BoardInputs.managers, managerNames from managers.state, refreshEveryRoom; worker fixed 1 test row type; wave 3 typecheck clean; worker ran src/plugins/chatroom tests (455 pass) · concerns: managersStateSlot published in the test harness without the owning plugin declared — passed
