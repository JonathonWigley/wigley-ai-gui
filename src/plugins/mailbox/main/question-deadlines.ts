import type { MailMessage } from '../contract';

// An agent's question with `answerBy` that no answer replied to yet: `due` in
// epoch milliseconds; `to` the asker's row, then the question's copies (the
// manager of two workers), whom `question-unanswered` goes to.
export interface QuestionDeadline {
  questionId: number;
  due: number;
  to: readonly string[];
  onNoAnswer: string | null;
}

function closedQuestionIds(messages: readonly MailMessage[]): Set<number> {
  const closed = new Set<number>();
  for (const message of messages) {
    if (message.kind === 'answer' && message.replyTo !== null) {
      closed.add(message.replyTo);
    }
    if (message.data?.kind === 'question-unanswered') {
      closed.add(message.data.questionId);
    }
  }
  return closed;
}

// The deadlines of every open question, in `messages` order: one with no
// `answer` replying to it and no `question-unanswered` event naming it yet.
export function openDeadlines(
  messages: readonly MailMessage[],
): readonly QuestionDeadline[] {
  const closed = closedQuestionIds(messages);
  const deadlines: QuestionDeadline[] = [];
  for (const message of messages) {
    if (!('agent' in message.from)) {
      continue;
    }
    const isOpenQuestion =
      message.kind === 'question' &&
      message.answerBy !== null &&
      !closed.has(message.id);
    if (isOpenQuestion) {
      deadlines.push({
        questionId: message.id,
        due: message.at + message.answerBy * 60_000,
        to: [message.from.agent.rowId, ...message.copies],
        onNoAnswer: message.onNoAnswer,
      });
    }
  }
  return deadlines;
}
