# 06 — Managers send through the mailbox

Status: done
Type: Task
Rung: deep · crosses the mailbox's delivery and persistent stop hold, the stop detection's timers and the `managers.json` save format
Wave: 3 · Depends on: 04, 05 (every send goes through the `mailbox.send` 05 builds), 02 (plan.md orders it: 02 changes the managers seed and restart path this task's harness drives)
Plan: [plan.md](plan.md)

The `managers` main part stops owning message delivery: every message it sends a session for itself goes through
`mailbox.send` as a typed event, the user's stop hold moves to the mailbox, and the notifications recorder, its slot
use and its save field go. The page's card line reads its waiting count from the mailbox. The Worker chat part, its
model, its layout part and its command go in 21. Approval forwards (`forward-approval.ts`) stay on chat's user path,
untouched.

Files:
- modify `src/plugins/managers/main/start.ts`
- modify `src/plugins/managers/main/stop-reports.ts`
- modify `src/plugins/managers/main/role-notes.ts`
- modify `src/plugins/managers/main/link-notes.ts`
- modify `src/plugins/managers/main/review-reminder.ts`
- modify `src/plugins/managers/main/hooks.ts`
- modify `src/plugins/managers/main/worker-note.ts`
- modify `src/plugins/managers/main/move-on-tool.ts`
- modify `src/plugins/managers/main/managers-store.ts`
- modify `src/plugins/managers/manifest.ts`
- modify `src/plugins/managers/page/card-line.ts`
- modify `src/plugins/managers/page/start.ts`
- delete `src/plugins/managers/main/notifications.ts`, `src/plugins/managers/main/notifications.test.ts`
- delete `src/plugins/managers/main/send-into-turn-or-send.ts`, `src/plugins/managers/main/send-into-turn-or-send.test.ts`
- test `src/plugins/managers/main/stop-reports.test.ts`
- test `src/plugins/managers/main/role-notes.test.ts`
- test `src/plugins/managers/main/link-notes.test.ts`
- test `src/plugins/managers/main/review-reminder.test.ts`
- test `src/plugins/managers/main/hooks.test.ts`
- test `src/plugins/managers/main/worker-note.test.ts`
- test `src/plugins/managers/main/move-on-tool.test.ts`
- test `src/plugins/managers/main/managers-store.test.ts`
- test `src/plugins/managers/main/start.test.ts`
- test `src/plugins/managers/page/card-line.test.ts`
- test `src/plugins/managers/page/start.test.ts`

Consumes:
- `MailboxMainExports` (`send`, `hold`, `release`), `mailboxMainKey`, `SendRequest`, `SendResult`, `EventKind`, `EventData`
  in `src/plugins/mailbox/contract.ts` ← 04; their delivery, policy and persistent hold ← 05
- The `mailbox.views` keyed slot key and its `MailView` per row, with a field holding the stop hold's waiting count,
  `held: number | null` (null while no hold is up) ← 04, published by 05
- The `EventData` records this task fills, which 04 defines in `src/plugins/mailbox/contract.ts` (the policy reads
  `needsManager`):
  - `StoppedWorker = { rowId: string; title: string; project: string; workflow: string | null; stage: string | null; replyLines: readonly string[]; hookLines: readonly string[] }`
  - `{ kind: 'worker-stopped'; worker: StoppedWorker; needsManager: boolean; waitingOn: 'open-form' | 'own-work' | null }` (`waitingOn` null exactly when `needsManager`)
  - `{ kind: 'worker-ended'; worker: StoppedWorker }`
  - `{ kind: 'worker-stalled'; worker: StoppedWorker; minutes: number; running: number }`
  - `{ kind: 'review-reminder'; rounds: readonly { roundId: string; workerRowId: string; heading: string }[] }`
  - `{ kind: 'role-changed'; role: string | null; isManager: boolean }`
  - `{ kind: 'link-changed'; managerRowId: string | null; managerTitle: string }` (`managerRowId` null for a release
    from `managerTitle`)
- `HeldRound.handedOffTurn` in `src/plugins/forms/contract.ts`, as the tree holds it (07 keeps the field and changes
  only where its number comes from)

Produces:
- `createStopReports(deps: StopReportsDeps)` in `src/plugins/managers/main/stop-reports.ts`, `StopReportsDeps.mailbox: Pick<MailboxMainExports, 'send'>` in place of `chat`; `finished` and `forget` keep their signatures
- `createRoleNotes(deps: RoleNotesDeps)` in `src/plugins/managers/main/role-notes.ts`, returning `{ changed(rowId, role, quiet): void; forget(rowId): void }`
- `createLinkNotes(deps: LinkNotesDeps)` in `src/plugins/managers/main/link-notes.ts`, returning `{ changed(before, after, quietRowId): void; forget(rowId): void }`
- `createReviewReminder(deps: ReviewReminderDeps)` in `src/plugins/managers/main/review-reminder.ts`, `ReviewReminderDeps.mailbox: Pick<MailboxMainExports, 'send'>` in place of `chat`
- `MoveOnToolDeps.release(rowId: string): Promise<number | null>` in `src/plugins/managers/main/move-on-tool.ts`, fed by the mailbox's `release`
- `ManagerCardFacts.held: number | null` in `src/plugins/managers/page/card-line.ts`
- `managersManifest.dependsOn.main` holding `'mailbox'`, and `managersManifest.reads.page` holding `'mailbox'`, in `src/plugins/managers/manifest.ts`

Decisions:
- **Every app send is one `mailbox.send`** with `from: { app: 'managers' }`, `to: [<one row id>]`, `important: false`,
  `refs: []`, and `replyTo`, `forwardOf`, `answerBy`, `onNoAnswer`, `key` all null. The body is today's text, so the
  pinned manager rules' wording still matches; the mailbox cuts the subject from its first line. A send that resolves
  `{ ok: false, refusal }` or rejects is logged `<what> not sent to <title>: <reason>` and handled as today's failed
  send (below). No sender waits on `receipts`.
- **Stop events** (`stop-reports.ts`). The detection stays: the repeat key, the background hold, the stall timer and
  `managers.stallMinutes`. Only the send moves, and the skips change as follows:
  - Kind by how the worker stopped: `idle` → `worker-stopped`, `rested` → `worker-ended`, `stalled` → `worker-stalled`.
  - A turn end that needs the manager — idle, no subagent or background task of its own running, no open form — sends
    `worker-stopped` with `needsManager: true`, `waitingOn: null`.
  - A turn end while the worker owns an open form (`ownsOpenForm`) sends `worker-stopped` with `needsManager: false`,
    `waitingOn: 'open-form'`, and its body gains the line `It waits on an open form of its own.` The open form is
    checked first, as today's `reportableManager` does: with its own work also running, the event is still
    `open-form` and the stall timer is cleared, not armed (a `stop-reports.test.ts` row).
  - A turn end while its own work runs (`ChatSessionInfo.background > 0`) sends `worker-stopped` with
    `needsManager: false`, `waitingOn: 'own-work'`, its body gains `It still waits on <waitedOnWork(running)>.`, and the
    stall timer arms as today. The mailbox's policy records both, so the manager is not woken and the user still sees
    the stop in Messages (spec § Delivery).
  - A process end always sends `worker-ended`, an open form included (the manager must learn its worker is gone).
  - The skip `manager is not running` goes: the mailbox owns the recipient's state (spec § The recipient's state), so a
    stop that needs the manager starts a resting manager, and waits for one the user stopped or holds.
  - A stall mark keeps today's choices: a worker in a turn is left to that turn's end; one that owns an open form is
    skipped with its log line and the timer not re-armed; one still waiting sends `worker-stalled` (`minutes`,
    `running`); one whose wait ended sends the `worker-stopped` that needs the manager.
  - The repeat key gains `needsManager`: `[managerId, how, stage, last reply entry id, last user entry id, needsManager]`.
    Every `worker-stopped` and `worker-stalled` checks and sets it; `worker-ended` never does. So a recorded stop
    followed by the same facts that now need the manager still sends.
  - A failed send deletes the worker's `lastReported` entry when it still holds that report's key, as today.
  - `data.worker`: `rowId`, `title` (the worker's title), `project` (`sessions.project(workerId) ?? workerId`),
    `workflow` and `stage` from `flows.get(workerId)` (null with no flow), `replyLines` (`lastReplyLines(entries,
    STOP_REPORT_LINES)`) and `hookLines` (the route's `turn-end` lines, as today). The body is `stopReportText` of the
    same facts, with the waits line above for a recorded stop.
  - The stop notice (`MessageNotice`, id `stop:<worker>:<ms>:<n>`) and `reportCount` go.
- **Role notes** (`role-notes.ts`) become a `role-changed` event, which the policy makes `next-turn`: it leads the
  row's next turn and never starts one; a running turn no longer takes it mid-turn (spec § The policy). A change that
  is `quiet`, or on a row whose process does not run, sends nothing, as today. A tag reads the role's rules and the
  pinned manager rules first, as today, and sends only while the generation the read began at holds, so a newer change
  or a forget during the read supersedes it. Every other change sends at once with `UNTAGGED_NOTE`. Data: `role` (the
  row's new role), `isManager`. The owed map, the turn-start listener, the `turnRuns` and `onTurnStarted` deps,
  `isRoleNotice`, the notice id prefix and `dispose` go. A change back after the first note was sent sends its own
  note, and both lead the next turn in order, the later one last: the mailbox has no recall.
- **Link notes** (`link-notes.ts`) become a `link-changed` event (`next-turn`). At each change, for each worker but
  `quietRowId`: a worker whose process does not run is sent nothing and forgotten, as today; any other gets
  `messageOf(lastTold, after, workerId)` sent at once when it is not null, and `lastTold` then becomes what that note
  said. `lastTold` is the per-worker record of the last note sent, else the worker's link in `before`, so a link that
  goes back to what the worker was last told sends nothing. `forget` drops the record. The pending map, both generation
  maps, the send prefix reader (`chat.addSendPrefix`), the `turnRuns` dep and `dispose` go. Data: `managerRowId` (the
  new manager, null for a release) and `managerTitle` (the new manager's title, or the old one's for a release).
- **The worker note at process start stays a row instruction** (`chat.addRowInstructions` in `start.ts`), unchanged.
- **Review reminder** (`review-reminder.ts`) sends a `review-reminder` event with `reviewReminderText(forms)` as its
  body and `rounds` (each due form's `roundId`, its worker's row id, `heading`). A failed send forgets the rounds'
  `reminded` keys, as today. Its notice and `reminderCount` go. `DueForm` gains `workerRowId`.
- **The stop hold** moves to the mailbox: in `start.ts`'s `chat.turnFinished` listener, a user's stop of a real
  manager calls `mailbox.hold(sessionId)` before `reports.finished` and `reminder.finished` run, so the reminder that
  turn end sends is held too; `moveOn` awaits `mailbox.release(managerId)`; an untag calls `void
  mailbox.release(rowId)`. The log lines stay. A demo manager is never held, as today.
- **Notifications go**: in `start.ts`, the `notifications` variable, `notificationsSlot` publish,
  `dropFormerManagersNotifications`, `changeNotifications`, the `chat.noticeSent` and `chat.noticeTakenIn` listeners,
  `takenInThisTurn` and `keepNoticeTurnReply`; `store.save` takes the state alone. `managers-store.ts` drops
  `ManagerNotifications`, the notifications field of `ManagersFile` and of the saved file, `isNotification`,
  `isNotificationLists`, `managersNotifications` and the `NOTICE_KINDS` import. A saved file that still holds a
  `notifications` key loads its state unchanged (the key is ignored, never a reason to refuse the file), and the next
  save writes no such key. `contract.ts`'s `ManagerNotification` and `managersNotificationsSlot` stay until 21, which
  removes their last readers; main no longer publishes the slot.
- **Turn-end hook line** (`hooks.ts`) pinned: `${MANAGER_REVIEW_NOTE} Then nudge the worker with send_message, kind
  answer, replyTo this event's id, to: ["${event.ownerSessionId}"], or ask the user with your own form.` (The nudge
  is an `answer` replying to the stop event: managers design § The nudge, the mailbox skill's When to send.) No line names `run_command`, `chat.sendTo` or
  `chatroom_post`.
- **Worker note fallback lines** (`worker-note.ts`, used only when the pinned rules were not read) pinned, the form line
  unchanged:
  - `- Send your questions, blockers and results to "${title}" with send_message, to: ["${title}"]. You may write to another worker of "${title}" directly; "${title}" gets a copy. Write to no other manager.`
  - `- A message from "${title}" arrives in your chat under its envelope line, also mid-turn. Act on it as your manager's instruction.`
  - `- Your subagents write only to you. Say so in every subagent prompt.`
- **`move_on` description** pinned: `Releases the hold a user's stop put on this manager session: every message the app
  held for it since (worker stop events, form hand-offs, workers' messages, reminders) arrives oldest first once this
  turn ends. Call it only after the user said yes to moving on, never on your own. Only a manager session's main agent
  may call it.` The result texts stay.
- **Card line** (`card-line.ts`): `held` is the waiting count, null while no hold is up; `stateWord` reads it in place
  of `held.length`. `page/start.ts`'s `drawCard` reads it from the `mailbox.views` slot (`MailView.held` of the row,
  null when the slot holds no view) and redraws the row's card on that slot's change, in place of
  `chatSessions.get(sessionId)?.held`. The page reads the slot (`reads.page: ['mailbox']`), never depends on the
  mailbox page.
- **Manifest**: `dependsOn.main` adds `'mailbox'`; `reads.page` adds `'mailbox'`. The header comment names the mailbox
  where it names the report's send, the stop hold, the notices and notifications record, the send prefix and
  `noticeSent`/`noticeTakenIn`: managers sends its stop, stall, role, link and reminder events through the mailbox,
  holds and releases a stopped manager's messages through it, and reads the card's waiting count from `mailbox.views`.
  The header comment of `main/start.ts` (~125) and the manifest's header lose every `managers.notifications` mention,
  so 21's grep finds none in `main/` or the manifest's notifications sentence.
  The Worker chat words in it stay until 21. `stallMinutes`' description reads `… before its manager gets a stall
  event; until then such a turn end is only recorded. 0 sends none.`
- **The fake mailbox** in `start.test.ts`'s harness is a `fakeDependency(mailboxMainKey, …)` like the fake chat's,
  recording each `send` request, `hold` and `release` (resolving a count it is given), unless 05 exports a shared
  mailbox fake, which the harness then uses.

GIVEN a worker of a real manager, idle with nothing of its own running and no open form WHEN its turn finishes THEN the
mailbox gets one `worker-stopped` request to the manager with `needsManager: true` and the worker's facts in `data`

GIVEN a worker whose own subagent still runs WHEN its turn finishes THEN a `worker-stopped` with `needsManager: false`,
`waitingOn: 'own-work'` is sent and the stall timer arms; at the `stallMinutes` mark, idle and still waiting, a
`worker-stalled` is sent

GIVEN the user stops a real manager's turn WHEN the turn finishes THEN `mailbox.hold` is called for it before the
reminder's send, and `move_on` resolves with what `mailbox.release` returned

GIVEN a `managers.json` saved with a `notifications` key WHEN main loads it THEN the managers and links load, and the
next save writes no `notifications` key

Tests:
- `stop-reports.test.ts` `createStopReports` table: each row's expected value becomes the mailbox requests (`kind`,
  `to`, `data.needsManager`, `data.waitingOn`) in place of chat sends. Rows changed: `manager not running` now sends;
  `owns an open form` and `background running` now send a recorded `worker-stopped`. Rows added: a process end with an
  open form sends `worker-ended`; a held end, then the stall mark finding the wait ended, sends the stop that needs the
  manager (the break: `needsManager` left out of the repeat key drops it); a `{ ok: false }` result lets the same stop
  send again (a row of the existing reject test). The stall tests keep their timers (`vi.useFakeTimers`) and assert
  `worker-stalled` with `minutes` and `running`. `stopReportText` and `lastReplyLines` tables stay; `stopReportText`
  gains the two waits-line rows.
- `role-notes.test.ts`: one table over `changed` — running row tagged sends one `role-changed` (`isManager: true`,
  body from `taggedNote`); untagged sends `UNTAGGED_NOTE`; resting row and `quiet` send nothing; an untag landing while
  the tag's rules read sends only the untag. The into-turn, turn-start and dispose tests go.
- `link-notes.test.ts`: the table's rows assert mailbox requests: a running worker's new link, its rules change, its
  release (`managerRowId: null`), a link back to what it was last told (nothing), `quietRowId` (nothing), a resting
  worker (nothing, then a later change after its forget sends against `before`). The send-prefix rows go.
- `review-reminder.test.ts`: the table asserts a `review-reminder` request with `data.rounds`; the failed-send row
  asserts the rounds are reminded again at the next turn end.
- `hooks.test.ts`: the `turn-end` row expects the pinned line.
- `worker-note.test.ts`: the fallback rows expect the pinned lines.
- `move-on-tool.test.ts`: unchanged rows over a `release` fake.
- `managers-store.test.ts`: a row loading a file with a `notifications` key, and one asserting `save` writes only
  `managers` and `workers`; the notification-list rows go.
- `start.test.ts`: the fake chat loses `hold`, `release`, `addSendPrefix`, `noticeSent` and `noticeTakenIn`; the hold
  rows assert the fake mailbox's `hold` and `release` calls (user stop of a real manager, a demo manager not held,
  `moveOn`, untag); one row proves a worker's `chat.turnFinished` reaches the mailbox as `worker-stopped` (hook-up
  once); `notifications_RecordedForManagerRows`, its saved-notifications helpers and the `NOTICE`, `NOTICE_TO_M`,
  `ROLE_NOTICE` and `SENT_ITEM` fixtures go.
- `card-line.test.ts`: the `held` rows take counts (`null`, `0` → `held`, `3` → `held · 3 waiting`).
- `page/start.test.ts`: `cardLine_HeldManager_MoveOnRunsTheCommandForItsRow` and the held rows of
  `cardLine_DrawsAManagersStateAndRedrawsOnChange` set the held count through a `mailbox.views` slot the harness
  publishes, in place of `chat.session`'s `held`, and one row proves a change of that slot redraws the card.

Live checks deferred to `17-final-verification.md`: a worker's finished turn wakes its manager with a `worker-stopped`
envelope (expected); a worker ending with its own subagent running is recorded and does not wake the manager
(low-confidence: new record path); a worker's stop starts a resting manager (low-confidence: changed skip); a user's
stop holds the manager, the card reads `held · N waiting` from the mailbox, and Move on delivers oldest first
(low-confidence: new hold owner and slot); `set_worker_rules` on an idle worker leads its next turn without waking it
(low-confidence: replaced send prefix); a tag mid-turn leads the row's next turn (expected); the review reminder arrives
at a manager's turn end with a held form (expected).

Done when: `npm run typecheck` passes; `grep -rnE "sendIntoTurnOrSend|noticeSent|noticeTakenIn|addSendPrefix|chat\.hold\b|chat\.release\b|MessageNotice|chatroom|chat\.sendTo" src/plugins/managers/main src/plugins/managers/page/card-line.ts` prints nothing; the test gate runs the tests above.
Commit:    one commit for the group

## Proof

Commit 3cf1fcab6 · proof: diff read; wave 3 typecheck and lint pass after d34d3aa65 (fixes) and 86e2e0d49 (oxfmt) · concerns: AGENTS.md ~711 (a running manager gets…) now untrue, left for 16; start-level tests of the process-end forget wiring went with the owed state; a next-turn link or role note may arrive twice if the worker's process restarts before its next turn (task 17 live check); forward-approval.ts still uses chat.sendIntoTurn; page/start.ts header comment wraps mid-sentence
