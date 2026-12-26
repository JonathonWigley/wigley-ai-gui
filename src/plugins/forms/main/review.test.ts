import { describe, expect, it } from 'vitest';
import type { UserMessage } from '../../../contracts/agent';
import type {
  AgentFormHolds,
  AgentFormListener,
  AgentFormPresenter,
  PagePictures,
} from '../../../contracts/agent-forms';
import type { Timers } from '../../../contracts/ambient';
import type {
  HandOffItem,
  PresenterFormStop,
  PresenterRoute,
  PresenterSection,
} from '../../../contracts/presenter-route';
import { fakeTimers } from '../../../shared/fake-timers.test-support';
import type { ChatMainExports, ChatSessionInfo } from '../../chat/contract';
import type {
  Receipt,
  ReceiptState,
  SendRequest,
  SendResult,
} from '../../mailbox/contract';
import type { SessionsMainExports } from '../../sessions/contract';
import { isJsonObject } from '../../../shared/json';
import type {
  AnswerEntry,
  FindingAnswerEntry,
  FormBody,
  HeldRound,
  MainItemKind,
  QuestionResearch,
  Round,
  RoundCallout,
  SettledItem,
} from '../contract';
import { useBuiltInFindingOrigins } from '../finding-origins.test-support';
import { markdownImages } from './images';
import { BUILT_IN_KINDS } from './kinds/formats';
import { memoryReview } from './kinds/memory-review/memory-review.test-support';
import {
  answerCopyText,
  answerPartsOrNull,
  answersHandOffText,
  createReviewHold,
  handOffItemsOf,
  handOffText,
  ownerTitle,
} from './review';
import { parseRound, returnedRound, settledRound } from './round';

useBuiltInFindingOrigins();

function question(overrides: Record<string, unknown> = {}) {
  return {
    title: 'Name',
    summary: 'Which name the file takes.',
    context: 'Two names fit.',
    choices: ['A', 'B'],
    recommend: 2,
    rationale: 'B fits.',
    ...overrides,
  };
}

function finding(overrides: Record<string, unknown> = {}) {
  return {
    title: 'Stale cache',
    origin: 'caused',
    severity: 'important',
    impact: 'Users see stale data after a reload.',
    finding: 'The cache keeps entries after a reload.',
    proof: '- `cache.ts:40` never clears',
    choices: [
      { text: 'Fix it', reason: 'It is one line.', action: 'fix_now' },
      { text: 'Later', reason: 'Reloads are rare.', action: 'follow_up' },
    ],
    recommend: 1,
    recommend_action: 'fix_now',
    ...overrides,
  };
}

// A look question titled `title` showing a reference and a render.
function lookQuestion(title: string, overrides: Record<string, unknown> = {}) {
  return question({
    title,
    summary: 'Match the mock. ![Reference](/r/ref.png)',
    context: '![render](/r/whole.png)',
    look: { sign_off: 1 },
    ...overrides,
  });
}

function roundOf(args: Record<string, unknown>): Round {
  return parseRound(BUILT_IN_KINDS, { heading: 'Pick', ...args });
}

const CACHE_RESEARCH: QuestionResearch = {
  findings: ['R30.4'],
  searches: ['cache key per profile'],
  forked: 'two viable choices',
};

interface Sketch {
  caption: string;
}

// A registered kind whose items have no title, showing the images of their
// caption.
const sketchKind: MainItemKind<Sketch, object, object> = {
  spec: {
    id: 'sketch',
    argsKey: 'sketches',
    bodyKey: 'sketch_answers',
    resultKey: 'sketches',
    fingerprintJoinsWhenEmpty: false,
    answerable: false,
  },
  noun: 'sketch',
  describe: () => ({ type: 'array' }),
  parse: (raw) => ({
    caption:
      isJsonObject(raw) && typeof raw.caption === 'string' ? raw.caption : '',
  }),
  layout: () => null,
  fingerprintContent: (sketch) => ({ caption: sketch.caption }),
  readEntry: () => ({}),
  recommendedEntry: () => ({}),
  result: () => ({}),
  images: (sketch, homeDir) => markdownImages(sketch.caption, homeDir),
};

const HOOK_LINE = 'Read the review guide first.';

// The sentence that ends every form hand-off's Next line.
const BROKEN_RUN_TAIL =
  ' An item whose choices or evidence rest on a test of agent docs or agent behaviour (a doc-trial or an agent eval) goes back when a run it rests on failed to give its proof, whatever its Research line or recommendation says (step 1).';

const NEXT_LINE =
  'Next: call pass_round with round_id r-1, with one items entry per answerable item, each carrying its research, settling each item a source answers; answer_round when every item settles or you are sure of every item; or send_back_round with a note naming what to research, settle or re-ask.' +
  BROKEN_RUN_TAIL;

const LOOK_NEXT_BASE =
  "Next: call pass_round or send_back_round with round_id r-1, with the look critic's report for each look in looks and one items entry per answerable item but a look, each carrying its research.";

const LOOK_NEXT_LINE = LOOK_NEXT_BASE + BROKEN_RUN_TAIL;

// The tail a round's Next line gets for its user-only items `names`.
function userOnlyTail(names: string): string {
  return ` Only the user answers ${names}: send your pick for each as its recommend in pass_round.`;
}

function userOnlyNextLine(names: string): string {
  return (
    'Next: call pass_round with round_id r-1, with one items entry per answerable item, each carrying its research, settling each item a source answers; or send_back_round with a note naming what to research, settle or re-ask.' +
    userOnlyTail(names) +
    BROKEN_RUN_TAIL
  );
}

const MEMORY_NEXT_LINE = userOnlyNextLine('memory review 1');

const HAND_OFF_SAVED_PATH = '/home/user/.agents/wigley-forms/rounds/r-1.json';

const HAND_OFF_FIRST_LINE =
  'A form from "Worker title" (row row-w) waits for your review: round r-1, "Pick".';

// The `Looks:` line of question `n` titled `title`, sign-off choice 1.
function lookLine(n: number, title: string, used: number): string {
  return `- question ${n} "${title}": sign off is choice 1; send-backs used ${used} of 2. Pass the critic's report whole in pass_round or send_back_round looks.`;
}

// The `Items:` line of question `n` built by `question` with `title`.
function questionLine(n: number, title: string): string {
  return `- question ${n}: "${title}" — choices: 1) A 2) B; recommended 2: B fits.`;
}

interface WrittenSection {
  heading: string;
  lines: readonly string[];
}

// The hand-off of `round` from `Worker title`'s row `row-w` as round `r-1`.
function handOff(
  round: Round,
  options: {
    hookLines?: readonly string[];
    kinds?: readonly MainItemKind[];
    sendBacksUsed?: ReadonlyMap<string, number>;
    sections?: readonly WrittenSection[];
    pagePictures?: PagePictures;
  } = {},
): string {
  return handOffText(options.kinds ?? BUILT_IN_KINDS, {
    ownerTitle: 'Worker title',
    ownerId: 'row-w',
    roundId: 'r-1',
    round,
    hookLines: options.hookLines ?? [HOOK_LINE],
    sections: options.sections ?? [],
    savedPath: HAND_OFF_SAVED_PATH,
    homeDir: '/home/user',
    pagePictures: options.pagePictures ?? {},
    sendBacksUsed: options.sendBacksUsed ?? new Map(),
  });
}

const HAND_OFF_HEAD = [
  'A form from "Worker title" (row row-w) waits for your review: round r-1, "Pick".',
  'Two things.',
  'Items:',
  '- finding 1: "Stale cache" (caused, important) — choices: 1) [fix_now] Fix it 2) [follow_up] Later; recommended 1 (fix_now)',
  '- question 1: "Name" — choices: 1) A 2) B; recommended 2: B fits.; approves: choice 1 → push main',
];

const CACHE_RESEARCH_LINE =
  '- question 2 "Cache key": findings R30.4 · searches "cache key per profile" · forked: two viable choices';

// A round with a research block and an images block.
function sectionRound(): Round {
  return roundOf({
    questions: [
      question({ context: '![render](/r/name.png)' }),
      question({ title: 'Cache key', research: CACHE_RESEARCH }),
    ],
  });
}

// `sectionRound`'s hand-off through its Research block.
const SECTION_ROUND_HEAD = [
  HAND_OFF_FIRST_LINE,
  'Items:',
  questionLine(1, 'Name'),
  questionLine(2, 'Cache key'),
  'Research:',
  CACHE_RESEARCH_LINE,
];

// `sectionRound`'s hand-off from its Images block on.
const SECTION_ROUND_TAIL = [
  'Images:',
  '- question 1 "Name": render /r/name.png',
  HOOK_LINE,
  NEXT_LINE,
];

