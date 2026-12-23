// The workflow plugin's records, its workflow and stage extension points and its
// flows slot.

import type { CommandKey } from '../../contracts/commands';
import type {
  PlanFormat,
  StageDecl,
  WorkflowDecl,
} from '../../contracts/contributions';
import type { DemoMainStep } from '../../contracts/demo';
import type { Disposable } from '../../contracts/disposable';
import type {
  ChannelShape,
  DependencyKey,
  PageApi,
  PluginManifest,
} from '../../contracts/plugin';
import type { KeyedSlotKey } from '../../contracts/state';
import { HEADLESS_NOTE } from '../chat/contract';
import {
  type OfflineAnswer,
  type RowActivity,
  textResult,
} from '../sessions/contract';
import type {
  ChipInput,
  CompleteLayout,
  SidePaneInput,
  StripInput,
} from './layouts/layout';

export type {
  ActionInput,
  ChipInput,
  CompleteLayout,
  Layout,
  MarkState,
  SideGroupInput,
  SideItemInput,
  SidePaneInput,
  StepInput,
  StripInput,
  WorkflowKit,
  WorkflowPart,
} from './layouts/layout';

export { qualifiedWorkflowId } from '../../contracts/contributions';

// A registered workflow's id. Each workflow names its own; a declared
// workflow's is qualified, `<plugin name>:<id>`.
export type WorkflowId = string;

// A stage module's id, unique within its workflow.
export type StageId = string;

export const IDLE_STAGE: StageId = 'idle';

// The engine's built-in workflow, which every flow starts on and a declared
// workflow's claim replaces. It is never switched off.
export const CHECKLIST_WORKFLOW_ID: WorkflowId = 'checklist';
export const CHECKLIST_STAGE: StageId = 'work';
export const CHECKLIST_WORKFLOW: WorkflowDecl = {
  id: CHECKLIST_WORKFLOW_ID,
  label: 'Checklist',
  badge: 'C',
  order: 1000,
  claims: [],
  sidePane: { kind: 'checklist', title: 'Checklist' },
  stages: [
    {
      id: CHECKLIST_STAGE,
      label: 'Checklist',
      status: 'busy',
      progress: ' {checklist}',
      enter: [],
    },
  ],
};

// The engine's built-in base workflow (`setBase`), which the managers plugin puts
// each manager row on over its claimed run. It claims no skill and never
// finishes; its stages sit outside the stepper.
export const MANAGER_WORKFLOW_ID: WorkflowId = 'manager';
const MANAGER_PROGRESS = ' · {base.needYou} need you';

function managerStage(
  id: StageId,
  label: string,
  status: StageDecl['status'],
): StageDecl {
  return {
    id,
    label,
    inStepper: false,
    status,
    progress: MANAGER_PROGRESS,
    chipProgress: MANAGER_PROGRESS,
    enter: [],
  };
}

export const MANAGER_WORKFLOW: WorkflowDecl = {
  id: MANAGER_WORKFLOW_ID,
  label: 'Manager',
  badge: 'Mg',
  order: 1001,
  claims: [],
  sidePane: { kind: 'checklist', title: 'Manager' },
  stages: [
    managerStage('managing', 'Managing', 'busy'),
    managerStage('reviewing', 'Reviewing', 'busy'),
    managerStage('waiting', 'Waiting on you', 'none'),
  ],
};

// The short command id of a declared action: the workflow id with each `:`
// as `-`, then `-<action id>` (`my-plugin-large-clearAndMake`).
export function actionCommandShortId(
  workflowId: string,
  actionId: string,
): string {
  return `${workflowId.replaceAll(':', '-')}-${actionId}`;
}

// One declaration the workflows reader accepted, with its plugin's
// `planFormat`, null when the plugin declares none.
export interface DeclaredWorkflow {
  id: WorkflowId;
  pluginName: string;
  decl: WorkflowDecl;
  planFormat: PlanFormat | null;
}

// The Checklist flow as a declaration: main and page register it before any
// contributed one.
export const CHECKLIST_DECLARED: DeclaredWorkflow = {
  id: CHECKLIST_WORKFLOW_ID,
  pluginName: '',
  decl: CHECKLIST_WORKFLOW,
  planFormat: null,
};

