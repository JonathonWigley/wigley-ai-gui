import { describe, expect, it } from 'vitest';
import type { WorkerLineInput } from '../layouts/layout';
import { workerLineText } from './worker-line';

const ALL_KNOWN: Omit<WorkerLineInput, 'text'> = {
  project: 'ai',
  model: 'Opus',
  effort: 'High',
  contextTokens: 126_000,
  activeMs: 185_000,
  spendUsd: 0.42,
};

describe('workerLineText', () => {
  // Breaks on a piece lost, misordered, or formatted past its rule.
  it.each<{ case: string; facts: Omit<WorkerLineInput, 'text'>; text: string }>(
    [
      {
        case: 'all known',
        facts: ALL_KNOWN,
        text: 'ai · Opus · High · 126k · 185000ms · $0.42',
      },
      {
        case: 'paused',
        facts: { ...ALL_KNOWN, activeMs: null },
        text: 'ai · Opus · High · 126k · idle · $0.42',
      },
      {
        case: 'only the project',
        facts: {
          project: 'ai',
          model: null,
          effort: null,
          contextTokens: null,
          activeMs: null,
          spendUsd: null,
        },
        text: 'ai · idle',
      },
      {
        case: 'a million tokens and more',
        facts: { ...ALL_KNOWN, contextTokens: 1_200_000 },
        text: 'ai · Opus · High · 1.2M · 185000ms · $0.42',
      },
      {
        case: 'under five hundred tokens',
        facts: { ...ALL_KNOWN, contextTokens: 499 },
        text: 'ai · Opus · High · 0k · 185000ms · $0.42',
      },
      {
        case: 'no spend yet',
        facts: { ...ALL_KNOWN, spendUsd: 0 },
        text: 'ai · Opus · High · 126k · 185000ms · $0.00',
      },
    ],
  )('workerLineText_PiecesInOrder ($case)', ({ facts, text }) => {
    expect(workerLineText(facts, (ms) => `${ms}ms`)).toBe(text);
  });
});
