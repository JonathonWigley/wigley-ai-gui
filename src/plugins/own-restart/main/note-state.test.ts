import { describe, expect, it } from 'vitest';
import { createMemoryFiles } from '../../../shared/memory-files';
import { loadNoteStates, NOTE_STATE_FILE, type NoteState } from './note-state';

const READY: NoteState = {
  hostSessionId: 'host-a',
  isReady: true,
  reason: 'auto',
  failures: 0,
};

const FAILED: NoteState = {
  ...READY,
  isReady: false,
  failures: 1,
  lastFailure: { at: 1000, why: 'swap: carry-over build failed: timed out' },
};

describe('loadNoteStates', () => {
  it('load_SavedFile_ReadsGoodStatesOnly', async () => {
    const data = createMemoryFiles();
    const logged: string[] = [];
    await data.write(
      NOTE_STATE_FILE,
      JSON.stringify({
        'row-bad': { ...READY, failures: 'two' },
        'row-1': READY,
        'row-2': FAILED,
      }),
    );

    const states = await loadNoteStates(data, (line) => logged.push(line));

    expect(states.of('row-1', 'host-a')).toEqual(READY);
    expect(states.of('row-2', 'host-a')).toEqual(FAILED);
    expect(states.of('row-bad', 'host-a')).toBeNull();
    expect(logged).toEqual([expect.stringContaining('row-bad')]);
  });
});
