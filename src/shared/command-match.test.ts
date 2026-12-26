import { describe, expect, it } from 'vitest';
import type { CommandPattern } from '../contracts/contributions';
import {
  type CommandMatch,
  matchAllCommands,
  matchCommand,
  runsInBackground,
} from './command-match';

const TESTS: CommandPattern = { program: 'npm', words: ['test'] };
const TYPECHECK: CommandPattern = {
  program: 'npm',
  words: ['run', 'typecheck'],
};
const LIVE: CommandPattern = { program: 'npm', words: ['run', 'drive'] };
const DRIVE_CLICK: CommandPattern = {
  program: 'npm',
  words: ['run', 'drive', 'click'],
};
const PLAY_WORDS = ['command', 'editor.playmode', 'start'];
const UNITY_SCRIPT: CommandPattern = { program: 'unity.py', words: PLAY_WORDS };
const UNITY: CommandPattern = { program: 'unity', words: PLAY_WORDS };
const CAPTURE_START: CommandPattern = {
  program: 'capture.py',
  words: ['start'],
  projectPathFlag: '--project-path',
};
const A: CommandPattern = { program: 'a', words: [] };
const B: CommandPattern = { program: 'b', words: [] };
const C: CommandPattern = { program: 'c', words: [] };

// The match of the segment `words` with `positionals`, each space-separated.
const match = (
  pattern: CommandPattern,
  words: string,
  positionals: string,
  fields: Partial<Omit<CommandMatch, 'pattern' | 'words' | 'positionals'>> = {},
): CommandMatch => ({
  pattern,
  words: words.split(' '),
  positionals: positionals === '' ? [] : positionals.split(' '),
  cdFolder: null,
  cdUnreadable: false,
  projectPath: null,
  exit: 'own',
  ...fields,
});

