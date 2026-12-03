// The session's one task list: the running items and the plan as the list. Pure.

import type { PlanFormat } from '../../contracts/contributions';
import type {
  ChecklistGroup,
  ChecklistItem,
  PlanProgress,
  PlanState,
  SessionFlow,
} from './contract';

// The plan's tasks under one group; `group` is null for tasks under none.
export interface PlanItemGroup {
  group: number | null;
  items: ChecklistItem[];
}

// The open items that run: marked `running: true`, else the first not marked false.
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

// Whether the read plan is the session's list, as the pane and hook take it.
export function planIsList(flow: SessionFlow): flow is PlanListFlow {
  return flow.plan?.progress != null;
}

// The read plan's tasks as list items in group order; none while unread.
export function planItems(
  flow: SessionFlow,
  format: PlanFormat | null,
): ChecklistItem[] {
  return planIsList(flow)
    ? planItemGroups(flow.plan.progress, format).flatMap(({ items }) => items)
    : [];
}

// Whether the plan's tasks differ in number, a box or the running task.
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

// The plan's boxes by group; a box runs while its task doc is `taskDocs.running`.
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
