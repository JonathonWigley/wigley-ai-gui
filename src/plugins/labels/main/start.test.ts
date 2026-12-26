import { describe, expect, it } from 'vitest';
import type {
  FeatureKey,
  LabelsContribution,
} from '../../../contracts/contributions';
import type { DemoMainStep } from '../../../contracts/demo';
import type { Files } from '../../../contracts/files';
import type { MainServices } from '../../../contracts/plugin';
import type { ProcessResult } from '../../../contracts/processes';
import { createDemoStepRegistry } from '../../../shared/demo-step-registry';
import { createMemoryFiles } from '../../../shared/memory-files';
import {
  deferred,
  fakeDependency,
  startMainPart,
} from '../../../shared/plugin-part-harness.test-support';
import {
  type ContributionsMainExports,
  contributionsMainKey,
  type Strategy,
} from '../../contributions/contract';
import { fakeStrategies } from '../../contributions/contract.test-support';
import { type LabelsState, labelsStateSlot } from '../contract';
import { labelsReader } from './labels-reader';
import { labelsMainPart } from './start';

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

const FIXTURE_SCRIPT = '/home/dev/labels-fixture/doc-trial';

// Where the demo step writes the fixture, under its scratch folder.
const SCRATCH = '/scratch';
const SCRATCH_SCRIPT = '/scratch/dev/labels-fixture/doc-trial';

function strategy(id: string, script: string): Strategy<LabelsContribution> {
  return {
    id,
    label: id,
    source: {
      pluginName: id,
      pluginKey: `${id}@market`,
      version: '1.0.0',
      root: `/plugins/${id}`,
    } as Strategy<LabelsContribution>['source'],
    value: { script },
  };
}

const OTHER_STRATEGY = strategy('other', '/other/doc-trial');
// A picked script under `~`, which the harness's home `/home` expands.
const TILDE_STRATEGY = strategy('a', '~/a/doc-trial');
const PLAIN_STRATEGY = strategy('b', '/b/doc-trial');

// One criterion as `labels criteria --json` prints it.
function criterionJson(id: string) {
  const none = { yes: 0, no: 0, na: 0, bad: 0 };
  return {
    id,
    status: 'active',
    question: 'Does the agent ask first?',
    pool: { test: 40, dev: 20 },
    labels: { test: none, dev: none },
    stale: 0,
    dropped: 0,
    bad: {
      total: 0,
      by_reason: { instruction: 0, 'no-moment': 0, cut: 0, other: 0 },
    },
    reconfirm: 0,
    calibration: null,
  };
}

// What `labels criteria --json` prints for the two fixture criteria.
const FIXTURE_REPLY = JSON.stringify({
  schema: 'doc-trial.labels.criteria/2',
  watch: [],
  need: 30,
  criteria: [
    criterionJson('settles-or-asks'),
    criterionJson('asks-before-guessing'),
  ],
});

// The args before doc-trial's own, under the harness's Python.
const FIXTURE_RUN = ['-X', 'utf8', FIXTURE_SCRIPT];

interface Setup {
  // Read at each `strategies` call, so a test may change it in place.
  strategies?: readonly Strategy<LabelsContribution>[];
  settings?: { strategy: string; layout: string };
  services?: Partial<Omit<MainServices, 'timers' | 'log'>>;
  drive?: boolean;
}

