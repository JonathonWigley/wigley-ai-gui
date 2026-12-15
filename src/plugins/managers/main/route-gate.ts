import type { Timers } from '../../../contracts/ambient';
import type { PluginLog } from '../../../contracts/log';
import { cutToCodePoints } from '../../../shared/cut-to-code-points';
import { errorText } from '../../../shared/error-text';
import { TIMED_OUT, withinDeadline } from '../../../shared/within-deadline';
import { type HookHandler, modeOf } from '../../sessions/contract';
import { type CardId, type Initiative, UNROUTED_WAITS } from '../contract';
import type { CardWants } from './card-wants';

export const ROUTE_GATE_HOOK = 'managers.routeGate';

// The stops in a row the gate blocks before it lets the next one through.
const MAX_NUDGES = 2;

// The hook script gives up 3 s after it starts; this leaves the relay hop its second.
export const CARDS_DEADLINE_MS = 2_000;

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
  wants: Pick<CardWants, 'setWaits' | 'cardsWaitedBy'>;
  timers: Timers;
  log: PluginLog;
}

// Answers the route-gate Stop hook for a real manager's main agent: a stop is blocked while a card in the row's ledgers
// is still captured and not marked unrouted, at most `MAX_NUDGES` stops in a row. The stop after that goes through and
// wants each blocking card a block of the streak named marked with `UNROUTED_WAITS`. Every judged stop also ends that
// want on each card of the read routed since. A cards read that fails or takes past `CARDS_DEADLINE_MS` lets the stop
// through and leaves the streak as it was. `turnFinished` zeroes the row's streak; `forget` drops the row's state.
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

  const judge = (
    rowId: string,
    streak: Streak,
    cards: readonly Initiative[],
  ): Record<string, unknown> => {
    const blocking = cards.filter(
      (card) => card.state === 'captured' && !card.unrouted,
    );
    endMarksOfRouted(deps.wants, cards);
    if (blocking.length === 0) {
      streaks.delete(rowId);
      return NO_BLOCK;
    }
    if (streak.nudges < MAX_NUDGES) {
      streak.nudges += 1;
      for (const card of blocking) {
        streak.named.add(card.id);
      }
      const blocked = `Stop blocked ${streak.nudges} of ${MAX_NUDGES} by the route gate.`;
      return {
        remind: true,
        text: [...blocking.map(blockLine), blocked].join('\n'),
      };
    }
    for (const card of blocking) {
      if (streak.named.has(card.id)) {
        deps.wants.setWaits('routeGate', card.id, UNROUTED_WAITS);
      }
    }
    streaks.delete(rowId);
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

// Ends the unrouted want on each wanted card `cards` shows routed since; a wanted card the read leaves out keeps it.
function endMarksOfRouted(
  wants: RouteGateDeps['wants'],
  cards: readonly Initiative[],
): void {
  const stateOf = new Map(cards.map((card) => [card.id, card.state]));
  const routed = wants.cardsWaitedBy('routeGate').filter((card) => {
    const state = stateOf.get(card);
    return state !== undefined && state !== 'captured';
  });
  for (const card of routed) {
    wants.setWaits('routeGate', card, null);
  }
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
