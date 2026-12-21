import type { PluginLog } from '../../../contracts/log';
import type { ProcessRunner } from '../../../contracts/processes';
import type { CardId } from '../contract';
import { decisionKnowsNoDomain } from './decision-exit';
import { createDomainBlocks, type DomainBlockSource } from './domain-blocks';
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

// One domain's decisions in force for a worker's note: the lines `decision show` printed, or null when no good read
// is held.
export interface DomainDecisions {
  domain: string;
  lines: readonly string[] | null;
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

// A block per read, in order: `Decisions in force (<domain>):` then its lines, a line whose record id an earlier line
// printed left out and a block left with no lines dropped; a read with no lines held is the one line `Not read: run
// decision show <domain> --brief`. The blocks joined with a blank line; null for none.
export function decisionsBlocks(
  reads: readonly DomainDecisions[],
): string | null {
  const printed = new Set<string>();
  const blocks: string[] = [];
  for (const { domain, lines } of reads) {
    if (lines === null) {
      blocks.push(`Not read: run decision show ${domain} --brief`);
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
      blocks.push([`Decisions in force (${domain}):`, ...unprinted].join('\n'));
    }
  }
  return blocks.length === 0 ? null : blocks.join('\n\n');
}

// A domain's decisions in force, every record inherited included, each line led by its qualified id; a read logs
// `worker decisions <domain>: <n> records` when the lines changed.
const WORKER_DECISIONS: DomainBlockSource = {
  program: 'decision',
  runName: (domain) => `decision show ${domain} --brief --qualified`,
  args: (domain) => ['show', domain, '--brief', '--qualified'],
  knowsNoDomain: decisionKnowsNoDomain,
  block: (_domain, output) => {
    const records = output.trimEnd();
    return records === '' ? null : records;
  },
  changedLine: (domain, block) =>
    `worker decisions ${domain}: ${recordLinesOf(block).length} records`,
};

function recordLinesOf(block: string | null): string[] {
  return block === null
    ? []
    : block.split('\n').filter((line) => line.trim() !== '');
}

// Holds each domain's decisions for workers' notes, read as `createDomainBlocks` reads a block, with its `refresh`,
// `ensure`, `isSettled` and `dispose`; `changed` hears each domain whose held read changed.
export interface WorkerDecisions {
  refresh(domains: readonly string[]): void;
  ensure(domains: readonly string[]): void;
  // The domain's last good lines; null lines before a good read, after only failed ones, or when no `decision`
  // program was found at the domain's last good read; null for a domain `decision` does not know.
  readOf(domain: string): DomainDecisions | null;
  isSettled(domain: string): boolean;
  dispose(): void;
}

export function createWorkerDecisions(deps: {
  processes: Pick<ProcessRunner, 'run' | 'resolveProgram'>;
  log: PluginLog;
  changed?: () => void;
}): WorkerDecisions {
  const blocks = createDomainBlocks({
    processes: deps.processes,
    log: deps.log,
    source: WORKER_DECISIONS,
    changed: () => deps.changed?.(),
  });
  return {
    refresh: (domains) => blocks.refresh(domains),
    ensure: (domains) => blocks.ensure(domains),
    readOf(domain) {
      if (!blocks.isRead(domain) || blocks.isProgramMissing(domain)) {
        return { domain, lines: null };
      }
      const text = blocks.textOf(domain);
      const isUnknownDomain = text === null && !blocks.isEmpty(domain);
      return isUnknownDomain ? null : { domain, lines: recordLinesOf(text) };
    },
    isSettled: (domain) => blocks.isSettled(domain),
    dispose: () => blocks.dispose(),
  };
}

// What a worker on some cards carries in its note: the cards' domains, and its packet.
export interface WorkerPackets {
  // The domains of the cards' ledgers, each once, in the order the cards list them.
  domainsOf(cards: readonly CardId[]): string[];
  // The cards line and decisions blocks of a worker working on `cards`, as last read, and whether every card domain's
  // decisions read has ended.
  packetOf(cards: readonly CardId[]): {
    packet: WorkerPacket;
    settled: boolean;
  };
}

export function createWorkerPackets(deps: {
  decisions: Pick<WorkerDecisions, 'readOf' | 'isSettled'>;
  // The domain of the card's ledger; null for an id that names no ledger.
  domainOf(card: CardId): string | null;
  // The card's title and request as last listed; null when no list holds the card.
  labelOf(card: CardId): { title: string | null; text: string } | null;
}): WorkerPackets {
  const domainsOf = (cards: readonly CardId[]): string[] => [
    ...new Set(
      cards.flatMap((card) => {
        const domain = deps.domainOf(card);
        return domain === null ? [] : [domain];
      }),
    ),
  ];

  const cardLabelOf = (card: CardId): CardLabel => {
    const label = deps.labelOf(card);
    return { id: card, title: label?.title ?? null, text: label?.text ?? '' };
  };

  return {
    domainsOf,
    packetOf(cards) {
      const domains = domainsOf(cards);
      const reads = domains.flatMap((domain) => {
        const read = deps.decisions.readOf(domain);
        return read === null ? [] : [read];
      });
      return {
        packet: {
          cards: cardsLine(cards.map(cardLabelOf)),
          decisions: decisionsBlocks(reads),
        },
        settled: domains.every((domain) => deps.decisions.isSettled(domain)),
      };
    },
  };
}
