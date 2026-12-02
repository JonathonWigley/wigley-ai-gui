import { vi } from 'vitest';
import type { UserMessage } from '../contracts/agent';
import type { PresenterRoute } from '../contracts/presenter-route';
import { fakeDependency } from '../shared/plugin-part-harness.test-support';
import {
  type ChatMainExports,
  chatMainKey,
  type ChatSessionInfo,
} from './chat/contract';
import {
  type AgentSession,
  type ConnectedSession,
  type ContributeToolsOptions,
  type SessionInfo,
  type SessionsMainExports,
  sessionsMainKey,
  type ToolDefinition,
  type ToolResult,
  type ToolSession,
} from './sessions/contract';

// What a fake chat's sends record and answer: `sent` gains each message `send`
// sends, `into` false, and each `sendIntoTurn` tries, `into` true, whether or
// not it joins the turn; `sendIntoTurn` resolves `intoTurn`, false by default,
// as a declined send does; `profileOf` answers each session's profile, none
// by default.
export interface FakeChatSends {
  sent?: { sessionId: string; text: string; into: boolean }[];
  intoTurn?: boolean;
  profileOf?: (sessionId: string) => string | null;
}

// Chat with every session's profile unknown unless `sends` answers it;
// `isHeadless` answers whether a row is headless, none by default.
export function fakeChat(
  isHeadless: (sessionId: string) => boolean = () => false,
  sends: FakeChatSends = {},
) {
  const sent = sends.sent ?? [];
  return fakeDependency(
    chatMainKey,
    () =>
      ({
        profileOf: sends.profileOf ?? (() => null),
        isHeadless,
        send: (sessionId: string, message: UserMessage) => {
          sent.push({ sessionId, text: message.text, into: false });
          return Promise.resolve();
        },
        sendIntoTurn: (sessionId: string, message: UserMessage) => {
          sent.push({ sessionId, text: message.text, into: true });
          return Promise.resolve(sends.intoTurn ?? false);
        },
      }) as unknown as ChatMainExports,
  );
}

// A chat row of `sessionId`, its process running or not.
export function chatRow(sessionId: string, running: boolean): ChatSessionInfo {
  return {
    sessionId,
    projectDir: '/work',
    harness: 'claude',
    profile: 'p',
    activity: 'idle',
    background: 0,
    activeTime: { totalMs: 0, since: null },
    running,
    pid: null,
    compaction: null,
    repo: 'work',
    branch: null,
    worktrees: [],
    headless: false,
  };
}

export const SUBMITTED: ToolResult = {
  content: [{ type: 'text', text: 'done' }],
};

// Sessions whose tool calls wait until the test answers them; each call's tool
// name and args are kept in `calls`.
export function fakeSessions() {
  const connectedInfo: SessionInfo[] = [];
  const answers: ((result: ToolResult) => void)[] = [];
  const calls: [string, unknown][] = [];
  return {
    connectedInfo,
    answers,
    calls,
    connect(info: SessionInfo): ConnectedSession {
      connectedInfo.push(info);
      const id = `row-${String(info.sessionId)}`;
      return {
        session: { id, info },
        call: (tool, args) =>
          new Promise<ToolResult>((resolve) => {
            calls.push([tool, args]);
            answers.push(resolve);
          }),
        end: () => undefined,
      };
    },
  };
}

// The sessions plugin's ended event, which the test emits by row id.
export function fakeEndedEvent() {
  const listeners: ((rowId: string) => void)[] = [];
  return {
    on: (listener: (rowId: string) => void) => listeners.push(listener),
    emit: (rowId: string) => {
      for (const listener of listeners) {
        listener(rowId);
      }
    },
  };
}

// Sessions faked so a test sees the `end` of the connection the preview holds;
// each `contributeTools` call's tools and options are kept in `contributions`.
export function previewSessions() {
  const end = vi.fn();
  const contributions: {
    tools: ToolDefinition[];
    options: ContributeToolsOptions | undefined;
  }[] = [];
  const dependency = fakeDependency(
    sessionsMainKey,
    (consumer) =>
      ({
        contributeTools: (
          tools: ToolDefinition[],
          _start: unknown,
          options?: ContributeToolsOptions,
        ) => {
          contributions.push({ tools, options });
          return consumer.track({ dispose() {} });
        },
        addCloseGuard: () => consumer.track({ dispose() {} }),
        activate() {},
        mark() {},
        label: () => null,
        release() {},
        presenterOf: () => null,
        onPresenterChanged: () => consumer.track({ dispose() {} }),
        connect: (info: SessionInfo): ConnectedSession => ({
          session: { id: 'preview-row', info },
          call: () => Promise.reject(new Error('the preview calls no tool')),
          end,
        }),
      }) as unknown as SessionsMainExports,
  );
  return { end, contributions, dependency };
}

// Sessions faked so a test starts a plugin's tool session for an app session,
// as a connecting session does: `connect(id)` runs the start the plugin
// contributed and returns its tool session. `routes` holds each owner's
// presenter route, which a test may change; `changed()` tells every
// `onPresenterChanged` listener. Each row's agent title is `<id> title`.
export function toolSessionsFake(
  routes: Map<string, PresenterRoute> = new Map(),
) {
  let start: ((session: AgentSession) => ToolSession) | null = null;
  const listeners = new Set<() => void>();
  const dependency = fakeDependency(
    sessionsMainKey,
    (consumer) =>
      ({
        contributeTools: (
          _tools: unknown,
          contributed: (session: AgentSession) => ToolSession,
        ) => {
          start = contributed;
          return consumer.track({ dispose() {} });
        },
        addCloseGuard: () => consumer.track({ dispose() {} }),
        mark() {},
        label: () => null,
        titles: (id: string) => ({
          user: null,
          agent: `${id} title`,
          firstMessage: null,
        }),
        release() {},
        presenterOf: (owner: string) => routes.get(owner) ?? null,
        onPresenterChanged: (listener: () => void) => {
          listeners.add(listener);
          return consumer.track({ dispose: () => listeners.delete(listener) });
        },
      }) as unknown as SessionsMainExports,
  );
  return {
    dependency,
    routes,
    changed() {
      for (const listener of [...listeners]) {
        listener();
      }
    },
    connect(id: string): ToolSession {
      if (start === null) {
        throw new Error('the plugin contributed no tools');
      }
      return start({
        id,
        info: {
          sessionId: `host-${id}`,
          projectDir: '/work',
          harness: 'claude',
          rowId: null,
        },
      });
    },
  };
}
