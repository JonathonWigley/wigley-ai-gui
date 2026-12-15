import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ProgramCandidate } from '../../../contracts/platform';
import { createNodeFiles } from '../../../main/files/node-files';
import { hostNodeProcesses } from '../../../main/processes/node-processes.test-support';
import { osPlatform } from '../../../shared/os-platform';
import { posixPaths } from '../../../shared/paths/posix-paths';
import { windowsPaths } from '../../../shared/paths/windows-paths';
import { readLedgers, readLedgerShow } from './intake-state';
import {
  MANAGERS_FIXTURE_DOMAIN,
  withStandInIntake,
  writeManagersFixture,
} from './selftest-fixture';

const TITLE = 'self-test boss';

describe('the stand-in intake', () => {
  let home: string;
  const os = osPlatform(process.platform);
  const paths = os === 'windows' ? windowsPaths : posixPaths;
  const files = createNodeFiles({
    trashItem: () => Promise.reject(new Error('no fixture test trashes')),
    os,
  });
  const processes = hostNodeProcesses();

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'managers-fixture-'));
  });
  afterEach(() => {
    rmSync(home, { recursive: true, force: true });
  });

  const intake = async (): Promise<ProgramCandidate> => {
    const standIn = withStandInIntake(
      processes,
      writeManagersFixture({ files, paths }, home, TITLE),
    );
    const program = await standIn.resolveProgram('intake');
    if (program === null) {
      throw new Error('no Python to run the stand-in');
    }
    return program;
  };

  const run = async (program: ProgramCandidate, args: string[]) =>
    processes.run(program.command, [...program.args, ...args]);

  // Breaks when the stand-in's output drifts from what the initiatives watch reads, so the self-test's boss would
  // lose its domain and every worker attach would be refused again.
  it('GIVEN the fixture WHEN the watch lists and shows its ledgers THEN one domain names the manager, with no items', async () => {
    const program = await intake();

    const listed = readLedgers(
      (await run(program, ['ledgers', '--json'])).stdout,
    );
    const shown = readLedgerShow(
      (await run(program, ['show', MANAGERS_FIXTURE_DOMAIN, '--json'])).stdout,
    );

    expect(listed).toEqual({
      kind: 'ok',
      ledgers: [
        {
          ledger: MANAGERS_FIXTURE_DOMAIN,
          kind: 'domain',
          managerSession: TITLE,
          path: paths.join(
            home,
            'dev/managers-fixture/domains',
            MANAGERS_FIXTURE_DOMAIN,
            'intake.jsonl',
          ),
          parent: null,
        },
      ],
    });
    expect(shown).toEqual({
      kind: 'ok',
      ledger: MANAGERS_FIXTURE_DOMAIN,
      managerSession: TITLE,
      initiatives: [],
      skipped: [],
      renamed: [],
      renamedUnread: false,
    });
  });

  // Breaks if a capture prints no new id or repeats one, so the board writer's capture rejects in every self-test, a
  // card write prints no outcome line, so every board write fails, or a write leaves no record of its arguments.
  it('GIVEN the fixture WHEN two captures and a link run THEN each prints its written outcome, the captures I1 then I2, and writes.jsonl holds every argument list', async () => {
    const program = await intake();
    const first = ['capture', MANAGERS_FIXTURE_DOMAIN, '--text', 'one'];
    const second = ['capture', MANAGERS_FIXTURE_DOMAIN, '--text', 'two'];
    const link = ['link', MANAGERS_FIXTURE_DOMAIN, 'I1', '--row', 'r1'];
    const outcome = (id: string, event: string) => ({
      version: 1,
      outcome: 'written',
      ledger: MANAGERS_FIXTURE_DOMAIN,
      id,
      events: [event],
      reasons: [],
    });

    const printed: unknown[] = [];
    for (const args of [first, second, link]) {
      printed.push(JSON.parse((await run(program, args)).stdout) as unknown);
    }
    const writes = readFileSync(
      join(
        home,
        'dev/managers-fixture/domains',
        MANAGERS_FIXTURE_DOMAIN,
        'writes.jsonl',
      ),
      'utf8',
    )
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => JSON.parse(line) as unknown);

    expect({ printed, writes }).toEqual({
      printed: [
        outcome('I1', 'add'),
        outcome('I2', 'add'),
        outcome('I1', 'link'),
      ],
      writes: [first, second, link],
    });
  });

  it('GIVEN the fixture WHEN another ledger is shown THEN it exits 2, as intake does for a ledger it does not know', async () => {
    const program = await intake();

    const result = await run(program, ['show', 'other', '--json']);

    expect(result.code).toBe(2);
  });

  it('GIVEN the stand-in WHEN another program is resolved THEN it resolves as the runner resolves it', async () => {
    const standIn = withStandInIntake(processes, Promise.resolve('unused'));

    expect(await standIn.resolveProgram('decision')).toEqual(
      await processes.resolveProgram('decision'),
    );
  });
});
