import type { PluginLog } from '../../../contracts/log';
import type { PluginAreas, PushedScope } from '../../../contracts/plugin';
import { blurFocusedElement, element } from '../../../shared/page/dom';
import '../../../shared/page/ui/dialog.css';
import type { Drawn, ExplainParts } from './layout/explain-parts';
import './preview.css';

// The explain preview over the window: one sample of each format on the
// `preview` sheet. `toggle` opens it, or closes it while open; `close`, and the
// pushed scope's base changing, hide it and pop the scope; `redraw` draws the
// open sheet again with the layouts last set. `close` and `redraw` do nothing
// while it is closed.
export interface ExplainPreview {
  toggle(): void;
  close(): void;
  redraw(): void;
}

// `pushScope` pushes the preview's own scope; `sample` is the markdown the
// sheet draws.
export interface ExplainPreviewDeps {
  overlay: PluginAreas['overlay'];
  pushScope(): PushedScope;
  parts: Pick<ExplainParts, 'preview'>;
  sample(): Promise<string>;
  log: PluginLog;
}

// The open preview: its scope, and once its sample has arrived, the markdown
// and the sheet drawn from it.
interface OpenPreview {
  scope: PushedScope;
  shown: { markdown: string; drawn: Drawn } | null;
}

// A dialog-layer backdrop in the overlay, shown while open. Each open and
// close counts, so a sample that settles after its open was closed draws
// nothing, a reopen included.
export function createExplainPreview(deps: ExplainPreviewDeps): ExplainPreview {
  const { log } = deps;
  const backdrop = element('div', 'ui-scrim explain-preview');
  backdrop.hidden = true;
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  deps.overlay.contribute(backdrop);

  let openings = 0;
  let open: OpenPreview | null = null;

  const showSample = async (opened: OpenPreview, token: number) => {
    const markdown = await deps.sample();
    if (openings !== token) {
      return;
    }
    opened.shown = {
      markdown,
      drawn: deps.parts.preview(backdrop, { markdown }),
    };
    log('preview opened');
  };

  const preview: ExplainPreview = {
    toggle() {
      if (open !== null) {
        preview.close();
        return;
      }
      openings += 1;
      const token = openings;
      blurFocusedElement();
      const scope = deps.pushScope();
      const opened: OpenPreview = { scope, shown: null };
      scope.onBaseChanged(() => {
        if (open === opened) {
          preview.close();
        }
      });
      open = opened;
      backdrop.hidden = false;
      void showSample(opened, token);
    },
    close() {
      const held = open;
      if (held === null) {
        return;
      }
      openings += 1;
      open = null;
      held.shown?.drawn.dispose();
      backdrop.hidden = true;
      held.scope.pop();
      log('preview closed');
    },
    redraw() {
      const shown = open?.shown;
      if (shown === undefined || shown === null) {
        return;
      }
      const last = shown.drawn;
      shown.drawn = deps.parts.preview(backdrop, { markdown: shown.markdown });
      last.dispose();
    },
  };
  return preview;
}
