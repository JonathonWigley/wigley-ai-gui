import { describe, expect, it } from 'vitest';
import type { SendResult } from '../../mailbox/contract';
import type { ManagersState } from '../contract';
import { createLinkNotes } from './link-notes';
import {
  NO_PACKET,
  releaseLine,
  type WorkerPacket,
  workerNote,
  workerRereadNote,
} from './worker-note';

const TITLES: Record<string, string> = {
  m: 'Docs',
  n: 'New work',
  w: 'Fix login',
  v: 'Write tests',
};

// Managers `m` and `n`, `w` and `v` linked to `m`.
const LINKED: ManagersState = {
  managers: {
    m: { answersForms: false },
    n: { answersForms: true },
  },
  workers: { w: 'm', v: 'm' },
  ended: {},
};

const UNLINKED: ManagersState = { ...LINKED, workers: {} };

const ATTACHED: ManagersState = { ...UNLINKED, workers: { w: 'm' } };

const MOVED: ManagersState = { ...UNLINKED, workers: { w: 'n' } };

// A change no worker's link hears of: `n` stops answering forms.
const N_ANSWERS_OFF = {
  ...LINKED.managers,
  n: { answersForms: false },
};

const ATTACHED_N_ANSWERS: ManagersState = {
  ...ATTACHED,
  managers: N_ANSWERS_OFF,
};

const UNLINKED_N_ANSWERS: ManagersState = {
  ...UNLINKED,
  managers: N_ANSWERS_OFF,
};

const PINNED = 'Never close your own session.';

const INDEX =
  'Research index (docs)\nR12 2026-12-04 Instruction scopes and workstreams\nR11 2026-12-02 Pool clone leases';

const RULES = 'Rules from managers:\nPost to Docs first.';
const NEW_RULES = 'Rules from managers:\nPost to Docs first.\nRun the tests.';

const CARDS_PACKET: WorkerPacket = {
  cards: 'Your cards: docs/I3 — Fix the login',
  details:
    'Your cards in full:\ndocs/I3 — Fix the login\nGoal: Stay signed in',
  decisions: [
    'Decisions in force (managers):\nmanagers/D2 [forms.first] Forms go to the manager first',
    'Decisions in force (docs):\ndocs/D4 [push] Push only when the user asks',
  ],
};

// `CARDS_PACKET` with its last decisions block changed.
const DOCS_CHANGED_PACKET: WorkerPacket = {
  ...CARDS_PACKET,
  decisions: [
    CARDS_PACKET.decisions[0],
    'Decisions in force (docs):\ndocs/D5 [push] Push on request',
  ],
};

// The text of the link note of manager `managerId` carrying `rules` and `packet`.
function noteWith(
  managerId: string,
  rules: string,
  packet: WorkerPacket = NO_PACKET,
): string {
  return workerNote(
    { title: TITLES[managerId], rowId: managerId, rules },
    PINNED,
    null,
    packet,
  ).join('\n\n');
}

const DOCS_NOTE = noteWith('m', '');

const NEW_WORK_NOTE = noteWith('n', '');

// A note, as [its recipients, its text, the manager the event names, that manager's title].
type Note = [string, string, string | null, string];

function docs(workerId: string): Note {
  return [workerId, DOCS_NOTE, 'm', 'Docs'];
}

const W_NEW_WORK: Note = ['w', NEW_WORK_NOTE, 'n', 'New work'];

const W_RELEASED: Note = ['w', releaseLine('Docs'), null, 'Docs'];

const W_NEW_RULES: Note = ['w', noteWith('m', NEW_RULES), 'm', 'Docs'];

const W_REREAD_RULES: Note = [
  'w',
  workerRereadNote(noteWith('m', RULES)),
  'm',
  'Docs',
];

type Rules = { text: string; settled: boolean };

// One change from the state the last step left: `quiet` names its `quietRowId`, `resting` the rows whose process does
// not run during it, and `forget` a row forgotten before it.
interface Change {
  to: ManagersState;
  quiet?: string;
  resting?: readonly string[];
  forget?: string;
  // The next change comes before this one's send settles.
  unsettled?: boolean;
}

