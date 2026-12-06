import { describe, expect, it } from 'vitest';
import { type MainItemKind, RoundError } from '../contract';
import { BUILT_IN_KINDS } from './kinds/formats';
import { POLL_SCHEMA, pollKind } from './kinds/poll-kind.test-support';
import { parseRound } from './round';
import { memoryReview } from './kinds/memory-review/memory-review.test-support';
import {
  askRoundDescription,
  formsTools,
  reviewToolDefinitions,
} from './tool-definitions';
import { findingOrigins } from '../finding-origins';
import {
  SECURITY_ORIGIN,
  useBuiltInFindingOrigins,
} from '../finding-origins.test-support';
import { findingCardsText } from './kinds/finding/finding-text';

useBuiltInFindingOrigins();

describe('formsTools', () => {
  // Breaks if a tool is dropped from either list, moves between them, or the
  // order changes.
  it('formsTools_ListsEachToolInOrder', () => {
    expect({
      forms: formsTools(BUILT_IN_KINDS).map((each) => each.name),
      review: reviewToolDefinitions().map((each) => each.name),
    }).toEqual({
      forms: ['ask_round', 'collect_last_round'],
      review: [
        'pass_round',
        'answer_round',
        'release_round',
        'return_round',
        'send_back_round',
      ],
    });
  });

  // Breaks if a forms tool's optional flag becomes required or takes the
  // wrong type.
  it.each([
    { name: 'ask_round', key: 'wait', type: 'boolean' },
    { name: 'collect_last_round', key: 'wait', type: 'boolean' },
    { name: 'collect_last_round', key: 'round_id', type: 'string' },
  ])(
    'formsTools_OptionalArgument_IsTypedAndNotRequired: $name $key',
    ({ name, key, type }) => {
      const tool = formsTools(BUILT_IN_KINDS).find(
        (each) => each.name === name,
      );
      const properties = tool?.inputSchema.properties as Record<
        string,
        { type: string }
      >;

      expect(properties[key].type).toBe(type);
      expect(tool?.inputSchema.required ?? []).not.toContain(key);
    },
  );

  // Breaks if a review tool's schema lets a call leave out the round or the
  // callouts its handler refuses without.
  it.each([
    { name: 'release_round', required: ['round_id'] },
    { name: 'return_round', required: ['round_id', 'callouts'] },
    { name: 'send_back_round', required: ['round_id'] },
  ])(
    'formsTools_ReviewTool_RequiresItsArguments: $name',
    ({ name, required }) => {
      const tool = reviewToolDefinitions().find((each) => each.name === name);

      expect(tool?.inputSchema.required).toEqual(required);
    },
  );
});

describe('findingCardsText', () => {
  it('findingCardsText_BuiltIns_ListsEachCard', () => {
    expect(findingCardsText()).toBe(
      'a Defect (caused or pre_existing; actions Fix now, Follow-up, Leave ' +
        'it), a Decision (design; actions Decide now, Plan it, Drop it) or a ' +
        'Nit (nit; actions Fix anyway, Leave it)',
    );
  });
});

interface ArraySchema {
  maxItems?: number;
  items: { required: string[] };
}

function askRoundProperties(
  kinds: readonly MainItemKind[],
): Record<string, unknown> {
  const tool = formsTools(kinds).find((each) => each.name === 'ask_round');
  if (tool === undefined) {
    throw new Error('formsTools has no ask_round');
  }
  return tool.inputSchema.properties as Record<string, unknown>;
}

function itemListSchema(argsKey: string): ArraySchema {
  return askRoundProperties(BUILT_IN_KINDS)[argsKey] as ArraySchema;
}

function roundWith(argsKey: string, items: unknown[]): unknown {
  return { heading: 'H', [argsKey]: items };
}

describe('formsTools ask_round schema', () => {
  it.each([
    {
      argsKey: 'notices',
      item: { title: 'Renamed the helper', context: 'One line.' },
    },
    {
      argsKey: 'findings',
      item: {
        title: 'Stale cache',
        origin: 'caused',
        severity: 'important',
        impact: 'Users see stale data after a reload.',
        finding: 'The cache keeps entries after a reload.',
        proof: '- `cache.ts:40` never clears',
        choices: [{ text: 'Fix it now', reason: 'It is one line.' }],
        recommend: 1,
        recommend_action: 'fix_now',
      },
    },
    {
      argsKey: 'questions',
      item: {
        title: 'Naming',
        summary: 'Which name should win?',
        context: 'Two modules do the same thing.',
        choices: ['module_a', 'module_b'],
        recommend: 2,
        rationale: 'module_b is referenced elsewhere.',
      },
    },
    { argsKey: 'memory_reviews', item: memoryReview() },
    {
      argsKey: 'memory_reviews',
      item: memoryReview({
        replacement: 'Ask before a push past PR protection.',
        sources: '`managers/D7`',
        recommend: 3,
      }),
    },
  ])(
    'publishes the $argsKey required fields that parseRound enforces, and no item cap',
    ({ argsKey, item }) => {
      const schema = itemListSchema(argsKey);
      const many = Array.from({ length: 61 }, () => item);
      const parse = (args: unknown) => parseRound(BUILT_IN_KINDS, args);

      expect(schema.maxItems).toBeUndefined();
      expect(() => parse(roundWith(argsKey, many))).not.toThrow();
      expect(() =>
        parse(roundWith(argsKey, [{ ...item, unpublished: 1 }])),
      ).toThrow(RoundError);
      for (const field of schema.items.required) {
        const missing: Record<string, unknown> = { ...item };
        delete missing[field];

        expect(() => parse(roundWith(argsKey, [missing])), field).toThrow(
          RoundError,
        );
      }
    },
  );

  it('askRoundSchema_ListsRegisteredOrigins', () => {
    const originEnum = () => {
      const findings = askRoundProperties(BUILT_IN_KINDS).findings as {
        items: { properties: { origin: { enum: string[] } } };
      };
      return findings.items.properties.origin.enum;
    };
    const registration = findingOrigins.register(SECURITY_ORIGIN);

    expect(originEnum()).toContain('security');
    registration.dispose();
    expect(originEnum()).toEqual(['caused', 'pre_existing', 'design', 'nit']);
  });

  it("adds a registered kind's list, with its schema, after the questions", () => {
    const properties = askRoundProperties([...BUILT_IN_KINDS, pollKind]);

    expect(Object.keys(properties).slice(-2)).toEqual(['questions', 'polls']);
    expect(properties.polls).toEqual(POLL_SCHEMA);
  });
});

describe('askRoundDescription', () => {
  // Breaks if a registered kind is left out of the item list or the answer
  // lists, or the kinds leave registration order.
  it('askRoundDescription_NamesEachRegisteredKind', () => {
    const description = askRoundDescription([...BUILT_IN_KINDS, pollKind]);

    expect(description).toContain(
      'notice, finding, memory review, question or poll',
    );
    expect(description).toContain("polls in 'polls'");
  });
});
