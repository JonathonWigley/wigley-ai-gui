# 06 — Hand-off images and look lines

Status: done
Type: Task
Rung: deep · makes the review hold's hand-off wait on an async store read, against holds that end or move meanwhile
Wave: 3 · Depends on: 01, 03, 05
Plan: [plan.md](plan.md)

Files:
- modify `src/plugins/forms/main/review.ts`
- modify `src/plugins/forms/main/start.ts`
- test `src/plugins/forms/main/review.test.ts`
- test `src/plugins/forms/main/start.test.ts`

Consumes:
- `images?(item: Item, homeDir: string | null): readonly MarkdownImage[]` on `MainItemKind` ← 01
- `lookOf(kind: MainItemKind, item: unknown): QuestionLook | null` ← 01
- `MAX_SEND_BACKS`, `LookVerdicts.sendBacksOf(workerRow: string, look: string): Promise<number>` ← 03
- `createForms` returns `lookVerdicts: LookVerdicts` in `src/plugins/forms/main/start.ts` ← 05
- `ROUND_SEND_BACK_TOOL` in `mcp-wording.ts` ← 05

Produces:
- `HandOff` in `review.ts` gains `homeDir: string` and `sendBacksUsed: ReadonlyMap<string, number>` (look title → send-backs used)
- `createReviewHold` deps gain `homeDir: string` and `sendBacksOf(workerRow: string, look: string): Promise<number>`

