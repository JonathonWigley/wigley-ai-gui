import {
  RETRO_TRIGGERS,
  type RetroTrigger,
} from '../../../contracts/contributions';
import {
  isJsonObject,
  isStringArray,
  type JsonObject,
} from '../../../shared/json';
import { isUserClose, type SessionCloseReason } from '../../chat/contract';
import { editableTitle, type SessionTitles } from '../../sessions/contract';

// A worker's manager: its host session id and its row's title.
export interface ManagerRef {
  hostId: string;
  title: string;
}

// One retro to run: the host ids of the conversation it reads, the profile it ran under and the title its retro row
// takes, null for none. `rowId` is the row the host ran in, `until` (ISO 8601 UTC) the moment the range ends, `note`
// an asked retro's note and `manager` a closed worker's manager. `asked` marks an item an ask queued or merged into,
// kept when a later close or clear takes its trigger over. `batched` marks an item queued before a due batch launched:
// it runs in that batch, whose occurrence is already served. An item an earlier build queued has none of these, and
// its trigger reads as `close`.
export interface RetroItem {
  hostIds: string[];
  profile: string;
  title: string | null;
  rowId?: string;
  trigger?: RetroTrigger;
  until?: string;
  note?: string;
  manager?: ManagerRef;
  asked?: true;
  batched?: true;
}

// Every row is keyed by its host session id, which a restored row keeps. `running.items` are the items one retro row
// reads, and `running.hostSessionId` is null while its launch has not resolved. `served` (ISO 8601 UTC) is the
// scheduled retro occurrence the last batch served, null before the queue first found one.
export interface RetroQueue {
  queued: RetroItem[]; // oldest first
  running: { items: RetroItem[]; hostSessionId: string | null } | null;
  launched: string[]; // host ids of every open retro row
  served: string | null;
}

// What a retro strategy's command holds once, in place of the ended conversation's host ids.
export const SESSIONS_PLACEHOLDER = '{sessions}';

// What a retro strategy's command may hold once, after `{sessions}`, in place of the quoted path of the run's request
// file.
export const REQUEST_PLACEHOLDER = '{request}';

// The prefix of every installed retro strategy's command, and the triggers the picked one queues on, none without a
// pick.
export interface RetroPolicy {
  prefixes: readonly string[];
  on: readonly RetroTrigger[];
}

export interface QueueRemoval {
  hostId: string;
  until: string | null;
}

// The scheduled retro's batch: `due` once its batch time passed, `waits` before it, `held` with no task or a paused one.
export type BatchKind = 'due' | 'waits' | 'held';

export const EMPTY_QUEUE: RetroQueue = {
  queued: [],
  running: null,
  launched: [],
  served: null,
};

// `sessionId` is the app row id and `at` epoch ms. `managerCompacted` is a manager row's finished compaction, `asked`
// a row's `auto-retro.retroNow`, `workerClosed` a closing worker's manager, and `carried` a row's conversation carried
// on under a new host id, `isManager` whether managers lists the row. `started` carries the names of every
// registered harness's profiles at the part's start; `restoreMissed` drops a running retro whose row did not come
// back after a start, or whose restored row's history chat can never read. `launching`'s `batch` is the scheduled
// retro's batch state, and `served` marks the occurrence at `at` served.
export type QueueEvent =
  | {
      kind: 'closed';
      sessionId: string;
      hostSessionId: string;
      at: number;
      manager: ManagerRef | null;
      profile: string;
      titles: SessionTitles;
      sent: boolean;
      reason: SessionCloseReason;
    }
  | {
      kind: 'cleared';
      sessionId: string;
      oldHostSessionId: string;
      newHostSessionId: string;
      at: number;
      profile: string;
      titles: SessionTitles;
      sent: boolean;
    }
  | {
      kind: 'managerCompacted';
      sessionId: string;
      hostSessionId: string;
      at: number;
      profile: string;
      titles: SessionTitles;
    }
  | {
      kind: 'asked';
      sessionId: string;
      hostSessionId: string;
      at: number;
      note: string;
      profile: string;
      titles: SessionTitles;
    }
  | {
      kind: 'carried';
      sessionId: string;
      fromHostSessionId: string;
      toHostSessionId: string;
      at: number;
      profile: string;
      titles: SessionTitles;
      sent: boolean;
      isManager: boolean;
    }
  | { kind: 'workerClosed'; sessionId: string; manager: ManagerRef }
  | { kind: 'launching'; batch: BatchKind }
  | { kind: 'launched'; hostSessionId: string }
  | { kind: 'launchFailed' }
  | { kind: 'started'; profiles: readonly string[] }
  | { kind: 'restoreMissed' }
  | { kind: 'served'; at: number }
  | { kind: 'removed'; entries: readonly QueueRemoval[] };

