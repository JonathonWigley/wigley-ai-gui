import { describe, expect, it } from 'vitest';
import type { CardId, CardMove } from '../contract';
import { createCardLinks } from './card-links';
import type { CardsRecord } from './managers-store';

const flush = () => new Promise((settle) => setImmediate(settle));

const A = 'managers/I12';
const B = 'auri/I3';
const C = 'managers/I14';

// Card links over a store whose file holds `file`; each save and each apply is recorded, and `fail` makes them reject.
function setUp(file: CardsRecord = {}) {
  const saves: CardsRecord[] = [];
  const applied: (readonly CardMove[])[] = [];
  const logs: string[] = [];
  const fail = { save: null as Error | null, apply: null as Error | null };
  const links = createCardLinks({
    store: {
      loadedCards: () => file,
      saveCards: (cards) => {
        saves.push(cards);
        return fail.save === null
          ? Promise.resolve()
          : Promise.reject(fail.save);
      },
    },
    apply: (moves) => {
      applied.push(moves);
      return fail.apply === null
        ? Promise.resolve()
        : Promise.reject(fail.apply);
    },
    log: (line) => {
      logs.push(line);
    },
  });
  const forgetCalls = () => {
    saves.length = 0;
    applied.length = 0;
    logs.length = 0;
  };
  return { links, saves, applied, logs, fail, forgetCalls };
}

function link(card: CardId, row: string): CardMove {
  return { card, kind: 'link', row };
}

function unlink(card: CardId, row: string): CardMove {
  return { card, kind: 'unlink', row };
}

