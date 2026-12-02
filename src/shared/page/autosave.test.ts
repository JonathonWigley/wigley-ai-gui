import { describe, expect, it } from 'vitest';
import { fakeTimers } from '../fake-timers.test-support';
import { type DraftRevisions, saveLabel, startAutosave } from './autosave';

interface TestDraft extends DraftRevisions {
  id: string;
  body: string;
}

type Teardown = 'subscription' | 'pageHide';

// Autosave over one unsaved draft `d1` whose save waits on `save`, recording
// each log line, each finished save and each dispose of its subscription and
// page hide listener in `calls`; the dispose `throwing` names throws
// `<name> failed`. `hide` runs the page hide listener, which starts the save.
function autosaveOf(throwing: Teardown | null) {
  const calls: string[] = [];
  const save = Promise.withResolvers<void>();
  let hidden: () => void = () => undefined;
  const teardown = (name: Teardown) => ({
    dispose() {
      calls.push(`${name} disposed`);
      if (throwing === name) {
        throw new Error(`${name} failed`);
      }
    },
  });
  const draft: TestDraft = {
    id: 'd1',
    revision: 2,
    savingRevision: null,
    savedRevision: 1,
    saveError: null,
    body: 'body',
  };
  const autosave = startAutosave<TestDraft, string>({
    subscribe: () => teardown('subscription'),
    drafts: () => [draft],
    idOf: (each) => each.id,
    bodyOf: () => 'body',
    saveStarted: () => undefined,
    saveFinished: (id, _revision, error) =>
      calls.push(`finished ${id}: ${error}`),
    save: () => save.promise,
    delayMs: () => 500,
    onPageHide: (listener) => {
      hidden = listener;
      return teardown('pageHide');
    },
    timers: fakeTimers().timers,
    log: (message) => calls.push(`log ${message}`),
  });
  return { autosave, calls, save, hide: () => hidden() };
}

describe('startAutosave after dispose', () => {
  // Breaks if a save failing after dispose logs or reports, or if a throwing
  // teardown step skips the other.
  it.each<{ row: string; throwing: Teardown | null; error: string | null }>([
    { row: 'no teardown throws', throwing: null, error: null },
    {
      row: 'the subscription dispose throws',
      throwing: 'subscription',
      error: 'subscription failed',
    },
    {
      row: 'the page hide dispose throws',
      throwing: 'pageHide',
      error: 'pageHide failed',
    },
  ])(
    'disposes both listeners and a save failing after reports nothing ($row)',
    async ({ throwing, error }) => {
      const { autosave, calls, save, hide } = autosaveOf(throwing);
      hide();

      if (error === null) {
        autosave.dispose();
      } else {
        expect(() => autosave.dispose()).toThrow(error);
      }
      save.reject(new Error('disk full'));
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(calls).toEqual(['subscription disposed', 'pageHide disposed']);
    },
  );
});

// Unsaved draft `d1` at revision 2 with `body`.
function unsavedDraft(body = 'typed'): TestDraft {
  return {
    id: 'd1',
    revision: 2,
    savingRevision: null,
    savedRevision: 1,
    saveError: null,
    body,
  };
}

// Autosave over drafts the test sets with `change`, which also sets the kept
// drafts and reports the change. Each save waits in `saves` for the test to
// settle it; each save action and log line is recorded in `calls`.
function liveAutosave(isKeeping = true) {
  let drafts: TestDraft[] = [];
  let kept: TestDraft[] = [];
  let listener: () => void = () => undefined;
  const calls: string[] = [];
  const saves: { body: string; settle: PromiseWithResolvers<void> }[] = [];
  const clock = fakeTimers();
  startAutosave<TestDraft, string>({
    subscribe: (next) => {
      listener = next;
      return { dispose: () => undefined };
    },
    drafts: () => drafts,
    ...(isKeeping ? { keptDrafts: () => kept } : {}),
    idOf: (each) => each.id,
    bodyOf: (each) => each.body,
    saveStarted: (id, revision) => calls.push(`started ${id} r${revision}`),
    saveFinished: (id, revision, error) =>
      calls.push(`finished ${id} r${revision}: ${error}`),
    save: (_id, body) => {
      const settle = Promise.withResolvers<void>();
      saves.push({ body, settle });
      return settle.promise;
    },
    delayMs: () => 500,
    onPageHide: () => ({ dispose: () => undefined }),
    timers: clock.timers,
    log: (message) => calls.push(`log ${message}`),
  });
  const change = (next: TestDraft[], nextKept: TestDraft[] = []) => {
    drafts = next;
    kept = nextKept;
    listener();
  };
  return { change, calls, saves, ...clock };
}

describe('startAutosave when a draft leaves', () => {
  // Breaks if a form moved to another session drops what was typed inside
  // the autosave delay from main, or a draft closed for good saves.
  it.each<{ row: string; kept: TestDraft[]; bodies: string[] }>([
    { row: 'kept unsaved', kept: [unsavedDraft('typed')], bodies: ['typed'] },
    { row: 'not kept', kept: [], bodies: [] },
    {
      row: 'kept but saved',
      kept: [{ ...unsavedDraft(), savedRevision: 2 }],
      bodies: [],
    },
  ])('saves its kept edits at once ($row)', ({ kept, bodies }) => {
    const { change, calls, saves, armed } = liveAutosave();
    change([unsavedDraft()]);

    change([], kept);

    expect({
      bodies: saves.map((each) => each.body),
      calls,
      armed: armed.size,
    }).toEqual({ bodies, calls: [], armed: 0 });
  });

  // Breaks if a save of the closed instance marks the draft shown again under
  // its id saved, or a failed one blocks the new instance's save.
  it.each<{ row: string; fails: boolean; calls: string[] }>([
    {
      row: 'succeeded',
      fails: false,
      calls: ['started d1 r2', 'started d1 r2'],
    },
    {
      row: 'failed',
      fails: true,
      calls: [
        'started d1 r2',
        'log draft not saved for d1: disk full',
        'started d1 r2',
      ],
    },
  ])(
    'reports none of its saves to the draft shown again ($row)',
    async ({ fails, calls: expected }) => {
      const { change, calls, saves, fireAll } = liveAutosave();
      change([unsavedDraft()]);
      fireAll();

      change([]);
      const [first] = saves;
      if (fails) {
        first.settle.reject(new Error('disk full'));
      } else {
        first.settle.resolve();
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
      change([unsavedDraft()]);
      fireAll();

      expect(calls).toEqual(expected);
    },
  );
});

describe('startAutosave without keptDrafts', () => {
  // Breaks if a caller whose drafts list empties while locked, such as notes,
  // loses its in-flight save's result and shows Saving… for good.
  it('reports a save finished for a draft that left and came back', async () => {
    const { change, calls, saves, fireAll } = liveAutosave(false);
    change([unsavedDraft()]);
    fireAll();

    change([]);
    change([unsavedDraft()]);
    saves[0].settle.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(calls).toEqual(['started d1 r2', 'finished d1 r2: null']);
  });
});

describe('saveLabel', () => {
  it('shows the failed save message while unsaved', () => {
    expect(saveLabel('unsaved', 'disk full')).toContain('disk full');
  });
});
