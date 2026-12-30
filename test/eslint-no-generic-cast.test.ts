import { describe, expect, test } from 'bun:test';
import { git } from '../scripts/git.js';
import { exceptedFiles } from './eslint-exceptions.js';
import { warmEslint } from './eslint-shared.js';

// Lints with the repo's real eslint.config.js; the paths must be files of the
// TS project, since lintText lints the given text in place of the file.
const ROOT = `${import.meta.dir}/..`;
const eslint = await warmEslint();
const RULE = 'local/no-generic-cast';
const AREAS = ['src/lib/normalize.ts', 'bin/cli.ts', 'test/helpers.ts', 'scripts/risk.ts'];

async function messages(code: string, filePath: string): Promise<{ line: number; message: string }[]> {
  const [result] = await eslint.lintText(code, { filePath });
  const fatal = result.messages.find((m) => m.fatal);
  if (fatal) throw new Error(fatal.message);
  return result.messages.flatMap((m) => (m.ruleId === RULE ? [{ line: m.line, message: m.message }] : []));
}

async function lines(code: string[], filePath = 'test/helpers.ts'): Promise<number[]> {
  return (await messages(`${code.join('\n')}\n`, filePath)).map(({ line }) => line);
}

describe('local/no-generic-cast', () => {
  // The two copies main carried: the loader any call site could type (#443), and the last one, in test/.
  for (const [origin, path, line] of [
    ['1aac685', 'src/lib/require-module.ts', 15],
    ['431c974', 'test/eslint-rules-proof.test.ts', 41],
  ] as const) {
    test(`fails lint on the cast ${path} carried at ${origin}`, async () => {
      const found = await messages(await git(['show', `${origin}:${path}`], ROOT), path);
      expect(found.map((m) => m.line)).toEqual([line]);
      expect(found[0]?.message).toContain('Do not cast to `T`: it is a type parameter');
    });
  }

  test('fails a cast to a parameter of any function or class, in every area', async () => {
    const code = [
      'export function declared<T>(v: unknown): T { return v as T; }',
      'export const arrow = <T,>(v: unknown): T => v as T;',
      'export const expression = function <T>(v: unknown): T { return v as T; };',
      'export class Box<T> { read(v: unknown): T { return v as T; } }',
      'export const Anonymous = class<T> { read(v: unknown): T { return v as T; } };',
      'export class Reader { read<T>(v: unknown): T { return v as T; } }',
      'export const angle = <T,>(v: unknown): T => <T>v;',
      'export const outer = <Row,>(v: unknown) => (): Row => v as Row;',
    ];
    for (const area of AREAS) expect(await lines(code, area)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  test('fails when the parameter is anywhere in the type, an alias included', async () => {
    expect(await lines([
      'export const list = <T,>(v: unknown) => v as T[];',
      'export const record = <T,>(v: unknown) => v as { rows: Map<string, T | null> };',
      'export const keys = <T,>(v: unknown) => v as (keyof T)[];',
      'export const mapped = <T,>(v: unknown) => v as { [K in keyof T]?: string };',
      'export function alias<T>(v: unknown) { type Rows = T[]; type Page = { rows: Rows }; return v as Page; }',
    ])).toEqual([1, 2, 3, 4, 5]);
  });

  test('passes a concrete type and a parameter the asserted type declares itself', async () => {
    expect(await lines([
      'interface T { id: number }',
      'type Tree = { children: Tree[] };',
      'type Pair<U> = [U, U];',
      'export const concrete = <Row,>(v: unknown, row: Row) => [v as T, row];',
      'export const recursive = (v: unknown) => v as Tree;',
      'export const applied = (v: unknown) => v as Pair<string>;',
      'export const callable = (v: unknown) => v as <U>(value: U) => U;',
      "export const key = (v: unknown) => v as { [K in 'a' | 'b']: K };",
      'export const inferred = (v: unknown) => v as (string[] extends (infer U)[] ? U : never);',
      "export const frozen = <Row,>(row: Row) => [row, ['a'] as const];",
      'export const read = <Row,>(v: unknown, reader: (value: unknown) => Row): Row => reader(v);',
    ])).toEqual([]);
  });

  // A value named like the parameter does not hide it: the two live in separate spaces.
  test('fails when a value of the same name is closer than the parameter', async () => {
    expect(await lines(['export function shadow<T>(v: unknown) { { const T = 1; return [T, v as T]; } }'])).toEqual([1]);
  });

  // The host texts had one constructor for every brand, so a call could take a domain as an address (#538).
  test('only the API boundary carries an exception', async () => {
    expect(await exceptedFiles(RULE)).toEqual(['src/lib/api/contract.ts', 'src/lib/api/request.ts']);
  });
});