describe('card links', () => {
  it.each<{
    case: string;
    held: CardId[];
    cards: CardId[];
    saves: CardsRecord[];
    applied: CardMove[][];
  }>([
    {
      case: 'two new cards',
      held: [],
      cards: [A, B],
      saves: [{ w: [A, B] }],
      applied: [[link(A, 'w'), link(B, 'w')]],
    },
    {
      case: 'a held card and a new one',
      held: [A],
      cards: [A, B],
      saves: [{ w: [A, B] }],
      applied: [[link(B, 'w')]],
    },
    {
      case: 'only held cards',
      held: [A, B],
      cards: [B, A],
      saves: [],
      applied: [],
    },
  ])('link_SavesAndAppliesNewCards ($case)', (row) => {
    const { links, saves, applied, forgetCalls } = setUp();
    links.link('w', row.held);
    forgetCalls();

    links.link('w', row.cards);

    expect({ saves, applied }).toEqual({
      saves: row.saves,
      applied: row.applied,
    });
  });

  it('link_DropsBadIds', () => {
    const { links, saves, applied, logs, forgetCalls } = setUp();
    links.link('w', [A]);
    forgetCalls();

    links.link('w', [A, 'bad']);

    expect({ saves, applied, logs, cards: links.cardsOf('w') }).toEqual({
      saves: [],
      applied: [],
      logs: ['card link skipped: bad is no card id'],
      cards: [A],
    });
  });

  it.each<{
    case: string;
    held: CardId[];
    saves: CardsRecord[];
    applied: CardMove[][];
  }>([
    {
      case: 'a row with two cards',
      held: [A, B],
      saves: [{ v: [C] }],
      applied: [[unlink(A, 'w'), unlink(B, 'w')]],
    },
    { case: 'a row with none', held: [], saves: [], applied: [] },
  ])('forget_UnlinksEachCard ($case)', (row) => {
    const { links, saves, applied, forgetCalls } = setUp();
    links.link('v', [C]);
    links.link('w', row.held);
    forgetCalls();

    links.forget('w');

    expect({ saves, applied, cards: links.cardsOf('w') }).toEqual({
      saves: row.saves,
      applied: row.applied,
      cards: [],
    });
  });

  it.each<{
    case: string;
    current: CardsRecord;
    file: CardsRecord;
    open: string[];
    map: CardsRecord;
    saves: CardsRecord[];
    applied: CardMove[][];
  }>([
    {
      case: 'a current row keeps its cards over the file’s',
      current: { w: [A] },
      file: { w: [B] },
      open: ['w'],
      map: { w: [A] },
      saves: [{ w: [A] }],
      applied: [],
    },
    {
      case: 'a file row that is no open row is forgotten',
      current: {},
      file: { g: [A, B] },
      open: [],
      map: { g: [] },
      saves: [{}],
      applied: [[unlink(A, 'g'), unlink(B, 'g')]],
    },
    {
      case: 'a kept file row’s cards are linked again',
      current: {},
      file: { k: [A, B] },
      open: ['k'],
      map: { k: [A, B] },
      saves: [],
      applied: [[link(A, 'k'), link(B, 'k')]],
    },
    {
      case: 'kept and gone file rows beside a current one',
      current: { w: [C] },
      file: { k: [A], g: [B] },
      open: ['w', 'k'],
      map: { w: [C], k: [A], g: [] },
      saves: [{ w: [C], k: [A] }],
      applied: [[link(A, 'k'), unlink(B, 'g')]],
    },
  ])('restore_MergesUnderCurrentAndForgetsGoneRows ($case)', (row) => {
    const { links, saves, applied, forgetCalls } = setUp(row.file);
    for (const [held, cards] of Object.entries(row.current)) {
      links.link(held, cards);
    }
    forgetCalls();

    links.restore((each) => row.open.includes(each));

    const map = Object.fromEntries(
      Object.keys(row.map).map((each) => [each, links.cardsOf(each)]),
    );
    expect({ map, saves, applied }).toEqual({
      map: row.map,
      saves: row.saves,
      applied: row.applied,
    });
  });

  it('rowsOf_ListsEveryHolder', () => {
    const { links } = setUp();
    links.link('w1', [A]);
    links.link('w2', [B, A]);
    links.link('w3', [B]);

    const before = { a: links.rowsOf(A), b: links.rowsOf(B) };
    links.forget('w1');

    expect({ before, after: links.rowsOf(A), none: links.rowsOf(C) }).toEqual({
      before: { a: ['w1', 'w2'], b: ['w2', 'w3'] },
      after: ['w2'],
      none: [],
    });
  });

  it.each<{ case: string; fails: 'save' | 'apply' }>([
    { case: 'a rejected save', fails: 'save' },
    { case: 'a rejected apply', fails: 'apply' },
  ])('saveFailure_IsLogged ($case)', async ({ fails }) => {
    const { links, logs, fail } = setUp();
    fail[fails] = new Error('disk full');

    links.link('w', [A]);
    await flush();

    expect({ logs, cards: links.cardsOf('w') }).toEqual({
      logs: ['card links not saved: disk full'],
      cards: [A],
    });
  });

  it.each<{
    case: string;
    current: CardsRecord;
    renamed: [CardId, CardId][];
    map: CardsRecord;
    saves: number;
  }>([
    {
      case: 'two rows holding the old id',
      current: { w1: [A, B], w2: [A] },
      renamed: [[A, C]],
      map: { w1: [C, B], w2: [C] },
      saves: 1,
    },
    {
      case: 'a row holding both the old and the new id',
      current: { w: [A, B, C] },
      renamed: [[A, C]],
      map: { w: [B, C] },
      saves: 1,
    },
    {
      case: 'a map naming no linked card',
      current: { w: [B] },
      renamed: [[A, C]],
      map: { w: [B] },
      saves: 0,
    },
  ])('rename_RewritesLinkedIds ($case)', (row) => {
    const { links, saves, applied, forgetCalls } = setUp();
    for (const [held, cards] of Object.entries(row.current)) {
      links.link(held, cards);
    }
    forgetCalls();

    links.rename(new Map(row.renamed));

    const map = Object.fromEntries(
      Object.keys(row.map).map((each) => [each, links.cardsOf(each)]),
    );
    expect({ map, saves: saves.length, applied }).toEqual({
      map: row.map,
      saves: row.saves,
      applied: [],
    });
  });
});
