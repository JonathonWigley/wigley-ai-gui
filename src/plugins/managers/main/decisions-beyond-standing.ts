import { DECISIONS_HEADING } from './decision-blocks';
import { decisionKnowsNoDomain } from './decision-exit';
import {
  type DomainBlockSource,
  headedBlock,
  recordCount,
} from './domain-blocks';

const decisionsBlock = headedBlock(DECISIONS_HEADING);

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
  everyRecordFlag: '--unpinned',
  knowsNoDomain: decisionKnowsNoDomain,
  block: decisionsBlock,
  changedLine: (domain, block) =>
    `pinned and open decisions ${domain}: ${recordCount(block)} records`,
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
  everyRecordFlag: '--unpinned',
  knowsNoDomain: decisionKnowsNoDomain,
  block: decisionsBlock,
  changedLine: (domain, block) =>
    `pinned and open decisions ${domain} passed down: ${recordCount(block)} records`,
};
