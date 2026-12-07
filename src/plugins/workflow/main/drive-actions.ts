import type { DriveHost } from '../../../contracts/plugin';
import { argsObject, requiredString } from '../../../shared/drive-args';
import type { ChecklistItem } from '../contract';
import type { SampleWorkflowId } from '../declared/sample-workflows';
import { isChecklistItem } from './flow-store';

const BAD_ITEMS =
  'items must be an array of { text: string, done: boolean, running?: boolean, id?: string, note?: string }, with text not empty.';

const SAMPLE_IDS: readonly SampleWorkflowId[] = [
  'small',
  'medium',
  'large',
  'spike',
];

export interface WorkflowDriveDeps {
  // Resolves whether the flow took the step.
  reportStep(sessionId: string, step: string): Promise<boolean>;
  // Folds the items as a live ledger read; false for a session with no flow.
  foldTasks(
    sessionId: string,
    items: readonly ChecklistItem[],
  ): Promise<boolean>;
  // Enables the sample declaration `id` for the rest of the run; `shadowed`
  // when an enabled declaration of its qualified id is not the sample.
  addSample(id: SampleWorkflowId): {
    workflow: string;
    shadowed: boolean;
  };
}

// `workflow.reportStep` and `workflow.foldTasks`, as a fake harness has no
// tools, and `workflow.addSample`, as a drive run has no other way to enable a
// sample workflow.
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
      "Folds a session's task list as a live read of its intake task ledger, with no intake run. `accepted` is false for a session with no flow.",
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
  drive.add('addSample', {
    description:
      "Enables the sample declared workflow `id` (small, medium, large or spike) for the rest of the run, as the self-test's `addSample` does. `shadowed` is true when a contributed declaration of the same qualified id wins, so the sample is not the one enabled.",
    args: '{ "id": "small" | "medium" | "large" | "spike" }',
    async run(rawArgs) {
      const { id } = argsObject(rawArgs);
      const sampleId = SAMPLE_IDS.find((each) => each === id);
      if (sampleId === undefined) {
        throw new Error(`id must be one of ${SAMPLE_IDS.join(', ')}`);
      }
      return deps.addSample(sampleId);
    },
  });
}

// The items with only their checklist fields, or the error text for a bad shape.
function parseChecklistItems(
  value: unknown,
): readonly ChecklistItem[] | string {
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
