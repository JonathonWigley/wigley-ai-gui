import { describe, expect, it } from 'vitest';
import type { HeldAgentAnswers } from '../../contracts/agent-forms';
import type { PresenterRoute } from '../../contracts/presenter-route';
import { presenterRouting } from './presenter-routing';

const ROUTE: PresenterRoute = {
  presentIn: 'mgr',
  reviews: true,
  hooks: [],
};

// Routes whose `presenterOf` answers `route` for every owner, and whose
// `changed()` tells each listener still subscribed.
function fakeRoutes(route: PresenterRoute | null) {
  const listeners = new Set<(change: { removed: boolean }) => void>();
  return {
    routes: {
      presenterOf: () => route,
      onPresenterChanged: (
        listener: (change: { removed: boolean }) => void,
      ) => {
        listeners.add(listener);
        return { dispose: () => listeners.delete(listener) };
      },
    },
    changed(removed = false) {
      // oxlint-disable-next-line unicorn/no-useless-spread -- a snapshot, so a listener added during the loop is not called this round
      for (const listener of [...listeners]) {
        listener({ removed });
      }
    },
  };
}

describe('presenterRouting', () => {
  // Breaks if a route's presentIn or label is dropped, or a route holds the
  // form or its answers with no dep that says so, as a type passing neither
  // would.
  it.each<{
    case: string;
    route: PresenterRoute | null;
    hold?: () => boolean;
    holdAnswers?: () => boolean;
    expected: unknown;
  }>([
    { case: 'no route', route: null, expected: null },
    {
      case: 'a route with no hold deps',
      route: ROUTE,
      expected: {
        presentIn: 'mgr',
        label: 'L worker',
        hold: false,
        holdAnswers: false,
      },
    },
    {
      case: 'a hold dep that holds',
      route: ROUTE,
      hold: () => true,
      expected: {
        presentIn: 'mgr',
        label: 'L worker',
        hold: true,
        holdAnswers: false,
      },
    },
    {
      case: 'a holdAnswers dep that holds',
      route: ROUTE,
      holdAnswers: () => true,
      expected: {
        presentIn: 'mgr',
        label: 'L worker',
        hold: false,
        holdAnswers: true,
      },
    },
  ])(
    'presenterRouting_RouteOrNone_RoutesWithLabelAndHolds: $case',
    ({ route, hold, holdAnswers, expected }) => {
      const routing = presenterRouting<string>({
        routes: fakeRoutes(route).routes,
        label: (owner) => `L ${owner}`,
        ...(hold === undefined ? {} : { hold }),
        ...(holdAnswers === undefined ? {} : { holdAnswers }),
      });

      expect(routing.routeOf('worker', 'form')).toEqual(expected);
    },
  );

  // Breaks if a held submit is not passed on to the dep.
  it('presenterRouting_AnswersHeld_PassesEachOn', () => {
    const heard: HeldAgentAnswers<string, string>[] = [];
    const routing = presenterRouting<string, string>({
      routes: fakeRoutes(ROUTE).routes,
      label: (owner) => owner,
      answersHeld: (answers) => heard.push(answers),
    });
    const answers = {
      formId: 'f1',
      ownerSessionId: 'worker',
      form: 'form',
      body: 'picked',
      answeredAt: null,
    };

    routing.answersHeld(answers);

    expect(heard).toEqual([answers]);
  });

  // Breaks if a route's plugin stopping at quit reads as its manager gone,
  // which would free every held form as the app closes.
  it('presenterRouting_RouteRemoved_IsNotAChange', () => {
    const routes = fakeRoutes(ROUTE);
    const routing = presenterRouting<string>({
      routes: routes.routes,
      label: (owner) => owner,
    });
    const heard: string[] = [];
    routing.onChanged(() => heard.push('changed'));

    routes.changed(true);

    expect(heard).toEqual([]);
  });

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
      // oxlint-disable-next-line unicorn/no-useless-spread -- a snapshot, so a listener added during the loop is not called this round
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
