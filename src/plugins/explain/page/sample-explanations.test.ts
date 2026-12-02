import { describe, expect, it } from 'vitest';
import type { TourStatusRequest } from '../contract';
import {
  explainSampleMarkdown,
  explainSelfTestMarkdown,
} from '../sample-explanations';
import { parseCompare } from './model/compare';
import { type LensModel, parseLens } from './model/lens';
import { errorPaths } from './model/model.test-support';
import type { ParseResult } from './model/parse-result';
import { parseTour, type TourModel } from './model/tour';
import { parseWalk } from './model/walk';

const PARSERS: Record<string, (source: string) => ParseResult<unknown>> = {
  'explain-lens': parseLens,
  'explain-compare': parseCompare,
  'explain-walk': parseWalk,
  'explain-tour': parseTour,
};

const FENCED_BLOCK = /^```(\S+)\n([\s\S]*?)\n```$/gm;

// Each fenced block of `markdown`: its language and its body's parse.
function parsedBlocks(markdown: string) {
  return [...markdown.matchAll(FENCED_BLOCK)].map(([, language, body]) => ({
    language,
    result: PARSERS[language](body),
  }));
}

const STAMP: TourStatusRequest = {
  repo: '/clones/app',
  branch: 'work',
  base: 'a1b2c3d',
  commit: '3f2a91c',
};

describe('explainSampleMarkdown', () => {
  it.each([
    { name: 'no stamp, no image', tour: null, imagePath: null },
    { name: 'a stamp and an image', tour: STAMP, imagePath: '/shots/look.svg' },
  ])('sample_EveryBlock_Parses: $name', ({ tour, imagePath }) => {
    const blocks = parsedBlocks(explainSampleMarkdown(tour, imagePath));

    expect(blocks.map(({ language }) => language)).toEqual([
      'explain-lens',
      'explain-compare',
      'explain-walk',
      'explain-tour',
    ]);
    for (const { result } of blocks) {
      expect(errorPaths(result)).toEqual([]);
    }
    const lens = blocks[0].result as ParseResult<LensModel>;
    const tourModel = blocks[3].result as ParseResult<TourModel>;
    const lifted = lens.ok
      ? lens.model.options.find(({ kind }) => kind === 'lift-default')
      : undefined;
    expect(lifted?.visual.kind).toBe(imagePath === null ? 'diagram' : 'image');
    expect(tourModel.ok && tourModel.model.repo).toBe(
      tour?.repo ?? '/nonexistent/explain-preview',
    );
  });
});

describe('explainSelfTestMarkdown', () => {
  it('selfTestSample_EveryBlockParses_LensLast', () => {
    const blocks = parsedBlocks(explainSelfTestMarkdown());

    expect(blocks.map(({ language }) => language)).toEqual([
      'explain-compare',
      'explain-walk',
      'explain-tour',
      'explain-lens',
    ]);
    for (const { result } of blocks) {
      expect(errorPaths(result)).toEqual([]);
    }
  });
});
