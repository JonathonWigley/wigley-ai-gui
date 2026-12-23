import type { PluginLog } from '../../../contracts/log';
import { errorText } from '../../../shared/error-text';
import type { WaitOutcome } from '../contract';

export interface SendWait {
  kind: 'message' | 'restart';
  queuedId: string | null;
  hostSessionId: string;
  processStart: number;
  settled: Promise<WaitOutcome>;
  skip(): void;
}

export function openSendWait(
  wait: Pick<SendWait, 'kind' | 'queuedId' | 'hostSessionId' | 'processStart'>,
  run: () => Promise<WaitOutcome>,
  log: PluginLog,
): SendWait {
  const { promise, resolve } = Promise.withResolvers<WaitOutcome>();
  Promise.resolve()
    .then(run)
    .then(resolve, (error: unknown) => {
      log(
        `${wait.kind} gate wait failed in ${wait.hostSessionId}: ${errorText(error)}`,
      );
      resolve({ action: 'next' });
    });
  return {
    ...wait,
    settled: promise,
    skip: () => resolve({ action: 'send' }),
  };
}
