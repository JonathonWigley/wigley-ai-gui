import { describe, expect, it } from 'vitest';
import type { ManagersState } from '../../managers/contract';
import { type Participant, USER_PARTICIPANT } from '../contract';
import { type ReportingLines, reportingRefusal } from './reporting-lines';

const STATE: ManagersState = {
  managers: {
    m1: { answersForms: false, workerRules: '' },
    m2: { answersForms: true, workerRules: '' },
  },
  workers: { w1a: 'm1', w1b: 'm1', w2: 'm2' },
  ended: {},
};

const NAMES: Readonly<Record<string, string>> = {
  m1: 'M1',
  m2: 'M2',
  w1a: 'W1a',
  w1b: 'W1b',
  w2: 'W2',
  p: 'P',
};

const LINES: ReportingLines = {
  reportsTo: (rowId) =>
    Object.hasOwn(STATE.workers, rowId) ? STATE.workers[rowId] : null,
  isReportedTo: (rowId) => Object.hasOwn(STATE.managers, rowId),
  name: (rowId) => NAMES[rowId],
};

function session(rowId: string): Participant {
  return {
    kind: 'agent',
    rowId,
    agentId: null,
    mirrorId: null,
    name: NAMES[rowId],
  };
}

function subagentOf(rowId: string): Participant {
  return {
    kind: 'agent',
    rowId,
    agentId: 'a7',
    mirrorId: null,
    name: `${NAMES[rowId]} ▸ explorer`,
  };
}

const M1 = session('m1');
const M2 = session('m2');
const W1A = session('w1a');
const W1B = session('w1b');
const W2 = session('w2');
const P = session('p');
const YOU = USER_PARTICIPANT;

const subagentText = (starter: string, target: string) =>
  `a subagent posts only to the session that started it: address "${starter}" instead of "${target}".`;
const subagentThreadText = (starterRow: string, starter: string) =>
  `a subagent posts with an empty to only in thread session:${starterRow}: leave thread and replyTo out, or address "${starter}".`;
const outsideLineText = (target: string, above: string) =>
  `"${target}" is outside your reporting line: you report to "${above}". Address "${above}", or a session that also reports to "${above}".`;
const reportingThreadText = (above: string, ownRow: string) =>
  `a session that reports to "${above}" posts with an empty to only in its own thread session:${ownRow}: leave thread and replyTo out, or address "${above}".`;

describe('reportingRefusal', () => {
  it.each<{
    row: string;
    from: Participant;
    to: Participant[];
    thread: string;
    refusal: string | null;
  }>([
    {
      row: 'subagent to its starter',
      from: subagentOf('w1a'),
      to: [W1A],
      thread: 'session:w1a',
      refusal: null,
    },
    {
      row: 'subagent to the session its starter reports to',
      from: subagentOf('w1a'),
      to: [M1],
      thread: 'session:w1a',
      refusal: subagentText('W1a', 'M1'),
    },
    {
      row: 'subagent to the user',
      from: subagentOf('w1a'),
      to: [YOU],
      thread: 'session:w1a',
      refusal: subagentText('W1a', 'you'),
    },
    {
      row: 'subagent to the thread of its starter',
      from: subagentOf('w1a'),
      to: [],
      thread: 'session:w1a',
      refusal: null,
    },
    {
      row: 'subagent to another thread',
      from: subagentOf('w1a'),
      to: [],
      thread: 'plan-x',
      refusal: subagentThreadText('w1a', 'W1a'),
    },
    {
      row: 'subagent of a plain session to another session',
      from: subagentOf('p'),
      to: [W2],
      thread: 'plan-x',
      refusal: subagentText('P', 'W2'),
    },
    {
      row: 'reporting session to the session it reports to',
      from: W1A,
      to: [M1],
      thread: 'plan-x',
      refusal: null,
    },
    {
      row: 'reporting session to one that reports alongside it',
      from: W1A,
      to: [W1B],
      thread: 'plan-x',
      refusal: null,
    },
    {
      row: 'reporting session to one in another line',
      from: W1A,
      to: [W2],
      thread: 'plan-x',
      refusal: outsideLineText('W2', 'M1'),
    },
    {
      row: 'reporting session to another reported-to session',
      from: W1A,
      to: [M2],
      thread: 'plan-x',
      refusal: outsideLineText('M2', 'M1'),
    },
    {
      row: 'reporting session to a plain session',
      from: W1A,
      to: [P],
      thread: 'plan-x',
      refusal: outsideLineText('P', 'M1'),
    },
    {
      row: 'reporting session to the user',
      from: W1A,
      to: [YOU],
      thread: 'plan-x',
      refusal: outsideLineText('you', 'M1'),
    },
    {
      row: 'reporting session to one allowed and one not',
      from: W1A,
      to: [M1, W2],
      thread: 'plan-x',
      refusal: outsideLineText('W2', 'M1'),
    },
    {
      row: 'reporting session to its own thread',
      from: W1A,
      to: [],
      thread: 'session:w1a',
      refusal: null,
    },
    {
      row: 'reporting session to the thread of another session',
      from: W1A,
      to: [],
      thread: 'session:m1',
      refusal: reportingThreadText('M1', 'w1a'),
    },
    {
      row: 'reported-to session to one reporting to it',
      from: M1,
      to: [W1A],
      thread: 'plan-x',
      refusal: null,
    },
    {
      row: 'reported-to session to another reported-to session',
      from: M1,
      to: [M2],
      thread: 'plan-x',
      refusal: null,
    },
    {
      row: 'reported-to session to a plain session',
      from: M1,
      to: [P],
      thread: 'plan-x',
      refusal: null,
    },
    {
      row: 'reported-to session to the user',
      from: M1,
      to: [YOU],
      thread: 'plan-x',
      refusal: null,
    },
    {
      row: 'reported-to session to one reporting to another',
      from: M1,
      to: [W2],
      thread: 'plan-x',
      refusal: '"W2" reports to "M2": address "M2" instead.',
    },
    {
      row: 'reported-to session to any thread',
      from: M1,
      to: [],
      thread: 'plan-x',
      refusal: null,
    },
    {
      row: 'plain session to one reporting to another',
      from: P,
      to: [W2],
      thread: 'plan-x',
      refusal: null,
    },
    {
      row: 'plain session to several lines',
      from: P,
      to: [W1A, M2],
      thread: 'plan-x',
      refusal: null,
    },
    {
      row: 'plain session to any thread',
      from: P,
      to: [],
      thread: 'plan-x',
      refusal: null,
    },
  ])('reportingRefusal_Rules: $row', ({ from, to, thread, refusal }) => {
    expect(reportingRefusal({ from, to, thread }, LINES)).toBe(refusal);
  });
});
