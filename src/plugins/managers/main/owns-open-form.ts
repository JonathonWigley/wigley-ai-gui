import type { KeyedSlotReader } from '../../../contracts/state';
import type { HeldRound } from '../../forms/contract';
import type { SessionsMainExports } from '../../sessions/contract';

// Whether the row owns an open form: a round held under it, or a form a close guard refuses its close for.
export function ownsOpenForm(
  held: KeyedSlotReader<readonly HeldRound[]>,
  sessions: Pick<SessionsMainExports, 'closeRefusal'>,
  rowId: string,
): boolean {
  const holdsRound = (held.get(rowId)?.length ?? 0) > 0;
  const showsForm = sessions.closeRefusal(rowId) !== null;
  return holdsRound || showsForm;
}
