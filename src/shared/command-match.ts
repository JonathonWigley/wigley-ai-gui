import type { CommandPattern } from '../contracts/contributions';

// A segment of a Bash command line that runs a pattern.
export interface CommandMatch {
  pattern: CommandPattern;
  words: readonly string[];
  positionals: readonly string[];
  cdFolder: string | null;
  cdUnreadable: boolean;
  projectPath: string | null;
  exit: 'own' | 'chain' | 'piped' | 'hidden';
}

type Variables = ReadonlyMap<string, string>;

// The operator that ends a segment; null at the end of the text.
type Joiner = '&&' | '||' | '|' | ';' | '&' | '\n' | null;

// A segment's words and joiner, how many `(` subshells the joiner stands in,
// how many open just before the segment and close just after it, and the same
// for groups of either bracket.
type Segment = {
  words: string[];
  joiner: Joiner;
  joinerDepth: number;
  subshellsOpened: number;
  subshellsClosed: number;
  groupsOpened: number;
  groupsClosed: number;
};

// What the segments read so far set for the segments after them: plain
// variables, `PWD` among them as the cd folder, whether a `cd` ran, and
// whether the shell's pipefail option is on.
interface LineState {
  variables: Map<string, string>;
  cdFolder: string | null;
  cdSeen: boolean;
  pipefail: boolean;
}

const VARIABLE = /\$(?:\{([A-Za-z_][A-Za-z0-9_]*)\}|([A-Za-z_][A-Za-z0-9_]*))/g;

const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
const PYTHON_PROGRAM = /^(?:.*\/)?python(?:3(?:\.\d+)?)?$/;
const SCRIPT_PROGRAM = /\.py$/;
const JOINED_REDIRECTION = /^(?:[0-9]*(?:>>?|<)&?.+|&>>?.+)$/;
const BARE_REDIRECTION = /^(?:[0-9]*(?:>>?|<<<|<<-?|<)|&>>?)$/;

type Heredoc = { terminator: string; stripsTabs: boolean };

