import {
  type OfflineAnswer,
  textResult,
  type ToolDefinition,
} from '../../sessions/contract';
import { FINDING_ACTIONS, MAX_ENTRIES, type MainItemKind } from '../contract';
import { findingOrigins } from '../finding-origins';
import { recommendActionDescription } from './kinds/finding/finding-format';
import { cardKindsText, findingCardsText } from './kinds/finding/finding-text';
import {
  QUESTION_RATIONALE_DESCRIPTION,
  QUESTION_RECOMMEND_DESCRIPTION,
} from './kinds/question/question-format';
import {
  ROUND_ANSWER_TOOL,
  ROUND_COLLECT_TOOL,
  ROUND_OPEN_TOOL,
  ROUND_PASS_TOOL,
  ROUND_RELEASE_TOOL,
  ROUND_RETURN_TOOL,
  ROUND_SEND_BACK_TOOL,
} from './mcp-wording';
import { MAX_SEND_BACKS } from './look-verdicts';
import { eitherList } from './kinds/fields';
import { reviewResearchSchema } from './kinds/research-field';

// The card sentence's proof clause: the cards whose origin requires proof
// also show it; '' when no registered origin requires proof.
function proofClause(): string {
  const specs = findingOrigins.list().filter((spec) => spec.requiresProof);
  return specs.length === 0
    ? ''
    : `, and ${cardKindsText(specs)} also its proof`;
}

// Built on each call, since the card list follows the registered origins and
// the kind sentences the registered kinds, in registration order.
export function askRoundDescription(kinds: readonly MainItemKind[]): string {
  const nouns = kinds.map((kind) => kind.noun);
  const answerLists = kinds
    .filter((kind) => kind.spec.answerable)
    .map((kind) => `${kind.noun}s in '${kind.spec.resultKey}'`)
    .join(', ');
  return (
    'Ask the user interview questions and review findings as one form in ' +
    'the wigley-ai-gui app. In a session the app started, which the app can ' +
    "wake, the call returns at once with outcome 'open' and the form's " +
    "'round_id': carry on with work no answer can change, then end the turn. " +
    'In a session the app cannot wake, such as a terminal session, the call ' +
    'waits for the answers. Send every item whose ' +
    "prerequisites are already settled in one call. How each item's text is " +
    'worded: the auri:forms skill. The app draws the ' +
    "not-applicable control, the Notes box, the form note and the Don't ask " +
    'me this control by itself — do not ' +
    'describe them as questions or choices. Use ' +
    "'findings' for review findings that need the user's decision: a " +
    `finding's origin sets its card — ${findingCardsText()}. A card opens ` +
    'on a verdict: the origin and severity and the impact; then it shows the ' +
    `finding${proofClause()}. Under it the card's actions show in order, ` +
    'each with its ' +
    'choices and their reasons under it; an action with no choices shows as a ' +
    'header the user picks alone, with its action_reasons entry when you sent ' +
    'one. One pick sets the choice and its action. Each choice and header ' +
    `takes a number key, so a finding holds at most ${MAX_ENTRIES} of them ` +
    `together and a question at most ${MAX_ENTRIES} choices; more fails the ` +
    'call. The recommended choice, or ' +
    "the recommended action's header when it has no choices, is badged; the " +
    'user takes it with Accept or picks any other entry. A choice never opens ' +
    "with an action's label. Use 'questions' for any " +
    'other open decision. When a choice approves an action auto mode gates ' +
    '(a push past PR protection, an edit to ' +
    'your own settings or hooks, start_session in another project), tag it ' +
    "in that question's 'approves' with the exact action in plain words: on " +
    'submit with that choice picked, the app posts "Approved in form: ' +
    "<action>\" as the user's own message: into the session's running turn " +
    'before a waiting call returns the answers, or in the wake when no call ' +
    "waits. The answer carries 'approval_posted'. When it is true, ask for " +
    'no separate chat yes. When ' +
    'it is false (a form in a headless session, a session the app did not start, a ' +
    'compaction, or a message the turn could not take in), nothing was ' +
    'posted: ask for the yes in a one-line chat message before the gated ' +
    'call. ' +
    'Never bundle a decided ' +
    'fix into a question or a finding. A form and each item may name a ' +
    "layout in 'layout', a folder in the app's forms layouts folder: an " +
    "item's layout draws its card, the form's draws the rest, and the " +
    "user's own layout draws what neither names. A name the folder lacks " +
    'fails the call with the names it holds. For a look no layout has, write ' +
    'a new layout folder, name it in the form, and name each layout file you ' +
    'wrote or changed, with its path, in one line of the context of an ' +
    'item in that form. ' +
    `A form needs at least one ${eitherList(nouns)}, and may carry any mix ` +
    'of them. Re-sending a form is safe (leave out a layout the folder no ' +
    'longer holds): the same items re-attach ' +
    'to the form still open, return the answers of the form just ' +
    "submitted, or open pre-filled with the user's saved answers. When the " +
    "result carries 'earlier_heading', those answers belong to an earlier " +
    'form you never received; read them, then send your form again. ' +
    `Answers come back in one list per kind: ${answerLists}. ` +
    "A finding answer's 'action' is " +
    "the picked action and its 'choice' the picked choice's 1-based number in " +
    "'choices', 0 when the user picked an action with no choices. An answer " +
    "may carry 'notes', the " +
    "user's own answer or reasoning, and 'dont_ask' (true), with " +
    "'dont_ask_reason' when the user gave one: the user pressed Don't ask me " +
    'this, so settle that kind of item yourself for the rest of the session. ' +
    'The choice on that ' +
    "answer still counts. Outcome 'needs_manual_open' means the relay " +
    'could not start the app and no form exists: send the same form again ' +
    'with ask_round once, which tries the start again; if it comes back a ' +
    "second time, tell the user the reason in its 'summary' and ask the " +
    "form's items in your reply. collect_last_round is " +
    "never the answer to it. On outcome 'draft', which only a call that " +
    "waits returns, call collect_last_round, again after every 'draft'. " +
    'While the user is still answering another form of this session, ' +
    'an ask_round that waits, for a different form, waits until the user ' +
    'submits or cancels that form in the app; if its deadline passes first, ' +
    "it returns a 'draft' whose 'next' says the form was not opened: send it " +
    'again with ask_round, not collect_last_round. A send that returns at ' +
    'once opens beside the open forms, as another tab of the popup, and never ' +
    "comes back with an earlier form's answers. When the user submits or " +
    'cancels a form sent at once, the app wakes this session with a message ' +
    "that names its 'round_id'; then call collect_last_round with that " +
    "round_id. Outcome 'auto_answered' means the " +
    'session is headless: the app showed no form and answered every item ' +
    "with its recommendation; follow its 'next'. A new form " +
    'never closes an unfinished one: the user cancels a form you abandon.'
  );
}

