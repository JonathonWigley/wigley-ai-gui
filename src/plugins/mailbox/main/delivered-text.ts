import {
  type EnvelopeHeader,
  envelopeLine,
  envelopeTime,
  neutralisedBody,
} from '../../../shared/mail-envelope';
import type { MailMessage, OwedMail } from '../contract';

// The envelope header of `message` as one recipient gets it: `copy` for a
// manager's copy, which names the recipients' titles; `forwarding` for the
// line above a forwarded original.
export function headerOf(
  message: MailMessage,
  copy: boolean,
  forwarding: boolean,
): EnvelopeHeader {
  return {
    id: message.id,
    kind: message.kind,
    copy,
    app: 'app' in message.from,
    from:
      'app' in message.from
        ? `app:${message.from.app}`
        : message.from.agent.title,
    to: copy ? message.toTitles : [],
    time: envelopeTime(new Date(message.at)),
    forwarding,
  };
}

// The text an agent gets for one owed message: its envelope line and body,
// then for a forward a blank line, the forwarding line and the original's
// body. Each body line that could open a message or end the mail is escaped.
export function deliveredText(mail: OwedMail): string {
  const own = `${envelopeLine(headerOf(mail.message, mail.copy, false))}\n${neutralisedBody(mail.message.body)}`;
  if (mail.forwarded === null) {
    return own;
  }
  const forwarded = `${envelopeLine(headerOf(mail.forwarded, false, true))}\n${neutralisedBody(mail.forwarded.body)}`;
  return `${own}\n\n${forwarded}`;
}
