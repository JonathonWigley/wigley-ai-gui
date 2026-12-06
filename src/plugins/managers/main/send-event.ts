import { errorText } from '../../../shared/error-text';
import type { EventData, MailboxMainExports } from '../../mailbox/contract';

// Sends the row `rowId` the event `data` from the app's managers plugin through the mailbox, `body` as its text;
// `notSent` gets the mailbox's refusal or the send's rejection, and `sent` runs once the mailbox took it. No caller
// waits on its receipts.
export function sendEvent(
  mailbox: Pick<MailboxMainExports, 'send'>,
  rowId: string,
  body: string,
  data: EventData,
  notSent: (reason: string) => void,
  sent?: () => void,
): void {
  mailbox
    .send({
      from: { app: 'managers' },
      to: [rowId],
      kind: data.kind,
      body,
      refs: [],
      important: false,
      replyTo: null,
      forwardOf: null,
      answerBy: null,
      onNoAnswer: null,
      key: null,
      data,
    })
    .then(
      (result) => {
        if (!result.ok) {
          notSent(result.refusal);
        } else {
          sent?.();
        }
      },
      (error: unknown) => notSent(errorText(error)),
    );
}
