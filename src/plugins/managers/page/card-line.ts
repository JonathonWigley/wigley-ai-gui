import type { ChatSessionInfo } from '../../chat/contract';
import {
  type RowActivitySource,
  type RowTag,
  rowNeedsYou,
  topActivity,
} from '../../sessions/contract';

// What a manager card's title tags are drawn from: the row's activities in `sessions.activity`, whether its row is
// marked and whether it is the focused pane's session (`sessions.active`, the side bar's selected row, which hides the
// mark's label), its session in `chat.session` (`headless` and `blocked`; null for a row chat does not hold), the count of messages
// waiting on its stop hold in `mailbox.views` (null while no hold is up), the profile name chat draws under its row
// (null for none), and how many of its initiatives need the user (`needYouCount`).
export interface ManagerCardFacts {
  activities: readonly RowActivitySource[];
  marked: boolean;
  selected: boolean;
  session: Pick<ChatSessionInfo, 'headless' | 'blocked'> | null;
  held: number | null;
  profile: string | null;
  needYou: number;
}

// The card's title tags, each by the row tag source that sets it, in the order they draw; null takes a tag off.
export interface ManagerCardTags {
  headless: RowTag | null;
  profile: RowTag | null;
  error: RowTag | null;
  limit: RowTag | null;
  needsYou: RowTag | null;
}

const HEADLESS_TAG: RowTag = { text: 'Headless', tone: 'accent' };
const ERROR_TAG: RowTag = { text: 'Error', tone: 'error' };
// As chat's limit activity draws on every other card: tinted, with the warning edge.
const LIMIT_TAG: RowTag = {
  text: 'Limit reached',
  tone: 'warning',
  emphasis: 'raised',
};
// As the row's own Needs you label draws: solid, with the attention edge.
const NEEDS_YOU_TAG: RowTag = {
  text: 'Needs you',
  tone: 'attention',
  emphasis: 'urgent',
};

// A manager card's title tags: `Headless` on a headless session, its profile's name, `Error` while any source's
// activity is an error, `Limit reached` while a limit that resets by itself blocks it, and `Needs you` while it is held or any initiative needs the user, unless the row's own
// Needs you label already shows (`rowNeedsYou`, its mark counting only while the row is not the selected row, as the
// side bar draws it), so the card says it once.
export function managerCardTags(facts: ManagerCardFacts): ManagerCardTags {
  const { session } = facts;
  const isError = facts.activities.some(
    ({ activity }) => activity.tone === 'error',
  );
  const resetsAt = session?.blocked?.resetsAt ?? null;
  const isWaiting = facts.held !== null || facts.needYou > 0;
  const showsNeedsYou = rowNeedsYou(
    topActivity(facts.activities),
    facts.marked && !facts.selected,
  );
  return {
    headless: session?.headless === true ? HEADLESS_TAG : null,
    profile:
      facts.profile === null ? null : { text: facts.profile, tone: 'neutral' },
    error: isError ? ERROR_TAG : null,
    limit: resetsAt === null ? null : LIMIT_TAG,
    needsYou: isWaiting && !showsNeedsYou ? NEEDS_YOU_TAG : null,
  };
}

// The tags' texts in draw order, as the page logs them; `none` for none.
export function cardTagsText(tags: ManagerCardTags): string {
  const texts = [
    tags.headless,
    tags.profile,
    tags.error,
    tags.limit,
    tags.needsYou,
  ]
    .filter((tag) => tag !== null)
    .map((tag) => tag.text);
  return texts.length === 0 ? 'none' : texts.join(', ');
}
