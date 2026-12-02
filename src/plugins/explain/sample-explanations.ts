import type { TourStatusRequest } from './contract';

// A tour stamp git cannot reach, so the tour draws its unreachable header.
const UNREACHABLE_TOUR: TourStatusRequest = {
  repo: '/nonexistent/explain-preview',
  branch: 'main',
  base: '0000000',
  commit: '1111111',
};

const AS_OF = '2026-12-01';

const FENCE = '```';

// A markdown message holding one sample of each explain format, in the order
// lens, compare, walk, tour. The tour is stamped `tour`, or a stamp git cannot
// reach when null; the lens's lift-default option shows the image at
// `imagePath`, or a diagram when null.
export function explainSampleMarkdown(
  tour: TourStatusRequest | null,
  imagePath: string | null,
): string {
  return [
    SAMPLE_INTRO,
    block('explain-lens', sampleLens(imagePath)),
    block('explain-compare', sampleCompare()),
    block('explain-walk', sampleWalk()),
    block('explain-tour', sampleTour(tour ?? UNREACHABLE_TOUR)),
  ].join('\n\n');
}

// The self-test's message: the compare, walk and tour samples, then a short
// lens last. A chat pinned to its bottom shows the last block nearest the
// composer, and the short lens fits the self-test's window whole, so its tab
// strip shows where a click can reach it; the full lens is taller than the
// window and its strip scrolls out of sight above.
export function explainSelfTestMarkdown(): string {
  return [
    SAMPLE_INTRO,
    block('explain-compare', sampleCompare()),
    block('explain-walk', sampleWalk()),
    block('explain-tour', sampleTour(UNREACHABLE_TOUR)),
    block('explain-lens', shortLens()),
  ].join('\n\n');
}

const SAMPLE_INTRO =
  'One sample of each explanation format: a decision lens, a proposal compare, a mechanism walkthrough and a change tour.';

function block(language: string, body: object): string {
  return `${FENCE}${language}\n${JSON.stringify(body, null, 2)}\n${FENCE}`;
}

function sampleLens(imagePath: string | null): object {
  const liftedVisual =
    imagePath === null
      ? {
          diagram: {
            boxes: [
              { id: 'chat', label: 'chat', row: 0, col: 0, kind: 'same' },
              {
                id: 'host',
                label: 'session host',
                sub: 'no project cap',
                row: 0,
                col: 1,
                kind: 'changed',
              },
            ],
            arrows: [{ from: 'chat', to: 'host', label: 'starts sessions' }],
          },
        }
      : { image: imagePath };
  return {
    eyebrow: 'Sample · sessions',
    title: 'Where the cap on running sessions lives',
    problem: {
      text: 'A project can start more sessions than the machine runs well.',
      tag: 'guessed',
    },
    why: 'The session host caps sessions across every project, and chat caps none per project.',
    owners: [
      { who: 'Platform team', owns: 'the session host and its cap' },
      { who: 'agent', owns: 'the chat plugin' },
    ],
    constraints: [
      {
        text: {
          text: 'The host runs at most eight sessions',
          tag: 'unchecked',
        },
        source: 'the session host config',
      },
    ],
    defaults: [{ text: 'Five sessions a project', source: "the agent's pick" }],
    today: {
      summary:
        'Chat starts every session it is asked to, until the host refuses.',
      diagram: {
        boxes: [
          { id: 'chat', label: 'chat', row: 0, col: 0, kind: 'same' },
          { id: 'host', label: 'session host', row: 0, col: 1, kind: 'same' },
        ],
        arrows: [{ from: 'chat', to: 'host', label: 'starts sessions' }],
      },
    },
    options: [
      {
        title: 'Cap per project in chat',
        summary: 'Chat counts each project and stops at its cap.',
        gets: ['One project cannot starve the others'],
        costs: ['A second cap to keep beside the host'],
        why: 'It fixes the starving project without touching the host.',
        recommended: true,
        diagram: {
          boxes: [
            { id: 'chat', label: 'chat', row: 0, col: 0, kind: 'same' },
            {
              id: 'cap',
              label: 'project cap',
              sub: 'five a project',
              row: 0,
              col: 1,
              kind: 'new',
            },
            { id: 'host', label: 'session host', row: 0, col: 2, kind: 'same' },
          ],
          arrows: [
            { from: 'chat', to: 'cap', label: 'asks', kind: 'new' },
            { from: 'cap', to: 'host', label: 'starts sessions' },
          ],
        },
        caption: 'The cap sits between chat and the host.',
      },
      {
        title: "Use the host's cap",
        summary: 'Leave chat as it is and let the host refuse.',
        gets: ['Nothing new to keep'],
        costs: ['One project can still take every slot'],
        why: 'The host team already owns a cap.',
        kind: 'take-theirs',
        diagram: {
          boxes: [
            { id: 'chat', label: 'chat', row: 0, col: 0, kind: 'same' },
            {
              id: 'host',
              label: 'session host',
              row: 0,
              col: 1,
              kind: 'theirs',
            },
          ],
          arrows: [{ from: 'chat', to: 'host', label: 'starts sessions' }],
        },
      },
      {
        title: 'Lift the project cap',
        summary: 'Cap per project, with the cap put back to its default.',
        gets: ['No cap to tune per project'],
        costs: ['The host cap is the only limit again'],
        why: 'Five a project was a guess.',
        kind: 'lift-default',
        ...liftedVisual,
        caption: 'The settings after the approval.',
        changes: [
          {
            setting: 'sessions.projectCap',
            before: '5',
            after: 'default',
            reset: true,
          },
          { setting: 'sessions.warnAtCap', before: 'off', after: 'on' },
        ],
      },
    ],
    sources: [
      {
        label: 'The sessions design',
        path: 'docs/features/sessions/design.md',
      },
    ],
    asOf: AS_OF,
  };
}

