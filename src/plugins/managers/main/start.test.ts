import { describe, expect, it, vi } from 'vitest';
import type { DemoMainContext, DemoMainStep } from '../../../contracts/demo';
import { readIfPresent } from '../../../contracts/files';
import type { PresenterHookEvent } from '../../../contracts/presenter-route';
import type { ProcessResult } from '../../../contracts/processes';
import type { KeyedSlotWriter } from '../../../contracts/state';
import { createDemoStepRegistry } from '../../../shared/demo-step-registry';
import type { FakeProcesses } from '../../../shared/fake-processes';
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
  checksMainKey,
  type ChecksMainExports,
  type SessionCommit,
  type SessionCommits,
} from '../../checks/contract';
import { MAIN_AGENT_ID, type SessionControl } from '../../../contracts/agent';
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
  type LaunchCheck,
  type LaunchCheckInput,
  type PinnedBlock,
  type SendPrefix,
} from '../../chat/contract';
import { appNoteBlock } from '../../../shared/app-note';
import { HOLD_REMINDER_HOOK, heldNote, holdReminderText } from './hold-note';
import {
  formsCardsSlot,
  formsHeldSlot,
  formsMainKey,
} from '../../forms/contract';
import {
  type MailKind,
  type MailMessage,
  type MessageSuffix,
  mailboxMainKey,
  type Receipt,
  type RowMail,
  type SendRequest,
} from '../../mailbox/contract';
import {
  type AgentSession,
  type ContributeToolsOptions,
  type HookHandler,
  type MarkOptions,
  NEEDS_YOU_ACTIVITY,
  type PresenterRoute,
  type RowActivitySource,
  type SessionInfo,
  type SessionRow,
  sessionsActivitySlot,
  sessionsMainKey,
  sessionsRowsSlot,
  type ToolDefinition,
  type ToolSession,
} from '../../sessions/contract';
import {
  type DeclaredWorkflow,
  type FlowBase,
  MANAGER_WORKFLOW_ID,
  type FoldEvent,
  type PlanProgress,
  type SessionFlow,
  type StageReview,
  sampleFlow,
  type WorkflowObserver,
  type LaunchLinkReader,
  workflowDeclaredSlot,
  workflowFlowsSlot,
  workflowMainKey,
} from '../../workflow/contract';
import {
  EMPTY_MANAGERS_STATE,
  type Initiative,
  type ManagersState,
  managersDomainPendingSlot,
  managersDomainsSlot,
  managersInitiativesSlot,
  managersEveryRowSlot,
  managersStateSlot,
} from '../contract';
import { initiativeOf, intakeOpen } from '../contract.test-support';
import { AGENT_GUARD_HOOK } from './agent-guard';
import { COMPLETION_CHECK_HOOK } from './completion-check';
import {
  attachRefusal,
  CARDS_REFUSAL,
  domainPendingNote,
  LAUNCH_REFUSAL,
} from './domain-status';
import { MANAGERS_FILE } from './managers-store';
import { TAGGED_NOTE, UNTAGGED_NOTE } from './role-notes';
import { COALESCE_QUIET_MS } from './coalesced';
import { ROUTE_GATE_HOOK } from './route-gate';
import { managersMainPart } from './start';
import { SILENT_STOP_LINE, STOP_GATE_HOOK } from './stop-gate';
import { workerNote } from './worker-note';

// The board modules whose `dispose` the stop runs, each recorded by name as it is disposed.
const disposals = vi.hoisted(() => [] as string[]);

vi.mock('./board-writer', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./board-writer')>();
  return {
    ...actual,
    createBoardWriter: (
      ...args: Parameters<typeof actual.createBoardWriter>
    ) => {
      const writer = actual.createBoardWriter(...args);
      return {
        ...writer,
        dispose: () => {
          disposals.push('writer');
          writer.dispose();
        },
      };
    },
  };
});

vi.mock('./card-sync', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./card-sync')>();
  return {
    ...actual,
    createCardSync: (...args: Parameters<typeof actual.createCardSync>) => {
      const sync = actual.createCardSync(...args);
      return {
        ...sync,
        dispose: () => {
          disposals.push('cardSync');
          sync.dispose();
        },
      };
    },
  };
});

vi.mock('./initiatives-watch', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./initiatives-watch')>();
  return {
    ...actual,
    createInitiativesWatch: (
      ...args: Parameters<typeof actual.createInitiativesWatch>
    ) => {
      const watch = actual.createInitiativesWatch(...args);
      return {
        ...watch,
        dispose: () => {
          disposals.push('initiativesWatch');
          watch.dispose();
        },
      };
    },
  };
});

vi.mock('./reset-list', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./reset-list')>();
  return {
    ...actual,
    createResetList: (...args: Parameters<typeof actual.createResetList>) => {
      const list = actual.createResetList(...args);
      return {
        dispose: () => {
          disposals.push('resetList');
          list.dispose();
        },
      };
    },
  };
});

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
  managers: { m: { answersForms: false } },
  workers: { w: 'm' },
  ended: {},
};

// What `decision worker-rules <node> --show` prints for each node of the fixtures, and the block each pins.
const HARNESS_RULES = 'Post to Docs first.';
const HARNESS_RULES_BLOCK = `Rules from harness:\n${HARNESS_RULES}`;
const MANAGERS_RULES = 'Never post to a closed predecessor manager row.';
const TIKI_RULES = 'Use the 2292x1329 window.';
const NG_RULES = 'Run the framework tests first.';
const MANAGERS_BLOCK = `Rules from managers:\n${MANAGERS_RULES}`;
const TIKI_BLOCK = `Rules from tiki-smash:\n${TIKI_RULES}`;
const NG_BLOCK = `Rules from ng-framework:\n${NG_RULES}`;

const MANAGING: FlowBase = {
  workflow: MANAGER_WORKFLOW_ID,
  stage: 'managing',
  needYou: 0,
};
const REVIEWING: FlowBase = { ...MANAGING, stage: 'reviewing' };
const WAITING: FlowBase = { ...MANAGING, stage: 'waiting' };

// A worker's flow at plan ready, held for `m`'s review; `review` changes any of its fields.
function heldStageFlow(
  sessionId: string,
  review: Partial<StageReview> = {},
): SessionFlow {
  return sampleFlow(sessionId, `/p/${sessionId}`, {
    workflow: 'p:large',
    stage: 'planReady',
    review: {
      stage: 'planReady',
      state: 'held',
      reviewer: 'm',
      subject: '/p/docs/features/x/plan-x/plan.md',
      heldAt: 1,
      handOff: null,
      ...review,
    },
  });
}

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

// The id of the one `result` message the fake mailbox's `messagesOf` lists for every row until `setMail`.
const RESULT_MAIL_ID = 9;

// The app tools another plugin marks as reaching the user, as the fake sessions answers them beside managers' own marks.
const OTHER_TOOLS_REACHING_USER: ReadonlySet<string> = new Set(['ask_round']);

// The `chat.agentEvent`s of manager `m`'s main agent starting `appTool` and finishing it ok.
function mainCallEvents(
  appTool: string,
  replayed: boolean,
): [string, unknown][] {
  const agentEvent = (event: unknown) => ({
    sessionId: 'm',
    profileDir: null,
    hostSessionId: 'host-m',
    event,
    replayed,
  });
  return [
    [
      'chat.agentEvent',
      agentEvent({
        type: 'toolStarted',
        at: 1,
        agentId: MAIN_AGENT_ID,
        toolUseId: 't1',
        tool: `mcp__plugin_auri_auri__${appTool}`,
        summary: '',
        appTool,
      }),
    ],
    [
      'chat.agentEvent',
      agentEvent({
        type: 'toolFinished',
        at: 2,
        agentId: MAIN_AGENT_ID,
        toolUseId: 't1',
        ok: true,
      }),
    ],
  ];
}

// A fake mailbox call: a `send` as [to, kind, body], a `hold` or a `release` as its row id.
type MailboxCall =
  | ['send', string, MailKind, string]
  | ['hold', string]
  | ['release', string];

type RowReader = Parameters<ChatMainExports['addRowInstructions']>[0];

type ChatOnlyReader = Parameters<ChatMainExports['addChatOnly']>[0];

type RoleListener = Parameters<ChatMainExports['onRoleChanged']>[0];

// The app's pinned rules files under the harness's app folder, and the text `pinnedRules` writes to each.
const PINNED_MANAGER_PATH = '/app/agent-plugin/rules/manager.md';
const PINNED_WORKER_PATH = '/app/agent-plugin/rules/worker-of-manager.md';
const PINNED_MANAGER = '# Manager rules\n\nPass each held form.';
const PINNED_WORKER =
  '# Working for a manager\n\nNever close your own session.';
// What the start hands out for the manager rules: the file's text and the folder it was read from.
const folderLine = '\n\nFiles these rules name are in /app/agent-plugin/rules.';
const PINNED_MANAGER_READ = `${PINNED_MANAGER}${folderLine}`;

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
  extra: {
    startedBy?: string;
    ephemeral?: true;
    launchPicks?: Record<string, string>;
    cards?: string[];
  },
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
  // Each row's saved chat role at the start; a row named nowhere here has none.
  roles?: Record<string, string>;
  // Writes the app's two pinned rules files, each with a newline after its text, then restarts so the start reads them.
  pinnedRules?: boolean;
  openWork?: readonly string[];
  // Chat's `defaultRole`; `worker` when not given.
  defaultRole?: string;
  // The fake chat's `setRole` tells no role listener, as a delivery that has not come yet.
  rolesUnheard?: boolean;
  // The rows of `rows` that are connected (terminal) sessions, which chat does not hold; every other row has a
  // resting `chat.session`.
  connected?: readonly string[];
  // The rows of `rows` whose process is already running, idle, when the part starts.
  running?: readonly string[];
  // Each row's side-bar label, as `sessions.label` gives it; a row named nowhere here has none.
  labels?: Record<string, string>;
  // Each held row's waiting count, as the mailbox's `heldCount` gives it; a row named nowhere here is not held.
  held?: Record<string, number>;
  // The checks' `factsOf`; no roots and no checks when not given.
  factsOf?: ChecksMainExports['factsOf'];
  // The checks' `commitsOf`; everything pushed when not given.
  commitsOf?: ChecksMainExports['commitsOf'];
  // `services.agentEnvironment`; empty when not given.
  environment?: Record<string, string>;
  // Starts as the self-test's run.
  selfTest?: boolean;
  installedVersion?: string;
  devVersion?: string;
  hostSessionIds?: Record<string, string>;
  neverReadsMailOf?: string;
}

const RESTING = { running: false, activity: 'idle' } as ChatSessionInfo;

