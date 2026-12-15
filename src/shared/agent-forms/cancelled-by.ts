import type {
  AgentFormCanceller,
  AgentFormPayloadContext,
} from '../../contracts/agent-forms';

// Who cancelled a form, as a wake opens: the user for a cancel no session
// ran, else the running session's title, quoted.
export function cancellerText({ by }: AgentFormCanceller): string {
  return by === null ? 'The user' : `"${by}"`;
}

// The `next` sentence for a form of `noun` a `cancelForm` command ended,
// naming who ran it and why; '' when `context` names no canceller.
export function cancelledNext(
  noun: string,
  context: AgentFormPayloadContext | null,
): string {
  const cancelledBy = context?.cancelledBy;
  if (cancelledBy === undefined) {
    return '';
  }
  const notTheUser = cancelledBy.by === null ? '' : ', not the user';
  return `${cancellerText(cancelledBy)} cancelled this ${noun}${notTheUser}: ${cancelledBy.reason}`;
}

// `payload` with its `next` replaced by `cancelledNext` when `context` names
// a canceller, for a form type whose cancelled `next` reads as the user's.
export function withCancelledNext<Payload extends { next: string }>(
  payload: Payload,
  noun: string,
  context: AgentFormPayloadContext,
): Payload {
  const next = cancelledNext(noun, context);
  return next === '' ? payload : { ...payload, next };
}
