import { beforeEach, describe, expect, it } from 'vitest';
import type {
  AgentFormReview,
  AgentFormReviewAnswer,
  AgentFormReviewItem,
  ReviewResearch,
} from '../../contracts/agent-forms';
import type { Files, WatchOptions } from '../../contracts/files';
import type { Paths } from '../../contracts/paths';
import { createMemoryFiles, type MemoryFiles } from '../memory-files';
import { posixPaths } from '../paths/posix-paths';
import { windowsPaths } from '../paths/windows-paths';
import { claimsOf, NO_CLAIMS, OWNER_QUERIES } from './form-owner.test-support';
import {
  type AgentFormOwnerRef,
  type AgentFormStore,
  createFolderFormStore,
  RETENTION_SECONDS,
  type SavedAgentForm,
  savedFormJson,
} from './form-store';

const MINE: AgentFormOwnerRef = {
  rowId: 'row-1',
  sessionId: 's1',
  projectDir: '/p',
};

// A reviewer's research on one item, as a review call saves it.
const RESEARCH: ReviewResearch = {
  searches: ['cache key'],
  findings: [],
  outcome: 'no_hits',
};
const THEIRS: AgentFormOwnerRef = {
  rowId: 'row-2',
  sessionId: 's2',
  projectDir: '/p',
};
const ARGS = { heading: 'h' };
const NONE: ReadonlySet<string> = new Set();
const formsDir = '/forms';

let files: MemoryFiles;
let nowMs: number;
let hexCount: number;
let logLines: string[];

function storeIn(
  dir: string,
  paths: Paths = posixPaths,
  through: Files = files,
): AgentFormStore {
  return createFolderFormStore({
    files: through,
    dir,
    clock: { now: () => nowMs },
    randomHex: () => (++hexCount).toString(16).padStart(8, '0'),
    paths,
    log: (message: string) => logLines.push(message),
  });
}

function withNote(note: string): { note: string } {
  return { note };
}

function formPath(id: string): string {
  return `${formsDir}/${id}.json`;
}

async function formFiles(): Promise<string[]> {
  return (await files.list(formsDir))
    .map((entry) => entry.path)
    .filter((name) => name.endsWith('.json'))
    .toSorted();
}

async function savedForm(id: string): Promise<SavedAgentForm> {
  return JSON.parse(await files.read(formPath(id))) as SavedAgentForm;
}

// A form another app saved, open and mine, as its file holds it.
function foreignForm(
  id: string,
  fingerprint: string,
): Omit<SavedAgentForm, 'fields'> {
  return {
    id,
    fingerprint,
    args: ARGS,
    body: {},
    outcome: 'open',
    returned: false,
    auto_answered: false,
    answered_by: 'user',
    reviewed_by: null,
    review: null,
    sent_back: [],
    rework: null,
    cancelled_by: null,
    session_id: 's1',
    row_id: 'row-1',
    project_dir: '/p',
    tool_use_id: null,
    created: 9,
    updated: 9,
    at_once: false,
    finished: null,
    message_posted: false,
    answers_held_at: null,
    shown_to_user: false,
    pages: {},
    page_pictures: {},
  };
}