// The command's segments, each as its words with quotes and escapes removed
// and the operator that ends it; heredoc bodies and `#` comments are left out.
// A `( … )` subshell or `{ …; }` group's brackets end segments and are read as
// if removed: the segment that ends a group takes the operator after its
// closing bracket in place of a `;` or newline, and the words between that
// bracket and the operator (its redirections) are dropped. A `(` inside a word
// (`$(…)`, `<(…)`, `a=(…)`) runs to its matching `)` as part of the word.
// Never throws: an unclosed quote or bracket runs to the end of the text.
function segmentsOf(text: string): Segment[] {
  const segments: Segment[] = [];
  let words: string[] = [];
  let word = '';
  let wordStarted = false;
  let heredocs: Heredoc[] = [];
  const openGroups: ('(' | '{')[] = [];
  let subshellsOpened = 0;
  let groupsOpened = 0;
  let afterGroup = false;
  let joinerTaker: Segment | null = null;

  const endWord = (): void => {
    if (wordStarted) {
      words.push(word);
    }
    word = '';
    wordStarted = false;
  };
  const subshellDepth = (): number =>
    openGroups.filter((group) => group === '(').length;
  const pushSegment = (joiner: Joiner): void => {
    segments.push({
      words,
      joiner,
      joinerDepth: subshellDepth(),
      subshellsOpened,
      subshellsClosed: 0,
      groupsOpened,
      groupsClosed: 0,
    });
    subshellsOpened = 0;
    groupsOpened = 0;
  };
  const endSegment = (joiner: Joiner): void => {
    endWord();
    if (afterGroup) {
      if (joinerTaker !== null) {
        joinerTaker.joiner = joiner;
        joinerTaker.joinerDepth = subshellDepth();
      }
    } else if (words.length > 0) {
      pushSegment(joiner);
    }
    afterGroup = false;
    joinerTaker = null;
    words = [];
  };
  const closeGroup = (): void => {
    endWord();
    const group = openGroups.pop();
    if (!afterGroup && words.length > 0) {
      pushSegment(null);
    }
    words = [];
    const last = segments.at(-1);
    if (!afterGroup && last !== undefined) {
      const isTerminated = last.joiner === ';' || last.joiner === '\n';
      joinerTaker = isTerminated || last.joiner === null ? last : null;
    }
    afterGroup = true;
    if (last !== undefined) {
      last.groupsClosed += 1;
    }
    if (group === '(' && last !== undefined) {
      last.subshellsClosed += 1;
    }
  };

  let i = 0;
  while (i < text.length) {
    const char = text[i];
    const next = text[i + 1];
    const isSegmentStart = !wordStarted && words.length === 0;
    if (char === '\\') {
      if (next === '\n') {
        i += 2;
        continue;
      }
      word += next ?? '\\';
      wordStarted = true;
      i += 2;
    } else if (char === "'") {
      const close = text.indexOf("'", i + 1);
      const end = close === -1 ? text.length : close;
      word += text.slice(i + 1, end);
      wordStarted = true;
      i = end + 1;
    } else if (char === '"') {
      i = readDoubleQuoted(text, i + 1, (part) => {
        word += part;
      });
      wordStarted = true;
    } else if (char === '#' && !wordStarted) {
      const newline = text.indexOf('\n', i);
      i = newline === -1 ? text.length : newline;
    } else if (char === ' ' || char === '\t') {
      endWord();
      i += 1;
    } else if (char === '\n') {
      endSegment('\n');
      i = skipHeredocBodies(text, i + 1, heredocs);
      heredocs = [];
    } else if (char === ';') {
      endSegment(';');
      i += 1;
    } else if (char === '&' && next === '&') {
      endSegment('&&');
      i += 2;
    } else if (char === '|' && next === '|') {
      endSegment('||');
      i += 2;
    } else if (char === '|') {
      endSegment('|');
      i += 1;
    } else if (isBackgroundAmpersand(text, i)) {
      endSegment('&');
      i += 1;
    } else if (char === '<' && next === '<') {
      const isHereString = text[i + 2] === '<';
      if (!isHereString) {
        heredocs.push(heredocAt(text, i + 2));
      }
      word += isHereString ? '<<<' : '<<';
      wordStarted = true;
      i += isHereString ? 3 : 2;
    } else if (char === '(' && wordStarted) {
      const end = closingParenthesisAfter(text, i);
      word += text.slice(i, end);
      i = end;
    } else if (char === '(' && isSegmentStart) {
      openGroups.push('(');
      subshellsOpened += 1;
      groupsOpened += 1;
      i += 1;
    } else if (char === ')' && openGroups.at(-1) === '(') {
      closeGroup();
      i += 1;
    } else if (char === '{' && isSegmentStart && endsReservedWord(next)) {
      openGroups.push('{');
      groupsOpened += 1;
      i += 1;
    } else if (
      char === '}' &&
      isSegmentStart &&
      openGroups.at(-1) === '{' &&
      endsReservedWord(next)
    ) {
      closeGroup();
      i += 1;
    } else {
      word += char;
      wordStarted = true;
      i += 1;
    }
  }
  endSegment(null);
  return segments;
}

// Whether `char`, the one after a `{` or `}`, leaves it a word of its own.
function endsReservedWord(char: string | undefined): boolean {
  return char === undefined || /[\s;&|()<>]/.test(char);
}

// The index after the `)` that closes the `(` at `open`, quoted runs and
// escapes skipped; the text's length when none does.
function closingParenthesisAfter(text: string, open: number): number {
  let depth = 0;
  let i = open;
  while (i < text.length) {
    const char = text[i];
    if (char === '\\') {
      i += 2;
      continue;
    }
    if (char === "'" || char === '"') {
      const close = text.indexOf(char, i + 1);
      i = close === -1 ? text.length : close + 1;
      continue;
    }
    if (char === '(') {
      depth += 1;
    } else if (char === ')') {
      depth -= 1;
      if (depth === 0) {
        return i + 1;
      }
    }
    i += 1;
  }
  return text.length;
}

