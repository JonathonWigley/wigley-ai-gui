# 02 — The Allow prompt opens on a confirm service of its own and leads its popup

Status: done
Type: Task
Rung: deep · crosses the agent-forms service lifecycle, the routing seam and the page's form queue
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:
- modify `src/plugins/forms/main/start.ts`
- modify `src/plugins/forms/main/tool-contribution.ts`
- modify `src/plugins/forms/contract.ts`
- modify `src/contracts/agent-forms.ts`
- modify `src/shared/page/session-forms.ts`
- modify `src/plugins/forms/page/presented-round.ts`
- modify `src/plugins/forms/page/round-draft.ts`
- test `src/plugins/forms/main/start.test.ts`
- test `src/plugins/forms/main/tool-contribution.test.ts`
- test `src/shared/page/session-forms.test.ts`
Bookkeeping: `CHANGELOG.md` — the line under `## Unreleased` this document gives below. The main agent writes it when it commits the group, so groups of one wave never clash on the file.

Bookkeeping: remove the item **A risky command's Allow prompt loses the user's answers to an open form** from
`docs/features/followups.md`.

Consumes: nothing from another task. Uses the tree's `presenterRouting` (`src/shared/agent-forms/presenter-routing.ts`),
`ownerTitle` (`src/plugins/forms/main/review.ts`), `createMemoryFormStore`, `NO_FORM_WAKE`, `askConfirm` and
`createConfirmTracker` as they are.

Produces:
- `owner(sessionId: string): AgentSession | undefined` on the object `contributeFormsTools` returns
  (`src/plugins/forms/main/tool-contribution.ts`): the `AgentSession` that the live forms session of that id started
  with, or undefined once its tool session ended. `session(sessionId)` stays.
- `onEnd(sessionId: string, listener: () => void): Disposable` on the same object: the listener runs once when that
  id's tool session really ends (not during a `refresh`).
- `leads?: true` on `PresentedAgentForm` (`src/contracts/agent-forms.ts`): the form goes first in its popup, ahead
  of the forms already open there.
- `leads?: true` on `PresentedRound` (`src/plugins/forms/contract.ts`) and on `SessionForm`
  (`src/shared/page/session-forms.ts`).

## Decisions

**The confirm service** (in `createForms`, `src/plugins/forms/main/start.ts`). A third `createAgentFormService`,
used only by the `confirm` export:
- `type`: the plain `roundType`. No `withProbes`, so no probe card and no settle-audit line. No `withKnownLayouts`.
- `store`: `createMemoryFormStore(services.clock, services.randomHex, services.paths)`, a store of its own. Never
  the folder store: the service reads its store by owner for hand-back and prefill, so a shared store would hand one
  service's records to the other.
- `wake`: `NO_FORM_WAKE`. The command's own call always waits for the answer.
- `routing`: `presenterRouting({ routes: sessions, label: (owner) => \`Form from ${ownerTitle(sessions, owner)}\` })`,
  with no `hold`, `held`, `holdAnswers`, `answersHeld` or `onHoldChanged`. A linked worker's Allow shows unheld in
  its manager's popup (the route's `presentIn`); a session with no route shows it in its own popup.
- `presenter`: the presenter the agents' service shows through before the hold wrapper, that is
  `agentsShows.presenter` (so the confirm tracker keys `forms.confirms` and `shown` waits still fire), wrapped so
  each shown form carries `leads: true`. No `hold.presenter`: a submit of the Allow sends the manager no answer copy.
- `autoAnswer`: the same object the agents' service gets (`chat.isHeadless`, `recommendedBody`,
  `autoAnsweredPayload`), so a headless session's Allow is answered Deny with no round shown.
- `defaultDeadlineSeconds`, `timers`, `clock`, `log`: as the agents' service.
- Do not call `detach` on it at quit. Its store is in memory and the command that waits on it ends with the app, as
  the preview service's does.

**Saved confirm files.** Checked: nothing reads a saved confirm round. `SAVED_ROUNDS_FOLDER` is read by the folder
store, the layout preview's `recentArgs`, `withProbes`' `savedById`, and the marketplace retro
(`plugins/wigley/scripts/retro/picks.py`), which reads every round generically and has no confirm case. The
saved-form review commit (9c2c828c) writes reviews into held forms' files only. So the memory store is right, and the
confirm gets no folder.

**The `confirm` export.** Read the owner with `tools.owner(sessionId)`. When it is undefined, reject with
`no forms session for <sessionId>`, the error text it has today. Otherwise start a session on the confirm service
with that owner, run `askConfirm` on it inside `tracker.track(...)` as today, and end the session in `finally`, as
`confirmSample` does. `askConfirm` and `src/plugins/forms/main/confirm.ts` stay unchanged.

