import type { Clock, Timers } from '../../../contracts/ambient';
import type { Disposable } from '../../../contracts/disposable';
import type { PluginLog } from '../../../contracts/log';
import type { ToastTone } from '../../../contracts/plugin';
import { callEach } from '../../../shared/call-each';
import { errorText } from '../../../shared/error-text';
import { tag } from '../../../shared/page/ui/tag';
import { createPendingTick } from '../../../shared/pending-tick';
import type {
  ChatComposerPart,
  ChatSidePart,
  ChatSideSection,
} from '../../chat/contract';
import type {
  RowActivity,
  RowActivitySource,
  SessionPart,
} from '../../sessions/contract';
import {
  type ActionInput,
  busyStatus,
  CHECKLIST_WORKFLOW_ID,
  type ChecklistGroup,
  type ChecklistItem,
  type ChecklistView,
  type ChipInput,
  defaultChecklist,
  type Drawn,
  IDLE_STAGE,
  isBusy,
  type MarkState,
  type PageStage,
  type PageWorkflow,
  reviewWord,
  type SessionFlow,
  type SideGroupInput,
  type SidePaneInput,
  shownRowActivity,
  type StageActionSpec,
  type StageId,
  type StageStatus,
  stageStatusText,
  statusLine,
  type StepInput,
  type StripInput,
  type WorkflowId,
} from '../contract';
import { runningItems } from '../running-items';
import {
  MAIN_ACTION,
  SIDE_LIST_CLASS,
  stageTagElement,
  TOGGLE_FINISHED_WAVES,
  TOGGLE_HEADLESS,
} from './layout/workflow-kit';

// `workflows` holds each workflow's page half, its stages in stage order.
// `flowOf` is the flow a session draws (the preview's sample or a demo sample
// while one shows, else the slot's flow or a new one); `nameOf` names the
// session in the log; `isPreview` is whether the session shows either sample,
// which runs nothing. `setRowActivity` sets what the session's row says for its
// stage, null for nothing. `runningActivity` is the highest-ranked running
// activity the session's row holds, the latest set winning a tie, null for
// none: the row's title line leaves it to the chip's running tag. `isHeadless`
// is whether the session is headless, and `setHeadless` turns that on or off.
// `activeSessionId` is the session the user is viewing, null for none.
export interface WorkflowViewDeps {
  log: PluginLog;
  clock: Clock;
  timers: Timers;
  toast(text: string, tone: ToastTone): void;
  workflows: { all(): readonly PageWorkflow[] };
  flowOf(sessionId: string): SessionFlow;
  nameOf(sessionId: string): string;
  isPreview(sessionId: string): boolean;
  setRowActivity(sessionId: string, activity: RowActivity | null): void;
  runningActivity(sessionId: string): RowActivity | null;
  isHeadless(sessionId: string): boolean;
  setHeadless(sessionId: string, headless: boolean): Promise<void>;
  activeSessionId(): string | null;
}

