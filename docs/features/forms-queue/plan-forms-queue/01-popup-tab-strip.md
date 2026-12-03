# 01 — Popup tab strip, sign-off render

Status: done
Type: Task
Rung: hard · adds `selectForm`, `formAfter` and the `PopupForm.tabs` shape in shared page code, and a new forms layout part with its kit
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Read first: `DESIGN.md` (UI work reads it first, `AGENTS.md` line 18), `docs/keymap.md`, and
`docs/features/session-popups/design.md`. The last one already describes the after-state (Docs written ahead).

Files:
- modify `src/shared/page/session-forms.ts`
- test `src/shared/page/session-forms.test.ts`
- modify `src/shared/page/session-form-popups.ts`
- test `src/shared/page/session-form-popups.test.ts`
- modify `src/plugins/forms/manifest.ts`
- modify `src/plugins/keymap.ts`
- modify `src/plugins/forms/page/forms-commands.ts`
- test `src/plugins/forms/page/forms-commands.test.ts`
- modify `src/plugins/forms/page/form-state.ts`
- modify `src/plugins/forms/page/forms-view.ts`
- modify `src/plugins/forms/page/forms.css`
- modify `src/plugins/forms/page/layout/layout-panes.ts`
- test `src/plugins/forms/page/layout/layout-panes.test.ts`
- modify `src/plugins/forms/page/layout/read-layout.ts`
- modify `src/plugins/forms/page/layout/layout-resolver.ts`
- test `src/plugins/forms/page/layout/layout-resolver.test.ts`
- modify `src/plugins/forms/layouts/layout.d.ts`
- modify `src/plugins/forms/layouts/default/layout.js`
- modify `src/plugins/forms/layouts/default/layout.css`
- modify `src/plugins/primer/page/primer-view.ts`
- modify `src/plugins/audio-picker/page/picker-view.ts`
- modify `src/plugins/forms/main/selftest-script.ts`
- modify `docs/keymap.md`

Consumes: nothing from another task. The tree members it builds on:
- `formOfSession`, `formsOfSession`, `popupFormOf`, `showForm`, `closeForm`, `activateSession`, `keptEdits` in
  `src/shared/page/session-forms.ts`.
- `createSessionFormPopups`, `PopupForm`, `popupStatus`, `showActiveRoot` in `src/shared/page/session-form-popups.ts`.
- The form label `Form from <owner title>` that forms main gives a routed form: `src/plugins/forms/main/start.ts:239`
  and `src/plugins/forms/main/review.ts:496` (`label: (owner) => \`Form from ${ownerTitle(sessions, owner)}\``). It
  reaches the page as `SessionForm.label`.

Produces:
- In `src/shared/page/session-forms.ts`:
  - `SessionForm` gains `picked?: true` — set on the form the user picked in its session's popup.
  - `SessionFormsAction` gains `| { type: 'formSelected'; formId: string }`.
  - `export function selectForm<Form extends SessionForm, FormView extends string>(state: SessionFormsState<Form, FormView>, formId: string, formView: FormView): SessionFormsState<Form, FormView>`
  - `export function formAfter<Form extends SessionForm>(state: SessionFormsState<Form, string>, sessionId: string, step: 1 | -1): Form | null`
  - `popupFormOf` gains a fourth parameter: `popupFormOf(state, sessionId, statusOf, headingOf: (form: Form) => string): PopupForm | null`.
