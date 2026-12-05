# 09 — Final verification

Status: not started
Type: Task
Wave: 4 · Depends on: 08 (it checks the finished tree)
Plan: [plan.md](plan.md)

Files:     none
Consumes:  the committed tree after 08
Produces:  the live-check results in the Run log
Decisions:
- Risk tier: the change reaches the shared forms service and the saved round file, so it earns the filtered
  self-test runs below; no drive run, since no task changes what the app shows (a settle draws through the existing
  notice card).
- No new self-test step: the settle, the form send-back and the research check are main-side logic the forms
  `start.test.ts` drives end to end through the real service (task 07). The forms `presenter route` group's route
  does not review (no chat row), so the research check never refuses its rounds.
Checks:
1. `npm run selftest -- --plugin forms` — expected pass: every group, `presenter route` and `review` included.
   Confirms the body hooks and the research wrapper leave unreviewed forms unchanged.
2. `npm run selftest -- --plugin managers` — expected pass: `tag and attach`, `fold, answers and untag`,
   `attach a connected session`. These groups drive tags, the hub and attach. They start no worker process, so they
   do not read the worker note, its research index or the hook lines. The check confirms only that task 02's seam
   and wiring and task 03's hook lines leave those managers flows working in a live app.
3. `npm run lint` — expected pass: `lint:changelog` (Unreleased lines from 02, 03, 05, 06, 07) and
   `lint:boundary` (no personal name in the new files).
Dropped (a test pins it): the settle path end to end (`passRound_Settle_ShowsANoticeAndReturnsTheSettledAnswer`),
the form send-back cap (`sendBackRound_FormSendBack_CapsAtTwoPerHeading`), the research refusal
(`askRound_RoutedWithoutResearch_IsRefused`), the research index block (managers `start.test.ts`, task 02).
Not checked: a real manager reviewing a real worker's form in the user's app (the user's own run); the worker note's
research index and the switch lines in a live app (only the unit tests named above pin them).
Done when: each check above passed, or its failure is fixed and the check passed again.

## Proof