// Whether the `&` at `index` runs the command before it in the background,
// rather than being part of `&&`, `&>`, `>&` or `<&`.
function isBackgroundAmpersand(text: string, index: number): boolean {
  const before = text[index - 1];
  const after = text[index + 1];
  const joinsRedirection = after === '>' || before === '>' || before === '<';
  return text[index] === '&' && after !== '&' && !joinsRedirection;
}

// The heredoc whose `<<` ends just before `start`: its terminator word with
// quotes and escapes removed, a quoted run read through its closing quote
// (`<<'END X'` reads `END X`), and whether `<<-` strips leading tabs from its
// lines.
function heredocAt(text: string, start: number): Heredoc {
  const stripsTabs = text[start] === '-';
  let i = stripsTabs ? start + 1 : start;
  while (text[i] === ' ' || text[i] === '\t') {
    i += 1;
  }
  let terminator = '';
  while (i < text.length && !/[\s;&|<>()]/.test(text[i] ?? '')) {
    const char = text[i] ?? '';
    if (char === "'" || char === '"') {
      const close = text.indexOf(char, i + 1);
      const end = close === -1 ? text.length : close;
      terminator += text.slice(i + 1, end);
      i = end + 1;
    } else if (char === '\\') {
      terminator += text[i + 1] ?? '';
      i += 2;
    } else {
      terminator += char;
      i += 1;
    }
  }
  return { terminator, stripsTabs };
}

// Skips the bodies of `heredocs`, in order, from the line at `start`, and
// returns the index of the line after the last terminator. When a terminator
// never appears alone on a later line, it returns `start` and skips nothing:
// a `<<` that opened no heredoc (`$((x<<2))`, a comment) hides no command.
function skipHeredocBodies(
  text: string,
  start: number,
  heredocs: readonly Heredoc[],
): number {
  let i = start;
  for (const { terminator, stripsTabs } of heredocs) {
    let terminatorFound = false;
    while (!terminatorFound && i < text.length) {
      const newline = text.indexOf('\n', i);
      const end = newline === -1 ? text.length : newline;
      const line = text.slice(i, end);
      i = end + 1;
      terminatorFound =
        (stripsTabs ? line.replace(/^\t+/, '') : line) === terminator;
    }
    if (!terminatorFound) {
      return start;
    }
  }
  return Math.min(i, text.length);
}

// Reads a double-quoted run starting after its opening quote, passing its
// text to `append`, and returns the index after the closing quote.
function readDoubleQuoted(
  text: string,
  start: number,
  append: (part: string) => void,
): number {
  let i = start;
  while (i < text.length) {
    const char = text[i];
    const next = text[i + 1];
    if (char === '"') {
      return i + 1;
    }
    if (char === '\\' && (next === '"' || next === '\\')) {
      append(next);
      i += 2;
      continue;
    }
    append(char ?? '');
    i += 1;
  }
  return i;
}

