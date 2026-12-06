import type { DomainBlockSource } from './domain-blocks';

const HEADING = 'Standing instructions';
// `decision show`'s exit for a domain it does not know.
const UNKNOWN_DOMAIN_EXIT = 2;

// The pinned block of a domain's standing instructions: `Standing instructions (<domain>)`, then `output` verbatim,
// its trailing whitespace trimmed; null when nothing is left.
export function standingBlock(domain: string, output: string): string | null {
  const records = output.trimEnd();
  return records === '' ? null : `${HEADING} (${domain})\n${records}`;
}

// The standing instructions of a node a manager owns, its own records alone, read with
// `decision show <domain> --own --kind process --brief`; a read logs `standing instructions <domain>: <n> records`
// when the block changed.
export const STANDING_INSTRUCTIONS: DomainBlockSource = {
  program: 'decision',
  runName: (domain) => `decision show ${domain}`,
  args: (domain) => ['show', domain, '--own', '--kind', 'process', '--brief'],
  unknownDomainExit: UNKNOWN_DOMAIN_EXIT,
  block: standingBlock,
  changedLine: (domain, block) =>
    `standing instructions ${domain}: ${recordCount(block)} records`,
};

// The standing instructions an ancestor node passes down to a manager that does not own it, its own records with
// `inherit` alone, read with `decision show <domain> --own --passed-down --kind process --brief`; a read logs
// `standing instructions <domain> passed down: <n> records` when the block changed.
export const PASSED_DOWN_INSTRUCTIONS: DomainBlockSource = {
  program: 'decision',
  runName: (domain) => `decision show ${domain} --passed-down`,
  args: (domain) => [
    'show',
    domain,
    '--own',
    '--passed-down',
    '--kind',
    'process',
    '--brief',
  ],
  unknownDomainExit: UNKNOWN_DOMAIN_EXIT,
  block: standingBlock,
  changedLine: (domain, block) =>
    `standing instructions ${domain} passed down: ${recordCount(block)} records`,
};

// The block's record lines, its heading left out; 0 for no block.
function recordCount(block: string | null): number {
  return block === null ? 0 : block.split('\n').length - 1;
}
