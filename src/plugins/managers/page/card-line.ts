import {
  type RowActivitySource,
  rowNeedsYou,
  topActivity,
} from '../../sessions/contract';
import type { ManagerCardLineInput, ManagerState } from '../layouts/layout';

// What a manager's card line is drawn from: the row's activities in `sessions.activity`, whether its row is marked,
// whether `forms.held` holds a round it reviews, whether its chat clock runs, whether its session compacts, and how
// many of its initiatives need the user (`needYouCount`).
export interface ManagerCardFacts {
  activities: readonly RowActivitySource[];
  marked: boolean;
  reviewing: boolean;
  working: boolean;
  compacting: boolean;
  needYou: number;
}

const STATE_WORDS: Record<ManagerState, string> = {
  compacting: 'compacting',
  error: 'error',
  reviewing: "reviewing a worker's form",
  working: 'working',
  idle: 'idle',
};

// The manager's card line: `compacting` while its session compacts, else no state while the row needs the user
// (`rowNeedsYou`; its Needs you Tag says it), else `error` while any source's activity is an error, else `reviewing`,
// else `working`, else `idle`; then ` · <n> need you` while any initiative needs the user. `text` is `''` when both are
// left out.
export function managerCardLine(facts: ManagerCardFacts): ManagerCardLineInput {
  const state = managerState(facts);
  const word = state === null ? null : STATE_WORDS[state];
  const pieces = [word, facts.needYou > 0 ? `${facts.needYou} need you` : null];
  return {
    state,
    word,
    needYou: facts.needYou,
    text: pieces.filter((piece) => piece !== null).join(' · '),
  };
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
  if (facts.reviewing) {
    return 'reviewing';
  }
  return facts.working ? 'working' : 'idle';
}
