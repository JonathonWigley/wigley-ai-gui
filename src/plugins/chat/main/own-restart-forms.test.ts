import { afterEach, describe, expect, it, vi } from 'vitest';
import { coreAgentHarnessesSlot } from '../../../contracts/core-state';
import type {
  DependencyKey,
  MainPart,
  PluginManifest,
} from '../../../contracts/plugin';
import { harnessRegistryOf } from '../../../shared/agent-harness-registry.test-support';
import {
  createFakeAgentHarness,
  FAKE_HARNESS_ID,
  FAKE_MICROTASK_TIMERS,
  type FakeAgentHarness,
  type FakeAgentProcessRecord,
  sendTexts,
} from '../../../shared/fake-agent-harness';
import { createFakeSessionHost } from '../../../shared/fake-session-host';
import { createMemoryFiles } from '../../../shared/memory-files';
import { posixPaths } from '../../../shared/paths/posix-paths';
import {
  type MainPartHarness,
  type MainPartHarnessOptions,
  startMainPart,
} from '../../../shared/plugin-part-harness.test-support';
import { createRegistrations } from '../../../shared/registrations';
import { createSlotStore } from '../../../shared/state/slot-store';
import { fakeMailbox } from '../../agent-form-fakes.test-support';
import {
  COLLECT_AUDIO_PICKER_TOOL,
  OPEN_AUDIO_PICKER_TOOL,
} from '../../audio-picker/contract';
import {
  samplePickerArgs,
  sampleSoundsDir,
} from '../../audio-picker/main/fixtures';
import { audioPickerMainPart } from '../../audio-picker/main/start';
import {
  approvalLine,
  type FormBody,
  formsHeldSlot,
  type FormsMainExports,
  SAVED_ROUNDS_FOLDER,
} from '../../forms/contract';
import { formsMainPart } from '../../forms/main/start';
import { forwardApproval } from '../../managers/main/forward-approval';
import { SAMPLE_PRIMER_ARGS } from '../../primer/main/fixtures';
import { parsePrimer, readPrimerBody } from '../../primer/main/primer';
import { primerMainPart } from '../../primer/main/start';
import {
  type ConnectedSession,
  type SessionsMainExports,
  sessionsMainKey,
  type ToolResult,
} from '../../sessions/contract';
import { sessionsMainPart } from '../../sessions/main/start';
import {
  type ChatMainExports,
  chatMainKey,
  chatSessionSlot,
  type SwapOutcome,
  type WaitOutcome,
} from '../contract';
import { chatMainPart } from './start';

const HOME_DIR = '/home/user';
const PROJECT_DIR = '/work/app';
const GO_ON = 'go on';

const QUESTION = {
  title: 'Name',
  summary: 'Which name the file takes.',
  context: 'Two names fit.',
  choices: ['notes.md', 'log.md'],
  recommend: 1,
  rationale: 'It says what the file holds.',
  research: {
    findings: [],
    searches: ['file naming'],
    forked: 'No decision names the file.',
  },
};
const FORM_ARGS = {
  heading: 'Pick a name',
  overview: 'The file needs a name.',
  questions: [QUESTION, { ...QUESTION, title: 'Folder' }],
};
const APPROVED_ACTION = 'push main';
const APPROVAL_ARGS = {
  ...FORM_ARGS,
  questions: [
    { ...QUESTION, approves: [{ choice: 1, action: APPROVED_ACTION }] },
  ],
};

const answer = (index: number, choice: number, notes = '') => ({
  index,
  choice,
  not_applicable: false,
  notes,
  dont_ask: false,
  dont_ask_reason: '',
});
const bodyOf = (
  note: string,
  ...answers: ReturnType<typeof answer>[]
): FormBody => ({ note, answers, finding_answers: [] });

const ANSWERS = bodyOf(
  'Keep both short.',
  answer(1, 2, 'No dates'),
  answer(2, 1),
);
const FIRST_ANSWERS = bodyOf(
  'First pass.',
  answer(1, 2, 'No dates'),
  answer(2, 0),
);
const RETURNED_ANSWERS = bodyOf('Second pass.', answer(1, 1, 'The root'));
const REJOINED_ANSWERS = bodyOf(
  'Second pass.',
  answer(1, 2, 'No dates'),
  answer(2, 1, 'The root'),
);

