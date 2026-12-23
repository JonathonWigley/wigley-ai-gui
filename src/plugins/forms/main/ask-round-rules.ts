import {
  type Finding,
  type FormsService,
  type MainItemKind,
  type Question,
  type Round,
  RoundError,
  combinedRoundError,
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

// Rejects, before the service sees the call, an open that a rule refuses: every
// rule runs, and one error answers the call with all their refusals. Each rule
// keeps its own memory for the forms session. `rulesFor` names the rules of
// the session's owner row. An open whose args do not parse passes on, so the
// service words its own error.
export function withAskRoundRules(
  service: FormsService,
  kinds: () => readonly MainItemKind[],
  rulesFor: (ownerId: string) => readonly AskRoundRule[],
): FormsService {
  return {
    startSession: (owner) => {
      const session = service.startSession(owner);
      const checks = rulesFor(owner.id).map((rule) => ({
        rule,
        memory: new Set<string>(),
      }));
      return {
        open: (args, toolUseId, signal) => {
          const refusal = firstRefusal(kinds(), args, checks);
          if (refusal !== null) {
            return Promise.reject(refusal);
          }
          return session.open(args, toolUseId, signal);
        },
        collect: (roundId, signal) => session.collect(roundId, signal),
        end: () => session.end(),
      };
    },
    detach: () => service.detach(),
  };
}

// Every rule's refusals of `args` as one error, or null when none refuses or
// `args` do not parse.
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
  return combinedRoundError(
    checks.flatMap(({ rule, memory }) => rule.refusals(round, memory)),
  );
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
          'Apply the fix instead of asking. When a rule keeps the finding ' +
          'with the user, such as one for a fix that changes what the user ' +
          'or a player sees, set kept_in_form to that rule, in one line, and ' +
          'send it again.',
      }),
    ];
  },
};

// A line that opens an HTML page: `<!doctype html>` or an `<html>` tag, at
// most three spaces in, as markdown reads a block's start.
const HTML_PAGE_START = /^ {0,3}<(?:!doctype\s+html|html)(?=[\s/>]|$)/i;

// A fenced code block's opening or closing line: three or more backticks or
// tildes, after any list item or block quote markers, then the rest of the
// line.
const FENCE_LINE = /^(?:\s*(?:>|[-*+]\s|\d+[.)]\s))*\s*(`{3,}|~{3,})(.*)$/;

// The fence a line opens, or null. A backtick run whose rest holds a backtick
// is inline code, not a fence, as markdown reads it.
function fenceOpenedBy(line: string): string | null {
  const match = FENCE_LINE.exec(line);
  if (match === null) {
    return null;
  }
  const [, marker, rest] = match;
  return marker[0] === '`' && rest.includes('`') ? null : marker;
}

// Whether `line` closes the fence `fence` opened: a run of its character at
// least as long, with nothing after it.
function closesFence(line: string, fence: string): boolean {
  const match = FENCE_LINE.exec(line);
  if (match === null) {
    return false;
  }
  const [, marker, rest] = match;
  return (
    marker[0] === fence[0] &&
    marker.length >= fence.length &&
    rest.trim() === ''
  );
}

// Whether `text` holds an HTML page start outside a fenced code block. Form
// text is markdown with raw HTML off, so such a page shows as its source;
// only a ```html fence draws it as a visual.
export function holdsRawHtmlPage(text: string): boolean {
  let fence: string | null = null;
  for (const line of text.split('\n')) {
    if (fence !== null) {
      if (closesFence(line, fence)) {
        fence = null;
      }
      continue;
    }
    fence = fenceOpenedBy(line);
    if (fence === null && HTML_PAGE_START.test(line)) {
      return true;
    }
  }
  return false;
}

// A parsed field's name as the ask_round call sends it: `actionReasons` is
// `action_reasons`.
function wireName(key: string): string {
  return key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
}

// Fields the user never sees as markdown: the reviewer's research notes.
const UNSHOWN_FIELDS: readonly string[] = ['research'];

// The path of every string under `value` that holds a raw HTML page, each
// named as `field`, `field[2]` or `field.sub`, 1-based in lists.
function rawHtmlPaths(value: unknown, path: string): string[] {
  if (typeof value === 'string') {
    return holdsRawHtmlPage(value) ? [path] : [];
  }
  if (Array.isArray(value)) {
    return value.flatMap((entry, i) =>
      rawHtmlPaths(entry, `${path}[${i + 1}]`),
    );
  }
  if (typeof value === 'object' && value !== null) {
    return Object.entries(value).flatMap(([key, entry]) =>
      UNSHOWN_FIELDS.includes(key)
        ? []
        : rawHtmlPaths(
            entry,
            path === '' ? wireName(key) : `${path}.${wireName(key)}`,
          ),
    );
  }
  return [];
}

function titleOf(item: unknown): string | null {
  const title = (item as { title?: unknown } | null)?.title;
  return typeof title === 'string' ? title : null;
}

// Keeps no memory: a raw HTML page is refused on every send, in every text
// field of the round and of every kind's items, until it is fenced.
export const rawHtmlPage: AskRoundRule = {
  refusals: (round) => {
    const roundFields = (['heading', 'overview'] as const).flatMap((field) =>
      holdsRawHtmlPage(round[field]) ? [field] : [],
    );
    const itemFields = Object.entries(round.items).flatMap(([kind, items]) =>
      items.flatMap((item, i) => {
        const title = titleOf(item);
        const name = `${kind} ${i + 1}${title === null ? '' : ` "${title}"`}`;
        return rawHtmlPaths(item, '').map((path) => `${name} ${path}`);
      }),
    );
    const sentBack = [...roundFields, ...itemFields];
    if (sentBack.length === 0) {
      return [];
    }
    return [
      new RoundError({
        path: { at: 'call' },
        problem:
          `sent back ${sentBack.join(', ')}: the text holds a raw HTML page ` +
          '(`<!doctype html>` or an `<html>` tag) outside a code fence. Form ' +
          'text is markdown with raw HTML off, so the page would show as its ' +
          'source.',
        detail:
          'Wrap the page in a ```html fenced code block, which the form draws ' +
          'as a live visual, in a field that takes block markdown such as a ' +
          "question's context or a finding's finding; one-line fields such " +
          'as a summary or a choice cannot draw a visual, so say it in words ' +
          'there.',
      }),
    ];
  },
};