**When the owner's tool session ends while an Allow is open.** Today the tool session's end ends the forms session the
confirm runs in, so the confirm rejects. After the change the confirm session is its own, so it must end with the
owner. It is not checked that `context.signal` aborts at that point (`confirmRun` in
`src/plugins/agent-commands/main/tools.ts` only reads it), so do not rely on it: `contributeFormsTools` gains
`onEnd(sessionId, listener: () => void): Disposable`, fired from the tool session's `end` when it really ends (not
during a `refresh`). The `confirm` export subscribes after it starts the confirm session, ends the confirm session when
it fires, and disposes the subscription in `finally`. The Allow closes and `askConfirm` settles as it does when its
session ends. Add `onEnd` to the Produces list's `contributeFormsTools` return.
`src/shared/agent-forms/form-service.ts` stays unchanged. `confirmSample` stays on `samples`.
Update the `confirm` comment in `FormsMainExports` (`src/plugins/forms/contract.ts`, near `formsConfirmsSlot`) and the
comment on `createForms` and `formsMainPart` in `start.ts` to say the confirm runs on its own service, shows first in
the route's popup, and is never held.

**The review tools cannot reach the Allow.** `createReviewTools` keeps `service: agents`. The confirm's form is not
in the agents' service, so `pass_round`, `answer_round`, `release_round` and `return_round` with its id answer as for
an unknown round. No code change is needed for this; the tests pin it.

