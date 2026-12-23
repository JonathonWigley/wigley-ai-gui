import { describe, expect, it } from 'vitest';
import type { Delivery, EventData, MailKind } from '../contract';
import { mailMessage, stoppedWorker } from './mail-store.test-support';
import { deliveryOf } from './policy';

function stopData(
  fields: Pick<
    Extract<EventData, { kind: 'worker-stopped' }>,
    'needsManager' | 'terminal' | 'waitingOn'
  >,
): EventData {
  return {
    kind: 'worker-stopped',
    worker: stoppedWorker('row-w1'),
    refusal: null,
    ...fields,
  };
}

function endedData(needsManager: boolean): EventData {
  return {
    kind: 'worker-ended',
    worker: stoppedWorker('row-w1'),
    needsManager,
    terminal: needsManager ? null : { on: 'blocker', message: 7 },
  };
}

function stalledData(needsManager: boolean): EventData {
  return {
    kind: 'worker-stalled',
    worker: stoppedWorker('row-w1'),
    needsManager,
    minutes: 30,
    running: 1,
  };
}

describe('deliveryOf', () => {
  it.each<{
    kind: MailKind;
    copy: boolean;
    important?: boolean;
    data?: EventData;
    expected: Delivery;
  }>([
    { kind: 'question', copy: false, expected: 'interrupt' },
    { kind: 'answer', copy: false, expected: 'interrupt' },
    { kind: 'blocker', copy: false, expected: 'interrupt' },
    { kind: 'handoff', copy: false, expected: 'interrupt' },
    { kind: 'result', copy: false, expected: 'interrupt' },
    { kind: 'decision', copy: false, expected: 'interrupt' },
    { kind: 'progress', copy: false, expected: 'record' },
    { kind: 'note', copy: false, expected: 'next-turn' },
    { kind: 'signed-in', copy: false, expected: 'interrupt' },
    {
      kind: 'worker-stopped',
      copy: false,
      data: stopData({ needsManager: true, terminal: null, waitingOn: null }),
      expected: 'interrupt',
    },
    {
      kind: 'worker-stopped',
      copy: false,
      data: stopData({
        needsManager: false,
        terminal: { on: 'result', message: 41 },
        waitingOn: null,
      }),
      expected: 'next-turn',
    },
    {
      kind: 'worker-stopped',
      copy: false,
      data: stopData({
        needsManager: false,
        terminal: null,
        waitingOn: 'own-work',
      }),
      expected: 'next-turn',
    },
    {
      kind: 'worker-ended',
      copy: false,
      data: endedData(true),
      expected: 'interrupt',
    },
    {
      kind: 'worker-ended',
      copy: false,
      data: endedData(false),
      expected: 'next-turn',
    },
    {
      kind: 'worker-stalled',
      copy: false,
      data: stalledData(false),
      expected: 'next-turn',
    },
    {
      kind: 'worker-stalled',
      copy: false,
      data: stalledData(true),
      expected: 'interrupt',
    },
    { kind: 'form-handoff', copy: false, expected: 'interrupt' },
    { kind: 'review-reminder', copy: false, expected: 'interrupt' },
    { kind: 'role-changed', copy: false, expected: 'next-turn' },
    { kind: 'link-changed', copy: false, expected: 'next-turn' },
    { kind: 'standing-changed', copy: false, expected: 'next-turn' },
    { kind: 'decisions-pinned', copy: false, expected: 'next-turn' },
    {
      kind: 'decisions-pinned',
      copy: false,
      important: true,
      expected: 'interrupt',
    },
    { kind: 'domain-pending', copy: false, expected: 'next-turn' },
    { kind: 'build-finished', copy: false, expected: 'interrupt' },
    { kind: 'question-unanswered', copy: false, expected: 'interrupt' },
    { kind: 'claim-conflict', copy: false, expected: 'interrupt' },
    { kind: 'stage-held', copy: false, expected: 'interrupt' },
    { kind: 'stage-held', copy: true, expected: 'next-turn' },
    { kind: 'stage-sent-back', copy: false, expected: 'interrupt' },
    { kind: 'stage-sent-back', copy: true, expected: 'next-turn' },
    { kind: 'stage-released', copy: false, expected: 'record' },
    { kind: 'stage-released', copy: true, expected: 'record' },
    { kind: 'reset-list', copy: false, expected: 'interrupt' },
    { kind: 'card-refused', copy: false, expected: 'next-turn' },
    { kind: 'card-refused', copy: true, expected: 'next-turn' },
    { kind: 'ledger-unreadable', copy: false, expected: 'next-turn' },
    { kind: 'ledger-unreadable', copy: true, expected: 'next-turn' },
    { kind: 'cards-stopped', copy: false, expected: 'next-turn' },
    { kind: 'cards-left-open', copy: false, expected: 'next-turn' },
    { kind: 'background-command', copy: false, expected: 'interrupt' },
    { kind: 'question', copy: true, expected: 'interrupt' },
    { kind: 'blocker', copy: true, expected: 'interrupt' },
    { kind: 'decision', copy: true, expected: 'interrupt' },
    { kind: 'note', copy: true, expected: 'next-turn' },
    { kind: 'answer', copy: true, expected: 'next-turn' },
    { kind: 'progress', copy: true, expected: 'record' },
    { kind: 'note', copy: false, important: true, expected: 'interrupt' },
    { kind: 'note', copy: true, important: true, expected: 'interrupt' },
    { kind: 'answer', copy: true, important: true, expected: 'interrupt' },
    { kind: 'progress', copy: false, important: true, expected: 'record' },
    { kind: 'progress', copy: true, important: true, expected: 'record' },
  ])(
    '$kind, copy $copy, important $important → $expected',
    ({ kind, copy, important = false, data = null, expected }) => {
      const message = mailMessage({ kind, important, data });

      expect(deliveryOf(message, copy)).toBe(expected);
    },
  );
});
