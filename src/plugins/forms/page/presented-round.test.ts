import { describe, expect, it } from 'vitest';
import type { FormBody } from '../contract';
import { presentedRoundOf } from './presented-round';
import { presentedRound } from './test-rounds';

describe('presentedRoundOf', () => {
  // Breaks if `leads` is dropped, so the Allow keeps the old popup order, or
  // set on a form that does not lead.
  it.each([
    { case: 'a form that does not lead', leads: {} },
    { case: 'a leading form', leads: { leads: true as const } },
  ])(
    'maps a presented form to its round, formId to roundId: $case',
    ({ leads }) => {
      const { round } = presentedRound('r1');
      const draft: FormBody = {
        note: 'half done',
        answers: [],
        finding_answers: [],
        notice_comments: [],
      };

      const mapped = presentedRoundOf({
        formId: 'r1',
        sessionId: 'app-1',
        ownerSessionId: 'app-2',
        label: 'project · r1 heading',
        ownerLabel: 'project · r1 heading',
        form: round,
        draft,
        ...leads,
      });

      expect(mapped).toStrictEqual({
        roundId: 'r1',
        sessionId: 'app-1',
        ownerSessionId: 'app-2',
        label: 'project · r1 heading',
        round,
        draft,
        ...leads,
      });
    },
  );
});
