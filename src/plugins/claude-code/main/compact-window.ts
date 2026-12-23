import type { RestartPlan } from '../../../contracts/agent';
import {
  type CompactWindowSettings,
  type FamilyRule,
  MODEL_TIERS,
  type ModelTier,
  type RestartSizeSettings,
} from '../manifest';
import { asJson, type Json } from './json-fields';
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

export interface RestartRefusal {
  tier: RestartPlan['tier'];
  size: number;
  window: number;
}

function isTokenCount(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

export function restartPlanOf(
  model: string | null,
  source: ModelTierSource,
  sizes: RestartSizeSettings,
  windows: CompactWindowSettings,
): RestartPlan | RestartRefusal {
  const placed = model === null ? null : source.tierOf(model);
  const tier = placed ?? 'unplaced';
  const size = placed === null ? sizes.unplaced : sizes.tiers[placed];
  const window = placed === null ? windows.unplaced : windows.tiers[placed];
  const compactsFirst = isTokenCount(window) && size >= window;
  if (!isTokenCount(size) || compactsFirst) {
    return { tier, size, window };
  }
  return { tier, sizes: { ...sizes.tiers, unplaced: sizes.unplaced } };
}

// The name Claude Code keys `modelSettings` by: the model without a context
// suffix such as `[1m]`, which the key matches anyway.
export function settingsModelKey(model: string): string {
  return model.replace(CONTEXT_SUFFIX, '');
}

// The settings a launch passes Claude Code: `role`, the role's own settings
// (empty for none), with `unplaced` as the top-level auto-compact window and
// each of `models` given `windowOf` its name in `modelSettings`, beside the
// role's other entries. Claude Code reads the window only at launch, and picks
// the running model's entry at each use, so a model switch takes its window and
// a model with no entry takes `unplaced`.
export function launchSettings(
  role: Json,
  models: readonly string[],
  windowOf: (model: string) => number,
  unplaced: number,
): Json {
  const roleModels = asJson(role.modelSettings);
  const modelSettings: Json = { ...roleModels };
  for (const model of models) {
    const key = settingsModelKey(model);
    modelSettings[key] = {
      ...asJson(roleModels[key]),
      autoCompactWindow: windowOf(model),
    };
  }
  return { ...role, autoCompactWindow: unplaced, modelSettings };
}
