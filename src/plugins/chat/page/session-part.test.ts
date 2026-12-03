import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  asHtml,
  FakeElement,
  findAll,
  installFakeDom,
} from '../../../shared/page/test-dom';
import { harnessInfo } from '../../../shared/agent-harness-registry.test-support';
import { posixPaths } from '../../../shared/paths/posix-paths';
import type { RowTag } from '../../sessions/contract';
import defaultLayout from '../layouts/default/layout.js';
import type {
  ChatLayout,
  ComposerInput,
  ModelEffortInput,
  SessionFactsInput,
} from '../layouts/layout';
import { createChatLayouts } from './chat-layouts';
import {
  createSessionPart,
  type SessionFacts,
  sessionFactsOf,
} from './session-part';

const HOME = '/Users/u';

function control(id: string, value: string) {
  return { id, label: id, value, enabled: true, role: null };
}

function composerInput(
  branch: string | null,
  modelEffort: ModelEffortInput | null,
): ComposerInput {
  return {
    session: 'app',
    repo: 'app-repo',
    branch,
    isBoxFocused: false,
    running: true,
    working: false,
    modelEffort,
    controls: [],
    chatOnly: false,
  };
}

const NO_EFFORT: ModelEffortInput = {
  model: control('model', 'Opus 5'),
  effort: null,
};
const WITH_EFFORT: ModelEffortInput = {
  model: control('model', 'Opus 5'),
  effort: control('effort', 'high'),
};

const ANSWERS: RowTag = { text: 'Answers forms', tone: 'accent-outline' };
const REVIEW: RowTag = { text: 'Review', tone: 'info' };
const DRAFT: RowTag = { text: 'Draft', tone: 'neutral' };

function factsWithBranch(branch: string): SessionFacts {
  return {
    repo: 'app-repo',
    branch,
    folder: '~/dev/app',
    worktrees: [],
    harness: 'claude',
    harnessLabel: 'Claude Code',
    modelEffort: null,
  };
}

// A source the test changes: `change` sets what `input` reads and tells each
// listener still subscribed. With `refusesUnlisten`, a listener's handle
// throws once disposed.
function fakeSource(shown: SessionFacts, refusesUnlisten = false) {
  const listeners = new Set<() => void>();
  return {
    listeners,
    source: {
      input: () => shown,
      onChanged(listener: () => void) {
        listeners.add(listener);
        return {
          dispose: () => {
            listeners.delete(listener);
            if (refusesUnlisten) {
              throw new Error('listener refused');
            }
          },
        };
      },
    },
    change(next: SessionFacts) {
      shown = next;
      for (const listener of listeners) {
        listener();
      }
    },
  };
}

function partOver(source: ReturnType<typeof fakeSource>['source'] | null) {
  const log = () => undefined;
  const layouts = createChatLayouts(log);
  const { part, setHeaderTag, forget } = createSessionPart({
    markdown: {},
    keys: { anchor: () => ({ dispose: log }), keysFor: () => null },
    commands: { exists: () => true, argShape: () => undefined, run: log },
    platform: 'macos',
    layouts,
    log,
    sourceOf: () => source,
  } as unknown as Parameters<typeof createSessionPart>[0]);
  const parent = new FakeElement('div');
  return { layouts, parent, part, setHeaderTag, forget };
}

// The texts of the tags the drawn header in `parent` holds, none without one.
function headerTagNodes(parent: FakeElement): FakeElement[] {
  return findAll(parent, 'chat-session-tags')[0]?.children ?? [];
}

// A step of a header tags case: `build` builds the part for `row-1`, a pair
// sets that source's tag on `row-1`.
type HeaderStep = 'build' | 'forget' | [sourceId: string, tag: RowTag | null];

const NO_SECTION = { setSummary: () => undefined };

describe('sessionFactsOf', () => {
  it.each<{
    case: string;
    input: ComposerInput;
    worktrees?: string[];
    harness?: string;
    expected: Partial<SessionFactsInput>;
  }>([
    {
      case: 'BranchNull_BranchNull',
      input: composerInput(null, WITH_EFFORT),
      expected: { branch: null, modelEffort: 'Opus 5 · high' },
    },
    {
      case: 'ModelEffortNull_ModelEffortNull',
      input: composerInput('main', null),
      expected: { branch: 'main', modelEffort: null },
    },
    {
      case: 'EffortNull_ModelAlone',
      input: composerInput('main', NO_EFFORT),
      expected: { modelEffort: 'Opus 5' },
    },
    {
      case: 'TwoWorktrees_BothInOrder',
      input: composerInput('main', null),
      worktrees: ['app-fix', 'docs-fix'],
      expected: { worktrees: ['app-fix', 'docs-fix'] },
    },
    {
      case: 'HarnessNotRegistered_LabelIsTheId',
      input: composerInput('main', null),
      harness: 'gone',
      expected: { harness: 'gone', harnessLabel: 'gone' },
    },
  ])(
    'sessionFactsOf_$case',
    ({ input, worktrees = [], harness = 'fake', expected }) => {
      expect(
        sessionFactsOf(
          input,
          { projectDir: `${HOME}/dev/app`, worktrees, harness },
          {
            homeDir: HOME,
            paths: posixPaths,
            harnesses: new Map([['fake', harnessInfo({ label: 'Fake' })]]),
          },
        ),
      ).toEqual({
        repo: 'app-repo',
        branch: 'main',
        folder: '~/dev/app',
        worktrees: [],
        harness: 'fake',
        harnessLabel: 'Fake',
        modelEffort: null,
        ...expected,
      });
    },
  );
});

