# 03 — Release with the manager's answers for blank items

Status: not started
Type: Task
Rung: hard · extends a tool contract and the form service's held-answers path, which the saved round and the worker's payload both read
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/forms/main/review-tools.ts` · modify `src/plugins/forms/main/tool-definitions.ts` · modify `src/plugins/forms/main/forms-tools.golden.txt` · modify `src/plugins/forms/main/mcp-wording.ts` · modify `src/plugins/forms/main/round.ts` · modify `src/plugins/forms/main/review.ts` · modify `src/shared/agent-forms/form-service.ts` · modify `src/contracts/agent-forms.ts` · test `src/plugins/forms/main/review.test.ts` · test `src/plugins/forms/main/round.test.ts` · test `src/plugins/forms/main/mcp-wording.test.ts` · test `src/shared/agent-forms/form-service.test.ts`
Trees:     wigley-ai-gui@mgr-retro-1216 (worktree `/Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-mgr-retro-1216`)
Consumes:  none
Produces:  `release_round` input `{ round_id: string, answers?: Array<{ kind, index, entry: { choice, action?, notes? }, research, cite: string }> }`
           a held-answers release on the forms holds contract (`src/contracts/agent-forms.ts`, the `AgentFormHolds` family) that takes the merged body and the review, beside today's `releaseAnswers`
Decisions:
- `answers` is optional. Without it `release_round` behaves exactly as today.
- Each entry names an item by `kind` and `index` as `answer_round` does, and its `entry` and `research` take
  `answer_round`'s shapes; reuse `answerEntryOf`, `answerEntries`, `researchedEntries`, `reviewOf` and
  `reviewAnswerOf` in `review-tools.ts` rather than new parsers. `cite` is required on each entry: one line naming the
  source, saved as the item's `notes` text the worker reads.
- Refuse the whole call, naming each offending item, when an entry names an item whose user status is not
  `untouched` (use `kind.status(...) === 'untouched'`, as `pickText` in `review.ts` does), names an item twice, picks
  a choice that approves an action, or targets a look sign-off, a memory review or the app's repeat question (the
  same refusals `answer_round` makes).
- The merged body marks each filled item `settled_by: "reviewer"`; the round's `answered_by` stays `"user"`, so the
  saved round and the worker's `collect_last_round` say per item who answered. `shownBodyOf` already hides
  `settled_by` entries from the user's view; the worker's payload (`roundPayload`, `answersResult`/`settledResult`)
  must carry `settled_by: "reviewer"` on exactly the filled items.
- The service path: `finishHeld` does not fit (it matches a form held before the user and marks the whole round the
  reviewer's). Add a held-answers release variant that records the review (`store.reviewed`, as `finishHeld` does)
  and then releases the merged body through `releaseSubmit`.
- `release_round`'s tool description (in `tool-definitions.ts`) adds one sentence: `answers` fills items the user left
  blank when the user's note hands them to the manager, each saved as the manager's answer with its cite. Update
  `forms-tools.golden.txt` to match.
- `answersHandOffText`'s `Next:` line in `review.ts` names the new option: `release_round` with `answers` for items
  the user left blank and handed to you in a note.
GIVEN held answers where question 2 is untouched WHEN `release_round` runs with an answer for question 2 THEN the worker's payload has question 2 with the manager's choice, `settled_by: "reviewer"` and the cite as notes, the other answers unchanged, and `answered_by` absent
GIVEN held answers where question 1 is answered WHEN `release_round` names question 1 in `answers` THEN it refuses naming question 1 and releases nothing
GIVEN a release with no `answers` WHEN it runs THEN the saved round and payload equal today's
Tests:     `review.test.ts`: one table test for `release_round` with answers (fills an untouched item; refuses an answered
           item; refuses a duplicate; refuses an approving choice; no answers is unchanged). `round.test.ts` /
           `mcp-wording.test.ts`: a row asserting `settled_by: "reviewer"` on only the filled item.
           `form-service.test.ts`: the new release variant records the review and releases the merged body.
           `tool-definitions.test.ts` passes against the updated golden file.
Done when: compiles (`npm run typecheck` or the vitest typecheck); the test gate runs the tests above
Commit:    one commit for the group

## Premises

## Proof
