import './question-card.css';
import '../markdown.css';
import { appended, element } from '../dom';
import { sectionHeader } from './section-header';
import { tag, type TagTone } from './tag';

// A review finding's action, as forms names it.
export type FindingAction = 'fix_now' | 'follow_up' | 'leave_it';

// `reason` is block markdown, null draws none; `action` set groups the choice
// under its action.
export interface QuestionChoice {
  label: string;
  recommended: boolean;
  reason: string | null;
  action: FindingAction | null;
}

// `context` is block markdown; '' draws none.
export interface NoticeLine {
  badge: string;
  title: string;
  context: string;
}

// `headline` is inline markdown, `context` and `rationale` block markdown; an
// empty string, a null or an empty list draws nothing.
export interface QuestionCardInput {
  headline: string;
  context: string;
  rationale: string | null;
  recommendAction: FindingAction | null;
  actionReasons: Readonly<
    Partial<Record<'follow_up' | 'leave_it', string>>
  > | null;
  choices: readonly QuestionChoice[];
  notices: readonly NoticeLine[];
}

// Each draws its markdown appended to `parent` and returns what it appended.
export interface QuestionCardDeps {
  inlineMarkdown(parent: HTMLElement, text: string): HTMLElement;
  markdown(parent: HTMLElement, text: string): HTMLElement;
}

// forms' default origin words for each action.
const ACTION_WORDS: Record<FindingAction, string> = {
  fix_now: 'Fix now',
  follow_up: 'Follow-up',
  leave_it: 'Leave it',
};

const ACTION_ORDER: readonly FindingAction[] = [
  'fix_now',
  'follow_up',
  'leave_it',
];

// forms' notice badge tones; any other badge is neutral.
const NOTICE_TONES: Readonly<Partial<Record<string, TagTone>>> = {
  Applied: 'success',
  Dispatched: 'running',
};

// One action's choices, or the last group of choices with no action.
interface ChoiceGroup {
  action: FindingAction | null;
  choices: QuestionChoice[];
}

// A read-only forms question card: its head, headline, context, numbered
// choices with every reason shown, and notice lines. A finding's choices draw
// in a group per action, numbered on across groups.
export function questionCard(
  input: QuestionCardInput,
  deps: QuestionCardDeps,
): HTMLElement {
  const card = element('div', 'ui-card ui-question-card');
  const head = appended(card, element('header', 'ui-question-card-head'));
  head.append(tag('Question'));
  if (input.headline !== '') {
    const headline = element('div', 'ui-question-card-headline');
    deps.inlineMarkdown(appended(card, headline), input.headline);
  }
  if (input.context !== '') {
    blockMarkdown(card, input.context, 'ui-question-card-context', deps);
  }
  const isFinding =
    input.recommendAction !== null ||
    input.choices.some((choice) => choice.action !== null);
  if (isFinding) {
    appendGroups(card, input, deps);
  } else {
    appendChoices(card, input.choices, 1, input, deps);
  }
  const hasRecommended = input.choices.some((choice) => choice.recommended);
  if (!hasRecommended && input.rationale !== null) {
    appendReason(card, null, input.rationale, deps);
  }
  if (input.notices.length > 0) {
    appendNotices(card, input.notices, deps);
  }
  return card;
}

// `ol.ui-question-card-choices` numbered from `first`; nothing for no choices.
function appendChoices(
  parent: HTMLElement,
  choices: readonly QuestionChoice[],
  first: number,
  input: QuestionCardInput,
  deps: QuestionCardDeps,
) {
  if (choices.length === 0) {
    return;
  }
  const list = appended(parent, element('ol', 'ui-question-card-choices'));
  choices.forEach((choice, index) =>
    appendChoice(list, choice, first + index, input, deps),
  );
}

// The number, the text and the Recommended Tag, then the choice's reason, then
// on the recommended choice the question's rationale.
function appendChoice(
  list: HTMLElement,
  choice: QuestionChoice,
  number: number,
  input: QuestionCardInput,
  deps: QuestionCardDeps,
) {
  const item = appended(list, element('li', 'ui-question-card-choice'));
  item.append(element('span', 'ui-question-card-number', String(number)));
  const text = deps.inlineMarkdown(item, choice.label);
  text.classList.add('ui-question-card-choice-text');
  if (choice.recommended) {
    item.classList.add('is-recommended');
    item.append(tag('Recommended', 'accent'));
  }
  if (choice.reason !== null) {
    appendReason(item, 'Why', choice.reason, deps);
  }
  if (choice.recommended && input.rationale !== null) {
    appendReason(item, null, input.rationale, deps);
  }
}

