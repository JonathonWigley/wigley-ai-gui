import type { Disposable } from '../../../contracts/disposable';
import type { PluginLog } from '../../../contracts/log';
import type { PresenterRoute } from '../../../contracts/presenter-route';
import { errorText } from '../../../shared/error-text';
import type { PresenterRouteHandle } from '../contract';

type Route = (ownerSessionId: string) => PresenterRoute | null;

export interface PresenterRoutes {
  add(route: Route): PresenterRouteHandle;
  presenterOf(ownerSessionId: string): PresenterRoute | null;
  onChanged(listener: () => void): Disposable;
}

// The presenter routes other plugins register, by the rules of
// `SessionsMainExports.addPresenterRoute`, `presenterOf` and
// `onPresenterChanged`. Each call of `add` and `onChanged` is its own
// registration, so one function added twice is two.
export function createPresenterRoutes(log: PluginLog): PresenterRoutes {
  const routes: { route: Route }[] = [];
  const listeners = new Set<{ listener: () => void }>();
  const fireListeners = () => {
    for (const registration of [...listeners]) {
      try {
        registration.listener();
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
            fireListeners();
          }
        },
        dispose: () => {
          if (isRegistered()) {
            routes.splice(routes.indexOf(registration), 1);
            fireListeners();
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
  };
}
