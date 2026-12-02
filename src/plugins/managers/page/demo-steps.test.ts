import { describe, expect, it } from 'vitest';
import type { DemoStep } from '../../../contracts/demo';
import type { PageServices } from '../../../contracts/plugin';
import { createDemoStepRegistry } from '../../../shared/demo-step-registry';
import { registerDemoSteps } from './demo-steps';

// The step over fakes: `holds` lists each section `showOnly` holds, in order, and drops it at its dispose; `workers`
// answers `workersOf`; `samples` lists each sample shown by its session, `<session>:stageless` for one with no
// checklist to draw, dropped at its dispose.
function startManagersStep(
  workers: Readonly<Record<string, string[]>> = {},
) {
  const registry = createDemoStepRegistry<DemoStep>();
  const holds: string[] = [];
  const activated: string[] = [];
  const samples: string[] = [];
  registerDemoSteps({ demoSteps: registry } as unknown as PageServices, {
    showOnly(sectionId) {
      holds.push(sectionId);
      return {
        dispose: () => {
          holds.splice(holds.indexOf(sectionId), 1);
        },
      };
    },
    activate: (sessionId) => activated.push(sessionId),
    workersOf: (managerId) => workers[managerId] ?? [],
    showSample(flow) {
      const hasStage = flow.checklist !== null && flow.checklist.length > 0;
      const shown = hasStage ? flow.sessionId : `${flow.sessionId}:stageless`;
      samples.push(shown);
      return {
        dispose: () => {
          samples.splice(samples.indexOf(shown), 1);
        },
      };
    },
  });
  const [step] = registry.list();
  return { step, holds, activated, samples };
}

describe('managers demo steps', () => {
  // Breaks on a step that shows every section, shows another session, keeps the hold or a sample past its end, or
  // leaves a worker with no sample flow to draw its chip.
  it('enter_HoldsTheSectionAndShowsEachWorkersSample', async () => {
    const { step, holds, activated, samples } = startManagersStep({
      b1: ['w1', 'w2'],
      a1: ['w3'],
    });

    const stage = await step.enter({
      scratchDir: '/scratch',
      sessions: { boss: 'b1', audit: 'a1' },
    });
    const heldWhileEntered = [...holds];
    await stage.beats[0].show();
    await stage.beats[0].show();
    const shown = [...samples];
    stage.dispose();

    expect({
      heldWhileEntered,
      activated,
      shown,
      holdsAfter: holds,
      samplesAfter: samples,
    }).toEqual({
      heldWhileEntered: ['managers'],
      activated: ['b1', 'b1'],
      shown: ['w1', 'w2', 'w3'],
      holdsAfter: [],
      samplesAfter: [],
    });
  });

  it('enter_WithNoBoss_Rejects', async () => {
    const { step, holds } = startManagersStep();

    await expect(
      step.enter({ scratchDir: '/scratch', sessions: {} }),
    ).rejects.toThrow('managers.section: no demo session');
    expect(holds).toEqual([]);
  });
});
