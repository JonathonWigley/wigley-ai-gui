import { describe, expect, it } from 'vitest';
import {
  errorPaths,
  type Fault,
  faultedSource,
  validTour,
} from './model.test-support';
import type { ExplainText, TextTag } from './shared';
import { parseTour } from './tour';

const text = (value: string, tag: TextTag | null = null): ExplainText => ({
  text: value,
  tag,
});

describe('parseTour', () => {
  it.each([
    {
      given: 'the full builder',
      body: validTour(),
      expected: {
        title: text('Save dialog scrim fix'),
        why: text('The scrim hid the dialog', 'not stated'),
        what: text('Moves the scrim under the dialog'),
        repo: '/abs/path/to/clone',
        branch: 'main',
        base: 'a1b2c3d',
        commit: '3F2A91C0',
        at: '2026-12-01T14:05:00Z',
        stops: [
          {
            path: 'src/ui/SaveDialog.cs',
            start: 120,
            end: 148,
            title: text('The scrim'),
            note: text('Drawn first now'),
            kind: 'changed',
          },
          {
            path: 'src/ui/Scrim.cs',
            start: 7,
            end: 7,
            title: text('Old order'),
            note: text('Gone', 'guessed'),
            kind: 'removed',
          },
        ],
      },
    },
    {
      // A tour has no optional field: the fewest stops, every text a string.
      given: 'a minimal body',
      body: {
        title: 't',
        why: 'y',
        what: 'w',
        repo: '/r',
        branch: 'feature/x',
        base: 'abcd',
        commit: 'ef01',
        at: '2026-12-01T09:30+02:00',
        stops: [
          { path: 'a.ts', lines: '1-2', title: 's', note: 'n', kind: 'new' },
        ],
      },
      expected: {
        title: text('t'),
        why: text('y'),
        what: text('w'),
        repo: '/r',
        branch: 'feature/x',
        base: 'abcd',
        commit: 'ef01',
        at: '2026-12-01T09:30+02:00',
        stops: [
          {
            path: 'a.ts',
            start: 1,
            end: 2,
            title: text('s'),
            note: text('n'),
            kind: 'new',
          },
        ],
      },
    },
  ])(
    'parseTour_ValidBody_NormalizedModel given $given',
    ({ body, expected }) => {
      expect(parseTour(JSON.stringify(body))).toEqual({
        ok: true,
        model: expected,
      });
    },
  );

  it.each<{ case: string; paths: string[]; fault: Fault }>([
    {
      case: 'relative repo',
      paths: ['repo'],
      fault: (t) => {
        t.repo = 'dev/r';
      },
    },
    {
      case: 'Windows repo',
      paths: [],
      fault: (t) => {
        t.repo = 'C:\\dev\\r';
      },
    },
    {
      case: 'UNC repo',
      paths: [],
      fault: (t) => {
        t.repo = '\\\\server\\share\\r';
      },
    },
    {
      case: 'commit "HEAD"',
      paths: ['commit'],
      fault: (t) => {
        t.commit = 'HEAD';
      },
    },
    {
      case: 'base of 3 hex characters',
      paths: ['base'],
      fault: (t) => {
        t.base = 'a1b';
      },
    },
    {
      case: 'at "yesterday"',
      paths: ['at'],
      fault: (t) => {
        t.at = 'yesterday';
      },
    },
    {
      case: 'no stops',
      paths: ['stops'],
      fault: (t) => {
        t.stops = [];
      },
    },
    {
      case: 'lines "148-120"',
      paths: ['stops[0].lines'],
      fault: (t) => {
        t.stops[0].lines = '148-120';
      },
    },
    {
      case: 'lines "0-4"',
      paths: ['stops[1].lines'],
      fault: (t) => {
        t.stops[1].lines = '0-4';
      },
    },
    {
      case: 'lines "120"',
      paths: ['stops[0].lines'],
      fault: (t) => {
        t.stops[0].lines = '120';
      },
    },
    {
      case: 'absolute stop path',
      paths: ['stops[1].path'],
      fault: (t) => {
        t.stops[1].path = '/abs/src/ui/Scrim.cs';
      },
    },
    {
      case: 'stop kind moved',
      paths: ['stops[0].kind'],
      fault: (t) => {
        t.stops[0].kind = 'moved';
      },
    },
    {
      case: 'asOf present',
      paths: ['asOf'],
      fault: (t) => {
        t.asOf = '2026-12-01';
      },
    },
    {
      case: 'two faults in separate fields',
      paths: ['branch', 'stops[1].title'],
      fault: (t) => {
        t.branch = '';
        delete t.stops[1].title;
      },
    },
  ])('parseTour rejects $case', ({ paths, fault }) => {
    const result = parseTour(faultedSource(validTour, fault));

    expect(errorPaths(result)).toEqual(paths);
  });
});
