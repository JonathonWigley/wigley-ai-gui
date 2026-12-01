import {
  createBaseKit,
  type OwnerKitServices,
  ownerBaseKitDeps,
} from '../../../../shared/page/layout-host/base-kit';
import type { RollbackDeps } from '../../../../shared/page/layout-host/draw-part';
import type { FactoryKit } from '../../layouts/layout';
import { factoryManifest } from '../../manifest';

// The base scopes the view sets; the confirm and box scopes are pushed over
// them.
export type FactoryBaseScope = 'overview' | 'walk' | 'summary' | 'sheet';

// The scopes a part's keys fire in: a base scope, or the pushed confirm
// sheet's.
export type FactoryKitScope = FactoryBaseScope | 'confirm';

// The kit one part draw builds with, its keys in `factory.<scope>`. Each key
// anchor it names is recorded through `rollback`, so the draw's dispose
// disposes it.
export function createFactoryKit(
  services: OwnerKitServices,
  scope: FactoryKitScope,
  rollback: RollbackDeps,
): FactoryKit {
  return createBaseKit(
    ownerBaseKitDeps(factoryManifest, services, scope, rollback),
  );
}
