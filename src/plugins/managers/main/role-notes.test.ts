import { describe, expect, it } from 'vitest';
import { createRoleNotes } from './role-notes';

const RULES = 'Review every worker form.';

const PINNED = '# Manager rules\n\nPass each held form.';

const TAGGED_HEAD =
  'This session is now a manager. Its manager rules, pinned at its next process start:';

const TAGGED_WITH_RULES = `${TAGGED_HEAD}\n\n${RULES}\n\n${PINNED}`;

const UNTAGGED =
  'This session is no longer a manager: the manager rules above no longer apply.';

// A message the fake chat took, as [row id, how, text].
type Sent = [string, 'intoTurn' | 'send', string];

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

type Notes = ReturnType<typeof createRoleNotes>;

// Role notes over a fake chat whose `sendIntoTurn` joins a running turn and refuses otherwise, recording each message
// it took or `send` got in `sent`; the `manager` role holds `rules`, every other role none, and the app's manager
// rules read as `pinned`. `turnStarts` runs chat's turn start for a row, which marks its turn running.
function roleNotesOver(rules: string | null, pinned: string | null = PINNED) {
  const sent: Sent[] = [];
  const running = new Set<string>();
  let turnStarted: ((rowId: string) => void) | null = null;
  const notes = createRoleNotes({
    chat: {
      sendIntoTurn: async (rowId, message) => {
        if (!running.has(rowId)) {
          return false;
        }
        sent.push([rowId, 'intoTurn', message.text]);
        return true;
      },
      send: async (rowId, message) => {
        sent.push([rowId, 'send', message.text]);
      },
      roleRules: async (role) => (role === 'manager' ? rules : null),
    },
    managerRole: () => 'manager',
    managerRules: async () => pinned,
    turnRuns: (rowId) => running.has(rowId),
    onTurnStarted(listener) {
      turnStarted = listener;
      return {
        dispose: () => {
          turnStarted = null;
        },
      };
    },
    title: (rowId) => rowId,
    log: () => undefined,
  });
  return {
    notes,
    sent,
    run: (rowId: string) => running.add(rowId),
    turnStarts: async (rowId: string) => {
      running.add(rowId);
      turnStarted?.(rowId);
      await settle();
    },
  };
}

describe('createRoleNotes', () => {
  // Each row's steps act on row `r`, then its turn starts twice.
  it.each<{
    given: string;
    rules?: string | null;
    pinned?: string | null;
    steps: (notes: Notes) => void;
    sent: Sent[];
  }>([
    {
      given:
        "a tag goes into the next turn once, with the role's rules then the app's",
      steps: (notes) => notes.changed('r', 'manager', false),
      sent: [['r', 'intoTurn', TAGGED_WITH_RULES]],
    },
    {
      given: "a role with no rules sends the app's rules alone",
      rules: null,
      steps: (notes) => notes.changed('r', 'manager', false),
      sent: [['r', 'intoTurn', `${TAGGED_HEAD}\n\n${PINNED}`]],
    },
    {
      given: "unread app rules leave the role's rules alone",
      pinned: null,
      steps: (notes) => notes.changed('r', 'manager', false),
      sent: [['r', 'intoTurn', `${TAGGED_HEAD}\n\n${RULES}`]],
    },
    {
      given: 'no rules at all sends the first line alone',
      rules: null,
      pinned: null,
      steps: (notes) => notes.changed('r', 'manager', false),
      sent: [['r', 'intoTurn', 'This session is now a manager.']],
    },
    {
      given: 'an untag goes into the next turn',
      steps: (notes) => notes.changed('r', 'worker', false),
      sent: [['r', 'intoTurn', UNTAGGED]],
    },
    {
      given: 'a tag then an untag before the turn sends nothing',
      steps: (notes) => {
        notes.changed('r', 'manager', false);
        notes.changed('r', 'worker', false);
      },
      sent: [],
    },
    {
      given: 'a quiet tag sends nothing',
      steps: (notes) => notes.changed('r', 'manager', true),
      sent: [],
    },
    {
      given: 'a quiet change cancels an owed tag',
      steps: (notes) => {
        notes.changed('r', 'manager', false);
        notes.changed('r', 'manager', true);
      },
      sent: [],
    },
    {
      given: 'a forgotten row is owed nothing',
      steps: (notes) => {
        notes.changed('r', 'manager', false);
        notes.forget('r');
      },
      sent: [],
    },
  ])('changed_SendsAtTheNextTurnStart: $given', async (test) => {
    const fake = roleNotesOver(
      test.rules === undefined ? RULES : test.rules,
      test.pinned === undefined ? PINNED : test.pinned,
    );

    test.steps(fake.notes);
    await settle();
    const beforeTurn = [...fake.sent];
    await fake.turnStarts('r');
    await fake.turnStarts('r');

    expect({ beforeTurn, sent: fake.sent }).toEqual({
      beforeTurn: [],
      sent: test.sent,
    });
  });

  // Breaks if a tag during a running turn waits for the next turn, or goes as a message of its own.
  it('changed_RunningTurn_SendsIntoItAtOnce', async () => {
    const fake = roleNotesOver(RULES);
    fake.run('r');

    fake.notes.changed('r', 'manager', false);
    await settle();
    const atOnce = [...fake.sent];
    await fake.turnStarts('r');

    expect({ atOnce, sent: fake.sent }).toEqual({
      atOnce: [['r', 'intoTurn', TAGGED_WITH_RULES]],
      sent: [['r', 'intoTurn', TAGGED_WITH_RULES]],
    });
  });

  // Breaks if a change back after the tag's note went cancels the untag's.
  it('changed_UntagAfterTheTagWent_SendsTheUntag', async () => {
    const fake = roleNotesOver(RULES);

    fake.notes.changed('r', 'manager', false);
    await fake.turnStarts('r');
    fake.notes.changed('r', 'worker', false);
    await settle();

    expect(fake.sent).toEqual([
      ['r', 'intoTurn', TAGGED_WITH_RULES],
      ['r', 'intoTurn', UNTAGGED],
    ]);
  });

  // Breaks if the dispose leaves chat's turn starts heard.
  it('dispose_StopsHearingTurnStarts', async () => {
    const fake = roleNotesOver(RULES);
    fake.notes.changed('r', 'manager', false);
    await settle();

    fake.notes.dispose();
    await fake.turnStarts('r');

    expect(fake.sent).toEqual([]);
  });
});
