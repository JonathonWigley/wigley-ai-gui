import { describe, expect, it, vi } from 'vitest';
import type { ToastAction } from '../contracts/plugin';
import { fakeTimers } from '../shared/fake-timers.test-support';
import { asFake, asHtml, FakeElement } from '../shared/page/test-dom';
import type { ToastInput } from './shell/layouts/layout';
import { createToasts, type DrawToast, TOAST_ACTION_MS } from './toasts';

const OPEN: ToastAction = { label: 'Open', command: 'factory.open' };

// A draw that appends a fresh root, holding a text span then a button, to its
// parent and records each call; `dispose` counts its runs, or throws when
// `disposeThrows`.
function fakeDraw(disposeThrows = false) {
  const calls: [FakeElement, ToastInput][] = [];
  const roots: FakeElement[] = [];
  let disposes = 0;
  const draw: DrawToast = (parent, input) => {
    calls.push([asFake(parent), input]);
    const root = new FakeElement('div');
    root.append(new FakeElement('span'), new FakeElement('button'));
    asFake(parent).append(root);
    roots.push(root);
    return {
      element: asHtml(root),
      dispose() {
        disposes += 1;
        if (disposeThrows) {
          throw new Error('dispose failed');
        }
      },
    };
  };
  return { draw, calls, roots, disposes: () => disposes };
}

describe('createToasts', () => {
  // Breaks if the core drops a mark, skips the fade, or removes the toast
  // without disposing the draw.
  it('createToasts_Show_MarksFadesAndRemovesAfterToastMs', () => {
    const layer = new FakeElement('div');
    const { timers, fireAll } = fakeTimers();
    const drawn = fakeDraw();
    const toasts = createToasts(
      asHtml(layer),
      timers,
      drawn.draw,
      () => undefined,
    );

    toasts.show('Saved', 'success');

    const [root] = drawn.roots;
    expect(root.dataset.tone).toBe('success');
    expect(root.attributes.get('role')).toBe('status');
    expect(root.hidden).toBe(false);
    expect(root.classList.contains('is-opening')).toBe(true);
    expect(layer.children).toEqual([root]);
    expect(drawn.disposes()).toBe(0);

    fireAll();

    expect(drawn.disposes()).toBe(1);
    expect(layer.children).toEqual([]);
  });

  // Breaks if the draw gets an `action` key it was not given, drops the one
  // it was given, or a toast with an action keeps the short time.
  it.each<{
    row: string;
    action: ToastAction | undefined;
    input: ToastInput;
    ms: number;
  }>([
    {
      row: 'no action',
      action: undefined,
      input: { text: 'Done', tone: 'info' },
      ms: 4000,
    },
    {
      row: 'with an action',
      action: OPEN,
      input: { text: 'Done', tone: 'info', action: OPEN },
      ms: TOAST_ACTION_MS,
    },
  ])('createToasts_Show_TimesAndInput: $row', ({ action, input, ms }) => {
    const layer = new FakeElement('div');
    const { timers, armed } = fakeTimers();
    const drawn = fakeDraw();
    const toasts = createToasts(
      asHtml(layer),
      timers,
      drawn.draw,
      () => undefined,
    );

    toasts.show('Done', 'info', action);

    expect(drawn.calls).toEqual([[layer, input]]);
    expect([...armed.values()].map((timer) => timer.ms)).toEqual([ms]);
  });

  // `clicks`: the root's child each click targets, or the root itself.
  // Breaks if a click off the button closes the toast, a button click leaves
  // the timer armed or the toast shown, a second click disposes again, or a
  // throwing dispose leaves the toast on screen.
  it.each<{
    row: string;
    clicks: ('button' | 'text' | 'root')[];
    disposeThrows: boolean;
    shown: boolean;
    disposes: number;
  }>([
    {
      row: 'the button',
      clicks: ['button'],
      disposeThrows: false,
      shown: false,
      disposes: 1,
    },
    {
      row: 'the text',
      clicks: ['text'],
      disposeThrows: false,
      shown: true,
      disposes: 0,
    },
    {
      row: 'the root',
      clicks: ['root'],
      disposeThrows: false,
      shown: true,
      disposes: 0,
    },
    {
      row: 'the button twice',
      clicks: ['button', 'button'],
      disposeThrows: false,
      shown: false,
      disposes: 1,
    },
    {
      row: 'the button, dispose throws',
      clicks: ['button'],
      disposeThrows: true,
      shown: false,
      disposes: 1,
    },
  ])(
    'createToasts_Click_DismissesOnlyFromAButton: $row',
    ({ clicks, disposeThrows, shown, disposes }) => {
      const layer = new FakeElement('div');
      const { timers, armed, cleared, fireAll } = fakeTimers();
      const drawn = fakeDraw(disposeThrows);
      const toasts = createToasts(
        asHtml(layer),
        timers,
        drawn.draw,
        () => undefined,
      );
      toasts.show('Done', 'info', OPEN);
      const [root] = drawn.roots;
      const [text, button] = root.children;
      const targets = { button, text, root };

      for (const click of clicks) {
        const fire = () => root.fire('click', { target: targets[click] });
        if (disposeThrows) {
          expect(fire).toThrow('dispose failed');
        } else {
          fire();
        }
      }

      expect(layer.children).toEqual(shown ? [root] : []);
      expect(drawn.disposes()).toBe(disposes);
      expect(armed.size).toBe(shown ? 1 : 0);
      expect(cleared).toEqual(shown ? [] : [1]);
      if (!shown) {
        fireAll();
        expect(drawn.disposes()).toBe(disposes);
      }
    },
  );

  // Breaks if a dispose that throws leaves the toast on screen.
  it('createToasts_DisposeThrows_StillRemovesTheRoot', () => {
    const layer = new FakeElement('div');
    const { timers, fireAll } = fakeTimers();
    const drawn = fakeDraw(true);
    const toasts = createToasts(
      asHtml(layer),
      timers,
      drawn.draw,
      () => undefined,
    );
    toasts.show('Saved', 'error');

    expect(fireAll).toThrow('dispose failed');

    expect(layer.children).toEqual([]);
  });

  // Breaks if a draw that throws reaches `show`'s caller or goes unlogged.
  it('createToasts_DrawThrows_LogsAndShowsNothing', () => {
    const layer = new FakeElement('div');
    const { timers, armed, cleared } = fakeTimers();
    const log = vi.fn<(message: string) => void>();
    const draw: DrawToast = () => {
      throw new Error('bad toast');
    };
    const toasts = createToasts(asHtml(layer), timers, draw, log);

    expect(() => toasts.show('Saved', 'info')).not.toThrow();

    expect(layer.children).toEqual([]);
    expect(armed.size).toBe(0);
    expect(cleared).toEqual([]);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0][0]).toMatch(/bad toast/);
  });
});