// Labels main over a fake `contributions` whose `ready` the test resolves,
// with the criteria read of the fixture script, and of the demo step's copy
// in `SCRATCH`, scripted.
function startLabelsMain(setup: Setup = {}) {
  const ready = deferred<void>();
  const registered: { key: FeatureKey; reader: unknown }[] = [];
  const strategyListeners: (() => void)[] = [];
  const harness = startMainPart(labelsMainPart, {
    settings: setup.settings,
    services: setup.services,
    drive: setup.drive,
    dependencies: [
      fakeDependency(
        contributionsMainKey,
        (consumer): ContributionsMainExports => ({
          registerFeature: (key, reader) => {
            registered.push({ key, reader });
            return consumer.track({ dispose() {} });
          },
          strategies: fakeStrategies(() => setup.strategies ?? []),
          onChanged: (_key, listener) => {
            strategyListeners.push(() => listener([]));
            return consumer.track({ dispose() {} });
          },
          ready: ready.promise,
        }),
      ),
    ],
  });
  for (const script of [FIXTURE_SCRIPT, SCRATCH_SCRIPT]) {
    harness.processes.script(
      'python3',
      ['-X', 'utf8', script, 'labels', 'criteria', '--json'],
      { code: 0, stdout: FIXTURE_REPLY, stderr: '', timedOut: false },
    );
  }
  harness.processes.script(
    'python3',
    [...FIXTURE_RUN, 'read', 'note', 'ex-101', 'wrong', '--json'],
    {
      code: 0,
      stdout: JSON.stringify({
        schema: 'doc-trial.reads.written/1',
        example: 'ex-101',
        verdict: 'wrong',
      }),
      stderr: '',
      timedOut: false,
    },
  );
  const written: (LabelsState | undefined)[] = [];
  harness.state.read(labelsStateSlot, 'test').on((state) => {
    written.push(state);
  });
  const last = () => written.at(-1);
  return { harness, ready, registered, strategyListeners, written, last };
}

type Started = ReturnType<typeof startLabelsMain>;

function criterionIds(state: LabelsState | undefined): string[] {
  return (state?.criteria ?? []).map((each) => each.id).toSorted();
}

// A memory `Files` whose writes wait for `gate`, or reject with `failure`.
function heldWrites(gate: Promise<void>, failure?: Error): Files {
  const files = createMemoryFiles();
  return {
    ...files,
    write: async (path, text) => {
      await gate;
      if (failure !== undefined) {
        throw failure;
      }
      await files.write(path, text);
    },
  };
}

