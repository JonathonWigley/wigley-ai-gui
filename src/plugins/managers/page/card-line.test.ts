import { describe, expect, it } from 'vitest';
import {
  NEEDS_YOU_ACTIVITY,
  type RowActivity,
  type RowActivitySource,
} from '../../sessions/contract';
import {
  cardTagsText,
  type ManagerCardFacts,
  managerCardTags,
} from './card-line';

const WORKING: RowActivity = { word: 'working', tone: 'running', rank: 20 };
const ERROR: RowActivity = { word: 'error', tone: 'error', rank: 30 };
const DONE: RowActivity = { word: 'done', tone: 'success', rank: 10 };

function sources(...activities: RowActivity[]): RowActivitySource[] {
  return activities.map((activity, index) => ({
    sourceId: `source ${index}`,
    activity,
  }));
}

const SESSION = { headless: false, blocked: null };
const QUIET: ManagerCardFacts = {
  activities: [],
  marked: false,
  selected: false,
  session: SESSION,
  held: null,
  profile: 'p',
  needYou: 0,
};

describe('managerCardTags', () => {
  // Breaks if a tag shows without its cause or misses one, Needs you misses a hold or an ask, shows twice beside the
  // row's own label or hides behind a mark the selection hides, an error under a higher-ranked activity is missed, or a
  // row with no profile name gets a profile tag.
  it.each<{ case: string; facts: ManagerCardFacts; text: string }>([
    { case: 'quiet', facts: QUIET, text: 'p' },
    {
      case: 'no chat session, a profile by its folder',
      facts: { ...QUIET, session: null },
      text: 'p',
    },
    {
      case: 'no profile',
      facts: { ...QUIET, session: null, profile: null },
      text: 'none',
    },
    {
      case: 'headless',
      facts: { ...QUIET, session: { ...SESSION, headless: true } },
      text: 'Headless, p',
    },
    {
      case: 'a limit that resets by itself',
      facts: {
        ...QUIET,
        session: {
          ...SESSION,
          blocked: { reason: 'limit', message: 'x', resetsAt: 9 },
        },
      },
      text: 'p, Limit reached',
    },
    {
      case: 'held with none waiting',
      facts: { ...QUIET, held: 0 },
      text: 'p, Needs you',
    },
    { case: 'an ask', facts: { ...QUIET, needYou: 2 }, text: 'p, Needs you' },
    {
      case: 'working with an ask',
      facts: { ...QUIET, needYou: 1, activities: sources(WORKING) },
      text: 'p, Needs you',
    },
    {
      case: 'the row already says Needs you',
      facts: { ...QUIET, needYou: 1, activities: sources(NEEDS_YOU_ACTIVITY) },
      text: 'p',
    },
    {
      case: 'marked with no activity: the row says it',
      facts: { ...QUIET, needYou: 1, marked: true },
      text: 'p',
    },
    {
      case: 'marked but selected: the row hides its mark',
      facts: { ...QUIET, needYou: 1, marked: true, selected: true },
      text: 'p, Needs you',
    },
    {
      case: 'error',
      facts: { ...QUIET, activities: sources(ERROR) },
      text: 'p, Error',
    },
    {
      case: 'an error under a done from another source, held',
      facts: {
        ...QUIET,
        held: 1,
        activities: sources(ERROR, { ...DONE, rank: 35 }),
      },
      text: 'p, Error, Needs you',
    },
  ])('tags ($case)', ({ facts, text }) => {
    expect(cardTagsText(managerCardTags(facts))).toBe(text);
  });

  // Breaks if Needs you stops drawing as the row's own label does: solid, with the attention edge.
  it('needsYou_DrawsAsTheRowsOwnLabel', () => {
    expect(managerCardTags({ ...QUIET, needYou: 1 }).needsYou).toEqual({
      text: 'Needs you',
      tone: 'attention',
      emphasis: 'urgent',
    });
  });
});
