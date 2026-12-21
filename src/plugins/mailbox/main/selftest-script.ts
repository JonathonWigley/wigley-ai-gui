import type { ChatEntry } from '../../../contracts/agent';
import type { Clock, Timers } from '../../../contracts/ambient';
import type { Files } from '../../../contracts/files';
import type { Paths } from '../../../contracts/paths';
import type { SelfTestScript } from '../../../contracts/plugin';
import { FAKE_LIMIT_TEXT } from '../../../shared/fake-agent-harness';
import type { ChatMainExports, ChatSessionInfo } from '../../chat/contract';
import type { SessionsMainExports } from '../../sessions/contract';
import { FINAL_RECEIPT_STATES, type Receipt } from '../contract';
import type { MailboxService } from './mailbox-service';
import { sendAsAgent } from './mailbox-tools';

// The self-test's project folders, one session each, made under the
// self-test's home. Each folder's name is its row's side bar label.
const ASKER_FOLDER = 'mailbox-selftest-asker';
const ANSWERER_FOLDER = 'mailbox-selftest-answerer';
// The first messages, and so each row's title.
const ASKER_TITLE = 'mailbox self-test asker';
const ANSWERER_TITLE = 'mailbox self-test answerer';
const QUESTION_BODY = 'Is clone 3 free for the build?';
const ANSWER_BODY = 'Yes, take it.';
const HELD_BODY = 'This one waits for the limit.';

// How long the whole exchange may take, inside the self-test runner's 5 s
// result wait, and how often a wait looks again.
const EXCHANGE_TIMEOUT_MS = 4_000;
const WAIT_POLL_MS = 20;
// How long the blocked answerer is watched for a message sent again.
const BLOCKED_WATCH_MS = 300;

export interface MailboxSelfTestDeps {
  homeDir: string;
  files: Pick<Files, 'makeFolder' | 'realPath'>;
  paths: Paths;
  clock: Clock;
  timers: Timers;
  chat: Pick<ChatMainExports, 'launch' | 'closeSessionsIn'>;
  sessions: Pick<SessionsMainExports, 'activate'>;
  mailbox(rowId: string): Promise<MailboxService>;
  project(rowId: string): string | null;
  chatState(
    rowId: string,
  ): Pick<ChatSessionInfo, 'activity' | 'running' | 'blocked'> | undefined;
  entries(rowId: string): readonly ChatEntry[];
}

// What the exchange reached: each null or false where it stopped.
export interface MailboxSelfTestResult {
  questionId: number | null;
  envelopeShown: boolean;
  questionReceipt: Receipt | null;
  answerReceipt: Receipt | null;
  // The answerer's turn on `FAKE_LIMIT_TEXT` was refused and blocked its row.
  limitBlocked: boolean;
  // How many user messages the blocked answerer's chat gained after that turn.
  sentWhileBlocked: number;
  heldReceipt: Receipt | null;
}

const NOTHING_REACHED: MailboxSelfTestResult = {
  questionId: null,
  envelopeShown: false,
  questionReceipt: null,
  answerReceipt: null,
  limitBlocked: false,
  sentWhileBlocked: 0,
  heldReceipt: null,
};

// The row's first final receipt for message `id`, null while it has none.
function finalReceiptOf(
  service: MailboxService,
  rowId: string,
  id: number,
): Receipt | null {
  const mail = service
    .messagesOf(rowId, Number.POSITIVE_INFINITY)
    .find(({ message }) => message.id === id);
  return (
    mail?.receipts.find(
      (receipt) =>
        receipt.rowId === rowId &&
        !receipt.copy &&
        FINAL_RECEIPT_STATES.includes(receipt.state),
    ) ?? null
  );
}

function isDeliveredInTurn(receipt: Receipt | null): boolean {
  return receipt?.state === 'delivered' && receipt.turn !== null;
}

