// A source file's code text: its lines with every string literal's and
// comment's content blanked to spaces, so a search for a code text (a test
// file's skip marker) matches only where the text is code. Columns and line
// count stay the source's. Pure, no I/O.

// A string literal's delimiters. `escape` is the character that escapes the
// next one, null for none; `doubledClose` reads a doubled close as an escaped
// close (C#'s `@"a""b"`); a string that is not `multiline` ends at its line's
// end, so a quote the reader takes for a string's start (a quote inside a JS
// regex literal) blanks no more than the rest of its line. `interpolation`
// opens code inside the string, closed by the `}` that balances it.
export interface StringRule {
  open: string;
  close: string;
  escape: string | null;
  doubledClose: boolean;
  multiline: boolean;
  interpolation: string | null;
}

// A language's comments and strings. Rules are tried longest `open` first.
export interface Syntax {
  lineComments: readonly string[];
  blockComments: readonly (readonly [open: string, close: string])[];
  strings: readonly StringRule[];
}

const single = (
  quote: string,
  interpolation: string | null = null,
): StringRule => ({
  open: quote,
  close: quote,
  escape: '\\',
  doubledClose: false,
  multiline: false,
  interpolation,
});

const JS: Syntax = {
  lineComments: ['//'],
  blockComments: [['/*', '*/']],
  strings: [
    single("'"),
    single('"'),
    { ...single('`', '${'), multiline: true },
  ],
};

const CSHARP: Syntax = {
  lineComments: ['//'],
  blockComments: [['/*', '*/']],
  strings: [
    single("'"),
    single('"'),
    {
      open: '"""',
      close: '"""',
      escape: null,
      doubledClose: false,
      multiline: true,
      interpolation: null,
    },
    {
      open: '@"',
      close: '"',
      escape: null,
      doubledClose: true,
      multiline: true,
      interpolation: null,
    },
  ],
};

const PYTHON: Syntax = {
  lineComments: ['#'],
  blockComments: [],
  strings: [
    single("'"),
    single('"'),
    { ...single("'''"), multiline: true },
    { ...single('"""'), multiline: true },
  ],
};

// The syntax of each file extension the reader knows, lowercase, with its dot.
const SYNTAX_OF_EXTENSION: Readonly<Record<string, Syntax>> = {
  '.ts': JS,
  '.tsx': JS,
  '.mts': JS,
  '.cts': JS,
  '.js': JS,
  '.jsx': JS,
  '.mjs': JS,
  '.cjs': JS,
  '.cs': CSHARP,
  '.py': PYTHON,
};

// The syntax of the file at `path` by its extension; null for one the reader
// does not know.
export function syntaxOf(path: string): Syntax | null {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  if (dot <= 0) {
    return null;
  }
  return SYNTAX_OF_EXTENSION[name.slice(dot).toLowerCase()] ?? null;
}

// A place the reader can be in: code (at the file's top, or inside an
// interpolation with `depth` unclosed `{`), a string, or a block comment.
type Mode =
  | { kind: 'code'; depth: number }
  | { kind: 'string'; rule: StringRule }
  | { kind: 'block'; close: string };

// `source`'s lines (split on `\n`, a `\r` kept) as code text under `syntax`.
export function codeLinesOf(source: string, syntax: Syntax): string[] {
  const strings = [...syntax.strings].toSorted(
    (a, b) => b.open.length - a.open.length,
  );
  const out: string[] = [];
  // The innermost mode last; the file's top is code that never closes.
  const stack: Mode[] = [{ kind: 'code', depth: 0 }];
  let line = '';
  let at = 0;
  const keep = (text: string) => {
    line += text;
    at += text.length;
  };
  const blank = (length: number) => {
    line += ' '.repeat(length);
    at += length;
  };
  while (at < source.length) {
    const mode = stack[stack.length - 1];
    const char = source[at];
    if (char === '\n') {
      out.push(line);
      line = '';
      at += 1;
      if (mode.kind === 'string' && !mode.rule.multiline) {
        stack.pop();
      }
      continue;
    }
    if (mode.kind === 'block') {
      if (source.startsWith(mode.close, at)) {
        stack.pop();
        blank(mode.close.length);
      } else {
        blank(1);
      }
      continue;
    }
    if (mode.kind === 'string') {
      const { rule } = mode;
      if (rule.escape !== null && char === rule.escape) {
        // The escaped character is blanked with it, a newline excepted.
        blank(source[at + 1] === '\n' || at + 1 >= source.length ? 1 : 2);
      } else if (
        rule.doubledClose &&
        source.startsWith(rule.close + rule.close, at)
      ) {
        blank(rule.close.length * 2);
      } else if (source.startsWith(rule.close, at)) {
        stack.pop();
        keep(rule.close);
      } else if (
        rule.interpolation !== null &&
        source.startsWith(rule.interpolation, at)
      ) {
        stack.push({ kind: 'code', depth: 0 });
        keep(rule.interpolation);
      } else {
        blank(1);
      }
      continue;
    }
    const lineComment = syntax.lineComments.find((open) =>
      source.startsWith(open, at),
    );
    if (lineComment !== undefined) {
      const end = source.indexOf('\n', at);
      blank((end === -1 ? source.length : end) - at);
      continue;
    }
    const block = syntax.blockComments.find(([open]) =>
      source.startsWith(open, at),
    );
    if (block !== undefined) {
      stack.push({ kind: 'block', close: block[1] });
      blank(block[0].length);
      continue;
    }
    const rule = strings.find(({ open }) => source.startsWith(open, at));
    if (rule !== undefined) {
      stack.push({ kind: 'string', rule });
      keep(rule.open);
      continue;
    }
    if (stack.length > 1 && char === '{') {
      mode.depth += 1;
    } else if (stack.length > 1 && char === '}') {
      if (mode.depth === 0) {
        // The `}` that closes an interpolation is the string's again.
        stack.pop();
      } else {
        mode.depth -= 1;
      }
    }
    keep(char);
  }
  out.push(line);
  return out;
}
