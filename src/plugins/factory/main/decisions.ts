// The pure changes to the factory store: a decision saved or cleared, the decisions dropped with their findings, the
// decisions file Apply writes (contract B), and the apply's steps from start to finish
// (docs/features/factory/design.md § Apply).

import {
  type DecisionKey,
  decisionKey,
  FACTORY_DECISIONS_SCHEMA,
  type FactoryCandidate,
  type FactoryDecision,
  type FactoryDecisionsFile,
  type FactoryReport,
  type FactoryStepReport,
  memoryReviewOf,
} from '../contract';
import type { FactoryStore } from './factory-store';

// `factory.decide`'s arg: a command arg field is a string, so `decision` is checked here and `reason: ''` is none.
export interface DecideRequest {
  factory: string;
  slug: string;
  decision: string;
  reason: string;
}

export interface UndecideRequest {
  factory: string;
  slug: string;
}

// The decisions each queue takes: a notice's `keep` is "seen, leave it applied".
const DECISIONS_OF: Record<FactoryCandidate['queue'], readonly string[]> = {
  card: ['approve', 'reject', 'keep'],
  notice: ['revert', 'keep'],
};

// The decisions a Memory Review card takes; `keep` is Later.
const MEMORY_REVIEW_DECISIONS: readonly string[] = [
  'rule_keep',
  'rule_discard',
  'rule_replace',
  'keep',
];

const DECISIONS: readonly string[] = [
  'approve',
  'reject',
  'keep',
  'revert',
  'rule_keep',
  'rule_discard',
  'rule_replace',
];

function candidateOf(
  report: FactoryReport | null,
  factory: string,
  slug: string,
): FactoryCandidate | null {
  const named = report?.factories.find((each) => each.name === factory);
  return named?.candidates.find((each) => each.slug === slug) ?? null;
}

function isBeingApplied(store: FactoryStore, key: DecisionKey): boolean {
  return (
    store.apply.phase === 'running' &&
    store.apply.steps.some((step) => step.key === key)
  );
}

function without<V>(
  record: Readonly<Record<DecisionKey, V>>,
  key: DecisionKey,
): Record<DecisionKey, V> {
  const { [key]: _dropped, ...rest } = record;
  return rest;
}

// The refusal of `decision` on `candidate`, or null when it takes it. A card with a Memory Review takes its own
// decisions, `rule_replace` only with proposed wording; any other finding takes its queue's.
function decisionRefusal(
  candidate: FactoryCandidate,
  decision: string,
): string | null {
  const review = memoryReviewOf(candidate);
  if (review === null) {
    return DECISIONS_OF[candidate.queue].includes(decision)
      ? null
      : `${decision} does not apply to a ${candidate.queue}.`;
  }
  if (!MEMORY_REVIEW_DECISIONS.includes(decision)) {
    return `${decision} does not apply to a memory review card.`;
  }
  if (decision === 'rule_replace' && review.replacement === null) {
    return 'rule_replace needs proposed wording.';
  }
  return null;
}

// `store` with `request`'s decision saved and the key's failure cleared, since the user acted on the error. Throws
// the refusal: no such finding, not a decision, a decision the finding does not take, a revert of a notice closed
// without a change, or a key a running apply carries.
export function decide(
  store: FactoryStore,
  report: FactoryReport | null,
  request: DecideRequest,
): FactoryStore {
  const { factory, slug, decision, reason } = request;
  const key = decisionKey(factory, slug);
  const candidate = candidateOf(report, factory, slug);
  if (candidate === null) {
    throw new Error(`No finding ${key} in the report.`);
  }
  if (!DECISIONS.includes(decision)) {
    throw new Error(`${decision} is not a decision.`);
  }
  const refusal = decisionRefusal(candidate, decision);
  if (refusal !== null) {
    throw new Error(refusal);
  }
  const isClosedNotice =
    candidate.queue === 'notice' && candidate.status === 'rejected';
  if (decision === 'revert' && isClosedNotice) {
    throw new Error(`${key} has nothing to revert.`);
  }
  if (isBeingApplied(store, key)) {
    throw new Error(`${key} is being applied.`);
  }
  return {
    ...store,
    decisions: {
      ...store.decisions,
      [key]: {
        decision: decision as FactoryDecision,
        reason: reason === '' ? null : reason,
      },
    },
    failures: without(store.failures, key),
  };
}

// `store` with `request`'s decision cleared. Throws while a running apply carries the key.
export function undecide(
  store: FactoryStore,
  request: UndecideRequest,
): FactoryStore {
  const key = decisionKey(request.factory, request.slug);
  if (isBeingApplied(store, key)) {
    throw new Error(`${key} is being applied.`);
  }
  return { ...store, decisions: without(store.decisions, key) };
}

