import { describe, expect, it } from 'vitest';
import type {
  FeatureKey,
  LabelsContribution,
} from '../../../contracts/contributions';
import type { DemoMainStep } from '../../../contracts/demo';
import type { Files } from '../../../contracts/files';
import type { MainServices } from '../../../contracts/plugin';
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
import {
  type LabelsCriterion,
  type LabelsState,
  labelsStateSlot,
} from '../contract';
import { labelsReader } from './labels-reader';
import { labelsMainPart } from './start';

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

const FIXTURE_SCRIPT = '/home/dev/labels-fixture/doc-trial';

const OTHER_STRATEGY: Strategy<LabelsContribution> = {
  id: 'other',
  label: 'Other',
  source: {
    pluginName: 'other',
    pluginKey: 'other@market',
    version: '1.0.0',
    root: '/plugins/other',
  } as Strategy<LabelsContribution>['source'],
  value: { script: '/other/doc-trial' },
};

function criterion(id: string): LabelsCriterion {
  return {
    id,
    pool: { test: 40, dev: 20 },
    labels: { test: { yes: 0, no: 0, na: 0 }, dev: { yes: 0, no: 0, na: 0 } },
    stale: 0,
    dropped: 0,
    calibration: null,
  };
}

// What `labels criteria --json` prints for the two fixture criteria.
const FIXTURE_REPLY = JSON.stringify({
  schema: 'doc-trial.labels.criteria/1',
  watch: [],
  need: 30,
  criteria: [criterion('settles-or-asks'), criterion('asks-before-guessing')],
});

interface Setup {
  strategies?: readonly Strategy<LabelsContribution>[];
  services?: Partial<Omit<MainServices, 'timers' | 'log'>>;
  drive?: boolean;
}

// Labels main over a fake `contributions` whose `ready` the test resolves,
// with the fixture script's criteria read scripted.
function startLabelsMain(setup: Setup = {}) {
  const ready = deferred<void>();
  const registered: { key: FeatureKey; reader: unknown }[] = [];
  const strategyListeners: (() => void)[] = [];
  const harness = startMainPart(labelsMainPart, {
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
          strategies: <V>() =>
            (setup.strategies ?? []) as unknown as readonly Strategy<V>[],
          onChanged: (_key, listener) => {
            strategyListeners.push(() => listener([]));
            return consumer.track({ dispose() {} });
          },
          ready: ready.promise,
        }),
      ),
    ],
  });
  harness.processes.script(
    'python3',
    ['-X', 'utf8', FIXTURE_SCRIPT, 'labels', 'criteria', '--json'],
    { code: 0, stdout: FIXTURE_REPLY, stderr: '', timedOut: false },
  );
  const written: (LabelsState | undefined)[] = [];
  harness.state.read(labelsStateSlot, 'test').on((state) => {
    written.push(state);
  });
  const last = () => written.at(-1);
  return { harness, ready, registered, strategyListeners, written, last };
}

function criterionIds(state: LabelsState | undefined): string[] {
  return (state?.criteria ?? []).map((each) => each.id).sort();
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

  it('GIVEN a live run with no strategy WHEN the demo step holds its sample and then ends THEN the sample reads ready and the end reads unbound', async () => {
    const demoSteps = createDemoStepRegistry<DemoMainStep>();
    const { ready, last } = startLabelsMain({
      services: { runMode: 'live', demoSteps },
    });
    ready.resolve();
    await flush();
    const [step] = demoSteps.list();

    const stage = await step.enter({
      scratchDir: '/scratch',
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
    expect(last()).toMatchObject({
      status: 'unbound',
      problem: 'No installed plugin binds Labels.',
    });
  });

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
