import { describe, expect, it } from 'vitest';
import { deferred } from '../../../shared/plugin-part-harness.test-support';
import type { CardId, Initiative } from '../contract';
import { createPlanLinks } from './plan-links';

const PLAN_A = '/r/docs/x/plan-a';
const PLAN_B = '/r/docs/x/plan-b';
const OTHER_CHECKOUT_A = '/w1/docs/x/plan-a';

type PlanCard = Pick<Initiative, 'id' | 'open' | 'ask' | 'plan'>;

const card = (
  id: CardId,
  plan: string | null,
  extra: Partial<PlanCard> = {},
): PlanCard => ({ id, open: true, ask: null, plan, ...extra });

const flush = () => new Promise<void>((settle) => setImmediate(settle));

const planNameOf = (folder: string) => folder.split('/').at(-1);

function setUp(
  options: {
    cards?: readonly PlanCard[];
    held?: Record<string, readonly CardId[]>;
    holdsMatches?: boolean;
    isUnlisted?: boolean;
  } = {},
) {
  const firstList = deferred<void>();
  if (options.isUnlisted !== true) {
    firstList.resolve();
  }
  let cards = options.cards ?? [
    card('d/I1', PLAN_A),
    card('d/I2', PLAN_A),
    card('d/I3', PLAN_B),
  ];
  const held = new Map(Object.entries(options.held ?? {}));
  const barred = new Set<string>();
  const linked: [string, readonly CardId[]][] = [];
  const plans: [CardId, string | null][] = [];
  const matches = new Map([
    [PLAN_A, deferred<void>()],
    [OTHER_CHECKOUT_A, deferred<void>()],
    [PLAN_B, deferred<void>()],
  ]);
  if (options.holdsMatches !== true) {
    for (const match of matches.values()) {
      match.resolve();
    }
  }
  const links = createPlanLinks({
    folders: {
      async matching(reported, folders) {
        await matches.get(reported)?.promise;
        return new Set(
          folders.filter(
            (folder) => planNameOf(folder) === planNameOf(reported),
          ),
        );
      },
    },
    wants: {
      cardsOf: (row) => held.get(row) ?? [],
      setPlan: (id, folder) => {
        plans.push([id, folder]);
      },
    },
    cards: () => cards,
    takesCards: (row) => !barred.has(row),
    link: (row, ids) => {
      linked.push([row, ids]);
      held.set(row, [...(held.get(row) ?? []), ...ids]);
    },
    firstListShown: firstList.promise,
  });
  return {
    links,
    linked,
    plans,
    held,
    barred,
    setCards: (next: readonly PlanCard[]) => {
      cards = next;
    },
    showFirstList: async (listed: readonly PlanCard[]) => {
      cards = listed;
      firstList.resolve();
      await flush();
    },
    endMatch: async (folder: string) => {
      matches.get(folder)?.resolve();
      await flush();
    },
  };
}

type SetUp = ReturnType<typeof setUp>;

async function reportThenClearPlans(world: SetUp, folder: string) {
  world.links.reported('s', folder);
  await flush();
  world.plans.splice(0);
}

