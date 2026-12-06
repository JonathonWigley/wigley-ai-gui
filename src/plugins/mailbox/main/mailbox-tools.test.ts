import { describe, expect, it, vi } from 'vitest';
import { MAIN_AGENT_ID } from '../../../contracts/agent';
import type { AgentSession, ToolResult } from '../../sessions/contract';
import type { MailMessage, OwedMail, SendRequest } from '../contract';
import { deliveredText } from './delivered-text';
import { mailMessage } from './mail-store.test-support';
import type { MailboxService } from './mailbox-service';
import {
  createMailboxTools,
  READ_FROM_MAX,
  READ_MESSAGES_TOOL,
  SEND_MESSAGE_TOOL,
} from './mailbox-tools';

const TITLES: Record<string, string> = {
  'row-ann': 'Ann',
  'row-bo': 'Bo',
  'row-cy': 'Cy',
};

// #1 Ann to Bo, which Ann sees; #2 Cy to Bo, which Ann does not.
const MESSAGES: readonly MailMessage[] = [
  mailMessage({ id: 1 }),
  mailMessage({
    id: 2,
    from: { agent: { rowId: 'row-cy', agentId: null, title: 'Cy' } },
  }),
];

function fakeService(overrides: Partial<MailboxService> = {}): MailboxService {
  return {
    send: vi.fn(async (_request: SendRequest) => ({
      ok: true as const,
      id: 7,
      receipts: Promise.resolve([]),
    })),
    byKey: () => null,
    message: (id) => MESSAGES.find((message) => message.id === id) ?? null,
    visibleTo: (rowId, id) => rowId === 'row-ann' && id === 1,
    conversation: () => [],
    read: () => [],
    latestFrom: vi.fn(() => []),
    messagesOf: () => [],
    view: () => ({ mail: [], held: null, replies: {} }),
    titleOf: (rowId) => TITLES[rowId] ?? `session ${rowId}`,
    liveRows: () => Object.keys(TITLES),
    ...overrides,
  };
}

function agentSession(id: string): AgentSession {
  return {
    id,
    info: {
      sessionId: null,
      projectDir: `/r/${id}`,
      harness: 'claude',
      rowId: null,
    },
  };
}

// Calls `name` as row-ann, from the agent `toolCaller` names for tool use
// `toolUseId`.
function callAsAnn(
  service: MailboxService,
  name: string,
  args: unknown,
  options: {
    toolUseId?: string | null;
    toolCaller?: () => Promise<string | null>;
  } = {},
): Promise<ToolResult> {
  const tools = createMailboxTools({
    mailbox: async () => service,
    project: () => 'app',
    toolCaller: options.toolCaller ?? (async () => MAIN_AGENT_ID),
  });
  return tools.startSession(agentSession('row-ann')).call(name, args, {
    toolUseId: options.toolUseId ?? null,
    signal: new AbortController().signal,
  });
}

function textOf(result: ToolResult): string {
  return result.content.map(({ text }) => text).join('\n');
}

const NOTE = { to: ['Bo'], kind: 'note', body: 'The contract landed' };

describe('send_message', () => {
  it.each<{ name: string; args: Record<string, unknown>; field: string }>([
    { name: 'missing to', args: { kind: 'note', body: 'b' }, field: 'to' },
    {
      name: 'a kind outside the agent kinds',
      args: { ...NOTE, kind: 'heads-up' },
      field: 'kind',
    },
    {
      name: 'a non-integer answerBy',
      args: { ...NOTE, kind: 'question', answerBy: 2.5 },
      field: 'answerBy',
    },
    {
      name: 'a refs item with an unknown type',
      args: { ...NOTE, refs: [{ type: 'ticket', value: 'A-1' }] },
      field: 'refs',
    },
  ])('refuses $name before sending', async ({ args, field }) => {
    const service = fakeService();

    const result = await callAsAnn(service, SEND_MESSAGE_TOOL, args);

    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain(field);
    expect(service.send).not.toHaveBeenCalled();
  });

  it.each<{ name: string; toolUseId: string | null; agentId: string | null }>([
    { name: 'a call with no tool use id', toolUseId: null, agentId: null },
    { name: 'the main agent', toolUseId: 'use-main', agentId: null },
    { name: 'a subagent', toolUseId: 'use-sub', agentId: 'agent-7' },
  ])('sends as the agent of $name', async ({ toolUseId, agentId }) => {
    const service = fakeService();

    const result = await callAsAnn(service, SEND_MESSAGE_TOOL, NOTE, {
      toolUseId,
      toolCaller: async () =>
        toolUseId === 'use-sub' ? 'agent-7' : MAIN_AGENT_ID,
    });

    expect(textOf(result)).toBe('Sent #7 to Bo.');
    expect(service.send).toHaveBeenCalledWith(
      expect.objectContaining({
        from: { agent: { rowId: 'row-ann', agentId, title: 'Ann' } },
        to: ['row-bo'],
      }),
    );
  });

  it('refuses a call whose agent chat cannot name', async () => {
    const service = fakeService();

    const result = await callAsAnn(service, SEND_MESSAGE_TOOL, NOTE, {
      toolUseId: 'use-lost',
      toolCaller: async () => null,
    });

    expect(result.isError).toBe(true);
    expect(service.send).not.toHaveBeenCalled();
  });

  it('refuses a replyTo the caller may not see', async () => {
    const service = fakeService();

    const result = await callAsAnn(service, SEND_MESSAGE_TOOL, {
      ...NOTE,
      kind: 'answer',
      replyTo: 2,
    });

    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('#2');
    expect(service.send).not.toHaveBeenCalled();
  });

  it('answers a key retry with the first id and sends nothing', async () => {
    const service = fakeService({ byKey: () => 5 });

    const result = await callAsAnn(service, SEND_MESSAGE_TOOL, {
      ...NOTE,
      key: 'landed',
    });

    expect(textOf(result)).toBe('Already sent as #5.');
    expect(result.structuredContent).toEqual({ id: 5 });
    expect(service.send).not.toHaveBeenCalled();
  });
});