// Link notes over a fake mailbox that records each `link-changed` send, and refuses each when `refuses` is set. Every
// manager's rules are `''` and settled unless `rules` gives others; no manager has a research index unless
// `researchIndex` gives one; every worker's packet is empty and settled unless `packetOf` gives another; the real state
// is `state`, `ATTACHED` unless given. Every running process is one this app run started unless `attached` lists its
// row.
function linkNotesOver(options: {
  resting: () => readonly string[];
  attached?: readonly string[];
  refuses?: boolean;
  researchIndex?: (managerId: string) => string | null;
  packetOf?: () => { packet: WorkerPacket; settled: boolean };
  rules?: () => Readonly<Record<string, Rules>>;
  // Rules that depend on the state they are composed over; wins over `rules`.
  rulesOver?: (state: ManagersState, managerId: string) => Rules;
  state?: () => ManagersState;
}) {
  const sent: Note[] = [];
  const lines: string[] = [];
  const notes = createLinkNotes({
    mailbox: {
      send: async (request): Promise<SendResult> => {
        const { data } = request;
        if (data?.kind === 'link-changed') {
          sent.push([
            request.to.join(','),
            request.body,
            data.managerRowId,
            data.managerTitle,
          ]);
        }
        return options.refuses === true
          ? { ok: false, refusal: 'no row w' }
          : { ok: true, id: sent.length, receipts: Promise.resolve([]) };
      },
    },
    state: options.state ?? (() => ATTACHED),
    processRuns: (rowId) => !options.resting().includes(rowId),
    attached: (rowId) => (options.attached ?? []).includes(rowId),
    title: (rowId) => TITLES[rowId],
    pinnedRules: () => PINNED,
    rulesOf: (state, managerId) =>
      options.rulesOver?.(state, managerId) ??
      options.rules?.()[managerId] ?? { text: '', settled: true },
    researchIndex: options.researchIndex ?? (() => null),
    packetOf:
      options.packetOf ?? (() => ({ packet: NO_PACKET, settled: true })),
    log: (line) => {
      lines.push(line);
    },
  });
  const notSent = () =>
    lines.filter((line) => line.startsWith('link note not sent'));
  return { notes, sent, notSent };
}

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

