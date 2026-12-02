// The `workflow.checklist` relay hook: whether the session's agent reported its
// list, the list's items and how many are open, the step the session is on,
// whether its workflow tracks the list, whether the turn-end reminder is due,
// and the item in progress. Once a plan is read, the plan's tasks are the list.
// The session's task ledger is read again before a `stop` answer on a tracked
// list, and before an `edit` answer while the tracked list is not reported.

import type { PlanFormat } from '../../../contracts/contributions';
import type { HookHandler } from '../../sessions/contract';
import type {
  ChecklistItem,
  DeclaredWorkflow,
  MainWorkflow,
  SessionFlow,
} from '../contract';
import { planIsList, planItems, runningItems } from '../running-items';

export interface ChecklistHookReply {
  reported: boolean;
  open: number;
  items: ChecklistItem[];
  // The flow's stage as `set_workflow_step` names it; null on the Checklist
  // flow, a workflow no entry holds, and a stage no step report names.
  step: string | null;
  // False when the tracking workflow sets `tracksChecklist: false`, or the
  // app cannot read the task ledger of a list that is not a plan.
  tracked: boolean;
  remind: boolean;
  // True when `items` are the read plan's tasks.
  plan: boolean;
  // `number` counts from 1 in `items`; `id` is the ledger item's, null for a
  // plan task.
  running: { id: string | null; number: number; text: string } | null;
}

// What the reply reads beside the flow: `workflow` is the declared workflow
// holding it, `tracking` the registered workflow that decides tracking (null
// for none, which tracks), `reminderDue` the turn's `TurnWork.reminderDue`,
// and `tasksReadable` whether the last ledger read succeeded.
export interface ChecklistHookContext {
  workflow: DeclaredWorkflow | null;
  tracking: MainWorkflow | null;
  planFormat: PlanFormat | null;
  reminderDue: boolean;
  tasksReadable: boolean;
}

const NO_FLOW_CONTEXT: ChecklistHookContext = {
  workflow: null,
  tracking: null,
  planFormat: null,
  reminderDue: false,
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
      running: null,
    };
  }
  const isPlan = planIsList(flow);
  const items = isPlan
    ? planItems(flow, context.planFormat)
    : [...(flow.checklist ?? [])];
  const reported = isReported(flow);
  const open = items.filter((item) => !item.done).length;
  const tracked =
    workflowTracks(context.tracking) && (isPlan || context.tasksReadable);
  return {
    reported,
    open,
    items,
    step: stepOf(flow, context.workflow),
    tracked,
    remind: tracked && reported && open > 0 && context.reminderDue,
    plan: isPlan,
    running: runningOf(items),
  };
}

// Answers from the flow of the hook's session, once `ready` settles, and once
// `refreshTasks` settles when `readsTasksFirst` holds.
export function checklistHookHandler(deps: {
  ready: Promise<void>;
  flowOf(sessionId: string): SessionFlow | null;
  workflowOf(flow: SessionFlow): DeclaredWorkflow | null;
  trackingWorkflowOf(flow: SessionFlow): MainWorkflow | null;
  planFormatOf(flow: SessionFlow): PlanFormat | null;
  reminderDue(sessionId: string): boolean;
  refreshTasks(sessionId: string): Promise<void>;
  tasksReadable(sessionId: string): boolean;
}): HookHandler {
  return async (session, request) => {
    await deps.ready;
    const before = deps.flowOf(session.id);
    if (before !== null && readsTasksFirst(before, modeOf(request), deps)) {
      await deps.refreshTasks(session.id);
    }
    const flow = deps.flowOf(session.id);
    const context: ChecklistHookContext =
      flow === null
        ? NO_FLOW_CONTEXT
        : {
            workflow: deps.workflowOf(flow),
            tracking: deps.trackingWorkflowOf(flow),
            planFormat: deps.planFormatOf(flow),
            reminderDue: deps.reminderDue(session.id),
            tasksReadable: deps.tasksReadable(session.id),
          };
    return { ...checklistHookReply(flow, context) };
  };
}

// The first item `runningItems` picks, numbered by its place in `items`.
function runningOf(
  items: readonly ChecklistItem[],
): ChecklistHookReply['running'] {
  const running = runningItems([{ title: '', items }]);
  const index = items.findIndex((item) => running.has(item));
  if (index === -1) {
    return null;
  }
  const { id, text } = items[index];
  return { id: id ?? null, number: index + 1, text };
}

function modeOf(request: unknown): unknown {
  return typeof request === 'object' && request !== null
    ? (request as { mode?: unknown }).mode
    : undefined;
}

// Whether the answer waits on a fresh ledger read: a `stop` on a tracked list,
// or an `edit` the gate would deny on the list as last read.
function readsTasksFirst(
  flow: SessionFlow,
  mode: unknown,
  deps: { trackingWorkflowOf(flow: SessionFlow): MainWorkflow | null },
): boolean {
  const isTracked = workflowTracks(deps.trackingWorkflowOf(flow));
  return (
    isTracked && (mode === 'stop' || (mode === 'edit' && !isReported(flow)))
  );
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
