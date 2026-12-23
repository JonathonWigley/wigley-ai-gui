import { describe, expect, it } from 'vitest';
import { type ChatEntry, MAIN_AGENT_ID } from '../contracts/agent';
import {
  carriedTextBody,
  withoutCarriedEntry,
  withoutCarriedText,
} from './carried-text';

const MARKER = '[carry-over v1 row row-7]';
const END = '[end of the carried text]';
const CARRIED = `${MARKER}\n**Note**\n\nhalfway there\n${END}`;

function userEntry(
  text: string,
  images: { mediaType: string; data: string }[] = [],
): ChatEntry {
  return {
    kind: 'user',
    id: 'u1',
    at: 1000,
    text,
    images,
    delivery: 'received',
    raw: [{ type: 'user', text }],
  };
}

describe('withoutCarriedText', () => {
  it.each([
    { given: 'text after it', text: `${CARRIED}\nfix it`, expected: 'fix it' },
    { given: 'nothing after it', text: CARRIED, expected: '' },
    {
      given: 'only blank lines after it',
      text: `${CARRIED}\n\n \n`,
      expected: '',
    },
    {
      given: 'blank lines ahead of indented text',
      text: `${CARRIED}\n\n\n  fix it\n\nthen test\n`,
      expected: '  fix it\n\nthen test\n',
    },
    {
      given: 'no marker',
      text: `**Note**\n${END}\nfix it`,
      expected: `**Note**\n${END}\nfix it`,
    },
    {
      given: 'the marker on a later line',
      text: `look\n${CARRIED}\nfix it`,
      expected: `look\n${CARRIED}\nfix it`,
    },
    {
      given: 'no end line',
      text: `${MARKER}\nhalfway there\nsee ${END}`,
      expected: `${MARKER}\nhalfway there\nsee ${END}`,
    },
    {
      given: 'the end line twice',
      text: `${CARRIED}\nfix it\n${END}\nthen test`,
      expected: `fix it\n${END}\nthen test`,
    },
  ])('cuts a text with $given', ({ text, expected }) => {
    expect(withoutCarriedText(text)).toBe(expected);
  });
});

describe('withoutCarriedEntry', () => {
  const image = { mediaType: 'image/png', data: 'iVBORw0K' };
  const reply: ChatEntry = {
    kind: 'assistant',
    id: 'a1',
    at: 1000,
    agentId: MAIN_AGENT_ID,
    text: `${CARRIED}\nfix it`,
    streaming: false,
    raw: [],
  };

  it.each<{ given: string; entry: ChatEntry; expected: ChatEntry | null }>([
    {
      given: 'text left',
      entry: userEntry(`${CARRIED}\n\nfix it`, [image]),
      expected: {
        ...userEntry('fix it', [image]),
        raw: [{ type: 'user', text: `${CARRIED}\n\nfix it` }],
      },
    },
    {
      given: 'only an image left',
      entry: userEntry(CARRIED, [image]),
      expected: {
        ...userEntry('', [image]),
        raw: [{ type: 'user', text: CARRIED }],
      },
    },
    { given: 'nothing left', entry: userEntry(CARRIED), expected: null },
    {
      given: 'no carried text',
      entry: userEntry(''),
      expected: userEntry(''),
    },
    { given: 'another kind', entry: reply, expected: reply },
  ])('reads an entry with $given', ({ entry, expected }) => {
    expect(withoutCarriedEntry(entry)).toEqual(expected);
  });
});

describe('carriedTextBody', () => {
  it.each([
    {
      given: 'both marker lines',
      text: CARRIED,
      expected: '**Note**\n\nhalfway there',
    },
    {
      given: 'a newline after the end line',
      text: `${CARRIED}\n`,
      expected: '**Note**\n\nhalfway there',
    },
    {
      given: 'no end line',
      text: `${MARKER}\nhalfway there`,
      expected: 'halfway there',
    },
    {
      given: 'no marker line',
      text: `halfway there\n${END}`,
      expected: 'halfway there',
    },
    {
      given: 'neither line',
      text: '**Note**\nhalfway there\n',
      expected: '**Note**\nhalfway there\n',
    },
  ])('reads a saved text with $given', ({ text, expected }) => {
    expect(carriedTextBody(text)).toBe(expected);
  });
});
