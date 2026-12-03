# 07 — Managers: send rule and review reminder

Status: done
Type: Task
Rung: deep · crosses chat turn ends, `forms.held` changes and the hand-off settle through async ordering, and wires a new cross-plugin dependency
Wave: 5 · Depends on: 04, 05 (04: `HeldRound.handedOffTurn` and `heading`; 05: `FormsMainExports.sendsAtOnce`)
Plan: [plan.md](plan.md)

Two things in the managers plugin. First, a manager session sends forms at once: the managers plugin registers
a `sendsAtOnce` rule with the forms plugin. Second, since a held worker form no longer leaves at the manager's
turn end (task 04), the manager gets one reminder for each held form it has not reviewed.

Line numbers are from this tree at f5dc1d89. Re-read each line before you edit it.

Files:
- create `src/plugins/managers/main/review-reminder.ts`
- create `src/plugins/managers/main/review-reminder.test.ts`
- modify `src/plugins/managers/main/start.ts`
- modify `src/plugins/managers/manifest.ts`
- test `src/plugins/managers/main/start.test.ts`

Consumes:
- ← 04: `HeldRound` in `src/plugins/forms/contract.ts` with `heading: string` and `handedOffTurn: number | null`.
- ← 05: `FormsMainExports.sendsAtOnce(rule: (sessionId: string) => boolean): Disposable` and `formsMainKey`
  (`src/plugins/forms/contract.ts:820`).

Produces (in `src/plugins/managers/main/review-reminder.ts`; only managers start.ts reads them):
```ts
export interface ReviewReminderDeps {
  // A row in the real state's managers; demo managers are left out.
  isManager(rowId: string): boolean;
  held: KeyedSlotReader<readonly HeldRound[]>;
  chat: Pick<ChatMainExports, 'send' | 'sendIntoTurn'>;
  title(rowId: string): string;
  now(): number;
  log: PluginLog;
}
export function reviewReminderText(
  forms: readonly { heading: string; workerTitle: string; roundId: string }[],
): string;
export function createReviewReminder(deps: ReviewReminderDeps): {
  finished(event: { sessionId: string; how: 'idle' | 'rested'; turn: number }): void;
  dispose(): void;
};
```

How the parts connect:
- A plugin gets another plugin's main exports with `api.dependency(key)`. The manifest's `dependsOn.main` must
  list that plugin; `reads` covers slots and events only. In `src/plugins/managers/manifest.ts` (48-53), move
  `'forms'` from `reads.main` to `dependsOn.main`; `reads.page` keeps `'forms'`. One list per dependency is the
  tree's practice: plan-managers-gaps task 11 moved `workflow` from `reads.main` to `dependsOn.main` the same
  way, since main calls its exports. This makes no cycle: forms depends on `sessions` and `chat` only. In the
  manifest's header comment (33, "reads `forms` for the held rounds…"), say that main calls the forms exports
  (the send rule) and reads its held slot.
- A manager is a row in the real state: `Object.hasOwn(real.managers, rowId)`, as `isManager` at start.ts:233
  and 599.
- The worker title comes from `titleOf(rowId)` (start.ts:173-181), as the stop reports use it (`title: titleOf`,
  208). The keys of `forms.held` are the owner row ids, so the worker of a held round is its key.
- A manager is told with `sendIntoTurnOrSend(chat, rowId, text, notSent, notice)`
  (`src/plugins/managers/main/send-into-turn-or-send.ts`), as `stop-reports.ts` does.

Decisions:
- Send rule: in start.ts, after the dependencies at 128-130, call
  `api.dependency(formsMainKey).sendsAtOnce((rowId) => Object.hasOwn(real.managers, rowId))`. The consumer's
  track disposes it at the plugin's stop. Demo managers do not send at once.
- Before the managers file loads, `real.managers` is `EMPTY_MANAGERS_STATE` (start.ts:140; the load is `loaded`,
  702). An `ask_round` from a manager in that window waits, as it does today. This is accepted: the load runs on
  the first `changes` step, before a restored session's agent turn. The rule does not wait for the load.
- Reminder, on `chat.turnFinished` of `sessionId`:
  - Skip when `isManager(sessionId)` is false.
  - Skip when `how === 'rested'`: the process stop releases the holds (task 04 keeps that release).
  - Gather every held round across `held.all()` with `presentIn === sessionId`,
    `handedOffTurn !== null && handedOffTurn <= turn`, and a `roundId` not in the reminded set.
  - When none, do nothing. Else send one message with `reviewReminderText`, and add each `roundId` to the
    reminded set.
  - Keep each manager's last finished turn in memory for the late hand-off rule below.
- Late hand-off: a hand-off can resolve with a turn that has already finished. Then no later turn end may come
  soon. On a `held.on` change, when a round for a manager has `handedOffTurn <= ` that manager's last finished
  turn and is not reminded, send the reminder at once for it. This keeps the case today's code handled
  (review.ts `hasTurnEnded`).
- The reminded set holds round ids in memory only. On a `held.on` change, drop each reminded id that no longer
  appears in `held.all()`. A restart may remind once more; that is accepted.
