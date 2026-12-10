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

// Claude prints it with the class `invalid_request` and no code, alone or with
// why its automatic compaction failed.
const PROMPT_TOO_LONG = /^Prompt is too long\b/;
const COMPACTION_FAILED = 'automatic compaction failed: ';
// How Claude opens each text of a plan, spend or credit limit (CLI 2.1.327).
const LIMIT_TEXT =
  /^(?:You've (?:hit|reached) your|You're out of (?:extra usage|usage credits)|Your org is out of usage|Your seat type doesn't include|Your usage allocation has been disabled|Your group's usage limit is set to|Credit balance is too low|This service is disabled for your org|[A-Z]\w+(?: [^·\n]{1,40})? requires usage credits)/;
const SIGN_IN_TEXT = /\/login\b|^Failed to authenticate\b/;
// Why a compaction failed that the next try may get past: any API error but a
// request the API rejects, a connection that failed or fell silent, and a
// sign-in another process is refreshing.
const PASSING_TEXT =
  /^API Error(?!: 4(?!08|29)\d\d)|timed? ?out|connection|overloaded|no response|another Claude Code process/i;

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

// Why the turn's automatic compaction failed, as Claude's error text names it;
// null for any other text.
function compactionFailureOf(text: string): string | null {
  const start = text.indexOf(COMPACTION_FAILED);
  return start === -1 ? null : text.slice(start + COMPACTION_FAILED.length);
}

function blockReasonOf(
  apiError: Json,
  result: Json,
  text: string,
): TurnBlockReason | null {
  const errorClass = asString(apiError.error);
  const code = asString(apiError.api_error) || asString(result.api_error);
  const compactionFailure = compactionFailureOf(text);
  const isLimit =
    LIMIT_CODES.has(code) ||
    LIMIT_CLASSES.has(errorClass) ||
    LIMIT_TEXT.test(compactionFailure ?? text);
  if (isLimit) {
    return 'limit';
  }
  const isSignedOut =
    SIGN_IN_CLASSES.has(errorClass) ||
    SIGN_IN_TEXT.test(compactionFailure ?? '');
  if (isSignedOut) {
    return 'signIn';
  }
  if (PASSING_TEXT.test(compactionFailure ?? '')) {
    return null;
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
