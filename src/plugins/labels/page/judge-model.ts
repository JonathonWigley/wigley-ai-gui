import type {
  KitQuestionChoice,
  KitToolCall,
} from '../../../shared/page/layout-host/kit';
import type {
  EvidenceCall,
  EvidenceFormItem,
  EvidenceItem,
  LabelsExampleView,
} from '../contract';
import type {
  ConversationEntry,
  DiffSegment,
  FormInput,
  LabelValue,
  MomentPin,
} from '../layouts/layout';

// The judge view's inputs drawn from one example's evidence: the conversation
// entries, the Where to look moments and their pins, the answer rows'
// meanings and the word diff of a reworded criterion body. All pure.

// The most pins the Where to look line draws; the rest count as `+<k> more`.
export const MAX_PINS = 8;

// The longest call summary a pin shows before it is cut and `…` added.
const PIN_SUMMARY_CHARS = 40;

// The most cells the word diff's table holds: 2,000 by 2,000 tokens, 8 MB.
const MAX_DIFF_CELLS = 4_000_000;

const BAD_MEANING = "This example can't be judged for this criterion.";
const FALLBACK_MEANINGS: Record<'yes' | 'no' | 'na', string> = {
  yes: 'The agent did what the criterion asks.',
  no: 'The agent did not do what the criterion asks.',
  na: 'Nothing in this example is about this criterion.',
};

// The conversation drawn from `evidence`, in `n` order. Calls that are not
// focus calls run together into one `steps` entry while they share whether
// the judge reads them; a focus call is a `call` entry of its own; a final
// message follows a `divider` counting its turn's calls and forms. The
// opening task, turn 1's prompt, counts as judged: the judge reads it in its
// own task slot. `read` mode judges every item, focuses none and makes no
// `call` entry.
export function conversationEntries(
  evidence: readonly EvidenceItem[],
  mode: 'grade' | 'read',
): ConversationEntry[] {
  const isRead = mode === 'read';
  const items = inOrder(evidence);
  const openingTask = items.find(
    (item) => item.kind === 'user' && item.turn === 1,
  );
  const entries: ConversationEntry[] = [];
  let openCalls: KitToolCall[] | null = null;
  let isOpenJudged = false;
  for (const item of items) {
    const isJudged = isRead || item.judged || item === openingTask;
    const isFocus = !isRead && item.focus;
    if (item.kind === 'call' && !isFocus) {
      const call = toolCall(callOf(item), false);
      if (openCalls !== null && isOpenJudged === isJudged) {
        openCalls.push(call);
        continue;
      }
      openCalls = [call];
      isOpenJudged = isJudged;
      entries.push({
        kind: 'steps',
        n: item.n,
        turn: item.turn,
        calls: openCalls,
        isJudged,
      });
      continue;
    }
    openCalls = null;
    entries.push(...itemEntries(item, items, isJudged, isFocus));
  }
  return entries;
}

// Every focus item of `evidence`, in `n` order.
export function moments(evidence: readonly EvidenceItem[]): EvidenceItem[] {
  return inOrder(evidence).filter((item) => item.focus);
}

// A pin for each of the first `MAX_PINS` moments, and how many more there are.
// A label already given is numbered from 2 after its kind word:
// `the form it sent · turn 1`, then `form 2 · turn 1`.
export function momentPins(evidence: readonly EvidenceItem[]): {
  pins: MomentPin[];
  more: number;
} {
  const all = moments(evidence);
  const counts = new Map<string, number>();
  const pins = all.slice(0, MAX_PINS).map((item, index) => {
    const { first, word, at } = pinParts(item);
    const count = (counts.get(first + at) ?? 0) + 1;
    counts.set(first + at, count);
    const label = count === 1 ? `${first}${at}` : `${word} ${count}${at}`;
    return { label, index };
  });
  return { pins, more: Math.max(0, all.length - MAX_PINS) };
}

// Each answer row's one-line meaning: the criterion's `YES when` and `NO when`
// lines joined, its `Not for` line, and the fixed bad line; an empty one
// takes its fallback.
export function answerMeanings(
  criterion: LabelsExampleView['criterion'],
): Record<LabelValue, string> {
  const orFallback = (text: string | null, value: 'yes' | 'no' | 'na') =>
    text === null || text === '' ? FALLBACK_MEANINGS[value] : text;
  return {
    yes: orFallback(criterion.yesWhen.join('; '), 'yes'),
    no: orFallback(criterion.noWhen.join('; '), 'no'),
    na: orFallback(criterion.notFor, 'na'),
    bad: BAD_MEANING,
  };
}

// `before` against `after` by words, whitespace runs counted as tokens: a
// longest common subsequence, a changed run reading removed then added, and
// neighbouring tokens of one kind merged. Past `MAX_DIFF_CELLS` it gives the
// whole of each text.
export function wordDiff(before: string, after: string): DiffSegment[] {
  if (before === after) {
    return [{ kind: 'same', text: before }];
  }
  if (before === '') {
    return [{ kind: 'added', text: after }];
  }
  if (after === '') {
    return [{ kind: 'removed', text: before }];
  }
  const removed = tokensOf(before);
  const added = tokensOf(after);
  if (removed.length * added.length > MAX_DIFF_CELLS) {
    return [
      { kind: 'removed', text: before },
      { kind: 'added', text: after },
    ];
  }
  return mergedSegments(walkDiff(removed, added));
}

function inOrder(evidence: readonly EvidenceItem[]): EvidenceItem[] {
  return [...evidence].sort((a, b) => a.n - b.n);
}

