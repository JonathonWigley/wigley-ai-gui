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
  open: 3,
};

describe('managerCardLine', () => {
  // Breaks if a state wins out of turn, Needs you stops hiding the state, an error from a source under a higher-ranked
  // activity is missed, or the count shows at 0 or a separator is left dangling.
  it.each<{ case: string; facts: ManagerCardFacts; text: string }>([
    { case: 'idle', facts: IDLE, text: 'idle · 3 open' },
    {
      case: 'working',
      facts: { ...IDLE, working: true, activities: sources(WORKING) },
      text: 'working · 3 open',
    },
    {
      case: 'reviewing over working',
      facts: { ...IDLE, working: true, reviewing: true },
      text: "reviewing a worker's form · 3 open",
    },
    {
      case: 'held over reviewing and working, with its waiting count',
      facts: { ...IDLE, working: true, reviewing: true, held: ['a', 'b'] },
      text: 'held · 2 waiting · 3 open',
    },
    {
      case: 'held with none waiting',
      facts: { ...IDLE, held: [] },
      text: 'held · 3 open',
    },
    {
      case: 'error over held',
      facts: { ...IDLE, held: ['a'], activities: sources(ERROR) },
      text: 'error · 3 open',
    },
    {
      case: 'error over reviewing and working',
      facts: {
        ...IDLE,
        working: true,
        reviewing: true,
        activities: sources(ERROR),
      },
      text: 'error · 3 open',
    },
    {
      case: 'an error under a done from another source',
      facts: { ...IDLE, activities: sources(ERROR, { ...DONE, rank: 35 }) },
      text: 'error · 3 open',
    },
    {
      case: 'needs you hides the state',
      facts: {
        ...IDLE,
        working: true,
        reviewing: true,
        activities: sources(ERROR, NEEDS_YOU_ACTIVITY),
      },
      text: '3 open',
    },
    {
      case: 'marked with no activity: needs you',
      facts: { ...IDLE, marked: true, working: true },
      text: '3 open',
    },
    {
      case: 'marked under an activity: the activity rules',
      facts: {
        ...IDLE,
        marked: true,
        working: true,
        activities: sources(WORKING),
      },
      text: 'working · 3 open',
    },
    {
      case: 'needs you with none open: nothing',
      facts: { ...IDLE, open: 0, activities: sources(NEEDS_YOU_ACTIVITY) },
      text: '',
    },
    {
      case: 'none open hides the count',
      facts: { ...IDLE, open: 0, working: true },
      text: 'working',
    },
  ])('text ($case)', ({ facts, text }) => {
    expect(managerCardLine(facts).text).toBe(text);
  });

  // Breaks if the waiting summaries are lost or reordered while held, or leak out while another state wins.
  it.each<{ case: string; facts: ManagerCardFacts; waiting: string[] }>([
    {
      case: 'held',
      facts: { ...IDLE, held: ['first', 'second'] },
      waiting: ['first', 'second'],
    },
    {
      case: 'an error over a hold',
      facts: { ...IDLE, held: ['first'], activities: sources(ERROR) },
      waiting: [],
    },
    {
      case: 'needs you over a hold',
      facts: { ...IDLE, held: ['first'], marked: true },
      waiting: [],
    },
  ])('waiting ($case)', ({ facts, waiting }) => {
    expect(managerCardLine(facts).waiting).toEqual(waiting);
  });
});
