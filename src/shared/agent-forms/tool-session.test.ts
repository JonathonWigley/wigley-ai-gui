import { describe, expect, it } from 'vitest';
import type {
  AgentFormOpenOptions,
  AgentFormSession,
  AgentFormToolSession,
} from '../../contracts/agent-forms';
import {
  TEST_FORM_TYPE,
  type TestPayload,
  testFormError,
} from './test-form-type';
import { createAgentFormToolSession } from './tool-session';

const PAYLOAD: TestPayload = {
  outcome: 'submitted',
  heading: 'Pick a theme',
  note: 'dark',
};

const { takesRoundIds: _takesRoundIds, ...WITHOUT_ROUND_IDS } = TEST_FORM_TYPE;

function toolSessionOver(
  session: AgentFormSession<TestPayload>,
  takesRoundIds = true,
): AgentFormToolSession {
  return createAgentFormToolSession(
    session,
    takesRoundIds ? TEST_FORM_TYPE : WITHOUT_ROUND_IDS,
  );
}

interface AskCall {
  args: unknown;
  toolUseId: string | null;
  signal: AbortSignal;
  options?: AgentFormOpenOptions;
}

function fakeSession(
  ask: (call: AskCall) => Promise<TestPayload> = async () => PAYLOAD,
) {
  const asks: AskCall[] = [];
  const collects: boolean[] = [];
  const roundIds: (string | null)[] = [];
  const session: AgentFormSession<TestPayload> = {
    open: (args, toolUseId, signal, options) => {
      const call = { args, toolUseId, signal, options };
      asks.push(call);
      return ask(call);
    },
    collect: async (wait, roundId) => {
      collects.push(wait);
      roundIds.push(roundId);
      return PAYLOAD;
    },
    end: () => {},
  };
  return { session, asks, collects, roundIds };
}

function context(toolUseId: string | null = null): {
  toolUseId: string | null;
  signal: AbortSignal;
} {
  return { toolUseId, signal: new AbortController().signal };
}

describe('createAgentFormToolSession', () => {
  it('sends the open tool to the form session with its arguments, tool-use id and signal', async () => {
    const { session, asks } = fakeSession();
    const callContext = context('toolu_01');

    const result = await toolSessionOver(session).call(
      'open_form',
      { heading: 'Pick a theme' },
      callContext,
    );

    expect(asks).toEqual([
      {
        args: { heading: 'Pick a theme' },
        toolUseId: 'toolu_01',
        signal: callContext.signal,
        options: { wait: true },
      },
    ]);
    expect(asks[0].signal).toBe(callContext.signal);
    expect(result.content).toEqual([
      { type: 'text', text: JSON.stringify(PAYLOAD, null, 2) },
    ]);
    expect(result.structuredContent).toEqual(PAYLOAD);
  });

  it('passes empty arguments when the open tool has none', async () => {
    const { session, asks } = fakeSession();

    await toolSessionOver(session).call('open_form', undefined, context());

    expect(asks[0].args).toEqual({});
  });

  it('collects with wait true unless the call sends wait false', async () => {
    const { session, collects } = fakeSession();
    const toolSession = toolSessionOver(session);

    await toolSession.call('collect_last_form', {}, context());
    await toolSession.call('collect_last_form', { wait: false }, context());
    await toolSession.call('collect_last_form', undefined, context());

    expect(collects).toEqual([true, false, true]);
  });

  // Breaks if `wait` reaches the saved args, a round id is lost or kept
  // blank, or a type that takes no round ids gets a `wait` or a round id.
  it.each<{
    case: string;
    takesRoundIds: boolean;
    tool: string;
    args: unknown;
    asks: Pick<AskCall, 'args' | 'options'>[];
    roundIds: (string | null)[];
  }>([
    {
      case: 'open with wait false, taken out of the args',
      takesRoundIds: true,
      tool: 'open_form',
      args: { heading: 'h', wait: false },
      asks: [{ args: { heading: 'h' }, options: { wait: false } }],
      roundIds: [],
    },
    {
      case: 'open with no wait, waiting',
      takesRoundIds: true,
      tool: 'open_form',
      args: { heading: 'h' },
      asks: [{ args: { heading: 'h' }, options: { wait: true } }],
      roundIds: [],
    },
    {
      case: 'collect with a round id',
      takesRoundIds: true,
      tool: 'collect_last_form',
      args: { round_id: '1000-0000000a' },
      asks: [],
      roundIds: ['1000-0000000a'],
    },
    {
      case: 'collect with a blank round id, as none',
      takesRoundIds: true,
      tool: 'collect_last_form',
      args: { round_id: '  ' },
      asks: [],
      roundIds: [null],
    },
    {
      case: 'open without takesRoundIds, args untouched and no options',
      takesRoundIds: false,
      tool: 'open_form',
      args: { heading: 'h', wait: false },
      asks: [{ args: { heading: 'h', wait: false }, options: undefined }],
      roundIds: [],
    },
    {
      case: 'collect without takesRoundIds, no round id',
      takesRoundIds: false,
      tool: 'collect_last_form',
      args: { round_id: '1000-0000000a' },
      asks: [],
      roundIds: [null],
    },
  ])('passes $case', async ({ takesRoundIds, tool, args, asks, roundIds }) => {
    const fake = fakeSession();

    await toolSessionOver(fake.session, takesRoundIds).call(
      tool,
      args,
      context(),
    );

    expect(
      fake.asks.map((ask) => ({ args: ask.args, options: ask.options })),
    ).toEqual(asks);
    expect(fake.roundIds).toEqual(roundIds);
  });

  it("returns the args error as an error result carrying the type's text for it", async () => {
    const { session } = fakeSession(async () => {
      throw testFormError('questions must hold at most 20 items');
    });

    const result = await toolSessionOver(session).call(
      'open_form',
      {},
      context(),
    );

    expect(result).toEqual({
      content: [
        {
          type: 'text',
          text: 'Bad form: questions must hold at most 20 items',
        },
      ],
      isError: true,
    });
  });

  it('rejects with a plain Error the type has no text for', async () => {
    const error = new Error('boom');
    const { session } = fakeSession(async () => {
      throw error;
    });

    await expect(
      toolSessionOver(session).call('open_form', {}, context()),
    ).rejects.toBe(error);
  });

  it('lets any other error out', async () => {
    const error = new TypeError('body is not an object');
    const { session } = fakeSession(async () => {
      throw error;
    });

    await expect(
      toolSessionOver(session).call('open_form', {}, context()),
    ).rejects.toBe(error);
  });

  it('rejects a tool the session does not have', async () => {
    const { session } = fakeSession();

    await expect(
      toolSessionOver(session).call('ask', {}, context()),
    ).rejects.toThrow(/"ask"/);
  });
});
