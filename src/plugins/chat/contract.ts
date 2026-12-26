import type { ActiveTime } from '../../contracts/active-time';
import type {
  AccountStatus,
  AgentCommand,
  AgentEvent,
  ChatEntry,
  ChatImage,
  CompactionTrigger,
  MailNote,
  PlanRowUpdate,
  ProcessActivity,
  SessionControl,
  TaskProcesses,
  TurnBlock,
  TurnBlockReason,
  UserMessage,
} from '../../contracts/agent';
import type { CommandKey } from '../../contracts/commands';
import type { Disposable } from '../../contracts/disposable';
import type {
  ChannelShape,
  DependencyKey,
  EventShape,
} from '../../contracts/plugin';
import type { HostedSpawn } from '../../contracts/session-host';
import type { KeyedSlotKey, ListSlotKey, SlotKey } from '../../contracts/state';
import type { ProcessSample } from '../../contracts/system-stats';
import { isJsonObject, isStringArray } from '../../shared/json';
import type { RowTag, SessionTitles } from '../sessions/contract';
import type { AnyEntryKind, EntryBuilder, EntryInput } from './layouts/layout';

// The layout preview's row host session id; no harness holds a session by it.
export const CHAT_PREVIEW_HOST_ID = 'chat-layout-preview';

// The sentence every headless note ends on: what an auto-answered pick can
// never approve. forms' auto-answered round result ends on it too.
export const AUTO_ANSWER_GATE_CLAUSE =
  'An auto-answered pick never approves an action that needs the ' +
  "user's own yes (an install, a step that deletes the user's data, a push, " +
  "or any action the user's rules gate): name what it needs in the reply " +
  'and end the turn.';

// The note a headless row's agent starts with, and the line that tells it the
// row is headless no longer.
export const HEADLESS_NOTE =
  'This session is headless until a tool result says the session is no ' +
  'longer headless: nobody answers forms. Build no form: take each ' +
  `item's recommended pick. ${AUTO_ANSWER_GATE_CLAUSE}`;
export const HEADLESS_OFF_NOTE =
  'This session is no longer headless: send each form to the app again.';

// `harness` is the id of the harness the folder's session ran on.
export interface RecentFolder {
  projectDir: string;
  harness: string;
  profile: string;
  lastUsed: number;
}

// One element of the `projects` setting as written: the settings check types
// no element of an empty default list, so every field is unchecked until
// `readProjects` reads it.
export interface ProjectSetting {
  name: string;
  folder?: string;
  pool?: string;
  profile?: string;
}

// One entry `readProjects` kept. `folder` is as written, a `~` unexpanded;
// `profile` null when the project names none: a named profile is the default a
// start takes when its caller names none, never a limit.
export type ChatProject =
  | { kind: 'folder'; name: string; folder: string; profile: string | null }
  | { kind: 'pool'; name: string; pool: string; profile: string | null };

export interface PoolProvider {
  // The pool's clone paths by clone number; [] for an unknown pool.
  folders(pool: string): readonly string[];
}

// `changed()` says the provider's `folders` changed, so chat re-asks every
// row's project; `dispose` removes the provider.
export interface PoolProviderHandle extends Disposable {
  changed(): void;
}

// `changed()` says the reader's answers changed, so chat asks it about every
// row again; `dispose` removes the reader.
export interface ChatOnlyHandle extends Disposable {
  changed(): void;
}

// Where a new session starts: a folder, or a project from chat's `projects`
// setting.
export type StartTarget = { projectDir: string } | { project: string };

// `harness` is the id of the harness the session runs on, and `profile` one of
// that harness's profiles. `role` is the role picked in the Role step, null
// when the prompt showed none.
export type StartRequest = StartTarget & {
  harness: string;
  profile: string;
  role: string | null;
};

// A role folder under chat's `rolesFolder` setting, as the Role step lists
// it. `preloadTools` is its `role.json`'s bare tool names a session of the
// role loads up front; [] when the file is missing or unreadable.
export interface RoleEntry {
  name: string;
  preloadTools: readonly string[];
}

// `unattended`: true for a session nobody answers: chat denies each permission
// prompt at once. Kept with the row across a relaunch.
// `headless`: true opens the row headless; a caller launching from a session
// passes that session's flag.
// `instructions`: text this session alone carries to its harness, after the
// global `addInstructions` texts and the `addRowInstructions` texts. Kept with
// the row across a clear and a relaunch.
// `owner`: the plugin the row belongs to (sessions' `OpenOptions.owner`). Kept
// with the row across a clear and a relaunch.
// `startedBy`: the app row id of the session that asked for the launch
// (`start_session` sets its caller's). It reaches only this row's
// `sessionOpened`; chat does not save it, and a prepared launch
// (`prepareLaunch`) ignores it.
// `cards`: the ids of the Initiatives cards the session works on, as
// `start_session` names them; kept and dropped as `startedBy` is.
// `controls`: the first process's values, by control id; each later start in
// the row passes them again. An id the harness does not declare is refused.
// `ephemeral`: the session leaves no trace a later app run shows — chat writes
// no `open-sessions.json` row and records no recent folder, and its events
// carry `ephemeral: true` so listeners that write to disk skip it. An app
// restart loses the row. Kept with the row across a clear and a relaunch.
// `permissions`: `'auto'` launches the session in its harness's most permissive
// mode, so the agent acts with no permission prompt. Left out, the harness's
// normal launch. Kept with the row across a clear, a process restart and a
// relaunch.
// `title`: the row's title, set with source `agent` before the first process
// start. The row's instructions then leave out the global name-yourself text
// at every process start, since the row is named. Left out, the row is titled
// as before: by the agent's own `set_session_title` or the first message. A
// prepared launch (`prepareLaunch`) ignores it.
// `role`: the name of the role folder the session runs as. Left out, the
// session runs as the `defaultRole` setting, saved under that name. Kept with
// the row across a clear and a relaunch.
export type LaunchRequest = StartTarget & {
  profile: string;
  message: UserMessage;
  unattended?: boolean;
  permissions?: 'auto';
  role?: string;
  headless?: boolean;
  instructions?: readonly string[];
  owner?: string;
  startedBy?: string;
  cards?: readonly string[];
  title?: string;
  ephemeral?: true;
  // The first process's controls, by control id; the row keeps them as its
  // picks. Left out, the harness defaults.
  controls?: Readonly<Record<string, string>>;
};

// What `adopt` opens a row from. JSON, so a `PendingSpawn.record` can carry it.
export interface AdoptRequest {
  hostSessionId: string;
  processId: string; // `<hostSessionId>-1-<epoch ms>`, chat's process id form
  rowId: string;
  projectDir: string;
  harness: string; // the id of the harness that prepared the run
  profile: string;
  headless: boolean;
  unattended: boolean;
  instructions: readonly string[]; // the run's own, as `LaunchRequest.instructions`
  owner: string | null;
  controls: Readonly<Record<string, string>>;
  titles: SessionTitles; // `firstMessage` from the prompt, the others null
  role: string | null; // the role folder's name; null in a record written without it
}

// The request `value` holds, or null when it is not one: a field missing or of
// another type. A missing `role` reads as null.
export function readAdoptRequest(value: unknown): AdoptRequest | null {
  if (!isJsonObject(value)) {
    return null;
  }
  const hasStrings = [
    'hostSessionId',
    'processId',
    'rowId',
    'projectDir',
    'harness',
    'profile',
  ].every((key) => typeof value[key] === 'string');
  const hasFlags =
    typeof value.headless === 'boolean' &&
    typeof value.unattended === 'boolean';
  const hasOwner = value.owner === null || typeof value.owner === 'string';
  const hasRole =
    value.role === undefined ||
    value.role === null ||
    typeof value.role === 'string';
  const isRequest =
    hasStrings &&
    hasFlags &&
    hasOwner &&
    hasRole &&
    isStringArray(value.instructions) &&
    isStringRecord(value.controls) &&
    isJsonObject(value.titles);
  if (!isRequest) {
    return null;
  }
  const request = value as unknown as Omit<AdoptRequest, 'role'> & {
    role?: string | null;
  };
  return { ...request, role: request.role ?? null };
}

function isStringRecord(value: unknown): boolean {
  return (
    isJsonObject(value) &&
    Object.values(value).every((field) => typeof field === 'string')
  );
}

export interface PreparedLaunch {
  spawn: HostedSpawn;
  adopt: AdoptRequest;
}

// `hostSessionId` is the harness's id for the saved session.
export interface PastSessionRow {
  hostSessionId: string;
  title: string;
  modified: number;
  archived: boolean;
}

// A project's saved session, with the folder it ran in, which a resume opens
// it in.
export interface ProjectPastSessionRow extends PastSessionRow {
  projectDir: string;
}

// `title` is the saved session's title, which the new row takes as its
// first-message title. `instructions` and `owner` are as `LaunchRequest` has
// them; a resume with `owner` opens its row unselected. True `headless` opens
// the row headless, as a stashed session that was headless resumes. With no
// `harness` the session resumes on the harness that declares `profile`.
// `role` is the name of the role folder the session runs as; left out, a row
// already open keeps its role and a newly opened row runs as `defaultRole`.
export interface ResumeRequest {
  projectDir: string;
  harness?: string;
  profile: string;
  hostSessionId: string;
  title: string;
  instructions?: readonly string[];
  owner?: string;
  headless?: boolean;
  role?: string;
}

// A message chat main sends; `typed` marks one the user's own key or click
// sent from the row's composer, which fires `typedSent` when it is written.
export interface OutgoingMessage extends UserMessage {
  typed?: true;
  approvals?: readonly PostedApproval[];
}

export interface PostedApproval {
  roundId: string | null;
  action: string;
  text: string;
}