// The queue after `event`: a new object, `queue` left as it was. A user close or a `/clear` whose conversation sent a
// message, a manager's compaction and an asked retro each queue a retro of that conversation when `policy.on` holds
// its trigger, unless the row is a retro row: one in `launched`, or one whose first message opens with one of
// `policy.prefixes`, which covers a retro row `launched` lost. A compaction or an ask for the host of a queued stretch
// (a `managerCompaction` or `asked` item) merges into it, and a close or clear of that host turns it into a close or
// clear item. A carried conversation queues the one it ended as a `/clear` does, or for a manager as a compaction
// does; a retro row's carry moves its host id in `launched` and `running`. `workerClosed` sets the manager of a queued
// close item of that row that has none. One retro runs at a time: `launching` with a `due` batch marks every queued item
// batched, and with a `due` or `waits` batch it runs the batched items of the first batched one's profile as one batch,
// asked items with their notes included. So a batch spanning profiles finishes after its occurrence is served, an item
// queued after the batch launched waits for the next one, and a `held` batch runs nothing. Only `closed`, `cleared`,
// `carried`, `managerCompacted` and `asked` read the policy.
export function nextQueue(
  queue: RetroQueue,
  event: QueueEvent,
  policy: RetroPolicy,
): RetroQueue {
  return nextQueueStep(queue, event, policy).queue;
}

// The item a queue step added: `queued` last as a new item, or `merged` into the queued stretch of its host, given as
// it reads after the merge.
export interface QueueAddition {
  kind: 'queued' | 'merged';
  item: RetroItem;
}

// The queue after an event, and the item it added: null when it added none.
export interface QueueStep {
  queue: RetroQueue;
  added: QueueAddition | null;
}

// `nextQueue`, with the item `event` queued or merged into.
export function nextQueueStep(
  queue: RetroQueue,
  event: QueueEvent,
  policy: RetroPolicy,
): QueueStep {
  switch (event.kind) {
    case 'closed':
      return afterClose(queue, event, policy);
    case 'cleared':
      return afterClear(queue, event, policy);
    case 'managerCompacted':
    case 'asked':
      return afterStretch(queue, event, policy);
    case 'carried':
      return afterCarried(queue, event, policy);
    case 'workerClosed':
      return addingNone(
        afterWorkerClosed(queue, event.sessionId, event.manager),
      );
    case 'launching':
      return addingNone(afterLaunching(queue, event.batch));
    case 'launched':
      return addingNone(afterLaunched(queue, event.hostSessionId));
    case 'launchFailed':
      return addingNone({ ...queue, running: null });
    case 'started':
      return addingNone(afterStart(queue, event.profiles));
    case 'restoreMissed':
      return addingNone(afterRestoreMissed(queue));
    case 'served':
      return addingNone({
        ...queue,
        served: new Date(event.at).toISOString(),
      });
    case 'removed':
      return addingNone(afterRemoved(queue, event.entries));
  }
}

export function namesItem(entry: QueueRemoval, item: RetroItem): boolean {
  return (
    item.hostIds.includes(entry.hostId) && (item.until ?? null) === entry.until
  );
}

function afterRemoved(
  queue: RetroQueue,
  entries: readonly QueueRemoval[],
): RetroQueue {
  return {
    ...queue,
    queued: queue.queued.filter(
      (item) => !entries.some((entry) => namesItem(entry, item)),
    ),
  };
}

function addingNone(queue: RetroQueue): QueueStep {
  return { queue, added: null };
}

// Why a stretch of `host` by `trigger` (a compaction or an ask) queues no retro under `policy`, null when it queues
// one: the policy's `on` lacks the trigger, or the host's row is a retro row.
export function stretchRefusal(
  queue: RetroQueue,
  policy: RetroPolicy,
  trigger: RetroTrigger,
  host: string,
  titles: SessionTitles,
): string | null {
  if (!policy.on.includes(trigger)) {
    return `the picked retro strategy does not queue ${trigger} retros`;
  }
  const isRetroSession =
    queue.launched.includes(host) ||
    opensWithRetroCommand(titles, policy.prefixes);
  return isRetroSession ? 'a retro session asks for no retro' : null;
}

