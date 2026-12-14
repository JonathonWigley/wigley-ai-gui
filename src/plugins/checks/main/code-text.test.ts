import { describe, expect, it } from 'vitest';
import { codeLinesOf, syntaxOf } from './code-text';

// Each case's source in the file named, and its code lines with every run of
// spaces, blanked or real, squeezed to one `_`, so the table reads at a glance.
const squeezed = (path: string, source: string) => {
  const syntax = syntaxOf(path);
  if (syntax === null) {
    throw new Error(`no syntax for ${path}`);
  }
  return codeLinesOf(source, syntax).map((line) => line.replace(/ +/g, '_'));
};

describe('codeLinesOf', () => {
  // Breaks when a string's or comment's content stays readable as code, or
  // code is blanked, so a skip marker is missed or flagged where it is text.
  it.each([
    ['a.ts', "f('it.skip(');", ["f('_');"]],
    ['a.ts', 'f("a\\"b");', ['f("_");']],
    ['a.ts', 'a // it.skip(', ['a_']],
    ['a.ts', 'a /* x */ b', ['a_b']],
    ['a.ts', '/*\nit.skip(\n*/ b', ['_', '_', '_b']],
    ['a.ts', '`\nit.skip(\n`;', ['`', '_', '`;']],
    ['a.ts', '`a${f("x")}b` c', ['`_${f("_")}_`_c']],
    ['a.ts', '`${ {a: 1} }x` c', ['`${_{a:_1}_}_`_c']],
    ['a.ts', "f('a\nit.skip(", ["f('_", 'it.skip(']],
    ['a.cs', '@"a""b" [Ignore]', ['@"_"_[Ignore]']],
    ['a.cs', '"""\n[Ignore]\n""" x', ['"""', '_', '"""_x']],
    ['a.py', '# @unittest.skip\n@unittest.skip', ['_', '@unittest.skip']],
    ['a.py', '"""\n@unittest.skip\n""" x', ['"""', '_', '"""_x']],
    ['a.py', "x = 'it.skip('", ["x_=_'_'"]],
  ])('reads %s %j as %j', (path, source, lines) => {
    expect(squeezed(path, source)).toEqual(lines);
  });

  // Breaks when blanking shifts a column or a line, so a line number or a
  // marker's place no longer matches the source's.
  it('keeps each line its source length and the line count', () => {
    const source = "a('x') // y\n/* z\n*/ `q\nr`\n";
    const syntax = syntaxOf('a.ts');
    if (syntax === null) {
      throw new Error('no syntax for a.ts');
    }

    expect(codeLinesOf(source, syntax).map((line) => line.length)).toEqual(
      source.split('\n').map((line) => line.length),
    );
  });
});

describe('syntaxOf', () => {
  // Breaks when a test file's language reads as unknown (markers then count
  // inside strings again) or an unknown one gets a wrong syntax.
  it.each([
    ['src/a.test.ts', true],
    ['src/a.test.mts', true],
    ['Tests/A.CS', true],
    ['tests/test_a.py', true],
    ['a.rb', false],
    ['Makefile', false],
    ['.ts', false],
  ])('knows %s: %s', (path, known) => {
    expect(syntaxOf(path) !== null).toBe(known);
  });
});
