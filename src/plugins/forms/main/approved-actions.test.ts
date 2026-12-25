import { describe, expect, it } from 'vitest';
import type { SavedAgentForm } from '../../../shared/agent-forms/form-store';
import type { FormBody } from '../contract';
import { BUILT_IN_KINDS } from './kinds/formats';
import { approvedActionsOfRecord } from './round';

const ACTION = 'push main past PR protection';

const ROUND_ARGS = {
  heading: 'Push the fix',
  overview: 'The fix is ready on main.',
  questions: [
    {
      title: 'Push',
      summary: 'Whether main goes out now.',
      context: 'Main needs a PR.',
      choices: ['Push now', 'Open a PR'],
      recommend: 1,
      rationale: 'The user holds the bypass.',
      approves: [{ choice: 1, action: ACTION }],
    },
  ],
};

function bodyPicking(choice: number): FormBody {
  return {
    note: '',
    answers: [
      {
        index: 1,
        choice,
        not_applicable: false,
        notes: '',
        dont_ask: false,
        dont_ask_reason: '',
      },
    ],
    finding_answers: [],
  };
}

function savedForm(fields: Partial<SavedAgentForm>): SavedAgentForm {
  return {
    id: 'f1',
    fingerprint: 'fp',
    args: ROUND_ARGS,
    body: bodyPicking(1),
    outcome: 'submitted',
    returned: true,
    auto_answered: false,
    answered_by: 'user',
    reviewed_by: null,
    review: null,
    sent_back: [],
    rework: null,
    cancelled_by: null,
    session_id: 'h1',
    row_id: 'row-1',
    project_dir: '/work',
    tool_use_id: null,
    created: 1,
    updated: 2,
    at_once: false,
    finished: 2,
    message_posted: true,
    answers_held_at: null,
    shown_to_user: false,
    fields: {},
    pages: {},
    page_pictures: {},
    ...fields,
  };
}

describe('approvedActionsOfRecord', () => {
  it.each([
    {
      case: 'a user submit with the tagged pick',
      record: savedForm({}),
      actions: [ACTION],
    },
    {
      case: 'a user submit with an untagged pick',
      record: savedForm({ body: bodyPicking(2) }),
      actions: [],
    },
    {
      case: "a reviewer's answers",
      record: savedForm({ answered_by: 'reviewer' }),
      actions: [],
    },
    {
      case: 'an auto-answered form',
      record: savedForm({ auto_answered: true }),
      actions: [],
    },
    {
      case: 'a cancelled form',
      record: savedForm({ outcome: 'cancelled' }),
      actions: [],
    },
    {
      case: 'args the round parser rejects',
      record: savedForm({ args: 'not a round' }),
      actions: [],
    },
  ])(
    'approvedActionsOfRecord_ReadsTheUserSubmit: $case',
    ({ record, actions }) => {
      expect(approvedActionsOfRecord(BUILT_IN_KINDS, record)).toEqual(actions);
    },
  );
});
