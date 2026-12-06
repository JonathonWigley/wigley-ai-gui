import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CommandOutcome } from '../../../contracts/commands';
import type {
  FactoryContribution,
  FeatureKey,
} from '../../../contracts/contributions';
import {
  coreModeSlot,
  coreWindowFocusedSlot,
} from '../../../contracts/core-state';
import type { DemoMainStep } from '../../../contracts/demo';
import type { Files, WatchOptions } from '../../../contracts/files';
import type { ProcessResult } from '../../../contracts/processes';
import { createDemoStepRegistry } from '../../../shared/demo-step-registry';
import { createMemoryFiles } from '../../../shared/memory-files';
import type { SlotWriter } from '../../../contracts/state';
import { posixPaths } from '../../../shared/paths/posix-paths';
import {
  deferred,
  fakeDependency,
  startMainPart,
} from '../../../shared/plugin-part-harness.test-support';
import {
  type ChatMainExports,
  type ChatSessionInfo,
  chatMainKey,
  chatSessionSlot,
  type LaunchRequest,
} from '../../chat/contract';
import {
  type ContributionsMainExports,
  contributionsMainKey,
  type FeatureReader,
  type Strategy,
} from '../../contributions/contract';
import {
  type RunHistoryEntry,
  type ScheduledTaskView,
  type SchedulingState,
  schedulingStateSlot,
  type TaskSchedule,
} from '../../scheduling/contract';
import {
  type AgentSession,
  type ContributeToolsOptions,
  type SessionsMainExports,
  sessionsMainKey,
  type ToolSession,
} from '../../sessions/contract';
import {
  FACTORY_FIXTURE_RETRO_TASK_ID,
  FACTORY_MODE_QUALIFIED_ID,
  FACTORY_REPORT_SCHEMA,
  type FactoryCandidate,
  type FactoryReport,
  factoryStateSlot,
} from '../contract';
import { untestedCard } from '../factory-card.test-support';
import { factoryReader } from './factory-reader';
import { STORE_FILE } from './factory-store';
import {
  factoryMainPart,
  SAMPLE_APPLY_DETAIL,
  WATCH_DEBOUNCE_MS,
} from './start';
import { REPORT_FACTORY_STEP_TOOL } from './step-tool';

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

