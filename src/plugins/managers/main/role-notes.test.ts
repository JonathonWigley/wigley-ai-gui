import { describe, expect, it } from 'vitest';
import type { MessageNotice } from '../../../contracts/agent';
import { createRoleNotes } from './role-notes';

const RULES = 'Review every worker form.';

const PINNED = '# Manager rules\n\nPass each held form.';

const TAGGED_HEAD =
  'This session is now a manager. Its manager rules, pinned at its next process start:';

const TAGGED_WITH_RULES = `${TAGGED_HEAD}\n\n${RULES}\n\n${PINNED}`;

const UNTAGGED =
  'This session is no longer a manager: the manager rules above no longer apply.';

// A message the fake chat's turn took, as [row id, text].
type Sent = [string, string];

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

type Notes = ReturnType<typeof createRoleNotes>;

// Role notes over a fake chat whose `sendIntoTurn` joins a running turn and refuses otherwise, recording each message
// it took in `sent` and its notice in `notices`; with `refusesFirst` the first call resolves false at `refuse()`, as a
// turn that ended before the write landed. The `manager` role holds `rules`, every other role none, and the app's
// manager rules read as `pinned`. Row `r`'s process runs unless `resting`. `turnStarts` runs chat's turn start for a
// row, which marks its turn running.
function roleNotesOver(
  rules: string | null,
  pinned: string | null = PINNED,
  options: { resting?: boolean; refusesFirst?: boolean } = {},
) {
  const sent: Sent[] = [];
  const notices: (MessageNotice | undefined)[] = [];
  const running = new Set<string>();
  let refusesNext = options.refusesFirst === true;
  let refuse: () => void = () => undefined;
  const refused = new Promise<void>((resolve) => {
    refuse = resolve;
  });
  let turnStarted: ((rowId: string) => void) | null = null;
  const notes = createRoleNotes({
    chat: {
      sendIntoTurn: async (rowId, message) => {
        if (refusesNext) {
          refusesNext = false;
          await refused;
          return false;
        }
        if (!running.has(rowId)) {
          return false;
        }
        sent.push([rowId, message.text]);
        notices.push(message.notice);
        return true;
      },
      roleRules: async (role) => (role === 'manager' ? rules : null),
    },
    managerRole: () => 'manager',
    managerRules: async () => pinned,
    processRuns: () => options.resting !== true,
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
    now: () => 1000,
    log: () => undefined,
  });
  return {
    notes,
    sent,
    notices,
    run: (rowId: string) => running.add(rowId),
    stop: (rowId: string) => running.delete(rowId),
    refuse: () => refuse(),
    turnStarts: async (rowId: string) => {
      running.add(rowId);
      turnStarted?.(rowId);
      await settle();
    },
  };
}

describe('createRoleNotes', () => {
  // Each row's steps act on row `r`, whose process runs unless `resting`, then its turn starts twice.
  it.each<{
    given: string;
    rules?: string | null;
    pinned?: string | null;
    resting?: boolean;
    steps: (notes: Notes) => void;
    sent: Sent[];
  }>([
    {
      given:
        "a tag goes into the next turn once, with the role's rules then the app's",
      steps: (notes) => notes.changed('r', 'manager', false),
      sent: [['r', TAGGED_WITH_RULES]],
    },
    {
      given: "a role with no rules sends the app's rules alone",
      rules: null,
      steps: (notes) => notes.changed('r', 'manager', false),
      sent: [['r', `${TAGGED_HEAD}\n\n${PINNED}`]],
    },
    {
      given: "unread app rules leave the role's rules alone",
      pinned: null,
      steps: (notes) => notes.changed('r', 'manager', false),
      sent: [['r', `${TAGGED_HEAD}\n\n${RULES}`]],
    },
    {
      given: 'no rules at all sends the first line alone',
      rules: null,
      pinned: null,
      steps: (notes) => notes.changed('r', 'manager', false),
      sent: [['r', 'This session is now a manager.']],
    },
    {
      given: 'an untag goes into the next turn',
      steps: (notes) => notes.changed('r', 'worker', false),
      sent: [['r', UNTAGGED]],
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
      { resting: test.resting },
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
      atOnce: [['r', TAGGED_WITH_RULES]],
      sent: [['r', TAGGED_WITH_RULES]],
    });
  });

  // Breaks if a note whose running turn ended before the write landed is lost or sent as a message that wakes the
  // row, instead of owed to the next turn start, or if a change made while the write was unsettled is overwritten.
  it.each<{
    given: string;
    // Run on row `r` while the refused write is unsettled.
    meanwhile?: (notes: Notes) => void;
    sent: Sent[];
  }>([
    {
      given: 'the note goes at the next turn start',
      sent: [['r', TAGGED_WITH_RULES]],
    },
    {
      given: 'an untag while unsettled cancels it',
      meanwhile: (notes) => notes.changed('r', 'worker', false),
      sent: [['r', UNTAGGED]],
    },
    {
      given: 'a forget while unsettled drops it',
      meanwhile: (notes) => notes.forget('r'),
      sent: [],
    },
  ])('changed_TurnEndedBeforeTheWrite_OwesItAgain: $given', async (test) => {
    const fake = roleNotesOver(RULES, PINNED, { refusesFirst: true });
    fake.run('r');

    fake.notes.changed('r', 'manager', false);
    await settle();
    fake.stop('r');
    test.meanwhile?.(fake.notes);
    fake.refuse();
    await settle();
    const beforeTurn = [...fake.sent];
    await fake.turnStarts('r');
    await fake.turnStarts('r');

    expect({ beforeTurn, sent: fake.sent }).toEqual({
      beforeTurn: [],
      sent: test.sent,
    });
  });

  // Breaks if a change back after the tag's note went cancels the untag's, or either note goes without its notice.
  it('changed_UntagAfterTheTagWent_SendsTheUntag', async () => {
    const fake = roleNotesOver(RULES);

    fake.notes.changed('r', 'manager', false);
    await fake.turnStarts('r');
    fake.notes.changed('r', 'worker', false);
    await settle();

    expect({ sent: fake.sent, notices: fake.notices }).toEqual({
      sent: [
        ['r', TAGGED_WITH_RULES],
        ['r', UNTAGGED],
      ],
      notices: [
        {
          id: 'role:r:1000:0',
          from: 'Managers',
          kind: 'note',
          summary: 'now a manager',
        },
        {
          id: 'role:r:1000:1',
          from: 'Managers',
          kind: 'note',
          summary: 'no longer a manager',
        },
      ],
    });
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
