import { type Files, readIfPresent } from '../../../contracts/files';
import { isJsonObject, isWholeNumber } from '../../../shared/json';
import { createSerialQueue } from '../../../shared/serial-queue';
import {
  type CardId,
  cardRefOf,
  EMPTY_MANAGERS_STATE,
  type EndedManager,
  type ManagersState,
} from '../contract';

export const MANAGERS_FILE = 'managers.json';

// Worker row id → the ids of the cards it is linked to, in link order.
export type CardsRecord = Readonly<Record<string, readonly CardId[]>>;

// Ledger name → the `seq` of the last renumber the app applied to its links.
export type RenamedSeqRecord = Readonly<Record<string, number>>;

// One plan row's resets: the latest `resetsAt` seen for it and the latest of its resets handled, epoch ms, each null
// before the first.
export interface RowResets {
  ahead: number | null;
  sent: number | null;
}

// Profile name → plan row `kind` → that row's resets.
export type ResetsRecord = Readonly<
  Record<string, Readonly<Record<string, RowResets>>>
>;

// Every write puts the held state, card links, renumber seqs and resets in the file whole, after every earlier write
// has settled. Before a good `load` or a `save` the store holds no state, and `saveCards`, `saveRenamedSeq` and
// `saveResets` write nothing and hold their value only until a `load` replaces it: the store never writes a file whose
// managers it has not read.
export interface ManagersStore {
  // The saved state; the empty state when the file is missing. Rejects, naming the file, when it holds anything but a
  // managers state. Drops, without error, each link to a row that is no manager and each link of a manager row. A file
  // saved before ended managers reads none; a key the state does not hold, such as an earlier run's `notifications` or
  // the retired `workerRules` of a manager or an ended manager, whatever its type, is ignored. A good load also holds
  // the file's card links, renumber seqs and resets, each `{}` when missing, an entry that does not read dropped.
  load(): Promise<ManagersState>;
  save(state: ManagersState): Promise<void>;
  // What the last good `load` read or the last `saveCards` was given; `{}` before either.
  loadedCards(): CardsRecord;
  saveCards(cards: CardsRecord): Promise<void>;
  // What the last good `load` read or the last `saveRenamedSeq` was given; `{}` before either.
  loadedRenamedSeq(): RenamedSeqRecord;
  saveRenamedSeq(seqs: RenamedSeqRecord): Promise<void>;
  // What the last good `load` read or the last `saveResets` was given; `{}` before either.
  loadedResets(): ResetsRecord;
  saveResets(resets: ResetsRecord): Promise<void>;
  // Resolves once every write asked so far has settled.
  settled(): Promise<void>;
}

// The file as saved: a file written before ended managers has none; `cards`, `renamedSeq` and `resets` are read entry
// by entry.
interface SavedState {
  managers: Record<string, { answersForms: boolean }>;
  workers: Record<string, string>;
  ended?: Record<string, EndedManager>;
  cards?: unknown;
  renamedSeq?: unknown;
  resets?: unknown;
}

// What a good load holds.
interface LoadedFile {
  state: ManagersState;
  cards: CardsRecord;
  renamedSeq: RenamedSeqRecord;
  resets: ResetsRecord;
}

const EMPTY_FILE: LoadedFile = {
  state: EMPTY_MANAGERS_STATE,
  cards: {},
  renamedSeq: {},
  resets: {},
};

function isManagerEntry(value: unknown): boolean {
  return isJsonObject(value) && typeof value.answersForms === 'boolean';
}

function isEndedEntry(value: unknown): boolean {
  if (!isJsonObject(value)) {
    return false;
  }
  const isTextOrNull = (text: unknown) =>
    text === null || typeof text === 'string';
  const hasWorkers =
    Array.isArray(value.workers) &&
    value.workers.every((workerId) => typeof workerId === 'string');
  return (
    typeof value.title === 'string' &&
    isTextOrNull(value.hostSessionId) &&
    isTextOrNull(value.profile) &&
    typeof value.answersForms === 'boolean' &&
    hasWorkers &&
    typeof value.endedAt === 'string' &&
    !Number.isNaN(Date.parse(value.endedAt))
  );
}

function isSavedState(value: unknown): value is SavedState {
  if (!isJsonObject(value)) {
    return false;
  }
  const { managers, workers, ended } = value;
  const hasManagers =
    isJsonObject(managers) && Object.values(managers).every(isManagerEntry);
  const hasWorkers =
    isJsonObject(workers) &&
    Object.values(workers).every((managerId) => typeof managerId === 'string');
  const hasEndedOrNone =
    ended === undefined ||
    (isJsonObject(ended) && Object.values(ended).every(isEndedEntry));
  return hasManagers && hasWorkers && hasEndedOrNone;
}

// The ended manager's fields alone, any other key it was saved with dropped.
function endedFields(saved: EndedManager): EndedManager {
  const { title, hostSessionId, profile, answersForms, workers, endedAt } =
    saved;
  return { title, hostSessionId, profile, answersForms, workers, endedAt };
}

