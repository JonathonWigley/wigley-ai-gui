import { describe, expect, it } from 'vitest';
import type {
  AgentSession,
  HookHandler,
  HookReply,
  SessionInfo,
} from '../../contract';
import { createHookRoutes } from './hook-routes';

const SESSION: AgentSession = {
  id: 'row-1',
  info: {
    sessionId: 'host-1',
    projectDir: '/work/alpha',
    harness: 'claude',
    rowId: null,
  },
};

function hookInfo(sessionId: string | null, rowId: string | null): SessionInfo {
  return { sessionId, projectDir: '/work/alpha', harness: 'claude', rowId };
}

// Finds SESSION by its app id as a row id or by its host id.
function sessionOf(info: SessionInfo): AgentSession | null {
  const isNamed =
    info.rowId === SESSION.id || info.sessionId === SESSION.info.sessionId;
  return isNamed ? SESSION : null;
}

describe('createHookRoutes', () => {
  it.each<{
    case: string;
    name: string;
    info: SessionInfo;
    fails: boolean;
    mode: string;
    isPassed: boolean;
    expected: HookReply;
    received: [AgentSession, unknown][];
    logged: string[];
  }>([
    {
      case: 'handler found and resolves',
      name: 'board.pre',
      info: hookInfo('host-1', null),
      fails: false,
      mode: 'edit',
      isPassed: false,
      expected: { ok: true, reply: { verdict: 'allow' } },
      received: [[SESSION, { tool: 'edit', mode: 'edit' }]],
      logged: [],
    },
    {
      case: 'found by row id with a null host id',
      name: 'board.pre',
      info: hookInfo(null, 'row-1'),
      fails: false,
      mode: 'edit',
      isPassed: false,
      expected: { ok: true, reply: { verdict: 'allow' } },
      received: [[SESSION, { tool: 'edit', mode: 'edit' }]],
      logged: [],
    },
    {
      case: 'unknown name',
      name: 'board.post',
      info: hookInfo('host-1', null),
      fails: false,
      mode: 'edit',
      isPassed: false,
      expected: { ok: false, error: 'no hook handler named board.post' },
      received: [],
      logged: [],
    },
    {
      case: 'null host id and no row id',
      name: 'board.pre',
      info: hookInfo(null, null),
      fails: false,
      mode: 'edit',
      isPassed: false,
      expected: { ok: false, error: 'no live session holds host id none' },
      received: [],
      logged: [],
    },
    {
      case: 'unknown host id',
      name: 'board.pre',
      info: hookInfo('host-9', null),
      fails: false,
      mode: 'edit',
      isPassed: false,
      expected: { ok: false, error: 'no live session holds host id host-9' },
      received: [],
      logged: [],
    },
    {
      case: 'handler rejects',
      name: 'board.pre',
      info: hookInfo('host-1', null),
      fails: true,
      mode: 'edit',
      isPassed: false,
      expected: { ok: false, error: 'board feed unavailable' },
      received: [[SESSION, { tool: 'edit', mode: 'edit' }]],
      logged: ['hook board.pre failed: board feed unavailable'],
    },
    {
      case: 'a passed row asks with mode stop',
      name: 'board.pre',
      info: hookInfo('host-1', null),
      fails: false,
      mode: 'stop',
      isPassed: true,
      expected: { ok: true, reply: {} },
      received: [],
      logged: [],
    },
    {
      case: 'a passed row asks with mode edit',
      name: 'board.pre',
      info: hookInfo('host-1', null),
      fails: false,
      mode: 'edit',
      isPassed: true,
      expected: { ok: true, reply: { verdict: 'allow' } },
      received: [[SESSION, { tool: 'edit', mode: 'edit' }]],
      logged: [],
    },
    {
      case: 'a row not passed asks with mode stop',
      name: 'board.pre',
      info: hookInfo('host-1', null),
      fails: false,
      mode: 'stop',
      isPassed: false,
      expected: { ok: true, reply: { verdict: 'allow' } },
      received: [[SESSION, { tool: 'edit', mode: 'stop' }]],
      logged: [],
    },
    {
      case: 'an unknown session asks with mode stop while passed',
      name: 'board.pre',
      info: hookInfo('host-8', null),
      fails: false,
      mode: 'stop',
      isPassed: true,
      expected: { ok: false, error: 'no live session holds host id host-8' },
      received: [],
      logged: [],
    },
  ])('answer_Outcomes: $case', async (row) => {
    const { name, info, fails, mode, isPassed, ...outcome } = row;
    const received: [AgentSession, unknown][] = [];
    const logged: string[] = [];
    const handler: HookHandler = async (session, request) => {
      received.push([session, request]);
      if (fails) {
        throw new Error('board feed unavailable');
      }
      return { verdict: 'allow' };
    };
    const routes = createHookRoutes(
      sessionOf,
      (message) => logged.push(message),
      (rowId) => isPassed && rowId === SESSION.id,
    );
    routes.add('board.pre', handler);

    const reply = await routes.answer(name, info, { tool: 'edit', mode });

    expect(reply).toEqual(outcome.expected);
    expect(received).toEqual(outcome.received);
    expect(logged).toEqual(outcome.logged);
  });

  it('add_NameHeld_Throws', async () => {
    const routes = createHookRoutes(
      sessionOf,
      () => {},
      () => false,
    );
    const first = routes.add('board.pre', async () => ({ from: 'first' }));

    expect(() =>
      routes.add('board.pre', async () => ({ from: 'second' })),
    ).toThrow('hook handler board.pre is already registered');
    first.dispose();
    routes.add('board.pre', async () => ({ from: 'second' }));
    first.dispose();

    expect(
      await routes.answer('board.pre', hookInfo('host-1', null), {}),
    ).toEqual({ ok: true, reply: { from: 'second' } });
  });
});