// Each segment's `exit`, walked from the line's end: a pipeline's status is
// its last segment's, and an earlier pipeline's status reaches the line's only
// through `&&`. Under pipefail (`pipefails[i]`, for the shell that runs the
// `|` after segment `i`) a pipeline fails when any of its segments fails, so a
// segment piped into the line's last pipeline is `piped`, and into one `&&`
// joins to the rest of the line `chain`; that last pipeline's own last segment
// is `piped` too, since an earlier segment's failure fails the line.
function exitsOf(
  segments: readonly Segment[],
  pipefails: readonly boolean[],
): CommandMatch['exit'][] {
  const exits: CommandMatch['exit'][] = [];
  let laterPipeline: CommandMatch['exit'] = 'own';
  for (let i = segments.length - 1; i >= 0; i -= 1) {
    const joiner = segments[i]?.joiner ?? null;
    const endsPipefailPipe =
      segments[i - 1]?.joiner === '|' && pipefails[i - 1] === true;
    let pipeline: CommandMatch['exit'];
    if (i === segments.length - 1) {
      const endsTheLine = joiner === null || joiner === ';' || joiner === '\n';
      pipeline = endsTheLine ? 'own' : 'hidden';
      exits[i] = pipeline;
    } else if (joiner === '|') {
      pipeline = laterPipeline;
      exits[i] = pipefails[i] === true ? pipedExitOf(pipeline) : 'hidden';
    } else if (joiner === '&&') {
      pipeline = laterPipeline === 'hidden' ? 'hidden' : 'chain';
      exits[i] = pipeline;
    } else {
      pipeline = 'hidden';
      exits[i] = pipeline;
    }
    if (endsPipefailPipe && exits[i] === 'own') {
      exits[i] = 'piped';
    }
    laterPipeline = pipeline;
  }
  return exits;
}

// The exit of a segment piped, under pipefail, into a pipeline with
// `pipeline`'s exit.
function pipedExitOf(pipeline: CommandMatch['exit']): CommandMatch['exit'] {
  if (pipeline === 'own') {
    return 'piped';
  }
  return pipeline === 'chain' ? 'chain' : 'hidden';
}

// The index of a segment's program word (the words before it are
// `NAME=value` assignments) and of the first word after it, when the segment
// runs `program`: a program word whose base name is `program`, or for a `.py`
// program, Python running a script whose base name is `program`, the script
// word read past Python's own flags; null otherwise. The program and script
// words expand from `variables`.
function invocationOf(
  words: readonly string[],
  variables: Variables,
  program: string,
): { programAt: number; argsStart: number } | null {
  let i = 0;
  while (i < words.length && ASSIGNMENT.test(words[i] ?? '')) {
    i += 1;
  }
  const programWord = expand(words[i] ?? '', variables);
  if (programWord === null) {
    return null;
  }
  if (!SCRIPT_PROGRAM.test(program)) {
    return baseNameOf(programWord) === program
      ? { programAt: i, argsStart: i + 1 }
      : null;
  }
  if (!PYTHON_PROGRAM.test(programWord)) {
    return null;
  }
  let script = i + 1;
  while (script < words.length && (words[script] ?? '').startsWith('-')) {
    script += 1;
  }
  const scriptWord = expand(words[script] ?? '', variables);
  return scriptWord !== null && baseNameOf(scriptWord) === program
    ? { programAt: i, argsStart: script + 1 }
    : null;
}