describe('handOffText', () => {
  // Parsed inside each test: the finding's origin registers only then.
  const round = () =>
    roundOf({
      overview: 'Two things.',
      questions: [question({ approves: [{ choice: 1, action: 'push main' }] })],
      findings: [finding()],
    });

  // Breaks if a line is dropped or reordered, a hook line lands outside the
  // items and the Next line, no hook line leaves a blank line, an image takes
  // the wrong role or order, an empty block still writes its heading, a look
  // takes another look's count or a missing count is not 0, an untitled item
  // writes a title, a look round, a round with a memory review or one with a
  // choice that approves an action keeps the answer_round Next line, a memory
  // review or an approving question is left out of the recommend-only tail, a
  // question with no research writes a research line, empty findings or searches
  // write nothing in place of `none`, a line break in research text
  // splits its line, a section lands outside the Research and Images blocks
  // or out of route order, or a section with no lines writes its heading.
  it.each<{
    case: string;
    round: () => Round;
    kinds?: readonly MainItemKind[];
    hookLines: readonly string[];
    sendBacksUsed?: ReadonlyMap<string, number>;
    sections?: readonly WrittenSection[];
    pagePictures?: PagePictures;
    lines: readonly string[];
  }>([
    {
      case: 'a round with no images and a hook line',
      round,
      hookLines: [HOOK_LINE],
      lines: [...HAND_OFF_HEAD, HOOK_LINE, userOnlyNextLine('question 1')],
    },
    {
      case: 'no hook lines',
      round,
      hookLines: [],
      lines: [...HAND_OFF_HEAD, userOnlyNextLine('question 1')],
    },
    {
      case: 'a look question with two renders and a finding with one image',
      round: () =>
        roundOf({
          questions: [
            lookQuestion('Shop popup', {
              context: '![render](/r/whole.png) ![render crop](/r/crop-1.png)',
            }),
          ],
          findings: [
            finding({
              finding: 'The cache keeps entries. ![render](/r/cache.png)',
            }),
          ],
        }),
      hookLines: [HOOK_LINE],
      sendBacksUsed: new Map([['Shop popup', 1]]),
      lines: [
        HAND_OFF_FIRST_LINE,
        'Items:',
        '- finding 1: "Stale cache" (caused, important) — choices: 1) [fix_now] Fix it 2) [follow_up] Later; recommended 1 (fix_now)',
        questionLine(1, 'Shop popup'),
        'Images:',
        '- finding 1 "Stale cache": render /r/cache.png',
        '- question 1 "Shop popup": reference /r/ref.png · render /r/whole.png · render /r/crop-1.png',
        'Looks:',
        lookLine(1, 'Shop popup', 1),
        HOOK_LINE,
        LOOK_NEXT_LINE,
      ],
    },
    {
      case: 'a look question of two live pages, one with parts',
      round: () =>
        roundOf({
          questions: [
            lookQuestion('Shop popup', {
              summary: 'Does it match?',
              context:
                '```html\n/w/mock.html\n```\n\n```html\n/w/render.html\n```',
            }),
          ],
        }),
      hookLines: [HOOK_LINE],
      pagePictures: {
        '/w/mock.html': [{ path: '/p/a.png', alt: 'Mock', isReference: true }],
        '/w/render.html': [
          { path: '/p/b.png', alt: 'Render', isReference: false },
          { path: '/p/c.png', alt: 'Render, part 1 of 1', isReference: false },
        ],
      },
      lines: [
        HAND_OFF_FIRST_LINE,
        'Items:',
        questionLine(1, 'Shop popup'),
        'Images:',
        '- question 1 "Shop popup": reference /p/a.png · render /p/b.png · render /p/c.png',
        'Looks:',
        lookLine(1, 'Shop popup', 0),
        HOOK_LINE,
        LOOK_NEXT_LINE,
      ],
    },
    {
      case: 'a registered kind item with no title',
      round: () =>
        parseRound([...BUILT_IN_KINDS, sketchKind], {
          heading: 'Pick',
          sketches: [{ caption: 'A sketch. ![render](/r/sketch.png)' }],
        }),
      kinds: [...BUILT_IN_KINDS, sketchKind],
      hookLines: [HOOK_LINE],
      lines: [
        HAND_OFF_FIRST_LINE,
        'Items:',
        '- sketch 1',
        'Images:',
        '- sketch 1: render /r/sketch.png',
        HOOK_LINE,
        NEXT_LINE,
      ],
    },
    {
      case: 'two look questions with counts 0 and 1',
      round: () =>
        roundOf({
          questions: [
            lookQuestion('Shop popup'),
            lookQuestion('Shop banner', {
              summary: '![Mock](/r/mock.png)',
              context: '![render](/r/banner.png)',
            }),
          ],
        }),
      hookLines: [HOOK_LINE],
      sendBacksUsed: new Map([
        ['Shop popup', 0],
        ['Shop banner', 1],
      ]),
      lines: [
        HAND_OFF_FIRST_LINE,
        'Items:',
        questionLine(1, 'Shop popup'),
        questionLine(2, 'Shop banner'),
        'Images:',
        '- question 1 "Shop popup": reference /r/ref.png · render /r/whole.png',
        '- question 2 "Shop banner": reference /r/mock.png · render /r/banner.png',
        'Looks:',
        lookLine(1, 'Shop popup', 0),
        lookLine(2, 'Shop banner', 1),
        HOOK_LINE,
        LOOK_NEXT_LINE,
      ],
    },
    {
      case: 'a question with research and one without',
      round: () =>
        roundOf({
          questions: [
            question({ context: '![render](/r/name.png)' }),
            question({ title: 'Cache key', research: CACHE_RESEARCH }),
          ],
        }),
      hookLines: [HOOK_LINE],
      lines: [
        HAND_OFF_FIRST_LINE,
        'Items:',
        questionLine(1, 'Name'),
        questionLine(2, 'Cache key'),
        'Research:',
        '- question 2 "Cache key": findings R30.4 · searches "cache key per profile" · forked: two viable choices',
        'Images:',
        '- question 1 "Name": render /r/name.png',
        HOOK_LINE,
        NEXT_LINE,
      ],
    },
    {
      case: 'a memory review with research',
      round: () =>
        roundOf({
          memory_reviews: [memoryReview({ research: CACHE_RESEARCH })],
        }),
      hookLines: [],
      lines: [
        HAND_OFF_FIRST_LINE,
        'Items:',
        '- memory review 1: "Ask before every push" (managers/D7) — choices: 1) Keep 2) Discard; recommended 2: The guard covers the rule.',
        'Research:',
        '- memory review 1 "Ask before every push": findings R30.4 · searches "cache key per profile" · forked: two viable choices',
        MEMORY_NEXT_LINE,
      ],
    },
    {
      case: 'a memory review and a question, both with research',
      round: () =>
        roundOf({
          questions: [question({ research: CACHE_RESEARCH })],
          memory_reviews: [memoryReview({ research: CACHE_RESEARCH })],
        }),
      hookLines: [],
      lines: [
        HAND_OFF_FIRST_LINE,
        'Items:',
        '- memory review 1: "Ask before every push" (managers/D7) — choices: 1) Keep 2) Discard; recommended 2: The guard covers the rule.',
        questionLine(1, 'Name'),
        'Research:',
        '- memory review 1 "Ask before every push": findings R30.4 · searches "cache key per profile" · forked: two viable choices',
        '- question 1 "Name": findings R30.4 · searches "cache key per profile" · forked: two viable choices',
        MEMORY_NEXT_LINE,
      ],
    },
    {
      case: 'a memory review and a question with an approving choice',
      round: () =>
        roundOf({
          questions: [
            question(),
            question({ approves: [{ choice: 1, action: 'push main' }] }),
          ],
          memory_reviews: [memoryReview()],
        }),
      hookLines: [],
      lines: [
        HAND_OFF_FIRST_LINE,
        'Items:',
        '- memory review 1: "Ask before every push" (managers/D7) — choices: 1) Keep 2) Discard; recommended 2: The guard covers the rule.',
        questionLine(1, 'Name'),
        `${questionLine(2, 'Name')}; approves: choice 1 → push main`,
        userOnlyNextLine('memory review 1, question 2'),
      ],
    },
    {
      case: 'two memory reviews and a look question',
      round: () =>
        roundOf({
          questions: [lookQuestion('Shop popup')],
          memory_reviews: [memoryReview(), memoryReview()],
        }),
      hookLines: [],
      lines: [
        HAND_OFF_FIRST_LINE,
        'Items:',
        '- memory review 1: "Ask before every push" (managers/D7) — choices: 1) Keep 2) Discard; recommended 2: The guard covers the rule.',
        '- memory review 2: "Ask before every push" (managers/D7) — choices: 1) Keep 2) Discard; recommended 2: The guard covers the rule.',
        questionLine(1, 'Shop popup'),
        'Images:',
        '- question 1 "Shop popup": reference /r/ref.png · render /r/whole.png',
        'Looks:',
        lookLine(1, 'Shop popup', 0),
        LOOK_NEXT_BASE +
          userOnlyTail('memory review 1, memory review 2') +
          BROKEN_RUN_TAIL,
      ],
    },
    {
      case: 'research with no findings, and with no searches',
      round: () =>
        roundOf({
          questions: [
            question({
              research: {
                findings: [],
                searches: ['name rule', 'file names'],
                forked: 'no rule fits',
              },
            }),
            question({
              title: 'Cache key',
              research: {
                findings: ['R30.4', 'D52'],
                searches: [],
                forked: 'both hold',
              },
            }),
          ],
        }),
      hookLines: [],
      lines: [
        HAND_OFF_FIRST_LINE,
        'Items:',
        questionLine(1, 'Name'),
        questionLine(2, 'Cache key'),
        'Research:',
        '- question 1 "Name": findings none · searches "name rule"; "file names" · forked: no rule fits',
        '- question 2 "Cache key": findings R30.4, D52 · searches none · forked: both hold',
        NEXT_LINE,
      ],
    },
    {
      case: 'research text with line breaks',
      round: () =>
        roundOf({
          questions: [
            question({
              research: {
                findings: ['R30.4\nD52'],
                searches: ['name\r\n  rule'],
                forked: 'no rule\nfits',
              },
            }),
          ],
        }),
      hookLines: [],
      lines: [
        HAND_OFF_FIRST_LINE,
        'Items:',
        questionLine(1, 'Name'),
        'Research:',
        '- question 1 "Name": findings R30.4 D52 · searches "name rule" · forked: no rule fits',
        NEXT_LINE,
      ],
    },
    {
      case: 'a look question with no count',
      round: () => roundOf({ questions: [lookQuestion('Shop popup')] }),
      hookLines: [HOOK_LINE],
      sendBacksUsed: new Map([['Shop banner', 2]]),
      lines: [
        HAND_OFF_FIRST_LINE,
        'Items:',
        questionLine(1, 'Shop popup'),
        'Images:',
        '- question 1 "Shop popup": reference /r/ref.png · render /r/whole.png',
        'Looks:',
        lookLine(1, 'Shop popup', 0),
        HOOK_LINE,
        LOOK_NEXT_LINE,
      ],
    },
    {
      case: 'a section with two lines',
      round: sectionRound,
      hookLines: [HOOK_LINE],
      sections: [{ heading: 'Decisions:', lines: ['- d1', '- d2'] }],
      lines: [
        ...SECTION_ROUND_HEAD,
        'Decisions:',
        '- d1',
        '- d2',
        ...SECTION_ROUND_TAIL,
      ],
    },
    {
      case: 'a section with no lines',
      round: sectionRound,
      hookLines: [HOOK_LINE],
      sections: [{ heading: 'Decisions:', lines: [] }],
      lines: [...SECTION_ROUND_HEAD, ...SECTION_ROUND_TAIL],
    },
    {
      case: 'two sections',
      round: sectionRound,
      hookLines: [HOOK_LINE],
      sections: [
        { heading: 'Decisions:', lines: ['- d1'] },
        { heading: 'Standing:', lines: ['- s1'] },
      ],
      lines: [
        ...SECTION_ROUND_HEAD,
        'Decisions:',
        '- d1',
        'Standing:',
        '- s1',
        ...SECTION_ROUND_TAIL,
      ],
    },
  ])(
    'handOffText_Round_WritesEachItem: $case',
    ({
      round: caseRound,
      kinds,
      hookLines,
      sendBacksUsed,
      sections,
      pagePictures,
      lines,
    }) => {
      expect(
        handOff(caseRound(), {
          kinds,
          hookLines,
          sendBacksUsed,
          sections,
          pagePictures,
        }).split('\n'),
      ).toEqual(lines);
    },
  );

  // Breaks if a cut counts UTF-16 units or drops the `…`.
  it.each([
    {
      case: 'a choice of 81 code points',
      value: 'x'.repeat(81),
      args: question({ choices: ['x'.repeat(81), 'B'] }),
      shown: `1) ${'x'.repeat(79)}… 2) B`,
      isWhole: false,
    },
    {
      case: 'a choice of 80 code points',
      value: 'x'.repeat(80),
      args: question({ choices: ['x'.repeat(80), 'B'] }),
      shown: `1) ${'x'.repeat(80)} 2) B`,
      isWhole: true,
    },
    {
      case: 'a rationale of 201 code points',
      value: 'r'.repeat(201),
      args: question({ rationale: 'r'.repeat(201) }),
      shown: `recommended 2: ${'r'.repeat(199)}…`,
      isWhole: false,
    },
    {
      case: 'a choice of 80 emoji',
      value: '😀'.repeat(80),
      args: question({ choices: ['😀'.repeat(80), 'B'] }),
      shown: `1) ${'😀'.repeat(80)} 2) B`,
      isWhole: true,
    },
  ])(
    'handOffText_LongValues_CutsThem: $case',
    ({ value, args, shown, isWhole }) => {
      const text = handOff(roundOf({ questions: [args] }));

      expect(text).toContain(shown);
      expect(text.includes(value)).toBe(isWhole);
    },
  );

  // Breaks if a long hand-off still writes its items, points nowhere, drops
  // its hook lines, or drops its Research, Images or Looks block with the
  // items.
  it('handOffText_Over4000_PointsToTheSavedRound', () => {
    const choices = ['a'.repeat(80), 'b'.repeat(80)];
    const many = roundOf({
      questions: [
        lookQuestion('Question 1', { choices }),
        ...Array.from({ length: 59 }, (_, i) =>
          question({
            title: `Question ${i + 2}`,
            choices,
            ...(i === 0 ? { research: CACHE_RESEARCH } : {}),
          }),
        ),
      ],
    });

    expect(handOff(many).split('\n')).toEqual([
      HAND_OFF_FIRST_LINE,
      `Items: 60 items; read them in the saved round ${HAND_OFF_SAVED_PATH}.`,
      'Research:',
      '- question 2 "Question 2": findings R30.4 · searches "cache key per profile" · forked: two viable choices',
      'Images:',
      '- question 1 "Question 1": reference /r/ref.png · render /r/whole.png',
      'Looks:',
      lookLine(1, 'Question 1', 0),
      HOOK_LINE,
      LOOK_NEXT_LINE,
    ]);
  });

  // Breaks if the cut drops the first non-look line before the last, drops a
  // look question's line, misplaces or miscounts the `more items` line, falls
  // back to the saved round while cutting images would fit the items, or
  // stops while the message is still over the cap.
  it('handOffText_ImageBlockOverCap_CutsNonLookLinesBeforeTheItems', () => {
    const many = roundOf({
      findings: [
        finding({
          finding: 'The cache keeps entries. ![render](/r/cache.png)',
        }),
      ],
      questions: [
        lookQuestion('Shop popup'),
        question({
          title: 'Banner',
          context: `![render](/r/${'b'.repeat(3600)}.png)`,
        }),
        question({
          title: 'Badge',
          context: `![render](/r/${'c'.repeat(2500)}.png)`,
        }),
      ],
    });

    const text = handOff(many);

    expect(text.split('\n')).toEqual([
      HAND_OFF_FIRST_LINE,
      'Items:',
      '- finding 1: "Stale cache" (caused, important) — choices: 1) [fix_now] Fix it 2) [follow_up] Later; recommended 1 (fix_now)',
      questionLine(1, 'Shop popup'),
      questionLine(2, 'Banner'),
      questionLine(3, 'Badge'),
      'Images:',
      '- finding 1 "Stale cache": render /r/cache.png',
      '- question 1 "Shop popup": reference /r/ref.png · render /r/whole.png',
      `- 2 more items with images: read them in the saved round ${HAND_OFF_SAVED_PATH}.`,
      'Looks:',
      lookLine(1, 'Shop popup', 0),
      HOOK_LINE,
      LOOK_NEXT_LINE,
    ]);
    expect(Array.from(text).length).toBeLessThanOrEqual(4000);
  });

  // Breaks if the items fall back to the pointer, or a section line is cut,
  // while a non-look image line is left, the section cut starts anywhere but
  // the last line of the last section with lines, a cut section loses its
  // heading or its closing line, or miscounts its cut lines.
  it.each([
    {
      case: 'image first, then the last section, items inline',
      round: () =>
        roundOf({
          questions: [
            question({
              title: 'Banner',
              context: `![render](/r/${'b'.repeat(800)}.png)`,
            }),
          ],
        }),
      sections: [
        {
          heading: 'First:',
          lines: [`- ${'f'.repeat(1500)}`, `- ${'g'.repeat(1500)}`],
        },
        { heading: 'Second:', lines: [`- ${'s'.repeat(1500)}`] },
      ],
      lines: [
        HAND_OFF_FIRST_LINE,
        'Items:',
        questionLine(1, 'Banner'),
        'First:',
        `- ${'f'.repeat(1500)}`,
        `- ${'g'.repeat(1500)}`,
        'Second:',
        '- 1 more line not shown',
        'Images:',
        `- 1 more item with images: read them in the saved round ${HAND_OFF_SAVED_PATH}.`,
        HOOK_LINE,
        NEXT_LINE,
      ],
    },
    {
      case: 'every image and section line, then the pointer',
      round: () =>
        roundOf({
          questions: Array.from({ length: 60 }, (_, i) =>
            question({
              title: `Question ${i + 1}`,
              choices: ['a'.repeat(80), 'b'.repeat(80)],
              ...(i === 0
                ? { context: `![render](/r/${'b'.repeat(100)}.png)` }
                : {}),
            }),
          ),
        }),
      sections: [
        {
          heading: 'First:',
          lines: [`- ${'f'.repeat(100)}`, `- ${'g'.repeat(100)}`],
        },
      ],
      lines: [
        HAND_OFF_FIRST_LINE,
        `Items: 60 items; read them in the saved round ${HAND_OFF_SAVED_PATH}.`,
        'First:',
        `- ${'f'.repeat(100)}`,
        `- ${'g'.repeat(100)}`,
        'Images:',
        `- question 1 "Question 1": render /r/${'b'.repeat(100)}.png`,
        HOOK_LINE,
        NEXT_LINE,
      ],
    },
  ])(
    'handOffText_OverCap_CutsImagesThenSectionLinesBeforeItems: $case',
    ({ round: caseRound, sections, lines }) => {
      const text = handOff(caseRound(), { sections });

      expect(text.split('\n')).toEqual(lines);
      expect(Array.from(text).length).toBeLessThanOrEqual(4000);
    },
  );

  // Breaks if the cap counts UTF-16 units, is off by one, or a cut adds no
  // closing line.
  it.each([
    {
      case: 'at the cap',
      over: 0,
      lines: (last: string) => [
        HAND_OFF_FIRST_LINE,
        'Items:',
        questionLine(1, 'Name'),
        'Decisions:',
        `- ${'a'.repeat(100)}`,
        last,
        HOOK_LINE,
        NEXT_LINE,
      ],
    },
    {
      case: 'one point over',
      over: 1,
      lines: () => [
        HAND_OFF_FIRST_LINE,
        'Items:',
        questionLine(1, 'Name'),
        'Decisions:',
        `- ${'a'.repeat(100)}`,
        '- 1 more line not shown',
        HOOK_LINE,
        NEXT_LINE,
      ],
    },
  ])('handOffText_CapBoundary_CutsPastIt: $case', ({ over, lines }) => {
    const handOffRound = roundOf({ questions: [question()] });
    const withLastLine = (last: string) =>
      handOff(handOffRound, {
        sections: [
          { heading: 'Decisions:', lines: [`- ${'a'.repeat(100)}`, last] },
        ],
      });
    const fill = 4000 - Array.from(withLastLine('')).length + over;
    const last = '😀'.repeat(fill);

    expect(withLastLine(last).split('\n')).toEqual(lines(last));
  });
});

