import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type {
  FactoryContribution,
  FeatureKey,
} from '../../../contracts/contributions';
import type { Files, WatchOptions } from '../../../contracts/files';
import type { ProcessResult } from '../../../contracts/processes';
import { createMemoryFiles } from '../../../shared/memory-files';
import {
  deferred,
  fakeDependency,
  startMainPart,
} from '../../../shared/plugin-part-harness.test-support';
import {
  type ContributionsMainExports,
  contributionsMainKey,
  type FeatureReader,
  type Strategy,
} from '../../contributions/contract';
import {
  type ScheduledTaskView,
  type SchedulingState,
  schedulingStateSlot,
  type TaskSchedule,
} from '../../scheduling/contract';
import {
  FACTORY_REPORT_SCHEMA,
  type FactoryReport,
  factoryStateSlot,
} from '../contract';
import { factoryReader } from './factory-reader';
import { factoryMainPart, WATCH_DEBOUNCE_MS } from './start';

// The harness clock starts at 0: Thursday 1 January 1970, 00:00 UTC, in the week that began Monday 29 December 1969.
let savedZone: string | undefined;

beforeAll(() => {
  savedZone = process.env.TZ;
  process.env.TZ = 'UTC';
});

afterAll(() => {
  if (savedZone === undefined) {
    delete process.env.TZ;
  } else {
    process.env.TZ = savedZone;
  }
});

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const LEDGER = '/home/factories/retro/ledger';
const WATCH_FOLDER = '/home/factories/watch';

const settled = () => new Promise((settle) => setImmediate(settle));

type FactoryStrategy = Strategy<FactoryContribution>;

function factoryStrategy(id: string): FactoryStrategy {
  return {
    id,
    label: id,
    source: {
      pluginName: id,
      pluginKey: `${id}@market`,
      version: '1.0.0',
      root: `/plugins/${id}`,
      harnessId: 'claude',
    },
    value: {
      report: 'scripts/factory/report.py',
      apply: `/${id}:factory apply {decisions}`,
      folder: '~/Documents/ai',
    },
  };
}

const WIGLEY = factoryStrategy('wigley');
const ACME = factoryStrategy('acme');

const scriptOf = (strategy: FactoryStrategy) =>
  `${strategy.source.root}/${strategy.value.report}`;
const reportArgs = (strategy: FactoryStrategy) => [
  '-X',
  'utf8',
  scriptOf(strategy),
  'report',
];

function factoryReport(overrides: Partial<FactoryReport> = {}): FactoryReport {
  return {
    schema: FACTORY_REPORT_SCHEMA,
    generated: '1970-01-01T00:00:00Z',
    week_start: '1969-12-29',
    watch: [LEDGER],
    factories: [
      {
        name: 'retro',
        task: 'Retro weekly',
        kind: 'retro',
        report: null,
        runs: [],
        candidates: [],
      },
    ],
    blockers: [],
    ...overrides,
  };
}

const printed = (report: FactoryReport): ProcessResult => ({
  code: 0,
  stdout: JSON.stringify(report),
  stderr: '',
  timedOut: false,
});

function taskView(name: string, schedule: TaskSchedule): ScheduledTaskView {
  return {
    task: {
      id: 'a1b2c3d4',
      name,
      target: { projectDir: '/home/me/project' },
      profile: 'work',
      prompt: 'run the retro',
      schedule,
      controls: {},
      paused: false,
      attended: false,
      updatedAt: -30 * DAY,
    },
    nextRun: null,
    history: [],
  };
}

function schedulingState(tasks: ScheduledTaskView[]): SchedulingState {
  return {
    tasks,
    fileError: null,
    fires: true,
    loginStart: null,
    runRows: [],
    unviewedRows: [],
  };
}

