# 08 — The finished plan's button, and a resumed session

Status: done
Type: Task
Rung: standard · default
Wave: 5 · Depends on: 04, 06, 07
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/managers/main/start.ts` · `src/plugins/workflow/contract.ts` ·
           `src/plugins/workflow/declared/actions.ts` · test `src/plugins/managers/main/start.test.ts` ·
           `src/plugins/workflow/declared/actions.test.ts`
Trees:     wigley-ai-gui@card-model-app
Consumes:  `unlink(row, cards)`, `takeKept(session)` ← 04 · `RowEnding.session` passed at a close ← 06 · `cardsOfSession`, `PlanLinks.linked` ← 07 ·
           `LaunchLink`, `chat.sessionOpened` with `origin` and `hostSessionId` (in the tree)
Produces:  `startedBy: string | null` on `LaunchLink` in `src/plugins/workflow/contract.ts`

Decisions:
- `addLaunchLink`'s reader answers for any plan row that holds a card or is a real worker: `startedBy` its manager, or null.
  `actions.ts` leaves `startedBy` out of the `chat.launch` request when it is null, and passes `cards` as today.
- `launched(rowId)`, in one `queued` body: link the launched row to the cards passed (its manager link first, when it has a
  manager), start them, then `unlink(planRow, cards)` and set both worker waits of each card again from
  `workerWaitsOn(source, card, null)`. The cards are those the plan row held when the button was pressed; one linked to it
  since stays with it. A launch that fails calls nothing, so nothing is unlinked.
- With no manager, `linkLaunchCards`' "has no manager" refusal does not apply: the cards link straight to the row.
- The plan session's own later close then leaves no line on the cards it passed.
- **Resume.** On `chat.sessionOpened` with origin `resumed` and not `ephemeral`, link `takeKept(hostSessionId)`'s cards that the last
  good list shows open, and start none: the session has not worked yet. Before the first good list, wait for it. An id
  with nothing kept links nothing.
- Other origins never read the kept list. A session resumed on its own open row was never closed, so nothing is kept.

GIVEN a managed plan session on two cards WHEN the button launches the build THEN the build is linked to both before the plan session is unlinked from either
GIVEN an unmanaged plan session on a card THEN the build is linked to it, with no manager
GIVEN the plan session holds a third card linked after the press THEN it keeps that one
GIVEN the plan session is held for review WHEN the hand-off runs THEN the card stops waiting on `review`
GIVEN a session closed on two cards, one done since WHEN it is resumed THEN the new row is linked to the open one, and a second resume links nothing

Tests:     `start.test.ts` per the lines above, the first asserting the order of the writes, the resume case
           removing the row from `sessions.rows` before its close events · a null row in `actions.test.ts`
Done when: `npm run typecheck` exits 0
Commit:    one commit for the group

## Proof

Commit ae0f77fa2 · proof: diff read; typecheck, lint and whole suite (26,656) pass · concerns: takeKept empties the whole kept list, so a kept card whose ledger the last good list could not read is dropped for good; a resume within the seconds a close is still reading finds nothing kept
