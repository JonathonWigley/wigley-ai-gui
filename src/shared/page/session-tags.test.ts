import { describe, expect, it } from 'vitest';
import { createSessionTags, type SessionTag } from './session-tags';

const LEAD: SessionTag = { text: 'Lead', tone: 'accent-outline' };
const REVIEW: SessionTag = { text: 'Review', tone: 'info' };
const DRAFT: SessionTag = { text: 'Draft', tone: 'neutral' };

type Step =
  | { set: [sessionId: string, sourceId: string, tag: SessionTag | null] }
  | { order: string[] }
  | { forget: string };

describe('session tags', () => {
  it.each<{
    case: string;
    steps: Step[];
    // What the last `set` returned.
    lastChanged?: boolean;
    // Session s2's tags' texts, in order.
    expected: string[];
  }>([
    {
      case: 'sources list in the order each first set a tag',
      steps: [
        { set: ['s1', 'b', REVIEW] },
        { set: ['s1', 'a', LEAD] },
        { set: ['s2', 'a', LEAD] },
        { set: ['s2', 'b', DRAFT] },
      ],
      lastChanged: true,
      expected: ['Draft', 'Lead'],
    },
    {
      case: 'a later set keeps the source in its place',
      steps: [
        { set: ['s2', 'b', REVIEW] },
        { set: ['s2', 'a', LEAD] },
        { set: ['s2', 'b', null] },
        { set: ['s2', 'b', DRAFT] },
      ],
      lastChanged: true,
      expected: ['Draft', 'Lead'],
    },
    {
      case: 'null removes the source tag',
      steps: [
        { set: ['s2', 'a', LEAD] },
        { set: ['s2', 'b', REVIEW] },
        { set: ['s2', 'a', null] },
      ],
      lastChanged: true,
      expected: ['Review'],
    },
    {
      case: 'null for a source with no tag changes nothing',
      steps: [{ set: ['s2', 'a', null] }],
      lastChanged: false,
      expected: [],
    },
    {
      case: 'an equal tag changes nothing',
      steps: [{ set: ['s2', 'a', LEAD] }, { set: ['s2', 'a', { ...LEAD }] }],
      lastChanged: false,
      expected: ['Lead'],
    },
    {
      case: 'a tag of another tone is a change',
      steps: [
        { set: ['s2', 'a', LEAD] },
        { set: ['s2', 'a', { ...LEAD, tone: 'accent' }] },
      ],
      lastChanged: true,
      expected: ['Lead'],
    },
    {
      case: 'a tag of another emphasis is a change, and keeps it',
      steps: [
        { set: ['s2', 'a', LEAD] },
        { set: ['s2', 'a', { ...LEAD, emphasis: 'urgent' }] },
      ],
      lastChanged: true,
      expected: ['Lead urgent'],
    },
    {
      case: 'order places sources together before any has set a tag',
      steps: [
        { order: ['c', 'b'] },
        { set: ['s2', 'b', REVIEW] },
        { set: ['s2', 'a', LEAD] },
        { set: ['s2', 'c', DRAFT] },
      ],
      lastChanged: true,
      expected: ['Draft', 'Review', 'Lead'],
    },
    {
      case: "order moves sources already placed to the first one's place",
      steps: [
        { set: ['s2', 'b', REVIEW] },
        { set: ['s2', 'a', LEAD] },
        { set: ['s2', 'c', DRAFT] },
        { order: ['c', 'b'] },
      ],
      lastChanged: true,
      expected: ['Draft', 'Review', 'Lead'],
    },
    {
      case: 'forget drops the session tags only',
      steps: [
        { set: ['s1', 'a', LEAD] },
        { set: ['s2', 'a', REVIEW] },
        { forget: 's1' },
      ],
      lastChanged: true,
      expected: ['Review'],
    },
    {
      case: 'forget drops every tag of the session',
      steps: [
        { set: ['s2', 'a', LEAD] },
        { set: ['s2', 'b', REVIEW] },
        { forget: 's2' },
      ],
      lastChanged: true,
      expected: [],
    },
  ])(
    'sessionTags_OrdersBySourceAndReportsChanges: $case',
    ({ steps, lastChanged, expected }) => {
      const tags = createSessionTags();
      let changed: boolean | undefined;
      for (const step of steps) {
        if ('set' in step) {
          changed = tags.set(...step.set);
        } else if ('order' in step) {
          tags.order(step.order);
        } else {
          tags.forget(step.forget);
        }
      }

      expect({
        changed,
        texts: tags
          .tagsOf('s2')
          .map((tag) =>
            tag.emphasis === undefined
              ? tag.text
              : `${tag.text} ${tag.emphasis}`,
          ),
      }).toEqual({ changed: lastChanged, texts: expected });
    },
  );
});
