import { describe, expect, it, vi } from 'vitest';
import type { DemoMainContext, DemoMainStep } from '../../../contracts/demo';
import { readIfPresent } from '../../../contracts/files';
import type { PresenterHookEvent } from '../../../contracts/presenter-route';
import type { KeyedSlotWriter } from '../../../contracts/state';
import { createDemoStepRegistry } from '../../../shared/demo-step-registry';
import {
  dataEmitted,
  deferred,
  fakeDependency,
  type HarnessEvent,
  noCounts,
  startMainPart,
} from '../../../shared/plugin-part-harness.test-support';
import { hookLines } from '../../../shared/presenter-hooks';
import { createSlotStore } from '../../../shared/state/slot-store';
import {
  MAIN_AGENT_ID,
  type MessageNotice,
  type SessionControl,
} from '../../../contracts/agent';
import type { WorkflowDecl } from '../../../contracts/contributions';
import {
  agentCommandsMainKey,
  type AgentCommandsMainExports,
  type RiskyExemption,
  type RiskyRun,
} from '../../agent-commands/contract';
import {
  type ChatMainExports,
  type ChatSessionInfo,
  chatControlsSlot,
  chatEntriesSlot,
  chatMainKey,
  chatSessionSlot,
} from '../../chat/contract';
import {
  type FormsMainExports,
  formsHeldSlot,
  formsMainKey,
} from '../../forms/contract';
import {
  type AgentSession,
  type ContributeToolsOptions,
  NEEDS_YOU_ACTIVITY,
  type PresenterRoute,
  type RowActivitySource,
  type SessionInfo,
  type SessionRow,
  type SessionsMainExports,
  sessionsActivitySlot,
  sessionsMainKey,
  sessionsRowsSlot,
  type ToolDefinition,
  type ToolSession,
} from '../../sessions/contract';
import {
  type FlowBase,
  MANAGER_WORKFLOW_ID,
  type SessionFlow,
  type WorkflowMainExports,
  workflowDeclaredSlot,
  workflowFlowsSlot,
  workflowMainKey,
} from '../../workflow/contract';
import {
  EMPTY_MANAGERS_STATE,
  type ManagerNotification,
  type ManagersState,
  managersInitiativesSlot,
  managersNotificationsSlot,
  managersStateSlot,
} from '../contract';
import { MANAGERS_FILE } from './managers-store';
import { managersMainPart } from './start';
import { workerNote } from './worker-note';

const MANAGERS_PATH = `/data/managers/${MANAGERS_FILE}`;

// Each row's user title; a row named nowhere here has none and goes by its label.
const TITLES: Record<string, string> = {
  m: 'Docs',
  w: 'Fix login',
  n: 'New work',
  p: 'Plain',
  r1: 'One',
  r2: 'Two',
  d1: 'Auri Build Master',
  d5: 'Agent Docs Audit',
};

// The six rows the demo step launches, in launch order.
const DEMO_ROWS = ['d1', 'd2', 'd3', 'd4', 'd5', 'd6'];

const ROWS = ['m', 'w', 'n', 'p'];

// Manager `m` with worker `w`.
const LINKED: ManagersState = {
  managers: { m: { answersForms: false, workerRules: '' } },
  workers: { w: 'm' },
};

const RULES = 'Post to Docs first.';

// `LINKED` with rules `m` set for its workers.
const LINKED_WITH_RULES: ManagersState = {
  ...LINKED,
  managers: { m: { answersForms: false, workerRules: RULES } },
};

// A worker's question to manager `m`, and the item it records.
const NOTICE: MessageNotice = {
  id: 'chatroom:app#1',
  from: 'Fix login',
  kind: 'question',
  summary: 'Which branch?',
};
const NOTICE_TO_M = { sessionId: 'm', notice: NOTICE };
const SENT_ITEM: ManagerNotification = { ...NOTICE, at: 0, takenIn: false };

const MANAGING: FlowBase = {
  workflow: MANAGER_WORKFLOW_ID,
  stage: 'managing',
  needYou: 0,
};
const REVIEWING: FlowBase = { ...MANAGING, stage: 'reviewing' };
const WAITING: FlowBase = { ...MANAGING, stage: 'waiting' };

const NEEDS_YOU_SOURCE: RowActivitySource = {
  sourceId: 'chat',
  activity: NEEDS_YOU_ACTIVITY,
};
const AT_MANAGER_SOURCE: RowActivitySource = {
  sourceId: 'managers',
  activity: { word: 'at manager', tone: 'idle', rank: 25 },
};

// A `setBase` call, as [session id, base].
type BaseCall = [string, FlowBase | null];

type RowReader = Parameters<ChatMainExports['addRowInstructions']>[0];

type PrefixReader = Parameters<ChatMainExports['addSendPrefix']>[0];

type ChatOnlyReader = Parameters<ChatMainExports['addChatOnly']>[0];

const flush = () => new Promise<void>((settle) => setImmediate(settle));

// A `pickControl` call, as [session id, control id, value].
type PickCall = [string, string, string];

const BOTH_ROLES: SessionControl[] = [
  {
    id: 'model',
    label: 'Model',
    role: 'model',
    choices: [
      { value: 'fable', label: 'Fable' },
      { value: 'opus', label: 'Opus' },
    ],
    value: 'opus',
  },
  {
    id: 'effort',
    label: 'Effort',
    role: 'effort',
    choices: [
      { value: 'low', label: 'Low' },
      { value: 'medium', label: 'Medium' },
    ],
    value: 'low',
  },
];

function sessionRow(sessionId: string, title: string | null): SessionRow {
  return {
    sessionId,
    label: `label ${sessionId}`,
    project: 'app',
    harness: null,
    marked: false,
    markToast: null,
    projectDir: null,
    hostSessionId: null,
    titles: { user: title, agent: null, firstMessage: null },
    profileDir: null,
    owner: null,
  };
}

function openedEvent(
  sessionId: string,
  extra: { startedBy?: string; ephemeral?: true },
) {
  return {
    sessionId,
    profileDir: '/profile',
    hostSessionId: `host-${sessionId}`,
    projectDir: `/projects/${sessionId}`,
    profile: 'work',
    origin: 'launched',
    ...extra,
  };
}

function closedEvent(sessionId: string) {
  return {
    sessionId,
    hostSessionId: `host-${sessionId}`,
    projectDir: `/projects/${sessionId}`,
    profile: 'work',
    titles: {
      user: TITLES[sessionId] ?? null,
      agent: null,
      firstMessage: null,
    },
    sent: true,
    headless: false,
    reason: 'user',
  };
}

interface PartOptions {
  // The rows `sessions.rows` holds at the start.
  rows?: readonly string[];
  // `managers.json`'s text: written once the first start's load found no file, then read by a restart.
  file?: string;
  // Holds the restart's read of `managers.json` until `heldRead.resolve()`.
  holdsRead?: boolean;
  // Starts with a drive, whose `seed` launches a row with no host session id.
  drive?: boolean;
}