const ROUND_LAYOUT_DESCRIPTION =
  "The layout that draws this form: a folder name in the app's forms " +
  "layouts folder. An item's own layout wins over it, and the user's " +
  'forms.layout setting draws what neither names. A name the folder lacks ' +
  'fails the call with the names it holds.';

const ROUND_CARDS_DESCRIPTION =
  'Manager sessions: the ids of the Initiatives cards this form asks the ' +
  'user about (<ledger>/I<n>, such as managers/I29). Each shows in the ' +
  "user's Needs you while the form is open with the user, until it is " +
  'answered or cancelled. Other sessions leave it out.';

const COLLECT_LAST_ROUND_DESCRIPTION =
  "Return a finished form's answers, or re-attach to a form open in the " +
  "app. Takes no required arguments. With 'round_id', it returns that " +
  'form. Without it, it returns the oldest finished form whose answers ' +
  "were not yet returned, and its 'next' says how many more wait; with " +
  'none finished, it does the same for the oldest open form, and with ' +
  "none open, it returns the last finished form's answers again. While the " +
  "form is open it returns outcome 'open' at once in a session the app " +
  'started, and re-attaches and waits for the answers in any other. Call ' +
  'this when the app wakes this session for a form, after ask_round ' +
  "returns outcome 'draft', and after any failure that lost the answers. " +
  "Outcome 'no_round' means no form is open and no finished answers are " +
  "waiting: send the form again with ask_round, and the user's saved " +
  "answers fill in. After an 'auto_answered' form it returns that result " +
  'again.';

