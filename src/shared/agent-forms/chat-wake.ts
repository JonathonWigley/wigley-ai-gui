import type { UserMessage } from '../../contracts/agent';
import type {
  AgentFormPostedApproval,
  AgentFormWake,
} from '../../contracts/agent-forms';
import type { PluginLog } from '../../contracts/log';
import { errorText } from '../error-text';

export type ChatFormWakeMessage = UserMessage & {
  approvals?: readonly AgentFormPostedApproval[];
};

// The parts of chat's main exports the wake uses, restated: shared code
// imports no plugin.
export interface ChatFormWakeTarget {
  // Null for a session chat does not own.
  profileOf(sessionId: string): string | null;
  sendIntoTurn(
    sessionId: string,
    message: ChatFormWakeMessage,
  ): Promise<boolean>;
  // The turn that took the message in; null when none did.
  sendForReview(
    sessionId: string,
    message: ChatFormWakeMessage,
  ): Promise<number | null>;
}

function wakeMessage(
  text: string,
  approvals: readonly AgentFormPostedApproval[] = [],
): ChatFormWakeMessage {
  return {
    text,
    images: [],
    byUser: true,
    ...(approvals.length === 0 ? {} : { approvals }),
  };
}

// Wakes a session chat owns, and no other: sends each message to it as a
// user message marked `byUser`, since it carries the user's answers. A send
// that rejects is logged. A wake goes into the running turn, or starts a turn
// when none runs, and reports whether a turn took it in. A message sent
// before the answers goes into the running turn, so the agent takes it in
// with them.
export function createChatFormWake(
  chat: ChatFormWakeTarget,
  log: PluginLog,
): AgentFormWake {
  const canWake = (sessionId: string) => chat.profileOf(sessionId) !== null;
  return {
    canWake,
    formFinishedUnheard: async (sessionId, text, approvals) => {
      if (!canWake(sessionId)) {
        return false;
      }
      try {
        const turn = await chat.sendForReview(
          sessionId,
          wakeMessage(text, approvals),
        );
        return turn !== null;
      } catch (error) {
        log(`form wake not sent to ${sessionId}: ${errorText(error)}`);
        return false;
      }
    },
    sendBeforeAnswers: async (sessionId, text, approvals) => {
      if (!canWake(sessionId)) {
        return false;
      }
      try {
        return await chat.sendIntoTurn(sessionId, wakeMessage(text, approvals));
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
