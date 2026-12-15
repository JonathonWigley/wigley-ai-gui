import type { Disposable } from '../../../contracts/disposable';
import type { PluginLog } from '../../../contracts/log';
import { errorText } from '../../../shared/error-text';
import type { MailboxMainExports } from '../../mailbox/contract';
import {
  type CardId,
  type CardMove,
  cardRefOf,
  type Initiative,
  isHeldWaitsKind,
} from '../contract';
import type { BoardWriter, WriteOutcome } from './board-writer';
import { type CardWants, createWantsState } from './card-wants';
import type { ManagersStore } from './managers-store';
import { sendEvent } from './send-event';

export type CardEvent = Extract<
  CardMove,
  { kind: 'start' | 'close' | 'install' }
>;

// One listed snapshot: every ledger whose show read, with its items, and the ledgers this app's own managers own.
export interface BoardRead {
  ledgers: readonly { ledger: string; initiatives: readonly Initiative[] }[];
  owned: ReadonlySet<string>;
}

// `firstTried` hears, before the event resolves, whether its first try came back `written`; a joining call hears false.
export interface EventOptions {
  firstTried?: (isWritten: boolean) => void;
}

// Nothing is written before `start`; the first read after it sends what each card lacks, then the events kept waiting.
export interface CardSync {
  // Resolves once the event settles `written`, `unchanged` or `refused`, or `failed` at dispose; a caller that joined
  // an event another caller sent gets `unchanged` for its `written`.
  event(move: CardEvent, options?: EventOptions): Promise<WriteOutcome>;
  // A card is judged only against a read covering its ledger; strays are cleared only on an owned ledger.
  read(board: BoardRead): void;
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

// A caller still owed an event's settled outcome; `firstTried` null once told or when it joined.
interface Waiter {
  resolve: (outcome: WriteOutcome) => void;
  isJoined: boolean;
  firstTried: ((isWritten: boolean) => void) | null;
}

interface PendingEvent {
  move: CardEvent;
  state: 'waiting' | 'running' | 'held' | 'failed';
  updated: string | null;
  // The first waiter sent the event, the rest joined it.
  waiters: Waiter[];
  isResent: boolean;
  // The outcome kind of the last `later` line, so a repeat of it logs once.
  lastLogged: WriteOutcome['kind'] | null;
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
  // Every item of the last read, and each ledger it covered with whether this app's managers own it.
  const lastShown = new Map<CardId, Initiative>();
  const covered = new Map<string, boolean>();
  // Cards whose wants changed before the start; the first read sends one no read covers its moves.
  const owed = new Set<CardId>();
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

  // Whether this app's managers own the ledger of `card`; undefined when the last read did not cover it.
  const coverOf = (card: CardId): boolean | undefined => {
    const ledger = cardRefOf(card)?.ledger;
    return ledger === undefined ? undefined : covered.get(ledger);
  };

  // What `card` lacks against its last read: every move it wants when no read covers it or the read lacks it.
  const lackingOf = (card: CardId): CardMove[] => {
    const isOwned = coverOf(card);
    return isOwned === undefined
      ? wants.movesOf(card)
      : wants.lacking(card, lastShown.get(card), isOwned);
  };

  // A pending unlink or clear goes out whatever the last read shows, since it may predate the move it ends.
  const changed = (cards: readonly CardId[]) => {
    if (cards.length === 0 || disposed) {
      return;
    }
    save();
    if (!started) {
      for (const card of cards) {
        owed.add(card);
      }
      return;
    }
    releaseUncovered(cards);
    send(cards.flatMap((card) => [...lackingOf(card), ...wants.endsOf(card)]));
  };