// The Manager flow as a declaration, registered beside the Checklist flow.
export const MANAGER_DECLARED: DeclaredWorkflow = {
  id: MANAGER_WORKFLOW_ID,
  pluginName: '',
  decl: MANAGER_WORKFLOW,
  planFormat: null,
};

// Whether a workflow other than the Checklist flow holds `flow`.
export function isClaimed(flow: SessionFlow): boolean {
  return flow.workflow !== CHECKLIST_WORKFLOW_ID;
}

// One entry of `workflow.autoStart`: the qualified workflow whose `auto`
// actions run after `seconds`, at least 1.
export interface AutoStartSetting {
  workflow: string;
  seconds: number;
}

// The flow's plan, kept by the plan capability. `dir` is the plan folder,
// `reported` whether the agent reported it, `unreportedDir` a folder a plan
// write named before any report, and `snapshots` each plan counter's value at
// the last stage that `records` it.
export interface PlanState {
  dir: string | null;
  reported: boolean;
  unreportedDir: string | null;
  progress: PlanProgress | null;
  snapshots: Record<string, number>;
}

// What a read of the plan file gave: `wave` is the first group with an open
// box, `counters` each `planFormat` counter.
export interface PlanProgress {
  title: string;
  checked: number;
  total: number;
  wave: number | null;
  counters: Record<string, number>;
  tasks: PlanTaskLine[];
}

// One box of the plan: `file` its task document, `status` that document's
// status, `verification` whether it is the verification task.
export interface PlanTaskLine {
  group: number | null;
  text: string;
  done: boolean;
  file: string | null;
  status: string | null;
  verification: boolean;
}

export interface ChecklistItem {
  text: string;
  done: boolean;
  // Which open items run: true shows the stage's state, false shows pending.
  // With no item true, the first open item not false shows the stage's state and
  // the rest show pending.
  running?: boolean;
  // The item's id in the session's task ledger; left out for a plan task.
  id?: string;
  // The ledger item's note.
  note?: string;
}

// A base flow another plugin puts a session on over its claimed run: the
// workflow and stage it draws, and `needYou`, a count its setter keeps.
export interface FlowBase {
  workflow: WorkflowId;
  stage: StageId;
  needYou: number;
}

// The last run switch the fold decided: `seq` counts the flow's switches from
// 1, `label` names the run, `kind` tells a `/clear`'s run from a workflow's,
// `carrySince` (epoch ms) the time from which the ledger's tasks carry into the
// run, `written` whether main wrote it to the ledger. Saved, so an unwritten
// switch is written after a restart.
export interface RunStart {
  seq: number;
  label: string;
  kind: 'clear' | 'workflow';
  carrySince: number;
  written: boolean;
}

// Where a stage review stands: held for the reviewer, sent back to the session,
// or released to the stage's own state.
export type StageReviewState = 'held' | 'revising' | 'released';

// The review of the stage `stage`, which declares one. `handOff` is the
// reviewer's `stage-held` message and the reviewer's turn that took it in,
// null before it is sent; while `revising`, the send-back note the worker has
// not taken in, else null.
export interface StageReview {
  stage: StageId;
  state: StageReviewState;
  // The reviewing row id; null once released.
  reviewer: string | null;
  // Rendered at hold time; '' for none.
  subject: string;
  // When the hold began, epoch ms.
  heldAt: number;
  handOff: { messageId: number; takenInTurn: number | null } | null;
}

