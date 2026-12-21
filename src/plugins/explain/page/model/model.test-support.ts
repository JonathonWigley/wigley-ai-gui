import type { ParseResult } from './parse-result';
import type { Diagram } from './shared';

// A block's body as an agent writes it, which a test changes freely.
export type RawBody = Record<string, any>;

// A change to a valid body making one fault, or a function returning the value
// written in its place; a returned string is the block's source as is.
export type Fault = (body: RawBody) => unknown;

// The source of `build()`'s body after `fault`.
export function faultedSource(build: () => RawBody, fault: Fault): string {
  const body = build();
  const replaced = fault(body);
  if (typeof replaced === 'string') {
    return replaced;
  }
  return JSON.stringify(replaced === undefined ? body : replaced);
}

// The sorted error paths of `result`; none when it read clean.
export function errorPaths(result: ParseResult<unknown>): string[] {
  return result.ok ? [] : result.errors.map(({ path }) => path).toSorted();
}

// A diagram with every field, its texts in both forms.
export function validDiagram(): RawBody {
  return {
    boxes: [
      {
        id: 'skill',
        label: 'feature skill',
        sub: { text: 'skill', tag: 'guessed' },
        row: 1,
        col: 0,
        kind: 'same',
      },
      {
        id: 'cfg',
        label: { text: 'auri.json', tag: 'not stated' },
        sub: 'per plugin',
        row: 0,
        col: 2,
        kind: 'new',
      },
    ],
    arrows: [
      {
        from: 'skill',
        to: 'cfg',
        label: 'reads its binding',
        kind: 'new',
      },
      { from: 'cfg', to: 'skill', label: 'answers', kind: 'removed' },
    ],
  };
}

// The model `validDiagram()` reads into.
export function validDiagramModel(): Diagram {
  return {
    boxes: [
      {
        id: 'skill',
        label: { text: 'feature skill', tag: null },
        sub: { text: 'skill', tag: 'guessed' },
        row: 1,
        col: 0,
        kind: 'same',
      },
      {
        id: 'cfg',
        label: { text: 'auri.json', tag: 'not stated' },
        sub: { text: 'per plugin', tag: null },
        row: 0,
        col: 2,
        kind: 'new',
      },
    ],
    arrows: [
      {
        from: 'skill',
        to: 'cfg',
        label: { text: 'reads its binding', tag: null },
        kind: 'new',
      },
      {
        from: 'cfg',
        to: 'skill',
        label: { text: 'answers', tag: null },
        kind: 'removed',
      },
    ],
  };
}

// A decision lens with every field: a take-theirs option drawn as a diagram,
// recommended, and a lift-default option drawn as an image.
export function validLens(): RawBody {
  return {
    eyebrow: 'Architecture · app',
    title: { text: 'Where a binding lives', tag: 'guessed' },
    problem: 'Two homes hold one binding',
    why: 'The first plugin wrote its own',
    owners: [
      { who: 'Sam', owns: 'the IAM variable' },
      { who: 'Ana', owns: { text: 'the weekly cap', tag: 'not stated' } },
    ],
    constraints: [
      { text: 'One file per plugin', source: 'the loader' },
      { text: 'No network at load', source: 'the sandbox' },
    ],
    defaults: [
      { text: 'Five a week', source: "the agent's pick" },
      { text: 'Two retries', source: 'Ana' },
    ],
    today: {
      summary: 'Each skill names its own file',
      diagram: validDiagram(),
      caption: 'Today',
    },
    options: [
      {
        title: "Sam's version",
        summary: 'Adopt the PR',
        gets: ['One home', 'Less code'],
        costs: ['A migration', 'A review'],
        why: 'It is already written',
        recommended: true,
        kind: 'take-theirs',
        diagram: validDiagram(),
        caption: 'After',
        changes: [
          { setting: 'weekly cap', before: '5', after: '7', reset: false },
          { setting: 'retries', before: '2', after: '3' },
        ],
      },
      {
        title: 'Lift the weekly cap',
        summary: 'Keep the plan, raise the cap',
        gets: ['No migration', 'Fast'],
        costs: ['More runs', 'More cost'],
        why: 'The cap is a pick',
        kind: 'lift-default',
        image: '/abs/settings-after.png',
        caption: { text: 'Settings after', tag: 'unchecked' },
        changes: [
          { setting: 'weekly cap', before: '5', after: 'default', reset: true },
          { setting: 'window', before: '7d', after: '14d', reset: false },
        ],
      },
    ],
    sources: [
      { label: 'design', path: 'docs/design.md' },
      { label: { text: 'the chat', tag: 'unchecked' } },
    ],
    asOf: '2026-12-01',
  };
}

