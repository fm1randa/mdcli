import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { git } from '../scripts/git.js';
import { warmEslint } from './eslint-shared.js';

const ROOT = `${import.meta.dir}/..`;
const eslint = await warmEslint();
const RULE = 'local/no-raw-transfer-payload';
const AREAS = ['src/lib/normalize.ts', 'bin/cli.ts'];
const OWNERS = [
  'src/commands/entries/create-transfer.ts',
  'src/commands/entries/update-transfer.ts',
  'src/commands/entries/import/transfer.ts',
];

// The snippets import from bin/; a file of src/lib spells the same modules from its own directory.
async function lines(code: string, filePath: string): Promise<number[]> {
  const text = filePath.startsWith('src/lib/') ? code.replaceAll("'../src/lib/", "'./") : code;
  const [result] = await eslint.lintText(text, { filePath });
  const fatal = result.messages.find((m) => m.fatal);
  if (fatal) throw new Error(fatal.message);
  return result.messages.flatMap((m) => (m.ruleId === RULE ? [m.line] : []));
}

// main when JAR-051 was filed: create and the import commit assembled a transfer of their own.
const BEFORE = '42d17b1';
const COPIES: Record<string, number[]> = {
  'src/commands/entries/create.ts': [197, 197, 209, 220, 221, 222],
  'src/commands/entries/import/commit.ts': [248, 251, 252, 253, 254, 255, 257, 258],
};

const WRITES = [
  'declare const payload: Record<string, unknown>;',
  'declare const valorT: number;',
  'export const accounts = { contaOrigem: 1, "contaDestino": 2 };',
  'export const shorthand = { valorT };',
  'export const card = { ["dataPrevistaDestino"]: "2026-12-10" };',
  'export const flag = { transferencia: true };',
  'export const computed = { transferencia: valorT === 1 };',
  'payload.valorT = 1;',
  'payload["valorPrevistoT"] = 1;',
  'payload.valorEfetivoT ??= null;',
  'payload.transferencia = true;',
  'export const typed: Record<string, unknown> = { valorT: 1 };',
].join('\n');

const READS = [
  'declare const entry: { contaT?: number; valorT?: number; transferencia?: number };',
  'declare const payload: Record<string, unknown>;',
  'export const { contaT, valorT: other } = entry;',
  'export const both = [entry.contaT, entry.transferencia];',
  'export const close = { conta: 1, contaT: "2", valor: 0 };',
  'export const ordinary = { conta: 1, transferencia: false };',
  'payload.transferencia = false;',
  'payload.valor = entry.valorT;',
  "import type { Contract } from '../src/lib/api/contract.js';",
  'export const ANSWER: Contract<{ valorT: number; transferencia: number }> = { valorT: 1, transferencia: 2 };',
].join('\n');

// What the rule let through until JAR-055: a write that is neither an object key nor an assignment.
const KEYED_WRITES = [
  'declare const payload: Record<string, unknown>;',
  'export class Body { contaOrigem = 1; ["valorT"] = 2; transferencia = true; }',
  'Reflect.set(payload, "valorT", 1);',
  'Reflect["set"](payload, `transferencia`, true);',
  'Reflect.set(payload, "transferencia");',
  'Reflect.defineProperty(payload, "contaDestino", { value: 1 });',
  'Object.defineProperty(payload, "valorPrevistoT", { value: 1 });',
  'globalThis.Object.defineProperty(payload, "valorEfetivoT", { value: 1 });',
  'export const built = Object.fromEntries([["conta", 1], ["contaOrigem", 1]]);',
  'export const fixed = Object.fromEntries([["valorT", 1] as const] as const);',
].join('\n');

