import { describe, expect, it } from 'vitest';
import type { ChecksContribution } from '../../../contracts/contributions';
import type {
  ContributionSource,
  ReadResult,
  Strategy,
} from '../../contributions/contract';
import { checksReader, mergedChecks } from './checks-reader';

const SOURCE: ContributionSource = {
  pluginName: 'acme',
  pluginKey: 'acme@market',
  version: '1.0.0',
  root: '/plugins/acme',
  harnessId: 'claude',
};

const TESTS = { kind: 'tests', program: 'npm', words: ['test'] };
const LIVE = {
  kind: 'live',
  repo: 'acme-app',
  paths: ['src/**/page/**', 'styles/*.css'],
  whole: true,
  program: 'npm',
  words: ['run', 'drive', 'click'],
  valueFlags: ['--port'],
};
const TEST_FILES = {
  repo: 'acme-app',
  files: ['**/*.test.ts'],
  skipMarkers: ['it.skip(', 'describe.skip('],
};

// A valid section with `commands[0]` replaced by `command`.
const withCommand = (command: unknown) => ({ commands: [command] });
// A valid section with `testFiles[0]` replaced by `entry`.
const withTestFiles = (entry: unknown) => ({ testFiles: [entry] });

const refused = (...reasons: string[]): ReadResult<ChecksContribution> => ({
  ok: false,
  reasons,
});

describe('checksReader', () => {
  it.each<{
    given: string;
    section: unknown;
    result: ReadResult<ChecksContribution>;
  }>([
    {
      given: 'a bare command',
      section: { commands: [TESTS] },
      result: {
        ok: true,
        value: { commands: [{ ...TESTS, valueFlags: [] }], testFiles: [] },
      },
    },
    {
      given: 'every field set',
      section: { commands: [TESTS, LIVE], testFiles: [TEST_FILES] },
      result: {
        ok: true,
        value: {
          commands: [{ ...TESTS, valueFlags: [] }, LIVE],
          testFiles: [TEST_FILES],
        },
      },
    },
    {
      given: 'test files with no skip markers and no repo',
      section: withTestFiles({ files: ['tests/**'], skipMarkers: [] }),
      result: {
        ok: true,
        value: {
          commands: [],
          testFiles: [{ files: ['tests/**'], skipMarkers: [] }],
        },
      },
    },
    {
      given: 'fields neither list reads',
      section: {
        commands: [
          {
            ...TESTS,
            projectPathFlag: 'no-dash',
            projectPathVariable: '$X',
            note: 1,
          },
        ],
        extra: true,
      },
      result: {
        ok: true,
        value: { commands: [{ ...TESTS, valueFlags: [] }], testFiles: [] },
      },
    },
    {
      given: 'not an object',
      section: [],
      result: refused('"checks" is not an object'),
    },
    {
      given: 'commands that are not a list',
      section: { commands: TESTS },
      result: refused('commands: not a list of command patterns'),
    },
    {
      given: 'a test files entry that is not an object',
      section: { testFiles: ['**/*.test.ts'] },
      result: refused('testFiles: not a list of test files'),
    },
    {
      given: 'an empty kind and test files with no files',
      section: {
        commands: [TESTS, { ...TESTS, kind: '' }],
        testFiles: [TEST_FILES, { skipMarkers: [] }],
      },
      result: refused(
        'commands[1].kind: not a non-empty string',
        'testFiles[1].files: not a non-empty array',
      ),
    },
    {
      given: 'an empty repo',
      section: withCommand({ ...TESTS, repo: '' }),
      result: refused('commands[0].repo: not a non-empty string'),
    },
    {
      given: 'paths holding a number',
      section: withCommand({ ...TESTS, paths: ['src/**', 3] }),
      result: refused('commands[0].paths[1]: not a non-empty string'),
    },
    {
      given: 'no paths',
      section: withCommand({ ...TESTS, paths: [] }),
      result: refused('commands[0].paths: not a non-empty array'),
    },
    {
      given: 'paths that are a string',
      section: withCommand({ ...TESTS, paths: 'src/**' }),
      result: refused('commands[0].paths: not an array'),
    },
    {
      given: 'whole as a string',
      section: withCommand({ ...TESTS, whole: 'yes' }),
      result: refused('commands[0].whole: not a boolean'),
    },
    {
      given: 'a program holding a slash',
      section: withCommand({ ...TESTS, program: '/usr/bin/npm' }),
      result: refused('commands[0].program: not a program name'),
    },
    {
      given: 'no words',
      section: withCommand({ ...TESTS, words: [] }),
      result: refused('commands[0].words: not a list of words'),
    },
    {
      given: 'a value flag with no dash',
      section: withCommand({ ...TESTS, valueFlags: ['port'] }),
      result: refused('commands[0].valueFlags: not a list of flags'),
    },
    {
      given: 'an empty file glob',
      section: withTestFiles({ ...TEST_FILES, files: ['src/**', ''] }),
      result: refused('testFiles[0].files[1]: not a non-empty string'),
    },
    {
      given: 'no skip markers',
      section: withTestFiles({ files: ['src/**'] }),
      result: refused('testFiles[0].skipMarkers: not an array'),
    },
    {
      given: 'an empty skip marker',
      section: withTestFiles({ ...TEST_FILES, skipMarkers: ['it.skip(', ''] }),
      result: refused('testFiles[0].skipMarkers[1]: not a non-empty string'),
    },
  ])('read_AcceptsOrRefusesWithReasons_given $given', ({ section, result }) => {
    expect(checksReader.read(section, SOURCE)).toEqual(result);
  });
});

describe('mergedChecks', () => {
  it('mergedChecks_ConcatenatesEveryStrategyInSourceOrder', () => {
    const strategy = (
      id: string,
      value: ChecksContribution,
    ): Strategy<ChecksContribution> => ({
      id,
      label: id,
      source: { ...SOURCE, pluginName: id },
      value,
    });
    const tests = { ...TESTS, valueFlags: [] };
    const otherFiles = { files: ['Tests/**/*.cs'], skipMarkers: ['[Ignore'] };

    const merged = mergedChecks([
      strategy('app', { commands: [tests], testFiles: [TEST_FILES] }),
      strategy('wigley', { commands: [LIVE], testFiles: [otherFiles] }),
    ]);

    expect(merged).toEqual({
      commands: [tests, LIVE],
      testFiles: [TEST_FILES, otherFiles],
    });
  });
});
