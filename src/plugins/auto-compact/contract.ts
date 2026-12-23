import type { SlotKey } from '../../contracts/state';

export const autoCompactMinTokensSlot: SlotKey<number, 'main', 'auto-compact'> =
  { id: 'auto-compact.minTokens', process: 'main', kind: 'value' };
