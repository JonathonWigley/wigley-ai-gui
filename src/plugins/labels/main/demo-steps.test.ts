import { describe, expect, it } from 'vitest';
import type { LabelsCriterion, LabelsExampleRow } from '../contract';
import type { DocTrialCli } from './doc-trial-cli';
import { sampleDocTrialCli } from './demo-steps';

const SETTLES = 'settles-or-asks';

interface Read {
  criterion: Pick<LabelsCriterion, 'pool' | 'labels' | 'stale' | 'dropped'>;
  row: Pick<LabelsExampleRow, 'label' | 'stale' | 'dropped'>;
}

// settles-or-asks's counts and one example's row after `write`.
async function readAfter(
  write: (cli: DocTrialCli) => Promise<void>,
  example: string,
): Promise<Read> {
  const cli = sampleDocTrialCli();
  await write(cli);
  const { criteria } = await cli.criteria();
  const criterion = criteria.find((each) => each.id === SETTLES);
  const row = (await cli.examples(SETTLES)).find((each) => each.id === example);
  if (criterion === undefined || row === undefined) {
    throw new Error('the sample lost settles-or-asks or the example');
  }
  const { pool, labels, stale, dropped } = criterion;
  return {
    criterion: { pool, labels, stale, dropped },
    row: { label: row.label, stale: row.stale, dropped: row.dropped },
  };
}

const NONE = { yes: 0, no: 0, na: 0 };

// The sample before any write: ex-101 and ex-105 to label, ex-102 yes,
// ex-103 a stale no, ex-104 dropped.
const BEFORE = {
  pool: { test: 73, dev: 51 },
  labels: { test: { yes: 27, no: 27, na: 1 }, dev: NONE },
  stale: 1,
  dropped: 1,
};

describe('sampleDocTrialCli', () => {
  it.each([
    {
      name: 'an answer counts and shows on its row',
      example: 'ex-101',
      write: (cli: DocTrialCli) => cli.label(SETTLES, 'ex-101', 'yes', ''),
      criterion: {
        ...BEFORE,
        labels: { test: { yes: 28, no: 27, na: 1 }, dev: NONE },
      },
      row: { label: 'yes', stale: false, dropped: null },
    },
    {
      name: 'an undo of a first answer clears it',
      example: 'ex-101',
      write: async (cli: DocTrialCli) => {
        await cli.label(SETTLES, 'ex-101', 'no', '');
        await cli.label(SETTLES, 'ex-101', 'undo', '');
      },
      criterion: BEFORE,
      row: { label: null, stale: false, dropped: null },
    },
    {
      name: 'an undo restores the stale answer before it',
      example: 'ex-103',
      write: async (cli: DocTrialCli) => {
        await cli.label(SETTLES, 'ex-103', 'yes', '');
        await cli.label(SETTLES, 'ex-103', 'undo', '');
      },
      criterion: BEFORE,
      row: { label: 'no', stale: true, dropped: null },
    },
    {
      name: 'an answer to a stale example moves it from stale to the dev labels',
      example: 'ex-103',
      write: (cli: DocTrialCli) => cli.label(SETTLES, 'ex-103', 'na', ''),
      criterion: {
        ...BEFORE,
        labels: {
          test: BEFORE.labels.test,
          dev: { yes: 0, no: 0, na: 1 },
        },
        stale: 0,
      },
      row: { label: 'na', stale: false, dropped: null },
    },
    {
      name: 'a drop leaves the pool',
      example: 'ex-105',
      write: (cli: DocTrialCli) => cli.setDropped('ex-105', 'off topic'),
      criterion: { ...BEFORE, pool: { test: 72, dev: 51 }, dropped: 2 },
      row: { label: null, stale: false, dropped: 'off topic' },
    },
    {
      name: 'an undrop returns to the pool',
      example: 'ex-104',
      write: (cli: DocTrialCli) => cli.setDropped('ex-104', null),
      criterion: { ...BEFORE, pool: { test: 73, dev: 52 }, dropped: 0 },
      row: { label: null, stale: false, dropped: null },
    },
  ])('$name', async (row) => {
    const read = await readAfter(row.write, row.example);

    expect(read).toEqual({ criterion: row.criterion, row: row.row });
  });

  it('undo_NoCurrentLabel_Refuses', async () => {
    const cli = sampleDocTrialCli();

    await expect(
      cli.label(SETTLES, 'ex-101', 'undo', ''),
    ).rejects.toMatchObject({ name: 'DocTrialRefusal' });
  });
});
