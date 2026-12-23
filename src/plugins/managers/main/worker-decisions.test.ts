import { describe, expect, it } from 'vitest';
import type { PinnedBlock } from '../../chat/contract';
import { initiativeOf } from '../contract.test-support';
import { loudTexts, type NodeRead } from './decision-blocks';
import { nodesOfDomains } from './domain-tree';
import {
  type CardLabel,
  cardsLine,
  createWorkerPackets,
  decisionsBlocks,
  type NodeDecisions,
} from './worker-decisions';

// managers/D54 is in force at both nodes: software-factory-work inherits it.
const SHARED =
  'managers/D54 [app.changes-owner] The app owns its changes — why: one owner — user 2026-12-01';
const FACTORY_OWN =
  'software-factory-work/D8 [factory.gate] Gate every change — why: review first — user 2026-12-02';
const MANAGERS_OWN =
  'managers/D60 [workers.cards] Name the cards — why: tracking — user 2026-12-03';

const REQUEST = `Build the packet that ${'carries the cards and decisions '.repeat(4)}`;

// `child` and `sibling` under `root`.
const PARENTS = { root: null, child: 'root', sibling: 'root' };

const ROOT_PROCESS =
  'root/D1 [push.ask] Push only when the user asks — why: shared branches — user 2026-12-01';
const CHILD_PROCESS =
  'child/D2 [tests.first] Run the tests first — why: green head — user 2026-12-02';
const CHILD_DESIGN =
  'child/D3 [packet.blocks] One block per node — why: re-send only what changed — user 2026-12-03';
const SIBLING_DESIGN =
  'sibling/D4 [forms.first] Forms go to the manager — why: one inbox — user 2026-12-04';

// What a fake read holds for a node: its block, null for a good read with none, or no good read.
type Held = string | null | 'unread' | 'no-program';

// A read holding `held` by node, leaving `notShown` records out of it; a node neither names holds a good read of no
// record.
function fakeRead(
  held: Readonly<Record<string, Held>>,
  notShown: Readonly<Record<string, number>> = {},
): NodeRead {
  const heldOf = (node: string): Held =>
    Object.hasOwn(held, node) ? held[node] : null;
  return {
    textOf(node) {
      const value = heldOf(node);
      return value === 'unread' || value === 'no-program' ? null : value;
    },
    notShownOf: (node) => notShown[node] ?? 0,
    isRead: (node) => heldOf(node) !== 'unread',
    isProgramMissing: (node) => heldOf(node) === 'no-program',
    isSettled: (node) => heldOf(node) !== 'unread',
  };
}

describe('cardsLine', () => {
  // Breaks if a title loses to the request, an untitled card shows its whole request or cuts it by UTF-16 units, the
  // cards lose their order or separator, or a worker with no cards gets a line.
  it.each<{ case: string; cards: CardLabel[]; line: string | null }>([
    {
      case: 'titled',
      cards: [
        {
          id: 'software-factory-work/I8',
          title: 'Worker start packet',
          text: REQUEST,
        },
      ],
      line: 'Your cards: software-factory-work/I8 — Worker start packet',
    },
    {
      case: 'untitled, the request cut to 80 code points',
      cards: [{ id: 'managers/I3', title: null, text: REQUEST }],
      line: `Your cards: managers/I3 — ${REQUEST.slice(0, 80)}`,
    },
    {
      case: 'untitled, the cut counting code points',
      cards: [{ id: 'managers/I3', title: null, text: '🙂'.repeat(100) }],
      line: `Your cards: managers/I3 — ${'🙂'.repeat(80)}`,
    },
    {
      case: 'two cards, in order',
      cards: [
        {
          id: 'software-factory-work/I8',
          title: 'Worker start packet',
          text: '',
        },
        { id: 'managers/I3', title: 'Brief merge', text: '' },
      ],
      line: 'Your cards: software-factory-work/I8 — Worker start packet; managers/I3 — Brief merge',
    },
    { case: 'none', cards: [], line: null },
  ])('cardsLine_Labels ($case)', ({ cards, line }) => {
    expect(cardsLine(cards)).toBe(line);
  });
});

