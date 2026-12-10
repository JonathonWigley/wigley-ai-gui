import type { Disposable } from '../../../contracts/disposable';
import type { MainServices } from '../../../contracts/plugin';
import { FAKE_LIMIT_TEXT } from '../../../shared/fake-agent-harness';
import type { SendRequest, Sender } from '../contract';
import type { MailboxService } from './mailbox-service';

// `holdStage` holds a mailbox over memory for the stage's rows until its
// dispose: sends naming them and their views go to it meanwhile.
export interface MailboxDemoMainDeps {
  holdStage(rowIds: readonly string[]): MailboxService & Disposable;
}

// The demo sessions, launched in this order; each first message is its title.
const ASKER = 'Mailbox Asker';
const ANSWERER = 'Mailbox Answerer';
const LIMITED = FAKE_LIMIT_TEXT;
// How long the sessions may take to show their titles, and how often the step
// looks again.
const TITLES_TIMEOUT_MS = 4_000;
const TITLES_POLL_MS = 20;

// Resolves once the stage names each row by its title, which every send
// records; throws past TITLES_TIMEOUT_MS.
async function waitForTitles(
  services: Pick<MainServices, 'clock' | 'timers'>,
  stage: MailboxService,
  titles: ReadonlyMap<string, string>,
): Promise<void> {
  const deadline = services.clock.now() + TITLES_TIMEOUT_MS;
  const isTitled = () =>
    [...titles].every(([rowId, title]) => stage.titleOf(rowId) === title);
  while (!isTitled()) {
    if (services.clock.now() > deadline) {
      throw new Error('mailbox demo sessions never showed their titles');
    }
    await new Promise<void>((resolve) => {
      services.timers.set(resolve, TITLES_POLL_MS);
    });
  }
}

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

// The main half of step `mailbox.traffic`: launches three demo sessions and,
// through a stage mailbox held for the step's length, sends the asker's
// question to the answerer, the answer to it, the asker's progress note, and a
// note that waits on the session at its limit.
export function registerDemoSteps(
  services: MainServices,
  deps: MailboxDemoMainDeps,
): Disposable {
  return services.demoSteps.register({
    id: 'mailbox.traffic',
    async enter(context) {
      const asker = await context.launchSession(ASKER);
      const answerer = await context.launchSession(ANSWERER);
      const limited = await context.launchSession(LIMITED);
      const stage = deps.holdStage([asker, answerer, limited]);
      try {
        await waitForTitles(
          services,
          stage,
          new Map([
            [asker, ASKER],
            [answerer, ANSWERER],
            [limited, LIMITED],
          ]),
        );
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
        await sendOrThrow(
          stage,
          agentRequest({
            from: agentOf(stage, asker),
            to: [limited],
            kind: 'note',
            body: 'The form fix is on main; pull before the next build.',
          }),
        );
        return {
          sessions: { asker, answerer, limited },
          dispose: () => stage.dispose(),
        };
      } catch (error) {
        stage.dispose();
        throw error;
      }
    },
  });
}
