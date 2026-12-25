import type { PluginLog } from '../../../contracts/log';
import type { FenceContribution } from '../../../contracts/markdown';
import type { VisualFrames } from '../../../contracts/visual-frames';
import { callEach } from '../../../shared/call-each';
import { errorText } from '../../../shared/error-text';
import { pagePathOf } from '../../../shared/page-block';
import type { PageRead } from '../../../contracts/page-file';
import { element } from '../../../shared/page/dom';
import {
  type Drawn,
  openFrameSlot,
  type VisualParts,
} from './layout/visual-parts';
import type { VisualRegistry } from './visual-registry';
import { marksWide } from '../../../shared/visual-width-mark';
import { setWide, toggleWidth } from './visual-width';

// `readPage` reads the page file at a path as written. `expand` is what a
// visual's expand control runs with its source.
export interface HtmlFenceDeps {
  frames: VisualFrames;
  parts: VisualParts;
  registry: VisualRegistry;
  log: PluginLog;
  readPage(path: string): Promise<PageRead>;
  expand(source: string): void;
}

// `contribution` is the live `html` fence: each view is a `div.visual-host`
// holding the `card` part while its block is open, and once it is closed the
// `visual` part around a frame opened on its source, its host held in the
// registry under that source until the view's dispose, logged as
// `visual mounted: <title>`. A closed view opens wide when its source carries
// the agent's wide mark, and its widen control flips it. A closed block whose
// only line is a page file's full path keeps the `card` part while the file is
// read, then is a visual of the page it held, as if the block held that page,
// or the `error` part when it cannot be shown, logged as
// `page not shown: <path>: <problem>`; each mount reads the file again, and a
// mounted view never does. `redraw` draws every
// live view's part again with the layouts last set, moving each view's frame
// into the new part: it stays loaded only when its host is in the document and
// the part places it in an element already there. `dispose` disposes every live view; a view's second
// `dispose` does nothing, so its markdown owner may still call it.
export interface HtmlFence {
  contribution: FenceContribution;
  redraw(): void;
  dispose(): void;
}

// One mounted view: its host, the part drawn in it now, and how to draw that
// part again.
interface LiveView {
  host: HTMLElement;
  drawn: Drawn;
  draw(host: HTMLElement): Drawn;
  dispose(): void;
}

// What a view draws in its host, and what its dispose lets go.
interface ViewContent {
  draw(host: HTMLElement): Drawn;
  dispose(): void;
}

const TITLE = /<title[^>]*>([\s\S]*?)<\/title>/i;

export function createHtmlFence(deps: HtmlFenceDeps): HtmlFence {
  const views = new Set<LiveView>();

  // A live view of `content` in `host`. `replace` draws other content in its
  // place while the view is live, and does nothing after its dispose.
  const mountView = (host: HTMLElement, content: ViewContent) => {
    let shown = content;
    const view: LiveView = {
      host,
      drawn: content.draw(host),
      draw: (into) => shown.draw(into),
      dispose() {
        if (views.delete(view)) {
          callEach<() => void>(
            [() => view.drawn.dispose(), () => shown.dispose()],
            (step) => step(),
          );
        }
      },
    };
    views.add(view);
    return {
      element: host,
      dispose: view.dispose,
      replace(next: () => ViewContent) {
        if (views.has(view)) {
          shown = next();
          redrawView(view);
        }
      },
    };
  };

  const card = (): ViewContent => ({
    draw: (into) => deps.parts.card(into),
    dispose: () => undefined,
  });

  // The visual of the page `html` in `host`, its frame opened and its source
  // held in the registry.
  const visual = (host: HTMLElement, html: string): ViewContent => {
    const { frame, slot } = openFrameSlot(deps.frames, html);
    const registered = deps.registry.add(host, html);
    setWide(host, marksWide(html));
    deps.log(`visual mounted: ${visualTitle(html)}`);
    return {
      draw: (into) =>
        deps.parts.visual(into, slot, {
          expand: () => deps.expand(html),
          widen: () => toggleWidth(host, deps.log),
        }),
      dispose() {
        registered.dispose();
        frame.dispose();
      },
    };
  };

  const notShown = (path: string, problem: string): ViewContent => {
    deps.log(`page not shown: ${path}: ${problem}`);
    return {
      draw: (into) => deps.parts.error(into, { path, problem }),
      dispose: () => undefined,
    };
  };

  const mountPageFile = (host: HTMLElement, path: string) => {
    const view = mountView(host, card());
    deps.readPage(path).then(
      (read) =>
        view.replace(() =>
          'html' in read
            ? visual(host, read.html)
            : notShown(path, read.problem),
        ),
      (error: unknown) =>
        view.replace(() =>
          notShown(path, `cannot be read (${errorText(error)})`),
        ),
    );
    return view;
  };

  return {
    contribution: {
      language: 'html',
      live: true,
      mount(source, closed) {
        const host = element('div', 'visual-host');
        if (!closed) {
          return mountView(host, card());
        }
        const path = pagePathOf(source);
        return path === null
          ? mountView(host, visual(host, source))
          : mountPageFile(host, path);
      },
    },
    redraw() {
      callEach([...views], redrawView);
    },
    dispose() {
      callEach([...views], (view) => view.dispose());
    },
  };
}

function redrawView(view: LiveView): void {
  const next = view.draw(view.host);
  const last = view.drawn;
  view.drawn = next;
  last.dispose();
}

// The trimmed text of `source`'s first `<title>`, `untitled` when it has none
// or it is blank.
function visualTitle(source: string): string {
  const title = TITLE.exec(source)?.[1].trim() ?? '';
  return title === '' ? 'untitled' : title;
}
