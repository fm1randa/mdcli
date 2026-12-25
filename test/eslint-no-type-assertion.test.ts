import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { git } from '../scripts/git.js';
import { warmEslint } from './eslint-shared.js';

// Lints with the repo's real eslint.config.js; the paths must be files of the
// TS project, since lintText lints the given text in place of the file.
const ROOT = `${import.meta.dir}/..`;
const eslint = await warmEslint();
const RULE = 'local/no-type-assertion';
const AREAS = ['src/lib/normalize.ts', 'bin/cli.ts'];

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
  for (const [path, expected] of [
    ['src/lib/budget-write.ts', [134]],
    ['src/commands/categories.ts', [26]],
    ['src/commands/entries/import/commit.ts', [80]],
    ['src/commands/entries/import/plan-file.ts', [237]],
    ['src/lib/captcha.ts', [32, 60]],
    ['src/lib/api/request.ts', [85, 88]],
  ] as const) {
    test(`fails lint on the avoidable casts ${path} carried at ${BEFORE}`, async () => {
      expect(await lines(await git(['show', `${BEFORE}:${path}`], ROOT), path)).toEqual([...expected]);
    });
  }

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

  // The rule accepts a described disable, so a cast tsc could check comes back with a good excuse: the
  // i18n lookup and the page globals had one each (#503). A new file here is a decision, not a copy.
  test('only the files with no checked replacement carry an exception', async () => {
    const files = (await git(['ls-files', 'src/*.ts', 'bin/*.ts'], ROOT)).split('\n').filter((file) => file !== '');
    const excepted = files.filter((file) => /eslint-disable.*local\/no-type-assertion/.test(readFileSync(`${ROOT}/${file}`, 'utf8')));
    expect(excepted).toEqual([
      'src/commands/entries/card-entries.ts',
      'src/lib/api/contract.ts',
      'src/lib/api/request.ts',
      'src/lib/dates.ts',
      'src/lib/entry-id-brands.ts',
      'src/lib/meu-dinheiro-host.ts',
      'src/lib/payload.ts',
      'src/utils/currency.ts',
    ]);
  });

  test('names the fix in its message', async () => {
    const [result] = await eslint.lintText(`${HEADER}export const a = JSON.parse(raw) as unknown as Cfg;\n`, { filePath: AREAS[0] });
    const message = result.messages.find((m) => m.ruleId === RULE)?.message ?? '';
    expect(message).toContain('Do not cast: `as` checks nothing at runtime.');
    expect(message).toContain('the readers in src/lib/payload.ts');
    expect(message).toContain('eslint-disable-next-line local/no-type-assertion -- <why>');
  });
});
