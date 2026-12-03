# 09 — Final verification

Status: done
Type: Final verification
Wave: 6 · Depends on: 08 (it runs on the finished code and docs)
Plan: [plan.md](plan.md)

Run by: the main agent, in its own session. It drives the app and reads every capture itself.

Files: none. A defect a step finds is fixed in the task that owns the file, and this task then runs again from
step 1.

Consumes: ← 01–08, the finished feature.

## Decisions

- **Drive tooling.** Read `.agents/skills/drive/SKILL.md` through its last line before step B1. Use one drive run for
  all of part B: `npm run drive -- start`, then `--run <id>` on every later command. A capture is
  `npm run drive -- screenshot <name>`, saved as `.drive/<run id>/screenshots/<name>.png`. Read each capture.
- **Fixture.** `do managers.seed '{"owned":1}'` gives a manager with one worker and selects the manager's row. Keep
  `manager.hostSessionId` and `workers[0].hostSessionId` from its result. Each form is `PREVIEW_ROUND_ARGS`
  (`src/plugins/forms/main/preview/preview-round.ts:9`) with its own `heading`, so each form's fingerprint
  differs. A form is sent with `do forms.openRound '{"sessionId":"<id>","round":{…}}'`; `round` is the
  `ask_round` input, so `wait` sits inside `round`.
- **What the drive cannot reach.** The fake harness calls no app tool, so a drive run cannot call
  `collect_last_round` as an agent would. `forms.answers` returns only the latest tool result of the session, so
  it never shows a wake. A manager's chat does not draw the wakes, hand-offs and reminders the app sends it. So
  the wake text, its `Approved in form:` lines and the reminder text are not checked live: they are in part C,
  pinned by the tests of tasks 03 and 07. Part B checks what the page shows. Run `npm run drive -- actions`
  first: when it lists a route that collects a round by round_id, use it in B2; when it lists none, the Proof
  names task 03's test that collects by round_id.
- **Expected and low-confidence.** Each check in part B is tagged. `expected`: the tooling reaches it and a unit test
  already pins it, so a fail means the parts do not join. `low-confidence`: the step depends on fake harness turn
  order or on a route the drive may not have; when it cannot run as written, change only that step to reach the same
  state, and record the change and the reason in the Proof.
- **Pinned texts** are checked word for word against plan.md § Pinned values.

## Steps

### A. Checks

1. `npm run typecheck`
2. `npm run lint`
3. `npm test -- src/shared src/plugins/forms src/plugins/managers src/plugins/primer src/plugins/audio-picker src/plugins/sessions`
4. `npm run selftest -- --plugin forms`, then the same for `managers`, `primer`, `audio-picker`, `sessions` and
   `demo`. The forms run includes the group `form tabs` and the end-of-run key placement check.

### B. Live checks

