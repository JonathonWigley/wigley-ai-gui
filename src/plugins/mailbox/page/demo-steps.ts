import type { Disposable } from '../../../contracts/disposable';
import type { PageServices } from '../../../contracts/plugin';
import { callEach } from '../../../shared/call-each';
import type { ChatPageExports } from '../../chat/contract';
import type { SessionsPageExports } from '../../sessions/contract';
import type {
  MailMessage,
  MailView,
  Receipt,
  ReceiptState,
  RowMail,
  Sender,
} from '../contract';

// `showSamples` draws a sample view in a row's Messages section until its
// dispose; `titleOf` a row's title while the side bar holds it, else null.
export interface MailboxDemoPageDeps {
  activate: SessionsPageExports['activate'];
  showHubForNow: ChatPageExports['showHubForNow'];
  showSamples(rowId: string, view: MailView): Disposable;
  titleOf(rowId: string): string | null;
  now(): number;
}

const SECTION_ID = 'mailbox.messages';
const MINUTE_MS = 60_000;

// The sample workers that are not demo sessions, by row id and title.
const CORE = { rowId: 'demo-mailbox-core', title: 'Mailbox Core' };
const BOARD = { rowId: 'demo-board-task', title: 'Board Task' };
const FORMS = { rowId: 'demo-forms-task', title: 'Forms Task' };

function agent(rowId: string, title: string): Sender {
  return { agent: { rowId, agentId: null, title } };
}