export interface RestartFacts {
  hostSessionId: string;
  harness: string;
  profileDir: string | null;
  projectDir: string;
  role: string | null;
  model: string | null;
  isUnattended: boolean;
  hosts: readonly string[];
  approvals: readonly PostedApproval[];
  busy: {
    turn: boolean;
    subagents: number;
    background: number;
    pendingPrompt: boolean;
  };
}

// A message sent while its session's turn ran, held by chat main until the
// turn ends or the user sends it now; `id` is unique within its session.
// `sentEntryId` is null while it waits, and once sent now the harness's id of
// the user entry the agent adds when it takes the message in, which drops the
// row; on a row's later processes that entry's id in `chat.entries` differs.
// `holdReason` is non-null on a held row, a send gate's reason: the row waits
// for its session's compaction and is written when the compaction ends. A
// session has at most one held row.
export interface QueuedMessage extends OutgoingMessage {
  id: string;
  sentEntryId: string | null;
  holdReason: string | null;
}

// Whether a message carries mail: the mailbox's, which chat neither saves nor
// lets the user pull back or have back in the box.
export function carriesMail(message: { mail?: readonly MailNote[] }): boolean {
  return (message.mail?.length ?? 0) > 0;
}

// A compaction or an own restart running in a session; an own restart is
// `note`, the note step before it, then `restart`, the swap. `reason` is the
// reason of an app compaction, the send gate's for a hold's or the caller's for
// chat main's `compact`, or a swap's; null for any other, `note` among them.
export interface SessionCompaction {
  trigger: CompactionTrigger | 'note' | 'restart';
  reason: string | null;
  startedAt: number;
}

export function isOwnRestartTrigger(
  trigger: SessionCompaction['trigger'],
): trigger is 'note' | 'restart' {
  return trigger === 'note' || trigger === 'restart';
}

// What a send gate reads about a send to an idle session. `sessionId` is the
// row's id, `hostSessionId` the id its `agentEvent`s carry now, and `text` the
// message as the user wrote it.
export interface SendGateInput {
  sessionId: string;
  hostSessionId: string;
  text: string;
  now: number;
}

export type WaitOutcome =
  | { action: 'send' }
  | { action: 'next' }
  | { action: 'compact'; reason: string }
  | { action: 'taken' };

export type NoteOutcome = 'saved' | 'failed' | 'stopped' | 'busy';

export interface CarriedStart {
  text: string;
  path: string;
  approvals: readonly { roundId: string | null; action: string }[];
}

export type SwapOutcome = 'swapped' | 'undone' | 'refused' | 'stopped';

export interface WaitVerdict {
  action: 'wait';
  run: () => Promise<WaitOutcome>;
}

// `action: 'compact'` compacts the session before the send is written, and
// `reason` names why on the held row and the dock. `action: 'wait'` queues the
// send until `run` settles, and its outcome says what happens to it then.
export type SendGateVerdict =
  | { action: 'compact'; reason: string }
  | WaitVerdict;

export type RestartGate = (row: {
  rowId: string;
  hostSessionId: string;
}) => WaitVerdict | null;

// A rule run before chat main writes a message to an idle session; null lets
// the write go on.
export type SendGate = (input: SendGateInput) => SendGateVerdict | null;

// What a launch check reads about a `start_session` call whose arguments are
// valid: `callerRowId` is the calling session's row, `role` the role the call
// named, null when it named none and the default role applies, and `cards` the
// card ids the call named, [] when it named none.
export interface LaunchCheckInput {
  callerRowId: string;
  role: string | null;
  cards: readonly string[];
}

// A rule run before `start_session` launches: a text refuses the launch, the
// call returning it as its error; null lets the launch go on.
export type LaunchCheck = (input: LaunchCheckInput) => string | null;

// Text a plugin owes a row's next turn, which leads the message that starts
// it; a prefix whose `text` is '' counts as none. With `mail`, `text` holds the
// envelope lines and bodies the mailbox wrote. Chat calls exactly one of
// `delivered`, with the number of the turn that took in the message it led
// (`turnStarted`'s), and `returned`, once that message left chat untaken or
// its write failed.
export interface SendPrefix {
  text: string;
  mail?: readonly MailNote[];
  delivered(turn: number): void;
  returned?(): void;
}

// A saved session a resume section lists. `note` is the section's word about
// the session, drawn after its title. True `headless` resumes it headless.
// `harness` is as `ResumeRequest` has it.
export interface ResumeSectionRow {
  hostSessionId: string;
  projectDir: string;
  harness?: string;
  profile: string;
  title: string;
  note?: string;
  at: number;
  headless?: boolean;
}

// One section's answer; `rows` is never empty.
export interface ResumeSectionRows {
  title: string;
  rows: ResumeSectionRow[];
}

// A titled list of saved sessions at the top of the start prompt. `rows` is in
// list order: the last row sits next to the cursor. `isResumable` is false for
// a session chat holds, one open in the app on another row, an archived one,
// one a restart carried on, and one an earlier section listed: chat asks the
// sections one at a time, in registration order, so a section's cap counts only
// sessions it shows. The start prompt waits for `rows`, so a section that never
// settles holds it.
export interface ResumeSection {
  title: string;
  rows(
    isResumable: (hostSessionId: string) => boolean,
  ): Promise<ResumeSectionRow[]>;
}

// A message on its way back into its session's box; `id` is unique within the
// session.
export interface ReturnedMessage extends UserMessage {
  id: string;
}

// The small values of one session, whole in `chat.session` on each change.
// `sessionId` is the sessions plugin's id for the row. A session's row lasts
// until the user closes it, across a relaunch, where it comes back resting
// with its earlier conversation read again; a closed session's keys are
// deleted at once. `harness` is the id of the harness the row runs on, fixed
// when the row opens.
export interface ChatSessionInfo {
  sessionId: string;
  projectDir: string;
  harness: string;
  profile: string;
  activity: ProcessActivity;
  // The subagents and background tasks still running in the session's
  // process; while any runs, a turn's end does not end the agent's work.
  background: number;
  // How long the agent has worked: it runs while `activity` is `working` or
  // `background` is above 0. A restored row starts paused at its saved total,
  // any other row at 0, and `/clear` resets it to 0. `since` is epoch ms on the
  // wall clock main and the page share, so the page reads it with `activeMsAt`.
  activeTime: ActiveTime;
  // True while the session's process runs; false while it rests, with no
  // process yet or its process exited.
  running: boolean;
  // The session's agent process pid while `running`; null otherwise, and
  // until the harness reports it.
  pid: number | null;
  // The compaction running in the session, whatever started it; null while
  // none runs.
  compaction: SessionCompaction | null;
  // The name of the clone's top folder holding `projectDir`; the folder's own
  // name outside a clone, and until the first read.
  repo: string;
  // The clone's checked-out branch, or its short commit on a detached HEAD;
  // null outside a clone, and until the first read.
  branch: string | null;
  // The git worktrees the session's agents wrote files in or named the root of
  // in a Bash command, by name, in the order of their first touch
  // (`worktreeNameOf` and `worktreesInCommand` in main). Kept after the
  // worktree is removed; [] until one is touched.
  worktrees: string[];
  // The row is headless. Saved with the row, kept across `/clear` and a
  // relaunch, and a stashed row's resume; any other resumed saved session
  // starts with it off.
  headless: boolean;
  // The user stopped the row's last process (`chat.stopAll`): true from its
  // exit until the row's next process starts. False for every other rest, a
  // row restored at app start included. Not saved.
  userStopped: boolean;
  // An agent turn ended in the session's current process, one replayed on
  // attach included: false from each process start, and before a row's first.
  // A live app compaction is no turn; a replayed one cannot be told apart and
  // counts. Not saved.
  endedTurn: boolean;
  // What the provider refused the row's last turn for, when the same request
  // would be refused again; null when nothing blocks the row. The user's own
  // message, a clear, a sign-in to its profile, its reset time passing, a turn
  // that ends otherwise and, for `contextFull`, a finished compaction end it;
  // so does a working login to its profile made anywhere, for `signIn`
  // (`ChatMainExports.loginWorked`).
  // `resetsAt` is null too for a limit still refusing after the reset it named.
  // Not saved.
  blocked: TurnBlock | null;
  // Some `addChatOnly` reader still registered says the row is chat-only: its
  // page draws no mail row and nothing of a harness turn mail alone started
  // (`mail-turns.ts`), such a turn's end marks nothing, and its composer is the
  // attachments and the box alone. Not saved.
  chatOnly: boolean;
  // True from the start of an attach until it settles either way, the wait for
  // its turn included: the row's entries, state and usage may still be catching
  // up, and the page draws the entries once when it ends. Not saved.
  replaying: boolean;
}

// What the slots add up to for one session.
export interface ChatSessionState extends ChatSessionInfo {
  entries: ChatEntry[];
  controls: SessionControl[];
  // The session's slash commands and skills; [] until the harness reports them.
  commands: AgentCommand[];
  // The messages waiting for the running turn to end, the held row waiting on
  // its compaction and the rows behind it, and those sent now not yet taken
  // in, oldest first; [] while nothing waits.
  queued: QueuedMessage[];
  // The messages returned to the box that the page has not placed yet, oldest
  // first; a page mounting the session's tab puts them in its box.
  returned: ReturnedMessage[];
}

// A session's state, split by size and listener. Every key in every slot is the
// session id, and the item id in `chat.entries` is `ChatEntry.id`. A session opens
// with `chat.session` written last, and closes with it deleted first, so a reader
// that finds the key finds its lists.
export const chatSessionSlot: KeyedSlotKey<ChatSessionInfo, 'main', 'chat'> = {
  id: 'chat.session',
  process: 'main',
  kind: 'keyed',
};
export const chatEntriesSlot: ListSlotKey<ChatEntry, 'main', 'chat'> = {
  id: 'chat.entries',
  process: 'main',
  kind: 'list',
};
export const chatControlsSlot: KeyedSlotKey<SessionControl[], 'main', 'chat'> =
  { id: 'chat.controls', process: 'main', kind: 'keyed' };
