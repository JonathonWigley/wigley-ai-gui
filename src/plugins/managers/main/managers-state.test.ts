import { describe, expect, it } from 'vitest';
import {
  EMPTY_MANAGERS_STATE,
  type EndedManager,
  type ManagersState,
} from '../contract';
import {
  attach,
  ENDED_KEPT_MS,
  keepRows,
  launched,
  type ManagerEnding,
  publishedState,
  rowClosed,
  setWorkerRules,
  reconciled,
  roleApplied,
  toggleAnswers,
  tookOver,
  withoutStaleEnded,
} from './managers-state';

// Manager `m` (switch off) with workers `w1` and `w2`, manager `n` (switch on) with no workers, and `p` a plain row.
const STATE: ManagersState = {
  managers: {
    m: { answersForms: false, workerRules: '' },
    n: { answersForms: true, workerRules: '' },
  },
  workers: { w1: 'm', w2: 'm' },
  ended: {},
};

const RULES = 'Post to Docs first.';

// `STATE` with rules `m` set for its workers.
const WITH_RULES: ManagersState = {
  ...STATE,
  managers: {
    ...STATE.managers,
    m: { answersForms: false, workerRules: RULES },
  },
};

const ENDED_AT = '2026-11-20T10:00:00.000Z';

const ENDING: ManagerEnding = {
  title: 'Docs',
  hostSessionId: 'host-m',
  profile: 'work',
  endedAt: ENDED_AT,
};

// An ended manager with switch on and rules `R`, whose former workers are `w1` to `w4`.
const ENDED: EndedManager = {
  ...ENDING,
  answersForms: true,
  workerRules: 'R',
  workers: ['w1', 'w2', 'w3', 'w4'],
};

const noRowOpen = () => false;
const everyRowOpen = () => true;

