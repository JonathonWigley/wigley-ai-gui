import type { CardId } from '../contract';
import { type CardDetail, cardsBlockOf } from './cards-block';
import type { DomainBlocks } from './domain-blocks';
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

// One node's decisions in force for a worker's note: its record lines, or null when no good read is held.
export interface NodeDecisions {
  node: string;
  // Whether the worker's manager row owns the node; an ancestor's reads take `--passed-down`.
  owned: boolean;
  lines: readonly string[] | null;
}

// What a worker's note takes of one of a node's `decision show` reads.
export type NodeRead = Pick<
  DomainBlocks,
  'textOf' | 'isRead' | 'isProgramMissing' | 'isSettled'
>;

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

// A block per node, in order: `Decisions in force (<node>):` then its lines, a line whose record id an earlier line
// printed left out and a block left with no lines dropped; a node with no lines held is the one line `Not read: run
// decision show <node> --own --brief`, with `--passed-down` after `--own` for a node not owned.
export function decisionsBlocks(reads: readonly NodeDecisions[]): string[] {
  const printed = new Set<string>();
  const blocks: string[] = [];
  for (const { node, owned, lines } of reads) {
    if (lines === null) {
      const scope = owned ? '--own' : '--own --passed-down';
      blocks.push(`Not read: run decision show ${node} ${scope} --brief`);
      continue;
    }
    const unprinted = lines.filter((line) => {
      const id = RECORD_ID.exec(line)?.[1];
      if (id === undefined) {
        return true;
      }
      const isPrinted = printed.has(id);
      printed.add(id);
      return !isPrinted;
    });
    if (unprinted.length > 0) {
      blocks.push([`Decisions in force (${node}):`, ...unprinted].join('\n'));
    }
  }
  return blocks;
}

// A node's decisions in force: the record lines of its standing-instructions read, then those of its read of the
// decisions beyond them; null lines when either holds no good read.
export function nodeDecisions(
  node: string,
  owned: boolean,
  standing: NodeRead,
  beyond: NodeRead,
): NodeDecisions {
  const standingLines = recordLinesOf(standing, node);
  const beyondLines = recordLinesOf(beyond, node);
  const isUnread = standingLines === null || beyondLines === null;
  return {
    node,
    owned,
    lines: isUnread ? null : [...standingLines, ...beyondLines],
  };
}

// The record lines of the node's held block, its heading line and blank lines left out; null before a good read, after
// only failed ones, or when no `decision` program was found at the last good read.
function recordLinesOf(read: NodeRead, node: string): string[] | null {
  if (!read.isRead(node) || read.isProgramMissing(node)) {
    return null;
  }
  const block = read.textOf(node);
  return block === null
    ? []
    : block
        .split('\n')
        .slice(1)
        .filter((line) => line.trim() !== '');
}

// What a worker on some cards carries in its note: the nodes its cards' domains read, and its packet.
export interface WorkerPackets {
  // The nodes on the chains of the cards' ledgers' domains, root first, each once, a card domain owned.
  nodesOf(cards: readonly CardId[]): RowNode[];
  // The cards line, cards block and decisions blocks of a worker working on `cards`, as last read, and whether both decisions reads
  // of every node have ended.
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
      const nodes = nodesOf(cards);
      const reads = nodes.map((node) =>
        nodeDecisions(
          node.node,
          node.owned,
          deps.standingOf(node),
          deps.beyondOf(node),
        ),
      );
      const listed = cards.map((card) => ({
        card,
        detail: deps.labelOf(card),
      }));
      return {
        packet: {
          cards: cardsLine(
            listed.map(({ card, detail }) => ({
              id: card,
              title: detail?.title ?? null,
              text: detail?.text ?? '',
            })),
          ),
          details: cardsBlockOf(
            listed.flatMap(({ detail }) => (detail === null ? [] : [detail])),
          ),
          decisions: decisionsBlocks(reads),
        },
        settled: nodes.every(
          (node) =>
            deps.standingOf(node).isSettled(node.node) &&
            deps.beyondOf(node).isSettled(node.node),
        ),
      };
    },
  };
}
