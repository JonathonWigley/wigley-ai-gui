# 05 — App Factory plugin: auto tier, no notice list

Status: not started
Type: Batch
Rung: hard · removes a decision kind and a report field across contract, main, page and layout, with the selftest walk re-pinned; no single existing instance covers it
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files (wigley-ai-gui):
- modify `src/plugins/factory/contract.ts`
- modify `src/plugins/factory/main/report-run.ts`
- modify `src/plugins/factory/main/decisions.ts`
- modify `src/plugins/factory/main/schedule-join.ts`
- modify `src/plugins/factory/main/selftest-fixture.ts`
- modify `src/plugins/factory/main/selftest-script.ts`
- modify `src/plugins/factory/page/factory-model.ts`
- modify `src/plugins/factory/page/factory-state.ts`
- modify `src/plugins/factory/page/factory-view.ts`
- modify `src/plugins/factory/layouts/layout.d.ts`
- modify `src/plugins/factory/layouts/default/layout.js`
- test `src/plugins/factory/main/decisions.test.ts`
- test `src/plugins/factory/main/report-run.test.ts`
- test `src/plugins/factory/main/schedule-join.test.ts`
- test `src/plugins/factory/main/start.test.ts`
- test `src/plugins/factory/page/factory-model.test.ts`
- test `src/plugins/factory/page/factory-state.test.ts`
- test `src/plugins/factory/page/factory-view.test.ts`

Trees:     wigley-ai-gui@main
Consumes:  the report shape 09 prints (contract A, `report.py report`): every candidate is a card; no `queue` and no `notice_reason` key; a run's `offered` is `{ "card": <int> }` (pinned in plan.md § File Structure, which 09 writes). The tier value `auto` (plan.md § File Structure) is never read by the app: the report carries no tier, so nothing here names it.
Produces:  contract A in `src/plugins/factory/contract.ts`:
           `export interface FactoryRun { …; offered: { card: number }; … }`
           `export interface FactoryCandidate` without `queue` and without `notice_reason`
           `export type FactoryDecision = 'approve' | 'reject' | 'keep' | 'rule_keep' | 'rule_discard' | 'rule_replace'`
           `export function memoryReviewOf(candidate: FactoryCandidate): FactoryMemoryReview | null` returning `candidate.memory_review ?? null`
           `export interface DecisionInput { held: …same union without 'revert'…; memoryReview: { canReplace: boolean } | null; failure: string | null }` in `src/plugins/factory/layouts/layout.d.ts`

