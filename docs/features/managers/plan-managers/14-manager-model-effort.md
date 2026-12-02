# 14 — Manager model and effort

Status: done
Type: Task
Rung: deep · it sets another plugin's per-session controls across a running, a working and a resting process, and
adds a chat path that writes a saved pick to a resting row
Wave: 5 · Depends on: 07 (the `manifest.ts`, `main/start.ts` and README row it edits), 13 (the `manifest.ts`,
      `main/start.ts` and `chat.turnFinished` listener it edits)
Plan: [plan.md](plan.md)

Pattern: chat's picker path — `openChoices` in `src/plugins/chat/page/chat-commands.ts` (a pick calls the channel's
`setControl`), the channel handler in `src/plugins/chat/main/start.ts`, and `setControl` in
`src/plugins/chat/main/chat-sessions.ts` (`pendingPicks`, `confirmPicks`, `confirmedPicks`, `controlValuesOf`). Read
those members and `src/plugins/claude-code/main/claude-code-harness.ts`'s `setControl` before you start.

Files:     modify `src/plugins/chat/contract.ts` · modify `src/plugins/chat/main/chat-sessions.ts` ·
           modify `src/plugins/chat/main/start.ts` · test `src/plugins/chat/main/chat-sessions.test.ts` ·
           create `src/plugins/managers/main/manager-controls.ts` · test `src/plugins/managers/main/manager-controls.test.ts` ·
           modify `src/plugins/managers/manifest.ts` · modify `src/plugins/managers/main/start.ts` ·
           test `src/plugins/managers/main/start.test.ts` · modify `README.md` · modify `CHANGELOG.md`