const REVIEW_RESEARCH = {
  searches: ['file naming'],
  findings: [],
  outcome: 'no_hits',
};
const reviewed = (index: number, fields: object = {}) => ({
  kind: 'question',
  index,
  research: REVIEW_RESEARCH,
  ...fields,
});
const SEND_BACK_NOTE = 'Ask about the folder first.';

const carriedTextOf = (rowId: string) =>
  `[carry-over v1 row ${rowId}]\nhalfway there\n[end of the carried text]`;

interface PartExports {
  sessions: SessionsMainExports;
  chat: ChatMainExports;
}

interface App extends PartExports {
  harness: Pick<
    MainPartHarness<PluginManifest>,
    'files' | 'invoke' | 'sent' | 'state' | 'stop'
  >;
  fake: FakeAgentHarness;
  outcomes: { rowId: string; outcome: SwapOutcome }[];
  restartAtNextMessage(rowId: string): void;
  atNextStart(act: () => void): void;
}

interface FormsApp extends App {
  forms: FormsMainExports;
}

interface Relay {
  connection: ConnectedSession;
  abort: AbortController;
}

interface Row {
  id: string;
  relay: Relay;
}

interface ShownForm {
  formId: string;
  sessionId: string;
  draft: FormBody | null;
  form: {
    items: Record<string, readonly { title: string }[] | undefined>;
  };
}

const openApps: App[] = [];

afterEach(async () => {
  for (const app of openApps.splice(0)) {
    await app.harness.stop();
  }
});