const KEYED_READS = [
  'declare const payload: Record<string, unknown>;',
  'declare const valorT: string;',
  'declare const pairs: [string, number][];',
  'export class Body { contaOrigem?: number; transferencia = false; conta = 1; }',
  'Reflect.set(payload, "transferencia", false);',
  'Reflect.set(payload, valorT, 1);',
  'Reflect.set(payload, "conta", "valorT");',
  'Reflect.get(payload, "valorT");',
  'Object.defineProperty(payload, "conta", { value: 1 });',
  'export const ordinary = Object.fromEntries([["conta", 1], ["transferencia", false], [], , ...pairs]);',
  'export const copied = [Object.fromEntries(pairs), Object.fromEntries()];',
  'export const names = Object.keys([["valorT", 1]]);',
].join('\n');

// The fields of a contract are its own keys; what is nested in one of them is not.
const CONTRACTS = [
  "import type { Contract } from '../src/lib/api/contract.js';",
  'declare const payload: Record<string, unknown>;',
  'export const FIELDS: Contract<{ valorT: number }> = { valorT: 1 };',
  'export const NESTED: Contract<{ conta: number }> = { conta: { valorT: 1 } };',
  'export const CALLED: Contract<{ conta: number }> = { conta: () => { payload.contaDestino = 1; } };',
].join('\n');

describe('local/no-raw-transfer-payload', () => {
  for (const [path, expected] of Object.entries(COPIES)) {
    test(`fails lint on the transfer ${path} assembled at ${BEFORE}, and the file passes now`, async () => {
      expect(await lines(await git(['show', `${BEFORE}:${path}`], ROOT), path)).toEqual(expected);
      expect(await lines(readFileSync(`${ROOT}/${path}`, 'utf8'), path)).toEqual([]);
    });
  }

  test('fails every form of writing a transfer field, in src and bin', async () => {
    for (const area of AREAS) expect(await lines(WRITES, area)).toEqual([3, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });

  test('fails a class field, a key given as an argument and a pair of fromEntries, in src and bin', async () => {
    for (const area of AREAS) expect(await lines(KEYED_WRITES, area)).toEqual([2, 2, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  test('passes a declared field, a key in a variable, another key and the literal false in those forms', async () => {
    for (const area of AREAS) expect(await lines(KEYED_READS, area)).toEqual([]);
  });

  test('exempts only the own keys of a contract, not what is nested in one', async () => {
    for (const area of AREAS) expect(await lines(CONTRACTS, area)).toEqual([4, 5]);
  });

  // JAR-060: a local type of that name described any body as an answer.
  test('exempts the Contract of src/lib/api/contract.ts under any name, and no other type called Contract', async () => {
    const body = '= { valorT: 1 };';
    const answers = [
      "import type { Contract as Answer } from '../src/lib/api/contract.js';",
      "import type * as contracts from '../src/lib/api/contract.js';",
      `export const RENAMED: Answer<{ valorT: number }> ${body}`,
      `export const QUALIFIED: contracts.Contract<{ valorT: number }> ${body}`,
    ].join('\n');
    const impostors = [
      "import type { Decoded as Contract } from '../src/lib/unknown-value.js';",
      "import type { Mismatch } from '../src/lib/api/contract.js';",
      'interface Local { Contract: { valorT: number } }',
      `export const IMPORTED: Contract<{ valorT: number }> ${body}`,
      `export const OTHER: Mismatch ${body}`,
      `export function local(): unknown { type Contract<T> = T; const sent: Contract<{ valorT: number }> ${body} return sent; }`,
      `export const MEMBER: Local['Contract'] ${body}`,
      `export const MISSING: Undeclared ${body}`,
    ].join('\n');
    for (const area of AREAS) {
      expect(await lines(answers, area)).toEqual([]);
      expect(await lines(impostors, area)).toEqual([4, 5, 6, 7, 8]);
    }
  });

  test('passes a read, a destructuring and the literal false of an ordinary entry', async () => {
    for (const area of AREAS) expect(await lines(READS, area)).toEqual([]);
  });

  test('passes in the three builders', async () => {
    for (const owner of OWNERS) expect(await lines(WRITES, owner)).toEqual([]);
    for (const owner of OWNERS) expect(await lines(KEYED_WRITES, owner)).toEqual([]);
  });
});
