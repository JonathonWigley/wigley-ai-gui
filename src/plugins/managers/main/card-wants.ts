import type { PluginLog } from '../../../contracts/log';
import {
  type CardId,
  type CardMove,
  cardRefOf,
  type HeldWaits,
  HELD_WAITS_KINDS,
  type HeldWaitsKind,
  type Initiative,
  isHeldWaitsKind,
  isVerdictWaits,
} from '../contract';
import type { WantsRecord } from './managers-store';

// The parts that want waits on a card, the first wanting a kind giving its entry.
export const WAITS_SOURCES = [
  'managerForm',
  'workerForm',
  'stage',
  'routeGate',
] as const;
export type WaitsSource = (typeof WAITS_SOURCES)[number];

// Each source holds one waits want per card; the reads answer from the wants, never from a ledger read, and a ledger
// read's links reach the wants only through `takeLedgerLinks`.
export interface CardWants {
  link(row: string, cards: readonly CardId[]): void;
  // Links each open card to each of its `rows` that is a live worker of `managerRow`, as a launch link.
  takeLedgerLinks(
    managerRow: string,
    cards: readonly Pick<Initiative, 'id' | 'rows' | 'open'>[],
  ): void;
  forget(row: string): void;
  cardsOf(row: string): readonly CardId[];
  rowsOf(card: CardId): readonly string[];
  setWaits(source: WaitsSource, card: CardId, waits: HeldWaits | null): void;
  cardsWaitedBy(source: WaitsSource): readonly CardId[];
  restore(isOpenRow: (row: string) => boolean): void;
  rename(renamed: ReadonlyMap<CardId, CardId>): void;
}

// What a ledger read shows of a card that the wants compare against.
export type ReadCard = Pick<Initiative, 'rows' | 'waits'>;

// The wants with no writer: a change returns the cards it changed, an outcome's call whether the record changed.
export interface WantsState {
  link(row: string, cards: readonly CardId[]): CardId[];
  // `link` for links a ledger shows, skipping each card a pending unlink of `row` holds.
  takeLinks(row: string, cards: readonly CardId[]): CardId[];
  forget(row: string): CardId[];
  setWaits(
    source: WaitsSource,
    card: CardId,
    waits: HeldWaits | null,
  ): CardId[];
  restore(saved: WantsRecord, isOpenRow: (row: string) => boolean): CardId[];
  rename(renamed: ReadonlyMap<CardId, CardId>): boolean;
  cardsOf(row: string): readonly CardId[];
  rowsOf(card: CardId): readonly string[];
  cardsWaitedBy(source: WaitsSource): readonly CardId[];
  // Every card the wants name, in the order first named.
  cards(): CardId[];
  movesOf(card: CardId): CardMove[];
  // The pending unlink and clear moves of `card`, but no `answer` clear while `read` shows the answer a verdict set.
  endsOf(card: CardId, read: ReadCard | undefined): CardMove[];
  // With `clearsStrays`, also a clear of each held-kind entry `read` shows that no want names. While `read` shows the
  // answer a verdict set, which is intake's, no answer want or answer clear is sent.
  lacking(
    card: CardId,
    read: ReadCard | undefined,
    clearsStrays: boolean,
  ): CardMove[];
  // Drops each pending unlink and clear `read` shows done whose move `isSending` rejects.
  dropSettled(
    card: CardId,
    read: ReadCard | undefined,
    isSending: (move: CardMove) => boolean,
  ): boolean;
  // Drops the pending unlink or clear a written move settled; true when the record changed.
  settled(move: CardMove): boolean;
  // Drops the want behind a refused move; true when the record changed.
  refused(move: CardMove): boolean;
  record(): WantsRecord;
}

