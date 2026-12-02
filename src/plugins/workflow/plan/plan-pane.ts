import type { PlanFormat } from '../../../contracts/contributions';
import {
  type ChecklistGroup,
  defaultChecklist,
  type PlanProgress,
} from '../contract';
import type { PlanPane } from '../declared/plan-pane';
import { planIsList, planItemGroups } from '../running-items';

const TASKS_GROUP_TITLE = 'Tasks';
const GROUP_NUMBER = '{1}';

// The read plan as a checklist; until the plan is read, the agent's own
// checklist (`defaultChecklist`).
export function createPlanPane(): PlanPane {
  return {
    checklist(flow, format) {
      if (!planIsList(flow)) {
        return defaultChecklist(flow);
      }
      const { progress } = flow.plan;
      return {
        title: progress.title,
        checked: progress.checked,
        total: progress.total,
        groups: groups(progress, format),
      };
    },
  };
}

// The plan's item groups (`planItemGroups`), each titled `groupHeading.title`
// with its number, and the group of boxes under no group, or of every box
// with no `groupHeading`, titled `Tasks`.
function groups(
  progress: PlanProgress,
  format: PlanFormat | null,
): ChecklistGroup[] {
  const groupHeading = format?.groupHeading;
  const titleOf = (group: number | null) =>
    group === null || groupHeading === undefined
      ? TASKS_GROUP_TITLE
      : groupHeading.title.replaceAll(GROUP_NUMBER, String(group));
  return planItemGroups(progress, format).map(({ group, items }) => ({
    title: titleOf(group),
    items,
  }));
}