// The part on the harness over a fake sessions that records each presenter route, counts each `changed()`, answers
// `presenterOf` from the last route and records each tool contribution for `callTool`, and a fake chat whose
// `restored()` settles at `restored.resolve()`, whose `sendIntoTurn` records each message and joins the turn, whose
// `pickControl` records each call in `picks`, whose row readers `rowNote` asks, whose send prefix readers
// `sendPrefix` asks, whose chat-only readers `isChatOnly` asks, counting each `changed()` in `chatOnlyChanges`, and a fake
// agent-commands that holds each exemption added until its registration's dispose, and a fake workflow that records
// each `setBase` call in `baseCalls`, and a fake forms that records each `sendsAtOnce` rule in `atOnceRules`, with
// whether its registration was disposed. `riskyReason` asks them in the order added, the first reason winning. Both `changed()` counts start at 0 after a restart.
// `enterDemo` enters the live `managers.section` step, its launches handing out `d1`, `d2`, ….
// `lines` leaves out the initiatives watch's `intake` lines, which a start with no `intake` run scripted logs.
async function startPart(options: PartOptions = {}) {
  const state = createSlotStore(() => undefined);
  const rows = state.publish(sessionsRowsSlot);
  for (const rowId of options.rows ?? []) {
    rows.set(rowId, sessionRow(rowId, TITLES[rowId] ?? null));
  }
  const routes: ((ownerSessionId: string) => PresenterRoute | null)[] = [];
  // Each `sendIntoTurn` call, as [session id, text].
  const intoTurn: [string, string][] = [];
  // Each row chat's `hold` and `release` were called for, in call order.
  const holds: string[] = [];
  const releases: string[] = [];
  const picks: PickCall[] = [];
  const exemptions: RiskyExemption[] = [];
  const readers: RowReader[] = [];
  const prefixReaders: PrefixReader[] = [];
  const chatOnlyReaders: ChatOnlyReader[] = [];
  let chatOnlyChanges = 0;
  const contributed: {
    tools: ToolDefinition[];
    start: (session: AgentSession) => ToolSession;
    options: ContributeToolsOptions | undefined;
  }[] = [];
  let changes = 0;
  const baseCalls: BaseCall[] = [];
  const atOnceRules: {
    rule: (sessionId: string) => boolean;
    disposed: boolean;
  }[] = [];
  const restored = deferred<void>();
  const heldRead = deferred<void>();
  const demoSteps = createDemoStepRegistry<DemoMainStep>();
  const harness = startMainPart(managersMainPart, {
    state,
    drive: options.drive,
    services: { demoSteps },
    dependencies: [
      fakeDependency(
        sessionsMainKey,
        (consumer) =>
          ({
            addPresenterRoute(
              route: (ownerSessionId: string) => PresenterRoute | null,
            ) {
              routes.push(route);
              return consumer.track({
                changed: () => {
                  changes++;
                },
                dispose: () => undefined,
              });
            },
            contributeTools(
              tools: ToolDefinition[],
              start: (session: AgentSession) => ToolSession,
              options?: ContributeToolsOptions,
            ) {
              contributed.push({ tools, start, options });
              return consumer.track({ dispose: () => undefined });
            },
            closeRefusal: () => null,
            project: () => 'app',
            presenterOf: (ownerSessionId: string) =>
              routes.at(-1)?.(ownerSessionId) ?? null,
          }) as unknown as SessionsMainExports,
      ),
      fakeDependency(
        chatMainKey,
        (consumer) =>
          ({
            restored: () => restored.promise,
            launch: async () => 'launched',
            closeSessionsIn: async () => undefined,
            addRowInstructions(read: RowReader) {
              readers.push(read);
              return consumer.track({
                dispose: () => {
                  readers.splice(readers.indexOf(read), 1);
                },
              });
            },
            sendIntoTurn: async (
              sessionId: string,
              message: { text: string },
            ) => {
              // A held row refuses it, as chat's hold does.
              if (holds.includes(sessionId)) {
                return false;
              }
              intoTurn.push([sessionId, message.text]);
              return true;
            },
            hold: (sessionId: string) => {
              holds.push(sessionId);
            },
            release: async (sessionId: string) => {
              releases.push(sessionId);
              return 2;
            },
            addSendPrefix(read: PrefixReader) {
              prefixReaders.push(read);
              return consumer.track({
                dispose: () => {
                  prefixReaders.splice(prefixReaders.indexOf(read), 1);
                },
              });
            },
            addChatOnly(read: ChatOnlyReader) {
              chatOnlyReaders.push(read);
              return consumer.track({
                changed: () => {
                  chatOnlyChanges++;
                },
                dispose: () => {
                  chatOnlyReaders.splice(chatOnlyReaders.indexOf(read), 1);
                },
              });
            },
            pickControl: (
              sessionId: string,
              controlId: string,
              value: string,
            ) => {
              picks.push([sessionId, controlId, value]);
            },
          }) as unknown as ChatMainExports,
      ),
      fakeDependency(
        agentCommandsMainKey,
        (consumer): AgentCommandsMainExports => ({
          addRiskyExemption(exemption) {
            exemptions.push(exemption);
            return consumer.track({
              dispose: () => {
                exemptions.splice(exemptions.indexOf(exemption), 1);
              },
            });
          },
        }),
      ),
      fakeDependency(
        workflowMainKey,
        () =>
          ({
            setBase(sessionId: string, base: FlowBase | null) {
              baseCalls.push([sessionId, base]);
            },
          }) as unknown as WorkflowMainExports,
      ),
      fakeDependency(
        formsMainKey,
        (consumer) =>
          ({
            sendsAtOnce(rule: (sessionId: string) => boolean) {
              const registration = { rule, disposed: false };
              atOnceRules.push(registration);
              return consumer.track({
                dispose: () => {
                  registration.disposed = true;
                },
              });
            },
          }) as unknown as FormsMainExports,
      ),
    ],
  });
  await flush();
  if (options.file !== undefined) {
    await harness.files.write(MANAGERS_PATH, options.file);
    if (options.holdsRead === true) {
      const realRead = harness.files.read.bind(harness.files);
      vi.spyOn(harness.files, 'read').mockImplementation(async (path) => {
        if (path === MANAGERS_PATH) {
          await heldRead.promise;
        }
        return realRead(path);
      });
    }
    await harness.restart();
    changes = 0;
    chatOnlyChanges = 0;
  }
  const slot = harness.state.read(managersStateSlot, 'test');
  const notificationsSlot = harness.state.read(
    managersNotificationsSlot,
    'test',
  );
  return {
    harness,
    state,
    rows,
    restored,
    intoTurn,
    holds,
    releases,
    picks,
    exemptions,
    riskyReason: (run: RiskyRun): string | null => {
      for (const exemption of exemptions) {
        const reason = exemption(run);
        if (reason !== null) {
          return reason;
        }
      }
      return null;
    },
    heldRead,
    route: (ownerSessionId: string) => {
      const latest = routes.at(-1);
      if (latest === undefined) {
        throw new Error('managers registered no presenter route');
      }
      return latest(ownerSessionId);
    },
    changes: () => changes,
    baseCalls: () => baseCalls,
    toolOptions: (name: string) =>
      contributed.find(({ tools }) => tools.some((tool) => tool.name === name))
        ?.options,
    atOnceRules,
    slot: () => slot.get(),
    notifications: () => Object.fromEntries(notificationsSlot.all()),
    // Whether some live chat-only reader marks the row.
    isChatOnly: (rowId: string) =>
      chatOnlyReaders.some((read) => read({ rowId })),
    chatOnlyChanges: () => chatOnlyChanges,
    rowNote: (row: { rowId: string; startedBy: string | null }) => {
      const read = readers.at(-1);
      if (read === undefined) {
        throw new Error('managers added no row instructions');
      }
      return read(row);
    },
    // The send prefix text the latest reader owes the row's next turn-starting write, delivered once read.
    sendPrefix: (rowId: string): string | null => {
      const read = prefixReaders.at(-1);
      if (read === undefined) {
        throw new Error('managers added no send prefix reader');
      }
      const prefix = read({ rowId });
      prefix?.delivered();
      return prefix?.text ?? null;
    },
    callTool: (rowId: string, name: string, args: unknown) => {
      const contribution = contributed.findLast(({ tools }) =>
        tools.some((tool) => tool.name === name),
      );
      if (contribution === undefined) {
        throw new Error(`managers contributed no ${name}`);
      }
      return contribution
        .start({ id: rowId, info: {} as SessionInfo })
        .call(name, args, {
          toolUseId: 'tool-use-1',
          signal: new AbortController().signal,
        });
    },
    enterDemo: () => {
      const step = demoSteps.list().find(({ id }) => id === 'managers.section');
      if (step === undefined) {
        throw new Error('managers registered no managers.section step');
      }
      let launched = 0;
      return step.enter({
        scratchDir: '/scratch',
        launchSession: async () => {
          launched += 1;
          return `d${launched}`;
        },
      } as unknown as DemoMainContext);
    },
    call: (method: string, ...args: unknown[]) =>
      harness.invoke(method, ...args) as Promise<void>,
    emit: async (event: string, data: unknown) => {
      harness.emit(event, data);
      await flush();
    },
    lines: () =>
      harness.logs
        .filter(({ source }) => source !== 'plugin-host')
        .map(({ message }) => message)
        .filter((message) => !message.startsWith('intake ')),
    released: () => ({
      events: dataEmitted(harness, 'managers.released'),
      messages: harness.sent
        .filter(({ message }) => message === 'released')
        .map(({ data }) => data),
    }),
    // Stopping waits for the last write.
    fileAfterStop: async () => {
      await harness.stop();
      return readIfPresent(harness.files, MANAGERS_PATH);
    },
  };
}

type Part = Awaited<ReturnType<typeof startPart>>;

// Publishes `chat.controls` and a resting `chat.session` for each row of `controlsOf`; returns the controls slot.
function publishChat(part: Part, controlsOf: Record<string, SessionControl[]>) {
  const controls = part.state.publish(chatControlsSlot);
  const sessions = part.state.publish(chatSessionSlot);
  for (const [rowId, list] of Object.entries(controlsOf)) {
    controls.set(rowId, list);
    sessions.set(rowId, {
      running: false,
      activity: 'idle',
    } as ChatSessionInfo);
  }
  return controls;
}

