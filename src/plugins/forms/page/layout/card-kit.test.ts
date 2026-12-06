import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnchorOptions } from '../../../../contracts/keymap';
import type {
  Finding,
  FindingChoice,
  FormsCardPart,
  ItemKind,
  KindBox,
  PageKind,
  Question,
  SavedProbe,
} from '../../contract';
import {
  createFormsContributions,
  type FormsContributions,
} from '../contributions';
import type { RoundState } from '../round-model';
import type { FormsState } from '../form-state';
import { active, run } from '../form-state.test-support';
import { findingPageKind } from '../kinds/finding/finding-card';
import { questionPageKind } from '../kinds/question/question-card';
import type { CardDeps } from '../kinds/item-format';
import { UNTOUCHED_ANSWER } from '../kinds/item-answer';
import { fakeKitCommandsOf } from '../../../../shared/page/layout-host/fake-kit-commands.test-support';
import { formsManifest } from '../../manifest';
import {
  apply,
  cardInputOf,
  finding,
  formsWith,
  initialState,
  notice,
  presentedRound,
  question,
  questionAnswers,
} from '../test-rounds';
import {
  baseKitDepsFor,
  choiceGroupsOf,
  createCardKit,
  createFormsBaseKit,
  createKindKit,
} from './card-kit';
import { poll, pollPageKind } from '../kinds/plugin-page-kind.test-support';
import {
  asFake,
  asHtml,
  FakeElement,
  findAll,
  installFakeDom,
} from '../../../../shared/page/test-dom';
import { NO_FENCES } from '../../../../shared/page/markdown-mount.test-support';
import { noLayoutState } from '../../../../shared/page/layout-host/fake-layout-state.test-support';
import { useBuiltInFindingOrigins } from '../../finding-origins.test-support';

useBuiltInFindingOrigins();

function choice(text: string, action: FindingChoice['action']): FindingChoice {
  return { text, reason: `${text} reason`, action };
}

// The card input of a caused finding, which offers every action.
function cardOf(overrides: Partial<Finding>) {
  const { round } = presentedRound('r1', {
    findings: [finding('Delta', overrides)],
  });
  return cardInputOf(findingPageKind, round, 1);
}

describe('choiceGroupsOf', () => {
  it('choiceGroupsOf_ActionWithoutChoices_HeaderTakesNumber', () => {
    const input = cardOf({
      choices: [choice('A', 'fix_now'), choice('B', 'fix_now')],
    });

    const groups = choiceGroupsOf(input);

    expect(
      groups.map(({ action, number, choices }) => ({
        action,
        number,
        numbers: choices.map((each) => each.number),
      })),
    ).toEqual([
      { action: 'fix_now', number: null, numbers: [1, 2] },
      { action: 'follow_up', number: 3, numbers: [] },
      { action: 'leave_it', number: 4, numbers: [] },
    ]);
  });

  it('choiceGroupsOf_ChoicesOutOfWireOrder_NumberDownTheCard', () => {
    const input = cardOf({
      choices: [choice('A', 'follow_up'), choice('B', 'fix_now')],
    });

    const groups = choiceGroupsOf(input);

    const fixNow = groups.find((group) => group.action === 'fix_now');
    const followUp = groups.find((group) => group.action === 'follow_up');
    expect(fixNow?.choices).toMatchObject([
      { text: 'B', number: 1, choice: 2 },
    ]);
    expect(followUp?.choices).toMatchObject([
      { text: 'A', number: 2, choice: 1 },
    ]);
  });

  it('choiceGroupsOf_ActionReasons_OnTheirGroup', () => {
    const withReason = choiceGroupsOf(
      cardOf({ actionReasons: { leave_it: 'Out of scope' } }),
    );
    const withBlank = choiceGroupsOf(
      cardOf({ actionReasons: { follow_up: '  ' } }),
    );

    expect(withReason.map(({ action, reason }) => [action, reason])).toEqual([
      ['fix_now', null],
      ['follow_up', null],
      ['leave_it', 'Out of scope'],
    ]);
    expect(
      withBlank.find((group) => group.action === 'follow_up')?.reason,
    ).toBeNull();
  });

  it('choiceGroupsOf_RecommendNull_TagsTheHeader', () => {
    const input = cardOf({
      choices: [choice('A', 'fix_now'), choice('B', 'fix_now')],
      recommend: null,
      recommend_action: 'leave_it',
    });

    const groups = choiceGroupsOf(input);

    expect(
      groups.filter((group) => group.isRecommended).map((g) => g.action),
    ).toEqual(['leave_it']);
    expect(
      groups.flatMap((group) => group.choices).some((c) => c.isRecommended),
    ).toBe(false);
  });

  it('choiceGroupsOf_Recommend_TagsOnlyThatChoice', () => {
    const input = cardOf({
      choices: [choice('A', 'fix_now'), choice('B', 'fix_now')],
      recommend: 2,
      recommend_action: 'fix_now',
    });

    const fixNow = choiceGroupsOf(input)[0];

    expect(
      fixNow.choices.map(({ choice: n, isRecommended }) => [n, isRecommended]),
    ).toEqual([
      [1, false],
      [2, true],
    ]);
  });

  it('choiceGroups_UnofferedAction_LabelsValue', () => {
    const input = cardOf({});
    input.actions = input.actions.filter(
      (offered) => offered.action !== 'follow_up',
    );

    expect(choiceGroupsOf(input).map((group) => group.label)).toEqual([
      'Fix now',
      'follow_up',
      'Leave it',
    ]);
  });
});