export const chatCommandsSlot: KeyedSlotKey<AgentCommand[], 'main', 'chat'> = {
  id: 'chat.commands',
  process: 'main',
  kind: 'keyed',
};
export const chatQueuedSlot: KeyedSlotKey<QueuedMessage[], 'main', 'chat'> = {
  id: 'chat.queued',
  process: 'main',
  kind: 'keyed',
};
export const chatReturnedSlot: KeyedSlotKey<ReturnedMessage[], 'main', 'chat'> =
  { id: 'chat.returned', process: 'main', kind: 'keyed' };

// Which stop of a session's list the entry keys act on, and the range open from
// an anchor. A stop is a row, or one block of an entry with blocks. A following
// focus stays on the latest stop as entries arrive.
export interface EntryFocus {
  stopId: string | null;
  following: boolean;
  anchorId: string | null;
}

// A Chat tab's place: the box's text, the entry cursor, the open runs' ids, and
// each entry's expanders' open states, by entry id.
export interface ChatPlace {
  draft: string;
  focus: EntryFocus;
  openRuns: string[];
  openExpanders: Record<string, boolean[]>;
}

// Each Chat tab's place, by session id; the page puts the last page's back as
// the tab is made, and a session's key leaves with its row.
export const chatPlaceSlot: KeyedSlotKey<ChatPlace, 'page', 'chat'> = {
  id: 'chat.place',
  process: 'page',
  kind: 'keyed',
};

// The images attached to each Chat tab's next message, by session id; a tab
// with none holds no key. Apart from `chat.place`, so a keystroke resends no
// image.
export const chatDraftImagesSlot: KeyedSlotKey<
  readonly ChatImage[],
  'page',
  'chat'
> = { id: 'chat.draftImages', process: 'page', kind: 'keyed' };

export interface PermissionAnswer {
  allowed: boolean;
  reason: string | null;
}

export interface ChatChannel extends ChannelShape {
  invoke: {
    // Sent once on each page load; cancels any running sign-in, since the page
    // that started it is gone.
    loaded(): void;
    // Settles once main's restore of the saved rows ends, a failed one
    // included, so it never rejects. Main sends each reopened row's slot
    // writes to the page before this reply, so the rows are in the page's
    // mirror when it settles.
    restored(): Promise<void>;
    // Newest first: the folders chat started sessions in merged with every
    // folder each profile's harness saved sessions in, one per folder, missing
    // folders and those in the OS's temp folders left out.
    recentFolders(): Promise<RecentFolder[]>;
    // The new row's sessionId; a pool project's row starts in the pool's
    // lowest-numbered clone, as `request.role` (`defaultRole` when null), once
    // the roles folder is read again. Rejects, opening nothing, on a harness
    // not registered, a profile its harness does not declare, an unknown
    // project, no pool provider, or a pool with no clones. A project's own
    // profile is only the prompt's default: the request's profile wins.
    start(request: StartRequest): Promise<string>;
    // Chat's checked projects, in settings order.
    projects(): ChatProject[];
    // The roles folder read again: by name; [] with no `rolesFolder`.
    roles(): Promise<RoleEntry[]>;
    // The saved sessions of every folder the project covers under the
    // profile, newest first, each with its folder.
    projectPastSessions(
      project: string,
      profile: string,
    ): Promise<ProjectPastSessionRow[]>;
    // Newest first; a session open in the app on a row chat does not hold or
    // on a row with an owner is left out, and one with another chat row is
    // listed.
    pastSessions(
      projectDir: string,
      profile: string,
    ): Promise<PastSessionRow[]>;
    // Each resume section's rows, in registration order; a section with none,
    // or whose read failed (logged), is left out.
    resumeSections(): Promise<ResumeSectionRows[]>;
    setArchived(hostSessionId: string, archived: boolean): Promise<void>;
    // Resolves to the new row's sessionId; a session with a chat row with no
    // owner selects that row and resolves to its sessionId, and one on a row
    // with an owner, or open in the app on any other row, rejects.
    resume(request: ResumeRequest): Promise<string>;
    // Starts a resting session's process first; rejects, leaving it resting,
    // when its profile is missing or the start fails. A restored session's
    // earlier conversation still pending is read first, into `chat.entries`.
    // While the agent reports the session's turn running the message is queued
    // in `chat.queued`, and written to the agent when the turns before it end,
    // unless sent now first; a permission call left waiting after its turn ended
    // queues nothing. The same goes while a compaction runs or a hold is up. An
    // idle send can be held by a send gate: it shows in `chat.queued` as the held
    // row, and the session compacts first. A written message the agent never
    // takes in comes back in `chat.returned`, and not at all when it carries
    // `mail`. One written before a relaunch or a re-attach comes back without
    // its envelopes, and not at all when it holds only mail. `startedByUser`:
    // the user's own key or click started the send, not an agent's run of the
    // page command; only such a send that resolves goes into `userTyped`, and
    // it fires `typedSent` once it is written to the agent.
    send(
      sessionId: string,
      message: UserMessage,
      startedByUser: boolean,
    ): Promise<void>;
    // Reads a restored session's earlier conversation into `chat.entries`.
    // While its profile is missing a call reads nothing and a later call
    // tries again; once read, or for a session with none pending, a call does
    // nothing.
    loadHistory(sessionId: string): Promise<void>;
    restartText(sessionId: string, entryId: string): Promise<string | null>;
    // Adds a notice entry to the session's chat, kept across a page reload. For answering a command the user
    // typed: a chat-only row draws it even inside a turn mail alone started.
    notice(sessionId: string, text: string, tone: 'info' | 'error'): void;
    accountStatus(profile: string): Promise<AccountStatus>;
    // Starts sign-in `id` to the profile; throws while any sign-in runs. The
    // page picks `id`, unique within its load, since the sign-in's messages
    // can arrive before this call answers. Its link arrives as `logInLink`
    // and its end as `logInEnded`, each carrying `id`; a cancelled sign-in
    // sends neither.
    logIn(id: number, profile: string): void;
    // The code the sign-in page showed, for sign-in `id`; ignored when `id`
    // is not the running sign-in.
    logInCode(id: number, code: string): void;
    // Cancels sign-in `id`, so another may start at once; ignored when `id`
    // is not the running sign-in.
    cancelLogIn(id: number): void;
    logOut(profile: string): Promise<void>;
    // Takes every queued message not sent now out of the queue, into
    // `chat.returned` unless it carries `mail` or a `sendForReview` call
    // follows it, whose call resolves null, then interrupts the running turn; messages sent now stay queued. Neither the
    // idle the interrupt causes nor a compaction's end writes a message queued
    // after: it goes out with the next send, or at the idle ending a later
    // stretch in which the agent ran a turn (one that ran only an app
    // compaction does not count). While a hold is up it skips the compaction
    // and returns nothing: the held row is written when the compaction ends,
    // then the rows behind it. While a note turn runs it only stops that turn,
    // and the queued messages go out once it has ended. While a gate waits with
    // no note turn it only skips the wait. While a swap builds it stops it;
    // after the build the new turn is interrupted once it starts, and during a
    // recovery it does nothing. Neither a gate's wait nor a swap returns a
    // queued message.
    interrupt(sessionId: string): void;
    // Ends the session's process and starts a fresh one as a new conversation,
    // whose host session id the harness reports; the entries become one
    // `Conversation cleared` notice in `chat.entries`, the active time returns
    // to 0 in `chat.session`, and every message written but not taken in, then
    // every queued message, goes into `chat.returned`, except one carrying
    // `mail` or one a `sendForReview` call followed, which goes nowhere.
    // Rejects when the fresh process cannot start, leaving the row resting,
    // while a restart starts its process, and while a swap runs or recovers.
    clear(sessionId: string): Promise<void>;
    // Starts the session's process again on the same conversation, then
    // compacts it under `Restart: loading current rules`, so it loads the
    // current rules; `chat.session` keeps `running` true, no `processEnded`
    // fires for the swap, and the entries, queue and row flags stay. While a
    // turn, a gate's wait, a note turn, a compaction, an attach, a resting
    // start, a written message not yet taken in, background work or a waiting
    // permission card keeps the row busy it waits, with a notice; queued
    // messages still go while any background work or card is a cause. A rest
    // drops a waiting restart with a notice, a clear or a close without one. A
    // restart gate is asked first: the restart holds while the gate waits, and
    // ends there when the gate takes it. Resolves once the restarted process
    // has started and its compaction has begun, once a gate has taken the
    // restart, or once a pending restart is recorded. Rejects while a swap runs
    // or recovers, when the start throws (the row rests, `sessionRested`
    // carries the
    // error, and a row that was running fires a `crash` `processEnded`), when
    // the row closes while restarting, or for a row waiting on its harness; a
    // session chat does not hold is logged and left alone.
    restart(sessionId: string): Promise<void>;
    // Writes the row's headless flag into `chat.session` and saves it; a
    // session chat does not hold is logged and left alone.
    setHeadless(sessionId: string, headless: boolean): void;
    // Takes the queued message out of the queue, into `chat.returned`; does
    // nothing for one already written to the agent or sent now, or for one
    // carrying `mail`. On the held row the compaction goes on, and the rows
    // behind wait for its end. Pulling the row a gate waits on skips the wait.
    // Pulling a swap's own row stops the swap while it builds, and does
    // nothing once the build is over.
    pullBack(sessionId: string, queuedId: string): void;
    // The page put these messages from `chat.returned` into the session's box, so
    // main holds them no longer.
    returnedPlaced(sessionId: string, returnedIds: string[]): void;
    // Writes the queued message to the agent at once, ahead of the rest of the
    // queue, and while a turn runs asks the agent to take it in now (not during
    // a compaction, for slash text, or behind a message written plainly and not
    // yet taken in); its row stays in `chat.queued` with `sentEntryId` set, until
    // the agent takes it in, and comes back as `send` says if the agent drops
    // it. Does nothing for one already written or sent now. On the held row it
    // skips the compaction, as `interrupt` does, and the row is written when
    // the compaction ends; while a note turn runs it stops that turn, and the
    // row is written once it has ended. While a gate waits or a swap runs or
    // recovers it writes nothing at once: it skips the wait or stops a swap
    // that is still building, and otherwise does nothing.
    sendNow(sessionId: string, queuedId: string): void;
    // While the agent reports the session's turn running, writes every queued
    // message not sent now, oldest first, then `message` as a new last row,
    // each as `sendNow` does; a write that throws leaves that row and every
    // later one unsent; the same while a compaction runs with no hold up. While
    // a hold is up, a note turn runs, a gate waits or a swap runs or recovers,
    // it queues `message` last and writes nothing now: it skips the compaction
    // or the wait, or stops the note turn or a swap that is still building.
    // Otherwise sends `message` as `send` does, and a null `message` does
    // nothing.
    // `startedByUser` as `send`'s.
    sendAllNow(
      sessionId: string,
      message: UserMessage | null,
      startedByUser: boolean,
    ): Promise<void>;
    setControl(sessionId: string, controlId: string, value: string): void;
    answerPermission(
      sessionId: string,
      entryId: string,
      answer: PermissionAnswer,
    ): void;
    // Kills every session process chat holds; the rows stay, resting.
    stopAll(): void;
    // Opens the layout preview's sample session and selects its row, or
    // selects the row of the one already open.
    openPreview(): void;
  };
  messages: {
    // A started process exited, or a re-attach, a clear or a failed restart
    // left the row with none,
    // and its row rests until the user closes it. `running: false` reaches
    // `chat.session` first.
    sessionRested: { sessionId: string; error: string | null };
    // The page the user opens to finish sign-in `id`.
    logInLink: { id: number; profile: string; url: string };
    // `status` is null when the status could not be read; `error` is null
    // only for a finished sign-in, and a failed one may still read signed in
    // (a wrong code on a signed-in profile).
    logInEnded: {
      id: number;
      profile: string;
      status: AccountStatus | null;
      error: string | null;
    };
  };
}

