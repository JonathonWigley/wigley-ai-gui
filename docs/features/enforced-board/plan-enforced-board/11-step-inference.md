# 11 — Step inference and run switch

Status: done
Type: Batch
Rung: deep · crosses the pure fold, the flow's saved shape, the live turn's event order in `start.ts` and the declarations in two repos
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files (ai):
- modify `wigley-ai-marketplace/plugins/wigley/auri.json`

Files (app):
- modify `src/contracts/contributions.ts`
- modify `src/plugins/workflow/contract.ts`
- modify `src/plugins/workflow/flow.ts`
- modify `src/plugins/workflow/declared/triggers.ts`
- modify `src/plugins/workflow/declared/build-main.ts` (`afterMatch`'s `enteredFrom`)
- modify `src/plugins/workflow/declared/workflows-reader.ts`
- modify `src/plugins/workflow/declared/fixtures/sample-auri.json`
- modify `src/plugins/workflow/main/agent-signals.ts`
- modify `src/plugins/workflow/main/turn-work.ts`
- modify `src/plugins/workflow/main/flow-store.ts`
- modify `src/plugins/workflow/main/start.ts`
- test `src/plugins/workflow/flow.test.ts`
- test `src/plugins/workflow/declared/build-main.test.ts`
- test `src/plugins/workflow/declared/workflows-reader.test.ts`
- test `src/plugins/workflow/declared/sample-workflows.test.ts`
- test `src/plugins/workflow/main/agent-signals.test.ts`
- test `src/plugins/workflow/main/turn-work.test.ts`
- test `src/plugins/workflow/main/flow-store.test.ts`
- test `src/plugins/workflow/main/start.test.ts`

Consumes: nothing from another task. Reads `MAIN_AGENT_ID` and `AgentEvent` (`src/contracts/agent.ts`), the existing
`switchRun`, `stageFinishes` and `applyClaim` in `flow.ts`, and `turnWork` in `main/start.ts`.

Produces:
- `WorkflowSignal` in `src/plugins/workflow/contract.ts`:
  - `fileWritten` becomes `{ type: 'fileWritten'; path: string; agentId: string }`
  - new `{ type: 'appToolCalled'; tool: string }` — the main agent called the app tool `tool` (bare name)
  - new `{ type: 'workResumed'; at: number }` — `at` is the turn's start, epoch ms
- `export type TurnFact = Extract<WorkflowSignal, { type: 'fileWritten' | 'appToolCalled' }>` in `contract.ts`
- `SessionFlow` gains `stepReportedInTurn: boolean` and `turnFacts: readonly TurnFact[]` (neither saved)
- `TriggerDecl` in `src/contracts/contributions.ts` gains `| { tool: string; from?: string[]; when?: PredicateDecl[] }`
- `TurnWork.didWork(sessionId: string): boolean` in `src/plugins/workflow/main/turn-work.ts`: a main-agent `work`
  tool call this turn that the harness did not mark `readsOnly` (the flag `reminderDue` already reads)
- `TurnWork.didResumeWork(sessionId: string): boolean` in the same file: as `didWork`, with `Bash` calls left out
  (Decision 7a)
- `const RESUMED_RUN_LABEL = 'new work'` in `flow.ts` (module-private)

Decisions:
1. **Fact triggers in `auri.json`, two new kinds in the app.** `fileWritten` is a built-in `event` value beside
   `turnEnded`, `planChanged` and `planGone`; `tool` is a fourth trigger kind. The reader accepts exactly one of
   `skill`, `step`, `event`, `tool` (reason `<path>: not exactly one of skill, step, event and tool`), and a `tool`
   trigger takes no `clearsPlan` (`<path>.clearsPlan: a tool trigger takes no clearsPlan`) and no `planFromArgs`
   (the existing `only a skill trigger takes it`). `uses-plan.ts` needs no change: a `tool` trigger's `when` is read
   by the existing `hasPlanPredicate`.
2. **Only the main agent's facts move a stage** (the existing "Only the main agent moves the stage" rule).
   `agent-signals.ts` gives `fileWritten` for every agent with its `agentId` (the plan capability still reads a
   subagent's `plan.md` write), and the `fileWritten` event trigger matches only `agentId === MAIN_AGENT_ID`.
   `appToolCalled` is given only for a main-agent `toolStarted` whose `appTool` is set; a subagent's app tool call,
   and any tool with no `appTool`, gives no signal. Every path counts for `fileWritten`: a notes or scratch file the
   main agent writes while still interviewing moves a Spike or Medium run to Make too. Add no path filter.
3. **The agent's report wins in its turn.** After the stage rules, `foldFlow` sets `stepReportedInTurn = true` when the
   signal is `stepReported` and the flow's stage afterwards equals `signal.step`. It is set false by `turnStarted`,
   `cleared`, `conversationCleared`, `workResumed`, and a claim whose claimer is another workflow. While it is true, a
   `fileWritten` event trigger and a `tool` trigger never match (`triggers.ts`). `skill`, `step` and the other `event`
   triggers are unaffected: Large's `wigley:review` after a reported `fix`, and plan ready after a reported `cold_read`,
   still move the flow.
4. **Turn facts and the late-claim replay (A3).** `applyBookkeeping` appends to `turnFacts`: the main agent's first
   `fileWritten` of the turn (later ones and every subagent's are not kept), and each `appToolCalled` whose `tool` is
   not in the list yet. `turnStarted`, `cleared` and `conversationCleared` empty it. When `applyClaim` moves the flow to
   another workflow (claimer id differs from the flow's workflow before the claim), `foldFlow` folds each kept fact,
   in order, through the new workflow's stage rules and `afterStage` only (not `foldFields`, so the plan fold never
   sees a fact twice), after the claim signal's own stage rules. The list stays after the replay, so a move-up later in
   the same turn replays it again into the larger workflow.
5. **Neither turn field is saved.** `flow-store.ts` leaves `stepReportedInTurn` and `turnFacts` out of the saved flow and
   loads every flow with `false` and `[]`, as it does `turnRunning` and `taskLedger`. `newFlow` and every other
   `SessionFlow` literal the typecheck names (`sampleFlow` in `contract.ts`, test fixtures) take the same values.
   `sameFlow` compares `stepReportedInTurn` by value and `turnFacts` by JSON.
6. **Resumed work ends a finished run (B1/C1, A2).** `foldFlow` handles `workResumed` before the claim: when the flow's
   stage `finishes` (`stageFinishes`), it calls `switchRun(next, RESUMED_RUN_LABEL, 'workflow', signal.at)` and returns
   the flow to the Checklist flow: `workflow = CHECKLIST_WORKFLOW_ID`, `stage = CHECKLIST_STAGE`, `movedUpFrom = null`,
   `plan = null`, `counters = {}`, `enteredFrom = null`, `countdownEndsAt = null`, `checklistReported = false`,
   `stepReportedInTurn = false`. On a stage that does not finish it changes nothing. `RunStart.kind` gains no member.
7. **Who folds `workResumed`.** `main/start.ts` keeps a module-local `Set<string>` of sessions whose live turn started on
   a finishing stage: after folding a live (not replayed) `turnStarted` signal it adds the session when
   `stageFinishes(flow)`, else removes it; a `turnEnded` signal, `chat.sessionCleared`, `sessions.hostSessionChanged`
   and `sessions.ended` remove it. After every signal of a live agent event has folded (on the immediate path and on the
   path that waits for the plan read), when the set holds the session and `turnWork.didWork(sessionId)` is true, it
   removes the session and, when the flow's stage still finishes, applies
   `{ type: 'workResumed', at: flow.turnStartedAt ?? event.at }` as a live signal. A read-only turn (a question
   answered, a subagent's result read) never folds it; a turn that reports `done` mid-turn and then works does not
   either, since its turn started on a stage that does not finish. `markUnclaimedWork` at the turn's end then tags the
   session `No workflow` as any unclaimed work.
7a. **A Bash call alone never resumes a finished run.** `didWork` stays as defined (it also drives `reminderDue`), but
   the `workResumed` check above reads `turnWork.didResumeWork(sessionId)` (a main-agent `work` call this turn that is
   neither `readsOnly` nor `Bash`) or a `fileWritten` fact in the flow's `turnFacts`. A question answered with
   `git log` or `grep` on a finished run keeps it finished; an edit through Edit or Write starts the new run. The app
   keeps no list of read-only shell commands: a classifier of command lines would be a second, drifting truth, and an
   edit through the shell is outside the agent rules (Edit or `replace-exact`). Test rows in `turn-work.test.ts`: a
   Bash-only turn → false; Bash plus Edit → true; Write alone → true; a `readsOnly` Read → false.
8. **Base rows switch too (B2/C2).** `applyClaim`'s `switchesRun` drops `next.base === null &&`. `workResumed` applies
   with or without a base. `conversationCleared` keeps its `next.base === null` check: a `/clear` on a manager row
   still starts no run (not part of this cause).
9. **Claimed-skill triggers may take `from` (A5).** `checkClaims` in `workflows-reader.ts` keeps refusing `when` and
   accepts `from` when it lists the workflow's first stage — the first stage whose `enter` holds a `skill` trigger, as
   `firstStageOf` in `build-main.ts` picks it — by id or through a group. Reasons, replacing
   `the claimed skill <skill> takes no from and no when`:
   - `<triggerPath>: the claimed skill <skill> takes no when`
   - `<triggerPath>: the claimed skill <skill> takes a from only when it lists <first stage id>, where a claim lands`
10. **`auri.json` (ai) and its fixture copy (app) take the same edit.** Every change below is made to both
    `wigley-ai-marketplace/plugins/wigley/auri.json` and `src/plugins/workflow/declared/fixtures/sample-auri.json`, whose
    `workflows` arrays stay equal (compared with sorted keys). Pinned, by workflow and stage id; "+" adds a trigger
    after the existing ones:
    - **small** — `scope.enter` = `[{ "skill": "wigley:small", "from": ["scope", "done", "answered"] }]`;
      `build` + `{ "event": "fileWritten", "from": ["scope"] }`; `check` + `{ "skill": "wigley:review", "from":
      ["scope", "build"] }`; `land` + `{ "skill": "wigley:wrap-up", "from": ["scope", "build", "check"] }`
    - **medium** — `interview` gains `"step": "interview"` and `enter` = `[{ "skill": "wigley:medium", "from":
      ["interview", "done"] }, { "step": "interview" }]`; `build` + `{ "event": "fileWritten", "from": ["interview"] }`;
      `review` + `{ "skill": "wigley:review", "from": ["interview", "build", "fix"] }`; `land` + `{ "skill":
      "wigley:wrap-up", "from": ["interview", "build", "review", "fix"] }`. No `tool` trigger: Medium's claim already
      lands on Interview, and a later form is a review or close form.
    - **spike** — `interview.enter` = `[{ "skill": "wigley:spike", "from": ["interview", "done"] }, { "step":
      "interview" }, { "tool": "ask_round", "from": ["build", "check"] }]`; `build` + `{ "event": "fileWritten",
      "from": ["interview"] }`; `check` + `{ "skill": "wigley:review", "from": ["interview", "build"] }`; `land` +
      `{ "skill": "wigley:wrap-up", "from": ["interview", "build", "check"] }`
    - **large** — `explore`'s skill trigger becomes `{ "skill": "wigley:feature", "clearsPlan": true, "from":
      ["primer", "idle", "closed"] }`; `interview` + `{ "tool": "ask_round", "from": ["explore"] }`; `make` gains
      `"step": "make"` and its skill trigger becomes `{ "skill": "wigley:make", "planFromArgs": true, "from": ["primer",
      "idle", "featureRun", "make", "closed"] }`, + `{ "step": "make", "from": ["review", "fix"] }`; `review` gains
      `"step": "review"`, + `{ "step": "review", "from": ["make", "fix"] }`; a new stage after `fix`:
      `{ "id": "land", "label": "Close", "step": "close", "slot": "land", "status": "busy", "actions": ["openPlan"],
      "enter": [{ "skill": "wigley:wrap-up", "from": ["make", "review", "fix"] }, { "step": "close", "from": ["make",
      "review", "fix"] }] }`; `closed` gains `"slot": "land"` and its `planGone` trigger's `from` becomes `["make",
      "review", "fix", "land"]`. `wigley:feature-primer`'s trigger keeps no `from`.
10a. **A reopen after Large's `land` returns to the working stage.** `afterMatch` in `build-main.ts` sets
    `enteredFrom = before.stage`. When `before`'s stage has `slot: "land"`, it keeps `before.enteredFrom` instead, so
    `closed` entered from `land` remembers the stage the run worked in before it (`make`, `review` or `fix`), and a
    busy `planChanged` in `closed` (`reopenedStage`) returns the flow there, not to the Close stage: a step tag reading
    Close while the plan is worked again would be untrue. The rule applies to every workflow's `land`-slot stage.
11. **The plan hold → plan ready** needs no change: plan ready is already entered from the feature run on `turnEnded`
    and `planChanged` with `idle` and `planHasTasks`, and its review hold follows it.
12. **Docs written ahead (D22).** `docs/features/feature-contributions/design.md` and
    `agent-plugin/skills/writing-auri-json/SKILL.md` are docs written ahead (plan.md § Docs written ahead): this task
    edits neither, and the doc re-read (13) checks them against this task's code. What they hold:
    `feature-contributions/design.md`: the claim line ("so it carries no `from` and no
    `when`") states decision 9; § Triggers lists four kinds with `{ "tool": "ask_round", "from"?: [...], "when"?:
    [...] }`, names `fileWritten` among the built-in events, and adds the rule that a `fileWritten` event or `tool`
    trigger matches only the main agent's fact and never while a step the agent reported this turn holds.
    `writing-auri-json/SKILL.md` § workflows: the Triggers paragraph names the `tool` kind and the claim `from` rule,
    and the Events line adds `fileWritten` (the main agent's file write). `docs/features/workflow/design.md` is
    written ahead (plan.md § Docs written ahead).
13. **Left out, by the brief's scope:** B4 (a move-up's `carrySince` from the turn's start) and B3's app half (drawing
    open items as not running on a finished stage). Task 12 nudges a list left running after close.

GIVEN a Small flow in scope WHEN the main agent writes a file THEN the stage is build
GIVEN a Small flow in scope WHEN a subagent writes a file THEN the stage stays scope
GIVEN a Spike flow whose agent reported `make` this turn WHEN the main agent calls `ask_round` THEN the stage stays build
GIVEN that Spike flow WHEN the next turn starts and the main agent calls `ask_round` THEN the stage is interview
GIVEN a Small flow in check WHEN `wigley:wrap-up` starts THEN the stage is land
GIVEN a Large flow in review WHEN `wigley:wrap-up` starts THEN the stage is land, and a later `planGone` enters closed
GIVEN a Large flow in make WHEN the agent reports `review` THEN the stage is review (no longer "Ignored")
GIVEN a Small flow in build WHEN `wigley:small` starts again THEN the stage stays build
GIVEN a Large flow in make WHEN `wigley:feature` starts THEN the stage stays make and the plan is kept
GIVEN a Checklist flow whose main agent wrote a file this turn WHEN `wigley:medium` claims THEN the stage is build
GIVEN a Small flow in done WHEN a new turn's first work call runs with no claim THEN the flow is on the Checklist flow with an unwritten `runStart` labelled `new work`, `carrySince` the turn's start
GIVEN a Small flow in done WHEN a new turn only reads THEN the flow stays in done with its run
GIVEN a manager row (base set) in done WHEN its turn does work THEN its run switches as above
GIVEN a manager row on the Checklist flow WHEN `wigley:small` claims THEN its run switches, labelled Small
GIVEN a manager row WHEN `/clear` runs THEN no run switch

Tests:
- `flow.test.ts`, describe `foldFlow on a run switch`, rows added:

  | given | signal | expect |
  |---|---|---|
  | Small in done, no base | `workResumed` at 1000 | Checklist flow, `runStart` `{label: 'new work', kind: 'workflow', carrySince: 1000, written: false}`, `checklistReported` false |
  | Small in build | `workResumed` | same flow object |
  | Small in done, base set | `workResumed` | Checklist flow, run switched, base kept |
  | Checklist flow, base set | `skillStarted wigley:small` | run switched (was: never) |
  | Small in build, base set | `conversationCleared` | no switch |

- `flow.test.ts`, new describe `foldFlow on inferred facts` (table `it.each`):

  | given | signals | expect |
  |---|---|---|
  | Spike in interview | `stepReported build` | `stepReportedInTurn` true |
  | Spike in build, `stepReportedInTurn` | `turnStarted` | `stepReportedInTurn` false, `turnFacts` [] |
  | Checklist | main `fileWritten` a, main `fileWritten` b, subagent `fileWritten` c, `appToolCalled ask_round` ×2 | `turnFacts` = [fileWritten a, appToolCalled ask_round] |
  | Checklist, `turnFacts` [main fileWritten] | `skillStarted wigley:small` | small, stage build |
  | Checklist, `turnFacts` [ask_round, main fileWritten] | `skillStarted wigley:spike` | spike, stage build |
  | Small in build, `turnFacts` [main fileWritten] | `skillStarted wigley:medium` | medium, stage build (move-up replays) |
  | Small in scope, `turnFacts` [main fileWritten] | `skillStarted wigley:small` (own claim) | stage scope (no replay) |
  | Spike in build, `stepReportedInTurn`, `turnFacts` [main fileWritten] | `cleared` | `stepReportedInTurn` false, `turnFacts` [] |
  | same | `conversationCleared` | `stepReportedInTurn` false, `turnFacts` [] |
  | Small in done, `stepReportedInTurn` | `workResumed` | `stepReportedInTurn` false |
  | Small in build, `stepReportedInTurn` | `skillStarted wigley:medium` (another workflow claims) | `stepReportedInTurn` false |
  | Small in build, `stepReportedInTurn` | `skillStarted wigley:small` (own claim) | `stepReportedInTurn` true |

- `flow.test.ts`, describe `foldFlow on a run switch`, more rows:

  | given | signal | expect |
  |---|---|---|
  | Small in done, `movedUpFrom`, `plan`, `counters`, `enteredFrom`, `countdownEndsAt` set | `workResumed` | each reset: null, null, `{}`, null, null |
  | Small in answered | `workResumed` | Checklist flow, run switched |
  | Large in closed | `workResumed` | Checklist flow, run switched |

- `flow.test.ts` `sameFlow` rows: two flows differing only in `turnFacts` → not the same; only in
  `stepReportedInTurn` → not the same.

- `build-main.test.ts`, describe `buildMainWorkflow › trigger rules`, rows added: a `tool` trigger matches a main
  `appToolCalled` of its tool; not another tool; not while `stepReportedInTurn`; not in its own stage. A `fileWritten`
  event trigger matches `agentId` `main`; not a subagent's; not while `stepReportedInTurn`.
- `workflows-reader.test.ts`, the reasons table, rows added: a `tool` trigger passes; `tool` with `step` → `not exactly
  one of skill, step, event and tool`; `tool` with `clearsPlan` → `a tool trigger takes no clearsPlan`; a claimed
  skill with `when` → `takes no when`; with `from` lacking the first stage → `takes a from only when it lists …`; and
  in the passing table: a claimed skill whose `from` lists the first stage, and one whose `from` names a group holding
  it. The existing `takes no from and no when` row is replaced.
- `sample-workflows.test.ts`, new describe `sample workflows › inferred steps` (table over the fixture): Small claim →
  main `fileWritten` → build → `wigley:review` → check → `wigley:wrap-up` → land; Medium interview → `fileWritten` →
  build → `appToolCalled ask_round` → build; Spike build → `ask_round` → interview; Large explore → `ask_round` →
  interview; Large make → `stepReported review` → review → `wigley:wrap-up` → land → `planGone` (plan read) → closed;
  reloads: `wigley:small` in build → build, in done → scope; `wigley:feature` in make → make with plan kept;
  `wigley:make` in review → review; Large review → `wigley:wrap-up` → land → `planGone` → closed → busy `planChanged`
  → review (decision 10a). Rows in `sample workflows › levels` that reload a level skill mid-run change to expect the
  stage kept.
- `agent-signals.test.ts`, `ROWS` added: `fileWritten` carries `agentId`; a main app `toolStarted` (`appTool:
  'ask_round'`) → `appToolCalled`; a subagent's → []; a main `toolStarted` with no `appTool` → [].
- `turn-work.test.ts`: the reminder table gains a `didWork` column, asserted beside `reminderDue` (a readsOnly call and
  a `reports` app tool → false; Bash → true; a list touch leaves it true).
- `flow-store.test.ts`: the load test's loaded flow has `stepReportedInTurn` false and `turnFacts` [] after a save of a
  flow holding true and one fact.
- `start.test.ts`, one `it.each` named `workResumed_FoldsOnlyAtTheFirstWorkOfATurnStartedFinished`: rows (turn starts on
  Small done, Bash `toolStarted` → Checklist flow, `runStart.label` `new work`, `carrySince` the turn start); (turn starts
  on Small done, readsOnly Read only → stays done); (turn starts on Small build, `set_workflow_step done`, then Bash →
  stays done); (a replayed turn → no switch).

Done when: `npm run typecheck`, `npm run lint` (its changelog step excepted until 13: plan.md § Tasks) and the tests above pass; the fixture and the ai `auri.json` hold equal
`workflows` arrays; the live check runs in task 14 (check 7, step tag follows the work).

Commit: two commits, one per repo (D23) — ai: `auri.json`; app: the code, fixture and tests above.

## Proof

Commit ec7b393d8 (app), 337f95a0e (ai) · proof: diff read: TurnWork.didWork, fileWritten.agentId, TurnFact, stepReportedInTurn, turnFacts, appToolCalled, workResumed, tool trigger kind present; wave 1 typecheck passed · concerns: a Bash-only toolStarted row built per Decision 7a, not the task table; a level-skill reload resets the fix-cycle counter mid-run (untested); resumeMake's /wigley:make no longer moves the flow; firstClaimStageId duplicates firstStageOf; LAND_SLOT names a slot in the engine; tests outside the file list edited for typecheck
