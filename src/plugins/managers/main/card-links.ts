import type { PluginLog } from '../../../contracts/log';
import { errorText } from '../../../shared/error-text';
import { type CardId, type CardMove, cardRefOf } from '../contract';
import type { ManagersStore } from './managers-store';

// The app's record of which worker rows work which cards: row → card ids in link order, kept in `managers.json` and
// followed by the ledger's `card.rows` through `link` and `unlink` moves. A change saves the whole map and hands its
// moves to `apply`; neither failure throws, each is logged.
//
// `link` adds the cards the row does not hold yet, dropping each that is no card id with a log line. `forget` drops a
// row and unlinks each of its cards. `restore`, called once after the managers file loads and before the board's first
// read, merges the saved map under the current one, forgets each saved row `isOpenRow` rejects and links each kept
// saved row's cards again. `rename` puts each renumbered id in place of its old one; it moves nothing, since intake's
// renumber carried the links with the card. `rowsOf` lists every row holding the card, in the order rows were added.
export interface CardLinks {
  link(row: string, cards: readonly CardId[]): void;
  cardsOf(row: string): readonly CardId[];
  rowsOf(card: CardId): readonly string[];
  forget(row: string): void;
  restore(isOpenRow: (row: string) => boolean): void;
  rename(renamed: ReadonlyMap<CardId, CardId>): void;
}

export function createCardLinks(deps: {
  store: Pick<ManagersStore, 'loadedCards' | 'saveCards'>;
  apply(moves: readonly CardMove[]): Promise<void>;
  log: PluginLog;
}): CardLinks {
  const { store, log } = deps;
  const links = new Map<string, readonly CardId[]>();

  const logFailure = (error: unknown) => {
    log(`card links not saved: ${errorText(error)}`);
  };

  const save = () => {
    store.saveCards(Object.fromEntries(links)).catch(logFailure);
  };

  const send = (moves: readonly CardMove[]) => {
    if (moves.length > 0) {
      deps.apply(moves).catch(logFailure);
    }
  };

  return {
    link(row, cards) {
      const held = links.get(row) ?? [];
      const added: CardId[] = [];
      for (const card of cards) {
        if (cardRefOf(card) === null) {
          log(`card link skipped: ${card} is no card id`);
        } else if (!held.includes(card) && !added.includes(card)) {
          added.push(card);
        }
      }
      if (added.length === 0) {
        return;
      }
      links.set(row, [...held, ...added]);
      save();
      send(linksOf(row, added));
    },
    cardsOf: (row) => links.get(row) ?? [],
    rowsOf: (card) =>
      [...links]
        .filter(([, cards]) => cards.includes(card))
        .map(([row]) => row),
    forget(row) {
      const cards = links.get(row);
      if (cards === undefined) {
        return;
      }
      links.delete(row);
      save();
      send(unlinksOf(row, cards));
    },
    restore(isOpenRow) {
      const saved = Object.entries(store.loadedCards()).filter(
        ([row, cards]) => !links.has(row) && cards.length > 0,
      );
      const moves: CardMove[] = [];
      // A link made before the load is in no file the load read.
      let isFileBehind = links.size > 0;
      for (const [row, cards] of saved) {
        if (isOpenRow(row)) {
          links.set(row, cards);
          moves.push(...linksOf(row, cards));
        } else {
          isFileBehind = true;
          moves.push(...unlinksOf(row, cards));
        }
      }
      if (isFileBehind) {
        save();
      }
      send(moves);
    },
    rename(renamed) {
      let isAnyRenamed = false;
      for (const [row, cards] of links) {
        const next = renamedCards(cards, renamed);
        if (next !== null) {
          links.set(row, next);
          isAnyRenamed = true;
        }
      }
      if (isAnyRenamed) {
        save();
      }
    },
  };
}

function linksOf(row: string, cards: readonly CardId[]): CardMove[] {
  return cards.map((card): CardMove => ({ card, kind: 'link', row }));
}

function unlinksOf(row: string, cards: readonly CardId[]): CardMove[] {
  return cards.map((card): CardMove => ({ card, kind: 'unlink', row }));
}

// `cards` with each renamed id in its old one's place, dropped where `cards` already holds the new id; null when no
// card of `cards` was renamed.
function renamedCards(
  cards: readonly CardId[],
  renamed: ReadonlyMap<CardId, CardId>,
): CardId[] | null {
  if (!cards.some((card) => renamed.has(card))) {
    return null;
  }
  const next: CardId[] = [];
  for (const card of cards) {
    const to = renamed.get(card);
    const isOldOfHeldId = to !== undefined && cards.includes(to);
    const kept = to ?? card;
    if (!isOldOfHeldId && !next.includes(kept)) {
      next.push(kept);
    }
  }
  return next;
}
