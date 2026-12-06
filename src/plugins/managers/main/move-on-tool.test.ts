import { describe, expect, it } from 'vitest';
import type { SessionInfo } from '../../sessions/contract';
import { createMoveOnTool, MOVE_ON } from './move-on-tool';

describe('move_on', () => {
  // Breaks if a non-manager releases a hold, the count is lost, or a manager with no hold is told it moved on.
  it.each<{
    given: string;
    isManager: boolean;
    // What the mailbox's `release` resolves to; null when no hold is up.
    waiting: number | null;
    result: { text: string; isError?: true };
    released: string[];
  }>([
    {
      given: 'a held manager',
      isManager: true,
      waiting: 3,
      result: {
        text: 'Moved on: 3 waiting items arrive oldest first after this turn.',
      },
      released: ['row-m'],
    },
    {
      given: 'a manager with no hold up',
      isManager: true,
      waiting: null,
      result: { text: 'Nothing waits: no hold is up.' },
      released: ['row-m'],
    },
    {
      given: 'a row that is no manager',
      isManager: false,
      waiting: 3,
      result: {
        text: 'move_on is for a manager session: this session is not one.',
        isError: true,
      },
      released: [],
    },
  ])('call_ReleasesTheCallersHold: $given', async (row) => {
    const released: string[] = [];
    const start = createMoveOnTool({
      isManager: () => row.isManager,
      release: async (rowId) => {
        released.push(rowId);
        return row.waiting;
      },
    });
    const session = start({ id: 'row-m', info: {} as SessionInfo });

    const result = await session.call(
      MOVE_ON,
      {},
      { toolUseId: 'tool-use-1', signal: new AbortController().signal },
    );

    expect({
      result: { text: result.content[0].text, isError: result.isError },
      released,
    }).toEqual({
      result: { text: row.result.text, isError: row.result.isError },
      released: row.released,
    });
  });
});
