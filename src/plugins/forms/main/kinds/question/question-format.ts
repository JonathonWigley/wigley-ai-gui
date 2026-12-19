import {
  type AnswerEntry,
  type AnswerResult,
  MAX_ENTRIES,
  type MainItemKind,
  type Question,
  type QuestionApproval,
  type QuestionKind,
  QUESTION_KINDS,
  type QuestionLook,
  RoundError,
  type RoundItemPath,
} from '../../../contract';
import { markdownImages } from '../../images';
import { BUILT_IN_KIND_SPECS } from '../../../item-kinds';
import {
  answerResult,
  readAnswerEntry,
  recommendedAnswerEntry,
  withoutDontAsk,
} from '../answer-results';
import {
  eitherList,
  fieldsMissing,
  fieldsOutside,
  ItemErrors,
  ITEM_LAYOUT_SCHEMA,
  MIN_CHOICES,
  parseLayoutField,
  parseRecommend,
  quotedList,
  requireText,
} from '../fields';
import type { AnswerSubject } from '../item-format';
import {
  parseResearch,
  RESEARCH_FIELD,
  researchSchema,
} from '../research-field';
import { cutToCodePoints } from '../../../../../shared/cut-to-code-points';
import { REVIEW_CHOICE_MAX, REVIEW_RATIONALE_MAX } from '../../mcp-wording';
import { isJsonObject } from '../../../../../shared/json';

const QUESTION_FIELDS = [
  'title',
  'summary',
  'context',
  'choices',
  'recommend',
  'rationale',
];
// The summary's old name, read so rounds saved before the rename still load.
const LEGACY_SUMMARY_FIELD = 'question';
const APPROVES_FIELD = 'approves';
const APPROVAL_FIELDS = ['choice', 'action'];
const KIND_FIELD = 'kind';
const CHOICE_REASONS_FIELD = 'choice_reasons';
const SETTLE_AUDIT_FIELD = 'settle_audit';
const SETTLE_AUDIT_FIELDS = ['would_pick', 'rule'];
const LOOK_FIELD = 'look';
const LOOK_FIELDS = ['sign_off'];
const QUESTION_KNOWN_FIELDS = [
  ...QUESTION_FIELDS,
  LEGACY_SUMMARY_FIELD,
  APPROVES_FIELD,
  'layout',
  KIND_FIELD,
  CHOICE_REASONS_FIELD,
  SETTLE_AUDIT_FIELD,
  LOOK_FIELD,
  RESEARCH_FIELD,
];

const QUESTIONS_DESCRIPTION =
  'Open decisions that are not review findings — one object per question. ' +
  'Each draws as its own card after the findings: ' +
  'the summary, the context, then the choices with the rationale ' +
  'under the recommended one. The card draws no section labels.';

const QUESTION_SUMMARY_DESCRIPTION =
  'One or two plain sentences: what the user is asked to decide, and why ' +
  "it needs deciding now. It is the card's headline, drawn first, so it " +
  'stands alone; the context does not repeat it. Inline markdown.';

const QUESTION_CONTEXT_DESCRIPTION =
  'Only what the answer turns on, for a reader coming back cold: how the ' +
  "thing works in one plain sentence, then each choice's gain and cost in " +
  'one sentence each. Why it needs deciding now is in the summary. Plain ' +
  'prose with no headings and no labelled parts. Add a ' +
  'visual only when the question is about a shape, such as a flow or a ' +
  'layout. Put the evidence last, in a `:::details Sources` block. A ' +
  'question about concrete changes opens instead with a `:::changes` block ' +
  'for a few changes, or a `:::tree` block when they span several places. ' +
  'Close each block with a line holding only `:::`. Markdown. Wording: ' +
  'the auri:forms skill.';

// pass_round's items describe their fields the same way.
export const QUESTION_RECOMMEND_DESCRIPTION =
  'The 1-based number of the recommended choice.';

export const QUESTION_RATIONALE_DESCRIPTION =
  'Why the recommended choice, in a sentence or two. It draws under that ' +
  'choice with no label, so it reads on from the choice and does not repeat ' +
  'it.';

// The words that make a choice name a gated action, matched as whole words.
export const GATED_ACTION_WORDS = [
  'push',
  'install',
  'deploy',
  'paid run',
  'schedule',
  'settings',
] as const;

