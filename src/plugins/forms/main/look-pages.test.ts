import { describe, expect, it } from 'vitest';
import { createMemoryFiles } from '../../../shared/memory-files';
import { posixPaths } from '../../../shared/paths/posix-paths';
import { useBuiltInFindingOrigins } from '../finding-origins.test-support';
import { BUILT_IN_KINDS } from './kinds/formats';
import { createLookPages } from './look-pages';
import { roundErrorText } from './mcp-wording';
import { roundErrorOf } from '../contract';

useBuiltInFindingOrigins();

const MOCK = '<!-- Mock: grid --><p>mock</p>';
const RENDER = '<!-- Render --><p>built</p>';
const REFERENCE_IMAGE = '![Reference](/refs/shop.png)';
const RENDER_IMAGE = '![Render](/renders/shop.png)';

function block(source: string): string {
  return `\n\`\`\`html\n${source}\n\`\`\`\n`;
}

function roundOf(...contexts: string[]) {
  return {
    heading: 'Check the shop',
    overview: 'It is built.',
    questions: contexts.map((context, i) => ({
      title: `Shop ${i + 1}`,
      summary: 'Does it match?',
      context,
      choices: ['Sign off', 'Send back'],
      recommend: 1,
      rationale: 'It matches.',
      look: { sign_off: 1 },
    })),
  };
}

// The look pages over files in memory and a camera whose picture of a source is
// that source's text, cut in two when it says `tall`, and which refuses one that
// says `blank`. `taken` holds each picture's width.
async function setup(pages: Record<string, string> = {}) {
  const files = createMemoryFiles();
  for (const [path, html] of Object.entries(pages)) {
    await files.write(path, html);
  }
  const taken: number[] = [];
  const lookPages = createLookPages({
    files,
    paths: posixPaths,
    homeDir: '/home/u',
    dir: '/rounds',
    pictures: {
      take: async (source, width) => {
        taken.push(width);
        if (source.includes('blank')) {
          throw new Error('draws nothing');
        }
        const png = (part: string) =>
          new TextEncoder().encode(`${part}${source}`);
        return {
          whole: png(''),
          parts: source.includes('tall') ? [png('top '), png('bottom ')] : [],
        };
      },
    },
    widths: () => ({ reading: 600, readingBesideWide: 670, wide: 1100 }),
    kinds: () => BUILT_IN_KINDS,
  });
  // The pictures `args` take, each by its page's key, its name, its side and
  // the text its file holds; or the refusal's text.
  const take = async (
    args: unknown,
    copies: Record<string, string> = {},
  ): Promise<unknown> => {
    try {
      const pictures = await lookPages.take(args, copies);
      return await Promise.all(
        Object.values(pictures).map((page) =>
          Promise.all(
            page.map(async ({ path, alt, isReference }) => [
              alt,
              isReference,
              path.startsWith('/rounds/pages/') ? await files.read(path) : path,
            ]),
          ),
        ),
      );
    } catch (error) {
      const roundError = roundErrorOf(error);
      if (roundError === null) {
        throw error;
      }
      return roundErrorText(BUILT_IN_KINDS, roundError);
    }
  };
  return { lookPages, take, taken };
}

