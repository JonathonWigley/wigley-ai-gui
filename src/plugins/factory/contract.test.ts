import { describe, expect, it } from 'vitest';
import { decisionKey } from './contract';

describe('decisionKey', () => {
  it('decisionKey_JoinsFactoryAndSlug', () => {
    expect(decisionKey('retro', 'a-b')).toBe('retro/a-b');
  });
});
