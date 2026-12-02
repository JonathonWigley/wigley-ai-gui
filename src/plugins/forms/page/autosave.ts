import type { Timers } from '../../../contracts/ambient';
import type { Disposable } from '../../../contracts/disposable';
import type { PluginLog } from '../../../contracts/log';
import { startAutosave } from '../../../shared/page/autosave';
import type { FormBody } from '../contract';
import type { FormsStore } from './form-state';
import { buildBody } from './round-draft';

export interface RoundAutosaveDeps {
  store: FormsStore;
  // Resolves once main has written the draft; rejects with main's error.
  save(roundId: string, body: FormBody): Promise<void>;
  // Read each time a save is scheduled.
  delayMs(): number;
  onPageHide(listener: () => void): Disposable;
  timers: Timers;
  log: PluginLog;
}

// Saves a round's answers once its edits pause for `delayMs`, each round a
// draft of the shared autosave; a round closed with unsaved edits it keeps
// saves at once.
export function startRoundAutosave(deps: RoundAutosaveDeps): Disposable {
  const { store } = deps;
  return startAutosave({
    subscribe: (listener) => store.subscribe(listener),
    drafts: () => store.get().forms,
    keptDrafts: () => store.get().closedUnsaved,
    idOf: (round) => round.formId,
    bodyOf: buildBody,
    saveStarted: (roundId, revision) =>
      store.dispatch({ type: 'saveStarted', formId: roundId, revision }),
    saveFinished: (roundId, revision, error) =>
      store.dispatch({
        type: 'saveFinished',
        formId: roundId,
        revision,
        error,
      }),
    save: (roundId, body) => deps.save(roundId, body),
    delayMs: () => deps.delayMs(),
    onPageHide: (listener) => deps.onPageHide(listener),
    timers: deps.timers,
    log: deps.log,
  });
}
