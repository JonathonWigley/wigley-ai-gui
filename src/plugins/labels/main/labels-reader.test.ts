import { describe, expect, it } from 'vitest';
import type { LabelsContribution } from '../../../contracts/contributions';
import type {
  ContributionSource,
  ReadResult,
} from '../../contributions/contract';
import { labelsReader } from './labels-reader';

const SOURCE: ContributionSource = {
  pluginName: 'acme',
  pluginKey: 'acme@market',
  version: '1.0.0',
  root: '/plugins/acme',
  harnessId: 'claude',
};

const HOME_SCRIPT = '~/wigley-agents/tools/doc-trial/doc-trial';

const accepted = (script: string): ReadResult<LabelsContribution> => ({
  ok: true,
  value: { script },
});

const refused = (...reasons: string[]): ReadResult<LabelsContribution> => ({
  ok: false,
  reasons,
});

const NOT_A_PATH = 'script: not a path from / or ~';

describe('labelsReader', () => {
  it.each<{
    given: string;
    section: unknown;
    result: ReadResult<LabelsContribution>;
  }>([
    {
      given: 'a path from ~/',
      section: { script: HOME_SCRIPT },
      result: accepted(HOME_SCRIPT),
    },
    {
      given: 'a path from /',
      section: { script: '/opt/doc-trial/doc-trial' },
      result: accepted('/opt/doc-trial/doc-trial'),
    },
    {
      given: 'a path from a drive letter',
      section: { script: 'C:\\tools\\doc-trial\\doc-trial' },
      result: accepted('C:\\tools\\doc-trial\\doc-trial'),
    },
    {
      given: 'a path from ~\\',
      section: { script: '~\\tools\\doc-trial' },
      result: accepted('~\\tools\\doc-trial'),
    },
    {
      given: 'a path from \\',
      section: { script: '\\x' },
      result: accepted('\\x'),
    },
    {
      given: 'a drive-relative path',
      section: { script: 'C:doc-trial' },
      result: refused(NOT_A_PATH),
    },
    {
      given: 'an extra key',
      section: { script: HOME_SCRIPT, extra: 'x' },
      result: accepted(HOME_SCRIPT),
    },
    {
      given: 'not an object',
      section: [],
      result: refused('"labels" is not an object'),
    },
    { given: 'no script', section: {}, result: refused(NOT_A_PATH) },
    {
      given: 'an empty script',
      section: { script: '' },
      result: refused(NOT_A_PATH),
    },
    {
      given: 'a script that is not a string',
      section: { script: 4 },
      result: refused(NOT_A_PATH),
    },
    {
      given: 'a relative path',
      section: { script: 'bin/doc-trial' },
      result: refused(NOT_A_PATH),
    },
    {
      given: 'a bare program name',
      section: { script: 'doc-trial' },
      result: refused(NOT_A_PATH),
    },
  ])('read_AcceptsOrRefusesWithReasons_given $given', ({ section, result }) => {
    expect(labelsReader.read(section, SOURCE)).toEqual(result);
  });
});
