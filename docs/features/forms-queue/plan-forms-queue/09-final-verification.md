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
  `manager.hostSessionId` and `workers[0].hostSessionId` from its result. Copy each round's shape from
  `src/plugins/forms/main/fixtures.ts`, with its own heading.
- **What the drive cannot reach.** The fake harness calls no app tool, so a drive run cannot call
  `collect_last_round` as an agent would. Run `npm run drive -- actions` first: when it lists a route that collects
  a round by round_id, use it in B2. When it lists none, B2 checks the wake text in the session's transcript or the
  drive log, and the Proof names task 03's test that collects by round_id.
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
   - As the manager (`sessionId` = the manager's `hostSessionId`), send the first form with `wait: false`, then
     `do forms.answers`: the result has outcome `open`, a `round_id`, and the pinned open summary and open next texts.
   - Send a second form the same way. `do forms.answers`: outcome `open` with another `round_id`.
   - `screenshot queue-two-forms`: the manager's popup shows a tab per form, the first active, and the status ends
     `· 1 more`.
2. **(b) The second form answered first; the wake names its round.** `low-confidence` — the drive may have no
   collect route (Decisions).
   - Click the second form's tab. Answer its items, then submit (`<D-Enter>`).
   - Read the wake the manager's session gets: it is the pinned wake text with the second form's heading and
     round_id.
   - Collect with that round_id (route from Decisions, if any): its answers come back; the first form stays open in
     the popup.
3. **(c) An approval on a form no call waits for.** `expected` — task 03 pins the approval lines; this checks they
   reach the wake.
   - As the manager, send a form with `wait: false` whose item has a choice tagged `approves`.
   - Pick that choice and submit.
   - The wake holds the pinned wake text, then an `Approved in form:` line for the pick.
4. **(d) A worker form held for review; one reminder.** `low-confidence` — depends on the fake harness's turn order
   with the manager's process running.
   - The manager's process runs, and the manager's own form is open in its popup.
   - As the worker (`sessionId` = `workers[0].hostSessionId`), send a form. It is handed to the manager in its turn.
   - End the manager's turn with no review.
   - `do agent-commands.call '{"sessionId":"<manager hostSessionId>","tool":"read_state","args":{"slot":"forms.held"}}'`
     then `do agent-commands.result`: the slot lists the worker's form.
   - The worker's row shows `at manager` (`screenshot held-at-manager`).
   - The manager's session gets the pinned reminder text once, naming the worker's form.
   - End a second turn with no review: no second reminder arrives.
5. **(e) An ordinary session still waits.** `expected` — task 05 pins that only a call with `wait: false` returns at
   once.
   - `do chat.start` for a session that is not a manager.
   - Send a form from it without `wait`. `do forms.answers` returns `{"pending":true}` while the form is open.
   - Submit the form. `do forms.answers` now returns the answers.
6. `npm run drive -- quit`.

### C. Drop if pinned

A unit test can own each check below. When the owning task's tests pin it, drop the live check from part B and name
the test in the Proof:

- Collect by round_id, the wake text, and the approval lines in the wake ← 03.
- The hold that stays through a turn end ← 04.
- `wait` taken off the tool input before the service, the outcome `open` payload, and the `sendsAtOnce` export ← 05.
- The row mark in popup order ← 06.
- The send rule for manager rows only, and the reminder once per round with its format ← 07.
- `selectForm`, next and previous form with wrap, and the strip hidden with one form ← 01.

## Proof

<written by wigley:make: each step's result, each capture's path, each changed step and its reason, each dropped
check and the test that pins it>
