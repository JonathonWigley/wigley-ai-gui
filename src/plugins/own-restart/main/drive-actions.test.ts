import { describe, expect, it, vi } from 'vitest';
import { harnessRegistryOf } from '../../../shared/agent-harness-registry.test-support';
import {
  createFakeAgentHarness,
  FAKE_MICROTASK_TIMERS,
} from '../../../shared/fake-agent-harness';
import { fakeDriveHost } from '../../../shared/fake-drive-host';
import { createMemoryFiles } from '../../../shared/memory-files';
import { addDriveActions } from './drive-actions';
import { STAND_IN_NOTE, STAND_IN_PLAN } from './stand-in';

describe('addDriveActions', () => {
  it.each([
    { given: 'plain', args: {}, failures: 0 },
    { given: 'failNextStart', args: { failNextStart: true }, failures: 1 },
  ])('prepare_FakeHarness_ArmsIt: $given', async ({ args, failures }) => {
    const fake = createFakeAgentHarness(
      { now: () => 1_000 },
      createMemoryFiles(),
      FAKE_MICROTASK_TIMERS,
    );
    const setRestartPlan = vi.spyOn(fake, 'setRestartPlan');
    const scriptReply = vi.spyOn(fake, 'scriptReply');
    const failNextStartLate = vi.spyOn(fake, 'failNextStartLate');
    const drive = fakeDriveHost();
    addDriveActions(drive.host, harnessRegistryOf([fake]));

    const answer = await drive.run('prepare', args);

    expect(answer).toEqual({ sizes: STAND_IN_PLAN.sizes });
    expect(setRestartPlan.mock.calls).toEqual([[STAND_IN_PLAN]]);
    expect(scriptReply.mock.calls).toEqual([[{ text: STAND_IN_NOTE }]]);
    expect(failNextStartLate).toHaveBeenCalledTimes(failures);
  });

  it('prepare_NoFakeHarness_Rejects', async () => {
    const drive = fakeDriveHost();
    addDriveActions(drive.host, harnessRegistryOf([]));

    await expect(drive.run('prepare', {})).rejects.toThrow(
      'own-restart.prepare needs the fake harness',
    );
  });
});
