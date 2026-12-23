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
import { folderCardIdOf, ledgerFolderOf } from './ledger-folder';
import type { ManagersStore } from './managers-store';
import { sendEvent } from './send-event';

export type CardEvent = Extract<
  CardMove,
  { kind: 'start' | 'close' | 'install' | 'verdict' }
>;

// A listed ledger as one snapshot holds it: its show read, its first show not settled, or its show failing.
export type LedgerState =
  | { kind: 'read'; initiatives: readonly Initiative[]; asOf: number }
  | { kind: 'unread' }
  | { kind: 'unreadable'; reason: string };

// `aliases` maps each domain's old name to its folder; `owned` holds the ledgers this app's own managers own.
export interface BoardRead {
  ledgers: ReadonlyMap<string, LedgerState>;
  aliases: ReadonlyMap<string, string>;
  owned: ReadonlySet<string>;
}

// One try of an event as one caller hears it.
export interface EventTry {
  outcome: WriteOutcome;
  isFirst: boolean;
  isLast: boolean;
}

// One caller's tries of an event, buffered until read; it ends after the `isLast` record.
export type EventTries = AsyncIterable<EventTry>;

// Nothing is written before `start` and the first read after it; a card is written only while its ledger reads.
export interface CardSync {
  // The sender hears every try, the first marked; a caller joining an event not running hears from its next try,
  // `written` as `unchanged`; dispose ends every open stream on `failed`.
  event(move: CardEvent): EventTries;
  // True while the card's ledger is unread or unreadable at the last read, so its events wait for a good read.
  isLedgerHeld(card: CardId): boolean;
  // Strays are cleared only on an owned ledger.
  read(board: BoardRead): void;
  rename(renamed: ReadonlyMap<CardId, CardId>): void;
  start(): void;
  // How many writes have landed or, answered `failed`, may have; a ledger read's `asOf` is this count at its show's
  // start.
  writesLanded(): number;
}

const STOPPED: WriteOutcome = { kind: 'failed', error: 'card sync stopped' };

const STOPPED_TRY: EventTry = {
  outcome: STOPPED,
  isFirst: false,
  isLast: true,
};

const REFUSED_LINE =
  'The card stays as the ledger holds it; reopen it or let it be.';

const UNREADABLE_LINE =
  'The app holds its card writes and sends them at its first good read.';

// Where a card's ledger stands at the last read, its ledger named by folder; `unknown` carries the refusal's reason.
type CardLedger =
  | { kind: 'read'; ledger: string; isOwned: boolean }
  | { kind: 'unread'; ledger: string }
  | { kind: 'unreadable'; ledger: string; reason: string }
  | { kind: 'unknown'; reason: string };

// `updated` is the card's last read time when a `not-yet` held the move, null when unread.
interface Pending {
  move: CardMove;
  updated: string | null;
}

interface TriesBuffer {
  stream: EventTries;
  push(record: EventTry): void;
}

// A caller hearing an event's tries; a joined caller did not send it.
interface Waiter {
  tries: TriesBuffer;
  isJoined: boolean;
}

interface PendingEvent {
  move: CardEvent;
  state: 'waiting' | 'running' | 'held' | 'failed';
  updated: string | null;
  waiters: Waiter[];
  isResent: boolean;
  // The outcome kind of the last `later` line, so a repeat of it logs once.
  lastLogged: WriteOutcome['kind'] | null;
}

