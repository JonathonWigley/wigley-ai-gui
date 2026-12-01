import { describe, expect, it } from 'vitest';
import { parseCompare } from './compare';
import {
  errorPaths,
  type Fault,
  faultedSource,
  validCompare,
  validDiagramModel,
} from './model.test-support';
import type { ExplainText, TextTag } from './shared';

const text = (value: string, tag: TextTag | null = null): ExplainText => ({
  text: value,
  tag,
});

describe('parseCompare', () => {
  it.each([
    {
      given: 'the full builder',
      body: validCompare(),
      expected: {
        eyebrow: text('Infra · sign-in'),
        title: text("Sam's PR against this run's change"),
        summary: text('They differ on who signs in', 'guessed'),
        proposals: [
          {
            id: 'sam',
            who: text('Sam'),
            label: text('PR #1'),
            source: text('the PR'),
            diagram: validDiagramModel(),
          },
          {
            id: 'run',
            who: text('agent'),
            label: text('this run'),
            source: text('the diff'),
            diagram: null,
          },
        ],
        stages: [
          {
            name: text('Who signs in'),
            cells: {
              sam: text('the host'),
              run: text('each session', 'unchecked'),
            },
            verdict: 'clash',
            note: text('The host serializes'),
          },
          {
            name: text('Token store'),
            cells: { sam: text('keychain'), run: text('keychain') },
            verdict: 'agree',
            note: text('Same store'),
          },
        ],
        sources: [{ label: text('PR'), path: 'https://example.com/pr/1' }],
        asOf: '2026-11-30',
      },
    },
    {
      given: 'a minimal body',
      body: {
        eyebrow: 'e',
        title: 't',
        summary: 's',
        proposals: [
          { id: 'x', who: 'X', label: 'lx', source: 'sx' },
          { id: 'y', who: 'Y', label: 'ly', source: 'sy' },
        ],
        stages: [
          { name: 'n', cells: { x: 'cx', y: 'cy' }, verdict: 'only-one' },
        ],
        sources: [],
        asOf: '2026-02-03',
      },
      expected: {
        eyebrow: text('e'),
        title: text('t'),
        summary: text('s'),
        proposals: [
          {
            id: 'x',
            who: text('X'),
            label: text('lx'),
            source: text('sx'),
            diagram: null,
          },
          {
            id: 'y',
            who: text('Y'),
            label: text('ly'),
            source: text('sy'),
            diagram: null,
          },
        ],
        stages: [
          {
            name: text('n'),
            cells: { x: text('cx'), y: text('cy') },
            verdict: 'only-one',
            note: null,
          },
        ],
        sources: [],
        asOf: '2026-02-03',
      },
    },
  ])(
    'parseCompare_ValidBody_NormalizedModel given $given',
    ({ body, expected }) => {
      expect(parseCompare(JSON.stringify(body))).toEqual({
        ok: true,
        model: expected,
      });
    },
  );

  it.each<{ case: string; paths: string[]; fault: Fault }>([
    {
      // Every cell keyed by the dropped id is unknown, but only the
      // proposals' own error shows.
      case: 'one proposal',
      paths: ['proposals'],
      fault: (c) => {
        c.proposals.splice(1, 1);
      },
    },
    {
      // The proposals read with an error, so no stage's cells are checked
      // against them.
      case: 'repeated proposal id',
      paths: ['proposals[1].id'],
      fault: (c) => {
        c.proposals[1].id = c.proposals[0].id;
      },
    },
    {
      case: 'no stages',
      paths: ['stages'],
      fault: (c) => {
        c.stages = [];
      },
    },
    {
      case: 'cell missing for a proposal',
      paths: ['stages[1].cells.run'],
      fault: (c) => {
        delete c.stages[1].cells.run;
      },
    },
    {
      case: 'cell for an unknown id',
      paths: ['stages[0].cells.bob'],
      fault: (c) => {
        c.stages[0].cells.bob = 'Bob';
      },
    },
    {
      case: 'verdict maybe',
      paths: ['stages[0].verdict'],
      fault: (c) => {
        c.stages[0].verdict = 'maybe';
      },
    },
    {
      case: 'proposal diagram with an arrow to a missing box',
      paths: ['proposals[0].diagram.arrows[0].to'],
      fault: (c) => {
        c.proposals[0].diagram.arrows[0].to = 'gone';
      },
    },
    {
      case: 'unknown root field owners',
      paths: ['owners'],
      fault: (c) => {
        c.owners = [];
      },
    },
    {
      case: 'two faults in separate fields',
      paths: ['asOf', 'stages[1].name'],
      fault: (c) => {
        c.asOf = '2026-12';
        delete c.stages[1].name;
      },
    },
  ])('parseCompare rejects $case', ({ paths, fault }) => {
    const result = parseCompare(faultedSource(validCompare, fault));

    expect(errorPaths(result)).toEqual(paths);
  });
});
