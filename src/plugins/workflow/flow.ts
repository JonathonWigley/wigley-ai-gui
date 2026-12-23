// The one place a flow changes: the running state, the claim, the checklist,
// then the current workflow's fields and stage rules, or the base alone. Pure:
// no I/O, no clock, no DOM.

import { MAIN_AGENT_ID } from '../../contracts/agent';
import {
  CHECKLIST_STAGE,
  CHECKLIST_WORKFLOW_ID,
  type ChecklistItem,
  type FlowBase,
  isBusy,
  type MainWorkflow,
  type RunStart,
  type SessionFlow,
  type SkillStartedSignal,
  startsSkill,
  type TurnFact,
  type WorkflowSignal,
} from './contract';

// The label of the run a `/clear` starts.
const CLEAR_RUN_LABEL = 'clear';

// The label of the run new work after a finished run starts.
const RESUMED_RUN_LABEL = 'new work';

export function newFlow(sessionId: string, projectDir: string): SessionFlow {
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
  };
}

// Applies `signal` to `flow` across `workflows`, which the caller keeps sorted
// by `order`. A flow whose workflow has no entry in `workflows` takes the
// running state, the claim and the checklist only; a `baseSet` moves the base
// alone. Returns `flow` itself when no field changed, otherwise a new flow;
// never mutates `flow`.
export function foldFlow(
  flow: SessionFlow,
  signal: WorkflowSignal,
  workflows: readonly MainWorkflow[],
): SessionFlow {
  if (signal.type === 'baseSet') {
    return foldBase(flow, signal.base);
  }
  const next: SessionFlow = { ...flow };
  applyBookkeeping(next, signal);
  applyResumedWork(next, signal, workflows);
  const reloaded = foldReload(next, signal, workflows);
  if (reloaded !== null) {
    return reloaded;
  }
  const workflowBeforeClaim = next.workflow;
  applyClaim(next, signal, workflows);
  applyTasks(next, signal);
  const current = workflows.find((workflow) => workflow.id === next.workflow);
  if (current === undefined) {
    return sameFlow(flow, next) ? flow : next;
  }
  const fielded = current.foldFields?.(next, signal) ?? next;
  const staged: SessionFlow = { ...fielded };
  applyStageRules(staged, signal, current);
  const after = current.afterStage?.(fielded, staged, signal) ?? staged;
  const isClaimedByAnother = next.workflow !== workflowBeforeClaim;
  const replayed = isClaimedByAnother ? replayTurnFacts(after, current) : after;
  const reported = markedStepReport(replayed, signal);
  return sameFlow(flow, reported) ? flow : reported;
}

// Applies only what `signal` says about the running turn and subagents: every
// other field stays, and no stage rule runs. Returns `flow` itself when neither
// changed.
export function foldRunningState(
  flow: SessionFlow,
  signal: WorkflowSignal,
): SessionFlow {
  const next: SessionFlow = { ...flow };
  applyRunningState(next, signal);
  return sameFlow(flow, next) ? flow : next;
}

// A copy with `unclaimedWork` set when the flow is on the Checklist flow with no
// base while `isFlagged` (a registered workflow `flagsUnclaimedWork`);
// otherwise `flow`.
export function markUnclaimedWork(
  flow: SessionFlow,
  isFlagged: boolean,
): SessionFlow {
  const isOnTheChecklistFlow = flow.workflow === CHECKLIST_WORKFLOW_ID;
  const hasNoBase = flow.base === null;
  const isUnclaimed =
    isOnTheChecklistFlow && hasNoBase && isFlagged && !flow.unclaimedWork;
  return isUnclaimed ? { ...flow, unclaimedWork: true } : flow;
}

function foldBase(flow: SessionFlow, base: FlowBase | null): SessionFlow {
  const next: SessionFlow = { ...flow, base };
  return sameFlow(flow, next) ? flow : next;
}

