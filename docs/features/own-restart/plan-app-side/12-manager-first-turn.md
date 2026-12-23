# 12 — A manager's first turn

Status: done
Type: Task
Rung: hard · two plugins, and a text that must arrive exactly once through a send that can come back
Wave: 4 · Depends on: 03, 08
Plan: [plan.md](plan.md)

Files:
- create `src/plugins/managers/main/carried-prefix.ts`
- modify `src/plugins/managers/main/decision-pins.ts`
- modify `src/plugins/managers/main/review-reminder.ts`
- modify `src/plugins/managers/main/start.ts`
- modify `src/plugins/mailbox/contract.ts`
- modify `src/plugins/mailbox/main/delivery.ts`
- modify `src/plugins/mailbox/main/start.ts`
- modify `src/plugins/agent-form-fakes.test-support.ts` (its full fake of `MailboxMainExports` gains `dropOwed`)
- test `src/plugins/managers/main/carried-prefix.test.ts` (create)
- test `src/plugins/managers/main/decision-pins.test.ts`
- test `src/plugins/managers/main/review-reminder.test.ts`
- test `src/plugins/managers/main/start.test.ts` (its mailbox fake gains `dropOwed`)
- test `src/plugins/mailbox/main/delivery.test.ts`
- test `src/plugins/mailbox/main/start.test.ts`

Trees: wigley-ai-gui@main

Consumes:
- `HostSessionChangedEvent { …; carried?: true }`, on `sessions.hostSessionChanged` ← 03
- `ChatMainEvents.noteTurnFinished: { sessionId: string }` ← 08

Produces:
- `MailboxMainExports.dropOwed(rowId: string, kind: string): void` — `src/plugins/mailbox/contract.ts`

Inside managers' `main/`:
- `decisionsText(after: 'compaction' | 'restart', nodes: readonly RowNode[], deps: Pick<DecisionPinsDeps, 'blockOf' | 'isEmpty'>): string`
  in `decision-pins.ts`
- `takenIn(managerId): TakenIn`, `markReminded(managerId, items: TakenIn): void` and
  `unmarkReminded(managerId, items: TakenIn): void` on what `createReviewReminder` returns; `TakenIn` holds the forms and
  the held stages
- `createCarriedPrefix(deps)` in `carried-prefix.ts`, with `carried(rowId)`, `forget(rowId)`, `isMarked(rowId)` and
  `read({ rowId }): SendPrefix | null`

## Decisions

**The mark**

- Managers has no `sessions.hostSessionChanged` listener today. It gets one. With `carried`, for a row `isRealManager`
  passes, it marks the row in memory, then calls `mailbox.dropOwed` for `decisions-pinned` and for `review-reminder`, since
  the prefix holds all that either would say. A worker or a row with no role gets nothing.
- The undo's second carried change marks the row again, which changes nothing.
- The mark goes when the text is delivered, when the row closes or is untagged, and at a change without `carried` (a
  `/clear`). It stays when the process ends: the next message still goes to a conversation with no decisions in it.

**The text**

- `decisionsText` is the string `pin()` builds in `decision-pins.ts` today: the lead line, then one section per node,
  joined by a blank line. `pin()` calls it, and its mail does not change. `nodesOf` already gives each node once, root
  first.
- `read` answers null for an unmarked row. For a marked one it builds, at the read, one `appNoteBlock('managers', …)`:
  `decisionsText('restart', nodes)` when the row has a node, then `reviewReminderText` when anything was taken in. With
  neither, it answers null and the mark goes.
- It is registered with `chat.addSendPrefix` right after `heldPrefix` and disposed with it. Chat asks readers in that order
  and puts mail prefixes last, so a held manager reads its stop hold, then its decisions, then its mail.
- A slash command takes no prefix, so the mark waits for the next message.

**Forms, answers and stages**

- `takenIn(managerId)` gives these, reminded before or not:
  - every round in `held` presented to this manager with a `handedOffTurn`: a held form, and held answers
  - every held stage it reviews whose hand-off has a `takenInTurn`
  - the two other stage cases `dueStages` names today: a hand-off lost before the last turn start, and a hold taken in
    during an earlier app run
- Every turn of the old conversation has ended, so no upper turn applies. An item no turn took in is left out, since its
  own mail still comes whole.
- `read` marks the items it names as reminded at once. `returned` takes back only the marks that read set, so an item
  reminded before stays reminded. `delivered` keeps them and removes the row's mark. The spec marks them at `delivered`;
  the read is earlier, so a change to `held` or `flows` in between cannot mail the same item.
