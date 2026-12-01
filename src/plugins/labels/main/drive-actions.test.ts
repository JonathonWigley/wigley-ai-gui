import { describe, expect, it } from 'vitest';
import { fakeDriveHost } from '../../../shared/fake-drive-host';
import { addDriveActions } from './drive-actions';

// Labels' drive actions over deps that record each call.
function driveOver() {
  const drive = fakeDriveHost();
  const calls: unknown[][] = [];
  addDriveActions(drive.host, {
    seed: async () => {
      calls.push(['seed']);
    },
    bindScript: (script) => {
      calls.push(['bindScript', script]);
    },
  });
  return { drive, calls };
}

describe('labels drive actions', () => {
  it.each([
    { action: 'seed', args: {}, calls: [['seed']] },
    {
      action: 'bindScript',
      args: { script: '~/x/doc-trial' },
      calls: [['bindScript', '~/x/doc-trial']],
    },
    {
      action: 'bindScript',
      args: { script: null },
      calls: [['bindScript', null]],
    },
  ])('$action with $args calls its dep and returns null', async (row) => {
    const { drive, calls } = driveOver();

    const result = await drive.run(row.action, row.args);

    expect(result).toBeNull();
    expect(calls).toEqual(row.calls);
  });

  it('bindScript_ScriptNotAStringOrNull_RejectsAndCallsNothing', async () => {
    const { drive, calls } = driveOver();

    await expect(drive.run('bindScript', { script: 4 })).rejects.toThrow(
      'script must be a string or null',
    );
    expect(calls).toEqual([]);
  });
});