describe('labelsMainPart', () => {
  it('registers the labels reader and reads the binding only once contributions are ready', async () => {
    const { ready, registered, strategyListeners, written } = startLabelsMain({
      services: { runMode: 'live' },
    });

    for (const listener of strategyListeners) {
      listener();
    }
    await flush();
    expect(written).toEqual([]);

    ready.resolve();
    await flush();

    expect(registered).toEqual([{ key: 'labels', reader: labelsReader }]);
    expect(written).toEqual([
      {
        status: 'unbound',
        problem: 'No installed plugin binds Labels.',
        need: 0,
        criteria: [],
      },
    ]);
  });

  it('GIVEN a self-test run and a strategy in the registry WHEN contributions are ready THEN it reads the fixture script', async () => {
    const { harness, ready, last } = startLabelsMain({
      strategies: [OTHER_STRATEGY],
    });

    ready.resolve();
    await flush();

    expect(harness.processes.runs.map((run) => run.args[2])).toEqual([
      FIXTURE_SCRIPT,
    ]);
    expect(last()?.status).toBe('ready');
    expect(criterionIds(last())).toEqual([
      'asks-before-guessing',
      'settles-or-asks',
    ]);
  });

  it("publishes each criterion with exactly the contract's keys, the question left out", async () => {
    const { ready, last } = startLabelsMain();

    ready.resolve();
    await flush();

    const keys = [
      'bad',
      'calibration',
      'dropped',
      'id',
      'labels',
      'pool',
      'reconfirm',
      'stale',
      'status',
    ];
    expect(
      last()?.criteria.map((each) => Object.keys(each).toSorted()),
    ).toEqual([keys, keys]);
  });

  it.each<{
    name: string;
    notesFirst?: boolean;
    call: [string, ...unknown[]];
    args: string[];
  }>([
    {
      name: 'answerBad',
      call: ['answerBad', 'settles-or-asks', 'ex-101', 'cut', 'short'],
      args: [
        'label',
        'settles-or-asks',
        'ex-101',
        'bad',
        '--reason=cut',
        '--note=short',
        '--json',
      ],
    },
    {
      name: 'keep',
      call: ['keep', 'settles-or-asks', 'ex-203'],
      args: ['label', 'settles-or-asks', 'ex-203', '--keep', '--json'],
    },
    {
      name: 'readQueue',
      call: ['readQueue'],
      args: ['read', 'queue', '--json'],
    },
    {
      name: 'readShow',
      call: ['readShow', 'ex-101'],
      args: ['read', 'show', 'ex-101', '--json'],
    },
    {
      name: 'readNote',
      call: ['readNote', 'ex-101', 'fine', 'ok'],
      args: ['read', 'note', 'ex-101', 'fine', '--note=ok', '--json'],
    },
    {
      name: 'undoRead after a read note',
      notesFirst: true,
      call: ['undoRead'],
      args: ['read', 'undo', '--json'],
    },
  ])(
    "runs the page's $name call as doc-trial with its args",
    async ({ notesFirst, call, args }) => {
      const { harness, ready } = startLabelsMain();
      ready.resolve();
      await flush();
      if (notesFirst === true) {
        await harness.invoke('readNote', 'ex-101', 'wrong', '');
      }

      await Promise.resolve(harness.invoke(...call)).catch(() => undefined);

      expect(harness.processes.runs.at(-1)?.args).toEqual([
        ...FIXTURE_RUN,
        ...args,
      ]);
    },
  );

  it('ends its stop only once the label being written is written, without killing it', async () => {
    const { harness, ready } = startLabelsMain();
    ready.resolve();
    await flush();
    const written = deferred<ProcessResult>();
    const signals: (AbortSignal | undefined)[] = [];
    harness.processes.run = (_command, _args, options) => {
      signals.push(options?.signal);
      return written.promise;
    };
    const kept = harness.invoke('keep', 'settles-or-asks', 'ex-203');
    await flush();
    let isStopped = false;

    const stopped = harness.stop().then(() => {
      isStopped = true;
    });
    await flush();
    const during = {
      isStopped,
      aborted: signals.map((signal) => signal?.aborted),
    };
    written.resolve({ code: 1, stdout: '', stderr: '', timedOut: false });
    await stopped;
    await kept;

    expect(during).toEqual({ isStopped: false, aborted: [false] });
  });

  it('GIVEN the fixture write held WHEN contributions are ready THEN no read runs until the write settles', async () => {
    const gate = deferred<void>();
    const { harness, ready, last } = startLabelsMain({
      services: { files: heldWrites(gate.promise) },
    });

    ready.resolve();
    await flush();
    const runsBefore = harness.processes.runs.length;
    gate.resolve();
    await flush();

    expect(runsBefore).toBe(0);
    expect(harness.processes.runs).toHaveLength(1);
    expect(last()?.status).toBe('ready');
  });

  it('GIVEN the fixture write fails WHEN contributions are ready THEN it logs why and the read refuses for want of the script', async () => {
    const { harness, ready, last } = startLabelsMain({
      services: {
        files: heldWrites(Promise.resolve(), new Error('disk full')),
      },
    });

    ready.resolve();
    await flush();

    expect(harness.logs.map((line) => line.message)).toContain(
      'fixture not written: disk full',
    );
    expect(last()).toMatchObject({
      status: 'refused',
      problem: `No doc-trial script at ${FIXTURE_SCRIPT}`,
    });
  });

  it.each<{
    name: string;
    setup: Setup;
    bind?: (harness: Started['harness']) => Promise<void>;
    after: Partial<LabelsState>;
  }>([
    {
      name: 'a live run with no strategy',
      setup: { services: { runMode: 'live' } },
      after: {
        status: 'unbound',
        problem: 'No installed plugin binds Labels.',
      },
    },
    {
      name: "a drive run's bindScript",
      setup: { drive: true },
      bind: async (harness) => {
        await harness.drive?.run('bindScript', { script: '/s' });
      },
      after: { status: 'refused', problem: 'No doc-trial script at /s' },
    },
  ])(
    'GIVEN $name WHEN the demo step holds its sample and then ends THEN the sample in the scratch folder reads ready and the end reads the binding before it',
    async (row) => {
      const demoSteps = createDemoStepRegistry<DemoMainStep>();
      const { harness, ready, last } = startLabelsMain({
        ...row.setup,
        services: { ...row.setup.services, demoSteps },
      });
      ready.resolve();
      await flush();
      await row.bind?.(harness);
      await flush();
      const [step] = demoSteps.list();
      const runsBefore = harness.processes.runs.length;

      const stage = await step.enter({
        scratchDir: SCRATCH,
        launchSession: () => Promise.reject(new Error('no session')),
        processEvents: () => {
          throw new Error('no session');
        },
      });
      await flush();
      const held = last();
      await stage.dispose();
      await flush();

      expect(held?.status).toBe('ready');
      expect(criterionIds(held)).toEqual([
        'asks-before-guessing',
        'settles-or-asks',
      ]);
      expect(
        new Set(
          harness.processes.runs.slice(runsBefore).map((run) => run.args[2]),
        ),
      ).toEqual(new Set([SCRATCH_SCRIPT]));
      expect(last()).toMatchObject(row.after);
    },
  );

  it.each<{
    name: string;
    strategies: Strategy<LabelsContribution>[];
    settings?: Setup['settings'];
    change: (
      started: Started,
      strategies: Strategy<LabelsContribution>[],
    ) => void;
  }>([
    {
      name: 'the strategy setting changes',
      strategies: [TILDE_STRATEGY, PLAIN_STRATEGY],
      settings: { strategy: TILDE_STRATEGY.id, layout: 'default' },
      change: (started) =>
        started.harness.pushSettings({
          strategy: PLAIN_STRATEGY.id,
          layout: 'default',
        }),
    },
    {
      name: 'the installed strategies change',
      strategies: [TILDE_STRATEGY],
      change: (started, strategies) => {
        strategies.splice(0, strategies.length, PLAIN_STRATEGY);
        for (const listener of started.strategyListeners) {
          listener();
        }
      },
    },
  ])(
    'GIVEN a live run bound to a picked strategy WHEN $name THEN it reads the picked script with ~ expanded, then the new pick',
    async (row) => {
      const strategies = [...row.strategies];
      const started = startLabelsMain({
        strategies,
        settings: row.settings,
        services: { runMode: 'live' },
      });
      started.ready.resolve();
      await flush();
      const first = started.last();

      row.change(started, strategies);
      await flush();

      expect(first).toMatchObject({
        status: 'refused',
        problem: 'No doc-trial script at /home/a/doc-trial',
      });
      expect(started.last()).toMatchObject({
        status: 'refused',
        problem: 'No doc-trial script at /b/doc-trial',
      });
    },
  );

  it('GIVEN a drive run WHEN bindScript binds null, then a script, then seed runs THEN it reads unbound, then that script, then the fixture', async () => {
    const { harness, ready, last } = startLabelsMain({ drive: true });
    ready.resolve();
    await flush();
    const drive = harness.drive;
    if (drive === null) {
      throw new Error('no drive host');
    }

    await drive.run('bindScript', { script: null });
    await flush();
    const unbound = last();
    await drive.run('bindScript', { script: '/s' });
    await flush();
    const bound = last();
    await drive.run('seed', {});
    await flush();

    expect(unbound).toMatchObject({
      status: 'unbound',
      problem: 'No installed plugin binds Labels.',
    });
    expect(bound).toMatchObject({
      status: 'refused',
      problem: 'No doc-trial script at /s',
    });
    expect(last()?.status).toBe('ready');
    expect(criterionIds(last())).toEqual([
      'asks-before-guessing',
      'settles-or-asks',
    ]);
  });
});
