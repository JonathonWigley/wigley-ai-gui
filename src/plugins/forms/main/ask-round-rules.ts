import {
  type Finding,
  type FormsService,
  type MainItemKind,
  type Question,
  type Round,
  RoundError,
} from '../contract';
import { eitherList } from './kinds/fields';
import { findingKind } from './kinds/finding/finding-format';
import {
  GATED_ACTION_WORDS,
  questionKind,
} from './kinds/question/question-format';
import { parseRound } from './round';

// The keys of the items a rule has sent back in one forms session.
export interface RuleMemory {
  has(key: string): boolean;
  add(key: string): void;
}

// A check on a parsed ask_round call: [] to let it through, or one RoundError
// at the call that names every item it sends back.
export interface AskRoundRule {
  readonly name: string;
  refusals(round: Round, memory: RuleMemory): readonly RoundError[];
}

// One key per item content: the same item sent again has the same key, and a
// change to any field its fingerprint hashes gives a new one.
export function itemKey<Item>(
  kind: Pick<MainItemKind<Item>, 'spec' | 'fingerprintContent'>,
  item: Item,
): string {
  return `${kind.spec.id}:${JSON.stringify(kind.fingerprintContent(item))}`;
}

// Rejects, before the service sees the call, an open that a rule refuses: the
// rules run in order and the first one to refuse answers the call. Each rule
// keeps its own memory for the forms session. An open whose args do not parse
// passes on, so the service words its own error.
export function withAskRoundRules(
  service: FormsService,
  kinds: () => readonly MainItemKind[],
  rules: readonly AskRoundRule[],
): FormsService {
  return {
    startSession: (owner) => {
      const session = service.startSession(owner);
      const checks = rules.map((rule) => ({
        rule,
        memory: new Set<string>(),
      }));
      return {
        open: (args, toolUseId, signal, options) => {
          const refusal = firstRefusal(kinds(), args, checks);
          if (refusal !== null) {
            return Promise.reject(refusal);
          }
          return session.open(args, toolUseId, signal, options);
        },
        collect: (wait, roundId, signal) =>
          session.collect(wait, roundId, signal),
        end: () => {
          for (const { memory } of checks) {
            memory.clear();
          }
          session.end();
        },
      };
    },
    detach: () => service.detach(),
  };
}

// The first refusal of the first rule that refuses `args`, or null when none
// does or `args` do not parse.
function firstRefusal(
  kinds: readonly MainItemKind[],
  args: unknown,
  checks: readonly { rule: AskRoundRule; memory: RuleMemory }[],
): RoundError | null {
  let round: Round;
  try {
    round = parseRound(kinds, args);
  } catch {
    return null;
  }
  for (const { rule, memory } of checks) {
    const refusal = rule.refusals(round, memory).at(0);
    if (refusal !== undefined) {
      return refusal;
    }
  }
  return null;
}

// Each word whole, in any case, with any whitespace inside a phrase.
const GATED_ACTION_PATTERNS = GATED_ACTION_WORDS.map(
  (word) =>
    new RegExp(
      `(?<![\\p{L}\\p{N}_])${word.split(' ').join('\\s+')}(?![\\p{L}\\p{N}_])`,
      'iu',
    ),
);

function namesGatedAction(choice: string): boolean {
  return GATED_ACTION_PATTERNS.some((pattern) => pattern.test(choice));
}

function isApprovalWithoutApproves(question: Question): boolean {
  const isTaggedApproval = question.kind === 'approval';
  const hasGatedChoice = question.choices.some(namesGatedAction);
  return question.approves.length === 0 && (isTaggedApproval || hasGatedChoice);
}

export const approvalWithoutApproves: AskRoundRule = {
  name: 'approvalWithoutApproves',
  refusals: (round, memory) => {
    const questions = (round.items[questionKind.spec.id] ??
      []) as readonly Question[];
    const sentBack = questions.flatMap((question, i) => {
      const key = itemKey(questionKind, question);
      return isApprovalWithoutApproves(question) && !memory.has(key)
        ? [{ index: i + 1, title: question.title, key }]
        : [];
    });
    if (sentBack.length === 0) {
      return [];
    }
    for (const { key } of sentBack) {
      memory.add(key);
    }
    const list = sentBack
      .map(({ index, title }) => `question ${index} "${title}"`)
      .join(', ');
    return [
      new RoundError({
        path: { at: 'call' },
        problem:
          `sent back ${list}: no choice carries approves, yet the question ` +
          'is tagged kind approval or a choice names a gated action ' +
          `(${eitherList(GATED_ACTION_WORDS)}).`,
        detail:
          "When a choice's pick approves an action auto mode gates, tag that " +
          'choice in approves with the exact action in one line, so the ' +
          "user's pick is the approval and no second yes is needed in chat. " +
          'When no choice approves a gated action, send the same question ' +
          'again unchanged: it goes through.',
      }),
    ];
  },
};

const DETERMINED_FIX_ORIGINS: readonly string[] = ['caused', 'pre_existing'];

function isDeterminedFix(finding: Finding): boolean {
  const isDefect = DETERMINED_FIX_ORIGINS.includes(finding.origin);
  const hasOneFixNowChoice =
    finding.choices.length === 1 && finding.choices[0].action === 'fix_now';
  const recommendsFixNow = finding.recommend_action === 'fix_now';
  return isDefect && hasOneFixNowChoice && recommendsFixNow;
}

// Keeps no memory: a determined fix is refused on every send until it carries
// kept_in_form or leaves the form.
export const determinedFixFinding: AskRoundRule = {
  name: 'determinedFixFinding',
  refusals: (round) => {
    const findings = (round.items[findingKind.spec.id] ??
      []) as readonly Finding[];
    const sentBack = findings.flatMap((finding, i) =>
      isDeterminedFix(finding) && finding.keptInForm === undefined
        ? [`finding ${i + 1} "${finding.title}"`]
        : [],
    );
    if (sentBack.length === 0) {
      return [];
    }
    return [
      new RoundError({
        path: { at: 'call' },
        problem:
          `sent back ${sentBack.join(', ')}: a caused or pre_existing ` +
          'finding with one fix_now choice, recommended, is a determined ' +
          'fix, which you apply rather than ask.',
        detail:
          'Apply the fix and send it as an Applied notice instead. When a ' +
          'deciding.md line keeps the finding in the form, such as one for a ' +
          'fix that changes what the user or a player sees, set kept_in_form ' +
          'to that line and send it again.',
      }),
    ];
  },
};