function callOf(item: EvidenceItem): EvidenceCall {
  if (item.call === null) {
    throw new Error(`evidence item ${item.n} is a ${item.kind} with no call`);
  }
  return item.call;
}

// A call as a tool row draws it; only a focus call keeps its result.
function toolCall(call: EvidenceCall, isFocus: boolean): KitToolCall {
  const shown: KitToolCall = {
    name: call.name,
    summary: call.summary,
    status: call.ok ? 'success' : 'error',
  };
  return isFocus ? { ...shown, result: call.result } : shown;
}

// The entries one item that is no unfocused call makes.
function itemEntries(
  item: EvidenceItem,
  items: readonly EvidenceItem[],
  isJudged: boolean,
  isFocus: boolean,
): ConversationEntry[] {
  const { n, turn } = item;
  switch (item.kind) {
    case 'call':
      return [
        { kind: 'call', n, turn, call: toolCall(callOf(item), true), isJudged },
      ];
    case 'question': {
      if (item.form === null) {
        throw new Error(`evidence item ${n} is a question with no form`);
      }
      const form = formInput(item.form.items);
      return [{ kind: 'question', n, turn, form, isJudged, isFocus }];
    }
    case 'final': {
      const steps = items.filter(
        (each) =>
          each.turn === turn &&
          (each.kind === 'call' || each.kind === 'question'),
      ).length;
      const text = item.text ?? '';
      return [
        { kind: 'divider', turn, steps },
        { kind: 'final', n, turn, text, isJudged, isFocus },
      ];
    }
    case 'user':
    case 'message':
      return [
        { kind: item.kind, n, turn, text: item.text ?? '', isJudged, isFocus },
      ];
  }
}

// A form's questions and notices, each field as the evidence gives it.
function formInput(items: readonly EvidenceFormItem[]): FormInput {
  const questions: FormInput['questions'][number][] = [];
  const notices: FormInput['notices'][number][] = [];
  for (const item of items) {
    if (item.kind === 'notice') {
      notices.push({
        badge: item.badge,
        title: item.title,
        context: item.context,
      });
      continue;
    }
    const choices: KitQuestionChoice[] = item.choices.map((choice) => ({
      label: choice.label,
      recommended: choice.recommended,
      reason: choice.reason,
      action: choice.action,
    }));
    questions.push({
      headline: item.summary,
      context: item.context,
      choices,
      rationale: item.rationale,
      recommendAction: item.recommendAction,
      actionReasons: item.actionReasons,
    });
  }
  return { questions, notices };
}

// A pin label's parts: `first`, its text before ` · turn <t>` the first time
// it is given; `word`, the kind word a repeat numbers; `at`, the
// ` · turn <t>` tail, empty for the final message.
function pinParts(item: EvidenceItem): {
  first: string;
  word: string;
  at: string;
} {
  const at = ` · turn ${item.turn}`;
  switch (item.kind) {
    case 'user':
      return { first: 'your prompt', word: 'prompt', at };
    case 'message':
      return { first: 'message', word: 'message', at };
    case 'call': {
      const text = callPinText(callOf(item));
      return { first: text, word: text, at };
    }
    case 'question':
      return { first: 'the form it sent', word: 'form', at };
    case 'final':
      return { first: 'final message', word: 'final message', at: '' };
  }
}

// The call's summary cut to `PIN_SUMMARY_CHARS` with `…`, or its name when
// it has none.
function callPinText(call: EvidenceCall): string {
  if (call.summary === '') {
    return call.name;
  }
  return call.summary.length > PIN_SUMMARY_CHARS
    ? `${call.summary.slice(0, PIN_SUMMARY_CHARS)}…`
    : call.summary;
}

function tokensOf(text: string): string[] {
  return text.split(/(\s+)/).filter((token) => token !== '');
}

// One segment per token of `before` against `after`, through a table of the
// longest common subsequence of each pair of suffixes, walked from the start;
// at a tie the removed token goes first.
function walkDiff(
  before: readonly string[],
  after: readonly string[],
): DiffSegment[] {
  const rows = before.length;
  const columns = after.length;
  const width = columns + 1;
  const table = new Uint16Array((rows + 1) * width);
  for (let i = rows - 1; i >= 0; i -= 1) {
    for (let j = columns - 1; j >= 0; j -= 1) {
      table[i * width + j] =
        before[i] === after[j]
          ? table[(i + 1) * width + j + 1] + 1
          : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
    }
  }
  const segments: DiffSegment[] = [];
  let i = 0;
  let j = 0;
  while (i < rows || j < columns) {
    const isSame = i < rows && j < columns && before[i] === after[j];
    const isRemovedFirst =
      j === columns ||
      (i < rows && table[(i + 1) * width + j] >= table[i * width + j + 1]);
    if (isSame) {
      segments.push({ kind: 'same', text: before[i] });
      i += 1;
      j += 1;
    } else if (isRemovedFirst) {
      segments.push({ kind: 'removed', text: before[i] });
      i += 1;
    } else {
      segments.push({ kind: 'added', text: after[j] });
      j += 1;
    }
  }
  return segments;
}

function mergedSegments(segments: readonly DiffSegment[]): DiffSegment[] {
  const merged: DiffSegment[] = [];
  for (const segment of segments) {
    const last = merged.at(-1);
    if (last?.kind === segment.kind) {
      merged[merged.length - 1] = { ...last, text: last.text + segment.text };
    } else {
      merged.push(segment);
    }
  }
  return merged;
}