describe('managers state', () => {
  it.each([
    {
      given:
        'a plain row taking the manager role is tagged with its switch off',
      rowId: 'p',
      role: 'manager',
      expected: {
        kind: 'changed',
        state: {
          ...STATE,
          managers: {
            ...STATE.managers,
            p: { answersForms: false, workerRules: '' },
          },
        },
        released: null,
      },
    },
    {
      given: 'a worker taking the manager role is detached first, then tagged',
      rowId: 'w1',
      role: 'manager',
      expected: {
        kind: 'changed',
        state: {
          managers: {
            ...STATE.managers,
            w1: { answersForms: false, workerRules: '' },
          },
          workers: { w2: 'm' },
          ended: {},
        },
        released: null,
      },
    },
    {
      given: 'a manager taking another role is untagged and releases 0',
      rowId: 'n',
      role: 'worker',
      expected: {
        kind: 'changed',
        state: {
          ...STATE,
          managers: { m: { answersForms: false, workerRules: '' } },
        },
        released: { managerId: 'n', workers: 0 },
      },
    },
    {
      given: 'a manager losing its role is untagged with both links',
      rowId: 'm',
      role: null,
      expected: {
        kind: 'changed',
        state: {
          managers: { n: { answersForms: true, workerRules: '' } },
          workers: {},
          ended: {},
        },
        released: { managerId: 'm', workers: 2 },
      },
    },
    {
      given: 'a manager keeping the manager role is the same',
      rowId: 'm',
      role: 'manager',
      expected: { kind: 'same' },
    },
    {
      given: 'a plain row taking another role is the same',
      rowId: 'p',
      role: 'reviewer',
      expected: { kind: 'same' },
    },
  ])(
    'roleApplied_TagsUntagsOrDetachesFirst: $given',
    ({ rowId, role, expected }) => {
      expect(roleApplied(STATE, rowId, role, 'manager')).toEqual(expected);
    },
  );

  it.each<{
    given: string;
    rowId: string;
    role: string | null;
    expected: ReturnType<typeof reconciled>['kind'];
  }>([
    {
      given: 'a manager saved with no role takes the role',
      rowId: 'm',
      role: null,
      expected: 'takes-role',
    },
    {
      given: 'a manager with another role is untagged',
      rowId: 'm',
      role: 'worker',
      expected: 'changed',
    },
    {
      given: 'a plain row with the manager role is tagged',
      rowId: 'p',
      role: 'manager',
      expected: 'changed',
    },
    {
      given: 'a plain row with no role is the same',
      rowId: 'p',
      role: null,
      expected: 'same',
    },
  ])('reconciled_FollowsTheRole: $given', ({ rowId, role, expected }) => {
    expect(reconciled(STATE, rowId, role, 'manager').kind).toBe(expected);
  });

  it.each([
    {
      given: 'a manager naming itself is refused as self before is-a-manager',
      rowId: 'm',
      managerId: 'm',
      expected: { kind: 'refused', refusal: 'self' },
    },
    {
      given: 'a manager cannot become a worker',
      rowId: 'n',
      managerId: 'm',
      expected: { kind: 'refused', refusal: 'is-a-manager' },
    },
    {
      given: 'a row that is no manager cannot take workers',
      rowId: 'p',
      managerId: 'w1',
      expected: { kind: 'refused', refusal: 'not-a-manager' },
    },
    {
      given: 'a plain row links',
      rowId: 'p',
      managerId: 'n',
      expected: {
        kind: 'changed',
        state: { ...STATE, workers: { ...STATE.workers, p: 'n' } },
        released: null,
      },
    },
    {
      given: 'a worker moves to another manager',
      rowId: 'w1',
      managerId: 'n',
      expected: {
        kind: 'changed',
        state: { ...STATE, workers: { w1: 'n', w2: 'm' } },
        released: null,
      },
    },
    {
      given: 'a worker attached to its own manager again',
      rowId: 'w1',
      managerId: 'm',
      expected: { kind: 'same' },
    },
    {
      given: 'a worker detaches',
      rowId: 'w1',
      managerId: null,
      expected: {
        kind: 'changed',
        state: { ...STATE, workers: { w2: 'm' } },
        released: null,
      },
    },
    {
      given: 'a row with no link detaches',
      rowId: 'p',
      managerId: null,
      expected: { kind: 'same' },
    },
  ])('attach_RefusesOrLinks: $given', ({ rowId, managerId, expected }) => {
    expect(attach(STATE, rowId, managerId)).toEqual(expected);
  });

  it.each([
    {
      given: 'a manager starter links the new row',
      rowId: 'new',
      startedBy: 'n',
      expected: {
        kind: 'changed',
        state: { ...STATE, workers: { ...STATE.workers, new: 'n' } },
        released: null,
      },
    },
    {
      given: 'a worker starter links nothing',
      rowId: 'new',
      startedBy: 'w1',
      expected: { kind: 'same' },
    },
    {
      given: 'an unknown starter links nothing',
      rowId: 'new',
      startedBy: 'p',
      expected: { kind: 'same' },
    },
    {
      given: 'a new row that is already a manager stays one',
      rowId: 'n',
      startedBy: 'm',
      expected: { kind: 'same' },
    },
  ])(
    'launched_LinksOnlyUnderAManager: $given',
    ({ rowId, startedBy, expected }) => {
      expect(launched(STATE, rowId, startedBy)).toEqual(expected);
    },
  );

  // Breaks if a manager's close records no ended entry, records one when `ending` is null, records a worker it did
  // not hold or the switch and rules of another manager, or keeps its links.
  it.each<{
    given: string;
    state: ManagersState;
    rowId: string;
    ending: ManagerEnding | null;
    expected: ReturnType<typeof rowClosed>;
  }>([
    {
      given: 'a manager with an ending records it and releases its workers',
      state: WITH_RULES,
      rowId: 'm',
      ending: ENDING,
      expected: {
        kind: 'changed',
        state: {
          managers: { n: { answersForms: true, workerRules: '' } },
          workers: {},
          ended: {
            m: {
              ...ENDING,
              answersForms: false,
              workerRules: RULES,
              workers: ['w1', 'w2'],
            },
          },
        },
        released: { managerId: 'm', workers: 2 },
      },
    },
    {
      given: 'a manager with no ending records nothing',
      state: {
        managers: { m: { answersForms: false, workerRules: '' } },
        workers: { w1: 'm' },
        ended: {},
      },
      rowId: 'm',
      ending: null,
      expected: {
        kind: 'changed',
        state: EMPTY_MANAGERS_STATE,
        released: { managerId: 'm', workers: 1 },
      },
    },
    {
      given: 'a worker loses its link and releases nothing',
      state: STATE,
      rowId: 'w2',
      ending: ENDING,
      expected: {
        kind: 'changed',
        state: { ...STATE, workers: { w1: 'm' } },
        released: null,
      },
    },
    {
      given: 'an unknown row changes nothing',
      state: STATE,
      rowId: 'p',
      ending: ENDING,
      expected: { kind: 'same' },
    },
  ])(
    'rowClosed_RecordsReleasesOrUnlinks: $given',
    ({ state, rowId, ending, expected }) => {
      expect(rowClosed(state, rowId, ending)).toEqual(expected);
    },
  );

  it.each([
    {
      given: 'a gone manager takes its live worker link with it',
      state: {
        managers: { m: { answersForms: false, workerRules: '' } },
        workers: { w1: 'm' },
        ended: {},
      },
      live: ['w1'],
      expected: { state: EMPTY_MANAGERS_STATE, dropped: 2 },
    },
    {
      given: 'a gone worker loses its link',
      state: STATE,
      live: ['m', 'n', 'w2'],
      expected: { state: { ...STATE, workers: { w2: 'm' } }, dropped: 1 },
    },
    {
      given: 'all rows live keep the state',
      state: STATE,
      live: ['m', 'n', 'w1', 'w2'],
      expected: { state: STATE, dropped: 0 },
    },
  ])('keepRows_DropsGoneRows: $given', ({ state, live, expected }) => {
    expect(keepRows(state, (rowId) => live.includes(rowId))).toEqual(expected);
  });

  // Breaks if the prune drops an entry at the kept edge, keeps one past it, or measures from the wrong end.
  it.each<{ given: string; endedAgo: number; kept: boolean }>([
    { given: 'one ended a day ago is kept', endedAgo: 86_400_000, kept: true },
    { given: 'one at the edge is kept', endedAgo: ENDED_KEPT_MS, kept: true },
    {
      given: 'one past the edge is dropped',
      endedAgo: ENDED_KEPT_MS + 1,
      kept: false,
    },
  ])('withoutStaleEnded_DropsOld: $given', ({ endedAgo, kept }) => {
    const now = Date.parse(ENDED_AT) + endedAgo;
    const state: ManagersState = { ...STATE, ended: { e: ENDED } };

    expect(withoutStaleEnded(state, now)).toEqual(
      kept ? state : { ...STATE, ended: {} },
    );
  });

  it.each([
    {
      given: 'a manager with the switch off turns it on',
      rowId: 'm',
      expected: {
        kind: 'changed',
        state: {
          ...STATE,
          managers: {
            m: { answersForms: true, workerRules: '' },
            n: { answersForms: true, workerRules: '' },
          },
        },
        released: null,
      },
    },
    {
      given: 'a manager with the switch on turns it off',
      rowId: 'n',
      expected: {
        kind: 'changed',
        state: {
          ...STATE,
          managers: {
            m: { answersForms: false, workerRules: '' },
            n: { answersForms: false, workerRules: '' },
          },
        },
        released: null,
      },
    },
    {
      given: 'a worker is refused',
      rowId: 'w1',
      expected: { kind: 'refused', refusal: 'not-a-manager' },
    },
  ])('toggleAnswers_FlipsOrRefuses: $given', ({ rowId, expected }) => {
    expect(toggleAnswers(STATE, rowId)).toEqual(expected);
  });

  // Breaks if the flip drops the manager's worker rules.
  it('toggleAnswers_KeepsTheRules', () => {
    const outcome = toggleAnswers(WITH_RULES, 'm');

    expect(outcome.kind === 'changed' && outcome.state.managers.m).toEqual({
      answersForms: true,
      workerRules: RULES,
    });
  });

  it.each([
    {
      given: 'a manager sets its rules',
      state: STATE,
      managerId: 'm',
      rules: RULES,
      expected: { kind: 'changed', state: WITH_RULES, released: null },
    },
    {
      given: 'a manager clears its rules',
      state: WITH_RULES,
      managerId: 'm',
      rules: '',
      expected: { kind: 'changed', state: STATE, released: null },
    },
    {
      given: 'the same rules again',
      state: WITH_RULES,
      managerId: 'm',
      rules: RULES,
      expected: { kind: 'same' },
    },
    {
      given: 'a worker is refused',
      state: STATE,
      managerId: 'w1',
      rules: RULES,
      expected: { kind: 'refused', refusal: 'not-a-manager' },
    },
  ])(
    'setWorkerRules_SetsClearsOrRefuses: $given',
    ({ state, managerId, rules, expected }) => {
      expect(setWorkerRules(state, managerId, rules)).toEqual(expected);
    },
  );

  // Breaks if a link of another manager moves, a link of `from` stays, the caller keeps its own switch or rules, `from`
  // loses its entry before its close, an ended `from` re-links a closed row, a manager or a linked row, keeps its
  // entry, or a refusal is checked in the wrong place.
  it.each<{
    given: string;
    state: ManagersState;
    managerId: string;
    fromId: string;
    isOpen?: (rowId: string) => boolean;
    expected: ReturnType<typeof tookOver>;
  }>([
    {
      given: 'moves and copies',
      state: {
        managers: {
          m1: { answersForms: true, workerRules: 'R' },
          m2: { answersForms: false, workerRules: '' },
          m3: { answersForms: false, workerRules: '' },
        },
        workers: { w1: 'm1', w2: 'm1', w3: 'm2', w4: 'm3' },
        ended: {},
      },
      managerId: 'm2',
      fromId: 'm1',
      expected: {
        kind: 'changed',
        state: {
          managers: {
            m1: { answersForms: true, workerRules: 'R' },
            m2: { answersForms: true, workerRules: 'R' },
            m3: { answersForms: false, workerRules: '' },
          },
          workers: { w1: 'm2', w2: 'm2', w3: 'm2', w4: 'm3' },
          ended: {},
        },
        released: null,
      },
    },
    {
      given: 'no workers',
      state: {
        managers: {
          m1: { answersForms: false, workerRules: 'R' },
          m2: { answersForms: false, workerRules: '' },
        },
        workers: {},
        ended: {},
      },
      managerId: 'm2',
      fromId: 'm1',
      expected: {
        kind: 'changed',
        state: {
          managers: {
            m1: { answersForms: false, workerRules: 'R' },
            m2: { answersForms: false, workerRules: 'R' },
          },
          workers: {},
          ended: {},
        },
        released: null,
      },
    },
    {
      given: 'nothing to change',
      state: {
        managers: {
          m1: { answersForms: false, workerRules: '' },
          m2: { answersForms: false, workerRules: '' },
        },
        workers: {},
        ended: {},
      },
      managerId: 'm2',
      fromId: 'm1',
      expected: { kind: 'same' },
    },
    {
      given: 'an ended from re-links its open, free former workers',
      state: {
        managers: {
          m2: { answersForms: false, workerRules: '' },
          w3: { answersForms: false, workerRules: '' },
          m3: { answersForms: false, workerRules: '' },
        },
        workers: { w4: 'm3', w5: 'm2' },
        ended: { e: ENDED, other: { ...ENDED, workers: [] } },
      },
      managerId: 'm2',
      fromId: 'e',
      isOpen: (rowId) => rowId !== 'w2',
      expected: {
        kind: 'changed',
        state: {
          managers: {
            m2: { answersForms: true, workerRules: 'R' },
            w3: { answersForms: false, workerRules: '' },
            m3: { answersForms: false, workerRules: '' },
          },
          workers: { w1: 'm2', w4: 'm3', w5: 'm2' },
          ended: { other: { ...ENDED, workers: [] } },
        },
        released: null,
      },
    },
    {
      given: 'an ended from with no open former worker still takes the rules',
      state: { ...STATE, ended: { e: ENDED } },
      managerId: 'n',
      fromId: 'e',
      isOpen: noRowOpen,
      expected: {
        kind: 'changed',
        state: {
          ...STATE,
          managers: {
            ...STATE.managers,
            n: { answersForms: true, workerRules: 'R' },
          },
        },
        released: null,
      },
    },
    {
      given: 'itself',
      state: STATE,
      managerId: 'm',
      fromId: 'm',
      expected: { kind: 'refused', refusal: 'self' },
    },
    {
      given: 'from neither a manager nor ended',
      state: STATE,
      managerId: 'm',
      fromId: 'p',
      expected: { kind: 'refused', refusal: 'not-a-manager' },
    },
    {
      given: 'caller no manager',
      state: STATE,
      managerId: 'p',
      fromId: 'm',
      expected: { kind: 'refused', refusal: 'not-a-manager' },
    },
    {
      given: 'caller no manager, from ended',
      state: { ...STATE, ended: { e: ENDED } },
      managerId: 'p',
      fromId: 'e',
      expected: { kind: 'refused', refusal: 'not-a-manager' },
    },
  ])(
    'tookOver_MovesLinksAndCopiesTheRules: $given',
    ({ state, managerId, fromId, isOpen, expected }) => {
      expect(
        tookOver(state, managerId, fromId, isOpen ?? everyRowOpen),
      ).toEqual(expected);
    },
  );

  it('publishedState_DemoReplacesReal', () => {
    const demo: ManagersState = {
      managers: {
        n: { answersForms: false, workerRules: '' },
        d: { answersForms: true, workerRules: '' },
      },
      workers: { w1: 'd', dw: 'd' },
      ended: {},
    };

    expect({
      none: publishedState(STATE, null),
      demo: publishedState(STATE, demo),
    }).toEqual({
      none: STATE,
      demo,
    });
  });

  it('every function leaves its input unchanged', () => {
    const withEnded: ManagersState = { ...STATE, ended: { e: ENDED } };
    const before = structuredClone(withEnded);

    roleApplied(withEnded, 'm', null, 'manager');
    roleApplied(withEnded, 'w1', 'manager', 'manager');
    reconciled(withEnded, 'm', 'worker', 'manager');
    attach(withEnded, 'p', 'm');
    attach(withEnded, 'w1', null);
    toggleAnswers(withEnded, 'm');
    setWorkerRules(withEnded, 'm', RULES);
    tookOver(withEnded, 'n', 'm', everyRowOpen);
    tookOver(withEnded, 'n', 'e', everyRowOpen);
    launched(withEnded, 'new', 'm');
    rowClosed(withEnded, 'm', ENDING);
    keepRows(withEnded, () => false);
    withoutStaleEnded(withEnded, Number.MAX_SAFE_INTEGER);
    publishedState(withEnded, withEnded);

    expect(withEnded).toEqual(before);
  });
});
