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

const RESTART_FAILED: NoteState = { ...FAILED, restartFailed: true };

describe('loadNoteStates', () => {
  it('load_SavedFile_ReadsGoodStatesOnly', async () => {
    const data = createMemoryFiles();
    const logged: string[] = [];
    await data.write(
      NOTE_STATE_FILE,
      JSON.stringify({
        'row-bad': { ...READY, failures: 'two' },
        'row-bad-restart': { ...FAILED, restartFailed: false },
        'row-1': READY,
        'row-2': FAILED,
        'row-3': RESTART_FAILED,
      }),
    );

    const states = await loadNoteStates(data, (line) => logged.push(line));

    expect(states.of('row-1', 'host-a')).toEqual(READY);
    expect(states.of('row-2', 'host-a')).toEqual(FAILED);
    expect(states.of('row-3', 'host-a')).toEqual(RESTART_FAILED);
    expect(states.of('row-bad', 'host-a')).toBeNull();
    expect(states.of('row-bad-restart', 'host-a')).toBeNull();
    expect(logged).toEqual([
      expect.stringContaining('row-bad'),
      expect.stringContaining('row-bad-restart'),
    ]);
  });
});