function waitForQueuedWork(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

// The memory files with every `write` rejecting.
function unwritable(): Files {
  return { ...files, write: () => Promise.reject(new Error('EACCES')) };
}

// The memory files whose `write` calls each wait for `held` before writing,
// counting the calls made.
function heldWrites(held: Promise<void>): {
  files: Files;
  calls: () => number;
} {
  let calls = 0;
  return {
    files: {
      ...files,
      write: async (path, text) => {
        calls += 1;
        await held;
        await files.write(path, text);
      },
    },
    calls: () => calls,
  };
}

// `through` with a `watch` that keeps its options' `onMissed` for the test to
// call and passes on no change it reports, so only a rescan finds a change.
function missingWatch(through: Files): { files: Files; missed: () => void } {
  let options: WatchOptions | undefined;
  return {
    files: {
      ...through,
      watch: (folder, _onChange, watchOptions) => {
        options = watchOptions;
        return files.watch(folder, () => undefined, watchOptions);
      },
    },
    missed: () => options?.onMissed?.(),
  };
}

beforeEach(() => {
  nowMs = 1_000_000;
  files = createMemoryFiles({ now: () => nowMs });
  hexCount = 0;
  logLines = [];
});

describe('createFolderFormStore', () => {
  it('writes one file per form, named by its <epoch seconds>-<8 hex> id', async () => {
    const store = storeIn(formsDir);
    const record = store.create(MINE, 'fp', ARGS, withNote('n'), null);
    await store.flushed();

    expect(record.id).toBe('1000-00000001');
    expect(await formFiles()).toEqual(['1000-00000001.json']);
  });

  it('writes the saved-form fields retro reads', async () => {
    const store = storeIn(formsDir);
    const record = store.create(MINE, 'fp', ARGS, withNote('n'), 'toolu_1');
    await store.flushed();

    const saved = await savedForm(record.id);

    expect(saved).toEqual({
      id: '1000-00000001',
      pages: {},
      page_pictures: {},
      fingerprint: 'fp',
      args: { heading: 'h' },
      body: { note: 'n' },
      outcome: 'open',
      returned: false,
      auto_answered: false,
      answered_by: 'user',
      reviewed_by: null,
      review: null,
      sent_back: [],
      rework: null,
      cancelled_by: null,
      session_id: 's1',
      row_id: 'row-1',
      project_dir: '/p',
      tool_use_id: 'toolu_1',
      created: 1000,
      updated: 1000,
      at_once: false,
      finished: null,
      message_posted: false,
      answers_held_at: null,
      shown_to_user: false,
    });
  });

  it('finish by the reviewer writes answered_by and reads it back', async () => {
    const store = storeIn(formsDir);
    const record = store.create(MINE, 'fp', ARGS, null, null);
    store.finish(record, 'submitted', withNote('done'), 'reviewer');
    await store.flushed();
    // A file written before the field existed.
    await files.write(
      formPath('900-older'),
      JSON.stringify(foreignForm('900-older', 'fp-older'), (key, value) =>
        key === 'answered_by' ? undefined : value,
      ),
    );
    const reloaded = storeIn(formsDir);

    await reloaded.load();

    expect((await savedForm(record.id)).answered_by).toBe('reviewer');
    expect(reloaded.newestFor('fp')?.answered_by).toBe('reviewer');
    expect(reloaded.newestFor('fp-older')?.answered_by).toBe('user');
  });

  // Breaks if a return overwrites the one before, is stamped by another clock,
  // or never reaches the disk.
  it('sentBack_RecordsEachReturn', async () => {
    const store = storeIn(formsDir);
    const record = store.create(MINE, 'fp', ARGS, null, null);
    nowMs = 2_000_000;
    store.sentBack(record, withNote('first'), ['c1']);
    nowMs = 3_000_000;
    store.sentBack(record, withNote('second'), ['c2', 'c3']);
    await store.flushed();
    const reloaded = storeIn(formsDir);

    await reloaded.load();

    const expected = [
      { at: 2000, body: withNote('first'), callouts: ['c1'] },
      { at: 3000, body: withNote('second'), callouts: ['c2', 'c3'] },
    ];
    const saved = await savedForm(record.id);
    expect(saved.sent_back).toEqual(expected);
    expect(saved.updated).toBe(3000);
    expect(reloaded.newestFor('fp')?.sent_back).toEqual(expected);
  });

  it('markShown_ReadBack: marked once, and an older file reads as not marked', async () => {
    const store = storeIn(formsDir);
    const record = store.create(MINE, 'fp', ARGS, null, null);
    store.markShown(record);
    nowMs = 2_000_000;
    store.markShown(record);
    await store.flushed();
    await files.write(
      formPath('900-older'),
      JSON.stringify(foreignForm('900-older', 'fp-older'), (key, value) =>
        key === 'shown_to_user' ? undefined : value,
      ),
    );
    const reloaded = storeIn(formsDir);

    await reloaded.load();

    expect(await savedForm(record.id)).toMatchObject({
      shown_to_user: true,
      updated: 1000,
    });
    expect(reloaded.newestFor('fp')?.shown_to_user).toBe(true);
    expect(reloaded.newestFor('fp-older')?.shown_to_user).toBe(false);
  });

  // Breaks if answers under review are not saved as held, or stay held once
  // the form finishes or goes back to the user.
  it.each<{
    case: string;
    after: (store: AgentFormStore, record: SavedAgentForm) => void;
    expected: number | null;
  }>([
    { case: 'held', after: () => {}, expected: 2000 },
    {
      case: 'then finished',
      after: (store, record) =>
        store.finish(record, 'submitted', withNote('done')),
      expected: null,
    },
    {
      case: 'then sent back',
      after: (store, record) =>
        store.sentBack(record, withNote('again'), ['c']),
      expected: null,
    },
  ])('holdAnswers_ReadBack: $case', async ({ after, expected }) => {
    const store = storeIn(formsDir);
    const record = store.create(MINE, 'fp', ARGS, null, null);
    nowMs = 2_000_000;
    await store.holdAnswers(record, withNote('answers'));
    after(store, record);
    await store.flushed();
    const reloaded = storeIn(formsDir);

    await reloaded.load();

    expect((await savedForm(record.id)).answers_held_at).toBe(expected);
    expect(reloaded.newestFor('fp')?.answers_held_at).toBe(expected);
  });

  // Breaks if a file from before the field, or one holding a stray entry,
  // fails to load or hands a consumer an entry that is not an object.
  it.each([
    { case: 'no sent_back', sentBack: undefined, expected: [] },
    { case: 'a sent_back that is not a list', sentBack: 'x', expected: [] },
    {
      case: 'an entry that is not an object',
      sentBack: [7, { at: 5, body: withNote('b'), callouts: ['c'] }],
      expected: [{ at: 5, body: withNote('b'), callouts: ['c'] }],
    },
  ])('sentBack_ReadsAFileOfAnyShape: $case', async ({ sentBack, expected }) => {
    await files.write(
      formPath('900-older'),
      JSON.stringify({
        ...foreignForm('900-older', 'fp-older'),
        sent_back: sentBack,
      }),
    );
    const store = storeIn(formsDir);

    await store.load();

    expect(store.newestFor('fp-older')?.sent_back).toEqual(expected);
  });

  // Breaks if a review never reaches the disk, reads back changed, or a
  // later review appends to an earlier one's answers instead of replacing it,
  // or an item's settle, its action, or an item's or answer's research is
  // dropped.
  it.each<{
    case: string;
    earlier: AgentFormReview[];
    items: AgentFormReviewItem[];
    answers?: AgentFormReviewAnswer[];
  }>([
    {
      case: 'one pass',
      earlier: [],
      items: [{ kind: 'question', index: 1, recommend: 2 }],
    },
    {
      case: 'items and answers with research',
      earlier: [],
      items: [
        { kind: 'question', index: 1, research: RESEARCH },
        {
          kind: 'question',
          index: 2,
          settle: {
            choice: 1,
            cite: 'D58',
            reason: 'The user chose this for the same case.',
          },
          research: { ...RESEARCH, findings: ['D58'], outcome: 'settled' },
        },
      ],
      answers: [
        {
          kind: 'question',
          index: 1,
          entry: { choice: 2 },
          research: { ...RESEARCH, outcome: 'forked' },
        },
      ],
    },
    {
      case: 'a pass with a question settle and a finding settle',
      earlier: [],
      items: [
        {
          kind: 'question',
          index: 2,
          settle: {
            choice: 2,
            cite: 'R30.4',
            reason: 'Research backed: saves stay apart.',
          },
        },
        {
          kind: 'finding',
          index: 1,
          settle: {
            choice: 0,
            action: 'leave_it',
            cite: 'D52',
            reason: 'The user leaves style nits.',
          },
        },
      ],
    },
    {
      case: 'a pass after an answer review',
      items: [{ kind: 'question', index: 1, recommend: 2 }],
      earlier: [
        {
          reviewedBy: 'host-q',
          items: [],
          answers: [{ kind: 'question', index: 1, entry: { choice: 2 } }],
          note: 'first',
        },
      ],
    },
  ])(
    'reviewed_RecordsTheLastReviewAndReadsItBack: $case',
    async ({ earlier, items, answers = null }) => {
      const store = storeIn(formsDir);
      const record = store.create(MINE, 'fp', ARGS, null, null);
      for (const review of earlier) {
        store.reviewed(record, review);
      }
      nowMs = 2_000_000;
      store.reviewed(record, {
        reviewedBy: 'host-p',
        items,
        answers,
        note: 'n',
      });
      await store.flushed();
      const reloaded = storeIn(formsDir);

      await reloaded.load();

      const expected = {
        reviewed_by: 'host-p',
        review: { items, answers, note: 'n' },
      };
      expect(await savedForm(record.id)).toMatchObject({
        ...expected,
        updated: 2000,
      });
      expect(reloaded.newestFor('fp')).toMatchObject(expected);
    },
  );

  // Breaks if a file from before the fields, or one holding a stray value,
  // fails to load or hands a reader an entry of the wrong shape.
  it.each([
    { case: 'neither key', file: {}, reviewedBy: null, review: null },
    {
      case: 'a review that is text',
      file: { review: 'text' },
      reviewedBy: null,
      review: null,
    },
    {
      case: 'an item whose settle is text',
      file: {
        review: {
          items: [{ kind: 'question', index: 1, recommend: 2, settle: 'R1' }],
          note: null,
        },
      },
      reviewedBy: null,
      review: {
        items: [{ kind: 'question', index: 1, recommend: 2 }],
        answers: null,
        note: null,
      },
    },
    {
      case: 'settles whose choice is negative or not an integer',
      file: {
        review: {
          items: [
            { kind: 'question', index: 1, settle: { choice: -1, cite: 'D1' } },
            { kind: 'question', index: 2, settle: { choice: 1.5, cite: 'D2' } },
          ],
          note: null,
        },
      },
      reviewedBy: null,
      review: {
        items: [
          { kind: 'question', index: 1 },
          { kind: 'question', index: 2 },
        ],
        answers: null,
        note: null,
      },
    },
    {
      case: 'a settle whose action is not a string',
      file: {
        review: {
          items: [
            {
              kind: 'finding',
              index: 1,
              settle: { choice: 2, action: 7, cite: 'D58', reason: 'Kept.' },
            },
          ],
          note: null,
        },
      },
      reviewedBy: null,
      review: {
        items: [
          {
            kind: 'finding',
            index: 1,
            settle: { choice: 2, cite: 'D58', reason: 'Kept.' },
          },
        ],
        answers: null,
        note: null,
      },
    },
    {
      case: 'settles saved with no reason or a reason that is not a string',
      file: {
        review: {
          items: [
            { kind: 'question', index: 1, settle: { choice: 2, cite: 'D1' } },
            {
              kind: 'question',
              index: 2,
              settle: { choice: 1, cite: 'D2', reason: 7 },
            },
          ],
          note: null,
        },
      },
      reviewedBy: null,
      review: {
        items: [
          {
            kind: 'question',
            index: 1,
            settle: { choice: 2, cite: 'D1', reason: '' },
          },
          {
            kind: 'question',
            index: 2,
            settle: { choice: 1, cite: 'D2', reason: '' },
          },
        ],
        answers: null,
        note: null,
      },
    },
    {
      case: 'a research that is text',
      file: {
        review: {
          items: [{ kind: 'question', index: 1, research: 'searched' }],
          answers: [
            {
              kind: 'question',
              index: 1,
              entry: { choice: 2 },
              research: 'searched',
            },
          ],
          note: null,
        },
      },
      reviewedBy: null,
      review: {
        items: [{ kind: 'question', index: 1 }],
        answers: [{ kind: 'question', index: 1, entry: { choice: 2 } }],
        note: null,
      },
    },
    {
      case: 'a research whose outcome is outside the four',
      file: {
        review: {
          items: [
            {
              kind: 'question',
              index: 1,
              research: { ...RESEARCH, outcome: 'maybe' },
            },
          ],
          answers: [
            {
              kind: 'question',
              index: 1,
              entry: { choice: 2 },
              research: { ...RESEARCH, outcome: 'maybe' },
            },
          ],
          note: null,
        },
      },
      reviewedBy: null,
      review: {
        items: [{ kind: 'question', index: 1 }],
        answers: [{ kind: 'question', index: 1, entry: { choice: 2 } }],
        note: null,
      },
    },
    {
      case: 'a research whose searches hold a number',
      file: {
        review: {
          items: [
            {
              kind: 'question',
              index: 1,
              research: { ...RESEARCH, searches: ['cache', 7] },
            },
          ],
          answers: [
            {
              kind: 'question',
              index: 1,
              entry: { choice: 2 },
              research: { ...RESEARCH, searches: ['cache', 7] },
            },
          ],
          note: null,
        },
      },
      reviewedBy: null,
      review: {
        items: [{ kind: 'question', index: 1 }],
        answers: [{ kind: 'question', index: 1, entry: { choice: 2 } }],
        note: null,
      },
    },
    {
      case: 'a review whose items are not a list',
      file: { review: { items: 'x' } },
      reviewedBy: null,
      review: null,
    },
    {
      case: 'a review with no answers key',
      file: { review: { items: [], note: null } },
      reviewedBy: null,
      review: { items: [], answers: null, note: null },
    },
    {
      case: 'a review whose answers are not a list',
      file: { review: { items: [], answers: 'x', note: 'kept' } },
      reviewedBy: null,
      review: { items: [], answers: null, note: 'kept' },
    },
    {
      case: 'a reviewed_by that is not a string',
      file: { reviewed_by: 7 },
      reviewedBy: null,
      review: null,
    },
    {
      case: 'stray item and answer entries and a note that is not a string',
      file: {
        reviewed_by: 'host-p',
        review: {
          items: [
            { kind: 'q', index: 1 },
            5,
            { kind: 'q' },
            { kind: 'q', index: 0 },
            { kind: 'q', index: 2, recommend: 'two', rationale: 'r' },
            { kind: 'q', index: 3, recommend: 0 },
            { kind: 'q', index: 4, recommend: -1 },
          ],
          answers: [
            { kind: 'question', index: 1, entry: { choice: 2 } },
            { kind: 'question', index: 2, entry: 'x' },
            7,
          ],
          note: 3,
        },
      },
      reviewedBy: 'host-p',
      review: {
        items: [
          { kind: 'q', index: 1 },
          { kind: 'q', index: 2, rationale: 'r' },
          { kind: 'q', index: 3 },
          { kind: 'q', index: 4 },
        ],
        answers: [{ kind: 'question', index: 1, entry: { choice: 2 } }],
        note: null,
      },
    },
  ])(
    'review_FileBeforeTheFieldsOrMalformed_ReadsOnlyWellFormedParts: $case',
    async ({ file, reviewedBy, review }) => {
      const older = foreignForm('900-older', 'fp-older');
      const {
        reviewed_by: _reviewedBy,
        review: _review,
        ...withoutReview
      } = older;
      await files.write(
        formPath('900-older'),
        JSON.stringify({ ...withoutReview, ...file }),
      );
      const store = storeIn(formsDir);

      await store.load();

      const loaded = store.newestFor('fp-older');
      expect(loaded?.reviewed_by).toBe(reviewedBy);
      expect(loaded?.review).toEqual(review);
    },
  );

  // Breaks if the finish's rework never reaches the disk, lands out of the
  // file order retro's readers share, or a finished `rework` file fails to
  // load.
  it('finish_WithRework_WritesReworkAfterSentBackAndReadsItBack', async () => {
    const rework = { items: [{ index: 1, checklist: ['crop'] }], note: null };
    const store = storeIn(formsDir);
    const record = store.create(MINE, 'fp', ARGS, withNote('n'), null);
    store.finish(record, 'rework', withNote('n'), 'reviewer', rework);
    await store.flushed();
    const reloaded = storeIn(formsDir);

    await reloaded.load();

    const keys = Object.keys(await savedForm(record.id));
    expect(keys.indexOf('rework')).toBe(keys.indexOf('sent_back') + 1);
    expect(reloaded.unreturnedFinished(MINE, NONE, NO_CLAIMS)).toMatchObject([
      { id: record.id, outcome: 'rework', answered_by: 'reviewer', rework },
    ]);
  });

  // Breaks if a file from before the field fails to load or reads anything
  // but null, or a value the key holds is reshaped on the way in.
  it.each<{ case: string; file: Record<string, unknown>; rework: unknown }>([
    { case: 'no rework key', file: {}, rework: null },
    {
      case: 'an object',
      file: { rework: { items: ['x'], note: 'n' } },
      rework: { items: ['x'], note: 'n' },
    },
    { case: 'a string', file: { rework: 'redo' }, rework: 'redo' },
  ])('rework_ReadsAFileOfAnyShape: $case', async ({ file, rework }) => {
    const { rework: _absent, ...older } = foreignForm('900-older', 'fp-older');
    await files.write(
      formPath('900-older'),
      JSON.stringify({ ...older, outcome: 'rework', ...file }),
    );
    const store = storeIn(formsDir);

    await store.load();

    expect(store.newestFor('fp-older')).toMatchObject({
      outcome: 'rework',
      rework,
    });
  });

  // Breaks if the canceller never reaches the disk, lands out of the fields'
  // order, or does not come back on a later load.
  it('finish_WithACanceller_WritesCancelledByAfterReworkAndReadsItBack', async () => {
    const cancelledBy = { by: 'Managers', reason: 'Superseded.' };
    const store = storeIn(formsDir);
    const record = store.create(MINE, 'fp', ARGS, withNote('n'), null);
    store.finish(record, 'cancelled', withNote('n'), 'user', null, cancelledBy);
    await store.flushed();
    const reloaded = storeIn(formsDir);

    await reloaded.load();

    const keys = Object.keys(await savedForm(record.id));
    expect(keys.indexOf('cancelled_by')).toBe(keys.indexOf('rework') + 1);
    expect(reloaded.unreturnedFinished(MINE, NONE, NO_CLAIMS)).toMatchObject([
      { id: record.id, cancelled_by: cancelledBy },
    ]);
  });

  // Breaks if a file from before the field, or with a value of another shape,
  // fails to load or reads anything but null.
  it.each<{
    case: string;
    file: Record<string, unknown>;
    cancelledBy: unknown;
  }>([
    { case: 'no cancelled_by key', file: {}, cancelledBy: null },
    {
      case: 'a command no session ran',
      file: { cancelled_by: { by: null, reason: 'Wrong feature.' } },
      cancelledBy: { by: null, reason: 'Wrong feature.' },
    },
    { case: 'a string', file: { cancelled_by: 'me' }, cancelledBy: null },
    {
      case: 'no reason',
      file: { cancelled_by: { by: 'Managers' } },
      cancelledBy: null,
    },
    {
      case: 'a by that is no title',
      file: { cancelled_by: { by: 3, reason: 'Superseded.' } },
      cancelledBy: null,
    },
  ])(
    'cancelledBy_ReadsAFileOfAnyShape: $case',
    async ({ file, cancelledBy }) => {
      const { cancelled_by: _absent, ...older } = foreignForm(
        '900-older',
        'fp-older',
      );
      await files.write(
        formPath('900-older'),
        JSON.stringify({ ...older, outcome: 'cancelled', ...file }),
      );
      const store = storeIn(formsDir);

      await store.load();

      expect(store.newestFor('fp-older')?.cancelled_by).toEqual(cancelledBy);
    },
  );

  it("writes a form's fields at the top level after the shared ones, and reads them back as fields", async () => {
    const fields = { probes: [{ index: 0 }], settle_audit_due: false };
    const writer = storeIn(formsDir);
    const record = writer.create(MINE, 'fp', ARGS, null, null, fields);
    await writer.flushed();
    const store = storeIn(formsDir);

    await store.load();

    const saved = await savedForm(record.id);
    expect(saved).toMatchObject({ id: record.id, ...fields });
    expect(saved).not.toHaveProperty('fields');
    expect(store.newestFor('fp')?.fields).toEqual(fields);
  });

  it('never lets a field named like a shared one overwrite it', async () => {
    const store = storeIn(formsDir);
    const record = store.create(MINE, 'fp', ARGS, null, null, {
      outcome: 'submitted',
      extra: 1,
    });
    await store.flushed();

    expect(await savedForm(record.id)).toMatchObject({
      outcome: 'open',
      extra: 1,
    });
  });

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
    const store = storeIn(formsDir);
    const records = owners.map((owner, i) => {
      nowMs = 1_000_000 * (i + 1);
      return store.create(owner, 'fp', ARGS, null, null);
    });
    nowMs = 9_000_000;
    store.create(MINE, 'other-fp', ARGS, null, null);

    const newest = store.newestOwnedFor(MINE, 'fp', NO_CLAIMS);

    expect(newest?.id ?? null).toBe(
      expected === null ? null : records[expected].id,
    );
  });

  it.each(OWNER_QUERIES)(
    'ownerQueries_PastId_FindTheForm: $query',
    ({ isFinished, findIds }) => {
      const store = storeIn(formsDir);
      const form = store.create(MINE, 'fp', ARGS, null, null);
      if (isFinished) {
        store.finish(form, 'submitted', withNote(''));
      }
      const carried = {
        ...MINE,
        sessionId: 's1-next',
        pastSessionIds: ['s1'],
      };

      const found = findIds(store, carried, form, claimsOf('row-1', 's1'));

      expect(found).toEqual([form.id]);
    },
  );

  it.each(OWNER_QUERIES)(
    'ownerQueries_AnotherRowHoldsTheId_SkipTheForm: $query',
    ({ isFinished, findIds }) => {
      const store = storeIn(formsDir);
      const form = store.create(MINE, 'fp', ARGS, null, null);
      if (isFinished) {
        store.finish(form, 'submitted', withNote(''));
      }
      const secondRow = { ...MINE, rowId: 'row-2' };

      const held = findIds(store, secondRow, form, claimsOf('row-1', 's1'));
      const letGo = findIds(store, secondRow, form, NO_CLAIMS);

      expect(held).toEqual([]);
      expect(letGo).toEqual([form.id]);
    },
  );

  it('newestFor_AnyOwner_StillFinds', () => {
    const store = storeIn(formsDir);
    store.create(MINE, 'fp', ARGS, null, null);
    nowMs = 2_000_000;
    const theirs = store.create(THEIRS, 'fp', ARGS, null, null);

    expect(store.newestFor('fp')?.id).toBe(theirs.id);
  });

  it('load_FileWithoutRowId_ReadsNull', async () => {
    const { row_id: _absent, ...older } = foreignForm('900-older', 'fp-older');
    await files.write(formPath('900-older'), JSON.stringify(older));
    const store = storeIn(formsDir);

    await store.load();

    expect(store.newestFor('fp-older')?.row_id).toBeNull();
    expect(await savedForm('900-older')).not.toHaveProperty('row_id');
  });

  it('createAutoAnswered_WritesOneSubmittedReturnedAutoAnsweredFile', async () => {
    const store = storeIn(formsDir);
    const record = store.createAutoAnswered(
      MINE,
      'fp',
      ARGS,
      withNote('picked'),
      'toolu_1',
    );
    await store.flushed();

    const saved = await savedForm(record.id);

    expect(await formFiles()).toEqual([`${record.id}.json`]);
    expect(saved).toMatchObject({
      fingerprint: 'fp',
      args: ARGS,
      body: withNote('picked'),
      outcome: 'submitted',
      returned: true,
      auto_answered: true,
      session_id: 's1',
      row_id: 'row-1',
      tool_use_id: 'toolu_1',
    });
  });

  it('newestFor_PassesOverAnAutoAnsweredForm', () => {
    const store = storeIn(formsDir);
    const shown = store.create(MINE, 'fp', ARGS, withNote('mine'), null);
    nowMs = 2_000_000;
    store.createAutoAnswered(MINE, 'fp', ARGS, withNote('picked'), null);

    expect(store.newestFor('fp')?.id).toBe(shown.id);
  });

  it('recentArgs_SkipsAnAutoAnsweredForm', () => {
    const store = storeIn(formsDir);
    store.create(MINE, 'fp-1', { heading: 'shown' }, null, null);
    nowMs = 2_000_000;
    store.createAutoAnswered(MINE, 'fp-2', { heading: 'auto' }, null, null);

    expect(store.recentArgs(5)).toEqual([{ heading: 'shown' }]);
  });

  it('reads a created form back equal, open and unreturned', () => {
    const store = storeIn(formsDir);
    const record = store.create(MINE, 'fp', ARGS, withNote('n'), null);

    expect(store.newestFor('fp')).toEqual(record);
    expect(record.outcome).toBe('open');
    expect(record.returned).toBe(false);
  });

  it('writes an empty body for a form opened with no saved answers', () => {
    const store = storeIn(formsDir);
    store.create(MINE, 'fp', ARGS, null, null);

    expect(store.newestFor('fp')?.body).toEqual({});
  });

  it('rewrites the file on a draft and on the finish', async () => {
    const store = storeIn(formsDir);
    const record = store.create(MINE, 'fp', ARGS, null, null);

    await store.saveBody(record, withNote('half'));
    expect(store.newestFor('fp')?.body).toEqual(withNote('half'));
    expect((await savedForm(record.id)).body).toEqual(withNote('half'));

    store.finish(record, 'submitted', withNote('done'));
    await store.flushed();
    expect(store.newestFor('fp')).toMatchObject({
      outcome: 'submitted',
      body: withNote('done'),
    });
    expect(await savedForm(record.id)).toMatchObject({
      outcome: 'submitted',
      body: withNote('done'),
    });
  });

  it("saveFields merges into a finished form's fields and rewrites its file", async () => {
    const store = storeIn(formsDir);
    const record = store.create(MINE, 'fp', ARGS, null, null, {
      probes: [],
      settle_audit_due: false,
    });
    store.finish(record, 'submitted', withNote('done'));

    store.saveFields(record, { settle_audit_posted: 1234 });
    await store.flushed();

    const merged = {
      probes: [],
      settle_audit_due: false,
      settle_audit_posted: 1234,
    };
    expect(store.newestFor('fp')?.fields).toEqual(merged);
    expect(await savedForm(record.id)).toMatchObject({
      outcome: 'submitted',
      body: withNote('done'),
      ...merged,
    });
  });

  it('keeps the finished body when a draft arrives after the finish', async () => {
    const store = storeIn(formsDir);
    const record = store.create(MINE, 'fp', ARGS, null, null);
    store.finish(record, 'submitted', withNote('done'));

    await store.saveBody(record, withNote('late draft'));

    expect(store.newestFor('fp')).toMatchObject({
      outcome: 'submitted',
      body: withNote('done'),
    });
  });

  it('finds the form with this fingerprint updated last', async () => {
    const store = storeIn(formsDir);
    const older = store.create(MINE, 'fp', ARGS, withNote('older'), null);
    nowMs = 2_000_000;
    store.create(MINE, 'fp', ARGS, withNote('newer'), null);
    nowMs = 3_000_000;
    await store.saveBody(older, withNote('touched last'));

    expect(store.newestFor('fp')?.body).toEqual(withNote('touched last'));
  });

  it('recentArgs_NewestFirst_Limited', () => {
    const store = storeIn(formsDir);
    store.create(MINE, 'fp-1', { heading: 'oldest' }, null, null);
    nowMs = 2_000_000;
    store.create(MINE, 'fp-2', { heading: 'middle' }, null, null);
    nowMs = 3_000_000;
    store.create(MINE, 'fp-3', { heading: 'newest' }, null, null);

    expect(store.recentArgs(2)).toEqual([
      { heading: 'newest' },
      { heading: 'middle' },
    ]);
  });

  it('recentArgs_NamesAFormsPageCopies', () => {
    const store = storeIn(formsDir);
    const args = { heading: '```html\n/w/a.html\n```' };
    store.create(MINE, 'fp', args, null, null, {}, false, {
      pages: { '/w/a.html': '/copy/a.html' },
      pictures: {},
    });

    expect(store.recentArgs(1)).toEqual([
      { heading: '```html\n/copy/a.html\n```' },
    ]);
  });

  it('recentArgs_SkipsUnreadableFile', async () => {
    const store = storeIn(formsDir);
    store.create(MINE, 'fp', ARGS, null, null);
    await files.write(formPath('broken'), '{not json');

    await store.load();

    expect(store.recentArgs(5)).toEqual([ARGS]);
  });

  it('recentArgs_OneRecordPerFingerprint', () => {
    const store = storeIn(formsDir);
    store.create(MINE, 'fp', { heading: 'first send' }, null, null);
    nowMs = 2_000_000;
    store.create(MINE, 'other', { heading: 'other' }, null, null);
    nowMs = 3_000_000;
    store.create(MINE, 'fp', { heading: 'second send' }, null, null);

    expect(store.recentArgs(5)).toEqual([
      { heading: 'second send' },
      { heading: 'other' },
    ]);
  });

  // A finished file another app run saved, mine, with `finished` left out
  // when null, as a file written before the field existed holds it.
  async function writeFinished(
    id: string,
    updated: number,
    finished: number | null,
  ): Promise<void> {
    const { finished: _finished, ...legacy } = foreignForm(id, `fp-${id}`);
    const form = {
      ...legacy,
      outcome: 'submitted',
      updated,
      ...(finished === null ? {} : { finished }),
    };
    await files.write(formPath(id), JSON.stringify(form));
  }

  // Breaks if a collect hands out finished forms in open or write order, or
  // takes a returned, excluded or foreign form.
  it.each<{
    case: string;
    excluding?: string[];
    save: (store: AgentFormStore) => Promise<string[]>;
  }>([
    {
      case: 'oldest first by finish time, not by open order',
      save: async (store) => {
        const opensFirst = store.create(MINE, 'fp', ARGS, null, null);
        const opensLater = store.create(MINE, 'fp2', ARGS, null, null);
        nowMs = 2_000_000;
        store.finish(opensLater, 'submitted', withNote(''));
        nowMs = 3_000_000;
        store.finish(opensFirst, 'cancelled', withNote(''));
        return [opensLater.id, opensFirst.id];
      },
    },
    {
      case: 'by finish time where a later write re-stamps updated',
      save: async (store) => {
        const first = store.create(MINE, 'fp', ARGS, null, null);
        const second = store.create(MINE, 'fp2', ARGS, null, null);
        nowMs = 2_000_000;
        store.finish(first, 'submitted', withNote(''));
        nowMs = 3_000_000;
        store.finish(second, 'submitted', withNote(''));
        nowMs = 4_000_000;
        store.markMessagePosted(first);
        return [first.id, second.id];
      },
    },
    {
      case: 'a file with no finish time placed by its updated',
      save: async (store) => {
        await writeFinished('9-late', 9, null);
        await writeFinished('8-stamped', 20, 8);
        await writeFinished('7-early', 7, null);
        await store.load();
        return ['7-early', '8-stamped', '9-late'];
      },
    },
    {
      case: 'passing over excluded ids',
      excluding: ['excluded'],
      save: async () => {
        await writeFinished('excluded', 5, 5);
        await writeFinished('kept', 6, 6);
        return ['kept'];
      },
    },
    {
      case: 'only those not returned',
      save: async (store) => {
        const returned = store.create(MINE, 'fp', ARGS, null, null);
        store.finish(returned, 'submitted', withNote(''));
        store.markReturned(returned);
        store.create(MINE, 'fp-open', ARGS, null, null);
        const unreturned = store.create(MINE, 'fp2', ARGS, null, null);
        store.finish(unreturned, 'cancelled', withNote(''));
        return [unreturned.id];
      },
    },
    {
      case: "only the owner's",
      save: async (store) => {
        const theirs = store.create(THEIRS, 'fp', ARGS, null, null);
        store.finish(theirs, 'submitted', withNote(''));
        return [];
      },
    },
  ])('unreturnedFinished lists $case', async ({ excluding, save }) => {
    const store = storeIn(formsDir);
    const expected = await save(store);
    await store.flushed();
    await store.load();

    const listed = store.unreturnedFinished(
      MINE,
      new Set(excluding ?? []),
      NO_CLAIMS,
    );

    expect(listed.map((record) => record.id)).toEqual(expected);
  });

  // Breaks if a collect by round id reaches another owner's form.
  it.each<{ case: string; owner: AgentFormOwnerRef; isFound: boolean }>([
    { case: 'its own form', owner: MINE, isFound: true },
    { case: "null for another owner's form", owner: THEIRS, isFound: false },
  ])('ownedForm finds $case', ({ owner, isFound }) => {
    const store = storeIn(formsDir);
    const record = store.create(owner, 'fp', ARGS, null, null);
    store.finish(record, 'submitted', withNote(''));

    expect(store.ownedForm(MINE, record.id, NO_CLAIMS)).toBe(
      isFound ? record : null,
    );
    expect(store.ownedForm(MINE, 'no-such-id', NO_CLAIMS)).toBeNull();
  });

  // Breaks if a form opened at once, its finish time or its posted approval
  // is lost at an app quit, or an older file reads them wrong.
  it.each<{
    case: string;
    write: () => Promise<string>;
    expected: Pick<SavedAgentForm, 'at_once' | 'finished' | 'message_posted'>;
  }>([
    {
      case: 'written with them',
      write: async () => {
        const writer = storeIn(formsDir);
        const record = writer.create(MINE, 'fp', ARGS, null, null, {}, true);
        nowMs = 2_000_000;
        writer.finish(record, 'submitted', withNote('done'));
        writer.markMessagePosted(record);
        await writer.flushed();
        return record.id;
      },
      expected: { at_once: true, finished: 2000, message_posted: true },
    },
    {
      case: 'written before they existed',
      write: async () => {
        const {
          at_once: _atOnce,
          finished: _finished,
          message_posted: _messagePosted,
          ...legacy
        } = foreignForm('9-0000000a', 'fp');
        await files.write(formPath(legacy.id), JSON.stringify(legacy));
        return legacy.id;
      },
      expected: { at_once: false, finished: null, message_posted: false },
    },
  ])(
    'reads at_once, finished and message_posted back from a file $case',
    async ({ write, expected }) => {
      const id = await write();
      const store = storeIn(formsDir);

      await store.load();

      expect(store.ownedForm(MINE, id, NO_CLAIMS)).toMatchObject(expected);
    },
  );

  // Breaks if the reopen after an app quit reads a finished or foreign file,
  // or reopens the forms newest first.
  it.each<{
    case: string;
    save: (store: AgentFormStore) => SavedAgentForm[];
  }>([
    {
      case: "the owner's open forms, oldest first, not in save order",
      save: (store) => {
        nowMs = 2_000_000;
        const newer = store.create(MINE, 'fp2', ARGS, null, null);
        nowMs = 1_000_000;
        const older = store.create(MINE, 'fp', ARGS, null, null);
        return [older, newer];
      },
    },
    {
      case: "never another owner's",
      save: (store) => {
        const mine = store.create(MINE, 'fp', ARGS, null, null);
        nowMs = 2_000_000;
        store.create(THEIRS, 'fp2', ARGS, null, null);
        return [mine];
      },
    },
    {
      case: 'never a finished one',
      save: (store) => {
        const open = store.create(MINE, 'fp', ARGS, null, null);
        nowMs = 2_000_000;
        const finished = store.create(MINE, 'fp2', ARGS, null, null);
        store.finish(finished, 'submitted', withNote('done'));
        return [open];
      },
    },
  ])('openOwned lists $case', ({ save }) => {
    const store = storeIn(formsDir);
    const expected = save(store).map((record) => record.id);

    expect(store.openOwned(MINE, NO_CLAIMS).map((record) => record.id)).toEqual(
      expected,
    );
  });

  it('lets the project folder decide when there is no session id', () => {
    const inFolder: AgentFormOwnerRef = {
      rowId: 'row-1',
      sessionId: null,
      projectDir: '/p',
    };
    const store = storeIn(formsDir);
    const mine = store.create(inFolder, 'fp', ARGS, null, null);
    store.finish(mine, 'submitted', withNote(''));
    const theirs = store.create(
      { ...inFolder, projectDir: '/q' },
      'fp',
      ARGS,
      null,
      null,
    );
    store.finish(theirs, 'submitted', withNote(''));

    expect(
      store
        .unreturnedFinished(inFolder, NONE, NO_CLAIMS)
        .map((record) => record.id),
    ).toEqual([mine.id]);
  });

  it('isOwnedBy_WindowsCaseDiffers_Owned', () => {
    const store = storeIn(formsDir, windowsPaths);
    const record = store.create(
      { rowId: 'row-1', sessionId: null, projectDir: 'C:\\Dev\\App' },
      'fp',
      ARGS,
      null,
      null,
    );
    store.finish(record, 'submitted', withNote(''));

    expect(
      store
        .unreturnedFinished(
          { rowId: 'row-1', sessionId: null, projectDir: 'c:\\dev\\app' },
          NONE,
          NO_CLAIMS,
        )
        .map((found) => found.id),
    ).toEqual([record.id]);
  });

  it('finds nothing as mine with neither a session id nor a project folder, yet still pre-fills', () => {
    const nobody: AgentFormOwnerRef = {
      rowId: 'row-1',
      sessionId: null,
      projectDir: null,
    };
    const store = storeIn(formsDir);
    const record = store.create(nobody, 'fp', ARGS, null, null);
    store.finish(record, 'submitted', withNote(''));

    expect(store.unreturnedFinished(nobody, NONE, NO_CLAIMS)).toEqual([]);
    expect(store.newestFor('fp')?.id).toBe(record.id);
  });

  // Breaks if `load` settles before the prune has run, so a call waiting on
  // it still finds an expired form.
  it('prunes only files last written before the retention window, before load settles', async () => {
    const writer = storeIn(formsDir);
    nowMs = 2_000_000_000_000 - (RETENTION_SECONDS + 60) * 1000;
    writer.create(MINE, 'old', ARGS, null, null);
    await writer.flushed();
    nowMs = 2_000_000_000_000;
    const recent = writer.create(MINE, 'recent', ARGS, null, null);
    await writer.flushed();
    const store = storeIn(formsDir);

    await store.load();

    expect(await formFiles()).toEqual([`${recent.id}.json`]);
    expect(store.newestFor('old')).toBeNull();
    expect(store.newestFor('recent')?.id).toBe(recent.id);
  });

  it('prunes a page copy or picture past the window only when no form left names it', async () => {
    const copy = (name: string) => `${formsDir}/pages/${name}`;
    nowMs = 2_000_000_000_000 - (RETENTION_SECONDS + 60) * 1000;
    for (const name of ['named.html', 'pictured.png', 'unnamed.html']) {
      await files.write(copy(name), name);
    }
    nowMs = 2_000_000_000_000;
    await files.write(copy('new.html'), 'new');
    const writer = storeIn(formsDir);
    writer.create(MINE, 'recent', ARGS, null, null, {}, false, {
      pages: { '/work/a.html': copy('named.html') },
      pictures: {
        key: [{ path: copy('pictured.png'), alt: 'Mock', isReference: true }],
      },
    });
    await writer.flushed();

    await storeIn(formsDir).load();

    const left = await files.list(`${formsDir}/pages`);
    expect(left.map((entry) => entry.path).toSorted()).toEqual([
      'named.html',
      'new.html',
      'pictured.png',
    ]);
  });

  it('retains saved forms for at least the 90 days retro backfills', () => {
    // retro (the marketplace's scripts/retro, ledger.STALE_DAYS) backfills 90
    // days and reads these files, so pruning sooner would starve it.
    expect(RETENTION_SECONDS).toBeGreaterThanOrEqual(90 * 24 * 60 * 60);
  });

  it('prunes a temp file a crash left, by the same age rule', async () => {
    nowMs = 2_000_000_000_000 - (RETENTION_SECONDS + 60) * 1000;
    await files.write(`${formsDir}/stale.json.tmp`, '{');
    await files.write(`${formsDir}/.stale.json.0000abcd.tmp`, '{');
    nowMs = 2_000_000_000_000;
    await files.write(`${formsDir}/fresh.json.tmp`, '{');
    await files.write(`${formsDir}/.fresh.json.0000abcd.tmp`, '{');
    const store = storeIn(formsDir);

    await store.load();
    await store.flushed();

    expect(
      (await files.list(formsDir))
        .map((entry) => entry.path)
        .filter((name) => name.endsWith('.tmp'))
        .toSorted(),
    ).toEqual(['.fresh.json.0000abcd.tmp', 'fresh.json.tmp']);
  });

  it('skips a corrupt file and a file that is not an object', async () => {
    const writer = storeIn(formsDir);
    const record = writer.create(MINE, 'fp', ARGS, null, null);
    await writer.flushed();
    await files.write(formPath('broken'), '{not json');
    await files.write(formPath('list'), '[1, 2]');
    const store = storeIn(formsDir);

    await store.load();

    expect(store.newestFor('fp')?.id).toBe(record.id);
  });

  it('never reads a leftover temp file as a form', async () => {
    const writer = storeIn(formsDir);
    const record = writer.create(MINE, 'fp', ARGS, null, null);
    await writer.flushed();
    const leftover = {
      ...savedFormJson(record),
      id: 'leftover',
      updated: 9_999_999,
    };
    await files.write(
      `${formsDir}/leftover.json.tmp`,
      JSON.stringify(leftover),
    );
    const store = storeIn(formsDir);

    await store.load();

    expect(store.newestFor('fp')?.id).toBe(record.id);
  });

  it('loads a file holding a field this version does not know', async () => {
    const writer = storeIn(formsDir);
    const record = writer.create(MINE, 'fp', ARGS, null, null);
    await writer.flushed();
    const data = await savedForm(record.id);
    await files.write(
      formPath(record.id),
      JSON.stringify({ ...data, added_later: true }),
    );
    const store = storeIn(formsDir);

    await store.load();

    const loaded = store.newestFor('fp');
    expect(loaded).not.toBeNull();
    expect(loaded?.id).toBe(record.id);
    expect(loaded?.fields).toEqual({ added_later: true });
    store.finish(loaded as SavedAgentForm, 'cancelled', null);
    await store.flushed();
    expect(await savedForm(record.id)).toMatchObject({
      outcome: 'cancelled',
      added_later: true,
    });
  });

  it('loads a file the Python forms server wrote', async () => {
    await files.write(
      formPath('1700000000-0a1b2c3d'),
      '{"id": "1700000000-0a1b2c3d", "fingerprint": "fp-python", ' +
        '"args": {"heading": "h"}, "body": {"note": "caf\\u00e9", ' +
        '"answers": [{"index": 1, "choice": 2, "not_applicable": false, ' +
        '"what": "", "why": ""}]}, "outcome": "submitted", "returned": false, ' +
        '"session_id": "s1", "project_dir": "/p", "tool_use_id": null, ' +
        '"created": 1700000000.25, "updated": 1700000001.5}',
    );
    const store = storeIn(formsDir);

    await store.load();

    expect(store.unreturnedFinished(MINE, NONE, NO_CLAIMS)[0]).toMatchObject({
      id: '1700000000-0a1b2c3d',
      fingerprint: 'fp-python',
      outcome: 'submitted',
      auto_answered: false,
      created: 1700000000.25,
      body: { note: 'café' },
    });
  });

  it('logs and throws nothing when the folder cannot be written', async () => {
    const store = storeIn(formsDir, posixPaths, unwritable());

    const record = store.create(MINE, 'fp', ARGS, null, null);
    store.finish(record, 'submitted', withNote(''));
    const autoAnswered = store.createAutoAnswered(
      MINE,
      'fp-auto',
      ARGS,
      null,
      null,
    );
    await store.flushed();

    expect(logLines.some((line) => line.includes(record.id))).toBe(true);
    expect(logLines.some((line) => line.includes(autoAnswered.id))).toBe(true);
    expect(autoAnswered).toMatchObject({ outcome: 'submitted' });
    expect(store.newestFor('fp')?.id).toBe(record.id);
  });

  it("rejects with a draft's failed write and the disk's reason", async () => {
    const store = storeIn(formsDir, posixPaths, unwritable());
    const record = store.create(MINE, 'fp', ARGS, null, null);

    await expect(store.saveBody(record, withNote('half'))).rejects.toThrow(
      record.id,
    );
  });

  // Breaks if the watch is not opened, or its change is not merged.
  it('finds a form another app writes after load', async () => {
    const store = storeIn(formsDir);
    await store.load();

    await files.write(
      formPath('9-0000000a'),
      JSON.stringify(foreignForm('9-0000000a', 'other')),
    );
    await store.flushed();

    expect(store.newestFor('other')?.id).toBe('9-0000000a');
  });

  it('drops a form another app deletes', async () => {
    const store = storeIn(formsDir);
    await store.load();
    const record = store.create(MINE, 'fp', ARGS, null, null);
    await store.flushed();

    files.remove(formPath(record.id));
    await store.flushed();

    expect(store.newestFor('fp')).toBeNull();
  });

  // Breaks if any reported copy replaces the entry.
  it.each([
    { case: 'an older copy', offsetSeconds: -1, keepsOwn: true },
    { case: 'an equal copy', offsetSeconds: 0, keepsOwn: true },
    { case: 'a newer copy', offsetSeconds: 1, keepsOwn: false },
  ])(
    'keeps the newer of its own record and a reported copy: $case',
    async ({ offsetSeconds, keepsOwn }) => {
      const store = storeIn(formsDir);
      await store.load();
      const record = store.create(MINE, 'fp', ARGS, withNote('own'), null);
      await store.flushed();

      await files.write(
        formPath(record.id),
        JSON.stringify({
          ...savedFormJson(record),
          body: withNote('copy'),
          updated: record.updated + offsetSeconds,
        }),
      );
      await store.flushed();

      if (keepsOwn) {
        expect(store.newestFor('fp')).toBe(record);
      } else {
        expect(store.newestFor('fp')?.body).toEqual(withNote('copy'));
      }
    },
  );

  // Breaks if a rescan drops an id whose write is still queued. A held write
  // of another form holds the queue, so the rescan runs while the form's own
  // write waits behind it; the watch passes on no change, so nothing re-adds
  // the form once its write lands.
  it('keeps a form whose write is still queued when a rescan misses its file', async () => {
    const held = Promise.withResolvers<void>();
    const watched = missingWatch(heldWrites(held.promise).files);
    const store = storeIn(formsDir, posixPaths, watched.files);
    await store.load();
    store.create(MINE, 'first', ARGS, null, null);

    watched.missed();
    const record = store.create(MINE, 'fp', ARGS, null, null);
    held.resolve();
    await store.flushed();

    expect(store.newestFor('fp')?.id).toBe(record.id);
  });

  // Breaks if a rescan drops an id whose last write failed.
  it('keeps a form whose write failed when a rescan misses its file', async () => {
    const watched = missingWatch(unwritable());
    const store = storeIn(formsDir, posixPaths, watched.files);
    await store.load();
    const record = store.create(MINE, 'fp', ARGS, null, null);
    await store.flushed();

    watched.missed();
    await store.flushed();

    expect(store.newestFor('fp')?.id).toBe(record.id);
  });

  // Breaks if a rescan drops an id whose file it could not read.
  it('keeps a form and logs when a rescan cannot read its file', async () => {
    let isFailing = false;
    const watched = missingWatch({
      ...files,
      read: (path) =>
        isFailing ? Promise.reject(new Error('EIO')) : files.read(path),
    });
    const store = storeIn(formsDir, posixPaths, watched.files);
    await store.load();
    const record = store.create(MINE, 'fp', ARGS, null, null);
    await store.flushed();

    isFailing = true;
    watched.missed();
    await store.flushed();

    expect(store.newestFor('fp')?.id).toBe(record.id);
    expect(logLines).toContain(`could not read ${record.id}.json: EIO`);
  });

  // Breaks if `onMissed` is ignored.
  it('rescans the folder when the watch may have missed changes', async () => {
    const watched = missingWatch(files);
    const store = storeIn(formsDir, posixPaths, watched.files);
    await store.load();
    await files.write(
      formPath('9-0000000a'),
      JSON.stringify(foreignForm('9-0000000a', 'other')),
    );
    await store.flushed();
    expect(store.newestFor('other')).toBeNull();

    watched.missed();
    await store.flushed();

    expect(store.newestFor('other')?.id).toBe('9-0000000a');
  });

  // Breaks if writes run in parallel.
  it('writes in call order behind a held write', async () => {
    const held = Promise.withResolvers<void>();
    const holding = heldWrites(held.promise);
    const store = storeIn(formsDir, posixPaths, holding.files);

    const record = store.create(MINE, 'fp', ARGS, null, null);
    store.finish(record, 'submitted', withNote('done'));
    await waitForQueuedWork();
    expect(holding.calls()).toBe(1);

    held.resolve();
    await store.flushed();

    expect(holding.calls()).toBe(2);
    expect((await savedForm(record.id)).body).toEqual(withNote('done'));
  });

  it('logs a failed markReturned and still holds the form returned', async () => {
    let isFailing = false;
    const store = storeIn(formsDir, posixPaths, {
      ...files,
      write: (path, text) =>
        isFailing
          ? Promise.reject(new Error('EBUSY'))
          : files.write(path, text),
    });
    const record = store.create(MINE, 'fp', ARGS, null, null);
    store.finish(record, 'submitted', withNote('done'));
    await store.flushed();

    isFailing = true;
    store.markReturned(record);
    await store.flushed();

    expect(store.unreturnedFinished(MINE, NONE, NO_CLAIMS)).toEqual([]);
    expect(logLines.some((line) => line.includes(record.id))).toBe(true);
  });

  it('finds a saved form after load when the folder cannot be watched', async () => {
    const writer = storeIn(formsDir);
    const record = writer.create(MINE, 'fp', ARGS, null, null);
    await writer.flushed();
    const store = storeIn(formsDir, posixPaths, {
      ...files,
      watch: () => {
        throw new Error('EMFILE');
      },
    });

    await store.load();

    expect(store.newestFor('fp')?.id).toBe(record.id);
    expect(logLines).toContain('form folder not watched: EMFILE');
  });
});