// A proposal compare with every field; only the first proposal has a diagram.
export function validCompare(): RawBody {
  return {
    eyebrow: 'Infra · sign-in',
    title: "Sam's PR against this run's change",
    summary: { text: 'They differ on who signs in', tag: 'guessed' },
    proposals: [
      {
        id: 'sam',
        who: 'Sam',
        label: 'PR #1',
        source: 'the PR',
        diagram: validDiagram(),
      },
      { id: 'run', who: 'agent', label: 'this run', source: 'the diff' },
    ],
    stages: [
      {
        name: 'Who signs in',
        cells: {
          sam: 'the host',
          run: { text: 'each session', tag: 'unchecked' },
        },
        verdict: 'clash',
        note: 'The host serializes',
      },
      {
        name: 'Token store',
        cells: { sam: 'keychain', run: 'keychain' },
        verdict: 'agree',
        note: 'Same store',
      },
    ],
    sources: [{ label: 'PR', path: 'https://example.com/pr/1' }],
    asOf: '2026-11-30',
  };
}

// A mechanism walkthrough with every field: a self step in the second
// scenario, and holds on both parts.
export function validWalk(): RawBody {
  return {
    eyebrow: 'How it works · session host',
    title: 'Two sessions sign in at once',
    summary: 'The host takes a lock',
    parts: [
      { id: 'a', label: 'Session A' },
      { id: 'host', label: { text: 'Session host', tag: 'guessed' } },
    ],
    scenarios: [
      {
        name: 'Both at once',
        steps: [
          {
            from: 'a',
            to: 'host',
            message: 'sign in',
            note: 'A asks first',
            holds: [
              { part: 'host', label: 'lock' },
              { part: 'a', label: 'wait' },
            ],
          },
          {
            from: 'host',
            to: 'a',
            message: 'token',
            note: 'The host answers',
            holds: [{ part: 'host', label: 'lock' }],
          },
        ],
      },
      {
        name: 'One alone',
        steps: [
          {
            from: 'host',
            to: 'host',
            message: 'refresh',
            note: 'Inside the host',
            holds: [{ part: 'a', label: { text: 'token', tag: 'unchecked' } }],
          },
          { from: 'host', to: 'a', message: 'done', note: 'Released' },
        ],
      },
    ],
    sources: [{ label: 'host.ts' }],
    asOf: '2026-12-01',
  };
}

// A change tour with every field: a changed stop and a removed one.
export function validTour(): RawBody {
  return {
    title: 'Save dialog scrim fix',
    why: { text: 'The scrim hid the dialog', tag: 'not stated' },
    what: 'Moves the scrim under the dialog',
    repo: '/abs/path/to/clone',
    branch: 'main',
    base: 'a1b2c3d',
    commit: '3F2A91C0',
    at: '2026-12-01T14:05:00Z',
    stops: [
      {
        path: 'src/ui/SaveDialog.cs',
        lines: '120-148',
        title: 'The scrim',
        note: 'Drawn first now',
        kind: 'changed',
      },
      {
        path: 'src/ui/Scrim.cs',
        lines: '7-7',
        title: 'Old order',
        note: { text: 'Gone', tag: 'guessed' },
        kind: 'removed',
      },
    ],
  };
}
