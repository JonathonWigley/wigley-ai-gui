import type { PluginLog } from '../../../../contracts/log';
import type { ShownLayouts } from '../../../../contracts/plugin';
import type { OwnerKitServices } from '../../../../shared/page/layout-host/base-kit';
import type { RollbackDeps } from '../../../../shared/page/layout-host/draw-part';
import { createLayoutParts } from '../../../../shared/page/layout-host/layout-parts';
import type {
  CardInput,
  CompareInput,
  CompleteLayout,
  ErrorInput,
  Layout,
  LensInput,
  PreviewInput,
  TourInput,
  WalkInput,
} from '../../layouts/layout';
import { explainManifest } from '../../manifest';
import type { FenceDrawn, FenceViews } from '../fence-view';
import {
  createExplainBaseKit,
  createExplainKit,
  type SharedPartDraw,
} from './explain-kit';

// A drawn part. `dispose` removes the element and disposes every anchor the
// part and the shared parts nested in it named.
export interface Drawn {
  element: HTMLElement;
  dispose(): void;
}

export interface ExplainPartsDeps {
  defaultLayout: CompleteLayout;
  kit: OwnerKitServices;
  log: PluginLog;
}

// Draws each explain part into `parent` with the layouts last set, `default`
// alone until the first `setLayouts`. Each part, the shared parts its kit
// draws included, picks its own layout and falls back to `default` on a
// throw. `setLayouts` only stores the set; the views draw again.
export interface ExplainParts {
  card(parent: HTMLElement, input: CardInput): Drawn;
  error(parent: HTMLElement, input: ErrorInput): Drawn;
  lens(parent: HTMLElement, input: LensInput): Drawn;
  compare(parent: HTMLElement, input: CompareInput): Drawn;
  walk(parent: HTMLElement, input: WalkInput): Drawn;
  tour(parent: HTMLElement, input: TourInput): Drawn;
  preview(parent: HTMLElement, input: PreviewInput): Drawn;
  setLayouts(shown: ShownLayouts<Layout>): void;
}

type PartName = keyof CompleteLayout;

export function createExplainParts(deps: ExplainPartsDeps): ExplainParts {
  const layoutParts = createLayoutParts<Layout, CompleteLayout>({
    owner: explainManifest.id,
    defaultLayout: deps.defaultLayout,
    log: deps.log,
  });

  // Draws `part` into `parent` with its own pick; `call` runs the builder
  // with a kit whose anchors `rollback` records.
  const draw = <P extends PartName>(
    part: P,
    parent: HTMLElement,
    call: (
      builder: CompleteLayout[P],
      slot: HTMLElement,
      rollback: RollbackDeps,
    ) => HTMLElement,
  ): Drawn => {
    const drawn = layoutParts.draw(part, parent, (builder, slot, rollback) => ({
      element: call(builder, slot, rollback),
    }));
    const element = drawn.built.element;
    return {
      element,
      dispose() {
        element.remove();
        drawn.dispose();
      },
    };
  };

  // Draws a part nested in another part's draw: its dispose joins the outer
  // draw's, so a rollback or a dispose of the outer part reaches it.
  const nested = <P extends PartName>(
    part: P,
    parent: HTMLElement,
    outer: RollbackDeps,
    call: (
      builder: CompleteLayout[P],
      slot: HTMLElement,
      rollback: RollbackDeps,
    ) => HTMLElement,
  ): HTMLElement => {
    const drawn = draw(part, parent, call);
    outer.recordAnchor(drawn);
    return drawn.element;
  };

  const baseKit = (rollback: RollbackDeps) =>
    createExplainBaseKit(deps.kit, rollback);

  const shared: SharedPartDraw = {
    text: (parent, input, outer) =>
      nested('text', parent, outer, (text, slot, rollback) =>
        text(slot, input, baseKit(rollback)),
      ),
    diagram: (parent, input, outer) =>
      nested('diagram', parent, outer, (diagram, slot, rollback) =>
        diagram(slot, input, baseKit(rollback)),
      ),
    image: (parent, input, outer) =>
      nested('image', parent, outer, (image, slot, rollback) =>
        image(slot, input, baseKit(rollback)),
      ),
    sources: (parent, input, outer) =>
      nested('sources', parent, outer, (sources, slot, rollback) =>
        sources(slot, input, baseKit(rollback)),
      ),
  };

  const explainKit = (rollback: RollbackDeps) =>
    createExplainKit(deps.kit, rollback, shared);

  return {
    card: (parent, input) =>
      draw('card', parent, (card, slot, rollback) =>
        card(slot, input, baseKit(rollback)),
      ),
    error: (parent, input) =>
      draw('error', parent, (error, slot, rollback) =>
        error(slot, input, baseKit(rollback)),
      ),
    lens: (parent, input) =>
      draw('lens', parent, (lens, slot, rollback) =>
        lens(slot, input, explainKit(rollback)),
      ),
    compare: (parent, input) =>
      draw('compare', parent, (compare, slot, rollback) =>
        compare(slot, input, explainKit(rollback)),
      ),
    walk: (parent, input) =>
      draw('walk', parent, (walk, slot, rollback) =>
        walk(slot, input, explainKit(rollback)),
      ),
    tour: (parent, input) =>
      draw('tour', parent, (tour, slot, rollback) =>
        tour(slot, input, explainKit(rollback)),
      ),
    preview: (parent, input) =>
      draw('preview', parent, (preview, slot, rollback) =>
        preview(slot, input, baseKit(rollback)),
      ),
    setLayouts: layoutParts.setLayouts,
  };
}

// The fence's drawing card and error view through `parts`: each draws its part
// into the host, and `redraw` draws it again in place with the layouts last
// set.
export function layoutViews(
  parts: ExplainParts,
): Pick<FenceViews, 'card' | 'error'> {
  return {
    card: (host, language) =>
      drawnInPlace(host, (parent) => parts.card(parent, { language })),
    error: (host, language, source, errors) =>
      drawnInPlace(host, (parent) =>
        parts.error(parent, {
          language,
          source,
          errors: errors.map(({ path, message }) => ({ path, message })),
        }),
      ),
  };
}

// `draw` run into `host`; `redraw` disposes the last draw and runs it again.
function drawnInPlace(
  host: HTMLElement,
  draw: (parent: HTMLElement) => Drawn,
): FenceDrawn {
  let drawn = draw(host);
  return {
    redraw() {
      drawn.dispose();
      drawn = draw(host);
    },
    dispose: () => drawn.dispose(),
  };
}
