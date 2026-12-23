import { describe, expect, it } from 'vitest';
import {
  contextUsageOf,
  EMPTY_SESSION_USAGE,
  foldContextUsage,
  foldReply,
  foldTurn,
  type ReplyUsage,
  replyUsageOf,
  type SessionUsageState,
  usageEvent,
  withSavedReplies,
} from './session-usage';

// REPLY_LINE's `message.usage`, docs/features/agent-chat/claude-stream.md § Usage.
const REPLY_USAGE = {
  input_tokens: 3,
  cache_creation_input_tokens: 2000,
  cache_read_input_tokens: 40000,
  output_tokens: 120,
  cache_creation: {
    ephemeral_1h_input_tokens: 2000,
    ephemeral_5m_input_tokens: 0,
  },
};

const reply = (cacheTtlMs: number | null, readsCache: boolean): ReplyUsage => ({
  contextTokens: 5000,
  cacheTtlMs,
  readsCache,
});

describe('session usage', () => {
  it.each([
    {
      name: 'MeasuredReply',
      usage: REPLY_USAGE,
      expected: {
        contextTokens: 42123,
        cacheTtlMs: 3_600_000,
        readsCache: true,
      },
    },
    {
      name: 'BothBuckets',
      usage: {
        ...REPLY_USAGE,
        cache_creation: {
          ephemeral_1h_input_tokens: 500,
          ephemeral_5m_input_tokens: 500,
        },
      },
      expected: { contextTokens: 42123, cacheTtlMs: 300_000, readsCache: true },
    },
    {
      name: 'Only5m',
      usage: {
        ...REPLY_USAGE,
        cache_creation: {
          ephemeral_1h_input_tokens: 0,
          ephemeral_5m_input_tokens: 700,
        },
      },
      expected: { contextTokens: 42123, cacheTtlMs: 300_000, readsCache: true },
    },
    {
      name: 'NoCache',
      usage: {
        input_tokens: 7,
        cache_creation_input_tokens: 11,
        output_tokens: 13,
      },
      expected: { contextTokens: 31, cacheTtlMs: null, readsCache: false },
    },
  ])('replyUsageOf_$name', ({ usage, expected }) => {
    expect(replyUsageOf(usage)).toEqual(expected);
  });

  it.each([
    {
      name: 'WritesOneHour',
      replies: [{ usage: reply(3_600_000, false), at: 2000 }],
      expiresAt: 3_602_000,
    },
    {
      name: 'ThenReadOnlyRestarts',
      replies: [
        { usage: reply(3_600_000, false), at: 2000 },
        { usage: reply(null, true), at: 9000 },
      ],
      expiresAt: 3_609_000,
    },
    {
      name: 'ThenNoCacheUseKeeps',
      replies: [
        { usage: reply(3_600_000, false), at: 2000 },
        { usage: reply(null, true), at: 9000 },
        { usage: reply(null, false), at: 12000 },
      ],
      expiresAt: 3_609_000,
    },
    {
      name: 'FirstReplyReadOnly',
      replies: [{ usage: reply(null, true), at: 2000 }],
      expiresAt: null,
    },
  ])('foldReply_CacheExpiry_$name', ({ replies, expiresAt }) => {
    const state = replies.reduce(
      (folded, { usage, at }) => foldReply(folded, usage, at),
      EMPTY_SESSION_USAGE,
    );

    expect(state.cacheExpiresAt).toBe(expiresAt);
  });

  it.each([
    {
      name: 'NullWindowKeepsWindow',
      turns: [
        { contextWindow: 1_000_000, spendUsd: null },
        { contextWindow: null, spendUsd: null },
      ],
      expected: { contextWindow: 1_000_000, spendUsd: null },
    },
    {
      name: 'LowerSpendKeepsTotal',
      turns: [
        { contextWindow: null, spendUsd: 0.5 },
        { contextWindow: null, spendUsd: 0 },
      ],
      expected: { contextWindow: null, spendUsd: 0.5 },
    },
    {
      name: 'HigherSpendReplaces',
      turns: [
        { contextWindow: null, spendUsd: 0.5 },
        { contextWindow: 200_000, spendUsd: 0.75 },
      ],
      expected: { contextWindow: 200_000, spendUsd: 0.75 },
    },
  ])('foldTurn_$name', ({ turns, expected }) => {
    const state = turns.reduce(foldTurn, EMPTY_SESSION_USAGE);

    expect({
      contextWindow: state.contextWindow,
      spendUsd: state.spendUsd,
    }).toEqual(expected);
  });

  // A state with one reply folded, then the model's context window and the
  // configured compact window set.
  function repliedState(
    configured: number | null,
    contextWindow: number | null,
  ): SessionUsageState {
    const replied = foldReply(EMPTY_SESSION_USAGE, reply(null, false), 1000);
    const turned = foldTurn(replied, { contextWindow, spendUsd: 0.25 });
    return { ...turned, configuredWindow: configured };
  }

  it.each([
    {
      name: 'WindowUnderContext',
      window: 300_000,
      context: 1_000_000,
      configured: 300_000,
    },
    {
      name: 'WindowOverContext_CappedAtContext',
      window: 300_000,
      context: 200_000,
      configured: 200_000,
    },
    {
      name: 'NoContextWindow_KeepsWindow',
      window: 300_000,
      context: null,
      configured: 300_000,
    },
    { name: 'NoWindow', window: null, context: 1_000_000, configured: null },
  ])('usageEvent_Configured_$name', ({ window, context, configured }) => {
    const event = usageEvent(repliedState(window, context), 4000);

    expect(event?.autocompact.configured).toBe(configured);
  });

  // `reply` holding `contextTokens` tokens.
  const sized = (
    contextTokens: number,
    cacheTtlMs: number | null,
    readsCache: boolean,
  ): ReplyUsage => ({ ...reply(cacheTtlMs, readsCache), contextTokens });

  it.each([
    {
      name: 'UnknownWithReplies_FoldsEach',
      start: EMPTY_SESSION_USAGE,
      replies: [
        { reply: sized(1000, 300_000, false), at: 2000 },
        { reply: sized(3000, null, false), at: 5000 },
      ],
      expected: {
        isContextKnown: true,
        contextTokens: 3000,
        cacheExpiresAt: 302_000,
      },
    },
    {
      name: 'UnknownWithNone_KnownAtZero',
      start: EMPTY_SESSION_USAGE,
      replies: [],
      expected: {
        isContextKnown: true,
        contextTokens: 0,
        cacheExpiresAt: null,
      },
    },
    {
      name: 'Known_Kept',
      start: foldReply(EMPTY_SESSION_USAGE, sized(8000, null, false), 1000),
      replies: [{ reply: sized(1000, 300_000, false), at: 2000 }],
      expected: {
        isContextKnown: true,
        contextTokens: 8000,
        cacheExpiresAt: null,
      },
    },
    {
      name: 'WriteThenReadOnly_KeepsTheWrittenLifetime',
      start: EMPTY_SESSION_USAGE,
      replies: [
        { reply: sized(1000, 3_600_000, false), at: 2000 },
        { reply: sized(4000, null, true), at: 9000 },
      ],
      expected: {
        isContextKnown: true,
        contextTokens: 4000,
        cacheExpiresAt: 3_609_000,
      },
    },
  ])('withSavedReplies_$name', ({ start, replies, expected }) => {
    const state = withSavedReplies(start, replies);

    expect({
      isContextKnown: state.isContextKnown,
      contextTokens: state.contextTokens,
      cacheExpiresAt: state.cacheExpiresAt,
    }).toEqual(expected);
  });

  it.each([
    { name: 'OneHour', cacheTtlMs: 3_600_000, seconds: 3600 },
    { name: 'FiveMinutes', cacheTtlMs: 300_000, seconds: 300 },
    { name: 'Unknown', cacheTtlMs: null, seconds: null },
  ])('usageEvent_CacheLifetime_$name', ({ cacheTtlMs, seconds }) => {
    const state = foldReply(EMPTY_SESSION_USAGE, reply(cacheTtlMs, true), 2000);

    expect(usageEvent(state, 4000)?.cacheLifetimeSeconds).toBe(seconds);
  });

  it('usageEvent_ContextNotKnown_Null', () => {
    const state = {
      ...foldTurn(EMPTY_SESSION_USAGE, {
        contextWindow: 1_000_000,
        spendUsd: 1,
      }),
      configuredWindow: 300_000,
    };

    expect(usageEvent(state, 4000)).toBeNull();
  });

  it('usageEvent_FullState_WholeEvent', () => {
    const replied = foldReply(
      EMPTY_SESSION_USAGE,
      { contextTokens: 42123, cacheTtlMs: 3_600_000, readsCache: true },
      2000,
    );
    const turned = foldTurn(replied, { contextWindow: 200_000, spendUsd: 0.4 });
    const state = foldContextUsage(turned, {
      contextWindow: null,
      configuredWindow: 90_000,
      reported: 193_000,
      totalTokens: null,
    });

    expect(usageEvent(state, 7000)).toEqual({
      type: 'usage',
      agentId: 'main',
      at: 7000,
      contextTokens: 42123,
      contextWindow: 200_000,
      autocompact: { configured: 90_000, reported: 193_000 },
      cacheExpiresAt: 3_602_000,
      cacheLifetimeSeconds: 3600,
      spendUsd: 0.4,
    });
  });

  it.each([
    {
      name: 'MeasuredReply',
      response: {
        autoCompactThreshold: 967000,
        maxTokens: 1000000,
        rawMaxTokens: 1000000,
        totalTokens: 37102,
      },
      expected: {
        contextWindow: 1000000,
        configuredWindow: null,
        reported: 967000,
        totalTokens: 37102,
      },
    },
    {
      // Measured 2026-12-19 on 2.1.327 with a 300k window setting.
      name: 'WindowSetting_MaxTokensIsTheWindow',
      response: {
        autocompactSource: 'settings',
        autoCompactThreshold: 267000,
        maxTokens: 300000,
        rawMaxTokens: 300000,
        totalTokens: 47190,
      },
      expected: {
        contextWindow: null,
        configuredWindow: 300000,
        reported: 267000,
        totalTokens: 47190,
      },
    },
    {
      // Measured 2026-12-19 on 2.1.327 with CLAUDE_CODE_AUTO_COMPACT_WINDOW=250000.
      name: 'WindowEnvVar_MaxTokensIsTheWindow',
      response: {
        autocompactSource: 'env',
        autoCompactThreshold: 217000,
        maxTokens: 250000,
        rawMaxTokens: 250000,
        totalTokens: 47190,
      },
      expected: {
        contextWindow: null,
        configuredWindow: 250000,
        reported: 217000,
        totalTokens: 47190,
      },
    },
    {
      name: 'Missing',
      response: {},
      expected: {
        contextWindow: null,
        configuredWindow: null,
        reported: null,
        totalTokens: null,
      },
    },
  ])('contextUsageOf_$name', ({ response, expected }) => {
    expect(contextUsageOf(response)).toEqual(expected);
  });

  it.each([
    {
      name: 'WindowReplaces',
      usage: {
        contextWindow: 200_000,
        configuredWindow: null,
        reported: 167_000,
        totalTokens: null,
      },
      expected: {
        contextWindow: 200_000,
        configuredWindow: null,
        reported: 167_000,
      },
    },
    {
      name: 'NullWindowKeepsWindow_SettingReplaces',
      usage: {
        contextWindow: null,
        configuredWindow: 300_000,
        reported: 267_000,
        totalTokens: null,
      },
      expected: {
        contextWindow: 1_000_000,
        configuredWindow: 300_000,
        reported: 267_000,
      },
    },
  ])('foldContextUsage_$name', ({ usage, expected }) => {
    const kept = foldContextUsage(EMPTY_SESSION_USAGE, {
      contextWindow: 1_000_000,
      configuredWindow: 200_000,
      reported: 967_000,
      totalTokens: null,
    });

    const state = foldContextUsage(kept, usage);

    expect({
      contextWindow: state.contextWindow,
      configuredWindow: state.configuredWindow,
      reported: state.reported,
    }).toEqual(expected);
  });
});