function applyRunningState(next: SessionFlow, signal: WorkflowSignal): void {
  switch (signal.type) {
    case 'turnStarted':
      next.turnRunning = true;
      next.turnStartedAt = signal.at;
      next.turnCut = false;
      break;
    case 'turnEnded':
      next.turnRunning = false;
      next.turnCut = false;
      break;
    case 'turnCut':
      if (isBusy(next)) {
        next.turnCut = true;
        next.turnRunning = false;
        next.turnStartedAt = null;
        next.runningSubagents = [];
      }
      break;
    case 'subagentStarted':
      if (!next.runningSubagents.includes(signal.agentId)) {
        next.runningSubagents = [...next.runningSubagents, signal.agentId];
      }
      break;
    case 'subagentFinished':
      next.runningSubagents = next.runningSubagents.filter(
        (agentId) => agentId !== signal.agentId,
      );
      break;
    default:
      break;
  }
}

function applyBookkeeping(next: SessionFlow, signal: WorkflowSignal): void {
  applyRunningState(next, signal);
  const startsTheTurnOver =
    signal.type === 'turnStarted' ||
    signal.type === 'cleared' ||
    signal.type === 'conversationCleared';
  if (startsTheTurnOver) {
    next.stepReportedInTurn = false;
    next.turnFacts = [];
  }
  if (signal.type === 'fileWritten' || signal.type === 'appToolCalled') {
    keepTurnFact(next, signal);
  }
  if (signal.type === 'cleared') {
    next.turnRunning = false;
    next.turnStartedAt = null;
    next.runningSubagents = [];
    next.turnCut = false;
    next.unclaimedWork = false;
  }
  if (signal.type === 'conversationCleared') {
    next.checklistReported = false;
    next.claimedSkills = [];
    next.reloadsDue = [];
    if (next.base === null) {
      switchRun(next, CLEAR_RUN_LABEL, 'clear', signal.at);
    }
  }
  if (signal.type === 'carried') {
    next.reloadsDue = [...(signal.restoredReloadsDue ?? next.claimedSkills)];
  }
  if (signal.type === 'runWritten') {
    applyRunWritten(next, signal.seq, signal.items);
  }
}

// Keeps the main agent's first file write of the turn in a work folder and
// each app tool not kept yet.
function keepTurnFact(next: SessionFlow, fact: TurnFact): void {
  const isKept =
    fact.type === 'fileWritten'
      ? fact.agentId === MAIN_AGENT_ID &&
        fact.inWorkFolder &&
        !next.turnFacts.some((kept) => kept.type === 'fileWritten')
      : !next.turnFacts.some(
          (kept) => kept.type === 'appToolCalled' && kept.tool === fact.tool,
        );
  if (isKept) {
    next.turnFacts = [...next.turnFacts, fact];
  }
}

// Resumed work on a finishing stage starts a new run on the Checklist flow.
function applyResumedWork(
  next: SessionFlow,
  signal: WorkflowSignal,
  workflows: readonly MainWorkflow[],
): void {
  if (signal.type !== 'workResumed' || !stageFinishes(next, workflows)) {
    return;
  }
  switchRun(next, RESUMED_RUN_LABEL, 'workflow', signal.at);
  next.workflow = CHECKLIST_WORKFLOW_ID;
  next.stage = CHECKLIST_STAGE;
  next.movedUpFrom = null;
  next.plan = null;
  next.counters = {};
  next.enteredFrom = null;
  next.countdownEndsAt = null;
  next.checklistReported = false;
  next.claimedSkills = [];
  next.reloadsDue = [];
  next.stepReportedInTurn = false;
}

function foldReload(
  flow: SessionFlow,
  signal: WorkflowSignal,
  workflows: readonly MainWorkflow[],
): SessionFlow | null {
  if (signal.type !== 'skillStarted') {
    return null;
  }
  const claimer = workflows.find((workflow) => workflow.claims(signal));
  const isDue = holdsSkill(flow.reloadsDue, signal);
  if (
    claimer === undefined ||
    claimer.id !== flow.workflow ||
    !isDue ||
    stageFinishes(flow, workflows)
  ) {
    return null;
  }
  const fielded = claimer.foldFields?.(flow, signal) ?? flow;
  const namesAnotherPlan = fielded.plan?.dir !== flow.plan?.dir;
  return namesAnotherPlan
    ? null
    : {
        ...fielded,
        counters: flow.counters,
        reloadsDue: withoutSkill(flow.reloadsDue, signal),
      };
}

