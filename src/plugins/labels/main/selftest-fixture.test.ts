import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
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
import type {
  AnswerValue,
  BadReason,
  LabelsCriterion,
  ReadVerdict,
} from '../contract';
import {
  type DocTrialCli,
  DocTrialRefusal,
  docTrialCli,
} from './doc-trial-cli';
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
const NONE = { yes: 0, no: 0, na: 0, bad: 0 };
const NO_BAD = {
  total: 0,
  byReason: { instruction: 0, 'no-moment': 0, cut: 0, other: 0 },
};
// An example row with no current label, as `examples` lists it.
const UNLABELLED = {
  label: null,
  stale: false,
  reconfirm: false,
  dropped: null,
};

const SAMPLE = labelsSampleState();
const sampleOf = (id: string) =>
  SAMPLE.examples.find((example) => example.id === id);

// One write through the cli, in order; its outcome is what the cli resolves.
type Write = (cli: DocTrialCli) => Promise<unknown>;

const answer =
  (example: string, value: AnswerValue): Write =>
  (cli) =>
    cli.label(SETTLES, example, { kind: 'answer', value, note: '' });
const badAnswer =
  (example: string, reason: BadReason): Write =>
  (cli) =>
    cli.label(SETTLES, example, { kind: 'bad', reason, note: '' });
const keep =
  (criterion: string, example: string): Write =>
  (cli) =>
    cli.label(criterion, example, { kind: 'keep' });
const undo =
  (example: string, criterion = SETTLES): Write =>
  (cli) =>
    cli.label(criterion, example, { kind: 'undo' });
const drop =
  (example: string, reason: string | null): Write =>
  (cli) =>
    cli.setDropped(example, reason);
const readNote =
  (example: string, verdict: ReadVerdict): Write =>
  (cli) =>
    cli.readNote(example, verdict, '');
