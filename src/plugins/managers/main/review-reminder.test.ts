import { describe, expect, it } from 'vitest';
import { createSlotStore } from '../../../shared/state/slot-store';
import { formsHeldSlot, type HeldRound } from '../../forms/contract';
import type { SendResult } from '../../mailbox/contract';
import { createReviewReminder, reviewReminderText } from './review-reminder';

const flush = () => new Promise<void>((settle) => setImmediate(settle));

const TITLES: Record<string, string> = {
  m: 'Boss',
  w: 'Docs audit',
  v: 'Fix login',
};

function round(
  roundId: string,
  handedOffTurn: number | null,
  presentIn = 'm',
): HeldRound {
  return {
    roundId,
    presentIn,
    stop: 'before-user',
    heading: `Heading ${roundId}`,
    handedOffTurn,
  };
}

function due(roundId: string, workerId: string) {
  return {
    heading: `Heading ${roundId}`,
    workerRowId: workerId,
    workerTitle: TITLES[workerId],
    roundId,
  };
}

// A reminder sent, as [its recipients, its body, its rounds].
type Sent = [
  string,
  string,
  readonly { roundId: string; workerRowId: string; heading: string }[],
];

// The reminder to `managerId` naming `forms`.
function reminded(
  managerId: string,
  forms: readonly ReturnType<typeof due>[],
): Sent {
  return [
    managerId,
    reviewReminderText(forms),
    forms.map(({ roundId, workerRowId, heading }) => ({
      roundId,
      workerRowId,
      heading,
    })),
  ];
}

// The reminder over a real slot store's `forms.held`, with managers `m` and `n` in a `managers` set the rows can
// change, and a fake mailbox that records each `review-reminder` send, rejecting the first `rejects` calls.
function startReminder(options: { rejects?: number } = {}) {
  const managers = new Set(['m', 'n']);
  const store = createSlotStore(() => undefined);
  const held = store.publish(formsHeldSlot);
  const sent: Sent[] = [];
  const lines: string[] = [];
  let rejects = options.rejects ?? 0;
  const reminder = createReviewReminder({
    isManager: (rowId) => managers.has(rowId),
    held: store.read(formsHeldSlot, 'test'),
    mailbox: {
      send: async (request): Promise<SendResult> => {
        const rounds =
          request.data?.kind === 'review-reminder' ? request.data.rounds : [];
        sent.push([request.to.join(','), request.body, rounds]);
        if (rejects > 0) {
          rejects--;
          throw new Error('boom');
        }
        return { ok: true, id: sent.length, receipts: Promise.resolve([]) };
      },
    },
    title: (rowId) => TITLES[rowId] ?? rowId,
    log: (line) => lines.push(line),
  });
  return {
    held,
    managers,
    sent,
    lines,
    finish: async (sessionId: string, turn: number) => {
      reminder.finished({ sessionId, how: 'idle', turn });
      await flush();
    },
    rested: async (sessionId: string, turn: number) => {
      reminder.finished({ sessionId, how: 'rested', turn });
      await flush();
    },
    seed: async () => {
      reminder.seed();
      await flush();
    },
  };
}

type Reminder = ReturnType<typeof startReminder>;

describe('reviewReminderText', () => {
  // Breaks if the wording or the `; ` join drifts; the pinned manager rules read it.
  it.each([
    {
      given: 'one form',
      forms: [
        {
          heading: 'Pick a name',
          workerRowId: 'w',
          workerTitle: 'Docs audit',
          roundId: 'r1',
        },
      ],
      text: `Worker forms wait for your review: "Pick a name" from Docs audit (round_id r1). Review each with pass_round, send_back_round or answer_round (before the user) or release_round or return_round (after the user); a form holding a look sign-off takes pass_round or send_back_round with the look critic's verdict and a form holding a memory review takes pass_round, never answer_round. This reminder comes once per form.`,
    },
    {
      given: 'two forms',
      forms: [
        {
          heading: 'Pick a name',
          workerRowId: 'w',
          workerTitle: 'Docs audit',
          roundId: 'r1',
        },
        {
          heading: 'Ship it?',
          workerRowId: 'v',
          workerTitle: 'Fix login',
          roundId: 'r2',
        },
      ],
      text: `Worker forms wait for your review: "Pick a name" from Docs audit (round_id r1); "Ship it?" from Fix login (round_id r2). Review each with pass_round, send_back_round or answer_round (before the user) or release_round or return_round (after the user); a form holding a look sign-off takes pass_round or send_back_round with the look critic's verdict and a form holding a memory review takes pass_round, never answer_round. This reminder comes once per form.`,
    },
  ])('$given', ({ forms, text }) => {
    expect(reviewReminderText(forms)).toEqual(text);
  });
});