// One agent event of a session chat owns. `sessionId` is the sessions plugin's
// row id, `hostSessionId` the harness's session id, which a resumed session
// keeps. `replayed` is true for an event a re-attach replayed from a pipe log;
// a listener that appends or alerts skips it.
export interface ChatAgentEvent {
  sessionId: string;
  profileDir: string | null;
  hostSessionId: string;
  event: AgentEvent;
  replayed: boolean;
}

export type SessionOrigin = 'new' | 'resumed' | 'launched' | 'restored';
// Why chat closed a row: `user` the sessions plugin's close, `start-failed` a
// start that threw, `project-closed` a close of the rows in a project folder
// (`closeSessionsIn`, and the self-test's cleanup of earlier runs), `finished`
// a plugin's `close` for a session whose work ended.
export type SessionCloseReason =
  | 'user'
  | 'start-failed'
  | 'project-closed'
  | 'finished';

const USER_CLOSES: Record<SessionCloseReason, boolean> = {
  user: true,
  'start-failed': false,
  'project-closed': false,
  finished: false,
};

// True only for the user's own close, the one Recently closed and the stash
// take.
export function isUserClose(reason: SessionCloseReason): boolean {
  return USER_CLOSES[reason];
}
export type ProcessEndReason = 'stopped' | 'clean' | 'crash';

// What a wait for a restored session's history came to (`ChatMainExports.loadHistory`): `read` once it pends no
// more, `unreadable` when this app can never read it, with the reason in words a log line reads, and `gone` once
// chat no longer holds the session or chat stopped.
export type HistoryLoad =
  | { kind: 'read' }
  | { kind: 'unreadable'; reason: string }
  | { kind: 'gone' };

export interface ConversationCarried {
  sessionId: string;
  fromHostSessionId: string;
  toHostSessionId: string;
  projectDir: string;
  profile: string;
  titles: SessionTitles;
  sent: boolean;
  at: number;
  ephemeral?: true;
}

// The reply of a turn mail alone started, and the ids of the mail it took in.
export interface MailTurnReply {
  readonly mailIds: readonly number[];
  readonly reply: string;
}

// `agentEvent`: one agent event of a session chat owns, of a note turn's
// (`writeNote`) only `usage`, a compaction's pair and `sessionEnded`, still sent
// after the row closes for its process's `sessionEnded`; also a restored or resumed
// row's saved usage, read from its transcript rather than sent by a process,
// and the `interrupted` `compactionEnded` chat makes for a compaction whose
// process a clear or a failed attach let go.
// `planUsage`: the plan rows one of those sessions saw. Both carry the
// `profileDir` of the profile the row opened under: its `configDir` as the
// harness's profiles setting writes it, unexpanded; null is the harness
// default, which chat never sends.
// `sessionOpened`: a session chat now owns, with the profile it opened under,
// its host id and folder, and how it came to open; a row whose profile is not
// among the profiles of its harness fires none. A restored, resumed or
// attached row fires it before the session's slots exist and before chat's
// exports know the row. A new session's row fires it once its harness reports
// the host id, after its slots exist and the sessions row holds that id; it
// fires none, nor `sessionClosed`, when the row closes first. A row `launch`
// opened from a request with a `startedBy` carries it; every other
// `sessionOpened` has no `startedBy` key. One whose request named cards
// carries them as `cards`; every other has no `cards` key. A new row whose
// launch named controls other than the permission mode carries them as
// `launchPicks`, by control id; every other `sessionOpened` has no
// `launchPicks` key.
// `sessionClosed`: chat closing a row it holds, before its state goes, with the
// titles, `sent` and `headless` it had. A quit or relaunch fires none.
// `sessionCleared`: a clear moving a row to a new host id, once the fresh
// process reports that id, with the titles it holds and whether the old
// conversation was sent a message. A clear of a row with no host id yet fires
// none.
// `processEnded`: a row's live process exiting, outside a replay, or a restart
// of a running row whose new process failed to start, as a `crash` with `code`
// null and the start's error; a process a restart or a swap
// (`swapConversation`) ends and replaces fires none, nor does a swap's new
// process an undo ends and replaces. `hostSessionId` is the id it started
// under.
// `processStarted`: chat starting a new process for a row, a clear's fresh
// process, a restart and a swap included, once its instructions are built and
// before any message is written to it. An attach to a process already running fires
// none.
// `sessionOpened`, `sessionClosed`, `sessionCleared` and `processEnded` carry
// `ephemeral: true` for a row launched `ephemeral`, and no `ephemeral` key for
// any other row: a listener that writes to disk skips such a row.
// `sessionArchived`: a saved session's archived flag, once written.
// `messageSent`: a message written to the row's process, at the write: a queued
// message fires when it goes out, not when it queues; one an undone swap writes
// again fires again. `entryId` is the id in `chat.entries` of the entry the
// agent adds when it takes the message in.
// `turnStarted`, `turnFinished`: the row's shown `activity` leaving or reaching
// idle outside a replay, once per crossing. Hear these for "the row's work began
// or ended": they cover a compaction with no harness turn, a stopped turn, and an
// exit with no `turnEnded` (`how: 'rested'`). They do not pair, since a crossing
// in a replay fires none: `chatSessionSlot` holds the state. `turn` numbers the
// row's turns in this app run from 1, each crossing of a process counted once:
// a replay counts only its crossings past those already counted for that
// process, and `turnFinished` carries the number of the turn it ends; a working
// stretch with no idle between harness turns is one turn.
// `turnFinished`'s `mailOnly` is true when every harness turn since the row's
// last turn end that took in a message is one mail alone started, and one is
// (`mail-turns.ts`): no message of the user's or another sender's text.
// `mailTurnReply` is the main agent's last text in those of the turns that
// mail alone started, trimmed, or null: what a chat-only row drew nothing of,
// though the turns since that end mixed in another message. `mailIds` are the
// ids of the mail in every message those turns took in, in the order taken
// in, read from the envelopes as `mailTakenInLate`'s are.
// `historyRead`: the row's earlier conversation was put ahead of its entries,
// after an app start, a resume or a restart. `mailTurnReplies` are the replies
// of the finished turns among them all that mail alone started, oldest first,
// which a chat-only row draws nothing of: such a turn fired `turnFinished` in
// an earlier app run, or none when it ended while the app was closed.
// `agentEvent`'s `turnStarted` and `turnEnded` report the harness stream
// instead, replays included. A listener reading `chatSessionSlot` finds the new
// `activity` and a current `activeTime`. `turnFinished`'s `stopped` is true
// when the user's interrupt stopped the running turn that ended idle; false for
// every other end, `rested` included. Its `compactionOnly` is true when an
// app compaction ran since the last idle, no message was written to the process
// and the main agent did no work; always false for `rested`. A turn the
// agent owes, such as the one a finished subagent starts, may still follow.
// `mailTakenInLate`: the row's conversation holds the mail `ids`, though no
// `sendForReview` call or send prefix settled as taken in for it. It fires when
// an attach's replay shows the process received mail, in this app run or an
// earlier one, or left it waiting and the process then receives it, when a
// queued or later message or prefix brings mail that the saved conversation of
// a row with no process holds answered under the same envelope line, its body
// equal or running on after a blank line, when a recovered swap finds its first
// message was taken in, and for each later message or prefix that brings mail
// found in one of these ways, which is then not written. `turn` is the row's
// turn at that moment, 0 before its first turn in this app run. One id can
// come more than once, for mail long settled too.
// `mailKept`: a turn ended before the agent answered, and the conversation
// still holds the mail `ids`; before the write's follower hears it was not
// taken in, and in a replay too.
// `contextReset`: the row's conversation may no longer hold what was sent into
// it: a clear, a process start on a new conversation, or a finished
// compaction, replayed ones included. `isNewConversation` is true for the
// first two, false for a compaction and for a swap's start, whose first
// message carries the old conversation on.
// `userSent`: the user's own message to the row, before it is written or
// queued.
// `typedSent`: the user's own message from the row's composer, sent by their
// own key or click, once it is written to the agent: its whole text, uncut,
// and its image count. A queued one fires when it goes out; one pulled back,
// returned to the box or closed with its row before its write fires none.
// Never for a message another plugin sends, `byUser` ones included, nor for a
// send an agent's command run started.
// `turnInterrupted`: the user's interrupt of the row's running turn, before
// the harness hears it.
// `sessionRestarted`: the row's restart finished, its process running;
// `compacted` is true when a compaction loaded the current pinned blocks, false
// when it ran none or its compaction failed, so the next turn carries them.
// `unblocked`: the row's `blocked` ended with no turn of its own, at its reset
// time or a sign-in to its profile. Every other end of it comes with a
// `userSent`, a `contextReset` or a turn.
// `turnLost`: a row's turn ended with its process while chat did not hold that
// process, so no turn end of it arrives. Once per lost turn. `finished` is true
// when the turn came to its own end unseen, and false when it was cut or ended
// with no reply, as a refused turn does; the row shows its quit-during-turn
// notice only then.
export interface ChatMainEvents extends EventShape {
  agentEvent: ChatAgentEvent;
  planUsage: { profileDir: string | null; update: PlanRowUpdate };
  sessionOpened: {
    sessionId: string;
    profileDir: string;
    hostSessionId: string;
    projectDir: string;
    profile: string;
    origin: SessionOrigin;
    startedBy?: string;
    cards?: readonly string[];
    launchPicks?: Readonly<Record<string, string>>;
    ephemeral?: true;
  };
  sessionClosed: {
    sessionId: string;
    hostSessionId: string;
    projectDir: string;
    profile: string;
    titles: SessionTitles;
    sent: boolean;
    headless: boolean;
    reason: SessionCloseReason;
    ephemeral?: true;
  };
  sessionCleared: {
    sessionId: string;
    oldHostSessionId: string;
    newHostSessionId: string;
    projectDir: string;
    profile: string;
    titles: SessionTitles;
    sent: boolean;
    ephemeral?: true;
  };
  conversationCarried: ConversationCarried;
  noteTurnFinished: { sessionId: string };
  processEnded: {
    sessionId: string;
    hostSessionId: string;
    reason: ProcessEndReason;
    code: number | null;
    error: string | null;
    ephemeral?: true;
  };
  processStarted: { sessionId: string };
  processAttached: { sessionId: string };
  historyRead: {
    sessionId: string;
    mailTurnReplies: readonly MailTurnReply[];
  };
  turnLost: { sessionId: string; hostSessionId: string; finished: boolean };
  mailTakenInLate: { sessionId: string; ids: readonly number[]; turn: number };
  mailKept: { sessionId: string; ids: readonly number[] };
  contextReset: { sessionId: string; isNewConversation: boolean };
  userSent: { sessionId: string };
  typedSent: { sessionId: string; text: string; images: number };
  turnInterrupted: { sessionId: string };
  unblocked: { sessionId: string; reason: TurnBlockReason };
  sessionRestarted: { sessionId: string; compacted: boolean };
  sessionArchived: { hostSessionId: string; archived: boolean };
  messageSent: { sessionId: string; entryId: string };
  turnStarted: { sessionId: string; turn: number };
  turnFinished: {
    sessionId: string;
    how: 'idle' | 'rested';
    turn: number;
    stopped: boolean;
    compactionOnly: boolean;
    mailOnly: boolean;
    mailTurnReply: string | null;
    mailIds: readonly number[];
  };
}

