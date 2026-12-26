import { describe, expect, it, vi } from 'vitest';
import type { ActiveTime } from '../../../contracts/active-time';
import type { SlotChange } from '../../../contracts/state';
import { NO_ACTIVE_TIME } from '../../../shared/active-time';
import { harnessRegistryOf } from '../../../shared/agent-harness-registry.test-support';
import { appNoteBlock } from '../../../shared/app-note';
import { createSlotStore } from '../../../shared/state/slot-store';
import {
  type AgentCommand,
  type AgentEvent,
  type AgentProcessEvents,
  type AgentStart,
  type ChatEntry,
  type CompactionTrigger,
  type HarnessProfile,
  MAIN_AGENT_ID,
  type MailNote,
  type PermissionDecision,
  type ProcessActivity,
  type SessionControl,
  type TaskProcesses,
  type TurnBlock,
  type UserDelivery,
  type UserMessage,
} from '../../../contracts/agent';
import type { GitWorktree } from '../../../contracts/git';
import type { HostedProcessInfo } from '../../../contracts/session-host';
import type { ProcessSample } from '../../../contracts/system-stats';
import {
  createFakeAgentHarness,
  FAKE_AGENT_PID,
  FAKE_CANCELLED_REASON,
  FAKE_COMPACT_TEXT,
  FAKE_END_TEXT,
  FAKE_HARNESS_ID,
  FAKE_HOLD_TEXT,
  FAKE_LIMIT_ERROR,
  FAKE_LIMIT_RESET_MS,
  FAKE_LIMIT_TEXT,
  FAKE_MICROTASK_TIMERS,
  FAKE_PAST_SESSIONS,
  FAKE_SIGNED_OUT_ERROR,
  FAKE_SIGNED_OUT_TEXT,
  type FakeAgentCall,
  type FakeAgentHarness,
  type FakePermissionCall,
  fakePlanRowUpdate,
  fakeUsageEvent,
} from '../../../shared/fake-agent-harness';
import { createFakeSessionHost } from '../../../shared/fake-session-host';
import { fakeTimers } from '../../../shared/fake-timers.test-support';
import { createMemoryFiles } from '../../../shared/memory-files';
import { posixPaths } from '../../../shared/paths/posix-paths';
import type {
  AgentSession,
  MarkOptions,
  OpenOptions,
  SessionInfo,
  SessionTitles,
  TitleSource,
} from '../../sessions/contract';
import {
  type AdoptRequest,
  chatCommandsSlot,
  chatControlsSlot,
  chatEntriesSlot,
  type ChatMainEvents,
  type ChatProject,
  chatQueuedSlot,
  chatReturnedSlot,
  type ChatSessionInfo,
  type ChatSessionState,
  chatSessionSlot,
  HEADLESS_NOTE,
  type HistoryLoad,
  type NoteOutcome,
  type PinnedBlock,
  type PoolProvider,
  type PostedApproval,
  type QueuedMessage,
  type RestartFacts,
  type ReturnedMessage,
  type SendGate,
  type SendGateInput,
  type SendPrefix,
  type SessionCompaction,
  type SwapOutcome,
  type WaitOutcome,
  type WaitVerdict,
} from '../contract';
import { MAX_IMAGE_BASE64 } from '../image-rules';
import { mailTurnEntryIds } from '../mail-turns';
import {
  type EnvelopeHeader,
  envelopeLine,
  MAIL_END_LINE,
  stillOwedLine,
} from '../../../shared/mail-envelope';
import { writtenBy } from '../../../shared/written-by';
import {
  ARCHIVED_SESSIONS_FILE,
  createArchivedSessions,
} from './archived-sessions';
import {
  type CarriedSwap,
  createCarriedConversations,
} from './carried-conversations';
import {
  type ChatSessions,
  type ChatSessionsDeps,
  createChatSessions,
  HOST_LIST_RETRY_MS,
  NOTE_TURN_DENIAL_REASON,
  UNHELD_ATTACH_LIMIT,
  UNHELD_CHECK_MS,
  PERMISSION_CANCELLED_REASON,
  UNATTENDED_REASON,
  USER_TYPED_LIMIT,
  USER_TYPED_MAX_LENGTH,
} from './chat-sessions';
import type {
  OpenSessions,
  SavedSession,
  SavedSessions,
} from './open-sessions';
import type { SwapRecord } from './conversation-swap';
import { chatHarnessesOfRegistry } from './lookups.test-support';
import { NO_PINS, pinsChangedNote } from './row-pins';
import { createRecentFolders, RECENT_FOLDERS_FILE } from './recent-folders';
import { createChatSlots } from './chat-slots';

const PROFILES: HarnessProfile[] = [
  { name: 'work', configDir: '~/.claude' },
  { name: 'personal', configDir: '~/.claude-personal' },
];

// What one recorded slot change, or `sessionRested`, told the page: named by the
// value it changed in the slot, each `chat.session` write by the fields that
// differ from its last value, and a session's writes up to its key together as
// `sessionStarted`. `returned` holds only the ids the list did not hold before.
interface MessageData {
  sessionStarted: ChatSessionState;
  entry: { sessionId: string; entry: ChatEntry };
  entries: { sessionId: string; entries: ChatEntry[] };
  controls: { sessionId: string; controls: SessionControl[] };
  commands: { sessionId: string; commands: AgentCommand[] };
  queued: { sessionId: string; queued: QueuedMessage[] };
  returned: { sessionId: string; messages: ReturnedMessage[] };
  activity: { sessionId: string; activity: ProcessActivity };
  background: { sessionId: string; background: number };
  activeTime: { sessionId: string; activeTime: ActiveTime };
  compaction: { sessionId: string; compaction: SessionCompaction | null };
  branch: { sessionId: string; repo: string; branch: string | null };
  sessionRunning: { sessionId: string };
  sessionRested: { sessionId: string; error: string | null };
}

type Message = {
  [K in keyof MessageData]: { message: K; data: MessageData[K] };
}[keyof MessageData];

type TimelineItem = SlotChange | { rested: MessageData['sessionRested'] };

// The messages a session's `chat.session` write comes to, against its last value.
function infoMessages(
  before: ChatSessionInfo,
  next: ChatSessionInfo,
): Message[] {
  const { sessionId } = next;
  const messages: Message[] = [];
  if (next.activity !== before.activity) {
    const { activity } = next;
    messages.push({ message: 'activity', data: { sessionId, activity } });
  }
  if (next.background !== before.background) {
    const { background } = next;
    messages.push({ message: 'background', data: { sessionId, background } });
  }
  if (next.activeTime !== before.activeTime) {
    const { activeTime } = next;
    messages.push({ message: 'activeTime', data: { sessionId, activeTime } });
  }
  if (next.compaction !== before.compaction) {
    const { compaction } = next;
    messages.push({ message: 'compaction', data: { sessionId, compaction } });
  }
  if (next.repo !== before.repo || next.branch !== before.branch) {
    const { repo, branch } = next;
    messages.push({ message: 'branch', data: { sessionId, repo, branch } });
  }
  if (next.running && !before.running) {
    messages.push({ message: 'sessionRunning', data: { sessionId } });
  }
  return messages;
}

function messagesFrom(timeline: readonly TimelineItem[]): Message[] {
  const messages: Message[] = [];
  const infos = new Map<string, ChatSessionInfo>();
  const values = new Map<string, unknown>();
  const valueOf = <V>(slot: string, key: string) =>
    values.get(`${slot} ${key}`) as V;
  for (const item of timeline) {
    if ('rested' in item) {
      messages.push({ message: 'sessionRested', data: item.rested });
      continue;
    }
    if (item.kind === 'value' || item.kind === 'cleared') {
      continue;
    }
    const { id, key: sessionId } = item;
    const isOpen = infos.has(sessionId);
    if (item.kind === 'list') {
      const { change } = item;
      if (change.kind === 'put') {
        const entry = change.item as ChatEntry;
        messages.push({ message: 'entry', data: { sessionId, entry } });
      } else if (change.kind === 'replace') {
        const entries = [...change.items] as ChatEntry[];
        values.set(`${id} ${sessionId}`, entries);
        if (isOpen) {
          messages.push({ message: 'entries', data: { sessionId, entries } });
        }
      }
      continue;
    }
    if (item.value === undefined) {
      if (id === chatSessionSlot.id) {
        infos.delete(sessionId);
      }
      continue;
    }
    if (id === chatSessionSlot.id) {
      const next = item.value as ChatSessionInfo;
      const before = infos.get(sessionId);
      infos.set(sessionId, next);
      if (before !== undefined) {
        messages.push(...infoMessages(before, next));
        continue;
      }
      messages.push({
        message: 'sessionStarted',
        data: {
          ...next,
          entries: valueOf(chatEntriesSlot.id, sessionId),
          controls: valueOf(chatControlsSlot.id, sessionId),
          commands: valueOf(chatCommandsSlot.id, sessionId),
          queued: valueOf(chatQueuedSlot.id, sessionId),
          returned: valueOf(chatReturnedSlot.id, sessionId),
        },
      });
      continue;
    }
    const previous = valueOf<ReturnedMessage[] | undefined>(id, sessionId);
    values.set(`${id} ${sessionId}`, item.value);
    if (!isOpen) {
      continue;
    }
    if (id === chatControlsSlot.id) {
      const controls = item.value as SessionControl[];
      messages.push({ message: 'controls', data: { sessionId, controls } });
    } else if (id === chatCommandsSlot.id) {
      const commands = item.value as AgentCommand[];
      messages.push({ message: 'commands', data: { sessionId, commands } });
    } else if (id === chatQueuedSlot.id) {
      const queued = item.value as QueuedMessage[];
      messages.push({ message: 'queued', data: { sessionId, queued } });
    } else {
      const held = previous ?? [];
      const fresh = (item.value as ReturnedMessage[]).filter(
        (message) => !held.some((placed) => placed.id === message.id),
      );
      if (fresh.length > 0) {
        messages.push({
          message: 'returned',
          data: { sessionId, messages: fresh },
        });
      }
    }
  }
  return messages;
}

type Emitted = {
  [K in keyof ChatMainEvents]: { event: K; data: ChatMainEvents[K] };
}[keyof ChatMainEvents];

const ROW_ID = 'row-1';
// A message from the Planner session's agent, as the mailbox writes it.
const MAIL_FROM_PLANNER = `${envelopeLine({
  id: 3,
  kind: 'note',
  copy: false,
  app: false,
  from: 'Planner',
  to: [],
  time: '14:02',
  forwarding: false,
})}\nrun the tests`;
const CARRIED_TEXT =
  '[carry-over v1 row row-1]\n**Note**\nhalfway there\n[end of the carried text]';
const PROJECT_DIR = '/work/app';
const PAST_ONE = FAKE_PAST_SESSIONS[0];
const PAST_TWO = FAKE_PAST_SESSIONS[1];
// A process of `PAST_ONE` running in the current host.
const HOSTED_PAST_ONE: HostedProcessInfo = {
  id: `${PAST_ONE.sessionId}-1-900`,
  startedAt: 900,
  running: true,
  current: true,
};

const BASH_CALL: FakePermissionCall = {
  toolName: 'Bash',
  input: { command: 'ls' },
  toolUseId: 'tu-1',
};

const NO_TITLES: SessionTitles = {
  user: null,
  agent: null,
  firstMessage: null,
};

// The usage `agentEvent`s chat emitted, as sent.
function usageEmitted(
  emitted: readonly Emitted[],
): ChatMainEvents['agentEvent'][] {
  return emitted.flatMap((each) =>
    each.event === 'agentEvent' && each.data.event.type === 'usage'
      ? [each.data]
      : [],
  );
}

// The `compactionEnded` `agentEvent`s chat emitted, as sent.
function compactionEndsEmitted(emitted: readonly Emitted[]) {
  return emitted.flatMap((each) => {
    if (each.event !== 'agentEvent') {
      return [];
    }
    const { event } = each.data;
    return event.type === 'compactionEnded' ? [{ ...each.data, event }] : [];
  });
}

const NOTHING_SAVED: SavedSessions = {
  sessions: [],
  selectedHostSessionId: null,
};

// A saved record of a session in `/w/app` under `work`, no message sent, no
// turn running and no titles, unless `fields` say otherwise.
function record(
  hostSessionId: string,
  fields: Partial<SavedSession> = {},
): SavedSession {
  return {
    hostSessionId,
    projectDir: '/w/app',
    harness: FAKE_HARNESS_ID,
    profile: 'work',
    sent: false,
    busy: false,
    titles: NO_TITLES,
    processId: null,
    launchControls: {},
    launchResume: false,
    launchHeadless: false,
    queued: [],
    returned: [],
    controls: [],
    confirmedPicks: {},
    returnedDrops: [],
    activeMs: 0,
    rowId: null,
    unattended: false,
    permissions: 'default',
    isTitledAtLaunch: false,
    role: null,
    headless: false,
    instructions: [],
    typed: [],
    owner: null,
    unblockedAt: null,
    pins: NO_PINS,
    pastHostSessionIds: [],
    approvals: [],
    noteTurn: null,
    swap: null,
    ...fields,
  };
}

// A session-slot value an earlier run of chat left under `rowId`.
function keptSessionInfo(rowId: string): ChatSessionInfo {
  return {
    sessionId: rowId,
    projectDir: '/w/app',
    harness: FAKE_HARNESS_ID,
    profile: 'work',
    activity: 'idle',
    background: 0,
    activeTime: NO_ACTIVE_TIME,
    running: false,
    pid: null,
    compaction: null,
    repo: 'app',
    branch: null,
    worktrees: [],
    headless: false,
    userStopped: false,
    endedTurn: false,
    blocked: null,
    chatOnly: false,
    replaying: false,
  };
}

// An open-sessions store holding the last snapshot saved and the save count.
function fakeOpenSessions() {
  let last: SavedSessions | null = null;
  let saves = 0;
  const store: OpenSessions = {
    load: () => Promise.resolve(NOTHING_SAVED),
    save: (snapshot) => {
      saves++;
      last = structuredClone(snapshot);
      return Promise.resolve();
    },
  };
  return { store, last: () => last, saves: () => saves };
}

// Lets the fake harness's queued emissions and the recent-folders write run.
async function flush() {
  for (let turn = 0; turn < 10; turn++) {
    await Promise.resolve();
  }
}

// One microtask turn to await per step until the fake harness holds `count`
// processes, so a test sees the state one turn after the start; throws after
// 1000 turns, so a start that never comes fails instead of hanging.
function* turnsUntilProcesses(processes: readonly unknown[], count: number) {
  for (let turn = 0; turn < 1000; turn++) {
    if (processes.length >= count) {
      return;
    }
    yield Promise.resolve();
  }
  throw new Error(`the fake harness never held ${count} processes`);
}

// A folder in no clone, unless a test passes its own `git`.
const NO_CLONE: ChatSessionsDeps['git'] = {
  topLevel: () => Promise.resolve(null),
  currentBranch: () => Promise.resolve(null),
  worktrees: () => Promise.resolve([]),
};

const FIX_ROOT = '/repos/.worktrees/fix';

// The checkouts of the clone at `/repos/clone`: its main tree, then a linked
// worktree at each of `linked`.
function checkoutsOf(linked: readonly string[]): GitWorktree[] {
  return [
    { path: '/repos/clone', branch: 'main', isMain: true },
    ...linked.map((root) => ({
      path: root,
      branch: null,
      isMain: false,
    })),
  ];
}

// The clone at `/repos/clone` on `main`, whose linked worktrees the test
// changes through `linked`.
function worktreesGit(linked: string[]): ChatSessionsDeps['git'] {
  return {
    topLevel: () => Promise.resolve('/repos/clone'),
    currentBranch: () => Promise.resolve('main'),
    worktrees: () => Promise.resolve(checkoutsOf(linked)),
  };
}

function toolEntry(
  id: string,
  name: string,
  input: unknown,
  result: { text: string; isError: boolean } | null = null,
): ChatEntry {
  return {
    kind: 'tool',
    id,
    at: 1000,
    agentId: MAIN_AGENT_ID,
    toolUseId: `tu-${id}`,
    name,
    input,
    summary: '',
    result,
    raw: [],
  };
}

function setUp(
  options: {
    harnesses?: FakeAgentHarness[];
    clockNow?: number;
    git?: ChatSessionsDeps['git'];
    files?: ChatSessionsDeps['files'];
    // Replaces the fake host's `list`; its `onConnected` still serves.
    sessionHost?: Pick<ChatSessionsDeps['sessionHost'], 'list'>;
    // Row ids an earlier run of chat left in the session slot.
    keptRowIds?: string[];
    projects?: ChatProject[];
    poolProvider?: PoolProvider | null;
    // The roles folder, '' (none) unless given, and its roles' rules by role
    // name; the catalog reads them at setup and at each refresh.
    rolesFolder?: string;
    roles?: Record<string, string | null>;
    // Whether a restart compacts: a gate answering it is registered unless
    // false, as auto-compact's does for a large session.
    restartCompacts?: boolean;
  } = {},
) {
  let clockNow = options.clockNow ?? 1000;
  const rolesFolder = options.rolesFolder ?? '';
  const roleFiles = new Map(Object.entries(options.roles ?? {}));
  let readRoles = new Map(roleFiles);
  let refreshHold: Promise<void> | null = null;
  const roles: ChatSessionsDeps['roles'] = {
    refresh: () => {
      if (refreshHold !== null) {
        return refreshHold.then(() => {
          readRoles = new Map(roleFiles);
        });
      }
      readRoles = new Map(roleFiles);
      return Promise.resolve();
    },
    resolve: (name) => {
      const rules = name === null ? undefined : readRoles.get(name);
      return name === null || rules === undefined
        ? null
        : { name, folder: `${rolesFolder}/${name}`, rules };
    },
    defaultRole: () => 'worker',
    folder: () => rolesFolder,
  };
  let onEmit: (emitted: Emitted) => void = () => undefined;
  const clock = { now: () => clockNow };
  const harness = createFakeAgentHarness(
    clock,
    createMemoryFiles(),
    FAKE_MICROTASK_TIMERS,
  );
  const harnesses = options.harnesses ?? [harness];
  const sessionHost = createFakeSessionHost(clock);
  const retryTimers = fakeTimers();
  const data = createMemoryFiles();
  const logged: string[] = [];
  const log = (message: string) => logged.push(message);
  const opened: SessionInfo[] = [];
  const openOptions: (OpenOptions | undefined)[] = [];
  const marked: string[] = [];
  // Each mark's toast options, and the side-bar label of each row given one.
  const markOptions: MarkOptions[] = [];
  const rowLabels = new Map<string, string>();
  const activated: string[] = [];
  // Each slot change and `sessionRested`, in the order they left main.
  const timeline: TimelineItem[] = [];
  const store = createSlotStore(() => undefined);
  const earlierRun = store.publish(chatSessionSlot);
  for (const rowId of options.keptRowIds ?? []) {
    earlierRun.set(rowId, keptSessionInfo(rowId));
  }
  earlierRun.dispose();
  store.onWrite((change) => timeline.push(change));
  const emitted: Emitted[] = [];
  // Each `noteToolStarted` call and each emit, in the order chat made them.
  const notesAndEmits: (
    | { noted: [string, string, string] }
    | { emitted: Emitted }
  )[] = [];
  let ownedEnds = 0;
  // The row id of each owned session kept, in order.
  const keptRows: string[] = [];
  let isFocused = true;
  let selectedSessionId: string | null = ROW_ID;
  const hostIdChanges: string[] = [];
  // Host ids whose `open` throws, row ids another session holds, host ids
  // `setHostSessionId` refuses, and what each owned `end` also does.
  const refusedOpens = new Set<string>();
  const refusedHostIds = new Set<string>();
  const heldRowIds = new Set<string>();
  let onOwnedEnd = () => {};
  let profiles: readonly HarnessProfile[] = PROFILES;
  // `setProfiles` changes the profiles the default harness declares.
  const fakeInfo = harness.info;
  harness.info = () => ({ ...fakeInfo(), profiles });
  const archived = createArchivedSessions(data);
  const saved = fakeOpenSessions();
  const carried = createCarriedConversations(data, log);
  // Every `setTitle` call, and the titles of each row opened.
  const titleCalls: [string, TitleSource, string | null][] = [];
  const titles = new Map<string, SessionTitles>();
  // Rows are numbered in open order: the first is ROW_ID.
  const sessions: ChatSessionsDeps['sessions'] = {
    open: (info, requested) => {
      if (info.sessionId !== null && refusedOpens.has(info.sessionId)) {
        throw new Error(`open of ${info.sessionId} refused`);
      }
      if (requested?.rowId !== undefined && heldRowIds.has(requested.rowId)) {
        throw new Error(`Session ${requested.rowId} is already open`);
      }
      opened.push(info);
      openOptions.push(requested);
      const id = requested?.rowId ?? `row-${opened.length}`;
      titles.set(id, { ...NO_TITLES });
      const session: AgentSession = { id, info: { ...info } };
      return {
        session,
        end: () => {
          ownedEnds++;
          onOwnedEnd();
        },
        setHostSessionId: (hostSessionId, changes) => {
          if (refusedHostIds.has(hostSessionId)) {
            throw new Error(`host ${hostSessionId} is held by another row`);
          }
          hostIdChanges.push(hostSessionId);
          const { sessionId: oldHostId, pastSessionIds = [] } = session.info;
          session.info.sessionId = hostSessionId;
          session.info.pastSessionIds =
            changes?.carried === true && oldHostId !== null
              ? [...pastSessionIds, oldHostId]
              : [];
        },
        keep: () => {
          keptRows.push(id);
        },
      };
    },
    mark: (sessionId, requested) => {
      marked.push(sessionId);
      markOptions.push(requested);
    },
    label: (sessionId) => rowLabels.get(sessionId) ?? null,
    activate: (sessionId) => activated.push(sessionId),
    setTitle: (sessionId, source, title) => {
      titleCalls.push([sessionId, source, title]);
      const held = titles.get(sessionId);
      if (held !== undefined) {
        held[source] = title;
      }
    },
    titles: (sessionId) => {
      const held = titles.get(sessionId);
      return held === undefined ? null : { ...held };
    },
  };
  // Each harness registers under its own handle, so a test can let one leave
  // and register it again; `labels` holds the label of each id registered so
  // far, which `harnessLabelOf` reads as `start.ts`'s follower does.
  const registry = harnessRegistryOf([]);
  const registrations = new Map<string, () => void>();
  const labels = new Map<string, string>();
  const register = (each: FakeAgentHarness) => {
    const registration = registry.register(each);
    registrations.set(each.id, () => registration.dispose());
    labels.set(each.id, each.info().label);
  };
  for (const each of harnesses) {
    register(each);
  }
  let uuidCalls = 0;
  const endedHosted: string[] = [];
  let endHostedError: string | null = null;
  const chat = createChatSessions({
    randomUuid: () => {
      uuidCalls++;
      return `uuid-${uuidCalls}`;
    },
    harnesses: chatHarnessesOfRegistry(registry),
    harnessLabelOf: (harnessId) => labels.get(harnessId) ?? harnessId,
    sessions,
    selectedSessionId: () => selectedSessionId,
    recent: createRecentFolders({
      data,
      clock,
      paths: posixPaths,
      log,
    }),
    archived,
    saved: saved.store,
    carried,
    slots: createChatSlots({
      session: store.publish(chatSessionSlot),
      entries: store.publish(chatEntriesSlot),
      controls: store.publish(chatControlsSlot),
      commands: store.publish(chatCommandsSlot),
      queued: store.publish(chatQueuedSlot),
      returned: store.publish(chatReturnedSlot),
    }),
    send: (message, sentData) => {
      if (message === 'sessionRested') {
        timeline.push({ rested: sentData as MessageData['sessionRested'] });
      }
    },
    emit: (event, emittedData) => {
      const each = { event, data: emittedData } as Emitted;
      emitted.push(each);
      notesAndEmits.push({ emitted: each });
      onEmit(each);
    },
    window: {
      isFocused: () => isFocused,
    },
    git: options.git ?? NO_CLONE,
    files: options.files ?? { realPath: (file) => Promise.resolve(file) },
    toolCallers: {
      noteToolStarted: (sessionId, toolUseId, agentId) =>
        notesAndEmits.push({ noted: [sessionId, toolUseId, agentId] }),
    },
    log,
    clock,
    timers: retryTimers.timers,
    sessionHost: {
      list: () => (options.sessionHost ?? sessionHost).list(),
      onConnected: (listener) => sessionHost.onConnected(listener),
    },
    endHosted: (processId) => {
      endedHosted.push(processId);
      return endHostedError === null
        ? Promise.resolve()
        : Promise.reject(new Error(endHostedError));
    },
    projects: () => options.projects ?? [],
    poolProvider: () => options.poolProvider ?? null,
    homeDir: '/home/me',
    paths: posixPaths,
    roles,
  });
  if (options.restartCompacts !== false) {
    chat.addRestartCompactGate(() => true);
  }
  return {
    chat,
    harness,
    // The role folders on disk, by name, which the next refresh reads.
    roleFiles,
    // Holds every roles refresh from now until the returned release.
    holdRefreshes: () => {
      let release = () => {};
      refreshHold = new Promise<void>((resolve) => {
        release = () => {
          refreshHold = null;
          resolve();
        };
      });
      return release;
    },
    sessionHost,
    endedHosted,
    failEndHosted: (error: string | null) => {
      endHostedError = error;
    },
    data,
    logged,
    opened,
    openOptions,
    marked,
    markOptions,
    rowLabels,
    activated,
    store,
    timeline,
    messages: () => messagesFrom(timeline),
    emitted,
    notesAndEmits,
    archived,
    saved,
    carried,
    titleCalls,
    titlesOf: (sessionId: string) => titles.get(sessionId),
    // Changes a row's titles as sessions would, recording no call.
    setRowTitles: (sessionId: string, next: SessionTitles) =>
      titles.set(sessionId, next),
    setNow: (now: number) => {
      clockNow = now;
    },
    // Chat's timers: the history retry after a refused host list.
    retryTimers,
    hostIdChanges,
    ownedEnds: () => ownedEnds,
    keptRows,
    setFocused: (focused: boolean) => {
      isFocused = focused;
    },
    setSelected: (sessionId: string | null) => {
      selectedSessionId = sessionId;
    },
    refuseOpen: (hostId: string) => refusedOpens.add(hostId),
    refuseHostId: (hostId: string) => refusedHostIds.add(hostId),
    holdRowId: (rowId: string) => heldRowIds.add(rowId),
    // Runs as each event is emitted, while chat's emit is on the stack.
    setOnEmit: (listen: (emitted: Emitted) => void) => {
      onEmit = listen;
    },
    setOnOwnedEnd: (act: () => void) => {
      onOwnedEnd = act;
    },
    setProfiles: (next: readonly HarnessProfile[]) => {
      profiles = next;
    },
    registry,
    register,
    // Drops `harnessId` from the registry, then tells chat it left, as the
    // registry and `start.ts`'s follower do when its key is deleted.
    leave: (harnessId: string) => {
      registrations.get(harnessId)?.();
      registrations.delete(harnessId);
      chat.harnessLeft(harnessId);
    },
    sent: <K extends Message['message']>(message: K) =>
      messagesFrom(timeline)
        .filter((sent) => sent.message === message)
        .map((sent) => sent.data as MessageData[K]),
    // Each `returned` change, with its messages' ids left out.
    sentReturned: () =>
      messagesFrom(timeline)
        .filter((sent) => sent.message === 'returned')
        .map((sent) => {
          const returnedData = sent.data as MessageData['returned'];
          return {
            sessionId: returnedData.sessionId,
            messages: returnedData.messages.map(({ text, images }) => ({
              text,
              images,
            })),
          };
        }),
  };
}

async function started(options?: Parameters<typeof setUp>[0]) {
  const test = setUp(options);
  await test.chat.start({
    harness: FAKE_HARNESS_ID,
    projectDir: PROJECT_DIR,
    profile: 'personal',
    role: null,
  });
  await flush();
  const process = test.harness.processes[0];
  const activity = (value: ProcessActivity) => process.events.activity(value);
  return { ...test, process, activity };
}

// A session the sessions plugin reports connected with host id `hostId`.
function connected(id: string, hostId: string): AgentSession {
  return {
    id,
    info: {
      sessionId: hostId,
      projectDir: '/w/app',
      harness: 'claude',
      rowId: null,
    },
  };
}

function assistant(id: string, text: string): ChatEntry {
  return {
    kind: 'assistant',
    id,
    at: 1000,
    agentId: MAIN_AGENT_ID,
    text,
    streaming: false,
    raw: [],
  };
}

const IDLE_SEND: UserMessage = { text: 'idle send', images: [] };
const PENDING: UserMessage = { text: 'pending', images: [] };

function carriedSwap(from: string, to: string): CarriedSwap {
  return {
    from,
    to,
    at: 900,
    line: {
      beforeTokens: 200_000,
      afterTokens: 30_000,
      reason: 'auto',
      durationMs: 4000,
      path: `/carried/${to}.md`,
    },
  };
}

// Two messages sent while the session's harness reports `working`.
function queueTwo(
  test: Awaited<ReturnType<typeof started>>,
): [UserMessage, UserMessage] {
  const first: UserMessage = { text: 'first', images: [] };
  const second: UserMessage = {
    text: 'second',
    images: [{ mediaType: 'image/png', data: 'iVBORw0K' }],
  };
  test.activity('working');
  test.chat.send(ROW_ID, first);
  test.chat.send(ROW_ID, second);
  return [first, second];
}

// The entry id the `index`th queued row was sent now under.
function sentEntryIdOf(test: ReturnType<typeof setUp>, index: number): string {
  const { sentEntryId } = test.chat.sessions()[0].queued[index];
  if (sentEntryId === null) {
    throw new Error(`queued row ${index} was not sent now`);
  }
  return sentEntryId;
}

function userEntry(
  id: string,
  text: string,
  delivery: UserDelivery | null = null,
): ChatEntry {
  return {
    kind: 'user',
    id,
    at: 1000,
    text,
    images: [],
    delivery,
    raw: [],
  };
}

const REFUSED_TEXT = 'refused write';

const PUSH_APPROVAL: PostedApproval = {
  roundId: 'round-1',
  action: 'push main to origin',
  text: 'Approved in form: push main to origin',
};

// A started session whose process throws on a write of REFUSED_TEXT.
async function startedRefusing() {
  const fake = createFakeAgentHarness(
    { now: () => 1000 },
    createMemoryFiles(),
    FAKE_MICROTASK_TIMERS,
  );
  const refusing: FakeAgentHarness = {
    ...fake,
    start: (request, events) => {
      const process = fake.start(request, events);
      return {
        ...process,
        send: (message) => {
          if (message.text === REFUSED_TEXT) {
            throw new Error('write refused');
          }
          return process.send(message);
        },
      };
    },
  };
  const test = setUp({ harnesses: [refusing] });
  await test.chat.start({
    harness: FAKE_HARNESS_ID,
    projectDir: PROJECT_DIR,
    profile: 'personal',
    role: null,
  });
  await flush();
  const process = fake.processes[0];
  const activity = (value: ProcessActivity) => process.events.activity(value);
  return { ...test, process, activity };
}

// A started session whose processes emit nothing on a write and return
// `user-<n>`, numbered from 1 in each process, so a test drives each user
// entry itself through `processes`. `written` holds every message written, in
// every process; a write throws while `refuseWrites(true)` holds.
async function startedSilent() {
  const fake = createFakeAgentHarness(
    { now: () => 1000 },
    createMemoryFiles(),
    FAKE_MICROTASK_TIMERS,
  );
  const written: UserMessage[] = [];
  let isRefusing = false;
  const silent: FakeAgentHarness = {
    ...fake,
    start: (request, events) => {
      const process = fake.start(request, events);
      let writes = 0;
      return {
        ...process,
        send: (message) => {
          if (isRefusing) {
            throw new Error('write refused');
          }
          written.push(message);
          writes += 1;
          return `user-${writes}`;
        },
      };
    },
  };
  const test = setUp({ harnesses: [silent] });
  await test.chat.start({
    harness: FAKE_HARNESS_ID,
    projectDir: PROJECT_DIR,
    profile: 'personal',
    role: null,
  });
  await flush();
  return {
    ...test,
    processes: fake.processes,
    written,
    // The registered harness, to register again once it left.
    silentHarness: silent,
    // The fake under it, to script an attach.
    fake,
    refuseWrites: (isRefused: boolean) => {
      isRefusing = isRefused;
    },
  };
}

// Each message the process was sent, as its text and whether it went `now`.
function writtenWithNow(test: { process: { calls: FakeAgentCall[] } }) {
  return test.process.calls.flatMap((call) =>
    call.method === 'send' ? [[call.text, call.now === true]] : [],
  );
}

function sendCall(message: UserMessage) {
  return {
    method: 'send',
    text: message.text,
    imageCount: message.images.length,
  };
}

// Raises a permission request for `BASH_CALL` on the row's live fake process,
// as a tool call in it would, and flushes so the request reaches chat.
// Returns a reader of the request's decision: 'pending' until it settles.
async function askBash(
  test: { harness: FakeAgentHarness },
  rowId = ROW_ID,
): Promise<() => PermissionDecision | 'pending'> {
  let decision: PermissionDecision | 'pending' = 'pending';
  void test.harness.askPermission(rowId, BASH_CALL).then((value) => {
    decision = value;
  });
  await flush();
  return () => decision;
}

// The `answerPermission` calls chat made on the fake process.
function permissionAnswers(process: { calls: FakeAgentCall[] }) {
  return process.calls.filter(
    (call): call is Extract<FakeAgentCall, { method: 'answerPermission' }> =>
      call.method === 'answerPermission',
  );
}

describe('createChatSessions', () => {
  it.each([
    {
      given: 'a started process',
      expected: FAKE_AGENT_PID,
      run: async (test: ReturnType<typeof setUp>) => {
        await test.chat.start({
          harness: FAKE_HARNESS_ID,
          projectDir: PROJECT_DIR,
          profile: 'personal',
          role: null,
        });
        await flush();
      },
    },
    {
      given: 'the process ended',
      expected: null,
      run: async (test: ReturnType<typeof setUp>) => {
        await test.chat.start({
          harness: FAKE_HARNESS_ID,
          projectDir: PROJECT_DIR,
          profile: 'personal',
          role: null,
        });
        await flush();
        test.chat.send(ROW_ID, { text: FAKE_END_TEXT, images: [] });
        await flush();
      },
    },
    {
      given: 'a re-attached process',
      expected: 4321,
      run: async (test: ReturnType<typeof setUp>) => {
        test.harness.scriptAttach('p1', {
          outcome: 'process',
          replay(events) {
            events.pid(4321);
          },
        });
        restoreOne(test, hostedRecord(), [hostedP1()]);
        await flush();
      },
    },
    {
      given: 'a restored row whose process is gone',
      expected: null,
      run: async (test: ReturnType<typeof setUp>) => {
        restoreOne(test, hostedRecord(), []);
        await flush();
      },
    },
  ])(
    'pid_ProcessLifecycle_PublishedOnlyWhileRunning: $given',
    async ({ expected, run }) => {
      const test = setUp();

      await run(test);

      expect(test.chat.sessions()[0].pid).toBe(expected);
    },
  );

  it('start_opensTheSessionAndStartsTheHarness', async () => {
    const test = setUp();

    const sessionId = await test.chat.start({
      harness: FAKE_HARNESS_ID,
      projectDir: PROJECT_DIR,
      profile: 'personal',
      role: null,
    });
    await flush();

    expect(sessionId).toBe(ROW_ID);
    expect(test.opened).toEqual([
      {
        sessionId: null,
        pastSessionIds: [],
        projectDir: PROJECT_DIR,
        harness: FAKE_HARNESS_ID,
        rowId: null,
        profileDir: '~/.claude-personal',
      },
    ]);
    expect(test.harness.processes.map((process) => process.request)).toEqual([
      {
        processId: 'row-1-1-1000',
        sessionId: null,
        resume: false,
        projectDir: PROJECT_DIR,
        profileDir: '~/.claude-personal',
        controls: {},
        instructions: [],
        idleCompactMinTokens: null,
        rowId: ROW_ID,
        permissions: 'default',
        role: null,
      },
    ]);
    expect(test.sent('sessionStarted')).toEqual([
      {
        sessionId: ROW_ID,
        projectDir: PROJECT_DIR,
        harness: FAKE_HARNESS_ID,
        profile: 'personal',
        entries: [],
        controls: [],
        activity: 'idle',
        background: 0,
        activeTime: { totalMs: 0, since: null },
        commands: [],
        running: false,
        pid: null,
        queued: [],
        compaction: null,
        returned: [],
        repo: 'app',
        branch: null,
        worktrees: [],
        headless: false,
        userStopped: false,
        endedTurn: false,
        blocked: null,
        chatOnly: false,
        replaying: false,
      },
    ]);
    expect(test.sent('sessionRunning')).toEqual([{ sessionId: ROW_ID }]);
    expect(test.chat.sessions()[0].running).toBe(true);
    expect(JSON.parse(await test.data.read(RECENT_FOLDERS_FILE))).toEqual([
      {
        projectDir: PROJECT_DIR,
        harness: FAKE_HARNESS_ID,
        profile: 'personal',
        lastUsed: 1000,
      },
    ]);
  });

  it.each([
    {
      row: 'the started row once its harness reported',
      reported: true,
      sessionId: ROW_ID,
      expected: 'fake-session-1',
    },
    {
      row: 'the started row before its harness reported',
      reported: false,
      sessionId: ROW_ID,
      expected: null,
    },
    {
      row: 'a row chat does not hold',
      reported: true,
      sessionId: 'row-9',
      expected: null,
    },
  ])(
    "hostSessionIdOf returns the row's host id ($row)",
    async ({ reported, sessionId, expected }) => {
      const test = setUp();
      const starting = test.chat.start({
        harness: FAKE_HARNESS_ID,
        projectDir: PROJECT_DIR,
        profile: 'personal',
        role: null,
      });
      // The fake reports the id one microtask after the start.
      for (const turn of turnsUntilProcesses(test.harness.processes, 1)) {
        await turn;
      }
      if (reported) {
        await starting;
        await flush();
      }

      expect(test.chat.hostSessionIdOf(sessionId)).toBe(expected);
    },
  );

  it('addInstructions_EachStartCarriesTheRegisteredOnes', async () => {
    const test = setUp();
    const first = test.chat.addInstructions('first note');
    test.chat.addInstructions('second note');

    await test.chat.start({
      harness: FAKE_HARNESS_ID,
      projectDir: PROJECT_DIR,
      profile: 'personal',
      role: null,
    });
    await flush();
    expect(test.harness.processes[0].request.instructions).toEqual([
      'first note',
      'second note',
    ]);

    first.dispose();
    first.dispose();
    test.chat.send(ROW_ID, { text: 'hi', images: [] });
    await flush();
    test.harness.processes[0].events.ended({ code: 0, error: null });
    test.chat.send(ROW_ID, { text: 'again', images: [] });
    await flush();
    expect(test.harness.processes[1].request.instructions).toEqual([
      'second note',
    ]);

    test.chat.addInstructions('third note');
    await test.chat.clear(ROW_ID);
    await flush();
    expect(test.harness.processes[2].request.instructions).toEqual([
      'second note',
      'third note',
    ]);
    expect(test.harness.processes[0].request.instructions).toEqual([
      'first note',
      'second note',
    ]);
  });

  // Breaks if a start skips the readers, puts their text out of order, keeps
  // the launcher past the launch's first start, or a reader that throws stops
  // the start.
  it('addRowInstructions_EachStartAsksTheReaders', async () => {
    const test = setUp();
    test.chat.addInstructions('global note');
    const asked: {
      rowId: string;
      startedBy: string | null;
      cards: readonly string[];
      start: boolean;
    }[] = [];
    test.chat.addRowInstructions((row) => {
      asked.push(row);
      return `note of ${row.rowId}`;
    });
    test.chat.addRowInstructions(() => {
      throw new Error('state gone');
    });
    test.chat.addRowInstructions(() => null);

    const launchedId = await test.chat.launch({
      projectDir: PROJECT_DIR,
      profile: 'personal',
      message: { text: 'go', images: [] },
      instructions: ['own note'],
      startedBy: 'row-starter',
      cards: ['managers/I29'],
    });
    await flush();
    test.harness.processes[0].events.ended({ code: 0, error: null });
    test.chat.send(launchedId, { text: 'again', images: [] });
    await flush();
    await test.chat.clear(launchedId);
    await flush();

    const rowNote = `note of ${launchedId}`;
    expect({
      asked,
      instructions: test.harness.processes.map(
        (process) => process.request.instructions,
      ),
      failures: test.logged.filter(
        (line) => line === 'row instructions failed: state gone',
      ).length,
    }).toEqual({
      // The resumed start's send reads them again for its changed-pins note.
      // The cards reach only the launch's first start.
      asked: [
        {
          rowId: launchedId,
          startedBy: 'row-starter',
          cards: ['managers/I29'],
          start: true,
        },
        { rowId: launchedId, startedBy: null, cards: [], start: true },
        { rowId: launchedId, startedBy: null, cards: [], start: false },
        { rowId: launchedId, startedBy: null, cards: [], start: true },
      ],
      instructions: [
        ['global note', rowNote, 'own note'],
        ['global note', rowNote, 'own note'],
        ['global note', rowNote, 'own note'],
      ],
      failures: 4,
    });
  });

  // Breaks if a launch with a title leaves the row's agent title unset, still
  // carries the name-yourself text, drops it only at the first start, loses it
  // when the row is restored, or a launch without a title loses the text.
  it.each([
    {
      name: 'a launch with a title sets the agent title and omits the text',
      title: 'Worker Start Packet' as string | undefined,
      isRestored: false,
      agent: 'Worker Start Packet',
      instructions: [['global note'], ['global note'], ['global note']],
    },
    {
      name: 'a launch without a title keeps the text at every start',
      title: undefined,
      isRestored: false,
      agent: null,
      instructions: [
        ['global note', 'name yourself'],
        ['global note', 'name yourself'],
        ['global note', 'name yourself'],
      ],
    },
    {
      name: 'a launch with a title, restored, still omits the text',
      title: 'Worker Start Packet' as string | undefined,
      isRestored: true,
      agent: 'Worker Start Packet',
      instructions: [['global note']],
    },
  ])('launch_$name', async ({ title, isRestored, agent, instructions }) => {
    const launching = setUp();
    launching.chat.restore(NOTHING_SAVED, []);
    launching.chat.addInstructions('global note');
    launching.chat.addInstructions('name yourself', {
      omittedWhenTitled: true,
    });

    const launchedId = await launching.chat.launch({
      projectDir: PROJECT_DIR,
      profile: 'personal',
      message: { text: 'go', images: [] },
      ...(title === undefined ? {} : { title }),
    });
    await flush();
    const saved = launching.saved.last()?.sessions[0];
    let test = launching;
    let rowId = launchedId;
    if (isRestored) {
      test = setUp();
      test.chat.addInstructions('global note');
      test.chat.addInstructions('name yourself', { omittedWhenTitled: true });
      test.chat.restore(
        { sessions: [saved as SavedSession], selectedHostSessionId: null },
        [],
      );
      rowId = test.chat.sessions()[0].sessionId;
      test.chat.send(rowId, { text: 'again', images: [] });
      await flush();
    } else {
      test.harness.processes[0].events.ended({ code: 0, error: null });
      test.chat.send(launchedId, { text: 'again', images: [] });
      await flush();
      await test.chat.clear(launchedId);
      await flush();
    }

    expect({
      agent: test.titlesOf(rowId)?.agent,
      instructions: test.harness.processes.map(
        (process) => process.request.instructions,
      ),
    }).toEqual({ agent, instructions });
  });

  // Breaks if a start drops the role's rules or puts them out of order,
  // passes a role the folder lacks, skips the default role, or logs a missing
  // role with no roles folder set.
  it.each<{
    name: string;
    rolesFolder: string;
    role: string | undefined;
    expected: {
      role: AgentStart['role'];
      instructions: string[];
      logged: string[];
    };
  }>([
    {
      name: 'a role with rules',
      rolesFolder: '/roles',
      role: 'manager',
      expected: {
        role: { name: 'manager', folder: '/roles/manager' },
        instructions: [
          'global',
          'manager rules',
          'reader',
          'own',
          HEADLESS_NOTE,
        ],
        logged: [],
      },
    },
    {
      name: 'a role with no rules',
      rolesFolder: '/roles',
      role: 'quiet',
      expected: {
        role: { name: 'quiet', folder: '/roles/quiet' },
        instructions: ['global', 'reader', 'own', HEADLESS_NOTE],
        logged: [],
      },
    },
    {
      name: 'no role named',
      rolesFolder: '/roles',
      role: undefined,
      expected: {
        role: { name: 'worker', folder: '/roles/worker' },
        instructions: [
          'global',
          'worker rules',
          'reader',
          'own',
          HEADLESS_NOTE,
        ],
        logged: [],
      },
    },
    {
      name: 'a role the folder lacks',
      rolesFolder: '/roles',
      role: 'ghost',
      expected: {
        role: null,
        instructions: ['global', 'reader', 'own', HEADLESS_NOTE],
        logged: ['role ghost not found in /roles'],
      },
    },
    {
      name: 'no roles folder',
      rolesFolder: '',
      role: 'ghost',
      expected: {
        role: null,
        instructions: ['global', 'reader', 'own', HEADLESS_NOTE],
        logged: [],
      },
    },
  ])(
    'launch_Role_ResolvedAtTheStart ($name)',
    async ({ rolesFolder, role, expected }) => {
      const test = setUp({
        rolesFolder,
        roles:
          rolesFolder === ''
            ? {}
            : { manager: 'manager rules', quiet: null, worker: 'worker rules' },
      });
      test.chat.addInstructions('global');
      test.chat.addRowInstructions(() => 'reader');

      await test.chat.launch({
        projectDir: PROJECT_DIR,
        profile: 'personal',
        message: { text: 'go', images: [] },
        instructions: ['own'],
        headless: true,
        ...(role === undefined ? {} : { role }),
      });
      await flush();

      const [start] = startsOf(test);
      expect({
        role: start.request.role,
        instructions: start.request.instructions,
        logged: test.logged.filter((line) => line.startsWith('role ')),
      }).toEqual(expected);
    },
  );

  // Breaks if `setRole` misses the save, tells listeners of no change, or the
  // next start skips the role or the refresh that reads its files.
  it('setRole_RestingRow_SavesTellsAndReachesTheNextStart', async () => {
    const test = setUp({ rolesFolder: '/roles', roles: { worker: null } });
    restoreOne(test, record('host-a'), []);
    const heard: [string, string | null][] = [];
    test.chat.onRoleChanged((rowId, role) => heard.push([rowId, role]));
    test.roleFiles.set('manager', 'manager rules');

    test.chat.setRole(ROW_ID, 'manager');
    test.chat.setRole(ROW_ID, 'manager');
    await test.chat.send(ROW_ID, { text: 'hi', images: [] });
    await flush();

    expect({
      heard,
      roleOf: test.chat.roleOf(ROW_ID),
      saved: test.saved.last()?.sessions[0].role,
      starts: startsOf(test).map(({ request }) => [
        request.role,
        request.instructions,
      ]),
    }).toEqual({
      heard: [[ROW_ID, 'manager']],
      roleOf: 'manager',
      saved: 'manager',
      starts: [
        [{ name: 'manager', folder: '/roles/manager' }, ['manager rules']],
      ],
    });
  });

  it('setRole_UnknownRow_LogsAndTellsNoOne', () => {
    const test = setUp();
    const heard: string[] = [];
    test.chat.onRoleChanged((rowId) => heard.push(rowId));

    test.chat.setRole('row-9', 'manager');

    expect(heard).toEqual([]);
    expect(test.chat.roleOf('row-9')).toBeNull();
    expect(test.logged).toContain('setRole for unknown session row-9 ignored');
  });

  // Breaks if a throwing listener stops the others or escapes `setRole`.
  it('onRoleChanged_ListenerThrows_LogsAndTellsTheRest', () => {
    const test = setUp();
    restoreOne(test, record('host-a'), []);
    const heard: string[] = [];
    test.chat.onRoleChanged(() => {
      throw new Error('boom');
    });
    test.chat.onRoleChanged((rowId, role) => heard.push(`${rowId} ${role}`));

    test.chat.setRole(ROW_ID, 'manager');

    expect(heard).toEqual([`${ROW_ID} manager`]);
    expect(test.logged).toContain('role listener threw: boom');
  });

  // Breaks if a roles setting change leaves prepared runs on the old rules.
  it('roleSettingsChanged_TellsTheInstructionsListeners', () => {
    const test = setUp();
    let told = 0;
    test.chat.onInstructionsChanged(() => {
      told++;
    });

    test.chat.roleSettingsChanged();

    expect(told).toBe(1);
  });

  it('launch_InstructionsFollowTheGlobalOnesAndSurviveAClear', async () => {
    const test = setUp();
    test.chat.addInstructions('global note');

    const launchedId = await test.chat.launch({
      projectDir: PROJECT_DIR,
      profile: 'personal',
      message: { text: 'go', images: [] },
      instructions: ['own note'],
    });
    await test.chat.start({
      harness: FAKE_HARNESS_ID,
      projectDir: PROJECT_DIR,
      profile: 'personal',
      role: null,
    });
    await flush();
    expect(
      test.harness.processes.map((process) => process.request.instructions),
    ).toEqual([['global note', 'own note'], ['global note']]);

    await test.chat.clear(launchedId);
    await flush();
    expect(test.harness.processes[2].request.instructions).toEqual([
      'global note',
      'own note',
    ]);
  });

  // Breaks if an ephemeral row is saved or records its folder, or if the flag
  // is lost across a clear or a process relaunch.
  it('launch_Ephemeral_SavesNoRowRecordsNoFolderAndFlagsItsEvents', async () => {
    const test = setUp();
    test.chat.restore(NOTHING_SAVED, []);

    const launchedId = await test.chat.launch({
      projectDir: PROJECT_DIR,
      profile: 'personal',
      message: { text: 'go', images: [] },
      ephemeral: true,
    });
    await flush();
    await test.chat.send(launchedId, IDLE_SEND);
    await flush();
    await test.chat.clear(launchedId);
    await flush();
    test.harness.processes[1].events.ended({ code: 0, error: null });
    await test.chat.send(launchedId, IDLE_SEND);
    await flush();
    test.harness.processes[2].events.ended({ code: 0, error: null });
    test.chat.closed(launchedId, 'user');
    await flush();

    expect(test.harness.processes).toHaveLength(3);
    expect(test.saved.last()).toEqual({
      sessions: [],
      selectedHostSessionId: null,
    });
    expect(await test.data.stat(RECENT_FOLDERS_FILE)).toBeNull();
    const flagsOf = (
      event:
        | 'sessionOpened'
        | 'sessionCleared'
        | 'processEnded'
        | 'sessionClosed',
    ) => emittedOf(test, event).map((data) => data.ephemeral);
    expect({
      sessionOpened: flagsOf('sessionOpened'),
      sessionCleared: flagsOf('sessionCleared'),
      processEnded: flagsOf('processEnded'),
      sessionClosed: flagsOf('sessionClosed'),
    }).toEqual({
      sessionOpened: [true],
      sessionCleared: [true],
      processEnded: [true, true],
      sessionClosed: [true],
    });
  });

  it('pastSessions_LeavesOutOpenAndMarksArchived', async () => {
    const test = setUp();
    await test.archived.set(PAST_ONE.sessionId, true);
    test.chat.recordOpenHostId(connected('row-9', PAST_TWO.sessionId));

    const rows = await test.chat.pastSessions('/w/app', 'personal');

    expect(rows).toEqual([
      {
        hostSessionId: PAST_ONE.sessionId,
        title: 'fake past session one',
        modified: 1767323045000,
        archived: true,
      },
    ]);
    expect(test.harness.pastSessionCalls).toEqual([
      {
        method: 'listSessions',
        sessionId: null,
        projectDir: '/w/app',
        profileDir: '~/.claude-personal',
        before: null,
      },
    ]);
  });

  it('pastSessions_UnreadableArchiveFile_ListsNoneArchivedAndKeepsIt', async () => {
    const test = setUp();
    await test.data.write(ARCHIVED_SESSIONS_FILE, '{oops');

    const rows = await test.chat.pastSessions('/w/app', 'personal');

    expect(rows.map((row) => [row.hostSessionId, row.archived])).toEqual([
      [PAST_ONE.sessionId, false],
      [PAST_TWO.sessionId, false],
    ]);
    expect(test.logged).toContainEqual(
      expect.stringContaining(ARCHIVED_SESSIONS_FILE),
    );
    expect(await test.data.read(ARCHIVED_SESSIONS_FILE)).toBe('{oops');
  });

  it('pastSessions_AfterEnded_ListsItAgain', async () => {
    const test = setUp();
    await test.archived.set(PAST_ONE.sessionId, true);
    test.chat.recordOpenHostId(connected('row-9', PAST_TWO.sessionId));
    await test.chat.pastSessions('/w/app', 'personal');

    test.chat.sessionEnded('row-9');
    const rows = await test.chat.pastSessions('/w/app', 'personal');

    expect(rows.map((row) => row.hostSessionId)).toEqual([
      PAST_ONE.sessionId,
      PAST_TWO.sessionId,
    ]);
  });

  it.each([
    {
      entryPoint: 'pastSessions',
      call: (chat: ChatSessions) => chat.pastSessions('/w/app', 'home'),
    },
    {
      entryPoint: 'resume',
      call: (chat: ChatSessions) =>
        chat.resume({
          projectDir: '/w/app',
          profile: 'home',
          hostSessionId: PAST_ONE.sessionId,
          title: PAST_ONE.title,
        }),
    },
    {
      entryPoint: 'launch',
      call: (chat: ChatSessions) =>
        chat.launch({
          projectDir: PROJECT_DIR,
          profile: 'home',
          message: { text: 'fix the chip', images: [] },
        }),
    },
    {
      entryPoint: 'start',
      call: (chat: ChatSessions) =>
        chat.start({
          harness: FAKE_HARNESS_ID,
          projectDir: PROJECT_DIR,
          profile: 'home',
          role: null,
        }),
    },
  ])(
    '$entryPoint with an unknown profile refuses and calls nothing',
    async ({ call }) => {
      const test = setUp();

      await expect(async () => call(test.chat)).rejects.toThrow('"home"');
      expect(test.harness.pastSessionCalls).toEqual([]);
      expect(test.harness.processes).toEqual([]);
      expect(test.opened).toEqual([]);
    },
  );

  it('resume_OpensWithHistoryAndResumesTheProcess', async () => {
    const test = setUp();
    const hostId = PAST_ONE.sessionId;

    const sessionId = await test.chat.resume({
      projectDir: '/w/app',
      profile: 'work',
      hostSessionId: hostId,
      title: PAST_ONE.title,
    });
    await flush();

    expect(sessionId).toBe(ROW_ID);
    expect(test.opened).toEqual([
      {
        sessionId: hostId,
        pastSessionIds: [],
        projectDir: '/w/app',
        harness: FAKE_HARNESS_ID,
        rowId: null,
        profileDir: '~/.claude',
      },
    ]);
    const [state] = test.sent('sessionStarted');
    expect(
      state.entries.map((entry) => [
        entry.id,
        'text' in entry ? entry.text : null,
      ]),
    ).toEqual([
      [`history:${hostId}-user`, 'fake earlier message'],
      [`history:${hostId}-assistant`, 'fake earlier reply'],
    ]);
    expect(state.commands).toEqual([]);
    expect(test.harness.processes.at(-1)?.request).toEqual({
      processId: `${hostId}-1-1000`,
      sessionId: hostId,
      resume: true,
      projectDir: '/w/app',
      profileDir: '~/.claude',
      controls: {},
      instructions: [],
      idleCompactMinTokens: null,
      rowId: ROW_ID,
      permissions: 'default',
      role: null,
    });
    expect(test.hostIdChanges).toEqual([]);
    expect(JSON.parse(await test.data.read(RECENT_FOLDERS_FILE))).toEqual([
      {
        projectDir: '/w/app',
        harness: FAKE_HARNESS_ID,
        profile: 'work',
        lastUsed: 1000,
      },
    ]);
  });

  it('resume_HistoryFails_NoticeAndStillResumes', async () => {
    const test = setUp();
    const hostId = PAST_ONE.sessionId;
    test.harness.failNextHistory('cannot read');

    await test.chat.resume({
      projectDir: '/w/app',
      profile: 'work',
      hostSessionId: hostId,
      title: PAST_ONE.title,
    });

    expect(test.sent('sessionStarted')[0].entries).toEqual([
      {
        kind: 'notice',
        id: 'history:unread',
        at: 1000,
        text: 'Earlier conversation not read: cannot read',
        tone: 'error',
        raw: [],
        endsTurn: true,
      },
    ]);
    expect(test.logged).toContainEqual(
      expect.stringMatching(new RegExp(`${hostId}.*cannot read`)),
    );
    expect(test.harness.processes.at(-1)?.request.resume).toBe(true);
  });

  it.each([
    {
      given: 'saved usage',
      saved: fakeUsageEvent(2, 1500),
      emitted: [
        {
          sessionId: ROW_ID,
          profileDir: '~/.claude',
          hostSessionId: PAST_ONE.sessionId,
          event: fakeUsageEvent(2, 1500),
          replayed: false,
        },
      ],
    },
    { given: 'none saved', saved: null, emitted: [] },
  ])(
    'resume_SavedUsage_EmitsItAsTheNewRowsAgentEvent given $given',
    async ({ saved, emitted }) => {
      const test = setUp();
      const hostId = PAST_ONE.sessionId;
      test.harness.setLastUsage(hostId, saved);

      await test.chat.resume({
        projectDir: '/w/app',
        profile: 'work',
        hostSessionId: hostId,
        title: PAST_ONE.title,
      });

      expect(test.harness.lastUsageCalls).toEqual([hostId]);
      expect(usageEmitted(test.emitted)).toEqual(emitted);
    },
  );

  it('resume_SavedUsageReadFails_LogsAndStillResumes', async () => {
    const test = setUp();
    const hostId = PAST_ONE.sessionId;
    test.harness.setLastUsage(hostId, fakeUsageEvent(2, 1500));
    test.harness.failNextLastUsage('transcript unreadable');

    const sessionId = await test.chat.resume({
      projectDir: '/w/app',
      profile: 'work',
      hostSessionId: hostId,
      title: PAST_ONE.title,
    });

    expect(sessionId).toBe(ROW_ID);
    expect(test.harness.processes.at(-1)?.request.resume).toBe(true);
    expect(test.logged).toContain(
      `saved usage of ${hostId} not read: transcript unreadable`,
    );
    expect(usageEmitted(test.emitted)).toEqual([]);
  });

  it.each([
    {
      given: 'its process running here',
      list: [{ ...HOSTED_PAST_ONE }],
      rejects: null,
      attaches: [HOSTED_PAST_ONE.id],
      startResumes: [],
    },
    {
      given: 'its process running in another app version',
      list: [{ ...HOSTED_PAST_ONE, current: false }],
      rejects:
        'This session is still finishing in another app version. Send again once it ends.',
      attaches: [],
      startResumes: [],
    },
    {
      given: 'its process ended',
      list: [{ ...HOSTED_PAST_ONE, running: false }],
      rejects: null,
      attaches: [],
      startResumes: [true],
    },
    {
      given: "another session's process running",
      list: [{ ...HOSTED_PAST_ONE, id: `${PAST_TWO.sessionId}-1-900` }],
      rejects: null,
      attaches: [],
      startResumes: [true],
    },
    {
      given: 'the list rejecting',
      list: null,
      rejects: 'no host',
      attaches: [],
      startResumes: [],
    },
  ])(
    'resume_ListsTheHostFirst given $given',
    async ({ list, rejects, attaches, startResumes }) => {
      const test = setUp({
        sessionHost: {
          list: () =>
            list === null
              ? Promise.reject(new Error('no host'))
              : Promise.resolve(list),
        },
      });
      test.harness.scriptAttach(HOSTED_PAST_ONE.id, {
        outcome: 'process',
        turns: 0,
        replay() {},
      });

      const resuming = test.chat.resume({
        projectDir: '/w/app',
        profile: 'work',
        hostSessionId: PAST_ONE.sessionId,
        title: PAST_ONE.title,
      });
      if (rejects === null) {
        await expect(resuming).resolves.toBe(ROW_ID);
      } else {
        await expect(resuming).rejects.toThrow(rejects);
      }
      await flush();

      expect(
        test.harness.attachCalls.map((request) => request.processId),
      ).toEqual(attaches);
      expect(test.harness.attachCalls.map((request) => request.rowId)).toEqual(
        attaches.map(() => ROW_ID),
      );
      expect(
        test.harness.processes
          .filter((process) => !process.attached)
          .map((process) => process.request.resume),
      ).toEqual(startResumes);
      expect(test.opened).toHaveLength(rejects === null ? 1 : 0);
      if (list === null) {
        expect(test.logged).toContain('session host not listed: no host');
      }
    },
  );

  it.each([
    {
      given: 'its process running here',
      list: [HOSTED_PAST_ONE],
      attaches: [HOSTED_PAST_ONE.id],
      starts: 0,
    },
    { given: 'no process running', list: [], attaches: [], starts: 1 },
  ])(
    'resume_TwiceDuringTheListsWait_OpensOneRow given $given',
    async ({ list, attaches, starts }) => {
      let releaseList = () => {};
      const listed = new Promise<HostedProcessInfo[]>((resolve) => {
        releaseList = () => resolve(list);
      });
      const test = setUp({ sessionHost: { list: () => listed } });
      test.harness.scriptAttach(HOSTED_PAST_ONE.id, {
        outcome: 'process',
        turns: 0,
        replay() {},
      });
      const request = {
        projectDir: '/w/app',
        profile: 'work',
        hostSessionId: PAST_ONE.sessionId,
        title: PAST_ONE.title,
      };

      const resuming = [test.chat.resume(request), test.chat.resume(request)];
      releaseList();

      await expect(Promise.all(resuming)).resolves.toEqual([ROW_ID, ROW_ID]);
      await flush();
      expect(test.opened).toHaveLength(1);
      expect(test.activated).toEqual([ROW_ID]);
      expect(
        test.harness.attachCalls.map((attach) => attach.processId),
      ).toEqual(attaches);
      expect(
        test.harness.processes.filter((process) => !process.attached),
      ).toHaveLength(starts);
    },
  );

  // Breaks if a resume finds the session's running process by its id's prefix
  // alone (a row's process id starts with the row id), or by the id a row
  // moved off: that process now runs the row's new conversation.
  it.each([
    {
      given: 'a new row closed while its harness was gone',
      arrange: async () => {
        const test = await started();
        const { processId } = test.process.request;
        expect(processId).toBe('row-1-1-1000');
        test.leave(FAKE_HARNESS_ID);
        test.chat.closed(ROW_ID, 'user');
        test.register(test.harness);
        const resumed = {
          projectDir: PROJECT_DIR,
          profile: 'personal',
          hostSessionId: test.process.sessionId,
        };
        return { test, processId, resumed };
      },
      attaches: true,
      starts: 1,
    },
    {
      given: 'a restored row closed while its harness was gone',
      arrange: async () => {
        const test = setUp();
        const processId = 'row-1-1-900';
        const hosted = {
          id: processId,
          startedAt: 900,
          running: true,
          current: true,
        };
        test.leave(FAKE_HARNESS_ID);
        restoreOne(test, hostedRecord({ processId }), [hosted]);
        test.chat.closed(ROW_ID, 'user');
        test.register(test.harness);
        const resumed = {
          projectDir: '/w/app',
          profile: 'work',
          hostSessionId: 'host-a',
        };
        return { test, processId, resumed };
      },
      attaches: true,
      starts: 0,
    },
    {
      given: 'a row since moved to another host id',
      arrange: async () => {
        const test = await started();
        const { processId } = test.process.request;
        test.process.events.sessionId('fake-session-9');
        const resumed = {
          projectDir: PROJECT_DIR,
          profile: 'personal',
          hostSessionId: test.process.sessionId,
        };
        return { test, processId, resumed };
      },
      attaches: false,
      starts: 2,
    },
  ])(
    'resume_ProcessOfHostByKnownId given $given',
    async ({ arrange, attaches, starts }) => {
      const { test, processId, resumed } = await arrange();
      test.sessionHost.setList([
        { id: processId, startedAt: 900, running: true, current: true },
      ]);
      test.harness.scriptAttach(processId, {
        outcome: 'process',
        turns: 0,
        replay() {},
      });

      await test.chat.resume({ ...resumed, title: 'a session' });
      await flush();

      expect(
        test.harness.attachCalls.map((attach) => attach.processId),
      ).toEqual(attaches ? [processId] : []);
      expect(startsOf(test)).toHaveLength(starts);
    },
  );

  it('resume_ProcessRunningHere_ReadsHistoryUpToItsStart', async () => {
    const test = setUp({
      sessionHost: { list: () => Promise.resolve([HOSTED_PAST_ONE]) },
    });
    test.harness.scriptAttach(HOSTED_PAST_ONE.id, {
      outcome: 'process',
      turns: 0,
      replay() {},
    });
    test.chat.restore(NOTHING_SAVED, []);

    await test.chat.resume({
      projectDir: '/w/app',
      profile: 'work',
      hostSessionId: PAST_ONE.sessionId,
      title: PAST_ONE.title,
    });
    await test.chat.loadHistory(ROW_ID);

    expect(test.openOptions).toEqual([{ select: true }]);
    expect(
      test.harness.pastSessionCalls
        .filter((call) => call.method === 'history')
        .map((call) => call.before),
    ).toEqual([HOSTED_PAST_ONE.startedAt]);
    expect(test.saved.last()?.sessions[0].processId).toBe(HOSTED_PAST_ONE.id);
  });

  it.each([
    {
      given: 'history read, new process',
      hosted: [],
      instructionsOf: (test: ReturnType<typeof setUp>) =>
        test.harness.processes[0].request.instructions,
    },
    {
      given: 'process running here',
      hosted: [HOSTED_PAST_ONE],
      instructionsOf: (test: ReturnType<typeof setUp>) =>
        test.harness.attachCalls[0].instructions,
    },
  ])(
    'resume_OwnerAndInstructions_OpenUnselectedAndStartWithThem: $given',
    async ({ hosted, instructionsOf }) => {
      const test = setUp({
        sessionHost: { list: () => Promise.resolve(hosted) },
      });
      test.harness.scriptAttach(HOSTED_PAST_ONE.id, {
        outcome: 'process',
        turns: 0,
        replay() {},
      });
      test.chat.addInstructions('global note');

      await test.chat.resume({
        projectDir: '/w/app',
        profile: 'work',
        hostSessionId: PAST_ONE.sessionId,
        title: PAST_ONE.title,
        instructions: ['own note'],
        owner: 'practice',
      });
      await flush();

      expect(test.openOptions).toEqual([{ select: false, owner: 'practice' }]);
      expect(instructionsOf(test)).toEqual(['global note', 'own note']);
    },
  );

  it('resume_AlreadyOpen_Rejects', async () => {
    const test = setUp();
    const hostId = PAST_ONE.sessionId;
    test.chat.recordOpenHostId(connected('row-9', hostId));

    await expect(
      test.chat.resume({
        projectDir: '/w/app',
        profile: 'work',
        hostSessionId: hostId,
        title: PAST_ONE.title,
      }),
    ).rejects.toThrow(hostId);
    expect(test.harness.pastSessionCalls).toEqual([]);
    expect(test.opened).toEqual([]);
  });

  it.each([
    { given: 'a relay row', secondOwner: undefined },
    { given: 'a chat row with an owner', secondOwner: 'practice' },
  ])(
    'pastSessions_OpenRows_ListsUnownedChatRowsOnly given $given',
    async ({ secondOwner }) => {
      const test = setUp();
      const held = [record(PAST_ONE.sessionId)];
      if (secondOwner !== undefined) {
        held.push(record(PAST_TWO.sessionId, { owner: secondOwner }));
      }
      test.chat.restore({ sessions: held, selectedHostSessionId: null }, []);
      test.chat.recordOpenHostId(connected(ROW_ID, PAST_ONE.sessionId));
      test.chat.recordOpenHostId(connected('row-two', PAST_TWO.sessionId));

      const rows = await test.chat.pastSessions('/w/app', 'work');

      expect(rows.map((row) => row.hostSessionId)).toEqual([
        PAST_ONE.sessionId,
      ]);
    },
  );

  it('resume_HostIdChatHolds_SelectsExistingRow', async () => {
    const test = setUp();
    const hostId = PAST_ONE.sessionId;
    test.chat.restore(
      {
        sessions: [record(hostId)],
        selectedHostSessionId: null,
      },
      [],
    );
    test.chat.recordOpenHostId(connected(ROW_ID, hostId));

    const sessionId = await test.chat.resume({
      projectDir: '/w/app',
      profile: 'work',
      hostSessionId: hostId,
      title: PAST_ONE.title,
    });

    expect(sessionId).toBe(ROW_ID);
    expect(test.activated).toEqual([ROW_ID]);
    expect(test.opened).toHaveLength(1);
    expect(test.harness.processes).toEqual([]);
    expect(test.harness.pastSessionCalls).toEqual([]);
    expect(test.titleCalls).toEqual([]);
  });

  // Breaks if a resume drops its role on a new process or an attach, runs a
  // new row as anything but the default role, or changes an open row's role
  // when the request names none.
  it.each([
    {
      given: 'a new row with a role',
      hosted: [],
      isOpen: false,
      role: 'manager',
      started: (test: ReturnType<typeof setUp>) =>
        test.harness.processes[0].request.role?.name,
      rowRole: 'manager',
      heard: [],
    },
    {
      given: 'a new row with no role',
      hosted: [],
      isOpen: false,
      role: undefined,
      started: (test: ReturnType<typeof setUp>) =>
        test.harness.processes[0].request.role?.name,
      rowRole: 'worker',
      heard: [],
    },
    {
      given: 'a process running here',
      hosted: [HOSTED_PAST_ONE],
      isOpen: false,
      role: 'manager',
      started: (test: ReturnType<typeof setUp>) =>
        test.harness.attachCalls[0].role?.name,
      rowRole: 'manager',
      heard: [],
    },
    {
      given: 'an open row with a role',
      hosted: [],
      isOpen: true,
      role: 'manager',
      started: () => undefined,
      rowRole: 'manager',
      heard: [[ROW_ID, 'manager']],
    },
    {
      given: 'an open row with no role',
      hosted: [],
      isOpen: true,
      role: undefined,
      started: () => undefined,
      rowRole: 'worker',
      heard: [],
    },
  ])(
    'resume_Role_CarriedOrKept given $given',
    async ({ hosted, isOpen, role, started: startedCase, rowRole, heard }) => {
      const test = setUp({
        sessionHost: { list: () => Promise.resolve(hosted) },
        rolesFolder: '/roles',
        roles: { worker: null, manager: null },
      });
      test.harness.scriptAttach(HOSTED_PAST_ONE.id, {
        outcome: 'process',
        turns: 0,
        replay() {},
      });
      if (isOpen) {
        test.chat.restore(
          {
            sessions: [record(PAST_ONE.sessionId, { role: 'worker' })],
            selectedHostSessionId: null,
          },
          [],
        );
        test.chat.recordOpenHostId(connected(ROW_ID, PAST_ONE.sessionId));
      } else {
        test.chat.restore(NOTHING_SAVED, []);
      }
      const told: [string, string | null][] = [];
      test.chat.onRoleChanged((rowId, changed) => told.push([rowId, changed]));

      await test.chat.resume({
        projectDir: '/w/app',
        profile: 'work',
        hostSessionId: PAST_ONE.sessionId,
        title: PAST_ONE.title,
        role,
      });
      await flush();

      expect(startedCase(test)).toBe(isOpen ? undefined : rowRole);
      expect(test.saved.last()?.sessions[0].role).toBe(rowRole);
      expect(told).toEqual(heard);
    },
  );

  it('resume_HostIdChatHoldsOnARowWithTheRequestsOwner_ReturnsItWithoutActivating', async () => {
    const test = setUp();
    const launchedId = await test.chat.launch({
      projectDir: '/w/app',
      profile: 'work',
      message: { text: 'go', images: [] },
      owner: 'practice',
    });
    await flush();

    const sessionId = await test.chat.resume({
      projectDir: '/w/app',
      profile: 'work',
      hostSessionId: 'fake-session-1',
      title: 'go',
      owner: 'practice',
    });

    expect(sessionId).toBe(launchedId);
    expect(test.activated).toEqual([]);
  });

  it.each([
    {
      given: 'an owned row, no owner asked',
      rowOwner: { owner: 'practice' },
      asked: {},
      named: ['practice', 'no owner'],
    },
    {
      given: 'an unowned row, an owner asked',
      rowOwner: {},
      asked: { owner: 'practice' },
      named: ['no owner', 'practice'],
    },
    {
      given: 'another owner asked',
      rowOwner: { owner: 'practice' },
      asked: { owner: 'backlog' },
      named: ['practice', 'backlog'],
    },
  ])(
    'resume_HostIdChatHoldsForAnotherOwner_RejectsNamingBoth given $given',
    async ({ rowOwner, asked, named }) => {
      const test = setUp();
      await test.chat.launch({
        projectDir: '/w/app',
        profile: 'work',
        message: { text: 'go', images: [] },
        ...rowOwner,
      });
      await flush();
      const openedBefore = test.opened.length;

      const resumed = test.chat.resume({
        projectDir: '/w/app',
        profile: 'work',
        hostSessionId: 'fake-session-1',
        title: 'go',
        instructions: ['own note'],
        ...asked,
      });

      await expect(resumed).rejects.toThrow(
        new RegExp(`fake-session-1.*${named[0]}.*${named[1]}`),
      );
      expect(test.activated).toEqual([]);
      expect(test.opened).toHaveLength(openedBefore);
    },
  );

  it('commands_StoredAndSentOnChange', async () => {
    const test = await started();

    const fakeCommand = {
      name: 'fake-command',
      description: 'A fake agent command',
      argumentHint: '',
      aliases: ['fake-alias'],
    };
    const commands = [
      { name: 'compact', description: 'd', argumentHint: '', aliases: [] },
      { name: 'model', description: '', argumentHint: 'm', aliases: ['mo'] },
    ];

    test.process.events.commands(commands);
    test.process.events.commands(structuredClone(commands));

    expect(test.sent('commands')).toEqual([
      { sessionId: ROW_ID, commands: [fakeCommand] },
      { sessionId: ROW_ID, commands },
    ]);
    expect(test.chat.sessions()[0].commands).toEqual(commands);
  });

  it.each<{ case: string; changed: Partial<AgentCommand> }>([
    { case: 'description', changed: { description: 'new' } },
    { case: 'argumentHint', changed: { argumentHint: 'new' } },
    { case: 'aliases', changed: { aliases: ['new'] } },
  ])('commands_SameNameNewDescription_Sent: $case', async ({ changed }) => {
    const test = await started();
    const command: AgentCommand = {
      name: 'compact',
      description: 'old',
      argumentHint: '',
      aliases: [],
    };
    test.process.events.commands([command]);
    const sentBefore = test.sent('commands').length;

    test.process.events.commands([{ ...command, ...changed }]);

    expect(test.sent('commands').slice(sentBefore)).toEqual([
      { sessionId: ROW_ID, commands: [{ ...command, ...changed }] },
    ]);
  });

  it('start_OpensSelected', async () => {
    const test = setUp();

    await test.chat.start({
      harness: FAKE_HARNESS_ID,
      projectDir: PROJECT_DIR,
      profile: 'personal',
      role: null,
    });

    expect(test.openOptions).toEqual([{ select: true }]);
  });

  it.each([
    { given: 'owner absent', owner: {}, options: { select: false } },
    {
      given: 'owner practice',
      owner: { owner: 'practice' },
      options: { select: false, owner: 'practice' },
    },
  ])(
    'launch_OpensUnselectedAndSendsFirstMessage: $given',
    async ({ owner, options }) => {
      const test = setUp();

      const sessionId = await test.chat.launch({
        projectDir: PROJECT_DIR,
        profile: PROFILES[0].name,
        message: { text: 'fix the chip', images: [] },
        ...owner,
      });
      await flush();

      expect(sessionId).toBe(ROW_ID);
      expect(test.openOptions).toEqual([options]);
      expect(test.harness.processes[0].calls).toEqual([
        { method: 'send', text: 'fix the chip', imageCount: 0 },
      ]);
      expect(test.activated).toEqual([]);
    },
  );

  it('launch_ImageOverCap_RejectsAndOpensNothing', async () => {
    const test = setUp();
    const oversized = {
      mediaType: 'image/png',
      data: 'a'.repeat(6 * 1024 * 1024),
    };

    await expect(
      test.chat.launch({
        projectDir: PROJECT_DIR,
        profile: PROFILES[0].name,
        message: { text: 'fix the chip', images: [oversized] },
      }),
    ).rejects.toThrow(/5 MB/);
    expect(test.opened).toEqual([]);
  });

  it('start_HarnessNotRegistered_ThrowsNamingItAndOpensNothing', async () => {
    const test = setUp({ harnesses: [] });

    await expect(
      test.chat.start({
        projectDir: PROJECT_DIR,
        harness: 'claude',
        profile: 'work',
        role: null,
      }),
    ).rejects.toThrow('no agent harness "claude"');
    expect(test.opened).toEqual([]);
  });

  it('start_ProfileTheHarnessLacks_ThrowsAndOpensNothing', async () => {
    const test = setUp();

    await expect(
      test.chat.start({
        projectDir: PROJECT_DIR,
        harness: FAKE_HARNESS_ID,
        profile: 'other',
        role: null,
      }),
    ).rejects.toThrow('other');
    expect(test.opened).toEqual([]);
  });

  it('resume_NoHarnessInTheRequest_RunsOnTheProfilesHarness', async () => {
    const fakeOf = (
      id: string,
      profiles: HarnessProfile[],
    ): FakeAgentHarness => {
      const fake = createFakeAgentHarness(
        { now: () => 1000 },
        createMemoryFiles(),
        FAKE_MICROTASK_TIMERS,
      );
      return { ...fake, id, info: () => ({ ...fake.info(), profiles }) };
    };
    const claude = fakeOf('claude', [{ name: 'work', configDir: '~/.claude' }]);
    const fake = fakeOf(FAKE_HARNESS_ID, [
      { name: 'spare', configDir: '~/.spare' },
    ]);
    const test = setUp({ harnesses: [claude, fake] });

    await test.chat.resume({
      projectDir: '/w/app',
      profile: 'spare',
      hostSessionId: PAST_ONE.sessionId,
      title: PAST_ONE.title,
    });
    await flush();

    expect(claude.processes).toEqual([]);
    expect(fake.processes).toHaveLength(1);
    expect(test.opened.map((info) => info.harness)).toEqual([FAKE_HARNESS_ID]);
  });

  // The sessions plugin selects a neighbouring row inside the failed row's
  // `end`, and that selection saves.
  it.each([
    { given: 'no other row', saved: [], rows: [] },
    {
      given: 'a held row the selection moves to',
      saved: [record('host-a')],
      rows: ['row-1'],
    },
  ])(
    'start_harnessThrows_endsTheOwnedSessionAndThrowsTheError given $given',
    async ({ saved, rows }) => {
      const test = setUp();
      test.chat.restore({ sessions: saved, selectedHostSessionId: null }, []);
      test.setOnOwnedEnd(() => test.chat.selected(rows[0] ?? null));
      test.harness.failNextStart('spawn failed');

      await expect(
        test.chat.start({
          harness: FAKE_HARNESS_ID,
          projectDir: PROJECT_DIR,
          profile: 'work',
          role: null,
        }),
      ).rejects.toThrow('spawn failed');
      expect(test.ownedEnds()).toBe(1);
      expect(test.sent('sessionRested')).toEqual([]);
      expect(test.chat.sessions().map((state) => state.sessionId)).toEqual(
        rows,
      );
      expect(
        test.saved.last()?.sessions.map((kept) => kept.hostSessionId),
      ).toEqual(saved.map((kept) => kept.hostSessionId));
    },
  );

  it('entry_sameIdReplacesInPlace', async () => {
    const test = await started();

    test.process.events.entry(assistant('a', 'x'));
    test.process.events.entry(assistant('b', 'y'));
    test.process.events.entry(assistant('a', 'xy'));

    expect(test.chat.sessions()[0].entries).toEqual([
      assistant('a', 'xy'),
      assistant('b', 'y'),
    ]);
    const entries = test.sent('entry');
    expect(entries).toHaveLength(3);
    expect(entries[2]).toEqual({
      sessionId: ROW_ID,
      entry: assistant('a', 'xy'),
    });
  });

  it('entry_SecondProcessReusesAnId_HeldAfterTheExitNotice', async () => {
    const test = await started();
    test.chat.send(ROW_ID, { text: 'first', images: [] });
    await flush();
    test.process.events.ended({ code: 0, error: null });

    test.chat.send(ROW_ID, { text: 'second', images: [] });
    await flush();

    const userOrNotice = test.chat
      .sessions()[0]
      .entries.filter(
        (entry) => entry.kind === 'user' || entry.kind === 'notice',
      );
    expect(userOrNotice).toEqual([
      expect.objectContaining({ kind: 'user', text: 'first' }),
      expect.objectContaining({ kind: 'notice' }),
      expect.objectContaining({ kind: 'user', text: 'second' }),
    ]);
  });

  // The role each reported control declares, by id.
  const REPORTED_ROLES: Readonly<Record<string, string>> = {
    mode: 'permissionMode',
    approval: 'permissionMode',
    model: 'model',
    effort: 'effort',
  };

  // `opus` is the alias Claude's `claude-opus-5-5[1m]` shows as. A row whose
  // pick the process never confirms has its own reports dropped meanwhile.
  it.each([
    {
      case: 'ConfirmedPicksThroughLaterReports',
      picks: [
        ['model', 'fake-large'],
        ['effort', 'low'],
      ],
      confirms: true,
      clears: false,
      reported: { mode: 'auto', model: 'opus', effort: 'high' },
      controls: { mode: 'auto', model: 'fake-large', effort: 'low' },
    },
    {
      case: 'ConfirmedEffortDroppedByNullReport',
      picks: [['effort', 'high']],
      confirms: true,
      clears: false,
      reported: { mode: 'auto', model: 'opus', effort: null },
      later: { mode: 'auto', model: 'opus', effort: 'medium' },
      controls: { mode: 'auto' },
    },
    {
      case: 'ReportedOnly1mModelAndEffort',
      picks: [],
      confirms: true,
      clears: false,
      reported: { mode: 'auto', model: 'opus', effort: 'high' },
      controls: { mode: 'auto' },
    },
    {
      case: 'RefusedModelPick',
      picks: [['model', 'fake-large']],
      confirms: false,
      clears: false,
      reported: { mode: 'auto', model: 'opus', effort: 'high' },
      controls: { mode: 'auto' },
    },
    {
      case: 'ClearBeforeConfirmation',
      picks: [['model', 'fake-large']],
      confirms: true,
      clears: true,
      reported: { mode: 'auto', model: 'fake-large', effort: 'high' },
      controls: { mode: 'auto' },
    },
    {
      case: 'ModeClaudeEntered',
      picks: [],
      confirms: true,
      clears: false,
      reported: { mode: 'plan', model: 'opus', effort: 'high' },
      controls: { mode: 'plan' },
    },
    {
      case: 'ModeHeldByRoleNotId',
      picks: [],
      confirms: true,
      clears: false,
      reported: { approval: 'plan', model: 'opus', effort: 'high' },
      controls: { approval: 'plan' },
    },
  ])(
    'restart_StartCarriesHeldModeAndConfirmedPicks ($case)',
    async ({ picks, confirms, clears, reported, later, controls }) => {
      const test = await started();
      test.chat.send(ROW_ID, { text: 'first', images: [] });
      await flush();
      const reportControls = test.process.events.controls;
      if (!confirms) {
        test.process.events.controls = () => {};
      }
      for (const [id, value] of picks) {
        test.chat.setControl(ROW_ID, id, value);
      }
      if (clears) {
        await test.chat.clear(ROW_ID);
      }
      await flush();
      test.process.events.controls = reportControls;
      const current = test.harness.processes[clears ? 1 : 0];
      for (const report of later === undefined
        ? [reported]
        : [reported, later]) {
        current.events.controls(
          Object.entries(report).map(([id, value]) => ({
            id,
            label: id,
            role: REPORTED_ROLES[id],
            choices: [],
            value,
          })),
        );
      }
      current.events.ended({ code: 0, error: null });

      test.chat.send(ROW_ID, { text: 'second', images: [] });
      await flush();

      expect(test.harness.processes.at(-1)?.request.controls).toEqual(controls);
    },
  );

  it('controls_storedAndSent', async () => {
    const test = await started();
    const controls: SessionControl[] = [
      {
        id: 'mode',
        label: 'Mode',
        choices: [{ value: 'auto', label: 'Auto' }],
        value: 'auto',
      },
    ];

    test.process.events.controls(controls);

    expect(test.sent('controls').at(-1)).toEqual({
      sessionId: ROW_ID,
      controls,
    });
    expect(test.chat.sessions()[0].controls).toEqual(controls);
  });

  it('turnFinished_focusedAndSelected_noMark', async () => {
    const test = await started();

    test.activity('working');
    test.activity('idle');

    expect(test.sent('activity')).toEqual([
      { sessionId: ROW_ID, activity: 'working' },
      { sessionId: ROW_ID, activity: 'idle' },
    ]);
    expect(test.marked).toEqual([]);
  });

  it('turnFinished_unfocused_marks', async () => {
    const test = await started();
    test.setFocused(false);

    test.activity('working');
    test.activity('idle');

    expect(test.marked).toEqual([ROW_ID]);
  });

  const WORKER_STOPPED = `${envelopeLine({
    id: 7,
    kind: 'worker-stopped',
    copy: false,
    app: true,
    from: 'app:managers',
    to: [],
    time: '14:02',
    forwarding: false,
  })}\ndone`;
  const NOTE = `${envelopeLine({
    id: 8,
    kind: 'note',
    copy: false,
    app: false,
    from: 'Worker',
    to: [],
    time: '14:03',
    forwarding: false,
  })}\nmerged`;

  // Breaks if a turn mail alone started is not reported as such, its mail ids
  // are dropped or cut to one, or it still marks a chat-only row.
  it.each([
    {
      given: 'a mail turn on a chat-only row',
      text: WORKER_STOPPED,
      chatOnly: true,
      mailOnly: true,
      reply: 'noted' as string | null,
      ids: [7],
      marked: [] as string[],
    },
    {
      given: 'a mail turn on a full row',
      text: WORKER_STOPPED,
      chatOnly: false,
      mailOnly: true,
      reply: 'noted',
      ids: [7],
      marked: [ROW_ID],
    },
    {
      given: 'two messages in one mail turn',
      text: `${WORKER_STOPPED}\n\n${NOTE}`,
      chatOnly: false,
      mailOnly: true,
      reply: 'noted',
      ids: [7, 8],
      marked: [ROW_ID],
    },
    {
      given: 'mail followed by typed text on a chat-only row',
      text: `${WORKER_STOPPED}\n\n${MAIL_END_LINE}\n\ngo on`,
      chatOnly: true,
      mailOnly: false,
      reply: null,
      ids: [7],
      marked: [ROW_ID],
    },
    {
      given: "the user's turn on a chat-only row",
      text: 'go on',
      chatOnly: true,
      mailOnly: false,
      reply: null,
      ids: [],
      marked: [ROW_ID],
    },
  ])(
    'turnFinished_MailTurn_ReportsItAndMarksByTheRow ($given)',
    async ({ text, chatOnly, mailOnly, reply, ids, marked }) => {
      const test = await started();
      test.chat.addChatOnly(() => chatOnly);
      test.setFocused(false);

      test.activity('working');
      test.process.events.entry(userEntry('u1', text));
      test.process.events.entry(assistant('a1', 'noted'));
      test.activity('idle');

      expect({
        ends: emittedOf(test, 'turnFinished').map((event) => [
          event.mailOnly,
          event.mailTurnReply,
          event.mailIds,
        ]),
        marked: test.marked,
      }).toEqual({ ends: [[mailOnly, reply, ids]], marked });
    },
  );

  // Breaks if the mid-turn read is not of the running turn alone, since the row's last turn end, or reads a row chat
  // does not hold.
  it.each<{
    given: string;
    ended: ChatEntry[];
    running: ChatEntry[];
    sessionId: string;
    mailOnly: boolean;
  }>([
    {
      given: 'a running mail turn with an entry after its message',
      ended: [],
      running: [userEntry('u2', WORKER_STOPPED), assistant('a2', 'noted')],
      sessionId: ROW_ID,
      mailOnly: true,
    },
    {
      given: "a running turn the user's message started",
      ended: [],
      running: [userEntry('u2', 'go on'), assistant('a2', 'on it')],
      sessionId: ROW_ID,
      mailOnly: false,
    },
    {
      given: "a running mail turn after a turn the user's message started",
      ended: [userEntry('u1', 'go on'), assistant('a1', 'on it')],
      running: [userEntry('u2', WORKER_STOPPED), assistant('a2', 'noted')],
      sessionId: ROW_ID,
      mailOnly: true,
    },
    {
      given: 'a row chat does not hold',
      ended: [],
      running: [userEntry('u2', WORKER_STOPPED), assistant('a2', 'noted')],
      sessionId: 'row-unknown',
      mailOnly: false,
    },
  ])('isMailOnlyTurn_ReadsTheRunningTurn ($given)', async (row) => {
    const test = await started();
    if (row.ended.length > 0) {
      test.activity('working');
      for (const entry of row.ended) {
        test.process.events.entry(entry);
      }
      test.activity('idle');
    }

    test.activity('working');
    for (const entry of row.running) {
      test.process.events.entry(entry);
    }

    expect(test.chat.isMailOnlyTurn(row.sessionId)).toBe(row.mailOnly);
  });

  it.each([
    { label: null, text: 'Turn finished in app' },
    { label: 'gamma 2', text: 'Turn finished in gamma 2' },
  ])(
    'turn finished marks with the folder name when no label: $text',
    async ({ label, text }) => {
      const test = await started();
      if (label !== null) {
        test.rowLabels.set(ROW_ID, label);
      }
      test.setFocused(false);

      test.activity('working');
      test.activity('idle');

      expect(test.markOptions).toEqual([{ text, action: 'read it' }]);
    },
  );

  it.each([
    { given: 'unattended: true', flag: { unattended: true }, marks: 0 },
    { given: 'unattended absent', flag: {}, marks: 1 },
    { given: 'owner: practice', flag: { owner: 'practice' }, marks: 0 },
  ])(
    'turnFinished_LaunchedRow_MarksUnlessUnattendedOrOwned: $given → $marks marks',
    async ({ flag, marks }) => {
      const test = setUp();
      const sessionId = await test.chat.launch({
        projectDir: PROJECT_DIR,
        profile: PROFILES[0].name,
        message: { text: 'go', images: [] },
        ...flag,
      });
      await flush();
      test.setFocused(false);
      const { events } = test.harness.processes[0];

      events.activity('working');
      events.activity('idle');

      expect(test.marked).toEqual(marks === 0 ? [] : [sessionId]);
    },
  );

  it('turnFinished_otherSessionSelected_marks', async () => {
    const test = await started();
    test.setSelected('row-other');

    test.activity('working');
    test.activity('idle');

    expect(test.marked).toEqual([ROW_ID]);
  });

  it('turnFinished_backgroundWorkRunning_noMarkUntilLastTurnEnds', async () => {
    const test = await started();
    test.setFocused(false);
    const { events } = test.process;

    test.activity('working');
    events.agentEvent({
      type: 'agentSpawned',
      at: 0,
      agentId: 'agent-1',
      parentAgentId: MAIN_AGENT_ID,
      agentType: 'general-purpose',
      description: 'review',
      name: 'review',
      model: null,
      effort: null,
    });
    events.agentEvent({
      type: 'taskStarted',
      at: 0,
      taskId: 'task-1',
      agentId: MAIN_AGENT_ID,
      description: 'build',
      command: 'npm run build',
      background: true,
    });
    test.activity('idle');

    expect(test.marked).toEqual([]);
    expect(test.chat.sessions()[0].background).toBe(2);

    events.agentEvent({
      type: 'agentFinished',
      at: 0,
      agentId: 'agent-1',
      outcome: 'done',
    });
    events.agentEvent({
      type: 'taskFinished',
      at: 0,
      taskId: 'task-1',
      outcome: 'done',
    });
    test.activity('working');
    test.activity('idle');

    expect(test.sent('background')).toEqual([
      { sessionId: ROW_ID, background: 1 },
      { sessionId: ROW_ID, background: 2 },
      { sessionId: ROW_ID, background: 1 },
      { sessionId: ROW_ID, background: 0 },
    ]);
    expect(test.marked).toEqual([ROW_ID]);
  });

  it('fileWritten_InWorktrees_ListsEachWorktreeOnceInWriteOrder', async () => {
    const test = await started();
    for (const [agentId, path] of [
      [MAIN_AGENT_ID, '/Users/u/dev/.worktrees/app-fix/src/a.ts'],
      [MAIN_AGENT_ID, '/Users/u/dev/app/src/b.ts'],
      ['subagent-1', '/Users/u/dev/.worktrees/docs-fix/README.md'],
      ['subagent-1', '/Users/u/dev/.worktrees/app-fix/src/c.ts'],
    ]) {
      test.process.events.agentEvent({
        type: 'fileWritten',
        at: 0,
        agentId,
        path,
      });
    }

    expect(test.chat.sessions()[0].worktrees).toEqual(['app-fix', 'docs-fix']);
  });

  it('agentEvent_ToolStarted_NotesItsAgentBeforeTheEmit', async () => {
    const test = await started();
    test.notesAndEmits.length = 0;

    test.process.events.agentEvent({
      type: 'toolStarted',
      at: 1000,
      agentId: 'subagent-1',
      toolUseId: 't1',
      tool: 'mcp__plugin_auri_auri__set_workflow_step',
      summary: '',
    });

    expect(
      test.notesAndEmits.map((each) =>
        'noted' in each ? each.noted : each.emitted.event,
      ),
    ).toEqual([[ROW_ID, 't1', 'subagent-1'], 'agentEvent']);
  });

  it('bashEntry_NamesALinkedWorktreeRoot_ListsIt', async () => {
    const test = await started({ git: worktreesGit([FIX_ROOT]) });

    test.process.events.entry(
      toolEntry('a', 'Bash', { command: `ls ${FIX_ROOT}` }),
    );
    test.process.events.entry(
      toolEntry('b', 'Bash', { command: 'ls /repos/clone' }),
    );
    test.process.events.entry(
      toolEntry('c', 'Read', {
        file_path: `${FIX_ROOT}/src/a.ts`,
        command: `ls ${FIX_ROOT}/x`,
      }),
    );

    expect(test.chat.sessions()[0].worktrees).toEqual(['fix']);
  });

  it('bashEntry_NamesARootThroughTheFolderSymlink_ListsIt', async () => {
    const test = await started({
      git: worktreesGit(['/private/work/app-wt']),
      files: {
        realPath: (file) =>
          Promise.resolve(file.startsWith('/work') ? `/private${file}` : file),
      },
    });

    test.process.events.entry(
      toolEntry('a', 'Bash', { command: 'ls /work/app-wt' }),
    );

    expect(test.chat.sessions()[0].worktrees).toEqual(['app-wt']);
  });

  it.each([
    {
      case: 'InputNull_ListsNothing',
      entries: [toolEntry('a', 'Bash', null)],
      worktrees: [],
    },
    {
      case: 'CommandNotAString_ListsNothing',
      entries: [toolEntry('a', 'Bash', { command: 7 })],
      worktrees: [],
    },
    {
      case: 'PutTwice_ListsOnce',
      entries: [
        toolEntry('a', 'Bash', { command: `ls ${FIX_ROOT}` }),
        toolEntry(
          'a',
          'Bash',
          { command: `ls ${FIX_ROOT}` },
          {
            text: 'src',
            isError: false,
          },
        ),
      ],
      worktrees: ['fix'],
    },
  ])('bashEntry_$case', async ({ entries, worktrees }) => {
    const test = await started({ git: worktreesGit([FIX_ROOT]) });

    for (const entry of entries) {
      test.process.events.entry(entry);
    }

    expect(test.chat.sessions()[0].worktrees).toEqual(worktrees);
  });

  // `rootReads` counts the roots reads after the row's open read.
  it.each([
    {
      case: 'GitWorktreeAdd_ReadsAgain',
      command: 'git worktree add x',
      rootReads: 1,
    },
    {
      case: 'GitDashCWorktreeList_ReadsAgain',
      command: 'git -C /repos/clone worktree list',
      rootReads: 1,
    },
    {
      case: 'PathUnderDotWorktrees_ReadsNothing',
      command: `cd ${FIX_ROOT} && git status`,
      rootReads: 0,
    },
    {
      case: 'PathUnderClaudeWorktrees_ReadsNothing',
      command: 'ls /repos/clone/.claude/worktrees/b',
      rootReads: 0,
    },
  ])('bashEntryResult_$case', async ({ command, rootReads }) => {
    let reads = 0;
    const test = await started({
      git: {
        ...worktreesGit([FIX_ROOT]),
        worktrees: () => {
          reads += 1;
          return Promise.resolve(checkoutsOf([FIX_ROOT]));
        },
      },
    });
    const readsAtOpen = reads;

    test.process.events.entry(
      toolEntry('a', 'Bash', { command }, { text: '', isError: false }),
    );
    await flush();

    expect(reads - readsAtOpen).toBe(rootReads);
  });

  it('replay_BashEntries_StartNoRootsReadAndListOnceTheOpenReadLands', async () => {
    const rootReads: ((worktrees: GitWorktree[]) => void)[] = [];
    const test = setUp({
      git: {
        ...worktreesGit([]),
        worktrees: () =>
          new Promise((resolve) => {
            rootReads.push(resolve);
          }),
      },
    });
    test.harness.scriptAttach('p1', {
      outcome: 'process',
      replay: (events) => {
        events.entry(
          toolEntry(
            'a',
            'Bash',
            { command: 'git worktree add /repos/.worktrees/late' },
            { text: '', isError: false },
          ),
        );
        events.entry(toolEntry('b', 'Bash', { command: `ls ${FIX_ROOT}` }));
      },
    });
    restoreOne(test, hostedRecord(), [hostedP1()]);
    await flush();

    expect(rootReads).toHaveLength(1);
    expect(test.chat.sessions()[0].worktrees).toEqual([]);
    rootReads[0](checkoutsOf([FIX_ROOT]));
    await flush();

    expect(test.chat.sessions()[0].worktrees).toEqual(['fix']);
  });

  it('replay_ToolStarted_NotesItsAgent', async () => {
    const test = setUp();
    test.harness.scriptAttach('p1', {
      outcome: 'process',
      replay: (events) =>
        events.agentEvent({
          type: 'toolStarted',
          at: 1000,
          agentId: 'subagent-1',
          toolUseId: 't1',
          tool: 'mcp__plugin_auri_auri__set_workflow_step',
          summary: '',
        }),
    });
    restoreOne(test, hostedRecord(), [hostedP1()]);
    await flush();

    expect(
      test.notesAndEmits.flatMap((each) =>
        'noted' in each ? [each.noted] : [],
      ),
    ).toEqual([[ROW_ID, 't1', 'subagent-1']]);
  });

  it('bashEntry_BeforeTheRootsRead_ListsOnceTheReadLands', async () => {
    let settleRead: (worktrees: GitWorktree[]) => void = () => undefined;
    const test = await started({
      git: {
        ...worktreesGit([]),
        worktrees: () =>
          new Promise((resolve) => {
            settleRead = resolve;
          }),
      },
    });

    test.process.events.entry(
      toolEntry('a', 'Bash', { command: `ls ${FIX_ROOT}` }),
    );
    expect(test.chat.sessions()[0].worktrees).toEqual([]);
    settleRead(checkoutsOf([FIX_ROOT]));
    await flush();

    expect(test.chat.sessions()[0].worktrees).toEqual(['fix']);
  });

  it('processExit_BackgroundWorkRunning_ClearsBackground', async () => {
    const test = await started();
    test.process.events.agentEvent({
      type: 'taskStarted',
      at: 0,
      taskId: 'task-1',
      agentId: MAIN_AGENT_ID,
      description: 'server',
      command: null,
      background: true,
    });

    test.process.events.ended({ code: 0, error: null });

    expect(test.sent('background').at(-1)).toEqual({
      sessionId: ROW_ID,
      background: 0,
    });
  });

  it('activity_unchanged_sendsNothing', async () => {
    const test = await started();
    test.setFocused(false);

    test.activity('idle');

    expect(test.sent('activity')).toEqual([]);
    expect(test.marked).toEqual([]);
  });

  it.each([
    { code: 0, error: null, tone: 'info', text: 'exit code 0' },
    { code: 1, error: 'boom', tone: 'error', text: '): boom' },
    { code: null, error: null, tone: 'error', text: 'exit code unknown' },
  ])(
    'processExit_RunningRow_RestsWithNotice (code $code, error $error)',
    async ({ code, error, tone, text }) => {
      const test = await started();
      test.process.events.entry(assistant('a1', 'hi'));

      test.process.events.ended({ code, error });
      test.process.events.entry(assistant('late', 'z'));

      expect(test.sent('sessionRested')).toEqual([
        { sessionId: ROW_ID, error },
      ]);
      expect(test.ownedEnds()).toBe(0);
      const [state] = test.chat.sessions();
      expect(state).toMatchObject({ sessionId: ROW_ID, running: false });
      expect(state.entries).toEqual([
        assistant('a1', 'hi'),
        expect.objectContaining({
          kind: 'notice',
          tone,
          text: expect.stringContaining(text),
        }),
      ]);
    },
  );

  it('ended_UncleanExit_NoticeNamesTheHarnessLabel', async () => {
    const test = await started();

    test.process.events.ended({ code: 3, error: 'boom' });

    expect(test.chat.sessions()[0].entries.at(-1)).toMatchObject({
      kind: 'notice',
      tone: 'error',
      text: `${test.harness.info().label} stopped (exit code 3): boom. Your next message resumes this session.`,
    });
  });

  it('processExit_WhileWorking_ShowsIdleAndAnnouncesNothing', async () => {
    const test = await started();
    test.setFocused(false);
    test.activity('working');

    test.process.events.ended({ code: 0, error: null });

    expect(test.sent('activity').at(-1)).toEqual({
      sessionId: ROW_ID,
      activity: 'idle',
    });
    expect(test.chat.sessions()).toMatchObject([
      { sessionId: ROW_ID, running: false, activity: 'idle' },
    ]);
    expect(test.marked).toEqual([]);
  });

  it('closed_RestingSession_EndsTheOwnedSessionAtOnce', async () => {
    const test = await started();
    test.process.events.ended({ code: 0, error: null });
    const callsBefore = test.process.calls.length;

    test.chat.closed(ROW_ID, 'user');

    expect(test.ownedEnds()).toBe(1);
    expect(test.chat.sessions()).toEqual([]);
    expect(test.process.calls).toHaveLength(callsBefore);
    expect(test.logged).toContainEqual(expect.stringContaining(ROW_ID));
  });

  it('restingSession_ProcessCallsIgnoredAndNoticesKept', async () => {
    const test = await started();
    test.process.events.ended({ code: 0, error: null });
    const entriesBefore = test.chat.sessions()[0].entries.length;

    test.chat.interrupt(ROW_ID);
    test.chat.answerPermission(ROW_ID, 'permission-1', {
      allowed: true,
      reason: null,
    });
    test.chat.notice(ROW_ID, 'note', 'info');

    expect(() => test.chat.setControl(ROW_ID, 'mode', 'plan')).toThrow(ROW_ID);
    expect(test.process.calls).toEqual([]);
    expect(test.chat.sessions()[0].entries).toHaveLength(entriesBefore + 1);
  });

  it('closed_endsTheProcessThenTheOwnedSession', async () => {
    const test = await started();
    test.harness.holdEnd();

    test.chat.closed(ROW_ID, 'user');
    test.process.events.entry(assistant('late', 'z'));

    expect(test.chat.sessions()).toEqual([]);
    expect(test.process.calls).toContainEqual({ method: 'end' });
    await flush();
    expect(test.ownedEnds()).toBe(0);
    test.harness.releaseEnd();
    await flush();
    expect(test.ownedEnds()).toBe(1);
    expect(test.sent('entry')).toEqual([]);
    expect(test.sent('sessionRested')).toEqual([]);
    expect(test.logged).toContainEqual(expect.stringContaining(ROW_ID));
  });

  it('detachAll_DetachesHeldProcesses_KillsAClosedRowsStillEnding', async () => {
    const test = await started();
    await test.chat.start({
      harness: FAKE_HARNESS_ID,
      projectDir: PROJECT_DIR,
      profile: 'work',
      role: null,
    });
    await test.chat.start({
      harness: FAKE_HARNESS_ID,
      projectDir: PROJECT_DIR,
      profile: 'work',
      role: null,
    });
    await flush();
    const [heldProcess, closedProcess, exitedProcess] = test.harness.processes;
    exitedProcess.events.ended({ code: 0, error: null });
    test.harness.holdEnd();
    test.chat.closed('row-2', 'user');

    test.chat.detachAll();
    const emittedBefore = test.emitted.length;
    closedProcess.events.agentEvent({ type: 'sessionEnded', at: 1000 });

    expect(heldProcess.calls).toEqual([{ method: 'detach' }]);
    expect(closedProcess.calls).toEqual([
      { method: 'end' },
      { method: 'kill' },
    ]);
    expect(exitedProcess.calls).toEqual([]);
    expect(test.emitted.length).toBe(emittedBefore);
  });

  it('lateEventsFromAnEarlierProcess_LeaveTheNewerOneRunning', async () => {
    const test = await started();
    const earlier = test.process.events;
    earlier.ended({ code: 0, error: null });
    test.chat.send(ROW_ID, { text: 'again', images: [] });
    await flush();
    const later = test.harness.processes[1];
    const entriesBefore = test.chat.sessions()[0].entries;

    earlier.entry(assistant('late', 'stale'));
    earlier.ended({ code: 1, error: 'late' });
    test.chat.detachAll();

    expect(test.chat.sessions()[0].running).toBe(true);
    expect(test.chat.sessions()[0].entries).toEqual(entriesBefore);
    expect(test.sent('sessionRested')).toHaveLength(1);
    expect(later.calls).toContainEqual({ method: 'detach' });
  });

  it('closed_processExitsWithAnError_endsTheOwnedSessionAndReportsNoEnd', async () => {
    const fake = createFakeAgentHarness(
      { now: () => 1000 },
      createMemoryFiles(),
      FAKE_MICROTASK_TIMERS,
    );
    const failingExit: FakeAgentHarness = {
      ...fake,
      start: (request, events) => ({
        ...fake.start(request, events),
        end: () => {
          events.ended({ code: 1, error: 'stdin closed early' });
          return Promise.resolve();
        },
      }),
    };
    const test = setUp({ harnesses: [failingExit] });
    await test.chat.start({
      harness: FAKE_HARNESS_ID,
      projectDir: PROJECT_DIR,
      profile: 'personal',
      role: null,
    });
    await flush();

    test.chat.closed(ROW_ID, 'user');
    await flush();

    expect(test.ownedEnds()).toBe(1);
    expect(test.sent('sessionRested')).toEqual([]);
    expect(test.chat.sessions()).toEqual([]);
  });

  it('closed_processEndRejects_logsAndEndsTheOwnedSession', async () => {
    const fake = createFakeAgentHarness(
      { now: () => 1000 },
      createMemoryFiles(),
      FAKE_MICROTASK_TIMERS,
    );
    const failingEnd: FakeAgentHarness = {
      ...fake,
      start: (request, events) => ({
        ...fake.start(request, events),
        end: () => Promise.reject(new Error('kill failed')),
      }),
    };
    const test = setUp({ harnesses: [failingEnd] });
    await test.chat.start({
      harness: FAKE_HARNESS_ID,
      projectDir: PROJECT_DIR,
      profile: 'personal',
      role: null,
    });
    await flush();

    test.chat.closed(ROW_ID, 'user');
    await flush();

    expect(test.logged).toContainEqual(
      expect.stringMatching(new RegExp(`${ROW_ID}.*kill failed`)),
    );
    expect(test.ownedEnds()).toBe(1);
    expect(test.chat.sessions()).toEqual([]);
  });

  it('closed_notOwned_doesNothing', async () => {
    const test = await started();
    const sentBefore = test.messages().length;

    test.chat.closed('row-x', 'user');
    await flush();

    expect(test.process.calls).toEqual([]);
    expect(test.messages()).toHaveLength(sentBefore);
  });

  it.each([
    { text: 'hi', images: [], imageCount: 0 },
    {
      text: 'look',
      images: [
        { mediaType: 'image/png', data: 'iVBORw0K' },
        { mediaType: 'image/jpeg', data: '/9j/4AAQ' },
      ],
      imageCount: 2,
    },
  ])(
    'process calls pass through, sending $imageCount images',
    async ({ text, images, imageCount }) => {
      const test = await started();

      test.chat.send(ROW_ID, { text, images });
      test.chat.interrupt(ROW_ID);
      test.chat.setControl(ROW_ID, 'mode', 'plan');

      expect(test.process.calls).toEqual([
        { method: 'send', text, imageCount },
        { method: 'interrupt' },
        { method: 'setControl', id: 'mode', value: 'plan' },
      ]);
    },
  );

  it('send_TurnRunning_QueuesWithoutWriting', async () => {
    const test = await started();

    const [first, second] = queueTwo(test);

    const queued = [
      expect.objectContaining(first),
      expect.objectContaining(second),
    ];
    expect(test.process.calls).toEqual([]);
    expect(test.sent('queued').at(-1)).toEqual({ sessionId: ROW_ID, queued });
    expect(test.chat.sessions()[0].queued).toEqual(queued);
  });

  it('send_HarnessIdleWithPermissionWaiting_WritesAtOnce', async () => {
    const test = await started();
    await askBash(test);
    const message: UserMessage = { text: 'go on', images: [] };

    test.chat.send(ROW_ID, message);

    expect(test.chat.sessions()[0].activity).toBe('waiting');
    expect(test.process.calls).toEqual([sendCall(message)]);
    expect(test.sent('queued')).toEqual([]);
  });

  it('activityIdle_Queued_WritesOneEachIdleAndMarksAfterTheLast', async () => {
    const test = await started();
    test.setFocused(false);
    const [first, second] = queueTwo(test);

    test.activity('idle');

    expect(test.process.calls).toEqual([sendCall(first)]);
    expect(test.sent('queued').at(-1)).toEqual({
      sessionId: ROW_ID,
      queued: [expect.objectContaining(second)],
    });

    test.activity('idle');

    expect(test.process.calls).toEqual([sendCall(first), sendCall(second)]);
    expect(test.sent('activity')).toEqual([
      { sessionId: ROW_ID, activity: 'working' },
    ]);
    expect(test.marked).toEqual([]);

    test.activity('idle');

    expect(test.sent('activity').at(-1)).toEqual({
      sessionId: ROW_ID,
      activity: 'idle',
    });
    expect(test.marked).toHaveLength(1);
  });

  it('pullBack_QueuedReturnsItAloneAndSentIsIgnored', async () => {
    const test = await started();
    const [first, second] = queueTwo(test);
    const [firstId, secondId] = test.chat
      .sessions()[0]
      .queued.map((queued) => queued.id);

    test.chat.pullBack(ROW_ID, secondId);

    expect(test.sentReturned()).toEqual([
      { sessionId: ROW_ID, messages: [second] },
    ]);
    expect(test.sent('queued').at(-1)).toEqual({
      sessionId: ROW_ID,
      queued: [{ ...first, id: firstId, sentEntryId: null, holdReason: null }],
    });

    test.activity('idle');
    const sentBefore = test.messages().length;
    test.chat.pullBack(ROW_ID, firstId);

    expect(test.messages()).toHaveLength(sentBefore);
    expect(test.logged).toContain(`queued message ${firstId} no longer queued`);
  });

  // Breaks if words typed under a pulled-back brief draw as its writer's.
  it('pullBack_QueuedBrief_ReturnsItWithoutItsMarkToResendAsTyped', async () => {
    const test = await started();
    test.activity('working');
    test.chat.send(ROW_ID, {
      text: writtenBy({ app: 'workflow' }, 'Fix the report.'),
      images: [],
    });
    const [{ id }] = test.chat.sessions()[0].queued;

    test.chat.pullBack(ROW_ID, id);

    expect(test.sentReturned()).toEqual([
      {
        sessionId: ROW_ID,
        messages: [{ text: 'Fix the report.', images: [] }],
      },
    ]);

    const typed = { text: 'Fix the report.\n\nUse the new data.', images: [] };
    test.chat.send(ROW_ID, typed);
    test.activity('idle');

    expect(test.process.calls).toEqual([sendCall(typed)]);
  });

  it('interrupt_Queued_ReturnsAllThenInterrupts', async () => {
    const test = await started();
    const [first, second] = queueTwo(test);

    test.chat.interrupt(ROW_ID);

    expect(test.sentReturned()).toEqual([
      { sessionId: ROW_ID, messages: [first, second] },
    ]);
    expect(test.sent('queued').at(-1)).toEqual({
      sessionId: ROW_ID,
      queued: [],
    });
    expect(test.process.calls).toEqual([{ method: 'interrupt' }]);
  });

  it.each([
    { order: 'ended alone', idleFirst: false },
    { order: 'idle after the process closed, then ended', idleFirst: true },
  ])(
    'processExit_Queued_ReturnsAllBeforeResting ($order)',
    async ({ idleFirst }) => {
      const test = await started();
      const [first, second] = queueTwo(test);

      if (idleFirst) {
        test.process.ended = true;
        test.activity('idle');
      }
      test.process.events.ended({ code: 0, error: null });

      expect(test.sentReturned()).toEqual([
        { sessionId: ROW_ID, messages: [first, second] },
      ]);
      const kinds = test.messages().map((sent) => sent.message);
      expect(kinds.indexOf('returned')).toBeLessThan(
        kinds.indexOf('sessionRested'),
      );
      expect(test.chat.sessions()[0].queued).toEqual([]);
      const again = { text: 'again', images: [] };
      await test.chat.send(ROW_ID, again);
      expect(test.harness.processes[1].calls).toEqual([sendCall(again)]);
    },
  );

  it('sendNow_HarnessWithoutMidTurnSend_WritesPlainly', async () => {
    const fake = createFakeAgentHarness(
      { now: () => 1000 },
      createMemoryFiles(),
      FAKE_MICROTASK_TIMERS,
    );
    const plain: FakeAgentHarness = {
      ...fake,
      info: () => ({
        ...fake.info(),
        capabilities: { ...fake.info().capabilities, midTurnSend: false },
      }),
    };
    const test = setUp({ harnesses: [plain] });
    await test.chat.start({
      projectDir: PROJECT_DIR,
      harness: FAKE_HARNESS_ID,
      profile: 'personal',
      role: null,
    });
    await flush();
    const process = fake.processes[0];
    const message: UserMessage = { text: 'first', images: [] };
    process.events.activity('working');
    test.chat.send(ROW_ID, message);

    test.chat.sendNow(ROW_ID, 'queued-1');

    expect(process.calls).toEqual([sendCall(message)]);
    expect(test.chat.sessions()[0].queued[0].sentEntryId).toEqual(
      expect.any(String),
    );
  });

  it('sendNow_NewerOfTwoRows_WritesItAndKeepsItMarkedSent', async () => {
    const test = await started();
    const [first, second] = queueTwo(test);

    test.chat.sendNow(ROW_ID, 'queued-2');

    const queued = [
      { ...first, id: 'queued-1', sentEntryId: null, holdReason: null },
      {
        ...second,
        id: 'queued-2',
        sentEntryId: expect.any(String),
        holdReason: null,
      },
    ];
    expect(test.process.calls).toEqual([{ ...sendCall(second), now: true }]);
    expect(test.chat.sessions()[0].queued).toEqual(queued);
    expect(test.sent('queued').at(-1)).toEqual({ sessionId: ROW_ID, queued });
  });

  it.each([
    {
      case: 'an unknown id',
      queuedId: 'queued-9',
      arrange: () => {},
      reason: 'no longer queued',
    },
    {
      case: 'a row already sent now',
      queuedId: 'queued-1',
      arrange: (test: Awaited<ReturnType<typeof started>>) =>
        test.chat.sendNow(ROW_ID, 'queued-1'),
      reason: 'already sent',
    },
    {
      case: 'a row already written at an idle',
      queuedId: 'queued-1',
      arrange: (test: Awaited<ReturnType<typeof started>>) =>
        test.activity('idle'),
      reason: 'no longer queued',
    },
  ])('sendNow_NotQueued_LogsAndWritesNothing: $case', async (row) => {
    const test = await started();
    queueTwo(test);
    row.arrange(test);
    const callsBefore = test.process.calls.length;
    const sentBefore = test.messages().length;

    test.chat.sendNow(ROW_ID, row.queuedId);

    expect(test.process.calls).toHaveLength(callsBefore);
    expect(test.messages()).toHaveLength(sentBefore);
    expect(test.logged).toContain(
      `queued message ${row.queuedId} ${row.reason}`,
    );
  });

  it('sendNow_WriteThrows_RowStaysUnsent', async () => {
    const test = await started();
    queueTwo(test);
    test.process.ended = true;

    test.chat.sendNow(ROW_ID, 'queued-1');

    expect(
      test.chat.sessions()[0].queued.map((row) => row.sentEntryId),
    ).toEqual([null, null]);
    expect(test.logged).toContainEqual(
      expect.stringMatching(/queued message queued-1 not sent: .*ended/),
    );
  });

  it('entry_OfASentRow_DropsTheRowAndReturnsNothing', async () => {
    const test = await started();
    const [first, second] = queueTwo(test);
    test.chat.sendNow(ROW_ID, 'queued-2');
    const entryId = sentEntryIdOf(test, 1);
    const queuedBefore = test.sent('queued').length;

    test.process.events.entry(userEntry(entryId, second.text));

    expect(test.sent('queued').slice(queuedBefore)).toEqual([
      {
        sessionId: ROW_ID,
        queued: [
          { ...first, id: 'queued-1', sentEntryId: null, holdReason: null },
        ],
      },
    ]);
    expect(test.sentReturned()).toEqual([]);
  });

  it.each([
    {
      case: 'a sent row',
      arrange: (test: Awaited<ReturnType<typeof started>>) => {
        const [first, second] = queueTwo(test);
        test.chat.sendNow(ROW_ID, 'queued-2');
        return {
          entryId: sentEntryIdOf(test, 1),
          message: second,
          sends: [
            {
              message: 'queued',
              data: {
                sessionId: ROW_ID,
                queued: [
                  {
                    ...first,
                    id: 'queued-1',
                    sentEntryId: null,
                    holdReason: null,
                  },
                ],
              },
            },
            {
              message: 'returned',
              data: {
                sessionId: ROW_ID,
                messages: [{ ...second, id: 'returned-1' }],
              },
            },
          ],
          log: `sent message ${sentEntryIdOf(test, 1)} returned: never taken in`,
        };
      },
    },
    {
      case: 'an idle send',
      arrange: (test: Awaited<ReturnType<typeof started>>) => {
        const message: UserMessage = { text: 'idle send', images: [] };
        test.chat.send(ROW_ID, message);
        return {
          entryId: 'user-1',
          message,
          sends: [
            {
              message: 'returned',
              data: {
                sessionId: ROW_ID,
                messages: [{ ...message, id: 'returned-1' }],
              },
            },
          ],
          log: 'sent message user-1 returned: never taken in',
        };
      },
    },
    {
      case: 'one written before a relaunch, which chat holds nothing for',
      arrange: () => {
        const message: UserMessage = { text: 'before the quit', images: [] };
        return {
          entryId: 'user-9',
          message,
          sends: [
            {
              message: 'returned',
              data: {
                sessionId: ROW_ID,
                messages: [{ ...message, id: 'returned-1' }],
              },
            },
          ],
          log: 'sent message user-9 returned: never taken in',
        };
      },
    },
  ])('messageDropped_ReturnsTheMessage: $case', async (row) => {
    const test = await started();
    const { entryId, message, sends, log } = row.arrange(test);
    const sentBefore = test.messages().length;

    test.process.events.messageDropped(entryId, message);

    expect(test.messages().slice(sentBefore)).toEqual(sends);
    expect(test.logged).toContain(log);
  });

  it('pullBack_SentRow_LogsAndSendsNothing', async () => {
    const test = await started();
    queueTwo(test);
    test.chat.sendNow(ROW_ID, 'queued-1');
    const sentBefore = test.messages().length;

    test.chat.pullBack(ROW_ID, 'queued-1');

    expect(test.messages()).toHaveLength(sentBefore);
    expect(test.logged).toContain('queued message queued-1 already sent');
  });

  it('interrupt_SentAndUnsentRows_ReturnsOnlyTheUnsent', async () => {
    const test = await started();
    const [first, second] = queueTwo(test);
    test.chat.sendNow(ROW_ID, 'queued-1');

    test.chat.interrupt(ROW_ID);

    expect(test.sentReturned()).toEqual([
      { sessionId: ROW_ID, messages: [second] },
    ]);
    expect(test.chat.sessions()[0].queued).toEqual([
      {
        ...first,
        id: 'queued-1',
        sentEntryId: expect.any(String),
        holdReason: null,
      },
    ]);
  });

  it.each([
    { outcome: 'the write lands', writeRow: true },
    { outcome: 'the write throws', writeRow: false },
  ])(
    'activityIdle_SentRowAhead_WritesTheNextUnsent ($outcome)',
    async ({ writeRow }) => {
      const test = await started();
      const [first, second] = queueTwo(test);
      test.chat.sendNow(ROW_ID, 'queued-1');
      if (!writeRow) {
        test.process.ended = true;
      }

      test.activity('idle');

      expect(test.process.calls).toEqual([
        { ...sendCall(first), now: true },
        sendCall(second),
      ]);
      const sentRow = {
        ...first,
        id: 'queued-1',
        sentEntryId: expect.any(String),
        holdReason: null,
      };
      const unsentRow = {
        ...second,
        id: 'queued-2',
        sentEntryId: null,
        holdReason: null,
      };
      expect(test.chat.sessions()[0].queued).toEqual(
        writeRow ? [sentRow] : [sentRow, unsentRow],
      );
    },
  );

  it.each([
    {
      given: 'an idle send, then a sent row',
      hold: (test: Awaited<ReturnType<typeof started>>) => {
        test.chat.send(ROW_ID, IDLE_SEND);
        test.activity('working');
        test.chat.send(ROW_ID, PENDING);
        test.chat.sendNow(ROW_ID, 'queued-1');
        return [IDLE_SEND, PENDING];
      },
    },
    {
      given: 'an idle send and an empty queue',
      hold: (test: Awaited<ReturnType<typeof started>>) => {
        test.chat.send(ROW_ID, IDLE_SEND);
        return [IDLE_SEND];
      },
    },
    {
      given: 'a sent row older than the row the idle wrote',
      hold: (test: Awaited<ReturnType<typeof started>>) => {
        const [first, second] = queueTwo(test);
        test.chat.sendNow(ROW_ID, 'queued-1');
        test.activity('idle');
        return [first, second];
      },
    },
  ])(
    'processExit_WrittenMessagesAndRows_ReturnedInWriteOrder ($given)',
    async ({ hold }) => {
      const test = await started();
      const held = hold(test);

      test.process.events.ended({ code: 0, error: null });

      expect(test.sentReturned()).toEqual([
        { sessionId: ROW_ID, messages: held },
      ]);
      expect(test.chat.sessions()[0].queued).toEqual([]);
    },
  );

  it.each([
    {
      case: 'at an idle with a message',
      running: false,
      rows: [],
      box: true,
      written: ['box'],
      queuedRows: [],
      queueWrites: 0,
      log: null,
    },
    {
      case: 'mid-turn with two rows and a message',
      running: true,
      rows: ['first', 'second'],
      box: true,
      written: ['first', 'second', 'box'],
      queuedRows: [
        ['first', true],
        ['second', true],
        ['box', true],
      ],
      queueWrites: 4,
      log: null,
    },
    {
      case: 'mid-turn with a null message',
      running: true,
      rows: ['first', 'second'],
      box: false,
      written: ['first', 'second'],
      queuedRows: [
        ['first', true],
        ['second', true],
      ],
      queueWrites: 2,
      log: null,
    },
    {
      case: 'mid-turn with nothing unsent and a null message',
      running: true,
      rows: [],
      box: false,
      written: [],
      queuedRows: [],
      queueWrites: 0,
      log: /nothing to send now in row-1/,
    },
    {
      case: 'mid-turn with the second write throwing',
      running: true,
      rows: ['first', REFUSED_TEXT],
      box: true,
      written: ['first'],
      queuedRows: [
        ['first', true],
        [REFUSED_TEXT, false],
        ['box', false],
      ],
      queueWrites: 2,
      log: /queued message queued-2 not sent: write refused/,
    },
  ])('sendAllNow_WritesInTheOrderWritten: $case', async (row) => {
    const test = await startedRefusing();
    if (row.running) {
      test.activity('working');
    }
    for (const text of row.rows) {
      test.chat.send(ROW_ID, { text, images: [] });
    }
    const queuedBefore = test.sent('queued').length;
    const box: UserMessage | null = row.box
      ? { text: 'box', images: [] }
      : null;

    void test.chat.sendAllNow(ROW_ID, box);

    const written = test.process.calls.flatMap((call) =>
      call.method === 'send' ? [call.text] : [],
    );
    const queuedRows = test.chat
      .sessions()[0]
      .queued.map((queued) => [queued.text, queued.sentEntryId !== null]);
    expect(written).toEqual(row.written);
    expect(queuedRows).toEqual(row.queuedRows);
    expect(test.sent('queued').length - queuedBefore).toBe(row.queueWrites);
    if (row.log !== null) {
      expect(test.logged).toContainEqual(expect.stringMatching(row.log));
    }
  });

  it('notice_AddsEntryKeptBySessions', async () => {
    const test = await started();

    test.chat.notice(ROW_ID, 'Signed out of work', 'info');
    test.chat.notice(ROW_ID, 'Status not read', 'error');

    const notices: ChatEntry[] = [
      {
        kind: 'notice',
        id: 'app-notice-1',
        at: 1000,
        text: 'Signed out of work',
        tone: 'info',
        answersUser: true,
        raw: [],
      },
      {
        kind: 'notice',
        id: 'app-notice-2',
        at: 1000,
        text: 'Status not read',
        tone: 'error',
        answersUser: true,
        raw: [],
      },
    ];
    expect(test.chat.sessions()[0].entries).toEqual(notices);
    expect(test.sent('entry')).toEqual(
      notices.map((entry) => ({ sessionId: ROW_ID, entry })),
    );
  });

  it('unknownSession_ignored', async () => {
    const test = await started();
    const sentBefore = test.messages().length;

    test.chat.send('row-x', { text: 'hi', images: [] });
    test.chat.notice('row-x', 'note', 'info');
    test.chat.interrupt('row-x');
    test.chat.answerPermission('row-x', 'permission-1', {
      allowed: true,
      reason: null,
    });

    expect(test.process.calls).toEqual([]);
    expect(test.messages()).toHaveLength(sentBefore);
  });

  it('setControl_unknownSession_throwsAndSetsNothing', async () => {
    const test = await started();

    expect(() => test.chat.setControl('row-x', 'mode', 'plan')).toThrow(
      'row-x',
    );
    expect(test.process.calls).toEqual([]);
  });

  // The fake process reports `mode` auto, `effort` medium, `model` fake-small
  // and `verbosity` brief.
  const REPORTED_VALUES = {
    mode: 'auto',
    effort: 'medium',
    model: 'fake-small',
    verbosity: 'brief',
  };

  // Breaks if a resting row's pick is dropped by the next start, a permission
  // mode is kept as a pick, a refused pick changes the row, or a running row's
  // pick skips its process.
  it.each([
    {
      given: 'a resting row, model',
      rests: true,
      sessionId: ROW_ID,
      controlId: 'model',
      value: 'fake-large',
      error: null,
      values: { ...REPORTED_VALUES, model: 'fake-large' },
      confirmedPicks: { model: 'fake-large' },
      calls: [],
      nextStart: { mode: 'auto', model: 'fake-large' },
    },
    {
      given: 'a resting row, a permissionMode control',
      rests: true,
      sessionId: ROW_ID,
      controlId: 'mode',
      value: 'plan',
      error: null,
      values: { ...REPORTED_VALUES, mode: 'plan' },
      confirmedPicks: {},
      calls: [],
      nextStart: { mode: 'plan' },
    },
    {
      given: 'a resting row, a control it lacks',
      rests: true,
      sessionId: ROW_ID,
      controlId: 'x',
      value: 'plan',
      error: `session ${ROW_ID} has no control x`,
      values: REPORTED_VALUES,
      confirmedPicks: {},
      calls: [],
      nextStart: { mode: 'auto' },
    },
    {
      given: 'a resting row, a value no choice holds',
      rests: true,
      sessionId: ROW_ID,
      controlId: 'model',
      value: 'z',
      error: 'control model has no choice z',
      values: REPORTED_VALUES,
      confirmedPicks: {},
      calls: [],
      nextStart: { mode: 'auto' },
    },
    {
      given: 'a running idle row',
      rests: false,
      sessionId: ROW_ID,
      controlId: 'effort',
      value: 'high',
      error: null,
      values: { ...REPORTED_VALUES, effort: 'high' },
      confirmedPicks: { effort: 'high' },
      calls: [{ method: 'setControl', id: 'effort', value: 'high' }],
      nextStart: { mode: 'auto', effort: 'high' },
    },
    {
      given: 'a session chat does not hold',
      rests: true,
      sessionId: 'row-x',
      controlId: 'model',
      value: 'fake-large',
      error: 'session row-x is not held',
      values: REPORTED_VALUES,
      confirmedPicks: {},
      calls: [],
      nextStart: { mode: 'auto' },
    },
  ])('pickControl_RunningOrResting: $given', async (row) => {
    const test = setUp();
    test.chat.restore(NOTHING_SAVED, []);
    await test.chat.start({
      harness: FAKE_HARNESS_ID,
      projectDir: PROJECT_DIR,
      profile: 'personal',
      role: null,
    });
    await flush();
    const first = test.harness.processes[0];
    if (row.rests) {
      first.events.ended({ code: 0, error: null });
      await flush();
    }

    let error: string | null = null;
    try {
      test.chat.pickControl(row.sessionId, row.controlId, row.value);
    } catch (thrown) {
      error = (thrown as Error).message;
    }
    await flush();
    const values = Object.fromEntries(
      test.chat
        .sessions()[0]
        .controls.map((control) => [control.id, control.value]),
    );
    const confirmedPicks = test.saved.last()?.sessions[0].confirmedPicks;
    const calls = first.calls.filter((call) => call.method === 'setControl');
    if (!row.rests) {
      first.events.ended({ code: 0, error: null });
    }
    test.chat.send(ROW_ID, { text: 'second', images: [] });
    await flush();

    expect({
      error,
      values,
      confirmedPicks,
      calls,
      nextStart: test.harness.processes.at(-1)?.request.controls,
    }).toEqual({
      error: row.error,
      values: row.values,
      confirmedPicks: row.confirmedPicks,
      calls: row.calls,
      nextStart: row.nextStart,
    });
  });

  it('permission_callAddsAWaitingEntry', async () => {
    const test = await started();
    test.activity('working');

    const decision = await askBash(test);

    expect(test.sent('entry')).toEqual([
      {
        sessionId: ROW_ID,
        entry: {
          kind: 'permission',
          id: 'fake-permission-1',
          at: 1000,
          toolName: 'Bash',
          input: { command: 'ls' },
          summary: 'ls',
          answer: null,
          raw: [{ fake: 'permission', toolUseId: 'tu-1' }],
        },
      },
    ]);
    expect(test.sent('activity').at(-1)).toEqual({
      sessionId: ROW_ID,
      activity: 'waiting',
    });
    expect(decision()).toBe('pending');
  });

  it.each<{
    given: string;
    flag: { unattended?: boolean };
    decision: PermissionDecision | 'pending';
    answers: PermissionDecision[];
    // The answer of each permission card sent: null for one still waiting.
    shown: (PermissionDecision | null)[];
    sentByPrompt: string[];
  }>([
    {
      given: 'unattended: true',
      flag: { unattended: true },
      decision: { allowed: false, reason: UNATTENDED_REASON },
      answers: [{ allowed: false, reason: UNATTENDED_REASON }],
      shown: [{ allowed: false, reason: UNATTENDED_REASON }],
      sentByPrompt: [],
    },
    {
      given: 'unattended absent',
      flag: {},
      decision: 'pending',
      answers: [],
      shown: [null],
      sentByPrompt: ['waiting'],
    },
  ])(
    'permission_LaunchedRow_AnswersByUnattended: $given',
    async ({ flag, decision, answers, shown, sentByPrompt }) => {
      const test = setUp();
      await test.chat.launch({
        projectDir: PROJECT_DIR,
        profile: PROFILES[0].name,
        message: { text: 'go', images: [] },
        ...flag,
      });
      await flush();
      const process = test.harness.processes[0];
      process.events.activity('working');
      const activitiesBefore = test.sent('activity').length;

      const settled = await askBash(test);

      expect(settled()).toEqual(decision);
      expect(permissionAnswers(process).map((call) => call.decision)).toEqual(
        answers,
      );
      expect(
        test.sent('entry').filter((sent) => sent.entry.kind === 'permission'),
      ).toEqual(
        shown.map((answer) => ({
          sessionId: ROW_ID,
          entry: expect.objectContaining({ answer }),
        })),
      );
      expect(
        test
          .sent('activity')
          .slice(activitiesBefore)
          .map((sent) => sent.activity),
      ).toEqual(sentByPrompt);
    },
  );

  it('permission_allow_repliesWithTheInput', async () => {
    const test = await started();
    test.activity('working');
    const decision = await askBash(test);

    test.chat.answerPermission(ROW_ID, 'fake-permission-1', {
      allowed: true,
      reason: null,
    });
    await flush();

    expect(permissionAnswers(test.process)).toEqual([
      {
        method: 'answerPermission',
        requestId: 'fake-permission-1',
        decision: { allowed: true, reason: null },
      },
    ]);
    expect(decision()).toEqual({ allowed: true, reason: null });
    expect(test.sent('entry').at(-1)?.entry).toMatchObject({
      id: 'fake-permission-1',
      answer: { allowed: true, reason: null },
    });
    expect(test.sent('activity').at(-1)).toEqual({
      sessionId: ROW_ID,
      activity: 'working',
    });
  });

  it('permission_deny_defaultAndReason', async () => {
    const test = await started();
    await askBash(test);
    await askBash(test);

    test.chat.answerPermission(ROW_ID, 'fake-permission-1', {
      allowed: false,
      reason: null,
    });
    test.chat.answerPermission(ROW_ID, 'fake-permission-2', {
      allowed: false,
      reason: 'use rg',
    });

    expect(
      permissionAnswers(test.process).map(({ requestId, decision }) => ({
        requestId,
        decision,
      })),
    ).toEqual([
      {
        requestId: 'fake-permission-1',
        decision: { allowed: false, reason: null },
      },
      {
        requestId: 'fake-permission-2',
        decision: { allowed: false, reason: 'use rg' },
      },
    ]);
  });

  it('permission_twoPending_staysWaiting', async () => {
    const test = await started();
    await askBash(test);
    await askBash(test);
    const activitiesBefore = test.sent('activity').length;

    test.chat.answerPermission(ROW_ID, 'fake-permission-1', {
      allowed: true,
      reason: null,
    });
    await flush();

    expect(test.sent('activity')).toHaveLength(activitiesBefore);
    expect(test.chat.sessions()[0].activity).toBe('waiting');
  });

  it('permission_sessionEnds_answersCancelledAndShowsIt', async () => {
    const test = await started();
    const decision = await askBash(test);

    await test.chat.send(ROW_ID, { text: FAKE_END_TEXT, images: [] });
    await flush();

    expect(decision()).toEqual({
      allowed: false,
      reason: FAKE_CANCELLED_REASON,
    });
    expect(test.chat.sessions()[0].entries).toContainEqual(
      expect.objectContaining({
        id: 'fake-permission-1',
        answer: { allowed: false, reason: FAKE_CANCELLED_REASON },
      }),
    );
    expect(test.chat.sessions()[0].activity).not.toBe('waiting');
  });

  it('permission_rowCloses_answersCancelledWithNoEntry', async () => {
    const test = await started();
    const decision = await askBash(test);
    const entriesBefore = test.sent('entry').length;

    test.chat.closed(ROW_ID, 'user');
    await flush();

    expect(decision()).toEqual({
      allowed: false,
      reason: FAKE_CANCELLED_REASON,
    });
    expect(test.sent('entry')).toHaveLength(entriesBefore);
    expect(permissionAnswers(test.process)).toEqual([]);
  });

  it('permission_unknownEntry_ignored', async () => {
    const test = await started();
    const decision = await askBash(test);

    test.chat.answerPermission(ROW_ID, 'fake-permission-9', {
      allowed: true,
      reason: null,
    });
    await flush();

    expect(decision()).toBe('pending');
    expect(permissionAnswers(test.process)).toEqual([]);
    expect(test.logged).toContain(
      'answerPermission for unknown entry fake-permission-9 ignored',
    );
  });

  it('permission_AnswerForAnOldProcess_Ignored', async () => {
    const test = await started();
    test.activity('working');
    await askBash(test);
    await test.chat.clear(ROW_ID);
    await flush();

    test.chat.answerPermission(ROW_ID, 'fake-permission-1', {
      allowed: true,
      reason: null,
    });
    await flush();

    expect(
      test.harness.processes.flatMap((process) => permissionAnswers(process)),
    ).toEqual([]);
    expect(test.logged).toContain(
      'answerPermission for unknown entry fake-permission-1 ignored',
    );
  });
});

describe('createChatSessions saved sessions', () => {
  it('restore_SavedSnapshot_OpensRestingRowsInOrderUnderSavedRowIds', () => {
    const test = setUp();

    test.chat.restore(
      {
        sessions: [
          record('host-a'),
          record('host-b', { rowId: 'kept-row' }),
          record('host-c'),
        ],
        selectedHostSessionId: 'host-b',
      },
      [],
    );

    expect(test.opened.map((info) => info.sessionId)).toEqual([
      'host-a',
      'host-b',
      'host-c',
    ]);
    expect(test.openOptions).toEqual([
      { select: false },
      { select: false, rowId: 'kept-row' },
      { select: false },
    ]);
    expect(test.activated).toEqual(['kept-row']);
    expect(test.chat.sessions().map((state) => state.running)).toEqual([
      false,
      false,
      false,
    ]);
    expect(test.harness.processes).toEqual([]);
    expect(test.harness.pastSessionCalls).toEqual([]);
  });

  it('createChatSessions_KeysAnEarlierRunLeft_DroppedUntilARestoredRowTakesOneBack', () => {
    const test = setUp({ keptRowIds: ['kept-row', 'stale-row'] });
    const keys = () => [
      ...test.store.read(chatSessionSlot, 'test').all().keys(),
    ];
    const afterCreate = keys();

    test.chat.restore(
      {
        sessions: [record('host-b', { rowId: 'kept-row' })],
        selectedHostSessionId: null,
      },
      [],
    );

    expect(afterCreate).toEqual([]);
    expect(keys()).toEqual(['kept-row']);
  });

  it('restore_SavedRowIdHeldByAnotherSession_OpensOnANewRow', () => {
    const test = setUp();
    test.holdRowId('kept-row');

    test.chat.restore(
      {
        sessions: [record('host-b', { rowId: 'kept-row' })],
        selectedHostSessionId: null,
      },
      [],
    );

    expect(test.openOptions).toEqual([{ select: false }]);
    expect(test.chat.sessions().map((state) => state.sessionId)).toEqual([
      'row-1',
    ]);
    expect(test.logged).toContain(
      'session host-b restored on a new row: row kept-row is held',
    );
  });

  it.each([
    {
      given: 'a host id chat holds',
      arrange: async (test: ReturnType<typeof setUp>) => {
        await test.chat.start({
          harness: FAKE_HARNESS_ID,
          projectDir: PROJECT_DIR,
          profile: 'personal',
          role: null,
        });
        await flush();
      },
      saved: ['host-a', 'fake-session-1', 'host-b'],
      opened: [null, 'host-a', 'host-b'],
      logged: 'session fake-session-1 already open; not restored',
    },
    {
      given: 'a host id open on a relay row',
      arrange: (test: ReturnType<typeof setUp>) =>
        test.chat.recordOpenHostId(connected('row-relay', 'host-r')),
      saved: ['host-a', 'host-r', 'host-b'],
      opened: ['host-a', 'host-b'],
      logged: 'session host-r already open; not restored',
    },
    {
      given: 'an open that throws',
      arrange: (test: ReturnType<typeof setUp>) => test.refuseOpen('host-x'),
      saved: ['host-a', 'host-x', 'host-b'],
      opened: ['host-a', 'host-b'],
      logged: 'session host-x not restored: open of host-x refused',
    },
    {
      given: 'a restore after detachAll',
      arrange: (test: ReturnType<typeof setUp>) => test.chat.detachAll(),
      saved: ['host-a', 'host-b'],
      opened: [],
      logged: 'open sessions not restored: chat is stopping',
    },
  ])(
    'restore_RecordNotOpenable_SkippedAndLogged given $given',
    async ({ arrange, saved, opened, logged }) => {
      const test = setUp();
      await arrange(test);

      test.chat.restore(
        {
          sessions: saved.map((hostId) => record(hostId)),
          selectedHostSessionId: null,
        },
        [],
      );

      expect(test.opened.map((info) => info.sessionId)).toEqual(opened);
      expect(test.logged).toContain(logged);
    },
  );

  it.each([
    {
      given: 'a turn running at quit',
      saved: record('host-a', { busy: true }),
      entries: [{ kind: 'notice', tone: 'info' }],
    },
    {
      given: 'a profile missing from settings',
      saved: record('host-a', { profile: 'gone' }),
      entries: [
        {
          kind: 'notice',
          tone: 'error',
          text: expect.stringContaining('gone'),
        },
      ],
    },
    {
      given: 'a harness not registered',
      saved: record('host-a', { harness: 'gone' }),
      entries: [
        {
          kind: 'notice',
          tone: 'info',
          text: 'gone is not loaded. This session waits for it to load again.',
        },
      ],
    },
    {
      given: 'a turn running at quit under a harness not registered',
      saved: record('host-a', { harness: 'gone', busy: true }),
      entries: [
        {
          kind: 'notice',
          tone: 'info',
          text: 'The app quit during this turn. Your next message resumes this session.',
        },
        {
          kind: 'notice',
          tone: 'info',
          text: 'gone is not loaded. This session waits for it to load again.',
        },
      ],
    },
    { given: 'neither', saved: record('host-a'), entries: [] },
  ])(
    'restore_RecordFlags_AddNotices given $given',
    async ({ saved, entries }) => {
      const test = setUp();

      test.chat.restore({ sessions: [saved], selectedHostSessionId: null }, []);
      await flush();

      expect(test.chat.sessions()[0].entries).toEqual(
        entries.map((entry) => expect.objectContaining(entry)),
      );
    },
  );

  it('restore_HarnessNotRegistered_WaitsAndAttachesWhenItRegisters', async () => {
    const test = setUp();
    const gone = createFakeAgentHarness(
      { now: () => 1000 },
      createMemoryFiles(),
      FAKE_MICROTASK_TIMERS,
      { id: 'gone', label: 'Gone', profiles: PROFILES },
    );
    gone.scriptAttach('p1', { outcome: 'process', replay() {} });
    test.sessionHost.setList([hostedP1()]);

    restoreOne(test, hostedRecord({ harness: 'gone' }), [hostedP1()]);

    expect(test.chat.sessions()[0].running).toBe(false);
    expect(noticesOf(test).at(-1)).toEqual({
      kind: 'notice',
      tone: 'info',
      text: 'gone is not loaded. This session waits for it to load again.',
    });

    test.register(gone);
    await test.chat.harnessReturned('gone');
    await flush();

    expect(gone.attachCalls.map((attach) => attach.processId)).toEqual(['p1']);
    expect(test.chat.sessions()[0].running).toBe(true);
    expect(test.harness.attachCalls).toEqual([]);
  });

  it.each([
    {
      given: 'a sent session with saved usage',
      sent: true,
      profile: 'work',
      saved: fakeUsageEvent(2, 1500),
      calls: ['host-a'],
      emitted: [
        {
          sessionId: ROW_ID,
          profileDir: '~/.claude',
          hostSessionId: 'host-a',
          event: fakeUsageEvent(2, 1500),
          replayed: false,
        },
      ],
    },
    {
      given: 'a sent session with none saved',
      sent: true,
      profile: 'work',
      saved: null,
      calls: ['host-a'],
      emitted: [],
    },
    {
      given: 'an unsent session',
      sent: false,
      profile: 'work',
      saved: fakeUsageEvent(2, 1500),
      calls: [],
      emitted: [],
    },
    {
      given: 'a sent session whose profile is missing',
      sent: true,
      profile: 'gone',
      saved: fakeUsageEvent(2, 1500),
      calls: [],
      emitted: [],
    },
  ])(
    'restore_SavedUsage_EmitsItAsTheRowsAgentEvent given $given',
    async ({ sent, profile, saved, calls, emitted }) => {
      const test = setUp();
      test.harness.setLastUsage('host-a', saved);

      test.chat.restore(
        {
          sessions: [record('host-a', { sent, profile })],
          selectedHostSessionId: null,
        },
        [],
      );
      await flush();

      expect(test.harness.lastUsageCalls).toEqual(calls);
      expect(usageEmitted(test.emitted)).toEqual(emitted);
    },
  );

  it.each([
    {
      given: 'the row closed',
      act: (test: ReturnType<typeof setUp>) => test.chat.closed(ROW_ID, 'user'),
    },
    {
      given: 'the row cleared',
      act: (test: ReturnType<typeof setUp>) => test.chat.clear(ROW_ID),
    },
    {
      given: 'chat stopped',
      act: (test: ReturnType<typeof setUp>) => test.chat.detachAll(),
    },
  ])(
    'restore_SavedUsageReadAfterRowGone_EmitsNothing given $given',
    async ({ act }) => {
      const test = setUp();
      test.harness.setLastUsage('host-a', fakeUsageEvent(2, 1500));
      const release = test.harness.holdNextLastUsage();
      test.chat.restore(
        {
          sessions: [record('host-a', { sent: true })],
          selectedHostSessionId: null,
        },
        [],
      );

      act(test);
      release();
      await flush();

      expect(test.harness.lastUsageCalls).toEqual(['host-a']);
      expect(usageEmitted(test.emitted)).toEqual([]);
    },
  );

  it('restore_SavedUsageReadFails_LogsAndEmitsNothing', async () => {
    const test = setUp();
    test.harness.setLastUsage('host-a', fakeUsageEvent(2, 1500));
    test.harness.failNextLastUsage('transcript unreadable');

    test.chat.restore(
      {
        sessions: [record('host-a', { sent: true })],
        selectedHostSessionId: null,
      },
      [],
    );
    await flush();

    expect(test.logged).toContain(
      'saved usage of host-a not read: transcript unreadable',
    );
    expect(usageEmitted(test.emitted)).toEqual([]);
  });

  it.each([{ sent: true }, { sent: false }])(
    'send_RestingRow_StartsProcessWithResumeFromSent (sent $sent)',
    async ({ sent }) => {
      const test = setUp();
      const hostId = PAST_ONE.sessionId;
      test.chat.restore(
        {
          sessions: [record(hostId, { sent, busy: true })],
          selectedHostSessionId: null,
        },
        [],
      );
      expect(test.harness.processes).toEqual([]);

      await test.chat.send(ROW_ID, { text: 'hi', images: [] });

      expect(test.harness.processes.map((process) => process.request)).toEqual([
        {
          processId: `${hostId}-1-1000`,
          sessionId: hostId,
          resume: sent,
          projectDir: '/w/app',
          profileDir: '~/.claude',
          controls: {},
          instructions: [],
          idleCompactMinTokens: null,
          rowId: ROW_ID,
          permissions: 'default',
          role: null,
        },
      ]);
      expect(test.sent('sessionRunning')).toEqual([{ sessionId: ROW_ID }]);
      expect(test.harness.processes[0].calls).toEqual([
        { method: 'send', text: 'hi', imageCount: 0 },
      ]);
      expect(test.logged).toContain(
        `session ${ROW_ID} process started (resume ${sent})`,
      );
    },
  );

  it.each([
    {
      given: 'a new session then a send',
      act: async (chat: ChatSessions) => {
        await chat.start({
          harness: FAKE_HARNESS_ID,
          projectDir: PROJECT_DIR,
          profile: 'personal',
          role: null,
        });
        await chat.send(ROW_ID, { text: 'hi', images: [] });
      },
      sent: true,
    },
    {
      given: 'a launch',
      act: (chat: ChatSessions) =>
        chat.launch({
          projectDir: PROJECT_DIR,
          profile: 'personal',
          message: { text: 'hi', images: [] },
        }),
      sent: true,
    },
    {
      given: 'a new session with no send',
      act: (chat: ChatSessions) =>
        chat.start({
          harness: FAKE_HARNESS_ID,
          projectDir: PROJECT_DIR,
          profile: 'personal',
          role: null,
        }),
      sent: false,
    },
  ])('send_NewSession_SavesSentTrue given $given', async ({ act, sent }) => {
    const test = setUp();
    test.chat.restore(NOTHING_SAVED, []);

    await act(test.chat);
    await flush();

    expect(test.saved.last()?.sessions).toEqual([
      {
        hostSessionId: 'fake-session-1',
        projectDir: PROJECT_DIR,
        harness: FAKE_HARNESS_ID,
        profile: 'personal',
        sent,
        busy: false,
        titles: { ...NO_TITLES, firstMessage: sent ? 'hi' : null },
        processId: 'row-1-1-1000',
        queued: [],
        returned: [],
        launchControls: {},
        launchResume: false,
        launchHeadless: false,
        controls: test.chat.sessions()[0].controls,
        confirmedPicks: {},
        returnedDrops: [],
        activeMs: 0,
        rowId: ROW_ID,
        unattended: false,
        permissions: 'default',
        isTitledAtLaunch: false,
        role: 'worker',
        headless: false,
        instructions: [],
        typed: [],
        owner: null,
        unblockedAt: null,
        pins: { held: [], launch: [], due: false },
        pastHostSessionIds: [],
        approvals: [],
        noteTurn: null,
        swap: null,
      },
    ]);
  });

  it.each([
    { given: 'as launched', clear: false },
    { given: 'after a clear', clear: true },
  ])(
    'save_LaunchedRow_RecordKeepsItsLaunchFlags: $given',
    async ({ clear }) => {
      const test = setUp();
      test.chat.restore(NOTHING_SAVED, []);

      const launchedId = await test.chat.launch({
        projectDir: PROJECT_DIR,
        profile: 'personal',
        message: { text: 'go', images: [] },
        unattended: true,
        instructions: ['own note'],
        owner: 'practice',
      });
      await test.chat.start({
        harness: FAKE_HARNESS_ID,
        projectDir: PROJECT_DIR,
        profile: 'personal',
        role: null,
      });
      await flush();
      if (clear) {
        await test.chat.clear(launchedId);
        await flush();
      }

      expect(
        test.saved
          .last()
          ?.sessions.map(({ unattended, instructions, owner }) => ({
            unattended,
            instructions,
            owner,
          })),
      ).toEqual([
        { unattended: true, instructions: ['own note'], owner: 'practice' },
        { unattended: false, instructions: [], owner: null },
      ]);
    },
  );

  it.each([{ headless: true }, { headless: false }])(
    'setHeadless_HeldRow_PublishesAndSaves: $headless',
    async ({ headless }) => {
      const test = await started();
      test.chat.restore(NOTHING_SAVED, []);
      test.chat.setHeadless(ROW_ID, !headless);

      test.chat.setHeadless(ROW_ID, headless);

      expect(test.chat.isHeadless(ROW_ID)).toBe(headless);
      expect(test.chat.sessions()[0].headless).toBe(headless);
      expect(test.saved.last()?.sessions[0].headless).toBe(headless);
    },
  );

  it('savedSession_LaunchWithStarter_SavesNoStarter', async () => {
    const test = setUp();
    test.chat.restore(NOTHING_SAVED, []);
    await test.chat.launch({
      projectDir: PROJECT_DIR,
      profile: 'personal',
      message: { text: 'go', images: [] },
      startedBy: 'row-starter',
    });

    await flush();

    expect(test.saved.last()?.sessions[0]).not.toHaveProperty('startedBy');
  });

  it('setHeadless_UnknownRow_LogsAndChangesNothing', async () => {
    const test = await started();
    test.chat.restore(NOTHING_SAVED, []);
    const savesBefore = test.saved.saves();

    test.chat.setHeadless('row-unknown', true);

    expect(test.logged).toContain(
      'setHeadless for unknown session row-unknown ignored',
    );
    expect(test.saved.saves()).toBe(savesBefore);
    expect(test.chat.isHeadless('row-unknown')).toBe(false);
  });

  it.each([
    {
      given: 'a launch with unattended: true',
      open: (test: ReturnType<typeof setUp>) =>
        test.chat.launch({
          projectDir: PROJECT_DIR,
          profile: 'personal',
          message: { text: 'go', images: [] },
          unattended: true,
        }),
      expected: true,
    },
    {
      given: 'a restored unattended row',
      open: (test: ReturnType<typeof setUp>) => {
        restoreOne(test, record('host-a', { unattended: true }), []);
        return ROW_ID;
      },
      expected: true,
    },
    {
      given: 'a plain start',
      open: (test: ReturnType<typeof setUp>) =>
        test.chat.start({
          harness: FAKE_HARNESS_ID,
          projectDir: PROJECT_DIR,
          profile: 'personal',
          role: null,
        }),
      expected: false,
    },
    {
      given: 'an unknown id',
      open: () => 'row-unknown',
      expected: false,
    },
  ])('isUnattended reads the held flag: $given', async ({ open, expected }) => {
    const test = setUp();

    const sessionId = await open(test);
    await flush();

    expect(test.chat.isUnattended(sessionId)).toBe(expected);
  });

  // The flag at the last process start, whatever it was set to since.
  it.each([
    { given: 'turned on, not cleared', clears: false, expected: false },
    { given: 'turned on, then cleared', clears: true, expected: true },
  ])(
    'launchedHeadless_FlagSetAfterTheStart_KeepsTheStartsFlag: $given → $expected',
    async ({ clears, expected }) => {
      const test = await started();
      test.chat.restore(NOTHING_SAVED, []);
      test.chat.setHeadless(ROW_ID, true);

      if (clears) {
        await test.chat.clear(ROW_ID);
        await flush();
      }

      expect(test.chat.launchedHeadless(ROW_ID)).toBe(expected);
      expect(test.saved.last()?.sessions[0].launchHeadless).toBe(expected);
    },
  );

  it('clear_HeadlessRow_KeepsHeadless', async () => {
    const test = await started();
    test.chat.setHeadless(ROW_ID, true);

    await test.chat.clear(ROW_ID);
    await flush();

    expect(test.chat.isHeadless(ROW_ID)).toBe(true);
    expect(test.chat.launchedHeadless(ROW_ID)).toBe(true);
    expect(test.chat.sessions()[0].headless).toBe(true);
  });

  // Breaks if a clear drops the row's launch permissions, so a permissive
  // worker's next process asks for every permission.
  it('clear_PermissiveRow_KeepsPermissions', async () => {
    const test = setUp();
    test.chat.restore(NOTHING_SAVED, []);
    const sessionId = await test.chat.launch({
      projectDir: PROJECT_DIR,
      profile: 'personal',
      message: { text: 'go', images: [] },
      permissions: 'auto',
    });
    await flush();

    await test.chat.clear(sessionId);
    await flush();

    expect(startsOf(test).map((start) => start.request.permissions)).toEqual([
      'auto',
      'auto',
    ]);
    expect(test.saved.last()?.sessions[0].permissions).toBe('auto');
  });

  it('start_OpensTheRowNotHeadless', async () => {
    const test = setUp();

    const sessionId = await test.chat.start({
      harness: FAKE_HARNESS_ID,
      projectDir: PROJECT_DIR,
      profile: 'personal',
      role: null,
    });
    await flush();

    expect(test.chat.isHeadless(sessionId)).toBe(false);
    expect(test.chat.launchedHeadless(sessionId)).toBe(false);
    expect(test.chat.sessions()[0].headless).toBe(false);
  });

  it.each([
    { given: 'headless: true', flag: { headless: true }, expected: true },
    { given: 'headless absent', flag: {}, expected: false },
  ])(
    'launch_HeadlessRequest_OpensTheRowHeadless: $given → $expected',
    async ({ flag, expected }) => {
      const test = setUp();

      const sessionId = await test.chat.launch({
        projectDir: PROJECT_DIR,
        profile: 'personal',
        message: { text: 'go', images: [] },
        ...flag,
      });
      await flush();

      expect(test.chat.isHeadless(sessionId)).toBe(expected);
      expect(test.chat.launchedHeadless(sessionId)).toBe(expected);
      expect(test.chat.sessions()[0].headless).toBe(expected);
    },
  );

  it.each([
    {
      given: 'headless: true',
      flag: { headless: true },
      list: [],
      expected: true,
    },
    { given: 'headless absent', flag: {}, list: [], expected: false },
    {
      given: 'headless: true, its process running here',
      flag: { headless: true },
      list: [{ ...HOSTED_PAST_ONE }],
      expected: true,
    },
  ])(
    'resume_HeadlessRequest_OpensTheRowHeadless: $given → $expected',
    async ({ flag, list, expected }) => {
      const test = setUp({
        sessionHost: { list: () => Promise.resolve(list) },
      });
      test.harness.scriptAttach(HOSTED_PAST_ONE.id, {
        outcome: 'process',
        turns: 0,
        replay() {},
      });

      const sessionId = await test.chat.resume({
        projectDir: '/w/app',
        profile: 'work',
        hostSessionId: PAST_ONE.sessionId,
        title: PAST_ONE.title,
        ...flag,
      });
      await flush();

      expect(test.chat.isHeadless(sessionId)).toBe(expected);
      expect(test.chat.launchedHeadless(sessionId)).toBe(expected);
      expect(test.chat.sessions()[0].headless).toBe(expected);
    },
  );

  it.each([
    {
      given: 'saved headless',
      saved: hostedRecord({ headless: true, launchHeadless: true }),
      hosted: [],
      expected: { headless: true, launched: true },
    },
    {
      given: 'turned off after a headless start, its process attached',
      saved: hostedRecord({ headless: false, launchHeadless: true }),
      hosted: [hostedP1()],
      expected: { headless: false, launched: true },
    },
  ])(
    'restore_SavedHeadless_RestoresTheFlagAndTheLaunchFlag: $given',
    async ({ saved, hosted, expected }) => {
      const test = setUp();
      test.harness.scriptAttach('p1', {
        outcome: 'process',
        turns: 0,
        replay() {},
      });

      restoreOne(test, saved, hosted);
      await flush();

      expect(test.chat.isHeadless(ROW_ID)).toBe(expected.headless);
      expect(test.chat.launchedHeadless(ROW_ID)).toBe(expected.launched);
      expect(test.chat.sessions()[0].headless).toBe(expected.headless);
    },
  );

  it.each([
    {
      given: 'headless set, then clear',
      flags: [true],
      expected: ['registered', HEADLESS_NOTE],
    },
    {
      given: 'never headless, then clear',
      flags: [],
      expected: ['registered'],
    },
    {
      given: 'headless set and turned off, then clear',
      flags: [true, false],
      expected: ['registered'],
    },
  ])(
    'start_HeadlessRow_CarriesTheHeadlessNote: $given',
    async ({ flags, expected }) => {
      const test = setUp();
      test.chat.addInstructions('registered');
      const sessionId = await test.chat.start({
        harness: FAKE_HARNESS_ID,
        projectDir: PROJECT_DIR,
        profile: 'personal',
        role: null,
      });
      await flush();

      for (const headless of flags) {
        test.chat.setHeadless(sessionId, headless);
      }
      await test.chat.clear(sessionId);
      await flush();

      expect(test.harness.processes.at(-1)?.request.instructions).toEqual(
        expected,
      );
    },
  );

  it.each([
    { headless: true, expected: ['registered', HEADLESS_NOTE] },
    { headless: false, expected: ['registered'] },
  ])(
    'attach_HeadlessRestoredRow_CarriesTheHeadlessNote: $headless',
    async ({ headless, expected }) => {
      const test = setUp();
      test.chat.addInstructions('registered');
      test.harness.scriptAttach('p1', {
        outcome: 'process',
        turns: 0,
        replay() {},
      });

      restoreOne(test, hostedRecord({ headless }), [hostedP1()]);
      await flush();

      expect(test.harness.attachCalls).toHaveLength(1);
      expect(test.harness.attachCalls[0].instructions).toEqual(expected);
    },
  );

  // Breaks if a restore drops the saved permissions, so a relaunch's next
  // start launches the row normally.
  it('restore_PermissiveRow_NextStartIsPermissive', async () => {
    const test = setUp();
    restoreOne(test, record('host-a', { permissions: 'auto' }), []);

    await test.chat.send(ROW_ID, { text: 'hi', images: [] });
    await flush();

    expect(startsOf(test).map((start) => start.request.permissions)).toEqual([
      'auto',
    ]);
  });

  // Breaks if the re-attach of a live permissive process passes 'default'.
  it('restore_PermissiveRowLiveInHost_AttachIsPermissive', async () => {
    const test = setUp();
    test.harness.scriptAttach('p1', {
      outcome: 'process',
      turns: 0,
      replay() {},
    });

    restoreOne(test, hostedRecord({ permissions: 'auto' }), [hostedP1()]);
    await flush();

    expect(test.harness.attachCalls).toHaveLength(1);
    expect(test.harness.attachCalls[0].permissions).toBe('auto');
  });

  // Breaks if a clear or a process restart drops the row's role.
  it('clear_RoleRow_KeepsTheRoleAtEachStart', async () => {
    const test = setUp({ rolesFolder: '/roles', roles: { manager: null } });
    test.chat.restore(NOTHING_SAVED, []);
    const sessionId = await test.chat.launch({
      projectDir: PROJECT_DIR,
      profile: 'personal',
      message: { text: 'go', images: [] },
      role: 'manager',
    });
    await flush();

    await test.chat.clear(sessionId);
    await flush();
    startsOf(test)[1].events.ended({ code: 0, error: null });
    await test.chat.send(sessionId, { text: 'again', images: [] });
    await flush();

    expect(startsOf(test).map((start) => start.request.role?.name)).toEqual([
      'manager',
      'manager',
      'manager',
    ]);
    expect(test.saved.last()?.sessions[0].role).toBe('manager');
  });

  // Breaks if a relaunch's restore drops the saved role, or a record saved
  // without one runs as no role instead of the default.
  it.each([
    { saved: 'manager', expected: 'manager' },
    { saved: null, expected: 'worker' },
  ])(
    'restore_SavedRole_NextStartRunsAsIt ($saved)',
    async ({ saved, expected }) => {
      const test = setUp({
        rolesFolder: '/roles',
        roles: { manager: null, worker: null },
      });
      restoreOne(test, record('host-a', { role: saved }), []);

      await test.chat.send(ROW_ID, { text: 'hi', images: [] });
      await flush();

      expect(startsOf(test).map((start) => start.request.role?.name)).toEqual([
        expected,
      ]);
    },
  );

  // Breaks if an attach resolves the role otherwise than a start does, or
  // logs a role the folder lacks.
  it.each([
    {
      saved: 'manager',
      role: { name: 'manager', folder: '/roles/manager' },
      instructions: ['manager rules'],
    },
    { saved: 'ghost', role: null, instructions: [] },
  ])(
    'restore_RoleRowLiveInHost_AttachCarriesTheRole ($saved)',
    async ({ saved, role, instructions }) => {
      const test = setUp({
        rolesFolder: '/roles',
        roles: { manager: 'manager rules' },
      });
      test.harness.scriptAttach('p1', {
        outcome: 'process',
        turns: 0,
        replay() {},
      });

      restoreOne(test, hostedRecord({ role: saved }), [hostedP1()]);
      await flush();

      const [attach] = test.harness.attachCalls;
      expect({
        role: attach.role,
        instructions: attach.instructions,
        logged: test.logged.filter((line) => line.startsWith('role ')),
      }).toEqual({ role, instructions, logged: [] });
    },
  );

  it('restore_UnattendedRecord_DeniesPermissionAtOnce', async () => {
    const test = setUp();
    test.chat.restore(
      {
        sessions: [record('host-a', { unattended: true })],
        selectedHostSessionId: null,
      },
      [],
    );
    await test.chat.send(ROW_ID, { text: 'hi', images: [] });
    await flush();

    const decision = await askBash(test);

    const unattended = { allowed: false, reason: UNATTENDED_REASON };
    expect(decision()).toEqual(unattended);
    expect(
      permissionAnswers(test.harness.processes[0]).map((call) => call.decision),
    ).toEqual([unattended]);
    expect(
      test
        .sent('entry')
        .filter((sent) => sent.entry.kind === 'permission')
        .map((sent) => (sent.entry as { answer: unknown }).answer),
    ).toEqual([unattended]);
  });

  it.each([
    {
      given: 'resting, then a send',
      processId: null,
      hosted: [],
      instructionsOf: (test: ReturnType<typeof setUp>) =>
        test.harness.processes[0].request.instructions,
    },
    {
      given: 'running here',
      processId: 'p1',
      hosted: [hostedP1()],
      instructionsOf: (test: ReturnType<typeof setUp>) =>
        test.harness.attachCalls[0].instructions,
    },
  ])(
    'restore_RecordWithInstructionsAndOwner_ReopensWithBoth: $given',
    async ({ processId, hosted, instructionsOf }) => {
      const test = setUp();
      test.harness.scriptAttach('p1', {
        outcome: 'process',
        turns: 0,
        replay() {},
      });
      test.chat.addInstructions('global note');

      test.chat.restore(
        {
          sessions: [
            record('host-a', {
              instructions: ['own note'],
              owner: 'practice',
              processId,
            }),
          ],
          selectedHostSessionId: null,
        },
        hosted,
      );
      if (processId === null) {
        await test.chat.send(ROW_ID, { text: 'hi', images: [] });
      }
      await flush();

      expect(test.openOptions).toEqual([{ select: false, owner: 'practice' }]);
      expect(instructionsOf(test)).toEqual(['global note', 'own note']);
    },
  );

  it('save_BeforeRestore_WritesNothing', async () => {
    const test = setUp();
    await test.chat.start({
      harness: FAKE_HARNESS_ID,
      projectDir: PROJECT_DIR,
      profile: 'personal',
      role: null,
    });
    test.chat.send(ROW_ID, { text: 'hi', images: [] });
    await flush();
    expect(test.saved.saves()).toBe(0);

    test.chat.restore(
      {
        sessions: [record('host-a')],
        selectedHostSessionId: null,
      },
      [],
    );

    expect(
      test.saved.last()?.sessions.map((saved) => saved.hostSessionId),
    ).toEqual(['fake-session-1', 'host-a']);
  });

  it.each([
    {
      given: 'a missing profile',
      saved: record('host-a', { profile: 'gone', sent: true }),
      startFailure: null,
      error: 'gone',
    },
    {
      given: 'a harness start that throws',
      saved: record('host-a', { sent: true }),
      startFailure: 'spawn failed',
      error: 'spawn failed',
    },
  ])(
    'send_RestingRowThatCannotStart_RejectsAndStaysResting given $given',
    async ({ saved, startFailure, error }) => {
      const test = setUp();
      test.chat.restore({ sessions: [saved], selectedHostSessionId: null }, []);
      if (startFailure !== null) {
        test.harness.failNextStart(startFailure);
      }

      await expect(
        test.chat.send(ROW_ID, { text: 'hi', images: [] }),
      ).rejects.toThrow(error);
      expect(test.harness.processes).toEqual([]);
      expect(test.chat.sessions()[0].running).toBe(false);
      expect(test.chat.sessions()[0].queued).toEqual([]);
      expect(test.sent('sessionRested')).toEqual([]);
    },
  );

  it.each([
    {
      given: 'a resting row',
      open: (chat: ChatSessions) =>
        chat.restore(
          {
            sessions: [record('host-a')],
            selectedHostSessionId: null,
          },
          [],
        ),
    },
    {
      given: 'a running row',
      open: (chat: ChatSessions) => {
        chat.restore(NOTHING_SAVED, []);
        chat.start({
          harness: FAKE_HARNESS_ID,
          projectDir: PROJECT_DIR,
          profile: 'personal',
          role: null,
        });
      },
    },
  ])('closed_Row_DropsItsRecord given $given', async ({ open }) => {
    const test = setUp();
    open(test.chat);
    await flush();
    expect(test.saved.last()?.sessions).toHaveLength(1);

    test.chat.closed(ROW_ID, 'user');

    expect(test.saved.last()?.sessions).toEqual([]);
  });

  it('detachAll_ThenExits_SavesNothingAndSendsNothing', async () => {
    const test = setUp();
    test.chat.restore(NOTHING_SAVED, []);
    await test.chat.start({
      harness: FAKE_HARNESS_ID,
      projectDir: PROJECT_DIR,
      profile: 'personal',
      role: null,
    });
    await flush();
    const { events } = test.harness.processes[0];
    events.activity('working');
    await test.chat.send(ROW_ID, { text: 'a', images: [] });
    const messagesBefore = test.messages().length;

    test.chat.detachAll();
    const savesBefore = test.saved.saves();
    events.activity('idle');
    events.ended({ code: 0, error: null });
    await flush();

    expect(test.saved.saves()).toBe(savesBefore);
    expect(test.messages().length).toBe(messagesBefore);
    expect(test.saved.last()?.sessions[0].busy).toBe(true);
    expect(test.saved.last()?.sessions[0].queued).toEqual([
      { text: 'a', images: [] },
    ]);
  });

  it('activity_IdleFlip_SavesBusy', async () => {
    const test = setUp();
    test.chat.restore(NOTHING_SAVED, []);
    await test.chat.start({
      harness: FAKE_HARNESS_ID,
      projectDir: PROJECT_DIR,
      profile: 'personal',
      role: null,
    });
    await flush();
    const { events } = test.harness.processes[0];

    events.activity('working');
    const busyWhileWorking = test.saved.last()?.sessions[0].busy;
    events.activity('idle');

    expect(busyWhileWorking).toBe(true);
    expect(test.saved.last()?.sessions[0].busy).toBe(false);
  });

  it.each([
    {
      given: 'a resting row',
      hosted: [],
      fields: {},
      before: null,
      ids: [
        `history:${PAST_ONE.sessionId}-user`,
        `history:${PAST_ONE.sessionId}-assistant`,
      ],
    },
    {
      given: 'an attached row',
      hosted: [{ id: 'p1', startedAt: 5000, running: true, current: true }],
      fields: { processId: 'p1' },
      before: 5000,
      ids: [],
    },
  ])(
    'loadHistory_PendingRow_PrependsOnce given $given',
    async ({ hosted, fields, before, ids }) => {
      const test = setUp();
      test.harness.scriptAttach('p1', {
        outcome: 'process',
        turns: 0,
        replay() {},
      });
      const hostId = PAST_ONE.sessionId;
      test.chat.restore(
        {
          sessions: [record(hostId, { sent: true, busy: true, ...fields })],
          selectedHostSessionId: null,
        },
        hosted,
      );
      await flush();

      await test.chat.loadHistory(ROW_ID);
      await test.chat.loadHistory(ROW_ID);

      expect(test.chat.sessions()[0].entries.map((entry) => entry.id)).toEqual(
        ids,
      );
      expect(
        test
          .sent('entries')
          .map(({ sessionId, entries }) => [
            sessionId,
            entries.map((entry) => entry.id),
          ]),
      ).toEqual([[ROW_ID, ids]]);
      expect(
        test.harness.pastSessionCalls
          .filter((call) => call.method === 'history')
          .map((call) => call.before),
      ).toEqual([before]);
    },
  );

  it.each([
    {
      given: 'a row never sent to',
      saved: record(PAST_ONE.sessionId),
      arrange: () => {},
      historyCalls: 0,
      entries: [],
    },
    {
      given: 'a failed read',
      saved: record(PAST_ONE.sessionId, { sent: true }),
      arrange: (test: ReturnType<typeof setUp>) =>
        test.harness.failNextHistory('disk gone'),
      historyCalls: 1,
      entries: [
        {
          sessionId: ROW_ID,
          entries: [
            expect.objectContaining({
              kind: 'notice',
              tone: 'error',
              text: 'Earlier conversation not read: disk gone',
            }),
          ],
        },
      ],
    },
  ])(
    'loadHistory_RowWithNothingToRead_SendsNoHistory given $given',
    async ({ saved, arrange, historyCalls, entries }) => {
      const test = setUp();
      test.chat.restore({ sessions: [saved], selectedHostSessionId: null }, []);
      arrange(test);

      await test.chat.loadHistory(ROW_ID);

      expect(
        test.harness.pastSessionCalls.filter(
          (call) => call.method === 'history',
        ),
      ).toHaveLength(historyCalls);
      expect(test.sent('entries')).toEqual(entries);
    },
  );

  // Breaks: a mail turn's reply, which a chat-only row draws nowhere, reaching no listener after a relaunch.
  it('loadHistory_MailTurn_EmitsItsReply', async () => {
    const test = setUp();
    test.chat.restore(
      {
        sessions: [record(PAST_ONE.sessionId, { sent: true })],
        selectedHostSessionId: null,
      },
      [],
    );
    await flush();
    test.harness.history = () =>
      Promise.resolve([
        userEntry('history:u1', MAIL_FROM_PLANNER),
        assistant('history:a1', 'Filed.'),
      ]);

    await test.chat.loadHistory(ROW_ID);

    expect(emittedOf(test, 'historyRead')).toEqual([
      {
        sessionId: ROW_ID,
        mailTurnReplies: [{ mailIds: [3], reply: 'Filed.' }],
      },
    ]);
  });

  // Breaks: the export resolving while another caller's read is still in flight, before its entries land.
  it('loadHistoryWhenReadable_ReadAlreadyRunning_ResolvesAfterTheEntriesLand', async () => {
    const test = setUp();
    const hostId = PAST_ONE.sessionId;
    test.chat.restore(
      {
        sessions: [record(hostId, { sent: true })],
        selectedHostSessionId: null,
      },
      [],
    );
    await flush();
    const gate = Promise.withResolvers<void>();
    const history = test.harness.history;
    test.harness.history = async (...args) => {
      await gate.promise;
      return history(...args);
    };

    const firstRead = test.chat.loadHistory(ROW_ID);
    let secondLoad: HistoryLoad | null = null;
    const secondRead = test.chat
      .loadHistoryWhenReadable(ROW_ID)
      .then((load) => {
        secondLoad = load;
      });
    await flush();

    expect(secondLoad).toBeNull();

    gate.resolve();
    await secondRead;
    const idsAfterSecond = test.chat
      .sessions()[0]
      .entries.map((entry) => entry.id);
    await firstRead;

    expect(secondLoad).toEqual({ kind: 'read' });
    expect(idsAfterSecond).toEqual([
      `history:${PAST_ONE.sessionId}-user`,
      `history:${PAST_ONE.sessionId}-assistant`,
    ]);
  });

  // Breaks: a wait for a row that cannot read yet resolving before its cause clears, or never once it has, so
  // auto-retro holds the restored retro row busy forever.
  it.each([
    {
      given: 'its harness left',
      arrange: (test: ReturnType<typeof setUp>) => {
        restoreOne(test, record(PAST_ONE.sessionId, { sent: true }), []);
        test.leave(FAKE_HARNESS_ID);
      },
      clear: (test: ReturnType<typeof setUp>) => {
        test.register(test.harness);
        return test.chat.harnessReturned(FAKE_HARNESS_ID);
      },
    },
    {
      given: 'its profile is missing',
      arrange: (test: ReturnType<typeof setUp>) =>
        restoreOne(
          test,
          record(PAST_ONE.sessionId, { sent: true, profile: 'gone' }),
          [],
        ),
      clear: (test: ReturnType<typeof setUp>) => {
        test.setProfiles([
          ...PROFILES,
          { name: 'gone', configDir: '/Users/u/.claude-gone' },
        ]);
        test.chat.harnessRefreshed(FAKE_HARNESS_ID);
      },
    },
    {
      given: 'the session host refused its list',
      arrange: (test: ReturnType<typeof setUp>) => {
        restoreOne(test, hostedRecord({ sent: true }), null);
        test.sessionHost.failList('no host');
      },
      clear: (test: ReturnType<typeof setUp>) => {
        test.sessionHost.failList(null);
        test.sessionHost.setList([hostedP1({ running: false })]);
        test.sessionHost.connectAgain();
      },
    },
    {
      given: 'the session host let its list time out on a link that stays up',
      arrange: (test: ReturnType<typeof setUp>) => {
        restoreOne(test, hostedRecord({ sent: true }), null);
        test.sessionHost.failList('the session host did not answer its list');
      },
      clear: (test: ReturnType<typeof setUp>) => {
        test.sessionHost.failList(null);
        test.sessionHost.setList([hostedP1({ running: false })]);
        test.retryTimers.runAfter(HOST_LIST_RETRY_MS);
      },
    },
  ])(
    'loadHistoryWhenReadable_RowThatCannotReadYet_ResolvesReadOnceItsCauseClears given $given',
    async ({ arrange, clear }) => {
      const test = setUp();
      arrange(test);
      let load: HistoryLoad | null = null;
      const waiting = test.chat
        .loadHistoryWhenReadable(ROW_ID)
        .then((loaded) => {
          load = loaded;
        });
      await flush();

      expect(load).toBeNull();
      expect(historyCallsOf(test)).toEqual([]);

      await clear(test);
      await waiting;

      expect(load).toEqual({ kind: 'read' });
      expect(historyCallsOf(test)).toHaveLength(1);
    },
  );

  // Breaks: a wait for a row the user closed never resolving.
  it('loadHistoryWhenReadable_RowClosedWhileWaiting_ResolvesGone', async () => {
    const test = setUp();
    restoreOne(
      test,
      record(PAST_ONE.sessionId, { sent: true, profile: 'gone' }),
      [],
    );
    const waiting = test.chat.loadHistoryWhenReadable(ROW_ID);
    await flush();

    test.chat.closed(ROW_ID, 'user');

    expect(await waiting).toEqual({ kind: 'gone' });
    expect(historyCallsOf(test)).toEqual([]);
  });

  it('loadHistory_ProfileMissing_ReadsOnceItIsBack', async () => {
    const test = setUp();
    test.chat.restore(
      {
        sessions: [record(PAST_ONE.sessionId, { sent: true, profile: 'gone' })],
        selectedHostSessionId: null,
      },
      [],
    );
    const historyCalls = () =>
      test.harness.pastSessionCalls.filter((call) => call.method === 'history');

    await test.chat.loadHistory(ROW_ID);
    const callsWhileMissing = historyCalls().length;
    test.setProfiles([
      ...PROFILES,
      { name: 'gone', configDir: '/Users/u/.claude-gone' },
    ]);
    await test.chat.loadHistory(ROW_ID);

    expect(callsWhileMissing).toBe(0);
    expect(historyCalls()).toHaveLength(1);
    expect(
      test
        .sent('entries')
        .map(({ entries }) => entries.map((entry) => entry.id)),
    ).toEqual([
      [
        `history:${PAST_ONE.sessionId}-user`,
        `history:${PAST_ONE.sessionId}-assistant`,
        'app-notice-1',
      ],
    ]);
  });

  it.each([
    {
      given: 'a read that succeeds',
      historyFailure: null,
      historyIds: [
        `history:${PAST_ONE.sessionId}-user`,
        `history:${PAST_ONE.sessionId}-assistant`,
      ],
    },
    {
      given: 'a read that fails',
      historyFailure: 'disk gone',
      historyIds: ['history:unread'],
    },
  ])(
    'send_RowWithHistoryPending_ReadsItBeforeTheStart given $given',
    async ({ historyFailure, historyIds }) => {
      const test = setUp();
      test.chat.restore(
        {
          sessions: [record(PAST_ONE.sessionId, { sent: true })],
          selectedHostSessionId: null,
        },
        [],
      );
      if (historyFailure !== null) {
        test.harness.failNextHistory(historyFailure);
      }
      const historyCalls = () =>
        test.harness.pastSessionCalls.filter(
          (call) => call.method === 'history',
        );

      const sending = test.chat.send(ROW_ID, { text: 'hi', images: [] });
      const startsDuringRead = test.harness.processes.length;
      await sending;
      await flush();
      await test.chat.loadHistory(ROW_ID);

      expect(startsDuringRead).toBe(0);
      expect(test.harness.processes[0].calls).toEqual([
        { method: 'send', text: 'hi', imageCount: 0 },
      ]);
      expect(historyCalls()).toHaveLength(1);
      expect(test.chat.sessions()[0].entries.map((entry) => entry.id)).toEqual([
        ...historyIds,
        'user-1',
        'assistant-1',
        'result-1',
      ]);
      expect(test.sent('entries')).toHaveLength(1);
    },
  );

  it('send_TwoSendsOnOnePendingRead_StartOneProcessInOrder', async () => {
    const test = setUp();
    test.chat.restore(
      {
        sessions: [record(PAST_ONE.sessionId, { sent: true })],
        selectedHostSessionId: null,
      },
      [],
    );

    const first = test.chat.send(ROW_ID, { text: 'first', images: [] });
    const second = test.chat.send(ROW_ID, { text: 'second', images: [] });
    await Promise.all([first, second]);

    expect(test.harness.processes).toHaveLength(1);
    expect(test.harness.processes[0].calls).toEqual([
      { method: 'send', text: 'first', imageCount: 0 },
      { method: 'send', text: 'second', imageCount: 0 },
    ]);
  });

  // Breaks if a send to a resting row waits on the roles refresh on its own,
  // so sends made while it is pending reach the agent out of call order.
  it('send_TwoSendsWhileRefreshPending_QueueAndWriteInCallOrder', async () => {
    const test = setUp();
    test.chat.restore(
      {
        sessions: [record(PAST_ONE.sessionId, { sent: true })],
        selectedHostSessionId: null,
      },
      [],
    );
    const release = test.holdRefreshes();

    const first = test.chat.send(ROW_ID, { text: 'first', images: [] });
    const second = test.chat.send(ROW_ID, { text: 'second', images: [] });
    await flush();
    expect(test.harness.processes).toEqual([]);
    expect(test.chat.sessions()[0].queued.map((row) => row.text)).toEqual([
      'first',
      'second',
    ]);
    release();
    await Promise.all([first, second]);

    expect(test.harness.processes).toHaveLength(1);
    expect(test.harness.processes[0].calls).toEqual([
      { method: 'send', text: 'first', imageCount: 0 },
      { method: 'send', text: 'second', imageCount: 0 },
    ]);
  });

  const sendHi = (test: ReturnType<typeof setUp>) =>
    test.chat.send(ROW_ID, { text: 'hi', images: [] });
  const clearRow = (test: ReturnType<typeof setUp>) => test.chat.clear(ROW_ID);
  const closeRow = (test: ReturnType<typeof setUp>) =>
    test.chat.closed(ROW_ID, 'user');
  const detach = (test: ReturnType<typeof setUp>) => test.chat.detachAll();
  it.each([
    {
      given: 'a send, then the row closed',
      start: sendHi,
      duringRead: closeRow,
      logged: `send for session ${ROW_ID} closed while starting; its message closed with the row`,
      queued: [] as string[],
      savedQueued: [] as string[],
    },
    {
      given: 'a send, then detachAll',
      start: sendHi,
      duringRead: detach,
      logged: `send for session ${ROW_ID} left queued: chat is stopping`,
      queued: ['hi'],
      savedQueued: ['hi'],
    },
    {
      given: 'a clear, then the row closed',
      start: clearRow,
      duringRead: closeRow,
      logged: `session ${ROW_ID} cleared with no process started`,
      queued: [],
      savedQueued: [],
    },
    {
      given: 'a clear, then detachAll',
      start: clearRow,
      duringRead: detach,
      logged: `session ${ROW_ID} cleared with no process started`,
      queued: [],
      savedQueued: [],
    },
  ])(
    'restingStart_RowWithHistoryPending_StoppedDuringRead_StartsNothing given $given',
    async ({ start, duringRead, logged, queued, savedQueued }) => {
      const test = setUp();
      test.chat.restore(
        {
          sessions: [record(PAST_ONE.sessionId, { sent: true })],
          selectedHostSessionId: null,
        },
        [],
      );

      const starting = start(test);
      duringRead(test);
      await starting;
      await flush();

      expect(test.harness.processes).toEqual([]);
      expect(test.logged).toContain(logged);
      expect(
        test.logged.filter((line) => line.startsWith('conversation cleared')),
      ).toEqual([]);
      expect(
        test.chat.sessions().flatMap((row) => row.queued.map((q) => q.text)),
      ).toEqual(queued);
      expect(
        test.saved
          .last()
          ?.sessions.flatMap((saved) => saved.queued.map((q) => q.text)),
      ).toEqual(savedQueued);
    },
  );

  it('resume_DetachedWhileReading_RejectsAndOpensNothing', async () => {
    const test = setUp();
    const hostId = PAST_ONE.sessionId;

    const resuming = test.chat.resume({
      projectDir: '/w/app',
      profile: 'work',
      hostSessionId: hostId,
      title: PAST_ONE.title,
    });
    test.chat.detachAll();

    await expect(resuming).rejects.toThrow(hostId);
    expect(test.opened).toEqual([]);
    expect(test.harness.processes).toEqual([]);
  });

  it.each([
    {
      case: 'the row closed',
      stop: (test: ReturnType<typeof setUp>) =>
        test.chat.closed(ROW_ID, 'user'),
    },
    {
      case: 'detachAll',
      stop: (test: ReturnType<typeof setUp>) => void test.chat.detachAll(),
    },
  ])(
    'loadHistory_StoppedWhileReading_SendsNothing ($case)',
    async ({ stop }) => {
      const test = setUp();
      test.chat.restore(
        {
          sessions: [record(PAST_ONE.sessionId, { sent: true })],
          selectedHostSessionId: null,
        },
        [],
      );

      const reading = test.chat.loadHistory(ROW_ID);
      stop(test);
      await reading;

      expect(test.sent('entries')).toEqual([]);
    },
  );

  it.each([
    {
      given: 'a start',
      open: (chat: ChatSessions) =>
        chat.start({
          harness: FAKE_HARNESS_ID,
          projectDir: PROJECT_DIR,
          profile: 'personal',
          role: null,
        }),
      selected: 'fake-session-1',
    },
    {
      given: 'a launch',
      open: (chat: ChatSessions) =>
        chat.launch({
          projectDir: PROJECT_DIR,
          profile: 'personal',
          message: { text: 'hi', images: [] },
        }),
      selected: null,
    },
  ])(
    'selected_RowChatOpens_SavedWhenOpenedSelected given $given',
    async ({ open, selected }) => {
      const test = setUp();
      test.chat.restore(NOTHING_SAVED, []);

      open(test.chat);
      await flush();

      expect(test.saved.last()?.selectedHostSessionId).toBe(selected);
    },
  );

  it('selected_ChatRowThenOtherRow_KeepsLastChatSelection', () => {
    const test = setUp();
    test.chat.restore(
      {
        sessions: [record('host-a'), record('host-b')],
        selectedHostSessionId: null,
      },
      [],
    );

    test.chat.selected('row-1');
    test.chat.selected('row-2');
    test.chat.selected('row-relay');
    test.chat.selected(null);

    expect(test.saved.last()?.selectedHostSessionId).toBe('host-b');
  });
});

describe('createChatSessions branch', () => {
  const TURN_ENDED: AgentEvent = { type: 'turnEnded', at: 1000 };

  // A clone at `/repos/clone` whose branch the test changes.
  function cloneGit(branch: { current: string }): ChatSessionsDeps['git'] {
    return {
      topLevel: () => Promise.resolve('/repos/clone'),
      currentBranch: () => Promise.resolve(branch.current),
      worktrees: () => Promise.resolve([]),
    };
  }

  it.each([
    {
      case: 'clone on main',
      git: cloneGit({ current: 'main' }),
      sent: [{ sessionId: ROW_ID, repo: 'clone', branch: 'main' }],
      logged: null,
    },
    { case: 'no clone', git: NO_CLONE, sent: [], logged: null },
    {
      case: 'topLevel rejects',
      git: {
        ...NO_CLONE,
        topLevel: () => Promise.reject(new Error('git did not start')),
      },
      sent: [],
      logged: 'branch not read in app: git did not start',
    },
    {
      case: 'worktrees rejects',
      git: {
        ...cloneGit({ current: 'main' }),
        worktrees: () => Promise.reject(new Error('git did not start')),
      },
      sent: [{ sessionId: ROW_ID, repo: 'clone', branch: 'main' }],
      logged: 'worktrees not read in app: git did not start',
    },
  ])('branchRead_$case', async ({ git, sent, logged }) => {
    const test = await started({ git });

    expect(test.sent('branch')).toEqual(sent);
    expect(test.chat.sessions()[0]).toMatchObject({
      repo: sent[0]?.repo ?? 'app',
      branch: sent[0]?.branch ?? null,
    });
    if (logged !== null) {
      expect(test.logged).toContain(logged);
    }
  });

  it('agentEvent_TurnEnded_ReadsTheBranchAgain', async () => {
    const branch = { current: 'main' };
    const test = await started({ git: cloneGit(branch) });
    branch.current = 'feature';

    test.process.events.agentEvent(TURN_ENDED);
    await flush();
    test.process.events.agentEvent(TURN_ENDED);
    await flush();

    expect(test.sent('branch')).toEqual([
      { sessionId: ROW_ID, repo: 'clone', branch: 'main' },
      { sessionId: ROW_ID, repo: 'clone', branch: 'feature' },
    ]);
  });

  it('agentEvent_TurnEnded_ReadsTheWorktreeRootsAgain', async () => {
    const linked: string[] = [];
    const test = await started({ git: worktreesGit(linked) });
    linked.push('/repos/.worktrees/late');

    test.process.events.agentEvent(TURN_ENDED);
    await flush();
    test.process.events.entry(
      toolEntry('a', 'Bash', { command: 'ls /repos/.worktrees/late' }),
    );

    expect(test.chat.sessions()[0].worktrees).toEqual(['late']);
  });

  it('bashWorktreeCommand_ResultLands_ReadsTheWorktreeRootsAgain', async () => {
    const linked: string[] = [];
    const test = await started({ git: worktreesGit(linked) });
    const add = 'git worktree add /repos/.worktrees/late';
    test.process.events.entry(toolEntry('a', 'Bash', { command: add }));
    linked.push('/repos/.worktrees/late');

    test.process.events.entry(
      toolEntry('a', 'Bash', { command: add }, { text: '', isError: false }),
    );
    await flush();
    test.process.events.entry(
      toolEntry('b', 'Bash', { command: 'ls /repos/.worktrees/late' }),
    );

    expect(test.chat.sessions()[0].worktrees).toEqual(['late']);
  });

  // Breaks if the workflow build trigger loses a write in a linked worktree or
  // a sibling pool clone, a folder comes back twice, or chat answers for a row
  // it does not hold.
  it.each<{
    case: string;
    row: string;
    linked: string[];
    clones: Record<string, string[]>;
    expected: string[];
  }>([
    {
      case: 'a held row with a linked worktree',
      row: ROW_ID,
      linked: [FIX_ROOT],
      clones: {},
      expected: [PROJECT_DIR, FIX_ROOT],
    },
    {
      case: 'a held row in a pool clone',
      row: ROW_ID,
      linked: [],
      clones: { ng: [PROJECT_DIR, '/work/app-2'] },
      expected: [PROJECT_DIR, '/work/app-2'],
    },
    {
      case: 'a pool that holds no clone of the project',
      row: ROW_ID,
      linked: [],
      clones: { ng: ['/pool/ng-1'] },
      expected: [PROJECT_DIR],
    },
    {
      case: 'a row chat does not hold',
      row: 'unknown-row',
      linked: [FIX_ROOT],
      clones: {},
      expected: [],
    },
  ])(
    'workFoldersOf_ReturnsTheProjectItsWorktreesAndPoolClones given $case',
    async ({ row, linked, clones, expected }) => {
      const test = await started({
        git: worktreesGit(linked),
        projects: [{ kind: 'pool', name: 'Pool', pool: 'ng', profile: null }],
        poolProvider: fakePoolProvider(clones),
      });
      await flush();

      expect(test.chat.workFoldersOf(row)).toEqual(expected);
    },
  );

  // `reads` holds each branch read still open, oldest first; `rootReads` each
  // worktree roots read.
  it.each([
    {
      case: 'older read settles after a newer',
      settle: async (
        test: Awaited<ReturnType<typeof started>>,
        reads: ((branch: string) => void)[],
        _rootReads: ((worktrees: GitWorktree[]) => void)[],
      ) => {
        test.process.events.agentEvent(TURN_ENDED);
        await flush();
        reads[1]('feature');
        await flush();
        reads[0]('main');
      },
      sent: [{ sessionId: ROW_ID, repo: 'clone', branch: 'feature' }],
      shown: 'feature',
    },
    {
      case: 'read settles after its row closed',
      settle: async (
        test: Awaited<ReturnType<typeof started>>,
        reads: ((branch: string) => void)[],
        _rootReads: ((worktrees: GitWorktree[]) => void)[],
      ) => {
        test.chat.closed(ROW_ID, 'user');
        reads[0]('main');
      },
      sent: [],
      shown: null,
    },
    {
      case: 'read settles after detachAll',
      settle: async (
        test: Awaited<ReturnType<typeof started>>,
        reads: ((branch: string) => void)[],
        _rootReads: ((worktrees: GitWorktree[]) => void)[],
      ) => {
        test.chat.detachAll();
        reads[0]('main');
      },
      sent: [],
      shown: null,
    },
    {
      case: 'roots read settles after its row closed',
      settle: async (
        test: Awaited<ReturnType<typeof started>>,
        _reads: ((branch: string) => void)[],
        rootReads: ((worktrees: GitWorktree[]) => void)[],
      ) => {
        test.process.events.entry(
          toolEntry('a', 'Bash', { command: `ls ${FIX_ROOT}` }),
        );
        test.chat.closed(ROW_ID, 'user');
        rootReads[0](checkoutsOf([FIX_ROOT]));
      },
      sent: [],
      shown: null,
    },
  ])(
    'branchRead_StaleRead_ChangesNothing ($case)',
    async ({ settle, sent, shown }) => {
      const reads: ((branch: string) => void)[] = [];
      const rootReads: ((worktrees: GitWorktree[]) => void)[] = [];
      const git: ChatSessionsDeps['git'] = {
        topLevel: () => Promise.resolve('/repos/clone'),
        currentBranch: () =>
          new Promise((resolve) => {
            reads.push(resolve);
          }),
        worktrees: () =>
          new Promise((resolve) => {
            rootReads.push(resolve);
          }),
      };
      const test = await started({ git });

      await settle(test, reads, rootReads);
      await flush();

      expect(test.sent('branch')).toEqual(sent);
      expect(test.chat.sessions()[0]?.branch ?? null).toBe(shown);
      const worktreesWritten = test.timeline.flatMap((item) =>
        'value' in item && item.id === chatSessionSlot.id
          ? ((item.value as ChatSessionInfo | undefined)?.worktrees ?? [])
          : [],
      );
      expect(worktreesWritten).toEqual([]);
    },
  );
});

describe('createChatSessions usage forwarding', () => {
  it.each([
    {
      case: 'running',
      close: false,
      event: {
        type: 'toolStarted',
        at: 1000,
        agentId: MAIN_AGENT_ID,
        toolUseId: 'tool-1',
        tool: 'Read',
        summary: '',
      } satisfies AgentEvent,
    },
    {
      case: 'after close',
      close: true,
      event: { type: 'sessionEnded', at: 1000 } satisfies AgentEvent,
    },
  ])(
    'an agent event reaches the bus with both ids ($case)',
    async ({ close, event }) => {
      const test = await started();
      if (close) {
        test.chat.closed(ROW_ID, 'user');
      }
      test.emitted.length = 0;

      test.process.events.agentEvent(event);

      expect(test.emitted).toEqual([
        {
          event: 'agentEvent',
          data: {
            sessionId: ROW_ID,
            profileDir: '~/.claude-personal',
            hostSessionId: 'fake-session-1',
            event,
            replayed: false,
          },
        },
      ]);
      expect((test.emitted[0].data as ChatMainEvents['agentEvent']).event).toBe(
        event,
      );
    },
  );

  it.each([
    {
      given: 'a plan row update',
      act: (test: Awaited<ReturnType<typeof started>>) =>
        test.process.events.planUsage(fakePlanRowUpdate(1, 1000)),
      emitted: [
        {
          event: 'planUsage',
          data: {
            profileDir: '~/.claude-personal',
            update: fakePlanRowUpdate(1, 1000),
          },
        },
      ],
    },
    {
      given: 'the profile setting changed after the start',
      act: (test: Awaited<ReturnType<typeof started>>) => {
        test.setProfiles([{ name: 'personal', configDir: '/elsewhere' }]);
        test.process.events.agentEvent(fakeUsageEvent(1, 1000));
      },
      emitted: [
        {
          event: 'agentEvent',
          data: {
            sessionId: ROW_ID,
            profileDir: '~/.claude-personal',
            hostSessionId: 'fake-session-1',
            event: fakeUsageEvent(1, 1000),
            replayed: false,
          },
        },
      ],
    },
    {
      given: 'an agent event after the row closed',
      act: (test: Awaited<ReturnType<typeof started>>) => {
        test.chat.closed(ROW_ID, 'user');
        test.process.events.agentEvent(fakeUsageEvent(1, 1000));
      },
      emitted: [],
    },
    {
      given: 'a plan row update after the process ended',
      act: (test: Awaited<ReturnType<typeof started>>) => {
        test.process.events.ended({ code: 0, error: null });
        test.process.events.planUsage(fakePlanRowUpdate(1, 1000));
      },
      emitted: [],
    },
  ])(
    'processEvents_UsageForwarding_EmitsWhileLive given $given',
    async ({ act, emitted }) => {
      const test = await started();
      test.emitted.length = 0;

      act(test);

      expect(
        test.emitted.filter(
          ({ event }) => event === 'agentEvent' || event === 'planUsage',
        ),
      ).toEqual(emitted);
    },
  );
});

describe('createChatSessions clear', () => {
  const CLEARED: ChatEntry = {
    kind: 'notice',
    id: 'app-notice-1',
    at: 1000,
    text: 'Conversation cleared',
    tone: 'info',
    raw: [],
  };

  it('clear_RunningRow_RestartsUnderNewIdWithOneNotice', async () => {
    const test = setUp();
    test.chat.restore(NOTHING_SAVED, []);
    await test.chat.start({
      harness: FAKE_HARNESS_ID,
      projectDir: PROJECT_DIR,
      profile: 'personal',
      role: null,
    });
    await flush();
    const old = test.harness.processes[0];
    test.chat.send(ROW_ID, { text: 'first', images: [] });
    await flush();
    old.events.entry(assistant('extra', 'more'));
    test.chat.setControl(ROW_ID, 'model', 'fake-large');
    await flush();

    await test.chat.clear(ROW_ID);
    await flush();

    expect(test.chat.sessions()[0].entries).toEqual([CLEARED]);
    expect(test.sent('entries').at(-1)).toEqual({
      sessionId: ROW_ID,
      entries: [CLEARED],
    });
    expect(old.sessionId).toBe('fake-session-1');
    expect(old.request.rowId).toBe(ROW_ID);
    expect(test.harness.processes[1].request).toMatchObject({
      sessionId: null,
      rowId: ROW_ID,
      resume: false,
      controls: { model: 'fake-large' },
    });
    expect(test.harness.processes[1].sessionId).toBe('fake-session-2');
    expect(old.calls).toContainEqual({ method: 'end' });
    expect(test.hostIdChanges).toEqual(['fake-session-1', 'fake-session-2']);
    expect(test.saved.last()).toEqual({
      sessions: [
        {
          hostSessionId: 'fake-session-2',
          projectDir: PROJECT_DIR,
          harness: FAKE_HARNESS_ID,
          profile: 'personal',
          sent: false,
          busy: false,
          titles: { ...NO_TITLES, firstMessage: 'first' },
          processId: 'row-1-2-1000',
          queued: [],
          returned: [],
          launchControls: { mode: 'auto', model: 'fake-large' },
          launchResume: false,
          launchHeadless: false,
          controls: test.chat.sessions()[0].controls,
          confirmedPicks: { model: 'fake-large' },
          returnedDrops: [],
          activeMs: 0,
          rowId: ROW_ID,
          unattended: false,
          permissions: 'default',
          isTitledAtLaunch: false,
          role: 'worker',
          headless: false,
          instructions: [],
          typed: [],
          owner: null,
          unblockedAt: null,
          pins: { held: [], launch: [], due: false },
          pastHostSessionIds: [],
          approvals: [],
          noteTurn: null,
          swap: null,
        },
      ],
      selectedHostSessionId: 'fake-session-2',
    });
    expect(test.chat.sessions()[0].running).toBe(true);
    expect(test.logged).toContain('conversation cleared in app');
  });

  it('clear_MidTurn_StopsOldProcessAndIgnoresItsLateEvents', async () => {
    const test = await started();
    test.activity('working');
    const decision = await askBash(test);

    await test.chat.clear(ROW_ID);
    await flush();
    test.process.events.entry(assistant('late', 'stale'));
    test.process.events.ended({ code: 1, error: 'late' });

    expect(test.process.calls).toEqual([
      { method: 'interrupt' },
      { method: 'end' },
    ]);
    expect(decision()).toEqual({
      allowed: false,
      reason: FAKE_CANCELLED_REASON,
    });
    expect(test.chat.sessions()[0].entries).toEqual([CLEARED]);
    expect(test.chat.sessions()[0].running).toBe(true);
    expect(test.sent('sessionRested')).toEqual([]);
    const sessionEndedHostIds = test.emitted.flatMap((emitted) =>
      emitted.event === 'agentEvent' &&
      emitted.data.event.type === 'sessionEnded'
        ? [emitted.data.hostSessionId]
        : [],
    );
    expect(sessionEndedHostIds).toEqual(['fake-session-1']);
  });

  it('clear_RowWithRunTime_ResetsTheClockAndSavesZero', async () => {
    const test = setUp();
    test.chat.restore(
      {
        sessions: [record('host-a', { activeMs: 30000 })],
        selectedHostSessionId: null,
      },
      [],
    );

    await test.chat.clear(ROW_ID);
    await flush();

    expect(test.sent('activeTime').at(-1)).toEqual({
      sessionId: ROW_ID,
      activeTime: { totalMs: 0, since: null },
    });
    expect(test.saved.last()?.sessions[0].activeMs).toBe(0);
  });

  it('clear_RestingRow_StartsFreshProcess', async () => {
    const test = await started();
    test.process.events.ended({ code: 0, error: null });

    await test.chat.clear(ROW_ID);
    await flush();

    expect(test.harness.processes).toHaveLength(2);
    expect(test.harness.processes[1].request).toMatchObject({
      sessionId: null,
      resume: false,
    });
    expect(test.process.calls).not.toContainEqual({ method: 'end' });
    expect(test.chat.sessions()[0].entries).toEqual([
      { ...CLEARED, id: 'app-notice-2' },
    ]);
  });

  it('clear_QueuedMessages_ReturnedOldestFirst', async () => {
    const test = await started();
    const [first, second] = queueTwo(test);

    await test.chat.clear(ROW_ID);
    await flush();

    expect(test.chat.sessions()[0].queued).toEqual([]);
    expect(test.sentReturned()).toEqual([
      { sessionId: ROW_ID, messages: [first, second] },
    ]);
    expect(
      test.harness.processes[1].calls.filter((call) => call.method === 'send'),
    ).toEqual([]);
  });

  it('clear_WrittenAndSentMessages_ReturnedInWriteOrder', async () => {
    const test = await started();
    const idleSend: UserMessage = { text: 'idle send', images: [] };
    test.chat.send(ROW_ID, idleSend);
    const [first, second] = queueTwo(test);
    test.chat.sendNow(ROW_ID, 'queued-1');

    await test.chat.clear(ROW_ID);

    expect(test.sentReturned()).toEqual([
      { sessionId: ROW_ID, messages: [idleSend, first, second] },
    ]);
    expect(test.chat.sessions()[0].queued).toEqual([]);
  });

  it.each([{ event: 'entry' }, { event: 'messageDropped' }])(
    'clear_OldProcessEventForAReusedId_ChangesNothing: $event',
    async ({ event }) => {
      const test = await started();
      const old = test.process;
      await test.chat.clear(ROW_ID);
      await flush();
      const fresh = test.harness.processes[1];
      const message: UserMessage = { text: 'after clear', images: [] };
      test.chat.send(ROW_ID, message);

      if (event === 'entry') {
        old.events.entry(userEntry('user-1', 'stale'));
      } else {
        old.events.messageDropped('user-1', { text: 'stale', images: [] });
      }
      fresh.events.ended({ code: 0, error: null });

      expect(test.sentReturned()).toEqual([
        { sessionId: ROW_ID, messages: [message] },
      ]);
    },
  );

  // Breaks if a clear whose start throws moves the row to a host id no
  // harness reported, or loses the clear before the next start reports.
  it('clear_StartThrows_ClearPendingUntilNextStartReports', async () => {
    const test = setUp();
    test.chat.restore(NOTHING_SAVED, []);
    await test.chat.start({
      harness: FAKE_HARNESS_ID,
      projectDir: PROJECT_DIR,
      profile: 'personal',
      role: null,
    });
    await flush();
    await test.chat.send(ROW_ID, IDLE_SEND);
    test.harness.failNextStart('spawn failed');

    await expect(test.chat.clear(ROW_ID)).rejects.toThrow('spawn failed');

    expect(test.chat.sessions()[0]).toMatchObject({
      running: false,
      entries: [CLEARED],
    });
    expect(test.saved.last()?.sessions).toEqual([
      expect.objectContaining({
        hostSessionId: 'fake-session-1',
        sent: true,
        processId: null,
      }),
    ]);
    expect(test.sent('sessionRested')).toEqual([
      { sessionId: ROW_ID, error: null },
    ]);
    expect(emittedOf(test, 'sessionCleared')).toEqual([]);

    await test.chat.send(ROW_ID, IDLE_SEND);
    await flush();

    expect(test.harness.processes.at(-1)?.request.sessionId).toBeNull();
    expect(emittedOf(test, 'sessionCleared')).toEqual([
      expect.objectContaining({
        oldHostSessionId: 'fake-session-1',
        newHostSessionId: 'fake-session-2',
        sent: true,
      }),
    ]);
    expect(test.saved.last()?.sessions).toEqual([
      expect.objectContaining({ hostSessionId: 'fake-session-2' }),
    ]);
  });

  it.each([
    {
      given: 'an unknown session',
      arrange: () => {},
      sessionId: 'row-x',
      logged: 'clear for unknown session row-x ignored',
    },
    {
      given: 'detachAll',
      arrange: (test: ReturnType<typeof setUp>) => test.chat.detachAll(),
      sessionId: ROW_ID,
      logged: `clear for session ${ROW_ID} ignored: chat is stopping`,
    },
  ])(
    'clear_Ignored_ChangesNothingAndLogs given $given',
    async ({ arrange, sessionId, logged }) => {
      const test = await started();
      arrange(test);

      await test.chat.clear(sessionId);
      await flush();

      expect(test.harness.processes).toHaveLength(1);
      // The start's own report alone: the clear moved the row nowhere.
      expect(test.hostIdChanges).toEqual(['fake-session-1']);
      expect(test.logged).toContain(logged);
    },
  );

  it('clear_ProfileMissing_ThrowsAndChangesNothing', async () => {
    const test = await started();
    test.process.events.entry(assistant('kept', 'still here'));
    const entriesBefore = test.chat.sessions()[0].entries;
    test.setProfiles([]);

    await expect(test.chat.clear(ROW_ID)).rejects.toThrow('personal');

    expect(test.chat.sessions()[0].entries).toEqual(entriesBefore);
    // The start's own report alone: the clear moved the row nowhere.
    expect(test.hostIdChanges).toEqual(['fake-session-1']);
    expect(test.process.calls).toEqual([]);
    expect(test.harness.processes).toHaveLength(1);
  });

  it('clear_HistoryReadInFlight_Dropped', async () => {
    const test = setUp();
    test.chat.restore(
      {
        sessions: [record(PAST_ONE.sessionId, { sent: true })],
        selectedHostSessionId: null,
      },
      [],
    );
    const sending = test.chat.send(ROW_ID, { text: 'after', images: [] });

    await test.chat.clear(ROW_ID);
    await sending;
    await flush();

    const { entries } = test.chat.sessions()[0];
    expect(entries[0]).toEqual(CLEARED);
    expect(entries.filter((entry) => entry.id.startsWith('history:'))).toEqual(
      [],
    );
    expect(test.sent('entries')).toHaveLength(1);
  });

  it('clear_WorkingRowUnfocused_NoTurnFinishedMark', async () => {
    const test = await started();
    test.setFocused(false);
    test.activity('working');

    await test.chat.clear(ROW_ID);
    await flush();

    expect(test.marked).toEqual([]);
  });

  it('clear_IdReported_SavesNoPastIds', async () => {
    const test = setUp();
    restoreOne(
      test,
      record('host-b', {
        pastHostSessionIds: ['host-a'],
        approvals: [PUSH_APPROVAL],
      }),
      [],
    );

    await test.chat.clear(ROW_ID);
    await flush();

    expect(test.saved.last()?.sessions[0]).toMatchObject({
      hostSessionId: 'fake-session-1',
      pastHostSessionIds: [],
      approvals: [],
    });
  });

  it.each([
    { given: 'one clear', clearsAgain: false, reported: 'fake-session-1' },
    { given: 'a second clear', clearsAgain: true, reported: 'fake-session-2' },
  ])(
    'clear_BeforeTheIdReport_SavesTheOldListAndApprovals: $given',
    async ({ clearsAgain, reported }) => {
      const { harness, releaseIds } = idHoldingHarness();
      const test = setUp({ harnesses: [harness] });
      restoreOne(
        test,
        record('host-b', {
          pastHostSessionIds: ['host-a'],
          approvals: [PUSH_APPROVAL],
        }),
        [],
      );
      await test.chat.clear(ROW_ID);
      await flush();
      if (clearsAgain) {
        await test.chat.send(ROW_ID, {
          ...IDLE_SEND,
          approvals: [{ ...PUSH_APPROVAL, roundId: 'round-between' }],
        });
        await flush();
        await test.chat.clear(ROW_ID);
        await flush();
      }
      const newApproval = { ...PUSH_APPROVAL, roundId: 'round-new' };

      await test.chat.send(ROW_ID, { ...IDLE_SEND, approvals: [newApproval] });
      await flush();
      const savedBefore = test.saved.last()?.sessions[0];
      releaseIds();
      await flush();

      expect(savedBefore).toMatchObject({
        hostSessionId: 'host-b',
        pastHostSessionIds: ['host-a'],
        approvals: [PUSH_APPROVAL],
      });
      expect(test.saved.last()?.sessions[0]).toMatchObject({
        hostSessionId: reported,
        pastHostSessionIds: [],
        approvals: [newApproval],
      });
    },
  );
});

const RESTART_REASON = 'Restart: loading current rules';
const RESTARTED_NOTICE = {
  kind: 'notice',
  tone: 'info',
  text: 'Session restarted: current rules loaded',
};
const RESTART_WAITS_NOTICE = {
  kind: 'notice',
  tone: 'info',
  text: 'Restart waits for the turn to end',
};
const RESTART_WAITS_FOR_WORK_NOTICE = {
  kind: 'notice',
  tone: 'info',
  text: 'Restart waits for background work and permission cards to finish',
};
const NOTHING_TO_RESTART_NOTICE = {
  kind: 'notice',
  tone: 'info',
  text: "Nothing to restart: this session's next start loads the current rules",
};
const RESTART_DROPPED_NOTICE = {
  kind: 'notice',
  tone: 'info',
  text: 'Restart dropped: the session stopped; type /restart again',
};

// `flush`, long enough for a restart's end, history read, roles refresh,
// start and compaction to run through.
async function flushRestart() {
  for (let turn = 0; turn < 10; turn++) {
    await flush();
  }
}

// Each `running` the row's `chat.session` writes held in `timeline`, in order.
function runningWrites(timeline: readonly TimelineItem[]): boolean[] {
  return timeline.flatMap((item) =>
    !('rested' in item) &&
    item.kind === 'keyed' &&
    item.id === chatSessionSlot.id &&
    item.key === ROW_ID &&
    item.value !== undefined
      ? [(item.value as ChatSessionInfo).running]
      : [],
  );
}

// Starts `test`'s row and sends its first message, whose turn ends.
async function startWithSend(test: ReturnType<typeof setUp>) {
  await test.chat.start({
    harness: FAKE_HARNESS_ID,
    projectDir: PROJECT_DIR,
    profile: 'personal',
    role: null,
  });
  await flush();
  await test.chat.send(ROW_ID, IDLE_SEND);
  await flush();
}

// The texts `process` was sent, in order.
function sentTexts(process: { calls: readonly FakeAgentCall[] }): string[] {
  return process.calls.flatMap((call) =>
    call.method === 'send' ? [call.text] : [],
  );
}

// The changed-pins note of a conversation holding `gone` where `added` is in
// force now.
function pinsNote(added: string, gone: string): string {
  return appNoteBlock('chat', pinsChangedNote([gone], [added]) ?? '');
}

// A running row whose first message's turn has ended.
async function startedAndSent(options?: Parameters<typeof setUp>[0]) {
  const test = await started(options);
  await test.chat.send(ROW_ID, IDLE_SEND);
  await flush();
  return test;
}

// A harness whose processes report their session id only while `reportsIds`
// holds.
function idDroppingHarness() {
  const fake = createFakeAgentHarness(
    { now: () => 1000 },
    createMemoryFiles(),
    FAKE_MICROTASK_TIMERS,
  );
  const control = { reportsIds: true };
  const harness: FakeAgentHarness = {
    ...fake,
    start: (request, events) => {
      const reportsId = control.reportsIds;
      return fake.start(request, {
        ...events,
        sessionId: (id) => {
          if (reportsId) {
            events.sessionId(id);
          }
        },
      });
    },
  };
  return { harness, control };
}

function idHoldingHarness() {
  const fake = createFakeAgentHarness(
    { now: () => 1000 },
    createMemoryFiles(),
    FAKE_MICROTASK_TIMERS,
  );
  const heldReports: (() => void)[] = [];
  const harness: FakeAgentHarness = {
    ...fake,
    start: (request, events) =>
      fake.start(request, {
        ...events,
        sessionId: (id) => {
          heldReports.push(() => events.sessionId(id));
        },
      }),
  };
  const releaseIds = () => {
    for (const report of heldReports.splice(0)) {
      report();
    }
  };
  return { harness, releaseIds };
}

// A harness whose resumed processes hold back their first idle until
// `releaseIdle`, so a restart's process stays before its first idle.
function firstIdleHoldingHarness() {
  const fake = createFakeAgentHarness(
    { now: () => 1000 },
    createMemoryFiles(),
    FAKE_MICROTASK_TIMERS,
  );
  const heldIdles: (() => void)[] = [];
  const harness: FakeAgentHarness = {
    ...fake,
    start: (request, events) => {
      if (!request.resume) {
        return fake.start(request, events);
      }
      let isFirstIdle = true;
      return fake.start(request, {
        ...events,
        activity: (activity) => {
          if (activity === 'idle' && isFirstIdle) {
            isFirstIdle = false;
            heldIdles.push(() => events.activity(activity));
            return;
          }
          events.activity(activity);
        },
      });
    },
  };
  const releaseIdle = () => {
    for (const emit of heldIdles.splice(0)) {
      emit();
    }
  };
  return { harness, releaseIdle };
}

function taskCallHarness(found: TaskProcesses) {
  const fake = createFakeAgentHarness(
    { now: () => 1000 },
    createMemoryFiles(),
    FAKE_MICROTASK_TIMERS,
  );
  const finds: [string, readonly ProcessSample[]][] = [];
  const harness: FakeAgentHarness = {
    ...fake,
    start: (request, events) => ({
      ...fake.start(request, events),
      stopTask: () => {
        throw new Error('refused');
      },
      findTask: (taskId, processes) => {
        finds.push([taskId, processes]);
        return Promise.resolve(found);
      },
    }),
  };
  return { harness, finds };
}

// A running row whose restart waits for its turn to end.
async function waitingMidTurn() {
  const test = await startedAndSent();
  test.activity('working');
  await test.chat.restart(ROW_ID);
  return test;
}

function gateThatWaits() {
  const { promise, resolve, reject } = Promise.withResolvers<WaitOutcome>();
  let askedCount = 0;
  const gate = (): WaitVerdict => {
    askedCount += 1;
    return { action: 'wait', run: () => promise };
  };
  return { gate, resolve, reject, asked: () => askedCount };
}

// A harness whose processes that `refuses` picks, the resumed ones unless given,
// refuse every compaction.
function compactRefusingHarness(
  refuses: (request: AgentStart) => boolean = (request) => request.resume,
) {
  const fake = createFakeAgentHarness(
    { now: () => 1000 },
    createMemoryFiles(),
    FAKE_MICROTASK_TIMERS,
  );
  const harness: FakeAgentHarness = {
    ...fake,
    start: (request, events) => {
      const process = fake.start(request, events);
      if (!refuses(request)) {
        return process;
      }
      return {
        ...process,
        compact: () => {
          throw new Error('refused');
        },
      };
    },
  };
  return harness;
}

describe('createChatSessions task calls', () => {
  it.each([
    {
      given: 'a running session',
      arrange: () => started(),
      sessionId: ROW_ID,
      answer: true,
      calls: [{ method: 'stopTask', taskId: 'task-1' }],
    },
    {
      given: 'an unknown session',
      arrange: () => started(),
      sessionId: 'row-x',
      answer: false,
      calls: [],
    },
    {
      given: 'a resting session',
      arrange: () => Promise.resolve(restoredResting()),
      sessionId: ROW_ID,
      answer: false,
      calls: [],
    },
    {
      given: 'an attaching session',
      arrange: () => {
        const test = setUp();
        test.harness.scriptAttach('p1', {
          outcome: 'process',
          turns: 0,
          replay: (events) => events.activity('working'),
        });
        restoreOne(test, hostedRecord(), [hostedP1()]);
        return Promise.resolve(test);
      },
      sessionId: ROW_ID,
      answer: false,
      calls: [],
    },
    {
      given: 'a process that throws',
      arrange: () =>
        started({
          harnesses: [
            taskCallHarness({ rootPid: 42, outputPath: '/tmp/task-1' }).harness,
          ],
        }),
      sessionId: ROW_ID,
      answer: false,
      calls: [],
    },
  ])(
    'stopTask_AsksOnlyARunningProcess given $given',
    async ({ arrange, sessionId, answer, calls }) => {
      const test = await arrange();

      const asked = test.chat.stopTask(sessionId, 'task-1');
      await flush();

      expect(asked).toBe(answer);
      expect(
        test.harness.processes.flatMap((process) => process.calls),
      ).toEqual(calls);
    },
  );

  it('findTask_AnswersFromTheProcessAndNullWhenResting', async () => {
    const found: TaskProcesses = { rootPid: 42, outputPath: '/tmp/task-1' };
    const processes: ProcessSample[] = [
      {
        pid: 42,
        ppid: 7,
        name: 'sleep',
        path: '/bin/sleep',
        cpuTimeMs: 3,
        rssBytes: 4096,
        gpuTimeNs: null,
      },
    ];
    const { harness, finds } = taskCallHarness(found);
    const running = await started({ harnesses: [harness] });
    const resting = restoredResting({ harnesses: [harness] });

    await expect(
      running.chat.findTask(ROW_ID, 'task-1', processes),
    ).resolves.toEqual(found);
    await expect(
      resting.chat.findTask(ROW_ID, 'task-2', processes),
    ).resolves.toBeNull();
    expect(finds).toEqual([['task-1', processes]]);
  });
});

describe('createChatSessions restart', () => {
  // Breaks if the restart starts before the old end settles, starts a new
  // conversation, publishes the row resting, lets the old exit reach
  // listeners, shows an exit notice, skips the compaction or drops entries.
  it('restart_IdleRunningRow_SwapsTheProcessUnseenAndCompacts', async () => {
    const test = await startedAndSent();
    const old = test.process;
    const entriesBefore = test.chat.sessions()[0].entries;
    const noticesBefore = noticesOf(test);
    const timelineFrom = test.timeline.length;
    const emittedFrom = test.emitted.length;
    test.harness.holdEnd();

    const restarting = test.chat.restart(ROW_ID);
    await flush();
    const startsWhileEnding = test.harness.processes.length;
    test.harness.releaseEnd();
    await restarting;
    await flushRestart();

    expect(startsWhileEnding).toBe(1);
    expect(old.calls).toContainEqual({ method: 'end' });
    expect(test.harness.processes[1].request).toMatchObject({
      sessionId: 'fake-session-1',
      resume: true,
      rowId: ROW_ID,
    });
    expect(runningWrites(test.timeline.slice(timelineFrom))).not.toContain(
      false,
    );
    const emitted = test.emitted.slice(emittedFrom);
    expect(emitted.filter((each) => each.event === 'processEnded')).toEqual([]);
    expect(
      emitted
        .filter((each) => each.event === 'sessionRestarted')
        .map((each) => each.data),
    ).toEqual([{ sessionId: ROW_ID, compacted: true }]);
    expect(
      emitted.filter(
        (each) =>
          each.event === 'agentEvent' &&
          each.data.event.type === 'sessionEnded',
      ),
    ).toEqual([]);
    expect(
      test
        .sent('compaction')
        .some((sent) => sent.compaction?.reason === RESTART_REASON),
    ).toBe(true);
    expect(test.harness.processes[1].calls[0]).toEqual({ method: 'compact' });
    expect(noticesOf(test)).toEqual([...noticesBefore, RESTARTED_NOTICE]);
    expect(
      test.chat.sessions()[0].entries.slice(0, entriesBefore.length),
    ).toEqual(entriesBefore);
    expect(test.chat.sessions()[0].running).toBe(true);
    expect(test.sent('sessionRested')).toEqual([]);
    expect(test.logged).toContain(`session ${ROW_ID} restarted`);
  });

  // Breaks if a mid-turn restart ends the turn, leaves a repeat unanswered,
  // swallows the turn's `turnFinished`, or lets the queued message run ahead
  // of the restart's compaction.
  it('restart_MidTurn_WaitsForTheTurnThenRunsAheadOfTheQueue', async () => {
    const test = await startedAndSent();
    const old = test.process;
    test.activity('working');
    await test.chat.send(ROW_ID, LATER);
    const atTurnFinished: { processes: number; oldEnded: boolean }[] = [];
    test.setOnEmit((emitted) => {
      if (emitted.event === 'turnFinished') {
        atTurnFinished.push({
          processes: test.harness.processes.length,
          oldEnded: old.calls.some((call) => call.method === 'end'),
        });
      }
    });

    await test.chat.restart(ROW_ID);
    await test.chat.restart(ROW_ID);
    const queuedWhileWaiting = test.chat.sessions()[0].queued.length;
    test.activity('idle');
    await flushRestart();

    expect(queuedWhileWaiting).toBe(1);
    expect(
      noticesOf(test).filter(
        (notice) => notice.text === RESTART_WAITS_NOTICE.text,
      ),
    ).toEqual([RESTART_WAITS_NOTICE, RESTART_WAITS_NOTICE]);
    expect(atTurnFinished[0]).toEqual({ processes: 1, oldEnded: false });
    expect(writtenWithNow({ process: old })).toEqual([[IDLE_SEND.text, false]]);
    expect(
      test.harness.processes[1].calls.map((call) =>
        call.method === 'send' ? call.text : call.method,
      ),
    ).toEqual(['compact', LATER.text]);
    expect(noticesOf(test)).toContainEqual(RESTARTED_NOTICE);
  });

  // Breaks if a /restart typed while mail runs a manager's turn is answered by
  // a notice that chat leaves out with the turn.
  it('restart_InATurnMailStarted_IsAnsweredWhereTheUserSeesIt', async () => {
    const test = await startedAndSent();
    test.process.events.agentEvent(backgroundEvent(1000, 1));
    test.activity('working');
    test.process.events.entry(userEntry('u-mail', MAIL_FROM_PLANNER));

    await test.chat.restart(ROW_ID);
    await test.chat.restart(ROW_ID);

    const { entries } = test.chat.sessions()[0];
    const hidden = mailTurnEntryIds(entries);
    const shown = entries.filter(({ id }) => !hidden.has(id));
    expect(hidden).toContain('u-mail');
    expect(shown.slice(-2)).toMatchObject([
      RESTART_WAITS_FOR_WORK_NOTICE,
      RESTART_WAITS_FOR_WORK_NOTICE,
    ]);
  });

  // Breaks if a restart whose work ended at idle, with no turn after it, stays
  // stuck when the user types it again, or says it waits for a turn.
  it('restart_TypedAgainOnceNothingKeepsTheRowBusy_RestartsNow', async () => {
    const test = await startedAndSent();
    test.process.events.agentEvent(backgroundEvent(1000, 1));
    await test.chat.restart(ROW_ID);
    test.process.events.agentEvent(backgroundEvent(1000, 0));
    await flushRestart();
    const startsBefore = startsOf(test).length;

    await test.chat.restart(ROW_ID);
    await flushRestart();

    expect(startsBefore).toBe(1);
    expect(startsOf(test)).toHaveLength(2);
    expect(answersOf(test)).toEqual([
      RESTART_WAITS_FOR_WORK_NOTICE.text,
      RESTARTED_NOTICE.text,
    ]);
  });

  // Breaks if a send while the restart starts writes ahead of its compaction
  // or starts a process of its own.
  it('restart_SendWhileStarting_QueuesBehindTheCompaction', async () => {
    const test = await startedAndSent();
    test.harness.holdEnd();
    const restarting = test.chat.restart(ROW_ID);
    await flush();

    await test.chat.send(ROW_ID, LATER);
    const queuedWhileStarting = test.chat
      .sessions()[0]
      .queued.map((row) => row.text);
    test.harness.releaseEnd();
    await restarting;
    await flushRestart();

    expect(queuedWhileStarting).toEqual([LATER.text]);
    expect(startsOf(test)).toHaveLength(2);
    expect(
      test.harness.processes[1].calls.map((call) =>
        call.method === 'send' ? call.text : call.method,
      ),
    ).toEqual(['compact', LATER.text]);
  });

  // Breaks if a restart runs into an attach, a resting start or a compaction
  // instead of waiting, or never runs at the idle that follows.
  it.each<{
    given: string;
    arrange(
      test: ReturnType<typeof setUp>,
    ): Promise<() => Promise<void> | void>;
    hostId: string;
  }>([
    {
      given: 'an attach running',
      arrange: async (test) => {
        test.harness.scriptAttach('p1', {
          outcome: 'process',
          turns: 0,
          replay() {},
        });
        restoreOne(test, hostedRecord({ sent: true }), [hostedP1()]);
        return () => undefined;
      },
      hostId: 'host-a',
    },
    {
      given: 'a resting start in flight',
      arrange: async (test) => {
        await test.chat.start({
          harness: FAKE_HARNESS_ID,
          projectDir: PROJECT_DIR,
          profile: 'personal',
          role: null,
        });
        await flush();
        await test.chat.send(ROW_ID, IDLE_SEND);
        await flush();
        test.harness.processes[0].events.ended({ code: 0, error: null });
        const release = test.holdRefreshes();
        void test.chat.send(ROW_ID, LATER);
        await flush();
        return release;
      },
      hostId: 'fake-session-1',
    },
    {
      given: 'a compaction running',
      arrange: async (test) => {
        await test.chat.start({
          harness: FAKE_HARNESS_ID,
          projectDir: PROJECT_DIR,
          profile: 'personal',
          role: null,
        });
        await flush();
        await test.chat.send(ROW_ID, IDLE_SEND);
        await flush();
        test.harness.holdCompactions();
        test.chat.compact(ROW_ID, 'other');
        await flush();
        return () => test.harness.releaseCompactions();
      },
      hostId: 'fake-session-1',
    },
  ])(
    'restart_RowBusy_WaitsThenRestartsAtTheNextIdle given $given',
    async ({ arrange, hostId }) => {
      const test = setUp();
      const release = await arrange(test);

      await test.chat.restart(ROW_ID);
      const startsWhileWaiting = startsOf(test).length;
      await release();
      await flushRestart();

      expect(noticesOf(test)).toContainEqual(RESTART_WAITS_NOTICE);
      expect(startsOf(test).length).toBeGreaterThan(startsWhileWaiting);
      expect(startsOf(test).at(-1)?.request).toMatchObject({
        sessionId: hostId,
        resume: true,
      });
      expect(noticesOf(test).at(-1)).toEqual(RESTARTED_NOTICE);
    },
  );

  // Breaks if a restart waiting on background work or a permission card, with
  // a turn or without, holds the queue, shows the turn's notice, runs into the work, runs at a
  // background end ahead of the turn Claude runs on it, or never runs.
  it.each<{
    given: string;
    arrange(
      test: Awaited<ReturnType<typeof startedAndSent>>,
    ): Promise<() => void>;
    runsAtRelease: boolean;
  }>([
    {
      given: 'background work running',
      arrange: async (test) => {
        test.process.events.agentEvent(backgroundEvent(1000, 1));
        return () => test.process.events.agentEvent(backgroundEvent(1000, 0));
      },
      runsAtRelease: false,
    },
    {
      given: 'background work running during a turn',
      arrange: async (test) => {
        test.process.events.agentEvent(backgroundEvent(1000, 1));
        test.activity('working');
        return () => test.process.events.agentEvent(backgroundEvent(1000, 0));
      },
      runsAtRelease: false,
    },
    {
      given: 'a permission card waiting',
      arrange: async (test) => {
        await askBash(test);
        return () =>
          test.chat.answerPermission(ROW_ID, 'fake-permission-1', {
            allowed: true,
            reason: null,
          });
      },
      runsAtRelease: true,
    },
  ])(
    'restart_WaitingOnlyOnWorkOutsideTheTurn_QueueGoesThenItRunsAtTheNextIdle given $given',
    async ({ arrange, runsAtRelease }) => {
      const test = await startedAndSent();
      const release = await arrange(test);
      await test.chat.restart(ROW_ID);
      test.activity('working');
      await test.chat.send(ROW_ID, LATER);
      test.activity('idle');
      await flushRestart();
      const startsWhileWaiting = startsOf(test).length;

      release();
      await flushRestart();
      const startsAtRelease = startsOf(test).length;
      test.activity('working');
      test.activity('idle');
      await flushRestart();

      expect(noticesOf(test)).toContainEqual(RESTART_WAITS_FOR_WORK_NOTICE);
      expect(noticesOf(test)).not.toContainEqual(RESTART_WAITS_NOTICE);
      expect(writtenWithNow(test)).toEqual([
        [IDLE_SEND.text, false],
        [LATER.text, false],
      ]);
      expect(startsWhileWaiting).toBe(1);
      expect(startsAtRelease).toBe(runsAtRelease ? 2 : 1);
      expect(startsOf(test)).toHaveLength(2);
      expect(noticesOf(test).at(-1)).toEqual(RESTARTED_NOTICE);
    },
  );

  // Breaks if a resting row restarts as a new conversation, skips the
  // compaction, or starts beside an unheld process the host still runs.
  it.each<{
    given: string;
    arrange(test: ReturnType<typeof setUp>): Promise<void>;
    hostId: string;
    attaches: number;
  }>([
    {
      given: 'no unheld process',
      arrange: async (test) => {
        await test.chat.start({
          harness: FAKE_HARNESS_ID,
          projectDir: PROJECT_DIR,
          profile: 'personal',
          role: null,
        });
        await flush();
        await test.chat.send(ROW_ID, IDLE_SEND);
        await flush();
        test.harness.processes[0].events.ended({ code: 0, error: null });
      },
      hostId: 'fake-session-1',
      attaches: 0,
    },
    {
      given: 'an unheld process the host no longer runs',
      arrange: async (test) => {
        test.harness.scriptAttach('p1', { outcome: 'reject', message: 'x' });
        restoreOne(test, hostedRecord({ sent: true }), [hostedP1()]);
        await flush();
        test.sessionHost.setList([hostedP1({ running: false })]);
      },
      hostId: 'host-a',
      attaches: 0,
    },
    {
      given: 'an unheld process the host still runs',
      arrange: async (test) => {
        test.harness.scriptAttach('p1', { outcome: 'reject', message: 'x' });
        restoreOne(test, hostedRecord({ sent: true }), [hostedP1()]);
        await flush();
        test.sessionHost.setList([hostedP1()]);
        test.harness.scriptAttach('p1', {
          outcome: 'process',
          turns: 0,
          replay() {},
        });
      },
      hostId: 'host-a',
      attaches: 1,
    },
  ])(
    'restart_RestingRow_ResumesThenCompacts given $given',
    async ({ arrange, hostId, attaches }) => {
      const test = setUp();
      await arrange(test);
      const attachesBefore = test.harness.attachCalls.length;
      const startsBefore = startsOf(test).length;

      await test.chat.restart(ROW_ID);
      await flushRestart();

      expect(test.harness.attachCalls.length - attachesBefore).toBe(attaches);
      expect(
        attachedOf(test).every((process) =>
          process.calls.some((call) => call.method === 'end'),
        ),
      ).toBe(true);
      const restarted = startsOf(test).slice(startsBefore);
      expect(restarted.map((process) => process.request)).toEqual([
        expect.objectContaining({ sessionId: hostId, resume: true }),
      ]);
      expect(restarted[0].calls[0]).toEqual({ method: 'compact' });
      expect(test.chat.sessions()[0].running).toBe(true);
      expect(noticesOf(test).at(-1)).toEqual(RESTARTED_NOTICE);
    },
  );

  // Breaks if a row with no conversation to resume ends its process or
  // starts one instead of saying there is nothing to restart.
  it.each<{
    given: string;
    arrange(): Promise<ReturnType<typeof setUp>>;
  }>([
    {
      given: 'no host id',
      arrange: async () => {
        const { harness, control } = idDroppingHarness();
        control.reportsIds = false;
        const test = setUp({ harnesses: [harness] });
        await test.chat.start({
          harness: FAKE_HARNESS_ID,
          projectDir: PROJECT_DIR,
          profile: 'personal',
          role: null,
        });
        await flush();
        await test.chat.send(ROW_ID, IDLE_SEND);
        await flush();
        return test;
      },
    },
    {
      given: 'a clear pending',
      arrange: async () => {
        const { harness, control } = idDroppingHarness();
        const test = setUp({ harnesses: [harness] });
        await test.chat.start({
          harness: FAKE_HARNESS_ID,
          projectDir: PROJECT_DIR,
          profile: 'personal',
          role: null,
        });
        await flush();
        control.reportsIds = false;
        await test.chat.clear(ROW_ID);
        await flush();
        await test.chat.send(ROW_ID, IDLE_SEND);
        await flush();
        return test;
      },
    },
    {
      given: 'nothing sent',
      arrange: async () => {
        const test = setUp();
        await test.chat.start({
          harness: FAKE_HARNESS_ID,
          projectDir: PROJECT_DIR,
          profile: 'personal',
          role: null,
        });
        await flush();
        return test;
      },
    },
  ])(
    'restart_NoConversationToResume_SaysSoAndStartsNothing given $given',
    async ({ arrange }) => {
      const test = await arrange();
      const processes = test.chat.sessions()[0].running ? 1 : 0;
      const callsBefore = test.harness.processes.map(
        (process) => process.calls.length,
      );

      await test.chat.restart(ROW_ID);
      await flushRestart();

      expect(processes).toBe(1);
      expect(noticesOf(test).at(-1)).toEqual(NOTHING_TO_RESTART_NOTICE);
      expect(answersOf(test)).toEqual([NOTHING_TO_RESTART_NOTICE.text]);
      expect(
        test.harness.processes.map((process) => process.calls.length),
      ).toEqual(callsBefore);
    },
  );

  // Breaks if an unknown or stopping row is acted on, or a row waiting on
  // its harness restarts instead of refusing as a send does.
  it.each<{
    given: string;
    sessionId: string;
    arrange(test: ReturnType<typeof setUp>): void;
    logged: string | null;
    rejects: string | null;
  }>([
    {
      given: 'an unknown session',
      sessionId: 'row-x',
      arrange: () => undefined,
      logged: 'restart for unknown session row-x ignored',
      rejects: null,
    },
    {
      given: 'detachAll',
      sessionId: ROW_ID,
      arrange: (test) => void test.chat.detachAll(),
      logged: `restart for session ${ROW_ID} ignored: chat is stopping`,
      rejects: null,
    },
    {
      given: 'a row waiting on its harness',
      sessionId: ROW_ID,
      arrange: (test) => test.leave(FAKE_HARNESS_ID),
      logged: null,
      rejects: 'Fake is not loaded',
    },
  ])(
    'restart_Guarded_StartsNothing given $given',
    async ({ sessionId, arrange, logged, rejects }) => {
      const test = await startedAndSent();
      arrange(test);

      const restarting = test.chat.restart(sessionId);
      if (rejects === null) {
        await restarting;
      } else {
        await expect(restarting).rejects.toThrow(rejects);
      }
      await flushRestart();

      expect(test.harness.processes).toHaveLength(1);
      if (logged !== null) {
        expect(test.logged).toContain(logged);
      }
    },
  );

  // Breaks if a failed start leaves the row looking alive, shows no reason,
  // resolves as if the restart worked, ends a running row unheard by
  // listeners, or reports a resting row's long-gone process as ended again.
  it.each<{
    given: string;
    arrange(
      test: Awaited<ReturnType<typeof startedAndSent>>,
    ): void | Promise<void>;
    processEnded: object[];
  }>([
    {
      given: 'a running row',
      arrange: () => undefined,
      processEnded: [
        {
          sessionId: ROW_ID,
          hostSessionId: 'fake-session-1',
          reason: 'crash',
          code: null,
          error: 'spawn failed',
        },
      ],
    },
    {
      given: 'a restart waiting on work that ended at idle',
      arrange: async (test) => {
        test.process.events.agentEvent(backgroundEvent(1000, 1));
        await test.chat.restart(ROW_ID);
        test.process.events.agentEvent(backgroundEvent(1000, 0));
      },
      processEnded: [
        {
          sessionId: ROW_ID,
          hostSessionId: 'fake-session-1',
          reason: 'crash',
          code: null,
          error: 'spawn failed',
        },
      ],
    },
    {
      given: 'a resting row',
      arrange: (test) => test.process.events.ended({ code: 0, error: null }),
      processEnded: [],
    },
  ])(
    'restart_StartThrows_RestsTheRowWithTheReasonAndRejects given $given',
    async ({ arrange, processEnded }) => {
      const test = await startedAndSent();
      await arrange(test);
      await flush();
      const emittedFrom = test.emitted.length;
      const restedFrom = test.sent('sessionRested').length;
      test.harness.failNextStart('spawn failed');

      await expect(test.chat.restart(ROW_ID)).rejects.toThrow('spawn failed');
      await flush();

      expect(test.chat.sessions()[0].running).toBe(false);
      expect(test.chat.sessions()[0].activity).toBe('idle');
      expect(noticesOf(test).at(-1)).toEqual({
        kind: 'notice',
        tone: 'error',
        text: 'Restart failed: spawn failed',
      });
      expect(test.sent('sessionRested').slice(restedFrom)).toEqual([
        { sessionId: ROW_ID, error: 'spawn failed' },
      ]);
      expect(
        test.emitted
          .slice(emittedFrom)
          .filter((each) => each.event === 'processEnded')
          .map((each) => each.data),
      ).toEqual(processEnded);
    },
  );

  // Breaks if a clear runs into a restart starting its process instead of
  // refusing, so two starts race on one row.
  it('restart_ClearWhileStarting_Rejects', async () => {
    const test = await startedAndSent();
    test.harness.holdEnd();
    const restarting = test.chat.restart(ROW_ID);
    await flush();

    await expect(test.chat.clear(ROW_ID)).rejects.toThrow(
      `session ${ROW_ID} is restarting`,
    );
    test.harness.releaseEnd();
    await restarting;
    await flushRestart();

    expect(startsOf(test)).toHaveLength(2);
    expect(noticesOf(test).at(-1)).toEqual(RESTARTED_NOTICE);
  });

  it('restart_PickWhileNoProcess_TheNextStartCarriesIt', async () => {
    const test = await startedAndSent();
    test.harness.holdEnd();
    const restarting = test.chat.restart(ROW_ID);
    await flush();

    test.chat.setControl(ROW_ID, 'mode', 'plan');
    test.chat.setControl(ROW_ID, 'effort', 'high');
    test.chat.setControl(ROW_ID, 'model', 'fake-large');
    test.harness.releaseEnd();
    await restarting;
    await flushRestart();

    expect(test.harness.processes.at(-1)?.request.controls).toEqual({
      mode: 'plan',
      effort: 'high',
      model: 'fake-large',
    });
  });

  // Breaks if a pick the agent never took is confirmed by the report of the
  // model a later typed value stands for.
  it('restart_TypedAfterAnUnconfirmedPick_PassesTheTypedModel', async () => {
    const test = await startedAndSent();
    const { events } = test.harness.processes[0];
    const report = events.controls;
    events.controls = () => {};
    test.chat.setControl(ROW_ID, 'model', 'fake-large');
    await flush();
    events.controls = report;
    const controls = test.chat
      .sessions()[0]
      .controls.map((control) =>
        control.id === 'model' ? { ...control, value: 'fake-large' } : control,
      );

    events.controls(
      controls.map((control) =>
        control.id === 'model' ? { ...control, value: 'fake-small' } : control,
      ),
      { model: 'fake-plan' },
    );
    events.controls(controls);
    await test.chat.restart(ROW_ID);
    await flushRestart();

    expect(test.harness.processes.at(-1)?.request.controls.model).toBe(
      'fake-plan',
    );
  });

  // A typed value outside the choices goes on as typed, not as the choice the
  // control shows for it.
  it('restart_TypedModel_PassedWithoutTheReportedValues', async () => {
    const test = await startedAndSent();
    const reported: Record<string, string> = {
      mode: 'plan',
      effort: 'high',
      model: 'fake-large',
    };
    test.harness.processes[0].events.controls(
      test.chat.sessions()[0].controls.map((control) => ({
        ...control,
        value: reported[control.id] ?? null,
      })),
      { model: 'fake-large[1m]' },
    );

    await test.chat.restart(ROW_ID);
    await flushRestart();

    expect(test.harness.processes).toHaveLength(2);
    expect(test.harness.processes[1].request.controls).toEqual({
      mode: 'plan',
      model: 'fake-large[1m]',
    });
  });

  // Breaks if a close during the swap lets the restart start a process,
  // resolves its call as if it worked, or keeps the old process's
  // `sessionEnded` from listeners though no process goes on with the host id.
  it('restart_ClosedWhileEnding_RejectsAndTheSessionEnds', async () => {
    const test = await startedAndSent();
    test.harness.holdEnd();
    const restarting = test.chat.restart(ROW_ID);
    await flush();
    const emittedFrom = test.emitted.length;

    test.chat.closed(ROW_ID, 'user');
    test.harness.releaseEnd();

    await expect(restarting).rejects.toThrow(
      `session ${ROW_ID} closed while restarting`,
    );
    await flushRestart();
    expect(test.harness.processes).toHaveLength(1);
    expect(
      test.emitted
        .slice(emittedFrom)
        .filter(
          (each) =>
            each.event === 'agentEvent' &&
            each.data.event.type === 'sessionEnded',
        ),
    ).toHaveLength(1);
  });

  // Breaks if a waiting restart outlives the row's rest, clear or close and
  // runs on a later process, or a rest drops it without saying so.
  it.each<{
    given: string;
    // A row whose restart waits.
    arrange(): Promise<ReturnType<typeof setUp>>;
    act(test: ReturnType<typeof setUp>): Promise<void> | void;
    dropNotices: number;
  }>([
    {
      given: 'a rest',
      arrange: waitingMidTurn,
      act: (test) =>
        test.harness.processes[0].events.ended({ code: 0, error: null }),
      dropNotices: 1,
    },
    {
      given: 'a clear',
      arrange: waitingMidTurn,
      act: async (test) => {
        await test.chat.clear(ROW_ID);
      },
      dropNotices: 0,
    },
    {
      given: 'a close',
      arrange: waitingMidTurn,
      act: (test) => test.chat.closed(ROW_ID, 'user'),
      dropNotices: 0,
    },
    {
      given: 'the harness leaving',
      arrange: waitingMidTurn,
      act: (test) => test.leave(FAKE_HARNESS_ID),
      dropNotices: 1,
    },
    {
      given: 'a failed attach',
      arrange: async () => {
        const test = setUp();
        test.harness.scriptAttach('p1', { outcome: 'reject', message: 'x' });
        restoreOne(test, hostedRecord({ sent: true }), [hostedP1()]);
        await test.chat.restart(ROW_ID);
        return test;
      },
      act: () => flush(),
      dropNotices: 1,
    },
  ])(
    'restart_WaitingThenRowGoes_DropsTheRestart given $given',
    async ({ arrange, act, dropNotices }) => {
      const test = await arrange();

      await act(test);
      await flushRestart();
      test.harness.processes.at(-1)?.events.activity('idle');
      await flushRestart();

      expect(
        test.harness.processes.some((process) =>
          process.calls.some((call) => call.method === 'compact'),
        ),
      ).toBe(false);
      expect(
        test.harness.processes.filter((process) => process.request.resume),
      ).toEqual([]);
      expect(
        answersOf(test).filter((text) => text === RESTART_DROPPED_NOTICE.text),
      ).toHaveLength(dropNotices);
    },
  );

  // Breaks if the restart's process ending before its first idle leaves the
  // restart running, its call unsettled, or starts its compaction.
  it('restart_NewProcessEndsBeforeItsFirstIdle_SettlesTheRestart', async () => {
    const { harness, releaseIdle } = firstIdleHoldingHarness();
    const test = await startedAndSent({ harnesses: [harness] });
    let isSettled = false;
    const restarting = test.chat.restart(ROW_ID).then(() => {
      isSettled = true;
    });
    await flushRestart();
    const isSettledBeforeEnd = isSettled;

    harness.processes[1].events.ended({ code: 1, error: 'crashed' });
    releaseIdle();
    await restarting;
    await flushRestart();

    expect(isSettledBeforeEnd).toBe(false);
    expect(test.chat.sessions()[0].running).toBe(false);
    expect(harness.processes[1].calls).not.toContainEqual({
      method: 'compact',
    });
    expect(noticesOf(test)).not.toContainEqual(RESTARTED_NOTICE);
  });

  // Breaks if a restart whose compaction does not start keeps the queue
  // waiting or says the new rules loaded.
  it('restart_CompactionNotStarted_SaysSoThenWritesTheQueue', async () => {
    const harness = compactRefusingHarness();
    const test = await startedAndSent({ harnesses: [harness] });
    harness.holdEnd();
    const restarting = test.chat.restart(ROW_ID);
    await flush();
    await test.chat.send(ROW_ID, LATER);

    harness.releaseEnd();
    await restarting;
    await flushRestart();

    expect(noticesOf(test)).toContainEqual({
      kind: 'notice',
      tone: 'info',
      text: 'Session restarted. The compaction failed (not started); rules already current',
    });
    expect(noticesOf(test)).not.toContainEqual(RESTARTED_NOTICE);
    expect(
      harness.processes[1].calls.flatMap((call) =>
        call.method === 'send' ? [call.text] : [],
      ),
    ).toEqual([LATER.text]);
  });

  // Breaks if a compaction that did not finish reports the new rules loaded,
  // counts the restart as failed, or leaves the changed rules off the next
  // turn.
  it('restart_CompactionInterrupted_RestartsAndCarriesTheChangedRules', async () => {
    let rules = 'rules v1';
    const test = setUp();
    test.chat.addRowInstructions(() => rules);
    await startWithSend(test);
    rules = 'rules v2';
    test.harness.holdCompactions();
    const emittedFrom = test.emitted.length;
    await test.chat.restart(ROW_ID);
    await flush();

    test.harness.processes[1].events.agentEvent(
      compactionEndedEvent('interrupted'),
    );
    test.harness.processes[1].events.activity('idle');
    await flush();
    await test.chat.send(ROW_ID, LATER);
    await flush();

    expect({
      notice: noticesOf(test).at(-1),
      restarted: test.emitted
        .slice(emittedFrom)
        .filter((each) => each.event === 'sessionRestarted')
        .map((each) => each.data),
      sent: sentTexts(test.harness.processes[1]),
    }).toEqual({
      notice: {
        kind: 'notice',
        tone: 'info',
        text: 'Session restarted. The compaction failed (interrupted), so rule changes go with your next message',
      },
      restarted: [{ sessionId: ROW_ID, compacted: false }],
      sent: [`${pinsNote('rules v2', 'rules v1')}\n\n${LATER.text}`],
    });
  });

  // Breaks if a restart with no gate asking compacts anyway, holds the queue,
  // or leaves the changed rules off the next turn; or if a turn after the one
  // that took them in carries them again.
  it('restart_NoGateAsks_SkipsTheCompactionAndCarriesTheChangedRules', async () => {
    let rules = 'rules v1';
    const test = setUp({ restartCompacts: false });
    test.chat.addRowInstructions(() => rules);
    await startWithSend(test);
    rules = 'rules v2';
    const emittedFrom = test.emitted.length;

    await test.chat.restart(ROW_ID);
    await flushRestart();
    await test.chat.send(ROW_ID, LATER);
    await flush();
    await test.chat.send(ROW_ID, { text: 'after', images: [] });
    await flush();

    const restarted = test.harness.processes[1];
    expect({
      compacts: restarted.calls.filter((call) => call.method === 'compact'),
      notice: noticesOf(test).at(-1),
      restarted: test.emitted
        .slice(emittedFrom)
        .filter((each) => each.event === 'sessionRestarted')
        .map((each) => each.data),
      sent: sentTexts(restarted),
    }).toEqual({
      compacts: [],
      notice: {
        kind: 'notice',
        tone: 'info',
        text: 'Session restarted: rule changes go with your next message',
      },
      restarted: [{ sessionId: ROW_ID, compacted: false }],
      sent: [`${pinsNote('rules v2', 'rules v1')}\n\n${LATER.text}`, 'after'],
    });
  });

  // Breaks if a restart whose rules did not change says changes are coming or
  // posts a note.
  it('restart_NoGateAsksAndNothingChanged_SaysTheRulesAreCurrent', async () => {
    const test = setUp({ restartCompacts: false });
    test.chat.addRowInstructions(() => 'rules v1');
    await startWithSend(test);

    await test.chat.restart(ROW_ID);
    await flushRestart();
    await test.chat.send(ROW_ID, LATER);
    await flush();

    expect({
      notice: noticesOf(test).at(-1),
      sent: sentTexts(test.harness.processes[1]),
    }).toEqual({
      notice: {
        kind: 'notice',
        tone: 'info',
        text: 'Session restarted: rules already current',
      },
      sent: [LATER.text],
    });
  });

  // Breaks if a resting row a send resumes keeps its old rules, the note
  // names a block that is still in force, or the note survives a reload of
  // the saved row.
  it('resume_RestingRowWithChangedRules_NextTurnCarriesThem', async () => {
    let rules = ['rules v1', 'standing v1'];
    const test = setUp({ restartCompacts: false });
    test.chat.restore(NOTHING_SAVED, []);
    test.chat.addRowInstructions(() => rules);
    await startWithSend(test);
    test.harness.processes[0].events.ended({ code: 0, error: null });
    await flush();
    rules = ['rules v1', 'standing v2'];

    await test.chat.send(ROW_ID, LATER);
    await flushRestart();

    expect({
      sent: sentTexts(test.harness.processes[1]),
      pins: test.saved.last()?.sessions[0].pins,
    }).toEqual({
      sent: [`${pinsNote('standing v2', 'standing v1')}\n\n${LATER.text}`],
      pins: {
        held: ['rules v1', 'standing v2'],
        launch: ['rules v1', 'standing v2'],
        due: false,
      },
    });
  });

  // Breaks if a note goes out while a reader has not read its blocks, naming
  // its block gone, or if the row stops being due before the read lands.
  it('resume_ReaderNotReadYet_NoteWaitsForTheRead', async () => {
    let rules: string | undefined = 'rules v1';
    const test = setUp({ restartCompacts: false });
    test.chat.addRowInstructions(({ start }) => (start ? 'rules v1' : rules));
    await startWithSend(test);
    test.harness.processes[0].events.ended({ code: 0, error: null });
    await flush();
    rules = undefined;

    await test.chat.send(ROW_ID, LATER);
    await flushRestart();
    rules = 'rules v2';
    await test.chat.send(ROW_ID, { text: 'after', images: [] });
    await flush();

    expect(sentTexts(test.harness.processes[1])).toEqual([
      LATER.text,
      `${pinsNote('rules v2', 'rules v1')}\n\nafter`,
    ]);
  });

  // Breaks if a compaction the harness ran leaves the row's conversation on
  // the blocks its process started with and no note follows.
  it('compaction_HarnessCompactedAfterRulesChanged_NextTurnCarriesThem', async () => {
    let rules = 'rules v1';
    const test = setUp({ restartCompacts: false });
    test.chat.addRowInstructions(() => rules);
    await startWithSend(test);
    rules = 'rules v2';

    test.harness.processes[0].events.agentEvent(compactionEndedEvent('done'));
    await flush();
    await test.chat.send(ROW_ID, LATER);
    await flush();

    expect(sentTexts(test.harness.processes[0]).at(-1)).toBe(
      `${pinsNote('rules v2', 'rules v1')}\n\n${LATER.text}`,
    );
  });

  // Breaks if a row saved before pins were kept is trusted to hold the
  // current blocks at its first resume.
  it('resume_SavedWithoutPins_NextTurnCarriesEveryBlock', async () => {
    const test = setUp({ restartCompacts: false });
    test.chat.addRowInstructions(() => ['rules', 'standing']);
    restoreOne(test, record('host-a', { sent: true }), []);

    await test.chat.send(ROW_ID, LATER);
    await flushRestart();

    expect(sentTexts(test.harness.processes[0])).toEqual([
      `${appNoteBlock('chat', pinsChangedNote(null, ['rules', 'standing']) ?? '')}\n\n${LATER.text}`,
    ]);
  });

  it('pinsMoved_TwiceBeforeATurn_GivesOneNote', async () => {
    let rules = 'rules v1';
    const test = setUp();
    test.chat.addRowInstructions(() => rules);
    await startWithSend(test);

    rules = 'rules v2';
    test.chat.pinsMoved(ROW_ID);
    rules = 'rules v3';
    test.chat.pinsMoved(ROW_ID);
    test.chat.pinsMoved('no such row');
    await test.chat.send(ROW_ID, LATER);
    await flush();
    await test.chat.send(ROW_ID, { text: 'after', images: [] });
    await flush();

    expect(sentTexts(test.harness.processes[0]).slice(-2)).toEqual([
      `${pinsNote('rules v3', 'rules v1')}\n\n${LATER.text}`,
      'after',
    ]);
  });

  it('pinsMoved_BetweenTheReadAndTheDelivery_NotesAgainNextTurn', async () => {
    let rules = 'rules v1';
    const test = setUp();
    test.chat.addRowInstructions(() => rules);
    await startWithSend(test);
    rules = 'rules v2';
    test.chat.pinsMoved(ROW_ID);
    test.chat.addSendPrefix(() => {
      if (rules === 'rules v2') {
        rules = 'rules v3';
        test.chat.pinsMoved(ROW_ID);
      }
      return null;
    });

    await test.chat.send(ROW_ID, LATER);
    await flush();
    await test.chat.send(ROW_ID, { text: 'after', images: [] });
    await flush();

    expect(sentTexts(test.harness.processes[0]).slice(-2)).toEqual([
      `${pinsNote('rules v2', 'rules v1')}\n\n${LATER.text}`,
      `${pinsNote('rules v3', 'rules v2')}\n\nafter`,
    ]);
  });

  it('compaction_BetweenTheReadAndTheDelivery_NotesAgainNextTurn', async () => {
    let rules = 'rules v1';
    const test = setUp({ restartCompacts: false });
    test.chat.addRowInstructions(() => rules);
    await startWithSend(test);
    rules = 'rules v2';
    test.chat.pinsMoved(ROW_ID);
    let compactions = 0;
    test.chat.addSendPrefix(() => {
      if (compactions === 0) {
        compactions += 1;
        test.harness.processes[0].events.agentEvent(
          compactionEndedEvent('done'),
        );
      }
      return null;
    });

    await test.chat.send(ROW_ID, LATER);
    await flush();
    await test.chat.send(ROW_ID, { text: 'after', images: [] });
    await flush();

    expect(sentTexts(test.harness.processes[0]).slice(-2)).toEqual([
      `${pinsNote('rules v2', 'rules v1')}\n\n${LATER.text}`,
      `${pinsNote('rules v2', 'rules v1')}\n\nafter`,
    ]);
  });

  it('start_UnreadBlocks_PassesTheirTexts', async () => {
    const test = setUp();
    test.chat.addRowInstructions(() => [
      'rules',
      { unread: 'Standing (a)', text: 'Standing (a)\nNot read: run it.' },
      { unread: 'Research index (', text: null },
    ]);

    await startWithSend(test);

    expect(test.harness.processes[0].request.instructions).toEqual([
      'rules',
      'Standing (a)\nNot read: run it.',
    ]);
  });

  it('pinsMoved_HeldBlockUnread_StaysHeldAndUnnamed', async () => {
    let blocks: readonly PinnedBlock[] = ['rules v1', 'Standing (a)\nD1 x'];
    const test = setUp();
    test.chat.restore(NOTHING_SAVED, []);
    test.chat.addRowInstructions(() => blocks);
    await startWithSend(test);
    blocks = [
      'rules v2',
      { unread: 'Standing (a)', text: 'Standing (a)\nNot read: run it.' },
      { unread: 'Standing (', text: null },
    ];
    test.chat.pinsMoved(ROW_ID);

    await test.chat.send(ROW_ID, LATER);
    await flush();

    expect({
      sent: sentTexts(test.harness.processes[0]).at(-1),
      held: test.saved.last()?.sessions[0].pins.held,
    }).toEqual({
      sent: `${pinsNote('rules v2', 'rules v1')}\n\n${LATER.text}`,
      held: ['rules v2', 'Standing (a)\nD1 x'],
    });
  });

  it.each([
    {
      name: 'its text goes',
      held: ['rules'],
      text: 'Standing (a)\nNot read: run it.',
      note: pinsChangedNote(
        ['rules'],
        ['rules', 'Standing (a)\nNot read: run it.'],
      ),
    },
    { name: 'no text, no note', held: ['rules'], text: null, note: null },
    {
      name: 'its text goes to an unknown conversation',
      held: null,
      text: 'Standing (a)\nNot read: run it.',
      note: pinsChangedNote(null, ['rules', 'Standing (a)\nNot read: run it.']),
    },
  ])('resume_UnreadBlockNotHeld: $name', async ({ held, text, note }) => {
    const test = setUp({ restartCompacts: false });
    test.chat.addRowInstructions(() => [
      'rules',
      { unread: 'Standing (a)', text },
    ]);
    restoreOne(
      test,
      record('host-a', {
        sent: true,
        pins: { held, launch: held, due: false },
      }),
      [],
    );

    await test.chat.send(ROW_ID, LATER);
    await flushRestart();

    expect(sentTexts(test.harness.processes[0])).toEqual([
      note === null
        ? LATER.text
        : `${appNoteBlock('chat', note)}\n\n${LATER.text}`,
    ]);
  });

  it('pinsMoved_OnlyTheNotShownLineChanged_GoesWithTheNextNote', async () => {
    const decisions = (count: number) =>
      `Decisions (a)\nD1 Frames are stored whole.\nNot shown: ${count} more in force.`;
    let blocks = ['rules v1', decisions(3)];
    const test = setUp();
    test.chat.addRowInstructions(() => blocks);
    await startWithSend(test);

    blocks = ['rules v1', decisions(4)];
    test.chat.pinsMoved(ROW_ID);
    await test.chat.send(ROW_ID, LATER);
    await flush();
    blocks = ['rules v2', decisions(4)];
    test.chat.pinsMoved(ROW_ID);
    await test.chat.send(ROW_ID, { text: 'after', images: [] });
    await flush();

    const note = pinsChangedNote(['rules v1', decisions(3)], blocks) ?? '';
    expect(note).toContain('Not shown: 4 more');
    expect(sentTexts(test.harness.processes[0]).slice(-2)).toEqual([
      LATER.text,
      `${appNoteBlock('chat', note)}\n\nafter`,
    ]);
  });

  it.each([
    { name: 'unchanged', line: '- Never push.', note: null },
    {
      name: 'one line changed',
      line: '- Push when asked.',
      note: 'Changed in "# Rules":\n- Push when asked.\n\nNo longer in this block:\n- Never push.',
    },
  ])(
    'pinsMoved_RowReopenedAfterAnAppRestart: $name',
    async ({ line, note }) => {
      const rules = (last: string) =>
        [
          '# Rules',
          '- Read the file before you change any line of it.',
          '- Report what blocked you and stop there.',
          '- Run the touched tests and say what they printed.',
          last,
        ].join('\n');
      const held = [rules('- Never push.')];
      const test = setUp({ restartCompacts: false });
      test.chat.addRowInstructions(() => rules(line));
      restoreOne(
        test,
        record('host-a', {
          sent: true,
          pins: { held, launch: held, due: false },
        }),
        [],
      );
      test.chat.pinsMoved(ROW_ID);

      await test.chat.send(ROW_ID, LATER);
      await flushRestart();

      const [sent] = sentTexts(test.harness.processes[0]);
      expect(sent.endsWith(LATER.text)).toBe(true);
      expect(sent.includes(note ?? 'Pinned instructions')).toBe(note !== null);
      expect(sent.includes('Read the file')).toBe(false);
    },
  );

  // Breaks if the swap drops the row's owner, role or headless flag.
  it('restart_RowFlags_KeptAcrossTheSwap', async () => {
    const test = setUp();
    restoreOne(
      test,
      record('host-a', {
        sent: true,
        owner: 'forms',
        role: 'manager',
        headless: true,
      }),
      [],
    );
    await test.chat.send(ROW_ID, { ...IDLE_SEND, byUser: true });
    await flush();

    await test.chat.restart(ROW_ID);
    await flushRestart();

    expect(startsOf(test)).toHaveLength(2);
    expect(test.chat.sessions()[0]).toMatchObject({
      running: true,
      headless: true,
    });
    expect(test.saved.last()?.sessions[0]).toMatchObject({
      owner: 'forms',
      role: 'manager',
      headless: true,
    });
    expect(test.sentReturned()).toEqual([]);
  });

  // Breaks if the restart's start reuses the first start's instructions
  // instead of asking the readers again.
  it('restart_Start_AsksTheRowInstructionsAgain', async () => {
    const test = setUp();
    let reads = 0;
    test.chat.addRowInstructions(() => {
      reads += 1;
      return `rules ${reads}`;
    });
    await test.chat.start({
      harness: FAKE_HARNESS_ID,
      projectDir: PROJECT_DIR,
      profile: 'personal',
      role: null,
    });
    await flush();
    await test.chat.send(ROW_ID, IDLE_SEND);
    await flush();

    await test.chat.restart(ROW_ID);
    await flushRestart();

    expect(
      test.harness.processes.map((process) => process.request.instructions),
    ).toEqual([['rules 1'], ['rules 2']]);
  });

  it.each<{
    outcome: WaitOutcome;
    starts: number;
    compactGateCalls: number;
    calls: string[];
    reasons: string[];
    noticesAdded: number;
    restarted: object[];
  }>([
    {
      outcome: { action: 'send' },
      starts: 2,
      compactGateCalls: 0,
      calls: [LATER.text],
      reasons: [],
      noticesAdded: 1,
      restarted: [{ sessionId: ROW_ID, compacted: false }],
    },
    {
      outcome: { action: 'next' },
      starts: 2,
      compactGateCalls: 1,
      calls: ['compact', LATER.text],
      reasons: [RESTART_REASON],
      noticesAdded: 1,
      restarted: [{ sessionId: ROW_ID, compacted: true }],
    },
    {
      outcome: { action: 'compact', reason: 'the script failed' },
      starts: 2,
      compactGateCalls: 0,
      calls: ['compact', LATER.text],
      reasons: ['the script failed'],
      noticesAdded: 1,
      restarted: [{ sessionId: ROW_ID, compacted: true }],
    },
    {
      outcome: { action: 'taken' },
      starts: 1,
      compactGateCalls: 0,
      calls: [IDLE_SEND.text, LATER.text],
      reasons: [],
      noticesAdded: 0,
      restarted: [],
    },
  ])(
    'restartGate_Outcome_ActsOnTheRestart given $outcome.action',
    async ({ outcome, ...expected }) => {
      const test = await startedAndSent({ restartCompacts: false });
      const { gate, resolve } = gateThatWaits();
      let compactGateCalls = 0;
      test.chat.addRestartCompactGate(() => {
        compactGateCalls += 1;
        return true;
      });
      test.chat.addRestartGate(gate);
      const noticesBefore = noticesOf(test).length;
      const emittedFrom = test.emitted.length;

      const restarting = test.chat.restart(ROW_ID);
      await test.chat.send(ROW_ID, LATER);
      await flush();
      const callsInTheWait = test.process.calls.map((call) => call.method);
      resolve(outcome);
      await restarting;
      await flushRestart();

      const reasons = test
        .sent('compaction')
        .flatMap(({ compaction }) => compaction?.reason ?? []);
      expect(callsInTheWait).toEqual(['send']);
      expect({
        starts: startsOf(test).length,
        compactGateCalls,
        calls: test.harness.processes
          .at(-1)
          ?.calls.map((call) =>
            call.method === 'send' ? call.text : call.method,
          ),
        reasons: [...new Set(reasons)],
        noticesAdded: noticesOf(test).length - noticesBefore,
        restarted: test.emitted
          .slice(emittedFrom)
          .filter((each) => each.event === 'sessionRestarted')
          .map((each) => each.data),
      }).toEqual(expected);
    },
  );

  it('restartGate_WaitedForATurn_AskedAtItsIdle', async () => {
    const test = await startedAndSent();
    const { gate, resolve, asked } = gateThatWaits();
    test.chat.addRestartGate(gate);
    test.activity('working');

    await test.chat.restart(ROW_ID);
    const askedInTheTurn = asked();
    test.activity('idle');
    await flushRestart();
    const atItsIdle = { asked: asked(), starts: startsOf(test).length };
    resolve({ action: 'send' });
    await flushRestart();

    expect(askedInTheTurn).toBe(0);
    expect(atItsIdle).toEqual({ asked: 1, starts: 1 });
    expect(startsOf(test)).toHaveLength(2);
  });

  it('restartGate_TurnStartsInTheWait_WaitsForItsIdleAndAsksAgain', async () => {
    const test = await startedAndSent();
    const { gate, resolve, asked } = gateThatWaits();
    test.chat.addRestartGate(gate);

    const restarting = test.chat.restart(ROW_ID);
    await flush();
    test.activity('working');
    resolve({ action: 'send' });
    await restarting;
    const startsInTheTurn = startsOf(test).length;
    test.activity('idle');
    await flushRestart();

    expect(noticesOf(test)).toContainEqual(RESTART_WAITS_NOTICE);
    expect({
      startsInTheTurn,
      asked: asked(),
      starts: startsOf(test).length,
    }).toEqual({ startsInTheTurn: 1, asked: 2, starts: 2 });
  });

  it('restartGate_RestingRow_NotAsked', async () => {
    const test = await startedAndSent();
    const { gate, asked } = gateThatWaits();
    test.chat.addRestartGate(gate);
    test.process.events.ended({ code: 0, error: null });
    await flush();

    await test.chat.restart(ROW_ID);
    await flushRestart();

    expect(asked()).toBe(0);
    expect(startsOf(test)).toHaveLength(2);
  });

  it('restartGate_RowClosesInTheWait_CallSettles', async () => {
    const test = await startedAndSent();
    const { gate, resolve } = gateThatWaits();
    test.chat.addRestartGate(gate);

    const restarting = test.chat.restart(ROW_ID);
    await flush();
    test.chat.closed(ROW_ID, 'user');

    await expect(restarting).resolves.toBeUndefined();
    resolve({ action: 'send' });
    await flushRestart();
    expect(startsOf(test)).toHaveLength(1);
  });

  it('restartGate_SecondRestartInTheWait_Ignored', async () => {
    const test = await startedAndSent();
    const { gate, resolve, asked } = gateThatWaits();
    test.chat.addRestartGate(gate);

    const restarting = test.chat.restart(ROW_ID);
    await flush();
    await test.chat.restart(ROW_ID);
    resolve({ action: 'send' });
    await restarting;
    await flushRestart();

    expect(asked()).toBe(1);
    expect(startsOf(test)).toHaveLength(2);
  });
});

// A change to a session's work at `at`: the activity its harness reports, its
// one permission call asked or answered, or its one background task starting (1)
// or finishing (0).
type ClockStep =
  | { at: number; activity: ProcessActivity }
  | { at: number; permission: 'asked' | 'answered' }
  | { at: number; background: 0 | 1 };

function backgroundEvent(at: number, background: 0 | 1): AgentEvent {
  return background === 1
    ? {
        type: 'taskStarted',
        at,
        taskId: 'task-1',
        agentId: MAIN_AGENT_ID,
        description: 'server',
        command: null,
        background: true,
      }
    : { type: 'taskFinished', at, taskId: 'task-1', outcome: 'done' };
}

function runClockSteps(
  test: Awaited<ReturnType<typeof started>>,
  steps: readonly ClockStep[],
) {
  for (const step of steps) {
    test.setNow(step.at);
    if ('activity' in step) {
      test.activity(step.activity);
    } else if ('background' in step) {
      test.process.events.agentEvent(backgroundEvent(step.at, step.background));
    } else if (step.permission === 'asked') {
      // Raised straight through the process's events, as the fake would one
      // microtask later, so the step lands at its own clock time.
      test.process.events.permission({
        entry: {
          kind: 'permission',
          id: 'fake-permission-1',
          at: step.at,
          toolName: 'Bash',
          input: { command: 'ls' },
          summary: 'ls',
          answer: null,
          raw: [],
        },
      });
    } else {
      test.chat.answerPermission(ROW_ID, 'fake-permission-1', {
        allowed: true,
        reason: null,
      });
    }
  }
}

describe('createChatSessions active time', () => {
  it.each<{ given: string; steps: ClockStep[]; expected: ActiveTime[] }>([
    {
      given: 'working, then idle',
      steps: [
        { at: 1000, activity: 'working' },
        { at: 4000, activity: 'idle' },
      ],
      expected: [
        { totalMs: 0, since: 1000 },
        { totalMs: 3000, since: null },
      ],
    },
    {
      given: 'working, a permission asked, then answered',
      steps: [
        { at: 1000, activity: 'working' },
        { at: 4000, permission: 'asked' },
        { at: 9000, permission: 'answered' },
      ],
      expected: [
        { totalMs: 0, since: 1000 },
        { totalMs: 3000, since: null },
        { totalMs: 3000, since: 9000 },
      ],
    },
    {
      given: 'working with background running through a permission wait',
      steps: [
        { at: 1000, activity: 'working' },
        { at: 2000, background: 1 },
        { at: 4000, permission: 'asked' },
        { at: 9000, permission: 'answered' },
      ],
      expected: [{ totalMs: 0, since: 1000 }],
    },
    {
      given: 'working, idle with background running, then background over',
      steps: [
        { at: 1000, activity: 'working' },
        { at: 2000, background: 1 },
        { at: 5000, activity: 'idle' },
        { at: 9000, background: 0 },
      ],
      expected: [
        { totalMs: 0, since: 1000 },
        { totalMs: 8000, since: null },
      ],
    },
    {
      given: 'a permission waiting, background starting then over',
      steps: [
        { at: 500, activity: 'working' },
        { at: 1000, permission: 'asked' },
        { at: 2000, background: 1 },
        { at: 6000, background: 0 },
      ],
      expected: [
        { totalMs: 0, since: 500 },
        { totalMs: 500, since: null },
        { totalMs: 500, since: 2000 },
        { totalMs: 4500, since: null },
      ],
    },
  ])(
    'activeTime_WorkSteps_SendsEachStartAndStop: $given',
    async ({ steps, expected }) => {
      const test = await started();

      runClockSteps(test, steps);

      expect(test.sent('activeTime').map((sent) => sent.activeTime)).toEqual(
        expected,
      );
      expect(test.chat.sessions()[0].activeTime).toEqual(expected.at(-1));
    },
  );

  it('activeTime_ClockStopsWithNoOtherSave_SnapshotCarriesTheStoppedTotal', async () => {
    const test = await started();
    test.chat.restore(NOTHING_SAVED, []);

    runClockSteps(test, [
      { at: 1000, activity: 'working' },
      { at: 2000, background: 1 },
      { at: 5000, activity: 'idle' },
      { at: 9000, background: 0 },
    ]);

    expect(test.saved.last()?.sessions[0].activeMs).toBe(8000);
  });

  const CLOCK_RUNNING: { given: string; steps: ClockStep[] }[] = [
    { given: 'working', steps: [{ at: 1000, activity: 'working' }] },
    { given: 'with background only', steps: [{ at: 1000, background: 1 }] },
    {
      given: 'working with background',
      steps: [
        { at: 1000, activity: 'working' },
        { at: 2000, background: 1 },
      ],
    },
  ];

  it('restore_SavedActiveMs_SessionStartedCarriesThePausedTotal', () => {
    const test = setUp();

    test.chat.restore(
      {
        sessions: [record('host-a', { activeMs: 42000 })],
        selectedHostSessionId: null,
      },
      [],
    );

    expect(test.sent('sessionStarted')[0].activeTime).toEqual({
      totalMs: 42000,
      since: null,
    });
  });

  it('detachAll_ClockRunning_SavesTheOpenSpanUpToNow', async () => {
    const test = await started();
    test.chat.restore(NOTHING_SAVED, []);
    runClockSteps(test, [{ at: 1000, activity: 'working' }]);
    test.setNow(2500);

    test.chat.detachAll();

    expect(test.saved.last()?.sessions[0].activeMs).toBe(1500);
  });

  it('detachAll_SaveInFlight_ItsPromiseHoldsForTheWrite', async () => {
    const test = await started();
    test.chat.restore(NOTHING_SAVED, []);
    let finishWrite = () => {};
    test.saved.store.save = () =>
      new Promise((resolve) => {
        finishWrite = resolve;
      });
    let isHeld = true;

    const detached = test.chat.detachAll().then(() => {
      isHeld = false;
    });
    await flush();
    const heldBeforeTheWrite = isHeld;
    finishWrite();
    await detached;

    expect(heldBeforeTheWrite).toBe(true);
    expect(isHeld).toBe(false);
  });

  it('detachAll_WriteFails_ResolvesAndLogs', async () => {
    const test = await started();
    test.chat.restore(NOTHING_SAVED, []);
    test.saved.store.save = () => Promise.reject(new Error('disk full'));

    await test.chat.detachAll();

    expect(test.logged).toContain('open sessions not saved: disk full');
  });

  it('still detaches and kills the rest when a detach throws, and rejects with it once the save settles', async () => {
    const fake = createFakeAgentHarness(
      { now: () => 1000 },
      createMemoryFiles(),
      FAKE_MICROTASK_TIMERS,
    );
    let starts = 0;
    const firstDetachThrows: FakeAgentHarness = {
      ...fake,
      start: (request, events) => {
        const process = fake.start(request, events);
        starts += 1;
        return starts > 1
          ? process
          : {
              ...process,
              detach: () => {
                throw new Error('detach refused');
              },
            };
      },
    };
    const test = setUp({ harnesses: [firstDetachThrows] });
    for (let count = 0; count < 3; count++) {
      await test.chat.start({
        harness: FAKE_HARNESS_ID,
        projectDir: PROJECT_DIR,
        profile: 'personal',
        role: null,
      });
    }
    await flush();
    test.chat.restore(NOTHING_SAVED, []);
    const [, secondHeld, closedStillEnding] = fake.processes;
    fake.holdEnd();
    test.chat.closed('row-3', 'user');
    let saves = 0;
    let finishWrite = () => {};
    test.saved.store.save = () =>
      new Promise((resolve) => {
        saves += 1;
        finishWrite = resolve;
      });
    let outcome: unknown = 'pending';

    const detached = test.chat.detachAll();
    void detached.then(
      () => {
        outcome = 'resolved';
      },
      (error: unknown) => {
        outcome = error;
      },
    );
    await flush();
    const outcomeBeforeTheWrite = outcome;
    finishWrite();
    await flush();

    expect(secondHeld.calls).toContainEqual({ method: 'detach' });
    expect(closedStillEnding.calls).toContainEqual({ method: 'kill' });
    expect(saves).toBeGreaterThan(0);
    expect(outcomeBeforeTheWrite).toBe('pending');
    expect(outcome).toEqual(new Error('detach refused'));
  });

  // Restores `host-a` with 42 s saved, its attach replaying `replay` at 7000.
  async function restoredAfterReplay(
    replay: (events: AgentProcessEvents) => void,
  ) {
    const test = setUp();
    test.harness.scriptAttach('p1', { outcome: 'process', replay });
    test.setNow(7000);
    restoreOne(test, hostedRecord({ activeMs: 42000 }), [hostedP1()]);
    const savesAfterRestore = test.saved.saves();
    await flush();
    return { test, savesAfterRestore };
  }

  const pastTask = (events: AgentProcessEvents, taskId: string) => {
    events.agentEvent({
      type: 'taskStarted',
      at: 100,
      taskId,
      agentId: MAIN_AGENT_ID,
      description: 'server',
      command: null,
      background: true,
    });
    events.agentEvent({
      type: 'taskFinished',
      at: 200,
      taskId,
      outcome: 'done',
    });
  };

  it.each<{ given: string; replay: (events: AgentProcessEvents) => void }>([
    { given: 'working', replay: (events) => events.activity('working') },
    {
      given: 'a task still running',
      replay: (events) => {
        pastTask(events, 'task-past');
        events.agentEvent(backgroundEvent(100, 1));
      },
    },
  ])(
    'replay_EndingWithWorkRunning_OpensTheClockOnceAtItsEnd: $given',
    async ({ replay }) => {
      const { test } = await restoredAfterReplay(replay);

      const running = { totalMs: 42000, since: 7000 };
      expect(test.sent('activeTime').map((sent) => sent.activeTime)).toEqual([
        running,
      ]);
      expect(test.chat.sessions()[0].activeTime).toEqual(running);
    },
  );

  it.each<{ given: string; replay: (events: AgentProcessEvents) => void }>([
    { given: 'nothing', replay: () => {} },
    {
      given: 'past tasks that finished',
      replay: (events) => {
        pastTask(events, 'task-1');
        pastTask(events, 'task-2');
      },
    },
    {
      given: 'a past turn that ended',
      replay: (events) => {
        events.activity('working');
        events.activity('idle');
      },
    },
  ])(
    'replay_EndingIdle_LeavesTheClockAtTheSavedTotal: $given',
    async ({ replay }) => {
      const { test } = await restoredAfterReplay(replay);

      expect(test.sent('activeTime')).toEqual([]);
      expect(test.chat.sessions()[0].activeTime).toEqual({
        totalMs: 42000,
        since: null,
      });
      expect(test.saved.last()?.sessions[0].activeMs).toBe(42000);
    },
  );

  it('replay_PastTasks_SavesNothing', async () => {
    const { test, savesAfterRestore } = await restoredAfterReplay((events) => {
      pastTask(events, 'task-1');
      pastTask(events, 'task-2');
    });

    expect(test.saved.saves()).toBe(savesAfterRestore);
  });

  it.each([
    { outcome: 'null' as const, message: '', background: false },
    { outcome: 'reject' as const, message: 'no attach', background: false },
    { outcome: 'null' as const, message: '', background: true },
    { outcome: 'reject' as const, message: 'no attach', background: true },
  ])(
    'attach_FailsAfterReplayingWorking_ClockStaysPaused: $outcome, background $background',
    async ({ outcome, message, background }) => {
      const test = setUp();
      const replay = (events: AgentProcessEvents) => {
        events.activity('working');
        if (background) {
          events.agentEvent(backgroundEvent(100, 1));
        }
      };
      test.harness.scriptAttach(
        'p1',
        outcome === 'null' ? { outcome, replay } : { outcome, message, replay },
      );

      restoreOne(test, hostedRecord({ activeMs: 42000 }), [hostedP1()]);
      test.setNow(7000);
      await flush();

      expect(test.chat.sessions()[0].running).toBe(false);
      expect(test.sent('activeTime')).toEqual([]);
      expect(test.chat.sessions()[0].activeTime).toEqual({
        totalMs: 42000,
        since: null,
      });
      expect(test.saved.last()?.sessions[0].activeMs).toBe(42000);
    },
  );

  it.each(CLOCK_RUNNING)(
    'ended_MidSpan_ClosesTheTotal: $given',
    async ({ steps }) => {
      const test = await started();
      test.chat.restore(NOTHING_SAVED, []);
      runClockSteps(test, steps);
      test.setNow(5000);

      test.process.events.ended({ code: 0, error: null });

      const closed = { totalMs: 4000, since: null };
      expect(test.chat.sessions()[0].activeTime).toEqual(closed);
      expect(test.sent('activeTime').at(-1)?.activeTime).toEqual(closed);
      expect(test.saved.last()?.sessions[0].activeMs).toBe(4000);
    },
  );

  it.each(CLOCK_RUNNING)(
    'clear_ClockRunning_StaysAtZero: $given',
    async ({ steps }) => {
      const test = await started();
      test.chat.restore(NOTHING_SAVED, []);
      runClockSteps(test, steps);
      test.setNow(5000);

      await test.chat.clear(ROW_ID);
      await flush();
      test.setNow(8000);
      test.process.events.agentEvent(backgroundEvent(8000, 0));
      test.process.events.ended({ code: 0, error: null });
      await flush();

      expect(test.sent('activeTime').at(-1)?.activeTime).toEqual(
        NO_ACTIVE_TIME,
      );
      expect(test.chat.sessions()[0].activeTime).toEqual(NO_ACTIVE_TIME);
      expect(test.saved.last()?.sessions[0].activeMs).toBe(0);
    },
  );

  it.each([
    { given: 'the start succeeding', startFails: false },
    { given: 'the start throwing', startFails: true },
  ])(
    'restore_SkippedRecord_ANewHeldRowTakesOverItsTotal given $given',
    async ({ startFails }) => {
      const test = setUp();
      const hostId = PAST_ONE.sessionId;
      test.chat.recordOpenHostId(connected('row-relay', hostId));
      test.chat.restore(
        {
          sessions: [
            record(hostId, {
              activeMs: 42000,
              queued: [{ text: 'saved', images: [] }],
            }),
          ],
          selectedHostSessionId: null,
        },
        [],
      );
      test.chat.sessionEnded('row-relay');
      if (startFails) {
        test.harness.failNextStart('no start');
      }

      const resuming = test.chat.resume({
        projectDir: '/w/app',
        profile: 'work',
        hostSessionId: hostId,
        title: PAST_ONE.title,
      });
      await (startFails ? expect(resuming).rejects.toThrow() : resuming);

      expect(test.saved.last()?.sessions[0].activeMs).toBe(42000);
      expect(test.sent('activeTime')[0].activeTime).toEqual({
        totalMs: 42000,
        since: null,
      });
    },
  );

  it('restore_RecordOfAHeldRow_AddsItsTotalToARunningClock', async () => {
    const test = await started();
    runClockSteps(test, [{ at: 1000, activity: 'working' }]);
    test.setNow(3000);

    restoreOne(test, record('fake-session-1', { activeMs: 42000 }), []);

    expect(test.chat.sessions()[0].activeTime).toEqual({
      totalMs: 42000,
      since: 1000,
    });
    expect(test.sent('activeTime').at(-1)?.activeTime).toEqual({
      totalMs: 42000,
      since: 1000,
    });
    expect(test.saved.last()?.sessions[0].activeMs).toBe(44000);
  });
});

describe('createChatSessions titles', () => {
  it.each([
    {
      given: 'a first message then a second',
      act: async (chat: ChatSessions) => {
        await chat.send(ROW_ID, { text: '  fix the\nlogin bug', images: [] });
        await chat.send(ROW_ID, { text: 'and the logout', images: [] });
      },
      expected: [[ROW_ID, 'firstMessage', 'fix the\nlogin bug']],
    },
    {
      given: 'a first message over 200 code points',
      act: (chat: ChatSessions) =>
        chat.send(ROW_ID, { text: '🙂a'.repeat(150), images: [] }),
      expected: [[ROW_ID, 'firstMessage', '🙂a'.repeat(100)]],
    },
    {
      given: 'a first message opening with 250 spaces',
      act: (chat: ChatSessions) =>
        chat.send(ROW_ID, { text: `${' '.repeat(250)}fix it`, images: [] }),
      expected: [[ROW_ID, 'firstMessage', 'fix it']],
    },
    {
      given: 'a first message opening on mail',
      act: (chat: ChatSessions) =>
        chat.send(ROW_ID, { text: MAIL_FROM_PLANNER, images: [] }),
      expected: [[ROW_ID, 'firstMessage', 'run the tests']],
    },
    {
      given: 'a note-only first message then a typed one',
      act: async (chat: ChatSessions) => {
        await chat.send(ROW_ID, {
          text: appNoteBlock('chat', 'pinned rules'),
          images: [],
        });
        await chat.send(ROW_ID, { text: 'fix it', images: [] });
      },
      expected: [[ROW_ID, 'firstMessage', 'fix it']],
    },
    {
      given: 'a first message opening on carried text',
      act: (chat: ChatSessions) =>
        chat.send(ROW_ID, { text: `${CARRIED_TEXT}\n\nfix it`, images: [] }),
      expected: [[ROW_ID, 'firstMessage', 'fix it']],
    },
    {
      given: 'a first message of carried text alone then a typed one',
      act: async (chat: ChatSessions) => {
        await chat.send(ROW_ID, { text: CARRIED_TEXT, images: [] });
        await chat.send(ROW_ID, { text: 'fix it', images: [] });
      },
      expected: [[ROW_ID, 'firstMessage', 'fix it']],
    },
    {
      given: 'a whitespace-only first message',
      act: (chat: ChatSessions) =>
        chat.send(ROW_ID, { text: ' \n\t ', images: [] }),
      expected: [],
    },
    {
      given: 'an images-only first message',
      act: (chat: ChatSessions) =>
        chat.send(ROW_ID, {
          text: '',
          images: [{ mediaType: 'image/png', data: 'iVBORw0K' }],
        }),
      expected: [],
    },
  ])('deliver_FirstMessage_SetsItsTitle given $given', async (row) => {
    const test = await started();

    await row.act(test.chat);
    await flush();

    expect(test.titleCalls).toEqual(row.expected);
  });

  it('titles the row from the first message after a local command', async () => {
    const test = await startedSilent();
    const [process] = test.processes;
    // Saves start once the saved rows are restored.
    test.chat.restore(NOTHING_SAVED, []);

    await test.chat.send(ROW_ID, { text: '/effort auto', images: [] });
    process.events.entry(userEntry('user-1', '/effort auto', 'sent'));
    process.events.entry(userEntry('user-1', '/effort auto', null));
    await test.chat.send(ROW_ID, { text: 'fix the login bug', images: [] });
    process.events.entry(userEntry('user-2', 'fix the login bug', 'sent'));
    process.events.entry(userEntry('user-2', 'fix the login bug', 'received'));

    expect(test.titleCalls).toEqual([
      [ROW_ID, 'firstMessage', 'fix the login bug'],
    ]);
    expect(test.saved.last()?.sessions[0]?.sent).toBe(true);
  });

  it('titles the row from a first message whose turn ended before the model received it', async () => {
    const test = await startedSilent();
    const [process] = test.processes;

    await test.chat.send(ROW_ID, { text: 'fix the login bug', images: [] });
    process.events.entry(userEntry('user-1', 'fix the login bug', 'sent'));
    process.events.entry(
      userEntry('user-1', 'fix the login bug', 'notReceived'),
    );

    expect(test.titleCalls).toEqual([
      [ROW_ID, 'firstMessage', 'fix the login bug'],
    ]);
  });

  it('titles the row from the next message when the first is dropped', async () => {
    const test = await startedSilent();
    const [process] = test.processes;

    await test.chat.send(ROW_ID, { text: 'dropped', images: [] });
    process.events.messageDropped('user-1', { text: 'dropped', images: [] });
    await test.chat.send(ROW_ID, { text: 'fix the login bug', images: [] });
    process.events.entry(userEntry('user-2', 'fix the login bug', 'received'));

    expect(test.titleCalls).toEqual([
      [ROW_ID, 'firstMessage', 'fix the login bug'],
    ]);
  });

  it.each([
    {
      given: 'a relaunch',
      act: async (test: Awaited<ReturnType<typeof startedSilent>>) => {
        test.processes[0].events.ended({ code: 0, error: null });
        await test.chat.send(ROW_ID, {
          text: 'fix the login bug',
          images: [],
        });
      },
    },
    {
      given: 'a clear',
      act: async (test: Awaited<ReturnType<typeof startedSilent>>) => {
        await test.chat.clear(ROW_ID);
      },
    },
  ])(
    'titles nothing from a message the ended process sent, after $given',
    async (row) => {
      const test = await startedSilent();
      await test.chat.send(ROW_ID, { text: '/effort auto', images: [] });
      await test.chat.send(ROW_ID, { text: 'hello', images: [] });

      await row.act(test);
      await flush();
      test.processes[1].events.entry(
        userEntry('user-2', 'replayed', 'received'),
      );

      expect(test.titleCalls).toEqual([]);
    },
  );

  it('deliver_FirstMessageAfterClear_KeepsTheTitle', async () => {
    const test = await started();
    await test.chat.send(ROW_ID, { text: 'first', images: [] });
    await test.chat.clear(ROW_ID);
    await flush();
    test.titleCalls.length = 0;

    await test.chat.send(ROW_ID, { text: 'second', images: [] });

    expect(test.titleCalls).toEqual([]);
    expect(test.titlesOf(ROW_ID)?.firstMessage).toBe('first');
  });

  it.each([
    { given: 'a short title', title: 'Past work', expected: 'Past work' },
    {
      given: 'a title over 200 code points',
      title: '🙂a'.repeat(150),
      expected: '🙂a'.repeat(100),
    },
    {
      given: 'a title opening on mail',
      title: MAIL_FROM_PLANNER,
      expected: 'run the tests',
    },
  ])(
    'resume_SetsTheRequestTitleAndSavesIt given $given',
    async ({ title, expected }) => {
      const test = setUp();
      test.chat.restore(NOTHING_SAVED, []);

      await test.chat.resume({
        projectDir: '/w/app',
        profile: 'work',
        hostSessionId: PAST_ONE.sessionId,
        title,
      });

      expect(test.titleCalls).toEqual([[ROW_ID, 'firstMessage', expected]]);
      expect(test.saved.last()?.sessions[0].titles).toEqual({
        ...NO_TITLES,
        firstMessage: expected,
      });
    },
  );

  it('restore_SavedTitles_SetsEachSavedSource', () => {
    const test = setUp();
    const titles = { user: null, agent: 'Plan review', firstMessage: 'hi' };

    test.chat.restore(
      {
        sessions: [record('host-a', { titles })],
        selectedHostSessionId: null,
      },
      [],
    );

    expect(test.titleCalls).toEqual([
      [ROW_ID, 'agent', 'Plan review'],
      [ROW_ID, 'firstMessage', 'hi'],
    ]);
    expect(test.titlesOf(ROW_ID)).toEqual(titles);
  });

  it('titleChanged_HeldRow_SavesItsCurrentTitles', async () => {
    const test = setUp();
    test.chat.restore(NOTHING_SAVED, []);
    await test.chat.start({
      harness: FAKE_HARNESS_ID,
      projectDir: PROJECT_DIR,
      profile: 'personal',
      role: null,
    });
    await flush();
    const renamed = { ...NO_TITLES, agent: 'Named by agent' };
    test.setRowTitles(ROW_ID, renamed);
    const savesBefore = test.saved.saves();

    test.chat.titleChanged(ROW_ID);

    expect(test.saved.saves()).toBe(savesBefore + 1);
    expect(test.saved.last()?.sessions[0].titles).toEqual(renamed);
  });

  it('titleChanged_RowChatDoesNotHold_SavesNothing', async () => {
    const test = setUp();
    test.chat.restore(NOTHING_SAVED, []);
    await test.chat.start({
      harness: FAKE_HARNESS_ID,
      projectDir: PROJECT_DIR,
      profile: 'personal',
      role: null,
    });
    await flush();
    const savesBefore = test.saved.saves();

    test.chat.titleChanged('row-9');

    expect(test.saved.saves()).toBe(savesBefore);
  });
});

// The host's entry for process `p1`, running in the current host and started at
// 5000, unless `fields` say otherwise.
function hostedP1(fields: Partial<HostedProcessInfo> = {}): HostedProcessInfo {
  return { id: 'p1', startedAt: 5000, running: true, current: true, ...fields };
}

// A record of `host-a` whose process is `p1`, unless `fields` say otherwise.
function hostedRecord(fields: Partial<SavedSession> = {}): SavedSession {
  return record('host-a', { processId: 'p1', ...fields });
}

function restoreOne(
  test: ReturnType<typeof setUp>,
  saved: SavedSession,
  hosted: readonly HostedProcessInfo[] | null,
) {
  test.chat.restore({ sessions: [saved], selectedHostSessionId: null }, hosted);
}

const QUIT_NOTICE =
  'The app quit during this turn. Your next message resumes this session.';
const OLDER_HOST_NOTICE =
  'This session is finishing its turn in another app version. Send a message once it ends.';
const OLDER_HOST_REFUSAL =
  'This session is still finishing in another app version. Send again once it ends.';
const STOPPED_NOTICE =
  'Session stopped. Your next message resumes this session.';

function noticesOf(test: ReturnType<typeof setUp>, row = 0) {
  const { entries } = test.chat.sessions()[row];
  return entries.flatMap((entry) =>
    entry.kind === 'notice'
      ? [{ kind: entry.kind, tone: entry.tone, text: entry.text }]
      : [],
  );
}

// The texts of the notices marked as answers to the user's own command.
function answersOf(test: ReturnType<typeof setUp>) {
  return test.chat
    .sessions()
    .flatMap(({ entries }) => entries)
    .flatMap((entry) =>
      entry.kind === 'notice' && entry.answersUser === true ? [entry.text] : [],
    );
}

function startsOf(test: ReturnType<typeof setUp>) {
  return test.harness.processes.filter((process) => !process.attached);
}

function attachedOf(test: ReturnType<typeof setUp>) {
  return test.harness.processes.filter((process) => process.attached);
}

function textsAskedAtTheGate(test: Pick<ReturnType<typeof setUp>, 'chat'>) {
  const asked: string[] = [];
  test.chat.addSendGate(({ text }) => {
    asked.push(text);
    return null;
  });
  return asked;
}

describe('createChatSessions carried text', () => {
  const CARRIED_THEN_TYPED = `${CARRIED_TEXT}\n\nfix it`;
  const userTextsOf = (test: ReturnType<typeof setUp>) =>
    test.chat
      .sessions()[0]
      .entries.flatMap((entry) => (entry.kind === 'user' ? [entry.text] : []));
  const readsCarriedHistory = (test: ReturnType<typeof setUp>) => {
    test.harness.history = () =>
      Promise.resolve([
        userEntry('history:u1', CARRIED_THEN_TYPED),
        userEntry('history:u2', CARRIED_TEXT),
        userEntry('history:u3', 'then test'),
      ]);
  };

  it.each([
    { given: 'text after it', text: CARRIED_THEN_TYPED, shown: ['fix it'] },
    { given: 'nothing after it', text: CARRIED_TEXT, shown: [] },
  ])('entry_Live_LeavesTheCarriedTextOut given $given', async (row) => {
    const test = await startedSilent();

    test.processes[0].events.entry(userEntry('user-1', row.text, 'received'));

    expect(userTextsOf(test)).toEqual(row.shown);
  });

  it('entry_CarriedTextAlone_LeavesTheQueueWithNoEntry', async () => {
    const test = await startedSilent();
    test.processes[0].events.activity('working');
    await test.chat.send(ROW_ID, { text: CARRIED_TEXT, images: [] });
    test.chat.sendNow(ROW_ID, 'queued-1');
    const entryId = sentEntryIdOf(test, 0);

    test.processes[0].events.entry(
      userEntry(entryId, CARRIED_TEXT, 'received'),
    );

    expect(test.chat.sessions()[0].queued).toEqual([]);
    expect(userTextsOf(test)).toEqual([]);
  });

  it('entry_Replayed_LeavesTheCarriedTextOut', async () => {
    const test = setUp();
    test.sessionHost.setList([{ ...HOSTED_PAST_ONE }]);
    test.harness.scriptAttach(HOSTED_PAST_ONE.id, {
      outcome: 'process',
      turns: 0,
      replay: (events) => {
        events.entry(userEntry('user-1', CARRIED_THEN_TYPED, 'received'));
        events.entry(userEntry('user-2', CARRIED_TEXT, 'received'));
      },
    });
    test.harness.history = () => Promise.resolve([]);

    await test.chat.resume({
      projectDir: '/w/app',
      profile: 'work',
      hostSessionId: PAST_ONE.sessionId,
      title: PAST_ONE.title,
    });
    await flush();

    expect(userTextsOf(test)).toEqual(['fix it']);
  });

  it('loadHistory_CarriedText_LeavesItOut', async () => {
    const test = restoredResting();
    readsCarriedHistory(test);

    await test.chat.loadHistory(ROW_ID);

    expect(userTextsOf(test)).toEqual(['fix it', 'then test']);
  });

  it('resume_CarriedText_LeavesItOut', async () => {
    const test = setUp();
    readsCarriedHistory(test);

    await test.chat.resume({
      projectDir: '/w/app',
      profile: 'work',
      hostSessionId: PAST_ONE.sessionId,
      title: PAST_ONE.title,
    });
    await flush();

    expect(userTextsOf(test)).toEqual(['fix it', 'then test']);
  });
});

describe('createChatSessions process ids and the saved queue', () => {
  // Breaks if a process id starts with the host id before the row has one,
  // or with the row id once it does, which a later resume could not find.
  it('startProcess_ProcessId_RowIdUntilTheHostIdIsKnown', async () => {
    const test = setUp();
    test.chat.restore(NOTHING_SAVED, []);
    await test.chat.start({
      harness: FAKE_HARNESS_ID,
      projectDir: PROJECT_DIR,
      profile: 'personal',
      role: null,
    });
    await flush();
    const firstSaved = test.saved.last()?.sessions[0];
    await test.chat.send(ROW_ID, { text: 'hi', images: [] });

    test.harness.processes[0].events.ended({ code: 0, error: null });
    await test.chat.send(ROW_ID, { text: 'again', images: [] });
    await flush();

    expect(
      test.harness.processes.map((each) => each.request.processId),
    ).toEqual(['row-1-1-1000', 'fake-session-1-2-1000']);
    expect(firstSaved?.processId).toBe('row-1-1-1000');
    expect(firstSaved?.launchResume).toBe(false);
    const lastSaved = test.saved.last()?.sessions[0];
    expect(lastSaved?.processId).toBe('fake-session-1-2-1000');
    expect(lastSaved?.launchResume).toBe(true);
  });

  it('save_QueuedChange_SavesUnsentRowsWithImages', async () => {
    const test = setUp();
    test.chat.restore(NOTHING_SAVED, []);
    await test.chat.start({
      harness: FAKE_HARNESS_ID,
      projectDir: PROJECT_DIR,
      profile: 'personal',
      role: null,
    });
    await flush();
    test.harness.processes[0].events.activity('working');
    const image = { mediaType: 'image/png' as const, data: 'AAAA' };
    const saves = [test.saved.saves()];

    await test.chat.send(ROW_ID, { text: 'a', images: [image] });
    saves.push(test.saved.saves());
    await test.chat.send(ROW_ID, { text: 'b', images: [] });
    saves.push(test.saved.saves());
    test.chat.sendNow(ROW_ID, 'queued-2');
    saves.push(test.saved.saves());

    expect(saves[1]).toBeGreaterThan(saves[0]);
    expect(saves[2]).toBeGreaterThan(saves[1]);
    expect(saves[3]).toBeGreaterThan(saves[2]);
    expect(test.saved.last()?.sessions[0].queued).toEqual([
      { text: 'a', images: [image] },
    ]);
  });
});

describe('createChatSessions restoring hosted processes', () => {
  it.each([
    {
      given: 'running, current',
      fields: {
        sent: true,
        launchResume: false,
        launchControls: { effort: 'high' },
      },
      hosted: [hostedP1()],
      attaches: 1,
      notices: [],
      running: true,
    },
    {
      given: 'running, older',
      fields: {},
      hosted: [hostedP1({ current: false })],
      attaches: 0,
      notices: [{ kind: 'notice', tone: 'info', text: OLDER_HOST_NOTICE }],
      running: false,
    },
    {
      given: 'ended',
      fields: {},
      hosted: [hostedP1({ running: false })],
      attaches: 0,
      notices: [{ kind: 'notice', tone: 'info', text: QUIT_NOTICE }],
      running: false,
      lost: true,
    },
    {
      given: 'not listed',
      fields: {},
      hosted: [],
      attaches: 0,
      notices: [{ kind: 'notice', tone: 'info', text: QUIT_NOTICE }],
      running: false,
      lost: true,
    },
    {
      given: 'ended with no turn running',
      fields: { busy: false },
      hosted: [hostedP1({ running: false })],
      attaches: 0,
      notices: [],
      running: false,
    },
    {
      given: 'running, current, profile gone',
      fields: { profile: 'gone' },
      hosted: [hostedP1()],
      attaches: 0,
      notices: [
        {
          kind: 'notice',
          tone: 'error',
          text: expect.stringContaining('gone'),
        },
      ],
      running: false,
    },
    {
      given: 'list unknown',
      fields: {},
      hosted: null,
      attaches: 0,
      notices: [],
      running: false,
    },
    {
      given: 'list unknown, no process id',
      fields: { processId: null },
      hosted: null,
      attaches: 0,
      notices: [],
      running: false,
    },
  ])(
    'restore_HostedProcess_PicksThePath given $given',
    async ({ fields, hosted, attaches, notices, running, lost = false }) => {
      const test = setUp();
      test.harness.scriptAttach('p1', {
        outcome: 'process',
        turns: 0,
        replay() {},
      });

      restoreOne(test, hostedRecord({ busy: true, ...fields }), hosted);
      await flush();

      expect(test.harness.attachCalls).toHaveLength(attaches);
      if (attaches === 1) {
        expect(test.harness.attachCalls[0]).toMatchObject({
          processId: 'p1',
          resume: false,
          controls: { effort: 'high' },
        });
      }
      expect(noticesOf(test)).toEqual(notices);
      expect(emittedOf(test, 'turnLost')).toEqual(
        lost
          ? [{ sessionId: ROW_ID, hostSessionId: 'host-a', finished: false }]
          : [],
      );
      expect(test.chat.sessions()[0].running).toBe(running);
    },
  );

  // Each control declares its role, as the fake does: chat holds the mode by
  // its `permissionMode` role, not its id.
  const heldControl = (id: string, value: string | null): SessionControl => ({
    id,
    label: id,
    role: id === 'mode' ? 'permissionMode' : id,
    choices: [],
    value,
  });
  const HELD_CONTROLS = [
    heldControl('mode', 'plan'),
    heldControl('model', 'opus'),
    heldControl('effort', 'high'),
  ];
  const HELD_RECORD = {
    processId: 'p1',
    controls: HELD_CONTROLS,
    confirmedPicks: { model: 'opus', effort: 'high' },
  };
  const LOW_EFFORT_PICK: Record<string, string> = { effort: 'low' };

  it.each([
    {
      given: 'a re-attached row whose process ends',
      fields: HELD_RECORD,
      hosted: [hostedP1()],
      replayed: [
        heldControl('mode', 'default'),
        heldControl('model', 'opus'),
        heldControl('effort', 'high'),
      ],
      shown: HELD_CONTROLS,
      passed: { mode: 'default', model: 'opus', effort: 'high' },
    },
    {
      given: 'a re-attached row whose replay reports no effort',
      fields: HELD_RECORD,
      hosted: [hostedP1()],
      replayed: [
        heldControl('mode', 'default'),
        heldControl('model', 'opus'),
        heldControl('effort', null),
      ],
      shown: HELD_CONTROLS,
      passed: { mode: 'default', model: 'opus' },
    },
    {
      given: 'a resting row',
      fields: HELD_RECORD,
      hosted: [],
      replayed: null,
      shown: HELD_CONTROLS,
      passed: { mode: 'plan', model: 'opus', effort: 'high' },
    },
    {
      given: 'a row whose picks are only reports',
      fields: { ...HELD_RECORD, confirmedPicks: {} },
      hosted: [],
      replayed: null,
      shown: HELD_CONTROLS,
      passed: { mode: 'plan' },
    },
    {
      given: 'a row whose held effort differs from its pick',
      fields: { ...HELD_RECORD, confirmedPicks: LOW_EFFORT_PICK },
      hosted: [],
      replayed: null,
      shown: HELD_CONTROLS,
      passed: { mode: 'plan', effort: 'low' },
    },
    {
      given: 'a saved file without controls',
      fields: { processId: 'p1' },
      hosted: [],
      replayed: null,
      shown: [],
      passed: {},
    },
  ])(
    'restore_HeldControls_ShownAndPassedAtTheNextStart given $given',
    async ({ fields, hosted, replayed, shown, passed }) => {
      const test = setUp();
      test.harness.scriptAttach('p1', {
        outcome: 'process',
        turns: 0,
        replay: (events) => {
          expect(test.chat.sessions()[0].controls).toEqual(shown);
          events.controls(replayed ?? []);
        },
      });

      restoreOne(test, hostedRecord(fields), hosted);
      expect(test.chat.sessions()[0].controls).toEqual(shown);
      expect(test.saved.last()?.sessions[0].confirmedPicks).toEqual(
        hostedRecord(fields).confirmedPicks,
      );
      await flush();
      attachedOf(test)[0]?.events.ended({ code: 0, error: null });
      await test.chat.send(ROW_ID, { text: 'next', images: [] });
      await flush();

      expect(startsOf(test).at(-1)?.request.controls).toEqual(passed);
    },
  );

  it('controls_ConfirmedPick_SavedWithTheRow', async () => {
    const test = setUp();
    test.chat.restore(NOTHING_SAVED, []);
    await test.chat.start({
      harness: FAKE_HARNESS_ID,
      projectDir: PROJECT_DIR,
      profile: 'personal',
      role: null,
    });
    await flush();
    const controls = [
      heldControl('mode', 'auto'),
      heldControl('model', 'fake-large'),
    ];

    test.chat.setControl(ROW_ID, 'model', 'fake-large');
    test.harness.processes[0].events.controls(controls);

    expect(test.saved.last()?.sessions[0]).toMatchObject({
      controls,
      confirmedPicks: { model: 'fake-large' },
    });
  });

  it.each([
    { queued: [{ text: 'a', images: [] }], returned: [], kept: true },
    { queued: [], returned: [{ text: 'b', images: [] }], kept: true },
    { queued: [], returned: [], kept: false },
  ])(
    'restore_SkippedRecordHoldingMessages_StaysSaved given $queued.length queued, $returned.length returned',
    ({ queued, returned, kept }) => {
      const test = setUp();
      test.chat.recordOpenHostId(connected('row-relay', 'host-a'));

      test.chat.restore(
        {
          sessions: [record('host-a', { queued, returned }), record('host-b')],
          selectedHostSessionId: null,
        },
        [],
      );

      const saved = test.saved.last()?.sessions ?? [];
      expect(saved.map((each) => each.hostSessionId)).toEqual(
        kept ? ['host-b', 'host-a'] : ['host-b'],
      );
      const line =
        'session host-a not restored; its 1 queued or returned message(s) stay saved';
      expect(test.logged.includes(line)).toBe(kept);
      if (kept) {
        expect(saved[1].queued).toEqual(queued);
        expect(saved[1].returned).toEqual(returned);
      }
    },
  );

  it.each([
    { given: 'the start succeeding', startFails: false },
    { given: 'the start throwing', startFails: true },
  ])(
    'restore_SkippedRecord_ANewHeldRowTakesOverItsMessages given $given',
    async ({ startFails }) => {
      const test = setUp();
      const hostId = PAST_ONE.sessionId;
      const queued = [{ text: 'saved', images: [] }];
      const returned = [{ text: 'not placed', images: [] }];
      test.chat.recordOpenHostId(connected('row-relay', hostId));
      test.chat.restore(
        {
          sessions: [record(hostId, { queued, returned })],
          selectedHostSessionId: null,
        },
        [],
      );
      test.chat.sessionEnded('row-relay');
      if (startFails) {
        test.harness.failNextStart('no start');
      }

      const resuming = test.chat.resume({
        projectDir: '/w/app',
        profile: 'work',
        hostSessionId: hostId,
        title: PAST_ONE.title,
      });
      if (startFails) {
        await expect(resuming).rejects.toThrow('no start');
      } else {
        await resuming;
      }

      expect(test.sent('queued')[0].queued.map((row) => row.text)).toEqual([
        'saved',
      ]);
      expect(test.sentReturned()[0].messages).toEqual(returned);
      const saved = test.saved.last()?.sessions ?? [];
      expect(saved.map((each) => each.hostSessionId)).toEqual([hostId]);
      expect(saved[0].returned).toEqual(returned);
      if (startFails) {
        expect(test.chat.sessions()).toEqual([]);
        expect(saved[0].queued).toEqual(queued);
      }
    },
  );

  // Breaks if a second record of one host merged into the open row loses its
  // queued messages.
  it('restore_TwoRecordsOfOneHost_TheRowTakesOverBothQueued', () => {
    const test = setUp();

    test.chat.restore(
      {
        sessions: [
          record('host-a', { queued: [{ text: 'first', images: [] }] }),
          record('host-a', { queued: [{ text: 'second', images: [] }] }),
        ],
        selectedHostSessionId: null,
      },
      [],
    );

    const saved = test.saved.last()?.sessions ?? [];
    expect(saved.map((each) => each.hostSessionId)).toEqual(['host-a']);
    expect(saved[0].queued.map((message) => message.text)).toEqual([
      'first',
      'second',
    ]);
  });
});

const QUEUED = [1, 2, 3];

function restoreQueued(
  test: ReturnType<typeof setUp>,
  selectedHostSessionId: string | null = null,
) {
  const asked: string[] = [];
  const gates = new Map<string, () => void>();
  const attach = test.harness.attach.bind(test.harness);
  test.harness.attach = async (request, events) => {
    asked.push(request.processId);
    await new Promise<void>((resolve) => gates.set(request.processId, resolve));
    return attach(request, events);
  };
  for (const n of QUEUED) {
    test.harness.scriptAttach(`p${n}`, {
      outcome: 'process',
      turns: 0,
      replay() {},
    });
  }
  test.chat.restore(
    {
      sessions: QUEUED.map((n) => record(`host-${n}`, { processId: `p${n}` })),
      selectedHostSessionId,
    },
    QUEUED.map((n) => hostedP1({ id: `p${n}` })),
  );
  const release = async (processId: string) => {
    gates.get(processId)?.();
    await flush();
    await flush();
  };
  return { asked, release };
}

const replayingOf = (test: ReturnType<typeof setUp>) =>
  test.chat.sessions().map(({ replaying }) => replaying);

describe('createChatSessions restore attach order', () => {
  it('restore_SelectedRow_AttachesFirstAndTheNextOnceItSettles', async () => {
    const test = setUp();
    const { asked, release } = restoreQueued(test, 'host-3');
    await flush();
    const askedFirst = [...asked];
    const replayingWhileWaiting = replayingOf(test);

    await release('p3');
    const askedSecond = [...asked];
    const replayingAfterOne = replayingOf(test);
    await release('p1');
    await release('p2');

    expect(askedFirst).toEqual(['p3']);
    expect(replayingWhileWaiting).toEqual([true, true, true]);
    expect(askedSecond).toEqual(['p3', 'p1']);
    expect(replayingAfterOne).toEqual([true, true, false]);
    expect(replayingOf(test)).toEqual([false, false, false]);
  });

  it('restore_RowSelectedWhileWaiting_GoesNext', async () => {
    const test = setUp();
    const { asked, release } = restoreQueued(test);
    await flush();

    test.chat.selected('row-3');
    await release('p1');

    expect(asked).toEqual(['p1', 'p3']);
  });

  it('restore_ChatOnlyRow_GoesBeforeAPlainOne', async () => {
    const test = setUp();
    test.chat.addChatOnly(({ rowId }) => rowId === 'row-3');
    const { asked, release } = restoreQueued(test);
    await flush();

    await release('p3');

    expect(asked).toEqual(['p3', 'p1']);
  });

  it.each([
    { given: 'a null attach', script: { outcome: 'null' as const } },
    {
      given: 'a rejected attach',
      script: { outcome: 'reject' as const, message: 'no' },
    },
  ])('restore_Replaying_EndsAfter $given', async ({ script }) => {
    const test = setUp();
    const { asked, release } = restoreQueued(test);
    test.harness.scriptAttach('p1', script);
    await flush();

    await release('p1');

    expect(replayingOf(test)).toEqual([false, true, true]);
    expect(asked).toEqual(['p1', 'p2']);
  });

  it('closed_WaitingRow_GoesNextAndEndsItsProcess', async () => {
    const test = setUp();
    const { asked, release } = restoreQueued(test);
    await flush();

    test.chat.closed('row-3', 'user');
    await release('p1');
    await release('p3');

    expect(asked).toEqual(['p1', 'p3', 'p2']);
    expect(attachedOf(test)[1].calls).toEqual([{ method: 'end' }]);
  });

  it('detachAll_RowsWaiting_AttachesNoneAndKeepsTheirProcesses', async () => {
    const test = setUp();
    const { asked, release } = restoreQueued(test);
    await flush();

    test.chat.detachAll();
    await release('p1');

    expect(asked).toEqual(['p1']);
    expect(
      test.saved.last()?.sessions.map(({ processId }) => processId),
    ).toEqual(['p1', 'p2', 'p3']);
  });

  it('send_WaitingRow_WrittenOnceAfterItsAttach', async () => {
    const test = setUp();
    const { release } = restoreQueued(test);
    await flush();

    const sending = test.chat.send('row-2', LATER);
    await release('p1');
    await release('p2');
    await sending;
    await flush();

    expect(attachedOf(test)[0].calls).toEqual([]);
    expect(attachedOf(test)[1].calls).toEqual([sendCall(LATER)]);
  });

  it('harnessLeft_RowsWaiting_AsksNoneAndTheyWait', async () => {
    const test = setUp();
    const { asked, release } = restoreQueued(test);
    await flush();

    test.leave(FAKE_HARNESS_ID);
    await release('p1');

    expect(asked).toEqual(['p1']);
    expect(replayingOf(test)).toEqual([false, false, false]);
    expect(test.chat.sessions()[1].running).toBe(false);
    expect(noticesOf(test, 1).at(-1)?.text).toBe(WAITING_NOTICE);
  });
});

describe('createChatSessions attach waits', () => {
  it('callWaits_WaitingRow_GoesBeforeAChatOnlyOne', async () => {
    const test = setUp();
    test.chat.addChatOnly(({ rowId }) => rowId === 'row-2');
    const { asked, release } = restoreQueued(test, 'host-1');
    await flush();
    let isResolved = false;
    void test.chat.callWaits('row-3').then(() => {
      isResolved = true;
    });

    await release('p1');
    const whileAttaching = isResolved;
    await release('p3');

    expect(asked).toEqual(['p1', 'p3', 'p2']);
    expect(whileAttaching).toBe(false);
    expect(isResolved).toBe(true);
  });

  it('callWaits_RowNotAttaching_ResolvesAtOnce', async () => {
    const test = setUp();

    await expect(test.chat.callWaits('row-9')).resolves.toBeUndefined();
  });

  const savedQueued = (test: ReturnType<typeof setUp>) =>
    test.saved
      .last()
      ?.sessions.find(({ processId }) => processId === 'p2')
      ?.queued.map(({ text }) => text);

  const byUser = { ...LATER, byUser: true as const };
  const WAITING_SENDS = [
    {
      route: 'send',
      act: (test: ReturnType<typeof setUp>) => test.chat.send('row-2', byUser),
    },
    {
      route: 'sendAllNow',
      act: (test: ReturnType<typeof setUp>) =>
        test.chat.sendAllNow('row-2', byUser),
    },
  ];

  it.each(WAITING_SENDS)(
    'waitingRowThenQuit_SavedOnce: $route',
    async ({ act }) => {
      const test = setUp();
      const { release } = restoreQueued(test);
      await flush();
      const sending = act(test);
      await flush();

      test.chat.detachAll({ isQuit: true });
      await release('p1');
      await release('p2');
      await sending;
      await flush();

      expect(savedQueued(test)).toEqual(['later']);
    },
  );

  it.each(WAITING_SENDS)(
    'waitingRowThenAttached_SentOnceAndNoLongerSaved: $route',
    async ({ act }) => {
      const test = setUp();
      const { release } = restoreQueued(test);
      await flush();
      const sending = act(test);
      await flush();
      const whileWaiting = savedQueued(test);

      await release('p1');
      await release('p2');
      await sending;
      await flush();

      expect(whileWaiting).toEqual(['later']);
      expect(attachedOf(test)[1].calls).toHaveLength(1);
      expect(savedQueued(test)).toEqual([]);
    },
  );

  it.each([
    { stop: 'a quit', options: { isQuit: true }, resolves: false },
    { stop: 'a restart', options: undefined, resolves: true },
  ])(
    'callWaits_ThenDetach_ResolvesOnlyWithoutAQuit: $stop',
    async ({ options, resolves }) => {
      const test = setUp();
      const { release } = restoreQueued(test);
      await flush();
      const resolved: string[] = [];
      void test.chat.callWaits('row-3').then(() => resolved.push('held'));

      test.chat.detachAll(options);
      void test.chat.callWaits('row-9').then(() => resolved.push('new'));
      await release('p1');
      await flush();

      expect(resolved.toSorted()).toEqual(resolves ? ['held', 'new'] : []);
    },
  );

  it('send_NotByUserToAWaitingRow_NotSaved', async () => {
    const test = setUp();
    restoreQueued(test);
    await flush();

    void test.chat.send('row-2', LATER);
    await flush();
    test.chat.detachAll();
    await flush();

    expect(savedQueued(test)).toEqual([]);
  });
});

describe('createChatSessions attaching', () => {
  it.each([
    {
      given: 'detachAll',
      act: (test: ReturnType<typeof setUp>) => test.chat.detachAll(),
      replayEnds: false,
      calls: [{ method: 'detach' }],
      ownedEnds: 0,
      callsAtOwnedEnd: [],
      resting: null,
    },
    {
      given: 'a closed row',
      act: (test: ReturnType<typeof setUp>) => test.chat.closed(ROW_ID, 'user'),
      replayEnds: false,
      calls: [{ method: 'end' }],
      ownedEnds: 1,
      callsAtOwnedEnd: [{ method: 'end' }],
      resting: null,
    },
    {
      given: 'a closed row, then detachAll',
      act: (test: ReturnType<typeof setUp>) => {
        test.chat.closed(ROW_ID, 'user');
        test.chat.detachAll();
      },
      replayEnds: false,
      calls: [{ method: 'kill' }],
      ownedEnds: 1,
      callsAtOwnedEnd: [{ method: 'kill' }],
      resting: null,
    },
    {
      given: 'the replay firing ended',
      act: () => {},
      replayEnds: true,
      calls: [],
      ownedEnds: 0,
      callsAtOwnedEnd: [],
      resting: 'stopped (exit code 0). Your next message resumes this session.',
    },
  ])(
    'attach_LateResult_DetachesOrEnds given $given',
    async ({ act, replayEnds, calls, ownedEnds, callsAtOwnedEnd, resting }) => {
      const test = setUp();
      test.harness.scriptAttach('p1', {
        outcome: 'process',
        turns: 1,
        replay(events) {
          events.entry(userEntry('r1', 'replayed'));
          if (replayEnds) {
            events.ended({ code: 0, error: null });
          }
        },
      });
      restoreOne(test, hostedRecord(), [hostedP1()]);
      await Promise.resolve();
      let seenAtOwnedEnd: unknown[] = [];
      test.setOnOwnedEnd(() => {
        seenAtOwnedEnd = [...attachedOf(test)[0].calls];
      });

      act(test);
      await flush();

      expect(attachedOf(test)[0].calls).toEqual(calls);
      expect(test.ownedEnds()).toBe(ownedEnds);
      expect(seenAtOwnedEnd).toEqual(callsAtOwnedEnd);
      if (!replayEnds) {
        expect(test.sent('entry')).toEqual([]);
      }
      if (resting !== null) {
        expect(test.chat.sessions()[0].running).toBe(false);
        expect(noticesOf(test).map((notice) => notice.text)).toEqual([
          `${test.harness.info().label} ${resting}`,
        ]);
      }
    },
  );

  it.each([
    {
      call: 'setControl',
      act: (test: ReturnType<typeof setUp>) =>
        test.chat.setControl(ROW_ID, 'effort', 'high'),
      throws: `session ${ROW_ID} is still attaching`,
      logged: null,
      calls: [],
    },
    {
      call: 'pickControl',
      act: (test: ReturnType<typeof setUp>) =>
        test.chat.pickControl(ROW_ID, 'effort', 'high'),
      throws: `session ${ROW_ID} is still attaching`,
      logged: null,
      calls: [],
    },
    {
      call: 'clear',
      act: (test: ReturnType<typeof setUp>) => test.chat.clear(ROW_ID),
      throws: `session ${ROW_ID} is still attaching`,
      logged: null,
      calls: [],
    },
    {
      call: 'interrupt',
      act: (test: ReturnType<typeof setUp>) => test.chat.interrupt(ROW_ID),
      throws: null,
      logged: `session ${ROW_ID} interrupt waits for the attach`,
      calls: [{ method: 'interrupt' }],
    },
  ])(
    'attach_CallsWhileAttaching_WaitOrRefuse given $call',
    async ({ act, throws, logged, calls }) => {
      const test = setUp();
      test.harness.scriptAttach('p1', {
        outcome: 'process',
        turns: 0,
        replay: (events) => events.activity('working'),
      });
      restoreOne(test, hostedRecord(), [hostedP1()]);

      if (throws === null) {
        act(test);
      } else {
        await expect(Promise.resolve().then(() => act(test))).rejects.toThrow(
          throws,
        );
      }
      if (logged !== null) {
        expect(test.logged).toContain(logged);
      }
      await flush();

      expect(attachedOf(test)[0].calls).toEqual(calls);
      expect(test.hostIdChanges).toEqual([]);
    },
  );

  const WRITTEN_BEFORE_QUIT: UserMessage = { text: 'dropped', images: [] };

  it.each([
    {
      given: 'a drop in the replay',
      returnedDrops: [],
      inReplay: 1,
      live: 0,
      returned: 1,
    },
    {
      given: 'a drop once live',
      returnedDrops: [],
      inReplay: 0,
      live: 1,
      returned: 1,
    },
    {
      given: 'a repeat of the drop',
      returnedDrops: [],
      inReplay: 1,
      live: 1,
      returned: 1,
    },
    {
      given: 'a drop an earlier run returned',
      returnedDrops: ['user-1'],
      inReplay: 1,
      live: 0,
      returned: 0,
    },
  ])(
    'attach_DroppedMessage_ComesBackOnce given $given',
    async ({ returnedDrops, inReplay, live, returned }) => {
      const test = setUp();
      const dropTimes = (events: AgentProcessEvents, times: number) => {
        for (let drop = 0; drop < times; drop += 1) {
          events.messageDropped('user-1', WRITTEN_BEFORE_QUIT);
        }
      };
      test.harness.scriptAttach('p1', {
        outcome: 'process',
        turns: 0,
        replay: (events) => dropTimes(events, inReplay),
      });

      restoreOne(test, hostedRecord({ returnedDrops }), [hostedP1()]);
      await flush();
      dropTimes(attachedOf(test)[0].events, live);

      expect(test.sentReturned()).toEqual(
        Array.from({ length: returned }, () => ({
          sessionId: ROW_ID,
          messages: [WRITTEN_BEFORE_QUIT],
        })),
      );
      expect(test.saved.last()?.sessions[0].returnedDrops).toEqual(['user-1']);
    },
  );

  it.each([
    {
      path: 'a pull-back',
      returns: (test: Awaited<ReturnType<typeof started>>) =>
        test.chat.pullBack(ROW_ID, 'queued-1'),
      texts: ['first'],
    },
    {
      path: 'an interrupt',
      returns: (test: Awaited<ReturnType<typeof started>>) =>
        test.chat.interrupt(ROW_ID),
      texts: ['first', 'second'],
    },
    {
      path: 'a clear',
      returns: (test: Awaited<ReturnType<typeof started>>) =>
        test.chat.clear(ROW_ID),
      texts: ['first', 'second'],
    },
    {
      path: 'the process ending',
      returns: (test: Awaited<ReturnType<typeof started>>) =>
        test.process.events.ended({ code: 0, error: null }),
      texts: ['first', 'second'],
    },
    {
      path: 'a drop',
      returns: (test: Awaited<ReturnType<typeof started>>) =>
        test.process.events.messageDropped('user-9', {
          text: 'dropped',
          images: [],
        }),
      texts: ['dropped'],
    },
  ])(
    'returned_EveryPath_HeldAndSavedUntilThePagePlacesIt: $path',
    async ({ returns, texts }) => {
      const test = await started();
      test.chat.restore({ sessions: [], selectedHostSessionId: null }, []);
      queueTwo(test);

      returns(test);

      const heldTexts = () =>
        test.chat.sessions()[0].returned.map((held) => held.text);
      const savedTexts = () =>
        test.saved.last()?.sessions[0].returned.map((held) => held.text);
      expect(heldTexts()).toEqual(texts);
      expect(savedTexts()).toEqual(texts);

      test.chat.returnedPlaced(ROW_ID, [
        test.chat.sessions()[0].returned[0].id,
      ]);

      expect(heldTexts()).toEqual(texts.slice(1));
      expect(savedTexts()).toEqual(texts.slice(1));
    },
  );

  // Breaks if mail or carried text reaches the box from a drop chat holds no
  // record of, or the rest of the message does not.
  it.each([
    { given: 'plain text', text: 'run it', box: ['run it'] },
    {
      given: "mail before the user's text",
      text: `${MAIL_FROM_PLANNER}\n\n${MAIL_END_LINE}\n\nrun it`,
      box: ['run it'],
    },
    { given: 'only mail', text: MAIL_FROM_PLANNER, box: [] },
    {
      given: "carried text before the user's text",
      text: `${CARRIED_TEXT}\n\nrun it`,
      box: ['run it'],
    },
  ])(
    'attach_DroppedMessageWithNoRecord_OnlyTheUsersPartBoxed: $given',
    async ({ text, box }) => {
      const test = setUp();
      test.harness.scriptAttach('p1', {
        outcome: 'process',
        turns: 0,
        replay: (events) =>
          events.messageDropped('user-1', { text, images: [] }),
      });

      restoreOne(test, hostedRecord(), [hostedP1()]);
      await flush();

      const [session] = test.chat.sessions();
      expect({
        box: session.returned.map((held) => held.text),
        queued: session.queued,
      }).toEqual({ box, queued: [] });
    },
  );

  it('returned_DropInReplayAcrossRelaunches_HeldUntilPlacedThenGone', async () => {
    const relaunch = async (saved: SavedSession) => {
      const test = setUp();
      test.harness.scriptAttach('p1', {
        outcome: 'process',
        turns: 0,
        replay: (events) =>
          events.messageDropped('user-1', WRITTEN_BEFORE_QUIT),
      });
      restoreOne(test, saved, [hostedP1()]);
      await flush();
      return test;
    };

    // No page heard the first return; the app quits before one places it.
    const noPage = await relaunch(hostedRecord());
    const quitRecord = noPage.saved.last()?.sessions[0];
    expect(quitRecord?.returned).toEqual([WRITTEN_BEFORE_QUIT]);
    expect(quitRecord?.returnedDrops).toEqual(['user-1']);

    // The next relaunch holds it once, though the replay finds the drop again.
    const held = await relaunch(quitRecord as SavedSession);
    const [{ id, ...message }] = held.chat.sessions()[0].returned;
    expect(message).toEqual(WRITTEN_BEFORE_QUIT);
    expect(held.chat.sessions()[0].returned).toHaveLength(1);

    // The page places it, and it never comes back.
    held.chat.returnedPlaced(ROW_ID, [id]);
    const placedRecord = held.saved.last()?.sessions[0];
    expect(placedRecord?.returned).toEqual([]);
    const after = await relaunch(placedRecord as SavedSession);
    expect(after.chat.sessions()[0].returned).toEqual([]);
    expect(after.sent('returned')).toEqual([]);
  });

  it('startProcess_NewProcess_ForgetsTheOldProcessesDrops', async () => {
    const test = setUp();
    const message: UserMessage = { text: 'second process', images: [] };

    restoreOne(test, record('host-a', { returnedDrops: ['user-1'] }), []);
    await test.chat.send(ROW_ID, { text: 'starts it', images: [] });
    await flush();
    test.harness.processes[0].events.messageDropped('user-1', message);

    expect(test.sentReturned()).toEqual([
      { sessionId: ROW_ID, messages: [message] },
    ]);
  });

  it('attach_ReplayedEvents_FlaggedNoMarkNoPlanUsage', async () => {
    const test = setUp();
    test.setFocused(false);
    test.harness.scriptAttach('p1', {
      outcome: 'process',
      turns: 1,
      replay(events) {
        events.entry(assistant('r1', 'replayed'));
        events.activity('working');
        events.activity('idle');
        events.agentEvent({ type: 'turnEnded', at: 1000 });
        events.planUsage(fakePlanRowUpdate(1, 1000));
        events.agentEvent({ type: 'sessionEnded', at: 1500 });
      },
    });
    restoreOne(test, hostedRecord(), [hostedP1()]);
    await flush();
    const { events } = attachedOf(test)[0];

    events.activity('working');
    events.agentEvent({ type: 'turnEnded', at: 2000 });
    events.activity('idle');

    expect(test.sent('entry').map(({ entry }) => entry.id)).toEqual(['r1']);
    expect(
      test.emitted.flatMap((each) =>
        each.event === 'agentEvent'
          ? [[each.data.event.at, each.data.replayed]]
          : [],
      ),
    ).toEqual([
      [1000, true],
      [1500, false],
      [2000, false],
    ]);
    expect(test.emitted.filter((each) => each.event === 'planUsage')).toEqual(
      [],
    );
    expect(test.marked).toHaveLength(1);
  });

  it.each([
    {
      given: 'the turn running',
      replayed: 'working' as const,
      writesAtResolve: [],
    },
    // The fake's echo of `a` ends its turn, which writes `b`; no idle came
    // before `a`.
    {
      given: 'the turn over',
      replayed: 'idle' as const,
      writesAtResolve: ['a', 'b'],
    },
  ])(
    'attach_SavedQueued_WrittenOnceTheTurnEnds given $given',
    async ({ replayed, writesAtResolve }) => {
      const test = setUp();
      test.harness.scriptAttach('p1', {
        outcome: 'process',
        turns: 0,
        replay: (events) => events.activity(replayed),
      });
      const queued = [
        { text: 'a', images: [] },
        { text: 'b', images: [] },
      ];
      restoreOne(test, hostedRecord({ queued }), [hostedP1()]);
      expect(
        test
          .sent('queued')
          .at(-1)
          ?.queued.map((row) => row.id),
      ).toEqual(['queued-1', 'queued-2']);
      await flush();
      const process = attachedOf(test)[0];
      const written = () =>
        process.calls.flatMap((call) =>
          call.method === 'send' ? [call.text] : [],
        );

      expect(written()).toEqual(writesAtResolve);
      if (replayed === 'working') {
        process.events.activity('idle');
        expect(written()).toEqual(['a']);
        await flush();
      }
      expect(written()).toEqual(['a', 'b']);
    },
  );

  it.each([
    {
      given: 'a null',
      script: { outcome: 'null' as const },
      logged: `session ${ROW_ID} not re-attached: process p1 is not running`,
      notices: [
        'Earlier conversation not read: fake agent has no saved session host-a',
        QUIT_NOTICE,
      ],
      busy: false,
      lost: [{ sessionId: ROW_ID, hostSessionId: 'host-a', finished: false }],
    },
    {
      given: 'a rejection, whose turn may still run',
      script: { outcome: 'reject' as const, message: 'host gone' },
      logged: `session ${ROW_ID} not re-attached: host gone`,
      notices: [],
      busy: true,
      lost: [],
    },
  ])(
    'attach_NullOrRejects_RestsWithQuitNoticeOnlyOnNull given $given',
    async ({ script, logged, notices, busy, lost }) => {
      const test = setUp();
      test.harness.scriptAttach('p1', script);
      const attach = test.harness.attach.bind(test.harness);
      test.harness.attach = (request, events) => {
        events.activity('working');
        events.permission({
          entry: {
            kind: 'permission',
            id: 'replayed-permission',
            at: 0,
            toolName: 'Bash',
            input: { command: 'ls' },
            summary: 'ls',
            answer: null,
            raw: [],
          },
        });
        events.agentEvent({
          type: 'taskStarted',
          at: 0,
          taskId: 'task-1',
          agentId: MAIN_AGENT_ID,
          description: 'task',
          command: null,
          background: true,
        });
        return attach(request, events);
      };

      restoreOne(test, hostedRecord({ busy: true, sent: true }), [hostedP1()]);
      await Promise.resolve();
      expect(test.chat.sessions()[0].background).toBe(1);
      expect(test.harness.lastUsageCalls).toEqual([]);
      await flush();
      await flush();

      expect(test.chat.sessions()[0].background).toBe(0);
      expect(test.saved.last()?.sessions[0].busy).toBe(busy);
      expect(test.chat.sessions()[0].running).toBe(false);
      expect(test.chat.sessions()[0].activity).toBe('idle');
      expect(
        test.chat
          .sessions()[0]
          .entries.find((entry) => entry.kind === 'permission'),
      ).toEqual(
        expect.objectContaining({
          answer: { allowed: false, reason: PERMISSION_CANCELLED_REASON },
        }),
      );
      expect(test.sent('sessionRested')).toEqual([
        { sessionId: ROW_ID, error: null },
      ]);
      expect(noticesOf(test).map((notice) => notice.text)).toEqual(notices);
      expect(emittedOf(test, 'turnLost')).toEqual(lost);
      expect(test.logged).toContain(logged);
      expect(test.harness.lastUsageCalls).toEqual(['host-a']);
      test.sessionHost.setList([]);
      await test.chat.loadHistory(ROW_ID);
      expect(
        test.harness.pastSessionCalls
          .filter((call) => call.method === 'history')
          .map((call) => call.before),
      ).toEqual([null]);
    },
  );

  it('attach_EarlierNoteSpan_LeftOutOfTheReplay', async () => {
    const test = setUp();
    test.harness.setHistory('host-a', []);
    await test.carried.noteEnded({
      hostSessionId: 'host-a',
      from: 2000,
      to: 3000,
    });
    await test.carried.noteEnded({
      hostSessionId: 'host-b',
      from: 0,
      to: 9000,
    });
    test.harness.scriptAttach('p1', {
      outcome: 'process',
      turns: 0,
      replay(events) {
        for (const at of [1999, 2000, 2500, 3000, 3001]) {
          events.entry({ ...assistant(`at-${at}`, 'a reply'), at });
        }
      },
    });

    restoreOne(test, hostedRecord({ sent: true }), [hostedP1()]);
    await flush();

    expect(test.chat.sessions()[0].entries.map(({ id }) => id)).toEqual([
      'at-1999',
      'at-3001',
    ]);
  });

  it('attach_ProcessExitsDuringTheReplay_KeepsItsSavedQueued', async () => {
    const test = setUp();
    const queued = [{ text: 'a', images: [] }];
    test.harness.scriptAttach('p1', {
      outcome: 'process',
      turns: 0,
      replay: (events) => events.ended({ code: 0, error: null }),
    });

    restoreOne(test, hostedRecord({ queued }), [hostedP1()]);
    await flush();

    expect(test.sentReturned()).toEqual([]);
    expect(test.chat.sessions()[0].queued.map((row) => row.text)).toEqual([
      'a',
    ]);
    expect(test.saved.last()?.sessions[0].queued).toEqual(queued);
  });

  it('loadHistory_BeforeAnAttachResolvesNull_ReadsWithNoCut', async () => {
    const test = setUp();
    test.harness.scriptAttach('p1', { outcome: 'null' });
    restoreOne(test, hostedRecord({ sent: true }), [hostedP1()]);

    await test.chat.loadHistory(ROW_ID);

    expect(
      test.harness.pastSessionCalls
        .filter((call) => call.method === 'history')
        .map((call) => call.before),
    ).toEqual([null]);
  });

  it('send_WhileAttaching_WaitsForTheAttach', async () => {
    const test = setUp();
    test.harness.scriptAttach('p1', {
      outcome: 'process',
      turns: 0,
      replay() {},
    });
    restoreOne(test, hostedRecord(), [hostedP1()]);
    const message = { text: 'c', images: [] };

    const sending = test.chat.send(ROW_ID, message);
    expect(test.harness.processes).toEqual([]);
    await sending;
    await flush();

    expect(startsOf(test)).toEqual([]);
    expect(attachedOf(test)[0].calls).toEqual([sendCall(message)]);
  });
});

describe('createChatSessions unheld processes', () => {
  // A restored resting row with `unheldProcessId` p1, and a `list` the test sets.
  async function unheldRow(arrangement: 'profileBack' | 'attachRejected') {
    const held = { list: () => Promise.resolve<HostedProcessInfo[]>([]) };
    const test = setUp({ sessionHost: { list: () => held.list() } });
    if (arrangement === 'profileBack') {
      restoreOne(test, hostedRecord({ sent: true, profile: 'gone' }), [
        hostedP1(),
      ]);
      test.setProfiles([...PROFILES, { name: 'gone', configDir: '/gone' }]);
    } else {
      test.harness.scriptAttach('p1', {
        outcome: 'reject',
        message: 'defs failed',
      });
      restoreOne(test, hostedRecord({ sent: true }), [hostedP1()]);
      await flush();
    }
    return { test, held };
  }

  const ARRANGEMENTS = ['profileBack', 'attachRejected'] as const;
  const message = { text: 'c', images: [] };

  it.each([
    { stop: 'a quit', isQuit: true, saved: ['c'], sent: 0 },
    { stop: 'no quit', isQuit: false, saved: [], sent: 1 },
  ])(
    'unheldGuard_UsersSendStaysSavedUntilSent: $stop',
    async ({ isQuit, saved, sent }) => {
      const { test, held } = await unheldRow('attachRejected');
      const lists: ((hosted: HostedProcessInfo[]) => void)[] = [];
      held.list = () => new Promise((resolve) => lists.push(resolve));
      test.harness.scriptAttach('p1', {
        outcome: 'process',
        turns: 0,
        replay() {},
      });
      const savedTexts = () =>
        test.saved.last()?.sessions[0].queued.map(({ text }) => text);

      const sending = test.chat.send(ROW_ID, { ...message, byUser: true });
      await flush();
      const whileListing = savedTexts();
      if (isQuit) {
        test.chat.detachAll({ isQuit });
      }
      lists.forEach((resolve) => resolve([hostedP1()]));
      await sending;
      await flush();

      expect(whileListing).toEqual(['c']);
      expect(savedTexts()).toEqual(saved);
      expect(
        test.harness.processes
          .flatMap((process) => process.calls)
          .filter(({ method }) => method === 'send'),
      ).toHaveLength(sent);
    },
  );

  it.each(
    ARRANGEMENTS.flatMap((arrangement) => [
      {
        arrangement,
        at: 'p1 running, current, attach resolves',
        list: () => Promise.resolve([hostedP1()]),
        script: {
          outcome: 'process' as const,
          turns: 0,
          replay() {},
        },
        rejects: null,
        logged: null,
        attaches: 1,
        startResumes: [],
      },
      {
        arrangement,
        at: 'p1 running, current, attach rejects',
        list: () => Promise.resolve([hostedP1()]),
        script: { outcome: 'reject' as const, message: 'again' },
        rejects: 'again',
        logged: null,
        attaches: 1,
        startResumes: [],
      },
      {
        arrangement,
        at: 'p1 not running',
        list: () => Promise.resolve([hostedP1({ running: false })]),
        script: null,
        rejects: null,
        logged: null,
        attaches: 0,
        startResumes: [true],
      },
      {
        arrangement,
        at: 'list rejects',
        list: () => Promise.reject<HostedProcessInfo[]>(new Error('no host')),
        script: null,
        rejects: 'no host',
        logged: 'session host not listed: no host',
        attaches: 0,
        startResumes: [],
      },
    ]),
  )(
    'unheldGuard_SendListsFirst given $arrangement and $at',
    async ({
      arrangement,
      list,
      script,
      rejects,
      logged,
      attaches,
      startResumes,
    }) => {
      const { test, held } = await unheldRow(arrangement);
      held.list = list;
      if (script !== null) {
        test.harness.scriptAttach('p1', script);
      }
      const attachesBefore = test.harness.attachCalls.length;

      const sending = test.chat.send(ROW_ID, message);
      if (rejects === null) {
        await sending;
      } else {
        await expect(sending).rejects.toThrow(rejects);
      }
      await flush();

      const newAttaches = test.harness.attachCalls.slice(attachesBefore);
      expect(newAttaches.map((request) => request.processId)).toEqual(
        Array.from({ length: attaches }, () => 'p1'),
      );
      expect(startsOf(test).map((start) => start.request.resume)).toEqual(
        startResumes,
      );
      if (logged !== null) {
        expect(test.logged).toContain(logged);
      }
      if (rejects === null) {
        const process = test.harness.processes.at(-1);
        expect(process?.calls).toContainEqual(sendCall(message));
      }
    },
  );

  it.each([
    {
      given: 'an unheld row',
      arrange: async () => (await unheldRow('profileBack')).test,
    },
    {
      given: 'an attach that then rejects',
      arrange: () => {
        const test = setUp();
        test.harness.scriptAttach('p1', {
          outcome: 'reject',
          message: 'defs failed',
        });
        restoreOne(test, hostedRecord({ sent: true }), [hostedP1()]);
        return Promise.resolve(test);
      },
    },
  ])(
    'unheldGuard_ClosedRow_LogsTheProcessLeftRunning given $given',
    async ({ arrange }) => {
      const test = await arrange();

      test.chat.closed(ROW_ID, 'user');
      await flush();

      expect(test.logged).toContain(
        `session ${ROW_ID} closed; process p1 left running on the session host`,
      );
      expect(test.ownedEnds()).toBe(1);
    },
  );

  it('unheldGuard_ClearedRow_LogsAndStartsFresh', async () => {
    const { test } = await unheldRow('profileBack');

    await test.chat.clear(ROW_ID);
    await flush();

    expect(test.logged).toContain(
      `session ${ROW_ID} cleared; process p1 left running on the session host`,
    );
    expect(startsOf(test).map((start) => start.request.resume)).toEqual([
      false,
    ]);
    expect(test.harness.attachCalls).toEqual([]);
  });

  it('send_OlderHostProcess_RefusedUntilItEnds', async () => {
    const held = { list: () => Promise.resolve<HostedProcessInfo[]>([]) };
    const test = setUp({ sessionHost: { list: () => held.list() } });
    const older = [hostedP1({ current: false })];
    restoreOne(test, hostedRecord({ sent: true }), older);
    expect(test.logged).toContain(
      `session ${ROW_ID} waits on process p1 in another app version`,
    );

    held.list = () => Promise.resolve(older);
    await expect(test.chat.send(ROW_ID, message)).rejects.toThrow(
      OLDER_HOST_REFUSAL,
    );
    expect(test.harness.processes).toEqual([]);

    held.list = () => Promise.reject(new Error('no host'));
    await expect(test.chat.send(ROW_ID, message)).rejects.toThrow('no host');
    expect(test.logged).toContain('session host not listed: no host');
    expect(test.harness.processes).toEqual([]);
    expect(noticesOf(test).map((notice) => notice.text)).toEqual([
      OLDER_HOST_NOTICE,
    ]);

    held.list = () => Promise.resolve([hostedP1({ running: false })]);
    await test.chat.send(ROW_ID, message);
    await flush();

    expect(noticesOf(test).map((notice) => notice.text)).not.toContain(
      OLDER_HOST_NOTICE,
    );
    expect(
      test
        .sent('entries')
        .flatMap(({ entries }) => entries)
        .map((entry) => (entry.kind === 'notice' ? entry.text : null)),
    ).not.toContain(OLDER_HOST_NOTICE);
    expect(
      test.harness.pastSessionCalls.filter((call) => call.method === 'history'),
    ).toHaveLength(1);
    expect(startsOf(test).map((start) => start.request.resume)).toEqual([true]);
  });

  // Breaks: a row running in another app version resolving `read`, so auto-retro reads a restored retro lost, or
  // never resolving, so a running retro holds the queue forever. A refused host list is transient and waits instead
  // (`loadHistoryWhenReadable_RowThatCannotReadYet_ResolvesReadOnceItsCauseClears`).
  it('loadHistoryWhenReadable_RunsInAnotherAppVersion_ResolvesUnreadableAndALaterReadReads', async () => {
    const test = setUp();
    restoreOne(test, hostedRecord({ sent: true }), [
      hostedP1({ current: false }),
    ]);

    test.sessionHost.setList([hostedP1({ current: false })]);
    const whileUnheld = await test.chat.loadHistoryWhenReadable(ROW_ID);
    expect(whileUnheld).toEqual({
      kind: 'unreadable',
      reason: 'its process runs in another app version',
    });
    expect(test.harness.pastSessionCalls).toEqual([]);

    test.sessionHost.setList([hostedP1({ running: false })]);
    await test.chat.loadHistory(ROW_ID);

    expect(test.harness.pastSessionCalls.map((call) => call.before)).toEqual([
      null,
    ]);
  });

  it('send_RestingRowWithSavedQueued_WritesTheSavedFirst', async () => {
    const test = setUp();
    restoreOne(
      test,
      record('host-a', { queued: [{ text: 'a', images: [] }] }),
      [],
    );

    await test.chat.send(ROW_ID, message);
    await flush();

    expect(startsOf(test)).toHaveLength(1);
    expect(
      startsOf(test)[0].calls.flatMap((call) =>
        call.method === 'send' ? [call.text] : [],
      ),
    ).toEqual(['a', 'c']);
  });
});

describe('createChatSessions turns lost while their process is unheld', () => {
  const HOST_ID = PAST_ONE.sessionId;
  const OLDER = hostedP1({ current: false });
  const ENDED = hostedP1({ running: false });
  const busyRecord = (fields: Partial<SavedSession> = {}) =>
    record(HOST_ID, { processId: 'p1', busy: true, sent: true, ...fields });
  const lostTurn = (finished: boolean) => ({
    sessionId: ROW_ID,
    hostSessionId: HOST_ID,
    finished,
  });
  const noticeTexts = (test: ReturnType<typeof setUp>) =>
    noticesOf(test).map((notice) => notice.text);
  const savedBusy = (test: ReturnType<typeof setUp>) =>
    test.saved.last()?.sessions[0]?.busy;
  const checkTimers = (test: ReturnType<typeof setUp>) =>
    [...test.retryTimers.armed.values()]
      .map(({ ms }) => ms)
      .filter((ms) => ms === HOST_LIST_RETRY_MS || ms === UNHELD_CHECK_MS);
  const rejectNextAttach = (test: ReturnType<typeof setUp>) =>
    test.harness.scriptAttach('p1', { outcome: 'reject', message: 'no' });

  const TOOL_CALL = toolEntry('history:tool', 'Bash', {});
  const SUBAGENT_CALL: ChatEntry = {
    kind: 'tool',
    id: 'history:subagent-tool',
    at: 3,
    agentId: 'a1',
    toolUseId: 'tool-2',
    name: 'Bash',
    input: {},
    summary: 'ls',
    result: null,
    raw: [],
  };
  const reply = (agentId: string): ChatEntry => ({
    kind: 'assistant',
    id: `history:reply-${agentId}`,
    at: 2,
    agentId,
    text: 'done',
    streaming: false,
    raw: [],
  });
  const NOTICE: ChatEntry = {
    kind: 'notice',
    id: 'history:notice',
    at: 4,
    text: 'local output',
    tone: 'info',
    raw: [],
  };
  const UNREAD: ChatEntry = {
    kind: 'raw',
    id: 'history:unread',
    at: 6,
    raw: [],
  };
  const OUTSIDE: ChatEntry = { ...UNREAD, outsideConversation: true };
  const COMPACTION: ChatEntry = {
    kind: 'compaction',
    id: 'history:compaction',
    at: 5,
    trigger: 'harness',
    beforeTokens: null,
    afterTokens: null,
    durationMs: null,
    raw: [],
  };
  const RESTART: ChatEntry = {
    kind: 'restart',
    id: 'restart:fake-session-2',
    at: 5,
    beforeTokens: 180_000,
    afterTokens: null,
    reason: 'Restart',
    durationMs: 4000,
    path: '/carried/one.md',
    raw: [],
  };
  const setHistory = (test: ReturnType<typeof setUp>, entries: ChatEntry[]) => {
    test.harness.history = () => Promise.resolve([...entries]);
  };

  // Breaks if a turn that ended by itself gets the quit notice, or a cut one
  // reads as finished.
  it.each<{ given: string; history: ChatEntry[]; finished: boolean }>([
    {
      given: 'a reply last',
      history: [TOOL_CALL, reply(MAIN_AGENT_ID)],
      finished: true,
    },
    {
      given: 'a reply, then a notice, a compaction and a subagent call',
      history: [reply(MAIN_AGENT_ID), NOTICE, COMPACTION, SUBAGENT_CALL],
      finished: true,
    },
    {
      given: 'a reply, then a line outside the conversation',
      history: [reply(MAIN_AGENT_ID), OUTSIDE],
      finished: true,
    },
    {
      given: 'a reply, then an unread line of the conversation',
      history: [reply(MAIN_AGENT_ID), UNREAD],
      finished: false,
    },
    {
      given: 'a reply, then the restart line',
      history: [reply(MAIN_AGENT_ID), RESTART],
      finished: false,
    },
    {
      given: 'a tool call last',
      history: [reply(MAIN_AGENT_ID), TOOL_CALL],
      finished: false,
    },
    {
      given: "a subagent's reply after the main tool call",
      history: [TOOL_CALL, reply('a1')],
      finished: false,
    },
    { given: 'no history', history: [], finished: false },
  ])(
    'turnLost_AtLaunch_ReadsWhetherTheTurnFinished given $given',
    async ({ history, finished }) => {
      const test = setUp();
      setHistory(test, history);

      restoreOne(test, busyRecord(), []);
      await flush();

      expect(emittedOf(test, 'turnLost')).toEqual([lostTurn(finished)]);
      expect(noticeTexts(test).includes(QUIT_NOTICE)).toBe(!finished);
      expect(savedBusy(test)).toBe(false);
      expect(checkTimers(test)).toEqual([]);
    },
  );

  it('turnLost_HistoryNotRead_CountsAsCut', async () => {
    const test = setUp();
    test.harness.failNextHistory('disk gone');

    restoreOne(test, busyRecord(), []);
    await flush();

    expect(emittedOf(test, 'turnLost')).toEqual([lostTurn(false)]);
    expect(noticeTexts(test)).toContain(QUIT_NOTICE);
  });

  // Breaks if a turn whose process chat could not hold at launch is forgotten:
  // whatever waits on its end then waits for ever.
  it.each<{
    given: string;
    hosted: HostedProcessInfo[] | null;
    fields?: Partial<SavedSession>;
    rejectsAttach?: boolean;
    history?: ChatEntry[];
    finished: boolean;
  }>([
    { given: 'the host list unknown', hosted: null, finished: true },
    {
      given: 'the host list unknown and a cut turn',
      hosted: null,
      history: [TOOL_CALL],
      finished: false,
    },
    {
      given: 'a rejected attach',
      hosted: [hostedP1()],
      rejectsAttach: true,
      finished: true,
    },
    {
      given: 'a rejected attach and a cut turn',
      hosted: [hostedP1()],
      rejectsAttach: true,
      history: [TOOL_CALL],
      finished: false,
    },
    {
      given: 'an older host, whose turn ran to its end',
      hosted: [OLDER],
      history: [TOOL_CALL],
      finished: true,
    },
    {
      given: 'a missing profile',
      hosted: [hostedP1()],
      fields: { profile: 'gone' },
      finished: false,
    },
  ])(
    'turnLost_UnheldProcessEndsLater_EmitsOnceWithNoSend given $given',
    async ({ hosted, fields, rejectsAttach, history, finished }) => {
      const test = setUp();
      if (rejectsAttach === true) {
        rejectNextAttach(test);
      }
      if (history !== undefined) {
        setHistory(test, history);
      }
      restoreOne(test, busyRecord(fields), hosted);
      await flush();
      expect(emittedOf(test, 'turnLost')).toEqual([]);
      expect(savedBusy(test)).toBe(true);
      expect(checkTimers(test)).toEqual([HOST_LIST_RETRY_MS]);

      test.sessionHost.setList([ENDED]);
      test.retryTimers.runAfter(HOST_LIST_RETRY_MS);
      await flush();
      test.sessionHost.connectAgain();
      await flush();

      expect(emittedOf(test, 'turnLost')).toEqual([lostTurn(finished)]);
      expect(noticeTexts(test).includes(QUIT_NOTICE)).toBe(!finished);
      expect(noticeTexts(test)).not.toContain(OLDER_HOST_NOTICE);
      expect(savedBusy(test)).toBe(false);
      expect(startsOf(test)).toEqual([]);
      expect(checkTimers(test)).toEqual([]);
    },
  );

  // Breaks if a row found in an older host only after launch is judged by its
  // transcript once its process ends.
  it('unheldCheck_FoundInAnOlderHost_WaitsThenFinishes', async () => {
    const test = setUp();
    setHistory(test, [TOOL_CALL]);
    restoreOne(test, busyRecord(), null);
    test.sessionHost.setList([OLDER]);
    test.retryTimers.runAfter(HOST_LIST_RETRY_MS);
    await flush();
    expect(emittedOf(test, 'turnLost')).toEqual([]);
    expect(savedBusy(test)).toBe(true);
    expect(checkTimers(test)).toEqual([UNHELD_CHECK_MS]);

    test.sessionHost.setList([]);
    test.retryTimers.runAfter(UNHELD_CHECK_MS);
    await flush();

    expect(emittedOf(test, 'turnLost')).toEqual([lostTurn(true)]);
  });

  it('unheldCheck_HostConnects_ChecksAtOnce', async () => {
    const test = setUp();
    restoreOne(test, busyRecord(), null);
    test.sessionHost.setList([]);

    test.sessionHost.connectAgain();
    await flush();

    expect(emittedOf(test, 'turnLost')).toEqual([lostTurn(true)]);
  });

  it('unheldCheck_ListRejects_ChecksAgain', async () => {
    const host = {
      list: () => Promise.reject<HostedProcessInfo[]>(new Error('no host')),
    };
    const test = setUp({ sessionHost: { list: () => host.list() } });
    restoreOne(test, busyRecord(), null);
    test.retryTimers.runAfter(HOST_LIST_RETRY_MS);
    await flush();
    host.list = () => Promise.resolve<HostedProcessInfo[]>([]);

    test.retryTimers.runAfter(UNHELD_CHECK_MS);
    await flush();

    expect(emittedOf(test, 'turnLost')).toEqual([lostTurn(true)]);
  });

  it('unheldCheck_EndedAfterAHistoryRead_JudgesAFreshRead', async () => {
    const test = setUp();
    rejectNextAttach(test);
    restoreOne(test, busyRecord(), [hostedP1()]);
    await flush();
    test.sessionHost.setList([hostedP1()]);
    rejectNextAttach(test);
    await test.chat.loadHistory(ROW_ID);
    setHistory(test, [TOOL_CALL]);
    test.sessionHost.setList([]);

    test.retryTimers.runAfter(HOST_LIST_RETRY_MS);
    await flush();

    expect(emittedOf(test, 'turnLost')).toEqual([lostTurn(false)]);
    expect(test.chat.sessions()[0].entries.map((entry) => entry.kind)).toEqual([
      'tool',
      'notice',
    ]);
  });

  it('unheldCheck_SeveralRows_ListsTheHostOnce', async () => {
    let lists = 0;
    const test = setUp({
      sessionHost: {
        list: () => {
          lists += 1;
          return Promise.resolve([]);
        },
      },
    });
    test.chat.restore(
      {
        sessions: [
          busyRecord(),
          record(PAST_TWO.sessionId, { processId: 'p2', busy: true }),
        ],
        selectedHostSessionId: null,
      },
      null,
    );

    test.retryTimers.runAfter(HOST_LIST_RETRY_MS);
    await flush();

    expect(lists).toBe(1);
    expect(
      emittedOf(test, 'turnLost')
        .map(({ hostSessionId }) => hostSessionId)
        .toSorted(),
    ).toEqual([HOST_ID, PAST_TWO.sessionId].toSorted());
  });

  // Breaks if a process still running here is left unheld, so the turn's end
  // is never heard.
  it('unheldCheck_RunsHere_ReattachesAndTheReplayTellsTheTurn', async () => {
    const test = setUp();
    restoreOne(test, busyRecord(), null);
    test.sessionHost.setList([hostedP1()]);
    test.harness.scriptAttach('p1', {
      outcome: 'process',
      turns: 0,
      replay: (events) => events.activity('working'),
    });

    test.retryTimers.runAfter(HOST_LIST_RETRY_MS);
    await flush();

    expect(attachedOf(test)).toHaveLength(1);
    expect(test.chat.sessions()[0].activity).toBe('working');
    expect(emittedOf(test, 'turnLost')).toEqual([]);
    expect(savedBusy(test)).toBe(true);
    expect(checkTimers(test)).toEqual([]);
    attachedOf(test)[0].events.activity('idle');
    await flush();
    expect(savedBusy(test)).toBe(false);
  });

  it('unheldCheck_AttachFindsNoProcess_EmitsTheLostTurn', async () => {
    const test = setUp();
    restoreOne(test, busyRecord(), null);
    test.sessionHost.setList([hostedP1()]);
    test.harness.scriptAttach('p1', { outcome: 'null' });

    test.retryTimers.runAfter(HOST_LIST_RETRY_MS);
    await flushRestart();

    expect(emittedOf(test, 'turnLost')).toEqual([lostTurn(true)]);
  });

  // Breaks if a process no attach can hold is asked for ever, or if giving up
  // also stops chat from hearing that the process ended.
  it('unheldCheck_AttachKeepsRejecting_GivesUpButStillHearsTheEnd', async () => {
    const test = setUp();
    rejectNextAttach(test);
    restoreOne(test, busyRecord(), [hostedP1()]);
    await flush();
    test.sessionHost.setList([hostedP1()]);
    for (let check = 0; check < UNHELD_ATTACH_LIMIT + 2; check++) {
      rejectNextAttach(test);
      test.retryTimers.runAfter(
        check === 0 ? HOST_LIST_RETRY_MS : UNHELD_CHECK_MS,
      );
      await flush();
    }

    expect(test.harness.attachCalls).toHaveLength(UNHELD_ATTACH_LIMIT);
    expect(
      test.logged.filter((line) => line.includes('no longer re-attached')),
    ).toHaveLength(1);
    expect(savedBusy(test)).toBe(true);

    test.sessionHost.setList([]);
    test.retryTimers.runAfter(UNHELD_CHECK_MS);
    await flush();
    expect(emittedOf(test, 'turnLost')).toEqual([lostTurn(true)]);
  });

  // Breaks if a history read while the process was unheld shows again beside
  // the entries a later re-attach replays.
  it('unheldCheck_ReattachAfterAHistoryRead_ShowsEachEntryOnce', async () => {
    const test = setUp();
    rejectNextAttach(test);
    restoreOne(test, busyRecord(), [hostedP1()]);
    await flush();
    test.sessionHost.setList([hostedP1()]);
    rejectNextAttach(test);
    await test.chat.loadHistory(ROW_ID);
    expect(test.chat.sessions()[0].entries).toHaveLength(2);
    test.harness.scriptAttach('p1', {
      outcome: 'process',
      turns: 0,
      replay: (events) => {
        events.activity('working');
        events.entry({ ...reply(MAIN_AGENT_ID), id: 'live-1' });
      },
    });
    setHistory(test, [TOOL_CALL]);

    test.retryTimers.runAfter(HOST_LIST_RETRY_MS);
    await flush();

    expect(test.chat.sessions()[0].entries.map((entry) => entry.kind)).toEqual([
      'tool',
      'assistant',
    ]);
  });

  it.each([
    { given: 'no turn', saved: busyRecord({ busy: false }) },
    {
      given: 'a harness not registered',
      saved: busyRecord({ harness: 'gone' }),
    },
  ])('unheldCheck_NoRowNeedsIt_ArmsNoTimer given $given', async ({ saved }) => {
    const test = setUp();

    restoreOne(test, saved, null);
    await flush();

    expect(checkTimers(test)).toEqual([]);
    expect(emittedOf(test, 'turnLost')).toEqual([]);
  });

  it.each<{
    given: string;
    act: (test: ReturnType<typeof setUp>) => unknown;
    busy: boolean | undefined;
  }>([
    { given: 'detachAll', act: (test) => test.chat.detachAll(), busy: true },
    { given: 'a clear', act: (test) => test.chat.clear(ROW_ID), busy: false },
    {
      given: 'a close',
      act: (test) => test.chat.closed(ROW_ID, 'user'),
      busy: undefined,
    },
  ])(
    'unheldCheck_RowGone_LeavesNoTimerAndNoLostTurn given $given',
    async ({ act, busy }) => {
      const test = setUp();
      restoreOne(test, busyRecord(), null);
      test.sessionHost.setList([]);
      expect(checkTimers(test)).toEqual([HOST_LIST_RETRY_MS]);

      await act(test);
      await flush();
      expect(checkTimers(test)).toEqual([]);
      test.sessionHost.connectAgain();
      await flush();

      expect(savedBusy(test)).toBe(busy);
      expect(emittedOf(test, 'turnLost')).toEqual([]);
    },
  );

  // Breaks if a transcript read that lands after the row moved on still tells
  // the old turn's end.
  it.each<{
    given: string;
    act: (test: ReturnType<typeof setUp>) => unknown;
  }>([
    { given: 'closed', act: (test) => test.chat.closed(ROW_ID, 'user') },
    { given: 'cleared', act: (test) => test.chat.clear(ROW_ID) },
    { given: 'detached', act: (test) => test.chat.detachAll() },
  ])(
    'turnLost_RowMovedOnDuringTheRead_EmitsNothing given $given',
    async ({ act }) => {
      const test = setUp();
      const read = Promise.withResolvers<ChatEntry[]>();
      test.harness.history = () => read.promise;
      restoreOne(test, busyRecord(), []);

      const acted = act(test);
      read.resolve([TOOL_CALL]);
      await acted;
      await flush();

      expect(emittedOf(test, 'turnLost')).toEqual([]);
    },
  );

  it('send_RacingACheck_StartsOneProcessAndEmitsOnce', async () => {
    const test = setUp();
    restoreOne(test, busyRecord(), null);
    test.sessionHost.setList([]);

    test.retryTimers.runAfter(HOST_LIST_RETRY_MS);
    await test.chat.send(ROW_ID, { text: 'go on', images: [] });
    await flush();

    expect(startsOf(test)).toHaveLength(1);
    expect(emittedOf(test, 'turnLost')).toEqual([lostTurn(true)]);
    expect(
      test.chat
        .sessions()[0]
        .entries.map((entry) => entry.kind)
        .slice(0, 3),
    ).toEqual(['user', 'assistant', 'user']);
  });

  it('harnessReturned_ProcessEndedMeanwhile_EmitsTheLostTurn', async () => {
    const test = setUp();
    restoreOne(test, busyRecord({ harness: 'other' }), null);
    await flush();
    expect(savedBusy(test)).toBe(true);
    const other = createFakeAgentHarness(
      { now: () => 1000 },
      createMemoryFiles(),
      FAKE_MICROTASK_TIMERS,
      { id: 'other', label: 'Other', profiles: PROFILES },
    );
    test.sessionHost.setList([]);
    test.register(other);

    await test.chat.harnessReturned('other');
    await flush();

    expect(emittedOf(test, 'turnLost')).toEqual([lostTurn(true)]);
  });

  it('harnessLeft_MidTurn_KeepsTheTurnUntilTheHarnessReturns', async () => {
    const test = setUp();
    test.harness.scriptAttach('p1', {
      outcome: 'process',
      turns: 0,
      replay: (events) => events.activity('working'),
    });
    restoreOne(test, busyRecord(), [hostedP1()]);
    await flush();

    test.leave(FAKE_HARNESS_ID);
    await flush();
    const busyWhileGone = savedBusy(test);
    test.sessionHost.setList([]);
    test.register(test.harness);
    await test.chat.harnessReturned(FAKE_HARNESS_ID);
    await flush();

    expect(busyWhileGone).toBe(true);
    expect(emittedOf(test, 'turnLost')).toEqual([lostTurn(true)]);
  });
});

describe('createChatSessions stopAll', () => {
  it('stopAll_KillsEveryRunningProcess_RowsRestWithStoppedNotice', async () => {
    const test = setUp();
    await test.chat.start({
      harness: FAKE_HARNESS_ID,
      projectDir: PROJECT_DIR,
      profile: 'work',
      role: null,
    });
    await test.chat.start({
      harness: FAKE_HARNESS_ID,
      projectDir: PROJECT_DIR,
      profile: 'personal',
      role: null,
    });
    await flush();

    test.chat.stopAll();
    await flush();

    for (const process of test.harness.processes) {
      expect(process.calls).toEqual([{ method: 'kill' }]);
    }
    const stopped = [{ kind: 'notice', tone: 'info', text: STOPPED_NOTICE }];
    expect(noticesOf(test, 0)).toEqual(stopped);
    expect(noticesOf(test, 1)).toEqual(stopped);
    expect(test.chat.sessions().map((state) => state.running)).toEqual([
      false,
      false,
    ]);
    expect(test.logged).toContain('stopped 2 session process(es)');
  });

  it('stopAll_WorkingRow_MarksNothingAndWritesNothingQueued', async () => {
    const test = await started();
    const queued = { text: 'queued', images: [] };
    test.setFocused(false);
    test.activity('working');
    await test.chat.send(ROW_ID, queued);

    test.chat.stopAll();
    // The harness reports a closed process idle before its `ended`.
    test.activity('idle');
    await flush();

    expect(test.process.calls).toEqual([{ method: 'kill' }]);
    expect(test.marked).toEqual([]);
    expect(test.sentReturned()).toEqual([
      { sessionId: ROW_ID, messages: [queued] },
    ]);
    expect(noticesOf(test).map((notice) => notice.text)).toEqual([
      STOPPED_NOTICE,
    ]);
  });

  it('stopAll_AttachingRow_StoppedOnceAttached', async () => {
    const test = await started();
    test.harness.scriptAttach('p1', {
      outcome: 'process',
      turns: 0,
      replay() {},
    });
    restoreOne(test, hostedRecord(), [hostedP1()]);

    test.chat.stopAll();
    await flush();

    expect(test.process.calls).toEqual([{ method: 'kill' }]);
    expect(test.logged).toContain(
      'session row-2 still attaching; stopped after',
    );
    expect(test.logged).toContain('stopped 1 session process(es)');
    expect(attachedOf(test)[0].calls).toEqual([{ method: 'kill' }]);
    expect(test.chat.sessions()[1].running).toBe(false);
  });

  it.each([
    {
      given: 'stopAll then the exit',
      act: async (test: Awaited<ReturnType<typeof started>>) => {
        test.chat.stopAll();
        await flush();
      },
      userStopped: true,
    },
    {
      given: "the row's next start after stopAll",
      act: async (test: Awaited<ReturnType<typeof started>>) => {
        test.chat.stopAll();
        await flush();
        await test.chat.send(ROW_ID, { text: 'go on', images: [] });
        await flush();
      },
      userStopped: false,
    },
    {
      given: 'a crash exit',
      act: async (test: Awaited<ReturnType<typeof started>>) => {
        test.process.events.ended({ code: 1, error: 'crashed' });
        await flush();
      },
      userStopped: false,
    },
  ])('stopAll_ProcessExit_UserStopped: $given', async (row) => {
    const test = await started();

    await row.act(test);

    expect(test.chat.sessions()[0].userStopped).toBe(row.userStopped);
  });

  it.each([
    {
      given: 'a turn that ended',
      act: async (test: Awaited<ReturnType<typeof started>>) => {
        test.activity('working');
        test.activity('idle');
      },
      endedTurn: true,
    },
    {
      given: 'a process restarted after a turn, with none of its own',
      act: async (test: Awaited<ReturnType<typeof started>>) => {
        await test.chat.send(ROW_ID, IDLE_SEND);
        await flush();
        await test.chat.restart(ROW_ID);
        await flushRestart();
      },
      endedTurn: false,
    },
    {
      given: 'an app compaction alone',
      act: async (test: Awaited<ReturnType<typeof started>>) => {
        test.chat.compact(ROW_ID, 'a');
        await flush();
      },
      endedTurn: false,
    },
  ])('updateActivity_TurnEnd_EndedTurn: $given', async (row) => {
    const test = await started();

    await row.act(test);

    expect(test.chat.sessions()[0].endedTurn).toBe(row.endedTurn);
    expect(test.chat.sessions()[0].activity).toBe('idle');
  });

  it('stopAll_RestoredRow_NotUserStopped', async () => {
    const test = setUp();

    restoreOne(test, record('host-a'), []);
    await flush();

    expect(test.chat.sessions()[0].userStopped).toBe(false);
  });
});

const answerA: SendGate = () => ({ action: 'compact', reason: 'a' });
const answerB: SendGate = () => ({ action: 'compact', reason: 'b' });
const LATER: UserMessage = { text: 'later', images: [] };

function compactionStartedEvent(
  trigger: CompactionTrigger,
  at = 2000,
): AgentEvent {
  return { type: 'compactionStarted', at, trigger };
}

function compactionEndedEvent(
  outcome: 'done' | 'failed' | 'interrupted',
  trigger: CompactionTrigger = 'app',
): AgentEvent {
  return {
    type: 'compactionEnded',
    at: 3000,
    trigger,
    outcome,
    beforeTokens: null,
    durationMs: null,
  };
}

// A running session whose idle send of IDLE_SEND is held with reason `a`, row
// `queued-1`, the fake keeping its compaction open.
const DEADLINE_MS = 600_000;

async function startedAndHeld(options?: Parameters<typeof setUp>[0]) {
  const test = await started(options);
  test.harness.holdCompactions();
  test.chat.addSendGate(answerA);
  await test.chat.send(ROW_ID, IDLE_SEND);
  await flush();
  return test;
}

describe('createChatSessions send gate and hold', () => {
  it.each([
    {
      given: 'no gate',
      gates: [] as SendGate[],
      disposes: false,
      calls: [sendCall(IDLE_SEND)],
      reasons: [] as (string | null)[],
      logged: [] as string[],
    },
    {
      given: 'a null gate',
      gates: [() => null],
      disposes: false,
      calls: [sendCall(IDLE_SEND)],
      reasons: [],
      logged: [],
    },
    {
      given: 'a null gate then A',
      gates: [() => null, answerA],
      disposes: false,
      calls: [{ method: 'compact' }],
      reasons: ['a'],
      logged: ['send held in row-1: a'],
    },
    {
      given: 'A then B',
      gates: [answerA, answerB],
      disposes: false,
      calls: [{ method: 'compact' }],
      reasons: ['a'],
      logged: ['send held in row-1: a'],
    },
    {
      given: 'a gate that throws then A',
      gates: [
        () => {
          throw new Error('boom');
        },
        answerA,
      ],
      disposes: false,
      calls: [{ method: 'compact' }],
      reasons: ['a'],
      logged: ['send gate failed in row-1: boom', 'send held in row-1: a'],
    },
    {
      given: 'A disposed twice',
      gates: [answerA],
      disposes: true,
      calls: [sendCall(IDLE_SEND)],
      reasons: [],
      logged: [],
    },
  ])(
    'sendGate_IdleSend_FirstVerdictWinsInRegistrationOrder: $given',
    async ({ gates, disposes, calls, reasons, logged }) => {
      const test = await started();
      test.harness.holdCompactions();
      const disposers = gates.map((gate) => test.chat.addSendGate(gate));
      if (disposes) {
        disposers.forEach((handle) => {
          handle.dispose();
          handle.dispose();
        });
      }

      await test.chat.send(ROW_ID, IDLE_SEND);

      expect(test.process.calls).toEqual(calls);
      expect(
        test.chat.sessions()[0].queued.map((row) => row.holdReason),
      ).toEqual(reasons);
      expect(test.logged).toEqual(expect.arrayContaining(logged));
    },
  );

  it('sendGate_SameFunctionAddedTwice_DisposeRemovesOnlyItsRegistration', async () => {
    const test = await started();
    test.harness.holdCompactions();
    const handle = test.chat.addSendGate(answerA);
    test.chat.addSendGate(answerA);

    handle.dispose();
    await test.chat.send(ROW_ID, IDLE_SEND);

    expect(test.process.calls).toEqual([{ method: 'compact' }]);
  });

  it('sendGate_LaterGateAfterAVerdict_NotAsked', async () => {
    const test = await started();
    test.harness.holdCompactions();
    let laterCalls = 0;
    test.chat.addSendGate(answerA);
    test.chat.addSendGate(() => {
      laterCalls += 1;
      return null;
    });

    await test.chat.send(ROW_ID, IDLE_SEND);

    expect(laterCalls).toBe(0);
  });

  it('sendGate_Input_RowHostTextAndNow', async () => {
    const test = await started({ clockNow: 5000 });
    const inputs: SendGateInput[] = [];
    test.chat.addSendGate((input) => {
      inputs.push(input);
      return null;
    });

    await test.chat.send(ROW_ID, IDLE_SEND);

    expect(inputs).toEqual([
      {
        sessionId: 'row-1',
        hostSessionId: 'fake-session-1',
        text: IDLE_SEND.text,
        now: 5000,
      },
    ]);
  });

  it.each<{
    given: string;
    act(test: Awaited<ReturnType<typeof started>>): unknown;
    asked: number;
  }>([
    {
      given: 'a send while a turn runs',
      act: (test) => {
        test.activity('working');
        return test.chat.send(ROW_ID, IDLE_SEND);
      },
      asked: 0,
    },
    {
      given: 'an idle that drains a queued row',
      act: (test) => {
        queueTwo(test);
        test.activity('idle');
      },
      asked: 0,
    },
    {
      given: 'sendNow on a queued row',
      act: (test) => {
        queueTwo(test);
        test.chat.sendNow(ROW_ID, 'queued-1');
      },
      asked: 0,
    },
    {
      given: 'a launch',
      act: (test) =>
        test.chat.launch({
          projectDir: PROJECT_DIR,
          profile: 'personal',
          message: IDLE_SEND,
        }),
      asked: 0,
    },
    {
      given: 'sendAllNow at idle with a message',
      act: (test) => test.chat.sendAllNow(ROW_ID, IDLE_SEND),
      asked: 1,
    },
  ])('sendGate_NotAskedOffTheIdleWrite: $given', async ({ act, asked }) => {
    const test = await started();
    let calls = 0;
    test.chat.addSendGate(() => {
      calls += 1;
      return null;
    });

    await act(test);

    expect(calls).toBe(asked);
  });

  // Breaks if a resting row's start by a send writes its first message before
  // the send gates are asked.
  it('send_RestingRowHeld_StartsProcessThenCompacts', async () => {
    const test = setUp();
    test.harness.holdCompactions();
    test.chat.addSendGate(answerA);
    test.chat.restore(
      {
        sessions: [record('host-a', { sent: true })],
        selectedHostSessionId: null,
      },
      [],
    );

    await test.chat.send(ROW_ID, IDLE_SEND);

    expect(test.harness.processes[0].calls).toEqual([{ method: 'compact' }]);
    const startedAt = test.logged.indexOf(
      'session row-1 process started (resume true)',
    );
    expect(startedAt).toBeGreaterThanOrEqual(0);
    expect(test.logged.indexOf('send held in row-1: a')).toBeGreaterThan(
      startedAt,
    );
  });

  it('send_TwoSendsToARestingRow_OneVerdictAndTwoRows', async () => {
    const test = setUp();
    test.harness.holdCompactions();
    let asked = 0;
    test.chat.addSendGate(() => {
      asked += 1;
      return { action: 'compact', reason: 'a' };
    });
    test.chat.restore(
      {
        sessions: [record('host-a', { sent: true })],
        selectedHostSessionId: null,
      },
      [],
    );

    await Promise.all([
      test.chat.send(ROW_ID, IDLE_SEND),
      test.chat.send(ROW_ID, LATER),
    ]);

    expect(asked).toBe(1);
    expect(test.harness.processes[0].calls).toEqual([{ method: 'compact' }]);
    expect(
      test.chat.sessions()[0].queued.map((row) => [row.text, row.holdReason]),
    ).toEqual([
      [IDLE_SEND.text, 'a'],
      [LATER.text, null],
    ]);
  });

  // Breaks if the fresh process's first idle writes the queued message before
  // the send gates are asked.
  it('send_RestingRowIdleRightAfterStart_GateAskedOnceAndHeld', async () => {
    const fake = createFakeAgentHarness(
      { now: () => 1000 },
      createMemoryFiles(),
      FAKE_MICROTASK_TIMERS,
    );
    const idlesAtStart: FakeAgentHarness = {
      ...fake,
      start: (request, events) => {
        const process = fake.start(request, events);
        queueMicrotask(() => events.activity('idle'));
        return process;
      },
    };
    const test = setUp({ harnesses: [idlesAtStart] });
    fake.holdCompactions();
    let asked = 0;
    test.chat.addSendGate(() => {
      asked += 1;
      return { action: 'compact', reason: 'a' };
    });
    test.chat.restore(
      {
        sessions: [record('host-a', { sent: true })],
        selectedHostSessionId: null,
      },
      [],
    );

    await test.chat.send(ROW_ID, IDLE_SEND);
    await flush();

    expect(asked).toBe(1);
    expect(fake.processes[0].calls).toEqual([{ method: 'compact' }]);
    expect(
      test.chat.sessions()[0].queued.map((row) => [row.text, row.holdReason]),
    ).toEqual([[IDLE_SEND.text, 'a']]);
  });

  it('send_SavedRowsBehindAHold_WriteNoneUntilTheCompactionEnds', async () => {
    const test = setUp();
    test.harness.holdCompactions();
    test.chat.addSendGate(answerA);
    test.chat.restore(
      {
        sessions: [record('host-a', { queued: [PENDING] })],
        selectedHostSessionId: null,
      },
      [],
    );

    await test.chat.send(ROW_ID, IDLE_SEND);
    const process = test.harness.processes[0];
    process.events.activity('idle');

    expect(process.calls).toEqual([{ method: 'compact' }]);
    process.events.agentEvent(compactionEndedEvent('done'));
    expect(process.calls.at(-1)).toEqual(sendCall(PENDING));
  });

  it.each(['done', 'failed', 'interrupted'] as const)(
    'hold_LaterSendsQueueBehindAndReleaseInOrder: %s',
    async (outcome) => {
      const test = await startedAndHeld();
      const third: UserMessage = { text: 'third', images: [] };
      await test.chat.send(ROW_ID, LATER);
      await test.chat.send(ROW_ID, third);
      expect(test.chat.sessions()[0].queued.map((row) => row.text)).toEqual([
        IDLE_SEND.text,
        LATER.text,
        third.text,
      ]);

      test.activity('idle');
      expect(test.process.calls).toEqual([{ method: 'compact' }]);

      test.process.events.agentEvent(compactionEndedEvent(outcome));
      expect(test.process.calls.at(-1)).toEqual(sendCall(IDLE_SEND));
      expect(test.logged).toContain(
        `held message queued-1 released in row-1 (${outcome})`,
      );
      test.activity('idle');
      expect(test.process.calls.at(-1)).toEqual(sendCall(LATER));
      test.activity('idle');
      expect(test.process.calls.at(-1)).toEqual(sendCall(third));
    },
  );

  it('hold_CompactThrows_WritesAtOnce', async () => {
    const test = await started();
    let asked = 0;
    test.chat.addSendGate(() => {
      asked += 1;
      return asked === 2 ? { action: 'compact', reason: 'a' } : null;
    });

    void test.chat.send(ROW_ID, { text: FAKE_HOLD_TEXT, images: [] });
    await test.chat.send(ROW_ID, IDLE_SEND);

    expect(test.process.calls.at(-1)).toEqual(sendCall(IDLE_SEND));
    expect(test.logged).toContain(
      'compaction not started in row-1: fake agent is running a turn',
    );
    expect(test.chat.sessions()[0].queued).toEqual([]);
  });

  it('hold_CompactAndThenSendThrow_SendRejectsWithNoRowLeft', async () => {
    const test = await startedRefusing();
    const refused: UserMessage = { text: REFUSED_TEXT, images: [] };
    test.chat.addSendGate((input) =>
      input.text === REFUSED_TEXT ? { action: 'compact', reason: 'a' } : null,
    );

    void test.chat.send(ROW_ID, { text: FAKE_HOLD_TEXT, images: [] });

    await expect(test.chat.send(ROW_ID, refused)).rejects.toThrow(
      'write refused',
    );
    expect(test.chat.sessions()[0].queued).toEqual([]);
  });

  it.each(['app', 'manual', 'harness'] as const)(
    'compaction_StateFollowsStartedAndEnded: %s',
    async (trigger) => {
      const test = await started({ clockNow: 2000 });
      expect(test.chat.sessions()[0].compaction).toBeNull();
      expect(test.sent('sessionStarted')[0].compaction).toBeNull();
      if (trigger === 'app') {
        test.harness.holdCompactions();
        test.chat.addSendGate(answerA);
        await test.chat.send(ROW_ID, IDLE_SEND);
        await flush();
      } else {
        test.process.events.agentEvent(compactionStartedEvent(trigger));
      }
      const running = {
        trigger,
        reason: trigger === 'app' ? 'a' : null,
        startedAt: 2000,
      };
      expect(test.chat.sessions()[0].compaction).toEqual(running);

      test.process.events.agentEvent(compactionEndedEvent('done', trigger));

      expect(test.chat.sessions()[0].compaction).toBeNull();
      expect(test.sent('compaction')).toEqual([
        { sessionId: ROW_ID, compaction: running },
        { sessionId: ROW_ID, compaction: null },
      ]);
    },
  );

  it('compaction_NoHold_QueuedRowsWaitForItsEnd', async () => {
    const test = await started();
    const [first] = queueTwo(test);
    test.process.events.agentEvent(compactionStartedEvent('manual'));

    test.activity('idle');
    expect(test.process.calls).toEqual([]);

    test.process.events.agentEvent(compactionEndedEvent('done', 'manual'));
    expect(test.process.calls).toEqual([sendCall(first)]);
  });

  it.each([
    {
      route: 'sendNow',
      act: (test: Awaited<ReturnType<typeof started>>) =>
        test.chat.sendNow(ROW_ID, 'queued-1'),
      written: [['first', false]],
    },
    {
      route: 'sendAllNow',
      act: (test: Awaited<ReturnType<typeof started>>) =>
        void test.chat.sendAllNow(ROW_ID, null),
      written: [
        ['first', false],
        ['second', false],
      ],
    },
  ])(
    'sendNow_CompactionInARunningTurn_WritesWithoutNow ($route)',
    async ({ act, written }) => {
      const test = await started();
      queueTwo(test);
      test.process.events.agentEvent(compactionStartedEvent('harness'));

      act(test);

      expect(writtenWithNow(test)).toEqual(written);
    },
  );

  it.each([
    {
      given: 'plain rows in a running turn',
      rows: ['a', 'b'],
      written: [
        ['a', true],
        ['b', true],
        ['box', true],
      ],
    },
    {
      // `/compact` may start a compaction a `now` write would cut short, and a
      // `now` row would run ahead of the plain row the agent has not taken in.
      given: 'slash text ahead of a plain row',
      rows: ['/compact', 'b'],
      written: [
        ['/compact', false],
        ['b', false],
        ['box', false],
      ],
    },
    {
      given: 'a plain row ahead of slash text',
      rows: ['a', '/compact'],
      written: [
        ['a', true],
        ['/compact', false],
        ['box', false],
      ],
    },
  ])(
    'sendAllNow_TurnRunning_WritesNowUntilAPlainWrite: $given',
    async (row) => {
      const test = await started();
      test.activity('working');
      for (const text of row.rows) {
        test.chat.send(ROW_ID, { text, images: [] });
      }

      await test.chat.sendAllNow(ROW_ID, { text: 'box', images: [] });

      expect(writtenWithNow(test)).toEqual(row.written);
    },
  );

  // The fake runs a turn for each write, so a row queued in the running turn
  // goes out once the approval's turn ends. Breaks if the fake's live user
  // entry carries no delivery again, which leaves the call resolving false.
  it.each([
    {
      given:
        'a running turn, ahead of the row queued in it, taken in by the fake once',
      working: true,
      compacting: false,
      written: [
        ['approved', false],
        ['a', false],
      ],
      isQueued: true,
    },
    {
      given: 'a compaction running: writes nothing and queues nothing',
      working: true,
      compacting: true,
      written: [],
      isQueued: false,
    },
    {
      given: 'an idle session: writes nothing and queues nothing',
      working: false,
      compacting: false,
      written: [['a', false]],
      isQueued: false,
    },
  ])('sendIntoTurn_WritesPlainly: $given', async (row) => {
    const test = await started();
    if (row.working) {
      test.activity('working');
      test.chat.send(ROW_ID, { text: 'a', images: [] });
    } else {
      await test.chat.send(ROW_ID, { text: 'a', images: [] });
    }
    if (row.compacting) {
      test.process.events.agentEvent(compactionStartedEvent('harness'));
    }

    const queued = await test.chat.sendIntoTurn(ROW_ID, {
      text: 'approved',
      images: [],
    });
    await flush();

    expect(queued).toBe(row.isQueued);
    expect(writtenWithNow(test)).toEqual(row.written);
    expect(
      test.chat.sessions()[0].queued.map((queuedRow) => queuedRow.text),
    ).not.toContain('approved');
  });

  const APPROVED: UserMessage = { text: 'approved', images: [] };

  it.each([
    {
      given: 'the agent queues it',
      answer: (events: AgentProcessEvents) => events.messageQueued('user-1'),
      isQueued: true,
    },
    {
      given: 'its process receives it',
      answer: (events: AgentProcessEvents) => {
        events.entry(userEntry('user-1', 'approved', 'sent'));
        events.entry(userEntry('user-1', 'approved', 'received'));
      },
      isQueued: true,
    },
    {
      given: 'its entry arrives sent, then not received',
      answer: (events: AgentProcessEvents) => {
        events.entry(userEntry('user-1', 'approved', 'sent'));
        events.entry(userEntry('user-1', 'approved', 'notReceived'));
      },
      isQueued: false,
    },
    {
      given: 'its entry arrives sent, then the process ends',
      answer: (events: AgentProcessEvents) => {
        events.entry(userEntry('user-1', 'approved', 'sent'));
        events.ended({ code: 0, error: null });
      },
      isQueued: false,
    },
    {
      given: 'its entry comes with no delivery, as with no lifecycle',
      answer: (events: AgentProcessEvents) =>
        events.entry(userEntry('user-1', 'approved', null)),
      isQueued: false,
    },
    {
      given: 'the agent drops it, returning nothing to the box',
      answer: (events: AgentProcessEvents) =>
        events.messageDropped('user-1', APPROVED),
      isQueued: false,
    },
    {
      given: 'the process ends',
      answer: (events: AgentProcessEvents) =>
        events.ended({ code: 0, error: null }),
      isQueued: false,
    },
  ])(
    'sendIntoTurn_SettlesOnTheAgentsAnswer: $given',
    async ({ answer, isQueued }) => {
      const test = await startedSilent();
      const [process] = test.processes;
      process.events.activity('working');
      const settled = test.chat.sendIntoTurn(ROW_ID, APPROVED);
      await flush();
      expect(test.chat.sessions()[0].queued).toMatchObject([
        { text: 'approved', sentEntryId: 'user-1' },
      ]);

      answer(process.events);

      expect(await settled).toBe(isQueued);
      expect(test.chat.sessions()[0].returned).toEqual([]);
    },
  );

  const REVIEW: UserMessage = { text: 'review', images: [] };
  const runTurnOne = (_: Silent, events: AgentProcessEvents) =>
    events.activity('working');
  const endTurnOne = (_: Silent, events: AgentProcessEvents) => {
    events.activity('working');
    events.activity('idle');
  };
  // Turn 1 runs with a compaction, so the call queues `queued-1`.
  const compactTurnOne = (_: Silent, events: AgentProcessEvents) => {
    events.activity('working');
    events.agentEvent(compactionStartedEvent('harness'));
  };
  const reviewEntry = (delivery: UserDelivery | null) =>
    userEntry('user-1', 'review', delivery);

  // Breaks if the call resolves at the write, at `messageQueued` or at `sent`
  // rather than once its process received the message, names the turn before
  // the one that took the message in, never settles once the message cannot
  // be taken in, or settles at a let-go a replay can undo while its message is
  // unsent or waits on the next turn.
  it.each<{
    given: string;
    before: (test: Silent, events: AgentProcessEvents) => void;
    after: (test: Silent, events: AgentProcessEvents) => void;
    sessionId?: string;
    queues: boolean;
    // `waiting` for a call still unsettled at the end.
    turn: number | null | 'waiting';
    finished?: number[];
    // The user's own route takes the message back into the box; every other
    // route returns it nowhere.
    boxed?: true;
    // The message stays queued.
    kept?: true;
  }>([
    {
      given: 'the running turn takes it in',
      before: runTurnOne,
      after: (_, events) => {
        events.entry(reviewEntry('sent'));
        events.entry(reviewEntry('received'));
      },
      queues: false,
      turn: 1,
    },
    {
      given: 'its entry arrives sent, then not received',
      before: runTurnOne,
      after: (_, events) => {
        events.entry(reviewEntry('sent'));
        events.entry(reviewEntry('notReceived'));
      },
      queues: false,
      turn: null,
    },
    {
      given: 'its entry arrives sent, then the process ends',
      before: runTurnOne,
      after: (_, events) => {
        events.entry(reviewEntry('sent'));
        events.ended({ code: 0, error: null });
      },
      queues: false,
      turn: null,
    },
    {
      given: 'the turn takes it in, then goes idle',
      before: runTurnOne,
      after: (_, events) => {
        events.entry(reviewEntry('received'));
        events.activity('idle');
      },
      queues: false,
      turn: 1,
      finished: [1],
    },
    {
      given: 'an idle row: the write starts the next turn',
      before: endTurnOne,
      after: (_, events) => {
        events.activity('working');
        events.entry(reviewEntry('received'));
      },
      queues: false,
      turn: 2,
    },
    {
      given: 'a compaction runs: it queues and goes out in that turn',
      before: compactTurnOne,
      after: (_, events) => {
        events.agentEvent(compactionEndedEvent('done', 'harness'));
        events.activity('idle');
        events.entry(reviewEntry('received'));
      },
      queues: true,
      turn: 1,
    },
    {
      given: 'its entry has no delivery while the row is idle',
      before: endTurnOne,
      after: (_, events) => {
        events.entry(reviewEntry(null));
        events.activity('working');
      },
      queues: false,
      turn: 2,
    },
    {
      given: 'the agent drops it',
      before: runTurnOne,
      after: (_, events) => events.messageDropped('user-1', REVIEW),
      queues: false,
      turn: null,
    },
    {
      given: 'the process ends first',
      before: runTurnOne,
      after: (_, events) => events.ended({ code: 0, error: null }),
      queues: false,
      turn: null,
    },
    {
      given: 'the agent drops its idle write',
      before: endTurnOne,
      after: (_, events) => events.messageDropped('user-1', REVIEW),
      queues: false,
      turn: null,
    },
    {
      given: 'the process ends before its idle write is taken in',
      before: endTurnOne,
      after: (_, events) => events.ended({ code: 0, error: null }),
      queues: false,
      turn: null,
    },
    {
      given: 'the process ends while it is queued',
      before: compactTurnOne,
      after: (_, events) => events.ended({ code: 0, error: null }),
      queues: true,
      turn: null,
    },
    {
      given: 'a clear before its idle write is taken in',
      before: endTurnOne,
      after: (test) => test.chat.clear(ROW_ID),
      queues: false,
      turn: null,
    },
    {
      given: 'a clear while it is queued',
      before: compactTurnOne,
      after: (test) => test.chat.clear(ROW_ID),
      queues: true,
      turn: null,
    },
    {
      given: 'an interrupt takes its queued row out, back to its caller alone',
      before: compactTurnOne,
      after: (test) => test.chat.interrupt(ROW_ID),
      queues: true,
      turn: null,
    },
    {
      given: 'its queued row is removed by the user',
      before: compactTurnOne,
      after: (test) => test.chat.pullBack(ROW_ID, 'queued-1'),
      queues: true,
      turn: null,
      boxed: true,
    },
    {
      given: 'the row closes while it is queued',
      before: compactTurnOne,
      after: (test) => test.chat.closed(ROW_ID, 'user'),
      queues: true,
      turn: null,
    },
    {
      given: 'the process ends while it waits for the next turn',
      before: endTurnOne,
      after: (_, events) => {
        events.entry(reviewEntry(null));
        events.ended({ code: 0, error: null });
      },
      queues: false,
      turn: null,
    },
    {
      given: 'the write throws',
      before: (test, events) => {
        events.activity('working');
        test.refuseWrites(true);
      },
      after: () => undefined,
      queues: false,
      turn: null,
    },
    {
      given: 'an unknown session',
      before: () => undefined,
      after: () => undefined,
      sessionId: 'row-9',
      queues: false,
      turn: null,
    },
    {
      given: 'the agent queues it, then its entry arrives as not received',
      before: runTurnOne,
      after: (_, events) => {
        events.messageQueued('user-1');
        events.entry(reviewEntry('notReceived'));
      },
      queues: false,
      turn: null,
    },
    {
      given: 'a let-go a replay can undo while it is queued',
      before: compactTurnOne,
      after: (test) => test.leave(FAKE_HARNESS_ID),
      queues: true,
      turn: 'waiting',
      kept: true,
    },
    {
      given: 'a let-go a replay can undo while it waits for the next turn',
      before: endTurnOne,
      after: (test, events) => {
        events.entry(reviewEntry(null));
        test.leave(FAKE_HARNESS_ID);
      },
      queues: false,
      turn: 'waiting',
    },
  ])(
    'sendForReview_ResolvesWithTheTurnThatTookItIn: $given',
    async ({
      before,
      after,
      sessionId = ROW_ID,
      queues,
      turn,
      finished,
      boxed,
      kept,
    }) => {
      const test = await startedSilent();
      const [process] = test.processes;
      before(test, process.events);

      const taken = test.chat.sendForReview(sessionId, REVIEW);
      await flush();
      const { queued } = test.chat.sessions()[0];
      const isQueued = queued.some(
        (row) => row.text === 'review' && row.sentEntryId === null,
      );
      after(test, process.events);
      const row = test.chat
        .sessions()
        .find((session) => session.sessionId === ROW_ID);
      const reviewTexts = (held: readonly { text: string }[] = []) =>
        held.map(({ text }) => text).filter((text) => text === 'review');

      expect(isQueued).toBe(queues);
      expect(
        await Promise.race([taken, flush().then(() => 'waiting' as const)]),
      ).toBe(turn);
      expect(reviewTexts(row?.returned)).toEqual(
        boxed === true ? ['review'] : [],
      );
      expect(reviewTexts(row?.queued)).toEqual(kept === true ? ['review'] : []);
      expect(
        test.logged.filter(
          (line) => line === `review message to ${sessionId} not taken in`,
        ),
      ).toHaveLength(turn === null ? 1 : 0);
      if (finished !== undefined) {
        expect(
          emittedOf(test, 'turnFinished').map((event) => event.turn),
        ).toEqual(finished);
      }
    },
  );

  it('sendIntoTurn_WriteThrows_QueuesNothingAndResolvesFalse', async () => {
    const test = await startedRefusing();
    test.activity('working');

    const queued = await test.chat.sendIntoTurn(ROW_ID, {
      text: REFUSED_TEXT,
      images: [],
    });

    expect(queued).toBe(false);
    expect(test.chat.sessions()[0].queued).toEqual([]);
  });

  it('sendNow_PlainWriteNotTakenIn_WritesWithoutNow', async () => {
    const test = await started();
    queueTwo(test);
    test.process.events.agentEvent(compactionStartedEvent('harness'));
    test.chat.sendNow(ROW_ID, 'queued-1');
    test.process.events.agentEvent(compactionEndedEvent('done', 'harness'));

    test.chat.sendNow(ROW_ID, 'queued-2');

    expect(writtenWithNow(test)).toEqual([
      ['first', false],
      ['second', false],
    ]);
  });

  it('compaction_EndWithNoStart_SendsNoMessage', async () => {
    const test = await started();

    test.process.events.agentEvent(compactionEndedEvent('done'));

    expect(test.sent('compaction')).toEqual([]);
  });

  it('compaction_Replayed_EndDrainsOnlyAtTheAttachSettling', async () => {
    const test = setUp();
    test.harness.scriptAttach('p1', {
      outcome: 'process',
      replay(events) {
        events.agentEvent(compactionStartedEvent('harness'));
        events.agentEvent(compactionEndedEvent('done', 'harness'));
      },
    });

    restoreOne(test, hostedRecord({ queued: [PENDING] }), [hostedP1()]);
    await flush();

    expect(attachedOf(test)[0].calls).toEqual([sendCall(PENDING)]);
    expect(test.logged).not.toContainEqual(expect.stringContaining('not sent'));
  });

  it('compaction_ReplayLeavesOneRunning_QueueWaitsForItsLiveEnd', async () => {
    const test = setUp();
    test.harness.scriptAttach('p1', {
      outcome: 'process',
      replay(events) {
        events.agentEvent(compactionStartedEvent('harness'));
      },
    });
    test.chat.addCompactionDeadline(() => DEADLINE_MS);

    restoreOne(test, hostedRecord({ queued: [PENDING] }), [hostedP1()]);
    await flush();

    expect(
      [...test.retryTimers.armed.values()].filter(
        (timer) => timer.ms === DEADLINE_MS,
      ),
    ).toHaveLength(1);
    const attached = attachedOf(test)[0];
    expect(attached.calls).toEqual([]);
    attached.events.agentEvent(compactionEndedEvent('done', 'harness'));
    expect(attached.calls).toEqual([sendCall(PENDING)]);
  });

  it.each<{
    given: string;
    end(test: Awaited<ReturnType<typeof started>>): void;
  }>([
    {
      given: 'the process ends',
      end: (test) => test.process.events.ended({ code: 0, error: null }),
    },
    {
      given: 'a clear',
      end: (test) => test.chat.clear(ROW_ID),
    },
  ])('a hold returns its rows and clears ($given)', async ({ end }) => {
    const test = await startedAndHeld();
    await test.chat.send(ROW_ID, LATER);

    end(test);

    expect(test.sentReturned()).toEqual([
      { sessionId: ROW_ID, messages: [IDLE_SEND, LATER] },
    ]);
    expect(test.chat.sessions()[0].compaction).toBeNull();
    expect(test.sent('compaction').at(-1)?.compaction).toBeNull();
  });

  it.each<{
    given: string;
    arrange(): ReturnType<typeof started>;
    running: SessionCompaction['trigger'] | undefined;
    end(test: Awaited<ReturnType<typeof started>>): void;
    ends: { trigger: CompactionTrigger; outcome: string }[];
  }>([
    {
      given: 'a clear, whose old process reports its end too late',
      arrange: () => startedAndHeld(),
      running: 'app',
      end: (test) => test.chat.clear(ROW_ID),
      ends: [{ trigger: 'app', outcome: 'interrupted' }],
    },
    {
      given: 'a clear with no compaction running',
      arrange: () => started(),
      running: undefined,
      end: (test) => test.chat.clear(ROW_ID),
      ends: [],
    },
    {
      given: 'a clear while a restart note shows in the slot',
      arrange: async () => {
        const test = await startedAndSent();
        test.chat.addSendGate(() => ({
          action: 'wait',
          run: async () => {
            await test.chat.writeNote(ROW_ID, {
              prompt: 'write the note',
              save: () => Promise.resolve(true),
            });
            return new Promise<WaitOutcome>(() => undefined);
          },
        }));
        await test.chat.send(ROW_ID, LATER);
        await flushRestart();
        return test;
      },
      running: 'note',
      end: (test) => test.chat.clear(ROW_ID),
      ends: [],
    },
    {
      given: 'an exit the harness ended it before',
      arrange: () => startedAndHeld(),
      running: 'app',
      end: (test) => {
        const { events } = test.process;
        events.agentEvent(compactionEndedEvent('failed'));
        events.agentEvent({ type: 'sessionEnded', at: 3000 });
        events.ended({ code: 0, error: null });
      },
      ends: [{ trigger: 'app', outcome: 'failed' }],
    },
  ])(
    'compaction_ProcessLetGo_AgentEventCarriesOneEnd: $given',
    async ({ arrange, running, end, ends }) => {
      const test = await arrange();
      expect(test.chat.sessions()[0].compaction?.trigger).toBe(running);

      end(test);
      await flush();

      expect(test.chat.sessions()[0].compaction).toBeNull();
      expect(
        compactionEndsEmitted(test.emitted).map(({ event }) => ({
          trigger: event.trigger,
          outcome: event.outcome,
        })),
      ).toEqual(ends);
    },
  );

  it('compaction_Clear_EmittedEndCarriesTheOldHostAndNoSizes', async () => {
    const test = await startedAndHeld({ clockNow: 2000 });

    await test.chat.clear(ROW_ID);

    expect(compactionEndsEmitted(test.emitted)).toEqual([
      {
        sessionId: ROW_ID,
        profileDir: '~/.claude-personal',
        hostSessionId: 'fake-session-1',
        replayed: false,
        event: {
          type: 'compactionEnded',
          at: 2000,
          trigger: 'app',
          outcome: 'interrupted',
          beforeTokens: null,
          durationMs: null,
        },
      },
    ]);
  });

  it('compaction_FailedAttach_AgentEventCarriesItsEnd', async () => {
    const fake = createFakeAgentHarness(
      { now: () => 1000 },
      createMemoryFiles(),
      FAKE_MICROTASK_TIMERS,
    );
    const test = setUp({
      harnesses: [
        {
          ...fake,
          attach: (_request, events) => {
            events.agentEvent(compactionStartedEvent('harness'));
            return Promise.resolve(null);
          },
        },
      ],
    });

    restoreOne(test, hostedRecord(), [hostedP1()]);
    await flush();

    expect(test.chat.sessions()[0].compaction).toBeNull();
    expect(
      compactionEndsEmitted(test.emitted).map(({ event, replayed }) => [
        event.trigger,
        event.outcome,
        replayed,
      ]),
    ).toEqual([['harness', 'interrupted', false]]);
  });

  it.each<{
    given: string;
    skip(test: Awaited<ReturnType<typeof started>>): void;
  }>([
    {
      given: 'interrupt',
      skip: (test) => test.chat.interrupt(ROW_ID),
    },
    {
      given: 'sendNow on the held row',
      skip: (test) => test.chat.sendNow(ROW_ID, 'queued-1'),
    },
    {
      given: 'sendAllNow with no message',
      skip: (test) => void test.chat.sendAllNow(ROW_ID, null),
    },
  ])('hold_Skip_KeepsRowsAndWritesInOrder: $given', async ({ skip }) => {
    const test = await startedAndHeld();
    await test.chat.send(ROW_ID, LATER);

    skip(test);

    expect(test.process.calls).toEqual([
      { method: 'compact' },
      { method: 'interrupt' },
    ]);
    expect(test.sentReturned()).toEqual([]);
    expect(
      test.chat.sessions()[0].queued.map((row) => row.sentEntryId),
    ).toEqual([null, null]);
    expect(test.logged).toContain('skipping the compaction in row-1');

    await flush();

    expect(test.process.calls).toEqual([
      { method: 'compact' },
      { method: 'interrupt' },
      sendCall(IDLE_SEND),
      sendCall(LATER),
    ]);
  });

  it.each<{
    given: string;
    skip(test: Awaited<ReturnType<typeof started>>): void;
  }>([
    {
      given: 'interrupt on a hold',
      skip: (test) => test.chat.interrupt(ROW_ID),
    },
    {
      given: 'sendNow on the held row',
      skip: (test) => test.chat.sendNow(ROW_ID, 'queued-1'),
    },
    {
      given: 'sendAllNow on a hold',
      skip: (test) => void test.chat.sendAllNow(ROW_ID, null),
    },
  ])('hold_SkipBeforeDeadline_LeavesNoneArmed: $given', async ({ skip }) => {
    const test = await started();
    test.harness.holdCompactions();
    test.chat.addSendGate(answerA);
    test.chat.addCompactionDeadline(() => DEADLINE_MS);
    await test.chat.send(ROW_ID, IDLE_SEND);
    await flush();

    skip(test);

    expect(
      [...test.retryTimers.armed.values()].filter(
        (timer) => timer.ms === DEADLINE_MS,
      ),
    ).toEqual([]);
  });

  it('interrupt_TurnCompactingBeforeDeadline_LeavesNoneArmed', async () => {
    const test = await started();
    test.chat.addCompactionDeadline(() => DEADLINE_MS);
    await test.chat.send(ROW_ID, { text: FAKE_HOLD_TEXT, images: [] });
    await flush();
    test.process.events.agentEvent(compactionStartedEvent('harness'));

    test.chat.interrupt(ROW_ID);

    expect(
      [...test.retryTimers.armed.values()].filter(
        (timer) => timer.ms === DEADLINE_MS,
      ),
    ).toEqual([]);
  });

  it('hold_DeadlinePasses_InterruptsAndWritesTheQueueInOrder', async () => {
    const test = await started();
    test.harness.holdCompactions();
    test.chat.addSendGate(answerA);
    test.chat.addCompactionDeadline(() => DEADLINE_MS);
    await test.chat.send(ROW_ID, IDLE_SEND);
    await flush();
    await test.chat.send(ROW_ID, LATER);

    test.retryTimers.runAfter(DEADLINE_MS);
    await flush();

    expect(test.logged).toContain(
      `compaction in row-1 passed its ${DEADLINE_MS} ms deadline: interrupting it`,
    );
    expect(test.process.calls).toEqual([
      { method: 'compact' },
      { method: 'interrupt', keepsBackgroundTasks: true },
      sendCall(IDLE_SEND),
      sendCall(LATER),
    ]);
  });

  it('hold_CompactionEndsBeforeDeadline_ClearsTheTimer', async () => {
    const test = await started();
    test.harness.holdCompactions();
    test.chat.addSendGate(answerA);
    test.chat.addCompactionDeadline(() => DEADLINE_MS);
    await test.chat.send(ROW_ID, IDLE_SEND);
    await flush();
    const armedDeadlines = () =>
      [...test.retryTimers.armed.values()].filter(
        (timer) => timer.ms === DEADLINE_MS,
      );
    expect(armedDeadlines()).toHaveLength(1);

    test.harness.releaseCompactions();
    await flush();

    expect(armedDeadlines()).toEqual([]);
    expect(test.process.calls).toEqual([
      { method: 'compact' },
      sendCall(IDLE_SEND),
    ]);
  });

  it('restart_CompactionPassesDeadline_EndsTheRestartAndWritesTheQueue', async () => {
    const test = setUp();
    test.chat.addCompactionDeadline(() => DEADLINE_MS);
    await startWithSend(test);
    test.harness.holdCompactions();
    await test.chat.restart(ROW_ID);
    await flushRestart();
    await test.chat.send(ROW_ID, LATER);

    test.retryTimers.runAfter(DEADLINE_MS);
    await flushRestart();

    expect(test.harness.processes[1].calls).toEqual([
      { method: 'compact' },
      { method: 'interrupt', keepsBackgroundTasks: true },
      sendCall(LATER),
    ]);
    expect(noticesOf(test)).toContainEqual({
      kind: 'notice',
      tone: 'info',
      text: 'Session restarted. The compaction failed (interrupted); rules already current',
    });
  });

  it.each<{
    trigger: CompactionTrigger;
    deadlineMs: number | null;
    armed: number;
    activity: ProcessActivity;
    calls: string[];
  }>([
    {
      trigger: 'harness',
      deadlineMs: DEADLINE_MS,
      armed: 1,
      activity: 'idle',
      calls: ['send', 'interrupt', 'send'],
    },
    {
      trigger: 'manual',
      deadlineMs: DEADLINE_MS,
      armed: 1,
      activity: 'idle',
      calls: ['send', 'interrupt', 'send'],
    },
    {
      trigger: 'manual',
      deadlineMs: null,
      armed: 0,
      activity: 'working',
      calls: ['send', 'send'],
    },
  ])(
    'compactionStarted_MidTurn_Deadline: $trigger, $deadlineMs ms',
    async ({ trigger, deadlineMs, armed, activity, calls }) => {
      const test = await started();
      test.chat.addCompactionDeadline(() => deadlineMs);
      await test.chat.send(ROW_ID, { text: FAKE_HOLD_TEXT, images: [] });
      await flush();
      test.process.events.agentEvent(compactionStartedEvent(trigger));
      await test.chat.send(ROW_ID, LATER);
      const deadlines = [...test.retryTimers.armed.values()].filter(
        (timer) => timer.ms === DEADLINE_MS,
      );
      expect(deadlines).toHaveLength(armed);

      for (const deadline of deadlines) {
        deadline.run();
      }
      await flush();
      expect(test.chat.sessions()[0].activity).toBe(activity);
      test.process.events.agentEvent(
        compactionEndedEvent('interrupted', trigger),
      );
      test.activity('idle');
      await flush();

      expect(test.process.calls.map((call) => call.method)).toEqual(calls);
      expect(test.process.calls.at(-1)).toEqual(sendCall(LATER));
      expect(test.chat.sessions()[0].queued).toEqual([]);
    },
  );

  it.each<{
    given: string;
    register(chat: ChatSessions): void;
    armed: number[];
    logged: string | null;
  }>([
    { given: 'no reader', register: () => undefined, armed: [], logged: null },
    {
      given: 'a removed reader',
      register: (chat) => {
        const handle = chat.addCompactionDeadline(() => DEADLINE_MS);
        handle.dispose();
        handle.dispose();
      },
      armed: [],
      logged: null,
    },
    {
      given: 'two readers',
      register: (chat) => {
        chat.addCompactionDeadline(() => 111_000);
        chat.addCompactionDeadline(() => 222_000);
      },
      armed: [222_000],
      logged: null,
    },
    {
      given: 'a newest reader that throws over an older one',
      register: (chat) => {
        chat.addCompactionDeadline(() => DEADLINE_MS);
        chat.addCompactionDeadline(() => {
          throw new Error('boom');
        });
      },
      armed: [],
      logged: 'compaction deadline failed in row-1: boom',
    },
  ])(
    'compactionDeadline_CompactionStarts_AsksTheNewestReader: $given',
    async ({ register, armed, logged }) => {
      const test = await started();
      register(test.chat);
      const before = new Set(test.retryTimers.armed.keys());

      test.chat.compact(ROW_ID, 'a');

      expect(
        [...test.retryTimers.armed]
          .filter(([handle]) => !before.has(handle))
          .map(([, timer]) => timer.ms),
      ).toEqual(armed);
      if (logged !== null) {
        expect(test.logged).toContain(logged);
      }
    },
  );

  it('sendAllNow_HoldUp_QueuesTheBoxBehindAndSkips', async () => {
    const test = await startedAndHeld();

    const sending = test.chat.sendAllNow(ROW_ID, LATER);

    expect(test.process.calls).toEqual([
      { method: 'compact' },
      { method: 'interrupt' },
    ]);
    expect(
      test.chat
        .sessions()[0]
        .queued.map((row) => [row.text, row.sentEntryId, row.holdReason]),
    ).toEqual([
      [IDLE_SEND.text, null, 'a'],
      [LATER.text, null, null],
    ]);
    await sending;
  });

  it('sendNow_UnsentRowBehindTheHeldRow_WritesIt', async () => {
    const test = await startedAndHeld();
    await test.chat.send(ROW_ID, LATER);

    test.chat.sendNow(ROW_ID, 'queued-2');

    expect(test.process.calls).toEqual([
      { method: 'compact' },
      sendCall(LATER),
    ]);
    expect(test.chat.sessions()[0].queued[0].holdReason).toBe('a');
  });

  it('sendAllNow_CompactionUpNoHold_WritesAllAndAsksNoGate', async () => {
    const test = await started();
    let asked = 0;
    test.chat.addSendGate(() => {
      asked += 1;
      return null;
    });
    test.process.events.agentEvent(compactionStartedEvent('manual'));
    await test.chat.send(ROW_ID, IDLE_SEND);

    await test.chat.sendAllNow(ROW_ID, LATER);

    expect(asked).toBe(0);
    expect(test.process.calls).toEqual([sendCall(IDLE_SEND), sendCall(LATER)]);
  });

  it('pullBack_HeldRow_ReturnsItAndTheCompactionGoesOn', async () => {
    const test = await startedAndHeld();
    await test.chat.send(ROW_ID, LATER);

    test.chat.pullBack(ROW_ID, 'queued-1');

    expect(test.sentReturned()).toEqual([
      { sessionId: ROW_ID, messages: [IDLE_SEND] },
    ]);
    expect(test.process.calls).toEqual([{ method: 'compact' }]);
    expect(test.chat.sessions()[0].compaction).not.toBeNull();
    test.activity('idle');
    expect(test.process.calls).toEqual([{ method: 'compact' }]);

    test.process.events.agentEvent(compactionEndedEvent('done'));

    expect(test.process.calls.at(-1)).toEqual(sendCall(LATER));
  });

  it.each<{
    given: string;
    act(test: Awaited<ReturnType<typeof started>>): Promise<void>;
    marks: number;
  }>([
    {
      given: 'a pulled-back compaction, its stretch held no turn',
      act: async (test) => {
        test.chat.pullBack(ROW_ID, 'queued-1');
        test.harness.releaseCompactions();
        await flush();
      },
      marks: 0,
    },
    {
      given: 'an idle before the compaction ends, in the skip grace order',
      act: async (test) => {
        test.chat.interrupt(ROW_ID);
        test.activity('idle');
        expect(test.marked).toEqual([]);
        await flush();
      },
      marks: 1,
    },
    {
      given: 'the held row written at the end, its own turn',
      act: async (test) => {
        test.harness.releaseCompactions();
        await flush();
      },
      marks: 1,
    },
    {
      given: 'a later stretch after a pulled-back compaction',
      act: async (test) => {
        test.chat.pullBack(ROW_ID, 'queued-1');
        test.harness.releaseCompactions();
        await flush();
        test.activity('working');
        test.activity('idle');
      },
      marks: 1,
    },
    {
      given: 'a stretch of the fresh process after a clear',
      act: async (test) => {
        await test.chat.clear(ROW_ID);
        await flush();
        const fresh = test.harness.processes[1];
        fresh.events.activity('working');
        fresh.events.activity('idle');
      },
      marks: 1,
    },
  ])('hold_TurnFinishedMark: $given', async ({ act, marks }) => {
    const test = await startedAndHeld();
    test.setFocused(false);

    await act(test);

    expect(test.marked).toHaveLength(marks);
  });

  it('hold_IdleAfterARowBehindWasSentNow_NoMarkWhileTheHoldIsUp', async () => {
    const test = await startedAndHeld();
    test.setFocused(false);
    await test.chat.send(ROW_ID, LATER);
    test.chat.sendNow(ROW_ID, 'queued-2');

    test.activity('idle');

    expect(test.marked).toEqual([]);
  });

  it('hold_IdleWithNoCompaction_ClearsTheDeadline', async () => {
    const fake = createFakeAgentHarness(
      { now: () => 1000 },
      createMemoryFiles(),
      FAKE_MICROTASK_TIMERS,
    );
    const test = setUp({
      harnesses: [
        {
          ...fake,
          start: (request, events) => ({
            ...fake.start(request, events),
            compact: () => undefined,
          }),
        },
      ],
    });
    await test.chat.start({
      harness: FAKE_HARNESS_ID,
      projectDir: PROJECT_DIR,
      profile: 'personal',
      role: null,
    });
    await flush();
    const { calls, events } = fake.processes[0];
    test.chat.addSendGate(answerA);
    test.chat.addCompactionDeadline(() => DEADLINE_MS);
    await test.chat.send(ROW_ID, IDLE_SEND);
    events.activity('working');
    events.activity('idle');

    test.retryTimers.runAfter(DEADLINE_MS);

    expect(calls).toEqual([sendCall(IDLE_SEND)]);
    expect(
      [...test.retryTimers.armed.values()].filter(
        (timer) => timer.ms === DEADLINE_MS,
      ),
    ).toEqual([]);
  });

  it('hold_IdleWithNoCompaction_WritesTheRowAndALaterEndReleasesNothing', async () => {
    const fake = createFakeAgentHarness(
      { now: () => 1000 },
      createMemoryFiles(),
      FAKE_MICROTASK_TIMERS,
    );
    const test = setUp({
      harnesses: [
        {
          ...fake,
          start: (request, events) => ({
            ...fake.start(request, events),
            compact: () => undefined,
          }),
        },
      ],
    });
    await test.chat.start({
      harness: FAKE_HARNESS_ID,
      projectDir: PROJECT_DIR,
      profile: 'personal',
      role: null,
    });
    await flush();
    const { calls, events } = fake.processes[0];
    test.chat.addSendGate(answerA);
    await test.chat.send(ROW_ID, IDLE_SEND);

    events.activity('idle');
    expect(calls).toEqual([]);
    expect(test.chat.sessions()[0].queued).toHaveLength(1);

    events.activity('working');
    events.activity('idle');
    expect(calls).toEqual([sendCall(IDLE_SEND)]);
    expect(test.logged).toContain(
      'held message queued-1 released in row-1: idle with no compaction',
    );

    events.agentEvent(compactionEndedEvent('failed'));
    expect(calls).toEqual([sendCall(IDLE_SEND)]);
    expect(test.logged).not.toContainEqual(expect.stringContaining('(failed)'));
  });

  it.each<{
    given: string;
    register(chat: ChatSessions): void;
    tokens: number | null;
    logged: string | null;
  }>([
    {
      given: 'a reader of 150000',
      register: (chat) => chat.addIdleCompactThreshold(() => 150_000),
      tokens: 150_000,
      logged: null,
    },
    {
      given: 'no reader',
      register: () => undefined,
      tokens: null,
      logged: null,
    },
    {
      given: 'a removed reader',
      register: (chat) => {
        const handle = chat.addIdleCompactThreshold(() => 150_000);
        handle.dispose();
        handle.dispose();
      },
      tokens: null,
      logged: null,
    },
    {
      given: 'two readers',
      register: (chat) => {
        chat.addIdleCompactThreshold(() => 1);
        chat.addIdleCompactThreshold(() => 2);
      },
      tokens: 2,
      logged: null,
    },
    {
      given: 'a newest reader that throws over an older one',
      register: (chat) => {
        chat.addIdleCompactThreshold(() => 1);
        chat.addIdleCompactThreshold(() => {
          throw new Error('boom');
        });
      },
      tokens: null,
      logged: 'idle compaction threshold failed in row-1: boom',
    },
  ])(
    'idleCompactThreshold_ProcessStart_CarriesTheNewestReader: $given',
    async ({ register, tokens, logged }) => {
      const test = setUp();
      register(test.chat);

      await test.chat.start({
        harness: FAKE_HARNESS_ID,
        projectDir: PROJECT_DIR,
        profile: 'personal',
        role: null,
      });

      expect(test.harness.processes[0].request.idleCompactMinTokens).toBe(
        tokens,
      );
      if (logged !== null) {
        expect(test.logged).toContain(logged);
      }
    },
  );
});

const COMPACT_AFTER_WAIT: WaitOutcome = { action: 'compact', reason: 'c' };

async function startedAndWaiting({
  laterGate = () => null,
  message = IDLE_SEND,
}: { laterGate?: SendGate; message?: UserMessage } = {}) {
  const test = await started();
  test.harness.holdCompactions();
  const wait = gateThatWaits();
  test.chat.addSendGate(laterGate);
  const handle = test.chat.addSendGate(wait.gate, { first: true });
  await test.chat.send(ROW_ID, message);
  await flush();
  return { ...test, wait, handle };
}

type Waiting = Awaited<ReturnType<typeof startedAndWaiting>>;

function queuedWithReasons(test: Pick<Waiting, 'chat'>) {
  return test.chat
    .sessions()[0]
    .queued.map((row) => [row.text, row.holdReason]);
}

describe('createChatSessions send gate that waits', () => {
  it('wait_FirstGate_AskedBeforeEarlierOnes', async () => {
    const test = await started();
    const { gate } = gateThatWaits();
    const asked: string[] = [];
    test.chat.addSendGate(() => {
      asked.push('earlier');
      return null;
    });
    test.chat.addSendGate(
      () => {
        asked.push('first');
        return gate();
      },
      { first: true },
    );

    await test.chat.send(ROW_ID, IDLE_SEND);
    await flush();

    expect(asked).toEqual(['first']);
    expect(test.process.calls).toEqual([]);
    expect(queuedWithReasons(test)).toEqual([[IDLE_SEND.text, null]]);
  });

  it.each<{
    given: string;
    run(chat: ChatSessions): Promise<WaitOutcome>;
    laterGate: SendGate;
    refusesCompact?: true;
    calls: object[];
    queued: [string, string | null][];
  }>([
    {
      given: 'send',
      run: () => Promise.resolve({ action: 'send' }),
      laterGate: answerB,
      calls: [sendCall(IDLE_SEND)],
      queued: [],
    },
    {
      given: 'next with a later compact gate',
      run: () => Promise.resolve({ action: 'next' }),
      laterGate: answerB,
      calls: [{ method: 'compact' }],
      queued: [[IDLE_SEND.text, 'b']],
    },
    {
      given: 'next with a later gate that waits',
      run: () => Promise.resolve({ action: 'next' }),
      laterGate: () => ({
        action: 'wait',
        run: () => Promise.resolve(COMPACT_AFTER_WAIT),
      }),
      calls: [{ method: 'compact' }],
      queued: [[IDLE_SEND.text, 'c']],
    },
    {
      given: 'next with no later verdict',
      run: () => Promise.resolve({ action: 'next' }),
      laterGate: () => null,
      calls: [sendCall(IDLE_SEND)],
      queued: [],
    },
    {
      given: 'compact',
      run: () => Promise.resolve(COMPACT_AFTER_WAIT),
      laterGate: answerB,
      calls: [{ method: 'compact' }],
      queued: [[IDLE_SEND.text, 'c']],
    },
    {
      given: 'compact that does not start',
      run: () => Promise.resolve(COMPACT_AFTER_WAIT),
      laterGate: () => null,
      refusesCompact: true,
      calls: [sendCall(IDLE_SEND)],
      queued: [],
    },
    {
      given: 'taken with the row gone',
      run: (chat) => {
        chat.pullBack(ROW_ID, 'queued-1');
        return Promise.resolve({ action: 'taken' });
      },
      laterGate: answerB,
      calls: [],
      queued: [],
    },
  ])(
    'wait_Outcome_ActsOnTheMessage given $given',
    async ({ run, laterGate, refusesCompact, calls, queued }) => {
      const harness = compactRefusingHarness(() => refusesCompact === true);
      const test = await started({ harnesses: [harness] });
      harness.holdCompactions();
      test.chat.addSendGate(laterGate);
      test.chat.addSendGate(
        () => ({ action: 'wait', run: () => run(test.chat) }),
        { first: true },
      );

      await test.chat.send(ROW_ID, IDLE_SEND);
      await flushRestart();

      expect(harness.processes[0].calls).toEqual(calls);
      expect(queuedWithReasons(test)).toEqual(queued);
    },
  );

  it('wait_RunRejects_AsksTheLaterGate', async () => {
    const test = await startedAndWaiting({ laterGate: answerB });

    test.wait.reject(new Error('no script'));
    await flush();

    expect(test.process.calls).toEqual([{ method: 'compact' }]);
    expect(queuedWithReasons(test)).toEqual([[IDLE_SEND.text, 'b']]);
    expect(test.logged).toContainEqual(expect.stringContaining('no script'));
  });

  it('wait_LaterSends_QueueInOrder', async () => {
    const held: UserMessage = { text: FAKE_HOLD_TEXT, images: [] };
    const third: UserMessage = { text: 'third', images: [] };
    const test = await startedAndWaiting({ message: held });
    await test.chat.send(ROW_ID, LATER);
    await test.chat.send(ROW_ID, third);
    const callsInTheWait = [...test.process.calls];

    test.wait.resolve({ action: 'send' });
    await flush();

    expect(callsInTheWait).toEqual([]);
    expect(test.process.calls).toEqual([sendCall(held)]);
    test.activity('idle');
    expect(test.process.calls).toEqual([sendCall(held), sendCall(LATER)]);
    test.activity('idle');
    expect(test.process.calls).toEqual([
      sendCall(held),
      sendCall(LATER),
      sendCall(third),
    ]);
    expect(test.wait.asked()).toBe(1);
  });

  it('wait_AgentStartsATurn_CompactBecomesSend', async () => {
    const test = await startedAndWaiting();
    test.activity('working');

    test.wait.resolve(COMPACT_AFTER_WAIT);
    await flush();

    expect(test.process.calls).toEqual([]);
    expect(queuedWithReasons(test)).toEqual([[IDLE_SEND.text, null]]);
    test.activity('idle');
    expect(test.process.calls).toEqual([sendCall(IDLE_SEND)]);
  });

  it('wait_IdleArrives_WritesNothing', async () => {
    const test = await startedAndWaiting();

    test.activity('working');
    test.activity('idle');
    await flush();

    expect(test.process.calls).toEqual([]);
    expect(queuedWithReasons(test)).toEqual([[IDLE_SEND.text, null]]);
  });

  it.each<{
    given: string;
    act(test: Waiting): void;
    written: UserMessage[];
  }>([
    {
      given: 'interrupt',
      act: (test) => test.chat.interrupt(ROW_ID),
      written: [IDLE_SEND, LATER],
    },
    {
      given: 'sendNow on the waiting row',
      act: (test) => test.chat.sendNow(ROW_ID, 'queued-1'),
      written: [IDLE_SEND, LATER],
    },
    {
      given: 'sendNow on a later row',
      act: (test) => test.chat.sendNow(ROW_ID, 'queued-2'),
      written: [IDLE_SEND, LATER],
    },
    {
      given: 'sendAllNow with a message',
      act: (test) => void test.chat.sendAllNow(ROW_ID, PENDING),
      written: [IDLE_SEND, LATER, PENDING],
    },
  ])('wait_UserActs_SkipsIt given $given', async ({ act, written }) => {
    const test = await startedAndWaiting();
    await test.chat.send(ROW_ID, LATER);

    act(test);
    await flush();
    test.wait.resolve(COMPACT_AFTER_WAIT);
    await flushRestart();

    expect(test.process.calls).toEqual(written.map(sendCall));
    expect(test.sentReturned()).toEqual([]);
  });

  it('wait_PulledBack_ReturnsToTheBoxOnce', async () => {
    const test = await startedAndWaiting();
    await test.chat.send(ROW_ID, LATER);

    test.chat.pullBack(ROW_ID, 'queued-1');
    test.wait.resolve(COMPACT_AFTER_WAIT);
    await flushRestart();

    expect(test.sentReturned()).toEqual([
      { sessionId: ROW_ID, messages: [IDLE_SEND] },
    ]);
    expect(test.process.calls).toEqual([sendCall(LATER)]);
  });

  it.each<{
    given: string;
    act(test: Waiting): Promise<void>;
    written: string[];
  }>([
    {
      given: 'the process ending',
      act: async (test) => {
        test.process.events.ended({ code: 0, error: null });
        await test.chat.send(ROW_ID, LATER);
      },
      written: [LATER.text],
    },
    {
      given: '/clear',
      act: async (test) => {
        await test.chat.clear(ROW_ID);
        await test.chat.send(ROW_ID, LATER);
      },
      written: [LATER.text],
    },
    {
      given: 'a close',
      act: async (test) => test.chat.closed(ROW_ID, 'user'),
      written: [],
    },
    {
      given: 'detachAll',
      act: (test) => test.chat.detachAll(),
      written: [],
    },
  ])(
    'wait_RowGoes_LateOutcomeDoesNothing given $given',
    async ({ act, written }) => {
      const test = await startedAndWaiting();
      test.handle.dispose();

      await act(test);
      await flushRestart();
      test.wait.resolve(COMPACT_AFTER_WAIT);
      await flushRestart();

      expect(
        test.harness.processes.flatMap((process) => sentTexts(process)),
      ).toEqual(written);
      expect(
        test.harness.processes.flatMap((process) => process.calls),
      ).not.toContainEqual({ method: 'compact' });
    },
  );

  it('wait_Compact_Refused', async () => {
    const test = await startedAndWaiting();

    expect(test.chat.compact(ROW_ID, 'idle')).toBe(false);
    expect(test.process.calls).toEqual([]);
  });

  it('wait_ReviewedMail_ResolvesWithItsTurn', async () => {
    const test = await started();
    const { gate, resolve } = gateThatWaits();
    test.chat.addSendGate(gate, { first: true });
    const turn = test.chat.sendForReview(ROW_ID, {
      text: MAIL_FROM_PLANNER,
      images: [],
      mail: [
        {
          id: 3,
          from: 'Planner',
          kind: 'note',
          subject: 'run the tests',
          copy: false,
          event: false,
        },
      ],
    });
    const inTheWait = await Promise.race([
      turn,
      flush().then(() => 'waiting' as const),
    ]);

    resolve({ action: 'send' });

    expect(inTheWait).toBe('waiting');
    expect(await turn).toBe(1);
  });

  it('wait_RestingRow_AsksOnceItsProcessRuns', async () => {
    const test = setUp();
    const { gate, resolve, asked } = gateThatWaits();
    test.chat.addSendGate(gate, { first: true });
    restoreOne(test, record('host-a', { sent: true }), []);

    await Promise.all([
      test.chat.send(ROW_ID, IDLE_SEND),
      test.chat.send(ROW_ID, LATER),
    ]);
    await flush();
    const [process] = test.harness.processes;
    const callsInTheWait = [...process.calls];
    resolve({ action: 'send' });
    await flushRestart();

    expect(callsInTheWait).toEqual([]);
    expect(asked()).toBe(1);
    expect(process.calls).toEqual([sendCall(IDLE_SEND), sendCall(LATER)]);
  });
});

function emittedOf<K extends Emitted['event']>(
  test: ReturnType<typeof setUp>,
  event: K,
) {
  return test.emitted.flatMap((emitted) =>
    emitted.event === event ? [emitted.data as ChatMainEvents[K]] : [],
  );
}

type Silent = Awaited<ReturnType<typeof startedSilent>>;

// A reader owing `text` to every row until the agent takes in a write it led,
// and again once that write comes back, counting each call.
function owedText(text: string) {
  const counts = { asked: 0, delivered: 0, returned: 0 };
  let isOwed = true;
  const read = (): SendPrefix | null => {
    counts.asked += 1;
    if (!isOwed) {
      return null;
    }
    return {
      text,
      delivered: () => {
        counts.delivered += 1;
        isOwed = false;
      },
      returned: () => {
        counts.returned += 1;
        isOwed = true;
      },
    };
  };
  return { read, counts };
}

// Registers an `owedText` reader of `text` on the row under test.
type Owe = (text: string) => void;

describe('createChatSessions send prefix', () => {
  const IMAGES_ONLY: UserMessage = {
    text: '',
    images: [{ mediaType: 'image/png', data: 'iVBORw0K' }],
  };

  it.each([
    {
      given: 'an idle send',
      act: async (test: Silent, owe: Owe) => {
        owe('NOTE');
        await test.chat.send(ROW_ID, { text: 'hi', images: [] });
      },
      written: [{ text: 'NOTE\n\nhi', images: [] }],
      asked: 1,
    },
    {
      given: 'a queued message written at idle',
      act: async (test: Silent, owe: Owe) => {
        test.processes[0].events.activity('working');
        owe('NOTE');
        await test.chat.send(ROW_ID, { text: 'q', images: [] });
        test.processes[0].events.activity('idle');
      },
      written: [{ text: 'NOTE\n\nq', images: [] }],
      asked: 1,
    },
    {
      given: 'a held row released after its compaction',
      act: async (test: Silent, owe: Owe) => {
        test.chat.addSendGate(answerA);
        owe('NOTE');
        await test.chat.send(ROW_ID, { text: 'held', images: [] });
        await flush();
      },
      written: [{ text: 'NOTE\n\nheld', images: [] }],
      asked: 1,
    },
    {
      given: 'two readers',
      act: async (test: Silent, owe: Owe) => {
        owe('A');
        owe('B');
        await test.chat.send(ROW_ID, { text: 'q', images: [] });
      },
      written: [{ text: 'A\n\nB\n\nq', images: [] }],
      asked: 2,
    },
    {
      given: 'an images-only message',
      act: async (test: Silent, owe: Owe) => {
        owe('NOTE');
        await test.chat.send(ROW_ID, IMAGES_ONLY);
      },
      written: [{ text: 'NOTE', images: IMAGES_ONLY.images }],
      asked: 1,
    },
    {
      given: 'slash text, then a message',
      act: async (test: Silent, owe: Owe) => {
        owe('NOTE');
        await test.chat.send(ROW_ID, { text: ' /compact', images: [] });
        await test.chat.send(ROW_ID, { text: 'hi', images: [] });
      },
      written: [
        { text: ' /compact', images: [] },
        { text: 'NOTE\n\nhi', images: [] },
      ],
      asked: 1,
    },
    {
      given: 'send now',
      act: async (test: Silent, owe: Owe) => {
        test.processes[0].events.activity('working');
        await test.chat.send(ROW_ID, { text: 'q', images: [] });
        owe('NOTE');
        test.chat.sendNow(ROW_ID, 'queued-1');
      },
      written: [{ text: 'q', images: [] }],
      asked: 0,
    },
    {
      given: 'sendIntoTurn',
      act: async (test: Silent, owe: Owe) => {
        test.processes[0].events.activity('working');
        owe('NOTE');
        void test.chat.sendIntoTurn(ROW_ID, { text: 'approved', images: [] });
        await flush();
      },
      written: [{ text: 'approved', images: [] }],
      asked: 0,
    },
    {
      given: "a launch's first message",
      act: async (test: Silent, owe: Owe) => {
        owe('NOTE');
        await test.chat.launch({
          projectDir: PROJECT_DIR,
          profile: 'personal',
          message: { text: 'go', images: [] },
        });
        await flush();
      },
      written: [{ text: 'go', images: [] }],
      asked: 0,
    },
  ])('sendPrefix_TurnStartingWrites_LeadTheMessage: $given', async (row) => {
    const test = await startedSilent();
    const counts: ReturnType<typeof owedText>['counts'][] = [];
    const owe = (text: string) => {
      const reader = owedText(text);
      test.chat.addSendPrefix(reader.read);
      counts.push(reader.counts);
    };

    await row.act(test, owe);

    expect({
      written: test.written,
      asked: counts.reduce((sum, each) => sum + each.asked, 0),
    }).toEqual({
      written: row.written,
      asked: row.asked,
    });
  });

  // Breaks if a write that throws keeps its prefix, so the text is lost, or
  // tells it `delivered`.
  it('sendPrefix_WriteThrows_ReturnedThenLeadsTheNextWrite', async () => {
    const test = await startedSilent();
    const note = owedText('NOTE');
    test.chat.addSendPrefix(note.read);
    test.refuseWrites(true);

    await expect(
      test.chat.send(ROW_ID, { text: 'hi', images: [] }),
    ).rejects.toThrow('write refused');
    const atTheThrow = { ...note.counts };
    test.refuseWrites(false);
    await test.chat.send(ROW_ID, { text: 'again', images: [] });
    test.processes[0].events.activity('working');
    test.processes[0].events.entry(
      userEntry('user-1', 'NOTE\n\nagain', 'received'),
    );

    expect({
      atTheThrow,
      written: test.written,
      counts: note.counts,
    }).toEqual({
      atTheThrow: { asked: 1, delivered: 0, returned: 1 },
      written: [{ text: 'NOTE\n\nagain', images: [] }],
      counts: { asked: 2, delivered: 1, returned: 1 },
    });
  });

  it.each([
    {
      path: 'the harness drops it',
      act: (test: Silent) =>
        test.processes[0].events.messageDropped('user-1', {
          text: 'NOTE\n\nhi',
          images: [],
        }),
    },
    {
      path: 'the process exits before its entry arrives',
      act: (test: Silent) =>
        test.processes[0].events.ended({ code: 0, error: null }),
    },
    {
      path: 'a clear before its entry arrives',
      act: (test: Silent) => test.chat.clear(ROW_ID),
    },
  ])(
    'sendPrefix_Returned_UnprefixedInTheBoxAndOwedAgain: $path',
    async (row) => {
      const test = await startedSilent();
      const note = owedText('NOTE');
      test.chat.addSendPrefix(note.read);
      await test.chat.send(ROW_ID, { text: 'hi', images: [] });

      row.act(test);
      await flush();

      expect({
        box: test.chat.sessions()[0].returned.map(({ text }) => text),
        delivered: note.counts.delivered,
        returned: note.counts.returned,
      }).toEqual({ box: ['hi'], delivered: 0, returned: 1 });
    },
  );

  it('sendPrefix_Title_FromTheUnprefixedText', async () => {
    const test = await startedSilent();
    test.chat.addSendPrefix(owedText('NOTE').read);

    await test.chat.send(ROW_ID, { text: 'hi', images: [] });
    test.processes[0].events.entry(
      userEntry('user-1', 'NOTE\n\nhi', 'received'),
    );

    expect(test.titleCalls).toEqual([[ROW_ID, 'firstMessage', 'hi']]);
  });

  it.each([
    {
      given: "the agent's own turn, its write queued",
      act: (test: Silent) => {
        test.processes[0].events.activity('working');
        test.processes[0].events.messageQueued('user-1');
      },
      written: ['NOTE'],
      asked: 1,
      delivered: 0,
    },
    {
      given: "the agent's own turn, its write taken in",
      act: (test: Silent) => {
        test.processes[0].events.activity('working');
        test.processes[0].events.messageQueued('user-1');
        test.processes[0].events.entry(userEntry('user-1', 'NOTE', 'received'));
      },
      written: ['NOTE'],
      asked: 1,
      delivered: 1,
    },
    {
      given: "the agent's own turn, its write dropped",
      act: (test: Silent) => {
        test.processes[0].events.activity('working');
        test.processes[0].events.messageDropped('user-1', {
          text: 'NOTE',
          images: [],
        });
      },
      written: ['NOTE'],
      asked: 1,
      delivered: 0,
    },
    {
      given: "the agent's own turn ending while its write is unsettled",
      act: async (test: Silent) => {
        test.processes[0].events.activity('working');
        await test.chat.send(ROW_ID, { text: 'q', images: [] });
        test.processes[0].events.activity('idle');
      },
      written: ['NOTE', 'q'],
      asked: 1,
      delivered: 0,
    },
    {
      given: 'an app compaction',
      act: async (test: Silent) => {
        test.chat.compact(ROW_ID, 'tidy');
        await flush();
      },
      written: [],
      asked: 0,
      delivered: 0,
    },
    {
      given: 'a turn started by a write',
      act: async (test: Silent) => {
        await test.chat.send(ROW_ID, { text: 'hi', images: [] });
        test.processes[0].events.activity('working');
        test.processes[0].events.entry(
          userEntry('user-1', 'NOTE\n\nhi', 'received'),
        );
      },
      written: ['NOTE\n\nhi'],
      asked: 1,
      delivered: 1,
    },
  ])('sendPrefix_TurnWithNoWrite: $given', async (row) => {
    const test = await startedSilent();
    const note = owedText('NOTE');
    test.chat.addSendPrefix(note.read);

    await row.act(test);
    await flush();

    expect({
      written: test.written.map(({ text }) => text),
      asked: note.counts.asked,
      delivered: note.counts.delivered,
    }).toEqual({
      written: row.written,
      asked: row.asked,
      delivered: row.delivered,
    });
  });

  it('sendPrefix_ReaderThrows_LoggedAndOthersStillWrite', async () => {
    const test = await startedSilent();
    test.chat.addSendPrefix(() => {
      throw new Error('state gone');
    });
    test.chat.addSendPrefix(owedText('NOTE').read);

    await test.chat.send(ROW_ID, { text: 'hi', images: [] });

    expect({
      written: test.written,
      failures: test.logged.filter((line) => line.startsWith('send prefix')),
    }).toEqual({
      written: [{ text: 'NOTE\n\nhi', images: [] }],
      failures: ['send prefix reader threw: state gone'],
    });
  });
});

describe('createChatSessions mail', () => {
  // The text the mailbox writes for message `id`: its envelope line and body.
  const mailText = (
    id: number,
    header: Partial<EnvelopeHeader> = {},
    body = `tests pass ${id}`,
  ) =>
    `${envelopeLine({
      id,
      kind: 'note',
      copy: false,
      app: false,
      from: 'Worker b',
      to: [],
      time: '14:02',
      forwarding: false,
      ...header,
    })}\n${body}`;
  const mailNote = (id: number): MailNote => ({
    id,
    from: 'Worker b',
    kind: 'note',
    subject: `tests pass ${id}`,
    copy: false,
    event: false,
  });
  const mailMessage = (id: number): UserMessage => ({
    text: mailText(id),
    images: [],
    mail: [mailNote(id)],
  });
  const carriedQuoteOf = (text: string) =>
    `[carry-over v1 row row-1]\n${text}\n[end of the carried text]\n\nfix it`;

  // A reader owing a mail prefix of message `id` to every row until it hears
  // `delivered`, pushing `prefix delivered <id> t<turn>` or
  // `prefix returned <id>`.
  const mailPrefix = (id: number, steps: string[] = []) => {
    let isOwed = true;
    return (): SendPrefix | null =>
      isOwed
        ? {
            text: mailText(id),
            mail: [mailNote(id)],
            delivered: (turn) => {
              steps.push(`prefix delivered ${id} t${turn}`);
              isOwed = false;
            },
            returned: () => {
              steps.push(`prefix returned ${id}`);
            },
          }
        : null;
  };

  // Sends mail message `id` by `sendForReview`, pushing `review t<turn>` or
  // `review null` when it settles.
  const reviewMail = (test: Silent, steps: string[], id: number) => {
    void test.chat.sendForReview(ROW_ID, mailMessage(id)).then((turn) => {
      steps.push(`review ${turn === null ? 'null' : `t${turn}`}`);
    });
  };

  // Takes in the process's write `user-<n>` in a running turn.
  const takeInWrite = (test: Silent, index: number) => {
    test.processes[0].events.activity('working');
    test.processes[0].events.entry(
      userEntry(`user-${index + 1}`, test.written[index].text, 'received'),
    );
  };

  // Restarts the row while its first write runs in a turn that is then refused,
  // whose end starts the restart before the write's entry says so.
  const restartOverARefusal = async (test: Silent) => {
    const { events } = test.processes[0];
    const { text } = test.written[0];
    events.activity('working');
    events.entry(userEntry('user-1', text, 'sent'));
    void test.chat.restart(ROW_ID);
    await flush();
    events.agentEvent({ type: 'turnEnded', at: 1000 });
    events.activity('idle');
    events.entry(userEntry('user-1', text, 'notReceived'));
    await flushRestart();
  };

  // Breaks if mail taken in reports no turn, reports it twice, names the wrong
  // turn, or a prefix hears `delivered` before its write is taken in.
  it.each<{
    route: string;
    act(test: Silent, steps: string[]): Promise<void>;
    expected: string[];
  }>([
    {
      route: 'a sendForReview call',
      act: async (test, steps) => {
        reviewMail(test, steps, 7);
        await flush();
        takeInWrite(test, 0);
      },
      expected: ['review t1'],
    },
    {
      route: 'a send prefix',
      act: async (test, steps) => {
        test.chat.addSendPrefix(mailPrefix(7, steps));
        await test.chat.send(ROW_ID, { text: 'hi', images: [] });
        steps.push('written');
        takeInWrite(test, 0);
      },
      expected: ['written', 'prefix delivered 7 t1'],
    },
    {
      route: 'a send prefix into a turn the agent began',
      act: async (test, steps) => {
        test.chat.addSendPrefix(mailPrefix(7, steps));
        test.processes[0].events.activity('working');
        await flush();
        test.processes[0].events.messageQueued('user-1');
        steps.push('queued');
        takeInWrite(test, 0);
      },
      expected: ['queued', 'prefix delivered 7 t1'],
    },
  ])('mail_TakenIn: $route', async (row) => {
    const test = await startedSilent();
    const steps: string[] = [];

    await row.act(test, steps);
    await flush();

    expect(steps).toEqual(row.expected);
  });

  // Breaks if mail that leaves chat untaken settles no review null, its prefix
  // hears nothing (the mailbox's lead batch hangs), or the mail lands in the
  // box or the queue.
  it.each<{
    route: string;
    act(test: Silent, steps: string[]): Promise<void>;
    expected: string[];
    box?: string[];
  }>([
    {
      route: 'an interrupt',
      act: async (test) => {
        test.processes[0].events.activity('working');
        await test.chat.send(ROW_ID, mailMessage(7));
        test.chat.interrupt(ROW_ID);
      },
      expected: [],
    },
    {
      route: 'the process ending',
      act: async (test, steps) => {
        reviewMail(test, steps, 7);
        await flush();
        test.processes[0].events.ended({ code: 0, error: null });
      },
      expected: ['review null'],
    },
    {
      route: 'a clear',
      act: async (test, steps) => {
        reviewMail(test, steps, 7);
        await flush();
        await test.chat.clear(ROW_ID);
      },
      expected: ['review null'],
    },
    {
      route: 'a drop',
      act: async (test) => {
        await test.chat.send(ROW_ID, mailMessage(7));
        test.processes[0].events.messageDropped('user-1', test.written[0]);
      },
      expected: [],
    },
    {
      route: 'a sendForReview call dropped',
      act: async (test, steps) => {
        reviewMail(test, steps, 7);
        await flush();
        test.processes[0].events.messageDropped('user-1', test.written[0]);
      },
      expected: ['review null'],
    },
    {
      route: 'a prefix whose message is dropped',
      act: async (test, steps) => {
        test.chat.addSendPrefix(mailPrefix(7, steps));
        await test.chat.send(ROW_ID, { text: 'hi', images: [] });
        test.processes[0].events.messageDropped('user-1', test.written[0]);
      },
      expected: ['prefix returned 7'],
      box: ['hi'],
    },
    {
      route: 'a prefix queued into a turn the agent began that is refused',
      act: async (test, steps) => {
        test.chat.addSendPrefix(mailPrefix(7, steps));
        test.processes[0].events.activity('working');
        test.processes[0].events.messageQueued('user-1');
        test.processes[0].events.entry(
          userEntry('user-1', test.written[0].text, 'notReceived'),
        );
      },
      expected: ['prefix returned 7'],
    },
    {
      route: 'a restart waiting on the refused turn of a sendForReview call',
      act: async (test, steps) => {
        reviewMail(test, steps, 7);
        await flush();
        await restartOverARefusal(test);
      },
      expected: ['review null'],
    },
    {
      route: 'a restart waiting on the refused turn a prefix was written into',
      act: async (test, steps) => {
        test.chat.addSendPrefix(mailPrefix(7, steps));
        test.processes[0].events.activity('working');
        test.processes[0].events.messageQueued('user-1');
        await restartOverARefusal(test);
      },
      expected: ['prefix returned 7'],
    },
    {
      route: 'a prefix whose write throws',
      act: async (test, steps) => {
        test.chat.addSendPrefix(mailPrefix(7, steps));
        test.refuseWrites(true);
        await test.chat
          .send(ROW_ID, { text: 'hi', images: [] })
          .catch(() => undefined);
      },
      expected: ['prefix returned 7'],
    },
    {
      route: 'a dropped message chat holds no record of',
      act: async (test) => {
        test.processes[0].events.messageDropped('user-9', {
          text: `${mailText(9)}\n\n${MAIL_END_LINE}\n\nrun it`,
          images: [],
        });
      },
      expected: [],
      box: ['run it'],
    },
    {
      route: 'its entry arriving sent, then not received',
      act: async (test, steps) => {
        reviewMail(test, steps, 7);
        await flush();
        test.processes[0].events.activity('working');
        test.processes[0].events.entry(
          userEntry('user-1', test.written[0].text, 'sent'),
        );
        test.processes[0].events.entry(
          userEntry('user-1', test.written[0].text, 'notReceived'),
        );
      },
      expected: ['review null'],
    },
    {
      route: 'a let-go a replay can undo, with mail written and queued',
      act: async (test, steps) => {
        reviewMail(test, steps, 8);
        await flush();
        test.processes[0].events.activity('working');
        await test.chat.send(ROW_ID, mailMessage(7));
        test.leave(FAKE_HARNESS_ID);
      },
      expected: ['review null'],
    },
    {
      route: 'the replay of that let-go dropping the written mail',
      act: async (test, steps) => {
        reviewMail(test, steps, 8);
        await flush();
        const { processId } = test.processes[0].request;
        test.leave(FAKE_HARNESS_ID);
        test.sessionHost.setList([
          { id: processId, startedAt: 5000, running: true, current: true },
        ]);
        test.fake.scriptAttach(processId, {
          outcome: 'process',
          replay: (events) => events.messageDropped('user-1', test.written[0]),
        });
        test.register(test.silentHarness);
        await test.chat.harnessReturned(FAKE_HARNESS_ID);
      },
      expected: ['review null'],
    },
  ])('mail_Returned: $route', async (row) => {
    const test = await startedSilent();
    const steps: string[] = [];

    await row.act(test, steps);
    await flush();

    const [session] = test.chat.sessions();
    expect({
      steps,
      box: session.returned.map(({ text }) => text),
      queued: session.queued.map(({ text }) => text),
    }).toEqual({ steps: row.expected, box: row.box ?? [], queued: [] });
  });

  // Breaks if mail a let-go handed back that the replay shows received is not
  // reported taken in, or one the replay shows not received is.
  it.each<{
    given: string;
    delivery: 'received' | 'notReceived';
    replayed(written: string): string;
    late: unknown[];
  }>([
    {
      given: 'the mail',
      delivery: 'received',
      replayed: (written) => written,
      late: [{ sessionId: ROW_ID, ids: [8], turn: 1 }],
    },
    {
      given: 'the mail',
      delivery: 'notReceived',
      replayed: (written) => written,
      late: [],
    },
    {
      given: 'carried text quoting the mail',
      delivery: 'received',
      replayed: carriedQuoteOf,
      late: [],
    },
  ])(
    'mail_ReplayAfterALetGo_$delivery_ReportsLateTakeIn given $given',
    async ({ delivery, replayed, late }) => {
      const test = await startedSilent();
      const steps: string[] = [];
      reviewMail(test, steps, 8);
      await flush();
      const { processId } = test.processes[0].request;
      test.leave(FAKE_HARNESS_ID);
      test.sessionHost.setList([
        { id: processId, startedAt: 5000, running: true, current: true },
      ]);
      test.fake.scriptAttach(processId, {
        outcome: 'process',
        replay: (events) => {
          events.activity('working');
          events.entry(
            userEntry('user-1', replayed(test.written[0].text), delivery),
          );
        },
      });
      test.register(test.silentHarness);
      await test.chat.harnessReturned(FAKE_HARNESS_ID);
      await flush();

      expect(steps).toEqual(['review null']);
      expect(emittedOf(test, 'mailTakenInLate')).toEqual(late);
    },
  );

  const RELAUNCHED_ID = 'host-a-1-1000';
  const relaunch = (
    test: ReturnType<typeof setUp>,
    hosted: HostedProcessInfo[],
  ) =>
    restoreOne(
      test,
      record('host-a', { sent: true, processId: RELAUNCHED_ID }),
      hosted,
    );
  const relaunched = (replay: (events: AgentProcessEvents) => void) => {
    const test = setUp();
    test.harness.scriptAttach(RELAUNCHED_ID, { outcome: 'process', replay });
    relaunch(test, [hostedP1({ id: RELAUNCHED_ID })]);
    return test;
  };
  const textsSentBy = (test: ReturnType<typeof setUp>) =>
    test.harness.processes.flatMap(sentTexts);
  const lateIdsOf = (test: ReturnType<typeof setUp>) => [
    ...new Set(emittedOf(test, 'mailTakenInLate').flatMap(({ ids }) => ids)),
  ];
  const settlesOf = (test: ReturnType<typeof setUp>, message: UserMessage) => {
    const settles: (number | null)[] = [];
    void test.chat
      .sendForReview(ROW_ID, message)
      .then((turn) => settles.push(turn));
    return settles;
  };
  const replayed = (delivery: UserDelivery) => (events: AgentProcessEvents) => {
    events.activity('working');
    events.entry(userEntry('user-1', mailText(8), delivery));
  };
  const replayedWaiting = (events: AgentProcessEvents) => {
    events.activity('idle');
    events.messageWaiting('user-1', { text: mailText(8), images: [] });
  };

  it.each<{
    given: string;
    replay(events: AgentProcessEvents): void;
    live?(events: AgentProcessEvents): void;
    settled: (number | null)[];
    late: number[];
    writes: number;
    writesOfASecondCall: number;
  }>([
    {
      given: 'received',
      replay: replayed('received'),
      settled: [null],
      late: [8],
      writes: 0,
      writesOfASecondCall: 0,
    },
    {
      given: 'sent, then received live',
      replay: replayed('sent'),
      live: (events) =>
        events.entry(userEntry('user-1', mailText(8), 'received')),
      settled: [null],
      late: [8],
      writes: 0,
      writesOfASecondCall: 0,
    },
    {
      given: 'sent, then not received live',
      replay: replayed('sent'),
      live: (events) =>
        events.entry(userEntry('user-1', mailText(8), 'notReceived')),
      settled: [null],
      late: [],
      writes: 0,
      writesOfASecondCall: 1,
    },
    {
      given: 'waiting, then received live at idle with no turn after it',
      replay: replayedWaiting,
      live: (events) =>
        events.entry(userEntry('user-1', mailText(8), 'received')),
      settled: [null],
      late: [8],
      writes: 0,
      writesOfASecondCall: 0,
    },
    {
      given: 'waiting, then dropped live',
      replay: replayedWaiting,
      live: (events) =>
        events.messageDropped('user-1', { text: mailText(8), images: [] }),
      settled: [null],
      late: [],
      writes: 0,
      writesOfASecondCall: 1,
    },
    {
      given: 'waiting, then the process ends',
      replay: replayedWaiting,
      live: (events) => events.ended({ code: 0, error: null }),
      settled: [null],
      late: [],
      writes: 0,
      writesOfASecondCall: 1,
    },
    {
      given: 'not received',
      replay: (events) => {
        replayed('notReceived')(events);
        events.activity('idle');
      },
      settled: [2],
      late: [],
      writes: 1,
      writesOfASecondCall: 1,
    },
    {
      given: 'absent from the log',
      replay: (events) => events.activity('idle'),
      settled: [1],
      late: [],
      writes: 1,
      writesOfASecondCall: 1,
    },
  ])('mail_SentAgainAfterARelaunch: $given', async (row) => {
    const test = relaunched(row.replay);
    const settles = settlesOf(test, mailMessage(8));
    await flushRestart();
    if (row.live !== undefined) {
      expect({ settles, texts: textsSentBy(test) }).toEqual({
        settles: [],
        texts: [],
      });
      row.live(test.harness.processes[0].events);
      await flushRestart();
    }

    const writes = textsSentBy(test).length;
    expect({ settles, late: lateIdsOf(test), writes }).toEqual({
      settles: row.settled,
      late: row.late,
      writes: row.writes,
    });

    settlesOf(test, mailMessage(8));
    await flushRestart();

    expect(textsSentBy(test).length - writes).toBe(row.writesOfASecondCall);
  });

  it('mail_BatchOfFoundAndFreshMail_WritesNothingAndNamesTheFound', async () => {
    const test = relaunched(replayed('received'));

    const settles = settlesOf(test, {
      text: `${mailText(8)}\n\n${mailText(9)}`,
      images: [],
      mail: [mailNote(8), mailNote(9)],
    });
    await flushRestart();

    expect({
      settles,
      late: lateIdsOf(test),
      texts: textsSentBy(test),
    }).toEqual({ settles: [null], late: [8], texts: [] });
  });

  const replayedFound = (events: AgentProcessEvents) => {
    replayed('received')(events);
    events.activity('idle');
  };

  it.each([
    {
      given: 'found',
      replay: replayedFound,
      expected: ['prefix returned 8', 'prefix returned 8'],
    },
    {
      given: 'waiting',
      replay: replayedWaiting,
      expected: ['prefix returned 8'],
    },
  ])(
    'mail_PrefixOfMailAReplayShows_LeftOutOfTheWrite: $given',
    async ({ replay, expected }) => {
      const test = relaunched(replay);
      const steps: string[] = [];
      test.chat.addSendPrefix(mailPrefix(8, steps));

      await test.chat.send(ROW_ID, { text: 'fix it', images: [] });

      expect({ steps, texts: textsSentBy(test) }).toEqual({
        steps: expected,
        texts: ['fix it'],
      });
    },
  );

  it('mail_PrefixOfFoundAndFreshMail_FreshGoesWithTheMessage', async () => {
    const test = relaunched(replayedFound);
    let owed = [8, 9];
    test.chat.addSendPrefix(() => {
      const ids = owed;
      return {
        text: ids.map((id) => mailText(id)).join('\n\n'),
        mail: ids.map(mailNote),
        delivered: () => undefined,
        returned: () => {
          owed = [9];
        },
      };
    });

    await test.chat.send(ROW_ID, { text: 'fix it', images: [] });

    expect(textsSentBy(test)).toEqual([
      `${mailText(9)}\n\n${MAIL_END_LINE}\n\nfix it`,
    ]);
  });

  // Breaks if a row queued while the recovery had not attached yet is written
  // though the replay shows its mail waiting, or the mail is then lost.
  it('mail_QueuedBeforeARecoveryAttach_WaitsForTheReplayedMail', async () => {
    const test = setUp();
    test.harness.setHistory('host-a', []);
    test.harness.scriptAttach('p1', {
      outcome: 'process',
      turns: 0,
      replay: replayedWaiting,
    });
    restoreOne(test, hostedRecord({ sent: true, noteTurn: { from: 2000 } }), [
      hostedP1(),
    ]);

    const first = settlesOf(test, mailMessage(8));
    await flushRestart();

    expect({ first, texts: textsSentBy(test) }).toEqual({
      first: [null],
      texts: [],
    });

    const retried = settlesOf(test, mailMessage(8));
    await flushRestart();

    expect({ retried, texts: textsSentBy(test) }).toEqual({
      retried: [],
      texts: [],
    });

    test.harness.processes[0].events.entry(
      userEntry('user-1', mailText(8), 'notReceived'),
    );
    await flushRestart();
    settlesOf(test, mailMessage(8));
    await flushRestart();

    expect({ retried, texts: textsSentBy(test) }).toEqual({
      retried: [null],
      texts: [mailText(8)],
    });
  });

  // Breaks if a let-go that leaves the process on the host does not have the
  // saved conversation read before the mail goes again.
  it('mail_LetGoThenItsProcessGone_AnsweredMailNotWrittenAgain', async () => {
    const test = await startedSilent();
    const steps: string[] = [];
    test.processes[0].events.sessionId('host-a');
    reviewMail(test, steps, 8);
    await flush();
    test.leave(FAKE_HARNESS_ID);
    test.register(test.silentHarness);
    await test.chat.harnessReturned(FAKE_HARNESS_ID);
    await flushRestart();
    test.fake.setAnsweredMessages('host-a', [mailText(8)]);

    reviewMail(test, steps, 8);
    await flushRestart();

    expect({
      steps,
      processes: test.processes.length,
      written: test.written.length,
    }).toEqual({
      steps: ['review null', 'review null'],
      processes: 1,
      written: 1,
    });
  });

  it.each<{
    given: string;
    options?: Parameters<typeof setUp>[0];
    arrange(test: ReturnType<typeof setUp>): void;
    hosted?: HostedProcessInfo[];
    act?(test: ReturnType<typeof setUp>): Promise<unknown>;
    starts: number;
    texts: string[];
    late: number[];
    logged?: string;
  }>([
    {
      given: 'mail its conversation answered',
      arrange: (test) =>
        test.harness.setAnsweredMessages('host-a', [mailText(8)]),
      starts: 0,
      texts: [],
      late: [8],
    },
    {
      given: 'mail its conversation answered among other mail',
      arrange: (test) =>
        test.harness.setAnsweredMessages('host-a', [
          `${stillOwedLine([5])}\n\n${mailText(8)}\n\n${mailText(9)}\n\n${MAIL_END_LINE}\n\nfix it`,
        ]),
      starts: 0,
      texts: [],
      late: [8],
    },
    {
      given: 'a result answered with the stop block added at its delivery',
      arrange: (test) =>
        test.harness.setAnsweredMessages('host-a', [
          `${mailText(8)}\n\nStop of this turn: worker-ended`,
        ]),
      starts: 0,
      texts: [],
      late: [8],
    },
    {
      given: 'answered mail its log replayed as sent',
      arrange: (test) => {
        test.harness.setAnsweredMessages('host-a', [mailText(8)]);
        test.harness.scriptAttach(RELAUNCHED_ID, {
          outcome: 'null',
          replay: replayed('sent'),
        });
      },
      hosted: [hostedP1({ id: RELAUNCHED_ID })],
      starts: 0,
      texts: [],
      late: [8],
    },
    {
      given: 'mail nothing answered',
      arrange: (test) =>
        test.harness.setAnsweredMessages('host-a', [mailText(7)]),
      starts: 1,
      texts: [mailText(8)],
      late: [],
    },
    {
      given: 'carried text quoting the mail answered',
      arrange: (test) =>
        test.harness.setAnsweredMessages('host-a', [
          carriedQuoteOf(mailText(8)),
        ]),
      starts: 1,
      texts: [mailText(8)],
      late: [],
    },
    {
      given: 'a conversation that cannot be read',
      arrange: (test) => test.harness.failNextAnsweredMessages('no transcript'),
      starts: 1,
      texts: [mailText(8)],
      late: [],
      logged: `answered mail of session ${ROW_ID} not read: no transcript`,
    },
    {
      given: 'a typed message led by mail its conversation answered',
      arrange: (test) => {
        test.harness.setAnsweredMessages('host-a', [mailText(8)]);
        test.chat.addSendPrefix(mailPrefix(8));
      },
      act: (test) => test.chat.send(ROW_ID, { text: 'fix it', images: [] }),
      starts: 1,
      texts: ['fix it'],
      late: [8],
    },
    {
      given: 'a clear before the mail its conversation answered',
      arrange: (test) =>
        test.harness.setAnsweredMessages('host-a', [mailText(8)]),
      act: async (test) => {
        await test.chat.clear(ROW_ID);
        await test.chat.sendForReview(ROW_ID, mailMessage(8));
      },
      starts: 1,
      texts: [],
      late: [8],
    },
    {
      given: 'a restart before the mail its conversation answered',
      options: { restartCompacts: false },
      arrange: (test) =>
        test.harness.setAnsweredMessages('host-a', [mailText(8)]),
      act: async (test) => {
        await test.chat.restart(ROW_ID);
        void test.chat.sendForReview(ROW_ID, mailMessage(8));
        await flush();
        test.chat.addSendPrefix(mailPrefix(8));
        await test.chat.send(ROW_ID, { text: 'fix it', images: [] });
      },
      starts: 1,
      texts: ['fix it'],
      late: [8],
    },
  ])('mail_RestoredWithItsProcessGone: $given', async (row) => {
    const test = setUp(row.options);
    row.arrange(test);
    relaunch(test, row.hosted ?? []);
    await flushRestart();

    void (row.act?.(test) ?? test.chat.sendForReview(ROW_ID, mailMessage(8)));
    await flushRestart();

    expect({
      starts: startsOf(test).length,
      texts: textsSentBy(test),
      late: lateIdsOf(test),
    }).toEqual({ starts: row.starts, texts: row.texts, late: row.late });
    if (row.logged !== undefined) {
      expect(test.logged).toContain(row.logged);
    }
  });

  const OTHER_MAIL = [
    { given: 'another sender', other: mailText(8, { from: 'Worker c' }) },
    { given: 'another body', other: mailText(8, {}, 'tests fail 8') },
    { given: 'another time', other: mailText(8, { time: '14:03' }) },
    {
      given: 'a body running on with no blank line',
      other: mailText(8, {}, 'tests pass 8 and lint'),
    },
    {
      given: 'a body running on after a single line break',
      other: mailText(8, {}, 'tests pass 8\nand lint'),
    },
    { given: 'a shorter body', other: mailText(8, {}, 'tests pass') },
  ];

  it.each(OTHER_MAIL)(
    'mail_AnsweredIdOfOtherMail_WrittenAndSettled: $given',
    async ({ other }) => {
      const test = setUp();
      test.harness.setAnsweredMessages('host-a', [other]);
      relaunch(test, []);
      await flushRestart();

      const settles = settlesOf(test, mailMessage(8));
      await flushRestart();
      const [process] = startsOf(test);
      process.events.activity('working');
      process.events.entry(userEntry('user-1', mailText(8), 'received'));
      await flushRestart();

      expect({
        texts: textsSentBy(test),
        settles,
        late: lateIdsOf(test),
      }).toEqual({ texts: [mailText(8)], settles: [1], late: [] });
    },
  );

  it.each(OTHER_MAIL)(
    'mail_AnsweredIdOfOtherMailThanALead_LeadWritten: $given',
    async ({ other }) => {
      const test = setUp();
      test.harness.setAnsweredMessages('host-a', [other]);
      test.chat.addSendPrefix(mailPrefix(8));
      relaunch(test, []);
      await flushRestart();

      await test.chat.send(ROW_ID, { text: 'fix it', images: [] });
      await flushRestart();

      expect({
        texts: textsSentBy(test),
        late: lateIdsOf(test),
      }).toEqual({
        texts: [`${mailText(8)}\n\n${MAIL_END_LINE}\n\nfix it`],
        late: [],
      });
    },
  );

  // Breaks if a row queued before the saved conversation was read is written
  // though that conversation shows it answered.
  it('mail_QueuedWhileTheConversationIsRead_AnsweredMailNotWritten', async () => {
    const test = setUp({ restartCompacts: false });
    test.harness.setAnsweredMessages('host-a', [mailText(8)]);
    relaunch(test, []);
    await flushRestart();

    void test.chat.restart(ROW_ID);
    const settles = settlesOf(test, mailMessage(8));
    await flushRestart();

    expect({
      settles,
      texts: textsSentBy(test),
      late: lateIdsOf(test),
    }).toEqual({ settles: [null], texts: [], late: [8] });
  });

  it.each([
    {
      given: 'the mail',
      text: mailText(8),
      kept: [{ sessionId: ROW_ID, ids: [8] }],
    },
    {
      given: 'carried text quoting the mail',
      text: carriedQuoteOf(mailText(8)),
      kept: [],
    },
  ])('mail_MessageKept_ReportsItsMail given $given', async (row) => {
    const test = await startedSilent();

    test.processes[0].events.messageKept('user-1', {
      text: row.text,
      images: [],
    });

    expect(emittedOf(test, 'mailKept')).toEqual(row.kept);
  });

  // Breaks if the parts of a write move, the end line is missing or misplaced,
  // the `mail` field reaches the harness, or the title takes the envelope.
  it.each<{
    given: string;
    act(test: Silent): Promise<void> | void;
    written: UserMessage[];
    // The first-message title the write gives the untitled row, null for
    // none; left out, the row is not checked.
    title?: string | null;
  }>([
    {
      given: 'a mail message',
      act: async (test) => {
        await test.chat.send(ROW_ID, mailMessage(7));
      },
      written: [{ text: mailText(7), images: [] }],
      title: 'tests pass 7',
    },
    {
      given:
        'typed text under a mail prefix and a plain one registered after it',
      act: async (test) => {
        test.chat.addSendPrefix(mailPrefix(7));
        test.chat.addSendPrefix(owedText('NOTE').read);
        await test.chat.send(ROW_ID, { text: 'hi', images: [] });
      },
      written: [
        {
          text: `NOTE\n\n${mailText(7)}\n\n${MAIL_END_LINE}\n\nhi`,
          images: [],
        },
      ],
      title: 'hi',
    },
    {
      given: 'a mail message under a mail prefix',
      act: async (test) => {
        test.chat.addSendPrefix(mailPrefix(7));
        await test.chat.send(ROW_ID, mailMessage(8));
      },
      written: [{ text: `${mailText(7)}\n\n${mailText(8)}`, images: [] }],
    },
    {
      given: 'an images-only message under a mail prefix',
      act: async (test) => {
        test.chat.addSendPrefix(mailPrefix(7));
        await test.chat.send(ROW_ID, {
          text: '',
          images: [{ mediaType: 'image/png', data: 'iVBORw0K' }],
        });
      },
      written: [
        {
          text: mailText(7),
          images: [{ mediaType: 'image/png', data: 'iVBORw0K' }],
        },
      ],
    },
    {
      given: 'the write into a turn the agent began on its own',
      act: (test) => {
        test.chat.addSendPrefix(mailPrefix(7));
        test.processes[0].events.activity('working');
      },
      written: [{ text: mailText(7), images: [] }],
      title: null,
    },
  ])('mail_WrittenText: $given', async (row) => {
    const test = await startedSilent();

    await row.act(test);
    await flush();

    expect(test.written).toStrictEqual(row.written);
    if (row.title !== undefined) {
      test.processes[0].events.entry(
        userEntry('user-1', test.written[0].text, 'received'),
      );
      expect(test.titleCalls).toEqual(
        row.title === null ? [] : [[ROW_ID, 'firstMessage', row.title]],
      );
    }
  });

  // Breaks if a queued mail message is saved, so a restart delivers it beside
  // the mailbox's own redelivery, or a pull-back puts it in the box.
  it('mail_Queued_LeftOutOfTheSaveAndNotPulledBack', async () => {
    const test = await startedSilent();
    test.chat.restore(NOTHING_SAVED, []);
    test.processes[0].events.activity('working');
    await test.chat.send(ROW_ID, mailMessage(7));
    await test.chat.send(ROW_ID, { text: 'q', images: [] });

    test.chat.pullBack(ROW_ID, 'queued-1');

    expect({
      saved: test.saved.last()?.sessions[0].queued.map(({ text }) => text),
      queued: test.chat.sessions()[0].queued.map(({ text }) => text),
      box: test.chat.sessions()[0].returned,
    }).toEqual({ saved: ['q'], queued: [mailText(7), 'q'], box: [] });
    expect(test.logged).toContain(
      'queued message queued-1 carries mail; not pulled back',
    );
  });

  const startRow = (test: ReturnType<typeof setUp>) =>
    test.chat.start({
      harness: FAKE_HARNESS_ID,
      projectDir: PROJECT_DIR,
      profile: 'personal',
      role: null,
    });

  // Breaks if `chatOnly` goes stale after `changed()` or `dispose`, or a
  // row opened or restored later misses the readers.
  it.each<{
    given: string;
    act(test: ReturnType<typeof setUp>): void;
    chatOnly: boolean[];
    logged?: string;
  }>([
    {
      given: 'no reader',
      act: startRow,
      chatOnly: [false],
    },
    {
      given: 'a reader marking the row',
      act: (test) => {
        startRow(test);
        test.chat.addChatOnly(() => true);
      },
      chatOnly: [true],
    },
    {
      given: 'a reader that throws',
      act: (test) => {
        startRow(test);
        test.chat.addChatOnly(() => {
          throw new Error('state gone');
        });
      },
      chatOnly: [false],
      logged: 'chat-only reader threw: state gone',
    },
    {
      given: "changed() once the reader's answer flips",
      act: (test) => {
        startRow(test);
        let isChatOnly = false;
        const handle = test.chat.addChatOnly(() => isChatOnly);
        isChatOnly = true;
        handle.changed();
      },
      chatOnly: [true],
    },
    {
      given: 'dispose',
      act: (test) => {
        startRow(test);
        test.chat.addChatOnly(() => true).dispose();
      },
      chatOnly: [false],
    },
    {
      given: 'changed() after dispose',
      act: (test) => {
        startRow(test);
        const handle = test.chat.addChatOnly(() => true);
        handle.dispose();
        handle.changed();
      },
      chatOnly: [false],
    },
    {
      given: 'a row opened after the registration',
      act: (test) => {
        test.chat.addChatOnly(({ rowId }) => rowId === ROW_ID);
        startRow(test);
      },
      chatOnly: [true],
    },
    {
      given: 'a row restored after the registration',
      act: (test) => {
        test.chat.addChatOnly(() => true);
        test.chat.restore(
          { sessions: [record('host-a')], selectedHostSessionId: null },
          [],
        );
      },
      chatOnly: [true],
    },
  ])('chatOnly_ReadersAndChanged: $given', async (row) => {
    const test = setUp();

    row.act(test);
    await flush();

    const chatOnly = test.chat.sessions().map((session) => session.chatOnly);
    expect(chatOnly).toEqual(row.chatOnly);
    if (row.logged !== undefined) {
      expect(test.logged).toContain(row.logged);
    }
  });
});

describe('createChatSessions compact', () => {
  const REASON = 'auto · agents running · 214k';

  it('compact_IdleSession_ShowsItsReasonFromTheCallToTheEnd', async () => {
    const test = await started({ clockNow: 1500 });
    test.harness.holdCompactions();

    expect(test.chat.compact(ROW_ID, REASON)).toBe(true);

    expect(test.process.calls).toEqual([{ method: 'compact' }]);
    expect(test.chat.sessions()[0].compaction).toEqual({
      trigger: 'app',
      reason: REASON,
      startedAt: 1500,
    });
    await flush();
    expect(test.chat.sessions()[0].compaction?.reason).toBe(REASON);
    test.harness.releaseCompactions();
    await flush();
    expect(test.chat.sessions()[0].compaction).toBeNull();
  });

  it('compact_DeadlinePasses_InterruptsTheCompaction', async () => {
    const test = await started();
    test.harness.holdCompactions();
    test.chat.addCompactionDeadline(() => DEADLINE_MS);
    test.chat.compact(ROW_ID, REASON);
    await flush();

    test.retryTimers.runAfter(DEADLINE_MS);
    await flush();

    expect(test.process.calls).toEqual([
      { method: 'compact' },
      { method: 'interrupt', keepsBackgroundTasks: true },
    ]);
    expect(test.chat.sessions()[0].compaction).toBeNull();
  });

  it.each<{
    given: string;
    sessionId?: string;
    harness?: FakeAgentHarness;
    act(test: Awaited<ReturnType<typeof started>>): Promise<void> | void;
    logged: string;
  }>([
    {
      given: 'a session chat does not hold',
      sessionId: 'row-9',
      act: () => undefined,
      logged: 'compact for session row-9 ignored: not held',
    },
    {
      given: 'a resting session',
      act: async (test) => {
        test.process.events.ended({ code: 0, error: null });
        await flush();
      },
      logged: 'compact for session row-1 ignored: no running process',
    },
    {
      given: 'a turn running',
      act: (test) => test.activity('working'),
      logged: 'compact for session row-1 ignored: not idle',
    },
    {
      given: 'a compaction running',
      act: (test) =>
        test.process.events.agentEvent(compactionStartedEvent('manual')),
      logged: 'compact for session row-1 ignored: a compaction runs',
    },
    {
      given: 'a hold up',
      act: async (test) => {
        test.harness.holdCompactions();
        test.chat.addSendGate(answerA);
        await test.chat.send(ROW_ID, IDLE_SEND);
      },
      logged: 'compact for session row-1 ignored: a hold is up',
    },
    {
      given: 'a restart starting its process',
      harness: firstIdleHoldingHarness().harness,
      act: async (test) => {
        await test.chat.send(ROW_ID, IDLE_SEND);
        await flush();
        void test.chat.restart(ROW_ID);
        await flushRestart();
      },
      logged: 'compact for session row-1 ignored: a restart starts',
    },
  ])('compact_Refused_StartsNothing: $given', async (row) => {
    const test = await started(
      row.harness === undefined ? undefined : { harnesses: [row.harness] },
    );
    await row.act(test);
    const { processes } = row.harness ?? test.harness;
    const compactCalls = () =>
      processes
        .flatMap((process) => process.calls)
        .filter((call) => call.method === 'compact').length;
    const before = test.chat.sessions()[0].compaction;
    const calls = compactCalls();

    expect(test.chat.compact(row.sessionId ?? ROW_ID, REASON)).toBe(false);

    expect(test.logged).toContain(row.logged);
    expect(test.chat.sessions()[0].compaction).toEqual(before);
    expect(compactCalls()).toBe(calls);
  });

  it('compact_FromATurnFinishedListener_ItsIdleAnnouncesNothing', async () => {
    const test = await started();
    test.harness.holdCompactions();
    test.setFocused(false);
    const { events } = test.process;
    let compacted = false;
    test.setOnEmit((emitted) => {
      if (emitted.event === 'turnFinished' && !compacted) {
        compacted = test.chat.compact(ROW_ID, REASON);
      }
    });

    test.activity('working');
    events.agentEvent({
      type: 'agentSpawned',
      at: 0,
      agentId: 'agent-1',
      parentAgentId: MAIN_AGENT_ID,
      agentType: 'general-purpose',
      description: 'review',
      name: 'review',
      model: null,
      effort: null,
    });
    test.activity('idle');
    await flush();
    events.agentEvent({
      type: 'agentFinished',
      at: 0,
      agentId: 'agent-1',
      outcome: 'done',
    });
    test.harness.releaseCompactions();
    await flush();

    expect(compacted).toBe(true);
    expect(
      emittedOf(test, 'turnFinished').map((event) => event.compactionOnly),
    ).toEqual([false, true]);
    expect(test.chat.sessions()[0].compaction).toBeNull();
    expect(test.chat.sessions()[0].activity).toBe('idle');
    expect(test.marked).toEqual([]);
  });

  it.each<{ given: string; entry: ChatEntry }>([
    { given: 'a reply', entry: assistant('own-turn', 'The helper is done.') },
    { given: 'a tool call alone', entry: toolEntry('own-tool', 'Bash', {}) },
  ])(
    'compact_AnOwnTurnInTheSameStretch_IsNoCompactionOnlyEnd: $given',
    async ({ entry }) => {
      const test = await started();
      test.harness.holdCompactions();
      test.chat.compact(ROW_ID, REASON);

      test.process.events.entry(entry);
      test.harness.releaseCompactions();
      await flush();

      expect(
        emittedOf(test, 'turnFinished').map((event) => event.compactionOnly),
      ).toEqual([false]);
    },
  );

  it('compact_HarnessThrows_ReturnsFalseAndShowsNothing', async () => {
    const fake = createFakeAgentHarness(
      { now: () => 1000 },
      createMemoryFiles(),
      FAKE_MICROTASK_TIMERS,
    );
    const test = setUp({
      harnesses: [
        {
          ...fake,
          start: (request, events) => ({
            ...fake.start(request, events),
            compact: () => {
              throw new Error('refused');
            },
          }),
        },
      ],
    });
    await test.chat.start({
      harness: FAKE_HARNESS_ID,
      projectDir: PROJECT_DIR,
      profile: 'personal',
      role: null,
    });
    await flush();
    test.setFocused(false);

    expect(test.chat.compact(ROW_ID, REASON)).toBe(false);

    expect(test.logged).toContain('compaction not started in row-1: refused');
    expect(test.chat.sessions()[0].compaction).toBeNull();
    fake.processes[0].events.activity('working');
    fake.processes[0].events.activity('idle');
    expect(test.marked).toHaveLength(1);
  });

  it('compact_MessageSentDuringIt_QueuesUntilItsEnd', async () => {
    const test = await started();
    test.harness.holdCompactions();
    test.chat.compact(ROW_ID, REASON);

    await test.chat.send(ROW_ID, LATER);

    expect(test.chat.sessions()[0].queued.map((row) => row.text)).toEqual([
      'later',
    ]);
    expect(test.process.calls).toEqual([{ method: 'compact' }]);
    test.harness.releaseCompactions();
    await flush();
    expect(test.process.calls.at(-1)).toEqual(sendCall(LATER));
  });

  it('compact_StretchRanOnlyIt_NoTurnFinishedMark', async () => {
    const test = await started();
    test.setFocused(false);

    test.chat.compact(ROW_ID, REASON);
    await flush();

    expect(test.chat.sessions()[0].compaction).toBeNull();
    expect(test.chat.sessions()[0].activity).toBe('idle');
    expect(test.marked).toEqual([]);
    test.activity('working');
    test.activity('idle');
    expect(test.marked).toHaveLength(1);
  });
});

const AGENT_TITLES: SessionTitles = {
  user: null,
  agent: 'agent title',
  firstMessage: 'first message',
};

describe('createChatSessions lifecycle events', () => {
  const TARGET = {
    projectDir: PROJECT_DIR,
    harness: FAKE_HARNESS_ID,
    profile: 'personal',
  };
  const START = { ...TARGET, role: null };
  const OPENED_NEW = {
    sessionId: ROW_ID,
    profileDir: '~/.claude-personal',
    hostSessionId: 'fake-session-1',
    projectDir: PROJECT_DIR,
    profile: 'personal',
    origin: 'new',
  };
  const RESUME = {
    projectDir: PROJECT_DIR,
    profile: 'personal',
    hostSessionId: PAST_ONE.sessionId,
    title: PAST_ONE.title,
  };

  it.each([
    {
      given: 'a new start',
      list: [],
      open: (test: ReturnType<typeof setUp>) => test.chat.start(START),
      opened: [OPENED_NEW],
    },
    {
      given: 'a launch',
      list: [],
      open: (test: ReturnType<typeof setUp>) =>
        test.chat.launch({ ...TARGET, message: IDLE_SEND }),
      opened: [{ ...OPENED_NEW, origin: 'launched' }],
    },
    {
      given: 'a launch with a starter',
      list: [],
      open: (test: ReturnType<typeof setUp>) =>
        test.chat.launch({
          ...TARGET,
          message: IDLE_SEND,
          startedBy: 'row-starter',
        }),
      opened: [{ ...OPENED_NEW, origin: 'launched', startedBy: 'row-starter' }],
    },
    {
      given: 'a launch with a starter and cards',
      list: [],
      open: (test: ReturnType<typeof setUp>) =>
        test.chat.launch({
          ...TARGET,
          message: IDLE_SEND,
          startedBy: 'row-starter',
          cards: ['managers/I29', 'auri/I3'],
        }),
      opened: [
        {
          ...OPENED_NEW,
          origin: 'launched',
          startedBy: 'row-starter',
          cards: ['managers/I29', 'auri/I3'],
        },
      ],
    },
    {
      given: 'a launch with an empty card list',
      list: [],
      open: (test: ReturnType<typeof setUp>) =>
        test.chat.launch({
          ...TARGET,
          message: IDLE_SEND,
          startedBy: 'row-starter',
          cards: [],
        }),
      opened: [{ ...OPENED_NEW, origin: 'launched', startedBy: 'row-starter' }],
    },
    {
      // Breaks if a launch's named model or effort is lost before the
      // managers' tag, or its mode is reported as a pick.
      given: 'a launch naming controls',
      list: [],
      open: (test: ReturnType<typeof setUp>) =>
        test.chat.launch({
          ...TARGET,
          message: IDLE_SEND,
          controls: { mode: 'plan', effort: 'high' },
        }),
      opened: [
        { ...OPENED_NEW, origin: 'launched', launchPicks: { effort: 'high' } },
      ],
    },
    {
      given: 'a resume by a fresh start',
      list: [],
      open: (test: ReturnType<typeof setUp>) => test.chat.resume(RESUME),
      opened: [
        {
          ...OPENED_NEW,
          hostSessionId: PAST_ONE.sessionId,
          origin: 'resumed',
        },
      ],
    },
    {
      given: 'a resume by a re-attach',
      list: [HOSTED_PAST_ONE],
      open: (test: ReturnType<typeof setUp>) => test.chat.resume(RESUME),
      opened: [
        {
          ...OPENED_NEW,
          hostSessionId: PAST_ONE.sessionId,
          origin: 'resumed',
        },
      ],
    },
    {
      given: 'a resume of a session a row holds',
      list: [],
      open: async (test: ReturnType<typeof setUp>) => {
        await test.chat.resume(RESUME);
        test.emitted.length = 0;
        await test.chat.resume(RESUME);
      },
      opened: [],
    },
    {
      given: 'a restore',
      list: [],
      open: (test: ReturnType<typeof setUp>) =>
        test.chat.restore(
          {
            sessions: [
              record('host-a', {
                projectDir: PROJECT_DIR,
                profile: 'personal',
              }),
            ],
            selectedHostSessionId: null,
          },
          [],
        ),
      opened: [{ ...OPENED_NEW, hostSessionId: 'host-a', origin: 'restored' }],
    },
    {
      given: 'a restore whose profile is missing',
      list: [],
      open: (test: ReturnType<typeof setUp>) =>
        test.chat.restore(
          {
            sessions: [record('host-a', { profile: 'gone' })],
            selectedHostSessionId: null,
          },
          [],
        ),
      opened: [],
    },
  ])(
    'sessionOpened_EachPath_CarriesOrigin given $given',
    async ({ list, open, opened }) => {
      const test = setUp({
        sessionHost: { list: () => Promise.resolve(list) },
      });
      test.harness.scriptAttach(HOSTED_PAST_ONE.id, {
        outcome: 'process',
        turns: 0,
        replay() {},
      });

      await open(test);
      await flush();

      expect(emittedOf(test, 'sessionOpened')).toStrictEqual(opened);
    },
  );

  it.each([
    { given: 'a sent row', sends: true, sent: true, headless: false },
    { given: 'an unsent row', sends: false, sent: false, headless: false },
    { given: 'a headless row', sends: true, sent: true, headless: true },
  ])(
    'sessionClosed_RestingRow_CarriesTitlesBeforeEnded given $given',
    async ({ sends, sent, headless }) => {
      const test = await started();
      if (sends) {
        await test.chat.send(ROW_ID, IDLE_SEND);
      }
      test.chat.setHeadless(ROW_ID, headless);
      test.process.events.ended({ code: 0, error: null });
      test.setRowTitles(ROW_ID, AGENT_TITLES);
      let closedAtOwnedEnd: unknown[] = [];
      test.setOnOwnedEnd(() => {
        closedAtOwnedEnd = emittedOf(test, 'sessionClosed');
      });

      test.chat.closed(ROW_ID, 'user');
      await flush();

      expect(closedAtOwnedEnd).toEqual([
        {
          sessionId: ROW_ID,
          hostSessionId: 'fake-session-1',
          projectDir: PROJECT_DIR,
          profile: 'personal',
          titles: AGENT_TITLES,
          sent,
          headless,
          reason: 'user',
        },
      ]);
      expect(test.ownedEnds()).toBe(1);
    },
  );

  it.each([
    { given: 'a sent row', sends: true, failsRestart: false, sent: true },
    { given: 'an unsent row', sends: false, failsRestart: false, sent: false },
    { given: 'a failed restart', sends: true, failsRestart: true, sent: true },
  ])(
    'sessionCleared_EachRow_CarriesBothIdsOnceReported given $given',
    async ({ sends, failsRestart, sent }) => {
      const test = await started();
      if (sends) {
        await test.chat.send(ROW_ID, IDLE_SEND);
      }
      test.setRowTitles(ROW_ID, AGENT_TITLES);
      if (failsRestart) {
        test.harness.failNextStart('spawn failed');
        await expect(test.chat.clear(ROW_ID)).rejects.toThrow('spawn failed');
      } else {
        void test.chat.clear(ROW_ID);
        for (const turn of turnsUntilProcesses(test.harness.processes, 2)) {
          await turn;
        }
      }
      expect(emittedOf(test, 'sessionCleared')).toEqual([]);
      await flush();

      expect(emittedOf(test, 'sessionCleared')).toEqual(
        failsRestart
          ? []
          : [
              {
                sessionId: ROW_ID,
                oldHostSessionId: 'fake-session-1',
                newHostSessionId: 'fake-session-2',
                projectDir: PROJECT_DIR,
                profile: 'personal',
                titles: AGENT_TITLES,
                sent,
              },
            ],
      );
    },
  );

  it.each([
    {
      given: 'a stop',
      stops: true,
      exit: { code: 1, error: null },
      reason: 'stopped',
    },
    {
      given: 'an exit with code 0',
      stops: false,
      exit: { code: 0, error: null },
      reason: 'clean',
    },
    {
      given: 'an exit with code 1',
      stops: false,
      exit: { code: 1, error: null },
      reason: 'crash',
    },
    {
      given: 'an exit with code 0 and an error',
      stops: false,
      exit: { code: 0, error: 'stdin closed early' },
      reason: 'crash',
    },
  ])(
    'processEnded_EachExit_CarriesReason given $given',
    async ({ stops, exit, reason }) => {
      const test = await started();
      if (stops) {
        test.chat.stopAll();
      }

      test.process.events.ended(exit);

      expect(emittedOf(test, 'processEnded')).toEqual([
        { sessionId: ROW_ID, hostSessionId: 'fake-session-1', reason, ...exit },
      ]);
    },
  );

  it.each([
    {
      given: 'a closed row',
      act: (test: ReturnType<typeof setUp>) => test.chat.closed(ROW_ID, 'user'),
    },
    {
      given: 'a cleared row',
      act: (test: ReturnType<typeof setUp>) => test.chat.clear(ROW_ID),
    },
    {
      given: 'detachAll',
      act: (test: ReturnType<typeof setUp>) => void test.chat.detachAll(),
    },
  ])(
    'processEnded_ProcessNoLongerLive_FiresNothing given $given',
    async ({ act }) => {
      const test = await started();
      test.harness.holdEnd();
      act(test);

      test.process.events.ended({ code: 0, error: null });

      expect(emittedOf(test, 'processEnded')).toEqual([]);
    },
  );

  it('processEnded_DuringReplay_FiresNothing', async () => {
    const test = setUp();
    test.harness.scriptAttach('p1', {
      outcome: 'process',
      turns: 1,
      replay(events) {
        events.ended({ code: 0, error: null });
      },
    });

    restoreOne(test, hostedRecord(), [hostedP1()]);
    await flush();

    expect(noticesOf(test)).not.toEqual([]);
    expect(emittedOf(test, 'processEnded')).toEqual([]);
  });

  // Breaks if the mailbox misses a new process's start, a clear's included,
  // and keeps owing it role and link notes its instructions already carry.
  it('processStarted_StartAndClear_FiresOncePerProcess', async () => {
    const test = await started();

    await test.chat.clear(ROW_ID);
    await flush();

    expect(emittedOf(test, 'processStarted')).toEqual([
      { sessionId: ROW_ID },
      { sessionId: ROW_ID },
    ]);
  });

  // Breaks if an attach to a running process reads as a new one, and the
  // mailbox drops notes that process was never given.
  it('processStarted_Attach_FiresNothing', async () => {
    const test = setUp();
    test.harness.scriptAttach('p1', {
      outcome: 'process',
      turns: 1,
      replay() {},
    });

    restoreOne(test, hostedRecord(), [hostedP1()]);
    await flush();

    expect(emittedOf(test, 'processStarted')).toEqual([]);
    expect(emittedOf(test, 'processAttached')).toEqual([{ sessionId: ROW_ID }]);
  });

  // Breaks if a new row whose start throws fires lifecycle events or saves a
  // record under a host id no harness reported.
  it('openAndStart_StartThrows_NoOpenedNoClosedNoRecord', async () => {
    const test = setUp();
    test.chat.restore(NOTHING_SAVED, []);
    test.harness.failNextStart('spawn failed');

    await expect(test.chat.start(START)).rejects.toThrow('spawn failed');
    await flush();

    expect(emittedOf(test, 'sessionOpened')).toEqual([]);
    expect(emittedOf(test, 'sessionClosed')).toEqual([]);
    expect(test.saved.last()?.sessions ?? []).toEqual([]);
  });

  it.each([
    { given: 'a write that lands', rejects: false, archived: [true] },
    { given: 'a rejected write', rejects: true, archived: [] },
  ])(
    'sessionArchived_EachWrite_FiresOnceWritten given $given',
    async ({ rejects, archived }) => {
      const test = setUp();
      if (rejects) {
        test.archived.set = () => Promise.reject(new Error('disk full'));
      }

      const writing = test.chat.setArchived('host-a', true);
      expect(emittedOf(test, 'sessionArchived')).toEqual([]);
      await writing.catch(() => undefined);

      expect(emittedOf(test, 'sessionArchived')).toEqual(
        archived.map((flag) => ({ hostSessionId: 'host-a', archived: flag })),
      );
      if (rejects) {
        await expect(writing).rejects.toThrow('disk full');
      }
    },
  );
});

describe('createChatSessions message and turn events', () => {
  type Started = Awaited<ReturnType<typeof started>>;
  const MESSAGE: UserMessage = { text: 'hi', images: [] };
  const queueOne = (test: Started) => {
    test.activity('working');
    void test.chat.send(ROW_ID, MESSAGE);
  };

  it.each<{
    case: string;
    queue: (test: Started) => void;
    write: (test: Started) => void;
    written: number;
  }>([
    {
      case: 'idle send',
      queue: () => undefined,
      write: (test) => void test.chat.send(ROW_ID, MESSAGE),
      written: 1,
    },
    {
      case: 'queued then written',
      queue: queueOne,
      write: (test) => test.activity('idle'),
      written: 1,
    },
    {
      case: 'send now',
      queue: queueOne,
      write: (test) => test.chat.sendNow(ROW_ID, 'queued-1'),
      written: 1,
    },
    {
      case: 'throwing write',
      queue: (test) => {
        queueOne(test);
        test.process.ended = true;
      },
      write: (test) => test.chat.sendNow(ROW_ID, 'queued-1'),
      written: 0,
    },
  ])(
    'messageSent_RowQueuedThenWritten_FiresAtWrite ($case)',
    async ({ queue, write, written }) => {
      const test = await started();

      queue(test);
      await flush();
      expect(emittedOf(test, 'messageSent')).toEqual([]);

      write(test);
      await flush();

      expect(emittedOf(test, 'messageSent')).toEqual(
        Array.from({ length: written }, () => ({
          sessionId: ROW_ID,
          entryId: expect.any(String),
        })),
      );
    },
  );

  it.each([
    { case: "the row's first process", exits: 0 },
    { case: "the row's second process", exits: 1 },
  ])('messageSent_EntryId_NamesTheRowsEntry ($case)', async ({ exits }) => {
    const test = await started();
    for (let exit = 0; exit < exits; exit += 1) {
      test.process.events.ended({ code: 0, error: null });
    }

    await test.chat.send(ROW_ID, MESSAGE);
    await flush();

    const [{ entryId }] = emittedOf(test, 'messageSent') as {
      entryId: string;
    }[];
    expect(test.chat.sessions()[0].entries.map(({ id }) => id)).toContain(
      entryId,
    );
  });

  // Each turn event, with the row's activity and clock as a listener reads them.
  function turnEventsHeard(test: ReturnType<typeof setUp>) {
    const heard: unknown[] = [];
    test.setOnEmit(({ event, data }) => {
      if (event === 'turnStarted' || event === 'turnFinished') {
        const { activity, activeTime } = test.chat.sessions()[0];
        heard.push({ event, data, activity, activeTime });
      }
    });
    return heard;
  }

  const startedHeard = (turn: number, activeTime: ActiveTime) => ({
    event: 'turnStarted',
    data: { sessionId: ROW_ID, turn },
    activity: 'working',
    activeTime,
  });
  const finishedHeard = (
    how: 'idle' | 'rested',
    turn: number,
    activeTime: ActiveTime,
    stopped = false,
  ) => ({
    event: 'turnFinished',
    data: {
      sessionId: ROW_ID,
      how,
      turn,
      stopped,
      compactionOnly: false,
      mailOnly: false,
      mailTurnReply: null,
      mailIds: [],
    },
    activity: 'idle',
    activeTime,
  });

  it.each<{ case: string; act: (test: Started) => void; rest: unknown[] }>([
    {
      case: 'start and idle',
      act: (test) => test.activity('idle'),
      rest: [finishedHeard('idle', 1, { totalMs: 3000, since: null })],
    },
    {
      case: 'waiting then idle',
      act: (test) => {
        test.activity('waiting');
        test.activity('idle');
      },
      rest: [finishedHeard('idle', 1, { totalMs: 3000, since: null })],
    },
    {
      case: 'rest, the process exiting mid-turn',
      act: (test) => test.process.events.ended({ code: 1, error: 'gone' }),
      rest: [finishedHeard('rested', 1, { totalMs: 3000, since: null })],
    },
    {
      case: 'stop all, then the exit',
      act: (test) => {
        test.chat.stopAll();
        test.activity('idle');
        test.process.events.ended({ code: 0, error: null });
      },
      rest: [finishedHeard('idle', 1, { totalMs: 3000, since: null })],
    },
    {
      case: '/clear mid-turn',
      act: (test) => test.chat.clear(ROW_ID),
      rest: [finishedHeard('rested', 1, { totalMs: 3000, since: null })],
    },
    {
      case: 'an interrupt, then idle',
      act: (test) => {
        test.chat.interrupt(ROW_ID);
        test.activity('idle');
      },
      rest: [finishedHeard('idle', 1, { totalMs: 3000, since: null }, true)],
    },
    {
      case: 'an interrupt, then the exit',
      act: (test) => {
        test.chat.interrupt(ROW_ID);
        test.process.events.ended({ code: 1, error: 'gone' });
      },
      rest: [finishedHeard('rested', 1, { totalMs: 3000, since: null })],
    },
    {
      case: 'an interrupted turn, then a turn of its own',
      act: (test) => {
        test.chat.interrupt(ROW_ID);
        test.activity('idle');
        test.activity('working');
        test.activity('idle');
      },
      rest: [
        finishedHeard('idle', 1, { totalMs: 3000, since: null }, true),
        startedHeard(2, { totalMs: 3000, since: 5000 }),
        finishedHeard('idle', 2, { totalMs: 3000, since: null }),
      ],
    },
    {
      case: 'an interrupt while idle, then a turn',
      act: (test) => {
        test.activity('idle');
        test.chat.interrupt(ROW_ID);
        test.activity('working');
        test.activity('idle');
      },
      rest: [
        finishedHeard('idle', 1, { totalMs: 3000, since: null }),
        startedHeard(2, { totalMs: 3000, since: 5000 }),
        finishedHeard('idle', 2, { totalMs: 3000, since: null }),
      ],
    },
    {
      case: 'two turns',
      act: (test) => {
        test.activity('idle');
        test.activity('working');
        test.activity('idle');
      },
      rest: [
        finishedHeard('idle', 1, { totalMs: 3000, since: null }),
        startedHeard(2, { totalMs: 3000, since: 5000 }),
        finishedHeard('idle', 2, { totalMs: 3000, since: null }),
      ],
    },
    {
      case: 'rested',
      act: (test) => {
        test.activity('idle');
        test.activity('working');
        test.process.events.ended({ code: 1, error: 'gone' });
      },
      rest: [
        finishedHeard('idle', 1, { totalMs: 3000, since: null }),
        startedHeard(2, { totalMs: 3000, since: 5000 }),
        finishedHeard('rested', 2, { totalMs: 3000, since: null }),
      ],
    },
    {
      case: 'idle with background work running',
      act: (test) => {
        test.process.events.agentEvent({
          type: 'taskStarted',
          at: 5000,
          taskId: 'task-1',
          agentId: MAIN_AGENT_ID,
          description: 'server',
          command: null,
          background: true,
        });
        test.activity('idle');
      },
      rest: [finishedHeard('idle', 1, { totalMs: 0, since: 2000 })],
    },
    {
      case: 'the user looking at the row',
      act: (test) => {
        test.setFocused(true);
        test.setSelected(ROW_ID);
        test.activity('idle');
      },
      rest: [finishedHeard('idle', 1, { totalMs: 3000, since: null })],
    },
  ])(
    'turnEvents_ActivityCrossesIdle_FireOncePerCrossing ($case)',
    async ({ act, rest }) => {
      const test = await started();
      const heard = turnEventsHeard(test);

      test.setNow(2000);
      test.activity('working');
      test.setNow(5000);
      act(test);
      await flush();

      expect(heard).toEqual([
        startedHeard(1, { totalMs: 0, since: 2000 }),
        ...rest,
      ]);
    },
  );

  it.each<{
    case: string;
    script: Parameters<ReturnType<typeof setUp>['harness']['scriptAttach']>[1];
  }>([
    {
      case: 'a replayed turn that ran and ended',
      script: {
        outcome: 'process',
        replay: (events) => {
          events.activity('working');
          events.activity('idle');
        },
      },
    },
    {
      case: 'a replayed turn the replayed exit ended',
      script: {
        outcome: 'process',
        replay: (events) => {
          events.activity('working');
          events.ended({ code: 0, error: null });
        },
      },
    },
    { case: 'an attach finding no process', script: { outcome: 'null' } },
    {
      case: 'an attach that rejects',
      script: { outcome: 'reject', message: 'host gone' },
    },
  ])('turnEvents_Attach_FireNothing ($case)', async ({ script }) => {
    const test = setUp();
    const heard = turnEventsHeard(test);
    test.harness.scriptAttach('p1', script);

    restoreOne(test, hostedRecord(), [hostedP1()]);
    await flush();

    expect(heard).toEqual([]);
  });

  it('turnEvents_ReplayEndsWorking_TheLiveIdleFiresTheFinish', async () => {
    const test = setUp();
    test.harness.scriptAttach('p1', {
      outcome: 'process',
      replay: (events) => events.activity('working'),
    });
    restoreOne(test, hostedRecord(), [hostedP1()]);
    await flush();
    expect(emittedOf(test, 'turnStarted')).toEqual([]);

    test.harness.processes[0].events.activity('idle');

    expect(emittedOf(test, 'turnFinished')).toEqual([
      {
        sessionId: test.chat.sessions()[0].sessionId,
        how: 'idle',
        turn: 1,
        stopped: false,
        compactionOnly: false,
        mailOnly: false,
        mailTurnReply: null,
        mailIds: [],
      },
    ]);
  });

  // Breaks if a relaunch's replayed crossing does not count toward the turn
  // number, or a re-attach's replay counts turns already counted live.
  it.each<{
    given: string;
    arrange(): Promise<{
      test: ReturnType<typeof setUp>;
      events: AgentProcessEvents;
    }>;
    turn: number;
  }>([
    {
      given: 'a relaunch replays one turn',
      arrange: async () => {
        const test = setUp();
        test.harness.scriptAttach('p1', {
          outcome: 'process',
          replay: (events) => {
            events.activity('working');
            events.activity('idle');
          },
        });
        restoreOne(test, hostedRecord(), [hostedP1()]);
        await flush();
        return { test, events: test.harness.processes[0].events };
      },
      turn: 2,
    },
    {
      given: 'the harness left after two turns and its return replays them',
      arrange: async () => {
        const test = await resumedOnFake();
        const runTwoTurns = (events: AgentProcessEvents) => {
          for (let turn = 0; turn < 2; turn += 1) {
            events.activity('working');
            events.activity('idle');
          }
        };
        runTwoTurns(test.process.events);
        const { processId } = test.process.request;
        test.leave(FAKE_HARNESS_ID);
        test.sessionHost.setList([
          { id: processId, startedAt: 5000, running: true, current: true },
        ]);
        test.harness.scriptAttach(processId, {
          outcome: 'process',
          replay: runTwoTurns,
        });
        test.register(test.harness);
        await test.chat.harnessReturned(FAKE_HARNESS_ID);
        await flush();
        return { test, events: attachedOf(test)[0].events };
      },
      turn: 3,
    },
    ...[0, 1].map((failedTurns) => ({
      given: `a failed attach replays ${failedTurns} of the process's two turns, then a send's attach replays both and runs its own`,
      arrange: async () => {
        const test = setUp();
        const runTurns = (events: AgentProcessEvents, turns: number) => {
          for (let turn = 0; turn < turns; turn += 1) {
            events.activity('working');
            events.activity('idle');
          }
        };
        test.harness.scriptAttach('p1', {
          outcome: 'reject',
          message: 'defs failed',
          replay: (events) => runTurns(events, failedTurns),
        });
        restoreOne(test, hostedRecord({ sent: true }), [hostedP1()]);
        await flush();
        test.sessionHost.setList([hostedP1()]);
        test.harness.scriptAttach('p1', {
          outcome: 'process',
          replay: (events) => runTurns(events, 2),
        });
        await test.chat.send(ROW_ID, { text: 'c', images: [] });
        await flush();
        return { test, events: attachedOf(test)[0].events };
      },
      turn: 4,
    })),
  ])(
    'turnEvents_ReplayedTurns_NumberTheFirstLiveTurn: $given',
    async ({ arrange, turn }) => {
      const { test, events } = await arrange();

      events.activity('working');

      expect(emittedOf(test, 'turnStarted').at(-1)).toEqual({
        sessionId: test.chat.sessions()[0].sessionId,
        turn,
      });
    },
  );
});

describe('createChatSessions resume sections', () => {
  const START = {
    projectDir: PROJECT_DIR,
    harness: FAKE_HARNESS_ID,
    profile: 'personal',
    role: null,
  };

  function rowFor(hostSessionId: string) {
    return {
      hostSessionId,
      projectDir: PROJECT_DIR,
      profile: 'personal',
      title: `title of ${hostSessionId}`,
      at: 1000,
    };
  }

  // The ids among `hostSessionIds` a section's `isResumable` answers true for.
  async function resumableAmong(
    test: ReturnType<typeof setUp>,
    hostSessionIds: string[],
  ) {
    const section = test.chat.addResumeSection({
      title: 'probe',
      rows: (isResumable) =>
        Promise.resolve(hostSessionIds.filter(isResumable).map(rowFor)),
    });
    const answers = await test.chat.resumeSections();
    section.dispose();
    return answers.flatMap((answer) =>
      answer.rows.map((row) => row.hostSessionId),
    );
  }

  it.each([
    {
      given: 'one held, one archived and one free session',
      arrange: async (test: ReturnType<typeof setUp>) => {
        await test.chat.start(START);
        await flush();
        await test.archived.set('host-archived', true);
      },
      ids: ['fake-session-1', 'host-archived', 'host-free'],
      resumable: ['host-free'],
    },
    {
      given: 'a session open on a row chat does not hold',
      arrange: (test: ReturnType<typeof setUp>) => {
        test.chat.recordOpenHostId(connected('row-9', 'host-relay'));
      },
      ids: ['host-relay', 'host-free'],
      resumable: ['host-free'],
    },
    {
      given: 'a row /clear moved to a new host id',
      arrange: async (test: ReturnType<typeof setUp>) => {
        await test.chat.start(START);
        await flush();
        test.chat.recordOpenHostId(connected(ROW_ID, 'fake-session-1'));
        await test.chat.clear(ROW_ID);
        await flush();
      },
      ids: ['fake-session-1', 'fake-session-2'],
      resumable: ['fake-session-1'],
    },
    {
      given: 'an unreadable archived file',
      arrange: (test: ReturnType<typeof setUp>) =>
        test.data.write(ARCHIVED_SESSIONS_FILE, '["host-archived"'),
      ids: ['host-archived', 'host-free'],
      resumable: ['host-archived', 'host-free'],
      logsUnreadable: true,
    },
  ])(
    'resumeSections_IsResumable_FollowsHeldArchivedAndOpen given $given',
    async ({ arrange, ids, resumable, logsUnreadable = false }) => {
      const test = setUp();
      await arrange(test);

      expect(await resumableAmong(test, ids)).toEqual(resumable);
      expect(
        test.logged.some((line) => line.includes(ARCHIVED_SESSIONS_FILE)),
      ).toBe(logsUnreadable);
    },
  );

  it.each([
    {
      failure: 'rejects',
      rows: () => Promise.reject(new Error('boom')),
    },
    {
      failure: 'throws at the call',
      rows: () => {
        throw new Error('boom');
      },
    },
  ])(
    'resumeSections_SectionFails_KeepsTheOthers when rows $failure',
    async ({ rows }) => {
      const test = setUp();
      const row = rowFor('host-a');
      test.chat.addResumeSection({ title: 'broken', rows });
      test.chat.addResumeSection({
        title: 'whole',
        rows: () => Promise.resolve([row]),
      });

      expect(await test.chat.resumeSections()).toEqual([
        { title: 'whole', rows: [row] },
      ]);
      expect(test.logged).toContainEqual(expect.stringMatching(/broken.*boom/));
    },
  );

  it.each([
    {
      given: 'a row closed',
      clears: false,
      ids: ['fake-session-1'],
      whileEnding: [],
    },
    {
      given: 'a row /clear moved to a new host id, then closed',
      clears: true,
      ids: ['fake-session-1', 'fake-session-2'],
      whileEnding: ['fake-session-1'],
    },
  ])(
    'isResumable_JustClosedRowEnding_IsFalseUntilEnded given $given',
    async ({ clears, ids, whileEnding }) => {
      const test = setUp();
      await test.chat.start(START);
      await flush();
      test.chat.recordOpenHostId(connected(ROW_ID, 'fake-session-1'));
      if (clears) {
        await test.chat.clear(ROW_ID);
        test.chat.recordOpenHostId(connected(ROW_ID, 'fake-session-2'));
        await flush();
      }
      test.harness.holdEnd();

      test.chat.closed(ROW_ID, 'user');
      expect(await resumableAmong(test, ids)).toEqual(whileEnding);

      test.chat.sessionEnded(ROW_ID);
      expect(await resumableAmong(test, ids)).toEqual(ids);
    },
  );

  it('resumeSections_CarriedAway_NotResumable', async () => {
    const test = setUp();
    await test.carried.swapDone(carriedSwap('host-a', 'host-b'));
    await test.carried.swapDone(carriedSwap('host-b', 'host-c'));

    expect(await resumableAmong(test, ['host-a', 'host-b', 'host-c'])).toEqual([
      'host-c',
    ]);
  });

  it('resumeSections_ClearedAfterASwap_StillListed', async () => {
    const test = setUp();
    await test.chat.start(START);
    await flush();
    await test.carried.swapDone(carriedSwap('host-a', 'fake-session-1'));
    test.chat.recordOpenHostId(connected(ROW_ID, 'fake-session-1'));
    await test.chat.clear(ROW_ID);
    await flush();

    expect(
      await resumableAmong(test, [
        'host-a',
        'fake-session-1',
        'fake-session-2',
      ]),
    ).toEqual(['fake-session-1']);
  });

  it('resumeSections_NoRows_LeavesSectionOut', async () => {
    const test = setUp();
    const slow = rowFor('host-slow');
    const quick = rowFor('host-quick');
    test.chat.addResumeSection({
      title: 'slow',
      rows: async () => {
        await flush();
        return [slow];
      },
    });
    test.chat.addResumeSection({
      title: 'empty',
      rows: () => Promise.resolve([]),
    });
    test.chat.addResumeSection({
      title: 'quick',
      rows: () => Promise.resolve([quick]),
    });

    expect(await test.chat.resumeSections()).toEqual([
      { title: 'slow', rows: [slow] },
      { title: 'quick', rows: [quick] },
    ]);
  });

  it('resumeSections_LaterSection_RefusesSessionsAnEarlierOneListed', async () => {
    const test = setUp();
    const ids = ['host-a', 'host-b', 'host-c'];
    test.chat.addResumeSection({
      title: 'first',
      rows: () => Promise.resolve([rowFor('host-b')]),
    });
    test.chat.addResumeSection({
      title: 'capped',
      rows: (isResumable) =>
        Promise.resolve(ids.filter(isResumable).slice(-2).map(rowFor)),
    });

    expect(await test.chat.resumeSections()).toEqual([
      { title: 'first', rows: [rowFor('host-b')] },
      { title: 'capped', rows: [rowFor('host-a'), rowFor('host-c')] },
    ]);
  });
});

describe('createChatSessions queue order', () => {
  it('sendNow_FreshRowObject_KeepsQueuePlace', async () => {
    const test = await started();
    const [first, second] = queueTwo(test);

    test.chat.sendNow(ROW_ID, test.chat.sessions()[0].queued[1].id);
    test.process.events.ended({ code: 0, error: null });

    expect(test.sentReturned()).toEqual([
      { sessionId: ROW_ID, messages: [first, second] },
    ]);
  });

  it.each([
    { case: 'WriteLands', firstText: 'first', stillQueued: ['second'] },
    {
      case: 'WriteThrows',
      firstText: REFUSED_TEXT,
      stillQueued: [REFUSED_TEXT, 'second'],
    },
  ])(
    'writeNextQueued_RowLeavesQueue_KeepsOrderForWrite: $case',
    async ({ firstText, stillQueued }) => {
      const test = await startedRefusing();
      const first = { text: firstText, images: [] };
      const second = { text: 'second', images: [] };
      test.activity('working');
      void test.chat.send(ROW_ID, first);
      void test.chat.send(ROW_ID, second);

      test.activity('idle');

      expect(test.chat.sessions()[0].queued.map((row) => row.text)).toEqual(
        stillQueued,
      );
      test.process.events.ended({ code: 0, error: null });
      expect(test.sentReturned()).toEqual([
        { sessionId: ROW_ID, messages: [first, second] },
      ]);
    },
  );
});

describe('createChatSessions restored entries', () => {
  it('restore_ReplayThenHistory_LandInOrder', async () => {
    const test = setUp();
    test.harness.scriptAttach('p1', {
      outcome: 'process',
      turns: 0,
      replay: (events) =>
        events.entry(assistant('replayed', 'from the replay')),
    });
    restoreOne(
      test,
      record(PAST_ONE.sessionId, { sent: true, processId: 'p1' }),
      [hostedP1({ startedAt: Number.MAX_SAFE_INTEGER })],
    );
    await flush();

    await test.chat.loadHistory(ROW_ID);

    const [replaced] = test.sent('entries');
    expect(test.sent('entries')).toHaveLength(1);
    expect(replaced.entries.length).toBeGreaterThan(1);
    expect(replaced.entries.at(-1)?.id).toBe('replayed');
    expect(test.chat.sessions()[0].entries).toEqual(replaced.entries);
  });
});

const NEW_GAMES: ChatProject = {
  kind: 'pool',
  name: 'New Games',
  pool: 'ng',
  profile: 'work',
};
const AI_DEV: ChatProject = {
  kind: 'folder',
  name: 'AI Dev',
  folder: '~/ai-dev',
  profile: null,
};
const CLONES = { ng: ['/pool/ng-1', '/pool/ng-2'] };

// A pool provider whose clones are `folders`.
function fakePoolProvider(folders: Record<string, string[]>): PoolProvider {
  return { folders: (pool) => folders[pool] ?? [] };
}

describe('createChatSessions projects', () => {
  it('start_folderProject_StartsInTheExpandedFolder', async () => {
    const test = setUp({
      projects: [AI_DEV],
      poolProvider: fakePoolProvider(CLONES),
    });

    await test.chat.start({
      harness: FAKE_HARNESS_ID,
      project: 'AI Dev',
      profile: 'personal',
      role: null,
    });
    await flush();

    expect(test.opened[0].projectDir).toBe('/home/me/ai-dev');
    expect(test.harness.processes[0].request.projectDir).toBe(
      '/home/me/ai-dev',
    );
  });

  it.each([
    {
      name: 'an unknown project names the known ones',
      projects: [NEW_GAMES, AI_DEV],
      folders: CLONES,
      project: 'Nope',
      profile: 'work',
      fragment: 'New Games, AI Dev',
    },
    {
      name: 'an unknown project with none set',
      projects: [],
      folders: CLONES,
      project: 'Nope',
      profile: 'work',
      fragment: 'Projects: none',
    },
    {
      name: 'no provider registered',
      projects: [NEW_GAMES],
      folders: null,
      project: 'New Games',
      profile: 'work',
      fragment: 'No Unity pool provider',
    },
    {
      name: 'a pool with no clones',
      projects: [NEW_GAMES],
      folders: {},
      project: 'New Games',
      profile: 'work',
      fragment: 'Pool "ng" has no clones',
    },
  ])(
    'start_RejectedTarget_ThrowsAndOpensNothing: $name',
    async ({ projects, folders, project, profile, fragment }) => {
      const test = setUp({
        projects,
        poolProvider: folders === null ? null : fakePoolProvider(folders),
      });

      await expect(
        test.chat.start({
          harness: FAKE_HARNESS_ID,
          project,
          profile,
          role: null,
        }),
      ).rejects.toThrow(fragment);
      expect(test.opened).toEqual([]);
    },
  );

  // Breaks if a project's own profile limits a start again, in place of being
  // only the start prompt's default.
  it('start_ProfileOtherThanTheProjects_StartsUnderIt', async () => {
    const test = setUp({
      projects: [{ ...AI_DEV, profile: 'work' }],
      poolProvider: fakePoolProvider(CLONES),
    });

    await test.chat.start({
      harness: FAKE_HARNESS_ID,
      project: 'AI Dev',
      profile: 'personal',
      role: null,
    });
    await flush();

    expect(test.opened[0].projectDir).toBe('/home/me/ai-dev');
    expect(test.chat.sessions()[0].profile).toBe('personal');
  });

  // Breaks if a pool project's start waits on a clone claim again, or opens
  // anywhere but the pool's lowest-numbered clone.
  it('start_PoolProject_StartsInTheLowestCloneAtOnce', async () => {
    const test = setUp({
      projects: [NEW_GAMES],
      poolProvider: fakePoolProvider(CLONES),
    });
    test.chat.restore(NOTHING_SAVED, []);

    const rowId = await test.chat.start({
      harness: FAKE_HARNESS_ID,
      project: 'New Games',
      profile: 'work',
      role: null,
    });
    await flush();

    expect(rowId).toBe(ROW_ID);
    expect(test.opened[0].projectDir).toBe('/pool/ng-1');
    expect(test.openOptions).toEqual([{ select: true }]);
    const { request } = test.harness.processes[0];
    expect([request.projectDir, request.sessionId]).toEqual([
      '/pool/ng-1',
      null,
    ]);
    expect(noticesOf(test)).toEqual([]);
    expect(
      emittedOf(test, 'sessionOpened').map(({ projectDir, origin }) => ({
        projectDir,
        origin,
      })),
    ).toEqual([{ projectDir: '/pool/ng-1', origin: 'new' }]);
    expect(
      test.saved.last()?.sessions.map((saved) => saved.projectDir),
    ).toEqual(['/pool/ng-1']);
    expect(await test.data.stat(RECENT_FOLDERS_FILE)).toBeNull();
  });

  it('launch_PoolProject_SendsTheFirstMessageAtOnce', async () => {
    const message: UserMessage = { text: 'fix the chip', images: [] };
    const test = setUp({
      projects: [NEW_GAMES],
      poolProvider: fakePoolProvider(CLONES),
    });
    test.chat.restore(NOTHING_SAVED, []);

    await test.chat.launch({ project: 'New Games', profile: 'work', message });
    await flush();

    expect(test.openOptions).toEqual([{ select: false }]);
    expect(test.harness.processes[0].request.projectDir).toBe('/pool/ng-1');
    expect(test.harness.processes[0].calls).toEqual([sendCall(message)]);
    expect(
      emittedOf(test, 'sessionOpened').map((opened) => opened.origin),
    ).toEqual(['launched']);
  });

  const ONE = PAST_ONE.sessionId;
  const TWO = PAST_TWO.sessionId;

  it.each([
    {
      name: 'a pool’s clones, newest first across them',
      project: 'New Games',
      listed: ['/pool/ng-1', '/pool/ng-2'],
      rows: [
        [ONE, '/pool/ng-1'],
        [ONE, '/pool/ng-2'],
        [TWO, '/pool/ng-1'],
        [TWO, '/pool/ng-2'],
      ],
    },
    {
      name: "a folder project's expanded folder",
      project: 'AI Dev',
      listed: ['/home/me/ai-dev'],
      rows: [
        [ONE, '/home/me/ai-dev'],
        [TWO, '/home/me/ai-dev'],
      ],
    },
  ])(
    'projectPastSessions_MergesEveryCoveredFolder: $name',
    async ({ project, listed, rows }) => {
      const test = setUp({
        projects: [NEW_GAMES, AI_DEV],
        poolProvider: fakePoolProvider(CLONES),
      });

      const found = await test.chat.projectPastSessions(project, 'personal');

      expect(
        test.harness.pastSessionCalls.map((call) => call.projectDir),
      ).toEqual(listed);
      expect(found.map((row) => [row.hostSessionId, row.projectDir])).toEqual(
        rows,
      );
    },
  );

  it('projectPastSessions_UnknownProject_Rejects', async () => {
    const test = setUp({ projects: [NEW_GAMES] });

    await expect(
      test.chat.projectPastSessions('Nope', 'personal'),
    ).rejects.toThrow('Unknown project');
  });
});

describe('createChatSessions host session ids', () => {
  const START = {
    projectDir: PROJECT_DIR,
    harness: FAKE_HARNESS_ID,
    profile: 'personal',
    role: null,
  };

  // Breaks if a new row starts under an id chat made up, or fires
  // `sessionOpened` or saves before its harness reports the id.
  it('startNew_NewSession_StartsWithNullAndAdoptsReportedId', async () => {
    const test = setUp();
    test.chat.restore(NOTHING_SAVED, []);

    void test.chat.start(START);
    for (const turn of turnsUntilProcesses(test.harness.processes, 1)) {
      await turn;
    }

    expect(test.harness.processes[0].request.sessionId).toBeNull();
    expect(test.chat.hostSessionIdOf(ROW_ID)).toBeNull();
    expect(emittedOf(test, 'sessionOpened')).toEqual([]);

    await flush();

    expect(test.hostIdChanges).toEqual(['fake-session-1']);
    expect(test.chat.hostSessionIdOf(ROW_ID)).toBe('fake-session-1');
    expect(emittedOf(test, 'sessionOpened')).toEqual([
      expect.objectContaining({
        sessionId: ROW_ID,
        hostSessionId: 'fake-session-1',
        origin: 'new',
      }),
    ]);
    expect(
      test.saved.last()?.sessions.map((saved) => saved.hostSessionId),
    ).toEqual(['fake-session-1']);
  });

  // Breaks if a known conversation's process id stops starting with its host
  // id, or a clear's fresh process takes the old conversation's.
  it.each([
    {
      given: 'a restored row with a known host id',
      act: async (test: ReturnType<typeof setUp>) => {
        test.chat.restore(
          {
            sessions: [record('host-b', { rowId: 'kept-row' })],
            selectedHostSessionId: null,
          },
          [],
        );
        await test.chat.send('kept-row', IDLE_SEND);
      },
      processIds: ['host-b-1-1000'],
    },
    {
      given: 'a cleared row',
      act: async (test: ReturnType<typeof setUp>) => {
        await test.chat.start(START);
        await flush();
        await test.chat.clear(ROW_ID);
      },
      processIds: ['row-1-1-1000', 'row-1-2-1000'],
    },
  ])(
    'startProcess_ProcessId_Cases given $given',
    async ({ act, processIds }) => {
      const test = setUp({ keptRowIds: ['kept-row'] });

      await act(test);

      expect(
        test.harness.processes.map((process) => process.request.processId),
      ).toEqual(processIds);
    },
  );

  // Breaks if a row that was never sent a message restarts as a new
  // conversation instead of under the id its harness reported.
  it('restart_NeverSentRow_PassesKnownHostId', async () => {
    const test = await started();
    test.process.events.ended({ code: 0, error: null });

    await test.chat.send(ROW_ID, IDLE_SEND);
    await flush();

    expect(test.harness.processes[1].request).toMatchObject({
      sessionId: 'fake-session-1',
      resume: false,
    });
    expect(test.hostIdChanges).toEqual(['fake-session-1']);
  });

  // Breaks if a clear names the new conversation itself, or fires
  // `sessionCleared` before the fresh process reports its id.
  it('clear_FreshProcess_StartsWithNullAndFiresClearedOnReport', async () => {
    const test = await started();

    void test.chat.clear(ROW_ID);
    for (const turn of turnsUntilProcesses(test.harness.processes, 2)) {
      await turn;
    }

    expect(test.harness.processes[1].request.sessionId).toBeNull();
    expect(test.chat.hostSessionIdOf(ROW_ID)).toBe('fake-session-1');
    expect(emittedOf(test, 'sessionCleared')).toEqual([]);

    await flush();

    expect(test.chat.hostSessionIdOf(ROW_ID)).toBe('fake-session-2');
    expect(emittedOf(test, 'sessionCleared')).toEqual([
      expect.objectContaining({
        oldHostSessionId: 'fake-session-1',
        newHostSessionId: 'fake-session-2',
      }),
    ]);
  });

  // Breaks if a reported id another row holds moves the row anyway, or
  // fires `sessionOpened` for it.
  it('adoptHostId_IdHeldElsewhere_LogsAndKeepsRow', async () => {
    const test = setUp();
    test.refuseHostId('fake-session-1');

    await test.chat.start(START);
    await flush();

    expect(test.logged).toContain(
      `session ${ROW_ID} not moved to host fake-session-1: host fake-session-1 is held by another row`,
    );
    expect(test.chat.hostSessionIdOf(ROW_ID)).toBeNull();
    expect(test.chat.sessions()).toHaveLength(1);
    expect(emittedOf(test, 'sessionOpened')).toEqual([]);
  });

  // Breaks if a send gate runs for a row with no host id to name.
  it('sendGate_NoHostId_NotRun', async () => {
    const test = setUp();
    const inputs: SendGateInput[] = [];
    test.chat.addSendGate((input) => {
      inputs.push(input);
      return null;
    });
    void test.chat.start(START);
    for (const turn of turnsUntilProcesses(test.harness.processes, 1)) {
      await turn;
    }

    await test.chat.send(ROW_ID, IDLE_SEND);

    expect(inputs).toEqual([]);
  });

  it.each([
    {
      given: 'a row with a known host id',
      settle: (test: ReturnType<typeof setUp>) => {
        test.chat.restore(
          { sessions: [record('host-a')], selectedHostSessionId: null },
          [],
        );
        return test.chat.hostSessionIdSettled(ROW_ID);
      },
      settles: 'host-a',
    },
    {
      given: 'a new row once its harness reports',
      settle: async (test: ReturnType<typeof setUp>) => {
        await test.chat.start(START);
        return test.chat.hostSessionIdSettled(ROW_ID);
      },
      settles: 'fake-session-1',
    },
    {
      given: 'a cleared row once its fresh process reports',
      settle: async (test: ReturnType<typeof setUp>) => {
        await test.chat.start(START);
        await flush();
        await test.chat.clear(ROW_ID);
        return test.chat.hostSessionIdSettled(ROW_ID);
      },
      settles: 'fake-session-2',
    },
    {
      given: 'a row its process moves after an id another session holds',
      settle: async (test: ReturnType<typeof setUp>) => {
        test.refuseHostId('fake-session-1');
        await test.chat.start(START);
        await flush();
        test.harness.processes[0].events.sessionId('fake-session-9');
        return test.chat.hostSessionIdSettled(ROW_ID);
      },
      settles: 'fake-session-9',
    },
    {
      given: 'a call before a new process reports, after a refused id',
      settle: async (test: ReturnType<typeof setUp>) => {
        test.refuseHostId('fake-session-1');
        await test.chat.start(START);
        await flush();
        void test.chat.clear(ROW_ID);
        for (const turn of turnsUntilProcesses(test.harness.processes, 2)) {
          await turn;
        }
        return test.chat.hostSessionIdSettled(ROW_ID);
      },
      settles: 'fake-session-2',
    },
  ])(
    'hostSessionIdSettled_Cases resolve given $given',
    async ({ settle, settles }) => {
      const test = setUp();

      await expect(settle(test)).resolves.toBe(settles);
    },
  );

  it.each([
    {
      given: 'a row chat does not hold',
      settle: (test: ReturnType<typeof setUp>) =>
        test.chat.hostSessionIdSettled('row-9'),
      rejects: 'chat holds no session row-9',
    },
    {
      given: 'a new row closed before its harness reports',
      settle: async (test: ReturnType<typeof setUp>) => {
        void test.chat.start(START);
        for (const turn of turnsUntilProcesses(test.harness.processes, 1)) {
          await turn;
        }
        const settling = test.chat.hostSessionIdSettled(ROW_ID);
        test.chat.closed(ROW_ID, 'user');
        return settling;
      },
      rejects: `session ${ROW_ID} closed before its harness reported a session id`,
    },
    {
      given: 'a new row whose process ends before its harness reports',
      settle: async (test: ReturnType<typeof setUp>) => {
        void test.chat.start(START);
        for (const turn of turnsUntilProcesses(test.harness.processes, 1)) {
          await turn;
        }
        const settling = test.chat.hostSessionIdSettled(ROW_ID);
        test.harness.processes[0].events.ended({ code: 1, error: null });
        return settling;
      },
      rejects: `session ${ROW_ID} ended before its harness reported a session id`,
    },
    {
      given: 'a new row whose harness reports an id another session holds',
      settle: async (test: ReturnType<typeof setUp>) => {
        test.refuseHostId('fake-session-1');
        void test.chat.start(START);
        for (const turn of turnsUntilProcesses(test.harness.processes, 1)) {
          await turn;
        }
        return test.chat.hostSessionIdSettled(ROW_ID);
      },
      rejects: `session ${ROW_ID} not moved to host fake-session-1: host fake-session-1 is held by another row`,
    },
    {
      given: 'a cleared row whose fresh process ends before it reports',
      settle: async (test: ReturnType<typeof setUp>) => {
        await test.chat.start(START);
        await flush();
        void test.chat.clear(ROW_ID);
        for (const turn of turnsUntilProcesses(test.harness.processes, 2)) {
          await turn;
        }
        const settling = test.chat.hostSessionIdSettled(ROW_ID);
        test.harness.processes[1].events.ended({ code: 1, error: null });
        return settling;
      },
      rejects: `session ${ROW_ID} ended before its harness reported a session id`,
    },
    {
      given: 'detachAll while it waits',
      settle: async (test: ReturnType<typeof setUp>) => {
        void test.chat.start(START);
        for (const turn of turnsUntilProcesses(test.harness.processes, 1)) {
          await turn;
        }
        const settling = test.chat.hostSessionIdSettled(ROW_ID);
        void test.chat.detachAll();
        return settling;
      },
      rejects: `session ${ROW_ID} not settled: chat is stopping`,
    },
    {
      given: 'a call after its harness reported an id another session holds',
      settle: async (test: ReturnType<typeof setUp>) => {
        test.refuseHostId('fake-session-1');
        await test.chat.start(START);
        await flush();
        return test.chat.hostSessionIdSettled(ROW_ID);
      },
      rejects: `session ${ROW_ID} not moved to host fake-session-1: host fake-session-1 is held by another row`,
    },
    {
      given: 'a call after detachAll that would wait',
      settle: async (test: ReturnType<typeof setUp>) => {
        void test.chat.start(START);
        for (const turn of turnsUntilProcesses(test.harness.processes, 1)) {
          await turn;
        }
        void test.chat.detachAll();
        return test.chat.hostSessionIdSettled(ROW_ID);
      },
      rejects: `session ${ROW_ID} not settled: chat is stopping`,
    },
  ])(
    'hostSessionIdSettled_Cases reject given $given',
    async ({ settle, rejects }) => {
      const test = setUp();

      await expect(settle(test)).rejects.toThrow(rejects);
    },
  );

  // Breaks if the selection is kept by host id again, which a new row lacks
  // when it is selected.
  it('snapshot_SelectedNewRow_SavedByRowOnceIdArrives', async () => {
    const test = setUp();
    test.chat.restore(NOTHING_SAVED, []);

    void test.chat.start(START);
    for (const turn of turnsUntilProcesses(test.harness.processes, 1)) {
      await turn;
    }
    expect(test.saved.last()?.selectedHostSessionId ?? null).toBeNull();
    await flush();

    expect(test.saved.last()?.selectedHostSessionId).toBe('fake-session-1');
  });

  // Breaks if the selection names an ephemeral row's host id, which no saved
  // row holds, or if the other rows drop out with it.
  it('snapshot_EphemeralRowSelected_SavesNullSelection', async () => {
    const test = setUp();
    test.chat.restore(NOTHING_SAVED, []);
    await test.chat.start(START);
    await flush();
    const ephemeralId = await test.chat.launch({
      projectDir: PROJECT_DIR,
      profile: 'personal',
      message: IDLE_SEND,
      ephemeral: true,
    });
    await flush();

    test.chat.selected(ephemeralId);

    expect(test.chat.hostSessionIdOf(ephemeralId)).toBe('fake-session-2');
    expect(
      test.saved.last()?.sessions.map((saved) => saved.hostSessionId),
    ).toEqual(['fake-session-1']);
    expect(test.saved.last()?.selectedHostSessionId).toBeNull();
  });
});

const WAITING_NOTICE =
  'Fake is not loaded. This session waits for it to load again.';
const WAITING_REFUSAL = 'Fake is not loaded. Send again once it is.';
const START_ON_FAKE = {
  harness: FAKE_HARNESS_ID,
  projectDir: PROJECT_DIR,
  profile: 'personal',
  role: null,
};

// A row resumed on the fake from `PAST_ONE`, whose history the fake reads, with
// its process `<PAST_ONE's id>-1-1000` running.
async function resumedOnFake(options?: Parameters<typeof setUp>[0]) {
  const test = setUp(options);
  await test.chat.resume({
    projectDir: '/w/app',
    profile: 'work',
    hostSessionId: PAST_ONE.sessionId,
    title: PAST_ONE.title,
  });
  await flush();
  return { ...test, process: test.harness.processes[0] };
}

// A restored row of `PAST_ONE`, sent before, that rests with no process and no
// unheld process.
function restoredResting(options?: Parameters<typeof setUp>[0]) {
  const test = setUp(options);
  restoreOne(test, record(PAST_ONE.sessionId, { sent: true }), []);
  return test;
}

function historyCallsOf(test: ReturnType<typeof setUp>) {
  return test.harness.pastSessionCalls.filter(
    (call) => call.method === 'history',
  );
}

describe('createChatSessions harness leave and return', () => {
  it('harnessLeft_RunningRow_DetachesAndRestsWithTheNotice', async () => {
    const test = await started();
    await test.chat.send(ROW_ID, IDLE_SEND);
    await flush();

    test.leave(FAKE_HARNESS_ID);

    expect(test.registry.get(FAKE_HARNESS_ID)).toBeNull();
    expect(test.process.detached).toBe(true);
    expect(test.process.calls).not.toContainEqual({ method: 'kill' });
    expect(test.process.calls).not.toContainEqual({ method: 'end' });
    const [session] = test.chat.sessions();
    expect(session).toEqual(
      expect.objectContaining({ running: false, activity: 'idle' }),
    );
    expect(noticesOf(test).at(-1)).toEqual({
      kind: 'notice',
      tone: 'info',
      text: WAITING_NOTICE,
    });
    expect(test.sent('sessionRested')).toEqual([
      { sessionId: ROW_ID, error: null },
    ]);
  });

  it.each([
    {
      given: 'send',
      queues: false,
      act: (test: Awaited<ReturnType<typeof started>>) =>
        test.chat.send(ROW_ID, IDLE_SEND),
    },
    {
      given: 'sendAllNow',
      queues: false,
      act: (test: Awaited<ReturnType<typeof started>>) =>
        test.chat.sendAllNow(ROW_ID, IDLE_SEND),
    },
    {
      given: 'clear',
      queues: false,
      act: (test: Awaited<ReturnType<typeof started>>) =>
        test.chat.clear(ROW_ID),
    },
    {
      given: 'setControl',
      queues: false,
      act: (test: Awaited<ReturnType<typeof started>>) =>
        test.chat.setControl(ROW_ID, 'mode', 'plan'),
    },
    {
      given: 'pickControl',
      queues: false,
      act: (test: Awaited<ReturnType<typeof started>>) =>
        test.chat.pickControl(ROW_ID, 'mode', 'plan'),
    },
    {
      given: 'sendNow',
      queues: true,
      act: (test: Awaited<ReturnType<typeof started>>) =>
        test.chat.sendNow(ROW_ID, test.chat.sessions()[0].queued[0].id),
    },
  ])(
    'send_HarnessLeft_RejectsNamingTheLabel given $given',
    async ({ queues, act }) => {
      const test = await started();
      if (queues) {
        test.activity('working');
        await test.chat.send(ROW_ID, PENDING);
      }
      test.leave(FAKE_HARNESS_ID);
      const queuedBefore = test.chat.sessions()[0].queued;
      const callsBefore = test.process.calls.length;

      await expect(Promise.resolve().then(() => act(test))).rejects.toThrow(
        WAITING_REFUSAL,
      );
      await flush();

      expect(test.chat.sessions()[0].queued).toEqual(queuedBefore);
      expect(test.process.calls).toHaveLength(callsBefore);
      expect(test.harness.processes).toHaveLength(1);
    },
  );

  it('harnessLeft_PullBackHeadlessInterrupt_WorkAsOnAnyRestingRow', async () => {
    const test = await started();
    test.activity('working');
    await test.chat.send(ROW_ID, PENDING);
    const [queued] = test.chat.sessions()[0].queued;
    test.leave(FAKE_HARNESS_ID);
    const callsBefore = test.process.calls.length;

    test.chat.pullBack(ROW_ID, queued.id);
    test.chat.setHeadless(ROW_ID, true);
    const entriesBefore = test.chat.sessions()[0].entries;
    test.chat.interrupt(ROW_ID);

    expect(test.sentReturned()).toEqual([
      { sessionId: ROW_ID, messages: [PENDING] },
    ]);
    const [session] = test.chat.sessions();
    expect(session.queued).toEqual([]);
    expect(session.headless).toBe(true);
    expect(session.entries).toEqual(entriesBefore);
    expect(test.process.calls).toHaveLength(callsBefore);
  });

  it('harnessLeft_AttachingRow_DetachesOnceTheAttachSettles', async () => {
    const test = setUp();
    test.harness.scriptAttach('p1', { outcome: 'process', replay() {} });
    restoreOne(test, hostedRecord(), [hostedP1()]);
    await Promise.resolve();

    test.leave(FAKE_HARNESS_ID);
    await flush();

    const [attached] = attachedOf(test);
    expect(attached.detached).toBe(true);
    expect(attached.calls).not.toContainEqual({ method: 'kill' });
    expect(test.chat.sessions()[0].running).toBe(false);
    expect(noticesOf(test).at(-1)).toEqual({
      kind: 'notice',
      tone: 'info',
      text: WAITING_NOTICE,
    });
    await expect(test.chat.send(ROW_ID, IDLE_SEND)).rejects.toThrow(
      WAITING_REFUSAL,
    );
  });

  // Breaks if a process whose conversation has no settled host id is kept
  // unheld, which the return would attach with no session id or the old one,
  // or if the ended process takes its held texts with it: a plain one returns
  // to the box, and a reviewed one settles null and goes nowhere.
  // `arrange` may wait; `act` starts the process once the roles refresh, and
  // the fake reports the session id a microtask after the start, so the test
  // waits inline for the start and no further.
  it.each([
    {
      given: 'a new row before its harness reports',
      arrange: async () => {},
      act: (test: ReturnType<typeof setUp>) => {
        void test.chat.start(START_ON_FAKE);
      },
      processIndex: 0,
    },
    {
      given: 'a cleared row before its fresh process reports',
      arrange: async (test: ReturnType<typeof setUp>) => {
        await test.chat.start(START_ON_FAKE);
        await flush();
      },
      act: (test: ReturnType<typeof setUp>) => {
        void test.chat.clear(ROW_ID);
      },
      processIndex: 1,
    },
  ])(
    'harnessLeft_NoSettledHostId_EndsTheProcess given $given',
    async ({ arrange, act, processIndex }) => {
      const test = setUp();
      await arrange(test);
      act(test);
      for (const turn of turnsUntilProcesses(
        test.harness.processes,
        processIndex + 1,
      )) {
        await turn;
      }
      const process = test.harness.processes[processIndex];
      const settling = test.chat.hostSessionIdSettled(ROW_ID);
      let review: number | null | 'waiting' = 'waiting';
      void test.chat.send(ROW_ID, { text: 'plain', images: [] });
      void test.chat
        .sendForReview(ROW_ID, { text: 'review', images: [] })
        .then((turn) => {
          review = turn;
        });

      test.leave(FAKE_HARNESS_ID);

      await expect(settling).rejects.toThrow(
        `session ${ROW_ID} ended before its harness reported a session id`,
      );
      await flush();
      expect({
        review,
        returned: test
          .sentReturned()
          .flatMap(({ messages }) => messages.map(({ text }) => text)),
        queued: test.chat.sessions()[0].queued.map(({ text }) => text),
      }).toEqual({ review: null, returned: ['plain'], queued: [] });
      expect(process.calls).toContainEqual({ method: 'end' });
      expect(process.detached).toBe(false);
      expect(test.logged).toContain(
        `session ${ROW_ID} ended process ${process.request.processId}: its harness left before it reported a session id`,
      );
      test.register(test.harness);
      await test.chat.harnessReturned(FAKE_HARNESS_ID);
      await test.chat.send(ROW_ID, IDLE_SEND);
      await flush();
      expect(test.harness.attachCalls).toEqual([]);
      expect(test.harness.processes.at(-1)?.request.sessionId).toBeNull();
    },
  );

  // Breaks if letting go of the process leaves a call waiting on it: the next
  // process's `user-1` would settle it, and the owed text would not lead.
  it('harnessLeft_CallsWaitingOnTheProcess_SettleAndTheOwedTextLeadsTheNextWrite', async () => {
    const test = await startedSilent();
    const owed = owedText('NOTE');
    test.chat.addSendPrefix(owed.read);
    test.processes[0].events.activity('working');
    let review: number | null | 'waiting' = 'waiting';
    void test.chat
      .sendForReview(ROW_ID, { text: 'review', images: [] })
      .then((turn) => {
        review = turn;
      });
    await flush();

    test.leave(FAKE_HARNESS_ID);
    test.sessionHost.setList([]);
    test.register(test.silentHarness);
    await test.chat.harnessReturned(FAKE_HARNESS_ID);
    await flush();
    await test.chat.send(ROW_ID, { text: 'next', images: [] });
    await flush();
    test.processes.at(-1)?.events.activity('working');
    test.processes
      .at(-1)
      ?.events.entry(userEntry('user-1', 'NOTE\n\nnext', 'received'));
    await flush();

    expect({
      review,
      written: test.written.map(({ text }) => text),
      delivered: owed.counts.delivered,
    }).toEqual({
      review: null,
      written: ['NOTE', 'review', 'NOTE\n\nnext'],
      delivered: 1,
    });
  });

  it('harnessLeft_AfterDetachAll_ChangesNoRow', async () => {
    const test = await started();
    await test.chat.detachAll();
    const timelineBefore = test.timeline.length;

    test.leave(FAKE_HARNESS_ID);
    await flush();

    expect(test.timeline).toHaveLength(timelineBefore);
    expect(test.logged).toContain('harness fake left; chat is stopping');
  });

  it('harnessReturned_ProcessRunningHere_AttachesThroughAttach', async () => {
    const test = await resumedOnFake();
    const { processId } = test.process.request;
    test.leave(FAKE_HARNESS_ID);
    test.sessionHost.setList([
      { id: processId, startedAt: 5000, running: true, current: true },
    ]);
    test.harness.scriptAttach(processId, {
      outcome: 'process',
      replay(events) {
        events.entry(assistant('r1', 'replayed'));
      },
    });
    test.register(test.harness);

    await test.chat.harnessReturned(FAKE_HARNESS_ID);
    await flush();

    expect(test.harness.attachCalls.map((attach) => attach.processId)).toEqual([
      processId,
    ]);
    const [session] = test.chat.sessions();
    expect(session.running).toBe(true);
    expect(noticesOf(test).map((notice) => notice.text)).not.toContain(
      WAITING_NOTICE,
    );
    const ids = session.entries.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('harnessReturned_ProcessEnded_RestsAndReadsTheHistory', async () => {
    const test = await resumedOnFake();
    test.leave(FAKE_HARNESS_ID);
    test.sessionHost.setList([]);
    test.register(test.harness);

    await test.chat.harnessReturned(FAKE_HARNESS_ID);
    await flush();

    expect(test.harness.attachCalls).toEqual([]);
    const [session] = test.chat.sessions();
    expect(session.running).toBe(false);
    expect(session.entries.map((entry) => entry.id)).toEqual([
      `history:${PAST_ONE.sessionId}-user`,
      `history:${PAST_ONE.sessionId}-assistant`,
    ]);

    await test.chat.send(ROW_ID, IDLE_SEND);
    await flush();

    const starts = startsOf(test);
    expect(starts).toHaveLength(2);
    expect(starts[1].request.resume).toBe(true);
  });

  it('harnessReturned_ProfileGone_RestsWithTheMissingProfileNotice', async () => {
    const test = await resumedOnFake();
    test.leave(FAKE_HARNESS_ID);
    test.setProfiles([{ name: 'personal', configDir: '~/.claude-personal' }]);
    test.register(test.harness);

    await test.chat.harnessReturned(FAKE_HARNESS_ID);
    await flush();

    expect(test.harness.attachCalls).toEqual([]);
    expect(noticesOf(test).at(-1)).toEqual({
      kind: 'notice',
      tone: 'error',
      text: 'Profile work is not declared by Fake; add it back to resume this session.',
    });
  });

  it('harnessLeft_WaitingPermissionCard_SettlesAsAborted', async () => {
    const test = await started();
    const decision = await askBash(test);

    test.leave(FAKE_HARNESS_ID);
    await flush();

    const card = test.chat
      .sessions()[0]
      .entries.find((entry) => entry.kind === 'permission');
    expect(card).toEqual(
      expect.objectContaining({
        answer: { allowed: false, reason: PERMISSION_CANCELLED_REASON },
      }),
    );
    expect(decision()).toEqual({
      allowed: false,
      reason: FAKE_CANCELLED_REASON,
    });
    expect(test.chat.sessions()[0].activity).toBe('idle');
  });

  it('loadHistory_HarnessLeft_ReadsNothingAndLaterTriesAgain', async () => {
    const test = restoredResting();
    test.leave(FAKE_HARNESS_ID);

    await test.chat.loadHistory(ROW_ID);

    expect(historyCallsOf(test)).toEqual([]);

    test.register(test.harness);
    await test.chat.harnessReturned(FAKE_HARNESS_ID);
    await test.chat.loadHistory(ROW_ID);

    expect(historyCallsOf(test)).toHaveLength(1);
  });

  it('harnessLeft_RestingRowWithNoProcess_StillWaits', async () => {
    const test = restoredResting();

    test.leave(FAKE_HARNESS_ID);

    await expect(test.chat.send(ROW_ID, IDLE_SEND)).rejects.toThrow(
      WAITING_REFUSAL,
    );
    expect(noticesOf(test).at(-1)).toEqual({
      kind: 'notice',
      tone: 'info',
      text: WAITING_NOTICE,
    });
    expect(test.harness.processes).toEqual([]);
  });

  it('harnessReturned_NoUnheldProcessId_ChangesNothingMore', async () => {
    let lists = 0;
    const test = restoredResting({
      sessionHost: {
        list: () => {
          lists++;
          return Promise.resolve([]);
        },
      },
    });
    const entriesBefore = test.chat.sessions()[0].entries;
    test.leave(FAKE_HARNESS_ID);
    test.register(test.harness);

    await test.chat.harnessReturned(FAKE_HARNESS_ID);
    await flush();

    expect(test.chat.sessions()[0].entries).toEqual(entriesBefore);
    expect(test.harness.attachCalls).toEqual([]);
    expect(lists).toBe(0);
    expect(historyCallsOf(test)).toEqual([]);
    // The history the row had pending before the leave is still pending.
    await test.chat.loadHistory(ROW_ID);
    expect(historyCallsOf(test)).toHaveLength(1);
  });

  it('harnessReturned_ListRejects_KeepsTheGuard', async () => {
    const test = await resumedOnFake();
    test.leave(FAKE_HARNESS_ID);
    test.sessionHost.failList('boom');
    test.register(test.harness);

    await test.chat.harnessReturned(FAKE_HARNESS_ID);
    await flush();

    expect(test.harness.attachCalls).toEqual([]);
    expect(noticesOf(test).map((notice) => notice.text)).not.toContain(
      WAITING_NOTICE,
    );
    // The send lists the host again, which still rejects.
    await expect(test.chat.send(ROW_ID, IDLE_SEND)).rejects.toThrow('boom');
    expect(test.harness.processes).toHaveLength(1);
  });

  it('harnessReturned_NotInTheRegistry_ChangesNothing', async () => {
    const test = await started();
    test.leave(FAKE_HARNESS_ID);

    await test.chat.harnessReturned(FAKE_HARNESS_ID);

    expect(test.logged).toContain(
      'harness fake set in core.agentHarnesses but not registered',
    );
    await expect(test.chat.send(ROW_ID, IDLE_SEND)).rejects.toThrow(
      WAITING_REFUSAL,
    );
  });
});

describe('createChatSessions prepare and adopt', () => {
  const MESSAGE: UserMessage = { text: '  run the task', images: [] };
  const LAUNCH = {
    projectDir: PROJECT_DIR,
    profile: 'personal',
    message: MESSAGE,
  };
  const PLAN_HIGH = { mode: 'plan', effort: 'high' };
  const POOL_PROJECT: ChatProject = {
    kind: 'pool',
    name: 'Pool Project',
    pool: 'ng',
    profile: null,
  };
  const POOL_PROVIDER: PoolProvider = {
    folders: (pool) => (pool === 'ng' ? ['/pool/ng-1', '/pool/ng-2'] : []),
  };

  // A run of `host-run` the host started in `/w/app` under `work`, unless
  // `fields` say otherwise.
  function adoptRun(fields: Partial<AdoptRequest> = {}): AdoptRequest {
    return {
      hostSessionId: 'host-run',
      processId: 'host-run-1-4000',
      rowId: 'row-run',
      projectDir: '/w/app',
      harness: FAKE_HARNESS_ID,
      profile: 'work',
      headless: true,
      unattended: true,
      instructions: ['own'],
      owner: 'scheduling',
      controls: PLAN_HIGH,
      titles: { ...NO_TITLES, firstMessage: 'run the task' },
      role: null,
      ...fields,
    };
  }

  function originsOf(test: ReturnType<typeof setUp>): string[] {
    return test.emitted.flatMap((each) =>
      each.event === 'sessionOpened' ? [each.data.origin] : [],
    );
  }

  function notedOf(test: ReturnType<typeof setUp>) {
    return test.notesAndEmits.flatMap((each) =>
      'noted' in each ? [each.noted] : [],
    );
  }

  it('launch_Controls_FirstStartAndLaterStartsPassThem', async () => {
    const test = setUp();
    test.chat.restore(NOTHING_SAVED, []);

    const sessionId = await test.chat.launch({
      ...LAUNCH,
      controls: PLAN_HIGH,
    });
    await flush();

    expect(startsOf(test)[0].request.controls).toEqual(PLAN_HIGH);
    expect(test.saved.last()?.sessions[0]).toMatchObject({
      launchControls: PLAN_HIGH,
      confirmedPicks: { effort: 'high' },
    });
    startsOf(test)[0].events.ended({ code: 0, error: null });
    await test.chat.send(sessionId, { text: 'again', images: [] });
    await flush();
    expect(startsOf(test).map((start) => start.request.controls)).toEqual([
      PLAN_HIGH,
      PLAN_HIGH,
    ]);
  });

  // Breaks if the row drops its launch permissions at a restart.
  it('launch_Permissions_FirstStartAndLaterStartsPassThem', async () => {
    const test = setUp();
    test.chat.restore(NOTHING_SAVED, []);

    const sessionId = await test.chat.launch({
      ...LAUNCH,
      permissions: 'auto',
    });
    await flush();

    expect(startsOf(test)[0].request.permissions).toBe('auto');
    startsOf(test)[0].events.ended({ code: 0, error: null });
    await test.chat.send(sessionId, { text: 'again', images: [] });
    await flush();
    expect(startsOf(test).map((start) => start.request.permissions)).toEqual([
      'auto',
      'auto',
    ]);
  });

  it('launch_NoControls_OpensAsBefore', async () => {
    const test = setUp();

    void test.chat.launch(LAUNCH);
    for (const turn of turnsUntilProcesses(test.harness.processes, 1)) {
      await turn;
    }

    expect(test.chat.sessions()[0].controls).toEqual([]);
    await flush();
    expect(startsOf(test)[0].request.permissions).toBe('default');
    expect(startsOf(test)[0].request.controls).toEqual({});
  });

  it.each<{ act: string; run: (chat: ChatSessions) => unknown }>([
    {
      act: 'launch',
      run: (chat: ChatSessions) =>
        chat.launch({ ...LAUNCH, controls: { mdoe: 'plan' } }),
    },
    {
      act: 'prepareLaunch',
      run: (chat: ChatSessions) =>
        chat.prepareLaunch({ ...LAUNCH, controls: { mdoe: 'plan' } }, {}),
    },
  ])(
    'launchAndPrepare_UnknownControlId_ThrowsAndOpensNothing given $act',
    async ({ run }) => {
      const test = setUp();
      const ids = test.harness
        .startControls()
        .map((control) => control.id)
        .join(', ');

      await expect(
        Promise.resolve().then(() => run(test.chat)),
      ).rejects.toThrow(`Unknown control "mdoe". Controls: ${ids}.`);
      expect(test.opened).toEqual([]);
      expect(test.harness.processes).toEqual([]);
      expect(test.harness.preparedRuns).toEqual([]);
    },
  );

  it('prepareLaunch_Headless_BuildsTheStartAndOpensNothing', async () => {
    const test = setUp({ clockNow: 4000 });
    test.chat.restore(NOTHING_SAVED, []);
    const savesBefore = test.saved.saves();
    test.chat.addInstructions('global');
    const prepareRun = vi.spyOn(test.harness, 'prepareRun');
    const env = { WIGLEY_FORMS_OFFLINE: '/calls' };

    const prepared = await test.chat.prepareLaunch(
      {
        ...LAUNCH,
        headless: true,
        instructions: ['own'],
        controls: { mode: 'plan' },
      },
      env,
    );
    await flush();

    expect(prepareRun).toHaveBeenCalledTimes(1);
    const [start, message, passedEnv] = prepareRun.mock.calls[0];
    const { hostSessionId, rowId } = prepared.adopt;
    expect(start).toEqual({
      processId: `${hostSessionId}-1-4000`,
      sessionId: hostSessionId,
      resume: false,
      projectDir: PROJECT_DIR,
      profileDir: '~/.claude-personal',
      controls: { mode: 'plan' },
      instructions: ['global', 'own', HEADLESS_NOTE],
      idleCompactMinTokens: null,
      rowId,
      permissions: 'default',
      role: null,
    });
    expect(message).toBe(MESSAGE);
    expect(passedEnv).toBe(env);
    expect(prepared.spawn).toBe(await prepareRun.mock.results[0].value);
    expect(prepared.adopt).toEqual({
      hostSessionId,
      processId: `${hostSessionId}-1-4000`,
      rowId,
      projectDir: PROJECT_DIR,
      harness: FAKE_HARNESS_ID,
      profile: 'personal',
      headless: true,
      unattended: false,
      instructions: ['own'],
      owner: null,
      controls: { mode: 'plan' },
      titles: { ...NO_TITLES, firstMessage: 'run the task' },
      role: 'worker',
    });
    expect(test.opened).toEqual([]);
    expect(test.harness.processes).toEqual([]);
    expect(test.saved.saves()).toBe(savesBefore);
  });

  // Breaks if a prepared run drops the role's folder or rules, or its adopt
  // forgets the role the row runs as.
  it('prepareLaunch_Role_StartAndAdoptCarryIt', async () => {
    const test = setUp({
      rolesFolder: '/roles',
      roles: { manager: 'manager rules' },
    });
    const prepareRun = vi.spyOn(test.harness, 'prepareRun');

    const prepared = await test.chat.prepareLaunch(
      { ...LAUNCH, role: 'manager' },
      {},
    );

    const [start] = prepareRun.mock.calls[0];
    expect({
      role: start.role,
      instructions: start.instructions,
      adoptRole: prepared.adopt.role,
    }).toEqual({
      role: { name: 'manager', folder: '/roles/manager' },
      instructions: ['manager rules'],
      adoptRole: 'manager',
    });
  });

  it('prepareLaunch_TwoCalls_FreshIds', async () => {
    const test = setUp();

    const prepared = [
      await test.chat.prepareLaunch(LAUNCH, {}),
      await test.chat.prepareLaunch(LAUNCH, {}),
    ];
    const ids = prepared.flatMap(({ adopt }) => [
      adopt.hostSessionId,
      adopt.rowId,
      adopt.processId,
    ]);

    expect(new Set(ids).size).toBe(6);
  });

  // Breaks if a prepared run hands the host a row it would restore as a saved
  // one.
  it('prepareLaunch_Ephemeral_Rejects', async () => {
    const test = setUp();

    await expect(
      test.chat.prepareLaunch({ ...LAUNCH, ephemeral: true }, {}),
    ).rejects.toThrow('chat cannot prepare an ephemeral launch');
    expect(test.harness.preparedRuns).toEqual([]);
  });

  // Breaks if a prepared run, whose controls its caller capped, launches
  // permissive past that cap.
  it('prepareLaunch_Permissive_Rejects', async () => {
    const test = setUp();

    await expect(
      test.chat.prepareLaunch({ ...LAUNCH, permissions: 'auto' }, {}),
    ).rejects.toThrow('chat cannot prepare a permissive launch');
    expect(test.harness.preparedRuns).toEqual([]);
  });

  it('prepareLaunch_PoolProject_StartsInTheLowestClone', async () => {
    const test = setUp({
      projects: [POOL_PROJECT],
      poolProvider: POOL_PROVIDER,
    });

    const prepared = await test.chat.prepareLaunch(
      { project: POOL_PROJECT.name, profile: 'personal', message: MESSAGE },
      {},
    );

    expect(test.harness.preparedRuns[0].request.projectDir).toBe('/pool/ng-1');
    expect(prepared.adopt.projectDir).toBe('/pool/ng-1');
  });

  it.each([
    {
      refusal: 'an image over the cap',
      options: {},
      target: { projectDir: PROJECT_DIR },
      profile: 'personal',
      images: [
        { mediaType: 'image/png', data: 'A'.repeat(MAX_IMAGE_BASE64 + 1) },
      ],
    },
    {
      refusal: 'an unknown profile',
      options: {},
      target: { projectDir: PROJECT_DIR },
      profile: 'nobody',
      images: [],
    },
    {
      refusal: 'an unknown project',
      options: { projects: [POOL_PROJECT], poolProvider: POOL_PROVIDER },
      target: { project: 'Nope' },
      profile: 'personal',
      images: [],
    },
    {
      refusal: 'no pool provider',
      options: { projects: [POOL_PROJECT] },
      target: { project: POOL_PROJECT.name },
      profile: 'personal',
      images: [],
    },
    {
      refusal: 'a pool with no clones',
      options: {
        projects: [POOL_PROJECT],
        poolProvider: { folders: () => [] },
      },
      target: { project: POOL_PROJECT.name },
      profile: 'personal',
      images: [],
    },
  ])(
    'prepareLaunch_RefusedTarget_RejectsAsLaunchThrows given $refusal',
    async ({ options, target, profile, images }) => {
      const test = setUp(options);
      const request = {
        ...target,
        profile,
        message: { text: 'run', images },
      };
      let launchError = '';
      try {
        await test.chat.launch(request);
      } catch (error) {
        launchError = (error as Error).message;
      }

      expect(launchError).not.toBe('');
      await expect(test.chat.prepareLaunch(request, {})).rejects.toThrow(
        launchError,
      );
      expect(test.opened).toEqual([]);
      expect(test.harness.preparedRuns).toEqual([]);
    },
  );

  it('adopt_ProcessRunsHere_AttachesUnderTheRowId', async () => {
    const run = adoptRun();
    const test = setUp({
      sessionHost: {
        list: () =>
          Promise.resolve([
            {
              id: run.processId,
              startedAt: 4000,
              running: true,
              current: true,
            },
          ]),
      },
    });
    test.chat.restore(NOTHING_SAVED, []);
    test.harness.scriptAttach(run.processId, {
      outcome: 'process',
      turns: 0,
      replay() {},
    });
    const savesBefore = test.saved.saves();

    const sessionId = await test.chat.adopt(run);

    expect(sessionId).toBe('row-run');
    expect(test.saved.saves()).toBeGreaterThan(savesBefore);
    expect(test.saved.last()?.sessions).toEqual([
      expect.objectContaining({ hostSessionId: 'host-run', rowId: 'row-run' }),
    ]);
    expect(test.openOptions).toEqual([
      { select: false, rowId: 'row-run', owner: 'scheduling' },
    ]);
    expect(test.titlesOf('row-run')).toEqual(run.titles);
    expect(test.harness.attachCalls).toHaveLength(1);
    expect(test.harness.attachCalls[0]).toMatchObject({
      processId: run.processId,
      resume: false,
      controls: PLAN_HIGH,
      rowId: 'row-run',
    });
    expect(attachedOf(test)).toHaveLength(1);
    expect(startsOf(test)).toEqual([]);
    expect(originsOf(test)).toEqual(['launched']);
  });

  it('prepareLaunch_StarterOnTheRequest_AdoptedRowOpensWithNoStarter', async () => {
    let processId = '';
    const test = setUp({
      sessionHost: {
        list: () =>
          Promise.resolve([
            { id: processId, startedAt: 4000, running: true, current: true },
          ]),
      },
    });
    test.chat.restore(NOTHING_SAVED, []);
    const prepared = await test.chat.prepareLaunch(
      { ...LAUNCH, startedBy: 'row-starter' },
      {},
    );
    processId = prepared.adopt.processId;
    test.harness.scriptAttach(processId, {
      outcome: 'process',
      turns: 0,
      replay() {},
    });

    await test.chat.adopt(prepared.adopt);

    const opened = emittedOf(test, 'sessionOpened');
    expect(opened).toHaveLength(1);
    expect(opened[0].origin).toBe('launched');
    expect(opened[0]).not.toHaveProperty('startedBy');
  });

  it.each([
    {
      given: 'a process the host does not list',
      hosted: [],
      profile: 'work',
      reads: true,
      notices: [],
    },
    {
      given: 'a process the host lists not running',
      hosted: [hostedP1({ id: 'host-run-1-4000', running: false })],
      profile: 'work',
      reads: true,
      notices: [],
    },
    {
      given: 'a process running in an older host',
      hosted: [hostedP1({ id: 'host-run-1-4000', current: false })],
      profile: 'work',
      reads: false,
      notices: [{ kind: 'notice', tone: 'info', text: OLDER_HOST_NOTICE }],
    },
    {
      given: 'a profile chat does not know',
      hosted: [],
      profile: 'gone',
      reads: false,
      notices: [
        {
          kind: 'notice',
          tone: 'error',
          text: expect.stringContaining('gone'),
        },
      ],
    },
  ])(
    'adopt_ProcessGone_RestsAndReadsItsHistory given $given',
    async ({ hosted, profile, reads, notices }) => {
      const test = setUp({
        sessionHost: { list: () => Promise.resolve(hosted) },
      });
      const history = vi
        .spyOn(test.harness, 'history')
        .mockResolvedValue([toolEntry('main', 'Bash', BASH_CALL.input)]);

      const sessionId = await test.chat.adopt(adoptRun({ profile }));

      expect(sessionId).toBe('row-run');
      expect(test.harness.attachCalls).toEqual([]);
      expect(test.chat.sessions()[0].running).toBe(false);
      expect(noticesOf(test)).toEqual(notices);
      expect(history).toHaveBeenCalledTimes(reads ? 1 : 0);
      expect(notedOf(test)).toEqual(
        reads ? [['row-run', 'tu-main', MAIN_AGENT_ID]] : [],
      );
    },
  );

  it('adopt_ControlTheHarnessNoLongerDeclares_OpensTheRowAndLogsTheDroppedId', async () => {
    const test = setUp();
    test.chat.restore(NOTHING_SAVED, []);

    const sessionId = await test.chat.adopt(
      adoptRun({ controls: { ...PLAN_HIGH, gone: 'x' } }),
    );
    await test.chat.send(sessionId, { text: 'next', images: [] });
    await flush();

    expect(sessionId).toBe('row-run');
    expect(test.logged).toContain(
      'session host-run: control "gone" dropped, the harness no longer declares it',
    );
    expect(startsOf(test).map(({ request }) => request.controls)).toEqual([
      PLAN_HIGH,
    ]);
  });

  // Breaks if an adopted row drops the run's role.
  it('adopt_RunRole_SavedWithTheRow', async () => {
    const test = setUp();
    test.chat.restore(NOTHING_SAVED, []);

    const sessionId = await test.chat.adopt(adoptRun({ role: 'manager' }));

    expect({
      roleOf: test.chat.roleOf(sessionId),
      saved: test.saved.last()?.sessions[0].role,
    }).toEqual({ roleOf: 'manager', saved: 'manager' });
  });

  it('adopt_HostListRejects_RestsUnheld', async () => {
    const test = setUp({
      sessionHost: { list: () => Promise.reject(new Error('no host')) },
    });

    const sessionId = await test.chat.adopt(adoptRun());

    expect(sessionId).toBe('row-run');
    expect(test.chat.sessions()[0].running).toBe(false);
    await expect(
      test.chat.send(sessionId, { text: 'next', images: [] }),
    ).rejects.toThrow('no host');
    expect(startsOf(test)).toEqual([]);
  });

  it('adopt_RestingRowSent_ResumesWithTheRunsControls', async () => {
    const test = setUp();
    test.chat.restore(NOTHING_SAVED, []);
    const sessionId = await test.chat.adopt(adoptRun());

    await test.chat.send(sessionId, { text: 'next', images: [] });
    await flush();

    expect(
      startsOf(test).map(({ request }) => [request.resume, request.controls]),
    ).toEqual([[true, PLAN_HIGH]]);
    expect(test.saved.last()?.sessions[0]).toMatchObject({
      headless: true,
      unattended: true,
      instructions: ['own'],
      owner: 'scheduling',
    });
  });

  it.each([
    {
      given: 'a row chat holds',
      arrange: (test: ReturnType<typeof setUp>) =>
        test.chat.restore(
          { sessions: [record('host-run')], selectedHostSessionId: null },
          [],
        ),
      duringList: false,
      expected: 'row-1',
      noted: [],
    },
    {
      given: 'a resting restored row whose history holds a main-agent call',
      arrange: (test: ReturnType<typeof setUp>) => {
        vi.spyOn(test.harness, 'history').mockResolvedValue([
          toolEntry('main', 'Bash', BASH_CALL.input),
        ]);
        test.chat.restore(
          {
            sessions: [record('host-run', { sent: true })],
            selectedHostSessionId: null,
          },
          [],
        );
      },
      duringList: false,
      expected: 'row-1',
      noted: [['row-1', 'tu-main', MAIN_AGENT_ID]],
    },
    {
      given: 'a relay row',
      arrange: (test: ReturnType<typeof setUp>) =>
        test.chat.recordOpenHostId(connected('row-relay', 'host-run')),
      duringList: false,
      expected: 'row-relay',
      noted: [],
    },
    {
      given: 'a relay row opened during the host list',
      arrange: (test: ReturnType<typeof setUp>) =>
        test.chat.recordOpenHostId(connected('row-relay', 'host-run')),
      duringList: true,
      expected: 'row-relay',
      noted: [],
    },
  ])(
    'adopt_HostIdOpen_ResolvesToThatRowAndOpensNothing given $given',
    async ({ arrange, duringList, expected, noted }) => {
      let onList = () => {};
      const test = setUp({
        sessionHost: {
          list: () => {
            onList();
            return Promise.resolve([]);
          },
        },
      });
      if (duringList) {
        onList = () => arrange(test);
      } else {
        arrange(test);
      }
      const opensBefore = test.opened.length;

      const { sessionId, notedAtResolve } = await test.chat
        .adopt(adoptRun())
        .then((id) => ({ sessionId: id, notedAtResolve: notedOf(test) }));

      expect(sessionId).toBe(expected);
      expect(notedAtResolve).toEqual(noted);
      expect(test.opened).toHaveLength(opensBefore);
      expect(test.logged).toContain(
        `session host-run already open as ${expected}`,
      );
    },
  );

  it('adopt_AfterDetachAll_RejectsAndOpensNothing', async () => {
    const test = setUp();
    test.chat.restore(NOTHING_SAVED, []);
    await test.chat.detachAll();

    await expect(test.chat.adopt(adoptRun())).rejects.toThrow(
      'session host-run not adopted: chat is stopping',
    );
    expect(test.opened).toEqual([]);
  });

  it('prepareLaunch_AfterDetachAll_ReturnsASpec', async () => {
    const test = setUp();
    await test.chat.detachAll();

    const prepared = await test.chat.prepareLaunch(LAUNCH, {});

    expect(prepared.spawn).toBe(test.harness.preparedRuns[0].spawn);
    expect(test.opened).toEqual([]);
  });

  it.each([
    { given: 'listeners that return', throws: false },
    { given: 'a listener that throws, added first', throws: true },
  ])(
    'onInstructionsChanged_RegisterAndDispose_CallsEachLiveListener given $given',
    ({ throws }) => {
      const test = setUp();
      const calls: string[] = [];
      if (throws) {
        test.chat.onInstructionsChanged(() => {
          throw new Error('re-plan failed');
        });
      }
      const first = test.chat.onInstructionsChanged(() => calls.push('first'));
      test.chat.onInstructionsChanged(() => calls.push('second'));

      const registration = test.chat.addInstructions('note');
      expect(calls).toEqual(['first', 'second']);
      first.dispose();
      registration.dispose();
      registration.dispose();
      const reader = test.chat.addRowInstructions(() => null);
      reader.dispose();
      reader.dispose();

      expect(calls).toEqual(['first', 'second', 'second', 'second', 'second']);
      expect(
        test.logged.filter(
          (line) => line === 'instructions listener threw: re-plan failed',
        ),
      ).toHaveLength(throws ? 4 : 0);
    },
  );

  it('adopt_RowIdHeld_OpensOnANewRow', async () => {
    const test = setUp();
    test.holdRowId('row-run');

    const sessionId = await test.chat.adopt(adoptRun());

    expect(sessionId).toBe('row-1');
    expect(test.chat.sessions().map((session) => session.sessionId)).toEqual([
      'row-1',
    ]);
  });
});

describe('createChatSessions typed texts', () => {
  const pastTheLimit = Array.from(
    { length: USER_TYPED_LIMIT + 1 },
    (_, index) => `typed ${index + 1}`,
  );
  const atTheMaxLength = 'y'.repeat(USER_TYPED_MAX_LENGTH);

  // Breaks if the list keeps one past the limit or drops the newest, records a
  // blank text or one past the length cap, loses its texts at a clear, a save
  // and restore, a merge of a second saved record or a takeover of a skipped
  // one, puts a saved record's texts after the row's own, or records for a row
  // chat does not hold.
  it.each<{
    given: string;
    act: (test: Awaited<ReturnType<typeof started>>) => Promise<unknown>;
    expected: string[];
  }>([
    {
      given: 'one past the limit',
      act: async (test) => {
        for (const text of pastTheLimit) {
          test.chat.recordTyped(ROW_ID, text);
        }
        return test.chat.userTyped(ROW_ID);
      },
      expected: pastTheLimit.slice(1),
    },
    {
      given: 'blank texts',
      act: async (test) => {
        for (const text of ['first', '', '  ', 'second']) {
          test.chat.recordTyped(ROW_ID, text);
        }
        return test.chat.userTyped(ROW_ID);
      },
      expected: ['first', 'second'],
    },
    {
      given: 'texts at and past the length cap',
      act: async (test) => {
        for (const text of [atTheMaxLength, `${atTheMaxLength}y`]) {
          test.chat.recordTyped(ROW_ID, text);
        }
        return test.chat.userTyped(ROW_ID);
      },
      expected: [atTheMaxLength],
    },
    {
      given: 'a clear of the row',
      act: async (test) => {
        test.chat.recordTyped(ROW_ID, 'yes');
        await test.chat.clear(ROW_ID);
        await flush();
        return test.chat.userTyped(ROW_ID);
      },
      expected: ['yes'],
    },
    {
      given: 'a save and restore of the row',
      act: async (test) => {
        test.chat.recordTyped(ROW_ID, 'yes');
        const next = setUp();
        next.chat.restore(test.saved.last() ?? NOTHING_SAVED, []);
        return next.chat.userTyped(next.chat.sessions()[0].sessionId);
      },
      expected: ['yes'],
    },
    {
      given: 'a second saved record of the row',
      act: async () => {
        const next = setUp();
        next.chat.restore(
          {
            sessions: [
              record('host-a', { typed: ['first'] }),
              record('host-a', { typed: ['second'] }),
            ],
            selectedHostSessionId: null,
          },
          [],
        );
        return next.chat.userTyped(next.chat.sessions()[0].sessionId);
      },
      expected: ['second', 'first'],
    },
    {
      given: 'a skipped record of a row opened later',
      act: async () => {
        const next = setUp();
        const hostId = PAST_ONE.sessionId;
        next.chat.recordOpenHostId(connected('row-relay', hostId));
        next.chat.restore(
          {
            sessions: [
              record(hostId, {
                queued: [{ text: 'saved', images: [] }],
                typed: ['skipped'],
              }),
            ],
            selectedHostSessionId: null,
          },
          [],
        );
        next.chat.sessionEnded('row-relay');
        await next.chat.resume({
          projectDir: '/w/app',
          profile: 'work',
          hostSessionId: hostId,
          title: PAST_ONE.title,
        });
        return next.chat.userTyped(next.chat.sessions()[0].sessionId);
      },
      expected: ['skipped'],
    },
    {
      given: 'a row chat does not hold',
      act: async (test) => {
        test.chat.recordTyped('row-missing', 'yes');
        return test.chat.userTyped('row-missing');
      },
      expected: [],
    },
  ])(
    'userTyped_KeepsTheNewestTypedTexts: $given',
    async ({ act, expected }) => {
      const test = await started();
      test.chat.restore(NOTHING_SAVED, []);

      expect(await act(test)).toEqual(expected);
    },
  );
});

// A mail message the fake refuses as a usage limit does.
const REFUSED_MAIL: UserMessage = {
  text: `${MAIL_FROM_PLANNER}\n${FAKE_LIMIT_TEXT}`,
  images: [],
};

describe('a row whose turns are refused', () => {
  type Started = Awaited<ReturnType<typeof started>>;
  const RESETS_AT = 1000 + FAKE_LIMIT_RESET_MS;
  const blockedOf = (test: Started) => test.chat.sessions()[0].blocked;
  const eventsOf = (test: Started, name: Emitted['event']) =>
    test.emitted.filter(({ event }) => event === name);
  const limited = async () => {
    const test = await started();
    test.chat.send(ROW_ID, REFUSED_MAIL);
    await flush();
    return test;
  };

  it('limitTurn_BlocksTheRowUntilItsReset', async () => {
    const test = await limited();

    expect(blockedOf(test)).toEqual({
      reason: 'limit',
      message: FAKE_LIMIT_ERROR,
      resetsAt: RESETS_AT,
    });
    expect(eventsOf(test, 'mailKept')).toEqual([
      { event: 'mailKept', data: { sessionId: ROW_ID, ids: [3] } },
    ]);
    const notices = test.chat
      .sessions()[0]
      .entries.flatMap((entry) =>
        entry.kind === 'notice' ? [entry.text] : [],
      );
    expect(notices.at(-1)).toMatch(/^Limit reached: .* resets at /);
  });

  // Breaks if a timer fired before the reset, as after a capped wait, ends the
  // block early.
  it('limitReset_UnblocksOncePastTheReset', async () => {
    const test = await limited();

    test.setNow(RESETS_AT);
    test.retryTimers.fireAll();
    const atReset = blockedOf(test);
    test.setNow(RESETS_AT + 60_000);
    test.retryTimers.fireAll();
    test.retryTimers.fireAll();

    expect(atReset).not.toBeNull();
    expect(blockedOf(test)).toBeNull();
    expect(eventsOf(test, 'unblocked')).toEqual([
      { event: 'unblocked', data: { sessionId: ROW_ID, reason: 'limit' } },
    ]);
  });

  // Breaks if a limit still refusing past the reset it names is tried for ever,
  // or one refused around its reset is not tried once more.
  it.each([
    { when: 'past the grace', now: 61_000, resetsAt: null, waits: 0 },
    { when: 'within the grace', now: 60_999, resetsAt: 1000, waits: 1 },
  ])(
    'limitAfterItsReset_WaitsForTheUserOnlyPastTheGrace: $when',
    async ({ now, resetsAt, waits }) => {
      const test = await started();
      const block: TurnBlock = {
        reason: 'limit',
        message: FAKE_LIMIT_ERROR,
        resetsAt: 1000,
      };
      test.setNow(now);

      test.process.events.agentEvent({ type: 'turnBlocked', at: now, block });

      expect(blockedOf(test)).toEqual({ ...block, resetsAt });
      expect(test.retryTimers.armed.size).toBe(waits);
    },
  );

  const SIGNED_OUT: TurnBlock = {
    reason: 'signIn',
    message: 'Please run /login',
    resetsAt: null,
  };
  const OWED_MAIL: UserMessage = {
    text: MAIL_FROM_PLANNER,
    images: [],
    mail: [
      {
        id: 3,
        from: 'Planner',
        kind: 'note',
        subject: 'run the tests',
        copy: false,
        event: false,
      },
    ],
  };
  // A row re-attached to a process whose log ends on a refusal at 1000.
  const reattached = (fields: Partial<SavedSession> = {}) => {
    const test = setUp();
    test.harness.scriptAttach('p1', {
      outcome: 'process',
      turns: 0,
      replay: (events) =>
        events.agentEvent({
          type: 'turnBlocked',
          at: 1000,
          block: SIGNED_OUT,
        }),
    });
    restoreOne(test, hostedRecord(fields), [hostedP1()]);
    return test;
  };

  // Breaks if mail sent before the replay shows the block starts the row.
  it('attachReplayingABlock_HandsWaitingMailBack', async () => {
    const test = reattached();

    const turn = await test.chat.sendForReview(ROW_ID, OWED_MAIL);

    expect(turn).toBeNull();
    expect(test.chat.sessions()[0].blocked).toEqual(SIGNED_OUT);
    expect(attachedOf(test)[0].calls).toEqual([]);
  });

  it.each([
    { unblockedAt: 2000, isBlocked: false },
    { unblockedAt: 999, isBlocked: true },
  ])(
    'attachReplayingABlock_EndedAt($unblockedAt)_BlocksOnlyAfterIt',
    async ({ unblockedAt, isBlocked }) => {
      const test = reattached({ unblockedAt });
      await flush();

      expect(test.chat.sessions()[0].blocked !== null).toBe(isBlocked);
    },
  );

  it('signedIn_SavesWhenTheBlockEnded', async () => {
    const test = await limited();
    test.chat.restore(NOTHING_SAVED, []);
    test.setNow(4000);

    test.chat.signedIn('personal');

    expect(test.saved.last()?.sessions[0].unblockedAt).toBe(4000);
  });

  // Breaks if mail queued behind a compaction goes out once its turn is
  // refused.
  it('turnBlocked_HandsQueuedMailBackAndKeepsTheUsersMessage', async () => {
    const test = await started();
    test.activity('working');
    test.process.events.agentEvent(compactionStartedEvent('harness'));
    const turn = test.chat.sendForReview(ROW_ID, OWED_MAIL);
    await test.chat.send(ROW_ID, { text: 'mine', images: [], byUser: true });
    const queuedBefore = test.chat.sessions()[0].queued.length;

    test.process.events.agentEvent({
      type: 'turnBlocked',
      at: 1000,
      block: SIGNED_OUT,
    });

    expect(queuedBefore).toBe(2);
    expect(await turn).toBeNull();
    expect(test.chat.sessions()[0].queued.map(({ text }) => text)).toEqual([
      'mine',
    ]);
  });

  // Breaks if a compaction that failed frees a row whose turns are still
  // refused.
  it('appCompaction_EndsTheBlockOnlyOnceDone', async () => {
    const test = await started();
    test.process.events.agentEvent({
      type: 'turnBlocked',
      at: 1000,
      block: SIGNED_OUT,
    });
    test.harness.holdCompactions();
    test.chat.compact(ROW_ID, 'tidy');

    test.process.events.agentEvent({ type: 'turnEnded', at: 2000 });
    const afterTurn = blockedOf(test);
    test.process.events.agentEvent(compactionEndedEvent('failed'));
    const afterFailed = blockedOf(test);
    test.process.events.agentEvent(compactionEndedEvent('done'));

    expect(afterTurn).toEqual(SIGNED_OUT);
    expect(afterFailed).toEqual(SIGNED_OUT);
    expect(blockedOf(test)).toBeNull();
  });

  it.each([
    {
      call: 'sendIntoTurn' as const,
      message: { text: 'yes', images: [], byUser: true as const },
      userSends: 1,
    },
    {
      call: 'sendForReview' as const,
      message: { text: 'yes', images: [], byUser: true as const },
      userSends: 1,
    },
    {
      call: 'sendIntoTurn' as const,
      message: { text: 'yes', images: [] },
      userSends: 0,
    },
  ])(
    'writeIntoTurn_EmitsUserSentOnlyForTheUsersWords: $call $userSends',
    async ({ call, message, userSends }) => {
      const test = await started();
      test.activity('working');

      void test.chat[call](ROW_ID, message);
      await flush();

      expect(eventsOf(test, 'userSent')).toHaveLength(userSends);
    },
  );

  it.each<{
    by: string;
    fields: Pick<UserMessage, 'byUser'>;
    isBlocked: boolean;
    userSends: number;
  }>([
    {
      by: 'the user',
      fields: { byUser: true },
      isBlocked: false,
      userSends: 1,
    },
    { by: 'the app', fields: {}, isBlocked: true, userSends: 0 },
  ])(
    'send_By($by)_EndsTheBlockOnlyForTheUser',
    async ({ fields, isBlocked, userSends }) => {
      const test = await limited();

      test.chat.send(ROW_ID, { text: FAKE_HOLD_TEXT, images: [], ...fields });

      expect(blockedOf(test) !== null).toBe(isBlocked);
      expect(eventsOf(test, 'userSent')).toHaveLength(userSends);
    },
  );

  it.each([
    { profile: 'personal', isBlocked: false, unblocks: 1 },
    { profile: 'work', isBlocked: true, unblocks: 0 },
  ])(
    'signedIn_$profile_UnblocksOnlyItsRows',
    async ({ profile, isBlocked, unblocks }) => {
      const test = await limited();

      test.chat.signedIn(profile);

      expect(blockedOf(test) !== null).toBe(isBlocked);
      expect(eventsOf(test, 'unblocked')).toHaveLength(unblocks);
    },
  );

  const PERSONAL_DIR = '~/.claude-personal';
  // The row's latest process reports a turn refused at `at`.
  const refuse = (test: Started, at: number, block = SIGNED_OUT) => {
    test.harness.processes
      .at(-1)
      ?.events.agentEvent({ type: 'turnBlocked', at, block });
  };

  // Breaks if a working login frees a row it does not speak for, or leaves one
  // it does.
  it.each<{
    case: string;
    block: TurnBlock;
    dir: string;
    at: number;
    frees: boolean;
    isSignedOut: boolean;
  }>([
    {
      case: 'LaterLogin',
      block: SIGNED_OUT,
      dir: PERSONAL_DIR,
      at: 1001,
      frees: true,
      isSignedOut: true,
    },
    {
      case: 'OtherProfile',
      block: SIGNED_OUT,
      dir: '~/.claude',
      at: 1001,
      frees: false,
      isSignedOut: false,
    },
    {
      case: 'LoginAtTheRefusal',
      block: SIGNED_OUT,
      dir: PERSONAL_DIR,
      at: 1000,
      frees: false,
      isSignedOut: true,
    },
    {
      case: 'LoginBeforeTheRefusal',
      block: SIGNED_OUT,
      dir: PERSONAL_DIR,
      at: 999,
      frees: false,
      isSignedOut: true,
    },
    {
      case: 'LimitBlock',
      block: { reason: 'limit', message: FAKE_LIMIT_ERROR, resetsAt: null },
      dir: PERSONAL_DIR,
      at: 1001,
      frees: false,
      isSignedOut: false,
    },
  ])('loginWorked_$case', async ({ block, dir, at, frees, isSignedOut }) => {
    const test = await started();
    refuse(test, 1000, block);
    const signedOutBefore = test.chat.isSignedOut(dir);

    test.chat.loginWorked(dir, at);
    test.chat.loginWorked(dir, at);

    expect(signedOutBefore).toBe(isSignedOut);
    expect(blockedOf(test) === null).toBe(frees);
    const freed = {
      event: 'unblocked',
      data: { sessionId: ROW_ID, reason: 'signIn' },
    };
    expect(eventsOf(test, 'unblocked')).toEqual(frees ? [freed] : []);
  });

  // A row a working login freed at 2000 and refused again at 3000.
  const refusedAfterLogin = async () => {
    const test = await started();
    refuse(test, 1000);
    test.chat.loginWorked(PERSONAL_DIR, 2000);
    test.process.events.agentEvent({ type: 'turnEnded', at: 3000 });
    refuse(test, 3000);
    return test;
  };

  // Breaks if a provider that answers usage yet refuses turns has each poll
  // send the row's mail again.
  it.each([
    { after: 300_000, isFreed: false },
    { after: 300_001, isFreed: true },
  ])(
    'loginWorked_RefusedAfterALogin_WaitsBeforeFreeing: $after',
    async ({ after, isFreed }) => {
      const test = await refusedAfterLogin();

      test.chat.loginWorked(PERSONAL_DIR, 3000 + after);

      expect(blockedOf(test) === null).toBe(isFreed);
    },
  );

  // Breaks if a row keeps its wait once its block ended some other way.
  it.each<{ by: string; end: (test: Started) => Promise<void> | void }>([
    {
      by: 'a turn that goes through',
      end: (test) => {
        test.process.events.agentEvent({ type: 'turnEnded', at: 4000 });
        test.process.events.agentEvent({ type: 'turnEnded', at: 5000 });
      },
    },
    {
      by: "the user's message",
      end: (test) => {
        test.chat.send(ROW_ID, { text: 'go', images: [], byUser: true });
      },
    },
    { by: 'signedIn', end: (test) => test.chat.signedIn('personal') },
    {
      by: 'a compaction',
      end: (test) => {
        test.process.events.agentEvent({
          ...compactionEndedEvent('done', 'harness'),
          at: 4000,
        });
      },
    },
    {
      by: 'a clear',
      end: async (test) => {
        await test.chat.clear(ROW_ID);
        await flush();
        test.chat.send(ROW_ID, { text: 'go', images: [] });
        await flush();
      },
    },
    {
      by: 'a limit refusal',
      end: (test) =>
        refuse(test, 4000, {
          reason: 'limit',
          message: FAKE_LIMIT_ERROR,
          resetsAt: null,
        }),
    },
  ])('loginWorked_WaitStartsOverAfter $by', async ({ end }) => {
    const test = await refusedAfterLogin();

    await end(test);
    refuse(test, 10_000);
    test.chat.loginWorked(PERSONAL_DIR, 10_001);

    expect(blockedOf(test)).toBeNull();
  });

  const reattachReplaying = async (test: Started, replayed: AgentEvent[]) => {
    const { processId } = test.process.request;
    test.leave(FAKE_HARNESS_ID);
    test.sessionHost.setList([
      { id: processId, startedAt: 500, running: true, current: true },
    ]);
    test.harness.scriptAttach(processId, {
      outcome: 'process',
      turns: 0,
      replay(events) {
        for (const event of replayed) {
          events.agentEvent(event);
        }
      },
    });
    test.register(test.harness);
    await test.chat.harnessReturned(FAKE_HARNESS_ID);
    await flush();
  };

  it.each<{ replaying: string; before: AgentEvent }>([
    { replaying: 'a turn end', before: { type: 'turnEnded', at: 1000 } },
    {
      replaying: 'a compaction',
      before: compactionEndedEvent('done', 'harness'),
    },
  ])(
    'loginWorked_ReattachReplaying($replaying)_KeepsTheWait',
    async ({ before }) => {
      const test = await refusedAfterLogin();

      await reattachReplaying(test, [
        before,
        { type: 'turnBlocked', at: 1000, block: SIGNED_OUT },
        { type: 'turnEnded', at: 3000 },
        { type: 'turnBlocked', at: 3000, block: SIGNED_OUT },
      ]);

      test.chat.loginWorked(PERSONAL_DIR, 3001);
      const rightAfter = blockedOf(test);
      test.chat.loginWorked(PERSONAL_DIR, 3000 + 300_001);

      expect(test.harness.attachCalls).toHaveLength(1);
      expect(rightAfter).toEqual(SIGNED_OUT);
      expect(blockedOf(test)).toBeNull();
    },
  );

  it.each<{ replaying: string; inTheGap: AgentEvent }>([
    { replaying: 'a turn end', inTheGap: { type: 'turnEnded', at: 4000 } },
    {
      replaying: 'a compaction',
      inTheGap: { ...compactionEndedEvent('done', 'harness'), at: 4000 },
    },
  ])(
    'loginWorked_ReattachReplayingLater($replaying)_WaitStartsOver',
    async ({ inTheGap }) => {
      const test = await refusedAfterLogin();
      test.chat.loginWorked(PERSONAL_DIR, 3000 + 300_001);

      await reattachReplaying(test, [inTheGap]);
      test.harness.processes
        .at(-1)
        ?.events.agentEvent({ type: 'turnEnded', at: 10_000 });
      refuse(test, 10_000);
      test.chat.loginWorked(PERSONAL_DIR, 10_001);

      expect(test.harness.attachCalls).toHaveLength(1);
      expect(blockedOf(test)).toBeNull();
    },
  );

  it('clear_EndsTheBlockAndResetsTheContext', async () => {
    const test = await limited();
    const resetsBefore = eventsOf(test, 'contextReset').length;

    await test.chat.clear(ROW_ID);
    await flush();

    expect(blockedOf(test)).toBeNull();
    const resets = eventsOf(test, 'contextReset').slice(resetsBefore);
    const reset = {
      event: 'contextReset',
      data: { sessionId: ROW_ID, isNewConversation: true },
    };
    expect(resets).toEqual([reset, reset]);
  });

  it('contextReset_SaysWhetherTheConversationIsNew', async () => {
    const test = await started();

    test.process.events.agentEvent(compactionEndedEvent('done', 'harness'));

    expect(eventsOf(test, 'contextReset').map(({ data }) => data)).toEqual([
      { sessionId: ROW_ID, isNewConversation: true },
      { sessionId: ROW_ID, isNewConversation: false },
    ]);
  });

  // Breaks if a queued retry goes out as a line naming mail the compaction
  // dropped from the conversation.
  it('compactionDone_SendsAQueuedRetryWhole', async () => {
    const test = await started();
    test.activity('working');
    test.chat.send(ROW_ID, {
      text: 'short line',
      wholeText: 'whole message',
      images: [],
    });

    test.process.events.agentEvent(compactionEndedEvent('done', 'harness'));

    expect(test.chat.sessions()[0].queued.map(({ text }) => text)).toEqual([
      'whole message',
    ]);
  });

  it('interrupt_EmitsTurnInterruptedOnlyInATurn', async () => {
    const test = await started();
    test.chat.interrupt(ROW_ID);
    const atIdle = eventsOf(test, 'turnInterrupted').length;

    test.activity('working');
    test.chat.interrupt(ROW_ID);

    expect(atIdle).toBe(0);
    expect(eventsOf(test, 'turnInterrupted')).toHaveLength(1);
  });
});

describe('createChatSessions past ids and approvals', () => {
  it('restore_PastIds_ReachSessions', () => {
    const test = setUp();

    restoreOne(
      test,
      record('host-c', { pastHostSessionIds: ['host-a', 'host-b'] }),
      [],
    );
    test.chat.setHeadless(ROW_ID, true);

    expect(test.opened.map((info) => info.pastSessionIds)).toEqual([
      ['host-a', 'host-b'],
    ]);
    expect(test.saved.last()?.sessions[0].pastHostSessionIds).toEqual([
      'host-a',
      'host-b',
    ]);
  });

  const APPROVED_SEND = { ...IDLE_SEND, approvals: [PUSH_APPROVAL] };
  const OTHER_ROUND: PostedApproval = { ...PUSH_APPROVAL, roundId: 'round-2' };

  it.each<{
    given: string;
    arrange?: typeof startedRefusing;
    write(test: Awaited<ReturnType<typeof started>>): Promise<void>;
    approvals: PostedApproval[];
  }>([
    {
      given: 'an idle send',
      write: (test) => test.chat.send(ROW_ID, APPROVED_SEND),
      approvals: [PUSH_APPROVAL],
    },
    {
      given: 'a queued send',
      write: async (test) => {
        test.activity('working');
        await test.chat.send(ROW_ID, APPROVED_SEND);
        test.activity('idle');
      },
      approvals: [PUSH_APPROVAL],
    },
    {
      given: 'a write into the turn',
      write: async (test) => {
        test.activity('working');
        void test.chat.sendIntoTurn(ROW_ID, APPROVED_SEND);
      },
      approvals: [PUSH_APPROVAL],
    },
    {
      given: 'the same one twice',
      write: async (test) => {
        await test.chat.send(ROW_ID, APPROVED_SEND);
        await flush();
        await test.chat.send(ROW_ID, APPROVED_SEND);
      },
      approvals: [PUSH_APPROVAL],
    },
    {
      given: 'the same action from two rounds',
      write: async (test) => {
        await test.chat.send(ROW_ID, APPROVED_SEND);
        await flush();
        await test.chat.send(ROW_ID, {
          ...IDLE_SEND,
          approvals: [OTHER_ROUND],
        });
      },
      approvals: [PUSH_APPROVAL, OTHER_ROUND],
    },
    {
      given: 'an idle write that throws',
      arrange: startedRefusing,
      write: async (test) => {
        await expect(
          test.chat.send(ROW_ID, { ...APPROVED_SEND, text: REFUSED_TEXT }),
        ).rejects.toThrow('write refused');
      },
      approvals: [],
    },
    {
      given: 'a queued write that throws',
      arrange: startedRefusing,
      write: async (test) => {
        test.activity('working');
        await test.chat.send(ROW_ID, { ...APPROVED_SEND, text: REFUSED_TEXT });
        test.activity('idle');
      },
      approvals: [],
    },
  ])(
    'approvals_Written_SavedOnce: $given',
    async ({ arrange = started, write, approvals }) => {
      const test = await arrange();
      test.chat.restore(NOTHING_SAVED, []);
      test.chat.setHeadless(ROW_ID, true);

      await write(test);
      await flush();

      expect(test.saved.last()?.sessions[0].approvals).toEqual(approvals);
      expect(test.chat.restartFacts(ROW_ID)?.approvals).toEqual(approvals);
    },
  );

  it('approvals_ReturnedToTheBox_NotKept', async () => {
    const test = await started();
    test.activity('working');
    await test.chat.send(ROW_ID, APPROVED_SEND);

    await test.chat.clear(ROW_ID);
    await flush();

    expect(test.chat.sessions()[0].returned).toEqual([
      { id: 'returned-1', ...IDLE_SEND },
    ]);
  });
});

describe('createChatSessions restart facts', () => {
  const START = {
    harness: FAKE_HARNESS_ID,
    projectDir: PROJECT_DIR,
    profile: 'personal',
    role: null,
  };

  it('restartFacts_Row_ReadsEachField', async () => {
    const test = setUp();
    const hostId = PAST_ONE.sessionId;
    await test.carried.swapDone({
      from: 'host-a',
      to: hostId,
      at: 900,
      line: {
        beforeTokens: 200_000,
        afterTokens: 30_000,
        reason: 'auto',
        durationMs: 4000,
        path: '/carried/r1.md',
      },
    });
    restoreOne(
      test,
      record(hostId, {
        profile: 'personal',
        sent: true,
        titles: {
          user: 'own title',
          agent: 'agent title',
          firstMessage: 'first message',
        },
        role: 'reviewer',
        unattended: true,
        pastHostSessionIds: ['host-a', 'host-unused'],
        approvals: [PUSH_APPROVAL],
      }),
      [],
    );
    await test.chat.send(ROW_ID, IDLE_SEND);
    await flushRestart();

    const facts = test.chat.restartFacts(ROW_ID);

    expect(facts).toEqual({
      hostSessionId: hostId,
      harness: FAKE_HARNESS_ID,
      profileDir: '~/.claude-personal',
      projectDir: '/w/app',
      role: 'reviewer',
      model: 'fake-small',
      isUnattended: true,
      hosts: ['host-a', hostId],
      approvals: [PUSH_APPROVAL],
      busy: {
        turn: false,
        subagents: 0,
        background: 0,
        pendingPrompt: false,
      },
    });
  });

  it.each<{
    given: string;
    arrange(): Promise<{ test: ReturnType<typeof setUp>; rowId: string }>;
  }>([
    {
      given: 'a row chat does not hold',
      arrange: async () => ({ test: await started(), rowId: 'row-9' }),
    },
    {
      given: 'no host id',
      arrange: async () => {
        const { harness, control } = idDroppingHarness();
        control.reportsIds = false;
        const test = setUp({ harnesses: [harness] });
        const rowId = await test.chat.start(START);
        await flush();
        return { test, rowId };
      },
    },
    {
      given: 'a clear pending',
      arrange: async () => {
        const { harness, control } = idDroppingHarness();
        const test = setUp({ harnesses: [harness] });
        const rowId = await test.chat.start(START);
        await flush();
        control.reportsIds = false;
        await test.chat.clear(rowId);
        await flush();
        return { test, rowId };
      },
    },
    {
      given: 'an ephemeral row',
      arrange: async () => {
        const test = setUp();
        const rowId = await test.chat.launch({
          projectDir: PROJECT_DIR,
          profile: 'personal',
          message: IDLE_SEND,
          ephemeral: true,
        });
        await flush();
        return { test, rowId };
      },
    },
  ])('restartFacts_NoFacts_Null: $given', async ({ arrange }) => {
    const { test, rowId } = await arrange();

    expect(test.chat.restartFacts(rowId)).toBeNull();
  });

  const spawned = (agentId: string): AgentEvent => ({
    type: 'agentSpawned',
    at: 0,
    agentId,
    parentAgentId: MAIN_AGENT_ID,
    agentType: 'general-purpose',
    description: 'review',
    name: 'review',
    model: null,
    effort: null,
  });
  const taskStarted = (taskId: string): AgentEvent => ({
    type: 'taskStarted',
    at: 0,
    taskId,
    agentId: MAIN_AGENT_ID,
    description: 'build',
    command: 'npm run build',
    background: true,
  });
  const startedWithEvents = async (events: readonly AgentEvent[]) => {
    const test = await startedAndSent();
    for (const event of events) {
      test.process.events.agentEvent(event);
    }
    return test;
  };
  const NOT_BUSY: RestartFacts['busy'] = {
    turn: false,
    subagents: 0,
    background: 0,
    pendingPrompt: false,
  };

  it.each<{
    given: string;
    arrange(): Promise<Pick<ReturnType<typeof setUp>, 'chat'>>;
    busy: Partial<RestartFacts['busy']>;
  }>([
    {
      given: 'a turn',
      arrange: async () => {
        const test = await startedAndSent();
        test.activity('working');
        return test;
      },
      busy: { turn: true },
    },
    {
      given: 'one subagent',
      arrange: () => startedWithEvents([spawned('agent-1')]),
      busy: { subagents: 1 },
    },
    {
      given: 'one task',
      arrange: () => startedWithEvents([taskStarted('task-1')]),
      busy: { background: 1 },
    },
    {
      given: 'a subagent and two tasks',
      arrange: () =>
        startedWithEvents([
          spawned('agent-1'),
          taskStarted('task-1'),
          taskStarted('task-2'),
        ]),
      busy: { subagents: 1, background: 2 },
    },
    {
      given: 'one id seen as a subagent, then as a task',
      arrange: () =>
        startedWithEvents([spawned('shared-1'), taskStarted('shared-1')]),
      busy: { subagents: 1 },
    },
    {
      given: 'a permission card',
      arrange: async () => {
        const test = await startedAndSent();
        test.activity('working');
        await askBash(test);
        return test;
      },
      busy: { turn: true, pendingPrompt: true },
    },
    {
      given: 'an open gate wait',
      arrange: () => startedAndWaiting(),
      busy: {},
    },
  ])('restartFacts_Busy_CountsApart: $given', async ({ arrange, busy }) => {
    const test = await arrange();

    expect(test.chat.restartFacts(ROW_ID)?.busy).toEqual({
      ...NOT_BUSY,
      ...busy,
    });
  });
});

describe('createChatSessions note turn', () => {
  type SetUp = ReturnType<typeof setUp>;
  interface NoteOptions {
    prompt?: string;
    save?: () => Promise<boolean>;
  }

  const PERSONAL_DIR = '~/.claude-personal';
  const OLD_CONVERSATION = 'fake-session-1';
  const NOTE_PROMPT = 'write the note';
  const NOTE_REPLY = `fake agent heard: ${NOTE_PROMPT}`;
  const INTERRUPT = { method: 'interrupt' };

  function askForNote(
    test: Pick<SetUp, 'chat'>,
    { prompt = NOTE_PROMPT, save = () => Promise.resolve(true) }: NoteOptions,
  ) {
    const saved: string[] = [];
    const outcome = test.chat.writeNote(ROW_ID, {
      prompt,
      save: (text) => {
        saved.push(text);
        return save();
      },
    });
    return { outcome, saved };
  }

  async function startedWithNote(options: NoteOptions) {
    const test = await startedAndSent();
    const note = askForNote(test, options);
    await flushRestart();
    return { ...test, note };
  }

  async function startedWithNoteInAWait({
    kind = 'message',
    prompt = FAKE_HOLD_TEXT,
    save,
  }: NoteOptions & { kind?: 'message' | 'restart' } = {}) {
    const test = await startedAndSent({ restartCompacts: false });
    const outcomes: NoteOutcome[] = [];
    const triggersAfterTheNote: (string | undefined)[] = [];
    const gate = (): WaitVerdict => ({
      action: 'wait',
      run: async () => {
        outcomes.push(await askForNote(test, { prompt, save }).outcome);
        const { compaction } = test.chat.sessions()[0];
        triggersAfterTheNote.push(compaction?.trigger);
        return { action: 'send' };
      },
    });
    if (kind === 'message') {
      test.chat.addSendGate(gate, { first: true });
      await test.chat.send(ROW_ID, LATER);
    } else {
      test.chat.addRestartGate(gate);
      void test.chat.restart(ROW_ID);
    }
    await flushRestart();
    return { ...test, outcomes, triggersAfterTheNote };
  }

  function sendOf(text: string) {
    return sendCall({ text, images: [] });
  }

  function interruptsOf(process: { calls: readonly FakeAgentCall[] }) {
    return process.calls.filter(({ method }) => method === 'interrupt');
  }

  function replayNoteSoFar(events: AgentProcessEvents) {
    events.activity('working');
    events.entry({
      ...userEntry('note-prompt', NOTE_PROMPT, 'received'),
      at: 2000,
    });
    events.entry({ ...assistant('note-reply', NOTE_REPLY), at: 2200 });
  }

  it('writeNote_WholeTurn_EmitsOnlyUsageAndItsEnd', async () => {
    const test = await startedAndSent();
    const before = test.chat.sessions()[0];
    const emittedFrom = test.emitted.length;
    test.setOnEmit(({ event }) => {
      if (event === 'agentEvent') {
        test.setNow(4000);
      }
    });

    const { outcome, saved } = askForNote(test, {});
    await flushRestart();
    const after = test.chat.sessions()[0];
    const emitted = test.emitted.slice(emittedFrom);
    await test.chat.send(ROW_ID, LATER);
    await flush();

    expect(await outcome).toBe('saved');
    expect(saved).toEqual([NOTE_REPLY]);
    expect(emitted).toEqual([
      {
        event: 'agentEvent',
        data: {
          sessionId: ROW_ID,
          profileDir: PERSONAL_DIR,
          hostSessionId: OLD_CONVERSATION,
          event: fakeUsageEvent(2, 1000),
          replayed: false,
        },
      },
      {
        event: 'planUsage',
        data: { profileDir: PERSONAL_DIR, update: fakePlanRowUpdate(2, 4000) },
      },
      { event: 'noteTurnFinished', data: { sessionId: ROW_ID } },
    ]);
    expect(after.entries).toEqual(before.entries);
    expect(after.activeTime).toEqual(before.activeTime);
    expect(emittedOf(test, 'turnStarted').map(({ turn }) => turn)).toEqual([
      1, 2,
    ]);
    expect(test.sent('compaction').map(({ compaction }) => compaction)).toEqual(
      [{ trigger: 'note', reason: null, startedAt: 1000 }, null],
    );
  });

  it('writeNote_Prompt_AsksNoPrefix', async () => {
    const test = await startedAndSent();
    const note = owedText('NOTE');
    test.chat.addSendPrefix(note.read);

    await askForNote(test, {}).outcome;

    expect(note.counts.asked).toBe(0);
    expect(sentTexts(test.process)).toEqual([IDLE_SEND.text, NOTE_PROMPT]);
  });

  it.each<{
    given: string;
    rowId?: string;
    arrange(): Promise<SetUp>;
    justBefore?(test: SetUp): void;
  }>([
    {
      given: 'a row chat does not hold',
      rowId: 'row-9',
      arrange: () => startedAndSent(),
    },
    {
      given: 'an ephemeral row',
      arrange: async () => {
        const test = setUp();
        await test.chat.launch({
          projectDir: PROJECT_DIR,
          profile: 'personal',
          message: IDLE_SEND,
          ephemeral: true,
        });
        await flush();
        return test;
      },
    },
    {
      given: 'chat detached',
      arrange: async () => {
        const test = await startedAndSent();
        await test.chat.detachAll();
        return test;
      },
    },
    {
      given: 'an attach running',
      arrange: () => {
        const test = setUp();
        test.harness.scriptAttach('p1', {
          outcome: 'process',
          turns: 0,
          replay: () => undefined,
        });
        return Promise.resolve(test);
      },
      justBefore: (test) =>
        restoreOne(test, hostedRecord({ sent: true }), [hostedP1()]),
    },
    {
      given: 'no process',
      arrange: () => Promise.resolve(restoredResting()),
    },
    {
      given: 'a clear pending',
      arrange: async () => {
        const { harness, control } = idDroppingHarness();
        const test = await startedAndSent({ harnesses: [harness] });
        control.reportsIds = false;
        await test.chat.clear(ROW_ID);
        await flush();
        await test.chat.send(ROW_ID, IDLE_SEND);
        await flush();
        return { ...test, harness };
      },
    },
    { given: 'a row never sent to', arrange: () => started() },
    {
      given: 'a refused row',
      arrange: async () => {
        const test = await startedAndSent();
        await test.chat.send(ROW_ID, { text: FAKE_LIMIT_TEXT, images: [] });
        await flush();
        return test;
      },
    },
    {
      given: 'a stopping process',
      arrange: () => startedAndSent(),
      justBefore: (test) => test.chat.stopAll(),
    },
    {
      given: 'a note turn running',
      arrange: () => startedWithNote({ prompt: FAKE_HOLD_TEXT }),
    },
    {
      given: 'a turn running',
      arrange: async () => {
        const test = await startedAndSent();
        test.activity('working');
        return test;
      },
    },
    {
      given: 'a compaction asked for',
      arrange: () => startedAndSent(),
      justBefore: (test) => void test.chat.compact(ROW_ID, 'tidy'),
    },
    {
      given: 'a compaction running',
      arrange: async () => {
        const test = await startedAndSent();
        test.process.events.agentEvent(compactionStartedEvent('harness'));
        return test;
      },
    },
    {
      given: 'a message not taken in yet',
      arrange: async () => {
        const test = await startedSilent();
        await test.chat.send(ROW_ID, IDLE_SEND);
        return { ...test, harness: test.fake };
      },
    },
    {
      given: 'background work',
      arrange: async () => {
        const test = await startedAndSent();
        test.process.events.agentEvent(backgroundEvent(1000, 1));
        return test;
      },
    },
    {
      given: 'a permission card',
      arrange: async () => {
        const test = await startedAndSent();
        await askBash(test);
        return test;
      },
    },
    {
      given: 'a hold up',
      arrange: async () => {
        const test = await startedAndSent();
        test.harness.holdCompactions();
        test.chat.addSendGate(answerA);
        await test.chat.send(ROW_ID, LATER);
        await flush();
        return test;
      },
    },
    {
      given: 'a restart starting',
      arrange: async () => {
        const { harness } = firstIdleHoldingHarness();
        const test = await startedAndSent({ harnesses: [harness] });
        void test.chat.restart(ROW_ID);
        await flushRestart();
        return { ...test, harness };
      },
    },
    {
      given: 'a restart compacting',
      arrange: async () => {
        const test = await startedAndSent();
        test.harness.holdCompactions();
        void test.chat.restart(ROW_ID);
        await flushRestart();
        return test;
      },
    },
  ])(
    'writeNote_Busy_StartsNothing: $given',
    async ({ rowId = ROW_ID, arrange, justBefore }) => {
      const test = await arrange();
      const save = vi.fn(() => Promise.resolve(true));

      justBefore?.(test);
      const outcome = test.chat.writeNote(rowId, { prompt: NOTE_PROMPT, save });
      await flushRestart();

      expect(await outcome).toBe('busy');
      expect(save).not.toHaveBeenCalled();
      expect(test.harness.processes.flatMap(sentTexts)).not.toContain(
        NOTE_PROMPT,
      );
      expect(emittedOf(test, 'noteTurnFinished')).toEqual([]);
    },
  );

  it('writeNote_FromAGateOfAResting_Send_StartsTheNoteTurn', async () => {
    const test = restoredResting();
    const busyTurns: (boolean | undefined)[] = [];
    test.chat.addSendGate(() => ({
      action: 'wait',
      run: async () => {
        busyTurns.push(test.chat.restartFacts(ROW_ID)?.busy.turn);
        await askForNote(test, {}).outcome;
        return { action: 'send' };
      },
    }));

    await test.chat.send(ROW_ID, { text: 'go on', images: [] });
    await flushRestart();

    expect(busyTurns).toEqual([false]);
    expect(test.harness.processes.flatMap(sentTexts)).toContain(NOTE_PROMPT);
  });

  it.each<{
    kind: 'message' | 'restart';
    outcome: NoteOutcome;
    prompt: string;
    isSaved: boolean;
    textsByProcess: string[][];
  }>([
    {
      kind: 'message',
      outcome: 'saved',
      prompt: NOTE_PROMPT,
      isSaved: true,
      textsByProcess: [[IDLE_SEND.text, NOTE_PROMPT, LATER.text]],
    },
    {
      kind: 'message',
      outcome: 'failed',
      prompt: NOTE_PROMPT,
      isSaved: false,
      textsByProcess: [[IDLE_SEND.text, NOTE_PROMPT, LATER.text]],
    },
    {
      kind: 'message',
      outcome: 'stopped',
      prompt: FAKE_HOLD_TEXT,
      isSaved: true,
      textsByProcess: [[IDLE_SEND.text, FAKE_HOLD_TEXT, LATER.text]],
    },
    {
      kind: 'restart',
      outcome: 'saved',
      prompt: NOTE_PROMPT,
      isSaved: true,
      textsByProcess: [[IDLE_SEND.text, NOTE_PROMPT], []],
    },
    {
      kind: 'restart',
      outcome: 'failed',
      prompt: NOTE_PROMPT,
      isSaved: false,
      textsByProcess: [[IDLE_SEND.text, NOTE_PROMPT], []],
    },
    {
      kind: 'restart',
      outcome: 'stopped',
      prompt: FAKE_HOLD_TEXT,
      isSaved: true,
      textsByProcess: [[IDLE_SEND.text, FAKE_HOLD_TEXT], []],
    },
  ])(
    'writeNote_InsideAGatesWait_Runs: $kind, $outcome',
    async ({ kind, outcome, prompt, isSaved, textsByProcess }) => {
      const test = await startedWithNoteInAWait({
        kind,
        prompt,
        save: () => Promise.resolve(isSaved),
      });

      if (outcome === 'stopped') {
        test.chat.interrupt(ROW_ID);
      }
      await flushRestart();

      expect(test.outcomes).toEqual([outcome]);
      expect(test.triggersAfterTheNote).toEqual(['note']);
      expect(test.harness.processes.map(sentTexts)).toEqual(textsByProcess);
      expect(test.chat.sessions()[0].compaction).toBeNull();
    },
  );

  it.each<{
    given: string;
    settle(save: PromiseWithResolvers<boolean>): void;
    expected: NoteOutcome;
  }>([
    { given: 'true', settle: (save) => save.resolve(true), expected: 'saved' },
    {
      given: 'false',
      settle: (save) => save.resolve(false),
      expected: 'failed',
    },
    {
      given: 'a rejection',
      settle: (save) => save.reject(new Error('disk full')),
      expected: 'failed',
    },
  ])(
    'writeNote_Save_DecidesTheOutcome: $given',
    async ({ settle, expected }) => {
      const save = Promise.withResolvers<boolean>();
      const test = await startedWithNote({ save: () => save.promise });
      await test.chat.send(ROW_ID, LATER);
      await flushRestart();
      const queuedInTheSave = test.chat
        .sessions()[0]
        .queued.map(({ text }) => text);
      const sentInTheSave = sentTexts(test.process);

      settle(save);
      await flushRestart();

      expect(test.note.saved).toEqual([NOTE_REPLY]);
      expect(queuedInTheSave).toEqual([LATER.text]);
      expect(sentInTheSave).toEqual([IDLE_SEND.text, NOTE_PROMPT]);
      expect(await test.note.outcome).toBe(expected);
      expect(sentTexts(test.process)).toEqual([
        IDLE_SEND.text,
        NOTE_PROMPT,
        LATER.text,
      ]);
    },
  );

  it('writeNote_MessageArrivesAtRest_AsksTheGatesAtItsEnd', async () => {
    const save = Promise.withResolvers<boolean>();
    const test = await startedWithNote({ save: () => save.promise });
    let isNoteSaved = false;
    const asked: { text: string; isNoteSaved: boolean }[] = [];
    test.chat.addSendGate(({ text }) => {
      asked.push({ text, isNoteSaved });
      return null;
    });
    await test.chat.send(ROW_ID, LATER);
    await flushRestart();
    const askedInTheNoteTurn = [...asked];

    isNoteSaved = true;
    save.resolve(true);
    await flushRestart();

    expect(askedInTheNoteTurn).toEqual([]);
    expect(asked).toEqual([{ text: LATER.text, isNoteSaved: true }]);
    expect(sentTexts(test.process)).toEqual([
      IDLE_SEND.text,
      NOTE_PROMPT,
      LATER.text,
    ]);
  });

  it.each<{ given: string; endsBeforeTheSave: boolean }>([
    { given: 'and ends before the save settles', endsBeforeTheSave: true },
    { given: 'and outlasts the save', endsBeforeTheSave: false },
  ])(
    'writeNote_TurnStartsWhileItSaves_HoldsTheQueueForBoth: $given',
    async ({ endsBeforeTheSave }) => {
      const save = Promise.withResolvers<boolean>();
      const test = await startedWithNote({ save: () => save.promise });
      const asked = textsAskedAtTheGate(test);
      await test.chat.send(ROW_ID, LATER);
      test.process.events.agentEvent({ type: 'turnStarted', at: 3000 });
      test.activity('working');
      test.process.events.entry(assistant('woke', 'the task ended'));
      const shownInTheTurn = test.chat.sessions()[0];
      const isInNoteTurn = test.chat.isInNoteTurn(ROW_ID);
      if (endsBeforeTheSave) {
        test.activity('idle');
      }
      await flushRestart();
      const sentInTheSave = sentTexts(test.process);

      save.resolve(true);
      await flushRestart();
      const sentAfterTheSave = sentTexts(test.process);
      if (!endsBeforeTheSave) {
        test.activity('idle');
        await flushRestart();
      }

      expect(shownInTheTurn.activity).toBe('working');
      expect(shownInTheTurn.entries).toContainEqual(
        expect.objectContaining({ text: 'the task ended' }),
      );
      expect(isInNoteTurn).toBe(false);
      expect(sentInTheSave).toEqual([IDLE_SEND.text, NOTE_PROMPT]);
      expect(sentAfterTheSave).toEqual(
        endsBeforeTheSave
          ? [IDLE_SEND.text, NOTE_PROMPT, LATER.text]
          : [IDLE_SEND.text, NOTE_PROMPT],
      );
      expect(sentTexts(test.process)).toEqual([
        IDLE_SEND.text,
        NOTE_PROMPT,
        LATER.text,
      ]);
      expect(asked).toEqual([LATER.text]);
      expect(await test.note.outcome).toBe('saved');
    },
  );

  it('writeNote_TurnStartsWhileItSaves_TakesCardsAndTheStop', async () => {
    const save = Promise.withResolvers<boolean>();
    const test = await startedWithNote({ save: () => save.promise });
    test.process.events.agentEvent({ type: 'turnStarted', at: 3000 });
    test.activity('working');

    void test.harness.askPermission(ROW_ID, {
      toolName: 'Bash',
      input: { command: 'ls' },
      toolUseId: 'tu-1',
    });
    await flushRestart();
    const shownWithTheCard = test.chat.sessions()[0];
    test.chat.interrupt(ROW_ID);
    save.resolve(true);
    await flushRestart();

    expect(shownWithTheCard.activity).toBe('waiting');
    expect(shownWithTheCard.entries).toContainEqual(
      expect.objectContaining({ kind: 'permission', answer: null }),
    );
    expect(interruptsOf(test.process)).toEqual([INTERRUPT]);
    expect(await test.note.outcome).toBe('stopped');
  });

  it.each<{
    given: string;
    act(test: SetUp, waitingId: string): void;
    written: UserMessage[];
  }>([
    {
      given: 'interrupt',
      act: (test) => test.chat.interrupt(ROW_ID),
      written: [LATER],
    },
    {
      given: 'sendNow',
      act: (test, waitingId) => test.chat.sendNow(ROW_ID, waitingId),
      written: [LATER],
    },
    {
      given: 'sendAllNow',
      act: (test) => void test.chat.sendAllNow(ROW_ID, PENDING),
      written: [LATER, PENDING],
    },
  ])(
    'writeNote_UserActs_StopsAndSendsToTheOldConversation: $given',
    async ({ act, written }) => {
      const test = await startedWithNoteInAWait();

      act(test, test.chat.sessions()[0].queued[0].id);
      await flushRestart();

      expect(test.outcomes).toEqual(['stopped']);
      expect(startsOf(test)).toHaveLength(1);
      expect(test.process.calls).toEqual([
        sendCall(IDLE_SEND),
        sendOf(FAKE_HOLD_TEXT),
        INTERRUPT,
        ...written.map(sendCall),
      ]);
      expect(test.sentReturned()).toEqual([]);
      expect(emittedOf(test, 'turnInterrupted')).toEqual([]);
    },
  );

  it('writeNote_PulledBack_StopsAndWritesNothing', async () => {
    const test = await startedWithNoteInAWait();

    test.chat.pullBack(ROW_ID, test.chat.sessions()[0].queued[0].id);
    await flushRestart();

    expect(test.outcomes).toEqual(['stopped']);
    expect(test.process.calls).toEqual([
      sendCall(IDLE_SEND),
      sendOf(FAKE_HOLD_TEXT),
      INTERRUPT,
    ]);
    expect(test.sentReturned()).toEqual([
      { sessionId: ROW_ID, messages: [LATER] },
    ]);
  });

  it('writeNote_Clear_Stopped', async () => {
    const test = await startedWithNote({ prompt: FAKE_HOLD_TEXT });

    await test.chat.clear(ROW_ID);
    await flushRestart();

    expect(await test.note.outcome).toBe('stopped');
    expect(test.note.saved).toEqual([]);
    expect(interruptsOf(test.process)).toEqual([INTERRUPT]);
    expect(test.harness.processes.slice(1).flatMap(sentTexts)).toEqual([]);
    expect(test.chat.isInNoteTurn(ROW_ID)).toBe(false);
    expect(test.chat.sessions()[0].compaction).toBeNull();
  });

  it.each([
    {
      given: 'a sign-in refusal, which adds to the count',
      prompt: FAKE_SIGNED_OUT_TEXT,
      isFreedAtOnce: false,
    },
    {
      given: 'a limit refusal, which starts the count over',
      prompt: FAKE_LIMIT_TEXT,
      isFreedAtOnce: true,
    },
  ])(
    'writeNote_SignInRefusal_ReachesTheLoginRetries: $given',
    async ({ prompt, isFreedAtOnce }) => {
      const test = await startedAndSent();
      const refuseForSignIn = (at: number) =>
        test.process.events.agentEvent({
          type: 'turnBlocked',
          at,
          block: {
            reason: 'signIn',
            message: FAKE_SIGNED_OUT_ERROR,
            resetsAt: null,
          },
        });
      const isBlocked = () => test.chat.sessions()[0].blocked !== null;
      refuseForSignIn(1000);
      test.chat.loginWorked(PERSONAL_DIR, 2000);
      const noticesBefore = noticesOf(test);
      test.setNow(3000);

      const outcome = await askForNote(test, { prompt }).outcome;
      const isBlockedByTheNote = isBlocked();
      const noticesAfter = noticesOf(test);
      refuseForSignIn(4000);
      test.chat.loginWorked(PERSONAL_DIR, 4001);
      const isFreedAtFirst = !isBlocked();
      test.chat.loginWorked(PERSONAL_DIR, 4000 + 300_001);

      expect(outcome).toBe('failed');
      expect(isBlockedByTheNote).toBe(false);
      expect(noticesAfter).toEqual(noticesBefore);
      expect(isFreedAtFirst).toBe(isFreedAtOnce);
      expect(isBlocked()).toBe(false);
    },
  );

  it('writeNote_PermissionCard_DeniedAndUndrawn', async () => {
    const test = await startedWithNote({ prompt: FAKE_HOLD_TEXT });
    const entriesBefore = test.chat.sessions()[0].entries;

    await askBash(test);
    await flushRestart();

    expect(await test.note.outcome).toBe('failed');
    expect(
      permissionAnswers(test.process).map(({ decision }) => decision),
    ).toEqual([{ allowed: false, reason: NOTE_TURN_DENIAL_REASON }]);
    expect(interruptsOf(test.process)).toEqual([INTERRUPT]);
    expect(test.chat.sessions()[0].entries).toEqual(entriesBefore);
  });

  it('writeNote_DeadlinePasses_Fails', async () => {
    const test = await startedAndSent();
    test.chat.addCompactionDeadline(() => DEADLINE_MS);
    const { outcome, saved } = askForNote(test, { prompt: FAKE_HOLD_TEXT });
    await flushRestart();

    test.retryTimers.runAfter(DEADLINE_MS);
    await flushRestart();

    expect(await outcome).toBe('failed');
    expect(saved).toEqual([]);
    expect(interruptsOf(test.process)).toEqual([INTERRUPT]);
  });

  it('writeNote_OwnCompaction_GoesOutAndFailsTheNote', async () => {
    const test = await startedAndSent();
    test.harness.holdCompactions();
    const { outcome, saved } = askForNote(test, { prompt: FAKE_COMPACT_TEXT });
    await flushRestart();
    await test.chat.send(ROW_ID, LATER);
    const callsInTheCompaction = [...test.process.calls];
    const slotInTheCompaction = test.chat.sessions()[0].compaction;

    test.harness.releaseCompactions();
    await flushRestart();

    expect(slotInTheCompaction?.trigger).toBe('harness');
    expect(callsInTheCompaction).toEqual([
      sendCall(IDLE_SEND),
      sendOf(FAKE_COMPACT_TEXT),
    ]);
    expect(await outcome).toBe('failed');
    expect(saved).toEqual([]);
    expect(
      emittedOf(test, 'agentEvent')
        .map(({ event }) => event.type)
        .filter((type) => type.startsWith('compaction')),
    ).toEqual(['compactionStarted', 'compactionEnded']);
    expect(test.chat.sessions()[0].entries.map(({ kind }) => kind)).toContain(
      'compaction',
    );
    expect(test.process.calls).toEqual([
      ...callsInTheCompaction,
      INTERRUPT,
      sendCall(LATER),
    ]);
  });

  it('writeNote_ProcessDies_FailsAndRestsTheRow', async () => {
    const test = await startedWithNoteInAWait({ prompt: FAKE_END_TEXT });

    expect(test.outcomes).toEqual(['failed']);
    expect(
      emittedOf(test, 'agentEvent').filter(
        ({ event }) => event.type === 'sessionEnded',
      ),
    ).toHaveLength(1);
    expect(emittedOf(test, 'processEnded')).toMatchObject([
      {
        sessionId: ROW_ID,
        hostSessionId: OLD_CONVERSATION,
        code: 0,
        error: null,
      },
    ]);
    expect(test.sentReturned()).toEqual([
      { sessionId: ROW_ID, messages: [LATER] },
    ]);
    expect(test.chat.sessions()[0].running).toBe(false);
    expect(test.harness.processes.map(sentTexts)).toEqual([
      [IDLE_SEND.text, FAKE_END_TEXT],
    ]);
  });

  it('writeNote_Mark_SavedBeforeThePromptAndGoneAfter', async () => {
    const test = await startedAndSent();
    test.chat.restore(NOTHING_SAVED, []);
    const { store } = test.saved;
    const save = store.save.bind(store);
    const disk = Promise.withResolvers<void>();
    store.save = async (snapshot) => {
      await save(snapshot);
      await disk.promise;
    };
    test.setNow(2500);

    const { outcome } = askForNote(test, {});
    await flushRestart();
    const markInTheSave = test.saved.last()?.sessions[0].noteTurn;
    const sentInTheSave = sentTexts(test.process);
    disk.resolve();
    await flushRestart();

    expect(markInTheSave).toEqual({ from: 2500 });
    expect(sentInTheSave).toEqual([IDLE_SEND.text]);
    expect(await outcome).toBe('saved');
    expect(sentTexts(test.process)).toEqual([IDLE_SEND.text, NOTE_PROMPT]);
    expect(test.saved.last()?.sessions[0].noteTurn).toBeNull();
  });

  it.each<{
    expected: NoteOutcome;
    end(test: Awaited<ReturnType<typeof started>>): void;
  }>([
    {
      expected: 'saved',
      end: (test) => {
        test.process.events.entry(assistant('note-1', 'the note'));
        test.process.events.agentEvent({ type: 'replyEnded', at: 5000 });
        test.activity('idle');
      },
    },
    { expected: 'failed', end: (test) => test.activity('idle') },
    { expected: 'stopped', end: (test) => test.chat.interrupt(ROW_ID) },
  ])('writeNote_Ended_RecordsTheSpan: $expected', async ({ expected, end }) => {
    const test = await startedAndSent();
    test.setNow(2000);
    const { outcome } = askForNote(test, {
      prompt: FAKE_HOLD_TEXT,
      save: () => {
        test.setNow(9000);
        return Promise.resolve(true);
      },
    });
    await flushRestart();

    test.setNow(5000);
    end(test);
    await flushRestart();

    expect(await outcome).toBe(expected);
    expect(test.carried.noteSpansOf(OLD_CONVERSATION)).toEqual([
      { hostSessionId: OLD_CONVERSATION, from: 2000, to: 5000 },
    ]);
  });

  it.each<{ given: string; prompt: string; saved: string[] }>([
    { given: 'in the turn', prompt: FAKE_HOLD_TEXT, saved: [] },
    { given: 'while it saves', prompt: NOTE_PROMPT, saved: [NOTE_REPLY] },
  ])('writeNote_Quit_KeepsTheMark: $given', async ({ prompt, saved }) => {
    const test = await startedAndSent();
    test.chat.restore(NOTHING_SAVED, []);
    test.setNow(2500);
    const save = Promise.withResolvers<boolean>();
    const note = askForNote(test, { prompt, save: () => save.promise });
    await flushRestart();

    await test.chat.detachAll();
    save.resolve(true);
    await flushRestart();

    expect(await note.outcome).toBe('stopped');
    expect(note.saved).toEqual(saved);
    expect(test.saved.last()?.sessions[0].noteTurn).toEqual({ from: 2500 });
    expect(test.carried.noteSpansOf(OLD_CONVERSATION)).toEqual([]);
    expect(emittedOf(test, 'noteTurnFinished')).toEqual([]);
  });

  it('writeNote_PromptDropped_RecordedAndKeptFromTheBox', async () => {
    const test = await startedAndSent();
    test.chat.restore(NOTHING_SAVED, []);
    const { outcome } = askForNote(test, { prompt: FAKE_HOLD_TEXT });
    await flushRestart();

    test.process.events.messageDropped('user-9', {
      text: FAKE_HOLD_TEXT,
      images: [],
    });
    await flushRestart();

    expect(await outcome).toBe('failed');
    expect(test.saved.last()?.sessions[0].returnedDrops).toEqual(['user-9']);
    expect(test.sentReturned()).toEqual([]);
  });

  it('writeNote_HarnessLeaves_KeepsTheMarkAndHidesTheNote', async () => {
    const test = await startedAndSent();
    test.chat.restore(NOTHING_SAVED, []);
    test.harness.setHistory(OLD_CONVERSATION, [
      userEntry('history:u1', 'earlier', 'received'),
    ]);
    test.setNow(2000);
    const { outcome } = askForNote(test, { prompt: FAKE_HOLD_TEXT });
    await flushRestart();
    const { processId } = test.process.request;

    test.leave(FAKE_HARNESS_ID);
    await flushRestart();
    const markAway = test.saved.last()?.sessions[0].noteTurn;
    const spansAway = test.carried.noteSpansOf(OLD_CONVERSATION);
    test.setNow(6000);
    test.sessionHost.setList([hostedP1({ id: processId })]);
    test.harness.scriptAttach(processId, {
      outcome: 'process',
      turns: 0,
      replay: replayNoteSoFar,
    });
    test.register(test.harness);
    await test.chat.harnessReturned(FAKE_HARNESS_ID);
    await flushRestart();
    for (const { events } of attachedOf(test)) {
      events.activity('idle');
    }
    await flushRestart();

    expect(await outcome).toBe('failed');
    expect(markAway).toEqual({ from: 2000 });
    expect(spansAway).toEqual([]);
    expect(test.carried.noteSpansOf(OLD_CONVERSATION)).toEqual([
      { hostSessionId: OLD_CONVERSATION, from: 2000, to: 6000 },
    ]);
    expect(test.saved.last()?.sessions[0].noteTurn).toBeNull();
    expect(
      test.chat
        .sessions()[0]
        .entries.flatMap((entry) =>
          entry.kind === 'user' || entry.kind === 'assistant'
            ? [entry.text]
            : [],
        ),
    ).toEqual(['earlier']);
  });

  it.each<{
    given: string;
    hosted: HostedProcessInfo[];
    replay(events: AgentProcessEvents): void;
    writtenAtFirst: string[];
    interrupts: { method: string }[];
    spans: { hostSessionId: string; from: number; to: number }[];
  }>([
    {
      given: 'running',
      hosted: [hostedP1({ startedAt: 1500 })],
      replay: replayNoteSoFar,
      writtenAtFirst: [],
      interrupts: [INTERRUPT],
      spans: [{ hostSessionId: 'host-a', from: 2000, to: 6000 }],
    },
    {
      given: 'ended in the log',
      hosted: [hostedP1({ startedAt: 1500 })],
      replay(events) {
        replayNoteSoFar(events);
        events.agentEvent({ type: 'replyEnded', at: 2300 });
        events.agentEvent({ type: 'turnEnded', at: 2300 });
        events.activity('idle');
      },
      writtenAtFirst: [LATER.text],
      interrupts: [],
      spans: [{ hostSessionId: 'host-a', from: 2000, to: 2300 }],
    },
    {
      given: 'the prompt never written',
      hosted: [hostedP1({ startedAt: 1500 })],
      replay: () => undefined,
      writtenAtFirst: [LATER.text],
      interrupts: [],
      spans: [],
    },
    {
      given: 'the prompt dropped in the log',
      hosted: [hostedP1({ startedAt: 1500 })],
      replay(events) {
        events.messageDropped('note-prompt', {
          text: NOTE_PROMPT,
          images: [],
        });
      },
      writtenAtFirst: [LATER.text],
      interrupts: [],
      spans: [],
    },
    {
      given: 'the process gone',
      hosted: [],
      replay: () => undefined,
      writtenAtFirst: [LATER.text],
      interrupts: [],
      spans: [{ hostSessionId: 'host-a', from: 2000, to: 6000 }],
    },
  ])(
    'restore_NoteTurnMark_InterruptsAndHides: $given',
    async ({ hosted, replay, writtenAtFirst, interrupts, spans }) => {
      const test = setUp({ clockNow: 6000 });
      test.harness.setHistory('host-a', [
        userEntry('history:u1', 'earlier', 'received'),
      ]);
      test.harness.scriptAttach('p1', { outcome: 'process', turns: 0, replay });
      const asked = textsAskedAtTheGate(test);

      restoreOne(
        test,
        hostedRecord({ sent: true, queued: [LATER], noteTurn: { from: 2000 } }),
        hosted,
      );
      await flushRestart();
      const written = test.harness.processes.flatMap(sentTexts);
      for (const { events } of attachedOf(test)) {
        events.activity('idle');
      }
      await flushRestart();

      expect(written).toEqual(writtenAtFirst);
      expect(test.harness.processes.flatMap(interruptsOf)).toEqual(interrupts);
      expect(test.carried.noteSpansOf('host-a')).toEqual(spans);
      expect(test.saved.last()?.sessions[0].noteTurn).toBeNull();
      expect(test.sentReturned()).toEqual([]);
      expect(asked).toEqual([LATER.text]);
      expect(test.harness.processes.map(sentTexts)).toEqual([[LATER.text]]);
      expect(
        test.chat
          .sessions()[0]
          .entries.flatMap((entry) =>
            entry.kind === 'user' || entry.kind === 'assistant'
              ? [entry.text]
              : [],
          ),
      ).toEqual(['earlier', LATER.text, `fake agent heard: ${LATER.text}`]);
      expect(
        test.emitted
          .map(({ event }) => event)
          .filter(
            (event) => event === 'turnStarted' || event === 'turnFinished',
          ),
      ).toEqual(['turnStarted', 'turnFinished']);
    },
  );

  const WOKEN_REPLY = 'woken by the timer';
  const WOKEN_CARD: Extract<ChatEntry, { kind: 'permission' }> = {
    kind: 'permission',
    id: 'woken-card',
    at: 3060,
    toolName: 'Bash',
    input: { command: 'ls' },
    summary: 'ls',
    answer: null,
    raw: [],
  };
  const NOTE_SPAN = { hostSessionId: 'host-a', from: 2000, to: 2300 };

  function replayNoteThenALaterTurn(events: AgentProcessEvents) {
    replayNoteSoFar(events);
    events.agentEvent({ type: 'replyEnded', at: 2300 });
    events.entry({ ...assistant('note-last', 'the end of it'), at: 2300 });
    events.agentEvent({ type: 'turnEnded', at: 2300 });
    events.agentEvent({ type: 'turnStarted', at: 3000 });
    events.entry({ ...assistant('woken', WOKEN_REPLY), at: 3050 });
  }

  async function restoredAfterTheNote(
    replay: (events: AgentProcessEvents) => void,
    queued: UserMessage[] = [],
  ) {
    const test = setUp({ clockNow: 6000 });
    test.harness.setHistory('host-a', [
      userEntry('history:u1', 'earlier', 'received'),
    ]);
    test.harness.scriptAttach('p1', { outcome: 'process', turns: 0, replay });
    test.chat.addCompactionDeadline(() => DEADLINE_MS);
    restoreOne(
      test,
      hostedRecord({ sent: true, queued, noteTurn: { from: 2000 } }),
      [hostedP1({ startedAt: 1500 })],
    );
    await flushRestart();
    return { ...test, attached: attachedOf(test)[0] };
  }

  it('restore_NoteTurnMark_LaterTurnFinished_IsShownAndReported', async () => {
    const test = await restoredAfterTheNote((events) => {
      replayNoteThenALaterTurn(events);
      events.agentEvent({ type: 'turnEnded', at: 3100 });
      events.activity('idle');
    });

    expect(
      test.chat
        .sessions()[0]
        .entries.flatMap((entry) =>
          entry.kind === 'user' || entry.kind === 'assistant'
            ? [entry.text]
            : [],
        ),
    ).toEqual(['earlier', WOKEN_REPLY]);
    expect(
      emittedOf(test, 'agentEvent')
        .filter(({ event }) => event.type.startsWith('turn'))
        .map(({ event }) => [event.type, event.at]),
    ).toEqual([
      ['turnStarted', 3000],
      ['turnEnded', 3100],
    ]);
    expect(test.carried.noteSpansOf('host-a')).toEqual([NOTE_SPAN]);
    expect(interruptsOf(test.attached)).toEqual([]);
    expect(emittedOf(test, 'noteTurnFinished')).toEqual([
      { sessionId: ROW_ID },
    ]);
  });

  it.each([
    {
      given: 'the note turn itself',
      replayUpToTheEnd: (events: AgentProcessEvents) => {
        replayNoteSoFar(events);
        events.agentEvent({ type: 'turnEnded', at: 2300 });
      },
      refusedAt: 2300,
      isBlocked: false,
      reportedAt: [],
    },
    {
      given: 'a later turn',
      replayUpToTheEnd: (events: AgentProcessEvents) => {
        replayNoteThenALaterTurn(events);
        events.agentEvent({ type: 'turnEnded', at: 3100 });
      },
      refusedAt: 3100,
      isBlocked: true,
      reportedAt: [3100],
    },
  ])(
    'restore_NoteTurnMark_RefusalOf: $given',
    async ({ replayUpToTheEnd, refusedAt, isBlocked, reportedAt }) => {
      const test = await restoredAfterTheNote((events) => {
        replayUpToTheEnd(events);
        events.agentEvent({
          type: 'turnBlocked',
          at: refusedAt,
          block: {
            reason: 'signIn',
            message: FAKE_SIGNED_OUT_ERROR,
            resetsAt: null,
          },
        });
        events.activity('idle');
      });

      expect(test.chat.sessions()[0].blocked !== null).toBe(isBlocked);
      expect(
        emittedOf(test, 'agentEvent')
          .filter(({ event }) => event.type === 'turnBlocked')
          .map(({ event }) => event.at),
      ).toEqual(reportedAt);
    },
  );

  it('restore_NoteTurnMark_LaterTurnRunning_IsLeftToRun', async () => {
    const test = await restoredAfterTheNote(
      (events) => {
        replayNoteThenALaterTurn(events);
        events.permission({ entry: WOKEN_CARD });
        events.activity('working');
      },
      [LATER],
    );
    const { events } = test.attached;
    const row = () => test.chat.sessions()[0];
    const activityAtTheCard = row().activity;
    const markAtTheCard = test.saved.last()?.sessions[0].noteTurn;
    const cards = row().entries.filter(({ kind }) => kind === 'permission');

    events.entry({ ...WOKEN_CARD, answer: { allowed: true, reason: null } });
    const activityAfterTheCard = row().activity;
    const writtenInTheTurn = sentTexts(test.attached);
    events.activity('idle');
    await flushRestart();

    expect(activityAtTheCard).toBe('waiting');
    expect(markAtTheCard).toBeNull();
    expect(cards).toMatchObject([{ answer: null }]);
    expect(permissionAnswers(test.attached)).toEqual([]);
    expect(activityAfterTheCard).toBe('working');
    expect(writtenInTheTurn).toEqual([]);
    expect(sentTexts(test.attached)).toEqual([LATER.text]);
    expect(interruptsOf(test.attached)).toEqual([]);
    expect(test.carried.noteSpansOf('host-a')).toEqual([NOTE_SPAN]);
  });

  it('restore_NoteTurnMark_LaterCompaction_KeepsItsDeadline', async () => {
    const test = await restoredAfterTheNote((events) => {
      replayNoteThenALaterTurn(events);
      events.agentEvent({
        type: 'compactionStarted',
        at: 3060,
        trigger: 'harness',
      });
      events.activity('working');
    });
    const interruptsBefore = interruptsOf(test.attached);

    test.retryTimers.runAfter(DEADLINE_MS);

    expect(interruptsBefore).toEqual([]);
    expect(interruptsOf(test.attached)).toHaveLength(1);
  });
});

describe('createChatSessions swap', () => {
  const SAVED_SWAP: SwapRecord = {
    from: 'host-a',
    to: null,
    fromProcessId: 'p1',
    toProcessId: null,
    message: IDLE_SEND,
    mailIds: [],
    pins: NO_PINS,
    path: '/carried/one.md',
    line: { beforeTokens: 180_000, reason: 'Restart', startedAt: 1000 },
  };
  const UNRECORDED = hostedP1({ id: `${ROW_ID}-2-900` });

  it('mail_WaitsInANewProcessTheRecoveryEnds_CallSettlesNull', async () => {
    const test = setUp();
    const settles: (number | null)[] = [];
    test.harness.setHistory('host-a', []);
    test.harness.scriptAttach('p2', {
      outcome: 'process',
      replay: (events) => {
        events.messageWaiting('waiting-1', {
          text: `${CARRIED_TEXT}\n\n${MAIL_FROM_PLANNER}`,
          images: [],
        });
        void test.chat
          .sendForReview(ROW_ID, {
            text: MAIL_FROM_PLANNER,
            images: [],
            mail: [
              {
                id: 3,
                from: 'Planner',
                kind: 'note',
                subject: 'run the tests',
                copy: false,
                event: false,
              },
            ],
          })
          .then((turn) => settles.push(turn));
      },
    });

    restoreOne(
      test,
      hostedRecord({
        hostSessionId: 'host-b',
        sent: true,
        swap: { ...SAVED_SWAP, to: 'host-b', toProcessId: 'p2' },
      }),
      [hostedP1({ id: 'p2' })],
    );
    await flushRestart();

    expect(settles).toEqual([null]);
  });

  it.each<{
    given: string;
    hosted: HostedProcessInfo[] | null;
    endError: string | null;
    listed: HostedProcessInfo[];
    arrive(test: ReturnType<typeof setUp>): void;
    ended: string[];
  }>([
    {
      given: 'the host connects',
      hosted: null,
      endError: null,
      listed: [],
      arrive: (test) => test.sessionHost.connectAgain(),
      ended: [],
    },
    {
      given: 'the retry timer runs',
      hosted: null,
      endError: null,
      listed: [],
      arrive: (test) => test.retryTimers.runAfter(HOST_LIST_RETRY_MS),
      ended: [],
    },
    {
      given: 'a process that may still run ends at the next check',
      hosted: [UNRECORDED],
      endError: 'the link dropped',
      listed: [UNRECORDED],
      arrive: (test) => test.sessionHost.connectAgain(),
      ended: [UNRECORDED.id, UNRECORDED.id],
    },
  ])(
    'restore_SwapRecord_HostUnknown_Waits: $given',
    async ({ hosted, endError, listed, arrive, ended }) => {
      const test = setUp();
      test.harness.setHistory('host-a', []);
      test.failEndHosted(endError);
      const asked = textsAskedAtTheGate(test);
      restoreOne(
        test,
        hostedRecord({ sent: true, queued: [PENDING], swap: SAVED_SWAP }),
        hosted,
      );
      await flushRestart();
      await test.chat.send(ROW_ID, LATER);
      await flushRestart();
      const queuedInTheWait = test.chat
        .sessions()[0]
        .queued.map(({ text }) => text);
      const processesInTheWait = test.harness.processes.length;
      const savedInTheWait = test.saved.last()?.sessions[0].swap;

      test.failEndHosted(null);
      test.sessionHost.setList(listed);
      arrive(test);
      await flushRestart();

      expect(queuedInTheWait).toEqual([PENDING.text, LATER.text]);
      expect(processesInTheWait).toBe(0);
      expect(savedInTheWait).toEqual(SAVED_SWAP);
      expect(test.endedHosted).toEqual(ended);
      expect(asked).toEqual([IDLE_SEND.text]);
      expect(
        test.harness.processes.map((process) => ({
          sessionId: process.request.sessionId,
          resume: process.request.resume,
          texts: sentTexts(process),
        })),
      ).toEqual([
        {
          sessionId: 'host-a',
          resume: true,
          texts: [IDLE_SEND.text, PENDING.text, LATER.text],
        },
      ]);
      expect(test.saved.last()?.sessions[0].swap).toBeNull();
    },
  );

  it('restore_SwapRecord_OlderHost_Waits', async () => {
    const test = setUp();
    test.harness.setHistory('host-a', []);
    const older = [hostedP1({ current: false })];
    restoreOne(test, hostedRecord({ sent: true, swap: SAVED_SWAP }), older);
    await flushRestart();
    test.sessionHost.setList(older);
    test.sessionHost.connectAgain();
    await flushRestart();
    const noticesInTheWait = noticesOf(test).map(({ text }) => text);
    const processesInTheWait = test.harness.processes.length;
    const savedInTheWait = test.saved.last()?.sessions[0].swap;

    test.sessionHost.setList([]);
    test.sessionHost.connectAgain();
    await flushRestart();

    expect(noticesInTheWait).toEqual([OLDER_HOST_NOTICE]);
    expect(processesInTheWait).toBe(0);
    expect(savedInTheWait).toEqual(SAVED_SWAP);
    expect(test.endedHosted).toEqual([]);
    expect(noticesOf(test).map(({ text }) => text)).not.toContain(
      OLDER_HOST_NOTICE,
    );
    expect(startsOf(test).map(sentTexts)).toEqual([[IDLE_SEND.text]]);
  });

  it('restore_SwapRecord_HarnessMissing_Waits', async () => {
    const test = setUp();
    const gone = createFakeAgentHarness(
      { now: () => 1000 },
      createMemoryFiles(),
      FAKE_MICROTASK_TIMERS,
      { id: 'gone', label: 'Gone', profiles: PROFILES },
    );
    gone.setHistory('host-a', []);
    test.sessionHost.setList([UNRECORDED]);
    restoreOne(
      test,
      hostedRecord({ harness: 'gone', sent: true, swap: SAVED_SWAP }),
      [UNRECORDED],
    );
    test.sessionHost.connectAgain();
    await flushRestart();
    const endedInTheWait = [...test.endedHosted];
    const savedInTheWait = test.saved.last()?.sessions[0].swap;

    test.register(gone);
    await test.chat.harnessReturned('gone');
    await flushRestart();

    expect(endedInTheWait).toEqual([]);
    expect(savedInTheWait).toEqual(SAVED_SWAP);
    expect(test.endedHosted).toEqual([UNRECORDED.id]);
    expect(gone.processes.map(sentTexts)).toEqual([[IDLE_SEND.text]]);
    expect(test.harness.processes).toEqual([]);
  });

  it('restore_SwapRecord_StopInTheWait_DoesNothing', async () => {
    const test = setUp();
    test.harness.setHistory('host-a', []);
    restoreOne(test, hostedRecord({ sent: true, swap: SAVED_SWAP }), null);
    await flushRestart();

    test.chat.interrupt(ROW_ID);
    await flushRestart();
    const savedAfterStop = test.saved.last()?.sessions[0].swap;
    const endedAfterStop = [...test.endedHosted];
    test.sessionHost.setList([]);
    test.sessionHost.connectAgain();
    await flushRestart();

    expect(savedAfterStop).toEqual(SAVED_SWAP);
    expect(endedAfterStop).toEqual([]);
    expect(
      test.harness.processes.map((process) => ({
        sessionId: process.request.sessionId,
        texts: sentTexts(process),
      })),
    ).toEqual([{ sessionId: 'host-a', texts: [IDLE_SEND.text] }]);
  });

  it.each<{
    given: string;
    fields: Partial<SavedSession>;
    ended: string[];
  }>([
    {
      given: 'a swap with a new process',
      fields: {
        hostSessionId: 'host-b',
        swap: { ...SAVED_SWAP, to: 'host-b', toProcessId: 'p2' },
      },
      ended: ['p1', 'p2'],
    },
    {
      given: 'a note turn',
      fields: { noteTurn: { from: 2000 } },
      ended: ['p1'],
    },
  ])(
    'closed_RowWaitsToRecover_EndsItsProcesses: $given',
    async ({ fields, ended }) => {
      const test = setUp();
      restoreOne(test, hostedRecord({ sent: true, ...fields }), null);
      await flushRestart();

      test.chat.closed(ROW_ID, 'user');
      await flushRestart();

      expect(test.endedHosted).toEqual(ended);
      expect(test.saved.last()?.sessions).toEqual([]);
      expect(test.harness.processes).toEqual([]);
    },
  );

  function replayNotePrompt(events: AgentProcessEvents) {
    events.entry({
      ...userEntry('note-prompt', 'write the note', 'received'),
      at: 2000,
    });
  }

  it.each<{
    given: string;
    fields: Partial<SavedSession>;
    hosted: HostedProcessInfo[];
    replay(events: AgentProcessEvents): void;
    busyWhenTold: boolean[];
    starts: number;
  }>([
    {
      given: 'the old conversation kept',
      fields: { swap: { ...SAVED_SWAP, message: null } },
      hosted: [hostedP1()],
      replay: () => undefined,
      busyWhenTold: [false],
      starts: 0,
    },
    {
      given: 'the new process taken up',
      fields: {
        hostSessionId: 'host-b',
        swap: { ...SAVED_SWAP, to: 'host-b', toProcessId: 'p2' },
      },
      hosted: [hostedP1({ id: 'p2' })],
      replay: (events) =>
        events.entry(userEntry('first', `${CARRIED_TEXT}\n\nidle send`)),
      busyWhenTold: [false],
      starts: 0,
    },
    {
      given: 'the note turn ended in the log',
      fields: { noteTurn: { from: 2000 } },
      hosted: [hostedP1()],
      replay(events) {
        replayNotePrompt(events);
        events.agentEvent({ type: 'turnEnded', at: 2300 });
      },
      busyWhenTold: [false],
      starts: 0,
    },
    {
      given: 'the note turn stopped',
      fields: { noteTurn: { from: 2000 } },
      hosted: [hostedP1()],
      replay(events) {
        replayNotePrompt(events);
        events.activity('working');
      },
      busyWhenTold: [false],
      starts: 0,
    },
    {
      given: 'the note turn never written',
      fields: { noteTurn: { from: 2000 } },
      hosted: [hostedP1()],
      replay: () => undefined,
      busyWhenTold: [false],
      starts: 0,
    },
    {
      given: 'a new process started',
      fields: { swap: SAVED_SWAP },
      hosted: [],
      replay: () => undefined,
      busyWhenTold: [],
      starts: 1,
    },
  ])(
    'processAttached_Recovery_FiresOnceAtItsEnd: $given',
    async ({ fields, hosted, replay, busyWhenTold, starts }) => {
      const test = setUp({ clockNow: 6000 });
      test.harness.setHistory('host-a', []);
      test.harness.setHistory('host-b', []);
      for (const { id } of hosted) {
        test.harness.scriptAttach(id, { outcome: 'process', turns: 0, replay });
      }
      const busy: (boolean | undefined)[] = [];
      test.setOnEmit(({ event }) => {
        if (event === 'processAttached') {
          busy.push(test.chat.restartFacts(ROW_ID)?.busy.turn);
        }
      });

      restoreOne(test, hostedRecord({ sent: true, ...fields }), hosted);
      await flushRestart();
      for (const { events } of attachedOf(test)) {
        events.activity('idle');
      }
      await flushRestart();

      expect(busy).toEqual(busyWhenTold);
      expect(emittedOf(test, 'processStarted')).toHaveLength(starts);
    },
  );

  type Restored = ReturnType<typeof setUp>;

  function hangHistory(test: Restored) {
    test.harness.history = () => new Promise(() => {});
  }

  async function settledFlag(test: Restored) {
    const flag = { isSettled: false };
    void test.chat.settled(ROW_ID).then(() => {
      flag.isSettled = true;
    });
    await flushRestart();
    return flag;
  }

  it.each<{
    given: string;
    saved: SavedSession | null;
    hosted?: HostedProcessInfo[] | null;
    arrange?: (test: Restored) => void;
  }>([
    { given: 'no such row', saved: null },
    { given: 'at rest', saved: record('host-a', { sent: true }), hosted: [] },
    {
      given: 'attaching',
      saved: hostedRecord({ sent: true }),
      hosted: [hostedP1()],
      arrange: (test) => {
        test.harness.attach = () => new Promise(() => {});
      },
    },
    {
      given: 'in another app version',
      saved: hostedRecord({ sent: true }),
      hosted: [hostedP1({ current: false })],
    },
    {
      given: 'in another app version, its turn saved',
      saved: hostedRecord({ sent: true, busy: true }),
      hosted: [hostedP1({ current: false })],
    },
    {
      given: 'in another app version, its profile missing',
      saved: hostedRecord({ sent: true, profile: 'retired' }),
      hosted: [hostedP1({ current: false })],
    },
    {
      given: 'in another app version, its note turn to recover',
      saved: hostedRecord({ sent: true, noteTurn: { from: 2000 } }),
      hosted: [hostedP1({ current: false })],
    },
    {
      given: 'in another app version, found by the settle',
      saved: hostedRecord({ sent: true }),
      hosted: null,
      arrange: (test) =>
        test.sessionHost.setList([hostedP1({ current: false })]),
    },
  ])(
    'settled_ProcessKnown_ResolvesAtOnce: $given',
    async ({ saved, hosted = null, arrange }) => {
      const test = setUp();
      hangHistory(test);
      arrange?.(test);
      if (saved !== null) {
        restoreOne(test, saved, hosted);
      }

      expect((await settledFlag(test)).isSettled).toBe(true);
    },
  );

  const refusedList = (fields: Partial<SavedSession>) => ({
    saved: hostedRecord({ sent: true, ...fields }),
    hosted: null,
    arrange: (test: Restored) => test.sessionHost.failList('no host'),
  });
  const listAgain =
    (hosted: HostedProcessInfo[], replay?: (e: AgentProcessEvents) => void) =>
    (test: Restored) => {
      for (const { id } of hosted) {
        test.harness.scriptAttach(id, {
          outcome: 'process',
          turns: 0,
          replay: replay ?? (() => undefined),
        });
      }
      test.sessionHost.failList(null);
      test.sessionHost.setList(hosted);
      test.retryTimers.runAfter(HOST_LIST_RETRY_MS);
    };

  it.each<{
    given: string;
    saved: SavedSession;
    hosted: HostedProcessInfo[] | null;
    arrange?: (test: Restored) => void;
    clear: (test: Restored) => unknown;
  }>([
    {
      given: 'its harness left',
      saved: record('host-a', { sent: true }),
      hosted: [],
      arrange: (test) => test.leave(FAKE_HARNESS_ID),
      clear: (test) => {
        test.register(test.harness);
        void test.chat.harnessReturned(FAKE_HARNESS_ID);
      },
    },
    {
      given: 'its harness left while its process runs on',
      saved: hostedRecord({ sent: true }),
      hosted: null,
      arrange: (test) => test.leave(FAKE_HARNESS_ID),
      clear: (test) => {
        test.harness.scriptAttach('p1', {
          outcome: 'process',
          turns: 0,
          replay: () => undefined,
        });
        test.sessionHost.setList([hostedP1()]);
        test.register(test.harness);
        void test.chat.harnessReturned(FAKE_HARNESS_ID);
      },
    },
    {
      given: 'the list was refused, the attach then taking long',
      ...refusedList({}),
      clear: (test) => {
        test.harness.attach = () => new Promise(() => {});
        listAgain([hostedP1()])(test);
      },
    },
    {
      given: 'its profile is missing, its busy process in another app version',
      ...refusedList({ profile: 'gone', busy: true }),
      clear: listAgain([hostedP1({ current: false })]),
    },
    {
      given: 'its profile is missing',
      saved: record('host-a', { sent: true, profile: 'gone' }),
      hosted: [],
      clear: (test) => {
        test.setProfiles([
          ...PROFILES,
          { name: 'gone', configDir: '/Users/u/.claude-gone' },
        ]);
        test.chat.harnessRefreshed(FAKE_HARNESS_ID);
      },
    },
    {
      given: 'the list was refused, an idle process still running',
      ...refusedList({}),
      clear: listAgain([hostedP1()]),
    },
    {
      given: 'the list was refused, a busy process gone',
      ...refusedList({ busy: true }),
      clear: listAgain([]),
    },
    {
      given: 'the list was refused, the host connecting again',
      ...refusedList({}),
      clear: (test) => {
        test.sessionHost.failList(null);
        test.sessionHost.connectAgain();
      },
    },
    {
      given: 'its note turn stopped',
      ...refusedList({ noteTurn: { from: 2000 } }),
      clear: listAgain([hostedP1()], (events) => {
        replayNotePrompt(events);
        events.agentEvent({ type: 'turnEnded', at: 2300 });
      }),
    },
    {
      given: 'its note turn never written',
      ...refusedList({ noteTurn: { from: 2000 } }),
      clear: listAgain([hostedP1()]),
    },
    {
      given: 'its note turn gone',
      ...refusedList({ noteTurn: { from: 2000 } }),
      clear: listAgain([]),
    },
    {
      given: 'its swap set back',
      ...refusedList({ swap: { ...SAVED_SWAP, message: null } }),
      clear: listAgain([hostedP1()]),
    },
    {
      given: 'its swap finished',
      ...refusedList({
        hostSessionId: 'host-b',
        swap: { ...SAVED_SWAP, to: 'host-b', toProcessId: 'p2' },
      }),
      clear: listAgain([hostedP1({ id: 'p2' })], (events) =>
        events.entry(userEntry('first', `${CARRIED_TEXT}\n\nidle send`)),
      ),
    },
    {
      given: 'the row closed',
      saved: record('host-a', { sent: true, profile: 'gone' }),
      hosted: [],
      clear: (test) => test.chat.closed(ROW_ID, 'user'),
    },
    {
      given: 'chat stopped',
      saved: record('host-a', { sent: true, profile: 'gone' }),
      hosted: [],
      clear: (test) => test.chat.detachAll(),
    },
  ])(
    'settled_ProcessUnknown_ResolvesOnceItsCauseClears_WithNoHistoryRead: $given',
    async ({ saved, hosted, arrange, clear }) => {
      const test = setUp({ clockNow: 6000 });
      hangHistory(test);
      restoreOne(test, saved, hosted);
      await flushRestart();
      arrange?.(test);

      const flag = await settledFlag(test);
      expect(flag.isSettled).toBe(false);

      clear(test);
      await flushRestart();

      expect(flag.isSettled).toBe(true);
    },
  );

  it('settled_SeveralCallers_ListRefusedThenAttachRejects_AttachesOncePerRetry', async () => {
    const test = setUp();
    hangHistory(test);
    const { saved, hosted, arrange } = refusedList({});
    restoreOne(test, saved, hosted);
    await flushRestart();
    arrange(test);
    let attaches = 0;
    test.harness.attach = async () => {
      attaches += 1;
      await flushRestart();
      throw new Error('no');
    };
    const askAll = () =>
      Promise.all(Array.from({ length: 6 }, () => settledFlag(test)));
    const flags = await askAll();

    for (let retry = 1; retry < UNHELD_ATTACH_LIMIT; retry++) {
      expect(flags.every((flag) => !flag.isSettled)).toBe(true);
      test.sessionHost.failList(null);
      test.sessionHost.setList([hostedP1()]);
      test.retryTimers.runAfter(HOST_LIST_RETRY_MS);
      await flushRestart();
      await flushRestart();
      await flushRestart();

      expect(attaches).toBe(retry);
      expect(flags.every((flag) => flag.isSettled)).toBe(true);

      test.sessionHost.failList('no host');
      flags.splice(0, flags.length, ...(await askAll()));
    }
  });

  it('settled_RecoveryAttachKeepsRejecting_ResolvesOnceChatGivesUp', async () => {
    const test = setUp();
    test.sessionHost.setList([hostedP1()]);
    const rejectNext = () =>
      test.harness.scriptAttach('p1', { outcome: 'reject', message: 'no' });
    rejectNext();
    restoreOne(test, hostedRecord({ sent: true, noteTurn: { from: 2000 } }), [
      hostedP1(),
    ]);
    const flag = await settledFlag(test);

    for (let tries = 1; tries < UNHELD_ATTACH_LIMIT; tries++) {
      expect(flag.isSettled).toBe(false);
      rejectNext();
      test.sessionHost.connectAgain();
      await flushRestart();
    }

    expect(flag.isSettled).toBe(true);
  });

  it('restore_SwapRecord_ProfileMissing_Waits', async () => {
    const test = setUp();
    test.harness.setHistory('host-a', []);
    test.sessionHost.setList([UNRECORDED]);

    restoreOne(
      test,
      hostedRecord({ profile: 'retired', sent: true, swap: SAVED_SWAP }),
      [UNRECORDED],
    );
    test.sessionHost.connectAgain();
    await flushRestart();

    expect(noticesOf(test).map(({ text }) => text)).toEqual([
      expect.stringContaining('Profile retired is not declared'),
    ]);
    expect(test.harness.processes).toEqual([]);
    expect(test.endedHosted).toEqual([]);
    expect(test.saved.last()?.sessions[0].swap).toEqual(SAVED_SWAP);
  });

  function swapAtTheNextSend(test: Pick<ReturnType<typeof setUp>, 'chat'>) {
    const outcomes: SwapOutcome[] = [];
    test.chat.addSendGate(() => ({
      action: 'wait',
      run: async () => {
        outcomes.push(
          await test.chat.swapConversation(ROW_ID, {
            build: () =>
              Promise.resolve({
                text: CARRIED_TEXT,
                path: '/carried/one.md',
                approvals: [],
              }),
            reason: 'Restart',
            beforeTokens: () => 180_000,
            goOnText: 'go on',
          }),
        );
        return { action: 'taken' };
      },
    }));
    return outcomes;
  }

  it.each<{
    given: string;
    act(chat: ChatSessions, waitingId: string): unknown;
    answer: unknown;
  }>([
    {
      given: '/clear',
      act: (chat) => chat.clear(ROW_ID),
      answer: new Error(`session ${ROW_ID} is restarting`),
    },
    {
      given: '/restart',
      act: (chat) => chat.restart(ROW_ID),
      answer: new Error(`session ${ROW_ID} is restarting`),
    },
    {
      given: 'compact',
      act: (chat) => chat.compact(ROW_ID, 'tidy'),
      answer: false,
    },
    {
      given: 'sendIntoTurn',
      act: (chat) => chat.sendIntoTurn(ROW_ID, PENDING),
      answer: false,
    },
    {
      given: 'sendNow',
      act: (chat, waitingId) => chat.sendNow(ROW_ID, waitingId),
      answer: undefined,
    },
    {
      given: 'pullBack',
      act: (chat, waitingId) => chat.pullBack(ROW_ID, waitingId),
      answer: undefined,
    },
  ])('swap_Busy_EachCheckWaits: $given', async ({ act, answer }) => {
    const test = await startedAndSent();
    test.chat.restore(NOTHING_SAVED, []);
    const outcomes = swapAtTheNextSend(test);
    test.harness.holdEnd();
    await test.chat.send(ROW_ID, LATER);
    await flushRestart();
    const queuedBefore = test.chat.sessions()[0].queued;
    const [waiting] = queuedBefore;

    const answered = await Promise.resolve(act(test.chat, waiting.id)).catch(
      (error: unknown) => error,
    );
    await flushRestart();
    const queuedAfter = test.chat.sessions()[0].queued;
    const outcomesInTheSwap = [...outcomes];
    test.harness.releaseEnd();
    await flushRestart();

    expect(answered).toEqual(answer);
    expect(queuedAfter).toEqual(queuedBefore);
    expect(outcomesInTheSwap).toEqual([]);
    expect(outcomes).toEqual(['swapped']);
    expect(
      test.harness.processes.map(({ calls }) =>
        calls.map(({ method }) => method),
      ),
    ).toEqual([['send', 'end'], ['send']]);
    expect(sentTexts(test.harness.processes[1])).toEqual([
      `${CARRIED_TEXT}\n\n${LATER.text}`,
    ]);
    expect(test.sentReturned()).toEqual([]);
  });

  it('historyRead_RunningAtTheSwap_StaysInTheRow', async () => {
    const test = setUp();
    test.harness.scriptAttach('p1', {
      outcome: 'process',
      turns: 0,
      replay: () => undefined,
    });
    restoreOne(test, hostedRecord({ sent: true }), [hostedP1()]);
    await flush();
    const read = Promise.withResolvers<ChatEntry[]>();
    test.harness.history = () => read.promise;
    const loading = test.chat.loadHistory(ROW_ID);
    const outcomes = swapAtTheNextSend(test);
    await test.chat.send(ROW_ID, LATER);
    await flushRestart();
    const callsInTheRead = [...attachedOf(test)[0].calls];
    const startsInTheRead = startsOf(test).length;

    read.resolve([
      userEntry('history:u1', 'earlier message'),
      assistant('history:a1', 'earlier reply'),
    ]);
    await loading;
    await flushRestart();

    expect(callsInTheRead).toEqual([]);
    expect(startsInTheRead).toBe(0);
    expect(outcomes).toEqual(['swapped']);
    expect(
      test.chat
        .sessions()[0]
        .entries.slice(0, 4)
        .map((entry) =>
          entry.kind === 'user' || entry.kind === 'assistant'
            ? entry.text
            : entry.kind,
        ),
    ).toEqual(['earlier message', 'earlier reply', 'restart', LATER.text]);
  });
});

describe('createChatSessions carried chains', () => {
  type SetUp = ReturnType<typeof setUp>;

  const FIRST_SWAP = carriedSwap('host-a', 'host-b');
  const SECOND_SWAP = carriedSwap('host-b', 'host-c');
  const WHOLE = [
    'text a',
    'restart:host-b',
    'text b',
    'restart:host-c',
    'text c',
  ];
  const LAST_ENTRY: ChatEntry = {
    ...userEntry('c1', `${CARRIED_TEXT}\n\ntext c`),
    at: 5000,
  };
  const REQUEST = {
    projectDir: '/w/app',
    profile: 'work',
    title: 'a session',
  };

  function setHistories(test: SetUp) {
    test.harness.setHistory('host-a', [assistant('a1', 'text a')]);
    test.harness.setHistory('host-b', [assistant('b1', 'text b')]);
    test.harness.setHistory('host-c', [LAST_ENTRY]);
  }

  async function chained(options?: Parameters<typeof setUp>[0]) {
    const test = setUp(options);
    setHistories(test);
    await test.carried.swapDone(FIRST_SWAP);
    await test.carried.swapDone(SECOND_SWAP);
    return test;
  }

  const shownIn = (test: SetUp) =>
    test.chat
      .sessions()[0]
      .entries.map((entry) =>
        entry.kind === 'user' || entry.kind === 'assistant'
          ? entry.text
          : entry.id,
      );

  const readsOf = (test: SetUp) =>
    historyCallsOf(test).map(({ sessionId, before }) => [sessionId, before]);

  const pastIdsOf = (test: SetUp) =>
    test.opened.map(({ pastSessionIds }) => pastSessionIds);

  function replayLast(test: SetUp, processId: string) {
    test.harness.scriptAttach(processId, {
      outcome: 'process',
      turns: 0,
      replay: (events) => events.entry(LAST_ENTRY),
    });
  }

  it.each([
    { given: 'the end', hostSessionId: 'host-c' },
    { given: 'the oldest', hostSessionId: 'host-a' },
    { given: 'a middle one', hostSessionId: 'host-b' },
  ])(
    'resume_Chain_WholeHistoryAndPastIds: $given',
    async ({ hostSessionId }) => {
      const test = await chained();

      const opened = await test.chat.resume({ ...REQUEST, hostSessionId });
      await flush();
      const again = await test.chat.resume({ ...REQUEST, hostSessionId });

      expect(shownIn(test)).toEqual(WHOLE);
      expect(pastIdsOf(test)).toEqual([['host-a', 'host-b']]);
      expect(startsOf(test).map(({ request }) => request.sessionId)).toEqual([
        'host-c',
      ]);
      expect(test.harness.lastUsageCalls).toEqual(['host-c']);
      expect(again).toBe(opened);
    },
  );

  it('resume_ProcessRunning_TakesPastIds', async () => {
    const hosted = hostedP1({ id: 'host-c-1-900' });
    const test = await chained({
      sessionHost: { list: () => Promise.resolve([hosted]) },
    });
    replayLast(test, hosted.id);

    await test.chat.resume({ ...REQUEST, hostSessionId: 'host-a' });
    await test.chat.loadHistory(ROW_ID);

    expect(pastIdsOf(test)).toEqual([['host-a', 'host-b']]);
    expect(startsOf(test)).toEqual([]);
    expect(readsOf(test)).toEqual([
      ['host-a', null],
      ['host-b', null],
      ['host-c', hosted.startedAt],
    ]);
    expect(shownIn(test)).toEqual(WHOLE);
  });

  it('adopt_IdCarriedAway_AnswersTheRowThatWentOn', async () => {
    const test = await chained();
    restoreOne(test, record('host-c', { sent: true }), []);

    const rowId = await test.chat.adopt({
      hostSessionId: 'host-a',
      processId: 'host-a-1-900',
      rowId: 'row-run',
      projectDir: '/w/app',
      harness: FAKE_HARNESS_ID,
      profile: 'work',
      headless: true,
      unattended: true,
      instructions: [],
      owner: 'scheduling',
      controls: {},
      titles: NO_TITLES,
      role: null,
    });

    expect(rowId).toBe(ROW_ID);
    expect(test.opened).toHaveLength(1);
    expect(test.harness.processes).toEqual([]);
  });

  const TAKEN_SWAP: SwapRecord = {
    from: 'host-b',
    to: 'host-c',
    fromProcessId: 'p0',
    toProcessId: 'p1',
    message: IDLE_SEND,
    mailIds: [],
    pins: NO_PINS,
    path: '/carried/host-c.md',
    line: { beforeTokens: 180_000, reason: 'Restart', startedAt: 1000 },
  };

  it.each<{
    given: string;
    swaps: CarriedSwap[];
    swap: SwapRecord | null;
    hosted: HostedProcessInfo[];
  }>([
    {
      given: 'attached',
      swaps: [FIRST_SWAP, SECOND_SWAP],
      swap: null,
      hosted: [hostedP1()],
    },
    {
      given: 'resting',
      swaps: [FIRST_SWAP, SECOND_SWAP],
      swap: null,
      hosted: [],
    },
    {
      given: 'a swap recovery finished, its process running',
      swaps: [FIRST_SWAP],
      swap: TAKEN_SWAP,
      hosted: [hostedP1()],
    },
    {
      given: 'a swap recovery finished, its process gone',
      swaps: [FIRST_SWAP],
      swap: TAKEN_SWAP,
      hosted: [],
    },
  ])('restore_Chain_LinesOnce: $given', async ({ swaps, swap, hosted }) => {
    const test = setUp();
    setHistories(test);
    for (const each of swaps) {
      await test.carried.swapDone(each);
    }
    replayLast(test, 'p1');

    restoreOne(
      test,
      record('host-c', { sent: true, processId: 'p1', swap }),
      hosted,
    );
    await flushRestart();
    await test.chat.loadHistory(ROW_ID);

    expect(shownIn(test)).toEqual(WHOLE);
    expect(test.carried.chainOf('host-c').map(({ from }) => from)).toEqual([
      'host-a',
      'host-b',
    ]);
  });

  it.each([
    {
      given: 'both earlier ones',
      saved: 'host-c',
      expected: [
        'history:unread:host-a',
        'restart:host-b',
        'history:unread:host-b',
        'restart:host-c',
        'a reply',
      ],
    },
    {
      given: "an earlier one and the row's own",
      saved: 'host-b',
      expected: [
        'history:unread:host-a',
        'restart:host-b',
        'a reply',
        'restart:host-c',
        'history:unread',
      ],
    },
  ])(
    'history_MemberUnreadable_OneNoticeEach: $given',
    async ({ saved, expected }) => {
      const test = setUp();
      await test.carried.swapDone(FIRST_SWAP);
      await test.carried.swapDone(SECOND_SWAP);
      test.harness.setHistory(saved, [assistant('r1', 'a reply')]);

      await test.chat.resume({ ...REQUEST, hostSessionId: 'host-c' });

      expect(shownIn(test)).toEqual(expected);
    },
  );

  it('unheldStep_Chain_ReadAgainWhole', async () => {
    const test = await chained();
    const rejects = { outcome: 'reject', message: 'defs failed' } as const;
    test.harness.scriptAttach('p1', rejects);
    restoreOne(test, record('host-c', { sent: true, processId: 'p1' }), [
      hostedP1(),
    ]);
    await flush();
    test.sessionHost.setList([hostedP1()]);
    test.harness.scriptAttach('p1', rejects);
    await test.chat.loadHistory(ROW_ID);
    const shownUnheld = shownIn(test);
    replayLast(test, 'p1');

    await test.chat.send(ROW_ID, IDLE_SEND);
    await flushRestart();
    const shownHeld = shownIn(test).slice(0, WHOLE.length);
    test.leave(FAKE_HARNESS_ID);
    replayLast(test, 'p1');
    test.register(test.harness);
    await test.chat.harnessReturned(FAKE_HARNESS_ID);
    await flushRestart();

    expect(shownUnheld).toEqual(WHOLE);
    expect(shownHeld).toEqual(WHOLE);
    expect(shownIn(test)).toEqual(WHOLE);
  });

  const pastOf = (sessionId: string, modified: number) => ({
    sessionId,
    title: `title of ${sessionId}`,
    modified,
  });

  it.each<{
    given: string;
    swaps: CarriedSwap[];
    saved: ReturnType<typeof pastOf>[];
    expected: [string, string, number][];
  }>([
    {
      given: 'the oldest present',
      swaps: [FIRST_SWAP, SECOND_SWAP],
      saved: [pastOf('host-c', 30), pastOf('host-b', 20), pastOf('host-a', 10)],
      expected: [['host-c', 'title of host-a', 30]],
    },
    {
      given: 'the oldest gone',
      swaps: [FIRST_SWAP, SECOND_SWAP],
      saved: [pastOf('host-c', 30), pastOf('host-b', 20)],
      expected: [['host-c', 'title of host-b', 30]],
    },
    {
      given: 'an undone swap',
      swaps: [FIRST_SWAP],
      saved: [
        pastOf('host-unused', 30),
        pastOf('host-b', 20),
        pastOf('host-a', 10),
      ],
      expected: [
        ['host-unused', 'title of host-unused', 30],
        ['host-b', 'title of host-a', 20],
      ],
    },
  ])(
    'pastSessions_Chain_OneEntryUnderTheOldestTitle: $given',
    async ({ swaps, saved, expected }) => {
      const test = setUp();
      for (const swap of swaps) {
        await test.carried.swapDone(swap);
      }
      test.harness.listSessions = () => Promise.resolve(saved);

      const rows = await test.chat.pastSessions('/w/app', 'work');

      expect(
        rows.map(({ hostSessionId, title, modified }) => [
          hostSessionId,
          title,
          modified,
        ]),
      ).toEqual(expected);
    },
  );
});
