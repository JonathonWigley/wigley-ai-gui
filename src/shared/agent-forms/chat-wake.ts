import type { UserMessage } from '../../contracts/agent';
import type { AgentFormWake } from '../../contracts/agent-forms';
import type { PluginLog } from '../../contracts/log';
import { errorText } from '../error-text';

// The parts of chat's main exports the wake uses, restated: shared code
// imports no plugin.
export interface ChatFormWakeTarget {
  // Null for a session chat does not own.
  profileOf(sessionId: string): string | null;
  sendIntoTurn(sessionId: string, message: UserMessage): Promise<boolean>;
  // The turn that took the message in; null when none did.
  sendForReview(
    sessionId: string,
    message: UserMessage,
  ): Promise<number | null>;
}

// Wakes a session chat owns, and no other. Sends each message as a user
// message to such a session, marked `byUser` since it carries the user's
// answers; any other session gets nothing. A send that rejects is logged. A
// wake goes into the running turn, or starts a turn when none runs, and
// reports whether a turn took it in. A message sent before the answers goes
// into the running turn, so the agent takes it in with them.
export function createChatFormWake(
  chat: ChatFormWakeTarget,
  log: PluginLog,
): AgentFormWake {
  const canWake = (sessionId: string) => chat.profileOf(sessionId) !== null;
  return {
    canWake,
    formFinishedUnheard: async (sessionId, text) => {
      if (!canWake(sessionId)) {
        return false;
      }
      try {
        const turn = await chat.sendForReview(sessionId, {
          text,
          images: [],
          byUser: true,
        });
        return turn !== null;
      } catch (error) {
        log(`form wake not sent to ${sessionId}: ${errorText(error)}`);
        return false;
      }
    },
    sendBeforeAnswers: async (sessionId, text) => {
      if (!canWake(sessionId)) {
        return false;
      }
      try {
        return await chat.sendIntoTurn(sessionId, {
          text,
          images: [],
          byUser: true,
        });
      } catch (error) {
        log(`form message not sent to ${sessionId}: ${errorText(error)}`);
        return false;
      }
    },
  };
}

// A wake that tells no one, for the layout previews and tests.
export const NO_FORM_WAKE: AgentFormWake = {
  canWake: () => false,
  formFinishedUnheard: () => Promise.resolve(false),
  sendBeforeAnswers: () => Promise.resolve(false),
};
