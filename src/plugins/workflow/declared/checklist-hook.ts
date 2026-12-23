// The `workflow.checklist` relay hook: the session's list and its tracking.

import type { PlanFormat } from '../../../contracts/contributions';
import { type HookHandler, modeOf } from '../../sessions/contract';
import {
  type ChecklistItem,
  type DeclaredWorkflow,
  isClaimed,
  type MainWorkflow,
  type SessionFlow,
} from '../contract';
import { planIsList, planItems, runningItems } from '../running-items';

export interface ChecklistHookReply {
  reported: boolean;
  open: number;
  items: ChecklistItem[];
  // The flow's stage as `set_workflow_step` names it; null on the Checklist
  // flow, a workflow no entry holds, and a stage no step report names.
  step: string | null;
  // False when `tracksChecklist` is false or a non-plan list's ledger is unreadable.
  tracked: boolean;
  remind: boolean;
  // True when `items` are the read plan's tasks.
  plan: boolean;
  // Every running item in `items` order; `number` counts from 1 in `items`;
  // `id` is null for a plan task.
  running: { id: string | null; number: number; text: string }[];
}

// What the reply reads beside the flow.
export interface ChecklistHookContext {
  // The declared workflow holding the flow.
  workflow: DeclaredWorkflow | null;
  // The registered workflow holding the flow: the claimed run's, else the
  // Checklist flow's; null tracks.
  tracking: MainWorkflow | null;
  // The registered workflow of the flow's base (a manager's Manager flow);
  // null for no base.
  base: MainWorkflow | null;
  // Whether the claimed run sits in a stage that finishes it: a finished run
  // leaves tracking to the base.
  runFinished: boolean;
  // How the workflow's plan is read.
  planFormat: PlanFormat | null;
  // The turn's `TurnWork.reminderDue`: it did work and left the list as it was.
  reminderDue: boolean;
  // Whether a form of the session is open as the turn ends.
  formOpen: boolean;
  // Whether the last ledger read succeeded.
  tasksReadable: boolean;
}

const NO_FLOW_CONTEXT: ChecklistHookContext = {
  workflow: null,
  tracking: null,
  base: null,
  runFinished: false,
  planFormat: null,
  reminderDue: false,
  formOpen: false,
  tasksReadable: true,
};

export function checklistHookReply(
  flow: SessionFlow | null,
  context: ChecklistHookContext,
): ChecklistHookReply {
  if (flow === null) {
    return {
      reported: false,
      open: 0,
      items: [],
      step: null,
      tracked: true,
      remind: false,
      plan: false,
      running: [],
    };
  }
  const isPlan = planIsList(flow);
  const items = isPlan
    ? planItems(flow, context.planFormat)
    : [...(flow.checklist ?? [])];
  const reported = isReported(flow);
  const open = items.filter((item) => !item.done).length;
  const tracked =
    workflowTracks(decidingWorkflow(flow, context)) &&
    (isPlan || context.tasksReadable);
  // The turn ends waiting on its own subagents: a later turn reports their work.
  const waitsOnSubagents = flow.runningSubagents.length > 0;
  // A base that tracks no list (a manager's) never gets a reminder, under a
  // claimed run too: its session waits on workers, not on its own list.
  const baseTracks = workflowTracks(context.base);
  return {
    reported,
    open,
    items,
    step: stepOf(flow, context.workflow),
    tracked,
    remind:
      tracked &&
      reported &&
      open > 0 &&
      context.reminderDue &&
      !context.formOpen &&
      !waitsOnSubagents &&
      baseTracks,
    plan: isPlan,
    running: runningEntries(items),
  };
}

export interface ChecklistHookDeps {
  ready: Promise<void>;
  flowOf(sessionId: string): SessionFlow | null;
  workflowOf(flow: SessionFlow): DeclaredWorkflow | null;
  trackingWorkflowOf(flow: SessionFlow): MainWorkflow | null;
  baseWorkflowOf(flow: SessionFlow): MainWorkflow | null;
  runFinished(flow: SessionFlow): boolean;
  planFormatOf(flow: SessionFlow): PlanFormat | null;
  reminderDue(sessionId: string): boolean;
  formOpen(sessionId: string): boolean;
  refreshTasks(sessionId: string): Promise<void>;
  tasksReadable(sessionId: string): boolean;
}