const APPROVES_DESCRIPTION =
  'Optional. Tag each choice that approves an action auto mode gates — a ' +
  'push past PR protection, an edit to ' +
  'your settings or hooks, start_session in another project — with that ' +
  'exact action in plain words, such as "push `main` of ' +
  'my-repo to origin past PR protection". When the user ' +
  'submits the form with a tagged choice picked, the app first posts ' +
  '"Approved in form: <action>" into the running turn as the user\'s own ' +
  'message, one line per action, then returns the answers, each tagged ' +
  'pick with approval_posted. True: that message is the yes, so ask for no ' +
  'separate chat yes. False: nothing was posted, so ask for the yes in a ' +
  'one-line chat message before the gated call. One line per action. ' +
  'ask_round sends back, once, a question with no approves entry that is ' +
  'tagged kind approval or whose choice names ' +
  `${eitherList(GATED_ACTION_WORDS)}; send it again unchanged when no ` +
  'choice approves a gated action.';

const KIND_DESCRIPTION =
  'Optional. What kind of decision this is: design, architecture, scope, ' +
  'triage, approval, factual, unblock or other. The app uses it to pick ' +
  'which questions it may probe. Tagging: the auri:forms skill.';

const CHOICE_REASONS_DESCRIPTION =
  "Optional. One line per choice, in the choices' order and the same " +
  'count: why a user would pick that choice. The card may draw a line ' +
  'under every choice. Writing them: the auri:forms skill.';

const SETTLE_AUDIT_DESCRIPTION =
  'Optional. Send it only when the app posted "Settle audit due": the ' +
  'call you would have settled alone, asked as a question. The card ' +
  'hides your pick until the user picks. The auri:forms skill § Settle ' +
  'audit.';

const LOOK_DESCRIPTION =
  'Optional. Send it when the question asks the user to sign off a look: a ' +
  'render judged against its reference. sign_off is the 1-based number of ' +
  'the choice that signs it off, and that choice approves no action. The ' +
  'summary or context shows at least one reference image, whose alt text ' +
  'starts with "Reference" or "Mock", and at least one render image, each ' +
  'by absolute path; the app refuses the call otherwise. When a manager ' +
  'reviews the form, its look critic checks the look before the user sees ' +
  'it and may send the form back with what to fix. Wording: the auri:forms ' +
  'skill.';

const RESEARCH_DESCRIPTION =
  'Required when a reviewer reads the form first, on every question but a ' +
  'look sign-off and a question with an approves choice; optional otherwise. ' +
  'The evidence behind a question the settle test left open: findings, the ' +
  'finding and decision ids it rests on (may be empty); searches, the ' +
  'searches you ran, at least one when findings is empty; forked, one line ' +
  'on why it stays open. The user never sees it. The auri:forms skill § ' +
  'Questions.';

function parseApproval(
  raw: unknown,
  number: number,
  choiceCount: number,
  at: RoundItemPath,
): QuestionApproval {
  const name = `${APPROVES_FIELD}[${number}]`;
  if (!isJsonObject(raw)) {
    throw new RoundError({
      path: at,
      problem: `${name} must be an object with choice and action.`,
    });
  }
  const missing = fieldsMissing(raw, APPROVAL_FIELDS);
  const extra = fieldsOutside(raw, APPROVAL_FIELDS);
  if (missing.length > 0 || extra.length > 0) {
    throw new RoundError({
      path: at,
      problem: `${name} takes exactly choice and action.`,
    });
  }
  const { choice } = raw;
  const isChoiceNumber =
    typeof choice === 'number' &&
    Number.isInteger(choice) &&
    choice >= 1 &&
    choice <= choiceCount;
  if (!isChoiceNumber) {
    throw new RoundError({
      path: at,
      problem:
        `${name}.choice must be the 1-based number of a choice; the ` +
        `question has ${choiceCount} choices, and it was ${JSON.stringify(choice)}.`,
      detail: `Use a number from 1 to ${choiceCount}.`,
    });
  }
  const action = requireText(raw.action, `${name}.action`, at);
  if (/[\r\n]/.test(action)) {
    throw new RoundError({
      path: at,
      problem: `${name}.action must be one line; it holds a line break.`,
      detail: 'Name the action in one line of plain words.',
    });
  }
  return { choice, action };
}

