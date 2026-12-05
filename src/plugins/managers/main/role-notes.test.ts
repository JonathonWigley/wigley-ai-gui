import { describe, expect, it } from 'vitest';
import type { EventData, MailKind, SendResult } from '../../mailbox/contract';
import { createRoleNotes } from './role-notes';

const RULES = 'Review every worker form.';

const PINNED = '# Manager rules\n\nPass each held form.';

const TAGGED_HEAD =
  'This session is now a manager. Its manager rules, pinned at its next process start:';

const TAGGED_WITH_RULES = `${TAGGED_HEAD}\n\n${RULES}\n\n${PINNED}`;

const UNTAGGED =
  'This session is no longer a manager: the manager rules above no longer apply.';

// A mailbox send, as [its recipients, its kind, its body, its data].
type Sent = [string, MailKind, string, EventData | null];

const TAGGED_DATA: EventData = {
  kind: 'role-changed',
  role: 'manager',
  isManager: true,
};

const UNTAGGED_DATA: EventData = {
  kind: 'role-changed',
  role: 'worker',
  isManager: false,
};

function tagged(text: string): Sent {
  return ['r', 'role-changed', text, TAGGED_DATA];
}

const UNTAG_SENT: Sent = ['r', 'role-changed', UNTAGGED, UNTAGGED_DATA];

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

type Notes = ReturnType<typeof createRoleNotes>;

// Role notes over a fake mailbox that records each send. The `manager` role holds `rules`, every other role none, and
// the app's manager rules read as `pinned`. Row `r`'s process runs unless `resting`.
function roleNotesOver(
  rules: string | null,
  pinned: string | null,
  options: { resting?: boolean },
) {
  const sent: Sent[] = [];
  const notes = createRoleNotes({
    mailbox: {
      send: async (request): Promise<SendResult> => {
        sent.push([
          request.to.join(','),
          request.kind,
          request.body,
          request.data,
        ]);
        return { ok: true, id: sent.length, receipts: Promise.resolve([]) };
      },
    },
    chat: {
      roleRules: async (role) => (role === 'manager' ? rules : null),
    },
    managerRole: () => 'manager',
    managerRules: async () => pinned,
    processRuns: () => options.resting !== true,
    title: (rowId) => rowId,
    log: () => undefined,
  });
  return { notes, sent };
}

describe('createRoleNotes', () => {
  // Breaks if a tag's note loses the role's or the app's rules, an untag's is not sent, a resting row or a quiet
  // change is sent a note, a change or forget during the tag's rules read lets the stale tag through, or a change back
  // after a note went cancels its own note.
  it.each<{
    given: string;
    rules?: string | null;
    pinned?: string | null;
    resting?: boolean;
    steps: (notes: Notes) => Promise<void> | void;
    sent: Sent[];
  }>([
    {
      given: "a tag sends the role's rules then the app's",
      steps: (notes) => notes.changed('r', 'manager', false),
      sent: [tagged(TAGGED_WITH_RULES)],
    },
    {
      given: "a role with no rules sends the app's rules alone",
      rules: null,
      steps: (notes) => notes.changed('r', 'manager', false),
      sent: [tagged(`${TAGGED_HEAD}\n\n${PINNED}`)],
    },
    {
      given: "unread app rules leave the role's rules alone",
      pinned: null,
      steps: (notes) => notes.changed('r', 'manager', false),
      sent: [tagged(`${TAGGED_HEAD}\n\n${RULES}`)],
    },
    {
      given: 'no rules at all sends the first line alone',
      rules: null,
      pinned: null,
      steps: (notes) => notes.changed('r', 'manager', false),
      sent: [tagged('This session is now a manager.')],
    },
    {
      given: 'an untag sends the untag note',
      steps: (notes) => notes.changed('r', 'worker', false),
      sent: [UNTAG_SENT],
    },
    {
      given: 'a tag of a resting row sends nothing',
      resting: true,
      steps: (notes) => notes.changed('r', 'manager', false),
      sent: [],
    },
    {
      given: 'an untag of a resting row sends nothing',
      resting: true,
      steps: (notes) => notes.changed('r', 'worker', false),
      sent: [],
    },
    {
      given: 'a quiet tag sends nothing',
      steps: (notes) => notes.changed('r', 'manager', true),
      sent: [],
    },
    {
      given: "a quiet change during the tag's read sends nothing",
      steps: (notes) => {
        notes.changed('r', 'manager', false);
        notes.changed('r', 'manager', true);
      },
      sent: [],
    },
    {
      given: "a forget during the tag's read sends nothing",
      steps: (notes) => {
        notes.changed('r', 'manager', false);
        notes.forget('r');
      },
      sent: [],
    },
    {
      given: "an untag during the tag's read sends only the untag",
      steps: (notes) => {
        notes.changed('r', 'manager', false);
        notes.changed('r', 'worker', false);
      },
      sent: [UNTAG_SENT],
    },
    {
      given: "an untag after the tag's note went sends both in order",
      steps: async (notes) => {
        notes.changed('r', 'manager', false);
        await settle();
        notes.changed('r', 'worker', false);
      },
      sent: [tagged(TAGGED_WITH_RULES), UNTAG_SENT],
    },
  ])('changed_SendsTheRoleChange: $given', async (test) => {
    const { notes, sent } = roleNotesOver(
      test.rules === undefined ? RULES : test.rules,
      test.pinned === undefined ? PINNED : test.pinned,
      { resting: test.resting },
    );

    await test.steps(notes);
    await settle();

    expect(sent).toEqual(test.sent);
  });
});
