import { describe, expect, it } from 'vitest';
import type { SendResult } from '../../mailbox/contract';
import type { RowNode } from './domain-tree';
import {
  createStandingNotes,
  standingChangedNote,
  standingRereadNote,
} from './standing-notes';

const ROW = 'm';
const TITLE = 'Tiki Smash';
const B = 'Standing instructions (n)\nD1 [push] Push only when asked';
const B2 = 'Standing instructions (n)\nD2 [merge] Merge with --no-ff';

// An event as [its recipient, its body, the nodes its data names].
type Sent = [string, string, readonly string[]];

// Standing notes for the one manager row `m` over a fake mailbox that records each `standing-changed` send, and
// refuses each with `r` when `refuses` is set. The row's nodes, its process and each source's blocks are what the
// test sets: `block` reads a node through the source its `owned` picks, and a node never set is not read. The row's
// process is one this app run started unless `setAttached` says it was attached to.
function notesOver(options: { refuses?: boolean } = {}) {
  const sent: Sent[] = [];
  const lines: string[] = [];
  let nodes: readonly RowNode[] = [{ node: 'n', owned: true }];
  let running = true;
  let attached = false;
  const blocks = {
    owned: new Map<string, string | null>(),
    passedDown: new Map<string, string | null>(),
  };
  const sourceOf = (node: RowNode) =>
    node.owned ? blocks.owned : blocks.passedDown;
  const notes = createStandingNotes({
    mailbox: {
      send: async (request): Promise<SendResult> => {
        const { data } = request;
        if (data?.kind === 'standing-changed') {
          sent.push([request.to.join(','), request.body, data.nodes]);
        }
        return options.refuses === true
          ? { ok: false, refusal: 'r' }
          : { ok: true, id: sent.length, receipts: Promise.resolve([]) };
      },
    },
    managers: () => [ROW],
    nodesOf: (rowId) => (rowId === ROW ? nodes : []),
    isRead: (node) => sourceOf(node).has(node.node),
    blockOf: (node) => sourceOf(node).get(node.node) ?? null,
    processRuns: () => running,
    attached: () => attached,
    title: () => TITLE,
    log: (line) => {
      lines.push(line);
    },
  });
  return {
    notes,
    sent,
    lines,
    pin: (text: string | null, node = 'n') =>
      notes.pinned(ROW, [{ node, text }]),
    block: (text: string | null, node = 'n', owned = true) => {
      (owned ? blocks.owned : blocks.passedDown).set(node, text);
    },
    setNodes: (next: readonly RowNode[]) => {
      nodes = next;
    },
    setRunning: (next: boolean) => {
      running = next;
    },
    setAttached: (next: boolean) => {
      attached = next;
    },
  };
}

type Notes = ReturnType<typeof notesOver>;

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

