import type { PluginLog } from '../../../contracts/log';
import {
  FINAL_RESULT_LABELS,
  finalResultFields,
} from '../../../shared/final-result';
import type { SessionCommit } from '../../checks/contract';
import type { MailboxMainExports } from '../../mailbox/contract';
import type { CardId } from '../contract';
import type { CardSync, EventTries, EventTry } from './card-sync';
import { judgedEntriesOf } from './judged-entries';
import { sendEvent } from './send-event';

const STATUS_WORD = /^[a-z]+/i;
const INSTALL_WORD = /^install(\s|$)/i;
const COMMITS_LABEL = 'Commits:';
const NAMED_SHA = /\b(?=[0-9a-f]*\d)[0-9a-f]{7,40}\b/g;
const WAITING_ON = /waiting on/i;
const SHOWN_SHA_LENGTH = 9;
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

// What a result not pushed holds back: the closes of `cards`, the install card it names, or both.
export interface LeftOpen {
  workerTitle: string;
  holdsCloses: boolean;
  holdsInstall: boolean;
  // The cards whose closes are held; with none held, the card of the install card.
  cards: readonly CardId[];
  // Why the result counts as not pushed, a line each.
  reasons: readonly string[];
}

export interface ResultCards {
  close(cards: readonly CardId[], text: string): ResultCloses;
  // Opens the install card the result's `You need to:` names on `card`, without waiting on its write.
  openInstall(card: CardId, text: string): void;
  // Records each entry of the result's `Judged:` line as its card's verdict, settling once every entry settled. An
  // entry that does not read, or that the tool refuses, goes to `managerRow` as a `verdict-refused` event.
  judge(managerRow: string, text: string): Promise<void>;
  // Tells `managerRow` what a result not pushed holds back and why, as one `cards-left-open` event.
  reportLeftOpen(managerRow: string, leftOpen: LeftOpen): void;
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
    reportLeftOpen(
      managerRow,
      { workerTitle, holdsCloses, holdsInstall, cards, reasons },
    ) {
      const named = cards.join(', ');
      const opening = holdsCloses
        ? `The result of "${workerTitle}" left ${named} open:`
        : `The install card on ${named} for the result of "${workerTitle}" was not opened:`;
      const asks: string[] = [];
      if (holdsCloses) {
        asks.push('Close each card once its commits are pushed.');
        if (holdsInstall) {
          asks.push(
            'Its install card was not opened: tell the user of the install once the commits are pushed.',
          );
        }
      } else {
        asks.push('Tell the user of the install once its commits are pushed.');
      }
      sendEvent(
        deps.mailbox,
        managerRow,
        [opening, ...reasons, ...asks].join('\n'),
        { kind: 'cards-left-open', cards: [...cards], reasons: [...reasons] },
        (reason) => log(`result cards: cards-left-open not sent: ${reason}`),
      );
    },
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

// The result's `Commits:` value with the lines wrapped or listed under it, up to the next label; empty when no line
// starts with the label.
function commitsValueOf(text: string): string {
  const lines = text.split('\n').map((line) => line.trimStart());
  const start = lines.findIndex((line) => line.startsWith(COMMITS_LABEL));
  if (start === -1) {
    return '';
  }
  const under = lines.slice(start + 1);
  const nextLabel = under.findIndex((line) =>
    FINAL_RESULT_LABELS.some((label) => line.startsWith(label)),
  );
  return [
    lines[start].slice(COMMITS_LABEL.length),
    ...(nextLabel === -1 ? under : under.slice(0, nextLabel)),
  ]
    .map((line) => line.replaceAll('**', '').trim())
    .filter((line) => line !== '')
    .join(' ');
}

// The shas the result's `Commits:` line names, and that line's value when it says commits wait, else null.
export function commitsClaimOf(text: string): {
  named: readonly string[];
  waiting: string | null;
} {
  const value = commitsValueOf(text);
  return {
    named: value.match(NAMED_SHA) ?? [],
    waiting: WAITING_ON.test(value) ? value : null,
  };
}

// The line that says why one commit keeps a result from counting as pushed.
export function unpushedReasonOf({
  latestSha,
  subject,
  branch,
  state,
}: SessionCommit): string {
  const shown = `commit ${latestSha.slice(0, SHOWN_SHA_LENGTH)}`;
  if (state === 'unknown') {
    return `${shown} is in no clone the worker used`;
  }
  const commit = subject === null ? shown : `${shown} "${subject}"`;
  if (state === 'lost') {
    const made = branch === null ? '' : `, made on ${branch},`;
    return `${commit}${made} is on no branch, and no copy of it was found`;
  }
  const on = branch === null ? '' : ` on ${branch}`;
  return `${commit}${on} is on no remote`;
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