function notShownLine(count: number, show: string): string {
  const [node] = show.split(' ');
  return `Not shown: ${count} more in force. Find one with \`decision search ${node} "<words>"\`, or list them all with \`decision show ${show}\`.`;
}

function unreadOf(node: string, scope: string): PinnedBlock {
  const heading = `Pinned and open decisions (${node})`;
  return {
    unread: heading,
    text: `${heading}\nNot read: run decision show ${node} ${scope} --brief`,
  };
}

describe('decisionsBlocks', () => {
  // Breaks if a record shared by two nodes prints twice or in the later block, a block left empty keeps its heading,
  // a node with no good read loses its Not read line, a node that leaves records out does not say how many or how to
  // find them, its count line is loud, or the blocks lose their order or merge.
  it.each<{
    case: string;
    reads: NodeDecisions[];
    blocks: PinnedBlock[];
    loud?: string[];
  }>([
    {
      case: 'one node',
      reads: [
        {
          node: 'managers',
          owned: true,
          lines: [SHARED, MANAGERS_OWN],
          notShown: 0,
          isSettled: true,
        },
      ],
      blocks: [
        `Pinned and open decisions (managers)\n${SHARED}\n${MANAGERS_OWN}`,
      ],
    },
    {
      case: 'a shared record printed once, in the first block',
      reads: [
        {
          node: 'software-factory-work',
          owned: true,
          lines: [FACTORY_OWN, SHARED],
          notShown: 0,
          isSettled: true,
        },
        {
          node: 'managers',
          owned: true,
          lines: [SHARED, MANAGERS_OWN],
          notShown: 0,
          isSettled: true,
        },
      ],
      blocks: [
        `Pinned and open decisions (software-factory-work)\n${FACTORY_OWN}\n${SHARED}`,
        `Pinned and open decisions (managers)\n${MANAGERS_OWN}`,
      ],
    },
    {
      case: 'a block left with no lines dropped',
      reads: [
        {
          node: 'software-factory-work',
          owned: true,
          lines: [SHARED],
          notShown: 0,
          isSettled: true,
        },
        {
          node: 'managers',
          owned: true,
          lines: [SHARED],
          notShown: 0,
          isSettled: true,
        },
      ],
      blocks: [`Pinned and open decisions (software-factory-work)\n${SHARED}`],
    },
    {
      case: 'no good read ever',
      reads: [
        {
          node: 'software-factory-work',
          owned: true,
          lines: [FACTORY_OWN],
          notShown: 0,
          isSettled: true,
        },
        {
          node: 'managers',
          owned: true,
          lines: null,
          notShown: 0,
          isSettled: true,
        },
      ],
      blocks: [
        `Pinned and open decisions (software-factory-work)\n${FACTORY_OWN}`,
        unreadOf('managers', '--own'),
      ],
    },
    {
      case: 'no good read for an ancestor',
      reads: [
        {
          node: 'managers',
          owned: false,
          lines: null,
          notShown: 0,
          isSettled: true,
        },
      ],
      blocks: [unreadOf('managers', '--own --passed-down')],
    },
    {
      case: 'some of the records left out',
      reads: [
        {
          node: 'managers',
          owned: true,
          lines: [MANAGERS_OWN],
          notShown: 9,
          isSettled: true,
        },
      ],
      blocks: [
        `Pinned and open decisions (managers)\n${MANAGERS_OWN}\n${notShownLine(9, 'managers')}`,
      ],
      loud: [`Pinned and open decisions (managers)\n${MANAGERS_OWN}`],
    },
    {
      case: 'every record of an ancestor left out',
      reads: [
        {
          node: 'managers',
          owned: false,
          lines: [],
          notShown: 12,
          isSettled: true,
        },
      ],
      blocks: [
        `Pinned and open decisions (managers)\n${notShownLine(12, 'managers --passed-down')}`,
      ],
      loud: [],
    },
    { case: 'no reads', reads: [], blocks: [] },
  ])(
    'decisionsBlocks_DedupedInOrder ($case)',
    ({
      reads,
      blocks,
      loud = blocks.map((block) =>
        typeof block === 'string' ? block : `Not read: ${block.unread}`,
      ),
    }) => {
      const built = decisionsBlocks(reads);

      expect({
        blocks: built.map(({ block }) => block),
        loud: loudTexts(built),
      }).toEqual({ blocks, loud });
    },
  );
});

