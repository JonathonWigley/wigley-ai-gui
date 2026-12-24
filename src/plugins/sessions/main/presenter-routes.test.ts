import { describe, expect, it } from 'vitest';
import type { PresenterRoute } from '../../../contracts/presenter-route';
import type { PresenterChange } from '../contract';
import { createPresenterRoutes } from './presenter-routes';

const OWNER = 'owner';

function routeTo(presentIn: string): PresenterRoute {
  return { presentIn, reviews: true, hooks: [] };
}

type Answer = PresenterRoute | null | 'throws';

function routeAnswering(answer: Answer) {
  return () => {
    if (answer === 'throws') {
      throw new Error('route broke');
    }
    return answer;
  };
}

describe('presenter routes', () => {
  // Breaks if routes are asked in registration order, an owner's own session
  // counts as a presenter, or a throwing route stops the ask.
  it.each<{
    name: string;
    routes: Answer[];
    expected: PresenterRoute | null;
    expectedLog: string[];
  }>([
    { name: 'no route', routes: [], expected: null, expectedLog: [] },
    {
      name: 'A then B both answer',
      routes: [routeTo('a'), routeTo('b')],
      expected: routeTo('b'),
      expectedLog: [],
    },
    {
      name: 'B answers null',
      routes: [routeTo('a'), null],
      expected: routeTo('a'),
      expectedLog: [],
    },
    {
      name: 'B answers the owner',
      routes: [routeTo('a'), routeTo(OWNER)],
      expected: routeTo('a'),
      expectedLog: [],
    },
    {
      name: 'B throws',
      routes: [routeTo('a'), 'throws'],
      expected: routeTo('a'),
      expectedLog: ['presenter route failed: route broke'],
    },
  ])('presenterOf: $name', ({ routes, expected, expectedLog }) => {
    const logged: string[] = [];
    const presenters = createPresenterRoutes((line) => logged.push(line));
    for (const answer of routes) {
      presenters.add(routeAnswering(answer));
    }

    expect(presenters.presenterOf(OWNER)).toEqual(expected);
    expect(logged).toEqual(expectedLog);
  });

  // Breaks if a change fires nothing, a second dispose or a disposed route's
  // `changed()` fires again, a disposed listener still runs, or a throwing
  // listener stops the rest.
  it.each<{
    name: string;
    act(
      route: { changed(): void; dispose(): void },
      stopFirst: () => void,
    ): void;
    firstThrows?: boolean;
    expectedFirst: number;
    expectedSecond: number;
    expectedLog?: string[];
  }>([
    {
      name: 'changed() fires once',
      act: (route) => route.changed(),
      expectedFirst: 1,
      expectedSecond: 1,
    },
    {
      name: 'the first dispose fires once',
      act: (route) => route.dispose(),
      expectedFirst: 1,
      expectedSecond: 1,
    },
    {
      name: 'a second dispose and changed() after dispose fire nothing',
      act: (route) => {
        route.dispose();
        route.dispose();
        route.changed();
      },
      expectedFirst: 1,
      expectedSecond: 1,
    },
    {
      name: 'a disposed listener is not called',
      act: (route, stopFirst) => {
        stopFirst();
        route.changed();
      },
      expectedFirst: 0,
      expectedSecond: 1,
    },
    {
      name: 'a throwing listener is logged and the next still runs',
      act: (route) => route.changed(),
      firstThrows: true,
      expectedFirst: 1,
      expectedSecond: 1,
      expectedLog: ['presenter listener failed: listener broke'],
    },
  ])(
    'listeners: $name',
    ({ act, firstThrows, expectedFirst, expectedSecond, expectedLog }) => {
      const logged: string[] = [];
      const presenters = createPresenterRoutes((line) => logged.push(line));
      const route = presenters.add(() => null);
      let firstCalls = 0;
      let secondCalls = 0;
      const first = presenters.onChanged(() => {
        firstCalls++;
        if (firstThrows === true) {
          throw new Error('listener broke');
        }
      });
      presenters.onChanged(() => secondCalls++);

      act(route, () => first.dispose());

      expect([firstCalls, secondCalls]).toEqual([
        expectedFirst,
        expectedSecond,
      ]);
      expect(logged).toEqual(expectedLog ?? []);
    },
  );

  // Breaks if a form reopens before a held route can answer, a rejected load
  // leaves every form waiting, or a later hold drops an earlier one.
  it.each([
    { case: 'both resolve', firstRejects: false },
    { case: 'the first rejects', firstRejects: true },
  ])('ready waits for every hold: $case', async ({ firstRejects }) => {
    const presenters = createPresenterRoutes(() => undefined);
    const first = Promise.withResolvers<void>();
    const second = Promise.withResolvers<void>();
    presenters.hold(first.promise);
    presenters.hold(second.promise);
    let isReady = false;
    void presenters.ready().then(() => {
      isReady = true;
    });

    if (firstRejects) {
      first.reject(new Error('unread'));
    } else {
      first.resolve();
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(isReady).toBe(false);
    second.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(isReady).toBe(true);
  });

  it('ready settles at once with no hold', async () => {
    const presenters = createPresenterRoutes(() => undefined);

    await expect(presenters.ready()).resolves.toBeUndefined();
  });

  // Breaks if a quit or a reload takes the answer away, which frees every form
  // held for a manager and saves it as freed, or a parked route outlives the
  // load of the plugin that came back.
  it.each([
    { case: 'the load resolves', rejects: false },
    { case: 'the load rejects', rejects: true },
  ])(
    'a parked route answers until its plugin is back and has loaded: $case',
    async ({ rejects }) => {
      const presenters = createPresenterRoutes(() => undefined);
      const heard: PresenterChange[] = [];
      presenters.onChanged((change) => heard.push(change));
      const parked = presenters.add(routeAnswering(routeTo('manager')));
      const load = Promise.withResolvers<void>();

      parked.park();
      parked.changed();
      parked.dispose();
      expect(presenters.presenterOf(OWNER)).toEqual(routeTo('manager'));
      expect(heard).toEqual([]);

      presenters.add(() => null);
      presenters.hold(load.promise);
      expect(presenters.presenterOf(OWNER)).toEqual(routeTo('manager'));
      if (rejects) {
        load.reject(new Error('unread'));
      } else {
        load.resolve();
      }
      await presenters.ready();

      expect(presenters.presenterOf(OWNER)).toBeNull();
      expect(heard).toEqual([{ removed: true }]);
    },
  );

  // Breaks if a listener cannot tell a route's removal (its plugin switched
  // off) from a change, which would let a switch-off read as an unlink.
  it.each<{
    name: string;
    act(route: { changed(): void; dispose(): void }): void;
    expected: PresenterChange[];
  }>([
    {
      name: 'changed() is not a removal',
      act: (route) => route.changed(),
      expected: [{ removed: false }],
    },
    {
      name: 'the first dispose is a removal',
      act: (route) => route.dispose(),
      expected: [{ removed: true }],
    },
  ])('listeners hear removed: $name', ({ act, expected }) => {
    const presenters = createPresenterRoutes(() => undefined);
    const route = presenters.add(() => null);
    const heard: PresenterChange[] = [];
    presenters.onChanged((change) => heard.push(change));

    act(route);

    expect(heard).toEqual(expected);
  });
});