describe('createLinkNotes', () => {
  // Breaks if a worker whose process runs hears a change late, twice or not at all, a resting worker, whose next
  // process start carries the note, is sent one or keeps what it was told, a note is worked out from other than what
  // the worker was last told, a release names no old manager, the launch link sends the note its start carried, or a
  // refused note counts as told.
  it.each<{
    given: string;
    from: ManagersState;
    changes: readonly Change[];
    refuses?: boolean;
    sent: Note[];
    // The lines logged for a note not sent.
    notSent?: string[];
  }>([
    {
      given: 'a worker attached',
      from: UNLINKED,
      changes: [{ to: ATTACHED }],
      sent: [docs('w')],
    },
    {
      given: 'a worker detached',
      from: LINKED,
      changes: [{ to: { ...LINKED, workers: { v: 'm' } } }],
      sent: [W_RELEASED],
    },
    {
      given: 'a worker moved to another manager',
      from: LINKED,
      changes: [{ to: { ...LINKED, workers: { w: 'n', v: 'm' } } }],
      sent: [W_NEW_WORK],
    },
    {
      given: 'a worker attached, then moved, then detached',
      from: UNLINKED,
      changes: [{ to: ATTACHED }, { to: MOVED }, { to: UNLINKED }],
      sent: [
        docs('w'),
        W_NEW_WORK,
        ['w', releaseLine('New work'), null, 'New work'],
      ],
    },
    {
      given: 'a link back to what the worker was last told',
      from: UNLINKED,
      changes: [{ to: ATTACHED }, { to: MOVED, quiet: 'w' }, { to: ATTACHED }],
      sent: [docs('w')],
    },
    {
      given: 'a forget, then a link back to what the worker was last told',
      from: UNLINKED,
      changes: [
        { to: ATTACHED },
        { to: MOVED, quiet: 'w' },
        { to: ATTACHED, forget: 'w' },
      ],
      sent: [docs('w'), docs('w')],
    },
    {
      given: 'the launch link',
      from: UNLINKED,
      changes: [{ to: ATTACHED, quiet: 'w' }],
      sent: [],
    },
    {
      given: 'a resting worker attached',
      from: UNLINKED,
      changes: [{ to: ATTACHED, resting: ['w'] }],
      sent: [],
    },
    {
      given: 'a resting worker detached',
      from: LINKED,
      changes: [{ to: { ...LINKED, workers: { v: 'm' } }, resting: ['w'] }],
      sent: [],
    },
    {
      given: 'a worker told, detached while resting, then attached again',
      from: UNLINKED,
      changes: [
        { to: ATTACHED },
        { to: UNLINKED, resting: ['w'] },
        { to: ATTACHED },
      ],
      sent: [docs('w'), docs('w')],
    },
    {
      given: 'a send the mailbox refuses',
      from: UNLINKED,
      changes: [{ to: ATTACHED }],
      refuses: true,
      sent: [docs('w')],
      notSent: ['link note not sent to Fix login: no row w'],
    },
    {
      given: 'a refused link, then an unrelated change',
      from: UNLINKED,
      changes: [{ to: ATTACHED }, { to: ATTACHED_N_ANSWERS }],
      refuses: true,
      sent: [docs('w'), docs('w')],
      notSent: [
        'link note not sent to Fix login: no row w',
        'link note not sent to Fix login: no row w',
      ],
    },
    {
      given: 'a refused link, then a detach',
      from: UNLINKED,
      changes: [{ to: ATTACHED }, { to: UNLINKED }],
      refuses: true,
      sent: [docs('w')],
      notSent: ['link note not sent to Fix login: no row w'],
    },
    {
      given: 'a refused unlink, then an unrelated change',
      from: ATTACHED,
      changes: [{ to: UNLINKED }, { to: UNLINKED_N_ANSWERS }],
      refuses: true,
      sent: [W_RELEASED, W_RELEASED],
      notSent: [
        'link note not sent to Fix login: no row w',
        'link note not sent to Fix login: no row w',
      ],
    },
    {
      given:
        'a link and a move both refused, the link settling after the move was sent, then a link back',
      from: UNLINKED,
      changes: [
        { to: ATTACHED, unsettled: true },
        { to: MOVED },
        { to: ATTACHED },
      ],
      refuses: true,
      sent: [docs('w'), W_NEW_WORK, docs('w')],
      notSent: [
        'link note not sent to Fix login: no row w',
        'link note not sent to Fix login: no row w',
        'link note not sent to Fix login: no row w',
      ],
    },
    {
      given: 'a refused note, then a link back to what it told',
      from: UNLINKED,
      changes: [{ to: ATTACHED }, { to: MOVED, quiet: 'w' }, { to: ATTACHED }],
      refuses: true,
      sent: [docs('w'), docs('w')],
      notSent: [
        'link note not sent to Fix login: no row w',
        'link note not sent to Fix login: no row w',
      ],
    },
  ])('changed_TellsEachWorkerOnce: $given', async (row) => {
    let resting: readonly string[] = [];
    const { notes, sent, notSent } = linkNotesOver({
      resting: () => resting,
      refuses: row.refuses,
    });

    let state = row.from;
    for (const change of row.changes) {
      if (change.forget !== undefined) {
        notes.forget(change.forget);
      }
      resting = change.resting ?? [];
      notes.changed(state, change.to, change.quiet ?? null);
      state = change.to;
      if (change.unsettled !== true) {
        await settle();
      }
    }
    await settle();

    expect({ sent, notSent: notSent() }).toEqual({
      sent: row.sent,
      notSent: row.notSent ?? [],
    });
  });

  // Breaks if a new link's note drops the research index of its manager's domain, or carries another manager's.
  it('changed_NewLinkNoteCarriesTheResearchIndex', async () => {
    const { notes, sent } = linkNotesOver({
      resting: () => [],
      researchIndex: (managerId) => (managerId === 'm' ? INDEX : null),
    });

    notes.changed(UNLINKED, ATTACHED, null);
    await settle();

    expect(sent).toEqual([
      [
        'w',
        workerNote(
          { title: 'Docs', rowId: 'm', rules: '' },
          PINNED,
          INDEX,
        ).join('\n\n'),
        'm',
        'Docs',
      ],
    ]);
  });

  // Breaks if a link to a new manager carries the old manager's rules, none, or rules read from anywhere but `rulesOf`.
  it('changed_LinkMove_UsesTheComposedRules', async () => {
    const { notes, sent } = linkNotesOver({
      resting: () => [],
      rules: () => ({
        m: { text: RULES, settled: true },
        n: { text: NEW_RULES, settled: true },
      }),
    });
    notes.pinned('w', 'm', RULES, NO_PACKET);

    notes.changed(ATTACHED, MOVED, null);
    await settle();

    expect(sent).toEqual([['w', noteWith('n', NEW_RULES), 'n', 'New work']]);
  });

  // Breaks if a note's rules are composed over the state before the change, or the real state, instead of the state
  // the worker is told about.
  it('changed_LinkMove_ComposesRulesOverTheNewState', async () => {
    const { notes, sent } = linkNotesOver({
      resting: () => [],
      rulesOver: (state, managerId) => ({
        text: state === MOVED && managerId === 'n' ? NEW_RULES : RULES,
        settled: true,
      }),
    });
    notes.pinned('w', 'm', RULES, NO_PACKET);

    notes.changed(ATTACHED, MOVED, null);
    await settle();

    expect(sent).toEqual([['w', noteWith('n', NEW_RULES), 'n', 'New work']]);
  });

  // Breaks if a change to another row sends a worker a note whose rules miss a node not read yet.
  it('changed_UnsettledRules_SendNothing', async () => {
    const { notes, sent } = linkNotesOver({
      resting: () => [],
      rules: () => ({ m: { text: '', settled: false } }),
    });
    notes.pinned('w', 'm', RULES, NO_PACKET);

    notes.changed(ATTACHED, ATTACHED_N_ANSWERS, null);
    await settle();

    expect(sent).toEqual([]);
  });

  // Breaks if a rules change is missed, sent with rules missing, sent to a resting worker or one never recorded, sent
  // for a link move that `changed` owns, or if the first settled read after an attached worker's pin is worded as a
  // change, or a later change as a re-read.
  it.each<{
    given: string;
    // The rules `w`'s process start carried, from manager `pinnedTo`; null for no `pinned` call.
    pinned: string | null;
    pinnedTo?: string;
    // `w`'s process was attached to, not started by this app run.
    attached?: boolean;
    rules: Readonly<Record<string, Rules>>;
    // The rules a second check reads.
    thenRules?: Readonly<Record<string, Rules>>;
    state?: ManagersState;
    // `w` rests during the first check and runs during a second.
    restsThenRuns?: boolean;
    sent: Note[];
  }>([
    {
      given: 'the rules changed while the process runs',
      pinned: RULES,
      rules: { m: { text: NEW_RULES, settled: true } },
      sent: [W_NEW_RULES],
    },
    {
      given: 'the same rules',
      pinned: RULES,
      rules: { m: { text: RULES, settled: true } },
      sent: [],
    },
    {
      given: 'no rules read at the start, then the first read',
      pinned: '',
      rules: { m: { text: NEW_RULES, settled: true } },
      sent: [W_NEW_RULES],
    },
    {
      given: 'attached, no rules read at the start, then the first read',
      pinned: '',
      attached: true,
      rules: { m: { text: RULES, settled: true } },
      thenRules: { m: { text: NEW_RULES, settled: true } },
      sent: [W_REREAD_RULES, W_NEW_RULES],
    },
    {
      given: 'attached, the first settled read the same rules, then a change',
      pinned: RULES,
      attached: true,
      rules: { m: { text: RULES, settled: true } },
      thenRules: { m: { text: NEW_RULES, settled: true } },
      sent: [W_NEW_RULES],
    },
    {
      given: 'attached, a node not read yet, then the first settled read',
      pinned: '',
      attached: true,
      rules: { m: { text: RULES, settled: false } },
      thenRules: { m: { text: RULES, settled: true } },
      sent: [W_REREAD_RULES],
    },
    {
      given: 'no pinned call for the worker',
      pinned: null,
      rules: { m: { text: NEW_RULES, settled: true } },
      sent: [],
    },
    {
      given: 'a process not running, its record dropped',
      pinned: RULES,
      rules: { m: { text: NEW_RULES, settled: true } },
      restsThenRuns: true,
      sent: [],
    },
    {
      given: 'a node not read yet',
      pinned: RULES,
      rules: { m: { text: NEW_RULES, settled: false } },
      sent: [],
    },
    {
      given: 'an empty chain before the first snapshot',
      pinned: RULES,
      rules: { m: { text: '', settled: false } },
      sent: [],
    },
    {
      given: 'the record names another manager',
      pinned: RULES,
      pinnedTo: 'n',
      rules: { m: { text: NEW_RULES, settled: true } },
      sent: [],
    },
    {
      given: "another manager's rules changed",
      pinned: RULES,
      rules: {
        m: { text: RULES, settled: true },
        n: { text: NEW_RULES, settled: true },
      },
      state: { ...UNLINKED, workers: { w: 'm', v: 'n' } },
      sent: [],
    },
  ])('checkRules_SendsWhenTheToldRulesDiffer: $given', async (row) => {
    let resting: readonly string[] = row.restsThenRuns === true ? ['w'] : [];
    let rules = row.rules;
    const { notes, sent } = linkNotesOver({
      resting: () => resting,
      attached: row.attached === true ? ['w'] : [],
      rules: () => rules,
      state: () => row.state ?? ATTACHED,
    });
    if (row.pinned !== null) {
      notes.pinned('w', row.pinnedTo ?? 'm', row.pinned, NO_PACKET);
    }

    notes.checkRules();
    if (row.restsThenRuns === true) {
      resting = [];
      notes.checkRules();
    }
    await settle();
    if (row.thenRules !== undefined) {
      rules = row.thenRules;
      notes.checkRules();
      await settle();
    }

    expect(sent).toEqual(row.sent);
  });

  // Breaks if rules sent once are sent again at the next check.
  it('checkRules_SecondCheck_SendsNothingMore', async () => {
    const { notes, sent } = linkNotesOver({
      resting: () => [],
      rules: () => ({ m: { text: NEW_RULES, settled: true } }),
    });
    notes.pinned('w', 'm', RULES, NO_PACKET);

    notes.checkRules();
    await settle();
    notes.checkRules();
    await settle();

    expect(sent).toEqual([W_NEW_RULES]);
  });

  // Breaks if a change to the worker's own cards line or any one of its decisions blocks never reaches the running
  // worker, goes out while a decisions read has not ended, or an equal packet read again as new lists is sent again.
  it.each<{
    given: string;
    pinned: WorkerPacket;
    now: WorkerPacket;
    settled: boolean;
    sent: Note[];
  }>([
    {
      given: 'settled',
      pinned: NO_PACKET,
      now: CARDS_PACKET,
      settled: true,
      sent: [['w', noteWith('m', '', CARDS_PACKET), 'm', 'Docs']],
    },
    {
      given: 'a decisions read not ended',
      pinned: NO_PACKET,
      now: CARDS_PACKET,
      settled: false,
      sent: [],
    },
    {
      given: 'the last decisions block changed',
      pinned: CARDS_PACKET,
      now: DOCS_CHANGED_PACKET,
      settled: true,
      sent: [['w', noteWith('m', '', DOCS_CHANGED_PACKET), 'm', 'Docs']],
    },
    {
      given: 'the pinned packet read again as new lists',
      pinned: CARDS_PACKET,
      now: { ...CARDS_PACKET, decisions: [...CARDS_PACKET.decisions] },
      settled: true,
      sent: [],
    },
    {
      given: "a card's goal change sends nothing",
      pinned: CARDS_PACKET,
      now: {
        ...CARDS_PACKET,
        details:
          'Your cards in full:\ndocs/I3 — Fix the login\nGoal: Stay signed in a week',
      },
      settled: true,
      sent: [],
    },
  ])(
    'checkRules_PacketChanged_SendsTheNoteOnceSettled ($given)',
    async ({ pinned, now, settled, sent: expected }) => {
      let packet = { packet: pinned, settled: true };
      const { notes, sent } = linkNotesOver({
        resting: () => [],
        packetOf: () => packet,
      });
      notes.pinned('w', 'm', '', pinned);
      packet = { packet: now, settled };

      notes.checkRules();
      await settle();

      expect(sent).toEqual(expected);
    },
  );

  // Breaks if a refused rules note counts as told, so the worker never gets its rules, or is not logged.
  it('checkRules_Refused_LogsAndSendsAgainAtTheNextCheck', async () => {
    const { notes, sent, notSent } = linkNotesOver({
      resting: () => [],
      refuses: true,
      rules: () => ({ m: { text: NEW_RULES, settled: true } }),
    });
    notes.pinned('w', 'm', RULES, NO_PACKET);

    notes.checkRules();
    await settle();
    notes.checkRules();
    await settle();

    expect({ sent, notSent: notSent() }).toEqual({
      sent: [W_NEW_RULES, W_NEW_RULES],
      notSent: [
        'link note not sent to Fix login: no row w',
        'link note not sent to Fix login: no row w',
      ],
    });
  });
});
