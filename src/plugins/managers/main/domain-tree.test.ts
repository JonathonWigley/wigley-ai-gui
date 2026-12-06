import { describe, expect, it } from 'vitest';
import {
  chainOf,
  nodesOfDomains,
  type RowNode,
  rootFirst,
} from './domain-tree';

type Parents = Record<string, string | null>;

describe('chainOf', () => {
  // Breaks if the chain is not root first, drops a parent intake does not list, loops on a cycle, or loses the domain.
  it.each<{ case: string; parents: Parents; domain: string; chain: string[] }>([
    { case: 'a root', parents: { r: null }, domain: 'r', chain: ['r'] },
    {
      case: 'a child',
      parents: { r: null, c: 'r' },
      domain: 'c',
      chain: ['r', 'c'],
    },
    {
      case: 'a grandchild',
      parents: { r: null, c: 'r', g: 'c' },
      domain: 'g',
      chain: ['r', 'c', 'g'],
    },
    {
      case: 'an unknown parent tops the chain',
      parents: { c: 'zz' },
      domain: 'c',
      chain: ['zz', 'c'],
    },
    {
      case: 'a cycle stops at the repeated node',
      parents: { a: 'b', b: 'a' },
      domain: 'a',
      chain: ['b', 'a'],
    },
    { case: 'an unlisted domain', parents: {}, domain: 'x', chain: ['x'] },
  ])('chainOf_RootFirst ($case)', ({ parents, domain, chain }) => {
    expect(chainOf(parents, domain)).toEqual(chain);
  });
});

describe('rootFirst', () => {
  // Breaks if domains keep the given order, sort by name over depth, or tie-break other than by name.
  it.each<{
    case: string;
    parents: Parents;
    domains: string[];
    sorted: string[];
  }>([
    {
      case: 'the root before its child',
      parents: { m: null, a: 'm' },
      domains: ['a', 'm'],
      sorted: ['m', 'a'],
    },
    {
      case: 'two roots by name',
      parents: { a: null, b: null },
      domains: ['b', 'a'],
      sorted: ['a', 'b'],
    },
    {
      case: 'depth over name, then name',
      parents: { z: null, y: 'z', b: 'z', a: 'b' },
      domains: ['a', 'y', 'b', 'z'],
      sorted: ['z', 'b', 'y', 'a'],
    },
    { case: 'none', parents: {}, domains: [], sorted: [] },
  ])('rootFirst_DepthThenName ($case)', ({ parents, domains, sorted }) => {
    expect(rootFirst(parents, domains)).toEqual(sorted);
  });
});

describe('nodesOfDomains', () => {
  // Breaks if a shared ancestor repeats, a node comes out of root-first order, or an owned root reads as passed down.
  it.each<{
    case: string;
    parents: Parents;
    domains: string[];
    nodes: RowNode[];
  }>([
    {
      case: 'two siblings share the root once',
      parents: { m: null, a: 'm', t: 'm' },
      domains: ['a', 't'],
      nodes: [
        { node: 'm', owned: false },
        { node: 'a', owned: true },
        { node: 't', owned: true },
      ],
    },
    {
      case: 'owning the root and a child reads the root owned, once',
      parents: { m: null, a: 'm' },
      domains: ['m', 'a'],
      nodes: [
        { node: 'm', owned: true },
        { node: 'a', owned: true },
      ],
    },
    { case: 'no domains', parents: { m: null }, domains: [], nodes: [] },
  ])(
    'nodesOfDomains_RootFirstEachOnceOwnedWins ($case)',
    ({ parents, domains, nodes }) => {
      expect(nodesOfDomains(parents, domains)).toEqual(nodes);
    },
  );
});
