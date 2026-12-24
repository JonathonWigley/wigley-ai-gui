import type {
  AgentStart,
  SessionControl,
  UserMessage,
} from '../../../contracts/agent';
import { type Files, readIfPresent } from '../../../contracts/files';
import type { PluginLog } from '../../../contracts/log';
import { isJsonObject } from '../../../shared/json';
import { type SessionTitles, TITLE_SOURCES } from '../../sessions/contract';
import {
  carriesMail,
  type OutgoingMessage,
  type PostedApproval,
} from '../contract';
import type { SwapRecord } from './conversation-swap';
import { UNRECORDED_HARNESS_ID } from './lookups';
import { isRowPins, NO_PINS, type RowPins } from './row-pins';

export const OPEN_SESSIONS_FILE = 'open-sessions.json';

export interface SavedSession {
  hostSessionId: string;
  projectDir: string;
  // The id of the harness the row ran on. A file written without it reads as
  // UNRECORDED_HARNESS_ID.
  harness: string;
  profile: string;
  // Whether a message was ever sent in the session.
  sent: boolean;
  // Whether a turn was running when the snapshot was taken.
  busy: boolean;
  // The row's titles when the snapshot was taken.
  titles: SessionTitles;
  // The id of the row's last process start, which the session host knows it
  // by; null when the row never started one.
  processId: string | null;
  // The row's queued messages not yet sent, oldest first, images included and
  // no message carrying `mail`: the mailbox owes that again at app start. The
  // message a swap carries is in `swap` instead. A message saved with `mail`
  // or an old `notice` is dropped on read.
  queued: OutgoingMessage[];
  // The messages returned to the box that the page had not placed, oldest
  // first, images included, read as `queued` is.
  returned: UserMessage[];
  // The `AgentStart.controls` the row's last process start passed; {} when
  // the row never started one.
  launchControls: Record<string, string>;
  // The `AgentStart.resume` the row's last process start passed; false when
  // the row never started one.
  launchResume: boolean;
  // Whether the row's last process start carried the headless note; the
  // row's `headless` when the row never started one.
  launchHeadless: boolean;
  // The controls the row held, as its process last reported them; [] when no
  // process reported any.
  controls: SessionControl[];
  // Control id → the value the user picked in this row that a report confirmed,
  // or typed as a command the agent took.
  confirmedPicks: Record<string, string>;
  // The entry ids of the messages the last process dropped that chat has
  // already returned to the page.
  returnedDrops: string[];
  // The row's active time at the snapshot, its open span included. A restored
  // row's clock starts paused at it; a file written without it reads as 0.
  activeMs: number;
  // The row's id when the snapshot was taken, which the restored row takes
  // back on a restart of chat or sessions and on a relaunch. The kept id keeps
  // chat's kept slot keys, the main-side readers keyed by row, and the
  // WIGLEY_SESSION_ROW of a detached process; it does not keep the pages'
  // places. Null in a file written without it.
  rowId: string | null;
  // The row was launched unattended: each permission prompt is denied at once.
  // A file written without it reads as false.
  unattended: boolean;
  // The `AgentStart.permissions` each of the row's process starts passes. A
  // file written without it reads as 'default'.
  permissions: AgentStart['permissions'];
  // The launch gave the row its title, so its starts carry no registration
  // marked `omittedWhenTitled`. A file written without it reads as false.
  isTitledAtLaunch: boolean;
  // The role folder's name the row runs as; null for a row with none, and in a
  // file written without it.
  role: string | null;
  // The row is headless, as the user or its launching session set it. A file
  // written without it reads as false.
  headless: boolean;
  // The texts the row carries to its harness after the global ones. A file
  // written without it reads as [].
  instructions: string[];
  // The messages the user sent from the row's composer by their own key or
  // click, oldest first, at most USER_TYPED_LIMIT. A file written without it
  // reads as []. A recall hook outside the app reads it from this file to tell
  // the user's own words from messages the app or another agent sent, so the
  // field and its name must stay.
  typed: string[];
  // The plugin the row belongs to; null for a row with none, and in a file
  // written without it.
  owner: string | null;
  // When the row's block last ended with no turn, epoch ms: a replayed refusal
  // from before it blocks nothing. Null for never, and in a file written
  // without it.
  unblockedAt: number | null;
  // The pinned blocks the row's conversation holds, the ones its last process
  // start passed, and whether its next turn compares them (`row-pins.ts`). A
  // file written without it reads as NO_PINS, so the first resume carries
  // every current block.
  pins: RowPins;
  pastHostSessionIds: string[];
  approvals: PostedApproval[];
  noteTurn: { from: number } | null;
  swap: SwapRecord | null;
}