// A round of one finding after `notices`, `overrides` over its defaults,
// open and active.
function findingRound(
  overrides: Partial<Finding> = {},
  notices: string[] = [],
): RoundState {
  const presented = presentedRound('r1', {
    questions: [],
    notices: notices.map((title) => notice(title)),
    findings: [finding('Delta', overrides)],
  });
  return apply(initialState([], presented.sessionId), {
    type: 'formShown',
    form: presented,
  }).forms[0];
}

// Card deps over `contributions`, whose keys lookup binds only `demo.run`
// (to `g d`), whose anchors are recorded, and whose commands register every
// forms command and `demo.run`, each run recorded.
function fakeCardDeps(contributions: FormsContributions) {
  const keysFor = vi.fn((command: string) =>
    command === 'demo.run' ? 'g d' : null,
  );
  const anchor = vi.fn(
    (_element: HTMLElement, _command: string, _options?: AnchorOptions) => ({
      dispose: () => undefined,
    }),
  );
  const run = vi.fn();
  const log = vi.fn();
  const deps: CardDeps = {
    markdown: {
      block: (text) => text,
      inline: (text) => text,
      document: async (text) => text,
      ...NO_FENCES,
    },
    placeBox: vi.fn((parent: HTMLElement) => {
      const frame = asHtml(new FakeElement('div'));
      parent.append(frame);
      return frame;
    }),
    releaseBox: vi.fn(),
    keys: { keysFor, anchor },
    platform: 'macos',
    state: noLayoutState,
    log,
    commands: fakeKitCommandsOf(formsManifest, run, ['demo.run']),
    contributions,
    recordAnchor: () => {},
    recordMount: () => {},
  };
  return { deps, keysFor, anchor, run, log };
}

function findingKit(deps: CardDeps, overrides: Partial<Finding> = {}) {
  const round = findingRound(overrides);
  const input = cardInputOf(findingPageKind, round.round, 1);
  return createCardKit('finding', 1, input, round, 0, deps);
}

// The kit of a round's third finding, of two fix_now choices, at rail
// position 2; its entries are 1 and 2 (A, B), then 3 and 4 (the headers).
function laterFindingKit(deps: CardDeps) {
  const presented = presentedRound('r1', {
    questions: [],
    findings: [
      finding('Alpha'),
      finding('Beta'),
      finding('Delta', {
        choices: [choice('A', 'fix_now'), choice('B', 'fix_now')],
      }),
    ],
  });
  const round = apply(initialState([], presented.sessionId), {
    type: 'formShown',
    form: presented,
  }).forms[0];
  const input = cardInputOf(findingPageKind, round.round, 3);
  return createCardKit('finding', 3, input, round, 2, deps);
}

// The kit of a round's second item, a question of two choices recommending
// choice `recommend` and tagged with `approves`, after one finding, at rail
// position 1.
function questionKit(
  deps: CardDeps,
  recommend = 1,
  approves: { choice: number; action: string }[] = [],
) {
  const presented = presentedRound('r1', {
    questions: [
      question('Alpha', { choices: ['one', 'two'], recommend, approves }),
    ],
    findings: [finding('Delta')],
  });
  const round = apply(initialState([], presented.sessionId), {
    type: 'formShown',
    form: presented,
  }).forms[0];
  const input = cardInputOf(questionPageKind, round.round, 1);
  return createCardKit('question', 1, input, round, 1, deps);
}

type ProbeDraw = Pick<SavedProbe, 'probe' | 'arm'>;

// The kit of a round's one question, Alpha, at rail position 0: choices
// first, second and third, recommending choice 2, with `overrides`, drawn as
// `draw` says, the round's repeat question for 'repeat', or unprobed for
// null; and the open round it was built over.
function probedQuestionKit(
  deps: CardDeps,
  draw: ProbeDraw | 'repeat' | null,
  overrides: Partial<Question> = {},
) {
  const presented = presentedRound('r1', {
    questions: [question('Alpha', overrides)],
  });
  const repeat =
    draw === 'repeat'
      ? { index: 0, source_round: 'src', source_index: 0, order: [3, 1, 2] }
      : undefined;
  const probes: SavedProbe[] =
    draw === null || draw === 'repeat'
      ? []
      : [
          {
            index: 0,
            ...draw,
            propensity: 0.1,
            first_pick: null,
            revealed_at: null,
          },
        ];
  const state = apply(initialState([], presented.sessionId), {
    type: 'formShown',
    form: { ...presented, round: { ...presented.round, probes, repeat } },
  });
  const round = active(state);
  const input = cardInputOf(questionPageKind, round.round, 1);
  return { card: createCardKit('question', 1, input, round, 0, deps), state };
}

