# 21 — The after-user stop in forms: hand-off, release, return, callouts

Status: done
Type: Task
Rung: deep · it joins the service's held answers, chat's turn events and the presenter route's hooks through forms'
review hold, adds two MCP tools, and draws a new item part on the forms page
Wave: 8 · Depends on: 17
Plan: [plan.md](plan.md)

Pattern: the before-user review hold in `src/plugins/forms/main/review.ts` (`createReviewHold`: the `Hold` record,
`heldRound`, `handOff`, the turn-end release through `released`, `withAnswerCopy`), and `passRound` in
`src/plugins/forms/main/review-tools.ts`. Read both files, and the 17 members below in `src/contracts/agent-forms.ts`,
before you start.

Files:     modify `src/plugins/forms/contract.ts` ·
           modify `src/plugins/forms/main/review.ts` · test `src/plugins/forms/main/review.test.ts` ·
           modify `src/plugins/forms/main/review-tools.ts` · modify `src/plugins/forms/main/mcp-wording.ts` ·
           modify `src/plugins/forms/main/tool-definitions.ts` · test `src/plugins/forms/main/tool-definitions.test.ts` ·
           modify `src/plugins/forms/main/forms-tools.golden.txt` · modify `src/plugins/forms/main/start.ts` ·
           test `src/plugins/forms/main/start.test.ts` ·
           modify `src/plugins/forms/page/layout/layout-cards.ts` · test `src/plugins/forms/page/layout/layout-cards.test.ts` ·
           modify `src/plugins/forms/page/forms.css` ·
           test `src/plugins/managers/page/start.test.ts` · test `src/plugins/managers/main/stop-reports.test.ts` ·
           modify `README.md` · modify `CHANGELOG.md` · modify `scripts/readme-coverage.test.mts` ·
           modify `agent-plugin/scripts/relay/README.md`
Consumes:  ← 17 (`src/contracts/agent-forms.ts`):
           - `AgentFormRoute.holdAnswers: boolean`
           - `interface HeldAgentAnswers<Form, Body> extends HeldAgentForm<Form> { body: Body }`
           - `AgentFormRouting<Form, Body = unknown>.answersHeld(answers: HeldAgentAnswers<Form, Body>): void`
           - `AgentFormHolds<Form, Body>.heldAnswers(formId: string): HeldAgentAnswers<Form, Body> | null`,
             `.releaseAnswers(formId: string): 'released' | 'not-held'`,
             `.returnAnswers(formId: string, form: Form, callouts: unknown): 'shown' | 'not-held'`
           ← 17 (`src/shared/agent-forms/presenter-routing.ts`): `presenterRouting<Form, Body = unknown>(deps)`, whose
           deps take `holdAnswers?(route: PresenterRoute): boolean` and
           `answersHeld?(answers: HeldAgentAnswers<Form, Body>): void`
           ← 17 behaviour: a held submit closes the form's popup (`presenter.close`) before `answersHeld` runs, and
           `followRoute` releases held answers unchanged when the route's `holdAnswers` turns false
           ← 16 (`src/contracts/presenter-route.ts`, `src/shared/presenter-hooks.ts`): `PresenterRoute.hooks`,
           `PresenterFormStop`, `hookLines(hooks: readonly PresenterHook[], event: PresenterHookEvent, log:
           PluginLog): string[]`; the managers `after-user` hook (the rule-10 line) that 16's `createManagerHooks`
           registers
           From the tree: `HeldRound`, `formsHeldSlot`, `Round`, `FormBody`, `ItemKind`, `MainItemKind`
           (`src/plugins/forms/contract.ts`); `handOffText`, `answerCopyText`, `ownerTitle`, `createReviewHold`
           (`review.ts`); `createReviewTools`, `roundRefusal` (`review-tools.ts`); `itemsNamed`, `readFormBody`,
           `itemsOf` (`src/plugins/forms/main/round.ts`); `REVIEW_OFFLINE` (`tool-definitions.ts`); `buildCard`
           (`src/plugins/forms/page/layout/layout-cards.ts`)
