import type { PluginLog } from '../../../contracts/log';
import { finalResultFields } from '../../../shared/final-result';
import type { CardId } from '../contract';
import type { CardSync, EventTries, EventTry } from './card-sync';

const TRAILING_PUNCTUATION = /[.,;:!?]+$/;
const INSTALL_WORD = /^install(\s|$)/i;

export interface ResultCardsDeps {
  // True once the app stops: a close written then opens no install card.
  isStopping(): boolean;
  sync: Pick<CardSync, 'event' | 'isLedgerHeld'>;
  log: PluginLog;
}

// `cards` are the cards the result closes when `close` is true; with `close` false the first is the install card's
// source. `result` resolves once every close settled, before the install card's write settles.
export interface ResultCards {
  result(
    workerRow: string,
    result: {
      text: string;
      managerRow: string;
      cards: readonly CardId[];
      close: boolean;
    },
  ): Promise<void>;
}

// Closes each card on a linked worker's closing result, and opens the install card its `You need to:` names.
export function createResultCards(deps: ResultCardsDeps): ResultCards {
  const { log } = deps;

  const openInstall = (card: CardId | undefined, install: string | null) => {
    if (install === null || card === undefined || deps.isStopping()) {
      return;
    }
    void settledTryOf(
      deps.sync.event({ card, kind: 'install', text: install }),
    ).then(({ outcome }) => {
      if (outcome.kind !== 'written') {
        log(`result cards: install card for ${card} ${outcome.kind}`);
      }
    });
  };

  return {
    async result(_workerRow, { text, cards, close }) {
      if (!close) {
        openInstall(cards[0], installNeededOf(text));
        return;
      }
      let installOwed = installNeededOf(text);
      const closeWritten = (card: CardId) => {
        const install = installOwed;
        installOwed = null;
        openInstall(card, install);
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
      const firstWritten = cards.find((_, at) =>
        isFirstWritten(firstTries[at]),
      );
      if (firstWritten !== undefined) {
        closeWritten(firstWritten);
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
            closeWritten(cards[at]);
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

function itemsOf(youNeedTo: string): readonly string[] {
  return youNeedTo.split(';').map((item) => item.trim());
}

function isInstallItem(item: string): boolean {
  return INSTALL_WORD.test(item);
}

// The first item of the result's `You need to:` line whose first word is `install`; null when no line or item is.
export function installNeededOf(text: string): string | null {
  const youNeedTo = finalResultFields(text).get('You need to:');
  if (youNeedTo === undefined) {
    return null;
  }
  return itemsOf(youNeedTo).find(isInstallItem) ?? null;
}

// Whether the result is done and its `You need to:` owes the user nothing beyond installs.
export function closesCards(text: string): boolean {
  const fields = finalResultFields(text);
  const status = fields.get('Status:') ?? '';
  const youNeedTo = fields.get('You need to:') ?? '';
  const statusWord = (status.split(/\s+/)[0] ?? '').replace(
    TRAILING_PUNCTUATION,
    '',
  );
  const isDone = statusWord.toLowerCase() === 'done';
  const owesNothing = youNeedTo.replace(/\.$/, '').toLowerCase() === 'nothing';
  const owesOnlyInstalls =
    youNeedTo !== '' && itemsOf(youNeedTo).every(isInstallItem);
  return isDone && (owesNothing || owesOnlyInstalls);
}