// Whether `node` and every element above it up to `root` show.
function isShownIn(node: FakeElement, root: FakeElement): boolean {
  for (let at: FakeElement | null = node; at !== null && at !== root;) {
    if (at.hidden) {
      return false;
    }
    at = at.parentNode;
  }
  return true;
}

// What a question card's answer area shows, by 1-based choice number: the
// choices marked `is-recommended`, the choices whose Recommended tag shows,
// each shown reason as [choice, label or null, text], and the reveal row's
// shown chips and buttons.
function shownReveal(answer: FakeElement) {
  const entries = findAll(answer, 'choice');
  const numbersWhere = (isMarked: (entry: FakeElement) => boolean) =>
    entries.flatMap((entry, i) => (isMarked(entry) ? [i + 1] : []));
  const shownUnder = (parent: FakeElement, className: string) =>
    findAll(parent, className).filter((node) => isShownIn(node, answer));
  const rows = findAll(answer, 'blind-reveal');
  return {
    recommended: numbersWhere((entry) =>
      entry.classList.contains('is-recommended'),
    ),
    tagged: numbersWhere((entry) =>
      shownUnder(entry, 'ui-tag').some(
        (node) => node.textContent === 'Recommended',
      ),
    ),
    reasons: entries.flatMap((entry, i) =>
      shownUnder(entry, 'choice-reason').map((reason) => [
        i + 1,
        findAll(reason, 'choice-reason-label')[0]?.textContent ?? null,
        findAll(reason, 'choice-reason-body')[0].innerHTML,
      ]),
    ),
    chips: rows.flatMap((row) =>
      shownUnder(row, 'ui-tag').map((node) => node.textContent),
    ),
    buttons: rows.flatMap((row) =>
      shownUnder(row, 'ui-button').map((node) => node.textContent),
    ),
  };
}

// A part that records what each build received.
function recordingPart(id: string, kinds: ItemKind[], built: unknown[]) {
  const part: FormsCardPart = {
    id,
    kinds,
    build(_parent, item) {
      built.push({ id, item });
      return {};
    },
  };
  return part;
}

describe('baseKitDepsFor', () => {
  it('baseKitDepsFor_RecordsSubscriptionThroughDeps', () => {
    const handle = { dispose: () => undefined };
    const recorded: unknown[] = [];
    const kit = createFormsBaseKit(
      baseKitDepsFor(
        {
          ...fakeCardDeps(createFormsContributions()).deps,
          state: {
            read: () => ({ get: () => undefined, on: () => handle }),
          },
          recordAnchor: (anchor) => recorded.push(anchor),
        },
        'forms.forms',
      ),
    );

    kit.state.read('p.v').on(() => undefined);

    expect(recorded).toEqual([handle]);
  });
});

