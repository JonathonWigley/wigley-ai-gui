import type { PluginLog } from '../../../contracts/log';
import { finalResultFields } from '../../../shared/final-result';
import type { MailboxMainExports } from '../../mailbox/contract';
import type { CardId } from '../contract';
import type { CardSync, EventTries, EventTry } from './card-sync';
import { judgedEntriesOf } from './judged-entries';
import { sendEvent } from './send-event';

const STATUS_WORD = /^[a-z]+/i;
const INSTALL_WORD = /^install(\s|$)/i;
const VERDICT_REFUSED_LINE =
  'The card keeps the verdict the ledger holds; record it with `intake verdict` or let it be.';

export interface ResultCardsDeps {
  // True once the app stops: `openInstall` then opens no install card, and `judge` records no verdict.
  isStopping(): boolean;
  sync: Pick<CardSync, 'event' | 'isLedgerHeld'>;
  mailbox: Pick<MailboxMainExports, 'send'>;
  log: PluginLog;
}

// A result's closes: `firstWritten` settles on the first card whose close is written, on its first try or a later
// one, or null once every close settled with none written; `settled` once every close settled.
export interface ResultCloses {
  firstWritten: Promise<CardId | null>;
  settled: Promise<void>;
}

export interface ResultCards {
  close(cards: readonly CardId[], text: string): ResultCloses;
  // Opens the install card the result's `You need to:` names on `card`, without waiting on its write.
  openInstall(card: CardId, text: string): void;
  // Records each entry of the result's `Judged:` line as its card's verdict, settling once every entry settled. An
  // entry that does not read, or that the tool refuses, goes to `managerRow` as a `verdict-refused` event.
  judge(managerRow: string, text: string): Promise<void>;
}

// Closes each card on a linked worker's closing result, opens the install card its `You need to:` names, and records
// the verdicts its `Judged:` line holds.
export function createResultCards(deps: ResultCardsDeps): ResultCards {
  const { log } = deps;

  const refuseVerdict = (
    managerRow: string,
    entry: string,
    reasons: readonly string[],
  ) => {
    const body = [
      `The app could not record the verdict "${entry}":`,
      ...reasons,
      VERDICT_REFUSED_LINE,
    ].join('\n');
    sendEvent(
      deps.mailbox,
      managerRow,
      body,
      { kind: 'verdict-refused', entry, reasons: [...reasons] },
      (reason) => log(`result cards: verdict-refused not sent: ${reason}`),
    );
  };

  return {
    close(cards, text) {
      const closes = cards.map((card) => {
        const tries = deps.sync.event({
          card,
          kind: 'close',
          evidence: text,
          cause: 'result',
        });
        return {
          tries: tries[Symbol.asyncIterator](),
          isHeld: deps.sync.isLedgerHeld(card),
        };
      });
      let settleFirstWritten: (card: CardId | null) => void = () => undefined;
      const firstWritten = new Promise<CardId | null>((settle) => {
        settleFirstWritten = settle;
      });
      const settled = (async () => {
        // A close held for its ledger has no first try until that ledger reads.
        const firstTries = await Promise.all(
          closes.map(({ tries, isHeld }) => (isHeld ? null : nextTryOf(tries))),
        );
        const firstTryWritten = cards.find((_, at) =>
          isFirstWritten(firstTries[at]),
        );
        if (firstTryWritten !== undefined) {
          settleFirstWritten(firstTryWritten);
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
              settleFirstWritten(cards[at]);
            }
          }),
        );
        settleFirstWritten(null);
      })();
      return { firstWritten, settled };
    },
    openInstall(card, text) {
      const install = installNeededOf(text);
      if (install === null || deps.isStopping()) {
        return;
      }
      void settledTryOf(
        deps.sync.event({ card, kind: 'install', text: install }),
      ).then(({ outcome }) => {
        if (outcome.kind !== 'written') {
          log(`result cards: install card for ${card} ${outcome.kind}`);
        }
      });
    },
    async judge(managerRow, text) {
      if (deps.isStopping()) {
        return;
      }
      const { entries, unread } = judgedEntriesOf(text);
      for (const entry of unread) {
        refuseVerdict(managerRow, entry.text, [entry.reason]);
      }
      await Promise.all(
        entries.map(async ({ card, verdict, text: entry }) => {
          const { outcome } = await settledTryOf(
            deps.sync.event({ card, kind: 'verdict', verdict }),
          );
          if (outcome.kind === 'refused') {
            refuseVerdict(managerRow, entry, outcome.reasons);
          } else if (outcome.kind === 'failed') {
            log(`result cards: verdict on ${card} failed: ${outcome.error}`);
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
  return youNeedTo
    .split(';')
    .map((item) => item.trim())
    .filter((item) => item !== '');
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
  const statusWord = STATUS_WORD.exec(status)?.[0] ?? '';
  const isDone = statusWord.toLowerCase() === 'done';
  const owesNothing = youNeedTo.replace(/\.$/, '').toLowerCase() === 'nothing';
  const items = itemsOf(youNeedTo);
  const owesOnlyInstalls = items.length > 0 && items.every(isInstallItem);
  return isDone && (owesNothing || owesOnlyInstalls);
}
