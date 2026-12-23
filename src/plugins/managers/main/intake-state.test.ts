import { describe, expect, it } from 'vitest';
import type { Initiative, InitiativeWaits } from '../contract';
import { initiativeOf } from '../contract.test-support';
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
  version: unknown = 3,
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
  return initiativeOf({
    id: `${ledger}/${id}`,
    text: `Request ${id}`,
    open: true,
    route: 'worker',
    ...fields,
  });
}

// A line `intake show <ledger> --json` printed, its keys in the tool's order: I1 links two decisions, the second one
// ended since, I2 links none, and I3 is an item as a tool that links no decisions prints it.
const TOOL_LINE =
  '{"version": 3, "ledger": "managers", "manager_session": "Harness", "items": [' +
  '{"id": "I1", "received": "2026-12-23T07:17:49Z", "source": null, "request": "Request I1", "title": null, "route": "worker", "owner": null, "state": "routed", "waits": [], "rows": [], "until": null, "rank": null, "origin": null, "evidence": [], "decisions": ["managers/D54", "auri-engine/D70"], "corrects": null, "covers": null, "due": null, "when": null, "note": null, "verdict": null, "moved_from": null, "updated": "2026-12-02T10:00:00Z", "closed": null, "open": true, "captured": false}, ' +
  '{"id": "I2", "received": "2026-12-23T07:17:50Z", "source": null, "request": "Request I2", "title": null, "route": "worker", "owner": null, "state": "routed", "waits": [], "rows": [], "until": null, "rank": null, "origin": null, "evidence": [], "decisions": [], "corrects": null, "covers": null, "due": null, "when": null, "note": null, "verdict": null, "moved_from": null, "updated": "2026-12-02T10:00:00Z", "closed": null, "open": true, "captured": false}, ' +
  '{"id": "I3", "received": "2026-12-23T07:17:51Z", "source": null, "request": "Request I3", "title": null, "route": "worker", "owner": null, "state": "routed", "waits": [], "rows": [], "until": null, "rank": null, "origin": null, "evidence": [], "corrects": null, "covers": null, "due": null, "when": null, "note": null, "verdict": null, "moved_from": null, "updated": "2026-12-02T10:00:00Z", "closed": null, "open": true, "captured": false}' +
  '], "renamed": []}';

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
  // Breaks if a kind is filtered here, a null manager session fails the read, a bad entry passes, the parent or the
  // aliases are dropped, or a missing parent or aliases leaves the whole list unread.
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
            aliases: [],
          },
          {
            ledger: 'row-7',
            kind: 'session',
            managerSession: null,
            path: '/s/row-7/intake.jsonl',
            parent: null,
            aliases: [],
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
            aliases: [],
          },
          {
            ledger: 'managers',
            kind: 'domain',
            managerSession: 'Harness',
            path: '/d/harness/intake.jsonl',
            parent: null,
            aliases: [],
          },
        ],
      },
    },
    {
      case: 'missing parent reads null, missing aliases []',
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
            aliases: [],
          },
        ],
      },
    },
    {
      case: 'aliases read',
      stdout: JSON.stringify({
        version: 1,
        ledgers: [{ ...HARNESS, ledger: 'auri-engine', aliases: ['harness'] }],
      }),
      read: {
        kind: 'ok',
        ledgers: [
          {
            ledger: 'auri-engine',
            kind: 'domain',
            managerSession: 'Harness',
            path: '/d/harness/intake.jsonl',
            parent: null,
            aliases: ['harness'],
          },
        ],
      },
    },
    {
      case: 'aliases not a list is invalid',
      stdout: JSON.stringify({
        version: 1,
        ledgers: [{ ...HARNESS, aliases: 'harness' }],
      }),
      read: { kind: 'invalid', reason: 'ledgers.0.aliases is not a list' },
    },
    {
      case: 'an alias not a string is invalid',
      stdout: JSON.stringify({
        version: 1,
        ledgers: [{ ...HARNESS, aliases: [7] }],
      }),
      read: {
        kind: 'invalid',
        reason: 'ledgers.0.aliases.0 is not a string',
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
  // Breaks if a bad item drops the whole ledger, `request` is not the text, an empty title or waits text is kept, a
  // bad title or waits passes, the waits leave the tool's kind order, an unknown kind fails the item, or a second entry
  // of a kind replaces the first.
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
      case: 'a verdict reads with its at time, and a bad one skips its item',
      stdout: showText([
        item('I1', {
          verdict: {
            kind: 'disproved',
            measured: 'at most $19/wk',
            source: 'metrics/x/report.md item 1',
            at: '2026-12-20T09:00:00Z',
          },
        }),
        item('I2', {
          verdict: {
            kind: 'maybe',
            measured: 'x',
            source: 'y',
            at: '2026-12-20T09:00:00Z',
          },
        }),
        item('I3', { verdict: null }),
      ]),
      read: shown(
        [
          initiative('I1', {
            verdict: {
              kind: 'disproved',
              measured: 'at most $19/wk',
              source: 'metrics/x/report.md item 1',
              at: Date.parse('2026-12-20T09:00:00Z'),
            },
          }),
          initiative('I3'),
        ],
        [
          'items.1.verdict is not an object of a verdict kind, string measured and source, and an at time',
        ],
      ),
    },
    {
      case: 'not JSON',
      stdout: 'Traceback (most recent call last):',
      read: { kind: 'invalid', reason: 'not JSON' },
    },
    {
      case: 'items missing',
      stdout: JSON.stringify({
        version: 3,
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
      case: 'title missing is null',
      stdout: showText([item('I1', { title: undefined })]),
      read: shown([initiative('I1', { title: null })]),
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
      case: 'waits empty, null or missing read as none',
      stdout: showText([
        item('I1', { waits: [] }),
        item('I2', { waits: null }),
        item('I3', { waits: undefined }),
      ]),
      read: shown([initiative('I1'), initiative('I2'), initiative('I3')]),
    },
    {
      case: 'each waits kind, with and without text',
      stdout: showText([
        item('I1', { waits: [{ kind: 'answer', text: 'Which branch' }] }),
        item('I2', { waits: [{ kind: 'answer' }] }),
        item('I3', { waits: [{ kind: 'review', text: 'The plan' }] }),
        item('I4', { waits: [{ kind: 'review', text: null }] }),
        item('I5', { waits: [{ kind: 'input', text: 'An API key' }] }),
        item('I6', { waits: [{ kind: 'input', text: '' }] }),
        item('I7', { waits: [{ kind: 'install', text: 'Auri 1.80.0' }] }),
        item('I8', { waits: [{ kind: 'pick', text: null }] }),
      ]),
      read: shown([
        initiative('I1', { waits: [{ kind: 'answer', text: 'Which branch' }] }),
        initiative('I2', { waits: [{ kind: 'answer', text: null }] }),
        initiative('I3', { waits: [{ kind: 'review', text: 'The plan' }] }),
        initiative('I4', { waits: [{ kind: 'review', text: null }] }),
        initiative('I5', { waits: [{ kind: 'input', text: 'An API key' }] }),
        initiative('I6', { waits: [{ kind: 'input', text: null }] }),
        initiative('I7', { waits: [{ kind: 'install', text: 'Auri 1.80.0' }] }),
        initiative('I8', { waits: [{ kind: 'pick', text: null }] }),
      ]),
    },
    {
      case: 'waits printed out of kind order read back in kind order',
      stdout: showText([
        item('I1', {
          waits: [
            { kind: 'pick', text: null },
            { kind: 'review', text: 'plan ready' },
            { kind: 'answer', text: 'which look' },
          ],
        }),
      ]),
      read: shown([
        initiative('I1', {
          waits: [
            { kind: 'answer', text: 'which look' },
            { kind: 'review', text: 'plan ready' },
            { kind: 'pick', text: null },
          ],
        }),
      ]),
    },
    {
      case: 'an unknown waits kind is dropped, the item kept',
      stdout: showText([
        item('I1', {
          waits: [
            { kind: 'approve', text: 'x' },
            { kind: 'input', text: 'An API key' },
          ],
        }),
      ]),
      read: shown([
        initiative('I1', { waits: [{ kind: 'input', text: 'An API key' }] }),
      ]),
    },
    {
      case: 'a second entry of one kind is dropped, the first kept',
      stdout: showText([
        item('I1', {
          waits: [
            { kind: 'review', text: 'first' },
            { kind: 'answer', text: null },
            { kind: 'review', text: 'second' },
          ],
        }),
      ]),
      read: shown([
        initiative('I1', {
          waits: [
            { kind: 'answer', text: null },
            { kind: 'review', text: 'first' },
          ],
        }),
      ]),
    },
    {
      case: 'a bad waits is skipped',
      stdout: showText([
        item('I1', { waits: { kind: 'answer', text: null } }),
        item('I2', { waits: ['answer'] }),
        item('I3', { waits: [{ kind: 'review', text: 3 }] }),
        item('I4', { waits: [{ kind: 7, text: null }] }),
        item('I5'),
      ]),
      read: shown(
        [initiative('I5')],
        [
          'items.0.waits is not a list or null',
          'items.1.waits.0 is not an object',
          'items.2.waits.0.text is not a string or null',
          'items.3.waits.0.kind is not a string',
        ],
      ),
    },
    {
      case: 'every card field, a met and a dropped line, an unknown ask kind',
      stdout: showText([
        item('I5', {
          note: 'at x',
          goal: 'The goal',
          goal_met: null,
          plan: '/plans/a',
          done_when: [
            {
              line: 'L1',
              text: 'First',
              met: {
                evidence: 'proved',
                row: '7',
                at: '2026-12-23T17:06:11Z',
              },
              dropped: null,
            },
            { line: 'L2', text: 'Second', met: null, dropped: null },
            {
              line: 'L3',
              text: 'Third',
              met: null,
              dropped: { why: 'not needed', at: '2026-12-23T17:06:11Z' },
            },
          ],
          ask: { kind: 'mystery', target: 'the thing' },
          for: ['harness/I1'],
        }),
        item('I6', {
          note: null,
          goal: null,
          plan: null,
          done_when: [],
          ask: null,
          for: [],
        }),
      ]),
      read: shown([
        initiative('I5', {
          note: 'at x',
          goal: 'The goal',
          plan: '/plans/a',
          doneWhen: [
            {
              line: 'L1',
              text: 'First',
              met: { evidence: 'proved' },
              dropped: null,
            },
            { line: 'L2', text: 'Second', met: null, dropped: null },
            {
              line: 'L3',
              text: 'Third',
              met: null,
              dropped: { why: 'not needed' },
            },
          ],
          ask: { kind: 'mystery', target: 'the thing' },
          for: [{ id: 'harness/I1', name: null }],
        }),
        initiative('I6'),
      ]),
    },
    {
      case: 'a card field of the wrong shape skips its item',
      stdout: showText([
        item('I1', { note: 1 }),
        item('I2', { goal: 1 }),
        item('I3', { plan: 1 }),
        item('I4', { done_when: 'First' }),
        item('I6', {
          done_when: [{ line: 'L1', text: 'First', met: {}, dropped: null }],
        }),
        item('I7', { ask: { kind: 'install' } }),
        item('I8', { for: [1] }),
        item('I5'),
      ]),
      read: shown(
        [initiative('I5')],
        [
          'items.0.note is not a string or null',
          'items.1.goal is not a string or null',
          'items.2.plan is not a string or null',
          'items.3.done_when is not a list or null',
          'items.4.done_when.0.met.evidence is missing',
          'items.5.ask.target is missing',
          'items.6.for is not an array of strings',
        ],
      ),
    },
  ])('readLedgerShow ($case)', ({ stdout, read }) => {
    expect(readLedgerShow(stdout)).toEqual(read);
  });

  const managers = (
    items: unknown[],
    fields: Record<string, unknown> = {},
  ): string => showText(items, 3, 'managers', fields);
  const card = (id: string, fields: Partial<Initiative> = {}): Initiative =>
    initiative(id, fields, 'managers');
  const UNROUTED: InitiativeWaits = { kind: 'input', text: 'Unrouted: x' };
  const ANSWER: InitiativeWaits = { kind: 'answer', text: 'which look' };

  // Breaks if the card id is not `<ledger>/<id>`, a version 2 show still reads, `unrouted` holds for any waits but the
  // route gate's or on an open card, or misses the route gate's among other entries, a new field's default or bad value
  // passes through, or a bad `renamed` drops the items.
  it.each<{ case: string; stdout: string; read: LedgerShowRead }>([
    {
      case: 'captured with the unrouted waits',
      stdout: managers([
        item('I7', { state: 'captured', open: false, waits: [UNROUTED] }),
      ]),
      read: shown(
        [
          card('I7', {
            state: 'captured',
            open: false,
            waits: [UNROUTED],
            unrouted: true,
          }),
        ],
        [],
        'managers',
      ),
    },
    {
      case: 'captured with the unrouted waits after another kind',
      stdout: managers([
        item('I7', {
          state: 'captured',
          open: false,
          waits: [UNROUTED, ANSWER],
        }),
      ]),
      read: shown(
        [
          card('I7', {
            state: 'captured',
            open: false,
            waits: [ANSWER, UNROUTED],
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
          waits: [ANSWER, { kind: 'input', text: 'other' }],
        }),
        item('I8', { state: 'captured', open: false }),
      ]),
      read: shown(
        [
          card('I7', {
            state: 'captured',
            open: false,
            waits: [ANSWER, { kind: 'input', text: 'other' }],
          }),
          card('I8', { state: 'captured', open: false }),
        ],
        [],
        'managers',
      ),
    },
    {
      case: 'the unrouted waits on an open card is not unrouted',
      stdout: managers([item('I7', { waits: [UNROUTED] })]),
      read: shown([card('I7', { waits: [UNROUTED] })], [], 'managers'),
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
          waits: [{ kind: 'pick', text: 'now or backlog' }],
          rows: ['w1', 'w2'],
        }),
      ]),
      read: shown(
        [
          card('I7', {
            state: 'offered',
            waits: [{ kind: 'pick', text: 'now or backlog' }],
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
      case: 'a follow-up with its rank',
      stdout: managers([item('I7', { route: 'follow-up', rank: 2 })]),
      read: shown(
        [card('I7', { route: 'follow-up', rank: 2 })],
        [],
        'managers',
      ),
    },
    {
      case: 'a missing, null or empty route, or a missing rank, reads null',
      stdout: managers([
        item('I7', { route: undefined, rank: undefined }),
        item('I8', { route: null, rank: null }),
        item('I9', { route: '' }),
      ]),
      read: shown(
        [
          card('I7', { route: null }),
          card('I8', { route: null }),
          card('I9', { route: null }),
        ],
        [],
        'managers',
      ),
    },
    {
      case: 'a rank that is no positive whole number reads null',
      stdout: managers([
        item('I1', { rank: 0 }),
        item('I2', { rank: -1 }),
        item('I3', { rank: 1.5 }),
        item('I4', { rank: '2' }),
      ]),
      read: shown(
        [card('I1'), card('I2'), card('I3'), card('I4')],
        [],
        'managers',
      ),
    },
    {
      case: 'a route that is no string is skipped',
      stdout: managers([item('I1', { route: 3 }), item('I2')]),
      read: shown(
        [card('I2')],
        ['items.0.route is not a string or null'],
        'managers',
      ),
    },
    {
      case: 'a when and a due read as given',
      stdout: managers([
        item('I7', { when: 'after the build', due: '2026-12-20T00:00:00Z' }),
      ]),
      read: shown(
        [
          card('I7', {
            when: 'after the build',
            due: '2026-12-20T00:00:00Z',
          }),
        ],
        [],
        'managers',
      ),
    },
    {
      case: 'a null or missing when and due read null',
      stdout: managers([
        item('I7', { when: null, due: null }),
        item('I8', { when: undefined, due: undefined }),
      ]),
      read: shown([card('I7'), card('I8')], [], 'managers'),
    },
    {
      case: 'a when or due that is no string is skipped',
      stdout: managers([
        item('I1', { when: 3 }),
        item('I2', { due: true }),
        item('I3'),
      ]),
      read: shown(
        [card('I3')],
        [
          'items.0.when is not a string or null',
          'items.1.due is not a string or null',
        ],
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
      case: "the tool's own line",
      stdout: TOOL_LINE,
      read: shown(
        [
          card('I1', { decisions: ['managers/D54', 'auri-engine/D70'] }),
          card('I2'),
          card('I3'),
        ],
        [],
        'managers',
      ),
    },
    {
      case: 'linked decisions kept',
      stdout: managers([item('I7', { decisions: ['managers/D7'] })]),
      read: shown([card('I7', { decisions: ['managers/D7'] })], [], 'managers'),
    },
    {
      case: 'missing and null decisions read none',
      stdout: managers([
        item('I1', { decisions: undefined }),
        item('I2', { decisions: null }),
      ]),
      read: shown([card('I1'), card('I2')], [], 'managers'),
    },
    {
      case: 'decisions not an array of strings are skipped',
      stdout: managers([
        item('I1', { decisions: 'managers/D7' }),
        item('I2', { decisions: [7] }),
        item('I3'),
      ]),
      read: shown(
        [card('I3')],
        [
          'items.0.decisions is not an array of strings',
          'items.1.decisions is not an array of strings',
        ],
        'managers',
      ),
    },
    {
      case: 'null rows are skipped',
      stdout: managers([item('I1', { rows: null })]),
      read: shown([], ['items.0.rows is not an array of strings'], 'managers'),
    },
    {
      case: 'version 2',
      stdout: showText([item('I7')], 2, 'managers'),
      read: { kind: 'unknownVersion', version: 2 },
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
  ])('readLedgerShow_ReadsVersionThree ($case)', ({ stdout, read }) => {
    expect(readLedgerShow(stdout)).toEqual(read);
  });
});