Produces:  in `src/plugins/forms/contract.ts`:
           - `HeldRound.stop: 'before-user' | 'after-user'`
           - `interface RoundCallout { kind: ItemKind; index: number; text: string }`;
             `Round.callouts?: readonly RoundCallout[]`
           in `src/plugins/forms/main/mcp-wording.ts`: `ROUND_RELEASE_TOOL = 'release_round'`,
           `ROUND_RETURN_TOOL = 'return_round'`
           in `src/plugins/forms/main/review.ts`: `function answersHandOffText(kinds: readonly MainItemKind[], hand: {
           ownerTitle: string; ownerId: string; roundId: string; round: Round; body: FormBody; hookLines: readonly
           string[]; savedPath: string }): string`
           the pinned tool texts below (task 10's skill reads them)
Decisions:
- **The flow** (the user's form flow, Ruling 3517 Q1, rule 10): a worker's form reaches the manager (before-user stop,
  tasks 06 and 16), then the user. The user's submit then stops at the manager (the after-user stop; 17 holds the
  answers in the service). The manager calls `release_round`, and the worker's waiting call gets the user's answers
  unchanged (`answered_by: 'user'`). Or the manager calls `return_round` with one callout per questioned item; the
  same form opens again for the user in the manager's popup, the user's picks and notes as its draft, each callout
  drawn on its item. The user's next submit comes back to the manager at the same stop. The worker gets one clean set
  of answers. The manager never changes an answer. Forms' code and texts name no manager or worker: they say
  presenting, reviewing and asking sessions (plan boundary rule).
- **Forms' review hold** (`review.ts`):
  - `Hold` gains `stop: 'before-user' | 'after-user'`. `HeldRound` gains the same `stop`; the existing before-user
    entry writes `stop: 'before-user'`. Update the `formsHeldSlot` comment: it holds both stops.
  - `holdsAnswersFor(route)`: the same rule as `holdsFor` (`route.reviews`, the presenting session running, and not in
    `released`). Pass it to `presenterRouting` as `holdAnswers`, and pass `answersHeld`.
  - `answersHeld(answers)`: as `heldRound`. Read the route; no route: log `held answers <formId> have no route` and
    stop (the service's next `followRoute` releases them). Write the `forms.held` entry with `stop: 'after-user'`, add
    the `Hold` with `stop: 'after-user'`, and, when `chat.profileOf(presentIn)` is not null, send
    `answersHandOffText(...)` through `handOff`, with `hookLines(route.hooks, { stop: 'after-user', ownerSessionId,
    presentIn, formId, heading: round.heading }, log)`.
  - The turn-end release (Decided; extends Ruling C3): `hasArmedHold` counts holds of both stops. So when the
    presenting turn that got the after-user hand-off ends with the answers still held, the `released` pass turns
    `holdAnswers` false and the service releases the answers unchanged. The presenting process ending does the same
    through the running check. The answers never wait on a session that stopped looking, and no pending state waits
    on the user.
  - `withAnswerCopy`: after `listener.finish(end)`, when `holds.get(form.formId)?.stop === 'after-user'`, send no copy:
    the after-user hand-off carries the answers (the service calls `answersHeld` inside `finish`, before it returns).
    Else send the copy as today: a presenting session that is not running gets no hold and still gets the copy.
  - The page's `at manager` activity (`src/plugins/managers/page/start.ts`, `followHeld`) marks an owner with any
    `forms.held` entry, so it covers the after-user stop with no managers code change. Task 13's stop report skips an
    owner with a `forms.held` entry, which is also right here: the owner's call still waits.
- **The after-user hand-off** (pinned layout; drafter wording). `answersHandOffText` lines, joined by `\n`:

  ```
  The user answered the form from "<ownerTitle>" (row <ownerId>): round <roundId>, "<heading>".
  Answers:
  - <noun> <n> → <pick>
  …
  Form note: <note>
  <hook line 1>
  …
  Next: call release_round with round_id <roundId> to send the answers on unchanged, or return_round with round_id <roundId> and one callout per item you question.
  ```

  - One answer line per item of each answerable kind, kinds in registration order, items in order. `<pick>` is as
    `answerCopyText` writes it (its private `pickText`: the choice or action, `n/a` or `unanswered`, then ` (<notes>)`
    when the item has notes).
  - `Form note:` holds `FormBody.note`; leave the line out when it is empty.
  - Over 4000 code points (task 06's limit): replace the answer lines and the note line with `Answers: <n> item[s];
    read them in the saved round <savedPath>.`; the hook lines and `Next:` stay.
- **`release_round`** (Ruling 3517 Q1). Arguments: `round_id` (string). Refusals, in order:
  1. Arguments not as above: `release_round takes round_id (string).`
  2. `service.heldAnswers(roundId)` null: `Round <round_id> holds no answers for review: they were released, sent
     back, or the round ended.`
  3. The owner's route's `presentIn` is not the caller: `Round <round_id>'s answers are held for another session's
     review.`
  Success: `releaseAnswers(roundId)`, then `Round <round_id>'s answers went to "<owner title>"'s waiting call
  unchanged.` `'not-held'` from `releaseAnswers` gives refusal 2's text.
- **`return_round`**. Arguments: `round_id` (string) and `callouts` (list of `{ kind, index, text }`, at least one).
  Refusals, in order:
  1. Arguments not as above, or `callouts` empty: `return_round takes round_id (string) and callouts (a list of {kind,
     index, text}, at least one).`
  2. and 3. as `release_round`.
  4. The callouts through `itemsNamed(kinds, round, callouts, 'callouts')` (an unknown kind, an index out of range, or
     an item named twice throw a `RoundError`; answer through `roundRefusal`). A callout on a kind that takes no
     answer: the item error `takes no callout.` A callout whose trimmed `text` is empty: the item error `has an empty
     callout.`
  Success: build the shown round: the held form with `callouts` set to the call's callouts, text trimmed. A later
  `return_round` replaces the list; it does not add to it. Call `service.returnAnswers(roundId, shown, callouts)` with
  the trimmed callouts list (17 saves it in `sent_back`). Result: `Round <round_id> is back with the user in this
  session with your <n> callouts; the user's new answers come back to you for review.`
- **Tool descriptions** (pinned):
  - `release_round`: `Send the user's answers to a form you reviewed on to the asking agent's waiting call, unchanged. The app sends you a message with the user's answers when the user submits a form held for your review; name its round in round_id. Call it once the answers hold no contradiction with the user's earlier decisions or the form's notes, and leave nothing undefined for the asking agent.`
  - `return_round`: `Send a form back to the user with your callouts, instead of releasing the user's answers. In callouts, send one entry per item you question: kind and index (1-based within that kind) name the item, and text says what to check — a contradiction with an earlier decision or a note, a change of mind with no reason given, or what the pick leaves undefined. The form opens again in this session with the user's answers filled in and each callout on its item. The user's new answers come back to you the same way. You never change an answer yourself.`
  - `pass_round`'s description: replace `and the user's answers go straight back to the asking agent's waiting call; you get a one-line copy.` with `and the user's answers come back to you for review before the asking agent gets them (release_round or return_round).` `answer_round`'s description (task 16's text) stays.
  - `passRound`'s result text in `review-tools.ts`: replace `The answers go straight to "<title>"'s waiting call; you
    get a one-line copy.` with `The user's answers come back to you for review before they reach "<title>"'s waiting
    call.`
  - Both new tools get `REVIEW_OFFLINE` in the offline map of `src/plugins/forms/main/start.ts`, and the review
    dispatcher (`createReviewTools(...).call`) serves both names.
  Regenerate `forms-tools.golden.txt` through `mcp-wording.test.ts` (`-u` on that file only) and read the diff.
- **The callout on the page** (drafter). A rationale draws inside the kit of each built-in kind (`choiceList`,
  `choiceGroups` in `src/plugins/forms/page/layout/card-kit.ts`), under one choice, and a plugin kind has none. A
  callout is about the whole item and must show on every answerable kind under any layout. So the card host draws it,
  as it places unplaced boxes: in `buildCard` (`layout-cards.ts`), after `requireElementIn` and before
  `appendUnplacedBoxes`, find the callout in `round.round.callouts ?? []` whose `kind` and `index` match the item.
  With one, insert `div.item-callout` holding `span.item-callout-label` with the text `Review callout` and
  `div.item-callout-text` with the callout text as `textContent` (no markdown). Insert it after the card element's
  direct child `header.item-head` when there is one, else as the element's first child. `forms.css`: a left border and
  label in the accent tone, the text in the normal text colour, with the tokens `DESIGN.md` names (read it first; add
  no new token). The label says `Review callout`, not "manager".
- **Docs** (Ruling R3; this task owns these lines):
  - `README.md` § MCP tools, after the `answer_round` row, keeping the column padding:
    `| \`release_round\` | Send the user's answers to a form you reviewed on to the asking agent, unchanged. |` and
    `| \`return_round\` | Send a form you reviewed back to the user with a callout on each item you question. |`
  - `scripts/readme-coverage.test.mts`: `TOOL_COUNT` 38 → 40.
  - `CHANGELOG.md` `## Unreleased`, one added line: `- The user's answers to a form another session reviewed go back
    to that session first: its agent sends them on unchanged with \`release_round\`, or sends the form back to the
    user with a callout on each item it questions with \`return_round\`.`
  - `agent-plugin/scripts/relay/README.md` § The two tools: `eight form tools` → `ten form tools`; `the two review
    tools a reviewing session calls (\`pass_round\` and \`answer_round\`, below)` → `the four review tools a reviewing
    session calls (\`pass_round\`, \`answer_round\`, \`release_round\` and \`return_round\`, below)`. In the
    `pass_round` bullet, replace `The asking session's waiting call returns the user's answers, and the reviewing
    session gets a one-line copy.` with `The user's answers come back to the reviewing session first, while its
    process runs; with its process stopped they go straight to the asking session's waiting call, and the reviewing
    session gets a one-line copy.` Add a bullet for each new tool after `answer_round`, with its arguments and what it
    does, in the words of the tool descriptions above.
  - Task 10 writes the skill's section on the after-user stop; task 11 brings `docs/features/managers/design.md` in
    line. This task adds no `AGENTS.md` line.

GIVEN a routed form shown in a running reviewing session WHEN the user submits THEN the waiting call does not return, `forms.held` holds `{ stop: 'after-user' }` for the owner, and the reviewing session gets the after-user hand-off with the hook lines and no answer copy
GIVEN answers held WHEN `release_round` runs THEN the owner's call returns the user's answers and `forms.held` loses the entry
GIVEN answers held WHEN `return_round` runs with a callout on question 2 THEN the round shows again in the reviewing session with the user's answers as draft and question 2's card draws the callout
GIVEN answers held WHEN the reviewing turn that got the hand-off ends THEN the owner's call returns the user's answers unchanged
GIVEN a reviewing session not running WHEN the user submits a routed form THEN the form ends at once and the copy is sent, as today

Tests:
- `review.test.ts` — `answersHandOffText_` (`it.each`): one question picked 2 with notes `keep it` and a finding n/a,
  form note `ship Friday`, hook line `H` → the exact pinned lines; no note and no hooks → no `Form note:` line and no
  line between the answers and `Next:`; over 4000 → the saved-round line, `H` and `Next:` kept.
- `start.test.ts` (forms) — over the routed fixture with a running presenting session and an `after-user` hook
  returning `'Check them.'`:
  - `releaseRound_` (`it.each`): the user submits → the hand-off holds `Check them.` and `release_round`; the
    presenting session got no `The user answered "` copy line; `release_round` → the owner's `ask_round` returns the
    answers; a call from the owner's session → refusal 3; a call after the release → refusal 2.
  - `returnRound_` (`it.each`): one callout → the round shows again in the presenting session with `callouts` and the
    user's body as draft; an unknown kind, an index out of range, a notice, and blank text → each refusal; empty
    `callouts` → refusal 1.
  - `answersHeld_TurnEndReleases`: the hand-off joins the presenting turn, the turn finishes with the answers held →
    the owner's call returns them.
- `tool-definitions.test.ts` — the tool list holds `release_round` (required `round_id`) and `return_round` (required
  `round_id`, `callouts`).
- `layout-cards.test.ts` — `buildCard_Callout_` (`it.each`): a question card with a callout under a layout that draws
  `header.item-head` → `div.item-callout` right after the header with label `Review callout` and the text; a card
  with no head → the callout is the first child; an item with no callout → no `div.item-callout`. Catches a callout
  drawn on the wrong item or lost under a layout.
- `managers/page/start.test.ts` and `managers/main/stop-reports.test.ts`: add `stop` to the `HeldRound` literals; add
  one `followHeld` row with an `after-user` entry → `at manager` on. Catches the activity missing at the second stop.
- `scripts/readme-coverage.test.mts` (run by vitest): the two README rows and `TOOL_COUNT` 40.

Self-test: none new; the forms self-test's routed session has no running presenting agent, so it holds no answers.
Task 12's live check covers the round trip.
Done when: compiles (`npm run typecheck`), `npm run lint` passes, the tests above pass, and the README coverage test
           passes. After the commit lands, the main agent renders a card with a callout and sends the render to the
           user for sign-off (deciding.md: a new look before it spreads). This step is the main agent's; the worker
           does nothing for it.
Commit:    one commit for the group

## Proof

Commit 0a5373da · proof: diff read against Produces; typecheck clean; forms, managers and readme-coverage tests 1561 pass, golden file matches · concerns: callout render sign-off pending (sent to Harness when the stills land); docs/features/managers/design.md:86 stale one-line copy (task 11); layout.d.ts does not name div.item-callout; 'not-held' reply also covers a gone form; lint:fix at the gate