// The part on the harness over a fake sessions that records each presenter route, counts each `changed()`, answers
// `presenterOf` from the last route and records each tool contribution for `callTool`, and a fake chat whose
// `restored()` settles at `restored.resolve()`, whose `sendIntoTurn` records each message and joins the turn, whose
// `userTyped` gives `m` the one message `yes, push it to origin`, whose `pickControl` records each call in `picks`,
// whose row readers `rowNote` asks, whose launch checks `launchChecks` holds until their dispose and `launchRefusal`
// asks, whose chat-only readers `isChatOnly` asks, counting each `changed()` in
// `chatOnlyChanges`, and a fake mailbox that records each `send`, `hold` and `release` in `mailbox`, in call order,
// each send taken and each release resolving 2, and a fake agent-commands that holds each exemption added until
// its registration's dispose, and a fake workflow that records each `setBase` call in `baseCalls`, and a fake forms
// whose `approvedActions` gives `push main` for form `r` of row `m`. `riskyReason` asks them in the order added, the first
// reason winning. Both `changed()` counts start at 0 after a restart. The fake chat keeps each row's role, records each
// `setRole` call in `setRoles` and tells the role listeners of a change, as `setRole` does for a change another path
// makes, unless `rolesUnheard`, defaults to `defaultRole`, and records each `pinsMoved` row in `pinsMoved`. The
// fake chat's `launch` resolves `launched`, its `close` records each call in `closes`, and its `profileOf` reads the
// row's `chat.session`; the fake sessions' `setTitle` records each call in `titlesSet` and sets the row's user title.
// The fake sessions keeps each hook handler for `askHook`, the fake chat's `notice` records each call in `notices` and
// its `isMailOnlyTurn` is true for every row, the fake forms' `hasOpenForm` reads `openForms`, and the fake mailbox's
// `messagesOf` lists one `result` message from the app, `RESULT_MAIL_ID`, delivered to `m` in turn 1, for every row
// but `neverReadsMailOf`, whose read never settles, until `setMail`, and records each send's `data` by its row in
// `sentData`.
// `enterDemo` enters the live `managers.section` step, its launches handing out `d1`, `d2`, …. `lines` leaves out the
// initiatives watch's `intake` lines, which a start with no `intake` run scripted logs, the standing instructions'
// `decision` lines, which a manager whose ledger is scripted with no `decision` run logs, the decisions in force and
// decision pin lines, which a manager's reads and compactions log, and the manager controls' wait line, which a tagged
// row with no published controls logs.
async function startPart(options: PartOptions = {}) {
  const state = createSlotStore(() => undefined);
  const rows = state.publish(sessionsRowsSlot);
  const chatSessions = state.publish(chatSessionSlot);
  for (const rowId of options.rows ?? []) {
    rows.set(rowId, {
      ...sessionRow(rowId, TITLES[rowId] ?? null),
      hostSessionId: options.hostSessionIds?.[rowId] ?? null,
    });
    if (!(options.connected ?? []).includes(rowId)) {
      chatSessions.set(
        rowId,
        (options.running ?? []).includes(rowId)
          ? ({ running: true, activity: 'idle' } as ChatSessionInfo)
          : RESTING,
      );
    }
  }
  const routes: ((ownerSessionId: string) => PresenterRoute | null)[] = [];
  // Each `sendIntoTurn` call, as [session id, text].
  const intoTurn: [string, string][] = [];
  const mailbox: MailboxCall[] = [];
  // Each send's `data`, as [to, data].
  const sentData: [string, unknown][] = [];
  // The live `holdResults` tests, oldest first, and each `releaseMessage` call, as [id, suffix].
  const holdTests: ((message: MailMessage) => boolean)[] = [];
  const releasedMessages: [number, MessageSuffix | null][] = [];
  const droppedOwed: [string, string][] = [];
  const picks: PickCall[] = [];
  const exemptions: RiskyExemption[] = [];
  const readers: RowReader[] = [];
  const chatOnlyReaders: ChatOnlyReader[] = [];
  const sendPrefixReaders: ((row: { rowId: string }) => SendPrefix | null)[] =
    [];
  const launchChecks: LaunchCheck[] = [];
  let chatOnlyChanges = 0;
  const roles = new Map<string, string | null>(
    Object.entries(options.roles ?? {}),
  );
  const roleListeners: RoleListener[] = [];
  const setRoles: [string, string | null][] = [];
  // Each chat `close` call, and each sessions `setTitle` call, in call order.
  const closes: [string, string][] = [];
  // Each chat `restart` call's row, in call order; the fake's restart of `p` rejects.
  const restarts: string[] = [];
  const titlesSet: [string, string, string | null][] = [];
  // Each sessions `mark` call, as [session id, options].
  const marks: [string, MarkOptions][] = [];
  const setRole = (rowId: string, role: string | null): void => {
    if ((roles.get(rowId) ?? null) === role) {
      return;
    }
    roles.set(rowId, role);
    // oxlint-disable-next-line unicorn/no-useless-spread -- a snapshot: the body changes the collection while the loop runs
    for (const listener of [...roleListeners]) {
      listener(rowId, role);
    }
  };
  const contributed: {
    tools: ToolDefinition[];
    start: (session: AgentSession) => ToolSession;
    options: ContributeToolsOptions | undefined;
  }[] = [];
  const hookHandlers = new Map<string, HookHandler>();
  let changes = 0;
  let parks = 0;
  const baseCalls: BaseCall[] = [];
  const foldHolds: Promise<unknown>[] = [];
  const presenterHolds: Promise<unknown>[] = [];
  const launchLinks: LaunchLinkReader[] = [];
  const observers: WorkflowObserver[] = [];
  const restored = deferred<void>();
  const heldRead = deferred<void>();
  const demoSteps = createDemoStepRegistry<DemoMainStep>();
  // Each chat `notice` call, as [session id, text, tone].
  const notices: [string, string, string][] = [];
  const pinsMoved: string[] = [];
  const openForms = new Set<string>();
  const openWork = new Set(options.openWork ?? []);
  let mail: readonly RowMail[] = [
    {
      message: {
        id: RESULT_MAIL_ID,
        kind: 'result',
        from: { app: 'test' },
        to: ['m'],
        body: 'Status: done',
      } as unknown as MailMessage,
      receipts: [
        {
          messageId: RESULT_MAIL_ID,
          rowId: 'm',
          state: 'delivered',
          at: 1,
          turn: 1,
          copy: false,
          reason: null,
        },
      ],
    },
  ];
  const harness = startMainPart(managersMainPart, {
    state,
    drive: options.drive,
    services: {
      demoSteps,
      git: { topLevel: async () => null } as never,
      agentEnvironment: options.environment ?? {},
      selfTest: options.selfTest === true ? { run: () => undefined } : null,
      systemStats: {
        sample: () => Promise.reject(new Error('a full sample was taken')),
        processes: async () => [],
        asleepMs: async () => null,
      },
      appVersion: options.installedVersion ?? options.devVersion ?? '0.0.0',
      appBuild:
        options.installedVersion === undefined
          ? null
          : { commit: 'a1b2', cloneDir: '/clone' },
    },
    dependencies: [
      fakeDependency(sessionsMainKey, (consumer) => ({
        addPresenterRoute(
          route: (ownerSessionId: string) => PresenterRoute | null,
        ) {
          routes.push(route);
          return consumer.track({
            changed: () => {
              changes++;
            },
            park: () => {
              parks++;
            },
            dispose: () => undefined,
          });
        },
        holdPresenters(until: Promise<unknown>) {
          presenterHolds.push(until);
        },
        contributeTools(
          tools: ToolDefinition[],
          start: (session: AgentSession) => ToolSession,
          toolOptions?: ContributeToolsOptions,
        ) {
          contributed.push({ tools, start, options: toolOptions });
          return consumer.track({ dispose: () => undefined });
        },
        reachesUser: (appTool: string) =>
          OTHER_TOOLS_REACHING_USER.has(appTool) ||
          contributed.some(
            (contribution) =>
              contribution.options?.reachesUser?.includes(appTool) === true,
          ),
        addHookHandler(name: string, handler: HookHandler) {
          hookHandlers.set(name, handler);
          return consumer.track({
            dispose: () => {
              hookHandlers.delete(name);
            },
          });
        },
        closeRefusal: () => null,
        mark(sessionId: string, markOptions: MarkOptions) {
          marks.push([sessionId, markOptions]);
        },
        label: (sessionId: string) => options.labels?.[sessionId] ?? null,
        project: () => 'app',
        presenterOf: (ownerSessionId: string) =>
          routes.at(-1)?.(ownerSessionId) ?? null,
        setTitle(sessionId: string, source: string, title: string | null) {
          titlesSet.push([sessionId, source, title]);
          const row = rows.get(sessionId);
          if (row !== undefined) {
            rows.set(sessionId, {
              ...row,
              titles: { ...row.titles, user: title },
            });
          }
        },
      })),
      fakeDependency(chatMainKey, (consumer) => ({
        restored: () => restored.promise,
        launch: async () => 'launched',
        close: async (sessionId: string, reason: string) => {
          closes.push([sessionId, reason]);
        },
        profileOf: (sessionId: string) =>
          chatSessions.get(sessionId)?.profile ?? null,
        closeSessionsIn: async () => undefined,
        addRowInstructions(read: RowReader) {
          readers.push(read);
          return consumer.track({
            dispose: () => {
              readers.splice(readers.indexOf(read), 1);
            },
          });
        },
        sendIntoTurn: async (sessionId: string, message: { text: string }) => {
          intoTurn.push([sessionId, message.text]);
          return true;
        },
        userTyped: (sessionId: string) =>
          sessionId === 'm' ? ['yes, push it to origin'] : [],
        notice: (sessionId: string, text: string, tone: string) => {
          notices.push([sessionId, text, tone]);
        },
        restart: async (sessionId: string) => {
          restarts.push(sessionId);
          if (sessionId === 'p') {
            throw new Error('the row is waiting on its harness');
          }
        },
        pinsMoved: (sessionId: string) => {
          pinsMoved.push(sessionId);
        },
        isMailOnlyTurn: () => true,
        addSendPrefix(read: (row: { rowId: string }) => SendPrefix | null) {
          sendPrefixReaders.push(read);
          return consumer.track({
            dispose: () => {
              sendPrefixReaders.splice(sendPrefixReaders.indexOf(read), 1);
            },
          });
        },
        addLaunchCheck(check: LaunchCheck) {
          launchChecks.push(check);
          // Untracked, so only the part's own dispose removes the check, not the harness's stop.
          return {
            dispose: () => {
              launchChecks.splice(launchChecks.indexOf(check), 1);
            },
          };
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
        pickControl: (sessionId: string, controlId: string, value: string) => {
          picks.push([sessionId, controlId, value]);
        },
        setRole(rowId: string, role: string | null) {
          setRoles.push([rowId, role]);
          if (options.rolesUnheard === true) {
            roles.set(rowId, role);
            return;
          }
          setRole(rowId, role);
        },
        roleOf: (rowId: string) => roles.get(rowId) ?? null,
        defaultRole: () => options.defaultRole ?? 'worker',
        onRoleChanged(listener: RoleListener) {
          roleListeners.push(listener);
          return consumer.track({
            dispose: () => {
              roleListeners.splice(roleListeners.indexOf(listener), 1);
            },
          });
        },
      })),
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
      fakeDependency(workflowMainKey, (consumer) => ({
        setBase(sessionId: string, base: FlowBase | null) {
          baseCalls.push([sessionId, base]);
        },
        holdFoldsUntil(until: Promise<unknown>) {
          foldHolds.push(until);
        },
        addLaunchLink(linkOf: LaunchLinkReader) {
          launchLinks.push(linkOf);
          return { dispose() {} };
        },
        observe(observer: WorkflowObserver) {
          observers.push(observer);
          return consumer.track({
            dispose: () => {
              observers.splice(observers.indexOf(observer), 1);
            },
          });
        },
        reviewerAtTurnEnd: () => null,
        hasOpenWork: async (sessionId: string) => openWork.has(sessionId),
      })),
      fakeDependency(checksMainKey, (): ChecksMainExports => ({
        factsOf: options.factsOf ?? (async () => ({ roots: [], checks: [] })),
        commitsOf: options.commitsOf ?? (async () => ALL_PUSHED),
      })),
      fakeDependency(formsMainKey, () => ({
        approvedActions: async (rowId: string, roundId: string) =>
          rowId === 'm' && roundId === 'r' ? ['push main'] : null,
        hasOpenForm: (sessionId: string) => openForms.has(sessionId),
      })),
      fakeDependency(mailboxMainKey, () => ({
        send: async (request: SendRequest) => {
          mailbox.push(['send', request.to[0], request.kind, request.body]);
          sentData.push([request.to[0], request.data]);
          return {
            ok: true,
            id: mailbox.length,
            receipts: Promise.resolve([]),
          };
        },
        hold: (rowId: string) => {
          mailbox.push(['hold', rowId]);
        },
        release: async (rowId: string) => {
          mailbox.push(['release', rowId]);
          return 2;
        },
        heldCount: (rowId: string) => options.held?.[rowId] ?? null,
        messagesOf: (rowId: string): Promise<readonly RowMail[]> =>
          rowId === options.neverReadsMailOf
            ? new Promise(() => undefined)
            : Promise.resolve(mail),
        holdResults: (test: (message: MailMessage) => boolean) => {
          holdTests.push(test);
          return {
            dispose: () => {
              holdTests.splice(holdTests.indexOf(test), 1);
            },
          };
        },
        releaseMessage: (id: number, suffix: MessageSuffix | null) => {
          releasedMessages.push([id, suffix]);
        },
        dropOwed: (rowId: string, kind: string) => {
          droppedOwed.push([rowId, kind]);
        },
      })),
    ],
  });
  const intakeBatches = runBatchesAsCalls(harness.processes);
  showWrittenMoves(harness.processes);
  await flush();
  if (options.pinnedRules === true) {
    await harness.files.write(PINNED_MANAGER_PATH, `${PINNED_MANAGER}\n`);
    await harness.files.write(PINNED_WORKER_PATH, `${PINNED_WORKER}\n`);
  }
  if (options.file !== undefined || options.pinnedRules === true) {
    if (options.file !== undefined) {
      await harness.files.write(MANAGERS_PATH, options.file);
    }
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
  const everyRow = harness.state.read(managersEveryRowSlot, 'test');
  return {
    harness,
    state,
    rows,
    chatSessions,
    restored,
    intoTurn,
    mailbox,
    sentData,
    pinsMoved,
    // Whether the latest `holdResults` test holds `message` back, as the mailbox asks it at a send.
    holdsBack: (message: MailMessage) => holdTests.at(-1)?.(message) ?? false,
    // How many `holdResults` registrations are live.
    holdRegistrations: () => holdTests.length,
    releasedMessages,
    droppedOwed,
    // Each mailbox send, as [to, kind, body].
    mailed: () =>
      mailbox.flatMap((call) =>
        call[0] === 'send' ? [[call[1], call[2], call[3]]] : [],
      ),
    holds: () =>
      mailbox.flatMap((call) => (call[0] === 'hold' ? [call[1]] : [])),
    releases: () =>
      mailbox.flatMap((call) => (call[0] === 'release' ? [call[1]] : [])),
    picks,
    setRoles,
    closes,
    restarts,
    titlesSet,
    marks,
    notices,
    openForms,
    // What the fake mailbox's `messagesOf` lists from now on.
    setMail: (next: readonly RowMail[]) => {
      mail = next;
    },
    // Each write of the board, as the args of the `intake` call that makes it alone, whether it ran alone or in a batch.
    intakeWrites: () =>
      harness.processes.runs
        .filter(
          ({ command, args }) =>
            command === 'intake' && args[0] !== 'ledgers' && args[0] !== 'show',
        )
        .map(({ args }) => args),
    // Each `intake batch` run, as its args.
    intakeBatches,
    // A role change another path makes, the start prompt's or `start_session`'s.
    changeRole: async (rowId: string, role: string | null) => {
      setRole(rowId, role);
      await flush();
    },
    roleOf: (rowId: string) => roles.get(rowId) ?? null,
    setRoleUnheard: (rowId: string, role: string) => {
      roles.set(rowId, role);
    },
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
    parks: () => parks,
    baseCalls: () => baseCalls,
    foldHolds: () => foldHolds,
    presenterHolds: () => presenterHolds,
    foldPlan: async (
      sessionId: string,
      signal: FoldEvent['signal'],
      origin: FoldEvent['origin'],
    ) => {
      const flow = { ...MAKING_FLOW, sessionId };
      for (const observer of observers) {
        observer.folded({
          sessionId,
          before: flow,
          after: flow,
          signal,
          origin,
          whole: true,
        });
      }
      await settleRuns();
    },
    launchLinkOf: (sessionId: string) => launchLinks.at(-1)?.(sessionId),
    toolOptions: (name: string) =>
      contributed.find(({ tools }) => tools.some((tool) => tool.name === name))
        ?.options,
    slot: () => slot.get(),
    everyRow: () => everyRow.get(),
    // Whether some live chat-only reader marks the row.
    isChatOnly: (rowId: string) =>
      chatOnlyReaders.some((read) => read({ rowId })),
    // Each send prefix reader's text for the row, null for a reader with none.
    sendPrefixesOf: (rowId: string) =>
      sendPrefixReaders.map((read) => read({ rowId })?.text ?? null),
    readSendPrefixes: (rowId: string) =>
      sendPrefixReaders.map((read) => read({ rowId })),
    chatOnlyChanges: () => chatOnlyChanges,
    launchChecks,
    // The first text the live launch checks give, in registration order, as chat asks them; null when none gives one.
    launchRefusal: (input: LaunchCheckInput): string | null => {
      for (const check of launchChecks) {
        const text = check(input);
        if (text !== null) {
          return text;
        }
      }
      return null;
    },
    // Every live row reader's text for the row, joined as chat joins them; null when none gives one. `cards` are the
    // cards the row's launch named, none by default.
    rowNote: (row: {
      rowId: string;
      startedBy: string | null;
      cards?: string[];
    }) => {
      if (readers.length === 0) {
        throw new Error('managers added no row instructions');
      }
      const texts = readers
        .map((read) => read({ cards: [], ...row, start: true }))
        .filter((text) => text !== null && text !== undefined)
        .flatMap(sentTexts);
      return texts.length === 0 ? null : texts.join('\n\n');
    },
    // Each live row reader's value for the row as chat's changed-pins read asks it.
    noteRead: (rowId: string) =>
      readers.map((read) =>
        read({ rowId, startedBy: null, cards: [], start: false }),
      ),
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
    // Asks the hook handler `name` as the relay does for the row's session.
    askHook: (name: string, rowId: string, request: unknown) => {
      const handler = hookHandlers.get(name);
      if (handler === undefined) {
        throw new Error(`managers added no hook handler ${name}`);
      }
      return handler({ id: rowId, info: {} as SessionInfo }, request);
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
        .filter(
          (message) =>
            !message.startsWith('intake ') &&
            !message.startsWith('decision ') &&
            !message.startsWith('standing instructions ') &&
            !message.startsWith('pinned and open decisions ') &&
            !message.startsWith('pinned rules ') &&
            !message.startsWith('model and effort wait for the controls'),
        ),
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

function noteText(part: Part, rowId: string): string {
  return part
    .noteRead(rowId)
    .flatMap((text) => sentTexts(text ?? []))
    .join('\n\n');
}

function sentTexts(text: string | readonly PinnedBlock[]): string[] {
  const blocks = typeof text === 'string' ? [text] : text;
  return blocks
    .map((block) => (typeof block === 'string' ? block : block.text))
    .filter((block) => block !== null);
}

function asSent(blocks: readonly PinnedBlock[]): string {
  return sentTexts(blocks).join('\n\n');
}

function reportLogin(part: Part, rowId: string) {
  return part.foldPlan(
    rowId,
    { type: 'planReported', planDir: PLAN_LOGIN },
    'live',
  );
}

// Publishes `chat.controls` and a `chat.session` for each row of `controlsOf`, resting unless `session` says otherwise;
// returns the controls slot.
function publishChat(
  part: Part,
  controlsOf: Record<string, SessionControl[]>,
  session: Pick<ChatSessionInfo, 'running' | 'activity'> = {
    running: false,
    activity: 'idle',
  },
) {
  const controls = part.state.publish(chatControlsSlot);
  const sessions = part.chatSessions;
  for (const [rowId, list] of Object.entries(controlsOf)) {
    controls.set(rowId, list);
    sessions.set(rowId, { ...session } as ChatSessionInfo);
  }
  return controls;
}

// What a scripted `intake show` prints: the ledger's items, `unreadable` for a show that exits 2, or `pending` for one
// that never answers, which leaves its ledger unread.
type ScriptedShow =
  | readonly Record<string, unknown>[]
  | 'unreadable'
  | 'pending';

// Scripts `intake` to list each of `ledgers` in order as a domain ledger with its manager session and the other names
// it answers to (`aliases`), its show answering `items`, settles chat's restore the watch's first list waits for, then
// runs the minute's rescan a failed list waits for.
async function scriptLedgers(
  part: Part,
  ledgers: readonly {
    ledger: string;
    managerSession: string;
    aliases?: readonly string[];
    items: ScriptedShow;
  }[],
) {
  const { processes } = part.harness;
  processes.script(
    'intake',
    ['ledgers', '--json'],
    exitedZero(
      JSON.stringify({
        version: 1,
        ledgers: ledgers.map(({ ledger, managerSession, aliases }) => ({
          ledger,
          kind: 'domain',
          manager_session: managerSession,
          path: `/domains/${ledger}/intake.jsonl`,
          ...(aliases === undefined ? {} : { aliases }),
        })),
      }),
    ),
  );
  for (const { ledger, managerSession, items } of ledgers) {
    processes.script(
      'intake',
      ['show', ledger, '--json'],
      items === 'pending'
        ? new Promise<ProcessResult>(() => undefined)
        : items === 'unreadable'
          ? {
              code: 2,
              stdout: '',
              stderr: `intake: cannot read ledger '${ledger}'`,
              timedOut: false,
            }
          : exitedZero(
              JSON.stringify({
                version: 3,
                ledger,
                manager_session: managerSession,
                items,
              }),
            ),
    );
  }
  part.restored.resolve();
  await flush();
  part.harness.advance(60_000);
  await flush();
}

// `scriptLedgers` of the one domain ledger `ledger`, whose manager session is `managerSession`, holding `items`.
function scriptLedger(
  part: Part,
  ledger: string,
  managerSession: string,
  items: readonly Record<string, unknown>[],
) {
  return scriptLedgers(part, [{ ledger, managerSession, items }]);
}

// `scriptLedger` of the `docs` ledger, whose manager session is `Docs` (row `m`'s title).
function scriptDocsLedger(
  part: Part,
  items: readonly Record<string, unknown>[],
) {
  return scriptLedger(part, 'docs', 'Docs', items);
}

// A node's `decision show` args: owned, its own records; passed down, its own records with `inherit`.
const ownArgs = (node: string) => [
  'show',
  node,
  '--own',
  '--kind',
  'process',
  '--brief',
  '--qualified',
];
const passedDownArgs = (node: string) => [
  'show',
  node,
  '--own',
  '--passed-down',
  '--kind',
  'process',
  '--brief',
  '--qualified',
];

// A node's `decision show` args for its decisions in force beyond the standing instructions: owned, its own records
// but `process`; passed down, those it passes down.
const beyondArgs = (node: string) => [
  'show',
  node,
  '--own',
  '--not-kind',
  'process',
  '--brief',
  '--qualified',
];
const passedDownBeyondArgs = (node: string) => [
  'show',
  node,
  '--own',
  '--passed-down',
  '--not-kind',
  'process',
  '--brief',
  '--qualified',
];

const bothRuns = (args: string[]) => [args, [...args, '--unpinned']];

const STANDING_ARGS = ownArgs('harness');

// A node's `decision worker-rules` args.
const workerRulesArgs = (node: string) => ['worker-rules', node, '--show'];

// A run that exits 0 printing `stdout`.
function exitedZero(stdout: string): ProcessResult {
  return { code: 0, stdout, stderr: '', timedOut: false };
}

function scriptShow(
  processes: Part['harness']['processes'],
  args: readonly string[],
  shown: ProcessResult | Promise<ProcessResult>,
  every = shown,
): void {
  processes.script('decision', [...args], shown);
  processes.script('decision', [...args, '--unpinned'], every);
}

// Scripts `intake` to list `ledgers` in the order given, each a domain ledger holding no item under `/domains`, with
// its manager session and parent, settles chat's restore the watch's first list waits for, then runs the minute's
// rescan a failed list waits for, and lets every show and `decision` read it starts settle.
async function scriptTree(
  part: Part,
  ledgers: readonly {
    ledger: string;
    managerSession: string;
    parent: string | null;
  }[],
) {
  const { processes } = part.harness;
  processes.script(
    'intake',
    ['ledgers', '--json'],
    exitedZero(
      JSON.stringify({
        version: 1,
        ledgers: ledgers.map(({ ledger, managerSession, parent }) => ({
          ledger,
          kind: 'domain',
          manager_session: managerSession,
          path: `/domains/${ledger}/intake.jsonl`,
          parent,
        })),
      }),
    ),
  );
  for (const { ledger, managerSession } of ledgers) {
    processes.script(
      'intake',
      ['show', ledger, '--json'],
      exitedZero(
        JSON.stringify({
          version: 3,
          ledger,
          manager_session: managerSession,
          items: [],
        }),
      ),
    );
  }
  part.restored.resolve();
  await settleRuns();
  part.harness.advance(60_000);
  await settleRuns();
}

// Lets a chain of runs, each started when the one before settled, settle.
async function settleRuns() {
  for (let round = 0; round < 5; round++) {
    await flush();
  }
}

// Settles the runs, then the coalesced pin check they requested.
async function settleChecks(part: Part) {
  await settleRuns();
  part.harness.advance(COALESCE_QUIET_MS);
  await settleRuns();
}

// The standing instructions records `scriptTreeDecisions` prints: `managers`' own and passed down (a second passed-down
// record for a change), and each child's own.
const OWN_M = 'D1 [own] Managers record for its owner';
const DOWN_M = 'D2 [down] Managers record passed down';
const DOWN_M2 = 'D3 [down] A new managers record passed down';
const OWN_T = 'D1 [tiki] Tiki Smash record';
const OWN_A = 'D1 [engine] Auri Engine record';
const OWN_NG = 'D1 [ng] NG Framework record';

// Scripts `decision` for the nodes of the tree fixtures, each with one record.
function scriptTreeDecisions(part: Part) {
  const { processes } = part.harness;
  scriptShow(processes, ownArgs('managers'), exitedZero(`${OWN_M}\n`));
  scriptShow(processes, passedDownArgs('managers'), exitedZero(`${DOWN_M}\n`));
  scriptShow(processes, passedDownBeyondArgs('managers'), exitedZero(''));
  scriptShow(processes, ownArgs('tiki-smash'), exitedZero(`${OWN_T}\n`));
  scriptShow(processes, ownArgs('auri-engine'), exitedZero(`${OWN_A}\n`));
  scriptShow(processes, ownArgs('ng-framework'), exitedZero(`${OWN_NG}\n`));
}

// Scripts `decision worker-rules` for the nodes of the tree fixtures, each with one rule.
function scriptTreeWorkerRules(part: Part) {
  const { processes } = part.harness;
  processes.script(
    'decision',
    workerRulesArgs('managers'),
    exitedZero(`${MANAGERS_RULES}\n`),
  );
  processes.script(
    'decision',
    workerRulesArgs('tiki-smash'),
    exitedZero(`${TIKI_RULES}\n`),
  );
  processes.script(
    'decision',
    workerRulesArgs('ng-framework'),
    exitedZero(`${NG_RULES}\n`),
  );
}

// Scripts `decision` to print no decisions in force beyond the standing instructions for each of `domains`, owned.
function scriptNoDecisionsInForce(part: Part, domains: readonly string[]) {
  const { processes } = part.harness;
  for (const domain of domains) {
    scriptShow(processes, beyondArgs(domain), exitedZero(''));
    scriptShow(processes, passedDownBeyondArgs(domain), exitedZero(''));
  }
}

// Scripts every `decision` read of `docs`, the domain of Docs (`m`), to print nothing.
function scriptDocsManagerReads(part: Part) {
  const { processes } = part.harness;
  scriptShow(processes, ownArgs('docs'), exitedZero(''));
  processes.script('decision', workerRulesArgs('docs'), exitedZero(''));
  scriptNoDecisionsInForce(part, ['docs']);
}

// A worker brief in the `managers` node's folder.
const MANAGERS_BRIEF = 'Ask in #managers before a release.';

// `other/I4`, a card in the ledger of `other`, a domain Docs (`m`) does not own, and the decision in force there.
const OTHER_CARD = { ...ledgerItem('I4', 'captured'), title: 'Port the guide' };
const OTHER_RECORD =
  'other/D3 [guide.port] Port every guide — why: one source — user 2026-12-04';

function otherCardNote(decisions: readonly string[]): string {
  return asSent(
    workerNote({ title: 'Docs', rowId: 'm', rules: [] }, null, {
      areCardsRead: true,
      cards: 'Your cards: other/I4 — Port the guide',
      details: [
        'Your card other/I4:\nTitle: Port the guide\nRequest: Write the guide',
      ],
      decisions: decisions.map((text) => ({ block: text, loud: text })),
    }),
  );
}

const FAILED_RUN: ProcessResult = {
  code: 1,
  stdout: '',
  stderr: 'boom',
  timedOut: false,
};

const UNLISTED_DECISIONS: PinnedBlock = {
  unread: 'Pinned and open decisions (',
  text: 'Pinned and open decisions (your nodes)\nNot read: no domain ledger could be listed. Run decision show <node> --own --brief for a node you know.',
};

// Scripts `other`'s standing-instructions read, owned, to print nothing, and holds its decisions beyond them open on
// `beyond`.
function scriptOtherCardReads(part: Part, beyond: Promise<ProcessResult>) {
  const { processes } = part.harness;
  scriptShow(processes, ownArgs('other'), exitedZero(''));
  scriptShow(processes, beyondArgs('other'), beyond);
}

// The note of `Docs` (`m`) carrying `rules`, with no pinned rules, as sent.
function docsNote(...rules: string[]): string {
  return asSent(workerNote({ title: 'Docs', rowId: 'm', rules }, null));
}

// Managers `m` (Docs) with worker `w`, and `p` (Plain).
const TWO_MANAGERS: ManagersState = {
  managers: {
    m: { answersForms: false },
    p: { answersForms: false },
  },
  workers: { w: 'm' },
  ended: {},
};

// The root `managers` with no manager row, its child `tiki-smash` of Docs (`m`) and its child `ng-framework` of Plain
// (`p`).
const TIKI_TREE = [
  { ledger: 'managers', managerSession: 'Work Harness', parent: null },
  { ledger: 'tiki-smash', managerSession: 'Docs', parent: 'managers' },
  { ledger: 'ng-framework', managerSession: 'Plain', parent: 'managers' },
];

// A part whose real managers `m` and `p` own their domains, `m` owning `tiki-smash`, whose `decision show` reads
// `OWN_T` as its decision in force; `m` and its worker `w` run.
async function startPinnedManager(
  options: {
    held?: Record<string, number>;
  } = {},
): Promise<Part> {
  const part = await startPart({
    rows: ROWS,
    roles: { m: 'manager', p: 'manager' },
    file: JSON.stringify(TWO_MANAGERS),
    held: options.held,
  });
  await flush();
  scriptTreeDecisions(part);
  scriptShow(
    part.harness.processes,
    beyondArgs('tiki-smash'),
    exitedZero(`${OWN_T}\n`),
  );
  await scriptTree(part, TIKI_TREE);
  for (const rowId of ['m', 'w']) {
    part.chatSessions.set(rowId, { running: true } as ChatSessionInfo);
  }
  return part;
}

function showRestart(part: Part, rowId: string): void {
  part.chatSessions.set(rowId, {
    running: true,
    compaction: { trigger: 'restart', reason: null, startedAt: 0 },
  } as ChatSessionInfo);
}

function carry(part: Part, rowId: string): Promise<void> {
  showRestart(part, rowId);
  return part.emit('sessions.hostSessionChanged', {
    id: rowId,
    info: {} as SessionInfo,
    carried: true,
  });
}

function holdFormAndStage(part: Part): void {
  part.state.publish(formsHeldSlot).set('w', [
    {
      roundId: 'r1',
      presentIn: 'm',
      stop: 'before-user',
      heading: 'Pick a name',
      handedOffTurn: 4,
    },
  ]);
  part.state
    .publish(workflowFlowsSlot)
    .set(
      'w',
      heldStageFlow('w', { handOff: { messageId: 1, takenInTurn: 4 } }),
    );
}

async function startWithReviewsTakenIn(
  options: { held?: Record<string, number> } = {},
): Promise<Part> {
  const part = await startPinnedManager(options);
  holdFormAndStage(part);
  await part.emit('chat.turnFinished', {
    sessionId: 'm',
    how: 'idle',
    turn: 4,
    stopped: false,
  });
  return part;
}

const REVIEWS_NOTE: unknown = expect.stringContaining('"Pick a name" from');

function remindersMailed(part: Part): number {
  return part.mailed().filter(([, kind]) => kind === 'review-reminder').length;
}

// The agent guard's replies to `count` lookups of the row, in order.
async function lookupReplies(
  part: Part,
  rowId: string,
  count: number,
): Promise<unknown[]> {
  const replies: unknown[] = [];
  for (let lookup = 0; lookup < count; lookup++) {
    replies.push(
      await part.askHook(AGENT_GUARD_HOOK, rowId, { mode: 'lookup' }),
    );
  }
  return replies;
}

// The replies to seven lookups of one turn at the default `lookupNudgeAfter` of 6: the seventh alone nudges.
const NUDGED_AT_SEVENTH = [
  ...Array.from({ length: 6 }, () => ({})),
  { nudge: expect.stringContaining('Lookup 7 this turn.') },
];
// What the part tells the domain's watchers: `managers.domainPending`, each `domain-pending` event as [to, body] with
// each one's data as [to, data], each manager row's `managers.domains`, and each `domain ` line logged.
function domainView(part: Part) {
  const { state } = part.harness;
  return {
    pending: state.read(managersDomainPendingSlot, 'test').get(),
    notes: part
      .mailed()
      .flatMap(([to, kind, body]) =>
        kind === 'domain-pending' ? [[to, body]] : [],
      ),
    data: part.sentData.filter(
      ([, data]) =>
        (data as { kind?: string } | null)?.kind === 'domain-pending',
    ),
    domains: Object.fromEntries(state.read(managersDomainsSlot, 'test').all()),
    lines: part.lines().filter((line) => line.startsWith('domain ')),
  };
}

// Scripts `intake` to list the one domain ledger `docs`, whose manager session is `managerSession`, holding no item,
// and writes its charter so the watch lists and shows it again.
async function rescriptDocsLedger(part: Part, managerSession: string) {
  const { processes } = part.harness;
  processes.script(
    'intake',
    ['ledgers', '--json'],
    exitedZero(
      JSON.stringify({
        version: 1,
        ledgers: [
          {
            ledger: 'docs',
            kind: 'domain',
            manager_session: managerSession,
            path: '/domains/docs/intake.jsonl',
          },
        ],
      }),
    ),
  );
  processes.script(
    'intake',
    ['show', 'docs', '--json'],
    exitedZero(
      JSON.stringify({
        version: 3,
        ledger: 'docs',
        manager_session: managerSession,
        items: [],
      }),
    ),
  );
  part.restored.resolve();
  await part.harness.files.write('/domains/docs/domain.json', '{}\n');
  await settleRuns();
}

const STANDING_LINES =
  'D32 [push] Push only when the user asks — why: pushes reach the team — user 2026-12-01\n' +
  'D33 [merge] Merge with --no-ff — why: keeps the history — user 2026-12-02 (until 2026-12-31)';

// One ledger item owned by `Fix login`, in `state`, waiting on the user for each of `waits` (none by default).
function ledgerItem(
  id: string,
  state: Initiative['state'],
  waits: readonly { kind: string; text: string | null }[] = [],
) {
  return {
    id,
    request: 'Write the guide',
    owner: 'Fix login',
    state,
    open: intakeOpen(state),
    waits,
    updated: '2026-12-02T10:00:00Z',
    rows: [],
    until: null,
    origin: null,
    closed: null,
  };
}

// The managers state a saved `managers.json` holds, without its card links, renumber seqs and resets.
function savedState(text: string | null): unknown {
  if (text === null) {
    return null;
  }
  const { managers, workers, ended } = JSON.parse(text) as ManagersState;
  return { managers, workers, ended };
}

// The card wants and renumber seqs `managers.json` holds now.
async function savedCards(part: Part) {
  const text = await readIfPresent(part.harness.files, MANAGERS_PATH);
  const { wants, renamedSeq } = JSON.parse(text ?? '{}') as {
    wants?: unknown;
    renamedSeq?: unknown;
  };
  return { wants, renamedSeq };
}

// Saved card wants linking each row to its `rows` cards, with the `waits` wants given and no unlink or clear pending.
function wantsWith(
  rows: Record<string, readonly string[]>,
  waits: Record<string, unknown> = {},
) {
  return {
    rows,
    unlinks: {},
    waits,
    clears: {},
    stops: {},
    plans: {},
    kept: {},
  };
}

const PUSHED_COMMIT: SessionCommit = {
  sha: '5d6e7f8a9b0c1d2e',
  latestSha: '5d6e7f8a9b0c1d2e',
  subject: 'Add the login page',
  branch: 'login-fix',
  repo: '/r/app',
  state: 'pushed',
};
// A commit and the amend of it, both ending in one newest copy.
const AMENDED_COMMITS: SessionCommit[] = [
  '0f1e2d3c4b5a6978',
  '1a2b3c4d5e6f7a8b',
].map((sha) => ({
  sha,
  latestSha: '1a2b3c4d5e6f7a8b',
  subject: 'Fix the login check',
  branch: 'login-fix',
  repo: '/r/app',
  state: 'unpushed',
}));

const ALL_PUSHED: SessionCommits = { commits: [PUSHED_COMMIT], unread: [] };
const UNPUSHED: SessionCommits = {
  commits: [PUSHED_COMMIT, ...AMENDED_COMMITS],
  unread: [],
};
const UNREAD_LINE = 'a commit made while the app was closed is not recorded';
const UNPUSHED_LINE =
  'commit 1a2b3c4d5 "Fix the login check" on login-fix is on no remote';

// The `cards-left-open` mail to `m` over `CARD` for `Fix login`, holding `reason`.
function leftOpenMail(reason: string): [string, string] {
  return [
    'm',
    [
      'The result of "Fix login" left docs/I1 open:',
      reason,
      'Close each card once its commits are pushed.',
    ].join('\n'),
  ];
}

// Worker `w` linked to card `docs/I1` of the `docs` ledger, which `Docs` (`m`) manages.
const CARD = 'docs/I1';
// A card write's last args; a first show listing no renumber keeps seq 0 for its ledger.
const writeTail = (seq: number | null) => [
  ...(seq === null ? [] : ['--since-renumber', String(seq)]),
  '--json',
];
const linkArgs = (id: string, row: string) => [
  'link',
  'docs',
  id,
  '--row',
  row,
  ...writeTail(0),
];
const unlinkArgs = (id: string, row: string, stopped: string | null = null) => [
  'unlink',
  'docs',
  id,
  '--row',
  row,
  ...(stopped === null ? [] : [`--stopped=${stopped}`]),
  ...writeTail(0),
];
const startArgs = (id: string, seq: number | null = 0) => [
  'update',
  'docs',
  id,
  '--state',
  'in progress',
  '--actor',
  'app',
  ...writeTail(seq),
];
const planArgs = (id: string, folder: string | null) => [
  'update',
  'docs',
  id,
  `--plan=${folder ?? 'none'}`,
  '--actor',
  'app',
  ...writeTail(0),
];
const waitsArgs = (id: string, kind: string, text?: string) => [
  'update',
  'docs',
  id,
  '--waits',
  kind,
  ...(text === undefined ? [] : [text]),
  '--actor',
  'app',
  ...writeTail(0),
];
const clearArgs = (id: string, kind: string) => [
  'update',
  'docs',
  id,
  '--clear-waits',
  kind,
  '--actor',
  'app',
  ...writeTail(0),
];
const closeArgs = (id: string, evidence: string) => [
  'close',
  'docs',
  id,
  `--evidence=${evidence}`,
  '--actor',
  'app',
  ...writeTail(0),
];
// The install card `CARD`'s result opens for `text`, titled `title`.
const installArgs = (text: string, title: string) => [
  'add',
  'docs',
  `--request=${text}`,
  `--title=${title}`,
  '--route',
  'follow-up',
  `--source=${CARD}`,
  '--waits',
  'install',
  text,
  '--actor',
  'app',
  '--json',
];

// `CARD` as a read shows it once `w`'s link is written.
const CARD_OF_W = { ...ledgerItem('I1', 'in progress'), rows: ['w'] };
// `CARD` as a read shows it once the links of `w` and `n` are written.
const CARD_OF_W_AND_N = { ...CARD_OF_W, rows: ['w', 'n'] };
// `w`'s link to `CARD`, sent again at a result's or a close's fresh ledger read of a show that lacks it.
const RELINK_W = linkArgs('I1', 'w');
// `docs/I2` shown open with a link of `w` the manager added by hand.
const HAND_LINKED_I2 = { ...ledgerItem('I2', 'in progress'), rows: ['w'] };

const LARGE_WORKFLOW = {
  id: 'p:large',
  pluginName: 'p',
  decl: { stages: [{ id: 'make', label: 'Make' }] },
  planFormat: null,
} as unknown as DeclaredWorkflow;
const PLAN_LOGIN = '/p/w/docs/plan-login';
const MAKING_FLOW = sampleFlow('w', '/p/w', {
  workflow: 'p:large',
  stage: 'make',
  plan: {
    dir: PLAN_LOGIN,
    reported: true,
    unreportedDir: null,
    progress: null,
    snapshots: {},
  },
});
const STOPPED_AT_MAKE =
  'closed at Make; plan /p/w/docs/plan-login; last said: Half the login works';
const cardsStopped = (
  workerTitle: string,
  ids: readonly string[],
  stopped: string,
) => ({
  kind: 'cards-stopped',
  workerTitle,
  cards: ids.map((id) => ({ id, stopped })),
});

// What a scripted card write answers: intake's outcome line, or a run that rejects.
type ScriptedOutcome =
  | 'written'
  | 'unchanged'
  | { outcome: 'not-yet' | 'refused'; reasons: string[] }
  | 'failed';

// Scripts the write `args` to answer `outcome` on item `id`; intake exits 1 on not-yet and refused.
function scriptWrite(
  part: Part,
  args: string[],
  outcome: ScriptedOutcome,
  id: string = args[2],
) {
  const { processes } = part.harness;
  if (outcome === 'failed') {
    processes.script('intake', args, new Error('intake broke'));
    return;
  }
  const { kind, reasons } =
    typeof outcome === 'string'
      ? { kind: outcome, reasons: [] }
      : { kind: outcome.outcome, reasons: outcome.reasons };
  const isWritten = kind === 'written' || kind === 'unchanged';
  processes.script('intake', args, {
    code: isWritten ? 0 : 1,
    stdout: JSON.stringify({
      version: 1,
      outcome: kind,
      ledger: args[1],
      id,
      events: [],
      reasons,
    }),
    stderr: '',
    timedOut: false,
  });
}

interface ShownItem {
  id: string;
  rows: readonly string[];
  waits: readonly { kind: string; text: string | null }[];
}

function itemAfterUpdate(item: ShownItem, args: readonly string[]) {
  const stateAt = args.indexOf('--state');
  if (stateAt >= 0) {
    const state = args[stateAt + 1] as Initiative['state'];
    return { ...item, state, open: intakeOpen(state) };
  }
  const plan = args.find((arg) => arg.startsWith('--plan='))?.slice(7);
  if (plan !== undefined) {
    return { ...item, plan: plan === 'none' ? null : plan };
  }
  const isClear = args.includes('--clear-waits');
  const kindAt = args.indexOf(isClear ? '--clear-waits' : '--waits') + 1;
  const kind = args[kindAt];
  const others = item.waits.filter((waits) => waits.kind !== kind);
  const text = args[kindAt + 1] === '--actor' ? null : args[kindAt + 1];
  return { ...item, waits: isClear ? others : [...others, { kind, text }] };
}

function itemAfterWrite(item: ShownItem, args: readonly string[]) {
  const row = args[args.indexOf('--row') + 1];
  const otherRows = item.rows.filter((each) => each !== row);
  switch (args[0]) {
    case 'link':
      return { ...item, rows: [...otherRows, row] };
    case 'unlink':
      return { ...item, rows: otherRows };
    case 'close':
      return { ...item, state: 'done', open: intakeOpen('done') };
    case 'update':
      return itemAfterUpdate(item, args);
    default:
      return item;
  }
}

// The flags whose value the app gives as `--name=value`.
const JOINED_FLAGS = [
  'request',
  'title',
  'source',
  'plan',
  'evidence',
  'stopped',
];

// The args of each `intake` call an `intake batch` run stands for, or the run's own args for any other.
function callsOf(args: string[], input: string | undefined): string[][] {
  if (args[0] !== 'batch') {
    return [args];
  }
  const ops = JSON.parse(input ?? '') as Record<string, string | string[]>[];
  return ops.map(({ op, id, 'since-renumber': seq, ...flags }) => [
    ...[op, args[1], id ?? []].flat(),
    ...Object.entries(flags).flatMap(([name, value]) =>
      JOINED_FLAGS.includes(name)
        ? [`--${name}=${String(value)}`]
        : [`--${name}`, ...[value].flat()],
    ),
    ...(op === 'link' || op === 'unlink' ? [] : ['--actor', 'app']),
    ...(seq === undefined ? [] : ['--since-renumber', String(seq)]),
    '--json',
  ]);
}

// Answers each `intake batch` from what its calls are scripted to answer, as intake does: none written when one is
// refused, a run that rejects when one's is scripted to, else all written. `runs` holds the calls of a batch in its
// place, and none of a refused one; each batch's args go to the returned list.
function runBatchesAsCalls(processes: FakeProcesses): string[][] {
  const batches: string[][] = [];
  const realRun = processes.run.bind(processes);
  processes.run = async (command, args, options) => {
    if (command !== 'intake' || args[0] !== 'batch') {
      return realRun(command, args, options);
    }
    batches.push(args);
    const at = processes.runs.length;
    const calls = callsOf(args, options?.input);
    const runs = calls.map((call) => realRun(command, call, options));
    const settledRuns = await Promise.allSettled(runs);
    const refused = settledRuns.flatMap((run) =>
      run.status === 'fulfilled' && run.value.code !== 0 ? [run.value] : [],
    );
    const answers = refused.length === 0 ? await Promise.all(runs) : refused;
    const outcomes = answers.map(({ stdout }) => JSON.parse(stdout) as object);
    if (refused.length > 0) {
      processes.runs.splice(at, calls.length);
    }
    return {
      ...exitedZero(JSON.stringify({ version: 1, outcomes })),
      code: refused.length > 0 ? 1 : 0,
    };
  };
  return batches;
}

function showWrittenMoves(processes: FakeProcesses) {
  const shows = new Map<string, ProcessResult>();
  const realScript = processes.script.bind(processes);
  const realRun = processes.run.bind(processes);
  vi.spyOn(processes, 'script').mockImplementation((command, args, result) => {
    if (command === 'intake' && args[0] === 'show') {
      const isPrinted =
        !(result instanceof Error) &&
        !(result instanceof Promise) &&
        result.code === 0;
      if (isPrinted) {
        shows.set(args[1], result);
      } else {
        shows.delete(args[1]);
      }
    }
    realScript(command, args, result);
  });
  vi.spyOn(processes, 'run').mockImplementation(
    async (command, args, options) => {
      const result = await realRun(command, args, options);
      const show = shows.get(args[1]);
      const isWritten =
        command === 'intake' && result.stdout.includes('"outcome":"written"');
      if (isWritten && show !== undefined) {
        const printed = JSON.parse(show.stdout) as { items: ShownItem[] };
        const calls = callsOf(args, options?.input);
        const items = printed.items.map((item) =>
          calls
            .filter((call) => call[2] === item.id)
            .reduce<ShownItem>(itemAfterWrite, item),
        );
        processes.script(
          'intake',
          ['show', args[1], '--json'],
          exitedZero(JSON.stringify({ ...printed, items })),
        );
      }
      return result;
    },
  );
}

let docsLedgerWrites = 0;

// Shows `docs` again holding `items` and listing `renamed`, and settles the card writes the read sends.
async function reshowDocs(
  part: Part,
  items: readonly Record<string, unknown>[],
  renamed: readonly { seq: number; from: string; to: string }[] = [],
) {
  part.harness.processes.script(
    'intake',
    ['show', 'docs', '--json'],
    exitedZero(
      JSON.stringify({
        version: 3,
        ledger: 'docs',
        manager_session: 'Docs',
        items,
        renamed,
      }),
    ),
  );
  docsLedgerWrites += 1;
  await part.harness.files.write(
    '/domains/docs/intake.jsonl',
    `${String(docsLedgerWrites)}\n`,
  );
  await settleRuns();
}

// A worker's final result with every label, its `Status:` and `You need to:` values as given.
function finalResult(status: string, youNeedTo: string): string {
  return [
    `Status: ${status}`,
    `You need to: ${youNeedTo}`,
    'Commits: a1b2 (pushed)',
    'Checks: unit tests pass',
    'Judged: none',
    'Decided alone: none',
    'Follow-ups: none',
    'Paths: src/login.ts',
  ].join('\n');
}

const RESULT_TEXT = finalResult('done — Fixed the login.', 'nothing');
const TWO_SHAS_TEXT = RESULT_TEXT.replace(
  'Commits: a1b2 (pushed)',
  'Commits: app login-fix: 2, pushed\n- 1a2b3c4 Fix\n- 5d6e7f8 Test',
);
const WAITING_TEXT = RESULT_TEXT.replace(
  'Commits: a1b2 (pushed)',
  'Commits: app login-fix: 1, waiting on the push',
);
const INSTALL_TEXT = finalResult('done — Fixed the login.', 'install the app');
const PARTIAL_TEXT = finalResult('partial — Fixed half the login.', 'nothing');
const JUDGED_LINE = 'Judged: docs/I1 confirmed — 12 of 12 runs (r.md)';
const JUDGED_TEXT = RESULT_TEXT.replace('Judged: none', JUDGED_LINE);
const PARTIAL_JUDGED_TEXT = PARTIAL_TEXT.replace('Judged: none', JUDGED_LINE);
const VERDICT_I1 = [
  'verdict',
  'docs',
  'I1',
  '--verdict',
  'confirmed',
  '--measured=12 of 12 runs',
  '--source=r.md',
  '--actor',
  'app',
  ...writeTail(0),
];
const BLOCKED_TEXT = finalResult(
  'blocked — The login server is down.',
  'nothing',
);
const PUSH_OWED_TEXT = finalResult(
  'done — Fixed the login.',
  'approve the push to main',
);
const CLEAR_OWED_TEXT = finalResult(
  'done — Fixed the login.',
  '/clear the worker',
);
const PARTIAL_INSTALL_TEXT = finalResult(
  'partial — Fixed half the login.',
  'install the app; /clear the worker',
);
const LEFT_OPEN_LINE =
  'result of Fix login: cards left open: not done or owes the user';
const NOT_PUSHED_LINE = 'result of Fix login: cards left open: not pushed';
const RESULT_ID = 21;

// A `result` mail from `from`'s agent to `to`, holding `receipts` for `to` in order.
function resultMail(
  from: string,
  to: string,
  body: string,
  receipts: readonly Receipt[],
): RowMail[] {
  return [
    {
      message: {
        id: RESULT_ID,
        kind: 'result',
        from: { agent: { rowId: from } },
        to: [to],
        subject: body.split('\n')[0],
        body,
      } as unknown as MailMessage,
      receipts,
    },
  ];
}

// A `result` the worker `w`'s main agent sent its manager `m` at `at`.
function workerResultMail(
  at: number,
  kind: 'result' | 'answer' = 'result',
): RowMail[] {
  return [
    {
      message: {
        id: RESULT_ID,
        at,
        kind,
        from: { agent: { rowId: 'w', agentId: null } },
        to: ['m'],
        body: 'Done.',
      } as unknown as MailMessage,
      receipts: [],
    },
  ];
}

function receiptOf(
  state: Receipt['state'],
  at: number,
  extra: Partial<Receipt> = {},
): Receipt {
  return {
    messageId: RESULT_ID,
    rowId: 'm',
    state,
    at,
    turn: 2,
    copy: false,
    reason: null,
    ...extra,
  };
}

// A live, ok tool call's finish in the row's main agent.
function toolFinished(sessionId: string) {
  return {
    sessionId,
    profileDir: null,
    hostSessionId: `host-${sessionId}`,
    event: {
      type: 'toolFinished',
      at: 2,
      agentId: MAIN_AGENT_ID,
      toolUseId: 't1',
      ok: true,
    },
    replayed: false,
  };
}

// Scripts `intake` to list the `docs` ledger of `Docs`, holding no item, whose show renumbers its `I29` to `I31` at
// seq 5.
function scriptRenamedDocs(part: Part) {
  const { processes } = part.harness;
  processes.script(
    'intake',
    ['ledgers', '--json'],
    exitedZero(
      JSON.stringify({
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
    ),
  );
  processes.script(
    'intake',
    ['show', 'docs', '--json'],
    exitedZero(
      JSON.stringify({
        version: 3,
        ledger: 'docs',
        manager_session: 'Docs',
        items: [],
        renamed: [{ seq: 5, from: 'I29', to: 'I31' }],
      }),
    ),
  );
}

describe('managersMainPart', () => {
  it('stop_LeavesNoLiveRegistration', async () => {
    const part = await startPart();

    await part.harness.stop();

    expect({
      counts: part.harness.counts(),
      launchChecks: part.launchChecks.length,
    }).toEqual({ counts: noCounts, launchChecks: 0 });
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
      state: {
        ...EMPTY_MANAGERS_STATE,
        ended: {
          m: {
            title: 'Docs renamed',
            hostSessionId: null,
            profile: null,
            answersForms: false,
            workers: ['w'],
            endedAt: '1970-01-01T00:00:00.000Z',
          },
        },
      },
      released: [{ managerId: 'm', managerTitle: 'Docs renamed', workers: 1 }],
      workerClosed: [],
    },
    {
      given:
        'a manager seen with its host session and profile, then closed, records both',
      run: async (part: Part) => {
        part.chatSessions.set('m', { ...RESTING, profile: 'work' });
        part.rows.set('m', {
          ...sessionRow('m', 'Docs'),
          hostSessionId: 'host-m',
        });
        part.rows.delete('m');
        await part.emit('sessions.closed', { sessionId: 'm' });
      },
      state: {
        ...EMPTY_MANAGERS_STATE,
        ended: {
          m: {
            title: 'Docs',
            hostSessionId: 'host-m',
            profile: 'work',
            answersForms: false,
            workers: ['w'],
            endedAt: '1970-01-01T00:00:00.000Z',
          },
        },
      },
      released: [{ managerId: 'm', managerTitle: 'Docs', workers: 1 }],
      workerClosed: [],
    },
    {
      given:
        'a manager whose profile is gone by its close records the profile last seen',
      run: async (part: Part) => {
        part.chatSessions.set('m', { ...RESTING, profile: 'work' });
        part.rows.set('m', {
          ...sessionRow('m', 'Docs'),
          hostSessionId: 'host-m',
        });
        part.chatSessions.delete('m');
        part.rows.delete('m');
        await part.emit('sessions.closed', { sessionId: 'm' });
      },
      state: {
        ...EMPTY_MANAGERS_STATE,
        ended: {
          m: {
            title: 'Docs',
            hostSessionId: 'host-m',
            profile: 'work',
            answersForms: false,
            workers: ['w'],
            endedAt: '1970-01-01T00:00:00.000Z',
          },
        },
      },
      released: [{ managerId: 'm', managerTitle: 'Docs', workers: 1 }],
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

  it.each([
    { row: 'w', startedBy: 'm' },
    { row: 'p', startedBy: null },
    { row: 'm', startedBy: undefined },
    { row: 'n', startedBy: undefined },
  ])('launchLink_NamesARealWorkerOrACardsHolder: $row', async (given) => {
    const part = await startPart({
      rows: ROWS,
      file: JSON.stringify({ ...LINKED, wants: wantsWith({ p: [CARD] }) }),
    });
    await scriptDocsLedger(part, [
      { ...ledgerItem('I1', 'in progress'), rows: ['p'] },
    ]);
    await settleRuns();

    expect(part.launchLinkOf(given.row)?.startedBy).toBe(given.startedBy);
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

    const expected = { ...LINKED, workers: { n: 'm' } };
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
    const write = part.harness.files.write.bind(part.harness.files);
    let failures = 0;
    vi.spyOn(part.harness.files, 'write').mockImplementation((path, text) => {
      if (path === MANAGERS_PATH && failures === 0) {
        failures += 1;
        return Promise.reject(new Error('disk full'));
      }
      return write(path, text);
    });

    await part.call('toggleManager', 'r1');
    await part.call('toggleManager', 'r2');
    await flush();

    const both = {
      managers: {
        r1: { answersForms: false },
        r2: { answersForms: false },
      },
      workers: {},
      ended: {},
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
      flaggedWakeStreak: 3,
      lookupNudgeAfter: 6,
      staleCardHours: 24,
      role: 'manager',
      cardFreeRoles: ['artifact-publisher'],
    });

    await test.run(part);

    expect(part.lines()).toEqual(test.lines);
  });

  // Breaks if a saved entry naming a row `sessions.rows` no longer holds survives the load, or a gone manager's live
  // worker keeps its link: how a connected manager saved by an earlier run goes, since sessions clears rows at start.
  it.each<{
    given: string;
    rows: string[];
    file: ManagersState;
    state: ManagersState;
    dropped?: number;
  }>([
    {
      given: 'a manager, its row gone',
      rows: ['r1'],
      file: {
        managers: { gone: { answersForms: false } },
        workers: {},
        ended: {},
      },
      state: EMPTY_MANAGERS_STATE,
    },
    {
      given: 'a gone manager, its live worker released',
      rows: ['w'],
      file: {
        managers: { gone: { answersForms: false } },
        workers: { w: 'gone' },
        ended: {},
      },
      state: EMPTY_MANAGERS_STATE,
      dropped: 2,
    },
    {
      given: "a connected worker's link, its row gone",
      rows: ['m'],
      file: {
        managers: { m: { answersForms: false } },
        workers: { c: 'm' },
        ended: {},
      },
      state: {
        managers: { m: { answersForms: false } },
        workers: {},
        ended: {},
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
      lines: [
        `dropped ${test.dropped ?? 1} links of rows gone since the last run`,
      ],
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
    await scriptLedger(part, 'docs', 'Other', []);
    const pending = part.harness.state.read(managersDomainPendingSlot, 'test');

    const stage = await part.enterDemo();
    const withDemo = part.slot();
    const everyRowWithDemo = part.everyRow();
    const pendingWithDemo = pending.get();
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
    const everyRowAfterDispose = part.everyRow();
    const pendingAfterDispose = pending.get();

    const demoLinked: ManagersState = {
      managers: {
        d1: { answersForms: false },
        d5: { answersForms: true },
      },
      workers: { d2: 'd1', d3: 'd1', d4: 'd1', d6: 'd5' },
      ended: {},
    };
    expect({
      stage: stage.sessions,
      withDemo,
      everyRowWithDemo,
      pendingWithDemo,
      afterClose,
      afterDispose,
      everyRowAfterDispose,
      pendingAfterDispose,
    }).toEqual({
      stage: { boss: 'd1', audit: 'd5' },
      withDemo: demoLinked,
      everyRowWithDemo: {
        managers: { ...LINKED.managers, ...demoLinked.managers },
        workers: { ...LINKED.workers, ...demoLinked.workers },
        ended: {},
      },
      pendingWithDemo: ['d5'],
      afterClose: {
        slot: demoLinked,
        released: { events: [], messages: [] },
      },
      afterDispose: LINKED,
      everyRowAfterDispose: LINKED,
      pendingAfterDispose: ['m'],
    });
    expect(savedState(await part.fileAfterStop())).toEqual(LINKED);
  });

  it('demo_RealManagerClosed_ReleasesByItsTitle', async () => {
    const part = await startPart({
      rows: [...ROWS, ...DEMO_ROWS],
      file: JSON.stringify(LINKED),
    });
    await flush();
    part.rows.set('m', sessionRow('m', 'Docs manager'));

    await part.enterDemo();
    part.rows.set('m', sessionRow('m', 'API manager'));
    part.rows.delete('m');
    await part.emit('sessions.closed', { sessionId: 'm' });

    expect(part.released().events).toEqual([
      { managerId: 'm', managerTitle: 'API manager', workers: 1 },
    ]);
  });

  // Breaks if `chat.turnFinished` is not wired to the stop report, or the report does not reach the mailbox.
  it('stopReport_TurnFinishedOfAWorker_SendsItsManager', async () => {
    const part = await startPart({
      rows: ['m', 'w'],
      file: JSON.stringify(LINKED),
    });
    await flush();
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

    expect(part.mailed()).toEqual([
      [
        'm',
        'worker-stopped',
        expect.stringMatching(/^Worker "[\s\S]*\n> Done\.\n/),
      ],
    ]);
  });

  it.each([
    {
      given: 'a replayed spawn',
      isProcessRestarted: false,
      line: '- Subagent "Fix stop gate": unknown if it still runs',
    },
    {
      given: 'a new process after it',
      isProcessRestarted: true,
      line: '- 1 more the app has no record of',
    },
  ])(
    'stallEvent_NamesTheWorkOfTheRunningProcess: $given',
    async ({ isProcessRestarted, line }) => {
      const part = await startPart({
        rows: ['m', 'w'],
        file: JSON.stringify(LINKED),
      });
      await flush();
      await part.emit('chat.agentEvent', {
        sessionId: 'w',
        event: {
          type: 'agentSpawned',
          at: 0,
          agentId: 'a1',
          parentAgentId: MAIN_AGENT_ID,
          agentType: 'general-purpose',
          description: 'Fix stop gate',
          name: 'Fix stop gate',
          model: null,
          effort: null,
        },
        replayed: true,
      });
      if (isProcessRestarted) {
        await part.emit('chat.processStarted', { sessionId: 'w' });
      }
      part.chatSessions.set('w', {
        running: true,
        activity: 'idle',
        background: 1,
      } as ChatSessionInfo);
      await part.emit('chat.turnFinished', {
        sessionId: 'w',
        how: 'idle',
        turn: 1,
      });

      part.harness.advance(30 * 60_000);
      await flush();

      expect(part.mailed().at(-1)).toEqual([
        'm',
        'worker-stalled',
        expect.stringContaining(line),
      ]);
    },
  );

  // Breaks if the result hold is not registered with the mailbox, a turn start, a turn finish or a worker's close
  // does not reach it, its release does not reach the mailbox, or a manager's ledger the app could not read does not
  // show in the follow-ups and stale cards blocks.
  it.each<{
    given: string;
    // Scripts the manager's ledger as listed but unreadable when true.
    isLedgerUnreadable?: true;
    act(part: Part): Promise<void>;
    block: RegExp;
  }>([
    {
      given: 'a turn finish with the manager ledger listed but not read',
      isLedgerUnreadable: true,
      act: (part) =>
        part.emit('chat.turnFinished', {
          sessionId: 'w',
          how: 'idle',
          turn: 1,
        }),
      block:
        /^Stop of this turn:[\s\S]*Follow-ups not started: unavailable \(docs not read\)\n\nStale cards: unavailable \(docs not read\)$/,
    },
    {
      given: 'a turn finish',
      act: (part) =>
        part.emit('chat.turnFinished', {
          sessionId: 'w',
          how: 'idle',
          turn: 1,
        }),
      block: /^Stop of this turn:/,
    },
    {
      given: 'the worker closed',
      act: async (part) => {
        part.rows.delete('w');
        await part.emit('sessions.closed', { sessionId: 'w' });
      },
      block: /^Stop of this turn: worker closed\n/,
    },
  ])(
    'resultHold_LinkedWorkersResult_ReleasesAtItsStop: $given',
    async ({ isLedgerUnreadable, act, block }) => {
      const part = await startPart({
        rows: ['m', 'w'],
        file: JSON.stringify(LINKED),
      });
      await flush();
      if (isLedgerUnreadable === true) {
        await scriptLedgers(part, [
          { ledger: 'docs', managerSession: 'Docs', items: 'unreadable' },
        ]);
      }
      await part.emit('chat.turnStarted', { sessionId: 'w', turn: 1 });

      const isHeld = part.holdsBack({
        id: 7,
        kind: 'result',
        from: { agent: { rowId: 'w', agentId: null } },
        to: ['m'],
      } as unknown as MailMessage);
      const beforeTheStop = [...part.releasedMessages];
      await act(part);
      await vi.waitFor(() => expect(part.releasedMessages).toHaveLength(1));

      expect({
        isHeld,
        beforeTheStop,
        released: part.releasedMessages,
      }).toEqual({
        isHeld: true,
        beforeTheStop: [],
        released: [[7, { rowId: 'm', text: expect.stringMatching(block) }]],
      });
    },
  );

  // Breaks if the stop of the managers part leaves its result hold registered with the mailbox, so a later send is
  // still held back with no release to come.
  it('resultHold_Stop_DropsTheRegistration', async () => {
    const part = await startPart({
      rows: ['m', 'w'],
      file: JSON.stringify(LINKED),
    });
    await flush();
    const before = part.holdRegistrations();

    await part.harness.stop();

    expect({ before, after: part.holdRegistrations() }).toEqual({
      before: 1,
      after: 0,
    });
  });

  // Breaks if the stop report's run is not the one chat's events mark: a result sent mid-turn, or with no turn start
  // heard since the app started, is missed, one from before the turn counts, a plan hold the run began is missed, or an
  // app compaction's crossing starts a new run whose stop wakes the manager again.
  it.each<{
    given: string;
    turnStartAt?: number;
    resultAt?: number;
    kind?: 'answer';
    openWork?: true;
    planHeldAt?: number;
    compactsAfter?: true;
    stops: unknown[];
  }>([
    {
      given: 'a result sent mid-turn',
      turnStartAt: 1_000,
      resultAt: 1_500,
      stops: [
        {
          needsManager: false,
          terminal: { on: 'result', message: RESULT_ID },
          waitingOn: null,
        },
      ],
    },
    {
      given: 'an answer sent mid-turn with no open work',
      turnStartAt: 1_000,
      resultAt: 1_500,
      kind: 'answer',
      stops: [
        {
          needsManager: false,
          terminal: { on: 'answer', message: RESULT_ID },
          waitingOn: null,
        },
      ],
    },
    {
      given: 'an answer sent mid-turn with open work',
      turnStartAt: 1_000,
      resultAt: 1_500,
      kind: 'answer',
      openWork: true,
      stops: [{ needsManager: true, terminal: null, waitingOn: null }],
    },
    {
      given: 'a result from before the turn',
      turnStartAt: 1_000,
      resultAt: 500,
      stops: [{ needsManager: true, terminal: null, waitingOn: null }],
    },
    {
      given: 'a result and no turn start heard since the app started',
      resultAt: 1_500,
      stops: [
        {
          needsManager: false,
          terminal: { on: 'result', message: RESULT_ID },
          waitingOn: null,
        },
      ],
    },
    {
      given: "a plan hold for another manager's review begun in the run",
      turnStartAt: 1_000,
      planHeldAt: 1_500,
      stops: [
        { needsManager: false, terminal: { on: 'plan-hold' }, waitingOn: null },
      ],
    },
    {
      given: 'an app compaction crossing after a result',
      turnStartAt: 1_000,
      resultAt: 1_500,
      compactsAfter: true,
      stops: [
        {
          needsManager: false,
          terminal: { on: 'result', message: RESULT_ID },
          waitingOn: null,
        },
      ],
    },
  ])('stopReport_TerminalActionOfTheRun: $given', async (row) => {
    const part = await startPart({
      rows: ['m', 'w'],
      openWork: row.openWork === true ? ['w'] : [],
      file: JSON.stringify(LINKED),
    });
    await flush();
    let clock = 0;
    const moveTo = (at: number): void => {
      part.harness.advance(at - clock);
      clock = at;
    };
    const compaction = (type: 'compactionStarted' | 'compactionEnded') => ({
      sessionId: 'w',
      event:
        type === 'compactionStarted'
          ? { type, at: clock, trigger: 'app' }
          : {
              type,
              at: clock,
              trigger: 'app',
              outcome: 'done',
              beforeTokens: null,
              durationMs: null,
            },
      replayed: false,
    });
    if (row.turnStartAt !== undefined) {
      moveTo(row.turnStartAt);
      await part.emit('chat.turnStarted', { sessionId: 'w', turn: 1 });
    }
    if (row.planHeldAt !== undefined) {
      part.state
        .publish(workflowFlowsSlot)
        .set(
          'w',
          heldStageFlow('w', { reviewer: 'n', heldAt: row.planHeldAt }),
        );
    }
    if (row.resultAt !== undefined) {
      part.setMail(workerResultMail(row.resultAt, row.kind));
    }
    moveTo(2_000);
    await part.emit('chat.turnFinished', { sessionId: 'w', how: 'idle' });
    await flush();
    if (row.compactsAfter === true) {
      moveTo(3_000);
      await part.emit('chat.agentEvent', compaction('compactionStarted'));
      await part.emit('chat.turnStarted', { sessionId: 'w', turn: 2 });
      await part.emit('chat.agentEvent', compaction('compactionEnded'));
      await part.emit('chat.turnFinished', { sessionId: 'w', how: 'idle' });
      await flush();
    }

    expect(
      part.sentData.flatMap(([, data]) => {
        const stop = data as {
          kind?: string;
          needsManager?: boolean;
          terminal?: unknown;
          waitingOn?: unknown;
        } | null;
        return stop?.kind === 'worker-stopped'
          ? [
              {
                needsManager: stop.needsManager,
                terminal: stop.terminal,
                waitingOn: stop.waitingOn,
              },
            ]
          : [];
      }),
    ).toEqual(row.stops);
  });

  // Breaks if `chat.turnFinished` does not reach the stop gate, or reaches it after the stop report reads its outcome,
  // so a stop that went through unjudged after a block reads as blocked and cleared.
  it('stopGate_TurnFinishedAfterABlock_ReportsALetThrough', async () => {
    let contentId = 'c1';
    const part = await startPart({
      rows: ['m', 'w'],
      file: JSON.stringify(LINKED),
      factsOf: async () => ({
        roots: [
          {
            root: '/work/app',
            branch: 'main',
            head: 'h1',
            base: null,
            contentId,
            diff: null,
            deletedTests: [],
            skippedTests: [],
            commits: [],
            unknown: null,
          },
        ],
        checks: [],
      }),
    });
    await flush();
    await part.emit('chat.turnStarted', { sessionId: 'w', turn: 1 });
    contentId = 'c2';

    const reply = await part.askHook(STOP_GATE_HOOK, 'w', { mode: 'stop' });
    await part.emit('chat.turnFinished', { sessionId: 'w', how: 'idle' });

    expect({ reply, mailed: part.mailed() }).toEqual({
      reply: expect.objectContaining({ remind: true }),
      mailed: [
        [
          'm',
          'worker-stopped',
          expect.stringContaining(
            `\nStop gate: let through after 1 nudge; missing: ${SILENT_STOP_LINE} (and 1 more)`,
          ),
        ],
      ],
    });
  });

  // Breaks if `chat.turnFinished` is not wired to the review reminder, or a user's stop does not hold the manager
  // before the reminder is sent, so the reminder undoes the stop.
  it.each<{ given: string; stopped: boolean; held: MailboxCall[] }>([
    { given: 'a finished turn', stopped: false, held: [] },
    { given: 'a stopped turn', stopped: true, held: [['hold', 'm']] },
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

    expect(part.mailbox).toEqual([
      ...row.held,
      [
        'send',
        'm',
        'review-reminder',
        expect.stringMatching(
          /^Worker forms wait for your review: "Pick a name" from [^(]+\(round_id r1\)\./,
        ),
      ],
    ]);
  });

  // Breaks if the start stops holding workflow's folds until managers.json's load and chat's restore both settle.
  it('holdFoldsUntil_PendingUntilTheLoadAndTheRestoreSettle', async () => {
    const part = await startPart({
      rows: ['m', 'w'],
      file: JSON.stringify(LINKED),
      holdsRead: true,
    });
    const stateOfHold = async () => {
      // startPart starts the part, then restarts it to read the file: the last hold is the live start's.
      const hold = part.foldHolds().at(-1);
      if (hold === undefined) {
        return 'not held';
      }
      const pending = {};
      const first = await Promise.race([
        hold.then(() => 'settled'),
        flush().then(() => pending),
      ]);
      return first === pending ? 'pending' : 'settled';
    };

    const beforeEither = await stateOfHold();
    part.restored.resolve();
    const restoredOnly = await stateOfHold();
    part.heldRead.resolve();
    const both = await stateOfHold();

    expect({
      holds: part.foldHolds().length,
      beforeEither,
      restoredOnly,
      both,
    }).toEqual({
      holds: 2,
      beforeEither: 'pending',
      restoredOnly: 'pending',
      both: 'settled',
    });
  });

  // Breaks if a quit or a reload frees the forms held for a manager, or a
  // switch-off leaves them held for a manager with no tools to pass them.
  it.each([
    { stop: 'quit', parks: 1 },
    { stop: 'restart', parks: 1 },
    { stop: 'end', parks: 0 },
  ] as const)(
    'a stop of kind $stop parks the presenter route $parks time(s)',
    async ({ stop, parks }) => {
      const part = await startPart({ rows: [], file: JSON.stringify(LINKED) });
      const before = part.parks();

      await part.harness.stop(stop);

      expect(part.parks() - before).toBe(parks);
    },
  );

  // Breaks if forms can reopen before the manager's presenter route answers from managers.json.
  it('holdPresenters_PendingUntilTheLoadSettles', async () => {
    const part = await startPart({
      rows: ['m', 'w'],
      file: JSON.stringify(LINKED),
      holdsRead: true,
    });
    let isSettled = false;
    // startPart starts the part, then restarts it to read the file: the last hold is the live start's.
    void part
      .presenterHolds()
      .at(-1)
      ?.then(() => {
        isSettled = true;
      });

    await flush();
    const beforeRead = isSettled;
    part.heldRead.resolve();
    await flush();

    expect([beforeRead, isSettled]).toEqual([false, true]);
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
    const beforeRestore = part.mailed().length;

    part.restored.resolve();
    await flush();

    expect({ beforeRestore, mailed: part.mailed() }).toEqual({
      beforeRestore: 0,
      mailed: [
        [
          'm',
          'review-reminder',
          expect.stringMatching(
            /^Worker forms wait for your review: "Pick a name" from [^(]+\(round_id r1\)\./,
          ),
        ],
      ],
    });
  });

  // Breaks if the command is not wired, or is wired to other state than the real links, the rows' host ids or forms.
  it('forwardFormApproval_RunsFromTheManagersCommands', async () => {
    const part = await startPart({
      rows: ROWS,
      file: JSON.stringify(LINKED),
    });
    await flush();
    part.rows.set('m', { ...sessionRow('m', 'Docs'), hostSessionId: 'host-m' });

    await part.harness.started().commands.forwardFormApproval({
      arg: { worker: 'w', roundId: 'r' },
      callerSessionId: 'm',
    });

    expect(part.intoTurn).toEqual([['w', 'Approved in form: push main']]);
  });

  // Breaks if the command is not wired, or is wired to other state than the real links or chat's `userTyped`.
  it('forwardChatApproval_RunsFromTheManagersCommands', async () => {
    const part = await startPart({
      rows: ROWS,
      file: JSON.stringify(LINKED),
    });
    await flush();

    await part.harness.started().commands.forwardChatApproval({
      arg: { worker: 'w', quote: 'push it' },
      callerSessionId: 'm',
    });

    expect(part.intoTurn).toEqual([
      ['w', `The user wrote in their manager's chat: "yes, push it to origin"`],
    ]);
  });

  // Breaks if the command is not wired, or is wired to other state than the real links or chat's controls.
  it('setWorkerModel_RunsFromTheManagersCommands', async () => {
    const part = await startPart({
      rows: ROWS,
      file: JSON.stringify(LINKED),
    });
    await flush();
    publishChat(part, { w: BOTH_ROLES });
    const run = (callerSessionId: string, model: string) =>
      part.harness.started().commands.setWorkerModel({
        arg: { worker: 'w', model, effort: '' },
        callerSessionId,
      });

    expect(() => run('p', 'opus')).toThrow('w is not a worker of this manager');
    expect(() => run('m', 'gpt')).toThrow('unknown model "gpt"');
    await run('m', 'opus');

    expect(part.picks).toEqual([['w', 'model', 'opus']]);
  });

  // Breaks if the command is not wired, refuses a caller that is no manager, or picks on a row that is no manager.
  it('setManagerModel_RunsFromAnyCaller', async () => {
    const part = await startPart({
      rows: ROWS,
      file: JSON.stringify(LINKED),
    });
    await flush();
    publishChat(part, { m: BOTH_ROLES, w: BOTH_ROLES });
    const run = (manager: string) =>
      part.harness.started().commands.setManagerModel({
        arg: { manager, model: 'opus', effort: '' },
      });

    expect(() => run('w')).toThrow('w is not a manager');
    await run('m');

    expect(part.picks).toEqual([['m', 'model', 'opus']]);
  });

  // Breaks if the command is not wired, works on other state than the real links, closes or retitles the wrong row, or
  // leaves the worker with the closed manager, so its close releases it.
  it('takeOver_RunsFromTheManagersCommands', async () => {
    const entry = { answersForms: false };
    const part = await startPart({
      rows: ROWS,
      file: JSON.stringify({
        managers: { m: entry, n: entry },
        workers: { w: 'm' },
      }),
    });
    await flush();

    await part.harness.started().commands.takeOver({
      arg: { from: 'm', title: '' },
      callerSessionId: 'n',
    });
    const afterTakeOver = part.slot();
    await part.emit('chat.sessionClosed', closedEvent('m'));

    expect({
      afterTakeOver,
      closes: part.closes,
      titlesSet: part.titlesSet,
      released: part.released().events,
      afterClose: part.slot(),
    }).toEqual({
      afterTakeOver: {
        managers: { m: entry, n: entry },
        workers: { w: 'n' },
        ended: {},
      },
      closes: [['m', 'user']],
      titlesSet: [['n', 'user', 'Docs']],
      released: [{ managerId: 'm', managerTitle: 'Docs', workers: 0 }],
      afterClose: { managers: { n: entry }, workers: { w: 'n' }, ended: {} },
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

    await part.emit('chat.turnFinished', { sessionId: 'w', how: 'idle' });
    await part.emit('chat.sessionCleared', { sessionId: 'w' });
    await part.emit('chat.turnFinished', { sessionId: 'w', how: 'idle' });

    expect(part.mailed().length).toBe(2);
  });

  // Breaks if a held worker's stall timer is not wired to the plugin's timers or the `stallMinutes` setting.
  it('stopReport_HeldEndPastTheStallTime_SendsAStallReport', async () => {
    const part = await startPart({
      rows: ['m', 'w'],
      file: JSON.stringify(LINKED),
    });
    await flush();
    part.chatSessions.set('w', {
      running: true,
      activity: 'idle',
      background: 1,
    } as ChatSessionInfo);

    await part.emit('chat.turnFinished', { sessionId: 'w', how: 'idle' });
    part.harness.advance(30 * 60_000 - 1);
    await flush();
    const beforeTheStallTime = part.mailed().map(([, kind]) => kind);
    part.harness.advance(1);
    await flush();

    expect({ beforeTheStallTime, mailed: part.mailed() }).toEqual({
      beforeTheStallTime: ['worker-stopped'],
      mailed: [
        ['m', 'worker-stopped', expect.stringContaining('It still waits on')],
        [
          'm',
          'worker-stalled',
          expect.stringContaining('waits past the stall time'),
        ],
      ],
    });
  });

  // Breaks if a held manager's turn does not lead with the held note, a held worker's or an unheld manager's does, or
  // the reader outlives the part.
  it('heldPrefix_LeadsOnlyAHeldManager', async () => {
    const part = await startPart({
      rows: ROWS,
      file: JSON.stringify(LINKED),
      held: { m: 2, w: 2 },
    });
    await flush();
    const held = {
      m: part.sendPrefixesOf('m'),
      w: part.sendPrefixesOf('w'),
    };

    await part.harness.stop();

    expect({ held, afterStop: part.sendPrefixesOf('m') }).toEqual({
      held: {
        m: [appNoteBlock('managers', heldNote(2)), null],
        w: [null, null],
      },
      afterStop: [],
    });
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

  // Breaks if the manager exemption is not added, reads the demo step's managers, or outlives the stop.
  it('managerExemption_Registered', async () => {
    const part = await startPart({
      rows: [...ROWS, ...DEMO_ROWS],
      file: JSON.stringify(LINKED),
    });
    await flush();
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
      added: 1,
      answering: 1,
      linked: 'manager "Docs" runs sessions commands on "Fix login"',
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
        ['p', 'model', 'opus'],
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
        ['p', 'model', 'opus'],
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
        flaggedWakeStreak: 3,
        lookupNudgeAfter: 6,
        staleCardHours: 24,
        role: 'manager',
        cardFreeRoles: ['artifact-publisher'],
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

  // Breaks if the switch line reads a stale switch, the route stops carrying the hooks, or a demo takes a real worker's
  // route or leaves its own workers without one.
  it('route_PresentsAWorkerInItsManager', async () => {
    const part = await startPart({ rows: [...ROWS, ...DEMO_ROWS] });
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
    await part.enterDemo();
    const real = part.route('w');
    const inDemo = {
      worker: real?.presentIn,
      switchLine:
        real === null ? null : hookLines(real.hooks, beforeUser, noLog)[0],
      demoWorker: part.route('d2')?.presentIn,
    };

    expect({
      raised,
      switchLines,
      worker: part.route('w'),
      manager: part.route('m'),
      plain: part.route('p'),
      inDemo,
    }).toEqual({
      // The second attach is the same link again and changes nothing.
      raised: [1, 2, 2, 3],
      switchLines: [
        null,
        expect.stringMatching(/^Answers forms switch: off\./),
        expect.stringMatching(/^Answers forms switch: off\./),
        expect.stringMatching(/^Answers forms switch: on\./),
      ],
      worker: {
        presentIn: 'm',
        reviews: true,
        hooks: expect.any(Array),
        sections: [expect.objectContaining({ heading: 'Decisions:' })],
      },
      manager: null,
      plain: null,
      inDemo: {
        worker: 'm',
        switchLine: expect.stringMatching(/^Answers forms switch: on\./),
        demoWorker: 'd1',
      },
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

  // Breaks if the toggle sets a role before its guards refuse the row, tags a connected row, which has no role, or an
  // untag to the role that makes a manager does nothing and says nothing.
  it.each<{
    given: string;
    rowId: string;
    defaultRole?: string;
    connected?: readonly string[];
    text: string;
  }>([
    {
      given: 'a demo row',
      rowId: 'd1',
      text: 'Auri Build Master is a demo session',
    },
    {
      given: 'a row sessions does not hold',
      rowId: 'x',
      text: 'no session row x',
    },
    {
      given: 'a connected row',
      rowId: 'p',
      connected: ['p'],
      text: 'Plain is a connected session and has no role',
    },
    {
      given: 'an untag whose default role is the managers role',
      rowId: 'm',
      defaultRole: 'manager',
      text: "Docs cannot be untagged: chat's default role manager is the managers role",
    },
  ])('toggle_RefusedRow_SetsNoRole: $given', async (test) => {
    const part = await startPart({
      rows: [...ROWS, ...DEMO_ROWS],
      file: JSON.stringify(LINKED),
      roles: { m: 'manager' },
      defaultRole: test.defaultRole,
      connected: test.connected,
    });
    await flush();
    if (test.connected !== undefined) {
      part.restored.resolve();
      await flush();
    }
    await part.enterDemo();
    const before = part.slot();

    await expect(part.call('toggleManager', test.rowId)).rejects.toThrow(
      test.text,
    );

    expect({ setRoles: part.setRoles, slot: part.slot() }).toEqual({
      setRoles: [],
      slot: before,
    });
  });

  // Breaks if a role listener's step applies the role it heard rather than the row's role as the step runs, so the
  // first toggle's late listener re-tags the row the second toggle untagged.
  it('toggle_TwiceBeforeTheListenerRuns_TagsOnceAndUntagsOnce', async () => {
    const part = await startPart({ rows: ROWS });

    await Promise.all([
      part.call('toggleManager', 'p'),
      part.call('toggleManager', 'p'),
    ]);
    await flush();

    expect({
      setRoles: part.setRoles,
      slot: part.slot(),
      lines: part.lines(),
    }).toEqual({
      setRoles: [
        ['p', 'manager'],
        ['p', 'worker'],
      ],
      slot: EMPTY_MANAGERS_STATE,
      lines: ['manager tagged: Plain', 'manager untagged: Plain, released 0'],
    });
  });

  // Breaks if the toggle sets no role or the wrong one, waits on the role listener to apply it, or the tag leaves the
  // manager model and effort out.
  it('toggle_SetsTheRole_AppliesItWithControls', async () => {
    const part = await startPart({
      rows: ROWS,
      file: JSON.stringify(LINKED),
      rolesUnheard: true,
    });
    await flush();
    publishChat(part, { m: BOTH_ROLES, p: BOTH_ROLES });

    await part.call('toggleManager', 'p');
    await part.call('toggleManager', 'm');

    expect({
      setRoles: part.setRoles,
      slot: part.slot(),
      picks: part.picks,
    }).toEqual({
      setRoles: [
        ['p', 'manager'],
        ['m', 'worker'],
      ],
      slot: {
        managers: { p: { answersForms: false } },
        workers: {},
        ended: {},
      },
      picks: [
        ['p', 'model', 'opus'],
        ['p', 'effort', 'medium'],
      ],
    });
  });

  // Breaks if a role change another path makes leaves the entry or its line out, or a change to a role other than the
  // setting's leaves the row a manager.
  it('roleChanged_TagsThenUntagsWithTheirLines', async () => {
    const part = await startPart({ rows: ROWS });
    part.harness.pushSettings({
      layout: 'default',
      model: '',
      effort: '',
      stallMinutes: 30,
      flaggedWakeStreak: 3,
      lookupNudgeAfter: 6,
      staleCardHours: 24,
      role: 'manager',
      cardFreeRoles: ['artifact-publisher'],
    });

    await part.changeRole('p', 'manager');
    const tagged = part.slot();
    await part.changeRole('p', 'reviewer');

    expect({ tagged, untagged: part.slot(), lines: part.lines() }).toEqual({
      tagged: {
        managers: { p: { answersForms: false } },
        workers: {},
        ended: {},
      },
      untagged: EMPTY_MANAGERS_STATE,
      lines: ['manager tagged: Plain', 'manager untagged: Plain, released 0'],
    });
  });

  it('managerRowsFile_FollowsATagAndAnUntag', async () => {
    const part = await startPart({ rows: ROWS, file: JSON.stringify(LINKED) });
    const listed = async (): Promise<unknown> =>
      JSON.parse(
        (await readIfPresent(
          part.harness.files,
          '/home/.agents/wigley-ai-gui-dev/manager-rows.json',
        )) ?? 'null',
      );

    await part.changeRole('p', 'manager');
    await flush();
    const tagged = await listed();
    await part.changeRole('m', 'worker');
    await flush();

    expect({ tagged, untagged: await listed() }).toEqual({
      tagged: { rows: ['m', 'p'] },
      untagged: { rows: ['p'] },
    });
  });

  // Breaks if the restore keeps the entry of a row holding another role, drops a manager saved before roles or its
  // workers, misses a row whose role is the setting's, owes a reconciled row a role note, or leaves the pins of a
  // running worker whose manager lost its entry unmarked.
  it.each<{
    given: string;
    roles: Record<string, string>;
    state: ManagersState;
    roleOfM: string;
    moved: string[];
  }>([
    {
      given: 'a manager saved with role worker loses its entry',
      roles: { m: 'worker' },
      state: EMPTY_MANAGERS_STATE,
      roleOfM: 'worker',
      moved: ['m', 'w'],
    },
    {
      given: 'a manager saved with no role takes the role and keeps its worker',
      roles: {},
      state: LINKED,
      roleOfM: 'manager',
      moved: [],
    },
    {
      given: 'a row whose role is manager and has no entry gets one',
      roles: { m: 'manager', p: 'manager' },
      state: {
        managers: {
          m: { answersForms: false },
          p: { answersForms: false },
        },
        workers: { w: 'm' },
        ended: {},
      },
      roleOfM: 'manager',
      moved: [],
    },
  ])('restore_ReconcilesEachRowWithItsRole: $given', async (test) => {
    const part = await startPart({
      rows: ROWS,
      file: JSON.stringify(LINKED),
      roles: test.roles,
    });
    await flush();
    publishChat(
      part,
      { m: [], w: [], p: [] },
      { running: true, activity: 'idle' },
    );

    part.restored.resolve();
    await flush();

    expect({
      slot: part.slot(),
      roleOfM: part.roleOf('m'),
      mailed: part.mailed(),
      moved: part.pinsMoved,
    }).toEqual({
      slot: test.state,
      roleOfM: test.roleOfM,
      mailed: [],
      moved: test.moved,
    });
  });

  // Breaks if a toggle heard before chat's restore settles refuses a row chat has not written yet as connected.
  it('toggle_BeforeRestore_WaitsForTheRow', async () => {
    const part = await startPart({ rows: ROWS, connected: ['p'] });

    const toggled = part.call('toggleManager', 'p');
    await flush();
    part.chatSessions.set('p', {
      running: false,
      activity: 'idle',
    } as ChatSessionInfo);
    part.restored.resolve();
    await toggled;

    expect(part.slot()).toEqual({
      managers: { p: { answersForms: false } },
      workers: {},
      ended: {},
    });
  });

  // Breaks if a change of the `role` setting leaves the entries on the old role, keeps the old manager's workers, or
  // leaves a row whose turn runs untold of its tag or untag, or tells a resting row, whose next start carries its role.
  it.each<{
    given: string;
    running: boolean;
    mailed: [string, MailKind, string][];
  }>([
    { given: 'resting rows', running: false, mailed: [] },
    {
      given: 'rows whose turn runs',
      running: true,
      mailed: [
        ['m', 'role-changed', UNTAGGED_NOTE],
        ['p', 'role-changed', TAGGED_NOTE],
      ],
    },
  ])('roleSetting_ChangeReconcilesEveryRow: $given', async (test) => {
    const part = await startPart({
      rows: ROWS,
      file: JSON.stringify(LINKED),
      roles: { m: 'manager', p: 'lead' },
      pinnedRules: true,
    });
    await flush();
    const session: Pick<ChatSessionInfo, 'running' | 'activity'> = {
      running: test.running,
      activity: test.running ? 'working' : 'idle',
    };
    publishChat(part, { m: [], p: [] }, session);

    part.harness.pushSettings({
      layout: 'default',
      model: '',
      effort: '',
      stallMinutes: 30,
      flaggedWakeStreak: 3,
      lookupNudgeAfter: 6,
      staleCardHours: 24,
      role: 'lead',
      cardFreeRoles: ['artifact-publisher'],
    });
    await flush();

    expect({ slot: part.slot(), mailed: part.mailed() }).toEqual({
      slot: {
        managers: { p: { answersForms: false } },
        workers: {},
        ended: {},
      },
      mailed: test.mailed,
    });
  });

  // Breaks if a row started as a manager is not one at its open, or is sent the role note its start carried.
  it('sessionOpened_ManagerRole_TagsWithNoNote', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { n: 'manager' },
      running: ['n'],
    });

    await part.emit('chat.sessionOpened', openedEvent('n', {}));

    expect({
      slot: part.slot(),
      setRoles: part.setRoles,
      mailed: part.mailed(),
    }).toEqual({
      slot: {
        managers: { n: { answersForms: false } },
        workers: {},
        ended: {},
      },
      setRoles: [],
      mailed: [],
    });
  });

  // Breaks if a manager's launch picks do not reach the tag, so its named model is switched to the managers setting,
  // or a worker's outlive its open, so a later toggle keeps the worker's model.
  it.each<{ given: string; role: string; toggle: boolean; picks: string[][] }>([
    {
      given: 'started as a manager',
      role: 'manager',
      toggle: false,
      picks: [['n', 'effort', 'medium']],
    },
    {
      given: 'started as a worker, then toggled',
      role: 'worker',
      toggle: true,
      picks: [
        ['n', 'model', 'opus'],
        ['n', 'effort', 'medium'],
      ],
    },
  ])(
    'sessionOpened_LaunchPicks_KeptOnlyByTheOpeningTag: $given',
    async (row) => {
      const part = await startPart({ rows: ROWS, roles: { n: row.role } });
      await flush();
      publishChat(part, { n: BOTH_ROLES });

      await part.emit(
        'chat.sessionOpened',
        openedEvent('n', { launchPicks: { model: 'opus' } }),
      );
      if (row.toggle) {
        await part.call('toggleManager', 'n');
      }

      expect(part.picks).toEqual(row.picks);
    },
  );

  // Breaks if a tag's note does not reach the mailbox, or a resting row, whose next process start carries the manager
  // rules, is sent it.
  it.each<{
    given: string;
    running: boolean;
    mailed: [string, MailKind, string][];
  }>([
    {
      given: 'an idle row with its process up',
      running: true,
      mailed: [['p', 'role-changed', TAGGED_NOTE]],
    },
    { given: 'a resting row', running: false, mailed: [] },
  ])('roleNote_TaggedRow: $given', async (test) => {
    const part = await startPart({ rows: ROWS, pinnedRules: true });
    publishChat(part, { p: [] }, { running: test.running, activity: 'idle' });

    await part.call('toggleManager', 'p');
    await flush();

    expect(part.mailed()).toEqual(test.mailed);
  });

  it('tag_RunningRow_MarksItsPinsOnceTheManagerRulesAreRead', async () => {
    const part = await startPart({
      rows: ROWS,
      pinnedRules: true,
      running: ['p'],
    });
    await flush();
    scriptShow(part.harness.processes, STANDING_ARGS, exitedZero(''));
    scriptNoDecisionsInForce(part, ['harness']);
    await scriptLedger(part, 'harness', 'Plain', []);
    await settleChecks(part);
    const pinnedHeld = deferred<void>();
    const realRead = part.harness.files.read.bind(part.harness.files);
    vi.spyOn(part.harness.files, 'read').mockImplementation(async (path) => {
      if (path === PINNED_MANAGER_PATH) {
        await pinnedHeld.promise;
      }
      return realRead(path);
    });
    await part.harness.files.write(PINNED_MANAGER_PATH, 'Edited rules.\n');

    await part.call('toggleManager', 'p');
    await settleChecks(part);
    const whileReading = {
      mailed: part.mailed(),
      moved: [...part.pinsMoved],
      waits: part.noteRead('p').includes(undefined),
    };
    pinnedHeld.resolve();
    await flush();

    expect({
      whileReading,
      moved: part.pinsMoved,
      note: noteText(part, 'p'),
    }).toEqual({
      whileReading: {
        mailed: [['p', 'role-changed', TAGGED_NOTE]],
        moved: [],
        waits: true,
      },
      moved: ['p'],
      note: expect.stringContaining(`Edited rules.${folderLine}`),
    });
  });

  // Breaks if the reader misses a linked worker, its manager's worker rules or the app's pinned worker rules, misses a
  // launch before its link lands, or gives a manager, an unlinked row or a manager-role launch a worker note.
  it.each<{
    given: string;
    rowId: string;
    startedBy: string | null;
    roles?: Record<string, string>;
    note: 'worker' | 'manager rules' | 'pending manager rules' | null;
  }>([
    { given: 'a linked worker', rowId: 'w', startedBy: null, note: 'worker' },
    {
      given: 'a row a manager launched, before its link lands',
      rowId: 'n',
      startedBy: 'm',
      note: 'worker',
    },
    {
      given: 'a manager-role row a manager launched',
      rowId: 'n',
      startedBy: 'm',
      roles: { m: 'manager', n: 'manager' },
      note: 'pending manager rules',
    },
    {
      given: 'a row a plain row launched',
      rowId: 'n',
      startedBy: 'p',
      note: null,
    },
    { given: 'a manager', rowId: 'm', startedBy: null, note: 'manager rules' },
    { given: 'an unlinked row', rowId: 'p', startedBy: null, note: null },
  ])(
    'rowInstructions_WorkerNote: $given',
    async ({ rowId, startedBy, roles, note }) => {
      const part = await startPart({
        rows: ROWS,
        file: JSON.stringify(LINKED),
        roles,
        pinnedRules: true,
      });
      await flush();
      part.harness.processes.script(
        'decision',
        workerRulesArgs('harness'),
        exitedZero(`${HARNESS_RULES}\n`),
      );
      scriptShow(part.harness.processes, STANDING_ARGS, exitedZero(''));
      scriptNoDecisionsInForce(part, ['harness']);
      await scriptLedger(part, 'harness', 'Docs', []);
      await settleRuns();
      const expected = {
        worker: workerNote(
          { title: 'Docs', rowId: 'm', rules: [HARNESS_RULES_BLOCK] },
          PINNED_WORKER,
        ).join('\n\n'),
        'manager rules': PINNED_MANAGER_READ,
        'pending manager rules': `${PINNED_MANAGER_READ}\n\n${domainPendingNote('New work')}`,
      };

      expect(part.rowNote({ rowId, startedBy })).toBe(
        note === null ? null : expected[note],
      );
    },
  );

  // Breaks if a demo hides a real worker's note or a real manager's standing blocks, or a demo worker loses its note.
  it('rowInstructions_Demo_LeavesRealRowsTheirOwn', async () => {
    const part = await startPart({
      rows: [...ROWS, ...DEMO_ROWS],
      roles: { m: 'manager' },
      file: JSON.stringify(LINKED),
      pinnedRules: true,
    });
    await flush();
    const { processes } = part.harness;
    processes.script(
      'decision',
      workerRulesArgs('harness'),
      exitedZero(`${HARNESS_RULES}\n`),
    );
    scriptShow(processes, STANDING_ARGS, exitedZero(`${STANDING_LINES}\n`));
    scriptNoDecisionsInForce(part, ['harness']);
    await scriptLedger(part, 'harness', 'Docs', []);
    await settleRuns();
    const reads = () => ({
      workerStart: part.rowNote({ rowId: 'w', startedBy: null }),
      workerChanged: part.noteRead('w'),
      managerStart: part.rowNote({ rowId: 'm', startedBy: null }),
      managerChanged: part.noteRead('m'),
    });

    const before = reads();
    await part.enterDemo();
    const during = reads();
    const demoWorker = part.rowNote({ rowId: 'd2', startedBy: null });

    expect({ before, during, demoWorker }).toEqual({
      before: {
        ...before,
        workerStart: workerNote(
          { title: 'Docs', rowId: 'm', rules: [HARNESS_RULES_BLOCK] },
          PINNED_WORKER,
        ).join('\n\n'),
        managerStart: `${PINNED_MANAGER_READ}\n\nStanding instructions (harness)\n${STANDING_LINES}`,
      },
      during: before,
      demoWorker: workerNote(
        { title: 'Auri Build Master', rowId: 'd1', rules: [] },
        PINNED_WORKER,
      ).join('\n\n'),
    });
  });

  // Breaks if a worker's note misses a node's worker rules, takes them out of root-first order, repeats one, or heads
  // them other than by node.
  it('rowInstructions_WorkerNote_CarriesRulesFromEachNodeRootFirst', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager', p: 'manager' },
      file: JSON.stringify(TWO_MANAGERS),
    });
    await flush();
    scriptTreeWorkerRules(part);
    await scriptTree(part, TIKI_TREE);

    expect(part.rowNote({ rowId: 'w', startedBy: null })).toBe(
      docsNote(MANAGERS_BLOCK, TIKI_BLOCK),
    );
  });

  // Breaks if a node's worker brief is missing from a worker's note or sits anywhere but right after that node's rules.
  it('rowInstructions_WorkerNote_CarriesEachBriefAfterItsNodesRules', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager', p: 'manager' },
      file: JSON.stringify(TWO_MANAGERS),
    });
    await flush();
    scriptTreeDecisions(part);
    scriptTreeWorkerRules(part);
    scriptNoDecisionsInForce(part, ['tiki-smash', 'ng-framework']);
    await part.harness.files.write(
      '/domains/managers/worker-brief.md',
      `${MANAGERS_BRIEF}\n`,
    );
    await scriptTree(part, TIKI_TREE);

    expect(part.rowNote({ rowId: 'w', startedBy: null })).toBe(
      docsNote(
        MANAGERS_BLOCK,
        `Brief from managers:\n${MANAGERS_BRIEF}`,
        TIKI_BLOCK,
      ),
    );
  });

  // Breaks if a launch does not start its card domain's decisions read, its first start drops the cards line or the
  // Not read line of a read still in flight, or the decisions that read brings never reach the worker once its cards
  // link.
  it('rowInstructions_WorkerNote_LaunchCardDomainReadMarksTheWorker', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify(LINKED),
    });
    await flush();
    const { processes } = part.harness;
    scriptDocsManagerReads(part);
    const otherRead = deferred<ProcessResult>();
    scriptOtherCardReads(part, otherRead.promise);
    await scriptLedgers(part, [
      { ledger: 'docs', managerSession: 'Docs', items: [] },
      { ledger: 'other', managerSession: 'Elsewhere', items: [OTHER_CARD] },
    ]);
    await settleRuns();

    part.launchRefusal({ callerRowId: 'm', role: null, cards: ['other/I4'] });
    await flush();
    const isReadAtLaunch = processes.runs.some(
      ({ args }) => args.join(' ') === beyondArgs('other').join(' '),
    );
    part.chatSessions.set('n', { running: true } as ChatSessionInfo);
    const first = part.rowNote({
      rowId: 'n',
      startedBy: 'm',
      cards: ['other/I4'],
    });
    await part.emit(
      'chat.sessionOpened',
      openedEvent('n', { startedBy: 'm', cards: ['other/I4'] }),
    );
    otherRead.resolve(exitedZero(`${OTHER_RECORD}\n`));
    await settleChecks(part);

    expect({
      isReadAtLaunch,
      first,
      moved: part.pinsMoved.includes('n'),
      later: noteText(part, 'n'),
    }).toEqual({
      isReadAtLaunch: true,
      first: otherCardNote([]),
      moved: true,
      later: otherCardNote([
        `Pinned and open decisions (other)\n${OTHER_RECORD}`,
      ]),
    });
  });

  // Breaks if a changed-pins read gives a worker's note while its card domain's decisions read is in flight, so the
  // note names those decisions not read, or still waits once the read lands.
  it('rowInstructions_NoteRead_WaitsForTheCardDomainRead', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify({
        ...LINKED,
        wants: wantsWith({ w: ['other/I4'] }),
      }),
    });
    await flush();
    scriptDocsManagerReads(part);
    const otherRead = deferred<ProcessResult>();
    scriptOtherCardReads(part, otherRead.promise);
    await scriptLedgers(part, [
      { ledger: 'docs', managerSession: 'Docs', items: [] },
      { ledger: 'other', managerSession: 'Elsewhere', items: [OTHER_CARD] },
    ]);
    await settleRuns();
    part.chatSessions.set('w', { running: true } as ChatSessionInfo);
    part.rowNote({ rowId: 'w', startedBy: null });

    const whileReading = part.noteRead('w');
    otherRead.resolve(exitedZero(`${OTHER_RECORD}\n`));
    await settleRuns();
    const afterRead = part.noteRead('w');

    expect({
      whileReading: whileReading.includes(undefined),
      afterRead: afterRead.includes(undefined),
    }).toEqual({ whileReading: true, afterRead: false });
  });

  // Breaks if a rebind that moves a manager's domains, with no worker-rules file changing, leaves its running worker's
  // pins unmarked.
  it('workerRules_ManagerDomainsChange_MarksItsWorkers', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager', p: 'manager' },
      file: JSON.stringify(TWO_MANAGERS),
    });
    await flush();
    scriptTreeWorkerRules(part);
    await scriptTree(part, TIKI_TREE);
    part.chatSessions.set('w', { running: true } as ChatSessionInfo);
    part.harness.advance(60_000);
    await settleChecks(part);
    part.pinsMoved.length = 0;

    await scriptTree(part, [
      { ledger: 'managers', managerSession: 'Work Harness', parent: null },
      { ledger: 'tiki-smash', managerSession: 'Plain', parent: 'managers' },
      { ledger: 'ng-framework', managerSession: 'Docs', parent: 'managers' },
    ]);
    // The rebind's `domain.json` writes, which list the ledgers again.
    await part.harness.files.write('/domains/tiki-smash/domain.json', '{}\n');
    await part.harness.files.write('/domains/ng-framework/domain.json', '{}\n');
    await settleChecks(part);

    expect({
      moved: part.pinsMoved,
      note: noteText(part, 'w'),
    }).toEqual({ moved: ['w'], note: docsNote(MANAGERS_BLOCK, NG_BLOCK) });
  });

  // Breaks if a manager whose rebind leaves it with no domain leaves its running worker's pins unmarked.
  it('workerRules_ManagerLosesItsLastDomain_MarksItsWorkers', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager', p: 'manager' },
      file: JSON.stringify(TWO_MANAGERS),
    });
    await flush();
    scriptTreeWorkerRules(part);
    await scriptTree(part, TIKI_TREE);
    part.chatSessions.set('w', { running: true } as ChatSessionInfo);
    part.harness.advance(60_000);
    await settleChecks(part);
    part.pinsMoved.length = 0;

    await scriptTree(part, [
      { ledger: 'managers', managerSession: 'Work Harness', parent: null },
      { ledger: 'tiki-smash', managerSession: 'Plain', parent: 'managers' },
      { ledger: 'ng-framework', managerSession: 'Plain', parent: 'managers' },
    ]);
    // The rebind's `domain.json` write, which lists the ledgers again.
    await part.harness.files.write('/domains/tiki-smash/domain.json', '{}\n');
    await settleChecks(part);

    expect({
      moved: part.pinsMoved,
      note: noteText(part, 'w'),
    }).toEqual({ moved: ['w'], note: docsNote() });
  });

  // Breaks if a worker whose process started before a node's first read is not marked once it lands, is marked before
  // it, or is marked again by a change of a node its manager does not hold.
  it('workerRules_FirstReadAfterStart_MarksTheWorkerOnce', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager', p: 'manager' },
      file: JSON.stringify({ ...TWO_MANAGERS, workers: { w: 'm', n: 'm' } }),
    });
    await flush();
    scriptTreeWorkerRules(part);
    const tikiRead = deferred<ProcessResult>();
    part.harness.processes.script(
      'decision',
      workerRulesArgs('tiki-smash'),
      tikiRead.promise,
    );
    await scriptTree(part, TIKI_TREE);
    part.chatSessions.set('w', { running: true } as ChatSessionInfo);
    const startedBefore = part.rowNote({ rowId: 'w', startedBy: null });
    await settleChecks(part);
    const movedBefore = [...part.pinsMoved];

    tikiRead.resolve(exitedZero(`${TIKI_RULES}\n`));
    await settleChecks(part);
    await part.harness.files.write(
      '/domains/ng-framework/decisions.jsonl',
      '{}\n',
    );
    await settleChecks(part);

    expect({ startedBefore, movedBefore, moved: part.pinsMoved }).toEqual({
      startedBefore: docsNote(MANAGERS_BLOCK),
      movedBefore: [],
      moved: ['w'],
    });
  });

  // Breaks if a manager row starts without the app's manager rules, any other row starts with them, or an edit to the
  // file never reaches a start after the next tag, a quiet one included.
  it.each<{
    given: string;
    rowId: string;
    tag: (part: Part) => Promise<unknown>;
  }>([
    {
      given: 'the toggle',
      rowId: 'p',
      tag: (part) => part.call('toggleManager', 'p'),
    },
    {
      given: "a launch's open, which tags quietly",
      rowId: 'n',
      tag: (part) => part.emit('chat.sessionOpened', openedEvent('n', {})),
    },
  ])(
    'rowInstructions_ManagerRules_OnlyAManagerRoleRow: $given',
    async (test) => {
      const part = await startPart({
        rows: ROWS,
        roles: { m: 'manager', w: 'worker', n: 'manager' },
        pinnedRules: true,
      });
      await flush();
      const atStart = {
        manager: part.rowNote({ rowId: 'm', startedBy: null }),
        worker: part.rowNote({ rowId: 'w', startedBy: null }),
        noRole: part.rowNote({ rowId: 'p', startedBy: null }),
      };

      await part.harness.files.write(PINNED_MANAGER_PATH, 'Edited rules.\n');
      await test.tag(part);
      await flush();

      expect({
        atStart,
        afterTag: part.rowNote({ rowId: test.rowId, startedBy: null }),
      }).toEqual({
        atStart: { manager: PINNED_MANAGER_READ, worker: null, noRole: null },
        afterTag: `Edited rules.${folderLine}`,
      });
    },
  );

  // Breaks if an older read of the pinned rules that settles after a newer one overwrites what the newer one read.
  it('rowInstructions_ManagerRules_LatestReadWins', async () => {
    const part = await startPart({ rows: ROWS, pinnedRules: true });
    await flush();
    const held = deferred<void>();
    const realRead = part.harness.files.read.bind(part.harness.files);
    let isFirstRead = true;
    vi.spyOn(part.harness.files, 'read').mockImplementation(async (path) => {
      const text = await realRead(path);
      if (path === PINNED_MANAGER_PATH && isFirstRead) {
        isFirstRead = false;
        await held.promise;
      }
      return text;
    });

    await part.call('toggleManager', 'p');
    await part.harness.files.write(PINNED_MANAGER_PATH, 'Edited rules.\n');
    await part.call('toggleManager', 'n');
    await flush();
    held.resolve();
    await flush();

    expect(part.rowNote({ rowId: 'p', startedBy: null })).toBe(
      `Edited rules.${folderLine}`,
    );
  });

  // Breaks if the manager rules lose the line naming the folder their relative links resolve in, which a session
  // started in another folder cannot follow, or the worker's rules, which name no file, gain it.
  it('rowInstructions_ManagerRules_NameTheFolderTheyWereReadFrom', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify(LINKED),
      pinnedRules: true,
    });
    await flush();

    expect({
      manager: part.rowNote({ rowId: 'm', startedBy: null }),
      worker: part.rowNote({ rowId: 'w', startedBy: null })?.includes('/app/'),
    }).toEqual({ manager: PINNED_MANAGER_READ, worker: false });
  });

  // Breaks if a manager's start misses its domain's standing instructions, loses the manager rules beside them, pins a
  // bare heading for a domain with no record, or a worker's start carries them.
  it.each<{
    given: string;
    rowId: string;
    pinnedRules: boolean;
    output: string;
    text: string;
  }>([
    {
      given: 'domain with records',
      rowId: 'm',
      pinnedRules: true,
      output: `${STANDING_LINES}\n`,
      text: `${PINNED_MANAGER_READ}\n\nStanding instructions (harness)\n${STANDING_LINES}`,
    },
    {
      given: 'domain with none',
      rowId: 'm',
      pinnedRules: true,
      output: '',
      text: PINNED_MANAGER_READ,
    },
    {
      given: 'unreadable manager.md',
      rowId: 'm',
      pinnedRules: false,
      output: `${STANDING_LINES}\n`,
      text: `Standing instructions (harness)\n${STANDING_LINES}`,
    },
    {
      given: 'worker row',
      rowId: 'w',
      pinnedRules: true,
      output: `${STANDING_LINES}\n`,
      text: workerNote(
        { title: 'Docs', rowId: 'm', rules: [] },
        PINNED_WORKER,
      ).join('\n\n'),
    },
  ])('managerRules_AppendTheStandingInstructions: $given', async (test) => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager', w: 'worker' },
      file: JSON.stringify(LINKED),
      pinnedRules: test.pinnedRules,
    });
    await flush();
    scriptShow(part.harness.processes, STANDING_ARGS, {
      code: 0,
      stdout: test.output,
      stderr: '',
      timedOut: false,
    });
    scriptNoDecisionsInForce(part, ['harness']);

    await scriptLedger(part, 'harness', 'Docs', []);
    await flush();

    expect(part.rowNote({ rowId: test.rowId, startedBy: null })).toBe(
      test.text,
    );
  });

  // Breaks if an ancestor the manager does not own is read without `--passed-down`, a node it owns is read as passed
  // down or pinned twice, or the blocks come in `intake`'s order rather than root first.
  it.each<{
    given: string;
    ledgers: {
      ledger: string;
      managerSession: string;
      parent: string | null;
    }[];
    text: string;
  }>([
    {
      given:
        'a child-domain manager pins the passed-down root, then its own node',
      ledgers: [
        { ledger: 'managers', managerSession: 'Work Harness', parent: null },
        { ledger: 'tiki-smash', managerSession: 'Docs', parent: 'managers' },
      ],
      text: `Standing instructions (managers)\n${DOWN_M}\n\nStanding instructions (tiki-smash)\n${OWN_T}`,
    },
    {
      given: 'a root-owning manager pins the root once, owned',
      ledgers: [
        { ledger: 'auri-engine', managerSession: 'Docs', parent: 'managers' },
        { ledger: 'managers', managerSession: 'Docs', parent: null },
      ],
      text: `Standing instructions (managers)\n${OWN_M}\n\nStanding instructions (auri-engine)\n${OWN_A}`,
    },
  ])('managerRules_PinOneBlockPerNodeRootFirst: $given', async (test) => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify(LINKED),
    });
    await flush();
    scriptTreeDecisions(part);
    scriptNoDecisionsInForce(part, ['managers', 'tiki-smash', 'auri-engine']);

    await scriptTree(part, test.ledgers);

    expect(part.rowNote({ rowId: 'm', startedBy: null })).toBe(test.text);
  });

  it('managerStart_HoldsItsNodesPinnedDecisions', async () => {
    const part = await startPinnedManager();

    expect(part.rowNote({ rowId: 'm', startedBy: null })).toBe(
      [
        `Standing instructions (managers)\n${DOWN_M}`,
        `Standing instructions (tiki-smash)\n${OWN_T}`,
        `Pinned and open decisions (tiki-smash)\n${OWN_T}`,
      ].join('\n\n'),
    );
  });

  it.each<{
    given: string;
    every: ProcessResult;
    end: string;
  }>([
    {
      given: 'none of 12 shown',
      every: exitedZero('D1 A record\n'.repeat(12)),
      end: 'Pinned and open decisions (tiki-smash)\nNot shown: 12 more in force. Find one with `decision search tiki-smash "<words>"`, or list them all with `decision show tiki-smash --not-kind process`.',
    },
    {
      given: 'none in force',
      every: exitedZero(''),
      end: `Standing instructions (tiki-smash)\n${OWN_T}`,
    },
    {
      given: 'the count run failed',
      every: { code: 1, stdout: '', stderr: 'boom', timedOut: false },
      end: 'Pinned and open decisions (tiki-smash)\nNot read: run decision show tiki-smash --own --brief',
    },
  ])(
    'managerStart_NoPinnedDecision_SaysWhatIsInForce: $given',
    async (test) => {
      const part = await startPart({
        rows: ROWS,
        roles: { m: 'manager', p: 'manager' },
        file: JSON.stringify(TWO_MANAGERS),
      });
      await flush();
      scriptTreeDecisions(part);
      scriptShow(
        part.harness.processes,
        beyondArgs('tiki-smash'),
        exitedZero(''),
        test.every,
      );
      await scriptTree(part, TIKI_TREE);

      const note = part.rowNote({ rowId: 'm', startedBy: null });

      expect(note?.endsWith(test.end) ? test.end : note).toBe(test.end);
    },
  );

  it('pins_LedgerChangesWithinTheQuietTime_MarkTheManagerOnce', async () => {
    const part = await startPinnedManager();
    await part.harness.files.write('/domains/managers/decisions.jsonl', '{}\n');
    await settleChecks(part);
    part.pinsMoved.length = 0;
    const { processes } = part.harness;

    scriptShow(
      processes,
      passedDownArgs('managers'),
      exitedZero(`${DOWN_M}\n${DOWN_M2}\n`),
    );
    await part.harness.files.write('/domains/managers/decisions.jsonl', '1\n');
    await settleRuns();
    scriptShow(processes, beyondArgs('tiki-smash'), exitedZero(''));
    await part.harness.files.write(
      '/domains/tiki-smash/decisions.jsonl',
      '1\n',
    );
    await settleRuns();
    const withinQuiet = [...part.pinsMoved];
    await settleChecks(part);

    expect({
      withinQuiet,
      moved: part.pinsMoved,
      mailed: part.mailed(),
    }).toEqual({ withinQuiet: [], moved: ['m'], mailed: [] });
  });

  it('pins_RenameOntoAReadNode_MarksTheManagerAndItsWorker', async () => {
    const part = await startPinnedManager();
    await part.harness.files.write('/domains/managers/decisions.jsonl', '{}\n');
    await settleChecks(part);
    part.pinsMoved.length = 0;

    part.rows.set('m', sessionRow('m', 'Plain'));
    await settleChecks(part);

    expect(part.pinsMoved.toSorted()).toEqual(['m', 'w']);
  });

  it('pins_FailedFirstList_MarksAtTheFailureAndAtTheGoodList', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager', p: 'manager' },
      file: JSON.stringify(TWO_MANAGERS),
      running: ['m', 'w'],
    });
    await flush();
    scriptTreeDecisions(part);
    scriptTreeWorkerRules(part);
    scriptNoDecisionsInForce(part, ['tiki-smash']);
    part.harness.processes.script('intake', ['ledgers', '--json'], {
      code: 1,
      stdout: '',
      stderr: 'TreeError: bad domain.json\n',
      timedOut: false,
    });
    part.restored.resolve();
    part.harness.advance(60_000);
    await settleChecks(part);
    const afterFailure = part.pinsMoved.splice(0).toSorted();
    const failedManager = part.noteRead('m').flat();
    const failedWorker = part.noteRead('w').flat();

    await scriptTree(part, TIKI_TREE);
    await settleChecks(part);

    expect({
      afterFailure,
      failedManager,
      failedWorker,
      moved: part.pinsMoved.toSorted(),
    }).toEqual({
      afterFailure: ['m', 'w'],
      failedManager: [
        null,
        { unread: '# Manager rules', text: null },
        { unread: 'Standing instructions (', text: null },
        UNLISTED_DECISIONS,
        { unread: 'This session is a manager with no domain', text: null },
      ],
      failedWorker: [
        ...workerNote({ title: 'Docs', rowId: 'm', rules: [] }, null, {
          areCardsRead: false,
          cards: null,
          details: [],
          decisions: [],
        }),
        { unread: 'Your card ', text: null },
        { unread: 'Rules from ', text: null },
        { unread: 'Brief from ', text: null },
        UNLISTED_DECISIONS,
        null,
      ],
      moved: ['m', 'w'],
    });
  });

  it('noteRead_NodeReadsFailed_StandAsUnread', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager', p: 'manager' },
      file: JSON.stringify(TWO_MANAGERS),
    });
    await flush();
    scriptTreeDecisions(part);
    scriptTreeWorkerRules(part);
    scriptNoDecisionsInForce(part, ['tiki-smash']);
    const { processes } = part.harness;
    scriptShow(processes, ownArgs('tiki-smash'), FAILED_RUN);
    processes.script('decision', workerRulesArgs('tiki-smash'), FAILED_RUN);
    await scriptTree(part, TIKI_TREE);

    expect({
      manager: part.noteRead('m').flat(),
      worker: part.noteRead('w').flat(),
    }).toEqual({
      manager: [
        null,
        { unread: '# Manager rules', text: null },
        `Standing instructions (managers)\n${DOWN_M}`,
        {
          unread: 'Standing instructions (tiki-smash)',
          text: 'Standing instructions (tiki-smash)\nNot read: run decision show tiki-smash --own --brief',
        },
      ],
      worker: [
        ...workerNote(
          { title: 'Docs', rowId: 'm', rules: [MANAGERS_BLOCK] },
          null,
        ),
        { unread: 'Rules from tiki-smash:', text: null },
        null,
      ],
    });
  });

  it('noteRead_NodeTurnsOwnedAndBack_StandsAsUnreadThenAsPassedDown', async () => {
    const part = await startPinnedManager();
    const { processes } = part.harness;
    const standingManagers = () =>
      part
        .noteRead('m')
        .flat()
        .filter((block) =>
          (typeof block === 'string' ? block : block?.unread)?.startsWith(
            'Standing instructions (managers)',
          ),
        );
    const relist = async (tree: typeof TIKI_TREE, text: string) => {
      await scriptTree(part, tree);
      await part.harness.files.write('/domains/managers/domain.json', text);
      await settleChecks(part);
      return standingManagers();
    };
    scriptShow(processes, ownArgs('managers'), FAILED_RUN);

    const owned = await relist(
      [{ ...TIKI_TREE[0], managerSession: 'Docs' }, ...TIKI_TREE.slice(1)],
      '{}\n',
    );
    const passedDown = await relist(TIKI_TREE, '{ }\n');

    expect({ owned, passedDown }).toEqual({
      owned: [
        expect.objectContaining({ unread: 'Standing instructions (managers)' }),
      ],
      passedDown: [`Standing instructions (managers)\n${DOWN_M}`],
    });
  });

  it('pins_FirstReadEndsWithNoValue_MarksTheRowsHoldingIt', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager', p: 'manager' },
      file: JSON.stringify(TWO_MANAGERS),
      running: ['m', 'w'],
    });
    await flush();
    scriptTreeDecisions(part);
    scriptTreeWorkerRules(part);
    scriptNoDecisionsInForce(part, ['tiki-smash']);
    const { processes } = part.harness;
    const standingRead = deferred<ProcessResult>();
    const rulesRead = deferred<ProcessResult>();
    scriptShow(processes, ownArgs('tiki-smash'), standingRead.promise);
    processes.script(
      'decision',
      workerRulesArgs('tiki-smash'),
      rulesRead.promise,
    );
    await scriptTree(part, TIKI_TREE);
    await settleChecks(part);
    const whileReading = part.pinsMoved.splice(0);

    standingRead.resolve(FAILED_RUN);
    await settleChecks(part);
    const standingFailed = part.pinsMoved.splice(0);
    rulesRead.resolve(FAILED_RUN);
    await settleChecks(part);

    expect({
      whileReading,
      standingFailed,
      rulesFailed: part.pinsMoved,
    }).toEqual({ whileReading: [], standingFailed: ['m'], rulesFailed: ['w'] });
  });

  it('pins_CardLineOrDecisionChangesOnAWorkerSeen_MarksItEachTime', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify({
        ...LINKED,
        wants: wantsWith({ w: ['other/I4'] }),
      }),
      running: ['m', 'w'],
    });
    await flush();
    const list = (title: string) =>
      scriptLedgers(part, [
        { ledger: 'docs', managerSession: 'Docs', items: [] },
        {
          ledger: 'other',
          managerSession: 'Elsewhere',
          items: [{ ...OTHER_CARD, title }],
        },
      ]);
    scriptDocsManagerReads(part);
    scriptOtherCardReads(part, Promise.resolve(exitedZero('')));
    await list('Port the guide');
    await settleChecks(part);
    const firstMoved = part.pinsMoved.splice(0).toSorted();

    await list('Port every guide');
    await part.harness.files.write('/domains/other/intake.jsonl', '1\n');
    await settleChecks(part);
    const cardMoved = part.pinsMoved.splice(0);
    scriptOtherCardReads(
      part,
      Promise.resolve(exitedZero(`${OTHER_RECORD}\n`)),
    );
    await part.harness.files.write('/domains/other/decisions.jsonl', '1\n');
    await settleChecks(part);

    expect({ firstMoved, cardMoved, decisionMoved: part.pinsMoved }).toEqual({
      firstMoved: ['m', 'w'],
      cardMoved: ['w'],
      decisionMoved: ['w'],
    });
  });

  it('pins_LinkMovedWhileARulesReadFailed_MarksTheWorker', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager', p: 'manager' },
      file: JSON.stringify(TWO_MANAGERS),
      running: ['w'],
    });
    await flush();
    const { processes } = part.harness;
    processes.script('decision', workerRulesArgs('docs'), exitedZero(''));
    processes.script('decision', workerRulesArgs('harness'), FAILED_RUN);
    await scriptLedgers(part, [
      { ledger: 'docs', managerSession: 'Docs', items: [] },
      { ledger: 'harness', managerSession: 'Plain', items: [] },
    ]);
    await settleChecks(part);
    const firstMoved = part.pinsMoved.splice(0);

    await part.call('attach', 'w', 'p');
    await settleChecks(part);

    expect({ firstMoved, moved: part.pinsMoved }).toEqual({
      firstMoved: ['w'],
      moved: ['w'],
    });
  });

  it('pinnedRules_LaterReadFails_KeepsTheLastGoodText', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify(LINKED),
      pinnedRules: true,
    });
    await flush();
    await part.harness.files.remove(PINNED_MANAGER_PATH);
    await part.harness.files.remove(PINNED_WORKER_PATH);

    await part.call('toggleManager', 'p');
    await flush();

    expect({
      manager: part.rowNote({ rowId: 'm', startedBy: null }),
      worker: part.rowNote({ rowId: 'w', startedBy: null }),
    }).toEqual({
      manager: PINNED_MANAGER_READ,
      worker: asSent(
        workerNote({ title: 'Docs', rowId: 'm', rules: [] }, PINNED_WORKER),
      ),
    });
  });

  it('pins_FailedNodeReadThenAnEmptyGoodOne_MarksTheRows', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager', p: 'manager' },
      file: JSON.stringify(TWO_MANAGERS),
      running: ['m', 'w'],
    });
    await flush();
    scriptTreeDecisions(part);
    scriptTreeWorkerRules(part);
    scriptNoDecisionsInForce(part, ['tiki-smash']);
    const { processes } = part.harness;
    scriptShow(processes, ownArgs('tiki-smash'), FAILED_RUN);
    processes.script('decision', workerRulesArgs('tiki-smash'), FAILED_RUN);
    await scriptTree(part, TIKI_TREE);
    await settleChecks(part);
    const firstMoved = part.pinsMoved.splice(0).toSorted();

    scriptShow(processes, ownArgs('tiki-smash'), exitedZero(''));
    processes.script('decision', workerRulesArgs('tiki-smash'), exitedZero(''));
    await part.harness.files.write('/domains/tiki-smash/decisions.jsonl', '\n');
    await settleChecks(part);

    expect({ firstMoved, moved: part.pinsMoved.toSorted() }).toEqual({
      firstMoved: ['m', 'w'],
      moved: ['m', 'w'],
    });
  });

  it('pins_FailedListThenAGoodOneWithNoDomainForThem_MarksTheRows', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify(LINKED),
      running: ['m', 'w'],
    });
    await flush();
    part.harness.processes.script('intake', ['ledgers', '--json'], FAILED_RUN);
    part.restored.resolve();
    part.harness.advance(60_000);
    await settleChecks(part);
    const firstMoved = part.pinsMoved.splice(0).toSorted();

    await scriptTree(part, [
      { ledger: 'managers', managerSession: 'Work Harness', parent: null },
    ]);
    await settleChecks(part);

    expect({ firstMoved, moved: part.pinsMoved.toSorted() }).toEqual({
      firstMoved: ['m', 'w'],
      moved: ['m', 'w'],
    });
  });

  it('managerStart_RoleNotTaggedYet_HoldsTheBlocksOfItsTitlesDomain', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify(LINKED),
    });
    await flush();
    scriptTreeDecisions(part);
    scriptNoDecisionsInForce(part, ['tiki-smash', 'auri-engine']);
    await scriptTree(part, [
      ...TIKI_TREE.slice(0, 2),
      { ledger: 'auri-engine', managerSession: 'Engine', parent: 'managers' },
    ]);
    part.rows.set('n', sessionRow('n', 'Engine'));
    part.setRoleUnheard('n', 'manager');

    const first = part.rowNote({ rowId: 'n', startedBy: 'm' });
    await settleRuns();
    const afterRead = noteText(part, 'n');

    expect({ first, afterRead }).toEqual({
      first: `Standing instructions (managers)\n${DOWN_M}`,
      afterRead: `Standing instructions (managers)\n${DOWN_M}\n\nStanding instructions (auri-engine)\n${OWN_A}`,
    });
  });

  it.each<{ given: string; rows: string[]; renamed: boolean }>([
    { given: 'a manager before it', rows: ['m', 'n'], renamed: false },
    { given: 'a manager after it', rows: ['n', 'm'], renamed: false },
    { given: 'a manager moving it', rows: ['m', 'n'], renamed: true },
  ])(
    'managerStart_RoleNotTaggedYet_TakesNoDomainOf: $given',
    async ({ rows, renamed }) => {
      const part = await startPart({
        rows,
        roles: { m: 'manager' },
        file: JSON.stringify({ ...LINKED, workers: {} }),
      });
      await flush();
      scriptTreeDecisions(part);
      scriptNoDecisionsInForce(part, ['tiki-smash']);
      await scriptTree(part, TIKI_TREE);
      if (renamed) {
        part.harness.processes.script(
          'decision',
          ['rebind', 'tiki-smash', '--manager', 'Docs two'],
          deferred<ProcessResult>().promise,
        );
        part.rows.set('m', sessionRow('m', 'Docs two'));
        await settleRuns();
      }
      part.rows.set('n', sessionRow('n', 'Docs'));
      part.setRoleUnheard('n', 'manager');

      expect({
        untagged: part.rowNote({ rowId: 'n', startedBy: 'm' }),
        manager: part.rowNote({ rowId: 'm', startedBy: null })?.includes(OWN_T),
      }).toEqual({ untagged: null, manager: true });
    },
  );

  it('noteRead_LinkedCardNotRead_HeadUnreadAndLabelsNotLoud', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify({
        ...LINKED,
        wants: wantsWith({ w: ['other/I4', 'third/I1'] }),
      }),
      running: ['m', 'w'],
    });
    await flush();
    scriptDocsManagerReads(part);
    scriptNoDecisionsInForce(part, ['other', 'third']);
    for (const node of ['other', 'third']) {
      scriptShow(part.harness.processes, ownArgs(node), exitedZero(''));
    }
    const list = async (title: string, third: ScriptedShow) => {
      await scriptLedgers(part, [
        { ledger: 'docs', managerSession: 'Docs', items: [] },
        {
          ledger: 'other',
          managerSession: 'Elsewhere',
          items: [{ ...OTHER_CARD, title }],
        },
        { ledger: 'third', managerSession: 'Third', items: third },
      ]);
      for (const ledger of ['other', 'third']) {
        await part.harness.files.write(
          `/domains/${ledger}/intake.jsonl`,
          `${title}\n`,
        );
      }
      await settleChecks(part);
      return part.pinsMoved.splice(0).toSorted();
    };
    const head = () =>
      part
        .noteRead('w')
        .flat()
        .find((block) =>
          (typeof block === 'string' ? block : block?.unread)?.startsWith(
            'You are a worker',
          ),
        );

    const first = await list('Port the guide', 'unreadable');
    const unreadHead = head();
    const labelMoved = await list('Port every guide', 'unreadable');
    const readMoved = await list('Port every guide!', [
      { ...ledgerItem('I1', 'captured'), title: 'Third card' },
    ]);

    expect({
      first,
      unreadHead,
      labelMoved,
      readMoved,
      readHead: head(),
    }).toEqual({
      first: ['m', 'w'],
      unreadHead: expect.objectContaining({
        unread: 'You are a worker of the manager session "Docs" (row m)',
      }),
      labelMoved: [],
      readMoved: ['w'],
      readHead: expect.stringContaining(
        'Your cards: other/I4 — Port every guide!; third/I1 — Third card',
      ),
    });
  });

  it('noteRead_BeforeTheLoad_WaitsForWorkersAndPlainRows', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify(LINKED),
      holdsRead: true,
    });
    await flush();
    const reads = () => ({
      worker: part.noteRead('w').includes(undefined),
      plain: part.noteRead('p'),
      start: part.rowNote({ rowId: 'p', startedBy: null }),
    });

    const before = reads();
    part.heldRead.resolve();
    await scriptTree(part, TIKI_TREE);
    const after = reads();

    expect({ before, after }).toEqual({
      before: { worker: true, plain: [undefined, null], start: null },
      after: { worker: false, plain: [null, null], start: null },
    });
  });

  it.each<{ given: string; file?: string; worker: null | undefined }>([
    { given: 'no managers.json', worker: null },
    { given: 'a managers.json not read', file: '[]', worker: undefined },
  ])('noteRead_PlainRowAfterTheLoad: $given', async ({ file, worker }) => {
    const part = await startPart({ rows: ROWS, file });
    await settleRuns();
    await part.call('toggleManager', 'm');
    await settleRuns();

    expect(part.noteRead('p')).toEqual([worker, null]);
  });

  it('pins_RuleFilesFirstReadLater_MarksTheRows', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify(LINKED),
      running: ['m', 'w'],
    });
    await flush();
    await scriptTree(part, [TIKI_TREE[0]]);
    await settleChecks(part);
    const firstMoved = part.pinsMoved.splice(0).toSorted();

    await part.harness.files.write(PINNED_MANAGER_PATH, `${PINNED_MANAGER}\n`);
    await part.harness.files.write(PINNED_WORKER_PATH, `${PINNED_WORKER}\n`);
    await part.call('toggleManager', 'p');
    await settleChecks(part);

    expect({ firstMoved, moved: part.pinsMoved.toSorted() }).toEqual({
      firstMoved: ['m', 'w'],
      moved: ['m', 'w'],
    });
  });

  it('pins_CardsBlockOrCountAloneChanges_MarksNoRow', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify({
        ...LINKED,
        wants: wantsWith({ w: ['other/I4'] }),
      }),
      running: ['m', 'w'],
    });
    await flush();
    const { processes } = part.harness;
    const scriptQuiet = (every: string) => {
      for (const args of [beyondArgs('docs'), beyondArgs('other')]) {
        scriptShow(processes, args, exitedZero(''), exitedZero(every));
      }
    };
    const list = (request: string) =>
      scriptLedgers(part, [
        { ledger: 'docs', managerSession: 'Docs', items: [] },
        {
          ledger: 'other',
          managerSession: 'Elsewhere',
          items: [{ ...OTHER_CARD, request }],
        },
      ]);
    scriptDocsManagerReads(part);
    scriptShow(processes, ownArgs('other'), exitedZero(''));
    scriptQuiet('D1 One\n');
    await list('Write the guide');
    await settleChecks(part);
    const firstMoved = part.pinsMoved.splice(0).toSorted();

    scriptQuiet('D1 One\nD2 Two\n');
    await list('Write the longer guide');
    await part.harness.files.write('/domains/docs/decisions.jsonl', '1\n');
    await part.harness.files.write('/domains/other/decisions.jsonl', '1\n');
    await part.harness.files.write('/domains/other/intake.jsonl', '1\n');
    await settleChecks(part);

    const note = noteText(part, 'w');
    expect({
      firstMoved,
      moved: part.pinsMoved,
      request: note.includes('Write the longer guide'),
      count: note.includes('Not shown: 2 more in force.'),
    }).toEqual({
      firstMoved: ['m', 'w'],
      moved: [],
      request: true,
      count: true,
    });
  });

  // Breaks if a changed-pins read gives a manager's blocks before its node's first read ends, so the note names the
  // standing block gone, or the read that then lands does not mark the manager's pins.
  it('rowInstructions_NoteRead_WaitsForTheFirstReadThenMarks', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager', p: 'manager' },
      file: JSON.stringify(TWO_MANAGERS),
    });
    await flush();
    scriptTreeDecisions(part);
    const tikiRead = deferred<ProcessResult>();
    scriptShow(part.harness.processes, ownArgs('tiki-smash'), tikiRead.promise);
    await scriptTree(part, TIKI_TREE);
    part.chatSessions.set('m', { running: true } as ChatSessionInfo);
    part.rowNote({ rowId: 'm', startedBy: null });

    const beforeRead = part.noteRead('m');
    tikiRead.resolve(exitedZero(`${OWN_T}\n`));
    await flush();
    const afterRead = part.noteRead('m');
    await settleChecks(part);

    expect({
      beforeRead: beforeRead.includes(undefined),
      afterRead: afterRead.some(
        (value) =>
          Array.isArray(value) &&
          value.includes(`Standing instructions (tiki-smash)\n${OWN_T}`),
      ),
      moved: part.pinsMoved,
    }).toEqual({ beforeRead: true, afterRead: true, moved: ['m'] });
  });

  it('carriedPrefix_ReminderStillOwed_DropsIt', async () => {
    const part = await startWithReviewsTakenIn();

    await carry(part, 'm');

    expect({
      dropped: part.droppedOwed,
      prefixes: part.sendPrefixesOf('m'),
    }).toEqual({
      dropped: [['m', 'review-reminder']],
      prefixes: [null, REVIEWS_NOTE],
    });
  });

  it('carriedPrefix_NoMessageWaits_RemindsOnceWhenTheRestartEnds', async () => {
    const part = await startWithReviewsTakenIn();
    const remindersBefore = remindersMailed(part);

    await carry(part, 'm');
    part.chatSessions.set('m', RESTING);
    await flush();

    expect({
      prefixes: part.sendPrefixesOf('m'),
      reminders: remindersMailed(part),
    }).toEqual({ prefixes: [null, null], reminders: remindersBefore + 1 });
  });

  it('carriedPrefix_Undone_LeadsTheMessageToTheOldConversation', async () => {
    const part = await startWithReviewsTakenIn();

    await carry(part, 'm');
    await carry(part, 'm');
    const [, first] = part.readSendPrefixes('m');
    first?.delivered(5);

    expect({ first: first?.text, second: part.sendPrefixesOf('m') }).toEqual({
      first: REVIEWS_NOTE,
      second: [null, null],
    });
  });

  it('carriedPrefix_NoRestartShown_HoldsNothing', async () => {
    const part = await startWithReviewsTakenIn();

    await part.emit('sessions.hostSessionChanged', {
      id: 'm',
      info: {} as SessionInfo,
      carried: true,
    });

    expect({
      prefixes: part.sendPrefixesOf('m'),
      dropped: part.droppedOwed,
    }).toEqual({ prefixes: [null, null], dropped: [] });
  });

  it('carriedPrefix_WorkerAndNoRole_HoldNothing', async () => {
    const part = await startWithReviewsTakenIn();

    await carry(part, 'w');
    await carry(part, 'n');

    expect({
      worker: part.sendPrefixesOf('w'),
      noRole: part.sendPrefixesOf('n'),
      dropped: part.droppedOwed,
    }).toEqual({ worker: [null, null], noRole: [null, null], dropped: [] });
  });

  it.each([
    {
      case: 'a change without carried',
      event: 'sessions.hostSessionChanged',
      data: { id: 'm', info: {} as SessionInfo },
    },
    {
      case: 'a close',
      event: 'chat.sessionClosed',
      data: closedEvent('m'),
    },
  ])('carriedPrefix_MarkEnds_HoldsNothing ($case)', async (row) => {
    const part = await startWithReviewsTakenIn();
    await carry(part, 'm');

    await part.emit(row.event, row.data);

    expect(part.sendPrefixesOf('m')).toEqual([null, null]);
  });

  it('carriedPrefix_Untagged_HoldsNothing', async () => {
    const part = await startWithReviewsTakenIn();
    await carry(part, 'm');

    await part.changeRole('m', null);

    expect(part.sendPrefixesOf('m')).toEqual([null, null]);
  });

  it('carriedPrefix_RemindedFormAndStage_NamesBothAndNoReminderFollows', async () => {
    const part = await startWithReviewsTakenIn();
    const remindersBefore = remindersMailed(part);

    await carry(part, 'm');
    const [, first] = part.readSendPrefixes('m');
    first?.delivered(5);
    await part.emit('chat.turnStarted', { sessionId: 'm', turn: 5 });
    await part.emit('chat.turnFinished', {
      sessionId: 'm',
      how: 'idle',
      turn: 5,
      stopped: false,
    });

    expect(remindersBefore).toBeGreaterThan(0);
    expect(first?.text).toContain('"Pick a name" from');
    expect(first?.text).toContain('(row w) at planReady');
    expect(remindersMailed(part)).toBe(remindersBefore);
  });

  it('carriedPrefix_HeldManager_FollowsTheStopHold', async () => {
    const part = await startWithReviewsTakenIn({ held: { m: 2 } });

    await carry(part, 'm');

    expect(part.sendPrefixesOf('m')).toEqual([
      appNoteBlock('managers', heldNote(2)),
      REVIEWS_NOTE,
    ]);
  });

  it('hostSessionChanged_Carried_ReleasesNothingAndTellsNoPeer', async () => {
    const part = await startPinnedManager();
    holdFormAndStage(part);
    showRestart(part, 'm');
    showRestart(part, 'w');
    await settleRuns();
    const seen = () => ({
      mailbox: [...part.mailbox],
      state: part.slot(),
      released: part.released(),
      workersClosed: dataEmitted(part.harness, 'managers.workerClosed'),
      bases: [...part.baseCalls()],
      writes: part.intakeWrites(),
    });
    const before = seen();

    await carry(part, 'm');
    await carry(part, 'w');
    await settleRuns();

    expect(seen()).toEqual(before);
  });

  // Breaks if a manager's turn start leaves its lookup count, so no later turn's lookups nudge it.
  it('agentGuard_TurnStarted_ResetsTheLookupCount', async () => {
    const part = await startPinnedManager();

    const first = await lookupReplies(part, 'm', 7);
    await part.emit('chat.turnStarted', { sessionId: 'm', turn: 2 });
    const second = await lookupReplies(part, 'm', 7);

    expect({ first, second }).toEqual({
      first: NUDGED_AT_SEVENTH,
      second: NUDGED_AT_SEVENTH,
    });
  });

  // Breaks if the guard's nudge threshold is a fixed number rather than the managers setting.
  it('agentGuard_SettingChanged_NudgesAtTheSettingsLookup', async () => {
    const part = await startPinnedManager();
    part.harness.pushSettings({
      layout: 'default',
      model: '',
      effort: '',
      stallMinutes: 30,
      flaggedWakeStreak: 3,
      lookupNudgeAfter: 3,
      staleCardHours: 24,
      role: 'manager',
      cardFreeRoles: ['artifact-publisher'],
    });

    const replies = await lookupReplies(part, 'm', 5);

    expect(replies).toEqual([
      {},
      {},
      {},
      { nudge: expect.stringContaining('Lookup 4 this turn.') },
      {},
    ]);
  });

  // Breaks if a manager's process end leaves its turn state, so the next process's lookups never nudge because the ended
  // process's turn was nudged.
  it('processEnd_ForgetsTheLookupCount', async () => {
    const part = await startPinnedManager();
    await part.emit('chat.turnStarted', { sessionId: 'm', turn: 2 });
    await lookupReplies(part, 'm', 7);

    part.chatSessions.set('m', RESTING);
    await flush();
    part.chatSessions.set('m', { running: true } as ChatSessionInfo);
    await flush();

    expect(await lookupReplies(part, 'm', 7)).toEqual(NUDGED_AT_SEVENTH);
  });

  // Breaks if a failed `intake ledgers` list after a good one is read as every manager holding no domain, so each
  // running row's pins are marked as its nodes go, then again as they come back.
  it('initiativesWatch_FailedListThenRecovery_MarksNothing', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager', p: 'manager' },
      file: JSON.stringify({ ...TWO_MANAGERS, workers: { w: 'm' } }),
    });
    await flush();
    scriptTreeDecisions(part);
    scriptTreeWorkerRules(part);
    await scriptTree(part, TIKI_TREE);
    for (const rowId of ['m', 'p', 'w']) {
      part.chatSessions.set(rowId, { running: true } as ChatSessionInfo);
      part.rowNote({ rowId, startedBy: null });
    }
    await part.harness.files.write('/domains/tiki-smash/domain.json', '{}\n');
    await settleChecks(part);
    const firstMoved = part.pinsMoved.splice(0).length;

    part.harness.processes.script('intake', ['ledgers', '--json'], {
      code: 2,
      stdout: '',
      stderr: 'intake: /domains/tiki-smash/domain.json: bad JSON\n',
      timedOut: false,
    });
    await part.harness.files.write('/domains/tiki-smash/domain.json', '{\n');
    await settleChecks(part);
    const failed = part.harness.logs.some(({ message }) =>
      message.startsWith('intake ledgers exited 2'),
    );
    await scriptTree(part, TIKI_TREE);
    await settleChecks(part);

    expect({
      firstMoved,
      failed,
      mailed: part.mailed(),
      moved: part.pinsMoved,
    }).toEqual({ firstMoved: 3, failed: true, mailed: [], moved: [] });
  });

  // Breaks if a card write reads any node's blocks again, a change of a node's own files reads another node's, a node
  // one manager owns and another inherits is read through one source for both, or read once per manager, or a node's
  // worker rules are read once per source.
  it('realManagerNodes_SharedNodeReadOnceBySource', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager', p: 'manager' },
      file: JSON.stringify(TWO_MANAGERS),
    });
    await flush();
    scriptTreeDecisions(part);
    scriptTreeWorkerRules(part);
    scriptNoDecisionsInForce(part, ['managers', 'tiki-smash']);
    await scriptTree(part, [
      { ledger: 'managers', managerSession: 'Docs', parent: null },
      { ledger: 'tiki-smash', managerSession: 'Plain', parent: 'managers' },
    ]);
    const { processes } = part.harness;
    const readsAfter = async (path: string) => {
      processes.runs.length = 0;
      await part.harness.files.write(path, `${path}\n`);
      await settleRuns();
      return processes.runs
        .filter(({ command }) => command === 'decision')
        .map(({ args }) => args.join(' '))
        .toSorted();
    };
    const sorted = (runs: string[][]) =>
      runs.map((args) => args.join(' ')).toSorted();

    expect({
      card: await readsAfter('/domains/tiki-smash/intake.jsonl'),
      decision: await readsAfter('/domains/tiki-smash/decisions.jsonl'),
      rules: await readsAfter('/domains/managers/worker-rules.md'),
    }).toEqual({
      card: [],
      decision: sorted([
        ...bothRuns(ownArgs('tiki-smash')),
        ...bothRuns(beyondArgs('tiki-smash')),
        workerRulesArgs('tiki-smash'),
      ]),
      rules: sorted([
        ...bothRuns(ownArgs('managers')),
        ...bothRuns(passedDownArgs('managers')),
        ...bothRuns(beyondArgs('managers')),
        ...bothRuns(passedDownBeyondArgs('managers')),
        workerRulesArgs('managers'),
      ]),
    });
  });

  // Breaks if a manager renamed to its domain's title waits for a file change before its standing instructions,
  // decisions in force and worker rules are read, or a row change reads them again.
  it('ensure_RunsAfterRename', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify(LINKED),
    });
    await flush();
    const { processes } = part.harness;
    scriptShow(processes, STANDING_ARGS, {
      code: 0,
      stdout: `${STANDING_LINES}\n`,
      stderr: '',
      timedOut: false,
    });
    scriptShow(processes, beyondArgs('harness'), exitedZero(''));
    processes.script(
      'decision',
      workerRulesArgs('harness'),
      exitedZero(`${HARNESS_RULES}\n`),
    );
    await scriptLedger(part, 'harness', 'Work Harness', []);
    await flush();

    part.rows.set('m', sessionRow('m', 'Work Harness'));
    await flush();
    part.rows.set('w', sessionRow('w', 'Fix the login'));
    await flush();

    expect(
      processes.runs
        .filter(({ command }) => command === 'decision')
        .map(({ args }) => args),
    ).toEqual([
      STANDING_ARGS,
      beyondArgs('harness'),
      workerRulesArgs('harness'),
      [...STANDING_ARGS, '--unpinned'],
      [...beyondArgs('harness'), '--unpinned'],
    ]);
  });

  // Breaks if a row tagged as the manager of a known domain waits for a file change before its standing instructions,
  // decisions in force and worker rules are read.
  it('ensure_RunsAtATag', async () => {
    const part = await startPart({ rows: ROWS });
    await flush();
    const { processes } = part.harness;
    scriptShow(processes, STANDING_ARGS, {
      code: 0,
      stdout: `${STANDING_LINES}\n`,
      stderr: '',
      timedOut: false,
    });
    scriptShow(processes, beyondArgs('harness'), exitedZero(''));
    processes.script(
      'decision',
      workerRulesArgs('harness'),
      exitedZero(`${HARNESS_RULES}\n`),
    );
    await scriptLedger(part, 'harness', 'Plain', []);

    await part.call('toggleManager', 'p');
    await flush();

    expect(
      processes.runs
        .filter(({ command }) => command === 'decision')
        .map(({ args }) => args),
    ).toEqual([
      STANDING_ARGS,
      beyondArgs('harness'),
      workerRulesArgs('harness'),
      [...STANDING_ARGS, '--unpinned'],
      [...beyondArgs('harness'), '--unpinned'],
    ]);
  });

  // Breaks if a manager no charter names is not told, told twice in one spell, or missing from the slot.
  it('domainPending_UnboundManager_OneNoteAndTheSlot', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify(LINKED),
    });
    await flush();
    await scriptLedger(part, 'docs', 'Other', []);
    const first = domainView(part);

    await rescriptDocsLedger(part, 'Other');

    const told = {
      pending: ['m'],
      notes: [['m', domainPendingNote('Docs')]],
      data: [['m', { kind: 'domain-pending', title: 'Docs' }]],
      domains: { m: [] },
      lines: ['domain pending: Docs'],
    };
    expect({ first, afterReread: domainView(part) }).toEqual({
      first: told,
      afterReread: told,
    });
  });

  // Breaks if a manager a charter names is told it has no domain, or the slot misses its domain.
  it('domainPending_BoundManager_NoneSent', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify(LINKED),
    });
    await flush();

    await scriptDocsLedger(part, []);

    expect(domainView(part)).toEqual({
      pending: [],
      notes: [],
      data: [],
      domains: { m: ['docs'] },
      lines: [],
    });
  });

  // Breaks if a missing or failing `intake` marks a manager pending.
  it.each<{ given: string; setup: (part: Part) => void }>([
    {
      given: 'no intake program',
      setup: (part) => part.harness.processes.scriptProgram('intake', null),
    },
    {
      given: 'a failed ledgers run',
      setup: (part) =>
        part.harness.processes.script('intake', ['ledgers', '--json'], {
          code: 1,
          stdout: '',
          stderr: 'boom\n',
          timedOut: false,
        }),
    },
  ])('domainPending_IntakeUnread_NoRowPending: $given', async (test) => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify(LINKED),
    });
    await flush();
    test.setup(part);

    part.restored.resolve();
    part.harness.advance(60_000);
    await settleRuns();

    expect(domainView(part)).toEqual({
      pending: [],
      notes: [],
      data: [],
      domains: { m: [] },
      lines: [],
    });
  });

  // Breaks if a rename does not move the manager's domain to its new title, or the row turns pending or loses the
  // domain before the list names the new title.
  it('domainRebind_Rename_MovesTheDomainAndStaysBound', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify(LINKED),
    });
    await flush();
    await scriptDocsLedger(part, []);
    part.harness.processes.script(
      'decision',
      ['rebind', 'docs', '--manager', 'Renamed'],
      exitedZero(''),
    );

    part.rows.set('m', sessionRow('m', 'Renamed'));
    await settleRuns();
    const moved = domainView(part);
    await rescriptDocsLedger(part, 'Renamed');

    const bound = {
      pending: [],
      notes: [],
      data: [],
      domains: { m: ['docs'] },
      lines: [],
    };
    expect({
      rebinds: part.harness.processes.runs
        .filter(
          ({ command, args }) => command === 'decision' && args[0] === 'rebind',
        )
        .map(({ args }) => args.join(' ')),
      moved,
      listed: domainView(part),
    }).toEqual({
      rebinds: ['rebind docs --manager Renamed'],
      moved: bound,
      listed: bound,
    });
  });

  // Breaks if a manager untagged mid-move keeps the moved domain once tagged again, though no charter names its title.
  it('domainRebind_UntaggedMidMove_ForgetsTheMove', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify(LINKED),
    });
    await flush();
    await scriptDocsLedger(part, []);
    const run = deferred<ProcessResult>();
    part.harness.processes.script(
      'decision',
      ['rebind', 'docs', '--manager', 'Renamed'],
      run.promise,
    );

    part.rows.set('m', sessionRow('m', 'Renamed'));
    await flush();
    await part.changeRole('m', 'reviewer');
    await part.changeRole('m', 'manager');
    run.resolve(exitedZero(''));
    await settleRuns();

    expect(domainView(part).domains).toEqual({ m: [] });
  });

  // Breaks if a manager whose domain move is refused stays bound to a domain no charter gives it, or is not told.
  it('domainPending_RenameRebindRefused_EntersPending', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify(LINKED),
    });
    await flush();
    await scriptDocsLedger(part, []);
    part.harness.processes.script(
      'decision',
      ['rebind', 'docs', '--manager', 'Renamed'],
      { code: 1, stdout: '', stderr: 'busy\n', timedOut: false },
    );

    part.rows.set('m', sessionRow('m', 'Renamed'));
    await settleRuns();

    expect(domainView(part)).toEqual({
      pending: ['m'],
      notes: [['m', domainPendingNote('Renamed')]],
      data: [['m', { kind: 'domain-pending', title: 'Renamed' }]],
      domains: { m: [] },
      lines: ['domain pending: Renamed'],
    });
  });

  // Breaks if a failed list after a good one clears a pending row, or a list that returns tells a row already told this
  // spell again.
  it('domainPending_ListFailsThenReturns_StaysPendingWithNoSecondNote', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify(LINKED),
    });
    await flush();
    await scriptLedger(part, 'docs', 'Other', []);
    const pending = part.harness.state.read(managersDomainPendingSlot, 'test');
    const first = pending.get();

    part.harness.processes.script('intake', ['ledgers', '--json'], {
      code: 1,
      stdout: '',
      stderr: 'boom\n',
      timedOut: false,
    });
    await part.harness.files.write('/domains/docs/domain.json', '{}\n');
    await settleRuns();
    const whileFailed = pending.get();
    await scriptLedger(part, 'docs', 'Other', []);
    await settleRuns();

    expect({
      first,
      whileFailed,
      after: pending.get(),
      notes: domainView(part).notes.length,
    }).toEqual({ first: ['m'], whileFailed: ['m'], after: ['m'], notes: 1 });
  });

  // Breaks if the domain status waits on a ledger's `show`, so a first `show` that fails holds every manager out of
  // pending.
  it('domainPending_ShowFails_PendingFromTheList', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify(LINKED),
    });
    await flush();
    const { processes } = part.harness;
    processes.script(
      'intake',
      ['ledgers', '--json'],
      exitedZero(
        JSON.stringify({
          version: 1,
          ledgers: [
            {
              ledger: 'docs',
              kind: 'domain',
              manager_session: 'Other',
              path: '/domains/docs/intake.jsonl',
            },
          ],
        }),
      ),
    );
    processes.script('intake', ['show', 'docs', '--json'], {
      code: 1,
      stdout: '',
      stderr: 'ValueError: bad line\n',
      timedOut: false,
    });

    part.restored.resolve();
    part.harness.advance(60_000);
    await settleRuns();

    expect(domainView(part).pending).toEqual(['m']);
  });

  // Breaks if a failed list, or one naming no domain ledger, after a good one empties a bound manager's
  // `managers.domains` or makes it pending and tells it, so its hub header loses its domain while the domains stand.
  it.each<{ given: string; list: ProcessResult; logged: string }>([
    {
      given: 'a failed ledgers run',
      list: { code: 1, stdout: '', stderr: 'boom\n', timedOut: false },
      logged: 'intake ledgers exited 1',
    },
    {
      given: 'a list naming no domain ledger',
      list: exitedZero(JSON.stringify({ version: 1, ledgers: [] })),
      logged: 'intake lists no domain ledger to watch',
    },
  ])(
    'domains_ListUnreadAfterGoodRead_KeepsTheDomains: $given',
    async (test) => {
      const part = await startPart({
        rows: ROWS,
        roles: { m: 'manager' },
        file: JSON.stringify(LINKED),
      });
      await flush();
      await scriptDocsLedger(part, []);

      part.harness.processes.script('intake', ['ledgers', '--json'], test.list);
      await part.harness.files.write('/domains/docs/domain.json', '{}\n');
      await settleRuns();
      const logged = part.harness.logs.some(({ message }) =>
        message.startsWith(test.logged),
      );

      const { pending, notes, domains } = domainView(part);
      expect({ logged, pending, notes, domains }).toEqual({
        logged: true,
        pending: [],
        notes: [],
        domains: { m: ['docs'] },
      });
    },
  );

  // Breaks if a charter naming a pending manager leaves it pending, or its spell's end is not logged.
  it('domainPending_Bound_ClearsAndLogs', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify(LINKED),
    });
    await flush();
    await scriptLedger(part, 'docs', 'Other', []);

    await rescriptDocsLedger(part, 'Docs');

    expect(domainView(part)).toEqual({
      pending: [],
      notes: [['m', domainPendingNote('Docs')]],
      data: [['m', { kind: 'domain-pending', title: 'Docs' }]],
      domains: { m: ['docs'] },
      lines: ['domain pending: Docs', 'domain set: Docs'],
    });
  });

  // Breaks if a pending manager's worker launch goes on, a launch with the managers role or any launch of a bound
  // manager, a worker or an unread intake is refused, or the refusal is not logged.
  it.each<{
    given: string;
    // The domain ledger's manager session; no ledger read when null.
    ledgerManager: string | null;
    caller: string;
    role: string | null;
    // Chat's default role, which a launch with no role takes; `worker` when not given.
    defaultRole?: string;
    cards: readonly string[];
    expected: string | null;
  }>([
    {
      given: 'a pending manager with no role',
      ledgerManager: 'Other',
      caller: 'm',
      role: null,
      cards: [],
      expected: LAUNCH_REFUSAL,
    },
    {
      given: 'a pending manager with the managers role',
      ledgerManager: 'Other',
      caller: 'm',
      role: 'manager',
      cards: [],
      expected: null,
    },
    {
      given: 'a pending manager with no role while chat defaults to managers',
      ledgerManager: 'Other',
      caller: 'm',
      role: null,
      defaultRole: 'manager',
      cards: [],
      expected: null,
    },
    {
      given: 'a worker of a pending manager',
      ledgerManager: 'Other',
      caller: 'w',
      role: null,
      cards: [],
      expected: null,
    },
    {
      given: 'a bound manager',
      ledgerManager: 'Docs',
      caller: 'm',
      role: null,
      cards: [CARD],
      expected: null,
    },
    {
      given: 'intake unread',
      ledgerManager: null,
      caller: 'm',
      role: null,
      cards: [CARD],
      expected: null,
    },
  ])('launchCheck_PendingManagerStartsNoWorker: $given', async (test) => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify(LINKED),
      defaultRole: test.defaultRole,
    });
    await flush();
    if (test.ledgerManager !== null) {
      await scriptLedger(part, 'docs', test.ledgerManager, []);
    }

    const refusal = part.launchRefusal({
      callerRowId: test.caller,
      role: test.role,
      cards: test.cards,
    });

    expect({
      refusal,
      lines: part
        .lines()
        .filter((line) => line.startsWith('start_session refused')),
    }).toEqual({
      refusal: test.expected,
      lines:
        test.expected === null
          ? []
          : ['start_session refused: Docs has no domain'],
    });
  });

  // Breaks if a real manager's start with no cards goes on in a role that needs them, a start with cards, with the
  // managers role or a `cardFreeRoles` role, or by a worker is refused, or a pending manager's start gets the cards
  // refusal or its log line.
  it.each<{
    given: string;
    // The domain ledger's manager session: `Docs` binds `m`, `Other` leaves it pending.
    ledgerManager: string;
    caller: string;
    role: string | null;
    // Chat's default role, which a launch with no role takes; `worker` when not given.
    defaultRole?: string;
    // The `cardFreeRoles` setting; the manifest's default when not given.
    cardFreeRoles?: string[];
    cards: readonly string[];
    expected: string | null;
    lines: string[];
  }>([
    {
      given: 'a bound manager with no role and no cards',
      ledgerManager: 'Docs',
      caller: 'm',
      role: null,
      cards: [],
      expected: CARDS_REFUSAL,
      lines: ['start_session refused: Docs named no cards'],
    },
    {
      given: 'a bound manager with no role and one card',
      ledgerManager: 'Docs',
      caller: 'm',
      role: null,
      cards: [CARD],
      expected: null,
      lines: [],
    },
    {
      given: 'a bound manager naming the default worker role and no cards',
      ledgerManager: 'Docs',
      caller: 'm',
      role: 'worker',
      cards: [],
      expected: CARDS_REFUSAL,
      lines: ['start_session refused: Docs named no cards'],
    },
    {
      given: 'a bound manager with the managers role and no cards',
      ledgerManager: 'Docs',
      caller: 'm',
      role: 'manager',
      cards: [],
      expected: null,
      lines: [],
    },
    {
      given: 'a bound manager with the artifact-publisher role and no cards',
      ledgerManager: 'Docs',
      caller: 'm',
      role: 'artifact-publisher',
      cards: [],
      expected: null,
      lines: [],
    },
    {
      given: 'a bound manager with a role outside the setting and no cards',
      ledgerManager: 'Docs',
      caller: 'm',
      role: 'reviewer',
      cards: [],
      expected: CARDS_REFUSAL,
      lines: ['start_session refused: Docs named no cards'],
    },
    {
      given: 'a bound manager with a role added to the setting and no cards',
      ledgerManager: 'Docs',
      caller: 'm',
      role: 'reviewer',
      cardFreeRoles: ['artifact-publisher', 'reviewer'],
      cards: [],
      expected: null,
      lines: [],
    },
    {
      given: 'a bound manager with no role while chat defaults to managers',
      ledgerManager: 'Docs',
      caller: 'm',
      role: null,
      defaultRole: 'manager',
      cards: [],
      expected: null,
      lines: [],
    },
    {
      given:
        'a bound manager with no role while chat defaults to a card-free role',
      ledgerManager: 'Docs',
      caller: 'm',
      role: null,
      defaultRole: 'artifact-publisher',
      cards: [],
      expected: null,
      lines: [],
    },
    {
      given: 'a worker with no cards',
      ledgerManager: 'Docs',
      caller: 'w',
      role: null,
      cards: [],
      expected: null,
      lines: [],
    },
    {
      given: 'a pending manager with no cards',
      ledgerManager: 'Other',
      caller: 'm',
      role: null,
      cards: [],
      expected: LAUNCH_REFUSAL,
      lines: ['start_session refused: Docs has no domain'],
    },
  ])('launchCheck_ManagerWorkerStartNeedsCards: $given', async (test) => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify(LINKED),
      defaultRole: test.defaultRole,
    });
    await flush();
    await scriptLedger(part, 'docs', test.ledgerManager, []);
    if (test.cardFreeRoles !== undefined) {
      part.harness.pushSettings({
        layout: 'default',
        model: '',
        effort: '',
        stallMinutes: 30,
        flaggedWakeStreak: 3,
        lookupNudgeAfter: 6,
        staleCardHours: 24,
        role: 'manager',
        cardFreeRoles: test.cardFreeRoles,
      });
    }

    const refusal = part.launchRefusal({
      callerRowId: test.caller,
      role: test.role,
      cards: test.cards,
    });

    expect({
      refusal,
      lines: part
        .lines()
        .filter((line) => line.startsWith('start_session refused')),
    }).toEqual({ refusal: test.expected, lines: test.lines });
  });

  // Breaks if the page links a worker to a manager with no domain, or refuses it with no text or log line.
  it('attach_ToPendingManager_RefusedWithText', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify(LINKED),
    });
    await flush();
    await scriptLedger(part, 'docs', 'Other', []);

    await expect(part.call('attach', 'p', 'm')).rejects.toThrow(
      attachRefusal('Docs'),
    );

    expect({ slot: part.slot(), lastLine: part.lines().at(-1) }).toEqual({
      slot: LINKED,
      lastLine: `attach refused: ${attachRefusal('Docs')}`,
    });
  });

  // Breaks if a manager with no domain holds on to a worker the page detaches.
  it('detach_FromPendingManager_Detaches', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify(LINKED),
    });
    await flush();
    await scriptLedger(part, 'docs', 'Other', []);

    await part.call('attach', 'w', null);

    expect(part.slot()).toEqual({ ...LINKED, workers: {} });
  });

  // Breaks if a resting manager is sent no note, whose next process start would then be its only word.
  it.each<{ given: string; running: readonly string[] }>([
    { given: 'resting', running: [] },
    { given: 'running', running: ['m'] },
  ])('domainPending_RestingManager_StillSent: $given', async (test) => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify(LINKED),
      running: test.running,
    });
    await flush();

    await scriptLedger(part, 'docs', 'Other', []);

    expect(domainView(part).notes).toEqual([['m', domainPendingNote('Docs')]]);
  });

  // Breaks if a pending manager's process start misses the note, puts it before the rules, or a bound one gets it.
  it.each<{ given: string; managerSession: string; text: string }>([
    {
      given: 'pending',
      managerSession: 'Other',
      text: `${PINNED_MANAGER_READ}\n\n${domainPendingNote('Docs')}`,
    },
    { given: 'bound', managerSession: 'Docs', text: PINNED_MANAGER_READ },
  ])('domainPending_ProcessStart_PinsTheNote: $given', async (test) => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify(LINKED),
      pinnedRules: true,
    });
    await flush();
    scriptShow(part.harness.processes, ownArgs('docs'), exitedZero(''));
    scriptNoDecisionsInForce(part, ['docs']);

    await scriptLedger(part, 'docs', test.managerSession, []);
    await flush();

    expect(part.rowNote({ rowId: 'm', startedBy: null })).toBe(test.text);
  });

  // Breaks if a tool loses its reporting mark, so a call counts as the turn's own work, its main-agent-only mark, or
  // tell_user its mark as reaching the user.
  it.each<{ name: string; reachesUser?: string[] }>([
    { name: 'move_on' },
    { name: 'tell_user', reachesUser: ['tell_user'] },
  ])('start_MarksTheToolAsReporting: $name', async ({ name, reachesUser }) => {
    const part = await startPart({
      rows: ROWS,
      file: JSON.stringify(LINKED),
    });

    expect(part.toolOptions(name)).toEqual({
      mainAgentOnly: true,
      turnRoles: { [name]: 'reports' },
      ...(reachesUser === undefined ? {} : { reachesUser }),
    });
  });

  // Breaks if tell_user marks the row with the wrong text, or loses the fallback for a row with no label.
  it.each<{
    given: string;
    labels: Record<string, string>;
    text: string;
  }>([
    {
      given: 'a labelled manager row',
      labels: { m: 'Work Harness' },
      text: 'Message from Work Harness',
    },
    {
      given: 'a manager row with no label',
      labels: {},
      text: 'Message from a manager',
    },
  ])('tellUser_MarksTheManagersRow: $given', async (row) => {
    const part = await startPart({
      rows: ROWS,
      file: JSON.stringify(LINKED),
      labels: row.labels,
    });
    await flush();

    await part.callTool('m', 'tell_user', { text: 'Done' });

    expect(part.marks).toEqual([['m', { text: row.text, action: 'read it' }]]);
  });

  // Breaks if the completion check is not registered, or chat's taken-in mail, live tool calls, turn ends or clears do
  // not reach its tracker, the tracker does not read the sessions' reaching-user marks, or a replayed call counts.
  it.each<{ given: string; after: [string, unknown][]; remind: boolean }>([
    { given: 'a result taken in', after: [], remind: true },
    {
      given: 'a live tell_user call',
      after: mainCallEvents('tell_user', false),
      remind: false,
    },
    {
      given: "a live call of another plugin's tool reaching the user",
      after: mainCallEvents('ask_round', false),
      remind: false,
    },
    {
      given: 'a replayed tell_user call',
      after: mainCallEvents('tell_user', true),
      remind: true,
    },
    {
      given: 'the turn end',
      after: [
        [
          'chat.turnFinished',
          { sessionId: 'm', how: 'idle', turn: 1, stopped: false },
        ],
      ],
      remind: false,
    },
    {
      given: 'a clear',
      after: [['chat.sessionCleared', { sessionId: 'm' }]],
      remind: false,
    },
  ])('completionCheck_HearsChatsTurn: $given', async (row) => {
    const part = await startPart({ rows: ROWS, file: JSON.stringify(LINKED) });
    await part.emit('chat.turnStarted', { sessionId: 'm', turn: 1 });
    for (const [event, data] of row.after) {
      await part.emit(event, data);
    }

    const reply = await part.askHook(COMPLETION_CHECK_HOOK, 'm', {
      mode: 'stop',
    });

    expect(reply.remind).toBe(row.remind);
  });

  // Breaks if the hold reminder is not registered, or does not read the mailbox's held count or the real managers.
  it.each<{
    given: string;
    held: Record<string, number>;
    reply: string;
    answer: Record<string, unknown>;
  }>([
    {
      given: "a held manager's reply that hides the hold",
      held: { m: 2 },
      reply: 'Nothing needs you right now.',
      answer: { remind: true, text: holdReminderText(2) },
    },
    {
      given: "a held manager's reply that names the hold",
      held: { m: 2 },
      reply: '2 held messages wait.',
      answer: { remind: false },
    },
    {
      given: 'a manager with no hold up',
      held: {},
      reply: 'Nothing needs you right now.',
      answer: { remind: false },
    },
  ])('holdReminder_HearsChatsStop: $given', async (row) => {
    const part = await startPart({
      rows: ROWS,
      file: JSON.stringify(LINKED),
      held: row.held,
    });
    await flush();

    const answer = await part.askHook(HOLD_REMINDER_HOOK, 'm', {
      mode: 'stop',
      reply: row.reply,
    });

    expect(answer).toEqual(row.answer);
  });

  // Breaks if a worker event, a result, a typed message or a manager's form sends the wrong card writes or none, a write
  // reaches a demo row, an unlinked or another manager's worker, a copy, dropped or later receipt closes a card, a
  // result is closed unpushed, not done, owing the user more than an install or on a push state that never came, a result that is not pushed mails no reason or the wrong one, an install
  // card is not opened for a pushed result that keeps its cards open, a worker's close loses the cards read at the
  // receipt, a result posts a chat notice, a link or event a
  // read still lacks is not sent again, a want change resends what the card's last read shows, a not-yet write is sent
  // again before its card changes, a refused one does not reach the card's manager or, on a ledger no domain holds, its
  // linked worker's manager, a card on an unlisted ledger is written, a card on an unreadable one is written or its
  // manager hears of it more than once, a card whose workers report to two managers mails either, or one worker's event
  // ends a want another worker on the card still holds.
  it.each<{
    given: string;
    pushState?: 'unpushed' | 'unread' | 'never' | 'rejects' | 'held';
    // The shas each push state read was asked about; unchecked when not given.
    asked?: string[][];
    // The cards the saved wants link to `w`, `[CARD]` by default.
    cards?: string[];
    // `n` is a worker of `m` too, linked to `CARD`.
    secondWorker?: true;
    // What the show of `docs` answers, `items` by default.
    docs?: 'unreadable';
    // The other names `docs` answers to, none by default.
    docsAliases?: string[];
    // The cards `n` wants though no manager holds it as a worker, none by default.
    unlinkedCards?: string[];
    // `other`, listed after `docs` with `Elsewhere`, no row's title, as its manager session; unlisted by default.
    other?: ScriptedShow;
    items?: Record<string, unknown>[];
    outcomes?: [args: string[], outcome: ScriptedOutcome, id?: string][];
    // The act runs once chat's restore settled, before the first list.
    beforeList?: true;
    act(part: Part, settlePush: () => void): Promise<unknown>;
    writes: unknown[][];
    mailed?: unknown[][];
    lines?: string[];
  }>([
    {
      given: 'a launch with cards',
      act: (part) =>
        part.emit(
          'chat.sessionOpened',
          openedEvent('n', { startedBy: 'm', cards: ['docs/I2'] }),
        ),
      writes: [linkArgs('I2', 'n'), startArgs('I2')],
    },
    {
      given:
        'a build session launched from a worker that closes before the build row opens',
      items: [CARD_OF_W],
      act: async (part) => {
        part.launchLinkOf('w')?.launched('n');
        part.rows.delete('w');
        await part.emit('sessions.closed', { sessionId: 'w' });
        await part.emit(
          'chat.sessionOpened',
          openedEvent('n', { startedBy: 'm', cards: [CARD] }),
        );
      },
      writes: [linkArgs('I1', 'n'), startArgs('I1'), unlinkArgs('I1', 'w')],
    },
    {
      given: 'a launch whose link the read still lacks',
      items: [CARD_OF_W, ledgerItem('I2', 'captured')],
      outcomes: [
        [linkArgs('I2', 'n'), 'written'],
        [startArgs('I2'), 'written'],
      ],
      act: async (part) => {
        await part.emit(
          'chat.sessionOpened',
          openedEvent('n', { startedBy: 'm', cards: ['docs/I2'] }),
        );
        await settleRuns();
        scriptWrite(part, linkArgs('I2', 'n'), 'unchanged');
        await reshowDocs(part, [CARD_OF_W, ledgerItem('I2', 'captured')]);
        await reshowDocs(part, [
          CARD_OF_W,
          { ...ledgerItem('I2', 'captured'), rows: ['n'] },
        ]);
      },
      writes: [linkArgs('I2', 'n'), startArgs('I2'), linkArgs('I2', 'n')],
    },
    {
      given: 'a launch whose link comes back not-yet',
      items: [CARD_OF_W],
      outcomes: [
        [
          linkArgs('I1', 'n'),
          { outcome: 'not-yet', reasons: ['docs/I1 changed since the read'] },
        ],
        [startArgs('I1'), 'written'],
      ],
      act: async (part) => {
        await part.emit(
          'chat.sessionOpened',
          openedEvent('n', { startedBy: 'm', cards: [CARD] }),
        );
        await settleRuns();
        await reshowDocs(part, [CARD_OF_W]);
        await reshowDocs(part, [
          { ...CARD_OF_W, updated: '2026-12-02T11:00:00Z' },
        ]);
      },
      writes: [linkArgs('I1', 'n'), startArgs('I1'), linkArgs('I1', 'n')],
    },
    {
      given: 'a launch whose link is refused',
      outcomes: [
        [
          linkArgs('I2', 'n'),
          { outcome: 'refused', reasons: ['docs/I2 is done'] },
        ],
      ],
      act: (part) =>
        part.emit(
          'chat.sessionOpened',
          openedEvent('n', { startedBy: 'm', cards: ['docs/I2'] }),
        ),
      writes: [linkArgs('I2', 'n'), startArgs('I2')],
      mailed: [
        [
          'm',
          'The app could not link worker n on docs/I2:\ndocs/I2 is done\nThe card stays as the ledger holds it; reopen it or let it be.',
        ],
      ],
    },
    {
      given:
        "a launch whose link is refused on a listed ledger no manager's domain holds",
      other: [],
      outcomes: [
        [
          ['link', 'other', 'I4', '--row', 'n', ...writeTail(0)],
          { outcome: 'refused', reasons: ['other/I4 is done'] },
        ],
      ],
      act: (part) =>
        part.emit(
          'chat.sessionOpened',
          openedEvent('n', { startedBy: 'm', cards: ['other/I4'] }),
        ),
      writes: [
        ['link', 'other', 'I4', '--row', 'n', ...writeTail(0)],
        [
          'update',
          'other',
          'I4',
          '--state',
          'in progress',
          '--actor',
          'app',
          ...writeTail(0),
        ],
      ],
      mailed: [
        [
          'm',
          'The app could not link worker n on other/I4:\nother/I4 is done\nThe card stays as the ledger holds it; reopen it or let it be.',
        ],
      ],
    },
    {
      given:
        "a launch whose link is refused on a card under a listed ledger's alias, the card's workers of two managers",
      docsAliases: ['old-docs'],
      cards: ['old-docs/I2'],
      items: [HAND_LINKED_I2],
      outcomes: [
        [
          ['link', 'old-docs', 'I2', '--row', 'n', ...writeTail(0)],
          { outcome: 'refused', reasons: ['old-docs/I2 is done'] },
        ],
      ],
      act: (part) =>
        part.emit(
          'chat.sessionOpened',
          openedEvent('n', { startedBy: 'p', cards: ['old-docs/I2'] }),
        ),
      writes: [
        ['link', 'old-docs', 'I2', '--row', 'n', ...writeTail(0)],
        [
          'update',
          'old-docs',
          'I2',
          '--state',
          'in progress',
          '--actor',
          'app',
          ...writeTail(0),
        ],
      ],
      mailed: [
        [
          'm',
          'The app could not link worker n on old-docs/I2:\nold-docs/I2 is done\nThe card stays as the ledger holds it; reopen it or let it be.',
        ],
      ],
    },
    {
      given: 'a launch on a listed ledger whose show never answered',
      other: 'pending',
      act: (part) =>
        part.emit(
          'chat.sessionOpened',
          openedEvent('n', { startedBy: 'm', cards: ['other/I4'] }),
        ),
      writes: [],
    },
    {
      given: 'a launch on a ledger intake does not list',
      act: (part) =>
        part.emit(
          'chat.sessionOpened',
          openedEvent('n', { startedBy: 'm', cards: ['other/I4'] }),
        ),
      writes: [],
      mailed: [
        [
          'm',
          'The app could not link worker n on other/I4:\nno domain ledger is named other\nThe card stays as the ledger holds it; reopen it or let it be.',
        ],
      ],
    },
    {
      given: 'a launch on a ledger whose show exits 2',
      docs: 'unreadable',
      act: (part) =>
        part.emit(
          'chat.sessionOpened',
          openedEvent('n', { startedBy: 'm', cards: ['docs/I2'] }),
        ),
      writes: [],
      mailed: [
        [
          'm',
          "The app cannot read the ledger docs:\nintake show docs exited 2: intake: cannot read ledger 'docs'; showing nothing\nThe app holds its card writes and sends them at its first good read.",
        ],
      ],
    },
    {
      given:
        'a card on an unreadable ledger no domain holds, linked by workers of two managers',
      cards: ['other/I4'],
      other: 'unreadable',
      beforeList: true,
      act: (part) =>
        part.emit(
          'chat.sessionOpened',
          openedEvent('n', { startedBy: 'p', cards: ['other/I4'] }),
        ),
      writes: [],
      lines: ['card sync: ledger-unreadable on other not sent: no manager'],
    },
    {
      given:
        'a card on an unreadable ledger no domain holds, linked only by a row that is no real worker',
      cards: [],
      unlinkedCards: ['other/I4'],
      other: 'unreadable',
      beforeList: true,
      act: async () => undefined,
      writes: [],
      lines: ['card sync: ledger-unreadable on other not sent: no manager'],
    },
    {
      given: 'a launch with cards by a row that is no real manager',
      act: (part) =>
        part.emit(
          'chat.sessionOpened',
          openedEvent('n', { startedBy: 'r1', cards: ['docs/I2'] }),
        ),
      writes: [],
      lines: ['cards not linked: New work has no manager'],
    },
    {
      given: "a worker's turn start",
      act: (part) => part.emit('chat.turnStarted', { sessionId: 'w', turn: 1 }),
      writes: [startArgs('I1')],
    },
    {
      given: 'a review held',
      act: async (part) => {
        part.state.publish(workflowFlowsSlot).set('w', heldStageFlow('w'));
        await flush();
      },
      writes: [linkArgs('I1', 'w'), waitsArgs('I1', 'review')],
    },
    {
      given: 'a review held, then sent back',
      act: async (part) => {
        const flows = part.state.publish(workflowFlowsSlot);
        flows.set('w', heldStageFlow('w'));
        flows.set('w', heldStageFlow('w', { state: 'revising' }));
        await flush();
      },
      writes: [
        linkArgs('I1', 'w'),
        waitsArgs('I1', 'review'),
        clearArgs('I1', 'review'),
        startArgs('I1'),
      ],
    },
    {
      given: 'a review sent back, then held again',
      act: async (part) => {
        const flows = part.state.publish(workflowFlowsSlot);
        flows.set('w', heldStageFlow('w', { state: 'revising' }));
        flows.set('w', heldStageFlow('w'));
        await flush();
      },
      writes: [startArgs('I1'), linkArgs('I1', 'w'), waitsArgs('I1', 'review')],
    },
    {
      given: 'a review held, then released',
      act: async (part) => {
        const flows = part.state.publish(workflowFlowsSlot);
        flows.set('w', heldStageFlow('w'));
        flows.set('w', heldStageFlow('w', { state: 'released' }));
        await flush();
      },
      writes: [
        linkArgs('I1', 'w'),
        waitsArgs('I1', 'review'),
        clearArgs('I1', 'review'),
      ],
    },
    {
      given: 'a review held, then gone',
      act: async (part) => {
        const flows = part.state.publish(workflowFlowsSlot);
        flows.set('w', heldStageFlow('w'));
        flows.set('w', sampleFlow('w', '/p/w', { review: null }));
        await flush();
      },
      writes: [
        linkArgs('I1', 'w'),
        waitsArgs('I1', 'review'),
        clearArgs('I1', 'review'),
      ],
    },
    {
      given: 'a review whose state did not change',
      act: async (part) => {
        const flows = part.state.publish(workflowFlowsSlot);
        flows.set('w', heldStageFlow('w'));
        flows.set('w', heldStageFlow('w', { heldAt: 2 }));
        await flush();
      },
      writes: [linkArgs('I1', 'w'), waitsArgs('I1', 'review')],
    },
    {
      given: 'a first form read with no form open',
      act: (part) => part.emit('chat.agentEvent', toolFinished('w')),
      writes: [],
    },
    {
      given: 'a form with the user, and back',
      act: async (part) => {
        part.openForms.add('w');
        await part.emit('chat.agentEvent', toolFinished('w'));
        part.openForms.delete('w');
        await part.emit('chat.agentEvent', toolFinished('w'));
      },
      writes: [
        linkArgs('I1', 'w'),
        waitsArgs('I1', 'answer'),
        linkArgs('I1', 'w'),
        clearArgs('I1', 'answer'),
      ],
    },
    {
      given: 'a form read open twice',
      act: async (part) => {
        part.openForms.add('w');
        await part.emit('chat.agentEvent', toolFinished('w'));
        await part.emit('chat.agentEvent', toolFinished('w'));
      },
      writes: [linkArgs('I1', 'w'), waitsArgs('I1', 'answer')],
    },
    {
      given: 'a worker closing with its form with the user',
      items: [CARD_OF_W],
      outcomes: [
        [clearArgs('I1', 'answer'), 'written'],
        [unlinkArgs('I1', 'w', 'closed'), 'written'],
      ],
      act: async (part) => {
        part.openForms.add('w');
        await part.emit('chat.agentEvent', toolFinished('w'));
        part.rows.delete('w');
        await part.emit('sessions.closed', { sessionId: 'w' });
      },
      writes: [
        waitsArgs('I1', 'answer'),
        clearArgs('I1', 'answer'),
        unlinkArgs('I1', 'w', 'closed'),
      ],
    },
    {
      given:
        'two workers on one card, one with its form with the user while the other runs a tool',
      secondWorker: true,
      items: [CARD_OF_W_AND_N],
      act: async (part) => {
        part.openForms.add('w');
        await part.emit('chat.agentEvent', toolFinished('w'));
        await part.emit('chat.agentEvent', toolFinished('n'));
      },
      writes: [waitsArgs('I1', 'answer')],
    },
    {
      given:
        'two workers on one card, one with its form with the user while the other closes',
      secondWorker: true,
      items: [{ ...CARD_OF_W_AND_N, waits: [{ kind: 'answer', text: null }] }],
      act: async (part) => {
        part.openForms.add('w');
        await part.emit('chat.agentEvent', toolFinished('w'));
        part.rows.delete('n');
        await part.emit('sessions.closed', { sessionId: 'n' });
      },
      writes: [unlinkArgs('I1', 'n', 'closed')],
    },
    {
      given:
        'two workers on one card, both held for review while one is released',
      secondWorker: true,
      items: [CARD_OF_W_AND_N],
      act: async (part) => {
        const flows = part.state.publish(workflowFlowsSlot);
        flows.set('w', heldStageFlow('w'));
        flows.set('n', heldStageFlow('n'));
        flows.set('n', heldStageFlow('n', { state: 'released' }));
        await flush();
      },
      writes: [waitsArgs('I1', 'review')],
    },
    {
      given: 'an open form held for review',
      act: async (part) => {
        part.openForms.add('w');
        part.state.publish(formsHeldSlot).set('w', [
          {
            roundId: 'r1',
            presentIn: 'm',
            stop: 'before-user',
            heading: 'Pick a name',
            handedOffTurn: 4,
          },
        ]);
        await part.emit('chat.agentEvent', toolFinished('w'));
      },
      writes: [],
    },
    {
      given: "a pushed result's first receipt",
      items: [CARD_OF_W],
      outcomes: [[closeArgs('I1', RESULT_TEXT), 'written']],
      act: async (part) => {
        part.setMail(
          resultMail('w', 'm', RESULT_TEXT, [receiptOf('delivered', 5)]),
        );
        await part.emit('mailbox.receipt', receiptOf('delivered', 5));
      },
      writes: [closeArgs('I1', RESULT_TEXT)],
    },
    {
      given: "a pushed result's first receipt with a Judged entry",
      items: [CARD_OF_W],
      outcomes: [
        [VERDICT_I1, 'written'],
        [closeArgs('I1', JUDGED_TEXT), 'written'],
      ],
      act: async (part) => {
        part.setMail(
          resultMail('w', 'm', JUDGED_TEXT, [receiptOf('delivered', 5)]),
        );
        await part.emit('mailbox.receipt', receiptOf('delivered', 5));
      },
      writes: [VERDICT_I1, closeArgs('I1', JUDGED_TEXT)],
    },
    {
      given: "a partial result's first receipt with a Judged entry",
      items: [CARD_OF_W],
      outcomes: [[VERDICT_I1, 'written']],
      act: async (part) => {
        part.setMail(
          resultMail('w', 'm', PARTIAL_JUDGED_TEXT, [
            receiptOf('delivered', 5),
          ]),
        );
        await part.emit('mailbox.receipt', receiptOf('delivered', 5));
      },
      writes: [VERDICT_I1],
      lines: [LEFT_OPEN_LINE],
    },
    {
      given:
        'a pushed result whose ledger shows the worker on another open card',
      items: [CARD_OF_W, HAND_LINKED_I2],
      outcomes: [
        [closeArgs('I1', RESULT_TEXT), 'written'],
        [closeArgs('I2', RESULT_TEXT), 'written'],
      ],
      act: async (part) => {
        part.setMail(
          resultMail('w', 'm', RESULT_TEXT, [receiptOf('delivered', 5)]),
        );
        await part.emit('mailbox.receipt', receiptOf('delivered', 5));
      },
      writes: [closeArgs('I1', RESULT_TEXT), closeArgs('I2', RESULT_TEXT)],
    },
    {
      given: 'a pushed result of a worker with only a hand link',
      cards: [],
      items: [HAND_LINKED_I2],
      outcomes: [[closeArgs('I2', RESULT_TEXT), 'written']],
      act: async (part) => {
        part.setMail(
          resultMail('w', 'm', RESULT_TEXT, [receiptOf('delivered', 5)]),
        );
        await part.emit('mailbox.receipt', receiptOf('delivered', 5));
      },
      writes: [closeArgs('I2', RESULT_TEXT)],
    },
    {
      given: 'a pushed result whose fresh ledger show fails',
      outcomes: [[closeArgs('I1', RESULT_TEXT), 'written']],
      act: async (part) => {
        part.harness.processes.script('intake', ['show', 'docs', '--json'], {
          code: 1,
          stdout: '',
          stderr: 'intake: broke',
          timedOut: false,
        });
        part.setMail(
          resultMail('w', 'm', RESULT_TEXT, [receiptOf('delivered', 5)]),
        );
        await part.emit('mailbox.receipt', receiptOf('delivered', 5));
      },
      writes: [closeArgs('I1', RESULT_TEXT)],
    },
    {
      given: 'a pushed result whose fresh ledger show never settles',
      outcomes: [[closeArgs('I1', RESULT_TEXT), 'written']],
      act: async (part) => {
        part.harness.processes.script(
          'intake',
          ['show', 'docs', '--json'],
          new Promise<ProcessResult>(() => undefined),
        );
        part.setMail(
          resultMail('w', 'm', RESULT_TEXT, [receiptOf('delivered', 5)]),
        );
        await part.emit('mailbox.receipt', receiptOf('delivered', 5));
        await settleRuns();
        part.harness.advance(5_000);
      },
      writes: [closeArgs('I1', RESULT_TEXT)],
      lines: ['result of Fix login: ledger links not read: timed out'],
    },
    {
      given: 'a pushed result naming an install',
      items: [CARD_OF_W],
      outcomes: [
        [closeArgs('I1', INSTALL_TEXT), 'written'],
        [installArgs('install the app', 'Install the app'), 'written', 'I9'],
      ],
      act: async (part) => {
        part.setMail(
          resultMail('w', 'm', INSTALL_TEXT, [receiptOf('delivered', 5)]),
        );
        await part.emit('mailbox.receipt', receiptOf('delivered', 5));
      },
      writes: [
        closeArgs('I1', INSTALL_TEXT),
        installArgs('install the app', 'Install the app'),
      ],
    },
    {
      given:
        'a pushed result held for its stop, then delivered once the stop landed',
      items: [CARD_OF_W],
      outcomes: [
        [closeArgs('I1', INSTALL_TEXT), 'written'],
        [installArgs('install the app', 'Install the app'), 'written', 'I9'],
      ],
      act: async (part) => {
        part.setMail(
          resultMail('w', 'm', INSTALL_TEXT, [
            receiptOf('held', 5),
            receiptOf('delivered', 6),
          ]),
        );
        await part.emit('mailbox.receipt', receiptOf('held', 5));
        await settleRuns();
        await part.emit('mailbox.receipt', receiptOf('delivered', 6));
      },
      writes: [
        closeArgs('I1', INSTALL_TEXT),
        installArgs('install the app', 'Install the app'),
      ],
    },
    {
      given: "a pushed result's second receipt",
      items: [CARD_OF_W],
      outcomes: [[closeArgs('I1', RESULT_TEXT), 'written']],
      act: async (part) => {
        part.setMail(
          resultMail('w', 'm', RESULT_TEXT, [
            receiptOf('delivered', 5),
            receiptOf('read', 6),
          ]),
        );
        await part.emit('mailbox.receipt', receiptOf('delivered', 5));
        await settleRuns();
        await part.emit('mailbox.receipt', receiptOf('read', 6));
      },
      writes: [closeArgs('I1', RESULT_TEXT)],
    },
    {
      given:
        'two pushed results in a row, the second close coming back unchanged',
      items: [CARD_OF_W],
      outcomes: [[closeArgs('I1', RESULT_TEXT), 'written']],
      act: async (part) => {
        const first = receiptOf('delivered', 5);
        const second = receiptOf('delivered', 6, { messageId: RESULT_ID + 1 });
        const [mail] = resultMail('w', 'm', RESULT_TEXT, [first]);
        const [later] = resultMail('w', 'm', RESULT_TEXT, [second]);
        part.setMail([
          mail,
          { ...later, message: { ...later.message, id: RESULT_ID + 1 } },
        ]);
        await part.emit('mailbox.receipt', first);
        await settleRuns();
        scriptWrite(part, closeArgs('I1', RESULT_TEXT), 'unchanged');
        await part.emit('mailbox.receipt', second);
      },
      writes: [closeArgs('I1', RESULT_TEXT), closeArgs('I1', RESULT_TEXT)],
    },
    {
      given: 'a pushed result naming an install for a card already closed',
      items: [{ ...ledgerItem('I1', 'done'), rows: ['w'] }],
      outcomes: [[closeArgs('I1', INSTALL_TEXT), 'unchanged']],
      act: async (part) => {
        part.setMail(
          resultMail('w', 'm', INSTALL_TEXT, [receiptOf('delivered', 5)]),
        );
        await part.emit('mailbox.receipt', receiptOf('delivered', 5));
      },
      writes: [
        closeArgs('I1', INSTALL_TEXT),
        installArgs('install the app', 'Install the app'),
      ],
    },
    {
      given:
        'a pushed result naming an install whose only card another open worker shares',
      secondWorker: true,
      items: [CARD_OF_W_AND_N],
      act: async (part) => {
        part.setMail(
          resultMail('w', 'm', INSTALL_TEXT, [receiptOf('delivered', 5)]),
        );
        await part.emit('mailbox.receipt', receiptOf('delivered', 5));
      },
      writes: [installArgs('install the app', 'Install the app')],
    },
    {
      given: 'a pushed result for a parked card',
      items: [{ ...ledgerItem('I1', 'parked'), rows: ['w'] }],
      outcomes: [[closeArgs('I1', RESULT_TEXT), 'written']],
      act: async (part) => {
        part.setMail(
          resultMail('w', 'm', RESULT_TEXT, [receiptOf('delivered', 5)]),
        );
        await part.emit('mailbox.receipt', receiptOf('delivered', 5));
      },
      writes: [closeArgs('I1', RESULT_TEXT)],
    },
    {
      given: 'a pushed result whose close is refused',
      items: [CARD_OF_W],
      outcomes: [
        [
          closeArgs('I1', RESULT_TEXT),
          { outcome: 'refused', reasons: ['docs/I1 was reopened'] },
        ],
      ],
      act: async (part) => {
        part.setMail(
          resultMail('w', 'm', RESULT_TEXT, [receiptOf('delivered', 5)]),
        );
        await part.emit('mailbox.receipt', receiptOf('delivered', 5));
      },
      writes: [closeArgs('I1', RESULT_TEXT)],
      mailed: [
        [
          'm',
          "The app could not close it on a worker's result on docs/I1:\ndocs/I1 was reopened\nThe card stays as the ledger holds it; reopen it or let it be.",
        ],
      ],
    },
    {
      given: 'a pushed result over two cards, one close coming back not-yet',
      cards: [CARD, 'docs/I2'],
      items: [CARD_OF_W, HAND_LINKED_I2],
      outcomes: [
        [closeArgs('I1', RESULT_TEXT), 'written'],
        [
          closeArgs('I2', RESULT_TEXT),
          { outcome: 'not-yet', reasons: ['docs/I2 changed since the read'] },
        ],
      ],
      act: async (part) => {
        part.setMail(
          resultMail('w', 'm', RESULT_TEXT, [receiptOf('delivered', 5)]),
        );
        await part.emit('mailbox.receipt', receiptOf('delivered', 5));
        await settleRuns();
        scriptWrite(part, closeArgs('I2', RESULT_TEXT), 'written');
        await reshowDocs(part, [
          { ...ledgerItem('I1', 'done'), rows: ['w'] },
          { ...HAND_LINKED_I2, updated: '2026-12-02T11:00:00Z' },
        ]);
      },
      writes: [
        closeArgs('I1', RESULT_TEXT),
        closeArgs('I2', RESULT_TEXT),
        closeArgs('I2', RESULT_TEXT),
      ],
      lines: ['card sync: close on docs/I2 later written'],
    },
    {
      given: 'a pushed result whose close fails, then is written at a read',
      outcomes: [[closeArgs('I1', RESULT_TEXT), 'failed']],
      act: async (part) => {
        part.setMail(
          resultMail('w', 'm', RESULT_TEXT, [receiptOf('delivered', 5)]),
        );
        await part.emit('mailbox.receipt', receiptOf('delivered', 5));
        await settleRuns();
        scriptWrite(part, closeArgs('I1', RESULT_TEXT), 'written');
        await reshowDocs(part, [CARD_OF_W]);
      },
      writes: [
        RELINK_W,
        closeArgs('I1', RESULT_TEXT),
        closeArgs('I1', RESULT_TEXT),
      ],
      lines: ['card sync: close on docs/I1 later written'],
    },
    {
      given: 'a pushed result before the first list',
      items: [CARD_OF_W],
      beforeList: true,
      outcomes: [[closeArgs('I1', RESULT_TEXT), 'written']],
      act: async (part) => {
        part.setMail(
          resultMail('w', 'm', RESULT_TEXT, [receiptOf('delivered', 5)]),
        );
        await part.emit('mailbox.receipt', receiptOf('delivered', 5));
      },
      writes: [closeArgs('I1', RESULT_TEXT)],
    },
    {
      given: 'a turn start after the result closed the card',
      items: [CARD_OF_W],
      outcomes: [
        [closeArgs('I1', RESULT_TEXT), 'written'],
        [startArgs('I1'), { outcome: 'refused', reasons: ['docs/I1 is done'] }],
      ],
      act: async (part) => {
        part.setMail(
          resultMail('w', 'm', RESULT_TEXT, [receiptOf('delivered', 5)]),
        );
        await part.emit('mailbox.receipt', receiptOf('delivered', 5));
        await settleRuns();
        await part.emit('chat.turnStarted', { sessionId: 'w', turn: 2 });
      },
      writes: [closeArgs('I1', RESULT_TEXT), startArgs('I1')],
      lines: ['card sync: start on docs/I1 refused: docs/I1 is done'],
    },
    {
      given: 'a failed turn start, then a read',
      items: [CARD_OF_W],
      outcomes: [[startArgs('I1'), 'failed']],
      act: async (part) => {
        await part.emit('chat.turnStarted', { sessionId: 'w', turn: 1 });
        await settleRuns();
        scriptWrite(part, startArgs('I1'), 'written');
        await reshowDocs(part, [CARD_OF_W]);
      },
      writes: [startArgs('I1'), startArgs('I1')],
      lines: ['card sync: start on docs/I1 later written'],
    },
    {
      given: 'a failed turn start, then a read renumbering its card',
      outcomes: [
        [linkArgs('I29', 'n'), 'unchanged'],
        [startArgs('I31', 5), 'written'],
      ],
      act: async (part) => {
        await part.emit(
          'chat.sessionOpened',
          openedEvent('n', { startedBy: 'm', cards: ['docs/I29'] }),
        );
        await settleRuns();
        await reshowDocs(
          part,
          [CARD_OF_W, { ...ledgerItem('I31', 'in progress'), rows: ['n'] }],
          [{ seq: 5, from: 'I29', to: 'I31' }],
        );
      },
      writes: [linkArgs('I29', 'n'), startArgs('I29'), startArgs('I31', 5)],
      lines: ['card sync: start on docs/I31 later written'],
    },
    {
      given: 'an unpushed result',
      pushState: 'unpushed',
      act: async (part) => {
        part.setMail(
          resultMail('w', 'm', RESULT_TEXT, [receiptOf('delivered', 5)]),
        );
        await part.emit('mailbox.receipt', receiptOf('delivered', 5));
      },
      writes: [RELINK_W],
      mailed: [leftOpenMail(UNPUSHED_LINE)],
      lines: [NOT_PUSHED_LINE],
    },
    {
      given: 'an unpushed result whose only card another open worker shares',
      pushState: 'unpushed',
      secondWorker: true,
      items: [CARD_OF_W_AND_N],
      act: async (part) => {
        part.setMail(
          resultMail('w', 'm', RESULT_TEXT, [receiptOf('delivered', 5)]),
        );
        await part.emit('mailbox.receipt', receiptOf('delivered', 5));
      },
      writes: [],
      lines: [NOT_PUSHED_LINE],
    },
    {
      given: 'a result whose commits could not all be known',
      pushState: 'unread',
      act: async (part) => {
        part.setMail(
          resultMail('w', 'm', RESULT_TEXT, [receiptOf('delivered', 5)]),
        );
        await part.emit('mailbox.receipt', receiptOf('delivered', 5));
      },
      writes: [RELINK_W],
      mailed: [leftOpenMail(UNREAD_LINE)],
      lines: [NOT_PUSHED_LINE],
    },
    {
      given: 'an unpushed done result naming an install',
      pushState: 'unpushed',
      act: async (part) => {
        part.setMail(
          resultMail('w', 'm', INSTALL_TEXT, [receiptOf('delivered', 5)]),
        );
        await part.emit('mailbox.receipt', receiptOf('delivered', 5));
      },
      writes: [RELINK_W],
      mailed: [
        [
          'm',
          [
            'The result of "Fix login" left docs/I1 open:',
            UNPUSHED_LINE,
            'Close each card once its commits are pushed.',
            'Its install card was not opened: tell the user of the install once the commits are pushed.',
          ].join('\n'),
        ],
      ],
      lines: [NOT_PUSHED_LINE],
    },
    {
      given: 'a result whose Commits lines name two shas',
      asked: [['1a2b3c4', '5d6e7f8']],
      items: [CARD_OF_W],
      outcomes: [[closeArgs('I1', TWO_SHAS_TEXT), 'written']],
      act: async (part) => {
        part.setMail(
          resultMail('w', 'm', TWO_SHAS_TEXT, [receiptOf('delivered', 5)]),
        );
        await part.emit('mailbox.receipt', receiptOf('delivered', 5));
      },
      writes: [closeArgs('I1', TWO_SHAS_TEXT)],
    },
    {
      given: 'a result whose Commits line says commits wait',
      act: async (part) => {
        part.setMail(
          resultMail('w', 'm', WAITING_TEXT, [receiptOf('delivered', 5)]),
        );
        await part.emit('mailbox.receipt', receiptOf('delivered', 5));
      },
      writes: [RELINK_W],
      mailed: [
        leftOpenMail(
          'its Commits: line says commits wait: "app login-fix: 1, waiting on the push"',
        ),
      ],
      lines: [NOT_PUSHED_LINE],
    },
    {
      given: 'a pushed partial result',
      act: async (part) => {
        part.setMail(
          resultMail('w', 'm', PARTIAL_TEXT, [receiptOf('delivered', 5)]),
        );
        await part.emit('mailbox.receipt', receiptOf('delivered', 5));
      },
      writes: [],
      lines: [LEFT_OPEN_LINE],
    },
    {
      given: 'a pushed blocked result',
      act: async (part) => {
        part.setMail(
          resultMail('w', 'm', BLOCKED_TEXT, [receiptOf('delivered', 5)]),
        );
        await part.emit('mailbox.receipt', receiptOf('delivered', 5));
      },
      writes: [],
      lines: [LEFT_OPEN_LINE],
    },
    {
      given: 'a pushed done result owing a push approval',
      act: async (part) => {
        part.setMail(
          resultMail('w', 'm', PUSH_OWED_TEXT, [receiptOf('delivered', 5)]),
        );
        await part.emit('mailbox.receipt', receiptOf('delivered', 5));
      },
      writes: [],
      lines: [LEFT_OPEN_LINE],
    },
    {
      given: 'a pushed done result owing a /clear',
      act: async (part) => {
        part.setMail(
          resultMail('w', 'm', CLEAR_OWED_TEXT, [receiptOf('delivered', 5)]),
        );
        await part.emit('mailbox.receipt', receiptOf('delivered', 5));
      },
      writes: [],
      lines: [LEFT_OPEN_LINE],
    },
    {
      given: 'a pushed partial result owing an install and a /clear',
      act: async (part) => {
        part.setMail(
          resultMail('w', 'm', PARTIAL_INSTALL_TEXT, [
            receiptOf('delivered', 5),
          ]),
        );
        await part.emit('mailbox.receipt', receiptOf('delivered', 5));
      },
      writes: [RELINK_W, installArgs('install the app', 'Install the app')],
      lines: [LEFT_OPEN_LINE],
    },
    {
      given: 'an unpushed partial result owing an install and a /clear',
      pushState: 'unpushed',
      act: async (part) => {
        part.setMail(
          resultMail('w', 'm', PARTIAL_INSTALL_TEXT, [
            receiptOf('delivered', 5),
          ]),
        );
        await part.emit('mailbox.receipt', receiptOf('delivered', 5));
      },
      writes: [RELINK_W],
      mailed: [
        [
          'm',
          [
            'The install card on docs/I1 for the result of "Fix login" was not opened:',
            UNPUSHED_LINE,
            'Tell the user of the install once its commits are pushed.',
          ].join('\n'),
        ],
      ],
      lines: [
        LEFT_OPEN_LINE,
        'result of Fix login: install card not opened: not pushed',
      ],
    },
    {
      given: 'a pushed partial result of a worker with no cards',
      cards: [],
      act: async (part) => {
        part.setMail(
          resultMail('w', 'm', PARTIAL_TEXT, [receiptOf('delivered', 5)]),
        );
        await part.emit('mailbox.receipt', receiptOf('delivered', 5));
      },
      writes: [],
    },
    {
      given: 'a result from an unlinked row',
      act: async (part) => {
        part.setMail(
          resultMail('n', 'm', RESULT_TEXT, [receiptOf('delivered', 5)]),
        );
        await part.emit('mailbox.receipt', receiptOf('delivered', 5));
      },
      writes: [],
    },
    {
      given: "a result from another manager's worker",
      act: async (part) => {
        const receipt = receiptOf('delivered', 5, { rowId: 'p' });
        part.setMail(resultMail('w', 'p', RESULT_TEXT, [receipt]));
        await part.emit('mailbox.receipt', receipt);
      },
      writes: [],
    },
    {
      given: 'a copy receipt',
      act: async (part) => {
        const receipt = receiptOf('delivered', 5, { copy: true });
        part.setMail(resultMail('w', 'm', RESULT_TEXT, [receipt]));
        await part.emit('mailbox.receipt', receipt);
      },
      writes: [],
    },
    {
      given: 'a dropped first receipt',
      act: async (part) => {
        part.setMail(
          resultMail('w', 'm', RESULT_TEXT, [receiptOf('dropped', 5)]),
        );
        await part.emit('mailbox.receipt', receiptOf('dropped', 5));
      },
      writes: [],
    },
    {
      given: 'a result whose push state never settles',
      pushState: 'never',
      act: async (part) => {
        part.setMail(
          resultMail('w', 'm', RESULT_TEXT, [receiptOf('delivered', 5)]),
        );
        await part.emit('mailbox.receipt', receiptOf('delivered', 5));
        await settleRuns();
        part.harness.advance(5_000);
      },
      writes: [RELINK_W],
      mailed: [leftOpenMail('its commits could not be read: timed out')],
      lines: [
        'result of Fix login: commits not read: timed out',
        NOT_PUSHED_LINE,
      ],
    },
    {
      given: 'a result whose push state read rejects',
      pushState: 'rejects',
      act: async (part) => {
        part.setMail(
          resultMail('w', 'm', RESULT_TEXT, [receiptOf('delivered', 5)]),
        );
        await part.emit('mailbox.receipt', receiptOf('delivered', 5));
      },
      writes: [RELINK_W],
      mailed: [leftOpenMail('its commits could not be read: git broke')],
      lines: [
        'result of Fix login: commits not read: git broke',
        NOT_PUSHED_LINE,
      ],
    },
    {
      given: 'the worker closing while its push state is read',
      pushState: 'held',
      items: [CARD_OF_W],
      outcomes: [
        [closeArgs('I1', RESULT_TEXT), 'written'],
        [
          unlinkArgs(
            'I1',
            'w',
            'closed; last said: Status: done — Fixed the login.',
          ),
          'written',
        ],
      ],
      act: async (part, settlePush) => {
        part.setMail(
          resultMail('w', 'm', RESULT_TEXT, [receiptOf('delivered', 5)]),
        );
        await part.emit('mailbox.receipt', receiptOf('delivered', 5));
        part.rows.delete('w');
        await part.emit('sessions.closed', { sessionId: 'w' });
        settlePush();
      },
      writes: [
        closeArgs('I1', RESULT_TEXT),
        unlinkArgs(
          'I1',
          'w',
          'closed; last said: Status: done — Fixed the login.',
        ),
      ],
    },
    {
      given: "a worker's close",
      act: async (part) => {
        part.rows.delete('w');
        await part.emit('sessions.closed', { sessionId: 'w' });
      },
      writes: [RELINK_W, unlinkArgs('I1', 'w', 'closed')],
    },
    {
      given: "a demo worker's turn start",
      act: async (part) => {
        await part.enterDemo();
        await part.emit('chat.turnStarted', { sessionId: 'd2', turn: 1 });
      },
      writes: [],
    },
    {
      given: 'a message typed to a manager',
      act: (part) =>
        part.emit('chat.typedSent', {
          sessionId: 'm',
          text: 'Ship the docs',
          images: 0,
        }),
      writes: [
        [
          'capture',
          'docs',
          '--text=Ship the docs',
          expect.stringMatching(/^--source=chat:m@/),
          '--actor',
          'app',
          '--json',
        ],
      ],
    },
    {
      given: "a manager's form naming cards, then closed",
      act: async (part) => {
        const rounds = part.state.publish(formsCardsSlot);
        rounds.set('m', [
          { roundId: 'r1', heading: 'Pick a plan', cards: ['docs/I3'] },
        ]);
        await flush();
        rounds.set('m', []);
        await flush();
      },
      writes: [
        waitsArgs('I3', 'answer', 'Pick a plan'),
        clearArgs('I3', 'answer'),
      ],
    },
  ])('boardWiring_MovesCards: $given', async (row) => {
    const heldPush = deferred<SessionCommits>();
    const read = {
      pushed: async () => ALL_PUSHED,
      unpushed: async () => UNPUSHED,
      unread: async () => ({ commits: [], unread: [UNREAD_LINE] }),
      never: () => new Promise<SessionCommits>(() => undefined),
      rejects: async (): Promise<SessionCommits> => {
        throw new Error('git broke');
      },
      held: () => heldPush.promise,
    }[row.pushState ?? 'pushed'];
    const asked: (readonly string[])[] = [];
    const commitsOf = (_: string, named: readonly string[]) => {
      asked.push(named);
      return read();
    };
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager', p: 'manager' },
      file: JSON.stringify({
        ...TWO_MANAGERS,
        workers: row.secondWorker ? { w: 'm', n: 'm' } : TWO_MANAGERS.workers,
        wants: wantsWith({
          w: row.cards ?? [CARD],
          ...(row.secondWorker ? { n: [CARD] } : {}),
          ...(row.unlinkedCards === undefined ? {} : { n: row.unlinkedCards }),
        }),
      }),
      commitsOf,
    });
    for (const [args, outcome, id] of row.outcomes ?? []) {
      scriptWrite(part, args, outcome, id);
    }
    const otherListed =
      row.other === undefined
        ? []
        : [{ ledger: 'other', managerSession: 'Elsewhere', items: row.other }];
    const listDocs = async () => {
      await scriptLedgers(part, [
        {
          ledger: 'docs',
          managerSession: 'Docs',
          aliases: row.docsAliases,
          items: row.docs ?? row.items ?? [],
        },
        ...otherListed,
      ]);
      await settleRuns();
    };
    if (row.beforeList === true) {
      part.restored.resolve();
      await settleRuns();
    } else {
      await listDocs();
    }
    const writesBefore = part.intakeWrites().length;

    await row.act(part, () => heldPush.resolve(ALL_PUSHED));
    if (row.beforeList === true) {
      await listDocs();
    }
    await settleRuns();

    expect({
      writes: part.intakeWrites().slice(writesBefore),
      notices: part.notices.map(([to, text]) => [to, text]),
      mailed: part
        .mailed()
        .flatMap(([to, kind, body]) =>
          kind === 'card-refused' ||
          kind === 'ledger-unreadable' ||
          kind === 'cards-left-open'
            ? [[to, body]]
            : [],
        ),
      lines: part
        .lines()
        .filter(
          (line) =>
            line.startsWith('result of ') ||
            line.startsWith('cards not linked') ||
            line.startsWith('card sync: '),
        ),
    }).toEqual({
      writes: row.writes,
      notices: [],
      mailed: row.mailed ?? [],
      lines: row.lines ?? [],
    });
    if (row.asked !== undefined) {
      expect(asked).toEqual(row.asked);
    }
  });

  // Breaks if a form opening or closing over several cards runs `intake` once per card.
  it('boardWiring_FormOverThreeCards_OneIntakeRunAsItOpensAndCloses', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify(LINKED),
    });
    await flush();
    const ids = ['I3', 'I4', 'I5'];
    await scriptLedger(
      part,
      'docs',
      'Docs',
      ids.map((id) => ledgerItem(id, 'routed')),
    );
    await settleRuns();
    const opens = ids.map((id) => waitsArgs(id, 'answer', 'Pick a plan'));
    const closes = ids.map((id) => clearArgs(id, 'answer'));
    for (const args of [...opens, ...closes]) {
      scriptWrite(part, args, 'written');
    }
    const rounds = part.state.publish(formsCardsSlot);

    rounds.set('m', [
      {
        roundId: 'r1',
        heading: 'Pick a plan',
        cards: ids.map((id) => `docs/${id}` as const),
      },
    ]);
    await settleRuns();
    rounds.set('m', []);
    await settleRuns();

    expect({
      writes: part.intakeWrites(),
      batches: part.intakeBatches.length,
    }).toEqual({ writes: [...opens, ...closes], batches: 2 });
  });

  // Breaks if a stray held-kind mark is cleared on a ledger no manager row of this app manages, or left on one that does.
  it.each([
    {
      case: 'a ledger a manager row of this app manages',
      managerSession: 'Docs',
      writes: [clearArgs('I2', 'review')],
    },
    {
      case: 'a ledger whose manager is no row of this app',
      managerSession: 'Elsewhere',
      writes: [],
    },
  ])('boardWiring_ClearsStrayMarksOnOwnedLedgersOnly ($case)', async (row) => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify(LINKED),
    });

    await scriptLedger(part, 'docs', row.managerSession, [
      ledgerItem('I2', 'in progress', [{ kind: 'review', text: 'R' }]),
    ]);
    await settleRuns();

    expect(part.intakeWrites()).toEqual(row.writes);
  });

  // Breaks if a result's later receipt after a restart is read as its first, closing the cards again.
  it('boardWiring_ResultReplayAfterRestart', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify({ ...LINKED, wants: wantsWith({ w: [CARD] }) }),
    });
    part.setMail(
      resultMail('w', 'm', RESULT_TEXT, [
        receiptOf('delivered', 5),
        receiptOf('read', 9),
      ]),
    );
    await scriptDocsLedger(part, []);
    await settleRuns();
    const writesBefore = part.intakeWrites().length;

    await part.emit('mailbox.receipt', receiptOf('read', 9));
    await settleRuns();

    expect({
      writes: part.intakeWrites().slice(writesBefore),
      notices: part.notices,
    }).toEqual({ writes: [], notices: [] });
  });

  // Breaks if a closed manager's route-gate streak or its forms' card waits outlive the row, so a new row with the same
  // id starts its stops part-way through a streak and its forms' cards keep waiting on the user.
  it('boardWiring_RowCloseForgets_AManagerRow', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify(LINKED),
    });
    await scriptDocsLedger(part, [ledgerItem('I5', 'captured')]);
    part.state
      .publish(formsCardsSlot)
      .set('m', [
        { roundId: 'r1', heading: 'Pick a plan', cards: ['docs/I3'] },
      ]);
    await settleRuns();
    const stop = async () => {
      const answer = (await part.askHook(ROUTE_GATE_HOOK, 'm', {
        mode: 'stop',
      })) as { text?: string };
      return answer.text?.split('\n').at(-1) ?? null;
    };
    const beforeClose = [await stop(), await stop()];
    const writesBefore = part.intakeWrites().length;

    await part.emit('sessions.closed', { sessionId: 'm' });
    await settleRuns();
    const closeWrites = part.intakeWrites().slice(writesBefore);
    await part.call('toggleManager', 'm');
    await settleRuns();

    expect({ beforeClose, closeWrites, afterReopen: await stop() }).toEqual({
      beforeClose: [
        'Stop blocked 1 of 2 by the route gate.',
        'Stop blocked 2 of 2 by the route gate.',
      ],
      closeWrites: [clearArgs('I3', 'answer')],
      afterReopen: 'Stop blocked 1 of 2 by the route gate.',
    });
  });

  // Breaks if a closed worker's form want outlives the row, so a new row with the same id and an open form never sets
  // its cards waiting on the user again.
  it('boardWiring_RowCloseForgets_AWorkerRow', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify({ ...LINKED, wants: wantsWith({ w: [CARD] }) }),
    });
    for (const args of [
      linkArgs('I1', 'w'),
      unlinkArgs('I1', 'w', 'closed'),
      startArgs('I1'),
      waitsArgs('I1', 'answer'),
      clearArgs('I1', 'answer'),
    ]) {
      scriptWrite(part, args, 'written');
    }
    await scriptDocsLedger(part, [ledgerItem('I1', 'in progress')]);
    await settleRuns();
    part.openForms.add('w');
    await part.emit('chat.agentEvent', toolFinished('w'));
    await settleRuns();
    const writesBefore = part.intakeWrites().length;

    await part.emit('sessions.closed', { sessionId: 'w' });
    await settleRuns();
    await part.emit(
      'chat.sessionOpened',
      openedEvent('w', { startedBy: 'm', cards: [CARD] }),
    );
    await settleRuns();
    await part.emit('chat.agentEvent', toolFinished('w'));
    await settleRuns();

    expect(part.intakeWrites().slice(writesBefore)).toEqual([
      clearArgs('I1', 'answer'),
      unlinkArgs('I1', 'w', 'closed'),
      linkArgs('I1', 'w'),
      startArgs('I1'),
      waitsArgs('I1', 'answer'),
    ]);
  });

  it('closedRow_RightAfterItsFinishedResult_SendsNoCardsStopped', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify({ ...LINKED, wants: wantsWith({ w: [CARD] }) }),
    });
    await scriptDocsLedger(part, [CARD_OF_W]);
    await settleRuns();
    part.harness.processes.script(
      'intake',
      closeArgs('I1', RESULT_TEXT),
      new Promise<ProcessResult>(() => undefined),
    );
    part.setMail(
      resultMail('w', 'm', RESULT_TEXT, [receiptOf('delivered', 5)]),
    );
    await part.emit('mailbox.receipt', receiptOf('delivered', 5));
    await settleRuns();

    part.rows.delete('w');
    await part.emit('sessions.closed', { sessionId: 'w' });
    await settleRuns();

    const { wants } = await savedCards(part);
    expect(wants).toMatchObject({ rows: {} });
    expect(
      part.sentData.filter(
        ([, data]) =>
          (data as { kind: string } | null)?.kind === 'cards-stopped',
      ),
    ).toEqual([]);
  });

  it.each<{
    given: string;
    workers?: Record<string, string>;
    links?: Record<string, string[]>;
    docs?: Record<string, unknown>[];
    other?: Record<string, unknown>[];
    hangs?: 'mail' | 'ledger';
    closes?: string[];
    // Each closing row's title, set after its old one was last asked for; unchanged by default.
    retitled?: string;
    unlinks: unknown[][];
    stopped: [string, unknown][];
    lines?: string[];
  }>([
    {
      given: 'a worker at Make with a plan and a last message',
      unlinks: [unlinkArgs('I1', 'w', STOPPED_AT_MAKE)],
      stopped: [['m', cardsStopped('Fix login', [CARD], STOPPED_AT_MAKE)]],
    },
    {
      given: 'two cards of different managers',
      links: { w: [CARD, 'other/I1'] },
      other: [CARD_OF_W],
      unlinks: [
        unlinkArgs('I1', 'w', STOPPED_AT_MAKE),
        [
          'unlink',
          'other',
          'I1',
          '--row',
          'w',
          `--stopped=${STOPPED_AT_MAKE}`,
          ...writeTail(0),
        ],
      ],
      stopped: [
        ['m', cardsStopped('Fix login', [CARD], STOPPED_AT_MAKE)],
        ['p', cardsStopped('Fix login', ['other/I1'], STOPPED_AT_MAKE)],
      ],
    },
    {
      given: 'a card a second open row holds',
      workers: { w: 'm', n: 'm' },
      links: { w: [CARD], n: [CARD] },
      docs: [CARD_OF_W_AND_N],
      unlinks: [unlinkArgs('I1', 'w', STOPPED_AT_MAKE)],
      stopped: [],
    },
    {
      given: 'both rows of one card closing together',
      workers: { w: 'm', n: 'm' },
      links: { w: [CARD], n: [CARD] },
      docs: [CARD_OF_W_AND_N],
      closes: ['w', 'n'],
      unlinks: [
        unlinkArgs('I1', 'w', STOPPED_AT_MAKE),
        unlinkArgs('I1', 'n', 'closed'),
      ],
      stopped: [['m', cardsStopped('New work', [CARD], 'closed')]],
    },
    {
      given: 'a session the user started, by its title',
      links: { n: [CARD] },
      docs: [{ ...ledgerItem('I1', 'in progress'), rows: ['n'] }],
      closes: ['n'],
      unlinks: [unlinkArgs('I1', 'n', 'closed')],
      stopped: [['m', cardsStopped('New work', [CARD], 'closed')]],
    },
    {
      // Breaks if a close names the row by the title it had when last asked for, not the one it last had.
      given: 'a row retitled since its title was asked for, by its new title',
      links: { n: [CARD] },
      docs: [{ ...ledgerItem('I1', 'in progress'), rows: ['n'] }],
      closes: ['n'],
      retitled: 'Renamed',
      unlinks: [unlinkArgs('I1', 'n', 'closed')],
      stopped: [['m', cardsStopped('Renamed', [CARD], 'closed')]],
    },
    {
      given: 'a card its result closed',
      docs: [{ ...ledgerItem('I1', 'done'), rows: ['w'] }],
      unlinks: [unlinkArgs('I1', 'w', STOPPED_AT_MAKE)],
      stopped: [],
    },
    {
      given: 'a card not in progress',
      docs: [{ ...ledgerItem('I1', 'routed'), rows: ['w'] }],
      unlinks: [unlinkArgs('I1', 'w', STOPPED_AT_MAKE)],
      stopped: [],
    },
    {
      given: 'an ask card',
      docs: [{ ...CARD_OF_W, ask: { kind: 'do', target: 'Sign in' } }],
      unlinks: [unlinkArgs('I1', 'w', STOPPED_AT_MAKE)],
      stopped: [],
    },
    {
      given: 'a mailbox read that never settles',
      hangs: 'mail',
      unlinks: [
        unlinkArgs('I1', 'w', 'closed at Make; plan /p/w/docs/plan-login'),
      ],
      stopped: [
        [
          'm',
          cardsStopped(
            'Fix login',
            [CARD],
            'closed at Make; plan /p/w/docs/plan-login',
          ),
        ],
      ],
      lines: ['close of Fix login: last message not read: timed out'],
    },
    {
      given: 'a ledger read that never settles',
      hangs: 'ledger',
      unlinks: [unlinkArgs('I1', 'w', STOPPED_AT_MAKE)],
      stopped: [['m', cardsStopped('Fix login', [CARD], STOPPED_AT_MAKE)]],
      lines: ['close of Fix login: cards of Docs not read: timed out'],
    },
  ])('closedRow_UnlinksAndTellsManagers: $given', async (row) => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager', p: 'manager' },
      file: JSON.stringify({
        ...TWO_MANAGERS,
        workers: row.workers ?? TWO_MANAGERS.workers,
        wants: wantsWith(row.links ?? { w: [CARD] }),
      }),
      neverReadsMailOf: row.hangs === 'mail' ? 'w' : undefined,
    });
    part.state.publish(workflowDeclaredSlot).set('p:large', LARGE_WORKFLOW);
    const flows = part.state.publish(workflowFlowsSlot);
    flows.set('w', MAKING_FLOW);
    part.setMail([
      ...resultMail('w', 'm', 'Started the login', []),
      ...resultMail('w', 'm', 'Half the login works\nThe rest waits', []),
      ...resultMail('w', 'n', 'A note to a peer', []),
      ...resultMail('m', 'w', 'Go on', []),
    ]);
    await scriptLedgers(part, [
      {
        ledger: 'docs',
        managerSession: 'Docs',
        items: row.docs ?? [CARD_OF_W],
      },
      { ledger: 'other', managerSession: 'Plain', items: row.other ?? [] },
    ]);
    await settleRuns();
    for (const args of row.unlinks) {
      scriptWrite(part, args as string[], 'written');
    }
    if (row.hangs === 'ledger') {
      part.harness.processes.script(
        'intake',
        ['show', 'docs', '--json'],
        new Promise<ProcessResult>(() => undefined),
      );
    }

    for (const rowId of row.closes ?? ['w']) {
      if (row.retitled !== undefined) {
        // Refusing a row that is no manager names it, which keeps the title it has now.
        await expect(part.call('moveOn', rowId)).rejects.toThrow(
          'is not a manager',
        );
        part.rows.set(rowId, sessionRow(rowId, row.retitled));
      }
      part.rows.delete(rowId);
      part.harness.emit('sessions.closed', { sessionId: rowId });
      part.harness.emit('chat.sessionClosed', closedEvent(rowId));
    }
    flows.delete('w');
    await settleRuns();
    part.harness.advance(5_000);
    await settleRuns();
    await part.emit('sessions.ended', { sessionId: 'w' });
    await settleRuns();

    expect({
      unlinks: part.intakeWrites().filter(([command]) => command === 'unlink'),
      stopped: part.sentData.filter(
        ([, data]) =>
          (data as { kind: string } | null)?.kind === 'cards-stopped',
      ),
      lines: part.lines().filter((line) => line.startsWith('close of ')),
    }).toEqual({
      unlinks: row.unlinks,
      stopped: row.stopped,
      lines: row.lines ?? [],
    });
  });

  it.each<{ given: string; isKnownAtStart: boolean }>([
    { given: 'known at the start', isKnownAtStart: true },
    { given: 'set while the row is open', isKnownAtStart: false },
  ])('closedRow_KeepsCardsByHarnessSession: $given', async (row) => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify({ ...LINKED, wants: wantsWith({ w: [CARD] }) }),
      hostSessionIds: row.isKnownAtStart ? { w: 'host-w' } : {},
    });
    await scriptDocsLedger(part, [CARD_OF_W]);
    await settleRuns();
    if (!row.isKnownAtStart) {
      part.rows.set('w', {
        ...sessionRow('w', 'Fix login'),
        hostSessionId: 'host-w',
      });
    }

    part.rows.delete('w');
    await part.emit('sessions.closed', { sessionId: 'w' });
    await settleRuns();

    const { wants } = await savedCards(part);
    expect(wants).toMatchObject({ rows: {}, kept: { 'host-w': [CARD] } });
  });

  it.each<{
    given: string;
    app: Pick<
      PartOptions,
      'installedVersion' | 'devVersion' | 'drive' | 'environment'
    >;
    closes: unknown[][];
  }>([
    {
      given: 'an installed app at the asked version',
      app: { installedVersion: '1.130.0' },
      closes: [closeArgs('I9', 'Auri 1.130.0 is running')],
    },
    {
      given: 'an installed app below the asked version',
      app: { installedVersion: '1.129.0' },
      closes: [],
    },
    {
      given: 'a dev app at the asked version',
      app: { devVersion: '1.130.0' },
      closes: [],
    },
    {
      given: 'an installed app in a drive run on the real intake',
      app: {
        installedVersion: '1.130.0',
        drive: true,
        environment: {
          MANAGERS_DRIVE_REAL_INTAKE: '1',
          DECISION_DOMAINS_ROOT: '/real-domains',
        },
      },
      closes: [],
    },
  ])('installAsks_CloseOncePerRun: $given', async (row) => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify(LINKED),
      ...row.app,
    });
    scriptWrite(part, closeArgs('I9', 'Auri 1.130.0 is running'), 'written');
    const items = [
      {
        ...ledgerItem('I9', 'routed'),
        ask: { kind: 'install', target: 'Auri 1.130.0' },
      },
    ];

    await scriptDocsLedger(part, items);
    await settleRuns();
    await reshowDocs(part, items);
    await reshowDocs(part, items);

    expect(
      part.intakeWrites().filter(([command]) => command === 'close'),
    ).toEqual(row.closes);
  });

  // Breaks if the hand-off unlinks the plan row before the build row has its cards, unlinks a card the build did not
  // get, or gives an unmanaged build a manager.
  it.each<{
    given: string;
    planRow: string;
    writes: unknown[][];
    workers: Record<string, string>;
  }>([
    {
      given: 'a managed plan session on two cards',
      planRow: 'w',
      writes: [
        linkArgs('I1', 'n'),
        linkArgs('I2', 'n'),
        startArgs('I1'),
        startArgs('I2'),
        unlinkArgs('I1', 'w'),
        unlinkArgs('I2', 'w'),
      ],
      workers: { w: 'm', n: 'm' },
    },
    {
      given: 'an unmanaged plan session on two cards',
      planRow: 'p',
      writes: [
        linkArgs('I1', 'n'),
        linkArgs('I2', 'n'),
        startArgs('I1'),
        startArgs('I2'),
        unlinkArgs('I1', 'p'),
        unlinkArgs('I2', 'p'),
      ],
      workers: { w: 'm' },
    },
  ])('launchLink_HandsTheCardsOver: $given', async (row) => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify({
        ...LINKED,
        wants: wantsWith({ [row.planRow]: [CARD, 'docs/I2'] }),
      }),
    });
    await scriptDocsLedger(part, [
      { ...ledgerItem('I1', 'in progress'), rows: [row.planRow] },
      { ...ledgerItem('I2', 'in progress'), rows: [row.planRow] },
    ]);
    await settleRuns();

    part.launchLinkOf(row.planRow)?.launched('n');
    await settleRuns();

    expect(part.intakeWrites()).toEqual(row.writes);
    const saved = savedState(await part.fileAfterStop()) as ManagersState;
    expect(saved.workers).toEqual(row.workers);
  });

  it('launchLink_KeepsACardLinkedAfterThePress', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify({ ...LINKED, wants: wantsWith({ w: [CARD] }) }),
    });
    await scriptDocsLedger(part, [CARD_OF_W, ledgerItem('I2', 'captured')]);
    await settleRuns();

    const link = part.launchLinkOf('w');
    await part.emit(
      'chat.sessionOpened',
      openedEvent('w', { startedBy: 'm', cards: ['docs/I2'] }),
    );
    link?.launched('n');
    await settleRuns();

    const { wants } = await savedCards(part);
    expect(wants).toMatchObject({ rows: { w: ['docs/I2'], n: [CARD] } });
  });

  it('launchLink_ReviewHeldPlanSession_CardStopsWaiting', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify({ ...LINKED, wants: wantsWith({ w: [CARD] }) }),
    });
    await scriptDocsLedger(part, [CARD_OF_W]);
    await settleRuns();
    part.state.publish(workflowFlowsSlot).set('w', heldStageFlow('w'));
    await settleRuns();
    await reshowDocs(part, [
      { ...CARD_OF_W, waits: [{ kind: 'review', text: null }] },
    ]);
    await settleRuns();

    part.launchLinkOf('w')?.launched('n');
    await settleRuns();

    expect(
      part
        .intakeWrites()
        .filter(
          (args) => args.includes('--waits') || args.includes('--clear-waits'),
        ),
    ).toEqual([waitsArgs('I1', 'review'), clearArgs('I1', 'review')]);
  });

  it('resume_LinksTheOpenKeptCardsOnce', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify({
        ...LINKED,
        wants: wantsWith({ w: [CARD, 'docs/I2'] }),
      }),
      hostSessionIds: { w: 'host-w' },
    });
    const second = { ...ledgerItem('I2', 'in progress'), rows: ['w'] };
    await scriptDocsLedger(part, [CARD_OF_W, second]);
    await settleRuns();
    part.rows.delete('w');
    await part.emit('sessions.closed', { sessionId: 'w' });
    await settleRuns();
    await reshowDocs(part, [CARD_OF_W, ledgerItem('I2', 'done')]);
    const before = part.intakeWrites().length;
    const resumed = (rowId: string) => ({
      ...openedEvent(rowId, {}),
      origin: 'resumed',
      hostSessionId: 'host-w',
    });

    await part.emit('chat.sessionOpened', resumed('n'));
    await settleRuns();
    await part.emit('chat.sessionOpened', resumed('p'));
    await settleRuns();

    const { wants } = await savedCards(part);
    expect(wants).toMatchObject({ rows: { n: [CARD] }, kept: {} });
    expect(wants).not.toHaveProperty('rows.p');
    expect(part.intakeWrites().slice(before)).toContainEqual(
      linkArgs('I1', 'n'),
    );
    expect(part.intakeWrites().slice(before)).not.toContainEqual(
      startArgs('I1'),
    );
  });

  it.each<{
    given: string;
    closesFirst: boolean;
    saved: Record<string, unknown>;
  }>([
    {
      given: 'the row stays open',
      closesFirst: false,
      saved: { rows: { n: [CARD] }, kept: {} },
    },
    {
      given: 'the row closes first',
      closesFirst: true,
      saved: { rows: {}, kept: { 'host-w': [CARD] } },
    },
  ])('resume_BeforeTheFirstList: $given', async (row) => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify({
        ...LINKED,
        wants: { ...wantsWith({}), kept: { 'host-w': [CARD] } },
      }),
    });
    await settleRuns();

    await part.emit('chat.sessionOpened', {
      ...openedEvent('n', {}),
      origin: 'resumed',
      hostSessionId: 'host-w',
    });
    if (row.closesFirst) {
      part.rows.delete('n');
      await part.emit('sessions.closed', { sessionId: 'n' });
    }
    await settleRuns();
    await scriptDocsLedger(part, [ledgerItem('I1', 'in progress')]);
    await settleRuns();

    const { wants } = await savedCards(part);
    expect(wants).toMatchObject(row.saved);
  });

  // Breaks if a start keeps a linked card's `answer` or `review` waits that no form or held review is behind, or clears
  // one whose worker's form is still with the user, another worker on the card included.
  it.each<{
    given: string;
    // Whether `w`'s form is with the user.
    isFormOpen: boolean;
    // `n` is a worker of `m` too, linked to `CARD` with no form open.
    secondWorker?: true;
    // The saved waits wants, by card and source.
    savedWaits?: Record<string, unknown>;
    waits: { kind: string; text: string | null }[];
    writes: unknown[][];
  }>([
    {
      given: 'no form behind the waits',
      isFormOpen: false,
      waits: [{ kind: 'answer', text: 'Pick a name' }],
      writes: [clearArgs('I1', 'answer')],
    },
    {
      given: "the worker's form with the user",
      isFormOpen: true,
      waits: [{ kind: 'answer', text: 'Pick a name' }],
      writes: [waitsArgs('I1', 'answer')],
    },
    {
      given: 'a saved review want with no review held',
      isFormOpen: false,
      savedWaits: { [CARD]: { stage: { kind: 'review', text: null } } },
      waits: [{ kind: 'review', text: null }],
      writes: [clearArgs('I1', 'review')],
    },
    {
      given: "two workers on one card, the first's form with the user",
      isFormOpen: true,
      secondWorker: true,
      waits: [{ kind: 'answer', text: 'Pick a name' }],
      writes: [waitsArgs('I1', 'answer')],
    },
  ])('boardWiring_StartReconcilesFormWaits: $given', async (row) => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify({
        ...LINKED,
        workers: row.secondWorker ? { w: 'm', n: 'm' } : LINKED.workers,
        wants: wantsWith(
          { w: [CARD], ...(row.secondWorker ? { n: [CARD] } : {}) },
          row.savedWaits,
        ),
      }),
    });
    if (row.isFormOpen) {
      part.openForms.add('w');
    }

    await scriptDocsLedger(part, [ledgerItem('I1', 'in progress', row.waits)]);
    await settleRuns();

    expect(
      part
        .intakeWrites()
        .filter(
          (args) => args.includes('--waits') || args.includes('--clear-waits'),
        ),
    ).toEqual(row.writes);
  });

  it.each<{
    given: string;
    act(part: Part): Promise<unknown>;
    writes: unknown[][];
  }>([
    {
      given: 'a session the user started',
      act: (part) => reportLogin(part, 'n'),
      writes: [linkArgs('I1', 'n'), startArgs('I1')],
    },
    {
      given: 'a manager',
      act: (part) => reportLogin(part, 'm'),
      writes: [],
    },
    {
      given: 'a replayed fold',
      act: (part) =>
        part.foldPlan(
          'n',
          { type: 'planReported', planDir: PLAN_LOGIN },
          'replay',
        ),
      writes: [],
    },
    {
      given: 'a session closing before the match ends',
      act: async (part) => {
        const report = reportLogin(part, 'n');
        part.rows.delete('n');
        await part.emit('sessions.closed', { sessionId: 'n' });
        await report;
      },
      writes: [],
    },
    {
      given: 'a folder deleted, then back, as the plan watch reads it',
      act: async (part) => {
        const card = { ...ledgerItem('I1', 'in progress'), rows: ['n'] };
        await reportLogin(part, 'n');
        await reshowDocs(part, [{ ...card, plan: PLAN_LOGIN }]);
        await part.foldPlan('n', { type: 'planGone' }, 'observed');
        await reshowDocs(part, [{ ...card, plan: null }]);
        await part.foldPlan(
          'n',
          { type: 'planChanged', progress: {} as PlanProgress },
          'observed',
        );
      },
      writes: [
        linkArgs('I1', 'n'),
        startArgs('I1'),
        planArgs('I1', null),
        planArgs('I1', PLAN_LOGIN),
      ],
    },
  ])('planSignal_LinksByFolder: $given', async (row) => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify(LINKED),
    });
    await part.harness.files.write(`${PLAN_LOGIN}/plan.md`, '');
    for (const args of [
      linkArgs('I1', 'n'),
      startArgs('I1'),
      planArgs('I1', null),
      planArgs('I1', PLAN_LOGIN),
    ]) {
      scriptWrite(part, args, 'written');
    }
    await scriptDocsLedger(part, [
      { ...ledgerItem('I1', 'routed'), plan: PLAN_LOGIN },
    ]);
    await settleRuns();
    const writesBefore = part.intakeWrites().length;

    await row.act(part);
    await settleRuns();

    expect(part.intakeWrites().slice(writesBefore)).toEqual(row.writes);
  });

  it('planSignal_BeforeTheFirstList_LinksOnceListed', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify(LINKED),
    });
    await part.harness.files.write(`${PLAN_LOGIN}/plan.md`, '');
    for (const args of [linkArgs('I1', 'n'), startArgs('I1')]) {
      scriptWrite(part, args, 'written');
    }

    await reportLogin(part, 'n');
    await scriptDocsLedger(part, [
      { ...ledgerItem('I1', 'routed'), plan: PLAN_LOGIN },
    ]);
    await settleRuns();

    expect(part.intakeWrites()).toEqual([linkArgs('I1', 'n'), startArgs('I1')]);
  });

  it.each<{
    given: string;
    rowId: string;
    isOpenAtStart?: true;
    end(part: Part): Promise<unknown>;
    waits: unknown[][];
  }>([
    {
      given: 'a session the user started, its form answered',
      rowId: 'n',
      end: async (part) => {
        part.openForms.delete('n');
        await part.emit('chat.agentEvent', toolFinished('n'));
      },
      waits: [waitsArgs('I1', 'answer'), clearArgs('I1', 'answer')],
    },
    {
      given: 'a session the user started, its form open at the start',
      rowId: 'n',
      isOpenAtStart: true,
      end: async () => undefined,
      waits: [waitsArgs('I1', 'answer')],
    },
    {
      given: 'a session tagged manager with its form open',
      rowId: 'n',
      end: (part) => Promise.resolve(part.call('toggleManager', 'n')),
      waits: [waitsArgs('I1', 'answer'), clearArgs('I1', 'answer')],
    },
    {
      given: 'a closed session heard again before its cards are unlinked',
      rowId: 'n',
      end: async (part) => {
        part.harness.processes.script(
          'intake',
          ['show', 'docs', '--json'],
          new Promise<ProcessResult>(() => undefined),
        );
        await part.emit('sessions.closed', { sessionId: 'n' });
        await settleRuns();
        await part.emit('chat.agentEvent', toolFinished('n'));
      },
      waits: [waitsArgs('I1', 'answer'), clearArgs('I1', 'answer')],
    },
    {
      given: 'a manager',
      rowId: 'm',
      end: async () => undefined,
      waits: [],
    },
  ])('formWaits_FollowALinkedSession: $given', async (row) => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify({
        ...LINKED,
        wants: wantsWith({ [row.rowId]: [CARD] }),
      }),
    });
    for (const args of [waitsArgs('I1', 'answer'), clearArgs('I1', 'answer')]) {
      scriptWrite(part, args, 'written');
    }
    if (row.isOpenAtStart === true) {
      part.openForms.add(row.rowId);
    }
    const shownWaits =
      row.isOpenAtStart === true
        ? [{ kind: 'answer', text: 'Pick a name' }]
        : [];
    await scriptDocsLedger(part, [
      { ...ledgerItem('I1', 'in progress', shownWaits), rows: [row.rowId] },
    ]);
    await settleRuns();

    if (row.isOpenAtStart !== true) {
      part.openForms.add(row.rowId);
      await part.emit('chat.agentEvent', toolFinished(row.rowId));
      await settleRuns();
    }
    await row.end(part);
    await settleRuns();

    expect(
      part
        .intakeWrites()
        .filter(
          (args) => args.includes('--waits') || args.includes('--clear-waits'),
        ),
    ).toEqual(row.waits);
  });

  // Breaks if the writer stops before the reset list or the watch, which may still hand it a write.
  it('dispose_StopsTheWriterLast', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify(LINKED),
    });
    await scriptDocsLedger(part, []);
    disposals.splice(0);

    await part.harness.stop();

    expect(disposals).toEqual([
      'resetList',
      'initiativesWatch',
      'cardSync',
      'writer',
    ]);
  });

  // Breaks if a stop kills the run that captures a message the user just typed, which loses it.
  it('dispose_WaitsForACaptureInFlight', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify(LINKED),
    });
    await scriptDocsLedger(part, []);
    const { processes } = part.harness;
    const run = processes.run.bind(processes);
    const captured = deferred<ProcessResult>();
    const signals: (AbortSignal | undefined)[] = [];
    processes.run = (command, args, options) => {
      if (command === 'intake' && args[0] === 'capture') {
        signals.push(options?.signal);
        return captured.promise;
      }
      return run(command, args, options);
    };
    await part.emit('chat.typedSent', {
      sessionId: 'm',
      text: 'Ship the docs',
      images: 0,
    });
    disposals.splice(0);

    const stopped = part.harness.stop();
    await settleRuns();
    const during = {
      aborted: signals.map((signal) => signal?.aborted),
      writerStopped: disposals.includes('writer'),
    };
    captured.resolve(FAILED_RUN);
    await stopped;

    expect({
      during,
      writerStopped: disposals.includes('writer'),
    }).toEqual({
      during: { aborted: [false], writerStopped: false },
      writerStopped: true,
    });
  });

  // Breaks if the watch's first list runs before the managers file loaded or chat's restore settled, so a renumber it
  // reads reaches no restored card link.
  it.each<{ given: string; first: 'load' | 'restore' }>([
    { given: 'the restore settling first', first: 'restore' },
    { given: 'the load settling first', first: 'load' },
  ])('watch_WaitsForTheLoadAndRestore: $given', async (row) => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify({
        ...LINKED,
        wants: wantsWith({ w: ['docs/I29'] }),
        renamedSeq: { docs: 4 },
      }),
      holdsRead: true,
    });
    scriptRenamedDocs(part);
    const settle = {
      load: () => part.heldRead.resolve(),
      restore: () => part.restored.resolve(),
    };
    const lists = () =>
      part.harness.processes.runs.filter(
        ({ command, args }) => command === 'intake' && args[0] === 'ledgers',
      ).length;

    settle[row.first]();
    await settleRuns();
    const listsWithOneSettled = lists();
    settle[row.first === 'load' ? 'restore' : 'load']();
    await settleRuns();

    expect({
      listsWithOneSettled,
      wants: (await savedCards(part)).wants,
    }).toEqual({
      listsWithOneSettled: 0,
      wants: wantsWith({ w: ['docs/I31'] }),
    });
  });

  // Breaks if a drive run without both switches reads the user's ledgers, one with both reads the stand-in, or the
  // self-test reads the real `intake`.
  it.each<{
    given: string;
    environment: Record<string, string>;
    selfTest?: boolean;
    command: string;
    lines: string[];
  }>([
    {
      given: 'a drive run with both switches',
      environment: {
        MANAGERS_DRIVE_REAL_INTAKE: '1',
        DECISION_DOMAINS_ROOT: '/real-domains',
      },
      command: 'intake',
      lines: ['drive: real intake on /real-domains'],
    },
    {
      given: 'a drive run with only the domains root',
      environment: { DECISION_DOMAINS_ROOT: '/real-domains' },
      command: 'python3',
      lines: [],
    },
    {
      given: 'a drive run with only the real-intake switch',
      environment: { MANAGERS_DRIVE_REAL_INTAKE: '1' },
      command: 'python3',
      lines: [],
    },
    {
      given: 'the self-test with both switches',
      environment: {
        MANAGERS_DRIVE_REAL_INTAKE: '1',
        DECISION_DOMAINS_ROOT: '/real-domains',
      },
      selfTest: true,
      command: 'python3',
      lines: [],
    },
  ])('driveRealIntake: $given', async (row) => {
    const part = await startPart({
      drive: true,
      environment: row.environment,
      selfTest: row.selfTest,
    });

    part.restored.resolve();
    await settleRuns();

    const firstList = part.harness.processes.runs.find(({ args }) =>
      args.includes('ledgers'),
    );
    expect({
      command: firstList?.command,
      lines: part.lines().filter((line) => line.startsWith('drive: ')),
    }).toEqual({ command: row.command, lines: row.lines });
  });

  // Breaks if a renumber does not reach the saved card wants and seq, or one already applied is applied again to a
  // later link of the old id, on a second show or a start over the saved file.
  it('renamedIds_ReachTheCardWants', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify({
        ...LINKED,
        wants: wantsWith({ w: ['docs/I29'] }),
        renamedSeq: { docs: 4 },
      }),
    });
    scriptRenamedDocs(part);
    part.restored.resolve();
    await settleRuns();
    const renamed = await savedCards(part);

    await part.emit(
      'chat.sessionOpened',
      openedEvent('n', { startedBy: 'm', cards: ['docs/I29'] }),
    );
    await part.harness.files.write('/domains/docs/domain.json', '{}\n');
    await settleRuns();
    const reshown = await savedCards(part);
    await part.harness.restart();
    await settleRuns();

    const both = {
      wants: wantsWith({ w: ['docs/I31'], n: ['docs/I29'] }),
      renamedSeq: { docs: 5 },
    };
    expect({ renamed, reshown, restarted: await savedCards(part) }).toEqual({
      renamed: {
        wants: wantsWith({ w: ['docs/I31'] }),
        renamedSeq: { docs: 5 },
      },
      reshown: both,
      restarted: both,
    });
  });

  // Breaks if the route gate judges a stop on the last published snapshot rather than a read taken after the stop.
  it.each<{
    given: string;
    state: Initiative['state'];
    remind: boolean;
  }>([
    {
      given: 'a capture routed since the last read',
      state: 'routed',
      remind: false,
    },
    { given: 'a capture still captured', state: 'captured', remind: true },
  ])('routeGate_ReadsFresh: $given', async (row) => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify(LINKED),
    });
    await scriptDocsLedger(part, [ledgerItem('I5', 'captured')]);
    part.harness.processes.script(
      'intake',
      ['show', 'docs', '--json'],
      exitedZero(
        JSON.stringify({
          version: 3,
          ledger: 'docs',
          manager_session: 'Docs',
          items: [ledgerItem('I5', row.state)],
        }),
      ),
    );

    const answer = (await part.askHook(ROUTE_GATE_HOOK, 'm', {
      mode: 'stop',
    })) as { remind: boolean };

    expect(answer.remind).toBe(row.remind);
  });

  // Breaks if the route gate's fresh read takes no ledger link of a live worker, or takes one of a closed worker row.
  it.each<{
    given: string;
    isWorkerClosed: boolean;
    rows: Record<string, readonly string[]>;
  }>([
    {
      given: 'a live worker shown on an open card',
      isWorkerClosed: false,
      rows: { w: ['docs/I2'] },
    },
    {
      given: 'a closed worker row shown on an open card',
      isWorkerClosed: true,
      rows: {},
    },
  ])('boardWiring_RouteGateTakesLedgerLinks: $given', async (row) => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify({ ...LINKED, wants: wantsWith({}) }),
    });
    await scriptDocsLedger(part, []);
    if (row.isWorkerClosed) {
      part.rows.delete('w');
      await part.emit('sessions.closed', { sessionId: 'w' });
    }
    part.harness.processes.script(
      'intake',
      ['show', 'docs', '--json'],
      exitedZero(
        JSON.stringify({
          version: 3,
          ledger: 'docs',
          manager_session: 'Docs',
          items: [HAND_LINKED_I2],
        }),
      ),
    );

    await part.askHook(ROUTE_GATE_HOOK, 'm', { mode: 'stop' });
    await settleRuns();

    expect((await savedCards(part)).wants).toEqual(wantsWith(row.rows));
  });

  // Breaks if the reset list starts before the watch's snapshot is listed and shown, so a reset missed while the app
  // was closed is saved as handled with no cards to send, never starts once it is listed, or reads a running demo's
  // state in place of the real cards.
  it.each<{ given: string; demo?: true }>([
    { given: 'the real state' },
    { given: 'a demo running at the reset', demo: true },
  ])('resetList_StartsAfterLoad: $given', async (row) => {
    const resets = { work: { session: { ahead: 5_000, sent: null } } };
    const part = await startPart({
      rows: row.demo === true ? [...ROWS, ...DEMO_ROWS] : ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify({ ...LINKED, resets }),
    });
    part.chatSessions.set('m', {
      ...RESTING,
      profile: 'work',
    } as ChatSessionInfo);
    part.harness.advance(10_000);
    const resetMails = () =>
      part
        .mailed()
        .filter(([, kind]) => kind === 'reset-list')
        .map(([to]) => to);
    const savedResets = async () =>
      (
        JSON.parse(
          (await readIfPresent(part.harness.files, MANAGERS_PATH)) ?? '{}',
        ) as { resets?: unknown }
      ).resets;

    part.restored.resolve();
    await settleRuns();
    const beforeListed = { mails: resetMails(), resets: await savedResets() };
    if (row.demo === true) {
      await part.enterDemo();
    }
    await scriptDocsLedger(part, [
      { ...ledgerItem('I7', 'parked'), until: 'reset' },
    ]);
    await settleRuns();

    expect({
      beforeListed,
      afterListed: { mails: resetMails(), resets: await savedResets() },
    }).toEqual({
      beforeListed: { mails: [], resets },
      afterListed: {
        mails: ['m'],
        resets: { work: { session: { ahead: 5_000, sent: 5_000 } } },
      },
    });
  });

  // Breaks if the reset list sends the cards of the last published read rather than of a read taken at the reset.
  it('resetList_ReadsTheCardsFresh', async () => {
    const resets = { work: { session: { ahead: 100_000, sent: null } } };
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify({ ...LINKED, resets }),
    });
    part.chatSessions.set('m', {
      ...RESTING,
      profile: 'work',
    } as ChatSessionInfo);
    await scriptDocsLedger(part, [ledgerItem('I7', 'in progress')]);
    await settleRuns();
    part.harness.processes.script(
      'intake',
      ['show', 'docs', '--json'],
      exitedZero(
        JSON.stringify({
          version: 3,
          ledger: 'docs',
          manager_session: 'Docs',
          items: [
            ledgerItem('I7', 'in progress'),
            { ...ledgerItem('I8', 'parked'), until: 'reset' },
          ],
        }),
      ),
    );

    part.harness.advance(40_000);
    await settleRuns();

    expect(
      part.sentData.flatMap(([to, data]) => {
        const sent = data as { kind?: string; cards?: unknown } | null;
        return sent?.kind === 'reset-list' ? [[to, sent.cards]] : [];
      }),
    ).toEqual([['m', ['docs/I8']]]);
  });

  // Breaks if a card write is sent before the first list, a saved card link the first read lacks is not sent again, or a
  // link of a row gone since the last run is kept rather than unlinked.
  it('cardWants_RestoredAndPrunedAtStart', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager' },
      file: JSON.stringify({
        ...LINKED,
        wants: wantsWith({ w: [CARD], gone: ['docs/I2'] }),
      }),
    });
    const unlinkGone = unlinkArgs(
      'I2',
      'gone',
      'its session was gone when the app started',
    );
    for (const args of [linkArgs('I1', 'w'), unlinkGone]) {
      scriptWrite(part, args, 'written');
    }
    part.restored.resolve();
    await settleRuns();
    const beforeList = part.intakeWrites();

    await scriptDocsLedger(part, [
      ledgerItem('I1', 'in progress'),
      { ...ledgerItem('I2', 'in progress'), rows: ['gone'] },
    ]);
    await settleRuns();

    expect({
      beforeList,
      writes: part.intakeWrites(),
      wants: (await savedCards(part)).wants,
    }).toEqual({
      beforeList: [],
      writes: [linkArgs('I1', 'w'), unlinkGone],
      wants: wantsWith({ w: [CARD] }),
    });
  });

  // Breaks if a real manager's foreground Agent call is not moved to the background, or a worker's, a demo manager's,
  // an unlinked session's or another request's is; if a real manager's `git push` or edit in a repo outside its domain
  // is not refused, or a worker's or a demo manager's push is; or if the manager's domain folder does not reach the
  // guard from the listed ledgers, so an edit in it is refused.
  const GIT_PUSH = { mode: 'bash', command: 'git push', cwd: '/x' };
  it.each<{
    given: string;
    sessionId: string;
    request: Record<string, unknown>;
    gitFolders?: string[];
    reply: Record<string, unknown>;
  }>([
    {
      given: 'a real manager',
      sessionId: 'm',
      request: { mode: 'agent' },
      reply: { background: true },
    },
    {
      given: 'its worker',
      sessionId: 'w',
      request: { mode: 'agent' },
      reply: { background: false },
    },
    {
      given: 'a demo manager',
      sessionId: 'd1',
      request: { mode: 'agent' },
      reply: { background: false },
    },
    {
      given: 'an unlinked session',
      sessionId: 'n',
      request: { mode: 'agent' },
      reply: { background: false },
    },
    {
      given: 'another request',
      sessionId: 'm',
      request: { mode: 'stop' },
      reply: { background: false },
    },
    {
      given: "a real manager's git push",
      sessionId: 'm',
      request: GIT_PUSH,
      reply: { refuse: expect.any(String) },
    },
    {
      given: "its worker's git push",
      sessionId: 'w',
      request: GIT_PUSH,
      reply: {},
    },
    {
      given: "a demo manager's git push",
      sessionId: 'd1',
      request: GIT_PUSH,
      reply: {},
    },
    {
      given: "a real manager's edit in its domain folder",
      sessionId: 'm',
      request: { mode: 'write', path: '/domains/docs/README.md' },
      gitFolders: ['/.git'],
      reply: {},
    },
    {
      given: "a real manager's edit in a repo",
      sessionId: 'm',
      request: { mode: 'write', path: '/repo/a.ts' },
      gitFolders: ['/repo/.git'],
      reply: { refuse: expect.any(String) },
    },
  ])('agentGuard_GuardsOnlyManagers: $given', async (row) => {
    const part = await startPart({ rows: ROWS, file: JSON.stringify(LINKED) });
    await flush();
    await part.enterDemo();
    await scriptTree(part, [
      { ledger: 'docs', managerSession: 'Docs', parent: null },
    ]);
    for (const folder of row.gitFolders ?? []) {
      await part.harness.files.makeFolder(folder);
    }

    const reply = await part.askHook(
      AGENT_GUARD_HOOK,
      row.sessionId,
      row.request,
    );

    expect(reply).toEqual(row.reply);
  });

  // Breaks if a real manager's edit in a repo is refused while the first ledger scan still runs, or passes once a first
  // scan failed and named no domain folder.
  it.each<{
    given: string;
    firstScanRuns: boolean;
    reply: Record<string, unknown>;
  }>([
    { given: 'the first scan still running', firstScanRuns: true, reply: {} },
    {
      given: 'a failed first scan',
      firstScanRuns: false,
      reply: { refuse: expect.any(String) },
    },
  ])('agentGuard_OpensOnlyBeforeTheFirstScan: $given', async (row) => {
    const part = await startPart({ rows: ROWS, file: JSON.stringify(LINKED) });
    part.restored.resolve();
    if (row.firstScanRuns) {
      part.harness.processes.script(
        'intake',
        ['ledgers', '--json'],
        deferred<ProcessResult>().promise,
      );
      await part.harness.restart();
    }
    await flush();
    await part.harness.files.makeFolder('/repo/.git');

    const reply = await part.askHook(AGENT_GUARD_HOOK, 'm', {
      mode: 'write',
      path: '/repo/a.ts',
    });

    expect(reply).toEqual(row.reply);
  });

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

    expect(part.holds()).toEqual(row.holds);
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

    expect({ result, releases: part.releases() }).toEqual({
      result: row.resolves,
      releases: row.releases,
    });
  });

  // Breaks if `/restart-all` restarts a closed manager or a worker, misses an open manager, or tells the caller nothing
  // of the restarts or of one that failed.
  it.each<{
    given: string;
    managers: string[];
    restarts: string[];
    notices: string[][];
  }>([
    {
      given: 'two open managers and a closed one, one restart failing',
      managers: ['m', 'p', 'gone'],
      restarts: ['m', 'p'],
      notices: [
        ['w', 'Restarting 2 managers: Docs, Plain', 'info'],
        [
          'w',
          'Restart failed for Plain: the row is waiting on its harness',
          'error',
        ],
      ],
    },
    {
      given: 'no manager',
      managers: [],
      restarts: [],
      notices: [['w', 'No manager sessions to restart', 'info']],
    },
  ])(
    'restartAll_RestartsEveryOpenManagerAndTellsTheCaller: $given',
    async (row) => {
      const state: ManagersState = {
        managers: Object.fromEntries(
          row.managers.map((rowId) => [rowId, { answersForms: false }]),
        ),
        workers: {},
        ended: {},
      };
      const part = await startPart({ rows: ROWS, file: JSON.stringify(state) });
      await flush();
      part.notices.length = 0;

      await part.call('restartAll', 'w');

      expect({ restarts: part.restarts, notices: part.notices }).toEqual({
        restarts: row.restarts,
        notices: row.notices,
      });
    },
  );

  it('pins_WorkerLinkedMovedReleasedOrRulesChanged_MarksItAndNoClosedRow', async () => {
    const part = await startPart({
      rows: ROWS,
      roles: { m: 'manager', p: 'manager' },
      file: JSON.stringify({ ...TWO_MANAGERS, workers: {} }),
      running: ['w', 'n'],
    });
    await flush();
    const { processes } = part.harness;
    for (const domain of ['docs', 'harness']) {
      processes.script('decision', workerRulesArgs(domain), exitedZero(''));
    }
    await scriptLedgers(part, [
      { ledger: 'docs', managerSession: 'Docs', items: [] },
      { ledger: 'harness', managerSession: 'Plain', items: [] },
    ]);
    await settleChecks(part);
    const taken = () => part.pinsMoved.splice(0);
    const unlinked = taken();

    await part.call('attach', 'w', 'm');
    const linked = taken();
    await part.call('attach', 'w', 'p');
    const moved = taken();
    await part.call('attach', 'w', null);
    const released = taken();
    await part.emit('chat.sessionOpened', openedEvent('n', { startedBy: 'm' }));
    const launched = taken();
    processes.script(
      'decision',
      workerRulesArgs('docs'),
      exitedZero(`${HARNESS_RULES}\n`),
    );
    await part.harness.files.write('/domains/docs/worker-rules.md', 'x\n');
    await settleChecks(part);
    const rulesChanged = taken();
    part.chatSessions.delete('n');
    await part.emit('sessions.closed', { sessionId: 'n' });
    await settleChecks(part);
    const closed = taken();

    expect({
      unlinked,
      linked,
      moved,
      released,
      launched,
      rulesChanged,
      closed,
      mailed: part.mailed(),
    }).toEqual({
      unlinked: [],
      linked: ['w'],
      moved: ['w'],
      released: ['w'],
      launched: ['n'],
      rulesChanged: ['n'],
      closed: [],
      mailed: [],
    });
  });

  // Breaks if the slot misses a tagged manager's ledger, or keeps its key after the untag.
  it('initiatives_TaggedManagerGetsItsLedgerUntilUntagged', async () => {
    const part = await startPart({ rows: ROWS });
    part.harness.pushSettings({
      layout: 'default',
      model: '',
      effort: '',
      stallMinutes: 30,
      flaggedWakeStreak: 3,
      lookupNudgeAfter: 6,
      staleCardHours: 24,
      role: 'manager',
      cardFreeRoles: ['artifact-publisher'],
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
            initiativeOf({
              id: 'docs/I1',
              text: 'Write the guide',
              state: 'in progress',
              owner: 'Fix login',
            }),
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
          m: { answersForms: false },
          n: { answersForms: false },
        },
        workers: { w: 'm' },
        ended: {},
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
          ledgerItem('I1', 'in progress', [{ kind: 'answer', text: null }]),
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
      given: 'a worker flow held for it moves it to reviewing',
      run: (part) =>
        part.state.publish(workflowFlowsSlot).set('w', heldStageFlow('w')),
      calls: [
        ['m', MANAGING],
        ['m', REVIEWING],
      ],
    },
    {
      given: 'a flow held for another row, or revising, does not move it',
      run: (part) => {
        const flows = part.state.publish(workflowFlowsSlot);
        flows.set('w', heldStageFlow('w', { reviewer: 'n' }));
        flows.set('p', heldStageFlow('p', { state: 'revising' }));
      },
      calls: [['m', MANAGING]],
    },
    {
      given: 'its held flow released returns it to managing',
      run: (part) => {
        const flows = part.state.publish(workflowFlowsSlot);
        flows.set('w', heldStageFlow('w'));
        flows.set('w', sampleFlow('w', '/p/w', { review: null }));
      },
      calls: [
        ['m', MANAGING],
        ['m', REVIEWING],
        ['m', MANAGING],
      ],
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
      flaggedWakeStreak: 3,
      lookupNudgeAfter: 6,
      staleCardHours: 24,
      role: 'manager',
      cardFreeRoles: ['artifact-publisher'],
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
      flaggedWakeStreak: 3,
      lookupNudgeAfter: 6,
      staleCardHours: 24,
      role: 'manager',
      cardFreeRoles: ['artifact-publisher'],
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
