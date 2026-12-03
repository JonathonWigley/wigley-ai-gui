import {
  type RowActivitySource,
  rowNeedsYou,
  topActivity,
} from '../../sessions/contract';
import type { ManagerCardLineInput, ManagerState } from '../layouts/layout';

// What a manager's card line is drawn from: the row's activities in `sessions.activity`, whether its row is marked,
// the summaries of the messages waiting on its hold in `chat.session` (null while no hold is up), whether `forms.held`
// holds a round it reviews, whether its chat clock runs, whether its session compacts, and how many of its initiatives
// need the user (`needYouCount`).
export interface ManagerCardFacts {
  activities: readonly RowActivitySource[];
  marked: boolean;
  held: readonly string[] | null;
  reviewing: boolean;
  working: boolean;
  compacting: boolean;
  needYou: number;
}

const STATE_WORDS: Record<Exclude<ManagerState, 'held'>, string> = {
  compacting: 'compacting',
  error: 'error',
  reviewing: "reviewing a worker's form",
  working: 'working',
  idle: 'idle',
};

// The manager's card line: `compacting` while its session compacts, else no state while the row needs the user
// (`rowNeedsYou`; its Needs you Tag says it), else `error` while any source's activity is an error, else `held` while a
// hold is up, else `reviewing`, else `working`, else `idle`; then ` · <n> need you` while any initiative needs the
// user. `text` is `''` when both are left out.
export function managerCardLine(facts: ManagerCardFacts): ManagerCardLineInput {
  const state = managerState(facts);
  const word =
    state === null ? null : stateWord(state, facts.held?.length ?? 0);
  const pieces = [word, facts.needYou > 0 ? `${facts.needYou} need you` : null];
  return {
    state,
    word,
    needYou: facts.needYou,
    text: pieces.filter((piece) => piece !== null).join(' · '),
  };
}

// `held · <n> waiting`, `held` alone at 0.
function stateWord(state: ManagerState, waiting: number): string {
  if (state !== 'held') {
    return STATE_WORDS[state];
  }
  return waiting === 0 ? 'held' : `held · ${waiting} waiting`;
}

function managerState(facts: ManagerCardFacts): ManagerState | null {
  if (facts.compacting) {
    return 'compacting';
  }
  if (rowNeedsYou(topActivity(facts.activities), facts.marked)) {
    return null;
  }
  if (facts.activities.some(({ activity }) => activity.tone === 'error')) {
    return 'error';
  }
  if (facts.held !== null) {
    return 'held';
  }
  if (facts.reviewing) {
    return 'reviewing';
  }
  return facts.working ? 'working' : 'idle';
}
