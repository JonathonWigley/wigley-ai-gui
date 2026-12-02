# 04 — Form popups queue per session

Status: done
Type: Task
Rung: hard · changes the shared page form lifecycle three plugins use, and the audio picker's read key
Wave: 3 · Depends on: 03, 06 (06 also edits `src/plugins/forms/contract.ts`; this task builds on its version)
Plan: [plan.md](plan.md)

Files:     modify `src/shared/page/session-forms.ts` · modify `src/shared/page/session-form-popups.ts` ·
           modify `src/plugins/forms/contract.ts` · modify `src/plugins/forms/page/presented-round.ts` ·
           modify `src/plugins/forms/page/round-draft.ts` · modify `src/plugins/forms/page/forms-events.ts` ·
           modify `src/plugins/forms/page/forms-view.ts` · modify `src/plugins/forms/page/boxes.ts` ·
           modify `src/plugins/forms/page/test-rounds.ts` ·
           modify `src/plugins/primer/page/primer-state.ts` · modify `src/plugins/primer/page/primer-events.ts` ·
           modify `src/plugins/primer/page/primer-view.ts` · modify `src/plugins/primer/page/boxes.ts` ·
           modify `src/plugins/audio-picker/page/picker-state.ts` · modify `src/plugins/audio-picker/page/start.ts` ·
           modify `src/plugins/audio-picker/page/picker-view.ts` · modify `src/plugins/audio-picker/page/picker-audio.ts` ·
           modify `src/plugins/audio-picker/main/audio-reads.ts` · modify `src/plugins/audio-picker/contract.ts` ·
           test `src/shared/page/session-forms.test.ts` · test `src/shared/page/session-form-popups.test.ts` ·
           test `src/plugins/forms/page/forms-view.test.ts` · test `src/plugins/audio-picker/main/audio-reads.test.ts`
Consumes:  `PresentedAgentForm<Form, Body>.ownerSessionId: string` ← 03 (`src/contracts/agent-forms.ts`)
Produces:  in `src/shared/page/session-forms.ts`:
           - `SessionForm.ownerSessionId: string`
           - `formsOfSession<Form extends SessionForm>(state: SessionFormsState<Form, string>, sessionId: string): Form[]`
           - `ownersShownElsewhere<Form extends SessionForm>(state: SessionFormsState<Form, string>): ReadonlySet<string>`
           - `sessionPaneView<FormView extends string>(state: SessionFormsState<SessionForm, FormView>, formId: string,
             formView: FormView): FormView | 'review' | 'idle'` (its second parameter changes from a session id)
           in `src/shared/page/session-form-popups.ts`:
           - `interface PopupForm { formId: string; status: string; count: number }`
           - `SessionFormPopups.mount(sessionId: string, formId: string, root: HTMLElement, restored: boolean): void`
           - `SessionFormPopups.sync(formOf: (sessionId: string) => PopupForm | null, ownersElsewhere: ReadonlySet<string>): void`
           in `src/plugins/forms/contract.ts`:
           - `PresentedRound.ownerSessionId: string`; `OpenRound.ownerSessionId: string`
           in `src/plugins/audio-picker/contract.ts`:
           - `AudioPickerChannel.invoke.readAudio(formId: string, at: AudioPosition): Promise<Uint8Array | null>`
Decisions:
- `ownerSessionId` is copied from the presented form at each boundary: `presentedRoundOf`, `restoreRound`,
  `openRoundOf`, `restorePrimer`, `presentedOf` (primer), `restorePicker` and `activePicker` (audio picker). The two
  page builders that task 03 left on the state's `sessionId` (`presentedOf`, `activePicker`) now use the state's
  `ownerSessionId`. `SessionForm.ownerSessionId`'s comment: "The session that opened the form; the close rules key
  on it." The popup mounts by `sessionId` (plan decision).
- `FormsPageEvents.roundFinished.sessionId` and `OpenConfirm.sessionId` do not change in this task (drafter: no
  reader outside forms, and the confirm slot is main's, task 06's ground).