function afterClose(
  queue: RetroQueue,
  closed: Extract<QueueEvent, { kind: 'closed' }>,
  policy: RetroPolicy,
): QueueStep {
  const host = closed.hostSessionId;
  if (queue.launched.includes(host)) {
    const isRunning = queue.running?.hostSessionId === host;
    return addingNone({
      ...queue,
      running: isRunning ? null : queue.running,
      launched: queue.launched.filter((id) => id !== host),
    });
  }
  const queuesRetro =
    policy.on.includes('close') &&
    isUserClose(closed.reason) &&
    closed.sent &&
    !opensWithRetroCommand(closed.titles, policy.prefixes);
  if (!queuesRetro) {
    return addingNone({ ...queue });
  }
  const item = rangeItem(
    host,
    closed.sessionId,
    'close',
    closed.at,
    closed.profile,
    closed.titles,
  );
  const manager = closed.manager === null ? {} : { manager: closed.manager };
  return withRetroQueued({ ...item, ...manager }, queue, (stretch) => ({
    ...stretch,
    trigger: 'close',
    until: item.until,
    ...manager,
  }));
}

function afterClear(
  queue: RetroQueue,
  cleared: Extract<QueueEvent, { kind: 'cleared' }>,
  policy: RetroPolicy,
): QueueStep {
  const oldHost = cleared.oldHostSessionId;
  const newHost = cleared.newHostSessionId;
  if (queue.launched.includes(oldHost)) {
    const { running } = queue;
    return addingNone({
      ...queue,
      running:
        running !== null && running.hostSessionId === oldHost
          ? { ...running, hostSessionId: newHost }
          : running,
      launched: queue.launched.map((id) => (id === oldHost ? newHost : id)),
    });
  }
  const queuesRetro =
    policy.on.includes('clear') &&
    cleared.sent &&
    !opensWithRetroCommand(cleared.titles, policy.prefixes);
  if (!queuesRetro) {
    return addingNone({ ...queue });
  }
  const item = rangeItem(
    oldHost,
    cleared.sessionId,
    'clear',
    cleared.at,
    cleared.profile,
    cleared.titles,
  );
  return withRetroQueued(item, queue, (stretch) => ({
    ...stretch,
    trigger: 'clear',
    until: item.until,
  }));
}

function afterCarried(
  queue: RetroQueue,
  carried: Extract<QueueEvent, { kind: 'carried' }>,
  policy: RetroPolicy,
): QueueStep {
  const { sessionId, at, profile, titles, sent } = carried;
  const from = carried.fromHostSessionId;
  const isManagerStretch = carried.isManager && !queue.launched.includes(from);
  if (isManagerStretch) {
    return afterStretch(
      queue,
      {
        kind: 'managerCompacted',
        sessionId,
        hostSessionId: from,
        at,
        profile,
        titles,
      },
      policy,
    );
  }
  return afterClear(
    queue,
    {
      kind: 'cleared',
      sessionId,
      oldHostSessionId: from,
      newHostSessionId: carried.toHostSessionId,
      at,
      profile,
      titles,
      sent,
    },
    policy,
  );
}

// A compaction or an ask needs no sent message: either proves the conversation ran.
function afterStretch(
  queue: RetroQueue,
  event: Extract<QueueEvent, { kind: 'managerCompacted' | 'asked' }>,
  policy: RetroPolicy,
): QueueStep {
  const host = event.hostSessionId;
  const trigger: RetroTrigger =
    event.kind === 'asked' ? 'asked' : 'managerCompaction';
  if (stretchRefusal(queue, policy, trigger, host, event.titles) !== null) {
    return addingNone({ ...queue });
  }
  const range = rangeItem(
    host,
    event.sessionId,
    trigger,
    event.at,
    event.profile,
    event.titles,
  );
  const item =
    event.kind === 'asked'
      ? { ...range, note: event.note, asked: true as const }
      : range;
  return withRetroQueued(item, queue, (stretch) =>
    mergedStretch(stretch, item),
  );
}

// `stretch` reaching on to `later`: the later `until`, both notes in arrival order, and `asked` when either side is.
function mergedStretch(stretch: RetroItem, later: RangeItem): RetroItem {
  const movesUntil =
    stretch.until === undefined ||
    Date.parse(later.until) > Date.parse(stretch.until);
  const notes = [stretch.note, later.note].filter(
    (note): note is string => note !== undefined,
  );
  const isAsked = stretch.trigger === 'asked' || later.trigger === 'asked';
  return {
    ...stretch,
    trigger: isAsked ? 'asked' : 'managerCompaction',
    until: movesUntil ? later.until : stretch.until,
    ...(notes.length > 0 ? { note: notes.join('; ') } : {}),
    ...(isAsked ? { asked: true as const } : {}),
  };
}

