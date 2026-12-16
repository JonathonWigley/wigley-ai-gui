import { MAIN_AGENT_ID } from '../../../contracts/agent';
import { FINAL_RESULT_LABELS } from '../../../shared/final-result';
import {
  isJsonObject,
  isStringArray,
  type JsonObject,
} from '../../../shared/json';
import {
  type AgentSession,
  errorResult,
  textResult,
  type ToolCallContext,
  type ToolDefinition,
  type ToolResult,
  type ToolSession,
} from '../../sessions/contract';
import {
  AGENT_KINDS,
  type AgentKind,
  type AgentSender,
  type MailMessage,
  type MailRef,
} from '../contract';
import { deliveredText } from './delivered-text';
import type { MailboxService } from './mailbox-service';
import { type RecipientRow, resolveRecipients } from './recipients';

export const SEND_MESSAGE_TOOL = 'send_message';
export const READ_MESSAGES_TOOL = 'read_messages';
// The most messages `read_messages` with `from` returns.
export const READ_FROM_MAX = 20;

const REF_TYPES: readonly MailRef['type'][] = [
  'file',
  'branch',
  'commit',
  'plan',
  'message',
];

// The `from` word that reads the caller's own subagents.
const SUBAGENT_WORD = 'subagent';

const SEND_TOOL: ToolDefinition = {
  name: SEND_MESSAGE_TOOL,
  description: `Sends a message to other agent sessions through the app's mailbox. to names sessions by title, as the side bar shows it, in any project, or by row id; a title held by several open sessions is refused with the candidates. kind is one of question, answer, blocker, handoff, result, decision, progress, note: an answer needs replyTo; progress is kept and shown to the user but never delivered. important marks a message its recipient (or the manager a copy goes to) needs now. forwardOf passes a message on unchanged after your own body. A question may set answerBy (minutes) and onNoAnswer (what you will do without an answer); past answerBy the mailbox tells you and the manager. Reporting lines apply: a subagent writes only to its own session; a worker writes to its manager and its manager's other workers, and the manager gets a copy; a manager writes to its workers and to sessions with no manager. A worker's result needs the final result's labelled lines, each label starting its own line (${FINAL_RESULT_LABELS.join(', ')}). key makes a retry send once. Returns the message id, or why it was refused.`,
  inputSchema: {
    type: 'object',
    properties: {
      to: { type: 'array', items: { type: 'string' }, minItems: 1 },
      kind: { type: 'string', enum: [...AGENT_KINDS] },
      body: { type: 'string' },
      important: { type: 'boolean' },
      refs: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            type: { type: 'string', enum: [...REF_TYPES] },
            value: { type: 'string' },
          },
          required: ['type', 'value'],
          additionalProperties: false,
        },
      },
      replyTo: { type: 'integer' },
      forwardOf: { type: 'integer' },
      answerBy: { type: 'integer', minimum: 1 },
      onNoAnswer: { type: 'string' },
      key: { type: 'string' },
    },
    required: ['to', 'kind', 'body'],
    additionalProperties: false,
  },
};

const READ_TOOL: ToolDefinition = {
  name: READ_MESSAGES_TOOL,
  description:
    'Reads your mailbox. With no argument: the messages waiting for you that nothing delivered yet (a session the app runs gets its messages by itself), each whole, marked read. id reads one message whole; replyTo reads the conversation that message belongs to, oldest first; from (a session title, a row id, or subagent for your own subagents) reads the latest messages that sender sent you, progress included, newest first.',
  inputSchema: {
    type: 'object',
    properties: {
      id: { type: 'integer' },
      replyTo: { type: 'integer' },
      from: { type: 'string' },
    },
    additionalProperties: false,
  },
};

export const MAILBOX_TOOLS: readonly ToolDefinition[] = [SEND_TOOL, READ_TOOL];

