import type { AgentFormType } from '../../../contracts/agent-forms';
import type { Disposable } from '../../../contracts/disposable';
import type { PluginLog } from '../../../contracts/log';
import { createAgentFormToolSession } from '../../../shared/agent-forms/tool-session';
import { errorText } from '../../../shared/error-text';
import type {
  AgentSession,
  ContributeToolsOptions,
  SessionsMainExports,
  ToolDefinition,
  ToolSession,
} from '../../sessions/contract';
import type { FormsSession } from '../contract';

// Forms' tools contributed to every agent session, over one forms session per
// agent session id, each contribution made with `options`. The first
// contribution is made at once, and a throw from it propagates. `refresh`
// contributes `tools()` again, keeping every forms session and its open
// round; a refresh whose `tools()` or contribution throws logs it and
// contributes the last good list once more. Outside a refresh, a newer tool
// session of an id starts its own forms session and replaces the entry, and
// the older one's end leaves it. `session` returns the live forms session of
// an agent session id, and `owner` the agent session it started with, each
// undefined once its tool session ended. `onEnd` runs its listener once, when
// the live tool session of the id ends, never during a refresh. `dispose`
// ends every forms session, and a `refresh` after it does nothing. Each call
// goes to the form type's tool session.
export function contributeFormsTools(deps: {
  sessions: Pick<SessionsMainExports, 'contributeTools'>;
  tools: () => ToolDefinition[];
  options: ContributeToolsOptions;
  startSession: (session: AgentSession) => FormsSession;
  type: Pick<
    AgentFormType<unknown, unknown, unknown>,
    'openTool' | 'collectTool' | 'argsErrorText'
  >;
  log: PluginLog;
}): {
  refresh(): void;
  session(sessionId: string): FormsSession | undefined;
  owner(sessionId: string): AgentSession | undefined;
  onEnd(sessionId: string, listener: () => void): Disposable;
} & Disposable {
  const liveSessions = new Map<string, LiveFormsSession>();
  const endListeners = new Map<string, Set<() => void>>();
  // True while a refresh swaps contributions: a tool session's end then
  // leaves its forms session open, and the new start takes it up.
  let keepsSessions = false;
  let isDisposed = false;

  const start = (session: AgentSession): ToolSession => {
    let live = keepsSessions ? liveSessions.get(session.id) : undefined;
    if (live === undefined) {
      live = { owner: session, forms: deps.startSession(session) };
      liveSessions.set(session.id, live);
    }
    const kept = live;
    const toolSession = createAgentFormToolSession(kept.forms, deps.type);
    return {
      call: (name, args, context) => toolSession.call(name, args, context),
      end: () => {
        if (keepsSessions) {
          return;
        }
        const isLive = liveSessions.get(session.id) === kept;
        if (isLive) {
          liveSessions.delete(session.id);
        }
        toolSession.end();
        if (isLive) {
          runEndListeners(endListeners, session.id);
        }
      },
    };
  };

  let goodTools = deps.tools();
  let contribution: Disposable | null = deps.sessions.contributeTools(
    goodTools,
    start,
    deps.options,
  );

  const contributeLastGood = () => {
    try {
      contribution = deps.sessions.contributeTools(
        goodTools,
        start,
        deps.options,
      );
    } catch (error) {
      deps.log(`forms tools: ${errorText(error)}; forms has no tools`);
    }
  };

  return {
    session: (sessionId) => liveSessions.get(sessionId)?.forms,
    owner: (sessionId) => liveSessions.get(sessionId)?.owner,
    onEnd(sessionId, listener) {
      const listeners = endListeners.get(sessionId) ?? new Set<() => void>();
      endListeners.set(sessionId, listeners);
      // Its own function, so one listener subscribed twice runs twice.
      const subscribed = () => listener();
      listeners.add(subscribed);
      return {
        dispose: () => {
          listeners.delete(subscribed);
          const isEmptied =
            listeners.size === 0 && endListeners.get(sessionId) === listeners;
          if (isEmptied) {
            endListeners.delete(sessionId);
          }
        },
      };
    },
    refresh() {
      if (isDisposed) {
        return;
      }
      keepsSessions = true;
      try {
        contribution?.dispose();
        contribution = null;
        let tools: ToolDefinition[] | null = null;
        try {
          tools = deps.tools();
          contribution = deps.sessions.contributeTools(
            tools,
            start,
            deps.options,
          );
          goodTools = tools;
        } catch (error) {
          const names =
            tools === null
              ? ''
              : ` (tools ${tools.map((tool) => tool.name).join(', ')})`;
          deps.log(`forms tools: ${errorText(error)}${names}`);
          contributeLastGood();
        }
      } finally {
        keepsSessions = false;
      }
    },
    dispose() {
      if (isDisposed) {
        return;
      }
      isDisposed = true;
      contribution?.dispose();
      contribution = null;
      liveSessions.clear();
      endListeners.clear();
    },
  };
}

// The forms session of an agent session id and the agent session it started
// with.
interface LiveFormsSession {
  owner: AgentSession;
  forms: FormsSession;
}

// Runs and drops each end listener of `sessionId`.
function runEndListeners(
  endListeners: Map<string, Set<() => void>>,
  sessionId: string,
): void {
  const listeners = endListeners.get(sessionId);
  endListeners.delete(sessionId);
  for (const listener of listeners ?? []) {
    listener();
  }
}
