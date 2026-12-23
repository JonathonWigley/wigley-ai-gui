import { STANDING_HEADING } from './decision-blocks';
import { decisionKnowsNoDomain } from './decision-exit';
import {
  type DomainBlockSource,
  headedBlock,
  recordCount,
} from './domain-blocks';

// The pinned block of a domain's standing instructions, headed `Standing instructions (<domain>)`.
export const standingBlock = headedBlock(STANDING_HEADING);

// The standing instructions of a node a manager owns, its own records alone, read with
// `decision show <domain> --own --kind process --brief --qualified`; a read logs `standing instructions <domain>: <n> records`
// when the block changed.
export const STANDING_INSTRUCTIONS: DomainBlockSource = {
  program: 'decision',
  runName: (domain) => `decision show ${domain}`,
  args: (domain) => [
    'show',
    domain,
    '--own',
    '--kind',
    'process',
    '--brief',
    '--qualified',
  ],
  everyRecordFlag: '--unpinned',
  knowsNoDomain: decisionKnowsNoDomain,
  block: standingBlock,
  changedLine: (domain, block) =>
    `standing instructions ${domain}: ${recordCount(block)} records`,
};

// The standing instructions an ancestor node passes down to a manager that does not own it, its own records with
// `inherit` alone, read with `decision show <domain> --own --passed-down --kind process --brief --qualified`; a read logs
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
    '--qualified',
  ],
  everyRecordFlag: '--unpinned',
  knowsNoDomain: decisionKnowsNoDomain,
  block: standingBlock,
  changedLine: (domain, block) =>
    `standing instructions ${domain} passed down: ${recordCount(block)} records`,
};
