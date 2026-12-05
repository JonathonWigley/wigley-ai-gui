import type { Disposable } from '../../../contracts/disposable';
import type { MainServices } from '../../../contracts/plugin';
import type { SendRequest, Sender } from '../contract';
import type { MailboxService } from './mailbox-service';

// `holdStage` holds a mailbox over memory for the stage's rows until its
// dispose: sends naming them and their views go to it meanwhile.
export interface MailboxDemoMainDeps {
  holdStage(rowIds: readonly string[]): MailboxService & Disposable;
}

// The demo sessions, launched in this order.
const ASKER = 'Mailbox Asker';
const ANSWERER = 'Mailbox Answerer';

function agentOf(stage: MailboxService, rowId: string): Sender {
  return { agent: { rowId, agentId: null, title: stage.titleOf(rowId) } };
}

function agentRequest(
  fields: Pick<SendRequest, 'from' | 'to' | 'kind' | 'body'> &
    Partial<SendRequest>,
): SendRequest {
  return {
    refs: [],
    important: false,
    replyTo: null,
    forwardOf: null,
    answerBy: null,
    onNoAnswer: null,
    key: null,
    data: null,
    ...fields,
  };
}

// Sends `request` through the stage, throwing its refusal.
async function sendOrThrow(
  stage: MailboxService,
  request: SendRequest,
): Promise<number> {
  const result = await stage.send(request);
  if (!result.ok) {
    throw new Error(`mailbox demo send refused: ${result.refusal}`);
  }
  return result.id;
}

// The main half of step `mailbox.traffic`: launches two demo sessions and,
// through a stage mailbox held for the step's length, sends the asker's
// question to the answerer, the answer to it and the asker's progress note.
export function registerDemoSteps(
  services: MainServices,
  deps: MailboxDemoMainDeps,
): Disposable {
  return services.demoSteps.register({
    id: 'mailbox.traffic',
    async enter(context) {
      const asker = await context.launchSession(ASKER);
      const answerer = await context.launchSession(ANSWERER);
      const stage = deps.holdStage([asker, answerer]);
      try {
        const questionId = await sendOrThrow(
          stage,
          agentRequest({
            from: agentOf(stage, asker),
            to: [answerer],
            kind: 'question',
            body: 'Which branch does the form fix go on?\nI am ready to commit it.',
          }),
        );
        await sendOrThrow(
          stage,
          agentRequest({
            from: agentOf(stage, answerer),
            to: [asker],
            kind: 'answer',
            body: 'Commit it on main.\nThe game branch takes it at the next merge.',
            replyTo: questionId,
          }),
        );
        await sendOrThrow(
          stage,
          agentRequest({
            from: agentOf(stage, asker),
            to: [answerer],
            kind: 'progress',
            body: 'Committed the form fix on main; running its tests.',
          }),
        );
        return {
          sessions: { asker, answerer },
          dispose: () => stage.dispose(),
        };
      } catch (error) {
        stage.dispose();
        throw error;
      }
    },
  });
}
