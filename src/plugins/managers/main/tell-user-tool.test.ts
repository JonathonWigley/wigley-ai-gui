import { describe, expect, it } from 'vitest';
import type { SessionInfo } from '../../sessions/contract';
import { TELL_USER } from '../contract';
import { createTellUserTool } from './tell-user-tool';

describe('tell_user', () => {
  // Breaks if a non-manager marks a row, a blank text is accepted, or a manager's text is not acknowledged and marked.
  it.each<{
    given: string;
    isManager: boolean;
    args: unknown;
    result: { text: string; isError?: true };
    marked: string[];
  }>([
    {
      given: 'a manager with text',
      isManager: true,
      args: { text: 'Done' },
      result: { text: "Shown in the user's chat." },
      marked: ['row-m'],
    },
    {
      given: 'a row that is no manager',
      isManager: false,
      args: { text: 'Done' },
      result: {
        text: 'tell_user is for a manager session: this session is not one.',
        isError: true,
      },
      marked: [],
    },
    {
      given: 'a manager with whitespace text',
      isManager: true,
      args: { text: '  ' },
      result: { text: 'text must be non-blank markdown', isError: true },
      marked: [],
    },
  ])('call_MarksTheCallersRow: $given', async (row) => {
    const marked: string[] = [];
    const start = createTellUserTool({
      isManager: () => row.isManager,
      mark: (rowId) => marked.push(rowId),
    });
    const session = start({ id: 'row-m', info: {} as SessionInfo });

    const result = await session.call(TELL_USER, row.args, {
      toolUseId: 'tool-use-1',
      signal: new AbortController().signal,
    });

    expect({
      result: { text: result.content[0].text, isError: result.isError },
      marked,
    }).toEqual({
      result: { text: row.result.text, isError: row.result.isError },
      marked: row.marked,
    });
  });
});
