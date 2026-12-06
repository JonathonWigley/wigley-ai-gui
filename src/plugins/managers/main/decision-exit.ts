import type { ProcessResult } from '../../../contracts/processes';

// `decision`'s exit for any input error: an unknown domain, or a domain tree it cannot load.
const INPUT_ERROR_EXIT = 2;
// The stderr line `decision` prints for a domain with no folder or alias.
const UNKNOWN_DOMAIN_LINE = /^decision: unknown domain /m;

// Whether a `decision` run ended on a domain it does not know, told apart from a tree error that exits the same.
export function decisionKnowsNoDomain(result: ProcessResult): boolean {
  return (
    result.code === INPUT_ERROR_EXIT && UNKNOWN_DOMAIN_LINE.test(result.stderr)
  );
}