function isSameSkill(signal: SkillStartedSignal, held: string): boolean {
  return (
    startsSkill(signal, held) ||
    startsSkill({ ...signal, skill: held }, signal.skill)
  );
}

function holdsSkill(
  skills: readonly string[],
  signal: SkillStartedSignal,
): boolean {
  return skills.some((held) => isSameSkill(signal, held));
}

function withoutSkill(
  skills: readonly string[],
  signal: SkillStartedSignal,
): string[] {
  return skills.filter((held) => !isSameSkill(signal, held));
}

// A claim starts, moves up or continues a run, and may switch the ledger's run:
// a claim on a clear run, an own claim included, switches to the claimer's run,
// with or without a base. The first claim of the session or after a `/clear`
// carries the turn's tasks. A claim by another workflow drops the turn's step
// report.
function applyClaim(
  next: SessionFlow,
  signal: WorkflowSignal,
  workflows: readonly MainWorkflow[],
): void {
  if (signal.type !== 'skillStarted') {
    return;
  }
  const claimer = workflows.find((workflow) => workflow.claims(signal));
  if (claimer === undefined) {
    return;
  }
  const isOwnClaim = claimer.id === next.workflow;
  const isOnTheChecklistFlow = next.workflow === CHECKLIST_WORKFLOW_ID;
  const isOnAClearRun = next.runStart?.kind === 'clear';
  const finishedItsRun = stageFinishes(next, workflows);
  const startsNewRun = finishedItsRun || isOnTheChecklistFlow;
  const isFirstClaim = isOnTheChecklistFlow || isOnAClearRun;
  const switchesRun = !isOwnClaim || finishedItsRun || isOnAClearRun;
  next.checklistReported = false;
  if (switchesRun) {
    const carrySince = isFirstClaim
      ? (next.turnStartedAt ?? signal.at)
      : signal.at;
    switchRun(next, claimer.label, 'workflow', carrySince);
    next.claimedSkills = [signal.skill];
    next.reloadsDue = [];
  } else {
    if (!holdsSkill(next.claimedSkills, signal)) {
      next.claimedSkills = [...next.claimedSkills, signal.skill];
    }
    next.reloadsDue = withoutSkill(next.reloadsDue, signal);
  }
  if (startsNewRun) {
    next.movedUpFrom = null;
  } else if (!isOwnClaim) {
    next.movedUpFrom = next.workflow;
  }
  if (isOwnClaim) {
    return;
  }
  next.workflow = claimer.id;
  next.stage = claimer.firstStage;
  next.plan = null;
  next.counters = {};
  next.enteredFrom = null;
  next.countdownEndsAt = null;
  next.unclaimedWork = false;
  next.stepReportedInTurn = false;
}

// The flow after each of its turn's facts, in order, through `workflow`'s
// stage rules and `afterStage`.
function replayTurnFacts(
  flow: SessionFlow,
  workflow: MainWorkflow,
): SessionFlow {
  let replayed = flow;
  for (const fact of flow.turnFacts) {
    const staged: SessionFlow = { ...replayed };
    applyStageRules(staged, fact, workflow);
    replayed = workflow.afterStage?.(replayed, staged, fact) ?? staged;
  }
  return replayed;
}

// `flow` marked as moved by the agent's report this turn when `signal` reports
// the stage it now holds.
function markedStepReport(
  flow: SessionFlow,
  signal: WorkflowSignal,
): SessionFlow {
  const reportHolds =
    signal.type === 'stepReported' && flow.stage === signal.step;
  return reportHolds && !flow.stepReportedInTurn
    ? { ...flow, stepReportedInTurn: true }
    : flow;
}

function stageFinishes(
  flow: SessionFlow,
  workflows: readonly MainWorkflow[],
): boolean {
  const current = workflows.find((workflow) => workflow.id === flow.workflow);
  const stage = current?.stages.find((held) => held.id === flow.stage);
  return stage?.finishes === true;
}