const PASS_ROUND_DESCRIPTION =
  "Pass a form another session's agent asked, which the app holds for your " +
  'review, to the user in this session. The app sends you a message naming ' +
  "each held form's round id, items and recommendations; name the round in " +
  'round_id. In items, send one entry per answerable item but a look item ' +
  "and the app's repeat question, each carrying research: the searches you ran, the " +
  "finding and decision ids you kept, and the settle test's outcome " +
  '(settled, forked, send_back or no_hits). On an entry, change a ' +
  'recommendation where you know better: kind ' +
  'and index (1-based within that kind) name the item; recommend sets the ' +
  'recommended choice of a question, a finding or a memory review, ' +
  'rationale the rationale of a question or a memory review, and ' +
  "recommend_action a finding's recommended action (send " +
  'recommend too when that action has choices). Or settle an item in the ' +
  "user's place with settle, beside no recommend, rationale or " +
  'recommend_action: your pick, the cite ' +
  'line of the source it rests on and a plain reason, by the ' +
  "settle test in the auri:forms skill. The settled item leaves the user's " +
  'form, and the user never sees the settle; the asking ' +
  "agent's call gets it answered with your pick, marked settled_by. A look " +
  'item, an item with a choice that approves an ' +
  "action, a memory review and the app's repeat question are refused, since " +
  'only the user answers them, and so is a call that ' +
  'would settle every answerable item: answer that form with ' +
  `${ROUND_ANSWER_TOOL}. An entry with research alone keeps the asking ` +
  "agent's recommendation. A recommendation shows as the item's " +
  "Recommended badge, never as a picked answer: the user's form holds only " +
  "the user's own answers. note draws under the form's overview. The " +
  "form shows in this session headed 'Form from <session>', and the user's " +
  'answers come back to you for review before the asking agent gets them ' +
  `(${ROUND_RELEASE_TOOL} or ${ROUND_RETURN_TOOL}). Only the session the ` +
  'round is held for may pass it. A form holding a question with a look ' +
  "field needs looks, one entry per look question with the look critic's " +
  'report. A fail is refused while that look has send-backs left: send the ' +
  `form back with ${ROUND_SEND_BACK_TOOL} instead. Once a look has used its ` +
  `${MAX_SEND_BACKS} send-backs, a fail passes, and the critic's verdict and ` +
  "failing lines lead the item's rationale for the user to judge.";

const ANSWER_ROUND_DESCRIPTION =
  'Answer a form held for your review yourself, in place of the user. In ' +
  "answers, send one entry for every item the user answers but the app's " +
  'repeat question, which only the user answers and which stays ' +
  'unanswered: kind and index (1-based within that kind) name the item, ' +
  "and entry is its answer as the form's saved body holds it — a question " +
  '{choice, notes?}, a finding {choice, action, notes?} ' +
  'with choice 0 for ' +
  'an action picked alone, or {not_applicable: true}. Each answer carries ' +
  'research beside its entry: the searches you ran, the finding and ' +
  "decision ids you kept, and the settle test's outcome (settled, forked, " +
  "send_back or no_hits). The asking agent's " +
  'call returns your answers at ' +
  'once, marked answered_by: reviewer, and the user sees no form. A call ' +
  'that leaves any item unanswered is refused, and so is a form with a ' +
  'memory review or an item whose choice approves an action, which are ' +
  "the user's alone: never " +
  "fill an answer in the user's form. To leave items to the user, pass the " +
  `form with ${ROUND_PASS_TOOL} and send your pick for each item you are ` +
  "sure of as its recommendation. The review message's Next line leaves " +
  `${ROUND_ANSWER_TOOL} out on a form with a look or a memory review. ` +
  'A form holding a question with a look field is refused ' +
  `too: run the look critic, then call ${ROUND_PASS_TOOL} or ` +
  `${ROUND_SEND_BACK_TOOL}.`;