const TO_ERROR = 'to must be a non-empty array of session titles or row ids.';
const KIND_ERROR = `kind must be one of ${AGENT_KINDS.join(', ')}.`;
const BODY_ERROR = 'body must be a string.';
const IMPORTANT_ERROR = 'important must be true or false.';
const REFS_ERROR = `refs must be an array of { type, value }, type one of ${REF_TYPES.join(', ')} and value a string.`;
const REPLY_TO_ERROR = 'replyTo must be a message id, a whole number.';
const FORWARD_OF_ERROR = 'forwardOf must be a message id, a whole number.';
const ANSWER_BY_ERROR = 'answerBy must be a whole number of minutes above 0.';
const ON_NO_ANSWER_ERROR = 'onNoAnswer must be a string.';
const KEY_ERROR = 'key must be a string.';
const ID_ERROR = 'id must be a message id, a whole number.';
const FROM_ERROR = 'from must be a session title, a row id or subagent.';
const READ_FORM_ERROR = 'Give at most one of id, replyTo and from.';
const NO_CALLER_ERROR = 'could not tell which agent made this call; try again';
const NO_WAITING_TEXT = 'No messages waiting.';

// What an agent's send names, before its recipients are resolved.
export interface AgentSendFields {
  to: readonly string[];
  kind: AgentKind;
  body: string;
  important: boolean;
  refs: readonly MailRef[];
  replyTo: number | null;
  forwardOf: number | null;
  answerBy: number | null;
  onNoAnswer: string | null;
  key: string | null;
}

// `duplicate` for a key the sender used before, whose first id `id` is.
export type AgentSendResult =
  | { ok: true; id: number; duplicate: boolean; titles: readonly string[] }
  | { ok: false; refusal: string };

type ReadQuery =
  | { kind: 'waiting' }
  | { kind: 'message'; id: number }
  | { kind: 'conversation'; id: number }
  | { kind: 'from'; from: string };

type ArgsOrError<T> = { readonly args: T } | { readonly error: string };

// `mailbox` is the mailbox a row's calls go to, once it is loaded; `project`
// the project a row shows, null for a session not connected; `toolCaller`
// the agent chat's stream names for a call.
export interface MailboxToolsDeps {
  mailbox(rowId: string): Promise<MailboxService>;
  project(rowId: string): string | null;
  toolCaller(sessionId: string, toolUseId: string): Promise<string | null>;
}

function isAbsent(value: unknown): value is undefined | null {
  return value === undefined || value === null;
}

function isWholeNumber(value: unknown): value is number {
  return Number.isInteger(value);
}

function fieldsOf(args: unknown): JsonObject {
  return isJsonObject(args) ? args : {};
}

// The field when it is absent (null) or a string; undefined otherwise.
function optionalString(value: unknown): string | null | undefined {
  if (isAbsent(value)) {
    return null;
  }
  return typeof value === 'string' ? value : undefined;
}

// The field when it is absent (null) or a whole number; undefined otherwise.
function optionalWholeNumber(value: unknown): number | null | undefined {
  if (isAbsent(value)) {
    return null;
  }
  return isWholeNumber(value) ? value : undefined;
}

function isMailRef(value: unknown): value is MailRef {
  return (
    isJsonObject(value) &&
    REF_TYPES.includes(value.type as MailRef['type']) &&
    typeof value.value === 'string'
  );
}

// The field's refs, [] when absent; undefined when any item is not a ref.
function optionalRefs(value: unknown): MailRef[] | undefined {
  if (isAbsent(value)) {
    return [];
  }
  if (!Array.isArray(value) || !value.every(isMailRef)) {
    return undefined;
  }
  return value.map(({ type, value: refValue }) => ({ type, value: refValue }));
}

// `send_message`'s arguments checked, else the first refusal.
export function parseSendArgs(args: unknown): ArgsOrError<AgentSendFields> {
  const fields = fieldsOf(args);
  const { to, kind, body } = fields;
  if (!isStringArray(to) || to.length === 0) {
    return { error: TO_ERROR };
  }
  if (!AGENT_KINDS.includes(kind as AgentKind)) {
    return { error: KIND_ERROR };
  }
  if (typeof body !== 'string') {
    return { error: BODY_ERROR };
  }
  const { important } = fields;
  if (!isAbsent(important) && typeof important !== 'boolean') {
    return { error: IMPORTANT_ERROR };
  }
  const refs = optionalRefs(fields.refs);
  if (refs === undefined) {
    return { error: REFS_ERROR };
  }
  const replyTo = optionalWholeNumber(fields.replyTo);
  if (replyTo === undefined) {
    return { error: REPLY_TO_ERROR };
  }
  const forwardOf = optionalWholeNumber(fields.forwardOf);
  if (forwardOf === undefined) {
    return { error: FORWARD_OF_ERROR };
  }
  const answerBy = optionalWholeNumber(fields.answerBy);
  if (answerBy === undefined || (answerBy !== null && answerBy < 1)) {
    return { error: ANSWER_BY_ERROR };
  }
  const onNoAnswer = optionalString(fields.onNoAnswer);
  if (onNoAnswer === undefined) {
    return { error: ON_NO_ANSWER_ERROR };
  }
  const key = optionalString(fields.key);
  if (key === undefined) {
    return { error: KEY_ERROR };
  }
  return {
    args: {
      to,
      kind: kind as AgentKind,
      body,
      important: important === true,
      refs,
      replyTo,
      forwardOf,
      answerBy,
      onNoAnswer,
      key,
    },
  };
}

