# 01 — A reviewer's settle shows the user a plain reason, not the cite

Status: done
Type: Task
Rung: deep · crosses the saved-form file format through its reader, the replay path and the live call
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:
- modify `src/contracts/agent-forms.ts`
- modify `src/plugins/forms/main/tool-definitions.ts`
- modify `src/plugins/forms/main/review-tools.ts`
- modify `src/plugins/forms/main/round.ts`
- modify `src/plugins/forms/main/round-type.ts`
- modify `src/shared/agent-forms/form-store.ts`
- modify `agent-plugin/scripts/relay/README.md`
- modify `CHANGELOG.md`
- test `src/plugins/forms/main/round.test.ts`
- test `src/shared/agent-forms/form-store.test.ts`
- test `src/plugins/forms/main/review.test.ts`
- test `src/plugins/forms/main/start.test.ts`
- test `src/plugins/forms/main/round-type.test.ts`
- test `src/plugins/forms/main/form-service.test.ts`
- test `src/plugins/workflow/main/engine-fakes.test-support.ts`
Consumes:  nothing
Produces:  `reason: string` on `export interface AgentFormSettle` in `src/contracts/agent-forms.ts`

Decisions:

- `AgentFormSettle` gets a required `reason: string` after `cite`. Its comment names `reason` as the one plain
  sentence the user reads on the Decided notice, with no record id.
- The `pass_round` schema in `tool-definitions.ts`: `settle.required` becomes `['choice', 'cite', 'reason']`. The
  `reason` property is a string with the description pinned below. The `cite` description adds that the cite goes to
  the asking agent and the saved review, never to the user.
- `settleOf` in `review-tools.ts` reads `reason` as it reads `cite`: a settle with a missing or non-string `reason`
  is not well formed and returns null, as a missing or non-string `cite` does today. The agent then gets the
  generic malformed-item refusal. This is intended: the schema's `required` list is the agent's guide.
- A saved form replays its settles through `settledRound` (`round-type.ts` `settledForm`, measured at plan time,
  re-verify), and a settle saved before this change reads with `reason: ''`. So the blank-reason refusal runs on
  the live `pass_round` call only. `settledRound` gains a last parameter `options: { requireReason: boolean }`.
  `review-tools.ts` (the `pass_round` call to `settledRound`) passes `{ requireReason: true }`. `round-type.ts`
  `settledForm` passes `{ requireReason: false }`. `settleEntryOf` takes the flag. After the blank-cite refusal,
  when the flag is true, it refuses a blank `reason` (`reason.trim() === ''`) with the problem text pinned below.
  Update both function comments. The built answer keeps `notes: settle.cite`.
- The notice in `round.ts` (the `notices.push` inside the settle loop): when `reason.trim()` is not empty, its
  context is `Settled in review: ${pick}. ${reason.trim()}`. When it is empty (a replayed old save), its context is
  `Settled in review: ${pick}.` The notice never shows the cite, because the cite holds ids. Its title does not
  change.
- `settleFrom` in `form-store.ts` keeps its null rule (`choice` a whole number, `cite` a string) and adds `reason`:
  the string when `reason` is a string, else `''`. Update its comment: a settle saved before `reason` existed reads
  with an empty one. This reads the user's saved forms; nothing writes `''`.
- `review.ts` line 374 (the reviewer hand-off's `(source: <cite>)`) is agent text: leave it.
- Relay README (`agent-plugin/scripts/relay/README.md`), the `pass_round` section: the `settle` object becomes
  `{ "choice": <1-based>, "action": "<action>", "cite": "<cite line>", "reason": "<one plain sentence>" }`. Say
  `reason` is required and non-blank, is what the user reads, and holds no record id; `cite` goes to the asking agent
  (its answer's `notes`) and the saved review. The drawn notice's context becomes `Settled in review: <pick>.
  <reason>`. The Saved forms section's `settle` field description gains `reason`, read as `''` in a form saved before
  it.
- `CHANGELOG.md`, under `## Unreleased`: add a `### Changed` heading (measured at plan time: `## Unreleased` is
  empty, re-verify), then one line, pinned below.

Pinned values:

- `reason` description: `One plain sentence the user reads on the Decided notice: why this pick, in plain words, with no research or decision id. It may say the pick is research backed.`
- Blank-reason refusal problem: `has a settle with no reason: give the user one plain sentence on why.`
- Changelog line: `- A manager's settle shows the user its plain reason on the Decided notice instead of the research or decision cite; \`pass_round\`'s settle takes a required \`reason\`.`

GIVEN a pass_round settle with choice 2, cite `R30.4 …` and reason `Research backed: …` WHEN the round is settled
THEN the user's Decided notice reads `Settled in review: b2. Research backed: …` and the asker's answer notes hold
the cite.
GIVEN a settle with a blank reason WHEN pass_round runs THEN the call is refused at that item with the pinned problem.
GIVEN a saved review whose settle has no `reason` WHEN it is read THEN the settle reads with `reason: ''`.
GIVEN a saved form with a settle that has no `reason` WHEN it is reopened THEN it replays without a refusal, and its
Decided notice reads `Settled in review: <pick>.` with no cite.

Tests:

- `round.test.ts`, `describe('settledRound')`: every expected `context` (`'Settled in review: b2. Source: R30.4'`
  and its siblings, measured at plan time at lines 3362–3466, re-verify) becomes the `reason` text, and every settle
  fixture gains a `reason`. Add a row to the existing refusal cases for a blank `reason` with
  `requireReason: true`, asserting the pinned problem. Add a row with `reason: ''` and `requireReason: false`,
  asserting the notice context `Settled in review: <pick>.`
- `form-store.test.ts`: the settle fixtures (lines 289 and 306, measured at plan time) gain `reason`. The expected
  readbacks (about lines 310, 412 and 421) change to match. Add a row that reads a saved settle without `reason`
  and asserts `reason: ''`.
- `start.test.ts`: the `pass_round` settles built as untyped JSON (`SETTLE_D58` near line 1915, and near line 2122,
  measured at plan time) gain `reason`. They fail at run time, not at compile. Add two rows: a settle with no
  `reason` and a settle with `reason: 7`, each refused as a malformed item.
- `round-type.test.ts` (near lines 1020, 1021, 1065, 1378) and `form-service.test.ts` (near lines 3087, 3348): the
  settle fixtures gain `reason`. Add one `form-service.test.ts` row that reopens a saved form whose settle has no
  `reason` and asserts the replay succeeds.
- `engine-fakes.test-support.ts`: read its `settle: {` match; give it a `reason` when it builds a pass_round settle.
- `review.test.ts`: settle fixtures gain `reason` where the compile asks.
- Every fixture `reason` is a plain sentence with no record id, so no test puts an id in a notice.
- Run `grep -rn "cite:" src --include='*.ts'` to find any other settle fixture; give each a `reason`.

Done when: `npm run typecheck` (or the compile `npm test` runs) passes; the test gate runs the tests above;
`npm run lint` passes (changelog, boundary, layers).
Commit: one commit for the group

## Proof

Commit 5a05bf235 · proof: diff read: Produces reason on AgentFormSettle present; settledRound requireReason live/replay split; typecheck passed · concerns: formatter not run; forms SKILL.md and manager.md settle lines left to 03; replay-without-reason test sits in round-type.test.ts, not form-service.test.ts