// `div.ui-question-card-reason`, under its `label` when given; blank text draws
// nothing.
function appendReason(
  parent: HTMLElement,
  label: string | null,
  text: string,
  deps: QuestionCardDeps,
) {
  if (text.trim() === '') {
    return;
  }
  const reason = appended(parent, element('div', 'ui-question-card-reason'));
  if (label !== null) {
    reason.append(element('div', 'ui-question-card-reason-label', label));
  }
  blockMarkdown(reason, text, 'ui-question-card-reason-body', deps);
}

// One `section.ui-question-card-group` per group: its action's header, the
// action's reason, then its choices.
function appendGroups(
  card: HTMLElement,
  input: QuestionCardInput,
  deps: QuestionCardDeps,
) {
  let number = 1;
  for (const group of choiceGroups(input)) {
    const section = appended(
      card,
      element('section', 'ui-question-card-group'),
    );
    if (group.action !== null) {
      appendGroupHead(section, group.action, input, deps);
    }
    appendChoices(section, group.choices, number, input, deps);
    number += group.choices.length;
  }
}

function appendGroupHead(
  section: HTMLElement,
  action: FindingAction,
  input: QuestionCardInput,
  deps: QuestionCardDeps,
) {
  section.dataset.action = action;
  const isRecommended = input.recommendAction === action;
  section.classList.toggle('is-recommended', isRecommended);
  section.append(
    sectionHeader(
      ACTION_WORDS[action],
      isRecommended ? tag('Recommended', 'accent') : null,
    ),
  );
  const reason = actionReason(input, action);
  if (reason !== undefined) {
    blockMarkdown(section, reason, 'ui-question-card-group-reason', deps);
  }
}

function actionReason(
  input: QuestionCardInput,
  action: FindingAction,
): string | undefined {
  return action === 'fix_now' ? undefined : input.actionReasons?.[action];
}

// The groups in order of each action's first choice, then each action the
// recommendation or a reason names that no choice carries, then the choices
// with no action.
function choiceGroups(input: QuestionCardInput): ChoiceGroup[] {
  const groups: ChoiceGroup[] = [];
  const unassigned: QuestionChoice[] = [];
  for (const choice of input.choices) {
    if (choice.action === null) {
      unassigned.push(choice);
      continue;
    }
    const group = groups.find((each) => each.action === choice.action);
    if (group === undefined) {
      groups.push({ action: choice.action, choices: [choice] });
    } else {
      group.choices.push(choice);
    }
  }
  for (const action of ACTION_ORDER) {
    const isNamed =
      input.recommendAction === action ||
      actionReason(input, action) !== undefined;
    const isDrawn = groups.some((group) => group.action === action);
    if (isNamed && !isDrawn) {
      groups.push({ action, choices: [] });
    }
  }
  if (unassigned.length > 0) {
    groups.push({ action: null, choices: unassigned });
  }
  return groups;
}

// A Tag of each notice's badge and its title, then its context under them.
function appendNotices(
  card: HTMLElement,
  notices: readonly NoticeLine[],
  deps: QuestionCardDeps,
) {
  const list = appended(card, element('ul', 'ui-question-card-notices'));
  for (const notice of notices) {
    const item = appended(list, element('li', 'ui-question-card-notice'));
    const title = element(
      'span',
      'ui-question-card-notice-title',
      notice.title,
    );
    title.title = notice.title;
    item.append(
      tag(notice.badge, NOTICE_TONES[notice.badge] ?? 'neutral'),
      title,
    );
    if (notice.context !== '') {
      blockMarkdown(
        item,
        notice.context,
        'ui-question-card-notice-context',
        deps,
      );
    }
  }
}

// `text` drawn as block markdown into `parent`, classed `<className> md`.
function blockMarkdown(
  parent: HTMLElement,
  text: string,
  className: string,
  deps: QuestionCardDeps,
) {
  const node = deps.markdown(parent, text);
  node.classList.add(className, 'md');
}
