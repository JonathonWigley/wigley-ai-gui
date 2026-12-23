import { describe, expect, it } from 'vitest';
import { createPinMarks } from './pin-marks';

function setUp(loud: Record<string, readonly string[] | null>) {
  const rows = new Map(Object.entries(loud));
  const running = new Set(rows.keys());
  const marked: string[] = [];
  const marks = createPinMarks({
    pinnedRows: () => [...rows.keys()],
    processRuns: (rowId) => running.has(rowId),
    loudBlocksOf: (rowId) => rows.get(rowId) ?? null,
    pinsMoved: (rowId) => marked.push(rowId),
  });
  return { marks, rows, running, marked };
}

describe('createPinMarks', () => {
  it('check_FirstSeenThenUnchanged_MarksOnce', () => {
    const { marks, marked } = setUp({ m: ['a'] });

    marks.check();
    marks.check();

    expect(marked).toEqual(['m']);
  });

  it.each<{ change: string; before: string[]; after: string[] }>([
    { change: 'a block changed', before: ['a', 'b'], after: ['a', 'c'] },
    { change: 'a block gone', before: ['a', 'b'], after: ['a'] },
    { change: 'two blocks joined', before: ['a', 'b'], after: ['a\nb'] },
  ])('check_LoudBlocksChanged_MarksAgain: $change', ({ before, after }) => {
    const { marks, rows, marked } = setUp({ m: before, w: ['x'] });
    marks.check();
    marked.length = 0;

    rows.set('m', after);
    marks.check();

    expect(marked).toEqual(['m']);
  });

  it('check_ReadsNotEnded_SkipsUntilTheyHave', () => {
    const { marks, rows, marked } = setUp({ m: null });

    marks.check();
    const whileReading = [...marked];
    rows.set('m', ['a']);
    marks.check();

    expect({ whileReading, marked }).toEqual({
      whileReading: [],
      marked: ['m'],
    });
  });

  it('check_ReadsUnendedAfterAMark_KeepsTheLastBlocks', () => {
    const { marks, rows, marked } = setUp({ m: ['a'] });
    marks.check();

    rows.set('m', null);
    marks.check();
    rows.set('m', ['a']);
    marks.check();

    expect(marked).toEqual(['m']);
  });

  it('check_RestingRow_MarksOnlyAtItsNextProcess', () => {
    const { marks, running, marked } = setUp({ m: ['a'] });
    marks.check();

    running.delete('m');
    marks.check();
    const atRest = [...marked];
    running.add('m');
    marks.check();

    expect({ atRest, marked }).toEqual({ atRest: ['m'], marked: ['m', 'm'] });
  });

  it('check_RowReleased_MarksOnce', () => {
    const { marks, rows, marked } = setUp({ w: ['x'] });
    marks.check();
    marked.length = 0;

    rows.delete('w');
    marks.check();
    marks.check();

    expect(marked).toEqual(['w']);
  });

  it('check_RowSeenThenReleasedBeforeItsFirstCheck_Marks', () => {
    const { marks, rows, marked } = setUp({ w: null });

    marks.see();
    rows.delete('w');
    marks.check();

    expect(marked).toEqual(['w']);
  });

  it('forget_ReleasedRow_IsNotMarked', () => {
    const { marks, rows, marked } = setUp({ w: ['x'] });
    marks.check();
    marked.length = 0;

    rows.delete('w');
    marks.forget('w');
    marks.check();

    expect(marked).toEqual([]);
  });
});
