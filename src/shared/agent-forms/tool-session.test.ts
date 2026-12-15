import { describe, expect, it } from 'vitest';
import type {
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
}

function fakeSession(
  ask: (call: AskCall) => Promise<TestPayload> = async () => PAYLOAD,
) {
  const asks: AskCall[] = [];
  const roundIds: (string | null)[] = [];
  const session: AgentFormSession<TestPayload> = {
    open: (args, toolUseId, signal) => {
      const call = { args, toolUseId, signal };
      asks.push(call);
      return ask(call);
    },
    collect: async (roundId) => {
      roundIds.push(roundId);
      return PAYLOAD;
    },
    end: () => {},
  };
  return { session, asks, roundIds };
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

  // Breaks if a round id is lost or kept blank, or a type that takes no round
  // ids gets one.
  it.each<{
    case: string;
    takesRoundIds: boolean;
    args: unknown;
    roundIds: (string | null)[];
  }>([
    {
      case: 'a round id',
      takesRoundIds: true,
      args: { round_id: '1000-0000000a' },
      roundIds: ['1000-0000000a'],
    },
    {
      case: 'a blank round id, as none',
      takesRoundIds: true,
      args: { round_id: '  ' },
      roundIds: [null],
    },
    {
      case: 'no arguments, as none',
      takesRoundIds: true,
      args: undefined,
      roundIds: [null],
    },
    {
      case: 'a round id without takesRoundIds, as none',
      takesRoundIds: false,
      args: { round_id: '1000-0000000a' },
      roundIds: [null],
    },
  ])('collects with $case', async ({ takesRoundIds, args, roundIds }) => {
    const fake = fakeSession();

    await toolSessionOver(fake.session, takesRoundIds).call(
      'collect_last_form',
      args,
      context(),
    );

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