export interface SessionFlow {
  sessionId: string;
  projectDir: string;
  // A new flow's is the Checklist flow's.
  workflow: WorkflowId;
  movedUpFrom: WorkflowId | null;
  stage: StageId;
  // The shown list: the current run's ledger read; null if empty.
  checklist: readonly ChecklistItem[] | null;
  // The last ledger read of the current run, dropped items left out; null
  // before one and after a run switch until the re-read. Not saved.
  taskLedger: readonly ChecklistItem[] | null;
  runStart: RunStart | null;
  // True once a live `tasksChanged` folded; a claim (but no reload after a
  // carried change) or a clear sets it false;
  // the re-read after a run write sets it to whether the run holds a task.
  checklistReported: boolean;
  claimedSkills: readonly string[];
  reloadsDue: readonly string[];
  // The plan capability's; null on another workflow's claim.
  plan: PlanState | null;
  // The declared workflow's counters by name.
  counters: Record<string, number>;
  // The stage a finishing or `land`-slot stage was entered from.
  enteredFrom: StageId | null;
  // When the auto-start countdown runs its action, epoch ms; null for none.
  countdownEndsAt: number | null;
  // A live turn with agent work ended on the Checklist flow while a
  // registered workflow `flagsUnclaimedWork`.
  unclaimedWork: boolean;
  turnRunning: boolean;
  // The current turn's start, epoch ms; null before a turn and on a loaded
  // flow.
  turnStartedAt: number | null;
  // Agent ids the main agent spawned that have not finished.
  runningSubagents: readonly string[];
  // The flow was saved while a turn or a subagent ran, or chat lost its turn
  // as cut, and no turn start or end has been heard since: what that turn left
  // is unfinished, so no stage trigger whose `when` lists `idle` matches.
  turnCut: boolean;
  // Moved only by a `baseSet`; never saved, so a loaded flow has none.
  base: FlowBase | null;
  // The current stage's review; null while none was held.
  review: StageReview | null;
  // Send-backs used, by rendered review subject.
  reviewSendBacks: Readonly<Record<string, number>>;
  // The agent's step report moved the flow this turn. Not saved.
  stepReportedInTurn: boolean;
  // The turn's facts a late claim replays, in order. Not saved.
  turnFacts: readonly TurnFact[];
}

export type WorkflowSignal =
  // `argsPath`: `args` resolved against projectDir; null only for empty args.
  | {
      type: 'skillStarted';
      at: number;
      skill: string;
      args: string;
      argsPath: string | null;
    }
  // `inWorkFolder`: the path lies in the project folder or another folder the
  // session works in (chat's `workFolders`).
  | {
      type: 'fileWritten';
      path: string;
      agentId: string;
      inWorkFolder: boolean;
    }
  // The main agent called the app tool `tool` (bare name).
  | { type: 'appToolCalled'; tool: string }
  // Work in a turn that started on a finishing stage; `at` is the turn's
  // start, epoch ms.
  | { type: 'workResumed'; at: number }
  // From `set_workflow_step`: the agent says the session moved to this stage.
  | { type: 'stepReported'; step: StageId }
  // A ledger read, dropped items left out; `live` is false for a watch's first.
  | { type: 'tasksChanged'; items: readonly ChecklistItem[]; live: boolean }
  | { type: 'turnStarted'; at: number }
  // Also from a sessionEnded of the flow's current host session (a crash
  // mid-turn).
  | { type: 'turnEnded' }
  // The turn and subagents running are gone unfinished, as when chat lost a
  // turn that was cut: the flow is left as a load leaves it.
  | { type: 'turnCut' }
  // From agentSpawned of any agent, a subagent's own included.
  | { type: 'subagentStarted'; agentId: string }
  // From agentFinished for an id in runningSubagents.
  | { type: 'subagentFinished'; agentId: string }
  // Resets turnRunning, runningSubagents and turnCut: a fresh process runs
  // nothing and leaves nothing unfinished.
  | { type: 'cleared' }
  // From a `/clear`: a switch to a clear run, labelled `clear`, unless the flow
  // has a base, unsets `checklistReported`, and empties `claimedSkills` and
  // `reloadsDue`.
  | { type: 'conversationCleared'; at: number }
  | { type: 'carried'; restoredReloadsDue: readonly string[] | null }
  // From main, once its `intake task run` for `runStart.seq` exited 0: `items`
  // is the ledger re-read after it, null when that read failed.
  | { type: 'runWritten'; seq: number; items: readonly ChecklistItem[] | null }
  // From the plan capability: the read plan changed, or its folder holds no
  // plan file.
  | { type: 'planChanged'; progress: PlanProgress }
  | { type: 'planGone' }
  // A plan report through `set_workflow_plan` or a plan-run file.
  | { type: 'planReported'; planDir: string }
  // A declared event: an `event` action's, or a `launch` action's `then`.
  | { type: 'event'; event: string }
  // From `setBase`: the session's base, null for none.
  | { type: 'baseSet'; base: FlowBase | null };

// A fact of the turn a late claim replays through the claimer's stage rules.
export type TurnFact = Extract<
  WorkflowSignal,
  { type: 'fileWritten' | 'appToolCalled' }
>;

// The one signal a workflow claims.
export type SkillStartedSignal = Extract<
  WorkflowSignal,
  { type: 'skillStarted' }
>;