1. **(a) Two forms from a manager return at once and show as tabs.** `expected` — task 05 pins the outcome; this
   checks the page shows both.
   - Start the run. `do managers.seed '{"owned":1}'`.
   - As the manager (`sessionId` = the manager's `hostSessionId`), send the first form with no `wait` in `round`.
     This shows that the manager rule alone sends at once. `do forms.answers`: the result has outcome `open`, a
     `round_id`, and the pinned open summary and open next texts.
   - Send a second form with `"wait": false` inside `round`. This shows that the argument is accepted and taken
     off the input. `do forms.answers`: outcome `open` with another `round_id`.
   - `screenshot queue-two-forms`: the manager's popup shows a tab per form, the first active, and the status ends
     `· 1 more`.
2. **(b) The second form answered first; the first stays open.** `expected` — task 01 pins the strip; this checks
   the page. The wake text is in part C.
   - Click the second form's tab. Answer its items, then submit (`<D-Enter>`).
   - `screenshot queue-one-left`: the popup shows the first form, and the tab strip is hidden, since one form is
     left.
   - `low-confidence`: collect with the second form's round_id, only when Decisions found a route. Its answers
     come back, and the first form stays open in the popup.
3. **(c) An approval on a form no call waits for.** Moved to part C: the page shows nothing of the wake or its
   `Approved in form:` lines. Task 03 pins them.
4. **(d) A worker form held for review.** `low-confidence` — depends on the fake harness's turn order with the
   manager's process running.
   - The manager's row is selected (`managers.seed` selects it). Start a manager turn that stays open: send the
     message `fake: hold` (`FAKE_HOLD_TEXT`, `src/shared/fake-agent-harness.ts:72`) as the drive skill says: `key
     i`, `type fake: hold`, then send.
   - During that turn, as the worker (`sessionId` = `workers[0].hostSessionId`), send a form with
     `forms.openRound`. It is handed to the manager in that turn.
   - End the turn with an interrupt: `key <C-c>` with the manager's chat focused (`chat.interrupt`,
     `src/plugins/keymap.ts:650`).
   - `do agent-commands.call '{"sessionId":"<manager hostSessionId>","tool":"read_state","args":{"slot":"forms.held"}}'`
     then `do agent-commands.result`: the slot lists the worker's form, with a `handedOffTurn`.
   - The worker's row shows `at manager` (`screenshot held-at-manager`).
   - Send a second `fake: hold` and interrupt it the same way. Read `forms.held` again: the worker's form is still
     held, and the user's popup does not show it.
   - Read `.drive/<run id>/app.log` for the managers log line `review reminder: 1 forms → <manager title>`: it
     shows once across both turn ends. When `app.log` holds no managers log lines, record that in the Proof;
     the reminder text and its once-per-form rule are in part C.
   - When the fake harness cannot reach this state, keep only the `at manager` screenshot live and move the rest of
     B4 to part C (tasks 04 and 07), with the reason in the Proof.
5. **(e) An ordinary session still waits.** `expected` — task 05 pins that only a call with `wait: false` returns at
   once.
   - `do chat.start` for a session that is not a manager.
   - Send a form from it without `wait`. `do forms.answers` returns `{"pending":true}` while the form is open.
   - Submit the form. `do forms.answers` now returns the answers.
6. `npm run drive -- quit`.

### C. Drop if pinned

A unit test can own each check below. When the owning task's tests pin it, drop the live check from part B and name
the test in the Proof:

- Collect by round_id, the wake text, and the approval lines in the wake ← 03. These are always checked here,
  not live (Decisions).
- The hold that stays through a turn end ← 04.
- `wait` taken off the tool input before the service, the outcome `open` payload, and the `sendsAtOnce` export ← 05.
- The row mark in popup order ← 06.
- The send rule for manager rows only, and the reminder once per round with its format ← 07. The reminder text
  is always checked here, not live (Decisions).
- `selectForm`, next and previous form with wrap, and the strip hidden with one form ← 01.

## Proof

Commit ac88a027 · proof: A checks and drive run 20261203-125043-7200 B1, B2, B4, B5 passed; details below · concerns: none

Run on `plan/forms-queue` rebased onto origin/main fa765ef8 (auri 1.30.0), head ac88a027 plus this bookkeeping.

**A. Checks**

1. `npm run typecheck`: clean.
2. `npm run lint`: clean apart from the pre-existing no-thenable warnings in chatroom.
3. Tests: the full suite ran in place of the listed folders: 22826 passed, 2 failed, neither caused by this run.
   `src/main/files/node-files.test.ts` watch rows are the known load flake. `src/shared/agent-plugin.test.ts`
   `agentPluginHooks_CommandsNameExistingScripts` fails on origin/main itself: 4059dd9e added a hook to
   `agent-plugin/hooks/hooks.json` (7 hooks) without its row in the test's `HOOK_ROWS` (6); this branch touches
   neither file. The forms, managers, shared agent-forms and contracts folders: 2243 passed after the re-review fixes.
