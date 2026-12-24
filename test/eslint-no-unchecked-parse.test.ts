import { describe, expect, test } from 'bun:test';
import { git } from '../scripts/git.js';
import { sharedEslint } from './eslint-shared.js';

// Lints with the repo's real eslint.config.js; the paths must be files of the
// TS project, since lintText lints the given text in place of the file.
const ROOT = `${import.meta.dir}/..`;
const eslint = sharedEslint();
await eslint.lintText('export const answer = 42;\n', { filePath: 'src/lib/normalize.ts' });

const RULE = 'local/no-unchecked-parse';
const PROBE_FILE = 'src/lib/normalize.ts';

async function lines(code: string, filePath: string, rule = RULE): Promise<number[]> {
  const [result] = await eslint.lintText(code, { filePath });
  const fatal = result.messages.find((m) => m.fatal);
  if (fatal) throw new Error(fatal.message);
  return result.messages.flatMap((m) => (m.ruleId === rule ? [m.line] : []));
}

/** One probe per line: the line numbers the rule reports. */
async function probe(...code: string[]): Promise<number[]> {
  const header = [
    'declare const raw: string;',
    'declare function get(endpoint: string): Promise<unknown>;',
    'declare const res: Response;',
    'declare const db: { get(key: string): unknown };',
    'declare function asRecord(value: unknown): Record<string, unknown> | null;',
    'declare function lookup(key: string): { id: number } | undefined;',
    'declare function show(label: string, ...values: unknown[]): void;',
    'declare function keep<T>(value: T): T;',
    'declare const target: { id: number };',
    'declare class Box { constructor(value: unknown); }',
  ];
  return (await lines(`${header.join('\n')}\n${code.join('\n')}\n`, PROBE_FILE)).map((line) => line - header.length);
}

// main when #362 was filed: every read below cast what it parsed.
const BEFORE = 'da780e1';

describe('local/no-unchecked-parse', () => {
  test(`fails lint on the boundary reads src/ carried at ${BEFORE}`, async () => {
    const old = async (path: string) => lines(await git(['show', `${BEFORE}:${path}`], ROOT), path);
    expect(await old('src/lib/config.ts')).toEqual([56]);
    expect(await old('src/lib/self-update.ts')).toEqual([41, 77, 92, 107]);
    expect(await old('src/lib/account-balances.ts')).toEqual([62]);
    expect(await old('src/lib/onepassword.ts')).toEqual([23]);
    expect(await old('src/lib/browser-session/jwt.ts')).toEqual([10]);
    expect(await old('src/lib/browser-session/chromium.ts')).toEqual([30]);
  });

  test('fails the probe and every way of writing the same cast', async () => {
    expect(await probe(
      'export const a = JSON.parse(raw) as { id: number };',
      'export const b = (JSON.parse(raw)) as { id: number };',
      'export const c = <{ id: number }>JSON.parse(raw);',
      'export const d = JSON.parse(raw) satisfies { id: number };',
      'export const e = JSON.parse(raw) as unknown as { id: number };',
      'export const f = globalThis.JSON.parse(raw) as { id: number };',
      "export const g = JSON['parse'](raw) as { id: number };",
      "export const h = (await get('/v1/x')) as { id: number };",
      "export const i = get('/v1/x') as Promise<{ id: number }>;",
      "export const j = db.get('k') as { id: number };",
      'export const k = (await res.json()) as { id: number };',
      "export const l = (await get('/v1/x'))! as { id: number };",
      "export const m = db.get?.('k') as { id: number };",
    )).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
  });

  // The rule listed casts over the call, so these took the value typed (#390).
  test('fails every place the value goes other than an unknown parameter, binding or return', async () => {
    expect(await probe(
      'export const a = JSON.parse(raw) as unknown;',
      'export const b: { id: number } = JSON.parse(raw);',
      'export const c = JSON.parse(raw);',
      'export const d = JSON.parse(raw).id;',
      "export const e = (await get('/v1/x')) satisfies unknown;",
      'export const f = { ...JSON.parse(raw) };',
      'export function g(): { id: number } { return JSON.parse(raw); }',
      'export const h = (): { id: number } => JSON.parse(raw);',
      "export const i = (await res.json()) ?? {};",
      "export let j: { id: number } | undefined;\nj = JSON.parse(raw);",
    )).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 11]);
  });

  test('passes a read handed to an unknown parameter, kept as unknown or returned as unknown, and typed lookups', async () => {
    expect(await probe(
      'export const a: unknown = JSON.parse(raw);',
      "export const b = show('x', JSON.parse(raw), res.json());",
      "export const c = asRecord(await get('/v1/x'));",
      'export function d(): unknown { return JSON.parse(raw); }',
      'export async function e(): Promise<unknown> { return res.json(); }',
      'export const f = (): unknown => JSON.parse(raw);',
      "export let g: unknown;\ng = db.get('k');",
      "export const h = new Map<string, number>().get('k') ?? 0;",
      "export const i = lookup('k')?.id;",
      'export const j = JSON.stringify(raw) as string;',
      'export const k = new Box(JSON.parse(raw));',
    )).toEqual([]);
  });

  // Any call argument passed until #395; a parameter that is not `unknown`
  // takes the value as `any`, and a generic one is not no-unsafe-argument's.
  test('fails an argument whose parameter is not declared unknown', async () => {
    expect(await probe(
      'export const a = Object.assign(target, JSON.parse(raw));',
      'export const b = keep(JSON.parse(raw));',
      'export const c = String(JSON.parse(raw));',
      "export const d = Object.assign({}, await get('/v1/x'));",
      "export const e = show(JSON.parse(raw));",
    )).toEqual([1, 2, 3, 4, 5]);
  });

  test('covers scripts/, on the reads its gates and mock carried until #489', async () => {
    const old = async (path: string) => lines(await git(['show', `6f79750:${path}`], ROOT), path);
    expect(await old('scripts/check-private-messages.ts')).toEqual([58]);
    expect(await old('scripts/bun-pin.ts')).toEqual([49]);
    expect(await old('scripts/mock-entries.ts')).toEqual([28]);
    // Response.json(body) builds an answer; only the body read on line 43 is unchecked.
    expect(await old('scripts/mock-http.ts')).toEqual([43]);
  });

  test('names the fix in its message', async () => {
    const [result] = await eslint.lintText('declare const raw: string;\nexport const a = JSON.parse(raw) as { id: number };\n', { filePath: PROBE_FILE });
    const message = result.messages.find((m) => m.ruleId === RULE)?.message;
    expect(message).toContain('Do not use what JSON.parse(...) returns as a typed value: it checks nothing at runtime.');
    expect(message).toContain('narrow it field by field with the readers in src/lib/payload.ts');
  });

  test('also fails a cast that changes nothing, as on the i18n catalog loader', async () => {
    const path = 'src/lib/i18n/index.ts';
    const old = await git(['show', `${BEFORE}:${path}`], ROOT);
    expect(old).toContain('return CATALOGS[language] as Catalog;');
    expect(await lines(old, path, '@typescript-eslint/no-unnecessary-type-assertion')).toEqual([28]);
  });
});
