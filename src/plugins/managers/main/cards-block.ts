import { cutToCodePoints } from '../../../shared/cut-to-code-points';
import type { CardId, Initiative } from '../contract';

const REQUEST_CODE_POINTS = 1500;

export type CardDetail = Pick<
  Initiative,
  'id' | 'title' | 'text' | 'goal' | 'doneWhen' | 'plan'
>;

export function cardBlockOf({
  id,
  title,
  text,
  goal,
  doneWhen,
  plan,
}: CardDetail): string {
  const standing = doneWhen.filter((line) => line.dropped === null);
  const doneLines = standing.map(
    ({ line, text: claim, met }) =>
      `- ${line}${met === null ? '' : ' (met)'}: ${claim}`,
  );
  return [
    `Your card ${id}:`,
    ...(title === null ? [] : [`Title: ${title}`]),
    ...(text === '' ? [] : [`Request: ${requestOf(id, text)}`]),
    ...(goal === null ? [] : [`Goal: ${goal}`]),
    ...(doneLines.length === 0 ? [] : ['Done when:', ...doneLines]),
    ...(plan === null ? [] : [`Plan: ${plan}`]),
  ].join('\n');
}

function requestOf(card: CardId, text: string): string {
  const cut = cutToCodePoints(text, REQUEST_CODE_POINTS);
  const [ledger, id] = card.split('/');
  return cut === text
    ? text
    : `${cut} (intake show ${ledger} ${id} for the rest)`;
}
