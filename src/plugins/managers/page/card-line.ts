import {
  type RowActivitySource,
  rowNeedsYou,
  topActivity,
} from '../../sessions/contract';
import type { ManagerCardLineInput, ManagerState } from '../layouts/layout';

// What a manager's card line is drawn from: the row's activities in `sessions.activity`, whether its row is marked,
// the summaries of the messages waiting on its hold in `chat.session` (null while no hold is up), whether `forms.held`
// holds a round it reviews, whether its chat clock runs, and how many of its initiatives are open.
export interface ManagerCardFacts {
  activities: readonly RowActivitySource[];
  marked: boolean;
  held: readonly string[] | null;
  reviewing: boolean;
  working: boolean;
  open: number;
}

const STATE_WORDS: Record<Exclude<ManagerState, 'held'>, string> = {
  error: 'error',
  reviewing: "reviewing a worker's form",
  working: 'working',
  idle: 'idle',
};

// The manager's card line: no state while the row needs the user (`rowNeedsYou`; its Needs you Tag says it), else
// `error` while any source's activity is an error, else `held` while a hold is up, else `reviewing`, else `working`,
// else `idle`; then ` · <n> open` while any initiative is open. `text` is `''` when both are left out.
export function managerCardLine(facts: ManagerCardFacts): ManagerCardLineInput {
  const state = managerState(facts);
  const waiting = state === 'held' ? (facts.held ?? []) : [];
  const word = state === null ? null : stateWord(state, waiting.length);
  const pieces = [word, facts.open > 0 ? `${facts.open} open` : null];
  return {
    state,
    word,
    open: facts.open,
    waiting,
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