export interface UnreadPins {
  unread: string;
  text: string | null;
}

export type PinnedBlock = string | UnreadPins;

// The main part's exports.
export interface ChatMainExports {
  // Starts a session and sends `message` as its first message; leaves the
  // selected row as it was. With `unattended` true the row denies each
  // permission prompt at once and raises no `Turn finished` mark. With
  // `permissions: 'auto'` each of the row's process starts runs in its
  // harness's most permissive mode.
  // `instructions` follow the global `addInstructions` texts and the
  // `addRowInstructions` texts at each of the row's process starts; `owner` names the plugin the row belongs to, and
  // such a row raises no `Turn finished` mark. Resolves to the new row's
  // sessionId; rejects, opening nothing, on an image chat refuses (with the
  // refusal text), a profile no registered harness declares, an unknown
  // project, no pool provider, a pool with no clones, or an unknown control
  // id. The request's profile wins over a project's own. A pool project's session starts
  // in the pool's lowest-numbered clone. It runs on the harness that declares
  // its profile. With `ephemeral` the row is never saved, its folder never
  // joins the recent folders, and its events carry `ephemeral: true`. It runs
  // as `role`, `defaultRole` when left out, read again from the roles folder.
  launch(request: LaunchRequest): Promise<string>;
  // A launch the session host starts later: chat's instructions as they stand
  // now, the role's rules read again, each `addRowInstructions` text, the
  // request's own, the headless note when `request.headless`,
  // `request.controls` as the first process's, `env` added to the run's
  // environment, and fresh ids (host session id, process id, row id, message
  // uuid), on the harness that declares its profile. The adopt's `role` names
  // `request.role`, `defaultRole` when left out. Opens nothing. Rejects where `launch` rejects, an
  // unknown control id included, on `ephemeral` (`chat cannot prepare an
  // ephemeral launch`) and on `permissions: 'auto'` (`chat cannot prepare a
  // permissive launch`).
  prepareLaunch(
    request: LaunchRequest,
    env: Readonly<Record<string, string>>,
  ): Promise<PreparedLaunch>;
  // Chat's checked projects, in settings order, as the channel's `projects`
  // gives the page.
  projects(): readonly ChatProject[];
  // Opens the row of a run the session host started from a `prepareLaunch`,
  // inside a sessions connect hold: attached when the host still runs its
  // process, else resting with its history pending. Resolves to the row's
  // sessionId once the attach settled and, for a resting row, its history was
  // read. When a row already holds the host session id, opens nothing and
  // resolves to that row's sessionId, once a resting row chat holds has its
  // history read. Never rejects over controls: an id the harness no longer
  // declares is dropped and logged. Rejects after `detachAll` and when the row
  // cannot open.
  adopt(run: AdoptRequest): Promise<string>;
  // The channel's resume for another plugin: resolves to the row's sessionId.
  // A row chat holds for the host id is returned only when its owner is the
  // request's (none when absent), taking the request's `role` when it names
  // one, and activated only when it has no owner;
  // a held row with another owner rejects, naming both, and so does a session
  // open on a row chat does not hold.
  // `instructions` and `owner` are as `launch` has them, and a resume with
  // `owner` opens its row unselected.
  resume(request: ResumeRequest): Promise<string>;
  // The profile of a session chat owns; null for any other session id.
  profileOf(sessionId: string): string | null;
  // The clock of a session chat owns; null for any other session id.
  activeTime(sessionId: string): ActiveTime | null;
  // The agent that made a tool call, by its host tool-use id: MAIN_AGENT_ID or
  // a subagent's id, as the session's stream names it. For a call the stream
  // has not named yet it waits a short while, then resolves null; for a
  // session chat does not hold it resolves null at once.
  toolCaller(sessionId: string, toolUseId: string): Promise<string | null>;
  // Whether a session chat owns is headless; false for any other session id.
  isHeadless(sessionId: string): boolean;
  // Whether a session chat owns is unattended (launched with `unattended`
  // true); false for any other session id.
  isUnattended(sessionId: string): boolean;
  // Whether mail alone started the turns of a session chat owns since its
  // last turn end, read mid-turn as `turnFinished`'s `mailOnly` reads them at
  // the end; false for any other session id.
  isMailOnlyTurn(sessionId: string): boolean;
  // The name a session goes by in a quoted line another plugin writes, by
  // `senderDisplayName`, escaped: its title as a rename starts from, else its
  // side-bar label, else its id.
  senderName(sessionId: string): string;
  // Whether the harness process of a session chat owns started with the
  // headless note, which is the flag at its last process start (a `/clear`
  // included), or its saved flag when it has not started one in this app run;
  // false for any other session id. `isHeadless` can differ once the flag
  // changes, since a running process keeps the instructions it started with.
  launchedHeadless(sessionId: string): boolean;
  // The folders a session chat owns works in: its project folder, its clone's
  // linked worktree roots as last read, and each clone of a pool whose clone
  // holds the project folder; [] for any other session id.
  workFolders(sessionId: string): readonly string[];
  // The profile a launch takes when its caller names none: the profile of a
  // session chat owns, else the first profile of chat's `defaultHarness`; null
  // when that harness is not registered or has no profiles.
  // `sessionId` is null when the launch comes from no session.
  defaultProfile(sessionId: string | null): string | null;
  // Settles once main's restore of the saved rows ends, a failed one
  // included, so it never rejects; until then profileOf is null for a row the
  // restore is about to reopen.
  restored(): Promise<void>;
  // Once chat's restore ends, reads a restored session's earlier conversation into chat.entries, as the page's
  // loadHistory does, and resolves only once the history is read or can never be read in this app. A row that cannot
  // read yet (it waits on its harness, its harness or profile is missing, or the session host refused its list: not
  // started, a reply timeout, a dropped link) is read as soon as that cause clears, a host connect included, and the
  // call resolves then. Resolves `read` once the history pends no more: read now or by an earlier call (a failed
  // read's notice included), or none pending. Resolves `unreadable`, with the reason, when the row's unheld process
  // runs in another app version: chat cannot see it end. Resolves `gone` for a session chat does not hold, one it
  // stops holding while the call waits, and once chat stops.
  loadHistory(sessionId: string): Promise<HistoryLoad>;
  settled(sessionId: string): Promise<void>;
  // Sends as the composer does: queued while the session's turn or compaction
  // runs, and an idle send can be held by a send gate. A message with `mail`
  // is written as is and never returns to the box.
  // Rejects for a session chat does not hold, the layout preview included.
  send(sessionId: string, message: OutgoingMessage): Promise<void>;
  // While the session's turn runs, writes `message` to the agent at once, so
  // the running turn takes it in after its running tool returns, before the
  // agent's next step; it shows in `chat.queued` until the agent takes it in.
  // Resolves true once the agent confirms it queued the message or its entry
  // arrives `received`, false once its entry arrives `notReceived`, the agent
  // drops it, its process ends, or its harness reports no lifecycle to confirm
  // it; an entry `sent` settles nothing. With no turn running, while a compaction,
  // a note turn or a swap runs, a gate waits or a hold is up, or when the write
  // fails (logged), it writes and queues nothing and resolves false: chat never
  // writes the message late. A
  // line the agent already holds may still fold into the turn after a caller's timeout,
  // or run as a turn of its own after an interrupt. Rejects for a session chat
  // does not hold at the call; resolves false for one that closes while the
  // call waits on its attach.
  sendIntoTurn(sessionId: string, message: OutgoingMessage): Promise<boolean>;
  // Writes `message` into the session's turn as `sendIntoTurn` does when one
  // takes it in, and otherwise sends it as `send` does. Resolves with the
  // `turn` of the `turnStarted` that took it in: the running turn's when its
  // entry arrives `received`, else the next turn to start; an entry `sent`
  // settles nothing. Resolves null when the agent drops it or never sends it
  // to the model (its entry arrives `notReceived`), its process ends first,
  // it leaves the queue unsent, its row closes or clears, or its write into
  // the turn fails, and at once, unwritten, for mail to a row whose `blocked`
  // is set. It resolves null, unwritten, for mail the row's conversation is
  // found to hold, once any of it the process still holds has settled. A
  // message that resolved null as the agent dropped it, its
  // process ended, its row cleared or an interrupt took it out of the queue
  // comes back nowhere, neither queue nor box: the caller holds it. `send`'s
  // refusals reject, and so does a session chat does not hold at the call; one
  // that closes while the call waits on its attach resolves null.
  sendForReview(
    sessionId: string,
    message: OutgoingMessage,
  ): Promise<number | null>;
  // The messages the user sent from the row's composer by their own key or
  // click, oldest first, the newest USER_TYPED_LIMIT kept and saved with the
  // row, those before a `/clear` included; [] for a row chat does not hold. A
  // send an agent's command run started, a send chat refused, a text longer
  // than USER_TYPED_MAX_LENGTH and messages other plugins send, `byUser` ones
  // included, are not in it.
  userTyped(sessionId: string): readonly string[];
  // Sets a control of a session chat holds as the user's pick in the chat picker does. A row whose process runs:
  // as the channel's setControl, its throws included, and the pick is the user's once a controls report holds it.
  // A row with no running process: sets the control's value in chat.controls and keeps the value as a confirmed
  // pick (a permissionMode control keeps only its value), saves the row, and the next process start passes it.
  // Throws for a session chat does not hold, a row waiting on its harness, a row still attaching, a control id
  // chat.controls does not hold for the row, and a value that is no choice of that control.
  pickControl(sessionId: string, controlId: string, value: string): void;
  // The `/clear` command's clear: resolves once the fresh process started and
  // reported its host session id; rejects when it cannot start, while a
  // `/restart` starts the row's process or a swap runs, or for a session chat
  // does not hold.
  // `sessions.hostSessionChanged` is emitted before it resolves.
  clear(sessionId: string): Promise<void>;
  // The `/restart` command's restart, as the page channel's `restart` runs it: settles and adds notices as
  // `ChatSessions.restart` says, and logs and does nothing for a session chat does not hold.
  restart(sessionId: string): Promise<void>;
  // Adds a notice entry to the session's chat, kept across a page reload; logs and adds nothing for a session chat
  // does not hold. For answering a command the user typed: a chat-only row draws it even inside a turn mail alone
  // started.
  notice(sessionId: string, text: string, tone: 'info' | 'error'): void;
  stopTask(sessionId: string, taskId: string): boolean;
  findTask(
    sessionId: string,
    taskId: string,
    processes: readonly ProcessSample[],
  ): Promise<TaskProcesses | null>;
  // Drops every session chat holds in `projectDir` (compared as samePath
  // does), a resting one included, as a `sessions.closed` would, without
  // asking the close guards: for a self-test that starts its project over.
  // Each fires `sessionClosed` with reason `project-closed`. Resolves once
  // each one's owned session has ended and its row is gone, or when chat
  // stops while it waits; a call made after chat has stopped rejects.
  closeSessionsIn(projectDir: string): Promise<void>;
  // Ends one session chat owns, as a sessions.closed would, without asking the
  // close guards; fires sessionClosed with `reason`. Resolves once its row is
  // gone, or when chat stops while it waits; rejects for a session chat does
  // not hold, and a call made after chat has stopped rejects.
  close(sessionId: string, reason: SessionCloseReason): Promise<void>;
  // Text every session chat starts from now on carries to its harness, after
  // the texts registered before it; a running session keeps what it started
  // with. Disposing it leaves later starts without it. The
  // `addRowInstructions` texts, then a session's own `instructions`, follow
  // these texts.
  addInstructions(text: string): Disposable;
  // Asked at each of a row's process starts — a launch, a resume or relaunch, a `/clear` and a Clear & make
  // included — for text that row carries to its harness, after the global `addInstructions` texts and before
  // the row's own: one block, or a list of separate blocks, an `UnreadPins` standing for those it could not read:
  // a start passes its `text`, and a changed-pins read keeps the held blocks whose first line starts with `unread`,
  // or takes `text` when none is held. It is also asked with `start` false when a resumed
  // or compacted row's changed-pins note is read, which compares their lines; such a read must change
  // no record of what the row was given. Undefined means what the reader pins is not read yet: the note waits
  // for it, and a start counts it as none. `startedBy` is the launching row during a launch's first start, else
  // null. `cards` is the launch's named cards during its first start, `[]` once the row has opened. A reader that
  // throws is logged and counts as null. A running process keeps what it started with.
  // Disposing it leaves later reads without it.
  addRowInstructions(
    read: (row: {
      rowId: string;
      startedBy: string | null;
      cards: readonly string[];
      start: boolean;
    }) => string | readonly PinnedBlock[] | null | undefined,
  ): Disposable;
  // What a reader pins on the row may have changed: the row's next turn compares its pinned blocks with those its
  // conversation holds, and leads with the lines that differ. It starts no turn, and does nothing for a session chat
  // does not hold.
  pinsMoved(sessionId: string): void;
  // Hears each `addInstructions` and `addRowInstructions` registration and
  // each disposal of one, so a prepared run can be prepared again with the
  // texts a live start would get. A listener that throws is logged and breaks
  // no registration.
  onInstructionsChanged(listener: () => void): Disposable;
  // Gates are asked before a write to an idle session, those added with `first`
  // ahead of the others and each group in registration order; the first non-null
  // verdict holds the send, and no later gate is asked unless that verdict was a
  // `wait` whose outcome is `next`. A gate that throws is logged and counts as
  // null, and a `run` that throws or rejects is logged and counts as `next`.
  // Disposing the handle removes the gate.
  addSendGate(gate: SendGate, options?: { first?: true }): Disposable;
  // Checks are asked in registration order before a `start_session` call with
  // valid arguments launches; the first text refuses the launch, and no later
  // check is asked. A check that throws is logged and counts as null. `launch`
  // asks none. Disposing the handle removes the check.
  addLaunchCheck(check: LaunchCheck): Disposable;
  // Asked in registration order at each write that starts a row's turn: an idle
  // send once its gates let it through, the next queued message at a turn's
  // end, a held row's release. The kept prefixes lead the message, a blank line
  // between parts: the texts of those without `mail`, then the texts of those
  // with it, then, when message text that is not mail follows, MAIL_END_LINE,
  // then the message; slash text asks no reader. Writes into a running turn
  // and a launch's first message ask none. A turn that starts with no write
  // since the row went idle gets the texts by a write into it alone. A reader
  // that throws is logged and counts as null. Disposing the handle removes
  // only this reader.
  addSendPrefix(
    read: (row: { rowId: string }) => SendPrefix | null,
  ): Disposable;
  // A row is chat-only (`ChatSessionInfo.chatOnly`: no mail rows, a bare
  // composer) while any reader still registered returns true for it. Chat asks
  // at the row's open, at each registration, at a handle's `changed()` and at
  // its `dispose`; `changed()` after `dispose` does nothing. A reader that
  // throws is logged and counts as false.
  addChatOnly(read: (row: { rowId: string }) => boolean): ChatOnlyHandle;
  // At each process start chat asks the newest reader still registered for the
  // context size above which the harness may compact the idle session on its
  // own; with none, or when it throws (logged), the harness keeps its default. A
  // running process keeps what it started with. Disposing the handle removes the
  // reader.
  addIdleCompactThreshold(read: () => number | null): Disposable;
  addCompactionDeadline(read: () => number | null): Disposable;
  // A restart compacts its row once the new process is idle when any gate
  // still registered returns true for it; otherwise it compacts nothing, and
  // the row's next turn carries what changed in its pinned blocks since its
  // conversation's system prompt was written. A gate that throws is logged
  // and counts as false. Disposing the handle removes the gate.
  addRestartCompactGate(
    gate: (row: { rowId: string; hostSessionId: string }) => boolean,
  ): Disposable;
  addRestartGate(gate: RestartGate): Disposable;
  restartFacts(rowId: string): RestartFacts | null;
  writeNote(
    rowId: string,
    note: {
      prompt: string;
      save: (text: string) => Promise<boolean>;
      onFailed?: (why: string) => void;
    },
  ): Promise<NoteOutcome>;
  swapConversation(
    rowId: string,
    swap: {
      build: () => Promise<CarriedStart | null>;
      reason: string;
      beforeTokens: () => number | null;
      goOnText: string;
      onFailed?: (why: string) => void;
    },
  ): Promise<SwapOutcome>;
  // Compacts an idle session chat holds (trigger `app`), its dock showing
  // `reason` from the call until the compaction ends; messages sent meanwhile
  // queue behind it, and a working stretch that ran only it raises no
  // `Turn finished` mark. True when it started one. False, logged, starting
  // nothing, for a session chat does not hold, one whose process is not
  // running or still attaching, one not idle, one with a compaction or a note
  // turn running, a hold up or a gate's wait open, one whose restart is starting
  // its process or whose swap runs, or when the harness refuses.
  compact(sessionId: string, reason: string): boolean;
  // Sections show at the top of the start prompt in registration order. One
  // whose `rows` fails is logged and left out. Disposing the handle removes the
  // section.
  addResumeSection(section: ResumeSection): Disposable;
  // The newest provider still registered answers every pool question;
  // disposing the handle removes it, and the one registered before it answers
  // again. With none registered a pool project can neither start nor list its
  // saved sessions. Each row's project is re-asked at the add, at the handle's
  // `changed()` and at its `dispose`; `changed()` after `dispose` does nothing.
  addPoolProvider(provider: PoolProvider): PoolProviderHandle;
  // Saves the role of a row chat holds, then tells each `onRoleChanged`
  // listener; the role it already holds changes nothing. A running process
  // keeps its role: the row's next process start takes the new one. Logs and
  // does nothing for a session chat does not hold.
  setRole(rowId: string, role: string | null): void;
  // The role saved with a row chat holds; null for a row saved without one and
  // for a session chat does not hold.
  roleOf(rowId: string): string | null;
  // The `defaultRole` setting: the role a session takes when nothing picks one.
  defaultRole(): string;
  // Hears each `setRole` that changed a row's role. A listener that throws is
  // logged and breaks no other.
  onRoleChanged(
    listener: (rowId: string, role: string | null) => void,
  ): Disposable;
  loginWorked(profileDir: string, at: number): void;
  isSignedOut(profileDir: string): boolean;
}