// A stage's review as main runs it.
export interface MainStageReview {
  // What is reviewed for `flow`; '' for none.
  subject(flow: SessionFlow): string;
  // Declared action ids, the default first.
  approve: readonly string[];
  // How many times the reviewer may send one subject back.
  sendBacks: number;
}

export interface MainStage {
  id: StageId;
  // The stage's place in its workflow's `stages`, ascending.
  order: number;
  // The stage this signal moves the flow to, or null to leave the decision to
  // the next stage. Pure. `flow` is the flow after the fold's running state and
  // the workflow's `foldFields` for this signal (see foldFlow).
  enter(flow: SessionFlow, signal: WorkflowSignal): StageId | null;
  // The value `set_workflow_step` names this stage by; left out, no report can
  // name it. The stage's own `enter` rule answers the `stepReported` signal.
  reportedAs?: string;
  // True for a stage whose entry finishes the workflow's run.
  finishes?: boolean;
  // Left out: the stage is never held for review.
  review?: MainStageReview;
}

export interface MainWorkflow {
  id: WorkflowId;
  // Its word, which names the runs it starts: 'Small'.
  label: string;
  // The lowest order's claim wins a skill two workflows claim.
  order: number;
  claims(signal: SkillStartedSignal): boolean;
  firstStage: StageId;
  stages: readonly MainStage[];
  // The flow's other fields for this signal, after the checklist and before
  // the stage rules; returns `flow` itself for no change.
  foldFields?(flow: SessionFlow, signal: WorkflowSignal): SessionFlow;
  // The flow after the stage rules, given `before`, the flow they started
  // from; returns `next` itself for no change.
  afterStage?(
    before: SessionFlow,
    next: SessionFlow,
    signal: WorkflowSignal,
  ): SessionFlow;
  // Review fix cycles for the run log. Left out: 0.
  fixCycles?(flow: SessionFlow): number;
  // While this workflow is registered, a live turn with agent work that ends
  // on the Checklist flow marks the flow's `unclaimedWork`. Left out: false.
  flagsUnclaimedWork?: boolean;
  // False turns off the hook's edit gate, reminder and re-show. Left out: tracked.
  tracksChecklist?: false;
}

// A demo sample's whole flow: each field `fields` leaves out takes a new flow's
// value (`newFlow` in flow.ts, which imports this file).
export function sampleFlow(
  sessionId: string,
  projectDir: string,
  fields: Partial<Omit<SessionFlow, 'sessionId' | 'projectDir'>>,
): SessionFlow {
  return {
    sessionId,
    projectDir,
    workflow: CHECKLIST_WORKFLOW_ID,
    movedUpFrom: null,
    stage: CHECKLIST_STAGE,
    checklist: null,
    taskLedger: null,
    runStart: null,
    checklistReported: false,
    claimedSkills: [],
    reloadsDue: [],
    plan: null,
    counters: {},
    enteredFrom: null,
    countdownEndsAt: null,
    unclaimedWork: false,
    turnRunning: false,
    turnStartedAt: null,
    runningSubagents: [],
    turnCut: false,
    base: null,
    review: null,
    reviewSendBacks: {},
    stepReportedInTurn: false,
    turnFacts: [],
    ...fields,
  };
}

// A sample checklist of `texts`, its first `done` items done.
export function sampleChecklist(
  texts: readonly string[],
  done: number,
): ChecklistItem[] {
  return texts.map((text, index) => ({ text, done: index < done }));
}

// The samples a demo stage shows in turn: `show` draws `flow` through
// `showSample`, then disposes the sample before it, so the row never draws its
// stored flow between beats; `dispose` disposes the last.
export interface SampleSequence extends Disposable {
  show(flow: SessionFlow): void;
}

export function createSampleSequence(
  showSample: (flow: SessionFlow) => Disposable,
): SampleSequence {
  let last: Disposable | null = null;
  return {
    show(flow) {
      const previous = last;
      last = showSample(flow);
      previous?.dispose();
    },
    dispose() {
      last?.dispose();
      last = null;
    },
  };
}

// A workflow step's main half: one demo session, `session`, opened with plain
// text naming the step, which the fake answers with an echo turn. The demo run
// closes it when the step is left, so the dispose does nothing.
export function sampleSessionStep(id: string, title: string): DemoMainStep {
  return {
    id,
    enter: async (context) => ({
      sessions: {
        session: await context.launchSession(
          `A sample session for the ${title} step.`,
        ),
      },
      dispose() {},
    }),
  };
}