function parseReadArgs(args: unknown): ArgsOrError<ReadQuery> {
  const { id, replyTo, from } = fieldsOf(args);
  const givenCount = [id, replyTo, from].filter(
    (value) => !isAbsent(value),
  ).length;
  if (givenCount > 1) {
    return { error: READ_FORM_ERROR };
  }
  if (!isAbsent(id)) {
    return isWholeNumber(id)
      ? { args: { kind: 'message', id } }
      : { error: ID_ERROR };
  }
  if (!isAbsent(replyTo)) {
    return isWholeNumber(replyTo)
      ? { args: { kind: 'conversation', id: replyTo } }
      : { error: REPLY_TO_ERROR };
  }
  if (!isAbsent(from)) {
    return typeof from === 'string'
      ? { args: { kind: 'from', from } }
      : { error: FROM_ERROR };
  }
  return { args: { kind: 'waiting' } };
}

// Every live row as a recipient list names it.
export function recipientRowsOf(
  service: Pick<MailboxService, 'liveRows' | 'titleOf'>,
  project: (rowId: string) => string | null,
): RecipientRow[] {
  return service.liveRows().map((rowId) => ({
    rowId,
    title: service.titleOf(rowId),
    project: project(rowId) ?? 'no project',
  }));
}

function notVisibleText(id: number): string {
  return `#${id} is not a message you sent or received`;
}

// Sends `fields` as `sender`: a key it used before answers that send's id;
// else `to` is resolved against the live rows, a `replyTo` or `forwardOf`
// the sender's row may not see is refused, and the rest is the mailbox's.
export async function sendAsAgent(
  service: MailboxService,
  project: (rowId: string) => string | null,
  sender: AgentSender,
  fields: AgentSendFields,
): Promise<AgentSendResult> {
  const firstId =
    fields.key === null ? null : service.byKey({ agent: sender }, fields.key);
  if (firstId !== null) {
    return { ok: true, id: firstId, duplicate: true, titles: [] };
  }
  const resolved = resolveRecipients(
    fields.to,
    recipientRowsOf(service, project),
  );
  if (!resolved.ok) {
    return resolved;
  }
  const hidden = [fields.replyTo, fields.forwardOf].find(
    (id): id is number => id !== null && !service.visibleTo(sender.rowId, id),
  );
  if (hidden !== undefined) {
    return { ok: false, refusal: notVisibleText(hidden) };
  }
  const result = await service.send({
    from: { agent: sender },
    to: resolved.rowIds,
    kind: fields.kind,
    body: fields.body,
    refs: fields.refs,
    important: fields.important,
    replyTo: fields.replyTo,
    forwardOf: fields.forwardOf,
    answerBy: fields.answerBy,
    onNoAnswer: fields.onNoAnswer,
    key: fields.key,
    data: null,
  });
  if (!result.ok) {
    return result;
  }
  return {
    ok: true,
    id: result.id,
    duplicate: false,
    titles: resolved.rowIds.map((rowId) => service.titleOf(rowId)),
  };
}

// `message` whole, as `rowId` reads it: a copy when the row was copied and
// not sent it, with the original under a forward.
function readText(
  service: Pick<MailboxService, 'message'>,
  rowId: string,
  message: MailMessage,
): string {
  return deliveredText({
    message,
    copy: message.copies.includes(rowId) && !message.to.includes(rowId),
    forwarded:
      message.forwardOf === null ? null : service.message(message.forwardOf),
  });
}

