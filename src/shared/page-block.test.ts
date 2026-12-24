import { describe, expect, it } from 'vitest';
import { pagePathOf, pagePathsIn, withPageCopies } from './page-block';

describe('pagePathOf', () => {
  it.each([
    { source: '/work/a page.html\n', path: '/work/a page.html' },
    { source: '\n  ~/pages/b.HTM  \n', path: '~/pages/b.HTM' },
    { source: 'C:\\pages\\c.html', path: 'C:\\pages\\c.html' },
    { source: 'pages/relative.html', path: null },
    { source: '/work/.ssh/id_rsa', path: null },
    { source: '/work/a.html.png', path: null },
    { source: '//server/share/a.html', path: null },
    { source: '\\\\server\\share\\a.html', path: null },
    { source: '/work/a.html\n/work/b.html', path: null },
    { source: '<a href="/work/a.html">a.html</a>', path: null },
    { source: '', path: null },
  ])('reads $source as $path', ({ source, path }) => {
    expect(pagePathOf(source)).toBe(path);
  });
});

const block = (body: string, marker = '```', info = 'html') =>
  `${marker}${info}\n${body}\n${marker}`;

describe('the pages html blocks name', () => {
  it.each([
    {
      name: 'a block between other text',
      text: `Before\n${block('/w/a.html')}\nAfter /w/a.html`,
      paths: ['/w/a.html'],
      copied: `Before\n${block('/copy/a.html')}\nAfter /w/a.html`,
    },
    {
      name: 'a block in a list item inside a quote',
      text: '> - ```HTML wide\n>   \n>   /w/a.html\n>   ```',
      paths: ['/w/a.html'],
      copied: '> - ```HTML wide\n>   \n>   /copy/a.html\n>   ```',
    },
    {
      name: 'text with Windows line endings',
      text: '```html\r\n/w/a.html\r\n```\r\n',
      paths: ['/w/a.html'],
      copied: '```html\r\n/copy/a.html\r\n```\r\n',
    },
    {
      name: 'a block after one whose body holds a list item of backticks',
      text: `${block('- ```', '```', 'diff')}\n${block('/w/a.html')}`,
      paths: ['/w/a.html'],
      copied: `${block('- ```', '```', 'diff')}\n${block('/copy/a.html')}`,
    },
    {
      name: 'a block after an unclosed one in a list item',
      text: `- \`\`\`ts\n  let a;\n\n${block('/w/a.html')}`,
      paths: ['/w/a.html'],
      copied: `- \`\`\`ts\n  let a;\n\n${block('/copy/a.html')}`,
    },
    {
      name: 'a block after an unclosed one in a quote',
      text: `> \`\`\`ts\n> let a;\n${block('/w/a.html')}`,
      paths: ['/w/a.html'],
      copied: `> \`\`\`ts\n> let a;\n${block('/copy/a.html')}`,
    },
    {
      name: 'a block after an unclosed one below a list item’s first line',
      text: `1. text\n   \`\`\`ts\n   let a;\n${block('/w/a.html')}`,
      paths: ['/w/a.html'],
      copied: `1. text\n   \`\`\`ts\n   let a;\n${block('/copy/a.html')}`,
    },
    {
      name: 'a block in a list item indented with tabs',
      text: '1.\t```html\n\t/w/a.html\n\t```',
      paths: ['/w/a.html'],
      copied: '1.\t```html\n\t/copy/a.html\n\t```',
    },
    {
      name: 'a block after indented code that shows a fence',
      text: `Say:\n\n    \`\`\`ts\n\n${block('/w/a.html')}`,
      paths: ['/w/a.html'],
      copied: `Say:\n\n    \`\`\`ts\n\n${block('/copy/a.html')}`,
    },
    {
      name: 'a block in a list item whose text runs on outside it',
      text: '- text\nruns on\n  ```html\n  /w/a.html\n  ```',
      paths: ['/w/a.html'],
      copied: '- text\nruns on\n  ```html\n  /copy/a.html\n  ```',
    },
    {
      name: 'a block whose body starts with a quote mark',
      text: block('> /w/a.html'),
      paths: [],
      copied: block('> /w/a.html'),
    },
    {
      name: 'an inline page, whatever it holds',
      text: block('<p>\n/w/a.html\n</p>'),
      paths: [],
      copied: block('<p>\n/w/a.html\n</p>'),
    },
    {
      name: 'a block shown as an example inside a longer fence',
      text: block(block('/w/a.html'), '````', 'markdown'),
      paths: [],
      copied: block(block('/w/a.html'), '````', 'markdown'),
    },
    {
      name: 'a block of another language, then an html one',
      text: `${block('/w/a.html', '~~~', 'text')}\n${block('/w/b.html')}`,
      paths: ['/w/b.html'],
      copied: `${block('/w/a.html', '~~~', 'text')}\n${block('/w/b.html')}`,
    },
    {
      name: 'a block with no closing fence',
      text: '```html\n/w/a.html',
      paths: [],
      copied: '```html\n/w/a.html',
    },
  ])('finds and renames in $name', ({ text, paths, copied }) => {
    const form = { heading: 'h', items: [{ context: text, n: 2 }, null] };

    expect(pagePathsIn(form)).toEqual(paths);
    expect(withPageCopies(form, { '/w/a.html': '/copy/a.html' })).toEqual({
      heading: 'h',
      items: [{ context: copied, n: 2 }, null],
    });
  });

  it('names a page two blocks share once', () => {
    expect(pagePathsIn([block('/w/a.html'), block('/w/a.html')])).toEqual([
      '/w/a.html',
    ]);
  });
});
