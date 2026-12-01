import { describe, expect, it } from 'vitest';
import { MODES_SHOW } from '../../../contracts/commands';
import type { DemoStep } from '../../../contracts/demo';
import type { PageServices } from '../../../contracts/plugin';
import { FACTORY_FIXTURE_RETRO_TASK_ID } from '../contract';
import { registerDemoSteps } from './demo-steps';

function registeredStep(register: (services: PageServices) => void): DemoStep {
  let step: DemoStep | null = null;
  register({
    demoSteps: {
      register(registered: DemoStep) {
        step = registered;
        return { dispose: () => undefined };
      },
    },
  } as unknown as PageServices);
  if (step === null) {
    throw new Error('no step registered');
  }
  return step;
}

describe('factory demo step', () => {
  it('walkBeat_AfterOverview_ShowsModeThenReviewsRetroWeekly', async () => {
    const runs: unknown[][] = [];
    const step = registeredStep((services) =>
      registerDemoSteps(services, {
        commands: {
          run: async (...args: unknown[]) => {
            runs.push(args.map((arg) => (arg as { id?: string })?.id ?? arg));
          },
        } as never,
      }),
    );

    const stage = await step.enter({ scratchDir: '/scratch', sessions: {} });
    for (const beat of stage.beats) {
      await beat.show();
    }

    expect(step.id).toBe('factory.mode');
    expect(runs).toEqual([
      [MODES_SHOW.id, 'factory.main'],
      ['factory.back'],
      [MODES_SHOW.id, 'factory.main'],
      ['factory.reviewTask', { taskId: FACTORY_FIXTURE_RETRO_TASK_ID }],
    ]);
  });
});
