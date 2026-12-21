import { beforeEach, describe, expect, it } from 'vitest';
import type { JsonValue } from '../../contracts/contributions';
import { auriFileSchema } from '../../shared/contributions-schema';
import { isJsonObject } from '../../shared/json';
import { manifestSchema } from '../../shared/plugin-catalog/manifest-schema';
import { createMemoryFiles, type MemoryFiles } from '../../shared/memory-files';
import { posixPaths } from '../../shared/paths/posix-paths';
import {
  appFolder,
  emittedTypesFolder,
  writePluginTypes,
} from './plugin-types';

const TYPES_FOLDER = '/config/plugins/_types';
const EMITTED_FOLDER = '/app/.plugin-types';

let files: MemoryFiles;
let logLines: string[];

beforeEach(() => {
  files = createMemoryFiles();
  logLines = [];
});

function writeTypes(): Promise<void> {
  return writePluginTypes({
    files,
    typesFolder: TYPES_FOLDER,
    emittedFolder: EMITTED_FOLDER,
    paths: posixPaths,
    log: (source, message) => logLines.push(`[${source}] ${message}`),
  });
}

async function typesFolderFiles(): Promise<string[]> {
  return (await files.list(TYPES_FOLDER, { recursive: true }))
    .filter((entry) => entry.kind === 'file')
    .map((entry) => entry.path)
    .toSorted();
}

describe('writePluginTypes', () => {
  it('writePluginTypes_CopiesEveryDtsAtItsRelativePath', async () => {
    await files.write(`${EMITTED_FOLDER}/contracts/plugin.d.ts`, 'plugin');
    await files.write(`${EMITTED_FOLDER}/plugins/chat/contract.d.ts`, 'chat');
    await files.write(`${EMITTED_FOLDER}/.tsbuildinfo`, '{}');

    await writeTypes();

    expect(await typesFolderFiles()).toEqual([
      'auri.schema.json',
      'contracts/plugin.d.ts',
      'manifest.schema.json',
      'plugin.d.ts',
      'plugins/chat/contract.d.ts',
    ]);
    expect(await files.read(`${TYPES_FOLDER}/plugins/chat/contract.d.ts`)).toBe(
      'chat',
    );
    expect(logLines).toEqual([]);
  });

  it('writePluginTypes_WritesPluginDtsAndSchema', async () => {
    await files.makeFolder(EMITTED_FOLDER);

    await writeTypes();

    expect(await files.read(`${TYPES_FOLDER}/plugin.d.ts`)).toBe(
      "export type * from './contracts/user-plugin';\n",
    );
    const schemaText = await files.read(`${TYPES_FOLDER}/manifest.schema.json`);
    expect(JSON.parse(schemaText)).toEqual(manifestSchema);
    expect(schemaText.endsWith('}\n')).toBe(true);
    const auriText = await files.read(`${TYPES_FOLDER}/auri.schema.json`);
    expect(JSON.parse(auriText)).toEqual(auriFileSchema);
  });

  it('writePluginTypes_NoEmittedFolder_LogsAndStillWritesTheRest', async () => {
    await expect(writeTypes()).resolves.toBeUndefined();

    expect(logLines).toEqual([
      `[plugins] plugin types not written: ${EMITTED_FOLDER} is missing`,
    ]);
    expect(await typesFolderFiles()).toEqual([
      'auri.schema.json',
      'manifest.schema.json',
      'plugin.d.ts',
    ]);
  });
});

const READ_KEYWORDS = new Set([
  '$ref',
  'anyOf',
  'enum',
  'type',
  'required',
  'properties',
  'additionalProperties',
]);

// Whether `value` matches `schema`, over the keywords the predicate schema
// uses: `$ref` into the auri schema's `$defs`, `anyOf`, `enum`, `type` and a
// record's `required`, `properties` and `additionalProperties: false`. Any
// other keyword throws, so a stricter schema cannot pass a row unread.
function matches(schema: JsonValue, value: JsonValue): boolean {
  if (!isJsonObject(schema) || !isJsonObject(auriFileSchema)) {
    throw new Error('not a schema object');
  }
  const unread = Object.keys(schema).filter((key) => !READ_KEYWORDS.has(key));
  if (unread.length > 0) {
    throw new Error(
      `schema keywords the predicate check does not read: ${unread}`,
    );
  }
  const { $ref, anyOf, type, required, properties } = schema;
  if (typeof $ref === 'string') {
    const defs = auriFileSchema.$defs;
    const name = $ref.replace('#/$defs/', '');
    return isJsonObject(defs) && matches(defs[name], value);
  }
  if (Array.isArray(anyOf)) {
    return anyOf.some((branch) => matches(branch, value));
  }
  if (Array.isArray(schema.enum)) {
    return schema.enum.includes(value);
  }
  if (type === 'string') {
    return typeof value === 'string';
  }
  if (type !== 'object' || !isJsonObject(properties)) {
    throw new Error(`a schema the predicate check does not read: ${type}`);
  }
  if (schema.additionalProperties !== false) {
    throw new Error('a record schema that allows extra keys is not read');
  }
  if (!isJsonObject(value)) {
    return false;
  }
  const keys = Object.keys(value);
  const hasRequired = (Array.isArray(required) ? required : []).every(
    (key) => typeof key === 'string' && key in value,
  );
  const hasOnlyItsProperties = keys.every((key) => key in properties);
  return (
    hasRequired &&
    hasOnlyItsProperties &&
    keys.every((key) => matches(properties[key], value[key]))
  );
}

describe('auriFileSchema predicate', () => {
  it.each<{ predicate: JsonValue; accepted: boolean }>([
    { predicate: 'planStarted', accepted: true },
    { predicate: { not: { not: 'idle' } }, accepted: true },
    { predicate: { not: { counterRose: 'r' } }, accepted: true },
    { predicate: { not: 1 }, accepted: false },
    { predicate: { not: 'nope' }, accepted: false },
    { predicate: { not: 'idle', x: 1 }, accepted: false },
  ])('Predicate_$predicate_Accepted_$accepted', ({ predicate, accepted }) => {
    expect(matches({ $ref: '#/$defs/predicate' }, predicate)).toBe(accepted);
  });
});

describe('appFolder', () => {
  it.each([
    { isPackaged: true, expected: '/Resources' },
    { isPackaged: false, expected: '/repo' },
  ])(
    'appFolder_PicksResourcesWhenPackaged: packaged $isPackaged',
    ({ isPackaged, expected }) => {
      expect(
        appFolder({
          isPackaged,
          appPath: '/repo',
          resourcesPath: '/Resources',
        }),
      ).toBe(expected);
    },
  );
});

describe('emittedTypesFolder', () => {
  it.each([
    { isPackaged: true, expected: '/Resources/.plugin-types' },
    { isPackaged: false, expected: '/repo/.plugin-types' },
  ])(
    'emittedTypesFolder_PicksResourcesWhenPackaged: packaged $isPackaged',
    ({ isPackaged, expected }) => {
      expect(
        emittedTypesFolder(
          { isPackaged, appPath: '/repo', resourcesPath: '/Resources' },
          posixPaths,
        ),
      ).toBe(expected);
    },
  );
});
