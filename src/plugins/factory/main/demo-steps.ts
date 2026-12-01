import type { Disposable } from '../../../contracts/disposable';
import type { MainServices } from '../../../contracts/plugin';
import type { FactoryState } from '../contract';
import { factoryFixtureState } from './selftest-fixture';

// `holdSample` publishes `state` as `factory.state` in place of main's own
// until its dispose.
export interface FactoryDemoMainDeps {
  holdSample(state: FactoryState): Disposable;
}

// The Factory step's main half: the self-test's sample week held for the
// step's length. It writes nothing and launches no session.
export function registerDemoSteps(
  services: MainServices,
  deps: FactoryDemoMainDeps,
): Disposable {
  return services.demoSteps.register({
    id: 'factory.mode',
    async enter() {
      const hold = deps.holdSample(factoryFixtureState());
      return { sessions: {}, dispose: () => hold.dispose() };
    },
  });
}
