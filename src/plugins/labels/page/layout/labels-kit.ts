import {
  createBaseKit,
  type OwnerKitServices,
  ownerBaseKitDeps,
} from '../../../../shared/page/layout-host/base-kit';
import type { RollbackDeps } from '../../../../shared/page/layout-host/draw-part';
import type { LabelsKit } from '../../layouts/layout';
import { labelsManifest } from '../../manifest';

// The base scopes the view sets, one per pane, the examples and judge panes
// taking `queue` and `read` while the Read row holds the cursor; the box scope
// is pushed over them.
export type LabelsBaseScope =
  | 'criteria'
  | 'examples'
  | 'judge'
  | 'queue'
  | 'read';

// The kit one part draw builds with, its keys in `labels.<scope>`. Each key
// anchor it names is recorded through `rollback`, so the draw's dispose
// disposes it.
export function createLabelsKit(
  services: OwnerKitServices,
  scope: LabelsBaseScope,
  rollback: RollbackDeps,
): LabelsKit {
  return createBaseKit(
    ownerBaseKitDeps(labelsManifest, services, scope, rollback),
  );
}
