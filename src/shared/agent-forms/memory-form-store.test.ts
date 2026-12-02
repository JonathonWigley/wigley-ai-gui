import { beforeEach, describe, expect, it } from 'vitest';
import { posixPaths } from '../paths/posix-paths';
import type { AgentFormOwnerRef, AgentFormStore } from './form-store';
import { createMemoryFormStore } from './memory-form-store';

const MINE: AgentFormOwnerRef = { sessionId: 's1', projectDir: '/p' };
const NONE: ReadonlySet<string> = new Set();

let nowMs: number;
let hexCount: number;

function store(): AgentFormStore {
  return createMemoryFormStore(
    { now: () => nowMs },
    () => (++hexCount).toString(16).padStart(8, '0'),
    posixPaths,
  );
}

function withNote(note: string): { note: string } {
  return { note };
}

beforeEach(() => {
  nowMs = 1_000_000;
  hexCount = 0;
});

describe('createMemoryFormStore', () => {
  it('create_StampsAnOpenRecordAndFindsIt', () => {
    const subject = store();

    const record = subject.create(MINE, 'f1', { heading: 'h' }, null, 'tu-1');

    expect(record).toMatchObject({
      id: '1000-00000001',
      outcome: 'open',
      body: {},
      session_id: 's1',
      tool_use_id: 'tu-1',
      created: 1000,
      updated: 1000,
    });
    expect(subject.newestFor('f1')).toBe(record);
  });

  it('createAutoAnswered_KeepsAReturnedAutoAnsweredRecord', () => {
    const subject = store();

    const record = subject.createAutoAnswered(
      MINE,
      'f1',
      { heading: 'h' },
      withNote('picked'),
      'tu-1',
    );

    expect(record).toMatchObject({
      id: '1000-00000001',
      body: withNote('picked'),
      outcome: 'submitted',
      returned: true,
      auto_answered: true,
      tool_use_id: 'tu-1',
    });
    expect(subject.newestUnreturnedFinished(MINE, NONE)).toBeNull();
    expect(subject.newestFor('f1')).toBeNull();
  });

  it('saveBody_AfterFinish_IsDropped', () => {
    const subject = store();
    const record = subject.create(MINE, 'f1', {}, null, null);
    subject.finish(record, 'submitted', withNote('final'));

    nowMs = 2_000_000;
    subject.saveBody(record, withNote('late'));

    expect(record.body).toEqual(withNote('final'));
    expect(record.updated).toBe(1000);
  });

  it('saveBody_Stamps_SoNewestForPicksTheDraftedForm', () => {
    const subject = store();
    const older = subject.create(MINE, 'f1', {}, null, null);
    nowMs = 2_000_000;
    subject.create(MINE, 'f1', {}, null, null);

    nowMs = 3_000_000;
    subject.saveBody(older, withNote('draft'));

    expect(subject.newestFor('f1')).toBe(older);
    expect(older.updated).toBe(3000);
  });

  it('recentArgs_OrdersByLastWrite', () => {
    const subject = store();
    const first = subject.create(MINE, 'f1', { heading: 'one' }, null, null);
    nowMs = 2_000_000;
    subject.create(MINE, 'f2', { heading: 'two' }, null, null);

    nowMs = 3_000_000;
    subject.finish(first, 'cancelled', withNote('done'));

    expect(subject.recentArgs(5)).toEqual([
      { heading: 'one' },
      { heading: 'two' },
    ]);
  });

  it("newestOwned_FindsTheOwner'sNewestFormInAnyState", () => {
    const subject = store();
    subject.create(MINE, 'f1', {}, null, null);
    nowMs = 2_000_000;
    const newer = subject.create(MINE, 'f2', {}, null, null);
    subject.finish(newer, 'cancelled', withNote('x'));
    nowMs = 3_000_000;
    subject.create({ sessionId: 's2', projectDir: '/p' }, 'f3', {}, null, null);

    expect(subject.newestOwned(MINE)).toBe(newer);
  });

  // Breaks if a return overwrites the one before, or goes unstamped.
  it('sentBack_RecordsEachReturn', () => {
    const subject = store();
    const record = subject.create(MINE, 'f1', {}, null, null);
    nowMs = 2_000_000;
    subject.sentBack(record, withNote('first'), ['c1']);
    nowMs = 3_000_000;
    subject.sentBack(record, withNote('second'), ['c2']);

    expect(record.sent_back).toEqual([
      { at: 2000, body: withNote('first'), callouts: ['c1'] },
      { at: 3000, body: withNote('second'), callouts: ['c2'] },
    ]);
    expect(record.updated).toBe(3000);
  });

  it('markReturned_RemovesFromUnreturnedFinished', () => {
    const subject = store();
    const record = subject.create(MINE, 'f1', {}, null, null);
    subject.finish(record, 'submitted', withNote('final'));
    expect(subject.newestUnreturnedFinished(MINE, NONE)).toBe(record);

    nowMs = 2_000_000;
    subject.markReturned(record);

    expect(subject.newestUnreturnedFinished(MINE, NONE)).toBeNull();
    expect(record.updated).toBe(2000);
  });
});
