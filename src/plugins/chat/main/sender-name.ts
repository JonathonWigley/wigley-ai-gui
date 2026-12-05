// The longest sender name, in code points, its `…` included.
const SENDER_NAME_CAP = 80;

// The name a session goes by in a quoted line another plugin writes: the
// title, else the label, else the id, with whitespace runs collapsed and
// capped.
export function senderDisplayName(
  title: string | null,
  label: string | null,
  sessionId: string,
): string {
  return cleanedName(title) || cleanedName(label) || sessionId;
}

// `name` with `\` and `"` escaped, so it sits inside a line's quotes.
export function escapedSenderName(name: string): string {
  return name.replace(/[\\"]/g, '\\$&');
}

function cleanedName(name: string | null): string {
  const collapsed = (name ?? '').replace(/\s+/g, ' ').trim();
  const codePoints = [...collapsed];
  if (codePoints.length <= SENDER_NAME_CAP) {
    return collapsed;
  }
  return `${codePoints.slice(0, SENDER_NAME_CAP - 1).join('')}…`;
}
