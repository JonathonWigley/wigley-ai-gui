import { describe, expect, it } from 'vitest';
import {
  attachRefusal,
  type DomainStatus,
  type DomainStatusStep,
  domainPendingNote,
  LAUNCH_REFUSAL,
  NO_DOMAIN_STATUS,
  nextDomainStatus,
} from './domain-status';
import type { LedgersReadState } from './initiatives-watch';

// One step: how far the ledgers were read, and each manager row's domains.
type Step = [LedgersReadState, Record<string, readonly string[]>];

// Runs `steps` from `NO_DOMAIN_STATUS`, each from the status the one before left; the last step's result.
function runSteps(steps: readonly Step[]): DomainStatusStep {
  let status: DomainStatus = NO_DOMAIN_STATUS;
  let last: DomainStatusStep | null = null;
  for (const [ledgersRead, domainsByRow] of steps) {
    last = nextDomainStatus(status, domainsByRow, ledgersRead);
    status = last.status;
  }
  if (last === null) {
    throw new Error('no step');
  }
  return last;
}

describe('nextDomainStatus', () => {
  // Breaks if a failed read marks a row pending, a read in flight flips the pending state, a spell is told twice, or a
  // new spell is told nothing.
  it.each<{
    case: string;
    steps: Step[];
    pending: string[];
    tell: string[];
    ended: string[];
  }>([
    {
      case: 'a read finds an unbound manager',
      steps: [['read', { m: [] }]],
      pending: ['m'],
      tell: ['m'],
      ended: [],
    },
    {
      case: 'a read finds a bound manager',
      steps: [['read', { m: ['docs'] }]],
      pending: [],
      tell: [],
      ended: [],
    },
    {
      case: 'a second read of the same spell',
      steps: [
        ['read', { m: [] }],
        ['read', { m: [] }],
      ],
      pending: ['m'],
      tell: [],
      ended: [],
    },
    {
      case: 'a pending row while a read settles',
      steps: [
        ['read', { m: [] }],
        ['settling', { m: [] }],
      ],
      pending: ['m'],
      tell: [],
      ended: [],
    },
    {
      case: 'a pending row bound while a read settles',
      steps: [
        ['read', { m: [] }],
        ['settling', { m: ['docs'] }],
      ],
      pending: [],
      tell: [],
      ended: ['m'],
    },
    {
      case: 'settling first',
      steps: [['settling', { m: [] }]],
      pending: [],
      tell: [],
      ended: [],
    },
    {
      case: 'a read fails, then returns with the row still unbound',
      steps: [
        ['read', { m: [] }],
        ['unread', { m: [] }],
        ['read', { m: [] }],
      ],
      pending: ['m'],
      tell: [],
      ended: [],
    },
    {
      case: 'a pending row bound by a read',
      steps: [
        ['read', { m: [] }],
        ['read', { m: ['docs'] }],
      ],
      pending: [],
      tell: [],
      ended: ['m'],
    },
    {
      case: 'a pending row bound, then unbound again',
      steps: [
        ['read', { m: [] }],
        ['read', { m: ['docs'] }],
        ['read', { m: [] }],
      ],
      pending: ['m'],
      tell: ['m'],
      ended: [],
    },
    {
      case: 'a pending row untagged, then tagged again',
      steps: [
        ['read', { m: [] }],
        ['unread', {}],
        ['read', { m: [] }],
      ],
      pending: ['m'],
      tell: ['m'],
      ended: [],
    },
    {
      case: 'several managers, in key order',
      steps: [['read', { a: [], b: ['x'], c: [] }]],
      pending: ['a', 'c'],
      tell: ['a', 'c'],
      ended: [],
    },
    {
      case: 'unread first',
      steps: [['unread', { m: [] }]],
      pending: [],
      tell: [],
      ended: [],
    },
  ])('nextDomainStatus_PendingAndWhoIsTold ($case)', (test) => {
    const last = runSteps(test.steps);

    expect({
      pending: last.status.pending,
      tell: last.tell,
      ended: last.ended,
    }).toEqual({ pending: test.pending, tell: test.tell, ended: test.ended });
  });
});

describe('domainPendingNote', () => {
  // Breaks if the pinned text drifts from the one task 04's manager rules and the plan name.
  it('domainPendingNote_PinnedText', () => {
    expect(domainPendingNote('Docs')).toBe(
      'This session is a manager with no domain: no domain charter names its title, "Docs". Set up its domain with the user before any other work, as the manager rules\' § Setting up a domain says. Until a domain charter names this title, the app starts and attaches no workers for it.',
    );
  });

  // Breaks if a refusal text drifts from the one task 04's manager rules and the plan name.
  it('refusalTexts_Pinned', () => {
    expect({
      launch: LAUNCH_REFUSAL,
      attach: attachRefusal('Docs'),
    }).toEqual({
      launch:
        "This session is a manager with no domain, so it starts no workers yet. Set up its domain first, as the manager rules' § Setting up a domain says. If it was just bound, wait until the app's managers.domainPending state no longer lists this session, then try again.",
      attach:
        'Docs has no domain yet: it takes workers once its domain is set up and the app has read it',
    });
  });
});
