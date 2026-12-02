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
  // Breaks if a worker with a turn running hears a change late or not at all, a worker with no turn (resting, or idle
  // with its process up) hears it before its next turn or as a message that wakes it,
  // more than once, or a message worked out from other than what it was last told, or the launch link sends the note
  // its start carried.
  it.each<{
    given: string;
    before: ManagersState;
    after: ManagersState;
    // A second change, from `after`.
    then?: ManagersState;
    // The rows with a turn running.
    running?: readonly string[];
    // The rows with a turn running for the second change, when they differ.
    runningThen?: readonly string[];
    quietRowId?: string;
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
      // The seam sees only "no turn runs"; start.ts maps an idle process to it.
      given: 'an idle worker with its process up attached',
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
      given: 'a resting worker moved, then detached',
      before: LINKED,
      after: { ...LINKED, workers: { w: 'n', v: 'm' } },
      then: { ...LINKED, workers: { v: 'm' } },
      running: [],
      atOnce: [],
      atTurn: [['w', releaseLine('Docs'), 'into']],
    },
    {
      given: 'a resting worker attached, then detached',
      before: UNLINKED,
      after: ATTACHED,
      then: UNLINKED,
      running: [],
      atOnce: [],
    },
    {
      given:
        'a worker attached while resting, then running for a change of another',
      before: UNLINKED,
      after: ATTACHED,
      then: { ...ATTACHED, workers: { w: 'm', v: 'm' } },
      running: [],
      runningThen: ['w'],
      atOnce: [['w', DOCS_NOTE, 'into']],
      atTurn: [['v', DOCS_NOTE, 'into']],
    },
    {
      given: 'the launch link',
      before: UNLINKED,
      after: ATTACHED,
      quietRowId: 'w',
      atOnce: [],
    },
  ])('changed_TellsEachWorkerOnce: $given', async (row) => {
    const sent: Sent[] = [];
    let running = row.running ?? ['w'];
    const turnListeners: ((rowId: string) => void)[] = [];
    let state = row.before;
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
      state: () => state,
      turnRuns: (rowId) => running.includes(rowId),
      title: (rowId) => TITLES[rowId],
      onTurnStarted: (listener) => {
        turnListeners.push(listener);
        return { dispose: () => undefined };
      },
      log: () => undefined,
    });

    notes.changed(row.before, row.after, row.quietRowId ?? null);
    state = row.after;
    if (row.then !== undefined) {
      running = row.runningThen ?? running;
      notes.changed(row.after, row.then, null);
      state = row.then;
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