// A flow is busy while a turn runs or a subagent at any depth runs (a skill
// may dispatch in the background, and its results arrive in turns with no
// user message).
export function isBusy(flow: SessionFlow): boolean {
  return flow.turnRunning || flow.runningSubagents.length > 0;
}

// What a stage is doing now. A step not reached has no status: it is pending.
export type StageStatus = 'running' | 'paused' | 'ready' | 'done';

// The status of a stage that runs while its flow is busy.
export function busyStatus(flow: SessionFlow): StageStatus {
  return isBusy(flow) ? 'running' : 'paused';
}

// The status of a workflow's last stage: running until its flow is no longer
// busy, then done.
export function finishingStatus(flow: SessionFlow): StageStatus {
  return isBusy(flow) ? 'running' : 'done';
}

// True when `signal` starts `skill` (`plugin:name`), named in full or by the
// bare `name` Claude Code also accepts for a typed command.
export function startsSkill(signal: WorkflowSignal, skill: string): boolean {
  if (signal.type !== 'skillStarted') {
    return false;
  }
  const bareName = skill.slice(skill.indexOf(':') + 1);
  return signal.skill === skill || signal.skill === bareName;
}

// True when `signal` reports the step of stage `stage`.
export function reportsStep(signal: WorkflowSignal, stage: StageId): boolean {
  return signal.type === 'stepReported' && signal.step === stage;
}

// A stage's detail from its parts, joined by ` · `, each empty part left out.
export function detailLine(...parts: string[]): string {
  return parts.filter((part) => part !== '').join(' · ');
}

// A label and its status, joined by ` · `; the label alone for a null status.
export function statusText(label: string, status: StageStatus | null): string {
  return detailLine(label, status ?? '');
}

// Whether `flow` is held for its reviewer.
export function isHeldForReview(flow: SessionFlow): boolean {
  return flow.review?.state === 'held';
}

// The stage's label and status, the review's word in the status's place while
// held or revising: 'Make · plan approval', 'Build · running'.
export function stageStatusText(stage: PageStage, flow: SessionFlow): string {
  const word = reviewWord(stage, flow);
  return word === null
    ? statusText(stage.label, stage.status(flow))
    : detailLine(stage.label, word);
}

// The review's word `stage` shows for `flow` while held or revising, even
// while a turn runs; null otherwise.
export function reviewWord(stage: PageStage, flow: SessionFlow): string | null {
  return reviewActivity(stage, flow)?.word ?? null;
}

// A stage's status text, then what its stage adds: 'Build · running 3/9'.
export function statusLine(stage: PageStage, flow: SessionFlow): string {
  return stageStatusText(stage, flow) + (stage.statusProgress?.(flow) ?? '');
}

export interface StageActionSpec {
  // The owner plugin's short command id.
  command: string;
  // The button's text.
  label: string;
  // Runs from its own `<Leader>w` key only: no button, and never the main action.
  keyOnly?: true;
  // Whether the action shows for this flow, beyond the stage match.
  available(flow: SessionFlow): boolean;
  // Whether the shown action can run now; a shown action that cannot is drawn
  // disabled.
  enabled(flow: SessionFlow): boolean;
}

export interface PageStage {
  id: StageId;
  // The step's word: 'Build'.
  label: string;
  // Idle is false.
  inStepper: boolean;
  // Stages sharing a slot take one place in the stepper: the one the flow is
  // in, otherwise the slot's last by order.
  stepSlot?: string;
  // Equal to the main half's order (page-stages.test.ts pins it); addWorkflow
  // sorts the workflow's stages on it, for the stepper.
  order: number;
  // Actions in order, the main action first. `ww` and the main action's button
  // run the first available one that is not `keyOnly`; when that one is
  // disabled, they run nothing and log `nothing to run`.
  actions: readonly StageActionSpec[];
  // The side pane's detail line; '' for none.
  // The chip's input and the strip's input still carry it for a user layout.
  detail(flow: SessionFlow): string;
  // What the stage is doing for this flow; null for a stage with no status.
  // A review held or revising in the stage reads in its place
  // (`stageStatusText`).
  status(flow: SessionFlow): StageStatus | null;
  // What follows the status text in the status line and the label of the
  // stepper's current step, its separator included: ' 3/9', ' · round 2'. Left
  // out, nothing follows.
  statusProgress?(flow: SessionFlow): string;
  // What follows the stage's word on the session row's chip, its separator
  // included: ' 3/8'. Left out, nothing follows.
  chipProgress?(flow: SessionFlow): string;
  // What the session's row says while the stage waits on the user and the flow
  // is not busy, in place of the chip's tag. Left out, the row keeps its other
  // activities and the chip its tag.
  rowActivity?: RowActivity;
  // What the session's row says in place of a finished turn's done: set when a
  // turn ends in the stage while another session is the active one, until the
  // user views the session or the flow is busy again. The chip keeps its tag.
  unseenActivity?: RowActivity;
  // Left out: the stage is never held for review.
  review?: PageStageReview;
}

