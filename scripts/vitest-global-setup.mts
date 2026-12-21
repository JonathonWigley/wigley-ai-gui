import { keepAwake } from './keep-awake.mts';

// The run holds the machine awake while it lasts.
export default function setup(): void {
  keepAwake(process.pid);
}
