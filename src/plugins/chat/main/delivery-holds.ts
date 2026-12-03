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

export function createDeliveryHolds(deps: DeliveryHoldsDeps): DeliveryHolds {
  // Row id → its waiting messages, oldest first, while the row is held.
  const holds = new Map<string, Waiting[]>();

  const publish = (sessionId: string, waiting: readonly Waiting[]) =>
    deps.setHeld(sessionId, waiting.map(heldMessageOf));

  // The row's waiting list when it is held and `message` is not the user's.
  const holdFor = (sessionId: string, message: UserMessage) =>
    message.byUser === true ? undefined : holds.get(sessionId);

  const wait = (sessionId: string, waiting: Waiting[], item: Waiting) => {
    if (item.message.notice !== undefined) {
      deps.oweNotice(sessionId, item.message.notice);
    }
    waiting.push(item);
    publish(sessionId, waiting);
  };

  // Resolves once the message's call started, so the next starts after it.
  const deliver = async (sessionId: string, item: Waiting) => {
    if (item.kind === 'send') {
      try {
        await deps.send(sessionId, item.message);
      } catch (error) {
        deps.log(`held message to ${sessionId} not sent: ${errorText(error)}`);
      }
      return;
    }
    try {
      const { taken } = await deps.startForReview(sessionId, item.message);
      void taken.then(item.taken.resolve, item.taken.reject);
    } catch (error) {
      item.taken.reject(error);
    }
  };

  const end = (sessionId: string, isOpen: boolean) => {
    const waiting = holds.get(sessionId);
    if (waiting === undefined) {
      return;
    }
    holds.delete(sessionId);
    for (const item of waiting) {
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
      if (holds.has(sessionId)) {
        return;
      }
      const waiting: Waiting[] = [];
      holds.set(sessionId, waiting);
      publish(sessionId, waiting);
    },
    async release(sessionId) {
      const waiting = holds.get(sessionId);
      if (waiting === undefined) {
        return null;
      }
      holds.delete(sessionId);
      deps.setHeld(sessionId, null);
      for (const item of waiting) {
        await deliver(sessionId, item);
      }
      return waiting.length;
    },
    async send(sessionId, message) {
      const waiting = holdFor(sessionId, message);
      if (waiting === undefined) {
        return deps.send(sessionId, message);
      }
      wait(sessionId, waiting, { kind: 'send', message });
    },
    async sendIntoTurn(sessionId, message) {
      const waiting = holdFor(sessionId, message);
      if (waiting === undefined) {
        return deps.sendIntoTurn(sessionId, message);
      }
      if (message.notice !== undefined) {
        deps.oweNotice(sessionId, message.notice);
      }
      return false;
    },
    async sendForReview(sessionId, message) {
      const waiting = holdFor(sessionId, message);
      if (waiting === undefined) {
        const { taken } = await deps.startForReview(sessionId, message);
        return taken;
      }
      const taken = Promise.withResolvers<number | null>();
      wait(sessionId, waiting, { kind: 'review', message, taken });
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