// What a reviewed stage shows: `heldActivity` on the row while held, and
// `revisingWord` while sent back.
export interface PageStageReview {
  heldActivity: RowActivity;
  revisingWord: string;
}

// Above chat's done, below chat's working: the stage's word replaces a finished
// turn's and gives way to a running one.
export const STAGE_ACTIVITY_RANK = 15;

// The row activity `stage` shows for `flow`, null for none: none while busy,
// the review's `heldActivity` while held, its `revisingWord` while revising,
// else the stage's own `rowActivity`.
export function shownRowActivity(
  stage: PageStage,
  flow: SessionFlow,
): RowActivity | null {
  if (isBusy(flow)) {
    return null;
  }
  return reviewActivity(stage, flow) ?? stage.rowActivity ?? null;
}

// A record of another stage counts for nothing.
function reviewActivity(
  stage: PageStage,
  flow: SessionFlow,
): RowActivity | null {
  const { review } = stage;
  const record = flow.review;
  if (review === undefined || record === null || record.stage !== stage.id) {
    return null;
  }
  switch (record.state) {
    case 'held':
      return review.heldActivity;
    case 'revising':
      return {
        word: review.revisingWord,
        tone: 'idle',
        rank: STAGE_ACTIVITY_RANK,
      };
    case 'released':
      return null;
  }
}

// Where a fold's signal came from. 'live' is a live event or a workflow's action;
// only it stamps the flow's save time, which a replayed event is compared against.
// 'observed' is something a workflow read for itself, as a file.
export type SignalOrigin = 'live' | 'replay' | 'observed';

export interface FoldEvent {
  sessionId: string;
  before: SessionFlow;
  after: SessionFlow;
  signal: WorkflowSignal;
  origin: SignalOrigin;
  // False: a replayed event at or before the save time, running state only.
  whole: boolean;
}

export interface WorkflowObserver {
  // After every apply, also when the flow did not change.
  folded(event: FoldEvent): void;
  // After the store opened the session's flow.
  opened(flow: SessionFlow): void;
  // The session ended, or forgetFlows forgot it.
  closed(sessionId: string): void;
  // A replayed agent event arrived, before its signals fold.
  replaying(sessionId: string): void;
}

// What the self-test script drives main through. `forgetFlows` drops every
// flow in the folder, saved ones included, and tells the observers each open one
// closed, for a run that closed the folder's sessions; `onMainTurnEnded` hears
// each main-agent `turnEnded` once main applied it, whether or not the flow
// changed; `callStepTool` makes a `set_workflow_step` call from the session,
// since the fake harness calls no MCP tool, and `foldTasks` folds `items` as a
// live `tasksChanged` and touches the turn's list, since it runs no `intake`.
// `addDeclared` enables a declared workflow beside the contributed ones,
// whatever `workflow.off` lists, until the dispose. `addSample` enables the
// sample declaration `id` as `addDeclared` does, until the dispose.
export interface WorkflowSelfTestHooks {
  forgetFlows(projectDir: string): void;
  onMainTurnEnded(listener: (sessionId: string) => void): Disposable;
  callStepTool(sessionId: string, step: string): void;
  foldTasks(sessionId: string, items: readonly ChecklistItem[]): void;
  addDeclared(workflow: DeclaredWorkflow): Disposable;
  addSample(id: 'small' | 'medium' | 'large' | 'spike'): Disposable;
}

// The relay hook the `auri` checklist gate asks. Any request line; the reply
// is a `ChecklistHookReply`.
export const CHECKLIST_HOOK = 'workflow.checklist';

