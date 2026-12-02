import { describe, expect, it, vi } from 'vitest';
import type { KeyedSlotWriter } from '../../contracts/state';
import { createSlotStore } from '../../shared/state/slot-store';
import {
  followRows,
  type RowActivitySource,
  type SessionRow,
  sessionsRowsSlot,
  topActivity,
} from './contract';
import { sessionRow } from './contract.test-support';

function row(sessionId: string, hostSessionId: string | null): SessionRow {
  return sessionRow(sessionId, { label: sessionId, hostSessionId });
}

describe('followRows', () => {
  it.each<{
    name: string;
    change(rows: KeyedSlotWriter<SessionRow>): void;
    calls: string[];
  }>([
    {
      name: 'a new row',
      change: (rows) => rows.set('c', row('c', 'h-c')),
      calls: ['added c'],
    },
    {
      name: 'a title change',
      change: (rows) =>
        rows.set('a', {
          ...row('a', 'h-a'),
          titles: { user: 'New', agent: null, firstMessage: null },
        }),
      calls: [],
    },
    {
      name: 'a host change',
      change: (rows) => rows.set('a', row('a', 'h-new')),
      calls: ['hostChanged a h-new'],
    },
    {
      name: 'a delete',
      change: (rows) => rows.delete('a'),
      calls: ['removed a'],
    },
    {
      name: 'a delete and set',
      change: (rows) => {
        rows.delete('a');
        rows.set('a', row('a', 'h-a'));
      },
      calls: ['removed a', 'added a'],
    },
  ])('after the catch-up: $name', ({ change, calls }) => {
    const store = createSlotStore(() => undefined);
    const rows = store.publish(sessionsRowsSlot);
    rows.set('a', row('a', 'h-a'));
    rows.set('b', row('b', null));
    const heard: string[] = [];

    followRows(store.read(sessionsRowsSlot, 'test'), {
      added: ({ sessionId }) => heard.push(`added ${sessionId}`),
      removed: (sessionId) => heard.push(`removed ${sessionId}`),
      hostChanged: ({ sessionId, hostSessionId }) =>
        heard.push(`hostChanged ${sessionId} ${String(hostSessionId)}`),
    });

    expect(heard).toEqual(['added a', 'added b']);

    heard.length = 0;
    change(rows);

    expect(heard).toEqual(calls);
  });

  it('a throw from a catch-up added skips no row and leaves the follow live', () => {
    const store = createSlotStore(() => undefined);
    const rows = store.publish(sessionsRowsSlot);
    for (const sessionId of ['a', 'b', 'c']) {
      rows.set(sessionId, row(sessionId, `h-${sessionId}`));
    }
    const heard: string[] = [];

    expect(() =>
      followRows(store.read(sessionsRowsSlot, 'test'), {
        added({ sessionId }) {
          heard.push(sessionId);
          if (sessionId === 'b') {
            throw new Error('b failed');
          }
        },
      }),
    ).toThrow('b failed');
    rows.set('d', row('d', 'h-d'));

    expect(heard).toEqual(['a', 'b', 'c', 'd']);
  });

  it('after dispose hears nothing', () => {
    const store = createSlotStore(() => undefined);
    const rows = store.publish(sessionsRowsSlot);
    const added = vi.fn();
    const removed = vi.fn();
    rows.set('a', row('a', 'h-a'));
    const following = followRows(store.read(sessionsRowsSlot, 'test'), {
      added,
      removed,
    });
    added.mockClear();

    following.dispose();
    rows.set('b', row('b', 'h-b'));
    rows.delete('a');

    expect(added).not.toHaveBeenCalled();
    expect(removed).not.toHaveBeenCalled();
  });
});

function activitySource(
  sourceId: string,
  word: string,
  rank: number,
): RowActivitySource {
  return { sourceId, activity: { word, tone: 'idle', rank } };
}

describe('topActivity', () => {
  // Breaks if a lower rank set later wins, a tie keeps the earlier source, or no source reads as an activity.
  it.each<{ given: string; sources: RowActivitySource[]; word: string | null }>(
    [
      { given: 'no source', sources: [], word: null },
      {
        given: 'a lower rank set later',
        sources: [
          activitySource('managers', 'at manager', 25),
          activitySource('chat', 'working', 20),
        ],
        word: 'at manager',
      },
      {
        given: 'sources tied at the top rank',
        sources: [
          activitySource('a', 'error', 30),
          activitySource('b', 'stuck', 30),
          activitySource('c', 'working', 20),
        ],
        word: 'stuck',
      },
    ],
  )('topActivity_HighestRankLaterWinsATie: $given', ({ sources, word }) => {
    expect(topActivity(sources)?.word ?? null).toBe(word);
  });
});
