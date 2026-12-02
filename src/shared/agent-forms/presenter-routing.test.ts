import { describe, expect, it } from 'vitest';
import type { PresenterRoute } from '../../contracts/presenter-route';
import { presenterRouting } from './presenter-routing';

const ROUTE: PresenterRoute = {
  presentIn: 'mgr',
  reviews: true,
  answers: false,
  reviewNote: '',
};

// Routes whose `presenterOf` answers `route` for every owner, and whose
// `changed()` tells each listener still subscribed.
function fakeRoutes(route: PresenterRoute | null) {
  const listeners = new Set<() => void>();
  return {
    routes: {
      presenterOf: () => route,
      onPresenterChanged: (listener: () => void) => {
        listeners.add(listener);
        return { dispose: () => listeners.delete(listener) };
      },
    },
    changed() {
      for (const listener of [...listeners]) {
        listener();
      }
    },
  };
}

describe('presenterRouting', () => {
  // Breaks if a route's presentIn or label is dropped, or a route holds with
  // no hold dep.
  it.each([
    { case: 'no route', route: null, hold: undefined, expected: null },
    {
      case: 'a route with no hold dep',
      route: ROUTE,
      hold: undefined,
      expected: { presentIn: 'mgr', label: 'L worker', hold: false },
    },
    {
      case: 'a hold dep that holds',
      route: ROUTE,
      hold: () => true,
      expected: { presentIn: 'mgr', label: 'L worker', hold: true },
    },
  ])(
    'presenterRouting_RouteOrNone_RoutesWithLabelAndHold: $case',
    ({ route, hold, expected }) => {
      const routing = presenterRouting<string>({
        routes: fakeRoutes(route).routes,
        label: (owner) => `L ${owner}`,
        ...(hold === undefined ? {} : { hold }),
      });

      expect(routing.routeOf('worker', 'form')).toEqual(expected);
    },
  );

  // Breaks if a hold change goes unheard, or a listener outlives its dispose.
  it('presenterRouting_OnChanged_HearsRoutesAndHoldAndStopsOnDispose', () => {
    const routes = fakeRoutes(ROUTE);
    const holdListeners = new Set<() => void>();
    const routing = presenterRouting<string>({
      routes: routes.routes,
      label: (owner) => owner,
      onHoldChanged: (listener) => {
        holdListeners.add(listener);
        return { dispose: () => holdListeners.delete(listener) };
      },
    });
    const heard: string[] = [];
    const holdChanged = () => {
      for (const listener of [...holdListeners]) {
        listener();
      }
    };

    const subscription = routing.onChanged(() => heard.push('changed'));
    routes.changed();
    holdChanged();
    subscription.dispose();
    routes.changed();
    holdChanged();

    expect(heard).toEqual(['changed', 'changed']);
  });
});