// The enabled declared workflows, keyed by qualified id, in workflow order:
// the contributed ones `workflow.off` leaves on, then each `addDeclared` one.
// The Checklist flow is never in it.
export const workflowDeclaredSlot: KeyedSlotKey<
  DeclaredWorkflow,
  'main',
  'workflow'
> = { id: 'workflow.declared', process: 'main', kind: 'keyed' };

export interface WorkflowChannel extends ChannelShape {
  invoke: {
    // Runs a declared action, by its short command id, or `cancelCountdown` on
    // the session's flow; rejects with main's error text. `callerSessionId` is
    // the row whose command ran it, null for the user.
    runAction(arg: {
      sessionId: string;
      action: string;
      callerSessionId: string | null;
    }): Promise<void>;
  };
  messages: Record<never, never>;
}

export interface LaunchLink {
  startedBy: string | null;
  cards: readonly string[];
  launched(rowId: string): void;
}

export type LaunchLinkReader = (sessionId: string) => LaunchLink | null;

export interface WorkflowMainExports {
  addWorkflow(workflow: MainWorkflow): Disposable;
  addLaunchLink(linkOf: LaunchLinkReader): Disposable;
  // The load of flows.json, the first declared workflows and every hold taken
  // before that load settled.
  ready: Promise<void>;
  // Holds `ready`, and with it every fold and everything that waits on it,
  // until `until` settles, a rejection included: a base setter passes the
  // promise of its first bases at its start. A hold taken after flows.json and
  // the first declared workflows loaded holds nothing.
  holdFoldsUntil(until: Promise<unknown>): void;
  signal(
    sessionId: string,
    signal: WorkflowSignal,
    origin: 'live' | 'observed',
  ): void;
  flowOf(sessionId: string): SessionFlow | null;
  flows(): readonly SessionFlow[];
  // The reviewer the session's turn end now would begin a hold for: a stage the
  // turn end enters, such as a plan ready for its manager's review, or one held
  // again after a send-back. The stage's hand-off waits while no route answers
  // for that reviewer. Null
  // when it begins none: a hold from an earlier turn, which tells the reviewer
  // nothing new, a turn end that holds nothing, or a session with no flow.
  // Folds nothing into the real flow.
  reviewerAtTurnEnd(sessionId: string): string | null;
  hasOpenWork(sessionId: string): Promise<boolean>;
  // Puts the session on `base` over its claimed run, or takes it off with null:
  // held for the app run, given to a flow that opens later, never saved.
  setBase(sessionId: string, base: FlowBase | null): void;
  // True when the flow's stage is one with `finishes` in the registered
  // workflow holding the flow; false for a flow with no such workflow.
  stageFinishes(flow: SessionFlow): boolean;
  observe(observer: WorkflowObserver): Disposable;
  // The engine's layout.d.ts, raw.
  layoutTypes: string;
  selfTestHooks: WorkflowSelfTestHooks | null;
}

export const workflowMainKey: DependencyKey<
  WorkflowMainExports,
  'main',
  'workflow'
> = { id: 'workflow', process: 'main' };

export interface ChecklistGroup {
  title: string;
  items: readonly ChecklistItem[];
}

// What the side pane's checklist reads; the engine takes `checked` and `total` as
// given.
export interface ChecklistView {
  title: string;
  checked: number;
  total: number;
  groups: readonly ChecklistGroup[];
}

// The checklist of a workflow with no `checklist` of its own: one `Tasks` group
// from `flow.checklist`; null while that is null.
export function defaultChecklist(flow: SessionFlow): ChecklistView | null {
  const items = flow.checklist;
  if (items === null) {
    return null;
  }
  return {
    title: '',
    checked: items.filter((item) => item.done).length,
    total: items.length,
    groups: items.length === 0 ? [] : [{ title: 'Tasks', items }],
  };
}

// `<checked>/<total>` of the flow's checklist; null with no list or an empty one.
export function checklistCount(flow: SessionFlow): string | null {
  const checklist = defaultChecklist(flow);
  return checklist === null || checklist.total === 0
    ? null
    : `${checklist.checked}/${checklist.total}`;
}

// A drawn part. `dispose` removes the element and disposes every anchor the part
// named.
export interface Drawn {
  element: HTMLElement;
  dispose(): void;
}

// The session a stage action runs for, and the action: `mainAction`,
// `toggleFinishedWaves`, or the short command id of a stage's action.
export interface StageActionArg {
  sessionId: string;
  action: string;
}

