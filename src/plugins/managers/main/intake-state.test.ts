import { describe, expect, it } from 'vitest';
import type { Initiative } from '../contract';
import {
  type LedgerRenumber,
  type LedgersRead,
  type LedgerShowRead,
  readLedgerShow,
  readLedgers,
} from './intake-state';

const HARNESS = {
  ledger: 'harness',
  kind: 'domain',
  manager_session: 'Harness',
  path: '/d/harness/intake.jsonl',
};

// An item as the tool prints it, with `fields` over the defaults.
function item(id: string, fields: Record<string, unknown> = {}) {
  return {
    id,
    received: '2026-12-01T00:00:00Z',
    source: 'chat',
    request: `Request ${id}`,
    route: 'worker',
    owner: null,
    state: 'routed',
    open: true,
    evidence: [],
    corrects: null,
    updated: '2026-12-02T10:00:00Z',
    ...fields,
  };
}

function showText(
  items: unknown,
  version: unknown = 2,
  ledger = 'harness',
  fields: Record<string, unknown> = {},
): string {
  return JSON.stringify({
    version,
    ledger,
    manager_session: 'Harness',
    items,
    ...fields,
  });
}

// The initiative of item `id` of `ledger`, its card id `<ledger>/<id>`, with `fields` over the defaults.
function initiative(
  id: string,
  fields: Partial<Initiative> = {},
  ledger = 'harness',
): Initiative {
  return {
    id: `${ledger}/${id}`,
    text: `Request ${id}`,
    title: null,
    state: 'routed',
    open: true,
    owner: null,
    waits: null,
    updated: '2026-12-02T10:00:00Z',
    rows: [],
    until: null,
    origin: null,
    closed: null,
    unrouted: false,
    ...fields,
  };
}

function shown(
  initiatives: Initiative[],
  skipped: string[] = [],
  ledger = 'harness',
  renamed: { renamed: LedgerRenumber[]; renamedUnread: boolean } = {
    renamed: [],
    renamedUnread: false,
  },
): LedgerShowRead {
  return {
    kind: 'ok',
    ledger,
    managerSession: 'Harness',
    initiatives,
    skipped,
    ...renamed,
  };
}

describe('readLedgers', () => {
  // Breaks if a kind is filtered here, a null manager session fails the read, a bad entry passes, the parent is
  // dropped, or a missing parent leaves the whole list unread.
  it.each<{ case: string; stdout: string; read: LedgersRead }>([
    {
      case: 'ok',
      stdout: JSON.stringify({
        version: 1,
        ledgers: [
          HARNESS,
          {
            ledger: 'row-7',
            kind: 'session',
            manager_session: null,
            path: '/s/row-7/intake.jsonl',
          },
        ],
      }),
      read: {
        kind: 'ok',
        ledgers: [
          {
            ledger: 'harness',
            kind: 'domain',
            managerSession: 'Harness',
            path: '/d/harness/intake.jsonl',
            parent: null,
          },
          {
            ledger: 'row-7',
            kind: 'session',
            managerSession: null,
            path: '/s/row-7/intake.jsonl',
            parent: null,
          },
        ],
      },
    },
    {
      case: 'parent read',
      stdout: JSON.stringify({
        version: 1,
        ledgers: [
          { ...HARNESS, parent: 'managers' },
          { ...HARNESS, ledger: 'managers', parent: null },
        ],
      }),
      read: {
        kind: 'ok',
        ledgers: [
          {
            ledger: 'harness',
            kind: 'domain',
            managerSession: 'Harness',
            path: '/d/harness/intake.jsonl',
            parent: 'managers',
          },
          {
            ledger: 'managers',
            kind: 'domain',
            managerSession: 'Harness',
            path: '/d/harness/intake.jsonl',
            parent: null,
          },
        ],
      },
    },
    {
      case: 'missing parent reads null',
      stdout: JSON.stringify({ version: 1, ledgers: [HARNESS] }),
      read: {
        kind: 'ok',
        ledgers: [
          {
            ledger: 'harness',
            kind: 'domain',
            managerSession: 'Harness',
            path: '/d/harness/intake.jsonl',
            parent: null,
          },
        ],
      },
    },
    {
      case: 'parent not a string is invalid',
      stdout: JSON.stringify({
        version: 1,
        ledgers: [{ ...HARNESS, parent: 7 }],
      }),
      read: {
        kind: 'invalid',
        reason: 'ledgers.0.parent is not a string or null',
      },
    },
    {
      case: 'version 2',
      stdout: JSON.stringify({ version: 2, ledgers: [HARNESS] }),
      read: { kind: 'unknownVersion', version: 2 },
    },
    {
      case: 'not JSON',
      stdout: '{"version": 1, "led',
      read: { kind: 'invalid', reason: 'not JSON' },
    },
    {
      case: 'ledgers missing',
      stdout: JSON.stringify({ version: 1 }),
      read: { kind: 'invalid', reason: 'ledgers is missing' },
    },
    {
      case: 'a ledger with no path',
      stdout: JSON.stringify({
        version: 1,
        ledgers: [HARNESS, { ...HARNESS, path: undefined }],
      }),
      read: { kind: 'invalid', reason: 'ledgers.1.path is missing' },
    },
  ])('readLedgers ($case)', ({ stdout, read }) => {
    expect(readLedgers(stdout)).toEqual(read);
  });
});

