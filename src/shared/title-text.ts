import { withoutAppNotes } from './app-note';
import { readEnvelopes } from './mail-envelope';
import { readWrittenBy } from './written-by';

// A message's text as a title takes it: app notes removed, then the first
// mail's body when what is left opens on mail, else the text without its
// written-by mark, trimmed. `''` when nothing is left.
export function titleText(text: string): string {
  const rest = withoutAppNotes(text);
  const { before, mail } = readEnvelopes(rest);
  const opensOnMail = mail.length > 0 && before.trim() === '';
  return (opensOnMail ? mail[0].body : readWrittenBy(rest).text).trim();
}