Decisions:
- The Factory tab lists cards only. Every candidate in the report is a card; the notice branch goes everywhere it is read (plan.md § Design Overview row "Factory auto-applied changes": listed nowhere, no Revert / Leave applied list).
- `FACTORY_REPORT_SCHEMA` stays `'factory.report/2'`: the report loses fields and the app stops reading them, so an older report that still prints them reads fine (extra keys are ignored).
- `contract.ts`: drop `queue` and `notice_reason` from `FactoryCandidate`, `revert` from `FactoryDecision`, and `notice` from `FactoryRun.offered`. Rewrite the comments that name notices: the `offered` line reads "how many cards it queued"; the candidate comment loses the notice clause; the `FactoryDecision` comment keeps only the `rule_` sentence; `memoryReviewOf`'s comment loses "a notice never carries one". `FactoryCandidate.status` keeps its union as is.
- The app's only reader of a run's counts is contract A's `FactoryRun.offered` (through `readReport`); no app code parses a factory end line or a `notices` count (grep `notices` in `src/plugins/factory` finds only the `offered` comment and `main/start.test.ts` ~694's `APPLY_REPORT` comment, which Tests rewrites, at plan time). Dropping `notice` from `offered` is the whole end-line change on the app side.
- `report-run.ts`: drop `QUEUES` and the `.queue` check in `missingCandidateField`; the `readReport` comment names `slug`, `card` object and `memory_review` shape only.
- `decisions.ts`: `DECISIONS_OF` (keyed by queue) becomes one list of the findings-card decisions `['approve', 'reject', 'keep']`; its refusal text is `` `${decision} does not apply to a card.` ``. `revert` leaves `DECISIONS`. The closed-notice check (`isClosedNotice`, "has nothing to revert") goes, and `decide`'s comment drops "a revert of a notice closed without a change". `undecide` is unchanged apart from no longer meeting a notice.
- `schedule-join.ts` `toDecideOf`: count every candidate without a decision (the `candidate.queue === 'card' &&` guard goes).
- `factory-model.ts`: `markOf` loses the notice arm of `keep` (keep is always `↻` secondary) and the `revert` case; `summaryLine` and `summaryPart` lose `seen` and `reverted`; `CONFIRM_GROUPS`, `CONFIRM_HEADINGS` and `confirmGroupOf` lose `seen` and `revert`; `decisionOf` returns `{ held, memoryReview, failure }`.
- `layout.d.ts` `DecisionInput`: drop `queue`, `canRevert`, `noticeReason` and `'revert'`; its comment describes a findings card's Approve, Reject and Keep watching and a Memory Review card's four, nothing else.
- `layouts/default/layout.js` `decision`: no reason line above the buttons; a Memory Review card draws its four buttons, every other card draws `CARD_DECISIONS`; the Revert this change / Leave it applied / Seen branch goes; the muted line under the reason row is always `Deciding opens the next finding`.
- `factory-state.ts`: drop the `noticePassed` action and its reducer case, `MOVING_ACTIONS` and `passedNotice`. `factory-view.ts`: `moveWalk` goes and its callers dispatch the action directly; `decide` loses the notice branches (`approve ignored: … is a notice`, `reject ignored: … has nothing to revert`, reject-becomes-revert), so `x` on a finding is always `reject`. Its comment drops "On a notice, reject reverts and approve is ignored."
- `selftest-fixture.ts`: the `retro-tools-pointer` candidate (`queue: 'notice'`, commit `1ca56e84e`) goes, with `pointerFinding` and `pointerSession` when nothing else reads them; every candidate drops `queue` and `notice_reason`; every run's `offered` becomes `{ card: n }` with its current card count; the sample-week comment reads "the retro's two cards, the harness watch's one card, …". Retro weekly's `toDecide` stays 2. `unseen` stays as is (it counts finished runs, contract.ts line ~226, not candidates).
- `selftest-script.ts`: Retro weekly now walks 2 findings. Pinned expects: `'[factory] walk Retro weekly 1 of 2'`; the `a` step's alsoExpect `/^\[factory\] finding 2 of 2 The notes log carries agent traffic only$/`; the `<C-h>` step `'[factory] finding 1 of 2 Plan reader: list every name a rename touches'`; the `x` step (`decided notes-agent-only reject`) alsoExpects `/^\[factory\] summary Retro weekly$/` in place of `finding 3 of 3 …`. The `a`-on-notice step (screenshot `notice`) and the whole `notice` group go; the `summary` screenshot that sat on that group's `<C-l>` step (~100) moves to the `x` step, which now lands on the summary. The `apply` group counts five decisions, since the pointer's `revert` goes: `confirm 5 decisions` (~163, ~167), `apply done 5 of 5` (~171), and "confirms the five decisions" (~210). The header comment reads "Retro weekly (two cards)". The `next task` group then starts on the summary the walk group ends on.
- A saved factory store holding a `revert` decision from before needs no migration: its key names a notice finding the new report no longer lists, so `pruneDecisions` drops it (premise below).

Claims this task rests on (premise check reads each):
- `report.py report` is the only producer of contract A the app reads (`main/report-run.ts` `runReport`/`readReport`).
- Nothing outside `src/plugins/factory/**` reads `FactoryCandidate.queue`, `notice_reason`, `canRevert`, `noticeReason`, `passedNotice` or the `revert` decision (grep `src/` and `agent-plugin/`).
- `pruneDecisions` in `main/decisions.ts` drops decisions whose key the report no longer lists (test `pruneDecisions` › "drops the decisions and failures whose key the report no longer lists").
- `src/plugins/factory/page/demo-steps.ts` and `main/demo-steps.ts` name no notice and no `retro-tools-pointer`.
- `agent-guard.ts`'s `'revert'` (managers plugin) is a git verb, unrelated.

GIVEN a report whose candidates carry no `queue` WHEN `readReport` reads it THEN it returns `ok: true`
GIVEN a findings card WHEN `decide` gets `revert` THEN it throws `revert is not a decision.`
GIVEN a findings card WHEN `decide` gets `approve`, `reject` or `keep` THEN it saves it; any other decision on it throws `<decision> does not apply to a card.`
GIVEN the walk on a card WHEN the user presses `x` THEN the view saves `reject` (no revert path exists)
GIVEN the walk on an undecided card WHEN the cursor moves off it THEN no decision is saved
GIVEN a factory with two undecided cards and one decided WHEN `toDecideOf` runs THEN it returns 2

