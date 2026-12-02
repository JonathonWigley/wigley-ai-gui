# 16 — Hook points on the presenter route

Status: done
Type: Task
Rung: deep · it changes the `PresenterRoute` contract that sessions, forms, primer, the audio picker and managers all
read, and moves the stop report's text onto a hook list another task (17, 18) extends
Wave: 6 · Depends on: 13, 14
Plan: [plan.md](plan.md)

Pattern: the route's `reviewNote` today. It flows from `src/plugins/managers/main/start.ts` (the route) through
`src/contracts/presenter-route.ts` to `handOffText` in `src/plugins/forms/main/review.ts`. Read all three, and
`src/plugins/managers/main/stop-reports.ts`, before you start.

Files:     modify `src/contracts/presenter-route.ts` ·
           create `src/shared/presenter-hooks.ts` · test `src/shared/presenter-hooks.test.ts` ·
           modify `src/plugins/forms/main/review.ts` · test `src/plugins/forms/main/review.test.ts` ·
           modify `src/plugins/forms/main/review-tools.ts` · modify `src/plugins/forms/main/tool-definitions.ts` ·
           modify `src/plugins/forms/main/forms-tools.golden.txt` · modify `src/plugins/forms/main/selftest-script.ts` ·
           test `src/plugins/forms/main/start.test.ts` ·
           create `src/plugins/managers/main/hooks.ts` · test `src/plugins/managers/main/hooks.test.ts` ·
           modify `src/plugins/managers/main/start.ts` · test `src/plugins/managers/main/start.test.ts` ·
           modify `src/plugins/managers/main/stop-reports.ts` · test `src/plugins/managers/main/stop-reports.test.ts` ·
           modify `src/plugins/managers/main/review-note.ts` ·
           test `src/shared/agent-forms/presenter-routing.test.ts` · test `src/plugins/sessions/main/presenter-routes.test.ts` ·
           test `src/plugins/sessions/main/start.test.ts` · test `src/plugins/primer/main/start.test.ts` ·
           test `src/plugins/audio-picker/main/start.test.ts` ·
           modify `README.md` · modify `CHANGELOG.md` · modify `agent-plugin/scripts/relay/README.md`
Consumes:  From the tree: `PresenterRoute` (`src/contracts/presenter-route.ts`); `handOffText` and `createReviewHold`
           (`src/plugins/forms/main/review.ts`); `createReviewTools` (`src/plugins/forms/main/review-tools.ts`);
           `ANSWER_ROUND_DESCRIPTION` (`src/plugins/forms/main/tool-definitions.ts`); `MANAGER_REVIEW_NOTE`
           (`src/plugins/managers/main/review-note.ts`); `stopReportText`, `createStopReports`, `StopReportsDeps`
           ← 13 (`src/plugins/managers/main/stop-reports.ts`); the `main/start.ts` that 13 and 14 left;
           `errorText` (`src/shared/error-text.ts`); `PluginLog` (`src/contracts/log.ts`)