describe('createLookPages', () => {
  it.each([
    {
      case: 'an inline mock beside a render image',
      context: `${block(MOCK)}${RENDER_IMAGE}`,
      pictures: [[['Mock: grid', true, MOCK]]],
    },
    {
      case: 'an inline render beside a reference image',
      context: `${REFERENCE_IMAGE}${block(RENDER)}`,
      pictures: [[['Render', false, RENDER]]],
    },
    {
      case: 'two named pages, one per side',
      context: `${block('/w/mock.html')}${block('/w/render.html')}`,
      pictures: [[['Mock: grid', true, MOCK]], [['Render', false, RENDER]]],
    },
    {
      case: 'a tall page, whole and in parts',
      context: `${block('<!-- mock -->tall')}${RENDER_IMAGE}`,
      pictures: [
        [
          ['mock', true, '<!-- mock -->tall'],
          ['mock, part 1 of 2', true, 'top <!-- mock -->tall'],
          ['mock, part 2 of 2', true, 'bottom <!-- mock -->tall'],
        ],
      ],
    },
    {
      case: 'a named page holding both images, by those images',
      context: block('/w/both.html'),
      pictures: [
        [
          ['Mock', true, '/refs/a.png'],
          ['', false, '/renders/a.png'],
        ],
      ],
    },
  ])('take counts $case', async ({ context, pictures }) => {
    const { take } = await setup({
      '/w/mock.html': MOCK,
      '/w/render.html': RENDER,
      '/w/both.html':
        '<!-- Mock and render --><img alt="Mock" src="/refs/a.png"><img src="/renders/a.png">',
    });

    expect(await take(roundOf(context))).toEqual(pictures);
  });

  it.each([
    {
      case: 'a page that draws nothing',
      contexts: [`${block('<!-- Mock: grid -->blank')}${RENDER_IMAGE}`],
      names: ['Question 1: page "Mock: grid" draws nothing.'],
    },
    {
      case: 'unlabelled pages that draw nothing',
      contexts: [
        `${REFERENCE_IMAGE}${RENDER_IMAGE}${block('<p>blank</p>')}${block('/w/blank.html')}`,
      ],
      names: [
        'page with no label draws nothing.',
        'page /w/blank.html draws nothing.',
      ],
    },
    {
      case: 'a page file that is gone',
      contexts: [`${block('/w/gone.html')}${RENDER_IMAGE}`],
      names: ['Question 1: page /w/gone.html cannot be read: no such file.'],
    },
    {
      case: 'a named page with no label and no image',
      contexts: [`${block('/w/plain.html')}${RENDER_IMAGE}`],
      names: ['shows 0 Reference or Mock images and 1 render image '],
    },
    {
      case: 'one page sent as both sides',
      contexts: [
        `${block('<!-- Mock -->\n<p>x</p>')}${block('<!-- Render --> <p>x</p>')}`,
      ],
      names: ['Question 1: shows the same page as its mock and as its render.'],
    },
    {
      case: 'a page of each of two looks',
      contexts: [
        `${block('<!-- Mock: a -->blank')}${RENDER_IMAGE}`,
        `${REFERENCE_IMAGE}${block('<!-- Render: b -->blank')}`,
      ],
      names: ['Question 1: page "Mock: a"', 'Question 2: page "Render: b"'],
    },
  ])('take refuses $case, naming it', async ({ contexts, names }) => {
    const { take } = await setup({
      '/w/plain.html': '<p>notes</p>',
      '/w/blank.html': '<p>blank</p>',
    });

    const refusal = await take(roundOf(...contexts));

    for (const name of names) {
      expect(refusal).toContain(name);
    }
  });

  it('take draws a page at the reading width when no page of the form is wide', async () => {
    const { take, taken } = await setup();

    await take(roundOf(`${block(MOCK)}${block(RENDER)}`));

    expect(taken).toEqual([600, 600]);
  });

  it('take draws a page from its copy, at the width it has beside a wide one', async () => {
    const wide = `<meta name="visual-width" content="wide">${RENDER}`;
    const { take, taken } = await setup({
      '/copies/mock.html': MOCK,
    });

    const pictures = await take(
      roundOf(`${block('/w/gone.html')}${block(wide)}`),
      { '/w/gone.html': '/copies/mock.html' },
    );

    expect(pictures).toEqual([
      [['Mock: grid', true, MOCK]],
      [['Render', false, wide]],
    ]);
    expect(taken).toEqual([670, 1100]);
  });

  it.each([
    { case: 'a look with a page', args: roundOf(block(MOCK)), needs: true },
    { case: 'a look with images', args: roundOf(RENDER_IMAGE), needs: false },
    {
      case: 'a page in a question with no look',
      args: { questions: [{ context: block(MOCK) }] },
      needs: false,
    },
    { case: 'args of another shape', args: null, needs: false },
  ])('needs reads the args as sent: $case', async ({ args, needs }) => {
    const { lookPages } = await setup();

    expect(lookPages.needs(args)).toBe(needs);
  });

  it('take leaves args that do not parse to the open', async () => {
    const { take, taken } = await setup();

    expect(await take({ ...roundOf(block(MOCK)), heading: '' })).toEqual([]);
    expect(taken).toEqual([]);
  });
});