export function createWantsState(log: PluginLog): WantsState {
  const rows = new Map<string, readonly CardId[]>();
  const unlinks = new Map<string, readonly CardId[]>();
  const waits = new Map<CardId, Map<WaitsSource, HeldWaits>>();
  const clears = new Map<CardId, readonly HeldWaitsKind[]>();

  const rowsOf = (card: CardId) => holdersOf(rows, card);

  // The wanted entry of each held kind on `card`, in kind order: the first source's in `WAITS_SOURCES` order.
  const wantedOf = (card: CardId): HeldWaits[] => {
    const sources = waits.get(card);
    if (sources === undefined) {
      return [];
    }
    const bySource = WAITS_SOURCES.flatMap((source) => {
      const want = sources.get(source);
      return want === undefined ? [] : [want];
    });
    return HELD_WAITS_KINDS.flatMap((kind) =>
      bySource.filter((want) => want.kind === kind).slice(0, 1),
    );
  };

  // Ends every source's want of `kind` on `card` and its pending clear; true when either was held.
  const dropWaits = (card: CardId, kind: HeldWaitsKind): boolean => {
    const isClearDropped = removeFrom(clears, card, [kind]);
    const sources = waits.get(card);
    if (sources === undefined) {
      return isClearDropped;
    }
    const ending = WAITS_SOURCES.filter(
      (source) => sources.get(source)?.kind === kind,
    );
    for (const source of ending) {
      sources.delete(source);
    }
    if (sources.size === 0) {
      waits.delete(card);
    }
    return ending.length > 0 || isClearDropped;
  };

  const unlinksOf = (card: CardId): CardMove[] =>
    holdersOf(unlinks, card).map((row): CardMove => ({
      card,
      kind: 'unlink',
      row,
    }));

  const clearsOf = (card: CardId): CardMove[] =>
    (clears.get(card) ?? []).map((kind): CardMove => ({
      card,
      kind: 'clearWaits',
      clears: kind,
    }));

  const movesOf = (card: CardId): CardMove[] => [
    ...rowsOf(card).map((row): CardMove => ({ card, kind: 'link', row })),
    ...unlinksOf(card),
    ...wantedOf(card).map((want) => waitsMove(card, want)),
    ...clearsOf(card),
  ];

  const isWanted = (card: CardId, kind: HeldWaitsKind) =>
    wantedOf(card).some((want) => want.kind === kind);

  // The cards of `linked` that `row` does not hold, each once, in order; an id `cardRefOf` cannot read is logged.
  const newLinksOf = (row: string, linked: readonly CardId[]): CardId[] => {
    const held = rows.get(row) ?? [];
    const added: CardId[] = [];
    for (const card of linked) {
      if (cardRefOf(card) === null) {
        log(`card link skipped: ${card} is no card id`);
      } else if (!held.includes(card) && !added.includes(card)) {
        added.push(card);
      }
    }
    return added;
  };

  const cards = (): CardId[] => {
    const named = [
      ...[...rows.values()].flat(),
      ...[...unlinks.values()].flat(),
      ...waits.keys(),
      ...clears.keys(),
    ];
    return [...new Set(named)];
  };

  return {
    link(row, linked) {
      const added = newLinksOf(row, linked);
      if (added.length > 0) {
        rows.set(row, [...(rows.get(row) ?? []), ...added]);
        removeFrom(unlinks, row, added);
      }
      return added;
    },
    takeLinks(row, linked) {
      const unlinking = unlinks.get(row) ?? [];
      const added = newLinksOf(row, linked).filter(
        (card) => !unlinking.includes(card),
      );
      if (added.length > 0) {
        rows.set(row, [...(rows.get(row) ?? []), ...added]);
      }
      return added;
    },
    forget(row) {
      const held = rows.get(row) ?? [];
      rows.delete(row);
      addTo(unlinks, row, held);
      return [...held];
    },
    setWaits(source, card, given) {
      if (cardRefOf(card) === null) {
        log(`card waits skipped: ${card} is no card id`);
        return [];
      }
      const want = given === null ? null : normalisedWaits(given);
      const sources = waits.get(card) ?? new Map<WaitsSource, HeldWaits>();
      const held = sources.get(source);
      const isEqualWant =
        want !== null &&
        held !== undefined &&
        held.kind === want.kind &&
        held.text === want.text;
      const isNothingToEnd = want === null && held === undefined;
      if (isEqualWant || isNothingToEnd) {
        return [];
      }
      if (want === null) {
        sources.delete(source);
      } else {
        sources.set(source, { kind: want.kind, text: want.text });
      }
      if (sources.size === 0) {
        waits.delete(card);
      } else {
        waits.set(card, sources);
      }
      const isOldKindEnded = held !== undefined && held.kind !== want?.kind;
      if (isOldKindEnded && !isWanted(card, held.kind)) {
        addTo(clears, card, [held.kind]);
      }
      if (want !== null) {
        removeFrom(clears, card, [want.kind]);
      }
      return [card];
    },
    restore(saved, isOpenRow) {
      for (const [row, savedCards] of Object.entries(saved.rows)) {
        if (rows.has(row) || savedCards.length === 0) {
          continue;
        }
        if (isOpenRow(row)) {
          rows.set(row, [...savedCards]);
        } else {
          addTo(unlinks, row, savedCards);
        }
      }
      for (const [row, savedCards] of Object.entries(saved.unlinks)) {
        const linked = rows.get(row) ?? [];
        addTo(
          unlinks,
          row,
          savedCards.filter((card) => !linked.includes(card)),
        );
      }
      for (const [card, savedSources] of Object.entries(saved.waits)) {
        const sources = waits.get(card) ?? new Map<WaitsSource, HeldWaits>();
        for (const source of WAITS_SOURCES) {
          const want = savedSources[source];
          if (want !== undefined && !sources.has(source)) {
            sources.set(source, normalisedWaits(want));
          }
        }
        if (sources.size > 0) {
          waits.set(card, sources);
        }
      }
      for (const [card, kinds] of Object.entries(saved.clears)) {
        addTo(
          clears,
          card,
          kinds.filter((kind) => !isWanted(card, kind)),
        );
      }
      return cards();
    },
    rename(renamed) {
      const isRowsRenamed = renameLists(rows, renamed);
      const isUnlinksRenamed = renameLists(unlinks, renamed);
      const isWaitsRenamed = renameKeys(waits, renamed, mergedSources);
      const isClearsRenamed = renameKeys(clears, renamed, (into, from) => [
        ...new Set([...into, ...from]),
      ]);
      // oxlint-disable-next-line unicorn/no-useless-spread -- a snapshot: the body changes the collection while the loop runs
      for (const [card, kinds] of [...clears]) {
        removeFrom(
          clears,
          card,
          kinds.filter((kind) => isWanted(card, kind)),
        );
      }
      return (
        isRowsRenamed || isUnlinksRenamed || isWaitsRenamed || isClearsRenamed
      );
    },
    cardsOf: (row) => rows.get(row) ?? [],
    rowsOf,
    cardsWaitedBy: (source) =>
      [...waits]
        .filter(([, sources]) => sources.has(source))
        .map(([card]) => card),
    cards,
    movesOf,
    endsOf: (card, read) => [
      ...unlinksOf(card),
      ...clearsOf(card).filter(
        (move) =>
          move.kind !== 'clearWaits' || !isVerdictsAnswer(move.clears, read),
      ),
    ],
    lacking(card, read, clearsStrays) {
      if (read === undefined) {
        return movesOf(card);
      }
      const wanted = wantedOf(card);
      const pending = clears.get(card) ?? [];
      const strays = read.waits
        .filter((entry) => !isVerdictWaits(entry))
        .map(({ kind }) => kind)
        .filter(isHeldWaitsKind)
        .filter(
          (kind) =>
            clearsStrays &&
            !wanted.some((want) => want.kind === kind) &&
            !pending.includes(kind),
        );
      const lackedClears = [
        ...pending.filter(
          (kind) => readHoldsKind(read, kind) && !isVerdictsAnswer(kind, read),
        ),
        ...new Set(strays),
      ];
      return [
        ...rowsOf(card)
          .filter((row) => !read.rows.includes(row))
          .map((row): CardMove => ({ card, kind: 'link', row })),
        ...holdersOf(unlinks, card)
          .filter((row) => read.rows.includes(row))
          .map((row): CardMove => ({ card, kind: 'unlink', row })),
        ...wanted
          .filter(
            (want) =>
              !readHoldsWant(read, want) && !isVerdictsAnswer(want.kind, read),
          )
          .map((want) => waitsMove(card, want)),
        ...lackedClears.map((kind): CardMove => ({
          card,
          kind: 'clearWaits',
          clears: kind,
        })),
      ];
    },
    dropSettled(card, read, isSending) {
      if (read === undefined) {
        return false;
      }
      const doneUnlinks = holdersOf(unlinks, card).filter(
        (row) =>
          !read.rows.includes(row) && !isSending({ card, kind: 'unlink', row }),
      );
      const doneClears = (clears.get(card) ?? []).filter(
        (kind) =>
          !readHoldsKind(read, kind) &&
          !isSending({ card, kind: 'clearWaits', clears: kind }),
      );
      for (const row of doneUnlinks) {
        removeFrom(unlinks, row, [card]);
      }
      removeFrom(clears, card, doneClears);
      return doneUnlinks.length > 0 || doneClears.length > 0;
    },
    settled(move) {
      switch (move.kind) {
        case 'unlink':
          return removeFrom(unlinks, move.row, [move.card]);
        case 'clearWaits':
          return removeFrom(clears, move.card, [move.clears]);
        default:
          return false;
      }
    },
    refused(move) {
      switch (move.kind) {
        case 'link':
          return removeFrom(rows, move.row, [move.card]);
        case 'unlink':
          return removeFrom(unlinks, move.row, [move.card]);
        case 'clearWaits':
          return removeFrom(clears, move.card, [move.clears]);
        case 'waits':
          return dropWaits(move.card, move.waits.kind);
        default:
          return false;
      }
    },
    record() {
      return {
        rows: Object.fromEntries(rows),
        unlinks: Object.fromEntries(unlinks),
        waits: Object.fromEntries(
          [...waits].map(([card, sources]) => [
            card,
            Object.fromEntries(sources),
          ]),
        ),
        clears: Object.fromEntries(clears),
      };
    },
  };
}