// Runs a stage action for a session through the engine's gate, as every stage
// button, fold and stage key does.
export const workflowStageActionCommand: CommandKey<
  StageActionArg,
  'workflow.stageAction'
> = { id: 'workflow.stageAction' };

// One workflow plugin's parts: each draws into `parent` with the plugin's layouts
// as last shown, falling back to its `default` on a throw, its buttons running
// `workflow.stageAction` for `sessionId`. No part takes a key scope. `sideTitle` is
// the title of the workflow's side part, `badgeColor` its badge's CSS color.
export interface WorkflowDraw {
  sideTitle: string;
  badgeColor: string;
  chip(parent: HTMLElement, input: ChipInput, sessionId: string): Drawn;
  strip(parent: HTMLElement, input: StripInput, sessionId: string): Drawn;
  sidePane(parent: HTMLElement, input: SidePaneInput, sessionId: string): Drawn;
}

// A workflow's page half.
export interface PageWorkflow {
  id: WorkflowId;
  // Its word: 'Small'.
  label: string;
  // Its letter on the session row: 'S'.
  badge: string;
  stages: readonly PageStage[];
  // From `createWorkflowDraw`, called with the plugin's own api.
  draw: WorkflowDraw;
  // Left out: `defaultChecklist`.
  checklist?(flow: SessionFlow): ChecklistView | null;
  // Runs one of its stages' action commands for the session `workflow.stageAction`
  // names, after the engine's gate; a reject is logged and toasted.
  // `callerSessionId` is the row whose command ran it, null for the user.
  runAction(
    sessionId: string,
    command: string,
    flow: SessionFlow,
    callerSessionId: string | null,
  ): Promise<void>;
  // The countdown's text, null while none runs; the chip and strip tick while it
  // is not null.
  countdownText?(flow: SessionFlow, now: number): string | null;
  // What the log's `<name> progress <text>` line reads; null logs none.
  progressText?(flow: SessionFlow): string | null;
  // Whether the strip counts a checklist. Left out: `checklist(flow) !== null`.
  hasPlan?(flow: SessionFlow): boolean;
  // Its samples for the layout preview, each run per preview step.
  previewFlows?(sessionId: string, now: number): readonly SessionFlow[];
}

// The part of a plugin's page api `createWorkflowDraw` shows its layouts through.
export type PagePluginApi = Pick<
  PageApi<PluginManifest, ChannelShape>,
  'layouts'
>;

// `manifest` names the owner of the plugin's layouts and its commands' key hints;
// `userLayout` reads the plugin's `layout` setting. `badgeColor` is the badge's
// CSS color, from the declaration's `badgeColor`, else the accent.
export interface WorkflowDrawOptions {
  manifest: Pick<PluginManifest, 'id' | 'commands'>;
  defaultLayout: CompleteLayout;
  defaultStylesheet: string;
  userLayout(): string;
  sideTitle: string;
  badgeColor: string;
}

// `addWorkflow` throws on an id already added. `createWorkflowDraw` shows the
// plugin's layouts through its `api`, which owns the show's life. `showSample`
// draws a demo sample on its session's row (once the row is there) over its
// stored flow until the dispose, and activates the session; a sample runs no
// action, as the preview runs none. The dispose draws the stored flow again,
// unless a newer sample of the session shows.
export interface WorkflowPageExports {
  addWorkflow(workflow: PageWorkflow): Disposable;
  createWorkflowDraw(
    api: PagePluginApi,
    options: WorkflowDrawOptions,
  ): WorkflowDraw;
  showSample(flow: SessionFlow): Disposable;
}

export const workflowPageKey: DependencyKey<
  WorkflowPageExports,
  'page',
  'workflow'
> = { id: 'workflow', process: 'page' };

// Each open session's flow, keyed by the row's sessionId. A store change writes or
// deletes the one flow it touched.
export const workflowFlowsSlot: KeyedSlotKey<SessionFlow, 'main', 'workflow'> =
  { id: 'workflow.flows', process: 'main', kind: 'keyed' };

// The offline answer of the step and plan tools; the call replays on adoption.
export const WORKFLOW_OFFLINE_ANSWER: OfflineAnswer = {
  result: textResult(
    `Recorded. The app applies it when it opens.\n\n${HEADLESS_NOTE}`,
  ),
  replay: true,
};