// `chipPart` draws a session's chip under its row, `stripPart` its strip above
// its Chat composer, each through the `draw` of the flow's workflow, and
// `sidePartFor` makes one workflow's section of the session hub, which draws a
// session's side pane only while its flow is of that workflow. A flow with no
// stage to draw draws nothing, but for the chip's `No workflow` tag on
// unclaimed work; a workflow or stage with no page half does the same and logs
// its name once. A flow with a base draws the chip through the base's workflow:
// the base's tag, then the claimed run's as its `nested` tag while the run draws
// a stage, the run's countdown, main action and detail kept; its strip is the
// run's while the run draws a stage, else the base's status line; a flow with a
// base draws no side pane, its claimed run's included, and no `No workflow` tag. While the session has a
// `runningActivity`, the chip ends on a running tag reading its word (`Working`,
// `Building`) unless the claimed run's stage is running, which its tag already
// says. While the session `isHeadless`,
// the chip ends on an accent `Headless` tag in every stage, and the strip input
// says so. The chip part's `slimBuild` draws the compact chip on a slim row's
// title line: the chip's input with `slim` set and no nested tag, countdown or
// main action, so the base's alone on a base, and nothing beside it: no
// `No workflow`, running or Headless tag; it never ticks.
// `activityChanged` draws the session's chip again. A turn that ends in a stage
// with an `unseenActivity` while another session is active sets that activity
// on the row until `activeChanged` names the session or its flow is busy again.
// `headlessChanged` draws the session's parts again when its headless value
// differs from the one they last drew; `undefined`, a closed session, drops
// that value and draws nothing.
// Every held part draws again on `setFlow` for its session and on `redraw`, and
// each second while it shows a countdown, the side pane aside. No part shows a
// countdown while the flow holds a review record. `setFlow`, and `redraw` for
// each session with a chip, also set the session's row activity, and log
// `<name> tag <word>` when its word changes and `<name> tag cleared` when a word
// gives way to none. While a review is held or revising in the flow's stage, the
// stepper's current step reads the review's word before the stage's progress.
// Each side pane draw sets the section's summary: `<checked>/<total>` while it
// draws a checklist with items, else null. The side pane's list keeps its
// scroll across those draws, and while the pane has no layout box. `setFlow`
// also logs the session's level, trail, stage, progress and countdown, and
// unclaimed work, when each changes; `forget` drops what it logged for a
// session that left, its row tag included, and its finished groups' fold.
// `setSidePaneHidden` shows or hides the side pane in every session, and
// `toggleFinishedWaves` opens or folds one session's finished groups, which
// show open until it folds them, logging `nothing to run` and changing nothing
// while the input holds no finished group.
// `mainAction` is the spec the main action runs, and `runFor` the one path that
// runs a stage action for a session, which `workflow.stageAction` runs, through
// the flow's `runAction` with the row whose command ran it (`callerSessionId`,
// null for the user); a failed run, or one with nothing to run, logs (and a
// failure toasts) for the user and rejects for a caller, unlogged, as does a
// preview session's run. Only `toggleFinishedWaves` runs in the preview.
// `toggleHeadless` runs in any stage, with or without a workflow, and sets the
// session's headless flag to the opposite of `isHeadless`. Each part's buttons
// run `workflow.stageAction` for the session the part draws.
export interface WorkflowView {
  chipPart: SessionPart;
  stripPart: ChatComposerPart;
  sidePartFor(workflow: PageWorkflow): ChatSidePart;
  setFlow(flow: SessionFlow): void;
  activityChanged(sessionId: string): void;
  activeChanged(sessionId: string | null): void;
  headlessChanged(sessionId: string, headless: boolean | undefined): void;
  forget(sessionId: string): void;
  redraw(): void;
  setSidePaneHidden(hidden: boolean): void;
  toggleFinishedWaves(sessionId: string): void;
  mainAction(flow: SessionFlow): StageActionSpec | null;
  runFor(
    sessionId: string,
    command: string,
    callerSessionId: string | null,
  ): Promise<void>;
}

type PartKind = 'chip' | 'slimChip' | 'strip' | 'sidePane';

// A workflow's page half and the stage of it a flow draws.
interface DrawnStage {
  workflow: PageWorkflow;
  stage: PageStage;
}

// One wrapper a part was built into, and what it drew there last. A side pane
// also holds the workflow it draws for, its section, the scroll its list last
// reported in a `scroll` event with a layout box, and the observer that hands it
// back when the wrapper gets a box again.
interface HeldPart {
  kind: PartKind;
  sessionId: string;
  wrapper: HTMLElement;
  sideWorkflow: WorkflowId | null;
  section: ChatSideSection | null;
  drawn: Drawn | null;
  showsCountdown: boolean;
  listScroll: number;
  paneBox: ResizeObserver | null;
}

const TICK_MS = 1000;
const SIDE_PART_ORDER = 20;
// Under the build offer (10), the agent strip (20) and the context line (30).
const STRIP_PART_ORDER = 40;
const NO_WORKFLOW_TEXT = 'No workflow';
const HEADLESS_TEXT = 'Headless';
const ROW_HEADLESS_CLASS = 'workflow-row-headless';
const PENDING: MarkState = 'pending';

// Of a session's activities in last-set order, the highest-ranked running one, the latest set winning a tie; null
// for none.
export function topRunningActivity(
  sources: readonly RowActivitySource[],
): RowActivity | null {
  let top: RowActivity | null = null;
  for (const { activity } of sources) {
    const outranks = top === null || activity.rank >= top.rank;
    if (activity.tone === 'running' && outranks) {
      top = activity;
    }
  }
  return top;
}