// One question and its answer between two launched sessions, sent as
// `send_message` sends, then a question whose turn the fake harness refuses at
// its limit and one more, which waits on the blocked answerer.
export function mailboxSelfTestScript(
  deps: MailboxSelfTestDeps,
): SelfTestScript {
  const { files, paths, clock, timers, chat } = deps;

  // Asks `holds` every WAIT_POLL_MS until it is true or `deadline` passed.
  const waitFor = async (
    holds: () => boolean,
    deadline: number,
  ): Promise<boolean> => {
    while (!holds()) {
      if (clock.now() > deadline) {
        return false;
      }
      await new Promise<void>((resolve) => {
        timers.set(resolve, WAIT_POLL_MS);
      });
    }
    return true;
  };

  const isIdle = (rowId: string): boolean => {
    const info = deps.chatState(rowId);
    return info?.running === true && info.activity === 'idle';
  };

  const hasEnvelope = (rowId: string, id: number): boolean =>
    deps
      .entries(rowId)
      .some(
        (entry) =>
          entry.kind === 'user' &&
          entry.text.includes(`[#${id} question from "${ASKER_TITLE}"`) &&
          entry.text.includes(QUESTION_BODY),
      );

  const userMessageCount = (rowId: string): number =>
    deps.entries(rowId).filter((entry) => entry.kind === 'user').length;

  const ask = async (
    service: MailboxService,
    askerId: string,
    body: string,
  ): Promise<number> => {
    const asked = await sendAsAgent(
      service,
      deps.project,
      { rowId: askerId, agentId: null, title: ASKER_TITLE },
      {
        to: [ANSWERER_TITLE],
        kind: 'question',
        body,
        important: false,
        refs: [],
        replyTo: null,
        forwardOf: null,
        answerBy: null,
        onNoAnswer: null,
        key: null,
      },
    );
    if (!asked.ok) {
      throw new Error(`the question was refused: ${asked.refusal}`);
    }
    return asked.id;
  };

  const askAtLimit = async (
    service: MailboxService,
    askerId: string,
    answererId: string,
    deadline: number,
  ): Promise<
    Pick<
      MailboxSelfTestResult,
      'limitBlocked' | 'sentWhileBlocked' | 'heldReceipt'
    >
  > => {
    await waitFor(() => isIdle(answererId), deadline);
    await ask(service, askerId, FAKE_LIMIT_TEXT);
    const limitBlocked = await waitFor(
      () => (deps.chatState(answererId)?.blocked ?? null) !== null,
      deadline,
    );
    const countAtBlock = userMessageCount(answererId);
    const heldId = await ask(service, askerId, HELD_BODY);
    await new Promise<void>((resolve) => {
      timers.set(resolve, BLOCKED_WATCH_MS);
    });
    return {
      limitBlocked,
      sentWhileBlocked: userMessageCount(answererId) - countAtBlock,
      heldReceipt: finalReceiptOf(service, answererId, heldId),
    };
  };

  const exchange = async (
    askerId: string,
    answererId: string,
  ): Promise<MailboxSelfTestResult> => {
    const deadline = clock.now() + EXCHANGE_TIMEOUT_MS;
    const service = await deps.mailbox(askerId);
    const isReady = await waitFor(
      () =>
        service.titleOf(askerId) === ASKER_TITLE &&
        service.titleOf(answererId) === ANSWERER_TITLE &&
        isIdle(answererId),
      deadline,
    );
    if (!isReady) {
      return NOTHING_REACHED;
    }
    const questionId = await ask(service, askerId, QUESTION_BODY);
    const envelopeShown = await waitFor(
      () => hasEnvelope(answererId, questionId),
      deadline,
    );
    await waitFor(
      () => finalReceiptOf(service, answererId, questionId) !== null,
      deadline,
    );
    const questionReceipt = finalReceiptOf(service, answererId, questionId);
    const answered = await sendAsAgent(
      service,
      deps.project,
      { rowId: answererId, agentId: null, title: ANSWERER_TITLE },
      {
        to: [askerId],
        kind: 'answer',
        body: ANSWER_BODY,
        important: false,
        refs: [],
        replyTo: questionId,
        forwardOf: null,
        answerBy: null,
        onNoAnswer: null,
        key: null,
      },
    );
    if (!answered.ok) {
      throw new Error(`the answer was refused: ${answered.refusal}`);
    }
    await waitFor(
      () => finalReceiptOf(service, askerId, answered.id) !== null,
      deadline,
    );
    return {
      questionId,
      envelopeShown,
      questionReceipt,
      answerReceipt: finalReceiptOf(service, askerId, answered.id),
      ...(await askAtLimit(service, askerId, answererId, deadline)),
    };
  };

  return {
    pageBinds: [],
    settings: {},
    scrollsItself: ['.mailbox-block-line'],
    open() {
      const result = (async () => {
        const home = await files.realPath(deps.homeDir);
        const askerDir = paths.join(home, ASKER_FOLDER);
        const answererDir = paths.join(home, ANSWERER_FOLDER);
        await files.makeFolder(askerDir);
        await files.makeFolder(answererDir);
        await chat.closeSessionsIn(askerDir);
        await chat.closeSessionsIn(answererDir);
        const askerId = await chat.launch({
          projectDir: askerDir,
          profile: 'work',
          message: { text: ASKER_TITLE, images: [] },
        });
        const answererId = await chat.launch({
          projectDir: answererDir,
          profile: 'work',
          message: { text: ANSWERER_TITLE, images: [] },
        });
        deps.sessions.activate(answererId);
        return exchange(askerId, answererId);
      })();
      return {
        shownLine: `[chat] Chat tab shown in ${ANSWERER_FOLDER}`,
        result,
      };
    },
    groups: [],
    problems(result) {
      const reached = result as MailboxSelfTestResult;
      const problems: string[] = [];
      if (reached.questionId === null) {
        return ['the sessions never stood titled with the answerer idle'];
      }
      if (!reached.envelopeShown) {
        problems.push(
          `the answerer's chat never showed #${reached.questionId} under its envelope line`,
        );
      }
      if (!isDeliveredInTurn(reached.questionReceipt)) {
        problems.push(
          `the question's receipt was ${reached.questionReceipt?.state ?? 'never final'}, not delivered in a turn`,
        );
      }
      if (reached.answerReceipt?.state !== 'delivered') {
        problems.push(
          `the answer's receipt was ${reached.answerReceipt?.state ?? 'never final'}, not delivered`,
        );
      }
      if (!reached.limitBlocked) {
        problems.push(
          'the turn refused at its limit never blocked the answerer',
        );
      }
      if (reached.sentWhileBlocked > 0 || reached.heldReceipt !== null) {
        problems.push(
          `the blocked answerer was sent ${reached.sentWhileBlocked} messages, and its waiting one's receipt was ${reached.heldReceipt?.state ?? 'not final'}`,
        );
      }
      return problems;
    },
  };
}
