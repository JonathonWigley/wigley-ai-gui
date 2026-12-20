import type { CompactionTrigger } from '../../../contracts/agent';
import type { PluginLog } from '../../../contracts/log';
import type { MailboxMainExports } from '../../mailbox/contract';
import { decisionKnowsNoDomain } from './decision-exit';
import {
  type DomainBlockSource,
  headedBlock,
  recordCount,
} from './domain-blocks';
import { sendEvent } from './send-event';

const HEADING = 'Decisions in force';
// The event's first line, after a compaction or a restart.
function leadLine(after: 'compaction' | 'restart'): string {
  return `Decisions in force after the ${after}, as \`decision show <domain> --brief\` prints them now:`;
}

// The block of a domain's decisions in force, headed `Decisions in force (<domain>)`.
export const decisionsBlock = headedBlock(HEADING);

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

export interface DecisionPinsDeps {
  mailbox: Pick<MailboxMainExports, 'send'>;
  // Whether the row is a real manager; a demo manager is not.
  isManager(rowId: string): boolean;
  // The row's domains, root first.
  domainsOf(rowId: string): readonly string[];
  // The domain's decisions in force as last read; null for none.
  blockOf(domain: string): string | null;
  // Whether the domain's last read found no decision in force.
  isEmpty(domain: string): boolean;
  // Whether the row's process runs: false for a resting row.
  processRuns(rowId: string): boolean;
  title(rowId: string): string;
  log: PluginLog;
}

// Sends a real manager whose process runs, at each compaction it finished, one `decisions-pinned` event through the
// mailbox holding each of its domains' decisions in force, root first; a domain read with none gets a `none` line, and
// one not read a line telling the manager to run `decision show` itself. The event leads the row's next turn, and is
// sent `important` for a compaction other than the app's own inside a turn of the row, between `turnStarted` and
// `turnFinished`, so that turn reads it; an app compaction runs only on an idle process, and its pin waits for the next
// turn rather than waking the row. `restarted` sends the same event, for the next turn, at a restart that loaded no
// rules by a compaction. A refusal is logged and not sent again. `forget` drops the row's turn state: a closed row, or
// one whose process ended.
export function createDecisionPins(deps: DecisionPinsDeps): {
  compacted(rowId: string, trigger: CompactionTrigger): void;
  restarted(rowId: string): void;
  turnStarted(rowId: string): void;
  turnFinished(rowId: string): void;
  forget(rowId: string): void;
} {
  const { log } = deps;
  // Each row with a turn running.
  const inTurn = new Set<string>();

  const domainSection = (domain: string): string => {
    const block = deps.blockOf(domain);
    if (block !== null) {
      return block;
    }
    return deps.isEmpty(domain)
      ? `${HEADING} (${domain}): none.`
      : `${HEADING} (${domain}): not read; run decision show ${domain}.`;
  };

  const pin = (
    rowId: string,
    after: 'compaction' | 'restart',
    isImportant: boolean,
  ): void => {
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
      [leadLine(after), ...domains.map(domainSection)].join('\n\n'),
      { kind: 'decisions-pinned', domains },
      (reason) => log(`decisions not pinned to ${title}: ${reason}`),
      undefined,
      isImportant,
    );
  };

  return {
    compacted(rowId, trigger) {
      pin(rowId, 'compaction', trigger !== 'app' && inTurn.has(rowId));
    },
    restarted(rowId) {
      pin(rowId, 'restart', false);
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
