# 03 — Manager hook lines

Status: done
Type: Task
Rung: standard · pinned copy in the existing `createManagerHooks` lines, as `src/plugins/managers/main/hooks.ts` has them
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/managers/main/hooks.ts` · test `src/plugins/managers/main/hooks.test.ts`
Bookkeeping: `CHANGELOG.md` — one line under `## Unreleased` › `### Changed`: a manager's review hand-off names the
per-item settle and the form send-back.
Consumes:  nothing
Produces:  the two `before-user` switch lines of `createManagerHooks`, text below
Decisions:
- Only the two switch lines change. The review pointer, `after-user` and `turn-end` lines stay. `review-reminder.ts`
  stays: its text already names `send_back_round`, and `docs/features/managers/design.md` quotes it verbatim.
- Each line keeps its opening `Answers forms switch: on.` / `Answers forms switch: off.`, which
  `src/plugins/managers/main/start.test.ts` matches.
- Pinned text, switch on:
  `Answers forms switch: on. You may answer a whole form with answer_round when you are sure of every item, design and scope questions included. Otherwise pass it with pass_round: settle in items each item a source answers by the settle test in auri:forms, and send your picks for the rest as recommendations. Send it back with send_back_round and a note when an item needs research nobody did. A form holding a look sign-off is never answered with answer_round: run the look critic, then call pass_round or send_back_round with its verdict in looks.`
- Pinned text, switch off:
  `Answers forms switch: off. You may answer a whole form with answer_round only when every item settles from a source by the settle test in auri:forms, or is an unblock or approval question you are sure of. Otherwise pass it with pass_round: settle in items each item a source answers, and send your picks for the rest as recommendations. Send it back with send_back_round and a note when an item needs research nobody did. A form holding a look sign-off is never answered with answer_round: run the look critic, then call pass_round or send_back_round with its verdict in looks.`
GIVEN the switch off WHEN a form reaches the manager before the user THEN the first hook line is the pinned off text.
Tests:     update `SWITCH_ON` and `SWITCH_OFF` in `hooks.test.ts`; the `createManagerHooks` table checks them.
Done when: compiles; the test gate runs `hooks.test.ts` and managers `start.test.ts`.
Commit:    one commit for the group

## Proof

Commit f154cfc84 · proof: diff read: both switch lines match the pinned text; wave 1 tsc clean · concerns: none
