import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TurnBlock } from '../../../contracts/agent';
import { noLayoutState } from '../../../shared/page/layout-host/fake-layout-state.test-support';
import { recordingAnchors } from '../../../shared/page/layout-host/test-layouts';
import { NO_FENCES } from '../../../shared/page/markdown-mount.test-support';
import {
  asHtml,
  FakeElement,
  findAll,
  installFakeDom,
} from '../../../shared/page/test-dom';
import { createBlockLine } from './block-line';

const ROW = 'row-1';
const FULL: TurnBlock = { reason: 'contextFull', message: 'x', resetsAt: null };

function setUp() {
  const blocks = new Map<string, TurnBlock>();
  const logged: string[] = [];
  const line = createBlockLine({
    kit: {
      markdown: {
        block: (text) => text,
        inline: (text) => text,
        document: async (text) => text,
        ...NO_FENCES,
      },
      keys: recordingAnchors().keys,
      commands: {
        exists: () => true,
        argShape: () => undefined,
        run: () => undefined,
      },
      platform: 'macos',
      state: noLayoutState,
    },
    log: (message) => logged.push(message),
    blockOf: (sessionId) => blocks.get(sessionId) ?? null,
    waitingOf: () => 0,
    nameOf: () => 'Worker',
    now: () => 0,
  });
  return { blocks, logged, line };
}

beforeEach(() => {
  installFakeDom(vi.stubGlobal);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('block line', () => {
  // Breaks if a row keeps a block that ended, or a slim row draws the card's
  // line.
  it('changed_DrawsTheBlockAndTakesItOff_InEachRowForm', () => {
    const { blocks, logged, line } = setUp();
    const card = new FakeElement('div');
    const slim = new FakeElement('div');
    line.part.build(asHtml(card), ROW);
    line.part.slimBuild?.(asHtml(slim), ROW);
    const unblocked = card.children.length + slim.children.length;

    blocks.set(ROW, FULL);
    line.changed(ROW);
    const cardTexts = findAll(card, 'mailbox-block-line').map(
      (each) => each.textContent,
    );
    const slimTexts = slim.children.map((each) => each.textContent);
    blocks.delete(ROW);
    line.changed(ROW);

    expect(unblocked).toBe(0);
    expect(cardTexts).toEqual(['Context full · compact or clear to go on']);
    expect(slimTexts).toEqual(['Context full']);
    expect(card.children.length + slim.children.length).toBe(0);
    expect(logged).toEqual([
      'block Worker: Context full · compact or clear to go on',
      'block Worker: none',
    ]);
  });
});
