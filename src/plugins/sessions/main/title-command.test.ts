import { describe, expect, it } from 'vitest';
import type { SessionTitles } from '../contract';
import { titleProblem } from '../session-title';
import { runSetTitle } from './title-command';

const LIMIT = 10;

interface Row {
  name: string;
  run: { arg: string; targetSessionId?: string; callerSessionId?: string };
  // The session ids still connected.
  open: string[];
  // The error the run throws, or null when it stores.
  error: string | null;
  // Each session's user title after the run.
  user: Record<string, string | null>;
}

const ROWS: Row[] = [
  {
    name: "a run from a session sets that session's user title",
    run: { arg: 'Managers', callerSessionId: 'caller' },
    open: ['caller', 'worker'],
    error: null,
    user: { caller: 'Managers', worker: 'Worker' },
  },
  {
    name: 'a target is renamed in place of the caller',
    run: {
      arg: 'Renamed',
      callerSessionId: 'caller',
      targetSessionId: 'worker',
    },
    open: ['caller', 'worker'],
    error: null,
    user: { caller: 'Mine', worker: 'Renamed' },
  },
  {
    name: "an empty title clears the user's title",
    run: { arg: '', callerSessionId: 'caller' },
    open: ['caller', 'worker'],
    error: null,
    user: { caller: null, worker: 'Worker' },
  },
  {
    name: 'a title past the limit is refused naming it',
    run: { arg: 'x'.repeat(11), callerSessionId: 'caller' },
    open: ['caller', 'worker'],
    error:
      'sessions.setTitle: The title is 11 characters; the limit is 10.',
    user: { caller: 'Mine', worker: 'Worker' },
  },
  {
    name: 'a run naming no session is refused',
    run: { arg: 'Managers' },
    open: ['caller', 'worker'],
    error:
      'sessions.setTitle: run it from a session, or name the session as its target',
    user: { caller: 'Mine', worker: 'Worker' },
  },
  {
    name: 'an ended session is refused',
    run: { arg: 'Managers', callerSessionId: 'caller' },
    open: ['worker'],
    error: 'sessions.setTitle: the session has ended',
    user: { caller: 'Mine', worker: 'Worker' },
  },
];

describe('sessions.setTitle', () => {
  it.each(ROWS)('$name', (row) => {
    const titles: Record<string, SessionTitles> = {
      caller: { user: 'Mine', agent: 'Agent', firstMessage: null },
      worker: { user: 'Worker', agent: null, firstMessage: null },
    };
    const run = () =>
      runSetTitle(
        {
          setUserTitle: (sessionId, title) => {
            const problem =
              title.trim() === '' ? null : titleProblem(title, LIMIT);
            if (problem !== null) {
              throw new Error(problem);
            }
            titles[sessionId].user = title.trim() === '' ? null : title;
          },
          titles: (sessionId) =>
            row.open.includes(sessionId) ? { ...titles[sessionId] } : null,
        },
        row.run,
      );

    if (row.error === null) {
      run();
    } else {
      expect(run).toThrow(row.error);
    }

    expect({
      caller: titles.caller.user,
      worker: titles.worker.user,
    }).toEqual(row.user);
  });
});
