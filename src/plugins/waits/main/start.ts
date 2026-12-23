import type {
  ChannelShape,
  MainApi,
  MainPart,
  QualifiedEvents,
} from '../../../contracts/plugin';
import { errorText } from '../../../shared/error-text';
import { type ChatMainEvents, chatMainKey } from '../../chat/contract';
import { mailboxMainKey } from '../../mailbox/contract';
import { waitsManifest } from '../manifest';
import { stoppedMessage } from './stopped-message';
import type { StuckCause } from './stuck-test';
import { createStuckWatch, type WatchedTask } from './stuck-watch';

type WaitsApi = MainApi<
  typeof waitsManifest,
  ChannelShape,
  Record<never, never>,
  QualifiedEvents<'chat', ChatMainEvents>
>;

export const waitsMainPart: MainPart<typeof waitsManifest> = {
  manifest: waitsManifest,
  start(api: WaitsApi) {
    const { files, log, processInspector, systemStats, timers } = api.services;
    if (processInspector === null) {
      return { commands: {} };
    }
    const mailbox = api.dependency(mailboxMainKey);
    const watch = createStuckWatch({
      chat: api.dependency(chatMainKey),
      systemStats,
      processInspector,
      files,
      timers,
      log,
      tell: (task, cause) => void sendStopped(task, cause),
    });

    async function sendStopped(task: WatchedTask, cause: StuckCause) {
      const { sessionId, hostSessionId, taskId, agentId } = task;
      const line = `stop of task ${taskId} in ${sessionId}`;
      try {
        const sent = await mailbox.send({
          from: { app: 'waits' },
          to: [sessionId],
          kind: 'background-command',
          body: stoppedMessage({ ...task, cause }),
          refs: [],
          important: false,
          replyTo: null,
          forwardOf: null,
          answerBy: null,
          onNoAnswer: null,
          key: `waits:stopped:${hostSessionId}:${taskId}`,
          data: {
            kind: 'background-command',
            what: 'stopped',
            taskId,
            agentId,
          },
        });
        log(
          sent.ok
            ? `${line}: sent #${sent.id}`
            : `${line}: send refused: ${sent.refusal}`,
        );
      } catch (error) {
        log(`${line}: send failed: ${errorText(error)}`);
      }
    }

    const forget = ({ sessionId }: { sessionId: string }) =>
      watch.forget(sessionId);
    api.events.on('chat.agentEvent', watch.agentEvent);
    api.events.on('chat.processStarted', forget);
    api.events.on('chat.processEnded', forget);
    api.events.on('chat.sessionClosed', forget);
    api.events.on('chat.sessionCleared', forget);

    return {
      commands: {},
      dispose() {
        watch.stop();
      },
    };
  },
};