// The saved state with only `answersForms` on each manager, only links from a non-manager row to a manager, and the
// ended managers as saved, with only their own fields.
function withValidLinks(saved: SavedState): ManagersState {
  const managers = Object.fromEntries(
    Object.entries(saved.managers).map(([managerId, { answersForms }]) => [
      managerId,
      { answersForms },
    ]),
  );
  const ended = Object.fromEntries(
    Object.entries(saved.ended ?? {}).map(([rowId, entry]) => [
      rowId,
      endedFields(entry),
    ]),
  );
  const workers = Object.fromEntries(
    Object.entries(saved.workers).filter(
      ([workerId, managerId]) =>
        Object.hasOwn(managers, managerId) &&
        !Object.hasOwn(managers, workerId),
    ),
  );
  return { managers, workers, ended };
}

function isCardList(value: unknown): value is CardId[] {
  return (
    Array.isArray(value) &&
    value.every((card) => typeof card === 'string' && cardRefOf(card) !== null)
  );
}

// The saved card links whose value is a list of card ids; `{}` for anything but an object.
function cardsOf(saved: unknown): CardsRecord {
  if (!isJsonObject(saved)) {
    return {};
  }
  return Object.fromEntries(
    Object.entries(saved).filter((entry): entry is [string, CardId[]] =>
      isCardList(entry[1]),
    ),
  );
}

// The saved renumber seqs whose value is a whole number; `{}` for anything but an object.
function renamedSeqOf(saved: unknown): RenamedSeqRecord {
  if (!isJsonObject(saved)) {
    return {};
  }
  return Object.fromEntries(
    Object.entries(saved).filter((entry): entry is [string, number] =>
      isWholeNumber(entry[1]),
    ),
  );
}

function isRowResets(value: unknown): value is RowResets {
  const isTimeOrNull = (at: unknown) => at === null || isWholeNumber(at);
  return (
    isJsonObject(value) && isTimeOrNull(value.ahead) && isTimeOrNull(value.sent)
  );
}

// The row's `ahead` and `sent` alone, any other key it was saved with dropped.
function rowResetsFields({ ahead, sent }: RowResets): RowResets {
  return { ahead, sent };
}

// The saved resets of each profile that is an object, each row kept whose value reads; `{}` for anything but an object.
function resetsOf(saved: unknown): ResetsRecord {
  if (!isJsonObject(saved)) {
    return {};
  }
  return Object.fromEntries(
    Object.entries(saved)
      .filter((entry): entry is [string, Record<string, unknown>] =>
        isJsonObject(entry[1]),
      )
      .map(([profile, rows]) => [
        profile,
        Object.fromEntries(
          Object.entries(rows)
            .filter((entry): entry is [string, RowResets] =>
              isRowResets(entry[1]),
            )
            .map(([kind, row]) => [kind, rowResetsFields(row)]),
        ),
      ]),
  );
}

function parseFile(text: string): LoadedFile {
  const unreadable = new Error(`${MANAGERS_FILE} is not a managers state`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw unreadable;
  }
  if (!isSavedState(parsed)) {
    throw unreadable;
  }
  return {
    state: withValidLinks(parsed),
    cards: cardsOf(parsed.cards),
    renamedSeq: renamedSeqOf(parsed.renamedSeq),
    resets: resetsOf(parsed.resets),
  };
}

// The managers, links, ended managers, card links, renumber seqs and resets in `managers.json` in the plugin's data folder,
// written by one writer, the main part. A file `load` cannot read is the user's state: the part saves nothing after
// such a load.
export function createManagersStore(data: Files): ManagersStore {
  const writes = createSerialQueue();
  // The state the last good `load` read or the last `save` was given; null before either.
  let held: ManagersState | null = null;
  let cards: CardsRecord = {};
  let renamedSeq: RenamedSeqRecord = {};
  let resets: ResetsRecord = {};

  const writeHeld = (): Promise<void> => {
    if (held === null) {
      return Promise.resolve();
    }
    const text = JSON.stringify(
      {
        managers: held.managers,
        workers: held.workers,
        ended: held.ended,
        cards,
        renamedSeq,
        resets,
      },
      null,
      2,
    );
    return writes.run(() => data.write(MANAGERS_FILE, text));
  };

  return {
    async load() {
      const text = await readIfPresent(data, MANAGERS_FILE);
      const loaded = text === null ? EMPTY_FILE : parseFile(text);
      held = loaded.state;
      cards = loaded.cards;
      renamedSeq = loaded.renamedSeq;
      resets = loaded.resets;
      return loaded.state;
    },
    save(state) {
      held = state;
      return writeHeld();
    },
    loadedCards: () => cards,
    saveCards(next) {
      cards = next;
      return writeHeld();
    },
    loadedRenamedSeq: () => renamedSeq,
    saveRenamedSeq(next) {
      renamedSeq = next;
      return writeHeld();
    },
    loadedResets: () => resets,
    saveResets(next) {
      resets = next;
      return writeHeld();
    },
    settled: () => writes.settled(),
  };
}