- Order (plan checklist): this task runs after 06, since both edit `src/plugins/forms/contract.ts`. Add
  `ownerSessionId` to `PresentedRound` and `OpenRound` in the file as 06 left it; 06's `HeldRound` and
  `formsHeldSlot` stay as they are.
- The popup status `<status> · <n> more` is a plan decision (Ruling R7); task 09 shows it to the user.
- The queue (plan decision; the reducer already keeps `forms` in show order, so the first match is the oldest):
  - `formOfSession` returns the session's active form, its oldest open form. Its comment drops "main keeps one open
    form per session" and says the oldest open form is the session's active one.
  - `formsOfSession` returns the session's open forms by `sessionId`, oldest first.
  - `showForm`: a form for the focused session becomes active only when that session has no other open form. A form
    already active is never replaced.
  - `closeForm`: when the active form closes, the focused session's next open form (oldest first) becomes active in
    the reducer's `formView`. With none left, the state goes `activeFormId: null`, `view: 'idle'` as today. So
    `closeForm` takes `formView`, as `showForm` and `activateSession` do.
  - `activateSession` keeps picking `formOfSession`.
  - `sessionPaneView(state, formId, formView)` returns `'idle'` for a form that is not its session's active form
    (`formOfSession(state, form.sessionId)`), and else what it returns today. Callers pass the form's id:
    `forms-view.ts`, forms' `boxes.ts`, `primer-view.ts`, primer's `boxes.ts`. So a waiting form has no boxes in view.
- Close rules look at the forms a session owns (plan decision):
  - `formClosesAtOnce(store, sessionId)`: true when the session owns at least one open form and none it owns is
    sending.
  - `mayCloseSessionForm(deps, sessionId)`: false when a form the session owns is sending. It logs and toasts the
    first such form in show order with today's texts: log `session close kept: ${label} is sending`, toast
    `Sending ${label}'s ${noun}…` (`info`). Else true.
  - Their only callers are the popup views' `closesAtOnce` and `beforeClose` (`src/plugins/forms/page/start.ts`, the
    primer and audio picker `start.ts`), which ask about the popup's own session. An owner whose form shows in
    another session's popup has no popup, so the page never asks about it. The owner-keyed test rows pin the
    helpers' contract only; main's close guard (`refusal` and `cancelHold`, task 03) is what keeps the owner's row.
  - A presenting session may close while a form its popup shows is sending (Ruling C4): it owns none of them, so
    `mayCloseSessionForm` of that session is true. Main then moves the form to its owner's popup (task 03's route
    change), and the finish already sent reaches the moved form by its `formId`.
- A form main closes and shows again under the same `formId` keeps the page's unsaved edits (Ruling C5; task 03's
  route change sends `formClosed` with `byFinish: false`, then `formShown` of the same form in another session, in
  that order):
  - `SessionFormsState` gains `closedUnsaved: Form[]`: the forms a `formClosed` action removed whose `saveState`
    (`src/shared/page/autosave.ts`) was not `'saved'`, since the last `formShown`. `emptySessionForms` sets `[]`;
    each state literal in a test that typecheck names gets `closedUnsaved: []`.
  - `formShown` of a `formId` that `closedUnsaved` holds adds `{ ...carried, sessionId, ownerSessionId, label,
    sending: null }`, with `sessionId`, `ownerSessionId` and `label` from the restored shown form; every other
    field (the body and the save revisions) is the carried form's. Every `formShown` then sets `closedUnsaved` to
    `[]`, so a form closed for good is dropped at the next show.
  - The carried form's revision is above its saved revision, so the autosave schedules a save of it, and main's
    `draft` handler writes it into the moved form. So the moved form opens with the user's latest edits.
  - A form closed by its finish (`byFinish: true`) is sent already; a carried form closed for good and shown again
    by a collect (same `formId`) keeps the edits the user never saved, which the save then writes.
