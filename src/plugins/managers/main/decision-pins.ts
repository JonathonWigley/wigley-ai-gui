import type { CompactionTrigger } from '../../../contracts/agent';
import type { PluginLog } from '../../../contracts/log';
import type { MailboxMainExports } from '../../mailbox/contract';
import { decisionKnowsNoDomain } from './decision-exit';
import {
  type DomainBlockSource,
  headedBlock,
  recordCount,
} from './domain-blocks';
import type { RowNode } from './domain-tree';
import { sendEvent } from './send-event';

const HEADING = 'Decisions in force';
// The first line of `decisionsText`, after a compaction or a restart.
function leadLine(after: 'compaction' | 'restart'): string {
  return `Decisions in force after the ${after}, beyond the standing instructions your system prompt pins, as \`decision show <node> --own --not-kind process --brief\` prints them now, with \`--passed-down\` for a node you do not own:`;
}

// The block of a node's decisions in force, headed `Decisions in force (<node>)`.
export const decisionsBlock = headedBlock(HEADING);

// The records of a node a manager owns beyond its standing instructions: its own records of every kind but `process`.
export const BEYOND_STANDING: DomainBlockSource = {
  program: 'decision',
  runName: (domain) => `decision show ${domain} --not-kind process`,
  args: (domain) => [
    'show',
    domain,
    '--own',
    '--not-kind',
    'process',
    '--brief',
    '--qualified',
  ],
  knowsNoDomain: decisionKnowsNoDomain,
  block: decisionsBlock,
  changedLine: (domain, block) =>
    `decisions in force ${domain}: ${recordCount(block)} records`,
};

// The records beyond the standing instructions that an ancestor node passes down to a manager that does not own it.
export const PASSED_DOWN_BEYOND_STANDING: DomainBlockSource = {
  program: 'decision',
  runName: (domain) =>
    `decision show ${domain} --passed-down --not-kind process`,
  args: (domain) => [
    'show',
    domain,
    '--own',
    '--passed-down',
    '--not-kind',
    'process',
    '--brief',
    '--qualified',
  ],
  knowsNoDomain: decisionKnowsNoDomain,
  block: decisionsBlock,
  changedLine: (domain, block) =>
    `decisions in force ${domain} passed down: ${recordCount(block)} records`,
};

export interface DecisionPinsDeps {
  mailbox: Pick<MailboxMainExports, 'send'>;
  // Whether the row is a real manager; a demo manager is not.
  isManager(rowId: string): boolean;
  // The nodes on the chains of the row's domains, root first, each once.
  nodesOf(rowId: string): readonly RowNode[];
  // The node's decisions in force as last read; null for none.
  blockOf(node: RowNode): string | null;
  // Whether the node's last read found no decision in force.
  isEmpty(node: RowNode): boolean;
  // Whether the row's process runs: false for a resting row.
  processRuns(rowId: string): boolean;
  title(rowId: string): string;
  log: PluginLog;
}

function nodeSection(
  node: RowNode,
  deps: Pick<DecisionPinsDeps, 'blockOf' | 'isEmpty'>,
): string {
  const block = deps.blockOf(node);
  if (block !== null) {
    return block;
  }
  return deps.isEmpty(node)
    ? `${HEADING} (${node.node}): none.`
    : `${HEADING} (${node.node}): not read; run decision show ${node.node} --own${node.owned ? '' : ' --passed-down'} --not-kind process.`;
}

export function decisionsText(
  after: 'compaction' | 'restart',
  nodes: readonly RowNode[],
  deps: Pick<DecisionPinsDeps, 'blockOf' | 'isEmpty'>,
): string {
  return [
    leadLine(after),
    ...nodes.map((node) => nodeSection(node, deps)),
  ].join('\n\n');
}

// Sends a real manager whose process runs, at each compaction it finished, one `decisions-pinned` event through the
// mailbox holding each node's decisions in force beyond the standing instructions, root first; a node read with none
// gets a `none` line, and one not read a line telling the manager to run `decision show` itself. The event leads the row's next turn, and is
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

  const pin = (
    rowId: string,
    after: 'compaction' | 'restart',
    isImportant: boolean,
  ): void => {
    const nodes = deps.nodesOf(rowId);
    const isPinned =
      deps.isManager(rowId) && deps.processRuns(rowId) && nodes.length > 0;
    if (!isPinned) {
      return;
    }
    const title = deps.title(rowId);
    log(`decisions pinned: ${title}`);
    sendEvent(
      deps.mailbox,
      rowId,
      decisionsText(after, nodes, deps),
      {
        kind: 'decisions-pinned',
        domains: nodes.filter(({ owned }) => owned).map(({ node }) => node),
      },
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
