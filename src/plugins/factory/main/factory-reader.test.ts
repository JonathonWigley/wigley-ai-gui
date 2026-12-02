import { describe, expect, it } from 'vitest';
import type { FactoryContribution } from '../../../contracts/contributions';
import type {
  ContributionSource,
  ReadResult,
} from '../../contributions/contract';
import { factoryReader } from './factory-reader';

const SOURCE: ContributionSource = {
  pluginName: 'acme',
  pluginKey: 'acme@market',
  version: '1.0.0',
  root: '/plugins/acme',
  harnessId: 'fake',
};

const SECTION: FactoryContribution = {
  report: 'scripts/factory/report.py',
  apply: '/acme:factory apply {decisions}',
  folder: '~/Documents/acme',
};

const refused = (...reasons: string[]): ReadResult<FactoryContribution> => ({
  ok: false,
  reasons,
});

describe('factoryReader', () => {
  it.each<{
    case: string;
    section: unknown;
    expected: ReadResult<FactoryContribution>;
  }>([
    {
      case: 'a whole section',
      section: SECTION,
      expected: { ok: true, value: SECTION },
    },
    {
      case: 'a label is kept',
      section: { ...SECTION, label: 'Acme factories' },
      expected: { ok: true, value: { ...SECTION, label: 'Acme factories' } },
    },
    {
      case: 'an extra key is dropped',
      section: { ...SECTION, schedule: 'weekly' },
      expected: { ok: true, value: SECTION },
    },
    {
      case: 'a report in the plugin root',
      section: { ...SECTION, report: 'report.py' },
      expected: { ok: true, value: { ...SECTION, report: 'report.py' } },
    },
    {
      case: 'a report whose name holds dots',
      section: { ...SECTION, report: 'scripts/..factory/report.py' },
      expected: {
        ok: true,
        value: { ...SECTION, report: 'scripts/..factory/report.py' },
      },
    },
    {
      case: 'an array',
      section: [SECTION],
      expected: refused('"factory" is not an object'),
    },
    {
      case: 'no report',
      section: { apply: SECTION.apply, folder: SECTION.folder },
      expected: refused('report: not a non-empty string'),
    },
    {
      case: 'an absolute report',
      section: { ...SECTION, report: '/opt/acme/report.py' },
      expected: refused('report: not a path inside the plugin'),
    },
    {
      case: 'a Windows drive report',
      section: { ...SECTION, report: 'C:\\acme\\report.py' },
      expected: refused('report: not a path inside the plugin'),
    },
    {
      case: 'a report under the home folder',
      section: { ...SECTION, report: '~/acme/report.py' },
      expected: refused('report: not a path inside the plugin'),
    },
    {
      case: 'a report climbing out with ..',
      section: { ...SECTION, report: 'scripts/../../other/report.py' },
      expected: refused('report: not a path inside the plugin'),
    },
    {
      case: 'a report climbing out with a backslash ..',
      section: { ...SECTION, report: 'scripts\\..\\..\\report.py' },
      expected: refused('report: not a path inside the plugin'),
    },
    {
      case: 'an empty apply',
      section: { ...SECTION, apply: '' },
      expected: refused('apply: not a non-empty string'),
    },
    {
      case: 'an apply without {decisions}',
      section: { ...SECTION, apply: '/acme:factory apply' },
      expected: refused('apply: holds {decisions} 0 times, not once'),
    },
    {
      case: 'an apply with {decisions} twice',
      section: { ...SECTION, apply: '/acme:factory {decisions} {decisions}' },
      expected: refused('apply: holds {decisions} 2 times, not once'),
    },
    {
      case: 'an apply with only space before {decisions}',
      section: { ...SECTION, apply: '  {decisions} now' },
      expected: refused('apply: has no text before {decisions}'),
    },
    {
      case: 'an empty folder',
      section: { ...SECTION, folder: '' },
      expected: refused('folder: not a non-empty string'),
    },
    {
      case: 'a label that is no string',
      section: { ...SECTION, label: 7 },
      expected: refused('label: not a string'),
    },
    {
      case: 'every field wrong, reasons in field order',
      section: { report: 3, apply: null, folder: [], label: true },
      expected: refused(
        'report: not a non-empty string',
        'apply: not a non-empty string',
        'folder: not a non-empty string',
        'label: not a string',
      ),
    },
  ])('factoryReader_Read: $case', ({ section, expected }) => {
    expect(factoryReader.read(section, SOURCE)).toEqual(expected);
  });
});
