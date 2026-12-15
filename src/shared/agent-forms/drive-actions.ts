import type {
  AgentFormToolResult,
  AgentFormToolSession,
} from '../../contracts/agent-forms';
import type { DriveHost } from '../../contracts/plugin';
import {
  argsObject,
  nullableStringOr,
  optionalString,
  requiredString,
} from '../drive-args';

// The sessions plugin's ConnectedSession and its main exports' `connect`,
// restated structurally: `src/shared` imports no plugin contract.
export interface AgentFormDriveSession extends AgentFormToolSession {
  session: { id: string };
}

export interface AgentFormDriveSessions {
  // Connects a session for the host session id, with no row until a form
  // shows, or joins the owned session holding it. A drive session names no
  // row, so `rowId` is null.
  connect(info: {
    sessionId: string;
    projectDir: string | null;
    harness: string;
    rowId: null;
  }): AgentFormDriveSession;
}

// What one form type's drive actions are called and what they open.
// `pluginId` qualifies the actions (`forms.openRound`) and names the sessions
// they connect (`drive-forms-<n>`); `formArg` is the open action's arg holding
// the tool input, `defaultForm` the input when the caller leaves it out, and
// `openTool` the tool the open action calls.
export interface AgentFormDriveWords {
  pluginId: string;
  openAction: string;
  formArg: string;
  defaultForm: unknown;
  openTool: string;
  openDescription: string;
  answersDescription: string;
}

// What a drive session is connected with when the caller leaves a field out.
export interface AgentFormDriveSessionDefaults {
  projectDir: string;
  harness: string;
}

// A form the open tool returned at once with outcome `open`: the tool input it
// was sent with, and the re-send `answers` has in flight, null when none.
interface DriveOpenForm {
  state: 'open';
  form: unknown;
  resending: Promise<AgentFormToolResult> | null;
}

// A session the drive actions connected, whether it has since ended, and
// where its latest form stands: its open call still running, returned at once
// still open, resolved with its answers, or failed.
interface DriveFormSession {
  connected: AgentFormDriveSession;
  ended: boolean;
  latest:
    | { state: 'pending' }
    | DriveOpenForm
    | { state: 'resolved'; result: AgentFormToolResult }
    | { state: 'failed'; error: unknown };
}

// The open tool returned at once, its form still open: a session the app can
// wake gets its answers later.
function isOpenOutcome(result: AgentFormToolResult): boolean {
  return (
    result.isError !== true && result.structuredContent?.outcome === 'open'
  );
}

// The open tool handed back an earlier form's answers and opened nothing:
// every form type's hand-back carries `earlier_heading`.
function isHandedBack(result: AgentFormToolResult): boolean {
  return (
    result.isError !== true &&
    result.structuredContent?.earlier_heading !== undefined
  );
}

// Calls the form type's open tool in the session as an agent would, with no
// tool use id and a signal nothing aborts.
export function openFixtureForm(
  session: AgentFormToolSession,
  openTool: string,
  args: unknown,
): Promise<AgentFormToolResult> {
  return session.call(openTool, args, {
    toolUseId: null,
    signal: new AbortController().signal,
  });
}

// Sends `form` as an agent obeying the open tool would: a result handing back
// an earlier form's answers opened nothing, so the form is sent again until a
// result is its own. Each hand-back returns one earlier form, so this ends.
// `onOwn` hears that result, or `onError` the failure, in the tick its call
// settles.
function sendOwnForm(
  session: AgentFormToolSession,
  openTool: string,
  form: unknown,
  onOwn: (result: AgentFormToolResult) => void,
  onError: (error: unknown) => void,
): void {
  const send = () => {
    openFixtureForm(session, openTool, form).then((result) => {
      if (isHandedBack(result)) {
        send();
      } else {
        onOwn(result);
      }
    }, onError);
  };
  send();
}

const SESSION_ARGS_TEXT =
  'sessionId?: string, projectDir?: string | null, harness?: string';