**Popup order** (`src/shared/page/session-forms.ts`, `showForm`):
- A shown form with `leads` goes to the front of its session's `forms`, ahead of every form already there, a
  leading form included (permission-review/design.md § The confirm round's slot: "ahead of every form already
  open there"). So the newest leading form is first and active, and an earlier unanswered Allow stays open behind it
  and shows again once the newer one is answered. Other forms keep their order. `formOfSession` and `formsOfSession` then read it
  first, so `popupFormOf` reports it as the popup's form.
- When the leading form's session is the focused session, it becomes the active form and `view` becomes
  `formView`, whatever form and view were active, a sending form and the cancel prompt included. The form it moved
  behind keeps its edits and its `sending` state.
- A form without `leads` keeps today's rule.
- Update the comments on `SessionFormsState.forms`, `formOfSession`, `formsOfSession` and `showForm` from "oldest
  first" / "show order" to "popup order: leading forms first, then oldest first".
- `presentedRoundOf` copies `leads` when it is set. `restoreRound` copies `leads` from the `PresentedRound` onto the
  `RoundState` when it is set. The primer and the audio picker send no `leads`, so they change nothing.

GIVEN a session with an open, unanswered `ask_round` form A WHEN a risky command calls `confirm` THEN the Allow shows
at once, first in the same popup, and A stays open in its slot.
GIVEN A open and an Allow waiting WHEN the user submits A THEN the agent is woken to collect A (no call waits on A),
and `collect_last_round` returns A's answers, before and after the user answers the Allow.
GIVEN a worker linked to a running manager that reviews WHEN the worker's command calls `confirm` THEN the Allow
shows in the manager's popup first, `forms.held` holds nothing for it, the manager gets no hand-off message, and the
Allow's submit sends no answer copy.
GIVEN that Allow WHEN the manager calls `pass_round`, `answer_round`, `release_round` or `return_round` with its id
THEN each tool refuses it as a round it does not hold.
GIVEN a headless session WHEN `confirm` runs THEN it resolves false and shows no round.
GIVEN an Allow open WHEN its owner's tool session ends (the row closes, or the session ends) THEN the Allow closes and
the confirm settles, false or rejected, as it does today.
GIVEN a confirm that settled WHEN the saved-round folder is read THEN it holds no file for the confirm.

## Tests

- New `confirm_BesideAnOpenForm_TheFormKeepsItsAnswers` in `start.test.ts`, near `confirm opens the round in the
  caller's live forms session`. Set up with a fake chat whose `profileOf` answers `'p'` for the session and that
  records `sent` (`fakeChat(undefined, { sent, profileOf })`), since the wake sends nothing to a session with no
  profile. `ask_round` with `FIRST_ROUND_ARGS`, let the call return a draft first (advance past its deadline, as the
  forms tests that return drafts do), then `confirm`. Assert two shown rounds, the second with `leads: true`; submit
  the first with `DENY_BODY`; assert the session's wake (a `send` naming `collect_last_round`) went out; submit the Allow with `ALLOW_BODY` and assert `true`; then `collect_last_round`
  returns the first round's answers (choice 2) twice. Breaks if the confirm queues behind the open form, hands it
  back, or becomes `lastFinished` in its place: the Harness 3925 failure.
- Rewrite `confirmsSlot_QueuedConfirm_HoldsNoKeyUntilItShows` as
  `confirmsSlot_ConfirmBesideAnOpenForm_KeysOnlyTheConfirm`: with an `ask_round` form open, `confirm` keys
  `forms.confirms` with its own form id at once, and the open form's id is never a key. Breaks if the tracker keys
  the wrong round or stops forwarding `show`.
- New `confirm_LinkedWorker_ShowsFirstInTheManagersPopupUnheld` in `describe('presenter route')`, on `startRouted()`:
  the worker's `confirm` shows with `sessionId: PRESENTER` and `leads: true`; `routed.held.get(WORKER)` is
  undefined; `routed.sent` gains no hand-off; `pass_round`, `answer_round`, `release_round` and `return_round` with
  its form id each return their not-held error; the Allow resolves `true`; `routed.sent` gains no answer copy. Breaks
  if the Allow is held for the manager or the manager can answer it.
- New `confirm_SavesNoRound`: after an Allow, the saved-round folder under `/home/user` holds no file. Breaks if the
  confirm service gets the folder store.
- Add a case to `headlessChat_AutoAnswersItsSessionsRounds_ButNotThePreview's`, or a new test beside it if its table
  does not fit: a headless session's `confirm` resolves false and `shownRounds` stays empty. Breaks if the confirm
  service loses the auto-answer.
- The two `confirm rejects for a session with no tool session` cases stay and pass. They pin the rejection text.
- `tool-contribution.test.ts`: add a case to the test that owns `session(sessionId)` (or a new one beside it):
  `owner` returns the `AgentSession` a connected session started with, and undefined after its tool session ends.
  Breaks if the confirm gets a stale or missing owner.
- `session-forms.test.ts`, `describe('the session form queue')`, `'$case'` table: add rows
  - `a leading form goes first and becomes active`: before `[a1]` active `a1` in `s`; `formShown` of `a2` with
    `leads: true` → forms `['a2', 'a1']`, active `a2`, view `edit`.
  - `a leading form takes over from the review and the cancel prompt`: before view `review` (and a second row with
    `confirm`) → active `a2`, view `edit`.
  - `a second leading form goes ahead of the first`: before `[a2 (leads), a1]` active `a2`; `formShown` of `a3` with
    `leads` → forms `['a3', 'a2', 'a1']`, active `a3`; `formClosed a3` → active `a2`.
  - `a leading form of an unfocused session goes first in its session only`: before `[a1, b1]` active `a1` focused
    `s`; `formShown` of `b2` with `leads` in `t` → forms `['a1', 'b2', 'b1']`, active `a1`.
  - `closing the leading form makes the form behind it active again`: before `[a2 (leads), a1]` active `a2`;
    `formClosed a2` → active `a1`, view `edit`.
  Breaks if the Allow waits behind an open form, or a form without `leads` jumps the queue.
- The page's round-state tests (beside the `presentedRoundOf` and `restoreRound` tests in
  `src/plugins/forms/page/`): `presentedRoundOf` of a form with `leads: true` carries `leads`, and a form without
  it carries none; `restoreRound` copies `leads` from the `PresentedRound` onto the `RoundState`. Breaks if either
  copy is missed: the Allow would keep today's order and every other test would still pass.
- `tool-contribution.test.ts`: `onEnd(sessionId, listener)` fires when a connected session's tool session ends, and
  not during a `refresh`. In `start.test.ts`, beside the first confirm test: with an Allow open, end the owner's
  tool session; the confirm settles (false or rejects) and the Allow leaves the popup. Breaks if an Allow outlives
  its session.

CHANGELOG.md, under `## Unreleased` → `### Fixed`:
`- A risky command's Allow prompt no longer hides an open form or loses its answers: it shows first in the popup beside the form, a linked worker's Allow shows in its manager's popup for the user alone, and the form's answers still reach the agent.`

Done when: compiles; `npm run typecheck` and `npm run lint` pass; the test gate runs the tests above.

Commit: one commit for the group.

## Proof

Commit 93e4ef70 · proof: diff read: Produces present; wave 1 typecheck passed · concerns: agent-commands/design.md risky-commands prose stale (over caller's tabs, saved with rounds); channel-presenter firstFormShownIn row mark follows main show order, not popup order; BesideAnOpenForm may hang if the deadline timer is not on the harness; presented-round.test.ts and round-draft.test.ts edited outside Files