// Each wrapper outlives none of its builds: a row redraw or a composer draw
// builds and disposes a part many times, so the session's flow is read on
// every draw and the log lines are kept per session, logged only when their
// text changes. One tick a second redraws every part showing a countdown
// while any does.
export function createWorkflowView(deps: WorkflowViewDeps): WorkflowView {
  const { log, clock, timers } = deps;
  const held = new Set<HeldPart>();
  const loggedLevels = new Map<string, WorkflowId>();
  const loggedTrails = new Map<string, string>();
  const loggedStages = new Map<string, string>();
  const loggedProgress = new Map<string, string>();
  const countdownShown = new Set<string>();
  const loggedTags = new Map<string, string>();
  const noWorkflowLogged = new Set<string>();
  const missingWorkflowsLogged = new Set<string>();
  const missingStagesLogged = new Set<string>();
  const finishedFolded = new Set<string>();
  const drawnHeadless = new Map<string, boolean>();
  const busyDrawn = new Map<string, boolean>();
  const unseen = new Set<string>();
  let isSidePaneHidden = false;
  const ticker = createPendingTick(timers, TICK_MS, () => tick());

  // The page half of workflow `id`; null for one no plugin holds.
  const pageWorkflowById = (id: WorkflowId): PageWorkflow | null => {
    const workflow = deps.workflows.all().find((each) => each.id === id);
    if (workflow !== undefined) {
      return workflow;
    }
    logOnce(missingWorkflowsLogged, id, `no page workflow ${id}`, log);
    return null;
  };

  // The page half of stage `id` in `workflow`; null when it has no such stage.
  const pageStageIn = (
    workflow: PageWorkflow,
    id: StageId,
  ): PageStage | null => {
    const stage = workflow.stages.find((each) => each.id === id);
    if (stage !== undefined) {
      return stage;
    }
    logOnce(missingStagesLogged, id, `no page stage ${id}`, log);
    return null;
  };

  // The workflow that draws `flow`'s claimed run; null for a flow of one no
  // plugin holds.
  const pageWorkflowOf = (flow: SessionFlow): PageWorkflow | null =>
    pageWorkflowById(flow.workflow);

  // The page half of `flow`'s stage in its workflow; null when pageWorkflowOf is,
  // or the workflow has no such stage.
  const pageStageOf = (flow: SessionFlow): PageStage | null => {
    const workflow = pageWorkflowOf(flow);
    return workflow === null ? null : pageStageIn(workflow, flow.stage);
  };

  // The page half and stage of `flow`'s base; null with no base, or one whose
  // workflow or stage no plugin holds.
  const baseOf = (flow: SessionFlow): DrawnStage | null => {
    if (flow.base === null) {
      return null;
    }
    const workflow = pageWorkflowById(flow.base.workflow);
    const stage =
      workflow === null ? null : pageStageIn(workflow, flow.base.stage);
    return workflow === null || stage === null ? null : { workflow, stage };
  };

  const availableActions = (flow: SessionFlow) =>
    (pageStageOf(flow)?.actions ?? []).filter((spec) => spec.available(flow));

  const buttonActions = (flow: SessionFlow) =>
    availableActions(flow).filter((spec) => spec.keyOnly !== true);

  const mainAction = (flow: SessionFlow): StageActionSpec | null =>
    buttonActions(flow)[0] ?? null;

  const actionInputs = (flow: SessionFlow): ActionInput[] =>
    buttonActions(flow).map((spec, index) => ({
      command: spec.command,
      label: spec.label,
      enabled: spec.enabled(flow),
      main: index === 0,
    }));

  const steps = (
    workflow: PageWorkflow,
    stage: PageStage,
    flow: SessionFlow,
    status: StageStatus | null,
  ): StepInput[] => {
    const shown = stepperStages(workflow.stages, stage);
    const current = shown.indexOf(stage);
    return shown.map((step, index) => ({
      id: step.id,
      label: step.label,
      state: stepState(index, current, status),
      progress: index === current ? stepProgress(step, flow) : '',
    }));
  };

  // None while a review record exists, whatever its state or stage.
  const countdown = (flow: SessionFlow): string | null =>
    flow.review === null
      ? (pageWorkflowOf(flow)?.countdownText?.(flow, clock.now()) ?? null)
      : null;

  const chipInput = (
    workflow: PageWorkflow,
    stage: PageStage,
    flow: SessionFlow,
  ): ChipInput => {
    const status = stage.status(flow);
    return {
      badge: workflow.badge,
      workflowLabel: workflow.label,
      stage: stage.id,
      label: stage.label,
      progress: stage.chipProgress?.(flow) ?? '',
      status,
      statusText: stageStatusText(stage, flow),
      detail: stage.detail(flow),
      countdown: countdown(flow),
      mainAction: actionInputs(flow)[0] ?? null,
      onRowLabel: shownRowActivity(stage, flow) !== null,
      slim: false,
      nested: null,
    };
  };

  // The base's tag, with the claimed run's as `nested` while `run` draws a
  // stage, whose countdown, main action and detail the chip keeps.
  const baseChipInput = (
    base: DrawnStage,
    run: DrawnStage | null,
    flow: SessionFlow,
  ): ChipInput => {
    const status = base.stage.status(flow);
    const runInput =
      run === null
        ? null
        : {
            ...chipInput(run.workflow, run.stage, flow),
            badgeColor: run.workflow.draw.badgeColor,
          };
    return {
      badge: base.workflow.badge,
      workflowLabel: base.workflow.label,
      stage: base.stage.id,
      label: base.stage.label,
      progress: base.stage.chipProgress?.(flow) ?? '',
      status,
      statusText: stageStatusText(base.stage, flow),
      detail: runInput?.detail ?? '',
      countdown: runInput?.countdown ?? null,
      mainAction: runInput?.mainAction ?? null,
      onRowLabel: false,
      slim: false,
      nested:
        runInput === null
          ? null
          : {
              badge: runInput.badge,
              badgeColor: runInput.badgeColor,
              workflowLabel: runInput.workflowLabel,
              label: runInput.label,
              progress: runInput.progress,
              status: runInput.status,
            },
    };
  };

  // The chip's input: the base's over `run`, else `run`'s; null with neither.
  const chipInputFor = (
    base: DrawnStage | null,
    run: DrawnStage | null,
    flow: SessionFlow,
  ): ChipInput | null => {
    if (base !== null) {
      return baseChipInput(base, run, flow);
    }
    return run === null ? null : chipInput(run.workflow, run.stage, flow);
  };

  const followUnseen = (flow: SessionFlow) => {
    const { sessionId } = flow;
    const busy = isBusy(flow);
    const turnEnded = busyDrawn.get(sessionId) === true && !busy;
    busyDrawn.set(sessionId, busy);
    const stageMarksUnseen = pageStageOf(flow)?.unseenActivity !== undefined;
    if (busy || !stageMarksUnseen) {
      unseen.delete(sessionId);
      return;
    }
    if (turnEnded && deps.activeSessionId() !== sessionId) {
      unseen.add(sessionId);
    }
  };

  const rowActivityOf = (flow: SessionFlow): RowActivity | null => {
    const stage = pageStageOf(flow);
    if (stage === null) {
      return null;
    }
    const unseenActivity = unseen.has(flow.sessionId)
      ? (stage.unseenActivity ?? null)
      : null;
    return shownRowActivity(stage, flow) ?? unseenActivity;
  };

  // Logs the row's tag when its word differs from the one logged last; a first
  // null logs nothing.
  const logTag = (sessionId: string, word: string | null) => {
    const logged = loggedTags.get(sessionId) ?? null;
    if (word === logged) {
      return;
    }
    const name = deps.nameOf(sessionId);
    if (word === null) {
      loggedTags.delete(sessionId);
      log(`${name} tag cleared`);
      return;
    }
    loggedTags.set(sessionId, word);
    log(`${name} tag ${word}`);
  };

  const showRowActivity = (flow: SessionFlow) => {
    const activity = rowActivityOf(flow);
    deps.setRowActivity(flow.sessionId, activity);
    logTag(flow.sessionId, activity?.word ?? null);
  };

  const stripInput = (
    workflow: PageWorkflow,
    stage: PageStage,
    flow: SessionFlow,
  ): StripInput => {
    const status = stage.status(flow);
    return {
      stage: stage.id,
      label: stage.label,
      status,
      statusText: stageStatusText(stage, flow),
      statusLine: statusLine(stage, flow),
      detail: stage.detail(flow),
      countdown: countdown(flow),
      steps: steps(workflow, stage, flow, status),
      actions: actionInputs(flow),
      hasChecklist:
        workflow.hasPlan?.(flow) ?? checklistOf(workflow, flow) !== null,
      headless: deps.isHeadless(flow.sessionId),
    };
  };

  // The base's status line: a base has no steps, countdown, action or
  // checklist.
  const baseStripInput = (base: DrawnStage, flow: SessionFlow): StripInput => {
    const { stage } = base;
    const status = stage.status(flow);
    return {
      stage: stage.id,
      label: stage.label,
      status,
      statusText: stageStatusText(stage, flow),
      statusLine: statusLine(stage, flow),
      detail: stage.detail(flow),
      countdown: null,
      steps: [],
      actions: [],
      hasChecklist: false,
      headless: deps.isHeadless(flow.sessionId),
    };
  };

  // Draws the chip of `part`, whose claimed run draws `run` (null for no
  // stage), then the running and Headless tags; returns whether a countdown
  // shows there.
  const drawChip = (
    part: HeldPart,
    flow: SessionFlow,
    run: DrawnStage | null,
    isHeadless: boolean,
  ): boolean => {
    const base = baseOf(flow);
    const input = chipInputFor(base, run, flow);
    const owner = base ?? run;
    if (input !== null && owner !== null) {
      part.drawn = owner.workflow.draw.chip(
        part.wrapper,
        input,
        part.sessionId,
      );
    } else if (flow.workflow === CHECKLIST_WORKFLOW_ID && flow.unclaimedWork) {
      part.wrapper.append(tag(NO_WORKFLOW_TEXT, 'error'));
    }
    const running = deps.runningActivity(part.sessionId);
    const runStatus = run === null ? null : run.stage.status(flow);
    if (running !== null && runStatus !== 'running') {
      part.wrapper.append(runningTag(running, clock));
    }
    if (isHeadless) {
      part.wrapper.append(headlessTag());
    }
    return input !== null && input.countdown !== null;
  };

  // Draws the compact chip of `part` on a slim row's title line: the chip's
  // badge and tag alone, the base's on a base, and nothing with neither.
  const drawSlimChip = (
    part: HeldPart,
    flow: SessionFlow,
    run: DrawnStage | null,
  ) => {
    const base = baseOf(flow);
    const input = chipInputFor(base, run, flow);
    const owner = base ?? run;
    if (input !== null && owner !== null) {
      part.drawn = owner.workflow.draw.chip(
        part.wrapper,
        {
          ...input,
          slim: true,
          nested: null,
          countdown: null,
          mainAction: null,
        },
        part.sessionId,
      );
    }
  };

  // What the side pane draws for `flow`; null while it draws nothing: no stage,
  // idle, no checklist, or hidden.
  const sidePaneInput = (flow: SessionFlow): SidePaneInput | null => {
    const workflow = pageWorkflowOf(flow);
    const stage = pageStageOf(flow);
    if (
      workflow === null ||
      stage === null ||
      isStageless(flow, stage) ||
      isSidePaneHidden
    ) {
      return null;
    }
    const checklist = checklistOf(workflow, flow);
    if (checklist === null) {
      return null;
    }
    const openItemState = busyStatus(flow);
    return {
      ...stripInput(workflow, stage, flow),
      checklistTitle: checklist.title,
      checked: checklist.checked,
      total: checklist.total,
      finishedOpen: !finishedFolded.has(flow.sessionId),
      ...partitionedGroups(checklist.groups, openItemState),
    };
  };

  // Draws `part` with its session's flow into its emptied wrapper, and
  // returns whether a countdown shows there.
  const drawPart = (part: HeldPart): boolean => {
    const flow = deps.flowOf(part.sessionId);
    const workflow = pageWorkflowOf(flow);
    const stage = pageStageOf(flow);
    const { sessionId } = part;
    const isHeadless = deps.isHeadless(sessionId);
    drawnHeadless.set(sessionId, isHeadless);
    const drawsStage =
      workflow !== null && stage !== null && !isStageless(flow, stage);
    switch (part.kind) {
      case 'chip':
        return drawChip(
          part,
          flow,
          drawsStage ? { workflow, stage } : null,
          isHeadless,
        );
      case 'slimChip':
        drawSlimChip(part, flow, drawsStage ? { workflow, stage } : null);
        return false;
      case 'strip': {
        if (drawsStage) {
          const input = stripInput(workflow, stage, flow);
          part.drawn = workflow.draw.strip(part.wrapper, input, sessionId);
          return input.countdown !== null;
        }
        const base = baseOf(flow);
        if (base !== null) {
          const input = baseStripInput(base, flow);
          part.drawn = base.workflow.draw.strip(part.wrapper, input, sessionId);
        }
        return false;
      }
      case 'sidePane': {
        const input =
          part.sideWorkflow === flow.workflow && flow.base === null
            ? sidePaneInput(flow)
            : null;
        part.section?.setSummary(sidePaneSummary(input));
        if (workflow === null || input === null) {
          return false;
        }
        part.drawn = workflow.draw.sidePane(part.wrapper, input, sessionId);
        // The default pane draws no countdown, so the tick leaves it.
        return false;
      }
    }
  };

  const draw = (part: HeldPart) => {
    const last = part.drawn;
    part.drawn = null;
    part.showsCountdown = false;
    try {
      last?.dispose();
    } finally {
      part.wrapper.replaceChildren();
    }
    part.showsCountdown = drawPart(part);
    const newList = sideListOf(part);
    if (newList !== null) {
      newList.scrollTop = part.listScroll;
      // A scroll in the same frame as a draw loses that frame's delta.
      newList.addEventListener('scroll', () => {
        if (hasLayoutBox(newList)) {
          part.listScroll = newList.scrollTop;
        }
      });
    }
  };

  const isCountdownShown = () => [...held].some((part) => part.showsCountdown);

  // Sets the tick while a countdown shows and none is pending; clears a
  // pending one once none shows.
  const updateTicker = () => ticker.setNeeded(isCountdownShown());

  const drawEach = (chosen: readonly HeldPart[]) => {
    try {
      callEach(chosen, draw);
    } finally {
      updateTicker();
    }
  };

  const drawAll = () => drawEach([...held]);

  const drawSession = (sessionId: string) =>
    drawEach([...held].filter((part) => part.sessionId === sessionId));

  const tick = () => {
    drawEach([...held].filter((part) => part.showsCountdown));
  };

  // Stops drawing `part` and disposes what it drew last.
  const release = (part: HeldPart) => {
    held.delete(part);
    part.paneBox?.disconnect();
    const last = part.drawn;
    part.drawn = null;
    part.showsCountdown = false;
    try {
      last?.dispose();
    } finally {
      updateTicker();
    }
  };

  // Holds a new wrapper of `kind` for the session and draws it; the returned
  // dispose lets it go. A first draw that throws lets it go and empties the
  // wrapper before the throw goes on.
  const hold = (
    kind: PartKind,
    wrapper: HTMLElement,
    sessionId: string,
    side: { workflow: WorkflowId; section: ChatSideSection } | null,
  ): Disposable => {
    const part: HeldPart = {
      kind,
      sessionId,
      wrapper,
      sideWorkflow: side?.workflow ?? null,
      section: side?.section ?? null,
      drawn: null,
      showsCountdown: false,
      listScroll: 0,
      paneBox: null,
    };
    held.add(part);
    try {
      drawEach([part]);
    } catch (error) {
      try {
        release(part);
      } finally {
        wrapper.replaceChildren();
      }
      throw error;
    }
    if (kind === 'sidePane') {
      part.paneBox = new ResizeObserver(() => reapplyListScroll(part));
      part.paneBox.observe(wrapper);
    }
    return { dispose: () => release(part) };
  };

  const logLevelAndTrail = (flow: SessionFlow, name: string) => {
    const workflow = pageWorkflowOf(flow);
    if (workflow === null) {
      loggedLevels.delete(flow.sessionId);
      loggedTrails.delete(flow.sessionId);
      return;
    }
    if (loggedLevels.get(flow.sessionId) !== workflow.id) {
      loggedLevels.set(flow.sessionId, workflow.id);
      log(`${name} level ${workflow.badge}`);
    }
    const stage = pageStageOf(flow);
    if (stage === null) {
      return;
    }
    const trail = stepperStages(workflow.stages, stage)
      .map((step) => step.label)
      .join(' › ');
    if (loggedTrails.get(flow.sessionId) !== trail) {
      loggedTrails.set(flow.sessionId, trail);
      log(`${name} trail ${trail}`);
    }
  };

  const logUnclaimedWork = (flow: SessionFlow, name: string) => {
    if (flow.workflow !== CHECKLIST_WORKFLOW_ID || !flow.unclaimedWork) {
      noWorkflowLogged.delete(flow.sessionId);
    } else if (!noWorkflowLogged.has(flow.sessionId)) {
      noWorkflowLogged.add(flow.sessionId);
      log(`${name} no workflow`);
    }
  };

  const logFlow = (flow: SessionFlow) => {
    const name = deps.nameOf(flow.sessionId);
    logLevelAndTrail(flow, name);
    if (loggedStages.get(flow.sessionId) !== flow.stage) {
      loggedStages.set(flow.sessionId, flow.stage);
      log(`${name} shows ${flow.stage}`);
    }
    const progress = pageWorkflowOf(flow)?.progressText?.(flow) ?? null;
    if (progress !== null && loggedProgress.get(flow.sessionId) !== progress) {
      loggedProgress.set(flow.sessionId, progress);
      log(`${name} progress ${progress}`);
    }
    logUnclaimedWork(flow, name);
    const hasCountdown = countdown(flow) !== null;
    if (hasCountdown && !countdownShown.has(flow.sessionId)) {
      countdownShown.add(flow.sessionId);
      log(`countdown shown in ${name}`);
    } else if (!hasCountdown && countdownShown.has(flow.sessionId)) {
      countdownShown.delete(flow.sessionId);
      log(`countdown stopped in ${name}`);
    }
  };

  // Sets the session's headless flag to the opposite of what it holds.
  const toggleHeadless = async (sessionId: string) => {
    if (deps.isPreview(sessionId)) {
      log(`preview runs nothing for ${TOGGLE_HEADLESS}`);
      return;
    }
    const name = deps.nameOf(sessionId);
    const headless = !deps.isHeadless(sessionId);
    try {
      await deps.setHeadless(sessionId, headless);
    } catch (error) {
      log(`${TOGGLE_HEADLESS} not run in ${name}: ${errorText(error)}`);
      deps.toast(`Workflow: ${errorText(error)}`, 'error');
      return;
    }
    log(`${name} headless ${headless ? 'on' : 'off'}`);
  };

  const view: WorkflowView = {
    chipPart: {
      id: 'workflow.chip',
      build: (wrapper, sessionId) => hold('chip', wrapper, sessionId, null),
      slimBuild: (wrapper, sessionId) =>
        hold('slimChip', wrapper, sessionId, null),
    },
    stripPart: {
      id: 'workflow.strip',
      order: STRIP_PART_ORDER,
      build: (wrapper, sessionId) => hold('strip', wrapper, sessionId, null),
    },
    sidePartFor: (workflow) => ({
      id: `${workflow.id}.sidePane`,
      title: workflow.draw.sideTitle,
      order: SIDE_PART_ORDER,
      keepsHeight: true,
      build: (wrapper, sessionId, section) =>
        hold('sidePane', wrapper, sessionId, {
          workflow: workflow.id,
          section,
        }),
    }),
    setFlow(flow) {
      try {
        logFlow(flow);
      } finally {
        followUnseen(flow);
        showRowActivity(flow);
        drawSession(flow.sessionId);
      }
    },
    activityChanged(sessionId) {
      drawEach(
        [...held].filter(
          (part) => part.kind === 'chip' && part.sessionId === sessionId,
        ),
      );
    },
    activeChanged(sessionId) {
      if (sessionId !== null && unseen.delete(sessionId)) {
        showRowActivity(deps.flowOf(sessionId));
      }
    },
    headlessChanged(sessionId, headless) {
      if (headless === undefined) {
        drawnHeadless.delete(sessionId);
        return;
      }
      if (drawnHeadless.get(sessionId) === headless) {
        return;
      }
      drawSession(sessionId);
    },
    forget(sessionId) {
      loggedLevels.delete(sessionId);
      loggedTrails.delete(sessionId);
      noWorkflowLogged.delete(sessionId);
      loggedStages.delete(sessionId);
      loggedProgress.delete(sessionId);
      countdownShown.delete(sessionId);
      loggedTags.delete(sessionId);
      finishedFolded.delete(sessionId);
      busyDrawn.delete(sessionId);
      unseen.delete(sessionId);
    },
    redraw() {
      const rowSessions = new Set(
        [...held]
          .filter((part) => part.kind === 'chip' || part.kind === 'slimChip')
          .map((part) => part.sessionId),
      );
      for (const sessionId of rowSessions) {
        showRowActivity(deps.flowOf(sessionId));
      }
      drawAll();
    },
    setSidePaneHidden(hidden) {
      isSidePaneHidden = hidden;
      drawEach([...held].filter((part) => part.kind === 'sidePane'));
    },
    toggleFinishedWaves(sessionId) {
      const name = deps.nameOf(sessionId);
      const input = sidePaneInput(deps.flowOf(sessionId));
      const isFoldDrawn = input !== null && input.finishedGroups.length > 0;
      if (!isFoldDrawn) {
        log(`nothing to run for ${TOGGLE_FINISHED_WAVES} in ${name}`);
        return;
      }
      const isOpen = finishedFolded.delete(sessionId);
      if (!isOpen) {
        finishedFolded.add(sessionId);
      }
      log(`finished waves ${isOpen ? 'open' : 'folded'} in ${name}`);
      drawSession(sessionId);
    },
    mainAction,
    async runFor(sessionId, command, callerSessionId) {
      if (command === TOGGLE_FINISHED_WAVES) {
        view.toggleFinishedWaves(sessionId);
        return;
      }
      if (command === TOGGLE_HEADLESS) {
        await toggleHeadless(sessionId);
        return;
      }
      if (deps.isPreview(sessionId)) {
        const nothing = `preview runs nothing for ${command}`;
        if (callerSessionId !== null) {
          throw new Error(nothing);
        }
        log(nothing);
        return;
      }
      const flow = deps.flowOf(sessionId);
      const name = deps.nameOf(sessionId);
      const workflow = pageWorkflowOf(flow);
      const spec =
        command === MAIN_ACTION
          ? mainAction(flow)
          : (availableActions(flow).find((each) => each.command === command) ??
            null);
      if (workflow === null || spec === null || !spec.enabled(flow)) {
        const nothing = `nothing to run for ${command} in ${name}`;
        if (callerSessionId !== null) {
          throw new Error(nothing);
        }
        log(nothing);
        return;
      }
      try {
        await workflow.runAction(
          sessionId,
          spec.command,
          flow,
          callerSessionId,
        );
      } catch (error) {
        if (callerSessionId !== null) {
          throw error;
        }
        log(`${spec.command} not run in ${name}: ${errorText(error)}`);
        deps.toast(`Workflow: ${errorText(error)}`, 'error');
        return;
      }
      log(`ran ${spec.command} in ${name}`);
    },
  };
  return view;
}