- While a row is marked, `remindDue` sends nothing to it; `createReviewReminder` gets `isMarked` as a dependency. What it
  held back is in the prefix, or is due again at the next turn end.

**The mailbox**

- `dropOwed(rowId, kind)` is an export over the generic `dropOwed` closure in `delivery.ts`: it drops owed mail of that
  kind with a `dropped` receipt and a reason of its own. It goes through `onDelivery`, so a call before the mailbox has
  loaded waits for the load. A row with no such mail is left alone.
- Mail of that kind already in flight is not owed. `delivery.ts` notes the kind on the row. A batch that comes back loses
  that mail in `returnBatch`; a batch that is taken delivered it. The note ends with the batch, so later mail of the kind
  is kept.
- The mailbox tries its delivery on `chat.noteTurnFinished` as on `chat.turnFinished`: `mailbox/main/start.ts` feeds both to
  the transport's `onTurnFinished`. `replies.turnFinished` hears only the real one.

**What a swap must not cause**

- `running` stays true and no `processEnded` goes out, so no code changes for these, and a test holds them: a carried
  change releases no held form, answers or stage, sends no stop report, and tells no peer that a worker ended.

## Behaviour

GIVEN a manager of one domain with a parent node, both with decisions WHEN it is carried THEN its first message holds both
blocks, the parent's first, each once, and its second holds none.

GIVEN a `decisions-pinned` mail still owed WHEN the manager is carried THEN the first message holds each block once.

GIVEN a marked manager whose message comes back WHEN it sends the next one THEN that one holds the same text.

GIVEN a worker form and a worker stage, both reminded WHEN the manager is carried THEN the first message names both and no
`review-reminder` follows.

GIVEN a marked manager WHEN a worker's hold changes before the first message THEN no reminder is mailed.

GIVEN a form no turn took in WHEN the manager is carried THEN the prefix leaves it out.

GIVEN mail owed to a row in a note turn WHEN `noteTurnFinished` is heard THEN the mailbox tries its delivery.

## Tests

The spec's seven, in `managers/main/start.test.ts`, over `startPinnedManager` and `sendPrefixesOf`:
1. `carriedPrefix_ParentAndChild_LeadsTheFirstMessageOnce`
2. `carriedPrefix_PinStillOwed_DropsItAndHoldsEachBlockOnce`: `dropOwed` is called for both kinds
3. `carriedPrefix_NodeNotRead_HoldsItsShowLine`
4. `carriedPrefix_NoMessageWaits_HoldsTheBlocks`: after a `/restart` the read depends on the mark alone
5. `carriedPrefix_Undone_LeadsTheMessageToTheOldConversation`: two carried changes, then the read
6. `carriedPrefix_WorkerAndNoRole_HoldNothing`
7. `carriedPrefix_RemindedFormAndStage_NamesBothAndNoReminderFollows`

And:
- `managers/main/start.test.ts`: `carriedPrefix_HeldManager_FollowsTheStopHold`;
  `hostSessionChanged_Carried_ReleasesNothingAndTellsNoPeer`
- `managers/main/carried-prefix.test.ts`: `carriedPrefix_Mark_$name`: delivered, returned, a second carried change,
  `forget`, no nodes with an item, no nodes and no item
- `managers/main/review-reminder.test.ts`: `takenIn_$name` (reminded, not reminded, not taken in, held answers, another
  manager's, lost hand-off, earlier run); `marked_ChangeInHeld_SendsNothing`; `unmarkReminded_RemindsAgain`
- `managers/main/decision-pins.test.ts`: its present tests pass with their expected text unchanged
- `mailbox/main/delivery.test.ts`: `dropOwed_$name` (owed; another kind kept; in flight then returned; in flight then
  taken; a new one after the batch)
- `mailbox/main/start.test.ts`: `dropOwed_BeforeTheLoad_DropsOnceLoaded`; `noteTurnFinished_OwedMail_IsTried`

Done when:
- `npm run typecheck` passes
- `npm test -- src/plugins/managers/main src/plugins/mailbox/main` passes
- `npm run lint` passes, except its changelog line

Commit: one commit for the group, by pathspec

## Proof

Commit 9b85e1106 · proof: all 2045 tests of managers/main and mailbox/main pass; typecheck clean for its files; lint owed at the wave's end · concerns: a carried change heard before managers.json has loaded marks nothing, which should only be an undo at app start (16 confirms); a marked manager whose ledgers are not listed yet has no node, so the mark goes and its decisions are not sent; a review-reminder dropped at the carry leaves its items marked as reminded, so a /clear before the first message loses them
