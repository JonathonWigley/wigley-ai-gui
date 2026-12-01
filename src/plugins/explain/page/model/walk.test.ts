import { describe, expect, it } from 'vitest';
import {
  errorPaths,
  type Fault,
  faultedSource,
  validWalk,
} from './model.test-support';
import type { ExplainText, TextTag } from './shared';
import { parseWalk } from './walk';

const text = (value: string, tag: TextTag | null = null): ExplainText => ({
  text: value,
  tag,
});

describe('parseWalk', () => {
  it.each([
    {
      given: 'the full builder',
      body: validWalk(),
      expected: {
        eyebrow: text('How it works · session host'),
        title: text('Two sessions sign in at once'),
        summary: text('The host takes a lock'),
        parts: [
          { id: 'a', label: text('Session A') },
          { id: 'host', label: text('Session host', 'guessed') },
        ],
        scenarios: [
          {
            name: text('Both at once'),
            steps: [
              {
                from: 'a',
                to: 'host',
                message: text('sign in'),
                note: text('A asks first'),
                holds: [
                  { part: 'host', label: text('lock') },
                  { part: 'a', label: text('wait') },
                ],
              },
              {
                from: 'host',
                to: 'a',
                message: text('token'),
                note: text('The host answers'),
                holds: [{ part: 'host', label: text('lock') }],
              },
            ],
          },
          {
            name: text('One alone'),
            steps: [
              {
                from: 'host',
                to: 'host',
                message: text('refresh'),
                note: text('Inside the host'),
                holds: [{ part: 'a', label: text('token', 'unchecked') }],
              },
              {
                from: 'host',
                to: 'a',
                message: text('done'),
                note: text('Released'),
                holds: [],
              },
            ],
          },
        ],
        sources: [{ label: text('host.ts'), path: null }],
        asOf: '2026-12-01',
      },
    },
    {
      given: 'a minimal body',
      body: {
        eyebrow: 'e',
        title: 't',
        summary: 's',
        parts: [{ id: 'p', label: 'P' }],
        scenarios: [
          {
            name: 'n',
            steps: [{ from: 'p', to: 'p', message: 'm', note: 'o' }],
          },
        ],
        sources: [],
        asOf: '2026-03-04',
      },
      expected: {
        eyebrow: text('e'),
        title: text('t'),
        summary: text('s'),
        parts: [{ id: 'p', label: text('P') }],
        scenarios: [
          {
            name: text('n'),
            steps: [
              {
                from: 'p',
                to: 'p',
                message: text('m'),
                note: text('o'),
                holds: [],
              },
            ],
          },
        ],
        sources: [],
        asOf: '2026-03-04',
      },
    },
  ])(
    'parseWalk_ValidBody_NormalizedModel given $given',
    ({ body, expected }) => {
      expect(parseWalk(JSON.stringify(body))).toEqual({
        ok: true,
        model: expected,
      });
    },
  );

  it.each<{ case: string; paths: string[]; fault: Fault }>([
    {
      case: 'no parts',
      paths: ['parts'],
      fault: (w) => {
        w.parts = [];
      },
    },
    {
      // The parts read with an error, so the steps naming the lost id `host`
      // are not checked against them.
      case: 'repeated part id',
      paths: ['parts[1].id'],
      fault: (w) => {
        w.parts[1].id = w.parts[0].id;
      },
    },
    {
      case: 'no scenarios',
      paths: ['scenarios'],
      fault: (w) => {
        w.scenarios = [];
      },
    },
    {
      case: 'scenario with no steps',
      paths: ['scenarios[1].steps'],
      fault: (w) => {
        w.scenarios[1].steps = [];
      },
    },
    {
      case: 'step to names no part',
      paths: ['scenarios[0].steps[1].to'],
      fault: (w) => {
        w.scenarios[0].steps[1].to = 'gone';
      },
    },
    {
      case: 'step missing note',
      paths: ['scenarios[0].steps[0].note'],
      fault: (w) => {
        delete w.scenarios[0].steps[0].note;
      },
    },
    {
      case: 'hold names no part',
      paths: ['scenarios[1].steps[0].holds[0].part'],
      fault: (w) => {
        w.scenarios[1].steps[0].holds[0].part = 'gone';
      },
    },
    {
      case: 'empty holds',
      paths: ['scenarios[0].steps[0].holds'],
      fault: (w) => {
        w.scenarios[0].steps[0].holds = [];
      },
    },
    {
      case: 'two faults in separate fields',
      paths: ['parts[0].label', 'scenarios[1].name'],
      fault: (w) => {
        w.parts[0].label = 4;
        delete w.scenarios[1].name;
      },
    },
  ])('parseWalk rejects $case', ({ paths, fault }) => {
    const result = parseWalk(faultedSource(validWalk, fault));

    expect(errorPaths(result)).toEqual(paths);
  });
});