// Answers through `checklistReplyOf` with the request's mode.
export function checklistHookHandler(deps: ChecklistHookDeps): HookHandler {
  return async (session, request) => ({
    ...(await checklistReplyOf(deps, session.id, modeOf(request))),
  });
}

// The reply from the session's flow once `ready`, after `refreshTasks` if due.
export async function checklistReplyOf(
  deps: ChecklistHookDeps,
  sessionId: string,
  mode: unknown,
): Promise<ChecklistHookReply> {
  await deps.ready;
  const before = deps.flowOf(sessionId);
  if (before !== null && readsTasksFirst(before, mode, deps)) {
    await deps.refreshTasks(sessionId);
  }
  const flow = deps.flowOf(sessionId);
  const context: ChecklistHookContext =
    flow === null
      ? NO_FLOW_CONTEXT
      : {
          workflow: deps.workflowOf(flow),
          tracking: deps.trackingWorkflowOf(flow),
          base: deps.baseWorkflowOf(flow),
          runFinished: deps.runFinished(flow),
          planFormat: deps.planFormatOf(flow),
          reminderDue: deps.reminderDue(sessionId),
          formOpen: deps.formOpen(sessionId),
          tasksReadable: deps.tasksReadable(sessionId),
        };
  return checklistHookReply(flow, context);
}

export async function hasOpenWork(
  deps: ChecklistHookDeps,
  sessionId: string,
): Promise<boolean> {
  const { tracked, open } = await checklistReplyOf(deps, sessionId, 'stop');
  const isHeldForReview = deps.flowOf(sessionId)?.review?.state === 'held';
  return tracked && open > 0 && !isHeldForReview;
}

// Every item `runningItems` picks, numbered by its place in `items`.
function runningEntries(
  items: readonly ChecklistItem[],
): ChecklistHookReply['running'] {
  const running = runningItems([{ title: '', items }]);
  return items.flatMap((item, index) =>
    running.has(item)
      ? [{ id: item.id ?? null, number: index + 1, text: item.text }]
      : [],
  );
}

// Whether the answer first reads the ledger: a tracked `stop`, or a gated `edit`.
function readsTasksFirst(
  flow: SessionFlow,
  mode: unknown,
  deps: {
    trackingWorkflowOf(flow: SessionFlow): MainWorkflow | null;
    baseWorkflowOf(flow: SessionFlow): MainWorkflow | null;
    runFinished(flow: SessionFlow): boolean;
  },
): boolean {
  const deciding = decidingWorkflow(flow, {
    tracking: deps.trackingWorkflowOf(flow),
    base: deps.baseWorkflowOf(flow),
    runFinished: deps.runFinished(flow),
  });
  return (
    workflowTracks(deciding) &&
    (mode === 'stop' || (mode === 'edit' && !isReported(flow)))
  );
}

// The workflow that decides tracking: the claimed run's while one runs, else
// the base's when there is one, else the flow's own.
function decidingWorkflow(
  flow: SessionFlow,
  context: Pick<ChecklistHookContext, 'tracking' | 'base' | 'runFinished'>,
): MainWorkflow | null {
  const runsAClaimedRun = isClaimed(flow) && !context.runFinished;
  return runsAClaimedRun || context.base === null
    ? context.tracking
    : context.base;
}

// Whether the workflow that decides tracking tracks the list; none tracks.
function workflowTracks(tracking: MainWorkflow | null): boolean {
  return tracking?.tracksChecklist !== false;
}

function isReported(flow: SessionFlow): boolean {
  return flow.checklistReported || planIsList(flow);
}

function stepOf(
  flow: SessionFlow,
  workflow: DeclaredWorkflow | null,
): string | null {
  const stage = workflow?.decl.stages.find((held) => held.id === flow.stage);
  return stage?.step ?? null;
}
