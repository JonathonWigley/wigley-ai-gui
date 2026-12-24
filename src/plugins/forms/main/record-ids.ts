import { RoundError } from '../contract';
import type { RuleMemory } from './ask-round-rules';
import { linesOutsideFences } from '../../../shared/fences';

export interface RecordId {
  id: string;
  isCertain: boolean;
}

const DAY_NUMBERS: ReadonlySet<string> = new Set(
  [1, 3, 7, 14, 21, 28, 30, 45, 60, 90, 120, 180, 360, 365].map(String),
);

const LEDGER = '[a-z][a-z0-9-]*\\/';
const NUMBERED = String.raw`[DRI][1-9]\d*(?:\.\d+)?`;
const TEXT_START = String.raw`(?<![A-Za-z0-9/.#-]_*)`;
const WORD_END = String.raw`(?!_*[A-Za-z0-9]|\.\w)`;
const JOINED_ID = String.raw`[/-]${NUMBERED}${WORD_END}`;
const AFTER_JOINED_ID = String.raw`(?<=${TEXT_START}(?:${LEDGER})?(?:${NUMBERED}[/-])+)`;
const LEDGER_ID_END = String.raw`${WORD_END}(?:(?=${JOINED_ID})|(?![/-]\w))`;
const BARE_ID_END = String.raw`${WORD_END}(?:(?=${JOINED_ID})|(?!\/|-[\w-]*[./]\w))`;

const LEDGER_ID = new RegExp(
  `${TEXT_START}${LEDGER}${NUMBERED}${LEDGER_ID_END}`,
  'g',
);
const MESSAGE_ID =
  /\b(?:messages?|mailbox|handoff)(?: ids?)?[ (`]{1,2}(#\d+)\b/gi;
const BARE_ID = new RegExp(
  String.raw`(?:${TEXT_START}|${AFTER_JOINED_ID})([DRI])([1-9]\d*)(\.\d+)?${BARE_ID_END}`,
  'g',
);
const RECORD_WORD_BEFORE =
  /\b(?:research|decisions?|records?|intake|cards?|reports?|findings?|items?|ids?)[ (`:*_]{1,3}$/i;

function isCertainBareId(match: RegExpExecArray): boolean {
  const [, letter, digits, dotted] = match;
  const isDottedResearch = letter === 'R' && dotted !== undefined;
  const hasTwoDigits = digits.length >= 2;
  const isLongResearchOrIntake = letter !== 'D' && hasTwoDigits;
  const isLongDecision =
    letter === 'D' && hasTwoDigits && !DAY_NUMBERS.has(digits);
  const followsRecordWord = RECORD_WORD_BEFORE.test(
    match.input.slice(0, match.index),
  );
  return (
    isDottedResearch ||
    isLongResearchOrIntake ||
    isLongDecision ||
    followsRecordWord
  );
}

export function recordIdsIn(text: string): RecordId[] {
  const shown = linesOutsideFences(text, (info) =>
    info.startsWith('explain-'),
  ).join('\n');
  const found = [
    ...Array.from(shown.matchAll(LEDGER_ID), (match) => ({
      at: match.index,
      id: match[0],
      isCertain: true,
    })),
    ...Array.from(shown.matchAll(MESSAGE_ID), (match) => ({
      at: match.index,
      id: match[1],
      isCertain: true,
    })),
    ...Array.from(shown.matchAll(BARE_ID), (match) => ({
      at: match.index,
      id: match[0],
      isCertain: isCertainBareId(match),
    })),
  ].toSorted((a, b) => a.at - b.at);
  const ids = new Map<string, boolean>();
  for (const { id, isCertain } of found) {
    ids.set(id, isCertain || ids.get(id) === true);
  }
  return Array.from(ids, ([id, isCertain]) => ({ id, isCertain }));
}

export interface ShownText {
  name: string;
  item: string;
  text: string;
}

export function recordIdError(
  texts: readonly ShownText[],
  memory: RuleMemory,
  idPlace: string,
): RoundError | null {
  const refused = texts.flatMap(({ name, item, text }) => {
    const ids = recordIdsIn(text)
      .map((found) => ({ ...found, key: JSON.stringify([item, found.id]) }))
      .filter(({ isCertain, key }) => isCertain || !memory.has(key));
    return ids.length === 0 ? [] : [{ name, ids }];
  });
  if (refused.length === 0) {
    return null;
  }
  const possible = refused
    .flatMap(({ ids }) => ids)
    .filter(({ isCertain }) => !isCertain);
  for (const { key } of possible) {
    memory.add(key);
  }
  const list = refused
    .map(({ name, ids }) => `${name} (${ids.map(({ id }) => id).join(', ')})`)
    .join(', ');
  const possibleList = [...new Set(possible.map(({ id }) => id))].join(', ');
  const possibleText =
    possible.length === 0
      ? ''
      : ` When ${possibleList} is no record id, such as the day metric D7 ` +
        'retention, keep it: it goes through when sent again.';
  return new RoundError({
    path: { at: 'call' },
    problem: `sent back ${list}: the user cannot tell what a record id points to.`,
    detail:
      `Give the point in plain words and put the id in ${idPlace}, which ` +
      'only agents read. Reword a term that only looks like an id, such as ' +
      `"day-7 retention" for "card D7 retention".${possibleText}`,
  });
}