const SEND_BACK_ROUND_DESCRIPTION =
  'Send a form held for your review back to the asking agent unanswered; ' +
  'the user sees nothing. On a form with a look item, looks is required: ' +
  "one entry per question with a look field with the critic's report. A " +
  'look send-back holds at least one fail with its checklist: the asking ' +
  "agent's call returns each failing look's checklist, its reference image " +
  'paths and your note, and it renders again. A look is sent back at most ' +
  `${MAX_SEND_BACKS} times per asking session and look title; once a ` +
  `failing look's send-backs are spent, pass the form with ${ROUND_PASS_TOOL} ` +
  'and its fail verdict, and the user judges the look. A form send-back ' +
  'holds no fail: it sends the form back for research, with note ' +
  'required. Either way, items holds one entry per answerable item but a ' +
  "look item and the app's repeat question, each with research as " +
  `${ROUND_PASS_TOOL} takes it, and a note on each item to research, ` +
  'settle or re-ask. A form is sent back at most ' +
  `${MAX_SEND_BACKS} times per asking session and form heading; past them, ` +
  `pass the form with ${ROUND_PASS_TOOL}, unless an item rests on a broken ` +
  'or oversized test of agent docs or agent behaviour: send that form back ' +
  `with broken_run true. Either way the asking agent's ` +
  "call returns outcome 'rework', and its new form comes back to you for " +
  'review.';

const RELEASE_ROUND_DESCRIPTION =
  "Send the user's answers to a form you reviewed on to the asking agent's " +
  "waiting call, with the user's own answers unchanged, or with your answers " +
  'to items the user left blank. The app sends you a message with the ' +
  "user's answers when the user submits a form held for your review; name " +
  'its round in round_id. Call it once the answers hold no contradiction ' +
  "with the user's earlier decisions or the form's notes, and leave nothing " +
  'undefined for the asking agent. answers fills items the user left blank ' +
  "when the user's note hands them to you, each saved as your answer with " +
  'its cite.';

const RETURN_ROUND_DESCRIPTION =
  'Send a form back to the user with your callouts, instead of releasing the ' +
  "user's answers. In callouts, send one entry per item you question: kind " +
  'and index (1-based within that kind) name the item, and text says what to ' +
  'check — a contradiction with an earlier decision or a note, a change of ' +
  'mind with no reason given, or what the pick leaves undefined. The form ' +
  'opens again in this session showing only the items you call out, each ' +
  "with the user's own answer filled in and your callout as a comment, " +
  'never a pick; every other answer is held back as the user gave it. The ' +
  'whole answer set comes back to you the same way. You never change an ' +
  'answer yourself.';

const REVIEW_ROUND_ID_SCHEMA = {
  type: 'string',
  description: 'The round id from the review message.',
};

const REVIEW_NOTE_SCHEMA = {
  type: 'string',
  description:
    "A short note for the user, drawn under the form's overview. Inline " +
    'markdown only.',
};

const REVIEW_KIND_SCHEMA = {
  type: 'string',
  description:
    "The item's kind id: the singular of the ask_round list it came in, such " +
    'as question for questions and memory_review for memory_reviews.',
};

const REVIEW_INDEX_SCHEMA = {
  type: 'integer',
  minimum: 1,
  description: "The item's 1-based number within its kind.",
};

// The look critic's reports pass_round and send_back_round take.
const LOOKS_SCHEMA = {
  type: 'array',
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['index', 'report'],
    properties: {
      index: {
        type: 'integer',
        minimum: 1,
        description:
          "The look question's 1-based number among the form's questions.",
      },
      report: {
        type: 'string',
        description:
          "The look critic's final report, whole and unedited: its VERDICT, REGIONS, region and OVERLAP lines. The app reads the verdict and the failing lines from it and refuses a report not in that shape.",
      },
    },
  },
  description:
    "The look critic's report for each question with a look field, one entry each.",
};

// The `research` entry every review call carries per item.
const REVIEW_RESEARCH_SCHEMA = reviewResearchSchema(
  'What you researched on this item before the call: searches the research ' +
    'searches you ran, findings the finding and decision ids you kept, ' +
    "outcome the settle test's result — settled (one clear answer), forked " +
    '(several viable choices survive), send_back (research could answer it ' +
    'and nothing on file does) or no_hits (nothing on file, and research ' +
    'cannot answer it).',
);

