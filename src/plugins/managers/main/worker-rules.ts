import type { DomainBlockSource } from './domain-blocks';

// `decision worker-rules`' exit for a domain it does not know.
const UNKNOWN_DOMAIN_EXIT = 2;

// The block of a node's worker rules: `Rules from <node>:`, then `output` verbatim, its trailing whitespace trimmed;
// null when nothing is left.
export function workerRulesBlock(node: string, output: string): string | null {
  const rules = output.trimEnd();
  return rules === '' ? null : `Rules from ${node}:\n${rules}`;
}

// The worker rules a node's `worker-rules.md` holds, read with `decision worker-rules <node> --show`; a read logs
// `worker rules <node>: <n> lines` when the block changed.
export const WORKER_RULES: DomainBlockSource = {
  program: 'decision',
  runName: (node) => `decision worker-rules ${node}`,
  args: (node) => ['worker-rules', node, '--show'],
  unknownDomainExit: UNKNOWN_DOMAIN_EXIT,
  block: workerRulesBlock,
  changedLine: (node, block) =>
    `worker rules ${node}: ${ruleLineCount(block)} lines`,
};

// The block's rule lines, its heading left out; 0 for no block.
function ruleLineCount(block: string | null): number {
  return block === null ? 0 : block.split('\n').length - 1;
}