- `ownersShownElsewhere(state)`: the `ownerSessionId` of each open form whose `sessionId` differs from it.
- The popup helper (`createSessionFormPopups`):
  - `mount(sessionId, formId, root, restored)` appends `root` to the session's popup, adding the popup first when
    it has none, and keeps `root` under `formId`. A new form that is not `restored` opens the popup, as today, also
    when it waits behind the active form.
  - The helper owns each mounted root's `hidden`. `sync` sets `root.hidden` to `formId !== formOf(sessionId).formId`
    for each root the popup keeps. It drops a kept root whose `parentNode` is no longer the popup element (the view
    removed it). Views never set their root's `hidden`.
  - Status text: `formOf(sessionId).status` when `count` is 1, else `${status} · ${count - 1} more` (for example
    `Naming decisions 0/2 · 2 more`). The hidden bar entry (`setStatus`) and the `statusPart` tooltip both read it
    (drafter's choice over `Form 1 of 3`: the active form is always the oldest, so it would always read "1 of").
  - `formOf` returning `null` disposes the popup, as today.
  - Row activity: `formShown(sessionId, true)` goes to each session whose popup holds a form, and to each id in
    `ownersElsewhere`; `formShown(sessionId, false)` goes to each session that had it and has neither now. The
    helper diffs the union against the set it last called `true` for, so a session that is both gets one call. New
    `true` calls go first, popup sessions in popup order, then owners in set order; then the `false` calls. The
    `formShown` dep's comment says it is whether the session's row shows a form needs the user.
- Each view's render calls `popups.sync` with `{ formId, status, count }` from `formOfSession` and `formsOfSession`
  (status as today: forms `sessionTitle(round)`, primer `sessionTitle(primer)`, audio picker `statusOf(picker)`)
  and `ownersShownElsewhere(state)`. Each view's mount passes the form's id. So the owner's row gets `needs you` from
  the page while its form shows in another session (plan decision: the page knows it from `ownerSessionId`).
- The audio picker reads sound bytes by form id, not session id: a popup can now hold two pickers, and
  `createAudioReads.readAudio` returns the session's first picker (drafter, from `audio-reads.ts`). `readAudio`
  looks the picker up by `formId` in its open map and names the form id in its error text: `The audio picker
  ${formId} lists no moment …` (the rest of the sentence as today). `PickerAudioDeps.readAudio(formId, at)`; the
  load passes its picker's `formId`; `start.ts` invokes `'readAudio'` with it. `PickerLoad.sessionId` and
  `CurrentPlay.sessionId` stay: `isShown(sessionId)` still asks about the popup's session.
- `test-rounds.ts` `presentedRound` gets `ownerSessionId: \`${roundId}-session\``. `session-forms.test.ts`'s `form`
  fixture gets `ownerSessionId` equal to its `sessionId`.

GIVEN a focused session with an active form WHEN a second form for it is shown THEN the first stays active and the second waits
GIVEN two forms in the focused session WHEN the active one closes THEN the other becomes active in the form view
GIVEN two forms in the focused session WHEN the waiting one closes THEN the active one stays
GIVEN the last form of the focused session WHEN it closes THEN the state goes idle
GIVEN two forms in a session WHEN the session is activated THEN its oldest form is active
GIVEN a waiting form WHEN `sessionPaneView` is asked for it THEN it is `'idle'`
GIVEN a form shown in `s` and owned by `w` WHEN the close rules ask about `s` and `w` THEN only `w` is held by it
GIVEN a form with unsaved edits WHEN main closes it and shows it again in another session THEN it keeps the edits and moves to that session
GIVEN forms shown in their owner's popup and in another session's popup WHEN `ownersShownElsewhere` runs THEN it holds only the other session's owner
GIVEN two forms mounted in one popup WHEN `sync` runs THEN only the active form's root shows and the status reads `… · 1 more`
GIVEN an owner set WHEN `sync` runs THEN the owners' rows get needs you, and lose it once they leave the set
GIVEN a round shown in another session's popup WHEN the forms view renders THEN both rows show needs you, and the owner's clears when the round closes
GIVEN two pickers open WHEN the page reads a file of the second THEN main reads the second picker's file

Tests:
- `session-forms.test.ts`, a new `describe('the session form queue', …)` over `createSessionFormsReducer` with
  `formView: 'edit'`, `restore: (form) => form`, no `sendingActions` and an `applyOwn` that returns `state`. One
  `it.each` `$case` — catches a second form replacing the active one, or a close leaving a waiting form unreachable.
  Forms `a1` and `a2` in session `s`, `b1` in session `t`. Rows (state before, action, expected `activeFormId`,
  `view`, `forms` ids):
  `a1` active in `s`, show `a2` → `a1`, `'edit'`, `[a1, a2]`;
  `a1` active, `a2` waiting, close `a1` → `a2`, `'edit'`, `[a2]`;
  same under `view: 'review'`, close `a1` → `a2`, `'edit'`;
  `a1` active, `a2` waiting, close `a2` → `a1`, view unchanged, `[a1]`;
  `a1` alone, close `a1` → `null`, `'idle'`, `[]`;
  focused `t` with `[b1, a1, a2]`, activate `s` → `a1`, `'edit'`.
- `session-forms.test.ts`, in the same `describe`, one `it.each` `a form main closes and shows again keeps the page's
  unsaved edits: $case` — catches a moved form that drops what the user typed inside the autosave delay. The form
  fixture gains a `body: string` field for this test. Rows (form `a1` in `s` with `revision`, `savedRevision`,
  `body` → actions → expected `a1`):
  unsaved (`revision: 3`, `savedRevision: 2`, `body: 'typed'`), `formClosed a1` then `formShown` of `a1` in `t` with
  body `'saved'` → `sessionId: 't'`, `body: 'typed'`, `revision: 3`, `savedRevision: 2`, `closedUnsaved: []`;
  saved (`revision: 2`, `savedRevision: 2`, `body: 'saved'`), the same actions → the restored form as shown
  (`body: 'saved'`), `closedUnsaved: []`;
  unsaved, `formClosed a1` then `formShown` of `b1` → `forms` `[b1]`, `closedUnsaved: []`;
  unsaved, `formClosed a1` alone → `closedUnsaved` holds `a1`.
- `session-forms.test.ts`, one `it.each` `ownersShownElsewhere: $case` — catches the owner of a form shown in its own
  popup marked as shown elsewhere. Rows: form `sessionId: 's'`, `ownerSessionId: 's'` → empty set; form
  `sessionId: 's'`, `ownerSessionId: 'w'` → `{'w'}`; both forms → `{'w'}`.
- `session-forms.test.ts`, `sessionPaneView`: change the existing rows to pass a form id, and add the row `a waiting
  form of the active session` → `'idle'`.
- `session-forms.test.ts`, one `it.each` `the close rules look at the forms a session owns: $case` — catches a
  reviewer's close kept or cancelled by another session's form. One form `f` with `sessionId: 's'`,
  `ownerSessionId: 'w'`, label `'proj · F'`, words `{ noun: 'form', sent: 'Answers sent' }`. Rows: `f` not sending →
  `formClosesAtOnce` `s` false, `w` true; `mayCloseSessionForm` `s` true, `w` true. `f` sending → `formClosesAtOnce`
  `w` false; `mayCloseSessionForm` `s` true, `w` false with log `session close kept: proj · F is sending` and toast
  `['Sending proj · F\'s form…', 'info']`.
- `session-form-popups.test.ts`: change every `mount` call to pass a form id and every `sync` call to the new
  signature with `new Set()`. Add:
  - `it.each` `shows only the active form's root and counts the rest: $case` — catches two forms drawn at once in one
    popup. Mount `f1` and `f2` in `s1`. Rows: `sync(() => ({ formId: 'f1', status: 'Feature 0/2', count: 2 }))` →
    `f1` root `hidden` false, `f2` root true, calls end `['setStatus', 's1/form', 'Feature 0/2 · 1 more']`, tooltip
    `'Feature 0/2 · 1 more'`; then `f1`'s root removed and `sync(() => ({ formId: 'f2', status: 'Feature 0/1',
    count: 1 }))` → `f2` root `hidden` false, status `'Feature 0/1'`.
  - `opens the popup for a second form that waits behind the first` — catches a waiting form that never opens the
    popup. Mount `f1` in `s1`, then `f2` in `s1`, neither restored: `calls` holds `['open', 's1/form']` twice, the
    second after the second mount.
  - `drops a root the view removed from the popup` — catches a removed root kept and toggled. Mount `f1` and `f2` in
    `s1`, remove `f1`'s root from its parent, then `sync` with `formId: 'f2'`, then mount `f3` and `sync` with
    `formId: 'f3'`: the removed root's `hidden` keeps the value it had at its removal through both syncs, and only
    `f3`'s root shows.
  - `it.each` `tells a row it needs the user for its popup or for a form it owns elsewhere: $case` — catches an owner
    row left without needs you. Rows (before → act → `formShown` calls): nothing → `sync(() => null, new Set(['w']))`
    → `[['w', true]]`; `w` set → `sync(() => null, new Set())` → `[['w', false]]`; popup in `s1` with a form →
    `sync(formOf s1, new Set(['s1']))` → `[['s1', true]]` once; popup `s1` and owner `w` → `[['s1', true], ['w',
    true]]`.
- `forms-view.test.ts`, in `describe('form popup row activity')`, one test `marks the owner's row needs you while its
  round shows in another session's popup` — catches the owner's row left quiet. From `formPopupSetup()`, dispatch
  `formShown` of `{ ...presentedRound('r2'), sessionId: 'r1-session' }`, then `formClosed` `r2`. `activities` is
  `[['r1-session', 'forms', NEEDS_YOU_ACTIVITY], ['r2-session', 'forms', NEEDS_YOU_ACTIVITY], ['r2-session', 'forms',
  null]]`.