// pass_round's entries: each item's research, with its changed
// recommendation or settle. Built on each call, since recommend_action's text
// follows the registered origins.
function reviewItemsSchema(): Record<string, unknown> {
  return {
    type: 'array',
    items: {
      type: 'object',
      additionalProperties: false,
      required: ['kind', 'index', 'research'],
      properties: {
        kind: REVIEW_KIND_SCHEMA,
        index: REVIEW_INDEX_SCHEMA,
        research: REVIEW_RESEARCH_SCHEMA,
        recommend: {
          type: 'integer',
          minimum: 1,
          description: QUESTION_RECOMMEND_DESCRIPTION,
        },
        rationale: {
          type: 'string',
          description: QUESTION_RATIONALE_DESCRIPTION,
        },
        recommend_action: {
          type: 'string',
          enum: [...FINDING_ACTIONS],
          description: recommendActionDescription(),
        },
        settle: {
          type: 'object',
          additionalProperties: false,
          required: ['choice', 'cite', 'reason'],
          properties: {
            choice: {
              type: 'integer',
              minimum: 0,
              description:
                'The 1-based number of your pick; 0 on a finding whose ' +
                'action has no choices.',
            },
            action: {
              type: 'string',
              enum: [...FINDING_ACTIONS],
              description:
                'Required on a finding, refused on every other kind.',
            },
            cite: {
              type: 'string',
              description:
                'The cite line of the source the settle rests on: a ' +
                "current finding, a user decision or a line of the user's " +
                'intent. It goes to the asking agent and the saved review, ' +
                'never to the user.',
            },
            reason: {
              type: 'string',
              description:
                'One plain sentence on why the source settles it, in plain ' +
                'words, with no research or decision id. It goes to the ' +
                "saved review for the agents' record, never to the user.",
            },
          },
          description:
            "Settles the item in the user's place; send it with no " +
            'recommend, rationale or recommend_action.',
        },
      },
    },
    description:
      'One entry per answerable item: its research, with any changed recommendation or settle.',
  };
}

// The form tools as MCP tools/list publishes them: ask_round, then
// collect_last_round.
// ask_round's item lists come from the same kinds parseRound validates with,
// in their order, so the schema and the validator agree, but for one case:
// the validator still reads a question's legacy `question` as its summary.
export function formsTools(kinds: readonly MainItemKind[]): ToolDefinition[] {
  return [
    {
      name: ROUND_OPEN_TOOL,
      description: askRoundDescription(kinds),
      inputSchema: {
        type: 'object',
        additionalProperties: false,
        required: ['heading', 'overview'],
        properties: {
          heading: {
            type: 'string',
            description: 'One line naming what this form settles.',
          },
          overview: {
            type: 'string',
            description:
              'One or two short sentences, low detail, shown under the ' +
              'heading: the work underway, then what this form focuses on. ' +
              'Inline markdown only.',
          },
          layout: { type: 'string', description: ROUND_LAYOUT_DESCRIPTION },
          cards: {
            type: 'array',
            items: { type: 'string' },
            description: ROUND_CARDS_DESCRIPTION,
          },
          ...Object.fromEntries(
            kinds.map((kind) => [kind.spec.argsKey, kind.describe()]),
          ),
        },
      },
    },
    {
      name: ROUND_COLLECT_TOOL,
      description: COLLECT_LAST_ROUND_DESCRIPTION,
      inputSchema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          round_id: {
            type: 'string',
            description:
              "The form to collect: the round_id from ask_round's result or " +
              "the app's wake message.",
          },
        },
      },
    },
  ];
}