// The waits as intake stores them: the text trimmed, an empty one null.
function normalisedWaits(want: HeldWaits): HeldWaits {
  const text = want.text?.trim() ?? '';
  return { kind: want.kind, text: text === '' ? null : text };
}

function waitsMove(card: CardId, want: HeldWaits): CardMove {
  return { card, kind: 'waits', waits: { kind: want.kind, text: want.text } };
}

// Whether `kind` is the `answer` a verdict set and `read` still shows: intake's until the user decides the card, so no
// want, pending clear or stray clear takes its place.
function isVerdictsAnswer(
  kind: HeldWaitsKind,
  read: ReadCard | undefined,
): boolean {
  return (
    kind === 'answer' && read !== undefined && read.waits.some(isVerdictWaits)
  );
}

function readHoldsKind(read: ReadCard, kind: HeldWaitsKind): boolean {
  return read.waits.some((entry) => entry.kind === kind);
}

function readHoldsWant(read: ReadCard, want: HeldWaits): boolean {
  return read.waits.some(
    (entry) => entry.kind === want.kind && entry.text === want.text,
  );
}

// Every key of `lists` whose list holds `item`, in key order.
function holdersOf<K, T>(lists: ReadonlyMap<K, readonly T[]>, item: T): K[] {
  return [...lists]
    .filter(([, items]) => items.includes(item))
    .map(([key]) => key);
}

