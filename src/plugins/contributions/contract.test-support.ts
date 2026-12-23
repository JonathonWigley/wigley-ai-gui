import type { FeatureKey } from '../../contracts/contributions';
import type { ContributionsMainExports, Strategy } from './contract';

export function fakeStrategies(
  read: (key: FeatureKey) => readonly Strategy<unknown>[],
): ContributionsMainExports['strategies'] {
  return <V>(key: FeatureKey) => read(key) as readonly Strategy<V>[];
}
