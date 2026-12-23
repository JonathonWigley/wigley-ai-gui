import type { CardId } from '../contract';
import type { PinnedBlock } from '../../chat/contract';
import { type CardDetail, cardBlockOf } from './cards-block';
import {
  areDecisionsSettled,
  blockWithNotShown,
  DECISIONS_HEADING,
  isReadWell,
  type ListState,
  type NodeBlock,
  type NodeRead,
  unlistedDecisions,
  unreadBlock,
} from './decision-blocks';
import type { RowNode } from './domain-tree';
import type { WorkerPacket } from './worker-note';

// How much of an untitled card's request its label shows, in code points.
const REQUEST_LABEL_CODE_POINTS = 80;
// The record id a `decision show --qualified` line opens on: `<domain>/D<n>`.
const RECORD_ID = /^(\S+\/D\d+)(?:\s|$)/;

// A worker's card as its cards line names it: its id, its title, null for none, and its request text.
export interface CardLabel {
  id: CardId;
  title: string | null;
  text: string;
}

// One node's decisions for a worker's note: its record lines, or null when no good read is held, and how many records in
// force its reads leave out.
export interface NodeDecisions extends RowNode {
  lines: readonly string[] | null;
  notShown: number;
  isSettled: boolean;
}

// `Your cards: <id> — <label>; …`, a label being the card's title, else its request with its whitespace runs made one
// space and cut to 80 code points; a card with neither shows its id alone. Null for no cards.
export function cardsLine(cards: readonly CardLabel[]): string | null {
  return cards.length === 0
    ? null
    : `Your cards: ${cards.map(cardLabelText).join('; ')}`;
}

function cardLabelText({ id, title, text }: CardLabel): string {
  const label =
    title ??
    [...text.replace(/\s+/g, ' ').trim()]
      .slice(0, REQUEST_LABEL_CODE_POINTS)
      .join('');
  return label === '' ? id : `${id} — ${label}`;
}

// A block per node, in order: `Pinned and open decisions (<node>)` then its lines, a line whose record id an earlier
// line printed left out, and its `Not shown:` line when its reads leave records out; a block with neither is dropped.
export function decisionsBlocks(reads: readonly NodeDecisions[]): NodeBlock[] {
  const printed = new Set<string>();
  return reads
    .map((read) => {
      if (read.lines === null) {
        return unreadBlock(read, DECISIONS_HEADING, read.isSettled);
      }
      const unprinted = read.lines.filter((line) => {
        const id = RECORD_ID.exec(line)?.[1];
        if (id === undefined) {
          return true;
        }
        const isPrinted = printed.has(id);
        printed.add(id);
        return !isPrinted;
      });
      const loud =
        unprinted.length === 0
          ? null
          : [`${DECISIONS_HEADING} (${read.node})`, ...unprinted].join('\n');
      return blockWithNotShown(
        read,
        DECISIONS_HEADING,
        'all',
        loud,
        read.notShown,
      );
    })
    .filter((block) => block !== null);
}

// A node's decisions: the record lines of its standing-instructions read, then those of its read of the decisions
// beyond them; null lines when either holds no good read.
export function nodeDecisions(
  { node, owned }: RowNode,
  standing: NodeRead,
  beyond: NodeRead,
): NodeDecisions {
  const isRead = isReadWell(standing, node) && isReadWell(beyond, node);
  return {
    node,
    owned,
    lines: isRead
      ? [...recordLinesOf(standing, node), ...recordLinesOf(beyond, node)]
      : null,
    notShown: standing.notShownOf(node) + beyond.notShownOf(node),
    isSettled: standing.isSettled(node) && beyond.isSettled(node),
  };
}

// The record lines of the node's held block, its heading line and blank lines left out.
function recordLinesOf(read: NodeRead, node: string): string[] {
  return (read.textOf(node) ?? '')
    .split('\n')
    .slice(1)
    .filter((line) => line.trim() !== '');
}

// What a worker on some cards carries in its note: the nodes its cards' domains read, and its packet.
export interface WorkerPackets {
  // The nodes on the chains of the cards' ledgers' domains, root first, each once, a card domain owned.
  nodesOf(cards: readonly CardId[]): RowNode[];
  packetOf(cards: readonly CardId[]): {
    packet: WorkerPacket;
    settled: boolean;
  };
}

export function createWorkerPackets(deps: {
  // The nodes on the chains of `domains`, root first, each once.
  nodesOf(domains: readonly string[]): RowNode[];
  // The read of the node's standing instructions.
  standingOf(node: RowNode): NodeRead;
  // The read of the node's decisions beyond its standing instructions.
  beyondOf(node: RowNode): NodeRead;
  // The domain of the card's ledger; null for an id that names no ledger.
  domainOf(card: CardId): string | null;
  // The card as last listed; null when no list holds the card.
  labelOf(card: CardId): CardDetail | null;
  listState(): ListState;
}): WorkerPackets {
  // The domains of the cards' ledgers, each once, in the order the cards list them.
  const domainsOf = (cards: readonly CardId[]): string[] => [
    ...new Set(
      cards.flatMap((card) => {
        const domain = deps.domainOf(card);
        return domain === null ? [] : [domain];
      }),
    ),
  ];

  const nodesOf = (cards: readonly CardId[]): RowNode[] =>
    deps.nodesOf(domainsOf(cards));

  return {
    nodesOf,
    packetOf(cards) {
      const list = deps.listState();
      const nodes = list === 'listed' ? nodesOf(cards) : [];
      const listed = cards.map((card) => ({
        card,
        detail: deps.labelOf(card),
      }));
      const details = listed.map(({ card, detail }): PinnedBlock =>
        detail === null
          ? { unread: `Your card ${card}:`, text: null }
          : cardBlockOf(detail),
      );
      return {
        packet: {
          areCardsRead:
            list === 'listed' && listed.every(({ detail }) => detail !== null),
          cards: cardsLine(
            listed.map(({ card, detail }) => ({
              id: card,
              title: detail?.title ?? null,
              text: detail?.text ?? '',
            })),
          ),
          details:
            list === 'listed'
              ? details
              : [{ unread: 'Your card ', text: null }],
          decisions:
            list === 'listed'
              ? decisionsBlocks(
                  nodes.map((node) =>
                    nodeDecisions(
                      node,
                      deps.standingOf(node),
                      deps.beyondOf(node),
                    ),
                  ),
                )
              : [unlistedDecisions(list)],
        },
        settled: areDecisionsSettled(nodes, deps.standingOf, deps.beyondOf),
      };
    },
  };
}
