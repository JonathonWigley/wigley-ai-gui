import { describe, expect, it, vi } from 'vitest';
import { createMemoryFiles } from '../../../shared/memory-files';
import { posixPaths } from '../../../shared/paths/posix-paths';
import {
  createWorkerBriefs,
  workerBriefBlock,
  workerRulesBlock,
} from './worker-rules';

const settled = () => new Promise((settle) => setImmediate(settle));

const BRIEF = 'Hermes runs on the shared host.\nReply in the Slack thread.';

const FOLDERS: Record<string, string> = {
  hermes: '/domains/hermes',
  managers: '/domains/managers',
};

const FIRST_RULE = '1. Send every form with ask_round.';
const SECOND_RULE = '2. Never post to a closed predecessor manager row.';

describe('workerRulesBlock', () => {
  // Breaks if a node loses its heading, the output keeps its trailing newline, or an empty file pins a bare heading.
  it.each<{ case: string; output: string; block: string | null }>([
    {
      case: 'the stored form, one final newline',
      output: `${FIRST_RULE}\n${SECOND_RULE}\n`,
      block: `Rules from n:\n${FIRST_RULE}\n${SECOND_RULE}`,
    },
    {
      case: 'trailing newlines trimmed',
      output: `${FIRST_RULE}\n\n\n`,
      block: `Rules from n:\n${FIRST_RULE}`,
    },
    { case: 'empty output', output: '', block: null },
    { case: 'whitespace output', output: ' \n\t\n', block: null },
  ])('workerRulesBlock_HeadingThenOutput ($case)', ({ output, block }) => {
    expect(workerRulesBlock('n', output)).toBe(block);
  });
});

describe('workerBriefBlock', () => {
  // Breaks if a brief loses its heading, keeps its trailing newline, or an empty file pins a bare heading.
  it.each<{ case: string; text: string; block: string | null }>([
    {
      case: 'the stored form, one final newline',
      text: `${BRIEF}\n`,
      block: `Brief from hermes:\n${BRIEF}`,
    },
    { case: 'empty file', text: '', block: null },
    { case: 'whitespace file', text: ' \n\t\n', block: null },
  ])('workerBriefBlock_HeadingThenText ($case)', ({ text, block }) => {
    expect(workerBriefBlock('hermes', text)).toBe(block);
  });
});

describe('createWorkerBriefs', () => {
  // Breaks if a node's worker-brief.md is not read from its domain folder, a node with no file or no folder gets a
  // block or never counts as read, or a node's first read is not told.
  it('createWorkerBriefs_ReadsEachNodesFile', async () => {
    const files = createMemoryFiles();
    await files.write('/domains/hermes/worker-brief.md', `${BRIEF}\n`);
    let changes = 0;
    const briefs = createWorkerBriefs({
      files,
      paths: posixPaths,
      folderOf: (node) => FOLDERS[node] ?? null,
      now: () => 0,
      log: () => {},
      changed: () => {
        changes += 1;
      },
    });

    briefs.refresh(['managers', 'hermes', 'unlisted']);
    await settled();

    expect({
      hermes: briefs.textOf('hermes'),
      managers: briefs.textOf('managers'),
      unlisted: briefs.textOf('unlisted'),
      read: ['managers', 'hermes', 'unlisted'].every((node) =>
        briefs.isRead(node),
      ),
      changes,
    }).toEqual({
      hermes: `Brief from hermes:\n${BRIEF}`,
      managers: null,
      unlisted: null,
      read: true,
      changes: 3,
    });
  });

  it('createWorkerBriefs_FirstReadFails_TellsEndedUnread', async () => {
    const files = createMemoryFiles();
    vi.spyOn(files, 'read').mockRejectedValue(new Error('EIO'));
    let ended = 0;
    const briefs = createWorkerBriefs({
      files,
      paths: posixPaths,
      folderOf: (node) => FOLDERS[node] ?? null,
      now: () => 0,
      log: () => {},
      endedUnread: () => {
        ended += 1;
      },
    });

    briefs.ensure(['hermes']);
    await settled();

    expect(ended).toBe(1);
  });

  // Each step is one `refresh` or `ensure` of `nodes`, `hermes`'s file read answering `file`, an Error rejecting it.
  // Breaks if a failed read drops the last good block or never settles, a failed first read counts as read or is never
  // tried again by `ensure`, or `refresh` keeps a node it no longer lists.
  it.each<{
    case: string;
    steps: {
      call: 'refresh' | 'ensure';
      nodes: string[];
      file: string | Error;
    }[];
    hermes: { text: string | null; read: boolean; settled: boolean };
  }>([
    {
      case: 'a failed read after a good one keeps the block',
      steps: [
        { call: 'refresh', nodes: ['hermes'], file: `${BRIEF}\n` },
        { call: 'refresh', nodes: ['hermes'], file: new Error('EIO') },
      ],
      hermes: {
        text: `Brief from hermes:\n${BRIEF}`,
        read: true,
        settled: true,
      },
    },
    {
      case: 'a failed first read leaves the node unread',
      steps: [{ call: 'refresh', nodes: ['hermes'], file: new Error('EIO') }],
      hermes: { text: null, read: false, settled: true },
    },
    {
      case: 'ensure reads a node whose first read failed again',
      steps: [
        { call: 'refresh', nodes: ['hermes'], file: new Error('EIO') },
        { call: 'ensure', nodes: ['hermes'], file: `${BRIEF}\n` },
      ],
      hermes: {
        text: `Brief from hermes:\n${BRIEF}`,
        read: true,
        settled: true,
      },
    },
    {
      case: 'refresh forgets a node it no longer lists',
      steps: [
        { call: 'refresh', nodes: ['hermes'], file: `${BRIEF}\n` },
        { call: 'refresh', nodes: ['managers'], file: `${BRIEF}\n` },
      ],
      hermes: { text: null, read: false, settled: false },
    },
  ])(
    'createWorkerBriefs_HoldsLastGoodRead ($case)',
    async ({ steps, hermes }) => {
      let file: string | Error = '';
      const briefs = createWorkerBriefs({
        files: {
          read: async () => {
            if (file instanceof Error) {
              throw file;
            }
            return file;
          },
        },
        paths: posixPaths,
        folderOf: (node) => FOLDERS[node] ?? null,
        now: () => 0,
        log: () => {},
      });

      for (const step of steps) {
        file = step.file;
        briefs[step.call](step.nodes);
        await settled();
      }

      expect({
        text: briefs.textOf('hermes'),
        read: briefs.isRead('hermes'),
        settled: briefs.isSettled('hermes'),
      }).toEqual(hermes);
    },
  );
});