// Breaks if an item's label differs from the Research and Images blocks',
// its text repeats or drops the title, its findings are not cited, or an item
// is dropped or reordered.
describe('handOffItemsOf', () => {
  // The built-in kinds with the finding kind's review text `reviewText`.
  const findingReviewing = (reviewText: MainItemKind['reviewText']) =>
    BUILT_IN_KINDS.map((kind) =>
      kind.spec.id === 'finding' ? { ...kind, reviewText } : kind,
    );

  it.each<{
    case: string;
    round: () => Round;
    kinds?: readonly MainItemKind[];
    items: readonly HandOffItem[];
  }>([
    {
      case: 'questions, one with research',
      round: () =>
        roundOf({
          questions: [
            question(),
            question({ title: 'Cache key', research: CACHE_RESEARCH }),
          ],
        }),
      items: [
        {
          label: 'question 1 "Name"',
          text: '"Name" — choices: 1) A 2) B; recommended 2: B fits.',
          cited: [],
        },
        {
          label: 'question 2 "Cache key"',
          text: '"Cache key" — choices: 1) A 2) B; recommended 2: B fits.',
          cited: ['R30.4'],
        },
      ],
    },
    {
      case: 'a finding with a string title and no research, before a question',
      round: () => roundOf({ questions: [question()], findings: [finding()] }),
      items: [
        {
          label: 'finding 1 "Stale cache"',
          text: '"Stale cache" (caused, important) — choices: 1) [fix_now] Fix it 2) [follow_up] Later; recommended 1 (fix_now)',
          cited: [],
        },
        {
          label: 'question 1 "Name"',
          text: '"Name" — choices: 1) A 2) B; recommended 2: B fits.',
          cited: [],
        },
      ],
    },
    {
      case: 'an item with no title',
      round: () =>
        parseRound([...BUILT_IN_KINDS, sketchKind], {
          heading: 'Pick',
          sketches: [{ caption: 'A sketch.' }],
        }),
      kinds: [...BUILT_IN_KINDS, sketchKind],
      items: [{ label: 'sketch 1', text: '', cited: [] }],
    },
    {
      case: 'a review text that leaves out the title',
      round: () => roundOf({ findings: [finding()] }),
      kinds: findingReviewing(() => 'fix it now'),
      items: [
        {
          label: 'finding 1 "Stale cache"',
          text: 'Stale cache fix it now',
          cited: [],
        },
      ],
    },
    {
      case: 'a review text that starts with the bare title',
      round: () => roundOf({ findings: [finding()] }),
      kinds: findingReviewing(() => 'Stale cache: fix it now'),
      items: [
        {
          label: 'finding 1 "Stale cache"',
          text: 'Stale cache: fix it now',
          cited: [],
        },
      ],
    },
    {
      case: 'a kind with no review text',
      round: () => roundOf({ findings: [finding()] }),
      kinds: findingReviewing(undefined),
      items: [
        { label: 'finding 1 "Stale cache"', text: 'Stale cache', cited: [] },
      ],
    },
  ])('handOffItemsOf_ $case', ({ round, kinds, items }) => {
    expect(handOffItemsOf(kinds ?? BUILT_IN_KINDS, round())).toEqual(items);
  });
});

// Breaks if the fallback order changes.
describe('ownerTitle', () => {
  it.each([
    {
      case: 'an editable title',
      titles: { user: 'Mine', agent: 'A', firstMessage: null },
      label: 'gamma 2',
      expected: 'Mine',
    },
    {
      case: 'every title null',
      titles: { user: null, agent: null, firstMessage: null },
      label: 'gamma 2',
      expected: 'gamma 2',
    },
    {
      case: 'no titles, no label',
      titles: null,
      label: null,
      expected: 'row-w',
    },
  ])('ownerTitle_ $case', ({ titles, label, expected }) => {
    const sessions = {
      titles: () => titles,
      label: () => label,
    } as unknown as Pick<SessionsMainExports, 'titles' | 'label'>;

    expect(ownerTitle(sessions, 'row-w')).toBe(expected);
  });
});

function answer(entry: Partial<AnswerEntry>): AnswerEntry {
  return {
    index: 1,
    choice: 0,
    not_applicable: false,
    notes: '',
    dont_ask: false,
    dont_ask_reason: '',
    ...entry,
  };
}

function findingAnswer(entry: Partial<FindingAnswerEntry>): FindingAnswerEntry {
  return {
    ...answer(entry),
    action: '',
    action_label: '',
    recommend_action_label: 'Fix now',
    ...entry,
  };
}

function body(
  answers: AnswerEntry[],
  findingAnswers: FindingAnswerEntry[] = [],
  note = '',
): FormBody {
  return {
    note,
    answers,
    finding_answers: findingAnswers,
  };
}

// The answer parts of `body` to `round` with the built-in kinds.
function partsOf(round: Round, answers: FormBody): string[] {
  const parts = answerPartsOrNull(
    BUILT_IN_KINDS,
    round,
    answers,
    'answer parts not built',
    () => undefined,
  );
  if (parts === null) {
    throw new Error('answer parts not built');
  }
  return parts;
}

const SAVED_PATH = '/home/user/.agents/wigley-forms/rounds/r-1.json';

const ANSWERS_HEAD =
  'The user answered the form from "Worker title" (row row-w): round r-1, "Pick".';

const ANSWERS_NEXT =
  'Next: call release_round with round_id r-1 to send the answers on unchanged, release_round with answers for items the user left blank and handed to you in a note, or return_round with round_id r-1 and one callout per item you question.';

const SETTLED_HEAD =
  "Settled (numbers are the asking agent's, not the Answers numbers):";

// The round the worker sent: two questions and a finding.
function sentRound(): Round {
  return roundOf({
    questions: [question(), question({ title: 'Cache key' })],
    findings: [finding()],
  });
}