describe('card kit', () => {
  beforeEach(() => installFakeDom((name, value) => vi.stubGlobal(name, value)));
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('contributedParts_DrawsOnePartPerPartOfTheKind', () => {
    const contributions = createFormsContributions();
    const built: unknown[] = [];
    contributions.addCardPart(recordingPart('p1', ['finding'], built));
    contributions.addCardPart(recordingPart('q1', ['question'], built));
    contributions.addCardPart(recordingPart('p2', ['finding'], built));
    const { kit } = findingKit(fakeCardDeps(contributions).deps);
    const card = new FakeElement('div');

    const holder = asFake(kit.contributedParts(asHtml(card)));

    const drawn = findAll(holder, 'card-part');
    expect(drawn.map((wrapper) => wrapper.dataset.part)).toEqual(['p1', 'p2']);
    expect(built).toEqual([
      { id: 'p1', item: { roundId: 'r1', kind: 'finding', index: 1 } },
      { id: 'p2', item: { roundId: 'r1', kind: 'finding', index: 1 } },
    ]);
  });

  it('contributedParts_DisposedPart_NotDrawn', () => {
    const contributions = createFormsContributions();
    const added = contributions.addCardPart(
      recordingPart('p1', ['finding'], []),
    );
    added.dispose();
    const { kit } = findingKit(fakeCardDeps(contributions).deps);

    const holder = asFake(kit.contributedParts(asHtml(new FakeElement('div'))));

    expect(findAll(holder, 'card-part')).toEqual([]);
  });

  it('contributedParts_PartThrows_LogsAndDrawsTheRest', () => {
    const contributions = createFormsContributions();
    contributions.addCardPart({
      id: 'p1',
      kinds: ['finding'],
      build: () => {
        throw new Error('boom');
      },
    });
    contributions.addCardPart(recordingPart('p2', ['finding'], []));
    const { deps, log } = fakeCardDeps(contributions);
    const { kit } = findingKit(deps);

    const holder = asFake(kit.contributedParts(asHtml(new FakeElement('div'))));

    expect(log).toHaveBeenCalledWith(expect.stringMatching(/p1.*boom/));
    expect(
      findAll(holder, 'card-part').map((wrapper) => wrapper.dataset.part),
    ).toEqual(['p2']);
  });

  it('choiceGroups_ActionWithoutChoices_DrawsItsNumberAsAChoiceRowDoes', () => {
    const overrides = {
      choices: [choice('A', 'fix_now'), choice('B', 'fix_now')],
    };
    const { deps } = fakeCardDeps(createFormsContributions());
    const { kit } = findingKit(deps, overrides);
    const labels = choiceGroupsOf(cardOf(overrides)).map((g) => g.label);

    const answer = asFake(
      kit.choiceGroups(asHtml(new FakeElement('div')), 'none'),
    );

    const picks = findAll(answer, 'choice-group-pick');
    expect(
      picks.map((pick) => pick.children.map((part) => part.textContent)),
    ).toEqual([
      ['3', labels[1], ''],
      ['4', labels[2], ''],
    ]);
  });

  it('choiceGroups_ActionReason_DrawnInItsRowOnly', () => {
    const overrides = {
      choices: [choice('A', 'fix_now'), choice('B', 'fix_now')],
      actionReasons: { leave_it: 'Out of scope' },
    };
    const { deps } = fakeCardDeps(createFormsContributions());
    const { kit } = findingKit(deps, overrides);

    const answer = asFake(
      kit.choiceGroups(asHtml(new FakeElement('div')), 'none'),
    );

    const rows = findAll(answer, 'choice-group-head');
    expect(
      rows.map((row) => row.children.slice(1).map((part) => part.innerHTML)),
    ).toEqual([[], ['Out of scope']]);
  });

  it('verdict_SetsOriginColourFromToken', () => {
    const { deps } = fakeCardDeps(createFormsContributions());
    const { kit } = findingKit(deps);

    const verdict = asFake(kit.verdict(asHtml(new FakeElement('div'))));

    const [origin] = findAll(verdict, 'badge-origin');
    expect(origin.style['--forms-origin-color']).toBe(
      'var(--wg-forms-origin-caused)',
    );
  });

  it('kitKeysFor_ReadsTheCardScope', () => {
    const { deps, keysFor } = fakeCardDeps(createFormsContributions());
    const { kit } = findingKit(deps);

    const bound = kit.keysFor('demo.run');
    const unbound = kit.keysFor('docs.openDoc');

    expect(bound).toBe('g d');
    expect(unbound).toBeNull();
    expect(keysFor).toHaveBeenCalledWith(
      'demo.run',
      'forms.forms',
      undefined,
      undefined,
    );
  });

  it('kitChoose_Arg_ReachesTheKeysAndTheAnchor', () => {
    const { deps, keysFor, anchor } = fakeCardDeps(createFormsContributions());
    const { kit } = findingKit(deps);

    kit.keys('choose', 2);
    const span = kit.keyHint(asHtml(new FakeElement('div')), 'choose', {
      arg: 2,
    });

    expect(keysFor).toHaveBeenCalledWith(
      'forms.choose',
      'forms.forms',
      undefined,
      2,
    );
    expect(anchor).toHaveBeenCalledWith(span, 'forms.choose', {
      scope: 'forms.forms',
      arg: 2,
    });
  });

  it('kitCommand_ChooseNeedsAnArg_ThrowsWhileThePartBuilds', () => {
    const { deps } = fakeCardDeps(createFormsContributions());
    deps.commands = {
      exists: () => true,
      argShape: () => 'number',
      run: deps.commands.run,
    };
    const { kit } = findingKit(deps);

    expect(() => kit.command('forms.choose')).toThrow('forms.choose');
  });

  it('kitKeyHint_NamedCommand_AnchorsInTheCardScope', () => {
    const { deps, anchor } = fakeCardDeps(createFormsContributions());
    const { kit } = findingKit(deps);

    const span = kit.keyHint(asHtml(new FakeElement('div')), 'toggleDontAsk');

    expect(anchor).toHaveBeenCalledWith(span, 'forms.toggleDontAsk', {
      scope: 'forms.forms',
    });
  });

  it.each([
    { case: 'a string', options: 'hint wide', className: 'hint wide' },
    { case: 'its options', options: { className: 'hint' }, className: 'hint' },
  ])('kitKeyHint takes the className from $case', ({ options, className }) => {
    const { deps } = fakeCardDeps(createFormsContributions());
    const { kit } = findingKit(deps);

    const span = kit.keyHint(
      asHtml(new FakeElement('div')),
      'toggleDontAsk',
      options,
    );

    expect(span.className).toBe(className);
  });

  it('answerControls_AnchorsNotApplicableAndDontAsk', () => {
    const { deps, anchor } = fakeCardDeps(createFormsContributions());
    const { kit } = findingKit(deps);

    kit.answerControls(asHtml(new FakeElement('div')));

    expect(anchor).toHaveBeenCalledWith(
      expect.anything(),
      'forms.toggleNotApplicable',
      { scope: 'forms.forms' },
    );
    expect(anchor).toHaveBeenCalledWith(
      expect.anything(),
      'forms.toggleDontAsk',
      { scope: 'forms.forms' },
    );
  });

  it.each(['none', 'recommended', 'all'] as const)(
    'choiceList_TaggedChoice_DrawsThePostedLineUnderIt: reasons %s',
    (reasons) => {
      const { deps } = fakeCardDeps(createFormsContributions());
      const { kit } = questionKit(deps, 1, [
        { choice: 2, action: 'push `main` past PR protection' },
      ]);

      const answer = asFake(kit.choiceList(div(), reasons));

      expect(
        findAll(answer, 'choice').map((entry) =>
          findAll(entry, 'choice-posts').map((line) => line.textContent),
        ),
      ).toEqual([
        [],
        ['Posts as you: Approved in form: push `main` past PR protection'],
      ]);
    },
  );

  it('choiceList_AnchorsEachChoice', () => {
    const { deps, anchor } = fakeCardDeps(createFormsContributions());
    const { kit } = questionKit(deps);

    kit.choiceList(asHtml(new FakeElement('div')), 'none');

    const chooseArgs = anchor.mock.calls
      .filter(([, command]) => command === 'forms.choose')
      .map(([, , options]) => options?.arg);
    expect(chooseArgs).toEqual([1, 2]);
  });

  // The question kit sits at rail position 1, the later finding kit at 2.
  it.each<{
    control: string;
    click: (deps: CardDeps) => void;
    ran: [string, unknown];
  }>([
    {
      control: 'a choice',
      click: (deps) =>
        clickPick(questionKit(deps).kit.choiceList(div(), 'none'), 1),
      ran: ['forms.chooseAt', { item: 1, number: 2 }],
    },
    {
      control: "a finding group's choice",
      click: (deps) =>
        clickPick(laterFindingKit(deps).kit.choiceGroups(div(), 'none'), 1),
      ran: ['forms.chooseAt', { item: 2, number: 2 }],
    },
    {
      control: "a choiceless action's header",
      click: (deps) => {
        const answer = laterFindingKit(deps).kit.choiceGroups(div(), 'none');
        findAll(asFake(answer), 'choice-group-pick')[0].click();
      },
      ran: ['forms.chooseAt', { item: 2, number: 3 }],
    },
    {
      control: 'Clear',
      click: (deps) =>
        clickButton(questionKit(deps).kit.choiceList(div(), 'none'), 'Clear'),
      ran: ['forms.clearChoiceAt', 1],
    },
    {
      control: 'Accept',
      click: (deps) =>
        clickButton(laterFindingKit(deps).kit.verdict(div()), 'Accept'),
      ran: ['forms.acceptRecommendationAt', 2],
    },
    {
      control: 'Not applicable',
      click: (deps) =>
        clickButton(
          questionKit(deps).kit.answerControls(div()),
          'Not applicable',
        ),
      ran: ['forms.toggleNotApplicableAt', 1],
    },
    {
      control: "Don't ask me this",
      click: (deps) =>
        clickButton(
          laterFindingKit(deps).kit.answerControls(div()),
          "Don't ask me this",
        ),
      ran: ['forms.toggleDontAskAt', 2],
    },
  ])(
    'cardControls_Click_RunTheirAtCommandWithPosition: $control',
    ({ click, ran }) => {
      const { deps, run } = fakeCardDeps(createFormsContributions());

      click(deps);

      expect(run.mock.calls).toEqual([ran]);
    },
  );

  it.each([
    {
      kind: 'question',
      draw: (deps: CardDeps, parent: HTMLElement) =>
        questionKit(deps, 2).kit.choiceList(parent, 'recommended'),
      reasonsByEntry: [0, 1],
      labelsPerReason: 0,
    },
    {
      kind: 'finding',
      draw: (deps: CardDeps, parent: HTMLElement) =>
        findingKit(deps).kit.choiceGroups(parent, 'all'),
      reasonsByEntry: [1, 1, 1, 0, 0],
      labelsPerReason: 1,
    },
  ])(
    'choiceReason_LabelByCardKind_$kind',
    ({ draw, reasonsByEntry, labelsPerReason }) => {
      const { deps } = fakeCardDeps(createFormsContributions());

      const answer = asFake(draw(deps, asHtml(new FakeElement('div'))));

      const reasons = findAll(answer, 'choice-reason');
      expect(
        findAll(answer, 'choice').map(
          (entry) => findAll(entry, 'choice-reason').length,
        ),
      ).toEqual(reasonsByEntry);
      expect(findAll(answer, 'choice-reason-label')).toHaveLength(
        reasons.length * labelsPerReason,
      );
    },
  );

  it.each([
    {
      kind: 'question',
      draw: (deps: CardDeps, parent: HTMLElement) =>
        questionKit(deps).kit.choiceList(parent, 'none'),
      firstChild: 'answer-head',
      headers: 0,
    },
    {
      kind: 'finding',
      draw: (deps: CardDeps, parent: HTMLElement) =>
        findingKit(deps).kit.choiceGroups(parent, 'none'),
      firstChild: 'ui-section-header',
      headers: 1,
    },
  ])('answerArea_HeaderByCardKind_$kind', ({ draw, firstChild, headers }) => {
    const { deps } = fakeCardDeps(createFormsContributions());

    const answer = asFake(draw(deps, asHtml(new FakeElement('div'))));

    expect(answer.children[0].classList.contains(firstChild)).toBe(true);
    expect(
      answer.children.filter((child) =>
        child.classList.contains('ui-section-header'),
      ),
    ).toHaveLength(headers);
  });

  // The agent's pick is 2 on the blind card (its recommendation) and 3 on
  // the settle audit (its would-be pick), so a reveal reading the wrong one
  // tags the wrong choice. The repeat card keeps the question's
  // recommendation and rationale, so drawing either shows.
  it.each([
    {
      probe: 'blind',
      draw: { probe: 'blind', arm: 'blind' },
      overrides: {},
      agentPick: 2,
      revealed: {
        recommended: [2],
        tagged: [2],
        reasons: [[2, null, 'Alpha rationale']],
        chips: [],
      },
      offered: ['Keep', 'Switch'],
    },
    {
      probe: 'settle_audit',
      draw: { probe: 'settle_audit', arm: 'blind' },
      overrides: {
        settle_audit: { would_pick: 2, rule: 'Settle internals alone' },
      },
      agentPick: 2,
      revealed: {
        recommended: [2],
        tagged: [2],
        reasons: [[2, 'Rule', 'Settle internals alone']],
        chips: ['The agent would have settled this'],
      },
      offered: ['Keep', 'Switch'],
    },
    {
      probe: 'repeat',
      draw: 'repeat',
      overrides: {},
      agentPick: 2,
      revealed: { recommended: [], tagged: [], reasons: [], chips: [] },
      offered: [],
    },
  ] as const)(
    'a $probe card before and after the first pick',
    ({ draw, overrides, agentPick, revealed, offered }) => {
      const { deps } = fakeCardDeps(createFormsContributions());
      const { card, state } = probedQuestionKit(deps, draw, overrides);
      const answer = asFake(card.kit.choiceList(div(), 'all'));
      const shownAfter = (current: FormsState) => {
        card.update(active(current));
        return shownReveal(answer);
      };

      const before = shownAfter(state);
      const otherPick = run(state, { type: 'choose', number: 1 });
      const agentsPick = run(otherPick, { type: 'choose', number: agentPick });
      const cleared = run(agentsPick, { type: 'clearChoice' });

      expect(before).toEqual({
        recommended: [],
        tagged: [],
        reasons: [],
        chips: [],
        buttons: [],
      });
      expect(shownAfter(otherPick)).toEqual({ ...revealed, buttons: offered });
      expect(shownAfter(agentsPick)).toEqual({ ...revealed, buttons: [] });
      expect(shownAfter(cleared)).toEqual({ ...revealed, buttons: [] });
    },
  );

  // Picking 1 reveals the agent's pick, 2; a later pick of 3 differs again.
  it.each([
    {
      button: 'Switch',
      ran: [['forms.chooseAt', { item: 0, number: 2 }]],
      choiceAfterClick: 2,
      buttonsAfterLaterPick: ['Keep', 'Switch'],
    },
    {
      button: 'Keep',
      ran: [['forms.keepPickAt', 0]],
      choiceAfterClick: 1,
      buttonsAfterLaterPick: [],
    },
  ])(
    '$button on a revealed card',
    ({ button, ran, choiceAfterClick, buttonsAfterLaterPick }) => {
      const { deps, run: ranCommands } = fakeCardDeps(
        createFormsContributions(),
      );
      const { card, state } = probedQuestionKit(deps, {
        probe: 'blind',
        arm: 'blind',
      });
      const answer = asFake(card.kit.choiceList(div(), 'recommended'));
      let current = run(state, { type: 'choose', number: 1 });
      card.update(active(current));

      clickButton(asHtml(answer), button);
      // What forms.chooseAt does on the card's own item, already focused.
      for (const [id, arg] of ranCommands.mock.calls) {
        current = run(
          current,
          id === 'forms.keepPickAt'
            ? { type: 'keepPick' }
            : { type: 'choose', number: arg.number },
        );
      }
      card.update(active(current));
      const afterClick = {
        choice: questionAnswers(active(current))[0],
        buttons: shownReveal(answer).buttons,
      };
      current = run(current, { type: 'choose', number: 3 });
      card.update(active(current));

      expect(ranCommands.mock.calls).toEqual(ran);
      expect(afterClick).toMatchObject({
        choice: { choice: choiceAfterClick },
        buttons: [],
      });
      expect(shownReveal(answer).buttons).toEqual(buttonsAfterLaterPick);
      expect(active(current).probePicks).toEqual([{ index: 0, first_pick: 1 }]);
    },
  );

  it.each([
    {
      arm: 'reasons_recommended',
      reasons: [[2, null, 'Alpha rationale']],
    },
    {
      arm: 'reasons_all',
      reasons: [
        [1, null, 'why first'],
        [2, null, 'why second'],
        [2, null, 'Alpha rationale'],
        [3, null, 'why third'],
      ],
    },
  ] as const)('draws reasons for arm $arm', ({ arm, reasons }) => {
    const { deps } = fakeCardDeps(createFormsContributions());
    const { card } = probedQuestionKit(
      deps,
      { probe: 'format', arm },
      { choice_reasons: ['why first', 'why second', 'why third'] },
    );

    const answer = asFake(card.kit.choiceList(div(), 'none'));

    expect(shownReveal(answer).reasons).toEqual(reasons);
  });

  it("the layout's 'all' mode draws no choice_reasons on an unprobed question", () => {
    const { deps } = fakeCardDeps(createFormsContributions());
    const { card } = probedQuestionKit(deps, null, {
      choice_reasons: ['why first', 'why second', 'why third'],
    });

    const answer = asFake(card.kit.choiceList(div(), 'all'));

    expect(shownReveal(answer).reasons).toEqual([[2, null, 'Alpha rationale']]);
  });

  it('choiceList_CardBuilds_ObtainsEachRunnerBeforeAnyClick', () => {
    const { deps } = fakeCardDeps(createFormsContributions());
    const exists = vi.fn(deps.commands.exists);
    deps.commands = { ...deps.commands, exists };
    const answer = questionKit(deps).kit.choiceList(div(), 'none');
    const checks = () =>
      exists.mock.calls.filter(([id]) => id === 'forms.chooseAt').length;
    const atBuild = checks();

    clickPick(answer, 0);

    expect(atBuild).toBe(2);
    expect(checks()).toBe(2);
  });
});

