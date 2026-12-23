import { describe, expect, it } from 'vitest';
import type { EventData, MailKind, SendResult } from '../../mailbox/contract';
import { createRoleNotes } from './role-notes';

const TAGGED =
  'This session is now a manager. Its rules come in the pinned instructions note, in this turn or a later one.';

const UNTAGGED =
  'This session is no longer a manager: the manager rules above no longer apply.';

// A mailbox send, as [its recipients, its kind, its body, its data].
type Sent = [string, MailKind, string, EventData | null];

const TAG_SENT: Sent = [
  'r',
  'role-changed',
  TAGGED,
  { kind: 'role-changed', role: 'manager', isManager: true },
];

const UNTAG_SENT: Sent = [
  'r',
  'role-changed',
  UNTAGGED,
  { kind: 'role-changed', role: 'worker', isManager: false },
];

type Notes = ReturnType<typeof createRoleNotes>;

// Role notes over a fake mailbox that records each send. Row `r`'s process runs unless `resting`.
function roleNotesOver(options: { resting?: boolean }) {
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
    managerRole: () => 'manager',
    processRuns: () => options.resting !== true,
    title: (rowId) => rowId,
    log: () => undefined,
  });
  return { notes, sent };
}

describe('createRoleNotes', () => {
  // Breaks if a tag or untag of a running row is not told at once, or a resting row or a quiet change is sent a note.
  it.each<{
    given: string;
    resting?: boolean;
    steps: (notes: Notes) => void;
    sent: Sent[];
  }>([
    {
      given: 'a tag sends the tag note',
      steps: (notes) => notes.changed('r', 'manager', false),
      sent: [TAG_SENT],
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
      given: 'a tag then an untag sends both in order',
      steps: (notes) => {
        notes.changed('r', 'manager', false);
        notes.changed('r', 'worker', false);
      },
      sent: [TAG_SENT, UNTAG_SENT],
    },
  ])('changed_SendsTheRoleChange: $given', (test) => {
    const { notes, sent } = roleNotesOver({ resting: test.resting });

    test.steps(notes);

    expect(sent).toEqual(test.sent);
  });
});
