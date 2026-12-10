import type { TurnBlock } from '../../../contracts/agent';
import { resetTimeText } from '../../../shared/clock-text';
import type { BlockInput } from '../layouts/layout';

// What a blocked row shows: a limit that resets by itself names the time and
// the `waiting` messages; every other block names what the user does to end it.
export function blockInput(
  block: TurnBlock,
  waiting: number,
  now: number,
): BlockInput {
  switch (block.reason) {
    case 'limit': {
      if (block.resetsAt === null) {
        return {
          text: 'Limit reached · send a message to try again',
          short: 'Limit reached',
          tone: 'attention',
        };
      }
      const resets = `resets ${resetTimeText(block.resetsAt, now)}`;
      return {
        text: `R${resets.slice(1)}${waitingText(waiting)}`,
        short: `Limit ${resets}`,
        tone: 'warning',
      };
    }
    case 'contextFull':
      return {
        text: 'Context full · compact or clear to go on',
        short: 'Context full',
        tone: 'attention',
      };
    case 'signIn':
      return {
        text: 'Signed out · sign in to go on',
        short: 'Signed out',
        tone: 'attention',
      };
  }
}

function waitingText(waiting: number): string {
  if (waiting === 0) {
    return '';
  }
  return ` · ${waiting} ${waiting === 1 ? 'message' : 'messages'} waiting`;
}