describe('createPlanLinks', () => {
  it.each<{
    given: string;
    folder: string;
    cards?: readonly PlanCard[];
    held?: Record<string, readonly CardId[]>;
    linked: [string, readonly CardId[]][];
    plans: [CardId, string | null][];
  }>([
    {
      given: 'a folder two open cards name',
      folder: PLAN_A,
      held: { planner: ['d/I1'] },
      linked: [['s', ['d/I1', 'd/I2']]],
      plans: [
        ['d/I1', PLAN_A],
        ['d/I2', PLAN_A],
      ],
    },
    {
      given: 'the folder in another checkout',
      folder: OTHER_CHECKOUT_A,
      linked: [['s', ['d/I1', 'd/I2']]],
      plans: [
        ['d/I1', OTHER_CHECKOUT_A],
        ['d/I2', OTHER_CHECKOUT_A],
      ],
    },
    {
      given: 'a closed card and an ask card naming the folder',
      folder: PLAN_A,
      cards: [
        card('d/I1', PLAN_A, { open: false }),
        card('d/I2', PLAN_A, { ask: { kind: 'do', target: 'Sign in' } }),
      ],
      linked: [],
      plans: [],
    },
    {
      given: 'held cards naming no plan, one of them closed',
      folder: PLAN_A,
      cards: [
        card('d/I4', null),
        card('d/I5', PLAN_B, { open: false }),
        card('d/I1', PLAN_A),
      ],
      held: { s: ['d/I4', 'd/I5', 'd/I1'] },
      linked: [],
      plans: [
        ['d/I4', PLAN_A],
        ['d/I1', PLAN_A],
      ],
    },
  ])('reported_LinksAndSetsPlans: $given', async (row) => {
    const world = setUp({ cards: row.cards, held: row.held });

    world.links.reported('s', row.folder);
    await flush();

    expect({ linked: world.linked, plans: world.plans }).toEqual({
      linked: row.linked,
      plans: row.plans,
    });
  });

  it.each<{
    given: string;
    during(world: SetUp): void;
    linked: [string, readonly CardId[]][];
    plans: [CardId, string | null][];
  }>([
    {
      given: 'the session moving to another plan',
      during: ({ links }) => links.reported('s', PLAN_B),
      linked: [['s', ['d/I3']]],
      plans: [['d/I3', PLAN_B]],
    },
    {
      given: 'the session closing',
      during: ({ links }) => links.forget('s'),
      linked: [],
      plans: [],
    },
    {
      given: 'the session becoming a manager',
      during: ({ barred }) => {
        barred.add('s');
      },
      linked: [],
      plans: [],
    },
    {
      given: 'the app stopping',
      during: ({ links }) => links.dispose(),
      linked: [],
      plans: [],
    },
    {
      given: 'one card closing and one taking another plan',
      during: ({ setCards }) =>
        setCards([
          card('d/I1', PLAN_A, { open: false }),
          card('d/I2', PLAN_B),
          card('d/I6', PLAN_A),
        ]),
      linked: [['s', ['d/I6']]],
      plans: [['d/I6', PLAN_A]],
    },
    {
      given: 'the folder going',
      during: ({ links }) => links.gone('s'),
      linked: [['s', ['d/I1', 'd/I2']]],
      plans: [],
    },
  ])('matchEnds_After: $given', async (row) => {
    const world = setUp({ holdsMatches: true });
    world.links.reported('s', PLAN_A);

    row.during(world);
    await world.endMatch(PLAN_B);
    await world.endMatch(PLAN_A);

    expect({ linked: world.linked, plans: world.plans }).toEqual({
      linked: row.linked,
      plans: row.plans,
    });
  });

  it.each<{
    given: string;
    during?(world: SetUp): void;
    plans: [CardId, string | null][];
  }>([
    { given: 'the folder there', plans: [['d/I1', PLAN_A]] },
    {
      given: 'the folder gone before the list',
      during: ({ links }) => links.gone('s'),
      plans: [],
    },
  ])('reported_BeforeTheFirstList_LinksAfterIt: $given', async (row) => {
    const world = setUp({ cards: [], isUnlisted: true });
    world.links.reported('s', PLAN_A);
    await flush();

    row.during?.(world);
    await world.showFirstList([card('d/I1', PLAN_A), card('d/I3', PLAN_B)]);

    expect({ linked: world.linked, plans: world.plans }).toEqual({
      linked: [['s', ['d/I1']]],
      plans: row.plans,
    });
  });

  it('reported_ByARowThatTakesNoCards_DropsItsEarlierReport', async () => {
    const world = setUp();
    await reportThenClearPlans(world, PLAN_A);
    world.barred.add('s');

    world.links.reported('s', PLAN_B);
    world.barred.delete('s');
    world.links.gone('s');
    await flush();

    expect({ linked: world.linked, plans: world.plans }).toEqual({
      linked: [['s', ['d/I1', 'd/I2']]],
      plans: [],
    });
  });

  it.each<{
    given: string;
    act(world: SetUp): void | Promise<void>;
    plans: [CardId, string | null][];
  }>([
    {
      given: 'the folder gone, read gone again, then back',
      act: ({ links }) => {
        links.gone('s');
        links.gone('s');
        links.back('s', PLAN_A);
        links.back('s', PLAN_A);
      },
      plans: [
        ['d/I1', null],
        ['d/I2', null],
        ['d/I1', PLAN_A],
        ['d/I2', PLAN_A],
      ],
    },
    {
      given: 'a read with no gone before it',
      act: ({ links }) => links.back('s', PLAN_A),
      plans: [],
    },
    {
      given: 'the cards closed before the folder goes and comes back',
      act: ({ links, setCards }) => {
        setCards([
          card('d/I1', PLAN_A, { open: false }),
          card('d/I2', PLAN_A, { open: false }),
        ]);
        links.gone('s');
        links.back('s', PLAN_A);
      },
      plans: [],
    },
    {
      given: 'another session having set one card since',
      act: async ({ links, held, plans }) => {
        held.set('t', ['d/I1']);
        links.reported('t', PLAN_B);
        await flush();
        plans.splice(0);
        links.gone('s');
        links.back('s', PLAN_A);
      },
      plans: [
        ['d/I2', null],
        ['d/I2', PLAN_A],
      ],
    },
    {
      given: 'a card renumbered since',
      act: ({ links, held, setCards }) => {
        links.rename(new Map([['d/I2', 'd/I9']]));
        held.set('s', ['d/I1', 'd/I9']);
        setCards([card('d/I1', PLAN_A), card('d/I9', PLAN_A)]);
        links.gone('s');
      },
      plans: [
        ['d/I1', null],
        ['d/I9', null],
      ],
    },
    {
      given: 'a card linked later, beside a closed one',
      act: ({ links, held, setCards }) => {
        setCards([
          card('d/I1', PLAN_A),
          card('d/I7', null),
          card('d/I8', null, { open: false }),
        ]);
        held.set('s', ['d/I1', 'd/I7', 'd/I8']);
        links.linked('s', ['d/I7', 'd/I8']);
      },
      plans: [['d/I7', PLAN_A]],
    },
    {
      given: 'a card linked while the folder is gone',
      act: ({ links, held, setCards }) => {
        links.gone('s');
        setCards([card('d/I7', null)]);
        held.set('s', ['d/I7']);
        links.linked('s', ['d/I7']);
        links.back('s', PLAN_A);
      },
      plans: [
        ['d/I1', null],
        ['d/I2', null],
        ['d/I7', PLAN_A],
      ],
    },
    {
      given: 'a card linked to a session that reported nothing',
      act: ({ links, held }) => {
        held.set('t', ['d/I3']);
        links.linked('t', ['d/I3']);
      },
      plans: [],
    },
  ])('afterAReport_PlansFollow: $given', async (row) => {
    const world = setUp();
    await reportThenClearPlans(world, PLAN_A);

    await row.act(world);

    expect(world.plans).toEqual(row.plans);
  });
});
