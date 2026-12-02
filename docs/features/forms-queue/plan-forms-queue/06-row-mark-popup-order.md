# 06 — Row mark follows popup order

Status: not started
Type: Task
Rung: standard · one pure ordering rule in one function, settled here, after the page's popup order in `src/shared/page/session-forms.ts`
Wave: 2 · Depends on: 01 (the tab strip render gets the user's sign-off before the rest is built)
Plan: [plan.md](plan.md)

A session that shows several forms marks its row from one of them. That form is the first one the popup
shows. This task makes the main-side presenter pick it by the page's popup order.

Line numbers are from this tree at f5dc1d89. Re-read each line before you edit it.

Files:
- modify `src/shared/agent-forms/channel-presenter.ts`
- test `src/shared/agent-forms/channel-presenter.test.ts`

Consumes: nothing from another task.

Produces: nothing another task reads.

Decisions:
- The row mark follows popup order, not the tab the user picked. Main cannot see the picked tab:
  the active form is page reducer state (task 01's `selectForm`), `forms.place` (`RoundPlace`,
  `src/plugins/forms/contract.ts:976-982`) holds no active flag, and no task adds a slot for it.
- Popup order is the page's rule (`src/shared/page/session-forms.ts:53-55`, `aheadOfSessionForms` 389-397,
  `showForm` 358-385): the session's leading forms (`leads: true`) first, newest first; then the rest, oldest
  first.
- `firstFormShownIn` (channel-presenter.ts:64-65):
  - Now: the first entry of `open` with this `sessionId`, in insertion order.
  - After: the newest leading form shown in the session; when there is none, the oldest form shown in it.
    Insertion order of `open` is show order, so "newest" is the last matching entry and "oldest" the first.
- `show` (channel-presenter.ts:120-132):
  - Now: `markRowOf(form)` marks from the form just shown.
  - After: it marks from `firstFormShownIn(form.sessionId)`, after the `open.set`. A new non-leading form in a
    session that already shows a form leaves the mark on the earlier form.
- `close` (133-152) keeps its call to `firstFormShownIn`. It now gets the popup-order pick.
- Quiet forms count for the row mark like any other form. Only the open count leaves them out.
- Update the comment at channel-presenter.ts:31-36 ("from the first form it still shows") to say "the first form
  in popup order".

GIVEN a session that shows form A, WHEN form B (not leading) shows in it, THEN the row stays marked from A's owner.
GIVEN a session that shows form A, WHEN a leading form L shows in it, THEN the row is marked from L's owner.
GIVEN leading forms L1 then L2 and form A, WHEN L2 closes, THEN the row is marked from L1's owner.
GIVEN forms A then B, WHEN A closes, THEN the row is marked from B's owner (as now).

Tests:
- Turn "marks a presenting session again from its remaining form's owner as another closes" (395-417) into an
  it.each over the `setUp(labels)` helper and the marks array, named
  `rowMark_FollowsPopupOrder`. Rows: the four GIVEN lines above. Each row asserts the last mark's text. Break
  caught: the mark follows the newest form shown, or ignores `leads`.

Done when:
- `npm run typecheck` passes.
- `channel-presenter.test.ts` passes.
- The live check of the row mark with two forms in one session is in task 09.

Changelog: A session row that shows several forms is marked from the form its popup shows first.

Commit: one commit for the group

## Proof