// Scripts `intake` to list the `docs` ledger, whose manager session is `Docs` (row `m`'s title), holding `items`,
// then runs the minute's rescan a start with no `intake` run scripted waits for.
async function scriptDocsLedger(
  part: Part,
  items: readonly Record<string, unknown>[],
) {
  const { processes } = part.harness;
  processes.script('intake', ['ledgers', '--json'], {
    code: 0,
    stdout: JSON.stringify({
      version: 1,
      ledgers: [
        {
          ledger: 'docs',
          kind: 'domain',
          manager_session: 'Docs',
          path: '/domains/docs/intake.jsonl',
        },
      ],
    }),
    stderr: '',
    timedOut: false,
  });
  processes.script('intake', ['show', 'docs', '--json'], {
    code: 0,
    stdout: JSON.stringify({
      version: 1,
      ledger: 'docs',
      manager_session: 'Docs',
      items,
    }),
    stderr: '',
    timedOut: false,
  });
  part.harness.advance(60_000);
  await flush();
}

// One ledger item owned by `Fix login`, in `state`, waiting on the user as `waits` says (none by default).
function ledgerItem(
  id: string,
  state: string,
  waits: { kind: string; text: string | null } | null = null,
) {
  return {
    id,
    request: 'Write the guide',
    owner: 'Fix login',
    state,
    waits,
    updated: '2026-12-02T10:00:00Z',
  };
}

// The managers and links a saved `managers.json` holds, its notifications left out.
function savedState(text: string | null): unknown {
  if (text === null) {
    return null;
  }
  const saved = JSON.parse(text) as Record<string, unknown>;
  return Object.fromEntries(
    Object.entries(saved).filter(([key]) => key !== 'notifications'),
  );
}

// The notifications a saved `managers.json` holds; undefined for a file written before notifications.
function savedNotifications(text: string | null): unknown {
  return text === null
    ? null
    : (JSON.parse(text) as { notifications?: unknown }).notifications;
}

