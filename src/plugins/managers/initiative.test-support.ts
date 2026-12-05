import type { Initiative } from './contract';

// The `open` flag the intake tool prints for an item in `state`: true for new, routed and in progress.
export function intakeOpen(state: Initiative['state']): boolean {
  return state === 'new' || state === 'routed' || state === 'in progress';
}
