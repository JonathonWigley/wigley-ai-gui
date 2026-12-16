import type { Timers } from '../../../contracts/ambient';
import type { PluginLog } from '../../../contracts/log';
import { cutToCodePoints } from '../../../shared/cut-to-code-points';
import { errorText } from '../../../shared/error-text';
import { createSerialQueue } from '../../../shared/serial-queue';
import { TIMED_OUT, withinDeadline } from '../../../shared/within-deadline';
import type { MailboxMainExports, MailMessage } from '../../mailbox/contract';
import { cardRefOf, type Initiative, type ManagersState } from '../contract';
import { stopBlock } from './stop-reports';

// How long a held result waits for the stop of its turn, from the first result held.
export const RESULT_HOLD_CAP_MS = 60_000;

// How long a release waits on the manager's cards.
export const FOLLOW_UPS_WAIT_MS = 10_000;

// The most follow-up lines a released result lists.
const FOLLOW_UPS_MAX = 10;

// The most code points of one follow-up's name.
const FOLLOW_UP_NAME_MAX = 120;

// Every follow-up card not started: on the `follow-up` route, new or routed, with no worker row; by rank, unranked
// last, then by id number, then in `cards`' order, which is the ledgers' root-first order.
export function unstartedFollowUps(
  cards: readonly Initiative[],
): Initiative[] {
  return cards
    .filter(
      (card) =>
        card.route === 'follow-up' &&
        (card.state === 'new' || card.state === 'routed') &&
        card.rows.length === 0,
    )
    .sort(
      (a, b) =>
        rankOrder(a) - rankOrder(b) || idNumberOf(a) - idNumberOf(b),
    );
}

function rankOrder(card: Initiative): number {
  return card.rank ?? Number.POSITIVE_INFINITY;
}

function idNumberOf(card: Initiative): number {
  const ref = cardRefOf(card.id);
  return ref === null ? Number.POSITIVE_INFINITY : Number(ref.id.slice(1));
}

function followUpLine(card: Initiative): string {
  const rank = card.rank === null ? 'unranked' : `rank ${card.rank}`;
  const name = (card.title ?? card.text).replace(/\s+/g, ' ').trim();
  return `- ${card.id} · ${rank} · ${cutToCodePoints(name, FOLLOW_UP_NAME_MAX)}`;
}

// The follow-ups block a released result carries under its stop block: each card not started, or why they were not
// read.
function followUpsBlock(
  read: { cards: readonly Initiative[] } | { unavailable: string },
): string {
  if ('unavailable' in read) {
    return `Follow-ups not started: unavailable (${read.unavailable})`;
  }
  const { cards } = read;
  if (cards.length === 0) {
    return 'Follow-ups not started: none';
  }
  const more = cards.length - FOLLOW_UPS_MAX;
  return [
    'Follow-ups not started:',
    ...cards.slice(0, FOLLOW_UPS_MAX).map(followUpLine),
    ...(more > 0 ? [`- and ${more} more`] : []),
  ].join('\n');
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
  // A fresh read of the cards of the manager's own ledgers, root first.
  cards(managerRow: string): Promise<readonly Initiative[]>;
  // Times the cap and the cards' wait.
  timers: Timers;
  log: PluginLog;
}

// Holds a linked worker's results to its manager until the stop of the turn that sent them, then releases them in
// send order, the last carrying the stop block and the follow-ups block. A result held `RESULT_HOLD_CAP_MS` releases
// without its stop; a worker unlinked or closed, or a manager closed or untagged, releases at once.
export interface ResultHold {
  // The mailbox's hold test: takes a real linked worker's main-agent `result` to its manager into the hold, true when
  // it did.
  take(message: MailMessage): boolean;
  // A turn end of `workerRow`, `block` its `stopBlock`: releases every result held of that worker.
  stopped(workerRow: string, block: string): void;
  // Run after every change to the real state: releases the results of each worker no longer linked to the manager it
  // sent them to.
  linksChanged(): void;
  // Clears every cap timer and releases nothing: what the mailbox still holds is owed again without its stop.
  dispose(): void;
}

// The results held of one worker, in send order, the manager they went to and the cap timer the first one armed.
interface HeldResults {
  managerRow: string;
  ids: number[];
  cap: number;
}

export function createResultHold(deps: ResultHoldDeps): ResultHold {
  const { log } = deps;
  const held = new Map<string, HeldResults>();
  // Releases run one at a time, so results reach the mailbox in the order they were held.
  const releases = createSerialQueue();
  let isDisposed = false;

  const followUpsOf = async (managerRow: string): Promise<string> => {
    try {
      const cards = await withinDeadline(
        deps.cards(managerRow),
        deps.timers,
        FOLLOW_UPS_WAIT_MS,
      );
      return cards === TIMED_OUT
        ? followUpsBlock({ unavailable: 'timed out' })
        : followUpsBlock({ cards: unstartedFollowUps(cards) });
    } catch (error) {
      return followUpsBlock({ unavailable: errorText(error) });
    }
  };

  const release = (workerRow: string, block: string): void => {
    const results = held.get(workerRow);
    if (results === undefined) {
      return;
    }
    held.delete(workerRow);
    deps.timers.clear(results.cap);
    releases
      .run(async () => {
        const suffix = `${block}\n\n${await followUpsOf(results.managerRow)}`;
        const last = results.ids.length - 1;
        results.ids.forEach((id, index) => {
          deps.mailbox.releaseMessage(id, index === last ? suffix : null);
        });
        log(
          `result released: ${results.ids.map((id) => `#${id}`).join(', ')} of ${workerRow}`,
        );
      })
      .catch((error: unknown) => {
        log(`result of ${workerRow} not released: ${errorText(error)}`);
      });
  };

  const capReached = (workerRow: string): void => {
    const seconds = RESULT_HOLD_CAP_MS / 1000;
    release(workerRow, stopBlock({ line: `not landed after ${seconds} s` }));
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
      const results = held.get(workerRow);
      if (results === undefined) {
        const cap = deps.timers.set(
          () => capReached(workerRow),
          RESULT_HOLD_CAP_MS,
        );
        held.set(workerRow, { managerRow, ids: [message.id], cap });
      } else {
        results.ids.push(message.id);
      }
      log(`result held for its stop: #${message.id} of ${workerRow}`);
      return true;
    },
    stopped(workerRow, block) {
      release(workerRow, block);
    },
    linksChanged() {
      const state = deps.state();
      for (const [workerRow, { managerRow }] of [...held]) {
        const isStillLinked =
          Object.hasOwn(state.workers, workerRow) &&
          state.workers[workerRow] === managerRow;
        if (isStillLinked) {
          continue;
        }
        const isManagerGone = !Object.hasOwn(state.managers, managerRow);
        const line = isManagerGone ? 'manager closed' : 'worker closed';
        release(workerRow, stopBlock({ line }));
      }
    },
    dispose() {
      isDisposed = true;
      for (const { cap } of held.values()) {
        deps.timers.clear(cap);
      }
      held.clear();
    },
  };
}