export const chatMainKey: DependencyKey<ChatMainExports, 'main', 'chat'> = {
  id: 'chat',
  process: 'main',
};

// The session an app slash command was sent in: `args` is the trimmed text
// after the name, '' when none. A resting session takes notices.
export interface SlashCommandContext {
  sessionId: string;
  profile: string;
  args: string;
}

// A `/name` the app runs itself in place of sending it to the agent. `name`
// has no leading `/` and no whitespace; a registered name wins over the
// agent's command of the same name. `leadsIn` answers true for a session
// whose `/` completion ranks the command first among the commands the typed
// text matches equally, so Tab on a shared prefix picks it.
export interface AppSlashCommand {
  name: string;
  description: string;
  leadsIn?(sessionId: string): boolean;
  run(context: SlashCommandContext): Promise<void> | void;
}

// A composer part's stop on a Chat tab's entry cursor: `j` on the last stop of
// the entries offers it the cursor.
export interface ComposerStop {
  // Takes the entry cursor in `sessionId`; false when the part has nothing to
  // select, and `j` stays put. Before it returns true the part sets its own
  // base scope through its own `api.keys.setScope`; returning false it changes
  // nothing.
  enter(sessionId: string, exits: ComposerStopExits): boolean;
  // The cursor left by a chat action (the box took focus, the tab hid); the
  // part drops its selection and scope. Chat also calls it right after the
  // part's `enter` threw, so it may find `enter` half done. It sets no scope:
  // chat, or the view that took the keys, sets one.
  leave(sessionId: string): void;
}

