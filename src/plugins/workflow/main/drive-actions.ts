import type { DriveHost } from '../../../contracts/plugin';
import { argsObject, requiredString } from '../../../shared/drive-args';
import type { ChecklistItem } from '../contract';
import { isChecklistItem } from './flow-store';

const BAD_ITEMS =
  'items must be an array of { text: string, done: boolean, running?: boolean, id?: string, note?: string }, with text not empty.';

export interface WorkflowDriveDeps {
  // Resolves whether the flow took the step.
  reportStep(sessionId: string, step: string): Promise<boolean>;
  // Folds the items as a live ledger read; resolves false for a session with
  // no flow.
  foldTasks(
    sessionId: string,
    items: readonly ChecklistItem[],
  ): Promise<boolean>;
}

// `workflow.reportStep` and `workflow.foldTasks`, since a fake harness makes
// no tool call and writes no task ledger.
export function addDriveActions(
  drive: DriveHost,
  deps: WorkflowDriveDeps,
): void {
  drive.add('reportStep', {
    description:
      "Reports a step for a session as set_workflow_step does. `accepted` is false for a step outside the flow's workflow or one its stage rules ignore.",
    args: '{ "sessionId": string, "step": string }',
    async run(rawArgs) {
      const args = argsObject(rawArgs);
      const accepted = await deps.reportStep(
        requiredString(args, 'sessionId'),
        requiredString(args, 'step'),
      );
      return { accepted };
    },
  });
  drive.add('foldTasks', {
    description:
      "Folds a session's task list as a live read of its intake task ledger, with no intake run. `accepted` is false for a session with no workflow.",
    args: '{ "sessionId": string, "items": { "text": string, "done": boolean, "running"?: boolean, "id"?: string, "note"?: string }[] }',
    async run(rawArgs) {
      const args = argsObject(rawArgs);
      const sessionId = requiredString(args, 'sessionId');
      const items = parseChecklistItems(args.items);
      if (typeof items === 'string') {
        throw new Error(items);
      }
      return { accepted: await deps.foldTasks(sessionId, items) };
    },
  });
}

// The items with only their checklist fields, or the error text for a bad
// shape.
function parseChecklistItems(value: unknown): readonly ChecklistItem[] | string {
  if (!Array.isArray(value)) {
    return BAD_ITEMS;
  }
  const items: ChecklistItem[] = [];
  for (const entry of value as unknown[]) {
    if (!isChecklistItem(entry) || entry.text === '') {
      return BAD_ITEMS;
    }
    const { text, done, running, id, note } = entry;
    items.push({
      text,
      done,
      ...(running === undefined ? {} : { running }),
      ...(id === undefined ? {} : { id }),
      ...(note === undefined ? {} : { note }),
    });
  }
  return items;
}