Decisions:
- **The two blocks** sit after the items lines (or the saved-round pointer) and before the hook lines, in
  `handOffText`'s `write`, in both its full and its pointer form; a block with no entries is left out. Exact lines:
  - `Images:` then, per item with images, in kind then item order:
    `` `- ${kind.noun} ${n} "${title}": ${parts.join(' · ')}` `` where each part is `` `${role} ${image.path}` ``,
    `role` `reference` when `isReference`, else `render`, images from `kind.images?.(item, hand.homeDir)` in order. An
    item whose `title` field is not a string (a plugin kind's) writes `` `- ${kind.noun} ${n}: …` ``. A kind with no
    `images` contributes no line.
  - `Looks:` then, per look question (`lookOf` not null), in question order:
    `` `- question ${n} "${title}": sign off is choice ${look.sign_off}; send-backs used ${used} of ${MAX_SEND_BACKS}. Record the critic's verdict in pass_round or send_back_round looks.` ``
    `used` from `sendBacksUsed.get(title) ?? 0` (03 caps each count at `MAX_SEND_BACKS`). The map is keyed by title;
    this is safe because 01's `parseRound` refuses two look questions with one title.
- **The Next line** of a round holding a look question names the tools that take a verdict, since `answer_round`
  refuses it (05):
  `` `Next: call ${ROUND_PASS_TOOL} or ${ROUND_SEND_BACK_TOOL} with round_id ${id}, with the look critic's verdict for each look in looks.` ``
  Any other round keeps today's line.
- **The length cap** (`HAND_OFF_MAX_POINTS`, 4000) still picks the full form or the pointer form. When the pointer form
  still passes it, the `Images:` block is cut as follows:
  1. Drop the last image line that belongs to an item that is not a look question. Look lines between non-look lines
     stay where they are.
  2. Measure the whole message with the replacement line below at the end of the `Images:` block (its length counts).
  3. Repeat 1 and 2 while the message is over 4000 code points and a non-look line is left.
  When at least one line was dropped, write the replacement line as the last line of the `Images:` block:
  `` `- ${count} more item${count === 1 ? '' : 's'} with images: read them in the saved round ${hand.savedPath}.` ``
  `count` is the number of lines dropped (one line per item). When no line was dropped, write no replacement line.
  The look questions' image lines and the `Looks:` block are never cut, since the critic judges from them: a hand-off
  whose look lines alone pass the cap is sent over it.
- **The hold waits for the counts, at the before-user stop only.** `holdAt` still writes the `held` entry and its
  `Hold` at once. For a before-user round (`heldRound`) holding a look question, the hand-off text is built once one
  `Promise.all` over every look's `sendBacksOf(ownerSessionId, title)` settles, and sent only when the hold is still
  the same (`holds.get(formId) === hold`); a round with no look question builds and sends at once, as today. A count
  read that rejects logs `` `look verdicts not read for the hand-off of ${formId}: ${errorText(error)}` `` and counts
  0; the other looks keep their counts. The wait has no time bound: the store read is a local file read behind 03's
  serial queue, and a manager process stop still releases the hold. The after-user stop (`answersHeld`) reads no
  count: it passes an empty `sendBacksUsed` map and sends at once, since `answersHandOffText` writes no `Looks:`
  block. The after-user hand-off text is unchanged.
- **Wiring** (`start.ts`): `createReviewHold` gets `homeDir: services.homeDir` and
  `sendBacksOf: (row, look) => lookVerdicts.sendBacksOf(row, look)`, `lookVerdicts` being the store 05 builds in
  `createForms` beside the saved-round store, above the hold.
- The hand-off attaches no image (`images: []` stays): paths only, per plan.md.

GIVEN a held round whose look question shows `![Reference](/r/ref.png)` and `![render](/r/whole.png)`, with one
send-back recorded for that worker row and title, WHEN the hold sends its hand-off THEN the message holds
`Images:` / `- question 1 "Shop popup": reference /r/ref.png · render /r/whole.png` and `Looks:` / `- question 1 "Shop
popup": sign off is choice 1; send-backs used 1 of 2. Record the critic's verdict in pass_round or send_back_round looks.`
before the hook lines, and the Next line names pass_round and send_back_round
GIVEN a round of many long items that falls back to the saved-round pointer WHEN its hand-off is written THEN the
`Images:` and `Looks:` blocks still follow the pointer line
GIVEN a look round whose hold ends before the count read settles WHEN the read settles THEN no hand-off is sent

Tests:
- `review.test.ts`, rows added to `handOffText_Round_WritesEachItem: $case`: a look question with a reference and two
  renders plus a finding and a notice with one image each (the whole message, line by line); a round with no images (no
  `Images:` or `Looks:` line, today's Next line); a plugin-kind item with no title; two look questions with different
  titles and counts 0 and 1 (each `Looks:` line its own count); a look question with no entry in `sendBacksUsed`
  (`used 0`).
- `review.test.ts`, `handOffText_Over4000_PointsToTheSavedRound` extended: the pointer form still carries both blocks.
- `review.test.ts`, `handOffText_ImageBlockOverCap_CutsNonLookLines` — a pointer form over the cap with a look line
  between two non-look lines: the test asserts the whole message. The last non-look lines go first, the look line
  stays in place, the `more items` line is last in the `Images:` block with the dropped count, and the message is at
  or under 4000 code points.
- `review.test.ts`, in `describe('createReviewHold')`: `hold_LookRound_WaitsForTheCountThenSends` (a deferred
  `sendBacksOf`: nothing sent before it resolves; the text then holds `send-backs used 1 of 2`);
  `hold_LookRoundEndsBeforeTheCount_SendsNothing`; `hold_CountReadFails_LogsAndCountsZero` (the exact log line);
  `hold_LookRoundMovesBeforeTheCount_OnlyTheNewHoldSends` (the route moves the hold to another session while the
  first read is pending: the first hold's text is never sent, and the new hold sends one hand-off);
  `hold_AfterUser_SendsAtOnce` (an after-user hold of a look round calls no `sendBacksOf` and sends at once).
- `start.test.ts`, `heldRound_RunningPresenter_SendsHandOffAndShowsNothing` keeps passing unchanged (a round with no
  look still sends at once).

Done when: `npm run typecheck` passes; `npm test -- src/plugins/forms/main/review.test.ts
src/plugins/forms/main/start.test.ts` passes. Live checks: none here; task 09 (Final verification) runs them.

Commit: one commit for the group.

## Proof

Commit 9811f597a · proof: diff read: every Produces present (HandOff.homeDir, sendBacksUsed; createReviewHold deps homeDir, sendBacksOf); wave 3 typecheck passed; tests at the gate · concerns: count wait uses void .then, so a throw from handOffText there goes unhandled; cut test path lengths rest on a code-point estimate, unrun; start.test.ts unchanged
