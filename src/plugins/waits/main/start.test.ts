import { describe, expect, it, vi } from 'vitest';
import type { ProcessInspector } from '../../../contracts/process-inspector';
import { fakeSystemSample } from '../../../shared/fake-system-stats';
import {
  fakeDependency,
  startMainPart,
} from '../../../shared/plugin-part-harness.test-support';
import { type ChatMainExports, chatMainKey } from '../../chat/contract';
import {
  type MailboxMainExports,
  mailboxMainKey,
} from '../../mailbox/contract';
import { waitsMainPart } from './start';

const PASS_MS = 15_000;
const PASSES_TO_CANDIDATE = 4;
const ROW = 'row-1';
const SHELL = 10;

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

const stuckShellInspector: ProcessInspector = {
  openFiles: async (pids) =>
    pids.map((pid) => ({ pid, fd: 0, kind: 'unixSocket', name: '->0xa7' })),
  mainThreadCall: async () => 'read',
  pipeMetByGrep: async () => null,
};

function startWaits(
  processInspector: ProcessInspector | null = stuckShellInspector,
) {
  const send = vi.fn<MailboxMainExports['send']>(async () => ({
    ok: true,
    id: 1,
    receipts: Promise.resolve([]),
  }));
  const stopTask = vi.fn<ChatMainExports['stopTask']>(() => true);
  const findTask = async () => ({ rootPid: SHELL, outputPath: '/tasks/b1x2' });
  const harness = startMainPart(waitsMainPart, {
    dependencies: [
      fakeDependency(chatMainKey, () => ({ stopTask, findTask })),
      fakeDependency(mailboxMainKey, () => ({ send })),
    ],
    services: {
      processInspector,
      systemStats: {
        sample: async () => ({
          ...fakeSystemSample(0),
          processes: [
            {
              pid: SHELL,
              ppid: 1,
              name: 'cat',
              path: '/bin/cat',
              cpuTimeMs: 3,
              rssBytes: 1024,
              gpuTimeNs: null,
            },
          ],
        }),
      },
    },
  });
  const emitReplayed = (event: object) =>
    harness.emit('chat.agentEvent', {
      sessionId: ROW,
      profileDir: null,
      hostSessionId: 'host-1',
      event,
      replayed: true,
    });
  const startTask = () =>
    emitReplayed({
      type: 'taskStarted',
      at: 1,
      taskId: 'b1x2',
      agentId: 'main',
      description: 'List the folder',
      command: 'eza',
      background: true,
    });
  return { harness, send, stopTask, emitReplayed, startTask };
}

describe('waitsMainPart', () => {
  it('sends the session one message for a stuck task a replay started', async () => {
    const waits = startWaits();
    await waits.harness.files.write('/tasks/b1x2', '');
    waits.startTask();
    for (let pass = 0; pass < PASSES_TO_CANDIDATE; pass++) {
      waits.harness.advance(PASS_MS);
      await settle();
    }
    expect(waits.stopTask.mock.calls).toEqual([[ROW, 'b1x2']]);

    waits.emitReplayed({
      type: 'taskFinished',
      at: 2,
      taskId: 'b1x2',
      outcome: 'failed',
    });
    await settle();

    expect(waits.send).toHaveBeenCalledTimes(1);
    expect(waits.send).toHaveBeenCalledWith(
      expect.objectContaining({
        from: { app: 'waits' },
        to: [ROW],
        kind: 'background-command',
        important: false,
        key: 'waits:stopped:host-1:b1x2',
        data: {
          kind: 'background-command',
          what: 'stopped',
          taskId: 'b1x2',
          agentId: 'main',
        },
      }),
    );
  });

  it.each([
    'chat.processStarted',
    'chat.processEnded',
    'chat.sessionClosed',
    'chat.sessionCleared',
  ])('drops the tasks of the row on %s', (lifecycleEvent) => {
    const { harness, startTask } = startWaits();
    startTask();
    expect(harness.counts().timers).toBe(1);

    harness.emit(lifecycleEvent, { sessionId: ROW });

    expect(harness.counts().timers).toBe(0);
  });

  it('listens to nothing with no process inspector', () => {
    const { harness, startTask } = startWaits(null);

    startTask();

    expect(harness.counts()).toMatchObject({ registrations: 0, timers: 0 });
  });
});
