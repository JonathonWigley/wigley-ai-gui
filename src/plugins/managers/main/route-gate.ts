import type { Timers } from '../../../contracts/ambient';
import type { PluginLog } from '../../../contracts/log';
import { cutToCodePoints } from '../../../shared/cut-to-code-points';
import { errorText } from '../../../shared/error-text';
import { TIMED_OUT, withinDeadline } from '../../../shared/within-deadline';
import type { HookHandler } from '../../sessions/contract';
import {
  type CardId,
  type CardMove,
  type CardWaits,
  type Initiative,
  UNROUTED_PREFIX,
} from '../contract';
import type { BoardWriter } from './board-writer';

export const ROUTE_GATE_HOOK = 'managers.routeGate';

// What a captured card waits on once the route gate let two nudges about it pass.
export const UNROUTED_WAITS: CardWaits = {
  kind: 'input',
  text: `${UNROUTED_PREFIX}: your manager has not sorted this message yet`,
};

// The stops in a row the gate blocks before it lets the next one through.
const MAX_NUDGES = 2;

// The hook script gives up 3 s after it starts; this leaves the relay hop its second.
const CARDS_DEADLINE_MS = 2_000;

// The longest quote of a card's text in a block line, in code points.
const QUOTE_MAX = 120;

const NO_BLOCK = { remind: false };

export interface RouteGateDeps {
  // A row in the real state's managers; demo managers are left out.
  isManager(rowId: string): boolean;
  // Resolves once the row's captures in flight have settled; never rejects.
  settled(rowId: string): Promise<void>;
  // A fresh read of the cards in the row's own ledgers, taken after the stop.
  cards(rowId: string): Promise<readonly Initiative[]>;
  board: Pick<BoardWriter, 'apply'>;
  timers: Timers;
  log: PluginLog;
}

// Answers the route-gate Stop hook for a real manager's main agent: a stop is blocked while a card in the row's ledgers
// is still captured and not marked unrouted, at most `MAX_NUDGES` stops in a row. The stop after that goes through and
// marks each blocking card a block of the streak named with `UNROUTED_WAITS`. Every judged stop also clears that mark
// from each card routed since. A cards read that fails or takes past `CARDS_DEADLINE_MS` lets the stop through and
// leaves the streak as it was. `turnFinished` zeroes the row's streak; `forget` drops the row's state.
export interface RouteGate {
  handler: HookHandler;
  turnFinished(rowId: string): void;
  forget(rowId: string): void;
}

// The blocked stops in a row and every card those blocks named.
interface Streak {
  nudges: number;
  named: Set<CardId>;
}

export function createRouteGate(deps: RouteGateDeps): RouteGate {
  const streaks = new Map<string, Streak>();

  const streakOf = (rowId: string): Streak => {
    let streak = streaks.get(rowId);
    if (streak === undefined) {
      streak = { nudges: 0, named: new Set() };
      streaks.set(rowId, streak);
    }
    return streak;
  };

  const readCards = async (rowId: string): Promise<readonly Initiative[]> => {
    await deps.settled(rowId);
    return deps.cards(rowId);
  };

  const applyMoves = (rowId: string, moves: readonly CardMove[]): void => {
    if (moves.length === 0) {
      return;
    }
    deps.board.apply(moves).catch((error: unknown) => {
      deps.log(
        `route gate: board moves of ${rowId} failed: ${errorText(error)}`,
      );
    });
  };

  const judge = (
    rowId: string,
    streak: Streak,
    cards: readonly Initiative[],
  ): Record<string, unknown> => {
    const blocking = cards.filter(
      (card) => card.state === 'captured' && !card.unrouted,
    );
    const clears = clearMovesOf(cards);
    if (blocking.length === 0) {
      streaks.delete(rowId);
      applyMoves(rowId, clears);
      return NO_BLOCK;
    }
    if (streak.nudges < MAX_NUDGES) {
      streak.nudges += 1;
      for (const card of blocking) {
        streak.named.add(card.id);
      }
      applyMoves(rowId, clears);
      const blocked = `Stop blocked ${streak.nudges} of ${MAX_NUDGES} by the route gate.`;
      return {
        remind: true,
        text: [...blocking.map(blockLine), blocked].join('\n'),
      };
    }
    const marks = blocking
      .filter((card) => streak.named.has(card.id))
      .map((card): CardMove => ({
        card: card.id,
        kind: 'waits',
        waits: UNROUTED_WAITS,
      }));
    streaks.delete(rowId);
    applyMoves(rowId, [...marks, ...clears]);
    return NO_BLOCK;
  };

  return {
    handler: async (session, request) => {
      const rowId = session.id;
      if (modeOf(request) !== 'stop' || !deps.isManager(rowId)) {
        return NO_BLOCK;
      }
      const streak = streakOf(rowId);
      let cards: readonly Initiative[] | typeof TIMED_OUT;
      try {
        cards = await withinDeadline(
          readCards(rowId),
          deps.timers,
          CARDS_DEADLINE_MS,
        );
      } catch (error) {
        deps.log(`route gate: cards of ${rowId} not read: ${errorText(error)}`);
        return NO_BLOCK;
      }
      if (cards === TIMED_OUT) {
        deps.log(`route gate: cards of ${rowId} not read: timed out`);
        return NO_BLOCK;
      }
      // A finished turn or a forget during the read zeroed the streak this stop belongs to.
      if (streaks.get(rowId) !== streak) {
        return NO_BLOCK;
      }
      return judge(rowId, streak, cards);
    },
    turnFinished: (rowId) => {
      streaks.delete(rowId);
    },
    forget: (rowId) => {
      streaks.delete(rowId);
    },
  };
}

// A move clearing `UNROUTED_WAITS` from each card routed since the gate marked it.
function clearMovesOf(cards: readonly Initiative[]): CardMove[] {
  return cards
    .filter(
      (card) =>
        card.state !== 'captured' &&
        card.waits?.kind === UNROUTED_WAITS.kind &&
        card.waits.text === UNROUTED_WAITS.text,
    )
    .map((card): CardMove => ({
      card: card.id,
      kind: 'waits',
      waits: null,
      clears: UNROUTED_WAITS.kind,
    }));
}

// The block line naming a captured card, its text quoted on one line, and the intake call that routes it.
function blockLine(card: Initiative): string {
  const split = card.id.lastIndexOf('/I');
  const ledger = card.id.slice(0, split);
  const id = card.id.slice(split + 1);
  const oneLine = card.text.replace(/\s+/g, ' ').trim();
  const quote = cutToCodePoints(oneLine, QUOTE_MAX);
  return (
    `The user's message ${card.id} is still captured: "${quote}". Route it before you end the turn: ` +
    `intake update ${ledger} ${id} --route <route> --title "<a few words>" (route answer when it asks for no work).`
  );
}

function modeOf(request: unknown): unknown {
  return typeof request === 'object' && request !== null
    ? (request as { mode?: unknown }).mode
    : undefined;
}
