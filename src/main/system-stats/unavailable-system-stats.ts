import type { OsName } from '../../contracts/platform';
import type { SystemStats } from '../../contracts/system-stats';

// The SystemStats of an OS with no adapter: every reading rejects, naming the OS.
export function createUnavailableSystemStats(os: OsName): SystemStats {
  const reject = () =>
    Promise.reject(new Error(`System stats are not available on ${os}`));
  return { sample: reject, processes: reject };
}