- `forms-view.test.ts`, in `describe('form popups of several sessions')`, one test `queues a second round in one
  popup and shows it once the first closes` — catches both rounds drawn, or the second never shown. Dispatch
  `formShown` of `{ ...presentedRound('r2'), sessionId: 'r1-session' }`: the `r1-session` popup element's children
  are `[r1 root, r2 root]`, `r1` root `hidden` false, `r2` root `hidden` true, `activeFormId` `'r1'`. Dispatch
  `formClosed` `r1`: the popup's one child is `r2`'s root with `hidden` false, `activeFormId` `'r2'`, view `'forms'`.
- `audio-reads.test.ts`: change the existing `readAudio` calls to pass the shown picker's form id in place of
  `SESSION_ID`, and the "no open picker" rows to an unknown form id. Add one test `reads the file of the picker the
  form id names` — catches a read from another
  picker in the same session. Show two pickers in session `s`, `p1` and `p2`, whose moment 1 candidate 1 file 1 is
  `/a.wav` and `/b.wav`; `readAudio('p2', { moment: 0, candidate: 0, file: 0 })` reads `/b.wav`; `readAudio('gone',
  …)` is `null`.
Self-test: none. Main keeps one open form per owner, so a popup holds two forms only once a route moves a form into
another session (tasks 05 and 06). The queue's live check joins the final verification task.
Done when: compiles (`npm run typecheck`), `npm run lint` passes, the tests above pass
Commit:    one commit for the group

## Proof

Commit 7d313c20 · proof: diff read: session-forms queue (formsOfSession, ownersShownElsewhere, sessionPaneView, closedUnsaved), session-form-popups mount/sync, ownerSessionId on PresentedRound/OpenRound, readAudio keyed by formId; wave 3 typecheck clean · concerns: 7 test files edited outside Files to compile; popupFormOf exported beyond Produces; second-form popup test asserts [add, open] not open twice; a form closed mid-save carries savingRevision; forms-view queue test assumes roundView.element is the mounted root
