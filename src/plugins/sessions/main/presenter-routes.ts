import type { Disposable } from '../../../contracts/disposable';
import type { PluginLog } from '../../../contracts/log';
import type { PresenterRoute } from '../../../contracts/presenter-route';
import { errorText } from '../../../shared/error-text';
import type { PresenterChange, PresenterRouteHandle } from '../contract';

type Route = (ownerSessionId: string) => PresenterRoute | null;

export interface PresenterRoutes {
  add(route: Route): PresenterRouteHandle;
  presenterOf(ownerSessionId: string): PresenterRoute | null;
  onChanged(listener: (change: PresenterChange) => void): Disposable;
  hold(until: Promise<unknown>): void;
  ready(): Promise<void>;
}

// The presenter routes other plugins register, by the rules of
// `SessionsMainExports.addPresenterRoute`, `presenterOf`,
// `onPresenterChanged`, `holdPresenters` and `presentersReady`. Each call of `add` and `onChanged` is its own
// registration, so one function added twice is two.
export function createPresenterRoutes(log: PluginLog): PresenterRoutes {
  const routes: { route: Route }[] = [];
  const listeners = new Set<{
    listener: (change: PresenterChange) => void;
  }>();
  let held = Promise.resolve();
  const fireListeners = (change: PresenterChange) => {
    // oxlint-disable-next-line unicorn/no-useless-spread -- a snapshot: the body changes the collection while the loop runs
    for (const registration of [...listeners]) {
      try {
        registration.listener(change);
      } catch (error) {
        log(`presenter listener failed: ${errorText(error)}`);
      }
    }
  };
  const answerOf = (route: Route, ownerSessionId: string) => {
    try {
      return route(ownerSessionId);
    } catch (error) {
      log(`presenter route failed: ${errorText(error)}`);
      return null;
    }
  };
  return {
    add(route) {
      const registration = { route };
      routes.push(registration);
      const isRegistered = () => routes.includes(registration);
      return {
        changed: () => {
          if (isRegistered()) {
            fireListeners({ removed: false });
          }
        },
        dispose: () => {
          if (isRegistered()) {
            routes.splice(routes.indexOf(registration), 1);
            fireListeners({ removed: true });
          }
        },
      };
    },
    presenterOf(ownerSessionId) {
      for (let index = routes.length - 1; index >= 0; index--) {
        const answer = answerOf(routes[index].route, ownerSessionId);
        if (answer !== null && answer.presentIn !== ownerSessionId) {
          return answer;
        }
      }
      return null;
    },
    onChanged(listener) {
      const registration = { listener };
      listeners.add(registration);
      return { dispose: () => listeners.delete(registration) };
    },
    hold(until) {
      held = Promise.allSettled([held, until]).then(() => undefined);
    },
    ready: () => held,
  };
}