// The part on the harness over memory files holding both strategies' scripts and the ledger folder, whose `watch`
// records each call's folder and options and counts each watch disposed, and over a contributions that serves
// `strategies` (by default the wigley strategy alone), holds each registered reader in `features` and tells
// `onChanged` listeners on `setStrategies`. A run of the wigley script answers `firstResult`, by default the report.
async function startPart(
  options: {
    strategies?: FactoryStrategy[];
    firstResult?: ProcessResult | Promise<ProcessResult>;
  } = {},
) {
  const memory = createMemoryFiles();
  await memory.write(scriptOf(WIGLEY), 'print()');
  await memory.write(scriptOf(ACME), 'print()');
  await memory.makeFolder(LEDGER);
  await memory.makeFolder(WATCH_FOLDER);
  const watchCalls: { folder: string; options: WatchOptions | undefined }[] =
    [];
  let disposedWatches = 0;
  const files: Files = {
    ...memory,
    watch(folder, onChange, watchOptions) {
      watchCalls.push({ folder, options: watchOptions });
      const watch = memory.watch(folder, onChange, watchOptions);
      return {
        dispose() {
          disposedWatches += 1;
          watch.dispose();
        },
      };
    },
  };
  const features = new Map<FeatureKey, FeatureReader<unknown>>();
  const strategyListeners = new Set<() => void>();
  let strategies = options.strategies ?? [WIGLEY];
  const harness = startMainPart(factoryMainPart, {
    settings: { strategy: '', layout: 'default' },
    services: { files },
    dependencies: [
      fakeDependency(
        contributionsMainKey,
        () =>
          ({
            registerFeature(key: FeatureKey, reader: FeatureReader<unknown>) {
              features.set(key, reader);
              return {
                dispose() {
                  features.delete(key);
                },
              };
            },
            strategies: () => strategies,
            onChanged(_key: FeatureKey, listener: () => void) {
              strategyListeners.add(listener);
              return {
                dispose() {
                  strategyListeners.delete(listener);
                },
              };
            },
            ready: Promise.resolve(),
          }) as unknown as ContributionsMainExports,
      ),
    ],
  });
  harness.processes.script(
    'python3',
    reportArgs(WIGLEY),
    options.firstResult ?? printed(factoryReport()),
  );
  await settled();
  return {
    harness,
    memory,
    features,
    watchCalls,
    disposedWatches: () => disposedWatches,
    state: () => harness.state.read(factoryStateSlot, 'test').get(),
    messages: () => harness.logs.map((line) => line.message),
    runs: () => harness.processes.runs,
    setStrategies(next: FactoryStrategy[]) {
      strategies = next;
      for (const listener of strategyListeners) {
        listener();
      }
    },
    refresh: () => harness.started().commands.refresh({ arg: undefined }),
  };
}

