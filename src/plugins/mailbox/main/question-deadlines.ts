import { type MailMessage, senderRowOf } from '../contract';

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
    const answered = message.kind === 'answer' ? message.replyTo : null;
    if (answered !== null) {
      closed.add(answered);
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
    const asker = senderRowOf(message);
    if (asker === null) {
      continue;
    }
    const { answerBy } = message;
    const hasDeadline = message.kind === 'question' && answerBy !== null;
    const isOpen = !closed.has(message.id);
    if (hasDeadline && isOpen) {
      deadlines.push({
        questionId: message.id,
        due: message.at + answerBy * 60_000,
        to: [asker, ...message.copies],
        onNoAnswer: message.onNoAnswer,
      });
    }
  }
  return deadlines;
}
