// The session's one task list: which open items run, whether the read plan is
// the list, and the plan's tasks as list items. Pure.

import type { PlanFormat } from '../../contracts/contributions';
import type {
  ChecklistGroup,
  ChecklistItem,
  PlanProgress,
  PlanState,
  SessionFlow,
} from './contract';

// The plan's tasks under one group: `group` is the plan's group number, null
// for tasks under no group or every task of a format with no `groupHeading`.
export interface PlanItemGroup {
  group: number | null;
  items: ChecklistItem[];
}

// The open items that run: those marked `running: true`, else the first open
// item not marked `running: false`, so an unmarked list runs one item at a time.
export function runningItems(
  groups: readonly ChecklistGroup[],
): ReadonlySet<ChecklistItem> {
  const open = groups.flatMap((group) =>
    group.items.filter((item) => !item.done),
  );
  const marked = open.filter((item) => item.running === true);
  if (marked.length > 0) {
    return new Set(marked);
  }
  const first = open.find((item) => item.running !== false);
  return new Set(first === undefined ? [] : [first]);
}

// A flow whose plan has been read.
export type PlanListFlow = SessionFlow & {
  plan: PlanState & { progress: PlanProgress };
};

// Whether the read plan is the session's list: once a plan is read, the pane
// and the checklist hook take its tasks.
export function planIsList(flow: SessionFlow): flow is PlanListFlow {
  return flow.plan?.progress != null;
}

// The read plan's tasks as list items, in group order; none while no plan is
// read.
export function planItems(
  flow: SessionFlow,
  format: PlanFormat | null,
): ChecklistItem[] {
  return planIsList(flow)
    ? planItemGroups(flow.plan.progress, format).flatMap(({ items }) => items)
    : [];
}

// Whether the plan's tasks in `after` differ from `before`'s in number, a box
// or the running task.
export function planTasksMoved(
  before: SessionFlow,
  after: SessionFlow,
  format: PlanFormat | null,
): boolean {
  const was = planItems(before, format);
  const now = planItems(after, format);
  return (
    was.length !== now.length ||
    now.some(
      (item, index) =>
        item.done !== was[index].done || item.running !== was[index].running,
    )
  );
}

// The plan's boxes grouped by the group each sits under, in the order the
// groups first appear. A box runs while its task document's status is
// `taskDocs.running`, and every other box is marked not running.
export function planItemGroups(
  progress: PlanProgress,
  format: PlanFormat | null,
): PlanItemGroup[] {
  const byGroup = new Map<number | null, ChecklistItem[]>();
  const running = format?.taskDocs?.running;
  const hasGroups = format?.groupHeading !== undefined;
  for (const task of progress.tasks) {
    const group = hasGroups ? task.group : null;
    const items = byGroup.get(group) ?? [];
    items.push({
      text: task.text,
      done: task.done,
      running: running !== undefined && task.status === running,
    });
    byGroup.set(group, items);
  }
  return [...byGroup].map(([group, items]) => ({ group, items }));
}
