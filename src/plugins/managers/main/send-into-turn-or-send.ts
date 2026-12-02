import type { MessageNotice, UserMessage } from '../../../contracts/agent';
import { errorText } from '../../../shared/error-text';
import type { ChatMainExports } from '../../chat/contract';

// Sends `text` to the row's running turn by `sendIntoTurn`, else by `send` once the turn is not joined, both carrying
// `notice` when given. A rejection of `sendIntoTurn` ends it, with no `send` after; `notSent` gets the reason of either
// call's rejection.
export function sendIntoTurnOrSend(
  chat: Pick<ChatMainExports, 'send' | 'sendIntoTurn'>,
  rowId: string,
  text: string,
  notSent: (reason: string) => void,
  notice?: MessageNotice,
): void {
  const message: UserMessage =
    notice === undefined ? { text, images: [] } : { text, images: [], notice };
  chat
    .sendIntoTurn(rowId, message)
    .then((joined) => (joined ? undefined : chat.send(rowId, message)))
    .catch((error: unknown) => notSent(errorText(error)));
}