Produces:  in `src/contracts/presenter-route.ts`:
           - `type PresenterHookPoint = 'before-user' | 'after-user' | 'turn-end'`
           - `interface PresenterFormStop { stop: 'before-user' | 'after-user'; ownerSessionId: string; presentIn:
             string; formId: string; heading: string }`
           - `interface PresenterTurnEnd { stop: 'turn-end'; ownerSessionId: string; presentIn: string; how: 'idle' |
             'rested' }`
           - `type PresenterHookEvent = PresenterFormStop | PresenterTurnEnd`
           - `type PresenterHook = { [P in PresenterHookPoint]: { stop: P; line(event: Extract<PresenterHookEvent,
             { stop: P }>): string | null } }[PresenterHookPoint]`
           - `interface PresenterRoute { presentIn: string; reviews: boolean; hooks: readonly PresenterHook[] }`
             (`answers` and `reviewNote` are removed)
           in `src/shared/presenter-hooks.ts`:
           - `function hookLines(hooks: readonly PresenterHook[], event: PresenterHookEvent, log: PluginLog): string[]`
           in `src/plugins/managers/main/hooks.ts`:
           - `function createManagerHooks(deps: { answersForms(managerId: string): boolean }): readonly PresenterHook[]`
           - the pinned line texts below (task 10's skill reads them)
           in `src/plugins/managers/main/stop-reports.ts`:
           - `stopReportText(report: { workerTitle: string; workerId: string; project: string; how: 'idle' | 'rested';
             flow: Pick<SessionFlow, 'workflow' | 'stage'> | null; lines: readonly string[]; hookLines: readonly
             string[] }): string`
           - `StopReportsDeps.sessions: Pick<SessionsMainExports, 'closeRefusal' | 'project' | 'presenterOf'>`
Decisions:
- **Why** (Ruling 3517 Q2, Harness 3538 and 3573; the user's note): the user names the moments a form or a turn passes
  a manager as hook points, as a harness has hooks. Each hook point has a name. A behaviour is registered for one
  hook point and adds one line to that point's hand-off message. This task ships three hook points:
  - `before-user`: a form reaches the presenting session for review (the review hold's hand-off, task 06).
  - `after-user`: the user's answers reach the presenting session (task 17 builds this stop; this task names it and
    registers its behaviour).
  - `turn-end`: the owning session's turn ends (task 13's stop report).
  The form hand-off is its own specific hook point (`before-user`), so a later general hook point, such as "an owning
  session contacts its presenting session", joins `PresenterHookPoint` beside it. Do not build harness-side hooks.
- **One registry for both plugins** (drafter, Harness 3573): the registry is the route's `hooks` list. The vocabulary
  (`PresenterHookPoint`, the event shapes, `PresenterHook`) lives in `src/contracts/presenter-route.ts`, which
  sessions, forms and managers already import. Forms fires the two form hook points: it reads
  `sessions.presenterOf(owner).hooks` when it writes a hand-off. Managers fires `turn-end`: its stop report reads
  `sessions.presenterOf(worker).hooks`. Forms never knows a turn end, and managers never builds a form hand-off.
  The contract names no manager or worker: it speaks of owning and presenting sessions (plan boundary rule).
- **`PresenterRoute.answers` goes** (Ruling 3517 Q3, drafter): after this task nothing reads it. The switch reaches the
  presenting agent as a `before-user` line, and `answer_round` does not check it. **`PresenterRoute.reviewNote`
  goes**: the `before-user` hooks replace it. Update the contract comment on `PresenterRoute`: `hooks` is "the
  behaviours that add lines to the hand-off message at each hook point, in order".
- **`hookLines`** (drafter): for each hook in `hooks`, in list order, whose `stop` equals `event.stop`, call `line`.
  Keep each result that is a string with a non-blank trim. A `line` that throws: log `presenter hook failed at
  <stop>: <errorText(error)>` and go on with the next hook. Do not trim the kept lines. It lives in `src/shared`, not
  in the contract file: `src/contracts/` holds types and constants only.
- **The manager hooks** (pinned; task 10's skill reads them). `createManagerHooks` returns these four, in this order:
  1. `before-user`, the Answers forms switch line. `deps.answersForms(event.presentIn)` true:
     `Answers forms switch: on. You may answer design and scope questions you are sure of with answer_round, as well as unblock and approval questions.`
     False:
     `Answers forms switch: off. You may answer unblock and approval questions with answer_round; pass design and scope questions to the user.`
     (3438 Q1: a manager answers unblock and approval items by default; the switch adds design and scope questions;
     an `approves` item always reaches the user, which the app enforces.)
  2. `before-user`, the recommendation review line: `MANAGER_REVIEW_NOTE` (`Load auri:managing-workers first.`), as
     today's `reviewNote` line.
  3. `after-user`, the answer review line (rule 10):
     `Load auri:managing-workers first. Before the worker gets these answers, check them against the user's earlier decisions, the notes in this form, and what each pick leaves undefined for the worker. Never change an answer yourself.`
  4. `turn-end`, the nudge line, today's last stop-report line with `<worker id>` from `event.ownerSessionId`:
     `Load auri:managing-workers first. Then nudge the worker with run_command chat.sendTo, arg { sessionId: "<worker id>", text }, or ask the user with your own form.`
  None returns null in this task. Each reads only its event and `deps`.
- **The route** in `main/start.ts`: build the hooks once at start with `createManagerHooks({ answersForms: (managerId)
  => published.managers[managerId]?.answersForms ?? false })`. The route returns `{ presentIn: managerId, reviews:
  true, hooks }`. A switch flip already fires `route.changed()` through `commit`; the line reads the state when the
  hand-off is written, so no new wiring is needed.
- **`review-note.ts`**: keep `MANAGER_REVIEW_NOTE`. Change its comment to: "The line that points a manager's agent to
  its skill; the review, answer review and nudge hooks start with it."
- **The `before-user` hand-off** (`handOffText`, task 06's pinned layout, changed). The `hand` argument loses
  `answers` and `reviewNote` and gains `hookLines: readonly string[]`. Lines, joined by `\n`:

  ```
  A form from "<ownerTitle>" (row <ownerId>) waits for your review: round <roundId>, "<heading>".
  <overview>
  Items:
  - <noun> <n>[: <reviewText>]
  …
  <hook line 1>
  …
  <hook line n>
  Next: call pass_round with round_id <roundId>, or answer_round for the items you are sure of.
  ```

  The `Answers switch:` line and the `, since the answers switch is on` clause are gone. The `answer_round` clause is
  always written, because the presenting agent may always answer (3438 Q1). No hook lines: no line between the items
  and `Next:`. The 4000-code-point rule of task 06 stays: the short form keeps the hook lines and the `Next:` line.
- **Where the lines come from** (`createReviewHold`'s `heldRound`): `hookLines(route.hooks, { stop: 'before-user',
  ownerSessionId: owner, presentIn: route.presentIn, formId: form.formId, heading: form.form.heading }, log)`, with
  the route `heldRound` already reads.
- **The gate** (Ruling 3517 Q3): `answer_round` refuses only an item with a choice that approves an action
  (`approvesAnyChoice`, as today). Remove the `!reached.route.answers` refusal and its text from `answerRound` in
  `review-tools.ts`. `reach` then returns `{ held }` without the route; remove the `PresenterRoute` import if it is no
  longer used.
- **`answer_round`'s description**, replace `ANSWER_ROUND_DESCRIPTION` with (pinned):
  `Answer a form held for your review yourself. In answers, send one entry per item you are sure of: kind and index (1-based within that kind) name the item, and entry is its answer as the form's saved body holds it — a question {choice, notes?}, a finding {choice, action, notes?} with choice 0 for an action picked alone, or {not_applicable: true}. An item with a choice that approves an action is the user's alone: leave it out. items and note change what the user sees, as in pass_round. When every question and finding has an answer, the asking agent's call returns your answers at once, marked answered_by: reviewer; otherwise the form shows to the user in this session with your answers filled in. The review message says which questions you may answer.`
  Regenerate `forms-tools.golden.txt` through its test (`mcp-wording.test.ts` writes it with `toMatchFileSnapshot`;
  run vitest with `-u` on that file only, then read the diff: only this description changes).
- **The turn-end hook point** (Harness 3573): the stop report is the `turn-end` hand-off. `stopReportText` takes
  `hookLines` in place of its fixed last line and writes them after the reply lines, one per line. In `finished`,
  after the skip rules of task 13 (unchanged, same order), read `route = deps.sessions.presenterOf(workerId)` and pass
  `hookLines(route?.hooks ?? [], { stop: 'turn-end', ownerSessionId: workerId, presentIn: managerId, how }, log)`.
  With the manager hooks, the text is identical to task 13's pinned text, so task 13's text tests keep their expected
  strings. `stop-reports.ts` no longer imports `MANAGER_REVIEW_NOTE`. A later behaviour (task 18: plan ready → run
  clear-and-make) is a further `turn-end` hook in `createManagerHooks`; it may read `workflowFlowsSlot` through a
  new `deps` member then.
- **Other route literals**: every object literal typed `PresenterRoute` drops `answers` and `reviewNote` and gains
  `hooks: []` (or the hooks the test needs). The tree has them in each test file of Files and in
  `src/plugins/forms/main/selftest-script.ts` (the routed self-test session). `src/plugins/agent-form-fakes.test-support.ts`
  holds a `Map<string, PresenterRoute>` and no literal: leave it unless the compile fails.
- **Docs** (Ruling R3: a task that changes a user-visible behaviour writes its own lines):
  - `README.md` tool row `answer_round`: `Answer a form held for your review yourself; an item with a choice that approves an action always goes to the user.`
    Keep the table's column padding.
  - `CHANGELOG.md` `## Unreleased`: reword task 06's line (do not add one) to: `A session's forms can go to another
    session for review first: that session's agent shows each one to the user with \`pass_round\`, or answers the
    items it is sure of with \`answer_round\`; a choice that approves an action always goes to the user.`
  - `agent-plugin/scripts/relay/README.md` § the `answer_round` bullet: remove `It fails while the reviewing
    session's answers switch is off, and for an item with a choice that approves an action.` and write `It fails for
    an item with a choice that approves an action.`
  - Task 10 adds the skill's text about hook points and the switch line; this task adds no `AGENTS.md` line.
- **Boundary** (plan rule): `presenter-route.ts`, `presenter-hooks.ts`, forms' files and their tests name no manager or
  worker. The `turn-end` event says `ownerSessionId` and `presentIn`.

GIVEN hooks at two points WHEN `hookLines` runs for one point THEN only that point's non-blank lines come back, in list order
GIVEN a hook whose `line` throws WHEN `hookLines` runs THEN the log holds `presenter hook failed at <stop>: <reason>` and the other hooks' lines still come back
GIVEN a manager with the switch off WHEN a worker's round is held THEN the hand-off holds the switch-off line, then `Load auri:managing-workers first.`, then the `Next:` line with the `answer_round` clause
GIVEN the switch on WHEN `answer_round` answers a design question THEN it is accepted (no switch refusal)
GIVEN an item with an approving choice WHEN `answer_round` answers it THEN it is refused as today
GIVEN worker W of running M WHEN W's turn finishes THEN M gets task 13's pinned text, its last line from the `turn-end` hook

Tests:
- `presenter-hooks.test.ts` — `hookLines_PicksThePointsLines` (`it.each`) — catches a line from another point or a
  lost line. Rows: hooks `[before 'a', after 'b', before 'c']`, event `before-user` → `['a', 'c']`; event `after-user`
  → `['b']`; a `before-user` hook returning `null` and one returning `'  '` → `[]`; event `turn-end` with no
  `turn-end` hook → `[]`. `hookLines_AThrowingHook_LogsAndGoesOn`: hooks `[throws Error('boom'), 'x']` at
  `before-user` → `['x']`, the log holds exactly `presenter hook failed at before-user: boom`.
- `hooks.test.ts` — `createManagerHooks_Lines` (`it.each`) — catches a changed text the skill reads, or a hook at the
  wrong point. Rows: `before-user` with `answersForms` false → `[<switch-off line>, 'Load auri:managing-workers
  first.']`; with true → `[<switch-on line>, 'Load auri:managing-workers first.']`; `after-user` → `[<rule-10 line>]`;
  `turn-end` with `ownerSessionId: 'row-w'` → `[<nudge line with "row-w">]`. Each row runs through `hookLines` and
  asserts the exact strings pinned above.
- `review.test.ts` — rewrite the `handOffText` rows: `hookLines: ['Read the review guide first.']` → that line between
  the items and `Next: call pass_round with round_id r-1, or answer_round for the items you are sure of.`;
  `hookLines: []` → no line between them. Remove the switch rows. The 4000 row keeps the hook line in the short form.
- `start.test.ts` (forms) — remove `answers` and `reviewNote` from the routed fixture; the route's `hooks` hold one
  `before-user` hook returning `'Read the review guide first.'`; the hand-off assertions read that line. Replace the
  `the answers switch off` row of the `answer_round` table (line 1162 today) with a row where a question is answered
  and accepted. Catches the gate left in place.
- `start.test.ts` (managers) — the route assertion (line 783 today) expects `{ presentIn, reviews: true, hooks }` and
  checks `hookLines(route.hooks, <before-user event>, log)` gives the switch line for the manager's switch state, before
  and after `toggleAnswers`. Catches a switch line that reads a stale state.
- `stop-reports.test.ts` — the fake `sessions` gains `presenterOf` returning `{ presentIn: 'row-m', reviews: true,
  hooks: createManagerHooks(…) }`; the `stopReportText` rows pass `hookLines: [<nudge line>]` and keep their expected
  strings; one new row: `presenterOf` returning null → the text ends after the reply lines. Catches the nudge line lost
  in the move.
- The other test files in Files: only the literal change; no new test.

Self-test: none new. The forms self-test's routed session keeps its steps with `hooks: []`.
Done when: compiles (`npm run typecheck`), `npm run lint` passes, the tests above and the test files in Files pass
Commit:    one commit for the group

## Proof

Commit 67248ad1 · proof: diff read: PresenterRoute {presentIn, reviews, hooks}, hookLines, createManagerHooks, stop report via turn-end hooks; wave 6 typecheck clean; golden regenerated; forms, managers, sessions, primer, audio-picker tests pass · concerns: PresenterHook.line takes PresenterHookEvent & {stop: P}, since Extract over the two-point form stop gives never; hookLines calls each hook through one cast; the answers-switch-off answer_round row dropped as a duplicate; managers design.md lines 8 and 84 stale (task 11)