async function flush(turns = 5) {
  for (let turn = 0; turn < turns; turn++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

const until = <T>(check: () => T | Promise<T>) =>
  vi.waitFor(check, { interval: 1 });

function withExportsRead<M extends PluginManifest>(
  part: MainPart<M>,
  read: (exports: PartExports) => void,
): MainPart<M> {
  return {
    manifest: part.manifest,
    start(api) {
      const dependency = api.dependency as unknown as <E>(
        key: DependencyKey<E, 'main'>,
      ) => E;
      read({
        sessions: dependency(sessionsMainKey),
        chat: dependency(chatMainKey),
      });
      return part.start(api);
    },
  };
}

function addRestartGate(chat: ChatMainExports) {
  const outcomes: App['outcomes'] = [];
  const armed = new Set<string>();

  async function swapRow(rowId: string): Promise<WaitOutcome> {
    const outcome = await chat.swapConversation(rowId, {
      build: () =>
        Promise.resolve({
          text: carriedTextOf(rowId),
          path: `/carry/${rowId}.md`,
          approvals: [],
        }),
      reason: 'the context is large',
      beforeTokens: () => 180_000,
      goOnText: GO_ON,
    });
    outcomes.push({ rowId, outcome });
    const isDelivered = outcome === 'swapped' || outcome === 'undone';
    return { action: isDelivered ? 'taken' : 'send' };
  }

  chat.addSendGate(
    ({ sessionId }) =>
      armed.delete(sessionId)
        ? { action: 'wait', run: () => swapRow(sessionId) }
        : null,
    { first: true },
  );
  return { outcomes, arm: (rowId: string) => armed.add(rowId) };
}

function startApp<M extends PluginManifest>(
  part: MainPart<M>,
  options: Pick<
    MainPartHarnessOptions<M>,
    'dependencies' | 'parts' | 'settings'
  >,
): App {
  const clock = { now: () => 1000 };
  const fake = createFakeAgentHarness(
    clock,
    createMemoryFiles(),
    FAKE_MICROTASK_TIMERS,
  );
  fake.useClaudeTurnOrder();
  let afterStart: (() => void) | null = null;
  const agentHarness: FakeAgentHarness = {
    ...fake,
    start(request, events) {
      const process = fake.start(request, events);
      const act = afterStart;
      afterStart = null;
      act?.();
      return process;
    },
  };
  const state = createSlotStore(() => undefined);
  state
    .publish(coreAgentHarnessesSlot)
    .set(agentHarness.id, agentHarness.info());

  let exports: PartExports | null = null;
  const harness = startMainPart(
    withExportsRead(part, (read) => {
      exports = read;
    }),
    {
      ...options,
      state,
      services: {
        homeDir: HOME_DIR,
        agentHarnesses: harnessRegistryOf([agentHarness]),
        sessionHost: createFakeSessionHost(clock),
        alerts: { setOpenCount() {} },
        git: {
          originRepoName: () => Promise.resolve(null),
          topLevel: () => Promise.resolve(null),
          currentBranch: () => Promise.resolve(null),
          worktrees: () => Promise.resolve([]),
        } as never,
      },
    },
  );
  harness.ready();
  const { sessions, chat } = exports as unknown as PartExports;
  const gate = addRestartGate(chat);
  const app: App = {
    harness,
    fake,
    sessions,
    chat,
    outcomes: gate.outcomes,
    restartAtNextMessage: gate.arm,
    atNextStart(act) {
      afterStart = act;
    },
  };
  openApps.push(app);
  return app;
}

function startForms(): FormsApp {
  let forms: FormsMainExports | null = null;
  const app = startApp(
    {
      manifest: formsMainPart.manifest,
      start(api) {
        const started = formsMainPart.start(api);
        forms = started.exports?.(createRegistrations()) as FormsMainExports;
        return started;
      },
    },
    {
      parts: [sessionsMainPart, chatMainPart],
      dependencies: [fakeMailbox()],
      settings: {
        ...formsMainPart.manifest.settings,
        probeBlindEnabled: false,
        probeFormatEnabled: false,
        probeSettleAuditEnabled: false,
        probeRepeatEnabled: false,
      },
    },
  );
  return { ...app, forms: forms as unknown as FormsMainExports };
}

function processOf(app: App, rowId: string): FakeAgentProcessRecord {
  const record = app.fake.processes.findLast(
    ({ request }) => request.rowId === rowId,
  );
  if (record === undefined) {
    throw new Error(`no process of row ${rowId}`);
  }
  return record;
}

const processIndexOf = (app: App, rowId: string) =>
  app.fake.processes.indexOf(processOf(app, rowId));

function connectRelay(app: App, rowId: string): Relay {
  return {
    connection: app.sessions.connect({
      sessionId: processOf(app, rowId).sessionId,
      projectDir: PROJECT_DIR,
      harness: FAKE_HARNESS_ID,
      rowId,
    }),
    abort: new AbortController(),
  };
}

const hostIdOf = (row: Row) => row.relay.connection.session.info.sessionId;

async function untilRested(app: App, rowId: string) {
  await flush();
  const rows = app.harness.state.read(chatSessionSlot, 'test');
  await until(() =>
    expect(rows.get(rowId)).toMatchObject({
      running: true,
      activity: 'idle',
      compaction: null,
    }),
  );
}

async function openRow(app: App): Promise<Row> {
  const id = await app.chat.launch({
    projectDir: PROJECT_DIR,
    profile: 'work',
    message: { text: 'start', images: [] },
  });
  await untilRested(app, id);
  return { id, relay: connectRelay(app, id) };
}

async function openWorkerAndManager(app: App) {
  const worker = await openRow(app);
  const manager = await openRow(app);
  app.sessions.addPresenterRoute((owner) =>
    owner === worker.id
      ? { presentIn: manager.id, reviews: true, hooks: [] }
      : null,
  );
  return { worker, manager };
}

async function restart(
  app: App,
  row: Row,
  {
    outcome = 'swapped',
    send = () => app.chat.send(row.id, { text: GO_ON, images: [] }),
  }: { outcome?: 'swapped' | 'undone'; send?: () => unknown } = {},
) {
  const oldHostId = hostIdOf(row);
  const oldProcess = processIndexOf(app, row.id);
  const ran = app.outcomes.length;
  app.restartAtNextMessage(row.id);
  await send();
  await until(() => expect(app.outcomes.length).toBeGreaterThan(ran));
  await untilRested(app, row.id);
  const process = processOf(app, row.id);
  expect(app.outcomes.slice(ran)).toEqual([{ rowId: row.id, outcome }]);
  expect(processIndexOf(app, row.id)).toBeGreaterThan(oldProcess);
  expect(process.ended).toBe(false);
  expect(hostIdOf(row)).toBe(process.sessionId);
  expect(hostIdOf(row) === oldHostId).toBe(outcome === 'undone');
  row.relay = connectRelay(app, row.id);
}

function call(row: Row, tool: string, args: unknown): Promise<ToolResult> {
  const { connection, abort } = row.relay;
  return connection.call(tool, args, {
    toolUseId: null,
    signal: abort.signal,
  });
}

function payloadOf(result: ToolResult): Record<string, unknown> {
  return JSON.parse(result.content[0].text) as Record<string, unknown>;
}

async function ask(row: Row, args: unknown = FORM_ARGS): Promise<string> {
  const payload = payloadOf(await call(row, 'ask_round', args));
  expect(payload).toMatchObject({
    outcome: 'open',
    round_id: expect.any(String),
  });
  return payload.round_id as string;
}

const collect = async (row: Row, formId: string) =>
  payloadOf(await call(row, 'collect_last_round', { round_id: formId }));

async function review(manager: Row, tool: string, args: object) {
  const result = await call(manager, tool, args);
  expect({ tool, isError: result.isError === true, result }).toMatchObject({
    isError: false,
  });
  await flush();
}

const pass = (manager: Row, formId: string) =>
  review(manager, 'pass_round', {
    round_id: formId,
    items: [reviewed(1), reviewed(2)],
  });

const releaseAnswers = (manager: Row, formId: string) =>
  review(manager, 'release_round', { round_id: formId });

const messagesNamed = (app: App, name: string) =>
  app.harness.sent
    .filter(({ message }) => message === name)
    .map(({ data }) => data as ShownForm);

const lastShown = (app: App) => messagesNamed(app, 'formShown').at(-1);

async function submit(app: App, formId: string, body: unknown = ANSWERS) {
  await app.harness.invoke('finish', formId, { kind: 'submitted', body });
  await flush();
}

const answersOf = ({ note, answers }: FormBody) => ({
  outcome: 'submitted',
  note,
  answers: answers.map(({ index, choice, notes }) => ({
    index,
    choice,
    notes,
  })),
});

function answersIn(payload: Record<string, unknown>) {
  const answers = payload.answers as {
    index: number;
    choice: number;
    notes?: string;
  }[];
  return {
    outcome: payload.outcome,
    note: payload.note,
    answers: answers.map(({ index, choice, notes = '' }) => ({
      index,
      choice,
      notes,
    })),
  };
}

function sendsHolding(app: App, text: string) {
  return app.fake.processes.flatMap((record, process) =>
    sendTexts(record).flatMap((sent, send) =>
      sent.includes(text) ? [{ process, send }] : [],
    ),
  );
}

async function wakesOf(app: App, text: string) {
  await until(() => expect(sendsHolding(app, text)).not.toEqual([]));
  await flush();
  return sendsHolding(app, text);
}

const oneWakeIn = (process: number) => [{ process, send: expect.any(Number) }];

const heldRounds = (app: App) => app.harness.state.read(formsHeldSlot, 'test');

async function untilHeld(
  app: App,
  owner: Row,
  formId: string,
  stop: 'before-user' | 'after-user',
) {
  await until(() =>
    expect(heldRounds(app).get(owner.id)).toEqual([
      expect.objectContaining({ roundId: formId, stop, handedOffTurn: 1 }),
    ]),
  );
}

async function restartWhileHeld(app: App, row: Row) {
  const changes: string[] = [];
  const watch = heldRounds(app).on((ownerId) => changes.push(ownerId));
  await restart(app, row);
  watch.dispose();
  expect(changes).toEqual([]);
}

const VERDICTS = [
  {
    verdict: 'pass',
    async give(app: App, manager: Row, formId: string) {
      await pass(manager, formId);
      await submit(app, formId);
      await releaseAnswers(manager, formId);
    },
    collected: {
      outcome: 'submitted',
      note: ANSWERS.note,
      answers: [
        expect.objectContaining({ index: 1, choice: 2, notes: 'No dates' }),
        expect.objectContaining({ index: 2, choice: 1 }),
      ],
    },
  },
  {
    verdict: 'settle',
    give: (_app: App, manager: Row, formId: string) =>
      review(manager, 'answer_round', {
        round_id: formId,
        answers: [
          reviewed(1, { entry: { choice: 2 } }),
          reviewed(2, { entry: { choice: 1 } }),
        ],
      }),
    collected: {
      outcome: 'submitted',
      answered_by: 'reviewer',
      answers: [
        expect.objectContaining({ index: 1, choice: 2 }),
        expect.objectContaining({ index: 2, choice: 1 }),
      ],
    },
  },
  {
    verdict: 'sendBack',
    give: (_app: App, manager: Row, formId: string) =>
      review(manager, 'send_back_round', {
        round_id: formId,
        items: [reviewed(1), reviewed(2)],
        note: SEND_BACK_NOTE,
      }),
    collected: {
      outcome: 'rework',
      rework: expect.objectContaining({ note: SEND_BACK_NOTE }),
    },
  },
];

describe('forms across a restart', () => {
  it.each<{
    name: string;
    run: (app: FormsApp, row: Row, formId: string) => Promise<void>;
    wakeSend: number;
  }>([
    {
      name: 'submittedAfterIt',
      async run(app, row, formId) {
        await restart(app, row);
        await submit(app, formId);
      },
      wakeSend: 1,
    },
    {
      name: 'submitStartsIt',
      run: (app, row, formId) =>
        restart(app, row, { send: () => submit(app, formId) }),
      wakeSend: 0,
    },
    {
      name: 'submittedBeforeTheNewId',
      async run(app, row, formId) {
        const oldHostId = hostIdOf(row);
        const oldProcess = processOf(app, row.id);
        let atSubmit: unknown = null;
        app.atNextStart(() => {
          atSubmit = { hostId: hostIdOf(row), hasEnded: oldProcess.ended };
          void submit(app, formId);
        });
        await restart(app, row);
        expect(atSubmit).toEqual({ hostId: oldHostId, hasEnded: true });
      },
      wakeSend: 1,
    },
    {
      name: 'oldRelayAborted',
      async run(app, row, formId) {
        const { connection, abort } = row.relay;
        app.atNextStart(() => {
          abort.abort();
          connection.end();
        });
        await restart(app, row);
        expect(abort.signal.aborted).toBe(true);
        expect(messagesNamed(app, 'formClosed')).toEqual([]);
        await submit(app, formId);
      },
      wakeSend: 1,
    },
  ])(
    'swap_OpenForm_SubmitReachesTheNewConversation_$name',
    async ({ run, wakeSend }) => {
      const app = startForms();
      const row = await openRow(app);
      const formId = await ask(row);

      await run(app, row, formId);

      const process = processIndexOf(app, row.id);
      expect(await wakesOf(app, formId)).toEqual([{ process, send: wakeSend }]);
      const [first] = sendTexts(processOf(app, row.id));
      expect(first.startsWith(`${carriedTextOf(row.id)}\n\n`)).toBe(true);
      expect(answersIn(await collect(row, formId))).toEqual(answersOf(ANSWERS));
    },
  );

  it('swap_SubmittedForm_StillCollectsById', async () => {
    const app = startForms();
    const row = await openRow(app);
    const formId = await ask(row);
    await submit(app, formId);
    const before = answersIn(await collect(row, formId));

    await restart(app, row);

    const after = answersIn(await collect(row, formId));
    expect({ before, after }).toEqual({
      before: answersOf(ANSWERS),
      after: answersOf(ANSWERS),
    });
  });

  it('swap_DraftedForm_KeepsTheDraft', async () => {
    const app = startForms();
    const row = await openRow(app);
    const formId = await ask(row);
    await app.harness.invoke('draft', formId, ANSWERS);

    await restart(app, row);

    expect(app.harness.invoke('openForms')).toEqual([
      expect.objectContaining({ formId, sessionId: row.id, draft: ANSWERS }),
    ]);
    const saved = await app.harness.files.read(
      posixPaths.join(HOME_DIR, SAVED_ROUNDS_FOLDER, `${formId}.json`),
    );
    expect(JSON.parse(saved)).toMatchObject({ id: formId, body: ANSWERS });
  });

  it.each(VERDICTS)(
    'swap_WorkerOfAHeldForm_ReachesItsNewConversation_$verdict',
    async ({ give, collected }) => {
      const app = startForms();
      const { worker, manager } = await openWorkerAndManager(app);
      const formId = await ask(worker);
      await untilHeld(app, worker, formId, 'before-user');

      await restartWhileHeld(app, worker);
      await untilHeld(app, worker, formId, 'before-user');
      await give(app, manager, formId);

      expect(await wakesOf(app, formId)).toEqual(
        oneWakeIn(processIndexOf(app, worker.id)),
      );
      expect(await collect(worker, formId)).toMatchObject(collected);
    },
  );

  it.each(VERDICTS)(
    'swap_ManagerOfAHeldForm_IsAccepted_$verdict',
    async ({ give, collected }) => {
      const app = startForms();
      const { worker, manager } = await openWorkerAndManager(app);
      const formId = await ask(worker);
      await untilHeld(app, worker, formId, 'before-user');

      await restartWhileHeld(app, manager);
      expect(await app.forms.formsOf(worker.id)).toMatchObject([
        { roundId: formId, state: 'held' },
      ]);
      await give(app, manager, formId);

      expect(await wakesOf(app, formId)).toEqual(
        oneWakeIn(processIndexOf(app, worker.id)),
      );
      expect(await collect(worker, formId)).toMatchObject(collected);
    },
  );

  it('swap_ManagersOwnForm_IsListed', async () => {
    const app = startForms();
    const { manager } = await openWorkerAndManager(app);
    const formId = await ask(manager);

    await restart(app, manager);

    expect(await app.forms.formsOf(manager.id)).toEqual([
      {
        roundId: formId,
        heading: 'Pick a name',
        state: 'open',
        questions: ['Name', 'Folder'],
      },
    ]);
  });

  it('swap_ManagersApproval_StillForwards', async () => {
    const app = startForms();
    const { worker, manager } = await openWorkerAndManager(app);
    const formId = await ask(manager, APPROVAL_ARGS);
    await submit(app, formId, bodyOf('', answer(1, 1)));
    expect(await collect(manager, formId)).toMatchObject({
      outcome: 'submitted',
    });
    const { forwardFormApproval } = forwardApproval({
      state: () => ({
        managers: { [manager.id]: { answersForms: true } },
        workers: { [worker.id]: manager.id },
        ended: {},
      }),
      approvedActions: app.forms.approvedActions,
      userTyped: app.chat.userTyped,
      chat: app.chat,
    });

    await restart(app, manager);
    await forwardFormApproval({
      arg: { worker: worker.id, roundId: formId },
      callerSessionId: manager.id,
    });
    await flush();

    expect(sendTexts(processOf(app, worker.id))).toEqual([
      'start',
      approvalLine(APPROVED_ACTION),
    ]);
  });

  it.each<{
    name: string;
    who: 'manager' | 'worker';
    verdict: 'release' | 'return';
  }>([
    { name: 'manager_release', who: 'manager', verdict: 'release' },
    { name: 'manager_return', who: 'manager', verdict: 'return' },
    { name: 'worker_release', who: 'worker', verdict: 'release' },
    { name: 'worker_return', who: 'worker', verdict: 'return' },
  ])('swap_HeldAnswers_$name', async ({ who, verdict }) => {
    const app = startForms();
    const rows = await openWorkerAndManager(app);
    const { worker, manager } = rows;
    const formId = await ask(worker);
    await untilHeld(app, worker, formId, 'before-user');
    await pass(manager, formId);
    await submit(app, formId, FIRST_ANSWERS);
    await untilHeld(app, worker, formId, 'after-user');

    await restartWhileHeld(app, rows[who]);
    await untilHeld(app, worker, formId, 'after-user');
    expect(sendsHolding(app, formId)).toEqual([]);
    if (verdict === 'return') {
      await review(manager, 'return_round', {
        round_id: formId,
        callouts: [{ kind: 'question', index: 2, text: 'Pick one.' }],
      });
      const shown = lastShown(app);
      expect(shown).toMatchObject({ formId, sessionId: manager.id });
      expect(shown?.form.items.question?.map(({ title }) => title)).toEqual([
        'Folder',
      ]);
      await submit(app, formId, RETURNED_ANSWERS);
      await untilHeld(app, worker, formId, 'after-user');
    }
    await releaseAnswers(manager, formId);

    expect(await wakesOf(app, formId)).toEqual(
      oneWakeIn(processIndexOf(app, worker.id)),
    );
    expect(answersIn(await collect(worker, formId))).toEqual(
      answersOf(verdict === 'return' ? REJOINED_ANSWERS : FIRST_ANSWERS),
    );
  });

  it('swapUndone_OpenForm_SubmitReachesTheOldConversation', async () => {
    const app = startForms();
    const row = await openRow(app);
    const formId = await ask(row);

    app.fake.failNextStartLate('no start');
    await restart(app, row, { outcome: 'undone' });
    expect(await app.forms.formsOf(row.id)).toMatchObject([
      { roundId: formId, state: 'open' },
    ]);
    await submit(app, formId);

    expect(processOf(app, row.id).request.resume).toBe(true);
    expect(await wakesOf(app, formId)).toEqual(
      oneWakeIn(processIndexOf(app, row.id)),
    );
    expect(answersIn(await collect(row, formId))).toEqual(answersOf(ANSWERS));
  });

  it('swap_OldConversationInAnotherRow_OwnsNothing', async () => {
    const app = startForms();
    const row = await openRow(app);
    const formId = await ask(row);
    const oldHostId = hostIdOf(row);
    await restart(app, row);

    const oldConversation = {
      sessionId: oldHostId,
      projectDir: PROJECT_DIR,
      harness: FAKE_HARNESS_ID,
      rowId: null,
    };
    const opened = app.sessions.open(oldConversation, { select: false });
    const second: Row = {
      id: opened.session.id,
      relay: {
        connection: app.sessions.connect(oldConversation),
        abort: new AbortController(),
      },
    };
    expect(second.relay.connection.session.id).toBe(opened.session.id);
    expect(second.id).not.toBe(row.id);
    expect(await collect(second, formId)).toMatchObject({
      outcome: 'no_round',
    });
    await submit(app, formId);

    expect(await wakesOf(app, formId)).toEqual(
      oneWakeIn(processIndexOf(app, row.id)),
    );
    expect(await collect(second, formId)).toMatchObject({
      outcome: 'no_round',
    });
    expect(answersIn(await collect(row, formId))).toEqual(answersOf(ANSWERS));
  });
});

const PRIMER = parsePrimer(SAMPLE_PRIMER_ARGS);
const PRIMER_BODY = readPrimerBody(PRIMER, {
  entries: [{ id: PRIMER.entries[0].id, comment: 'Only after the demo' }],
});
const PICKS = [
  { choice: 2, note: 'Softer, please' },
  { choice: 1, note: '' },
];
const OTHER_FORM_PARTS = [sessionsMainPart, chatMainPart, formsMainPart];

describe('other form types across a restart', () => {
  it.each<{
    type: string;
    start: () => App;
    openTool: string;
    args: () => unknown;
    body: unknown;
    collectTool: string;
    collected: object;
  }>([
    {
      type: 'Primer',
      start: () => startApp(primerMainPart, { parts: OTHER_FORM_PARTS }),
      openTool: 'open_primer',
      args: () => SAMPLE_PRIMER_ARGS,
      body: PRIMER_BODY,
      collectTool: 'collect_last_primer',
      collected: PRIMER_BODY,
    },
    {
      type: 'AudioPicker',
      start: () => startApp(audioPickerMainPart, { parts: OTHER_FORM_PARTS }),
      openTool: OPEN_AUDIO_PICKER_TOOL,
      args: () =>
        samplePickerArgs(
          sampleSoundsDir('/data/audio-picker', posixPaths),
          posixPaths,
        ),
      body: { answers: PICKS },
      collectTool: COLLECT_AUDIO_PICKER_TOOL,
      collected: { picks: PICKS.map((pick) => expect.objectContaining(pick)) },
    },
  ])(
    'swap_OtherForm_SubmitReachesTheNewConversation_$type',
    async ({ start, openTool, args, body, collectTool, collected }) => {
      const app = start();
      const row = await openRow(app);
      const opened = await call(row, openTool, args());
      expect(opened.structuredContent).toMatchObject({ outcome: 'open' });
      const formId = lastShown(app)?.formId ?? '';

      await restart(app, row);
      await submit(app, formId, body);

      expect(await wakesOf(app, collectTool)).toEqual(
        oneWakeIn(processIndexOf(app, row.id)),
      );
      const result = await call(row, collectTool, {});
      expect(result.structuredContent).toMatchObject({
        outcome: 'submitted',
        ...collected,
      });
    },
  );
});
