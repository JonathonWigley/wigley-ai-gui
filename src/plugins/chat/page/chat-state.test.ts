import { describe, expect, it } from 'vitest';
import type { ChatEntry, SessionControl } from '../../../contracts/agent';
import { posixPaths } from '../../../shared/paths/posix-paths';
import { windowsPaths } from '../../../shared/paths/windows-paths';
import type { QueuedMessage } from '../contract';
import {
  applyEntry,
  canPullBack,
  changedControls,
  controlText,
  folderName,
  isTurnUnderway,
  isWorking,
  oldestPendingPermission,
  rowActivity,
  unseenAfterRest,
  unseenAfterTurnEnd,
} from './chat-state';

function user(id: string, text: string): ChatEntry {
  return {
    kind: 'user',
    id,
    at: 1000,
    text,
    images: [],
    delivery: null,
    raw: [],
  };
}

function permission(id: string, answered: boolean): ChatEntry {
  return {
    kind: 'permission',
    id,
    at: 1000,
    toolName: 'Bash',
    input: {},
    summary: '',
    answer: answered ? { allowed: true, reason: null } : null,
    raw: [],
  };
}

function control(id: string, value: string | null): SessionControl {
  return { id, label: id, choices: [], value };
}

describe('chat state', () => {
  // Breaks if mail can be pulled back into the box, or an empty `mail` list
  // counts as mail.
  it.each<{ given: string; mail?: QueuedMessage['mail']; expected: boolean }>([
    { given: 'no mail', expected: true },
    {
      given: 'one mail note',
      mail: [
        {
          id: 7,
          from: 'Worker b',
          kind: 'note',
          subject: 'tests pass',
          copy: false,
          event: false,
        },
      ],
      expected: false,
    },
    { given: 'an empty mail list', mail: [], expected: true },
  ])('canPullBack: $given', ({ mail, expected }) => {
    const message: QueuedMessage = {
      id: 'queued-1',
      text: 'next',
      images: [],
      sentEntryId: null,
      holdReason: null,
      ...(mail === undefined ? {} : { mail }),
    };

    expect(canPullBack(message)).toBe(expected);
  });

  it('applyEntry_SameIdReplacesInPlace', () => {
    const a = user('a', 'first');
    const b = user('b', 'second');
    const aAgain = user('a', 'first, edited');

    expect(applyEntry([a, b], aAgain)).toEqual({
      entries: [aAgain, b],
      added: false,
    });
  });

  it('applyEntry_NewIdAppends', () => {
    const a = user('a', 'first');
    const b = user('b', 'second');
    const c = user('c', 'third');

    expect(applyEntry([a, b], c)).toEqual({ entries: [a, b, c], added: true });
  });

  it('oldestPendingPermission_FirstUnansweredInOrder', () => {
    const entries = [
      user('u', 'hello'),
      permission('permission-1', true),
      permission('permission-2', false),
      permission('permission-3', false),
    ];

    expect(oldestPendingPermission(entries)?.id).toBe('permission-2');
  });

  it('oldestPendingPermission_NonePending_Null', () => {
    const entries = [user('u', 'hello'), permission('permission-1', true)];

    expect(oldestPendingPermission(entries)).toBeNull();
  });

  it('controlText_ChoiceLabelOrRawValue', () => {
    const effort = (value: string | null): SessionControl => ({
      id: 'effort',
      label: 'Effort',
      choices: [
        { value: 'low', label: 'Low' },
        { value: 'high', label: 'High' },
      ],
      value,
    });

    expect(controlText(effort('high'))).toContain('High');
    expect(controlText(effort('max'))).toContain('max');
  });

  it('changedControls_NewOrChangedOnly', () => {
    const before = [control('mode', 'auto'), control('effort', 'medium')];
    const after = [
      control('mode', 'auto'),
      control('effort', 'high'),
      control('model', 'opus'),
    ];

    expect(changedControls(before, after)).toEqual([
      control('effort', 'high'),
      control('model', 'opus'),
    ]);
  });

  it('changedControls_NothingBefore_All', () => {
    const after = [control('mode', 'auto'), control('effort', 'high')];

    expect(changedControls([], after)).toEqual(after);
  });

  it.each([
    { running: true, activity: 'working', expected: true },
    { running: true, activity: 'waiting', expected: false },
    { running: true, activity: 'idle', expected: false },
    { running: false, activity: 'working', expected: false },
  ] as const)(
    'isWorking_RunningAndActivity_TrueOnlyWhenRunningAndWorking: running $running, $activity → $expected',
    ({ running, activity, expected }) => {
      expect(isWorking({ running, activity })).toBe(expected);
    },
  );

  it.each([
    { running: true, activity: 'working', expected: true },
    { running: true, activity: 'waiting', expected: true },
    { running: true, activity: 'idle', expected: false },
    { running: false, activity: 'working', expected: false },
    { running: false, activity: 'waiting', expected: false },
  ] as const)(
    'isTurnUnderway_RunningAndActivity_TrueWhenRunningAndNotIdle: running $running, $activity → $expected',
    ({ running, activity, expected }) => {
      expect(isTurnUnderway({ running, activity })).toBe(expected);
    },
  );

  it.each([
    { activity: 'waiting', background: 0, unseen: null, expected: 'needs you' },
    {
      activity: 'waiting',
      background: 1,
      unseen: 'error',
      expected: 'needs you',
    },
    { activity: 'working', background: 0, unseen: null, expected: 'working' },
    { activity: 'working', background: 0, unseen: 'done', expected: 'working' },
    { activity: 'idle', background: 2, unseen: null, expected: 'working' },
    { activity: 'idle', background: 0, unseen: 'done', expected: 'done' },
    { activity: 'idle', background: 0, unseen: 'error', expected: 'error' },
    { activity: 'idle', background: 0, unseen: null, expected: null },
  ] as const)(
    'rowActivity_ActivityBackgroundAndUnseen_TheRowsWord: $activity, background $background, unseen $unseen → $expected',
    ({ activity, background, unseen, expected }) => {
      expect(
        rowActivity({ activity, background, unseen, blocked: null })?.word ??
          null,
      ).toBe(expected);
    },
  );

  // Breaks if a block hides a turn that runs, or an unseen end hides a block.
  it.each([
    { activity: 'idle', resetsAt: 9, expected: 'limit reached' },
    { activity: 'idle', resetsAt: null, expected: 'needs you' },
    { activity: 'working', resetsAt: 9, expected: 'working' },
  ] as const)(
    'rowActivity_Blocked: $activity, resets at $resetsAt → $expected',
    ({ activity, resetsAt, expected }) => {
      const shown = rowActivity({
        activity,
        background: 0,
        unseen: 'done',
        blocked: { resetsAt },
      });

      expect(shown?.word).toBe(expected);
    },
  );

  it.each([
    { unseen: null, focused: false, background: 0, expected: 'done' },
    { unseen: null, focused: false, background: 1, expected: null },
    { unseen: null, focused: true, background: 0, expected: null },
    { unseen: 'error', focused: false, background: 1, expected: 'error' },
    { unseen: 'error', focused: true, background: 0, expected: 'error' },
    { unseen: 'done', focused: true, background: 0, expected: null },
  ] as const)(
    'unseenAfterTurnEnd_ErrorStaysElseDoneUnlessFocusedOrBackground: $unseen, focused $focused, background $background → $expected',
    ({ unseen, focused, background, expected }) => {
      expect(unseenAfterTurnEnd(unseen, focused, background)).toBe(expected);
    },
  );

  it.each([
    { unseen: null, error: 'boom', wasActive: false, expected: 'error' },
    { unseen: null, error: null, wasActive: true, expected: 'error' },
    { unseen: 'done', error: null, wasActive: false, expected: 'done' },
    { unseen: null, error: null, wasActive: false, expected: null },
  ] as const)(
    'unseenAfterRest_ErrorOrMidTurn_Error: $unseen, error $error, active $wasActive → $expected',
    ({ unseen, error, wasActive, expected }) => {
      expect(unseenAfterRest(unseen, error, wasActive)).toBe(expected);
    },
  );

  it('folderName_LastSegmentTrailingSlashIgnored', () => {
    expect(folderName('/Users/u/dev/app/', posixPaths)).toBe('app');
  });

  it('folderName_WindowsFolder_LastSegment', () => {
    expect(folderName('C:\\_root\\dev\\wigley-ai-gui', windowsPaths)).toBe(
      'wigley-ai-gui',
    );
  });
});