// The titles of a session that has none.
export const NO_TITLES: SessionTitles = {
  user: null,
  agent: null,
  firstMessage: null,
};

// A saved session as the file holds it: a file written before a field was
// saved has none.
type LaterSavedField =
  | 'harness'
  | 'titles'
  | 'processId'
  | 'queued'
  | 'returned'
  | 'launchControls'
  | 'launchResume'
  | 'launchHeadless'
  | 'controls'
  | 'confirmedPicks'
  | 'returnedDrops'
  | 'activeMs'
  | 'rowId'
  | 'unattended'
  | 'permissions'
  | 'isTitledAtLaunch'
  | 'role'
  | 'headless'
  | 'instructions'
  | 'typed'
  | 'owner'
  | 'unblockedAt'
  | 'pins'
  | 'pastHostSessionIds'
  | 'approvals'
  | 'noteTurn'
  | 'swap';

type StoredSession = Omit<SavedSession, LaterSavedField> &
  Partial<Pick<SavedSession, LaterSavedField>>;

export interface SavedSessions {
  // In row order.
  sessions: SavedSession[];
  selectedHostSessionId: string | null;
}

export interface OpenSessions {
  // An empty snapshot when the file is missing; rejects, naming the file,
  // when it holds anything but a saved-sessions snapshot.
  load(): Promise<SavedSessions>;
  // Writes run one after another. Rejects, writing nothing, while the last
  // `load` rejected.
  save(snapshot: SavedSessions): Promise<void>;
}

function isSessionTitles(value: unknown): value is SessionTitles {
  return (
    isJsonObject(value) &&
    TITLE_SOURCES.every(
      (source) => value[source] === null || typeof value[source] === 'string',
    )
  );
}

function isSavedImage(value: unknown): boolean {
  return (
    isJsonObject(value) &&
    typeof value.mediaType === 'string' &&
    typeof value.data === 'string'
  );
}

function isSavedMessage(value: unknown): boolean {
  return (
    isJsonObject(value) &&
    typeof value.text === 'string' &&
    Array.isArray(value.images) &&
    value.images.every(isSavedImage)
  );
}

// A message an older build saved with a `notice`, which nothing delivers
// again.
function isOldNotice(stored: UserMessage): boolean {
  return 'notice' in stored;
}

// A message the mailbox delivered: one carrying mail, or an older build's
// notice.
function isMailMessage(stored: UserMessage): boolean {
  return carriesMail(stored) || isOldNotice(stored);
}

function isPostedApproval(value: unknown): value is PostedApproval {
  return (
    isJsonObject(value) &&
    (value.roundId === null || typeof value.roundId === 'string') &&
    typeof value.action === 'string' &&
    typeof value.text === 'string'
  );
}

function isPostedApprovals(value: unknown): value is PostedApproval[] {
  return Array.isArray(value) && value.every(isPostedApproval);
}

function isNoteTurnMark(value: unknown): value is SavedSession['noteTurn'] {
  return (
    value === null || (isJsonObject(value) && typeof value.from === 'number')
  );
}

function isSwapMessage(value: unknown): boolean {
  return (
    isJsonObject(value) &&
    isSavedMessage(value) &&
    (value.approvals === undefined || isPostedApprovals(value.approvals))
  );
}

function isSwapLine(value: unknown): value is SwapRecord['line'] {
  return (
    isJsonObject(value) &&
    (value.beforeTokens === null || typeof value.beforeTokens === 'number') &&
    typeof value.reason === 'string' &&
    typeof value.startedAt === 'number'
  );
}

function isSwapRecord(value: unknown): value is SwapRecord {
  return (
    isJsonObject(value) &&
    typeof value.from === 'string' &&
    (value.to === null || typeof value.to === 'string') &&
    typeof value.fromProcessId === 'string' &&
    (value.toProcessId === null || typeof value.toProcessId === 'string') &&
    (value.message === null || isSwapMessage(value.message)) &&
    Array.isArray(value.mailIds) &&
    value.mailIds.every((id) => typeof id === 'number') &&
    isRowPins(value.pins) &&
    isOptionalStringRecord(value.controls) &&
    typeof value.path === 'string' &&
    isSwapLine(value.line)
  );
}

function isSwapRecordOrNull(value: unknown): value is SwapRecord | null {
  return value === null || isSwapRecord(value);
}

function logDroppedField(
  name: string,
  hostSessionId: string,
  log: PluginLog,
): void {
  log(`saved ${name} of ${hostSessionId} not read, so it is left out`);
}

