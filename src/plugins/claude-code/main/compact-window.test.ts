import { describe, expect, it } from 'vitest';
import type { CompactWindowSettings } from '../manifest';
import {
  compactWindowOf,
  compactWindowSettings,
  familyTierSource,
  settingsModelKey,
} from './compact-window';

const SETTINGS: CompactWindowSettings = {
  tiers: {
    weakest: 150_000,
    weak: 200_000,
    strong: 300_000,
    strongest: 400_000,
  },
  unplaced: 250_000,
  families: [
    { match: 'sonnet-5', tier: 'strong' },
    { match: 'sonnet', tier: 'weak' },
    { match: 'haiku', tier: 'weakest' },
    { match: 'opus', tier: 'no-such-tier' },
  ],
};

describe('compactWindowOf', () => {
  it.each([
    { name: 'FamilyMatch', model: 'claude-haiku-4-5', window: 150_000 },
    { name: 'MatchIgnoresCase', model: 'Claude-HAIKU-4-5', window: 150_000 },
    { name: 'FirstRuleWins', model: 'claude-sonnet-5-5', window: 300_000 },
    {
      name: 'LaterRuleWhenFirstMisses',
      model: 'claude-sonnet-4',
      window: 200_000,
    },
    { name: 'UnknownTier_Unplaced', model: 'claude-opus-5', window: 250_000 },
    { name: 'NoRule_Unplaced', model: 'gpt-9', window: 250_000 },
  ])('$name', ({ model, window }) => {
    const source = familyTierSource(SETTINGS.families);

    expect(compactWindowOf(model, source, SETTINGS)).toBe(window);
  });
});

describe('compactWindowSettings', () => {
  it('everyModelPushedSoFar_KeyedByModelName', () => {
    const windows = new Map([
      ['claude-sonnet-5-5', 300_000],
      ['claude-haiku-4-5', 150_000],
    ]);

    expect(compactWindowSettings(windows)).toEqual({
      modelSettings: {
        'claude-sonnet-5-5': { autoCompactWindow: 300_000 },
        'claude-haiku-4-5': { autoCompactWindow: 150_000 },
      },
    });
  });
});

describe('settingsModelKey', () => {
  it.each([
    {
      name: 'ContextSuffix_Stripped',
      model: 'claude-opus-5-5[1m]',
      key: 'claude-opus-5-5',
    },
    {
      name: 'NoSuffix_Unchanged',
      model: 'claude-opus-5-5',
      key: 'claude-opus-5-5',
    },
  ])('$name', ({ model, key }) => {
    expect(settingsModelKey(model)).toBe(key);
  });
});