function addTo<K, T>(
  lists: Map<K, readonly T[]>,
  key: K,
  items: readonly T[],
): void {
  const held = lists.get(key) ?? [];
  const added = [...new Set(items)].filter((item) => !held.includes(item));
  if (added.length > 0) {
    lists.set(key, [...held, ...added]);
  }
}

// Removes `items` from the list at `key`, the key with it once the list is empty; true when any was held.
function removeFrom<K, T>(
  lists: Map<K, readonly T[]>,
  key: K,
  items: readonly T[],
): boolean {
  const held = lists.get(key);
  if (held === undefined || !held.some((item) => items.includes(item))) {
    return false;
  }
  const kept = held.filter((item) => !items.includes(item));
  if (kept.length === 0) {
    lists.delete(key);
  } else {
    lists.set(key, kept);
  }
  return true;
}

// Puts each renamed card in its old one's place in every list; true when any list changed.
function renameLists<K>(
  lists: Map<K, readonly CardId[]>,
  renamed: ReadonlyMap<CardId, CardId>,
): boolean {
  let isAnyRenamed = false;
  for (const [key, cards] of lists) {
    const next = renamedCards(cards, renamed);
    if (next !== null) {
      lists.set(key, next);
      isAnyRenamed = true;
    }
  }
  return isAnyRenamed;
}

// `cards` with each renamed id in its old one's place, dropped where `cards` already holds the new id and keeps it;
// null when no card of `cards` was renamed.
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
    const isOldOfHeldId =
      to !== undefined && cards.includes(to) && !renamed.has(to);
    const kept = to ?? card;
    if (!isOldOfHeldId && !next.includes(kept)) {
      next.push(kept);
    }
  }
  return next;
}

// Moves each renamed card's value to its new id, merged into the value a kept card already holds there; true when any
// key moved.
function renameKeys<V>(
  values: Map<CardId, V>,
  renamed: ReadonlyMap<CardId, CardId>,
  merged: (into: V, from: V) => V,
): boolean {
  const moving = [...values].flatMap(([card, value]) => {
    const to = renamed.get(card);
    return to === undefined ? [] : [{ card, to, value }];
  });
  if (moving.length === 0) {
    return false;
  }
  for (const { card } of moving) {
    values.delete(card);
  }
  for (const { to, value } of moving) {
    const held = values.get(to);
    values.set(to, held === undefined ? value : merged(held, value));
  }
  return true;
}

// The sources of the card kept, each source `into` lacks taken from `from`.
function mergedSources(
  into: Map<WaitsSource, HeldWaits>,
  from: Map<WaitsSource, HeldWaits>,
): Map<WaitsSource, HeldWaits> {
  const sources = new Map(into);
  for (const [source, want] of from) {
    if (!sources.has(source)) {
      sources.set(source, want);
    }
  }
  return sources;
}
