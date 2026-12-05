import { describe, expect, it } from 'vitest';
import type { SendPrefix } from '../../chat/contract';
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
  ended: {},
};

const UNLINKED: ManagersState = { ...LINKED, workers: {} };

const ATTACHED: ManagersState = { ...UNLINKED, workers: { w: 'm' } };

const PINNED = 'Never close your own session.';

const INDEX =
  'Research index (docs)\nR12 2026-12-04 Instruction scopes and workstreams\nR11 2026-12-02 Pool clone leases';

const DOCS_NOTE = workerNote(
  { title: 'Docs', rowId: 'm', rules: '' },
  PINNED,
  null,
);

const NEW_WORK_NOTE = workerNote(
  { title: 'New work', rowId: 'n', rules: '' },
  PINNED,
  null,
);

// A note, as [row id, text].
type Note = [string, string];

// How the fake chat's `sendIntoTurn` settles one call: `refusesLate` resolves false a tick after the others settle.
type IntoTurn = 'joins' | 'refuses' | 'refusesLate' | 'rejects';

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

// Link notes over a fake chat: `sendIntoTurn` settles each call as the next of `intoTurn` says (joins once they run
// out) and records the notes it took in `taken`; `addSendPrefix` keeps the reader until its registration's dispose.
// Every row's process runs but the `resting` rows'. No manager has a research index unless `researchIndex` gives one.
function linkNotesOver(options: {
  state: () => ManagersState;
  running: () => readonly string[];
  resting?: () => readonly string[];
  intoTurn?: readonly IntoTurn[];
  researchIndex?: (managerId: string) => string | null;
}) {
  const taken: Note[] = [];
  const lines: string[] = [];
  const intoTurn = [...(options.intoTurn ?? [])];
  let reader: ((row: { rowId: string }) => SendPrefix | null) | null = null;
  let disposed = false;
  const notes = createLinkNotes({
    chat: {
      sendIntoTurn: async (sessionId, message) => {
        const settles = intoTurn.shift() ?? 'joins';
        if (settles === 'rejects') {
          throw new Error(`no session ${sessionId}`);
        }
        if (settles === 'refusesLate') {
          await settle();
        }
        if (settles === 'joins') {
          taken.push([sessionId, message.text]);
        }
        return settles === 'joins';
      },
      addSendPrefix: (read) => {
        reader = read;
        return {
          dispose: () => {
            reader = null;
            disposed = true;
          },
        };
      },
    },
    state: options.state,
    processRuns: (rowId) => !(options.resting?.() ?? []).includes(rowId),
    turnRuns: (rowId) => options.running().includes(rowId),
    title: (rowId) => TITLES[rowId],
    pinnedRules: () => PINNED,
    researchIndex: options.researchIndex ?? (() => null),
    log: (line) => {
      lines.push(line);
    },
  });
  return {
    notes,
    taken,
    lines,
    // What the registered reader returns for the row; null once it is disposed.
    prefix: (rowId: string): SendPrefix | null => reader?.({ rowId }) ?? null,
    disposed: () => disposed,
  };
}

