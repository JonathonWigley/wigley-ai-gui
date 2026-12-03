import type { MessageNotice, UserMessage } from '../../../contracts/agent';
import type { PluginLog } from '../../../contracts/log';
import { errorText } from '../../../shared/error-text';
import { firstLine } from '../../../shared/first-line';
import type { HeldMessage } from '../contract';

// A held message's summary when it carries no notice: its text's first line,
// cut to this many code points.
export const HELD_SUMMARY_MAX = 60;

export interface DeliveryHoldsDeps {
  send(sessionId: string, message: UserMessage): Promise<void>;
  sendIntoTurn(sessionId: string, message: UserMessage): Promise<boolean>;
  startForReview(
    sessionId: string,
    message: UserMessage,
  ): Promise<{ taken: Promise<number | null> }>;
  // Takes out of chat's queue the messages other plugins sent the row that
  // wait there unsent, oldest first.
  takeQueued(sessionId: string): UserMessage[];
  oweNotice(sessionId: string, notice: MessageNotice): void;
  setHeld(sessionId: string, held: readonly HeldMessage[] | null): void;
  log: PluginLog;
}

// The hold a row's `hold` puts on what other plugins send it, behind chat's
// `send`, `sendIntoTurn` and `sendForReview` exports (`ChatMainExports.hold`).
export interface DeliveryHolds {
  hold(sessionId: string): void;
  release(sessionId: string): Promise<number | null>;
  send(sessionId: string, message: UserMessage): Promise<void>;
  sendIntoTurn(sessionId: string, message: UserMessage): Promise<boolean>;
  sendForReview(
    sessionId: string,
    message: UserMessage,
  ): Promise<number | null>;
  // Drops the row's waiting messages and ends its hold: each `send` is logged,
  // each `sendForReview` resolves null. `isOpen` false leaves `held` as it
  // is, for a row chat no longer holds.
  end(sessionId: string, isOpen: boolean): void;
  // `end` for every held row, leaving `held` as it is: chat is stopping.
  endAll(): void;
}

type Waiting =
  | { kind: 'send'; message: UserMessage }
  | {
      kind: 'review';
      message: UserMessage;
      taken: PromiseWithResolvers<number | null>;
    };

// A row's hold: its waiting messages, oldest first, and whether a release is
// delivering them, during which new messages join the end of the list.
interface Hold {
  waiting: Waiting[];
  isReleasing: boolean;
}

export function createDeliveryHolds(deps: DeliveryHoldsDeps): DeliveryHolds {
  const holds = new Map<string, Hold>();

  const publish = (sessionId: string, hold: Hold) =>
    deps.setHeld(sessionId, hold.waiting.map(heldMessageOf));

  // The row's hold when it is held and `message` is not the user's.
  const holdFor = (sessionId: string, message: UserMessage) =>
    message.byUser === true ? undefined : holds.get(sessionId);

  const wait = (sessionId: string, hold: Hold, item: Waiting) => {
    if (item.message.notice !== undefined) {
      deps.oweNotice(sessionId, item.message.notice);
    }
    hold.waiting.push(item);
    if (!hold.isReleasing) {
      publish(sessionId, hold);
    }
  };

  // Resolves once the message's call started, so the next starts after it.
  // Every kind starts as a review does, written into a running turn or else
  // sent, so a send and a review keep their order.
  const deliver = async (sessionId: string, item: Waiting) => {
    try {
      const { taken } = await deps.startForReview(sessionId, item.message);
      if (item.kind === 'review') {
        void taken.then(item.taken.resolve, () => item.taken.resolve(null));
      }
    } catch (error) {
      deps.log(`held message to ${sessionId} not sent: ${errorText(error)}`);
      if (item.kind === 'review') {
        item.taken.resolve(null);
      }
    }
  };

  const end = (sessionId: string, isOpen: boolean) => {
    const hold = holds.get(sessionId);
    if (hold === undefined) {
      return;
    }
    holds.delete(sessionId);
    for (const item of hold.waiting) {
      if (item.kind === 'send') {
        deps.log(
          `held message to ${sessionId} dropped: ${heldMessageOf(item).summary}`,
        );
      } else {
        item.taken.resolve(null);
      }
    }
    if (isOpen) {
      deps.setHeld(sessionId, null);
    }
  };

  return {
    hold(sessionId) {
      const current = holds.get(sessionId);
      if (current !== undefined) {
        // Held again mid-release: what is not yet delivered waits again.
        if (current.isReleasing) {
          current.isReleasing = false;
          publish(sessionId, current);
        }
        return;
      }
      const hold: Hold = {
        waiting: deps
          .takeQueued(sessionId)
          .map((message) => ({ kind: 'send', message })),
        isReleasing: false,
      };
      holds.set(sessionId, hold);
      publish(sessionId, hold);
    },
    async release(sessionId) {
      const hold = holds.get(sessionId);
      if (hold === undefined || hold.isReleasing) {
        return null;
      }
      hold.isReleasing = true;
      deps.setHeld(sessionId, null);
      const isReleasing = () =>
        holds.get(sessionId) === hold && hold.isReleasing;
      let delivered = 0;
      while (isReleasing() && hold.waiting.length > 0) {
        const item = hold.waiting.shift() as Waiting;
        await deliver(sessionId, item);
        delivered += 1;
      }
      if (isReleasing()) {
        holds.delete(sessionId);
      }
      return delivered;
    },
    async send(sessionId, message) {
      const hold = holdFor(sessionId, message);
      if (hold === undefined) {
        return deps.send(sessionId, message);
      }
      wait(sessionId, hold, { kind: 'send', message });
    },
    async sendIntoTurn(sessionId, message) {
      const hold = holdFor(sessionId, message);
      if (hold === undefined) {
        return deps.sendIntoTurn(sessionId, message);
      }
      if (message.notice !== undefined) {
        deps.oweNotice(sessionId, message.notice);
      }
      return false;
    },
    async sendForReview(sessionId, message) {
      const hold = holdFor(sessionId, message);
      if (hold === undefined) {
        const { taken } = await deps.startForReview(sessionId, message);
        return taken;
      }
      const taken = Promise.withResolvers<number | null>();
      wait(sessionId, hold, { kind: 'review', message, taken });
      return taken.promise;
    },
    end,
    endAll() {
      for (const sessionId of Array.from(holds.keys())) {
        end(sessionId, false);
      }
    },
  };
}

function heldMessageOf(item: Waiting): HeldMessage {
  return {
    summary:
      item.message.notice?.summary ??
      firstLine(item.message.text, HELD_SUMMARY_MAX),
  };
}