// The settles of the sent round's question 2 (choice 1) and its finding 1
// (choice 2).
function settledOf(sent: Round): SettledItem[] {
  return [
    {
      kind: 'question',
      index: 2,
      item: sent.items.question?.[1],
      entry: { ...answer({ index: 2, choice: 1, notes: 'R30.4' }) },
    },
    {
      kind: 'finding',
      index: 1,
      item: sent.items.finding?.[0],
      entry: {
        ...findingAnswer({
          index: 1,
          choice: 2,
          action: 'follow_up',
          notes: 'D52',
        }),
      },
    },
  ];
}

describe('answersHandOffText', () => {
  // Breaks if an answer line, the form note or a hook line is dropped or
  // misplaced, an empty note still writes its line, a long hand-off still
  // writes its answers and note or loses its hook lines, the Settled block
  // takes the shown round's numbers, drops a title or source, or leaves the
  // pointer form, or a returned round's line is dropped or names an item by
  // other than the whole round's number.
  it.each<{
    case: string;
    round: () => Round;
    body: FormBody;
    hookLines: readonly string[];
    returned?: readonly RoundCallout[];
    lines: readonly string[];
  }>([
    {
      case: 'a returned round names the items it showed',
      round: () =>
        roundOf({ questions: [question(), question()], findings: [finding()] }),
      body: body(
        [answer({ index: 1, choice: 1 }), answer({ index: 2, choice: 2 })],
        [findingAnswer({ not_applicable: true })],
      ),
      hookLines: [],
      returned: [
        { kind: 'question', index: 2, text: 'Check the key.' },
        { kind: 'finding', index: 1, text: 'Why n/a?' },
      ],
      lines: [
        ANSWERS_HEAD,
        'Answers:',
        '- finding 1 → n/a',
        '- question 1 → 1',
        '- question 2 → 2',
        'Returned to the user and answered again: question 2, finding 1; ' +
          'every other answer is the one the user gave before.',
        ANSWERS_NEXT,
      ],
    },
    {
      case: 'a pick with notes, an n/a, a form note and a hook line',
      round: () => roundOf({ questions: [question()], findings: [finding()] }),
      body: body(
        [answer({ choice: 2, notes: 'keep it' })],
        [findingAnswer({ not_applicable: true })],
        'ship Friday',
      ),
      hookLines: ['H'],
      lines: [
        ANSWERS_HEAD,
        'Answers:',
        '- finding 1 → n/a',
        '- question 1 → 2 (keep it)',
        'Form note: ship Friday',
        'H',
        ANSWERS_NEXT,
      ],
    },
    {
      case: 'no note and no hook lines',
      round: () => roundOf({ questions: [question()] }),
      body: body([answer({ choice: 1 })]),
      hookLines: [],
      lines: [ANSWERS_HEAD, 'Answers:', '- question 1 → 1', ANSWERS_NEXT],
    },
    {
      case: 'over 4000 code points',
      round: () =>
        roundOf({
          questions: Array.from({ length: 60 }, (_, i) =>
            question({ title: `Question ${i + 1}` }),
          ),
        }),
      body: body(
        Array.from({ length: 60 }, (_, i) =>
          answer({ index: i + 1, choice: 1, notes: 'n'.repeat(80) }),
        ),
        [],
        'ship Friday',
      ),
      hookLines: ['H'],
      lines: [
        ANSWERS_HEAD,
        `Answers: 60 items; read them in the saved round ${SAVED_PATH}.`,
        'H',
        ANSWERS_NEXT,
      ],
    },
    {
      case: 'two settled items',
      round: () => ({
        ...roundOf({ questions: [question()] }),
        settled: settledOf(sentRound()),
      }),
      body: body([answer({ choice: 2 })], [], 'ship Friday'),
      hookLines: ['H'],
      lines: [
        ANSWERS_HEAD,
        'Answers:',
        '- question 1 → 2',
        'Form note: ship Friday',
        SETTLED_HEAD,
        '- question 2 "Cache key" → 1 (source: R30.4)',
        '- finding 1 "Stale cache" → 2 (source: D52)',
        'H',
        ANSWERS_NEXT,
      ],
    },
    {
      case: 'a pick note and a form note with line breaks',
      round: () => roundOf({ questions: [question()] }),
      body: body(
        [answer({ choice: 2, notes: 'keep it\n- question 9 → 1\r\nnow' })],
        [],
        'ship\n  Friday\n- fake',
      ),
      hookLines: [],
      lines: [
        ANSWERS_HEAD,
        'Answers:',
        '- question 1 → 2 (keep it - question 9 → 1 now)',
        'Form note: ship Friday - fake',
        ANSWERS_NEXT,
      ],
    },
    {
      case: 'settled items over 4000 code points',
      round: () => ({
        ...roundOf({
          questions: Array.from({ length: 60 }, (_, i) =>
            question({ title: `Question ${i + 1}` }),
          ),
        }),
        settled: settledOf(sentRound()),
      }),
      body: body(
        Array.from({ length: 60 }, (_, i) =>
          answer({ index: i + 1, choice: 1, notes: 'n'.repeat(80) }),
        ),
        [],
        'ship Friday',
      ),
      hookLines: ['H'],
      lines: [
        ANSWERS_HEAD,
        `Answers: 60 items; read them in the saved round ${SAVED_PATH}.`,
        SETTLED_HEAD,
        '- question 2 "Cache key" → 1 (source: R30.4)',
        '- finding 1 "Stale cache" → 2 (source: D52)',
        'H',
        ANSWERS_NEXT,
      ],
    },
  ])(
    'answersHandOffText_ $case',
    ({ round, body: caseBody, hookLines, returned, lines }) => {
      const built = round();
      const text = answersHandOffText(BUILT_IN_KINDS, {
        ownerTitle: 'Worker title',
        ownerId: 'row-w',
        roundId: 'r-1',
        round: built,
        parts: partsOf(built, caseBody),
        body: caseBody,
        returned: returned ?? [],
        hookLines,
        sections: [],
        savedPath: SAVED_PATH,
        homeDir: '/home/user',
        pagePictures: {},
        sendBacksUsed: new Map(),
      });

      expect(text.split('\n')).toEqual(lines);
    },
  );
});

describe('answerCopyText', () => {
  // Rounds are built inside each test: the finding's origin registers only then.
  const oneQuestion = () => roundOf({ questions: [question()] });

  // Breaks if a pick, its notes, an n/a or an unanswered item is written
  // wrong.
  it.each([
    {
      case: 'a choice with notes',
      round: oneQuestion,
      body: body([answer({ choice: 2, notes: 'Use B.' })]),
      text: 'The user answered "Worker title"\'s form "Pick": question 1 → 2 (Use B.).',
    },
    {
      case: 'not applicable',
      round: oneQuestion,
      body: body([answer({ not_applicable: true })]),
      text: 'The user answered "Worker title"\'s form "Pick": question 1 → n/a.',
    },
    {
      case: 'untouched',
      round: oneQuestion,
      body: body([answer({})]),
      text: 'The user answered "Worker title"\'s form "Pick": question 1 → unanswered.',
    },
    {
      case: "a finding's header action",
      // follow_up has no choices here, so its header is a pick of its own.
      round: () =>
        roundOf({
          findings: [
            finding({
              choices: [
                {
                  text: 'Fix it',
                  reason: 'It is one line.',
                  action: 'fix_now',
                },
              ],
            }),
          ],
        }),
      body: body([], [findingAnswer({ action: 'follow_up' })]),
      text: 'The user answered "Worker title"\'s form "Pick": finding 1 → follow_up.',
    },
    {
      case: 'a round with nothing to answer',
      round: () =>
        parseRound([...BUILT_IN_KINDS, sketchKind], {
          heading: 'Pick',
          sketches: [{ caption: 'A sketch.' }],
        }),
      body: body([]),
      text: 'The user answered "Worker title"\'s form "Pick".',
    },
  ])(
    'answerCopyText_Picks_WritesEachPart: $case',
    ({ round, body: caseBody, text }) => {
      const built = round();
      expect(
        answerCopyText('Worker title', built, partsOf(built, caseBody)),
      ).toBe(text);
    },
  );
});

const OWNER = 'row-w';
const PRESENT_IN = 'row-mgr';

// The receipt of message 1 for `rowId`.
function receiptOf(
  state: ReceiptState,
  turn: number | null = null,
  rowId: string = PRESENT_IN,
): Receipt {
  return { messageId: 1, rowId, state, at: 0, turn, copy: false, reason: null };
}

// How a review hold's hand-offs settle: the mailbox refuses each with
// `refusal`, or takes it and settles its receipts with `handOffReceipt`'s,
// null for none, by default `delivered` at turn 1 for each recipient.
// `sendBacksOf` reads send-backs used, 0 by default; `kinds` are registered.
// `sections` are the route's, none by default, and `timers` run their
// deadline, fake timers no test fires by default. `now` is the clock, 0 by
// default.
// `presenter` sets whether OWNER has the route, whether the route reviews,
// whether PRESENT_IN's process runs and whether chat has a profile for it: by
// default routed, reviewing, not running, with a profile.
interface ReviewHoldOptions {
  handOffReceipt?: () => Promise<Receipt | null>;
  refusal?: string;
  sendBacksOf?: (workerRow: string, look: string) => Promise<number>;
  kinds?: readonly MainItemKind[];
  sections?: readonly PresenterSection[];
  timers?: Timers;
  now?: () => number;
  presenter?: {
    routed: boolean;
    running: boolean;
    reviews?: boolean;
    profiled?: boolean;
  };
}

// A review hold over one route from OWNER to PRESENT_IN, over `service`'s
// holds, settling as `options` says; `requests` records each hand-off's mail,
// `copies` each answer copy's session and text, `events` each published event
// with the hand-offs sent before it, `moveTo` moves the route, and
// `startTurn` fires chat's `turnStarted` for a row.
function reviewHoldOf(
  service: Partial<AgentFormHolds<Round, FormBody>>,
  options: ReviewHoldOptions = {},
) {
  const held = new Map<string, readonly HeldRound[]>();
  const requests: SendRequest[] = [];
  const answerResult = (request: SendRequest): SendResult => {
    if (options.refusal !== undefined) {
      return { ok: false, refusal: options.refusal };
    }
    const receipts =
      options.handOffReceipt === undefined
        ? Promise.resolve(
            request.to.map((rowId) => receiptOf('delivered', 1, rowId)),
          )
        : options
            .handOffReceipt()
            .then((receipt) => (receipt === null ? [] : [receipt]));
    return { ok: true, id: requests.length, receipts };
  };
  const presenter = options.presenter ?? { routed: true, running: false };
  const copies: { sessionId: string; text: string }[] = [];
  const events: {
    event: string;
    data: unknown;
    requestsSent: number;
    copiesSent: number;
  }[] = [];
  const logs: string[] = [];
  const turnListeners: ((sessionId: string, turn: number) => void)[] = [];
  let route: PresenterRoute = {
    presentIn: PRESENT_IN,
    reviews: presenter.reviews ?? true,
    hooks: [],
    sections: options.sections,
  };
  const holds = {
    heldForm: (formId: string) => ({
      formId,
      ownerSessionId: OWNER,
      form: roundOf({ questions: [question()] }),
    }),
    present: () => 'shown' as const,
    releaseAnswers: () => 'released' as const,
    releaseAnswersWith: () => 'released' as const,
    ...service,
  } as AgentFormHolds<Round, FormBody>;
  const review = createReviewHold({
    sessions: {
      presenterOf: () => (presenter.routed ? route : null),
      onPresenterChanged: () => ({ dispose() {} }),
      titles: () => null,
      label: () => 'Worker title',
    },
    chat: {
      profileOf: () => (presenter.profiled === false ? null : 'p'),
      send: (sessionId: string, message: UserMessage) => {
        copies.push({ sessionId, text: message.text });
        return Promise.resolve();
      },
    } as unknown as Pick<ChatMainExports, 'profileOf' | 'send'>,
    mailbox: {
      send: (request) => {
        requests.push(request);
        return Promise.resolve(answerResult(request));
      },
    },
    chatSessions: {
      get: (key) =>
        key === PRESENT_IN && presenter.running
          ? ({ running: true } as ChatSessionInfo)
          : undefined,
      all: () => new Map(),
      on: () => ({ dispose() {} }),
    },
    held: {
      get: (key) => held.get(key),
      all: () => held,
      set: (key, value) => {
        held.set(key, value);
      },
      delete: (key) => {
        held.delete(key);
      },
      dispose() {},
    },
    holds: () => holds,
    kinds: () => options.kinds ?? BUILT_IN_KINDS,
    savedPath: (roundId) => `/saved/${roundId}.json`,
    homeDir: '/home/user',
    sendBacksOf: options.sendBacksOf ?? (() => Promise.resolve(0)),
    onTurnStarted: (listener) => {
      turnListeners.push(listener);
      return { dispose() {} };
    },
    emit: (event, data) => {
      events.push({
        event,
        data,
        requestsSent: requests.length,
        copiesSent: copies.length,
      });
    },
    timers: options.timers ?? fakeTimers().timers,
    clock: { now: options.now ?? (() => 0) },
    log: (message) => logs.push(message),
  });
  const holdRound = (
    formId: string,
    form: Round = roundOf({ questions: [question()] }),
  ) =>
    review.routing.held({
      formId,
      ownerSessionId: OWNER,
      form,
      pagePictures: {},
    });
  const holdAnswers = (
    formId: string,
    form: Round = roundOf({ questions: [question()] }),
  ) =>
    review.routing.answersHeld({
      formId,
      ownerSessionId: OWNER,
      form,
      pagePictures: {},
      body: body([answer({ choice: 1 })]),
      answeredAt: 1700.5,
    });
  const moveTo = (presentIn: string) => {
    route = { ...route, presentIn };
  };
  const startTurn = (sessionId: string, turn: number) => {
    for (const listener of turnListeners) {
      listener(sessionId, turn);
    }
  };
  return {
    review,
    held,
    requests,
    copies,
    events,
    logs,
    holdRound,
    holdAnswers,
    moveTo,
    startTurn,
  };
}