// How a holding part hands the cursor back. A part calls each at most once
// per `enter`; a call after chat took the cursor back does nothing.
export interface ComposerStopExits {
  // Back to the last entry, chat's scope in force again.
  toEntries(): void;
  // Focuses the chat box as `i` / `a` do.
  toBox(how: 'insert' | 'append'): void;
}

// What a plugin draws above every Chat tab's composer: chat hands it a
// wrapper and the tab's session id. Chat draws the parts top to bottom by
// `order`, equal orders keeping add order, and offers the entry cursor to each
// part with a `stop` in that order, the first to take it holding it.
export interface ChatComposerPart {
  id: string;
  order: number;
  build(parent: HTMLElement, sessionId: string): { dispose?(): void };
  stop?: ComposerStop;
}

// What a plugin draws in every Chat tab's status line, after the control
// chips: chat hands it a wrapper and the tab's session id.
export interface ChatStatusPart {
  id: string;
  build(parent: HTMLElement, sessionId: string): { dispose?(): void };
}

// A side part's handle on its section's frame in one Chat tab. `setSummary` sets
// the text at the frame's end, null for none, drawn in the colour `tone` names
// when one is given; after the build's dispose it does nothing.
export interface ChatSideSection {
  setSummary(text: string | null, tone?: 'accent'): void;
}

// What a plugin draws in the session hub beside every Chat tab's entries and
// composer, as one section: chat draws the frame with `title` and hands `build`
// the frame's body, the tab's session id and the section. Chat sorts the sections
// by `order`, equal orders keeping add order. The body adds its own padding, so
// the part adds none. A part that draws nothing, by drawing no child element in
// `parent` or by setting `hidden` on each, hides its section. It takes no stop
// and no key scope. The chat layout's `sideSection` gets the part's id, so a
// layout may frame one part its own way: the default draws `chat.session` as the
// hub's header, with no head, which the hub's cursor then passes over. A part
// marked `shrinksLast` keeps its height while the other sections give theirs up,
// down to a few lines each, and gives up its own only down to a larger floor. A
// part marked `keepsHeight` never gives up height. Once every section is down to
// its floor, the whole hub scrolls. A part marked `startsCollapsed` draws its
// section folded until the user opens it; the user's open or fold is kept as
// every section's is, across tabs and restarts.
export interface ChatSidePart {
  id: string;
  title: string;
  order: number;
  shrinksLast?: true;
  keepsHeight?: true;
  startsCollapsed?: true;
  build(
    parent: HTMLElement,
    sessionId: string,
    section: ChatSideSection,
  ): { dispose?(): void };
}

// One command the `/` completion offers, whoever holds it: an app command, or
// an agent command the app holds no name of. An app command has no argument
// hint or aliases; a Claude command named `plugin:name` has the name after the
// first `:` among its aliases, unless another command is named it or the CLI
// gave it to another as an alias.
export interface CompletionCommand {
  name: string;
  description: string;
  argumentHint: string;
  aliases: readonly string[];
  source: 'app' | 'agent';
}

// Draws one `/` completion row into `row`, an element inside the row after its
// name that starts empty, holds one line and is cut to the width the name
// leaves, and returns true when it took the row: no older draw then runs. A draw
// that returns false or throws leaves `row` empty for the next. CodeMirror draws
// a row again each time it rebuilds the list, and only the rows it shows, so a
// draw runs any number of times for a command, on a new `row` each time.
export type CompletionRowDraw = (
  command: CompletionCommand,
  row: HTMLElement,
) => boolean;

