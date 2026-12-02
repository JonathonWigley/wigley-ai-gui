# 07 — Managers page: section, tags, commands

Status: done
Type: Task
Rung: deep · lifecycle: section re-add, tag and activity cleanup on stop, and page and main async via the channel (a
demo state main publishes to the page, a rejected invoke through a toast and a rethrow) (ruling C13)
Wave: 3 · Depends on: 02, 05, 06
Plan: [plan.md](plan.md)

Pattern: `src/plugins/unity-pool/` — its page part draws a row part through its own layout (`rowBadge`), reads a
main slot and `sessions.rows`, and its demo step publishes sample state beside the real state from main
(`main/demo-steps.ts`, `setDemoPool`). The section re-add follows `src/plugins/scheduling/page/run-rows.ts`; the
`showOnly` demo hold follows `src/plugins/auto-retro/page/demo-steps.ts`; the self-test fixture follows
`src/plugins/session-stash/main/selftest-script.ts`. Read those files before you start.

Files:     create `src/plugins/managers/page/start.ts` · create `src/plugins/managers/page/manager-foot.ts` ·
           create `src/plugins/managers/page/demo-steps.ts` · create `src/plugins/managers/page/layout/read-managers-layout.ts` ·
           create `src/plugins/managers/layouts/layout.d.ts` · create `src/plugins/managers/layouts/default/layout.js` ·
           create `src/plugins/managers/layouts/default/layout.css` · create `src/plugins/managers/main/demo-steps.ts` ·
           create `src/plugins/managers/main/selftest-script.ts` · modify `src/plugins/managers/manifest.ts` ·
           modify `src/plugins/managers/main/start.ts` · modify `src/plugins/page.ts` · modify `src/plugins/keymap.ts` ·
           modify `docs/keymap.md` · modify `docs/features/layouts/design.md` · modify `docs/features/demo/design.md` ·
           modify `README.md` ·
           test `src/plugins/managers/page/manager-foot.test.ts` · test `src/plugins/managers/page/start.test.ts` ·
           test `src/plugins/managers/page/demo-steps.test.ts` · test `src/plugins/managers/main/start.test.ts` (rows added)
Consumes:  ← 05: `ManagersState`, `EMPTY_MANAGERS_STATE`, `managersStateSlot`, `ManagersChannel` (with
           `messages.released`), `ManagersReleased`, `managersManifest`, `managersMainPart`, the main log lines of 05's
           decision 13, the refusal texts of 05's decision 12
           ← 02: `SidebarSection.placement?: 'top' | 'end'`, `SidebarSection.parentOf?(row: SessionRow): string | null`,
           `interface RowTag { text: string; tone: TagTone }`,
           `SessionsPageExports.setRowTag(sessionId: string, sourceId: string, tag: RowTag | null): void`,
           `SessionsPageExports.rowInFocus(): string | null`, `TagTone` member `'accent-outline'`, the command
           `sessions.listFold` (key `za`) and its log lines `[sessions] folded <label>` and
           `[sessions] unfolded <label>`
           ← 06: `interface HeldRound { roundId: string; presentIn: string }` and
           `formsHeldSlot: KeyedSlotKey<readonly HeldRound[], 'main', 'forms'>` (`forms.held`, keyed by owner row id)
           From the tree: `sessionsActivitySlot`, `sessionsRowsSlot`, `RowActivity`, `SessionsPageExports.addSection`,
           `addRowPart`, `setActivity`, `showOnly`, `activate` (`src/plugins/sessions/contract.ts`);
           `LIST_PICKER_COMMANDS` (`src/shared/list-picker-commands.ts`); `listPickerCommands`
           (`src/shared/page/list-picker.ts`); `LIST_PICKER_SCOPES` (`src/plugins/keymap.ts`); `services.picker`,
           `services.toast` (`src/contracts/plugin.ts`); `compareText` (`src/shared/key-hints.ts`); `isSameJson`
           (`src/shared/json.ts`)