describe('Session part', () => {
  beforeEach(() => installFakeDom((name, value) => vi.stubGlobal(name, value)));
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('build_BranchChanges_BranchUpdatesInTheSameHeader', () => {
    const { source, change, listeners } = fakeSource(factsWithBranch('main'));
    const { parent, part } = partOver(source);

    const built = part.build(asHtml(parent), 'row-1', NO_SECTION);
    const headerBefore = findAll(parent, 'chat-session-header')[0];
    change(factsWithBranch('feature'));

    expect(findAll(parent, 'chat-session-header')[0]).toBe(headerBefore);
    expect(findAll(parent, 'chat-session-branch-name')[0].textContent).toBe(
      'feature',
    );

    built.dispose?.();

    expect(listeners.size).toBe(0);
    expect(parent.children).toEqual([]);
  });

  it.each<{
    case: string;
    update: (() => void) | undefined;
    drawnBy: string;
  }>([
    {
      case: 'Throws_DrawsTheNewFactsWithDefault',
      update: () => {
        throw new Error('update failed');
      },
      drawnBy: 'default',
    },
    {
      case: 'Missing_DrawsTheNewFactsWithTheSameLayout',
      update: undefined,
      drawnBy: 'user',
    },
  ])('build_LayoutUpdate$case', ({ update, drawnBy }) => {
    const { source, change } = fakeSource(factsWithBranch('main'));
    const { layouts, parent, part } = partOver(source);
    const userLayout: ChatLayout = {
      sessionFacts(at, input, kit) {
        const view = defaultLayout.sessionFacts(at, input, kit);
        return { element: view.element, update };
      },
    };
    layouts.set({
      user: 'user',
      layouts: new Map([
        ['user', userLayout],
        ['default', defaultLayout],
      ]),
    });

    part.build(asHtml(parent), 'row-1', NO_SECTION);
    const drawnFirst = parent.children[0];
    change(factsWithBranch('feature'));

    expect(parent.children).toHaveLength(1);
    expect(parent.children[0]).not.toBe(drawnFirst);
    expect(parent.children[0].dataset.layout).toBe(drawnBy);
    expect(findAll(parent, 'chat-session-branch-name')[0].textContent).toBe(
      'feature',
    );
  });

  it.each([
    { case: 'every step disposes', refusesUnlisten: false },
    { case: 'the source subscription throws', refusesUnlisten: true },
  ])('dispose removes the drawn facts when $case', ({ refusesUnlisten }) => {
    const { source } = fakeSource(factsWithBranch('main'), refusesUnlisten);
    const { parent, part } = partOver(source);
    const built = part.build(asHtml(parent), 'row-1', NO_SECTION);

    const dispose = () => built.dispose?.();

    if (refusesUnlisten) {
      expect(dispose).toThrow('listener refused');
    } else {
      dispose();
    }
    expect(parent.children).toEqual([]);
  });

  // Breaks if Answers forms leaves the hub header, two sources' tags swap
  // order, an equal tag draws the header again, a tag set before the hub
  // is lost, or a tag outlives its row's leaving.
  it.each<{
    case: string;
    steps: HeaderStep[];
    expected: { tags: string[]; keepsTheDrawnTags: boolean };
  }>([
    {
      case: 'set shows',
      steps: ['build', ['managers.answers', ANSWERS]],
      expected: {
        tags: ['Claude Code', 'Answers forms'],
        keepsTheDrawnTags: false,
      },
    },
    {
      case: 'null removes',
      steps: [
        'build',
        ['managers.answers', ANSWERS],
        ['managers.answers', null],
      ],
      expected: { tags: ['Claude Code'], keepsTheDrawnTags: false },
    },
    {
      case: 'first-set order kept',
      steps: [
        'build',
        ['b', DRAFT],
        ['a', ANSWERS],
        ['b', null],
        ['b', REVIEW],
      ],
      expected: {
        tags: ['Claude Code', 'Review', 'Answers forms'],
        keepsTheDrawnTags: false,
      },
    },
    {
      case: 'equal tag draws nothing new',
      steps: [
        'build',
        ['managers.answers', ANSWERS],
        ['managers.answers', { ...ANSWERS }],
      ],
      expected: {
        tags: ['Claude Code', 'Answers forms'],
        keepsTheDrawnTags: true,
      },
    },
    {
      case: 'set before the hub exists shows once it does',
      steps: [['managers.answers', ANSWERS], 'build'],
      expected: {
        tags: ['Claude Code', 'Answers forms'],
        keepsTheDrawnTags: false,
      },
    },
    {
      case: 'the row leaves and its id comes back with no tag',
      steps: [['managers.answers', ANSWERS], 'forget', 'build'],
      expected: { tags: ['Claude Code'], keepsTheDrawnTags: false },
    },
  ])('headerTags ($case)', ({ steps, expected }) => {
    const { source } = fakeSource(factsWithBranch('main'));
    const { parent, part, setHeaderTag, forget } = partOver(source);
    const run = (step: HeaderStep) => {
      if (step === 'build') {
        part.build(asHtml(parent), 'row-1', NO_SECTION);
      } else if (step === 'forget') {
        forget('row-1');
      } else {
        setHeaderTag('row-1', ...step);
      }
    };
    for (const step of steps.slice(0, -1)) {
      run(step);
    }
    const before = headerTagNodes(parent);

    run(steps[steps.length - 1]);

    const after = headerTagNodes(parent);
    expect({
      tags: after.map((tag) => tag.textContent),
      keepsTheDrawnTags:
        before.length > 0 && before.every((node, i) => after[i] === node),
    }).toEqual(expected);
  });

  it('build_NoSource_DrawsNothing', () => {
    const { parent, part } = partOver(null);

    const built = part.build(asHtml(parent), 'row-1', NO_SECTION);

    expect(parent.children).toEqual([]);
    expect(built.dispose).toBeUndefined();
  });
});
