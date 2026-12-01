import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createNodeFiles } from '../../../main/files/node-files';
import { hostNodeProcesses } from '../../../main/processes/node-processes.test-support';
import { createMemoryFiles } from '../../../shared/memory-files';
import { osPlatform } from '../../../shared/os-platform';
import { posixPaths } from '../../../shared/paths/posix-paths';
import { windowsPaths } from '../../../shared/paths/windows-paths';
import { DocTrialRefusal, docTrialCli } from './doc-trial-cli';
import {
  hasLabelsFixture,
  LABELS_FIXTURE_DIR,
  LABELS_FIXTURE_REFUSAL,
  LABELS_FIXTURE_REFUSE,
  labelsSampleState,
  writeLabelsFixture,
} from './selftest-fixture';

const HOME = '/home';

describe('writeLabelsFixture', () => {
  it('GIVEN an empty home WHEN the fixture is written THEN the fake script and its suite are there and hasLabelsFixture turns true', async () => {
    const files = createMemoryFiles();
    await files.makeFolder(HOME);
    const deps = { files, paths: posixPaths };
    const before = await hasLabelsFixture(deps, HOME);

    await writeLabelsFixture(deps, HOME);

    expect(before).toBe(false);
    expect(await hasLabelsFixture(deps, HOME)).toBe(true);
    expect(
      await files.stat(`${HOME}/${LABELS_FIXTURE_DIR}/doc-trial`),
    ).not.toBeNull();
    expect(
      JSON.parse(
        await files.read(`${HOME}/${LABELS_FIXTURE_DIR}/suite/state.json`),
      ),
    ).toEqual(labelsSampleState());
  });

  it('GIVEN the refuse flag WHEN the fixture is written again THEN the flag is gone', async () => {
    const files = createMemoryFiles();
    const deps = { files, paths: posixPaths };
    await writeLabelsFixture(deps, HOME);
    await files.write(`${HOME}/${LABELS_FIXTURE_REFUSE}`, '');

    await writeLabelsFixture(deps, HOME);

    expect(await files.stat(`${HOME}/${LABELS_FIXTURE_REFUSE}`)).toBeNull();
  });
});

