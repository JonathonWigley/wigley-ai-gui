import {
  type CompactWindowSettings,
  type FamilyRule,
  MODEL_TIERS,
  type ModelTier,
} from '../manifest';
import { CONTEXT_SUFFIX } from './model-prices';

// Where a model's tier comes from. The settings' family rules fill it today; a
// shared model-to-tier map file can fill it later without touching its callers.
export interface ModelTierSource {
  tierOf(model: string): ModelTier | null;
}

function isModelTier(tier: string): tier is ModelTier {
  return (MODEL_TIERS as readonly string[]).includes(tier);
}

// The tier of the first rule whose `match` the model's name holds; a rule
// naming no tier places nothing.
export function familyTierSource(
  families: readonly FamilyRule[],
): ModelTierSource {
  return {
    tierOf(model) {
      const name = model.toLowerCase();
      const rule = families.find(
        ({ match }) => match !== '' && name.includes(match.toLowerCase()),
      );
      return rule !== undefined && isModelTier(rule.tier) ? rule.tier : null;
    },
  };
}

// The auto-compact window `model` runs with: its tier's, else `unplaced`.
export function compactWindowOf(
  model: string,
  source: ModelTierSource,
  settings: CompactWindowSettings,
): number {
  const tier = source.tierOf(model);
  return tier === null ? settings.unplaced : settings.tiers[tier];
}

// The name Claude Code keys `modelSettings` by: the model without a context
// suffix such as `[1m]`, which the key matches anyway.
export function settingsModelKey(model: string): string {
  return model.replace(CONTEXT_SUFFIX, '');
}

// The flag settings giving each model in `windows` (by `settingsModelKey`) its
// auto-compact window. The whole map goes every time, since Claude Code merges
// the flag layer by top-level key.
export function compactWindowSettings(windows: ReadonlyMap<string, number>): {
  modelSettings: Record<string, { autoCompactWindow: number }>;
} {
  return {
    modelSettings: Object.fromEntries(
      [...windows].map(([model, window]) => [
        model,
        { autoCompactWindow: window },
      ]),
    ),
  };
}
