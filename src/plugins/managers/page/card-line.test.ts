import { describe, expect, it } from 'vitest';
import {
  NEEDS_YOU_ACTIVITY,
  type RowActivity,
  type RowActivitySource,
} from '../../sessions/contract';
import { type ManagerCardFacts, managerCardLine } from './card-line';

const WORKING: RowActivity = { word: 'working', tone: 'running', rank: 20 };
const ERROR: RowActivity = { word: 'error', tone: 'error', rank: 30 };
const DONE: RowActivity = { word: 'done', tone: 'success', rank: 10 };

function sources(...activities: RowActivity[]): RowActivitySource[] {
  return activities.map((activity, index) => ({
    sourceId: `source ${index}`,
    activity,
  }));
}

const IDLE: ManagerCardFacts = {
  activities: [],
  marked: false,
  held: null,
  reviewing: false,
  working: false,
  compacting: false,
  needYou: 3,
};

describe('managerCardLine', () => {
  // Breaks if a state wins out of turn, compacting yields to Needs you, Needs you stops hiding the other states, an
  // error from a source under a higher-ranked activity is missed, or the count shows at 0 or a separator is left
  // dangling.
  it.each<{ case: string; facts: ManagerCardFacts; text: string }>([
    { case: 'idle', facts: IDLE, text: 'idle · 3 need you' },
    {
      case: 'compacting alone',
      facts: { ...IDLE, needYou: 0, compacting: true },
      text: 'compacting',
    },
    {
      case: 'compacting over needs you, with 2 need you',
      facts: {
        ...IDLE,
        needYou: 2,
        compacting: true,
        activities: sources(NEEDS_YOU_ACTIVITY),
      },
      text: 'compacting · 2 need you',
    },
    {
      case: 'compacting over error',
      facts: { ...IDLE, compacting: true, activities: sources(ERROR) },
      text: 'compacting · 3 need you',
    },
    {
      case: 'compacting over working',
      facts: { ...IDLE, compacting: true, working: true },
      text: 'compacting · 3 need you',
    },
    {
      case: 'working',
      facts: { ...IDLE, working: true, activities: sources(WORKING) },
      text: 'working · 3 need you',
    },
    {
      case: 'reviewing over working',
      facts: { ...IDLE, working: true, reviewing: true },
      text: "reviewing a worker's form · 3 need you",
    },
    {
      case: 'held over reviewing and working, with its waiting count',
      facts: { ...IDLE, working: true, reviewing: true, held: ['a', 'b'] },
      text: 'held · 2 waiting · 3 need you',
    },
    {
      case: 'held with none waiting',
      facts: { ...IDLE, held: [] },
      text: 'held · 3 need you',
    },
    {
      case: 'error over held',
      facts: { ...IDLE, held: ['a'], activities: sources(ERROR) },
      text: 'error · 3 need you',
    },
    {
      case: 'error over reviewing and working',
      facts: {
        ...IDLE,
        working: true,
        reviewing: true,
        activities: sources(ERROR),
      },
      text: 'error · 3 need you',
    },
    {
      case: 'an error under a done from another source',
      facts: { ...IDLE, activities: sources(ERROR, { ...DONE, rank: 35 }) },
      text: 'error · 3 need you',
    },
    {
      case: 'needs you hides the state',
      facts: {
        ...IDLE,
        working: true,
        reviewing: true,
        activities: sources(ERROR, NEEDS_YOU_ACTIVITY),
      },
      text: '3 need you',
    },
    {
      case: 'marked with no activity: needs you',
      facts: { ...IDLE, marked: true, working: true },
      text: '3 need you',
    },
    {
      case: 'marked under an activity: the activity rules',
      facts: {
        ...IDLE,
        marked: true,
        working: true,
        activities: sources(WORKING),
      },
      text: 'working · 3 need you',
    },
    {
      case: 'needs you with none needing you: nothing',
      facts: { ...IDLE, needYou: 0, activities: sources(NEEDS_YOU_ACTIVITY) },
      text: '',
    },
    {
      case: 'none needing you hides the count',
      facts: { ...IDLE, needYou: 0, working: true },
      text: 'working',
    },
  ])('text ($case)', ({ facts, text }) => {
    expect(managerCardLine(facts).text).toBe(text);
  });
});
