# 01 — Question look field and image reader

Status: done
Type: Batch
Rung: hard · adds the `look` field, `MarkdownImage`, `markdownImages`, `MainItemKind.images` and `lookOf` that 05 and 06 consume
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:
- create `src/plugins/forms/main/images.ts`
- create `src/plugins/forms/main/images.test.ts`
- modify `src/plugins/forms/contract.ts`
- modify `src/plugins/forms/main/kinds/question/question-format.ts`
- modify `src/plugins/forms/main/kinds/finding/finding-format.ts`
- modify `src/plugins/forms/main/kinds/notice/notice-format.ts`
- modify `src/plugins/forms/main/round.ts`
- modify `src/plugins/forms/main/forms-tools.golden.txt`
- test `src/plugins/forms/main/kinds/question/question-format.test.ts`
- test `src/plugins/forms/main/round.test.ts`

Consumes: nothing from another task. `BUILT_IN_KIND_SPECS` (`src/plugins/forms/item-kinds.ts`), `RoundError`,
`fieldsMissing` / `fieldsOutside` / `requireText` (`main/kinds/fields.ts`) as the tree holds them.

Produces:
- `export interface QuestionLook { sign_off: number }` in `src/plugins/forms/contract.ts`, and on `Question` the
  optional member `look?: QuestionLook` (left off the object when not sent, like `kind`)
- `export interface MarkdownImage { path: string; alt: string; isReference: boolean }` in `src/plugins/forms/contract.ts`
- `export const LOOK_VERDICTS_FILE = '.agents/wigley-forms/look-verdicts.jsonl';` in `src/plugins/forms/contract.ts`,
  beside `SAVED_ROUNDS_FOLDER` (03 takes the path as a dependency, so it does not import this; 05 wires it in `start.ts`)
- on `MainItemKind<Item, Entry, Result>` in `src/plugins/forms/contract.ts`:
  `images?(item: Item, homeDir: string | null): readonly MarkdownImage[];` — the item's images as `markdownImages`
  reads them over the fields the kind shows images in; absent for a kind that shows none
- `export function markdownImages(text: string, homeDir: string | null): MarkdownImage[]` in
  `src/plugins/forms/main/images.ts`
- `export function lookOf(kind: MainItemKind, item: unknown): QuestionLook | null` in
  `src/plugins/forms/main/kinds/question/question-format.ts` — the item's `look` when `kind` is the built-in question
  kind (`kind.spec.id === BUILT_IN_KIND_SPECS.question.id`) and the question carries one, else null
- `images` implemented on `questionKind`, `findingKind` and `noticeKind`
- `parseRound` refuses two look questions with one title (05 and 06 key send-backs by title and rely on this)

Decisions:
- **`MainItemKind.images` takes `homeDir`.** The plan named `images(item)`; a kind is a module constant with no home
  folder, and `markdownImages` expands `~`, so the member takes the home the caller has (05 and 06 pass
  `services.homeDir`). plan.md names it `images(item, homeDir)` too.
- **`MarkdownImage` lives in `contract.ts`**, not `images.ts`, since `MainItemKind` names it and the contract imports no
  main code.
- **`markdownImages` mirrors `agent-plugin/scripts/look-checks/looks.py` `_images`**: the same two patterns, ported
  as written — `MARKDOWN_IMAGE` (`!\[(?<alt>[^\]]*)\]\(\s*(?:<(?<angled>[^>]*)>|(?<plain>[^\s)]+))(?:\s+"[^"]*")?\s*\)`)
  and `HTML_IMAGE` (the `<img\b` pattern with its two lookaheads and `(?<![\w-])` lookbehinds, case-insensitive; an
  `<img>` with no `alt` reads alt `''`). Results in text order by match start, markdown and `<img>` merged. The raw path
  is trimmed. `~` alone and a path starting `~/` expand against `homeDir` with `node:path` `join`; a `~user` path does
  not expand. This is the one change from `_images`, and it is deliberate: `os.path.expanduser` there expands
  `~user/x.png` when that user exists, so the hook counts an image that the app drops. The harm is small, because a
  form names the agent's own home as `~/` or in full, never as `~user`. Both readers keep every other rule the same.
  A path that is then not absolute (`node:path` `isAbsolute`) is dropped — a relative path, an `http:` or
  `data:` URL. With `homeDir` null, a `~` or `~/` path is kept as written and kept in the list (the parse-time check
  below has no home and only counts). `isReference`: the alt text, leading whitespace dropped and lower-cased, starts
  with `reference` or `mock` (looks.py `REFERENCE_PREFIXES`).