const readUndo: Write = (cli) => cli.readUndo();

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

    async function runWrites(writes: readonly Write[]): Promise<unknown[]> {
      const outcomes: unknown[] = [];
      for (const write of writes) {
        outcomes.push(await write(cli()));
      }
      return outcomes;
    }

    // A criterion's examples by id: label, stale, re-confirm and dropped.
    async function rowsOf(criterion: string) {
      const rows = await cli().examples(criterion);
      return Object.fromEntries(
        rows.map((row) => [
          row.id,
          {
            label: row.label,
            stale: row.stale,
            reconfirm: row.reconfirm,
            dropped: row.dropped,
          },
        ]),
      );
    }

    // The sample before any write. settles-or-asks: ex-101 and ex-105 to
    // label, ex-102 yes, ex-103 a stale no, ex-104 dropped.
    // asks-before-guessing: ex-201 and ex-202 to label, ex-203 a yes to
    // re-confirm, ex-204 bad for want of a moment.
    const BEFORE: Partial<LabelsCriterion> = {
      pool: { test: 73, dev: 51 },
      labels: { test: { yes: 27, no: 27, na: 1, bad: 0 }, dev: NONE },
      stale: 1,
      dropped: 1,
      bad: NO_BAD,
      reconfirm: 0,
    };
    const ASKS_BEFORE: Partial<LabelsCriterion> = {
      pool: { test: 43, dev: 21 },
      labels: { test: { ...NONE, yes: 2 }, dev: { ...NONE, bad: 1 } },
      stale: 0,
      dropped: 0,
      bad: { total: 1, byReason: { ...NO_BAD.byReason, 'no-moment': 1 } },
      reconfirm: 1,
    };

    it('criteria_FirstState_CountsTheBaseAndTheSampleExamples', async () => {
      const reply = await cli().criteria();

      expect(reply.watch).toEqual([join(home, LABELS_FIXTURE_DIR, 'suite')]);
      expect(reply.need).toBe(30);
      expect(
        [...reply.criteria].sort((a, b) => (a.id < b.id ? -1 : 1)),
      ).toEqual([
        { id: ASKS, status: 'active', ...ASKS_BEFORE, calibration: null },
        { id: SETTLES, status: 'active', ...BEFORE, calibration: null },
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
      expect(await rowsOf(SETTLES)).toEqual({
        'ex-101': UNLABELLED,
        'ex-102': { ...UNLABELLED, label: 'yes' },
        'ex-103': { ...UNLABELLED, label: 'no', stale: true },
        'ex-104': { ...UNLABELLED, dropped: 'duplicate of ex-101' },
        'ex-105': UNLABELLED,
      });
    }, 30_000);

    it('examples_AsksBeforeGuessing_ListsRowsInIdOrderWithTheirFlags', async () => {
      const rows = await cli().examples(ASKS);

      expect(
        rows.map(({ id, label, staleReason, reconfirm, flags, task }) => ({
          id,
          label,
          staleReason,
          reconfirm,
          flags,
          task,
        })),
      ).toEqual([
        {
          id: 'ex-201',
          label: null,
          staleReason: null,
          reconfirm: false,
          flags: { noMoment: false, override: false },
          task: sampleOf('ex-201')?.task,
        },
        {
          id: 'ex-202',
          label: null,
          staleReason: null,
          reconfirm: false,
          flags: { noMoment: false, override: true },
          task: sampleOf('ex-202')?.task.split('\n')[0],
        },
        {
          id: 'ex-203',
          label: 'yes',
          staleReason: null,
          reconfirm: true,
          flags: { noMoment: false, override: false },
          task: sampleOf('ex-203')?.task,
        },
        {
          id: 'ex-204',
          label: 'bad',
          staleReason: null,
          reconfirm: false,
          flags: { noMoment: true, override: false },
          task: sampleOf('ex-204')?.task,
        },
      ]);
    }, 30_000);

    it('show_Example_HoldsItsEvidenceAndItsJudgeText', async () => {
      const view = await cli().show(SETTLES, 'ex-101');

      expect(
        view.evidence.map(({ kind, judged, focus, task }) => [
          kind,
          judged,
          focus,
          task,
        ]),
      ).toEqual([
        ['user', true, false, true],
        ['call', true, false, false],
        ['call', true, false, false],
        ['question', true, true, false],
        ['message', true, false, false],
        ['call', true, false, false],
        ['call', true, false, false],
        ['call', true, true, false],
        ['final', true, true, false],
      ]);
      expect(view.evidence[5].call?.edit?.old).toBeNull();
      expect(view.evidence[3].form).toMatchObject({
        items: [
          { kind: 'question', recommendAction: null },
          {
            kind: 'question',
            recommendAction: 'follow_up',
            actionReasons: { follow_up: expect.any(String) },
            choices: [
              { action: 'fix_now', reason: null },
              { action: 'follow_up', reason: expect.any(String) },
            ],
          },
          { kind: 'notice', context: expect.any(String) },
        ],
      });
      expect(view.example.task).toBe(sampleOf('ex-101')?.task);
      expect(view.textSha).toBe(
        createHash('sha256').update(view.text).digest('hex'),
      );
      expect(view.label).toBeNull();
    }, 30_000);

    it.each([
      {
        name: 'an override quote',
        criterion: ASKS,
        example: 'ex-202',
        view: {
          criterion: { previousBody: null },
          flags: { noMoment: false, override: sampleOf('ex-202')?.override },
          label: null,
        },
      },
      {
        name: 'a label to re-confirm',
        criterion: ASKS,
        example: 'ex-203',
        view: {
          criterion: {
            previousBody: sampleOf('ex-203')?.rows[0].previous_body,
          },
          flags: { noMoment: false, override: null },
          label: {
            value: 'yes',
            reason: null,
            stale: false,
            staleReason: null,
            reconfirm: true,
          },
        },
      },
      {
        name: 'a bad label with no moment',
        criterion: ASKS,
        example: 'ex-204',
        view: {
          criterion: { previousBody: null },
          flags: { noMoment: true, override: null },
          label: {
            value: 'bad',
            reason: 'no-moment',
            stale: false,
            staleReason: null,
            reconfirm: false,
          },
        },
      },
      {
        name: 'an evidence-stale label',
        criterion: SETTLES,
        example: 'ex-103',
        view: {
          criterion: { previousBody: null },
          flags: { noMoment: false, override: null },
          label: {
            value: 'no',
            stale: true,
            staleReason: 'evidence',
            reconfirm: false,
          },
        },
      },
      {
        name: 'no flag and no label',
        criterion: ASKS,
        example: 'ex-201',
        view: {
          criterion: { previousBody: null },
          flags: { noMoment: false, override: null },
          label: null,
        },
      },
    ])(
      'show_FlaggedExample_CarriesItsFlagsAndLabel: $name',
      async ({ criterion, example, view }) => {
        expect(await cli().show(criterion, example)).toMatchObject(view);
      },
      30_000,
    );

    it.each<{
      name: string;
      writes: Write[];
      criterion: string;
      example: string;
      counts: Partial<LabelsCriterion>;
      row: {
        label: string | null;
        stale: boolean;
        reconfirm: boolean;
        dropped: string | null;
      };
    }>([
      {
        name: 'an answer counts and shows on its row',
        writes: [answer('ex-101', 'yes')],
        criterion: SETTLES,
        example: 'ex-101',
        counts: {
          ...BEFORE,
          labels: { test: { yes: 28, no: 27, na: 1, bad: 0 }, dev: NONE },
        },
        row: { ...UNLABELLED, label: 'yes' },
      },
      {
        name: 'an undo of a first answer clears it',
        writes: [answer('ex-101', 'no'), undo('ex-101')],
        criterion: SETTLES,
        example: 'ex-101',
        counts: BEFORE,
        row: UNLABELLED,
      },
      {
        name: 'an undo restores the stale answer before it',
        writes: [answer('ex-103', 'yes'), undo('ex-103')],
        criterion: SETTLES,
        example: 'ex-103',
        counts: BEFORE,
        row: { ...UNLABELLED, label: 'no', stale: true },
      },
      {
        name: 'two undos of one example clear it',
        writes: [
          answer('ex-101', 'yes'),
          answer('ex-101', 'no'),
          undo('ex-101'),
          undo('ex-101'),
        ],
        criterion: SETTLES,
        example: 'ex-101',
        counts: BEFORE,
        row: UNLABELLED,
      },
      {
        name: 'an answer to a stale example moves it from stale to the dev labels',
        writes: [answer('ex-103', 'na')],
        criterion: SETTLES,
        example: 'ex-103',
        counts: {
          ...BEFORE,
          labels: {
            test: { yes: 27, no: 27, na: 1, bad: 0 },
            dev: { ...NONE, na: 1 },
          },
          stale: 0,
        },
        row: { ...UNLABELLED, label: 'na' },
      },
      {
        name: 'a bad answer counts in its split and in bad by its reason',
        writes: [badAnswer('ex-101', 'cut')],
        criterion: SETTLES,
        example: 'ex-101',
        counts: {
          ...BEFORE,
          labels: { test: { yes: 27, no: 27, na: 1, bad: 1 }, dev: NONE },
          bad: { total: 1, byReason: { ...NO_BAD.byReason, cut: 1 } },
        },
        row: { ...UNLABELLED, label: 'bad' },
      },
      {
        name: 'an undo of a bad answer clears it from bad',
        writes: [badAnswer('ex-105', 'other'), undo('ex-105')],
        criterion: SETTLES,
        example: 'ex-105',
        counts: BEFORE,
        row: UNLABELLED,
      },
      {
        name: 'a keep of a label to re-confirm makes it current',
        writes: [keep(ASKS, 'ex-203')],
        criterion: ASKS,
        example: 'ex-203',
        counts: {
          ...ASKS_BEFORE,
          labels: { test: { ...NONE, yes: 3 }, dev: { ...NONE, bad: 1 } },
          reconfirm: 0,
        },
        row: { ...UNLABELLED, label: 'yes' },
      },
      {
        name: 'an undo of a keep puts the re-confirm back',
        writes: [keep(ASKS, 'ex-203'), undo('ex-203', ASKS)],
        criterion: ASKS,
        example: 'ex-203',
        counts: ASKS_BEFORE,
        row: { ...UNLABELLED, label: 'yes', reconfirm: true },
      },
      {
        name: 'a drop leaves the pool',
        writes: [drop('ex-105', 'off topic')],
        criterion: SETTLES,
        example: 'ex-105',
        counts: { ...BEFORE, pool: { test: 72, dev: 51 }, dropped: 2 },
        row: { ...UNLABELLED, dropped: 'off topic' },
      },
      {
        name: 'an undrop returns to the pool',
        writes: [drop('ex-104', null)],
        criterion: SETTLES,
        example: 'ex-104',
        counts: { ...BEFORE, pool: { test: 73, dev: 52 }, dropped: 0 },
        row: UNLABELLED,
      },
    ])(
      '$name',
      async (row) => {
        await runWrites(row.writes);

        const { criteria } = await cli().criteria();
        const counted = criteria.find((each) => each.id === row.criterion);
        expect(counted).toMatchObject(row.counts);
        expect((await rowsOf(row.criterion))[row.example]).toEqual(row.row);
      },
      30_000,
    );

    it.each<{ name: string; writes: Write[]; refused: Write }>([
      {
        name: 'an undo of an example never answered',
        writes: [],
        refused: undo('ex-101'),
      },
      {
        name: 'an undo of an answer already undone',
        writes: [answer('ex-101', 'yes'), undo('ex-101')],
        refused: undo('ex-101'),
      },
      {
        name: 'a keep of an example with no label',
        writes: [],
        refused: keep(ASKS, 'ex-201'),
      },
      {
        name: 'a keep of a current label',
        writes: [],
        refused: keep(SETTLES, 'ex-102'),
      },
      {
        name: 'a keep of an evidence-stale label',
        writes: [],
        refused: keep(SETTLES, 'ex-103'),
      },
      {
        name: 'an answer on a dropped example',
        writes: [],
        refused: answer('ex-104', 'yes'),
      },
      {
        name: 'a bad label on a dropped example',
        writes: [],
        refused: badAnswer('ex-104', 'cut'),
      },
      {
        name: 'an undrop of an example not dropped',
        writes: [],
        refused: drop('ex-101', null),
      },
    ])(
      'write_NothingToActOn_Refuses: $name',
      async (row) => {
        await runWrites(row.writes);

        await expect(row.refused(cli())).rejects.toBeInstanceOf(
          DocTrialRefusal,
        );
      },
      30_000,
    );

    it('readQueue_FirstState_ListsEveryExampleNotDroppedById', async () => {
      const queue = await cli().readQueue();

      expect(queue).toEqual({
        target: 40,
        read: 1,
        kinds: {
          count: 2,
          groupedAt: SAMPLE.reads.kinds.grouped_at,
          addedInLast10: 1,
        },
        examples: [
          'ex-101',
          'ex-102',
          'ex-103',
          'ex-105',
          'ex-201',
          'ex-202',
          'ex-203',
          'ex-204',
        ].map((id) => ({
          id,
          private: sampleOf(id)?.private,
          task: sampleOf(id)?.task.split('\n')[0],
          read:
            id === 'ex-102'
              ? { verdict: 'fine', at: SAMPLE.reads.notes[0].at }
              : null,
        })),
      });
    }, 30_000);

    it.each<{
      name: string;
      writes: Write[];
      outcomes: unknown[];
      read: number;
      ex201: ReadVerdict | null;
    }>([
      {
        name: 'a read note shows in the queue',
        writes: [readNote('ex-201', 'wrong')],
        outcomes: [undefined],
        read: 2,
        ex201: 'wrong',
      },
      {
        name: 'a read undo steps back the newest note',
        writes: [readNote('ex-201', 'wrong'), readUndo],
        outcomes: [undefined, 'ex-201'],
        read: 1,
        ex201: null,
      },
      {
        name: 'a read undo with no note left answers null',
        writes: [readUndo, readUndo],
        outcomes: ['ex-102', null],
        read: 0,
        ex201: null,
      },
    ])(
      'readWrite: $name',
      async (row) => {
        const outcomes = await runWrites(row.writes);

        const queue = await cli().readQueue();
        const { criteria } = await cli().criteria();
        expect(outcomes).toEqual(row.outcomes);
        expect(queue.read).toBe(row.read);
        expect(
          queue.examples.find(({ id }) => id === 'ex-201')?.read?.verdict ??
            null,
        ).toBe(row.ex201);
        expect(criteria.find((each) => each.id === SETTLES)).toMatchObject(
          BEFORE,
        );
        expect(criteria.find((each) => each.id === ASKS)).toMatchObject(
          ASKS_BEFORE,
        );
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
