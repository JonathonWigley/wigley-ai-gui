import { describe, expect, it } from 'vitest';
import type { SendResult } from '../../mailbox/contract';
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

const MOVED: ManagersState = { ...UNLINKED, workers: { w: 'n' } };

// A change no worker's link or rules hear of: `n` stops answering forms.
const N_ANSWERS_OFF = {
  ...LINKED.managers,
  n: { answersForms: false, workerRules: '' },
};

const ATTACHED_N_ANSWERS: ManagersState = {
  ...ATTACHED,
  managers: N_ANSWERS_OFF,
};

const UNLINKED_N_ANSWERS: ManagersState = {
  ...UNLINKED,
  managers: N_ANSWERS_OFF,
};

const WITH_RULES: ManagersState = {
  ...LINKED,
  managers: {
    ...LINKED.managers,
    m: { answersForms: false, workerRules: RULES },
  },
};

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

const RULES_NOTE = workerNote(
  { title: 'Docs', rowId: 'm', rules: RULES },
  PINNED,
  null,
);

// A note, as [its recipients, its text, the manager the event names, that manager's title].
type Note = [string, string, string | null, string];

function docs(workerId: string): Note {
  return [workerId, DOCS_NOTE, 'm', 'Docs'];
}

const W_NEW_WORK: Note = ['w', NEW_WORK_NOTE, 'n', 'New work'];

const W_RELEASED: Note = ['w', releaseLine('Docs'), null, 'Docs'];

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

// Link notes over a fake mailbox that records each `link-changed` send, and refuses each when `refuses` is set. No
// manager has a research index unless `researchIndex` gives one.
function linkNotesOver(options: {
  resting: () => readonly string[];
  refuses?: boolean;
  researchIndex?: (managerId: string) => string | null;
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
    processRuns: (rowId) => !options.resting().includes(rowId),
    title: (rowId) => TITLES[rowId],
    pinnedRules: () => PINNED,
    researchIndex: options.researchIndex ?? (() => null),
    log: (line) => {
      lines.push(line);
    },
  });
  return { notes, sent, lines };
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
      given: "a manager's rules changed",
      from: LINKED,
      changes: [{ to: WITH_RULES }],
      sent: [
        ['w', RULES_NOTE, 'm', 'Docs'],
        ['v', RULES_NOTE, 'm', 'Docs'],
      ],
    },
    {
      given: "a manager's rules changed, then its answers switch flipped",
      from: LINKED,
      changes: [
        { to: WITH_RULES },
        {
          to: {
            ...WITH_RULES,
            managers: {
              ...WITH_RULES.managers,
              m: { answersForms: true, workerRules: RULES },
            },
          },
        },
      ],
      sent: [
        ['w', RULES_NOTE, 'm', 'Docs'],
        ['v', RULES_NOTE, 'm', 'Docs'],
      ],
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
    const { notes, sent, lines } = linkNotesOver({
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

    expect({
      sent,
      notSent: lines.filter((line) => line.startsWith('link note not sent')),
    }).toEqual({ sent: row.sent, notSent: row.notSent ?? [] });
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
        workerNote({ title: 'Docs', rowId: 'm', rules: '' }, PINNED, INDEX),
        'm',
        'Docs',
      ],
    ]);
  });
});
