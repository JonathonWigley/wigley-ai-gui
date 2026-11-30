import { describe, expect, it } from 'vitest';
import {
  type AgentSession,
  errorResult,
  textResult,
} from '../../sessions/contract';
import type { FactoryState, FactoryStepReport } from '../contract';
import { REPORT_FACTORY_STEP_TOOL, startStepTool } from './step-tool';

const CONTEXT = { toolUseId: null, signal: new AbortController().signal };

const STEP: FactoryStepReport = {
  factory: 'retro',
  slug: 'a',
  result: 'done',
  detail: 'abc1234',
};

const RUNNING: FactoryState['apply'] = {
  phase: 'running',
  sessionRow: 'row-7',
  steps: [
    { key: 'retro/a', decision: 'approve', result: 'pending', detail: null },
  ],
};

const session = (
  rowId: string | null,
  sessionId: string | null,
): AgentSession => ({
  id: 'conn-1',
  info: { sessionId, projectDir: '/home/me', harness: null, rowId },
});

describe('startStepTool', () => {
  it.each<{
    case: string;
    apply: FactoryState['apply'];
    caller: AgentSession;
    records: boolean;
  }>([
    {
      case: 'the apply row',
      apply: RUNNING,
      caller: session('row-7', null),
      records: true,
    },
    {
      case: "the apply row's host session",
      apply: RUNNING,
      caller: session(null, 'host-7'),
      records: true,
    },
    {
      case: 'another session',
      apply: RUNNING,
      caller: session('row-8', 'host-8'),
      records: false,
    },
    {
      case: 'no running apply',
      apply: { ...RUNNING, phase: 'done' },
      caller: session('row-7', 'host-7'),
      records: false,
    },
  ])('reportFactoryStep_Scope: $case', async ({ apply, caller, records }) => {
    const recorded: FactoryStepReport[] = [];
    const tool = startStepTool({
      apply: () => apply,
      hostSessionOf: (rowId) => (rowId === 'row-7' ? 'host-7' : null),
      record: (step) => {
        recorded.push(step);
        return null;
      },
    })(caller);

    const result = await tool.call(
      REPORT_FACTORY_STEP_TOOL.name,
      STEP,
      CONTEXT,
    );

    expect(result).toEqual(
      records
        ? textResult('Recorded.')
        : errorResult(
            'report_factory_step answers only the apply session Factory started.',
          ),
    );
    expect(recorded).toEqual(records ? [STEP] : []);
  });

  it("answers the record's refusal as an error", async () => {
    const tool = startStepTool({
      apply: () => RUNNING,
      hostSessionOf: () => null,
      record: () => 'retro/z is not a decision in this apply.',
    })(session('row-7', null));

    const result = await tool.call(
      REPORT_FACTORY_STEP_TOOL.name,
      { ...STEP, slug: 'z' },
      CONTEXT,
    );

    expect(result).toEqual(
      errorResult('retro/z is not a decision in this apply.'),
    );
  });
});