// Opens run `seq + 1`, unwritten; the earlier run's list leaves until the
// re-read after its write.
function switchRun(
  next: SessionFlow,
  label: string,
  kind: RunStart['kind'],
  carrySince: number,
): void {
  next.runStart = {
    seq: (next.runStart?.seq ?? 0) + 1,
    label,
    kind,
    carrySince,
    written: false,
  };
  next.taskLedger = null;
  next.checklist = null;
}

// Marks run `seq` written and shows its re-read; a write of an earlier switch
// changes nothing.
function applyRunWritten(
  next: SessionFlow,
  seq: number,
  items: readonly ChecklistItem[] | null,
): void {
  if (next.runStart?.seq !== seq) {
    return;
  }
  next.runStart = { ...next.runStart, written: true };
  if (items !== null) {
    showLedgerRead(next, items);
    next.checklistReported = items.length > 0;
  }
}

// Takes a ledger read; an equal list keeps the current array.
function applyTasks(next: SessionFlow, signal: WorkflowSignal): void {
  if (signal.type !== 'tasksChanged') {
    return;
  }
  if (signal.live) {
    next.checklistReported = true;
  }
  showLedgerRead(next, signal.items);
}

// The read becomes the ledger and the shown list, null when empty; an equal
// read keeps each current array.
function showLedgerRead(
  next: SessionFlow,
  items: readonly ChecklistItem[],
): void {
  if (!sameChecklist(next.taskLedger, items)) {
    next.taskLedger = items;
  }
  if (items.length === 0) {
    next.checklist = null;
  } else if (!sameChecklist(next.checklist, items)) {
    next.checklist = items;
  }
}

function applyStageRules(
  next: SessionFlow,
  signal: WorkflowSignal,
  current: MainWorkflow,
): void {
  for (const stage of current.stages) {
    const entered = stage.enter(next, signal);
    if (entered !== null) {
      next.stage = entered;
      return;
    }
  }
}

// Whether `incoming` holds the same items as `current`; never for null.
export function sameChecklist(
  current: readonly ChecklistItem[] | null,
  incoming: readonly ChecklistItem[],
): boolean {
  return (
    current !== null &&
    current.length === incoming.length &&
    current.every((item, index) => {
      const other = incoming[index];
      return (
        item.text === other.text &&
        item.done === other.done &&
        item.running === other.running &&
        item.id === other.id &&
        item.note === other.note
      );
    })
  );
}

function sameStrings(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((text, index) => text === b[index]);
}

// `checklist` and `taskLedger` compare by reference, `runStart`, `plan`,
// `counters`, `base`, `review`, `reviewSendBacks` and `turnFacts` by their
// JSON.
function sameFlow(a: SessionFlow, b: SessionFlow): boolean {
  return (
    a.sessionId === b.sessionId &&
    a.projectDir === b.projectDir &&
    a.workflow === b.workflow &&
    a.movedUpFrom === b.movedUpFrom &&
    a.stage === b.stage &&
    a.checklist === b.checklist &&
    a.taskLedger === b.taskLedger &&
    JSON.stringify(a.runStart) === JSON.stringify(b.runStart) &&
    a.checklistReported === b.checklistReported &&
    sameStrings(a.claimedSkills, b.claimedSkills) &&
    sameStrings(a.reloadsDue, b.reloadsDue) &&
    JSON.stringify(a.plan) === JSON.stringify(b.plan) &&
    JSON.stringify(a.counters) === JSON.stringify(b.counters) &&
    a.enteredFrom === b.enteredFrom &&
    a.countdownEndsAt === b.countdownEndsAt &&
    a.unclaimedWork === b.unclaimedWork &&
    a.turnRunning === b.turnRunning &&
    a.turnStartedAt === b.turnStartedAt &&
    sameStrings(a.runningSubagents, b.runningSubagents) &&
    a.turnCut === b.turnCut &&
    JSON.stringify(a.base) === JSON.stringify(b.base) &&
    JSON.stringify(a.review) === JSON.stringify(b.review) &&
    JSON.stringify(a.reviewSendBacks) === JSON.stringify(b.reviewSendBacks) &&
    a.stepReportedInTurn === b.stepReportedInTurn &&
    JSON.stringify(a.turnFacts) === JSON.stringify(b.turnFacts)
  );
}