describe('command matching', () => {
  // Breaks on a pattern matched by substring, inside a heredoc or a comment, a
  // skipped flag or a redirection's target read as a positional, a later
  // pattern beating an earlier
  // one, a cd folder not expanded, chained or kept past its subshell, an
  // unreadable cd read as none, a bracket read as a word, an exit code read
  // through `|`, `;`, `||` or `&`, and pipefail ignored, read when off or kept
  // past its subshell.
  it.each<{
    case: string;
    command: string;
    patterns: CommandPattern[];
    matches: CommandMatch[];
  }>([
    {
      case: 'a test run after cd',
      command: 'cd /a/b && npm test -- --run',
      patterns: [TESTS],
      matches: [
        match(TESTS, 'npm test -- --run', 'test', { cdFolder: '/a/b' }),
      ],
    },
    {
      case: 'positional words pick the pattern',
      command: 'npm run drive -- key a',
      patterns: [TESTS, LIVE],
      matches: [match(LIVE, 'npm run drive -- key a', 'run drive key a')],
    },
    {
      case: 'the first pattern in list order',
      command: 'npm run drive -- click x',
      patterns: [DRIVE_CLICK, LIVE],
      matches: [
        match(DRIVE_CLICK, 'npm run drive -- click x', 'run drive click x'),
      ],
    },
    {
      case: 'a heredoc body',
      command: "cat > t.sh <<'EOF'\nnpm test\nEOF",
      patterns: [TESTS],
      matches: [],
    },
    {
      case: 'an appending redirection and a spaced heredoc',
      command: 'npm test >> out.log << EOF\nbody\nEOF',
      patterns: [TESTS],
      matches: [match(TESTS, 'npm test >> out.log << EOF', 'test')],
    },
    {
      case: 'a chain into a pipe',
      command: 'npm run typecheck && npm test 2>&1 | tail -5',
      patterns: [TYPECHECK, TESTS],
      matches: [
        match(TYPECHECK, 'npm run typecheck', 'run typecheck', {
          exit: 'chain',
        }),
        match(TESTS, 'npm test 2>&1', 'test', { exit: 'hidden' }),
      ],
    },
    {
      case: 'a run followed by ;',
      command: 'npm test; echo done',
      patterns: [TESTS],
      matches: [match(TESTS, 'npm test', 'test', { exit: 'hidden' })],
    },
    {
      case: 'a run followed by ||',
      command: 'a || b',
      patterns: [A, B],
      matches: [match(A, 'a', '', { exit: 'hidden' }), match(B, 'b', '')],
    },
    {
      case: 'a run in the background',
      command: 'npm test &',
      patterns: [TESTS],
      matches: [match(TESTS, 'npm test', 'test', { exit: 'hidden' })],
    },
    {
      case: 'a chain in the background',
      command: 'a && b &',
      patterns: [A, B],
      matches: [
        match(A, 'a', '', { exit: 'hidden' }),
        match(B, 'b', '', { exit: 'hidden' }),
      ],
    },
    {
      case: 'a chain followed by ;',
      command: 'a && b; c',
      patterns: [A, B, C],
      matches: [
        match(A, 'a', '', { exit: 'hidden' }),
        match(B, 'b', '', { exit: 'hidden' }),
        match(C, 'c', ''),
      ],
    },
    {
      case: 'a pipe into a chain',
      command: 'a | b && c',
      patterns: [A, B, C],
      matches: [
        match(A, 'a', '', { exit: 'hidden' }),
        match(B, 'b', '', { exit: 'chain' }),
        match(C, 'c', ''),
      ],
    },
    {
      case: 'a pipe after set -o pipefail',
      command: 'set -o pipefail; npm test 2>&1 | tail -5',
      patterns: [TESTS],
      matches: [match(TESTS, 'npm test 2>&1', 'test', { exit: 'piped' })],
    },
    {
      case: 'a pipe after a set flag group naming pipefail',
      command: 'set -euo pipefail\na | b && c | d',
      patterns: [A, C],
      matches: [
        match(A, 'a', '', { exit: 'chain' }),
        match(C, 'c', '', { exit: 'piped' }),
      ],
    },
    {
      case: "a pipe after zsh's setopt",
      command: 'setopt PIPE_FAIL && npm test | tail',
      patterns: [TESTS],
      matches: [match(TESTS, 'npm test', 'test', { exit: 'piped' })],
    },
    {
      case: 'a piped subshell that sets pipefail',
      command: '(set -o pipefail; npm test) | tail',
      patterns: [TESTS],
      matches: [match(TESTS, 'npm test', 'test', { exit: 'hidden' })],
    },
    {
      case: 'a piped group that sets pipefail',
      command: '{ set -o pipefail; npm test; } | tail',
      patterns: [TESTS],
      matches: [match(TESTS, 'npm test', 'test', { exit: 'hidden' })],
    },
    {
      case: 'a pipeline element that sets pipefail',
      command: 'set -o pipefail | cat; npm test | tail',
      patterns: [TESTS],
      matches: [match(TESTS, 'npm test', 'test', { exit: 'hidden' })],
    },
    {
      case: 'a pipe after a piped group that set pipefail',
      command: '{ set -o pipefail; true; } | tail; npm test | tail',
      patterns: [TESTS],
      matches: [match(TESTS, 'npm test', 'test', { exit: 'hidden' })],
    },
    {
      case: 'a pipe after a group piped into that set pipefail',
      command: 'true | { true; set -o pipefail; }; npm test | tail',
      patterns: [TESTS],
      matches: [match(TESTS, 'npm test', 'test', { exit: 'hidden' })],
    },
    {
      case: 'a pipe after pipefail set in the background',
      command: 'set -o pipefail & npm test | tail',
      patterns: [TESTS],
      matches: [match(TESTS, 'npm test', 'test', { exit: 'hidden' })],
    },
    {
      case: 'a pipe after pipefail set on a condition',
      command: '[ -n "$CI" ] && set -o pipefail; npm test | tail',
      patterns: [TESTS],
      matches: [match(TESTS, 'npm test', 'test', { exit: 'hidden' })],
    },
    {
      case: 'the last segment of a pipe under pipefail',
      command: 'set -o pipefail; false | npm test',
      patterns: [TESTS],
      matches: [match(TESTS, 'npm test', 'test', { exit: 'piped' })],
    },
    {
      case: 'a piped subshell after pipefail',
      command: 'set -o pipefail; (cd /x && npm test) | tail',
      patterns: [TESTS],
      matches: [
        match(TESTS, 'npm test', 'test', { exit: 'piped', cdFolder: '/x' }),
      ],
    },
    {
      case: 'a pipe after pipefail is turned off',
      command: 'set -o pipefail; set +o pipefail; npm test | tail',
      patterns: [TESTS],
      matches: [match(TESTS, 'npm test', 'test', { exit: 'hidden' })],
    },
    {
      case: 'a pipe after unsetopt',
      command: 'setopt pipefail; unsetopt pipe_fail; npm test | tail',
      patterns: [TESTS],
      matches: [match(TESTS, 'npm test', 'test', { exit: 'hidden' })],
    },
    {
      case: 'a pipe after a subshell that set pipefail',
      command: '(set -o pipefail); npm test | tail',
      patterns: [TESTS],
      matches: [match(TESTS, 'npm test', 'test', { exit: 'hidden' })],
    },
    {
      case: 'a pipe under pipefail followed by ;',
      command: 'set -o pipefail; npm test | tail; echo done',
      patterns: [TESTS],
      matches: [match(TESTS, 'npm test', 'test', { exit: 'hidden' })],
    },
    {
      case: 'a script Python runs',
      command: 'python3 x/unity.py command editor.playmode start',
      patterns: [UNITY_SCRIPT],
      matches: [
        match(
          UNITY_SCRIPT,
          'python3 x/unity.py command editor.playmode start',
          'command editor.playmode start',
        ),
      ],
    },
    {
      case: 'a script against a plain program',
      command: 'python3 x/unity.py command editor.playmode start',
      patterns: [UNITY],
      matches: [],
    },
    {
      case: 'a Python flag before the script',
      command: 'python3 -u x/unity.py command editor.playmode start',
      patterns: [UNITY_SCRIPT],
      matches: [
        match(
          UNITY_SCRIPT,
          'python3 -u x/unity.py command editor.playmode start',
          'command editor.playmode start',
        ),
      ],
    },
    {
      case: 'a cd into a quoted variable',
      command: 'DIR=/x; cd "$DIR" && npm test',
      patterns: [TESTS],
      matches: [match(TESTS, 'npm test', 'test', { cdFolder: '/x' })],
    },
    {
      case: 'a cd into an unset variable',
      command: 'cd "$X" && npm test',
      patterns: [TESTS],
      matches: [match(TESTS, 'npm test', 'test', { cdUnreadable: true })],
    },
    {
      case: 'relative cds chained',
      command: 'cd a && cd b && npm test',
      patterns: [TESTS],
      matches: [match(TESTS, 'npm test', 'test', { cdFolder: 'a/b' })],
    },
    {
      case: 'a home cd after an absolute one',
      command: 'cd /a && cd ~/x && npm test',
      patterns: [TESTS],
      matches: [match(TESTS, 'npm test', 'test', { cdFolder: '~/x' })],
    },
    {
      case: 'a cd into a command substitution',
      command: 'cd $(pwd) && cd b && npm test',
      patterns: [TESTS],
      matches: [match(TESTS, 'npm test', 'test', { cdUnreadable: true })],
    },
    {
      case: 'a flag-only pattern after cd',
      command: 'cd /a && python3 capture.py start',
      patterns: [CAPTURE_START],
      matches: [
        match(CAPTURE_START, 'python3 capture.py start', 'start', {
          cdFolder: '/a',
        }),
      ],
    },
    {
      case: 'a run in a subshell',
      command: '(cd /r && npm test)',
      patterns: [TESTS],
      matches: [match(TESTS, 'npm test', 'test', { cdFolder: '/r' })],
    },
    {
      case: 'a run in a group',
      command: '{ npm test; }',
      patterns: [TESTS],
      matches: [match(TESTS, 'npm test', 'test')],
    },
    {
      case: "a subshell's cd after its )",
      command: '(cd /r && npm run typecheck) && npm test',
      patterns: [TYPECHECK, TESTS],
      matches: [
        match(TYPECHECK, 'npm run typecheck', 'run typecheck', {
          cdFolder: '/r',
          exit: 'chain',
        }),
        match(TESTS, 'npm test', 'test'),
      ],
    },
    {
      case: "an unreadable cd after its subshell's )",
      command: '(cd "$X") && npm test',
      patterns: [TESTS],
      matches: [match(TESTS, 'npm test', 'test')],
    },
    {
      case: "a group's cd after its }",
      command: '{ cd /r && npm run typecheck; } && npm test',
      patterns: [TYPECHECK, TESTS],
      matches: [
        match(TYPECHECK, 'npm run typecheck', 'run typecheck', {
          cdFolder: '/r',
          exit: 'chain',
        }),
        match(TESTS, 'npm test', 'test', { cdFolder: '/r' }),
      ],
    },
    {
      case: 'a redirected subshell into a pipe',
      command: '(npm test) 2>&1 | tail -5',
      patterns: [TESTS],
      matches: [match(TESTS, 'npm test', 'test', { exit: 'hidden' })],
    },
    {
      case: 'a command substitution',
      command: 'echo $(npm test)',
      patterns: [TESTS],
      matches: [],
    },
    {
      case: 'a comment holding a pipe',
      command: 'npm test 2>&1 # then | tail',
      patterns: [TESTS],
      matches: [match(TESTS, 'npm test 2>&1', 'test')],
    },
    {
      case: 'a comment holding a run',
      command: 'echo x # ; npm test',
      patterns: [TESTS],
      matches: [],
    },
  ])('matches $case', ({ command, patterns, matches }) => {
    expect(matchAllCommands(command, patterns)).toEqual(matches);
    expect(matchCommand(command, patterns)).toEqual(matches.at(-1) ?? null);
  });
});

describe('runsInBackground', () => {
  // Breaks if a command left running with `&` reads as a foreground one, an `&` that backgrounds nothing (`&&`, a
  // redirection, a quoted one, a heredoc's) reads as one that does, or a `wait` is not credited with ending the jobs it
  // covers, or is credited with jobs it does not.
  it.each([
    { command: 'nohup npm test > out.log 2>&1 &', expected: true },
    { command: 'sleep 9 & echo started', expected: true },
    { command: '(sleep 9 &)', expected: true },
    { command: 'a & b & wait', expected: false },
    { command: '(a; b) > o & c &\nwait; echo done', expected: false },
    { command: '(a &); wait', expected: true },
    { command: 'a & (b; wait)', expected: true },
    { command: 'a & wait; b &', expected: true },
    { command: 'a & b && wait', expected: true },
    { command: 'a & wait &', expected: true },
    { command: 'a && b', expected: false },
    { command: 'npm test 2>&1', expected: false },
    { command: 'npm test &> out.log', expected: false },
    { command: 'grep "a & b" x.md', expected: false },
    { command: "cat <<'EOF'\na & b\nEOF", expected: false },
  ])('$command: $expected', ({ command, expected }) => {
    expect(runsInBackground(command)).toBe(expected);
  });
});