Produces:  `managersPagePart: PagePart<typeof managersManifest>` in `src/plugins/managers/page/start.ts`; commands
           `managers.toggleManager`, `managers.attach` (arg `'string'`), `managers.toggleAnswers`; the layout owner
           `managers`; demo step `managers.section`; the managers self-test script
Decisions: see § Decisions below.
Tests:     see § Tests below.
Self-test: `src/plugins/managers/main/selftest-script.ts`, groups `tag and attach` and `fold, answers and untag`
           (§ Self-test below), registered by `managersMainPart` through `services.selfTest?.run(…)`.
Done when: compiles (`npm run typecheck`), `npm run lint` passes, the tests above pass, the README coverage test
           (`scripts/readme-coverage.test.mts`) passes, and `npm run selftest -- --plugin managers` passes
Commit:    one commit for the group

## Decisions

### Manifest (modify `src/plugins/managers/manifest.ts`)

1. `dependsOn.page: ['sessions']`; `reads.page: ['forms']` (the page reads `forms.held`, a main slot; AGENTS.md
   "A slot": a plugin that only reads a slot lists its owner in `reads`).
2. `commands` (plan § File Structure; labels and group drafter, from the `<Leader>b` row of `docs/keymap.md` and
   sessions' `renameSession` group):
   - `toggleManager: { label: 'tag or untag a manager', group: 'sessions', runsIn: 'page', targets: true }`
   - `attach: { label: 'attach to a manager', group: 'sessions', runsIn: 'page', arg: 'string', targets: true }`
   - `toggleAnswers: { label: "flip the manager's answers switch", group: 'sessions', runsIn: 'page', targets: true }`
   - `...LIST_PICKER_COMMANDS`
3. `scopes: { picker: 'In the manager picker' }`; `settings: { layout: 'default' }`; `settingControls: { layout:
   'layout' }`; `settingInfo.layout`: label `Layout`, description `The managers layout the manager's foot line and
   a worker's project chip draw in: a folder name in managers' layouts folder, or default.`
4. **The `attach` argument** (drafter; the plan's "optional string" cannot be declared: `checkCommandArg` in
   `src/shared/command-args.ts` refuses a run or a bind with no argument for a `'string'` command). The argument is
   always a string: `''` opens the picker (the key binds `arg: ''`); `'none'` detaches; any other value is the
   manager's row id. The manifest comment says so.

### Keys (modify `src/plugins/keymap.ts`)

5. After the `<Leader>bt` bind: `{ keys: '<Leader>bm', scope: 'any', command: 'managers.toggleManager' }`,
   `{ keys: '<Leader>ba', scope: 'any', command: 'managers.attach', arg: '' }`,
   `{ keys: '<Leader>bf', scope: 'any', command: 'managers.toggleAnswers' }`. Append `'managers.picker'` to
   `LIST_PICKER_SCOPES`. In `docs/keymap.md`'s `b` table row, drop `planned in `managers`, not built yet: ` so the
   three binds read as built (leave the `za` sentence, which is task 02's).

### Which row a command acts on

6. Each command resolves its row as `targetSessionId ?? callerSessionId ?? sessions.rowInFocus() ?? null` (plan
   decision, Ruling R1: an agent's "tag me" through `run_command` acts on its own row; a key run carries no caller,
   so a key acts on the row in focus). With `null`, it logs `no session to act on` and does nothing.

### The page part (`page/start.ts`)

7. **Reads**: `managersStateSlot` (`get() ?? EMPTY_MANAGERS_STATE`), `sessionsRowsSlot`, `sessionsActivitySlot`,
   `formsHeldSlot`. A row's title is `editableTitle(row.titles)`, else its `label`.
8. **Section** (plan decision for 07): `sessions.addSection({ id: 'managers', label: 'Managers', order: 0,
   placement: 'top', claims, parentOf })`.
   - `claims(row)`: true for a manager; true for a worker whose manager's row is in `sessionsRowsSlot`.
   - `parentOf(row)`: the worker's manager id when that manager's row is in `sessionsRowsSlot`, else `null`. (02's
     contract: the parent must be a row the section claims.)
   - Sessions hears no change of `claims` (run-rows.ts's comment), so on each `managers.state` change and each
     `sessionsRowsSlot` change whose shape differs (the sorted manager ids, the `workers` map and the set of those
     rows present in `sessionsRowsSlot`, compared with `isSameJson`), dispose the section and add it again. Each add
     logs `section: managers <m>, workers <w>` (the counts of claimed managers and claimed workers).
9. **Row tags** (plan decision for 07; two sources, since `setRowTag` holds one tag per source):
   - source `managers`: `{ text: 'Manager', tone: 'accent-outline' }` on every manager;
   - source `managers.answers`: `{ text: 'Answers forms', tone: 'accent-outline' }` on a manager whose
     `answersForms` is true, `null` otherwise.
   On each state change, set both sources on every manager and `null` on each row the part tagged before that is no
   longer a manager. Log `tags <title>: Manager`, `tags <title>: Manager, Answers forms` or `tags <title>: none` when
   a row's tag text changes. Stop clears every tag the part set.
10. **Row parts** through `sessions.addRowPart`, each drawn through the managers layout (decision 15), each
    redrawing into its own wrapper on each `managers.state`, `sessionsRowsSlot` and `sessionsActivitySlot` change
    and on each layouts set, as unity-pool's `drawRow` does:
    - `managers.foot` on a manager row: the `managerFoot` part with `managerFoot(…)`'s input (decision 11); nothing
      on any other row. Log `foot <title>: <text>` when a manager's text changes.
    - `managers.project` on a worker row: the `workerProject` part with `{ project: row.project }`; nothing on any
      other row.
    - In each `build`, set `wrapper.style.order = '-2'` (before `chat.rowProfile`'s `-1` in
      `src/plugins/chat/page/chat.css`; the sessions contract lets a part set its own wrapper's order).
    - A part declines a row by leaving its wrapper empty: each draw first empties the wrapper
      (`wrapper.replaceChildren()`), then draws only on a matching row. This is what unity-pool's `drawRow`
      (`src/plugins/unity-pool/page/start.ts`) does on a row with no badges. `src/plugins/sessions/page/sessions.css`
      hides an empty wrapper (`.session-row-part:empty { display: none; }`), and the default layout hides a row's
      foot when no part in it has content. Set no `hidden` and add no CSS for it.
11. **Foot text** (`page/manager-foot.ts`, pure). Export
    `managerFoot(workerIds: readonly string[], activities: (rowId: string) => readonly RowActivitySource[]): ManagerFootInput`.
    - A worker's top activity: the source whose `activity.rank` is highest; on a tie, the later one in the list (the
      slot holds sources in last-set order). A worker with no source has none.
    - Group the workers by their top activity's `activity.word`. A group's rank is the highest `activity.rank` in it.
      Order: `needs you`
      first, then by rank, highest first, then by word with `compareText`. Workers with no activity join no group.
    - `text`: `1 worker` or `<n> workers` (`0 workers` too), then ` · <count> <word>` per group:
      `3 workers · 1 needs you · 1 at manager · 1 working`.
    - `states`: the groups in that order as `{ word, count }`; `workers`: the count.
12. **`at manager`** (plan decision; tone ruling C7; rank drafter): for each key of `formsHeldSlot` with a non-empty
    list, `sessions.setActivity(ownerId, 'managers', { word: 'at manager', tone: 'idle', rank: 25 })`; for a key whose
    list empties or goes, `null`. Catch up every key at start, then follow `on`. The tone is `idle`, not `running`:
    the default sessions layout (`src/plugins/sessions/layouts/default/layout.js`, `row`) draws no label for a
    `running` activity, and draws an `idle` one as quiet plain text (`session-row-activity--idle`, styled by
    `.session-row-activity` in its `layout.css`: "An activity with no action for the user"), so the worker row reads
    `At manager`. No emphasis, since nothing waits on the user. Task 09's sign-off shows it. Rank 25 sits over chat's
    `working` (20), which the worker's waiting `ask_round` call holds, and under `error` (30), chatroom's `asks you`
    (35) and `needs you` (40). Log `at manager on <title>` and `at manager off <title>`. Stop clears every activity
    it set.
13. **Commands** (each acts on the row of decision 6, and returns its promise):
    - `toggleManager` → `channel.invoke('toggleManager', rowId)`.
    - `toggleAnswers` → `channel.invoke('toggleAnswers', rowId)`.
    - `attach` with `arg === 'none'` → `invoke('attach', rowId, null)`; with any other non-empty `arg` →
      `invoke('attach', rowId, arg)`; with `''` → the picker (decision 14).
    - A rejected invoke: `services.toast(errorText(error), 'error')`, then rethrow, so a key run logs it and an
      agent's `run_command` reports it.
14. **The picker**: one `services.picker.create()` per part start (scope `picker`, no filter); its keys come from
    `...listPickerCommands(picker)` in the returned commands. The request: `title: 'Pick a manager'`; items: every
    manager in the state but the row itself, sorted by title with `compareText`, then one `No manager` item last;
    `label`: the manager's title, or `No manager`; `selected`: the index of the row's current manager, else 0;
    `chosen`: `invoke('attach', rowId, <manager id or null>)` with decision 13's rejection handling. With no manager
    but the row itself, toast `No manager to attach to` (`info`) and open nothing.
15. **Layout owner `managers`** (AGENTS.md "A layout"; `docs/features/layouts/design.md`). `layouts/layout.d.ts`
    imports only the kit and defines:
    ```ts
    export interface ManagerFootInput { workers: number; states: { word: string; count: number }[]; text: string }
    export interface WorkerProjectInput { project: string }
    export interface ManagersKit extends BaseKit {}
    export interface ManagersPart { element: HTMLElement }
    export interface Layout {
      managerFoot?(parent: HTMLElement, input: ManagerFootInput, kit: ManagersKit): ManagersPart;
      workerProject?(parent: HTMLElement, input: WorkerProjectInput, kit: ManagersKit): ManagersPart;
    }
    export interface CompleteLayout extends Required<Layout> {}
    ```
    with a header comment in unity-pool's style (what each part draws, where, and what the app keeps: the wrappers,
    their order and every redraw). `layouts/default/layout.js`: `managerFoot` draws `kit.el(parent, 'span',
    'managers-foot', input.text)`; `workerProject` draws `kit.tag(parent, input.project, 'neutral')` with class
    `managers-project`. `layout.css` styles both under `[data-layout-owner='managers'][data-layout='default']`:
    the foot in `--wg-fg-tertiary`; the chip at the foot line's text size. `page/layout/read-managers-layout.ts`
    follows `read-unity-pool-layout.ts`. The main part registers `api.layouts.register({ layoutTypes })` with
    `layoutTypes` from `../layouts/layout.d.ts?raw`; the page shows through `api.layouts.show` as unity-pool does.
    Add a `managers` row to the Adopters table in `docs/features/layouts/design.md` after `unity-pool`:
    `| `managers` | `managers.layout` | the manager's foot line (worker count and states) and the worker's project chip under each session row |`.
16. **Released toast** (plan decision; the page hears main through its channel, since each process has its own bus:
    AGENTS.md "An event"). `api.channel.on('released', …)`: when `workers > 0`,
    `services.toast('Manager "<managerTitle>" ended: <n> workers back in their projects', 'info')` (`1 worker`), and
    log `toast: <that text>`; none at 0. The text fits both a close and an untag.
17. Add `managersPagePart` to `pageParts` in `src/plugins/page.ts` directly after `unityPoolPagePart`.
17a. **README** (plan decision "Changelog and README per task", Ruling R3): in `README.md` § Built-in plugins add the
    `managers` plugin, and in § Settings the setting `managers.layout`, each in the format of its neighbours. One
    line each: `managers` — "Manager sessions: each holds worker sessions in the Managers section at the top of the
    side bar, and a worker's forms go to its manager first."; `managers.layout` — the `settingInfo.layout`
    description of decision 3. The README coverage test (`scripts/readme-coverage.test.mts`) then passes its
    `managers` rows. Add no changelog line: task 10 adds it.

### Demo step `managers.section`

18. **Main half** (`main/demo-steps.ts`, `registerDemoSteps(services, { setDemoState(state: ManagersState | null) })`).
    `enter` launches six demo sessions through `context.launchSession(<title>)`, in this order: `Auri Build Master`,
    `Auri 1.1 Remove TUI`, `Auri 1.6 Transport`, `ACP Adapter`, `Agent Docs Audit`, `Audit the skills folder`. It sets
    the demo state: managers `Auri Build Master` (`answersForms: false`) and `Agent Docs Audit` (`answersForms:
    true`); the next three are workers of the first, the last a worker of the second. Stage `sessions: { boss: <first
    id>, audit: <fifth id> }`; `dispose` sets `null`.
19. **Main part** (modify `main/start.ts`): `setDemoState` stores the demo state and publishes
    `mergedState(real, demo)` and calls the route's `changed()`, unless the part stopped (05's `isStopped` flag,
    decision 14 there).
    The demo state is never saved and never sends `released`. `rowClosed` and the prune act on the real state only.
    A channel call whose `rowId` (or, for `attach`, `managerId`) is a key of the demo state's `managers` or `workers`
    is refused with `<title> is a demo session`, logged and rejected as 05's decision 12 does.
20. **Page half** (`page/demo-steps.ts`): `section: 'sessions'`, `order: 25` (after `sessions.panes`, 20, before
    chat's 30), `title: 'Managers'`, caption `Manager sessions hold their workers in the Managers section, each worker
    nested under its manager.`, `files`: `src/plugins/managers/page/start.ts`, `src/plugins/managers/page/manager-foot.ts`,
    `src/plugins/managers/main/start.ts`, `src/plugins/managers/main/managers-state.ts`,
    `src/plugins/managers/layouts/default/layout.js`. `enter` throws `managers.section: no demo session` when
    `context.sessions.boss` is missing; it holds `sessions.showOnly('managers')` for its length (the demo shows only
    its own section otherwise: `docs/features/demo/design.md` § Demo sessions) and has one beat, `Managers and
    workers`, which runs `sessions.activate(boss)`. `dispose` disposes the hold. The demo writes no fold state.
21. Add under `docs/features/demo/design.md` § Real state stays untouched, after the Unity pool bullet:
    `- **Managers**: the step's managers and workers live in the managers main part's memory beside the user's own;
    `managers.json` is never written for them, and the row actions refuse a demo session.`

## Behaviours

GIVEN manager M with worker W WHEN the side bar draws THEN the Managers section claims M and W and `parentOf(W)` is M
GIVEN worker W whose manager's row is not in `sessions.rows` WHEN the section asks THEN `claims(W)` is false and `parentOf(W)` is null
GIVEN a state change that moves a link WHEN it lands THEN the section is added again and the log holds the new `section:` line
GIVEN manager M with the switch off, then on WHEN the state changes THEN M carries `Manager`, then `Manager` and `Answers forms`
GIVEN M untagged WHEN the state changes THEN both of M's tags are null
GIVEN three workers with top activities needs you, working, none WHEN the foot draws THEN its text is `3 workers · 1 needs you · 1 working`
GIVEN `forms.held` gains a key for W WHEN it lands THEN W's `managers` activity is `at manager`; when the list empties, null
GIVEN a run with a target WHEN `managers.toggleManager` runs THEN it invokes `toggleManager` with the target, ahead of the caller and the row in focus
GIVEN a run with a caller and a row in focus, and no target WHEN a command runs THEN it acts on the caller
GIVEN no target, no row in focus, no caller WHEN a command runs THEN it logs `no session to act on` and invokes nothing
GIVEN `managers.attach` with `''` WHEN it runs THEN the picker opens titled `Pick a manager` with the managers by title and `No manager` last
GIVEN `managers.attach` with `'none'` WHEN it runs THEN it invokes `attach(rowId, null)`
GIVEN main rejects with a refusal WHEN a command runs THEN the page toasts the text as `error` and the run rejects
GIVEN a `released` message with `workers: 2` WHEN it arrives THEN the toast reads `Manager "<title>" ended: 2 workers back in their projects`; with 0 no toast
GIVEN the demo step entered WHEN the state publishes THEN `managers.state` holds the demo links and `managers.json` is unchanged

## Tests

- `manager-foot.test.ts` — `managerFoot_RollsUpWorkerStates` (`it.each`): 0 workers → `0 workers`; 1 worker with no
  activity → `1 worker`; needs you, working, none → `3 workers · 1 needs you · 1 working`; two words at one rank →
  ordered by word; a worker whose sources tie at the top rank → the later source's word counts; `at manager` (25) over
  `working` (20). Asserts `text` and `states`.
- `start.test.ts` (page) — `startPagePart(managersPagePart, …)` with a fake `sessions` page export recording
  sections, tags, row parts and activities, and a `SlotStore` holding `managers.state`, `sessions.rows`,
  `sessions.activity` and `forms.held`:
  - `stop_LeavesNoLiveRegistration`: before the stop, publish a state with one manager (switch on) and one worker,
    and a `forms.held` key for the worker, so the part holds both tags and the `at manager` activity → after
    `stop()`, `noCounts`, and both tag sources and the `managers` activity are back to null on those rows.
  - `rowParts_DeclineOtherRows` (`it.each`): `managers.foot` on a plain row and on a worker, `managers.project` on a
    plain row and on a manager → the wrapper has no children (`childElementCount` 0) and `style.order` `-2`. Catches
    a part that draws an empty box on a row it does not serve.
  - `section_ClaimsAndParents` (`it.each`): manager, worker with its manager present, worker with its manager absent,
    plain row → `claims` and `parentOf`.
  - `section_ReAddedOnShapeChangeOnly` (`it.each`, each row counts `addSection` calls after the start): a link
    change → 1; an `answersForms` flip → 0; a title change of a row in `sessions.rows` → 0; a row that is neither
    manager nor worker added to `sessions.rows` → 0; the manager's row removed from `sessions.rows` → 1, and the new
    section's `claims` is false for its worker.
  - `tags_FollowTheState` (`it.each`): switch off, switch on, untagged.
  - `atManager_FollowsHeldForms`: key added → the decision-12 activity; list emptied → null.
  - `commands_ResolveTheirRow` (`it.each`): target, caller and focus → target; caller and focus → caller; focus
    only → focus; caller only → caller; none → the log line and no invoke. Breaks if an agent's own run acts on the
    row the user has in focus.
  - `attach_ArgOutcome` (`it.each`): `''` → picker request (title, labels, `selected`); `'none'` → invoke with null;
    `'m1'` → invoke with `m1`; `''` with no other manager → the `No manager to attach to` toast.
  - `refusal_ToastsAndRejects`: invoke rejects `Docs is not a manager` → toast `error` with that text; the run
    rejects.
  - `released_Toasts` (`it.each`): 2 workers → the plural text; 1 → `1 worker`; 0 → no toast.
- `demo-steps.test.ts` (page) — `enter_HoldsTheManagersSection`: enter holds `showOnly('managers')`, the beat
  activates `boss`, dispose releases the hold; missing `boss` → rejects `managers.section: no demo session`.
- `main/start.test.ts` (05's file, rows added) — `demo_PublishedNeverSaved`: entering a registered demo step's stage
  through the harness `demoSteps` with a fake `launchSession` → `managers.state` holds the demo links, the file holds
  none, and `toggleManager` on a demo row rejects `<title> is a demo session`; `attach(<real row>, <demo manager
  id>)` rejects `<demo manager title> is a demo session`; a `sessions.closed` of a demo manager's row emits no
  `released`, leaves the real state and the file as they were, and the slot still holds the demo links; after
  dispose the slot holds the real state.

## Self-test

`src/plugins/managers/main/selftest-script.ts`, `managersSelfTestScript(deps)` with
`deps: { homeDir; files: Pick<Files, 'makeFolder' | 'realPath'>; paths: Paths; chat: Pick<ChatMainExports, 'launch' | 'closeSessionsIn'>; sessions: Pick<SessionsMainExports, 'activate'> }`,
registered by `managersMainPart` as session-stash registers its script.

**Fixture route** (`open`): make the folders `managers-selftest-worker` and `managers-selftest-boss` under the
self-test's real home; `chat.closeSessionsIn` each (an earlier run's rows); `chat.launch` in the worker folder on
profile `work` with message `managers self-test worker`, then in the boss folder with message
`managers self-test boss`; `sessions.activate(<boss id>)`. `shownLine: '[chat] Chat tab shown in managers-selftest-boss'`,
`alsoShown: [/^\[chat\] managers-selftest-boss is idle$/]`. One session per folder, so each row's label is its folder
name. `problems: () => []`.

Group `tag and attach` — why: `Space b m tags the shown session a manager; Alt+Shift+o steps to the other session;
Space b a picks the manager from the list, and the worker draws under it with the manager's foot line.`
1. keys `[' ', 'b', 'm']` → `[managers] manager tagged: managers self-test boss`; alsoExpect
   `/^\[managers\] section: managers 1, workers 0$/`.
2. keys `['<A-S-o>']` → `[sessions] activated managers-selftest-worker` (the Managers section draws first, so the next
   row is the worker).
3. keys `[' ', 'b', 'a']` → `[managers] picker shown: Pick a manager`; screenshot `manager-picker`.
4. keys `['Enter']` → `[managers] worker attached: managers self-test worker → managers self-test boss`; alsoExpect
   `/^\[managers\] section: managers 1, workers 1$/` and `/^\[managers\] foot managers self-test boss: 1 worker/`;
   screenshot `nested-worker`.

Group `fold, answers and untag` — why: `In the Sessions list, za folds the manager over its worker and opens it again;
Space b f turns the manager's answers switch on, and Space b m on the cursor row untags it, toasting the released
worker.`
5. keys `['<A-h>']` → `[sessions] list focused on managers-selftest-worker`.
6. keys `['k']` → `[sessions] list cursor on managers-selftest-boss`.
7. keys `['z', 'a']` → `[sessions] folded managers-selftest-boss`; alsoExpect
   `/\[sessions\] activated managers-selftest-boss/` (the fold hides the worker the focused pane shows, so the
   selection moves to the boss: task 02, ruling C9); screenshot `folded`.
8. keys `['z', 'a']` → `[sessions] unfolded managers-selftest-boss`.
9. keys `[' ', 'b', 'f']` → `[managers] answers forms on: managers self-test boss`; alsoExpect
   `/^\[managers\] tags managers self-test boss: Manager, Answers forms$/`; screenshot `answers-tag`.
10. keys `[' ', 'b', 'm']` → `[managers] manager untagged: managers self-test boss, released 1`; alsoExpect
    `/^\[managers\] toast: Manager "managers self-test boss" ended: 1 worker back in their projects$/` and
    `/^\[managers\] section: managers 0, workers 0$/`.
11. keys `['Escape']` → `[sessions] list left`.

Steps 7 and 8 expect the lines task 02 pins for `sessions.listFold` (Ruling R8), with the row's side bar label.
The `nested-worker` screenshot also shows the plain-row rule of decision 10: no row but the boss draws a foot line,
and no row but the worker draws a project chip.

## Proof

Commit c7e4f370 · proof: diff read: managers page part, foot, layouts, three commands and binds, picker scope, demo steps, self-test; worker fixed 2 test row types; wave 3 typecheck clean; worker ran src/plugins/managers tests (103 pass) · concerns: managers.layout README row has no description; rowParts positive rows depend on the base kit under the fake DOM; long lines hand-wrapped (lint:fix may reformat); docs/features/managers/design.md line 22 still says not built yet (task 10/11)
