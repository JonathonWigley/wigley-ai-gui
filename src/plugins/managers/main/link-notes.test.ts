import { describe, expect, it } from 'vitest';
import type { ManagersState } from '../contract';
import { createLinkNotes } from './link-notes';
import { releaseLine, workerNote } from './worker-note';

const TITLES: Record<string, string> = {
  m: 'Docs',
  n: 'New work',
  w: 'Fix login',
  v: 'Write tests',
};

const RULES = 'Post to Docs first.';

// Managers `m` and `n` with no rules, `w` and `v` linked to `m`.
const LINKED: ManagersState = {
  managers: {
    m: { answersForms: false, workerRules: '' },
    n: { answersForms: true, workerRules: '' },
  },
  workers: { w: 'm', v: 'm' },
};

const UNLINKED: ManagersState = { managers: LINKED.managers, workers: {} };

const ATTACHED: ManagersState = { ...UNLINKED, workers: { w: 'm' } };

const DOCS_NOTE = workerNote({ title: 'Docs', rowId: 'm', rules: '' });

const NEW_WORK_NOTE = workerNote({ title: 'New work', rowId: 'n', rules: '' });

// A send, as [row id, text, the call that took it].
type Sent = [string, string, 'into' | 'send'];

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

describe('createLinkNotes', () => {
  // Breaks if a running worker hears a change late or not at all, a resting worker hears it before its next turn,
  // more than once, or a message older than the latest, or the launch link sends the note its start carried.
  it.each<{
    given: string;
    before: ManagersState;
    after: ManagersState;
    // A second change, from `after`.
    then?: ManagersState;
    running?: readonly string[];
    launchedRowId?: string;
    joins?: boolean;
    atOnce: Sent[];
    // Sent once a turn of `w` and then of `v` starts.
    atTurn?: Sent[];
  }>([
    {
      given: 'a running worker attached',
      before: UNLINKED,
      after: ATTACHED,
      atOnce: [['w', DOCS_NOTE, 'into']],
    },
    {
      given: 'a running worker attached between turns',
      before: UNLINKED,
      after: ATTACHED,
      joins: false,
      atOnce: [['w', DOCS_NOTE, 'send']],
    },
    {
      given: 'a running worker detached',
      before: LINKED,
      after: { ...LINKED, workers: { v: 'm' } },
      atOnce: [['w', releaseLine('Docs'), 'into']],
    },
    {
      given: 'a running worker moved to another manager',
      before: LINKED,
      after: { ...LINKED, workers: { w: 'n', v: 'm' } },
      atOnce: [['w', NEW_WORK_NOTE, 'into']],
    },
    {
      given: "a manager's rules changed",
      before: LINKED,
      after: {
        ...LINKED,
        managers: {
          ...LINKED.managers,
          m: { answersForms: false, workerRules: RULES },
        },
      },
      running: ['w', 'v'],
      atOnce: [
        ['w', workerNote({ title: 'Docs', rowId: 'm', rules: RULES }), 'into'],
        ['v', workerNote({ title: 'Docs', rowId: 'm', rules: RULES }), 'into'],
      ],
    },
    {
      given: "a manager's answers switch flipped",
      before: LINKED,
      after: {
        ...LINKED,
        managers: {
          ...LINKED.managers,
          m: { answersForms: true, workerRules: '' },
        },
      },
      running: ['w', 'v'],
      atOnce: [],
    },
    {
      given: 'a resting worker attached',
      before: UNLINKED,
      after: ATTACHED,
      running: [],
      atOnce: [],
      atTurn: [['w', DOCS_NOTE, 'into']],
    },
    {
      given: 'a resting worker attached, then moved',
      before: UNLINKED,
      after: ATTACHED,
      then: { ...UNLINKED, workers: { w: 'n' } },
      running: [],
      atOnce: [],
      atTurn: [['w', NEW_WORK_NOTE, 'into']],
    },
    {
      given: 'the launch link',
      before: UNLINKED,
      after: ATTACHED,
      launchedRowId: 'w',
      atOnce: [],
    },
  ])('changed_TellsEachWorkerOnce: $given', async (row) => {
    const sent: Sent[] = [];
    const running = row.running ?? ['w'];
    const turnListeners: ((rowId: string) => void)[] = [];
    const notes = createLinkNotes({
      chat: {
        sendIntoTurn: async (sessionId, message) => {
          const joins = row.joins ?? true;
          if (joins) {
            sent.push([sessionId, message.text, 'into']);
          }
          return joins;
        },
        send: async (sessionId, message) => {
          sent.push([sessionId, message.text, 'send']);
        },
      },
      running: (rowId) => running.includes(rowId),
      title: (rowId) => TITLES[rowId],
      onTurnStarted: (listener) => {
        turnListeners.push(listener);
        return { dispose: () => undefined };
      },
      log: () => undefined,
    });

    notes.changed(row.before, row.after, row.launchedRowId ?? null);
    if (row.then !== undefined) {
      notes.changed(row.after, row.then, null);
    }
    await settle();
    const atOnce = sent.splice(0);
    for (const rowId of ['w', 'v', 'w']) {
      for (const listener of turnListeners) {
        listener(rowId);
      }
    }
    await settle();

    expect({ atOnce, atTurn: sent }).toEqual({
      atOnce: row.atOnce,
      atTurn: row.atTurn ?? [],
    });
  });
});
