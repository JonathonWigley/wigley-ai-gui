import { describe, expect, it } from 'vitest';
import { harnessRegistryOf } from '../../../shared/agent-harness-registry.test-support';
import {
  FAKE_COLD_TEXT,
  type FakeAgentCall,
  type FakeAgentProcessRecord,
} from '../../../shared/fake-agent-harness';
import { createMemoryFiles } from '../../../shared/memory-files';
import { posixPaths } from '../../../shared/paths/posix-paths';
import {
  type OwnRestartSelfTestDeps,
  ownRestartSelfTestScript,
} from './selftest-script';
import { STAND_IN_NOTE_PROMPT } from './stand-in';

const GO_ON = 'Go on with the plan.';
const CARRIED = `[carry-over v1 row r number 1]\n# Carried over\n[end of the carried text]\n${GO_ON}`;
const WAKE = 'The user answered. round_id f1';

function unused(): never {
  throw new Error('not used');
}

function script() {
  const deps: OwnRestartSelfTestDeps = {
    homeDir: '/home',
    files: createMemoryFiles(),
    paths: posixPaths,
    timers: { set: unused, clear: unused },
    userConfig: { read: unused, writeSettings: unused, writeKeymap: unused },
    harnesses: harnessRegistryOf([]),
    chat: { launch: unused, send: unused, closeSessionsIn: unused },
    sessions: { connect: unused, activate: unused },
    onTurnFinished: unused,
    isCovered: unused,
  };
  return ownRestartSelfTestScript(deps);
}

function recordOf(
  sessionId: string,
  texts: readonly string[],
  { resume = false, ended = false, extra = [] as FakeAgentCall[] } = {},
): FakeAgentProcessRecord {
  const sends: FakeAgentCall[] = texts.map((text) => ({
    method: 'send',
    text,
    imageCount: 0,
  }));
  return {
    request: { resume },
    sessionId,
    calls: [...sends, ...extra],
    ended,
  } as FakeAgentProcessRecord;
}

const FIRST_SENDS = [FAKE_COLD_TEXT, STAND_IN_NOTE_PROMPT];
const first = recordOf('s1', FIRST_SENDS, { ended: true });

describe('ownRestartSelfTestScript', () => {
  it.each<{
    given: string;
    records: FakeAgentProcessRecord[];
    faults: RegExp[];
  }>([
    {
      given: 'a good run',
      records: [first, recordOf('s2', [CARRIED, WAKE])],
      faults: [],
    },
    {
      given: 'a compaction in place of the restart',
      records: [
        recordOf('s1', [FAKE_COLD_TEXT, GO_ON, WAKE], {
          extra: [{ method: 'compact' }],
        }),
      ],
      faults: [
        /1 processes started/,
        /never ended/,
        /first process was sent/,
        /wake/,
      ],
    },
    {
      given: 'the message written twice',
      records: [first, recordOf('s2', [CARRIED, GO_ON, WAKE])],
      faults: [/went out 2 times/],
    },
    {
      given: 'the wake at the old process',
      records: [
        recordOf('s1', [...FIRST_SENDS, WAKE], { ended: true }),
        recordOf('s2', [CARRIED]),
      ],
      faults: [/first process was sent/, /wake/],
    },
    {
      given: 'a resumed second process',
      records: [first, recordOf('s1', [CARRIED, WAKE], { resume: true })],
      faults: [/no new conversation/],
    },
  ])('problems_Records_NamesEachFault: $given', ({ records, faults }) => {
    const problems = script().problems({
      opened: {
        content: [],
        structuredContent: { outcome: 'open', round_id: 'f1' },
      },
      records,
    });

    expect(problems).toEqual(
      faults.map((fault) => expect.stringMatching(fault)),
    );
  });

  it('groups_Switch_OnFirstAndOffLast', () => {
    const steps = script().groups.flatMap((group) => group.steps);
    const written = [steps[0], steps[steps.length - 1]].map((step) =>
      JSON.parse(step.writeFile?.text ?? 'null'),
    );

    expect(written).toEqual([{ 'own-restart': { workers: true } }, {}]);
  });
});
