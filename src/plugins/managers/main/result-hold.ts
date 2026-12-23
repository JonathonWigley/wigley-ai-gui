import type { Timers } from '../../../contracts/ambient';
import type { PluginLog } from '../../../contracts/log';
import { cutToCodePoints } from '../../../shared/cut-to-code-points';
import { errorText } from '../../../shared/error-text';
import { createSerialQueue } from '../../../shared/serial-queue';
import { TIMED_OUT, withinDeadline } from '../../../shared/within-deadline';
import type { MailboxMainExports, MailMessage } from '../../mailbox/contract';
import { cardRefOf, type Initiative, type ManagersState } from '../contract';
import { stopBlock } from './stop-reports';

// How long a held result waits for the stop of its turn, from the first result of that turn held.
export const RESULT_HOLD_CAP_MS = 60_000;

// How long a release waits on the manager's cards.
export const FOLLOW_UPS_WAIT_MS = 10_000;

// The most card lines a released result lists in each of its card blocks.
const CARD_LINES_MAX = 10;

// The most code points of one card's name in a card line.
const CARD_NAME_MAX = 120;

const HOUR_MS = 3_600_000;

// A read of the cards of a manager's own ledgers, root first, or why they were not read.
export type CardsRead =
  | { cards: readonly Initiative[] }
  | { unavailable: string };

// Every follow-up card not started: on the `follow-up` route, new or routed, with no worker row, no `ask` and no
// `waits`; by rank, unranked last, then by id number, then in `cards`' order, which is the ledgers' root-first order.
export function unstartedFollowUps(cards: readonly Initiative[]): Initiative[] {
  return cards
    .filter(
      (card) =>
        card.route === 'follow-up' &&
        (card.state === 'new' || card.state === 'routed') &&
        card.rows.length === 0 &&
        card.ask === null &&
        card.waits.length === 0,
    )
    .toSorted(
      (a, b) => rankOrder(a) - rankOrder(b) || idNumberOf(a) - idNumberOf(b),
    );
}

function rankOrder(card: Initiative): number {
  return card.rank ?? Number.POSITIVE_INFINITY;
}

function idNumberOf(card: Initiative): number {
  const ref = cardRefOf(card.id);
  return ref === null ? Number.POSITIVE_INFINITY : Number(ref.id.slice(1));
}

// Every open card with no event for `hours` that nobody is waiting on: not parked or captured, no `ask`, no `waits`, no
// `when`, a `due` that has come or none, and not a follow-up not started; oldest `updated` first, then by id number. A
// `due` or `updated` that does not parse leaves the card out. `hours` of 0 or below lists none.
export function staleCards(
  cards: readonly Initiative[],
  now: number,
  hours: number,
): Initiative[] {
  if (hours <= 0) {
    return [];
  }
  const unstarted = new Set(unstartedFollowUps(cards));
  return cards
    .filter((card) => isStale(card, now, hours) && !unstarted.has(card))
    .toSorted(
      (a, b) =>
        Date.parse(a.updated) - Date.parse(b.updated) ||
        idNumberOf(a) - idNumberOf(b),
    );
}

function isStale(card: Initiative, now: number, hours: number): boolean {
  const isLive =
    card.open && card.state !== 'parked' && card.state !== 'captured';
  const waitsOnNobody = card.ask === null && card.waits.length === 0;
  const isDue =
    card.when === null && (card.due === null || Date.parse(card.due) <= now);
  const isQuiet = now - Date.parse(card.updated) >= hours * HOUR_MS;
  return isLive && waitsOnNobody && isDue && isQuiet;
}

// The card's title, or its request when it has none, on one line and cut to `CARD_NAME_MAX` code points.
function cardName(card: Initiative): string {
  const name = (card.title ?? card.text).replace(/\s+/g, ' ').trim();
  return cutToCodePoints(name, CARD_NAME_MAX);
}

function followUpLine(card: Initiative): string {
  const rank = card.rank === null ? 'unranked' : `rank ${card.rank}`;
  return `- ${card.id} · ${rank} · ${cardName(card)}`;
}

function staleCardLine(card: Initiative, now: number): string {
  const hours = Math.floor((now - Date.parse(card.updated)) / HOUR_MS);
  return `- ${card.id} · ${card.state} · ${hours} h since its last event · ${cardName(card)}`;
}

