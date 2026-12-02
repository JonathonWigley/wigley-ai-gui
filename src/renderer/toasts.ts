import type { Timers } from '../contracts/ambient';
import type { ToastAction, ToastTone } from '../contracts/plugin';
import { errorText } from '../shared/error-text';
import { openFloatingPanel } from '../shared/page/ui/floating-panel';
import type { ToastInput } from './shell/layouts/layout';
import './toasts.css';

const TOAST_MS = 4000;
export const TOAST_ACTION_MS = 10_000;

// Draws one toast into `parent` and returns its root and the dispose of what
// it drew.
export type DrawToast = (
  parent: HTMLElement,
  input: ToastInput,
) => { element: HTMLElement; dispose(): void };

// Short floating notes, newest last. `drawToast` draws each toast's look; the
// core marks its root with `data-tone` and `role="status"`, fades it in, and
// after `TOAST_MS` (`TOAST_ACTION_MS` with an action), or on a click on a
// button inside it, disposes the draw and removes the root, once. A draw that
// throws is logged and shows no toast.
export function createToasts(
  layer: HTMLElement,
  timers: Timers,
  drawToast: DrawToast,
  log: (message: string) => void,
): { show(text: string, tone: ToastTone, action?: ToastAction): void } {
  return {
    show(text, tone, action) {
      const input: ToastInput =
        action === undefined ? { text, tone } : { text, tone, action };
      let drawn: ReturnType<DrawToast>;
      try {
        drawn = drawToast(layer, input);
      } catch (error) {
        log(`toast "${text}" failed to draw: ${errorText(error)}`);
        return;
      }
      const root = drawn.element;
      root.dataset.tone = tone;
      root.setAttribute('role', 'status');
      root.hidden = true;
      openFloatingPanel(root);
      let removed = false;
      const remove = () => {
        removed = true;
        try {
          drawn.dispose();
        } finally {
          root.remove();
        }
      };
      const handle = timers.set(
        remove,
        action === undefined ? TOAST_MS : TOAST_ACTION_MS,
      );
      root.addEventListener('click', (event) => {
        const button = (event.target as Element).closest('button');
        const isOwnButton = button !== null && root.contains(button);
        if (isOwnButton && !removed) {
          timers.clear(handle);
          remove();
        }
      });
    },
  };
}