describe('factoryMainPart', () => {
  it('registers the factory reader and drops it on stop', async () => {
    const part = await startPart();
    expect(part.features.get('factory')).toBe(factoryReader);

    await part.harness.stop();

    expect(part.features.has('factory')).toBe(false);
  });

  it('shows unbound with the pick problem and runs nothing when no plugin binds Factory', async () => {
    const part = await startPart({ strategies: [] });

    expect(part.state()).toMatchObject({
      status: 'unbound',
      error: 'No installed plugin binds Factory.',
      report: null,
    });
    expect(part.runs()).toEqual([]);
    expect(part.watchCalls).toEqual([]);
  });

  it('shows loading for a pick until its first run ends, then ready with the report', async () => {
    const held = deferred<ProcessResult>();
    const part = await startPart({ firstResult: held.promise });

    expect(part.state()).toMatchObject({ status: 'loading', report: null });

    held.resolve(printed(factoryReport()));
    await settled();

    expect(part.state()).toMatchObject({
      status: 'ready',
      error: null,
      report: factoryReport(),
    });
    expect(part.runs()).toEqual([
      expect.objectContaining({
        command: 'python3',
        args: reportArgs(WIGLEY),
      }),
    ]);
  });

  it("keeps the last good report beside a failed run's error", async () => {
    const part = await startPart();
    part.harness.processes.script('python3', reportArgs(WIGLEY), {
      code: 2,
      stdout: '',
      stderr: 'doc-trial is not signed in\n',
      timedOut: false,
    });

    await part.refresh();
    await settled();

    expect(part.state()).toMatchObject({
      status: 'error',
      error: 'doc-trial is not signed in',
      report: factoryReport(),
    });
  });

  it('runs the report once 2 s after the last of a burst of writes under a watched folder', async () => {
    const part = await startPart();
    expect(part.runs()).toHaveLength(1);

    await part.memory.write(`${LEDGER}/measures.jsonl`, '1');
    part.harness.advance(500);
    await part.memory.write(`${LEDGER}/measures.jsonl`, '2');
    part.harness.advance(500);
    await part.memory.write(`${LEDGER}/ledger.json`, '3');
    part.harness.advance(WATCH_DEBOUNCE_MS - 1);
    await settled();
    expect(part.runs()).toHaveLength(1);

    part.harness.advance(1);
    await settled();
    expect(part.runs()).toHaveLength(2);
  });

  it("runs the report after a write to a candidate under a watched ledger's candidates folder", async () => {
    const part = await startPart();
    expect(part.watchCalls).toEqual([
      {
        folder: LEDGER,
        options: expect.objectContaining({ recursive: true }),
      },
    ]);

    await part.memory.write(`${LEDGER}/candidates/one-rule.json`, '{}');
    part.harness.advance(WATCH_DEBOUNCE_MS);
    await settled();

    expect(part.runs()).toHaveLength(2);
  });

  it('joins again on a scheduling change without running the report', async () => {
    const part = await startPart();
    expect(part.state()?.tasks).toEqual([]);

    part.harness.state
      .publish(schedulingStateSlot)
      .set(
        schedulingState([
          // Thursday 09:00: the first occurrence this week comes after the clock's now.
          taskView('Retro weekly', { kind: 'weekly', day: 4, time: '09:00' }),
        ]),
      );

    expect(part.state()?.tasks).toEqual([
      expect.objectContaining({
        name: 'Retro weekly',
        due: '1970-01-01T09:00:00.000Z',
        result: 'upcoming',
        factory: 'retro',
      }),
    ]);
    expect(part.runs()).toHaveLength(1);
  });

  it('makes exactly one more run after the one in flight however many refreshes come', async () => {
    const held = deferred<ProcessResult>();
    const part = await startPart({ firstResult: held.promise });

    await part.refresh();
    await part.refresh();
    expect(part.runs()).toHaveLength(1);

    part.harness.processes.script(
      'python3',
      reportArgs(WIGLEY),
      printed(factoryReport()),
    );
    held.resolve(printed(factoryReport()));
    await settled();

    expect(part.runs()).toHaveLength(2);
    expect(part.state()?.status).toBe('ready');
  });

  it("drops the old pick's run and shows loading for the new pick", async () => {
    const wigleyRun = deferred<ProcessResult>();
    const part = await startPart({ firstResult: wigleyRun.promise });
    const acmeRun = deferred<ProcessResult>();
    part.harness.processes.script(
      'python3',
      reportArgs(ACME),
      acmeRun.promise,
    );

    part.setStrategies([ACME]);
    wigleyRun.resolve(printed(factoryReport()));
    await settled();

    expect(part.state()).toMatchObject({ status: 'loading', report: null });

    const acmeReport = factoryReport({ watch: [WATCH_FOLDER] });
    acmeRun.resolve(printed(acmeReport));
    await settled();

    expect(part.state()).toMatchObject({ status: 'ready', report: acmeReport });
    expect(part.watchCalls.map(({ folder }) => folder)).toEqual([
      WATCH_FOLDER,
    ]);
  });

  it('skips a missing watch path and logs it once for the report', async () => {
    const missing = '/home/factories/gone';
    const part = await startPart({
      firstResult: printed(factoryReport({ watch: [LEDGER, missing] })),
    });

    expect(part.watchCalls.map(({ folder }) => folder)).toEqual([LEDGER]);
    expect(
      part
        .messages()
        .filter((message) => message === `not watched (missing): ${missing}`),
    ).toHaveLength(1);
  });

  it('keeps the watch set while the folder list is unchanged and replaces it when it changes', async () => {
    const part = await startPart();

    await part.refresh();
    await settled();
    expect(part.watchCalls).toHaveLength(1);
    expect(part.disposedWatches()).toBe(0);

    part.harness.processes.script(
      'python3',
      reportArgs(WIGLEY),
      printed(factoryReport({ watch: [WATCH_FOLDER, LEDGER] })),
    );
    await part.refresh();
    await settled();

    expect(part.disposedWatches()).toBe(1);
    expect(part.watchCalls.map(({ folder }) => folder)).toEqual([
      LEDGER,
      LEDGER,
      WATCH_FOLDER,
    ]);
  });

  it('runs the report once and watches again when a watch fails', async () => {
    const part = await startPart();
    const [{ options }] = part.watchCalls;

    options?.onError?.(new Error('watcher closed'));
    await settled();

    expect(part.messages()).toContain(`watch failed: ${LEDGER}`);
    expect(part.runs()).toHaveLength(2);
    expect(part.watchCalls.map(({ folder }) => folder)).toEqual([
      LEDGER,
      LEDGER,
    ]);
  });

  it('runs the report at the midnight a new week starts, and not at a midnight inside the week', async () => {
    const part = await startPart();

    part.harness.advance(DAY);
    await settled();
    expect(part.runs()).toHaveLength(1);

    part.harness.advance(3 * DAY - 1);
    await settled();
    expect(part.runs()).toHaveLength(1);

    part.harness.advance(1);
    await settled();
    expect(part.runs()).toHaveLength(2);
    expect(part.state()?.week.start).toBe('1970-01-05');
  });

  it('arms the join timer again after each join', async () => {
    const part = await startPart();
    part.harness.state
      .publish(schedulingStateSlot)
      .set(schedulingState([taskView('Hourly', { kind: 'hourly', minute: 0 })]));
    const row = () => part.state()?.tasks[0];
    expect(row()).toMatchObject({
      due: '1970-01-01T00:00:00.000Z',
      result: 'upcoming',
    });

    part.harness.advance(15 * MINUTE);
    expect(row()).toMatchObject({
      due: '1970-01-01T00:00:00.000Z',
      result: 'missed',
    });

    part.harness.advance(45 * MINUTE);
    expect(row()).toMatchObject({
      due: '1970-01-01T01:00:00.000Z',
      result: 'upcoming',
    });
  });
});
