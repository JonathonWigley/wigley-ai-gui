import { describe, expect, it } from 'vitest';
import { createStreamDecoder } from './stream-decoder';

const RESETS_AT_S = 1_796_900_000;
const RESETS_AT = RESETS_AT_S * 1000;
const LIMIT_TEXT = "You've hit your session limit · resets 4am";
const SPEND_TEXT =
  "Prompt is too long · automatic compaction failed: You've hit your individual spend limit";

const apiError = (fields: object, parent: string | null = null) => ({
  type: 'assistant',
  message: { id: 'm1', role: 'assistant', model: '<synthetic>', content: [] },
  parent_tool_use_id: parent,
  is_api_error_message: true,
  ...fields,
});

const errorResult = (result: string, fields: object = {}) => ({
  type: 'result',
  subtype: 'success',
  is_error: true,
  result,
  ...fields,
});

const rateLimit = (info: object) => ({
  type: 'rate_limit_event',
  rate_limit_info: { resetsAt: RESETS_AT_S, ...info },
});

const LIMIT_ERROR = apiError({
  error: 'rate_limit',
  api_error: 'usage_limit_reached',
  api_error_params: {
    rate_limit_info: { status: 'rejected', resetsAt: RESETS_AT_S },
  },
});

// The blocks the turns of `lines` end with.
function blocksOf(lines: readonly object[]) {
  const decoder = createStreamDecoder();
  return lines
    .flatMap((line) => decoder.decode(JSON.stringify(line)).agentEvents)
    .flatMap((event) => (event.type === 'turnBlocked' ? [event.block] : []));
}

