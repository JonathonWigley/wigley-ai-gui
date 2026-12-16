# 03 — Release with the manager's answers for blank items

Status: done
Type: Task
Rung: hard · extends a tool contract and the form service's held-answers path, which the saved round and the worker's payload both read
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/forms/main/review-tools.ts` · modify `src/plugins/forms/main/tool-definitions.ts` · modify `src/plugins/forms/main/forms-tools.golden.txt` · modify `src/plugins/forms/main/mcp-wording.ts` · modify `src/plugins/forms/main/round.ts` · modify `src/plugins/forms/main/kinds/answer-results.ts` · modify `src/plugins/forms/main/review.ts` · modify `src/shared/agent-forms/form-service.ts` · modify `src/contracts/agent-forms.ts` · test `src/plugins/forms/main/review.test.ts` · test `src/plugins/forms/main/round.test.ts` · test `src/plugins/forms/main/mcp-wording.test.ts` · test `src/shared/agent-forms/form-service.test.ts` · test `src/plugins/forms/main/start.test.ts`
Trees:     wigley-ai-gui@mgr-retro-1216 (worktree `/Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-mgr-retro-1216`)
Consumes:  none
Produces:  `release_round` input `{ round_id: string, answers?: Array<{ kind, index, entry: { choice, action? }, research, cite: string }> }`
           `AgentFormHolds.releaseAnswersWith(formId: string, body: <the held body type>, review: <the review type finishHeld saves>): 'released' | 'not-held'` in `src/contracts/agent-forms.ts`
Decisions:
- `answers` is optional. Without it `release_round` behaves exactly as today. `release_round`'s `inputSchema` in
  `tool-definitions.ts` (`additionalProperties: false`) gains the `answers` property, each item with `kind`, `index`,
  `entry`, `research` and `cite`; `RELEASE_ARGS_TEXT` in `review-tools.ts` (line 117), its exact-text check in
  `src/plugins/forms/main/start.test.ts` (near line 2678), and `forms-tools.golden.txt` follow.
- `releaseRound` takes the calling `AgentSession`, not only its id, so `reviewOf` can read the caller's session.
- Reading: an absent `answers` reads as none (`readAnswers` returns null on absence, so this path has its own
  reader). Each entry is parsed with `answerEntryOf`; its `research` is required and parsed per entry with
  `parseReviewResearch` (`researchedEntries` demands research for every item of the round, so it does not fit);
  `cite` is required and non-blank. An `entry.notes` is refused: the cite is the manager's note.
- Index space: `index` is the item's number in the Answers list the manager read in the hand-off (the whole round,
  `wholeOf` numbering). The merge maps it to the held shown body's index. An item that is not among a returned round's
  shown items is refused (the user was not asked it this time).
- Refuse the whole call, naming each offending item, and release nothing (the form stays held) when an entry:
  names an item whose user status is not untouched (`kind.status?.(result) ?? 'untouched'`, as `pickText` in
  `review.ts` reads it); names an item twice (`itemsNamed`); names a kind that takes no answer, the app's repeat
  question, an approving choice or a pick of nothing (`answerEntries`' refusals); is out of range; or has a blank cite.
  A round with a look sign-off or a memory review (`userOnly`) is refused as a whole, as `answerRound` does.
- The filled item's notes: the user's own note on that item, a newline, then the cite; the cite alone when the user
  wrote none. A `dont_ask` press the user made on the item is kept.
- Who answered: the body carries a list of reviewer-filled items (`{ kind, index }`), kept through `readFormBody`
  (`round.ts`, which today keeps only `note`, each kind's body key and the probe picks, so it gains this key) and
  the saved body (`bodyToSave` / `savedBody`), and `answersResult` adds `settled_by: "reviewer"` to exactly those
  results (`readAnswerEntry` drops unknown entry fields, so the mark cannot ride on the entry). The round's
  `answered_by` stays `"user"`. `shownBodyOf` keeps the user's view free of the mark.
- The service path: `finishHeld` does not fit (it matches a form held before the user and marks the whole round the
  reviewer's). `releaseAnswersWith` saves the review (`store.reviewed`, as `finishHeld` does), then calls
  `releaseSubmit` with `{ ...held, body }`, ending the form as answered by the user. The one implementer is
  `form-service.ts` (beside `releaseAnswers`); `review-tools.ts` calls it. The `review.test.ts` fake is a partial cast
  (`as AgentFormHolds`), so add the method to it by hand: the compiler will not ask.
- `release_round`'s tool description (in `tool-definitions.ts`) adds one sentence: `answers` fills items the user left
  blank when the user's note hands them to the manager, each saved as the manager's answer with its cite.
- `answersHandOffText`'s `Next:` line in `review.ts` names the new option: `release_round` with `answers` for items
  the user left blank and handed to you in a note.
GIVEN held answers where question 2 is untouched WHEN `release_round` runs with an answer for question 2 THEN the worker's payload has question 2 with the manager's choice, `settled_by: "reviewer"` and the cite as notes, the other answers unchanged, and `answered_by` absent
GIVEN held answers where question 2 is untouched with a user note WHEN `release_round` fills it THEN its notes are the user's note, a newline, then the cite
GIVEN held answers where question 1 is answered WHEN `release_round` names question 1 and question 2 in `answers` THEN it refuses naming question 1, releases nothing, and the form stays held
GIVEN a release with no `answers` WHEN it runs THEN the saved round and payload equal today's
Tests:     `review.test.ts`: one table test for `release_round` with answers: fills an untouched item; joins a user note
           and the cite; refuses an answered item; a duplicate; an approving choice; a kind that takes no answer; the
           repeat question; a blank cite; an out-of-range index; an `entry.notes`; a look round; a mixed call (one
           valid, one answered) releasing nothing; a returned round, filled by its Answers number; no answers is
           unchanged. `round.test.ts`: a row asserting `settled_by: "reviewer"` on only the filled item, and that the
           saved body keeps the filled list. `mcp-wording.test.ts`: the golden file (`toMatchFileSnapshot`, near line
           1145) matches the new schema and description. `form-service.test.ts`: `releaseAnswersWith` records the
           review and releases the merged body; `not-held` for a form not held.
Done when: compiles (`npm run typecheck` or the vitest typecheck); the test gate runs the tests above
Commit:    one commit for the group

## Premises

| Premise | Tree | Kind | Verdict | Evidence |
|---|---|---|---|---|
| `release_round` today takes only `round_id` and sends the held answers on unchanged | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/tool-definitions.ts` 503–513 (`additionalProperties: false`, `required: ['round_id']`); `src/plugins/forms/main/review-tools.ts` 1391–1410 (`releaseRound` calls `service.releaseAnswers`) |
| `RELEASE_ARGS_TEXT` lives in `review-tools.ts` (task text corrected) | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/review-tools.ts` 117 defines it (`${ROUND_RELEASE_TOOL} takes round_id (string).`); `src/plugins/forms/main/mcp-wording.ts` holds only `ROUND_RELEASE_TOOL` (23). `src/plugins/forms/main/start.test.ts` 2678 also asserts the literal `'release_round takes round_id (string).'`, and that test file is not in Files |
| `release_round`'s description lives in `tool-definitions.ts` | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/tool-definitions.ts` 242–248 (`RELEASE_ROUND_DESCRIPTION`), used at 505 |
| `forms-tools.golden.txt` holds the `release_round` definition | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/forms-tools.golden.txt` 686–700 |
| `mcp-wording.test.ts` checks the tools against the golden file with `toMatchFileSnapshot` near line 1145 | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/mcp-wording.test.ts` 1138–1146 (`formsTools` plus `reviewToolDefinitions`) |
| `releaseRound` takes only the caller's id today, and `reviewOf` needs an `AgentSession` | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/review-tools.ts` 1391 (`releaseRound(callerId: string, …)`), 1454 (`releaseRound(caller.id, args)`), 468–480 (`reviewOf(caller: AgentSession, …)` reads `caller.info.sessionId`) |
| `readAnswers` returns null when `answers` is absent | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/review-tools.ts` 382–385 |
| `answerEntryOf` builds an entry from an answer's reviewer fields | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/review-tools.ts` 434–443; `ANSWER_ENTRY_FIELDS` 124–129 (`choice`, `action`, `not_applicable`, `notes`) |
| `parseReviewResearch` parses one entry's research | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/kinds/research-field.ts` 89; called per entry with an item path in `src/plugins/forms/main/review-tools.ts` 696–700 |
| `researchedEntries` demands research for every item of the round | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/review-tools.ts` 684–713 throws on any item `itemsLackingResearch` (659–679) finds over the whole round |
| the hand-off's Answers list numbers items in the whole round (`wholeOf`) | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/review.ts` 810–823 (parts built from `wholeOf(kinds, answers.form, answers.body)`), 299–313 (`<noun> <n>` per kind); `src/plugins/forms/main/round.ts` 512–545 (`wholeOf`) |
| a returned round's held body is in the shown round's index space, so a whole-round index maps to a shown one | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/round.ts` 423–470 (`returnedRound` shows only callout items, `returnedIndexesOf`), 512–545 (`wholeOf` maps shown entries to whole indexes); `src/plugins/forms/main/review-tools.ts` 1421 |
| `pickText` reads user status as `kind.status?.(result) ?? 'untouched'` | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/review.ts` 282–297 (line 289); `status` optional in `src/plugins/forms/contract.ts` 691 |
| `itemsNamed` refuses a duplicate and an out-of-range index | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/round.ts` 994–1036 ("is not in the round…", "is listed twice in …") |
| `answerEntries` refuses a kind that takes no answer, the repeat question, an approving choice and a pick of nothing | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/review-tools.ts` 530–580 (`!kind.spec.answerable`, `isRepeatQuestion`, `approvesAnyChoice`, status `'untouched'` → "answers nothing") |
| `answerRound` refuses a round with a look sign-off or a memory review (`userOnly`) as a whole | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/review-tools.ts` 1331–1348 (`roundLooks`, `userOnlyItemNames`); `src/plugins/forms/main/round.ts` 106–115; `src/plugins/forms/main/kinds/memory-review/memory-review-format.ts` 278 (`userOnly: true`) |
| an answer entry carries the user's `notes` and `dont_ask` press | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/kinds/answer-results.ts` 18–33 (`readAnswerEntry`), 87–103 (`addNotesAndDontAsk`) |
| `readAnswerEntry` drops unknown entry fields | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/kinds/answer-results.ts` 18–33 builds the entry from fixed fields only |
| `readFormBody`, `bodyToSave` and the type's `savedBody` are the body's read and save path | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/round.ts` 308–325 (`readFormBody` keeps only `note`, each kind's body key and the probe picks, so a new top-level list needs explicit plumbing there); `src/shared/agent-forms/form-service.ts` 551–557 (`bodyToSave` → `type.savedBody`); `src/plugins/forms/main/round-type.ts` 109 (`savedBodyOf`) |
| `answersResult` builds each item's result in `round.ts` | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/round.ts` 602–640; `settledResult` 568–571 is today's only `settled_by` source |
| `roundPayload` omits `answered_by` when the round is the user's | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/mcp-wording.ts` 294–313 |
| `shownBodyOf` keeps reviewer-marked answers out of the user's view | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/round.ts` 769–809 (drops entries with `settled_by`; copies other top-level keys, then `readFormBody`) |
| `finishHeld` matches a form held before the user and marks the round the reviewer's | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/shared/agent-forms/form-service.ts` 2460–2473 (`heldUnlessDetached`, `endForm(…, 'reviewer')`) |
| `store.reviewed` records a review, as `finishHeld` does | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/shared/agent-forms/form-service.ts` 2466 |
| `releaseSubmit` ends the form answered by the user and takes `{ ...held, body }` | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/shared/agent-forms/form-service.ts` 1341–1348 (`HeldSubmit<Body>` 90–93, `endForm(…, held.body, 'user')`); `releaseAnswers` 2495–2502 reaches `owned.held` |
| `AgentFormHolds` in `src/contracts/agent-forms.ts` holds `releaseAnswers` and `finishHeld` | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/contracts/agent-forms.ts` 198–240 |
| `form-service.ts` is the one implementer of `AgentFormHolds` (task text corrected) | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/review.ts` 544 and 613 consume `deps.holds()` and call `service.releaseAnswers`; the implementer is `src/shared/agent-forms/form-service.ts` 2431 (return type) with `releaseAnswers` at 2495, which the task's Files do list |
| the test fakes found by `grep -rn releaseAnswers src` implement `AgentFormHolds` | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/review.test.ts` 1011–1020 (a partial object cast `as AgentFormHolds<Round, FormBody>`, so it compiles without the new member), 1393, 1446, 1603; `src/shared/agent-forms/form-service.test.ts` 2733–2746 use the real service |
| `answersHandOffText`'s `Next:` line names `release_round` | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/review.ts` 398–426; asserted in `src/plugins/forms/main/review.test.ts` 668 and `src/plugins/forms/main/start.test.ts` 2707 |
| the files to modify and the four test files exist | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/forms/main/review-tools.ts`, `tool-definitions.ts`, `forms-tools.golden.txt`, `mcp-wording.ts`, `round.ts`, `kinds/answer-results.ts`, `review.ts`, `src/shared/agent-forms/form-service.ts`, `src/contracts/agent-forms.ts`, and `review.test.ts`, `round.test.ts`, `mcp-wording.test.ts`, `src/shared/agent-forms/form-service.test.ts` all present at 8d9c62fa9 |
| `npm run typecheck` exists | wigley-ai-gui@mgr-retro-1216 | tree | holds | `package.json` 22 (`tsc --noEmit`) |

## Proof

Commit 687d35ee6 · proof: diff read: release_round answers schema, releaseAnswersWith in contract and service, reviewer_filled body key through read/whole/saved/shown, settled_by on filled results; tsc --noEmit clean at 687d35ee6 · concerns: golden file hand-written (first mcp-wording test run checks it); long release_round description sentence; answerEntries/roundRefusal split for reuse; readFormBody now always returns a fresh object; mcp-wording.ts untouched
