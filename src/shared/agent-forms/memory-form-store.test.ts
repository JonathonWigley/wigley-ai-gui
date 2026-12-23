import { beforeEach, describe, expect, it } from 'vitest';
import { posixPaths } from '../paths/posix-paths';
import { claimsOf, NO_CLAIMS, OWNER_QUERIES } from './form-owner.test-support';
import type {
  AgentFormOwnerRef,
  AgentFormStore,
  SavedAgentForm,
} from './form-store';
import { createMemoryFormStore } from './memory-form-store';

const MINE: AgentFormOwnerRef = {
  rowId: 'row-1',
  sessionId: 's1',
  projectDir: '/p',
};
const THEIRS: AgentFormOwnerRef = {
  rowId: 'row-2',
  sessionId: 's2',
  projectDir: '/p',
};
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
  it.each([
    { case: 'no fields', fields: undefined, expected: {} },
    {
      case: 'its fields',
      fields: { probes: [{ index: 0 }] },
      expected: { probes: [{ index: 0 }] },
    },
  ])(
    'create_StampsAnOpenRecordAndFindsIt with $case',
    ({ fields, expected }) => {
      const subject = store();

      const record = subject.create(
        MINE,
        'f1',
        { heading: 'h' },
        null,
        'tu-1',
        fields,
      );

      expect(record).toMatchObject({
        id: '1000-00000001',
        outcome: 'open',
        body: {},
        session_id: 's1',
        row_id: 'row-1',
        tool_use_id: 'tu-1',
        created: 1000,
        updated: 1000,
        fields: expected,
      });
      expect(subject.newestFor('f1')).toBe(record);
    },
  );

  it.each<{
    case: string;
    owners: AgentFormOwnerRef[];
    expected: number | null;
  }>([
    { case: 'the newest of this owner', owners: [MINE, MINE], expected: 1 },
    {
      case: "this owner's, passing over another owner's newer form",
      owners: [MINE, THEIRS],
      expected: 0,
    },
    {
      case: 'none when only another owner has one',
      owners: [THEIRS],
      expected: null,
    },
  ])('newestOwnedFor returns $case', ({ owners, expected }) => {
    const subject = store();
    const records = owners.map((owner, i) => {
      nowMs = 1_000_000 * (i + 1);
      return subject.create(owner, 'f1', {}, null, null);
    });
    nowMs = 9_000_000;
    subject.create(MINE, 'other-fp', {}, null, null);

    const newest = subject.newestOwnedFor(MINE, 'f1', NO_CLAIMS);

    expect(newest).toBe(expected === null ? null : records[expected]);
  });

  it.each(OWNER_QUERIES)(
    'ownerQueries_PastId_FindTheForm: $query',
    ({ isFinished, findIds }) => {
      const subject = store();
      const form = subject.create(MINE, 'f1', {}, null, null);
      if (isFinished) {
        subject.finish(form, 'submitted', withNote(''));
      }
      const carried = {
        ...MINE,
        sessionId: 's1-next',
        pastSessionIds: ['s1'],
      };

      const found = findIds(subject, carried, form, claimsOf('row-1', 's1'));

      expect(found).toEqual([form.id]);
    },
  );

  it.each(OWNER_QUERIES)(
    'ownerQueries_AnotherRowHoldsTheId_SkipTheForm: $query',
    ({ isFinished, findIds }) => {
      const subject = store();
      const form = subject.create(MINE, 'f1', {}, null, null);
      if (isFinished) {
        subject.finish(form, 'submitted', withNote(''));
      }
      const secondRow = { ...MINE, rowId: 'row-2' };

      const held = findIds(subject, secondRow, form, claimsOf('row-1', 's1'));
      const letGo = findIds(subject, secondRow, form, NO_CLAIMS);

      expect(held).toEqual([]);
      expect(letGo).toEqual([form.id]);
    },
  );

  it('newestFor_AnyOwner_StillFinds', () => {
    const subject = store();
    subject.create(MINE, 'f1', {}, null, null);
    nowMs = 2_000_000;
    const theirs = subject.create(THEIRS, 'f1', {}, null, null);

    expect(subject.newestFor('f1')).toBe(theirs);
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
    expect(subject.unreturnedFinished(MINE, NONE, NO_CLAIMS)).toEqual([]);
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

  // Breaks if the reopen after an app quit reads a finished or foreign form,
  // or reopens the forms newest first.
  it.each<{
    case: string;
    save: (subject: AgentFormStore) => SavedAgentForm[];
  }>([
    {
      case: "the owner's open forms, oldest first, not in save order",
      save: (subject) => {
        nowMs = 2_000_000;
        const newer = subject.create(MINE, 'f2', {}, null, null);
        nowMs = 1_000_000;
        const older = subject.create(MINE, 'f1', {}, null, null);
        return [older, newer];
      },
    },
    {
      case: "never another owner's",
      save: (subject) => {
        const mine = subject.create(MINE, 'f1', {}, null, null);
        nowMs = 2_000_000;
        subject.create(THEIRS, 'f2', {}, null, null);
        return [mine];
      },
    },
    {
      case: 'never a finished one',
      save: (subject) => {
        const open = subject.create(MINE, 'f1', {}, null, null);
        nowMs = 2_000_000;
        const finished = subject.create(MINE, 'f2', {}, null, null);
        subject.finish(finished, 'cancelled', withNote('x'));
        return [open];
      },
    },
  ])("openOwned_ListsTheOwner'sOpenForms: $case", ({ save }) => {
    const subject = store();
    const expected = save(subject);

    expect(subject.openOwned(MINE, NO_CLAIMS)).toEqual(expected);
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

  // Breaks if the memory store drops the review, leaves it unstamped, or a
  // later review keeps an earlier one's answers instead of replacing them.
  it.each([
    {
      case: 'an answer review',
      last: {
        reviewedBy: 'host-p',
        items: [{ kind: 'finding', index: 2, rationale: 'r' }],
        answers: [{ kind: 'finding', index: 1, entry: { choice: 1 } }],
        note: null,
      },
    },
    {
      case: 'a pass after an answer review',
      last: {
        reviewedBy: 'host-p',
        items: [{ kind: 'finding', index: 2, rationale: 'r' }],
        answers: null,
        note: null,
      },
    },
  ])('reviewed_SetsTheLastReviewAndStamps: $case', ({ last }) => {
    const subject = store();
    const record = subject.create(MINE, 'f1', {}, null, null);
    expect(record).toMatchObject({ reviewed_by: null, review: null });
    subject.reviewed(record, {
      reviewedBy: 'host-q',
      items: [],
      answers: [{ kind: 'finding', index: 3, entry: { choice: 2 } }],
      note: 'first',
    });
    nowMs = 2_000_000;

    subject.reviewed(record, last);

    expect(record).toMatchObject({
      reviewed_by: 'host-p',
      review: {
        items: last.items,
        answers: last.answers,
        note: null,
      },
      updated: 2000,
    });
  });

  // Breaks if the memory store's finish drops the rework or leaves it
  // unstamped.
  it('finish_WithRework_SetsTheReworkAndStamps', () => {
    const subject = store();
    const record = subject.create(MINE, 'f1', {}, null, null);
    expect(record.rework).toBeNull();
    nowMs = 2_000_000;

    subject.finish(record, 'rework', {}, 'reviewer', { items: ['x'] });

    expect(record).toMatchObject({
      outcome: 'rework',
      rework: { items: ['x'] },
      updated: 2000,
    });
  });

  it('markReturned_RemovesFromUnreturnedFinished', () => {
    const subject = store();
    const record = subject.create(MINE, 'f1', {}, null, null);
    subject.finish(record, 'submitted', withNote('final'));
    expect(subject.unreturnedFinished(MINE, NONE, NO_CLAIMS)).toEqual([record]);

    nowMs = 2_000_000;
    subject.markReturned(record);

    expect(subject.unreturnedFinished(MINE, NONE, NO_CLAIMS)).toEqual([]);
    expect(record.updated).toBe(2000);
  });

  // Breaks if a form opened at once, its finish time or its posted approval
  // is not stamped, so a collect orders or reports it wrong.
  it('stamps at_once on create, finished on finish and message_posted when marked', () => {
    const subject = store();
    const record = subject.create(MINE, 'f1', {}, null, null, {}, true);
    expect(record).toMatchObject({
      at_once: true,
      finished: null,
      message_posted: false,
    });

    nowMs = 2_000_000;
    subject.finish(record, 'submitted', withNote('final'));
    nowMs = 3_000_000;
    subject.markMessagePosted(record);

    expect(record).toMatchObject({
      at_once: true,
      finished: 2000,
      message_posted: true,
      updated: 3000,
    });
    expect(subject.ownedForm(MINE, record.id, NO_CLAIMS)).toBe(record);
    expect(subject.ownedForm(THEIRS, record.id, NO_CLAIMS)).toBeNull();
  });
});
