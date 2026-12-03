import { describe, expect, it } from 'vitest';
import type { Initiative } from '../contract';
import {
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
    evidence: [],
    corrects: null,
    updated: '2026-12-02T10:00:00Z',
    ...fields,
  };
}

function showText(items: unknown, version: unknown = 1): string {
  return JSON.stringify({
    version,
    ledger: 'harness',
    manager_session: 'Harness',
    items,
  });
}

function initiative(id: string, fields: Partial<Initiative> = {}): Initiative {
  return {
    id,
    text: `Request ${id}`,
    state: 'routed',
    owner: null,
    updated: '2026-12-02T10:00:00Z',
    ...fields,
  };
}

function shown(
  initiatives: Initiative[],
  skipped: string[] = [],
): LedgerShowRead {
  return {
    kind: 'ok',
    ledger: 'harness',
    managerSession: 'Harness',
    initiatives,
    skipped,
  };
}

describe('readLedgers', () => {
  // Breaks if a kind is filtered here, a null manager session fails the read, or a bad entry passes.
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
          },
          {
            ledger: 'row-7',
            kind: 'session',
            managerSession: null,
            path: '/s/row-7/intake.jsonl',
          },
        ],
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
  // Breaks if a bad item drops the whole ledger, or `request` is not the text.
  it.each<{ case: string; stdout: string; read: LedgerShowRead }>([
    {
      case: 'ok',
      stdout: showText([
        item('I1', { state: 'done', owner: 'Fix login' }),
        item('I2', { state: 'in progress' }),
      ]),
      read: shown([
        initiative('I1', { state: 'done', owner: 'Fix login' }),
        initiative('I2', { state: 'in progress' }),
      ]),
    },
    {
      case: 'version 2',
      stdout: showText([item('I1')], 2),
      read: { kind: 'unknownVersion', version: 2 },
    },
    {
      case: 'not JSON',
      stdout: 'Traceback (most recent call last):',
      read: { kind: 'invalid', reason: 'not JSON' },
    },
    {
      case: 'items missing',
      stdout: JSON.stringify({
        version: 1,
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
          'items.0.state is not one of new, routed, in progress, done, parked, dropped',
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
      case: 'a non-string owner is skipped',
      stdout: showText([item('I1', { owner: ['a'] }), item('I2')]),
      read: shown(
        [initiative('I2')],
        ['items.0.owner is not a string or null'],
      ),
    },
  ])('readLedgerShow ($case)', ({ stdout, read }) => {
    expect(readLedgerShow(stdout)).toEqual(read);
  });
});