// The page part's exports. `addSlashCommand` registers an app slash command
// until its `dispose`, and throws when the name is already registered.
// `addCompletionRow` adds a draw for the `/` completion's rows until its
// `dispose`; the newest draw goes first, and a draw that throws is logged and
// counts as false.
// `fillComposer` replaces the session's draft, leaving its attached images,
// selects its Chat tab and focuses the box in insert mode at the end; an
// unknown session is logged and ignored. `addComposerPart` throws on an id
// already added; adding a part and disposing its `Disposable` each draw every
// Chat tab's composer again. A part is built each time the composer draws,
// which is at a layout change and at a part add or removal, not on each status
// line draw, so a part whose content changes redraws into its wrapper itself.
// A part is drawn in every Chat tab, the layout preview's included.
// `addStatusPart` follows the same rules for a status part: it throws on an id
// already added; adding one and disposing its `Disposable` each draw every
// Chat tab's composer again; a status part is built at each composer draw and
// redraws into its wrapper itself when its content changes; it draws in every
// Chat tab, the preview's included.
// `addSidePart` throws on an id already added; a side part draws in every Chat
// tab, the preview's included, as a section of the session hub at its place by
// `order`. It is built once per tab, when it is added or its tab is built, and
// disposed when it is removed or its tab closes; a chat layout change disposes
// and builds it again. Adding or removing another side part, a composer draw and
// a change to its frame (a collapse, a summary) each leave it and its parent as
// they are, so a part whose content changes redraws into its parent itself. A
// part whose build throws is logged and stays unbuilt in that tab until it is
// added again or the chat layout changes. A part marked `shrinksLast` keeps its
// height while the other sections give theirs up, down to a few lines each.
// `activeTime` is the session's clock in `chat.session`, null for a session with
// no key there; read the total at a moment with `activeMsAt`.
// `setHeadless` turns the session's headless flag on or off through the
// channel's `setHeadless`; the flag shows in `chat.session`.
// `mountChat` draws the Chat tab's view of a session whose row has an owner
// into `element`, in place of a Sessions tab (`ChatMount`).
// `addEntryRenderer` adds a renderer for entries of `kind` until its
// `dispose`; an entry draws with the user's layout when it names the kind,
// else with the latest-added renderer whose `kind` matches and whose `match`
// passes, else with `default`; adding or disposing one redraws every Chat
// tab's entries.
// `addEntryPart` adds a part drawn inside entries of its `kinds` until its
// `dispose`, wherever a layout calls `kit.entryParts`; it throws on an id
// already added, and adding or disposing one redraws every Chat tab's entries.
// `showHubForNow` shows the session hub in every Chat tab and expands the
// section of side part `sectionId` until the returned handle's dispose,
// without writing `uiState`. Holds stack: the hub stays shown while any hold
// lives. Each dispose after the first does nothing. The last dispose shows the
// hub and the section as `uiState` holds them then.
// `addMessageTool` makes each main agent call of tool `toolName` (the
// harness's full name, such as an MCP tool's `mcp__<server>__<tool>`) whose
// input's `text` is a non-blank string and whose call did not fail draw in
// every Chat tab as the agent's message holding that text, until its
// `dispose`; on a chat-only row it draws even in a turn mail alone started,
// which the row otherwise leaves out. A name added more than once stays
// added until its last `dispose`; a name's first add and its last `dispose`
// each redraw every Chat tab's entries.
// `setHeaderTag` sets the tag `sourceId` holds on the session hub's Session
// header, null removing it, as sessions' `setRowTag` does on a row: the header
// draws its tags after the model and effort, in the order each source first
// set a non-null tag in this page's life; an equal tag draws nothing new. A tag
// set before the session's hub exists shows once it does. Chat forgets a
// session's header tags when its row leaves `sessions.rows`, as sessions'
// `setRowTag` drops a leaving row's tags, and every page load starts with none.
// `rowProfileName` is the profile name chat's row profile part draws under the
// session's row: the profile chat opened a session it holds under, else the
// profile whose config folder the row's is; null for a row with neither.
// `newSessionWithDraft` opens the new-session prompt as the `startNewSession`
// command does, and once the session it starts has its Chat tab (its
// `chat.session` key and its `sessions.rows` row both on the page), puts `text`
// in that session's box as `fillComposer` does, unsent. It resolves to the new
// row's id once the box is filled, and to null, never rejecting, when no
// session starts or the fill cannot run: the user leaves the prompt, another
// chat picker list replaces a prompt step, a sign-in ends signed out, the
// prompt cannot open, the start fails, the prompt opens again before the start,
// the page stops, the session's key leaves before its tab exists, or no tab
// exists 10 s (the start prompt's `JOIN_WAIT_MS`) after the start; a session
// that closes before its key arrives resolves at that wait.
export interface ChatPageExports {
  addSlashCommand(command: AppSlashCommand): Disposable;
  addCompletionRow(draw: CompletionRowDraw): Disposable;
  fillComposer(sessionId: string, text: string): void;
  newSessionWithDraft(text: string): Promise<string | null>;
  addComposerPart(part: ChatComposerPart): Disposable;
  addStatusPart(part: ChatStatusPart): Disposable;
  addSidePart(part: ChatSidePart): Disposable;
  activeTime(sessionId: string): ActiveTime | null;
  setHeadless(sessionId: string, headless: boolean): Promise<void>;
  mountChat(element: HTMLElement, sessionId: string): ChatMount;
  addEntryRenderer<K extends AnyEntryKind>(
    renderer: ChatEntryRenderer<K>,
  ): Disposable;
  addEntryPart<K extends AnyEntryKind>(part: ChatEntryPart<K>): Disposable;
  showHubForNow(sectionId: string): Disposable;
  setHeaderTag(sessionId: string, sourceId: string, tag: RowTag | null): void;
  rowProfileName(sessionId: string): string | null;
  addMessageTool(toolName: string): Disposable;
}

// Draws entries of `kind`, a known kind or a harness's own
// (`<harness id>:<kind>`), whose `match`, when given, returns true; `build`
// takes a chat layout's entry builder's arguments. `match` is asked again at
// each update of the entry, and an answer that changes what draws it draws
// the entry anew. A `build` or view `update` that throws leaves the entry to
// `default`; a `match` that throws counts as false.
export interface ChatEntryRenderer<K extends AnyEntryKind = AnyEntryKind> {
  kind: K;
  match?(input: EntryInput<K>): boolean;
  build: EntryBuilder<K>;
}

// What a part's `build` is handed: the session the entry belongs to, and
// the entry's input as the layout's builder gets it.
export interface ChatEntryPartContext<K extends AnyEntryKind> {
  sessionId: string;
  input: EntryInput<K>;
}

// Draws inside entries of `kinds`, a known kind or a harness's own, into
// its own wrapper. `update`, when returned, runs with each later version of
// the entry after the entry's view updated in place; `dispose`, when
// returned, runs once chat drops the build: before an entry drawn again builds
// the part again, and when the entry leaves or its view goes. A `build` that
// throws is logged and draws nothing; the entry still draws. A `dispose` that
// throws is logged.
export interface ChatEntryPart<K extends AnyEntryKind = AnyEntryKind> {
  id: string;
  kinds: readonly K[];
  build(
    parent: HTMLElement,
    context: ChatEntryPartContext<K>,
  ): { update?(input: EntryInput<K>): void; dispose?(): void };
}

// A session's chat view drawn into another plugin's element by `mountChat`:
// its entries, composer and session hub, as its Chat tab would show them. The
// host calls `shown` each time its pane becomes the visible surface, which hands
// the view chat's keys, and `hidden` when it stops, before it sets its own
// scope. `mountChat` throws an `Error` whose message is the reason when the
// page has stopped (`chat page is stopped`), when the session's row has no
// owner (`session <id> is not owned; it shows in Sessions`), or when the
// session is already mounted (`session <id> is already mounted`). A mount made
// before the session's `chat.session` key or its row reaches the page returns at
// once, leaves `element` empty, and draws once both arrive; one whose row
// arrives with no owner draws nothing. `dispose` removes the view and leaves
// the session running, and the session may be mounted again; the session's row
// leaving disposes the mount, and each call on a disposed mount does nothing.
export interface ChatMount extends Disposable {
  shown(): void;
  hidden(): void;
}

export const chatPageKey: DependencyKey<ChatPageExports, 'page', 'chat'> = {
  id: 'chat',
  process: 'page',
};

// The visible Chat tab's focused stop: the tab's session, the id of the slot the
// stop belongs to (an entry's id, an activity line's run id or a pending row's
// stop id; for a block stop the entry holding the block), and the block's index
// among that entry's `[data-md-lines]` elements in document order, null on a stop
// that is no block.
export interface ChatFocus {
  sessionId: string;
  entryId: string;
  block: number | null;
}

// The visible Chat tab's focused stop, null with no visible Chat tab, no focused
// stop, or while a composer part's stop holds the cursor; written as the cursor
// moves, before the key that moved it returns. A reader finds the elements by the
// marks chat sets: each Chat tab's root carries `data-chat-session` with its
// session id, and each slot (`.chat-entry-slot`) `data-chat-entry` with its id.
export const chatFocusSlot: SlotKey<ChatFocus | null, 'page', 'chat'> = {
  id: 'chat.focus',
  process: 'page',
  kind: 'value',
};

// The commands a click runs on what it landed on, each naming the session whose
// Chat tab holds it. A key on the focused item runs its own command instead.

// Allows the pending permission entry `entryId`, as its Allow once does.
export const chatAllowEntryCommand: CommandKey<
  { sessionId: string; entryId: string },
  'chat.allowEntry'
> = { id: 'chat.allowEntry' };

// Opens the reason box for the pending permission entry `entryId`.
export const chatDenyEntryCommand: CommandKey<
  { sessionId: string; entryId: string },
  'chat.denyEntry'
> = { id: 'chat.denyEntry' };

// Removes the attached image at `index`.
export const chatRemoveImageAtCommand: CommandKey<
  { sessionId: string; index: number },
  'chat.removeImageAt'
> = { id: 'chat.removeImageAt' };

// Opens or closes the activity line of run `runId`.
export const chatToggleRunCommand: CommandKey<
  { sessionId: string; runId: string },
  'chat.toggleRun'
> = { id: 'chat.toggleRun' };

// Opens or closes entry `entryId`'s expander at creation-order `place`.
export const chatToggleExpanderCommand: CommandKey<
  { sessionId: string; entryId: string; place: number },
  'chat.toggleExpander'
> = { id: 'chat.toggleExpander' };

// Pulls the pending message `queuedId` back into the box.
export const chatPullBackMessageCommand: CommandKey<
  { sessionId: string; queuedId: string },
  'chat.pullBackMessage'
> = { id: 'chat.pullBackMessage' };

// Collapses or expands the session hub section of the side part with this id,
// in every tab.
export const chatToggleSectionCommand: CommandKey<
  string,
  'chat.toggleSection'
> = { id: 'chat.toggleSection' };

// Opens the image viewer on user entry `entryId`'s images at `index`.
export const chatOpenImageCommand: CommandKey<
  { sessionId: string; entryId: string; index: number },
  'chat.openImage'
> = { id: 'chat.openImage' };

// Moves the entry cursor to stop `stopId`.
export const chatMoveFocusCommand: CommandKey<
  { sessionId: string; stopId: string },
  'chat.moveFocus'
> = { id: 'chat.moveFocus' };