describe('readLedgerShow', () => {
  // Breaks if a bad item drops the whole ledger, `request` is not the text, an empty title or waits text is kept, or a
  // bad title or waits passes.
  it.each<{ case: string; stdout: string; read: LedgerShowRead }>([
    {
      case: 'ok',
      stdout: showText([
        item('I1', { state: 'done', open: false, owner: 'Fix login' }),
        item('I2', { state: 'in progress' }),
      ]),
      read: shown([
        initiative('I1', { state: 'done', open: false, owner: 'Fix login' }),
        initiative('I2', { state: 'in progress' }),
      ]),
    },
    {
      case: 'not JSON',
      stdout: 'Traceback (most recent call last):',
      read: { kind: 'invalid', reason: 'not JSON' },
    },
    {
      case: 'items missing',
      stdout: JSON.stringify({
        version: 2,
        ledger: 'harness',
        manager_session: 'Harness',
      }),
      read: { kind: 'invalid', reason: 'items is missing' },
    },
    {
      case: 'an unknown state word is skipped',
      stdout: showText([item('I1', { state: 'blocked' }), item('I2')]),
      read: shown(
        [initiative('I2')],
        [
          'items.0.state is not one of captured, new, routed, in progress, offered, parked, done, dropped, moved',
        ],
      ),
    },
    {
      case: 'empty owner is null',
      stdout: showText([item('I1', { owner: '' })]),
      read: shown([initiative('I1', { owner: null })]),
    },
    {
      case: 'a missing or non-string request is skipped',
      stdout: showText([
        item('I1', { request: undefined }),
        item('I2', { request: 7 }),
        item('I3'),
      ]),
      read: shown(
        [initiative('I3')],
        ['items.0.request is missing', 'items.1.request is not a string'],
      ),
    },
    {
      case: 'a missing or non-boolean open is skipped',
      stdout: showText([
        item('I1', { open: undefined }),
        item('I2', { open: 'yes' }),
        item('I3'),
      ]),
      read: shown(
        [initiative('I3')],
        ['items.0.open is missing', 'items.1.open is not a boolean'],
      ),
    },
    {
      case: 'a non-string owner is skipped',
      stdout: showText([item('I1', { owner: ['a'] }), item('I2')]),
      read: shown(
        [initiative('I2')],
        ['items.0.owner is not a string or null'],
      ),
    },
    {
      case: 'title and waits missing are null',
      stdout: showText([item('I1', { title: undefined, waits: undefined })]),
      read: shown([initiative('I1', { title: null, waits: null })]),
    },
    {
      case: 'a title is kept, an empty one is null',
      stdout: showText([
        item('I1', { title: 'Login fix' }),
        item('I2', { title: '' }),
      ]),
      read: shown([
        initiative('I1', { title: 'Login fix' }),
        initiative('I2', { title: null }),
      ]),
    },
    {
      case: 'a non-string title is skipped',
      stdout: showText([item('I1', { title: 7 }), item('I2')]),
      read: shown(
        [initiative('I2')],
        ['items.0.title is not a string or null'],
      ),
    },
    {
      case: 'each waits kind, with and without text',
      stdout: showText([
        item('I1', { waits: { kind: 'answer', text: 'Which branch' } }),
        item('I2', { waits: { kind: 'answer' } }),
        item('I3', { waits: { kind: 'review', text: 'The plan' } }),
        item('I4', { waits: { kind: 'review', text: null } }),
        item('I5', { waits: { kind: 'input', text: 'An API key' } }),
        item('I6', { waits: { kind: 'input', text: '' } }),
      ]),
      read: shown([
        initiative('I1', { waits: { kind: 'answer', text: 'Which branch' } }),
        initiative('I2', { waits: { kind: 'answer', text: null } }),
        initiative('I3', { waits: { kind: 'review', text: 'The plan' } }),
        initiative('I4', { waits: { kind: 'review', text: null } }),
        initiative('I5', { waits: { kind: 'input', text: 'An API key' } }),
        initiative('I6', { waits: { kind: 'input', text: null } }),
      ]),
    },
    {
      case: 'a bad waits is skipped',
      stdout: showText([
        item('I1', { waits: { kind: 'approve', text: null } }),
        item('I2', { waits: 'answer' }),
        item('I3', { waits: { kind: 'review', text: 3 } }),
        item('I4'),
      ]),
      read: shown(
        [initiative('I4')],
        [
          'items.0.waits.kind is not one of answer, review, input, pick, install',
          'items.1.waits is not an object or null',
          'items.2.waits.text is not a string or null',
        ],
      ),
    },
  ])('readLedgerShow ($case)', ({ stdout, read }) => {
    expect(readLedgerShow(stdout)).toEqual(read);
  });

  const managers = (
    items: unknown[],
    fields: Record<string, unknown> = {},
  ): string => showText(items, 2, 'managers', fields);
  const card = (id: string, fields: Partial<Initiative> = {}): Initiative =>
    initiative(id, fields, 'managers');
  const UNROUTED = { kind: 'input', text: 'Unrouted: x' } as const;

  // Breaks if the card id is not `<ledger>/<id>`, a version 1 show still reads, `unrouted` holds for any waits but the
  // route gate's or on an open card, a new field's default or bad value passes through, or a bad `renamed` drops the
  // items.
  it.each<{ case: string; stdout: string; read: LedgerShowRead }>([
    {
      case: 'captured with the unrouted waits',
      stdout: managers([
        item('I7', { state: 'captured', open: false, waits: UNROUTED }),
      ]),
      read: shown(
        [
          card('I7', {
            state: 'captured',
            open: false,
            waits: UNROUTED,
            unrouted: true,
          }),
        ],
        [],
        'managers',
      ),
    },
    {
      case: 'captured with other waits, or none, is not unrouted',
      stdout: managers([
        item('I7', {
          state: 'captured',
          open: false,
          waits: { kind: 'input', text: 'other' },
        }),
        item('I8', { state: 'captured', open: false }),
      ]),
      read: shown(
        [
          card('I7', {
            state: 'captured',
            open: false,
            waits: { kind: 'input', text: 'other' },
          }),
          card('I8', { state: 'captured', open: false }),
        ],
        [],
        'managers',
      ),
    },
    {
      case: 'the unrouted waits on an open card is not unrouted',
      stdout: managers([item('I7', { waits: UNROUTED })]),
      read: shown([card('I7', { waits: UNROUTED })], [], 'managers'),
    },
    {
      case: 'moved reads, not open',
      stdout: managers([item('I7', { state: 'moved', open: false })]),
      read: shown(
        [card('I7', { state: 'moved', open: false })],
        [],
        'managers',
      ),
    },
    {
      case: 'closed reads as epoch ms, missing as null',
      stdout: managers([
        item('I7', {
          state: 'done',
          open: false,
          closed: '2026-12-14T10:00:00Z',
        }),
        item('I8', { closed: null }),
      ]),
      read: shown(
        [
          card('I7', {
            state: 'done',
            open: false,
            closed: Date.UTC(2026, 11, 14, 10, 0, 0),
          }),
          card('I8'),
        ],
        [],
        'managers',
      ),
    },
    {
      case: 'offered waiting on a pick, with rows',
      stdout: managers([
        item('I7', {
          state: 'offered',
          waits: { kind: 'pick', text: 'now or backlog' },
          rows: ['w1', 'w2'],
        }),
      ]),
      read: shown(
        [
          card('I7', {
            state: 'offered',
            waits: { kind: 'pick', text: 'now or backlog' },
            rows: ['w1', 'w2'],
          }),
        ],
        [],
        'managers',
      ),
    },
    {
      case: 'parked until reset',
      stdout: managers([
        item('I7', { state: 'parked', open: false, until: 'reset' }),
      ]),
      read: shown(
        [card('I7', { state: 'parked', open: false, until: 'reset' })],
        [],
        'managers',
      ),
    },
    {
      case: 'relayed with its origin',
      stdout: managers([
        item('I7', {
          origin: { ledger: 'harness', id: 'harness/I3', words: 'do it' },
        }),
      ]),
      read: shown(
        [
          card('I7', {
            origin: { ledger: 'harness', id: 'harness/I3', words: 'do it' },
          }),
        ],
        [],
        'managers',
      ),
    },
    {
      case: 'missing rows, until and origin read as defaults',
      stdout: managers([
        item('I7', { rows: undefined, until: undefined, origin: undefined }),
      ]),
      read: shown([card('I7')], [], 'managers'),
    },
    {
      case: 'a bad closed, rows, until or origin is skipped',
      stdout: managers([
        item('I1', { rows: 'x' }),
        item('I2', { until: 'later' }),
        item('I3', { origin: { ledger: 1 } }),
        item('I4', { closed: 7 }),
        item('I5'),
      ]),
      read: shown(
        [card('I5')],
        [
          'items.0.rows is not an array of strings',
          'items.1.until is not "reset" or null',
          'items.2.origin is not an object of string ledger, id and words',
          'items.3.closed is not a time',
        ],
        'managers',
      ),
    },
    {
      case: 'version 1',
      stdout: showText([item('I7')], 1, 'managers'),
      read: { kind: 'unknownVersion', version: 1 },
    },
    {
      case: 'renamed kept',
      stdout: managers([item('I7')], {
        renamed: [{ seq: 3, from: 'I12', to: 'I14' }],
      }),
      read: shown([card('I7')], [], 'managers', {
        renamed: [{ seq: 3, from: 'I12', to: 'I14' }],
        renamedUnread: false,
      }),
    },
    {
      case: 'renamed missing reads none',
      stdout: managers([item('I7')]),
      read: shown([card('I7')], [], 'managers'),
    },
    {
      case: 'renamed not a list reads none, items still read',
      stdout: managers([item('I7')], { renamed: { I12: 'I14' } }),
      read: shown([card('I7')], [], 'managers', {
        renamed: [],
        renamedUnread: true,
      }),
    },
    {
      case: 'a renumber with a bad seq reads none, items still read',
      stdout: managers([item('I7')], {
        renamed: [{ seq: 'x', from: 'I12', to: 'I14' }],
      }),
      read: shown([card('I7')], [], 'managers', {
        renamed: [],
        renamedUnread: true,
      }),
    },
  ])('readLedgerShow_ReadsVersionTwo ($case)', ({ stdout, read }) => {
    expect(readLedgerShow(stdout)).toEqual(read);
  });
});