// The review tools as MCP tools/list publishes them: pass_round,
// answer_round, release_round, return_round, then send_back_round. Their
// schemas name no kind.
export function reviewToolDefinitions(): ToolDefinition[] {
  return [
    {
      name: ROUND_PASS_TOOL,
      description: PASS_ROUND_DESCRIPTION,
      inputSchema: {
        type: 'object',
        additionalProperties: false,
        required: ['round_id'],
        properties: {
          round_id: REVIEW_ROUND_ID_SCHEMA,
          items: reviewItemsSchema(),
          note: REVIEW_NOTE_SCHEMA,
          looks: LOOKS_SCHEMA,
        },
      },
    },
    {
      name: ROUND_ANSWER_TOOL,
      description: ANSWER_ROUND_DESCRIPTION,
      inputSchema: {
        type: 'object',
        additionalProperties: false,
        required: ['round_id', 'answers'],
        properties: {
          round_id: REVIEW_ROUND_ID_SCHEMA,
          answers: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['kind', 'index', 'entry', 'research'],
              properties: {
                kind: REVIEW_KIND_SCHEMA,
                index: REVIEW_INDEX_SCHEMA,
                entry: {
                  type: 'object',
                  description:
                    "The item's answer as the form's saved body holds it.",
                },
                research: REVIEW_RESEARCH_SCHEMA,
              },
            },
            description: 'Your answers, one per answerable item.',
          },
        },
      },
    },
    {
      name: ROUND_RELEASE_TOOL,
      description: RELEASE_ROUND_DESCRIPTION,
      inputSchema: {
        type: 'object',
        additionalProperties: false,
        required: ['round_id'],
        properties: {
          round_id: REVIEW_ROUND_ID_SCHEMA,
          answers: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['kind', 'index', 'entry', 'research', 'cite'],
              properties: {
                kind: REVIEW_KIND_SCHEMA,
                index: REVIEW_INDEX_SCHEMA,
                entry: {
                  type: 'object',
                  description:
                    "Your pick as the form's saved body holds it, with no " +
                    'notes: a question {choice}, a finding {choice, action}.',
                },
                research: REVIEW_RESEARCH_SCHEMA,
                cite: {
                  type: 'string',
                  description:
                    'The line that settles the item, naming its source; the ' +
                    "asking agent reads it as the item's notes, after the " +
                    "user's own note.",
                },
              },
            },
            description:
              'Your answers to items the user left blank and handed to you ' +
              "in a note, one per item, numbered as the review message's " +
              'Answers list numbers them.',
          },
        },
      },
    },
    {
      name: ROUND_RETURN_TOOL,
      description: RETURN_ROUND_DESCRIPTION,
      inputSchema: {
        type: 'object',
        additionalProperties: false,
        required: ['round_id', 'callouts'],
        properties: {
          round_id: REVIEW_ROUND_ID_SCHEMA,
          callouts: {
            type: 'array',
            minItems: 1,
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['kind', 'index', 'text'],
              properties: {
                kind: REVIEW_KIND_SCHEMA,
                index: REVIEW_INDEX_SCHEMA,
                text: {
                  type: 'string',
                  description:
                    'What the user should check on this item. Plain text.',
                },
              },
            },
            description: 'Your callouts, one per item you question.',
          },
        },
      },
    },
    {
      name: ROUND_SEND_BACK_TOOL,
      description: SEND_BACK_ROUND_DESCRIPTION,
      inputSchema: {
        type: 'object',
        additionalProperties: false,
        required: ['round_id'],
        properties: {
          round_id: REVIEW_ROUND_ID_SCHEMA,
          looks: LOOKS_SCHEMA,
          note: {
            type: 'string',
            description:
              'What the asking agent should research, settle or re-ask; required when no look fails.',
          },
          broken_run: {
            type: 'boolean',
            description:
              "true when an item goes back because it rests on a test of agent docs or agent behaviour that failed to give its proof or ran larger than needed (manager rules, A form hand-off step 1); lifts the form's two-send-back limit for this call.",
          },
          items: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['kind', 'index', 'research'],
              properties: {
                kind: REVIEW_KIND_SCHEMA,
                index: REVIEW_INDEX_SCHEMA,
                research: REVIEW_RESEARCH_SCHEMA,
                note: {
                  type: 'string',
                  description:
                    'What to research, settle or re-ask for this item.',
                },
              },
            },
            description:
              "One entry per answerable item but a look item and the app's repeat question, each with its research; a note on each item sent back.",
          },
        },
      },
    },
  ];
}

// The review tools' answer while the app is closed: no form or answers are
// held, and the asking session sends its form again once the app opens.
export const REVIEW_OFFLINE: OfflineAnswer = {
  result: textResult(
    'The app is closed, so no form is held for review. The asking session sends its form again once the app opens.',
  ),
  replay: false,
};

// ask_round's answer while the app is closed: the agent takes the recommended
// picks, as a headless session does. collect_last_round has none, so it
// answers that it did not run.
export const ASK_ROUND_OFFLINE: OfflineAnswer = {
  result: textResult(
    "The app is closed, so no form was shown. Take each item's recommended pick.",
  ),
  replay: false,
};