// [] when the question sends no `approves`.
function parseApproves(
  item: Readonly<Record<string, unknown>>,
  choiceCount: number,
  at: RoundItemPath,
): QuestionApproval[] {
  if (!Object.hasOwn(item, APPROVES_FIELD)) {
    return [];
  }
  const raw = item[APPROVES_FIELD];
  if (!Array.isArray(raw)) {
    throw new RoundError({
      path: at,
      problem: `${APPROVES_FIELD} must be a list of objects.`,
    });
  }
  return raw.map((approval, i) =>
    parseApproval(approval, i + 1, choiceCount, at),
  );
}

function parseKind(raw: unknown, at: RoundItemPath): QuestionKind {
  const kind = QUESTION_KINDS.find((known) => known === raw);
  if (kind === undefined) {
    throw new RoundError({
      path: at,
      problem:
        `${KIND_FIELD} must be one of ${quotedList(QUESTION_KINDS)}; it ` +
        `was ${JSON.stringify(raw)}.`,
      detail: `Send one of the ${QUESTION_KINDS.length} kinds, or leave ${KIND_FIELD} out.`,
    });
  }
  return kind;
}

function parseChoiceReasons(
  raw: unknown,
  choiceCount: number,
  at: RoundItemPath,
): string[] {
  if (!Array.isArray(raw)) {
    throw new RoundError({
      path: at,
      problem: `${CHOICE_REASONS_FIELD} must be a list of strings, one per choice.`,
    });
  }
  if (raw.length !== choiceCount) {
    throw new RoundError({
      path: at,
      problem:
        `${CHOICE_REASONS_FIELD} has ${raw.length} lines; the question has ` +
        `${choiceCount} choices.`,
      detail: "Send one line per choice, in the choices' order.",
    });
  }
  return raw.map((reason, i) =>
    requireText(reason, `${CHOICE_REASONS_FIELD}[${i + 1}]`, at),
  );
}

function parseSettleAudit(
  raw: unknown,
  choiceCount: number,
  recommend: number,
  at: RoundItemPath,
): NonNullable<Question['settle_audit']> {
  if (!isJsonObject(raw)) {
    throw new RoundError({
      path: at,
      problem: `${SETTLE_AUDIT_FIELD} must be an object with would_pick and rule.`,
    });
  }
  const missing = fieldsMissing(raw, SETTLE_AUDIT_FIELDS);
  const extra = fieldsOutside(raw, SETTLE_AUDIT_FIELDS);
  if (missing.length > 0 || extra.length > 0) {
    throw new RoundError({
      path: at,
      problem: `${SETTLE_AUDIT_FIELD} takes exactly would_pick and rule.`,
    });
  }
  const name = `${SETTLE_AUDIT_FIELD}.would_pick`;
  const wouldPick = raw.would_pick;
  const isChoiceNumber =
    typeof wouldPick === 'number' &&
    Number.isInteger(wouldPick) &&
    wouldPick >= 1 &&
    wouldPick <= choiceCount;
  if (!isChoiceNumber) {
    throw new RoundError({
      path: at,
      problem:
        `${name} must be the 1-based number of a choice; the question has ` +
        `${choiceCount} choices, and it was ${JSON.stringify(wouldPick)}.`,
      detail: `Use a number from 1 to ${choiceCount}.`,
    });
  }
  const rule = requireText(raw.rule, `${SETTLE_AUDIT_FIELD}.rule`, at);
  if (wouldPick !== recommend) {
    throw new RoundError({
      path: at,
      problem: `${name} is ${wouldPick} but recommend is ${recommend}; they must match.`,
      detail: 'Recommend the choice you would have settled on alone.',
    });
  }
  return { would_pick: wouldPick, rule };
}

