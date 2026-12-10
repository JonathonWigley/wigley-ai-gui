import type { TurnBlock, TurnBlockReason } from '../../../contracts/agent';
import { asJson, asString, type Json, numberOrNull } from './json-fields';

// The `error` classes and `api_error` codes of Claude's API error lines that
// the same request meets again until the user or a reset clears them.
const LIMIT_CLASSES: ReadonlySet<string> = new Set(['billing_error']);
const LIMIT_CODES: ReadonlySet<string> = new Set([
  'usage_limit_reached',
  'model_requires_usage_credits',
  'long_context_credits_required',
]);
const SIGN_IN_CLASSES: ReadonlySet<string> = new Set([
  'authentication_failed',
  'oauth_org_not_allowed',
  'account_on_hold',
  'verification_required',
  'cloud_credential_error',
]);
const CONTEXT_CODES: ReadonlySet<string> = new Set([
  'message_over_context_limit',
  'autocompact_thrashing',
]);
// A `result`'s `terminal_reason`s for a conversation too long to send.
const CONTEXT_TERMINAL_REASONS: ReadonlySet<string> = new Set([
  'prompt_too_long',
  'blocking_limit',
  'rapid_refill_breaker',
]);

// Claude prints both with the class `invalid_request` and no code.
const PROMPT_TOO_LONG = /^Prompt is too long\b/;
const COMPACTION_HIT_LIMIT = /automatic compaction failed: You've hit your\b/;

// When the plan window refusing the account's requests resets, epoch ms, read
// from a `rate_limit_info`; null when it names no time, and while requests
// still go through, on overage credits included.
export function refusedUntil(rateLimitInfo: Json): number | null {
  const isRefused =
    rateLimitInfo.status === 'rejected' &&
    rateLimitInfo.isUsingOverage !== true;
  const resetsAt = numberOrNull(rateLimitInfo.resetsAt);
  return isRefused && resetsAt !== null ? resetsAt * 1000 : null;
}

// `refusedUntil` of an API error `assistant` line.
export function errorRefusedUntil(apiError: Json): number | null {
  const params = asJson(apiError.api_error_params);
  return refusedUntil(asJson(params.rate_limit_info));
}

function blockReasonOf(
  apiError: Json,
  result: Json,
  text: string,
): TurnBlockReason | null {
  const errorClass = asString(apiError.error);
  const code = asString(apiError.api_error) || asString(result.api_error);
  const isLimit =
    LIMIT_CODES.has(code) ||
    LIMIT_CLASSES.has(errorClass) ||
    COMPACTION_HIT_LIMIT.test(text);
  if (isLimit) {
    return 'limit';
  }
  if (SIGN_IN_CLASSES.has(errorClass)) {
    return 'signIn';
  }
  const isContextFull =
    CONTEXT_CODES.has(code) ||
    CONTEXT_TERMINAL_REASONS.has(asString(result.terminal_reason)) ||
    PROMPT_TOO_LONG.test(text);
  return isContextFull ? 'contextFull' : null;
}

// The refusal the error `result` ended its turn with; null for an error a
// retry may clear. `apiError` is the turn's API error `assistant` line, `{}`
// with none, and `limitResetsAt` when the account's refused window resets.
export function turnBlockOf(
  apiError: Json,
  result: Json,
  limitResetsAt: number | null,
): TurnBlock | null {
  const message = asString(result.result);
  const reason = blockReasonOf(apiError, result, message);
  if (reason === null) {
    return null;
  }
  return {
    reason,
    message,
    resetsAt: reason === 'limit' ? limitResetsAt : null,
  };
}
