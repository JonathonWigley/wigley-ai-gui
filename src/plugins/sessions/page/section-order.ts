import type { UiState } from '../../../contracts/ui-state';

const SECTION_ORDERS_KEY = 'section-orders';

// The user's own order of the top rows of each side bar section that sets
// `reorderTopRows`, by section id: row ids, placed first in this order, the
// rows it holds no place for after them. Ids of rows not drawn now keep their
// place, so a row that comes back returns to it; `keepOnly` drops every id
// `isHeld` answers false for, saving only when it drops one.
export interface SectionOrders {
  orderOf(sectionId: string): readonly string[];
  keepOnly(isHeld: (rowId: string) => boolean): void;
  // Places row `rowId` before the `index`-th row of `shown` without it, `index`
  // clamped to that list; `shown` is the section's top rows as drawn, `rowId`
  // included. Every row of `shown` takes its drawn place in the saved order.
  place(
    sectionId: string,
    rowId: string,
    index: number,
    shown: readonly string[],
  ): void;
}

// The orders read once from `uiState`'s `section-orders`; any value but a
// record of string arrays reads as no orders and stays until the first change,
// and an entry that is not an array of strings reads as no order.
export function createSectionOrders(uiState: UiState): SectionOrders {
  let orders = readOrders(uiState.get(SECTION_ORDERS_KEY));
  return {
    orderOf: (sectionId) => orders[sectionId] ?? [],
    keepOnly(isHeld) {
      let isChanged = false;
      const kept: Record<string, string[]> = {};
      for (const [sectionId, order] of Object.entries(orders)) {
        kept[sectionId] = order.filter(isHeld);
        isChanged ||= kept[sectionId].length !== order.length;
      }
      if (isChanged) {
        orders = kept;
        uiState.set(SECTION_ORDERS_KEY, orders);
      }
    },
    place(sectionId, rowId, index, shown) {
      const others = shown.filter((id) => id !== rowId);
      const clamped = Math.min(Math.max(index, 0), others.length);
      const drawn = [
        ...others.slice(0, clamped),
        rowId,
        ...others.slice(clamped),
      ];
      orders = {
        ...orders,
        [sectionId]: mergedOrder(orders[sectionId] ?? [], drawn),
      };
      uiState.set(SECTION_ORDERS_KEY, orders);
    },
  };
}

// `saved` with the ids of `drawn` in `drawn`'s order, each saved id not drawn
// kept just after the drawn id it followed, the ids before every drawn one
// first.
function mergedOrder(
  saved: readonly string[],
  drawn: readonly string[],
): string[] {
  const isDrawn = new Set(drawn);
  const leading: string[] = [];
  const after = new Map<string, string[]>();
  let previous: string | null = null;
  for (const id of saved) {
    if (isDrawn.has(id)) {
      previous = id;
      continue;
    }
    if (previous === null) {
      leading.push(id);
    } else {
      after.set(previous, [...(after.get(previous) ?? []), id]);
    }
  }
  return [...leading, ...drawn.flatMap((id) => [id, ...(after.get(id) ?? [])])];
}

function readOrders(saved: unknown): Record<string, string[]> {
  if (typeof saved !== 'object' || saved === null || Array.isArray(saved)) {
    return {};
  }
  const orders: Record<string, string[]> = {};
  for (const [sectionId, order] of Object.entries(saved)) {
    if (
      Array.isArray(order) &&
      order.every((id): id is string => typeof id === 'string')
    ) {
      orders[sectionId] = order;
    }
  }
  return orders;
}