// A sample message with every field it leaves out empty.
function sampleMessage(
  fields: Pick<MailMessage, 'id' | 'at' | 'from' | 'kind' | 'subject'> &
    Partial<MailMessage>,
): MailMessage {
  return {
    to: [],
    toTitles: [],
    copies: [],
    body: fields.subject,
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

function sampleReceipt(
  message: MailMessage,
  rowId: string,
  state: ReceiptState,
  copy = false,
): Receipt {
  return {
    messageId: message.id,
    rowId,
    state,
    at: message.at,
    turn: state === 'delivered' ? 1 : null,
    copy,
    reason: null,
  };
}

// A manager's view over `managerId`, its worker `workerId` a demo session too:
// the worker's question from yesterday and a build event, held back; a
// worker-stopped event the manager replied to; a handoff between two workers,
// copied; the manager's answer to that question; then, not taken in, a
// blocker between two workers, copied, and the worker's new question.
function managerSamples(
  managerId: string,
  managerTitle: string,
  workerId: string,
  workerTitle: string,
  now: number,
): MailView {
  const minutesAgo = (minutes: number) => now - minutes * MINUTE_MS;
  const toManager = { to: [managerId], toTitles: [managerTitle] };
  const question = sampleMessage({
    id: 100,
    at: now - 20 * 60 * MINUTE_MS,
    from: agent(workerId, workerTitle),
    ...toManager,
    kind: 'question',
    subject: 'Is a returned receipt final for the hand-off?',
  });
  const build = sampleMessage({
    id: 101,
    at: minutesAgo(40),
    from: { app: 'builds' },
    ...toManager,
    kind: 'build-finished',
    subject: 'Build ended: Tiki Smash Dev #331 (0.12.0) — success',
    data: {
      kind: 'build-finished',
      stage: 'ended',
      backendId: 'teamcity',
      gameId: 'tiki-smash',
      setRunId: null,
      builds: [{ buildId: '331', result: 'success' }],
    },
  });
  const stopped = sampleMessage({
    id: 102,
    at: minutesAgo(12),
    from: { app: 'managers' },
    ...toManager,
    kind: 'worker-stopped',
    subject: `"${FORMS.title}" stopped: done`,
    data: {
      kind: 'worker-stopped',
      worker: {
        rowId: FORMS.rowId,
        title: FORMS.title,
        project: 'app',
        workflow: 'make',
        stage: 'review',
        replyLines: ['Task 07 is done and committed.'],
        hookLines: [],
      },
      needsManager: false,
      waitingOn: 'own-work',
    },
  });
  const handoff = sampleMessage({
    id: 103,
    at: minutesAgo(8),
    from: agent(CORE.rowId, CORE.title),
    to: [FORMS.rowId],
    toTitles: [FORMS.title],
    copies: [managerId],
    kind: 'handoff',
    subject: 'contract.ts is committed; EventData is in',
    body: 'contract.ts is committed; EventData is in.\n\nBuild the hand-off on `RowMail` from it.',
    refs: [{ type: 'file', value: 'src/plugins/mailbox/contract.ts' }],
  });
  const answer = sampleMessage({
    id: 104,
    at: minutesAgo(6),
    from: agent(managerId, managerTitle),
    to: [workerId],
    toTitles: [workerTitle],
    kind: 'answer',
    subject: "Use the delivered receipt's turn, release on anything else",
    replyTo: question.id,
  });
  const blocker = sampleMessage({
    id: 105,
    at: minutesAgo(3),
    from: agent(BOARD.rowId, BOARD.title),
    to: [CORE.rowId],
    toTitles: [CORE.title],
    copies: [managerId],
    kind: 'blocker',
    subject: "claims.json path collides with the board's",
  });
  const followUp = sampleMessage({
    id: 106,
    at: minutesAgo(1),
    from: agent(workerId, workerTitle),
    ...toManager,
    kind: 'question',
    subject: 'Does a returned message keep its place in the queue?',
  });
  const mail: RowMail[] = [
    {
      message: question,
      receipts: [sampleReceipt(question, managerId, 'delivered')],
    },
    { message: build, receipts: [sampleReceipt(build, managerId, 'recorded')] },
    {
      message: stopped,
      receipts: [sampleReceipt(stopped, managerId, 'delivered')],
    },
    {
      message: handoff,
      receipts: [
        sampleReceipt(handoff, FORMS.rowId, 'delivered'),
        sampleReceipt(handoff, managerId, 'recorded', true),
      ],
    },
    {
      message: answer,
      receipts: [sampleReceipt(answer, workerId, 'delivered')],
    },
    {
      message: blocker,
      receipts: [
        sampleReceipt(blocker, CORE.rowId, 'delivered'),
        sampleReceipt(blocker, managerId, 'queued', true),
      ],
    },
    {
      message: followUp,
      receipts: [sampleReceipt(followUp, managerId, 'queued')],
    },
  ];
  return {
    mail,
    held: null,
    replies: {
      [String(stopped.id)]: 'Forms Task is done; 07 moves to review next.',
    },
  };
}

// The page half of step `mailbox.traffic`, whose main half sends a question,
// its answer and a progress note between two demo sessions through a stage
// mailbox: the session hub, held shown with the Messages section expanded,
// over the asker's conversation, then over the answerer's section showing a
// manager's sample view. The samples and the hold end with the stage.
export function registerDemoSteps(
  services: PageServices,
  deps: MailboxDemoPageDeps,
): Disposable {
  return services.demoSteps.register({
    id: 'mailbox.traffic',
    section: 'sessions',
    order: 26,
    title: 'Messages',
    caption:
      "Every session's hub keeps its messages as a conversation, its own sends on the right; a manager's adds its workers' exchanges, copies included.",
    files: [
      'src/plugins/mailbox/page/start.ts',
      'src/plugins/mailbox/page/messages-section.ts',
      'src/plugins/mailbox/page/messages-model.ts',
      'src/plugins/mailbox/page/demo-steps.ts',
      'src/plugins/mailbox/layouts/default/layout.js',
      'src/plugins/mailbox/main/demo-steps.ts',
    ],
    async enter(context) {
      const { asker, answerer } = context.sessions;
      if (asker === undefined || answerer === undefined) {
        throw new Error('mailbox.traffic: no demo session');
      }
      const hub = deps.showHubForNow(SECTION_ID);
      const samples = deps.showSamples(
        answerer,
        managerSamples(
          answerer,
          deps.titleOf(answerer) ?? answerer,
          asker,
          deps.titleOf(asker) ?? asker,
          deps.now(),
        ),
      );
      return {
        beats: [
          { name: "a worker's messages", show: () => deps.activate(asker) },
          {
            name: "a manager's messages",
            show: () => deps.activate(answerer),
          },
        ],
        dispose() {
          callEach<Disposable>([samples, hub], (held) => held.dispose());
        },
      };
    },
  });
}
