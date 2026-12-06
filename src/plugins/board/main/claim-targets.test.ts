import { describe, expect, it } from 'vitest';
import type { ClaimTarget } from '../contract';
import {
  claimCoversPath,
  claimTargetsOverlap,
  claimTargetText,
  parseClaimTarget,
} from './claim-targets';

describe('parseClaimTarget', () => {
  it.each<{ text: string; expected: ClaimTarget | null }>([
    { text: 'src/**', expected: { path: 'src/**' } },
    { text: ' ./src//a.ts/ ', expected: { path: 'src/a.ts' } },
    { text: 'src\\ui\\*.ts', expected: { path: 'src/ui/*.ts' } },
    { text: '/abs', expected: null },
    { text: 'C:/repo/a.ts', expected: null },
    { text: 'a/../b', expected: null },
    { text: '', expected: null },
    { text: '.', expected: null },
    { text: 'branch:', expected: null },
    { text: 'resource:  ', expected: null },
    { text: 'branch:main', expected: { branch: 'main' } },
    { text: ' branch: feat/x ', expected: { branch: 'feat/x' } },
    { text: 'resource:selftest', expected: { resource: 'selftest' } },
  ])('parseClaimTarget: "$text"', ({ text, expected }) => {
    const parsed = parseClaimTarget(text);

    expect(parsed).toEqual(expected);
    if (parsed !== null) {
      expect(parseClaimTarget(claimTargetText(parsed))).toEqual(parsed);
    }
  });
});

describe('claimTargetsOverlap', () => {
  it.each<{
    name: string;
    a: ClaimTarget;
    b: ClaimTarget;
    expected: boolean;
  }>([
    {
      name: 'literal and the same literal',
      a: { path: 'src/a.ts' },
      b: { path: 'src/a.ts' },
      expected: true,
    },
    {
      name: 'literal and another literal',
      a: { path: 'src/a.ts' },
      b: { path: 'src/b.ts' },
      expected: false,
    },
    {
      name: 'literal and a pattern matching it',
      a: { path: 'src/ui/a.ts' },
      b: { path: 'src/**' },
      expected: true,
    },
    {
      name: 'pattern and a literal it misses',
      a: { path: 'src/*' },
      b: { path: 'src/a/b.ts' },
      expected: false,
    },
    {
      name: 'a folder literal and a file below it',
      a: { path: 'src' },
      b: { path: 'src/a.ts' },
      expected: true,
    },
    {
      name: 'a folder literal and a pattern below it',
      a: { path: 'src' },
      b: { path: 'src/ui/*.ts' },
      expected: true,
    },
    {
      name: 'a literal and a pattern of a sibling name',
      a: { path: 'src/a' },
      b: { path: 'src/a.*' },
      expected: false,
    },
    {
      name: 'patterns whose stems start one another',
      a: { path: 'src/ui/*.ts' },
      b: { path: 'src/**' },
      expected: true,
    },
    {
      name: 'patterns with unrelated stems',
      a: { path: 'docs/*.md' },
      b: { path: 'src/**' },
      expected: false,
    },
    {
      name: 'branch and the same branch',
      a: { branch: 'main' },
      b: { branch: 'main' },
      expected: true,
    },
    {
      name: 'branch and another branch',
      a: { branch: 'main' },
      b: { branch: 'dev' },
      expected: false,
    },
    {
      name: 'resource and the same resource',
      a: { resource: 'selftest' },
      b: { resource: 'selftest' },
      expected: true,
    },
    {
      name: 'branch and a resource of one name',
      a: { branch: 'main' },
      b: { resource: 'main' },
      expected: false,
    },
    {
      name: 'path and a branch of one name',
      a: { path: 'main' },
      b: { branch: 'main' },
      expected: false,
    },
  ])('claimTargetsOverlap: $name', ({ a, b, expected }) => {
    expect(claimTargetsOverlap(a, b)).toBe(expected);
    expect(claimTargetsOverlap(b, a)).toBe(expected);
  });
});

describe('claimCoversPath', () => {
  it.each<{
    name: string;
    target: ClaimTarget;
    path: string;
    expected: boolean;
  }>([
    {
      name: 'a literal, its own path',
      target: { path: 'src/a.ts' },
      path: 'src/a.ts',
      expected: true,
    },
    {
      name: 'a folder name, a file below it',
      target: { path: 'src' },
      path: 'src/ui/a.ts',
      expected: true,
    },
    {
      name: 'a literal, a sibling sharing its name as a prefix',
      target: { path: 'src' },
      path: 'srcx/a.ts',
      expected: false,
    },
    {
      name: '** over zero segments',
      target: { path: 'src/**/a.ts' },
      path: 'src/a.ts',
      expected: true,
    },
    {
      name: '** over many segments',
      target: { path: 'src/**' },
      path: 'src/ui/deep/a.ts',
      expected: true,
    },
    {
      name: '* stays inside one segment',
      target: { path: 'src/*.ts' },
      path: 'src/ui/a.ts',
      expected: false,
    },
    {
      name: '? is one character other than /',
      target: { path: 'src/?.ts' },
      path: 'src/a.ts',
      expected: true,
    },
    {
      name: 'a branch',
      target: { branch: 'src/a.ts' },
      path: 'src/a.ts',
      expected: false,
    },
    {
      name: 'a resource',
      target: { resource: 'src/a.ts' },
      path: 'src/a.ts',
      expected: false,
    },
  ])('claimCoversPath: $name', ({ target, path, expected }) => {
    expect(claimCoversPath(target, path)).toBe(expected);
  });
});
