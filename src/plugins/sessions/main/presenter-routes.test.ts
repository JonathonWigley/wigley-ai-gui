import { describe, expect, it } from 'vitest';
import type { PresenterRoute } from '../../../contracts/presenter-route';
import { createPresenterRoutes } from './presenter-routes';

const OWNER = 'owner';

function routeTo(presentIn: string): PresenterRoute {
  return { presentIn, reviews: true, answers: false, reviewNote: '' };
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
});
