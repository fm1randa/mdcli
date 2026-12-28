import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { resolveReference, resolveReferenceListOrThrow, resolveReferenceOrThrow, type ReferenceUse } from '../src/lib/reference.js';
import type { AliasType } from '../src/types/index.js';
import { defined } from './defined.js';

// One table for every registry (#393): the same input shapes, the same expected outcome,
// whatever the record is. Each registry holds the same synthetic layout:
//   10 "Casa"   active      11 "Casa"   inactive    (one active namesake)
//   20 "Dupla"  active      21 "dupla"  active      (two active owners)
//   30 "Velha"  inactive                             (only inactive)
//   40 "Outra"  inactive    41 "Outra"  inactive    (two inactive owners)
const records = [
  { id: 10, nome: 'Casa', status: true },
  { id: 11, nome: 'Casa', status: false },
  { id: 20, nome: 'Dupla', status: true },
  { id: 21, nome: 'dupla', status: true },
  { id: 30, nome: 'Velha', status: false },
  { id: 40, nome: 'Outra', status: false },
  { id: 41, nome: 'Outra', status: false },
];

const configDir = defined(process.env.MDCLI_CONFIG_DIR, 'MDCLI_CONFIG_DIR');
const TYPES: AliasType[] = ['accounts', 'categories', 'tags'];

beforeEach(() => {
  mkdirSync(configDir, { recursive: true });
  const aliases = [{ id: 10, name: 'atalho' }, { id: 30, name: 'antigo' }, { id: 99, name: 'sumido' }];
  writeFileSync(
    join(configDir, 'mdcli.config.json'),
    JSON.stringify({ aliases: { accounts: aliases, categories: aliases, tags: aliases } }),
  );
});

afterEach(() => {
  rmSync(join(configDir, 'mdcli.config.json'), { force: true });
});

type Expected = { kind: 'resolved' | 'inactive'; id: number } | { kind: 'ambiguous'; ids: number[] } | { kind: 'unknown' };

const cases: { name: string; input: string; read: Expected; write: Expected }[] = [
  { name: 'an ID', input: '10', read: { kind: 'resolved', id: 10 }, write: { kind: 'resolved', id: 10 } },
  { name: 'an Alias', input: 'atalho', read: { kind: 'resolved', id: 10 }, write: { kind: 'resolved', id: 10 } },
  { name: 'a unique active name, any case', input: 'CASA', read: { kind: 'resolved', id: 10 }, write: { kind: 'resolved', id: 10 } },
  { name: 'a name with two active owners', input: 'dupla', read: { kind: 'ambiguous', ids: [20, 21] }, write: { kind: 'ambiguous', ids: [20, 21] } },
  { name: 'a name only an inactive record has', input: 'velha', read: { kind: 'resolved', id: 30 }, write: { kind: 'inactive', id: 30 } },
  { name: 'a name two inactive records share', input: 'outra', read: { kind: 'ambiguous', ids: [40, 41] }, write: { kind: 'inactive', id: 40 } },
  { name: 'the ID of an inactive record, never swapped for its active namesake', input: '11', read: { kind: 'resolved', id: 11 }, write: { kind: 'inactive', id: 11 } },
  { name: 'an Alias of an inactive record', input: 'antigo', read: { kind: 'resolved', id: 30 }, write: { kind: 'inactive', id: 30 } },
  { name: 'an ID the registry does not list', input: '999', read: { kind: 'unknown' }, write: { kind: 'unknown' } },
  { name: 'an Alias whose record is gone', input: 'sumido', read: { kind: 'unknown' }, write: { kind: 'unknown' } },
  { name: 'a name nothing has', input: 'inexistente', read: { kind: 'unknown' }, write: { kind: 'unknown' } },
];

function outcome(type: AliasType, input: string, use: ReferenceUse): Expected {
  const reference = resolveReference(type, input, records as never, use);
  if (reference.kind === 'resolved' || reference.kind === 'inactive') return { kind: reference.kind, id: reference.record.id };
  return reference;
}

for (const type of TYPES) {
  describe(`resolveReference: ${type}`, () => {
    for (const testCase of cases) {
      test(`${testCase.name} (${testCase.input})`, () => {
        expect(outcome(type, testCase.input, 'read')).toEqual(testCase.read);
        expect(outcome(type, testCase.input, 'write')).toEqual(testCase.write);
      });
    }
  });
}

// The resolvers throw instead of exiting (JAR-016), so a refusal is observable in-process.
describe('resolveReferenceOrThrow and resolveReferenceListOrThrow', () => {
  test('reject with the refusal message instead of exiting the process', async () => {
    await expect(resolveReferenceListOrThrow('tags', 'Casa, Nada , 999', 'read', records as never)).rejects.toThrow(
      'Nenhuma tag corresponde a "Nada", "999". Veja: mdcli tags list',
    );
    await expect(resolveReferenceOrThrow('tags', 'Dupla', 'read', records as never)).rejects.toThrow(/20, 21/);
    expect((await resolveReferenceOrThrow('tags', 'atalho', 'read', records as never)).id).toBe(10);
  });
});
