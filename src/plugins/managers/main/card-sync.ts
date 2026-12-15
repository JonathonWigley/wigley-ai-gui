import type { Disposable } from '../../../contracts/disposable';
import type { PluginLog } from '../../../contracts/log';
import { errorText } from '../../../shared/error-text';
import type { MailboxMainExports } from '../../mailbox/contract';
import type { CardId, CardMove, Initiative } from '../contract';
import type { BoardWriter, WriteOutcome } from './board-writer';
import {
  type CardWants,
  createWantsState,
  isHeldWaitsKind,
} from './card-wants';
import type { ManagersStore } from './managers-store';
import { sendEvent } from './send-event';

export type CardEvent = Extract<
  CardMove,
  { kind: 'start' | 'close' | 'install' }
>;

// Nothing is written before `start`; `event` resolves with the event's first outcome, whatever it is.
export interface CardSync {
  event(move: CardEvent): Promise<WriteOutcome>;
  // `initiatives` is every item of a listed snapshot: a card it lacks reads as unread and is sent every move it wants.
  read(initiatives: readonly Initiative[]): void;
  rename(renamed: ReadonlyMap<CardId, CardId>): void;
  start(): void;
}

const STOPPED: WriteOutcome = { kind: 'failed', error: 'card sync stopped' };

const REFUSED_LINE =
  'The card stays as the ledger holds it; reopen it or let it be.';

// `updated` is the card's last read time when a `not-yet` held the move, null when unread.
interface Pending {
  move: CardMove;
  updated: string | null;
}

interface PendingEvent {
  move: CardEvent;
  state: 'waiting' | 'running' | 'held' | 'failed';
  updated: string | null;
  // Each caller still owed the event's next outcome.
  waiters: ((outcome: WriteOutcome) => void)[];
  isResent: boolean;
}

