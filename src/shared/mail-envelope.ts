import { isAppNoteOpenLine } from './app-note';
import { firstLine } from './first-line';
import { QUOTED_TITLE, quoted, unquoted } from './quoted-title';
import { isWrittenByLine } from './written-by';

// The line that heads a delivered message, as the mailbox writes it and chat
// reads it. `from` is the sender's title, or `app:<plugin>` when `app`; `to`
// holds the recipients' titles on a copy line only; `time` is `HH:MM`;
// `forwarding` marks the line above a forwarded original.
export interface EnvelopeHeader {
  id: number;
  kind: string;
  copy: boolean;
  app: boolean;
  from: string;
  to: readonly string[];
  time: string;
  forwarding: boolean;
}

// The most code points of a message's subject.
const MAIL_SUBJECT_MAX = 200;

// A message's subject, as the mailbox stores it and chat draws a mail row: the
// body's first line that is not blank, trimmed and cut to `MAIL_SUBJECT_MAX`.
export function mailSubject(body: string): string {
  return firstLine(body, MAIL_SUBJECT_MAX);
}

// Ends the mail when text that is not mail follows it.
export const MAIL_END_LINE = '[end of messages]';

const STILL_OWED_LINE =
  /^\[(#[1-9]\d*(?:, #[1-9]\d*)*) above still to act on\]$/;

const QUOTED_TITLES = new RegExp(QUOTED_TITLE, 'g');
const ENVELOPE_LINE = new RegExp(
  String.raw`^\[(forwarding )?#([1-9]\d*) ([a-z]+(?:-[a-z]+)*)( copy)? from (app:[a-z0-9-]+|${QUOTED_TITLE})(?: to (${QUOTED_TITLE}(?:, ${QUOTED_TITLE})*))? at (\d{2}:\d{2})\]$`,
);

// A sender as every message line names it: `app:<plugin>` for the app.
export function senderLabelOf(
  sender: { agent: { title: string } } | { app: string },
): string {
  return 'app' in sender ? `app:${sender.app}` : sender.agent.title;
}

// `[#<id> <kind> from "<title>" at HH:MM]`, with ` copy` after the kind and
// ` to "<title>", "<title>"` before ` at` on a copy, `app:<plugin>` unquoted
// for an app sender, and `forwarding ` before `#` on a forward's line.
export function envelopeLine(header: EnvelopeHeader): string {
  const opening = header.forwarding
    ? `[forwarding #${header.id}`
    : `[#${header.id}`;
  const copy = header.copy ? ' copy' : '';
  const from = header.app ? header.from : quoted(header.from);
  const to =
    header.copy && header.to.length > 0
      ? ` to ${header.to.map(quoted).join(', ')}`
      : '';
  return `${opening} ${header.kind}${copy} from ${from}${to} at ${header.time}]`;
}

// The header `envelopeLine` wrote as `line`, null for any other line.
export function parseEnvelopeLine(line: string): EnvelopeHeader | null {
  const match = ENVELOPE_LINE.exec(line);
  if (match === null) {
    return null;
  }
  const [, forwarding, id, kind, copy, from, to, time] = match;
  const isCopy = copy !== undefined;
  if (!isCopy && to !== undefined) {
    return null;
  }
  const isApp = from.startsWith('app:');
  return {
    id: Number(id),
    kind,
    copy: isCopy,
    app: isApp,
    from: isApp ? from : unquoted(from),
    to: to === undefined ? [] : (to.match(QUOTED_TITLES) ?? []).map(unquoted),
    time,
    forwarding: forwarding !== undefined,
  };
}

// `[#12, #14 above still to act on]`: in place of messages the conversation
// already holds whole, sent before a turn that ended unanswered.
export function stillOwedLine(ids: readonly number[]): string {
  return `[${ids.map((id) => `#${id}`).join(', ')} above still to act on]`;
}

// The ids `stillOwedLine` wrote as `line`, null for any other line.
function parseStillOwedLine(line: string): number[] | null {
  const match = STILL_OWED_LINE.exec(line);
  return match === null
    ? null
    : match[1].split(', ').map((id) => Number(id.slice(1)));
}

// Whether a body line could open a message, end the mail, open an app note or
// name a writer: it starts `[#` or `[forwarding #`, equals `MAIL_END_LINE`, or
// is a note's open line or a written-by mark, after any leading backslashes.
function isNeutralisable(line: string): boolean {
  let rest = line;
  while (rest.startsWith('\\')) {
    rest = rest.slice(1);
  }
  return (
    rest.startsWith('[#') ||
    rest.startsWith('[forwarding #') ||
    rest === MAIL_END_LINE ||
    isAppNoteOpenLine(rest) ||
    isWrittenByLine(rest)
  );
}

// `body` with a backslash before each line that could open a message, end the
// mail, open an app note or name a writer, which `readEnvelopes` strips
// again.
export function neutralisedBody(body: string): string {
  return body
    .split('\n')
    .map((line) => (isNeutralisable(line) ? `\\${line}` : line))
    .join('\n');
}

function restoredLine(line: string): string {
  return line.startsWith('\\') && isNeutralisable(line.slice(1))
    ? line.slice(1)
    : line;
}

function withoutLastBlankLine(lines: readonly string[]): readonly string[] {
  return lines.at(-1) === '' ? lines.slice(0, -1) : lines;
}

// One part of the mail: a message, or a still-owed line with no header.
interface OpenPart {
  header: EnvelopeHeader | null;
  lines: string[];
}

// `stillOwed` is the ids every still-owed line names, in order. A forwarding
// line stays in its forwarder's body.
export function readEnvelopes(text: string): {
  before: string;
  stillOwed: readonly number[];
  mail: readonly { header: EnvelopeHeader; body: string }[];
  after: string;
} {
  const before: string[] = [];
  const opened: OpenPart[] = [];
  const stillOwed: number[] = [];
  let after: string[] | null = null;
  for (const line of text.split('\n')) {
    if (after !== null) {
      after.push(line);
      continue;
    }
    const owedIds = parseStillOwedLine(line);
    if (owedIds !== null) {
      stillOwed.push(...owedIds);
      opened.push({ header: null, lines: [] });
      continue;
    }
    const header = parseEnvelopeLine(line);
    if (header !== null && !header.forwarding) {
      opened.push({ header, lines: [] });
      continue;
    }
    const current = opened.at(-1);
    if (current === undefined) {
      before.push(line);
    } else if (line === MAIL_END_LINE) {
      after = [];
    } else {
      current.lines.push(restoredLine(line));
    }
  }
  const isEnded = after !== null;
  const mail = opened.flatMap(({ header, lines }, index) => {
    if (header === null) {
      return [];
    }
    const isClosedBySeparator = index < opened.length - 1 || isEnded;
    const bodyLines = isClosedBySeparator ? withoutLastBlankLine(lines) : lines;
    return [{ header, body: bodyLines.join('\n') }];
  });
  const beforeLines = opened.length > 0 ? withoutLastBlankLine(before) : before;
  const afterLines = after?.[0] === '' ? after.slice(1) : (after ?? []);
  return {
    before: beforeLines.join('\n'),
    stillOwed,
    mail,
    after: afterLines.join('\n'),
  };
}