// `heading` and its first `CARD_LINES_MAX` lines, then the count of the rest.
function cappedList(heading: string, lines: readonly string[]): string {
  const more = lines.length - CARD_LINES_MAX;
  return [
    `${heading}:`,
    ...lines.slice(0, CARD_LINES_MAX),
    ...(more > 0 ? [`- and ${more} more`] : []),
  ].join('\n');
}

// The follow-ups block a released result carries under its stop block: each card not started, or why they were not
// read.
function followUpsBlock(read: CardsRead): string {
  if ('unavailable' in read) {
    return `Follow-ups not started: unavailable (${read.unavailable})`;
  }
  const cards = unstartedFollowUps(read.cards);
  if (cards.length === 0) {
    return 'Follow-ups not started: none';
  }
  return cappedList('Follow-ups not started', cards.map(followUpLine));
}

// The stale cards block a released result carries under its follow-ups block: each of `staleCards`, or why they were
// not read; null, the block left out, for `hours` of 0 or below.
function staleCardsBlock(
  read: CardsRead,
  now: number,
  hours: number,
): string | null {
  if (hours <= 0) {
    return null;
  }
  if ('unavailable' in read) {
    return `Stale cards: unavailable (${read.unavailable})`;
  }
  const cards = staleCards(read.cards, now, hours);
  if (cards.length === 0) {
    return 'Stale cards: none';
  }
  return cappedList(
    'Stale cards',
    cards.map((card) => staleCardLine(card, now)),
  );
}

// The worker row whose main agent sent `message` as a `result`; null for any other message.
function resultSenderOf(message: MailMessage): string | null {
  if (message.kind !== 'result' || !('agent' in message.from)) {
    return null;
  }
  const { rowId, agentId } = message.from.agent;
  return agentId === null ? rowId : null;
}

export interface ResultHoldDeps {
  // The real state, the demo step's links left out.
  state(): ManagersState;
  mailbox: Pick<MailboxMainExports, 'releaseMessage'>;
  // A fresh read of the cards of the manager's own ledgers.
  cards(managerRow: string): Promise<CardsRead>;
  // Times the caps and the cards' wait.
  timers: Timers;
  // The epoch ms the stale cards block measures from.
  now(): number;
  // The `staleCardHours` setting.
  staleCardHours(): number;
  log: PluginLog;
}

// Holds a linked worker's results to its manager until the stop of the turn that sent them, then releases them in
// send order, the last carrying the stop block, the follow-ups block and the stale cards block for the manager. A
// turn's results held `RESULT_HOLD_CAP_MS` release without their stop; a worker unlinked or closed, or a manager closed
// or untagged, releases every turn's at once.
export interface ResultHold {
  // The mailbox's hold test: takes a real linked worker's main-agent `result` to its manager into the hold, true when
  // it did.
  take(message: MailMessage): boolean;
  // A turn start of `workerRow`: the results it sends from now on wait for the stop of turn `turn`.
  turnStarted(workerRow: string, turn: number): void;
  // A stop of `workerRow`, `block` its `stopBlock`: releases each result held from turn `turn` or earlier, and every
  // one held for a null `turn`, a process end.
  stopped(workerRow: string, turn: number | null, block: string): void;
  // Run after every change to the real state: releases the results of each worker no longer linked to the manager it
  // sent them to, and forgets the turn of each worker no longer linked.
  linksChanged(): void;
  // Clears every cap timer and releases nothing: what the mailbox still holds is owed again without its stop.
  dispose(): void;
}

// The results held of one turn, in send order, and the cap timer the first one armed.
interface HeldTurn {
  turn: number;
  ids: number[];
  cap: number;
}

// The results held of one worker, by turn in turn order, and the manager they went to.
interface HeldResults {
  managerRow: string;
  turns: HeldTurn[];
}

