import { describe, expect, it } from 'vitest';
import type { FeatureKey } from '../../../contracts/contributions';
import {
  deferred,
  fakeDependency,
  startMainPart,
} from '../../../shared/plugin-part-harness.test-support';
import {
  type ContributionsMainExports,
  contributionsMainKey,
} from '../../contributions/contract';
import { type LabelsState, labelsStateSlot } from '../contract';
import { labelsReader } from './labels-reader';
import { labelsMainPart } from './start';

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe('labelsMainPart', () => {
  it('registers the labels reader and reads the binding only once contributions are ready', async () => {
    const ready = deferred<void>();
    const registered: { key: FeatureKey; reader: unknown }[] = [];
    const strategyListeners: (() => void)[] = [];
    const harness = startMainPart(labelsMainPart, {
      dependencies: [
        fakeDependency(
          contributionsMainKey,
          (consumer): ContributionsMainExports => ({
            registerFeature: (key, reader) => {
              registered.push({ key, reader });
              return consumer.track({ dispose() {} });
            },
            strategies: () => [],
            onChanged: (_key, listener) => {
              strategyListeners.push(() => listener([]));
              return consumer.track({ dispose() {} });
            },
            ready: ready.promise,
          }),
        ),
      ],
    });
    const written: (LabelsState | undefined)[] = [];
    harness.state.read(labelsStateSlot, 'test').on((state) => {
      written.push(state);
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
});
