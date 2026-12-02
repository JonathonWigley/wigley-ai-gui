import { describe, expect, it } from 'vitest';
import type { DemoStep } from '../../../contracts/demo';
import type { PageServices } from '../../../contracts/plugin';
import { createDemoStepRegistry } from '../../../shared/demo-step-registry';
import { registerDemoSteps } from './demo-steps';

// The step over fakes: `holds` lists each section `showOnly` holds, in order, and drops it at its dispose.
function startManagersStep() {
  const registry = createDemoStepRegistry<DemoStep>();
  const holds: string[] = [];
  const activated: string[] = [];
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
  });
  const [step] = registry.list();
  return { step, holds, activated };
}

describe('managers demo steps', () => {
  // Breaks on a step that shows every section, shows another session, or keeps the hold past its end.
  it('enter_HoldsTheManagersSection', async () => {
    const { step, holds, activated } = startManagersStep();

    const stage = await step.enter({
      scratchDir: '/scratch',
      sessions: { boss: 'b1', audit: 'a1' },
    });
    const heldWhileEntered = [...holds];
    await stage.beats[0].show();
    stage.dispose();

    expect({ heldWhileEntered, activated, holdsAfter: holds }).toEqual({
      heldWhileEntered: ['managers'],
      activated: ['b1'],
      holdsAfter: [],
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
