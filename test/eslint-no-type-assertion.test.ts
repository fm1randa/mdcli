import { describe, expect, test } from 'bun:test';
import { git } from '../scripts/git.js';
import { sharedEslint } from './eslint-shared.js';

// Lints with the repo's real eslint.config.js; the paths must be files of the
// TS project, since lintText lints the given text in place of the file.
const ROOT = `${import.meta.dir}/..`;
const eslint = sharedEslint();
const RULE = 'local/no-type-assertion';
const AREAS = ['src/lib/normalize.ts', 'bin/cli.ts'];
for (const area of AREAS) await eslint.lintText('export const answer = 42;\n', { filePath: area });

async function lines(code: string, filePath: string): Promise<number[]> {
  const [result] = await eslint.lintText(code, { filePath });
  const fatal = result.messages.find((m) => m.fatal);
  if (fatal) throw new Error(fatal.message);
  return result.messages.flatMap((m) => (m.ruleId === RULE ? [m.line] : []));
}

const HEADER = 'declare const raw: string;\ninterface Cfg { id: number }\n';

async function probe(code: string[], filePath = AREAS[0]): Promise<number[]> {
  return (await lines(`${HEADER}${code.join('\n')}\n`, filePath)).map((line) => line - 2);
}

// main when #390 was filed: casts AGENTS.md banned only in text.
const BEFORE = '23c5a0c';

describe('local/no-type-assertion', () => {
  test(`fails lint on the avoidable casts src/ carried at ${BEFORE}`, async () => {
    const old = async (path: string) => lines(await git(['show', `${BEFORE}:${path}`], ROOT), path);
    expect(await old('src/lib/budget-write.ts')).toEqual([134]);
    expect(await old('src/commands/categories.ts')).toEqual([26]);
    expect(await old('src/commands/entries/import/commit.ts')).toEqual([80]);
    expect(await old('src/commands/entries/import/plan-file.ts')).toEqual([237]);
    expect(await old('src/lib/captcha.ts')).toEqual([32, 60]);
    expect(await old('src/lib/api/request.ts')).toEqual([85, 88]);
  });

  // `raw as Cfg` is a cast one step after the parse: no-unchecked-parse, which
  // listed casts over the call, let it through (#390).
  test('fails a cast of a value parsed as unknown, and every form of a cast, in src and bin', async () => {
    const code = [
      'const value: unknown = JSON.parse(raw);',
      'export const a = value as Cfg;',
      'export const b = <Cfg>value;',
      'export const c = value as unknown;',
      "export const d = (raw.split(',') as [string, string])[0];",
      'export const e = value as typeof value & Cfg;',
    ];
    for (const area of AREAS) expect(await probe(code, area)).toEqual([2, 3, 4, 5, 6]);
  });

  test('passes `as const`, `satisfies`, a declared type and a narrowed value', async () => {
    expect(await probe([
      "export const a = ['x', 'y'] as const;",
      'export const b = { id: 1 } satisfies Cfg;',
      'export const c: Cfg = { id: 1 };',
      'const value: unknown = JSON.parse(raw);',
      "export const d = typeof value === 'object' && value !== null && 'id' in value ? value.id : undefined;",
    ])).toEqual([]);
  });

  test('names the fix in its message', async () => {
    const [result] = await eslint.lintText(`${HEADER}export const a = JSON.parse(raw) as unknown as Cfg;\n`, { filePath: AREAS[0] });
    const message = result.messages.find((m) => m.ruleId === RULE)?.message ?? '';
    expect(message).toContain('Do not cast: `as` checks nothing at runtime.');
    expect(message).toContain('the readers in src/lib/payload.ts');
    expect(message).toContain('eslint-disable-next-line local/no-type-assertion -- <why>');
  });
});