const python3OnPath = (() => {
  try {
    execFileSync('python3', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

const SETTLES = 'settles-or-asks';
const ASKS = 'asks-before-guessing';
const NONE = { yes: 0, no: 0, na: 0 };

// The fake doc-trial over a fresh temp home, run only through the cli the
// live path reads with: the machine's Python, the real process and file
// adapters.
describe.skipIf(!python3OnPath)(
  'the fake doc-trial through docTrialCli',
  () => {
    const os = osPlatform(process.platform);
    const paths = os === 'windows' ? windowsPaths : posixPaths;
    const files = createNodeFiles({
      trashItem: (path) => rm(path, { recursive: true, force: true }),
      os,
    });
    const processes = hostNodeProcesses();
    let home = '';
    let script = '';

    beforeEach(async () => {
      home = mkdtempSync(join(tmpdir(), 'labels-fixture-'));
      script = join(home, LABELS_FIXTURE_DIR, 'doc-trial');
      await writeLabelsFixture({ files, paths }, home);
    });

    afterEach(() => {
      rmSync(home, { recursive: true, force: true });
    });

    const cli = () => docTrialCli({ processes, files }, script);

    // The examples of settles-or-asks by id: label, stale and dropped.
    async function settlesRows() {
      const rows = await cli().examples(SETTLES);
      return Object.fromEntries(
        rows.map((row) => [
          row.id,
          { label: row.label, stale: row.stale, dropped: row.dropped },
        ]),
      );
    }

    it('criteria_FirstState_CountsTheBaseAndTheSampleExamples', async () => {
      const reply = await cli().criteria();

      expect(reply.watch).toEqual([join(home, LABELS_FIXTURE_DIR, 'suite')]);
      expect(reply.need).toBe(30);
      expect(
        [...reply.criteria].sort((a, b) => (a.id < b.id ? -1 : 1)),
      ).toEqual([
        {
          id: ASKS,
          pool: { test: 42, dev: 20 },
          labels: { test: { yes: 2, no: 0, na: 0 }, dev: NONE },
          stale: 0,
          dropped: 0,
          calibration: null,
        },
        {
          id: SETTLES,
          pool: { test: 73, dev: 51 },
          labels: { test: { yes: 27, no: 27, na: 1 }, dev: NONE },
          stale: 1,
          dropped: 1,
          calibration: null,
        },
      ]);
    }, 30_000);

    it('examples_FirstState_ListsEveryExampleOfTheCriterionById', async () => {
      const rows = await cli().examples(SETTLES);

      expect(
        rows.map(({ id, private: isPrivate, split }) => ({
          id,
          isPrivate,
          split,
        })),
      ).toEqual([
        { id: 'ex-101', isPrivate: true, split: 'test' },
        { id: 'ex-102', isPrivate: false, split: 'test' },
        { id: 'ex-103', isPrivate: false, split: 'dev' },
        { id: 'ex-104', isPrivate: true, split: 'dev' },
        { id: 'ex-105', isPrivate: false, split: 'test' },
      ]);
      expect(await settlesRows()).toEqual({
        'ex-101': { label: null, stale: false, dropped: null },
        'ex-102': { label: 'yes', stale: false, dropped: null },
        'ex-103': { label: 'no', stale: true, dropped: null },
        'ex-104': { label: null, stale: false, dropped: 'duplicate of ex-101' },
        'ex-105': { label: null, stale: false, dropped: null },
      });
    }, 30_000);

    it('show_Example_HoldsTheTaskAndTheRecordAsWritten', async () => {
      const sample = labelsSampleState().examples.find(
        (example) => example.id === 'ex-102',
      );

      const view = await cli().show(SETTLES, 'ex-102');

      expect(view.text).toBe(
        `TASK:\n${sample?.task}\n\nRECORD:\n${sample?.record}`,
      );
      expect(view.label).toMatchObject({ value: 'yes', stale: false });
    }, 30_000);

    // The sample before any write: ex-101 and ex-105 to label, ex-102 yes,
    // ex-103 a stale no, ex-104 dropped.
    const BEFORE = {
      pool: { test: 73, dev: 51 },
      labels: { test: { yes: 27, no: 27, na: 1 }, dev: NONE },
      stale: 1,
      dropped: 1,
    };

    // Each write runs in order through the cli; undo is `label … undo`.
    type Write =
      | [example: string, value: 'yes' | 'no' | 'na' | 'undo']
      | [example: string, drop: { reason: string | null }];

    async function runWrites(writes: readonly Write[]): Promise<void> {
      for (const [example, write] of writes) {
        if (typeof write === 'string') {
          await cli().label(SETTLES, example, write, '');
        } else {
          await cli().setDropped(example, write.reason);
        }
      }
    }

    it.each<{
      name: string;
      writes: Write[];
      example: string;
      criterion: typeof BEFORE;
      row: { label: string | null; stale: boolean; dropped: string | null };
    }>([
      {
        name: 'an answer counts and shows on its row',
        writes: [['ex-101', 'yes']],
        example: 'ex-101',
        criterion: {
          ...BEFORE,
          labels: { test: { yes: 28, no: 27, na: 1 }, dev: NONE },
        },
        row: { label: 'yes', stale: false, dropped: null },
      },
      {
        name: 'an undo of a first answer clears it',
        writes: [
          ['ex-101', 'no'],
          ['ex-101', 'undo'],
        ],
        example: 'ex-101',
        criterion: BEFORE,
        row: { label: null, stale: false, dropped: null },
      },
      {
        name: 'an undo restores the stale answer before it',
        writes: [
          ['ex-103', 'yes'],
          ['ex-103', 'undo'],
        ],
        example: 'ex-103',
        criterion: BEFORE,
        row: { label: 'no', stale: true, dropped: null },
      },
      {
        name: 'two undos of one example clear it',
        writes: [
          ['ex-101', 'yes'],
          ['ex-101', 'no'],
          ['ex-101', 'undo'],
          ['ex-101', 'undo'],
        ],
        example: 'ex-101',
        criterion: BEFORE,
        row: { label: null, stale: false, dropped: null },
      },
      {
        name: 'an answer to a stale example moves it from stale to the dev labels',
        writes: [['ex-103', 'na']],
        example: 'ex-103',
        criterion: {
          ...BEFORE,
          labels: { test: BEFORE.labels.test, dev: { yes: 0, no: 0, na: 1 } },
          stale: 0,
        },
        row: { label: 'na', stale: false, dropped: null },
      },
      {
        name: 'a drop leaves the pool',
        writes: [['ex-105', { reason: 'off topic' }]],
        example: 'ex-105',
        criterion: { ...BEFORE, pool: { test: 72, dev: 51 }, dropped: 2 },
        row: { label: null, stale: false, dropped: 'off topic' },
      },
      {
        name: 'an undrop returns to the pool',
        writes: [['ex-104', { reason: null }]],
        example: 'ex-104',
        criterion: { ...BEFORE, pool: { test: 73, dev: 52 }, dropped: 0 },
        row: { label: null, stale: false, dropped: null },
      },
    ])(
      '$name',
      async (row) => {
        await runWrites(row.writes);

        const { criteria } = await cli().criteria();
        const settles = criteria.find((each) => each.id === SETTLES);
        expect(settles).toMatchObject(row.criterion);
        expect((await settlesRows())[row.example]).toEqual(row.row);
      },
      30_000,
    );

    it.each<{ name: string; writes: Write[] }>([
      { name: 'an example never answered', writes: [] },
      {
        name: 'an answer already undone',
        writes: [
          ['ex-101', 'yes'],
          ['ex-101', 'undo'],
        ],
      },
    ])(
      'undo_NoAnswerLeft_Refuses: $name',
      async (row) => {
        await runWrites(row.writes);

        await expect(
          cli().label(SETTLES, 'ex-101', 'undo', ''),
        ).rejects.toBeInstanceOf(DocTrialRefusal);
      },
      30_000,
    );

    it('anyCommand_RefuseFlag_RejectsWithTheRefusalLine', async () => {
      writeFileSync(join(home, LABELS_FIXTURE_REFUSE), '');

      const refusal = await cli()
        .criteria()
        .then(
          () => null,
          (error: unknown) => error,
        );

      expect(refusal).toBeInstanceOf(DocTrialRefusal);
      expect((refusal as DocTrialRefusal).message).toBe(LABELS_FIXTURE_REFUSAL);
    }, 30_000);
  },
);
