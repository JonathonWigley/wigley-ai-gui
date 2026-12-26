import type { OsName } from '../../contracts/platform';
import type { SystemStats } from '../../contracts/system-stats';

export function createUnavailableSystemStats(os: OsName): SystemStats {
  const reject = () =>
    Promise.reject(new Error(`System stats are not available on ${os}`));
  return {
    sample: reject,
    processes: reject,
    asleepMs: () => Promise.resolve(null),
  };
}
