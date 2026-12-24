import { vi } from 'vitest';
import type { UserMessage } from '../contracts/agent';
import type { PresenterRoute } from '../contracts/presenter-route';
import { fakeDependency } from '../shared/plugin-part-harness.test-support';
import { chatMainKey, type ChatSessionInfo } from './chat/contract';
import { formsMainKey } from './forms/contract';
import {
  type MailboxMainExports,
  mailboxMainKey,
  type SendRequest,
  type SendResult,
} from './mailbox/contract';
import {
  type AgentSession,
  type ConnectedSession,
  type ContributeToolsOptions,
  type SessionInfo,
  type PresenterChange,
  sessionsMainKey,
  type ToolDefinition,
  type ToolResult,
  type ToolSession,
} from './sessions/contract';

// What a fake chat's sends record and answer: `sent` gains each message `send`
// sends, `into` false, and each `sendIntoTurn` or `sendForReview` tries, `into`
// true, whether or not a turn takes it in; `sendIntoTurn` resolves `intoTurn`,
// false by default, as a declined send does; `sendForReview` settles as
// `reviewTurn` does, by default resolving turn 1; `profileOf` answers each
// session's profile, none by default; `byUser` gains whether each of those
// sends is marked the user's, in `sent` order; `restored` is what chat's
// `restored` returns, settled by default; `settled` answers chat's `settled`
// for each session, at once by default.
export interface FakeChatSends {
  sent?: { sessionId: string; text: string; into: boolean }[];
  restored?: Promise<void>;
  settled?: (sessionId: string) => Promise<void>;
  byUser?: boolean[];
  intoTurn?: boolean;
  reviewTurn?: (
    sessionId: string,
    message: UserMessage,
  ) => Promise<number | null>;
  profileOf?: (sessionId: string) => string | null;
}

// Chat with every session's profile unknown unless `sends` answers it;
// `isHeadless` answers whether a row is headless, none by default.
export function fakeChat(
  isHeadless: (sessionId: string) => boolean = () => false,
  sends: FakeChatSends = {},
) {
  const sent = sends.sent ?? [];
  const record = (sessionId: string, message: UserMessage, into: boolean) => {
    sent.push({ sessionId, text: message.text, into });
    sends.byUser?.push(message.byUser === true);
  };
  return fakeDependency(chatMainKey, () => ({
    profileOf: sends.profileOf ?? (() => null),
    isHeadless,
    restored: () => sends.restored ?? Promise.resolve(),
    settled: (sessionId: string) =>
      sends.settled?.(sessionId) ?? Promise.resolve(),
    send: (sessionId: string, message: UserMessage) => {
      record(sessionId, message, false);
      return Promise.resolve();
    },
    sendIntoTurn: (sessionId: string, message: UserMessage) => {
      record(sessionId, message, true);
      return Promise.resolve(sends.intoTurn ?? false);
    },
    sendForReview: (sessionId: string, message: UserMessage) => {
      record(sessionId, message, true);
      return sends.reviewTurn === undefined
        ? Promise.resolve(1)
        : sends.reviewTurn(sessionId, message);
    },
  }));
}

// A fake forms main part holding each `addOpenFormSource` registration until
// it or its consumer is disposed; `hasOpenForm` asks the sources it holds.
export function fakeForms() {
  const sources = new Set<{ hasOpenForm(sessionId: string): boolean }>();
  const hasOpenForm = (sessionId: string) =>
    [...sources].some((source) => source.hasOpenForm(sessionId));
  const dependency = fakeDependency(formsMainKey, (consumer) => ({
    hasOpenForm,
    addOpenFormSource: (sourceHasOpenForm: (sessionId: string) => boolean) => {
      const entry = { hasOpenForm: sourceHasOpenForm };
      sources.add(entry);
      return consumer.track({
        dispose: () => {
          sources.delete(entry);
        },
      });
    },
  }));
  return { dependency, hasOpenForm };
}

// What a fake mailbox's sends record and answer: `sent` gains each request
// `send` takes, and `send` settles as `answer` does, by default `ok` with ids
// 1, 2, … in send order and a `delivered` receipt at turn 1 for each of
// `request.to`.
export interface FakeMailboxSends {
  sent?: SendRequest[];
  answer?: (request: SendRequest) => Promise<SendResult>;
}

// Message `id` stored, with a `delivered` receipt at turn 1 for each of `to`.
function deliveredAtTurnOne(to: readonly string[], id: number): SendResult {
  return {
    ok: true,
    id,
    receipts: Promise.resolve(
      to.map((rowId) => ({
        messageId: id,
        rowId,
        state: 'delivered' as const,
        at: 0,
        turn: 1,
        copy: false,
        reason: null,
      })),
    ),
  };
}