export function createCardSync(deps: {
  writer: Pick<BoardWriter, 'write'>;
  store: Pick<ManagersStore, 'loadedWants' | 'saveWants'>;
  managerOf(card: CardId): string | null;
  mailbox: Pick<MailboxMainExports, 'send'>;
  log: PluginLog;
}): CardSync & CardWants & Disposable {
  const { writer, store, log } = deps;
  const wants = createWantsState(log);
  const running: Pending[] = [];
  const held: Pending[] = [];
  const events: PendingEvent[] = [];
  const lastUpdated = new Map<CardId, string>();
  let started = false;
  let disposed = false;

  const save = () => {
    if (disposed) {
      return;
    }
    store
      .saveWants(wants.record())
      .catch((error: unknown) =>
        log(`card wants not saved: ${errorText(error)}`),
      );
  };

  const isSending = (move: CardMove) =>
    [...running, ...held].some((each) => isSameMove(each.move, move));

  const send = (moves: readonly CardMove[]) => {
    for (const move of moves) {
      if (!isSending(move)) {
        write(move);
      }
    }
  };

  const write = (move: CardMove) => {
    const pending: Pending = { move, updated: null };
    running.push(pending);
    void writer.write(move).then((outcome) => {
      removeItem(running, pending);
      if (!disposed) {
        moveAnswered(pending.move, outcome);
      }
    });
  };

  const changed = (cards: readonly CardId[]) => {
    if (cards.length === 0 || disposed) {
      return;
    }
    save();
    if (started) {
      send(cards.flatMap((card) => wants.movesOf(card)));
    }
  };

  const tellManager = (
    card: CardId,
    words: string,
    reasons: readonly string[],
  ) => {
    const row = deps.managerOf(card);
    if (row === null) {
      log(`card sync: card-refused on ${card} not sent: no manager`);
      return;
    }
    const body = [
      `The app could not ${words} on ${card}:`,
      ...reasons,
      REFUSED_LINE,
    ].join('\n');
    sendEvent(
      deps.mailbox,
      row,
      body,
      { kind: 'card-refused', card, move: words, reasons: [...reasons] },
      (reason) => log(`card sync: card-refused to ${row} not sent: ${reason}`),
    );
  };

  const refused = (move: CardMove, reasons: readonly string[]) => {
    const words = refusedWordsOf(move);
    if (words === null) {
      log(
        `card sync: ${moveText(move)} on ${move.card} refused: ${reasons.join('; ')}`,
      );
    } else {
      tellManager(move.card, words, reasons);
    }
  };

  // Drops the want behind a refused move; true when the record changed.
  const dropWant = (move: CardMove): boolean => {
    switch (move.kind) {
      case 'link':
        return wants.dropLink(move.row, move.card);
      case 'unlink':
        return wants.settleUnlink(move.row, move.card);
      case 'waits':
        return wants.dropWaits(move.card, move.waits.kind);
      case 'clearWaits':
        return wants.settleClear(move.card, move.clears);
      default:
        return false;
    }
  };

  // Drops the pending entry a written move settled; true when the record changed.
  const settle = (move: CardMove): boolean => {
    switch (move.kind) {
      case 'unlink':
        return wants.settleUnlink(move.row, move.card);
      case 'clearWaits':
        return wants.settleClear(move.card, move.clears);
      default:
        return false;
    }
  };

  const followRenumber = (move: CardMove, card: CardId) => {
    if (move.kind !== 'install' && card !== move.card) {
      rename(new Map([[move.card, card]]));
    }
  };

  const moveAnswered = (move: CardMove, outcome: WriteOutcome) => {
    switch (outcome.kind) {
      case 'written':
      case 'unchanged':
        if (settle(move)) {
          save();
        }
        followRenumber(move, outcome.card);
        return;
      case 'not-yet':
        hold(move);
        return;
      case 'refused':
        if (dropWant(move)) {
          save();
        }
        refused(move, outcome.reasons);
        return;
      case 'failed':
        return;
    }
  };

  const hold = (move: CardMove) => {
    if (!held.some((each) => isSameMove(each.move, move))) {
      held.push({ move, updated: lastUpdated.get(move.card) ?? null });
    }
  };

  const sendEventOf = (pending: PendingEvent) => {
    pending.state = 'running';
    void writer.write(pending.move).then((outcome) => {
      if (!disposed) {
        eventAnswered(pending, outcome);
      }
    });
  };

  const eventAnswered = (pending: PendingEvent, outcome: WriteOutcome) => {
    const { move } = pending;
    for (const resolve of pending.waiters.splice(0)) {
      resolve(outcome);
    }
    if (pending.isResent) {
      log(`card sync: ${moveText(move)} on ${move.card} later ${outcome.kind}`);
    }
    pending.isResent = true;
    switch (outcome.kind) {
      case 'written':
      case 'unchanged':
        removeItem(events, pending);
        followRenumber(move, outcome.card);
        return;
      case 'not-yet':
        pending.state = 'held';
        pending.updated = lastUpdated.get(move.card) ?? null;
        return;
      case 'failed':
        pending.state = 'failed';
        return;
      case 'refused':
        removeItem(events, pending);
        refused(move, outcome.reasons);
        return;
    }
  };

  const rename = (renamed: ReadonlyMap<CardId, CardId>) => {
    const isWantsRenamed = wants.rename(renamed);
    for (const pending of [...running, ...held]) {
      pending.move = renamedMove(pending.move, renamed);
    }
    for (const pending of events) {
      pending.move = renamedMove(pending.move, renamed);
    }
    for (const [from, to] of renamed) {
      const updated = lastUpdated.get(from);
      lastUpdated.delete(from);
      if (updated !== undefined) {
        lastUpdated.set(to, updated);
      }
    }
    if (isWantsRenamed) {
      save();
    }
  };

  const read = (initiatives: readonly Initiative[]) => {
    if (!started || disposed) {
      return;
    }
    const reads = new Map<CardId, Initiative>(
      initiatives.map((initiative) => [initiative.id, initiative]),
    );
    const isChanged = (card: CardId, updated: string | null) => {
      const shown = reads.get(card);
      return shown !== undefined && shown.updated !== updated;
    };
    for (const pending of [...held]) {
      if (isChanged(pending.move.card, pending.updated)) {
        removeItem(held, pending);
      }
    }
    const resent = events.filter(
      (pending) =>
        pending.state === 'failed' ||
        (pending.state === 'held' &&
          isChanged(pending.move.card, pending.updated)),
    );
    // A held-kind mark no want names is cleared, so its card is visited too.
    const heldMarked = initiatives
      .filter(({ waits }) => waits.some(({ kind }) => isHeldWaitsKind(kind)))
      .map(({ id }) => id);
    const cards = [
      ...new Set([
        ...wants.cards(),
        ...events.map(({ move }) => move.card),
        ...heldMarked,
      ]),
    ];
    for (const card of cards) {
      const shown = reads.get(card);
      if (shown !== undefined) {
        lastUpdated.set(card, shown.updated);
      }
    }
    let isRecordChanged = false;
    for (const card of cards) {
      const shown = reads.get(card);
      if (wants.dropSettled(card, shown, isSending)) {
        isRecordChanged = true;
      }
      send(wants.lacking(card, shown));
    }
    for (const pending of resent) {
      sendEventOf(pending);
    }
    if (isRecordChanged) {
      save();
    }
  };

  return {
    link(row, cards) {
      changed(wants.link(row, cards));
    },
    forget(row) {
      changed(wants.forget(row));
    },
    cardsOf: (row) => wants.cardsOf(row),
    rowsOf: (card) => wants.rowsOf(card),
    setWaits(source, card, waits) {
      changed(wants.setWaits(source, card, waits));
    },
    cardsWaitedBy: (source) => wants.cardsWaitedBy(source),
    restore(isOpenRow) {
      changed(wants.restore(store.loadedWants(), isOpenRow));
    },
    rename,
    read,
    event(move) {
      if (disposed) {
        return Promise.resolve(STOPPED);
      }
      return new Promise((resolve) => {
        const joined = started
          ? events.find(
              (pending) =>
                (pending.state === 'held' || pending.state === 'failed') &&
                isSameEvent(pending.move, move),
            )
          : undefined;
        if (joined !== undefined) {
          joined.waiters.push(resolve);
          return;
        }
        const pending: PendingEvent = {
          move,
          state: 'waiting',
          updated: null,
          waiters: [resolve],
          isResent: false,
        };
        events.push(pending);
        if (started) {
          sendEventOf(pending);
        }
      });
    },
    start() {
      if (started || disposed) {
        return;
      }
      started = true;
      send(wants.cards().flatMap((card) => wants.movesOf(card)));
      for (const pending of events) {
        if (pending.state === 'waiting') {
          sendEventOf(pending);
        }
      }
    },
    dispose() {
      disposed = true;
      for (const pending of events) {
        for (const resolve of pending.waiters.splice(0)) {
          resolve(STOPPED);
        }
      }
      events.length = 0;
      held.length = 0;
    },
  };
}

