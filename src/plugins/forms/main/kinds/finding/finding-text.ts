import { FINDING_ACTIONS, type FindingOriginSpec } from '../../../contract';
import { findingOrigins } from '../../../finding-origins';

// Tool and error text built from the registered origins, so a registration
// reaches every sentence an agent reads.

interface CardGroup {
  card: string;
  origins: string[];
  // The first origin's spec; the origins sharing a card share its card-level
  // fields.
  spec: FindingOriginSpec;
}

// Each card once, in registration order, with the origins that draw as it.
function cardGroups(): CardGroup[] {
  const groups = new Map<string, CardGroup>();
  for (const spec of findingOrigins.list()) {
    const group = groups.get(spec.card);
    if (group === undefined) {
      groups.set(spec.card, { card: spec.card, origins: [spec.id], spec });
    } else {
      group.origins.push(spec.id);
    }
  }
  return [...groups.values()];
}

// 'a', 'a or b', 'a, b or c'
export function orList(items: readonly string[]): string {
  if (items.length < 2) {
    return items.join('');
  }
  return `${items.slice(0, -1).join(', ')} or ${items[items.length - 1]}`;
}

// 'a', 'a and b', 'a, b and c'
function andList(items: readonly string[]): string {
  if (items.length < 2) {
    return items.join('');
  }
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

// The registered origin's spec; the parser has refused any other origin.
function specOf(origin: string): FindingOriginSpec {
  const spec = findingOrigins.spec(origin);
  if (spec === undefined) {
    throw new Error(`finding origin ${origin} is not registered`);
  }
  return spec;
}

// The card the origin draws as, as the card names itself: 'Defect'.
export function cardName(origin: string): string {
  return specOf(origin).words.kind;
}

function offeredLabels(spec: FindingOriginSpec): string[] {
  return FINDING_ACTIONS.flatMap((action) => {
    const label = spec.actions[action];
    return label === undefined ? [] : [label];
  });
}

// Each origin with what it means: 'caused: a defect …. design: ….'
export function originMeaningsText(): string {
  return findingOrigins
    .list()
    .map((spec) => `${spec.id}: ${spec.meaning}.`)
    .join(' ');
}

// What a decision card calls the actions: 'On a design finding these read
// Decide now, …'; '' when no registered origin draws as a decision.
export function decisionActionsText(): string {
  return cardGroups()
    .filter(({ card }) => card === 'decision')
    .map(
      ({ origins, spec }) =>
        `On a ${orList(origins)} finding these read ` +
        `${andList(offeredLabels(spec))}.`,
    )
    .join(' ');
}

// A sentence per card that leaves an action out: 'A nit takes no follow_up.'
export function unofferedActionsText(): string {
  return cardGroups()
    .flatMap(({ origins, spec }) => {
      const unoffered = FINDING_ACTIONS.filter(
        (action) => spec.actions[action] === undefined,
      );
      return unoffered.length === 0
        ? []
        : [`A ${orList(origins)} takes no ${orList(unoffered)}.`];
    })
    .join(' ');
}

// '1 to 9', 'exactly 1'
function choiceRange({ minChoices, maxChoices }: FindingOriginSpec): string {
  return minChoices === maxChoices
    ? `exactly ${minChoices}`
    : `${minChoices} to ${maxChoices}`;
}

// '1 to 9 choices', 'exactly 1 choice'
function choiceRangeText(spec: FindingOriginSpec): string {
  return `${choiceRange(spec)} choice${spec.maxChoices === 1 ? '' : 's'}`;
}

// 'takes 1 to 9 choices', 'takes exactly 1 choice: the fix'
export function choiceCountText(origin: string): string {
  const spec = specOf(origin);
  // A finding's lone choice is its fix.
  const isLoneFix = spec.minChoices === 1 && spec.maxChoices === 1;
  return `takes ${choiceRangeText(spec)}${isLoneFix ? ': the fix' : ''}`;
}

// Each card's origins with their choice count: 'caused and pre_existing take 1
// to 9 choices, design 2 to 9, nit exactly 1'.
export function originChoiceCountsText(): string {
  return cardGroups()
    .map(({ origins, spec }, index) => {
      const verb = origins.length === 1 ? 'takes' : 'take';
      const count =
        index === 0 ? `${verb} ${choiceRangeText(spec)}` : choiceRange(spec);
      return `${andList(origins)} ${count}`;
    })
    .join(', ');
}

// The distinct `a <card kind>` of the specs, or-joined: 'a Defect'.
export function cardKindsText(specs: readonly FindingOriginSpec[]): string {
  return orList([...new Set(specs.map((spec) => `a ${spec.words.kind}`))]);
}