function reportKeys(report: FactoryReport): Set<DecisionKey> {
  return new Set(
    report.factories.flatMap((factory) =>
      factory.candidates.map((candidate) =>
        decisionKey(factory.name, candidate.slug),
      ),
    ),
  );
}

function keptKeys<V>(
  record: Readonly<Record<DecisionKey, V>>,
  keys: ReadonlySet<DecisionKey>,
): Record<DecisionKey, V> {
  return Object.fromEntries(
    Object.entries(record).filter(([key]) => keys.has(key)),
  );
}

// `store` with every decision and failure whose key `report` no longer lists dropped: the finding left the ledger.
export function pruneDecisions(
  store: FactoryStore,
  report: FactoryReport,
): FactoryStore {
  const keys = reportKeys(report);
  return {
    ...store,
    decisions: keptKeys(store.decisions, keys),
    failures: keptKeys(store.failures, keys),
  };
}

// Contract B: one entry per saved decision whose key `report` lists, in report order. `created` is ISO 8601 UTC.
export function decisionsFile(
  store: FactoryStore,
  report: FactoryReport,
  created: string,
): FactoryDecisionsFile {
  const decisions = report.factories.flatMap((factory) =>
    factory.candidates.flatMap((candidate) => {
      const saved = store.decisions[decisionKey(factory.name, candidate.slug)];
      return saved === undefined
        ? []
        : [
            {
              factory: factory.name,
              slug: candidate.slug,
              decision: saved.decision,
              reason: saved.reason,
            },
          ];
    }),
  );
  return { schema: FACTORY_DECISIONS_SCHEMA, created, decisions };
}

// `store` with a running apply of `file`'s decisions, each step pending, its session row not known yet. `path`:
// the decisions file, relative to the plugin data folder.
export function startApply(
  store: FactoryStore,
  file: FactoryDecisionsFile,
  path: string,
): FactoryStore {
  return {
    ...store,
    apply: {
      phase: 'running',
      sessionRow: null,
      steps: file.decisions.map((entry) => ({
        key: decisionKey(entry.factory, entry.slug),
        decision: entry.decision,
        result: 'pending' as const,
        detail: null,
      })),
      file: path,
    },
  };
}

// The first field of `step` in the wrong shape, as its refusal; null when none is.
function stepFieldRefusal(step: FactoryStepReport): string | null {
  for (const field of ['factory', 'slug', 'detail'] as const) {
    if (typeof step[field] !== 'string') {
      return `${field} is not a string.`;
    }
  }
  if (step.result !== 'done' && step.result !== 'failed') {
    return 'result is not done or failed.';
  }
  return null;
}

// `store` with the result recorded on `key`'s step. `done` clears the key's decision and failure; `failed` saves
// `detail` as its failure and clears its decision, so the finding is undecided again with its error.
function withStepResult(
  store: FactoryStore,
  key: DecisionKey,
  result: FactoryStepReport['result'],
  detail: string,
): FactoryStore {
  return {
    ...store,
    decisions: without(store.decisions, key),
    failures:
      result === 'failed'
        ? { ...store.failures, [key]: detail }
        : without(store.failures, key),
    apply: {
      ...store.apply,
      steps: store.apply.steps.map((each) =>
        each.key === key ? { ...each, result, detail } : each,
      ),
    },
  };
}

// `store` with `step` recorded on its key's step, as `withStepResult` says; a later report of a key overwrites an
// earlier one. A string is the refusal: a field in the wrong shape, or a key with no step.
export function recordStep(
  store: FactoryStore,
  step: FactoryStepReport,
): FactoryStore | string {
  const fieldRefusal = stepFieldRefusal(step);
  if (fieldRefusal !== null) {
    return fieldRefusal;
  }
  const key = decisionKey(step.factory, step.slug);
  if (!store.apply.steps.some((each) => each.key === key)) {
    return `${key} is not a decision in this apply.`;
  }
  return withStepResult(store, key, step.result, step.detail);
}

// `store` with the apply done: each pending step fails with `reason`, as a `failed` report would, and the
// decisions file is gone.
export function finishApply(store: FactoryStore, reason: string): FactoryStore {
  const pending = store.apply.steps.filter((step) => step.result === 'pending');
  let finished = store;
  for (const step of pending) {
    finished = withStepResult(finished, step.key, 'failed', reason);
  }
  return {
    ...finished,
    apply: { ...finished.apply, phase: 'done', file: null },
  };
}
