# 18 — Clear-and-make with no Allow on a manager's own worker

Status: done
Type: Task
Rung: deep · it opens a hole in the risky-command gate across agent-commands, managers and the workflow slots, through
an async caller lookup, and a wrong check lets an agent skip the user's Allow
Wave: 7 · Depends on: 13 (the stop report's workflow line), 16 (edits `src/plugins/managers/main/start.ts` and `manifest.ts` in wave 6)
Plan: [plan.md](plan.md)

Pattern: `sessions.addPresenterRoute` (`src/plugins/sessions/contract.ts`, `src/plugins/sessions/main/presenter-routes.ts`)
for a generic seam another plugin answers, registered through `exports(consumer)` and filed with `consumer.track`;
`src/plugins/managers/main/stop-reports.ts` for a managers module over plain deps. Read both before you start.

Files:     create `src/plugins/agent-commands/contract.ts` · modify `src/plugins/agent-commands/main/tools.ts` ·
           test `src/plugins/agent-commands/main/tools.test.ts` · modify `src/plugins/agent-commands/main/start.ts` ·
           test `src/plugins/agent-commands/main/start.test.ts` · modify `src/plugins/agent-commands/manifest.ts` ·
           create `src/plugins/managers/main/make-exemption.ts` · test `src/plugins/managers/main/make-exemption.test.ts` ·
           modify `src/plugins/managers/main/start.ts` · test `src/plugins/managers/main/start.test.ts` ·
           modify `src/plugins/managers/manifest.ts` · modify `docs/features/agent-commands/design.md` ·
           modify `agent-plugin/scripts/relay/README.md` · modify `AGENTS.md` · modify `CHANGELOG.md`
Consumes:  `ManagersState`, `managersStateSlot` ← 05; the real-state rule and `titleOf` in `main/start.ts` ← 05, 13;
           the `main/start.ts` and `manifest.ts` that 16 left ← 16
           From the tree: `CommandInfo` (`id`, `plugin`, `risky`) in `src/contracts/plugin.ts`; `runCommand`,
           `runRefusal` and `confirmRun` in `src/plugins/agent-commands/main/tools.ts`; `ChatMainExports.toolCaller(sessionId:
           string, toolUseId: string): Promise<string | null>` (`src/plugins/chat/contract.ts`); `MAIN_AGENT_ID`
           (`src/contracts/agent.ts`); `actionCommandShortId(workflowId, actionId)`, `workflowFlowsSlot`,
           `workflowDeclaredSlot` (keyed `DeclaredWorkflow`), `workflowMainKey` (`id: 'workflow'`) in
           `src/plugins/workflow/contract.ts`; `StageDecl.auto?: string` (`src/contracts/contributions.ts`);
           `Disposable` (`src/contracts/disposable.ts`); `DependencyKey` (`src/contracts/plugin.ts`)
Produces:  in `src/plugins/agent-commands/contract.ts` (new; the plugin had none):
           ```ts
           // One run_command call of a risky command, as an exemption reads it.
           export interface RiskyRun {
             command: string;                 // the qualified id, as `CommandInfo.id`
             plugin: string;                  // `CommandInfo.plugin`
             callerSessionId: string;         // the app row id of the calling session
             callerIsMainAgent: boolean;      // chat's toolCaller named MAIN_AGENT_ID for the call
             targetSessionId: string | null;  // run_command's `session`, null when left out
             arg: unknown;
           }
           // The reason in words when `run` may skip the user's Allow, else null.
           export type RiskyExemption = (run: RiskyRun) => string | null;
           export interface AgentCommandsMainExports {
             addRiskyExemption(exemption: RiskyExemption): Disposable;
           }
           export const agentCommandsMainKey: DependencyKey<AgentCommandsMainExports, 'main', 'agent-commands'>;
           ```
           in `src/plugins/managers/main/make-exemption.ts`:
           `function makeExemption(deps: MakeExemptionDeps): RiskyExemption`
Decisions:
- **Scope** (the user's answer to Q2 of message 3438, relayed by Harness 3464, choice 1): "An exemption on one
  narrow route. When a manager runs the command through `run_command` on its own linked worker at stage
  `planReady`, the Allow is skipped. Every other risky run still asks."
- **The seam** (drafter): agent-commands names no manager. It keeps a set of `RiskyExemption`s that other plugins add
  through `addRiskyExemption`. `exports(consumer)` files each added exemption with `consumer.track`, so a stop of the
  adding plugin removes it. Contract comment: "A plugin adds an exemption to let a narrow kind of risky run skip the
  user's Allow. Each exemption gives the reason in words, or null. Keep each exemption as narrow as its owner's rule."
- **Where the check runs** in `runCommand` (`tools.ts`), only for `info.risky === true`, after the checks that do
  not depend on risk (target on a command without `targets`, unknown session, forms command while a confirm waits)
  and before the headless or unattended refusal and the confirm:
  1. With no exemption added, skip steps 2 and 3: no `toolCaller` call, and the run goes on as today.
  2. `callerIsMainAgent`: `context.toolUseId !== null && (await deps.toolCaller(callerId, toolUseId)) ===
     MAIN_AGENT_ID`. A null tool-use id or a null caller counts as not the main agent (drafter: the gate fails
     closed; the chatroom reads a null caller as the main agent, but it gates nothing).
  3. Ask each exemption in the order added; the first non-null reason wins. An exemption that throws counts as null
     and logs `risky exemption failed: <errorText(error)>`.
  4. A reason: log the line below, skip both the headless or unattended refusal and the confirm, and run. The
     refusal exists only because nobody can answer an Allow; an exempt run needs no Allow, so a headless or
     unattended manager runs it too (drafter).
  5. No reason: the headless or unattended refusal, then the confirm, exactly as today.
  Split `runRefusal` so its risky headless check moves after the exemption step; its other checks and their texts
  do not change.
- **What the user sees** (drafter, from the tree: a risky run today shows only its Allow round, saved with the
  session's rounds; the app shows no notice after a run, and main has no toast): an exempt run writes one log line
  under agent-commands, verbatim:
  `<command> ran with no Allow for "<caller name>" on "<target name>": <reason>`
  `<caller name>` and `<target name>` are `deps.senderName(id)`; with no target the ` on "<target name>"` part is
  left out. The `run_command` reply of an exempt run is `Ran <command> with no Allow: <reason>.` (a failure or a
  skip replies as today), so the manager's chat shows the reason on the tool call. The worker's chat shows the
  clear and the make message, as for any run of the action.
- **`AgentCommandToolDeps`** gains `toolCaller(sessionId: string, toolUseId: string): Promise<string | null>`,
  `riskyExemption(run: RiskyRun): string | null` (the first reason over the set, step 3) and `log: PluginLog`.
  `main/start.ts` maps `toolCaller` to `chat.toolCaller`, `log` to `api.services.log`, and `riskyExemption` to the
  set. It returns `exports`. The tool description gains one sentence after the risky sentence: "A risky run that
  another plugin exempts runs with no Allow, and the reply says why." `LIST_COMMANDS_DESCRIPTION` does not change.
- **The managers answer** (`makeExemption`), from the real state (`state()`, not the merged demo state, as the stop
  report reads it: a demo row never skips the Allow). It returns null unless every condition holds, in this order:
  1. `run.callerIsMainAgent` (a manager's subagent does not count: "a manager runs the command").
  2. `run.targetSessionId !== null` and `state().workers[run.targetSessionId] === run.callerSessionId`: the caller is
     a manager and the target is its own linked worker.
  3. `flow = flows.get(run.targetSessionId)` exists; `entry = declared.get(flow.workflow)` exists;
     `stage = entry.decl.stages.find((each) => each.id === flow.stage)` exists and has `auto`.
  4. `run.plugin === workflowMainKey.id` and `run.command === \`${workflowMainKey.id}.${actionCommandShortId(flow.workflow,
     stage.auto)}\``.
  The reason: `manager "<manager title>" runs the ${stage.auto} action of its worker "<worker title>" at stage
  <flow.stage>`, titles by 05's title rule (`titleOf`). Today this answers true only for
  `workflow.wigley-large-clearAndMake` on a worker at `planReady`.
- **Decided by the user (Harness 3734, choice 1): the stage's `auto` action, not the names `planReady` and `clearAndMake`.** The user named stage
  `planReady` and the clear-and-make action. Those ids come from one plugin's `auri.json`; no app code outside tests
  names them, and the repo's Boundary rule keeps every personal binding in `auri.json`. The plugin's `planReady`
  stage declares `"auto": "clearAndMake"`: the action the app itself runs on that stage when `workflow.autoStart`
  lists the workflow. Recommended: exempt the target's current stage's `auto` action (condition 3–4 above). It
  matches the user's route exactly with today's plugins, and names neither id. The other choice: compare
  `flow.stage === 'planReady'` and the action id `'clearAndMake'` literally, which names one plugin's ids in app
  code. The user picked the `auto` action and knows that an edit to a workflow file then widens what a manager runs
  with no Allow. Build conditions 3–4 as written.
- **`MakeExemptionDeps`** (exported):
  ```ts
  export interface MakeExemptionDeps {
    state(): ManagersState; // the real state
    flows: KeyedSlotReader<SessionFlow>; // workflowFlowsSlot
    declared: KeyedSlotReader<DeclaredWorkflow>; // workflowDeclaredSlot
    title(rowId: string): string;
  }
  ```
- **Wiring** in managers `main/start.ts`: `api.dependency(agentCommandsMainKey).addRiskyExemption(makeExemption({
  state: () => real, flows: api.state.read(workflowFlowsSlot), declared: api.state.read(workflowDeclaredSlot),
  title: titleOf }))`. The host files the registration through the consumer, so `dispose` needs no new line. Reuse
  the `workflowFlowsSlot` reader task 13 already opens; do not open a second one.
- **Manifests**: managers `dependsOn.main` gains `'agent-commands'` (`reads.main` keeps `'workflow'`, which covers
  `workflow.declared`). Update the managers manifest comment: "It names `agent-commands` for the exemption that lets
  a manager run its worker's stage action with no Allow." The agent-commands manifest comment gains: "Other plugins
  may exempt a narrow kind of risky run from the Allow through its main export `addRiskyExemption`." Consequence
  (accepted): agent-commands is now locked in Settings' Plugins section while managers runs, and a restart of
  agent-commands restarts managers.
- **Boundary**: no agent-commands file names a manager or a worker; the contract, the log line and the reply carry
  the reason managers writes. `make-exemption.ts` names no workflow or stage id.
- **Docs and bookkeeping** (Ruling R3: this task adds its own lines; task 10 adds none of them):
  - `docs/features/agent-commands/design.md` § Risky commands: a paragraph "Exemptions" after the headless refusal:
    the seam, the order of the checks, that an exempt run skips the confirm and the headless refusal, the log line
    and the reply text, verbatim. § Decisions: one bullet "**Exemptions are a seam, not a list.** agent-commands
    names no plugin; the plugin that owns the rule answers it."
  - `docs/features/managers/design.md` is task 11's file: do not edit it. Task 11 adds a short section "Clear and
    make with no Allow" from this task's committed code.
  - `agent-plugin/scripts/relay/README.md` line "a command marked risky asks the user Allow or Deny first": add
    ", unless a plugin exempts the run".
  - `AGENTS.md` the `agent-commands/` row of the folder map: add "main exports `addRiskyExemption`, which lets a
    plugin exempt a narrow kind of risky run from the confirm"; the "A command" line on `risky: true`: add "unless a
    plugin's exemption answers the run (`docs/features/agent-commands/design.md` § Risky commands)".
  - `CHANGELOG.md` `## Unreleased` `### Changed`: "A manager runs clear-and-make on its own worker at plan ready
    without the user's Allow; every other risky command still asks."
- **For task 10's skill** (this task does not edit `agent-plugin/skills/managing-workers/SKILL.md`; task 10 copies
  this text into its plan-to-make section): "Run the clear-and-make action on your own worker with `run_command`, the
  command `workflow.<actionCommandShortId(workflow id, 'clearAndMake')>` and `session` the worker's row id, while the
  worker's stage is the one whose own action it is (plan ready). That run needs no Allow from the user, also when you
  run headless. The reply reads `Ran <command> with no Allow: <reason>.` Run it from your main agent, not from a
  subagent. Any other risky command, or this one on another session or at another stage, still asks the user Allow or
  Deny."

GIVEN no exemption added WHEN a risky command runs THEN `toolCaller` is not called, and the confirm opens as today
GIVEN an exemption that answers `'r1'` WHEN the main agent runs that risky command THEN no confirm opens, `runFor` runs, the reply is `Ran <id> with no Allow: r1.`, and the log holds the pinned line
GIVEN an exemption that answers `'r1'` WHEN the caller is headless THEN the command runs (no refusal)
GIVEN an exemption that answers `'r1'` WHEN `toolCaller` resolves a subagent id, or null, or the tool-use id is null THEN the exemption is asked with `callerIsMainAgent: false`
GIVEN an exemption that throws WHEN a risky command runs THEN the log holds `risky exemption failed: <reason>` and the confirm opens
GIVEN an exemption that answers null WHEN a headless caller runs a risky command THEN the old refusal text comes back
GIVEN the exemption's registration disposed WHEN the same run comes THEN the confirm opens
GIVEN manager M with worker W at a stage whose `auto` is `clearAndMake` WHEN M's main agent runs `workflow.<short>` on W THEN the reason is returned
GIVEN any one condition broken WHEN `makeExemption` answers THEN null

Tests:
- `tools.test.ts` (`startTools` gains fakes for `toolCaller`, `riskyExemption` and `log`; defaults: `toolCaller`
  resolves `'main'` = `MAIN_AGENT_ID`, `riskyExemption` returns null, `log` records lines):
  - `runCommand_RiskyExemption` (`it.each`) — catches an exemption that leaks past its rule or a gate that fails
    open. Rows (exemption answer, caller agent, headless → confirm called, ran, result, log): none → confirm, ran,
    `Ran docs.trash.`, `[]`; `'r1'`, main → no confirm, ran, `Ran docs.trash with no Allow: r1.`,
    `['docs.trash ran with no Allow for "gamma 1": r1']`; `'r1'` on `sessions.closeSession` with session `s2` → the
    log line ends `for "gamma 1" on "gamma 2": r1`; `'r1'`, headless → ran, no refusal; null, headless → the old
    refusal text; exemption throws `bad` → confirm, log `['risky exemption failed: bad']`.
  - `runCommand_ExemptionSeesTheCaller` (`it.each`) — catches a subagent read as the main agent. Rows (tool-use id,
    `toolCaller` resolves → `callerIsMainAgent`): `'tu-1'`, `MAIN_AGENT_ID` → true; `'tu-1'`, `'agent-7'` → false;
    `'tu-1'`, null → false; null → false and `toolCaller` not called. Assert the `RiskyRun` the fake received,
    whole.
  - `runCommand_PlainCommand_AsksNoExemption` — `window.summon` calls neither `toolCaller` nor `riskyExemption`.
    Catches a lookup on every run. (The "no exemption added, no `toolCaller` call" case is in start.test.ts, where
    the set lives.)
- `agent-commands/main/start.test.ts` — `addRiskyExemption_TrackedAndAsked`: a consumer adds an exemption → a risky
  run through the tool skips the confirm; after the consumer's registration is disposed the same run opens the
  confirm; with none added, `toolCaller` is never called. Catches an export not wired to the tool or not tracked.
- `make-exemption.test.ts` — `makeExemption_Conditions` (`it.each`) over state `{ managers: { 'row-m': {
  answersForms: false }, 'row-m2': { answersForms: false } }, workers: { 'row-w': 'row-m', 'row-w2': 'row-m2' } }`,
  flows `row-w → { workflow: 'p:large', stage: 'planReady' }`, declared `p:large` with stage `planReady` `auto:
  'clearAndMake'` and stage `featureRun` with no `auto`, titles `row-m → 'Boss'`, `row-w → 'Docs audit'`. Base run:
  command `workflow.p-large-clearAndMake`, plugin `workflow`, caller `row-m`, main agent, target `row-w`. Rows:
  base → `'manager "Boss" runs the clearAndMake action of its worker "Docs audit" at stage planReady'`; caller a
  subagent → null; no target → null; caller `row-m2` (another manager) → null; target `row-w2` → null; caller
  `row-w` (not a manager) → null; flow at `featureRun` → null; no flow → null; workflow not declared → null; command
  `workflow.p-large-resumeMake` → null; plugin `docs` with the same command → null. Catches each condition dropped.
- `managers/main/start.test.ts` — `makeExemption_Registered`: the harness's fake agent-commands dependency records
  the exemption; with a state file holding `m` and worker `w`, `workflow.flows` and `workflow.declared` published as
  above, the recorded exemption answers non-null for `m` on `w`, and null after the harness stops. Catches the
  wiring and the demo state: with the demo step entered, a demo manager on its demo worker answers null.

Self-test: none. The exemption changes an agent's tool reply, not a key or the screen; task 12's live check runs a
manager through plan-ready to make.
Done when: compiles (`npm run typecheck`), `npm run lint` passes (boundary and changelog included), the tests above
pass, and `scripts/readme-coverage.test.mts` passes under `npm test` (no tool, setting or plugin is added)
Commit:    one commit for the group

## Proof

Commit 8af264fd · proof: diff read against Produces; typecheck clean; agent-commands and managers main tests 186 pass; boundary, layer, changelog, plugin-type and readme rules 386 pass · concerns: agent-commands start.test drives a real docs page command; a test reads a closure variable through a cast; a rejecting toolCaller is not caught (the contract resolves null); lint:fix at the gate