export function savedFieldOf<Name extends LaterSavedField>(
  stored: StoredSession,
  name: Name,
  isValid: (value: unknown) => value is SavedSession[Name],
  fallback: SavedSession[Name],
  log: PluginLog,
): SavedSession[Name] {
  const value: unknown = stored[name];
  if (value === undefined) {
    return fallback;
  }
  if (isValid(value)) {
    return value;
  }
  logDroppedField(name, stored.hostSessionId, log);
  return fallback;
}

// A saved message as chat holds it, `byUser` only when true.
function savedMessageOf(
  stored: OutgoingMessage,
  hostSessionId: string,
  log: PluginLog,
): OutgoingMessage {
  const { text, images, byUser } = stored;
  const approvals: unknown = stored.approvals;
  const hasApprovals = isPostedApprovals(approvals);
  if (approvals !== undefined && !hasApprovals) {
    logDroppedField('message approvals', hostSessionId, log);
  }
  return {
    text,
    images,
    ...(byUser === true ? { byUser } : {}),
    ...(hasApprovals ? { approvals } : {}),
  };
}

// The saved messages that are not mail, each as chat holds it.
function savedMessagesOf(
  stored: readonly OutgoingMessage[] | undefined,
  hostSessionId: string,
  log: PluginLog,
): OutgoingMessage[] {
  return (stored ?? [])
    .filter((message) => !isMailMessage(message))
    .map((message) => savedMessageOf(message, hostSessionId, log));
}

// How many saved messages of `sessions` match `matches`.
function savedCountOf(
  sessions: readonly StoredSession[],
  matches: (stored: UserMessage) => boolean,
): number {
  return sessions
    .flatMap(({ queued, returned }) => [...(queued ?? []), ...(returned ?? [])])
    .filter(matches).length;
}

function isOptionalId(value: unknown): boolean {
  return value === undefined || value === null || typeof value === 'string';
}

function isOptionalMessages(value: unknown): boolean {
  return (
    value === undefined || (Array.isArray(value) && value.every(isSavedMessage))
  );
}

function isOptionalStringRecord(value: unknown): boolean {
  return (
    value === undefined ||
    (isJsonObject(value) &&
      Object.values(value).every((held) => typeof held === 'string'))
  );
}

function isSavedChoice(value: unknown): boolean {
  return (
    isJsonObject(value) &&
    typeof value.value === 'string' &&
    typeof value.label === 'string'
  );
}

function isSavedControl(value: unknown): boolean {
  return (
    isJsonObject(value) &&
    typeof value.id === 'string' &&
    typeof value.label === 'string' &&
    Array.isArray(value.choices) &&
    value.choices.every(isSavedChoice) &&
    (value.value === null || typeof value.value === 'string')
  );
}

function isOptionalControlList(value: unknown): boolean {
  return (
    value === undefined || (Array.isArray(value) && value.every(isSavedControl))
  );
}

function isStrings(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((held) => typeof held === 'string')
  );
}

function isOptionalStrings(value: unknown): boolean {
  return value === undefined || isStrings(value);
}

function isOptionalActiveMs(value: unknown): boolean {
  return (
    value === undefined ||
    (typeof value === 'number' && Number.isFinite(value) && value >= 0)
  );
}

function isStoredSession(value: unknown): value is StoredSession {
  return (
    isJsonObject(value) &&
    typeof value.hostSessionId === 'string' &&
    typeof value.projectDir === 'string' &&
    (value.harness === undefined || typeof value.harness === 'string') &&
    typeof value.profile === 'string' &&
    typeof value.sent === 'boolean' &&
    typeof value.busy === 'boolean' &&
    (value.titles === undefined || isSessionTitles(value.titles)) &&
    isOptionalId(value.processId) &&
    isOptionalMessages(value.queued) &&
    isOptionalMessages(value.returned) &&
    isOptionalStringRecord(value.launchControls) &&
    (value.launchResume === undefined ||
      typeof value.launchResume === 'boolean') &&
    (value.launchHeadless === undefined ||
      typeof value.launchHeadless === 'boolean') &&
    isOptionalControlList(value.controls) &&
    isOptionalStringRecord(value.confirmedPicks) &&
    isOptionalStrings(value.returnedDrops) &&
    isOptionalActiveMs(value.activeMs) &&
    isOptionalId(value.rowId) &&
    (value.unattended === undefined || typeof value.unattended === 'boolean') &&
    (value.permissions === undefined ||
      value.permissions === 'default' ||
      value.permissions === 'auto') &&
    (value.isTitledAtLaunch === undefined ||
      typeof value.isTitledAtLaunch === 'boolean') &&
    isOptionalId(value.role) &&
    (value.headless === undefined || typeof value.headless === 'boolean') &&
    isOptionalStrings(value.instructions) &&
    isOptionalStrings(value.typed) &&
    isOptionalId(value.owner) &&
    (value.unblockedAt === undefined ||
      value.unblockedAt === null ||
      typeof value.unblockedAt === 'number') &&
    (value.pins === undefined || isRowPins(value.pins))
  );
}