// Reads the summary's and context's text only, never the disk, so a saved
// round re-parses the same.
function parseLook(
  raw: unknown,
  choiceCount: number,
  approves: readonly QuestionApproval[],
  summary: string,
  context: string,
  at: RoundItemPath,
): QuestionLook {
  if (!isJsonObject(raw)) {
    throw new RoundError({
      path: at,
      problem: `${LOOK_FIELD} must be an object with sign_off.`,
    });
  }
  const missing = fieldsMissing(raw, LOOK_FIELDS);
  const extra = fieldsOutside(raw, LOOK_FIELDS);
  if (missing.length > 0 || extra.length > 0) {
    throw new RoundError({
      path: at,
      problem: `${LOOK_FIELD} takes exactly sign_off.`,
    });
  }
  const signOff = raw.sign_off;
  const isChoiceNumber =
    typeof signOff === 'number' &&
    Number.isInteger(signOff) &&
    signOff >= 1 &&
    signOff <= choiceCount;
  if (!isChoiceNumber) {
    throw new RoundError({
      path: at,
      problem:
        `${LOOK_FIELD}.sign_off must be the 1-based number of a choice; the ` +
        `question has ${choiceCount} choices, and it was ${JSON.stringify(signOff)}.`,
      detail: `Use a number from 1 to ${choiceCount}.`,
    });
  }
  if (approves.some((approval) => approval.choice === signOff)) {
    throw new RoundError({
      path: at,
      problem:
        `${LOOK_FIELD}.sign_off is choice ${signOff}, which approves an ` +
        'action; a sign-off choice approves none.',
      detail: 'Tag the gated action on a question of its own.',
    });
  }
  const images = [
    ...markdownImages(summary, null),
    ...markdownImages(context, null),
  ];
  const references = images.filter((image) => image.isReference).length;
  const renders = images.length - references;
  if (references < 1 || renders < 1) {
    throw new RoundError({
      path: at,
      problem:
        `has a look field but shows ${references} Reference or Mock ` +
        `image${references === 1 ? '' : 's'} and ${renders} render ` +
        `image${renders === 1 ? '' : 's'} in its summary and context; a ` +
        'look sign-off shows at least one of each.',
      detail:
        'Show the reference as an image whose alt text starts with ' +
        '"Reference" or "Mock", and each render as another image, both by ' +
        'absolute path: ![Reference](/abs/ref.png) ![Render](/abs/render.png).',
    });
  }
  return { sign_off: signOff };
}

function parseChoices(raw: unknown, at: RoundItemPath): string[] {
  if (!Array.isArray(raw)) {
    throw new RoundError({
      path: at,
      problem: 'choices must be a list of strings.',
    });
  }
  if (raw.length < MIN_CHOICES) {
    throw new RoundError({
      path: at,
      problem: `has ${raw.length} choice(s).`,
      detail:
        `A question with fewer than ${MIN_CHOICES} is not a question — ` +
        `give at least ${MIN_CHOICES}.`,
    });
  }
  if (raw.length > MAX_ENTRIES) {
    throw new RoundError({
      path: at,
      problem:
        `has ${raw.length} choices; the maximum is ${MAX_ENTRIES}, one per ` +
        `number key.`,
      detail: 'Split it into two questions.',
    });
  }
  return raw.map((choice, i) => requireText(choice, `choices[${i + 1}]`, at));
}