- Order of `<list>`: by worker key in `held.all()` order, then by the order of that worker's held rounds.
- Notice: the message carries a `MessageNotice` `{ id: \`review-reminder:${managerId}:${now()}:${count++}\`,
  from: 'Forms', kind: 'note', summary: 'worker forms wait for review' }`, so it shows like the stop reports.
  If the main agent prefers no notice, drop it; the plan does not pin one.
- `notSent` logs `review reminder not sent to <manager title>: <reason>`, and removes that send's round ids from
  the reminded set. So the next turn end of the manager (or the next `held.on` change) reminds of them again.
  `sendIntoTurnOrSend` calls `notSent` when `sendIntoTurn` rejects, or when its fallback `send` rejects
  (send-into-turn-or-send.ts:17-20). A sent one logs `review reminder: <n> forms → <manager title>`.
- Wire it in start.ts beside `createStopReports` (676-687): build it with `isManager`, `held` (135), `chat`,
  `titleOf`, the clock and `log`. The `chat.turnFinished` handler (688-691) calls `reminder.finished(event)` too.
  Dispose it at the plugin's stop, as the other `on` listeners are.

Pinned value (plan.md, verbatim):
`Worker forms wait for your review: <list>. Review each with pass_round or answer_round (before the user) or release_round or return_round (after the user). This reminder comes once per form.`
Each `<list>` entry is `"<heading>" from <worker title> (round_id <id>)`, joined with `; `.

GIVEN a manager with two held worker forms taken in at turn 4, WHEN turn 4 finishes idle, THEN the manager gets
one message naming both forms.
GIVEN that, WHEN turn 5 finishes with the same holds, THEN no message is sent.
GIVEN a held form with `handedOffTurn: null`, WHEN the turn finishes, THEN it is not named.
GIVEN a hand-off that resolves with turn 4 after turn 4 finished, THEN the reminder is sent at once.
GIVEN a reminded round that leaves `forms.held` and comes back with the same id, THEN it is reminded again.
GIVEN a worker, or a demo manager, WHEN its turn finishes, THEN no reminder is sent.
GIVEN a manager's process stop (`how: 'rested'`), THEN no reminder is sent.
GIVEN a reminder whose send fails, WHEN the manager's next turn finishes with the same holds, THEN the reminder
is sent again.
GIVEN a manager row, WHEN the agent calls `ask_round` in it, THEN the call returns outcome `open` at once. No
test in this task calls `ask_round`: task 05's `sendsAtOnce_RuleNamesSession_OpenReturnsAtOnce` pins that a true
rule returns `open`, and this task's `sendsAtOnce_ManagerRow_RuleTrue` pins that the rule is true for a manager
row. Task 09 checks the whole path live.

Tests:
- `review-reminder.test.ts`, `reviewReminderText`: rows one form and two forms; assert the whole pinned text.
  Break caught: the wording or the `; ` join drifts.
- `review-reminder.test.ts`, `reviewReminder_TurnFinished`, an it.each over the GIVEN lines above (all but the
  last). Each row asserts the messages sent (count and text). In the failed-send row, `sendIntoTurn` rejects on
  the first turn end; the row asserts the `review reminder not sent to …` log line and a second send attempt at
  the next turn end. Break caught: a reminder repeats, is missed, is lost after a failed send, names an untaken
  form, or reaches a worker, demo manager or stopped manager.
- `start.test.ts`: add a `fakeDependency(formsMainKey, …)` that records the registered rules (the pattern at
  250-345). New test `sendsAtOnce_ManagerRow_RuleTrue`: the plugin starts and registers its rule through the
  double's `sendsAtOnce`; each row calls the recorded rule with one session id. Rows: the manager's row id →
  true; a worker's → false; a demo manager's → false; plugin stopped → the rule's `Disposable` was disposed. Break caught: the rule is not registered, names the wrong rows, or
  outlives the plugin.
- `start.test.ts`: one test that a manager's `chat.turnFinished` with a taken-in hold sends the reminder through
  `sendIntoTurn`, next to `stopReport_TurnFinishedOfAWorker_SendsItsManager` (1004). Break caught: the reminder
  is not wired.

Done when:
- `npm run typecheck` passes.
- `review-reminder.test.ts` and managers `start.test.ts` pass.
- A live manager run with a held worker form and the reminder is in task 09.

Changelog: Manager sessions send forms without waiting, and a manager gets one reminder for each worker form
that waits for its review.

Commit: one commit for the group

## Proof

Commit 8df12b84 · proof: diff read (rule registered after the empty state, reminder fed by chat.turnFinished and forms.held, disposed at stop; manifest moves forms to dependsOn.main); typecheck; full suite 22469 pass, 1 node-files watch flake (untouched) · concerns: demo exclusion of the reminder rests on isRealManager, pinned only for the rule; extra rows beyond GIVENs (later running turn, another manager's hold, process end then held change); DueForm not exported; edited comment lines in managers manifest.ts and start.ts run past the file's wrap width