// Whether the flow draws as no stage: idle, or on the Checklist flow before a
// checklist arrives.
function isStageless(flow: SessionFlow, stage: PageStage): boolean {
  const isChecklistWaiting =
    flow.workflow === CHECKLIST_WORKFLOW_ID && flow.checklist === null;
  return stage.id === IDLE_STAGE || isChecklistWaiting;
}

// The running activity's word with its first letter raised, as the row draws a label.
function runningTag(activity: RowActivity, clock: Clock): HTMLElement {
  const text = activity.word.charAt(0).toUpperCase() + activity.word.slice(1);
  return stageTagElement(text, 'running', clock);
}

function headlessTag(): HTMLElement {
  const headless = tag(HEADLESS_TEXT, 'accent');
  headless.classList.add(ROW_HEADLESS_CLASS);
  return headless;
}

// The stepper's stages, in order, one per step slot: the slot member that is
// `stage`, otherwise the slot's last.
function stepperStages(
  stages: readonly PageStage[],
  stage: PageStage,
): PageStage[] {
  const inStepper = stages.filter((each) => each.inStepper);
  return inStepper.filter((each) => {
    if (each.stepSlot === undefined) {
      return true;
    }
    const slot = inStepper.filter((other) => other.stepSlot === each.stepSlot);
    const holder = slot.includes(stage) ? stage : slot[slot.length - 1];
    return each === holder;
  });
}

