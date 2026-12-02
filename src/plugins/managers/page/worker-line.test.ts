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
        text: '185000ms · 126k · ai · Opus · High',
      },
      {
        case: 'paused',
        facts: { ...ALL_KNOWN, activeMs: null },
        text: 'idle · 126k · ai · Opus · High',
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
        text: 'idle · ai',
      },
      {
        case: 'a million tokens and more',
        facts: { ...ALL_KNOWN, contextTokens: 1_200_000 },
        text: '185000ms · 1.2M · ai · Opus · High',
      },
      {
        case: 'under five hundred tokens',
        facts: { ...ALL_KNOWN, contextTokens: 499 },
        text: '185000ms · 0k · ai · Opus · High',
      },
      {
        case: 'spend never shown',
        facts: { ...ALL_KNOWN, spendUsd: 12.5 },
        text: '185000ms · 126k · ai · Opus · High',
      },
    ],
  )('workerLineText_PiecesInOrder ($case)', ({ facts, text }) => {
    expect(workerLineText(facts, (ms) => `${ms}ms`)).toBe(text);
  });
});