describe('turnBlocked', () => {
  // Breaks if a refusal only the user or a reset clears reads as retryable, or
  // the other way round: the mailbox resends to a row that can take nothing.
  it.each([
    {
      case: 'a plan limit, its reset on the error',
      lines: [LIMIT_ERROR, errorResult(LIMIT_TEXT)],
      blocks: [{ reason: 'limit', message: LIMIT_TEXT, resetsAt: RESETS_AT }],
    },
    {
      case: 'a spend limit met by an automatic compaction, its reset on an earlier event',
      lines: [
        rateLimit({ status: 'rejected' }),
        apiError({ error: 'invalid_request' }),
        errorResult(SPEND_TEXT),
      ],
      blocks: [{ reason: 'limit', message: SPEND_TEXT, resetsAt: RESETS_AT }],
    },
    {
      case: 'a limit naming no reset',
      lines: [
        apiError({ error: 'rate_limit', api_error: 'usage_limit_reached' }),
        errorResult(LIMIT_TEXT),
      ],
      blocks: [{ reason: 'limit', message: LIMIT_TEXT, resetsAt: null }],
    },
    {
      case: 'a limit after its window was let through on overage',
      lines: [
        rateLimit({ status: 'rejected' }),
        rateLimit({ status: 'rejected', isUsingOverage: true }),
        apiError({ error: 'billing_error' }),
        errorResult('Credit balance is too low'),
      ],
      blocks: [
        {
          reason: 'limit',
          message: 'Credit balance is too low',
          resetsAt: null,
        },
      ],
    },
    {
      case: 'a prompt too long',
      lines: [
        rateLimit({ status: 'rejected' }),
        apiError({ error: 'invalid_request' }),
        errorResult('Prompt is too long'),
      ],
      blocks: [
        {
          reason: 'contextFull',
          message: 'Prompt is too long',
          resetsAt: null,
        },
      ],
    },
    {
      case: 'a prompt too long, named by the result alone',
      lines: [errorResult('Stopped', { terminal_reason: 'blocking_limit' })],
      blocks: [{ reason: 'contextFull', message: 'Stopped', resetsAt: null }],
    },
    {
      case: 'another limit met by an automatic compaction',
      lines: [
        apiError({ error: 'invalid_request' }),
        errorResult(
          "Prompt is too long · automatic compaction failed: You're out of usage credits",
          { terminal_reason: 'prompt_too_long' },
        ),
      ],
      blocks: [
        {
          reason: 'limit',
          message:
            "Prompt is too long · automatic compaction failed: You're out of usage credits",
          resetsAt: null,
        },
      ],
    },
    {
      case: 'a server error met by an automatic compaction',
      lines: [
        apiError({ error: 'invalid_request' }),
        errorResult(
          'Prompt is too long · automatic compaction failed: API Error: 529 Overloaded',
          { terminal_reason: 'prompt_too_long' },
        ),
      ],
      blocks: [],
    },
    {
      case: 'an expired sign-in met by an automatic compaction',
      lines: [
        apiError({ error: 'invalid_request' }),
        errorResult(
          'Prompt is too long · automatic compaction failed: Failed to authenticate. API Error: 401 expired',
          { terminal_reason: 'prompt_too_long' },
        ),
      ],
      blocks: [
        {
          reason: 'signIn',
          message:
            'Prompt is too long · automatic compaction failed: Failed to authenticate. API Error: 401 expired',
          resetsAt: null,
        },
      ],
    },
    {
      case: 'an empty credit balance met by an automatic compaction',
      lines: [
        apiError({ error: 'invalid_request' }),
        errorResult(
          'Prompt is too long · automatic compaction failed: Credit balance is too low',
        ),
      ],
      blocks: [
        {
          reason: 'limit',
          message:
            'Prompt is too long · automatic compaction failed: Credit balance is too low',
          resetsAt: null,
        },
      ],
    },
    {
      case: 'a sign-in another process refreshes during an automatic compaction',
      lines: [
        apiError({ error: 'invalid_request' }),
        errorResult(
          'Prompt is too long · automatic compaction failed: Failed to refresh OAuth token: another Claude Code process is refreshing it',
        ),
      ],
      blocks: [],
    },
    {
      case: 'a compaction the API rejects',
      lines: [
        apiError({ error: 'invalid_request' }),
        errorResult(
          'Prompt is too long · automatic compaction failed: API Error: 400 too long',
        ),
      ],
      blocks: [
        {
          reason: 'contextFull',
          message:
            'Prompt is too long · automatic compaction failed: API Error: 400 too long',
          resetsAt: null,
        },
      ],
    },
    {
      case: 'a signed out account',
      lines: [
        apiError({ error: 'authentication_failed' }),
        errorResult('Please run /login'),
      ],
      blocks: [
        { reason: 'signIn', message: 'Please run /login', resetsAt: null },
      ],
    },
    {
      case: 'a server error',
      lines: [
        apiError({ error: 'server_error' }),
        errorResult('API Error: 529 Overloaded'),
      ],
      blocks: [],
    },
    {
      case: 'a requests-per-minute limit',
      lines: [
        apiError({ error: 'rate_limit' }),
        errorResult('API Error: 429 Too many requests'),
      ],
      blocks: [],
    },
    {
      case: "a subagent's limit in a turn that failed otherwise",
      lines: [
        { ...LIMIT_ERROR, parent_tool_use_id: 'call-1' },
        errorResult('boom'),
      ],
      blocks: [],
    },
    {
      case: 'a limit the turn got past',
      lines: [
        LIMIT_ERROR,
        errorResult('ok', { is_error: false }),
        errorResult('boom'),
      ],
      blocks: [],
    },
  ])('$case', ({ lines, blocks }) => {
    expect(blocksOf(lines)).toEqual(blocks);
  });

  it('comes right after turnEnded', () => {
    const decoder = createStreamDecoder();
    decoder.decode(JSON.stringify(LIMIT_ERROR));

    const { agentEvents } = decoder.decode(
      JSON.stringify(errorResult(LIMIT_TEXT)),
    );

    const types = agentEvents.map((event) => event.type);
    expect(types.slice(types.indexOf('turnEnded'))).toEqual([
      'turnEnded',
      'turnBlocked',
    ]);
  });
});
