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
- The app's only reader of a run's counts is contract A's `FactoryRun.offered` (through `readReport`); no app code parses a factory end line or a `notices` count (grep `notices` in `src/plugins/factory` finds only the `offered` comment at plan time). Dropping `notice` from `offered` is the whole end-line change on the app side.
- `report-run.ts`: drop `QUEUES` and the `.queue` check in `missingCandidateField`; the `readReport` comment names `slug`, `card` object and `memory_review` shape only.
- `decisions.ts`: `DECISIONS_OF` (keyed by queue) becomes one list of the findings-card decisions `['approve', 'reject', 'keep']`; its refusal text is `` `${decision} does not apply to a card.` ``. `revert` leaves `DECISIONS`. The closed-notice check (`isClosedNotice`, "has nothing to revert") goes, and `decide`'s comment drops "a revert of a notice closed without a change". `undecide` is unchanged apart from no longer meeting a notice.
- `schedule-join.ts` `toDecideOf`: count every candidate without a decision (the `candidate.queue === 'card' &&` guard goes).
- `factory-model.ts`: `markOf` loses the notice arm of `keep` (keep is always `↻` secondary) and the `revert` case; `summaryLine` and `summaryPart` lose `seen` and `reverted`; `CONFIRM_GROUPS`, `CONFIRM_HEADINGS` and `confirmGroupOf` lose `seen` and `revert`; `decisionOf` returns `{ held, memoryReview, failure }`.
- `layout.d.ts` `DecisionInput`: drop `queue`, `canRevert`, `noticeReason` and `'revert'`; its comment describes a findings card's Approve, Reject and Keep watching and a Memory Review card's four, nothing else.
- `layouts/default/layout.js` `decision`: no reason line above the buttons; a Memory Review card draws its four buttons, every other card draws `CARD_DECISIONS`; the Revert this change / Leave it applied / Seen branch goes; the muted line under the reason row is always `Deciding opens the next finding`.
- `factory-state.ts`: drop the `noticePassed` action and its reducer case, `MOVING_ACTIONS` and `passedNotice`. `factory-view.ts`: `moveWalk` goes and its callers dispatch the action directly; `decide` loses the notice branches (`approve ignored: … is a notice`, `reject ignored: … has nothing to revert`, reject-becomes-revert), so `x` on a finding is always `reject`. Its comment drops "On a notice, reject reverts and approve is ignored."
- `selftest-fixture.ts`: the `retro-tools-pointer` candidate (`queue: 'notice'`, commit `1ca56e84e`) goes, with `pointerFinding` and `pointerSession` when nothing else reads them; every candidate drops `queue` and `notice_reason`; every run's `offered` becomes `{ card: n }` with its current card count; the sample-week comment reads "the retro's two cards, the harness watch's one card, …". Retro weekly's `toDecide` stays 2. `unseen` stays as is (it counts finished runs, contract.ts line ~218, not candidates).
- `selftest-script.ts`: Retro weekly now walks 2 findings. Pinned expects: `'[factory] walk Retro weekly 1 of 2'`; the `a` step's alsoExpect `/^\[factory\] finding 2 of 2 The notes log carries agent traffic only$/`; the `<C-h>` step `'[factory] finding 1 of 2 Plan reader: list every name a rename touches'`; the `x` step (`decided notes-agent-only reject`) alsoExpects `/^\[factory\] summary Retro weekly$/` in place of `finding 3 of 3 …`. The `a`-on-notice step (screenshot `notice`) and the whole `notice` group go. The header comment reads "Retro weekly (two cards)". The `next task` group then starts on the summary the walk group ends on.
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
- `main/start.test.ts`: `SAMPLE_DECISIONS` drops `['retro/retro-tools-pointer', 'revert']` and its comment says five decisions; `APPLY_REPORT`'s `watch/b` and `watch/unopened` become cards (its comment: "The card `retro/a`, then the cards `watch/b` and `watch/unopened`"); the candidate helper drops `queue` and `notice_reason`.
- `page/factory-model.test.ts`: delete `markOf` › `keep on a notice` and `revert`; `summaryLine` › `counts each part and leaves out the zero ones` loses its notice findings `n` and `m` and expects no `seen` or `reverted` part; `confirmSheetOf` drops its notice candidate `s`; `cardOf` › delete `a notice draws the findings card whatever it carries`; `decisionOf` › delete `a notice carries its reason` and `a card carries none` (the field is gone) and delete `a notice` from the memory-review table; the fixture `offered` becomes `{ card: 0 }`.
- `page/factory-state.test.ts`: delete the `passedNotice` describe; delete `an undecided notice after it` and `a decided notice after it, so none is left` from the next-undecided table and `noticePassed records keep and leaves the cursor` from the reducer table; the candidate helper drops `queue`/`notice_reason`, fixture `n1` goes or becomes a card, and `decisions({ [N1]: 'revert' })` uses `'reject'`.
- `page/factory-view.test.ts`: delete `x on a notice reverts it`, `x on a rejected notice does nothing`, `a on a notice does nothing`, `moving off an undecided notice marks it seen, then moves once`, and `a notice draws its reason above the decision's buttons` (keep `a card draws no reason line` only if the reason line still exists for something; otherwise delete the table); the fixture drops `n1` and `r1` and `notice_reason`.
- `main/selftest-fixture.test.ts` is unchanged and must still pass (`keys every failure to a finding the report lists`).

Done when: from `/Users/jonathonwigley/Documents/wigley-ai-gui` (the run's worktree), `npm run typecheck`, `npm run lint` and `npm test -- src/plugins/factory` pass, and these greps print nothing:
- `grep -rnI "notice" src/plugins/factory` (no exclusions: the plugin keeps no other notice)
- `grep -rnI "revert\|Leave it applied\|canRevert\|noticeReason\|passedNotice" src/plugins/factory` except the fixture's card `risk` prose `'Low; revert the one edit to undo it.'` in `main/selftest-fixture.ts`
The Factory tab self-test (`Space k f` walk) and its look run live in task 11 (Final verification).
Commit:    one commit for the group: "Factory tab: list cards only, drop the notice queue, Revert and Leave applied"

## Premises

## Proof
