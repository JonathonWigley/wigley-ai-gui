import type { PluginLog } from '../../../contracts/log';
import { cutToCodePoints } from '../../../shared/cut-to-code-points';
import { errorText } from '../../../shared/error-text';
import type { CardId, Initiative } from '../contract';
import type { CardSync } from './card-sync';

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
  sync: Pick<CardSync, 'event'>;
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

// Closes each card on a linked worker's pushed result and posts the app's completion line in the manager's chat once
// that close is written, on its first try or later; the first line posted opens the install card the result's
// `You need to:` line asks for.
export function createCompletionNotice(
  deps: CompletionNoticeDeps,
): CompletionNotice {
  const { log } = deps;

  const postFinished = (
    workerRow: string,
    managerRow: string,
    card: CardId,
    text: string,
    install: string | null,
  ) => {
    const line = completionText(
      cardLabel(card, deps.initiative(card)),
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
    if (install === null) {
      return;
    }
    void deps.sync
      .event({ card, kind: 'install', text: install })
      .then((outcome) => {
        if (outcome.kind !== 'written') {
          log(`completion notice: install card for ${card} ${outcome.kind}`);
        }
      });
  };

  return {
    async result(workerRow, { text, managerRow, cards }) {
      let installOwed = installNeededOf(text);
      await Promise.all(
        cards.map(async (card) => {
          const outcome = await deps.sync.event({
            card,
            kind: 'close',
            evidence: text,
          });
          if (outcome.kind !== 'written') {
            return;
          }
          const install = installOwed;
          installOwed = null;
          postFinished(workerRow, managerRow, card, text, install);
        }),
      );
    },
  };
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
  label: string,
  worker: string,
  resultText: string,
  install: string | null,
): string {
  const summary = resultText
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line !== '');
  return [
    `Finished: ${label} — ${worker}.`,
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