describe('createLinkNotes', () => {
  // Breaks if a worker with a turn running hears a change late or not at all, an idle worker with its process up
  // hears it before its next turn-starting message, more than once, or by a message that wakes it, a resting worker,
  // whose next process start carries the note, is owed one, a note a running turn refused is lost, a late refusal
  // overwrites what a newer change owes, a message is worked out from other than what the worker was last told, or
  // the launch link sends the note its start carried.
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
    // The rows with no process running.
    resting?: readonly string[];
    // The rows with no process running for the second change, when they differ.
    restingThen?: readonly string[];
    quietRowId?: string;
    // How each `sendIntoTurn` call settles, in call order; joins once they run out.
    intoTurn?: readonly IntoTurn[];
    atOnce: Note[];
    // The send prefix reader's text for `w`, then `v`, each delivered once read.
    owed?: Note[];
    // The lines logged for a note not sent.
    notSent?: string[];
  }>([
    {
      given: 'a running worker attached',
      before: UNLINKED,
      after: ATTACHED,
      atOnce: [['w', DOCS_NOTE]],
    },
    {
      given: 'a running worker whose turn does not take the note',
      before: UNLINKED,
      after: ATTACHED,
      intoTurn: ['refuses'],
      atOnce: [],
      owed: [['w', DOCS_NOTE]],
    },
    {
      given: 'a running worker whose sendIntoTurn rejects',
      before: UNLINKED,
      after: ATTACHED,
      intoTurn: ['rejects'],
      atOnce: [],
      owed: [['w', DOCS_NOTE]],
      notSent: ['link note not sent to Fix login: no session w'],
    },
    {
      given:
        'a second change while the first sendIntoTurn is unsettled, then the first resolves false',
      before: UNLINKED,
      after: ATTACHED,
      then: { ...UNLINKED, workers: { w: 'n' } },
      intoTurn: ['refusesLate', 'joins'],
      atOnce: [['w', NEW_WORK_NOTE]],
    },
    {
      given:
        'a second change refused while the first sendIntoTurn is unsettled, then the first resolves false',
      before: UNLINKED,
      after: ATTACHED,
      then: UNLINKED,
      intoTurn: ['refusesLate', 'refuses'],
      atOnce: [],
      owed: [['w', releaseLine('Docs')]],
    },
    {
      given: 'a running worker detached',
      before: LINKED,
      after: { ...LINKED, workers: { v: 'm' } },
      atOnce: [['w', releaseLine('Docs')]],
    },
    {
      given: 'a running worker moved to another manager',
      before: LINKED,
      after: { ...LINKED, workers: { w: 'n', v: 'm' } },
      atOnce: [['w', NEW_WORK_NOTE]],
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
        [
          'w',
          workerNote({ title: 'Docs', rowId: 'm', rules: RULES }, PINNED, null),
        ],
        [
          'v',
          workerNote({ title: 'Docs', rowId: 'm', rules: RULES }, PINNED, null),
        ],
      ],
    },
    {
      given:
        "a manager's rules changed, then its answers switch flipped while the note is unsettled and refused",
      before: LINKED,
      after: {
        ...LINKED,
        managers: {
          ...LINKED.managers,
          m: { answersForms: false, workerRules: RULES },
        },
      },
      then: {
        ...LINKED,
        managers: {
          ...LINKED.managers,
          m: { answersForms: true, workerRules: RULES },
        },
      },
      running: ['w', 'v'],
      intoTurn: ['refusesLate'],
      atOnce: [
        [
          'v',
          workerNote({ title: 'Docs', rowId: 'm', rules: RULES }, PINNED, null),
        ],
      ],
      owed: [
        [
          'w',
          workerNote({ title: 'Docs', rowId: 'm', rules: RULES }, PINNED, null),
        ],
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
      resting: ['w'],
      atOnce: [],
    },
    {
      given: 'a resting worker detached',
      before: LINKED,
      after: { ...LINKED, workers: { v: 'm' } },
      running: [],
      resting: ['w'],
      atOnce: [],
    },
    {
      given: 'an idle worker attached, then resting when moved',
      before: UNLINKED,
      after: ATTACHED,
      then: { ...UNLINKED, workers: { w: 'n' } },
      running: [],
      restingThen: ['w'],
      atOnce: [],
    },
    {
      given: 'an idle worker with its process up attached',
      before: UNLINKED,
      after: ATTACHED,
      running: [],
      atOnce: [],
      owed: [['w', DOCS_NOTE]],
    },
    {
      given: 'an idle worker attached, then moved',
      before: UNLINKED,
      after: ATTACHED,
      then: { ...UNLINKED, workers: { w: 'n' } },
      running: [],
      atOnce: [],
      owed: [['w', NEW_WORK_NOTE]],
    },
    {
      given: 'an idle worker moved, then detached',
      before: LINKED,
      after: { ...LINKED, workers: { w: 'n', v: 'm' } },
      then: { ...LINKED, workers: { v: 'm' } },
      running: [],
      atOnce: [],
      owed: [['w', releaseLine('Docs')]],
    },
    {
      given: 'an idle worker attached, then detached',
      before: UNLINKED,
      after: ATTACHED,
      then: UNLINKED,
      running: [],
      atOnce: [],
    },
    {
      given:
        'a worker attached while idle, then running for a change of another',
      before: UNLINKED,
      after: ATTACHED,
      then: { ...ATTACHED, workers: { w: 'm', v: 'm' } },
      running: [],
      runningThen: ['w'],
      atOnce: [['w', DOCS_NOTE]],
      owed: [['v', DOCS_NOTE]],
    },
    {
      given: 'the launch link',
      before: UNLINKED,
      after: ATTACHED,
      quietRowId: 'w',
      atOnce: [],
    },
  ])('changed_TellsEachWorkerOnce: $given', async (row) => {
    let running = row.running ?? ['w'];
    let resting = row.resting ?? [];
    let state = row.before;
    const { notes, taken, lines, prefix } = linkNotesOver({
      state: () => state,
      running: () => running,
      resting: () => resting,
      intoTurn: row.intoTurn,
    });

    notes.changed(row.before, row.after, row.quietRowId ?? null);
    state = row.after;
    if (row.then !== undefined) {
      running = row.runningThen ?? running;
      resting = row.restingThen ?? resting;
      notes.changed(row.after, row.then, null);
      state = row.then;
    }
    await settle();
    await settle();
    const owed: Note[] = [];
    for (const rowId of ['w', 'v']) {
      const read = prefix(rowId);
      if (read !== null) {
        owed.push([rowId, read.text]);
        read.delivered();
      }
    }

    expect({
      atOnce: taken,
      owed,
      notSent: lines.filter((line) => line.startsWith('link note not sent')),
    }).toEqual({
      atOnce: row.atOnce,
      owed: row.owed ?? [],
      notSent: row.notSent ?? [],
    });
  });

  // Breaks if a new link's note drops the research index of its manager's domain, or carries another manager's.
  it('changed_NewLinkNoteCarriesTheResearchIndex', async () => {
    const { notes, taken } = linkNotesOver({
      state: () => ATTACHED,
      running: () => ['w'],
      researchIndex: (managerId) => (managerId === 'm' ? INDEX : null),
    });

    notes.changed(UNLINKED, ATTACHED, null);
    await settle();

    expect(taken).toEqual([
      [
        'w',
        workerNote({ title: 'Docs', rowId: 'm', rules: '' }, PINNED, INDEX),
      ],
    ]);
  });

  // A step on an idle worker `w` owed the Docs note: `ask` reads its prefix, `delivered` and `returned` call the
  // last read's, `unlinked` and `linked` set the state the reader reads without a change.
  type Step =
    | 'ask'
    | 'delivered'
    | 'returned'
    | 'forget'
    | 'unlinked'
    | 'linked'
    | 'dispose';

  // Breaks if a delivered note repeats, a returned note is lost, a note returned after a forget comes back, an entry
  // whose link went back to what it was told lingers, or the reader outlives `dispose`.
  it.each<{
    given: string;
    steps: readonly Step[];
    // The reader's text for `w` after the steps.
    asked: string | null;
    disposed?: boolean;
  }>([
    {
      given: 'delivered, then asked again',
      steps: ['ask', 'delivered'],
      asked: null,
    },
    {
      given: 'returned, then asked again',
      steps: ['ask', 'delivered', 'returned'],
      asked: DOCS_NOTE,
    },
    {
      given: 'delivered, forget, returned, asked',
      steps: ['ask', 'delivered', 'forget', 'returned'],
      asked: null,
    },
    {
      given: 'the link went back to what it was told',
      steps: ['unlinked', 'ask', 'linked'],
      asked: null,
    },
    { given: 'forget, then asked', steps: ['forget'], asked: null },
    {
      given: 'disposed',
      steps: ['dispose'],
      asked: null,
      disposed: true,
    },
  ])('prefix_OwedNoteLifecycle: $given', (row) => {
    let state = UNLINKED;
    const { notes, prefix, disposed } = linkNotesOver({
      state: () => state,
      running: () => [],
    });
    notes.changed(UNLINKED, ATTACHED, null);
    state = ATTACHED;

    let read: SendPrefix | null = null;
    for (const step of row.steps) {
      switch (step) {
        case 'ask':
          read = prefix('w');
          break;
        case 'delivered':
          read?.delivered();
          break;
        case 'returned':
          read?.returned?.();
          break;
        case 'forget':
          notes.forget('w');
          break;
        case 'unlinked':
          state = UNLINKED;
          break;
        case 'linked':
          state = ATTACHED;
          break;
        case 'dispose':
          notes.dispose();
          break;
      }
    }

    expect({
      asked: prefix('w')?.text ?? null,
      disposed: disposed(),
    }).toEqual({ asked: row.asked, disposed: row.disposed ?? false });
  });
});