describe('createWorkerPackets', () => {
  it('packetOf_UnlistedCard_NamedInTheLineAndItsBlockUnread', () => {
    const listed = initiativeOf({
      id: 'child/I1',
      title: 'Brief merge',
      text: 'Merge the briefs',
    });
    const packets = createWorkerPackets({
      nodesOf: () => [],
      standingOf: () => fakeRead({}),
      beyondOf: () => fakeRead({}),
      domainOf: () => null,
      listState: () => 'listed',
      labelOf: (card) => (card === listed.id ? listed : null),
    });

    const { packet } = packets.packetOf(['child/I1', 'child/I2']);

    expect(packet).toEqual({
      areCardsRead: false,
      cards: 'Your cards: child/I1 — Brief merge; child/I2',
      details: [
        'Your card child/I1:\nTitle: Brief merge\nRequest: Merge the briefs',
        { unread: 'Your card child/I2:', text: null },
      ],
      decisions: [],
    });
  });

  // Each store holds a good read with no block for every node a row leaves out.
  // Breaks if an owned node reads an ancestor's store or the reverse, a node's process records stop leading its other
  // records, a heading line or blank line leaks into a block, an empty node keeps a heading, a node with either read
  // unread or read with no `decision` program loses its Not read line, a root shared by two card domains shows twice or
  // after its children, or the packet counts as settled while a read has not ended.
  it.each<{
    case: string;
    cards: string[];
    ownedStanding?: Record<string, Held>;
    ownedBeyond?: Record<string, Held>;
    passedStanding?: Record<string, Held>;
    passedBeyond?: Record<string, Held>;
    decisions: PinnedBlock[];
    settled: boolean;
  }>([
    {
      case: 'an ancestor passing down a process record, an owned node a design record',
      cards: ['child/I1'],
      passedStanding: {
        root: `Standing instructions (root)\n${ROOT_PROCESS}\n`,
      },
      ownedBeyond: {
        child: `Pinned and open decisions (child)\n${CHILD_DESIGN}`,
      },
      decisions: [
        `Pinned and open decisions (root)\n${ROOT_PROCESS}`,
        `Pinned and open decisions (child)\n${CHILD_DESIGN}`,
      ],
      settled: true,
    },
    {
      case: 'an owned node, its process records then its other records',
      cards: ['child/I1'],
      ownedStanding: {
        child: `Standing instructions (child)\n${CHILD_PROCESS}`,
      },
      ownedBeyond: {
        child: `Pinned and open decisions (child)\n${CHILD_DESIGN}\n\n`,
      },
      decisions: [
        `Pinned and open decisions (child)\n${CHILD_PROCESS}\n${CHILD_DESIGN}`,
      ],
      settled: true,
    },
    {
      case: 'an ancestor read through the owned stores gives nothing',
      cards: ['child/I1'],
      ownedStanding: { root: `Standing instructions (root)\n${ROOT_PROCESS}` },
      ownedBeyond: {
        root: `Pinned and open decisions (root)\n${ROOT_PROCESS}`,
      },
      decisions: [],
      settled: true,
    },
    {
      case: 'an owned node with a read not ended',
      cards: ['child/I1'],
      ownedStanding: {
        child: `Standing instructions (child)\n${CHILD_PROCESS}`,
      },
      ownedBeyond: { child: 'unread' },
      decisions: [{ unread: 'Pinned and open decisions (child)', text: null }],
      settled: false,
    },
    {
      case: 'an ancestor read with no decision program',
      cards: ['child/I1'],
      passedStanding: { root: 'no-program' },
      ownedBeyond: {
        child: `Pinned and open decisions (child)\n${CHILD_DESIGN}`,
      },
      decisions: [
        unreadOf('root', '--own --passed-down'),
        `Pinned and open decisions (child)\n${CHILD_DESIGN}`,
      ],
      settled: true,
    },
    {
      case: 'two sibling card domains sharing a root',
      cards: ['child/I1', 'sibling/I2'],
      passedBeyond: {
        root: `Pinned and open decisions (root)\n${ROOT_PROCESS}`,
      },
      ownedBeyond: {
        child: `Pinned and open decisions (child)\n${CHILD_DESIGN}`,
        sibling: `Pinned and open decisions (sibling)\n${SIBLING_DESIGN}`,
      },
      decisions: [
        `Pinned and open decisions (root)\n${ROOT_PROCESS}`,
        `Pinned and open decisions (child)\n${CHILD_DESIGN}`,
        `Pinned and open decisions (sibling)\n${SIBLING_DESIGN}`,
      ],
      settled: true,
    },
  ])(
    'packetOf_ComposesEachNode ($case)',
    ({
      cards,
      ownedStanding = {},
      ownedBeyond = {},
      passedStanding = {},
      passedBeyond = {},
      decisions,
      settled,
    }) => {
      const stores = {
        ownedStanding: fakeRead(ownedStanding),
        ownedBeyond: fakeRead(ownedBeyond),
        passedStanding: fakeRead(passedStanding),
        passedBeyond: fakeRead(passedBeyond),
      };
      const packets = createWorkerPackets({
        nodesOf: (domains) => nodesOfDomains(PARENTS, domains),
        standingOf: (node) =>
          node.owned ? stores.ownedStanding : stores.passedStanding,
        beyondOf: (node) =>
          node.owned ? stores.ownedBeyond : stores.passedBeyond,
        domainOf: (card) => card.split('/')[0],
        listState: () => 'listed',
        labelOf: () => null,
      });

      const { packet, settled: isSettled } = packets.packetOf(cards);

      expect({
        decisions: packet.decisions.map(({ block }) => block),
        settled: isSettled,
      }).toEqual({ decisions, settled });
    },
  );

  it('packetOf_BothReadsLeaveRecordsOut_CountsBoth', () => {
    const packets = createWorkerPackets({
      nodesOf: (domains) => nodesOfDomains(PARENTS, domains),
      standingOf: () => fakeRead({}, { child: 3 }),
      beyondOf: () => fakeRead({}, { child: 4 }),
      domainOf: (card) => card.split('/')[0],
      listState: () => 'listed',
      labelOf: () => null,
    });

    const { packet } = packets.packetOf(['child/I1']);

    expect(packet.decisions).toEqual([
      {
        block: `Pinned and open decisions (child)\n${notShownLine(7, 'child')}`,
        loud: null,
      },
    ]);
  });

  it.each<{ list: 'reading' | 'failed'; text: string | null }>([
    { list: 'reading', text: null },
    {
      list: 'failed',
      text: 'Pinned and open decisions (your nodes)\nNot read: no domain ledger could be listed. Run decision show <node> --own --brief for a node you know.',
    },
  ])('packetOf_NoGoodList_OnlyTheFamilies ($list)', ({ list, text }) => {
    const held = `Pinned and open decisions (child)\n${CHILD_DESIGN}`;
    const packets = createWorkerPackets({
      nodesOf: (domains) => nodesOfDomains({}, domains),
      standingOf: () => fakeRead({}),
      beyondOf: () => fakeRead({ child: held }),
      domainOf: (card) => card.split('/')[0],
      listState: () => list,
      labelOf: () => null,
    });

    expect(packets.packetOf(['child/I1'])).toEqual({
      packet: {
        areCardsRead: false,
        cards: 'Your cards: child/I1',
        details: [{ unread: 'Your card ', text: null }],
        decisions: [
          {
            block: { unread: 'Pinned and open decisions (', text },
            loud: 'Not read: Pinned and open decisions (',
          },
        ],
      },
      settled: true,
    });
  });
});