// The mailbox with only `send` faked; every other export throws.
export function fakeMailbox(sends: FakeMailboxSends = {}) {
  const sent = sends.sent ?? [];
  const notFaked = () => {
    throw new Error('not faked');
  };
  return fakeDependency(mailboxMainKey, (): MailboxMainExports => ({
    send: (request) => {
      sent.push(request);
      return (
        sends.answer?.(request) ??
        Promise.resolve(deliveredAtTurnOne(request.to, sent.length))
      );
    },
    messagesOf: notFaked,
    hold: notFaked,
    release: notFaked,
    heldCount: notFaked,
    holdResults: notFaked,
    releaseMessage: notFaked,
    dropOwed: notFaked,
  }));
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
    userStopped: false,
    endedTurn: false,
    blocked: null,
    chatOnly: false,
    replaying: false,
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
  const dependency = fakeDependency(sessionsMainKey, (consumer) => ({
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
    presentersReady: () => Promise.resolve(),
    onPresenterChanged: () => consumer.track({ dispose() {} }),
    connect: (info: SessionInfo): ConnectedSession => ({
      session: { id: 'preview-row', info },
      call: () => Promise.reject(new Error('the preview calls no tool')),
      end,
    }),
  }));
  return { end, contributions, dependency };
}

// Sessions faked so a test starts a plugin's tool session for an app session,
// as a connecting session does: `connect(id, info)` runs the start of each
// contribution, `info` over the host's info `host-<id>` by default, and
// returns a tool session that routes each call by tool name
// to the latest contribution listing it, as sessions does; a call of a tool no
// contribution lists rejects. A contribution made after a connect starts in
// that session at once, as sessions starts it in every live session. `routes`
// holds each owner's presenter route, which a test may change; `changed()`
// tells every `onPresenterChanged` listener. Each row's agent title is
// `<id> title`.
export function toolSessionsFake(
  routes: Map<string, PresenterRoute> = new Map(),
) {
  type Start = (session: AgentSession) => ToolSession;
  const startsByTool = new Map<string, Start>();
  const connected: {
    session: AgentSession;
    started: Map<Start, ToolSession>;
  }[] = [];
  const listeners = new Set<(change: PresenterChange) => void>();
  let presentersHeld: Promise<unknown> = Promise.resolve();
  const dependency = fakeDependency(sessionsMainKey, (consumer) => ({
    contributeTools: (tools: ToolDefinition[], contributed: Start) => {
      for (const tool of tools) {
        startsByTool.set(tool.name, contributed);
      }
      for (const { session, started } of connected) {
        started.set(contributed, contributed(session));
      }
      return consumer.track({
        dispose() {
          for (const tool of tools) {
            if (startsByTool.get(tool.name) === contributed) {
              startsByTool.delete(tool.name);
            }
          }
          for (const { started } of connected) {
            started.get(contributed)?.end();
            started.delete(contributed);
          }
        },
      });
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
    presentersReady: async () => {
      await presentersHeld;
    },
    onPresenterChanged: (listener: (change: PresenterChange) => void) => {
      listeners.add(listener);
      return consumer.track({ dispose: () => listeners.delete(listener) });
    },
  }));
  return {
    dependency,
    routes,
    holdPresenters(until: Promise<unknown>) {
      presentersHeld = until;
    },
    changed(change: PresenterChange = { removed: false }) {
      // oxlint-disable-next-line unicorn/no-useless-spread -- a listener may unsubscribe while it runs; the copy keeps the Set iteration stable
      for (const listener of [...listeners]) {
        listener(change);
      }
    },
    connect(id: string, info: Partial<SessionInfo> = {}): ToolSession {
      if (startsByTool.size === 0) {
        throw new Error('the plugin contributed no tools');
      }
      const session: AgentSession = {
        id,
        info: {
          sessionId: `host-${id}`,
          projectDir: '/work',
          harness: 'claude',
          rowId: null,
          ...info,
        },
      };
      const started = new Map(
        [...new Set(startsByTool.values())].map(
          (start): [Start, ToolSession] => [start, start(session)],
        ),
      );
      const entry = { session, started };
      connected.push(entry);
      return {
        call: (name, args, context) => {
          const start = startsByTool.get(name);
          const toolSession =
            start === undefined ? undefined : started.get(start);
          if (toolSession === undefined) {
            return Promise.reject(new Error(`no contribution lists ${name}`));
          }
          return toolSession.call(name, args, context);
        },
        end: () => {
          connected.splice(connected.indexOf(entry), 1);
          for (const toolSession of started.values()) {
            toolSession.end();
          }
        },
      };
    },
  };
}