Tests:
- `main/decisions.test.ts` › `decide`: delete cases `approve on a notice`, `reject on a notice`, `revert on a rejected notice`, `notice revert`, `notice keep`, `rule_discard on a notice`, `rule_keep on a notice carrying a memory review`, `revert on a notice carrying a memory review`; change `revert on a card` to expect `revert is not a decision.`. The candidate helper drops its `queue` parameter and `notice_reason`; the fixture report's `b`, `closed`, `unopened` and `reviewed` become cards or go where only their notice mattered. `decisionsFile` › `an unopened notice, with no decision, is left out` becomes `an unopened card, with no decision, is left out`.
- `main/report-run.test.ts` › `readReport`: delete `a candidate queued neither as card nor notice`; `a candidate with its slug, queue and card` becomes `a candidate with its slug and card`; `CANDIDATE` drops `queue`.
- `main/schedule-join.test.ts`: the candidate helper drops `queue` and `notice_reason`; `a matched factory, its decided card subtracted and its notice never counted` becomes `a matched factory, its decided card subtracted`, its `fact-fix` notice candidate removed, its expected `toDecide` unchanged.
- `main/start.test.ts`: `SAMPLE_DECISIONS` drops `['retro/retro-tools-pointer', 'revert']` and its comment ("The sample week's six decisions") says five; `APPLY_REPORT`'s `watch/b` and `watch/unopened` become cards (its comment: "The card `retro/a`, then the cards `watch/b` and `watch/unopened`"); the candidate helper drops `queue` and `notice_reason`.
- `page/factory-model.test.ts`: delete `markOf` › `keep on a notice` and `revert`; `summaryLine` › `counts each part and leaves out the zero ones` loses its notice findings `n` and `m` and expects no `seen` or `reverted` part; `confirmSheetOf` drops its notice candidate `s`; `cardOf` › delete `a notice draws the findings card whatever it carries`; `decisionOf` › delete `a notice carries its reason` and `a card carries none` (the field is gone) and delete `a notice` from the memory-review table; the fixture `offered` becomes `{ card: 0 }`.
- `page/factory-state.test.ts`: delete the `passedNotice` describe; delete `an undecided notice after it` and `a decided notice after it, so none is left` from the next-undecided table and `noticePassed records keep and leaves the cursor` from the reducer table; the candidate helper drops `queue`/`notice_reason`, fixture `n1` goes or becomes a card, and `decisions({ [N1]: 'revert' })` uses `'reject'`.
- `page/factory-view.test.ts`: delete `x on a notice reverts it`, `x on a rejected notice does nothing`, `a on a notice does nothing`, `moving off an undecided notice marks it seen, then moves once`, `a notice draws its reason above the decision's buttons`, and the `a card draws no reason line` table (the reason line is gone); the fixture drops `n1` and `r1` and `notice_reason`. Add `x on a card rejects it` (press `reject` at `retro/c1`; expects `factory.decide` with `decision: 'reject'` and the log `decided c1 reject`) and `moving off an undecided card saves nothing` (`nextFinding` from `retro/c1`; `setup.runs` is `[]`), which carry the two walk GIVENs. Fixture counts in the neighbouring `finding n of m` expectations shift with `n1` and `r1` gone.
- `main/selftest-fixture.test.ts` is unchanged and must still pass (`keys every failure to a finding the report lists`).