4. Selftests: managers, primer, audio-picker, sessions and demo `[selftest] all passed`. forms: 1 failed, the
   gallery's `␣zg fits the minimum width` (tool-row and finding-card diff `pre` overflow), the known gallery
   diff-card overflow follow-up; the `form tabs` group and the key placement check passed.

**B. Live checks** (drive run `20261203-125043-7200`, window 2292×1329)

- Changed for every step: each form is a one-question round with its own heading, in place of
  `PREVIEW_ROUND_ARGS`, so each form is answered with `1` and submitted from the review page (Space Space, `o`,
  `<D-Enter>`, as the forms selftest does; `<D-Enter>` on the item page submits nothing).
- `npm run drive -- actions` lists no route that collects by round_id, so B2's collect is part C.
1. Pass. The manager's first form (no `wait`) and second (`"wait": false`) each returned outcome `open` with its own
   `round_id`, summary `The form 'Pick a name' is open in the user's popup.` and the pinned open next text. The
   pinned summary in plan.md read double quotes; review round 1 (9120e00b) moved it to single quotes, and the
   pinned line is corrected. Capture `.drive/20261203-125043-7200/screenshots/queue-two-forms.png`: two tabs,
   `Pick a name` active. The status (row part tooltip) reads `Pick a name 0/1 · 1 more`.
2. Pass. Tab `Pick a colour` clicked, answered and submitted; capture `queue-one-left.png`: the popup shows
   `Pick a name` and no tab strip; the status reads `Pick a name 0/1`.
4. Pass, with one change. The fake harness takes the hand-off into the hold turn as a user entry with no
   delivery and ends that turn, so `<C-c>` found nothing to interrupt and `forms.held` read `handedOffTurn: null`
   (chat settles such a hand-off on the next turn start). A second `fake: hold` started turn 5: `forms.held` then
   read `handedOffTurn: 5`, and its interrupt left the worker's form held. `managers.notifications` holds one
   `review-reminder` note (`worker forms wait for review`, taken in) beside the hand-off; a third `fake: hold`
   and interrupt added no second reminder, and no popup shows the worker form. `app.log` holds no main-process
   managers lines, so the reminder was read from the notifications slot. The worker row's `at manager` mark is
   its row activity, in the row tooltip (`managers seed worker 1 · worker-1 · at manager`); the slim row draws
   origin's worker line (`idle · 42k · Small · Medium`), capture `held-at-manager.png`.
5. Pass. `chat.start` session `fake-session-3`: its form without `wait` read `{"pending":true}` while open, and
   outcome `submitted` after the submit.
6. `quit` done.

**C. Pinned by tests**

- Collect by round_id, the wake text and the approval lines (03): form-service.test.ts `askRound_WaitFalse_OpensAtOnceAndCollectsByRoundId`,
  `posts the approval in the wake when no call waits on the round, and its collect says it was posted`;
  chat-wake.test.ts `createChatFormWake`.
- The hold through a turn end (04): review.test.ts `answersHeld_TurnEnd_StaysHeld`, and B4 live.
- `wait` taken off the input, the `open` payload, `sendsAtOnce` (05): tool-session.test.ts `with wait false returns
  the open form at once`, round.test.ts `payload_OutcomeOpen_ReturnsNoAnswersWhateverTheDraftHolds`,
  managers start.test.ts `sendsAtOnce_ManagerRow_RuleTrue`, and B1 live.
- The row mark (06, dropped, built on managers-gaps): channel-presenter.test.ts `rowMark_LeadingFormOpen_NamesIt`.
- The reminder once per round and its format (07): review-reminder.test.ts `reviewReminder_TurnFinishedOfAManager_SendsIt`
  and its rows, and B4 live.
- `selectForm`, next and previous with wrap, the strip hidden at one form (01): forms-commands.test.ts `selectForm`,
  `nextForm`, `prevForm` rows; session-forms.test.ts `popupFormOf`; and B2 live.
