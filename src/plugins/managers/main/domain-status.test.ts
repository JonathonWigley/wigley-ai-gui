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

// One step: whether a good list has gone through, and each manager row's domains in the last good list.
type Step = [boolean, Record<string, readonly string[]>];

// Runs `steps` from `NO_DOMAIN_STATUS`, each from the status the one before left; the last step's result.
function runSteps(steps: readonly Step[]): DomainStatusStep {
  let status: DomainStatus = NO_DOMAIN_STATUS;
  let last: DomainStatusStep | null = null;
  for (const [isListed, domainsByRow] of steps) {
    last = nextDomainStatus(status, domainsByRow, isListed);
    status = last.status;
  }
  if (last === null) {
    throw new Error('no step');
  }
  return last;
}

describe('nextDomainStatus', () => {
  // Breaks if a row is pending before the first good list, a spell is told twice or a new spell told nothing, a
  // binding's end is missed or logged twice, or a row that stops being a manager is never told again.
  it.each<{
    case: string;
    steps: Step[];
    pending: string[];
    tell: string[];
    ended: string[];
  }>([
    {
      case: 'before the first good list',
      steps: [[false, { m: [] }]],
      pending: [],
      tell: [],
      ended: [],
    },
    {
      case: 'a good list finds unbound managers, in key order',
      steps: [[true, { a: [], b: ['x'], c: [] }]],
      pending: ['a', 'c'],
      tell: ['a', 'c'],
      ended: [],
    },
    {
      case: 'the same spell stepped again, as a failed list after a good one does',
      steps: [
        [true, { m: [] }],
        [true, { m: [] }],
      ],
      pending: ['m'],
      tell: [],
      ended: [],
    },
    {
      case: 'a pending row bound',
      steps: [
        [true, { m: [] }],
        [true, { m: ['docs'] }],
      ],
      pending: [],
      tell: [],
      ended: ['m'],
    },
    {
      case: 'a bound row stepped again',
      steps: [
        [true, { m: [] }],
        [true, { m: ['docs'] }],
        [true, { m: ['docs'] }],
      ],
      pending: [],
      tell: [],
      ended: [],
    },
    {
      case: 'a pending row bound, then unbound again',
      steps: [
        [true, { m: [] }],
        [true, { m: ['docs'] }],
        [true, { m: [] }],
      ],
      pending: ['m'],
      tell: ['m'],
      ended: [],
    },
    {
      case: 'a pending row untagged, then tagged again',
      steps: [
        [true, { m: [] }],
        [true, {}],
        [true, { m: [] }],
      ],
      pending: ['m'],
      tell: ['m'],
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
      'This session is a manager with no domain: no domain charter names its title, "Docs". Set up its domain with the user before any other work, as the manager rules\' `manager-reference/domains.md` § Setting up a domain says. Until a domain charter names this title, the app starts and attaches no workers for it.',
    );
  });

  // Breaks if a refusal text drifts from the one task 04's manager rules and the plan name.
  it('refusalTexts_Pinned', () => {
    expect({
      launch: LAUNCH_REFUSAL,
      attach: attachRefusal('Docs'),
    }).toEqual({
      launch:
        "This session is a manager with no domain, so it starts no workers yet. Set up its domain first, as the manager rules' `manager-reference/domains.md` § Setting up a domain says. If it was just bound, wait until the app's managers.domainPending state no longer lists this session, then try again.",
      attach:
        'Docs has no domain yet: it takes workers once its domain is set up and the app has read it',
    });
  });
});