Consumes:  ← 05: `ManagersState`, the `toggleManager` channel handler and its change chain (05's decisions 5, 6 and 12),
           the title rule (05's decision 9)
           ← 07: the `managers` manifest with `settings: { layout: 'default' }`, the demo refusal (07's decision 19),
           the README settings row `managers` | `managers.layout`
           ← 13: the `api.events.on('chat.turnFinished', …)` listener in `main/start.ts`
           From the tree: `ChatSessions.setControl` (`src/plugins/chat/main/chat-sessions.ts`); `chatControlsSlot:
           KeyedSlotKey<SessionControl[], 'main', 'chat'>` and `chatSessionSlot` (`ChatSessionInfo.running`,
           `ChatSessionInfo.activity`) (`src/plugins/chat/contract.ts`); `SessionControl`, `CONTROL_ROLES`
           (`src/contracts/agent.ts`); `KeyedSlotReader` (`src/contracts/state.ts`); `MainApi.settings()`
           (`src/contracts/plugin.ts`); `errorText` (`src/shared/error-text.ts`); `PluginLog` (`src/contracts/log.ts`)
Produces:  in `src/plugins/chat/contract.ts`:
           `ChatMainExports.pickControl(sessionId: string, controlId: string, value: string): void`
           in `src/plugins/managers/manifest.ts`: settings `managers.model` (default `'fable'`) and
           `managers.effort` (default `'medium'`)
           in `src/plugins/managers/main/manager-controls.ts`:
           `function createManagerControls(deps: ManagerControlsDeps): { tagged(rowId: string): void;
             finished(event: { sessionId: string; how: 'idle' | 'rested' }): void; controlsChanged(rowId: string): void }`
Decisions: see § Decisions below.
Tests:     see § Tests below.
Self-test: none. The task adds no key and no screen; task 12's real-Claude run checks the pickers.
Done when: compiles (`npm run typecheck`), `npm run lint` passes, the tests above pass, and the README coverage test
           (`scripts/readme-coverage.test.mts`) passes
Commit:    one commit for the group

## Decisions

### The rule (design.md § Model and effort; the user's rule)

1. Tagging a session a manager, running or not, sets its model and effort controls to the settings `managers.model`
   and `managers.effort`, as the user's own pick in the chat picker does. Only the tag action applies them: the
   `toggleManager` channel call whose outcome is `changed` and leaves `rowId` a key of the real state's `managers`.
   Nothing else applies them: not the load of `managers.json` at start, not the prune after restore, not a launch
   link, not `attach`, not `toggleAnswers`, and not the demo state (07's demo rows are refused before the reducer
   runs). So a relaunch never puts the defaults back over the user's later pick.
2. Untagging leaves the controls as they are. Workers start on the ordinary default: this task changes no launch.
3. The user changes a manager's model or effort later with the normal pickers. The row keeps them: chat keeps each
   confirmed pick in the row's `confirmedPicks`, saves it with the row in `open-sessions.json`
   (`SavedSession.confirmedPicks`), and every later process start passes it (`controlValuesOf`). This task adds no
   store of its own.
3a. **The `fable` default** (cold read, gap 2): `fable` is a value of the model control a Claude process starts with
   (`MODEL_CHOICES` in `src/plugins/claude-code/main/claude-controls.ts`), but the process's `initialize` answer
   replaces the model choices with its `models` values (`modelChoicesOf` in
   `src/plugins/claude-code/main/session-fold.ts`). No plan-time run read those values. When they hold no `fable`,
   the line `model left as it is on <title>: no choice fable` is the expected outcome, not a defect: the effort is
   still set, and task 12 step 20 writes the Model picker's values in its Proof. The user then sets `managers.model`
   to one of them; a change of the manifest default goes to the user as a question, with those values.

### Settings (modify `src/plugins/managers/manifest.ts`)

4. `settings` gains `model: 'fable'` and `effort: 'medium'` beside 07's `layout`. Both are plain strings,
   so they take the `string` control kind and need no `settingControls` entry. `settingInfo`, verbatim:
   - `model`: label `Manager model`, description `The model a session takes when it is tagged a manager: a value of
     its harness's model picker. Empty, the tag leaves the model as it is.`
   - `effort`: label `Manager effort`, description `The effort a session takes when it is tagged a manager: a value
     of its harness's effort picker. Empty, the tag leaves the effort as it is.`
   The main part reads `api.settings()` at each apply, never a copy, so a settings edit applies to the next tag.
   The manifest comment gains one sentence: a tag sets the session's model and effort from these settings.

### Chat: a pick for a running or a resting row (modify chat)

5. **Why a new export** (drafter, from the tree): the picker's path is the page channel's `setControl`
   (`ChatChannel.invoke.setControl`, `src/plugins/chat/contract.ts`), which another plugin's main part cannot call;
   `ChatMainExports` has no control member; and `ChatSessions.setControl` throws `session <id> has no running
   process` for a resting row. The design sets the controls of a session that is not running too, so chat gets one
   main export that covers both.
6. `ChatMainExports.pickControl(sessionId: string, controlId: string, value: string): void`. The contract comment,
   verbatim:
   `// Sets a control of a session chat holds as the user's pick in the chat picker does. A row whose process runs:
   // as the channel's setControl, its throws included, and the pick is the user's once a controls report holds it.
   // A row with no running process: sets the control's value in chat.controls and keeps the value as a confirmed
   // pick (a permissionMode control keeps only its value), saves the row, and the next process start passes it.
   // Throws for a session chat does not hold, a row waiting on its harness, a row still attaching, a control id
   // chat.controls does not hold for the row, and a value that is no choice of that control.`
7. `ChatSessions.pickControl(sessionId, controlId, value): void` in `src/plugins/chat/main/chat-sessions.ts`, beside
   `setControl` in the `ChatSessions` interface and in the returned object:
   - Session not held (`held.get(sessionId)` is undefined): throw `session <sessionId> is not held`. (`setControl`
     throws `has no running process` for this case; that text does not fit a resting row.) Else call
     `refuseWhileWaiting(session)` first, as `setControl` does.
   - Running (`session.slots.info().running`): call `setControl(sessionId, controlId, value)` (its attaching throw
     and the harness's own throws pass through unchanged).
   - Not running: find the control in `session.slots.controls()` by `id`; none → throw
     `session <sessionId> has no control <controlId>`; `value` not among its `choices` values → throw
     `control <controlId> has no choice <value>`. Else `session.slots.setControls(<the list with that control's
     value set to value>)`; unless the control's `role` is `CONTROL_ROLES.permissionMode`,
     `session.confirmedPicks.set(controlId, value)`; then `save()`. This is the shape `openingControlsOf` gives a
     launch's values, so `controlValuesOf` passes the value at the next `startProcess`.
8. `src/plugins/chat/main/start.ts`: the `exports` object gains
   `pickControl: (sessionId, controlId, value) => chat.pickControl(sessionId, controlId, value)`. The channel's
   `setControl` handler and the page picker do not change: a pick from the picker on a resting row still toasts the
   refusal (existing behaviour, kept; widening it is out of scope).

### How a running session takes it (read from the tree)

9. A picker change reaches a running process this way today: `ChatSessions.setControl` calls the process's
   `setControl`, then keeps the value in `pendingPicks`; Claude Code's `setControl`
   (`claude-code-harness.ts`) writes a model or effort change to the process as an app command, so the next turn
   runs on it, and it throws `The agent is working; change <label> when the turn ends` while a turn runs. The
   process's next controls report moves the pick to `confirmedPicks` (`confirmPicks`), which the row saves.
10. **A working session** (drafter, from point 9: a set during a turn throws): when the row's `chat.session` has
    `running: true` and `activity` other than `'idle'`, the apply waits. The row joins a waiting set, and the log
    holds `model and effort wait for the turn to end on <title>`. On that row's next `chat.turnFinished` (either
    `how`), the apply runs once with the settings as they are then, when the row is still a manager; else the row
    leaves the set with no line. `how: 'rested'` reaches the resting branch of decision 7. So an agent that tags
    itself through `run_command` mid-turn gets its model and effort when that turn ends.

### The apply (`main/manager-controls.ts`)

11. Exports:
    ```ts
    export interface ManagerControlsDeps {
      settings(): { model: string; effort: string };
      isManager(rowId: string): boolean; // the real state
      chat: Pick<ChatMainExports, 'pickControl'>;
      chatSessions: KeyedSlotReader<ChatSessionInfo>;
      controls: KeyedSlotReader<SessionControl[]>;
      title(rowId: string): string;
      log: PluginLog;
    }
    export function createManagerControls(deps: ManagerControlsDeps): {
      tagged(rowId: string): void;
      finished(event: { sessionId: string; how: 'idle' | 'rested' }): void;
      controlsChanged(rowId: string): void;
    };
    ```
12. `tagged(rowId)`: when `chatSessions.get(rowId)` has `running: true` and `activity !== 'idle'`, wait (decision 10).
    Else apply now. `finished(event)`: when `event.sessionId` is in the waiting set, remove it, then apply when
    `isManager(event.sessionId)`; any other row: nothing. `controlsChanged(rowId)`: decision 13a.
13. **Apply**, for the roles in this order: `CONTROL_ROLES.model` with `settings().model`, then
    `CONTROL_ROLES.effort` with `settings().effort` (model first: a model change can change which effort values
    hold). First, the row with no controls yet: when chat holds the row (`chatSessions.get(rowId) !== undefined`) and
    `controls.get(rowId) ?? []` is empty, the apply keeps the row pending (decision 13a) and sets nothing. For each
    role:
    - The setting is `''`: skip it, log nothing.
    - Pick the control by role, never by id: the first control in `controls.get(rowId) ?? []` whose `role` equals the
      role. None (a harness that reported controls with no control of that role, or a row chat does not hold, such
      as a connected terminal row): log `<role> left as it is on <title>: no <role> control`.
    - The control's `choices` hold no `value` equal to the setting: log
      `<role> left as it is on <title>: no choice <setting>`. Match the value exactly; do not map an alias.
    - Else call `chat.pickControl(rowId, control.id, <setting>)`. It returns: log `set <role> to <setting> on
      <title>`. It throws an error whose `errorText` ends with ` is still attaching` (chat's text
      `session <id> is still attaching`, `chat-sessions.ts`): keep the row pending (decision 13a), log no `not set`
      line, and stop this apply (the next role would throw the same). Any other throw: log `<role> not set on
      <title>: <errorText(error)>`; do not rethrow, so the tag stands.
    `<role>` is the role string (`model`, `effort`). `<title>` is `title(rowId)`.
13a. **Pending picks** (ruling C1; from the tree: a row opens with `controls: []` when its launch carries no values
    (`openingControlsOf` in `chat-sessions.ts`), a row resumed from the host opens with `controls: []`, and the
    controls fill only when a process reports them; a row still attaching makes `pickControl` throw). A row kept
    pending joins a pending set, and the log holds `model and effort wait for the controls of <title>; a relaunch
    before they come drops them`, once per tag.
    - `controlsChanged(rowId)` runs on each `chat.controls` change. A row not in the pending set: nothing. A pending
      row whose `controls.get(rowId)` is undefined (chat no longer holds it): it leaves the set, with no line. A
      pending row whose list is empty: it stays. Else it leaves the set, and when `isManager(rowId)` the tag's
      flow runs again (decision 12: a working row waits for its turn to end, else the apply runs now); a row that is
      no longer a manager leaves with no line.
    - So the pending pick applies once, then is dropped. A user pick before then cancels nothing: it cannot happen,
      since the row has no control to pick until the report comes, and the pending pick applies on that report.
    - The pending set lives in memory only. A relaunch before the row's first start drops it, as the log line says;
      the restore never applies the settings (decision 1).
    - A first start runs a turn: its controls report comes while the row is `working`, so the pick waits for that
      turn to end (decision 10). Claude refuses a model change mid-turn.
14. **Wiring** in `main/start.ts`:
    - Build one `createManagerControls` at start with `settings: () => ({ model: api.settings().model, effort:
      api.settings().effort })`, `isManager: (rowId) => rowId in <real state>.managers`, `chat` (the chat
      dependency), `chatSessions` and `controls` from `chatSessionSlot` and `chatControlsSlot` (`chat` is in
      `dependsOn.main`, so no `reads` entry), the title rule of 05's decision 9 and the part's log.
    - In the `toggleManager` channel handler, after 05's decision-6 steps for a `changed` outcome, call
      `controls.tagged(rowId)` when `rowId` is a key of the new real state's `managers`. A `same` or refused outcome
      and an untag call nothing.
    - In 13's `chat.turnFinished` listener, call `controls.finished(event)` beside `reports.finished(event)`.
    - Hear `chat.controls` through the slot reader's `on((key) => controls.controlsChanged(key))`, and dispose that
      subscription in the part's stop, beside 05's `isStopped` (ruling C11: nothing applies after the stop).

### README and changelog (plan decision "Changelog and README per task", Ruling R3)

15. `README.md` § Settings: the table row `managers` that task 07 added lists `managers.layout`; append
    `, `managers.model`, `managers.effort`` to its cell, padded to the table's width as its neighbours are.
16. `CHANGELOG.md`, under `## Unreleased` › `### Added` (wave 1's tasks 01, 02 and 03 add the heading), this line, verbatim:
    ``- Tagging a session a manager sets its model and effort from the `managers.model` and `managers.effort` settings (`fable` and `medium` by default); the normal pickers change them per manager after that.``
    Task 10 does not repeat it.

## Behaviours

GIVEN a resting row whose controls hold `model` (choices `a`, `b`) WHEN `pickControl(row, 'model', 'b')` THEN `chat.controls` shows `b`, the saved row holds `confirmedPicks.model: 'b'`, and the next start passes `model: 'b'`
GIVEN a resting row WHEN `pickControl` names a control it lacks, or a value no choice holds THEN it throws the pinned text and nothing changes
GIVEN a running idle row WHEN `pickControl(row, 'effort', 'high')` THEN the process got `setControl('effort', 'high')`, as the channel's `setControl` does
GIVEN an idle running row WHEN it is tagged THEN `pickControl` ran for its model control with `fable`, then for its effort control with `medium`
GIVEN a resting row whose controls hold both roles WHEN it is tagged THEN the same two calls ran
GIVEN a row chat holds whose controls are `[]` (never started, or resumed from the host) WHEN it is tagged THEN no call ran and the log holds `model and effort wait for the controls of <title>; a relaunch before they come drops them`; when its controls first hold the roles and it is idle, the two calls run once
GIVEN a pending row WHEN its controls come while its first turn runs THEN no call runs until that turn's `chat.turnFinished`, then the two calls run
GIVEN `pickControl` throws `session <id> is still attaching` WHEN the row is tagged THEN no `not set` line is logged, no effort call runs, and the two calls run on the row's next controls change
GIVEN a pending row untagged WHEN its controls come THEN no call runs
GIVEN a working row WHEN it is tagged THEN no call ran and the log holds `model and effort wait for the turn to end on <title>`; on its `chat.turnFinished` the two calls run
GIVEN a working row tagged, then untagged WHEN its turn finishes THEN no call runs
GIVEN a harness whose controls hold no `effort` role WHEN the row is tagged THEN the model is set and the log holds `effort left as it is on <title>: no effort control`
GIVEN a model control with no choice `fable` WHEN the row is tagged THEN the model is not set and the log holds `model left as it is on <title>: no choice fable`
GIVEN `pickControl` throws WHEN the row is tagged THEN the log holds `<role> not set on <title>: <reason>` and the tag stands
GIVEN a saved manager in `managers.json` WHEN the app starts and restores THEN no `pickControl` runs
GIVEN a manager WHEN it is untagged THEN no `pickControl` runs
GIVEN `managers.model` set to `''` WHEN a row is tagged THEN only effort is set, and no model line is logged

## Tests

- `src/plugins/chat/main/chat-sessions.test.ts` — `pickControl_RunningOrResting` (`it.each`), beside the
  `setControl_…` tests, built as `restart_StartCarriesHeldModeAndConfirmedPicks` builds its row. Catches a pick on a
  resting row that the next start drops, or a running row's pick that skips the process. Rows: resting row,
  `model` → `b`: `chat.controls` value `b`, the saved record's `confirmedPicks` `{ model: 'b' }`, the next process
  start's controls hold `model: 'b'`; resting row, a `permissionMode` control → its value set and no
  `confirmedPicks` entry; resting row, unknown control → throws `session <id> has no control x`; resting row, value
  `z` → throws `control model has no choice z`; running idle row → the fake process's calls hold
  `{ method: 'setControl', id: 'effort', value: 'high' }`; unknown session → throws `session row-x is not held`.
- `src/plugins/managers/main/manager-controls.test.ts` — over fakes of every dep (controls of roles `model` with
  choices `fable`, `opus` and `effort` with choices `low`, `medium`; title `row-m → 'Boss'`):
  - `tagged_SetsByRoleOrLogs` (`it.each`; rows: state → `pickControl` calls, log). Catches a control picked by id, a
    value set that the harness lacks, or a throw that undoes the tag. Rows: resting → `[['row-m', 'model',
    'fable'], ['row-m', 'effort', 'medium']]`, `['set model to fable on Boss', 'set effort to
    medium on Boss']`; running idle → the same; controls with ids `m` and `e` carrying the roles → calls name `m`
    and `e`; no effort role → the model call only, `effort left as it is on Boss: no effort control`; model choices
    `opus` only → the effort call only, `model left as it is on Boss: no choice fable`; `pickControl`
    throws `refused` for the model → the effort call still runs, `model not set on Boss: refused`; model setting
    `''` → the effort call only, no model line; a row chat does not hold (`chatSessions.get` undefined) and no
    controls → no call, two `no … control` lines.
  - `tagged_NoControlsYet_PicksWhenTheyCome` (`it.each`; ruling C1). Catches a tag on a never-started, resumed or
    attaching row that is lost, or a pending pick that applies twice. Each row tags `row-m`, then changes the fake
    `controls` for `row-m` and calls `controlsChanged('row-m')`. Rows: resting, `controls` `[]` → no call at tag, the
    line `model and effort wait for the controls of Boss; a relaunch before they come drops them`, then controls with
    both roles and the row idle → the two calls; the same, but a second `controlsChanged` → no new call; controls
    come while `chat.session` is `working` → no call and the line `model and effort wait for the turn to end on
    Boss`, then `finished` idle → the two calls; `pickControl` throws `session row-m is still attaching` at tag →
    one model call, no effort call, the pending line and no `not set` line, then `controlsChanged` → two more calls;
    untagged (`isManager` false) before the controls come → no call after `controlsChanged`; controls stay `[]` on
    `controlsChanged` → no call, still pending; `controls.get` undefined on `controlsChanged` → no call, and a later
    `controlsChanged` with both roles → no call.
  - `tagged_WorkingWaitsForTheTurn` (`it.each`). Catches a set sent mid-turn, which Claude refuses. Rows: working,
    then `finished` idle while a manager → no call at tag, the line `model and effort wait for the turn to end on
    Boss`, the two calls after `finished`; working, then `finished` rested → the two calls; working, untagged
    (`isManager` false), then `finished` → no call; a second `finished` → no new call.
- `src/plugins/managers/main/start.test.ts` (05's file, rows added) — `tag_AppliesModelAndEffortOnlyOnTheTag`
  (`it.each`), with the fake chat recording `pickControl` and `chat.controls` holding both roles for the rows.
  Catches a restart that puts the defaults back over the user's pick. Rows: `toggleManager` invoke on a plain row →
  two calls; `toggleManager` on a manager (untag) → none; a `managers.json` naming a manager, then `restored()`
  resolves → none; `attach` and `toggleAnswers` → none; settings `{ model: 'opus', effort: 'low' }` → the calls carry
  them; `toggleManager` on a row whose `chat.controls` is `[]`, then `chat.controls` publishes both roles for it →
  no call at the tag, two calls after the publish (the slot subscription is wired); the same, with the part stopped
  before the publish → no call.

## Proof

Commit 6be57eff · proof: diff read: pickControl in chat contract, chat-sessions and start; createManagerControls wired to the tag, turnFinished and chat.controls; typecheck clean; managers and chat tests 2849 pass · concerns: AGENTS.md chat exports line lacks pickControl (task 10); long lines for lint:fix; flush timing assumptions in pickControl and restart tests; finished applies without re-checking activity (decision 12 as written); also fixed task 01's saved-session test that skipped restore