export function createResultHold(deps: ResultHoldDeps): ResultHold {
  const { log } = deps;
  const held = new Map<string, HeldResults>();
  // Each linked worker's turn in progress, or its last one, by worker row.
  const turns = new Map<string, number>();
  // Releases run one at a time, so results reach the mailbox in the order they were held.
  const releases = createSerialQueue();
  let isDisposed = false;

  const cardsReadOf = async (managerRow: string): Promise<CardsRead> => {
    try {
      const read = await withinDeadline(
        deps.cards(managerRow),
        deps.timers,
        FOLLOW_UPS_WAIT_MS,
      );
      return read === TIMED_OUT ? { unavailable: 'timed out' } : read;
    } catch (error) {
      return { unavailable: errorText(error) };
    }
  };

  // `block`, then the card blocks of one read of `managerRow`'s cards.
  const suffixOf = async (
    managerRow: string,
    block: string,
  ): Promise<string> => {
    const read = await cardsReadOf(managerRow);
    const stale = staleCardsBlock(read, deps.now(), deps.staleCardHours());
    return [
      block,
      followUpsBlock(read),
      ...(stale === null ? [] : [stale]),
    ].join('\n\n');
  };

  // Releases the results of `workerRow` held from turn `upTo` or earlier, `block` under the last.
  const release = (workerRow: string, upTo: number, block: string): void => {
    const results = held.get(workerRow);
    if (results === undefined) {
      return;
    }
    const releasing = results.turns.filter(({ turn }) => turn <= upTo);
    if (releasing.length === 0) {
      return;
    }
    results.turns = results.turns.filter(({ turn }) => turn > upTo);
    if (results.turns.length === 0) {
      held.delete(workerRow);
    }
    releasing.forEach(({ cap }) => deps.timers.clear(cap));
    const ids = releasing.flatMap((heldTurn) => heldTurn.ids);
    const { managerRow } = results;
    releases
      .run(async () => {
        const text = await suffixOf(managerRow, block);
        const last = ids.length - 1;
        ids.forEach((id, index) => {
          deps.mailbox.releaseMessage(
            id,
            index === last ? { rowId: managerRow, text } : null,
          );
        });
        log(
          `result released: ${ids.map((id) => `#${id}`).join(', ')} of ${workerRow}`,
        );
      })
      .catch((error: unknown) => {
        log(`result of ${workerRow} not released: ${errorText(error)}`);
      });
  };

  const releaseAll = (workerRow: string, block: string): void => {
    release(workerRow, Number.POSITIVE_INFINITY, block);
  };

  const capReached = (workerRow: string, turn: number): void => {
    const seconds = RESULT_HOLD_CAP_MS / 1000;
    release(
      workerRow,
      turn,
      stopBlock({ line: `not landed after ${seconds} s` }),
    );
  };

  return {
    take(message) {
      const workerRow = resultSenderOf(message);
      if (isDisposed || workerRow === null) {
        return false;
      }
      const state = deps.state();
      const managerRow = Object.hasOwn(state.workers, workerRow)
        ? state.workers[workerRow]
        : undefined;
      const isToItsManager =
        managerRow !== undefined && message.to.includes(managerRow);
      if (!isToItsManager) {
        return false;
      }
      const turn = turns.get(workerRow) ?? 0;
      const results = held.get(workerRow) ?? { managerRow, turns: [] };
      held.set(workerRow, results);
      const heldTurn = results.turns.at(-1);
      if (heldTurn?.turn === turn) {
        heldTurn.ids.push(message.id);
      } else {
        const cap = deps.timers.set(
          () => capReached(workerRow, turn),
          RESULT_HOLD_CAP_MS,
        );
        results.turns.push({ turn, ids: [message.id], cap });
      }
      log(
        `result held for its stop: #${message.id} of ${workerRow}, turn ${turn}`,
      );
      return true;
    },
    turnStarted(workerRow, turn) {
      turns.set(workerRow, turn);
    },
    stopped(workerRow, turn, block) {
      if (turn === null) {
        releaseAll(workerRow, block);
      } else {
        release(workerRow, turn, block);
      }
    },
    linksChanged() {
      const state = deps.state();
      // A worker no longer linked keeps no turn, whether or not it holds a result.
      // oxlint-disable-next-line unicorn/no-useless-spread -- a snapshot: the body changes the collection while the loop runs
      for (const workerRow of [...turns.keys()]) {
        if (!Object.hasOwn(state.workers, workerRow)) {
          turns.delete(workerRow);
        }
      }
      // oxlint-disable-next-line unicorn/no-useless-spread -- a snapshot: the body changes the collection while the loop runs
      for (const [workerRow, { managerRow }] of [...held]) {
        const isStillLinked =
          Object.hasOwn(state.workers, workerRow) &&
          state.workers[workerRow] === managerRow;
        if (isStillLinked) {
          continue;
        }
        const isManagerGone = !Object.hasOwn(state.managers, managerRow);
        const line = isManagerGone ? 'manager closed' : 'worker closed';
        releaseAll(workerRow, stopBlock({ line }));
      }
    },
    dispose() {
      isDisposed = true;
      for (const { turns: heldTurns } of held.values()) {
        heldTurns.forEach(({ cap }) => deps.timers.clear(cap));
      }
      held.clear();
      turns.clear();
    },
  };
}