Done when: from `/Users/jonathonwigley/Documents/wigley-ai-gui` (the run's worktree), `npm run typecheck`, `npm run lint` and `npm test -- src/plugins/factory` pass, and these greps print nothing:
- `grep -rnI "notice" src/plugins/factory` (no exclusions: the plugin keeps no other notice)
- `grep -rnI "revert\|Leave it applied\|canRevert\|noticeReason\|passedNotice" src/plugins/factory` except the fixture's card `risk` prose `'Low; revert the one edit to undo it.'` in `main/selftest-fixture.ts`
The Factory tab self-test (`Space k f` walk) and its look run live in task 11 (Final verification).
Commit:    one commit for the group: "Factory tab: list cards only, drop the notice queue, Revert and Leave applied"

## Premises

| Premise | Tree | Kind | Verdict | Evidence |
|---|---|---|---|---|
| The 18 files in Files exist (11 modify, 7 test) | wigley-ai-gui@main | tree | holds | every path under `src/plugins/factory/` resolves at 343c78b89 |
| 09 produces a report whose candidates carry no `queue` or `notice_reason`, every candidate a card, `offered` `{ "card": <int> }`, schema `factory.report/2` | plan | sibling | holds | `09-ai-factory.md` Produces (ten candidate keys, `offered` `{"card": <int>}`) and Decisions (`queued()` lists carded candidates only; schema string unchanged) |
| Tier value `auto` is named in plan.md File Structure, and the app never reads a tier | plan / wigley-ai-gui@main | sibling | holds | plan.md § File Structure "Factory tier value `auto`"; `git grep -w tier` over `src/plugins/factory` finds nothing |
| `FACTORY_REPORT_SCHEMA` is `'factory.report/2'` | wigley-ai-gui@main | tree | holds | `src/plugins/factory/contract.ts` 12 |
| `FactoryRun.offered` is `{ notice; card }` with the comment "how many notices and cards it queued" | wigley-ai-gui@main | tree | holds | `src/plugins/factory/contract.ts` 39, 45 |
| `FactoryCandidate` has `queue: 'card' \| 'notice'` and `notice_reason`, and a comment naming notices | wigley-ai-gui@main | tree | holds | `src/plugins/factory/contract.ts` 49–66 |
| `FactoryDecision` holds `revert`, its comment has a notice sentence and a `rule_` sentence | wigley-ai-gui@main | tree | holds | `src/plugins/factory/contract.ts` 162–171 |
| `memoryReviewOf` gates on `queue === 'card'`, comment "a notice never carries one" | wigley-ai-gui@main | tree | holds | `src/plugins/factory/contract.ts` 100–105 |
| `FactoryState.unseen` counts finished runs, not candidates (contract.ts line ~218) | wigley-ai-gui@main | tree | holds | `src/plugins/factory/contract.ts` 226 (comment 219–220: "factory runs finished this week"); line is 226, not ~218 |
| Retro weekly's fixture `toDecide` is 2 | wigley-ai-gui@main | tree | holds | `src/plugins/factory/main/selftest-fixture.ts` 478 |
| No app code parses a factory end line or a `notices` count; grep `notices` in `src/plugins/factory` finds only the `offered` comment | wigley-ai-gui@main | tree | false | the substance holds (no parser), but the grep also finds `src/plugins/factory/main/start.test.ts` 694, the `APPLY_REPORT` comment "then the notices `watch/b` and `watch/unopened`" (the task's Tests already rewrite it) |
| `report-run.ts` has `QUEUES` and a `.queue` check in `missingCandidateField`; the `readReport` comment names `queue` | wigley-ai-gui@main | tree | holds | `src/plugins/factory/main/report-run.ts` 83, 92–94, 141–142 |
| `report.py report` is the only producer of contract A the app reads (`runReport`/`readReport`) | wigley-ai-gui@main | tree | holds | `src/plugins/factory/main/report-run.ts` 170–216 runs `<script> report`; `src/plugins/factory/main/start.ts` 386 sets `report` only from `runReport`'s outcome; the self-test fixture is a held sample state, not a report read |
| `decisions.ts` has `DECISIONS_OF` keyed by queue, refusal `` `${decision} does not apply to a ${candidate.queue}.` ``, `revert` in `DECISIONS`, the `isClosedNotice` check, and `decide`'s comment naming "a revert of a notice closed without a change" | wigley-ai-gui@main | tree | holds | `src/plugins/factory/main/decisions.ts` 31–35, 45–53, 86–89, 100–102, 121–125 |
| `decide` with a non-member decision throws `<decision> is not a decision.` (so `revert` after removal throws `revert is not a decision.`) | wigley-ai-gui@main | tree | holds | `src/plugins/factory/main/decisions.ts` 114–116 |
| `undecide` needs no change apart from no longer meeting a notice | wigley-ai-gui@main | tree | holds | `src/plugins/factory/main/decisions.ts` 141–151: no queue or notice read |
| `pruneDecisions` drops decisions and failures whose key the report no longer lists, with the named test, and runs on each report | wigley-ai-gui@main | tree | holds | `src/plugins/factory/main/decisions.ts` 174–184; `src/plugins/factory/main/decisions.test.ts` 515–516; `src/plugins/factory/main/start.ts` 286 |
| A saved `revert` decision needs no migration: the store load does not validate decision values | wigley-ai-gui@main | tree | holds | `src/plugins/factory/main/factory-store.ts` and `start.ts` hold no decision-value check; the notice keys leave the report per 09, so `pruneDecisions` drops them |
| `schedule-join.ts` `toDecideOf` guards with `candidate.queue === 'card' &&` | wigley-ai-gui@main | tree | holds | `src/plugins/factory/main/schedule-join.ts` 186–200 |
| `factory-model.ts`: `markOf` keep has a notice arm and a `revert` case; `summaryLine`/`summaryPart` have `seen` and `reverted`; `CONFIRM_GROUPS`, `CONFIRM_HEADINGS`, `confirmGroupOf` have `seen` and `revert`; `decisionOf` returns `queue`, `canRevert`, `noticeReason` | wigley-ai-gui@main | tree | holds | `src/plugins/factory/page/factory-model.ts` 292–297, 319–381, 418–455, 659–674 |
| `layout.d.ts` `DecisionInput` holds `queue`, `canRevert`, `noticeReason`, `'revert'`, with a comment naming notices | wigley-ai-gui@main | tree | holds | `src/plugins/factory/layouts/layout.d.ts` 119–140 |
| `layout.js` `decision` draws a notice reason line, a Revert this change / Leave it applied / Seen branch, `CARD_DECISIONS` for cards, and a muted line `Deciding opens the next finding` vs a notice text | wigley-ai-gui@main | tree | holds | `src/plugins/factory/layouts/default/layout.js` 18–22, 245–301 |
| `factory-state.ts` has the `noticePassed` action and reducer case, `MOVING_ACTIONS` and `passedNotice` | wigley-ai-gui@main | tree | holds | `src/plugins/factory/page/factory-state.ts` 57, 70–79, 152–176, 211–212; `withDecision` stays used by `decided` (493) |
| `factory-view.ts` has `moveWalk` with its callers, and `decide`'s notice branches and comment | wigley-ai-gui@main | tree | holds | `src/plugins/factory/page/factory-view.ts` 894–908, 933–969, 1082, 1149–1153, 1256 |
| On the walk, `x` on an undecided card saves `reject`; moving off an undecided card saves nothing once `moveWalk` goes | wigley-ai-gui@main | tree | holds | `src/plugins/factory/page/factory-view.ts` 911–931 (`saveOrClear`), 894–908 (the only save on a move is the notice keep) |
| `selftest-fixture.ts` holds the `retro-tools-pointer` candidate (`queue: 'notice'`, commit `1ca56e84e`), `pointerFinding`/`pointerSession` read only by it, `offered: { notice: 0, card: n }` per run, and the sample-week comment naming "one notice" | wigley-ai-gui@main | tree | holds | `src/plugins/factory/main/selftest-fixture.ts` 55–62, 189–230, 416, 433, 450, 519–523 |
| The fixture's card `risk` `'Low; revert the one edit to undo it.'` is the only `revert` left after the change | wigley-ai-gui@main | tree | holds | `src/plugins/factory/main/selftest-fixture.ts` 163; the other, `'None; the commit reverts cleanly.'` at 213, is in the pointer candidate that goes |
| `selftest-script.ts` pins `walk Retro weekly 1 of 3`, `finding 2 of 3 …`, `finding 1 of 3 …`, the `x` step's `finding 3 of 3 …`, the `notice` screenshot step and the `notice` group, header "two cards, then a notice" | wigley-ai-gui@main | tree | holds | `src/plugins/factory/main/selftest-script.ts` 16, 54–94, 96–115, 193–197 |
| After `x` on `notes-agent-only` the walk reaches the summary, so `next task` starts on it | wigley-ai-gui@main | tree | holds | `src/plugins/factory/page/factory-state.ts` 486–503: `decided` goes to `summary` with no undecided finding after |
| The listed pins are the only self-test pins the notice's removal changes | wigley-ai-gui@main | tree | false | `src/plugins/factory/main/selftest-script.ts` 163, 167, 171, 210: the `apply` group expects `confirm 6 decisions` (twice), `apply done 6 of 6` and "confirms the six decisions"; the sixth is the pointer's `revert`, so these become 5. Also the `summary` screenshot lives on the `notice` group's `<C-l>` step (100) and goes with that group unless moved |
| `src/plugins/factory/page/demo-steps.ts` and `main/demo-steps.ts` name no notice and no `retro-tools-pointer` | wigley-ai-gui@main | tree | holds | grep of both files finds no match; `main/demo-steps.ts` 21 holds `factoryFixtureState()`, which the fixture change covers |
| Nothing outside `src/plugins/factory/**` reads `queue`, `notice_reason`, `canRevert`, `noticeReason`, `passedNotice` or the `revert` decision (`src/`, `agent-plugin/`) | wigley-ai-gui@main | tree | holds | the only hits are unrelated `queue` members (builds, unity-pool, mailbox, work …) and `src/plugins/managers/main/agent-guard.ts` 46 |
| `agent-guard.ts`'s `'revert'` is a git verb | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/agent-guard.ts` 43–49: a list of git subcommands (`pull`, `cherry-pick`, `reset`, `revert`, `am`, `checkout`) |
| `decisions.test.ts` cases named in Tests exist (`approve on a notice` … `revert on a notice carrying a memory review`, `revert on a card`, `an unopened notice, with no decision, is left out`) and the fixture's `b`, `closed`, `unopened`, `reviewed` are notices | wigley-ai-gui@main | tree | holds | `src/plugins/factory/main/decisions.test.ts` 71–74, 145–250, 336 |
| `report-run.test.ts` cases `a candidate queued neither as card nor notice` and `a candidate with its slug, queue and card`, and `CANDIDATE` with `queue` | wigley-ai-gui@main | tree | holds | `src/plugins/factory/main/report-run.test.ts` 214, 252, 371 |
| `schedule-join.test.ts` case `a matched factory, its decided card subtracted and its notice never counted` with a `fact-fix` notice | wigley-ai-gui@main | tree | holds | `src/plugins/factory/main/schedule-join.test.ts` 480, 494 |
| `start.test.ts` `SAMPLE_DECISIONS` holds `['retro/retro-tools-pointer', 'revert']` with a "six decisions" comment; `APPLY_REPORT`'s `watch/b`, `watch/unopened` are notices; its decisions on them are `keep` only | wigley-ai-gui@main | tree | holds | `src/plugins/factory/main/start.test.ts` 409–416, 676–712, 722, 769, 1075 |
| `factory-model.test.ts` cases named in Tests exist (`keep on a notice`, `revert`, `counts each part and leaves out the zero ones`, `confirmSheetOf` candidate `s`, `a notice draws the findings card whatever it carries`, `a notice carries its reason`, `a card carries none`, `a notice` in the memory-review table) and fixture `offered` `{ notice: 0, card: 0 }` | wigley-ai-gui@main | tree | holds | `src/plugins/factory/page/factory-model.test.ts` 102, 342, 361, 426, 521, 849, 882, 887, 919 |
| `factory-state.test.ts` has the `passedNotice` describe, the two next-undecided notice cases, `noticePassed records keep and leaves the cursor`, fixture `N1` and `decisions({ [N1]: 'revert' })` | wigley-ai-gui@main | tree | holds | `src/plugins/factory/page/factory-state.test.ts` 63, 243, 249, 286, 296, 546 |
| `factory-view.test.ts` cases named in Tests exist and its fixture holds `n1`, `r1` and `notice_reason` | wigley-ai-gui@main | tree | holds | `src/plugins/factory/page/factory-view.test.ts` 41, 86–93, 239, 252, 260, 446, 516, 520 |
| `selftest-fixture.test.ts` has `keys every failure to a finding the report lists` and needs no change | wigley-ai-gui@main | tree | holds | `src/plugins/factory/main/selftest-fixture.test.ts` 34; the fixture's one failure keys `retro/notes-agent-only`, which stays |
| After the change, `grep -rnI "notice" src/plugins/factory` can print nothing (no notice outside the listed files) | wigley-ai-gui@main | tree | holds | the files holding `notice` are exactly the 17 listed source and test files; the two `.css` files and `sample-card.ts` hold none |

## Proof
