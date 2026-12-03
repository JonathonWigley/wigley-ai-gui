import { describe, expect, it } from 'vitest';
import type { DemoStage, DemoStep } from '../../../contracts/demo';
import type { PageServices } from '../../../contracts/plugin';
import { createDemoStepRegistry } from '../../../shared/demo-step-registry';
import { posixPaths } from '../../../shared/paths/posix-paths';
import type { SessionFlow, WorkflowDraw } from '../contract';
import { registerDemoSteps } from './demo-steps';

// The engine step registered over fakes that append to one ordered log: the
// n-th `showSample` logs `showSample#n` and its handle's dispose `dispose#n`,
// each added page half `add <id>` and `remove <id>`, each draw `draw <id>` and
// `undraw <id>`; each shown sample is kept in `shown`.
function registerEngineStep() {
  const log: string[] = [];
  const shown: SessionFlow[] = [];
  const demoSteps = createDemoStepRegistry<DemoStep>();
  registerDemoSteps(
    { demoSteps, paths: posixPaths } as unknown as PageServices,
    {
      showSample(flow) {
        shown.push(flow);
        const n = shown.length;
        log.push(`showSample#${n}`);
        return { dispose: () => log.push(`dispose#${n}`) };
      },
      addWorkflow(workflow) {
        log.push(`add ${workflow.id}`);
        return { dispose: () => log.push(`remove ${workflow.id}`) };
      },
      createDraw(workflow) {
        log.push(`draw ${workflow.id}`);
        return {
          ...({} as WorkflowDraw),
          dispose: () => log.push(`undraw ${workflow.id}`),
        };
      },
      planPane: {} as never,
      runAction: async () => undefined,
      openDoc: () => undefined,
    },
  );
  const [step] = demoSteps.list();
  return { step, log, shown };
}

async function enterAndShow(
  step: DemoStep,
  names: readonly string[],
): Promise<DemoStage> {
  const stage = await step.enter({
    scratchDir: '/scratch',
    sessions: { session: 's1' },
  });
  for (const name of names) {
    await stage.beats.find((beat) => beat.name === name)?.show();
  }
  return stage;
}

describe('workflow page demo steps', () => {
  // Breaks: a step in the wrong section or order.
  it('registers workflow.engine', () => {
    const { step } = registerEngineStep();

    expect({
      id: step.id,
      section: step.section,
      order: step.order,
    }).toEqual({ id: 'workflow.engine', section: 'workflows', order: 10 });
  });

  // Breaks: a dropped handle, or a gap where the row draws the stored flow.
  it('a shown beat disposes the previous handle after showing its own', async () => {
    const { step, log } = registerEngineStep();

    await enterAndShow(step, ['Unclaimed work', 'Manager']);

    expect(log).toEqual([
      'draw demo:small',
      'add demo:small',
      'showSample#1',
      'showSample#2',
      'dispose#1',
    ]);
  });

  // Breaks: a sample flow or the demo Small half left on the demo row after
  // the step, or the half removed while its sample still shows.
  it('stage dispose disposes the last handle, then the demo half', async () => {
    const { step, log } = registerEngineStep();
    const stage = await enterAndShow(step, ['Unclaimed work']);
    log.length = 0;

    stage.dispose();

    expect(log).toEqual([
      'dispose#1',
      'remove demo:small',
      'undraw demo:small',
    ]);
  });

  // Breaks: the Manager beat shown with no base, a base of another workflow,
  // or a claimed run no page half draws.
  it('the Manager beat shows a Manager base over a claimed demo Small run', async () => {
    const { step, shown } = registerEngineStep();

    await enterAndShow(step, ['Manager']);

    expect({ workflow: shown[0].workflow, base: shown[0].base }).toEqual({
      workflow: 'demo:small',
      base: { workflow: 'manager', stage: 'managing', needYou: 2 },
    });
  });
});