function afterWorkerClosed(
  queue: RetroQueue,
  rowId: string,
  manager: ManagerRef,
): RetroQueue {
  return {
    ...queue,
    queued: queue.queued.map((item) => {
      const joinsManager =
        item.rowId === rowId &&
        item.trigger === 'close' &&
        item.manager === undefined;
      return joinsManager ? { ...item, manager } : item;
    }),
  };
}

// Whether a row's first message opens with one of `prefixes`, as every retro row's opens with its strategy's, one
// `launched` lost included.
export function opensWithRetroCommand(
  titles: SessionTitles,
  prefixes: readonly string[],
): boolean {
  const { firstMessage } = titles;
  return (
    firstMessage !== null &&
    prefixes.some((prefix) => firstMessage.startsWith(prefix))
  );
}

// A retro command's text before `{sessions}`, untrimmed: what a retro row's first message opens with.
export function commandPrefix(command: string): string {
  return command.slice(0, command.indexOf(SESSIONS_PLACEHOLDER));
}

// A retro command with `{sessions}` replaced by `hostIds`, joined by spaces, and `{request}` by `requestPath` in
// double quotes: a retro row's first message. Throws for a command holding `{request}` with no path.
export function retroCommandText(
  command: string,
  hostIds: readonly string[],
  requestPath: string | null,
): string {
  const text = command.replace(SESSIONS_PLACEHOLDER, () => hostIds.join(' '));
  if (!command.includes(REQUEST_PLACEHOLDER)) {
    return text;
  }
  if (requestPath === null) {
    throw new Error(
      `retro command holds ${REQUEST_PLACEHOLDER} but no request file was written`,
    );
  }
  return text.replace(REQUEST_PLACEHOLDER, () => `"${requestPath}"`);
}

type RangeItem = RetroItem & {
  rowId: string;
  trigger: RetroTrigger;
  until: string;
};

// A retro of `host` in row `rowId` up to `at`, queued by `trigger`.
function rangeItem(
  host: string,
  rowId: string,
  trigger: RetroTrigger,
  at: number,
  profile: string,
  titles: SessionTitles,
): RangeItem {
  const title = editableTitle(titles);
  return {
    hostIds: [host],
    profile,
    title: title === '' ? null : title,
    rowId,
    trigger,
    until: new Date(at).toISOString(),
  };
}

function isStretch(item: RetroItem): boolean {
  return item.trigger === 'managerCompaction' || item.trigger === 'asked';
}

// `queue` with the queued stretch of `item`'s host replaced by `merge(stretch)`, or with `item` queued last when the
// host has none. A running item is never merged into.
function withRetroQueued(
  item: RetroItem,
  queue: RetroQueue,
  merge: (stretch: RetroItem) => RetroItem,
): QueueStep {
  const host = item.hostIds[0];
  const stretchIndex = queue.queued.findIndex(
    (each) => each.hostIds[0] === host && isStretch(each),
  );
  if (stretchIndex === -1) {
    return {
      queue: { ...queue, queued: [...queue.queued, item] },
      added: { kind: 'queued', item },
    };
  }
  const merged = merge(queue.queued[stretchIndex]);
  return {
    queue: {
      ...queue,
      queued: queue.queued.map((each, index) =>
        index === stretchIndex ? merged : each,
      ),
    },
    added: { kind: 'merged', item: merged },
  };
}

function afterLaunching(queue: RetroQueue, batch: BatchKind): RetroQueue {
  if (queue.running !== null || batch === 'held') {
    return { ...queue };
  }
  const queued =
    batch === 'due'
      ? queue.queued.map((item): RetroItem => ({ ...item, batched: true }))
      : queue.queued;
  const head = queued.find((item) => item.batched === true);
  if (head === undefined) {
    return { ...queue };
  }
  return withRunning(
    { ...queue, queued },
    (item) => item.batched === true && item.profile === head.profile,
  );
}

// `queue` running the queued items `runs` picks, oldest first; the rest stay queued in their order.
function withRunning(
  queue: RetroQueue,
  runs: (item: RetroItem) => boolean,
): RetroQueue {
  return {
    ...queue,
    running: { items: queue.queued.filter(runs), hostSessionId: null },
    queued: queue.queued.filter((item) => !runs(item)),
  };
}

function afterLaunched(queue: RetroQueue, hostSessionId: string): RetroQueue {
  if (queue.running === null) {
    throw new Error(`retro ${hostSessionId} launched with none running`);
  }
  return {
    ...queue,
    running: { ...queue.running, hostSessionId },
    launched: [...queue.launched, hostSessionId],
  };
}