describe('createReviewReminder', () => {
  // Breaks if a reminder repeats, is missed, is lost after a failed send, names an untaken form, reaches a worker, a
  // demo manager or a stopped manager, or the start's seed misses a form already held.
  it.each<{
    given: string;
    rejects?: number;
    run: (reminder: Reminder) => Promise<void>;
    sent: Sent[];
    lines?: string[];
  }>([
    {
      given:
        'two forms taken in at turn 4, turn 4 ends: one message names both',
      run: async ({ held, finish }) => {
        held.set('w', [round('r1', 4)]);
        held.set('v', [round('r2', 3), round('r3', null)]);
        await finish('m', 4);
      },
      sent: [reminded('m', [due('r1', 'w'), due('r2', 'v')])],
      lines: ['review reminder: 2 forms → Boss'],
    },
    {
      given: 'turn 5 ends with the same holds: no second message',
      run: async ({ held, finish }) => {
        held.set('w', [round('r1', 4), round('r2', 4)]);
        await finish('m', 4);
        await finish('m', 5);
      },
      sent: [reminded('m', [due('r1', 'w'), due('r2', 'w')])],
    },
    {
      given: 'a hold no turn took in',
      run: async ({ held, finish }) => {
        held.set('w', [round('r1', null)]);
        await finish('m', 4);
      },
      sent: [],
    },
    {
      given: 'a hold a later, running turn took in',
      run: async ({ held, finish }) => {
        held.set('w', [round('r1', 5)]);
        await finish('m', 4);
      },
      sent: [],
    },
    {
      given: 'a hold another manager reviews',
      run: async ({ held, finish }) => {
        held.set('w', [round('r1', 4, 'n')]);
        await finish('m', 4);
      },
      sent: [],
    },
    {
      given:
        'a hand-off that resolves with turn 4 after turn 4 ended: sent at once',
      run: async ({ held, finish }) => {
        held.set('w', [round('r1', null)]);
        await finish('m', 4);
        held.set('w', [round('r1', 4)]);
        await flush();
      },
      sent: [reminded('m', [due('r1', 'w')])],
    },
    {
      given: 'a reminded round that leaves and comes back: reminded again',
      run: async ({ held, finish }) => {
        held.set('w', [round('r1', 4)]);
        await finish('m', 4);
        held.delete('w');
        held.set('w', [round('r1', 5)]);
        await finish('m', 5);
      },
      sent: [reminded('m', [due('r1', 'w')]), reminded('m', [due('r1', 'w')])],
    },
    {
      given: "a worker's turn end",
      run: async ({ held, finish }) => {
        held.set('w', [round('r1', 4, 'w')]);
        await finish('w', 4);
      },
      sent: [],
    },
    {
      given: "a demo manager's turn end",
      run: async ({ held, finish }) => {
        held.set('w', [round('r1', 4, 'd1')]);
        await finish('d1', 4);
      },
      sent: [],
    },
    {
      given: 'a process end, then a hold change',
      run: async ({ held, rested }) => {
        held.set('w', [round('r1', 4)]);
        await rested('m', 4);
        held.set('w', [round('r1', 4), round('r2', 4)]);
        await flush();
      },
      sent: [],
    },
    {
      given:
        'a manager that stops being one, then a hold change: its turn is dropped',
      run: async ({ held, managers, finish }) => {
        held.set('w', [round('r1', null)]);
        await finish('m', 4);
        managers.delete('m');
        held.set('w', [round('r1', 4)]);
        await flush();
        managers.add('m');
        held.set('v', [round('r2', null)]);
        await flush();
      },
      sent: [],
    },
    {
      given: 'a send that fails, then the next turn end',
      rejects: 1,
      run: async ({ held, finish }) => {
        held.set('w', [round('r1', 4)]);
        await finish('m', 4);
        await finish('m', 5);
      },
      sent: [reminded('m', [due('r1', 'w')]), reminded('m', [due('r1', 'w')])],
      lines: [
        'review reminder: 1 forms → Boss',
        'review reminder not sent to Boss: boom',
        'review reminder: 1 forms → Boss',
      ],
    },
    {
      given:
        'a send that fails, then an unrelated round is held: the first form is sent again',
      rejects: 1,
      run: async ({ held, finish }) => {
        held.set('w', [round('r1', 4)]);
        await finish('m', 4);
        held.set('v', [round('r2', null)]);
        await flush();
      },
      sent: [reminded('m', [due('r1', 'w')]), reminded('m', [due('r1', 'w')])],
    },
    {
      given:
        'a reminded hold that moves to manager n: n is reminded at its turn end',
      run: async ({ held, finish }) => {
        held.set('w', [round('r1', 4)]);
        await finish('m', 4);
        held.set('w', [round('r1', null, 'n')]);
        held.set('w', [round('r1', 5, 'n')]);
        await finish('n', 5);
      },
      sent: [reminded('m', [due('r1', 'w')]), reminded('n', [due('r1', 'w')])],
    },
    {
      given:
        'forms held at the start: the seed reminds each manager of its taken-in forms',
      run: async ({ held, seed }) => {
        held.set('w', [round('r1', 9), round('r2', null)]);
        held.set('v', [round('r3', 2, 'n'), round('r4', 2, 'd1')]);
        await seed();
      },
      sent: [reminded('m', [due('r1', 'w')]), reminded('n', [due('r3', 'v')])],
    },
    {
      given: 'a seeded form, then the next turn end: no second message',
      run: async ({ held, seed, finish }) => {
        held.set('w', [round('r1', 4)]);
        await seed();
        await finish('m', 5);
      },
      sent: [reminded('m', [due('r1', 'w')])],
    },
  ])(
    'reviewReminder_TurnFinished: $given',
    async ({ rejects, run, sent, lines }) => {
      const reminder = startReminder({ rejects });

      await run(reminder);

      expect(reminder.sent).toEqual(sent);
      if (lines !== undefined) {
        expect(reminder.lines).toEqual(lines);
      }
    },
  );
});