// The poll kind with one box of its own, `why`, captioned `Why this poll`,
// shown while `shown` holds it; answerable when `answerable` is.
function oneBoxPollKind(answerable: boolean, shown: readonly string[]) {
  const kind = pollPageKind('poll', { answerable });
  const why: KindBox = {
    field: 'why',
    label: 'Why this poll',
    hint: 'Say why.',
    className: 'field-why',
    keys: null,
  };
  return {
    ...kind,
    reduce: { ...kind.reduce, text: () => '' },
    boxes: { fields: [why], shown: () => shown },
  };
}

// The kit of the round's one poll item, of `kind`, at rail position 0.
function pollKit(kind: PageKind, deps: CardDeps) {
  const forms = formsWith([kind]);
  const presented = presentedRound('r1', {
    questions: [],
    items: { poll: [poll('Lunch')] },
    bodyKeys: { poll: 'poll_answers' },
  });
  const round = forms.apply(forms.initialState([], presented.sessionId), {
    type: 'formShown',
    form: presented,
  }).forms[0];
  return { kit: createKindKit('poll', 1, round, 0, deps), round };
}

describe('plugin kind kit', () => {
  beforeEach(() => installFakeDom((name, value) => vi.stubGlobal(name, value)));
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    { shown: ['why'], hidden: false },
    { shown: [], hidden: true },
  ])(
    'kindBox_MountsWithItsCaption_HiddenOutsideShown ($shown)',
    ({ shown, hidden }) => {
      const { deps } = fakeCardDeps(createFormsContributions());
      const { kit, round } = pollKit(oneBoxPollKind(false, shown), deps);
      const card = new FakeElement('div');

      kit.appendUnplacedBoxes(asHtml(card));
      kit.update(round);

      const [field] = findAll(card, 'field-why');
      expect(field.textContent).toContain('Why this poll');
      expect(field.textContent).toContain('Say why.');
      expect(field.hidden).toBe(hidden);
      expect(deps.placeBox).toHaveBeenCalledWith(
        expect.anything(),
        { field: 'why', item: { kind: 'poll', index: 1 } },
        '',
      );
    },
  );

  it('answerControls_KindWithoutNotesOrReason_MountsOnlyTheToggles', () => {
    const { deps } = fakeCardDeps(createFormsContributions());
    const { kit } = pollKit(oneBoxPollKind(true, ['why']), deps);
    const parent = new FakeElement('div');

    kit.kit.answerControls?.(asHtml(parent));

    expect(findAll(parent, 'toggles')).toHaveLength(1);
    expect(findAll(parent, 'field')).toHaveLength(0);
    expect(deps.placeBox).not.toHaveBeenCalled();
  });

  // Catches: the tag or rationale on the wrong row, a blank rationale drawn, a
  // click picking another number, or the pick and the lock left unshown.
  it.each([
    { rationale: 'No is safer', reasons: [0, 1] },
    { rationale: '  ', reasons: [0, 0] },
  ])(
    'choiceList_KindKit_DrawsTaggedRowsThatPickAndShowThePick (rationale "$rationale")',
    ({ rationale, reasons }) => {
      const { deps, run } = fakeCardDeps(createFormsContributions());
      const { kit, round } = pollKit(pollPageKind('poll'), deps);
      const choiceList = kit.kit.choiceList;
      if (choiceList === undefined) {
        throw new Error('an answerable kind has no choiceList');
      }

      const answer = choiceList(div(), {
        choices: [
          { number: 1, line: 'Yes' },
          { number: 2, line: 'No' },
        ],
        recommend: 2,
        rationale,
      });
      clickPick(answer, 0);
      kit.update({
        ...round,
        itemAnswers: {
          ...round.itemAnswers,
          poll: [{ ...UNTOUCHED_ANSWER, choice: 1, notApplicable: true }],
        },
      });

      const entries = findAll(asFake(answer), 'choice');
      expect(
        entries.map((entry) => ({
          text: findAll(entry, 'choice-text')[0].innerHTML,
          tags: findAll(entry, 'ui-tag').length,
          selected: entry.classList.contains('is-selected'),
        })),
      ).toEqual([
        { text: 'Yes', tags: 0, selected: true },
        { text: 'No', tags: 1, selected: false },
      ]);
      expect(
        entries.map((entry) => findAll(entry, 'choice-reason').length),
      ).toEqual(reasons);
      expect(
        findAll(asFake(answer), 'choices')[0].classList.contains('is-locked'),
      ).toBe(true);
      expect(run.mock.calls).toEqual([
        ['forms.chooseAt', { item: 0, number: 1 }],
      ]);
    },
  );

  // Catches: a changed pick scrolling the row at its number's position in
  // place of the row carrying that number.
  it('choiceList_KindKit_ChangedPick_ScrollsTheRowWithItsNumber', () => {
    const scrolledTexts: string[] = [];
    const scrolled = vi
      .spyOn(FakeElement.prototype, 'scrollIntoView')
      .mockImplementation(function (this: FakeElement) {
        scrolledTexts.push(findAll(this, 'choice-text')[0].innerHTML);
      });
    const { deps } = fakeCardDeps(createFormsContributions());
    const { kit, round } = pollKit(pollPageKind('poll'), deps);
    const choiceList = kit.kit.choiceList;
    if (choiceList === undefined) {
      throw new Error('an answerable kind has no choiceList');
    }
    choiceList(div(), {
      choices: [
        { number: 3, line: 'Three' },
        { number: 1, line: 'One' },
        { number: 2, line: 'Two' },
      ],
      recommend: 3,
      rationale: '',
    });
    const picking = (choice: number) => ({
      ...round,
      itemAnswers: {
        ...round.itemAnswers,
        poll: [{ ...UNTOUCHED_ANSWER, choice }],
      },
    });

    kit.update(picking(2));
    kit.update(picking(1));
    scrolled.mockRestore();

    expect(scrolledTexts.at(-1)).toBe('One');
  });
});

function div(): HTMLElement {
  return asHtml(new FakeElement('div'));
}

// Clicks the `index`th choice row under `answer`, a choiceless header's
// excluded.
function clickPick(answer: HTMLElement, index: number) {
  const picks = findAll(asFake(answer), 'choice-pick').filter(
    (pick) => !pick.classList.contains('choice-group-pick'),
  );
  picks[index].click();
}

// Clicks the button under `parent` whose text starts with `label`.
function clickButton(parent: HTMLElement, label: string) {
  const control = findAll(asFake(parent), 'ui-button').find((each) =>
    each.textContent.startsWith(label),
  );
  if (control === undefined) {
    throw new Error(`no ${label} button`);
  }
  control.click();
}