describe('read_messages', () => {
  it.each<{ name: string; args: Record<string, unknown> }>([
    { name: 'id and replyTo', args: { id: 1, replyTo: 1 } },
    { name: 'id and from', args: { id: 1, from: 'Bo' } },
    { name: 'replyTo and from', args: { replyTo: 1, from: 'subagent' } },
  ])('refuses $name together', async ({ args }) => {
    const service = fakeService();

    const result = await callAsAnn(service, READ_MESSAGES_TOOL, args);

    expect(result.isError).toBe(true);
    expect(service.latestFrom).not.toHaveBeenCalled();
  });

  it('refuses an id the caller may not see', async () => {
    const result = await callAsAnn(fakeService(), READ_MESSAGES_TOOL, {
      id: 2,
    });

    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('#2');
  });

  // Breaks if a read marks a message sent to the reader as a copy, or a manager's copy as sent.
  it.each<{ case: string; to: string[]; copies: string[]; copy: boolean }>([
    { case: 'sent to the reader', to: ['row-ann'], copies: [], copy: false },
    {
      case: 'copied to the reader',
      to: ['row-bo'],
      copies: ['row-ann'],
      copy: true,
    },
    {
      case: 'sent and copied to the reader',
      to: ['row-ann'],
      copies: ['row-ann'],
      copy: false,
    },
  ])('reads a message $case whole', async ({ to, copies, copy }) => {
    const message = mailMessage({ id: 3, to, copies });
    const service = fakeService({
      message: () => message,
      visibleTo: () => true,
    });

    const result = await callAsAnn(service, READ_MESSAGES_TOOL, { id: 3 });

    expect(textOf(result)).toBe(
      deliveredText({ message, copy, forwarded: null }),
    );
  });

  it.each<{ case: string; visible: number[]; expected: string | null }>([
    {
      case: 'the messages the caller may see',
      visible: [1],
      expected: deliveredText({
        message: MESSAGES[0],
        copy: false,
        forwarded: null,
      }),
    },
    { case: 'a refusal when it may see none', visible: [], expected: null },
  ])('reads a conversation as $case', async ({ visible, expected }) => {
    const service = fakeService({
      conversation: () => MESSAGES,
      visibleTo: (_rowId, id) => visible.includes(id),
    });

    const result = await callAsAnn(service, READ_MESSAGES_TOOL, {
      replyTo: 1,
    });

    expect(result.isError ?? false).toBe(expected === null);
    expect(textOf(result)).toBe(expected ?? 'no message #1 you can read');
  });

  it('returns the waiting mail whole in order, then that none waits', async () => {
    const owed: OwedMail[] = MESSAGES.map((message) => ({
      message,
      copy: false,
      forwarded: null,
    }));
    const read = vi
      .fn<MailboxService['read']>()
      .mockReturnValueOnce(owed)
      .mockReturnValueOnce([]);
    const service = fakeService({ read });

    const first = await callAsAnn(service, READ_MESSAGES_TOOL, {});
    const second = await callAsAnn(service, READ_MESSAGES_TOOL, {});

    expect(textOf(first)).toBe(
      `${deliveredText(owed[0])}\n\n${deliveredText(owed[1])}`,
    );
    expect(textOf(second)).toBe('No messages waiting.');
    expect(read).toHaveBeenCalledWith('row-ann');
  });

  it.each<{ from: string; sender: { rowId: string; subagents: boolean } }>([
    { from: 'bo', sender: { rowId: 'row-bo', subagents: false } },
    { from: 'subagent', sender: { rowId: 'row-ann', subagents: true } },
  ])('reads the latest messages from $from', async ({ from, sender }) => {
    const service = fakeService();

    await callAsAnn(service, READ_MESSAGES_TOOL, { from });

    expect(service.latestFrom).toHaveBeenCalledWith(
      'row-ann',
      sender,
      READ_FROM_MAX,
    );
  });
});