// A lens with only what its tabs need: no owners, facts or sources, a today
// tab with no visual, and two options with a one-box diagram each.
function shortLens(): object {
  return {
    eyebrow: 'Sample · sessions',
    title: 'Where the cap on running sessions lives',
    problem: 'A project can start more sessions than the machine runs well.',
    why: 'Chat caps no sessions per project.',
    today: { summary: 'Chat starts every session it is asked to.' },
    options: [
      {
        title: 'Cap per project in chat',
        summary: 'Chat counts each project and stops at its cap.',
        gets: [],
        costs: [],
        why: 'It fixes the starving project without touching the host.',
        recommended: true,
        diagram: oneBox('cap', 'project cap', 'new'),
      },
      {
        title: "Use the host's cap",
        summary: 'Leave chat as it is and let the host refuse.',
        gets: ['Nothing new to keep'],
        costs: ['One project can still take every slot'],
        why: 'The host already caps sessions.',
        diagram: oneBox('host', 'session host', 'same'),
      },
    ],
    sources: [],
    asOf: AS_OF,
  };
}

function oneBox(id: string, label: string, kind: string): object {
  return { boxes: [{ id, label, row: 0, col: 0, kind }], arrows: [] };
}

function sampleCompare(): object {
  return {
    eyebrow: 'Sample · sign-in',
    title: "The Platform team's change against this run's",
    summary:
      'Both sign the user in once; they disagree on who keeps the token.',
    proposals: [
      {
        id: 'team',
        who: 'Platform team',
        label: 'their pull request',
        source: 'the team branch',
      },
      {
        id: 'run',
        who: 'agent',
        label: 'this run',
        source: 'the working tree',
        diagram: {
          boxes: [
            { id: 'page', label: 'page', row: 0, col: 0, kind: 'same' },
            {
              id: 'main',
              label: 'main',
              sub: 'keeps the token',
              row: 0,
              col: 1,
              kind: 'new',
            },
          ],
          arrows: [
            { from: 'page', to: 'main', label: 'asks to sign in', kind: 'new' },
          ],
        },
      },
    ],
    stages: [
      {
        name: 'Who signs in',
        cells: { team: 'The page', run: 'The page' },
        verdict: 'agree',
      },
      {
        name: 'Who keeps the token',
        cells: { team: 'The page', run: 'Main' },
        verdict: 'clash',
        note: 'A page reload loses a token the page keeps.',
      },
      {
        name: 'Refresh',
        cells: { team: 'Not covered', run: 'Main refreshes before expiry' },
        verdict: 'only-one',
      },
    ],
    sources: [],
    asOf: AS_OF,
  };
}

function sampleWalk(): object {
  return {
    eyebrow: 'Sample · session host',
    title: 'What happens when two sessions start at once',
    summary: 'The host takes a lock, so the second start waits for the first.',
    parts: [
      { id: 'a', label: 'Session A' },
      { id: 'b', label: 'Session B' },
      { id: 'host', label: 'Session host' },
    ],
    scenarios: [
      {
        name: 'Both at once',
        steps: [
          {
            from: 'a',
            to: 'host',
            message: 'start',
            note: 'The host takes the start lock for A.',
            holds: [{ part: 'host', label: 'start lock' }],
          },
          {
            from: 'b',
            to: 'host',
            message: 'start',
            note: 'B waits: the lock is held.',
          },
          {
            from: 'host',
            to: 'a',
            message: 'started',
            note: 'A is up; the host hands the lock to B.',
          },
        ],
      },
      {
        name: 'One at a time',
        steps: [
          {
            from: 'a',
            to: 'host',
            message: 'start',
            note: 'No one holds the lock, so A starts at once.',
          },
          {
            from: 'host',
            to: 'host',
            message: 'count sessions',
            note: 'The host counts A against its cap.',
          },
        ],
      },
    ],
    sources: [],
    asOf: AS_OF,
  };
}

function sampleTour(stamp: TourStatusRequest): object {
  return {
    title: 'The explain plugin',
    why: 'Agents explain a situation as data the app draws.',
    what: 'The plugin reads four fenced blocks and draws each through its layout.',
    repo: stamp.repo,
    branch: stamp.branch,
    base: stamp.base,
    commit: stamp.commit,
    at: `${AS_OF}T12:00:00Z`,
    stops: [
      {
        path: 'package.json',
        lines: '1-12',
        title: 'The app',
        note: 'Where the app names itself.',
        kind: 'changed',
      },
      {
        path: 'src/plugins/explain/contract.ts',
        lines: '1-20',
        title: 'The git reads',
        note: 'What the page asks main about a tour.',
        kind: 'new',
      },
      {
        path: 'src/plugins/explain/manifest.ts',
        lines: '1-15',
        title: 'The manifest',
        note: 'The plugin as the app sees it.',
        kind: 'changed',
      },
    ],
  };
}