// A launch a quit cut short puts its items back at the head of the queue, in order; a run whose profile is gone is
// dropped.
function afterStart(
  queue: RetroQueue,
  profiles: readonly string[],
): RetroQueue {
  const { running } = queue;
  if (running === null) {
    return { ...queue };
  }
  if (running.hostSessionId === null) {
    return {
      ...queue,
      running: null,
      queued: [...running.items, ...queue.queued],
    };
  }
  const isProfileGone = running.items.some(
    (item) => !profiles.includes(item.profile),
  );
  if (isProfileGone) {
    return withoutRun(queue, running.hostSessionId);
  }
  return { ...queue };
}

function afterRestoreMissed(queue: RetroQueue): RetroQueue {
  const host = queue.running?.hostSessionId ?? null;
  return host === null ? { ...queue } : withoutRun(queue, host);
}

function withoutRun(queue: RetroQueue, host: string): RetroQueue {
  return {
    ...queue,
    running: null,
    launched: queue.launched.filter((id) => id !== host),
  };
}

function isManagerRef(value: unknown): value is ManagerRef {
  return (
    isJsonObject(value) &&
    typeof value.hostId === 'string' &&
    typeof value.title === 'string'
  );
}

function isOptionalString(value: unknown): boolean {
  return value === undefined || typeof value === 'string';
}

// An item an earlier build wrote has none of the optional fields; each one present must hold its type.
function isRetroItem(value: unknown): value is RetroItem {
  return (
    isJsonObject(value) &&
    isStringArray(value.hostIds) &&
    typeof value.profile === 'string' &&
    (value.title === null || typeof value.title === 'string') &&
    isOptionalString(value.rowId) &&
    (value.trigger === undefined ||
      RETRO_TRIGGERS.includes(value.trigger as RetroTrigger)) &&
    isOptionalString(value.until) &&
    isOptionalString(value.note) &&
    (value.manager === undefined || isManagerRef(value.manager)) &&
    (value.asked === undefined || value.asked === true) &&
    (value.batched === undefined || value.batched === true)
  );
}

// The running entry `value` holds, undefined for none of its shapes. An earlier build's entry holds one `item` in
// place of `items`, and `items` wins when both are there.
function runningOf(value: unknown): RetroQueue['running'] | undefined {
  if (value === null) {
    return null;
  }
  if (!isJsonObject(value)) {
    return undefined;
  }
  const { hostSessionId } = value;
  const items: unknown = value.items === undefined ? [value.item] : value.items;
  const isRun =
    Array.isArray(items) &&
    items.length > 0 &&
    items.every(isRetroItem) &&
    (hostSessionId === null || typeof hostSessionId === 'string');
  return isRun ? { items, hostSessionId } : undefined;
}

// Whether `value` holds every queue field but `running`, which `runningOf` reads. An earlier build's queue has no
// `served`.
function hasQueueFieldsButRunning(value: unknown): value is JsonObject & {
  queued: RetroItem[];
  launched: string[];
  served?: string | null;
} {
  return (
    isJsonObject(value) &&
    Array.isArray(value.queued) &&
    value.queued.every(isRetroItem) &&
    isStringArray(value.launched) &&
    (value.served === undefined ||
      value.served === null ||
      typeof value.served === 'string')
  );
}

function isQueueRemoval(value: unknown): value is QueueRemoval {
  return (
    isJsonObject(value) &&
    typeof value.hostId === 'string' &&
    (value.until === null || typeof value.until === 'string')
  );
}

export function parseRemovals(text: string): QueueRemoval[] {
  const notRemovals = new Error(
    'entries: a JSON array of { "hostId": string, "until": string | null }, not empty',
  );
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw notRemovals;
  }
  const isRemovalList =
    Array.isArray(parsed) && parsed.length > 0 && parsed.every(isQueueRemoval);
  if (!isRemovalList) {
    throw notRemovals;
  }
  return parsed as QueueRemoval[];
}

// The queue `queue.json` holds, without the top-level keys it does not read; throws `queue.json is not a queue` for text that is
// not JSON or not that shape.
export function parseQueue(text: string): RetroQueue {
  const notAQueue = new Error('queue.json is not a queue');
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw notAQueue;
  }
  if (!hasQueueFieldsButRunning(parsed)) {
    throw notAQueue;
  }
  const running = runningOf(parsed.running);
  if (running === undefined) {
    throw notAQueue;
  }
  const { queued, launched, served = null } = parsed;
  return { queued, running, launched, served };
}
