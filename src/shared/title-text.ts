import { withoutAppNotes } from './app-note';
import { withoutCarriedText } from './carried-text';
import { readEnvelopes } from './mail-envelope';
import { splitWritten } from './message-parts';

// A message's text as a title takes it, any carried text ahead of it cut: the
// first mail's body when what is left without app notes opens on mail, else a
// brief's own text, else that note-less text, trimmed. `''` when nothing is left.
export function titleText(text: string): string {
  const { ahead, writer, written } = splitWritten(withoutCarriedText(text));
  const rest = withoutAppNotes(ahead);
  const { before, mail } = readEnvelopes(rest);
  const opensOnMail = mail.length > 0 && before.trim() === '';
  if (opensOnMail) {
    return mail[0].body.trim();
  }
  return (writer === null ? rest : written).trim();
}