  // No read can release what a card no read covers holds, so each want change of the card does.
  const releaseUncovered = (cards: readonly CardId[]) => {
    const isUncovered = (card: CardId) =>
      cards.includes(card) && coverOf(card) === undefined;
    for (const pending of [...held]) {
      if (isUncovered(pending.move.card)) {
        removeItem(held, pending);
      }
    }
    const heldEvents = events.filter(
      (pending) => pending.state === 'held' && isUncovered(pending.move.card),
    );
    for (const pending of heldEvents) {
      sendEventOf(pending);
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

  const followRenumber = (move: CardMove, card: CardId) => {
    if (move.kind !== 'install' && card !== move.card) {
      rename(new Map([[move.card, card]]));
    }
  };

  const moveAnswered = (move: CardMove, outcome: WriteOutcome) => {
    switch (outcome.kind) {
      case 'written':
      case 'unchanged':
        if (wants.settled(move)) {
          save();
        }
        followRenumber(move, outcome.card);
        return;
      case 'not-yet':
        hold(move);
        return;
      case 'refused':
        if (wants.refused(move)) {
          save();
        }
        refused(move, outcome.reasons);
        return;
      case 'failed':
        if (coverOf(move.card) === undefined) {
          owed.add(move.card);
        }
        return;
    }
  };

  const hold = (move: CardMove) => {
    if (!held.some((each) => isSameMove(each.move, move))) {
      held.push({ move, updated: lastShown.get(move.card)?.updated ?? null });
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

  const settle = (pending: PendingEvent, outcome: WriteOutcome) => {
    removeItem(events, pending);
    for (const waiter of pending.waiters.splice(0)) {
      tellFirstTry(waiter, false);
      waiter.resolve(waiter.isJoined ? joinedOutcomeOf(outcome) : outcome);
    }
  };

  const eventAnswered = (pending: PendingEvent, outcome: WriteOutcome) => {
    const { move } = pending;
    if (pending.isResent && pending.lastLogged !== outcome.kind) {
      pending.lastLogged = outcome.kind;
      log(`card sync: ${moveText(move)} on ${move.card} later ${outcome.kind}`);
    }
    if (!pending.isResent) {
      for (const waiter of pending.waiters) {
        tellFirstTry(waiter, outcome.kind === 'written');
      }
    }
    pending.isResent = true;
    switch (outcome.kind) {
      case 'written':
      case 'unchanged':
        settle(pending, outcome);
        followRenumber(move, outcome.card);
        return;
      case 'not-yet':
        pending.state = 'held';
        pending.updated = lastShown.get(move.card)?.updated ?? null;
        return;
      case 'failed':
        pending.state = 'failed';
        return;
      case 'refused':
        settle(pending, outcome);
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
      const shown = lastShown.get(from);
      lastShown.delete(from);
      if (shown !== undefined) {
        lastShown.set(to, shown);
      }
      if (owed.delete(from)) {
        owed.add(to);
      }
    }
    if (isWantsRenamed) {
      save();
    }
  };

  const read = (board: BoardRead) => {
    if (!started || disposed) {
      return;
    }
    lastShown.clear();
    covered.clear();
    for (const { ledger, initiatives } of board.ledgers) {
      covered.set(ledger, board.owned.has(ledger));
      for (const initiative of initiatives) {
        lastShown.set(initiative.id, initiative);
      }
    }
    const isChanged = (card: CardId, updated: string | null) => {
      const shown = lastShown.get(card);
      return shown !== undefined && shown.updated !== updated;
    };
    // A card no read covers never shows changed, so every read releases what it holds.
    const isReleased = (card: CardId, updated: string | null) =>
      coverOf(card) === undefined || isChanged(card, updated);
    for (const pending of [...held]) {
      const { card } = pending.move;
      if (isReleased(card, pending.updated)) {
        removeItem(held, pending);
        owed.add(card);
      }
    }
    const resent = events.filter(
      (pending) =>
        pending.state === 'failed' ||
        (pending.state === 'held' &&
          isReleased(pending.move.card, pending.updated)),
    );
    // A held-kind mark no want names is cleared on an owned ledger, so its card is visited too.
    const heldMarked = board.ledgers
      .filter(({ ledger }) => board.owned.has(ledger))
      .flatMap(({ initiatives }) => initiatives)
      .filter(({ waits }) => waits.some(({ kind }) => isHeldWaitsKind(kind)))
      .map(({ id }) => id);
    const cards = [...new Set([...wants.cards(), ...heldMarked])];
    let isRecordChanged = false;
    for (const card of cards) {
      // A card no read covers is sent its moves once per want change, not at every read.
      if (coverOf(card) === undefined && !owed.has(card)) {
        continue;
      }
      if (wants.dropSettled(card, lastShown.get(card), isSending)) {
        isRecordChanged = true;
      }
      send(lackingOf(card));
    }
    owed.clear();
    const waiting = events.filter(({ state }) => state === 'waiting');
    for (const pending of [...waiting, ...resent]) {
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
    event(move, options) {
      const firstTried = options?.firstTried ?? null;
      if (disposed) {
        firstTried?.(false);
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
          firstTried?.(false);
          joined.waiters.push({ resolve, isJoined: true, firstTried: null });
          return;
        }
        const pending: PendingEvent = {
          move,
          state: 'waiting',
          updated: null,
          waiters: [{ resolve, isJoined: false, firstTried }],
          isResent: false,
          lastLogged: null,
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
    },
    dispose() {
      disposed = true;
      for (const pending of events) {
        for (const waiter of pending.waiters.splice(0)) {
          tellFirstTry(waiter, false);
          waiter.resolve(STOPPED);
        }
      }
      events.length = 0;
      held.length = 0;
      owed.clear();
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

// A caller that joined an event it did not send finds the card already done: `unchanged` for a `written`.
function joinedOutcomeOf(outcome: WriteOutcome): WriteOutcome {
  return outcome.kind === 'written'
    ? { kind: 'unchanged', card: outcome.card }
    : outcome;
}

function tellFirstTry(waiter: Waiter, isWritten: boolean): void {
  const { firstTried } = waiter;
  waiter.firstTried = null;
  firstTried?.(isWritten);
}

function removeItem<T>(items: T[], item: T): void {
  const at = items.indexOf(item);
  if (at >= 0) {
    items.splice(at, 1);
  }
}