// What follows the current step's label: the review's word while held or
// revising, then the stage's own progress.
function stepProgress(step: PageStage, flow: SessionFlow): string {
  const word = reviewWord(step, flow);
  const review = word === null ? '' : ` · ${word}`;
  return review + (step.statusProgress?.(flow) ?? '');
}

// The state of the stepper's step at `index` while the flow's stage is the
// step at `current`, -1 for a stage added with `inStepper: false`, which leaves
// every step pending. The flow's step shows `status`, a stage with none
// pending.
function stepState(
  index: number,
  current: number,
  status: StageStatus | null,
): MarkState {
  if (index > current) {
    return PENDING;
  }
  return index < current ? 'done' : (status ?? PENDING);
}

// The side list a side pane part holds; null for every other part, and while
// the pane or its layout draws none.
function sideListOf(part: HeldPart): HTMLElement | null {
  return part.kind === 'sidePane'
    ? part.wrapper.querySelector<HTMLElement>(`.${SIDE_LIST_CLASS}`)
    : null;
}

// A list with no layout box reads `scrollTop` 0 and drops a write to it.
function hasLayoutBox(list: HTMLElement): boolean {
  return list.getClientRects().length > 0;
}

// Puts the kept scroll back on `part`'s list while it has a layout box.
function reapplyListScroll(part: HeldPart): void {
  const list = sideListOf(part);
  if (list !== null && hasLayoutBox(list)) {
    list.scrollTop = part.listScroll;
  }
}