function taskView(
  name: string,
  schedule: TaskSchedule,
  history: RunHistoryEntry[] = [],
): ScheduledTaskView {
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
    history,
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

// The data folder the apply's absolute path is joined under: it holds a space and `$&`, which a string replacement
// pattern would expand.
const DATA_FOLDER = '/data/My $& Factory';

// The part on the harness over memory files holding both strategies' scripts and the ledger folder, whose `watch`
// records each call's folder and options and counts each watch disposed, and over a contributions that serves
// `strategies` (by default the wigley strategy alone), holds each registered reader in `features` and tells
// `onChanged` listeners on `setStrategies`. A run of the wigley script answers `firstResult`, by default the report.
// Chat's `launch` records each request and answers `launch` (by default `row-7`), `defaultProfile` answers
// `profile`, and `profileOf` knows the rows in `heldRows`. Sessions keeps the contributed tool's start in `tool`.
// `services.paths.join` puts the plugin data folder at `DATA_FOLDER`, and `services.window.isFocused` reads
// `focus`'s last value, which `focus` also writes to `core.windowFocused`. Each run sent to the page, such as
// `factory.open`, answers `fakes.pageOutcome` (by default `ran`). `holdDemo` enters the `factory.mode` demo step's
// main half, which holds the sample week.
async function startPart(
  options: {
    strategies?: FactoryStrategy[];
    firstResult?: ProcessResult | Promise<ProcessResult>;
  } = {},
) {
  const launches: LaunchRequest[] = [];
  const fakes = {
    launch: (): Promise<string> => Promise.resolve('row-7'),
    profile: 'work' as string | null,
    heldRows: new Set<string>(['row-7']),
    isFocused: false,
    pageOutcome: (): Promise<CommandOutcome> => Promise.resolve('ran'),
  };
  const chat = {
    launch(request: LaunchRequest) {
      launches.push(request);
      return fakes.launch();
    },
    defaultProfile: () => fakes.profile,
    profileOf: (rowId: string) => (fakes.heldRows.has(rowId) ? 'work' : null),
    restored: () => Promise.resolve(),
  };
  let toolStart: ((session: AgentSession) => ToolSession) | null = null;
  let toolOptions: ContributeToolsOptions | undefined;
  let disposedTools = 0;
  const sessions = {
    contributeTools(
      _tools: unknown,
      start: (session: AgentSession) => ToolSession,
      options?: ContributeToolsOptions,
    ) {
      toolStart = start;
      toolOptions = options;
      return {
        dispose() {
          disposedTools += 1;
        },
      };
    },
  };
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
  const demoSteps = createDemoStepRegistry<DemoMainStep>();
  const harness = startMainPart(factoryMainPart, {
    settings: { strategy: '', layout: 'default' },
    remoteOutcome: () => fakes.pageOutcome(),
    services: {
      files,
      demoSteps,
      paths: {
        ...posixPaths,
        join: (folder: string, ...segments: string[]) =>
          posixPaths
            .join(folder, ...segments)
            .replace('/data/factory', () => DATA_FOLDER),
      },
      window: {
        show() {},
        summon: () => false,
        isFocused: () => fakes.isFocused,
        chooseFolder: async () => null,
        capture: () => Promise.reject(new Error('no window')),
      },
    },
    dependencies: [
      fakeDependency(chatMainKey, () => chat as unknown as ChatMainExports),
      fakeDependency(
        sessionsMainKey,
        () => sessions as unknown as SessionsMainExports,
      ),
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
  let focusWriter: SlotWriter<boolean> | null = null;
  let modeWriter: SlotWriter<string> | null = null;
  let schedulingWriter: SlotWriter<SchedulingState> | null = null;
  return {
    harness,
    memory,
    features,
    fakes,
    launches,
    disposedTools: () => disposedTools,
    toolOptions: () => toolOptions,
    toasts: () =>
      harness.sent
        .filter(({ message }) => message === 'toast')
        .map(({ data }) => data),
    opens: () =>
      harness.commandRuns.filter(({ id }) => id === 'factory.open').length,
    storeFile: async () =>
      JSON.parse(await harness.files.read(`/data/factory/${STORE_FILE}`)),
    decide: (key: string, decision: string, reason = '') => {
      const [factory, slug] = key.split('/');
      return harness
        .started()
        .commands.decide({ arg: { factory, slug, decision, reason } });
    },
    apply: () => harness.started().commands.apply({ arg: undefined }),
    reportStep(
      caller: { rowId: string | null; sessionId: string | null },
      step: Record<string, unknown>,
    ) {
      if (toolStart === null) {
        throw new Error('no tool contributed');
      }
      return toolStart({
        id: 'conn-1',
        info: { ...caller, projectDir: '/home', harness: null },
      }).call(REPORT_FACTORY_STEP_TOOL.name, step, {
        toolUseId: null,
        signal: new AbortController().signal,
      });
    },
    focus(isFocused: boolean) {
      fakes.isFocused = isFocused;
      focusWriter ??= harness.state.publish(coreWindowFocusedSlot);
      focusWriter.set(isFocused);
    },
    showMode(mode: string) {
      modeWriter ??= harness.state.publish(coreModeSlot);
      modeWriter.set(mode);
    },
    setScheduling(tasks: ScheduledTaskView[]) {
      schedulingWriter ??= harness.state.publish(schedulingStateSlot);
      schedulingWriter.set(schedulingState(tasks));
    },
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
    holdDemo() {
      const step = demoSteps.list().find(({ id }) => id === 'factory.mode');
      if (step === undefined) {
        throw new Error('factory registered no factory.mode step');
      }
      return step.enter({
        scratchDir: '/scratch',
        launchSession: () => Promise.reject(new Error('no launch')),
        processEvents: () => {
          throw new Error('no process events in this test');
        },
      });
    },
  };
}

// The sample week's six decisions, one per finding, in report order.
const SAMPLE_DECISIONS = [
  ['retro/plan-reader-renames', 'approve'],
  ['retro/notes-agent-only', 'reject'],
  ['retro/retro-tools-pointer', 'revert'],
  ['harness/escape-hidden-chars', 'keep'],
  ['decisions-review/managers-d13', 'rule_discard'],
  ['decisions-review/managers-d14', 'rule_replace'],
] as const;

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

    part.harness.state.publish(schedulingStateSlot).set(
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
    part.harness.processes.script('python3', reportArgs(ACME), acmeRun.promise);

    part.setStrategies([ACME]);
    wigleyRun.resolve(printed(factoryReport()));
    await settled();

    expect(part.state()).toMatchObject({ status: 'loading', report: null });

    const acmeReport = factoryReport({ watch: [WATCH_FOLDER] });
    acmeRun.resolve(printed(acmeReport));
    await settled();

    expect(part.state()).toMatchObject({ status: 'ready', report: acmeReport });
    expect(part.watchCalls.map(({ folder }) => folder)).toEqual([WATCH_FOLDER]);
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
      .set(
        schedulingState([taskView('Hourly', { kind: 'hourly', minute: 0 })]),
      );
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

function candidate(
  slug: string,
  queue: FactoryCandidate['queue'],
): FactoryCandidate {
  return {
    slug,
    title: `The ${slug} finding.`,
    kind: 'rule',
    severity: null,
    status: queue === 'card' ? 'carded' : 'committed',
    queue,
    sessions: [],
    draft: 'fresh',
    commit: null,
    notice_reason: queue === 'notice' ? 'a fact fix' : null,
    card: untestedCard(`What ${slug} found.`),
  };
}

// The card `retro/a`, then the notices `watch/b` and `watch/unopened`.
const APPLY_REPORT = factoryReport({
  factories: [
    {
      name: 'retro',
      task: 'Retro weekly',
      kind: 'retro',
      report: null,
      runs: [],
      candidates: [candidate('a', 'card')],
    },
    {
      name: 'watch',
      task: null,
      kind: 'watch',
      report: null,
      runs: [],
      candidates: [candidate('b', 'notice'), candidate('unopened', 'notice')],
    },
  ],
});

// The harness clock starts at 1970-01-01T00:00:00.000Z.
const DECISIONS_PATH = 'apply/decisions-19700101T000000Z.json';

async function decidedPart() {
  const part = await startPart({ firstResult: printed(APPLY_REPORT) });
  await part.decide('retro/a', 'approve');
  await part.decide('watch/b', 'keep');
  return part;
}

// A part whose apply of `retro/a` and `watch/b` launched as `row-7`.
async function applyingPart() {
  const part = await decidedPart();
  await part.apply();
  await settled();
  return part;
}

const sessionClosed = (sessionId: string) => ({
  sessionId,
  hostSessionId: `host-${sessionId}`,
  projectDir: '/home/Documents/ai',
  profile: 'work',
  titles: { user: null, agent: null, firstMessage: null },
  sent: true,
  headless: false,
  reason: 'user',
});

const processEnded = (sessionId: string, reason: string) => ({
  sessionId,
  hostSessionId: `host-${sessionId}`,
  reason,
  code: null,
  error: null,
});

describe('factoryMainPart apply', () => {
  it('writes the decisions file and launches the apply session with its absolute path kept exactly', async () => {
    const part = await decidedPart();

    await part.apply();
    await settled();

    expect(
      JSON.parse(
        await part.harness.files.read(`/data/factory/${DECISIONS_PATH}`),
      ),
    ).toEqual({
      schema: 'factory.decisions/1',
      created: '1970-01-01T00:00:00.000Z',
      decisions: [
        { factory: 'retro', slug: 'a', decision: 'approve', reason: null },
        { factory: 'watch', slug: 'b', decision: 'keep', reason: null },
      ],
    });
    expect(part.launches).toEqual([
      {
        projectDir: '/home/Documents/ai',
        profile: 'work',
        message: {
          text: `/wigley:factory apply ${DATA_FOLDER}/${DECISIONS_PATH}`,
          images: [],
        },
        unattended: true,
        permissions: 'auto',
      },
    ]);
    expect(part.state()?.apply).toEqual({
      phase: 'running',
      sessionRow: 'row-7',
      steps: [
        {
          key: 'retro/a',
          decision: 'approve',
          result: 'pending',
          detail: null,
        },
        { key: 'watch/b', decision: 'keep', result: 'pending', detail: null },
      ],
    });
  });

  it.each<{
    case: string;
    arrange: () => Promise<Awaited<ReturnType<typeof startPart>>>;
    refusal: string;
  }>([
    {
      case: 'no pick',
      arrange: async () => {
        const part = await startPart({ strategies: [] });
        part.fakes.profile = null;
        return part;
      },
      refusal: 'No installed plugin binds Factory.',
    },
    {
      case: 'a report not ready',
      arrange: async () => {
        const part = await startPart({
          firstResult: deferred<ProcessResult>().promise,
        });
        part.fakes.profile = null;
        return part;
      },
      refusal: 'The factory report is not ready.',
    },
    {
      case: 'an apply running',
      arrange: async () => {
        const part = await decidedPart();
        part.fakes.launch = () => deferred<string>().promise;
        void part.apply();
        await settled();
        part.fakes.profile = null;
        return part;
      },
      refusal: 'An apply is already running.',
    },
    {
      case: 'no decision the report lists',
      arrange: async () => {
        const part = await startPart({ firstResult: printed(APPLY_REPORT) });
        part.fakes.profile = null;
        return part;
      },
      refusal: 'No decisions to apply.',
    },
    {
      case: 'no profile',
      arrange: async () => {
        const part = await decidedPart();
        part.fakes.profile = null;
        return part;
      },
      refusal: 'No profile to run the apply session.',
    },
  ])('start_ApplyRefusals: $case', async ({ arrange, refusal }) => {
    const part = await arrange();
    const launched = part.launches.length;

    await expect(part.apply()).rejects.toThrow(refusal);

    expect(part.launches).toHaveLength(launched);
  });

  it('leaves the apply idle, deletes the file, keeps the decisions and sends an error toast when the launch fails', async () => {
    const part = await decidedPart();
    part.fakes.launch = () => Promise.reject(new Error('chat refused'));

    await part.apply();
    await settled();

    expect(part.state()?.apply).toEqual({
      phase: 'idle',
      sessionRow: null,
      steps: [],
    });
    expect(
      await part.harness.files.stat(`/data/factory/${DECISIONS_PATH}`),
    ).toBeNull();
    expect(Object.keys(part.state()?.decisions ?? {})).toEqual([
      'retro/a',
      'watch/b',
    ]);
    expect(part.toasts()).toEqual([
      {
        text: 'Apply did not start: chat refused',
        tone: 'error',
        offersOpen: false,
      },
    ]);
  });

  it('refuses a decision on a key of the file while the launch is pending', async () => {
    const part = await decidedPart();
    part.fakes.launch = () => deferred<string>().promise;
    void part.apply();
    await settled();

    await expect(part.decide('retro/a', 'reject')).rejects.toThrow(
      'retro/a is being applied.',
    );
  });

  it.each<{
    case: string;
    reportsB: boolean;
    end: (part: Awaited<ReturnType<typeof startPart>>) => void;
    phase: 'running' | 'done';
    stepB: { result: string; detail: string | null };
  }>([
    {
      case: 'a turn end with no step pending',
      reportsB: true,
      end: (part) =>
        part.harness.emit('chat.turnFinished', {
          sessionId: 'row-7',
          how: 'idle',
        }),
      phase: 'done',
      stepB: { result: 'done', detail: 'def5678' },
    },
    {
      case: 'a turn end with a step pending',
      reportsB: false,
      end: (part) =>
        part.harness.emit('chat.turnFinished', {
          sessionId: 'row-7',
          how: 'idle',
        }),
      phase: 'running',
      stepB: { result: 'pending', detail: null },
    },
    {
      case: 'the session closing with a step pending',
      reportsB: false,
      end: (part) =>
        part.harness.emit('chat.sessionClosed', sessionClosed('row-7')),
      phase: 'done',
      stepB: { result: 'failed', detail: 'no result reported' },
    },
    {
      case: 'the process crashing with a step pending',
      reportsB: false,
      end: (part) =>
        part.harness.emit('chat.processEnded', processEnded('row-7', 'crash')),
      phase: 'done',
      stepB: { result: 'failed', detail: 'apply session crashed' },
    },
    {
      case: 'a clean process end with a step pending',
      reportsB: false,
      end: (part) =>
        part.harness.emit('chat.processEnded', processEnded('row-7', 'clean')),
      phase: 'running',
      stepB: { result: 'pending', detail: null },
    },
    {
      case: 'another row closing',
      reportsB: false,
      end: (part) =>
        part.harness.emit('chat.sessionClosed', sessionClosed('row-8')),
      phase: 'running',
      stepB: { result: 'pending', detail: null },
    },
  ])('start_ApplyFinish: $case', async ({ reportsB, end, phase, stepB }) => {
    const part = await applyingPart();
    const apply = { rowId: 'row-7', sessionId: null };
    await part.reportStep(apply, {
      factory: 'retro',
      slug: 'a',
      result: 'done',
      detail: 'abc1234',
    });
    if (reportsB) {
      await part.reportStep(apply, {
        factory: 'watch',
        slug: 'b',
        result: 'done',
        detail: 'def5678',
      });
    }
    const runs = part.runs().length;

    end(part);
    await settled();

    const state = part.state();
    expect(state?.apply.phase).toBe(phase);
    expect(state?.apply.steps[1]).toMatchObject(stepB);
    expect(Object.hasOwn(state?.decisions ?? {}, 'retro/a')).toBe(false);
    expect(state?.failures['watch/b']).toBe(
      stepB.result === 'failed' ? stepB.detail : undefined,
    );
    expect(part.runs()).toHaveLength(phase === 'done' ? runs + 1 : runs);
  });

  it('finishes on the turn end after a pending step reports', async () => {
    const part = await applyingPart();
    const apply = { rowId: 'row-7', sessionId: null };
    const turnEnds = () =>
      part.harness.emit('chat.turnFinished', {
        sessionId: 'row-7',
        how: 'idle',
      });
    await part.reportStep(apply, {
      factory: 'retro',
      slug: 'a',
      result: 'done',
      detail: 'abc',
    });
    turnEnds();

    await part.reportStep(apply, {
      factory: 'watch',
      slug: 'b',
      result: 'done',
      detail: 'def',
    });
    turnEnds();
    await settled();

    expect(part.state()?.apply.phase).toBe('done');
    expect(part.state()?.failures).toEqual({});
    expect(
      await part.harness.files.stat(`/data/factory/${DECISIONS_PATH}`),
    ).toBeNull();
  });

  it.each<{
    case: string;
    activity: ChatSessionInfo['activity'];
    phase: 'running' | 'done';
  }>([
    { case: 'an idle row', activity: 'idle', phase: 'done' },
    { case: 'a working row', activity: 'working', phase: 'running' },
  ])(
    'start_StepAfterTurnEnd: the last step reported on $case',
    async ({ activity, phase }) => {
      const part = await applyingPart();
      const apply = { rowId: 'row-7', sessionId: null };
      await part.reportStep(apply, {
        factory: 'retro',
        slug: 'a',
        result: 'done',
        detail: 'abc',
      });
      part.harness.emit('chat.turnFinished', {
        sessionId: 'row-7',
        how: 'idle',
      });
      part.harness.state
        .publish(chatSessionSlot)
        .set('row-7', { activity } as ChatSessionInfo);
      const runs = part.runs().length;

      await part.reportStep(apply, {
        factory: 'watch',
        slug: 'b',
        result: 'done',
        detail: 'def',
      });
      await settled();

      expect(part.state()?.apply.phase).toBe(phase);
      expect(part.runs()).toHaveLength(phase === 'done' ? runs + 1 : runs);
    },
  );

  it('keeps saved decisions across a restart', async () => {
    const part = await decidedPart();

    await part.harness.restart();
    await settled();

    expect(part.state()?.decisions).toEqual({
      'retro/a': { decision: 'approve', reason: null },
      'watch/b': { decision: 'keep', reason: null },
    });
  });

  it.each<{
    case: string;
    arrange: (part: Awaited<ReturnType<typeof startPart>>) => Promise<void>;
    phase: 'running' | 'done';
    stepB: { result: string; detail: string | null };
  }>([
    {
      case: 'a row chat no longer holds',
      arrange: async (part) => {
        part.fakes.heldRows.clear();
      },
      phase: 'done',
      stepB: { result: 'failed', detail: 'apply session lost' },
    },
    {
      case: 'an idle row with every step reported',
      arrange: async (part) => {
        await part.reportStep(
          { rowId: 'row-7', sessionId: null },
          { factory: 'watch', slug: 'b', result: 'done', detail: 'def' },
        );
        part.harness.state
          .publish(chatSessionSlot)
          .set('row-7', { activity: 'idle' } as ChatSessionInfo);
      },
      phase: 'done',
      stepB: { result: 'done', detail: 'def' },
    },
    {
      case: 'an idle row with a step pending',
      arrange: async (part) => {
        part.harness.state
          .publish(chatSessionSlot)
          .set('row-7', { activity: 'idle' } as ChatSessionInfo);
      },
      phase: 'running',
      stepB: { result: 'pending', detail: null },
    },
    {
      case: 'a working row with every step reported',
      arrange: async (part) => {
        await part.reportStep(
          { rowId: 'row-7', sessionId: null },
          { factory: 'watch', slug: 'b', result: 'done', detail: 'def' },
        );
        part.harness.state
          .publish(chatSessionSlot)
          .set('row-7', { activity: 'working' } as ChatSessionInfo);
      },
      phase: 'running',
      stepB: { result: 'done', detail: 'def' },
    },
  ])('start_Restart: $case', async ({ arrange, phase, stepB }) => {
    const part = await applyingPart();
    await part.reportStep(
      { rowId: 'row-7', sessionId: null },
      { factory: 'retro', slug: 'a', result: 'done', detail: 'abc' },
    );
    await arrange(part);

    await part.harness.restart();
    await settled();

    expect(part.state()?.apply.phase).toBe(phase);
    expect(part.state()?.apply.steps[1]).toMatchObject(stepB);
  });

  it('marks report_factory_step a reporting call, so it neither works nor ends a wait', async () => {
    const part = await startPart();

    expect(part.toolOptions()?.turnRoles).toEqual({
      report_factory_step: 'reports',
    });
    await part.harness.stop();
  });

  it('stops offering report_factory_step on stop', async () => {
    const part = await startPart();

    await part.harness.stop();

    expect(part.disposedTools()).toBe(1);
  });
});

// A finished run of `Retro weekly` for the occurrence `occurrence`, started two minutes after it.
const finishedRun = (occurrence: number): RunHistoryEntry => ({
  taskId: 'a1b2c3d4',
  occurrence,
  at: occurrence + 2 * MINUTE,
  outcome: 'finished',
  reason: null,
  rowId: `row-${occurrence}`,
  processId: null,
  viewed: false,
});

const runKey = (occurrence: number) =>
  `a1b2c3d4/${occurrence}/${occurrence + 2 * MINUTE}`;

// Thursday 09:00, the clock's first day.
const THURSDAY_RETRO = { kind: 'weekly', day: 4, time: '09:00' } as const;

describe('factoryMainPart surfacing', () => {
  it('counts the finished factory runs unseen until the mode shows, marks a run seen at once while it shows, and prunes the marks to the week', async () => {
    const part = await startPart();
    const monday = -3 * DAY;
    const tuesday = -2 * DAY;
    const wednesday = -DAY;

    part.setScheduling([
      taskView('Retro weekly', THURSDAY_RETRO, [
        finishedRun(monday),
        finishedRun(tuesday),
      ]),
    ]);
    expect(part.state()?.unseen).toBe(2);

    part.showMode(FACTORY_MODE_QUALIFIED_ID);
    expect(part.state()?.unseen).toBe(0);

    part.setScheduling([
      taskView('Retro weekly', THURSDAY_RETRO, [
        finishedRun(monday),
        finishedRun(tuesday),
        finishedRun(wednesday),
      ]),
    ]);
    expect(part.state()?.unseen).toBe(0);

    part.showMode('chat.main');
    part.setScheduling([
      taskView('Retro weekly', THURSDAY_RETRO, [finishedRun(wednesday)]),
    ]);
    await settled();

    expect(part.state()?.unseen).toBe(0);
    expect((await part.storeFile()).seenRuns).toEqual([runKey(wednesday)]);
  });

  it('leaves the batch toast for a page and opens Factory on the next focus, once', async () => {
    const part = await startPart();
    part.harness.advance(10 * HOUR);
    const ranToday = [
      taskView('Retro weekly', THURSDAY_RETRO, [finishedRun(9 * HOUR)]),
    ];

    part.setScheduling(ranToday);
    part.setScheduling(ranToday);
    expect(part.state()?.batchToastDay).toBe('1970-01-01');

    part.focus(true);
    await settled();
    part.focus(false);
    part.focus(true);
    await settled();

    expect(part.opens()).toBe(1);
    expect((await part.storeFile()).openPendingDay).toBeNull();
  });

  it('keeps the batch toast waiting until a page says it showed it, across a restart, and takes the day once', async () => {
    const part = await startPart();
    part.harness.advance(10 * HOUR);
    const ranToday = [
      taskView('Retro weekly', THURSDAY_RETRO, [finishedRun(9 * HOUR)]),
    ];
    part.setScheduling(ranToday);

    await part.harness.restart();
    await settled();
    expect(part.state()?.batchToastDay).toBe('1970-01-01');

    await part.harness.invoke('batchToastShown', '1970-01-01');
    part.setScheduling(ranToday);
    await settled();

    expect(part.state()?.batchToastDay).toBeNull();
    expect(await part.storeFile()).toMatchObject({
      toastedDay: '1970-01-01',
      batchToastDay: null,
    });
    expect(part.toasts()).toEqual([]);
  });

  it('marks no toast and no open while the mode shows in the focused window', async () => {
    const part = await startPart();
    part.harness.advance(10 * HOUR);
    part.focus(true);
    part.showMode(FACTORY_MODE_QUALIFIED_ID);

    part.setScheduling([
      taskView('Retro weekly', THURSDAY_RETRO, [finishedRun(9 * HOUR)]),
    ]);
    await settled();

    expect(await part.storeFile()).toMatchObject({
      toastedDay: '1970-01-01',
      batchToastDay: null,
      openPendingDay: null,
    });
  });

  it("drops an earlier day's open mark on focus without opening, and its waiting toast", async () => {
    const part = await startPart();
    part.harness.advance(10 * HOUR);
    part.setScheduling([
      taskView('Retro weekly', THURSDAY_RETRO, [finishedRun(9 * HOUR)]),
    ]);
    part.harness.advance(DAY);

    part.focus(true);
    await settled();

    expect(part.opens()).toBe(0);
    expect(part.state()?.batchToastDay).toBeNull();
    expect((await part.storeFile()).openPendingDay).toBeNull();
  });

  it('keeps the seen marks across a restart while the report has not landed', async () => {
    const part = await startPart();
    const monday = -3 * DAY;
    const tuesday = -2 * DAY;
    part.setScheduling([
      taskView('Retro weekly', THURSDAY_RETRO, [
        finishedRun(monday),
        finishedRun(tuesday),
      ]),
    ]);
    part.showMode(FACTORY_MODE_QUALIFIED_ID);
    part.showMode('chat.main');
    const landing = deferred<ProcessResult>();
    part.harness.processes.script(
      'python3',
      reportArgs(WIGLEY),
      landing.promise,
    );

    await part.harness.restart();
    await settled();
    landing.resolve(printed(factoryReport()));
    await settled();

    expect(part.state()?.unseen).toBe(0);
    expect((await part.storeFile()).seenRuns).toEqual([
      runKey(monday),
      runKey(tuesday),
    ]);
  });

  it.each<{
    case: string;
    outcome: () => Promise<CommandOutcome>;
    logged: string[];
  }>([
    {
      case: 'a run the page skipped',
      outcome: () => Promise.resolve('skipped'),
      logged: [],
    },
    {
      case: 'a run no started page took',
      outcome: () => Promise.reject(new Error('no page started')),
      logged: ['factory.open not run: no page started'],
    },
  ])('start_OpenNotTaken: $case', async ({ outcome, logged }) => {
    const part = await startPart();
    part.harness.advance(10 * HOUR);
    part.setScheduling([
      taskView('Retro weekly', THURSDAY_RETRO, [finishedRun(9 * HOUR)]),
    ]);
    part.fakes.pageOutcome = outcome;

    part.focus(true);
    await settled();

    expect((await part.storeFile()).openPendingDay).toBe('1970-01-01');
    expect(
      part
        .messages()
        .filter((message) => message.startsWith('factory.open not run')),
    ).toEqual(logged);

    part.fakes.pageOutcome = () => Promise.resolve('ran');
    part.focus(false);
    part.focus(true);
    await settled();

    expect(part.opens()).toBe(2);
    expect((await part.storeFile()).openPendingDay).toBeNull();
  });
});

describe('factoryMainPart holding a sample', () => {
  async function decideAll(part: Awaited<ReturnType<typeof startPart>>) {
    for (const [key, decision] of SAMPLE_DECISIONS) {
      await part.decide(key, decision);
    }
  }

  it("finishes the sample's apply on the next tick with no file written and no session launched", async () => {
    const part = await startPart();
    await part.holdDemo();
    await decideAll(part);

    await part.apply();

    expect(part.state()?.apply).toEqual({
      phase: 'running',
      sessionRow: null,
      steps: SAMPLE_DECISIONS.map(([key, decision]) => ({
        key,
        decision,
        result: 'pending',
        detail: null,
      })),
    });

    part.harness.advance(0);

    expect(part.state()).toMatchObject({
      decisions: {},
      failures: {},
      apply: {
        phase: 'done',
        steps: SAMPLE_DECISIONS.map(([key, decision]) => ({
          key,
          decision,
          result: 'done',
          detail: SAMPLE_APPLY_DETAIL,
        })),
      },
    });
    expect(part.launches).toEqual([]);
    expect(await part.harness.files.stat('/data/factory/apply')).toBeNull();
  });

  it("counts a held row's toDecide again on a decide", async () => {
    const part = await startPart();
    await part.holdDemo();
    const retroToDecide = () =>
      part
        .state()
        ?.tasks.find((task) => task.taskId === FACTORY_FIXTURE_RETRO_TASK_ID)
        ?.toDecide;
    expect(retroToDecide()).toBe(2);

    await part.decide('retro/plan-reader-renames', 'approve');

    expect(retroToDecide()).toBe(1);
  });

  it('restores the real state on dispose, cancels the pending apply tick and runs the report once', async () => {
    const part = await startPart();
    const real = part.state();
    const runs = part.runs().length;
    const stage = await part.holdDemo();
    await decideAll(part);
    await part.apply();

    await stage.dispose();
    part.harness.advance(0);
    await settled();

    expect(part.state()).toEqual(real);
    expect(part.runs()).toHaveLength(runs + 1);
  });

  // Every row but the last holds the sample over a landed report, whose join backs Retro weekly and watches the ledger.
  it.each<{
    case: string;
    isRunInFlight?: true;
    arrange?: (part: Awaited<ReturnType<typeof startPart>>) => void;
    during: (
      part: Awaited<ReturnType<typeof startPart>>,
      inFlight: { resolve(result: ProcessResult): void },
    ) => Promise<void>;
  }>([
    {
      case: 'a scheduling change that completes the batch',
      during: async (part) =>
        part.setScheduling([
          taskView('Retro weekly', THURSDAY_RETRO, [finishedRun(9 * HOUR)]),
        ]),
    },
    {
      case: 'a refresh and a write under a watched folder',
      during: async (part) => {
        await part.refresh();
        await part.memory.write(`${LEDGER}/measures.jsonl`, '1');
        part.harness.advance(WATCH_DEBOUNCE_MS);
      },
    },
    {
      case: 'a focus with an open mark',
      arrange: (part) =>
        part.setScheduling([
          taskView('Retro weekly', THURSDAY_RETRO, [finishedRun(9 * HOUR)]),
        ]),
      during: async (part) => part.focus(true),
    },
    {
      case: 'the run in flight when the hold started landing',
      isRunInFlight: true,
      during: async (_part, inFlight) =>
        inFlight.resolve(printed(factoryReport())),
    },
  ])('start_HoldBlocks: $case', async ({ isRunInFlight, arrange, during }) => {
    const inFlight = deferred<ProcessResult>();
    const part = await startPart(
      isRunInFlight === true ? { firstResult: inFlight.promise } : {},
    );
    part.harness.advance(10 * HOUR);
    arrange?.(part);
    await part.holdDemo();
    const sample = part.state();
    const runs = part.runs().length;
    const toasts = part.toasts().length;
    const opens = part.opens();

    await during(part, inFlight);
    await settled();

    expect(part.state()).toEqual(sample);
    expect(part.runs()).toHaveLength(runs);
    expect(part.toasts()).toHaveLength(toasts);
    expect(part.opens()).toBe(opens);
  });

  it('lets a second hold replace the first, whose dispose then does nothing', async () => {
    const part = await startPart();
    const first = await part.holdDemo();
    await part.decide('retro/plan-reader-renames', 'approve');
    await part.holdDemo();
    const runs = part.runs().length;

    await first.dispose();
    await settled();

    expect(part.state()).toMatchObject({ decisions: {} });
    expect(part.state()?.tasks).toHaveLength(5);
    expect(part.runs()).toHaveLength(runs);
  });
});