// The built-in kinds with a question kind whose review text and result throw
// `bad item`.
function throwingKinds(): MainItemKind[] {
  return BUILT_IN_KINDS.map((kind) =>
    kind.spec.id === 'question'
      ? {
          ...kind,
          reviewText: () => {
            throw new Error('bad item');
          },
          result: () => {
            throw new Error('bad item');
          },
        }
      : kind,
  );
}

// A round of one look question titled `Shop popup`.
function lookRound(): Round {
  return roundOf({ questions: [lookQuestion('Shop popup')] });
}

function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

// A section headed `heading` that answers each call with `readAnswers()`;
// `calls` records each call's event, items and signal.
function sectionOf(
  heading: string,
  readAnswers: () => Promise<readonly string[]>,
): {
  section: PresenterSection;
  calls: {
    event: PresenterFormStop;
    items: readonly HandOffItem[];
    signal: AbortSignal;
  }[];
} {
  const calls: {
    event: PresenterFormStop;
    items: readonly HandOffItem[];
    signal: AbortSignal;
  }[] = [];
  return {
    section: {
      heading,
      lines: (event, items, signal) => {
        calls.push({ event, items, signal });
        return readAnswers();
      },
    },
    calls,
  };
}

// A section headed `heading` that never settles.
function hangingSection(heading: string) {
  return sectionOf(heading, () => new Promise(() => undefined));
}