function readTexts(
  service: Pick<MailboxService, 'message'>,
  rowId: string,
  messages: readonly MailMessage[],
): string {
  return messages
    .map((message) => readText(service, rowId, message))
    .join('\n\n');
}

// `send_message` and `read_messages`, in every session, subagents included.
export function createMailboxTools(deps: MailboxToolsDeps): {
  definitions: readonly ToolDefinition[];
  startSession(session: AgentSession): ToolSession;
} {
  // The caller's agent id: null for the main agent, undefined when chat
  // cannot name the agent of a call that carries a tool use id.
  const agentIdOf = async (
    session: AgentSession,
    { toolUseId }: ToolCallContext,
  ): Promise<string | null | undefined> => {
    if (toolUseId === null) {
      return null;
    }
    const agentId = await deps.toolCaller(session.id, toolUseId);
    if (agentId === null) {
      return undefined;
    }
    return agentId === MAIN_AGENT_ID ? null : agentId;
  };

  const send = async (
    session: AgentSession,
    service: MailboxService,
    args: unknown,
    context: ToolCallContext,
  ): Promise<ToolResult> => {
    const parsed = parseSendArgs(args);
    if ('error' in parsed) {
      return errorResult(parsed.error);
    }
    const agentId = await agentIdOf(session, context);
    if (agentId === undefined) {
      return errorResult(NO_CALLER_ERROR);
    }
    const sender: AgentSender = {
      rowId: session.id,
      agentId,
      title: service.titleOf(session.id),
    };
    const result = await sendAsAgent(
      service,
      deps.project,
      sender,
      parsed.args,
    );
    if (!result.ok) {
      return errorResult(result.refusal);
    }
    const text = result.duplicate
      ? `Already sent as #${result.id}.`
      : `Sent #${result.id} to ${result.titles.join(', ')}.`;
    return { ...textResult(text), structuredContent: { id: result.id } };
  };

  const read = async (
    session: AgentSession,
    service: MailboxService,
    args: unknown,
  ): Promise<ToolResult> => {
    const parsed = parseReadArgs(args);
    if ('error' in parsed) {
      return errorResult(parsed.error);
    }
    const rowId = session.id;
    const query = parsed.args;
    switch (query.kind) {
      case 'waiting': {
        const owed = service.read(rowId);
        return textResult(
          owed.length === 0
            ? NO_WAITING_TEXT
            : owed.map(deliveredText).join('\n\n'),
        );
      }
      case 'message': {
        const message = service.message(query.id);
        if (message === null || !service.visibleTo(rowId, query.id)) {
          return errorResult(`no message #${query.id} you can read`);
        }
        return textResult(readText(service, rowId, message));
      }
      case 'conversation': {
        const visible = service
          .conversation(query.id)
          .filter((message) => service.visibleTo(rowId, message.id));
        if (visible.length === 0) {
          return errorResult(`no message #${query.id} you can read`);
        }
        return textResult(readTexts(service, rowId, visible));
      }
      case 'from': {
        const isSubagents = query.from.trim() === SUBAGENT_WORD;
        let fromRow = rowId;
        if (!isSubagents) {
          const resolved = resolveRecipients(
            [query.from],
            recipientRowsOf(service, deps.project),
          );
          if (!resolved.ok) {
            return errorResult(resolved.refusal);
          }
          fromRow = resolved.rowIds[0];
        }
        const messages = service.latestFrom(
          rowId,
          { rowId: fromRow, subagents: isSubagents },
          READ_FROM_MAX,
        );
        return textResult(
          messages.length === 0
            ? `No messages from ${query.from}.`
            : readTexts(service, rowId, messages),
        );
      }
    }
  };

  return {
    definitions: MAILBOX_TOOLS,
    startSession: (session) => ({
      async call(name, args, context) {
        const service = await deps.mailbox(session.id);
        if (name === SEND_MESSAGE_TOOL) {
          return send(session, service, args, context);
        }
        if (name === READ_MESSAGES_TOOL) {
          return read(session, service, args);
        }
        throw new Error(`no mailbox tool "${name}"`);
      },
      end: () => undefined,
    }),
  };
}
