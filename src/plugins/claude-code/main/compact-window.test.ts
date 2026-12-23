import { describe, expect, it } from 'vitest';
import type { CompactWindowSettings, RestartSizeSettings } from '../manifest';
import {
  compactWindowOf,
  familyTierSource,
  launchSettings,
  restartPlanOf,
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

describe('restartPlanOf', () => {
  const WINDOWS: CompactWindowSettings = {
    tiers: {
      weakest: 150_000,
      weak: 200_000,
      strong: 300_000,
      strongest: 400_000,
    },
    unplaced: 250_000,
    families: [
      { match: 'haiku', tier: 'weakest' },
      { match: 'sonnet', tier: 'weak' },
      { match: 'opus', tier: 'strong' },
      { match: 'fable', tier: 'strongest' },
    ],
  };
  const SIZES: RestartSizeSettings = {
    tiers: {
      weakest: 90_000,
      weak: 120_000,
      strong: 210_000,
      strongest: 220_000,
    },
    unplaced: 130_000,
  };
  const source = familyTierSource(WINDOWS.families);

  it.each([
    { name: 'Alias', model: 'opus', tier: 'strong' },
    { name: 'FullId', model: 'claude-opus-5-6', tier: 'strong' },
    { name: 'ContextSuffix', model: 'claude-fable-5-2[1m]', tier: 'strongest' },
    { name: 'DatedId', model: 'claude-haiku-4-5-20251001', tier: 'weakest' },
    { name: 'DefaultWord', model: 'default', tier: 'unplaced' },
    { name: 'Null', model: null, tier: 'unplaced' },
  ])('restartPlanOf_Model_TierAndSizes ($name)', ({ model, tier }) => {
    expect(restartPlanOf(model, source, SIZES, WINDOWS)).toEqual({
      tier,
      sizes: {
        weakest: 90_000,
        weak: 120_000,
        strong: 210_000,
        strongest: 220_000,
        unplaced: 130_000,
      },
    });
  });

  const refusedStrong = (size: number) => ({
    tier: 'strong',
    size,
    window: 300_000,
  });
  const plannedFor = (tier: string, strong: number) => ({
    tier,
    sizes: { ...SIZES.tiers, strong, unplaced: 130_000 },
  });
  it.each([
    {
      name: 'SizeEqualsWindow',
      model: 'opus',
      size: 300_000,
      window: 300_000,
      expected: refusedStrong(300_000),
    },
    {
      name: 'SizeAboveWindow',
      model: 'opus',
      size: 310_000,
      window: 300_000,
      expected: refusedStrong(310_000),
    },
    {
      name: 'OneTokenUnderWindow_Plan',
      model: 'opus',
      size: 299_999,
      window: 300_000,
      expected: plannedFor('strong', 299_999),
    },
    {
      name: 'SizeZero',
      model: 'opus',
      size: 0,
      window: 300_000,
      expected: refusedStrong(0),
    },
    {
      name: 'WindowZero_Plan',
      model: 'opus',
      size: 310_000,
      window: 0,
      expected: plannedFor('strong', 310_000),
    },
    {
      name: 'AnotherTiersBadPair_Plan',
      model: 'sonnet',
      size: 310_000,
      window: 300_000,
      expected: plannedFor('weak', 310_000),
    },
  ])('restartPlanOf_Refuses ($name)', ({ model, size, window, expected }) => {
    const answer = restartPlanOf(
      model,
      source,
      { ...SIZES, tiers: { ...SIZES.tiers, strong: size } },
      { ...WINDOWS, tiers: { ...WINDOWS.tiers, strong: window } },
    );

    expect(answer).toEqual(expected);
  });

  it('restartPlanOf_UnplacedSizeAtItsWindow_Refused', () => {
    expect(
      restartPlanOf(null, source, { ...SIZES, unplaced: 250_000 }, WINDOWS),
    ).toEqual({ tier: 'unplaced', size: 250_000, window: 250_000 });
  });
});

// Breaks if the launch drops a role setting or a role's own model entry, keys a
// model by its suffixed name, or leaves an unlisted model the profile's window.
describe('launchSettings', () => {
  it('roleSettingsKept_EachModelGetsItsWindow_UnplacedAtTopLevel', () => {
    const role = {
      env: { A: '1' },
      autoCompactWindow: 999_000,
      modelSettings: {
        'claude-haiku-4-5': { effortLevel: 'low' },
        'claude-fable-5-2': { effortLevel: 'medium' },
      },
    };
    const windowOf = (model: string) =>
      model.includes('haiku') ? 150_000 : 300_000;

    expect(
      launchSettings(
        role,
        ['claude-haiku-4-5', 'claude-opus-5-5[1m]'],
        windowOf,
        200_000,
      ),
    ).toEqual({
      env: { A: '1' },
      autoCompactWindow: 200_000,
      modelSettings: {
        'claude-haiku-4-5': { effortLevel: 'low', autoCompactWindow: 150_000 },
        'claude-fable-5-2': { effortLevel: 'medium' },
        'claude-opus-5-5': { autoCompactWindow: 300_000 },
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
