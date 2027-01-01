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
    expect(await exceptedFiles(RULE)).toEqual(['src/lib/api/contract.ts', 'src/lib/api/request.ts', 'src/lib/api/unchecked-answers.ts']);
  });

  // JAR-059: T returned with no cast to it.
  test('fails a cast to never inside a generic function or class, however never is spelled', async () => {
    const code = [
      'export function forged<T>(v: unknown): T { return v as never; }',
      'export const held = <T,>(v: unknown): T => { const x = v as never; return x; };',
      'export const angle = <T,>(v: unknown): T => <never>v;',
      'export class Box<T> { read(v: unknown): T { return v as never; } }',
      'export const outer = <Row,>(v: unknown) => (): Row => v as never;',
      'type Nothing = never;',
      'export const alias = <T,>(v: unknown): T => v as Nothing;',
      'export const empty = <T,>(v: unknown): T => v as string & number;',
    ];
    for (const area of AREAS) expect(await lines(code, area)).toEqual([1, 2, 3, 4, 5, 7, 8]);
    expect((await messages(code[0] ?? '', 'test/helpers.ts'))[0]?.message).toContain('Do not cast to `never`');
  });

  // JAR-068: the type parameter comes from where the function is written, with none of its own.
  test('fails a cast to never in a function its context types as generic', async () => {
    const code = [
      'type Load = <T>(v: unknown) => T;',
      'declare function register(load: Load): void;',
      'export const typed: <T>(v: unknown) => T = (v) => v as never;',
      'export const annotated: Load = (v: unknown) => v as never;',
      'export const expression: Load = function (v) { return v as never; };',
      'export const method: { load: Load } = { load(v) { return v as never; } };',
      'export const property: { load: Load } = { load: (v: unknown) => <never>v };',
      'register((v) => v as never);',
      'export class Reader { load: Load = (v) => v as never; }',
      'export const checked = ((v: unknown) => v as never) satisfies Load;',
      'export const inner: Load = (v) => [1].map(() => v as never)[0] as never;',
      'export const annotatedMethod: { load: Load } = { load(v: unknown) { return v as never; } };',
      'export const optional: { load?: Load; read?: Load } = { load: (v) => v as never, read(v: unknown) { return v as never; } };',
    ];
    for (const area of AREAS) expect(await lines(code, area)).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 11, 12, 13, 13]);
  });

  test('passes a cast to never in a function its context types with no type parameter', async () => {
    expect(await lines([
      'type Load<T> = (v: unknown) => T;',
      'export const concrete: Load<string> = (v) => v as never;',
      'export const method: { load: Load<string> } = { load(v) { return v as never; } };',
      'export const beside: [<T>(v: T) => T, Load<string>] = [(v) => v, (v) => v as never];',
    ])).toEqual([]);
  });

  test('passes a cast to never where no type parameter is in reach', async () => {
    expect(await lines([
      'export const concrete = (v: unknown): string => v as never;',
      'export const beside = [<T,>(v: T): T => v, (v: unknown): string => v as never];',
      'export const other = <T,>(v: T, w: unknown) => [v, w as string];',
    ])).toEqual([]);
  });

  test('fails an overload that returns a type parameter, of a function or a method', async () => {
    const code = [
      'export function pick<T>(v: unknown): T;',
      'export function pick(v: unknown): unknown { return v; }',
      'export function later<T>(v: unknown): Promise<T[]>;',
      'export function later(v: unknown): Promise<unknown> { return Promise.resolve(v); }',
      'export function first<T>(v: T[]): T;',
      'export function first(v: unknown[]): unknown { return v.length; }',
      'export function same<T>(v: unknown): T;',
      'export function same<T>(v: T): T { return v; }',
      'export class Reader { read<T>(v: unknown): T; read(v: unknown): unknown { return v; } }',
      'export class Box<T> { read(v: unknown): T; read(v: unknown): unknown { return v; } }',
      'export function is<T>(v: unknown): v is T;',
      'export function is(v: unknown): boolean { return v !== null; }',
    ];
    for (const area of AREAS) expect(await lines(code, area)).toEqual([1, 3, 5, 7, 9, 10, 11]);
    expect((await messages(`${code[0]}\n${code[1]}\n`, 'test/helpers.ts'))[0]?.message).toContain('Do not return `T` from an overload');
  });

  // JAR-062: the same name with another owner is not the parameter.
  test('passes an overload whose T is another declaration, and the signatures tsc checks', async () => {
    expect(await lines([
      'interface T { id: number }',
      'export const generic = <T,>(v: T): T => v;',
      'export function named(v: string): T;',
      'export function named(v: string | number): T { return { id: v === 1 ? 1 : 2 }; }',
      'export function format<U>(v: U, text: (v: U) => string): string;',
      'export function format(v: string, text: (v: string) => string): string { return text(v); }',
      'export function maker(v: string): <U>(value: U) => U;',
      'export function maker(_v: unknown): <U>(value: U) => U { return (value) => value; }',
      'export class Holder<U> { held: U[] = []; constructor(v: U); constructor(v: U, w?: U) { this.held.push(v, ...(w === undefined ? [] : [w])); } }',
      'export abstract class Source<U> { abstract read(): U; }',
      'export interface Reader { read<U>(v: U): U }',
      'declare function ambient<U>(v: U): U;',
      'export const used = ambient;',
    ])).toEqual([]);
  });
});