- **The fields each kind scans** are looks.py's `ITEM_FIELDS`: a question's `summary` then `context`, a finding's
  `finding`, a notice's `context`. Images of the first field come before the second's.
- **The `look` field** joins `QUESTION_KNOWN_FIELDS`. Parsed only when sent, like `kind`. Refusals, each a
  `RoundError` at the item's path, verbatim:
  - not an object: problem `look must be an object with sign_off.`
  - missing `sign_off` or any other key: problem `look takes exactly sign_off.`
  - `sign_off` not an integer from 1 to the choice count: problem
    `` `look.sign_off must be the 1-based number of a choice; the question has ${choiceCount} choices, and it was ${JSON.stringify(signOff)}.` ``
    detail `` `Use a number from 1 to ${choiceCount}.` `` (the `approves` choice check's wording)
  - `sign_off` names a choice an `approves` entry tags: problem
    `` `look.sign_off is choice ${signOff}, which approves an action; a sign-off choice approves none.` `` detail
    `Tag the gated action on a question of its own.`
  - fewer than one reference or fewer than one render image among `markdownImages(summary, null)` then
    `markdownImages(context, null)`: problem
    `` `has a look field but shows ${references} Reference or Mock image${references === 1 ? '' : 's'} and ${renders} render image${renders === 1 ? '' : 's'} in its summary and context; a look sign-off shows at least one of each.` ``
    detail
    `Show the reference as an image whose alt text starts with "Reference" or "Mock", and each render as another image, both by absolute path: ![Reference](/abs/ref.png) ![Render](/abs/render.png).`
  The checks run in that order, after `approves` is parsed. The image check reads text only, never the disk, so a
  saved round re-parses the same (the look-checks hook keeps the disk checks).
- **The image check counts markdown and `<img>` images only.** An html mock with a `<!-- Mock` comment and no image
  is not a reference for a look question. The look-checks hook still accepts that html mock for a `design` question
  with no `look` field. The forms skill (a doc written ahead) says that a look question shows its reference as an
  image.
- **Two look questions with one title.** Send-backs and the store's `look` key use the question's title, so two look
  questions in one form need two titles. `parseRound` (`round.ts`) checks this after the item-count check. It walks
  the round's questions in order. For each question whose `lookOf` is not null, it compares the parsed `title` with
  the titles of the earlier look questions. The first repeat throws a `RoundError` at the repeat's item path
  (`{ at: 'item', kind: BUILT_IN_KIND_SPECS.question.id, number: n }`), verbatim:
  problem `` `has the same title as look question ${first}, ${JSON.stringify(title)}; each look question in one form needs its own title.` ``
  detail `Send-backs are counted by look title, so give each look question its own title.`
  `${first}` is the 1-based number of the earlier question. A question without `look` can have the same title as a
  look question. `round.ts` imports `lookOf` from `kinds/question/question-format.ts`; that file imports nothing from
  `round.ts`, so no import cycle occurs.
- **`lookOf`** reads `look` only from an item of the built-in question kind. A question without `look`, a finding, a
  notice and an item of a registered kind (also one with a `look` key) each give null. 05's guard and 06's hand-off
  lines depend on these null cases.
- **Fingerprint**: `look` joins `fingerprintContent` only when sent, as `{ look: { sign_off } }`, after
  `settle_audit`, so a question without it hashes as before and `pass_round`'s re-parse (`reviewedItem` in `round.ts`)
  keeps the look.
- **Schema**: `describe()` gains, after `settle_audit`,
  `look: { type: 'object', additionalProperties: false, required: ['sign_off'], properties: { sign_off: { type: 'integer', minimum: 1, description: 'The 1-based number of the choice that signs the look off.' } }, description: LOOK_DESCRIPTION }`
  with `LOOK_DESCRIPTION` verbatim:
  `Optional. Send it when the question asks the user to sign off a look: a render judged against its reference. sign_off is the 1-based number of the choice that signs it off, and that choice approves no action. The summary or context shows at least one reference image, whose alt text starts with "Reference" or "Mock", and at least one render image, each by absolute path; the app refuses the call otherwise. When a manager reviews the form, its look critic checks the look before the user sees it and may send the form back with what to fix. Wording: the auri:forms skill.`
- `questionReviewText` is unchanged: 06 writes the look lines in the hand-off.

GIVEN a question with `look: { sign_off: 1 }`, `![Reference](/r/ref.png)` in its summary and `![render](~/out/a.png)` in
its context WHEN `questionKind.parse` runs THEN it returns the question with `look: { sign_off: 1 }`
GIVEN the same question with only the render image WHEN it parses THEN it throws the image-count refusal naming 0
Reference or Mock images and 1 render image
GIVEN `![Mock](~/m.png) <img alt="crop" src="/x/c.png">` and homeDir `/home/u` WHEN `markdownImages` runs THEN it returns
`/home/u/m.png` (reference) then `/x/c.png` (render)

Tests:
- `images.test.ts`, `markdownImages_ReadsImagesLikeLooksPy: $case` — one table, a row each: plain markdown path; angled
  path holding a space; markdown with a `"title"`; `<img>` with `src` before `alt`, `alt` before `src`, single quotes,
  and no `alt`; upper-case `<IMG`; a relative path, an `https:` URL and a `data:` URL dropped; `~/x.png` with a home
  (expanded) and with null (kept as `~/x.png`); `~user/x.png` dropped; markdown and `<img>` interleaved come back in
  text order; alt `Reference`, ` mock-up`, `MOCK` read `isReference` true and `render`, `` read false. Each row asserts
  the whole returned list.
- `images.test.ts`, `kindImages_ScanTheFieldsLooksPyScans: $kind` — a row per built-in kind with an image in every text
  field it has: the question's come from summary then context only (none from title, choices or rationale), the
  finding's from `finding` only (none from impact or proof), the notice's from `context` only (none from title).
- `question-format.test.ts`: a row `look` added to the table `reads each optional field as sent, and leaves it off when
  not sent: $case` (its question fixture gains the two images); a new `it.each` table `refuses a look with $case,
  naming the fix`, a row per refusal above, each asserting the exact refusal text through `parseError`. The accepted
  case (a reference in the summary, the render in the context) is the `look` row of the optional-field table: its
  fixture puts the Reference image in `summary` and the render in `context`.
- `question-format.test.ts`, a new `it.each` table `lookOf_ReadsOnlyABuiltInQuestionsLook: $case`, rows: a question
  with `look: { sign_off: 1 }` → `{ sign_off: 1 }`; a question without `look` → null; a finding → null; a notice →
  null; an item of `pollKind` (`kinds/poll-kind.test-support.ts`) that carries a `look` key → null.
- `round.test.ts`: a look question added to the items `fingerprintContent_ParsesBackToTheItem` iterates, so a look
  that drops out of `fingerprintContent` fails it.
- `round.test.ts`, in `describe('parseRound')`, a new `it.each` table `parseRound_LookTitles: $case`, rows: two look
  questions with one title → the exact refusal above at question 2; two look questions with two titles → parses; a
  look question and a question without `look` with one title → parses.
- `forms-tools.golden.txt` regenerated with `npm test -- src/plugins/forms/main/mcp-wording.test.ts -u`; its diff holds
  only the `look` schema entry.

Done when: `npm run typecheck` passes; `npm test -- src/plugins/forms/main/images.test.ts
src/plugins/forms/main/kinds src/plugins/forms/main/round.test.ts src/plugins/forms/main/mcp-wording.test.ts` passes.
Live checks: none here; task 09 (Final verification) runs them.

Commit: one commit for the group.

## Proof

Commit fc4ad8728 · proof: diff read: every Produces present; wave 1 typecheck passed; tests at the gate · concerns: type-only import loop round.ts → question-format.ts → mcp-wording.ts → round.ts; JS \w is ASCII-only in the ported image regex; fingerprint test lists fixtures explicitly instead of looping BUILT_IN_KINDS
