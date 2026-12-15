import type { PluginLog } from '../../../contracts/log';
import { cutToCodePoints } from '../../../shared/cut-to-code-points';
import { errorText } from '../../../shared/error-text';
import type { CardId, Initiative } from '../contract';
import type { CardSync, EventTries, EventTry } from './card-sync';

const LABEL_MAX = 60;
const SUMMARY_MAX = 200;

const YOU_NEED_TO = /^you need to:/i;
const BOLD_MARKS = /\*\*/g;
const LIST_MARK = /^[-*] /;
const INSTALL_WORD = /^install(\s|$)/i;

export interface CompletionNoticeDeps {
  initiative(card: CardId): Initiative | undefined;
  workerTitle(workerRow: string): string;
  post(managerRow: string, text: string): void;
  mark(managerRow: string): void;
  // True once the app stops: a close written then still posts its line, but opens no install card.
  isStopping(): boolean;
  sync: Pick<CardSync, 'event' | 'isLedgerHeld'>;
  log: PluginLog;
}

// `cards` are the cards the pushed result closes. `result` resolves once every close settled, before the install card's
// write settles.
export interface CompletionNotice {
  result(
    workerRow: string,
    result: {
      text: string;
      managerRow: string;
      cards: readonly CardId[];
    },
  ): Promise<void>;
}

// Closes each card on a linked worker's pushed result and posts the app's completion line in the manager's chat: one
// line naming every card whose close was written on its first try, then a line per card written on a later try or held
// for its ledger. The first line posted opens the install card the result's `You need to:` line asks for, on its first
// card.
export function createCompletionNotice(
  deps: CompletionNoticeDeps,
): CompletionNotice {
  const { log } = deps;

  const postFinished = (
    workerRow: string,
    managerRow: string,
    cards: readonly CardId[],
    text: string,
    install: string | null,
  ) => {
    const [card] = cards;
    const line = completionText(
      cards.map((each) => cardLabel(each, deps.initiative(each))),
      deps.workerTitle(workerRow),
      text,
      install,
    );
    try {
      deps.post(managerRow, line);
    } catch (error) {
      log(
        `completion notice: not posted to ${managerRow}: ${errorText(error)}`,
      );
    }
    try {
      deps.mark(managerRow);
    } catch (error) {
      log(`completion notice: ${managerRow} not marked: ${errorText(error)}`);
    }
    if (install === null || card === undefined) {
      return;
    }
    void settledTryOf(
      deps.sync.event({ card, kind: 'install', text: install }),
    ).then(({ outcome }) => {
      if (outcome.kind !== 'written') {
        log(`completion notice: install card for ${card} ${outcome.kind}`);
      }
    });
  };

  return {
    async result(workerRow, { text, managerRow, cards }) {
      let installOwed = installNeededOf(text);
      const post = (lineCards: readonly CardId[]) => {
        const install = installOwed;
        installOwed = null;
        const opens = deps.isStopping() ? null : install;
        postFinished(workerRow, managerRow, lineCards, text, opens);
      };
      const closes = cards.map((card) => {
        const tries = deps.sync.event({ card, kind: 'close', evidence: text });
        return {
          tries: tries[Symbol.asyncIterator](),
          isHeld: deps.sync.isLedgerHeld(card),
        };
      });
      // A close held for its ledger has no first try until that ledger reads.
      const firstTries = await Promise.all(
        closes.map(({ tries, isHeld }) => (isHeld ? null : nextTryOf(tries))),
      );
      const firstWritten = cards.filter((_, at) =>
        isFirstWritten(firstTries[at]),
      );
      if (firstWritten.length > 0) {
        post(firstWritten);
      }
      await Promise.all(
        closes.map(async ({ tries }, at) => {
          const first = firstTries[at];
          if (isFirstWritten(first)) {
            return;
          }
          const { outcome } = await lastTryOf(
            tries,
            first ?? (await nextTryOf(tries)),
          );
          if (outcome.kind === 'written') {
            post([cards[at]]);
          }
        }),
      );
    },
  };
}

function isFirstWritten(record: EventTry | null): boolean {
  return record !== null && record.isFirst && record.outcome.kind === 'written';
}

async function nextTryOf(tries: AsyncIterator<EventTry>): Promise<EventTry> {
  const next = await tries.next();
  if (next.done === true) {
    throw new Error('an event stream ended before its last try');
  }
  return next.value;
}

// The try that settles the event, read on from `record`.
async function lastTryOf(
  tries: AsyncIterator<EventTry>,
  record: EventTry,
): Promise<EventTry> {
  let last = record;
  while (!last.isLast) {
    last = await nextTryOf(tries);
  }
  return last;
}

async function settledTryOf(tries: EventTries): Promise<EventTry> {
  const iterator = tries[Symbol.asyncIterator]();
  return lastTryOf(iterator, await nextTryOf(iterator));
}

// The first item of the result's `You need to:` line whose first word is `install`; null when no line or item is.
export function installNeededOf(text: string): string | null {
  for (const rawLine of text.split('\n')) {
    const line = rawLine
      .trim()
      .replace(LIST_MARK, '')
      .replace(BOLD_MARKS, '')
      .trim();
    if (!YOU_NEED_TO.test(line)) {
      continue;
    }
    const items = line
      .replace(YOU_NEED_TO, '')
      .split(';')
      .map((item) => item.trim());
    return items.find((item) => INSTALL_WORD.test(item)) ?? null;
  }
  return null;
}

export function completionText(
  labels: readonly string[],
  worker: string,
  resultText: string,
  install: string | null,
): string {
  const summary = resultText
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line !== '');
  return [
    `Finished: ${labels.join('; ')} — ${worker}.`,
    ...(summary === undefined ? [] : [cutToCodePoints(summary, SUMMARY_MAX)]),
    ...(install === null
      ? []
      : [`An install card is being opened: ${install}.`]),
  ].join('\n');
}

function cardLabel(card: CardId, initiative: Initiative | undefined): string {
  if (initiative === undefined) {
    return card;
  }
  const name = initiative.title ?? cutToCodePoints(initiative.text, LABEL_MAX);
  return `${name} (${card})`;
}
