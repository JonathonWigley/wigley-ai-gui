import type { PluginLog } from '../../../contracts/log';
import type { MailboxMainExports } from '../../mailbox/contract';
import { decisionKnowsNoDomain } from './decision-exit';
import type { DomainBlockSource } from './domain-blocks';
import { sendEvent } from './send-event';

const HEADING = 'Decisions in force';
const LEAD_LINE =
  'Decisions in force after the compaction, as `decision show <domain> --brief` prints them now:';

// The block of a domain's decisions in force: `Decisions in force (<domain>)`, then `output` verbatim, its trailing
// whitespace trimmed; null when nothing is left.
export function decisionsBlock(domain: string, output: string): string | null {
  const records = output.trimEnd();
  return records === '' ? null : `${HEADING} (${domain})\n${records}`;
}

// Every decision in force at a domain a manager owns, read with `decision show <domain> --brief`, one line per record;
// a read logs `decisions in force <domain>: <n> records` when the block changed.
export const DECISIONS_IN_FORCE: DomainBlockSource = {
  program: 'decision',
  runName: (domain) => `decision show ${domain} --brief`,
  args: (domain) => ['show', domain, '--brief'],
  knowsNoDomain: decisionKnowsNoDomain,
  block: decisionsBlock,
  changedLine: (domain, block) =>
    `decisions in force ${domain}: ${recordCount(block)} records`,
};

// The block's non-empty record lines, its heading left out; 0 for no block.
function recordCount(block: string | null): number {
  if (block === null) {
    return 0;
  }
  return block
    .split('\n')
    .slice(1)
    .filter((line) => line.trim() !== '').length;
}

export interface DecisionPinsDeps {
  mailbox: Pick<MailboxMainExports, 'send'>;
  // Whether the row is a real manager; a demo manager is not.
  isManager(rowId: string): boolean;
  // The row's domains, root first.
  domainsOf(rowId: string): readonly string[];
  // The domain's decisions in force as last read; null for none.
  blockOf(domain: string): string | null;
  // Whether the domain's decisions in force have been read.
  isRead(domain: string): boolean;
  // Whether the row's process runs: false for a resting row.
  processRuns(rowId: string): boolean;
  title(rowId: string): string;
  log: PluginLog;
}

// Sends a real manager whose process runs, at each compaction it finished, one `decisions-pinned` event through the
// mailbox holding each of its domains' decisions in force, root first; a domain not read, or read as none, gets a line
// telling the manager to run `decision show` itself. The event leads the row's next turn, and is sent `important`
// while a turn of the row runs, between `turnStarted` and `turnFinished`, so a compaction inside a turn reaches that
// turn. A refusal is logged and not sent again. `forget` drops the row's turn state: a closed row, or one whose
// process ended.
export function createDecisionPins(deps: DecisionPinsDeps): {
  compacted(rowId: string): void;
  turnStarted(rowId: string): void;
  turnFinished(rowId: string): void;
  forget(rowId: string): void;
} {
  const { log } = deps;
  // Each row with a turn running.
  const inTurn = new Set<string>();

  const domainSection = (domain: string): string => {
    const block = deps.isRead(domain) ? deps.blockOf(domain) : null;
    return (
      block ??
      `${HEADING} (${domain}): not read; run decision show ${domain}.`
    );
  };

  return {
    compacted(rowId) {
      const domains = deps.domainsOf(rowId);
      const isPinned =
        deps.isManager(rowId) && deps.processRuns(rowId) && domains.length > 0;
      if (!isPinned) {
        return;
      }
      const title = deps.title(rowId);
      log(`decisions pinned: ${title}`);
      sendEvent(
        deps.mailbox,
        rowId,
        [LEAD_LINE, ...domains.map(domainSection)].join('\n\n'),
        { kind: 'decisions-pinned', domains },
        (reason) => log(`decisions not pinned to ${title}: ${reason}`),
        undefined,
        inTurn.has(rowId),
      );
    },
    turnStarted(rowId) {
      inTurn.add(rowId);
    },
    turnFinished(rowId) {
      inTurn.delete(rowId);
    },
    forget(rowId) {
      inTurn.delete(rowId);
    },
  };
}
