import type { Timers } from '../../../contracts/ambient';
import type { PendingKeys } from '../../../contracts/keymap';
import type { PluginLog } from '../../../contracts/log';
import type { WhichKeyModel } from './which-key';

export interface WhichKeyView {
  show(model: WhichKeyModel): void;
  hide(): void;
}

// `model` gives what continues a pending sequence, null when nothing does.
// `delayMs` and `timeoutMs` are read each time a wait is scheduled, so a
// changed setting applies from the next one; `timeoutMs` null leaves an open
// panel's sequence pending until it ends.
export interface WhichKeyDeps {
  onPending(listener: (pending: PendingKeys | null) => void): void;
  onKeymapChanged(listener: () => void): void;
  holdPending(): void;
  cancelPending(): void;
  model(pending: PendingKeys): WhichKeyModel | null;
  view: WhichKeyView;
  timers: Timers;
  delayMs(): number;
  timeoutMs(): number | null;
  log: PluginLog;
}

// Opens the panel once a sequence has been pending `delayMs`, holding the
// sequence while it shows; an open panel redraws at once for a deeper prefix
// or a changed keymap.
// The panel closes when the sequence ends, and a lapsed `timeoutMs` cancels the
// sequence it shows.
export function startWhichKey(deps: WhichKeyDeps): void {
  const { timers, log } = deps;
  let current: PendingKeys | null = null;
  let isOpen = false;
  let delay: number | null = null;
  let timeout: number | null = null;

  const clearTimer = (handle: number | null) => {
    if (handle !== null) {
      timers.clear(handle);
    }
    return null;
  };

  const show = (model: WhichKeyModel) => {
    deps.view.show(model);
    log(`which-key shows ${model.title}`);
    timeout = clearTimer(timeout);
    const timeoutMs = deps.timeoutMs();
    if (timeoutMs !== null) {
      timeout = timers.set(() => {
        timeout = null;
        deps.cancelPending();
      }, timeoutMs);
    }
  };

  const close = () => {
    delay = clearTimer(delay);
    timeout = clearTimer(timeout);
    if (isOpen) {
      isOpen = false;
      deps.view.hide();
      log('which-key closed');
    }
  };

  const currentModel = () => (current === null ? null : deps.model(current));

  const open = () => {
    delay = null;
    const model = currentModel();
    if (model === null) {
      return;
    }
    deps.holdPending();
    isOpen = true;
    show(model);
  };

  const redraw = () => {
    const model = currentModel();
    if (model === null) {
      close();
      return;
    }
    show(model);
  };

  deps.onPending((pending) => {
    current = pending;
    if (isOpen) {
      redraw();
      return;
    }
    delay = clearTimer(delay);
    if (currentModel() !== null) {
      delay = timers.set(open, deps.delayMs());
    }
  });
  deps.onKeymapChanged(() => {
    if (isOpen) {
      redraw();
    }
  });
}