// The move in the words a `card-refused` event gives it; null for a move whose refusal is only logged.
function refusedWordsOf(move: CardMove): string | null {
  switch (move.kind) {
    case 'link':
      return `link worker ${move.row}`;
    case 'close':
      return "close it on a worker's result";
    case 'install':
      return 'open an install card';
    default:
      return null;
  }
}

// The move as a log line names it.
function moveText(move: CardMove): string {
  switch (move.kind) {
    case 'start':
    case 'close':
    case 'install':
      return move.kind;
    case 'waits':
      return `waits ${move.waits.kind}`;
    case 'clearWaits':
      return `clear waits ${move.clears}`;
    case 'link':
    case 'unlink':
      return `${move.kind} worker ${move.row}`;
  }
}

function moveKey(move: CardMove): string {
  switch (move.kind) {
    case 'start':
      return `${move.kind} ${move.card}`;
    case 'waits':
      return `${move.kind} ${move.card} ${move.waits.kind} ${move.waits.text ?? ''}`;
    case 'clearWaits':
      return `${move.kind} ${move.card} ${move.clears}`;
    case 'close':
      return `${move.kind} ${move.card} ${move.evidence}`;
    case 'link':
    case 'unlink':
      return `${move.kind} ${move.card} ${move.row}`;
    case 'install':
      return `${move.kind} ${move.card} ${move.text}`;
  }
}

function isSameMove(a: CardMove, b: CardMove): boolean {
  return moveKey(a) === moveKey(b);
}

// Whether `b` is the same event as `a`: the same card and kind, an install's text included.
function isSameEvent(a: CardEvent, b: CardEvent): boolean {
  const isSameInstall =
    a.kind !== 'install' || b.kind !== 'install' || a.text === b.text;
  return a.card === b.card && a.kind === b.kind && isSameInstall;
}

function renamedMove<T extends CardMove>(
  move: T,
  renamed: ReadonlyMap<CardId, CardId>,
): T {
  const to = renamed.get(move.card);
  return to === undefined ? move : { ...move, card: to };
}

function removeItem<T>(items: T[], item: T): void {
  const at = items.indexOf(item);
  if (at >= 0) {
    items.splice(at, 1);
  }
}
