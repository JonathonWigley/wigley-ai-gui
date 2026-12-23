import { describe, expect, it } from 'vitest';
import { type AgentEvent, MAIN_AGENT_ID } from '../../../contracts/agent';
import { createMemoryFiles } from '../../../shared/memory-files';
import {
  createStartWatch,
  loadStartTokens,
  START_TOKENS_FILE,
  type StartWatch,
} from './start-tokens';

const ROW = 'row-1';
const OLD_HOST = 'host-1';
const NEW_HOST = 'host-2';
const SAVED = { hostSessionId: OLD_HOST, tokens: 24_000 };

function setUp() {
  const data = createMemoryFiles();
  const logged: string[] = [];
  return {
    data,
    logged,
    load: () => loadStartTokens(data, (line) => logged.push(line)),
  };
}

function tick(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

function usageOf(contextTokens: number, agentId = MAIN_AGENT_ID): AgentEvent {
  return {
    type: 'usage',
    agentId,
    at: 4000,
    contextTokens,
    contextWindow: null,
    autocompact: { configured: null, reported: null },
    cacheExpiresAt: null,
    spendUsd: null,
  };
}

describe('loadStartTokens', () => {
  it.each([
    {
      file: 'a saved value',
      text: JSON.stringify({ [ROW]: SAVED }),
      host: OLD_HOST,
      expected: 24_000,
      logged: [],
    },
    {
      file: 'another conversation',
      text: JSON.stringify({ [ROW]: SAVED }),
      host: NEW_HOST,
      expected: null,
      logged: [],
    },
    {
      file: 'missing',
      text: null,
      host: OLD_HOST,
      expected: null,
      logged: [],
    },
    {
      file: 'one bad item',
      text: JSON.stringify({
        'row-bad': { ...SAVED, tokens: 'many' },
        [ROW]: SAVED,
      }),
      host: OLD_HOST,
      expected: 24_000,
      logged: [expect.stringContaining('row-bad')],
    },
    {
      file: 'not JSON',
      text: '{oops',
      host: OLD_HOST,
      expected: null,
      logged: [expect.stringContaining(START_TOKENS_FILE)],
    },
  ])('load_File_Reads: $file', async (row) => {
    const test = setUp();
    if (row.text !== null) {
      await test.data.write(START_TOKENS_FILE, row.text);
    }

    const starts = await test.load();

    expect(starts.of(ROW, row.host)).toBe(row.expected);
    expect(starts.of('row-bad', OLD_HOST)).toBeNull();
    expect(test.logged).toEqual(row.logged);
  });

  it('save_ThenLoad_ReadsBack', async () => {
    const test = setUp();
    const starts = await test.load();
    starts.save(ROW, OLD_HOST, 24_000);
    starts.save('row-2', OLD_HOST, 30_000);
    starts.drop('row-2');
    await tick();

    const loaded = await test.load();

    expect(loaded.of(ROW, OLD_HOST)).toBe(24_000);
    expect(loaded.of('row-2', OLD_HOST)).toBeNull();
  });

  it('save_AfterUnreadableLoad_LeavesTheFile', async () => {
    const test = setUp();
    await test.data.write(START_TOKENS_FILE, '{oops');
    const starts = await test.load();

    starts.save(ROW, OLD_HOST, 24_000);
    await tick();

    expect(starts.of(ROW, OLD_HOST)).toBe(24_000);
    await expect(test.data.read(START_TOKENS_FILE)).resolves.toBe('{oops');
  });
});

describe('createStartWatch', () => {
  it.each<{
    given: string;
    act: (watch: StartWatch) => void;
    host: string;
    expected: number | null;
  }>([
    {
      given: 'a second reset after the new conversation was heard',
      act: (watch) => {
        watch.agentEvent(ROW, OLD_HOST, usageOf(180_000));
        watch.conversationReset(ROW);
        watch.agentEvent(ROW, NEW_HOST, { type: 'sessionStarted', at: 4000 });
        watch.conversationReset(ROW);
        watch.agentEvent(ROW, NEW_HOST, usageOf(20_000));
      },
      host: NEW_HOST,
      expected: 20_000,
    },
    {
      given: 'a late old usage after a second reset',
      act: (watch) => {
        watch.agentEvent(ROW, OLD_HOST, usageOf(180_000));
        watch.conversationReset(ROW);
        watch.conversationReset(ROW);
        watch.agentEvent(ROW, OLD_HOST, usageOf(181_000));
      },
      host: OLD_HOST,
      expected: null,
    },
    {
      given: 'a subagent usage before the main one',
      act: (watch) => {
        watch.conversationStarted(ROW, NEW_HOST);
        watch.agentEvent(ROW, NEW_HOST, usageOf(9_000, 'agent-1'));
        watch.agentEvent(ROW, NEW_HOST, usageOf(20_000));
        watch.agentEvent(ROW, NEW_HOST, usageOf(60_000));
      },
      host: NEW_HOST,
      expected: 20_000,
    },
    {
      given: 'a closed row',
      act: (watch) => {
        watch.conversationStarted(ROW, NEW_HOST);
        watch.agentEvent(ROW, NEW_HOST, usageOf(20_000));
        watch.closed(ROW);
      },
      host: NEW_HOST,
      expected: null,
    },
  ])('watch_FirstUsage_Kept: $given', async ({ act, host, expected }) => {
    const starts = await setUp().load();

    act(createStartWatch(Promise.resolve(starts)));
    await tick();

    expect(starts.of(ROW, host)).toBe(expected);
  });
});
