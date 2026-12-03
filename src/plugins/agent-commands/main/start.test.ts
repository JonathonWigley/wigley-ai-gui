import { describe, expect, it, vi } from 'vitest';
import { MAIN_AGENT_ID } from '../../../contracts/agent';
import type { Disposable } from '../../../contracts/disposable';
import type { MainPart } from '../../../contracts/plugin';
import {
  fakeDependency,
  providerManifest,
  startMainPart,
} from '../../../shared/plugin-part-harness.test-support';
import { type ChatMainExports, chatMainKey } from '../../chat/contract';
import { type FormsMainExports, formsMainKey } from '../../forms/contract';
import {
  type AgentSession,
  type ContributeToolsOptions,
  type SessionsMainExports,
  sessionsMainKey,
  type ToolDefinition,
  type ToolSession,
} from '../../sessions/contract';
import type { AgentCommandsMainExports } from '../contract';
import { agentCommandsMainPart } from './start';

// A plugin `docs` whose one command, `docs.trash`, is risky and runs in the page.
const docsPart: MainPart = {
  manifest: {
    ...providerManifest('docs'),
    commands: {
      trash: {
        label: 'move the doc to the Trash',
        group: 'doc',
        runsIn: 'page',
        risky: true,
      },
    },
  },
  start: () => ({ commands: {} }),
};

describe('agentCommandsMainPart', () => {
  it('contributes the three tools to every agent, subagents included, and adds the drive actions', async () => {
    const contributions: {
      tools: ToolDefinition[];
      start: (session: AgentSession) => ToolSession;
      options: ContributeToolsOptions | undefined;
    }[] = [];
    const harness = startMainPart(agentCommandsMainPart, {
      dependencies: [
        fakeDependency(chatMainKey, () => ({}) as ChatMainExports),
        fakeDependency(formsMainKey, () => ({}) as FormsMainExports),
        fakeDependency(
          sessionsMainKey,
          (consumer) =>
            ({
              contributeTools: (
                tools: ToolDefinition[],
                start: (session: AgentSession) => ToolSession,
                options?: ContributeToolsOptions,
              ) => {
                contributions.push({ tools, start, options });
                return consumer.track({ dispose() {} });
              },
            }) as unknown as SessionsMainExports,
        ),
      ],
      drive: true,
    });
    const toolSession = contributions[0]?.start({
      id: 'c1',
      info: {
        sessionId: 'host-1',
        projectDir: '/home/Game',
        harness: 'claude',
        rowId: null,
      },
    });

    const slotIds = await toolSession?.call(
      'read_state',
      {},
      { toolUseId: null, signal: new AbortController().signal },
    );

    expect(
      contributions.map(({ tools, options }) => [
        tools.map(({ name }) => name),
        options,
      ]),
    ).toEqual([
      [
        ['list_commands', 'run_command', 'read_state'],
        { turnRoles: { read_state: 'reports', list_commands: 'reports' } },
      ],
    ]);
    expect(slotIds?.isError).toBeUndefined();
    expect(Array.isArray(JSON.parse(slotIds?.content[0]?.text ?? ''))).toBe(
      true,
    );
    expect([...(harness.drive?.actions.keys() ?? [])]).toEqual([
      'call',
      'result',
    ]);
  });

  // Breaks if `addRiskyExemption` is not wired to the tool, the registration is not filed with the consumer, or the
  // caller is looked up while no exemption is added.
  it('addRiskyExemption_TrackedAndAsked', async () => {
    const toolCaller = vi.fn<ChatMainExports['toolCaller']>(() =>
      Promise.resolve(MAIN_AGENT_ID),
    );
    const confirm = vi.fn<FormsMainExports['confirm']>(() =>
      Promise.resolve(true),
    );
    const startedTools: ((session: AgentSession) => ToolSession)[] = [];
    const harness = startMainPart(agentCommandsMainPart, {
      parts: [docsPart],
      dependencies: [
        fakeDependency(
          chatMainKey,
          () =>
            ({
              toolCaller,
              senderName: (sessionId: string) => `name ${sessionId}`,
              isHeadless: () => false,
              isUnattended: () => false,
            }) as unknown as ChatMainExports,
        ),
        fakeDependency(
          formsMainKey,
          () => ({ confirm }) as unknown as FormsMainExports,
        ),
        fakeDependency(
          sessionsMainKey,
          (consumer) =>
            ({
              contributeTools: (
                _tools: ToolDefinition[],
                start: (session: AgentSession) => ToolSession,
              ) => {
                startedTools.push(start);
                return consumer.track({ dispose() {} });
              },
            }) as unknown as SessionsMainExports,
        ),
      ],
    });
    const filed: Disposable[] = [];
    const consumer = {
      track: <T extends Disposable>(handle: T): T => {
        filed.push(handle);
        return handle;
      },
    };
    const exports = harness
      .started()
      .exports?.(consumer) as AgentCommandsMainExports;
    const toolSession = startedTools[0]?.({
      id: 'c1',
      info: {
        sessionId: 'host-1',
        projectDir: '/home/Game',
        harness: 'claude',
        rowId: null,
      },
    });
    const trash = async () => {
      const confirmsBefore = confirm.mock.calls.length;
      const result = await toolSession?.call(
        'run_command',
        { command: 'docs.trash' },
        { toolUseId: 'tu-1', signal: new AbortController().signal },
      );
      return {
        text: result?.content[0]?.text,
        confirmed: confirm.mock.calls.length > confirmsBefore,
      };
    };

    const noneAdded = await trash();
    const callersWithNone = toolCaller.mock.calls.length;
    exports.addRiskyExemption(() => 'r1');
    const added = await trash();
    for (const handle of filed) {
      handle.dispose();
    }
    const disposed = await trash();

    expect({ noneAdded, callersWithNone, added, disposed }).toEqual({
      noneAdded: { text: 'Ran docs.trash.', confirmed: true },
      callersWithNone: 0,
      added: { text: 'Ran docs.trash with no Allow: r1.', confirmed: false },
      disposed: { text: 'Ran docs.trash.', confirmed: true },
    });
  });
});
