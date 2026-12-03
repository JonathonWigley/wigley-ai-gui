import { describe, expect, it } from 'vitest';
import type { MainItemKind, MarkdownImage } from '../contract';
import { useBuiltInFindingOrigins } from '../finding-origins.test-support';
import { markdownImages } from './images';
import { findingKind } from './kinds/finding/finding-format';
import { noticeKind } from './kinds/notice/notice-format';
import { questionKind } from './kinds/question/question-format';

useBuiltInFindingOrigins();

const HOME = '/home/u';

function render(path: string, alt = 'shot'): MarkdownImage {
  return { path, alt, isReference: false };
}

function reference(path: string, alt: string): MarkdownImage {
  return { path, alt, isReference: true };
}

describe('markdownImages', () => {
  it.each<{
    case: string;
    text: string;
    homeDir?: string | null;
    images: MarkdownImage[];
  }>([
    {
      case: 'plain markdown path',
      text: 'See ![shot](/shots/whole.png) here.',
      images: [render('/shots/whole.png')],
    },
    {
      case: 'angled path holding a space',
      text: '![shot](</shots/my crop.png>)',
      images: [render('/shots/my crop.png')],
    },
    {
      case: 'markdown with a title',
      text: '![shot](/shots/whole.png "The whole screen")',
      images: [render('/shots/whole.png')],
    },
    {
      case: '<img> with src before alt',
      text: '<img src="/shots/a.png" alt="shot">',
      images: [render('/shots/a.png')],
    },
    {
      case: '<img> with alt before src',
      text: '<img alt="shot" width="40" src="/shots/b.png">',
      images: [render('/shots/b.png')],
    },
    {
      case: '<img> with single quotes',
      text: "<img src='/shots/c.png' alt='shot'>",
      images: [render('/shots/c.png')],
    },
    {
      case: '<img> with no alt',
      text: '<img src="/shots/d.png">',
      images: [render('/shots/d.png', '')],
    },
    {
      case: 'upper-case <IMG',
      text: '<IMG SRC="/shots/e.png" ALT="shot">',
      images: [render('/shots/e.png')],
    },
    {
      case: 'a relative path dropped',
      text: '![shot](shots/whole.png)',
      images: [],
    },
    {
      case: 'an https: URL dropped',
      text: '![shot](https://example.com/whole.png)',
      images: [],
    },
    {
      case: 'a data: URL dropped',
      text: '<img src="data:image/png;base64,AAAA" alt="shot">',
      images: [],
    },
    {
      case: '~/x.png with a home, expanded',
      text: '![shot](~/out/x.png)',
      images: [render('/home/u/out/x.png')],
    },
    {
      case: '~/x.png with no home, kept as written',
      text: '![shot](~/out/x.png)',
      homeDir: null,
      images: [render('~/out/x.png')],
    },
    {
      case: '~user/x.png dropped',
      text: '![shot](~user/x.png)',
      images: [],
    },
    {
      case: 'markdown and <img> interleaved, in text order',
      text:
        '<img src="/shots/1.png" alt="one"> then ![two](/shots/2.png) ' +
        "then <img alt='three' src='/shots/3.png'>",
      images: [
        render('/shots/1.png', 'one'),
        render('/shots/2.png', 'two'),
        render('/shots/3.png', 'three'),
      ],
    },
    {
      case: 'alt Reference',
      text: '![Reference](/refs/a.png)',
      images: [reference('/refs/a.png', 'Reference')],
    },
    {
      case: 'alt " mock-up"',
      text: '![ mock-up](/refs/b.png)',
      images: [reference('/refs/b.png', ' mock-up')],
    },
    {
      case: 'alt MOCK',
      text: '<img src="/refs/c.png" alt="MOCK">',
      images: [reference('/refs/c.png', 'MOCK')],
    },
    {
      case: 'alt render',
      text: '![render](/shots/f.png)',
      images: [render('/shots/f.png', 'render')],
    },
    {
      case: 'alt empty',
      text: '![](/shots/g.png)',
      images: [render('/shots/g.png', '')],
    },
  ])(
    'markdownImages_ReadsImagesLikeLooksPy: $case',
    ({ text, homeDir, images }) => {
      expect(
        markdownImages(text, homeDir === undefined ? HOME : homeDir),
      ).toEqual(images);
    },
  );
});

// An image whose file name says which field shows it.
function image(field: string): string {
  return `![shot](/fields/${field}.png)`;
}

describe('MainItemKind.images', () => {
  it.each<{
    kind: MainItemKind;
    raw: Record<string, unknown>;
    fields: string[];
  }>([
    {
      kind: questionKind,
      raw: {
        title: `Look ${image('title')}`,
        summary: `Sign this off? ${image('summary')}`,
        context: `The render: ${image('context')}`,
        choices: [`Sign off ${image('choice')}`, 'Send back'],
        recommend: 1,
        rationale: `It matches. ${image('rationale')}`,
      },
      fields: ['summary', 'context'],
    },
    {
      kind: findingKind,
      raw: {
        title: `Stale cache ${image('title')}`,
        origin: 'caused',
        severity: 'important',
        impact: `Users see stale data. ${image('impact')}`,
        finding: `The cache keeps entries. ${image('finding')}`,
        proof: `- \`cache.ts:40\` ${image('proof')}`,
        choices: [
          { text: `Fix it now ${image('choice')}`, reason: 'One line.' },
          { text: 'Keep the cache', reason: 'Reloads are rare.' },
        ],
        recommend: 1,
        recommend_action: 'fix_now',
      },
      fields: ['finding'],
    },
    {
      kind: noticeKind,
      raw: {
        title: `Renamed the helper ${image('title')}`,
        context: `:::changes\n~ renamed ${image('context')}\n:::`,
      },
      fields: ['context'],
    },
  ])(
    'kindImages_ScanTheFieldsLooksPyScans: $kind.noun',
    ({ kind, raw, fields }) => {
      const item = kind.parse(raw, {
        at: 'item',
        kind: kind.spec.id,
        number: 1,
      });

      expect(kind.images?.(item, HOME)).toEqual(
        fields.map((field) => render(`/fields/${field}.png`)),
      );
    },
  );
});
