import type {
  ChatMainExports,
  OutgoingMessage,
  PostedApproval,
} from '../../chat/contract';
import { approvalLine, type FormsMainExports } from '../../forms/contract';
import type { ManagersState } from '../contract';

const FORM_COMMAND = 'managers.forwardFormApproval';
const CHAT_COMMAND = 'managers.forwardChatApproval';

export interface ForwardApprovalDeps {
  // The real managers state; a demo link is not in it.
  state(): ManagersState;
  approvedActions: FormsMainExports['approvedActions'];
  userTyped: ChatMainExports['userTyped'];
  chat: Pick<ChatMainExports, 'send' | 'sendIntoTurn'>;
}

export interface FormSource {
  worker: string;
  roundId: string;
}

export interface ChatSource {
  worker: string;
  quote: string;
}

export interface ForwardRun<Arg> {
  arg: Arg;
  callerSessionId?: string;
}

// Each command posts into the caller manager's own worker, as the user's own message, an approval the user gave that
// manager: the actions approved in one of its forms, or the whole message the user typed in its chat that holds the
// quote. It refuses, posting nothing, when the source does not hold one, and rejects when the send fails.
export function forwardApproval(deps: ForwardApprovalDeps): {
  forwardFormApproval(run: ForwardRun<FormSource>): Promise<void>;
  forwardChatApproval(run: ForwardRun<ChatSource>): Promise<void>;
} {
  return {
    async forwardFormApproval(run) {
      const managerId = managerOf(deps.state(), FORM_COMMAND, run);
      const { worker, roundId } = run.arg;
      const actions = await deps.approvedActions(managerId, roundId);
      if (actions === null) {
        throw new Error(`${FORM_COMMAND}: no form ${roundId} of this manager`);
      }
      if (actions.length === 0) {
        throw new Error(
          `${FORM_COMMAND}: form ${roundId} holds no approval the user submitted`,
        );
      }
      await sendAsTheUser(
        deps.chat,
        worker,
        actions.map(approvalLine).join('\n'),
        actions.map((action) => ({
          roundId,
          action,
          text: approvalLine(action),
        })),
      );
    },
    async forwardChatApproval(run) {
      const managerId = managerOf(deps.state(), CHAT_COMMAND, run);
      const { worker } = run.arg;
      const quote = run.arg.quote.trim();
      if (quote === '') {
        throw new Error(`${CHAT_COMMAND}: no quote`);
      }
      const typed = deps
        .userTyped(managerId)
        .findLast((text) => text.includes(quote));
      if (typed === undefined) {
        throw new Error(
          `${CHAT_COMMAND}: no message the user typed in this manager holds that quote`,
        );
      }
      const escaped = typed.replace(/["\\]/g, '\\$&');
      const text = `The user wrote in their manager's chat: "${escaped}"`;
      await sendAsTheUser(deps.chat, worker, text, [
        { roundId: null, action: typed, text },
      ]);
    },
  };
}

// The caller's row, when it is the manager `run.arg.worker` is linked to in `state`.
function managerOf(
  state: ManagersState,
  command: string,
  run: ForwardRun<{ worker: string }>,
): string {
  const { callerSessionId } = run;
  if (callerSessionId === undefined) {
    throw new Error(`${command}: run it from a manager's session`);
  }
  if (state.workers[run.arg.worker] !== callerSessionId) {
    throw new Error(
      `${command}: ${run.arg.worker} is not a worker of this manager`,
    );
  }
  return callerSessionId;
}

async function sendAsTheUser(
  chat: ForwardApprovalDeps['chat'],
  worker: string,
  text: string,
  approvals: readonly PostedApproval[],
): Promise<void> {
  const message: OutgoingMessage = {
    text,
    images: [],
    byUser: true,
    approvals,
  };
  if (!(await chat.sendIntoTurn(worker, message))) {
    await chat.send(worker, message);
  }
}
