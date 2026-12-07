import { describe, expect, it } from 'vitest';
import type { CommandPattern } from '../contracts/contributions';
import {
  type CommandMatch,
  matchAllCommands,
  matchCommand,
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

const match = (
  pattern: CommandPattern,
  words: string,
  fields: Partial<Omit<CommandMatch, 'pattern' | 'words'>> = {},
): CommandMatch => ({
  pattern,
  words: words.split(' '),
  cdFolder: null,
  projectPath: null,
  exit: 'own',
  ...fields,
});

describe('command matching', () => {
  // Breaks on a pattern matched by substring or inside a heredoc, a skipped
  // flag read as a positional, a later pattern beating an earlier one, a cd
  // folder not expanded or chained, and an exit code read through `|` or `;`.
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
      matches: [match(TESTS, 'npm test -- --run', { cdFolder: '/a/b' })],
    },
    {
      case: 'positional words pick the pattern',
      command: 'npm run drive -- key a',
      patterns: [TESTS, LIVE],
      matches: [match(LIVE, 'npm run drive -- key a')],
    },
    {
      case: 'the first pattern in list order',
      command: 'npm run drive -- click x',
      patterns: [DRIVE_CLICK, LIVE],
      matches: [match(DRIVE_CLICK, 'npm run drive -- click x')],
    },
    {
      case: 'a heredoc body',
      command: "cat > t.sh <<'EOF'\nnpm test\nEOF",
      patterns: [TESTS],
      matches: [],
    },
    {
      case: 'a chain into a pipe',
      command: 'npm run typecheck && npm test 2>&1 | tail -5',
      patterns: [TYPECHECK, TESTS],
      matches: [
        match(TYPECHECK, 'npm run typecheck', { exit: 'chain' }),
        match(TESTS, 'npm test 2>&1', { exit: 'hidden' }),
      ],
    },
    {
      case: 'a run followed by ;',
      command: 'npm test; echo done',
      patterns: [TESTS],
      matches: [match(TESTS, 'npm test', { exit: 'hidden' })],
    },
    {
      case: 'a script Python runs',
      command: 'python3 x/unity.py command editor.playmode start',
      patterns: [UNITY_SCRIPT],
      matches: [
        match(UNITY_SCRIPT, 'python3 x/unity.py command editor.playmode start'),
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
        ),
      ],
    },
    {
      case: 'a cd into a quoted variable',
      command: 'DIR=/x; cd "$DIR" && npm test',
      patterns: [TESTS],
      matches: [match(TESTS, 'npm test', { cdFolder: '/x' })],
    },
    {
      case: 'relative cds chained',
      command: 'cd a && cd b && npm test',
      patterns: [TESTS],
      matches: [match(TESTS, 'npm test', { cdFolder: 'a/b' })],
    },
    {
      case: 'a home cd after an absolute one',
      command: 'cd /a && cd ~/x && npm test',
      patterns: [TESTS],
      matches: [match(TESTS, 'npm test', { cdFolder: '~/x' })],
    },
    {
      case: 'a cd into a command substitution',
      command: 'cd $(pwd) && cd b && npm test',
      patterns: [TESTS],
      matches: [match(TESTS, 'npm test', { cdFolder: null })],
    },
    {
      case: 'a flag-only pattern after cd',
      command: 'cd /a && python3 capture.py start',
      patterns: [CAPTURE_START],
      matches: [
        match(CAPTURE_START, 'python3 capture.py start', { cdFolder: '/a' }),
      ],
    },
  ])('matches $case', ({ command, patterns, matches }) => {
    expect(matchAllCommands(command, patterns)).toEqual(matches);
    expect(matchCommand(command, patterns)).toEqual(matches.at(-1) ?? null);
  });
});