function parseQuestion(item: unknown, at: RoundItemPath): Question {
  if (!isJsonObject(item)) {
    throw new RoundError({
      path: at,
      problem: 'each question must be an object.',
    });
  }
  const hasSummary = Object.hasOwn(item, 'summary');
  const hasLegacySummary = Object.hasOwn(item, LEGACY_SUMMARY_FIELD);
  if (hasSummary && hasLegacySummary) {
    throw new RoundError({
      path: at,
      problem: 'has both summary and question.',
      detail: 'Send summary alone: question is its old name.',
    });
  }
  const missing = fieldsMissing(item, QUESTION_FIELDS).filter(
    (field) => !(field === 'summary' && hasLegacySummary),
  );
  const errors = new ItemErrors(missing);
  if (missing.length > 0) {
    errors.add(
      new RoundError({
        path: at,
        problem: `missing ${missing.join(', ')}.`,
        detail:
          'All six fields are required: title, summary, context, choices, ' +
          'recommend, rationale.',
      }),
    );
  }
  const extra = fieldsOutside(item, QUESTION_KNOWN_FIELDS);
  if (extra.length > 0) {
    errors.add(
      new RoundError({
        path: at,
        problem: `unknown field(s) ${extra.join(', ')}.`,
        detail:
          'The form draws the not-applicable control and the Notes box ' +
          'itself; do not describe them.',
      }),
    );
  }
  // Each field read says whether it held, so a field that rests on another
  // is read only when that one held.
  const text = (field: string, value: unknown) =>
    errors.read(field, '', () => requireText(value, field, at));
  const held = (read: () => void): boolean => {
    const before = errors.count;
    read();
    return errors.count === before;
  };
  let title = '';
  let summary = '';
  let context = '';
  let rationale = '';
  let choices: string[] = [];
  let recommend = 0;
  let approves: Question['approves'] = [];
  let layout: string | null = null;
  const titleHeld = held(() => (title = text('title', item.title)));
  const summaryHeld = held(
    () =>
      (summary = text(
        'summary',
        hasSummary ? item.summary : item[LEGACY_SUMMARY_FIELD],
      )),
  );
  const contextHeld = held(() => (context = text('context', item.context)));
  held(() => (rationale = text('rationale', item.rationale)));
  const choicesHeld = held(
    () =>
      (choices = errors.read('choices', [], () =>
        parseChoices(item.choices, at),
      )),
  );
  const recommendHeld =
    choicesHeld &&
    held(
      () =>
        (recommend = errors.read('recommend', 0, () =>
          parseRecommend(
            item.recommend,
            titleHeld ? title : '',
            choices.length,
            'choice',
            at,
          ),
        )),
    );
  const approvesHeld =
    choicesHeld &&
    held(
      () =>
        (approves = errors.read('approves', [], () =>
          parseApproves(item, choices.length, at),
        )),
    );
  held(
    () =>
      (layout = errors.read('layout', null, () => parseLayoutField(item, at))),
  );
  const question: Question = {
    title,
    summary,
    context,
    choices,
    recommend,
    rationale,
    approves,
    layout,
  };
  // Each optional field is set only when sent, so a question without them
  // parses as it did before they existed.
  if (Object.hasOwn(item, KIND_FIELD)) {
    errors.read(KIND_FIELD, undefined, () => {
      question.kind = parseKind(item[KIND_FIELD], at);
    });
  }
  if (Object.hasOwn(item, CHOICE_REASONS_FIELD) && choicesHeld) {
    errors.read(CHOICE_REASONS_FIELD, undefined, () => {
      question.choice_reasons = parseChoiceReasons(
        item[CHOICE_REASONS_FIELD],
        choices.length,
        at,
      );
    });
  }
  if (Object.hasOwn(item, SETTLE_AUDIT_FIELD) && recommendHeld) {
    errors.read(SETTLE_AUDIT_FIELD, undefined, () => {
      question.settle_audit = parseSettleAudit(
        item[SETTLE_AUDIT_FIELD],
        choices.length,
        recommend,
        at,
      );
    });
  }
  const lookReadable =
    choicesHeld && approvesHeld && summaryHeld && contextHeld;
  if (Object.hasOwn(item, LOOK_FIELD) && lookReadable) {
    errors.read(LOOK_FIELD, undefined, () => {
      question.look = parseLook(
        item[LOOK_FIELD],
        choices.length,
        approves,
        summary,
        context,
        at,
      );
    });
  }
  if (Object.hasOwn(item, RESEARCH_FIELD)) {
    errors.read(RESEARCH_FIELD, undefined, () => {
      question.research = parseResearch(item[RESEARCH_FIELD], at);
    });
  }
  errors.throwAny();
  return question;
}

// The actions the question's tagged choice approves, when the entry answers
// it with that choice.
function questionApprovedActions(
  question: Question,
  entry: AnswerEntry,
): string[] {
  const result = answerResult(questionAnswerSubject(question), entry);
  if (result.status !== 'answered') {
    return [];
  }
  return question.approves
    .filter((approval) => approval.choice === result.choice)
    .map((approval) => approval.action);
}

// The question's line in a review hand-off: its choices, recommendation and
// approvals.
function questionReviewText(question: Question): string {
  const choices = question.choices
    .map(
      (choice, i) => `${i + 1}) ${cutToCodePoints(choice, REVIEW_CHOICE_MAX)}`,
    )
    .join(' ');
  const rationale = cutToCodePoints(question.rationale, REVIEW_RATIONALE_MAX);
  const approves =
    question.approves.length === 0
      ? ''
      : `; approves: ${question.approves
          .map((approval) => `choice ${approval.choice} → ${approval.action}`)
          .join(', ')}`;
  return (
    `"${question.title}" — choices: ${choices}; ` +
    `recommended ${question.recommend}: ${rationale}${approves}`
  );
}

// What the answer result reads of a question.
export function questionAnswerSubject(question: Question): AnswerSubject {
  return {
    title: question.title,
    choiceTexts: question.choices,
    recommend: question.recommend,
  };
}

