# 09 — Final verification

Status: not started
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

<written by wigley:make: each step's result, each capture's path, each changed step and its reason, each dropped
check and the test that pins it>