describe('createStandingNotes', () => {
  // Breaks if a block equal to what the row was given sends again, a first read or a rebind's node sends nothing, an
  // unread node reads as "no standing instructions now", a resting row is sent a note or keeps what it was given, a
  // node that left the row's chains goes untold or is told twice, a flip between sources sends an unchanged block, or
  // a pinned node's first read for an attached row is worded as a change, or a later change or a rebind's node as a
  // re-read.
  it.each<{ given: string; act: (notes: Notes) => void; sent: Sent[] }>([
    {
      given: 'pinned B, block now B2, process up',
      act: ({ notes, pin, block }) => {
        pin(B);
        block(B2);
        notes.check();
      },
      sent: [[ROW, standingChangedNote('n', B2), ['n']]],
    },
    {
      given: 'pinned B, block B',
      act: ({ notes, pin, block }) => {
        pin(B);
        block(B);
        notes.check();
      },
      sent: [],
    },
    {
      given: 'pinned null, first read B',
      act: ({ notes, pin, block }) => {
        pin(null);
        block(B);
        notes.check();
      },
      sent: [[ROW, standingChangedNote('n', B), ['n']]],
    },
    {
      given: 'attached, pinned null, first read B',
      act: ({ notes, pin, block, setAttached }) => {
        setAttached(true);
        pin(null);
        block(B);
        notes.check();
      },
      sent: [[ROW, standingRereadNote('n', B), ['n']]],
    },
    {
      given: 'attached, pinned null, first read B, then B2',
      act: ({ notes, pin, block, setAttached }) => {
        setAttached(true);
        pin(null);
        block(B);
        notes.check();
        block(B2);
        notes.check();
      },
      sent: [
        [ROW, standingRereadNote('n', B), ['n']],
        [ROW, standingChangedNote('n', B2), ['n']],
      ],
    },
    {
      given: 'attached, pinned B, first read B, then B2',
      act: ({ notes, pin, block, setAttached }) => {
        setAttached(true);
        pin(B);
        block(B);
        notes.check();
        block(B2);
        notes.check();
      },
      sent: [[ROW, standingChangedNote('n', B2), ['n']]],
    },
    {
      given:
        'attached, no pinned call for the node (a rebind added it), block B',
      act: ({ notes, block, setAttached }) => {
        setAttached(true);
        block(B);
        notes.check();
      },
      sent: [[ROW, standingChangedNote('n', B), ['n']]],
    },
    {
      given: 'pinned null, first read builds no block',
      act: ({ notes, pin, block }) => {
        pin(null);
        block(null);
        notes.check();
      },
      sent: [],
    },
    {
      given: 'no pinned call for the node (a rebind added it), block B',
      act: ({ notes, block }) => {
        block(B);
        notes.check();
      },
      sent: [[ROW, standingChangedNote('n', B), ['n']]],
    },
    {
      given: 'node not read, pinned B',
      act: ({ notes, pin }) => {
        pin(B);
        notes.check();
      },
      sent: [],
    },
    {
      given: 'process not running, then up again with no new pinned, block B2',
      act: ({ notes, pin, block, setRunning }) => {
        pin(B);
        block(B2);
        setRunning(false);
        notes.check();
        setRunning(true);
        notes.check();
      },
      sent: [[ROW, standingChangedNote('n', B2), ['n']]],
    },
    {
      given: 'the node left the row, pinned B',
      act: ({ notes, pin, block, setNodes }) => {
        pin(B);
        block(B2);
        setNodes([]);
        notes.check();
        notes.check();
      },
      sent: [[ROW, standingChangedNote('n', null), ['n']]],
    },
    {
      given: 'the node left the row, pinned null',
      act: ({ notes, pin, block, setNodes }) => {
        pin(null);
        block(B2);
        setNodes([]);
        notes.check();
      },
      sent: [],
    },
    {
      given: "pinned B, the node's owned flipped, block B",
      act: ({ notes, pin, block, setNodes }) => {
        pin(B);
        setNodes([{ node: 'n', owned: false }]);
        block(B, 'n', false);
        notes.check();
      },
      sent: [],
    },
  ])('check_SendsWhatDiffersFromWhatTheRowWasTold: $given', async (row) => {
    const notes = notesOver();

    row.act(notes);
    await settle();

    expect(notes.sent).toEqual(row.sent);
  });

  // Breaks if a change already sent is sent again.
  it('check_SecondCheck_SendsNothingMore', async () => {
    const notes = notesOver();
    notes.pin(B);
    notes.block(B2);

    notes.notes.check();
    notes.notes.check();
    await settle();

    expect(notes.sent).toEqual([[ROW, standingChangedNote('n', B2), ['n']]]);
  });

  // Breaks if two changed nodes send two events, or come in read order rather than the row's node order.
  it('check_TwoChangedNodes_OneEventInNodeOrder', async () => {
    const notes = notesOver();
    notes.setNodes([
      { node: 'managers', owned: false },
      { node: 'tiki-smash', owned: true },
    ]);
    notes.notes.pinned(ROW, [
      { node: 'managers', text: null },
      { node: 'tiki-smash', text: null },
    ]);
    notes.block('T', 'tiki-smash', true);
    notes.block('M', 'managers', false);

    notes.notes.check();
    await settle();

    expect(notes.sent).toEqual([
      [
        ROW,
        `${standingChangedNote('managers', 'M')}\n\n${standingChangedNote('tiki-smash', 'T')}`,
        ['managers', 'tiki-smash'],
      ],
    ]);
  });

  // Breaks if a refused note goes unlogged, or is sent again at the next check.
  it('check_Refused_LogsAndIsNotRetried', async () => {
    const notes = notesOver({ refuses: true });
    notes.pin(B);
    notes.block(B2);

    notes.notes.check();
    await settle();
    notes.notes.check();
    await settle();

    expect({ sent: notes.sent.length, lines: notes.lines }).toEqual({
      sent: 1,
      lines: [
        `standing note: ${TITLE}`,
        `standing note not sent to ${TITLE}: r`,
      ],
    });
  });

  // Breaks if `forget` keeps what a row was given, so its next process misses a block it was never pinned.
  it('forget_DropsWhatTheRowWasTold', async () => {
    const notes = notesOver();
    notes.pin(B);
    notes.block(B);

    notes.notes.forget(ROW);
    notes.notes.check();
    await settle();

    expect(notes.sent).toEqual([[ROW, standingChangedNote('n', B), ['n']]]);
  });
});

describe('standingChangedNote', () => {
  // Breaks if a node left with no records reads as an empty block.
  it('standingChangedNote_NullBlock', () => {
    expect(standingChangedNote('managers', null)).toBe(
      'Standing instructions changed (managers):\nNo standing instructions from managers now.',
    );
  });
});

describe('standingRereadNote', () => {
  // Breaks if a re-read after an app restart reads as a change.
  it('standingRereadNote_NamesTheRestart', () => {
    expect(standingRereadNote('managers', B)).toBe(
      `Current standing instructions (managers), re-read after an app restart; they may match what you hold:\n${B}`,
    );
  });
});