function baseNameOf(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

// `words` with every redirection dropped: a bare operator (`>`, `2>>`, `<<`,
// `<<<`) with the word after it, and an operator joined to its target
// (`2>&1`, `>out`, `<<EOF`). A heredoc's body is never among a segment's words.
export function withoutRedirections(words: readonly string[]): string[] {
  const kept: string[] = [];
  let i = 0;
  while (i < words.length) {
    const word = words[i] ?? '';
    if (BARE_REDIRECTION.test(word)) {
      i += 2;
    } else {
      if (!JOINED_REDIRECTION.test(word)) {
        kept.push(word);
      }
      i += 1;
    }
  }
  return kept;
}

// The positionals and the last `projectPathFlag` value among a program's
// arguments, with redirections and flags dropped; null `projectPathFlag`
// reads no path.
function readArgs(
  args: readonly string[],
  valueFlags: ReadonlySet<string>,
  projectPathFlag: string | null,
): { positionals: string[]; projectPath: string | null } {
  const words = withoutRedirections(args);
  const positionals: string[] = [];
  let projectPath: string | null = null;
  let i = 0;
  while (i < words.length) {
    const word = words[i] ?? '';
    const next = words[i + 1];
    if (projectPathFlag !== null && word === projectPathFlag) {
      const hasValue = next !== undefined && !next.startsWith('-');
      if (hasValue && next !== '') {
        projectPath = next;
      }
      i += hasValue ? 2 : 1;
    } else if (
      projectPathFlag !== null &&
      word.startsWith(`${projectPathFlag}=`)
    ) {
      const value = word.slice(projectPathFlag.length + 1);
      if (value !== '') {
        projectPath = value;
      }
      i += 1;
    } else if (valueFlags.has(word)) {
      i += 2;
    } else if (word.startsWith('-')) {
      i += 1;
    } else {
      positionals.push(word);
      i += 1;
    }
  }
  return { positionals, projectPath };
}

// `text` with each `$NAME` and `${NAME}` replaced by its value in
// `variables`; null when it names a variable with no value or holds any other
// `$` form (`$(…)`, `$1`). A `$` the command single-quoted reads the same,
// since the words carry no quotes.
function expand(text: string, variables: Variables): string | null {
  let unknown = false;
  const expanded = text.replace(
    VARIABLE,
    (_match: string, braced?: string, bare?: string) => {
      const value = variables.get(braced ?? bare ?? '');
      if (value === undefined) {
        unknown = true;
        return '';
      }
      return value;
    },
  );
  return unknown || expanded.includes('$') ? null : expanded;
}

// Notes in `state` what a segment sets for the segments after it: `cd <dir>`
// sets the cd folder and `PWD`, and a segment of only `NAME=value` words,
// after an optional `export`, sets each name in order.
function noteSegment(words: readonly string[], state: LineState): void {
  if (words[0] !== 'cd') {
    const assignments = words[0] === 'export' ? words.slice(1) : words;
    if (assignments.every((word) => ASSIGNMENT.test(word))) {
      noteAssignments(assignments, state.variables);
    }
    return;
  }
  state.cdFolder = cdFolderAfter(words[1], state);
  state.cdSeen = true;
  if (state.cdFolder === null) {
    state.variables.delete('PWD');
  } else {
    state.variables.set('PWD', state.cdFolder);
  }
}

// Whether pipefail is on after a segment: bash's `set -o pipefail` (the `o`
// in a flag group such as `-euo` too) turns it on and `set +o pipefail` off;
// zsh's `setopt` and `unsetopt` take the option name in any case, with
// underscores, and a `no` prefix inverts it.
function pipefailAfter(words: readonly string[], pipefail: boolean): boolean {
  const [command, ...args] = words;
  if (command === 'set') {
    let on = pipefail;
    args.forEach((arg, index) => {
      const namesOption = /^[-+][a-zA-Z]*o[a-zA-Z]*$/.test(arg);
      if (namesOption && args[index + 1] === 'pipefail') {
        on = arg.startsWith('-');
      }
    });
    return on;
  }
  if (command !== 'setopt' && command !== 'unsetopt') {
    return pipefail;
  }
  let on = pipefail;
  for (const arg of args) {
    const name = arg.toLowerCase().replaceAll('_', '');
    if (name === 'pipefail' || name === 'nopipefail') {
      on = (command === 'setopt') === (name === 'pipefail');
    }
  }
  return on;
}

// The folder `cd <dir>` leaves the line in, as written: a relative `dir`
// chains onto an earlier `cd`'s folder; null for a bare `cd`, a `dir` that
// does not expand, or a relative `dir` after an unreadable `cd`.
function cdFolderAfter(
  dir: string | undefined,
  state: LineState,
): string | null {
  const expanded = dir === undefined ? null : expand(dir, state.variables);
  if (expanded === null) {
    return null;
  }
  const isRooted = expanded.startsWith('/') || expanded.startsWith('~');
  if (isRooted || !state.cdSeen) {
    return expanded;
  }
  if (state.cdFolder === null) {
    return null;
  }
  return `${state.cdFolder.replace(/\/+$/, '')}/${expanded}`;
}

// Sets each `NAME=value` word's name in `variables`, in order; a value that
// does not expand drops its name.
function noteAssignments(
  assignments: readonly string[],
  variables: Map<string, string>,
): void {
  for (const word of assignments) {
    const equals = word.indexOf('=');
    const name = word.slice(0, equals);
    const value = expand(word.slice(equals + 1), variables);
    if (value === null) {
      variables.delete(name);
    } else {
      variables.set(name, value);
    }
  }
}

// The positionals and the project folder of a segment that runs `pattern`
// (its program, then its positionals starting with the pattern's words), or
// null when it does not run it.
function matchOf(
  words: readonly string[],
  state: LineState,
  pattern: CommandPattern,
): { positionals: string[]; projectPath: string | null } | null {
  const invocation = invocationOf(words, state.variables, pattern.program);
  if (invocation === null) {
    return null;
  }
  const { programAt, argsStart } = invocation;
  const { positionals, projectPath } = readArgs(
    words.slice(argsStart),
    new Set(pattern.valueFlags ?? []),
    pattern.projectPathFlag ?? null,
  );
  const startsWithWords = pattern.words.every(
    (word, index) => positionals[index] === word,
  );
  if (!startsWithWords) {
    return null;
  }
  if (projectPath !== null) {
    return { positionals, projectPath: expand(projectPath, state.variables) };
  }
  const variable = pattern.projectPathVariable;
  if (variable === undefined) {
    return { positionals, projectPath: null };
  }
  // A CLI that reads a project variable falls back to it, set by an
  // assignment before the program or earlier on the line, then to the project
  // holding the working folder, read here as the folder the line `cd`s into:
  // one that holds no editor opens nothing.
  const environment = new Map(state.variables);
  noteAssignments(words.slice(0, programAt), environment);
  return {
    positionals,
    projectPath: environment.get(variable) ?? state.cdFolder,
  };
}

// Whether a Bash command's text leaves a command running in the background
// with `&`. A bare `wait` that always runs after the last `&`, both outside
// any subshell, ends the call with its commands, so nothing is left; a
// heredoc's body and a `#` comment count for nothing.
export function runsInBackground(command: string): boolean {
  let isLeftRunning = false;
  let depth = 0;
  let before: Joiner = null;
  for (const segment of segmentsOf(command)) {
    const { words, joiner, joinerDepth } = segment;
    depth += segment.subshellsOpened;
    const isBareWait = words.length === 1 && words[0] === 'wait';
    const alwaysRuns = before === '&' || before === ';' || before === '\n';
    if (isBareWait && alwaysRuns && joiner !== '|' && depth === 0) {
      isLeftRunning = false;
    }
    if (joiner === '&') {
      // A subshell's own jobs are out of reach of a `wait` after it.
      if (joinerDepth > 0) {
        return true;
      }
      isLeftRunning = true;
    }
    depth -= segment.subshellsClosed;
    before = joiner;
  }
  return isLeftRunning;
}

// Every segment of a Bash command's text that runs a pattern in `patterns`,
// in line order, each read as `matchCommand` reads its match.
export function matchAllCommands(
  command: string,
  patterns: readonly CommandPattern[],
): CommandMatch[] {
  let state: LineState = {
    variables: new Map(),
    cdFolder: null,
    cdSeen: false,
    pipefail: false,
  };
  // The state each open subshell will hand back when it closes.
  const outerStates: LineState[] = [];
  const segments = segmentsOf(command);
  // Per segment, pipefail in the shell that runs the `|` after it.
  const pipefails: boolean[] = [];
  // Pipefail in the shell around each open group, as the group opened.
  const groupPipefails: boolean[] = [];
  const matches: { match: CommandMatch; index: number }[] = [];
  segments.forEach((segment, index) => {
    const { words, subshellsOpened, subshellsClosed } = segment;
    const { groupsOpened, groupsClosed } = segment;
    for (let opened = 0; opened < subshellsOpened; opened += 1) {
      outerStates.push({ ...state, variables: new Map(state.variables) });
    }
    for (let opened = 0; opened < groupsOpened; opened += 1) {
      groupPipefails.push(state.pipefail);
    }
    let pipefailAtJoiner = state.pipefail;
    const previousJoiner = segments[index - 1]?.joiner ?? null;
    const isPipelineElement = segment.joiner === '|' || previousJoiner === '|';
    const isConditional = previousJoiner === '&&' || previousJoiner === '||';
    const setsLineState =
      groupPipefails.length === 0 &&
      !isPipelineElement &&
      !isConditional &&
      segment.joiner !== '&';
    for (const pattern of patterns) {
      const match = matchOf(words, state, pattern);
      if (match !== null) {
        const found: CommandMatch = {
          pattern,
          words,
          positionals: match.positionals,
          cdFolder: state.cdFolder,
          cdUnreadable: state.cdSeen && state.cdFolder === null,
          projectPath: match.projectPath,
          exit: 'hidden',
        };
        matches.push({ match: found, index });
        break;
      }
    }
    noteSegment(words, state);
    if (setsLineState) {
      state.pipefail = pipefailAfter(words, state.pipefail);
    }
    for (let closed = 0; closed < subshellsClosed; closed += 1) {
      state = outerStates.pop() ?? state;
    }
    for (let closed = 0; closed < groupsClosed; closed += 1) {
      pipefailAtJoiner = groupPipefails.pop() ?? pipefailAtJoiner;
    }
    pipefails.push(pipefailAtJoiner);
  });
  const exits = exitsOf(segments, pipefails);
  return matches.map(({ match, index }) => ({
    ...match,
    exit: exits[index] ?? 'hidden',
  }));
}

// The last segment of a Bash command's text that runs a pattern in
// `patterns`; null when none does. A segment runs a pattern when its program
// word, or for a `.py` program the script Python runs, has the pattern's
// program as its base name, and its positionals start with the pattern's
// words, flags and `valueFlags` values skipped; within a segment the first
// pattern in list order wins. `positionals` are those positionals as written,
// the pattern's words among them. `cdFolder` is the folder the line's last
// `cd` before the segment names, as written: a relative one chains onto an
// earlier `cd`'s and is left for the caller to resolve; a `cd` inside a
// `( … )` subshell reaches no segment after its `)`. `cdUnreadable` is true
// when such a `cd` ran but its folder cannot be read (bare, unknown variable,
// command substitution), and `cdFolder` is then null. `projectPath` is the
// pattern's `projectPathFlag` value, else for a pattern with a
// `projectPathVariable` that variable as the line sets it, else `cdFolder`;
// else null. `$NAME` and `${NAME}` expand from plain assignments and `cd`s in
// earlier segments; a folder naming any other variable or a command
// substitution reads as null. A heredoc's body and a `#` comment match
// nothing. `exit` is `own` for the line's last segment, `chain` when only `&&`
// joins (pipelines aside) follow it, and `hidden` when its exit code is lost
// to a `|`, `;`, `||` or `&`; `( )` and `{ }` brackets read as if removed. A
// `|` loses it only while pipefail is off in the shell that runs the pipe: an
// earlier `set -o pipefail` or `setopt pipefail` that ran unconditionally in
// the line's own shell (outside any group, not after `&&` or `||`, not
// piped or backgrounded) makes the piped segment `piped` (its pipeline ends the line: the line's pass is the segment's pass,
// and its failure may be a later segment's) or `chain` (`&&` follows).
export function matchCommand(
  command: string,
  patterns: readonly CommandPattern[],
): CommandMatch | null {
  return matchAllCommands(command, patterns).at(-1) ?? null;
}