export const questionKind: MainItemKind<Question, AnswerEntry, AnswerResult> = {
  spec: BUILT_IN_KIND_SPECS.question,
  noun: 'question',
  describe: () => ({
    type: 'array',
    items: {
      type: 'object',
      additionalProperties: false,
      required: [...QUESTION_FIELDS],
      properties: {
        title: {
          type: 'string',
          description:
            "A short name for the decision. It is the item's name in the " +
            'rail, and the card does not draw it.',
        },
        summary: {
          type: 'string',
          description: QUESTION_SUMMARY_DESCRIPTION,
        },
        context: {
          type: 'string',
          description: QUESTION_CONTEXT_DESCRIPTION,
        },
        choices: {
          type: 'array',
          minItems: MIN_CHOICES,
          maxItems: MAX_ENTRIES,
          items: { type: 'string' },
          description:
            `${MIN_CHOICES} to ${MAX_ENTRIES} choices, one per number key. ` +
            'Each choice opens with one plain sentence saying what the ' +
            'user would get, with a code name or term of art only where the ' +
            'user needs it to act.',
        },
        recommend: {
          type: 'integer',
          minimum: 1,
          description: QUESTION_RECOMMEND_DESCRIPTION,
        },
        rationale: {
          type: 'string',
          description: QUESTION_RATIONALE_DESCRIPTION,
        },
        approves: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: [...APPROVAL_FIELDS],
            properties: {
              choice: {
                type: 'integer',
                minimum: 1,
                description: 'The 1-based number of the tagged choice.',
              },
              action: {
                type: 'string',
                description:
                  'The exact action picking that choice approves, in plain ' +
                  'words.',
              },
            },
          },
          description: APPROVES_DESCRIPTION,
        },
        kind: {
          type: 'string',
          enum: [...QUESTION_KINDS],
          description: KIND_DESCRIPTION,
        },
        choice_reasons: {
          type: 'array',
          items: { type: 'string' },
          minItems: MIN_CHOICES,
          maxItems: MAX_ENTRIES,
          description: CHOICE_REASONS_DESCRIPTION,
        },
        settle_audit: {
          type: 'object',
          additionalProperties: false,
          required: [...SETTLE_AUDIT_FIELDS],
          properties: {
            would_pick: {
              type: 'integer',
              minimum: 1,
              description:
                'The 1-based choice you would have settled on alone.',
            },
            rule: {
              type: 'string',
              description:
                'The decisions.md rule that would have let you settle it.',
            },
          },
          description: SETTLE_AUDIT_DESCRIPTION,
        },
        look: {
          type: 'object',
          additionalProperties: false,
          required: [...LOOK_FIELDS],
          properties: {
            sign_off: {
              type: 'integer',
              minimum: 1,
              description:
                'The 1-based number of the choice that signs the look off.',
            },
          },
          description: LOOK_DESCRIPTION,
        },
        research: researchSchema(RESEARCH_DESCRIPTION),
        layout: ITEM_LAYOUT_SCHEMA,
      },
    },
    description: QUESTIONS_DESCRIPTION,
  }),
  parse: parseQuestion,
  layout: (question) => question.layout,
  // `approves`, `kind`, `choice_reasons`, `settle_audit`, `look` and
  // `research` each join only when sent, so a question without them hashes
  // as it did before they existed.
  fingerprintContent: (question) => ({
    title: question.title,
    summary: question.summary,
    context: question.context,
    choices: question.choices,
    recommend: question.recommend,
    rationale: question.rationale,
    ...(question.approves.length === 0
      ? {}
      : {
          approves: question.approves.map((approval) => ({
            choice: approval.choice,
            action: approval.action,
          })),
        }),
    ...(question.kind === undefined ? {} : { kind: question.kind }),
    ...(question.choice_reasons === undefined
      ? {}
      : { choice_reasons: question.choice_reasons }),
    ...(question.settle_audit === undefined
      ? {}
      : {
          settle_audit: {
            would_pick: question.settle_audit.would_pick,
            rule: question.settle_audit.rule,
          },
        }),
    ...(question.look === undefined
      ? {}
      : { look: { sign_off: question.look.sign_off } }),
    ...(question.research === undefined
      ? {}
      : {
          research: {
            findings: question.research.findings,
            searches: question.research.searches,
            forked: question.research.forked,
          },
        }),
  }),
  readEntry: readAnswerEntry,
  recommendedEntry: (question, index) =>
    recommendedAnswerEntry(index, question.recommend),
  finishedEntry: withoutDontAsk,
  result: (question, entry) =>
    answerResult(questionAnswerSubject(question), entry),
  status: (result) => result.status,
  approvedActions: questionApprovedActions,
  reviewText: questionReviewText,
  research: ({ title, research }) => ({ title, research }),
  images: (question, homeDir) => [
    ...markdownImages(question.summary, homeDir),
    ...markdownImages(question.context, homeDir),
  ],
};
