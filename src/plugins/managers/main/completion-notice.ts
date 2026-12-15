import type { PluginLog } from '../../../contracts/log';
import { cutToCodePoints } from '../../../shared/cut-to-code-points';
import { errorText } from '../../../shared/error-text';
import type { CardId, Initiative } from '../contract';
import type { BoardWriter } from './board-writer';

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
  board: Pick<BoardWriter, 'apply'>;
  log: PluginLog;
}

// `cards` are the cards the pushed result closes.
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

// The app's completion line in the manager's chat for a linked worker's pushed result, and the install card its
// `You need to:` line asks for; nothing when the result closes no card.
export function createCompletionNotice(
  deps: CompletionNoticeDeps,
): CompletionNotice {
  const { log } = deps;
  return {
    async result(workerRow, { text, managerRow, cards }) {
      const [firstCard] = cards;
      if (firstCard === undefined) {
        return;
      }
      const install = installNeededOf(text);
      const source = deps.initiative(firstCard);
      const isSourceOpen = source === undefined || source.open;
      const installCard = isSourceOpen ? install : null;
      const labels = cards.map((card) =>
        cardLabel(card, deps.initiative(card)),
      );
      const line = completionText(
        labels,
        deps.workerTitle(workerRow),
        text,
        installCard,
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
      if (installCard === null) {
        return;
      }
      try {
        await deps.board.apply([
          { card: firstCard, kind: 'install', text: installCard },
        ]);
      } catch (error) {
        log(
          `completion notice: install card from ${firstCard} not opened: ${errorText(error)}`,
        );
      }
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
    ...(install === null ? [] : [`An install card waits on you: ${install}.`]),
  ].join('\n');
}

function cardLabel(card: CardId, initiative: Initiative | undefined): string {
  if (initiative === undefined) {
    return card;
  }
  const name = initiative.title ?? cutToCodePoints(initiative.text, LABEL_MAX);
  return `${name} (${card})`;
}