// The side section's summary for what the pane draws: null while it draws nothing
// or a checklist with no items.
function sidePaneSummary(input: SidePaneInput | null): string | null {
  return input !== null && input.total > 0
    ? `${input.checked}/${input.total}`
    : null;
}

function checklistOf(
  workflow: PageWorkflow,
  flow: SessionFlow,
): ChecklistView | null {
  return workflow.checklist === undefined
    ? defaultChecklist(flow)
    : workflow.checklist(flow);
}

// The groups in order, finished, current or later, with items numbered from 1.
function partitionedGroups(
  groups: readonly ChecklistGroup[],
  openItemState: MarkState,
): Pick<SidePaneInput, 'finishedGroups' | 'currentGroup' | 'laterGroups'> {
  const firstNumbers = new Map<ChecklistGroup, number>();
  let next = 1;
  for (const group of groups) {
    firstNumbers.set(group, next);
    next += group.items.length;
  }
  const running = runningItems(groups);
  const side = (group: ChecklistGroup, state: MarkState) =>
    sideGroup(group, state, running, firstNumbers.get(group) ?? 1);
  const isFinished = (group: ChecklistGroup) =>
    group.items.every((item) => item.done);
  const [current, ...later] = groups.filter((group) => !isFinished(group));
  return {
    finishedGroups: groups
      .filter(isFinished)
      .map((group) => side(group, PENDING)),
    currentGroup: current === undefined ? null : side(current, openItemState),
    laterGroups: later.map((group) => side(group, openItemState)),
  };
}

function sideGroup(
  group: ChecklistGroup,
  openItemState: MarkState,
  running: ReadonlySet<ChecklistItem>,
  firstNumber: number,
): SideGroupInput {
  return {
    title: group.title,
    items: group.items.map((item, index) => ({
      number: firstNumber + index,
      text: item.text,
      state: itemState(item, openItemState, running),
    })),
  };
}

function itemState(
  item: ChecklistItem,
  openItemState: MarkState,
  running: ReadonlySet<ChecklistItem>,
): MarkState {
  if (item.done) {
    return 'done';
  }
  return running.has(item) ? openItemState : PENDING;
}

function logOnce(
  logged: Set<string>,
  name: string,
  line: string,
  log: PluginLog,
): void {
  if (!logged.has(name)) {
    logged.add(name);
    log(line);
  }
}