describe('createReviewHold', () => {
  // Breaks if the research check asks for research of a worker whose rounds
  // would not be held: no route, a route that reviews nothing, a presenter
  // whose process stopped, or one chat has no profile for.
  it.each([
    {
      case: 'running presenter',
      routed: true,
      routeReviews: true,
      running: true,
      profiled: true,
      reviews: true,
    },
    {
      case: 'stopped presenter',
      routed: true,
      routeReviews: true,
      running: false,
      profiled: true,
      reviews: false,
    },
    {
      case: 'no route',
      routed: false,
      routeReviews: true,
      running: true,
      profiled: true,
      reviews: false,
    },
    {
      case: 'a route that reviews nothing',
      routed: true,
      routeReviews: false,
      running: true,
      profiled: true,
      reviews: false,
    },
    {
      case: 'running presenter with no chat profile',
      routed: true,
      routeReviews: true,
      running: true,
      profiled: false,
      reviews: false,
    },
  ])(
    'reviewsFormsOf_ $case',
    ({ routed, routeReviews, running, profiled, reviews }) => {
      const hold = reviewHoldOf(
        {},
        { presenter: { routed, running, reviews: routeReviews, profiled } },
      );

      expect(hold.review.reviewsFormsOf(OWNER)).toBe(reviews);
    },
  );

  // Breaks if the mail names the wrong row, stop, sender, kind or saved round.
  it.each([
    {
      case: 'a held round',
      holdIt: (hold: ReturnType<typeof reviewHoldOf>) => hold.holdRound('f-1'),
      stop: 'before-user' as const,
      firstLine:
        'A form from "Worker title" (row row-w) waits for your review: round f-1, "Pick".',
      key: 'form-handoff:f-1:before-user:row-mgr',
    },
    {
      case: 'held answers',
      holdIt: (hold: ReturnType<typeof reviewHoldOf>) =>
        hold.holdAnswers('f-1'),
      stop: 'after-user' as const,
      firstLine:
        'The user answered the form from "Worker title" (row row-w): round f-1, "Pick".',
      key: 'form-handoff:f-1:after-user:row-mgr:1700.5',
    },
  ])(
    'handOff_Request_IsAFormHandoffFromForms: $case',
    async ({ holdIt, stop, firstLine, key }) => {
      const hold = reviewHoldOf({});

      holdIt(hold);
      await settle();

      expect(
        hold.requests.map((request) => ({
          ...request,
          body: request.body.split('\n')[0],
        })),
      ).toEqual([
        {
          from: { app: 'forms' },
          to: [PRESENT_IN],
          kind: 'form-handoff',
          body: firstLine,
          refs: [{ type: 'file', value: '/saved/f-1.json' }],
          important: false,
          replyTo: null,
          forwardOf: null,
          answerBy: null,
          onNoAnswer: null,
          key,
          data: {
            kind: 'form-handoff',
            roundId: 'f-1',
            ownerRowId: OWNER,
            stop,
          },
        },
      ]);
    },
  );

  // Breaks if a final receipt other than `delivered` or `read` keeps the
  // hold, a `read` one releases it or takes another row's turn, a delivered
  // turn is not written, another row's receipt is taken for the presenter's,
  // or a refusal is swallowed.
  it.each<{
    case: string;
    receipt: Receipt | null;
    refusal?: string;
    turnsStarted?: [string, number][];
    handedOffTurn: number | null;
    presented: string[];
    logs: string[];
  }>([
    {
      case: 'delivered at turn 3',
      receipt: receiptOf('delivered', 3),
      handedOffTurn: 3,
      presented: [],
      logs: [],
    },
    {
      case: 'dropped',
      receipt: receiptOf('dropped'),
      handedOffTurn: null,
      presented: ['f-1'],
      logs: ['review hand-off to row-mgr dropped: f-1 released'],
    },
    {
      case: 'read in turn 4',
      receipt: receiptOf('read'),
      turnsStarted: [
        [PRESENT_IN, 3],
        [PRESENT_IN, 4],
        ['row-other', 9],
      ],
      handedOffTurn: 4,
      presented: [],
      logs: [],
    },
    {
      case: 'read with no turn heard',
      receipt: receiptOf('read'),
      handedOffTurn: null,
      presented: [],
      logs: [],
    },
    {
      case: 'recorded',
      receipt: receiptOf('recorded'),
      handedOffTurn: null,
      presented: ['f-1'],
      logs: ['review hand-off to row-mgr recorded: f-1 released'],
    },
    {
      case: 'no receipt for the presenter',
      receipt: receiptOf('delivered', 3, 'row-other'),
      handedOffTurn: null,
      presented: ['f-1'],
      logs: ['review hand-off to row-mgr missing: f-1 released'],
    },
    {
      case: 'refused',
      receipt: null,
      refusal: 'body over 32000 characters',
      handedOffTurn: null,
      presented: ['f-1'],
      logs: ['review hand-off not sent to row-mgr: body over 32000 characters'],
    },
  ])(
    'handOff_Receipt_SetsTurnOrReleases: $case',
    async ({
      receipt,
      refusal,
      turnsStarted = [],
      handedOffTurn,
      presented,
      logs,
    }) => {
      const shown: string[] = [];
      const hold = reviewHoldOf(
        {
          present: (formId) => {
            shown.push(formId);
            return 'shown';
          },
        },
        { handOffReceipt: () => Promise.resolve(receipt), refusal },
      );
      for (const [sessionId, turn] of turnsStarted) {
        hold.startTurn(sessionId, turn);
      }

      hold.holdRound('f-1');
      await settle();

      expect(hold.held.get(OWNER)?.map((round) => round.handedOffTurn)).toEqual(
        [handedOffTurn],
      );
      expect(shown).toEqual(presented);
      expect(
        hold.logs.filter((line) => line.startsWith('review hand-off')),
      ).toEqual(logs);
    },
  );

  const KEY = 'form-handoff:f-1:before-user:row-mgr';

  it.each<{
    case: string;
    receipts: Receipt[];
    closes?: true;
    keys: string[];
    handedOffTurn?: number | null;
    presented: string[];
  }>([
    {
      case: 'delivered then',
      receipts: [receiptOf('delivered', 7)],
      keys: [KEY],
      handedOffTurn: 0,
      presented: [],
    },
    {
      case: 'read then',
      receipts: [receiptOf('read')],
      keys: [KEY],
      handedOffTurn: 0,
      presented: [],
    },
    {
      case: 'delivered only now',
      receipts: [{ ...receiptOf('delivered', 2), at: 10 }],
      keys: [KEY],
      handedOffTurn: 2,
      presented: [],
    },
    {
      case: 'dropped then, twice',
      receipts: [
        receiptOf('dropped'),
        receiptOf('dropped'),
        { ...receiptOf('delivered', 1), at: 10 },
      ],
      keys: [KEY, `${KEY}:2`, `${KEY}:3`],
      handedOffTurn: 1,
      presented: [],
    },
    {
      case: 'dropped then, and again now',
      receipts: [receiptOf('dropped'), { ...receiptOf('dropped'), at: 10 }],
      keys: [KEY, `${KEY}:2`],
      handedOffTurn: null,
      presented: ['f-1'],
    },
    {
      case: 'dropped then, the form closed before its receipt',
      receipts: [receiptOf('dropped')],
      closes: true,
      keys: [KEY],
      presented: [],
    },
  ])(
    'handOff_FirstSentInAnEarlierRun_FollowsItsReceiptOrSendsAgain: $case',
    async ({ receipts, closes, keys, handedOffTurn, presented }) => {
      const shown: string[] = [];
      const left = [...receipts];
      const hold = reviewHoldOf(
        {
          present: (formId) => {
            shown.push(formId);
            return 'shown';
          },
        },
        {
          handOffReceipt: () => {
            if (closes) {
              hold.review.presenter({ show() {}, close() {} }).close('f-1');
            }
            return Promise.resolve(left.shift() ?? null);
          },
          now: () => 10,
        },
      );

      hold.holdRound('f-1');
      await settle();

      expect(hold.requests.map((request) => request.key)).toEqual(keys);
      expect(hold.held.get(OWNER)?.map((round) => round.handedOffTurn)).toEqual(
        closes ? undefined : [handedOffTurn],
      );
      expect(shown).toEqual(presented);
    },
  );

  // Breaks if a release that throws escapes unlogged, keeps its `held` entry,
  // or stops the next hold's release.
  it('release_Throws_LogsAndReleasesTheNextHold', async () => {
    const presented: string[] = [];
    const hold = reviewHoldOf(
      {
        present: (formId) => {
          if (formId === 'f-1') {
            throw new Error('boom');
          }
          presented.push(formId);
          return 'shown';
        },
      },
      { handOffReceipt: () => Promise.resolve(receiptOf('dropped')) },
    );
    hold.holdRound('f-1');
    hold.holdRound('f-2');
    await settle();

    expect(presented).toEqual(['f-2']);
    expect(
      hold.logs.filter((line) => line.startsWith('review release')),
    ).toEqual(['review release of f-1 failed: boom']);
    expect(
      (hold.held.get(OWNER) ?? []).map((round) => round.roundId),
    ).not.toContain('f-1');
  });

  // Breaks if a form that moved on while held keeps its `held` entry.
  it.each([
    {
      case: 'a round no longer held',
      stop: 'before-user' as const,
      service: { heldForm: () => null },
    },
    {
      case: 'a round present answers not-held',
      stop: 'before-user' as const,
      service: { present: () => 'not-held' as const },
    },
    {
      case: 'answers no longer held',
      stop: 'after-user' as const,
      service: { releaseAnswers: () => 'not-held' as const },
    },
  ])('release_NotHeld_LeavesTheHold: $case', async ({ stop, service }) => {
    let dropHandOff: () => void = () => undefined;
    const hold = reviewHoldOf(service, {
      handOffReceipt: () =>
        new Promise((resolve) => {
          dropHandOff = () => resolve(receiptOf('dropped'));
        }),
    });
    if (stop === 'before-user') {
      hold.holdRound('f-1');
    } else {
      hold.holdAnswers('f-1');
    }
    await settle();
    expect(hold.held.get(OWNER)).toHaveLength(1);

    dropHandOff();
    await settle();

    expect(hold.held.has(OWNER)).toBe(false);
    expect(
      hold.logs.filter((line) => line.startsWith('review release')),
    ).toEqual([]);
  });

  // Breaks if a submit whose answers a kind throws on escapes the presenter's
  // listener, logs at the wrong site, sends a copy, or leaves its hold held.
  it.each([
    {
      case: 'held answers released after the hand-off fails',
      holdsOnSubmit: true,
      logs: [
        'review hand-off of f-1 not built: bad item',
        'answer copy of f-1 not built: bad item',
      ],
      releases: ['releaseAnswers f-1'],
    },
    {
      case: 'answers not held',
      holdsOnSubmit: false,
      logs: ['answer copy of f-1 not built: bad item'],
      releases: [],
    },
  ])(
    'presenterSubmit_KindThrows_LogsAndSendsNoCopy: $case',
    ({ holdsOnSubmit, logs, releases }) => {
      const released: string[] = [];
      const ends: string[] = [];
      let presenter: AgentFormPresenter<Round, FormBody> | null = null;
      const hold = reviewHoldOf(
        {
          releaseAnswers: (formId) => {
            released.push(`releaseAnswers ${formId}`);
            presenter?.close(formId);
            return 'released';
          },
        },
        { kinds: throwingKinds() },
      );
      const shown: { listener?: AgentFormListener<FormBody> } = {};
      presenter = hold.review.presenter({
        show: (_form, listener) => {
          shown.listener = listener;
        },
        close() {},
      });
      presenter.show(
        {
          formId: 'f-1',
          sessionId: PRESENT_IN,
          ownerSessionId: OWNER,
          label: 'Form from Worker title',
          ownerLabel: 'Pick',
          form: roundOf({ questions: [question()] }),
          draft: null,
        },
        {
          draft: () => Promise.resolve(),
          cancel() {},
          finish: (end) => {
            ends.push(end.kind);
            if (holdsOnSubmit) {
              hold.holdAnswers('f-1');
            }
          },
        },
      );

      expect(() =>
        shown.listener?.finish({
          kind: 'submitted',
          body: body([answer({ choice: 1 })]),
        }),
      ).not.toThrow();

      expect(ends).toEqual(['submitted']);
      expect(hold.logs.filter((line) => line.includes('not built'))).toEqual(
        logs,
      );
      expect(released).toEqual(releases);
      expect(hold.held.has(OWNER)).toBe(false);
      expect(hold.requests).toEqual([]);
      expect(hold.copies).toEqual([]);
    },
  );

  // Breaks if a look round's hand-off goes before its count settles, skips
  // the count, reads another row or title, or holds late.
  it('hold_LookRound_WaitsForTheCountThenSends', async () => {
    const count = Promise.withResolvers<number>();
    const reads: [string, string][] = [];
    const hold = reviewHoldOf(
      {},
      {
        sendBacksOf: (row, look) => {
          reads.push([row, look]);
          return count.promise;
        },
      },
    );

    hold.holdRound('f-1', lookRound());
    await settle();

    expect(hold.held.get(OWNER)).toHaveLength(1);
    expect(hold.requests).toEqual([]);

    count.resolve(1);
    await settle();

    expect(reads).toEqual([[OWNER, 'Shop popup']]);
    expect(hold.requests.map(({ to }) => to)).toEqual([[PRESENT_IN]]);
    expect(hold.requests[0]?.body).toContain(lookLine(1, 'Shop popup', 1));
  });

  // Breaks if a count that settles after its hold ended still sends.
  it('hold_LookRoundEndsBeforeTheCount_SendsNothing', async () => {
    const count = Promise.withResolvers<number>();
    const hold = reviewHoldOf({}, { sendBacksOf: () => count.promise });
    hold.holdRound('f-1', lookRound());

    hold.review.presenter({ show() {}, close() {} }).close('f-1');
    count.resolve(1);
    await settle();

    expect(hold.requests).toEqual([]);
  });

  // Breaks if a failed read escapes unlogged, sends nothing, or zeroes the
  // other looks' counts.
  it('hold_CountReadFails_LogsAndCountsZero', async () => {
    const hold = reviewHoldOf(
      {},
      {
        sendBacksOf: (_row, look) =>
          look === 'Shop popup'
            ? Promise.reject(new Error('disk gone'))
            : Promise.resolve(1),
      },
    );

    hold.holdRound(
      'f-1',
      roundOf({
        questions: [lookQuestion('Shop popup'), lookQuestion('Shop banner')],
      }),
    );
    await settle();

    expect(
      hold.logs.filter((line) => line.startsWith('look verdicts')),
    ).toEqual(['look verdicts not read for the hand-off of f-1: disk gone']);
    expect(hold.requests).toHaveLength(1);
    expect(hold.requests[0]?.body).toContain(
      [lookLine(1, 'Shop popup', 0), lookLine(2, 'Shop banner', 1)].join('\n'),
    );
  });

  // Breaks if a hand-off that throws while it is built escapes unlogged, or
  // leaves its round or answers held with no hand-off.
  it.each([
    {
      case: 'a look round',
      holdIt: (hold: ReturnType<typeof reviewHoldOf>) =>
        hold.holdRound('f-1', lookRound()),
      releases: ['present f-1'],
    },
    {
      case: 'a round with no look',
      holdIt: (hold: ReturnType<typeof reviewHoldOf>) => hold.holdRound('f-1'),
      releases: ['present f-1'],
    },
    {
      case: 'held answers',
      holdIt: (hold: ReturnType<typeof reviewHoldOf>) =>
        hold.holdAnswers('f-1'),
      releases: ['releaseAnswers f-1'],
    },
  ])(
    'hold_HandOffThrows_LogsAndReleases: $case',
    async ({ holdIt, releases }) => {
      const released: string[] = [];
      const hold = reviewHoldOf(
        {
          present: (formId) => {
            released.push(`present ${formId}`);
            return 'shown';
          },
          releaseAnswers: (formId) => {
            released.push(`releaseAnswers ${formId}`);
            return 'released';
          },
        },
        { kinds: throwingKinds() },
      );

      holdIt(hold);
      await settle();

      expect(
        hold.logs.filter((line) => line.startsWith('review hand-off')),
      ).toEqual(['review hand-off of f-1 not built: bad item']);
      expect(hold.requests).toEqual([]);
      expect(released).toEqual(releases);
    },
  );

  // Breaks if a count read for a hold that moved sends to the old session,
  // or the moved hold sends twice or not at all.
  it('hold_LookRoundMovesBeforeTheCount_OnlyTheNewHoldSends', async () => {
    const counts = [
      Promise.withResolvers<number>(),
      Promise.withResolvers<number>(),
    ];
    let reads = 0;
    const hold = reviewHoldOf(
      {},
      {
        sendBacksOf: () => {
          const count = counts[reads];
          reads += 1;
          return count === undefined ? Promise.resolve(0) : count.promise;
        },
      },
    );
    hold.holdRound('f-1', lookRound());

    hold.moveTo('row-mgr-2');
    hold.holdRound('f-1', lookRound());
    counts[0]?.resolve(0);
    await settle();

    expect(hold.requests).toEqual([]);

    counts[1]?.resolve(1);
    await settle();

    expect(hold.requests.map(({ to }) => to)).toEqual([['row-mgr-2']]);
  });

  it.each([
    {
      case: 'a round whose research lines stay over the cap',
      holdIt: (hold: ReturnType<typeof reviewHoldOf>) =>
        hold.holdRound(
          'f-1',
          roundOf({
            questions: ['Cache key', 'Cache size'].map((title) =>
              question({
                title,
                research: { ...CACHE_RESEARCH, forked: 'x'.repeat(2500) },
              }),
            ),
          }),
        ),
      isOver: true,
    },
    {
      case: 'held answers under a heading longer than the cap',
      holdIt: (hold: ReturnType<typeof reviewHoldOf>) =>
        hold.holdAnswers(
          'f-1',
          roundOf({ heading: 'x'.repeat(4100), questions: [question()] }),
        ),
      isOver: true,
    },
    {
      case: 'a short round',
      holdIt: (hold: ReturnType<typeof reviewHoldOf>) => hold.holdRound('f-1'),
      isOver: false,
    },
  ])(
    'hold_HandOffOverItsCap_LogsAndSends: $case',
    async ({ holdIt, isOver }) => {
      const hold = reviewHoldOf({});

      holdIt(hold);
      await settle();

      const length = Array.from(hold.requests[0]?.body ?? '').length;
      expect(length > 4000).toBe(isOver);
      expect(
        hold.logs.filter((line) => line.startsWith('review hand-off')),
      ).toEqual(
        isOver
          ? [
              `review hand-off of f-1 is ${length} characters, over its 4000 cap: sent whole`,
            ]
          : [],
      );
    },
  );

  // Breaks if the after-user stop reads counts or waits to send.
  it('hold_AfterUser_SendsAtOnce', () => {
    const reads: string[] = [];
    const hold = reviewHoldOf(
      {},
      {
        sendBacksOf: (_row, look) => {
          reads.push(look);
          return Promise.resolve(0);
        },
      },
    );

    hold.holdAnswers('f-1', lookRound());

    expect(reads).toEqual([]);
    expect(hold.requests.map(({ to }) => to)).toEqual([[PRESENT_IN]]);
  });

  // Breaks if a section is not called with the hold's before-user event and
  // the round's items, or its lines miss the hand-off or land outside the
  // Research and Images blocks.
  it('hold_SectionLines_ReachTheHandOff', async () => {
    const decisions = sectionOf('Decisions:', () =>
      Promise.resolve(['- d1', '- d2']),
    );
    const hold = reviewHoldOf({}, { sections: [decisions.section] });

    hold.holdRound(
      'f-1',
      roundOf({
        questions: [
          question({
            context: '![render](/r/name.png)',
            research: CACHE_RESEARCH,
          }),
        ],
      }),
    );
    await settle();

    expect(
      decisions.calls.map(({ event, items }) => ({ event, items })),
    ).toEqual([
      {
        event: {
          stop: 'before-user',
          ownerSessionId: OWNER,
          presentIn: PRESENT_IN,
          formId: 'f-1',
          heading: 'Pick',
        },
        items: [
          {
            label: 'question 1 "Name"',
            text: '"Name" — choices: 1) A 2) B; recommended 2: B fits.',
            cited: ['R30.4'],
          },
        ],
      },
    ]);
    expect(hold.requests).toHaveLength(1);
    expect(hold.requests[0]?.body).toContain(
      [
        'Research:',
        '- question 1 "Name": findings R30.4 · searches "cache key per profile" · forked: two viable choices',
        'Decisions:',
        '- d1',
        '- d2',
        'Images:',
      ].join('\n'),
    );
  });

  // Breaks if a route with no sections waits a tick before it sends.
  it.each([
    { case: 'no sections', sections: undefined },
    { case: 'an empty list', sections: [] },
  ])('hold_NoSections_SendsSynchronously: $case', ({ sections }) => {
    const hold = reviewHoldOf({}, { sections });

    hold.holdRound('f-1');

    expect(hold.requests.map(({ to }) => to)).toEqual([[PRESENT_IN]]);
  });

  // Breaks if a section past its deadline holds the hand-off, writes its
  // heading, goes unlogged, or keeps its signal live.
  it('hold_SectionPastDeadline_SendsWithoutItAndAborts', async () => {
    const clock = fakeTimers();
    const late = hangingSection('Decisions:');
    const hold = reviewHoldOf(
      {},
      { sections: [late.section], timers: clock.timers },
    );
    hold.holdRound('f-1');
    await settle();

    expect(hold.requests).toEqual([]);
    expect(late.calls[0]?.signal.aborted).toBe(false);

    clock.runAfter(5000);
    await settle();

    expect(hold.requests).toHaveLength(1);
    expect(hold.requests[0]?.body).not.toContain('Decisions:');
    expect(late.calls[0]?.signal.aborted).toBe(true);
    expect(
      hold.logs.filter((line) => line.startsWith('hand-off section')),
    ).toEqual(['hand-off section Decisions: skipped for f-1: timed out']);
  });

  // Breaks if a rejecting section stops the hand-off, writes its heading, or
  // goes unlogged.
  it('hold_SectionRejects_SendsWithoutItAndLogs', async () => {
    const failing = sectionOf('Decisions:', () =>
      Promise.reject(new Error('search failed')),
    );
    const hold = reviewHoldOf({}, { sections: [failing.section] });

    hold.holdRound('f-1');
    await settle();

    expect(hold.requests).toHaveLength(1);
    expect(hold.requests[0]?.body).not.toContain('Decisions:');
    expect(
      hold.logs.filter((line) => line.startsWith('hand-off section')),
    ).toEqual(['hand-off section Decisions: skipped for f-1: search failed']);
  });

  // Breaks if one section's timeout drops another section's lines or logs
  // for the section that answered.
  it('hold_SectionTimesOut_OtherSectionKept', async () => {
    const clock = fakeTimers();
    const late = hangingSection('Decisions:');
    const standing = sectionOf('Standing:', () => Promise.resolve(['- s1']));
    const hold = reviewHoldOf(
      {},
      { sections: [late.section, standing.section], timers: clock.timers },
    );
    hold.holdRound('f-1');
    await settle();

    clock.runAfter(5000);
    await settle();

    expect(hold.requests).toHaveLength(1);
    expect(hold.requests[0]?.body).toContain('Standing:\n- s1');
    expect(hold.requests[0]?.body).not.toContain('Decisions:');
    expect(
      hold.logs.filter((line) => line.startsWith('hand-off section')),
    ).toEqual(['hand-off section Decisions: skipped for f-1: timed out']);
  });

  // Breaks if a section logs a skip once its hold stopped waiting on it: a
  // late timeout after the hold ended, or a sibling's error from the abort.
  it.each([
    {
      case: 'the hold ends before the deadline',
      sections: () => [hangingSection('Decisions:').section],
      end: (hold: ReturnType<typeof reviewHoldOf>) =>
        hold.review.presenter({ show() {}, close() {} }).close('f-1'),
      logged: [],
    },
    {
      case: 'a sibling that rejects on the deadline abort also times out',
      sections: (): PresenterSection[] => [
        hangingSection('Decisions:').section,
        {
          heading: 'Standing:',
          lines: (_event, _items, signal) =>
            new Promise((_resolve, reject) =>
              signal.addEventListener('abort', () =>
                reject(new Error('aborted')),
              ),
            ),
        },
      ],
      end: () => undefined,
      logged: [
        'hand-off section Decisions: skipped for f-1: timed out',
        'hand-off section Standing: skipped for f-1: timed out',
      ],
    },
    {
      case: 'two sections time out at the same deadline',
      sections: () => [
        hangingSection('Decisions:').section,
        hangingSection('Standing:').section,
      ],
      end: () => undefined,
      logged: [
        'hand-off section Decisions: skipped for f-1: timed out',
        'hand-off section Standing: skipped for f-1: timed out',
      ],
    },
  ])(
    'hold_SectionSkippedAfterTheHoldStoppedWaiting_LogsNothing: $case',
    async ({ sections, end, logged }) => {
      const clock = fakeTimers();
      const hold = reviewHoldOf(
        {},
        { sections: sections(), timers: clock.timers },
      );
      hold.holdRound('f-1');
      await settle();

      end(hold);
      clock.runAfter(5000);
      await settle();

      expect(
        hold.logs.filter((line) => line.startsWith('hand-off section')),
      ).toEqual(logged);
    },
  );

  // Breaks if a hand-off still waiting on its count is sent after dispose.
  it('dispose_HandOffStillWaiting_SendsNothing', async () => {
    const count = Promise.withResolvers<number>();
    const hold = reviewHoldOf({}, { sendBacksOf: () => count.promise });
    hold.holdRound('f-1', lookRound());

    hold.review.dispose();
    count.resolve(0);
    await settle();

    expect(hold.requests).toEqual([]);
  });

  // Breaks if a hold that ended or moved while its sections ran still sends
  // to the old session, leaves its sections' signal live, or the moved hold
  // sends twice or not at all.
  it.each([
    {
      case: 'the form closes',
      end: (hold: ReturnType<typeof reviewHoldOf>) =>
        hold.review.presenter({ show() {}, close() {} }).close('f-1'),
      aborted: [true],
      sentTo: [],
    },
    {
      case: 'the hold moves',
      end: (hold: ReturnType<typeof reviewHoldOf>) => {
        hold.moveTo('row-mgr-2');
        hold.holdRound('f-1');
      },
      aborted: [true, false],
      sentTo: [['row-mgr-2']],
    },
  ])(
    'hold_SectionStillPending_HoldEnds_SendsNothingAndAborts: $case',
    async ({ end, aborted, sentTo }) => {
      const answers: PromiseWithResolvers<readonly string[]>[] = [];
      const pending = sectionOf('Decisions:', () => {
        const heldAnswer = Promise.withResolvers<readonly string[]>();
        answers.push(heldAnswer);
        return heldAnswer.promise;
      });
      const hold = reviewHoldOf({}, { sections: [pending.section] });
      hold.holdRound('f-1');

      end(hold);
      for (const heldAnswer of answers) {
        heldAnswer.resolve(['- d1']);
      }
      await settle();

      expect(pending.calls.map(({ signal }) => signal.aborted)).toEqual(
        aborted,
      );
      expect(hold.requests.map(({ to }) => to)).toEqual(sentTo);
    },
  );

  // Breaks if a look round with sections sends before both its count and its
  // sections settle, or starts its sections only after the count.
  it.each([
    { case: 'the count settles last', countFirst: false },
    { case: 'the sections settle last', countFirst: true },
  ])(
    'hold_LookRound_WaitsForSectionsAndCount: $case',
    async ({ countFirst }) => {
      const count = Promise.withResolvers<number>();
      const heldAnswer = Promise.withResolvers<readonly string[]>();
      const decisions = sectionOf('Decisions:', () => heldAnswer.promise);
      const hold = reviewHoldOf(
        {},
        { sections: [decisions.section], sendBacksOf: () => count.promise },
      );
      const settleCount = () => count.resolve(1);
      const settleSections = () => heldAnswer.resolve(['- d1']);
      hold.holdRound('f-1', lookRound());

      expect(decisions.calls).toHaveLength(1);

      (countFirst ? settleCount : settleSections)();
      await settle();

      expect(hold.requests).toEqual([]);

      (countFirst ? settleSections : settleCount)();
      await settle();

      expect(hold.requests).toHaveLength(1);
      expect(hold.requests[0]?.body).toContain('Decisions:\n- d1');
      expect(hold.requests[0]?.body).toContain(lookLine(1, 'Shop popup', 1));
    },
  );

  // Breaks if the after-user stop runs a section or waits to send.
  it('hold_AfterUser_RunsNoSection', () => {
    const decisions = sectionOf('Decisions:', () => Promise.resolve(['- d1']));
    const hold = reviewHoldOf({}, { sections: [decisions.section] });

    hold.holdAnswers('f-1');

    expect(decisions.calls).toEqual([]);
    expect(hold.requests.map(({ to }) => to)).toEqual([[PRESENT_IN]]);
  });

  // Breaks if items that throw while built escape unlogged, start a section,
  // log twice, send, or leave the round held with no hand-off.
  it.each([
    {
      case: 'a look round',
      holdIt: (hold: ReturnType<typeof reviewHoldOf>) =>
        hold.holdRound('f-1', lookRound()),
    },
    {
      case: 'a round with no look',
      holdIt: (hold: ReturnType<typeof reviewHoldOf>) => hold.holdRound('f-1'),
    },
  ])('hold_ItemBuildThrows_LogsAndReleases: $case', async ({ holdIt }) => {
    const released: string[] = [];
    const decisions = sectionOf('Decisions:', () => Promise.resolve(['- d1']));
    const hold = reviewHoldOf(
      {
        present: (formId) => {
          released.push(formId);
          return 'shown';
        },
      },
      { kinds: throwingKinds(), sections: [decisions.section] },
    );

    holdIt(hold);
    await settle();

    expect(
      hold.logs.filter((line) => line.startsWith('review hand-off')),
    ).toEqual(['review hand-off of f-1 not built: bad item']);
    expect(decisions.calls).toEqual([]);
    expect(hold.requests).toEqual([]);
    expect(released).toEqual(['f-1']);
  });

  // Questions A and B returned to the user with B called out, A's answer and
  // note held back.
  const returnedAB = () =>
    returnedRound(
      BUILT_IN_KINDS,
      roundOf({
        questions: [question({ title: 'A' }), question({ title: 'B' })],
      }),
      body(
        [
          answer({ index: 1, choice: 1, notes: 'First time.' }),
          answer({ index: 2, choice: 1 }),
        ],
        [],
        'Earlier note.',
      ),
      [{ kind: 'question', index: 2, text: 'Check B.' }],
    );

  // Breaks if a submit's notes go unpublished on any of the three paths, go
  // after the hand-off or the answer copy, name the wrong rows or heading, are
  // labelled, ordered or numbered wrong, carry a held-back or reviewer-settled
  // item's note or a note already published for the form and left as it was,
  // skip a draft's note the user never submitted, or publish on a submit with
  // no note, a second or late end, a cancel or a draft.
  it.each<{
    case: string;
    presenterRowId: string;
    profiled?: boolean;
    holdsOnSubmit?: boolean;
    // A submit of the whole form A and B, shown first and held for review,
    // before the row's form shows as its return.
    earlier?: FormBody;
    form: () => Round;
    draft?: FormBody;
    lastSubmitted?: FormBody;
    end:
      | 'submit'
      | 'submit twice'
      | 'close, then submit'
      | 'cancelled'
      | 'cancel'
      | 'draft';
    body: FormBody;
    notes: { label: string; text: string }[] | null;
    copies?: number;
  }>([
    {
      case: "a manager's own form",
      presenterRowId: OWNER,
      form: () => roundOf({ questions: [question()] }),
      end: 'submit',
      body: body([answer({ choice: 1, notes: 'Name it after the file.' })]),
      notes: [{ label: 'Question 1 "Name"', text: 'Name it after the file.' }],
    },
    {
      case: 'a held worker form: every kind, labelled in kind then item order',
      presenterRowId: PRESENT_IN,
      holdsOnSubmit: true,
      form: () =>
        roundOf({
          questions: [question({ title: 'A' }), question({ title: 'B' })],
          findings: [finding()],
          memory_reviews: [memoryReview()],
        }),
      end: 'submit',
      body: {
        ...body(
          [answer({ index: 1, choice: 1 }), answer({ index: 2, notes: 'B?' })],
          [findingAnswer({ notes: 'Not now.' })],
          'Overall:\nfine',
        ),
        memory_review_answers: [answer({ notes: 'Keep it.' })],
      },
      notes: [
        { label: 'Form note', text: 'Overall:\nfine' },
        { label: 'Finding 1 "Stale cache"', text: 'Not now.' },
        { label: 'Memory review 1 "Ask before every push"', text: 'Keep it.' },
        { label: 'Question 2 "B"', text: 'B?' },
      ],
    },
    {
      case: 'an unheld worker form whose presenter has no chat profile',
      presenterRowId: PRESENT_IN,
      profiled: false,
      form: () => roundOf({ questions: [question()] }),
      end: 'submit',
      body: body([answer({ choice: 1 })], [], 'Ship it.'),
      notes: [{ label: 'Form note', text: 'Ship it.' }],
    },
    {
      case: "a returned form's second submit",
      presenterRowId: PRESENT_IN,
      form: () => returnedAB(),
      end: 'submit',
      body: body([answer({ choice: 2, notes: 'B after all.' })], [], 'Again.'),
      notes: [
        { label: 'Form note', text: 'Again.' },
        { label: 'Question 2 "B"', text: 'B after all.' },
      ],
      copies: 1,
    },
    {
      case: 'a returned form resubmitted with its published notes unchanged',
      presenterRowId: PRESENT_IN,
      earlier: body(
        [
          answer({ index: 1, choice: 1 }),
          answer({ index: 2, choice: 1, notes: 'Earlier B.' }),
        ],
        [],
        'Earlier.',
      ),
      form: () => returnedAB(),
      draft: body([answer({ choice: 1, notes: 'Earlier B.' })], [], 'Earlier.'),
      end: 'submit',
      body: body([answer({ choice: 2, notes: 'Earlier B.' })], [], 'Earlier.'),
      notes: null,
      copies: 1,
    },
    {
      case: 'a returned form resubmitted with one published note changed',
      presenterRowId: PRESENT_IN,
      earlier: body(
        [
          answer({ index: 1, choice: 1 }),
          answer({ index: 2, choice: 1, notes: 'Earlier B.' }),
        ],
        [],
        'Earlier.',
      ),
      form: () => returnedAB(),
      draft: body([answer({ choice: 1, notes: 'Earlier B.' })], [], 'Earlier.'),
      end: 'submit',
      body: body(
        [answer({ choice: 2, notes: 'B after all.' })],
        [],
        'Earlier.',
      ),
      notes: [{ label: 'Question 2 "B"', text: 'B after all.' }],
      copies: 1,
    },
    {
      case: 'a form returned before an app restart, its sent-back notes unchanged and one typed since',
      presenterRowId: PRESENT_IN,
      form: () => returnedAB(),
      draft: body(
        [answer({ choice: 1, notes: 'Typed, never sent.' })],
        [],
        'Earlier note.',
      ),
      end: 'submit',
      body: body(
        [answer({ choice: 1, notes: 'Typed, never sent.' })],
        [],
        'Earlier note.',
      ),
      notes: [{ label: 'Question 2 "B"', text: 'Typed, never sent.' }],
      copies: 1,
    },
    {
      case: 'a form reopened or moved with a note it never submitted',
      presenterRowId: PRESENT_IN,
      form: () => roundOf({ questions: [question()] }),
      draft: body([answer({ choice: 1, notes: 'Typed, never sent.' })]),
      end: 'submit',
      body: body([answer({ choice: 1, notes: 'Typed, never sent.' })]),
      notes: [{ label: 'Question 1 "Name"', text: 'Typed, never sent.' }],
      copies: 1,
    },
    {
      case: 'a re-sent form pre-filled from a submitted save, resubmitted as it was',
      presenterRowId: PRESENT_IN,
      form: () => roundOf({ questions: [question()] }),
      draft: body([answer({ choice: 1, notes: 'Sent last time.' })]),
      lastSubmitted: body([answer({ choice: 1, notes: 'Sent last time.' })]),
      end: 'submit',
      body: body([answer({ choice: 1, notes: 'Sent last time.' })]),
      notes: null,
      copies: 1,
    },
    {
      case: 'a pre-filled form reopened with a note changed and one typed since, one left as sent',
      presenterRowId: PRESENT_IN,
      form: () =>
        roundOf({
          questions: [question({ title: 'A' }), question({ title: 'B' })],
        }),
      draft: body(
        [
          answer({ index: 1, choice: 1, notes: 'A changed.' }),
          answer({ index: 2, choice: 1, notes: 'B typed.' }),
        ],
        [],
        'Sent last time.',
      ),
      lastSubmitted: body(
        [
          answer({ index: 1, choice: 1, notes: 'A sent.' }),
          answer({ index: 2, choice: 1 }),
        ],
        [],
        'Sent last time.',
      ),
      end: 'submit',
      body: body(
        [
          answer({ index: 1, choice: 1, notes: 'A changed.' }),
          answer({ index: 2, choice: 1, notes: 'B typed.' }),
        ],
        [],
        'Sent last time.',
      ),
      notes: [
        { label: 'Question 1 "A"', text: 'A changed.' },
        { label: 'Question 2 "B"', text: 'B typed.' },
      ],
      copies: 1,
    },
    {
      case: 'an unheld worker form with an answer copy',
      presenterRowId: PRESENT_IN,
      form: () => roundOf({ questions: [question()] }),
      end: 'submit',
      body: body([answer({ choice: 1, notes: 'Name it after the file.' })]),
      notes: [{ label: 'Question 1 "Name"', text: 'Name it after the file.' }],
      copies: 1,
    },
    {
      case: 'a second submit',
      presenterRowId: OWNER,
      form: () => roundOf({ questions: [question()] }),
      end: 'submit twice',
      body: body([answer({ choice: 1, notes: 'Name it after the file.' })]),
      notes: [{ label: 'Question 1 "Name"', text: 'Name it after the file.' }],
    },
    {
      case: 'a submit after the form closed',
      presenterRowId: OWNER,
      form: () => roundOf({ questions: [question()] }),
      end: 'close, then submit',
      body: body([answer({ choice: 1, notes: 'Too late.' })]),
      notes: null,
    },
    {
      case: 'a round with a reviewer-settled item',
      presenterRowId: PRESENT_IN,
      form: () =>
        settledRound(
          BUILT_IN_KINDS,
          roundOf({
            questions: [question({ title: 'A' }), question({ title: 'B' })],
          }),
          [
            {
              kind: 'question',
              index: 1,
              settle: { choice: 2, cite: 'R9', reason: 'Research backed.' },
            },
          ],
          { isLive: true },
        ),
      end: 'submit',
      body: body([answer({ choice: 1, notes: 'B fits.' })]),
      notes: [{ label: 'Question 1 "B"', text: 'B fits.' }],
      copies: 1,
    },
    {
      case: 'no notes',
      presenterRowId: PRESENT_IN,
      form: () => roundOf({ questions: [question()] }),
      end: 'submit',
      body: body([answer({ choice: 1, notes: '  ' })], [], ' '),
      notes: null,
      copies: 1,
    },
    {
      case: 'a cancel through finish',
      presenterRowId: PRESENT_IN,
      form: () => roundOf({ questions: [question()] }),
      end: 'cancelled',
      body: body([answer({ notes: 'Never mind.' })], [], 'Stop.'),
      notes: null,
    },
    {
      case: 'a cancel',
      presenterRowId: OWNER,
      form: () => roundOf({ questions: [question()] }),
      end: 'cancel',
      body: body([answer({ notes: 'Never mind.' })]),
      notes: null,
    },
    {
      case: 'a draft',
      presenterRowId: PRESENT_IN,
      form: () => roundOf({ questions: [question()] }),
      end: 'draft',
      body: body([answer({ notes: 'Half done.' })], [], 'Later.'),
      notes: null,
    },
  ])('presenterSubmit_Notes_PublishesNotesSubmitted: $case', (row) => {
    const hold = reviewHoldOf(
      {},
      {
        presenter: {
          routed: true,
          running: false,
          profiled: row.profiled ?? true,
        },
      },
    );
    const form = row.form();
    const shown: { listener?: AgentFormListener<FormBody> } = {};
    const presenter = hold.review.presenter({
      show: (_form, listener) => {
        shown.listener = listener;
      },
      close() {},
    });
    const shownForm = (round: Round, draft: FormBody | null) => ({
      formId: 'f-1',
      sessionId: row.presenterRowId,
      ownerSessionId: OWNER,
      label: 'Form from Worker title',
      ownerLabel: 'Pick',
      form: round,
      draft,
      ...(row.lastSubmitted === undefined
        ? {}
        : { lastSubmitted: row.lastSubmitted }),
    });
    const { earlier } = row;
    if (earlier !== undefined) {
      const whole = roundOf({
        questions: [question({ title: 'A' }), question({ title: 'B' })],
      });
      // As the service holds a submit: it closes the form, then the routing
      // hears of the held answers.
      presenter.show(shownForm(whole, null), {
        draft: () => Promise.resolve(),
        cancel() {},
        finish: () => {
          presenter.close('f-1');
          hold.holdAnswers('f-1', whole);
        },
      });
      shown.listener?.finish({ kind: 'submitted', body: earlier });
    }
    const eventsBefore = hold.events.length;
    const requestsBefore = hold.requests.length;
    presenter.show(shownForm(form, row.draft ?? null), {
      draft: () => Promise.resolve(),
      cancel() {},
      finish: () => {
        if (row.holdsOnSubmit === true) {
          hold.holdAnswers('f-1', form);
        }
      },
    });

    const { listener } = shown;
    if (row.end === 'cancel') {
      listener?.cancel();
    } else if (row.end === 'draft') {
      void listener?.draft(row.body);
    } else if (row.end === 'cancelled') {
      listener?.finish({ kind: 'cancelled', body: row.body });
    } else {
      if (row.end === 'close, then submit') {
        presenter.close('f-1');
      }
      const submits = row.end === 'submit twice' ? 2 : 1;
      for (let i = 0; i < submits; i++) {
        listener?.finish({ kind: 'submitted', body: row.body });
      }
    }

    expect(hold.events.slice(eventsBefore)).toEqual(
      row.notes === null
        ? []
        : [
            {
              event: 'notesSubmitted',
              data: {
                roundId: 'f-1',
                heading: 'Pick',
                ownerRowId: OWNER,
                presenterRowId: row.presenterRowId,
                notes: row.notes,
              },
              requestsSent: requestsBefore,
              copiesSent: 0,
            },
          ],
    );
    expect(hold.requests).toHaveLength(
      requestsBefore + (row.holdsOnSubmit === true ? 1 : 0),
    );
    expect(hold.copies).toHaveLength(row.copies ?? 0);
  });
});