// Adds a form type's two drive actions: `words.openAction` opens a form
// without waiting for its answers, and `answers` reads the latest form's tool
// result. A form whose open call returned outcome `open` is sent again on each
// `answers`, which returns its answers once the user finished it and
// `{ pending: true }` before; a second `answers` while a re-send is in flight
// shares it, since a re-send after the first returned the finished form would
// open the form again. An open or re-send handed an earlier form's answers
// sends the form again, as the tool tells an agent to, and never reports
// those answers as its form's. The open action reuses the live session it
// connected before under `sessionId`; otherwise it connects that id, which
// joins an owned session
// holding it (one `sessions.open` opened, so a round and a primer share one
// row) or connects a session with no row, which the form's showing adds.
// A session's id is `drive-<pluginId>-<n>` unless the
// caller names one. `onSessionEnded` hears each session that ends, by its row
// id. The plugin's stop removes the actions and ends every session connected.
export function addAgentFormDriveActions(deps: {
  host: DriveHost;
  sessions: AgentFormDriveSessions;
  sessionDefaults: AgentFormDriveSessionDefaults;
  onSessionEnded: (listener: (rowId: string) => void) => void;
  words: AgentFormDriveWords;
}): void {
  const { host, sessions, sessionDefaults, words } = deps;
  const opened = new Map<string, DriveFormSession>();
  let defaultIds = 0;
  deps.onSessionEnded((rowId) => {
    for (const session of opened.values()) {
      if (session.connected.session.id === rowId) {
        session.ended = true;
      }
    }
  });
  const sessionFor = (spec: {
    sessionId: string;
    projectDir: string | null;
    harness: string;
  }): DriveFormSession => {
    const known = opened.get(spec.sessionId);
    if (known !== undefined && !known.ended) {
      return known;
    }
    const session: DriveFormSession = {
      connected: sessions.connect({ ...spec, rowId: null }),
      ended: false,
      latest: { state: 'pending' },
    };
    opened.set(spec.sessionId, session);
    return session;
  };
  host.add(words.openAction, {
    description: words.openDescription,
    args: `{ ${SESSION_ARGS_TEXT}, ${words.formArg}?: object }`,
    async run(rawArgs) {
      const args = argsObject(rawArgs);
      const sessionId =
        optionalString(args, 'sessionId') ??
        `drive-${words.pluginId}-${++defaultIds}`;
      const projectDir = nullableStringOr(
        args,
        'projectDir',
        sessionDefaults.projectDir,
      );
      const harness =
        optionalString(args, 'harness') ?? sessionDefaults.harness;
      const form =
        args[words.formArg] === undefined
          ? words.defaultForm
          : args[words.formArg];
      const session = sessionFor({ sessionId, projectDir, harness });
      const pending: DriveFormSession['latest'] = { state: 'pending' };
      session.latest = pending;
      // A form opened after this one stays the latest when this one settles.
      const settle = (latest: DriveFormSession['latest']) => {
        if (session.latest === pending) {
          session.latest = latest;
        }
      };
      sendOwnForm(
        session.connected,
        words.openTool,
        form,
        (result) =>
          settle(
            isOpenOutcome(result)
              ? { state: 'open', form, resending: null }
              : { state: 'resolved', result },
          ),
        (error) => settle({ state: 'failed', error }),
      );
      return { sessionId, rowId: session.connected.session.id };
    },
  });
  host.add('answers', {
    description: words.answersDescription,
    args: '{ sessionId: string }',
    async run(rawArgs) {
      const sessionId = requiredString(argsObject(rawArgs), 'sessionId');
      const session = opened.get(sessionId);
      if (session === undefined) {
        throw new Error(
          `no session ${sessionId} from ${words.pluginId}.${words.openAction}`,
        );
      }
      const { latest } = session;
      if (latest.state === 'failed') {
        throw latest.error;
      }
      if (latest.state === 'open') {
        latest.resending ??= new Promise<AgentFormToolResult>(
          (resolve, reject) =>
            sendOwnForm(
              session.connected,
              words.openTool,
              latest.form,
              resolve,
              reject,
            ),
        )
          .then((result) => {
            if (!isOpenOutcome(result) && session.latest === latest) {
              session.latest = { state: 'resolved', result };
            }
            return result;
          })
          .finally(() => {
            latest.resending = null;
          });
        const result = await latest.resending;
        return isOpenOutcome(result) ? { pending: true } : result;
      }
      return latest.state === 'resolved' ? latest.result : { pending: true };
    },
  });
}