// The snapshot `text` holds, every saved message carrying mail dropped and
// counted in the log.
function parseSavedSessions(text: string, log: PluginLog): SavedSessions {
  const unreadable = new Error(
    `${OPEN_SESSIONS_FILE} is not a saved-sessions snapshot`,
  );
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw unreadable;
  }
  if (!isJsonObject(parsed)) {
    throw unreadable;
  }
  const { sessions, selectedHostSessionId } = parsed;
  const hasSessions =
    Array.isArray(sessions) && sessions.every(isStoredSession);
  const hasSelected =
    selectedHostSessionId === null || typeof selectedHostSessionId === 'string';
  if (!hasSessions || !hasSelected) {
    throw unreadable;
  }
  const storedSessions = sessions as StoredSession[];
  const mailCount = savedCountOf(storedSessions, carriesMail);
  if (mailCount > 0) {
    log(`${mailCount} saved mail message(s) dropped: the mailbox owes them`);
  }
  const noticeCount = savedCountOf(storedSessions, isOldNotice);
  if (noticeCount > 0) {
    log(
      `${noticeCount} saved notice message(s) of an older build dropped: nothing delivers them again`,
    );
  }
  return {
    sessions: storedSessions.map((stored) => ({
      hostSessionId: stored.hostSessionId,
      projectDir: stored.projectDir,
      harness: stored.harness ?? UNRECORDED_HARNESS_ID,
      profile: stored.profile,
      sent: stored.sent,
      busy: stored.busy,
      titles: stored.titles ?? NO_TITLES,
      processId: stored.processId ?? null,
      queued: savedMessagesOf(stored.queued, stored.hostSessionId, log),
      returned: savedMessagesOf(stored.returned, stored.hostSessionId, log),
      launchControls: stored.launchControls ?? {},
      launchResume: stored.launchResume ?? false,
      launchHeadless: stored.launchHeadless ?? stored.headless ?? false,
      controls: stored.controls ?? [],
      confirmedPicks: stored.confirmedPicks ?? {},
      returnedDrops: stored.returnedDrops ?? [],
      activeMs: stored.activeMs ?? 0,
      rowId: stored.rowId ?? null,
      unattended: stored.unattended ?? false,
      permissions: stored.permissions ?? 'default',
      isTitledAtLaunch: stored.isTitledAtLaunch ?? false,
      role: stored.role ?? null,
      headless: stored.headless ?? false,
      instructions: stored.instructions ?? [],
      typed: stored.typed ?? [],
      owner: stored.owner ?? null,
      unblockedAt: stored.unblockedAt ?? null,
      pins: stored.pins ?? NO_PINS,
      pastHostSessionIds: savedFieldOf(
        stored,
        'pastHostSessionIds',
        isStrings,
        [],
        log,
      ),
      approvals: savedFieldOf(stored, 'approvals', isPostedApprovals, [], log),
      noteTurn: savedFieldOf(stored, 'noteTurn', isNoteTurnMark, null, log),
      swap: savedFieldOf(stored, 'swap', isSwapRecordOrNull, null, log),
    })),
    selectedHostSessionId,
  };
}

// The sessions chat has open, in `open-sessions.json` in chat's data folder.
// Chat holds the state and hands over whole snapshots. A file that cannot be
// read is never overwritten: it is the user's state.
export function createOpenSessions(data: Files, log: PluginLog): OpenSessions {
  let lastWrite: Promise<void> = Promise.resolve();
  let isUnreadable = false;

  async function load(): Promise<SavedSessions> {
    try {
      const text = await readIfPresent(data, OPEN_SESSIONS_FILE);
      const snapshot =
        text === null
          ? { sessions: [], selectedHostSessionId: null }
          : parseSavedSessions(text, log);
      isUnreadable = false;
      return snapshot;
    } catch (error) {
      isUnreadable = true;
      throw error;
    }
  }

  async function write(snapshot: SavedSessions): Promise<void> {
    if (isUnreadable) {
      throw new Error(
        `${OPEN_SESSIONS_FILE} is unreadable, so it is left as it is`,
      );
    }
    await data.write(OPEN_SESSIONS_FILE, JSON.stringify(snapshot, null, 2));
  }

  return {
    load,
    save(snapshot) {
      const written = lastWrite.then(() => write(snapshot));
      lastWrite = written.catch(() => undefined);
      return written;
    },
  };
}
