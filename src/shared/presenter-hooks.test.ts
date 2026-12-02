import { describe, expect, it } from 'vitest';
import type {
  PresenterHook,
  PresenterHookEvent,
  PresenterHookPoint,
} from '../contracts/presenter-route';
import { hookLines } from './presenter-hooks';

function hookAt(stop: PresenterHookPoint, line: string | null): PresenterHook {
  return { stop, line: () => line };
}

function formStop(stop: 'before-user' | 'after-user'): PresenterHookEvent {
  return {
    stop,
    ownerSessionId: 'row-o',
    presentIn: 'row-p',
    formId: 'r-1',
    heading: 'Pick one',
  };
}

const TURN_END: PresenterHookEvent = {
  stop: 'turn-end',
  ownerSessionId: 'row-o',
  presentIn: 'row-p',
  how: 'idle',
};

const THREE_HOOKS = [
  hookAt('before-user', 'a'),
  hookAt('after-user', 'b'),
  hookAt('before-user', 'c'),
];

describe('hookLines', () => {
  it.each([
    {
      given: 'two before-user hooks and an after-user one, at before-user',
      hooks: THREE_HOOKS,
      event: formStop('before-user'),
      lines: ['a', 'c'],
    },
    {
      given: 'the same hooks, at after-user',
      hooks: THREE_HOOKS,
      event: formStop('after-user'),
      lines: ['b'],
    },
    {
      given: 'a null line and a blank line',
      hooks: [hookAt('before-user', null), hookAt('before-user', '  ')],
      event: formStop('before-user'),
      lines: [],
    },
    {
      given: 'no turn-end hook, at turn-end',
      hooks: THREE_HOOKS,
      event: TURN_END,
      lines: [],
    },
  ])('hookLines_PicksThePointsLines: $given', ({ hooks, event, lines }) => {
    expect(hookLines(hooks, event, () => undefined)).toEqual(lines);
  });

  it('hookLines_AThrowingHook_LogsAndGoesOn', () => {
    const log: string[] = [];
    const throwing: PresenterHook = {
      stop: 'before-user',
      line: () => {
        throw new Error('boom');
      },
    };

    const lines = hookLines(
      [throwing, hookAt('before-user', 'x')],
      formStop('before-user'),
      (line) => log.push(line),
    );

    expect({ lines, log }).toEqual({
      lines: ['x'],
      log: ['presenter hook failed at before-user: boom'],
    });
  });
});