describe('managersMainPart', () => {
  it('stop_LeavesNoLiveRegistration', async () => {
    const part = await startPart();

    await part.harness.stop();

    expect(part.harness.counts()).toEqual(noCounts);
  });

  it.each([
    {
      given: 'a launch by a manager links the new row',
      run: (part: Part) =>
        part.emit('chat.sessionOpened', openedEvent('n', { startedBy: 'm' })),
      state: { ...LINKED, workers: { w: 'm', n: 'm' } },
      released: [],
      workerClosed: [],
    },
    {
      given: 'an ephemeral launch links nothing',
      run: (part: Part) =>
        part.emit(
          'chat.sessionOpened',
          openedEvent('n', { startedBy: 'm', ephemeral: true }),
        ),
      state: LINKED,
      released: [],
      workerClosed: [],
    },
    {
      given:
        'a manager closed by the user, then by chat, releases once by its last title',
      run: async (part: Part) => {
        part.rows.set('m', sessionRow('m', 'Docs renamed'));
        part.rows.delete('m');
        await part.emit('sessions.closed', { sessionId: 'm' });
        await part.emit('chat.sessionClosed', closedEvent('m'));
      },
      state: EMPTY_MANAGERS_STATE,
      released: [{ managerId: 'm', managerTitle: 'Docs renamed', workers: 1 }],
      workerClosed: [],
    },
    {
      given: 'a worker closed loses its link and releases nothing',
      run: async (part: Part) => {
        part.rows.delete('w');
        await part.emit('sessions.closed', { sessionId: 'w' });
      },
      state: { ...LINKED, workers: {} },
      released: [],
      workerClosed: [
        { workerRowId: 'w', managerRowId: 'm', managerTitle: 'Docs' },
      ],
    },
    {
      given: "a connected worker's session ended loses its link",
      run: async (part: Part) => {
        part.rows.delete('w');
        await part.emit('sessions.ended', { sessionId: 'w' });
      },
      state: { ...LINKED, workers: {} },
      released: [],
      workerClosed: [
        { workerRowId: 'w', managerRowId: 'm', managerTitle: 'Docs' },
      ],
    },
    {
      given: 'a worker closed by the user, then by chat, emits once',
      run: async (part: Part) => {
        part.rows.delete('w');
        await part.emit('sessions.closed', { sessionId: 'w' });
        await part.emit('chat.sessionClosed', closedEvent('w'));
      },
      state: { ...LINKED, workers: {} },
      released: [],
      workerClosed: [
        { workerRowId: 'w', managerRowId: 'm', managerTitle: 'Docs' },
      ],
    },
    {
      given: 'a worker detached emits nothing',
      run: (part: Part) => part.call('attach', 'w', null),
      state: { ...LINKED, workers: {} },
      released: [],
      workerClosed: [],
    },
    {
      given: "a worker's manager untagged emits nothing",
      run: (part: Part) => part.call('toggleManager', 'm'),
      state: EMPTY_MANAGERS_STATE,
      released: [{ managerId: 'm', managerTitle: 'Docs', workers: 1 }],
      workerClosed: [],
    },
    {
      given:
        'a worker closed after its manager was renamed carries the new title',
      run: async (part: Part) => {
        part.rows.set('m', sessionRow('m', 'Docs renamed'));
        part.rows.delete('w');
        await part.emit('sessions.closed', { sessionId: 'w' });
      },
      state: { ...LINKED, workers: {} },
      released: [],
      workerClosed: [
        { workerRowId: 'w', managerRowId: 'm', managerTitle: 'Docs renamed' },
      ],
    },
  ])('links_EventOutcome: $given', async (test) => {
    const part = await startPart({
      rows: ROWS,
      file: JSON.stringify(LINKED),
    });
    await flush();

    await test.run(part);

    const slot = part.slot();
    const released = part.released();
    const workerClosed = dataEmitted(part.harness, 'managers.workerClosed');
    const file = savedState(await part.fileAfterStop());
    expect({ slot, released, workerClosed, file }).toEqual({
      slot: test.state,
      released: { events: test.released, messages: test.released },
      workerClosed: test.workerClosed,
      file: test.state,
    });
  });

  // Breaks if the close is told after the unlink is committed, so a listener reading `managers.state` finds no link.
  it('workerClosed_EmittedBeforeTheUnlink', async () => {
    const part = await startPart({
      rows: ROWS,
      file: JSON.stringify(LINKED),
    });
    await flush();
    const order: string[] = [];
    const emitted = part.harness.emitted as HarnessEvent[];
    const push = emitted.push.bind(emitted);
    vi.spyOn(emitted, 'push').mockImplementation((...entries) => {
      order.push(...entries.map(({ event }) => event));
      return push(...entries);
    });
    let isUnlinked = false;
    part.harness.state.read(managersStateSlot, 'test').on((state) => {
      if (
        !isUnlinked &&
        state !== undefined &&
        !Object.hasOwn(state.workers, 'w')
      ) {
        isUnlinked = true;
        order.push('unlinked');
      }
    });

    part.rows.delete('w');
    await part.emit('sessions.closed', { sessionId: 'w' });

    expect(
      order.filter((step) =>
        ['managers.workerClosed', 'unlinked'].includes(step),
      ),
    ).toEqual(['managers.workerClosed', 'unlinked']);
  });

  // Breaks if the load publishes nothing until an unrelated change, or saves or emits on its own.
  it('load_PublishesAndRoutes', async () => {
    const text = JSON.stringify(LINKED);
    const part = await startPart({ rows: ['m', 'w'], file: text });

    await flush();

    expect({
      slot: part.slot(),
      changes: part.changes(),
      released: part.released(),
    }).toEqual({
      slot: LINKED,
      changes: 1,
      released: { events: [], messages: [] },
    });
    expect(await part.fileAfterStop()).toBe(text);
  });

  // Breaks if a change lands on the empty state before the load and is lost to it.
  it('load_RaceWithEvents', async () => {
    const part = await startPart({
      rows: ['m', 'n'],
      file: JSON.stringify({ managers: LINKED.managers, workers: {} }),
      holdsRead: true,
    });

    await part.emit('chat.sessionOpened', openedEvent('n', { startedBy: 'm' }));
    part.heldRead.resolve();
    await flush();

    const expected = { managers: LINKED.managers, workers: { n: 'm' } };
    expect(part.slot()).toEqual(expected);
    expect(savedState(await part.fileAfterStop())).toEqual(expected);
  });

  // Breaks if a step queued before the stop runs after the teardown.
  it('stop_DropsPendingSteps', async () => {
    const text = JSON.stringify(EMPTY_MANAGERS_STATE);
    const part = await startPart({ rows: ['r1'], file: text, holdsRead: true });
    const toggled = part.call('toggleManager', 'r1');

    const stopping = part.harness.stop();
    part.heldRead.resolve();
    await stopping;

    await expect(toggled).resolves.toBeUndefined();
    expect({
      file: await readIfPresent(part.harness.files, MANAGERS_PATH),
      slot: part.slot(),
      changes: part.changes(),
      released: part.released(),
    }).toEqual({
      file: text,
      slot: EMPTY_MANAGERS_STATE,
      changes: 0,
      released: { events: [], messages: [] },
    });
  });

  // Breaks if a failed write stops the part or goes untold.
  it('save_FailureLogged', async () => {
    const part = await startPart({ rows: ['r1', 'r2'] });
    vi.spyOn(part.harness.files, 'write').mockRejectedValueOnce(
      new Error('disk full'),
    );

    await part.call('toggleManager', 'r1');
    await part.call('toggleManager', 'r2');
    await flush();

    const both = {
      managers: {
        r1: { answersForms: false, workerRules: '' },
        r2: { answersForms: false, workerRules: '' },
      },
      workers: {},
    };
    expect({
      failures: part
        .lines()
        .filter((line) => line === 'managers.json not written: disk full')
        .length,
      slot: part.slot(),
    }).toEqual({ failures: 1, slot: both });
    expect(savedState(await part.fileAfterStop())).toEqual(both);
  });

  it.each([
    {
      given: 'a plain row tagged',
      run: (part: Part) => part.call('toggleManager', 'p'),
      lines: ['manager tagged: Plain'],
    },
    {
      given: 'a manager with one worker untagged',
      run: async (part: Part) => {
        await part.call('toggleManager', 'm');
        await part.call('attach', 'w', 'm');
        await part.call('toggleManager', 'm');
      },
      lines: [
        'manager tagged: Docs',
        'worker attached: Fix login → Docs',
        'manager untagged: Docs, released 1',
      ],
    },
    {
      given: 'a worker detached',
      run: async (part: Part) => {
        await part.call('toggleManager', 'm');
        await part.call('attach', 'w', 'm');
        await part.call('attach', 'w', null);
      },
      lines: [
        'manager tagged: Docs',
        'worker attached: Fix login → Docs',
        'worker detached: Fix login',
      ],
    },
    {
      given: 'the answers switch flipped twice',
      run: async (part: Part) => {
        await part.call('toggleManager', 'm');
        await part.call('toggleAnswers', 'm');
        await part.call('toggleAnswers', 'm');
      },
      lines: [
        'manager tagged: Docs',
        'answers forms on: Docs',
        'answers forms off: Docs',
      ],
    },
    {
      given: 'a launch by a manager',
      run: async (part: Part) => {
        await part.call('toggleManager', 'm');
        await part.emit(
          'chat.sessionOpened',
          openedEvent('n', { startedBy: 'm' }),
        );
      },
      lines: [
        'manager tagged: Docs',
        'worker linked at launch: New work → Docs',
      ],
    },
    {
      given: 'a manager with one worker closed',
      run: async (part: Part) => {
        await part.call('toggleManager', 'm');
        await part.call('attach', 'w', 'm');
        await part.emit('sessions.closed', { sessionId: 'm' });
      },
      lines: [
        'manager tagged: Docs',
        'worker attached: Fix login → Docs',
        'manager closed: Docs, released 1',
      ],
    },
    {
      given: 'a worker closed',
      run: async (part: Part) => {
        await part.call('toggleManager', 'm');
        await part.call('attach', 'w', 'm');
        await part.emit('sessions.closed', { sessionId: 'w' });
      },
      lines: [
        'manager tagged: Docs',
        'worker attached: Fix login → Docs',
        'worker closed: Fix login',
      ],
    },
    {
      given: 'a worker tagged as a manager',
      run: async (part: Part) => {
        await part.call('toggleManager', 'm');
        await part.call('attach', 'w', 'm');
        await part.call('toggleManager', 'w');
      },
      lines: [
        'manager tagged: Docs',
        'worker attached: Fix login → Docs',
        'worker detached: Fix login',
        'manager tagged: Fix login',
      ],
    },
  ])('channel_Success: $given', async (test) => {
    const part = await startPart({ rows: ROWS });
    // A tag then sets no model or effort, so the log holds the managers lines alone.
    part.harness.pushSettings({
      layout: 'default',
      model: '',
      effort: '',
      stallMinutes: 30,
    });

    await test.run(part);

    expect(part.lines()).toEqual(test.lines);
  });

  it.each([
    {
      given: 'a manager, its row gone',
      rows: ['r1'],
      file: {
        managers: { gone: { answersForms: false, workerRules: '' } },
        workers: {},
      },
      state: EMPTY_MANAGERS_STATE,
    },
    {
      given: "a connected worker's link, its row gone",
      rows: ['m'],
      file: {
        managers: { m: { answersForms: false, workerRules: '' } },
        workers: { c: 'm' },
      },
      state: {
        managers: { m: { answersForms: false, workerRules: '' } },
        workers: {},
      },
    },
  ])('restore_DropsGoneRows: $given', async (test) => {
    const part = await startPart({
      rows: test.rows,
      file: JSON.stringify(test.file),
    });
    await flush();

    part.restored.resolve();
    await flush();

    expect({ slot: part.slot(), lines: part.lines() }).toEqual({
      slot: test.state,
      lines: ['dropped 1 links of rows gone since the last run'],
    });
    expect(savedState(await part.fileAfterStop())).toEqual(test.state);
  });

  // Breaks if the demo's links reach the file, the demo shows a real manager, a page call changes a demo row, a demo
  // row's close releases, or the dispose leaves the demo links published or the real ones gone.
  it('demo_PublishedNeverSaved', async () => {
    const part = await startPart({
      rows: [...ROWS, ...DEMO_ROWS],
      file: JSON.stringify(LINKED),
    });
    await flush();

    const stage = await part.enterDemo();
    const withDemo = part.slot();
    await expect(part.call('toggleManager', 'd1')).rejects.toThrow(
      'Auri Build Master is a demo session',
    );
    await expect(part.call('attach', 'p', 'd5')).rejects.toThrow(
      'Agent Docs Audit is a demo session',
    );
    await part.emit('sessions.closed', { sessionId: 'd1' });
    const afterClose = { slot: part.slot(), released: part.released() };
    stage.dispose();
    const afterDispose = part.slot();

    const demoLinked: ManagersState = {
      managers: {
        d1: { answersForms: false, workerRules: '' },
        d5: { answersForms: true, workerRules: '' },
      },
      workers: { d2: 'd1', d3: 'd1', d4: 'd1', d6: 'd5' },
    };
    expect({
      stage: stage.sessions,
      withDemo,
      afterClose,
      afterDispose,
    }).toEqual({
      stage: { boss: 'd1', audit: 'd5' },
      withDemo: demoLinked,
      afterClose: {
        slot: demoLinked,
        released: { events: [], messages: [] },
      },
      afterDispose: LINKED,
    });
    expect(savedState(await part.fileAfterStop())).toEqual(LINKED);
  });

  // Breaks if `chat.turnFinished` is not wired to the stop report.
  it('stopReport_TurnFinishedOfAWorker_SendsItsManager', async () => {
    const part = await startPart({
      rows: ['m', 'w'],
      file: JSON.stringify(LINKED),
    });
    await flush();
    part.state
      .publish(chatSessionSlot)
      .set('m', { running: true } as ChatSessionInfo);
    part.state.publish(chatEntriesSlot).put('w', {
      kind: 'assistant',
      id: 'reply-1',
      at: 0,
      agentId: MAIN_AGENT_ID,
      text: 'Done.',
      streaming: false,
      raw: [],
    });

    await part.emit('chat.turnFinished', { sessionId: 'w', how: 'idle' });

    expect(part.intoTurn).toEqual([
      ['m', expect.stringMatching(/^Worker "[\s\S]*\n> Done\.\n/)],
    ]);
  });

  // Breaks if `chat.turnFinished` is not wired to the review reminder, or a user's stop does not hold the manager
  // before the reminder is sent, so the reminder undoes the stop.
  it.each<{ given: string; stopped: boolean; reminded: number }>([
    { given: 'a finished turn', stopped: false, reminded: 1 },
    { given: 'a stopped turn', stopped: true, reminded: 0 },
  ])('reviewReminder_TurnFinishedOfAManager: $given', async (row) => {
    const part = await startPart({
      rows: ['m', 'w'],
      file: JSON.stringify(LINKED),
    });
    await flush();
    part.state.publish(formsHeldSlot).set('w', [
      {
        roundId: 'r1',
        presentIn: 'm',
        stop: 'before-user',
        heading: 'Pick a name',
        handedOffTurn: 4,
      },
    ]);

    await part.emit('chat.turnFinished', {
      sessionId: 'm',
      how: 'idle',
      turn: 4,
      stopped: row.stopped,
    });

    expect(part.intoTurn).toEqual(
      Array.from({ length: row.reminded }, () => [
        'm',
        expect.stringMatching(
          /^Worker forms wait for your review: "Pick a name" from [^(]+\(round_id r1\)\./,
        ),
      ]),
    );
  });

  // Breaks if the start does not seed the review reminder once the load and chat's restore settle.
  it('reviewReminder_FormHeldAtStart_SendsItAfterTheRestore', async () => {
    const part = await startPart({
      rows: ['m', 'w'],
      file: JSON.stringify(LINKED),
    });
    await flush();
    part.state.publish(formsHeldSlot).set('w', [
      {
        roundId: 'r1',
        presentIn: 'm',
        stop: 'before-user',
        heading: 'Pick a name',
        handedOffTurn: 4,
      },
    ]);
    const beforeRestore = part.intoTurn.length;

    part.restored.resolve();
    await flush();

    expect({ beforeRestore, intoTurn: part.intoTurn }).toEqual({
      beforeRestore: 0,
      intoTurn: [
        [
          'm',
          expect.stringMatching(
            /^Worker forms wait for your review: "Pick a name" from [^(]+\(round_id r1\)\./,
          ),
        ],
      ],
    });
  });

  // Breaks if the send rule is not registered, names a worker or a demo manager, or outlives the part.
  it('sendsAtOnce_ManagerRow_RuleTrue', async () => {
    const part = await startPart({
      rows: [...ROWS, ...DEMO_ROWS],
      file: JSON.stringify(LINKED),
    });
    await flush();
    await part.enterDemo();
    const rules = part.atOnceRules.filter(({ disposed }) => !disposed);
    const sendsAtOnce = (rowId: string) =>
      rules.some(({ rule }) => rule(rowId));
    const rows = {
      manager: sendsAtOnce('m'),
      worker: sendsAtOnce('w'),
      demoManager: sendsAtOnce('d1'),
    };

    await part.harness.stop();

    expect({
      registered: rules.length,
      rows,
      disposedAtStop: rules.every(({ disposed }) => disposed),
    }).toEqual({
      registered: 1,
      rows: { manager: true, worker: false, demoManager: false },
      disposedAtStop: true,
    });
  });

  // Breaks if a worker's clear is not wired to drop its last report, so the same stop after it is taken for a repeat.
  // A close also unlinks the worker, so only the clear shows here.
  it('stopReport_AfterAClear_SendsTheSameStopAgain', async () => {
    const part = await startPart({
      rows: ['m', 'w'],
      file: JSON.stringify(LINKED),
    });
    await flush();
    part.state
      .publish(chatSessionSlot)
      .set('m', { running: true } as ChatSessionInfo);

    await part.emit('chat.turnFinished', { sessionId: 'w', how: 'idle' });
    await part.emit('chat.sessionCleared', { sessionId: 'w' });
    await part.emit('chat.turnFinished', { sessionId: 'w', how: 'idle' });

    expect(part.intoTurn.length).toBe(2);
  });

  // Breaks if a held worker's stall timer is not wired to the plugin's timers or the `stallMinutes` setting.
  it('stopReport_HeldEndPastTheStallTime_SendsAStallReport', async () => {
    const part = await startPart({
      rows: ['m', 'w'],
      file: JSON.stringify(LINKED),
    });
    await flush();
    const sessions = part.state.publish(chatSessionSlot);
    sessions.set('m', { running: true } as ChatSessionInfo);
    sessions.set('w', {
      running: true,
      activity: 'idle',
      background: 1,
    } as ChatSessionInfo);

    await part.emit('chat.turnFinished', { sessionId: 'w', how: 'idle' });
    part.harness.advance(30 * 60_000 - 1);
    await flush();
    const sentBeforeTheStallTime = part.intoTurn.length;
    part.harness.advance(1);
    await flush();

    expect({ sentBeforeTheStallTime, intoTurn: part.intoTurn }).toEqual({
      sentBeforeTheStallTime: 0,
      intoTurn: [['m', expect.stringContaining('waits past the stall time')]],
    });
  });

  // Manager `m` with worker `w`, as `LINKED` saved with `savedList` as m's list; `saved` is the notifications the file
  // holds after the stop, `unwritten` when nothing rewrote the file. The harness clock reads 0.
  it.each<{
    given: string;
    savedList?: ManagerNotification[];
    run: (part: Part) => Promise<unknown>;
    slot: Record<string, ManagerNotification[]>;
    saved: Record<string, ManagerNotification[]> | 'unwritten';
  }>([
    {
      given: 'a notice to a manager',
      run: (part) => part.emit('chat.noticeSent', NOTICE_TO_M),
      slot: { m: [SENT_ITEM] },
      saved: { m: [SENT_ITEM] },
    },
    {
      given: 'a notice to a worker',
      run: (part) =>
        part.emit('chat.noticeSent', { ...NOTICE_TO_M, sessionId: 'w' }),
      slot: {},
      saved: 'unwritten',
    },
    {
      given: 'a notice taken in',
      run: async (part) => {
        await part.emit('chat.noticeSent', NOTICE_TO_M);
        await part.emit('chat.noticeTakenIn', {
          sessionId: 'm',
          noticeId: NOTICE.id,
        });
      },
      slot: { m: [{ ...SENT_ITEM, takenIn: true }] },
      saved: { m: [{ ...SENT_ITEM, takenIn: true }] },
    },
    {
      given: 'a turn notices alone started, ended with a reply',
      run: async (part) => {
        await part.emit('chat.noticeSent', NOTICE_TO_M);
        await part.emit('chat.noticeTakenIn', {
          sessionId: 'm',
          noticeId: NOTICE.id,
        });
        await part.emit('chat.turnFinished', {
          sessionId: 'm',
          how: 'idle',
          turn: 1,
          noticesOnly: true,
          noticeTurnReply: 'Merged it.',
        });
      },
      slot: { m: [{ ...SENT_ITEM, takenIn: true, reply: 'Merged it.' }] },
      saved: { m: [{ ...SENT_ITEM, takenIn: true, reply: 'Merged it.' }] },
    },
    {
      given: "a turn the user's message joined, ended with a reply",
      run: async (part) => {
        await part.emit('chat.noticeSent', NOTICE_TO_M);
        await part.emit('chat.noticeTakenIn', {
          sessionId: 'm',
          noticeId: NOTICE.id,
        });
        await part.emit('chat.turnFinished', {
          sessionId: 'm',
          how: 'idle',
          turn: 1,
          noticesOnly: false,
          noticeTurnReply: null,
        });
      },
      slot: { m: [{ ...SENT_ITEM, takenIn: true }] },
      saved: { m: [{ ...SENT_ITEM, takenIn: true }] },
    },
    {
      given: 'a take-in of a notice the list lacks',
      savedList: [SENT_ITEM],
      run: (part) =>
        part.emit('chat.noticeTakenIn', { sessionId: 'm', noticeId: 'other' }),
      slot: { m: [SENT_ITEM] },
      saved: 'unwritten',
    },
    {
      given: 'a notice to a demo manager',
      run: async (part) => {
        await part.enterDemo();
        await part.emit('chat.noticeSent', { ...NOTICE_TO_M, sessionId: 'd1' });
      },
      slot: {},
      saved: 'unwritten',
    },
    {
      given: 'the manager untagged',
      run: async (part) => {
        await part.emit('chat.noticeSent', NOTICE_TO_M);
        await part.call('toggleManager', 'm');
      },
      slot: {},
      saved: {},
    },
    {
      given: 'a load with a saved list',
      savedList: [SENT_ITEM],
      run: async () => undefined,
      slot: { m: [SENT_ITEM] },
      saved: 'unwritten',
    },
  ])('notifications_RecordedForManagerRows: $given', async (row) => {
    const fileText = JSON.stringify(
      row.savedList === undefined
        ? LINKED
        : { ...LINKED, notifications: { m: row.savedList } },
    );
    const part = await startPart({
      rows: [...ROWS, ...DEMO_ROWS],
      file: fileText,
    });
    await flush();

    await row.run(part);

    const slot = part.notifications();
    const text = await part.fileAfterStop();
    expect({
      slot,
      saved: text === fileText ? 'unwritten' : savedNotifications(text),
    }).toEqual({ slot: row.slot, saved: row.saved });
  });

  // Breaks if a manager's row is not chat-only, a worker's or a demo manager's is, an untag keeps it chat-only, or a
  // publish leaves chat's answers stale.
  it('chatOnly_FollowsTheManagers', async () => {
    const part = await startPart({
      rows: [...ROWS, ...DEMO_ROWS],
      file: JSON.stringify(LINKED),
    });
    await flush();
    const loaded = {
      m: part.isChatOnly('m'),
      w: part.isChatOnly('w'),
      changed: part.chatOnlyChanges() > 0,
    };

    let changes = part.chatOnlyChanges();
    const stage = await part.enterDemo();
    const inDemo = {
      d1: part.isChatOnly('d1'),
      changed: part.chatOnlyChanges() > changes,
    };
    stage.dispose();

    changes = part.chatOnlyChanges();
    await part.call('toggleManager', 'm');
    const untagged = {
      m: part.isChatOnly('m'),
      changed: part.chatOnlyChanges() > changes,
    };

    expect({ loaded, inDemo, untagged }).toEqual({
      loaded: { m: true, w: false, changed: true },
      inDemo: { d1: false, changed: true },
      untagged: { m: false, changed: true },
    });
  });

  // Breaks if the exemption is not added, reads the demo step's links, or outlives the stop.
  it('makeExemption_Registered', async () => {
    const part = await startPart({
      rows: [...ROWS, ...DEMO_ROWS],
      file: JSON.stringify(LINKED),
    });
    await flush();
    const flows = part.state.publish(workflowFlowsSlot);
    for (const workerId of ['w', 'd2']) {
      flows.set(workerId, {
        workflow: 'p:large',
        stage: 'planReady',
      } as SessionFlow);
    }
    part.state.publish(workflowDeclaredSlot).set('p:large', {
      id: 'p:large',
      pluginName: 'p',
      planFormat: null,
      decl: {
        stages: [{ id: 'planReady', auto: 'clearAndMake' }],
      } as unknown as WorkflowDecl,
    });
    const run: RiskyRun = {
      command: 'workflow.p-large-clearAndMake',
      plugin: 'workflow',
      callerSessionId: 'm',
      callerIsMainAgent: true,
      targetSessionId: 'w',
      arg: undefined,
    };

    const linked = part.riskyReason(run);
    const stage = await part.enterDemo();
    const demo = part.riskyReason({
      ...run,
      callerSessionId: 'd1',
      targetSessionId: 'd2',
    });
    stage.dispose();
    await part.harness.stop();
    const stopped = part.riskyReason(run);

    expect({ linked, demo, stopped }).toEqual({
      linked: expect.stringMatching(
        /^manager "Docs" runs the clearAndMake action of its worker "Fix login"/,
      ),
      demo: null,
      stopped: null,
    });
  });

  // Breaks if the close exemption is not added, reads the demo step's links, or outlives the stop.
  it('closeExemption_Registered', async () => {
    const part = await startPart({
      rows: [...ROWS, ...DEMO_ROWS],
      file: JSON.stringify(LINKED),
    });
    await flush();
    const chatSessions = part.state.publish(chatSessionSlot);
    for (const workerId of ['w', 'd2']) {
      chatSessions.set(workerId, {
        running: true,
        activity: 'idle',
        background: 0,
        compaction: null,
      } as ChatSessionInfo);
    }
    const run: RiskyRun = {
      command: 'sessions.closeSession',
      plugin: 'sessions',
      callerSessionId: 'm',
      callerIsMainAgent: true,
      targetSessionId: 'w',
      arg: undefined,
    };

    const added = part.exemptions.length;
    const answering = part.exemptions.filter(
      (exemption) => exemption(run) !== null,
    ).length;
    const linked = part.riskyReason(run);
    const stage = await part.enterDemo();
    const demo = part.riskyReason({
      ...run,
      callerSessionId: 'd1',
      targetSessionId: 'd2',
    });
    stage.dispose();
    await part.harness.stop();
    const stopped = part.riskyReason(run);

    expect({
      added,
      answering,
      linked,
      demo,
      stopped,
    }).toEqual({
      added: 2,
      answering: 1,
      linked: 'manager "Docs" closes its idle worker "Fix login"',
      demo: null,
      stopped: null,
    });
  });

  // Breaks if a change other than the tag, a restore above all, puts the settings back over the user's later pick,
  // or if `chat.controls` is not heard, or still heard after the stop.
  it.each<{
    given: string;
    // `managers.json` holds `LINKED`: `m` a manager of `w`.
    linked?: true;
    // `chat.controls` of `p` at the start; `m` and `p` hold both roles by default.
    controlsOfP?: SessionControl[];
    settings?: { model: string; effort: string };
    run: (part: Part) => Promise<void>;
    picks: PickCall[];
    // `p`'s controls are published with both roles after the run, with the part running or stopped first.
    publish?: 'live' | 'after stop';
    picksAfterPublish?: PickCall[];
  }>([
    {
      given: 'a plain row tagged',
      run: (part) => part.call('toggleManager', 'p'),
      picks: [
        ['p', 'model', 'fable'],
        ['p', 'effort', 'medium'],
      ],
    },
    {
      given: 'a manager untagged',
      linked: true,
      run: (part) => part.call('toggleManager', 'm'),
      picks: [],
    },
    {
      given: 'a saved manager restored',
      linked: true,
      run: async (part) => {
        part.restored.resolve();
        await flush();
      },
      picks: [],
    },
    {
      given: 'attach and the answers switch',
      linked: true,
      run: async (part) => {
        await part.call('attach', 'p', 'm');
        await part.call('toggleAnswers', 'm');
      },
      picks: [],
    },
    {
      given: 'settings opus and low',
      settings: { model: 'opus', effort: 'low' },
      run: (part) => part.call('toggleManager', 'p'),
      picks: [
        ['p', 'model', 'opus'],
        ['p', 'effort', 'low'],
      ],
    },
    {
      given: 'controls that come after the tag',
      controlsOfP: [],
      run: (part) => part.call('toggleManager', 'p'),
      picks: [],
      publish: 'live',
      picksAfterPublish: [
        ['p', 'model', 'fable'],
        ['p', 'effort', 'medium'],
      ],
    },
    {
      given: 'controls that come after the stop',
      controlsOfP: [],
      run: (part) => part.call('toggleManager', 'p'),
      picks: [],
      publish: 'after stop',
      picksAfterPublish: [],
    },
  ])('tag_AppliesModelAndEffortOnlyOnTheTag: $given', async (row) => {
    const part = await startPart({
      rows: ROWS,
      file: row.linked === true ? JSON.stringify(LINKED) : undefined,
    });
    await flush();
    const controls = publishChat(part, {
      m: BOTH_ROLES,
      p: row.controlsOfP ?? BOTH_ROLES,
    });
    if (row.settings !== undefined) {
      part.harness.pushSettings({
        layout: 'default',
        stallMinutes: 30,
        ...row.settings,
      });
    }

    await row.run(part);
    const picks = [...part.picks];
    if (row.publish === 'after stop') {
      await part.harness.stop();
    }
    if (row.publish !== undefined) {
      controls.set('p', BOTH_ROLES);
      await flush();
    }

    expect({
      picks,
      picksAfterPublish: row.publish === undefined ? undefined : part.picks,
    }).toEqual({ picks: row.picks, picksAfterPublish: row.picksAfterPublish });
  });

  it('unreadableFile_NeverOverwritten', async () => {
    const part = await startPart({ rows: ['r1'], file: 'not json' });
    await flush();

    await part.call('toggleManager', 'r1');

    expect(await part.fileAfterStop()).toBe('not json');
    expect(part.lines()).toContain(
      `managers.json not read: ${MANAGERS_FILE} is not a managers state; this run saves no change`,
    );
  });

  // Breaks if the switch line reads a stale switch, or the route stops carrying the hooks.
  it('route_PresentsAWorkerInItsManager', async () => {
    const part = await startPart({ rows: ROWS });
    const before = part.changes();
    const raised: number[] = [];
    // The worker's first `before-user` line after each call, as a hand-off reads it then.
    const switchLines: (string | null)[] = [];
    const beforeUser: PresenterHookEvent = {
      stop: 'before-user',
      ownerSessionId: 'w',
      presentIn: 'm',
      formId: 'r-1',
      heading: 'Pick one',
    };
    const noLog = () => undefined;

    for (const [method, ...args] of [
      ['toggleManager', 'm'],
      ['attach', 'w', 'm'],
      ['attach', 'w', 'm'],
      ['toggleAnswers', 'm'],
    ] as const) {
      await part.call(method, ...args);
      raised.push(part.changes() - before);
      const route = part.route('w');
      const lines =
        route === null ? [] : hookLines(route.hooks, beforeUser, noLog);
      switchLines.push(lines[0] ?? null);
    }

    expect({
      raised,
      switchLines,
      worker: part.route('w'),
      manager: part.route('m'),
      plain: part.route('p'),
    }).toEqual({
      // The second attach is the same link again and changes nothing.
      raised: [1, 2, 2, 3],
      switchLines: [
        null,
        expect.stringMatching(/^Answers forms switch: off\./),
        expect.stringMatching(/^Answers forms switch: off\./),
        expect.stringMatching(/^Answers forms switch: on\./),
      ],
      worker: { presentIn: 'm', reviews: true, hooks: expect.any(Array) },
      manager: null,
      plain: null,
    });
  });

  it.each([
    {
      given: 'a row sessions does not hold',
      method: 'toggleManager',
      args: ['x'],
      text: 'no session row x',
    },
    {
      given: 'a manager naming itself',
      method: 'attach',
      args: ['m', 'm'],
      text: 'Docs cannot be its own manager',
    },
    {
      given: 'a manager attached as a worker',
      method: 'attach',
      args: ['m', 'n'],
      text: 'Docs is a manager, and a manager cannot be a worker',
    },
    {
      given: 'a worker named as the manager',
      method: 'attach',
      args: ['p', 'w'],
      text: 'Fix login is not a manager',
    },
    {
      given: 'the answers switch of a plain row',
      method: 'toggleAnswers',
      args: ['p'],
      text: 'Plain is not a manager',
    },
  ])('channel_Refusals: $given', async ({ method, args, text }) => {
    const part = await startPart({ rows: ROWS });
    await part.call('toggleManager', 'm');
    await part.call('attach', 'w', 'm');

    await expect(part.call(method, ...args)).rejects.toThrow(text);

    expect({ slot: part.slot(), lastLine: part.lines().at(-1) }).toEqual({
      slot: LINKED,
      lastLine: `${method} refused: ${text}`,
    });
  });

  // Breaks if the reader misses a linked worker or its manager's rules, misses a launch before its link lands, or
  // gives a manager or an unlinked row a note.
  it.each([
    { given: 'a linked worker', rowId: 'w', startedBy: null, noted: true },
    {
      given: 'a row a manager launched, before its link lands',
      rowId: 'n',
      startedBy: 'm',
      noted: true,
    },
    {
      given: 'a row a plain row launched',
      rowId: 'n',
      startedBy: 'p',
      noted: false,
    },
    { given: 'a manager', rowId: 'm', startedBy: null, noted: false },
    { given: 'an unlinked row', rowId: 'p', startedBy: null, noted: false },
  ])(
    'rowInstructions_WorkerNote: $given',
    async ({ rowId, startedBy, noted }) => {
      const part = await startPart({
        rows: ROWS,
        file: JSON.stringify(LINKED_WITH_RULES),
      });
      await flush();

      expect(part.rowNote({ rowId, startedBy })).toBe(
        noted ? workerNote({ title: 'Docs', rowId: 'm', rules: RULES }) : null,
      );
    },
  );

  // Breaks if a tool loses its reporting mark, so a call counts as the turn's own work, or its main-agent-only mark.
  it.each(['set_worker_rules', 'move_on'])(
    'start_MarksTheToolAsReporting: %s',
    async (name) => {
      const part = await startPart({
        rows: ROWS,
        file: JSON.stringify(LINKED),
      });

      expect(part.toolOptions(name)).toEqual({
        mainAgentOnly: true,
        turnRoles: { [name]: 'reports' },
      });
    },
  );

  // Breaks if a user's stop of a real manager does not hold it, or a stop of a worker or a demo manager, or a turn
  // that was not stopped, does.
  it.each<{
    given: string;
    sessionId: string;
    stopped: boolean;
    holds: string[];
  }>([
    {
      given: 'a stopped real manager',
      sessionId: 'm',
      stopped: true,
      holds: ['m'],
    },
    {
      given: 'a real manager not stopped',
      sessionId: 'm',
      stopped: false,
      holds: [],
    },
    { given: 'a stopped worker', sessionId: 'w', stopped: true, holds: [] },
    {
      given: 'a stopped demo manager',
      sessionId: 'd1',
      stopped: true,
      holds: [],
    },
  ])('turnFinished_HoldsOnlyAStoppedRealManager: $given', async (row) => {
    const part = await startPart({ rows: ROWS, file: JSON.stringify(LINKED) });
    await flush();
    await part.enterDemo();

    await part.emit('chat.turnFinished', {
      sessionId: row.sessionId,
      how: 'idle',
      turn: 2,
      stopped: row.stopped,
    });

    expect(part.holds).toEqual(row.holds);
  });

  // Breaks if the page's Move on, the move_on tool or untagging the manager does not release the manager's hold, or the
  // page's releases a row that is no manager.
  it.each<{
    given: string;
    moveOn: (part: Part) => Promise<unknown>;
    resolves: unknown;
    releases: string[];
  }>([
    {
      given: "the page's moveOn on a manager",
      moveOn: (part) => part.call('moveOn', 'm'),
      resolves: undefined,
      releases: ['m'],
    },
    {
      given: 'the move_on tool of a manager',
      moveOn: (part) => part.callTool('m', 'move_on', {}),
      resolves: {
        content: [
          {
            type: 'text',
            text: 'Moved on: 2 waiting items arrive oldest first after this turn.',
          },
        ],
      },
      releases: ['m'],
    },
    {
      given: 'untagging the manager',
      moveOn: (part) => part.call('toggleManager', 'm'),
      resolves: undefined,
      releases: ['m'],
    },
    {
      given: "the page's moveOn on a worker",
      moveOn: (part) =>
        part.call('moveOn', 'w').catch((error: Error) => error.message),
      resolves: 'Fix login is not a manager',
      releases: [],
    },
  ])('moveOn_ReleasesTheManagersHold: $given', async (row) => {
    const part = await startPart({ rows: ROWS, file: JSON.stringify(LINKED) });
    await flush();

    const result = await row.moveOn(part);

    expect({ result, releases: part.releases }).toEqual({
      result: row.resolves,
      releases: row.releases,
    });
  });

  // Breaks if the tool is not contributed, its rules miss the slot or the file, or its count reads the wrong state.
  it('setWorkerRules_CommitsAndCountsWorkers', async () => {
    const part = await startPart({ rows: ROWS, file: JSON.stringify(LINKED) });
    await flush();

    const result = await part.callTool('m', 'set_worker_rules', {
      rules: RULES,
    });

    expect({
      result,
      slot: part.slot(),
      lastLine: part.lines().at(-1),
    }).toEqual({
      result: {
        content: [{ type: 'text', text: 'Set the rules for 1 workers.' }],
      },
      slot: LINKED_WITH_RULES,
      lastLine: 'worker rules set: Docs',
    });
    expect(savedState(await part.fileAfterStop())).toEqual(LINKED_WITH_RULES);
  });

  // Breaks if a change does not reach the link notes, the launch link sends the note its start already carried, a
  // resting worker's note is not owed to its next turn-starting write, or a closed worker, running or resting, is sent
  // or kept a release line.
  it('linkNotes_WorkersHearAttachAndRulesNotTheLaunchLinkOrTheirClose', async () => {
    const part = await startPart({ rows: ROWS });
    part.harness.pushSettings({
      layout: 'default',
      model: '',
      effort: '',
      stallMinutes: 30,
    });
    const chatSessions = part.state.publish(chatSessionSlot);
    for (const rowId of ['w', 'n']) {
      chatSessions.set(rowId, { running: true } as ChatSessionInfo);
    }

    await part.call('toggleManager', 'm');
    await part.emit('chat.sessionOpened', openedEvent('n', { startedBy: 'm' }));
    await part.call('attach', 'w', 'm');
    await part.callTool('m', 'set_worker_rules', { rules: RULES });
    await part.call('attach', 'p', 'm');
    await flush();
    const owedAtAttach = part.sendPrefix('p');
    // `p` rests, owed a release line, then closes; `n` runs and closes.
    await part.call('attach', 'p', null);
    await part.emit('sessions.closed', { sessionId: 'p' });
    await part.emit('sessions.closed', { sessionId: 'n' });

    expect({
      sent: part.intoTurn,
      owed: [owedAtAttach, part.sendPrefix('p')],
    }).toEqual({
      sent: [
        ['w', workerNote({ title: 'Docs', rowId: 'm', rules: '' })],
        ['n', workerNote({ title: 'Docs', rowId: 'm', rules: RULES })],
        ['w', workerNote({ title: 'Docs', rowId: 'm', rules: RULES })],
      ],
      owed: [workerNote({ title: 'Docs', rowId: 'm', rules: RULES }), null],
    });
  });

  // Breaks if an idle worker whose process runs is sent the note as a message that wakes it, instead of owed it for
  // its next turn-starting write.
  it('linkNotes_IdleWorkerWithProcessUpHearsAtItsNextTurn', async () => {
    const part = await startPart({ rows: ROWS });
    part.harness.pushSettings({
      layout: 'default',
      model: '',
      effort: '',
      stallMinutes: 30,
    });
    part.state
      .publish(chatSessionSlot)
      .set('p', { running: true, activity: 'idle' } as ChatSessionInfo);

    await part.call('toggleManager', 'm');
    await part.call('attach', 'p', 'm');
    await flush();

    expect({ atOnce: part.intoTurn, owed: part.sendPrefix('p') }).toEqual({
      atOnce: [],
      owed: workerNote({ title: 'Docs', rowId: 'm', rules: '' }),
    });
  });

  // Breaks if the wiring drops the send prefix reader, or a `/clear` leaves the worker owed the note its fresh
  // process already carried in its row instructions.
  it('linkNotes_ClearDropsWhatIsOwed', async () => {
    const part = await startPart({ rows: ROWS });
    part.harness.pushSettings({
      layout: 'default',
      model: '',
      effort: '',
      stallMinutes: 30,
    });

    await part.call('toggleManager', 'm');
    await part.call('attach', 'p', 'm');
    await part.emit('chat.sessionCleared', {
      sessionId: 'p',
      oldHostSessionId: 'host-p',
      newHostSessionId: 'host-p-2',
      projectDir: '/projects/p',
      profile: 'work',
      titles: { user: TITLES.p ?? null, agent: null, firstMessage: null },
      sent: true,
    });

    expect(part.sendPrefix('p')).toBeNull();
  });

  // Breaks if the slot misses a tagged manager's ledger, or keeps its key after the untag.
  it('initiatives_TaggedManagerGetsItsLedgerUntilUntagged', async () => {
    const part = await startPart({ rows: ROWS });
    part.harness.pushSettings({
      layout: 'default',
      model: '',
      effort: '',
      stallMinutes: 30,
    });
    await scriptDocsLedger(part, [ledgerItem('I1', 'in progress')]);
    const initiatives = part.harness.state.read(
      managersInitiativesSlot,
      'test',
    );

    await part.call('toggleManager', 'm');
    const tagged = [...initiatives.all()];
    await part.call('toggleManager', 'm');

    expect({ tagged, untagged: [...initiatives.all()] }).toEqual({
      tagged: [
        [
          'm',
          [
            {
              id: 'I1',
              text: 'Write the guide',
              title: null,
              state: 'in progress',
              owner: 'Fix login',
              waits: null,
              updated: '2026-12-02T10:00:00Z',
            },
          ],
        ],
      ],
      untagged: [],
    });
  });

  // Breaks if a manager loses its base after a restart, an untagged row keeps it, a worker gets one, a round another
  // row reviews moves it, an unchanged base is set again, or the demo's managers keep theirs after the demo.
  it.each<{
    given: string;
    rows?: readonly string[];
    file?: ManagersState;
    run: (part: Part) => Promise<unknown> | void;
    calls: BaseCall[];
  }>([
    {
      given: 'managers.json read sets it on every manager',
      file: {
        managers: {
          m: { answersForms: false, workerRules: '' },
          n: { answersForms: false, workerRules: '' },
        },
        workers: { w: 'm' },
      },
      run: () => undefined,
      calls: [
        ['m', MANAGING],
        ['n', MANAGING],
      ],
    },
    {
      given: 'tag sets the base',
      run: (part) => part.call('toggleManager', 'n'),
      calls: [
        ['m', MANAGING],
        ['n', MANAGING],
      ],
    },
    {
      given: 'untag clears it',
      run: (part) => part.call('toggleManager', 'm'),
      calls: [
        ['m', MANAGING],
        ['m', null],
      ],
    },
    {
      given: 'an initiatives change resets it',
      run: (part) =>
        scriptDocsLedger(part, [
          ledgerItem('I1', 'in progress', { kind: 'answer', text: null }),
          ledgerItem('I2', 'done'),
        ]),
      calls: [
        ['m', MANAGING],
        ['m', { ...MANAGING, needYou: 1 }],
      ],
    },
    {
      given: 'a round it reviews moves it to reviewing',
      run: (part) =>
        part.state.publish(formsHeldSlot).set('w', [
          {
            roundId: 'r1',
            presentIn: 'm',
            stop: 'after-user',
            heading: 'Pick a name',
            handedOffTurn: null,
          },
        ]),
      calls: [
        ['m', MANAGING],
        ['m', REVIEWING],
      ],
    },
    {
      given: 'a held round for another row does not move it',
      run: (part) =>
        part.state.publish(formsHeldSlot).set('p', [
          {
            roundId: 'r1',
            presentIn: 'n',
            stop: 'before-user',
            heading: 'Pick a name',
            handedOffTurn: null,
          },
        ]),
      calls: [['m', MANAGING]],
    },
    {
      given: 'an unchanged base is not set again',
      run: (part) => {
        part.rows.set('w', sessionRow('w', 'Renamed'));
        part.rows.set('m', sessionRow('m', 'Docs'));
      },
      calls: [['m', MANAGING]],
    },
    {
      given: 'a worker row gets none',
      run: (part) => part.call('attach', 'p', 'm'),
      calls: [['m', MANAGING]],
    },
    {
      given: 'a demo manager gets one and loses it with the demo state',
      rows: [...ROWS, ...DEMO_ROWS],
      run: async (part) => {
        const stage = await part.enterDemo();
        stage.dispose();
      },
      calls: [
        ['m', MANAGING],
        ['d1', MANAGING],
        ['d5', MANAGING],
        ['d1', null],
        ['d5', null],
      ],
    },
  ])('managerBase_SetOnItsChanges: $given', async (test) => {
    const part = await startPart({
      rows: test.rows ?? ROWS,
      file: JSON.stringify(test.file ?? LINKED),
    });
    part.harness.pushSettings({
      layout: 'default',
      model: '',
      effort: '',
      stallMinutes: 30,
    });
    await flush();

    await test.run(part);

    expect(part.baseCalls()).toEqual(test.calls);
  });

  // Breaks if a manager whose row needs the user is not on `waiting`, a row that stops needing the user stays there, an
  // activity ranked under Needs you hides it or another top activity counts as it, a worker's Needs you moves a base,
  // a row tagged or re-tagged while it needs the user misses it, or a restart misses a Needs you already held.
  it.each<{
    given: string;
    run: (
      part: Part,
      activities: KeyedSlotWriter<RowActivitySource[]>,
    ) => Promise<unknown>;
    calls: BaseCall[];
  }>([
    {
      given: 'Needs you moves the manager to waiting and its end back',
      run: async (_part, activities) => {
        activities.set('m', [NEEDS_YOU_SOURCE]);
        activities.delete('m');
      },
      calls: [
        ['m', MANAGING],
        ['m', WAITING],
        ['m', MANAGING],
      ],
    },
    {
      given: 'a lower activity set later leaves it waiting',
      run: async (_part, activities) => {
        activities.set('m', [NEEDS_YOU_SOURCE, AT_MANAGER_SOURCE]);
      },
      calls: [
        ['m', MANAGING],
        ['m', WAITING],
      ],
    },
    {
      given: 'another top activity is not waiting',
      run: async (_part, activities) => {
        activities.set('m', [AT_MANAGER_SOURCE]);
      },
      calls: [['m', MANAGING]],
    },
    {
      given: "a worker's Needs you moves no base",
      run: async (_part, activities) => {
        activities.set('w', [NEEDS_YOU_SOURCE]);
      },
      calls: [['m', MANAGING]],
    },
    {
      given: 'a row tagged while it needs you starts on waiting',
      run: async (part, activities) => {
        activities.set('p', [NEEDS_YOU_SOURCE]);
        await part.call('toggleManager', 'p');
      },
      calls: [
        ['m', MANAGING],
        ['p', WAITING],
      ],
    },
    {
      given: 'an untag takes the base off and a re-tag reads the row again',
      run: async (part, activities) => {
        activities.set('m', [NEEDS_YOU_SOURCE]);
        await part.call('toggleManager', 'm');
        await part.call('toggleManager', 'm');
      },
      calls: [
        ['m', MANAGING],
        ['m', WAITING],
        ['m', null],
        ['m', WAITING],
      ],
    },
    {
      given: 'a restart reads the held Needs you with no new write',
      run: async (part, activities) => {
        activities.set('m', [NEEDS_YOU_SOURCE]);
        await part.harness.restart();
        await flush();
      },
      calls: [
        ['m', MANAGING],
        ['m', WAITING],
        ['m', null],
        ['m', WAITING],
      ],
    },
  ])('waiting_FollowsTheManagerRowsActivity: $given', async (test) => {
    const part = await startPart({ rows: ROWS, file: JSON.stringify(LINKED) });
    part.harness.pushSettings({
      layout: 'default',
      model: '',
      effort: '',
      stallMinutes: 30,
    });
    await flush();
    const activities = part.state.publish(sessionsActivitySlot);

    await test.run(part, activities);

    expect(part.baseCalls()).toEqual(test.calls);
  });

  // Breaks if a stop leaves `managers.seed` waiting on a row's host session id, so the drive's run never ends.
  it('seed_StopWhileItWaitsOnAHostSessionId_Rejects', async () => {
    const part = await startPart({ drive: true });
    const seeded = Promise.resolve(part.harness.drive!.run('seed', {})).then(
      () => 'resolved',
      (error: Error) => error.message,
    );
    await flush();

    await part.harness.stop();

    expect(await seeded).toBe('managers stopped');
  });
});
