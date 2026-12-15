import { type Initiative, isOpenState } from './contract';

// The `open` flag the intake tool prints for an item in `state`.
export function intakeOpen(state: Initiative['state']): boolean {
  return isOpenState(state);
}
