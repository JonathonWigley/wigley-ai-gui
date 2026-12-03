import type { DemoPageContext, DemoStage } from '../../../contracts/demo';
import type { Disposable } from '../../../contracts/disposable';
import type { PageServices } from '../../../contracts/plugin';
import { callEach } from '../../../shared/call-each';
import {
  createSampleSequence,
  MANAGER_WORKFLOW_ID,
  qualifiedWorkflowId,
  sampleChecklist,
  sampleFlow,
} from '../contract';
import {
  addDemoHalf,
  DEMO_PLUGIN_NAME,
  type SampleDemoDeps,
} from './sample-demo-steps';

// The sample steps' deps: the Manager beat draws its claimed run through the
// demo Small page half.
export type WorkflowPageDemoDeps = SampleDemoDeps;

const MANAGED_ITEMS = [
  "Read the worker's hand-off",
  'Review its diff',
  'Answer its form',
];

// The engine step: the demo session's chip with no level, warning of an agent
// working with none, then a manager's Manager base over a claimed Small run.
export function registerDemoSteps(
  services: PageServices,
  deps: WorkflowPageDemoDeps,
): Disposable {
  return services.demoSteps.register({
    id: 'workflow.engine',
    section: 'workflows',
    order: 10,
    title: 'Workflow',
    caption:
      "Workflow: each session's row shows its workflow state, warns when an agent works with no level, and shows a manager's base over its claimed run",
    files: [
      'src/plugins/workflow/page/start.ts',
      'src/plugins/workflow/page/workflow-view.ts',
      'src/plugins/workflow/main/start.ts',
      'src/plugins/workflow/flow.ts',
      'src/plugins/workflow/contract.ts',
    ],
    enter: async (context) => engineStage(services, deps, context),
  });
}

// Adds the demo Small page half for the step's life; the dispose takes the
// sample down before the half.
function engineStage(
  services: PageServices,
  deps: WorkflowPageDemoDeps,
  context: DemoPageContext,
): DemoStage {
  const sessionId = context.sessions.session;
  const projectDir = context.scratchDir;
  const half = addDemoHalf(services, deps, 'small');
  const shown = createSampleSequence(deps.showSample);
  return {
    beats: [
      {
        name: 'Unclaimed work',
        show() {
          shown.show(
            sampleFlow(sessionId, projectDir, {
              unclaimedWork: true,
              turnRunning: true,
            }),
          );
        },
      },
      {
        name: 'Manager',
        show() {
          shown.show(
            sampleFlow(sessionId, projectDir, {
              workflow: qualifiedWorkflowId(DEMO_PLUGIN_NAME, 'small'),
              stage: 'build',
              checklist: sampleChecklist(MANAGED_ITEMS, 1),
              turnRunning: true,
              base: {
                workflow: MANAGER_WORKFLOW_ID,
                stage: 'managing',
                needYou: 2,
              },
            }),
          );
        },
      },
    ],
    dispose: () =>
      callEach<Disposable>([shown, half], (each) => each.dispose()),
  };
}
