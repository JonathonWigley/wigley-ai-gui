import { describe, expect, it } from 'vitest';
import { MAIN_AGENT_ID } from '../../../contracts/agent';
import type { SessionInfo } from '../../sessions/contract';
import {
  createRulesTool,
  SET_WORKER_RULES,
  WORKER_RULES_MAX,
} from './rules-tool';

const NOT_A_MANAGER =
  'set_worker_rules is for a manager session: this session is not one.';

// Each code point of this rule is two UTF-16 units.
const WIDE = '🙂';

describe('set_worker_rules', () => {
  // Breaks if a refusal is skipped, the length counts UTF-16 units, or the rules miss the commit.
  it.each<{
    given: string;
    isManager?: boolean;
    caller?: string;
    rules: string;
    // What `setRules` resolves to; null when the row stopped being a manager.
    workers?: number | null;
    result: { text: string; isError?: true };
    committed: boolean;
  }>([
    {
      given: 'a row that is no manager',
      isManager: false,
      rules: 'Post first.',
      result: { text: NOT_A_MANAGER, isError: true },
      committed: false,
    },
    {
      given: "a subagent's call",
      caller: 'agent-7',
      rules: 'Post first.',
      result: {
        text: "set_worker_rules is for the manager's main agent, not a subagent.",
        isError: true,
      },
      committed: false,
    },
    {
      given: 'rules one code point over the most',
      rules: WIDE.repeat(WORKER_RULES_MAX + 1),
      result: {
        text: `rules are ${WORKER_RULES_MAX + 1} characters; the most is ${WORKER_RULES_MAX}.`,
        isError: true,
      },
      committed: false,
    },
    {
      given: 'rules at the most, in wide code points',
      rules: WIDE.repeat(WORKER_RULES_MAX),
      workers: 3,
      result: { text: 'Set the rules for 3 workers.' },
      committed: true,
    },
    {
      given: 'a manager untagged before the commit',
      rules: 'Post first.',
      workers: null,
      result: { text: NOT_A_MANAGER, isError: true },
      committed: true,
    },
  ])('call_RefusesOrSets: $given', async (row) => {
    const commits: [string, string][] = [];
    const start = createRulesTool({
      isManager: () => row.isManager ?? true,
      toolCaller: async () => row.caller ?? MAIN_AGENT_ID,
      setRules: async (managerId, rules) => {
        commits.push([managerId, rules]);
        return row.workers === undefined ? 2 : row.workers;
      },
    });
    const session = start({ id: 'row-m', info: {} as SessionInfo });

    const result = await session.call(
      SET_WORKER_RULES,
      { rules: row.rules },
      { toolUseId: 'tool-use-1', signal: new AbortController().signal },
    );

    expect({
      result: { text: result.content[0].text, isError: result.isError },
      commits,
    }).toEqual({
      result: { text: row.result.text, isError: row.result.isError },
      commits: row.committed ? [['row-m', row.rules]] : [],
    });
  });
});