// The wants hold the links of a launch, a ledger read (`takeLedgerLinks`), a reported plan folder, a hand-over and a
// resume, each held until its row closes or is unlinked from the card.
export function createCardSync(deps: {
  writer: Pick<BoardWriter, 'write'>;
  store: Pick<ManagersStore, 'loadedWants' | 'saveWants'>;
  managerOf(card: CardId): string | null;
  isWorkerOf(row: string, managerRow: string): boolean;
  mailbox: Pick<MailboxMainExports, 'send'>;
  // Asks for a new show of `ledger`, since a write may have changed it after its last show started.
  reread(ledger: string): void;
  log: PluginLog;
}): CardSync & CardWants & Disposable {
  const { writer, store, log } = deps;
  const wants = createWantsState(log);
  const running: Pending[] = [];
  const held: Pending[] = [];
  const events: PendingEvent[] = [];
  let lastRead: BoardRead | null = null;
  // Every item of the last read's read ledgers.
  const lastShown = new Map<CardId, Initiative>();
  // Cards whose wants changed while their ledger was unread or unreadable; its first read sends their pending ends.
  const changedWhileHeld = new Set<CardId>();
  // The unreadable ledgers whose manager has heard so, until a read shows them read.
  const told = new Set<string>();
  // The `writesLanded` count at each card's last `written` write, until a read as new as it arrives.
  const writtenAt = new Map<CardId, number>();
  const failedAt = new Map<CardId, number>();
  const failedVerdictAt = new Map<CardId, number>();
  const answersWithheld = new Set<CardId>();
  let landed = 0;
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

  const isPlanRunning = (move: CardMove) =>
    move.kind === 'plan' &&
    running.some(
      (each) => each.move.kind === 'plan' && each.move.card === move.card,
    );

  const endWant = (move: CardMove): boolean =>
    !isPlanRunning(move) && wants.dropWant(move);

  const isWriting = (card: CardId) =>
    running.some((each) => each.move.card === card);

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

  // The ledger of `card` at the last read, an alias taken to its folder; null before the first read.
  const ledgerOf = (card: CardId): CardLedger | null => {
    if (lastRead === null) {
      return null;
    }
    const ref = cardRefOf(card);
    if (ref === null) {
      return { kind: 'unknown', reason: `${card} is not a card id` };
    }
    const ledger = ledgerFolderOf(ref.ledger, lastRead.aliases);
    const state = lastRead.ledgers.get(ledger);
    if (state === undefined) {
      return { kind: 'unknown', reason: `no domain ledger is named ${ledger}` };
    }
    switch (state.kind) {
      case 'read':
        return { kind: 'read', ledger, isOwned: lastRead.owned.has(ledger) };
      case 'unread':
        return { kind: 'unread', ledger };
      case 'unreadable':
        return { kind: 'unreadable', ledger, reason: state.reason };
    }
  };

  const isOnReadLedger = (card: CardId) => ledgerOf(card)?.kind === 'read';

  const folderIdOf = (card: CardId): CardId =>
    folderCardIdOf(card, lastRead?.aliases ?? new Map()) ?? card;

  const shownOf = (card: CardId): Initiative | undefined =>
    lastShown.get(folderIdOf(card));

  const rereadLedgerOf = (card: CardId) => {
    const ref = cardRefOf(card);
    if (ref !== null) {
      deps.reread(ledgerFolderOf(ref.ledger, lastRead?.aliases ?? new Map()));
    }
  };

  const markWritten = (card: CardId) => {
    landed++;
    writtenAt.set(folderIdOf(card), landed);
    rereadLedgerOf(card);
  };

  const markFailed = (card: CardId) => {
    landed++;
    failedAt.set(folderIdOf(card), landed);
  };

  const isLastReadOlderThan = (
    card: CardId,
    at: number | undefined,
  ): boolean => {
    const ref = cardRefOf(card);
    if (at === undefined || ref === null || lastRead === null) {
      return false;
    }
    const ledger = ledgerFolderOf(ref.ledger, lastRead.aliases);
    const state = lastRead.ledgers.get(ledger);
    return state?.kind === 'read' && state.asOf < at;
  };

  // True when the last read of the card's ledger began before the card's last `written` write was answered, so it says
  // nothing about the card.
  const isStale = (card: CardId) =>
    isLastReadOlderThan(card, writtenAt.get(folderIdOf(card)));

  const isFailurePending = (card: CardId) =>
    isLastReadOlderThan(card, failedAt.get(folderIdOf(card)));

  const isVerdictFailurePending = (card: CardId) =>
    isLastReadOlderThan(card, failedVerdictAt.get(folderIdOf(card)));

  const isVerdictRunning = (card: CardId) =>
    events.some(
      ({ move, state }) =>
        state === 'running' &&
        move.kind === 'verdict' &&
        folderIdOf(move.card) === folderIdOf(card),
    );

  const mustAnswersWait = (card: CardId) =>
    isStale(card) ||
    isVerdictFailurePending(card) ||
    isVerdictRunning(card) ||
    answersWithheld.has(folderIdOf(card));

  const withholdAnswers = (
    card: CardId,
    moves: readonly CardMove[],
  ): readonly CardMove[] => {
    if (!mustAnswersWait(card) || !moves.some(isAnswerMove)) {
      return moves;
    }
    answersWithheld.add(folderIdOf(card));
    return moves.filter((move) => !isAnswerMove(move));
  };

  const judgeOwed = (card: CardId, trigger: 'read' | 'answer'): boolean => {
    const ledger = ledgerOf(card);
    if (ledger?.kind !== 'read' || isStale(card)) {
      return false;
    }
    const mayHaveLanded = isFailurePending(card);
    if (trigger === 'answer' && mayHaveLanded) {
      return false;
    }
    const shown = shownOf(card);
    if (trigger === 'read' && changedWhileHeld.delete(card)) {
      send(withholdAnswers(card, wants.endsOf(card, shown)));
    }
    const isReleased =
      trigger === 'answer' &&
      !isVerdictRunning(card) &&
      answersWithheld.delete(folderIdOf(card));
    if (isReleased) {
      const owed = wants
        .cards()
        .filter((each) => folderIdOf(each) === folderIdOf(card))
        .flatMap((each) => [
          ...wants.lacking(each, shown, ledger.isOwned),
          ...wants.endsOf(each, shown),
        ]);
      send(owed.filter(isAnswerMove));
    }
    const isRecordChanged =
      !mayHaveLanded &&
      !isWriting(card) &&
      wants.dropSettled(card, shown, isSending);
    if (trigger === 'read') {
      send(withholdAnswers(card, wants.lacking(card, shown, ledger.isOwned)));
    }
    return isRecordChanged;
  };

  const judgeAnswered = (
    card: CardId,
    outcome: Exclude<WriteOutcome['kind'], 'failed'>,
  ): boolean => {
    if (outcome !== 'written' && isFailurePending(card)) {
      rereadLedgerOf(card);
    }
    return judgeOwed(card, 'answer');
  };

  // A write held for an unreadable ledger tells the manager of `card`, once until a read shows the ledger read.
  const writeHeld = (
    card: CardId,
    ledger: Extract<CardLedger, { kind: 'unread' | 'unreadable' }>,
  ) => {
    if (ledger.kind !== 'unreadable' || told.has(ledger.ledger)) {
      return;
    }
    told.add(ledger.ledger);
    const row = deps.managerOf(card);
    if (row === null) {
      log(
        `card sync: ledger-unreadable on ${ledger.ledger} not sent: no manager`,
      );
      return;
    }
    const body = [
      `The app cannot read the ledger ${ledger.ledger}:`,
      ledger.reason,
      UNREADABLE_LINE,
    ].join('\n');
    sendEvent(
      deps.mailbox,
      row,
      body,
      {
        kind: 'ledger-unreadable',
        ledger: ledger.ledger,
        reason: ledger.reason,
      },
      (reason) =>
        log(`card sync: ledger-unreadable to ${row} not sent: ${reason}`),
    );
  };

  // Settles every move the card wants and every event on it `refused`, as the tool refuses a ledger it cannot name.
  const refuseCard = (card: CardId, reason: string) => {
    const outcome = refusalOf(reason);
    // oxlint-disable-next-line unicorn/no-useless-spread -- a snapshot: the body changes the collection while the loop runs
    for (const pending of [...held]) {
      if (pending.move.card === card) {
        removeItem(held, pending);
      }
    }
    const isRunning = (move: CardMove) =>
      running.some((each) => isSameMove(each.move, move));
    for (const move of wants.movesOf(card)) {
      if (!isRunning(move)) {
        moveAnswered(move, outcome);
      }
    }
    const cardEvents = events.filter(
      (pending) => pending.move.card === card && pending.state !== 'running',
    );
    for (const pending of cardEvents) {
      eventAnswered(pending, outcome);
    }
  };

  // A pending unlink or clear goes out whatever the last read shows, since it may predate the move it ends. A read
  // older than the card's last write counts as none, and sends no `answer` want or clear, since it cannot show whether
  // a verdict set the mark.
  const changed = (cards: readonly CardId[]) => {
    if (cards.length === 0 || disposed) {
      return;
    }
    save();
    for (const card of cards) {
      const ledger = ledgerOf(card);
      if (ledger === null) {
        continue;
      }
      switch (ledger.kind) {
        case 'read': {
          const shown = isStale(card) ? undefined : shownOf(card);
          send(
            withholdAnswers(card, [
              ...wants.lacking(card, shown, ledger.isOwned),
              ...wants.endsOf(card, shown),
            ]),
          );
          break;
        }
        case 'unread':
        case 'unreadable':
          changedWhileHeld.add(card);
          writeHeld(card, ledger);
          break;
        case 'unknown':
          refuseCard(card, ledger.reason);
          break;
      }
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

  const followRenumber = (move: CardMove, card: CardId): CardId => {
    if (move.kind === 'install' || card === move.card) {
      return move.card;
    }
    rename(new Map([[move.card, card]]));
    return card;
  };

  const moveAnswered = (move: CardMove, outcome: WriteOutcome) => {
    switch (outcome.kind) {
      case 'written':
      case 'unchanged': {
        if (outcome.kind === 'written') {
          markWritten(move.card);
        }
        const isPlanEnded = move.kind === 'plan' && endWant(move);
        const card = followRenumber(move, outcome.card);
        const isRecordChanged = judgeAnswered(card, outcome.kind);
        if (isPlanEnded || isRecordChanged) {
          save();
        }
        return;
      }
      case 'not-yet':
        hold(move);
        if (judgeAnswered(move.card, outcome.kind)) {
          save();
        }
        return;
      case 'refused': {
        refused(move, outcome.reasons);
        const isWantEnded = endWant(move);
        const isRecordChanged = judgeAnswered(move.card, outcome.kind);
        if (isWantEnded || isRecordChanged) {
          save();
        }
        return;
      }
      case 'failed':
        markFailed(move.card);
        return;
    }
  };

  const hold = (move: CardMove) => {
    if (!held.some((each) => isSameMove(each.move, move))) {
      held.push({ move, updated: shownOf(move.card)?.updated ?? null });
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

  // An event sent before the first read waits for it.
  const tryEvent = (pending: PendingEvent) => {
    const ledger = ledgerOf(pending.move.card);
    if (ledger === null) {
      return;
    }
    switch (ledger.kind) {
      case 'read':
        sendEventOf(pending);
        return;
      case 'unread':
      case 'unreadable':
        writeHeld(pending.move.card, ledger);
        return;
      case 'unknown':
        eventAnswered(pending, refusalOf(ledger.reason));
        return;
    }
  };

  const eventAnswered = (pending: PendingEvent, outcome: WriteOutcome) => {
    const { move } = pending;
    if (pending.isResent && pending.lastLogged !== outcome.kind) {
      pending.lastLogged = outcome.kind;
      log(`card sync: ${moveText(move)} on ${move.card} later ${outcome.kind}`);
    }
    const isLast = isSettling(outcome);
    for (const waiter of pending.waiters) {
      waiter.tries.push({
        outcome: waiter.isJoined ? joinedOutcomeOf(outcome) : outcome,
        isFirst: !pending.isResent && !waiter.isJoined,
        isLast,
      });
    }
    pending.isResent = true;
    switch (outcome.kind) {
      case 'written':
      case 'unchanged':
        removeItem(events, pending);
        if (outcome.kind === 'written') {
          markWritten(move.card);
        }
        if (judgeAnswered(followRenumber(move, outcome.card), outcome.kind)) {
          save();
        }
        return;
      case 'not-yet':
        pending.state = 'held';
        pending.updated = shownOf(move.card)?.updated ?? null;
        if (judgeAnswered(move.card, outcome.kind)) {
          save();
        }
        return;
      case 'failed':
        pending.state = 'failed';
        markFailed(move.card);
        if (move.kind === 'verdict') {
          failedVerdictAt.set(folderIdOf(move.card), landed);
        }
        return;
      case 'refused':
        removeItem(events, pending);
        refused(move, outcome.reasons);
        if (judgeAnswered(move.card, outcome.kind)) {
          save();
        }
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
      if (changedWhileHeld.delete(from)) {
        changedWhileHeld.add(to);
      }
      const fromFolderId = folderIdOf(from);
      const toFolderId = folderIdOf(to);
      if (answersWithheld.delete(fromFolderId)) {
        answersWithheld.add(toFolderId);
      }
      for (const counts of [writtenAt, failedAt, failedVerdictAt]) {
        const at = counts.get(fromFolderId);
        if (at !== undefined) {
          counts.delete(fromFolderId);
          counts.set(toFolderId, Math.max(at, counts.get(toFolderId) ?? 0));
        }
      }
    }
    if (isWantsRenamed) {
      save();
    }
  };

  // Every card held under a domain's old name takes its folder's name, in one rename so the record saves once.
  const renameAliases = (aliases: ReadonlyMap<string, string>) => {
    const cards = [
      ...wants.cards(),
      ...wants.keptCards(),
      ...[...running, ...held, ...events].map(({ move }) => move.card),
      ...changedWhileHeld,
      ...answersWithheld,
      ...writtenAt.keys(),
      ...failedAt.keys(),
      ...failedVerdictAt.keys(),
    ];
    const renamed = new Map<CardId, CardId>();
    for (const card of cards) {
      const folderId = folderCardIdOf(card, aliases);
      if (folderId !== null) {
        renamed.set(card, folderId);
      }
    }
    if (renamed.size > 0) {
      rename(renamed);
    }
  };

  // A card's `updated` on these ledgers says nothing across the gap they were not read in.
  const readAfterGapOf = (board: BoardRead): Set<string> => {
    const gapped = new Set<string>();
    for (const [ledger, state] of board.ledgers) {
      const wasKind = lastRead?.ledgers.get(ledger)?.kind;
      const wasHeld = wasKind === 'unread' || wasKind === 'unreadable';
      if (state.kind === 'read' && wasHeld) {
        gapped.add(ledger);
      }
    }
    return gapped;
  };

  // The cards on an owned read ledger carrying a held-kind mark, so a mark no want names is cleared.
  const heldMarkedOf = (board: BoardRead): CardId[] => {
    const marked: CardId[] = [];
    for (const [ledger, state] of board.ledgers) {
      if (state.kind === 'read' && board.owned.has(ledger)) {
        marked.push(
          ...state.initiatives
            .filter(({ waits }) =>
              waits.some(({ kind }) => isHeldWaitsKind(kind)),
            )
            .map(({ id }) => id),
        );
      }
    }
    return marked;
  };

  const read = (board: BoardRead) => {
    if (!started || disposed) {
      return;
    }
    renameAliases(board.aliases);
    const gapped = readAfterGapOf(board);
    lastRead = board;
    for (const counts of [writtenAt, failedAt, failedVerdictAt]) {
      for (const [card, at] of counts) {
        if (isOnReadLedger(card) && !isLastReadOlderThan(card, at)) {
          counts.delete(card);
        }
      }
    }
    for (const card of answersWithheld) {
      const isReadAsNew = !isStale(card) && !isVerdictFailurePending(card);
      if (isOnReadLedger(card) && isReadAsNew) {
        answersWithheld.delete(card);
      }
    }
    lastShown.clear();
    for (const [ledger, state] of board.ledgers) {
      if (state.kind === 'read') {
        told.delete(ledger);
        for (const initiative of state.initiatives) {
          lastShown.set(initiative.id, initiative);
        }
      }
    }
    const isReleased = (card: CardId, updated: string | null) => {
      const ledger = ledgerOf(card);
      if (ledger === null || ledger.kind !== 'read') {
        return false;
      }
      const shown = shownOf(card);
      const isChanged = shown !== undefined && shown.updated !== updated;
      return isChanged || gapped.has(ledger.ledger);
    };
    // oxlint-disable-next-line unicorn/no-useless-spread -- a snapshot: the body changes the collection while the loop runs
    for (const pending of [...held]) {
      if (isReleased(pending.move.card, pending.updated)) {
        removeItem(held, pending);
      }
    }
    const resent = events.filter(
      (pending) =>
        (pending.state === 'failed' && isOnReadLedger(pending.move.card)) ||
        (pending.state === 'held' &&
          isReleased(pending.move.card, pending.updated)),
    );
    const cards = new Set([
      ...wants.cards(),
      ...held.map(({ move }) => move.card),
      ...events
        .filter(({ state }) => state !== 'running')
        .map(({ move }) => move.card),
      ...changedWhileHeld,
      ...heldMarkedOf(board),
    ]);
    let isRecordChanged = false;
    for (const card of cards) {
      const ledger = ledgerOf(card);
      if (ledger === null) {
        continue;
      }
      switch (ledger.kind) {
        case 'read':
          if (judgeOwed(card, 'read')) {
            isRecordChanged = true;
          }
          break;
        case 'unread':
        case 'unreadable':
          writeHeld(card, ledger);
          break;
        case 'unknown':
          changedWhileHeld.delete(card);
          refuseCard(card, ledger.reason);
          break;
      }
    }
    const waiting = events.filter(
      ({ state, move }) => state === 'waiting' && isOnReadLedger(move.card),
    );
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
    takeLedgerLinks(managerRow, cards) {
      const taken = cards
        .filter((card) => card.open)
        .flatMap((card) =>
          card.rows
            .filter((row) => deps.isWorkerOf(row, managerRow))
            .flatMap((row) => wants.takeLinks(row, [card.id])),
        );
      changed([...new Set(taken)]);
    },
    unlink(row, cards) {
      changed(wants.unlink(row, cards));
    },
    forget(row, ending) {
      changed(wants.forget(row, ending));
    },
    setPlan(card, folder) {
      changed(wants.setPlan(card, folder));
    },
    takeKept(session) {
      const cards = wants.takeKept(session);
      if (cards.length > 0) {
        save();
      }
      return cards;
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
    writesLanded: () => landed,
    isLedgerHeld(card) {
      const kind = ledgerOf(card)?.kind;
      return kind === 'unread' || kind === 'unreadable';
    },
    event(move) {
      const tries = createTriesBuffer();
      if (disposed) {
        tries.push(STOPPED_TRY);
        return tries.stream;
      }
      const joined = events.find(
        (pending) =>
          pending.state !== 'running' && isSameEvent(pending.move, move),
      );
      if (joined !== undefined) {
        joined.waiters.push({ tries, isJoined: true });
        const ledger = ledgerOf(move.card);
        const isHeld =
          ledger !== null &&
          (ledger.kind === 'unread' || ledger.kind === 'unreadable');
        if (isHeld) {
          writeHeld(move.card, ledger);
        }
        return tries.stream;
      }
      const pending: PendingEvent = {
        move,
        state: 'waiting',
        updated: null,
        waiters: [{ tries, isJoined: false }],
        isResent: false,
        lastLogged: null,
      };
      events.push(pending);
      tryEvent(pending);
      return tries.stream;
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
        for (const waiter of pending.waiters) {
          waiter.tries.push(STOPPED_TRY);
        }
      }
      events.length = 0;
      held.length = 0;
      changedWhileHeld.clear();
      answersWithheld.clear();
      told.clear();
      writtenAt.clear();
      failedAt.clear();
      failedVerdictAt.clear();
    },
  };
}

// Holds each record until its caller reads it, so a caller that never reads blocks nothing.
function createTriesBuffer(): TriesBuffer {
  const buffered: EventTry[] = [];
  let reader: ((record: EventTry) => void) | null = null;
  const next = () =>
    new Promise<EventTry>((resolve) => {
      reader = resolve;
    });
  return {
    stream: {
      async *[Symbol.asyncIterator]() {
        let record: EventTry;
        do {
          record = buffered.shift() ?? (await next());
          yield record;
        } while (!record.isLast);
      },
    },
    push(record) {
      if (reader === null) {
        buffered.push(record);
        return;
      }
      const read = reader;
      reader = null;
      read(record);
    },
  };
}

// What the tool answers a write to a ledger it cannot name; no item backs the card.
function refusalOf(reason: string): WriteOutcome {
  return { kind: 'refused', card: null, reasons: [reason] };
}

function isSettling(outcome: WriteOutcome): boolean {
  return outcome.kind !== 'not-yet' && outcome.kind !== 'failed';
}

// The move in the words a `card-refused` event gives it; null for a move whose refusal is only logged, or, for a
// verdict, told by its sender.
function refusedWordsOf(move: CardMove): string | null {
  switch (move.kind) {
    case 'link':
      return `link worker ${move.row}`;
    case 'close':
      return move.cause === 'result'
        ? "close it on a worker's result"
        : 'close it as installed';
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
    case 'verdict':
      return move.kind;
    case 'waits':
      return `waits ${move.waits.kind}`;
    case 'clearWaits':
      return `clear waits ${move.clears}`;
    case 'link':
    case 'unlink':
      return `${move.kind} worker ${move.row}`;
    case 'plan':
      return `plan ${move.folder ?? 'none'}`;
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
    case 'plan':
      return `${move.kind} ${move.card} ${move.folder ?? ''}`;
    case 'install':
      return `${move.kind} ${move.card} ${move.text}`;
    case 'verdict':
      return `${move.kind} ${move.card} ${verdictKey(move)}`;
  }
}

function verdictKey(move: Extract<CardMove, { kind: 'verdict' }>): string {
  const { kind, measured, source } = move.verdict;
  return JSON.stringify([kind, measured, source]);
}

function isSameMove(a: CardMove, b: CardMove): boolean {
  return moveKey(a) === moveKey(b);
}

function isAnswerMove(move: CardMove): boolean {
  const isAnswerWaits = move.kind === 'waits' && move.waits.kind === 'answer';
  const isAnswerClear = move.kind === 'clearWaits' && move.clears === 'answer';
  return isAnswerWaits || isAnswerClear;
}

// Whether `b` is the same event as `a`: the same card and kind, an install's text and a verdict's fields included.
function isSameEvent(a: CardEvent, b: CardEvent): boolean {
  const isSameInstall =
    a.kind !== 'install' || b.kind !== 'install' || a.text === b.text;
  const isSameVerdict =
    a.kind !== 'verdict' ||
    b.kind !== 'verdict' ||
    verdictKey(a) === verdictKey(b);
  return (
    a.card === b.card && a.kind === b.kind && isSameInstall && isSameVerdict
  );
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

function removeItem<T>(items: T[], item: T): void {
  const at = items.indexOf(item);
  if (at >= 0) {
    items.splice(at, 1);
  }
}