- In `src/shared/page/session-form-popups.ts`:
  - `export interface PopupTab { formId: string; heading: string; sender: string | null; }`
  - `PopupForm` gains `tabs: PopupTab[]` (the popup's forms in popup order, the active one included).
  - `SessionFormPopupsDeps` gains `drawTabs?(sessionId: string, strip: HTMLElement, form: PopupForm): Disposable`
    (`Disposable` from `src/contracts/disposable.ts`).
- In `src/plugins/forms/page/layout/layout-resolver.ts`:
  - `export type LayoutPopupPart = 'tabStrip';`
  - `LayoutPart` gains `| { popup: LayoutPopupPart }`.
- In `src/plugins/forms/page/layout/layout-panes.ts`:
  - `export function drawTabStrip(pick: LayoutPick, parent: HTMLElement, input: TabStripInput, deps: PaneDeps): DrawnPart<DrawnStrip>`
- In `src/plugins/forms/manifest.ts`, three page commands:
  - `selectForm: { label: 'show the form', group: 'view', runsIn: 'page', arg: 'string' }`
  - `nextForm: { label: 'next form in the popup', group: 'view', runsIn: 'page' }`
  - `prevForm: { label: 'previous form in the popup', group: 'view', runsIn: 'page' }`
- In `src/plugins/forms/layouts/layout.d.ts`:
  - `export interface FormTabInput { formId: string; heading: string; sender: string | null; active: boolean; }`
  - `export interface TabStripInput { tabs: FormTabInput[]; }`
  - `export interface TabStripKit extends FormsBaseKit { tab(parent: HTMLElement, tab: FormTabInput): HTMLElement; formEdge(parent: HTMLElement, side: 'start' | 'end'): HTMLElement; }`
  - `Layout` gains `tabStrip?(parent: HTMLElement, input: TabStripInput, kit: TabStripKit): LayoutPane;`
  - `CompleteLayout` gains `tabStrip(parent: HTMLElement, input: TabStripInput, kit: TabStripKit): LayoutPane;` (the
    `default` layout defines it).

## Decisions

**The active form is the one the user picked.** Today a session's active form is its first form in popup order
(`formOfSession`, `session-forms.ts:185-190`). After this task:
- `formOfSession(state, sessionId)` returns the session's form that carries `picked`. When no form of the session
  carries it, it returns the first form of the session in popup order, as today. `popupFormOf`, `sessionPaneView`,
  `closeForm`, `activateSession` and `showForm` read the active form only through `formOfSession`, so they follow.
- `popupFormOf` (`session-forms.ts:203-218`) now takes the active form from `formOfSession`, not from the first entry
  of `formsOfSession`. Its `tabs` lists every form of the session in popup order. `heading` is `headingOf(form)`.
  `sender` is the form's `label` when `form.ownerSessionId !== form.sessionId`, else null. `count` stays the session's
  form count.
- Popup order does not change on a pick. `state.forms` keeps its order; only `picked` moves.
- The pick is view state. It is not saved in `forms.place`. After a page reload, each session's first form in popup
  order is active.

**`selectForm(state, formId, formView)`** sets the active form of the form's session:
- It returns `state` itself when no open form has `formId`, when the form is already its session's active form, or
  when `formId`'s session is the focused session and `state.view` is `'confirm'` (the cancel prompt is up).
- Else it sets `picked: true` on the form and removes `picked` from every other form of that session.
- When the form's session is `state.activeSessionId`, it also sets `activeFormId` to `formId` and `view` to
  `formView`. A review of the form left behind closes: the picked form opens in its form view.
- When the form's session is not focused, `activeFormId` and `view` do not change. The session's popup shows the
  picked form, and `activateSession` makes it active when the session gets focus.
- `formSelected` is added to `LIFECYCLE_ACTIONS` (`session-forms.ts:107-118`), so `isLifecycleAction` routes it to
  `applyLifecycle` and not to `applyOwn`. `applyLifecycle` handles `formSelected` by calling
  `selectForm(state, action.formId, config.formView)`.
- `formSelected` is not in `SENDING_LIFECYCLE_ACTIONS`: while the active form sends, a pick does nothing (the reducer
  guard at `session-forms.ts:164-171` returns `state`).

**`formAfter(state, sessionId, step)`** returns the form after the session's active form in popup order (`step` 1),
or before it (`step` -1). It wraps at both ends. It returns null when the session holds fewer than two forms.

**Changes to the lifecycle helpers:**
- `showForm` (`session-forms.ts:358-385`): a leading form (`leads: true`) also removes `picked` from every form of
  its session, so it becomes the session's active form whether or not the session is focused. A form that is not
  leading changes no `picked`.
- `keptEdits` (`session-forms.ts:403-422`): the form it brings back from `closedUnsaved` drops `picked`.
- `closeForm` (`session-forms.ts:428-452`): no new code. The closed form leaves `state.forms` with its `picked`, so
  `formOfSession` falls back to the first form of the session in popup order, not to the form after the closed one.
  A form that ends while it is not active leaves its tab and changes nothing else.
  `docs/features/session-popups/design.md` § Look says the same (the plan corrected its line).

**The strip lives in the shared popup helper; forms draws it through its layout.**
- `createSessionFormPopups` (`session-form-popups.ts:108-204`) gives each popup element one strip element, a
  `div.session-form-tabs`, as its first child, before every form root. The helper owns the strip's `hidden`: hidden
  while `form.count < 2`. With one form the popup looks as today.
- On each `sync`, for each popup that stays, the helper calls `deps.drawTabs(sessionId, strip, form)` when `tabs` or
  the active `formId` changed since its last call for that popup. It disposes the `Disposable` the last call
  returned before it calls `drawTabs` again. It keeps that `Disposable` on the popup's `FormPopup` entry.
- The helper owns the end of each strip draw: it disposes the popup's last strip draw in `sync` when it disposes
  the popup (`formOf` returns null, `session-form-popups.ts:160-163`), and in `forget`
  (`session-form-popups.ts:185-188`). `FormsView.dispose()` and `forgetSession` add no strip code.
  A deps object without `drawTabs` draws nothing:
  primer and audio picker pass none, so their popups do not change. They pass a `headingOf` to `popupFormOf`: primer
  `src/plugins/primer/page/primer-view.ts:455` and audio picker `src/plugins/audio-picker/page/picker-view.ts:349`,
  each its form's heading or title.
- `popupStatus` (`session-form-popups.ts:220-224`) does not change: the status is the active form's status, then
  `· <n> more` while other forms wait. The hidden bar keeps it.
- `forms-view.ts` passes `drawTabs`. It draws the `tabStrip` part with `drawTabStrip` into the strip, with input
  built from the `PopupForm`: each tab's `active` is `tab.formId === form.formId`. It returns a `Disposable` that
  disposes that draw. It draws the part again on each `drawTabs` call.
- **The strip's layout is a popup-level pick, not a round's pick.** The strip spans several forms, so no round's or
  item's `layout` applies. The pick is `pickLayout({ popup: 'tabStrip' }, layoutChain(null, null, shown.user),
  shown.layouts)`, made in `forms-view.ts` the way `pickConfirmPart` picks the cancel prompt's parts
  (`forms-view.ts:387-397`). `tabStrip` is not a `LayoutPane`: it is not in `PANES` and not in `RoundPicks.panes`.
  `PART_READS` (`layout-resolver.ts:80-92`) gains `tabStrip: (layout) => layout.tabStrip`, and `pickLayout`'s
  non-card branch (`layout-resolver.ts:116-117`) reads `part.popup` beside `part.pane` and `part.dialog`.
- A layout reload does not pass through the helper's change check. So `forms-view.ts` keeps each session's last
  `PopupForm` and the pick its strip drew with. In `setLayouts` (`forms-view.ts:262-270`), when the strip pick is
  not the same pick (`isSamePick`), it disposes each kept strip draw and draws it again from the kept `PopupForm`.
  It drops a session's kept `PopupForm` when the helper disposes that draw.

**The tab strip part and its kit.**
- `tabStrip` is drawn once per popup, above the round views. The `default` layout draws one row: `kit.formEdge(row,
  'start')`, then `kit.tab(row, tab)` for each tab in input order, then `kit.formEdge(row, 'end')`.
- `kit.tab` draws the tab's button with the heading and, when `sender` is not null, the sender after it in the
  secondary text colour. The app owns the tab's click and its active mark (`is-active` on the active tab). A click
  runs `forms.selectForm` with the tab's `formId`. A mousedown on a tab does not take DOM focus, so a click focuses no
  chat box and no forms box (`docs/features/session-popups/design.md` § Keys and focus). A forms box in the form left
  behind is left by the existing `render` check (`forms-view.ts:250-253`).
- `kit.formEdge` is the edge prompt pair, as `itemEdge` (`layout-panes.ts:355-364`) and the rail's unanswered edge
  are: `start` is the `prevForm` anchor then `‹`, `end` is `›` then the `nextForm` anchor. Anchor them in scope
  `forms.forms`, as `itemEdge` does.
- `read-layout.ts` accepts the new optional part, as it accepts `pager`: `FUNCTION_PARTS` (`read-layout.ts:9-19`)
  gains `tabStrip: true` (its type, a record over the keys of `Layout`, requires it).
- The look follows `DESIGN.md` for a tab row. The user signs it off (Done when). Every colour, gap and size comes from
  a token; `npm run lint` runs `check-styles.mts` on the CSS.

**The commands** (in `formsCommandHandlers`, `forms-commands.ts:116-302`):
- `selectForm`: dispatches `{ type: 'formSelected', formId: arg }`. It logs `no form <formId>` when no open form has
  that id.
- `nextForm` and `prevForm`: act on the focused session (`state.activeSessionId`). They take `formAfter(state,
  activeSessionId, 1)` or `-1`. On null they log `no other form in the popup`. Else they dispatch `formSelected` with
  that form's id.
- All three log the pinned select line only when the reducer applied the pick: `formOfSession(store.get(),
  <the form's session>)` is the picked form after the dispatch and was another form before it. A pick the reducer
  refuses (the active form sends, the cancel prompt is up, the form is already active) logs nothing.
- Every handler in this list leaves the DOM focus where it is: it calls no `boxes.focus`.

**Keys (the proposal the sign-off shows).** `docs/keymap.md` § Adding a bind settles each one; the sign-off question
names them so the user can change them:

| Key | Command | Scope | Why |
|---|---|---|---|
| `gt` | `forms.nextForm` | `forms.forms`, `forms.review` | vim's next tab page; Practice binds its own tabs the same way (`src/plugins/keymap.ts:1236`, `practice.nextTab`) |
| `gT` | `forms.prevForm` | `forms.forms`, `forms.review` | vim's previous tab page (`src/plugins/keymap.ts:1237`, `practice.prevTab`) |
| `<A-S-n>` | `forms.nextForm` | `forms.forms`, `forms.review` | `Alt+n` / `Alt+p` are the next and previous thing waiting on the user (forms' unanswered items, `docs/keymap.md` § Layers); Shift is the bigger scope, as `Alt+Shift+o` / `Alt+Shift+i` are beside `Alt+o` / `Alt+i`. A chord fires inside a box too, so it is the route from a box (step 4 of § Adding a bind) |
| `<A-S-p>` | `forms.prevForm` | `forms.forms`, `forms.review` | as above |

- Bind order in `keymap.ts`: the chord first, then the `g` key, for each command, so a key prompt prints the chord
  (`⌥⇧N`, `⌥⇧P`): an anchor prints a command's first bind that is not one of vim's own keys.
- Clash check done on this tree: `keymap.ts` holds no `<A-S-n>`, `<A-S-p>`, `gt` or `gT` in a forms scope or in
  `any`. `gt` beside `gg` in one scope works as in `practice.problem`. `Alt+o` / `Alt+i` stay the session tab keys,
  under an open popup too (`session-popups/design.md` § Keys and focus).
- No bind in `forms.confirm` or `forms.idle`.
- `docs/keymap.md` § Layers: add the form tab keys to the `Alt+o / Alt+i` bullet's neighbour, the `Alt+n / Alt+p`
  sentence (`docs/keymap.md:175-176`): `Alt+Shift+n / Alt+Shift+p` next and previous form in the popup, and `gt` /
  `gT` the same on the page. Add `gt` / `gT` to the Raw key bullet's list of vim keys.

**Self-test.** A new group `form tabs` in `src/plugins/forms/main/selftest-script.ts`, after the group `presenter
route`. Its fixture gives the `presenting` session a round of its own beside the routed round (ask it in `open`, as
`routedAsk` is asked at `selftest-script.ts:1475`). With two forms in that popup the strip shows, so this group places
the `nextForm` and `prevForm` anchors for the end-of-run placement check (`AGENTS.md` § Key hints › Every other bind
has an anchor). Its why: `A popup with two forms shows a tab per form; a click, gt, gT and Alt+Shift+n move the active
form and wrap.` Its steps: step to the presenting row with `stepToSessionRow`; `gt`, `gT`, `<A-S-n>` and a `click` on
the inactive tab, each expecting its pinned select line; one step with `screenshot: 'form-tabs'`. The group `presenter
route`'s expected lines may change because its popup now holds two forms: keep its why true.

**Out of this task.** The forms demo step (`src/plugins/forms/page/demo-steps.ts`) keeps its one sample form, which
shows today's look. The strip shows only with two or more forms.

## Pinned values

- Select line, logged by `selectForm`, `nextForm` and `prevForm` when the active form changed:
  `form <i> of <n>: <heading>` — `<i>` the form's 1-based place in its popup order, `<n>` the popup's form count.
- `no other form in the popup`
- `no form <formId>`
- Strip element class: `session-form-tabs`. Active tab class: `is-active`.
- Self-test screenshot name: `form-tabs` (saved as `.selftest/screenshots/forms-form-tabs.png`).

## Behaviour

GIVEN a focused session s with forms A, B, C in popup order and A active WHEN `forms.nextForm` runs THEN B is active,
`state.forms` keeps the order A, B, C, the view is the form view, and the log shows `form 2 of 3: <B's heading>`.
GIVEN the same session with C active WHEN `forms.nextForm` runs THEN A is active (wrap).
GIVEN the same session with A active WHEN `forms.prevForm` runs THEN C is active (wrap).
GIVEN a focused session with one form WHEN `forms.nextForm` runs THEN nothing changes and the log shows
`no other form in the popup`.
GIVEN B is active and the user reviews it WHEN the user clicks C's tab THEN C is active in the form view.
GIVEN the cancel prompt is up for A WHEN a `formSelected` for B arrives THEN nothing changes.
GIVEN an unfocused session t with forms D, E and D active WHEN `formSelected` for E arrives THEN t's popup shows E,
`activeFormId` does not change, and when t gets focus E is the active form.
GIVEN forms A, B, C in popup order and B picked and active WHEN B ends THEN A, the first form of the session in
popup order, is active (not C).
GIVEN B is active and the active form sends WHEN `forms.nextForm` runs THEN nothing changes and nothing is logged.
GIVEN B is picked and active WHEN A ends THEN B stays active and A's tab goes.
GIVEN B is picked WHEN a leading form L arrives in the session THEN L is first in popup order and active.
GIVEN a session with one form THEN its popup's strip is hidden and its status is the form's status alone.
GIVEN a session with three forms THEN its strip shows three tabs in popup order, the active one marked, and the
status ends `· 2 more`.
GIVEN a routed form whose label is `Form from managers seed worker 1` THEN its tab shows its heading and that label.

## Tests

- Re-read each line a reference below names before you edit it; the numbers are from the plan's base and drift.
- `src/shared/page/session-forms.test.ts`, `the session form queue` table (describe at line 137): add rows — a pick in the focused
  session; a pick in an unfocused session, then `sessionActivated` for it; a pick of the active form (state returned
  as is); a pick while `view` is `'confirm'` (state returned as is); a pick from `'review'` (view becomes the form
  view); a pick while the active form sends (state returned as is); the picked form closing; another form closing
  while one is picked (A, B, C with B picked; B closes; A is active); a leading form arriving over a pick; a
  kept-edits form coming back without `picked`. The rows dispatch through `createSessionFormsReducer`
  (`applyQueue`), so a `formSelected` missing from `LIFECYCLE_ACTIONS` fails them. Each row asserts `activeFormId`,
  `view` and the full form order. Breaks: a pick reorders the popup; a pick is lost on a session switch; a closed
  pick leaves no active form; a leading form waits behind a pick; `formSelected` routed to `applyOwn`.
- `src/shared/page/session-forms.test.ts`, new table `popupFormOf`: rows — an own-session form (its tab's `sender`
  null); a routed form whose `ownerSessionId` differs (its tab's `sender` is its `label`); a picked form that is not
  first (the `PopupForm.formId` is the picked form's id); three forms with a leading form (`tabs` in popup order,
  the leading form first, each `heading` from `headingOf`). Each row asserts the whole `PopupForm`. Breaks: an empty
  or misordered `tabs`; a sender on an own form; the first form drawn after a pick.
- `src/shared/page/session-forms.test.ts`, `sessionPaneView` table (describe at line 59): add a row where the picked form, not
  the first, draws in the form view and the first draws `'idle'`. Breaks: the popup shows the first form after a pick.
- `src/shared/page/session-forms.test.ts`, new table `formAfter`: rows for step 1 and -1 from the first, a middle and
  the last form of a three-form session (wrap both ways), a one-form session (null), and a session whose forms sit
  between another session's forms in `state.forms` (the other session's forms are skipped). Breaks: no wrap, an
  off-by-one at an end, a step into another session's form.
- `src/shared/page/session-form-popups.test.ts`, the table at line 184 (hidden roots and status): add `tabs` to each
  `PopupForm` and add rows — one form (strip hidden, no `drawTabs` call), two forms (strip shown, `drawTabs` called
  once with the tabs in order), a second `sync` with the same tabs and active form (no second `drawTabs` call), a
  pick of another form (one call, and the `Disposable` the first call returned is disposed before it). Breaks: the
  strip shows for one form; a redraw on every sync; a missed redraw on a pick; a leaked earlier draw.
- `src/shared/page/session-form-popups.test.ts`: one test that the `Disposable` `drawTabs` returned is disposed
  once when `sync` disposes the popup (`formOf` returns null), and one that it is disposed once on `forget`.
  Breaks: a strip draw that outlives its popup or a forgotten session and leaks its anchors.
- `src/plugins/forms/page/forms-commands.test.ts`, the command table at line 237: add rows for `nextForm`, `prevForm`
  and `selectForm` with the log line each writes, the one-form case, an unknown form id, and `nextForm` while the
  active form sends (no log line, the active form unchanged). Breaks: a command that dispatches with no other form,
  a missing log line the self-test waits on, a select line logged for a pick the reducer refused.
- `src/plugins/forms/page/layout/layout-panes.test.ts`: one test that `kit.tab` runs `forms.selectForm` with its
  `formId` on click, marks only the active tab `is-active`, and draws the sender text only for a tab whose `sender`
  is not null. Breaks: a tab that runs the wrong form, two marked tabs, a sender drawn on an own form.
- `src/plugins/forms/page/layout/layout-resolver.test.ts`, `pickLayout` describe (line 53): one test that
  `{ popup: 'tabStrip' }` skips a layout without `tabStrip` and picks the next in the chain. Breaks: the strip
  drawn by a layout that does not define it.
- Self-test group `form tabs` (above).

## Done when

1. The code and the tests above are committed, and `npm run typecheck`, `npm run lint` and
   `npm test -- src/shared/page src/plugins/forms src/plugins/primer src/plugins/audio-picker` pass, and
   `npm run selftest -- --plugin forms` passes.
2. The sign-off render is captured with the drive run below and read.
3. `wigley:make` posts the image paths to Work Harness as a `question`. The question asks for sign-off on the look
   and on the four keys in the Keys table, names each key with its reason, and recommends the proposal. It also
   states that when the active form ends, the first form in popup order becomes active. `wigley:make`
   waits for the answer before it starts any wave 2 task. A change the user asks for is made in this task and
   rendered again before wave 2.

**Sign-off render (drive run).** Read `.agents/skills/drive/SKILL.md` through its last line first. Pass `--run <id>`
on every command after `start`. Each round below is a valid `ask_round` round with its own heading; copy a round's
shape from `src/plugins/forms/main/fixtures.ts`.

1. `npm run drive -- start`. Keep the run id.
2. `npm run drive -- do managers.seed '{"owned":1}'`. Keep `manager.hostSessionId` and `workers[0].hostSessionId`.
   The seed selects the manager's row.
3. `npm run drive -- key Space b X` (`chat.stopAll`): the manager's process stops, so the worker's form shows at once
   in the manager's popup and is not held for review (`src/plugins/forms/main/review.ts` `holdsFor` holds only for a
   running presenter).
4. `npm run drive -- do forms.openRound '{"sessionId":"<manager hostSessionId>","round":<round headed Naming decisions>}'`.
5. `npm run drive -- do forms.openRound '{"sessionId":"<worker hostSessionId>","round":<round headed Retry policy>}'`.
   It shows in the manager's popup as `Form from managers seed worker 1`.
6. `npm run drive -- do agent-commands.call '{"sessionId":"<manager hostSessionId>","tool":"run_command","args":{"command":"forms.submit"}}'`.
   `forms.submit` is risky (`src/plugins/forms/manifest.ts:185`), so the run waits on an Allow, which leads the popup.
7. `npm run drive -- screenshot form-tabs`: three tabs, the Allow first and active, then Naming decisions, then Retry
   policy with its sender.
8. `npm run drive -- click '<selector of the Retry policy tab>'`, then `npm run drive -- screenshot form-tabs-routed`:
   the routed form active.
9. Answer the Allow with Deny, so `forms.submit` never runs. Then `npm run drive -- quit`.

Read both PNGs (`.drive/<run id>/screenshots/form-tabs.png`, `form-tabs-routed.png`) against `DESIGN.md`. These two
paths go in the sign-off question. When a step fails as written (step 3 is the likeliest), change only that step to
reach the same three forms, and record the change in the Proof. Live checks of the finished feature are in task 09.

Changelog: Added — A session popup that holds several forms shows a tab per form in its header, with the form's
heading and, for a form from another session, its sender; click a tab, or press `gt` / `gT` or `Alt+Shift+n` /
`Alt+Shift+p`, to move between the forms.

Commit: one commit for the group.

## Proof

Commit 1338cef6 bded57bd 748156d8 b71e418d · proof: diff read; typecheck, lint, 2933 tests; selftest form-tabs group clean under caffeinate; drive renders at the live 2292x1329 window, signed off by the user (tabs, look, four keys); drive steps: Allow call by row id, a wide window for the third-tab click · concerns: possible anchor leak in FormsView.dispose; first scroll lost if the strip draws detached; min-width live check of the scroll rides wave 2's drive run
