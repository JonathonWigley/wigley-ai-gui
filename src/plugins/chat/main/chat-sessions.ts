import path from 'node:path';
import type { ActiveTime } from '../../../contracts/active-time';
import {
  type AgentEvent,
  type AgentHarness,
  type AgentProcess,
  type AgentProcessEvents,
  type AgentStart,
  CONTROL_ROLES,
  type ChatEntry,
  type HarnessProfile,
  type InterruptOptions,
  MAIN_AGENT_ID,
  type PermissionDecision,
  type ProcessActivity,
  type SessionControl,
  type TaskProcesses,
  type UsageAgentEvent,
  type TurnBlock,
  type UserDelivery,
  type UserMessage,
} from '../../../contracts/agent';
import type { Clock, RandomUuid, Timers } from '../../../contracts/ambient';
import type { Disposable } from '../../../contracts/disposable';
import type { Files } from '../../../contracts/files';
import type { Git } from '../../../contracts/git';
import type { PluginLog } from '../../../contracts/log';
import type { Paths } from '../../../contracts/paths';
import type { MainChannel, PluginEvents } from '../../../contracts/plugin';
import type {
  HostedProcessInfo,
  SessionHost,
} from '../../../contracts/session-host';
import type { ProcessSample } from '../../../contracts/system-stats';
import {
  activeMsAt,
  NO_ACTIVE_TIME,
  startActiveTime,
  stopActiveTime,
} from '../../../shared/active-time';
import { appNoteBlock } from '../../../shared/app-note';
import { bashCommandOf } from '../../../shared/bash-command';
import { callEach } from '../../../shared/call-each';
import {
  withoutCarriedEntry,
  withoutCarriedText,
} from '../../../shared/carried-text';
import { errorText } from '../../../shared/error-text';
import { isSameJson } from '../../../shared/json';
import { createListeners } from '../../../shared/listeners';
import { MAIL_END_LINE } from '../../../shared/mail-envelope';
import { withoutMark } from '../../../shared/message-parts';
import { titleText } from '../../../shared/title-text';
import { refusalOf } from '../image-rules';
import {
  endsWithReply,
  mailIdsIn,
  mailTakenIn,
  mailTurnReplies,
  mailTurnReply,
  readMail,
  mainAgentWorked,
  tookInMailOnly,
} from '../mail-turns';
import { isWorkRunning } from '../session-work';
import {
  type AgentSession,
  type OpenOptions,
  type OwnedSession,
  type SessionsMainExports,
  type SessionTitles,
  TITLE_SOURCES,
} from '../../sessions/contract';
import {
  type AdoptRequest,
  carriesMail,
  type ChatChannel,
  type ChatMainEvents,
  type ChatOnlyHandle,
  type ChatProject,
  type ChatSessionState,
  HEADLESS_NOTE,
  type HistoryLoad,
  isOwnRestartTrigger,
  type LaunchRequest,
  type NoteOutcome,
  type OutgoingMessage,
  type PastSessionRow,
  type PermissionAnswer,
  type PinnedBlock,
  type PoolProvider,
  type PostedApproval,
  type PreparedLaunch,
  type ProcessEndReason,
  type ProjectPastSessionRow,
  type QueuedMessage,
  type RestartFacts,
  type RestartGate,
  type ResumeRequest,
  type ReturnedMessage,
  type ResumeSection,
  type ResumeSectionRow,
  type ResumeSectionRows,
  type SendGate,
  type SendGateVerdict,
  type SendPrefix,
  type SessionCloseReason,
  type SessionCompaction,
  type SessionOrigin,
  type StartRequest,
  type SwapOutcome,
  type WaitOutcome,
  type WaitVerdict,
} from '../contract';
import type { ArchivedSessions } from './archived-sessions';
import type {
  CarriedConversations,
  CarriedSwap,
} from './carried-conversations';
import {
  chainHistory,
  isInSpan,
  restartEntryIdOf,
  restartEntryOf,
  withHistoryAhead,
} from './chain-history';
import type { ChatSlots, SessionSlots } from './chat-slots';
import {
  carriedSwapOf,
  type FirstMessage,
  isFirstMessage,
  isFirstMessageText,
  openSwapCall,
  recoveryOf,
  type SwapCall,
  swapLeadOf,
  SWAP_START_LIMIT_MS,
  type SwapRecord,
  type SwapRequest,
  type SwapStage,
  SWAP_TERM_AFTER_MS,
  withEntryBefore,
} from './conversation-swap';
import {
  type ChatHarnesses,
  requireHarness,
  requireHarnessOfProfile,
  requireProfile,
} from './lookups';
import { createNoteTurn, type NoteTurn, type NoteTurnEnd } from './note-turn';
import {
  NO_TITLES,
  type OpenSessions,
  type SavedSession,
  type SavedSessions,
} from './open-sessions';
import type { RecentFolders } from './recent-folders';
import {
  NO_PINS,
  pinnedTexts,
  pinsAtCompaction,
  pinsAtStart,
  pinsChangedNote,
  pinsTaken,
  pinsUnchanged,
  type RowPins,
} from './row-pins';
import type { ResolvedRole, RoleCatalog } from './roles';
import { openSendWait, type SendWait } from './send-wait';
import type { ToolCallers } from './tool-callers';
import {
  blockNoticeText,
  createBlockResets,
  createLoginRetries,
  isResetOver,
} from './turn-blocks';
import {
  type ResolvedFolder,
  rootSpellings,
  runsGitWorktree,
  worktreeNameOf,
  worktreesInCommand,
} from './worktree-name';
import { createAttachQueue } from './attach-queue';

export interface ChatSessionsDeps {
  // Read at each start, resume and row lookup: a row runs on the harness
  // registered under its `harness` id, and its profile is one the registry
  // publishes for that harness.
  harnesses: ChatHarnesses;
  // The label `core.agentHarnesses` last held for a harness id, else the id;
  // read at each notice and refusal that names a harness.
  harnessLabelOf(harnessId: string): string;
  sessions: Pick<
    SessionsMainExports,
    'open' | 'mark' | 'activate' | 'setTitle' | 'titles' | 'label'
  >;
  selectedSessionId(): string | null;
  // Read at each start and past-session read naming a project.
  projects(): readonly ChatProject[];
  // The newest registered pool provider, null with none; read at each pool
  // start and past-session read.
  poolProvider(): PoolProvider | null;
  // Expand a folder project's `~`.
  homeDir: string;
  paths: Pick<Paths, 'expandTilde' | 'join' | 'parent' | 'segmentsBelow'>;
  recent: RecentFolders;
  archived: ArchivedSessions;
  saved: OpenSessions;
  carried: CarriedConversations;
  slots: ChatSlots;
  send: MainChannel<ChatChannel>['send'];
  emit: PluginEvents<ChatMainEvents>['emit'];
  window: { isFocused(): boolean };
  // Reads each row's repo, branch and linked worktrees at its open and after
  // each turn, and the worktrees again after a Bash call runs `git worktree`.
  git: Pick<Git, 'topLevel' | 'currentBranch' | 'worktrees'>;
  // Resolves the row's folder and every folder above it at each worktree
  // read, so a root git lists resolved also matches under the folder's own
  // spelling.
  files: Pick<Files, 'realPath'>;
  // Told the agent of each `toolStarted`, before chat emits it.
  toolCallers: Pick<ToolCallers, 'noteToolStarted'>;
  log: PluginLog;
  // Stamps the `at` of the notices chat makes itself, and times each
  // session's active time.
  clock: Clock;
  // Times the retry of a history read the host's list refused, and the checks
  // on unheld rows whose saved turn has no end yet.
  timers: Timers;
  // Mints a prepared launch's host session and row ids: the run starts
  // later, without the app, so no harness reports an id first.
  randomUuid: RandomUuid;
  // Lists the host's processes before a resume, and before a send or history
  // read on an unheld row. Each `onConnected` sends every waiting
  // `loadHistoryWhenReadable` call round again, since a list refused before
  // it may answer now; a refusal also retries after `HOST_LIST_RETRY_MS`,
  // since a reply that timed out on a link that stays up brings no connect.
  // Also listed on a timer and on each `onConnected` while an unheld row's
  // saved turn has no end yet or a row waits to recover a swap or note turn.
  sessionHost: Pick<SessionHost, 'list' | 'onConnected'>;
  endHosted(processId: string): Promise<void>;
  // Refreshed here before each process start: `start`, `launch`, `clear`, a
  // send that starts a resting row, `resume`, `adopt` and `prepareLaunch`.
  // Resolved at each process start, attach and prepared launch.
  roles: Pick<RoleCatalog, 'refresh' | 'resolve' | 'defaultRole' | 'folder'>;
}

// The row each `addRowInstructions` reader is asked about; `start` is false
// for a changed-pins read, which no process start follows. `cards` is the
// launch's named cards until the row has opened, then [].
export interface InstructionsRow {
  rowId: string;
  startedBy: string | null;
  cards: readonly string[];
  start: boolean;
}

// A reader's text for a row: one block, separate blocks (an `UnreadPins` for those it could not read), null for none, or
// undefined while what it pins is not read yet.
export type RowInstructions =
  | string
  | readonly PinnedBlock[]
  | null
  | undefined;

export type RowInstructionsReader = (row: InstructionsRow) => RowInstructions;

// What a restart compaction gate reads about a restarted row.
export type RestartCompactGate = (row: {
  rowId: string;
  hostSessionId: string;
}) => boolean;

export type SendPrefixReader = (row: { rowId: string }) => SendPrefix | null;

export type ChatOnlyReader = (row: { rowId: string }) => boolean;

export interface NoteRequest {
  prompt: string;
  save: (text: string) => Promise<boolean>;
  onFailed?: (why: string) => void;
}

export interface ChatSessions {
  sessions(): ChatSessionState[];
  // The held session's current host id, which a `clear` replaces once the
  // fresh process reports its id; null for a row chat does not hold, and for a
  // held row whose harness has not reported an id yet.
  hostSessionIdOf(sessionId: string): string | null;
  restartFacts(sessionId: string): RestartFacts | null;
  writeNote(sessionId: string, note: NoteRequest): Promise<NoteOutcome>;
  swapConversation(sessionId: string, swap: SwapRequest): Promise<SwapOutcome>;
  isInNoteTurn(sessionId: string): boolean;
  // The held session's host id once it holds one and no clear is pending: at
  // once when it does, else when its harness reports an id. Rejects with
  // `chat holds no session <id>` for a row chat does not hold, and with
  // `session <id> closed before its harness reported a session id` when the
  // row closes first, `session <id> ended before its harness reported a
  // session id` when the process it waits on ends first, `session <id> not
  // moved to host <host id>: <error>` when the reported id is one another
  // session holds, for a call waiting then and every later call until a
  // reported id moves the row or a new process starts, and `session <id> not
  // settled: chat is stopping` at `detachAll` and for a call after it that
  // would wait.
  hostSessionIdSettled(sessionId: string): Promise<string>;
  // The held session's active-time clock; null for a row chat does not hold.
  activeTimeOf(sessionId: string): ActiveTime | null;
  // Whether the held session is headless; false for a row chat does not hold.
  isHeadless(sessionId: string): boolean;
  // Whether the held session is unattended; false for a row chat does not hold.
  isUnattended(sessionId: string): boolean;
  // Whether mail alone started the held session's turns since its shown
  // activity last went idle, as `readTurnEnd` reads them at the turn's end;
  // false for a row chat does not hold.
  isMailOnlyTurn(sessionId: string): boolean;
  // Whether the held session's last process start carried the headless note;
  // the saved flag until its first start in this app run. False for a row
  // chat does not hold.
  launchedHeadless(sessionId: string): boolean;
  // `ChatMainExports.workFolders` of the held session, each folder once; []
  // for a row chat does not hold.
  workFoldersOf(sessionId: string): readonly string[];
  // Sets the held session's headless flag, publishes it in `chat.session` and
  // saves; the value it already holds changes nothing. Logs and does nothing
  // for a row chat does not hold.
  setHeadless(sessionId: string, headless: boolean): void;
  // Saves the held session's role, then tells each `onRoleChanged` listener;
  // the role it already holds changes nothing. A running process keeps its
  // role. Logs and does nothing for a row chat does not hold.
  setRole(sessionId: string, role: string | null): void;
  // The held session's saved role; null for a row saved without one and for a
  // row chat does not hold.
  roleOf(sessionId: string): string | null;
  // Whether the held session's launch gave it its title; false for a row chat
  // does not hold.
  isTitledAtLaunch(sessionId: string): boolean;
  // The role a session takes when nothing picks one.
  defaultRole(): string;
  // Hears each `setRole` that changed a row's role. A listener that throws is
  // logged and breaks no other.
  onRoleChanged(
    listener: (sessionId: string, role: string | null) => void,
  ): Disposable;
  // The `rolesFolder` or `defaultRole` setting changed: tells each
  // `onInstructionsChanged` listener, since a start's role rules may differ.
  roleSettingsChanged(): void;
  // Opens a row selected and not headless, on the request's harness. A folder,
  // a folder project's tilde-expanded folder, or a pool project's
  // lowest-numbered clone starts its process once the roles are read again.
  // The request's `role` runs the row as it, `defaultRole()` when null. Rejects,
  // opening nothing, on a harness not registered, a profile that harness does
  // not declare, an unknown project, no pool provider for a pool project, or
  // a pool with no clones.
  start(request: StartRequest): Promise<string>;
  // Starts a session with its row unselected, on the harness that declares the
  // request's profile, once the roles are read again, and sends `message` as
  // its first message; resolves to the row's sessionId. A request with
  // `unattended` true makes the row deny each permission prompt at once, one
  // with `permissions` passes it to each of the row's process starts and
  // attaches ('default' when left out), one with `role` runs the row as it
  // (left out, as `defaultRole()`, saved under that name and kept across a
  // clear and a relaunch), and one with `headless` true opens it headless. The request's
  // `instructions` follow the global ones at each of the row's process starts,
  // and its `owner` goes to sessions with the row; both are kept across a clear
  // and a relaunch, and a row with an owner raises no `Turn finished` mark.
  // The request's `controls` open the row as its held mode and confirmed
  // picks, so its first start and each later one pass them.
  // Rejects before opening anything on an image chat would refuse to attach,
  // on each target `start` refuses, and on a control id the harness's
  // `startControls` does not declare.
  launch(request: LaunchRequest): Promise<string>;
  // A launch the session host starts later, as `launch` would start it: the
  // harness's `prepareRun` of a first start under fresh host session, row and
  // process ids, with the global instructions as they stand now, then the
  // role's rules read again, then each row reader's text, then the request's
  // own, then the headless note when the request is headless, and `env` passed
  // to the harness unchanged; `adopt` opens its row. The adopt's `role` names
  // the request's role, `defaultRole()` when it has none. Opens,
  // starts, records and saves nothing, also after `detachAll`. Rejects where
  // `launch` throws, on an ephemeral or permissive request, and where the
  // harness's `prepareRun` rejects.
  prepareLaunch(
    request: LaunchRequest,
    env: Readonly<Record<string, string>>,
  ): Promise<PreparedLaunch>;
  // Opens the row of a run the session host started from a `prepareLaunch`,
  // unselected under `run.rowId` (a new id when another session holds it), as
  // `restore` opens a saved record that sent a message and has no turn
  // running, with origin `launched`; resolves to its sessionId once its attach
  // settled and, for a resting row, its history was read and its tool calls
  // noted, then saves. A host session id a row already holds opens nothing and
  // resolves to that row, checked before and after the host list, once a
  // resting row chat holds has its history read and its tool calls noted. A
  // control id the harness no longer declares is dropped and logged, never
  // refused. Rejects after `detachAll`, and when the row cannot open.
  adopt(run: AdoptRequest): Promise<string>;
  // `pastSessions` of every folder the project covers under the profile (a
  // folder project's expanded folder, a pool project's clones), each row with
  // its folder, newest first; rows of equal `modified` keep folder order.
  // Rejects for an unknown project, with no pool provider for a pool project,
  // and when any folder's read rejects.
  projectPastSessions(
    project: string,
    profile: string,
  ): Promise<ProjectPastSessionRow[]>;
  // Opens a row for each saved session in order, unselected, under its saved
  // row id, with its saved titles, queued messages and returned messages, then
  // activates the saved selection. Each row runs on its saved harness; a row
  // whose harness is not registered rests waiting on it, as `harnessLeft`
  // leaves a row, and attaches nothing until `harnessReturned`. A row whose
  // process `hosted` lists running in the current host re-attaches to it; any
  // other row rests, unheld when the host may still run its process (`hosted`
  // null: the host list is unknown). A row saved in the middle of a swap or a
  // note turn recovers it instead, or waits, its messages queued, while the host
  // cannot tell where that stands. With the list unknown a saved busy turn may
  // still run, so it adds no quit-during-turn notice. A record already open in
  // the app is skipped, and stays saved while it holds queued or returned
  // messages, until a row chat holds opens under its host id and takes them over
  // behind its own, adding the record's active time to its clock. A record of a
  // row chat already holds adds its messages and active time to that row.
  // Saving starts here: nothing is saved before it runs.
  restore(
    saved: SavedSessions,
    hosted: readonly HostedProcessInfo[] | null,
  ): void;
  // Reads a restored session's earlier conversation once and puts it before
  // the entries held so far, up to its process's start on a re-attached row,
  // noting the agent of each tool call it holds; does nothing for a session
  // with none pending. It waits out a running attach, and resolves once any
  // read already running has landed. It reads nothing, leaving the history
  // pending for a later call, while the row waits on its harness, while its
  // harness or profile is missing, while its unheld process runs in
  // another app version or the host cannot be listed, and while the row waits to
  // recover a swap or a note turn. It waits out a recovery that runs.
  loadHistory(sessionId: string): Promise<void>;
  // Resolves at once for a row that is not attaching or not held. For an
  // attaching row, marks it as holding a call, so the restore attaches it right
  // after the selected row, and resolves once its attach has settled. Never
  // rejects. After a detach for a quit it never resolves, so the relay keeps
  // the call for the next app run.
  callWaits(sessionId: string): Promise<void>;
  // `loadHistory`, tried again each time the history may have turned readable
  // (a read ended, a harness returned or published new profiles, a row
  // closed or was cleared, the session host connected again, chat stopped)
  // until it resolves: `read` once the history pends no more (read now or
  // earlier, a failed read's notice included, or none pending); `unreadable`,
  // with the reason, while the row's unheld process runs in another app
  // version, since chat cannot see it end; `gone` for a session chat does not
  // hold, one it stops holding while the call waits, and after `detachAll`. A
  // row waiting on its harness or to recover a swap or a note turn, whose
  // harness or profile is missing, or whose
  // host list was refused (the host not started, a reply timeout, a dropped
  // link) keeps the call waiting until that cause clears.
  loadHistoryWhenReadable(sessionId: string): Promise<HistoryLoad>;
  settled(sessionId: string): Promise<void>;
  // The sessions plugin's `titleChanged` event: a row chat holds is saved with
  // its new titles; any other row is left alone.
  titleChanged(sessionId: string): void;
  // The sessions plugin's selection slot: a row chat holds becomes the
  // saved selection; any other row, or none, leaves it as it was.
  selected(sessionId: string | null): void;
  // The folder's saved sessions under the profile, newest first, leaving out
  // every session open in the app on a row chat does not hold or on a row with
  // an owner, and every one a restart carried on; the one it went on as takes
  // the title of the oldest of them the harness still lists. When the
  // archived-sessions file cannot be read, every row lists as not archived and
  // the failure is logged; the file is left as it is.
  pastSessions(projectDir: string, profile: string): Promise<PastSessionRow[]>;
  // Each resume section's rows, in registration order, never rejecting for a
  // section's failure: one that fails is logged and left out, as is one with no
  // rows. A section whose `rows` never settles holds the answer. When the
  // archived-sessions file cannot be read, no session counts as archived and the
  // failure is logged.
  resumeSections(): Promise<ResumeSectionRows[]>;
  // Writes the archived flag, then fires `sessionArchived`; a rejected write
  // fires nothing.
  setArchived(hostSessionId: string, archived: boolean): Promise<void>;
  // Opens a row for a saved session, or for the one its restarts went on as,
  // its earlier conversation, back through each restart, as the first
  // entries and the request's title as its first-message title, and resumes
  // its process on the request's harness, else on the harness that declares
  // its profile; resolves to the row's sessionId. The request's `instructions`
  // and `owner` are carried as `launch` carries them, and a request with an
  // `owner` opens its row unselected. A session chat holds a row for resolves
  // to that row when the request's owner (none when absent) is the row's,
  // keeping the row's own instructions, and has it activated when it has no
  // owner; one held for another owner rejects, naming both, as does one open in
  // the app on any other row and any after `detachAll`; each holds after each
  // wait as well, so two resumes of one id open one row. It lists
  // the host first, so a session never runs two processes: a process of the
  // session (the last one chat knew to run it, or one whose id starts with its
  // host id) running in the current host has the row open and attach to it,
  // as a restored row does, its history pending; one running in another app
  // version, or a list that rejects, rejects and opens nothing. A new row runs
  // as the request's `role`, `defaultRole()` when left out, its process started
  // once the roles are read again; a row already open takes the request's
  // `role` through `setRole`, and keeps its own when the request has none.
  resume(request: ResumeRequest): Promise<string>;
  // Starts a resting session's process first, once the roles are read again,
  // rejecting when its profile is missing or the start fails; the row then
  // stays resting. A restored row whose earlier conversation is still pending
  // has it read before the start, so the read holds none of this turn. Sends
  // to a resting row share its one start, each message queued in call order
  // while it waits, and the start asks the send gates once, for the oldest
  // unsent message, before it writes or holds it: a close meanwhile takes it
  // with the row's queue, a start that fails takes it back out, and
  // `detachAll` leaves it queued and saved. After `detachAll` a resting
  // session starts no process and a later message is dropped. A send waits
  // out a running attach, then goes on from its start. On an unheld row it
  // lists the host first: it rejects while that process runs in another app version or the
  // host cannot be listed, and re-attaches when the process runs in the current
  // host, so a session never runs two processes. While the harness reports
  // its turn running, a compaction or a note turn runs or a hold is up, the
  // message is queued instead, and each `idle` the harness reports writes the
  // oldest queued message not sent now until none is left; a permission request
  // left waiting after the turn ended queues nothing. An idle send asks the send
  // gates once the process runs: a `wait` queues the message, and every later one behind
  // it, until its outcome; a `compact` queues it as the held row and compacts,
  // and the row is written when the compaction ends, whatever its outcome, or
  // when the process's working stretch goes idle with no compaction running; a
  // `compact` that throws writes the message at once. A send at idle in a row
  // holding unsent queued messages queues behind them and writes the oldest. A
  // written message is held until its entry arrives, and returned when the
  // harness reports it dropped. The first message written in a row with no
  // first-message title that its harness reports reached the model sets it, at
  // once from a harness that reports no delivery; a local command sets none. A
  // row waiting on its harness rejects with
  // `<label> is not loaded. Send again once it is.` before anything queues.
  // A message with `mail` is written as its text holds it; one that leaves
  // chat untaken (an interrupt, a drop, an entry `notReceived`, a process end,
  // a clear, a close) goes to neither the queue nor the box. A pull-back
  // refuses it. A `typed` message fires `typedSent` at its write, whether
  // written at once or from the queue, and none when it leaves the queue
  // unwritten.
  send(sessionId: string, message: OutgoingMessage): Promise<void>;
  // While the harness reports the turn running, with no compaction or note turn
  // running and no hold up, writes `message` to the agent at once and plainly,
  // never asking it to take the message in now, so the running turn takes it in
  // after its running tool returns: a `now` write would end that tool. Its row shows in
  // `chat.queued`, marked with the entry id, until the agent takes it in, and
  // never returns to the box. Resolves true at the harness's `messageQueued`
  // or the message's entry `received`, false at an entry `notReceived` or
  // with no delivery (no lifecycle confirms it), its `messageDropped`, the
  // process's end or the row's close; an entry `sent` settles nothing.
  // Otherwise, and when the write throws, it writes and queues nothing and
  // resolves false; `send`'s refusal still rejects. A line already written may
  // still fold into the turn after the caller gave up on it, or run as a turn
  // of its own after an interrupt.
  sendIntoTurn(sessionId: string, message: OutgoingMessage): Promise<boolean>;
  // As `sendIntoTurn` while the turn takes messages, writing the same queued
  // row; otherwise as `send`. Resolves once, with the turn number of the
  // `turnStarted` that took the message in: the shown turn at its entry
  // `received` while the row is not idle, else the next turn to start, as for
  // an entry with no delivery; an entry `sent` settles nothing. Resolves null,
  // logging `review message to <id> not taken in`, when the agent drops it,
  // its entry arrives `notReceived`, the process ends or the row clears first,
  // its queued row leaves the queue unsent, the row closes, the write into the
  // turn throws, and for a session chat does not hold. Rejects where `send`
  // throws.
  sendForReview(
    sessionId: string,
    message: OutgoingMessage,
  ): Promise<number | null>;
  // Records `text` as a message the user sent from the row's composer by their
  // own key or click, dropping the oldest past USER_TYPED_LIMIT, and saves the
  // row. A text blank after trim or longer than USER_TYPED_MAX_LENGTH records
  // nothing; logs and does nothing for a row chat does not hold.
  recordTyped(sessionId: string, text: string): void;
  // The texts `recordTyped` kept for the row, oldest first, those before a
  // clear included; [] for a row chat does not hold.
  userTyped(sessionId: string): readonly string[];
  // Adds an app notice to the session's entries, as harness entries travel. For
  // answering a command the user typed: a chat-only row draws it even inside a
  // turn mail alone started.
  notice(sessionId: string, text: string, tone: 'info' | 'error'): void;
  stopTask(sessionId: string, taskId: string): boolean;
  findTask(
    sessionId: string,
    taskId: string,
    processes: readonly ProcessSample[],
  ): Promise<TaskProcesses | null>;
  // Returns every queued message not sent now, then interrupts the process;
  // messages sent now stay queued. While a hold is up it interrupts and returns
  // nothing, so the compaction ends and the rows go out in order; while a note
  // turn runs it only stops that turn, and while a gate's
  // wait is open it only ends that wait as `send`, a swap still building in it
  // given up first. Once a swap ends the old process, it interrupts the turn
  // the swap or its undo starts instead. During an
  // attach it waits for the attach to settle, then does this when the row holds
  // a process.
  interrupt(sessionId: string): void;
  // Ends the session's process, interrupting a running turn first, and starts a
  // fresh one at once as a new conversation with the row's held mode and the
  // model and effort the user picked that a report confirmed; the row moves to
  // the host id the fresh process reports, and `sessionCleared` fires then.
  // Until that report the row keeps its old host id, and is saved with it,
  // its pre-clear `sent` and no process id. A row with no host id yet clears
  // nothing for listeners: no `sessionCleared` follows. Waiting permission
  // requests end with the old process, a running compaction's end goes out as
  // an `interrupted` `agentEvent`, since the old process's own is dropped, and
  // messages written but not taken in and every queued message, the held row
  // included, returned in the order written; the old
  // process raises no exit notice and no turn-finished mark. The entries
  // become one `Conversation cleared` notice. A resting session just starts its
  // fresh process. Rejects before changing anything when the profile or
  // harness is missing, while the row attaches, or while a restart starts
  // its process or a swap runs; a fresh start that throws
  // leaves the row resting with the clear pending, then rejects: its next start
  // passes no session id, and that start's report fires `sessionCleared`. An
  // unheld process is left running on the host, since the fresh
  // process shares no transcript with it. A row waiting on its harness rejects
  // with `send`'s refusal.
  // The fresh process starts as a resting row's send starts it, once the roles
  // are read again, and a send meanwhile waits on that start. Logs and does
  // nothing for a session chat does not hold, or after `detachAll`.
  clear(sessionId: string): Promise<void>;
  // Starts the row's process again on the same conversation, a resume of its
  // host id with the row's mode and confirmed picks once the roles are read
  // again, then starts an app compaction under `Restart: loading current
  // rules` at the new process's first idle, so the row loads the current
  // instructions. A running row's process is ended and its end awaited first;
  // `running` stays true across the swap, and the old process's later events
  // are no longer live: its exit raises no `processEnded`, exit notice or
  // turn-finished mark, and its `sessionEnded` reaches no listener. The
  // entries, queue, delivery hold, review holds, owner, role, headless flag,
  // active time, controls and `sent` stay; only messages written that the old
  // process never took in return to the box. A resting row with an unheld
  // process settles it first, as a send does, then restarts running or
  // resting by the result. While a turn, a compaction, an attach, a resting
  // start or a written message not yet taken in keeps the row busy, the
  // restart waits with the info notice `Restart waits for the turn to end`
  // and runs at the row's next idle, ahead of any queued message, after the
  // turn's own `turnFinished`. While any background work (subagents, tasks)
  // or a waiting permission card keeps it busy, with a turn or without, it
  // waits with the info notice `Restart waits for background work and
  // permission cards to finish`, queued messages go at idle as usual, and it
  // runs at the first idle the row is busy with none of these. A second one
  // while a restart waits adds the notice of what it waits on again, or runs
  // it when nothing keeps the row busy any more; while one runs it only logs.
  // From its start until its compaction
  // begins, a send queues and nothing writes. The compaction's `done` end
  // adds the info notice `Session restarted: current rules loaded`; any other
  // end, a compaction that does not start and a restart that runs none add the
  // info notice `restartedText` words; queued messages then go out as after any
  // compaction. A row with no conversation to resume (no host id, a clear
  // pending, nothing sent) gets the info notice `Nothing to restart: this
  // session's next start loads the current rules`. A start that throws rests
  // the row with the error notice `Restart failed: <reason>` and
  // `sessionRested` carrying the reason, emits `processEnded` as a crash
  // carrying it when the row was running, then rejects. A row that rests,
  // clears or closes drops a waiting restart; a rest adds the info notice
  // `Restart dropped: the session stopped; type /restart again`. A row closed
  // while the old process is still ending lets its `sessionEnded` reach
  // listeners. Resolves once
  // the compaction has begun, or once a waiting restart is recorded; rejects
  // when the start throws or the row closes meanwhile, while a swap runs, and
  // with `send`'s refusal for a row waiting on its harness. Logs and does
  // nothing for a session chat does not hold, or after `detachAll`.
  restart(sessionId: string): Promise<void>;
  // Takes the queued message out of the queue and returns it; logs and sends
  // nothing for one no longer queued or already sent now. On the held row the
  // compaction goes on, and the rows behind wait for its end; on the row a send
  // gate's wait is for, that wait ends, a note turn or a swap still building in
  // it stops first, and the rows behind go. The message a swap carries stays
  // queued, logged, once the swap ends the old process.
  pullBack(sessionId: string, queuedId: string): void;
  // The page put these returned messages into the session's box: the row holds
  // and saves them no longer.
  returnedPlaced(sessionId: string, returnedIds: readonly string[]): void;
  // Writes the queued message at once and keeps its row, marked with the
  // entry id the write returned, until that entry arrives; logs and sends
  // nothing for one no longer queued or already sent now, and a write that
  // throws leaves the row unsent. On the held row, and on any row while a gate's
  // wait is open or a note turn runs, it does as `interrupt` does and writes
  // nothing now; once a swap ends the old process, the row only stays queued. A
  // row waiting on its harness throws `send`'s refusal and writes nothing.
  sendNow(sessionId: string, queuedId: string): void;
  // While the harness reports the turn running, writes every queued message
  // not sent now, oldest first, then `message` as a new last row, each as
  // `sendNow` does, stopping at a write that throws; the same while a compaction
  // runs with no hold up. While a hold is up, a gate's wait is open or a note
  // turn runs, queues `message` last and does as `interrupt` does, writing
  // nothing now; once a swap ends the old process, it only queues `message`.
  // Otherwise sends `message` as `send` does, and a null `message` does nothing. A row waiting
  // on its harness rejects with `send`'s refusal.
  sendAllNow(sessionId: string, message: OutgoingMessage | null): Promise<void>;
  // Throws `send`'s refusal for a row waiting on its harness, and throws for a
  // session chat no longer holds, that has no running process or that is
  // still attaching, as the process's own `setControl` throws for a
  // value it refuses, so the
  // caller learns the change was not made. A model or effort set this way is
  // the user's once a controls report from the same process holds the picked
  // value, and a value the user typed as a command once such a report names it;
  // every later start in the row then passes it. A pick no report confirms
  // before the process ends is never passed. A pick made while the row is
  // between two processes is taken as on a resting row.
  setControl(sessionId: string, controlId: string, value: string): void;
  // On a row whose process runs, `setControl`, its throws included. On a
  // resting row, sets the control's value in `chat.controls`, keeps it as a
  // confirmed pick unless the control's role is `permissionMode`, and saves
  // the row, so the next start passes it. Throws for a session chat does not
  // hold, `send`'s refusal for a row waiting on its harness, and on a resting
  // row for a control id its controls lack or a value no choice holds.
  pickControl(sessionId: string, controlId: string, value: string): void;
  // Hands the answer to the permission card `entryId` to the row's process,
  // whose answered entry then replaces the card; logs and does nothing for an
  // entry no request of the row's running process waits on.
  answerPermission(
    sessionId: string,
    entryId: string,
    answer: PermissionAnswer,
  ): void;
  // Closes the row of a session chat holds, for `reason`: fires `sessionClosed`,
  // drops its saved record, ends the process, then the owned session, which
  // drops its row; a resting session has its owned session ended at once.
  // During an attach it waits for the attach to settle first. An unheld process
  // is left running on the host, unless the row still waited to recover a swap
  // or a note turn: each process that one recorded ends too. Any other session
  // id does nothing.
  closed(sessionId: string, reason: SessionCloseReason): void;
  // Kills every process chat holds, a closed session's still ending included,
  // and rests its row with a notice. A row still attaching is stopped once its
  // attach holds the process, unless it recovers a swap or note turn; an unheld
  // row's process is not stopped. A swap running ends: the row rests on the old
  // conversation with its message returned, or on the new one when that took
  // the message in.
  stopAll(): void;
  // Detaches every held process, which keeps running on the session host, and
  // kills every other process not yet exited, a closed or cleared session's
  // still ending, for an app quit or a chat plugin reload. A closed row's attach
  // resolving after it is killed too; a held row's is detached. It tries one
  // last save first, a running clock's span up to now included, and returns that
  // write's promise, which never rejects: a write that fails or is cut short
  // leaves the last saved total. Nothing is saved or started after it, and
  // every later process event is ignored. Every `hostSessionIdSettled` call
  // still waiting rejects, and a swap running stops where it is, its record
  // saved. A detach or kill that throws skips none of the
  // rest, and the returned promise rejects with the first such error once the
  // save settles; `detachAll` itself never throws. With `isQuit` the calls
  // `callWaits` holds are left unanswered.
  detachAll(options?: { isQuit?: boolean }): Promise<void>;
  // Keeps every held row's owned session through chat's restart
  // (`OwnedSession.keep`), so the restarted chat's restore adopts the rows.
  keepRows(): void;
  // The sessions plugin's `connected` and `hostSessionChanged` events: records
  // the session's current host id as open in the app.
  recordOpenHostId(session: AgentSession): void;
  // The sessions plugin's `ended` event: the session's host id is no longer
  // open.
  sessionEnded(sessionId: string): void;
  // The profile was signed in to: nothing blocks its rows now.
  signedIn(profile: string): void;
  loginWorked(profileDir: string, at: number): void;
  isSignedOut(profileDir: string): boolean;
  // Registers `text` for every process start from now on, in registration
  // order; a running process keeps what it started with. With
  // `omittedWhenTitled`, a row whose launch gave it a title leaves the text out
  // of its starts. Disposing the registration drops it from later starts; a
  // second dispose does nothing.
  addInstructions(
    text: string,
    options?: { omittedWhenTitled?: boolean },
  ): Disposable;
  // Registers `read`, asked at every process start from now on for the
  // starting row's text, in registration order after the `addInstructions`
  // texts and before the row's own; `startedBy` is the launching row while the
  // launch's first start has not yet opened. It is also asked, with `start`
  // false, when a row's changed-pins note is read: such a read changes no
  // record of what the row was given. A list's texts are separate blocks,
  // whose lines the note compares; undefined holds the note back until
  // the reader has read what it pins, and counts as none at a start. A reader
  // that throws is logged and counts as null. Disposing the registration drops
  // it from later reads; a second dispose does nothing.
  addRowInstructions(read: RowInstructionsReader): Disposable;
  pinsMoved(sessionId: string): void;
  // Calls `listener` after each `addInstructions` or `addRowInstructions`
  // registration and after each disposal that drops one, until the returned
  // handle is disposed. A listener that throws is logged, and the other
  // listeners and the registration go on.
  onInstructionsChanged(listener: () => void): Disposable;
  // Adds `gate` at the end of the gates an idle send asks, or of those added
  // with `first`, which are asked ahead of the rest: the first non-null verdict
  // holds the send and no later gate is asked, unless that verdict was a `wait`
  // that ends as `next`, and a gate that throws is logged and counts as null.
  // Each call is its own registration, and its handle removes only it; a second
  // `dispose` does nothing.
  addSendGate(gate: SendGate, options?: { first?: true }): Disposable;
  // Adds `read` at the end of the readers asked, in order, at each write that
  // starts a row's turn: the final write of an idle send, after its gates, and
  // each queued message written at idle. The non-empty prefixes lead the
  // message as `writtenMessageOf` lays them out; slash text, a launch's first
  // message and writes into a running turn ask no reader. A turn that starts
  // with no write since the row went idle writes the texts by `sendIntoTurn`.
  // Each prefix read hears exactly one of `delivered` and `returned`, at the
  // settle of the write it led. Each call is its own registration, and its
  // handle removes only it; a second `dispose` does nothing.
  addSendPrefix(read: SendPrefixReader): Disposable;
  // Adds `read` to the readers a row's `chatOnly` comes from: true while any
  // reader still registered returns true for it. Every held row is asked again
  // at the add, at the handle's `changed()` and at its `dispose`, and a row
  // whose answer changed gets its `chat.session` written; `changed()` after
  // `dispose` does nothing. A reader that throws is logged and counts as false.
  addChatOnly(read: ChatOnlyReader): ChatOnlyHandle;
  // Registers `read`; each process start from now on asks the newest reader
  // still registered for its `idleCompactMinTokens`, null with none or when it
  // throws, which is logged. Its handle removes only this registration; a second
  // `dispose` does nothing.
  addIdleCompactThreshold(read: () => number | null): Disposable;
  addCompactionDeadline(read: () => number | null): Disposable;
  // Registers `gate`; a restart compacts its row once the new process is idle
  // when any gate still registered returns true, and a gate that throws is
  // logged and counts as false. Its handle removes only this registration; a
  // second `dispose` does nothing.
  addRestartCompactGate(gate: RestartCompactGate): Disposable;
  addRestartGate(gate: RestartGate): Disposable;
  // Starts an app compaction in an idle session chat holds, its process
  // running, with no compaction, note turn or swap running, no hold up and no
  // gate's wait open; the session's `compaction` shows `reason` from now until the
  // compaction ends, and a message sent meanwhile queues behind it. Returns
  // false, logged, and starts nothing for any other session, during an attach, while a restart starts
  // its process, or when the process's `compact` throws.
  compact(sessionId: string, reason: string): boolean;
  // Adds `section` at the end of the sections `resumeSections` asks. Each call is
  // its own registration, and its handle removes only it; a second `dispose` does
  // nothing.
  addResumeSection(section: ResumeSection): Disposable;
  // The harness `harnessId` left the registry: every held row on it waits for
  // it to load again, with the info notice `<label> is not loaded. This session
  // waits for it to load again.`. A row's process is detached and kept as the
  // row's unheld process, except one that has not reported its session id yet
  // or is a clear's fresh process: chat cannot find that one again, so it ends
  // it, logged, and rejects the row's `hostSessionIdSettled` calls. The row
  // rests with no saved-usage read and no exit notice, its queue left as it
  // was, and each permission card still waiting shows as cancelled. A row still
  // attaching does this once its attach settles. Does nothing after
  // `detachAll`.
  harnessLeft(harnessId: string): void;
  // The harness `harnessId` is registered again: each row waiting on it waits
  // no more and loses its waiting notice. A row whose profile the harness no
  // longer declares rests with the missing-profile notice; a row whose swap or
  // note turn stopped in the middle recovers it; a row with no unheld
  // process changes nothing more; any other row drops its entries, re-attaches
  // through the harness's `attach` as a relaunch does (the older-host guard
  // included) and reads its earlier conversation at once. Resolves once each
  // row's step has settled; logs and changes nothing when the registry holds no
  // such harness, and after `detachAll`.
  harnessReturned(harnessId: string): Promise<void>;
  // The harness `harnessId`, still registered, published its declarations
  // again, its profiles among them: each `loadHistoryWhenReadable` call still
  // waiting tries its row again, so a row whose profile came back reads.
  // Does nothing after `detachAll`.
  harnessRefreshed(harnessId: string): void;
}

// How many of a row's typed texts `userTyped` keeps, the newest.
export const USER_TYPED_LIMIT = 50;

// The longest text, in UTF-16 code units, `recordTyped` records.
export const USER_TYPED_MAX_LENGTH = 2000;

export const UNATTENDED_REASON =
  'This session runs unattended: nobody answers its permission prompts, so the app denied this tool call. Work without it, and report what it would have done.';

export const NOTE_TURN_DENIAL_REASON =
  'The app asked for a note written from this conversation alone, so it denied this tool call. Write the note without tools.';

const NOTE_TURN_REPORTED_EVENTS: ReadonlySet<AgentEvent['type']> = new Set([
  'usage',
  'sessionEnded',
  'compactionStarted',
  'compactionEnded',
]);

// The answer a waiting permission card shows once chat lets go of its process,
// its harness gone or its attach failed: no answer reaches the request.
export const PERMISSION_CANCELLED_REASON =
  'The tool call was cancelled before the user answered.';

// A permission card waiting on the user: the `processStart`th process's
// request `requestId`.
interface PendingPermission {
  processStart: number;
  requestId: string;
}

// `message` is as sent, without the send prefix texts the write led it with.
interface WrittenMessage {
  message: OutgoingMessage;
  order: number;
}

// A message chat follows to its take-in: `settle` resolves it with the turn
// that took it in, or null; `isFollowed` once a queued row or a written entry
// carries it. `prefixes` are the send prefixes its write carried, settled with
// it (`settleReview`). `holdsRound` marks a `sendForReview` call, whose
// message returns nowhere, the box included, when not taken in.
interface ReviewCall {
  settle(turn: number | null): void;
  isFollowed: boolean;
  prefixes: SendPrefix[];
  readonly holdsRound: boolean;
}

// One `/restart` of a row: `pending` until the row's next idle, `starting`
// from its start until its compaction begins, `compacting` until that
// compaction ends.
interface RestartRun {
  stage: 'pending' | 'starting' | 'compacting';
  // The restart's own process, once started: its first idle starts the
  // compaction.
  processStart: number | null;
  // Resolves the `restart` call once the compaction begins, the restart is
  // recorded as pending, or the run ends without either.
  callSettled: PromiseWithResolvers<void>;
  compaction: 'ask' | 'never' | { reason: string };
}

type BackgroundKind = 'subagent' | 'task';

interface SendGateRegistration {
  gate: SendGate;
  isFirst: boolean;
}

type ProcessStart = 'resume' | 'fresh' | 'carried';

interface ProcessExit {
  code: number | null;
  error: string | null;
}

interface SwapFirstMessage {
  row: QueuedMessage | null;
  order: number;
  entryId: string;
  follower: ReviewCall | null;
}

interface NoteTurnMark {
  from: number;
  isWorking: boolean;
}

interface SwapState {
  rowId: string;
  stage: SwapStage;
  record: SwapRecord | null;
  queuedId: string | null;
  stopAsked: boolean;
  call: SwapCall | null;
  lead: string;
  goOnText: string | null;
  onFailed: ((why: string) => void) | null;
  first: SwapFirstMessage | null;
  firstEntryId: string | null;
  firstMessage: FirstMessage | null;
  firstUsage: UsageAgentEvent | null;
  isUndoing: boolean;
  isStopped: boolean;
  oldEnd: Promise<boolean> | null;
  newProcessStart: number | null;
  newEnd: ProcessExit | null;
  tellSessionEnded: (() => void) | null;
}

interface ReplacedProcess {
  processStart: number;
  exit: ProcessExit | null;
}

interface LoadedHarness {
  harness: AgentHarness;
  profile: HarnessProfile;
}

interface SwapRecovery {
  session: HeldSession;
  swap: SwapState;
  record: SwapRecord;
  loaded: LoadedHarness;
  hosted: readonly HostedProcessInfo[];
}

// `process` is null whenever the session rests, while the harness's `start`
// or `attach` runs, and while a restart or a swap ends the old process and
// starts the new one.
interface HeldSession {
  sessionId: string;
  slots: SessionSlots;
  owned: OwnedSession;
  // Null for a new session from its open until its harness reports an id.
  hostId: string | null;
  // The origin of the `sessionOpened` a row opened with no host id fires once
  // its harness reports an id, the row that launched it (null for none), the
  // cards and the picks its launch named; null when none is pending.
  pendingOpened: {
    origin: SessionOrigin;
    startedBy: string | null;
    cards: readonly string[];
    launchPicks: Readonly<Record<string, string>>;
  } | null;
  // A clear whose fresh process has not reported its id: the row keeps its old
  // host id until then, and `sent` and `approvals` are the row's before the
  // clear.
  pendingClear: {
    sent: boolean;
    approvals: readonly PostedApproval[];
  } | null;
  isCarriedStart: boolean;
  // The `hostSessionIdSettled` calls waiting on the harness's report.
  hostIdWaiters: {
    resolve(hostId: string): void;
    reject(error: Error): void;
  }[];
  // The logged text of the latest `adoptHostId` refusal, until a reported id
  // moves the row or a new process starts; `hostSessionIdSettled` rejects with
  // it instead of waiting.
  hostIdRefusal: string | null;
  // The launch gave the row its title, so its starts carry no registration
  // marked `omittedWhenTitled`. Saved with the row, so a restored row keeps it.
  isTitledAtLaunch: boolean;
  process: AgentProcess | null;
  // A message was ever sent, so a start resumes the conversation.
  sent: boolean;
  // A restored session ever sent to whose earlier conversation is not read
  // yet.
  historyPending: boolean;
  // The read of the earlier conversation while it runs.
  historyRead: Promise<void> | null;
  harnessActivity: ProcessActivity;
  // Ids of the subagents and background tasks the running process has started
  // that have not finished, each with the kind it was first seen as.
  backgroundIds: Map<string, BackgroundKind>;
  // By the card's row entry id.
  pending: Map<string, PendingPermission>;
  noticeCount: number;
  // Messages ever queued in this row, numbering their ids.
  queuedCount: number;
  // Messages ever returned to the box in this row, numbering their ids.
  returnedCount: number;
  // Messages ever queued, or written with no queued row, in this row,
  // stamping each with its place in the order written.
  heldCount: number;
  // Each queued row's id → its stamp from `heldCount`, until no path can read
  // that row's order again.
  rowOrders: Map<string, number>;
  // Harness entry id → each message written with no queued row, with its
  // stamp from `heldCount`, until its entry arrives; ids restart with each
  // process.
  writtenMessages: Map<string, WrittenMessage>;
  // Harness entry id → the text of each message written in this process while
  // the row had no first-message title, and whether its entry arrived `sent`,
  // until its delivery shows whether it titles the row.
  titleCandidates: Map<string, { text: string; wasSent: boolean }>;
  // Harness entry ids of the queued rows sent `now` in this process; a sent row
  // whose id is missing here was written plainly.
  sentNowIds: Set<string>;
  // Harness entry id → the settle of each `sendIntoTurn` message written in
  // this row, until the agent queues, takes in or drops it, or its process
  // ends.
  intoTurnWaiters: Map<string, (isQueued: boolean) => void>;
  // Ids of the queued rows `sendIntoTurn` wrote; none returns to the box.
  intoTurnRowIds: Set<string>;
  // Each `sendForReview` call waiting on its message, by the queued row's id
  // until chat writes that row, then by the harness entry id.
  reviewWaiters: Map<string, ReviewCall>;
  // The `sendForReview` calls whose message the agent took in with no turn to
  // name; the next turn to start settles them.
  reviewsAwaitingTurn: ReviewCall[];
  // Crossings of the row's shown activity from idle in this app run, each
  // counted once per process (`countsCrossing`): the number of the row's
  // latest turn.
  turnCount: number;
  // Process id → the crossings of that process this app run counted, live or
  // replayed.
  crossingsCountedOf: Map<string, number>;
  // The crossings the attach replaying now has replayed so far.
  replayedCrossings: number;
  // Processes started in this row, the one running included, plus one for
  // each process a restart or a swap ended.
  processStarts: number;
  // The `processStarts` number of the last process a restart or a swap ended:
  // its `sessionEnded` reaches no listener.
  restartedProcessStart: number | null;
  replaced: ReplacedProcess | null;
  // The row's `/restart` from its call until its compaction ends; null when
  // none waits or runs.
  restart: RestartRun | null;
  sendWait: SendWait | null;
  noteTurn: NoteTurn | null;
  workStarts: number;
  swap: SwapState | null;
  finishedSwap: CarriedSwap | null;
  noteTurnMark: NoteTurnMark | null;
  recovery: Promise<void> | null;
  restoredOrder: number;
  takenMailIds: ReadonlySet<number>;
  answeredMail: ReturnType<typeof readMail>['mail'];
  asksGatesAtIdle: boolean;
  interruptsNextTurn: boolean;
  // Control id → the value the user picked in this row that a report confirmed,
  // or typed, until a report holds no value for that control. A start passes these and no
  // other model or effort, unless `nextControls` stands in. Saved with the row.
  confirmedPicks: Map<string, string>;
  nextControls: Record<string, string> | null;
  // Control id → the value the user picked that the running process has not
  // reported yet.
  pendingPicks: Map<string, string>;
  // Since the last idle, the process ran an app compaction, a hold's or
  // `compact`'s, and no message was written to it, so that idle ends no turn.
  isOnlyAppCompaction: boolean;
  // A message was written to the process since the row's shown activity last
  // went idle, so a turn starting now is not one the agent began on its own.
  wroteSinceIdle: boolean;
  // The id of the row's last entry when its shown activity last went idle;
  // null before that.
  lastFinishedEntryId: string | null;
  // The send prefix texts written by `sendPrefixIntoTurn` into a turn the
  // agent began on its own are neither taken in nor returned yet; no reader is
  // asked for the row.
  isPrefixIntoTurnUnsettled: boolean;
  // How far the hold a user's interrupt put on the queued rows has got; null
  // when none holds (`isQueueHeldAt`). While it holds, no idle and no
  // compaction's end writes a queued row.
  interruptHold: 'interruptedTurn' | 'held' | 'agentTurn' | null;
  // The user's interrupt stopped the running turn, which has not started
  // again since: the idle that ends it is a stopped `turnFinished`.
  isTurnStopped: boolean;
  // The reason of the app compaction starting or running, a hold's or
  // `compact`'s, until that compaction ends.
  compactionReason: string | null;
  compactionDeadline: number | null;
  // How the process exited, once its `ended` arrives; a user close logs it.
  exit: ProcessExit | null;
  // Branch reads started in this row, numbering them; only the latest applies.
  branchReads: number;
  // The clone's linked worktree roots, from the latest worktree read, each
  // under git's spelling and under the row folder's.
  worktreeRoots: readonly string[];
  // Worktree reads started in this row, numbering them; only the latest applies.
  worktreeReads: number;
  // The command of each Bash call the row has seen, each text once.
  bashCommands: Set<string>;
  // The id of the row's last process start or attach; never cleared, so after
  // an exit it still names the ended process.
  processId: string | null;
  // What the row's last process start passed as `controls` and `resume`, which
  // an attach passes again, and whether it carried the headless note: no pipe
  // line reports them. `launchHeadless` is the opening's flag before the
  // row's first start.
  launchControls: Record<string, string>;
  launchResume: boolean;
  launchHeadless: boolean;
  // Entry ids of the messages the row's last process start dropped that went
  // back to the page: a re-attach replays those drops.
  returnedDrops: Set<string>;
  waitingMail: Map<string, { ids: readonly number[]; settled: Promise<void> }>;
  // Set by a restore and by a let-go a replay can undo; cleared by an attach
  // or once the saved conversation was read.
  isAnsweredMailUnread: boolean;
  answeredMailRead: Promise<void> | null;
  // The `before` of the pending history read: the attached process's start;
  // null when the row replayed nothing.
  historyBefore: number | null;
  // The running attach; resolves after its result is applied, to the
  // rejection's error text, or null when it did not reject. Never rejects.
  attaching: Promise<string | null> | null;
  // Set while a held tool call waits on the running attach.
  holdsCall: boolean;
  // The user's messages waiting on an attach or an unheld row's step, saved as
  // queued.
  attachWaits: Set<OutgoingMessage>;
  // The latest attach's replay, over once its attach settles.
  replay: { isReplaying: boolean };
  // `stopAll` killed the running process, so its `ended` says so.
  isStopRequested: boolean;
  // A process the host may still run for this row while chat holds no process
  // object for it.
  unheldProcessId: string | null;
  unendedIds: readonly string[];
  // The running guard step for `unheldProcessId` or `unendedIds`.
  unheldSettling: Promise<void> | null;
  settledWait: Promise<void> | null;
  // A saved turn whose end chat has not heard: 'elsewhere' when its process was
  // last seen in another app version's host, 'quit' otherwise. Saved as `busy`
  // while set. Null once a process is held, the lost turn is told, or the row
  // is cleared.
  unheldTurn: 'quit' | 'elsewhere' | null;
  // Attaches rejected in a row.
  attachRejections: number;
  untoldAttachStart: number | null;
  // The start of the resting row's process that sends to it share; true when
  // it started one.
  restingStart: Promise<boolean> | null;
  // The harness the row waits on to load again, and the id of its waiting
  // notice once shown; null while the row's harness is loaded. Not saved.
  waiting: { harnessId: string; noticeId: string | null } | null;
  // The profile folder of the row's last process start or attach; null before
  // the first.
  processProfileDir: string | null;
  // Nobody answers this row: each permission prompt is denied at once, and a
  // finished turn raises no mark. Saved with the row, kept across a clear.
  unattended: boolean;
  // The launch mode each of the row's process starts and attaches passes.
  // Saved with the row, kept across a clear.
  permissions: AgentStart['permissions'];
  // The role folder's name each process start and attach resolves; null for a
  // row saved without one, which runs as the default role. Saved with the row,
  // kept across a clear.
  role: string | null;
  // The row is headless; mirrored in `chat.session`. Saved with the row, kept
  // across a clear.
  headless: boolean;
  // Texts the row's process starts carry after the global ones. Saved with the
  // row, kept across a clear.
  instructions: readonly string[];
  // The texts the user sent from the row's composer by their own key or click
  // (`recordTyped`), oldest first, at most USER_TYPED_LIMIT. Saved with the
  // row, kept across a clear.
  typed: readonly string[];
  // The plugin the row belongs to, passed to sessions at open; null for none.
  // Saved with the row, kept across a clear.
  owner: string | null;
  // When `unblock` last ended the row's block, epoch ms: a replayed refusal
  // from before it blocks nothing. Saved with the row.
  unblockedAt: number | null;
  // The pinned blocks the row's conversation holds, the ones its last process
  // start passed, and whether its next turn compares them with the current
  // ones (`row-pins.ts`). Saved with the row.
  pins: RowPins;
  pinMoves: number;
  pinCompactions: number;
  approvals: readonly PostedApproval[];
  // A process start records the row's folder in the recent folders; false for
  // a row started from a project, whose folder the Project step already offers,
  // and for an ephemeral row.
  recordsRecentFolder: boolean;
  // The row leaves no trace a later app run shows: it is never saved, and its
  // events carry `ephemeral: true`. Kept across a clear and a relaunch.
  ephemeral: boolean;
}

// Where a start resolved to: a folder, from a folder, a folder project or a
// pool project's lowest-numbered clone.
interface ResolvedTarget {
  projectDir: string;
  isProject: boolean;
}

// The flags a new row opens with, as `HeldSession` keeps them, and the
// controls its first process starts with, by control id.
interface StartFlags {
  unattended: boolean;
  permissions: AgentStart['permissions'];
  role: string | null;
  headless: boolean;
  instructions: readonly string[];
  owner: string | null;
  controls: Readonly<Record<string, string>>;
  ephemeral: boolean;
  // The row that asked for a launch, null for none, and the cards it named.
  // Each reaches only the row's pending `sessionOpened`, never saved.
  startedBy: string | null;
  cards: readonly string[];
  // The title a launch gives the row with source `agent`, before its first
  // process start; left out for a row with none.
  launchTitle?: string;
}

// What one guard step on an unheld process leaves its caller to do: whether a
// pending history read goes on, the error a send rejects with, and whether the
// process runs in another app version.
interface UnheldSettled {
  readsHistory: boolean;
  refusal: string | null;
  runsElsewhere: boolean;
}

// One try at a restored row's history: a `HistoryLoad`, or `pending` while a
// cause this app can see clear (a harness wait, a missing harness or profile,
// a refused host list) keeps it unread.
type HistoryTry = HistoryLoad | { kind: 'pending' };

// Why an unheld row's history stays unreadable in this app: its process runs
// in another app version, whose end this app cannot see.
const RUNS_ELSEWHERE_REASON = 'its process runs in another app version';

// How long a history try the host's list refused waits before the waiting
// `loadHistoryWhenReadable` and `settled` calls try again, when no host connect
// comes first.
export const HOST_LIST_RETRY_MS = 5_000;

// How often the host is listed while an unheld row's saved turn has no end yet;
// the first check after launch comes after `HOST_LIST_RETRY_MS`.
export const UNHELD_CHECK_MS = 30_000;

// Attaches rejected in a row after which the checks stop re-attaching a row.
export const UNHELD_ATTACH_LIMIT = 5;

const QUIT_DURING_TURN_TEXT =
  'The app quit during this turn. Your next message resumes this session.';

const OLDER_HOST_NOTICE_TEXT =
  'This session is finishing its turn in another app version. Send a message once it ends.';

const OLDER_HOST_REFUSAL_TEXT =
  'This session is still finishing in another app version. Send again once it ends.';

const NOT_ENDED_TEXT = 'an earlier process of this session may still run';

const NOT_ENDED_REFUSAL_TEXT =
  'An earlier process of this session may still run. Send again once it ends.';

const STOPPED_TEXT = 'Session stopped. Your next message resumes this session.';

const NO_NOTE: NoteRequest = {
  prompt: '',
  save: () => Promise.resolve(false),
};

const RESTART_COMPACTION_REASON = 'Restart: loading current rules';

const RESTART_WAITS_TEXT = 'Restart waits for the turn to end';

const RESTART_WAITS_FOR_WORK_TEXT =
  'Restart waits for background work and permission cards to finish';

const RESTARTED_TEXT = 'Session restarted: current rules loaded';

const NOTHING_TO_RESTART_TEXT =
  "Nothing to restart: this session's next start loads the current rules";

const RESTART_DROPPED_TEXT =
  'Restart dropped: the session stopped; type /restart again';

// The error notice of a restart whose compaction ended `reason`, or did not
// start.
type CompactionOutcome = Extract<
  AgentEvent,
  { type: 'compactionEnded' }
>['outcome'];

// The info notice of a finished restart: `compaction` is how its compaction
// ended, 'not started' when it could not start one, and null when it ran none;
// `hasPinChanges` whether the next turn carries changed pinned blocks.
export function restartedText(
  compaction: CompactionOutcome | 'not started' | null,
  hasPinChanges: boolean,
): string {
  if (compaction === 'done') {
    return RESTARTED_TEXT;
  }
  if (compaction === null) {
    return hasPinChanges
      ? 'Session restarted: rule changes go with your next message'
      : 'Session restarted: rules already current';
  }
  return hasPinChanges
    ? `Session restarted. The compaction failed (${compaction}), so rule changes go with your next message`
    : `Session restarted. The compaction failed (${compaction}); rules already current`;
}

// A row reader's text as blocks.
function blocksOf(text: RowInstructions): readonly PinnedBlock[] {
  if (text === null || text === undefined) {
    return [];
  }
  return typeof text === 'string' ? [text] : text;
}

// The notice a row waiting on the harness labelled `harnessLabel` shows.
export function harnessWaitingText(harnessLabel: string): string {
  return `${harnessLabel} is not loaded. This session waits for it to load again.`;
}

// The error a send to a row waiting on its harness rejects with.
export function harnessRefusalText(harnessLabel: string): string {
  return `${harnessLabel} is not loaded. Send again once it is.`;
}

function missingProfileText(name: string, harnessLabel: string): string {
  return `Profile ${name} is not declared by ${harnessLabel}; add it back to resume this session.`;
}

function exitNoticeText(
  harnessLabel: string,
  code: number | null,
  error: string | null,
): string {
  const exitCode = code === null ? 'unknown' : String(code);
  const reason = error === null ? '' : `: ${error}`;
  return `${harnessLabel} stopped (exit code ${exitCode})${reason}. Your next message resumes this session.`;
}

// A harness numbers entry ids per process, so a row's later processes reuse
// its first process's ids; each start after the first gets its own prefix.
function rowEntryId(harnessEntryId: string, processStart: number): string {
  return processStart === 1
    ? harnessEntryId
    : `process-${processStart}:${harnessEntryId}`;
}

function rowEntryOf(entry: ChatEntry, processStart: number): ChatEntry {
  return { ...entry, id: rowEntryId(entry.id, processStart) };
}

// The launch values a process starts with, keyed by control id: the held
// value of the control whose role is `permissionMode` (a held mode narrows
// nothing, so a start passes it whoever set it), and each other control's
// confirmed pick.
function controlValuesOf(
  controls: readonly SessionControl[],
  confirmedPicks: ReadonlyMap<string, string>,
): Record<string, string> {
  const values: Record<string, string> = {};
  for (const control of controls) {
    const value =
      control.role === CONTROL_ROLES.permissionMode
        ? control.value
        : confirmedPicks.get(control.id);
    if (value !== null && value !== undefined) {
      values[control.id] = value;
    }
  }
  return values;
}

function isExitKnown(exit: ProcessExit | null): boolean {
  return exit === null || exit.code !== null || exit.error === null;
}

// The controls and confirmed picks a row opens with for a launch's `values`:
// none for no values; else the harness's start controls, each holding its
// value or null, and every value but the `permissionMode` role's as a confirmed pick, so
// `controlValuesOf` passes them all at each start. Throws on an id the harness
// does not declare; the harness checks the values.
function openingControlsOf(
  harness: AgentHarness,
  values: Readonly<Record<string, string>>,
): { controls: SessionControl[]; confirmedPicks: Record<string, string> } {
  const ids = Object.keys(values);
  if (ids.length === 0) {
    return { controls: [], confirmedPicks: {} };
  }
  const declared = harness.startControls();
  requireDeclaredControls(declared, values);
  return {
    controls: declared.map((control) => ({
      ...control,
      value: values[control.id] ?? null,
    })),
    confirmedPicks: Object.fromEntries(
      ids
        .filter(
          (id) =>
            declared.find((control) => control.id === id)?.role !==
            CONTROL_ROLES.permissionMode,
        )
        .map((id) => [id, values[id]]),
    ),
  };
}

// Throws naming the first id of `values` that `declared` holds no control
// for, and every id it holds.
function requireDeclaredControls(
  declared: readonly SessionControl[],
  values: Readonly<Record<string, string>>,
) {
  const declaredIds = declared.map((control) => control.id);
  const unknownId = Object.keys(values).find((id) => !declaredIds.includes(id));
  if (unknownId !== undefined) {
    throw new Error(
      `Unknown control "${unknownId}". Controls: ${declaredIds.join(', ')}.`,
    );
  }
}

// Throws the refusal of the first image of `message` chat would refuse to
// attach.
function requireAttachableImages(message: UserMessage) {
  for (const image of message.images) {
    const refusal = refusalOf(image.mediaType, image.data.length);
    if (refusal !== null) {
      throw new Error(refusal);
    }
  }
}

// `run.controls` without the ids the harness no longer declares, logging each
// one it drops.
function declaredControlValuesOf(
  run: AdoptRequest,
  harness: AgentHarness,
  log: PluginLog,
): Record<string, string> {
  const declaredIds = new Set(
    harness.startControls().map((control) => control.id),
  );
  const values: Record<string, string> = {};
  for (const [id, value] of Object.entries(run.controls)) {
    if (declaredIds.has(id)) {
      values[id] = value;
    } else {
      log(
        `session ${run.hostSessionId}: control "${id}" dropped, the harness no longer declares it`,
      );
    }
  }
  return values;
}

// The saved record `restore` would open an adopted run's row from: a first
// start that sent its message, with no turn running and nothing queued, its
// declared controls opened as a launch's.
function adoptedRecordOf(
  run: AdoptRequest,
  harness: AgentHarness | null,
  log: PluginLog,
): SavedSession {
  // A harness not registered yet declares no controls: the row opens with
  // none, and its launch controls still hold the run's.
  const { controls, confirmedPicks } =
    harness === null
      ? { controls: [], confirmedPicks: {} }
      : openingControlsOf(harness, declaredControlValuesOf(run, harness, log));
  return {
    hostSessionId: run.hostSessionId,
    projectDir: run.projectDir,
    harness: run.harness,
    profile: run.profile,
    sent: true,
    busy: false,
    titles: run.titles,
    processId: run.processId,
    queued: [],
    returned: [],
    launchControls: { ...run.controls },
    launchResume: false,
    launchHeadless: run.headless,
    controls,
    confirmedPicks,
    returnedDrops: [],
    activeMs: 0,
    rowId: run.rowId,
    unattended: run.unattended,
    permissions: 'default',
    isTitledAtLaunch: false,
    role: run.role,
    headless: run.headless,
    instructions: [...run.instructions],
    typed: [],
    owner: run.owner,
    unblockedAt: null,
    pins: NO_PINS,
    pastHostSessionIds: [],
    approvals: [],
    noteTurn: null,
    swap: null,
  };
}

function agentRoleOf(role: ResolvedRole | null): AgentStart['role'] {
  return role === null ? null : { name: role.name, folder: role.folder };
}

// Moves each pending pick whose control `controls` holds at the picked value
// into `confirmedPicks`.
function confirmPicks(
  controls: readonly SessionControl[],
  pendingPicks: Map<string, string>,
  confirmedPicks: Map<string, string>,
) {
  for (const control of controls) {
    const pick = pendingPicks.get(control.id);
    const isConfirmed = pick !== undefined && pick === control.value;
    if (isConfirmed) {
      pendingPicks.delete(control.id);
      confirmedPicks.set(control.id, pick);
    }
  }
}

// Drops the confirmed pick of each control `controls` holds no value for.
function dropPicksOfUnsetControls(
  controls: readonly SessionControl[],
  confirmedPicks: Map<string, string>,
) {
  for (const control of controls) {
    if (control.value === null) {
      confirmedPicks.delete(control.id);
    }
  }
}

// The message of a queued or returned row, its `mail`, `wholeText`, `byUser`
// and `approvals` kept.
function userMessageOf(held: OutgoingMessage): OutgoingMessage {
  const { text, images, mail, wholeText, byUser, approvals } = held;
  return {
    text,
    images,
    ...(mail === undefined ? {} : { mail }),
    ...(wholeText === undefined ? {} : { wholeText }),
    ...(byUser === true ? { byUser } : {}),
    ...(approvals === undefined ? {} : { approvals }),
  };
}

function withApprovals(
  saved: readonly PostedApproval[],
  posted: readonly PostedApproval[],
): readonly PostedApproval[] {
  const merged = [...saved];
  for (const approval of posted) {
    const isSaved = merged.some(
      (held) =>
        held.roundId === approval.roundId &&
        held.action === approval.action &&
        held.text === approval.text,
    );
    if (!isSaved) {
      merged.push(approval);
    }
  }
  return merged;
}

// For a dropped message chat holds no record of, from the harness's text: the
// box's message, its `rest` with its images, or null when nothing is left; its
// mail stays owed in the mailbox, which rebuilds its queue at start.
function droppedForBox(message: UserMessage): UserMessage | null {
  const { rest } = readMail(withoutCarriedText(message.text));
  const isEmpty = rest === '' && message.images.length === 0;
  return isEmpty ? null : { text: rest, images: message.images };
}

function rowOrderOf(session: HeldSession, row: QueuedMessage): number {
  const order = session.rowOrders.get(row.id);
  if (order === undefined) {
    throw new Error(`queued message ${row.id} has no write order`);
  }
  return order;
}

// A user entry a turn took in that its process has not received yet: its
// `received` or `notReceived` follows.
function isAwaitingReceipt(entry: ChatEntry): boolean {
  return entry.kind === 'user' && entry.delivery === 'sent';
}

function isUnsent(queued: QueuedMessage): boolean {
  return queued.sentEntryId === null;
}

function isHeldRow(queued: QueuedMessage): boolean {
  return queued.holdReason !== null;
}

function isHoldUp(session: HeldSession): boolean {
  return session.slots.queued().some(isHeldRow);
}

function setQueued(session: HeldSession, queued: QueuedMessage[]) {
  session.slots.setQueued(queued);
}

function shownActivity(held: HeldSession): ProcessActivity {
  return held.pending.size > 0 ? 'waiting' : held.harnessActivity;
}

type RunAttach = (
  session: HeldSession,
  attach: () => Promise<AgentProcess | null>,
) => Promise<AgentProcess | null>;

const attachAtOnce: RunAttach = (_session, attach) => attach();

function processEndReasonOf(
  isStopRequested: boolean,
  isCleanExit: boolean,
): ProcessEndReason {
  if (isStopRequested) {
    return 'stopped';
  }
  return isCleanExit ? 'clean' : 'crash';
}

function runningNoteTurnOf({ noteTurn }: HeldSession): NoteTurn | null {
  return noteTurn === null || noteTurn.isOver ? null : noteTurn;
}

// The `ephemeral` key a row's events carry: present only for an ephemeral row.
function ephemeralKeyOf(ephemeral: boolean): { ephemeral?: true } {
  return ephemeral ? { ephemeral: true } : {};
}

// `sent` as listeners and the saved file know it: the row's before a pending
// clear.
function reportedSent(session: HeldSession): boolean {
  return session.pendingClear?.sent ?? session.sent;
}

function savedApprovalsOf(session: HeldSession): readonly PostedApproval[] {
  return session.pendingClear?.approvals ?? session.approvals;
}

function pastHostSessionIdsOf(session: HeldSession): readonly string[] {
  return session.owned.session.info.pastSessionIds ?? [];
}

function backgroundCountOf(session: HeldSession, kind: BackgroundKind): number {
  return [...session.backgroundIds.values()].filter((held) => held === kind)
    .length;
}

const UNREAD_HISTORY_ID = 'history:unread';

// The session's record under `hostId`, its held host id.
function savedSessionOf(
  session: HeldSession,
  hostId: string,
  titles: SessionTitles,
  now: number,
): SavedSession {
  const { projectDir, harness, profile, activity, activeTime } =
    session.slots.info();
  const { swap } = session;
  const noteFrom = session.noteTurn?.from ?? session.noteTurnMark?.from ?? null;
  const carriedRowId =
    swap === null || swap.record === null ? null : swap.queuedId;
  return {
    hostSessionId: hostId,
    projectDir,
    harness,
    profile,
    sent: reportedSent(session),
    busy: activity !== 'idle' || session.unheldTurn !== null,
    titles,
    // A clear's fresh process runs a conversation other than `hostId`.
    processId: session.pendingClear === null ? session.processId : null,
    queued: [
      ...session.slots
        .queued()
        .filter(
          (row) =>
            isUnsent(row) && !carriesMail(row) && row.id !== carriedRowId,
        ),
      ...session.attachWaits,
    ].map(userMessageOf),
    returned: session.slots
      .returned()
      .filter((row) => !carriesMail(row))
      .map(userMessageOf),
    launchControls: session.launchControls,
    launchResume: session.launchResume,
    launchHeadless: session.launchHeadless,
    controls: session.slots.controls(),
    confirmedPicks: Object.fromEntries(session.confirmedPicks),
    returnedDrops: [...session.returnedDrops],
    activeMs: activeMsAt(activeTime, now),
    rowId: session.sessionId,
    unattended: session.unattended,
    permissions: session.permissions,
    isTitledAtLaunch: session.isTitledAtLaunch,
    role: session.role,
    headless: session.headless,
    instructions: [...session.instructions],
    typed: [...session.typed],
    owner: session.owner,
    unblockedAt: session.unblockedAt,
    pins: session.pins,
    pastHostSessionIds: [...pastHostSessionIdsOf(session)],
    approvals: [...savedApprovalsOf(session)],
    noteTurn: noteFrom === null ? null : { from: noteFrom },
    swap: swap?.record ?? null,
  };
}

// The first-message title held for a message, as `titleText` reads it: a pasted
// wall of text stays out of every state, and the row cuts it further. Trimming
// goes before the cap, so a message opening on a wall of blanks still keeps its
// text. Null when the message holds no title text.
const FIRST_MESSAGE_TITLE_CAP = 200;

function firstMessageTitleOf(text: string): string | null {
  const title = [...titleText(text)].slice(0, FIRST_MESSAGE_TITLE_CAP).join('');
  return title === '' ? null : title;
}

// Slash text runs a command, which may start a compaction.
function isSlashText(text: string): boolean {
  return text.trimStart().startsWith('/');
}

// What the agent gets for `message` led by `lead` and `prefixes`, a blank line
// between parts: `lead`, the texts of the prefixes without mail, then those
// with it, then MAIL_END_LINE when message text that is not mail follows mail,
// then the message's text. The harness sees no `mail` field.
function writtenMessageOf(
  message: UserMessage,
  prefixes: readonly SendPrefix[],
  lead: string,
): UserMessage {
  const plainTexts = prefixes
    .filter((prefix) => !carriesMail(prefix))
    .map(({ text }) => text);
  const mailTexts = prefixes.filter(carriesMail).map(({ text }) => text);
  const hasText = message.text !== '';
  const endsMail = mailTexts.length > 0 && !carriesMail(message) && hasText;
  const parts = [
    ...(lead === '' ? [] : [lead]),
    ...plainTexts,
    ...mailTexts,
    ...(endsMail ? [MAIL_END_LINE] : []),
    ...(hasText ? [message.text] : []),
  ];
  return { text: parts.join('\n\n'), images: message.images };
}

// Calls each prefix's `delivered` with `turn`, or `returned` for a null
// `turn`; one that throws is logged and stops none of the rest.
function tellPrefixes(
  prefixes: readonly SendPrefix[],
  turn: number | null,
  log: PluginLog,
) {
  const which = turn === null ? 'returned' : 'delivered';
  for (const prefix of prefixes) {
    try {
      if (turn === null) {
        prefix.returned?.();
      } else {
        prefix.delivered(turn);
      }
    } catch (error) {
      log(`send prefix ${which} threw: ${errorText(error)}`);
    }
  }
}

function swapStateOf(
  rowId: string,
  stage: SwapStage,
  record: SwapRecord | null,
  queuedId: string | null,
): SwapState {
  return {
    rowId,
    stage,
    record,
    queuedId,
    stopAsked: false,
    call: null,
    lead: '',
    goOnText: null,
    onFailed: null,
    first: null,
    firstEntryId: null,
    firstMessage: null,
    firstUsage: null,
    isUndoing: false,
    isStopped: false,
    oldEnd: null,
    newProcessStart: null,
    newEnd: null,
    tellSessionEnded: null,
  };
}

// A row's owner as a resume's rejection names it.
function ownerName(owner: string | null): string {
  return owner ?? 'no owner';
}

// The error sessions' `open` throws when another session holds `rowId`.
function isRowIdHeldError(error: unknown, rowId: string): boolean {
  return (
    error instanceof Error &&
    error.message === `Session ${rowId} is already open`
  );
}

// Chat's owned sessions: each one's agent process while it runs, its chat
// entries, controls and commands, the activity it shows, the permission
// requests waiting on the user, the messages queued behind its running turn
// or its compaction, the compaction running and the send gates that start
// one, the send prefix texts that lead each write starting a turn, and the
// messages written to the agent it has not taken in yet;
// the folder's saved sessions it can resume; and
// the open sessions it saves across a relaunch, re-attaching to each process
// the session host still runs, as it does when a harness that left registers
// again. A session's state lives in the slots
// (`session.slots`), which creation clears of the rows an earlier run left,
// and `send` carries only the moment a row rests.
export function createChatSessions(deps: ChatSessionsDeps): ChatSessions {
  const { sessions, send, log } = deps;
  // Insertion order is open order, the sidebar's order for chat's rows.
  const held = new Map<string, HeldSession>();
  // Row id → host session id of every session open in the app, owned or not.
  const openHostIds = new Map<string, string>();
  // Host session id → the id of the last process chat knew to run that
  // conversation, from each report, attach and restored record, so `resume`
  // finds a process still running whatever its id starts with. It lives one
  // chat run: after a reload, a process no saved record names is found by its
  // id's `<host id>-` prefix alone.
  const processIdsOfHost = new Map<string, string>();
  // Every started process until its `ended`, held or closed.
  const running = new Set<AgentProcess>();
  // Row id of the last row chat holds that was selected.
  let selectedRowId: string | null = null;
  const attachQueue = createAttachQueue(attachRankOf);
  // Saving waits for the restore, so no save overwrites the saved records
  // before they are read; it stops for good at `detachAll`.
  let isRestored = false;
  let isDetached = false;
  let isQuit = false;
  // Resolved, then replaced, each time a pending history may have turned
  // readable or a row's process become known; a `loadHistoryWhenReadable` or
  // `settled` call takes it before each try, so a change that lands while the
  // try runs still sends it round again.
  let historyChance = Promise.withResolvers<void>();
  // A list the host refused (not started, a dropped link) may answer once the
  // host connects again.
  const hostConnection = deps.sessionHost.onConnected(() => {
    historyMayBeReadable();
    void checkUnheldTurns();
  });
  // Each blocked row's reset time.
  const blockResets = createBlockResets({
    clock: deps.clock,
    timers: deps.timers,
    reset(sessionId) {
      const session = held.get(sessionId);
      if (session !== undefined) {
        unblock(session, 'its limit reset');
      }
    },
  });
  const loginRetries = createLoginRetries();
  // The one timer that wakes the waiting history reads after a refused list,
  // since a reply timeout on a link that stays up brings no connect; null while
  // no try saw a refusal since it last fired.
  let hostListRetry: number | null = null;
  // The one timer of the checks on unheld turns; null while no row needs one.
  let unheldCheck: number | null = null;
  let hasCheckedUnheld = false;
  // Records the restore skipped that hold queued or returned messages, saved
  // unchanged so the next app start tries them again.
  let skippedRecords: SavedSession[] = [];
  // A restart keeps a plugin's slots: a row the restore does not open again
  // would stay in them.
  deps.slots.dropKept();
  // One object per `addInstructions` call, in registration order.
  const instructionRegistrations = new Set<{
    text: string;
    omittedWhenTitled: boolean;
  }>();
  // One object per `addRowInstructions` call, in registration order.
  const rowInstructionReaders = new Set<{ read: RowInstructionsReader }>();
  const instructionListeners = createListeners<void>();
  const roleListeners = createListeners<{
    sessionId: string;
    role: string | null;
  }>();
  // One object per `addSendGate` call, in registration order.
  const sendGateRegistrations = new Set<SendGateRegistration>();
  // Chat's own changed-pins reader first, then one object per `addSendPrefix`
  // call, in registration order.
  const sendPrefixReaders = new Set<{ read: SendPrefixReader }>([
    { read: ({ rowId }) => pinsPrefixOf(rowId) },
  ]);
  // One object per `addRestartCompactGate` call still registered.
  const restartCompactGates = new Set<{ gate: RestartCompactGate }>();
  const restartGates = new Set<{ gate: RestartGate }>();
  // One object per `addChatOnly` call still registered.
  const chatOnlyReaders = new Set<{ read: ChatOnlyReader }>();
  // One object per `addIdleCompactThreshold` call, in registration order.
  const idleCompactRegistrations = new Set<{ read: () => number | null }>();
  const compactionDeadlineRegistrations = new Set<{
    read: () => number | null;
  }>();
  // One object per `addResumeSection` call, in registration order.
  const resumeSectionRegistrations = new Set<{ section: ResumeSection }>();

  // A row whose harness has not reported a host id yet is left out: a start
  // that fails leaves no record. An ephemeral row is left out, and when it is
  // selected the saved selection is null.
  function snapshot(): SavedSessions {
    const now = deps.clock.now();
    const records = [...held.values()].flatMap((session) =>
      session.hostId === null || session.ephemeral
        ? []
        : [
            savedSessionOf(
              session,
              session.hostId,
              sessions.titles(session.sessionId) ?? NO_TITLES,
              now,
            ),
          ],
    );
    const selected =
      selectedRowId === null ? undefined : held.get(selectedRowId);
    const selectedHostSessionId =
      selected === undefined || selected.ephemeral ? null : selected.hostId;
    return {
      sessions: [...records, ...skippedRecords],
      selectedHostSessionId,
    };
  }

  function saveOrThrow(): Promise<void> {
    if (!isRestored) {
      return Promise.reject(new Error('the saved sessions are not read yet'));
    }
    if (isDetached) {
      return Promise.reject(new Error('chat is stopping'));
    }
    return deps.saved.save(snapshot());
  }

  function writeSaved(): Promise<void> {
    if (!isRestored || isDetached) {
      return Promise.resolve();
    }
    return saveOrThrow().catch((error: unknown) =>
      log(`open sessions not saved: ${errorText(error)}`),
    );
  }

  function save() {
    void writeSaved();
  }

  // Held, and `processStart` is its running process, until `detachAll`.
  function isLive(session: HeldSession, processStart: number): boolean {
    return (
      !isDetached &&
      held.get(session.sessionId) === session &&
      session.slots.info().running &&
      session.processStarts === processStart
    );
  }

  // The harness reports the turn running.
  function isTurnRunning(session: HeldSession): boolean {
    return session.slots.info().running && session.harnessActivity !== 'idle';
  }

  // A message sent now queues rather than being written.
  function waits(session: HeldSession): boolean {
    return (
      isTurnRunning(session) ||
      session.slots.info().compaction !== null ||
      isHoldUp(session) ||
      session.sendWait !== null ||
      session.noteTurn !== null ||
      isSwappingOrRecovering(session) ||
      isRestartStarting(session)
    );
  }

  function isSwapping(session: HeldSession): boolean {
    return session.swap !== null && session.swap.stage !== 'done';
  }

  function isRecovering(session: HeldSession): boolean {
    return (
      session.swap?.stage === 'recovering' || session.noteTurnMark !== null
    );
  }

  function isSwappingOrRecovering(session: HeldSession): boolean {
    return isSwapping(session) || isRecovering(session);
  }

  function isAwaitingSwapTurn(session: HeldSession): boolean {
    return session.swap?.stage === 'written';
  }

  // A restart runs and its compaction has not begun, so nothing writes ahead
  // of it.
  function isRestartStarting(session: HeldSession): boolean {
    return session.restart?.stage === 'starting';
  }

  // The row is not at an idle point a restart may run at.
  function isBusyForRestart(session: HeldSession): boolean {
    return isTurnBusyForRestart(session) || hasWorkOutsideTurn(session);
  }

  function isTurnBusyForRestart(session: HeldSession): boolean {
    return session.sendWait !== null || isTurnWorkRunning(session);
  }

  // A turn, a note turn, a swap or a compaction runs or is asked for, an
  // attach or a resting start runs, or a message written is not taken in yet; a restart
  // waiting on it alone holds the queue.
  function isTurnWorkRunning(session: HeldSession): boolean {
    return (
      isProcessWorking(session) ||
      session.attaching !== null ||
      session.restingStart !== null
    );
  }

  function isProcessWorking(session: HeldSession): boolean {
    const { compaction } = session.slots.info();
    const isCompacting =
      (compaction !== null && !isOwnRestartTrigger(compaction.trigger)) ||
      session.compactionReason !== null;
    const hasWriteNotTakenIn =
      session.writtenMessages.size > 0 ||
      session.slots.queued().some((row) => !isUnsent(row));
    return (
      isTurnRunning(session) ||
      isCompacting ||
      session.noteTurn !== null ||
      isSwappingOrRecovering(session) ||
      hasWriteNotTakenIn
    );
  }

  // Background work (subagents, tasks) runs or a permission card waits, which
  // a restart's swap would kill or strand; a restart waiting on it, with a
  // turn or without, lets queued messages go.
  function hasWorkOutsideTurn(session: HeldSession): boolean {
    return session.backgroundIds.size > 0 || session.pending.size > 0;
  }

  function restartFactsOf(sessionId: string): RestartFacts | null {
    const session = held.get(sessionId);
    if (
      session === undefined ||
      session.hostId === null ||
      session.pendingClear !== null ||
      session.ephemeral
    ) {
      return null;
    }
    const { hostId } = session;
    const { harness, projectDir } = session.slots.info();
    const modelControl = session.slots
      .controls()
      .find((control) => control.role === CONTROL_ROLES.model);
    return {
      hostSessionId: hostId,
      harness,
      profileDir: session.processProfileDir,
      projectDir,
      role: session.role,
      model: modelControl?.value ?? null,
      isUnattended: session.unattended,
      hosts: [...deps.carried.chainOf(hostId).map(({ from }) => from), hostId],
      approvals: session.approvals,
      busy: {
        turn:
          isProcessWorking(session) ||
          session.attaching !== null ||
          (session.restingStart !== null && session.sendWait === null),
        subagents: backgroundCountOf(session, 'subagent'),
        background: backgroundCountOf(session, 'task'),
        pendingPrompt: session.pending.size > 0,
      },
    };
  }

  // The session's held state while its process runs, or null after logging
  // that the call was ignored.
  function liveFor(method: string, sessionId: string): HeldSession | null {
    const session = held.get(sessionId) ?? null;
    if (session === null) {
      log(`${method} for unknown session ${sessionId} ignored`);
      return null;
    }
    if (!session.slots.info().running) {
      log(`${method} for resting session ${sessionId} ignored`);
      return null;
    }
    return session;
  }

  function attachedProcessFor(
    method: string,
    sessionId: string,
  ): AgentProcess | null {
    const session = liveFor(method, sessionId);
    if (session === null) {
      return null;
    }
    if (session.attaching !== null || session.process === null) {
      log(`${method} for session ${sessionId} with no process ignored`);
      return null;
    }
    return session.process;
  }

  // The session's next app notice, numbered and stamped now.
  function nextNotice(
    session: HeldSession,
    text: string,
    tone: 'info' | 'error',
  ): Extract<ChatEntry, { kind: 'notice' }> {
    session.noticeCount += 1;
    return {
      kind: 'notice',
      id: `app-notice-${session.noticeCount}`,
      at: deps.clock.now(),
      text,
      tone,
      raw: [],
    };
  }

  function addNotice(
    session: HeldSession,
    text: string,
    tone: 'info' | 'error',
  ) {
    session.slots.putEntry(nextNotice(session, text, tone));
  }

  // A notice answering a command the user typed, drawn whatever turn it lands
  // in.
  function addAnswer(
    session: HeldSession,
    text: string,
    tone: 'info' | 'error',
  ) {
    const notice = nextNotice(session, text, tone);
    session.slots.putEntry({ ...notice, answersUser: true });
  }

  // Sets or ends what blocks the row, and the timer of its reset with it.
  function setBlocked(session: HeldSession, blocked: TurnBlock | null) {
    if (session.slots.info().blocked === blocked) {
      return;
    }
    session.slots.setInfo({ blocked });
    blockResets.set(session.sessionId, blocked?.resetsAt ?? null);
  }

  // A replayed refusal whose reset has passed, or whose block already ended,
  // blocks nothing. A live one past the reset it names waits on the user. The
  // mail still queued goes back to the mailbox, so no idle writes it.
  function turnBlocked(
    session: HeldSession,
    event: Extract<AgentEvent, { type: 'turnBlocked' }>,
    isReplayed: boolean,
  ) {
    const { block } = event;
    const now = deps.clock.now();
    const isPastReset =
      block.resetsAt !== null && isResetOver(block.resetsAt, now);
    const hasEnded =
      isPastReset ||
      (session.unblockedAt !== null && event.at <= session.unblockedAt);
    if (isReplayed && hasEnded) {
      return;
    }
    const blocked = isPastReset ? { ...block, resetsAt: null } : block;
    setBlocked(session, blocked);
    tellLoginRetriesOfRefusal(session, event);
    log(`${session.sessionId} blocked (${blocked.reason}): ${blocked.message}`);
    if (!isReplayed) {
      addNotice(session, blockNoticeText(blocked, now), 'info');
      returnUnsent(session, carriesMail);
    }
  }

  function tellLoginRetriesOfRefusal(
    session: HeldSession,
    event: Extract<AgentEvent, { type: 'turnBlocked' }>,
  ) {
    if (event.block.reason === 'signIn') {
      loginRetries.refused(session.sessionId, event.at);
    } else {
      loginRetries.forget(session.sessionId);
    }
  }

  // Whether `message` is mail the row takes none of while its turns are
  // refused: its follower settles null, and the mailbox owes it again.
  function refusesMail(session: HeldSession, message: UserMessage): boolean {
    return session.slots.info().blocked !== null && carriesMail(message);
  }

  // Ends the row's block with no turn of its own, and says so.
  function unblock(session: HeldSession, why: string) {
    const { blocked } = session.slots.info();
    if (blocked === null) {
      return;
    }
    session.unblockedAt = deps.clock.now();
    setBlocked(session, null);
    save();
    log(`${session.sessionId} unblocked: ${why}`);
    deps.emit('unblocked', {
      sessionId: session.sessionId,
      reason: blocked.reason,
    });
  }

  function isSignedOutOf(session: HeldSession, profileDir: string): boolean {
    const isRefusedForSignIn =
      session.slots.info().blocked?.reason === 'signIn';
    return isRefusedForSignIn && session.processProfileDir === profileDir;
  }

  // The user's own message or send of the row's queue, before anything is
  // written.
  function userSent(session: HeldSession) {
    loginRetries.forget(session.sessionId);
    setBlocked(session, null);
    deps.emit('userSent', { sessionId: session.sessionId });
  }

  // The row's conversation may no longer hold what was sent into it, so each
  // mail row still waiting goes out whole.
  function contextReset(session: HeldSession, isNewConversation: boolean) {
    const queued = session.slots.queued();
    const isStale = (row: QueuedMessage) =>
      isUnsent(row) && row.wholeText !== undefined;
    if (queued.some(isStale)) {
      setQueued(
        session,
        queued.map((row) =>
          isStale(row) ? { ...row, text: row.wholeText ?? row.text } : row,
        ),
      );
    }
    deps.emit('contextReset', {
      sessionId: session.sessionId,
      isNewConversation,
    });
  }

  function markTurnFinished(session: HeldSession) {
    const { sessionId, projectDir } = session.slots.info();
    const label = sessions.label(sessionId) ?? path.basename(projectDir);
    sessions.mark(sessionId, {
      text: `Turn finished in ${label}`,
      action: 'read it',
    });
  }

  // Keeps the ids of the subagents and background tasks still running, so a
  // turn that ends while any runs marks nothing.
  function trackBackground(session: HeldSession, event: AgentEvent) {
    const ids = session.backgroundIds;
    if (event.type === 'agentSpawned' && !ids.has(event.agentId)) {
      ids.set(event.agentId, 'subagent');
    }
    if (event.type === 'taskStarted' && !ids.has(event.taskId)) {
      ids.set(event.taskId, 'task');
    }
    if (event.type === 'agentFinished') {
      ids.delete(event.agentId);
    }
    if (event.type === 'taskFinished') {
      ids.delete(event.taskId);
    }
    if (event.type === 'sessionEnded') {
      ids.clear();
    }
    writeBackground(session);
  }

  function clearBackground(session: HeldSession) {
    session.backgroundIds.clear();
    writeBackground(session);
  }

  // Writes the count of background work only when it changed.
  function writeBackground(session: HeldSession) {
    const background = session.backgroundIds.size;
    if (background === session.slots.info().background) {
      return;
    }
    session.slots.setInfo({ background });
    updateActiveTime(session);
  }

  // Starts or stops the session's clock after a change to its activity or
  // background count; writes and saves only when the clock changed. A replay
  // moves neither: a held attach's end settles the clock once, and a failed
  // attach leaves it paused.
  function updateActiveTime(session: HeldSession) {
    if (session.replay.isReplaying) {
      return;
    }
    const now = deps.clock.now();
    const info = session.slots.info();
    const current = info.activeTime;
    const next = isWorkRunning(info)
      ? startActiveTime(current, now)
      : stopActiveTime(current, now);
    if (next === current) {
      return;
    }
    session.slots.setInfo({ activeTime: next });
    save();
  }

  // Each crossing from idle of a process counts once in the app run: a live
  // one always, and a replayed one only past the crossings of that process
  // already counted.
  function countsCrossing(session: HeldSession, isReplayed: boolean): boolean {
    const processId = session.processId ?? '';
    const counted = session.crossingsCountedOf.get(processId) ?? 0;
    if (isReplayed) {
      session.replayedCrossings += 1;
      if (session.replayedCrossings <= counted) {
        return false;
      }
    }
    session.crossingsCountedOf.set(processId, counted + 1);
    return true;
  }

  // Steps a user's interrupt's hold on the queued rows with the harness's
  // `activity`; true while it holds. The idle ending the interrupted turn
  // keeps it, and so does the idle ending a stretch that ran only an app
  // compaction; the idle ending a stretch in which the agent ran a turn ends
  // it. A send ends it too (`sendSettled`).
  function isQueueHeldAt(
    session: HeldSession,
    activity: ProcessActivity,
  ): boolean {
    const hold = session.interruptHold;
    if (hold === null) {
      return false;
    }
    if (activity !== 'idle') {
      if (hold === 'held') {
        session.interruptHold = 'agentTurn';
      }
      return true;
    }
    if (hold === 'agentTurn' && !session.isOnlyAppCompaction) {
      session.interruptHold = null;
      return false;
    }
    session.interruptHold = 'held';
    return true;
  }

  // The `turnFinished` mail fields of the turn ending now, read from the
  // entries since the row's last turn end, which this end then becomes.
  function readTurnEnd(
    session: HeldSession,
  ): Pick<
    ChatMainEvents['turnFinished'],
    'mailOnly' | 'mailTurnReply' | 'mailIds'
  > {
    const entries = session.slots.entries();
    const since = session.lastFinishedEntryId;
    session.lastFinishedEntryId = entries.at(-1)?.id ?? null;
    return {
      mailOnly: tookInMailOnly(entries, since),
      mailTurnReply: mailTurnReply(entries, since),
      mailIds: mailTakenIn(entries, since),
    };
  }

  // A replayed turn's end marks nothing, since it ended while the app was
  // closed, and neither does one `stopAll` caused, an idle with a hold up, whose
  // row is still to go out, the end of a stretch that ran only an app
  // compaction, a turn mail alone started on a chat-only row, or
  // any turn of an unattended row or a row with an owner. A
  // live turn that starts with no write since idle and no compaction takes the
  // owed send prefix texts. A crossing from idle that `countsCrossing` counts
  // numbers the row's next turn. A stretch's end, replayed included, that ran
  // more than an app compaction marks the process as having ended a turn.
  function updateActivity(session: HeldSession, isReplayed = false) {
    const previous = session.slots.info().activity;
    const activity = shownActivity(session);
    if (activity === previous) {
      return;
    }
    session.slots.setInfo({ activity });
    const { sessionId } = session;
    updateActiveTime(session);
    const turnFinished = activity === 'idle' && previous !== 'idle';
    const turnStarted = activity !== 'idle' && previous === 'idle';
    // Read before the emit: a `turnFinished` listener may start the next
    // stretch's compaction.
    const ranATurn = !isHoldUp(session) && !session.isOnlyAppCompaction;
    // A turn the agent starts on its own can join the compaction's stretch.
    const compactionOnly =
      turnFinished &&
      session.isOnlyAppCompaction &&
      !mainAgentWorked(session.slots.entries(), session.lastFinishedEntryId);
    const turnEnd = turnFinished ? readTurnEnd(session) : null;
    const mailOnly = turnEnd?.mailOnly ?? false;
    if (turnFinished) {
      const isFirstEndedTurn =
        !session.isOnlyAppCompaction && !session.slots.info().endedTurn;
      if (isFirstEndedTurn) {
        session.slots.setInfo({ endedTurn: true });
      }
      session.isOnlyAppCompaction = false;
      session.wroteSinceIdle = false;
    }
    if (turnStarted && countsCrossing(session, isReplayed)) {
      session.turnCount += 1;
    }
    if (turnStarted) {
      session.isTurnStopped = false;
    }
    if (turnStarted && !isReplayed) {
      deps.emit('turnStarted', { sessionId, turn: session.turnCount });
      settleReviewsAwaitingTurn(session, session.turnCount);
      const isAgentsOwnTurn =
        !session.wroteSinceIdle &&
        session.slots.info().compaction === null &&
        !session.isOnlyAppCompaction;
      if (isAgentsOwnTurn) {
        sendPrefixIntoTurn(session);
      }
    }
    if (turnEnd !== null && !isReplayed) {
      deps.emit('turnFinished', {
        sessionId,
        how: 'idle',
        turn: session.turnCount,
        stopped: session.isTurnStopped,
        compactionOnly,
        ...turnEnd,
      });
    }
    const userIsElsewhere =
      !deps.window.isFocused() || deps.selectedSessionId() !== sessionId;
    const workIsOver = session.backgroundIds.size === 0;
    const isTheTurnsOwnEnd = !isReplayed && !session.isStopRequested;
    const isHiddenMailTurn = mailOnly && session.slots.info().chatOnly;
    if (
      turnFinished &&
      userIsElsewhere &&
      workIsOver &&
      isTheTurnsOwnEnd &&
      ranATurn &&
      !isHiddenMailTurn &&
      !session.unattended &&
      session.owner === null
    ) {
      markTurnFinished(session);
    }
    if (turnFinished || turnStarted) {
      save();
    }
  }

  // A resting session runs no turn, so it shows idle; unlike a turn going
  // idle, its exit marks nothing, and a crossing outside a replay fires
  // `turnFinished` as `rested`.
  function showRestingIdle(session: HeldSession) {
    session.harnessActivity = 'idle';
    if (session.slots.info().activity === 'idle') {
      return;
    }
    session.wroteSinceIdle = false;
    session.slots.setInfo({ activity: 'idle' });
    updateActiveTime(session);
    const turnEnd = readTurnEnd(session);
    if (!session.replay.isReplaying) {
      deps.emit('turnFinished', {
        sessionId: session.sessionId,
        how: 'rested',
        turn: session.turnCount,
        stopped: false,
        compactionOnly: false,
        ...turnEnd,
      });
    }
  }

  // Hands `decision` to the request `requestId` of the row's `processStart`th
  // process, once a running attach has settled; nothing when the row has moved
  // on to a later process.
  function answerRequest(
    session: HeldSession,
    processStart: number,
    requestId: string,
    decision: PermissionDecision,
  ) {
    void afterAttach(session, () => {
      if (session.processStarts === processStart) {
        session.process?.answerPermission(requestId, decision);
      }
    });
  }

  // Puts messages in `chat.returned`, without their written-by mark and their
  // approvals, for the page to place in the box. Each stays in the slot and the
  // row's record until the page reports it placed: with no page to hear the
  // write, the page reads it at mount.
  function returnToBox(
    session: HeldSession,
    messages: readonly OutgoingMessage[],
  ) {
    if (messages.length === 0) {
      return;
    }
    const returned = messages.map((message): ReturnedMessage => {
      session.returnedCount += 1;
      const { approvals: _approvals, ...typedMessage } = userMessageOf(message);
      return {
        ...typedMessage,
        text: withoutMark(message.text),
        id: `returned-${session.returnedCount}`,
      };
    });
    session.slots.setReturned([...session.slots.returned(), ...returned]);
    save();
  }

  // Returns messages the row did not take in to the box; one carrying mail
  // goes nowhere, since the mailbox owes it again.
  function returnMessages(
    session: HeldSession,
    messages: readonly OutgoingMessage[],
  ) {
    returnToBox(
      session,
      messages.filter((message) => !carriesMail(message)),
    );
  }

  // Whether any reader still registered says the row is chat-only; a reader
  // that throws counts as false.
  function chatOnlyOf(rowId: string): boolean {
    for (const { read } of chatOnlyReaders) {
      try {
        if (read({ rowId })) {
          return true;
        }
      } catch (error) {
        log(`chat-only reader threw: ${errorText(error)}`);
      }
    }
    return false;
  }

  // Asks the readers about every held row, writing `chat.session` only for a
  // row whose answer changed.
  function refreshChatOnly() {
    for (const session of held.values()) {
      const chatOnly = chatOnlyOf(session.sessionId);
      if (chatOnly !== session.slots.info().chatOnly) {
        session.slots.setInfo({ chatOnly });
      }
    }
  }

  // Empties the queue and the written messages, and returns every message they
  // held, as `returnHeld` does.
  function returnAllHeld(session: HeldSession) {
    returnHeld(session, session.slots.queued());
  }

  // Empties the written messages and takes the queued `rows` out of the
  // queue, and returns every message they held in the order written, as
  // `returnMessages` does, rows sent now or not, each written one without its
  // send prefix texts, which go back to their owners; writes nothing when
  // both are empty. The `sendForReview` calls following them settle null, and
  // their messages return nowhere: the user holds the round.
  function returnHeld(session: HeldSession, rows: readonly QueuedMessage[]) {
    const written = [...session.writtenMessages];
    session.writtenMessages.clear();
    const heldMessages: WrittenMessage[] = [];
    for (const [entryId, message] of written) {
      if (!settleReviewNotTakenIn(session, entryId)) {
        heldMessages.push(message);
      }
    }
    for (const row of rows) {
      const isIntoTurn = isIntoTurnRow(session, row);
      const isReviewed = settleReviewNotTakenIn(
        session,
        row.sentEntryId ?? row.id,
      );
      if (!isIntoTurn && !isReviewed) {
        const order = rowOrderOf(session, row);
        heldMessages.push({ message: userMessageOf(row), order });
      }
      session.rowOrders.delete(row.id);
      session.intoTurnRowIds.delete(row.id);
    }
    if (rows.length > 0) {
      setQueued(
        session,
        session.slots.queued().filter((row) => !rows.includes(row)),
      );
      save();
    }
    const messages = heldMessages
      .toSorted((a, b) => a.order - b.order)
      .map((each) => each.message);
    returnMessages(session, messages);
  }

  // Forgets the written messages and the sent rows of a process that may still
  // take them in, as a relaunch forgets them, and settles null the follower of
  // each of its entries, whose ids the row's next process reuses. Unsent rows
  // stay queued with their followers, but for one carrying mail, which leaves
  // the queue as `returnAllHeld` takes it: the mailbox owes that mail again,
  // unless a replay or the saved conversation shows it was taken in.
  function forgetWritten(session: HeldSession) {
    session.writtenMessages.clear();
    session.isAnsweredMailUnread = true;
    settleWrittenReviews(session);
    const queued = session.slots.queued();
    const isForgotten = (row: QueuedMessage) =>
      !isUnsent(row) || carriesMail(row);
    const forgotten = queued.filter(isForgotten);
    if (forgotten.length === 0) {
      return;
    }
    for (const row of forgotten) {
      session.rowOrders.delete(row.id);
      session.intoTurnRowIds.delete(row.id);
      settleReviewNotTakenIn(session, row.sentEntryId ?? row.id);
    }
    setQueued(
      session,
      queued.filter((row) => !isForgotten(row)),
    );
    save();
  }

  // Lets go of the row's process. While a swap's record holds the message
  // written, the row recovers, or a replay can still return what the
  // process dropped (the attach replaying now, or a later attach of the
  // process left running on the session host as the row's unheld process,
  // which `restDetached` keeps only for a settled host id with no clear or
  // carried start pending), `forgetWritten` forgets its written messages and sent rows,
  // which that replay returns, and its unsent mail rows; a follower of an
  // unsent row it keeps, or of a message waiting on the next turn, still waits.
  // Otherwise no replay can: every held message returns now, as
  // `returnAllHeld` does, and every `sendForReview` call still waiting settles
  // null. Either way every `sendIntoTurn` call still waiting settles false.
  function letGoOfProcess(session: HeldSession) {
    const isHeldByRecord = isSwapping(session) && session.swap?.record !== null;
    const isReplayable =
      isHeldByRecord ||
      isRecovering(session) ||
      session.replay.isReplaying ||
      session.unheldProcessId !== null;
    if (isReplayable) {
      forgetWritten(session);
    } else {
      returnAllHeld(session);
      settleEveryReview(session);
    }
    settleEveryIntoTurn(session);
  }

  // Lets go of the process a restart ends: the written messages and sent rows
  // it never took in return as `returnHeld` returns them, the unsent rows stay
  // queued with the `sendForReview` calls following them, every `sendIntoTurn`
  // call still waiting settles false, and every follower of a written entry,
  // whose id the new process reuses, or waiting on a turn settles null.
  function letGoForRestart(session: HeldSession) {
    returnHeld(
      session,
      session.slots.queued().filter((row) => !isUnsent(row)),
    );
    settleWrittenReviews(session);
    settleEveryIntoTurn(session);
    settleReviewsAwaitingTurn(session, null);
  }

  // Takes every row not sent now that `isReturned` picks out of the queue and
  // returns its message as `returnMessages` does, oldest first; writes nothing
  // when there is none. Each row's follower settles null, and a
  // `sendForReview` call's message goes back to its caller alone, never to the
  // box.
  function returnUnsent(
    session: HeldSession,
    isReturned: (row: QueuedMessage) => boolean = () => true,
  ) {
    const queued = session.slots.queued();
    const unsent = queued.filter((row) => isUnsent(row) && isReturned(row));
    if (unsent.length === 0) {
      return;
    }
    const boxed: QueuedMessage[] = [];
    for (const row of unsent) {
      session.rowOrders.delete(row.id);
      if (!settleReviewNotTakenIn(session, row.id)) {
        boxed.push(row);
      }
    }
    setQueued(
      session,
      queued.filter((row) => !unsent.includes(row)),
    );
    save();
    returnMessages(session, boxed);
  }

  // Writes the oldest queued message not sent now to the agent, led by the
  // send prefix texts; false when none is queued, a hold is up, a gate waits, a
  // compaction, a note turn or a swap runs, a restart starts, or the write
  // throws, which puts it back at its place.
  function writeNextQueued(session: HeldSession): boolean {
    const isBlocked =
      isHoldUp(session) ||
      session.sendWait !== null ||
      session.slots.info().compaction !== null ||
      session.noteTurn !== null ||
      isSwappingOrRecovering(session) ||
      isRestartStarting(session);
    if (isBlocked) {
      return false;
    }
    const queued = session.slots.queued();
    const index = queued.findIndex(isUnsent);
    if (index === -1) {
      return false;
    }
    const next = queued[index];
    try {
      writeQueuedRow(session, next);
    } catch (error) {
      log(`queued message ${next.id} not sent: ${errorText(error)}`);
      return false;
    }
    tellTypedWritten(session, next);
    return true;
  }

  function writeQueuedRow(
    session: HeldSession,
    row: QueuedMessage,
    lead = '',
  ): string {
    const queued = session.slots.queued();
    const index = queued.indexOf(row);
    setQueued(
      session,
      queued.filter(({ id }) => id !== row.id),
    );
    save();
    let entryId: string;
    try {
      entryId = deliverStartingTurn(
        session,
        userMessageOf(row),
        rowOrderOf(session, row),
        session.reviewWaiters.get(row.id) ?? null,
        true,
        lead,
      );
    } catch (error) {
      const restored = [...session.slots.queued()];
      restored.splice(index, 0, row);
      setQueued(session, restored);
      save();
      throw error;
    }
    session.rowOrders.delete(row.id);
    session.reviewWaiters.delete(row.id);
    return entryId;
  }

  // Writes the row's message and marks it with the entry id the write
  // returned; false when the write throws, which leaves it unsent. While a
  // turn runs it asks the agent to take the message in now, unless it writes
  // the app's text into the turn (`isIntoTurn`), which titles nothing. It
  // writes plainly during a compaction, so the compaction is not cut short;
  // for slash text, which may start one (`/compact`); behind a plainly written
  // message the agent has not taken in, which a `now` message would run ahead
  // of (claude-stream.md § Send now); and on a harness that does not declare
  // `midTurnSend`, or is not registered, where the message waits for the
  // turn's end.
  function writeRowNow(
    session: HeldSession,
    row: QueuedMessage,
    isIntoTurn = false,
  ): boolean {
    const info = session.slots.info();
    const takesMidTurnSend =
      deps.harnesses.get(info.harness)?.info().capabilities.midTurnSend ===
      true;
    const isNow =
      !isIntoTurn &&
      isTurnRunning(session) &&
      info.compaction === null &&
      !isSlashText(row.text) &&
      !hasPlainWriteWaiting(session) &&
      takesMidTurnSend;
    let sentEntryId: string;
    try {
      sentEntryId = deliver(
        session,
        userMessageOf(row),
        isNow,
        [],
        !isIntoTurn,
      );
    } catch (error) {
      log(`queued message ${row.id} not sent: ${errorText(error)}`);
      return false;
    }
    if (isNow) {
      session.sentNowIds.add(sentEntryId);
    }
    const sentRow = { ...row, sentEntryId };
    setQueued(
      session,
      session.slots
        .queued()
        .map((queued) => (queued.id === row.id ? sentRow : queued)),
    );
    rekeyReview(session, row.id, sentEntryId);
    tellTypedWritten(session, row);
    return true;
  }

  function hasPlainWriteWaiting(session: HeldSession): boolean {
    return (
      session.writtenMessages.size > 0 ||
      session.slots
        .queued()
        .some(
          (queued) =>
            queued.sentEntryId !== null &&
            !session.sentNowIds.has(queued.sentEntryId),
        )
    );
  }

  function setCompaction(
    session: HeldSession,
    compaction: SessionCompaction | null,
  ) {
    session.slots.setInfo({ compaction });
  }

  // Forgets the session's compaction and any hold's reason; writes `compaction`
  // only when one ran. A note turn's deadline outlives a compaction inside it.
  function forgetCompaction(session: HeldSession) {
    session.compactionReason = null;
    if (runningNoteTurnOf(session) === null) {
      clearCompactionDeadline(session);
    }
    if (session.slots.info().compaction !== null) {
      setCompaction(session, null);
    }
  }

  // Forgets the compaction of a process chat is letting go of, whose own
  // `compactionEnded` fails `isLive`, and emits its end in that one's place;
  // a null `profileDir`, a row that never ran a process, emits nothing, and
  // neither does an own restart's step, which ran no compaction.
  function clearCompaction(session: HeldSession, profileDir: string | null) {
    const compactionRunning = session.slots.info().compaction;
    const { hostId } = session;
    forgetCompaction(session);
    if (
      compactionRunning === null ||
      isOwnRestartTrigger(compactionRunning.trigger) ||
      hostId === null ||
      profileDir === null
    ) {
      return;
    }
    deps.emit('agentEvent', {
      sessionId: session.sessionId,
      profileDir,
      hostSessionId: hostId,
      event: {
        type: 'compactionEnded',
        at: deps.clock.now(),
        trigger: compactionRunning.trigger,
        outcome: 'interrupted',
        beforeTokens: null,
        durationMs: null,
      },
      replayed: false,
    });
  }

  // Makes the held row an ordinary unsent row at its place; returns its id, or
  // null with no hold up.
  function releaseHeldRow(session: HeldSession): string | null {
    const queued = session.slots.queued();
    const row = queued.find(isHeldRow);
    if (row === undefined) {
      return null;
    }
    const released = { ...row, holdReason: null };
    setQueued(
      session,
      queued.map((queuedRow) =>
        queuedRow.id === row.id ? released : queuedRow,
      ),
    );
    save();
    return row.id;
  }

  function compactionStarted(
    session: HeldSession,
    event: Extract<AgentEvent, { type: 'compactionStarted' }>,
  ) {
    setCompaction(session, {
      trigger: event.trigger,
      reason: event.trigger === 'app' ? session.compactionReason : null,
      startedAt: event.at,
    });
    const mayArm =
      session.compactionDeadline === null &&
      runningNoteTurnOf(session) === null;
    if (mayArm) {
      armCompactionDeadline(session);
    }
  }

  // A replayed end acts on nothing that already happened: the attach's end
  // drains the queue.
  function compactionEnded(
    session: HeldSession,
    outcome: Extract<AgentEvent, { type: 'compactionEnded' }>['outcome'],
    isReplaying: boolean,
  ) {
    const { sessionId } = session;
    const isRestartCompaction = session.restart?.stage === 'compacting';
    forgetCompaction(session);
    const releasedId = releaseHeldRow(session);
    if (releasedId !== null) {
      log(`held message ${releasedId} released in ${sessionId} (${outcome})`);
    }
    if (!isReplaying && outcome === 'done') {
      session.pins = pinsAtCompaction(session.pins);
      session.pinCompactions += 1;
      save();
    }
    if (isRestartCompaction && !isReplaying) {
      finishRestart(session, outcome);
    }
    if (!isReplaying) {
      letQueueGo(session);
    }
  }

  // A stopped process takes no more. A restart waiting runs in place of the
  // queue's next write, unless only work outside the turn keeps it waiting.
  function letQueueGo(session: HeldSession) {
    const writesNext =
      session.slots.info().running &&
      !session.isStopRequested &&
      session.interruptHold === null &&
      session.harnessActivity === 'idle';
    if (writesNext && !runPendingRestart(session)) {
      writeNextQueued(session);
    }
  }

  // A hold whose process goes idle with no compaction running has no end coming:
  // its row becomes an ordinary one, a later `compactionEnded` finds no hold, and
  // its reason and deadline go, so neither holds a restart nor interrupts a
  // later turn.
  function releaseHoldWithNoCompaction(session: HeldSession) {
    forgetCompaction(session);
    const releasedId = releaseHeldRow(session);
    log(
      `held message ${releasedId} released in ${session.sessionId}: idle with no compaction`,
    );
  }

  // Interrupts the process so the running compaction ends and the held row and
  // those behind it go out.
  function skipCompaction(session: HeldSession, options?: InterruptOptions) {
    clearCompactionDeadline(session);
    session.process?.interrupt(options);
    log(`skipping the compaction in ${session.sessionId}`);
  }

  // The agent took in the message written under `entryId`: a sent row for it
  // leaves the queue, and a written message is held no longer. A `sendIntoTurn`
  // call waiting on it settles once the process received it or never will: an
  // entry `sent` settles nothing, `received` settles true, and any other false,
  // since a harness reporting no lifecycle gives the entry at the write, which
  // confirms nothing. Its follower settles then, as `takeInReview` says.
  function takeIn(session: HeldSession, entry: ChatEntry) {
    session.writtenMessages.delete(entry.id);
    if (!isAwaitingReceipt(entry)) {
      const isReceived = entry.kind === 'user' && entry.delivery === 'received';
      settleIntoTurn(session, entry.id, isReceived);
      takeInReview(session, entry);
    }
    dropSentRow(session, entry.id);
  }

  function noteReplayedMail(
    session: HeldSession,
    entryId: string,
    text: string,
    delivery: UserDelivery | null,
  ) {
    const ids = mailIdsIn(withoutCarriedText(text));
    if (ids.length === 0) {
      return;
    }
    if (delivery === 'sent') {
      waitForReplayedMail(session, entryId, ids);
      return;
    }
    if (delivery === 'received') {
      takeRecordedMail(session, ids);
    }
    settleWaitingMail(session, entryId);
  }

  function waitForReplayedMail(
    session: HeldSession,
    entryId: string,
    ids: readonly number[],
  ) {
    if (session.waitingMail.has(entryId)) {
      return;
    }
    const { promise, resolve } = Promise.withResolvers<void>();
    session.waitingMail.set(entryId, { ids, settled: promise });
    const follower = trackerOf([], () => {
      session.waitingMail.delete(entryId);
      resolve();
    });
    followReview(session, entryId, follower);
    takeOutMailRows(
      session,
      (row) => row.mail?.some(({ id }) => ids.includes(id)) === true,
    );
  }

  function settleWaitingMail(session: HeldSession, entryId: string) {
    if (session.waitingMail.has(entryId)) {
      settleReviewNotTakenIn(session, entryId);
    }
  }

  function waitsForMail(
    session: HeldSession,
    ids: readonly number[],
  ): Promise<void>[] {
    return [...session.waitingMail.values()]
      .filter((waiting) => waiting.ids.some((id) => ids.includes(id)))
      .map(({ settled }) => settled);
  }

  function mailFoundIn(
    session: HeldSession,
    message: OutgoingMessage,
  ): Promise<unknown> | null {
    takeAnsweredIn(session, message.text);
    const taken = takenMailOf(session, message);
    const ids = message.mail?.map(({ id }) => id) ?? [];
    const settling = waitsForMail(session, ids);
    if (taken.length === 0 && settling.length === 0) {
      return null;
    }
    if (taken.length > 0) {
      tellMailTaken(session, taken);
    }
    return Promise.all(settling);
  }

  async function readAnsweredMail(
    session: HeldSession,
    harness: AgentHarness,
    profile: HarnessProfile,
  ): Promise<void> {
    if (!session.isAnsweredMailUnread) {
      return;
    }
    session.answeredMailRead ??= takeAnsweredMail(
      session,
      harness,
      profile,
    ).finally(() => {
      session.answeredMailRead = null;
      session.isAnsweredMailUnread = false;
    });
    await session.answeredMailRead;
  }

  async function takeAnsweredMail(
    session: HeldSession,
    harness: AgentHarness,
    profile: HarnessProfile,
  ) {
    const { sessionId, hostId } = session;
    if (hostId === null || !reportedSent(session)) {
      return;
    }
    try {
      const texts = await harness.answeredMessages(
        hostId,
        session.slots.info().projectDir,
        profileDirOf(profile),
      );
      const isStale =
        isDetached || isClosedOrCleared(session, sessionId, hostId);
      if (!isStale) {
        session.answeredMail = texts.flatMap(
          (text) => readMail(withoutCarriedText(text)).mail,
        );
        for (const row of session.slots.queued().filter(isUnsent)) {
          takeAnsweredIn(session, row.text);
        }
      }
    } catch (error) {
      log(
        `answered mail of session ${sessionId} not read: ${errorText(error)}`,
      );
    }
  }

  function takeAnsweredIn(session: HeldSession, text: string) {
    const ids = readMail(text)
      .mail.filter(({ header, body }) =>
        session.answeredMail.some(
          (answered) =>
            isSameJson(answered.header, header) &&
            (answered.body === body || answered.body.startsWith(`${body}\n\n`)),
        ),
      )
      .map(({ header }) => header.id);
    takeRecordedMail(session, ids);
  }

  // Settles the `sendIntoTurn` call waiting on `entryId`, if any.
  function settleIntoTurn(
    session: HeldSession,
    entryId: string,
    isQueued: boolean,
  ) {
    const settle = session.intoTurnWaiters.get(entryId);
    if (settle !== undefined) {
      session.intoTurnWaiters.delete(entryId);
      settle(isQueued);
    }
  }

  // Settles every `sendIntoTurn` call still waiting as not queued.
  function settleEveryIntoTurn(session: HeldSession) {
    const settles = [...session.intoTurnWaiters.values()];
    session.intoTurnWaiters.clear();
    for (const settle of settles) {
      settle(false);
    }
  }

  // `review` follows the queued row or the written entry under `key`.
  function followReview(
    session: HeldSession,
    key: string,
    review: ReviewCall | null,
  ) {
    if (review === null) {
      return;
    }
    review.isFollowed = true;
    session.reviewWaiters.set(key, review);
  }

  // The `sendForReview` call following the queued row `rowId`, if any, follows
  // the entry `entryId` its write returned.
  function rekeyReview(session: HeldSession, rowId: string, entryId: string) {
    const review = session.reviewWaiters.get(rowId);
    if (review !== undefined) {
      session.reviewWaiters.delete(rowId);
      session.reviewWaiters.set(entryId, review);
    }
  }

  // Settles `review` with `turn`: taken in, its prefixes hear `delivered` with
  // it; null, `returned`.
  function settleReview(review: ReviewCall, turn: number | null) {
    tellPrefixes(review.prefixes, turn, log);
    review.settle(turn);
  }

  // The follower of `key`, if any, settles null; true when it was a
  // `sendForReview` call's, whose message then returns nowhere.
  function settleReviewNotTakenIn(session: HeldSession, key: string): boolean {
    const review = session.reviewWaiters.get(key);
    if (review === undefined) {
      return false;
    }
    session.reviewWaiters.delete(key);
    settleReview(review, null);
    return review.holdsRound;
  }

  // Every follower of a written entry settles null, and those of unsent rows
  // wait on.
  function settleWrittenReviews(session: HeldSession) {
    const unsentIds = new Set(
      session.slots
        .queued()
        .filter(isUnsent)
        .map((row) => row.id),
    );
    const entryIds = [...session.reviewWaiters.keys()].filter(
      (key) => !unsentIds.has(key),
    );
    for (const entryId of entryIds) {
      settleReviewNotTakenIn(session, entryId);
    }
  }

  // Every follower of the row still waiting settles null.
  function settleEveryReview(session: HeldSession) {
    const reviews = [
      ...session.reviewWaiters.values(),
      ...session.reviewsAwaitingTurn,
    ];
    session.reviewWaiters.clear();
    session.reviewsAwaitingTurn = [];
    for (const review of reviews) {
      settleReview(review, null);
    }
  }

  // The followers waiting on a turn settle with `turn` (`settleReview`).
  function settleReviewsAwaitingTurn(
    session: HeldSession,
    turn: number | null,
  ) {
    const reviews = session.reviewsAwaitingTurn;
    session.reviewsAwaitingTurn = [];
    for (const review of reviews) {
      settleReview(review, turn);
    }
  }

  // The follower of `entry`, if any: a message the shown turn's process
  // received settles with that turn, one with no delivery or received at idle
  // waits for the next turn, and one the model never got settles null, unless a
  // swap wrote it, whose undo writes it again.
  function takeInReview(session: HeldSession, entry: ChatEntry) {
    const review = session.reviewWaiters.get(entry.id);
    if (review === undefined || entry.kind !== 'user') {
      return;
    }
    if (entry.delivery === 'notReceived' && isAwaitingSwapTurn(session)) {
      return;
    }
    session.reviewWaiters.delete(entry.id);
    if (entry.delivery === 'notReceived') {
      settleReview(review, null);
      return;
    }
    const isReceivedInTheShownTurn =
      entry.delivery === 'received' && session.slots.info().activity !== 'idle';
    if (isReceivedInTheShownTurn) {
      settleReview(review, session.turnCount);
      return;
    }
    session.reviewsAwaitingTurn.push(review);
  }

  function isIntoTurnRow(session: HeldSession, row: QueuedMessage): boolean {
    return session.intoTurnRowIds.has(row.id);
  }

  // The row sent now under `entryId`, if any, leaves the queue for good.
  function dropSentRow(session: HeldSession, entryId: string) {
    const queued = session.slots.queued();
    const sent = queued.find((row) => row.sentEntryId === entryId);
    if (sent !== undefined) {
      session.rowOrders.delete(sent.id);
      session.intoTurnRowIds.delete(sent.id);
      setQueued(
        session,
        queued.filter((row) => row.id !== sent.id),
      );
      save();
    }
  }

  // The agent dropped `message`, written under `entryId`, without taking it in:
  // its sent row leaves the queue, and it returns once per process, as
  // `returnMessages` does, as its written record or its sent row holds it,
  // without its send prefix texts; its follower settles null. It returns
  // nowhere when `sendIntoTurn` wrote it, or when a `sendForReview` call
  // followed it: the user holds the round. A message written before a relaunch
  // or a re-attach has neither here, so it goes back as `droppedForBox` reads
  // the harness's text.
  function returnDropped(
    session: HeldSession,
    entryId: string,
    message: UserMessage,
  ) {
    const sentRow = session.slots
      .queued()
      .find((row) => row.sentEntryId === entryId);
    const isIntoTurn = sentRow !== undefined && isIntoTurnRow(session, sentRow);
    settleIntoTurn(session, entryId, false);
    const isReviewed = settleReviewNotTakenIn(session, entryId);
    if (isIntoTurn) {
      session.intoTurnRowIds.delete(sentRow.id);
      dropSentRow(session, entryId);
      log(`message ${entryId} sent into the turn dropped: never taken in`);
      return;
    }
    if (session.returnedDrops.has(entryId)) {
      log(`dropped message ${entryId} already returned`);
      return;
    }
    session.returnedDrops.add(entryId);
    const written = session.writtenMessages.get(entryId);
    session.writtenMessages.delete(entryId);
    const returned =
      written?.message ??
      (sentRow === undefined ? droppedForBox(message) : userMessageOf(sentRow));
    dropSentRow(session, entryId);
    if (isReviewed) {
      log(`sent message ${entryId} dropped: its review went to the user`);
    } else if (returned === null || carriesMail(returned)) {
      log(`sent message ${entryId} dropped: it held only mail`);
    } else {
      returnMessages(session, [returned]);
      log(`sent message ${entryId} returned: never taken in`);
    }
  }

  // The slots close first, so every later event for the session writes no slot
  // and fails `isLive`; its queue goes with them, returned nowhere. Every
  // `hostSessionIdSettled` still waiting rejects, and a restart waiting or
  // running ends, as a swap does: no process goes on with the row, so a process
  // either is ending reports its `sessionEnded` when it arrives.
  function drop(session: HeldSession) {
    blockResets.set(session.sessionId, null);
    loginRetries.forget(session.sessionId);
    session.slots.close();
    held.delete(session.sessionId);
    updateUnheldCheck();
    historyMayBeReadable();
    clearCompactionDeadline(session);
    stopNoteTurn(session);
    endNoteTurn(session);
    dropSendWait(session);
    forgetRestart(session);
    const { swap } = session;
    clearSwap(session, 'stopped');
    swap?.tellSessionEnded?.();
    session.restartedProcessStart = null;
    session.pending.clear();
    settleEveryIntoTurn(session);
    settleEveryReview(session);
    rejectHostIdWaiters(
      session,
      `session ${session.sessionId} closed before its harness reported a session id`,
    );
  }

  // Rejects every `hostSessionIdSettled` call waiting on the row with `text`.
  function rejectHostIdWaiters(session: HeldSession, text: string) {
    const error = new Error(text);
    for (const waiter of session.hostIdWaiters.splice(0)) {
      waiter.reject(error);
    }
  }

  // Runs before the owned session ends: a resting row's titles end with it. A
  // row whose harness never reported a host id fired no `sessionOpened`, so it
  // fires no `sessionClosed`.
  function fireSessionClosed(session: HeldSession, reason: SessionCloseReason) {
    const { sessionId, projectDir, profile } = session.slots.info();
    const { hostId } = session;
    if (hostId === null) {
      return;
    }
    const unfinishedFrom = isSwapping(session)
      ? session.swap?.record?.from
      : undefined;
    deps.emit('sessionClosed', {
      sessionId,
      hostSessionId: unfinishedFrom ?? hostId,
      projectDir,
      profile,
      titles: sessions.titles(sessionId) ?? NO_TITLES,
      sent: reportedSent(session),
      headless: session.headless,
      reason,
      ...ephemeralKeyOf(session.ephemeral),
    });
  }

  // The harness emits `ended` before `end()` resolves, so the exit is known here.
  function logCloseExit(session: HeldSession) {
    const { sessionId } = session;
    if (session.exit === null) {
      log(`session ${sessionId} closed; no exit reported`);
      return;
    }
    const { code, error } = session.exit;
    log(
      `session ${sessionId} closed (code ${code}${error === null ? '' : `, error: ${error}`})`,
    );
  }

  // The events of the row's `processStart`th process, started or attached
  // under `profileDir` on the harness labelled `harnessLabel`;
  // `started.process` is that process once the harness's `start` returns or
  // its `attach` settles. While `replay.isReplaying` holds, events
  // show the session's state and act on nothing that already happened. A
  // permission request shows as a waiting card, pending by its row entry id
  // until chat answers it or its answered entry arrives; an unattended row
  // denies it at once and shows only the answered entry. The process's reported
  // session id comes before its other events, and a live one moves the row to
  // it (`adoptHostId`).
  function processEvents(
    session: HeldSession,
    processStart: number,
    started: { process: AgentProcess | null },
    profileDir: string,
    harnessLabel: string,
    replay: { isReplaying: boolean },
  ): AgentProcessEvents {
    const { sessionId } = session;
    // This process's own host id: a clear or a swap moves the row to a new one
    // while this process still ends.
    let hostSessionId = session.isCarriedStart ? null : session.hostId;
    return {
      sessionId(id) {
        hostSessionId = id;
        if (isLive(session, processStart)) {
          adoptHostId(session, id, profileDir);
        }
      },
      entry(entry) {
        if (!isLive(session, processStart)) {
          return;
        }
        if (replay.isReplaying) {
          beginMarkedNoteTurn(session, entry);
        }
        session.noteTurn?.entry(entry);
        if (
          runningNoteTurnOf(session) !== null &&
          entry.kind !== 'compaction'
        ) {
          return;
        }
        if (replay.isReplaying && isInNoteSpan(session, entry)) {
          return;
        }
        const rowEntry = rowEntryOf(entry, processStart);
        if (session.swap !== null && isFirstMessage(rowEntry)) {
          noteFirstMessage(session.swap, rowEntry, processStart);
        }
        const shownEntry = withoutCarriedEntry(rowEntry);
        if (shownEntry !== null) {
          session.slots.putEntry(shownEntry);
        }
        const mayShowMail =
          replay.isReplaying || session.waitingMail.has(entry.id);
        if (entry.kind === 'user' && mayShowMail) {
          noteReplayedMail(session, entry.id, entry.text, entry.delivery);
        }
        takeIn(session, entry);
        if (entry.kind === 'user') {
          settleTitleCandidate(session, entry.id, entry.delivery);
        }
        noteBashCommand(session, entry, replay.isReplaying);
        const isAnsweredCard =
          entry.kind === 'permission' && entry.answer !== null;
        if (isAnsweredCard && session.pending.delete(rowEntry.id)) {
          updateActivity(session, replay.isReplaying);
          if (!replay.isReplaying) {
            runPendingRestartAtIdle(session);
          }
        }
      },
      permission(request) {
        if (!isLive(session, processStart)) {
          return;
        }
        const requestId = request.entry.id;
        const noteTurn = runningNoteTurnOf(session);
        if (noteTurn !== null) {
          answerRequest(session, processStart, requestId, {
            allowed: false,
            reason: NOTE_TURN_DENIAL_REASON,
          });
          noteTurn.fail(
            `it asked for permission to use ${request.entry.toolName}`,
          );
          return;
        }
        if (session.unattended) {
          answerRequest(session, processStart, requestId, {
            allowed: false,
            reason: UNATTENDED_REASON,
          });
          return;
        }
        const card = rowEntryOf(request.entry, processStart);
        session.slots.putEntry(card);
        session.pending.set(card.id, { processStart, requestId });
        updateActivity(session, replay.isReplaying);
      },
      controls(controls, typed = {}) {
        if (isLive(session, processStart)) {
          confirmPicks(controls, session.pendingPicks, session.confirmedPicks);
          dropPicksOfUnsetControls(controls, session.confirmedPicks);
          for (const [id, value] of Object.entries(typed)) {
            session.confirmedPicks.set(id, value);
            session.pendingPicks.delete(id);
          }
          session.slots.setControls(controls);
          save();
        }
      },
      pid(pid) {
        if (isLive(session, processStart)) {
          session.slots.setInfo({ pid });
        }
      },
      activity(activity) {
        if (!isLive(session, processStart)) {
          return;
        }
        const noteTurn = runningNoteTurnOf(session);
        if (noteTurn !== null) {
          if (session.noteTurnMark !== null) {
            session.noteTurnMark.isWorking = activity !== 'idle';
          }
          noteTurn.activity(activity);
          return;
        }
        if (activity !== 'idle' && session.harnessActivity === 'idle') {
          session.workStarts += 1;
        }
        const isHiddenBySwap =
          isSwapping(session) &&
          !isAwaitingSwapTurn(session) &&
          !isRecovering(session);
        if (isHiddenBySwap) {
          session.harnessActivity = activity;
          return;
        }
        // A queued message starts the next turn, so the session shows no idle
        // in between and the turn-finished mark waits for the last one. A
        // stopped process takes no more, and an idle while a user's interrupt
        // holds the queue writes nothing. A restart waiting writes nothing
        // ahead of it and runs once the idle is shown, after its
        // `turnFinished`; the turn ends at this idle, so one waiting only on
        // work outside the turn lets the queue write.
        const isHeldByInterrupt = isQueueHeldAt(session, activity);
        const isLiveIdle =
          !replay.isReplaying &&
          !session.isStopRequested &&
          activity === 'idle';
        const writesNext = isLiveIdle && !isHeldByInterrupt;
        // A fresh process's first idle can precede `compact`'s working stretch.
        const isHoldStranded =
          writesNext &&
          session.harnessActivity !== 'idle' &&
          isHoldUp(session) &&
          session.slots.info().compaction === null;
        if (isHoldStranded) {
          releaseHoldWithNoCompaction(session);
        }
        const isQueueHeldByRestart =
          session.restart?.stage === 'pending' && !hasWorkOutsideTurn(session);
        const asksGates = writesNext && session.asksGatesAtIdle;
        const writesWithNoGate =
          writesNext && !isQueueHeldByRestart && !asksGates;
        if (writesWithNoGate && writeNextQueued(session)) {
          return;
        }
        session.harnessActivity = activity;
        updateActivity(session, replay.isReplaying);
        if (isLiveIdle) {
          restartAtIdle(session, processStart);
        }
        if (asksGates) {
          session.asksGatesAtIdle = false;
          writeFirstQueued(session);
        }
      },
      commands(commands) {
        if (
          !isLive(session, processStart) ||
          isSameJson(session.slots.commands(), commands)
        ) {
          return;
        }
        session.slots.setCommands([...commands]);
      },
      planUsage(update) {
        if (isLive(session, processStart) && !replay.isReplaying) {
          deps.emit('planUsage', { profileDir, update });
        }
      },
      agentEvent(event) {
        const report = () => {
          if (hostSessionId === null) {
            return;
          }
          deps.emit('agentEvent', {
            sessionId,
            profileDir,
            hostSessionId,
            event,
            // The replay's fold emits no `sessionEnded`, so one here is a real
            // exit.
            replayed: replay.isReplaying && event.type !== 'sessionEnded',
          });
        };
        const isSwapsNewProcess =
          session.swap?.newProcessStart === processStart;
        const isHeldBySwap =
          isSwapsNewProcess &&
          isSwapping(session) &&
          event.type === 'sessionEnded' &&
          !isDetached;
        if (isHeldBySwap && session.swap !== null) {
          session.swap.tellSessionEnded = report;
          return;
        }
        // A closed row's process still ends, and its log and roster close on
        // its `sessionEnded`. A process a restart or a swap ended ends no
        // session: the row's next process goes on with it.
        const endsTheSession =
          event.type === 'sessionEnded' &&
          !isDetached &&
          session.restartedProcessStart !== processStart;
        const isLiveEvent = isLive(session, processStart);
        const isEndedNotesRefusal =
          replay.isReplaying &&
          event.type === 'turnBlocked' &&
          session.noteTurn?.endedAt === event.at;
        const eventsNoteTurn = isEndedNotesRefusal
          ? session.noteTurn
          : runningNoteTurnOf(session);
        const noteTurn = isLiveEvent ? eventsNoteTurn : null;
        // A replayed call too, so a subagent's call from while the app was
        // closed still reads as that subagent's.
        if (isLiveEvent && event.type === 'toolStarted') {
          deps.toolCallers.noteToolStarted(
            sessionId,
            event.toolUseId,
            event.agentId,
          );
        }
        const isHidden =
          noteTurn !== null && !NOTE_TURN_REPORTED_EVENTS.has(event.type);
        const isReported = (isLiveEvent || endsTheSession) && !isHidden;
        if (isReported) {
          report();
        }
        if (isLiveEvent) {
          trackBackground(session, event);
          if (noteTurn === null && event.type === 'fileWritten') {
            noteWorktree(session, event.path);
          }
        }
        const endsALiveTurn =
          isLiveEvent && noteTurn === null && event.type === 'turnEnded';
        // The end of an app compaction alone says nothing of the row's turns:
        // its `compactionEnded` ends the block once it is done. A replay cannot
        // tell that end apart, so it ends the block until the next refusal.
        if (endsALiveTurn && !session.isOnlyAppCompaction) {
          loginRetries.turnEnded(sessionId, event.at);
          setBlocked(session, null);
        }
        const isSwapRefused =
          isLiveEvent &&
          isAwaitingSwapTurn(session) &&
          event.type === 'turnBlocked';
        if (noteTurn !== null && event.type === 'turnBlocked') {
          tellLoginRetriesOfRefusal(session, event);
        } else if (isSwapRefused) {
          tellLoginRetriesOfRefusal(session, event);
          void undoSwap(
            session,
            `its turn was refused: ${event.block.message}`,
          );
        } else if (isLiveEvent && event.type === 'turnBlocked') {
          turnBlocked(session, event, replay.isReplaying);
        }
        if (endsALiveTurn && !replay.isReplaying) {
          readBranch(session);
          readWorktreeRoots(session);
        }
        if (isLiveEvent && event.type === 'compactionStarted') {
          compactionStarted(session, event);
        }
        if (isLiveEvent && event.type === 'compactionEnded') {
          if (event.outcome === 'done') {
            loginRetries.compacted(sessionId, event.at);
            setBlocked(session, null);
            contextReset(session, false);
          }
          compactionEnded(session, event.outcome, replay.isReplaying);
        }
        const isLiveNow = isLiveEvent && !replay.isReplaying;
        if (isLiveNow && event.type === 'usage') {
          completeAfterTokens(session, event);
        } else if (isLiveEvent && event.type === 'usage') {
          noteFirstUsage(session, event);
        }
        if (isLiveNow && event.type === 'turnStarted' && noteTurn === null) {
          harnessTurnStarted(session);
        }
        const endsReplayedTurn =
          replay.isReplaying && event.type === 'turnEnded';
        if (noteTurn !== null && endsReplayedTurn) {
          endReplayedNoteTurn(session, noteTurn, event.at);
        } else {
          noteTurn?.event(event);
        }
      },
      // The agent queued a written message: a `sendIntoTurn` call waiting on it
      // settles.
      messageQueued(entryId) {
        if (isLive(session, processStart)) {
          settleIntoTurn(session, entryId, true);
        }
      },
      // Returns a written message the agent let go without taking it in; one a
      // swap wrote undoes the swap instead, or its recovery sends it again.
      messageDropped(entryId, message) {
        if (!isLive(session, processStart)) {
          return;
        }
        settleWaitingMail(session, entryId);
        const isNotePrompt =
          session.noteTurn !== null || session.noteTurnMark !== null;
        if (isNotePrompt) {
          session.noteTurn?.fail('its prompt was dropped');
          session.returnedDrops.add(entryId);
          save();
          return;
        }
        session.interruptsNextTurn = false;
        session.titleCandidates.delete(entryId);
        const isSentAgain =
          isRecovering(session) && isFirstMessageText(message.text);
        if (isAwaitingSwapTurn(session)) {
          void undoSwap(session, 'its first message was dropped');
        } else if (!isSentAgain) {
          returnDropped(session, entryId, message);
        }
      },
      messageKept(_entryId, message) {
        const ids = mailIdsIn(withoutCarriedText(message.text));
        if (isLive(session, processStart) && ids.length > 0) {
          deps.emit('mailKept', { sessionId, ids });
        }
      },
      messageWaiting(entryId, message) {
        if (isLive(session, processStart)) {
          noteReplayedMail(session, entryId, message.text, 'sent');
        }
      },
      ended({ code, error }) {
        // A close drops the row before its process ends, so the exit is
        // recorded for the row's latest process whether or not it is live.
        if (session.processStarts === processStart) {
          session.exit = { code, error };
        }
        if (session.replaced?.processStart === processStart) {
          session.replaced.exit = { code, error };
        }
        if (started.process !== null) {
          running.delete(started.process);
        }
        if (!isLive(session, processStart)) {
          return;
        }
        if (isRecovering(session)) {
          restInRecovery(session, { code, error });
          return;
        }
        const { swap } = session;
        const isNewProcessOfSwap =
          swap?.stage === 'starting' || swap?.stage === 'written';
        if (swap !== null && isNewProcessOfSwap) {
          swap.newEnd = { code, error };
          session.process = null;
          session.slots.setInfo({ pid: null });
          void undoSwap(
            session,
            `its process ended (code ${code})${error === null ? '' : `: ${error}`}`,
          );
          return;
        }
        if (isSwapping(session)) {
          clearSwap(session, 'stopped');
        }
        restEnded(
          session,
          { code, error },
          harnessLabel,
          hostSessionId,
          replay.isReplaying,
        );
      },
    };
  }

  function noteFirstMessage(
    swap: SwapState,
    entry: FirstMessage,
    processStart: number,
  ) {
    if (swap.stage !== 'recovering') {
      swap.firstEntryId = entry.id;
    } else if (swap.newProcessStart === processStart) {
      swap.firstEntryId = entry.id;
      swap.firstMessage = entry;
    }
  }

  function noteFirstUsage(session: HeldSession, event: UsageAgentEvent) {
    const { swap } = session;
    const isCounted =
      event.agentId === MAIN_AGENT_ID && event.contextTokens > 0;
    const isAwaited =
      swap?.stage === 'recovering' &&
      swap.firstMessage !== null &&
      swap.firstUsage === null;
    if (isCounted && isAwaited) {
      swap.firstUsage = event;
    }
  }

  function isInNoteSpan({ hostId }: HeldSession, { at }: ChatEntry): boolean {
    const spans = hostId === null ? [] : deps.carried.noteSpansOf(hostId);
    return isInSpan(spans, at);
  }

  function beginMarkedNoteTurn(session: HeldSession, entry: ChatEntry) {
    const { noteTurnMark: mark, sessionId } = session;
    const isPrompt =
      mark !== null &&
      session.noteTurn === null &&
      entry.kind === 'user' &&
      entry.at >= mark.from;
    if (!isPrompt) {
      return;
    }
    const { replay } = session;
    const turn = createNoteTurn({
      from: mark.from,
      now: () => (replay.isReplaying ? -Infinity : deps.clock.now()),
      interrupt() {
        if (session.process !== null) {
          interruptNoteTurn(sessionId, session.process);
        }
      },
    });
    session.noteTurn = turn;
    mark.isWorking = session.harnessActivity !== 'idle';
    turn.activity(session.harnessActivity);
    session.harnessActivity = 'idle';
    updateActivity(session, true);
  }

  function endReplayedNoteTurn(
    session: HeldSession,
    turn: NoteTurn,
    at: number,
  ) {
    turn.endAt(at);
    if (session.noteTurnMark !== null) {
      session.noteTurnMark.isWorking = false;
    }
  }

  function restInRecovery(session: HeldSession, { code, error }: ProcessExit) {
    const { sessionId } = session;
    log(`session ${sessionId} ended while it recovers (code ${code})`);
    if (error !== null) {
      log(`session ${sessionId} failed: ${error}`);
    }
    session.slots.setInfo({ running: false, pid: null });
    session.process = null;
    forgetCompaction(session);
    session.pending.clear();
    letGoOfProcess(session);
    clearBackground(session);
    showRestingIdle(session);
    session.noteTurn?.processEnded();
    save();
    updateUnheldCheck();
  }

  function restEnded(
    session: HeldSession,
    { code, error }: ProcessExit,
    harnessLabel: string,
    hostSessionId: string | null,
    isReplaying: boolean,
  ) {
    const { sessionId } = session;
    endNoteTurn(session);
    dropSendWait(session);
    log(`session ${sessionId} ended (code ${code})`);
    if (error !== null) {
      log(`session ${sessionId} failed: ${error}`);
    }
    // The row and its state stay, resting, until the user closes the row.
    // The harness ended any running compaction before `sessionEnded`.
    session.slots.setInfo({ running: false, pid: null });
    session.process = null;
    session.finishedSwap = null;
    forgetCompaction(session);
    const isRestartDropped = session.restart?.stage === 'pending';
    forgetRestart(session);
    // The process sent each waiting card's cancelled entry before `ended`.
    session.pending.clear();
    if (session.hostId === null || session.pendingClear !== null) {
      rejectHostIdWaiters(
        session,
        `session ${sessionId} ended before its harness reported a session id`,
      );
    }
    letGoOfProcess(session);
    const isCleanExit = code === 0 && error === null;
    addExitNotice(session, { code, error }, harnessLabel);
    if (isRestartDropped) {
      addAnswer(session, RESTART_DROPPED_TEXT, 'info');
    }
    send('sessionRested', { sessionId, error });
    clearBackground(session);
    showRestingIdle(session);
    save();
    if (!isReplaying && hostSessionId !== null) {
      deps.emit('processEnded', {
        sessionId,
        hostSessionId,
        reason: processEndReasonOf(session.isStopRequested, isCleanExit),
        code,
        error,
        ...ephemeralKeyOf(session.ephemeral),
      });
    }
  }

  function addExitNotice(
    session: HeldSession,
    { code, error }: ProcessExit,
    harnessLabel: string,
  ) {
    if (session.isStopRequested) {
      addNotice(session, STOPPED_TEXT, 'info');
      session.slots.setInfo({ userStopped: true });
      return;
    }
    const isCleanExit = code === 0 && error === null;
    addNotice(
      session,
      exitNoticeText(harnessLabel, code, error),
      isCleanExit ? 'info' : 'error',
    );
  }

  // The harness the row runs on; throws naming it when it is not registered.
  const harnessOfRow = (session: HeldSession) =>
    requireHarness(deps.harnesses, session.slots.info().harness);

  // The row's profile as `harness` declares it; throws naming it when the
  // harness does not.
  const profileOfRow = (session: HeldSession, harness: AgentHarness) =>
    requireProfile(
      deps.harnesses.profilesOf(harness.id),
      session.slots.info().profile,
    );

  function profileDirOf(profile: HarnessProfile): string {
    return profile.configDir;
  }

  // Opens the row for `opening.hostId` on the harness `harnessId` as `options`
  // says, gives it each title `opening.titles` holds, and holds its state,
  // resting, with `entries`. `profileDir` is null when the harness is not
  // registered or does not declare the profile; such a row emits no
  // `sessionOpened`. A null `opening.hostId` opens a row
  // for a new conversation, whose `sessionOpened` waits for its harness's
  // report (`adoptHostId`).
  function openRow(
    projectDir: string,
    harnessId: string,
    profileName: string,
    profileDir: string | null,
    opening: {
      hostId: string | null;
      entries: ChatEntry[];
      sent: boolean;
      historyPending: boolean;
      titles: SessionTitles;
      processId: string | null;
      launchControls: Record<string, string>;
      launchResume: boolean;
      launchHeadless: boolean;
      controls: SessionControl[];
      confirmedPicks: Record<string, string>;
      returnedDrops: readonly string[];
      activeMs: number;
      origin: SessionOrigin;
      startedBy: string | null;
      cards: readonly string[];
      unattended: boolean;
      permissions: AgentStart['permissions'];
      role: string | null;
      headless: boolean;
      instructions: readonly string[];
      typed: readonly string[];
      owner: string | null;
      unblockedAt: number | null;
      pins: RowPins;
      pastHostSessionIds: readonly string[];
      approvals: readonly PostedApproval[];
      recordsRecentFolder: boolean;
      ephemeral: boolean;
      isTitledAtLaunch: boolean;
    },
    options: OpenOptions,
  ): HeldSession {
    const { hostId, owner } = opening;
    const owned = sessions.open(
      {
        sessionId: hostId,
        pastSessionIds: opening.pastHostSessionIds,
        projectDir,
        harness: harnessId,
        rowId: null,
        ...(profileDir === null ? {} : { profileDir }),
      },
      owner === null ? options : { ...options, owner },
    );
    const sessionId = owned.session.id;
    for (const source of TITLE_SOURCES) {
      const title = opening.titles[source];
      if (title !== null) {
        sessions.setTitle(sessionId, source, title);
      }
    }
    if (profileDir !== null && hostId !== null) {
      emitSessionOpened(
        { sessionId, hostSessionId: hostId, projectDir },
        profileName,
        profileDir,
        opening.origin,
        null,
        [],
        {},
        opening.ephemeral,
      );
    }
    const pendingOpened =
      profileDir !== null && hostId === null
        ? {
            origin: opening.origin,
            startedBy: opening.startedBy,
            cards: opening.cards,
            // A row with no host id yet is new: its confirmed picks are the
            // ones its launch named.
            launchPicks: opening.confirmedPicks,
          }
        : null;
    // The sessions plugin writes its selection inside `open`, before the row is
    // held, so `selected` cannot record it.
    if (options.select) {
      selectedRowId = sessionId;
    }
    const session: HeldSession = {
      sessionId,
      slots: deps.slots.open({
        sessionId,
        projectDir,
        harness: harnessId,
        profile: profileName,
        entries: opening.entries,
        controls: opening.controls,
        activity: 'idle',
        background: 0,
        activeTime: { totalMs: opening.activeMs, since: null },
        commands: [],
        running: false,
        pid: null,
        queued: [],
        compaction: null,
        returned: [],
        repo: path.basename(projectDir),
        branch: null,
        worktrees: [],
        headless: opening.headless,
        userStopped: false,
        endedTurn: false,
        blocked: null,
        chatOnly: chatOnlyOf(sessionId),
        replaying: false,
      }),
      owned,
      hostId,
      pendingOpened,
      pendingClear: null,
      isCarriedStart: false,
      hostIdWaiters: [],
      hostIdRefusal: null,
      isTitledAtLaunch: opening.isTitledAtLaunch,
      process: null,
      sent: opening.sent,
      historyPending: opening.historyPending,
      historyRead: null,
      harnessActivity: 'idle',
      backgroundIds: new Map(),
      pending: new Map(),
      noticeCount: 0,
      queuedCount: 0,
      returnedCount: 0,
      heldCount: 0,
      rowOrders: new Map(),
      writtenMessages: new Map(),
      titleCandidates: new Map(),
      sentNowIds: new Set(),
      intoTurnWaiters: new Map(),
      intoTurnRowIds: new Set(),
      reviewWaiters: new Map(),
      reviewsAwaitingTurn: [],
      turnCount: 0,
      crossingsCountedOf: new Map(),
      replayedCrossings: 0,
      processStarts: 0,
      restartedProcessStart: null,
      replaced: null,
      restart: null,
      sendWait: null,
      noteTurn: null,
      workStarts: 0,
      swap: null,
      finishedSwap: null,
      noteTurnMark: null,
      recovery: null,
      restoredOrder: 0,
      takenMailIds: new Set(),
      answeredMail: [],
      asksGatesAtIdle: false,
      interruptsNextTurn: false,
      confirmedPicks: new Map(Object.entries(opening.confirmedPicks)),
      nextControls: null,
      pendingPicks: new Map(),
      isOnlyAppCompaction: false,
      wroteSinceIdle: false,
      lastFinishedEntryId: null,
      isPrefixIntoTurnUnsettled: false,
      interruptHold: null,
      isTurnStopped: false,
      compactionReason: null,
      compactionDeadline: null,
      exit: null,
      branchReads: 0,
      worktreeRoots: [],
      worktreeReads: 0,
      bashCommands: new Set(),
      processId: opening.processId,
      launchControls: opening.launchControls,
      launchResume: opening.launchResume,
      returnedDrops: new Set(opening.returnedDrops),
      waitingMail: new Map(),
      isAnsweredMailUnread: false,
      answeredMailRead: null,
      historyBefore: null,
      attaching: null,
      holdsCall: false,
      attachWaits: new Set(),
      replay: { isReplaying: false },
      isStopRequested: false,
      unheldProcessId: null,
      unendedIds: [],
      unheldTurn: null,
      attachRejections: 0,
      untoldAttachStart: null,
      unheldSettling: null,
      settledWait: null,
      restingStart: null,
      waiting: null,
      processProfileDir: null,
      unattended: opening.unattended,
      permissions: opening.permissions,
      role: opening.role,
      headless: opening.headless,
      launchHeadless: opening.launchHeadless,
      instructions: opening.instructions,
      typed: [...opening.typed],
      owner,
      unblockedAt: opening.unblockedAt,
      pins: opening.pins,
      pinMoves: 0,
      pinCompactions: 0,
      approvals: opening.approvals,
      recordsRecentFolder: opening.recordsRecentFolder,
      ephemeral: opening.ephemeral,
    };
    held.set(sessionId, session);
    takeOverSkipped(session);
    readBranch(session);
    readWorktreeRoots(session);
    return session;
  }

  // The row's process reported `id` as its session id, under `profileDir`:
  // chat notes the process as `id`'s, and the row moves to it, fires the
  // `sessionOpened` or `sessionCleared` it held back, settles its
  // `hostSessionIdSettled` waiters and saves. A carried start's report keeps
  // the row's past ids (`setCarriedHostId`), and a swap's writes its first
  // message once the move is saved. A move with no clear pending
  // forgets the process as the old id's: it now runs `id`. An id another
  // session holds is logged, leaves the row as it was and rejects its
  // `hostSessionIdSettled` waiters with the logged text, which the row keeps
  // as its refusal until a reported id moves it or a new process starts; it
  // undoes a swap.
  function adoptHostId(session: HeldSession, id: string, profileDir: string) {
    const { sessionId, pendingClear, hostId: oldHostId } = session;
    if (session.processId !== null) {
      processIdsOfHost.set(id, session.processId);
    }
    if (id === session.hostId && pendingClear === null) {
      return;
    }
    const isCarriedMove = session.isCarriedStart && pendingClear === null;
    session.isCarriedStart = false;
    const { swap } = session;
    try {
      if (isCarriedMove) {
        setCarriedHostId(session, id);
        if (swap !== null && swap.record !== null) {
          swap.record = {
            ...swap.record,
            to: id,
            toProcessId: session.processId,
          };
        }
      } else {
        session.owned.setHostSessionId(id);
      }
    } catch (error) {
      const notMoved = `session ${sessionId} not moved to host ${id}: ${errorText(error)}`;
      log(notMoved);
      session.hostIdRefusal = notMoved;
      rejectHostIdWaiters(session, notMoved);
      if (isCarriedMove) {
        void undoSwap(session, notMoved);
      }
      return;
    }
    session.hostIdRefusal = null;
    session.hostId = id;
    session.pendingClear = null;
    const isStaleEntry =
      pendingClear === null &&
      oldHostId !== null &&
      processIdsOfHost.get(oldHostId) === session.processId;
    if (isStaleEntry) {
      processIdsOfHost.delete(oldHostId);
    }
    const { projectDir, profile } = session.slots.info();
    const opened = session.pendingOpened;
    if (opened !== null) {
      session.pendingOpened = null;
      emitSessionOpened(
        { sessionId, hostSessionId: id, projectDir },
        profile,
        profileDir,
        opened.origin,
        opened.startedBy,
        opened.cards,
        opened.launchPicks,
        session.ephemeral,
      );
    }
    if (pendingClear !== null && oldHostId !== null) {
      deps.emit('sessionCleared', {
        sessionId,
        oldHostSessionId: oldHostId,
        newHostSessionId: id,
        projectDir,
        profile,
        titles: sessions.titles(sessionId) ?? NO_TITLES,
        sent: pendingClear.sent,
        ...ephemeralKeyOf(session.ephemeral),
      });
    }
    for (const waiter of session.hostIdWaiters.splice(0)) {
      waiter.resolve(id);
    }
    if (isCarriedMove && swap !== null) {
      void saveAndWriteFirst(session, swap);
    } else {
      save();
    }
  }

  function setCarriedHostId(session: HeldSession, id: string): void {
    session.owned.setHostSessionId(id, { carried: true });
    session.hostId = id;
    if (session.process !== null && session.processId !== null) {
      processIdsOfHost.set(id, session.processId);
    }
  }

  function emitSessionOpened(
    row: { sessionId: string; hostSessionId: string; projectDir: string },
    profileName: string,
    profileDir: string,
    origin: SessionOrigin,
    startedBy: string | null,
    cards: readonly string[],
    launchPicks: Readonly<Record<string, string>>,
    ephemeral: boolean,
  ) {
    const hasLaunchPicks = Object.keys(launchPicks).length > 0;
    deps.emit('sessionOpened', {
      ...row,
      profileDir,
      profile: profileName,
      origin,
      ...(startedBy === null ? {} : { startedBy }),
      ...(cards.length === 0 ? {} : { cards: [...cards] }),
      ...(hasLaunchPicks ? { launchPicks: { ...launchPicks } } : {}),
      ...ephemeralKeyOf(ephemeral),
    });
  }

  // The row's own record replaces any skipped one for its host id, and the row
  // takes over the active time, messages and typed texts that record held.
  function takeOverSkipped(session: HeldSession) {
    const { hostId } = session;
    const records = skippedRecords.filter(
      (record) => record.hostSessionId === hostId,
    );
    skippedRecords = skippedRecords.filter(
      (record) => record.hostSessionId !== hostId,
    );
    takeSavedActiveTime(session, records);
    takeSavedMessages(session, records);
    takeSavedTyped(session, records);
  }

  // Adds the typed texts `records` saved ahead of the session's own, keeping
  // the newest USER_TYPED_LIMIT.
  function takeSavedTyped(
    session: HeldSession,
    records: readonly SavedSession[],
  ) {
    const savedTyped = records.flatMap((record) => record.typed);
    session.typed = [...savedTyped, ...session.typed].slice(-USER_TYPED_LIMIT);
  }

  // Adds the active time `records` saved to the session's clock.
  function takeSavedActiveTime(
    session: HeldSession,
    records: readonly SavedSession[],
  ) {
    const savedMs = records.reduce((sum, record) => sum + record.activeMs, 0);
    if (savedMs === 0) {
      return;
    }
    const { activeTime } = session.slots.info();
    session.slots.setInfo({
      activeTime: { ...activeTime, totalMs: activeTime.totalMs + savedMs },
    });
  }

  // Queues what `records` saved, behind any row the session holds, and returns
  // to the box what they saved as not yet placed and the message a swap of
  // theirs held.
  function takeSavedMessages(
    session: HeldSession,
    records: readonly SavedSession[],
  ) {
    const queued = records.flatMap((record) => record.queued);
    if (queued.length > 0) {
      for (const message of queued) {
        appendQueued(session, message);
      }
      save();
    }
    returnMessages(
      session,
      records.flatMap(({ returned, swap }) => {
        const carried = swap?.message ?? null;
        return carried === null ? returned : [...returned, carried];
      }),
    );
  }

  // Adds the worktree holding `filePath` to the row's worktrees, when it is in
  // one.
  function noteWorktree(session: HeldSession, filePath: string) {
    const name = worktreeNameOf(filePath);
    if (name !== null) {
      addWorktree(session, name);
    }
  }

  // Adds `name` to the row's worktrees when the row does not list it yet.
  function addWorktree(session: HeldSession, name: string) {
    const { worktrees } = session.slots.info();
    if (!worktrees.includes(name)) {
      session.slots.setInfo({ worktrees: [...worktrees, name] });
    }
  }

  // Lists each worktree a Bash call's command names. A call that ran
  // `git worktree` reads the roots again, so a worktree it made lists in the
  // same turn.
  function noteBashCommand(
    session: HeldSession,
    entry: ChatEntry,
    isReplaying: boolean,
  ) {
    if (entry.kind !== 'tool' || entry.name !== 'Bash') {
      return;
    }
    const command = bashCommandOf(entry.input);
    if (command === null) {
      return;
    }
    session.bashCommands.add(command);
    for (const name of worktreesInCommand(command, session.worktreeRoots)) {
      addWorktree(session, name);
    }
    const ranAWorktreeCommand =
      entry.result !== null && runsGitWorktree(command);
    if (ranAWorktreeCommand && !isReplaying) {
      readWorktreeRoots(session);
    }
  }

  // Reads the clone's linked worktree roots, and lists each worktree not yet
  // listed that a seen Bash command names under them. A read that a later one
  // started after, or that settles after the row closed or `detachAll`,
  // changes nothing; a failed read keeps the roots the row had.
  function readWorktreeRoots(session: HeldSession) {
    session.worktreeReads += 1;
    const read = session.worktreeReads;
    const { projectDir } = session.slots.info();
    linkedWorktreeRootsOf(projectDir).then(
      (roots) => {
        const isLatestRead =
          held.get(session.sessionId) === session &&
          session.worktreeReads === read;
        if (isDetached || !isLatestRead) {
          return;
        }
        session.worktreeRoots = roots;
        const { worktrees } = session.slots.info();
        let unlisted = roots.filter(
          (root) => !worktrees.includes(path.basename(root)),
        );
        for (const command of session.bashCommands) {
          if (unlisted.length === 0) {
            break;
          }
          const names = worktreesInCommand(command, unlisted);
          for (const name of names) {
            addWorktree(session, name);
          }
          unlisted = unlisted.filter(
            (root) => !names.includes(path.basename(root)),
          );
        }
      },
      (error: unknown) =>
        log(
          `worktrees not read in ${path.basename(projectDir)}: ${errorText(error)}`,
        ),
    );
  }

  // The top folder of each linked worktree of the clone holding `projectDir`,
  // under git's spelling and `projectDir`'s (`rootSpellings`, from the resolved
  // path of `projectDir` and each folder above it); [] outside a clone.
  async function linkedWorktreeRootsOf(projectDir: string): Promise<string[]> {
    const top = await deps.git.topLevel(projectDir);
    if (top === null) {
      return [];
    }
    const [worktrees, folders] = await Promise.all([
      deps.git.worktrees(top),
      resolvedFoldersUp(projectDir),
    ]);
    const roots = worktrees
      .filter((worktree) => !worktree.isMain)
      .map((worktree) => worktree.path);
    return rootSpellings(roots, folders, deps.paths);
  }

  // `folder` and each folder above it, deepest first, each with its resolved
  // path.
  function resolvedFoldersUp(folder: string): Promise<ResolvedFolder[]> {
    const folders: string[] = [];
    for (
      let each = folder;
      !folders.includes(each);
      each = deps.paths.parent(each)
    ) {
      folders.push(each);
    }
    return Promise.all(
      folders.map(async (each) => ({
        folder: each,
        realFolder: await deps.files.realPath(each),
      })),
    );
  }

  // Reads the row's repo and branch, and writes them when either changed.
  // A read that a later one started after, or that settles after the row
  // closed or `detachAll`, changes nothing.
  function readBranch(session: HeldSession) {
    session.branchReads += 1;
    const read = session.branchReads;
    const { projectDir } = session.slots.info();
    const folderName = path.basename(projectDir);
    repoAndBranchOf(projectDir, folderName).then(
      ({ repo, branch }) => {
        const isLatestRead =
          held.get(session.sessionId) === session &&
          session.branchReads === read;
        const info = session.slots.info();
        const changed = repo !== info.repo || branch !== info.branch;
        if (isDetached || !isLatestRead || !changed) {
          return;
        }
        session.slots.setInfo({ repo, branch });
      },
      (error: unknown) =>
        log(`branch not read in ${folderName}: ${errorText(error)}`),
    );
  }

  // The clone's top folder's name and its branch; the folder's own name and
  // no branch outside a clone.
  async function repoAndBranchOf(
    projectDir: string,
    folderName: string,
  ): Promise<{ repo: string; branch: string | null }> {
    const top = await deps.git.topLevel(projectDir);
    if (top === null) {
      return { repo: folderName, branch: null };
    }
    return {
      repo: path.basename(top),
      branch: await deps.git.currentBranch(projectDir),
    };
  }

  // Numbers the row's next process. A pick still pending, the background work,
  // a stop request and the user's stop, an ended turn, an interrupt's hold on
  // the queue, an interrupt of its next turn, a recovery's gates to ask at its
  // idle, a hold's stretch, a swap's line
  // waiting on its usage and the title candidates belong to the old process and
  // are dropped.
  function beginProcess(session: HeldSession) {
    session.processStarts += 1;
    session.asksGatesAtIdle = false;
    session.interruptHold = null;
    session.interruptsNextTurn = false;
    session.finishedSwap = null;
    session.sentNowIds.clear();
    session.titleCandidates.clear();
    session.pendingPicks.clear();
    clearBackground(session);
    session.isStopRequested = false;
    if (session.slots.info().userStopped) {
      session.slots.setInfo({ userStopped: false });
    }
    if (session.slots.info().endedTurn) {
      session.slots.setInfo({ endedTurn: false });
    }
    session.isOnlyAppCompaction = false;
  }

  // Starts the session's process with the held mode and the confirmed picks, or
  // with the ones a swap found when `nextControls` holds them, which a fresh
  // start and a clear drop and a start that did not throw uses up. Records the
  // folder unless the row came from a project; a throw from the harness leaves
  // the session resting. The process id starts with the
  // conversation's host id when the start names one, so a later resume finds
  // the process, and with the row id for a new conversation.
  function startProcess(
    session: HeldSession,
    harness: AgentHarness,
    profile: HarnessProfile,
    start: ProcessStart,
  ) {
    const { sessionId, projectDir } = session.slots.info();
    const isResume = start === 'resume';
    beginProcess(session);
    session.unheldTurn = null;
    const started: { process: AgentProcess | null } = { process: null };
    const profileDir = profileDirOf(profile);
    session.processProfileDir = profileDir;
    const isNewConversation =
      start === 'carried' || session.pendingClear !== null;
    const hostId = isNewConversation ? null : session.hostId;
    const idPrefix = hostId ?? session.sessionId;
    session.processId = `${idPrefix}-${session.processStarts}-${deps.clock.now()}`;
    if (start === 'fresh' || session.pendingClear !== null) {
      session.nextControls = null;
    }
    session.launchControls =
      session.nextControls ??
      controlValuesOf(session.slots.controls(), session.confirmedPicks);
    session.launchResume = isResume;
    session.launchHeadless = session.headless;
    session.returnedDrops.clear();
    session.hostIdRefusal = null;
    const role = startRoleOf(session.role, true);
    const instructions = currentInstructions(session, role).texts;
    const process = harness.start(
      {
        processId: session.processId,
        sessionId: hostId,
        resume: isResume,
        projectDir,
        profileDir,
        controls: session.launchControls,
        instructions,
        idleCompactMinTokens: currentIdleCompactMinTokens(sessionId),
        rowId: sessionId,
        permissions: session.permissions,
        role: agentRoleOf(role),
      },
      processEvents(
        session,
        session.processStarts,
        started,
        profileDir,
        harness.info().label,
        { isReplaying: false },
      ),
    );
    started.process = process;
    session.process = process;
    session.nextControls = null;
    session.pins = pinsAtStart(session.pins, instructions, isResume);
    session.exit = null;
    running.add(process);
    session.slots.setInfo({ running: true, pid: null });
    log(`session ${sessionId} process started (resume ${isResume})`);
    deps.emit('processStarted', { sessionId });
    if (!isResume) {
      contextReset(session, start === 'fresh');
    }
    if (session.recordsRecentFolder) {
      deps.recent
        .record(projectDir, harness.id, profile.name)
        .catch((error: unknown) =>
          log(`recent folders not saved: ${errorText(error)}`),
        );
    }
  }

  // The catalog's role named `name`, the default role when null. Null when the
  // roles folder lacks it, logged when `logsMissing` and a folder is set.
  function startRoleOf(
    name: string | null,
    logsMissing: boolean,
  ): ResolvedRole | null {
    const roleName = name ?? deps.roles.defaultRole();
    const role = deps.roles.resolve(roleName);
    const folder = deps.roles.folder();
    if (role === null && logsMissing && folder !== '') {
      log(`role ${roleName} not found in ${folder}`);
    }
    return role;
  }

  // In order: the global texts in registration order, then the role's `rules`
  // when it has any, then each row reader's non-null text for `row` in
  // registration order, then `own`, then the headless note when `headless`.
  // A global text registered `omittedWhenTitled` is left out when `isTitled`.
  // An unread block stands as the `heldBlocks` it names, else as its own text.
  // `unread` when a reader has not read what it pins yet.
  function instructionsOf(
    row: InstructionsRow,
    role: ResolvedRole | null,
    own: readonly string[],
    headless: boolean,
    isTitled: boolean,
    heldBlocks: readonly string[] | null,
  ): { texts: string[]; unread: boolean } {
    const rules = role?.rules ?? null;
    const read = [...rowInstructionReaders].map(({ read: readInstructions }) =>
      readRowInstructions(readInstructions, row),
    );
    const texts = [
      ...[...instructionRegistrations]
        .filter((registration) => !(isTitled && registration.omittedWhenTitled))
        .map((registration) => registration.text),
      ...(rules === null ? [] : [rules]),
      ...pinnedTexts(read.flatMap(blocksOf), heldBlocks),
      ...own,
    ];
    return {
      texts: headless ? [...texts, HEADLESS_NOTE] : texts,
      unread: read.includes(undefined),
    };
  }

  // The reader's text for `row`, or null after logging its throw.
  function readRowInstructions(
    read: RowInstructionsReader,
    row: InstructionsRow,
  ): RowInstructions {
    try {
      return read(row);
    } catch (error) {
      log(`row instructions failed: ${errorText(error)}`);
      return null;
    }
  }

  // `instructionsOf` for the session and its resolved `role`. `startedBy` is
  // the launcher until the launch's first start reports its host id.
  function currentInstructions(
    session: HeldSession,
    role: ResolvedRole | null,
    start = true,
  ): { texts: string[]; unread: boolean } {
    return instructionsOf(
      {
        rowId: session.sessionId,
        startedBy: session.pendingOpened?.startedBy ?? null,
        cards: session.pendingOpened?.cards ?? [],
        start,
      },
      role,
      session.instructions,
      session.headless,
      session.isTitledAtLaunch,
      start ? null : session.pins.held,
    );
  }

  // The newest reader's value, or null with no reader or after logging its throw.
  function currentIdleCompactMinTokens(sessionId: string): number | null {
    const newest = [...idleCompactRegistrations].at(-1);
    if (newest === undefined) {
      return null;
    }
    try {
      return newest.read();
    } catch (error) {
      log(
        `idle compaction threshold failed in ${sessionId}: ${errorText(error)}`,
      );
      return null;
    }
  }

  function currentCompactionDeadlineMs(sessionId: string): number | null {
    const newest = [...compactionDeadlineRegistrations].at(-1);
    if (newest === undefined) {
      return null;
    }
    try {
      return newest.read();
    } catch (error) {
      log(`compaction deadline failed in ${sessionId}: ${errorText(error)}`);
      return null;
    }
  }

  // Attaches the row to the process the host lists as `hosted`, replaying what
  // it has done so far. The returned promise, also held as `attaching` until it
  // settles, never rejects: it resolves once the result is applied, to a
  // rejection's error text, or null when the attach did not reject. The row's
  // `unheldTurn` ends once a process is held, since the replay tells the turn; it
  // stays through a rejection, and is told lost when no process stays.
  function attachProcess(
    session: HeldSession,
    harness: AgentHarness,
    profile: HarnessProfile,
    hosted: HostedProcessInfo,
    runAttach: RunAttach = attachAtOnce,
  ): Promise<string | null> {
    const { sessionId, projectDir } = session.slots.info();
    beginProcess(session);
    const { processStarts } = session;
    session.replayedCrossings = 0;
    session.exit = null;
    session.processId = hosted.id;
    if (session.hostId !== null) {
      processIdsOfHost.set(session.hostId, hosted.id);
    }
    session.historyBefore = hosted.startedAt;
    session.slots.setInfo({ running: true, pid: null, replaying: true });
    historyMayBeReadable();
    const started: { process: AgentProcess | null } = { process: null };
    const replay = { isReplaying: true };
    session.replay = replay;
    const profileDir = profileDirOf(profile);
    session.processProfileDir = profileDir;
    const { label } = harness.info();
    const attaching = runAttach(session, () => {
      const role = startRoleOf(session.role, false);
      return harness.attach(
        {
          processId: hosted.id,
          sessionId: session.hostId,
          resume: session.launchResume,
          projectDir,
          profileDir,
          controls: session.launchControls,
          instructions: currentInstructions(session, role).texts,
          idleCompactMinTokens: null,
          rowId: sessionId,
          permissions: session.permissions,
          role: agentRoleOf(role),
        },
        processEvents(
          session,
          processStarts,
          started,
          profileDir,
          label,
          replay,
        ),
      );
    }).then(
      (process) => {
        session.attaching = null;
        endReplaying(session);
        if (process === null) {
          // The replay stays on while the row rests, so clearing its
          // background count does not start the clock.
          restAfterFailedAttach(
            session,
            profile,
            `process ${hosted.id} is not running`,
          );
          replay.isReplaying = false;
        } else {
          replay.isReplaying = false;
          session.attachRejections = 0;
          session.nextControls = null;
          endUnheldTurn(session);
          holdAttached(session, process, started);
        }
        return null;
      },
      (error: unknown) => {
        session.attaching = null;
        endReplaying(session);
        const reason = errorText(error);
        // The host may still run the process, whatever the row does next, so
        // the turn may still run and is not told lost.
        if (!isDetached && session.exit === null) {
          session.unheldProcessId = hosted.id;
          noteAttachRejected(session);
        }
        restAfterFailedAttach(session, profile, reason);
        replay.isReplaying = false;
        return reason;
      },
    );
    session.attaching = attaching;
    return attaching;
  }

  function endReplaying(session: HeldSession) {
    if (!isDetached) {
      session.slots.setInfo({ replaying: false });
    }
  }

  function attachInTurn(
    session: HeldSession,
    attach: () => Promise<AgentProcess | null>,
  ): Promise<AgentProcess | null> {
    return attachQueue.add(session.sessionId, () => {
      const isHeld = held.get(session.sessionId) === session;
      if (isHeld && isDetached) {
        return Promise.resolve(null);
      }
      if (isHeld && session.waiting !== null) {
        return Promise.reject(new Error('its harness left'));
      }
      return attach();
    });
  }

  function attachRankOf(rowId: string): number {
    const session = held.get(rowId);
    if (session === undefined) {
      return -1;
    }
    if (rowId === selectedRowId) {
      return 0;
    }
    if (session.holdsCall) {
      return 1;
    }
    return session.slots.info().chatOnly ? 2 : 3;
  }

  // An `ended` during the replay already rested the row, and the hosted process
  // has closed. A closed row keeps the process only for `closed` to end; after
  // `detachAll` its record is gone and the user asked it to end, so it is
  // killed.
  // A row whose harness left during the attach lets the process go, detached.
  function holdAttached(
    session: HeldSession,
    process: AgentProcess,
    started: { process: AgentProcess | null },
  ) {
    const { sessionId } = session;
    if (isDetached) {
      if (held.get(sessionId) === session) {
        process.detach();
      } else {
        process.kill();
      }
      return;
    }
    if (session.exit !== null) {
      return;
    }
    const isHeld = held.get(sessionId) === session;
    const waitsOnHarness =
      session.waiting !== null && isHeld && !session.isStopRequested;
    if (waitsOnHarness) {
      cancelWaitingCards(session);
      restDetached(session, process);
      return;
    }
    started.process = process;
    session.process = process;
    session.isAnsweredMailUnread = false;
    running.add(process);
    if (!isHeld) {
      return;
    }
    if (session.isStopRequested) {
      process.kill();
      return;
    }
    log(`session ${sessionId} re-attached to process ${session.processId}`);
    updateActiveTime(session);
    if (session.harnessActivity === 'idle' && !runPendingRestart(session)) {
      writeNextQueued(session);
    }
    session.untoldAttachStart = session.processStarts;
    if (!isRecovering(session)) {
      tellAttached(session);
    }
  }

  function tellAttached(session: HeldSession) {
    const isUntold = session.untoldAttachStart === session.processStarts;
    session.untoldAttachStart = null;
    if (isUntold) {
      deps.emit('processAttached', { sessionId: session.sessionId });
    }
  }

  function noteAttachRejected(session: HeldSession) {
    session.attachRejections += 1;
    if (session.attachRejections === UNHELD_ATTACH_LIMIT) {
      log(
        `session ${session.sessionId} no longer re-attached by itself: ${UNHELD_ATTACH_LIMIT} attaches rejected`,
      );
    }
  }

  // The row's turn is heard from its process again, so it is saved busy only
  // while that process works.
  function endUnheldTurn(session: HeldSession) {
    if (session.unheldTurn === null) {
      return;
    }
    session.unheldTurn = null;
    updateUnheldCheck();
    save();
  }

  // Tells the end of a saved turn whose process is gone: `turnLost`, with the
  // quit-during-turn notice unless the turn finished. An older host ends a
  // process only once it is idle, so a turn last seen there finished; any other
  // is judged by the row's transcript, read as its pending history. A row
  // waiting on its harness, or with a missing harness or profile, reads nothing
  // and counts as cut. Nothing is told while the row recovers, nor once the row
  // closed, cleared or started again during the read, or chat stopped.
  async function settleLostTurn(session: HeldSession) {
    updateUnheldCheck();
    if (session.unheldTurn === null || isRecovering(session)) {
      return;
    }
    let finished = session.unheldTurn === 'elsewhere';
    const reader = finished ? null : loadedHarnessOf(session);
    if (reader !== null) {
      await historyReadOf(session, reader.profile, reader.harness);
      const isRowGone = held.get(session.sessionId) !== session || isDetached;
      if (isRowGone || session.unheldTurn === null) {
        return;
      }
      finished = endsWithReply(session.slots.entries());
    }
    session.unheldTurn = null;
    if (!finished) {
      addNotice(session, QUIT_DURING_TURN_TEXT, 'info');
    }
    if (session.hostId !== null) {
      deps.emit('turnLost', {
        sessionId: session.sessionId,
        hostSessionId: session.hostId,
        finished,
      });
    }
    save();
  }

  // The row's harness and profile; null while it waits on its harness or either
  // is missing.
  function loadedHarnessOf(session: HeldSession): LoadedHarness | null {
    const { harness: harnessId, profile: profileName } = session.slots.info();
    const harness = deps.harnesses.get(harnessId);
    const profile = registeredProfile(harnessId, profileName);
    if (session.waiting !== null || harness === null || profile === undefined) {
      return null;
    }
    return { harness, profile };
  }

  // Rests a row whose attach found no process to hold, with no exit notice,
  // dropping a restart waiting (with its dropped notice), and shows each
  // permission card the replay left waiting as cancelled. A
  // row that ended during the replay or closed is only logged. A row waiting
  // on its harness reads no saved usage: the harness is gone.
  function restAfterFailedAttach(
    session: HeldSession,
    profile: HarnessProfile,
    reason: string,
  ) {
    if (isDetached) {
      return;
    }
    const { sessionId } = session;
    log(`session ${sessionId} not re-attached: ${reason}`);
    if (held.get(sessionId) !== session) {
      return;
    }
    if (session.exit !== null) {
      endUnheldTurn(session);
      return;
    }
    session.slots.setInfo({ running: false, pid: null });
    session.process = null;
    session.historyBefore = null;
    letGoOfProcess(session);
    clearCompaction(session, profileDirOf(profile));
    clearBackground(session);
    if (session.restart?.stage === 'pending') {
      addAnswer(session, RESTART_DROPPED_TEXT, 'info');
    }
    forgetRestart(session);
    cancelWaitingCards(session);
    showRestingIdle(session);
    send('sessionRested', { sessionId, error: null });
    if (session.unheldProcessId === null) {
      void settleLostTurn(session);
    }
    if (session.sent && session.waiting === null) {
      restoreSavedUsageOrLog(session, profile);
    }
    save();
    updateUnheldCheck();
  }

  // Lets go of the row's process, which keeps running on the session host as
  // the row's unheld process, and rests the row as a failed attach does, with
  // no saved-usage read and no exit notice, dropping a restart waiting (with
  // its dropped notice) or running.
  // A process whose conversation has no
  // settled host id (none reported yet, or a clear's or a swap's fresh
  // process) leaves nothing a return could resume, so it is ended instead, once
  // the row rests, and the row's `hostSessionIdSettled` calls reject. A null
  // `process`, a swap's between two processes, only rests the row.
  function restDetached(session: HeldSession, process: AgentProcess | null) {
    const { sessionId } = session;
    const noteTurn = runningNoteTurnOf(session);
    session.noteTurn?.fail('its harness left');
    dropSendWait(session);
    const isResumable =
      process !== null &&
      session.hostId !== null &&
      session.pendingClear === null &&
      !session.isCarriedStart;
    session.isCarriedStart = false;
    if (isResumable && noteTurn !== null) {
      session.noteTurnMark = { from: noteTurn.from, isWorking: false };
    }
    endNoteTurn(session);
    if (isResumable) {
      process.detach();
      running.delete(process);
      session.unheldProcessId = session.processId;
      if (session.slots.info().activity !== 'idle') {
        session.unheldTurn = 'quit';
      }
    }
    session.slots.setInfo({ running: false, pid: null });
    session.process = null;
    session.historyBefore = null;
    letGoOfProcess(session);
    clearCompaction(session, session.processProfileDir);
    if (session.restart?.stage === 'pending') {
      addAnswer(session, RESTART_DROPPED_TEXT, 'info');
    }
    forgetRestart(session);
    clearBackground(session);
    showRestingIdle(session);
    send('sessionRested', { sessionId, error: null });
    save();
    if (isResumable) {
      log(
        `session ${sessionId} let go of process ${session.processId}: its harness left`,
      );
    } else if (process !== null) {
      endWithNoHostId(session, process);
    }
  }

  // Ends the process of a resting row whose harness left before the row
  // settled on a host id, logged, and rejects the row's `hostSessionIdSettled`
  // calls. The row no longer runs, so the process's `ended` is not live.
  function endWithNoHostId(session: HeldSession, process: AgentProcess) {
    const { sessionId } = session;
    process
      .end()
      .catch((error: unknown) =>
        log(`session ${sessionId} end failed: ${errorText(error)}`),
      );
    log(
      `session ${sessionId} ended process ${session.processId}: its harness left before it reported a session id`,
    );
    rejectHostIdWaiters(
      session,
      `session ${sessionId} ended before its harness reported a session id`,
    );
  }

  // Shows each permission card still waiting as cancelled: its request went
  // with a process chat no longer holds, which no answer reaches.
  function cancelWaitingCards(session: HeldSession) {
    const entries = session.slots.entries();
    for (const cardId of session.pending.keys()) {
      const card = entries.find((entry) => entry.id === cardId);
      if (card?.kind === 'permission') {
        session.slots.putEntry({
          ...card,
          answer: { allowed: false, reason: PERMISSION_CANCELLED_REASON },
        });
      }
    }
    session.pending.clear();
  }

  // Adds the waiting notice of the harness the row waits on, unless the row
  // waits no more, closed, or chat is stopping.
  function showWaitingNotice(session: HeldSession) {
    const { waiting } = session;
    const isRowGone = held.get(session.sessionId) !== session || isDetached;
    if (waiting === null || isRowGone) {
      return;
    }
    const notice = nextNotice(
      session,
      harnessWaitingText(deps.harnessLabelOf(waiting.harnessId)),
      'info',
    );
    session.slots.putEntry(notice);
    waiting.noticeId = notice.id;
  }

  // Lifts the row's wait and removes its waiting notice. The wait lifts before
  // the entries write, so a reader woken by that write finds the row no longer
  // waiting.
  function liftWait(session: HeldSession) {
    const noticeId = session.waiting?.noticeId ?? null;
    session.waiting = null;
    historyMayBeReadable();
    if (noticeId === null) {
      return;
    }
    session.slots.replaceEntries(
      session.slots.entries().filter((entry) => entry.id !== noticeId),
    );
  }

  // The row waits on `harnessId`: its process, if any, is let go detached (or
  // ended, when it has no settled host id: `restDetached`) and the row rests,
  // after its running attach when one runs. A swap stops where it is, its
  // record kept.
  function waitOnHarness(session: HeldSession, harnessId: string) {
    session.waiting = { harnessId, noticeId: null };
    log(`session ${session.sessionId} waits for harness ${harnessId}`);
    if (session.attaching !== null) {
      void afterAttach(session, () => showWaitingNotice(session));
      return;
    }
    cancelWaitingCards(session);
    const wasSwapping = isSwapping(session);
    parkSwap(session);
    if (session.process !== null || wasSwapping) {
      restDetached(session, session.process);
    }
    updateUnheldCheck();
    showWaitingNotice(session);
  }

  function harnessLeft(harnessId: string) {
    if (isDetached) {
      log(`harness ${harnessId} left; chat is stopping`);
      return;
    }
    for (const session of held.values()) {
      const isOnHarness =
        session.slots.info().harness === harnessId && session.waiting === null;
      if (isOnHarness) {
        waitOnHarness(session, harnessId);
      }
    }
  }

  // Lifts the row's wait on `harness` and re-attaches its unheld process as a
  // relaunch does, or recovers its swap or note turn. The entries are rebuilt
  // from the transcript and the replay:
  // the attach numbers its entries under a new process start, so kept entries
  // would show twice.
  async function resumeOnHarness(session: HeldSession, harness: AgentHarness) {
    const { sessionId } = session;
    const isStillWaiting =
      !isDetached &&
      held.get(sessionId) === session &&
      session.waiting?.harnessId === harness.id;
    if (!isStillWaiting) {
      return;
    }
    liftWait(session);
    const { profile: profileName } = session.slots.info();
    const profile = deps.harnesses
      .profilesOf(harness.id)
      .find((candidate) => candidate.name === profileName);
    if (profile === undefined) {
      addNotice(
        session,
        missingProfileText(profileName, deps.harnessLabelOf(harness.id)),
        'error',
      );
      return;
    }
    if (isRecovering(session)) {
      session.attachRejections = 0;
      await session.recovery;
      await recover(session, listHostOrNull);
      return;
    }
    if (session.unheldProcessId === null) {
      return;
    }
    session.attachRejections = 0;
    dropShownConversation(session);
    const settled = await settleUnheld(session, harness, profile);
    if (settled.runsElsewhere) {
      addNotice(session, OLDER_HOST_NOTICE_TEXT, 'info');
    }
    if (!settled.readsHistory || held.get(sessionId) !== session) {
      return;
    }
    await historyReadOf(session, profile, harness);
  }

  // Empties the row's entries and leaves its history pending, for the next read
  // and replay to build them again.
  function dropShownConversation(session: HeldSession) {
    session.slots.replaceEntries([]);
    session.historyPending = session.sent;
    session.historyBefore = null;
  }

  async function harnessReturned(harnessId: string): Promise<void> {
    if (isDetached) {
      log(`harness ${harnessId} returned; chat is stopping`);
      return;
    }
    const harness = deps.harnesses.get(harnessId);
    if (harness === null) {
      log(`harness ${harnessId} set in core.agentHarnesses but not registered`);
      return;
    }
    const waitingRows = [...held.values()].filter(
      (session) => session.waiting?.harnessId === harnessId,
    );
    try {
      await Promise.all(
        waitingRows.map((session) =>
          afterAttach(session, () => resumeOnHarness(session, harness)),
        ),
      );
    } finally {
      // A row that rested on the harness with no unheld process, or one whose
      // harness was missing, reads its history only once asked again; a row
      // whose resume rejected strands none of the others.
      historyMayBeReadable();
      updateUnheldCheck();
    }
  }

  function harnessRefreshed(harnessId: string) {
    if (isDetached) {
      log(`harness ${harnessId} refreshed; chat is stopping`);
      return;
    }
    historyMayBeReadable();
    updateUnheldCheck();
  }

  // Wakes every `loadHistoryWhenReadable` and `settled` call waiting, so each
  // tries its row again.
  function historyMayBeReadable() {
    historyChance.resolve();
    historyChance = Promise.withResolvers<void>();
  }

  // Arms the retry after a refused list unless one is armed or chat stopped.
  function retryAfterRefusedList() {
    if (hostListRetry !== null || isDetached) {
      return;
    }
    hostListRetry = deps.timers.set(() => {
      hostListRetry = null;
      historyMayBeReadable();
    }, HOST_LIST_RETRY_MS);
  }

  // Whether only a check can tell the end of the row's saved turn, its process
  // unheld and no harness return to settle it, or take up its waiting recovery.
  function needsUnheldCheck(session: HeldSession): boolean {
    if (isRecovering(session)) {
      return (
        session.recovery === null &&
        session.noteTurn === null &&
        loadedHarnessOf(session) !== null
      );
    }
    return (
      session.unheldTurn !== null &&
      session.unheldProcessId !== null &&
      session.waiting === null
    );
  }

  // Arms the check timer while a row needs one, and clears it once none does.
  function updateUnheldCheck() {
    const isNeeded = !isDetached && [...held.values()].some(needsUnheldCheck);
    if (!isNeeded) {
      if (unheldCheck !== null) {
        deps.timers.clear(unheldCheck);
        unheldCheck = null;
      }
      return;
    }
    if (unheldCheck !== null) {
      return;
    }
    unheldCheck = deps.timers.set(
      () => {
        unheldCheck = null;
        void checkUnheldTurns();
      },
      hasCheckedUnheld ? UNHELD_CHECK_MS : HOST_LIST_RETRY_MS,
    );
  }

  // Lists the host once for every row that needs a check, and settles each
  // against that list. The next check is armed first, so a list that never
  // answers stops none.
  async function checkUnheldTurns() {
    const checked = [...held.values()]
      .filter(needsUnheldCheck)
      .map((session) => ({ session, unheldId: session.unheldProcessId }));
    if (checked.length === 0 || isDetached) {
      return;
    }
    hasCheckedUnheld = true;
    updateUnheldCheck();
    let listed: readonly HostedProcessInfo[];
    try {
      listed = await listHost();
    } catch {
      // `listHost` logged it; the next check lists again.
      return;
    }
    for (const { session, unheldId } of checked) {
      const isUnchanged =
        !isDetached &&
        held.get(session.sessionId) === session &&
        session.unheldProcessId === unheldId &&
        session.unheldSettling === null &&
        needsUnheldCheck(session);
      if (isUnchanged && isRecovering(session)) {
        void recover(session, () => Promise.resolve(listed));
      } else if (isUnchanged) {
        settleListed(session, listed);
      }
    }
  }

  // Runs the guard on a row that needs a check against `listed`. A row whose
  // profile is missing cannot attach, so it settles only once its process ended;
  // so does one whose attaches keep rejecting.
  function settleListed(
    session: HeldSession,
    listed: readonly HostedProcessInfo[],
  ) {
    const entry = listed.find(
      (hosted) => hosted.id === session.unheldProcessId && hosted.running,
    );
    const loaded = loadedHarnessOf(session);
    if (loaded === null) {
      if (entry === undefined) {
        endUnheldProcess(session);
      } else if (!entry.current) {
        session.unheldTurn = 'elsewhere';
        historyMayBeReadable();
      }
      return;
    }
    const isGivenUp = session.attachRejections >= UNHELD_ATTACH_LIMIT;
    if (entry?.current === true && isGivenUp) {
      return;
    }
    void settleUnheld(session, loaded.harness, loaded.profile, () =>
      Promise.resolve(listed),
    );
  }

  // The row's unheld process ended: takes the row off the guard and tells its
  // saved turn, if it had one, lost.
  function endUnheldProcess(session: HeldSession) {
    session.unheldProcessId = null;
    removeOlderHostNotice(session);
    void settleLostTurn(session);
  }

  // Throws `send`'s refusal while the row waits on its harness.
  function refuseWhileWaiting(session: HeldSession) {
    if (session.waiting !== null) {
      throw new Error(
        harnessRefusalText(deps.harnessLabelOf(session.waiting.harnessId)),
      );
    }
  }

  // The host's processes; a list that rejects is logged and rethrown.
  async function listHost(): Promise<readonly HostedProcessInfo[]> {
    try {
      return await deps.sessionHost.list();
    } catch (error) {
      log(`session host not listed: ${errorText(error)}`);
      throw error;
    }
  }

  function listHostOrNull(): Promise<readonly HostedProcessInfo[] | null> {
    return listHost().catch(() => null);
  }

  // One step of the guard on `unheldId`: reads the host's processes from `list`,
  // then takes the row off the guard and its older-host notice unless the
  // process runs in another app version, re-attaching when the process runs in
  // the current host and telling the row's saved turn lost when it ended. A
  // conversation the row already shows is dropped and read again, since the
  // replay would show it twice and the process may have written past it. A row
  // whose harness left while the host was listed is left as it is.
  async function runUnheldStep(
    session: HeldSession,
    harness: AgentHarness,
    profile: HarnessProfile,
    unheldId: string,
    list: () => Promise<readonly HostedProcessInfo[]>,
  ): Promise<UnheldSettled> {
    let listed: readonly HostedProcessInfo[];
    try {
      listed = await list();
    } catch (error) {
      return {
        readsHistory: false,
        refusal: errorText(error),
        runsElsewhere: false,
      };
    }
    if (session.historyRead !== null) {
      await session.historyRead;
    }
    const isRowElsewhere =
      held.get(session.sessionId) !== session ||
      isDetached ||
      session.unheldProcessId !== unheldId ||
      session.waiting !== null;
    if (isRowElsewhere) {
      return { readsHistory: false, refusal: null, runsElsewhere: false };
    }
    const entry = listed.find((hosted) => hosted.id === unheldId);
    const isRunning = entry !== undefined && entry.running;
    if (isRunning && !entry.current) {
      if (session.unheldTurn !== null) {
        session.unheldTurn = 'elsewhere';
      }
      return {
        readsHistory: false,
        refusal: OLDER_HOST_REFUSAL_TEXT,
        runsElsewhere: true,
      };
    }
    const showsConversation =
      session.sent &&
      (!session.historyPending ||
        session.slots.entries().some((shown) => shown.kind !== 'notice'));
    if (!isRunning) {
      if (showsConversation && session.unheldTurn === 'quit') {
        dropShownConversation(session);
      }
      endUnheldProcess(session);
      return { readsHistory: true, refusal: null, runsElsewhere: false };
    }
    session.unheldProcessId = null;
    removeOlderHostNotice(session);
    if (showsConversation) {
      dropShownConversation(session);
    }
    const attachError = await attachProcess(session, harness, profile, entry);
    if (showsConversation && session.waiting === null) {
      void historyReadOf(session, profile, harness);
    }
    return { readsHistory: true, refusal: attachError, runsElsewhere: false };
  }

  async function endUnended(session: HeldSession): Promise<UnheldSettled> {
    const areEnded = await endEachHosted(session, session.unendedIds);
    if (areEnded) {
      session.unendedIds = [];
    }
    return {
      readsHistory: areEnded,
      refusal: areEnded ? null : NOT_ENDED_REFUSAL_TEXT,
      runsElsewhere: false,
    };
  }

  function showsOlderHostNotice(session: HeldSession): boolean {
    return session.slots
      .entries()
      .some(
        (entry) =>
          entry.kind === 'notice' && entry.text === OLDER_HOST_NOTICE_TEXT,
      );
  }

  function removeOlderHostNotice(session: HeldSession) {
    const entries = session.slots.entries();
    const kept = entries.filter(
      (entry) =>
        entry.kind !== 'notice' || entry.text !== OLDER_HOST_NOTICE_TEXT,
    );
    if (kept.length === entries.length) {
      return;
    }
    session.slots.replaceEntries(kept);
  }

  // Ends the processes a failed swap left unended, or else runs the guard on the
  // row's unheld process, listed through `list`; a call while a step runs awaits
  // that step, then checks again.
  async function settleUnheld(
    session: HeldSession,
    harness: AgentHarness,
    profile: HarnessProfile,
    list = listHost,
  ): Promise<UnheldSettled> {
    while (session.unheldSettling !== null) {
      await session.unheldSettling;
    }
    const unheldId = session.unheldProcessId;
    let step: Promise<UnheldSettled>;
    if (session.unendedIds.length > 0) {
      step = endUnended(session);
    } else if (unheldId !== null) {
      step = runUnheldStep(session, harness, profile, unheldId, list);
    } else {
      return { readsHistory: true, refusal: null, runsElsewhere: false };
    }
    const clearSettling = () => {
      session.unheldSettling = null;
    };
    session.unheldSettling = step.then(clearSettling, clearSettling);
    return step;
  }

  function isUnheld(session: HeldSession): boolean {
    return (
      session.unheldProcessId !== null ||
      session.unendedIds.length > 0 ||
      session.unheldSettling !== null
    );
  }

  // `label` names the session in the refusal: its host id, or its folder for a
  // new one.
  function requireNotDetached(label: string) {
    if (isDetached) {
      throw new Error(`session ${label} not started: chat is stopping`);
    }
  }

  // Opens the row for `hostId`, null for a new conversation, its controls
  // opened from `opening.controls`, and starts its process; a start that throws
  // fires `sessionClosed` (none for a row with no host id), drops the session,
  // keeping any queued or returned messages it took over saved, then ends the
  // owned session. After `detachAll`, and on a control id the harness does not
  // declare, it throws and opens nothing.
  function openAndStart(
    harness: AgentHarness,
    profile: HarnessProfile,
    projectDir: string,
    opening: {
      hostId: string | null;
      resume: boolean;
      entries: ChatEntry[];
      titles: SessionTitles;
      origin: SessionOrigin;
      startedBy: string | null;
      cards: readonly string[];
      unattended: boolean;
      permissions: AgentStart['permissions'];
      role: string | null;
      headless: boolean;
      instructions: readonly string[];
      owner: string | null;
      controls: Readonly<Record<string, string>>;
      recordsRecentFolder: boolean;
      ephemeral: boolean;
      // The title the launch gave the row, already in `titles`; left out for a
      // row its launch did not title.
      launchTitle?: string;
      pastHostSessionIds: readonly string[];
    },
    options: OpenOptions,
  ): HeldSession {
    requireNotDetached(opening.hostId ?? `in ${projectDir}`);
    const { controls, confirmedPicks } = openingControlsOf(
      harness,
      opening.controls,
    );
    const session = openRow(
      projectDir,
      harness.id,
      profile.name,
      profileDirOf(profile),
      {
        hostId: opening.hostId,
        entries: opening.entries,
        sent: opening.resume,
        historyPending: false,
        titles: opening.titles,
        processId: null,
        launchControls: {},
        launchResume: false,
        launchHeadless: opening.headless,
        controls,
        confirmedPicks,
        returnedDrops: [],
        activeMs: 0,
        origin: opening.origin,
        startedBy: opening.startedBy,
        cards: opening.cards,
        unattended: opening.unattended,
        permissions: opening.permissions,
        role: opening.role,
        headless: opening.headless,
        instructions: opening.instructions,
        typed: [],
        owner: opening.owner,
        unblockedAt: null,
        pins: NO_PINS,
        pastHostSessionIds: opening.pastHostSessionIds,
        approvals: [],
        recordsRecentFolder: opening.recordsRecentFolder,
        ephemeral: opening.ephemeral,
        isTitledAtLaunch: opening.launchTitle !== undefined,
      },
      options,
    );
    try {
      startProcess(
        session,
        harness,
        profile,
        opening.resume ? 'resume' : 'fresh',
      );
    } catch (error) {
      fireSessionClosed(session, 'start-failed');
      drop(session);
      const { hostId } = session;
      if (hostId !== null) {
        keepSkipped(
          savedSessionOf(
            session,
            hostId,
            sessions.titles(session.sessionId) ?? NO_TITLES,
            deps.clock.now(),
          ),
        );
      }
      session.owned.end();
      save();
      throw error;
    }
    save();
    return session;
  }

  // Opens the row, selected when `select` says, for the session of the process
  // the host lists as `hosted` and attaches to it. The closed row's launch
  // values went with its record, so the attach passes none and takes the
  // opening's headless flag as the launch's.
  function openAndAttach(
    harness: AgentHarness,
    profile: HarnessProfile,
    projectDir: string,
    opening: {
      hostId: string;
      titles: SessionTitles;
      hosted: HostedProcessInfo;
      instructions: readonly string[];
      owner: string | null;
      headless: boolean;
      role: string;
      pastHostSessionIds: readonly string[];
    },
    select: boolean,
  ): HeldSession {
    requireNotDetached(opening.hostId);
    const session = openRow(
      projectDir,
      harness.id,
      profile.name,
      profileDirOf(profile),
      {
        hostId: opening.hostId,
        entries: [],
        sent: true,
        historyPending: true,
        titles: opening.titles,
        processId: opening.hosted.id,
        launchControls: {},
        launchResume: true,
        launchHeadless: opening.headless,
        controls: [],
        confirmedPicks: {},
        returnedDrops: [],
        activeMs: 0,
        origin: 'resumed',
        startedBy: null,
        cards: [],
        unattended: false,
        permissions: 'default',
        isTitledAtLaunch: false,
        role: opening.role,
        headless: opening.headless,
        instructions: opening.instructions,
        typed: [],
        owner: opening.owner,
        unblockedAt: null,
        pins: NO_PINS,
        pastHostSessionIds: opening.pastHostSessionIds,
        approvals: [],
        recordsRecentFolder: true,
        ephemeral: false,
      },
      { select },
    );
    void attachProcess(session, harness, profile, opening.hosted);
    save();
    return session;
  }

  // The project named `name`; throws naming every project when none is.
  function projectNamed(name: string): ChatProject {
    const projects = deps.projects();
    const project = projects.find((each) => each.name === name);
    if (project === undefined) {
      const names =
        projects.length === 0
          ? 'none'
          : projects.map((each) => each.name).join(', ');
      throw new Error(`Unknown project "${name}". Projects: ${names}.`);
    }
    return project;
  }

  // Every clone of each pool project with a clone holding `folder`.
  function poolClonesHolding(folder: string): readonly string[] {
    const provider = deps.poolProvider();
    if (provider === null) {
      return [];
    }
    return deps.projects().flatMap((project) => {
      if (project.kind !== 'pool') {
        return [];
      }
      const clones = provider.folders(project.pool);
      const holdsFolder = clones.some(
        (clone) => deps.paths.segmentsBelow(folder, clone) !== null,
      );
      return holdsFolder ? clones : [];
    });
  }

  function requirePoolProvider(projectName: string): PoolProvider {
    const provider = deps.poolProvider();
    if (provider === null) {
      throw new Error(
        `No Unity pool provider is registered for project "${projectName}".`,
      );
    }
    return provider;
  }

  // Where the request starts, or a throw naming why it cannot, before anything
  // opens: a pool project starts in its pool's lowest-numbered clone.
  function resolveTarget(request: StartRequest): ResolvedTarget {
    if ('projectDir' in request) {
      return { projectDir: request.projectDir, isProject: false };
    }
    const project = projectNamed(request.project);
    const { name } = project;
    if (project.kind === 'folder') {
      return {
        projectDir: deps.paths.expandTilde(project.folder, deps.homeDir),
        isProject: true,
      };
    }
    const lowestClone = requirePoolProvider(name).folders(project.pool).at(0);
    if (lowestClone === undefined) {
      throw new Error(`Pool "${project.pool}" has no clones.`);
    }
    return { projectDir: lowestClone, isProject: true };
  }

  // A new session at the request's target, its row selected as `options` says.
  // `firstMessage`, when not null, is written once the process runs.
  function startNew(
    request: StartRequest,
    origin: SessionOrigin,
    options: OpenOptions,
    flags: StartFlags,
    firstMessage: UserMessage | null,
  ): HeldSession {
    const harness = requireHarness(deps.harnesses, request.harness);
    const profile = requireProfile(
      deps.harnesses.profilesOf(harness.id),
      request.profile,
    );
    const target = resolveTarget(request);
    const session = openAndStart(
      harness,
      profile,
      target.projectDir,
      {
        hostId: null,
        resume: false,
        entries: [],
        titles:
          flags.launchTitle === undefined
            ? NO_TITLES
            : { ...NO_TITLES, agent: flags.launchTitle },
        origin,
        ...flags,
        recordsRecentFolder: !target.isProject && !flags.ephemeral,
        pastHostSessionIds: [],
      },
      options,
    );
    if (firstMessage !== null) {
      deliverWritten(session, firstMessage, nextHeldOrder(session), []);
    }
    return session;
  }

  // Runs `act` now, or once `session`'s running attach has settled.
  function afterAttach<T>(
    session: HeldSession | undefined,
    act: () => T | Promise<T>,
  ): T | Promise<T> {
    const attaching = session?.attaching;
    if (!attaching) {
      return act();
    }
    return attaching.then(() => afterAttach(session, act));
  }

  async function sendMessage(sessionId: string, message: OutgoingMessage) {
    await sendFollowed(sessionId, message, null);
  }

  // `send`, with `review` following the message once it queues or is written.
  async function sendFollowed(
    sessionId: string,
    message: OutgoingMessage,
    review: ReviewCall | null,
  ) {
    const session = held.get(sessionId);
    const sendOnce = () => sendSettled(sessionId, message, review);
    if (!session?.attaching) {
      await sendOnce();
      return;
    }
    const waiting = holdSaved(session, message, review);
    await afterAttach(session, () => waiting.resume(sendOnce));
  }

  // Keeps a user's own waiting message saved as queued. `resume` takes it out
  // and runs `act`, which queues or writes it; after a detach it stays saved
  // and `act` does not run.
  function holdSaved(
    session: HeldSession,
    message: OutgoingMessage | null,
    review: ReviewCall | null,
  ) {
    const kept =
      message?.byUser === true && review === null && !carriesMail(message)
        ? message
        : null;
    if (kept !== null) {
      session.attachWaits.add(kept);
      save();
    }
    const takeOut = () => {
      if (kept !== null && !isDetached) {
        session.attachWaits.delete(kept);
        save();
      }
    };
    return {
      resume<T>(act: () => Promise<T>): Promise<T | void> {
        if (kept === null) {
          return act();
        }
        if (isDetached) {
          return Promise.resolve();
        }
        session.attachWaits.delete(kept);
        const acting = act();
        save();
        return acting;
      },
      drop: takeOut,
    };
  }

  function retryGivenUpRecovery(session: HeldSession) {
    const isGivenUp =
      isRecovering(session) &&
      session.process === null &&
      session.attachRejections >= UNHELD_ATTACH_LIMIT;
    if (!isGivenUp) {
      return;
    }
    session.attachRejections = UNHELD_ATTACH_LIMIT - 1;
    void recover(session, listHostOrNull);
  }

  async function sendSettled(
    sessionId: string,
    message: OutgoingMessage,
    review: ReviewCall | null,
  ) {
    const session = held.get(sessionId);
    if (session === undefined) {
      log(`send for unknown session ${sessionId} ignored`);
      return;
    }
    refuseWhileWaiting(session);
    const found = mailFoundIn(session, message);
    if (found !== null) {
      await found;
      log(`mail not sent to ${sessionId}: its conversation showed it`);
      return;
    }
    if (message.byUser === true) {
      userSent(session);
    }
    if (refusesMail(session, message)) {
      log(`mail not sent to ${sessionId}: its turns are refused`);
      return;
    }
    session.interruptHold = null;
    if (waits(session)) {
      followReview(session, queue(session, message).id, review);
      retryGivenUpRecovery(session);
      return;
    }
    await writeAtIdle(
      session,
      message,
      () => sendFollowed(sessionId, message, review),
      review,
    );
  }

  // A follower for the send `prefixes` a write takes, calling `settled` once
  // they have heard.
  function trackerOf(
    prefixes: SendPrefix[] = [],
    settled: () => void = () => undefined,
  ): ReviewCall {
    return { settle: settled, isFollowed: false, prefixes, holdsRound: false };
  }

  // Writes `message` to a session that waits on nothing, or queues it behind
  // a resting session's process start, which writes the oldest unsent queued
  // message; saved queued messages go first. The send gates are asked once the
  // process runs, and a verdict holds the message, or on a resting row the
  // oldest unsent one, instead; the send prefix readers are asked after them,
  // at the write. An unheld row runs the guard first, then `sendAgain`, since
  // the guard may have attached a process. A null `message` writes the oldest
  // unsent queued row instead, unless the session came to wait. Mail for a
  // resting row whose saved conversation is unread reads it first, then runs
  // `sendAgain`, so mail answered there starts no process. `review`
  // follows the message once it queues or is written.
  async function writeAtIdle(
    session: HeldSession,
    message: OutgoingMessage | null,
    sendAgain: () => Promise<void>,
    review: ReviewCall | null = null,
  ) {
    const { sessionId } = session;
    if (!session.slots.info().running) {
      const harness = harnessOfRow(session);
      const profile = profileOfRow(session, harness);
      if (isUnheld(session)) {
        const waiting = holdSaved(session, message, review);
        const settled = await settleUnheld(session, harness, profile).catch(
          (error: unknown) => {
            waiting.drop();
            throw error;
          },
        );
        await waiting.resume(async () => {
          if (held.get(sessionId) !== session) {
            log(
              `send for session ${sessionId} closed while listing the host ignored`,
            );
            return;
          }
          if (isDetached) {
            log(`send for session ${sessionId} ignored: chat is stopping`);
            return;
          }
          if (settled.refusal !== null) {
            throw new Error(settled.refusal);
          }
          await sendAgain();
        });
        return;
      }
      if (isDetached) {
        log(`send for session ${sessionId} ignored: chat is stopping`);
        return;
      }
      if (message === null) {
        await restingStartOf(session, harness, profile);
        return;
      }
      if (session.isAnsweredMailUnread && carriesMail(message)) {
        await readAnsweredMail(session, harness, profile);
        await sendAgain();
        return;
      }
      const row = queue(session, message);
      followReview(session, row.id, review);
      try {
        await restingStartOf(session, harness, profile);
      } catch (error) {
        if (held.get(sessionId) === session) {
          takeOutQueued(session, row);
        }
        throw error;
      }
      if (held.get(sessionId) !== session) {
        log(
          `send for session ${sessionId} closed while starting; its message closed with the row`,
        );
        return;
      }
      if (isDetached) {
        log(`send for session ${sessionId} left queued: chat is stopping`);
      }
      return;
    }
    if (message === null) {
      if (!waits(session)) {
        writeNextQueued(session);
      }
      return;
    }
    if (waits(session)) {
      followReview(session, queue(session, message).id, review);
      return;
    }
    const asked = new Set<SendGateRegistration>();
    const verdict = askSendGates(session, message, asked);
    if (verdict?.action === 'wait') {
      const row = queue(session, message);
      followReview(session, row.id, review);
      openMessageWait(session, row.id, verdict, asked);
      return;
    }
    const heldRow =
      verdict === null
        ? null
        : holdForCompaction(session, message, verdict.reason);
    if (heldRow !== null) {
      followReview(session, heldRow.id, review);
      return;
    }
    if (session.slots.queued().some(isUnsent)) {
      followReview(session, queue(session, message).id, review);
      writeNextQueued(session);
      return;
    }
    deliverStartingTurn(session, message, nextHeldOrder(session), review);
    tellTypedWritten(session, message);
  }

  // The resting row's process start, shared by a clear and every send queued
  // while it runs: its pending history read, its answered mail's read and a
  // roles refresh, then the start and the queue's first write, unless the row
  // closed or chat is stopping meanwhile.
  function restingStartOf(
    session: HeldSession,
    harness: AgentHarness,
    profile: HarnessProfile,
  ): Promise<boolean> {
    session.restingStart ??= startResting(session, harness, profile).finally(
      () => {
        session.restingStart = null;
        runPendingRestartAtIdle(session);
      },
    );
    return session.restingStart;
  }

  async function startResting(
    session: HeldSession,
    harness: AgentHarness,
    profile: HarnessProfile,
  ): Promise<boolean> {
    const reading = historyReadOf(session, profile, harness);
    await Promise.all([
      reading,
      deps.roles.refresh(),
      readAnsweredMail(session, harness, profile),
    ]);
    if (held.get(session.sessionId) !== session || isDetached) {
      return false;
    }
    // The harness may have left during the history read.
    refuseWhileWaiting(session);
    if (session.slots.info().running) {
      return false;
    }
    startProcess(session, harness, profile, session.sent ? 'resume' : 'fresh');
    save();
    writeFirstQueued(session);
    return true;
  }

  // The first write after a process start or a note turn: the send gates are
  // asked once for the oldest unsent message, which a verdict holds and
  // `writeNextQueued` otherwise writes.
  function writeFirstQueued(session: HeldSession) {
    const head = session.slots.queued().find(isUnsent);
    if (head === undefined || waits(session)) {
      return;
    }
    const asked = new Set<SendGateRegistration>();
    const verdict = askSendGates(session, userMessageOf(head), asked);
    if (!holdQueuedRow(session, head.id, verdict, asked)) {
      writeNextQueued(session);
    }
  }

  function holdQueuedRow(
    session: HeldSession,
    rowId: string,
    verdict: SendGateVerdict | null,
    asked: Set<SendGateRegistration>,
  ): boolean {
    if (verdict === null) {
      return false;
    }
    if (verdict.action === 'wait') {
      openMessageWait(session, rowId, verdict, asked);
      return true;
    }
    setHoldReason(session, rowId, verdict.reason);
    log(`send held in ${session.sessionId}: ${verdict.reason}`);
    if (startAppCompaction(session, verdict.reason)) {
      return true;
    }
    setHoldReason(session, rowId, null);
    return false;
  }

  function openWait(
    session: HeldSession,
    kind: SendWait['kind'],
    queuedId: string | null,
    verdict: WaitVerdict,
  ): SendWait {
    const { sessionId, hostId } = session;
    if (hostId === null) {
      throw new Error(`session ${sessionId} has no host id for a gate's wait`);
    }
    const wait = openSendWait(
      {
        kind,
        queuedId,
        hostSessionId: hostId,
        processStart: session.processStarts,
      },
      verdict.run,
      log,
    );
    session.sendWait = wait;
    log(`${kind} waits on its gate in ${sessionId}`);
    return wait;
  }

  function openMessageWait(
    session: HeldSession,
    queuedId: string,
    verdict: WaitVerdict,
    asked: Set<SendGateRegistration>,
  ) {
    const wait = openWait(session, 'message', queuedId, verdict);
    void wait.settled.then((outcome) =>
      messageWaitSettled(session, wait, outcome, asked),
    );
  }

  function messageWaitSettled(
    session: HeldSession,
    wait: SendWait,
    waitOutcome: WaitOutcome,
    asked: Set<SendGateRegistration>,
  ) {
    const outcome = sendWaitSettled(session, wait, waitOutcome);
    if (outcome === null) {
      return;
    }
    const row = session.slots
      .queued()
      .find((queued) => queued.id === wait.queuedId);
    const isHeldAgain =
      row !== undefined &&
      holdQueuedRow(
        session,
        row.id,
        verdictAfterWait(session, row, outcome, asked),
        asked,
      );
    if (!isHeldAgain) {
      letQueueGo(session);
    }
  }

  function verdictAfterWait(
    session: HeldSession,
    row: QueuedMessage,
    outcome: WaitOutcome,
    asked: Set<SendGateRegistration>,
  ): SendGateVerdict | null {
    switch (outcome.action) {
      case 'next':
        return askSendGates(session, userMessageOf(row), asked);
      case 'compact':
        return outcome;
      case 'send':
      case 'taken':
        return null;
    }
  }

  function sendWaitSettled(
    session: HeldSession,
    wait: SendWait,
    outcome: WaitOutcome,
  ): WaitOutcome | null {
    const isWaitDropped =
      isDetached ||
      held.get(session.sessionId) !== session ||
      session.sendWait !== wait;
    if (isWaitDropped) {
      return null;
    }
    session.sendWait = null;
    clearRestartSlot(session);
    log(`${wait.kind} wait in ${session.sessionId} ended: ${outcome.action}`);
    const isSameConversation =
      session.processStarts === wait.processStart &&
      session.hostId === wait.hostSessionId;
    const isRowGone =
      wait.queuedId !== null &&
      !session.slots.queued().some((row) => row.id === wait.queuedId);
    const canCompact =
      isSameConversation && !isRowGone && !isTurnWorkRunning(session);
    const mayCompact =
      outcome.action === 'next' || outcome.action === 'compact';
    return mayCompact && !canCompact ? { action: 'send' } : outcome;
  }

  function stopNoteTurnOrSkipWait(session: HeldSession): boolean {
    return stopNoteTurn(session) || skipSendWait(session);
  }

  function skipSendWait(session: HeldSession): boolean {
    const { sendWait } = session;
    if (sendWait === null || sendWait.processStart !== session.processStarts) {
      return false;
    }
    sendWait.skip();
    log(`${sendWait.kind} wait in ${session.sessionId} skipped`);
    return true;
  }

  function stopNoteTurn(session: HeldSession): boolean {
    if (session.noteTurn === null) {
      return false;
    }
    session.noteTurn.stop();
    log(`note turn in ${session.sessionId} stopped`);
    return true;
  }

  function endNoteTurn(session: HeldSession) {
    const { noteTurn } = session;
    session.noteTurn = null;
    noteTurn?.processEnded();
  }

  function clearRestartSlot(session: HeldSession) {
    const { compaction } = session.slots.info();
    if (compaction !== null && isOwnRestartTrigger(compaction.trigger)) {
      setCompaction(session, null);
    }
  }

  function noteTurnRefusal(session: HeldSession | undefined): string | null {
    const isBlocked =
      session !== undefined && session.slots.info().blocked !== null;
    return (
      ownTurnRefusal(session) ?? (isBlocked ? 'its turns are refused' : null)
    );
  }

  function ownTurnRefusal(session: HeldSession | undefined): string | null {
    if (session === undefined || isDetached) {
      return 'not held';
    }
    if (session.ephemeral) {
      return 'an ephemeral row';
    }
    if (session.attaching !== null || session.isStopRequested) {
      return 'its process attaches or stops';
    }
    if (session.pendingClear !== null || !session.sent) {
      return 'no conversation';
    }
    if (isHoldUp(session)) {
      return 'a hold is up';
    }
    if (session.restart !== null && session.restart.stage !== 'pending') {
      return 'a restart runs';
    }
    if (isProcessWorking(session)) {
      return 'its process works';
    }
    if (hasWorkOutsideTurn(session)) {
      return 'background work or a permission card';
    }
    return null;
  }

  function writeNote(
    sessionId: string,
    note: NoteRequest,
  ): Promise<NoteOutcome> {
    const session = held.get(sessionId);
    const process = session?.process ?? null;
    const hostId = session?.hostId ?? null;
    const refusal = noteTurnRefusal(session);
    if (
      session === undefined ||
      process === null ||
      hostId === null ||
      refusal !== null
    ) {
      log(
        `note turn in ${sessionId} not started: ${refusal ?? 'no running process'}`,
      );
      return Promise.resolve('busy');
    }
    const outcome = Promise.withResolvers<NoteOutcome>();
    runNoteTurn(session, process, hostId, note, outcome.resolve).catch(
      outcome.reject,
    );
    return outcome.promise;
  }

  async function runNoteTurn(
    session: HeldSession,
    process: AgentProcess,
    hostId: string,
    note: NoteRequest,
    resolveOutcome: (outcome: NoteOutcome) => void,
  ) {
    const { sessionId } = session;
    const processStart = session.processStarts;
    const prompt = { isWritten: false, isCalledOff: false };
    const turn = createNoteTurn({
      from: deps.clock.now(),
      now: () => deps.clock.now(),
      interrupt() {
        if (prompt.isWritten) {
          interruptNoteTurn(sessionId, process);
        } else {
          prompt.isCalledOff = true;
        }
      },
    });
    session.noteTurn = turn;
    setCompaction(session, {
      trigger: 'note',
      reason: null,
      startedAt: turn.from,
    });
    armCompactionDeadline(session);
    log(`note turn started in ${sessionId}`);
    await writeSaved();
    const mayWrite =
      isLive(session, processStart) &&
      session.noteTurn === turn &&
      !session.isStopRequested &&
      !prompt.isCalledOff;
    if (mayWrite) {
      prompt.isWritten = true;
      writeNotePrompt(sessionId, process, turn, note);
    } else {
      turn.processEnded();
    }
    const end = await turn.ended;
    const outcome = await settleNoteEnd(session, turn, hostId, end, note);
    const isRowTurn = releaseNoteTurn(session, turn);
    log(`note turn in ${sessionId} ended: ${outcome}`);
    resolveOutcome(outcome);
    if (isDetached || held.get(sessionId) !== session) {
      return;
    }
    deps.emit('noteTurnFinished', { sessionId });
    if (isRowTurn) {
      goOnAfterNoteTurn(session);
    }
  }

  function interruptNoteTurn(sessionId: string, process: AgentProcess) {
    try {
      process.interrupt();
    } catch (error) {
      log(`note turn in ${sessionId} not interrupted: ${errorText(error)}`);
    }
  }

  function writeNotePrompt(
    sessionId: string,
    process: AgentProcess,
    turn: NoteTurn,
    note: NoteRequest,
  ) {
    try {
      process.send({ text: note.prompt, images: [] });
    } catch (error) {
      const reason = errorText(error);
      log(`note prompt not sent in ${sessionId}: ${reason}`);
      note.onFailed?.(`its prompt was not sent: ${reason}`);
      turn.processEnded();
    }
  }

  async function settleNoteEnd(
    session: HeldSession,
    turn: NoteTurn,
    hostSessionId: string,
    end: NoteTurnEnd,
    note: NoteRequest,
  ): Promise<NoteOutcome> {
    const { sessionId } = session;
    const to = turn.endedAt ?? deps.clock.now();
    const span = { hostSessionId, from: turn.from, to };
    if (session.noteTurn === turn && turn.endedAt === null) {
      clearCompactionDeadline(session);
    }
    if (end.kind === 'failed') {
      log(`note turn in ${sessionId} failed: ${end.why}`);
      note.onFailed?.(end.why);
    }
    const isSaved =
      end.kind === 'text' && (await saveNote(sessionId, note, end.text));
    const isLeftToRecovery =
      session.noteTurnMark !== null && session.noteTurn !== turn;
    if (!isDetached && !isLeftToRecovery) {
      await deps.carried.noteEnded(span);
    }
    if (isDetached || turn.isStopped) {
      return 'stopped';
    }
    return isSaved ? 'saved' : 'failed';
  }

  async function saveNote(
    sessionId: string,
    note: NoteRequest,
    text: string,
  ): Promise<boolean> {
    if (isDetached) {
      return false;
    }
    try {
      return await note.save(text);
    } catch (error) {
      const why = `not saved: ${errorText(error)}`;
      log(`note of ${sessionId} ${why}`);
      note.onFailed?.(why);
      return false;
    }
  }

  function releaseNoteTurn(session: HeldSession, turn: NoteTurn): boolean {
    if (isDetached || session.noteTurn !== turn) {
      return false;
    }
    session.noteTurn = null;
    save();
    if (session.sendWait === null) {
      clearRestartSlot(session);
    }
    return true;
  }

  function goOnAfterNoteTurn(session: HeldSession) {
    const mayGoOn =
      held.get(session.sessionId) === session &&
      session.process !== null &&
      !session.isStopRequested &&
      session.sendWait === null;
    if (mayGoOn) {
      goOnAttached(session);
    }
  }

  function swapRefusal(session: HeldSession | undefined): string | null {
    const refusal = ownTurnRefusal(session);
    if (session === undefined || refusal !== null) {
      return refusal;
    }
    if (session.process === null || session.hostId === null) {
      return 'no running process';
    }
    if (session.swap !== null) {
      return 'another swap runs';
    }
    if (session.sendWait === null) {
      return 'no gate waits';
    }
    const row = rowOfWait(session, session.sendWait);
    if (row === null) {
      return session.sendWait.queuedId === null
        ? null
        : 'its message left the queue';
    }
    return isSlashText(row.text) ? 'its message is a command' : null;
  }

  function rowOfWait(
    session: HeldSession,
    { queuedId }: SendWait,
  ): QueuedMessage | null {
    const row = session.slots
      .queued()
      .find(
        (queued) =>
          isUnsent(queued) && (queuedId === null || queued.id === queuedId),
      );
    return row ?? null;
  }

  function swapConversation(
    sessionId: string,
    request: SwapRequest,
  ): Promise<SwapOutcome> {
    const session = held.get(sessionId);
    const refusal = swapRefusal(session);
    if (
      session === undefined ||
      session.sendWait === null ||
      refusal !== null
    ) {
      log(`swap of ${sessionId} not started: ${refusal}`);
      request.onFailed?.(`not started: ${refusal}`);
      return Promise.resolve('refused');
    }
    const { compaction } = session.slots.info();
    const startedAt = compaction?.startedAt ?? deps.clock.now();
    const call = openSwapCall(deps.timers);
    const queuedId = rowOfWait(session, session.sendWait)?.id ?? null;
    const swap: SwapState = {
      ...swapStateOf(sessionId, 'building', null, queuedId),
      call,
      goOnText: request.goOnText,
      onFailed: request.onFailed ?? null,
    };
    session.swap = swap;
    if (compaction === null || compaction.trigger === 'note') {
      setCompaction(session, {
        trigger: 'restart',
        reason: request.reason,
        startedAt,
      });
    }
    log(`swap of ${sessionId} started: ${request.reason}`);
    runSwap(session, swap, request, startedAt).catch((error: unknown) =>
      failSwap(session, swap, errorText(error)),
    );
    return call.outcome;
  }

  async function runSwap(
    session: HeldSession,
    swap: SwapState,
    request: SwapRequest,
    startedAt: number,
  ) {
    const workStartsBeforeTheBuild = session.workStarts;
    const start = await request.build();
    if (!isSwapOn(session, swap)) {
      return;
    }
    if (start === null) {
      throw new Error('nothing was built to carry');
    }
    swap.lead = swapLeadOf(start, session.approvals, log);
    swap.record = swapRecordOf(session, swap, request, start.path, startedAt);
    swap.stage = 'ending';
    await saveOrThrow();
    if (!isSwapOn(session, swap)) {
      return;
    }
    swap.call?.startLimit(() =>
      failSwap(
        session,
        swap,
        `its turn did not start in ${SWAP_START_LIMIT_MS} ms`,
      ),
    );
    const harness = harnessOfRow(session);
    const profile = profileOfRow(session, harness);
    const reading = historyReadOf(session, profile, harness);
    await Promise.all([reading, deps.roles.refresh()]);
    if (!isSwapOn(session, swap)) {
      return;
    }
    requireSwapRow(session, swap);
    if (session.workStarts !== workStartsBeforeTheBuild) {
      throw new Error('its process worked since the build began');
    }
    if (hasWorkOutsideTurn(session)) {
      throw new Error('background work or a permission card');
    }
    swap.record = {
      ...swap.record,
      controls: controlValuesOf(
        session.slots.controls(),
        session.confirmedPicks,
      ),
    };
    swap.oldEnd = endForRestart(session, { termAfterMs: SWAP_TERM_AFTER_MS });
    const isOldEnded = await swap.oldEnd;
    if (!isSwapOn(session, swap)) {
      return;
    }
    if (!isOldEnded) {
      throw new Error('its old process may still run');
    }
    swap.stage = 'starting';
    session.isCarriedStart = true;
    session.nextControls = swap.record.controls ?? null;
    startProcess(session, harness, profile, 'carried');
    swap.newProcessStart = session.processStarts;
  }

  function swapRecordOf(
    session: HeldSession,
    swap: SwapState,
    { beforeTokens, reason }: SwapRequest,
    textPath: string,
    startedAt: number,
  ): SwapRecord {
    const { hostId, processId } = session;
    if (hostId === null || processId === null) {
      throw new Error('no running process');
    }
    const row = requireSwapRow(session, swap);
    const isMail = row !== null && carriesMail(row);
    return {
      from: hostId,
      to: null,
      fromProcessId: processId,
      toProcessId: null,
      message: row === null || isMail ? null : userMessageOf(row),
      mailIds: row?.mail?.map(({ id }) => id) ?? [],
      pins: session.pins,
      controls: controlValuesOf(
        session.slots.controls(),
        session.confirmedPicks,
      ),
      path: textPath,
      line: { beforeTokens: beforeTokens(), reason, startedAt },
    };
  }

  function swapRowOf(
    session: HeldSession,
    { queuedId }: SwapState,
  ): QueuedMessage | null {
    const row = session.slots
      .queued()
      .find((queued) => queued.id === queuedId && isUnsent(queued));
    return row ?? null;
  }

  function requireSwapRow(
    session: HeldSession,
    swap: SwapState,
  ): QueuedMessage | null {
    const row = swapRowOf(session, swap);
    if (row === null && swap.queuedId !== null) {
      throw new Error('its message left the queue');
    }
    return row;
  }

  function isSwapHere(session: HeldSession, swap: SwapState): boolean {
    return (
      !isDetached &&
      held.get(session.sessionId) === session &&
      session.swap === swap &&
      session.waiting === null
    );
  }

  function isSwapOn(session: HeldSession, swap: SwapState): boolean {
    return (
      isSwapHere(session, swap) &&
      isSwapping(session) &&
      !session.isStopRequested &&
      !swap.isUndoing
    );
  }

  function failSwap(session: HeldSession, swap: SwapState, why: string) {
    if (!isSwapOn(session, swap)) {
      return;
    }
    if (swap.oldEnd !== null) {
      void undoSwap(session, why);
      return;
    }
    log(`swap of ${session.sessionId} given up: ${why}`);
    swap.onFailed?.(why);
    releaseSwap(session, swap.stopAsked ? 'stopped' : 'refused');
  }

  function clearSwap(session: HeldSession, outcome: SwapOutcome) {
    const { swap } = session;
    session.swap = null;
    swap?.call?.settle(outcome);
    historyMayBeReadable();
  }

  function releaseSwap(session: HeldSession, outcome: SwapOutcome) {
    const wasRecorded = session.swap !== null && session.swap.record !== null;
    clearSwap(session, outcome);
    clearRestartSlot(session);
    if (wasRecorded) {
      save();
    }
    updateActivity(session);
  }

  function parkSwap(session: HeldSession) {
    const { swap } = session;
    const isParked = swap?.stage === 'recovering';
    if (swap === null || isParked || !isSwapping(session)) {
      return;
    }
    clearSwap(session, 'stopped');
    swap.tellSessionEnded?.();
    if (swap.record !== null) {
      session.swap = {
        ...swapStateOf(swap.rowId, 'recovering', swap.record, swap.queuedId),
        oldEnd: swap.oldEnd,
      };
    }
  }

  function stopSwap(session: HeldSession) {
    if (session.swap?.stage === 'recovering') {
      log(`swap of ${session.sessionId} recovers; not stopped`);
    } else if (session.swap?.stage === 'building') {
      stopBuildingSwap(session);
    } else if (session.swap !== null) {
      session.swap.stopAsked = true;
      log(`swap of ${session.sessionId} stops at its turn's start`);
    }
  }

  function stopBuildingSwap(session: HeldSession) {
    if (session.swap?.stage !== 'building') {
      return;
    }
    log(`swap of ${session.sessionId} stopped`);
    releaseSwap(session, 'stopped');
    skipSendWait(session);
  }

  function endSwapForStop(session: HeldSession) {
    const { swap } = session;
    const isRunningSwap = isSwapping(session) && session.slots.info().running;
    if (swap === null || swap.stage === 'recovering' || !isRunningSwap) {
      return;
    }
    if (swap.stage === 'building') {
      releaseSwap(session, 'stopped');
      return;
    }
    const isOldProcessHeld =
      swap.stage === 'ending' && session.process !== null;
    if (isOldProcessHeld) {
      return;
    }
    if (swap.stage === 'ending') {
      session.restartedProcessStart = null;
    }
    swap.isStopped = true;
    void undoSwap(session, 'its row was stopped');
  }

  async function saveAndWriteFirst(session: HeldSession, swap: SwapState) {
    try {
      await saveOrThrow();
    } catch (error) {
      failSwap(session, swap, `its new id was not saved: ${errorText(error)}`);
      return;
    }
    if (isSwapOn(session, swap)) {
      writeFirstMessage(session, swap);
    }
  }

  function writeFirstMessage(session: HeldSession, swap: SwapState) {
    const row = swapRowOf(session, swap);
    const order =
      row === null ? nextHeldOrder(session) : rowOrderOf(session, row);
    const goOnMessage = { text: swap.goOnText ?? '', images: [] };
    swap.stage = 'written';
    let entryId: string;
    try {
      entryId =
        row === null
          ? deliverStartingTurn(
              session,
              goOnMessage,
              order,
              null,
              false,
              swap.lead,
            )
          : writeQueuedRow(session, row, swap.lead);
    } catch (error) {
      swap.stage = 'starting';
      failSwap(
        session,
        swap,
        `its first message was not sent: ${errorText(error)}`,
      );
      return;
    }
    swap.first = {
      row,
      order,
      entryId,
      follower: session.reviewWaiters.get(entryId) ?? null,
    };
    if (row !== null) {
      tellTypedWritten(session, row);
    }
  }

  function harnessTurnStarted(session: HeldSession) {
    if (isAwaitingSwapTurn(session)) {
      finishSwap(session);
    } else if (session.interruptsNextTurn) {
      session.interruptsNextTurn = false;
      interruptNow(session);
    }
  }

  function finishedSwapOf(
    record: SwapRecord,
    to: string,
    at: number,
  ): CarriedSwap {
    const recorded = deps.carried.chainOf(to).at(-1);
    return recorded?.from === record.from
      ? recorded
      : carriedSwapOf(record, to, at);
  }

  function finishSwap(session: HeldSession, at = deps.clock.now()): void {
    const { swap, sessionId } = session;
    const record = swap?.record ?? null;
    const to = record?.to ?? null;
    if (swap === null || record === null || to === null) {
      return;
    }
    const finished = finishedSwapOf(record, to, at);
    const entries = session.slots.entries();
    const hasLine = entries.some(({ id }) => id === restartEntryIdOf(to));
    if (!hasLine) {
      session.slots.replaceEntries(
        withEntryBefore(entries, restartEntryOf(finished), swap.firstEntryId),
      );
    }
    session.finishedSwap = finished.line.afterTokens === null ? finished : null;
    const { projectDir, profile } = session.slots.info();
    deps.emit('conversationCarried', {
      sessionId,
      fromHostSessionId: record.from,
      toHostSessionId: to,
      projectDir,
      profile,
      titles: sessions.titles(sessionId) ?? NO_TITLES,
      sent: session.sent,
      at: finished.at,
      ...ephemeralKeyOf(session.ephemeral),
    });
    swap.stage = 'done';
    historyMayBeReadable();
    clearRestartSlot(session);
    swap.call?.settle('swapped');
    log(`swap of ${sessionId} done: ${record.from} goes on as ${to}`);
    if (swap.stopAsked && session.process !== null) {
      interruptNow(session);
    }
    void recordSwap(session, swap, finished);
  }

  async function recordSwap(
    session: HeldSession,
    swap: SwapState,
    finished: CarriedSwap,
  ) {
    await deps.carried.swapDone(finished);
    if (session.swap === swap) {
      session.swap = null;
      save();
    }
  }

  function completeAfterTokens(session: HeldSession, event: UsageAgentEvent) {
    const { finishedSwap } = session;
    const isCounted =
      event.agentId === MAIN_AGENT_ID && event.contextTokens > 0;
    if (finishedSwap === null || !isCounted) {
      return;
    }
    session.finishedSwap = null;
    const completed = {
      ...finishedSwap,
      line: { ...finishedSwap.line, afterTokens: event.contextTokens },
    };
    session.slots.putEntry(restartEntryOf(completed));
    void deps.carried.swapDone(completed);
  }

  async function undoSwap(session: HeldSession, why: string): Promise<void> {
    const { swap } = session;
    const record = swap?.record ?? null;
    const isUndoable = swap !== null && isSwapping(session) && !swap.isUndoing;
    if (!isUndoable || record === null) {
      return;
    }
    swap.isUndoing = true;
    log(`swap of ${session.sessionId} undone: ${why}`);
    swap.onFailed?.(why);
    try {
      await takeSwapBack(session, swap, record, why);
    } catch (error) {
      if (isSwapHere(session, swap)) {
        const text = errorText(error);
        log(`old conversation of ${session.sessionId} not started: ${text}`);
        restAfterSwap(session, swap, 'undone', { code: null, error: text });
      }
    }
  }

  async function takeSwapBack(
    session: HeldSession,
    swap: SwapState,
    record: SwapRecord,
    why: string,
  ) {
    const wasWritten = swap.stage === 'written';
    session.isCarriedStart = false;
    const { processId: latestProcessId } = session;
    const [isOldEnded, isNewEnded] = await Promise.all([
      swap.oldEnd,
      session.process === null
        ? isExitKnown(swap.newEnd)
        : endReplaced(session),
    ]);
    const unendedIds = [
      ...(isOldEnded === false ? [record.fromProcessId] : []),
      ...(isNewEnded || latestProcessId === null ? [] : [latestProcessId]),
    ];
    const areEnded = await endEachHosted(session, unendedIds);
    const isTaken =
      wasWritten && (await firstMessageOf(session, record.to)) !== null;
    if (!isSwapHere(session, swap)) {
      return;
    }
    session.unendedIds = areEnded ? [] : unendedIds;
    if (isTaken) {
      restOnNewConversation(session, swap, record, why);
      return;
    }
    showUndoneIdle(session);
    putFirstBack(session, swap, record.message);
    if (session.hostId !== record.from) {
      setCarriedHostId(session, record.from);
    }
    session.processId = record.fromProcessId;
    session.pins = record.pins;
    session.nextControls = swap.record?.controls ?? null;
    swap.record = null;
    await saveOrThrow().catch((error: unknown) =>
      log(`undone swap of ${session.sessionId} not saved: ${errorText(error)}`),
    );
    if (!isSwapHere(session, swap)) {
      return;
    }
    if (swap.isStopped) {
      session.isStopRequested = true;
      restAfterSwap(session, swap, 'stopped', { code: null, error: null });
      return;
    }
    if (!areEnded) {
      restAfterSwap(session, swap, 'undone', {
        code: null,
        error: NOT_ENDED_TEXT,
      });
      return;
    }
    const harness = harnessOfRow(session);
    startProcess(session, harness, profileOfRow(session, harness), 'resume');
    const isWritten = writeFirstAgain(session, swap);
    session.interruptsNextTurn = swap.stopAsked && isWritten;
    clearSwap(session, 'undone');
    clearRestartSlot(session);
    save();
  }

  async function firstMessageOf(
    session: HeldSession,
    hostSessionId: string | null,
  ): Promise<FirstMessage | null> {
    if (hostSessionId === null) {
      return null;
    }
    try {
      const harness = harnessOfRow(session);
      const entries = await harness.history(
        hostSessionId,
        session.slots.info().projectDir,
        profileDirOf(profileOfRow(session, harness)),
        null,
      );
      return entries.find(isFirstMessage) ?? null;
    } catch (error) {
      log(
        `history of ${hostSessionId} not read for its undo: ${errorText(error)}`,
      );
      return null;
    }
  }

  function restOnNewConversation(
    session: HeldSession,
    swap: SwapState,
    { to }: SwapRecord,
    why: string,
  ) {
    const { first } = swap;
    if (first !== null) {
      session.writtenMessages.delete(first.entryId);
      const follower = takeFirstFollower(session, first);
      if (follower !== null) {
        settleReview(follower, session.turnCount);
      }
    }
    finishSwap(session);
    forgetRestart(session);
    session.isStopRequested = swap.isStopped;
    swap.tellSessionEnded?.();
    const error = swap.isStopped ? null : why;
    restEnded(
      session,
      swap.newEnd ?? { code: null, error },
      deps.harnessLabelOf(session.slots.info().harness),
      to,
      false,
    );
  }

  function restAfterSwap(
    session: HeldSession,
    swap: SwapState,
    outcome: SwapOutcome,
    exit: ProcessExit,
  ) {
    clearSwap(session, outcome);
    swap.tellSessionEnded?.();
    restEnded(
      session,
      exit,
      deps.harnessLabelOf(session.slots.info().harness),
      session.hostId,
      false,
    );
  }

  function showUndoneIdle(session: HeldSession) {
    session.harnessActivity = 'idle';
    session.wroteSinceIdle = false;
    if (session.slots.info().activity !== 'idle') {
      session.slots.setInfo({ activity: 'idle' });
      updateActiveTime(session);
    }
  }

  function putFirstBack(
    session: HeldSession,
    swap: SwapState,
    message: OutgoingMessage | null,
  ) {
    const { first, firstEntryId } = swap;
    if (firstEntryId !== null) {
      session.slots.replaceEntries(
        session.slots.entries().filter(({ id }) => id !== firstEntryId),
      );
    }
    const queued = session.slots.queued();
    if (first === null) {
      const isMissing = message !== null && swapRowOf(session, swap) === null;
      if (isMissing) {
        const row = newQueuedRow(session, message, null);
        swap.queuedId = row.id;
        setQueued(session, [row, ...queued]);
      }
      return;
    }
    session.writtenMessages.delete(first.entryId);
    const follower = takeFirstFollower(session, first);
    if (follower !== null) {
      tellPrefixes(follower.prefixes, null, log);
      follower.prefixes = [];
    }
    if (first.row === null) {
      return;
    }
    session.rowOrders.set(first.row.id, first.order);
    if (follower?.holdsRound === true) {
      followReview(session, first.row.id, follower);
    }
    setQueued(session, [first.row, ...queued]);
  }

  function takeFirstFollower(
    session: HeldSession,
    { follower, entryId }: SwapFirstMessage,
  ): ReviewCall | null {
    const isWaiting =
      follower !== null &&
      (session.reviewWaiters.get(entryId) === follower ||
        session.reviewsAwaitingTurn.includes(follower));
    if (!isWaiting) {
      return null;
    }
    session.reviewWaiters.delete(entryId);
    session.reviewsAwaitingTurn = session.reviewsAwaitingTurn.filter(
      (review) => review !== follower,
    );
    return follower;
  }

  function writeFirstAgain(session: HeldSession, swap: SwapState): boolean {
    const row = swapRowOf(session, swap);
    if (row === null) {
      return false;
    }
    try {
      writeQueuedRow(session, row);
    } catch (error) {
      log(`queued message ${row.id} not sent: ${errorText(error)}`);
      return false;
    }
    if (swap.first === null) {
      tellTypedWritten(session, row);
    }
    return true;
  }

  function recover(
    session: HeldSession,
    list: () => Promise<readonly HostedProcessInfo[] | null>,
  ): Promise<void> {
    if (!isRecovering(session)) {
      return Promise.resolve();
    }
    session.recovery ??= runRecovery(session, list)
      .catch((error: unknown) =>
        log(`recovery of ${session.sessionId} failed: ${errorText(error)}`),
      )
      .finally(() => {
        session.recovery = null;
        historyMayBeReadable();
        updateUnheldCheck();
      });
    return session.recovery;
  }

  async function runRecovery(
    session: HeldSession,
    list: () => Promise<readonly HostedProcessInfo[] | null>,
  ) {
    const loaded = loadedHarnessOf(session);
    if (loaded === null) {
      return;
    }
    const { swap, noteTurnMark: mark } = session;
    session.unheldProcessId = null;
    await swap?.oldEnd;
    await session.historyRead;
    const hosted = await list();
    if (swap?.stage === 'recovering' && isSwapHere(session, swap)) {
      await recoverSwap(session, swap, loaded, hosted);
    } else if (mark !== null && isMarkHere(session, mark)) {
      await recoverNoteTurn(session, mark, loaded, hosted);
    }
    const showsHistory =
      !isDetached &&
      held.get(session.sessionId) === session &&
      session.waiting === null &&
      (session.process !== null || !isRecovering(session));
    if (showsHistory) {
      await historyReadOf(session, loaded.profile, loaded.harness);
    }
  }

  function isMarkHere(session: HeldSession, mark: NoteTurnMark): boolean {
    return (
      !isDetached &&
      held.get(session.sessionId) === session &&
      session.noteTurnMark === mark &&
      session.waiting === null
    );
  }

  async function recoverSwap(
    session: HeldSession,
    swap: SwapState,
    loaded: LoadedHarness,
    hosted: readonly HostedProcessInfo[] | null,
  ) {
    const { record } = swap;
    if (record === null) {
      return;
    }
    const recovery = recoveryOf(record, swap.rowId, hosted);
    if (hosted === null || recovery.kind === 'wait') {
      waitToRecover(session, hosted !== null);
      return;
    }
    const isAttach =
      recovery.kind === 'keepOld' || recovery.kind === 'attachNew';
    if (!startsRecovery(session, isAttach)) {
      return;
    }
    log(`recovery of ${session.sessionId}: ${recovery.kind}`);
    const areEnded = await endEachHosted(session, recovery.end);
    if (!areEnded || !isSwapHere(session, swap)) {
      return;
    }
    const run: SwapRecovery = { session, swap, record, loaded, hosted };
    switch (recovery.kind) {
      case 'keepOld':
        await keepOldConversation(run);
        break;
      case 'backToOld':
        await goBackToOld(run);
        break;
      case 'attachNew':
        await takeUpNewProcess(run);
        break;
      case 'readNew':
        await readNewConversation(run);
        break;
    }
  }

  function waitToRecover(session: HeldSession, runsElsewhere: boolean) {
    const { sessionId } = session;
    if (!runsElsewhere) {
      log(`recovery of ${sessionId} waits for the session host`);
      return;
    }
    if (!showsOlderHostNotice(session)) {
      addNotice(session, OLDER_HOST_NOTICE_TEXT, 'info');
      log(`recovery of ${sessionId} waits on a process in another app version`);
    }
  }

  function startsRecovery(session: HeldSession, isAttach: boolean): boolean {
    removeOlderHostNotice(session);
    if (session.process !== null) {
      return true;
    }
    if (isAttach && session.attachRejections >= UNHELD_ATTACH_LIMIT) {
      return false;
    }
    if (session.slots.entries().some(({ kind }) => kind !== 'notice')) {
      dropShownConversation(session);
    }
    return true;
  }

  async function endEachHosted(
    session: HeldSession,
    processIds: readonly string[],
  ): Promise<boolean> {
    const ends = await Promise.all(
      processIds.map(async (processId) => {
        try {
          await deps.endHosted(processId);
          return true;
        } catch (error) {
          log(
            `process ${processId} of session ${session.sessionId} not ended: ${errorText(error)}`,
          );
          return false;
        }
      }),
    );
    return ends.every(Boolean);
  }

  async function attachRecovered(
    session: HeldSession,
    { harness, profile }: LoadedHarness,
    hosted: readonly HostedProcessInfo[],
    processId: string | null,
  ): Promise<boolean> {
    const listed = hosted.find(({ id }) => id === processId);
    if (listed === undefined) {
      return true;
    }
    const error = await attachProcess(session, harness, profile, listed);
    if (error === null) {
      return true;
    }
    session.unheldProcessId = null;
    return false;
  }

  async function keepOldConversation(run: SwapRecovery) {
    const { session, swap, record, loaded, hosted } = run;
    const isAttached =
      session.process !== null ||
      (await attachRecovered(session, loaded, hosted, record.fromProcessId));
    if (!isAttached || !isSwapHere(session, swap)) {
      return;
    }
    if (session.process === null) {
      await goBackToOld(run);
      return;
    }
    await setBackAndGoOn(run);
  }

  async function goBackToOld(run: SwapRecovery) {
    const { session, swap } = run;
    dropShownConversation(session);
    session.unheldTurn = null;
    session.exit = null;
    swap.firstEntryId = null;
    await setBackAndGoOn(run);
  }

  async function setBackAndGoOn(run: SwapRecovery) {
    const { session, record, loaded } = run;
    if (!(await setRowBack(run))) {
      return;
    }
    log(`swap of ${session.sessionId} set back: ${record.from} goes on`);
    clearSwap(session, 'undone');
    clearRestartSlot(session);
    await goOnRecovered(session, loaded, session.restoredOrder);
  }

  async function setRowBack({
    session,
    swap,
    record,
  }: SwapRecovery): Promise<boolean> {
    putFirstBack(session, swap, record.message);
    if (session.hostId !== record.from) {
      setCarriedHostId(session, record.from);
    }
    if (session.process === null) {
      session.processId = record.fromProcessId;
      session.nextControls = swap.record?.controls ?? null;
    }
    const isDue = record.pins.due || session.pins.due;
    session.pins = { ...record.pins, due: isDue };
    swap.record = null;
    let isSaved = true;
    try {
      await saveOrThrow();
    } catch (error) {
      isSaved = false;
      log(
        `recovered swap of ${session.sessionId} not saved: ${errorText(error)}`,
      );
    }
    if (isSaved && isSwapHere(session, swap)) {
      return true;
    }
    swap.record = { ...record, to: null, toProcessId: null };
    if (isSaved) {
      save();
    }
    return false;
  }

  async function takeUpNewProcess(run: SwapRecovery) {
    const { session, swap, record, loaded, hosted } = run;
    const { toProcessId } = record;
    awaitFirstMessage(swap, session.processStarts + 1);
    const isAttached = await attachRecovered(
      session,
      loaded,
      hosted,
      toProcessId,
    );
    if (!isAttached || !isSwapHere(session, swap)) {
      return;
    }
    const { firstMessage } = swap;
    if (firstMessage !== null) {
      finishRecovery(run, firstMessage);
      if (session.process === null) {
        swap.tellSessionEnded?.();
      }
      await goOnRecovered(session, loaded, session.restoredOrder);
      return;
    }
    letGoOfUnusedProcess(session);
    const isEnded = await endEachHosted(
      session,
      toProcessId === null ? [] : [toProcessId],
    );
    if (isEnded && isSwapHere(session, swap)) {
      await readNewConversation(run);
    }
  }

  function awaitFirstMessage(swap: SwapState, processStart: number) {
    swap.newProcessStart = processStart;
    swap.firstMessage = null;
    swap.firstUsage = null;
  }

  function letGoOfUnusedProcess(session: HeldSession) {
    const { process } = session;
    if (process !== null) {
      process.detach();
      running.delete(process);
    }
    session.process = null;
    session.slots.setInfo({ running: false, pid: null });
    session.pending.clear();
    settleWrittenReviews(session);
    forgetCompaction(session);
    clearBackground(session);
    showUndoneIdle(session);
    dropShownConversation(session);
  }

  async function readNewConversation(run: SwapRecovery) {
    const { session, swap, record, loaded } = run;
    const { to } = record;
    const first = await firstMessageOf(session, to);
    if (!isSwapHere(session, swap)) {
      return;
    }
    if (first === null || to === null) {
      await goBackToOld(run);
      return;
    }
    void deps.carried.swapDone(finishedSwapOf(record, to, first.at));
    await historyReadOf(session, loaded.profile, loaded.harness);
    if (!isSwapHere(session, swap)) {
      return;
    }
    finishRecovery(run, first);
    swap.tellSessionEnded?.();
    await settleLostTurn(session);
    await goOnRecovered(session, loaded, session.restoredOrder);
  }

  function finishRecovery(
    { session, swap, record }: SwapRecovery,
    first: FirstMessage,
  ) {
    swap.firstEntryId = first.id;
    finishSwap(session, first.at);
    if (swap.firstUsage !== null) {
      completeAfterTokens(session, swap.firstUsage);
    }
    takeRecordedMail(session, [
      ...record.mailIds,
      ...mailIdsIn(withoutCarriedText(first.text)),
    ]);
  }

  function takeRecordedMail(session: HeldSession, ids: readonly number[]) {
    const taken = new Set(ids);
    if (taken.size === 0) {
      return;
    }
    session.takenMailIds = new Set([...session.takenMailIds, ...taken]);
    tellMailTaken(session, [...taken]);
    takeOutMailRows(session, (row) => takenMailOf(session, row).length > 0);
  }

  // Takes the unsent rows `isOut` picks out of the queue, settling each
  // follower null; their messages return nowhere.
  function takeOutMailRows(
    session: HeldSession,
    isOut: (row: QueuedMessage) => boolean,
  ) {
    const rows = session.slots
      .queued()
      .filter((row) => isUnsent(row) && isOut(row));
    for (const row of rows) {
      session.rowOrders.delete(row.id);
      settleReviewNotTakenIn(session, row.id);
    }
    if (rows.length > 0) {
      setQueued(
        session,
        session.slots.queued().filter((row) => !rows.includes(row)),
      );
      save();
    }
  }

  function takenMailOf(
    session: HeldSession,
    { mail }: OutgoingMessage,
  ): readonly number[] {
    const ids = mail?.map(({ id }) => id) ?? [];
    return ids.filter((id) => session.takenMailIds.has(id));
  }

  function tellMailTaken(session: HeldSession, ids: readonly number[]) {
    deps.emit('mailTakenInLate', {
      sessionId: session.sessionId,
      ids,
      turn: session.turnCount,
    });
  }

  async function goOnRecovered(
    session: HeldSession,
    { harness, profile }: LoadedHarness,
    afterOrder: number,
  ) {
    const { sessionId, exit } = session;
    if (session.process !== null) {
      goOnAttached(session);
      tellAttached(session);
      return;
    }
    const startsProcess =
      !session.isStopRequested &&
      session.slots
        .queued()
        .some((row) => isUnsent(row) && rowOrderOf(session, row) > afterOrder);
    if (startsProcess) {
      try {
        await restingStartOf(session, harness, profile);
      } catch (error) {
        const reason = errorText(error);
        log(`recovered session ${sessionId} not started: ${reason}`);
        send('sessionRested', { sessionId, error: reason });
      }
      return;
    }
    if (exit !== null) {
      addExitNotice(session, exit, harness.info().label);
    }
    showRestingIdle(session);
    send('sessionRested', { sessionId, error: exit?.error ?? null });
    if (session.sent) {
      restoreSavedUsageOrLog(session, profile);
    }
    save();
  }

  function goOnAttached(session: HeldSession) {
    if (session.harnessActivity !== 'idle') {
      session.asksGatesAtIdle = true;
    } else if (!runPendingRestart(session)) {
      writeFirstUnlessInterrupted(session);
    }
  }

  async function recoverNoteTurn(
    session: HeldSession,
    mark: NoteTurnMark,
    loaded: LoadedHarness,
    hosted: readonly HostedProcessInfo[] | null,
  ) {
    const { sessionId, processId } = session;
    const listed = hosted?.find(
      (process) => process.id === processId && process.running,
    );
    if (hosted === null || listed?.current === false) {
      waitToRecover(session, hosted !== null);
      return;
    }
    if (!startsRecovery(session, listed !== undefined)) {
      return;
    }
    if (listed === undefined) {
      await endGoneNoteTurn(session, mark, loaded);
      return;
    }
    if (!(await attachRecovered(session, loaded, hosted, processId))) {
      endNoteTurn(session);
      return;
    }
    if (!isMarkHere(session, mark)) {
      return;
    }
    const { noteTurn } = session;
    if (noteTurn !== null) {
      stopMarkedNoteTurn(session, mark, noteTurn, loaded).catch(
        (error: unknown) =>
          log(`note turn in ${sessionId} not ended: ${errorText(error)}`),
      );
      return;
    }
    if (session.process === null && session.exit === null) {
      await endGoneNoteTurn(session, mark, loaded);
      return;
    }
    log(`note turn in ${sessionId} was never written`);
    clearNoteTurnMark(session);
    save();
    await goOnRecovered(session, loaded, 0);
  }

  function clearNoteTurnMark(session: HeldSession) {
    session.noteTurnMark = null;
    historyMayBeReadable();
  }

  async function endGoneNoteTurn(
    session: HeldSession,
    mark: NoteTurnMark,
    loaded: LoadedHarness,
  ) {
    const { sessionId, hostId } = session;
    if (hostId !== null) {
      await deps.carried.noteEnded({
        hostSessionId: hostId,
        from: mark.from,
        to: deps.clock.now(),
      });
    }
    if (!isMarkHere(session, mark)) {
      return;
    }
    log(`note turn in ${sessionId} ended with its process`);
    clearNoteTurnMark(session);
    save();
    await settleLostTurn(session);
    await goOnRecovered(session, loaded, 0);
  }

  async function stopMarkedNoteTurn(
    session: HeldSession,
    mark: NoteTurnMark,
    turn: NoteTurn,
    loaded: LoadedHarness,
  ) {
    const { sessionId, hostId } = session;
    if (!turn.isOver) {
      armCompactionDeadline(session);
      if (session.process === null || !mark.isWorking) {
        turn.processEnded();
      }
      turn.stop();
    }
    await turn.ended;
    if (hostId !== null) {
      await settleNoteEnd(session, turn, hostId, { kind: 'stopped' }, NO_NOTE);
    }
    if (!isMarkHere(session, mark)) {
      return;
    }
    clearNoteTurnMark(session);
    releaseNoteTurn(session, turn);
    log(`note turn in ${sessionId} ended: stopped`);
    deps.emit('noteTurnFinished', { sessionId });
    await goOnRecovered(session, loaded, 0);
  }

  function dropSendWait(session: HeldSession) {
    const wait = session.sendWait;
    session.sendWait = null;
    wait?.skip();
  }

  function setHoldReason(
    session: HeldSession,
    rowId: string,
    holdReason: string | null,
  ) {
    setQueued(
      session,
      session.slots
        .queued()
        .map((queued) =>
          queued.id === rowId ? { ...queued, holdReason } : queued,
        ),
    );
    save();
  }

  // Takes `row` out of the queue after a failed start, whose send rejects: a
  // follower of it settles null with no mail event and no prefix told.
  function takeOutQueued(session: HeldSession, row: QueuedMessage) {
    session.rowOrders.delete(row.id);
    session.reviewWaiters.get(row.id)?.settle(null);
    session.reviewWaiters.delete(row.id);
    setQueued(
      session,
      session.slots.queued().filter((queued) => queued.id !== row.id),
    );
    save();
  }

  // The first verdict of the gates not in `asked`, which it adds each gate it
  // asks to: those added `first`, then the rest, each in registration order;
  // null with no running process to compact, no verdict, or no host id yet or a
  // clear pending: a new conversation has nothing to compact.
  function askSendGates(
    session: HeldSession,
    message: UserMessage,
    asked: Set<SendGateRegistration>,
  ): SendGateVerdict | null {
    const { sessionId, hostId } = session;
    const isNewConversation = hostId === null || session.pendingClear !== null;
    if (session.process === null || isNewConversation) {
      return null;
    }
    const inAskOrder = [...sendGateRegistrations]
      .filter((registration) => !asked.has(registration))
      .toSorted((a, b) => Number(b.isFirst) - Number(a.isFirst));
    for (const registration of inAskOrder) {
      asked.add(registration);
      try {
        const verdict = registration.gate({
          sessionId,
          hostSessionId: hostId,
          text: message.text,
          now: deps.clock.now(),
        });
        if (verdict !== null) {
          return verdict;
        }
      } catch (error) {
        log(`send gate failed in ${sessionId}: ${errorText(error)}`);
      }
    }
    return null;
  }

  // Queues `message` as the held row and starts the compaction, returning the
  // row; null when `compact` throws, which takes the row back out.
  function holdForCompaction(
    session: HeldSession,
    message: OutgoingMessage,
    reason: string,
  ): QueuedMessage | null {
    const { sessionId } = session;
    const row = appendQueued(session, message, reason);
    save();
    log(`send held in ${sessionId}: ${reason}`);
    if (!startAppCompaction(session, reason)) {
      session.rowOrders.delete(row.id);
      setQueued(
        session,
        session.slots.queued().filter((queued) => queued.id !== row.id),
      );
      save();
      return null;
    }
    return row;
  }

  // Asks the process for a compaction under `reason`; false, logged, when
  // `compact` throws.
  function startAppCompaction(session: HeldSession, reason: string): boolean {
    session.compactionReason = reason;
    session.isOnlyAppCompaction = true;
    try {
      session.process?.compact();
    } catch (error) {
      session.compactionReason = null;
      session.isOnlyAppCompaction = false;
      log(
        `compaction not started in ${session.sessionId}: ${errorText(error)}`,
      );
      return false;
    }
    armCompactionDeadline(session);
    return true;
  }

  // A compaction that hangs would hold every queued row, mail included, until
  // the harness gives up on its own, which has taken hours: past the deadline
  // chat interrupts it, and its end writes the queue. A note turn past it fails.
  function armCompactionDeadline(session: HeldSession) {
    clearCompactionDeadline(session);
    const deadlineMs = currentCompactionDeadlineMs(session.sessionId);
    if (deadlineMs === null) {
      return;
    }
    session.compactionDeadline = deps.timers.set(() => {
      session.compactionDeadline = null;
      const isCompacting =
        session.compactionReason !== null ||
        session.slots.info().compaction !== null;
      if (held.get(session.sessionId) !== session) {
        return;
      }
      const noteTurn = runningNoteTurnOf(session);
      if (noteTurn !== null) {
        noteTurn.fail(`it passed its ${deadlineMs} ms deadline`);
        return;
      }
      if (!isCompacting) {
        return;
      }
      log(
        `compaction in ${session.sessionId} passed its ${deadlineMs} ms deadline: interrupting it`,
      );
      skipCompaction(session, { keepsBackgroundTasks: true });
    }, deadlineMs);
  }

  function clearCompactionDeadline(session: HeldSession) {
    if (session.compactionDeadline !== null) {
      deps.timers.clear(session.compactionDeadline);
      session.compactionDeadline = null;
    }
  }

  // Why `compact` starts nothing in `session` now; null when it can start one.
  function compactRefusal(session: HeldSession | undefined): string | null {
    if (session === undefined || isDetached) {
      return 'not held';
    }
    if (session.process === null || session.attaching !== null) {
      return 'no running process';
    }
    if (session.sendWait !== null) {
      return 'a send gate waits';
    }
    if (isHoldUp(session)) {
      return 'a hold is up';
    }
    if (session.noteTurn !== null) {
      return 'a note turn runs';
    }
    if (isSwappingOrRecovering(session)) {
      return 'a swap runs';
    }
    if (session.slots.info().compaction !== null) {
      return 'a compaction runs';
    }
    if (isRestartStarting(session)) {
      return 'a restart starts';
    }
    if (session.slots.info().activity !== 'idle') {
      return 'not idle';
    }
    return null;
  }

  // The `compact` export: the compaction shows from the call, so a message
  // sent before the harness reports its start queues behind it.
  function compact(sessionId: string, reason: string): boolean {
    const session = held.get(sessionId);
    const refusal = compactRefusal(session);
    if (session === undefined || refusal !== null) {
      log(`compact for session ${sessionId} ignored: ${refusal}`);
      return false;
    }
    if (!startAppCompaction(session, reason)) {
      return false;
    }
    log(`compacting ${sessionId}: ${reason}`);
    setCompaction(session, {
      trigger: 'app',
      reason,
      startedAt: deps.clock.now(),
    });
    return true;
  }

  async function sendAllNow(
    sessionId: string,
    message: OutgoingMessage | null,
  ) {
    const session = held.get(sessionId);
    const sendNow = () => sendAllNowSettled(sessionId, message);
    if (!session?.attaching) {
      await sendNow();
      return;
    }
    const waiting = holdSaved(session, message, null);
    await afterAttach(session, () => waiting.resume(sendNow));
  }

  async function sendAllNowSettled(
    sessionId: string,
    message: OutgoingMessage | null,
  ) {
    const session = held.get(sessionId);
    if (session === undefined) {
      log(`sendAllNow for unknown session ${sessionId} ignored`);
      return;
    }
    refuseWhileWaiting(session);
    userSent(session);
    if (isSwappingOrRecovering(session)) {
      if (message !== null) {
        appendQueued(session, message);
        save();
      }
      stopBuildingSwap(session);
      retryGivenUpRecovery(session);
      return;
    }
    if (session.noteTurn !== null || session.sendWait !== null) {
      if (message !== null) {
        appendQueued(session, message);
        save();
      }
      stopNoteTurnOrSkipWait(session);
      return;
    }
    if (isHoldUp(session)) {
      if (message !== null) {
        appendQueued(session, message);
        save();
      }
      skipCompaction(session);
      return;
    }
    if (isRestartStarting(session)) {
      if (message !== null) {
        appendQueued(session, message);
        save();
      }
      return;
    }
    if (!waits(session)) {
      if (message !== null) {
        await writeAtIdle(session, message, () =>
          sendAllNow(sessionId, message),
        );
      }
      return;
    }
    const hasUnsent = session.slots.queued().some(isUnsent);
    if (!hasUnsent && message === null) {
      log(`nothing to send now in ${sessionId}`);
      return;
    }
    if (message !== null) {
      appendQueued(session, message);
    }
    let isChanged = message !== null;
    for (const row of session.slots.queued().filter(isUnsent)) {
      if (!writeRowNow(session, row)) {
        break;
      }
      isChanged = true;
    }
    if (isChanged) {
      save();
    }
  }

  async function sendIntoTurn(
    sessionId: string,
    message: OutgoingMessage,
  ): Promise<boolean> {
    return afterAttach(held.get(sessionId), () =>
      sendIntoTurnSettled(sessionId, message),
    );
  }

  function sendIntoTurnSettled(
    sessionId: string,
    message: OutgoingMessage,
  ): Promise<boolean> {
    const session = held.get(sessionId);
    if (session === undefined) {
      log(`sendIntoTurn for unknown session ${sessionId} ignored`);
      return Promise.resolve(false);
    }
    refuseWhileWaiting(session);
    if (!takesMessagesIntoTurn(session)) {
      log(
        `message not sent into the turn of ${sessionId}: no turn takes it in`,
      );
      return Promise.resolve(false);
    }
    if (message.byUser === true) {
      userSent(session);
    }
    const entryId = writeIntoTurn(session, message);
    if (entryId === null) {
      return Promise.resolve(false);
    }
    return new Promise((resolve) => {
      session.intoTurnWaiters.set(entryId, resolve);
    });
  }

  // The harness reports the turn running, with no compaction, note turn or swap
  // running, no hold up and no gate's wait open.
  function takesMessagesIntoTurn(session: HeldSession): boolean {
    return (
      isTurnRunning(session) &&
      session.sendWait === null &&
      session.noteTurn === null &&
      !isSwappingOrRecovering(session) &&
      session.slots.info().compaction === null &&
      !isHoldUp(session)
    );
  }

  // Writes `message` plainly into the running turn as a queued row that never
  // returns to the box, and returns the entry id the row is marked with; null
  // when the write throws, which leaves no row.
  function writeIntoTurn(
    session: HeldSession,
    message: OutgoingMessage,
  ): string | null {
    const row = appendQueued(session, message);
    session.intoTurnRowIds.add(row.id);
    const entryId = writeRowNow(session, row, true)
      ? sentEntryIdOf(session, row.id)
      : null;
    if (entryId === null) {
      session.intoTurnRowIds.delete(row.id);
      session.rowOrders.delete(row.id);
      setQueued(
        session,
        session.slots.queued().filter((queued) => queued.id !== row.id),
      );
    }
    save();
    return entryId;
  }

  // A call no queued row or written entry carries once the send returns
  // settles null.
  async function sendForReview(
    sessionId: string,
    message: OutgoingMessage,
  ): Promise<number | null> {
    const taken = Promise.withResolvers<number | null>();
    const review: ReviewCall = {
      settle: (turn) => {
        if (turn === null) {
          log(`review message to ${sessionId} not taken in`);
        }
        taken.resolve(turn);
      },
      isFollowed: false,
      prefixes: [],
      holdsRound: true,
    };
    await afterAttach(held.get(sessionId), () =>
      sendForReviewSettled(sessionId, message, review),
    );
    if (!review.isFollowed) {
      review.settle(null);
    }
    return taken.promise;
  }

  async function sendForReviewSettled(
    sessionId: string,
    message: OutgoingMessage,
    review: ReviewCall,
  ) {
    const session = held.get(sessionId);
    if (session === undefined) {
      log(`sendForReview for unknown session ${sessionId} ignored`);
      return;
    }
    refuseWhileWaiting(session);
    const found = mailFoundIn(session, message);
    if (found !== null) {
      await found;
      log(`mail not sent to ${sessionId}: its conversation showed it`);
      return;
    }
    const isRefusedMail =
      message.byUser !== true && refusesMail(session, message);
    if (isRefusedMail || !takesMessagesIntoTurn(session)) {
      await sendSettled(sessionId, message, review);
      return;
    }
    if (message.byUser === true) {
      userSent(session);
    }
    const entryId = writeIntoTurn(session, message);
    if (entryId !== null) {
      followReview(session, entryId, review);
    }
  }

  function sentEntryIdOf(session: HeldSession, rowId: string): string | null {
    const row = session.slots.queued().find((queued) => queued.id === rowId);
    return row?.sentEntryId ?? null;
  }

  function queue(
    session: HeldSession,
    message: OutgoingMessage,
  ): QueuedMessage {
    const row = appendQueued(session, message);
    save();
    log(`queued a message in session ${session.sessionId}`);
    return row;
  }

  function appendQueued(
    session: HeldSession,
    message: OutgoingMessage,
    holdReason: string | null = null,
  ): QueuedMessage {
    const row = newQueuedRow(session, message, holdReason);
    setQueued(session, [...session.slots.queued(), row]);
    return row;
  }

  // A row for `message`, stamped next in the order written.
  function newQueuedRow(
    session: HeldSession,
    message: OutgoingMessage,
    holdReason: string | null,
  ): QueuedMessage {
    session.queuedCount += 1;
    const row = {
      ...message,
      id: `queued-${session.queuedCount}`,
      sentEntryId: null,
      holdReason,
    };
    session.rowOrders.set(row.id, nextHeldOrder(session));
    return row;
  }

  function nextHeldOrder(session: HeldSession): number {
    session.heldCount += 1;
    return session.heldCount;
  }

  // Writes `message` led by `lead` and the send `prefixes`, as
  // `writtenMessageOf` lays them out, to the agent and returns the harness's id of the entry the agent
  // adds when it takes it in, which `takeIn` matches. The title candidate is
  // `message`'s own text, unless `isTitleCandidate` is false. The row keeps
  // the message's approvals once the write returned.
  function deliver(
    session: HeldSession,
    message: OutgoingMessage,
    isNow = false,
    prefixes: readonly SendPrefix[] = [],
    isTitleCandidate = true,
    lead = '',
  ): string {
    const { process } = session;
    if (process === null) {
      throw new Error(`session ${session.sessionId} has no running process`);
    }
    const written = writtenMessageOf(message, prefixes, lead);
    const entryId = isNow
      ? process.send(written, { now: true })
      : process.send(written);
    session.isOnlyAppCompaction = false;
    session.wroteSinceIdle = true;
    const titles =
      isTitleCandidate &&
      firstMessageTitleToSet(session, message.text) !== null;
    if (titles) {
      session.titleCandidates.set(entryId, {
        text: message.text,
        wasSent: false,
      });
    }
    const approvals = withApprovals(session.approvals, message.approvals ?? []);
    const hasNewApproval = approvals.length > session.approvals.length;
    const opensConversation = !session.sent;
    if (opensConversation || hasNewApproval) {
      session.sent = true;
      session.approvals = approvals;
      save();
    }
    deps.emit('messageSent', {
      sessionId: session.sessionId,
      entryId: rowEntryId(entryId, session.processStarts),
    });
    return entryId;
  }

  // Tells `typedSent` of a message just written to the agent that the user
  // typed.
  function tellTypedWritten(session: HeldSession, message: OutgoingMessage) {
    if (message.typed === true) {
      deps.emit('typedSent', {
        sessionId: session.sessionId,
        text: message.text,
        images: message.images.length,
      });
    }
  }

  // Delivers a message that has no queued row, led by `lead` and `prefixes`,
  // holding it without them until its entry arrives under `order`; returns the
  // entry id.
  function deliverWritten(
    session: HeldSession,
    message: OutgoingMessage,
    order: number,
    prefixes: readonly SendPrefix[],
    isTitleCandidate = true,
    lead = '',
  ): string {
    const entryId = deliver(
      session,
      message,
      false,
      prefixes,
      isTitleCandidate,
      lead,
    );
    session.writtenMessages.set(entryId, { message, order });
    return entryId;
  }

  // Delivers a message that starts a turn as `deliverWritten` does, led by the
  // send prefixes the readers owe the row; slash text takes none. Once the
  // write returns, `review`, or a new tracker when a prefix was read, takes
  // the prefixes and follows the entry. A write that throws tells each prefix
  // `returned` and rethrows. Returns the entry id.
  function deliverStartingTurn(
    session: HeldSession,
    message: OutgoingMessage,
    order: number,
    review: ReviewCall | null,
    isTitleCandidate = true,
    lead = '',
  ): string {
    const prefixes = isSlashText(message.text) ? [] : readSendPrefixes(session);
    let entryId: string;
    try {
      entryId = deliverWritten(
        session,
        message,
        order,
        prefixes,
        isTitleCandidate,
        lead,
      );
    } catch (error) {
      tellPrefixes(prefixes, null, log);
      throw error;
    }
    const follower = review ?? (prefixes.length > 0 ? trackerOf() : null);
    follower?.prefixes.push(...prefixes);
    followReview(session, entryId, follower);
    return entryId;
  }

  // The prefix of each reader with text, in registration order; a prefix read
  // with no text, or naming mail the conversation took in or its process still
  // holds, hears `returned` at once, and a reader that named mail taken in is
  // read once more. None while the texts written into a turn the agent began
  // have not settled.
  function readSendPrefixes(session: HeldSession): SendPrefix[] {
    if (session.isPrefixIntoTurnUnsettled) {
      return [];
    }
    const prefixes: SendPrefix[] = [];
    for (const { read } of sendPrefixReaders) {
      try {
        const first = readSendPrefix(session, read);
        const { prefix } = first.namedTaken
          ? readSendPrefix(session, read)
          : first;
        if (prefix !== null) {
          prefixes.push(prefix);
        }
      } catch (error) {
        log(`send prefix reader threw: ${errorText(error)}`);
      }
    }
    return prefixes;
  }

  function readSendPrefix(
    session: HeldSession,
    read: SendPrefixReader,
  ): { prefix: SendPrefix | null; namedTaken: boolean } {
    const prefix = read({ rowId: session.sessionId });
    takeAnsweredIn(session, prefix?.text ?? '');
    const ids = mailIdsIn(prefix?.text ?? '');
    const takenIds = ids.filter((id) => session.takenMailIds.has(id));
    const namedTaken = takenIds.length > 0;
    if (namedTaken) {
      tellMailTaken(session, takenIds);
    }
    const isWritten =
      prefix?.text !== '' &&
      !namedTaken &&
      waitsForMail(session, ids).length === 0;
    if (prefix !== null && !isWritten) {
      tellPrefixes([prefix], null, log);
    }
    return { prefix: isWritten ? prefix : null, namedTaken };
  }

  // A turn the agent began on its own takes the owed texts by a write into that
  // turn alone, never `send`, so nothing wakes the row. The prefixes follow the
  // written entry as a `sendForReview` call does: queued in a turn that is then
  // refused, they hear `returned`.
  function sendPrefixIntoTurn(session: HeldSession) {
    if (!takesMessagesIntoTurn(session)) {
      return;
    }
    const prefixes = readSendPrefixes(session);
    if (prefixes.length === 0) {
      return;
    }
    const message = writtenMessageOf({ text: '', images: [] }, prefixes, '');
    const tracker = trackerOf(prefixes, () => {
      session.isPrefixIntoTurnUnsettled = false;
    });
    session.isPrefixIntoTurnUnsettled = true;
    const entryId = writeIntoTurn(session, message);
    if (entryId === null) {
      settleReview(tracker, null);
      return;
    }
    followReview(session, entryId, tracker);
  }

  // The written message under `entryId` titles the row once its harness reports
  // it reached the model, even if its turn failed, or at once from a harness
  // that reports no delivery; a local command, whose delivery goes from `sent`
  // to null, titles nothing.
  function settleTitleCandidate(
    session: HeldSession,
    entryId: string,
    delivery: UserDelivery | null,
  ) {
    const candidate = session.titleCandidates.get(entryId);
    if (candidate === undefined) {
      return;
    }
    if (delivery === 'sent') {
      candidate.wasSent = true;
      return;
    }
    session.titleCandidates.delete(entryId);
    const isLocalCommand = delivery === null && candidate.wasSent;
    if (isLocalCommand) {
      return;
    }
    const title = firstMessageTitleToSet(session, candidate.text);
    session.titleCandidates.clear();
    if (title !== null) {
      sessions.setTitle(session.sessionId, 'firstMessage', title);
      save();
    }
  }

  // The first-message title `text` gives the row, or null when it gives none:
  // a row whose first-message title is already set, such as a cleared one,
  // keeps it; a message with no title text, such as an images-only one or an
  // app note alone, or a row sessions no longer holds, sets none.
  function firstMessageTitleToSet(
    session: HeldSession,
    text: string,
  ): string | null {
    const titles = sessions.titles(session.sessionId);
    const isRowGone = titles === null;
    const hasFirstMessageTitle =
      titles !== null && titles.firstMessage !== null;
    if (isRowGone || hasFirstMessageTitle) {
      return null;
    }
    return firstMessageTitleOf(text);
  }

  async function launch(request: LaunchRequest): Promise<string> {
    requireAttachableImages(request.message);
    const harness = requireHarnessOfProfile(deps.harnesses, request.profile);
    await deps.roles.refresh();
    const { sessionId } = startNew(
      { ...request, harness: harness.id, role: request.role ?? null },
      'launched',
      { select: false },
      {
        unattended: request.unattended === true,
        permissions: request.permissions ?? 'default',
        role: request.role ?? deps.roles.defaultRole(),
        headless: request.headless === true,
        instructions: request.instructions ?? [],
        owner: request.owner ?? null,
        controls: request.controls ?? {},
        ephemeral: request.ephemeral === true,
        startedBy: request.startedBy ?? null,
        cards: request.cards ?? [],
        ...(request.title === undefined ? {} : { launchTitle: request.title }),
      },
      request.message,
    );
    log(
      'projectDir' in request
        ? `launched session ${sessionId} in ${request.projectDir}`
        : `launched session ${sessionId} in project ${request.project}`,
    );
    return sessionId;
  }

  // Each check runs where `launch` runs it, so a prepared run fails where a
  // live launch would. `requireNotDetached` is left out: it opens nothing. A
  // prepared run's row is restored from its record, which an ephemeral row
  // never has. A prepared run starts with nobody present, under controls its
  // caller capped, so it never launches permissive.
  async function prepareLaunch(
    request: LaunchRequest,
    env: Readonly<Record<string, string>>,
  ): Promise<PreparedLaunch> {
    if (request.ephemeral === true) {
      throw new Error('chat cannot prepare an ephemeral launch');
    }
    if (request.permissions === 'auto') {
      throw new Error('chat cannot prepare a permissive launch');
    }
    requireAttachableImages(request.message);
    const harness = requireHarnessOfProfile(deps.harnesses, request.profile);
    const profile = requireProfile(
      deps.harnesses.profilesOf(harness.id),
      request.profile,
    );
    const { projectDir } = resolveTarget({
      ...request,
      harness: harness.id,
      role: request.role ?? null,
    });
    const controls = request.controls ?? {};
    requireDeclaredControls(harness.startControls(), controls);
    const hostSessionId = deps.randomUuid();
    const rowId = deps.randomUuid();
    const processId = `${hostSessionId}-1-${deps.clock.now()}`;
    const headless = request.headless === true;
    const instructions = request.instructions ?? [];
    await deps.roles.refresh();
    const roleName = request.role ?? deps.roles.defaultRole();
    const role = startRoleOf(roleName, true);
    const start: AgentStart = {
      processId,
      sessionId: hostSessionId,
      resume: false,
      projectDir,
      profileDir: profileDirOf(profile),
      controls,
      instructions: instructionsOf(
        { rowId, startedBy: null, cards: [], start: true },
        role,
        instructions,
        headless,
        false,
        null,
      ).texts,
      idleCompactMinTokens: currentIdleCompactMinTokens(rowId),
      rowId,
      permissions: 'default',
      role: agentRoleOf(role),
    };
    const spawn = await harness.prepareRun(start, request.message, env);
    const firstMessage = firstMessageTitleOf(request.message.text);
    log(`prepared session ${hostSessionId} in ${projectDir}`);
    return {
      spawn,
      adopt: {
        hostSessionId,
        processId,
        rowId,
        projectDir,
        harness: harness.id,
        profile: request.profile,
        headless,
        unattended: request.unattended === true,
        instructions,
        owner: request.owner ?? null,
        controls,
        titles: { ...NO_TITLES, firstMessage },
        role: roleName,
      },
    };
  }

  // The folders a project covers: a folder project's expanded folder, a pool
  // project's clones.
  function foldersOf(project: ChatProject): readonly string[] {
    if (project.kind === 'folder') {
      return [deps.paths.expandTilde(project.folder, deps.homeDir)];
    }
    return requirePoolProvider(project.name).folders(project.pool);
  }

  // A stable sort, so rows of equal `modified` keep folder order, then each
  // folder's own.
  async function projectPastSessions(
    projectName: string,
    profileName: string,
  ): Promise<ProjectPastSessionRow[]> {
    const folders = foldersOf(projectNamed(projectName));
    const lists = await Promise.all(
      folders.map(async (folder) =>
        (await pastSessions(folder, profileName)).map((row) => ({
          ...row,
          projectDir: folder,
        })),
      ),
    );
    return lists.flat().toSorted((a, b) => b.modified - a.modified);
  }

  // The session chat holds on the row of `hostSessionId`, or swapping from it,
  // if any.
  function holding(hostSessionId: string): HeldSession | undefined {
    const rows = [...held.values()];
    return (
      rows.find((session) => session.hostId === hostSessionId) ??
      rows.find((session) => session.swap?.record?.from === hostSessionId)
    );
  }

  // The row open in the app on `hostSessionId` that chat does not hold, a
  // relay session's; undefined when none is.
  function otherRowOf(hostSessionId: string): string | undefined {
    return [...openHostIds].find(
      ([rowId, hostId]) => hostId === hostSessionId && !held.has(rowId),
    )?.[0];
  }

  // Open in the app on a row chat does not hold: a relay session.
  function isOpenOnOtherRow(hostSessionId: string): boolean {
    return otherRowOf(hostSessionId) !== undefined;
  }

  // A session with a row that belongs to a plugin, which only its owner shows.
  function isOwned(hostSessionId: string): boolean {
    const existing = holding(hostSessionId);
    return existing !== undefined && existing.owner !== null;
  }

  // The row holding `hostSessionId`, activated when it has no owner, or null
  // when chat holds none; throws when the session is open on a row chat does
  // not hold, or on a row whose owner is not `owner`.
  function activateRowOf(
    hostSessionId: string,
    owner: string | null,
  ): string | null {
    const existing = holding(hostSessionId);
    if (existing !== undefined) {
      if (existing.owner !== owner) {
        throw new Error(
          `session ${hostSessionId} is open for ${ownerName(existing.owner)}, not ${ownerName(owner)}`,
        );
      }
      if (existing.owner === null) {
        sessions.activate(existing.sessionId);
      }
      return existing.sessionId;
    }
    if (isOpenOnOtherRow(hostSessionId)) {
      throw new Error(`session ${hostSessionId} is already open in the app`);
    }
    return null;
  }

  // A skipped record holding queued or returned messages stays saved, so they
  // are not lost.
  function keepSkipped(record: SavedSession) {
    const carriedCount = (record.swap?.message ?? null) === null ? 0 : 1;
    const heldCount =
      record.queued.length + record.returned.length + carriedCount;
    if (heldCount === 0) {
      return;
    }
    skippedRecords.push(record);
    log(
      `session ${record.hostSessionId} not restored; its ${heldCount} queued or returned message(s) stay saved`,
    );
  }

  // Opens the record's row under its saved row id, or under a new one when
  // another session holds that id.
  function openRestoredRow(
    record: SavedSession,
    profileDir: string | null,
    origin: SessionOrigin,
  ): HeldSession {
    const open = (options: OpenOptions) =>
      openRow(
        record.projectDir,
        record.harness,
        record.profile,
        profileDir,
        {
          hostId: record.hostSessionId,
          entries: [],
          sent: record.sent,
          historyPending: record.sent,
          titles: record.titles,
          processId: record.processId,
          launchControls: record.launchControls,
          launchResume: record.launchResume,
          launchHeadless: record.launchHeadless,
          controls: record.controls,
          confirmedPicks: record.confirmedPicks,
          returnedDrops: record.returnedDrops,
          activeMs: record.activeMs,
          origin,
          startedBy: null,
          cards: [],
          unattended: record.unattended,
          permissions: record.permissions,
          isTitledAtLaunch: record.isTitledAtLaunch,
          role: record.role,
          headless: record.headless,
          instructions: record.instructions,
          typed: record.typed,
          owner: record.owner,
          unblockedAt: record.unblockedAt,
          pins: record.pins,
          pastHostSessionIds: record.pastHostSessionIds,
          approvals: record.approvals,
          recordsRecentFolder: true,
          ephemeral: false,
        },
        options,
      );
    const { rowId } = record;
    if (rowId === null) {
      return open({ select: false });
    }
    try {
      return open({ select: false, rowId });
    } catch (error) {
      if (!isRowIdHeldError(error, rowId)) {
        throw error;
      }
      log(
        `session ${record.hostSessionId} restored on a new row: row ${rowId} is held`,
      );
      return open({ select: false });
    }
  }

  function restoreRecord(
    record: SavedSession,
    hosted: readonly HostedProcessInfo[] | null,
  ) {
    const { hostSessionId } = record;
    const holder = holding(hostSessionId);
    if (holder !== undefined) {
      log(`session ${hostSessionId} already open; not restored`);
      takeSavedActiveTime(holder, [record]);
      takeSavedMessages(holder, [record]);
      takeSavedTyped(holder, [record]);
      return;
    }
    const { swap } = record;
    const processId =
      swap === null
        ? record.processId
        : (swap.toProcessId ?? swap.fromProcessId);
    if (processId !== null) {
      processIdsOfHost.set(hostSessionId, processId);
    }
    if (swap !== null) {
      processIdsOfHost.set(swap.from, swap.fromProcessId);
    }
    if (isOpenOnOtherRow(hostSessionId)) {
      log(`session ${hostSessionId} already open; not restored`);
      keepSkipped(record);
      return;
    }
    const harness = deps.harnesses.get(record.harness);
    const profile = registeredProfile(record.harness, record.profile);
    let session: HeldSession;
    try {
      session = openRestoredRow(
        { ...record, processId },
        profile === undefined ? null : profileDirOf(profile),
        'restored',
      );
    } catch (error) {
      log(`session ${hostSessionId} not restored: ${errorText(error)}`);
      keepSkipped(record);
      return;
    }
    session.isAnsweredMailUnread = true;
    if (swap !== null || record.noteTurn !== null) {
      restoreForRecovery(session, record, harness, profile, hosted);
      return;
    }
    takeSavedMessages(session, [record]);
    attachOrRest(session, record, harness, profile, hosted, attachInTurn);
  }

  function restoreForRecovery(
    session: HeldSession,
    record: SavedSession,
    harness: AgentHarness | null,
    profile: HarnessProfile | undefined,
    hosted: readonly HostedProcessInfo[] | null,
  ) {
    const { swap, noteTurn } = record;
    if (swap !== null) {
      session.swap = swapStateOf(
        record.rowId ?? session.sessionId,
        'recovering',
        swap,
        null,
      );
    } else if (noteTurn !== null) {
      session.noteTurnMark = { from: noteTurn.from, isWorking: false };
    }
    takeSavedMessages(session, [{ ...record, swap: null }]);
    session.restoredOrder = session.heldCount;
    if (record.busy) {
      session.unheldTurn = 'quit';
    }
    if (harness === null) {
      session.waiting = { harnessId: record.harness, noticeId: null };
    }
    showWhyNotLoaded(session, record, harness, profile);
    void recover(session, () => Promise.resolve(hosted));
    updateUnheldCheck();
  }

  function showWhyNotLoaded(
    session: HeldSession,
    record: SavedSession,
    harness: AgentHarness | null,
    profile: HarnessProfile | undefined,
  ) {
    if (harness === null) {
      showWaitingNotice(session);
    } else if (profile === undefined) {
      addNotice(
        session,
        missingProfileText(record.profile, deps.harnessLabelOf(record.harness)),
        'error',
      );
    }
  }

  // The profile named `name` that the registry publishes for harness
  // `harnessId`; undefined when it publishes none by that name.
  function registeredProfile(
    harnessId: string,
    name: string,
  ): HarnessProfile | undefined {
    return deps.harnesses
      .profilesOf(harnessId)
      .find((candidate) => candidate.name === name);
  }

  // Attaches a row `openRestoredRow` opened for `record` to its process when
  // `hosted` lists it running in the current host and its harness and profile
  // are known; otherwise rests it, unheld while the host may still run the
  // process, waiting on its harness when `harness` is null, with the
  // older-host, waiting and missing-profile notices that apply, and reads its
  // saved usage. A saved turn is kept while the row is unheld, and told lost
  // when `hosted` shows its process gone.
  function attachOrRest(
    session: HeldSession,
    record: SavedSession,
    harness: AgentHarness | null,
    profile: HarnessProfile | undefined,
    hosted: readonly HostedProcessInfo[] | null,
    runAttach: RunAttach = attachAtOnce,
  ) {
    const entry = hosted?.find((listed) => listed.id === record.processId);
    const runsHere = entry !== undefined && entry.running && entry.current;
    const runsElsewhere =
      entry !== undefined && entry.running && !entry.current;
    const isListUnknown = hosted === null && record.processId !== null;
    const isKnownNotRunning = hosted !== null && !runsHere && !runsElsewhere;
    if (record.busy && (isKnownNotRunning || record.processId !== null)) {
      session.unheldTurn = runsElsewhere ? 'elsewhere' : 'quit';
    }
    if (runsHere && harness !== null && profile !== undefined) {
      void attachProcess(session, harness, profile, entry, runAttach);
      return;
    }
    if (runsHere || runsElsewhere || isListUnknown) {
      session.unheldProcessId = record.processId;
    }
    if (harness === null) {
      session.waiting = { harnessId: record.harness, noticeId: null };
    }
    if (runsElsewhere) {
      addNotice(session, OLDER_HOST_NOTICE_TEXT, 'info');
      log(
        `session ${session.sessionId} waits on process ${record.processId} in another app version`,
      );
    }
    if (isKnownNotRunning) {
      void settleLostTurn(session);
    }
    showWhyNotLoaded(session, record, harness, profile);
    if (record.sent && profile !== undefined) {
      restoreSavedUsageOrLog(session, profile);
    }
    updateUnheldCheck();
  }

  // The row that already holds the run's host session id, or the one its
  // restarts went on as, logged; null when none does. Throws after `detachAll`.
  function adoptedRowOf(runHostId: string): string | null {
    if (isDetached) {
      throw new Error(`session ${runHostId} not adopted: chat is stopping`);
    }
    const hostSessionId = deps.carried.endOf(runHostId);
    const rowId =
      holding(hostSessionId)?.sessionId ?? otherRowOf(hostSessionId);
    if (rowId === undefined) {
      return null;
    }
    log(`session ${hostSessionId} already open as ${rowId}`);
    return rowId;
  }

  // The host list is read before the row opens, so a process it lists running
  // here is attached and no other is started; a list that rejects leaves the
  // row unheld, as `restore` does with an unknown list.
  async function adopt(run: AdoptRequest): Promise<string> {
    const { hostSessionId } = run;
    const rowAtStart = adoptedRowOf(hostSessionId);
    if (rowAtStart !== null) {
      return notedOpenRow(rowAtStart);
    }
    let hosted: readonly HostedProcessInfo[] | null;
    try {
      hosted = await listHost();
    } catch {
      hosted = null;
    }
    await deps.roles.refresh();
    const rowAfterList = adoptedRowOf(hostSessionId);
    if (rowAfterList !== null) {
      return notedOpenRow(rowAfterList);
    }
    const harness = deps.harnesses.get(run.harness);
    const profile = registeredProfile(run.harness, run.profile);
    let record: SavedSession;
    let session: HeldSession;
    try {
      record = adoptedRecordOf(run, harness, log);
      session = openRestoredRow(
        record,
        profile === undefined ? null : profileDirOf(profile),
        'launched',
      );
    } catch (error) {
      log(`session ${hostSessionId} not adopted: ${errorText(error)}`);
      throw error;
    }
    attachOrRest(session, record, harness, profile, hosted);
    if (session.attaching !== null) {
      await session.attaching;
    }
    // A resting row's calls are noted from its history, before any replayed
    // call of the run asks who made it.
    if (session.process === null) {
      await loadHistory(session.sessionId);
    }
    save();
    return session.sessionId;
  }

  // A row chat holds with no process notes its calls from its history before
  // any replayed call of the run asks who made them, as a row adopt opens does.
  async function notedOpenRow(sessionId: string): Promise<string> {
    if (held.get(sessionId)?.process === null) {
      await loadHistory(sessionId);
    }
    return sessionId;
  }

  function restoreSavedUsageOrLog(
    session: HeldSession,
    profile: HarnessProfile,
  ) {
    const { hostId } = session;
    restoreSavedUsage(session, profile).catch((error: unknown) =>
      log(`saved usage of ${hostId} not read: ${errorText(error)}`),
    );
  }

  // Emits the session's saved usage as its row's `agentEvent`, unless the row
  // closed or cleared, or chat stopped, while it was read.
  async function restoreSavedUsage(
    session: HeldSession,
    profile: HarnessProfile,
  ) {
    const { sessionId } = session;
    const { hostId } = session;
    if (hostId === null) {
      return;
    }
    const profileDir = profileDirOf(profile);
    const clearAtRead = session.pendingClear;
    const event = await readSavedUsage(
      harnessOfRow(session),
      hostId,
      session.slots.info().projectDir,
      profileDir,
    );
    if (event === null || isDetached) {
      return;
    }
    const isClearedDuringRead = session.pendingClear !== clearAtRead;
    if (isClosedOrCleared(session, sessionId, hostId) || isClearedDuringRead) {
      return;
    }
    emitSavedUsage(session, hostId, profileDir, event);
  }

  // The session's saved usage, or null when it has none or it cannot be read,
  // so a usage failure never fails the restore or resume reading it.
  async function readSavedUsage(
    harness: AgentHarness,
    hostSessionId: string,
    projectDir: string,
    profileDir: string,
  ): Promise<UsageAgentEvent | null> {
    try {
      return await harness.lastUsage(hostSessionId, projectDir, profileDir);
    } catch (error) {
      log(`saved usage of ${hostSessionId} not read: ${errorText(error)}`);
      return null;
    }
  }

  function emitSavedUsage(
    session: HeldSession,
    hostSessionId: string,
    profileDir: string,
    event: UsageAgentEvent,
  ) {
    deps.emit('agentEvent', {
      sessionId: session.sessionId,
      profileDir,
      hostSessionId,
      event,
      replayed: false,
    });
  }

  function restore(
    saved: SavedSessions,
    hosted: readonly HostedProcessInfo[] | null,
  ) {
    if (isDetached) {
      log('open sessions not restored: chat is stopping');
      return;
    }
    for (const record of saved.sessions) {
      restoreRecord(record, hosted);
    }
    const selection =
      saved.selectedHostSessionId === null
        ? undefined
        : holding(saved.selectedHostSessionId);
    if (selection !== undefined) {
      selectedRowId = selection.sessionId;
      sessions.activate(selection.sessionId);
    }
    isRestored = true;
    save();
  }

  // The saved conversation, or one error notice in its place when it cannot
  // be read, so the session still resumes.
  async function readHistory(
    harness: AgentHarness,
    hostSessionId: string,
    projectDir: string,
    profileDir: string,
    before: number | null,
    unreadId: string,
  ): Promise<ChatEntry[]> {
    try {
      return await harness.history(
        hostSessionId,
        projectDir,
        profileDir,
        before,
      );
    } catch (error) {
      const reason = errorText(error);
      log(`history of ${hostSessionId} not read: ${reason}`);
      return [
        {
          kind: 'notice',
          id: unreadId,
          at: deps.clock.now(),
          text: `Earlier conversation not read: ${reason}`,
          tone: 'error',
          raw: [],
        },
      ];
    }
  }

  function readChain(
    harness: AgentHarness,
    hostSessionId: string,
    projectDir: string,
    profileDir: string,
    before: number | null,
  ): Promise<ChatEntry[]> {
    return chainHistory(
      deps.carried.chainOf(hostSessionId),
      hostSessionId,
      before,
      (id, cut) =>
        readHistory(
          harness,
          id,
          projectDir,
          profileDir,
          cut,
          id === hostSessionId
            ? UNREAD_HISTORY_ID
            : `${UNREAD_HISTORY_ID}:${id}`,
        ),
      (id) => deps.carried.noteSpansOf(id),
    );
  }

  // Starts reading the session's pending earlier conversation, which then
  // pends no more; returns the read while it runs, or null when none does.
  function historyReadOf(
    session: HeldSession,
    profile: HarnessProfile,
    harness: AgentHarness,
  ): Promise<void> | null {
    if (session.historyPending) {
      session.historyPending = false;
      session.historyRead = prependHistory(session, profile, harness).finally(
        () => {
          session.historyRead = null;
          historyMayBeReadable();
        },
      );
    }
    return session.historyRead;
  }

  // Whether the row `sessionId` no longer holds `session`, or `session` left
  // `hostId` for a new one.
  function isClosedOrCleared(
    session: HeldSession,
    sessionId: string,
    hostId: string,
  ): boolean {
    return held.get(sessionId) !== session || session.hostId !== hostId;
  }

  async function prependHistory(
    session: HeldSession,
    profile: HarnessProfile,
    harness: AgentHarness,
  ) {
    const { sessionId } = session;
    const { hostId } = session;
    if (hostId === null) {
      return;
    }
    const clearAtRead = session.pendingClear;
    const history = await readChain(
      harness,
      hostId,
      session.slots.info().projectDir,
      profileDirOf(profile),
      session.historyBefore,
    );
    const isClearedDuringRead = session.pendingClear !== clearAtRead;
    if (
      isDetached ||
      isClosedOrCleared(session, sessionId, hostId) ||
      isClearedDuringRead
    ) {
      return;
    }
    for (const entry of history) {
      if (entry.kind === 'tool') {
        deps.toolCallers.noteToolStarted(
          sessionId,
          entry.toolUseId,
          entry.agentId,
        );
      }
    }
    const entries = withHistoryAhead(history, session.slots.entries());
    session.slots.replaceEntries(entries);
    deps.emit('historyRead', {
      sessionId,
      mailTurnReplies: mailTurnReplies(entries),
    });
  }

  async function loadHistory(sessionId: string): Promise<void> {
    await tryHistory(sessionId);
  }

  async function loadHistoryWhenReadable(
    sessionId: string,
  ): Promise<HistoryLoad> {
    // oxlint-disable-next-line no-unmodified-loop-condition -- `isDetached` is set by detach while the loop awaits
    while (!isDetached) {
      const chance = historyChance.promise;
      const tried = await tryHistory(sessionId);
      if (tried.kind !== 'pending') {
        return tried;
      }
      await chance;
    }
    return { kind: 'gone' };
  }

  function isKnownElsewhere(session: HeldSession): boolean {
    return session.unheldTurn === 'elsewhere' || showsOlderHostNotice(session);
  }

  function isProcessKnown(session: HeldSession): boolean {
    const isGivenUp = session.attachRejections >= UNHELD_ATTACH_LIMIT;
    if (isGivenUp || isKnownElsewhere(session)) {
      return true;
    }
    const isUnsettled =
      isRecovering(session) ||
      session.waiting !== null ||
      session.unheldProcessId !== null;
    return (
      !isUnsettled &&
      (session.slots.info().running || loadedHarnessOf(session) !== null)
    );
  }

  function processSettled(sessionId: string): Promise<void> {
    const session = held.get(sessionId);
    if (session === undefined) {
      return Promise.resolve();
    }
    session.settledWait ??= settleProcess(session).finally(() => {
      session.settledWait = null;
    });
    return session.settledWait;
  }

  async function settleProcess(session: HeldSession): Promise<void> {
    const isHere = () => held.get(session.sessionId) === session && !isDetached;
    while (isHere() && !isProcessKnown(session)) {
      const chance = historyChance.promise;
      if (session.unheldSettling !== null) {
        await Promise.race([chance, session.unheldSettling]);
        continue;
      }
      const isWaiting = isRecovering(session) || session.waiting !== null;
      const loaded = isWaiting ? null : loadedHarnessOf(session);
      const step =
        loaded === null
          ? null
          : await Promise.race([
              chance.then(() => null),
              settleUnheld(session, loaded.harness, loaded.profile),
            ]);
      if (step?.runsElsewhere === true) {
        return;
      }
      const isRefused = step !== null && step.refusal !== null;
      if (isRefused) {
        retryAfterRefusedList();
      }
      if (loaded === null || isRefused) {
        await chance;
      }
    }
  }

  // An attach that finds no process drops the history's cut, so the read waits
  // for its result.
  function tryHistory(sessionId: string): Promise<HistoryTry> {
    return Promise.resolve(
      afterAttach(held.get(sessionId), () => tryHistorySettled(sessionId)),
    );
  }

  async function tryHistorySettled(sessionId: string): Promise<HistoryTry> {
    const session = held.get(sessionId);
    if (session === undefined) {
      return { kind: 'gone' };
    }
    if (session.recovery !== null) {
      await session.recovery;
      if (held.get(sessionId) !== session) {
        return { kind: 'gone' };
      }
    }
    if (isRecovering(session) && session.process === null) {
      return { kind: 'pending' };
    }
    if (!session.historyPending) {
      // Another caller's read may still be running: resolve once its entries land.
      await session.historyRead;
      return { kind: 'read' };
    }
    // A row waiting on its harness, or with a missing harness or profile, reads
    // nothing and leaves the history pending: its notice says why.
    if (session.waiting !== null) {
      return { kind: 'pending' };
    }
    const { harness: harnessId, profile: profileName } = session.slots.info();
    const harness = deps.harnesses.get(harnessId);
    const profile = registeredProfile(harnessId, profileName);
    if (harness === null || profile === undefined) {
      return { kind: 'pending' };
    }
    if (isUnheld(session)) {
      const settled = await settleUnheld(session, harness, profile);
      if (held.get(sessionId) !== session) {
        return { kind: 'gone' };
      }
      if (settled.runsElsewhere) {
        return { kind: 'unreadable', reason: RUNS_ELSEWHERE_REASON };
      }
      // A refused list, or a guard step that found the row changed while it
      // listed, tries again at the next wake: a host connect, a clear, and for
      // a refused list the retry timer.
      if (!settled.readsHistory) {
        if (settled.refusal !== null) {
          retryAfterRefusedList();
        }
        return { kind: 'pending' };
      }
    }
    await historyReadOf(session, profile, harness);
    return { kind: 'read' };
  }

  // A file that cannot be read marks no row archived, so every saved session
  // can still be resumed.
  async function archivedIdsOrNone(): Promise<ReadonlySet<string>> {
    try {
      return await deps.archived.ids();
    } catch (error) {
      log(`archived sessions not read: ${errorText(error)}`);
      return new Set();
    }
  }

  async function pastSessions(
    projectDir: string,
    profileName: string,
  ): Promise<PastSessionRow[]> {
    const harness = requireHarnessOfProfile(deps.harnesses, profileName);
    const profile = requireProfile(
      deps.harnesses.profilesOf(harness.id),
      profileName,
    );
    const [saved, archivedIds] = await Promise.all([
      harness.listSessions(projectDir, profileDirOf(profile)),
      archivedIdsOrNone(),
    ]);
    const titleById = new Map(
      saved.map(({ sessionId, title }) => [sessionId, title]),
    );
    const oldestTitleOf = (hostSessionId: string) =>
      deps.carried
        .chainOf(hostSessionId)
        .flatMap(({ from }) => titleById.get(from) ?? [])
        .at(0);
    return saved
      .filter(
        (past) =>
          !isOpenOnOtherRow(past.sessionId) &&
          !isOwned(past.sessionId) &&
          !deps.carried.isCarriedAway(past.sessionId),
      )
      .map((past) => ({
        hostSessionId: past.sessionId,
        title: oldestTitleOf(past.sessionId) ?? past.title,
        modified: past.modified,
        archived: archivedIds.has(past.sessionId),
      }));
  }

  // Asks each section in registration order, so a later section's
  // `isResumable` also refuses the sessions an earlier one listed.
  async function resumeSections(): Promise<ResumeSectionRows[]> {
    const archivedIds = await archivedIdsOrNone();
    const listed = new Set<string>();
    const isResumable = (hostSessionId: string) =>
      !listed.has(hostSessionId) &&
      !archivedIds.has(hostSessionId) &&
      !deps.carried.isCarriedAway(hostSessionId) &&
      holding(hostSessionId) === undefined &&
      !isOpenOnOtherRow(hostSessionId);
    const answers: ResumeSectionRows[] = [];
    // A copy, so a section registered or removed while one is read changes
    // nothing in this ask.
    for (const { section } of Array.from(resumeSectionRegistrations)) {
      const rows = await rowsOfSection(section, isResumable);
      for (const row of rows) {
        listed.add(row.hostSessionId);
      }
      if (rows.length > 0) {
        answers.push({ title: section.title, rows });
      }
    }
    return answers;
  }

  // The section's rows; none when they cannot be read, logged.
  async function rowsOfSection(
    section: ResumeSection,
    isResumable: (hostSessionId: string) => boolean,
  ): Promise<ResumeSectionRow[]> {
    try {
      return await section.rows(isResumable);
    } catch (error) {
      log(`resume section ${section.title} not read: ${errorText(error)}`);
      return [];
    }
  }

  async function resume(request: ResumeRequest): Promise<string> {
    const harness =
      request.harness === undefined
        ? requireHarnessOfProfile(deps.harnesses, request.profile)
        : requireHarness(deps.harnesses, request.harness);
    const profile = requireProfile(
      deps.harnesses.profilesOf(harness.id),
      request.profile,
    );
    const { projectDir } = request;
    const hostSessionId = deps.carried.endOf(request.hostSessionId);
    const pastHostSessionIds = deps.carried
      .chainOf(hostSessionId)
      .map(({ from }) => from);
    const owner = request.owner ?? null;
    const rowAtStart = activateRowOf(hostSessionId, owner);
    if (rowAtStart !== null) {
      return withResumedRole(rowAtStart, request.role);
    }
    const titles = {
      ...NO_TITLES,
      firstMessage: firstMessageTitleOf(request.title),
    };
    const [listed] = await Promise.all([listHost(), deps.roles.refresh()]);
    const knownProcessId = processIdsOfHost.get(hostSessionId);
    const runningOfSession = listed.filter(
      (hosted) =>
        hosted.running &&
        (hosted.id === knownProcessId ||
          hosted.id.startsWith(`${hostSessionId}-`)),
    );
    const rowAfterList = activateRowOf(hostSessionId, owner);
    if (rowAfterList !== null) {
      return withResumedRole(rowAfterList, request.role);
    }
    const instructions = request.instructions ?? [];
    const select = request.owner === undefined;
    const role = request.role ?? deps.roles.defaultRole();
    const runningHere = runningOfSession.find((hosted) => hosted.current);
    if (runningHere !== undefined) {
      const attached = openAndAttach(
        harness,
        profile,
        projectDir,
        {
          hostId: hostSessionId,
          titles,
          hosted: runningHere,
          instructions,
          owner,
          headless: request.headless === true,
          role,
          pastHostSessionIds,
        },
        select,
      );
      return attached.sessionId;
    }
    if (runningOfSession.length > 0) {
      throw new Error(OLDER_HOST_REFUSAL_TEXT);
    }
    const profileDir = profileDirOf(profile);
    const [entries, usage] = await Promise.all([
      readChain(harness, hostSessionId, projectDir, profileDir, null),
      readSavedUsage(harness, hostSessionId, projectDir, profileDir),
    ]);
    const rowAfterRead = activateRowOf(hostSessionId, owner);
    if (rowAfterRead !== null) {
      return withResumedRole(rowAfterRead, request.role);
    }
    const session = openAndStart(
      harness,
      profile,
      projectDir,
      {
        hostId: hostSessionId,
        resume: true,
        entries,
        titles,
        origin: 'resumed',
        startedBy: null,
        cards: [],
        unattended: false,
        permissions: 'default',
        role,
        headless: request.headless === true,
        instructions,
        owner,
        controls: {},
        recordsRecentFolder: true,
        ephemeral: false,
        pastHostSessionIds,
      },
      { select },
    );
    if (usage !== null) {
      emitSavedUsage(session, hostSessionId, profileDir, usage);
    }
    return session.sessionId;
  }

  function setRole(sessionId: string, role: string | null) {
    const session = held.get(sessionId);
    if (session === undefined) {
      log(`setRole for unknown session ${sessionId} ignored`);
      return;
    }
    if (session.role === role) {
      return;
    }
    session.role = role;
    save();
    roleListeners.tell({ sessionId, role });
  }

  // The resumed row `rowId`, given the request's `role` when it names one.
  function withResumedRole(rowId: string, role: string | undefined): string {
    if (role !== undefined) {
      setRole(rowId, role);
    }
    return rowId;
  }

  // Ends the session's process, interrupting its turn first, and rests the
  // row with no exit notice and no mark; the process's later events are no
  // longer live. Does nothing for a resting session.
  function endForClear(session: HeldSession) {
    const { process } = session;
    if (process === null) {
      return;
    }
    const { sessionId } = session;
    if (session.slots.info().activity !== 'idle') {
      process.interrupt();
    }
    process
      .end()
      .catch((error: unknown) =>
        log(`session ${sessionId} end failed: ${errorText(error)}`),
      );
    session.slots.setInfo({ running: false, pid: null });
    session.process = null;
    showRestingIdle(session);
  }

  async function clear(sessionId: string) {
    const session = held.get(sessionId);
    if (session === undefined) {
      log(`clear for unknown session ${sessionId} ignored`);
      return;
    }
    refuseWhileWaiting(session);
    if (isDetached) {
      log(`clear for session ${sessionId} ignored: chat is stopping`);
      return;
    }
    if (session.attaching !== null) {
      throw new Error(`session ${sessionId} is still attaching`);
    }
    if (isRestartStarting(session) || isSwappingOrRecovering(session)) {
      throw new Error(`session ${sessionId} is restarting`);
    }
    const harness = harnessOfRow(session);
    const profile = profileOfRow(session, harness);
    if (session.unheldProcessId !== null) {
      log(
        `session ${sessionId} cleared; process ${session.unheldProcessId} left running on the session host`,
      );
      session.unheldProcessId = null;
    }
    session.unendedIds = [];
    session.unheldTurn = null;
    updateUnheldCheck();
    stopNoteTurn(session);
    endNoteTurn(session);
    dropSendWait(session);
    forgetRestart(session);
    loginRetries.forget(sessionId);
    setBlocked(session, null);
    contextReset(session, true);
    endForClear(session);
    session.slots.setInfo({ activeTime: NO_ACTIVE_TIME });
    clearCompaction(session, profileDirOf(profile));
    session.pending.clear();
    letGoOfProcess(session);
    // A clear already pending keeps the `sent` and `approvals` from before it.
    // A row with no host id has nothing reported to clear.
    if (session.hostId !== null && session.pendingClear === null) {
      session.pendingClear = {
        sent: session.sent,
        approvals: session.approvals,
      };
    }
    session.sent = false;
    session.approvals = [];
    session.historyPending = false;
    session.historyBefore = null;
    // A history try that listed the host while the clear dropped the row's
    // unheld process returned pending: the cleared row pends no more.
    historyMayBeReadable();
    session.slots.replaceEntries([
      nextNotice(session, 'Conversation cleared', 'info'),
    ]);
    save();
    let isStarted: boolean;
    try {
      isStarted = await restingStartOf(session, harness, profile);
    } catch (error) {
      save();
      send('sessionRested', { sessionId, error: null });
      throw error;
    }
    if (!isStarted) {
      log(`session ${sessionId} cleared with no process started`);
      return;
    }
    log(
      `conversation cleared in ${path.basename(session.slots.info().projectDir)}`,
    );
  }

  async function restart(sessionId: string) {
    const session = held.get(sessionId);
    if (session === undefined) {
      log(`restart for unknown session ${sessionId} ignored`);
      return;
    }
    if (isDetached) {
      log(`restart for session ${sessionId} ignored: chat is stopping`);
      return;
    }
    refuseWhileWaiting(session);
    if (isSwappingOrRecovering(session)) {
      throw new Error(`session ${sessionId} is restarting`);
    }
    const hasConversation =
      session.hostId !== null && session.pendingClear === null && session.sent;
    if (!hasConversation) {
      addAnswer(session, NOTHING_TO_RESTART_TEXT, 'info');
      return;
    }
    if (session.restart !== null) {
      const isWaiting = session.restart.stage === 'pending';
      if (isWaiting && !isBusyForRestart(session)) {
        // Its background work ended at idle and no turn followed.
        await runRestart(session, session.restart);
        return;
      }
      log(
        `restart for session ${sessionId} ignored: a restart already waits or runs`,
      );
      if (isWaiting) {
        answerRestartWaits(session);
      }
      return;
    }
    const run: RestartRun = {
      stage: 'pending',
      processStart: null,
      callSettled: Promise.withResolvers<void>(),
      compaction: 'ask',
    };
    session.restart = run;
    if (isBusyForRestart(session)) {
      waitToRestart(session, run);
      return;
    }
    await runRestart(session, run);
    await run.callSettled.promise;
  }

  function waitToRestart(session: HeldSession, run: RestartRun) {
    run.stage = 'pending';
    answerRestartWaits(session);
    log(`restart of session ${session.sessionId} waits for the row to idle`);
    run.callSettled.resolve();
  }

  function answerRestartWaits(session: HeldSession) {
    // Work outside the turn outlasts the turn, so its notice wins.
    const waitsText = hasWorkOutsideTurn(session)
      ? RESTART_WAITS_FOR_WORK_TEXT
      : RESTART_WAITS_TEXT;
    addAnswer(session, waitsText, 'info');
  }

  // Runs the row's waiting restart unless the row is busy; true while it
  // holds the queue, so no queued message goes ahead of it: it runs now, or
  // the turn alone keeps it waiting. Background work or a waiting card lets
  // the queue go, as at a live idle.
  function runPendingRestart(session: HeldSession): boolean {
    const run = session.restart;
    if (run?.stage !== 'pending') {
      return false;
    }
    if (hasWorkOutsideTurn(session)) {
      return false;
    }
    if (isTurnBusyForRestart(session)) {
      return true;
    }
    runRestart(session, run).catch((error: unknown) =>
      log(
        `restart of session ${session.sessionId} failed: ${errorText(error)}`,
      ),
    );
    return true;
  }

  // A permission card answered or a resting start settling brings no idle of
  // its own: a restart they kept waiting runs now when the row's process is
  // idle. Background work ending does not: Claude usually runs a turn of its
  // own on a task's notification or a subagent's hand-back, and the idle after
  // it runs the restart; when none follows, the next turn's idle or a second
  // `/restart` runs it.
  function runPendingRestartAtIdle(session: HeldSession) {
    const isIdle =
      session.process !== null &&
      session.harnessActivity === 'idle' &&
      !session.isStopRequested;
    if (isIdle) {
      runPendingRestart(session);
    }
  }

  // At a live idle of the row's `processStart`th process: the restart's own
  // process compacts when its run or a gate asks for it and otherwise ends the
  // restart, and any other idle runs a waiting restart.
  function restartAtIdle(session: HeldSession, processStart: number) {
    const run = session.restart;
    const isRestartsProcess =
      run?.stage === 'starting' && run.processStart === processStart;
    const compactionReason = isRestartsProcess
      ? restartCompactionReason(session, run)
      : null;
    if (isRestartsProcess && compactionReason !== null) {
      startRestartCompaction(session, run, compactionReason);
      return;
    }
    if (isRestartsProcess) {
      finishRestart(session, null);
      writeFirstUnlessInterrupted(session);
      return;
    }
    runPendingRestart(session);
  }

  function restartCompactionReason(
    session: HeldSession,
    { compaction }: RestartRun,
  ): string | null {
    if (compaction === 'never') {
      return null;
    }
    if (compaction === 'ask') {
      return restartCompacts(session) ? RESTART_COMPACTION_REASON : null;
    }
    return compaction.reason;
  }

  function askRestartGates(session: HeldSession): WaitVerdict | null {
    const { hostId } = session;
    if (session.process === null || hostId === null) {
      return null;
    }
    for (const { gate } of restartGates) {
      try {
        const verdict = gate({
          rowId: session.sessionId,
          hostSessionId: hostId,
        });
        if (verdict !== null) {
          return verdict;
        }
      } catch (error) {
        log(`restart gate failed in ${session.sessionId}: ${errorText(error)}`);
      }
    }
    return null;
  }

  function restartGoesOnAfterWait(
    session: HeldSession,
    run: RestartRun,
    outcome: WaitOutcome | null,
  ): boolean {
    if (outcome === null) {
      return false;
    }
    if (outcome.action === 'taken') {
      forgetRestart(session);
      letQueueGo(session);
      return false;
    }
    if (isBusyForRestart(session)) {
      waitToRestart(session, run);
      letQueueGo(session);
      return false;
    }
    switch (outcome.action) {
      case 'send':
        run.compaction = 'never';
        break;
      case 'next':
        run.compaction = 'ask';
        break;
      case 'compact':
        run.compaction = { reason: outcome.reason };
        break;
    }
    return true;
  }

  // The restart gates are asked first, and the run stays `pending` while one
  // waits. A throw rests a row it left with no process, since its old process is
  // gone, and ends the run.
  async function runRestart(session: HeldSession, run: RestartRun) {
    const verdict = askRestartGates(session);
    if (verdict !== null) {
      const wait = openWait(session, 'restart', null, verdict);
      const outcome = sendWaitSettled(session, wait, await wait.settled);
      if (!restartGoesOnAfterWait(session, run, outcome)) {
        return;
      }
    }
    run.stage = 'starting';
    log(`session ${session.sessionId} restarted`);
    try {
      const harness = harnessOfRow(session);
      const profile = profileOfRow(session, harness);
      await restartProcess(session, run, harness, profile);
    } catch (error) {
      const isRowHere = held.get(session.sessionId) === session && !isDetached;
      if (isRowHere && session.process === null) {
        restAfterFailedRestart(session, error);
      }
      if (session.restart === run) {
        forgetRestart(session);
      }
      throw error;
    }
  }

  // Settles an unheld process first, as a send does; a row that leaves busy
  // keeps the restart waiting. A running row's process ends before the start.
  async function restartProcess(
    session: HeldSession,
    run: RestartRun,
    harness: AgentHarness,
    profile: HarnessProfile,
  ) {
    if (isUnheld(session)) {
      const settled = await settleUnheld(session, harness, profile);
      requireRestartable(session, run);
      if (settled.refusal !== null) {
        throw new Error(settled.refusal);
      }
      if (isBusyForRestart(session)) {
        waitToRestart(session, run);
        return;
      }
    }
    if (session.slots.info().running) {
      await endForRestart(session);
      await startForRestart(session, run, harness, profile, true);
      return;
    }
    // Shared with every resting start asked for meanwhile, so none starts a
    // second process.
    session.restingStart = startForRestart(
      session,
      run,
      harness,
      profile,
      false,
    )
      .then(() => true)
      .finally(() => {
        session.restingStart = null;
      });
    await session.restingStart;
  }

  // The old process's end is awaited, so two processes never write one
  // transcript; `running` stays true across it.
  function endForRestart(
    session: HeldSession,
    options?: { termAfterMs: number },
  ): Promise<boolean> {
    letGoForRestart(session);
    return endReplaced(session, options);
  }

  async function endReplaced(
    session: HeldSession,
    options?: { termAfterMs: number },
  ): Promise<boolean> {
    const { sessionId, process } = session;
    const replaced: ReplacedProcess = {
      processStart: session.processStarts,
      exit: null,
    };
    session.replaced = replaced;
    session.pending.clear();
    session.restartedProcessStart = session.processStarts;
    session.processStarts += 1;
    session.process = null;
    session.slots.setInfo({ pid: null });
    try {
      await process?.end(options);
      return isExitKnown(replaced.exit);
    } catch (error) {
      log(`session ${sessionId} end failed: ${errorText(error)}`);
      return false;
    }
  }

  // A resume of the row's host id once its pending history read, its answered
  // mail's read and a roles refresh settle; it writes no queued row, since the
  // restart's compaction goes first. On a running row's swap a user's
  // interrupt's hold on the queue outlives it, so the compaction's end writes
  // none of the rows it holds.
  async function startForRestart(
    session: HeldSession,
    run: RestartRun,
    harness: AgentHarness,
    profile: HarnessProfile,
    isSwap: boolean,
  ) {
    const reading = historyReadOf(session, profile, harness);
    await Promise.all([
      reading,
      deps.roles.refresh(),
      readAnsweredMail(session, harness, profile),
    ]);
    requireRestartable(session, run);
    refuseWhileWaiting(session);
    const { interruptHold } = session;
    startProcess(session, harness, profile, 'resume');
    if (isSwap) {
      session.interruptHold = interruptHold;
    }
    run.processStart = session.processStarts;
    save();
  }

  // Throws when the row closed, rested or chat began stopping while the
  // restart awaited.
  function requireRestartable(session: HeldSession, run: RestartRun) {
    const { sessionId } = session;
    if (held.get(sessionId) !== session) {
      throw new Error(`session ${sessionId} closed while restarting`);
    }
    if (isDetached) {
      throw new Error(`session ${sessionId} not restarted: chat is stopping`);
    }
    if (session.restart !== run) {
      throw new Error(`session ${sessionId} rested while restarting`);
    }
  }

  // Whether any restart compaction gate asks the row's restart to compact; a
  // gate that throws is logged and counts as false.
  function restartCompacts(session: HeldSession): boolean {
    const { hostId } = session;
    if (hostId === null) {
      return false;
    }
    return [...restartCompactGates].some(({ gate }) => {
      try {
        return gate({ rowId: session.sessionId, hostSessionId: hostId });
      } catch (error) {
        log(`restart compact gate threw: ${errorText(error)}`);
        return false;
      }
    });
  }

  // Nothing was written while a restart's process started or a note turn ran:
  // the queue's first message goes now, unless a user's interrupt holds the
  // queue.
  function writeFirstUnlessInterrupted(session: HeldSession) {
    if (session.interruptHold === null) {
      writeFirstQueued(session);
    }
  }

  // Ends the row's restart with its info notice and `sessionRestarted`:
  // `compaction` is how its compaction ended, 'not started' when it could not
  // start one, null when it ran none.
  function finishRestart(
    session: HeldSession,
    compaction: CompactionOutcome | 'not started' | null,
  ) {
    const { sessionId } = session;
    forgetRestart(session);
    addAnswer(
      session,
      restartedText(compaction, rulesChangeAhead(session)),
      'info',
    );
    log(
      `session ${sessionId} restart ended (compaction ${compaction ?? 'none'})`,
    );
    deps.emit('sessionRestarted', {
      sessionId,
      compacted: compaction === 'done',
    });
  }

  // Whether the row's next turn may carry changed pinned blocks.
  function rulesChangeAhead(session: HeldSession): boolean {
    const note = pinsNoteOf(session);
    return note === 'unread' || (note !== null && note.text !== null);
  }

  // Sends write again behind the compaction; one that does not start ends the
  // restart and writes the queue's first message at once.
  function startRestartCompaction(
    session: HeldSession,
    run: RestartRun,
    reason: string,
  ) {
    if (!startAppCompaction(session, reason)) {
      finishRestart(session, 'not started');
      writeFirstUnlessInterrupted(session);
      return;
    }
    setCompaction(session, {
      trigger: 'app',
      reason,
      startedAt: deps.clock.now(),
    });
    run.stage = 'compacting';
    run.callSettled.resolve();
  }

  // The due row's note of changed pinned blocks with the blocks it was read
  // against; 'unread' while a reader has not read its blocks; null when not
  // due.
  function pinsNoteOf(
    session: HeldSession,
  ): { text: string | null; current: readonly string[] } | 'unread' | null {
    if (!session.pins.due) {
      return null;
    }
    const current = currentInstructions(
      session,
      startRoleOf(session.role, false),
      false,
    );
    if (current.unread) {
      return 'unread';
    }
    return {
      text: pinsChangedNote(session.pins.held, current.texts),
      current: current.texts,
    };
  }

  // Chat's own send prefix, read before every `addSendPrefix` reader: a due
  // row's next turn leads with what changed in its pinned blocks.
  function pinsPrefixOf(rowId: string): SendPrefix | null {
    const session = held.get(rowId);
    if (session === undefined) {
      return null;
    }
    const note = pinsNoteOf(session);
    if (note === null || note === 'unread') {
      return null;
    }
    if (note.text === null) {
      session.pins = pinsUnchanged(session.pins, note.current);
      save();
      return null;
    }
    const movesAtRead = session.pinMoves;
    const compactionsAtRead = session.pinCompactions;
    return {
      text: appNoteBlock('chat', note.text),
      delivered: () => {
        if (session.pinCompactions !== compactionsAtRead) {
          return;
        }
        const taken = pinsTaken(session.pins, note.current);
        session.pins = { ...taken, due: session.pinMoves !== movesAtRead };
        log(`session ${rowId} took in its changed pins`);
        save();
      },
    };
  }

  // Drops the row's restart, waiting or running; its `restart` call resolves.
  function forgetRestart(session: HeldSession) {
    const run = session.restart;
    session.restart = null;
    run?.callSettled.resolve();
  }

  // The row really stops: the old process's `ended` was not live, so none of
  // this happened on it. A row the restart found running reports its process
  // ended as a crash carrying the start's error, as `ended` reports one.
  function restAfterFailedRestart(session: HeldSession, error: unknown) {
    const { sessionId, hostId } = session;
    dropSendWait(session);
    const wasRunning = session.slots.info().running;
    const reason = errorText(error);
    session.slots.setInfo({ running: false, pid: null });
    session.process = null;
    forgetCompaction(session);
    session.pending.clear();
    clearBackground(session);
    showRestingIdle(session);
    addNotice(session, `Restart failed: ${reason}`, 'error');
    save();
    send('sessionRested', { sessionId, error: reason });
    if (wasRunning && hostId !== null) {
      deps.emit('processEnded', {
        sessionId,
        hostSessionId: hostId,
        reason: 'crash',
        code: null,
        error: reason,
        ...ephemeralKeyOf(session.ephemeral),
      });
    }
  }

  function recoveringProcessIdsOf(session: HeldSession): readonly string[] {
    const { swap, noteTurnMark, processId } = session;
    const record = swap?.stage === 'recovering' ? swap.record : null;
    const ids =
      record === null
        ? [noteTurnMark === null ? null : processId]
        : [record.fromProcessId, record.toProcessId];
    return ids.filter((id) => id !== null);
  }

  async function endRecovering(
    session: HeldSession,
    processIds: readonly string[],
  ) {
    const heldId = session.process === null ? null : session.processId;
    await session.recovery;
    await endEachHosted(
      session,
      processIds.filter((id) => id !== heldId),
    );
  }

  // Today's end of a closed row: its process's, then the owned session's.
  function endClosed(session: HeldSession) {
    const { sessionId } = session;
    if (session.unheldProcessId !== null) {
      log(
        `session ${sessionId} closed; process ${session.unheldProcessId} left running on the session host`,
      );
    }
    if (!session.slots.info().running) {
      logCloseExit(session);
      session.owned.end();
      return;
    }
    const ended = session.process?.end() ?? Promise.resolve();
    ended.then(
      () => {
        logCloseExit(session);
        session.owned.end();
      },
      (error: unknown) => {
        log(`session ${sessionId} end failed: ${errorText(error)}`);
        session.owned.end();
      },
    );
  }

  // A resting session's queue holds only saved messages, which `liveFor`
  // skipping it leaves as pending rows. The idle an interrupted turn ends
  // with writes none of the rows left queued.
  function interruptNow(session: HeldSession) {
    if (isSwapping(session)) {
      stopSwap(session);
      return;
    }
    const isTurnBesideNote =
      session.noteTurn?.isOver === true && isTurnRunning(session);
    if (stopNoteTurnOrSkipWait(session) && !isTurnBesideNote) {
      return;
    }
    if (isHoldUp(session)) {
      skipCompaction(session);
      return;
    }
    returnUnsent(session);
    if (isTurnRunning(session)) {
      deps.emit('turnInterrupted', { sessionId: session.sessionId });
      session.interruptHold = 'interruptedTurn';
      session.isTurnStopped = true;
    }
    clearCompactionDeadline(session);
    session.interruptsNextTurn = false;
    session.process?.interrupt();
  }

  function setControl(sessionId: string, controlId: string, value: string) {
    const session = held.get(sessionId);
    if (session !== undefined) {
      refuseWhileWaiting(session);
    }
    if (session === undefined || !session.slots.info().running) {
      throw new Error(`session ${sessionId} has no running process`);
    }
    if (session.attaching !== null) {
      throw new Error(`session ${sessionId} is still attaching`);
    }
    if (session.process === null) {
      pickRestingControl(session, controlId, value);
      return;
    }
    session.process.setControl(controlId, value);
    session.pendingPicks.set(controlId, value);
  }

  // Sets the control's value in the controls of a row with no process and keeps
  // it as a confirmed pick, as `openingControlsOf` does for a launch's values, so
  // `controlValuesOf` passes it at the next start.
  function pickRestingControl(
    session: HeldSession,
    controlId: string,
    value: string,
  ) {
    const controls = session.slots.controls();
    const control = controls.find((candidate) => candidate.id === controlId);
    if (control === undefined) {
      throw new Error(
        `session ${session.sessionId} has no control ${controlId}`,
      );
    }
    if (!control.choices.some((choice) => choice.value === value)) {
      throw new Error(`control ${controlId} has no choice ${value}`);
    }
    session.slots.setControls(
      controls.map((candidate) =>
        candidate.id === controlId ? { ...candidate, value } : candidate,
      ),
    );
    if (control.role !== CONTROL_ROLES.permissionMode) {
      session.confirmedPicks.set(controlId, value);
    }
    if (session.nextControls !== null) {
      session.nextControls = { ...session.nextControls, [controlId]: value };
    }
    const { swap } = session;
    if (swap?.record?.controls !== undefined) {
      swap.record = {
        ...swap.record,
        controls: { ...swap.record.controls, [controlId]: value },
      };
    }
    save();
  }

  return {
    sessions: () => [...held.values()].map((session) => session.slots.read()),
    hostSessionIdOf: (sessionId) => held.get(sessionId)?.hostId ?? null,
    restartFacts: restartFactsOf,
    writeNote,
    swapConversation,
    isInNoteTurn(sessionId) {
      const session = held.get(sessionId);
      return session !== undefined && runningNoteTurnOf(session) !== null;
    },
    hostSessionIdSettled(sessionId) {
      const session = held.get(sessionId);
      if (session === undefined) {
        return Promise.reject(new Error(`chat holds no session ${sessionId}`));
      }
      const { hostId } = session;
      if (hostId !== null && session.pendingClear === null) {
        return Promise.resolve(hostId);
      }
      if (isDetached) {
        return Promise.reject(
          new Error(`session ${sessionId} not settled: chat is stopping`),
        );
      }
      if (session.hostIdRefusal !== null) {
        return Promise.reject(new Error(session.hostIdRefusal));
      }
      return new Promise<string>((resolve, reject) => {
        session.hostIdWaiters.push({ resolve, reject });
      });
    },
    activeTimeOf: (sessionId) =>
      held.get(sessionId)?.slots.info().activeTime ?? null,
    isHeadless: (sessionId) => held.get(sessionId)?.headless ?? false,
    isUnattended: (sessionId) => held.get(sessionId)?.unattended ?? false,
    isMailOnlyTurn: (sessionId) => {
      const session = held.get(sessionId);
      return (
        session !== undefined &&
        tookInMailOnly(session.slots.entries(), session.lastFinishedEntryId)
      );
    },
    launchedHeadless: (sessionId) =>
      held.get(sessionId)?.launchHeadless ?? false,
    workFoldersOf(sessionId) {
      const session = held.get(sessionId);
      if (session === undefined) {
        return [];
      }
      const { projectDir } = session.slots.info();
      return [
        ...new Set([
          projectDir,
          ...session.worktreeRoots,
          ...poolClonesHolding(projectDir),
        ]),
      ];
    },
    setHeadless(sessionId, headless) {
      const session = held.get(sessionId);
      if (session === undefined) {
        log(`setHeadless for unknown session ${sessionId} ignored`);
        return;
      }
      if (session.headless === headless) {
        return;
      }
      session.headless = headless;
      session.slots.setInfo({ headless });
      save();
    },
    setRole,
    roleOf: (sessionId) => held.get(sessionId)?.role ?? null,
    isTitledAtLaunch: (sessionId) =>
      held.get(sessionId)?.isTitledAtLaunch ?? false,
    defaultRole: () => deps.roles.defaultRole(),
    onRoleChanged(listener) {
      return roleListeners.add(({ sessionId, role }) => {
        try {
          listener(sessionId, role);
        } catch (error) {
          log(`role listener threw: ${errorText(error)}`);
        }
      });
    },
    roleSettingsChanged() {
      instructionListeners.tell();
    },
    async start(request) {
      await deps.roles.refresh();
      return startNew(
        request,
        'new',
        { select: true },
        {
          unattended: false,
          permissions: 'default',
          role: request.role ?? deps.roles.defaultRole(),
          headless: false,
          instructions: [],
          owner: null,
          controls: {},
          ephemeral: false,
          startedBy: null,
          cards: [],
        },
        null,
      ).sessionId;
    },
    launch,
    prepareLaunch,
    adopt,
    projectPastSessions,
    restore,
    loadHistory,
    callWaits(sessionId) {
      const session = held.get(sessionId);
      if (session !== undefined && session.attaching !== null) {
        session.holdsCall = true;
      }
      return new Promise((resolve) => {
        void Promise.resolve(afterAttach(session, () => undefined)).then(() => {
          if (!isQuit) {
            resolve();
          }
        });
      });
    },
    loadHistoryWhenReadable,
    settled: processSettled,
    titleChanged(sessionId) {
      if (held.has(sessionId)) {
        save();
      }
    },
    selected(sessionId) {
      const session = sessionId === null ? undefined : held.get(sessionId);
      if (session === undefined) {
        return;
      }
      selectedRowId = session.sessionId;
      save();
    },
    pastSessions,
    resumeSections,
    async setArchived(hostSessionId, archived) {
      await deps.archived.set(hostSessionId, archived);
      deps.emit('sessionArchived', { hostSessionId, archived });
    },
    resume,
    send: sendMessage,
    sendIntoTurn,
    sendForReview,
    recordTyped(sessionId, text) {
      const session = held.get(sessionId);
      if (session === undefined) {
        log(`recordTyped for unknown session ${sessionId} ignored`);
        return;
      }
      const isBlank = text.trim() === '';
      const isTooLong = text.length > USER_TYPED_MAX_LENGTH;
      if (isBlank || isTooLong) {
        return;
      }
      session.typed = [...session.typed, text].slice(-USER_TYPED_LIMIT);
      save();
    },
    userTyped: (sessionId) => held.get(sessionId)?.typed ?? [],
    notice(sessionId, text, tone) {
      const session = held.get(sessionId);
      if (session === undefined) {
        log(`notice for unknown session ${sessionId} ignored`);
        return;
      }
      addAnswer(session, text, tone);
    },
    stopTask(sessionId, taskId) {
      const agentProcess = attachedProcessFor('stopTask', sessionId);
      if (agentProcess === null) {
        return false;
      }
      try {
        agentProcess.stopTask(taskId);
      } catch (error) {
        log(`stopTask failed in ${sessionId}: ${errorText(error)}`);
        return false;
      }
      return true;
    },
    findTask(sessionId, taskId, processes) {
      const agentProcess = attachedProcessFor('findTask', sessionId);
      return agentProcess === null
        ? Promise.resolve(null)
        : agentProcess.findTask(taskId, processes);
    },
    interrupt(sessionId) {
      const session = liveFor('interrupt', sessionId);
      if (session === null) {
        return;
      }
      if (session.attaching === null) {
        interruptNow(session);
        return;
      }
      log(`session ${sessionId} interrupt waits for the attach`);
      void afterAttach(session, () => {
        if (held.get(sessionId) === session && session.process !== null) {
          interruptNow(session);
        }
      });
    },
    clear,
    restart,
    pullBack(sessionId, queuedId) {
      const session = held.get(sessionId);
      if (session === undefined) {
        log(`pullBack for unknown session ${sessionId} ignored`);
        return;
      }
      const queued = session.slots.queued();
      const pulled = queued.find((row) => row.id === queuedId);
      if (pulled === undefined) {
        log(`queued message ${queuedId} no longer queued`);
        return;
      }
      if (!isUnsent(pulled)) {
        log(`queued message ${queuedId} already sent`);
        return;
      }
      if (carriesMail(pulled)) {
        log(`queued message ${queuedId} carries mail; not pulled back`);
        return;
      }
      const isSwapRow =
        isSwapping(session) && session.swap?.queuedId === pulled.id;
      if (isSwapRow && session.swap?.stage !== 'building') {
        log(`queued message ${queuedId} goes with a swap; not pulled back`);
        return;
      }
      session.rowOrders.delete(pulled.id);
      settleReviewNotTakenIn(session, pulled.id);
      setQueued(
        session,
        queued.filter((row) => row.id !== pulled.id),
      );
      save();
      returnToBox(session, [pulled]);
      if (isSwapRow) {
        stopBuildingSwap(session);
      } else if (session.sendWait?.queuedId === pulled.id) {
        stopNoteTurnOrSkipWait(session);
      }
    },
    returnedPlaced(sessionId, returnedIds) {
      const session = held.get(sessionId);
      if (session === undefined) {
        log(`returnedPlaced for unknown session ${sessionId} ignored`);
        return;
      }
      session.slots.setReturned(
        session.slots
          .returned()
          .filter((message) => !returnedIds.includes(message.id)),
      );
      save();
    },
    sendNow(sessionId, queuedId) {
      const session = held.get(sessionId);
      if (session === undefined) {
        log(`sendNow for unknown session ${sessionId} ignored`);
        return;
      }
      refuseWhileWaiting(session);
      const row = session.slots
        .queued()
        .find((queued) => queued.id === queuedId);
      if (row === undefined) {
        log(`queued message ${queuedId} no longer queued`);
        return;
      }
      if (!isUnsent(row)) {
        log(`queued message ${queuedId} already sent`);
        return;
      }
      if (isSwappingOrRecovering(session)) {
        stopBuildingSwap(session);
        retryGivenUpRecovery(session);
        return;
      }
      if (stopNoteTurnOrSkipWait(session)) {
        return;
      }
      if (isHeldRow(row)) {
        skipCompaction(session);
        return;
      }
      if (writeRowNow(session, row)) {
        save();
      }
    },
    sendAllNow,
    setControl,
    pickControl(sessionId, controlId, value) {
      const session = held.get(sessionId);
      if (session === undefined) {
        throw new Error(`session ${sessionId} is not held`);
      }
      refuseWhileWaiting(session);
      if (session.slots.info().running) {
        setControl(sessionId, controlId, value);
        return;
      }
      pickRestingControl(session, controlId, value);
    },
    answerPermission(sessionId, entryId, answer) {
      const session = liveFor('answerPermission', sessionId);
      if (session === null) {
        return;
      }
      const pending = session.pending.get(entryId);
      if (!pending) {
        log(`answerPermission for unknown entry ${entryId} ignored`);
        return;
      }
      session.pending.delete(entryId);
      answerRequest(session, pending.processStart, pending.requestId, {
        allowed: answer.allowed,
        reason: answer.reason,
      });
      updateActivity(session);
      runPendingRestartAtIdle(session);
    },
    closed(sessionId, reason) {
      const session = held.get(sessionId);
      if (!session) {
        return;
      }
      const recoveringIds = recoveringProcessIdsOf(session);
      fireSessionClosed(session, reason);
      drop(session);
      save();
      void afterAttach(session, () => {
        endClosed(session);
        void endRecovering(session, recoveringIds);
      });
    },
    stopAll() {
      for (const session of held.values()) {
        endSwapForStop(session);
        const isStoppedOnceAttached =
          session.attaching !== null && !isRecovering(session);
        if (session.process !== null || isStoppedOnceAttached) {
          session.isStopRequested = true;
        }
        if (isStoppedOnceAttached) {
          log(`session ${session.sessionId} still attaching; stopped after`);
        }
      }
      const stopped = running.size;
      for (const process of running) {
        process.kill();
      }
      log(`stopped ${stopped} session process(es)`);
    },
    detachAll(options) {
      const lastSave = writeSaved();
      isDetached = true;
      isQuit = options?.isQuit === true;
      hostConnection.dispose();
      blockResets.dispose();
      if (hostListRetry !== null) {
        deps.timers.clear(hostListRetry);
        hostListRetry = null;
      }
      updateUnheldCheck();
      historyMayBeReadable();
      const heldSessions = [...held.values()];
      const heldProcesses = new Set(
        heldSessions.flatMap((session) =>
          session.process === null ? [] : [session.process],
        ),
      );
      const unheld = [...running].filter(
        (process) => !heldProcesses.has(process),
      );
      try {
        callEach<() => void>(
          [
            () =>
              callEach(heldSessions, (session) => {
                rejectHostIdWaiters(
                  session,
                  `session ${session.sessionId} not settled: chat is stopping`,
                );
                session.noteTurn?.processEnded();
                session.swap?.call?.settle('stopped');
                dropSendWait(session);
                forgetRestart(session);
                session.process?.detach();
              }),
            () => callEach(unheld, (process) => process.kill()),
          ],
          (step) => step(),
        );
      } catch (error) {
        return lastSave.then(() => {
          throw error;
        });
      }
      return lastSave;
    },
    keepRows() {
      for (const session of held.values()) {
        session.owned.keep();
      }
    },
    recordOpenHostId(session) {
      if (session.info.sessionId !== null) {
        openHostIds.set(session.id, session.info.sessionId);
      }
    },
    sessionEnded(sessionId) {
      openHostIds.delete(sessionId);
    },
    signedIn(profile) {
      for (const session of held.values()) {
        if (session.slots.info().profile === profile) {
          loginRetries.forget(session.sessionId);
          unblock(session, `signed in to ${profile}`);
        }
      }
    },
    loginWorked(profileDir, at) {
      for (const session of held.values()) {
        const isFreeable =
          isSignedOutOf(session, profileDir) &&
          loginRetries.isDue(session.sessionId, at);
        if (isFreeable) {
          loginRetries.freed(session.sessionId);
          unblock(session, `the login of ${profileDir} works`);
        }
      }
    },
    isSignedOut(profileDir) {
      return [...held.values()].some((session) =>
        isSignedOutOf(session, profileDir),
      );
    },
    addInstructions(text, options) {
      const registration = {
        text,
        omittedWhenTitled: options?.omittedWhenTitled === true,
      };
      instructionRegistrations.add(registration);
      instructionListeners.tell();
      return {
        dispose() {
          if (instructionRegistrations.delete(registration)) {
            instructionListeners.tell();
          }
        },
      };
    },
    addRowInstructions(read) {
      const registration = { read };
      rowInstructionReaders.add(registration);
      instructionListeners.tell();
      return {
        dispose() {
          if (rowInstructionReaders.delete(registration)) {
            instructionListeners.tell();
          }
        },
      };
    },
    pinsMoved(sessionId) {
      const session = held.get(sessionId);
      if (session === undefined) {
        return;
      }
      session.pinMoves += 1;
      if (!session.pins.due) {
        session.pins = { ...session.pins, due: true };
        save();
      }
    },
    onInstructionsChanged(listener) {
      return instructionListeners.add(() => {
        try {
          listener();
        } catch (error) {
          log(`instructions listener threw: ${errorText(error)}`);
        }
      });
    },
    addSendGate(gate, options) {
      const registration = { gate, isFirst: options?.first === true };
      sendGateRegistrations.add(registration);
      return {
        dispose() {
          sendGateRegistrations.delete(registration);
        },
      };
    },
    addSendPrefix(read) {
      const registration = { read };
      sendPrefixReaders.add(registration);
      return {
        dispose() {
          sendPrefixReaders.delete(registration);
        },
      };
    },
    addChatOnly(read) {
      const registration = { read };
      chatOnlyReaders.add(registration);
      refreshChatOnly();
      return {
        changed() {
          if (chatOnlyReaders.has(registration)) {
            refreshChatOnly();
          }
        },
        dispose() {
          if (chatOnlyReaders.delete(registration)) {
            refreshChatOnly();
          }
        },
      };
    },
    compact,
    addResumeSection(section) {
      const registration = { section };
      resumeSectionRegistrations.add(registration);
      return {
        dispose() {
          resumeSectionRegistrations.delete(registration);
        },
      };
    },
    addIdleCompactThreshold(read) {
      const registration = { read };
      idleCompactRegistrations.add(registration);
      return {
        dispose() {
          idleCompactRegistrations.delete(registration);
        },
      };
    },
    addCompactionDeadline(read) {
      const registration = { read };
      compactionDeadlineRegistrations.add(registration);
      return {
        dispose() {
          compactionDeadlineRegistrations.delete(registration);
        },
      };
    },
    addRestartCompactGate(gate) {
      const registration = { gate };
      restartCompactGates.add(registration);
      return {
        dispose() {
          restartCompactGates.delete(registration);
        },
      };
    },
    addRestartGate(gate) {
      const registration = { gate };
      restartGates.add(registration);
      return {
        dispose() {
          restartGates.delete(registration);
        },
      };
    },
    harnessLeft,
    harnessReturned,
    harnessRefreshed,
  };
}
