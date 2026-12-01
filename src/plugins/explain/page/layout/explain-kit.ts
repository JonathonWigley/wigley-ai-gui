import {
  createBaseKit,
  type OwnerKitServices,
  ownerBaseKitDeps,
} from '../../../../shared/page/layout-host/base-kit';
import type { RollbackDeps } from '../../../../shared/page/layout-host/draw-part';
import type { BaseKit } from '../../../../shared/page/layout-host/kit';
import type {
  DiagramInput,
  ExplainKit,
  ImageInput,
  SourcesInput,
  TextInput,
} from '../../layouts/layout';
import { explainManifest } from '../../manifest';

// The shared parts' draws, each nested in the part drawing it: its dispose
// joins `outer`, the outer part's rollback.
export interface SharedPartDraw {
  text(parent: HTMLElement, input: TextInput, outer: RollbackDeps): HTMLElement;
  diagram(
    parent: HTMLElement,
    input: DiagramInput,
    outer: RollbackDeps,
  ): HTMLElement;
  image(
    parent: HTMLElement,
    input: ImageInput,
    outer: RollbackDeps,
  ): HTMLElement;
  sources(
    parent: HTMLElement,
    input: SourcesInput,
    outer: RollbackDeps,
  ): HTMLElement;
}

// The base kit one draw builds with, its keys in no scope, since explain has
// none. Each anchor it names is recorded in `rollback`.
export function createExplainBaseKit(
  services: OwnerKitServices,
  rollback: RollbackDeps,
): BaseKit {
  return createBaseKit(
    ownerBaseKitDeps(explainManifest, services, null, rollback),
  );
}

// The kit one format part draw builds with: the base kit plus `text`,
// `diagram`, `image` and `sources`, each drawn through `shared` nested in this
// draw, so its dispose joins `rollback`.
export function createExplainKit(
  services: OwnerKitServices,
  rollback: RollbackDeps,
  shared: SharedPartDraw,
): ExplainKit {
  return {
    ...createExplainBaseKit(services, rollback),
    text(parent, text, className) {
      const drawn = shared.text(parent, text, rollback);
      if (className !== undefined && className !== '') {
        drawn.classList.add(...className.split(' ').filter(Boolean));
      }
      return drawn;
    },
    diagram: (parent, input) => shared.diagram(parent, input, rollback),
    image: (parent, input) => shared.image(parent, input, rollback),
    sources: (parent, input) => shared.sources(parent, input, rollback),
  };
}
